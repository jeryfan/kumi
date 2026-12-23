// Kumi Workspace — unified local-first multi-pane document and Markdown note workbench (playground-only).
import { KumiProvider } from '@jeryfan/kumi'
import {
  createPanelController,
  PanelGroup,
  type PanelDropTarget,
  type PanelLeafNode,
  type PanelNode,
  type PanelSplitEdge
} from '@jeryfan/kumi/panel-group'
import {
  createTabController,
  createTabRegistry,
  TabGroup,
  useTabShortcuts,
  type TabController,
  type TabItem,
  type TabMenuItem,
  type TabPointerPayload,
  type TabStatus
} from '@jeryfan/kumi/tab-group'
import { SortableTabBar, TabGroupDndProvider } from '@jeryfan/kumi/tab-group/dnd'
import { createThemeVariables } from '@jeryfan/kumi/themes'
import { FileViewer, type ViewerResource, type ViewerStatus } from '@jeryfan/kumi/viewer'
import {
  SidebarWorkbench,
  TabbedWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  WorkbenchTopBar,
  type WorkbenchRailFooterItem,
  type WorkbenchRailItem
} from '@jeryfan/kumi/workbench'
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns2,
  FilePlus2,
  FolderTree,
  Layers,
  LayoutGrid,
  Maximize2,
  Merge,
  Minimize2,
  Moon,
  PanelLeft,
  PanelRight,
  Search,
  Settings,
  Sun,
  Undo2,
  Upload,
  X
} from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type DragEvent,
  type ReactNode
} from 'react'
import { CommandPalette } from './CommandPalette.js'
import { getPlaygroundViewerRegistry } from './createPlaygroundRegistry.js'
import { NoteEditorView } from './NoteEditorView.js'
import { SettingsView } from './SettingsView.js'
import { WorkspaceInspector } from './WorkspaceInspector.js'
import {
  DEFAULT_STUDIO_SETTINGS,
  loadPersistedSettings,
  persistSettings,
  STUDIO_ACCENT_PRESETS,
  StudioSettingsProvider,
  useStudioSettings,
  useSystemDarkMode,
  type SettingsCategoryId,
  type StudioSettings,
  type StudioSettingsContextValue
} from './studioSettings.js'
import { WelcomeView } from './WelcomeView.js'
import {
  createInitialWorkspaceFiles,
  createNewNoteFile,
  downloadWorkspaceResource,
  importLocalFiles,
  renderWorkspaceFileIcon,
  type WorkspaceFile
} from './workspaceFiles.js'
import {
  WorkspaceSidebarContent,
  WorkspaceSidebarFooter,
  WorkspaceSidebarHeader,
  type RecentlyClosedEntry,
  type SidebarMode
} from './WorkspaceSidebarContent.js'

interface WorkspaceTabMap {
  file: { readonly fileId: string }
  ephemeral: { readonly resource: ViewerResource }
  settings: { readonly category?: SettingsCategoryId }
}

interface WorkspacePanelMap {
  pane: { readonly paneId: string }
}

interface WorkspaceRuntimeContextValue {
  readonly filesById: ReadonlyMap<string, WorkspaceFile>
  readonly noteContents: Readonly<Record<string, string>>
  readonly noteDrafts: Readonly<Record<string, string>>
  readonly starredIds: ReadonlySet<string>
  readonly recentFiles: readonly WorkspaceFile[]
  readonly onDraftChange: (fileId: string, nextContent: string) => void
  readonly onSaveNote: (fileId: string, content: string) => void
  readonly onToggleStar: (fileId: string) => void
  readonly onOpenEphemeral: (resource: ViewerResource) => void
  readonly onNewNote: () => void
  readonly onImportClick: () => void
  readonly onOpenCommandPalette: () => void
  readonly onOpenFile: (fileId: string) => void
}

const NOTES_STORAGE_KEY = 'kumi-workspace:notes:v1'
const STARS_STORAGE_KEY = 'kumi-workspace:stars:v1'
const DEFAULT_OPEN_FILE_IDS = [
  'file-product-roadmap',
  'file-kumi-spec',
  'file-bundle-budgets'
] as const
const DEFAULT_STARRED_IDS = ['file-product-roadmap', 'file-kumi-spec'] as const

const WorkspaceRuntimeContext = createContext<WorkspaceRuntimeContextValue | null>(null)

function useWorkspaceRuntime(): WorkspaceRuntimeContextValue {
  const ctx = useContext(WorkspaceRuntimeContext)
  if (!ctx) {
    throw new Error('WorkspaceRuntimeContext must be used inside App')
  }
  return ctx
}

function loadPersistedNotes(initialFiles: readonly WorkspaceFile[]): Record<string, string> {
  const defaults: Record<string, string> = {}
  for (const file of initialFiles) {
    if (file.editable && file.resource.source.kind === 'text') {
      defaults[file.id] = file.resource.source.text
    }
  }
  if (typeof window === 'undefined') {
    return defaults
  }
  try {
    const raw = window.localStorage.getItem(NOTES_STORAGE_KEY)
    if (!raw) return defaults
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return defaults
    const merged = { ...defaults }
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') {
        merged[key] = value
      }
    }
    return merged
  } catch {
    // Why: localStorage may be inaccessible or corrupted in restricted/private browser contexts.
    return defaults
  }
}

function persistNotes(notes: Readonly<Record<string, string>>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes))
  } catch {
    // Why: ignore storage quota errors so note editing remains uninterrupted.
  }
}

function loadPersistedStars(): ReadonlySet<string> {
  if (typeof window === 'undefined') {
    return new Set(DEFAULT_STARRED_IDS)
  }
  try {
    const raw = window.localStorage.getItem(STARS_STORAGE_KEY)
    if (!raw) return new Set(DEFAULT_STARRED_IDS)
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set(DEFAULT_STARRED_IDS)
    const valid = parsed.filter((item): item is string => typeof item === 'string')
    return new Set(valid)
  } catch {
    // Why: ignore malformed star metadata in localStorage.
    return new Set(DEFAULT_STARRED_IDS)
  }
}

function persistStars(stars: ReadonlySet<string>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STARS_STORAGE_KEY, JSON.stringify(Array.from(stars)))
  } catch {
    // Why: ignore storage write failures in private/restricted browser modes.
  }
}

function mapViewerStatus(status: ViewerStatus): TabStatus {
  if (status === 'loading') return 'loading'
  if (status === 'error') return 'error'
  return 'idle'
}

function collectPaneLeaves(node: PanelNode | null): PanelLeafNode[] {
  if (!node) return []
  if (node.type === 'leaf') return [node]
  const out: PanelLeafNode[] = []
  for (const child of node.children) {
    out.push(...collectPaneLeaves(child))
  }
  return out
}

function getLeafPaneId(leaf: PanelLeafNode): string {
  return leaf.activeItemId ?? leaf.items[0]?.id ?? leaf.id
}

function findLeafByPaneId(node: PanelNode | null, paneId: string): PanelLeafNode | null {
  for (const leaf of collectPaneLeaves(node)) {
    if (leaf.items.some((item) => item.id === paneId) || leaf.id === paneId) {
      return leaf
    }
  }
  return null
}

function isFileTabParams(value: unknown): value is { readonly fileId: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'fileId' in value &&
    typeof (value as { readonly fileId?: unknown }).fileId === 'string' // Why: runtime narrowing of generic TabItem params.
  )
}

function isEphemeralTabParams(value: unknown): value is { readonly resource: ViewerResource } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'resource' in value &&
    typeof (value as { readonly resource?: unknown }).resource === 'object' // Why: runtime narrowing of generic TabItem params.
  )
}

function isOsFileDrag(dataTransfer: DataTransfer): boolean {
  const types = Array.from(dataTransfer.types)
  return types.includes('Files') && !types.includes('application/x-kumi-file')
}

function openTabCopyInController(
  targetCtrl: TabController<WorkspaceTabMap>,
  tab: TabItem<unknown>
): void {
  if (tab.type === 'file' && isFileTabParams(tab.params)) {
    targetCtrl.open({
      type: 'file',
      params: { fileId: tab.params.fileId },
      pinned: Boolean(tab.pinned)
    })
    return
  }
  if (tab.type === 'ephemeral' && isEphemeralTabParams(tab.params)) {
    targetCtrl.open({
      type: 'ephemeral',
      params: { resource: tab.params.resource },
      pinned: Boolean(tab.pinned)
    })
    return
  }
  if (tab.type === 'settings') {
    targetCtrl.open({
      type: 'settings',
      params: {},
      pinned: Boolean(tab.pinned)
    })
  }
}

function FileTabHost({
  fileId,
  onStatusChange,
  onDirtyChange
}: {
  readonly fileId: string
  readonly onStatusChange: (status: ViewerStatus) => void
  readonly onDirtyChange: (dirty: boolean) => void
}): ReactNode {
  const runtime = useWorkspaceRuntime()
  const { settings } = useStudioSettings()
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])
  const file = runtime.filesById.get(fileId)

  if (!file) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-kumi-fg-muted">
        Document not found in workspace.
      </div>
    )
  }

  if (file.editable) {
    const savedContent =
      runtime.noteContents[file.id] ??
      (file.resource.source.kind === 'text' ? file.resource.source.text : '')
    const draftContent = runtime.noteDrafts[file.id] ?? savedContent
    return (
      <NoteEditorView
        fileId={file.id}
        fileName={file.name}
        savedContent={savedContent}
        draftContent={draftContent}
        isStarred={runtime.starredIds.has(file.id)}
        onDraftChange={runtime.onDraftChange}
        onSave={runtime.onSaveNote}
        onDirtyChange={onDirtyChange}
        onToggleStar={runtime.onToggleStar}
        onOpenResource={runtime.onOpenEphemeral}
      />
    )
  }

  return (
    <FileViewer
      resource={file.resource}
      registry={viewerRegistry}
      toolbar="embedded"
      defaultRailDocked={settings.viewerDefaultRailDocked}
      onDownload={(res) => {
        void downloadWorkspaceResource(res)
      }}
      onStatusChange={onStatusChange}
      onOpenResource={runtime.onOpenEphemeral}
      className="h-full"
    />
  )
}

function EphemeralFileTabHost({
  resource,
  onStatusChange
}: {
  readonly resource: ViewerResource
  readonly onStatusChange: (status: ViewerStatus) => void
}): ReactNode {
  const runtime = useWorkspaceRuntime()
  const { settings } = useStudioSettings()
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])

  return (
    <FileViewer
      resource={resource}
      registry={viewerRegistry}
      toolbar="embedded"
      defaultRailDocked={settings.viewerDefaultRailDocked}
      onDownload={(res) => {
        void downloadWorkspaceResource(res)
      }}
      onStatusChange={onStatusChange}
      onOpenResource={runtime.onOpenEphemeral}
      className="h-full"
    />
  )
}

interface PaneSurfaceProps {
  readonly paneId: string
  readonly leafId: string
  readonly controller: TabController<WorkspaceTabMap>
  readonly showInlineBar: boolean
  readonly maximized: boolean
  readonly settings: StudioSettings
  readonly newTabMenuItems: readonly TabMenuItem[]
  readonly onSplitPane: (leafId: string) => void
  readonly onToggleMaximize: (leafId: string) => void
  readonly onClosePane: (leafId: string) => void
  readonly onPaneEmpty: (paneId: string) => void
  readonly onTearOut: (paneId: string, tab: TabItem<unknown>, pointer: TabPointerPayload) => void
  readonly onExternalDrop: (paneId: string, dataTransfer: DataTransfer, targetIndex: number) => void
  readonly onNewNoteInPane: (paneId: string) => void
}

function PaneSurface({
  paneId,
  leafId,
  controller,
  showInlineBar,
  maximized,
  settings,
  newTabMenuItems,
  onSplitPane,
  onToggleMaximize,
  onClosePane,
  onPaneEmpty,
  onTearOut,
  onExternalDrop,
  onNewNoteInPane
}: PaneSurfaceProps): ReactNode {
  const runtime = useWorkspaceRuntime()

  const paneActionsTrailing = (
    <div className="flex items-center gap-0.5 ps-1">
      <button
        type="button"
        aria-label="Split pane right"
        title="Split Right"
        onClick={() => onSplitPane(leafId)}
        className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
      >
        <Columns2 size={13} />
      </button>
      <button
        type="button"
        aria-label={maximized ? 'Restore pane' : 'Maximize pane'}
        title={maximized ? 'Restore Pane (Esc)' : 'Maximize Pane'}
        onClick={() => onToggleMaximize(leafId)}
        className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
      >
        {maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
      </button>
      <button
        type="button"
        aria-label="Close pane"
        title="Close Pane"
        onClick={() => onClosePane(leafId)}
        className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
      >
        <X size={13} />
      </button>
    </div>
  )

  return (
    <TabGroup.Root
      controller={controller}
      allowCloseLast={settings.tabAllowCloseLast}
      onEmpty={() => onPaneEmpty(paneId)}
    >
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-kumi-surface">
        {showInlineBar ? (
          settings.tabEnableDnd ? (
            <SortableTabBar
              dndGroupId={paneId}
              variant="underline"
              size="sm"
              overflowMode="shrink"
              contextMenu={settings.tabContextMenu}
              closeButtonVisibility={settings.tabCloseButtonVisibility}
              onNewTab={() => onNewNoteInPane(paneId)}
              newTabMenuItems={newTabMenuItems}
              trailing={paneActionsTrailing}
              onTearOut={(tab, ptr) => onTearOut(paneId, tab, ptr)}
              onExternalDrop={(dt, idx) => onExternalDrop(paneId, dt, idx)}
            />
          ) : (
            <TabGroup.Bar
              variant="underline"
              size="sm"
              overflowMode="shrink"
              contextMenu={settings.tabContextMenu}
              closeButtonVisibility={settings.tabCloseButtonVisibility}
              onNewTab={() => onNewNoteInPane(paneId)}
              newTabMenuItems={newTabMenuItems}
              trailing={paneActionsTrailing}
            />
          )
        ) : null}

        <TabGroup.Viewport
          keepAlive
          className="min-h-0 flex-1"
          emptyState={
            <WelcomeView
              recentFiles={runtime.recentFiles}
              onNewNote={runtime.onNewNote}
              onImportFiles={runtime.onImportClick}
              onOpenCommandPalette={runtime.onOpenCommandPalette}
              onOpenFile={runtime.onOpenFile}
            />
          }
        />
      </div>
    </TabGroup.Root>
  )
}

function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

export function App(): ReactNode {
  const [settings, setSettings] = useState<StudioSettings>(() => loadPersistedSettings())
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>('explorer')
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [settingsCategory, setSettingsCategory] = useState<SettingsCategoryId>('appearance')
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [osDropActive, setOsDropActive] = useState(false)
  const systemPrefersDark = useSystemDarkMode()

  const [files, setFiles] = useState<readonly WorkspaceFile[]>(() => createInitialWorkspaceFiles())
  const [noteContents, setNoteContents] = useState<Record<string, string>>(() =>
    loadPersistedNotes(createInitialWorkspaceFiles())
  )
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>(() =>
    loadPersistedNotes(createInitialWorkspaceFiles())
  )
  const [starredIds, setStarredIds] = useState<ReadonlySet<string>>(() => loadPersistedStars())
  const [recentFileIds, setRecentFileIds] = useState<readonly string[]>(() => [
    ...DEFAULT_OPEN_FILE_IDS
  ])
  const [recentlyClosed, setRecentlyClosed] = useState<readonly RecentlyClosedEntry[]>([])

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const osDragDepthRef = useRef(0)
  const suppressCloseRecordRef = useRef(false)
  const paneIdCounterRef = useRef(1)

  const filesById = useMemo(() => {
    const map = new Map<string, WorkspaceFile>()
    for (const file of files) {
      map.set(file.id, file)
    }
    return map
  }, [files])

  const filesByIdRef = useRef<ReadonlyMap<string, WorkspaceFile>>(filesById)
  filesByIdRef.current = filesById

  const dirtyFileIds = useMemo<ReadonlySet<string>>(() => {
    const dirty = new Set<string>()
    for (const file of files) {
      if (!file.editable) continue
      const saved =
        noteContents[file.id] ??
        (file.resource.source.kind === 'text' ? file.resource.source.text : '')
      const draft = noteDrafts[file.id] ?? saved
      if (draft !== saved) {
        dirty.add(file.id)
      }
    }
    return dirty
  }, [files, noteContents, noteDrafts])

  const resolvedTheme: 'light' | 'dark' =
    settings.themeMode === 'system' ? (systemPrefersDark ? 'dark' : 'light') : settings.themeMode

  useEffect(() => {
    persistSettings(settings)
  }, [settings])

  useEffect(() => {
    persistNotes(noteContents)
  }, [noteContents])

  useEffect(() => {
    persistStars(starredIds)
  }, [starredIds])

  const updateSettings = useCallback((patch: Partial<StudioSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      if (patch.workbenchLayout === 'sidebar' && prev.workbenchLayout !== 'sidebar') {
        setSidebarOpen(true)
      }
      return next
    })
  }, [])

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_STUDIO_SETTINGS)
  }, [])

  // Shared TabRegistry reused across every pane TabController so cross-pane DnD transfer works natively.
  const tabRegistry = useMemo(() => {
    return createTabRegistry<WorkspaceTabMap>()
      .register('file', {
        title: ({ fileId }) => filesByIdRef.current.get(fileId)?.name ?? 'Document',
        icon: ({ fileId }) => {
          const file = filesByIdRef.current.get(fileId)
          return renderWorkspaceFileIcon(file?.extension, file?.editable, 14)
        },
        dedupeKey: ({ fileId }) => `file:${fileId}`,
        keepAlive: true,
        onBeforeClose: (tab) => {
          if (!suppressCloseRecordRef.current) {
            const file = filesByIdRef.current.get(tab.params.fileId)
            if (file) {
              setRecentlyClosed((prev) => {
                const filtered = prev.filter((item) => item.fileId !== file.id)
                return [
                  {
                    fileId: file.id,
                    name: file.name,
                    extension: file.extension,
                    editable: file.editable,
                    closedAt: Date.now()
                  },
                  ...filtered
                ].slice(0, 10)
              })
            }
          }
          return true
        },
        render: ({ tab, actions }) => (
          <FileTabHost
            fileId={tab.params.fileId}
            onStatusChange={(status) => actions.setStatus(mapViewerStatus(status))}
            onDirtyChange={(dirty) => actions.setDirty(dirty)}
          />
        )
      })
      .register('ephemeral', {
        title: ({ resource }) => resource.name,
        icon: ({ resource }) => renderWorkspaceFileIcon(resource.extension, false, 14),
        dedupeKey: ({ resource }) => `ephemeral:${resource.id ?? resource.name}`,
        keepAlive: true,
        render: ({ tab, actions }) => (
          <EphemeralFileTabHost
            resource={tab.params.resource}
            onStatusChange={(status) => actions.setStatus(mapViewerStatus(status))}
          />
        )
      })
      .register('settings', {
        title: 'Settings',
        icon: <Settings size={14} />,
        dedupeKey: () => 'settings',
        keepAlive: true,
        render: () => <SettingsView />
      })
  }, [])

  const paneControllersRef = useRef<Map<string, TabController<WorkspaceTabMap>>>(new Map())

  const ensurePaneController = useCallback(
    (paneId: string): TabController<WorkspaceTabMap> => {
      const existing = paneControllersRef.current.get(paneId)
      if (existing) return existing
      const created = createTabController({ registry: tabRegistry })
      paneControllersRef.current.set(paneId, created)
      return created
    },
    [tabRegistry]
  )

  // Initialize pane-1 with 3 real open tabs (Product Roadmap active, PDF spec, XLSX budgets).
  const initialPaneInitializedRef = useRef(false)
  if (!initialPaneInitializedRef.current) {
    initialPaneInitializedRef.current = true
    const primary = ensurePaneController('pane-1')
    for (const fileId of DEFAULT_OPEN_FILE_IDS) {
      primary.open({ type: 'file', params: { fileId } })
    }
    const firstTab = primary.getSnapshot().tabs[0]
    if (firstTab) {
      primary.activate(firstTab.id)
    }
  }

  const panelController = useMemo(
    () =>
      createPanelController<WorkspacePanelMap>({
        initialRoot: {
          type: 'leaf',
          id: 'pane-1',
          items: [
            {
              id: 'pane-1',
              title: 'Pane 1',
              type: 'pane',
              params: { paneId: 'pane-1' }
            }
          ],
          activeItemId: 'pane-1'
        },
        initialActivePanelId: 'pane-1'
      }),
    []
  )

  const panelSnapshot = useSyncExternalStore(
    panelController.subscribe,
    panelController.getSnapshot,
    panelController.getServerSnapshot
  )

  const leaves = useMemo(() => collectPaneLeaves(panelSnapshot.root), [panelSnapshot.root])
  const paneCount = leaves.length
  const isGrouped = leaves.length === 1 && (leaves[0]?.items.length ?? 0) >= 2
  const isMultiPane = paneCount > 1 || isGrouped

  const activeLeaf = useMemo(() => {
    if (panelSnapshot.activePanelId) {
      const found = leaves.find((leaf) => leaf.id === panelSnapshot.activePanelId)
      if (found) return found
    }
    return leaves[0] ?? null
  }, [leaves, panelSnapshot.activePanelId])

  const activePaneId = activeLeaf ? getLeafPaneId(activeLeaf) : 'pane-1'
  const activeTabController = ensurePaneController(activePaneId)
  const activePaneSnapshot = useSyncExternalStore(
    activeTabController.subscribe,
    activeTabController.getSnapshot,
    activeTabController.getServerSnapshot
  )

  const solePaneId = !isMultiPane && leaves[0] ? getLeafPaneId(leaves[0]) : null
  const solePaneController = solePaneId ? ensurePaneController(solePaneId) : null

  const activeTab = useMemo(
    () => activePaneSnapshot.tabs.find((tab) => tab.id === activePaneSnapshot.activeId) ?? null,
    [activePaneSnapshot.activeId, activePaneSnapshot.tabs]
  )

  const activeFileId =
    activeTab?.type === 'file' && isFileTabParams(activeTab.params) ? activeTab.params.fileId : null
  const activeFile = activeFileId ? (filesById.get(activeFileId) ?? null) : null
  const isSettingsActive = activeTab?.type === 'settings'

  // Wire TabGroup keyboard shortcuts (Cmd/Ctrl+W, Cmd/Ctrl+Shift+T, Cmd/Ctrl+1..9, Ctrl+Tab) to the active pane.
  useTabShortcuts({ controller: activeTabController })

  const allocatePaneId = useCallback((): string => {
    paneIdCounterRef.current += 1
    return `pane-${paneIdCounterRef.current}`
  }, [])

  const recordRecentFile = useCallback((fileId: string) => {
    setRecentFileIds((prev) => [fileId, ...prev.filter((id) => id !== fileId)].slice(0, 12))
    setRecentlyClosed((prev) => prev.filter((item) => item.fileId !== fileId))
  }, [])

  const openFileInPane = useCallback(
    (paneId: string, fileId: string, options?: { readonly preview?: boolean }) => {
      const ctrl = ensurePaneController(paneId)
      const existing = ctrl
        .getSnapshot()
        .tabs.find(
          (tab) =>
            tab.type === 'file' && isFileTabParams(tab.params) && tab.params.fileId === fileId
        )
      if (existing) {
        ctrl.activate(existing.id)
        if (options?.preview === false && existing.preview) {
          ctrl.keepOpen(existing.id)
        }
      } else {
        ctrl.open({
          type: 'file',
          params: { fileId },
          preview: options?.preview ?? false
        })
      }
      recordRecentFile(fileId)
      const leaf = findLeafByPaneId(panelController.getSnapshot().root, paneId)
      if (leaf) {
        panelController.focusPanel(leaf.id)
      }
    },
    [ensurePaneController, panelController, recordRecentFile]
  )

  const openFileInActivePane = useCallback(
    (fileId: string, options?: { readonly preview?: boolean }) => {
      openFileInPane(activePaneId, fileId, options)
    },
    [activePaneId, openFileInPane]
  )

  const splitLeafWithNewPane = useCallback(
    (
      anchorLeafId: string,
      edge: PanelSplitEdge,
      populate: (ctrl: TabController<WorkspaceTabMap>) => void
    ) => {
      const nextPaneId = allocatePaneId()
      const nextCtrl = ensurePaneController(nextPaneId)
      populate(nextCtrl)
      panelController.split(anchorLeafId, edge, {
        id: nextPaneId,
        type: 'pane',
        title: `Pane ${paneIdCounterRef.current}`,
        params: { paneId: nextPaneId }
      })
    },
    [allocatePaneId, ensurePaneController, panelController]
  )

  const openFileToSide = useCallback(
    (fileId: string) => {
      const currentLeaves = collectPaneLeaves(panelController.getSnapshot().root)
      const sourceLeaf =
        currentLeaves.find((l) => l.id === panelController.getSnapshot().activePanelId) ??
        currentLeaves[0]
      if (!sourceLeaf) return

      if (currentLeaves.length === 1) {
        splitLeafWithNewPane(sourceLeaf.id, 'right', (ctrl) => {
          ctrl.open({ type: 'file', params: { fileId } })
        })
        recordRecentFile(fileId)
        return
      }

      const otherLeaf = currentLeaves.find((l) => l.id !== sourceLeaf.id) ?? sourceLeaf
      openFileInPane(getLeafPaneId(otherLeaf), fileId, { preview: false })
    },
    [openFileInPane, panelController, recordRecentFile, splitLeafWithNewPane]
  )

  const splitPaneRight = useCallback(
    (targetLeafId?: string) => {
      const snap = panelController.getSnapshot()
      const currentLeaves = collectPaneLeaves(snap.root)
      const sourceLeaf =
        (targetLeafId ? currentLeaves.find((l) => l.id === targetLeafId) : null) ??
        currentLeaves.find((l) => l.id === snap.activePanelId) ??
        currentLeaves[0]
      if (!sourceLeaf) return

      const sourcePaneId = getLeafPaneId(sourceLeaf)
      const sourceCtrl = ensurePaneController(sourcePaneId)
      const sourceSnap = sourceCtrl.getSnapshot()
      const sourceActiveTab = sourceSnap.tabs.find((t) => t.id === sourceSnap.activeId) ?? null

      splitLeafWithNewPane(sourceLeaf.id, 'right', (nextCtrl) => {
        if (sourceActiveTab) {
          openTabCopyInController(nextCtrl, sourceActiveTab)
        } else {
          const fallbackFile = files.find((f) => f.id === 'file-kumi-spec') ?? files[0]
          if (fallbackFile) {
            nextCtrl.open({ type: 'file', params: { fileId: fallbackFile.id } })
          }
        }
      })
    },
    [ensurePaneController, files, panelController, splitLeafWithNewPane]
  )

  const handleToggleGroupedMode = useCallback(() => {
    const snap = panelController.getSnapshot()
    const currentLeaves = collectPaneLeaves(snap.root)
    const currentlyGrouped =
      currentLeaves.length === 1 && (currentLeaves[0]?.items.length ?? 0) >= 2

    if (currentlyGrouped) {
      panelController.setLayoutMode('split')
      return
    }

    if (currentLeaves.length >= 2) {
      panelController.setLayoutMode('grouped')
      return
    }

    // From a single pane, split a second document pane first and immediately group them into a PanelGroup stack.
    const soleLeaf = currentLeaves[0]
    if (!soleLeaf) return
    const soleId = getLeafPaneId(soleLeaf)
    const soleCtrl = ensurePaneController(soleId)
    const soleTabs = soleCtrl.getSnapshot().tabs
    const alternateTab =
      soleTabs.find((tab) => tab.id !== soleCtrl.getSnapshot().activeId) ?? soleTabs[0] ?? null

    splitLeafWithNewPane(soleLeaf.id, 'right', (nextCtrl) => {
      if (alternateTab) {
        openTabCopyInController(nextCtrl, alternateTab)
      } else {
        const fallbackFile = files.find((f) => f.id === 'file-kumi-spec') ?? files[0]
        if (fallbackFile) {
          nextCtrl.open({ type: 'file', params: { fileId: fallbackFile.id } })
        }
      }
    })
    panelController.setLayoutMode('grouped')
  }, [ensurePaneController, files, panelController, splitLeafWithNewPane])

  const handleMergePanes = useCallback(() => {
    const snap = panelController.getSnapshot()
    const currentLeaves = collectPaneLeaves(snap.root)
    if (currentLeaves.length === 0) return

    const currentlyGrouped =
      currentLeaves.length === 1 && (currentLeaves[0]?.items.length ?? 0) >= 2
    if (currentLeaves.length <= 1 && !currentlyGrouped) return

    const targetLeaf = currentLeaves.find((l) => l.id === snap.activePanelId) ?? currentLeaves[0]
    if (!targetLeaf) return
    const targetPaneId = getLeafPaneId(targetLeaf)
    const targetCtrl = ensurePaneController(targetPaneId)
    const previousActiveId = targetCtrl.getSnapshot().activeId

    suppressCloseRecordRef.current = true
    try {
      if (currentlyGrouped) {
        for (const item of targetLeaf.items) {
          if (item.id === targetPaneId) continue
          const otherCtrl = paneControllersRef.current.get(item.id)
          if (otherCtrl) {
            for (const tab of otherCtrl.getSnapshot().tabs) {
              openTabCopyInController(targetCtrl, tab)
            }
            paneControllersRef.current.delete(item.id)
          }
          panelController.closeItem(item.id)
        }
      } else {
        for (const leaf of currentLeaves) {
          if (leaf.id === targetLeaf.id) continue
          for (const item of leaf.items) {
            const otherCtrl = paneControllersRef.current.get(item.id)
            if (otherCtrl) {
              for (const tab of otherCtrl.getSnapshot().tabs) {
                openTabCopyInController(targetCtrl, tab)
              }
              paneControllersRef.current.delete(item.id)
            }
          }
          panelController.closePanel(leaf.id)
        }
      }
      if (previousActiveId) {
        targetCtrl.activate(previousActiveId)
      }
      if (panelController.getSnapshot().maximizedPanelId) {
        panelController.unmaximizePanel()
      }
    } finally {
      suppressCloseRecordRef.current = false
    }
  }, [ensurePaneController, panelController])

  const handleClosePane = useCallback(
    (leafId: string) => {
      const currentLeaves = collectPaneLeaves(panelController.getSnapshot().root)
      const targetLeaf = currentLeaves.find((l) => l.id === leafId)
      if (!targetLeaf) return
      if (targetLeaf.items.length > 1) {
        const activeId = getLeafPaneId(targetLeaf)
        panelController.closeItem(activeId)
        paneControllersRef.current.delete(activeId)
        return
      }
      if (currentLeaves.length <= 1) return
      const paneId = getLeafPaneId(targetLeaf)
      panelController.closePanel(leafId)
      paneControllersRef.current.delete(paneId)
    },
    [panelController]
  )

  const handleToggleMaximizePane = useCallback(
    (leafId: string) => {
      if (panelController.getSnapshot().maximizedPanelId === leafId) {
        panelController.unmaximizePanel()
      } else {
        panelController.maximizePanel(leafId)
      }
    },
    [panelController]
  )

  const handlePaneEmpty = useCallback(
    (paneId: string) => {
      const currentLeaves = collectPaneLeaves(panelController.getSnapshot().root)
      const leaf = findLeafByPaneId(panelController.getSnapshot().root, paneId)
      if (!leaf) return
      if (leaf.items.length > 1) {
        panelController.closeItem(paneId)
        paneControllersRef.current.delete(paneId)
        return
      }
      if (currentLeaves.length <= 1) return
      panelController.closePanel(leaf.id)
      paneControllersRef.current.delete(paneId)
    },
    [panelController]
  )

  const handleNewNoteInPane = useCallback(
    (paneId: string) => {
      const { file, initialContent } = createNewNoteFile(files)
      setFiles((prev) => [file, ...prev])
      setNoteContents((prev) => ({ ...prev, [file.id]: initialContent }))
      setNoteDrafts((prev) => ({ ...prev, [file.id]: initialContent }))
      const nextMap = new Map(filesByIdRef.current)
      nextMap.set(file.id, file)
      filesByIdRef.current = nextMap
      openFileInPane(paneId, file.id, { preview: false })
    },
    [files, openFileInPane]
  )

  const handleNewNote = useCallback(() => {
    handleNewNoteInPane(activePaneId)
  }, [activePaneId, handleNewNoteInPane])

  const handleCreateNoteFromScratchpad = useCallback(
    (content: string) => {
      const { file } = createNewNoteFile(files)
      const noteFile: WorkspaceFile = {
        ...file,
        searchableText: content,
        resource: {
          ...file.resource,
          source: { kind: 'text', text: content }
        }
      }
      setFiles((prev) => [noteFile, ...prev])
      setNoteContents((prev) => ({ ...prev, [noteFile.id]: content }))
      setNoteDrafts((prev) => ({ ...prev, [noteFile.id]: content }))
      const nextMap = new Map(filesByIdRef.current)
      nextMap.set(noteFile.id, noteFile)
      filesByIdRef.current = nextMap
      openFileInPane(activePaneId, noteFile.id, { preview: false })
    },
    [activePaneId, files, openFileInPane]
  )

  const openEphemeralResource = useCallback(
    (resource: ViewerResource) => {
      activeTabController.open({
        type: 'ephemeral',
        params: { resource }
      })
    },
    [activeTabController]
  )

  const openSettings = useCallback(
    (category?: SettingsCategoryId) => {
      if (category) {
        setSettingsCategory(category)
      }
      activeTabController.open({
        type: 'settings',
        params: { category }
      })
    },
    [activeTabController]
  )

  const handleImportFileList = useCallback(
    async (fileList: FileList | readonly File[], targetPaneId?: string) => {
      if (fileList.length === 0) return
      const imported = await importLocalFiles(fileList)
      if (imported.length === 0) return

      setFiles((prev) => [...prev, ...imported])
      const nextMap = new Map(filesByIdRef.current)
      for (const file of imported) {
        nextMap.set(file.id, file)
        if (file.editable && file.resource.source.kind === 'text') {
          const text = file.resource.source.text
          setNoteContents((prev) => ({ ...prev, [file.id]: text }))
          setNoteDrafts((prev) => ({ ...prev, [file.id]: text }))
        }
      }
      filesByIdRef.current = nextMap

      const destPane = targetPaneId ?? activePaneId
      for (const file of imported) {
        openFileInPane(destPane, file.id, { preview: false })
      }
    },
    [activePaneId, openFileInPane]
  )

  const triggerImportPicker = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const handleFileInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const selected = event.target.files
      if (selected && selected.length > 0) {
        void handleImportFileList(selected)
      }
      event.target.value = ''
    },
    [handleImportFileList]
  )

  const handleDraftChange = useCallback((fileId: string, nextContent: string) => {
    setNoteDrafts((prev) => ({ ...prev, [fileId]: nextContent }))
  }, [])

  const handleSaveNote = useCallback((fileId: string, content: string) => {
    setNoteContents((prev) => ({ ...prev, [fileId]: content }))
    setNoteDrafts((prev) => ({ ...prev, [fileId]: content }))
    setFiles((prev) =>
      prev.map((file) =>
        file.id === fileId
          ? {
              ...file,
              searchableText: content,
              resource: {
                ...file.resource,
                source: { kind: 'text', text: content }
              }
            }
          : file
      )
    )
  }, [])

  const handleToggleStar = useCallback((fileId: string) => {
    setStarredIds((prev) => {
      const next = new Set(prev)
      if (next.has(fileId)) {
        next.delete(fileId)
      } else {
        next.add(fileId)
      }
      return next
    })
  }, [])

  const handleTabTearOut = useCallback(
    (sourcePaneId: string, tab: TabItem<unknown>, pointer: TabPointerPayload) => {
      const sourceCtrl = paneControllersRef.current.get(sourcePaneId)
      const snap = panelController.getSnapshot()
      const currentLeaves = collectPaneLeaves(snap.root)
      const sourceLeaf = findLeafByPaneId(snap.root, sourcePaneId)
      if (!sourceCtrl || !sourceLeaf) return

      // Don't tear out the sole remaining tab when only one pane exists.
      if (currentLeaves.length === 1 && sourceCtrl.getSnapshot().tabs.length <= 1) {
        return
      }

      const target = panelController.hitTestDropZone(pointer.clientX, pointer.clientY)
      suppressCloseRecordRef.current = true

      if (
        target &&
        target.zone === 'center' &&
        target.targetPanelId &&
        target.targetPanelId !== sourceLeaf.id
      ) {
        const destLeaf = currentLeaves.find((l) => l.id === target.targetPanelId)
        if (destLeaf) {
          const destCtrl = ensurePaneController(getLeafPaneId(destLeaf))
          openTabCopyInController(destCtrl, tab)
          panelController.focusPanel(destLeaf.id)
          void sourceCtrl.close(tab.id).finally(() => {
            suppressCloseRecordRef.current = false
          })
          return
        }
      }

      const edge: PanelSplitEdge = target && target.zone !== 'center' ? target.zone : 'right'
      const anchorLeafId = target?.targetPanelId ?? sourceLeaf.id

      splitLeafWithNewPane(anchorLeafId, edge, (nextCtrl) => {
        openTabCopyInController(nextCtrl, tab)
      })
      void sourceCtrl.close(tab.id).finally(() => {
        suppressCloseRecordRef.current = false
      })
    },
    [ensurePaneController, panelController, splitLeafWithNewPane]
  )

  const handleTabBarExternalDrop = useCallback(
    (paneId: string, dataTransfer: DataTransfer, _targetIndex: number) => {
      const fileId = dataTransfer.getData('application/x-kumi-file')
      if (fileId && filesByIdRef.current.has(fileId)) {
        openFileInPane(paneId, fileId, { preview: false })
        return
      }
      if (dataTransfer.files && dataTransfer.files.length > 0) {
        void handleImportFileList(dataTransfer.files, paneId)
      }
    },
    [handleImportFileList, openFileInPane]
  )

  const handlePanelExternalDrop = useCallback(
    (dataTransfer: DataTransfer, target: PanelDropTarget) => {
      const fileId = dataTransfer.getData('application/x-kumi-file')
      if (fileId && filesByIdRef.current.has(fileId)) {
        const snap = panelController.getSnapshot()
        const currentLeaves = collectPaneLeaves(snap.root)
        const targetLeaf =
          (target.targetPanelId
            ? currentLeaves.find((l) => l.id === target.targetPanelId)
            : null) ??
          currentLeaves.find((l) => l.id === snap.activePanelId) ??
          currentLeaves[0]
        if (!targetLeaf) return

        if (target.zone === 'center') {
          openFileInPane(getLeafPaneId(targetLeaf), fileId, { preview: false })
          return
        }

        splitLeafWithNewPane(targetLeaf.id, target.zone, (ctrl) => {
          ctrl.open({ type: 'file', params: { fileId } })
        })
        recordRecentFile(fileId)
        return
      }

      if (dataTransfer.files && dataTransfer.files.length > 0) {
        const snap = panelController.getSnapshot()
        const currentLeaves = collectPaneLeaves(snap.root)
        const targetLeaf =
          (target.targetPanelId
            ? currentLeaves.find((l) => l.id === target.targetPanelId)
            : null) ?? currentLeaves[0]
        const destPaneId = targetLeaf ? getLeafPaneId(targetLeaf) : activePaneId
        void handleImportFileList(dataTransfer.files, destPaneId)
      }
    },
    [
      activePaneId,
      handleImportFileList,
      openFileInPane,
      panelController,
      recordRecentFile,
      splitLeafWithNewPane
    ]
  )

  // Functional Back / Forward navigation history across the active pane's tabs.
  const [historyState, setHistoryState] = useState<{
    readonly stack: readonly { readonly paneId: string; readonly tabId: string }[]
    readonly index: number
  }>({
    stack: [],
    index: -1
  })
  const skipHistoryPushRef = useRef(false)

  useEffect(() => {
    const tabId = activePaneSnapshot.activeId
    if (!tabId) return
    if (skipHistoryPushRef.current) {
      skipHistoryPushRef.current = false
      return
    }
    setHistoryState((prev) => {
      const current = prev.stack[prev.index]
      if (current && current.paneId === activePaneId && current.tabId === tabId) {
        return prev
      }
      const nextStack = [
        ...prev.stack.slice(0, prev.index + 1),
        { paneId: activePaneId, tabId }
      ].slice(-30)
      return { stack: nextStack, index: nextStack.length - 1 }
    })
  }, [activePaneId, activePaneSnapshot.activeId])

  const canGoBack = historyState.index > 0
  const canGoForward = historyState.index >= 0 && historyState.index < historyState.stack.length - 1

  const navigateHistory = useCallback(
    (delta: -1 | 1) => {
      const targetIdx = historyState.index + delta
      const entry = historyState.stack[targetIdx]
      if (!entry) return
      const ctrl = paneControllersRef.current.get(entry.paneId)
      if (!ctrl) return
      if (!ctrl.getSnapshot().tabs.some((t) => t.id === entry.tabId)) return
      skipHistoryPushRef.current = true
      setHistoryState((prev) => ({ ...prev, index: targetIdx }))
      const leaf = findLeafByPaneId(panelController.getSnapshot().root, entry.paneId)
      if (leaf) {
        panelController.focusPanel(leaf.id)
      }
      ctrl.activate(entry.tabId)
    },
    [historyState.index, historyState.stack, panelController]
  )

  // Global keyboard shortcuts: Cmd/Ctrl+K, Cmd/Ctrl+B, Cmd/Ctrl+\, Cmd/Ctrl+,, Cmd/Ctrl+S.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return
      const mod = (event.metaKey || event.ctrlKey) && !event.altKey
      if (!mod) return
      const key = event.key.toLowerCase()

      if (key === 'k') {
        event.preventDefault()
        setCommandPaletteOpen((prev) => !prev)
        return
      }
      if (key === 'b' && !event.shiftKey) {
        event.preventDefault()
        setSidebarOpen((prev) => !prev)
        return
      }
      if (event.key === '\\' && !event.shiftKey) {
        event.preventDefault()
        splitPaneRight()
        return
      }
      if (event.key === ',' && !event.shiftKey) {
        event.preventDefault()
        openSettings()
        return
      }
      if (key === 's' && !event.shiftKey && activeFile?.editable) {
        event.preventDefault()
        const draft =
          noteDrafts[activeFile.id] ??
          noteContents[activeFile.id] ??
          (activeFile.resource.source.kind === 'text' ? activeFile.resource.source.text : '')
        handleSaveNote(activeFile.id, draft)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [activeFile, handleSaveNote, noteContents, noteDrafts, openSettings, splitPaneRight])

  // Root OS drag-and-drop file import handlers (ignores internal sidebar drags).
  const handleRootDragEnter = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!isOsFileDrag(event.dataTransfer)) return
    event.preventDefault()
    osDragDepthRef.current += 1
    setOsDropActive(true)
  }, [])

  const handleRootDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!isOsFileDrag(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }, [])

  const handleRootDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!isOsFileDrag(event.dataTransfer)) return
    osDragDepthRef.current = Math.max(0, osDragDepthRef.current - 1)
    if (osDragDepthRef.current === 0) {
      setOsDropActive(false)
    }
  }, [])

  const handleRootDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!isOsFileDrag(event.dataTransfer)) return
      event.preventDefault()
      osDragDepthRef.current = 0
      setOsDropActive(false)
      if (event.dataTransfer.files.length > 0) {
        void handleImportFileList(event.dataTransfer.files)
      }
    },
    [handleImportFileList]
  )

  const recentFiles = useMemo(
    () =>
      recentFileIds
        .map((id) => filesById.get(id))
        .filter((file): file is WorkspaceFile => file !== undefined),
    [filesById, recentFileIds]
  )

  const accentPreset =
    STUDIO_ACCENT_PRESETS.find((item) => item.id === settings.accentId) ?? STUDIO_ACCENT_PRESETS[0]
  const themeVars = createThemeVariables(
    accentPreset.accent ? { accent: accentPreset.accent, accentFg: accentPreset.accentFg } : {}
  )

  const settingsContextValue = useMemo<StudioSettingsContextValue>(
    () => ({
      settings,
      resolvedTheme,
      activeSettingsCategory: settingsCategory,
      setActiveSettingsCategory: setSettingsCategory,
      updateSettings,
      resetSettings,
      openSettings
    }),
    [openSettings, resetSettings, resolvedTheme, settings, settingsCategory, updateSettings]
  )

  const runtimeContextValue = useMemo<WorkspaceRuntimeContextValue>(
    () => ({
      filesById,
      noteContents,
      noteDrafts,
      starredIds,
      recentFiles,
      onDraftChange: handleDraftChange,
      onSaveNote: handleSaveNote,
      onToggleStar: handleToggleStar,
      onOpenEphemeral: openEphemeralResource,
      onNewNote: handleNewNote,
      onImportClick: triggerImportPicker,
      onOpenCommandPalette: () => setCommandPaletteOpen(true),
      onOpenFile: (id) => openFileInActivePane(id, { preview: false })
    }),
    [
      filesById,
      handleDraftChange,
      handleNewNote,
      handleSaveNote,
      handleToggleStar,
      noteContents,
      noteDrafts,
      openEphemeralResource,
      openFileInActivePane,
      recentFiles,
      starredIds,
      triggerImportPicker
    ]
  )

  const railItems = useMemo<readonly WorkbenchRailItem[]>(
    () => [
      { id: 'explorer', label: 'Explorer', icon: <FolderTree size={18} strokeWidth={1.75} /> },
      { id: 'search', label: 'Search Workspace', icon: <Search size={18} strokeWidth={1.75} /> },
      { id: 'recent', label: 'Recent & Starred', icon: <Clock size={18} strokeWidth={1.75} /> }
    ],
    []
  )

  const railFooterItems = useMemo<readonly WorkbenchRailFooterItem[]>(
    () => [
      {
        id: 'theme',
        label: resolvedTheme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme',
        icon:
          resolvedTheme === 'dark' ? (
            <Sun size={17} strokeWidth={1.75} />
          ) : (
            <Moon size={17} strokeWidth={1.75} />
          ),
        onSelect: () => updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })
      },
      {
        id: 'settings',
        label: 'Settings (⌘,)',
        icon: <Settings size={17} strokeWidth={1.75} />,
        active: isSettingsActive,
        onSelect: () => openSettings()
      }
    ],
    [isSettingsActive, openSettings, resolvedTheme, updateSettings]
  )

  const handleRailSelect = useCallback(
    (id: string) => {
      if (id !== 'explorer' && id !== 'search' && id !== 'recent') return
      if (sidebarMode === id) {
        setSidebarOpen((prev) => !prev)
      } else {
        setSidebarMode(id)
        setSidebarOpen(true)
      }
    },
    [sidebarMode]
  )

  const railNode = (
    <WorkbenchRail
      items={railItems}
      activeId={sidebarOpen ? sidebarMode : null}
      onActiveIdChange={handleRailSelect}
      footerItems={railFooterItems}
    />
  )

  const sidebarNode = (
    <WorkbenchSidebar
      open={sidebarOpen}
      defaultWidth={248}
      minWidth={196}
      maxWidth={380}
      ariaLabel="Workspace sidebar"
      header={
        <WorkspaceSidebarHeader
          mode={sidebarMode}
          fileCount={files.length}
          onNewNote={handleNewNote}
          onImportClick={triggerImportPicker}
        />
      }
      footer={<WorkspaceSidebarFooter onOpenCommandPalette={() => setCommandPaletteOpen(true)} />}
    >
      <WorkspaceSidebarContent
        mode={sidebarMode}
        files={files}
        noteContents={noteDrafts}
        dirtyFileIds={dirtyFileIds}
        activeFileId={activeFileId}
        starredIds={starredIds}
        recentFileIds={recentFileIds}
        recentlyClosed={recentlyClosed}
        onOpenFile={openFileInActivePane}
        onOpenToSide={openFileToSide}
        onToggleStar={handleToggleStar}
        onRestoreClosed={(fileId) => openFileInActivePane(fileId, { preview: false })}
      />
    </WorkbenchSidebar>
  )

  const leadingNavControls = (
    <div className="flex flex-shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
        aria-pressed={sidebarOpen}
        title="Toggle Sidebar (⌘B)"
        onClick={() => setSidebarOpen((prev) => !prev)}
        className="kumi-icon-btn"
      >
        <PanelLeft size={15} strokeWidth={1.8} />
      </button>
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          aria-label="Back"
          title="Back"
          disabled={!canGoBack}
          onClick={() => navigateHistory(-1)}
          className="kumi-icon-btn"
        >
          <ChevronLeft size={15} />
        </button>
        <button
          type="button"
          aria-label="Forward"
          title="Forward"
          disabled={!canGoForward}
          onClick={() => navigateHistory(1)}
          className="kumi-icon-btn"
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  )

  const hasOpenTabs = activePaneSnapshot.tabs.length > 0

  const topNewTabMenuItems = useMemo<readonly TabMenuItem[]>(
    () => [
      {
        id: 'new-note',
        label: 'New Markdown Note',
        icon: <FilePlus2 size={14} />,
        onSelect: handleNewNote
      },
      {
        id: 'import-file',
        label: 'Import Local Files…',
        icon: <Upload size={14} />,
        onSelect: triggerImportPicker
      },
      {
        id: 'quick-open',
        label: 'Quick Open…',
        icon: <Search size={14} />,
        shortcut: '⌘K',
        onSelect: () => setCommandPaletteOpen(true)
      },
      { type: 'separator', id: 'sep-workspace' },
      ...(hasOpenTabs
        ? [
            {
              id: 'split-right',
              label: 'Split Pane Right',
              icon: <Columns2 size={14} />,
              shortcut: '⌘\\',
              onSelect: () => splitPaneRight()
            },
            {
              id: 'grouped-mode',
              label: isGrouped ? 'Ungroup to Split View' : 'Group Panes Stack',
              icon: <Layers size={14} />,
              onSelect: handleToggleGroupedMode
            }
          ]
        : []),
      {
        id: 'toggle-inspector',
        label: inspectorOpen ? 'Hide Inspector & Scratchpad' : 'Show Inspector & Scratchpad',
        icon: <PanelRight size={14} />,
        onSelect: () => setInspectorOpen((prev) => !prev)
      }
    ],
    [
      handleNewNote,
      handleToggleGroupedMode,
      hasOpenTabs,
      inspectorOpen,
      isGrouped,
      splitPaneRight,
      triggerImportPicker
    ]
  )

  const primaryTopCenterNode: ReactNode =
    !isMultiPane && solePaneId && solePaneController ? (
      <TabGroup.Root controller={solePaneController} allowCloseLast={settings.tabAllowCloseLast}>
        {settings.tabEnableDnd ? (
          <SortableTabBar
            dndGroupId={solePaneId}
            variant={settings.workbenchLayout === 'tabbed' ? 'pill' : 'underline'}
            size="sm"
            overflowMode="scroll"
            contextMenu={settings.tabContextMenu}
            closeButtonVisibility={settings.tabCloseButtonVisibility}
            onNewTab={handleNewNote}
            newTabMenuItems={topNewTabMenuItems}
            onTearOut={(tab, ptr) => handleTabTearOut(solePaneId, tab, ptr)}
            onExternalDrop={(dt, idx) => handleTabBarExternalDrop(solePaneId, dt, idx)}
          />
        ) : (
          <TabGroup.Bar
            variant={settings.workbenchLayout === 'tabbed' ? 'pill' : 'underline'}
            size="sm"
            overflowMode="scroll"
            contextMenu={settings.tabContextMenu}
            closeButtonVisibility={settings.tabCloseButtonVisibility}
            onNewTab={handleNewNote}
            newTabMenuItems={topNewTabMenuItems}
          />
        )}
      </TabGroup.Root>
    ) : (
      <div className="flex w-full items-center justify-center px-2">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="flex h-7 w-full max-w-md items-center gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg-muted shadow-kumi-sm transition-colors hover:border-kumi-border-strong hover:text-kumi-fg"
        >
          <Search size={13} aria-hidden="true" className="flex-shrink-0" />
          <span className="truncate">Search files &amp; commands…</span>
          <kbd className="ms-auto rounded border border-kumi-border bg-kumi-surface-subtle px-1 py-0.5 font-mono text-[10px]">
            ⌘K
          </kbd>
        </button>
      </div>
    )

  const inspectorToggleButton = (
    <button
      type="button"
      aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
      aria-pressed={inspectorOpen}
      data-active={inspectorOpen ? '' : undefined}
      title={inspectorOpen ? 'Hide Inspector & Scratchpad' : 'Show Inspector & Scratchpad'}
      onClick={() => setInspectorOpen((prev) => !prev)}
      className="kumi-icon-btn"
    >
      <PanelRight size={15} strokeWidth={1.8} />
    </button>
  )

  const topTrailingControls: ReactNode = !isMultiPane ? (
    <div className="flex flex-shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={() => setCommandPaletteOpen(true)}
        title="Quick Open (⌘K)"
        aria-label="Quick Open"
        className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:text-kumi-fg"
      >
        <Search size={12} aria-hidden="true" />
        <span className="font-mono text-[10.5px]">⌘K</span>
      </button>
      {hasOpenTabs ? (
        <>
          <button
            type="button"
            aria-label="Split right"
            title="Split Right (⌘\)"
            onClick={() => splitPaneRight()}
            className="kumi-icon-btn"
          >
            <Columns2 size={15} />
          </button>
          <button
            type="button"
            aria-label="Switch to grouped panes"
            title="Grouped Panes View"
            onClick={handleToggleGroupedMode}
            className="kumi-icon-btn"
          >
            <Layers size={15} />
          </button>
        </>
      ) : null}
      {inspectorToggleButton}
    </div>
  ) : (
    <div className="flex flex-shrink-0 items-center gap-1.5">
      <div
        role="radiogroup"
        aria-label="Pane layout mode"
        className="inline-flex items-center rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-0.5"
      >
        <button
          type="button"
          role="radio"
          aria-checked={!isGrouped}
          onClick={() => {
            if (isGrouped) panelController.setLayoutMode('split')
          }}
          className={`inline-flex h-5 items-center gap-1 rounded-[4px] px-2 text-[11px] font-medium transition-colors ${
            !isGrouped
              ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
              : 'text-kumi-fg-muted hover:text-kumi-fg'
          }`}
        >
          <Columns2 size={11} aria-hidden="true" />
          <span>Split</span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={isGrouped}
          onClick={() => {
            if (!isGrouped) panelController.setLayoutMode('grouped')
          }}
          className={`inline-flex h-5 items-center gap-1 rounded-[4px] px-2 text-[11px] font-medium transition-colors ${
            isGrouped
              ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
              : 'text-kumi-fg-muted hover:text-kumi-fg'
          }`}
        >
          <Layers size={11} aria-hidden="true" />
          <span>Grouped</span>
        </button>
      </div>
      {!isGrouped ? (
        <button
          type="button"
          aria-label="Equalize split panes"
          title="Equalize Panes"
          onClick={() => panelController.equalize()}
          className="kumi-icon-btn"
        >
          <LayoutGrid size={14} />
        </button>
      ) : null}
      <button
        type="button"
        aria-label="Undo layout change"
        title="Undo Layout Change"
        disabled={!panelSnapshot.canUndo}
        onClick={() => panelController.undo()}
        className="kumi-icon-btn"
      >
        <Undo2 size={14} />
      </button>
      <button
        type="button"
        onClick={handleMergePanes}
        title="Merge all panes into one"
        className="inline-flex h-7 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
      >
        <Merge size={12} aria-hidden="true" />
        <span>Merge</span>
      </button>
      {inspectorToggleButton}
    </div>
  )

  const topBarNode = (
    <WorkbenchTopBar
      windowDragRegion
      leading={leadingNavControls}
      center={primaryTopCenterNode}
      trailing={topTrailingControls}
    />
  )

  const sidebarShellCanvasHeader = (
    <div className="flex w-full min-w-0 items-center gap-2">
      {leadingNavControls}
      <div className="flex min-w-0 flex-1 items-center">{primaryTopCenterNode}</div>
      {topTrailingControls}
    </div>
  )

  const activeNoteWordCount = activeFile?.editable
    ? countWords(
        noteDrafts[activeFile.id] ??
          noteContents[activeFile.id] ??
          (activeFile.resource.source.kind === 'text' ? activeFile.resource.source.text : '')
      )
    : null

  const inspectorNode = inspectorOpen ? (
    <div className="flex h-full p-2 ps-0">
      <WorkspaceInspector
        activeFile={activeFile}
        activeNoteWordCount={activeNoteWordCount}
        isStarred={activeFile ? starredIds.has(activeFile.id) : false}
        onToggleStar={handleToggleStar}
        onSplitToSide={openFileToSide}
        onDownloadFile={(file) => {
          void downloadWorkspaceResource(file.resource)
        }}
        onCreateNoteFromScratchpad={handleCreateNoteFromScratchpad}
        onImportFiles={(dropped) => {
          void handleImportFileList(dropped)
        }}
        onClose={() => setInspectorOpen(false)}
      />
    </div>
  ) : undefined

  const panelCanvas = (
    <PanelGroup
      controller={panelController}
      variant="hairline"
      headerMode={isGrouped ? 'always' : 'never'}
      preserveState
      onExternalDrop={handlePanelExternalDrop}
      className="min-h-0 flex-1"
      renderContent={({ panel, item, maximized }) => {
        const paneId = item.id
        const paneCtrl = ensurePaneController(paneId)
        return (
          <PaneSurface
            paneId={paneId}
            leafId={panel.id}
            controller={paneCtrl}
            showInlineBar={isMultiPane}
            maximized={maximized}
            settings={settings}
            newTabMenuItems={topNewTabMenuItems}
            onSplitPane={splitPaneRight}
            onToggleMaximize={handleToggleMaximizePane}
            onClosePane={handleClosePane}
            onPaneEmpty={handlePaneEmpty}
            onTearOut={handleTabTearOut}
            onExternalDrop={handleTabBarExternalDrop}
            onNewNoteInPane={handleNewNoteInPane}
          />
        )
      }}
    />
  )

  return (
    <StudioSettingsProvider value={settingsContextValue}>
      <WorkspaceRuntimeContext value={runtimeContextValue}>
        <KumiProvider
          data-theme={resolvedTheme}
          dir={settings.dir}
          density={settings.density}
          style={themeVars}
          className={`relative h-full w-full overflow-hidden ${
            settings.shadcnBridge ? 'host-shadcn-demo kumi-shadcn-bridge' : ''
          }`}
          onDragEnter={handleRootDragEnter}
          onDragOver={handleRootDragOver}
          onDragLeave={handleRootDragLeave}
          onDrop={handleRootDrop}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={handleFileInputChange}
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
          />

          <TabGroupDndProvider>
            {settings.workbenchLayout === 'tabbed' ? (
              <TabbedWorkbench
                surface={settings.workbenchSurface}
                topBar={topBarNode}
                rail={railNode}
                sidebar={sidebarNode}
                aside={inspectorNode}
              >
                <WorkbenchCanvas>{panelCanvas}</WorkbenchCanvas>
              </TabbedWorkbench>
            ) : (
              <SidebarWorkbench
                surface={settings.workbenchSurface}
                rail={railNode}
                sidebar={sidebarNode}
                aside={inspectorNode}
              >
                <WorkbenchCanvas header={sidebarShellCanvasHeader}>{panelCanvas}</WorkbenchCanvas>
              </SidebarWorkbench>
            )}
          </TabGroupDndProvider>

          <CommandPalette
            open={commandPaletteOpen}
            files={files}
            paneCount={paneCount}
            isGrouped={isGrouped}
            inspectorOpen={inspectorOpen}
            resolvedTheme={resolvedTheme}
            workbenchLayout={settings.workbenchLayout}
            onClose={() => setCommandPaletteOpen(false)}
            onOpenFile={(fileId) => openFileInActivePane(fileId, { preview: false })}
            onOpenFileToSide={openFileToSide}
            onNewNote={handleNewNote}
            onImportFiles={triggerImportPicker}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            onToggleInspector={() => setInspectorOpen((prev) => !prev)}
            onSplitRight={() => splitPaneRight()}
            onToggleGroupedMode={handleToggleGroupedMode}
            onMergePanes={handleMergePanes}
            onToggleWorkbenchLayout={() =>
              updateSettings({
                workbenchLayout: settings.workbenchLayout === 'tabbed' ? 'sidebar' : 'tabbed'
              })
            }
            onToggleTheme={() =>
              updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })
            }
            onOpenSettings={() => openSettings()}
          />

          {osDropActive ? (
            <div
              aria-live="polite"
              className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-kumi-bg/75 p-6 backdrop-blur-xs"
            >
              <div className="flex flex-col items-center gap-2 rounded-kumi-lg border-2 border-dashed border-kumi-accent bg-kumi-surface px-10 py-8 text-center shadow-kumi-md">
                <Upload size={24} className="text-kumi-accent" />
                <div className="text-sm font-semibold text-kumi-fg">
                  Drop files to open in Kumi Workspace
                </div>
                <p className="text-xs text-kumi-fg-muted">
                  PDF, PPTX, XLSX, DOCX, Markdown, CSV, JSON, Mermaid, images, and ZIP archives
                </p>
              </div>
            </div>
          ) : null}
        </KumiProvider>
      </WorkspaceRuntimeContext>
    </StudioSettingsProvider>
  )
}
