// Studio Run Logs view powered by @jeryfan/kumi/filter-bar, @jeryfan/kumi/data-grid, floating 4-tab WorkflowRunPanel, and @jeryfan/kumi/trace-viewer.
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
  Laptop,
  Loader2,
  Play,
  RefreshCw,
  X
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { workflowRunToTraceSpans } from './traceUtils.js'

export interface WorkflowLogRow {
  readonly record: WorkflowRunRecord
  readonly source: 'cloud' | 'session'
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
      { value: 'cloud', label: 'Cloud Run' },
      { value: 'session', label: 'Local Session' }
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

function summarizeRunOutput(record: WorkflowRunRecord): string {
  if (record.error) return record.error
  if (record.outputs === undefined || record.outputs === null) return '—'
  if (typeof record.outputs === 'string') return record.outputs.slice(0, 120)
  try {
    return JSON.stringify(record.outputs).slice(0, 120)
  } catch {
    // Why: Guard non-serializable values in log table preview column.
    return String(record.outputs)
  }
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

  const columns = useMemo<readonly DataGridColumn<WorkflowLogRow>[]>(
    () => [
      {
        id: 'id',
        header: 'Run ID',
        width: 196,
        accessorFn: (row) => row.record.id,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <span className="truncate font-mono text-[11.5px] font-medium text-kumi-fg">
              {row.record.id}
            </span>
            <span
              title={row.source === 'cloud' ? 'Persisted in Cloud' : 'Local session run'}
              className="inline-flex shrink-0 items-center gap-0.5 rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[9.5px] text-kumi-fg-muted"
            >
              {row.source === 'cloud' ? <Cloud size={9.5} /> : <Laptop size={9.5} />}
              <span>{row.source === 'cloud' ? 'Cloud' : 'Local'}</span>
            </span>
          </div>
        )
      },
      {
        id: 'status',
        header: 'Status',
        width: 120,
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
          <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted">
            {row.record.mode === 'single-step'
              ? `Step: ${row.record.targetNodeTitle ?? row.record.targetNodeId ?? ''}`
              : 'Workflow'}
          </span>
        )
      },
      {
        id: 'startedAt',
        header: 'Started',
        width: 164,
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
        width: 96,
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
        width: 100,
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
        width: 90,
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
        cell: ({ row }) => (
          <span
            className={`block truncate font-mono text-[11px] ${
              row.record.error ? 'text-kumi-danger' : 'text-kumi-fg-muted'
            }`}
          >
            {summarizeRunOutput(row.record)}
          </span>
        )
      }
    ],
    []
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-kumi-bg p-3">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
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
            labels={{ searchPlaceholder: 'Search run ID, steps, outputs, errors…' }}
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

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <DataGrid
          rows={filteredRows}
          columns={columns}
          getRowId={(row) => row.record.id}
          loading={loading}
          toolbar={false}
          selectionMode="single"
          selectedRowIds={selectedRunId ? [selectedRunId] : []}
          onSelectedRowIdsChange={(ids) => setSelectedRunId(ids[0] ?? null)}
          onRowClick={(row) => setSelectedRunId(row.record.id)}
          defaultDensity="compact"
          striped
          labels={{
            emptyTitle: 'No workflow runs recorded yet',
            emptyDescription: isSignedIn
              ? 'Execute a Test Run to stream live traces and persist logs to Cloud.'
              : 'Execute a Test Run to capture live step traces in this session.'
          }}
          className="h-full border-0"
        />
      </div>

      {/* Floating Slide-Over Run Inspector with 4-Tab WorkflowRunPanel + TraceViewer */}
      {selectedRow ? (
        <div className="pointer-events-auto absolute inset-y-3 end-3 z-30 flex w-[460px] max-w-[calc(100%-24px)] flex-col">
          <WorkflowRunPanel
            key={selectedRow.record.id}
            mode={selectedRow.record.mode}
            appearance="floating"
            run={selectedRow.record}
            defaultActiveTab="tracing"
            onFocusNode={(nodeId) => onFocusNodeInCanvas(nodeId)}
            onRerunFromStep={(step) => onRerunFromStep(step, selectedRow.record)}
            renderPayload={renderRunPayload}
            renderTrace={(runRecord) => (
              <TraceViewer
                spans={workflowRunToTraceSpans(runRecord)}
                showMinimap={false}
                toolbar
                defaultTreeWidth={175}
                onSelectedSpanIdChange={(spanId) => {
                  const hit = runRecord.steps.find((s) => s.id === spanId)
                  if (hit) onFocusNodeInCanvas(hit.nodeId)
                }}
                className="h-80 rounded-kumi-md border border-kumi-border"
              />
            )}
            headerExtra={
              <button
                type="button"
                aria-label="Close run details"
                onClick={() => setSelectedRunId(null)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <X size={13} />
              </button>
            }
            className="h-full w-full"
          />
        </div>
      ) : null}
    </div>
  )
}
