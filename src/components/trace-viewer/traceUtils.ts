// Pure internal algorithms for TraceViewer tree construction, self-time, critical path, filtering, and formatting.
import type {
  TraceFilterMode,
  TraceLabels,
  TraceSpan,
  TraceSpanKind,
  TraceSpanStatus
} from './types.js'

export interface NormalizedSpanNode {
  readonly span: TraceSpan
  readonly startMs: number
  readonly durationMs: number
  readonly endMs: number
  readonly subtreeMaxEndMs: number
  readonly offsetMs: number
  readonly selfTimeMs: number
  readonly parentId: string | null
  readonly children: readonly NormalizedSpanNode[]
}

export interface TraceTreeMetrics {
  readonly roots: readonly NormalizedSpanNode[]
  readonly nodeById: ReadonlyMap<string, NormalizedSpanNode>
  readonly allIds: readonly string[]
  readonly expandableIds: readonly string[]
  readonly minStartMs: number
  readonly maxEndMs: number
  readonly totalDurationMs: number
  readonly totalTokens: number
  readonly totalCostUsd: number
  readonly errorCount: number
  readonly slowCount: number
  readonly criticalPathIds: ReadonlySet<string>
}

export interface FlattenedTraceRow {
  readonly node: NormalizedSpanNode
  readonly depth: number
  readonly posInSet: number
  readonly setSize: number
  readonly hasChildren: boolean
  readonly isExpanded: boolean
  readonly isContextOnly: boolean
  readonly isCriticalPath: boolean
  readonly isSlow: boolean
}

export interface RulerTick {
  readonly pct: number
  readonly label: string
}

export const DEFAULT_TRACE_LABELS: TraceLabels = {
  region: 'Execution trace viewer',
  toolbarLabel: 'Trace viewer controls',
  filterGroupLabel: 'Filter spans by status',
  searchPlaceholder: 'Filter spans…',
  searchLabel: 'Filter spans',
  clearSearch: 'Clear span filter',
  filterAll: 'All',
  filterErrors: 'Errors',
  filterSlow: 'Slow',
  criticalPathToggle: 'Critical path',
  expandAll: 'Expand all',
  collapseAll: 'Collapse all',
  resetZoom: 'Reset zoom',
  spanColumnHeader: 'Span',
  timelineColumnHeader: 'Timeline',
  minimapLabel: 'Trace timeline overview — drag or use +/- and arrows to zoom and pan',
  minimapRoleDescription: 'timeline zoom',
  resizeHandleLabel: 'Resize span tree width',
  expandSpan: (name) => `Expand ${name}`,
  collapseSpan: (name) => `Collapse ${name}`,
  closeDetails: 'Close span details',
  detailTabOverview: 'Overview',
  detailTabIo: 'Input / Output',
  detailTabEvents: 'Events',
  detailStart: 'Start',
  detailDuration: 'Duration',
  detailSelfTime: 'Self time',
  detailTokens: 'Tokens',
  detailCost: 'Cost',
  detailService: 'Service',
  detailStatus: 'Status',
  detailAttributes: 'Attributes',
  detailInput: 'Input',
  detailOutput: 'Output',
  detailCopyPayload: 'Copy payload',
  detailCopiedPayload: 'Copied payload',
  detailNoAttributes: 'No span attributes recorded.',
  detailNoPayload: 'No input or output payload recorded.',
  detailNoEvents: 'No events recorded on this span.',
  emptyTitle: 'No execution spans recorded.',
  noMatchesTitle: 'No spans match the current filter.',
  clearFilters: 'Clear filters',
  spansSummary: (count) => `${count} ${count === 1 ? 'span' : 'spans'}`,
  errorsSummary: (count) => `${count} ${count === 1 ? 'error' : 'errors'}`,
  tokensSummary: (formatted) => `${formatted} tok`,
  criticalBadge: 'Critical',
  formatStatus: (status: TraceSpanStatus) => status,
  formatKind: (kind: TraceSpanKind) => kind
}

export function resolveTraceLabels(overrides?: Partial<TraceLabels>): TraceLabels {
  if (!overrides) return DEFAULT_TRACE_LABELS
  return { ...DEFAULT_TRACE_LABELS, ...overrides }
}

export function buildTraceTree(
  spans: readonly TraceSpan[],
  slowThresholdMs: number
): TraceTreeMetrics {
  if (spans.length === 0) {
    return {
      roots: [],
      nodeById: new Map(),
      allIds: [],
      expandableIds: [],
      minStartMs: 0,
      maxEndMs: 0,
      totalDurationMs: 0,
      totalTokens: 0,
      totalCostUsd: 0,
      errorCount: 0,
      slowCount: 0,
      criticalPathIds: new Set()
    }
  }

  // Pass 1: Deduplicate by span ID (first wins) and scan finite time bounds.
  const spanMap = new Map<string, TraceSpan>()
  let minStartMs = Number.POSITIVE_INFINITY
  let maxEndMs = Number.NEGATIVE_INFINITY

  for (const span of spans) {
    if (!span.id || spanMap.has(span.id)) continue
    spanMap.set(span.id, span)
    if (Number.isFinite(span.startMs)) {
      const duration = sanitizeNonNegative(span.durationMs)
      if (span.startMs < minStartMs) minStartMs = span.startMs
      const end = span.startMs + duration
      if (Number.isFinite(end) && end > maxEndMs) maxEndMs = end
    }
  }

  if (!Number.isFinite(minStartMs)) minStartMs = 0
  if (!Number.isFinite(maxEndMs)) maxEndMs = minStartMs
  for (const span of spanMap.values()) {
    if (!Number.isFinite(span.startMs)) {
      const end = minStartMs + sanitizeNonNegative(span.durationMs)
      if (Number.isFinite(end) && end > maxEndMs) maxEndMs = end
    }
  }
  const totalDurationMs = Math.max(0, maxEndMs - minStartMs)

  // Pass 2: O(N) 3-color cycle detection — break only back-edges inside cycles while preserving descendants.
  const resolvedParentById = new Map<string, string | null>()
  for (const [id, span] of spanMap) {
    const rawParent = span.parentId ?? null
    resolvedParentById.set(
      id,
      rawParent && rawParent !== id && spanMap.has(rawParent) ? rawParent : null
    )
  }

  // 0 = unvisited, 1 = visiting (on active chain), 2 = verified acyclic
  const color = new Map<string, 0 | 1 | 2>()
  for (const id of spanMap.keys()) {
    if ((color.get(id) ?? 0) !== 0) continue
    const chain: string[] = []
    let cur: string | null = id
    while (cur !== null) {
      const state = color.get(cur) ?? 0
      if (state === 2) break
      if (state === 1) {
        // Back-edge detected: detach the previous node in chain from cur so only the cycle breaks.
        const prev = chain[chain.length - 1]
        if (prev) resolvedParentById.set(prev, null)
        break
      }
      color.set(cur, 1)
      chain.push(cur)
      cur = resolvedParentById.get(cur) ?? null
    }
    for (const visitedId of chain) {
      color.set(visitedId, 2)
    }
  }

  const childIdsByParent = new Map<string, string[]>()
  const rootIds: string[] = []
  for (const id of spanMap.keys()) {
    const parentId = resolvedParentById.get(id) ?? null
    if (!parentId) {
      rootIds.push(id)
    } else {
      const list = childIdsByParent.get(parentId)
      if (list) list.push(id)
      else childIdsByParent.set(parentId, [id])
    }
  }

  const readStart = (id: string): number => {
    const span = spanMap.get(id)
    return span && Number.isFinite(span.startMs) ? span.startMs : minStartMs
  }
  const readDuration = (id: string): number => {
    const span = spanMap.get(id)
    return span ? sanitizeNonNegative(span.durationMs) : 0
  }
  const compareIdsByTime = (aId: string, bId: string): number => {
    const diff = readStart(aId) - readStart(bId)
    if (diff !== 0) return diff
    return readDuration(bId) - readDuration(aId)
  }

  rootIds.sort(compareIdsByTime)
  for (const list of childIdsByParent.values()) {
    list.sort(compareIdsByTime)
  }

  const nodeById = new Map<string, NormalizedSpanNode>()
  const allIds: string[] = []
  const expandableIds: string[] = []
  let totalTokens = 0
  let totalCostUsd = 0
  let errorCount = 0
  let slowCount = 0
  const builtSet = new Set<string>()

  const buildNode = (id: string, parentId: string | null): NormalizedSpanNode | null => {
    if (builtSet.has(id)) return null
    const span = spanMap.get(id)
    if (!span) return null
    builtSet.add(id)
    allIds.push(id)

    const startMs = readStart(id)
    const durationMs = readDuration(id)
    const endMs = startMs + durationMs

    const childIds = childIdsByParent.get(id) ?? []
    const children: NormalizedSpanNode[] = []
    let subtreeMaxEndMs = endMs
    for (const childId of childIds) {
      const built = buildNode(childId, id)
      if (built) {
        children.push(built)
        if (built.subtreeMaxEndMs > subtreeMaxEndMs) {
          subtreeMaxEndMs = built.subtreeMaxEndMs
        }
      }
    }
    if (children.length > 0) expandableIds.push(id)

    const childCovered = computeMergedChildDuration(startMs, endMs, children)
    const selfTimeMs = Math.max(0, durationMs - childCovered)

    const spanTok = resolveSpanTokenTotal(span)
    if (spanTok > 0) totalTokens += spanTok
    if (typeof span.costUsd === 'number' && Number.isFinite(span.costUsd) && span.costUsd > 0) {
      totalCostUsd += span.costUsd
    }
    if (span.status === 'error') errorCount += 1
    if (durationMs >= slowThresholdMs) slowCount += 1

    const node: NormalizedSpanNode = {
      span,
      startMs,
      durationMs,
      endMs,
      subtreeMaxEndMs,
      offsetMs: Math.max(0, startMs - minStartMs),
      selfTimeMs,
      parentId,
      children
    }
    nodeById.set(id, node)
    return node
  }

  const roots: NormalizedSpanNode[] = []
  for (const rId of rootIds) {
    const built = buildNode(rId, null)
    if (built) roots.push(built)
  }

  const criticalPathIds = computeCriticalPathIds(roots)

  return {
    roots,
    nodeById,
    allIds,
    expandableIds,
    minStartMs,
    maxEndMs,
    totalDurationMs,
    totalTokens,
    totalCostUsd,
    errorCount,
    slowCount,
    criticalPathIds
  }
}

export function flattenTraceRows(
  metrics: TraceTreeMetrics,
  options: {
    readonly expandedSet: ReadonlySet<string>
    readonly filterCollapsedSet?: ReadonlySet<string>
    readonly filter: TraceFilterMode
    readonly searchQuery: string
    readonly slowThresholdMs: number
  }
): readonly FlattenedTraceRow[] {
  const normalizedQuery = options.searchQuery.trim().toLowerCase()
  const isFiltering = options.filter !== 'all' || normalizedQuery.length > 0

  const directMatchIds = new Set<string>()
  const visibleIds = new Set<string>()

  const markVisible = (node: NormalizedSpanNode): boolean => {
    const selfMatches = spanMatchesCriteria(
      node,
      options.filter,
      normalizedQuery,
      options.slowThresholdMs
    )
    if (selfMatches) directMatchIds.add(node.span.id)
    let childVisible = false
    for (const child of node.children) {
      if (markVisible(child)) childVisible = true
    }
    if (selfMatches || childVisible) {
      visibleIds.add(node.span.id)
      return true
    }
    return false
  }

  if (isFiltering) {
    for (const root of metrics.roots) {
      markVisible(root)
    }
  }

  const rows: FlattenedTraceRow[] = []

  const emitSiblings = (siblings: readonly NormalizedSpanNode[], depth: number): void => {
    const visibleSiblings = isFiltering
      ? siblings.filter((n) => visibleIds.has(n.span.id))
      : siblings
    const setSize = visibleSiblings.length
    for (let idx = 0; idx < setSize; idx += 1) {
      const node = visibleSiblings[idx]
      if (!node) continue
      const visibleChildren = isFiltering
        ? node.children.filter((c) => visibleIds.has(c.span.id))
        : node.children
      const hasChildren = visibleChildren.length > 0
      const isExpanded =
        hasChildren &&
        (isFiltering
          ? !(options.filterCollapsedSet?.has(node.span.id) ?? false)
          : options.expandedSet.has(node.span.id))
      rows.push({
        node,
        depth,
        posInSet: idx + 1,
        setSize,
        hasChildren,
        isExpanded,
        isContextOnly: isFiltering && !directMatchIds.has(node.span.id),
        isCriticalPath: metrics.criticalPathIds.has(node.span.id),
        isSlow: node.durationMs >= options.slowThresholdMs
      })
      if (isExpanded) {
        emitSiblings(visibleChildren, depth + 1)
      }
    }
  }

  emitSiblings(metrics.roots, 0)
  return rows
}

export function computeRulerTicks(
  viewStartMs: number,
  viewEndMs: number,
  segments = 4,
  totalDurationMs?: number
): readonly RulerTick[] {
  if (totalDurationMs === 0) {
    return [
      { pct: 0, label: '0ms' },
      { pct: 100, label: '0ms' }
    ]
  }
  const safeSegments = Number.isFinite(segments) && segments >= 1 ? Math.floor(segments) : 4
  const safeStart = Number.isFinite(viewStartMs) ? viewStartMs : 0
  const safeEnd = Number.isFinite(viewEndMs) ? viewEndMs : safeStart
  const span = Math.max(0.001, safeEnd - safeStart)
  const ticks: RulerTick[] = []
  for (let i = 0; i <= safeSegments; i += 1) {
    const pct = (i / safeSegments) * 100
    const ms = safeStart + (span * i) / safeSegments
    ticks.push({ pct, label: formatTraceDuration(ms) })
  }
  return ticks
}

export function resolveSpanTokenTotal(span: TraceSpan): number {
  if (!span.tokens) return 0
  if (typeof span.tokens.total === 'number' && Number.isFinite(span.tokens.total)) {
    return Math.max(0, span.tokens.total)
  }
  const input = sanitizeNonNegative(span.tokens.input ?? 0)
  const output = sanitizeNonNegative(span.tokens.output ?? 0)
  return input + output
}

export function formatTraceDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0ms'
  if (ms < 1) return `${ms.toFixed(1)}ms`
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)}s`
  const mins = Math.floor(ms / 60_000)
  const secs = ((ms % 60_000) / 1000).toFixed(1)
  return `${mins}m ${secs}s`
}

export function formatTraceTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0'
  return tokens.toLocaleString('en-US')
}

export function formatTraceCost(costUsd: number): string {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return '$0.00'
  if (costUsd < 0.1) return `$${costUsd.toFixed(4)}`
  return `$${costUsd.toFixed(2)}`
}

export function formatAttributeValue(value: unknown): string {
  if (value === null) return 'null'
  if (value === undefined) return '—'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'symbol' || typeof value === 'function') {
    return safeStringFallback(value)
  }
  try {
    const serialized = JSON.stringify(value)
    return serialized ?? safeStringFallback(value)
  } catch {
    // Why: Protect detail attribute display against cyclic, BigInt, null-prototype, or throwing values.
    return safeStringFallback(value)
  }
}

export function serializeTracePayload(value: unknown): string {
  if (typeof value === 'string') return value
  return serializeWithCycleDetection(value, 2)
}

function serializeWithCycleDetection(value: unknown, space?: number): string {
  const ancestors: object[] = []
  try {
    const serialized = JSON.stringify(
      value,
      function replacer(this: unknown, _key: string, val: unknown) {
        if (typeof val === 'bigint') return val.toString()
        if (typeof val === 'object' && val !== null) {
          while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) {
            ancestors.pop()
          }
          if (ancestors.includes(val)) return '[Circular]'
          ancestors.push(val)
        }
        return val
      },
      space
    )
    return serialized ?? safeStringFallback(value)
  } catch {
    // Why: Fallback safely for exotic host objects (custom throwing toJSON/getters or null-prototype values).
    return safeStringFallback(value)
  }
}

function safeStringFallback(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (value === null) return 'null'
  if (typeof value === 'symbol') return value.toString()
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'function') return value.name ? `[Function: ${value.name}]` : '[Function]'
  try {
    return String(value)
  } catch {
    // Why: Null-prototype objects or objects with throwing toString/Symbol.toPrimitive throw on String(value).
    return Object.prototype.toString.call(value)
  }
}

function sanitizeNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0
  return value
}

export function computeMergedChildDuration(
  parentStart: number,
  parentEnd: number,
  children: readonly NormalizedSpanNode[]
): number {
  if (
    children.length === 0 ||
    !Number.isFinite(parentStart) ||
    !Number.isFinite(parentEnd) ||
    parentEnd <= parentStart
  ) {
    return 0
  }
  const intervals: Array<[number, number]> = []
  for (const child of children) {
    if (!Number.isFinite(child.startMs) || !Number.isFinite(child.endMs)) {
      continue
    }
    const start = Math.max(parentStart, child.startMs)
    const end = Math.min(parentEnd, child.endMs)
    if (end > start) {
      intervals.push([start, end])
    }
  }
  if (intervals.length === 0) return 0
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let covered = 0
  let curStart = intervals[0]?.[0] ?? 0
  let curEnd = intervals[0]?.[1] ?? 0
  for (let i = 1; i < intervals.length; i += 1) {
    const next = intervals[i]
    if (!next) continue
    if (next[0] <= curEnd) {
      if (next[1] > curEnd) curEnd = next[1]
    } else {
      covered += curEnd - curStart
      curStart = next[0]
      curEnd = next[1]
    }
  }
  covered += curEnd - curStart
  return Math.min(parentEnd - parentStart, Math.max(0, covered))
}

/**
 * Traces the dominant end-to-end execution chain starting from the root with latest subtreeMaxEndMs,
 * walking backwards across overlapping or sequential siblings with a strict visited set so termination
 * is always O(N) and never loops on 0ms/1ms simultaneous siblings.
 */
function computeCriticalPathIds(roots: readonly NormalizedSpanNode[]): ReadonlySet<string> {
  const result = new Set<string>()
  if (roots.length === 0) return result

  const walk = (node: NormalizedSpanNode): void => {
    result.add(node.span.id)
    if (node.children.length === 0) return

    const sortedByEnd = node.children.toSorted(
      (a, b) => b.subtreeMaxEndMs - a.subtreeMaxEndMs || b.endMs - a.endMs
    )
    const visitedSiblings = new Set<string>()
    let cursor: NormalizedSpanNode | undefined = sortedByEnd[0]

    while (cursor && !visitedSiblings.has(cursor.span.id)) {
      visitedSiblings.add(cursor.span.id)
      walk(cursor)

      const cursorStart = cursor.startMs
      // Prefer an unvisited sibling that started strictly earlier and overlaps cursorStart (pipelined).
      let overlappingPred: NormalizedSpanNode | undefined
      let sequentialPred: NormalizedSpanNode | undefined

      for (const sibling of node.children) {
        if (visitedSiblings.has(sibling.span.id)) continue
        if (sibling.startMs >= cursorStart) continue
        if (sibling.subtreeMaxEndMs > cursorStart) {
          if (
            !overlappingPred ||
            sibling.subtreeMaxEndMs > overlappingPred.subtreeMaxEndMs ||
            (sibling.subtreeMaxEndMs === overlappingPred.subtreeMaxEndMs &&
              sibling.startMs < overlappingPred.startMs)
          ) {
            overlappingPred = sibling
          }
        } else if (!sequentialPred || sibling.subtreeMaxEndMs > sequentialPred.subtreeMaxEndMs) {
          sequentialPred = sibling
        }
      }

      cursor = overlappingPred ?? sequentialPred
    }
  }

  let latestRoot = roots[0]
  for (let i = 1; i < roots.length; i += 1) {
    const candidate = roots[i]
    if (
      candidate &&
      latestRoot &&
      (candidate.subtreeMaxEndMs > latestRoot.subtreeMaxEndMs ||
        (candidate.subtreeMaxEndMs === latestRoot.subtreeMaxEndMs &&
          candidate.endMs > latestRoot.endMs))
    ) {
      latestRoot = candidate
    }
  }
  if (latestRoot) walk(latestRoot)
  return result
}

function spanMatchesCriteria(
  node: NormalizedSpanNode,
  filter: TraceFilterMode,
  query: string,
  slowThresholdMs: number
): boolean {
  if (filter === 'errors' && node.span.status !== 'error') return false
  if (filter === 'slow' && node.durationMs < slowThresholdMs) return false
  if (!query) return true
  const haystack = [
    node.span.name,
    node.span.service ?? '',
    node.span.kind ?? '',
    node.span.errorMessage ?? ''
  ]
    .join(' ')
    .toLowerCase()
  return haystack.includes(query)
}
