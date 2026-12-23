// Route #/ide: Code Studio — VS Code / Cursor-style multi-pane engineering repository built on SidebarWorkbench, PanelGroup, and FileViewer (playground-only).
import { createPanelController, PanelGroup, type PanelNode } from '@jeryfan/kumi/panel-group'
import { FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import {
  SidebarWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  type WorkbenchRailItem
} from '@jeryfan/kumi/workbench'
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  FolderTree,
  GitBranch,
  Layers,
  PanelLeft,
  PictureInPicture2,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Undo2
} from 'lucide-react'
import { useCallback, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { NoteEditorView } from '../NoteEditorView.js'
import type { PlaygroundRouteId } from '../router.js'
import { useStudioSettings } from '../studioSettings.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import {
  downloadWorkspaceResource,
  renderWorkspaceFileIcon,
  searchWorkspaceFiles,
  type WorkspaceFile
} from '../workspaceFiles.js'

interface IdePaneParams {
  readonly fileId: string
  readonly extractedResource?: ViewerResource
}

interface IdePanelMap {
  editor: IdePaneParams
}

type IdeRailSection = 'explorer' | 'search' | 'architecture'

interface RepoGroup {
  readonly id: string
  readonly label: string
  readonly fileIds: readonly string[]
}

const REPO_GROUPS: readonly RepoGroup[] = [
  {
    id: 'src',
    label: 'src/',
    fileIds: ['file-layout-engine', 'file-theme-tokens', 'file-kumi-config']
  },
  {
    id: 'docs',
    label: 'docs/',
    fileIds: ['file-architecture-notes', 'file-design-spec', 'file-system-flow']
  },
  {
    id: 'analysis',
    label: 'analysis/',
    fileIds: ['file-analysis-ipynb', 'file-metrics-csv']
  },
  {
    id: 'public',
    label: 'public/',
    fileIds: ['file-preview-html', 'file-layout-diagram']
  }
] as const

function createInitialIdeRoot(): PanelNode {
  return {
    type: 'branch',
    id: 'ide-root',
    orientation: 'horizontal',
    sizes: [52, 48],
    children: [
      {
        type: 'leaf',
        id: 'ide-leaf-left',
        items: [
          {
            id: 'ide-pane:file-layout-engine',
            type: 'editor',
            title: 'layoutEngine.ts',
            icon: renderWorkspaceFileIcon('ts', false, 13),
            closable: true,
            params: { fileId: 'file-layout-engine' } satisfies IdePaneParams
          }
        ],
        activeItemId: 'ide-pane:file-layout-engine'
      },
      {
        type: 'leaf',
        id: 'ide-leaf-right',
        items: [
          {
            id: 'ide-pane:file-system-flow',
            type: 'editor',
            title: 'system-flow.mmd',
            icon: renderWorkspaceFileIcon('mmd', false, 13),
            closable: true,
            params: { fileId: 'file-system-flow' } satisfies IdePaneParams
          }
        ],
        activeItemId: 'ide-pane:file-system-flow'
      }
    ]
  }
}

function findFirstLeafId(node: PanelNode | null): string | null {
  if (!node) return null
  if (node.type === 'leaf') return node.id
  for (const child of node.children) {
    const found = findFirstLeafId(child)
    if (found) return found
  }
  return null
}

function findItemByFileId(
  node: PanelNode | null,
  fileId: string
): { readonly panelId: string; readonly itemId: string } | null {
  if (!node) return null
  if (node.type === 'leaf') {
    for (const item of node.items) {
      const params = item.params as Partial<IdePaneParams> | undefined // Why: PanelItem.params is untyped in tree snapshots.
      if (params?.fileId === fileId && !params.extractedResource) {
        return { panelId: node.id, itemId: item.id }
      }
    }
    return null
  }
  for (const child of node.children) {
    const match = findItemByFileId(child, fileId)
    if (match) return match
  }
  return null
}

export interface IdeStudioAppProps {
  readonly files: readonly WorkspaceFile[]
  readonly filesById: ReadonlyMap<string, WorkspaceFile>
  readonly noteContents: Readonly<Record<string, string>>
  readonly noteDrafts: Readonly<Record<string, string>>
  readonly starredIds: ReadonlySet<string>
  readonly onDraftChange: (fileId: string, nextContent: string) => void
  readonly onSaveNote: (fileId: string, content: string) => void
  readonly onToggleStar: (fileId: string) => void
  readonly onPopoutFile: (fileId: string) => void
  readonly onNavigate: (route: PlaygroundRouteId) => void
}

export function IdeStudioApp({
  files,
  filesById,
  noteContents,
  noteDrafts,
  starredIds,
  onDraftChange,
  onSaveNote,
  onToggleStar,
  onPopoutFile,
  onNavigate
}: IdeStudioAppProps): ReactNode {
  const { settings } = useStudioSettings()
  const [railSection, setRailSection] = useState<IdeRailSection>('explorer')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set())
  const paneCounterRef = useRef(1)
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const [controller, setController] = useState(() =>
    createPanelController<IdePanelMap>({
      initialRoot: createInitialIdeRoot(),
      initialActivePanelId: 'ide-leaf-left'
    })
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )

  const repoFileList = useMemo(() => {
    const known = new Set<string>()
    for (const g of REPO_GROUPS) {
      for (const id of g.fileIds) known.add(id)
    }
    return files.filter((f) => known.has(f.id) || f.folder === 'imported')
  }, [files])

  const searchHits = useMemo(
    () => searchWorkspaceFiles(repoFileList, noteContents, searchQuery),
    [noteContents, repoFileList, searchQuery]
  )

  const activeFileId = useMemo(() => {
    const activePanelId = snapshot.activePanelId
    if (!activePanelId) return null
    const findActive = (node: PanelNode | null): string | null => {
      if (!node) return null
      if (node.type === 'leaf') {
        if (node.id !== activePanelId) return null
        const activeItem = node.items.find((it) => it.id === node.activeItemId) ?? node.items[0]
        const params = activeItem?.params as Partial<IdePaneParams> | undefined // Why: reading fileId from snapshot active leaf params.
        return params?.fileId ?? null
      }
      for (const child of node.children) {
        const res = findActive(child)
        if (res) return res
      }
      return null
    }
    return findActive(snapshot.root)
  }, [snapshot])

  const openFileInIde = useCallback(
    (fileId: string, splitSide = false) => {
      const file = filesById.get(fileId)
      if (!file) return

      const existing = findItemByFileId(controller.getSnapshot().root, fileId)
      if (existing && !splitSide) {
        controller.activateItem(existing.panelId, existing.itemId)
        return
      }

      const snap = controller.getSnapshot()
      const targetPanelId = snap.activePanelId ?? findFirstLeafId(snap.root)
      if (!targetPanelId) return

      const nextId = `ide-pane:${fileId}:${paneCounterRef.current}`
      paneCounterRef.current += 1
      const itemSpec = {
        id: nextId,
        type: 'editor' as const,
        title: file.name,
        icon: renderWorkspaceFileIcon(file.extension, file.editable, 13),
        closable: true,
        params: { fileId: file.id } satisfies IdePaneParams
      }

      if (splitSide || snap.layoutMode === 'split') {
        controller.split(targetPanelId, 'right', itemSpec)
      } else {
        controller.focusPanel(targetPanelId)
        controller.open(itemSpec)
      }
    },
    [controller, filesById]
  )

  const openExtractedResource = useCallback(
    (resource: ViewerResource) => {
      const snap = controller.getSnapshot()
      const targetPanelId = snap.activePanelId ?? findFirstLeafId(snap.root)
      if (!targetPanelId) return
      const nextId = `ide-extracted:${paneCounterRef.current}`
      paneCounterRef.current += 1
      controller.split(targetPanelId, 'right', {
        id: nextId,
        type: 'editor',
        title: resource.name,
        icon: renderWorkspaceFileIcon(resource.extension, false, 13),
        closable: true,
        params: {
          fileId: resource.id ?? resource.name,
          extractedResource: resource
        } satisfies IdePaneParams
      })
    },
    [controller]
  )

  const toggleGroup = useCallback((groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) {
        next.delete(groupId)
      } else {
        next.add(groupId)
      }
      return next
    })
  }, [])

  const railItems = useMemo<readonly WorkbenchRailItem[]>(
    () => [
      { id: 'explorer', label: 'Explorer', icon: <FolderTree size={16} /> },
      { id: 'search', label: 'Search Repository', icon: <Search size={16} /> },
      { id: 'architecture', label: 'Architecture & Benchmarks', icon: <GitBranch size={16} /> }
    ],
    []
  )

  const handleResetLayout = useCallback(() => {
    setController(
      createPanelController<IdePanelMap>({
        initialRoot: createInitialIdeRoot(),
        initialActivePanelId: 'ide-leaf-left'
      })
    )
  }, [])

  return (
    <div
      className={`h-full w-full overflow-hidden ${settings.silkBackdrop ? 'kumi-silk-workbench' : ''}`}
    >
      <SidebarWorkbench
        surface={settings.workbenchSurface}
        className="h-full"
        rail={
          <WorkbenchRail
            items={railItems}
            activeId={railSection}
            onActiveIdChange={(next) => {
              if (next === 'explorer' || next === 'search' || next === 'architecture') {
                if (railSection === next) {
                  setSidebarOpen((prev) => !prev)
                } else {
                  setRailSection(next)
                  setSidebarOpen(true)
                }
              }
            }}
            header={<TaskViewBackButton onNavigate={onNavigate} compact />}
            footer={
              <div className="flex flex-col items-center gap-1.5">
                <QuickThemeControls onNavigate={onNavigate} showAppearanceLink />
              </div>
            }
            ariaLabel="Code Studio activity bar"
          />
        }
        sidebar={
          <WorkbenchSidebar
            open={sidebarOpen}
            defaultWidth={236}
            minWidth={190}
            maxWidth={340}
            ariaLabel="Repository explorer"
            header={
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                    {railSection === 'explorer'
                      ? 'kumi-core'
                      : railSection === 'search'
                        ? 'Search'
                        : 'Architecture'}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                  <GitBranch size={10} />
                  main
                </span>
              </div>
            }
          >
            {railSection === 'search' ? (
              <div className="flex flex-col gap-2.5">
                <div className="relative">
                  <Search
                    size={12}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 start-2.5 -translate-y-1/2 text-kumi-fg-muted"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search code & docs…"
                    aria-label="Search repository files"
                    className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-2 text-xs text-kumi-fg outline-none transition-[border-color,box-shadow] placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
                  />
                </div>
                {searchQuery.trim() === '' ? (
                  <p className="px-1 text-[11px] leading-relaxed text-kumi-fg-muted">
                    Search across TypeScript modules, tokens, Markdown specs, and notebooks.
                  </p>
                ) : searchHits.length === 0 ? (
                  <p className="px-1 text-[11px] text-kumi-fg-muted">No matching files.</p>
                ) : (
                  <div className="flex flex-col gap-1">
                    {searchHits.map((hit) => (
                      <button
                        key={hit.file.id}
                        type="button"
                        onClick={() => openFileInIde(hit.file.id, false)}
                        className="flex flex-col items-start gap-0.5 rounded-kumi-md px-2 py-1.5 text-start transition-colors hover:bg-kumi-surface-hover"
                      >
                        <span className="flex items-center gap-1.5 text-xs font-medium text-kumi-fg">
                          {renderWorkspaceFileIcon(hit.file.extension, hit.file.editable, 13)}
                          <span className="truncate">{hit.file.name}</span>
                        </span>
                        {hit.snippet ? (
                          <span className="line-clamp-2 font-mono text-[10.5px] text-kumi-fg-muted">
                            {hit.snippet}
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : railSection === 'architecture' ? (
              <div className="flex flex-col gap-1.5">
                <p className="px-1 text-[11px] leading-relaxed text-kumi-fg-muted">
                  Jump directly to visual architecture diagrams, telemetry notebooks, and specs.
                </p>
                {[
                  {
                    id: 'file-system-flow',
                    label: 'Pipeline Flowchart',
                    meta: 'system-flow.mmd'
                  },
                  {
                    id: 'file-analysis-ipynb',
                    label: 'Latency Benchmark',
                    meta: 'analysis.ipynb'
                  },
                  {
                    id: 'file-layout-diagram',
                    label: 'Shell Topology',
                    meta: 'layout-diagram.svg'
                  },
                  {
                    id: 'file-preview-html',
                    label: 'Sandbox Preview',
                    meta: 'preview.html'
                  }
                ].map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => openFileInIde(entry.id, true)}
                    className="flex items-center justify-between gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-2 text-start transition-colors hover:border-kumi-ring/45 hover:bg-kumi-surface-hover"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-kumi-fg">{entry.label}</div>
                      <div className="truncate font-mono text-[10.5px] text-kumi-fg-muted">
                        {entry.meta}
                      </div>
                    </div>
                    <Columns2 size={12} className="flex-shrink-0 text-kumi-fg-muted" />
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {REPO_GROUPS.map((group) => {
                  const collapsed = collapsedGroups.has(group.id)
                  const groupFiles = group.fileIds
                    .map((id) => filesById.get(id))
                    .filter((item): item is WorkspaceFile => Boolean(item))
                  return (
                    <div key={group.id}>
                      <button
                        type="button"
                        onClick={() => toggleGroup(group.id)}
                        className="flex w-full items-center gap-1 rounded-kumi-sm px-1 py-1 text-[11px] font-semibold text-kumi-fg-muted hover:text-kumi-fg"
                      >
                        {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                        <span>{group.label}</span>
                      </button>
                      {collapsed ? null : (
                        <div className="mt-0.5 flex flex-col gap-0.5 ps-2">
                          {groupFiles.map((file) => {
                            const active = activeFileId === file.id
                            return (
                              <div
                                key={file.id}
                                className={`group flex items-center justify-between rounded-kumi-md pe-1 transition-colors ${
                                  active
                                    ? 'bg-kumi-ring/12 text-kumi-fg'
                                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => openFileInIde(file.id, false)}
                                  className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-start text-xs font-medium"
                                >
                                  {renderWorkspaceFileIcon(file.extension, file.editable, 13)}
                                  <span className="truncate">{file.name}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openFileInIde(file.id, true)}
                                  title={`Open ${file.name} to the side`}
                                  aria-label={`Split open ${file.name}`}
                                  className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted opacity-0 transition-opacity hover:bg-kumi-surface hover:text-kumi-fg group-hover:opacity-100 focus-visible:opacity-100"
                                >
                                  <Plus size={12} />
                                </button>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </WorkbenchSidebar>
        }
      >
        <WorkbenchCanvas className="flex flex-col overflow-hidden bg-kumi-surface">
          {/* Sleek IDE Editor Toolbar */}
          <div className="flex h-10 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface-subtle/60 px-3">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSidebarOpen((prev) => !prev)}
                title={sidebarOpen ? 'Hide Explorer' : 'Show Explorer'}
                aria-label={sidebarOpen ? 'Hide Explorer' : 'Show Explorer'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <PanelLeft size={14} />
              </button>
              <span className="truncate text-xs font-semibold text-kumi-fg">Code Studio</span>
              <span className="hidden text-xs text-kumi-fg-muted sm:inline">·</span>
              <span className="hidden truncate font-mono text-[11px] text-kumi-fg-muted sm:inline">
                Drag any pane header to dock
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Split / Grouped Mode */}
              <div className="inline-flex items-center rounded-kumi-md border border-kumi-border bg-kumi-surface p-0.5">
                <button
                  type="button"
                  onClick={() => controller.setLayoutMode('split')}
                  className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors ${
                    snapshot.layoutMode === 'split'
                      ? 'bg-kumi-ring/14 text-kumi-fg'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  <Columns2 size={12} />
                  <span>Split</span>
                </button>
                <button
                  type="button"
                  onClick={() => controller.setLayoutMode('grouped')}
                  className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors ${
                    snapshot.layoutMode === 'grouped'
                      ? 'bg-kumi-ring/14 text-kumi-fg'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  <Layers size={12} />
                  <span>Grouped</span>
                </button>
              </div>

              <button
                type="button"
                disabled={!snapshot.canUndo}
                onClick={() => controller.undo()}
                title="Undo layout change"
                aria-label="Undo layout change"
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-35"
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                disabled={!snapshot.canRedo}
                onClick={() => controller.redo()}
                title="Redo layout change"
                aria-label="Redo layout change"
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-35"
              >
                <Redo2 size={13} />
              </button>
              <button
                type="button"
                onClick={() => controller.equalize()}
                title="Equalize pane widths"
                aria-label="Equalize pane widths"
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <SlidersHorizontal size={13} />
              </button>
              <button
                type="button"
                onClick={handleResetLayout}
                title="Reset default split"
                aria-label="Reset default split"
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <RotateCcw size={13} />
              </button>
            </div>
          </div>

          {/* Multi-Pane IDE Canvas */}
          <div className="min-h-0 flex-1 overflow-hidden">
            <PanelGroup
              controller={controller}
              variant="hairline"
              moreActionsButton="auto"
              className="h-full w-full"
              renderHeaderActions={({ item }) => {
                if (!item) return null
                const params = item.params as Partial<IdePaneParams> | undefined // Why: PanelHeaderActionsContext.item.params is typed unknown.
                if (!params?.fileId || params.extractedResource) return null
                return (
                  <button
                    type="button"
                    onClick={() => onPopoutFile(params.fileId ?? '')}
                    title="Open in Pop-out Sub-Window"
                    aria-label="Open in Pop-out Sub-Window"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                  >
                    <PictureInPicture2 size={13} />
                  </button>
                )
              }}
              renderContent={({ item }) => {
                const params = item.params as Partial<IdePaneParams> | undefined // Why: PanelItem.params is untyped in renderContent callback.
                if (params?.extractedResource) {
                  return (
                    <FileViewer
                      resource={params.extractedResource}
                      registry={viewerRegistry}
                      defaultRailDocked={settings.viewerDefaultRailDocked}
                      onDownload={downloadWorkspaceResource}
                      onOpenResource={openExtractedResource}
                      className="h-full w-full rounded-none border-0"
                    />
                  )
                }
                const file = params?.fileId ? filesById.get(params.fileId) : undefined
                if (!file) {
                  return (
                    <div className="flex h-full items-center justify-center text-xs text-kumi-fg-muted">
                      File not found in repository.
                    </div>
                  )
                }
                if (file.editable) {
                  const saved =
                    noteContents[file.id] ??
                    (file.resource.source.kind === 'text' ? file.resource.source.text : '')
                  const draft = noteDrafts[file.id] ?? saved
                  return (
                    <NoteEditorView
                      fileId={file.id}
                      fileName={file.name}
                      savedContent={saved}
                      draftContent={draft}
                      isStarred={starredIds.has(file.id)}
                      onDraftChange={onDraftChange}
                      onSave={onSaveNote}
                      onDirtyChange={() => {}}
                      onToggleStar={onToggleStar}
                      onOpenResource={openExtractedResource}
                    />
                  )
                }
                return (
                  <FileViewer
                    resource={file.resource}
                    registry={viewerRegistry}
                    defaultRailDocked={settings.viewerDefaultRailDocked}
                    onDownload={downloadWorkspaceResource}
                    onOpenResource={openExtractedResource}
                    className="h-full w-full rounded-none border-0"
                  />
                )
              }}
            />
          </div>
        </WorkbenchCanvas>
      </SidebarWorkbench>
    </div>
  )
}
