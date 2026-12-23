// Full-page Tab 1: General-purpose multi-pane desktop/web workspace built on @jeryfan/kumi/panel-group, @jeryfan/kumi/content, and @jeryfan/kumi/viewer (playground-only).
import { Content, type ContentMenuItem, type ContentShadow } from '@jeryfan/kumi/content'
import {
  createPanelController,
  PanelGroup,
  type PanelNode,
  type PanelVariant
} from '@jeryfan/kumi/panel-group'
import { FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import {
  Columns2,
  FilePenLine,
  FileSpreadsheet,
  GitBranch,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Plus,
  Presentation,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  Upload
} from 'lucide-react'
import { useCallback, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { getPlaygroundViewerRegistry } from './createPlaygroundRegistry.js'
import { NoteEditorView } from './NoteEditorView.js'
import {
  downloadWorkspaceResource,
  renderWorkspaceFileIcon,
  type WorkspaceFile
} from './workspaceFiles.js'

interface WorkspacePaneParams {
  readonly kind: 'note' | 'preview' | 'surface'
  readonly fileId?: string
}

interface WorkspacePanelMap {
  workspace: WorkspacePaneParams
}

const PREVIEW_FILE_CHOICES = [
  { id: 'file-kumi-deck', label: 'Deck (.pptx)' },
  { id: 'file-bundle-budgets', label: 'Budget (.xlsx)' },
  { id: 'file-kumi-spec', label: 'Spec (.pdf)' },
  { id: 'file-system-flow', label: 'Flow (.mmd)' }
] as const

function createInitialWorkspaceRoot(): PanelNode {
  return {
    type: 'branch',
    id: 'workspace-root',
    orientation: 'horizontal',
    sizes: [50, 50],
    children: [
      {
        type: 'leaf',
        id: 'leaf-brief',
        items: [
          {
            id: 'pane-brief',
            type: 'workspace',
            title: 'Project Brief',
            icon: <FilePenLine size={13} className="text-kumi-ring" />,
            closable: true,
            params: { kind: 'note', fileId: 'file-product-roadmap' } satisfies WorkspacePaneParams
          }
        ],
        activeItemId: 'pane-brief'
      },
      {
        type: 'branch',
        id: 'workspace-right',
        orientation: 'vertical',
        sizes: [60, 40],
        children: [
          {
            type: 'leaf',
            id: 'leaf-preview',
            items: [
              {
                id: 'pane-preview',
                type: 'workspace',
                title: 'Document Preview',
                icon: <Presentation size={13} className="text-kumi-warning/85" />,
                closable: true,
                params: { kind: 'preview', fileId: 'file-kumi-deck' } satisfies WorkspacePaneParams
              }
            ],
            activeItemId: 'pane-preview'
          },
          {
            type: 'leaf',
            id: 'leaf-surface',
            items: [
              {
                id: 'pane-surface',
                type: 'workspace',
                title: 'Content Surface & Drop Zone',
                icon: <Sparkles size={13} className="text-kumi-ring" />,
                closable: true,
                params: { kind: 'surface' } satisfies WorkspacePaneParams
              }
            ],
            activeItemId: 'pane-surface'
          }
        ]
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

function InteractiveSurfacePane({
  filesCount,
  onImportFiles,
  onOpenDocuments,
  onOpenPopoutWindow
}: {
  readonly filesCount: number
  readonly onImportFiles: (files: readonly File[]) => void
  readonly onOpenDocuments: () => void
  readonly onOpenPopoutWindow: () => void
}): ReactNode {
  const [shadow, setShadow] = useState<ContentShadow>('sm')
  const [maximized, setMaximized] = useState(false)

  const menuItems = useMemo<readonly ContentMenuItem[]>(
    () => [
      {
        id: 'surface-open-docs',
        label: 'Open Documents Studio',
        onSelect: onOpenDocuments
      },
      {
        id: 'surface-open-popout',
        label: 'Open Pop-out Multi-Tab Window',
        icon: <PictureInPicture2 size={13} />,
        onSelect: onOpenPopoutWindow
      },
      { type: 'separator', id: 'surface-sep-1' },
      {
        type: 'submenu',
        id: 'surface-shadow-sub',
        label: 'Card Shadow',
        items: (['none', 'sm', 'md', 'lg'] as const).map((level) => ({
          id: `surface-shadow-${level}`,
          label: `${level.toUpperCase()}${shadow === level ? ' ✓' : ''}`,
          onSelect: () => setShadow(level)
        }))
      },
      {
        id: 'surface-maximize',
        label: maximized ? 'Restore Card' : 'Maximize Card',
        icon: maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />,
        onSelect: () => setMaximized((prev) => !prev)
      }
    ],
    [maximized, onOpenDocuments, onOpenPopoutWindow, shadow]
  )

  return (
    <div className="h-full w-full overflow-hidden p-3 bg-kumi-surface-subtle/40">
      <Content
        surface="default"
        padding="md"
        radius="lg"
        shadow={shadow}
        bordered
        scrollable
        scrollShadow
        maximizable
        maximized={maximized}
        onMaximizedChange={setMaximized}
        contextMenuItems={menuItems}
        onFileDrop={onImportFiles}
        className="h-full"
        header={
          <div className="flex w-full items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-kumi-fg">
                Interactive &lt;Content&gt; Surface
              </div>
              <div className="truncate text-[11px] text-kumi-fg-muted">
                Right-click for menu · Drop local files · Scroll shadow
              </div>
            </div>
            <div className="flex flex-shrink-0 items-center gap-1">
              {(['none', 'sm', 'md', 'lg'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setShadow(level)}
                  className={`h-5 rounded px-1.5 font-mono text-[10px] uppercase transition-colors ${
                    shadow === level
                      ? 'border border-kumi-ring/55 bg-kumi-ring/10 font-medium text-kumi-fg'
                      : 'border border-transparent text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                  }`}
                >
                  {level}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setMaximized((prev) => !prev)}
                aria-label={maximized ? 'Restore surface' : 'Maximize surface'}
                title={maximized ? 'Restore (Esc)' : 'Maximize card'}
                className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                {maximized ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              </button>
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 rounded-kumi-md border border-dashed border-kumi-border-strong bg-kumi-surface-subtle/60 px-3.5 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-kumi-md bg-kumi-ring/12 text-kumi-ring">
                <Upload size={15} />
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-kumi-fg">
                  Drop local PPTX, PDF, XLSX, DOCX, or ZIP here
                </div>
                <div className="truncate text-[11px] text-kumi-fg-muted">
                  {filesCount} documents currently ready in your local workspace library
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenDocuments}
              className="inline-flex h-7 flex-shrink-0 items-center rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2.5 text-[11px] font-medium text-kumi-fg shadow-kumi-sm transition-colors hover:bg-kumi-surface-hover"
            >
              Browse All
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/45 p-2.5">
              <div className="text-[11px] font-semibold text-kumi-fg">Drag-to-Dock Panes</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-kumi-fg-muted">
                Grab any pane header above and drop it onto another pane&apos;s center or edges to
                stack, split, or re-tile dynamically.
              </p>
            </div>
            <div className="rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/45 p-2.5">
              <div className="text-[11px] font-semibold text-kumi-fg">WeChat-Style Pop-out</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-kumi-fg-muted">
                Pop any document into an independent floating multi-tab window without disrupting
                this layout.
              </p>
            </div>
          </div>
        </div>
      </Content>
    </div>
  )
}

export interface WorkspacePageProps {
  readonly files: readonly WorkspaceFile[]
  readonly filesById: ReadonlyMap<string, WorkspaceFile>
  readonly noteContents: Readonly<Record<string, string>>
  readonly noteDrafts: Readonly<Record<string, string>>
  readonly starredIds: ReadonlySet<string>
  readonly viewerDefaultRailDocked: boolean
  readonly onDraftChange: (fileId: string, nextContent: string) => void
  readonly onSaveNote: (fileId: string, content: string) => void
  readonly onToggleStar: (fileId: string) => void
  readonly onImportFiles: (files: readonly File[]) => void
  readonly onOpenDocuments: () => void
  readonly onPopoutFile: (fileId: string) => void
  readonly onPopoutResource: (resource: ViewerResource) => void
  readonly onOpenPopoutWindow: () => void
}

export function WorkspacePage({
  files,
  filesById,
  noteContents,
  noteDrafts,
  starredIds,
  viewerDefaultRailDocked,
  onDraftChange,
  onSaveNote,
  onToggleStar,
  onImportFiles,
  onOpenDocuments,
  onPopoutFile,
  onPopoutResource,
  onOpenPopoutWindow
}: WorkspacePageProps): ReactNode {
  const [panelVariant, setPanelVariant] = useState<PanelVariant>('cards')
  const [previewFileId, setPreviewFileId] = useState<string>('file-kumi-deck')
  const addedCountRef = useRef(1)
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const [panelController] = useState(() =>
    createPanelController<WorkspacePanelMap>({
      initialRoot: createInitialWorkspaceRoot(),
      initialActivePanelId: 'leaf-brief'
    })
  )

  const panelSnapshot = useSyncExternalStore(
    panelController.subscribe,
    panelController.getSnapshot,
    panelController.getServerSnapshot
  )

  const isGrouped = panelSnapshot.layoutMode === 'grouped'

  const handleAddPane = useCallback(
    (kind: 'note' | 'preview' | 'sheet' | 'diagram') => {
      const seq = addedCountRef.current
      addedCountRef.current += 1
      const targetLeafId =
        panelSnapshot.activePanelId ?? findFirstLeafId(panelController.getSnapshot().root)

      const spec =
        kind === 'note'
          ? {
              id: `pane-added-note-${seq}`,
              title: 'Architecture Notes',
              icon: <FilePenLine size={13} className="text-kumi-ring" />,
              params: { kind: 'note' as const, fileId: 'file-architecture-notes' }
            }
          : kind === 'sheet'
            ? {
                id: `pane-added-sheet-${seq}`,
                title: 'Budget Sheet',
                icon: <FileSpreadsheet size={13} className="text-kumi-success/80" />,
                params: { kind: 'preview' as const, fileId: 'file-bundle-budgets' }
              }
            : kind === 'diagram'
              ? {
                  id: `pane-added-diagram-${seq}`,
                  title: 'System Flow',
                  icon: <GitBranch size={13} className="text-kumi-info/80" />,
                  params: { kind: 'preview' as const, fileId: 'file-system-flow' }
                }
              : {
                  id: `pane-added-deck-${seq}`,
                  title: 'Product Deck',
                  icon: <Presentation size={13} className="text-kumi-warning/85" />,
                  params: { kind: 'preview' as const, fileId: 'file-kumi-deck' }
                }

      if (targetLeafId) {
        panelController.split(targetLeafId, 'right', {
          id: spec.id,
          type: 'workspace',
          title: spec.title,
          icon: spec.icon,
          closable: true,
          params: spec.params
        })
      } else {
        panelController.open({
          id: spec.id,
          type: 'workspace',
          title: spec.title,
          icon: spec.icon,
          closable: true,
          params: spec.params
        })
      }
    },
    [panelController, panelSnapshot.activePanelId]
  )

  const handleResetLayout = useCallback(() => {
    const initial = createInitialWorkspaceRoot()
    panelController.deserialize(
      JSON.stringify({
        root: initial,
        activePanelId: 'leaf-brief',
        maximizedPanelId: null
      })
    )
  }, [panelController])

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface text-kumi-fg">
      {/* Clean Workspace Action Header */}
      <div className="flex min-h-[42px] flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface px-3.5 py-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-[7px] bg-kumi-surface-subtle p-0.5">
            {(
              [
                { id: 'cards', label: 'Cards', icon: <LayoutGrid size={12} /> },
                { id: 'hairline', label: 'Hairline', icon: <Columns2 size={12} /> }
              ] as const
            ).map((opt) => {
              const active = panelVariant === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPanelVariant(opt.id)}
                  className={`inline-flex h-6 items-center gap-1.5 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors ${
                    active
                      ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  {opt.icon}
                  <span>{opt.label}</span>
                </button>
              )
            })}
          </div>

          <div className="inline-flex items-center rounded-[7px] bg-kumi-surface-subtle p-0.5">
            <button
              type="button"
              onClick={() => panelController.setLayoutMode('split')}
              className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors ${
                !isGrouped
                  ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              Split
            </button>
            <button
              type="button"
              onClick={() => panelController.setLayoutMode('grouped')}
              className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors ${
                isGrouped
                  ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <Layers size={11} />
              <span>Grouped</span>
            </button>
          </div>

          <div className="hidden items-center gap-0.5 sm:flex">
            <button
              type="button"
              disabled={!panelSnapshot.canUndo}
              onClick={() => panelController.undo()}
              title="Undo layout change"
              aria-label="Undo layout change"
              className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Undo2 size={13} />
            </button>
            <button
              type="button"
              disabled={!panelSnapshot.canRedo}
              onClick={() => panelController.redo()}
              title="Redo layout change"
              aria-label="Redo layout change"
              className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Redo2 size={13} />
            </button>
            <button
              type="button"
              onClick={() => panelController.equalize()}
              title="Equalize pane sizes"
              className="inline-flex h-7 items-center rounded-kumi-sm px-2 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
            >
              Equalize
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleAddPane('sheet')}
            className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover"
          >
            <Plus size={12} className="text-kumi-ring" />
            <span>Add Sheet Pane</span>
          </button>
          <button
            type="button"
            onClick={() => handleAddPane('diagram')}
            className="hidden h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover md:inline-flex"
          >
            <Plus size={12} className="text-kumi-ring" />
            <span>Add Diagram</span>
          </button>
          <button
            type="button"
            onClick={() => onPopoutFile(previewFileId)}
            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-sm border border-kumi-ring/45 bg-kumi-ring/8 px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/14"
          >
            <PictureInPicture2 size={12} className="text-kumi-ring" />
            <span className="hidden sm:inline">Pop-out Doc</span>
          </button>
        </div>
      </div>

      {/* Multi-Pane Workspace Stage */}
      <div className="min-h-0 flex-1 overflow-hidden bg-kumi-bg/50">
        <PanelGroup
          controller={panelController}
          variant={panelVariant}
          headerMode="always"
          draggable
          preserveState
          className="h-full w-full"
          emptyState={
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-sm font-medium text-kumi-fg">All workspace panes are closed</p>
              <button
                type="button"
                onClick={handleResetLayout}
                className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-ring/50 bg-kumi-ring/10 px-3 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/15"
              >
                <RotateCcw size={13} className="text-kumi-ring" />
                <span>Restore Default Panes</span>
              </button>
            </div>
          }
          renderContent={({ item }) => {
            const params = item.params as WorkspacePaneParams | undefined // Why: PanelGroup erases TParams to unknown across the controller handle.
            if (!params) return null

            if (params.kind === 'note') {
              const targetFileId = params.fileId ?? 'file-product-roadmap'
              const file = filesById.get(targetFileId)
              if (!file) return null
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
                  onDirtyChange={() => undefined}
                  onToggleStar={onToggleStar}
                  onOpenResource={onPopoutResource}
                />
              )
            }

            if (params.kind === 'preview') {
              const isPrimaryPreview = item.id === 'pane-preview'
              const resolvedId = isPrimaryPreview
                ? previewFileId
                : (params.fileId ?? 'file-kumi-deck')
              const file = filesById.get(resolvedId)
              if (!file) return null
              return (
                <div className="flex h-full min-h-0 flex-col">
                  {isPrimaryPreview ? (
                    <div className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border/75 bg-kumi-surface px-2.5 py-1">
                      <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
                        {PREVIEW_FILE_CHOICES.map((choice) => {
                          const active = previewFileId === choice.id
                          return (
                            <button
                              key={choice.id}
                              type="button"
                              onClick={() => setPreviewFileId(choice.id)}
                              className={`inline-flex h-6 flex-shrink-0 items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors ${
                                active
                                  ? 'border border-kumi-ring/45 bg-kumi-ring/10 text-kumi-fg'
                                  : 'border border-transparent text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                              }`}
                            >
                              {renderWorkspaceFileIcon(
                                filesById.get(choice.id)?.extension,
                                false,
                                11
                              )}
                              <span>{choice.label}</span>
                            </button>
                          )
                        })}
                      </div>
                      <button
                        type="button"
                        onClick={() => onPopoutFile(file.id)}
                        title="Open in Pop-out Multi-Tab Window"
                        className="inline-flex h-6 flex-shrink-0 items-center gap-1 rounded-kumi-sm px-2 text-[11px] font-medium text-kumi-ring transition-colors hover:bg-kumi-ring/10"
                      >
                        <PictureInPicture2 size={11} />
                        <span className="hidden lg:inline">Pop-out</span>
                      </button>
                    </div>
                  ) : null}
                  <div className="min-h-0 flex-1 overflow-hidden">
                    <FileViewer
                      resource={file.resource}
                      registry={viewerRegistry}
                      toolbar="embedded"
                      defaultRailDocked={viewerDefaultRailDocked}
                      onDownload={(resource) => {
                        void downloadWorkspaceResource(resource)
                      }}
                      onOpenResource={onPopoutResource}
                      className="h-full"
                    />
                  </div>
                </div>
              )
            }

            return (
              <InteractiveSurfacePane
                filesCount={files.length}
                onImportFiles={onImportFiles}
                onOpenDocuments={onOpenDocuments}
                onOpenPopoutWindow={onOpenPopoutWindow}
              />
            )
          }}
        />
      </div>
    </div>
  )
}
