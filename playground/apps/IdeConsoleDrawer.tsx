// Collapsible, top-resizable Code Studio Output Console backed by @jeryfan/kumi/content and @jeryfan/kumi/log-viewer displaying real execution stdout, stderr, and preview logs (playground-only).
import { Content } from '@jeryfan/kumi/content'
import { LogViewer, type LogEntry } from '@jeryfan/kumi/log-viewer'
import { CheckCircle2, Loader2, Play, Square, Terminal, X, XCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'

export type IdeConsoleRunStatus = 'idle' | 'running' | 'passed' | 'failed'

export interface IdeConsoleDrawerProps {
  readonly open: boolean
  readonly entries: readonly LogEntry[]
  readonly isRunning: boolean
  readonly activeTargetLabel?: string | null
  readonly lastRunStatus?: IdeConsoleRunStatus
  readonly lastDurationMs?: number | null
  readonly onRunActive: () => void
  readonly onStop?: () => void
  readonly onClear: () => void
  readonly onEntryClick?: (entry: LogEntry) => void
  readonly onClose: () => void
}

const CONSOLE_LABELS = {
  viewerLabel: 'Code Studio output console',
  emptyLogs: 'Run a file or open Live Preview to inspect stdout, stderr, and diagnostics.'
} as const

const CONSOLE_CLASS_NAMES = {
  viewport: 'pt-1'
} as const

export function IdeConsoleDrawer({
  open,
  entries,
  isRunning,
  activeTargetLabel,
  lastRunStatus = 'idle',
  lastDurationMs = null,
  onRunActive,
  onStop,
  onClear,
  onEntryClick,
  onClose
}: IdeConsoleDrawerProps): ReactNode {
  const [drawerHeight, setDrawerHeight] = useState(220)

  if (!open) return null

  return (
    <Content
      surface="default"
      shadow="none"
      padding="none"
      scrollable={false}
      resizable={['top']}
      height={drawerHeight}
      defaultHeight={220}
      minHeight={120}
      maxResizeHeight={420}
      onHeightChange={setDrawerHeight}
      className="w-full shrink-0 border-t border-kumi-border bg-kumi-surface"
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface-subtle/60 px-3">
          <div className="inline-flex min-w-0 items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-kumi-fg">
              <Terminal size={12} className="text-kumi-ring" aria-hidden="true" />
              <span>Output</span>
            </span>
            {activeTargetLabel ? (
              <span className="hidden max-w-[200px] truncate rounded-kumi-sm border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted sm:inline-block">
                {activeTargetLabel}
              </span>
            ) : null}
            {lastRunStatus === 'running' ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-kumi-ring/35 bg-kumi-ring/10 px-2 py-0.5 font-mono text-[10px] font-medium text-kumi-ring">
                <Loader2 size={10} className="animate-spin" aria-hidden="true" />
                <span>Running</span>
              </span>
            ) : lastRunStatus === 'passed' ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-kumi-success/35 bg-kumi-success/10 px-2 py-0.5 font-mono text-[10px] font-medium text-kumi-success">
                <CheckCircle2 size={10} aria-hidden="true" />
                <span>{lastDurationMs !== null ? `Exit 0 · ${lastDurationMs}ms` : 'Exit 0'}</span>
              </span>
            ) : lastRunStatus === 'failed' ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-kumi-danger/35 bg-kumi-danger/10 px-2 py-0.5 font-mono text-[10px] font-medium text-kumi-danger">
                <XCircle size={10} aria-hidden="true" />
                <span>{lastDurationMs !== null ? `Failed · ${lastDurationMs}ms` : 'Failed'}</span>
              </span>
            ) : null}
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={isRunning && onStop ? onStop : onRunActive}
              className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/60"
            >
              {isRunning ? (
                <>
                  <Square size={10} aria-hidden="true" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Play size={10} aria-hidden="true" />
                  <span>Run</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Hide Output Console"
              aria-label="Hide Output Console"
              className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/60"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          <LogViewer
            entries={entries}
            density="compact"
            onClear={onClear}
            onEntryClick={onEntryClick}
            labels={CONSOLE_LABELS}
            classNames={CONSOLE_CLASS_NAMES}
            aria-label="Code Studio Output Console"
            className="h-full w-full rounded-none border-0"
          />
        </div>
      </div>
    </Content>
  )
}
