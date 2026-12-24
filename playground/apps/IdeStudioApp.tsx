// Route #/ide: Code Studio — Beacon multi-pane engineering IDE powered by SidebarWorkbench, TreeView, PanelGroup, CodeEditor, MarkdownEditor, live sandbox preview, and FastAPI + Firestore persistence (playground-only).
import {
  CodeEditor,
  highlightCodeToHtml,
  type CodeEditorDiagnostic,
  type CodeEditorHandle
} from '@jeryfan/kumi/code-editor'
import type { LogEntry } from '@jeryfan/kumi/log-viewer'
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
import { MermaidViewer } from '@jeryfan/kumi/mermaid'
import {
  createPanelController,
  createPanelRegistry,
  PanelGroup,
  type PanelItem,
  type PanelLeafNode,
  type PanelNode
} from '@jeryfan/kumi/panel-group'
import {
  TreeView,
  type TreeContextMenuItem,
  type TreeDropPosition,
  type TreeNodeData
} from '@jeryfan/kumi/tree-view'
import { FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import {
  SidebarWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  type WorkbenchRailItem
} from '@jeryfan/kumi/workbench'
import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  AlertCircle,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Cloud,
  Columns2,
  Copy,
  Eye,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitBranch,
  Globe,
  Layers,
  Loader2,
  PanelLeft,
  Pencil,
  PictureInPicture2,
  Play,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Undo2,
  Upload,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FormEvent,
  type ReactNode
} from 'react'
import { apiRequest } from '../apiClient.js'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { subscribeOwnedCollection } from '../firebase.js'
import { useStudioSettings } from '../studioSettings.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import { usePlaygroundWorkspace } from '../workspaceContext.js'
import { downloadWorkspaceResource, renderWorkspaceFileIcon } from '../workspaceFiles.js'
import {
  buildLivePreviewSrcDoc,
  buildTsSandboxRunnerSrcDoc,
  formatWorkspaceCode,
  isPreviewRelevantFile,
  searchFilesLocally,
  toDiagnosticSeverity,
  toLogLevel,
  validateJsonDiagnostics
} from './ide/previewBundler.js'
import {
  createStarterBeaconCodeFiles,
  createTemplateContent,
  deriveFolderFromPath,
  deriveNameFromPath,
  detectLanguageFromName,
  getFileExtension,
  normalizeStoredCodeFile,
  resolveEditorLanguage,
  RUNNABLE_EXTENSIONS,
  TEXT_EXTENSIONS
} from './ide/starterFiles.js'
import type {
  BackendCodeRunResponse,
  BackendSearchHit,
  BootstrapCodeResponse,
  CodeWorkspaceFile,
  ExplorerNodeMeta,
  IdePanelMap,
  IdePaneParams,
  IdeRailSection,
  PendingDeleteTarget,
  PendingJumpTarget,
  PreviewTargetMode,
  SandboxRunRequest,
  StoredCodeFileDoc
} from './ide/types.js'
import { IdeConsoleDrawer, type IdeConsoleRunStatus } from './IdeConsoleDrawer.js'

const EXPLORER_TREE_LABELS = {
  treeLabel: 'Beacon workspace files',
  searchPlaceholder: 'Filter files…',
  createPlaceholder: 'filename.ts…'
} as const

function renderPaneIcon(params?: Partial<IdePaneParams>): ReactNode {
  if (params?.kind === 'preview') {
    return <Globe size={13} className="text-kumi-ring" />
  }
  return renderWorkspaceFileIcon(params?.extension ?? '', false, 13)
}

function createIdePanelRegistry() {
  return createPanelRegistry<IdePanelMap>().register('editor', {
    title: (params) => (params.kind === 'preview' ? 'Live Preview' : (params.fileId ?? 'Editor')),
    icon: (params) => renderPaneIcon(params),
    closable: true,
    render: () => null
  })
}

function buildExplorerTree(
  files: readonly CodeWorkspaceFile[],
  emptyFolders: readonly string[],
  dirtyIds: ReadonlySet<string>
): readonly TreeNodeData<ExplorerNodeMeta>[] {
  interface MutableDir {
    readonly path: string
    readonly name: string
    readonly dirs: Map<string, MutableDir>
    readonly files: CodeWorkspaceFile[]
  }

  const rootDir: MutableDir = { path: '', name: '', dirs: new Map(), files: [] }

  const ensureDir = (folderPath: string): MutableDir => {
    const clean = folderPath.replace(/^\/+|\/+$/g, '')
    if (!clean) return rootDir
    const parts = clean.split('/').filter(Boolean)
    let current = rootDir
    let acc = ''
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part
      let next = current.dirs.get(part)
      if (!next) {
        next = { path: acc, name: part, dirs: new Map(), files: [] }
        current.dirs.set(part, next)
      }
      current = next
    }
    return current
  }

  for (const folder of emptyFolders) {
    ensureDir(folder)
  }
  for (const file of files) {
    const dir = ensureDir(file.folder)
    dir.files.push(file)
  }

  const countFiles = (dir: MutableDir): number => {
    let total = dir.files.length
    for (const child of dir.dirs.values()) {
      total += countFiles(child)
    }
    return total
  }

  const toNodes = (dir: MutableDir): readonly TreeNodeData<ExplorerNodeMeta>[] => {
    const folderNodes: TreeNodeData<ExplorerNodeMeta>[] = [...dir.dirs.values()]
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((sub) => {
        const subChildren = toNodes(sub)
        return {
          id: `dir:${sub.path}`,
          label: sub.name,
          icon: <Folder size={13} className="text-kumi-fg-muted" />,
          expandedIcon: <FolderOpen size={13} className="text-kumi-ring" />,
          badge: String(countFiles(sub)),
          children: subChildren,
          data: { kind: 'folder', folderPath: sub.path }
        }
      })

    const fileNodes: TreeNodeData<ExplorerNodeMeta>[] = dir.files
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((file) => {
        const ext = getFileExtension(file.name)
        const isDirty = dirtyIds.has(file.id)
        return {
          id: file.id,
          label: file.name,
          icon: renderWorkspaceFileIcon(ext, false, 13),
          badge: isDirty ? (
            <span
              title="Unsaved changes"
              aria-label="Unsaved changes"
              className="inline-block h-2 w-2 rounded-full bg-kumi-ring"
            />
          ) : undefined,
          data: { kind: 'file', folderPath: file.folder, fileId: file.id }
        }
      })

    return [...folderNodes, ...fileNodes]
  }

  return toNodes(rootDir)
}

function collectFolderNodeIds(nodes: readonly TreeNodeData<ExplorerNodeMeta>[]): readonly string[] {
  const ids: string[] = []
  const visit = (list: readonly TreeNodeData<ExplorerNodeMeta>[]) => {
    for (const node of list) {
      if (node.data?.kind === 'folder') {
        ids.push(node.id)
      }
      if (node.children) visit(node.children)
    }
  }
  visit(nodes)
  return ids
}

function createInitialIdeRoot(): PanelNode {
  return {
    type: 'branch',
    id: 'ide-root',
    orientation: 'horizontal',
    sizes: [56, 44],
    children: [
      {
        type: 'leaf',
        id: 'ide-leaf-left',
        items: [
          {
            id: 'ide-pane:beacon-pricing-ts',
            type: 'editor',
            title: 'pricing.ts',
            icon: renderWorkspaceFileIcon('ts', false, 13),
            closable: true,
            params: {
              kind: 'file',
              fileId: 'beacon-pricing-ts',
              extension: 'ts'
            } satisfies IdePaneParams
          },
          {
            id: 'ide-pane:beacon-index-html',
            type: 'editor',
            title: 'index.html',
            icon: renderWorkspaceFileIcon('html', false, 13),
            closable: true,
            params: {
              kind: 'file',
              fileId: 'beacon-index-html',
              extension: 'html'
            } satisfies IdePaneParams
          },
          {
            id: 'ide-pane:beacon-forecast-py',
            type: 'editor',
            title: 'revenue_forecast.py',
            icon: renderWorkspaceFileIcon('py', false, 13),
            closable: true,
            params: {
              kind: 'file',
              fileId: 'beacon-forecast-py',
              extension: 'py'
            } satisfies IdePaneParams
          }
        ],
        activeItemId: 'ide-pane:beacon-pricing-ts'
      },
      {
        type: 'leaf',
        id: 'ide-leaf-right',
        items: [
          {
            id: 'ide-pane:live-preview',
            type: 'editor',
            title: 'Live Preview',
            icon: <Globe size={13} className="text-kumi-ring" />,
            closable: true,
            params: { kind: 'preview' } satisfies IdePaneParams
          },
          {
            id: 'ide-pane:beacon-arch-md',
            type: 'editor',
            title: 'architecture.md',
            icon: renderWorkspaceFileIcon('md', false, 13),
            closable: true,
            params: {
              kind: 'file',
              fileId: 'beacon-arch-md',
              extension: 'md'
            } satisfies IdePaneParams
          }
        ],
        activeItemId: 'ide-pane:live-preview'
      }
    ]
  }
}

function collectLeafNodes(node: PanelNode | null): readonly PanelLeafNode[] {
  if (!node) return []
  if (node.type === 'leaf') return [node]
  const out: PanelLeafNode[] = []
  for (const child of node.children) {
    out.push(...collectLeafNodes(child))
  }
  return out
}

function findFirstLeafId(node: PanelNode | null): string | null {
  return collectLeafNodes(node)[0]?.id ?? null
}

function findPaneByPredicate(
  node: PanelNode | null,
  predicate: (params: Partial<IdePaneParams>) => boolean
): { readonly panelId: string; readonly itemId: string } | null {
  for (const leaf of collectLeafNodes(node)) {
    for (const item of leaf.items) {
      // Why: PanelItem.params is untyped in tree snapshots.
      const params = item.params as Partial<IdePaneParams> | undefined
      if (params && predicate(params)) {
        return { panelId: leaf.id, itemId: item.id }
      }
    }
  }
  return null
}

function collectItemIdsByFileId(node: PanelNode | null, fileId: string): readonly string[] {
  const result: string[] = []
  for (const leaf of collectLeafNodes(node)) {
    for (const item of leaf.items) {
      // Why: PanelItem.params is untyped in tree snapshots.
      const params = item.params as Partial<IdePaneParams> | undefined
      if (params?.kind === 'file' && params.fileId === fileId) {
        result.push(item.id)
      }
    }
  }
  return result
}

function stripItemForSerialization(item: PanelItem<unknown>): Record<string, unknown> {
  return {
    id: item.id,
    title: item.title,
    ...(item.type !== undefined ? { type: item.type } : {}),
    ...(item.closable !== undefined ? { closable: item.closable } : {}),
    ...(item.status !== undefined ? { status: item.status } : {}),
    ...(item.loadingOverlay !== undefined ? { loadingOverlay: item.loadingOverlay } : {}),
    ...(item.params !== undefined ? { params: item.params } : {})
  }
}

function patchRenamedFileInSerializedNode(
  node: Record<string, unknown>,
  fileId: string,
  nextName: string,
  nextExt: string
): boolean {
  if (node.type === 'leaf' && Array.isArray(node.items)) {
    let changed = false
    for (const rawItem of node.items) {
      if (!rawItem || typeof rawItem !== 'object') continue
      // Why: Iterating freshly parsed JSON items from controller.serialize() to update renamed tab titles in-place.
      const item = rawItem as Record<string, unknown>
      // Why: PanelItem.params serialized JSON object holds { kind, fileId, extension }.
      const params = item.params as Record<string, unknown> | undefined
      if (params?.kind === 'file' && params.fileId === fileId) {
        item.title = nextName
        params.extension = nextExt
        changed = true
      }
    }
    return changed
  }
  if (node.type === 'branch' && Array.isArray(node.children)) {
    let changed = false
    for (const child of node.children) {
      if (child && typeof child === 'object') {
        // Why: Recursively updating serialized branch children parsed from controller.serialize().
        if (
          patchRenamedFileInSerializedNode(
            child as Record<string, unknown>,
            fileId,
            nextName,
            nextExt
          )
        ) {
          changed = true
        }
      }
    }
    return changed
  }
  return false
}

function renderHighlightedHitPreview(
  preview: string,
  query: string,
  useRegex: boolean,
  caseSensitive: boolean
): ReactNode {
  const trimmed = query.trim()
  if (!trimmed) return preview
  try {
    const flags = caseSensitive ? 'g' : 'gi'
    const pattern = useRegex ? trimmed : trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(pattern, flags)
    const parts: ReactNode[] = []
    let lastIndex = 0
    let match = re.exec(preview)
    let keyIdx = 0
    while (match && parts.length < 24) {
      const text = match[0]
      if (text.length === 0) {
        re.lastIndex += 1
        match = re.exec(preview)
        continue
      }
      if (match.index > lastIndex) {
        parts.push(preview.slice(lastIndex, match.index))
      }
      parts.push(
        <mark
          key={keyIdx}
          className="rounded-[2px] bg-kumi-ring/22 px-0.5 font-semibold text-kumi-fg"
        >
          {text}
        </mark>
      )
      keyIdx += 1
      lastIndex = match.index + text.length
      match = re.exec(preview)
    }
    if (parts.length === 0) return preview
    if (lastIndex < preview.length) {
      parts.push(preview.slice(lastIndex))
    }
    return parts
  } catch {
    // Why: Fallback to raw preview text if user regex is temporarily malformed while typing.
    return preview
  }
}

function InlineMermaidCodeBlock({ code }: { readonly code: string }): ReactNode {
  const source = useMemo(() => ({ kind: 'text' as const, text: code }), [code])
  return (
    <div className="my-2 h-[240px] overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-surface">
      <MermaidViewer
        source={source}
        name="diagram.mmd"
        toolbar={false}
        className="h-full w-full border-0"
      />
    </div>
  )
}

export function IdeStudioApp(): ReactNode {
  const { user } = useWorkspaceAuth()
  const { settings, resolvedTheme } = useStudioSettings()
  const { onPopoutResource } = usePlaygroundWorkspace()
  const routeSearch = useSearch({ from: '/ide' })
  const navigate = useNavigate({ from: '/ide' })

  const [railSection, setRailSection] = useState<IdeRailSection>(
    () => routeSearch.section ?? 'explorer'
  )
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [autoSave, setAutoSave] = useState(false)
  const [syncState, setSyncState] = useState<'local' | 'saving' | 'synced' | 'error'>('local')

  // Workspace code files + unsaved drafts + empty user folders
  const [files, setFiles] = useState<readonly CodeWorkspaceFile[]>(createStarterBeaconCodeFiles)
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({})
  const [emptyFolders, setEmptyFolders] = useState<readonly string[]>([])
  const [expandedFolderIds, setExpandedFolderIds] = useState<readonly string[]>(() => [
    'dir:src',
    'dir:styles',
    'dir:scripts',
    'dir:docs',
    'dir:data'
  ])

  // Header quick-create & two-step delete confirmation state
  const [quickCreateMode, setQuickCreateMode] = useState<'file' | 'folder' | null>(null)
  const [quickCreateValue, setQuickCreateValue] = useState('')
  const [pendingDelete, setPendingDelete] = useState<PendingDeleteTarget | null>(null)
  const treeCreateModeRef = useRef<'file' | 'folder'>('file')
  const fileUploadInputRef = useRef<HTMLInputElement | null>(null)

  // Search rail state
  const [searchQuery, setSearchQuery] = useState('')
  const [searchRegex, setSearchRegex] = useState(false)
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false)
  const [searchHits, setSearchHits] = useState<readonly BackendSearchHit[]>([])
  const [searchError, setSearchError] = useState<string | null>(null)
  const [searchBusy, setSearchBusy] = useState(false)
  const [pendingJump, setPendingJump] = useState<PendingJumpTarget | null>(null)

  // Imperative CodeEditor handles keyed by pane item.id for exact revealRange jumps
  const editorHandlesByItemRef = useRef<Map<string, CodeEditorHandle>>(new Map())
  const extractedResourcesRef = useRef<Map<string, ViewerResource>>(new Map())

  // Console + runner + diagnostics state
  const [consoleEntries, setConsoleEntries] = useState<readonly LogEntry[]>([])
  const [isRunning, setIsRunning] = useState(false)
  const [lastRunStatus, setLastRunStatus] = useState<IdeConsoleRunStatus>('idle')
  const [lastRunTargetLabel, setLastRunTargetLabel] = useState<string | null>(null)
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null)
  const [runDiagnosticsByFile, setRunDiagnosticsByFile] = useState<
    Readonly<Record<string, readonly CodeEditorDiagnostic[]>>
  >({})
  const [sandboxRun, setSandboxRun] = useState<SandboxRunRequest | null>(null)
  const runAbortRef = useRef<AbortController | null>(null)
  const sandboxTimeoutRef = useRef<number | null>(null)
  const logSeqRef = useRef(1)

  // Live Preview state
  const [previewTarget, setPreviewTarget] = useState<PreviewTargetMode>('app')
  const [previewNonce, setPreviewNonce] = useState(1)
  const previewTokenRef = useRef(`preview-${Math.random().toString(36).slice(2)}`)
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null)
  const lastExplicitReloadNonceRef = useRef(1)

  const paneCounterRef = useRef(1)
  const bootstrapDoneRef = useRef(false)
  const draftsRef = useRef(drafts)
  draftsRef.current = drafts
  const filesRef = useRef(files)
  filesRef.current = files
  const rememberedRightItemIdsRef = useRef<ReadonlySet<string>>(
    new Set(['ide-pane:live-preview', 'ide-pane:beacon-arch-md'])
  )
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])
  const panelRegistry = useMemo(() => createIdePanelRegistry(), [])

  const [controller, setController] = useState(() =>
    createPanelController<IdePanelMap>({
      registry: panelRegistry,
      initialRoot: createInitialIdeRoot(),
      initialActivePanelId: 'ide-leaf-left'
    })
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )

  // Sync URL ?section= changes cleanly
  useEffect(() => {
    const urlSection = routeSearch.section ?? 'explorer'
    setRailSection(urlSection)
  }, [routeSearch.section])

  const panelLeaves = useMemo(() => collectLeafNodes(snapshot.root), [snapshot.root])
  const leafCount = panelLeaves.length
  const isSplitLayout = leafCount > 1
  const isGroupedLayout = leafCount === 1

  // Remember right-hand pane membership whenever the workspace is split
  useEffect(() => {
    if (panelLeaves.length < 2) return
    const rightIds = new Set<string>()
    for (let i = 1; i < panelLeaves.length; i += 1) {
      const leaf = panelLeaves[i]
      if (!leaf) continue
      for (const item of leaf.items) {
        rightIds.add(item.id)
      }
    }
    if (rightIds.size > 0) {
      rememberedRightItemIdsRef.current = rightIds
    }
  }, [panelLeaves])

  const filesById = useMemo(() => {
    const map = new Map<string, CodeWorkspaceFile>()
    for (const file of files) {
      map.set(file.id, file)
    }
    return map
  }, [files])

  const dirtyIds = useMemo(() => {
    const set = new Set<string>()
    for (const file of files) {
      const draft = drafts[file.id]
      if (draft !== undefined && draft !== file.content) {
        set.add(file.id)
      }
    }
    return set
  }, [drafts, files])

  const activePaneInfo = useMemo<{
    readonly fileId: string | null
    readonly itemId: string | null
    readonly isPreview: boolean
  }>(() => {
    const activePanelId = snapshot.activePanelId
    if (!activePanelId) return { fileId: null, itemId: null, isPreview: false }
    const activeLeaf = panelLeaves.find((leaf) => leaf.id === activePanelId)
    if (!activeLeaf) return { fileId: null, itemId: null, isPreview: false }
    const activeItem =
      activeLeaf.items.find((it) => it.id === activeLeaf.activeItemId) ?? activeLeaf.items[0]
    // Why: PanelItem.params is untyped in PanelGroup snapshots.
    const params = activeItem?.params as Partial<IdePaneParams> | undefined
    return {
      fileId: params?.kind === 'file' ? (params.fileId ?? null) : null,
      itemId: activeItem?.id ?? null,
      isPreview: params?.kind === 'preview'
    }
  }, [panelLeaves, snapshot.activePanelId])

  const activeFileId = activePaneInfo.fileId
  const activeFile = activeFileId ? (filesById.get(activeFileId) ?? null) : null

  const isPreviewOpen = useMemo(
    () => Boolean(findPaneByPredicate(snapshot.root, (p) => p.kind === 'preview')),
    [snapshot.root]
  )

  const appendConsoleLogs = useCallback((items: readonly Omit<LogEntry, 'id'>[]) => {
    if (items.length === 0) return
    setConsoleEntries((prev) => {
      const next: LogEntry[] = [...prev]
      for (const item of items) {
        const id = `ide-log-${logSeqRef.current}`
        logSeqRef.current += 1
        next.push({ ...item, id })
      }
      return next.slice(-500)
    })
  }, [])

  // Dismiss inline delete confirmation on Escape
  useEffect(() => {
    if (!pendingDelete) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setPendingDelete(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [pendingDelete])

  // Signed-in bootstrap via POST /api/code/bootstrap + Firestore live subscription merging ALL owned docs
  useEffect(() => {
    if (!user) {
      bootstrapDoneRef.current = false
      setSyncState('local')
      return
    }

    let cancelled = false
    bootstrapDoneRef.current = false

    const applyRemoteDocs = (docs: readonly StoredCodeFileDoc[]) => {
      const normalized: CodeWorkspaceFile[] = []
      for (const doc of docs) {
        const item = normalizeStoredCodeFile(doc)
        if (item) normalized.push(item)
      }
      normalized.sort((a, b) => a.path.localeCompare(b.path))
      setFiles((prev) => {
        const localBinaries = prev.filter((f) => Boolean(f.binaryResource))
        return [...normalized, ...localBinaries]
      })
      setDrafts((prev) => {
        const next: Record<string, string> = {}
        const byId = new Map(normalized.map((f) => [f.id, f]))
        for (const [fid, val] of Object.entries(prev)) {
          const remote = byId.get(fid)
          if (remote && remote.content !== val) {
            next[fid] = val
          }
        }
        return next
      })
      setExpandedFolderIds((prev) => {
        const merged = new Set(prev)
        for (const f of normalized) {
          if (f.folder) {
            const parts = f.folder.split('/')
            let acc = ''
            for (const part of parts) {
              acc = acc ? `${acc}/${part}` : part
              merged.add(`dir:${acc}`)
            }
          }
        }
        return [...merged]
      })
    }

    void apiRequest<BootstrapCodeResponse>('/api/code/bootstrap', {
      method: 'POST',
      requireAuth: true
    })
      .then((res) => {
        if (cancelled) return
        bootstrapDoneRef.current = true
        if (Array.isArray(res.files)) {
          applyRemoteDocs(res.files)
        }
        setSyncState('synced')
      })
      .catch((err) => {
        // Why: Report bootstrap failures visibly in the console while keeping the local starter workspace usable.
        if (cancelled) return
        bootstrapDoneRef.current = true
        setSyncState('error')
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'warn',
            source: 'sync',
            message: `Workspace bootstrap failed: ${err instanceof Error ? err.message : String(err)}`
          }
        ])
      })

    const unsub = subscribeOwnedCollection<StoredCodeFileDoc>(
      'code_files',
      user.uid,
      (docs) => {
        if (cancelled) return
        if (docs.length === 0 && !bootstrapDoneRef.current) return
        applyRemoteDocs(docs)
        setSyncState('synced')
      },
      (err) => {
        if (cancelled) return
        setSyncState('error')
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'warn',
            source: 'sync',
            message: `Realtime sync interrupted: ${err.message}`
          }
        ])
      }
    )

    return () => {
      cancelled = true
      unsub()
    }
  }, [appendConsoleLogs, user])

  // Single FastAPI write path: PUT /api/code/files/{fileId}
  const persistCodeFile = useCallback(
    async (file: CodeWorkspaceFile): Promise<boolean> => {
      if (!user || file.binaryResource) return true
      setSyncState('saving')
      try {
        await apiRequest(`/api/code/files/${encodeURIComponent(file.id)}`, {
          method: 'PUT',
          requireAuth: true,
          body: {
            id: file.id,
            path: file.path,
            name: file.name,
            folder: file.folder,
            language: file.language,
            content: file.content,
            isEntry: file.isEntry
          }
        })
        setSyncState('synced')
        return true
      } catch (err) {
        // Why: Surface backend persistence failure explicitly instead of reporting false success.
        setSyncState('error')
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'error',
            source: 'sync',
            message: `Failed to save ${file.path}: ${err instanceof Error ? err.message : String(err)}`
          }
        ])
        return false
      }
    },
    [appendConsoleLogs, user]
  )

  const deletePersistedCodeFile = useCallback(
    async (fileId: string, filePath: string): Promise<void> => {
      if (!user) return
      setSyncState('saving')
      try {
        await apiRequest(`/api/code/files/${encodeURIComponent(fileId)}`, {
          method: 'DELETE',
          requireAuth: true
        })
        setSyncState('synced')
      } catch (err) {
        // Why: Surface backend delete errors explicitly in the output console.
        setSyncState('error')
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'error',
            source: 'sync',
            message: `Failed to delete ${filePath}: ${err instanceof Error ? err.message : String(err)}`
          }
        ])
      }
    },
    [appendConsoleLogs, user]
  )

  const handleSaveFile = useCallback(
    async (fileId: string, explicitContent?: string) => {
      const existing = filesRef.current.find((f) => f.id === fileId)
      if (!existing || existing.binaryResource) return
      const nextContent = explicitContent ?? draftsRef.current[fileId] ?? existing.content
      const updated: CodeWorkspaceFile = {
        ...existing,
        content: nextContent,
        updatedAt: new Date().toISOString()
      }
      setFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)))
      setDrafts((prev) => {
        if (!(fileId in prev)) return prev
        const copy = { ...prev }
        delete copy[fileId]
        return copy
      })
      await persistCodeFile(updated)
    },
    [persistCodeFile]
  )

  const handleDraftChange = useCallback((fileId: string, nextContent: string) => {
    setDrafts((prev) => {
      const saved = filesRef.current.find((f) => f.id === fileId)?.content
      if (saved === nextContent) {
        if (!(fileId in prev)) return prev
        const copy = { ...prev }
        delete copy[fileId]
        return copy
      }
      return { ...prev, [fileId]: nextContent }
    })
  }, [])

  // Optional debounced auto-save when toggled on
  useEffect(() => {
    if (!autoSave || dirtyIds.size === 0) return
    const timer = window.setTimeout(() => {
      for (const fileId of dirtyIds) {
        void handleSaveFile(fileId)
      }
    }, 850)
    return () => window.clearTimeout(timer)
  }, [autoSave, dirtyIds, drafts, handleSaveFile])

  // Open a workspace file in PanelGroup
  const openFileInIde = useCallback(
    (fileId: string, splitSide = false, targetFile?: CodeWorkspaceFile) => {
      const file = targetFile ?? filesRef.current.find((f) => f.id === fileId)
      if (!file) return

      const existing = findPaneByPredicate(
        controller.getSnapshot().root,
        (p) => p.kind === 'file' && p.fileId === fileId
      )
      if (existing && !splitSide) {
        controller.activateItem(existing.panelId, existing.itemId)
        return
      }

      const snap = controller.getSnapshot()
      const targetPanelId = snap.activePanelId ?? findFirstLeafId(snap.root)
      const nextId = `ide-pane:${fileId}:${paneCounterRef.current}`
      paneCounterRef.current += 1
      const ext = getFileExtension(file.name)
      const itemSpec = {
        id: nextId,
        type: 'editor' as const,
        title: file.name,
        icon: renderWorkspaceFileIcon(ext, false, 13),
        closable: true,
        params: { kind: 'file', fileId: file.id, extension: ext } satisfies IdePaneParams
      }

      if (!targetPanelId) {
        controller.open(itemSpec)
      } else if (splitSide) {
        controller.split(targetPanelId, 'right', itemSpec)
      } else {
        controller.focusPanel(targetPanelId)
        controller.open(itemSpec)
      }
    },
    [controller]
  )

  const openOrToggleLivePreview = useCallback(
    (mode?: PreviewTargetMode, forceOpen = false) => {
      if (mode) setPreviewTarget(mode)
      const existing = findPaneByPredicate(
        controller.getSnapshot().root,
        (p) => p.kind === 'preview'
      )
      if (existing) {
        if (!forceOpen && !mode) {
          controller.closeItem(existing.itemId)
        } else {
          controller.activateItem(existing.panelId, existing.itemId)
        }
        return
      }
      const snap = controller.getSnapshot()
      const targetPanelId = snap.activePanelId ?? findFirstLeafId(snap.root)
      const itemSpec = {
        id: `ide-pane:live-preview:${paneCounterRef.current}`,
        type: 'editor' as const,
        title: 'Live Preview',
        icon: <Globe size={13} className="text-kumi-ring" />,
        closable: true,
        params: { kind: 'preview' } satisfies IdePaneParams
      }
      paneCounterRef.current += 1
      if (targetPanelId) {
        controller.split(targetPanelId, 'right', itemSpec)
      } else {
        controller.open(itemSpec)
      }
    },
    [controller]
  )

  const openExtractedResource = useCallback(
    (resource: ViewerResource) => {
      const snap = controller.getSnapshot()
      const targetPanelId = snap.activePanelId ?? findFirstLeafId(snap.root)
      const nextId = `ide-extracted:${paneCounterRef.current}`
      paneCounterRef.current += 1
      extractedResourcesRef.current.set(nextId, resource)
      const itemSpec = {
        id: nextId,
        type: 'editor' as const,
        title: resource.name,
        icon: renderWorkspaceFileIcon(resource.extension, false, 13),
        closable: true,
        params: {
          kind: 'extracted',
          fileId: resource.id ?? resource.name,
          extension: resource.extension,
          extractedId: nextId
        } satisfies IdePaneParams
      }
      if (targetPanelId) {
        controller.split(targetPanelId, 'right', itemSpec)
      } else {
        controller.open(itemSpec)
      }
    },
    [controller]
  )

  // Update ALL open tabs for a renamed file in-place (preserving exact tab order, splits, and scroll/cursor)
  const refreshOpenPaneTitleInPlace = useCallback(
    (file: CodeWorkspaceFile) => {
      const raw = controller.serialize()
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        // Why: Skip in-place update safely if serialized layout cannot be parsed.
        return
      }
      if (!parsed || typeof parsed !== 'object') return
      // Why: Mutating freshly parsed layout snapshot object before re-hydrating via controller.deserialize().
      const record = parsed as Record<string, unknown>
      if (!record.root || typeof record.root !== 'object') return
      const ext = getFileExtension(file.name)
      const changed = patchRenamedFileInSerializedNode(
        // Why: Root layout node was verified as an object above.
        record.root as Record<string, unknown>,
        file.id,
        file.name,
        ext
      )
      if (changed) {
        controller.deserialize(JSON.stringify(record))
      }
    },
    [controller]
  )

  // Deterministic 2-pane Split <-> 1-pane Grouped toggle (never explodes into N tiny panes!)
  const handleSelectGroupedLayout = useCallback(() => {
    const snap = controller.getSnapshot()
    const leaves = collectLeafNodes(snap.root)
    if (leaves.length <= 1) return
    const rightIds = new Set<string>()
    for (let i = 1; i < leaves.length; i += 1) {
      const leaf = leaves[i]
      if (!leaf) continue
      for (const item of leaf.items) {
        rightIds.add(item.id)
      }
    }
    if (rightIds.size > 0) {
      rememberedRightItemIdsRef.current = rightIds
    }
    controller.setLayoutMode('grouped')
  }, [controller])

  const handleSelectSplitLayout = useCallback(() => {
    const snap = controller.getSnapshot()
    const leaves = collectLeafNodes(snap.root)
    if (leaves.length > 1) return
    if (leaves.length === 0) {
      setController(
        createPanelController<IdePanelMap>({
          registry: panelRegistry,
          initialRoot: createInitialIdeRoot(),
          initialActivePanelId: 'ide-leaf-left'
        })
      )
      return
    }
    const onlyLeaf = leaves[0]
    if (!onlyLeaf) return

    // If only 1 tab is open, pair it with Live Preview (or pricing.ts) into a clean 2-pane split
    if (onlyLeaf.items.length <= 1) {
      const single = onlyLeaf.items[0]
      // Why: PanelItem.params is untyped in tree snapshots.
      const singleParams = single?.params as Partial<IdePaneParams> | undefined
      if (singleParams?.kind === 'preview') {
        const entryFile =
          filesRef.current.find((f) => f.path === 'src/pricing.ts') ?? filesRef.current[0]
        if (entryFile) {
          openFileInIde(entryFile.id, true, entryFile)
        }
      } else {
        openOrToggleLivePreview('app', true)
      }
      return
    }

    const rememberedRight = rememberedRightItemIdsRef.current
    const leftItems: PanelItem<unknown>[] = []
    const rightItems: PanelItem<unknown>[] = []

    for (const item of onlyLeaf.items) {
      // Why: PanelItem.params is untyped in tree snapshots.
      const params = item.params as Partial<IdePaneParams> | undefined
      if (
        rememberedRight.has(item.id) ||
        params?.kind === 'preview' ||
        params?.kind === 'extracted'
      ) {
        rightItems.push(item)
      } else {
        leftItems.push(item)
      }
    }

    if (rightItems.length === 0) {
      const mdIdx = leftItems.findIndex((it) => {
        // Why: PanelItem.params is untyped in tree snapshots.
        const p = it.params as Partial<IdePaneParams> | undefined
        return p?.extension === 'md' || p?.extension === 'markdown'
      })
      const moveIdx =
        mdIdx >= 0
          ? mdIdx
          : Math.max(
              0,
              leftItems.findIndex((it) => it.id !== onlyLeaf.activeItemId)
            )
      const [moved] = leftItems.splice(moveIdx >= 0 ? moveIdx : leftItems.length - 1, 1)
      if (moved) rightItems.push(moved)
    }

    if (leftItems.length === 0 && rightItems.length >= 2) {
      const moved = rightItems.shift()
      if (moved) leftItems.push(moved)
    }

    if (leftItems.length === 0 || rightItems.length === 0) return

    const activeItemId = onlyLeaf.activeItemId
    const leftActiveId =
      activeItemId && leftItems.some((it) => it.id === activeItemId)
        ? activeItemId
        : (leftItems[0]?.id ?? null)
    const rightActiveId =
      activeItemId && rightItems.some((it) => it.id === activeItemId)
        ? activeItemId
        : (rightItems.find((it) => {
            // Why: PanelItem.params is untyped in tree snapshots.
            const p = it.params as Partial<IdePaneParams> | undefined
            return p?.kind === 'preview'
          })?.id ??
          rightItems[0]?.id ??
          null)
    const activePanelId =
      activeItemId && rightItems.some((it) => it.id === activeItemId)
        ? 'ide-leaf-right'
        : 'ide-leaf-left'

    const payload = {
      version: 1 as const,
      root: {
        type: 'branch' as const,
        id: 'ide-root',
        orientation: 'horizontal' as const,
        sizes: [56, 44],
        children: [
          {
            type: 'leaf' as const,
            id: 'ide-leaf-left',
            activeItemId: leftActiveId,
            items: leftItems.map(stripItemForSerialization)
          },
          {
            type: 'leaf' as const,
            id: 'ide-leaf-right',
            activeItemId: rightActiveId,
            items: rightItems.map(stripItemForSerialization)
          }
        ]
      },
      activePanelId,
      maximizedPanelId: null
    }

    controller.deserialize(JSON.stringify(payload))
  }, [controller, openFileInIde, openOrToggleLivePreview, panelRegistry])

  // Create new file or folder
  const createFileAtPath = useCallback(
    (rawPath: string) => {
      const cleanPath = rawPath.trim().replace(/^\/+|\/+$/g, '')
      if (!cleanPath) return
      const existingByPath = filesRef.current.find((f) => f.path === cleanPath)
      if (existingByPath) {
        openFileInIde(existingByPath.id, false, existingByPath)
        return
      }
      const name = deriveNameFromPath(cleanPath)
      const folder = deriveFolderFromPath(cleanPath)
      const created: CodeWorkspaceFile = {
        id: `code-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        path: cleanPath,
        name,
        folder,
        language: detectLanguageFromName(name),
        content: createTemplateContent(name),
        isEntry: false,
        updatedAt: new Date().toISOString()
      }
      setFiles((prev) => [...prev, created].toSorted((a, b) => a.path.localeCompare(b.path)))
      if (folder) {
        setEmptyFolders((prev) => prev.filter((f) => f !== folder))
        setExpandedFolderIds((prev) => {
          const next = new Set(prev)
          const parts = folder.split('/')
          let acc = ''
          for (const part of parts) {
            acc = acc ? `${acc}/${part}` : part
            next.add(`dir:${acc}`)
          }
          return [...next]
        })
      }
      openFileInIde(created.id, false, created)
      void persistCodeFile(created)
    },
    [openFileInIde, persistCodeFile]
  )

  const createFolderAtPath = useCallback((rawFolder: string) => {
    const clean = rawFolder.trim().replace(/^\/+|\/+$/g, '')
    if (!clean) return
    setEmptyFolders((prev) => (prev.includes(clean) ? prev : [...prev, clean]))
    setExpandedFolderIds((prev) => {
      const next = new Set(prev)
      const parts = clean.split('/')
      let acc = ''
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part
        next.add(`dir:${acc}`)
      }
      return [...next]
    })
  }, [])

  const handleDuplicateFile = useCallback(
    (fileId: string) => {
      const source = filesRef.current.find((f) => f.id === fileId)
      if (!source || source.binaryResource) return
      const dot = source.name.lastIndexOf('.')
      const stem = dot > 0 ? source.name.slice(0, dot) : source.name
      const ext = dot > 0 ? source.name.slice(dot) : ''
      let candidateName = `${stem}-copy${ext}`
      let suffix = 2
      const existingPaths = new Set(filesRef.current.map((f) => f.path))
      while (
        existingPaths.has(source.folder ? `${source.folder}/${candidateName}` : candidateName)
      ) {
        candidateName = `${stem}-copy-${suffix}${ext}`
        suffix += 1
      }
      const nextPath = source.folder ? `${source.folder}/${candidateName}` : candidateName
      const created: CodeWorkspaceFile = {
        id: `code-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        path: nextPath,
        name: candidateName,
        folder: source.folder,
        language: source.language,
        content: draftsRef.current[source.id] ?? source.content,
        isEntry: false,
        updatedAt: new Date().toISOString()
      }
      setFiles((prev) => [...prev, created].toSorted((a, b) => a.path.localeCompare(b.path)))
      openFileInIde(created.id, false, created)
      void persistCodeFile(created)
    },
    [openFileInIde, persistCodeFile]
  )

  const handleDeleteFile = useCallback(
    (fileId: string) => {
      const target = filesRef.current.find((f) => f.id === fileId)
      if (!target) return
      const openItemIds = collectItemIdsByFileId(controller.getSnapshot().root, fileId)
      for (const itemId of openItemIds) {
        controller.closeItem(itemId)
      }
      setFiles((prev) => prev.filter((f) => f.id !== fileId))
      setDrafts((prev) => {
        if (!(fileId in prev)) return prev
        const copy = { ...prev }
        delete copy[fileId]
        return copy
      })
      setRunDiagnosticsByFile((prev) => {
        if (!(fileId in prev)) return prev
        const copy = { ...prev }
        delete copy[fileId]
        return copy
      })
      if (!target.binaryResource) {
        void deletePersistedCodeFile(fileId, target.path)
      }
    },
    [controller, deletePersistedCodeFile]
  )

  const handleDeleteFolder = useCallback(
    (folderPath: string) => {
      const prefix = `${folderPath}/`
      const victims = filesRef.current.filter(
        (f) => f.folder === folderPath || f.folder.startsWith(prefix)
      )
      for (const victim of victims) {
        const openItemIds = collectItemIdsByFileId(controller.getSnapshot().root, victim.id)
        for (const itemId of openItemIds) {
          controller.closeItem(itemId)
        }
        if (!victim.binaryResource) {
          void deletePersistedCodeFile(victim.id, victim.path)
        }
      }
      setFiles((prev) =>
        prev.filter((f) => f.folder !== folderPath && !f.folder.startsWith(prefix))
      )
      setEmptyFolders((prev) =>
        prev.filter((folder) => folder !== folderPath && !folder.startsWith(prefix))
      )
    },
    [controller, deletePersistedCodeFile]
  )

  const requestDeleteFile = useCallback((fileId: string) => {
    const target = filesRef.current.find((f) => f.id === fileId)
    if (!target) return
    setPendingDelete({ kind: 'file', fileId: target.id, label: target.path })
  }, [])

  const requestDeleteFolder = useCallback((folderPath: string) => {
    const prefix = `${folderPath}/`
    const fileCount = filesRef.current.filter(
      (f) => f.folder === folderPath || f.folder.startsWith(prefix)
    ).length
    setPendingDelete({ kind: 'folder', folderPath, label: folderPath, fileCount })
  }, [])

  const confirmPendingDelete = useCallback(() => {
    if (!pendingDelete) return
    const target = pendingDelete
    setPendingDelete(null)
    if (target.kind === 'file') {
      handleDeleteFile(target.fileId)
    } else {
      handleDeleteFolder(target.folderPath)
    }
  }, [handleDeleteFile, handleDeleteFolder, pendingDelete])

  // Real TreeView rename (files & folders)
  const handleTreeRename = useCallback(
    (node: TreeNodeData<ExplorerNodeMeta>, rawNextLabel: string) => {
      const nextLabel = rawNextLabel.trim().replace(/^\/+|\/+$/g, '')
      if (!nextLabel || nextLabel.includes('/')) return

      if (node.data?.kind === 'file' && node.data.fileId) {
        const existing = filesRef.current.find((f) => f.id === node.data?.fileId)
        if (!existing || existing.name === nextLabel) return
        const nextPath = existing.folder ? `${existing.folder}/${nextLabel}` : nextLabel
        const updated: CodeWorkspaceFile = {
          ...existing,
          name: nextLabel,
          path: nextPath,
          language: detectLanguageFromName(nextLabel),
          content: draftsRef.current[existing.id] ?? existing.content,
          updatedAt: new Date().toISOString()
        }
        setFiles((prev) =>
          prev
            .map((f) => (f.id === existing.id ? updated : f))
            .toSorted((a, b) => a.path.localeCompare(b.path))
        )
        refreshOpenPaneTitleInPlace(updated)
        void persistCodeFile(updated)
        return
      }

      if (node.data?.kind === 'folder') {
        const oldFolder = node.data.folderPath
        const parent = deriveFolderFromPath(oldFolder)
        const newFolder = parent ? `${parent}/${nextLabel}` : nextLabel
        if (newFolder === oldFolder) return
        const oldPrefix = `${oldFolder}/`
        const changedFiles: CodeWorkspaceFile[] = []
        setFiles((prev) =>
          prev
            .map((file) => {
              if (file.folder === oldFolder) {
                const updated: CodeWorkspaceFile = {
                  ...file,
                  folder: newFolder,
                  path: `${newFolder}/${file.name}`,
                  content: draftsRef.current[file.id] ?? file.content,
                  updatedAt: new Date().toISOString()
                }
                changedFiles.push(updated)
                return updated
              }
              if (file.folder.startsWith(oldPrefix)) {
                const tail = file.folder.slice(oldPrefix.length)
                const remappedFolder = `${newFolder}/${tail}`
                const updated: CodeWorkspaceFile = {
                  ...file,
                  folder: remappedFolder,
                  path: `${remappedFolder}/${file.name}`,
                  content: draftsRef.current[file.id] ?? file.content,
                  updatedAt: new Date().toISOString()
                }
                changedFiles.push(updated)
                return updated
              }
              return file
            })
            .toSorted((a, b) => a.path.localeCompare(b.path))
        )
        setEmptyFolders((prev) =>
          prev.map((folder) => {
            if (folder === oldFolder) return newFolder
            if (folder.startsWith(oldPrefix))
              return `${newFolder}/${folder.slice(oldPrefix.length)}`
            return folder
          })
        )
        setExpandedFolderIds((prev) =>
          prev.map((id) => {
            if (id === `dir:${oldFolder}`) return `dir:${newFolder}`
            if (id.startsWith(`dir:${oldPrefix}`)) {
              return `dir:${newFolder}/${id.slice(`dir:${oldPrefix}`.length)}`
            }
            return id
          })
        )
        for (const f of changedFiles) {
          void persistCodeFile(f)
        }
      }
    },
    [persistCodeFile, refreshOpenPaneTitleInPlace]
  )

  // Real TreeView drag-and-drop reparenting across folders
  const handleTreeMoveNode = useCallback(
    (sourceId: string, targetId: string, position: TreeDropPosition) => {
      let targetFolder = ''
      if (targetId.startsWith('dir:')) {
        const folderPath = targetId.slice(4)
        targetFolder = position === 'inside' ? folderPath : deriveFolderFromPath(folderPath)
      } else {
        const targetFile = filesRef.current.find((f) => f.id === targetId)
        targetFolder = targetFile?.folder ?? ''
      }

      if (!sourceId.startsWith('dir:')) {
        const file = filesRef.current.find((f) => f.id === sourceId)
        if (!file || file.folder === targetFolder) return
        const nextPath = targetFolder ? `${targetFolder}/${file.name}` : file.name
        const updated: CodeWorkspaceFile = {
          ...file,
          folder: targetFolder,
          path: nextPath,
          content: draftsRef.current[file.id] ?? file.content,
          updatedAt: new Date().toISOString()
        }
        setFiles((prev) =>
          prev
            .map((f) => (f.id === file.id ? updated : f))
            .toSorted((a, b) => a.path.localeCompare(b.path))
        )
        if (targetFolder) {
          setEmptyFolders((prev) => prev.filter((f) => f !== targetFolder))
          setExpandedFolderIds((prev) =>
            prev.includes(`dir:${targetFolder}`) ? prev : [...prev, `dir:${targetFolder}`]
          )
        }
        void persistCodeFile(updated)
        return
      }

      const sourceFolder = sourceId.slice(4)
      const leaf = deriveNameFromPath(sourceFolder)
      const nextFolder = targetFolder ? `${targetFolder}/${leaf}` : leaf
      if (nextFolder === sourceFolder || nextFolder.startsWith(`${sourceFolder}/`)) return
      const sourcePrefix = `${sourceFolder}/`
      const changedFiles: CodeWorkspaceFile[] = []

      setFiles((prev) =>
        prev
          .map((file) => {
            if (file.folder === sourceFolder) {
              const updated: CodeWorkspaceFile = {
                ...file,
                folder: nextFolder,
                path: `${nextFolder}/${file.name}`,
                content: draftsRef.current[file.id] ?? file.content,
                updatedAt: new Date().toISOString()
              }
              changedFiles.push(updated)
              return updated
            }
            if (file.folder.startsWith(sourcePrefix)) {
              const remapped = `${nextFolder}/${file.folder.slice(sourcePrefix.length)}`
              const updated: CodeWorkspaceFile = {
                ...file,
                folder: remapped,
                path: `${remapped}/${file.name}`,
                content: draftsRef.current[file.id] ?? file.content,
                updatedAt: new Date().toISOString()
              }
              changedFiles.push(updated)
              return updated
            }
            return file
          })
          .toSorted((a, b) => a.path.localeCompare(b.path))
      )
      setEmptyFolders((prev) =>
        prev.map((folder) => {
          if (folder === sourceFolder) return nextFolder
          if (folder.startsWith(sourcePrefix)) {
            return `${nextFolder}/${folder.slice(sourcePrefix.length)}`
          }
          return folder
        })
      )
      if (targetFolder) {
        setExpandedFolderIds((prev) =>
          prev.includes(`dir:${targetFolder}`) ? prev : [...prev, `dir:${targetFolder}`]
        )
      }
      for (const f of changedFiles) {
        void persistCodeFile(f)
      }
    },
    [persistCodeFile]
  )

  const handleTreeCreate = useCallback(
    (parentId: string | null, label: string) => {
      const parentFolder = parentId?.startsWith('dir:') ? parentId.slice(4) : ''
      const clean = label.trim().replace(/^\/+/, '')
      if (!clean) return
      const isFolder = treeCreateModeRef.current === 'folder' || clean.endsWith('/')
      const cleanNoTrail = clean.replace(/\/+$/, '')
      const fullPath = parentFolder ? `${parentFolder}/${cleanNoTrail}` : cleanNoTrail
      if (isFolder) {
        createFolderAtPath(fullPath)
      } else {
        createFileAtPath(fullPath)
      }
      treeCreateModeRef.current = 'file'
    },
    [createFileAtPath, createFolderAtPath]
  )

  const handleQuickCreateSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault()
      const raw = quickCreateValue.trim()
      if (!raw || !quickCreateMode) {
        setQuickCreateMode(null)
        setQuickCreateValue('')
        return
      }
      const defaultFolder = activeFile?.folder ?? ''
      const fullPath =
        !raw.includes('/') && defaultFolder && quickCreateMode === 'file'
          ? `${defaultFolder}/${raw}`
          : raw
      if (quickCreateMode === 'folder') {
        createFolderAtPath(raw)
      } else {
        createFileAtPath(fullPath)
      }
      setQuickCreateMode(null)
      setQuickCreateValue('')
    },
    [activeFile?.folder, createFileAtPath, createFolderAtPath, quickCreateMode, quickCreateValue]
  )

  const handleUploadLocalFiles = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const picked = event.target.files
      if (!picked || picked.length === 0) return
      const incoming = Array.from(picked)
      event.target.value = ''

      let firstCreated: CodeWorkspaceFile | null = null
      for (const rawFile of incoming) {
        const ext = getFileExtension(rawFile.name)
        const id = `upload-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
        if (TEXT_EXTENSIONS.has(ext) || rawFile.type.startsWith('text/')) {
          const text = await rawFile.text()
          const uploaded: CodeWorkspaceFile = {
            id,
            path: `uploads/${rawFile.name}`,
            name: rawFile.name,
            folder: 'uploads',
            language: detectLanguageFromName(rawFile.name),
            content: text,
            isEntry: false,
            updatedAt: new Date().toISOString()
          }
          setFiles((prev) => [...prev, uploaded].toSorted((a, b) => a.path.localeCompare(b.path)))
          void persistCodeFile(uploaded)
          if (!firstCreated) firstCreated = uploaded
        } else {
          const buffer = await rawFile.arrayBuffer()
          const bytes = new Uint8Array(buffer)
          const resource: ViewerResource = {
            id,
            name: rawFile.name,
            mimeType: rawFile.type || undefined,
            extension: ext || undefined,
            size: rawFile.size,
            source: { kind: 'bytes', bytes }
          }
          const uploaded: CodeWorkspaceFile = {
            id,
            path: `uploads/${rawFile.name}`,
            name: rawFile.name,
            folder: 'uploads',
            language: ext || 'binary',
            content: '',
            isEntry: false,
            updatedAt: new Date().toISOString(),
            binaryResource: resource
          }
          setFiles((prev) => [...prev, uploaded].toSorted((a, b) => a.path.localeCompare(b.path)))
          if (!firstCreated) firstCreated = uploaded
        }
      }
      setExpandedFolderIds((prev) =>
        prev.includes('dir:uploads') ? prev : [...prev, 'dir:uploads']
      )
      if (firstCreated) {
        openFileInIde(firstCreated.id, false, firstCreated)
      }
    },
    [openFileInIde, persistCodeFile]
  )

  // Listen to Live Preview and Sandbox TS/JS runner postMessage events
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // Why: postMessage payloads are typed unknown in DOM MessageEvent.
      const payload = event.data as Record<string, unknown> | null
      if (!payload || typeof payload !== 'object') return

      if (
        payload.source === 'beacon-preview-console' &&
        payload.token === previewTokenRef.current &&
        event.source === previewIframeRef.current?.contentWindow
      ) {
        const level = toLogLevel(typeof payload.level === 'string' ? payload.level : 'info')
        const message =
          typeof payload.message === 'string' ? payload.message : String(payload.message ?? '')
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level,
            source: 'preview',
            message
          }
        ])
        return
      }

      if (payload.source === 'beacon-code-runner') {
        const token = typeof payload.token === 'string' ? payload.token : ''
        setSandboxRun((current) => {
          if (!current || current.token !== token) return current
          if (sandboxTimeoutRef.current !== null) {
            window.clearTimeout(sandboxTimeoutRef.current)
            sandboxTimeoutRef.current = null
          }
          const ok = Boolean(payload.ok)
          const durationMs = typeof payload.durationMs === 'number' ? payload.durationMs : 1
          const rawLogs = Array.isArray(payload.logs) ? payload.logs : []
          const entries: Omit<LogEntry, 'id'>[] = []
          for (const rawEntry of rawLogs) {
            if (!rawEntry || typeof rawEntry !== 'object') continue
            // Why: Sandbox iframe posts structured { level, source, message } log items.
            const item = rawEntry as Record<string, unknown>
            entries.push({
              timestamp: Date.now(),
              level: toLogLevel(typeof item.level === 'string' ? item.level : 'info'),
              source: typeof item.source === 'string' ? item.source : 'runtime',
              message: typeof item.message === 'string' ? item.message : '',
              data: { fileId: current.fileId, line: 1 }
            })
          }
          entries.push({
            timestamp: Date.now(),
            level: ok ? 'success' : 'error',
            source: 'runner',
            message: ok
              ? `Executed ${current.filePath} cleanly (exit 0)`
              : `Runtime error in ${current.filePath}: ${typeof payload.error === 'string' ? payload.error : 'Execution failed'}`,
            durationMs,
            data: { fileId: current.fileId, line: 1 }
          })
          appendConsoleLogs(entries)
          if (!ok && typeof payload.error === 'string') {
            const errorMsg = payload.error
            setRunDiagnosticsByFile((prev) => ({
              ...prev,
              [current.fileId]: [
                ...(prev[current.fileId] ?? []),
                { line: 1, column: 1, severity: 'error', message: errorMsg, source: 'Runtime' }
              ]
            }))
          }
          setIsRunning(false)
          setLastRunStatus(ok ? 'passed' : 'failed')
          setLastDurationMs(durationMs)
          return null
        })
      }
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [appendConsoleLogs])

  const stopActiveRun = useCallback(() => {
    if (runAbortRef.current) {
      runAbortRef.current.abort()
      runAbortRef.current = null
    }
    if (sandboxTimeoutRef.current !== null) {
      window.clearTimeout(sandboxTimeoutRef.current)
      sandboxTimeoutRef.current = null
    }
    setSandboxRun(null)
    setIsRunning(false)
    setLastRunStatus('idle')
    appendConsoleLogs([
      {
        timestamp: Date.now(),
        level: 'warn',
        source: 'runner',
        message: 'Execution stopped by user.'
      }
    ])
  }, [appendConsoleLogs])

  const triggerExplicitPreviewReload = useCallback(() => {
    setPreviewNonce((prev) => {
      const next = prev + 1
      lastExplicitReloadNonceRef.current = next
      return next
    })
  }, [])

  // Real Code Runner (FastAPI POST /api/code/run + sandboxed iframe JS/TS evaluator)
  const runCodeFile = useCallback(
    async (targetFile?: CodeWorkspaceFile | null) => {
      const file =
        targetFile ??
        activeFile ??
        filesRef.current.find((f) => f.path === 'scripts/revenue_forecast.py') ??
        filesRef.current[0]
      if (!file) return

      setConsoleOpen(true)
      setLastRunTargetLabel(file.path)
      const ext = getFileExtension(file.name)
      if (ext === 'html') {
        openOrToggleLivePreview(file.path === 'index.html' ? 'app' : 'active-html', true)
        triggerExplicitPreviewReload()
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'info',
            source: 'preview',
            message: `Loaded ${file.path} in Live Preview.`
          }
        ])
        return
      }
      if (ext === 'mmd' || ext === 'mermaid') {
        openOrToggleLivePreview('active-mmd', true)
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'info',
            source: 'preview',
            message: `Rendered Mermaid diagram ${file.path} in Live Preview.`
          }
        ])
        return
      }

      if (file.binaryResource) {
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'warn',
            source: 'runner',
            message: `${file.name} is a binary document and cannot be executed.`
          }
        ])
        return
      }

      if (runAbortRef.current) runAbortRef.current.abort()
      const abort = new AbortController()
      runAbortRef.current = abort
      setIsRunning(true)
      setLastRunStatus('running')
      setLastDurationMs(null)

      const content = draftsRef.current[file.id] ?? file.content
      const workspaceFilesPayload = filesRef.current
        .filter((f) => !f.binaryResource)
        .map((f) => ({
          id: f.id,
          path: f.path,
          name: f.name,
          language: f.language,
          content: draftsRef.current[f.id] ?? f.content
        }))

      const isJsOrTs = ext === 'ts' || ext === 'tsx' || ext === 'js' || ext === 'jsx'

      try {
        const res = await apiRequest<BackendCodeRunResponse>('/api/code/run', {
          method: 'POST',
          signal: abort.signal,
          body: {
            language: file.language,
            command: 'run',
            filePath: file.path,
            content,
            files: workspaceFilesPayload
          }
        })

        const nextDiagnostics: CodeEditorDiagnostic[] = (res.diagnostics ?? []).map((d) => ({
          line: Math.max(1, Number(d.line ?? 1)),
          column: Math.max(1, Number(d.col ?? 1)),
          severity: toDiagnosticSeverity(d.severity),
          message: String(d.message ?? 'Diagnostic reported'),
          source: res.language.toUpperCase()
        }))
        setRunDiagnosticsByFile((prev) => ({ ...prev, [file.id]: nextDiagnostics }))

        const mappedLogs: Omit<LogEntry, 'id'>[] = (res.logs ?? []).map((entry) => ({
          timestamp: entry.timestamp ?? Date.now(),
          level: toLogLevel(entry.level),
          source: entry.source ?? res.language,
          message: entry.message ?? '',
          data: { fileId: file.id, line: nextDiagnostics[0]?.line ?? 1 }
        }))
        if (!isJsOrTs) {
          mappedLogs.push({
            timestamp: Date.now(),
            level: res.status === 'passed' ? 'success' : 'error',
            source: 'runner',
            message: `${file.path} finished with exit code ${res.exitCode}`,
            durationMs: res.durationMs,
            data: { fileId: file.id, line: nextDiagnostics[0]?.line ?? 1 }
          })
        }
        appendConsoleLogs(mappedLogs)

        if (isJsOrTs && res.status === 'passed') {
          const token = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
          const srcDoc = buildTsSandboxRunnerSrcDoc(
            file,
            content,
            filesRef.current,
            draftsRef.current,
            token
          )
          setSandboxRun({ token, fileId: file.id, filePath: file.path, srcDoc })
          sandboxTimeoutRef.current = window.setTimeout(() => {
            setSandboxRun((cur) => (cur?.token === token ? null : cur))
            setIsRunning(false)
            setLastRunStatus('failed')
            appendConsoleLogs([
              {
                timestamp: Date.now(),
                level: 'error',
                source: 'runner',
                message: `Sandboxed execution of ${file.path} timed out after 2500ms.`
              }
            ])
          }, 2500)
          return
        }

        setIsRunning(false)
        setLastRunStatus(res.status === 'passed' ? 'passed' : 'failed')
        setLastDurationMs(res.durationMs)
      } catch (err) {
        // Why: Handle abort cleanly and provide real local validation/sandbox fallback only when backend is unreachable.
        if (abort.signal.aborted) return

        if (isJsOrTs) {
          const token = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
          const srcDoc = buildTsSandboxRunnerSrcDoc(
            file,
            content,
            filesRef.current,
            draftsRef.current,
            token
          )
          appendConsoleLogs([
            {
              timestamp: Date.now(),
              level: 'info',
              source: 'runner',
              message: `$ run ${file.path} (browser sandbox)`
            }
          ])
          setRunDiagnosticsByFile((prev) => ({ ...prev, [file.id]: [] }))
          setSandboxRun({ token, fileId: file.id, filePath: file.path, srcDoc })
          sandboxTimeoutRef.current = window.setTimeout(() => {
            setSandboxRun((cur) => (cur?.token === token ? null : cur))
            setIsRunning(false)
            setLastRunStatus('failed')
          }, 2500)
          return
        }

        if (ext === 'json') {
          const t0 = performance.now()
          const diags = validateJsonDiagnostics(content)
          const elapsed = Math.max(1, Math.round(performance.now() - t0))
          setRunDiagnosticsByFile((prev) => ({ ...prev, [file.id]: diags }))
          appendConsoleLogs([
            {
              timestamp: Date.now(),
              level: diags.length === 0 ? 'success' : 'error',
              source: 'json',
              message:
                diags.length === 0
                  ? `${file.path}: valid JSON.`
                  : `${file.path}: ${diags[0]?.message ?? 'Invalid JSON'}`,
              durationMs: elapsed,
              data: { fileId: file.id, line: diags[0]?.line ?? 1 }
            }
          ])
          setIsRunning(false)
          setLastRunStatus(diags.length === 0 ? 'passed' : 'failed')
          setLastDurationMs(elapsed)
          return
        }

        const errMsg = err instanceof Error ? err.message : String(err)
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'error',
            source: 'runner',
            message: `Backend runner unavailable for ${file.path}: ${errMsg}`
          }
        ])
        setIsRunning(false)
        setLastRunStatus('failed')
      }
    },
    [activeFile, appendConsoleLogs, openOrToggleLivePreview, triggerExplicitPreviewReload]
  )

  // Real Find-in-Files via POST /api/code/search + local fallback
  useEffect(() => {
    const trimmed = searchQuery.trim()
    if (!trimmed) {
      setSearchHits([])
      setSearchError(null)
      setSearchBusy(false)
      return
    }

    const abort = new AbortController()
    const timer = window.setTimeout(() => {
      setSearchBusy(true)
      const payloadFiles = filesRef.current
        .filter((f) => !f.binaryResource)
        .map((f) => ({
          id: f.id,
          path: f.path,
          name: f.name,
          content: draftsRef.current[f.id] ?? f.content
        }))

      void apiRequest<readonly BackendSearchHit[]>('/api/code/search', {
        method: 'POST',
        signal: abort.signal,
        body: {
          query: trimmed,
          regex: searchRegex,
          caseSensitive: searchCaseSensitive,
          files: payloadFiles
        }
      })
        .then((hits) => {
          if (abort.signal.aborted) return
          setSearchHits(hits)
          setSearchError(null)
          setSearchBusy(false)
        })
        .catch((err) => {
          // Why: Fallback to identical local search when FastAPI is unavailable, while preserving regex errors.
          if (abort.signal.aborted) return
          const msg = err instanceof Error ? err.message : ''
          if (msg.toLowerCase().includes('regular expression')) {
            setSearchHits([])
            setSearchError(msg)
            setSearchBusy(false)
            return
          }
          const local = searchFilesLocally(
            filesRef.current,
            draftsRef.current,
            trimmed,
            searchRegex,
            searchCaseSensitive
          )
          setSearchHits(local.hits)
          setSearchError(local.error)
          setSearchBusy(false)
        })
    }, 180)

    return () => {
      window.clearTimeout(timer)
      abort.abort()
    }
  }, [drafts, files, searchCaseSensitive, searchQuery, searchRegex])

  // Imperative CodeEditorHandle.revealRange jump for Search rail & diagnostic clicks
  useEffect(() => {
    if (!pendingJump) return
    const attemptReveal = (): boolean => {
      const snap = controller.getSnapshot()
      const leaves = collectLeafNodes(snap.root)
      let targetItemId: string | null = null

      const activeLeaf = leaves.find((l) => l.id === snap.activePanelId)
      if (activeLeaf) {
        const activeItem =
          activeLeaf.items.find((it) => it.id === activeLeaf.activeItemId) ?? activeLeaf.items[0]
        // Why: PanelItem.params is untyped in tree snapshots.
        const params = activeItem?.params as Partial<IdePaneParams> | undefined
        if (params?.kind === 'file' && params.fileId === pendingJump.fileId && activeItem) {
          targetItemId = activeItem.id
        }
      }

      if (!targetItemId) {
        const match = findPaneByPredicate(
          snap.root,
          (p) => p.kind === 'file' && p.fileId === pendingJump.fileId
        )
        targetItemId = match?.itemId ?? null
      }

      if (!targetItemId) return false
      const handle = editorHandlesByItemRef.current.get(targetItemId)
      if (!handle) return false
      handle.revealRange(pendingJump.line, pendingJump.col, pendingJump.length)
      return true
    }

    if (attemptReveal()) return
    const timer = window.setTimeout(() => {
      attemptReveal()
    }, 65)
    return () => window.clearTimeout(timer)
  }, [controller, pendingJump])

  const jumpToSearchHit = useCallback(
    (hit: BackendSearchHit) => {
      openFileInIde(hit.fileId, false)
      setPendingJump({
        fileId: hit.fileId,
        line: hit.line,
        col: hit.col,
        length: hit.matchLength,
        nonce: Date.now()
      })
    },
    [openFileInIde]
  )

  const explorerTreeNodes = useMemo(
    () => buildExplorerTree(files, emptyFolders, dirtyIds),
    [dirtyIds, emptyFolders, files]
  )

  const allFolderNodeIds = useMemo(
    () => collectFolderNodeIds(explorerTreeNodes),
    [explorerTreeNodes]
  )
  const hasExpandedFolders = expandedFolderIds.length > 0

  const selectedTreeIds = useMemo(() => (activeFileId ? [activeFileId] : []), [activeFileId])

  const railItems = useMemo<readonly WorkbenchRailItem[]>(
    () => [
      { id: 'explorer', label: 'Explorer', icon: <FolderTree size={16} /> },
      { id: 'search', label: 'Search in Files', icon: <Search size={16} /> },
      { id: 'run', label: 'Run & Preview', icon: <Play size={16} /> }
    ],
    []
  )

  const handleResetLayout = useCallback(() => {
    rememberedRightItemIdsRef.current = new Set([
      'ide-pane:live-preview',
      'ide-pane:beacon-arch-md'
    ])
    setController(
      createPanelController<IdePanelMap>({
        registry: panelRegistry,
        initialRoot: createInitialIdeRoot(),
        initialActivePanelId: 'ide-leaf-left'
      })
    )
  }, [panelRegistry])

  // Strict preview-relevant files + 250ms debounce so non-preview edits NEVER reload iframe or spam console
  const activeHtmlFile = useMemo(
    () => (activeFile && getFileExtension(activeFile.name) === 'html' ? activeFile : undefined),
    [activeFile]
  )

  const activeMmdFile = useMemo(() => {
    if (
      activeFile &&
      (getFileExtension(activeFile.name) === 'mmd' ||
        getFileExtension(activeFile.name) === 'mermaid')
    ) {
      return activeFile
    }
    return files.find((f) => getFileExtension(f.name) === 'mmd') ?? null
  }, [activeFile, files])

  const activeCsvFile = useMemo(() => {
    if (activeFile && getFileExtension(activeFile.name) === 'csv') return activeFile
    return files.find((f) => getFileExtension(f.name) === 'csv') ?? null
  }, [activeFile, files])

  const previewRelevantSignature = useMemo(() => {
    const relevantParts: string[] = [
      previewTarget,
      previewTarget === 'active-html' ? (activeHtmlFile?.id ?? '') : '',
      resolvedTheme
    ]
    for (const file of files) {
      if (!isPreviewRelevantFile(file)) continue
      relevantParts.push(`${file.id}:${file.path}:${drafts[file.id] ?? file.content}`)
    }
    return relevantParts.join('\u0000')
  }, [activeHtmlFile?.id, drafts, files, previewTarget, resolvedTheme])

  const [previewSrcDoc, setPreviewSrcDoc] = useState<string>(() =>
    buildLivePreviewSrcDoc(files, drafts, previewTokenRef.current, {
      theme: resolvedTheme,
      logOnLoad: false
    })
  )

  const prevPreviewNonceRef = useRef(previewNonce)
  useEffect(() => {
    const isExplicitReload = previewNonce !== prevPreviewNonceRef.current
    prevPreviewNonceRef.current = previewNonce
    const buildDoc = (logOnLoad: boolean) => {
      const targetHtml =
        previewTarget === 'active-html' && activeHtmlFile
          ? filesRef.current.find((f) => f.id === activeHtmlFile.id)
          : undefined
      return buildLivePreviewSrcDoc(filesRef.current, draftsRef.current, previewTokenRef.current, {
        theme: resolvedTheme,
        logOnLoad,
        overrideHtmlFile: targetHtml
      })
    }

    if (isExplicitReload) {
      setPreviewSrcDoc(buildDoc(previewNonce === lastExplicitReloadNonceRef.current))
      return
    }

    const timer = window.setTimeout(() => {
      setPreviewSrcDoc(buildDoc(false))
    }, 250)
    return () => window.clearTimeout(timer)
  }, [activeHtmlFile, previewNonce, previewRelevantSignature, previewTarget, resolvedTheme])

  // Debounced, referentially stable ViewerResource objects for Mermaid & CSV tabs (prevents FileViewer/MermaidViewer stuck skeleton!)
  const liveMmdText = activeMmdFile ? (drafts[activeMmdFile.id] ?? activeMmdFile.content) : ''
  const [debouncedMmdText, setDebouncedMmdText] = useState(liveMmdText)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedMmdText(liveMmdText), 200)
    return () => window.clearTimeout(timer)
  }, [liveMmdText])

  const mmdPreviewResource = useMemo<ViewerResource | null>(() => {
    if (!activeMmdFile) return null
    return {
      id: `${activeMmdFile.id}-preview-${previewNonce}`,
      name: activeMmdFile.name,
      extension: 'mmd',
      mimeType: 'text/vnd.mermaid',
      source: {
        kind: 'text',
        text: debouncedMmdText
      }
    }
  }, [activeMmdFile, debouncedMmdText, previewNonce])

  const liveCsvText = activeCsvFile ? (drafts[activeCsvFile.id] ?? activeCsvFile.content) : ''
  const [debouncedCsvText, setDebouncedCsvText] = useState(liveCsvText)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedCsvText(liveCsvText), 200)
    return () => window.clearTimeout(timer)
  }, [liveCsvText])

  const csvPreviewResource = useMemo<ViewerResource | null>(() => {
    if (!activeCsvFile) return null
    return {
      id: `${activeCsvFile.id}-preview-${previewNonce}`,
      name: activeCsvFile.name,
      extension: 'csv',
      mimeType: 'text/csv',
      source: {
        kind: 'text',
        text: debouncedCsvText
      }
    }
  }, [activeCsvFile, debouncedCsvText, previewNonce])

  // Aggregate workspace diagnostics for Run & Preview rail
  const workspaceDiagnosticsSummary = useMemo(() => {
    const items: Array<{
      readonly fileId: string
      readonly path: string
      readonly diagnostic: CodeEditorDiagnostic
    }> = []
    for (const file of files) {
      const liveText = drafts[file.id] ?? file.content
      const liveJsonDiags =
        getFileExtension(file.name) === 'json' ? validateJsonDiagnostics(liveText) : []
      const runDiags = runDiagnosticsByFile[file.id] ?? []
      const combined = liveJsonDiags.length > 0 ? liveJsonDiags : runDiags
      for (const diagnostic of combined) {
        items.push({ fileId: file.id, path: file.path, diagnostic })
      }
    }
    return items
  }, [drafts, files, runDiagnosticsByFile])

  // Group search hits by file path for crisp multi-match display
  const groupedSearchHits = useMemo(() => {
    const groups = new Map<
      string,
      { readonly fileId: string; readonly path: string; readonly hits: BackendSearchHit[] }
    >()
    for (const hit of searchHits) {
      const existing = groups.get(hit.fileId)
      if (existing) {
        existing.hits.push(hit)
      } else {
        groups.set(hit.fileId, { fileId: hit.fileId, path: hit.path, hits: [hit] })
      }
    }
    return [...groups.values()]
  }, [searchHits])

  const quickRunTargets = useMemo(
    () => [
      {
        id: 'target-preview',
        title: 'Live Web Preview',
        path: 'index.html',
        badge: 'HTML/TS',
        kind: 'preview' as const
      },
      {
        id: 'target-py',
        title: 'Revenue Forecast',
        path: 'scripts/revenue_forecast.py',
        badge: 'Python',
        kind: 'run' as const
      },
      {
        id: 'target-ts',
        title: 'Pricing Estimator',
        path: 'src/pricing.ts',
        badge: 'TypeScript',
        kind: 'run' as const
      },
      {
        id: 'target-json',
        title: 'Plan Tiers Config',
        path: 'data/plan-tiers.json',
        badge: 'JSON',
        kind: 'run' as const
      },
      {
        id: 'target-csv',
        title: 'Usage Sample Data',
        path: 'data/usage-sample.csv',
        badge: 'CSV',
        kind: 'run' as const
      },
      {
        id: 'target-mmd',
        title: 'Checkout Sequence',
        path: 'docs/checkout-flow.mmd',
        badge: 'Mermaid',
        kind: 'mermaid' as const
      }
    ],
    []
  )

  const renderMarkdownCodeBlock = useCallback(
    ({ code, language }: { readonly code: string; readonly language: string }): ReactNode => {
      if (language.toLowerCase() === 'mermaid' || language.toLowerCase() === 'mmd') {
        return <InlineMermaidCodeBlock code={code} />
      }
      return null
    },
    []
  )

  return (
    <div className="h-full w-full overflow-hidden">
      <input
        ref={fileUploadInputRef}
        type="file"
        multiple
        onChange={(e) => {
          void handleUploadLocalFiles(e)
        }}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      {sandboxRun ? (
        <iframe
          key={sandboxRun.token}
          title="Beacon TypeScript Sandbox Runner"
          sandbox="allow-scripts"
          srcDoc={sandboxRun.srcDoc}
          className="hidden"
        />
      ) : null}

      <SidebarWorkbench
        surface={settings.workbenchSurface}
        className={`h-full ${settings.silkBackdrop ? 'kumi-silk-workbench' : ''}`}
        rail={
          <WorkbenchRail
            items={railItems}
            activeId={railSection}
            onActiveIdChange={(next) => {
              if (next === 'explorer' || next === 'search' || next === 'run') {
                if (railSection === next) {
                  setSidebarOpen((prev) => !prev)
                } else {
                  setRailSection(next)
                  setSidebarOpen(true)
                  void navigate({
                    search: { section: next === 'explorer' ? undefined : next },
                    replace: true
                  })
                }
              }
            }}
            header={<TaskViewBackButton compact />}
            footer={<QuickThemeControls showAppearanceLink vertical />}
            ariaLabel="Code Studio activity bar"
          />
        }
        sidebar={
          <WorkbenchSidebar
            open={sidebarOpen}
            defaultWidth={252}
            minWidth={204}
            maxWidth={360}
            ariaLabel="Code Studio sidebar"
            header={
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                    {railSection === 'explorer'
                      ? 'beacon-web'
                      : railSection === 'search'
                        ? 'Search'
                        : 'Run & Preview'}
                  </div>
                </div>
                {railSection === 'explorer' ? (
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setQuickCreateMode('file')
                        setQuickCreateValue('')
                      }}
                      title="New File"
                      aria-label="New File"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface hover:text-kumi-fg"
                    >
                      <FilePlus2 size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickCreateMode('folder')
                        setQuickCreateValue('')
                      }}
                      title="New Folder"
                      aria-label="New Folder"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface hover:text-kumi-fg"
                    >
                      <FolderPlus size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => fileUploadInputRef.current?.click()}
                      title="Upload local file"
                      aria-label="Upload local file"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface hover:text-kumi-fg"
                    >
                      <Upload size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFolderIds((prev) => (prev.length > 0 ? [] : allFolderNodeIds))
                      }
                      title={hasExpandedFolders ? 'Collapse all folders' : 'Expand all folders'}
                      aria-label={
                        hasExpandedFolders ? 'Collapse all folders' : 'Expand all folders'
                      }
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface hover:text-kumi-fg"
                    >
                      {hasExpandedFolders ? (
                        <ChevronsDownUp size={13} />
                      ) : (
                        <ChevronsUpDown size={13} />
                      )}
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                    <GitBranch size={10} />
                    main
                  </span>
                )}
              </div>
            }
          >
            {railSection === 'search' ? (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center gap-1">
                  <div className="relative min-w-0 flex-1">
                    <Search
                      size={12}
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 start-2.5 -translate-y-1/2 text-kumi-fg-muted"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="Find in files…"
                      aria-label="Find in workspace files"
                      className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-6 text-xs text-kumi-fg outline-none transition-[border-color,box-shadow] placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
                    />
                    {searchQuery.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search query"
                        title="Clear search"
                        className="absolute top-1/2 end-1.5 inline-flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                      >
                        <X size={11} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    aria-pressed={searchCaseSensitive}
                    onClick={() => setSearchCaseSensitive((v) => !v)}
                    title="Match Case"
                    aria-label="Match Case"
                    className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md border font-mono text-[11px] font-semibold transition-colors ${
                      searchCaseSensitive
                        ? 'border-kumi-ring/60 bg-kumi-ring/14 text-kumi-ring'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    Aa
                  </button>
                  <button
                    type="button"
                    aria-pressed={searchRegex}
                    onClick={() => setSearchRegex((v) => !v)}
                    title="Use Regular Expression"
                    aria-label="Use Regular Expression"
                    className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md border font-mono text-[11px] font-semibold transition-colors ${
                      searchRegex
                        ? 'border-kumi-ring/60 bg-kumi-ring/14 text-kumi-ring'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    .*
                  </button>
                </div>

                {searchError ? (
                  <div className="rounded-kumi-md border border-kumi-danger/35 bg-kumi-danger/10 px-2 py-1.5 text-[11px] text-kumi-danger">
                    {searchError}
                  </div>
                ) : searchQuery.trim() === '' ? (
                  <p className="px-1 text-[11px] text-kumi-fg-muted">
                    Search across all Beacon code, scripts, docs, and data files.
                  </p>
                ) : searchBusy ? (
                  <div className="flex items-center gap-1.5 px-1 text-[11px] text-kumi-fg-muted">
                    <Loader2 size={12} className="animate-spin" />
                    <span>Searching workspace…</span>
                  </div>
                ) : searchHits.length === 0 ? (
                  <p className="px-1 text-[11px] text-kumi-fg-muted">
                    No matches for &ldquo;{searchQuery.trim()}&rdquo;.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    <div className="px-1 font-mono text-[10.5px] text-kumi-fg-muted">
                      {searchHits.length} {searchHits.length === 1 ? 'result' : 'results'} in{' '}
                      {groupedSearchHits.length} {groupedSearchHits.length === 1 ? 'file' : 'files'}
                    </div>
                    <div className="flex flex-col gap-2">
                      {groupedSearchHits.map((group) => (
                        <div key={group.fileId} className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between gap-1.5 px-1 text-[11px] font-semibold text-kumi-fg">
                            <span className="flex min-w-0 items-center gap-1.5">
                              {renderWorkspaceFileIcon(getFileExtension(group.path), false, 12)}
                              <span className="truncate">{group.path}</span>
                            </span>
                            <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.2 font-mono text-[10px] text-kumi-fg-muted">
                              {group.hits.length}
                            </span>
                          </div>
                          {group.hits.map((hit, idx) => (
                            <button
                              key={`${hit.fileId}:${hit.line}:${hit.col}:${idx}`}
                              type="button"
                              onClick={() => jumpToSearchHit(hit)}
                              className="flex flex-col items-start gap-0.5 rounded-kumi-md px-2 py-1 text-start transition-colors hover:bg-kumi-surface-hover"
                            >
                              <span className="font-mono text-[10px] text-kumi-ring">
                                {hit.path}:{hit.line}:{hit.col}
                              </span>
                              <span className="line-clamp-1 w-full font-mono text-[10.5px] text-kumi-fg-muted">
                                {renderHighlightedHitPreview(
                                  hit.preview,
                                  searchQuery,
                                  searchRegex,
                                  searchCaseSensitive
                                )}
                              </span>
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : railSection === 'run' ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <div className="px-1 text-[10.5px] font-semibold tracking-wide text-kumi-fg-muted uppercase">
                    Runnable Targets
                  </div>
                  {quickRunTargets.map((target) => {
                    const matched = files.find((f) => f.path === target.path)
                    return (
                      <button
                        key={target.id}
                        type="button"
                        disabled={!matched}
                        onClick={() => {
                          if (!matched) return
                          openFileInIde(matched.id, false, matched)
                          if (target.kind === 'preview') {
                            openOrToggleLivePreview('app', true)
                          } else if (target.kind === 'mermaid') {
                            openOrToggleLivePreview('active-mmd', true)
                          } else {
                            void runCodeFile(matched)
                          }
                        }}
                        className="flex items-center justify-between gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-2 text-start transition-colors hover:border-kumi-ring/45 hover:bg-kumi-surface-hover disabled:opacity-45"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-kumi-fg">
                            {target.title}
                          </div>
                          <div className="truncate font-mono text-[10.5px] text-kumi-fg-muted">
                            {target.path}
                          </div>
                        </div>
                        <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                          {target.kind === 'preview' || target.kind === 'mermaid' ? (
                            <Eye size={10} />
                          ) : (
                            <Play size={10} />
                          )}
                          {target.badge}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <div className="flex flex-col gap-1.5 border-t border-kumi-border pt-2.5">
                  <div className="flex items-center justify-between px-1 text-[10.5px] font-semibold tracking-wide text-kumi-fg-muted uppercase">
                    <span>Diagnostics</span>
                    <span className="font-mono">{workspaceDiagnosticsSummary.length}</span>
                  </div>
                  {workspaceDiagnosticsSummary.length === 0 ? (
                    <div className="flex items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-2 text-[11px] text-kumi-fg-muted">
                      <Check size={12} className="text-kumi-success" />
                      <span>No workspace diagnostics.</span>
                    </div>
                  ) : (
                    workspaceDiagnosticsSummary.map((entry, idx) => (
                      <button
                        key={`${entry.fileId}:${entry.diagnostic.line}:${idx}`}
                        type="button"
                        onClick={() => {
                          openFileInIde(entry.fileId, false)
                          setPendingJump({
                            fileId: entry.fileId,
                            line: entry.diagnostic.line,
                            col: entry.diagnostic.column ?? 1,
                            length: 1,
                            nonce: Date.now()
                          })
                        }}
                        className="flex flex-col items-start gap-0.5 rounded-kumi-md border border-kumi-danger/30 bg-kumi-danger/8 px-2.5 py-1.5 text-start transition-colors hover:bg-kumi-danger/14"
                      >
                        <span className="flex items-center gap-1 font-mono text-[10.5px] font-semibold text-kumi-danger">
                          <AlertCircle size={11} />
                          {entry.path}:{entry.diagnostic.line}
                        </span>
                        <span className="line-clamp-2 text-[11px] text-kumi-fg">
                          {entry.diagnostic.message}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="flex h-full flex-col gap-2">
                {pendingDelete ? (
                  <div
                    role="alertdialog"
                    aria-label="Confirm delete"
                    className="flex flex-col gap-1.5 rounded-kumi-md border border-kumi-danger/45 bg-kumi-danger/10 p-2"
                  >
                    <p className="m-0 text-[11px] leading-snug font-medium text-kumi-fg">
                      {pendingDelete.kind === 'folder'
                        ? `Delete folder "${pendingDelete.label}"${
                            pendingDelete.fileCount > 0
                              ? ` and ${pendingDelete.fileCount} ${pendingDelete.fileCount === 1 ? 'file' : 'files'}`
                              : ''
                          }?`
                        : `Delete "${pendingDelete.label}"?`}
                    </p>
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPendingDelete(null)}
                        className="inline-flex h-6 items-center rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[10.5px] font-medium text-kumi-fg hover:bg-kumi-surface-hover"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={confirmPendingDelete}
                        className="inline-flex h-6 items-center rounded-kumi-sm bg-kumi-danger px-2 text-[10.5px] font-semibold text-kumi-bg transition-opacity hover:opacity-90"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ) : null}

                {quickCreateMode ? (
                  <form
                    onSubmit={handleQuickCreateSubmit}
                    className="flex items-center gap-1 rounded-kumi-md border border-kumi-ring/55 bg-kumi-surface p-1"
                  >
                    {quickCreateMode === 'file' &&
                    activeFile?.folder &&
                    !quickCreateValue.includes('/') ? (
                      <span className="max-w-[72px] truncate rounded-[3px] bg-kumi-surface-subtle px-1 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                        {activeFile.folder}/
                      </span>
                    ) : null}
                    <input
                      type="text"
                      autoFocus
                      value={quickCreateValue}
                      onChange={(e) => setQuickCreateValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setQuickCreateMode(null)
                          setQuickCreateValue('')
                        }
                      }}
                      placeholder={
                        quickCreateMode === 'folder'
                          ? 'folder/name'
                          : activeFile?.folder
                            ? 'new-file.ts'
                            : 'src/new-file.ts'
                      }
                      aria-label={
                        quickCreateMode === 'folder' ? 'New folder path' : 'New file path'
                      }
                      className="h-6 min-w-0 flex-1 bg-transparent px-1 font-mono text-[11.5px] text-kumi-fg outline-none placeholder:text-kumi-fg-muted"
                    />
                    <button
                      type="submit"
                      aria-label="Confirm create"
                      className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm bg-kumi-accent text-kumi-accent-fg"
                    >
                      <Check size={12} />
                    </button>
                    <button
                      type="button"
                      aria-label="Cancel create"
                      onClick={() => {
                        setQuickCreateMode(null)
                        setQuickCreateValue('')
                      }}
                      className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                    >
                      <X size={12} />
                    </button>
                  </form>
                ) : null}

                <div className="min-h-0 flex-1">
                  <TreeView
                    nodes={explorerTreeNodes}
                    expandedIds={expandedFolderIds}
                    onExpandedIdsChange={setExpandedFolderIds}
                    searchable
                    allowDrag
                    activeId={activeFileId}
                    selectedIds={selectedTreeIds}
                    aria-label="Beacon workspace files"
                    labels={EXPLORER_TREE_LABELS}
                    onActivate={(node) => {
                      if (node.data?.kind === 'file' && node.data.fileId) {
                        openFileInIde(node.data.fileId, false)
                      }
                    }}
                    onRename={handleTreeRename}
                    onCreate={handleTreeCreate}
                    canDrop={(sourceId, targetId, position) => {
                      if (sourceId === targetId) return false
                      if (position === 'inside' && !targetId.startsWith('dir:')) return false
                      return true
                    }}
                    onMoveNode={handleTreeMoveNode}
                    renderActions={(node) =>
                      node.data?.kind === 'file' && node.data.fileId ? (
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={(event) => {
                            event.stopPropagation()
                            if (node.data?.fileId) openFileInIde(node.data.fileId, true)
                          }}
                          title={`Open ${node.label} to the side`}
                          aria-label={`Split open ${node.label}`}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface hover:text-kumi-fg"
                        >
                          <Columns2 size={11.5} />
                        </button>
                      ) : null
                    }
                    getContextMenuItems={(
                      node,
                      { startRename, startCreate }
                    ): readonly TreeContextMenuItem[] => {
                      if (node.data?.kind === 'folder') {
                        const folderPath = node.data.folderPath
                        return [
                          {
                            id: 'new-file-here',
                            label: 'New File…',
                            icon: <FilePlus2 size={12.5} />,
                            onSelect: () => {
                              treeCreateModeRef.current = 'file'
                              startCreate({ parentId: node.id, placeholder: 'filename.ts…' })
                            }
                          },
                          {
                            id: 'new-folder-here',
                            label: 'New Folder…',
                            icon: <FolderPlus size={12.5} />,
                            onSelect: () => {
                              treeCreateModeRef.current = 'folder'
                              startCreate({ parentId: node.id, placeholder: 'folder-name…' })
                            }
                          },
                          { type: 'separator', id: 'sep-folder-edit' },
                          {
                            id: 'rename-folder',
                            label: 'Rename Folder',
                            icon: <Pencil size={12.5} />,
                            shortcut: 'F2',
                            onSelect: startRename
                          },
                          {
                            id: 'delete-folder',
                            label: 'Delete Folder',
                            icon: <Trash2 size={12.5} />,
                            danger: true,
                            onSelect: () => requestDeleteFolder(folderPath)
                          }
                        ]
                      }

                      const fileId = node.data?.fileId
                      const file = fileId ? filesById.get(fileId) : undefined
                      if (!fileId || !file) return []
                      const ext = getFileExtension(file.name)
                      return [
                        {
                          id: 'open-file',
                          label: 'Open',
                          icon: <FileText size={12.5} />,
                          onSelect: () => openFileInIde(fileId, false)
                        },
                        {
                          id: 'split-file',
                          label: 'Open to the side',
                          icon: <Columns2 size={12.5} />,
                          onSelect: () => openFileInIde(fileId, true)
                        },
                        ...(RUNNABLE_EXTENSIONS.has(ext)
                          ? [
                              {
                                id: 'run-file',
                                label: 'Run File',
                                icon: <Play size={12.5} />,
                                onSelect: () => {
                                  void runCodeFile(file)
                                }
                              }
                            ]
                          : []),
                        {
                          id: 'popout-file',
                          label: 'Open in floating window',
                          icon: <PictureInPicture2 size={12.5} />,
                          onSelect: () => {
                            const resource: ViewerResource = file.binaryResource ?? {
                              id: file.id,
                              name: file.name,
                              extension: ext || undefined,
                              source: { kind: 'text', text: drafts[file.id] ?? file.content }
                            }
                            onPopoutResource(resource)
                          }
                        },
                        { type: 'separator', id: 'sep-file-edit' },
                        {
                          id: 'new-sibling-file',
                          label: 'New File in Folder…',
                          icon: <FilePlus2 size={12.5} />,
                          onSelect: () => {
                            treeCreateModeRef.current = 'file'
                            startCreate({
                              parentId: file.folder ? `dir:${file.folder}` : null,
                              placeholder: 'filename.ts…'
                            })
                          }
                        },
                        ...(!file.binaryResource
                          ? [
                              {
                                id: 'duplicate-file',
                                label: 'Duplicate',
                                icon: <Copy size={12.5} />,
                                onSelect: () => handleDuplicateFile(fileId)
                              }
                            ]
                          : []),
                        {
                          id: 'rename-file',
                          label: 'Rename',
                          icon: <Pencil size={12.5} />,
                          shortcut: 'F2',
                          onSelect: startRename
                        },
                        {
                          id: 'delete-file',
                          label: 'Delete',
                          icon: <Trash2 size={12.5} />,
                          danger: true,
                          onSelect: () => requestDeleteFile(fileId)
                        }
                      ]
                    }}
                  />
                </div>
              </div>
            )}
          </WorkbenchSidebar>
        }
      >
        <WorkbenchCanvas className="flex flex-col overflow-hidden">
          {/* Code Studio Toolbar */}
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
              <span className="inline-flex items-center gap-1.5 truncate text-xs font-semibold text-kumi-fg">
                <FileCode2 size={13.5} className="text-kumi-ring" aria-hidden="true" />
                <span>beacon-web</span>
              </span>
              {activeFile ? (
                <span className="hidden truncate font-mono text-[11px] text-kumi-fg-muted md:inline">
                  / {activeFile.path}
                </span>
              ) : null}
              {dirtyIds.size > 0 ? (
                <span className="hidden items-center gap-1 rounded-full border border-kumi-ring/35 bg-kumi-ring/10 px-2 py-0.5 font-mono text-[10px] font-medium text-kumi-ring sm:inline-flex">
                  {dirtyIds.size} unsaved
                </span>
              ) : null}
              {syncState !== 'local' ? (
                <span
                  className={`hidden items-center gap-1 font-mono text-[10px] lg:inline-flex ${
                    syncState === 'error' ? 'text-kumi-danger' : 'text-kumi-fg-muted'
                  }`}
                >
                  <Cloud
                    size={11}
                    className={syncState === 'synced' ? 'text-kumi-success' : undefined}
                  />
                  {syncState === 'saving'
                    ? 'Saving…'
                    : syncState === 'synced'
                      ? 'Synced'
                      : 'Sync error'}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Run Active File */}
              <button
                type="button"
                disabled={isRunning}
                onClick={() => {
                  void runCodeFile(activeFile)
                }}
                className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-2.5 text-[11.5px] font-semibold text-kumi-accent-fg transition-opacity hover:opacity-90 disabled:opacity-55"
              >
                {isRunning ? (
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Play size={11.5} aria-hidden="true" />
                )}
                <span>Run</span>
              </button>

              {/* One-click Live Preview Toggle */}
              <button
                type="button"
                aria-pressed={isPreviewOpen}
                onClick={() => openOrToggleLivePreview()}
                className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2.5 text-[11.5px] font-medium transition-colors ${
                  isPreviewOpen
                    ? 'border-kumi-ring/50 bg-kumi-ring/12 text-kumi-fg'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <Globe size={12} aria-hidden="true" />
                <span className="hidden sm:inline">Live Preview</span>
              </button>

              {/* Auto-save switch (custom accessible button, zero native checkbox) */}
              <button
                type="button"
                role="switch"
                aria-checked={autoSave}
                onClick={() => setAutoSave((v) => !v)}
                title="Toggle auto-save"
                className={`hidden h-7 items-center gap-1.5 rounded-kumi-md border px-2 text-[11px] font-medium transition-colors xl:inline-flex ${
                  autoSave
                    ? 'border-kumi-success/45 bg-kumi-success/10 text-kumi-success'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    autoSave ? 'bg-kumi-success' : 'bg-kumi-fg-muted/50'
                  }`}
                />
                <span>Auto-save</span>
              </button>

              {/* Deterministic 2-Pane Split | Single-Pane Grouped Mode */}
              <div
                role="group"
                aria-label="Editor layout mode"
                className="hidden items-center rounded-kumi-md border border-kumi-border bg-kumi-surface p-0.5 lg:inline-flex"
              >
                <button
                  type="button"
                  aria-pressed={isSplitLayout}
                  onClick={handleSelectSplitLayout}
                  className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors ${
                    isSplitLayout
                      ? 'bg-kumi-ring/14 text-kumi-fg shadow-2xs'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  <Columns2 size={12} />
                  <span>Split</span>
                </button>
                <button
                  type="button"
                  aria-pressed={isGroupedLayout}
                  disabled={leafCount === 0}
                  onClick={handleSelectGroupedLayout}
                  className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                    isGroupedLayout
                      ? 'bg-kumi-ring/14 text-kumi-fg shadow-2xs'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  <Layers size={12} />
                  <span>Grouped</span>
                </button>
              </div>

              <span className="hidden h-4 w-px bg-kumi-border lg:inline-block" aria-hidden="true" />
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
              <span className="hidden h-4 w-px bg-kumi-border md:inline-block" aria-hidden="true" />
              <button
                type="button"
                onClick={() => controller.equalize()}
                title="Equalize pane widths"
                aria-label="Equalize pane widths"
                className="hidden h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg md:inline-flex"
              >
                <SlidersHorizontal size={13} />
              </button>
              <button
                type="button"
                onClick={handleResetLayout}
                title="Reset default split"
                aria-label="Reset default split"
                className="hidden h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg md:inline-flex"
              >
                <RotateCcw size={13} />
              </button>
              <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
              <button
                type="button"
                aria-pressed={consoleOpen}
                onClick={() => setConsoleOpen((open) => !open)}
                title={consoleOpen ? 'Hide Output Console' : 'Show Output Console'}
                aria-label="Output Console"
                className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md transition-colors ${
                  consoleOpen
                    ? 'bg-kumi-surface-hover text-kumi-fg'
                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <Terminal size={13} />
              </button>
              <AccountStatusButton compact />
            </div>
          </div>

          {/* Multi-Pane IDE Canvas */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="min-h-0 flex-1 overflow-hidden">
              {snapshot.root === null ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                  <FileCode2 size={28} className="text-kumi-fg-muted/60" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-kumi-fg">No open editors</p>
                    <p className="text-xs text-kumi-fg-muted">
                      Select a file from the Explorer or launch a workspace entry point.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const pricing = files.find((f) => f.path === 'src/pricing.ts') ?? files[0]
                        if (pricing) openFileInIde(pricing.id, false, pricing)
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover"
                    >
                      <FileCode2 size={13} />
                      <span>Open pricing.ts</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openOrToggleLivePreview('app', true)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 text-xs font-semibold text-kumi-accent-fg hover:opacity-90"
                    >
                      <Globe size={13} />
                      <span>Open Live Preview</span>
                    </button>
                  </div>
                </div>
              ) : (
                <PanelGroup
                  controller={controller}
                  variant="hairline"
                  moreActionsButton="auto"
                  className="h-full w-full"
                  renderStatusIndicator={({ item }) => {
                    // Why: PanelItem.params is typed unknown in renderStatusIndicator callback.
                    const params = item.params as Partial<IdePaneParams> | undefined
                    if (params?.kind === 'file' && params.fileId && dirtyIds.has(params.fileId)) {
                      return (
                        <span
                          title="Unsaved changes"
                          aria-label="Unsaved changes"
                          className="inline-block h-1.5 w-1.5 rounded-full bg-kumi-ring"
                        />
                      )
                    }
                    return null
                  }}
                  renderHeaderActions={({ item }) => {
                    if (!item) return null
                    // Why: PanelHeaderActionsContext.item.params is typed unknown.
                    const params = item.params as Partial<IdePaneParams> | undefined
                    if (params?.kind !== 'file' || !params.fileId) return null
                    const file = filesById.get(params.fileId)
                    if (!file) return null
                    const ext = getFileExtension(file.name)
                    return (
                      <div className="inline-flex items-center gap-0.5">
                        {dirtyIds.has(file.id) ? (
                          <button
                            type="button"
                            onClick={() => {
                              void handleSaveFile(file.id)
                            }}
                            title="Save file (Cmd/Ctrl+S)"
                            aria-label={`Save ${file.name}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-ring transition-colors hover:bg-kumi-surface-hover"
                          >
                            <Save size={12.5} />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => {
                            const resource: ViewerResource = file.binaryResource ?? {
                              id: file.id,
                              name: file.name,
                              extension: ext || undefined,
                              source: { kind: 'text', text: drafts[file.id] ?? file.content }
                            }
                            onPopoutResource(resource)
                          }}
                          title="Open in floating window"
                          aria-label="Open in floating window"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                        >
                          <PictureInPicture2 size={13} />
                        </button>
                      </div>
                    )
                  }}
                  renderContent={({ item }) => {
                    // Why: PanelItem.params is untyped in renderContent callback.
                    const params = item.params as Partial<IdePaneParams> | undefined

                    if (params?.kind === 'extracted' && params.extractedId) {
                      const extractedResource = extractedResourcesRef.current.get(
                        params.extractedId
                      )
                      if (!extractedResource) return null
                      return (
                        <FileViewer
                          resource={extractedResource}
                          registry={viewerRegistry}
                          toolbar="embedded"
                          defaultRailDocked={settings.viewerDefaultRailDocked}
                          onDownload={downloadWorkspaceResource}
                          onOpenResource={openExtractedResource}
                          className="h-full w-full rounded-none border-0"
                        />
                      )
                    }

                    if (params?.kind === 'preview') {
                      const previewOptions: ReadonlyArray<{
                        readonly id: PreviewTargetMode
                        readonly label: string
                        readonly disabled?: boolean
                      }> = [
                        { id: 'app', label: 'App (index.html)' },
                        {
                          id: 'active-mmd',
                          label: 'Mermaid',
                          disabled: !activeMmdFile
                        },
                        {
                          id: 'active-csv',
                          label: 'CSV Table',
                          disabled: !activeCsvFile
                        },
                        ...(activeHtmlFile && activeHtmlFile.path !== 'index.html'
                          ? [{ id: 'active-html' as const, label: activeHtmlFile.name }]
                          : [])
                      ]

                      const activeMode =
                        previewTarget === 'active-html' && !activeHtmlFile
                          ? 'app'
                          : previewTarget === 'active-mmd' && !activeMmdFile
                            ? 'app'
                            : previewTarget === 'active-csv' && !activeCsvFile
                              ? 'app'
                              : previewTarget

                      return (
                        <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface">
                          <div className="flex h-8.5 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface-subtle/60 px-2.5">
                            <div className="inline-flex min-w-0 items-center gap-1 overflow-x-auto">
                              {previewOptions.map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={opt.disabled}
                                  onClick={() => setPreviewTarget(opt.id)}
                                  className={`inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-kumi-sm px-2 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                                    activeMode === opt.id
                                      ? 'bg-kumi-ring/14 text-kumi-fg'
                                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={triggerExplicitPreviewReload}
                              className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[10.5px] font-medium text-kumi-fg-muted transition-colors hover:text-kumi-fg"
                            >
                              <RefreshCw size={10.5} />
                              <span>Reload</span>
                            </button>
                          </div>

                          <div className="min-h-0 flex-1 overflow-hidden">
                            {activeMode === 'active-mmd' && mmdPreviewResource ? (
                              <FileViewer
                                key={mmdPreviewResource.id}
                                resource={mmdPreviewResource}
                                registry={viewerRegistry}
                                toolbar="embedded"
                                onDownload={downloadWorkspaceResource}
                                className="h-full w-full rounded-none border-0"
                              />
                            ) : activeMode === 'active-csv' && csvPreviewResource ? (
                              <FileViewer
                                key={csvPreviewResource.id}
                                resource={csvPreviewResource}
                                registry={viewerRegistry}
                                toolbar="embedded"
                                onDownload={downloadWorkspaceResource}
                                className="h-full w-full rounded-none border-0"
                              />
                            ) : (
                              <iframe
                                ref={previewIframeRef}
                                key={`live-preview-${previewNonce}`}
                                title="Beacon Live Preview"
                                sandbox="allow-scripts"
                                srcDoc={previewSrcDoc}
                                className="h-full w-full border-0 bg-kumi-surface"
                              />
                            )}
                          </div>
                        </div>
                      )
                    }

                    const file = params?.fileId ? filesById.get(params.fileId) : undefined
                    if (!file) {
                      return (
                        <div className="flex h-full items-center justify-center text-xs text-kumi-fg-muted">
                          File not found in workspace.
                        </div>
                      )
                    }

                    if (file.binaryResource) {
                      return (
                        <FileViewer
                          resource={file.binaryResource}
                          registry={viewerRegistry}
                          toolbar="embedded"
                          defaultRailDocked={settings.viewerDefaultRailDocked}
                          onDownload={downloadWorkspaceResource}
                          onOpenResource={openExtractedResource}
                          className="h-full w-full rounded-none border-0"
                        />
                      )
                    }

                    const liveText = drafts[file.id] ?? file.content
                    const ext = getFileExtension(file.name)

                    if (ext === 'md' || ext === 'markdown') {
                      return (
                        <MarkdownEditor
                          key={item.id}
                          value={liveText}
                          onValueChange={(next) => handleDraftChange(file.id, next)}
                          density="compact"
                          defaultMode="write"
                          showOutlineToggle={false}
                          highlightCode={highlightCodeToHtml}
                          renderCodeBlock={renderMarkdownCodeBlock}
                          onSave={(next) => {
                            void handleSaveFile(file.id, next)
                          }}
                          className="h-full w-full rounded-none border-0"
                        />
                      )
                    }

                    const liveJsonDiags = ext === 'json' ? validateJsonDiagnostics(liveText) : []
                    const combinedDiags =
                      liveJsonDiags.length > 0
                        ? liveJsonDiags
                        : (runDiagnosticsByFile[file.id] ?? [])

                    return (
                      <CodeEditor
                        key={item.id}
                        editorRef={(handle) => {
                          if (handle) {
                            editorHandlesByItemRef.current.set(item.id, handle)
                          } else {
                            editorHandlesByItemRef.current.delete(item.id)
                          }
                        }}
                        value={liveText}
                        onValueChange={(next) => handleDraftChange(file.id, next)}
                        language={resolveEditorLanguage(file.language, file.name)}
                        defaultWordWrap
                        diagnostics={combinedDiags}
                        textareaId={`beacon-code-ta-${item.id}`}
                        onSave={(next) => {
                          void handleSaveFile(file.id, next)
                        }}
                        onFormat={(current) => {
                          try {
                            return formatWorkspaceCode(current, file.language, file.name)
                          } catch (err) {
                            // Why: Surface JSON formatting parse error in diagnostics rather than throwing uncaught.
                            setRunDiagnosticsByFile((prev) => ({
                              ...prev,
                              [file.id]: validateJsonDiagnostics(current)
                            }))
                            appendConsoleLogs([
                              {
                                timestamp: Date.now(),
                                level: 'error',
                                source: 'format',
                                message: `Cannot format ${file.path}: ${err instanceof Error ? err.message : String(err)}`
                              }
                            ])
                            return undefined
                          }
                        }}
                        toolbarEnd={
                          ext === 'html' || ext === 'mmd' || ext === 'mermaid' || ext === 'csv' ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (ext === 'mmd' || ext === 'mermaid') {
                                  openOrToggleLivePreview('active-mmd', true)
                                } else if (ext === 'csv') {
                                  openOrToggleLivePreview('active-csv', true)
                                } else {
                                  openOrToggleLivePreview(
                                    file.path === 'index.html' ? 'app' : 'active-html',
                                    true
                                  )
                                }
                              }}
                              className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover"
                            >
                              <Eye size={11} />
                              <span>Preview</span>
                            </button>
                          ) : undefined
                        }
                        className="h-full w-full rounded-none border-0"
                      />
                    )
                  }}
                />
              )}
            </div>

            <IdeConsoleDrawer
              open={consoleOpen}
              entries={consoleEntries}
              isRunning={isRunning}
              activeTargetLabel={lastRunTargetLabel ?? activeFile?.path ?? 'beacon-web'}
              lastRunStatus={lastRunStatus}
              lastDurationMs={lastDurationMs}
              onRunActive={() => {
                void runCodeFile(activeFile)
              }}
              onStop={stopActiveRun}
              onClear={() => setConsoleEntries([])}
              onEntryClick={(entry) => {
                // Why: Console entries produced by runCodeFile attach { fileId, line } metadata for jump-to-source.
                const meta = entry.data as
                  | { readonly fileId?: string; readonly line?: number }
                  | undefined
                if (meta?.fileId) {
                  openFileInIde(meta.fileId, false)
                  setPendingJump({
                    fileId: meta.fileId,
                    line: meta.line ?? 1,
                    col: 1,
                    length: 1,
                    nonce: Date.now()
                  })
                }
              }}
              onClose={() => setConsoleOpen(false)}
            />
          </div>
        </WorkbenchCanvas>
      </SidebarWorkbench>
    </div>
  )
}
