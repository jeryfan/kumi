// Collapsible IDE Output Console powered by @jeryfan/kumi/log-viewer for Code Studio (playground-only).
import { LogViewer, type LogEntry } from '@jeryfan/kumi/log-viewer'
import { Play, Square, Terminal, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export interface IdeConsoleDrawerProps {
  readonly open: boolean
  readonly onClose: () => void
}

function createInitialIdeLogs(): readonly LogEntry[] {
  const sessionStart = Date.now() - 3600
  return [
    {
      id: 'ide-log-1',
      timestamp: sessionStart,
      level: 'info',
      source: 'pnpm',
      message: 'Running @jeryfan/kumi workspace verification pipeline (Node 22.14)'
    },
    {
      id: 'ide-log-2',
      timestamp: sessionStart + 210,
      level: 'info',
      source: 'boundaries',
      message: 'Scanned 156 code files and 24 stylesheets — 0 layer or primitive violations',
      durationMs: 210
    },
    {
      id: 'ide-log-3',
      timestamp: sessionStart + 620,
      level: 'debug',
      source: 'tsc',
      message: 'Composite project build: tsconfig.json, tsconfig.node.json, tsconfig.worker.json',
      durationMs: 410,
      details: {
        projects: ['tsconfig.json', 'tsconfig.node.json', 'tsconfig.worker.json'],
        strict: true,
        skipLibCheck: false
      }
    },
    {
      id: 'ide-log-4',
      timestamp: sessionStart + 1090,
      level: 'info',
      source: 'vite',
      message: 'Rolldown library build emitted 20 ESM entries with clean RSC directives',
      durationMs: 470,
      details: {
        entries: 20,
        kanbanGzip: '8.87 kB',
        dataGridGzip: '10.50 kB',
        treeViewGzip: '8.03 kB'
      }
    },
    {
      id: 'ide-log-5',
      timestamp: sessionStart + 1480,
      level: 'warn',
      source: 'verify-pack',
      message: 'Optional peer pdfjs-dist resolved in isolated sandbox only (0 core leaks)',
      durationMs: 390,
      details: {
        sandbox: 'optional-peer:pdf',
        peer: 'pdfjs-dist@^6.0.0',
        zeroPeerMatrix: 'Node16 / NodeNext / Bundler'
      }
    },
    {
      id: 'ide-log-6',
      timestamp: sessionStart + 1950,
      level: 'error',
      source: 'vitest',
      message: 'Retried flaky timer assertion in CanvasViewport zoom wheel test',
      count: 2,
      durationMs: 128,
      details: {
        file: 'src/components/canvas/Canvas.test.tsx',
        resolution: 'Passed on deterministic rAF flush (0 failed)'
      }
    },
    {
      id: 'ide-log-7',
      timestamp: sessionStart + 2810,
      level: 'success',
      source: 'vitest',
      message: '32 test files passed (420 tests) — coverage & cleanup gates green',
      durationMs: 860
    },
    {
      id: 'ide-log-8',
      timestamp: sessionStart + 3180,
      level: 'success',
      source: 'oxlint',
      message: '0 warnings, 0 errors across 218 files with 148 rules',
      durationMs: 370
    }
  ]
}

const STREAM_STEPS: readonly Omit<LogEntry, 'id' | 'timestamp'>[] = [
  {
    level: 'info',
    source: 'oxfmt',
    message: 'Checking formatting across src/, playground/, scripts/, docs/…',
    durationMs: 52
  },
  {
    level: 'debug',
    source: 'craft',
    message: 'AST guardrail scan: export-star: 0, unexplained-as: 0, silent-catch: 0',
    durationMs: 88,
    details: { scannedFiles: 162, violations: 0 }
  },
  {
    level: 'info',
    source: 'vite',
    message: 'Rebuilding dist/ ESM modules and source-free .d.ts declarations',
    durationMs: 384
  },
  {
    level: 'warn',
    source: 'bundle',
    message: 'Playground chunk vendor-pdf exceeds 400 kB (lazy-loaded on PDF open)',
    durationMs: 14,
    details: { chunk: 'vendor-pdf', raw: '442.85 kB', gzip: '133.18 kB', lazy: true }
  },
  {
    level: 'success',
    source: 'pipeline',
    message: 'Full check & multi-sandbox pack verification completed cleanly',
    durationMs: 1120
  }
]

export function IdeConsoleDrawer({ open, onClose }: IdeConsoleDrawerProps): ReactNode {
  const [entries, setEntries] = useState<readonly LogEntry[]>(createInitialIdeLogs)
  const [isStreaming, setIsStreaming] = useState(false)
  const runIdRef = useRef(1)
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([])

  const stopStream = useCallback(() => {
    for (const timer of timersRef.current) {
      clearTimeout(timer)
    }
    timersRef.current = []
    setIsStreaming(false)
  }, [])

  useEffect(() => stopStream, [stopStream])

  const handleRunChecks = useCallback(() => {
    stopStream()
    setIsStreaming(true)
    const batch = runIdRef.current
    runIdRef.current += 1
    const startedAt = Date.now()

    STREAM_STEPS.forEach((step, idx) => {
      const timer = setTimeout(() => {
        setEntries((prev) => [
          ...prev,
          {
            ...step,
            id: `ide-run-${batch}-${idx}`,
            timestamp: startedAt + idx * 450
          }
        ])
        if (idx === STREAM_STEPS.length - 1) {
          setIsStreaming(false)
          timersRef.current = []
        }
      }, idx * 420)
      timersRef.current.push(timer)
    })
  }, [stopStream])

  const toolbarStart = useMemo(
    () => (
      <span className="inline-flex items-center gap-1.5 pe-1 text-[11.5px] font-semibold text-kumi-fg">
        <Terminal size={12} className="text-kumi-ring" aria-hidden="true" />
        <span>Output</span>
      </span>
    ),
    []
  )

  const toolbarEnd = useMemo(
    () => (
      <div className="inline-flex items-center gap-1 ps-1">
        <button
          type="button"
          onClick={isStreaming ? stopStream : handleRunChecks}
          className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/60"
        >
          {isStreaming ? (
            <>
              <Square size={10} aria-hidden="true" />
              <span>Stop</span>
            </>
          ) : (
            <>
              <Play size={10} aria-hidden="true" />
              <span>Run checks</span>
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
    ),
    [handleRunChecks, isStreaming, onClose, stopStream]
  )

  return (
    <div
      hidden={!open}
      className={open ? 'h-[224px] shrink-0 border-t border-kumi-border bg-kumi-surface' : 'hidden'}
    >
      <LogViewer
        entries={entries}
        density="compact"
        toolbarStart={toolbarStart}
        toolbarEnd={toolbarEnd}
        onClear={() => setEntries([])}
        aria-label="IDE Output Console"
        className="h-full w-full"
      />
    </div>
  )
}
