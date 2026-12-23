// Real Workspace Inspector & Scratchpad drawer built on @jeryfan/kumi/content (resizable left edge, context menu, shadow, scrollShadow, maximizable, OS file drop).
import {
  Content,
  useContent,
  type ContentMenuItem,
  type ContentShadow
} from '@jeryfan/kumi/content'
import {
  Check,
  Columns2,
  Copy,
  Download,
  FilePlus2,
  Maximize2,
  Minimize2,
  Star,
  Trash2,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getFolderLabel, type WorkspaceFile } from './workspaceFiles.js'

const SCRATCHPAD_STORAGE_KEY = 'kumi-workspace:scratchpad:v1'
const DEFAULT_SCRATCHPAD = `# Quick Scratchpad

Jot down thoughts while reading PDFs, spreadsheets, or decks.

- Right-click anywhere in this panel for quick actions & shadow presets
- Drag the left border to resize this panel
- Drop local files here to import them into your workspace`

function loadScratchpad(): string {
  if (typeof window === 'undefined') return DEFAULT_SCRATCHPAD
  try {
    return window.localStorage.getItem(SCRATCHPAD_STORAGE_KEY) ?? DEFAULT_SCRATCHPAD
  } catch {
    // Why: localStorage may be blocked in restricted browser contexts.
    return DEFAULT_SCRATCHPAD
  }
}

export interface WorkspaceInspectorProps {
  readonly activeFile: WorkspaceFile | null
  readonly activeNoteWordCount: number | null
  readonly isStarred: boolean
  readonly onToggleStar: (fileId: string) => void
  readonly onSplitToSide: (fileId: string) => void
  readonly onDownloadFile: (file: WorkspaceFile) => void
  readonly onCreateNoteFromScratchpad: (content: string) => void
  readonly onImportFiles: (files: readonly File[]) => void
  readonly onClose: () => void
}

function InspectorHeaderControls({ onClose }: { readonly onClose: () => void }): ReactNode {
  const { maximized, toggleMaximized } = useContent()
  return (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        aria-label={maximized ? 'Restore inspector' : 'Maximize inspector'}
        title={maximized ? 'Restore (Esc)' : 'Maximize Inspector'}
        onClick={toggleMaximized}
        className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
      >
        {maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
      </button>
      <button
        type="button"
        aria-label="Close inspector"
        title="Close Inspector"
        onClick={onClose}
        className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
      >
        <X size={13} />
      </button>
    </div>
  )
}

export function WorkspaceInspector({
  activeFile,
  activeNoteWordCount,
  isStarred,
  onToggleStar,
  onSplitToSide,
  onDownloadFile,
  onCreateNoteFromScratchpad,
  onImportFiles,
  onClose
}: WorkspaceInspectorProps): ReactNode {
  const [scratchpad, setScratchpad] = useState<string>(loadScratchpad)
  const [shadow, setShadow] = useState<ContentShadow>('sm')
  const [maximized, setMaximized] = useState<boolean>(false)
  const [copiedPath, setCopiedPath] = useState<boolean>(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(SCRATCHPAD_STORAGE_KEY, scratchpad)
    } catch {
      // Why: ignore storage write errors in private/restricted browser modes.
    }
  }, [scratchpad])

  const activePath = activeFile ? `${getFolderLabel(activeFile.folder)}/${activeFile.name}` : null

  const copyPath = useCallback(() => {
    if (!activePath) return
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(activePath).catch(() => undefined)
    }
    setCopiedPath(true)
    window.setTimeout(() => setCopiedPath(false), 1400)
  }, [activePath])

  const contextMenuItems = useMemo<readonly ContentMenuItem[]>(
    () => [
      ...(activePath
        ? [
            {
              id: 'copy-path',
              label: 'Copy Document Path',
              icon: <Copy size={14} />,
              onSelect: copyPath
            }
          ]
        : []),
      {
        id: 'save-scratchpad',
        label: 'Save Scratchpad as Note',
        icon: <FilePlus2 size={14} />,
        disabled: scratchpad.trim().length === 0,
        onSelect: () => {
          if (scratchpad.trim().length > 0) {
            onCreateNoteFromScratchpad(scratchpad)
          }
        }
      },
      {
        id: 'clear-scratchpad',
        label: 'Clear Scratchpad',
        icon: <Trash2 size={14} />,
        danger: true,
        disabled: scratchpad.length === 0,
        onSelect: () => setScratchpad('')
      },
      { type: 'separator', id: 'sep-appearance' },
      {
        type: 'submenu',
        id: 'shadow-preset',
        label: 'Panel Shadow',
        items: (['none', 'sm', 'md', 'lg'] as const).map((level) => ({
          id: `shadow-${level}`,
          label: `${level.toUpperCase()}${shadow === level ? ' ✓' : ''}`,
          onSelect: () => setShadow(level)
        }))
      },
      {
        id: 'toggle-maximize',
        label: maximized ? 'Restore Size' : 'Maximize Inspector',
        icon: maximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />,
        onSelect: () => setMaximized((prev) => !prev)
      },
      { type: 'separator', id: 'sep-close' },
      {
        id: 'close-inspector',
        label: 'Close Inspector',
        icon: <X size={14} />,
        onSelect: onClose
      }
    ],
    [activePath, copyPath, maximized, onClose, onCreateNoteFromScratchpad, scratchpad, shadow]
  )

  const scratchpadWords = useMemo(() => {
    const trimmed = scratchpad.trim()
    return trimmed ? trimmed.split(/\s+/).length : 0
  }, [scratchpad])

  return (
    <Content
      surface="default"
      padding="md"
      radius="md"
      shadow={shadow}
      bordered
      scrollable
      scrollShadow
      resizable={['left']}
      defaultWidth={296}
      minWidth={236}
      maxResizeWidth={480}
      maximizable
      maximized={maximized}
      onMaximizedChange={setMaximized}
      contextMenuItems={contextMenuItems}
      onFileDrop={onImportFiles}
      className="h-full"
      header={
        <div className="flex w-full min-w-0 items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-kumi-fg">Inspector</div>
            <div className="truncate text-[10.5px] text-kumi-fg-muted">
              Right-click for actions · drag left edge
            </div>
          </div>
          <InspectorHeaderControls onClose={onClose} />
        </div>
      }
      footer={
        <div className="flex w-full items-center justify-between gap-2 text-[11px] text-kumi-fg-muted">
          <span>
            {scratchpadWords} {scratchpadWords === 1 ? 'word' : 'words'}
          </span>
          <button
            type="button"
            disabled={scratchpad.trim().length === 0}
            onClick={() => onCreateNoteFromScratchpad(scratchpad)}
            className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FilePlus2 size={11} aria-hidden="true" />
            <span>Save as Note</span>
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <section className="space-y-2">
          <div className="text-[11px] font-semibold tracking-wide text-kumi-fg-muted uppercase">
            Active Document
          </div>
          {activeFile ? (
            <div className="space-y-2.5 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/60 p-3">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-kumi-fg">{activeFile.name}</div>
                <div className="mt-0.5 truncate text-[11px] text-kumi-fg-muted">{activePath}</div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 py-1.5">
                  <div className="text-[10px] text-kumi-fg-muted">Format</div>
                  <div className="mt-0.5 font-mono font-medium text-kumi-fg uppercase">
                    {activeFile.extension}
                  </div>
                </div>
                <div className="rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 py-1.5">
                  <div className="text-[10px] text-kumi-fg-muted">
                    {activeNoteWordCount !== null ? 'Words' : 'Mode'}
                  </div>
                  <div className="mt-0.5 font-medium text-kumi-fg">
                    {activeNoteWordCount !== null
                      ? activeNoteWordCount
                      : activeFile.editable
                        ? 'Editable'
                        : 'Read-only'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => onToggleStar(activeFile.id)}
                  className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
                >
                  <Star
                    size={12}
                    className={isStarred ? 'text-kumi-warning' : 'text-kumi-fg-muted'}
                    fill={isStarred ? 'currentColor' : 'none'}
                  />
                  <span>{isStarred ? 'Starred' : 'Star'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSplitToSide(activeFile.id)}
                  className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
                >
                  <Columns2 size={12} className="text-kumi-fg-muted" />
                  <span>Split</span>
                </button>
                <button
                  type="button"
                  onClick={copyPath}
                  className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
                >
                  {copiedPath ? (
                    <Check size={12} className="text-kumi-success" />
                  ) : (
                    <Copy size={12} className="text-kumi-fg-muted" />
                  )}
                  <span>{copiedPath ? 'Copied' : 'Path'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadFile(activeFile)}
                  className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
                >
                  <Download size={12} className="text-kumi-fg-muted" />
                  <span>Save</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-kumi-md border border-dashed border-kumi-border px-3 py-4 text-center text-xs text-kumi-fg-muted">
              No active document selected.
            </div>
          )}
        </section>

        <section className="flex flex-1 flex-col space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wide text-kumi-fg-muted uppercase">
              Scratchpad
            </span>
            <span className="text-[10.5px] text-kumi-fg-muted">Auto-saved</span>
          </div>
          <textarea
            value={scratchpad}
            onChange={(event) => setScratchpad(event.target.value)}
            aria-label="Workspace scratchpad"
            placeholder="Write quick notes here…"
            rows={12}
            className="min-h-[220px] w-full resize-none rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-2.5 font-mono text-xs leading-relaxed text-kumi-fg outline-none transition-[background-color,border-color,box-shadow] duration-150 placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-border-strong focus:bg-kumi-bg focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-accent)_10%,transparent)]"
          />
        </section>
      </div>
    </Content>
  )
}
