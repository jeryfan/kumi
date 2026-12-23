// Route #/data: Operations Grid — virtualized 1,000-row service & release operations console powered by @jeryfan/kumi/data-grid (playground-only).
import { DataGrid, type DataGridColumn } from '@jeryfan/kumi/data-grid'
import {
  Activity,
  Check,
  CheckCircle2,
  Download,
  RefreshCw,
  Server,
  ShieldAlert,
  Table2
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'

type ServiceEnv = 'prod' | 'staging' | 'canary'
type ServiceStatus = 'Healthy' | 'Degraded' | 'Incident'
type StatusFilter = 'All' | ServiceStatus

interface ServiceRecord {
  readonly id: string
  readonly service: string
  readonly env: ServiceEnv
  readonly status: ServiceStatus
  readonly region: string
  readonly p99Ms: number
  readonly errorRate: number
  readonly uptime: number
  readonly owner: string
  readonly version: string
  readonly monthlyCost: number
  readonly deployedAt: string
  readonly reviewed: boolean
  readonly replicas: string
  readonly cpuPct: number
  readonly memPct: number
  readonly commitSha: string
  readonly incidentNote: string
}

const SERVICE_PREFIXES = [
  'edge-gateway',
  'billing-ledger',
  'vector-index',
  'auth-session',
  'event-ingest',
  'media-transcoder',
  'search-ranker',
  'workflow-runner',
  'webhook-relay',
  'metric-rollup',
  'policy-engine',
  'artifact-store',
  'token-broker',
  'trace-collector',
  'catalog-sync',
  'notify-dispatch',
  'quota-guard',
  'feature-eval',
  'schema-registry',
  'audit-stream'
] as const

const REGIONS = [
  'us-east-1',
  'us-west-2',
  'eu-central-1',
  'ap-northeast-1',
  'ap-southeast-1'
] as const

const OWNERS = [
  'Maya Lin',
  'Kenji Sato',
  'Elena Vance',
  'Devon Brooks',
  'Priya Nair',
  'Tomas Novak',
  'Sora Chen',
  'Liam Park'
] as const

const ENVS: readonly ServiceEnv[] = ['prod', 'prod', 'prod', 'staging', 'canary']

const INCIDENT_NOTES = [
  'Elevated p99 tail latency on connection pool checkout; autoscaler adding 4 pods.',
  'Upstream TLS handshake retries spiked after certificate rotation in eu-central-1.',
  'Cache miss ratio climbed to 28% following cold shard rebalance; draining legacy replica.',
  'Rate-limiter burst window triggered 429s on partner webhook fan-out.'
] as const

function generateInitialServices(count: number): readonly ServiceRecord[] {
  const rows: ServiceRecord[] = []
  let seed = 42197
  const nextRand = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }

  for (let i = 0; i < count; i += 1) {
    const prefix = SERVICE_PREFIXES[i % SERVICE_PREFIXES.length] ?? 'edge-gateway'
    const shard = Math.floor(i / SERVICE_PREFIXES.length) + 1
    const region = REGIONS[Math.floor(nextRand() * REGIONS.length)] ?? 'us-east-1'
    const env = ENVS[Math.floor(nextRand() * ENVS.length)] ?? 'prod'
    const statusRoll = nextRand()
    const status: ServiceStatus =
      statusRoll > 0.96 ? 'Incident' : statusRoll > 0.85 ? 'Degraded' : 'Healthy'

    const baseLatency =
      status === 'Incident'
        ? 310 + Math.round(nextRand() * 480)
        : status === 'Degraded'
          ? 125 + Math.round(nextRand() * 160)
          : 14 + Math.round(nextRand() * 78)

    const errorRate =
      status === 'Incident'
        ? Number((2.1 + nextRand() * 5.8).toFixed(2))
        : status === 'Degraded'
          ? Number((0.45 + nextRand() * 1.4).toFixed(2))
          : Number((nextRand() * 0.14).toFixed(2))

    const uptime =
      status === 'Incident'
        ? Number((97.4 + nextRand() * 1.5).toFixed(2))
        : status === 'Degraded'
          ? Number((99.1 + nextRand() * 0.65).toFixed(2))
          : Number((99.9 + nextRand() * 0.09).toFixed(2))

    const owner = OWNERS[Math.floor(nextRand() * OWNERS.length)] ?? 'Maya Lin'
    const major = 1 + (i % 5)
    const minor = Math.floor(nextRand() * 24)
    const patch = Math.floor(nextRand() * 12)
    const monthlyCost = 380 + Math.round(nextRand() * 14200)
    const day = 10 + (i % 14)
    const hour = String(Math.floor(nextRand() * 24)).padStart(2, '0')
    const minute = String(Math.floor(nextRand() * 60)).padStart(2, '0')
    const readyPods = status === 'Incident' ? 6 : 8
    const totalPods = 8
    const cpuPct =
      status === 'Incident'
        ? 78 + Math.round(nextRand() * 18)
        : status === 'Degraded'
          ? 62 + Math.round(nextRand() * 20)
          : 22 + Math.round(nextRand() * 38)
    const memPct = 30 + Math.round(nextRand() * 52)
    const commitSha = (0x1000000 + Math.floor(nextRand() * 0xeffffff)).toString(16).slice(0, 7)
    const incidentNote =
      status === 'Healthy'
        ? 'All readiness probes passing within SLO budget; zero error-budget burn in last 24h.'
        : (INCIDENT_NOTES[i % INCIDENT_NOTES.length] ?? INCIDENT_NOTES[0])

    rows.push({
      id: `svc-${String(i + 1).padStart(4, '0')}`,
      service: `${prefix}-${String(shard).padStart(2, '0')}`,
      env,
      status,
      region,
      p99Ms: baseLatency,
      errorRate,
      uptime,
      owner,
      version: `v${major}.${minor}.${patch}`,
      monthlyCost,
      deployedAt: `2026-12-${String(day).padStart(2, '0')} ${hour}:${minute}`,
      reviewed: false,
      replicas: `${readyPods}/${totalPods}`,
      cpuPct,
      memPct,
      commitSha,
      incidentNote
    })
  }

  return rows
}

function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value)
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`
  }
  return str
}

function buildCsvContent(records: readonly ServiceRecord[]): string {
  const header = [
    'ID',
    'Service',
    'Environment',
    'Status',
    'Region',
    'p99 (ms)',
    'Error Rate (%)',
    'Uptime (%)',
    'Owner',
    'Version',
    'Monthly Cost (USD)',
    'Deployed At'
  ]
  const lines = [
    header.join(','),
    ...records.map((r) =>
      [
        r.id,
        r.service,
        r.env,
        r.status,
        r.region,
        r.p99Ms,
        r.errorRate,
        r.uptime,
        r.owner,
        r.version,
        r.monthlyCost,
        r.deployedAt
      ]
        .map(escapeCsvCell)
        .join(',')
    )
  ]
  return lines.join('\n')
}

function matchesSearchTokens(row: ServiceRecord, query: string): boolean {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0)
  if (tokens.length === 0) return true
  const haystack = [
    row.service,
    row.status,
    row.env,
    row.region,
    row.owner,
    row.version,
    row.deployedAt,
    String(row.p99Ms),
    String(row.errorRate),
    String(row.uptime),
    String(row.monthlyCost)
  ]
    .join(' ')
    .toLowerCase()
  return tokens.every((token) => haystack.includes(token))
}

function statusPillClasses(status: ServiceStatus): string {
  if (status === 'Incident') {
    return 'border-kumi-danger/30 bg-kumi-danger/12 text-kumi-danger'
  }
  if (status === 'Degraded') {
    return 'border-kumi-warning/35 bg-kumi-warning/12 text-kumi-warning'
  }
  return 'border-kumi-success/30 bg-kumi-success/12 text-kumi-success'
}

function statusDotClasses(status: ServiceStatus): string {
  if (status === 'Incident') return 'bg-kumi-danger'
  if (status === 'Degraded') return 'bg-kumi-warning'
  return 'bg-kumi-success'
}

export function DataGridApp(): ReactNode {
  const [services, setServices] = useState<readonly ServiceRecord[]>(() =>
    generateInitialServices(1000)
  )
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedRowIds, setSelectedRowIds] = useState<readonly string[]>([])
  const [exportNotice, setExportNotice] = useState<string | null>(null)
  const exportNoticeTimerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (exportNoticeTimerRef.current !== null) {
        window.clearTimeout(exportNoticeTimerRef.current)
      }
    },
    []
  )

  const counts = useMemo(() => {
    let healthy = 0
    let degraded = 0
    let incident = 0
    for (const row of services) {
      if (row.status === 'Healthy') healthy += 1
      else if (row.status === 'Degraded') degraded += 1
      else incident += 1
    }
    return { all: services.length, healthy, degraded, incident }
  }, [services])

  const filteredServices = useMemo(() => {
    if (statusFilter === 'All') return services
    return services.filter((row) => row.status === statusFilter)
  }, [services, statusFilter])

  const exportableVisibleRows = useMemo(
    () =>
      searchQuery.trim().length === 0
        ? filteredServices
        : filteredServices.filter((row) => matchesSearchTokens(row, searchQuery)),
    [filteredServices, searchQuery]
  )

  const handleStatusFilterChange = useCallback(
    (nextFilter: StatusFilter) => {
      setStatusFilter(nextFilter)
      if (selectedRowIds.length > 0 && nextFilter !== 'All') {
        const nextAllowed = new Set(
          services.filter((row) => row.status === nextFilter).map((row) => row.id)
        )
        setSelectedRowIds((prev) => prev.filter((id) => nextAllowed.has(id)))
      }
    },
    [selectedRowIds.length, services]
  )

  const handleCellCommit = useCallback(
    (row: ServiceRecord, columnId: string, nextValue: string) => {
      const trimmed = nextValue.trim()
      if (!trimmed) return
      setServices((prev) =>
        prev.map((item) => {
          if (item.id !== row.id) return item
          if (columnId === 'owner') return { ...item, owner: trimmed }
          if (columnId === 'version') return { ...item, version: trimmed }
          return item
        })
      )
    },
    []
  )

  const handleAcknowledgeSingle = useCallback((rowId: string) => {
    setServices((prev) =>
      prev.map((item) =>
        item.id === rowId
          ? {
              ...item,
              status: 'Healthy',
              p99Ms: Math.min(item.p99Ms, 48),
              errorRate: 0.04,
              uptime: 99.96,
              replicas: '8/8',
              reviewed: true,
              incidentNote: 'Acknowledged and rollout stabilized across active pods.'
            }
          : item
      )
    )
  }, [])

  const handleMarkReviewed = useCallback((rows: readonly ServiceRecord[]) => {
    const idSet = new Set(rows.map((r) => r.id))
    setServices((prev) =>
      prev.map((item) => (idSet.has(item.id) ? { ...item, reviewed: true } : item))
    )
    setSelectedRowIds([])
  }, [])

  const handleResolveSelected = useCallback((rows: readonly ServiceRecord[]) => {
    const idSet = new Set(rows.map((r) => r.id))
    setServices((prev) =>
      prev.map((item) =>
        idSet.has(item.id)
          ? {
              ...item,
              status: 'Healthy',
              p99Ms: Math.min(item.p99Ms, 52),
              errorRate: Math.min(item.errorRate, 0.06),
              uptime: Math.max(item.uptime, 99.94),
              replicas: '8/8',
              reviewed: true,
              incidentNote: 'Batch acknowledged from Operations Grid.'
            }
          : item
      )
    )
    setSelectedRowIds([])
  }, [])

  const handleExportCsv = useCallback((records: readonly ServiceRecord[], label: string) => {
    const csv = buildCsvContent(records)
    try {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `kumi-services-${records.length}.csv`
      anchor.click()
      URL.revokeObjectURL(url)
    } catch {
      // Why: headless test environments may lack Blob URL downloads; still show visual confirmation.
    }
    if (exportNoticeTimerRef.current !== null) {
      window.clearTimeout(exportNoticeTimerRef.current)
    }
    const noticeText = `${label} (${records.length})`
    setExportNotice(noticeText)
    exportNoticeTimerRef.current = window.setTimeout(() => {
      setExportNotice(null)
      exportNoticeTimerRef.current = null
    }, 2400)
  }, [])

  const columns = useMemo<readonly DataGridColumn<ServiceRecord>[]>(
    () => [
      {
        id: 'service',
        header: 'Service',
        accessorKey: 'service',
        width: 224,
        minWidth: 170,
        pinned: 'left',
        hideable: false,
        cell: ({ row }) => (
          <div className="flex w-full min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-2 w-2 flex-shrink-0 rounded-full ${statusDotClasses(row.status)}`}
            />
            <span className="truncate font-medium text-kumi-fg">{row.service}</span>
            {row.reviewed ? (
              <CheckCircle2
                size={13}
                role="img"
                className="ms-auto flex-shrink-0 text-kumi-success"
                aria-label="Reviewed"
              />
            ) : null}
          </div>
        )
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        width: 118,
        minWidth: 100,
        cell: ({ row }) => (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none ${statusPillClasses(row.status)}`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${statusDotClasses(row.status)}`}
            />
            {row.status}
          </span>
        )
      },
      {
        id: 'env',
        header: 'Env',
        accessorKey: 'env',
        width: 92,
        minWidth: 78,
        cell: ({ row }) => (
          <span
            className={`inline-flex rounded-[4px] border px-1.5 py-0.5 font-mono text-[10.5px] font-medium uppercase tracking-wide ${
              row.env === 'prod'
                ? 'border-kumi-ring/35 bg-kumi-ring/10 text-kumi-fg'
                : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted'
            }`}
          >
            {row.env}
          </span>
        )
      },
      {
        id: 'region',
        header: 'Region',
        accessorKey: 'region',
        width: 126,
        minWidth: 104,
        cell: ({ row }) => (
          <span className="font-mono text-xs text-kumi-fg-muted">{row.region}</span>
        )
      },
      {
        id: 'p99Ms',
        header: 'p99',
        accessorKey: 'p99Ms',
        width: 96,
        minWidth: 82,
        align: 'end',
        numeric: true,
        cell: ({ row }) => (
          <span
            className={
              row.p99Ms >= 260
                ? 'font-medium text-kumi-danger'
                : row.p99Ms >= 120
                  ? 'font-medium text-kumi-warning'
                  : 'text-kumi-fg'
            }
          >
            {row.p99Ms} ms
          </span>
        )
      },
      {
        id: 'errorRate',
        header: 'Errors',
        accessorKey: 'errorRate',
        width: 94,
        minWidth: 80,
        align: 'end',
        numeric: true,
        cell: ({ row }) => (
          <span
            className={
              row.errorRate >= 2
                ? 'font-medium text-kumi-danger'
                : row.errorRate >= 0.4
                  ? 'font-medium text-kumi-warning'
                  : 'text-kumi-fg-muted'
            }
          >
            {row.errorRate.toFixed(2)}%
          </span>
        )
      },
      {
        id: 'uptime',
        header: 'SLO',
        accessorKey: 'uptime',
        width: 94,
        minWidth: 80,
        align: 'end',
        numeric: true,
        cell: ({ row }) => (
          <span className={row.uptime < 99 ? 'font-medium text-kumi-danger' : 'text-kumi-fg'}>
            {row.uptime.toFixed(2)}%
          </span>
        )
      },
      {
        id: 'owner',
        header: 'Owner',
        accessorKey: 'owner',
        width: 144,
        minWidth: 112,
        editable: true,
        cell: ({ row }) => <span className="truncate text-kumi-fg">{row.owner}</span>
      },
      {
        id: 'version',
        header: 'Version',
        accessorKey: 'version',
        width: 110,
        minWidth: 92,
        editable: true,
        cell: ({ row }) => (
          <span className="rounded-[4px] bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-kumi-fg">
            {row.version}
          </span>
        )
      },
      {
        id: 'monthlyCost',
        header: 'Cost / mo',
        accessorKey: 'monthlyCost',
        width: 112,
        minWidth: 96,
        align: 'end',
        numeric: true,
        cell: ({ row }) => (
          <span className="text-kumi-fg-muted">${row.monthlyCost.toLocaleString()}</span>
        )
      },
      {
        id: 'deployedAt',
        header: 'Last deploy',
        accessorKey: 'deployedAt',
        width: 148,
        minWidth: 128,
        cell: ({ row }) => (
          <span className="font-mono text-[11.5px] text-kumi-fg-muted">{row.deployedAt}</span>
        )
      }
    ],
    []
  )

  const renderExpandedRow = useCallback(
    (row: ServiceRecord): ReactNode => (
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-5">
          <div className="flex items-center gap-2 text-xs">
            <Server size={13} className="text-kumi-fg-muted" aria-hidden="true" />
            <span className="text-kumi-fg-muted">Pods</span>
            <span className="font-mono font-medium text-kumi-fg">{row.replicas}</span>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <Activity size={13} className="text-kumi-fg-muted" aria-hidden="true" />
            <span className="text-kumi-fg-muted">CPU</span>
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-kumi-border">
              <div
                className={`h-full rounded-full ${row.cpuPct >= 75 ? 'bg-kumi-danger' : 'bg-kumi-ring'}`}
                style={{ width: `${row.cpuPct}%` }}
              />
            </div>
            <span className="font-mono text-[11px] text-kumi-fg">{row.cpuPct}%</span>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-kumi-fg-muted">Mem</span>
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-kumi-border">
              <div
                className="h-full rounded-full bg-kumi-info"
                style={{ width: `${row.memPct}%` }}
              />
            </div>
            <span className="font-mono text-[11px] text-kumi-fg">{row.memPct}%</span>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-kumi-fg-muted">Commit</span>
            <code className="rounded-[4px] border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-mono text-[11px] text-kumi-fg">
              {row.commitSha}
            </code>
          </div>

          <span className="min-w-0 truncate text-xs text-kumi-fg-muted">{row.incidentNote}</span>
        </div>

        <div className="flex flex-shrink-0 items-center gap-2">
          {row.status !== 'Healthy' ? (
            <button
              type="button"
              onClick={() => handleAcknowledgeSingle(row.id)}
              className="inline-flex h-7 items-center gap-1.5 rounded-kumi-sm bg-kumi-accent px-2.5 text-xs font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
            >
              <RefreshCw size={12} aria-hidden="true" />
              Stabilize Rollout
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-kumi-success">
              <Check size={13} aria-hidden="true" />
              Healthy
            </span>
          )}
        </div>
      </div>
    ),
    [handleAcknowledgeSingle]
  )

  const facetButtons: readonly {
    readonly id: StatusFilter
    readonly label: string
    readonly count: number
  }[] = [
    { id: 'All', label: 'All', count: counts.all },
    { id: 'Healthy', label: 'Healthy', count: counts.healthy },
    { id: 'Degraded', label: 'Degraded', count: counts.degraded },
    { id: 'Incident', label: 'Incident', count: counts.incident }
  ]

  const emptyFacetState =
    statusFilter !== 'All' && filteredServices.length === 0 ? (
      <div className="text-center">
        <p className="text-[13px] font-semibold text-kumi-fg">
          No {statusFilter.toLowerCase()} services
        </p>
        <p className="mt-1 text-xs text-kumi-fg-muted">
          All services in this category have been resolved.
        </p>
        <button
          type="button"
          onClick={() => handleStatusFilterChange('All')}
          className="mt-3 inline-flex h-7 items-center rounded-kumi-sm border border-kumi-border-strong bg-kumi-surface px-3 text-xs font-medium text-kumi-fg transition-colors hover:border-kumi-ring hover:bg-kumi-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
        >
          Show all services
        </button>
      </div>
    ) : undefined

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg">
      <header className="flex h-11 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <TaskViewBackButton compact />
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <Table2 size={14} className="text-kumi-ring" aria-hidden="true" />
          <span className="truncate text-[13px] font-semibold tracking-tight text-kumi-fg">
            Operations Grid
          </span>
          {counts.incident > 0 ? (
            <span className="hidden items-center gap-1 rounded-full border border-kumi-danger/30 bg-kumi-danger/10 px-2 py-0.5 text-[10.5px] font-medium text-kumi-danger sm:inline-flex">
              <ShieldAlert size={11} aria-hidden="true" />
              {counts.incident} active
            </span>
          ) : null}
          {exportNotice ? (
            <span className="rounded-full border border-kumi-success/30 bg-kumi-success/10 px-2 py-0.5 text-[10.5px] font-medium text-kumi-success">
              {exportNotice}
            </span>
          ) : null}
        </div>

        <QuickThemeControls />
      </header>

      <div className="min-h-0 flex-1 overflow-hidden bg-kumi-surface-subtle/35 p-3">
        <DataGrid
          rows={filteredServices}
          columns={columns}
          getRowId={(row) => row.id}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          selectionMode="multiple"
          selectedRowIds={selectedRowIds}
          onSelectedRowIdsChange={setSelectedRowIds}
          defaultSorting={[{ columnId: 'p99Ms', direction: 'desc' }]}
          renderExpandedRow={renderExpandedRow}
          onCellCommit={handleCellCommit}
          emptyState={emptyFacetState}
          striped
          className="h-full shadow-kumi-sm"
          labels={{
            gridRegion: 'Cloud services operations grid',
            searchPlaceholder: 'Filter services, region, owner…'
          }}
          toolbarStart={
            <div
              role="group"
              aria-label="Filter by status"
              className="inline-flex items-center gap-0.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle p-0.5"
            >
              {facetButtons.map((facet) => {
                const active = statusFilter === facet.id
                return (
                  <button
                    key={facet.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleStatusFilterChange(facet.id)}
                    className={`inline-flex h-6 items-center gap-1.5 rounded-[4px] px-2 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50 ${
                      active
                        ? 'border border-kumi-border-strong/75 bg-kumi-surface text-kumi-fg shadow-2xs'
                        : 'border border-transparent text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    <span>{facet.label}</span>
                    <span className="font-mono text-[10.5px] opacity-75">{facet.count}</span>
                  </button>
                )
              })}
            </div>
          }
          toolbarEnd={
            <button
              type="button"
              onClick={() => handleExportCsv(exportableVisibleRows, 'Exported CSV')}
              className="inline-flex h-7 items-center gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
            >
              <Download size={13} aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          }
          renderSelectionActions={(selectedRows) => (
            <>
              <button
                type="button"
                onClick={() => handleMarkReviewed(selectedRows)}
                className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
              >
                <Check size={12} aria-hidden="true" />
                Mark reviewed
              </button>
              <button
                type="button"
                onClick={() => handleResolveSelected(selectedRows)}
                className="inline-flex h-6 items-center gap-1 rounded-kumi-sm bg-kumi-accent px-2 text-xs font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
              >
                <RefreshCw size={12} aria-hidden="true" />
                Stabilize
              </button>
              <button
                type="button"
                onClick={() => handleExportCsv(selectedRows, 'Exported selected')}
                className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
              >
                <Download size={12} aria-hidden="true" />
                Export selected
              </button>
            </>
          )}
        />
      </div>
    </div>
  )
}
