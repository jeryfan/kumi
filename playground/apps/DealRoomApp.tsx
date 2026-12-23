// Route #/dealroom: Deal Room — side-by-side pitch deck, spreadsheet, PDF spec, DOCX memo, and ZIP archive review workspace (playground-only).
import { createPanelController, PanelGroup, type PanelNode } from '@jeryfan/kumi/panel-group'
import { FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import {
  Columns2,
  Download,
  FolderOpen,
  PanelLeft,
  PictureInPicture2,
  Square,
  Upload
} from 'lucide-react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type DragEvent,
  type ReactNode
} from 'react'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { useStudioSettings } from '../studioSettings.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import { usePlaygroundWorkspace } from '../workspaceContext.js'
import {
  downloadWorkspaceResource,
  renderWorkspaceFileIcon,
  type WorkspaceFile
} from '../workspaceFiles.js'

interface DealPaneParams {
  readonly fileId: string
  readonly extractedResource?: ViewerResource
}

interface DealPanelMap {
  artifact: DealPaneParams
}

interface DealCategory {
  readonly id: string
  readonly label: string
  readonly items: ReadonlyArray<{ readonly fileId: string; readonly subtitle: string }>
}

const DEAL_CATEGORIES: readonly DealCategory[] = [
  {
    id: 'executive',
    label: 'Pitch & Executive',
    items: [
      { fileId: 'file-kumi-deck', subtitle: '4-slide deck · Speaker notes' },
      { fileId: 'file-design-memo', subtitle: 'Executive review memo (DOCX)' }
    ]
  },
  {
    id: 'financials',
    label: 'Budgets & Data',
    items: [
      { fileId: 'file-bundle-budgets', subtitle: 'Multi-sheet workbook (XLSX)' },
      { fileId: 'file-metrics-csv', subtitle: 'Module footprint breakdown' }
    ]
  },
  {
    id: 'technical',
    label: 'Technical & Archive',
    items: [
      { fileId: 'file-kumi-spec', subtitle: 'Architecture spec (PDF)' },
      { fileId: 'file-release-bundle', subtitle: 'Expandable archive (ZIP)' },
      { fileId: 'file-layout-diagram', subtitle: 'System topology (SVG)' }
    ]
  }
] as const

function createCompareRoot(): PanelNode {
  return {
    type: 'branch',
    id: 'deal-root',
    orientation: 'horizontal',
    sizes: [52, 48],
    children: [
      {
        type: 'leaf',
        id: 'deal-leaf-primary',
        items: [
          {
            id: 'deal-item:file-kumi-deck',
            type: 'artifact',
            title: 'kumi-deck.pptx',
            icon: renderWorkspaceFileIcon('pptx', false, 13),
            closable: true,
            params: { fileId: 'file-kumi-deck' } satisfies DealPaneParams
          }
        ],
        activeItemId: 'deal-item:file-kumi-deck'
      },
      {
        type: 'leaf',
        id: 'deal-leaf-secondary',
        items: [
          {
            id: 'deal-item:file-bundle-budgets',
            type: 'artifact',
            title: 'bundle-budgets.xlsx',
            icon: renderWorkspaceFileIcon('xlsx', false, 13),
            closable: true,
            params: { fileId: 'file-bundle-budgets' } satisfies DealPaneParams
          }
        ],
        activeItemId: 'deal-item:file-bundle-budgets'
      }
    ]
  }
}

function createSingleRoot(file: WorkspaceFile): PanelNode {
  return {
    type: 'leaf',
    id: 'deal-leaf-primary',
    items: [
      {
        id: `deal-item:${file.id}`,
        type: 'artifact',
        title: file.name,
        icon: renderWorkspaceFileIcon(file.extension, false, 13),
        closable: true,
        params: { fileId: file.id } satisfies DealPaneParams
      }
    ],
    activeItemId: `deal-item:${file.id}`
  }
}

function countLeafPanels(node: PanelNode | null): number {
  if (!node) return 0
  if (node.type === 'leaf') return 1
  return node.children.reduce((acc, child) => acc + countLeafPanels(child), 0)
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

function collectOpenFileIds(node: PanelNode | null, out: Set<string>): void {
  if (!node) return
  if (node.type === 'leaf') {
    for (const item of node.items) {
      const params = item.params as Partial<DealPaneParams> | undefined // Why: reading open fileIds from PanelNode leaf items.
      if (params?.fileId) out.add(params.fileId)
    }
    return
  }
  for (const child of node.children) {
    collectOpenFileIds(child, out)
  }
}

export function DealRoomApp(): ReactNode {
  const { settings } = useStudioSettings()
  const { files, filesById, popoutTabCount, onImportFiles, onPopoutFile, onOpenPopoutWindow } =
    usePlaygroundWorkspace()
  const search = useSearch({ from: '/dealroom' })
  const navigate = useNavigate({ from: '/dealroom' })
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [isDragOver, setIsDragOver] = useState(false)
  const initialFileId = search.file && filesById.has(search.file) ? search.file : 'file-kumi-deck'
  const [selectedPrimaryId, setSelectedPrimaryId] = useState(initialFileId)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const counterRef = useRef(1)
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const [controller, setController] = useState(() => {
    const initialFile = filesById.get(initialFileId)
    const initialRoot =
      search.mode === 'single' && initialFile ? createSingleRoot(initialFile) : createCompareRoot()
    return createPanelController<DealPanelMap>({
      initialRoot,
      initialActivePanelId: 'deal-leaf-primary'
    })
  })

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )

  const paneCount = useMemo(() => countLeafPanels(snapshot.root), [snapshot.root])
  const openFileIds = useMemo(() => {
    const set = new Set<string>()
    collectOpenFileIds(snapshot.root, set)
    return set
  }, [snapshot.root])

  const importedFiles = useMemo(() => files.filter((f) => f.folder === 'imported'), [files])

  const openArtifact = useCallback(
    (file: WorkspaceFile, compareSide: boolean) => {
      setSelectedPrimaryId(file.id)
      const snap = controller.getSnapshot()
      const targetLeafId = snap.activePanelId ?? findFirstLeafId(snap.root)
      if (!targetLeafId) return

      counterRef.current += 1
      const itemSpec = {
        id: `deal-item:${file.id}:${counterRef.current}`,
        type: 'artifact' as const,
        title: file.name,
        icon: renderWorkspaceFileIcon(file.extension, false, 13),
        closable: true,
        params: { fileId: file.id } satisfies DealPaneParams
      }

      if (compareSide) {
        controller.split(targetLeafId, 'right', itemSpec)
        return
      }

      if (countLeafPanels(snap.root) === 1) {
        setController(
          createPanelController<DealPanelMap>({
            initialRoot: createSingleRoot(file),
            initialActivePanelId: 'deal-leaf-primary'
          })
        )
        void navigate({
          search: { mode: 'single', file: file.id },
          replace: true
        })
      } else {
        // Open in active pane and close previous items in that leaf so the comparison partner stays intact
        controller.focusPanel(targetLeafId)
        controller.open(itemSpec)
        const updated = controller.getSnapshot()
        const leaf =
          updated.root?.type === 'leaf' && updated.root.id === targetLeafId
            ? updated.root
            : updated.root?.type === 'branch'
              ? updated.root.children.find((c) => c.type === 'leaf' && c.id === targetLeafId)
              : undefined
        if (leaf && leaf.type === 'leaf' && leaf.items.length > 1) {
          for (const oldItem of leaf.items) {
            if (oldItem.id !== itemSpec.id) {
              controller.closeItem(oldItem.id)
            }
          }
        }
      }
    },
    [controller, navigate]
  )

  const openExtractedResource = useCallback(
    (resource: ViewerResource) => {
      const snap = controller.getSnapshot()
      const targetLeafId = snap.activePanelId ?? findFirstLeafId(snap.root)
      if (!targetLeafId) return
      counterRef.current += 1
      controller.split(targetLeafId, 'right', {
        id: `deal-extracted:${counterRef.current}`,
        type: 'artifact',
        title: resource.name,
        icon: renderWorkspaceFileIcon(resource.extension, false, 13),
        closable: true,
        params: {
          fileId: resource.id ?? resource.name,
          extractedResource: resource
        } satisfies DealPaneParams
      })
    },
    [controller]
  )

  const handleSetSingleMode = useCallback(() => {
    const file = filesById.get(selectedPrimaryId) ?? filesById.get('file-kumi-deck')
    if (file) {
      setController(
        createPanelController<DealPanelMap>({
          initialRoot: createSingleRoot(file),
          initialActivePanelId: 'deal-leaf-primary'
        })
      )
      void navigate({
        search: { mode: 'single', file: file.id },
        replace: true
      })
    }
  }, [filesById, navigate, selectedPrimaryId])

  const handleSetCompareMode = useCallback(() => {
    setController(
      createPanelController<DealPanelMap>({
        initialRoot: createCompareRoot(),
        initialActivePanelId: 'deal-leaf-primary'
      })
    )
    void navigate({
      search: { mode: undefined, file: undefined },
      replace: true
    })
  }, [navigate])

  const handleUploadChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const list = event.target.files
      if (!list || list.length === 0) return
      const added = await onImportFiles(Array.from(list))
      event.target.value = ''
      const first = added[0]
      if (first) {
        openArtifact(first, false)
      }
    },
    [onImportFiles, openArtifact]
  )

  const handleDrop = useCallback(
    async (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault()
      setIsDragOver(false)
      if (!event.dataTransfer.files || event.dataTransfer.files.length === 0) return
      const added = await onImportFiles(Array.from(event.dataTransfer.files))
      const first = added[0]
      if (first) {
        openArtifact(first, paneCount < 2)
      }
    },
    [onImportFiles, openArtifact, paneCount]
  )

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg"
      onDragOver={(event) => {
        event.preventDefault()
        setIsDragOver(true)
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) {
          setIsDragOver(false)
        }
      }}
      onDrop={(event) => {
        void handleDrop(event)
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          void handleUploadChange(event)
        }}
      />

      {/* Deal Room Editorial Header */}
      <header className="flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <TaskViewBackButton compact />
          <button
            type="button"
            onClick={() => setSidebarOpen((prev) => !prev)}
            aria-label={sidebarOpen ? 'Hide document vault' : 'Show document vault'}
            title={sidebarOpen ? 'Hide document vault' : 'Show document vault'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
          >
            <PanelLeft size={14} />
          </button>
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <FolderOpen size={15} className="flex-shrink-0 text-kumi-warning" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-xs font-semibold text-kumi-fg">Deal Room</span>
              <span className="hidden rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg-muted md:inline">
                Series A Technical Review
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Single / Compare Toggle */}
          <div className="inline-flex items-center rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-0.5">
            <button
              type="button"
              onClick={handleSetSingleMode}
              className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors ${
                paneCount === 1
                  ? 'bg-kumi-surface text-kumi-fg shadow-2xs'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <Square size={11} />
              <span>Single</span>
            </button>
            <button
              type="button"
              onClick={handleSetCompareMode}
              className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors ${
                paneCount >= 2
                  ? 'bg-kumi-surface text-kumi-fg shadow-2xs'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <Columns2 size={11} />
              <span>Compare</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/45 hover:bg-kumi-surface-hover"
          >
            <Upload size={12} />
            <span className="hidden sm:inline">Upload</span>
          </button>

          <button
            type="button"
            onClick={onOpenPopoutWindow}
            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/45 hover:bg-kumi-surface-hover"
          >
            <PictureInPicture2 size={12} className="text-kumi-ring" />
            <span className="hidden sm:inline">Sub-Window</span>
            {popoutTabCount > 0 ? (
              <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-kumi-ring/15 px-1 text-[10px] font-semibold text-kumi-ring">
                {popoutTabCount}
              </span>
            ) : null}
          </button>

          <QuickThemeControls />
        </div>
      </header>

      {/* Main Split Stage */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Document Vault Sidebar */}
        {sidebarOpen ? (
          <aside className="flex w-64 flex-shrink-0 flex-col border-e border-kumi-border bg-kumi-surface-subtle/55">
            <div className="flex-1 overflow-y-auto p-3">
              {/* Drop Zone Banner */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`mb-4 flex w-full flex-col items-center gap-1 rounded-kumi-lg border border-dashed px-3 py-3 text-center transition-colors ${
                  isDragOver
                    ? 'border-kumi-ring bg-kumi-ring/10 text-kumi-fg'
                    : 'border-kumi-border-strong/75 bg-kumi-surface/80 text-kumi-fg-muted hover:border-kumi-ring/55 hover:text-kumi-fg'
                }`}
              >
                <Upload size={14} className="text-kumi-ring" />
                <span className="text-[11.5px] font-medium text-kumi-fg">Drop local documents</span>
                <span className="text-[10.5px] text-kumi-fg-muted">
                  PPTX · PDF · XLSX · DOCX · ZIP
                </span>
              </button>

              <div className="space-y-4">
                {DEAL_CATEGORIES.map((category) => (
                  <div key={category.id}>
                    <div className="mb-1.5 px-1 text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                      {category.label}
                    </div>
                    <div className="flex flex-col gap-1">
                      {category.items.map(({ fileId, subtitle }) => {
                        const file = filesById.get(fileId)
                        if (!file) return null
                        const isOpen = openFileIds.has(file.id)
                        return (
                          <div
                            key={file.id}
                            className={`group flex items-center justify-between gap-1 rounded-kumi-md border px-2.5 py-2 transition-colors ${
                              isOpen
                                ? 'border-kumi-ring/40 bg-kumi-surface shadow-2xs'
                                : 'border-transparent hover:border-kumi-border hover:bg-kumi-surface/80'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => openArtifact(file, false)}
                              className="flex min-w-0 flex-1 items-start gap-2 text-start"
                            >
                              <span className="mt-0.5 flex-shrink-0">
                                {renderWorkspaceFileIcon(file.extension, false, 14)}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-xs font-medium text-kumi-fg">
                                  {file.name}
                                </span>
                                <span className="block truncate text-[10.5px] text-kumi-fg-muted">
                                  {subtitle}
                                </span>
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openArtifact(file, true)}
                              title={`Compare ${file.name} side by side`}
                              aria-label={`Compare ${file.name} side by side`}
                              className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted opacity-0 transition-opacity hover:bg-kumi-surface-hover hover:text-kumi-fg group-hover:opacity-100 focus-visible:opacity-100"
                            >
                              <Columns2 size={12} />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}

                {importedFiles.length > 0 ? (
                  <div>
                    <div className="mb-1.5 px-1 text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                      Imported Local Files ({importedFiles.length})
                    </div>
                    <div className="flex flex-col gap-1">
                      {importedFiles.map((file) => {
                        const isOpen = openFileIds.has(file.id)
                        return (
                          <div
                            key={file.id}
                            className={`group flex items-center justify-between gap-1 rounded-kumi-md border px-2.5 py-2 transition-colors ${
                              isOpen
                                ? 'border-kumi-ring/40 bg-kumi-surface shadow-2xs'
                                : 'border-transparent hover:border-kumi-border hover:bg-kumi-surface/80'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => openArtifact(file, false)}
                              className="flex min-w-0 flex-1 items-center gap-2 text-start"
                            >
                              {renderWorkspaceFileIcon(file.extension, false, 14)}
                              <span className="truncate text-xs font-medium text-kumi-fg">
                                {file.name}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openArtifact(file, true)}
                              title={`Compare ${file.name} side by side`}
                              aria-label={`Compare ${file.name} side by side`}
                              className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted opacity-0 transition-opacity hover:bg-kumi-surface-hover hover:text-kumi-fg group-hover:opacity-100 focus-visible:opacity-100"
                            >
                              <Columns2 size={12} />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </aside>
        ) : null}

        {/* Side-by-Side Document Review Canvas */}
        <div className="min-w-0 flex-1 overflow-hidden bg-kumi-surface-subtle/35 p-2">
          <PanelGroup
            controller={controller}
            variant="cards"
            moreActionsButton="auto"
            className="h-full w-full"
            renderHeaderActions={({ item }) => {
              if (!item) return null
              const params = item.params as Partial<DealPaneParams> | undefined // Why: PanelHeaderActionsContext.item.params is typed unknown.
              const file = params?.fileId ? filesById.get(params.fileId) : undefined
              const resource = params?.extractedResource ?? file?.resource
              return (
                <div className="flex items-center gap-0.5">
                  {file ? (
                    <button
                      type="button"
                      onClick={() => onPopoutFile(file.id)}
                      title="Open in Pop-out Sub-Window"
                      aria-label="Open in Pop-out Sub-Window"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                    >
                      <PictureInPicture2 size={13} />
                    </button>
                  ) : null}
                  {resource ? (
                    <button
                      type="button"
                      onClick={() => {
                        void downloadWorkspaceResource(resource)
                      }}
                      title={`Download ${resource.name}`}
                      aria-label={`Download ${resource.name}`}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                    >
                      <Download size={13} />
                    </button>
                  ) : null}
                </div>
              )
            }}
            renderContent={({ item }) => {
              const params = item.params as Partial<DealPaneParams> | undefined // Why: reading artifact params inside renderContent.
              const resource =
                params?.extractedResource ??
                (params?.fileId ? filesById.get(params.fileId)?.resource : undefined)
              if (!resource) {
                return (
                  <div className="flex h-full items-center justify-center text-xs text-kumi-fg-muted">
                    Select any document from the Deal Room vault to preview.
                  </div>
                )
              }
              return (
                <FileViewer
                  resource={resource}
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
      </div>
    </div>
  )
}
