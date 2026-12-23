// Keyboard-first Quick Open & Command Palette (Cmd/Ctrl+K) for files and real workspace actions (playground-only).
import {
  Columns2,
  CornerDownLeft,
  FilePlus2,
  Layers,
  LayoutPanelLeft,
  Merge,
  Moon,
  PanelLeft,
  PanelRight,
  Search,
  Settings,
  Sun,
  Upload
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { getFolderLabel, renderWorkspaceFileIcon, type WorkspaceFile } from './workspaceFiles.js'

export interface CommandPaletteProps {
  readonly open: boolean
  readonly files: readonly WorkspaceFile[]
  readonly paneCount: number
  readonly isGrouped: boolean
  readonly inspectorOpen: boolean
  readonly resolvedTheme: 'light' | 'dark'
  readonly workbenchLayout: 'tabbed' | 'sidebar'
  readonly onClose: () => void
  readonly onOpenFile: (fileId: string) => void
  readonly onOpenFileToSide: (fileId: string) => void
  readonly onNewNote: () => void
  readonly onImportFiles: () => void
  readonly onToggleSidebar: () => void
  readonly onToggleInspector: () => void
  readonly onSplitRight: () => void
  readonly onToggleGroupedMode: () => void
  readonly onMergePanes: () => void
  readonly onToggleWorkbenchLayout: () => void
  readonly onToggleTheme: () => void
  readonly onOpenSettings: () => void
}

type PaletteEntry =
  | {
      readonly kind: 'file'
      readonly id: string
      readonly file: WorkspaceFile
      readonly title: string
      readonly subtitle: string
      readonly icon: ReactNode
      readonly keywords: string
    }
  | {
      readonly kind: 'command'
      readonly id: string
      readonly title: string
      readonly subtitle: string
      readonly shortcut?: string
      readonly icon: ReactNode
      readonly keywords: string
      readonly run: () => void
    }

function matchesFuzzy(haystack: string, query: string): boolean {
  if (!query) return true
  const lower = haystack.toLowerCase()
  if (lower.includes(query)) return true
  let pos = 0
  for (const ch of query) {
    const idx = lower.indexOf(ch, pos)
    if (idx === -1) return false
    pos = idx + 1
  }
  return true
}

export function CommandPalette({
  open,
  files,
  paneCount,
  isGrouped,
  inspectorOpen,
  resolvedTheme,
  workbenchLayout,
  onClose,
  onOpenFile,
  onOpenFileToSide,
  onNewNote,
  onImportFiles,
  onToggleSidebar,
  onToggleInspector,
  onSplitRight,
  onToggleGroupedMode,
  onMergePanes,
  onToggleWorkbenchLayout,
  onToggleTheme,
  onOpenSettings
}: CommandPaletteProps): ReactNode {
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setSelectedIndex(0)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
  }, [open])

  const entries = useMemo<readonly PaletteEntry[]>(() => {
    const fileEntries: PaletteEntry[] = files.map((file) => ({
      kind: 'file',
      id: `file:${file.id}`,
      file,
      title: file.name,
      subtitle: getFolderLabel(file.folder),
      icon: renderWorkspaceFileIcon(file.extension, file.editable, 14),
      keywords: `${file.name} ${file.folder} ${file.extension}`
    }))

    const commandEntries: PaletteEntry[] = [
      {
        kind: 'command',
        id: 'cmd:new-note',
        title: 'New Note',
        subtitle: 'Create a Markdown note in Notes/',
        icon: <FilePlus2 size={14} />,
        keywords: 'new note markdown create document',
        run: onNewNote
      },
      {
        kind: 'command',
        id: 'cmd:import-files',
        title: 'Import Local Files…',
        subtitle: 'Open PDF, PPTX, XLSX, DOCX, Markdown, CSV, or ZIP from your device',
        icon: <Upload size={14} />,
        keywords: 'import open upload local file pdf docx xlsx pptx',
        run: onImportFiles
      },
      {
        kind: 'command',
        id: 'cmd:toggle-sidebar',
        title: 'Toggle Sidebar',
        subtitle: 'Show or hide the workspace sidebar',
        shortcut: '⌘B',
        icon: <PanelLeft size={14} />,
        keywords: 'toggle sidebar explorer drawer panel',
        run: onToggleSidebar
      },
      {
        kind: 'command',
        id: 'cmd:toggle-inspector',
        title: inspectorOpen ? 'Hide Inspector & Scratchpad' : 'Show Inspector & Scratchpad',
        subtitle: 'Open the resizable right-hand Content inspector with context menu & scratchpad',
        icon: <PanelRight size={14} />,
        keywords: 'inspector scratchpad content aside right drawer resize context menu',
        run: onToggleInspector
      },
      {
        kind: 'command',
        id: 'cmd:split-right',
        title: 'Split Pane Right',
        subtitle: 'Open a side-by-side split pane',
        shortcut: '⌘\\',
        icon: <Columns2 size={14} />,
        keywords: 'split pane right side by side compare',
        run: onSplitRight
      },
      {
        kind: 'command',
        id: 'cmd:toggle-grouped',
        title: isGrouped ? 'Ungroup Panes to Split View' : 'Switch to Grouped Panes Mode',
        subtitle: isGrouped
          ? 'Expand stacked grouped panels back into side-by-side split panes'
          : 'Stack panes into a single PanelGroup grouped tab container',
        icon: <Layers size={14} />,
        keywords: 'grouped group stack ungroup panel mode split tabs',
        run: onToggleGroupedMode
      },
      ...(paneCount > 1 || isGrouped
        ? [
            {
              kind: 'command' as const,
              id: 'cmd:merge-panes',
              title: 'Merge All Panes',
              subtitle: 'Consolidate all open tabs back into a single pane',
              icon: <Merge size={14} />,
              keywords: 'merge panes single unsplit consolidate',
              run: onMergePanes
            }
          ]
        : []),
      {
        kind: 'command',
        id: 'cmd:toggle-layout',
        title:
          workbenchLayout === 'tabbed'
            ? 'Switch to Sidebar Navigation Shell'
            : 'Switch to Top Tabs Shell',
        subtitle: 'Toggle between top-tabbed and vertical-sidebar window layouts',
        icon: <LayoutPanelLeft size={14} />,
        keywords: 'switch layout top tabs sidebar navigation shell workbench',
        run: onToggleWorkbenchLayout
      },
      {
        kind: 'command',
        id: 'cmd:toggle-theme',
        title: resolvedTheme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme',
        subtitle: 'Toggle workspace light and dark appearance',
        icon: resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />,
        keywords: 'theme dark light appearance color mode',
        run: onToggleTheme
      },
      {
        kind: 'command',
        id: 'cmd:settings',
        title: 'Open Settings',
        subtitle: 'Configure appearance, workspace layout, tabs, and shortcuts',
        shortcut: '⌘,',
        icon: <Settings size={14} />,
        keywords: 'settings preferences configuration options',
        run: onOpenSettings
      }
    ]

    const normalized = query.trim().toLowerCase()
    if (!normalized) {
      return [...fileEntries, ...commandEntries]
    }
    const isCommandMode = normalized.startsWith('>')
    const effectiveQuery = isCommandMode ? normalized.slice(1).trim() : normalized
    const pool = isCommandMode ? commandEntries : [...fileEntries, ...commandEntries]
    return pool.filter((entry) => matchesFuzzy(`${entry.title} ${entry.keywords}`, effectiveQuery))
  }, [
    files,
    inspectorOpen,
    isGrouped,
    onImportFiles,
    onMergePanes,
    onNewNote,
    onOpenSettings,
    onSplitRight,
    onToggleGroupedMode,
    onToggleInspector,
    onToggleSidebar,
    onToggleTheme,
    onToggleWorkbenchLayout,
    paneCount,
    query,
    resolvedTheme,
    workbenchLayout
  ])

  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  if (!open) return null

  const safeIndex = Math.min(selectedIndex, Math.max(0, entries.length - 1))

  const executeEntry = (entry: PaletteEntry | undefined, toSide = false) => {
    if (!entry) return
    onClose()
    if (entry.kind === 'file') {
      if (toSide) {
        onOpenFileToSide(entry.file.id)
      } else {
        onOpenFile(entry.file.id)
      }
    } else {
      entry.run()
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelectedIndex((prev) => (entries.length === 0 ? 0 : (prev + 1) % entries.length))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelectedIndex((prev) =>
        entries.length === 0 ? 0 : (prev - 1 + entries.length) % entries.length
      )
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      executeEntry(entries[safeIndex], event.metaKey || event.ctrlKey)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick Open and Commands"
      onKeyDown={handleKeyDown}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-[12vh] backdrop-blur-[2px]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-kumi-lg border border-kumi-border-strong bg-kumi-surface text-kumi-fg shadow-kumi-md"
      >
        <div className="flex items-center gap-2 border-b border-kumi-border px-3 py-2.5">
          <Search size={15} className="flex-shrink-0 text-kumi-fg-muted" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Open a file or type > for commands…"
            aria-label="Search files and commands"
            className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-kumi-fg outline-none placeholder:text-kumi-fg-muted"
          />
          <kbd className="rounded border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
            ESC
          </kbd>
        </div>

        <div
          role="listbox"
          aria-label="Results"
          className="max-h-[340px] overflow-y-auto overscroll-contain p-1.5"
        >
          {entries.length === 0 ? (
            <div className="py-10 text-center text-xs text-kumi-fg-muted">
              No matching files or commands
            </div>
          ) : (
            entries.map((entry, idx) => {
              const active = idx === safeIndex
              return (
                <div
                  key={entry.id}
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => executeEntry(entry, false)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-kumi-md px-2.5 py-2 text-xs transition-colors ${
                    active ? 'bg-kumi-surface-hover text-kumi-fg' : 'text-kumi-fg-muted'
                  }`}
                >
                  <span className="flex-shrink-0">{entry.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-kumi-fg">{entry.title}</div>
                    <div className="truncate text-[11px] text-kumi-fg-muted">{entry.subtitle}</div>
                  </div>
                  {entry.kind === 'file' ? (
                    <button
                      type="button"
                      title="Open to the Side (⌘↵)"
                      aria-label={`Open ${entry.title} to the side`}
                      onClick={(event) => {
                        event.stopPropagation()
                        executeEntry(entry, true)
                      }}
                      className="inline-flex h-6 items-center gap-1 rounded border border-kumi-border bg-kumi-surface px-1.5 text-[10px] font-medium text-kumi-fg-muted hover:text-kumi-fg"
                    >
                      <Columns2 size={11} />
                      <span>Side</span>
                    </button>
                  ) : entry.shortcut ? (
                    <kbd className="rounded border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                      {entry.shortcut}
                    </kbd>
                  ) : null}
                </div>
              )
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-kumi-border bg-kumi-surface-subtle/70 px-3 py-1.5 text-[10.5px] text-kumi-fg-muted">
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft size={11} aria-hidden="true" />
            <span>Open</span>
            <span className="mx-1">·</span>
            <span className="font-mono">⌘↵</span>
            <span>Open to the Side</span>
          </span>
          <span className="font-mono">↑↓ Navigate</span>
        </div>
      </div>
    </div>
  )
}
