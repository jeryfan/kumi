// Calm, focused empty-pane view shown only when all tabs are closed (playground-only).
import { FilePlus2, Search, Upload } from 'lucide-react'
import type { ReactNode } from 'react'
import { getFolderLabel, renderWorkspaceFileIcon, type WorkspaceFile } from './workspaceFiles.js'

export interface WelcomeViewProps {
  readonly recentFiles: readonly WorkspaceFile[]
  readonly onNewNote: () => void
  readonly onImportFiles: () => void
  readonly onOpenCommandPalette: () => void
  readonly onOpenFile: (fileId: string) => void
}

export function WelcomeView({
  recentFiles,
  onNewNote,
  onImportFiles,
  onOpenCommandPalette,
  onOpenFile
}: WelcomeViewProps): ReactNode {
  return (
    <div className="flex h-full min-h-0 flex-1 items-center justify-center overflow-y-auto overscroll-contain bg-kumi-surface p-8 text-kumi-fg">
      <div className="flex w-full max-w-md flex-col gap-6">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-kumi-fg">Kumi Workspace</h1>
          <p className="mt-1 text-xs leading-relaxed text-kumi-fg-muted">
            Create a Markdown note, open a document from your workspace, or drop local files
            anywhere onto this window.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={onNewNote}
            className="flex flex-col items-start gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/60 p-3 text-start transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover"
          >
            <FilePlus2 size={16} className="text-kumi-accent" />
            <div>
              <div className="text-xs font-medium text-kumi-fg">New Note</div>
              <div className="text-[11px] text-kumi-fg-muted">Write in Markdown</div>
            </div>
          </button>

          <button
            type="button"
            onClick={onImportFiles}
            className="flex flex-col items-start gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/60 p-3 text-start transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover"
          >
            <Upload size={16} className="text-kumi-fg-muted" />
            <div>
              <div className="text-xs font-medium text-kumi-fg">Open Local File</div>
              <div className="text-[11px] text-kumi-fg-muted">PDF, Office, ZIP…</div>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="flex flex-col items-start gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/60 p-3 text-start transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover"
          >
            <Search size={16} className="text-kumi-fg-muted" />
            <div>
              <div className="text-xs font-medium text-kumi-fg">Quick Open</div>
              <div className="font-mono text-[11px] text-kumi-fg-muted">⌘K</div>
            </div>
          </button>
        </div>

        {recentFiles.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
              Recent Documents
            </div>
            <div className="divide-y divide-kumi-border overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-surface">
              {recentFiles.slice(0, 5).map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onOpenFile(file.id)}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-start text-xs transition-colors hover:bg-kumi-surface-hover"
                >
                  <span className="flex-shrink-0">
                    {renderWorkspaceFileIcon(file.extension, file.editable, 14)}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-kumi-fg">
                    {file.name}
                  </span>
                  <span className="text-[11px] text-kumi-fg-muted">
                    {getFolderLabel(file.folder)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="rounded-kumi-md border border-dashed border-kumi-border px-3 py-2 text-center text-[11px] text-kumi-fg-muted">
          Drop local PDF, PPTX, XLSX, DOCX, Markdown, CSV, or ZIP files anywhere to open immediately
        </div>
      </div>
    </div>
  )
}
