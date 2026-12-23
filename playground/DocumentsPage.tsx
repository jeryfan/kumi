// Full-page Tab 2: Self-contained multi-format Document Studio with collapsible local library, FileViewer, NoteEditorView, and toggleable Content Inspector (playground-only).
import { FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import { WorkbenchSidebar } from '@jeryfan/kumi/workbench'
import {
  Clock,
  FilePlus2,
  FolderOpen,
  PanelLeft,
  PanelRight,
  PictureInPicture2,
  Search,
  Upload
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { getPlaygroundViewerRegistry } from './createPlaygroundRegistry.js'
import { NoteEditorView } from './NoteEditorView.js'
import {
  downloadWorkspaceResource,
  renderWorkspaceFileIcon,
  type WorkspaceFile
} from './workspaceFiles.js'
import { WorkspaceInspector } from './WorkspaceInspector.js'
import {
  WorkspaceSidebarContent,
  WorkspaceSidebarFooter,
  WorkspaceSidebarHeader,
  type SidebarMode
} from './WorkspaceSidebarContent.js'

export interface DocumentsPageProps {
  readonly files: readonly WorkspaceFile[]
  readonly filesById: ReadonlyMap<string, WorkspaceFile>
  readonly activeFileId: string | null
  readonly activeArchiveResource: ViewerResource | null
  readonly noteContents: Readonly<Record<string, string>>
  readonly noteDrafts: Readonly<Record<string, string>>
  readonly dirtyFileIds: ReadonlySet<string>
  readonly starredIds: ReadonlySet<string>
  readonly recentFileIds: readonly string[]
  readonly viewerDefaultRailDocked: boolean
  readonly onSelectFile: (fileId: string) => void
  readonly onSelectArchiveResource: (resource: ViewerResource | null) => void
  readonly onNewNote: () => void
  readonly onTriggerImportPicker: () => void
  readonly onImportFiles: (files: readonly File[]) => void
  readonly onDraftChange: (fileId: string, nextContent: string) => void
  readonly onSaveNote: (fileId: string, content: string) => void
  readonly onToggleStar: (fileId: string) => void
  readonly onCreateNoteFromScratchpad: (content: string) => void
  readonly onPopoutFile: (fileId: string) => void
  readonly onPopoutResource: (resource: ViewerResource) => void
}

export function DocumentsPage({
  files,
  filesById,
  activeFileId,
  activeArchiveResource,
  noteContents,
  noteDrafts,
  dirtyFileIds,
  starredIds,
  recentFileIds,
  viewerDefaultRailDocked,
  onSelectFile,
  onSelectArchiveResource,
  onNewNote,
  onTriggerImportPicker,
  onImportFiles,
  onDraftChange,
  onSaveNote,
  onToggleStar,
  onCreateNoteFromScratchpad,
  onPopoutFile,
  onPopoutResource
}: DocumentsPageProps): ReactNode {
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>('explorer')
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const activeFile = activeFileId ? (filesById.get(activeFileId) ?? null) : null
  const showingArchive = activeArchiveResource !== null

  const activeNoteWordCount = useMemo(() => {
    if (!activeFile?.editable || showingArchive) return null
    const text =
      noteDrafts[activeFile.id] ??
      noteContents[activeFile.id] ??
      (activeFile.resource.source.kind === 'text' ? activeFile.resource.source.text : '')
    const trimmed = text.trim()
    return trimmed ? trimmed.split(/\s+/).length : 0
  }, [activeFile, noteContents, noteDrafts, showingArchive])

  const activeTitle = showingArchive
    ? activeArchiveResource.name
    : (activeFile?.name ?? 'Select a document')
  const activeExtension = showingArchive
    ? (activeArchiveResource.extension ?? 'entry')
    : (activeFile?.extension ?? '')

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-kumi-surface text-kumi-fg">
      {/* Self-contained collapsible Document Library Sidebar (ONLY inside Documents tab) */}
      <WorkbenchSidebar
        open={sidebarOpen}
        defaultWidth={256}
        minWidth={210}
        maxWidth={360}
        ariaLabel="Document library sidebar"
        className="border-e border-kumi-border bg-kumi-surface-subtle/55"
        header={
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onTriggerImportPicker}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-kumi-md border border-kumi-ring/45 bg-kumi-ring/10 px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/16"
              >
                <Upload size={13} className="text-kumi-ring" />
                <span>Open Local File</span>
              </button>
              <button
                type="button"
                onClick={onNewNote}
                title="New Markdown note"
                aria-label="New Markdown note"
                className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:text-kumi-fg"
              >
                <FilePlus2 size={14} />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-0.5 rounded-[7px] bg-kumi-surface-subtle p-0.5">
              {(
                [
                  { id: 'explorer', label: 'Files', icon: <FolderOpen size={11} /> },
                  { id: 'search', label: 'Search', icon: <Search size={11} /> },
                  { id: 'recent', label: 'Recent', icon: <Clock size={11} /> }
                ] as const
              ).map((tab) => {
                const active = sidebarMode === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSidebarMode(tab.id)}
                    className={`inline-flex h-6 items-center justify-center gap-1 rounded-[5px] text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                        : 'text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                )
              })}
            </div>

            <WorkspaceSidebarHeader
              mode={sidebarMode}
              fileCount={files.length}
              onNewNote={onNewNote}
              onImportClick={onTriggerImportPicker}
            />
          </div>
        }
        footer={<WorkspaceSidebarFooter onImportClick={onTriggerImportPicker} />}
      >
        <WorkspaceSidebarContent
          mode={sidebarMode}
          files={files}
          noteContents={noteContents}
          dirtyFileIds={dirtyFileIds}
          activeFileId={showingArchive ? null : activeFileId}
          starredIds={starredIds}
          recentFileIds={recentFileIds}
          recentlyClosed={[]}
          onOpenFile={(fileId) => {
            onSelectArchiveResource(null)
            onSelectFile(fileId)
          }}
          onPopoutFile={onPopoutFile}
          onToggleStar={onToggleStar}
          onRestoreClosed={() => undefined}
        />
      </WorkbenchSidebar>

      {/* Center Document Reader / Editor Stage */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-[42px] flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface px-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-label={sidebarOpen ? 'Hide document library' : 'Show document library'}
              title={sidebarOpen ? 'Hide library sidebar' : 'Show library sidebar'}
              className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-sm transition-colors ${
                sidebarOpen
                  ? 'bg-kumi-surface-subtle text-kumi-fg'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <PanelLeft size={14} />
            </button>

            <span className="flex-shrink-0">
              {renderWorkspaceFileIcon(activeExtension, activeFile?.editable, 14)}
            </span>
            <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-kumi-fg">
              {activeTitle}
            </span>
            {showingArchive && activeFile ? (
              <button
                type="button"
                onClick={() => onSelectArchiveResource(null)}
                className="rounded-kumi-sm border border-kumi-border px-2 py-0.5 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                Back to {activeFile.name}
              </button>
            ) : null}
          </div>

          <div className="flex flex-shrink-0 items-center gap-1.5">
            {showingArchive ? (
              <button
                type="button"
                onClick={() => onPopoutResource(activeArchiveResource)}
                className="inline-flex h-7 items-center gap-1.5 rounded-kumi-sm border border-kumi-ring/45 bg-kumi-ring/8 px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/14"
              >
                <PictureInPicture2 size={12} className="text-kumi-ring" />
                <span className="hidden sm:inline">Pop-out</span>
              </button>
            ) : activeFile ? (
              <button
                type="button"
                onClick={() => onPopoutFile(activeFile.id)}
                className="inline-flex h-7 items-center gap-1.5 rounded-kumi-sm border border-kumi-ring/45 bg-kumi-ring/8 px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/14"
              >
                <PictureInPicture2 size={12} className="text-kumi-ring" />
                <span className="hidden sm:inline">Pop-out</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setInspectorOpen((prev) => !prev)}
              aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
              title={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
              className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-sm px-2 text-[11.5px] font-medium transition-colors ${
                inspectorOpen
                  ? 'border border-kumi-ring/45 bg-kumi-ring/10 text-kumi-fg'
                  : 'border border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <PanelRight size={13} />
              <span className="hidden md:inline">Inspector</span>
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
            {showingArchive ? (
              <FileViewer
                resource={activeArchiveResource}
                registry={viewerRegistry}
                toolbar="embedded"
                defaultRailDocked={viewerDefaultRailDocked}
                onDownload={(resource) => {
                  void downloadWorkspaceResource(resource)
                }}
                onOpenResource={(resource) => onSelectArchiveResource(resource)}
                className="h-full"
              />
            ) : activeFile ? (
              activeFile.editable ? (
                <NoteEditorView
                  fileId={activeFile.id}
                  fileName={activeFile.name}
                  savedContent={
                    noteContents[activeFile.id] ??
                    (activeFile.resource.source.kind === 'text'
                      ? activeFile.resource.source.text
                      : '')
                  }
                  draftContent={
                    noteDrafts[activeFile.id] ??
                    noteContents[activeFile.id] ??
                    (activeFile.resource.source.kind === 'text'
                      ? activeFile.resource.source.text
                      : '')
                  }
                  isStarred={starredIds.has(activeFile.id)}
                  onDraftChange={onDraftChange}
                  onSave={onSaveNote}
                  onDirtyChange={() => undefined}
                  onToggleStar={onToggleStar}
                  onOpenResource={(resource) => onSelectArchiveResource(resource)}
                />
              ) : (
                <FileViewer
                  resource={activeFile.resource}
                  registry={viewerRegistry}
                  toolbar="embedded"
                  defaultRailDocked={viewerDefaultRailDocked}
                  onDownload={(resource) => {
                    void downloadWorkspaceResource(resource)
                  }}
                  onOpenResource={(resource) => onSelectArchiveResource(resource)}
                  className="h-full"
                />
              )
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                <p className="text-sm font-medium text-kumi-fg">No document selected</p>
                <p className="max-w-sm text-xs text-kumi-fg-muted">
                  Pick any sample from the Document Library or drop a local PPTX, PDF, XLSX, DOCX,
                  Markdown, or ZIP file anywhere on this page.
                </p>
                <button
                  type="button"
                  onClick={onTriggerImportPicker}
                  className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-ring/50 bg-kumi-ring/10 px-3 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/16"
                >
                  <Upload size={13} className="text-kumi-ring" />
                  <span>Open Local File</span>
                </button>
              </div>
            )}
          </div>

          {inspectorOpen ? (
            <div className="flex h-full flex-shrink-0 border-s border-kumi-border bg-kumi-bg/50 p-2">
              <WorkspaceInspector
                activeFile={showingArchive ? null : activeFile}
                activeResource={activeArchiveResource}
                activeNoteWordCount={activeNoteWordCount}
                isStarred={activeFile ? starredIds.has(activeFile.id) : false}
                onToggleStar={onToggleStar}
                onPopoutFile={onPopoutFile}
                onPopoutResource={onPopoutResource}
                onDownloadFile={(file) => {
                  void downloadWorkspaceResource(file.resource)
                }}
                onDownloadResource={(resource) => {
                  void downloadWorkspaceResource(resource)
                }}
                onCreateNoteFromScratchpad={onCreateNoteFromScratchpad}
                onImportFiles={onImportFiles}
                onClose={() => setInspectorOpen(false)}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
