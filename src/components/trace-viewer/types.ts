// Public TypeScript contracts for TraceViewer (@jeryfan/kumi/trace-viewer).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { KumiDensity } from '../../provider/index.js'

export type TraceSpanKind =
  | 'agent'
  | 'llm'
  | 'tool'
  | 'retrieval'
  | 'workflow'
  | 'http'
  | 'db'
  | 'guardrail'
  | 'custom'

export type TraceSpanStatus = 'ok' | 'running' | 'error' | 'skipped'

export type TraceFilterMode = 'all' | 'errors' | 'slow'

export interface TraceSpanTokens {
  readonly input?: number
  readonly output?: number
  readonly total?: number
}

export interface TraceSpanEvent {
  readonly name: string
  readonly timestampMs: number
  readonly level?: 'info' | 'warn' | 'error'
  readonly attributes?: Readonly<Record<string, unknown>>
}

export interface TraceSpan {
  readonly id: string
  readonly parentId?: string | null
  readonly name: string
  readonly service?: string
  readonly kind?: TraceSpanKind
  readonly status?: TraceSpanStatus
  readonly startMs: number
  readonly durationMs: number
  readonly tokens?: TraceSpanTokens
  readonly costUsd?: number
  readonly errorMessage?: string
  readonly attributes?: Readonly<Record<string, unknown>>
  readonly input?: unknown
  readonly output?: unknown
  readonly events?: readonly TraceSpanEvent[]
}

export interface TraceSpanDetailContext {
  readonly span: TraceSpan
  readonly offsetMs: number
  readonly selfTimeMs: number
  readonly isCriticalPath: boolean
  readonly onClose: () => void
}

export type TraceDensity = KumiDensity

export interface TraceLabels {
  readonly region: string
  readonly toolbarLabel: string
  readonly filterGroupLabel: string
  readonly searchPlaceholder: string
  readonly searchLabel: string
  readonly clearSearch: string
  readonly filterAll: string
  readonly filterErrors: string
  readonly filterSlow: string
  readonly criticalPathToggle: string
  readonly expandAll: string
  readonly collapseAll: string
  readonly resetZoom: string
  readonly spanColumnHeader: string
  readonly timelineColumnHeader: string
  readonly minimapLabel: string
  readonly minimapRoleDescription: string
  readonly resizeHandleLabel: string
  readonly expandSpan: (name: string) => string
  readonly collapseSpan: (name: string) => string
  readonly closeDetails: string
  readonly detailTabOverview: string
  readonly detailTabIo: string
  readonly detailTabEvents: string
  readonly detailStart: string
  readonly detailDuration: string
  readonly detailSelfTime: string
  readonly detailTokens: string
  readonly detailCost: string
  readonly detailService: string
  readonly detailStatus: string
  readonly detailAttributes: string
  readonly detailInput: string
  readonly detailOutput: string
  readonly detailCopyPayload: string
  readonly detailCopiedPayload: string
  readonly detailNoAttributes: string
  readonly detailNoPayload: string
  readonly detailNoEvents: string
  readonly emptyTitle: string
  readonly noMatchesTitle: string
  readonly clearFilters: string
  readonly spansSummary: (count: number) => string
  readonly errorsSummary: (count: number) => string
  readonly tokensSummary: (formatted: string) => string
  readonly criticalBadge: string
  readonly formatStatus: (status: TraceSpanStatus) => string
  readonly formatKind: (kind: TraceSpanKind) => string
}

export type TraceViewerSlot =
  | 'root'
  | 'toolbar'
  | 'summary'
  | 'minimap'
  | 'header'
  | 'body'
  | 'row'
  | 'treeCell'
  | 'timelineCell'
  | 'bar'
  | 'detail'
  | 'empty'

export interface TraceViewerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly spans: readonly TraceSpan[]
  readonly selectedSpanId?: string | null
  readonly defaultSelectedSpanId?: string | null
  readonly onSelectedSpanIdChange?: (spanId: string | null) => void
  readonly expandedIds?: readonly string[]
  readonly defaultExpandedIds?: readonly string[]
  readonly onExpandedIdsChange?: (ids: string[]) => void
  readonly filter?: TraceFilterMode
  readonly defaultFilter?: TraceFilterMode
  readonly onFilterChange?: (filter: TraceFilterMode) => void
  readonly searchQuery?: string
  readonly defaultSearchQuery?: string
  readonly onSearchQueryChange?: (query: string) => void
  readonly slowThresholdMs?: number
  readonly showCriticalPath?: boolean
  readonly defaultShowCriticalPath?: boolean
  readonly onShowCriticalPathChange?: (show: boolean) => void
  readonly showMinimap?: boolean
  readonly showDetails?: boolean
  readonly renderSpanDetail?: (context: TraceSpanDetailContext) => ReactNode
  readonly renderPayload?: (
    payload: unknown,
    kind: 'input' | 'output',
    span: TraceSpan
  ) => ReactNode
  readonly treeWidth?: number
  readonly defaultTreeWidth?: number
  readonly onTreeWidthChange?: (width: number) => void
  readonly toolbar?: boolean
  readonly toolbarStart?: ReactNode
  readonly toolbarEnd?: ReactNode
  readonly density?: TraceDensity
  readonly labels?: Partial<TraceLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<TraceViewerSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
