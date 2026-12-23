// Real Workspace Inspector & Scratchpad drawer built on @jeryfan/kumi/content (resizable left edge, context menu, shadow, scrollShadow, maximizable, OS file drop).
import {
  Content,
  useContent,
  type ContentMenuItem,
  type ContentShadow
} from '@jeryfan/kumi/content'
import type { ViewerResource } from '@jeryfan/kumi/viewer'
import {
  Check,
  Copy,
  Download,
  FilePlus2,
  Maximize2,
  Minimize2,
  PictureInPicture2,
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
  readonly activeResource?: ViewerResource | null
  readonly activeNoteWordCount: number | null
  readonly isStarred: boolean
  readonly onToggleStar: (fileId: string) => void
  readonly onPopoutFile?: (fileId: string) => void
  readonly onPopoutResource?: (resource: ViewerResource) => void
  readonly onDownloadFile: (file: WorkspaceFile) => void
  readonly onDownloadResource?: (resource: ViewerResource) => void
  readonly onCreateNoteFromScratchpad: (content: string) => void
  readonly onImportFiles: (files: readonly File[]) => void
  readonly onClose: () => void
}

function deriveResourceExt(resource: ViewerResource): string {
  if (resource.extension) return resource.extension
  const dotIdx = resource.name.lastIndexOf('.')
  return dotIdx > 0 ? resource.name.slice(dotIdx + 1) : 'file'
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
  activeResource = null,
  activeNoteWordCount,
  isStarred,
  onToggleStar,
  onPopoutFile,
  onPopoutResource,
  onDownloadFile,
  onDownloadResource,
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

  const activePath = activeFile
    ? `${getFolderLabel(activeFile.folder)}/${activeFile.name}`
    : activeResource
      ? `Archive/${activeResource.name}`
      : null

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
      radius="lg"
      shadow={shadow}
      bordered
      scrollable
      scrollShadow
      resizable={['left']}
      defaultWidth={276}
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
            <div className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-kumi-fg">
              Inspector
            </div>
            <div className="truncate text-[11px] text-kumi-fg-muted/85">
              Right-click for actions · drag edge
            </div>
          </div>
          <InspectorHeaderControls onClose={onClose} />
        </div>
      }
      footer={
        <div className="flex w-full items-center justify-between gap-2 text-[11px] text-kumi-fg-muted">
          <span className="tabular-nums">
            {scratchpadWords} {scratchpadWords === 1 ? 'word' : 'words'}
          </span>
          <button
            type="button"
            disabled={scratchpad.trim().length === 0}
            onClick={() => onCreateNoteFromScratchpad(scratchpad)}
            className="inline-flex h-6 items-center gap-1 rounded-kumi-sm bg-kumi-surface-subtle px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FilePlus2 size={11} aria-hidden="true" />
            <span>Save as Note</span>
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <section className="space-y-2">
          <div className="text-[10.5px] font-semibold tracking-[0.06em] text-kumi-fg-muted/80 uppercase">
            Active Document
          </div>
          {activeFile ? (
            <div className="space-y-3 rounded-kumi-md bg-kumi-surface-subtle/80 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-kumi-fg">
                    {activeFile.name}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-kumi-fg-muted">{activePath}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleStar(activeFile.id)}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                  title={isStarred ? 'Remove star' : 'Star file'}
                  aria-label={isStarred ? 'Remove star' : 'Star file'}
                  aria-pressed={isStarred}
                >
                  <Star
                    size={13}
                    className={isStarred ? 'text-kumi-warning' : undefined}
                    fill={isStarred ? 'currentColor' : 'none'}
                  />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-kumi-border/80 pt-2.5 text-[11px]">
                <div>
                  <div className="text-[10px] text-kumi-fg-muted/85">Format</div>
                  <div className="mt-0.5 font-mono text-[11.5px] font-medium text-kumi-fg uppercase">
                    {activeFile.extension}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-kumi-fg-muted/85">
                    {activeNoteWordCount !== null ? 'Words' : 'Mode'}
                  </div>
                  <div className="mt-0.5 text-[11.5px] font-medium text-kumi-fg tabular-nums">
                    {activeNoteWordCount !== null
                      ? activeNoteWordCount
                      : activeFile.editable
                        ? 'Editable'
                        : 'Read-only'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                {onPopoutFile ? (
                  <button
                    type="button"
                    onClick={() => onPopoutFile(activeFile.id)}
                    className="inline-flex h-6 items-center justify-center gap-1 rounded-kumi-sm bg-kumi-surface px-1.5 text-[11px] font-medium text-kumi-fg shadow-kumi-sm transition-colors hover:bg-kumi-surface-hover"
                  >
                    <PictureInPicture2 size={11} className="shrink-0 text-kumi-ring" />
                    <span className="truncate">Pop-out</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={copyPath}
                  className="inline-flex h-6 items-center justify-center gap-1 rounded-kumi-sm bg-kumi-surface px-1.5 text-[11px] font-medium text-kumi-fg shadow-kumi-sm transition-colors hover:bg-kumi-surface-hover"
                >
                  {copiedPath ? (
                    <Check size={11} className="shrink-0 text-kumi-success" />
                  ) : (
                    <Copy size={11} className="shrink-0 text-kumi-fg-muted" />
                  )}
                  <span className="truncate">{copiedPath ? 'Copied' : 'Path'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadFile(activeFile)}
                  className="inline-flex h-6 items-center justify-center gap-1 rounded-kumi-sm bg-kumi-surface px-1.5 text-[11px] font-medium text-kumi-fg shadow-kumi-sm transition-colors hover:bg-kumi-surface-hover"
                >
                  <Download size={11} className="shrink-0 text-kumi-fg-muted" />
                  <span className="truncate">Save</span>
                </button>
              </div>
            </div>
          ) : activeResource ? (
            <div className="space-y-3 rounded-kumi-md bg-kumi-surface-subtle/80 p-3">
              <div className="min-w-0">
                <div className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-kumi-fg">
                  {activeResource.name}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-kumi-fg-muted">{activePath}</div>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-kumi-border/80 pt-2.5 text-[11px]">
                <div>
                  <div className="text-[10px] text-kumi-fg-muted/85">Format</div>
                  <div className="mt-0.5 font-mono text-[11.5px] font-medium text-kumi-fg uppercase">
                    {deriveResourceExt(activeResource)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-kumi-fg-muted/85">Source</div>
                  <div className="mt-0.5 text-[11.5px] font-medium text-kumi-fg">Archive Entry</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                {onPopoutResource ? (
                  <button
                    type="button"
                    onClick={() => onPopoutResource(activeResource)}
                    className="inline-flex h-6 items-center justify-center gap-1 rounded-kumi-sm bg-kumi-surface px-1.5 text-[11px] font-medium text-kumi-fg shadow-kumi-sm transition-colors hover:bg-kumi-surface-hover"
                  >
                    <PictureInPicture2 size={11} className="shrink-0 text-kumi-ring" />
                    <span className="truncate">Pop-out</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={copyPath}
                    className="inline-flex h-6 items-center justify-center gap-1 rounded-kumi-sm bg-kumi-surface px-1.5 text-[11px] font-medium text-kumi-fg shadow-kumi-sm transition-colors hover:bg-kumi-surface-hover"
                  >
                    {copiedPath ? (
                      <Check size={11} className="shrink-0 text-kumi-success" />
                    ) : (
                      <Copy size={11} className="shrink-0 text-kumi-fg-muted" />
                    )}
                    <span className="truncate">{copiedPath ? 'Copied' : 'Path'}</span>
                  </button>
                )}
                {onDownloadResource ? (
                  <button
                    type="button"
                    onClick={() => onDownloadResource(activeResource)}
                    className="inline-flex h-6 items-center justify-center gap-1 rounded-kumi-sm bg-kumi-surface px-1.5 text-[11px] font-medium text-kumi-fg shadow-kumi-sm transition-colors hover:bg-kumi-surface-hover"
                  >
                    <Download size={11} className="shrink-0 text-kumi-fg-muted" />
                    <span className="truncate">Save</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="rounded-kumi-md bg-kumi-surface-subtle/60 px-3 py-5 text-center text-xs text-kumi-fg-muted">
              No active document selected.
            </div>
          )}
        </section>

        <section className="flex flex-1 flex-col space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-semibold tracking-[0.06em] text-kumi-fg-muted/80 uppercase">
              Scratchpad
            </span>
            <span className="text-[10.5px] text-kumi-fg-muted/80">Auto-saved</span>
          </div>
          <textarea
            dir="auto"
            value={scratchpad}
            onChange={(event) => setScratchpad(event.target.value)}
            aria-label="Workspace scratchpad"
            placeholder="Write quick notes here…"
            rows={12}
            className="min-h-[220px] w-full resize-none rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/65 p-3 font-mono text-[11.5px] leading-relaxed text-kumi-fg outline-none transition-[background-color,border-color,box-shadow] duration-150 placeholder:text-kumi-fg-muted/80 hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:bg-kumi-surface focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
          />
        </section>
      </div>
    </Content>
  )
}
