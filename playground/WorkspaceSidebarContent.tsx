// Collapsible left sidebar supporting Explorer (draggable folder tree + Open to the Side), Full-Text Search, and Starred/Recent/Closed tabs (playground-only).
import {
  ChevronDown,
  ChevronRight,
  Clock,
  FilePlus2,
  PictureInPicture2,
  RotateCcw,
  Search,
  Star,
  Upload,
  X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  getFolderLabel,
  renderWorkspaceFileIcon,
  searchWorkspaceFiles,
  WORKSPACE_FOLDERS,
  type WorkspaceFile,
  type WorkspaceFolderId
} from './workspaceFiles.js'

export type SidebarMode = 'explorer' | 'search' | 'recent'

export interface RecentlyClosedEntry {
  readonly fileId: string
  readonly name: string
  readonly extension: string
  readonly editable?: boolean
  readonly closedAt: number
}

export interface WorkspaceSidebarHeaderProps {
  readonly mode: SidebarMode
  readonly fileCount: number
  readonly onNewNote: () => void
  readonly onImportClick: () => void
}

export interface WorkspaceSidebarContentProps {
  readonly mode: SidebarMode
  readonly files: readonly WorkspaceFile[]
  readonly noteContents: Readonly<Record<string, string>>
  readonly dirtyFileIds: ReadonlySet<string>
  readonly activeFileId: string | null
  readonly starredIds: ReadonlySet<string>
  readonly recentFileIds: readonly string[]
  readonly recentlyClosed: readonly RecentlyClosedEntry[]
  readonly onOpenFile: (fileId: string, options?: { readonly preview?: boolean }) => void
  readonly onPopoutFile?: (fileId: string) => void
  readonly onToggleStar: (fileId: string) => void
  readonly onRestoreClosed: (fileId: string) => void
}

export interface WorkspaceSidebarFooterProps {
  readonly onImportClick: () => void
}

export function WorkspaceSidebarHeader({
  mode,
  fileCount,
  onNewNote,
  onImportClick
}: WorkspaceSidebarHeaderProps): ReactNode {
  const title = mode === 'explorer' ? 'Library' : mode === 'search' ? 'Search' : 'Recent'

  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
          {title}
        </span>
        {mode === 'explorer' ? (
          <span className="rounded bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
            {fileCount}
          </span>
        ) : null}
      </div>

      {mode === 'explorer' ? (
        <div className="flex flex-shrink-0 items-center gap-0.5">
          <button
            type="button"
            aria-label="New note"
            title="New note"
            onClick={onNewNote}
            className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
          >
            <FilePlus2 size={14} />
          </button>
          <button
            type="button"
            aria-label="Open local file"
            title="Open local file"
            onClick={onImportClick}
            className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
          >
            <Upload size={14} />
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function WorkspaceSidebarFooter({ onImportClick }: WorkspaceSidebarFooterProps): ReactNode {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-[11px] text-kumi-fg-muted">Drop local files anywhere</span>
      <button
        type="button"
        onClick={onImportClick}
        className="inline-flex flex-shrink-0 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 py-0.5 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
      >
        <Upload size={11} />
        <span>Open</span>
      </button>
    </div>
  )
}

function handleFileDragStart(event: DragEvent<HTMLDivElement>, file: WorkspaceFile): void {
  event.dataTransfer.setData('application/x-kumi-file', file.id)
  event.dataTransfer.setData('text/plain', file.name)
  event.dataTransfer.effectAllowed = 'copyMove'
}

export function WorkspaceSidebarContent({
  mode,
  files,
  noteContents,
  dirtyFileIds,
  activeFileId,
  starredIds,
  recentFileIds,
  recentlyClosed,
  onOpenFile,
  onPopoutFile,
  onToggleStar,
  onRestoreClosed
}: WorkspaceSidebarContentProps): ReactNode {
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<WorkspaceFolderId>>(
    () => new Set()
  )
  const [searchQuery, setSearchQuery] = useState('')
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (mode === 'search') {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus()
      })
    }
  }, [mode])

  const filesByFolder = useMemo(() => {
    const grouped = new Map<WorkspaceFolderId, WorkspaceFile[]>()
    for (const folder of WORKSPACE_FOLDERS) {
      grouped.set(folder.id, [])
    }
    for (const file of files) {
      grouped.get(file.folder)?.push(file)
    }
    return grouped
  }, [files])

  const filesById = useMemo(() => {
    const map = new Map<string, WorkspaceFile>()
    for (const file of files) {
      map.set(file.id, file)
    }
    return map
  }, [files])

  const searchHits = useMemo(
    () => (mode === 'search' ? searchWorkspaceFiles(files, noteContents, searchQuery) : []),
    [files, mode, noteContents, searchQuery]
  )

  const toggleFolder = (folderId: WorkspaceFolderId) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(folderId)) {
        next.delete(folderId)
      } else {
        next.add(folderId)
      }
      return next
    })
  }

  if (mode === 'search') {
    return (
      <div className="flex flex-col gap-2.5">
        <div className="relative">
          <Search
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 start-2.5 -translate-y-1/2 text-kumi-fg-muted"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search files & contents…"
            aria-label="Search library files and contents"
            className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-6 text-xs text-kumi-fg outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
              className="absolute top-1/2 end-1 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
            >
              <X size={11} />
            </button>
          ) : null}
        </div>

        {!searchQuery.trim() ? (
          <p className="px-1.5 py-2 text-[11px] leading-relaxed text-kumi-fg-muted">
            Search across filenames, Markdown notes, CSV tables, diagrams, notebooks, and JSON
            configs.
          </p>
        ) : searchHits.length === 0 ? (
          <p className="px-1.5 py-4 text-center text-xs text-kumi-fg-muted">
            No results for &ldquo;{searchQuery.trim()}&rdquo;
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="px-1.5 text-[10px] font-medium text-kumi-fg-muted">
              {searchHits.length} {searchHits.length === 1 ? 'match' : 'matches'}
            </div>
            {searchHits.map((hit) => (
              <div
                key={hit.file.id}
                draggable
                onDragStart={(event) => handleFileDragStart(event, hit.file)}
                className="group relative flex flex-col gap-0.5 rounded-kumi-sm border border-transparent px-2 py-1.5 transition-colors hover:border-kumi-border hover:bg-kumi-surface"
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenFile(hit.file.id, { preview: false })}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-start"
                  >
                    <span className="flex-shrink-0">
                      {renderWorkspaceFileIcon(hit.file.extension, hit.file.editable, 13)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-kumi-fg">
                      {hit.file.name}
                    </span>
                  </button>
                  {onPopoutFile ? (
                    <button
                      type="button"
                      aria-label={`Open ${hit.file.name} in pop-out window`}
                      title="Open in Pop-out Window"
                      onClick={(event) => {
                        event.stopPropagation()
                        onPopoutFile(hit.file.id)
                      }}
                      className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-kumi-fg-muted opacity-0 transition-opacity hover:bg-kumi-surface-hover hover:text-kumi-fg group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <PictureInPicture2 size={12} />
                    </button>
                  ) : null}
                </div>
                <div className="ps-5 text-[10px] text-kumi-fg-muted">
                  {getFolderLabel(hit.file.folder)}
                </div>
                {hit.snippet ? (
                  <p className="line-clamp-2 ps-5 text-[11px] leading-snug text-kumi-fg-muted">
                    {hit.snippet}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (mode === 'recent') {
    const starredFiles = files.filter((f) => starredIds.has(f.id))
    const recentFiles = recentFileIds
      .map((id) => filesById.get(id))
      .filter((f): f is WorkspaceFile => f !== undefined)

    return (
      <div className="flex flex-col gap-4">
        <section className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1.5 px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
            <Star size={11} />
            <span>Starred</span>
          </div>
          {starredFiles.length === 0 ? (
            <p className="px-2 py-1 text-[11px] text-kumi-fg-muted">
              Star notes or files to pin them here.
            </p>
          ) : (
            starredFiles.map((file) => (
              <SidebarFileRow
                key={file.id}
                file={file}
                active={activeFileId === file.id}
                dirty={dirtyFileIds.has(file.id)}
                starred
                onOpenFile={onOpenFile}
                onPopoutFile={onPopoutFile}
                onToggleStar={onToggleStar}
              />
            ))
          )}
        </section>

        <section className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1.5 px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
            <Clock size={11} />
            <span>Recent</span>
          </div>
          {recentFiles.length === 0 ? (
            <p className="px-2 py-1 text-[11px] text-kumi-fg-muted">No recent documents yet.</p>
          ) : (
            recentFiles.map((file) => (
              <SidebarFileRow
                key={file.id}
                file={file}
                active={activeFileId === file.id}
                dirty={dirtyFileIds.has(file.id)}
                starred={starredIds.has(file.id)}
                onOpenFile={onOpenFile}
                onPopoutFile={onPopoutFile}
                onToggleStar={onToggleStar}
              />
            ))
          )}
        </section>

        {recentlyClosed.length > 0 ? (
          <section className="flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5 px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
              <RotateCcw size={11} />
              <span>Recently Closed</span>
            </div>
            {recentlyClosed.map((entry) => (
              <button
                key={`${entry.fileId}-${entry.closedAt}`}
                type="button"
                onClick={() => onRestoreClosed(entry.fileId)}
                className="group flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <span className="flex-shrink-0">
                  {renderWorkspaceFileIcon(entry.extension, entry.editable, 13)}
                </span>
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                <span className="text-[10px] text-kumi-ring opacity-0 transition-opacity group-hover:opacity-100">
                  Restore
                </span>
              </button>
            ))}
          </section>
        ) : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {WORKSPACE_FOLDERS.map((folder) => {
        const folderFiles = filesByFolder.get(folder.id) ?? []
        if (folder.id === 'imported' && folderFiles.length === 0) {
          return null
        }
        const isCollapsed = collapsedFolders.has(folder.id)
        return (
          <div key={folder.id} className="flex flex-col gap-0.5">
            <button
              type="button"
              aria-expanded={!isCollapsed}
              onClick={() => toggleFolder(folder.id)}
              className="flex items-center gap-1 rounded-kumi-sm px-1.5 py-1 text-[10.5px] font-semibold tracking-[0.06em] text-kumi-fg-muted/80 uppercase transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
            >
              {isCollapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
              <span className="truncate">{folder.label}</span>
              <span className="ms-auto font-mono text-[10px] font-normal tabular-nums opacity-65">
                {folderFiles.length}
              </span>
            </button>

            {!isCollapsed ? (
              <div className="flex flex-col gap-0.5 ps-0.5">
                {folderFiles.map((file) => (
                  <SidebarFileRow
                    key={file.id}
                    file={file}
                    active={activeFileId === file.id}
                    dirty={dirtyFileIds.has(file.id)}
                    starred={starredIds.has(file.id)}
                    onOpenFile={onOpenFile}
                    onPopoutFile={onPopoutFile}
                    onToggleStar={onToggleStar}
                  />
                ))}
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function SidebarFileRow({
  file,
  active,
  dirty,
  starred,
  onOpenFile,
  onPopoutFile,
  onToggleStar
}: {
  readonly file: WorkspaceFile
  readonly active: boolean
  readonly dirty: boolean
  readonly starred: boolean
  readonly onOpenFile: (fileId: string, options?: { readonly preview?: boolean }) => void
  readonly onPopoutFile?: (fileId: string) => void
  readonly onToggleStar: (fileId: string) => void
}): ReactNode {
  return (
    <div
      draggable
      onDragStart={(event) => handleFileDragStart(event, file)}
      className={`group flex items-center gap-1 rounded-kumi-sm px-2 py-[5px] transition-colors ${
        active
          ? 'border border-kumi-ring/35 bg-kumi-surface text-kumi-fg shadow-kumi-sm'
          : 'border border-transparent text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
      }`}
    >
      <button
        type="button"
        onClick={() => onOpenFile(file.id, { preview: true })}
        onDoubleClick={() => onOpenFile(file.id, { preview: false })}
        className="flex min-w-0 flex-1 items-center gap-2 text-start text-[12.5px] leading-tight"
      >
        <span className="flex-shrink-0">
          {renderWorkspaceFileIcon(file.extension, file.editable, 13)}
        </span>
        <span className={`min-w-0 flex-1 truncate ${active ? 'font-medium' : ''}`}>
          {file.name}
        </span>
      </button>

      {dirty ? (
        <span
          aria-label="Unsaved changes"
          title="Unsaved changes"
          className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-kumi-ring"
        />
      ) : null}

      <button
        type="button"
        aria-label={starred ? `Unstar ${file.name}` : `Star ${file.name}`}
        title={starred ? 'Remove star' : 'Star file'}
        onClick={(event) => {
          event.stopPropagation()
          onToggleStar(file.id)
        }}
        className={`inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded transition-opacity hover:bg-kumi-surface-hover ${
          starred
            ? 'text-kumi-warning opacity-100'
            : 'text-kumi-fg-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
        }`}
      >
        <Star size={11} fill={starred ? 'currentColor' : 'none'} />
      </button>

      {onPopoutFile ? (
        <button
          type="button"
          aria-label={`Open ${file.name} in pop-out window`}
          title="Open in Pop-out Window"
          onClick={(event) => {
            event.stopPropagation()
            onPopoutFile(file.id)
          }}
          className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-kumi-fg-muted opacity-0 transition-opacity hover:bg-kumi-surface-hover hover:text-kumi-fg group-hover:opacity-100 focus-visible:opacity-100"
        >
          <PictureInPicture2 size={12} />
        </button>
      ) : null}
    </div>
  )
}
