// Calm local-first Markdown note editor with 32px embedded strip, Write/Split/Preview modes, Cmd/Ctrl+S save, and live Kumi Markdown preview (playground-only).
import { markdownViewerPlugin } from '@jeryfan/kumi/markdown'
import { createViewerRegistry, FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import { Check, Columns2, Download, Eye, PenLine, Save, Star } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { downloadWorkspaceResource } from './workspaceFiles.js'

export type NoteEditorMode = 'write' | 'split' | 'preview'

export interface NoteEditorViewProps {
  readonly fileId: string
  readonly fileName: string
  readonly savedContent: string
  readonly draftContent: string
  readonly isStarred: boolean
  readonly onDraftChange: (fileId: string, nextContent: string) => void
  readonly onSave: (fileId: string, content: string) => void
  readonly onDirtyChange: (dirty: boolean) => void
  readonly onToggleStar: (fileId: string) => void
  readonly onOpenResource?: (resource: ViewerResource) => void
}

const NOTE_PREVIEW_REGISTRY = createViewerRegistry().use(markdownViewerPlugin())

function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

export function NoteEditorView({
  fileId,
  fileName,
  savedContent,
  draftContent,
  isStarred,
  onDraftChange,
  onSave,
  onDirtyChange,
  onToggleStar,
  onOpenResource
}: NoteEditorViewProps): ReactNode {
  const [mode, setMode] = useState<NoteEditorMode>(() =>
    savedContent.trim().split('\n').length <= 3 ? 'write' : 'split'
  )

  const isDirty = draftContent !== savedContent

  useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  const wordCount = useMemo(() => countWords(draftContent), [draftContent])
  const charCount = draftContent.length

  const previewResource = useMemo<ViewerResource>(
    () => ({
      id: `note-preview:${fileId}`,
      name: fileName,
      mimeType: 'text/markdown',
      extension: 'md',
      source: { kind: 'text', text: draftContent }
    }),
    [draftContent, fileId, fileName]
  )

  const handleSave = useCallback(() => {
    onSave(fileId, draftContent)
  }, [draftContent, fileId, onSave])

  const handleEditorKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        handleSave()
        return
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        const target = event.currentTarget
        const start = target.selectionStart
        const end = target.selectionEnd
        const next = `${draftContent.slice(0, start)}  ${draftContent.slice(end)}`
        onDraftChange(fileId, next)
        requestAnimationFrame(() => {
          target.selectionStart = start + 2
          target.selectionEnd = start + 2
        })
      }
    },
    [draftContent, fileId, handleSave, onDraftChange]
  )

  const handleDownload = useCallback(() => {
    void downloadWorkspaceResource(previewResource)
  }, [previewResource])

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface text-kumi-fg">
      <div
        role="toolbar"
        aria-label="Note editor toolbar"
        className="flex min-h-[32px] flex-shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-kumi-border/75 bg-kumi-surface px-2 py-0.5 [container-type:inline-size]"
      >
        <div className="flex min-w-0 items-center gap-2">
          <div
            role="radiogroup"
            aria-label="Editor view mode"
            className="inline-flex flex-shrink-0 items-center rounded-[7px] bg-kumi-surface-subtle p-0.5"
          >
            {(
              [
                { id: 'write', label: 'Write', icon: <PenLine size={11} /> },
                { id: 'split', label: 'Split', icon: <Columns2 size={11} /> },
                { id: 'preview', label: 'Preview', icon: <Eye size={11} /> }
              ] as const
            ).map((opt) => {
              const active = mode === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setMode(opt.id)}
                  className={`inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-[5px] px-2 text-[11px] font-medium transition-colors ${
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
          <span className="hidden truncate whitespace-nowrap text-[11px] text-kumi-fg-muted/85 tabular-nums @[480px]:inline">
            {wordCount} {wordCount === 1 ? 'word' : 'words'} · {charCount} chars
          </span>
        </div>

        <div className="flex flex-shrink-0 items-center gap-1">
          <span
            title={isDirty ? 'Unsaved changes' : 'All changes saved'}
            className={`inline-flex items-center gap-1 whitespace-nowrap px-1.5 text-[11px] ${
              isDirty ? 'font-medium text-kumi-warning' : 'text-kumi-fg-muted/80'
            }`}
          >
            {isDirty ? (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-kumi-accent" aria-hidden="true" />
                <span className="hidden @[410px]:inline">Unsaved</span>
              </>
            ) : (
              <>
                <Check size={11} aria-hidden="true" />
                <span className="hidden @[410px]:inline">Saved</span>
              </>
            )}
          </span>

          <button
            type="button"
            disabled={!isDirty}
            onClick={handleSave}
            title="Save note (⌘S)"
            aria-label="Save note"
            className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-kumi-sm px-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              isDirty
                ? 'bg-kumi-accent text-kumi-accent-fg hover:opacity-90'
                : 'bg-kumi-surface-subtle text-kumi-fg-muted'
            }`}
          >
            <Save size={11} aria-hidden="true" />
            <span className="hidden @[360px]:inline">Save</span>
          </button>

          <button
            type="button"
            aria-label={isStarred ? 'Remove star' : 'Star note'}
            aria-pressed={isStarred}
            title={isStarred ? 'Remove star' : 'Star note'}
            onClick={() => onToggleStar(fileId)}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm transition-colors hover:bg-kumi-surface-hover ${
              isStarred ? 'text-kumi-warning' : 'text-kumi-fg-muted hover:text-kumi-fg'
            }`}
          >
            <Star size={13} fill={isStarred ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            aria-label="Download Markdown"
            title="Download Markdown"
            onClick={handleDownload}
            className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
          >
            <Download size={13} />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {mode !== 'preview' ? (
          <div
            className={`flex min-h-0 min-w-0 flex-1 flex-col ${
              mode === 'split' ? 'border-e border-kumi-border' : ''
            }`}
          >
            <textarea
              value={draftContent}
              onChange={(event) => onDraftChange(fileId, event.target.value)}
              onKeyDown={handleEditorKeyDown}
              spellCheck={false}
              aria-label={`Edit ${fileName}`}
              placeholder="Write in Markdown…"
              className="h-full w-full flex-1 resize-none overscroll-contain border-0 bg-kumi-surface px-6 py-5 font-mono text-[13px] leading-relaxed text-kumi-fg outline-none placeholder:text-kumi-fg-muted"
            />
          </div>
        ) : null}

        {mode !== 'write' ? (
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
            <FileViewer
              resource={previewResource}
              registry={NOTE_PREVIEW_REGISTRY}
              toolbar={false}
              rail={false}
              onOpenResource={onOpenResource}
              className="h-full"
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}
