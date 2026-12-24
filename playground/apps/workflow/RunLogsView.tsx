// Studio Run Logs view powered by @jeryfan/kumi/filter-bar, @jeryfan/kumi/data-grid, docked split WorkflowRunPanel, and spacious modal @jeryfan/kumi/trace-viewer.
import {
  WorkflowRunPanel,
  type WorkflowRunRecord,
  type WorkflowRunStep
} from '@jeryfan/kumi/canvas'
import { DataGrid, type DataGridColumn } from '@jeryfan/kumi/data-grid'
import {
  applyFilterBarRules,
  FilterBar,
  type FilterFacet,
  type FilterPreset,
  type FilterRule,
  type FilterSortOption,
  type FilterSortValue
} from '@jeryfan/kumi/filter-bar'
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import { TraceViewer } from '@jeryfan/kumi/trace-viewer'
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cloud,
  Crosshair,
  Laptop,
  Loader2,
  Maximize2,
  Play,
  RefreshCw,
  Server,
  X
} from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { workflowRunToTraceSpans } from './traceUtils.js'
import type { WorkflowRunOrigin } from './types.js'

export interface WorkflowLogRow {
  readonly record: WorkflowRunRecord
  readonly source: WorkflowRunOrigin
}

export interface RunLogsViewProps {
  readonly rows: readonly WorkflowLogRow[]
  readonly loading: boolean
  readonly isSignedIn: boolean
  readonly onRefresh: () => void
  readonly onRerunFromStep: (step: WorkflowRunStep, run: WorkflowRunRecord) => void
  readonly onFocusNodeInCanvas: (nodeId: string) => void
  readonly onRunNow: () => void
}

const LOG_FACETS: readonly FilterFacet[] = [
  {
    id: 'status',
    label: 'Status',
    kind: 'select',
    options: [
      { value: 'success', label: 'Succeeded' },
      { value: 'error', label: 'Failed' },
      { value: 'running', label: 'Running' },
      { value: 'aborted', label: 'Stopped' }
    ]
  },
  {
    id: 'mode',
    label: 'Mode',
    kind: 'select',
    options: [
      { value: 'workflow', label: 'Full Workflow' },
      { value: 'single-step', label: 'Single Step' }
    ]
  },
  {
    id: 'source',
    label: 'Origin',
    kind: 'select',
    options: [
      { value: 'cloud', label: 'Cloud (Persisted)' },
      { value: 'server', label: 'Server (Live)' },
      { value: 'local', label: 'Offline / Local' }
    ]
  }
]

const LOG_SORT_OPTIONS: readonly FilterSortOption[] = [
  { id: 'startedAt', label: 'Started', defaultDirection: 'desc' },
  { id: 'durationMs', label: 'Duration', defaultDirection: 'desc' },
  { id: 'totalTokens', label: 'Tokens', defaultDirection: 'desc' },
  { id: 'steps', label: 'Step Count', defaultDirection: 'desc' }
]

const LOG_PRESETS: readonly FilterPreset[] = [
  { id: 'all', label: 'All Runs', rules: [], sort: { field: 'startedAt', direction: 'desc' } },
  {
    id: 'failed',
    label: 'Failed Runs',
    rules: [{ id: 'p-err', facetId: 'status', operator: 'is', values: ['error'] }],
    sort: { field: 'startedAt', direction: 'desc' }
  },
  {
    id: 'slowest',
    label: 'Slowest First',
    rules: [],
    sort: { field: 'durationMs', direction: 'desc' }
  }
]

function formatRunTimestamp(raw?: string): string {
  if (!raw) return '—'
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

function cleanInlineText(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function formatReadableValue(value: unknown, depth = 0): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean' || typeof value === 'number') return String(value)
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return ''
    if (depth < 1 && (trimmed.startsWith('{') || trimmed.startsWith('['))) {
      try {
        const parsed: unknown = JSON.parse(trimmed)
        const formatted = formatReadableValue(parsed, depth + 1)
        if (formatted) return formatted
      } catch {
        // Why: Fall back to plain whitespace-normalized text when string is not valid JSON.
      }
    }
    return cleanInlineText(trimmed)
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '0 items'
    const first = formatReadableValue(value[0], depth + 1)
    return value.length === 1 ? first : `${first} (+${value.length - 1} more)`
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value)
    if (entries.length === 0) return '—'
    const preferredKeys = [
      'final_answer',
      'action_plan',
      'invoice_report',
      'dispatch_result',
      'answer',
      'text',
      'output',
      'summary',
      'message',
      'url',
      'status'
    ]
    const picked =
      preferredKeys
        .map((k) =>
          entries.find(([ek, ev]) => ek === k && ev !== undefined && ev !== null && ev !== '')
        )
        .find((pair) => pair !== undefined) ??
      entries.find(([, ev]) => ev !== undefined && ev !== null && ev !== '') ??
      entries[0]
    if (!picked) return '—'
    const [key, val] = picked
    const renderedVal = formatReadableValue(val, depth + 1)
    if (!renderedVal) return key
    return `${key}: ${renderedVal}`
  }
  return String(value)
}

function summarizeRunOutput(record: WorkflowRunRecord): string {
  if (record.error) {
    const cleanErr = cleanInlineText(record.error)
    return cleanErr.length > 120 ? `${cleanErr.slice(0, 119)}…` : cleanErr
  }
  if (record.outputs === undefined || record.outputs === null) return '—'
  const readable = formatReadableValue(record.outputs)
  if (!readable) return '—'
  return readable.length > 120 ? `${readable.slice(0, 119)}…` : readable
}

function renderRunPayload(payload: unknown): ReactNode {
  if (typeof payload === 'object' && payload !== null) {
    return (
      <JsonViewer
        value={payload}
        toolbar={false}
        defaultExpandDepth={2}
        className="max-h-56 border-0"
      />
    )
  }
  return (
    <pre className="m-0 overflow-auto bg-kumi-surface-subtle p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-kumi-fg">
      <code>{typeof payload === 'string' ? payload : String(payload ?? '')}</code>
    </pre>
  )
}

export function OriginBadge({ source }: { readonly source: WorkflowRunOrigin }): ReactNode {
  if (source === 'cloud') {
    return (
      <span
        title="Persisted in Cloud Firestore"
        className="inline-flex shrink-0 items-center gap-1 rounded bg-kumi-info/12 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-kumi-info"
      >
        <Cloud size={9.5} aria-hidden="true" />
        <span>Cloud</span>
      </span>
    )
  }
  if (source === 'server') {
    return (
      <span
        title="Live FastAPI server execution (sign in to persist to Cloud)"
        className="inline-flex shrink-0 items-center gap-1 rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-kumi-fg-muted"
      >
        <Server size={9.5} aria-hidden="true" />
        <span>Server</span>
      </span>
    )
  }
  return (
    <span
      title="Offline local fallback execution (FastAPI unreachable)"
      className="inline-flex shrink-0 items-center gap-1 rounded bg-kumi-warning/14 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-kumi-warning"
    >
      <Laptop size={9.5} aria-hidden="true" />
      <span>Offline / Local</span>
    </span>
  )
}

export function RunLogsView({
  rows,
  loading,
  isSignedIn,
  onRefresh,
  onRerunFromStep,
  onFocusNodeInCanvas,
  onRunNow
}: RunLogsViewProps): ReactNode {
  const [rules, setRules] = useState<readonly FilterRule[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [sort, setSort] = useState<FilterSortValue | null>({
    field: 'startedAt',
    direction: 'desc'
  })
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [waterfallModalOpen, setWaterfallModalOpen] = useState(false)
  const [activeTraceSpanId, setActiveTraceSpanId] = useState<string | null>(null)

  useEffect(() => {
    if (!waterfallModalOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setWaterfallModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [waterfallModalOpen])

  const filteredRows = useMemo(
    () =>
      applyFilterBarRules(
        rows,
        { rules, searchQuery, sort },
        {
          fields: {
            status: (row) => row.record.status,
            mode: (row) => row.record.mode,
            source: (row) => row.source
          },
          getSearchText: (row) => [
            row.record.id,
            row.record.status,
            row.record.mode,
            row.source,
            row.record.error,
            row.record.targetNodeTitle,
            summarizeRunOutput(row.record),
            ...row.record.steps.map((s) => s.title)
          ],
          getSortValue: (row, field) => {
            if (field === 'durationMs') return row.record.durationMs ?? 0
            if (field === 'totalTokens') return row.record.totalTokens ?? 0
            if (field === 'steps') return row.record.steps.length
            return row.record.startedAt ?? ''
          }
        }
      ),
    [rows, rules, searchQuery, sort]
  )

  const selectedRow = useMemo(
    () =>
      selectedRunId
        ? (filteredRows.find((r) => r.record.id === selectedRunId) ??
          rows.find((r) => r.record.id === selectedRunId) ??
          null)
        : null,
    [filteredRows, rows, selectedRunId]
  )

  const selectedTraceSpans = useMemo(
    () => (selectedRow && waterfallModalOpen ? workflowRunToTraceSpans(selectedRow.record) : []),
    [selectedRow, waterfallModalOpen]
  )

  const activeTraceStep = useMemo(
    () =>
      selectedRow && activeTraceSpanId
        ? (selectedRow.record.steps.find((s) => s.id === activeTraceSpanId) ?? null)
        : null,
    [selectedRow, activeTraceSpanId]
  )

  const columns = useMemo<readonly DataGridColumn<WorkflowLogRow>[]>(
    () => [
      {
        id: 'id',
        header: 'Run ID',
        width: 224,
        accessorFn: (row) => row.record.id,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <span
              title={row.record.id}
              className="truncate font-mono text-[11.5px] font-medium text-kumi-fg"
            >
              {row.record.id}
            </span>
            <OriginBadge source={row.source} />
          </div>
        )
      },
      {
        id: 'status',
        header: 'Status',
        width: 118,
        accessorFn: (row) => row.record.status,
        cell: ({ row }) => {
          const st = row.record.status
          const badgeClass =
            st === 'success'
              ? 'bg-kumi-success/12 text-kumi-success border-kumi-success/30'
              : st === 'error'
                ? 'bg-kumi-danger/12 text-kumi-danger border-kumi-danger/30'
                : st === 'running'
                  ? 'bg-kumi-info/12 text-kumi-info border-kumi-info/30'
                  : 'bg-kumi-surface-subtle text-kumi-fg-muted border-kumi-border'
          return (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${badgeClass}`}
            >
              {st === 'success' ? (
                <CheckCircle2 size={11} />
              ) : st === 'error' ? (
                <AlertCircle size={11} />
              ) : st === 'running' ? (
                <Loader2 size={11} className="animate-spin" />
              ) : (
                <Clock size={11} />
              )}
              <span>
                {st === 'success'
                  ? 'Succeeded'
                  : st === 'error'
                    ? 'Failed'
                    : st === 'running'
                      ? 'Running'
                      : 'Stopped'}
              </span>
            </span>
          )
        }
      },
      {
        id: 'mode',
        header: 'Mode',
        width: 124,
        accessorFn: (row) => row.record.mode,
        cell: ({ row }) => (
          <span className="truncate rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted">
            {row.record.mode === 'single-step'
              ? `Step: ${row.record.targetNodeTitle ?? row.record.targetNodeId ?? ''}`
              : 'Workflow'}
          </span>
        )
      },
      {
        id: 'startedAt',
        header: 'Started',
        width: 158,
        accessorFn: (row) => row.record.startedAt ?? '',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-kumi-fg-muted">
            {formatRunTimestamp(row.record.startedAt)}
          </span>
        )
      },
      {
        id: 'durationMs',
        header: 'Duration',
        width: 90,
        numeric: true,
        align: 'end',
        accessorFn: (row) => row.record.durationMs ?? 0,
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-kumi-fg">
            {row.record.durationMs !== undefined ? `${row.record.durationMs}ms` : '—'}
          </span>
        )
      },
      {
        id: 'steps',
        header: 'Steps',
        width: 92,
        numeric: true,
        align: 'end',
        accessorFn: (row) => row.record.steps.length,
        cell: ({ row }) => {
          const ok = row.record.steps.filter((s) => s.status === 'success').length
          const err = row.record.steps.filter((s) => s.status === 'error').length
          return (
            <span className="font-mono text-[11px] text-kumi-fg-muted">
              {ok}/{row.record.steps.length}
              {err > 0 ? <span className="ms-1 text-kumi-danger">({err} err)</span> : null}
            </span>
          )
        }
      },
      {
        id: 'tokens',
        header: 'Tokens',
        width: 84,
        numeric: true,
        align: 'end',
        accessorFn: (row) => row.record.totalTokens ?? 0,
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-kumi-fg-muted">
            {row.record.totalTokens !== undefined
              ? row.record.totalTokens.toLocaleString('en-US')
              : '—'}
          </span>
        )
      },
      {
        id: 'summary',
        header: 'Output / Error',
        width: 300,
        accessorFn: (row) => summarizeRunOutput(row.record),
        cell: ({ row }) => {
          const text = summarizeRunOutput(row.record)
          return (
            <span
              title={text}
              className={`block truncate text-[11.5px] ${
                row.record.error ? 'font-medium text-kumi-danger' : 'text-kumi-fg-muted'
              }`}
            >
              {text}
            </span>
          )
        }
      }
    ],
    []
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-kumi-bg p-3">
      {/* Unobstructed Top FilterBar */}
      <div className="mb-2.5 flex flex-shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <FilterBar
            facets={LOG_FACETS}
            rules={rules}
            onRulesChange={setRules}
            searchable
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            sortOptions={LOG_SORT_OPTIONS}
            sort={sort}
            onSortChange={setSort}
            presets={LOG_PRESETS}
            resultCount={filteredRows.length}
            totalCount={rows.length}
            density="compact"
            labels={{ searchPlaceholder: 'Search runs, steps, errors…' }}
            trailingSlot={
              <div className="flex items-center gap-1.5">
                {isSignedIn ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={onRefresh}
                    className="inline-flex h-7 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover disabled:opacity-50"
                  >
                    <RefreshCw size={11.5} className={loading ? 'animate-spin' : undefined} />
                    <span>Refresh</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onRunNow}
                  className="inline-flex h-7 items-center gap-1 rounded-kumi-md bg-kumi-accent px-2.5 text-[11px] font-semibold text-kumi-accent-fg hover:opacity-90"
                >
                  <Play size={10.5} fill="currentColor" />
                  <span>New Test Run</span>
                </button>
              </div>
            }
          />
        </div>
      </div>

      {/* Main Split Stage: DataGrid + Docked Run Inspector (Never overlaps FilterBar) */}
      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
        <div className="min-w-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
          <DataGrid
            rows={filteredRows}
            columns={columns}
            getRowId={(row) => row.record.id}
            loading={loading}
            toolbar={false}
            selectionMode="single"
            selectedRowIds={selectedRunId ? [selectedRunId] : []}
            onSelectedRowIdsChange={(ids) => {
              const next = ids[0] ?? null
              setSelectedRunId(next)
              if (!next) setWaterfallModalOpen(false)
            }}
            onRowClick={(row) => setSelectedRunId(row.record.id)}
            defaultDensity="compact"
            striped
            labels={{
              emptyTitle: 'No workflow runs recorded yet',
              emptyDescription: isSignedIn
                ? 'Execute a Test Run to stream live traces and persist logs to Cloud.'
                : 'Execute a Test Run to capture live step traces for this workflow.'
            }}
            className="h-full border-0"
          />
        </div>

        {selectedRow ? (
          <div className="flex w-[440px] max-w-[46%] shrink-0 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border-strong bg-kumi-surface shadow-sm">
            <WorkflowRunPanel
              key={selectedRow.record.id}
              mode={selectedRow.record.mode}
              appearance="docked"
              run={selectedRow.record}
              defaultActiveTab="tracing"
              onFocusNode={(nodeId) => onFocusNodeInCanvas(nodeId)}
              onRerunFromStep={(step) => onRerunFromStep(step, selectedRow.record)}
              renderPayload={renderRunPayload}
              headerExtra={
                <div className="flex items-center gap-1">
                  <OriginBadge source={selectedRow.source} />
                  <button
                    type="button"
                    title="Inspect Full Trace Waterfall"
                    onClick={() => setWaterfallModalOpen(true)}
                    className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 text-[10.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring hover:text-kumi-ring"
                  >
                    <Maximize2 size={10.5} aria-hidden="true" />
                    <span>Full Waterfall</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Close run details"
                    onClick={() => {
                      setSelectedRunId(null)
                      setWaterfallModalOpen(false)
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                  >
                    <X size={13} />
                  </button>
                </div>
              }
              className="h-full w-full border-0"
            />
          </div>
        ) : null}
      </div>

      {/* Spacious Trace Waterfall Modal where TraceViewer has full timeline & detail room */}
      {selectedRow && waterfallModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Trace Waterfall for ${selectedRow.record.id}`}
          onClick={() => setWaterfallModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="flex h-[80vh] w-[92vw] max-w-5xl flex-col overflow-hidden rounded-xl border border-kumi-border-strong bg-kumi-surface shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-kumi-border px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-mono text-[12.5px] font-semibold text-kumi-fg">
                  {selectedRow.record.id}
                </span>
                <OriginBadge source={selectedRow.source} />
                {selectedRow.record.durationMs !== undefined ? (
                  <span className="font-mono text-[11px] text-kumi-fg-muted">
                    {selectedRow.record.durationMs}ms
                  </span>
                ) : null}
                {selectedRow.record.totalTokens !== undefined ? (
                  <span className="font-mono text-[11px] text-kumi-fg-muted">
                    · {selectedRow.record.totalTokens.toLocaleString('en-US')} tokens
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5">
                {activeTraceStep ? (
                  <button
                    type="button"
                    onClick={() => {
                      setWaterfallModalOpen(false)
                      onFocusNodeInCanvas(activeTraceStep.nodeId)
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle px-2.5 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring hover:text-kumi-ring"
                  >
                    <Crosshair size={11.5} aria-hidden="true" />
                    <span>Locate {activeTraceStep.title}</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label="Close trace waterfall"
                  onClick={() => setWaterfallModalOpen(false)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <TraceViewer
                spans={selectedTraceSpans}
                showMinimap
                toolbar
                defaultTreeWidth={240}
                selectedSpanId={activeTraceSpanId}
                onSelectedSpanIdChange={(spanId) => setActiveTraceSpanId(spanId)}
                className="h-full border-0"
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
