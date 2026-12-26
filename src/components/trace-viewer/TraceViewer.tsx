'use client'
// Interactive hierarchical Execution Trace / Waterfall Span Viewer (@jeryfan/kumi/trace-viewer).
import {
  AlertCircle,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Coins,
  Cpu,
  Flame,
  RotateCcw,
  Search,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode
} from 'react'
import { useKumi } from '../../provider/index.js'
import { clamp, cx } from '../../utils/index.js'
import { TraceDetailPanel } from './TraceDetailPanel.js'
import {
  buildTraceTree,
  computeRulerTicks,
  flattenTraceRows,
  formatTraceCost,
  formatTraceDuration,
  formatTraceTokens,
  resolveTraceLabels
} from './traceUtils.js'
import type { TraceFilterMode, TraceViewerProps } from './types.js'

const MIN_TREE_WIDTH = 160
const MAX_TREE_WIDTH = 520
const MIN_LANE_WIDTH = 160

export function TraceViewer({
  spans,
  selectedSpanId: controlledSelectedId,
  defaultSelectedSpanId = null,
  onSelectedSpanIdChange,
  expandedIds: controlledExpandedIds,
  defaultExpandedIds,
  onExpandedIdsChange,
  filter: controlledFilter,
  defaultFilter = 'all',
  onFilterChange,
  searchQuery: controlledSearch,
  defaultSearchQuery = '',
  onSearchQueryChange,
  slowThresholdMs = 500,
  showCriticalPath: controlledCriticalPath,
  defaultShowCriticalPath = true,
  onShowCriticalPathChange,
  showMinimap = true,
  showDetails = true,
  renderSpanDetail,
  renderPayload,
  treeWidth: controlledTreeWidth,
  defaultTreeWidth = 264,
  onTreeWidthChange,
  toolbar = true,
  toolbarStart,
  toolbarEnd,
  density: densityProp,
  labels: labelOverrides,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  ref,
  ...rest
}: TraceViewerProps): ReactNode {
  const kumi = useKumi()
  const resolvedDir = dirProp ?? (kumi.dir === 'rtl' ? 'rtl' : undefined)
  const resolvedDensity = densityProp ?? kumi.density
  const labels = useMemo(() => resolveTraceLabels(labelOverrides), [labelOverrides])

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const minimapRef = useRef<HTMLDivElement | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)

  const metrics = useMemo(() => buildTraceTree(spans, slowThresholdMs), [spans, slowThresholdMs])

  const traceKey = useMemo(() => metrics.roots.map((r) => r.span.id).join('|'), [metrics.roots])

  // Measure grid width so resizable tree column never clips waterfall or itself in narrow panes.
  const [gridWidth, setGridWidth] = useState(0)
  useEffect(() => {
    const el = gridRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = () => {
      const w = el.clientWidth
      if (w > 0) setGridWidth(w)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const effectiveMaxTreeWidth =
    gridWidth > 0
      ? Math.max(MIN_TREE_WIDTH, Math.min(MAX_TREE_WIDTH, Math.floor(gridWidth - MIN_LANE_WIDTH)))
      : MAX_TREE_WIDTH

  // In default-all-expanded uncontrolled mode, track collapsed IDs directly for 0-flash trace swaps.
  const useDefaultAllExpanded =
    controlledExpandedIds === undefined && defaultExpandedIds === undefined
  const [internalCollapsedIds, setInternalCollapsedIds] = useState<readonly string[]>([])
  const [internalExpandedIds, setInternalExpandedIds] = useState<readonly string[]>(
    () => defaultExpandedIds ?? []
  )

  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(defaultSelectedSpanId)
  const activeSelectedId =
    controlledSelectedId !== undefined ? controlledSelectedId : internalSelectedId

  const [internalFilter, setInternalFilter] = useState<TraceFilterMode>(defaultFilter)
  const activeFilter = controlledFilter ?? internalFilter

  const [internalSearch, setInternalSearch] = useState(defaultSearchQuery)
  const activeSearch = controlledSearch ?? internalSearch
  const isFiltering = activeFilter !== 'all' || activeSearch.trim().length > 0

  // Separate filter-session collapses so collapsing while filtered never corrupts base expandedSet.
  const [filterCollapsedIds, setFilterCollapsedIds] = useState<readonly string[]>([])
  const filterKey = `${activeFilter}::${activeSearch.trim().toLowerCase()}`
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey)
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey)
    if (filterCollapsedIds.length > 0) setFilterCollapsedIds([])
  }

  const [internalCritical, setInternalCritical] = useState(defaultShowCriticalPath)
  const activeShowCritical =
    controlledCriticalPath !== undefined ? controlledCriticalPath : internalCritical

  const [internalTreeWidth, setInternalTreeWidth] = useState(() =>
    clamp(defaultTreeWidth, MIN_TREE_WIDTH, MAX_TREE_WIDTH)
  )
  const activeTreeWidth = clamp(
    controlledTreeWidth ?? internalTreeWidth,
    MIN_TREE_WIDTH,
    effectiveMaxTreeWidth
  )

  // Normalized zoom window [0..1, 0..1]; auto-reset cleanly when swapping to a different trace.
  const [zoomRange, setZoomRange] = useState<readonly [number, number]>([0, 1])
  const [brushPreview, setBrushPreview] = useState<readonly [number, number] | null>(null)
  const [prevTraceKey, setPrevTraceKey] = useState(traceKey)
  if (prevTraceKey !== traceKey) {
    setPrevTraceKey(traceKey)
    if (zoomRange[0] !== 0 || zoomRange[1] !== 1) setZoomRange([0, 1])
    if (brushPreview !== null) setBrushPreview(null)
    if (useDefaultAllExpanded && internalCollapsedIds.length > 0) setInternalCollapsedIds([])
  }

  const isZoomed = metrics.allIds.length > 0 && (zoomRange[0] > 0.001 || zoomRange[1] < 0.999)

  const [focusedId, setFocusedId] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.()
      dragCleanupRef.current = null
    }
  }, [])

  const expandedSet = useMemo(() => {
    if (controlledExpandedIds !== undefined) return new Set(controlledExpandedIds)
    if (useDefaultAllExpanded) {
      const collapsed = new Set(internalCollapsedIds)
      return new Set(metrics.expandableIds.filter((id) => !collapsed.has(id)))
    }
    return new Set(internalExpandedIds)
  }, [
    controlledExpandedIds,
    internalCollapsedIds,
    internalExpandedIds,
    metrics.expandableIds,
    useDefaultAllExpanded
  ])

  const filterCollapsedSet = useMemo(() => new Set(filterCollapsedIds), [filterCollapsedIds])

  const setExpanded = useCallback(
    (next: string[]) => {
      if (controlledExpandedIds === undefined) {
        if (useDefaultAllExpanded) {
          const nextSet = new Set(next)
          setInternalCollapsedIds(metrics.expandableIds.filter((id) => !nextSet.has(id)))
        } else {
          setInternalExpandedIds(next)
        }
      }
      onExpandedIdsChange?.(next)
    },
    [controlledExpandedIds, metrics.expandableIds, onExpandedIdsChange, useDefaultAllExpanded]
  )

  const setSelected = useCallback(
    (next: string | null) => {
      if (controlledSelectedId === undefined) setInternalSelectedId(next)
      onSelectedSpanIdChange?.(next)
    },
    [controlledSelectedId, onSelectedSpanIdChange]
  )

  const setFilter = useCallback(
    (next: TraceFilterMode) => {
      if (controlledFilter === undefined) setInternalFilter(next)
      onFilterChange?.(next)
    },
    [controlledFilter, onFilterChange]
  )

  const setSearch = useCallback(
    (next: string) => {
      if (controlledSearch === undefined) setInternalSearch(next)
      onSearchQueryChange?.(next)
    },
    [controlledSearch, onSearchQueryChange]
  )

  const toggleCritical = useCallback(() => {
    const next = !activeShowCritical
    if (controlledCriticalPath === undefined) setInternalCritical(next)
    onShowCriticalPathChange?.(next)
  }, [activeShowCritical, controlledCriticalPath, onShowCriticalPathChange])

  const setTreeWidth = useCallback(
    (width: number) => {
      const clamped = clamp(Math.round(width), MIN_TREE_WIDTH, effectiveMaxTreeWidth)
      if (controlledTreeWidth === undefined) setInternalTreeWidth(clamped)
      onTreeWidthChange?.(clamped)
    },
    [controlledTreeWidth, effectiveMaxTreeWidth, onTreeWidthChange]
  )

  const toggleExpand = useCallback(
    (spanId: string) => {
      if (isFiltering) {
        setFilterCollapsedIds((prev) =>
          prev.includes(spanId) ? prev.filter((id) => id !== spanId) : [...prev, spanId]
        )
        return
      }
      const next = expandedSet.has(spanId)
        ? [...expandedSet].filter((id) => id !== spanId)
        : [...expandedSet, spanId]
      setExpanded(next)
    },
    [expandedSet, isFiltering, setExpanded]
  )

  const rows = useMemo(
    () =>
      flattenTraceRows(metrics, {
        expandedSet,
        filterCollapsedSet,
        filter: activeFilter,
        searchQuery: activeSearch,
        slowThresholdMs
      }),
    [metrics, expandedSet, filterCollapsedSet, activeFilter, activeSearch, slowThresholdMs]
  )

  const effectiveFocusedId = useMemo(() => {
    if (focusedId && rows.some((r) => r.node.span.id === focusedId)) return focusedId
    if (activeSelectedId && rows.some((r) => r.node.span.id === activeSelectedId)) {
      return activeSelectedId
    }
    return rows[0]?.node.span.id ?? null
  }, [activeSelectedId, focusedId, rows])

  const selectedNode = useMemo(
    () => (activeSelectedId ? (metrics.nodeById.get(activeSelectedId) ?? null) : null),
    [activeSelectedId, metrics.nodeById]
  )

  const effectiveDuration = Math.max(0.001, metrics.totalDurationMs)
  const viewStartMs = zoomRange[0] * effectiveDuration
  const viewEndMs = zoomRange[1] * effectiveDuration
  const viewSpanMs = Math.max(0.001, viewEndMs - viewStartMs)

  const rulerTicks = useMemo(
    () => computeRulerTicks(viewStartMs, viewEndMs, 4, metrics.totalDurationMs),
    [metrics.totalDurationMs, viewEndMs, viewStartMs]
  )

  const focusRow = useCallback((spanId: string): boolean => {
    setFocusedId(spanId)
    const root = gridRef.current
    if (!root) return false
    const safeId =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(spanId)
        : spanId.replaceAll('"', '\\"')
    const el = root.querySelector<HTMLElement>(`[data-span-id="${safeId}"]`)
    if (el) {
      el.focus()
      return true
    }
    return false
  }, [])

  const handleCloseDetail = useCallback(() => {
    const targetId = selectedNode?.span.id ?? null
    setSelected(null)
    if (targetId && focusRow(targetId)) return
    if (effectiveFocusedId && focusRow(effectiveFocusedId)) return
    const firstId = rows[0]?.node.span.id
    if (firstId && focusRow(firstId)) return
    if (searchInputRef.current) {
      searchInputRef.current.focus()
    } else {
      gridRef.current?.focus()
    }
  }, [effectiveFocusedId, focusRow, rows, selectedNode, setSelected])

  const handleRowKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>, index: number) => {
      if (event.target !== event.currentTarget) return
      const row = rows[index]
      if (!row) return
      const isRtl =
        typeof window !== 'undefined' &&
        window.getComputedStyle(event.currentTarget).direction === 'rtl'
      const expandKey = isRtl ? 'ArrowLeft' : 'ArrowRight'
      const collapseKey = isRtl ? 'ArrowRight' : 'ArrowLeft'

      switch (event.key) {
        case 'ArrowDown': {
          event.preventDefault()
          const next = rows[index + 1]
          if (next) focusRow(next.node.span.id)
          break
        }
        case 'ArrowUp': {
          event.preventDefault()
          const prev = rows[index - 1]
          if (prev) focusRow(prev.node.span.id)
          break
        }
        case 'Home': {
          event.preventDefault()
          const first = rows[0]
          if (first) focusRow(first.node.span.id)
          break
        }
        case 'End': {
          event.preventDefault()
          const last = rows[rows.length - 1]
          if (last) focusRow(last.node.span.id)
          break
        }
        case expandKey: {
          event.preventDefault()
          if (row.hasChildren && !row.isExpanded) {
            toggleExpand(row.node.span.id)
          } else if (row.hasChildren && row.isExpanded) {
            const firstChild = rows[index + 1]
            if (firstChild) focusRow(firstChild.node.span.id)
          }
          break
        }
        case collapseKey: {
          event.preventDefault()
          if (row.hasChildren && row.isExpanded) {
            toggleExpand(row.node.span.id)
          } else if (row.node.parentId) {
            focusRow(row.node.parentId)
          }
          break
        }
        case 'Enter':
        case ' ': {
          event.preventDefault()
          setSelected(row.node.span.id)
          break
        }
        case 'Escape': {
          if (activeSelectedId) {
            event.preventDefault()
            setSelected(null)
          }
          break
        }
      }
    },
    [activeSelectedId, focusRow, rows, setSelected, toggleExpand]
  )

  const handleDividerPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      dragCleanupRef.current?.()
      const handleEl = event.currentTarget
      const pointerId = event.pointerId
      const startX = event.clientX
      const renderedWidth = handleEl.parentElement?.getBoundingClientRect().width
      const startWidth = renderedWidth && renderedWidth > 0 ? renderedWidth : activeTreeWidth
      const direction =
        typeof window !== 'undefined' && window.getComputedStyle(handleEl).direction === 'rtl'
          ? -1
          : 1
      let done = false

      try {
        handleEl.setPointerCapture?.(pointerId)
      } catch {
        // Why: Synthetic events may reject setPointerCapture.
      }

      const onMove = (moveEvent: globalThis.PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return
        const dx = (moveEvent.clientX - startX) * direction
        setTreeWidth(startWidth + dx)
      }

      const cleanup = (endEvent?: globalThis.PointerEvent) => {
        if (endEvent && endEvent.pointerId !== pointerId) return
        if (done) return
        done = true
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', cleanup)
        window.removeEventListener('pointercancel', cleanup)
        if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null
        try {
          if (handleEl.hasPointerCapture?.(pointerId)) {
            handleEl.releasePointerCapture(pointerId)
          }
        } catch {
          // Why: Pointer capture may already have been released.
        }
      }

      dragCleanupRef.current = cleanup
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', cleanup)
      window.addEventListener('pointercancel', cleanup)
    },
    [activeTreeWidth, setTreeWidth]
  )

  const handleMinimapPointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const container = minimapRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    if (rect.width <= 0) return
    event.preventDefault()
    container.focus({ preventScroll: true })
    dragCleanupRef.current?.()

    const pointerId = event.pointerId
    const isRtl =
      typeof window !== 'undefined' && window.getComputedStyle(container).direction === 'rtl'
    const ratioFromClientX = (clientX: number): number => {
      const raw = (clientX - rect.left) / rect.width
      const oriented = isRtl ? 1 - raw : raw
      return clamp(oriented, 0, 1)
    }

    const anchor = ratioFromClientX(event.clientX)
    let latest = anchor
    let done = false
    setBrushPreview([anchor, anchor])

    try {
      container.setPointerCapture?.(pointerId)
    } catch {
      // Why: Synthetic events may reject setPointerCapture.
    }

    const detach = () => {
      if (done) return false
      done = true
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      if (dragCleanupRef.current === cancel) dragCleanupRef.current = null
      try {
        if (container.hasPointerCapture?.(pointerId)) {
          container.releasePointerCapture(pointerId)
        }
      } catch {
        // Why: Pointer capture may already have been released.
      }
      return true
    }

    const onMove = (moveEvent: globalThis.PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return
      latest = ratioFromClientX(moveEvent.clientX)
      setBrushPreview([Math.min(anchor, latest), Math.max(anchor, latest)])
    }

    const onUp = (upEvent: globalThis.PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return
      if (!detach()) return
      const lo = Math.min(anchor, latest)
      const hi = Math.max(anchor, latest)
      setBrushPreview(null)
      if (hi - lo >= 0.02) {
        setZoomRange([lo, hi])
      } else {
        setZoomRange([0, 1])
      }
    }

    const cancel = () => {
      if (!detach()) return
      setBrushPreview(null)
    }

    const onCancel = (cancelEvent: globalThis.PointerEvent) => {
      if (cancelEvent.pointerId !== pointerId) return
      cancel()
    }

    dragCleanupRef.current = cancel
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
  }, [])

  const handleMinimapKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const isRtl =
        typeof window !== 'undefined' &&
        window.getComputedStyle(event.currentTarget).direction === 'rtl'
      if (event.key === 'Escape' || event.key === '0') {
        if (isZoomed) {
          event.preventDefault()
          setZoomRange([0, 1])
        }
        return
      }
      const [lo, hi] = zoomRange
      const span = hi - lo
      if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        const nextSpan = Math.max(0.05, span * 0.8)
        const center = (lo + hi) / 2
        const nextLo = clamp(center - nextSpan / 2, 0, 1 - nextSpan)
        setZoomRange([nextLo, nextLo + nextSpan])
      } else if (event.key === '-') {
        event.preventDefault()
        const nextSpan = Math.min(1, span * 1.25)
        if (nextSpan >= 0.995) {
          setZoomRange([0, 1])
        } else {
          const center = (lo + hi) / 2
          const nextLo = clamp(center - nextSpan / 2, 0, 1 - nextSpan)
          setZoomRange([nextLo, nextLo + nextSpan])
        }
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        if (!isZoomed) return
        event.preventDefault()
        const sign = (event.key === 'ArrowRight' ? 1 : -1) * (isRtl ? -1 : 1)
        const step = span * 0.15 * sign
        const nextLo = clamp(lo + step, 0, 1 - span)
        setZoomRange([nextLo, nextLo + span])
      }
    },
    [isZoomed, zoomRange]
  )

  const allExpanded = isFiltering
    ? filterCollapsedIds.length === 0
    : metrics.expandableIds.length > 0 && metrics.expandableIds.every((id) => expandedSet.has(id))

  const handleToggleAllExpanded = useCallback(() => {
    if (isFiltering) {
      setFilterCollapsedIds(allExpanded ? [...metrics.expandableIds] : [])
      return
    }
    setExpanded(allExpanded ? [] : [...metrics.expandableIds])
  }, [allExpanded, isFiltering, metrics.expandableIds, setExpanded])

  const resolvedAriaLabel = ariaLabelledBy ? ariaLabel : (ariaLabel ?? labels.region)

  // Why: CSS custom property passes resizable tree column width cleanly without inline style sprawl.
  const rootStyle = {
    ...rest.style,
    ...(unstyled ? undefined : { '--_kumi-trace-tree-width': `${activeTreeWidth}px` })
  } as CSSProperties

  const activeWindow = brushPreview ?? zoomRange
  const laneWidthPx = gridWidth > 0 ? Math.max(MIN_LANE_WIDTH, gridWidth - activeTreeWidth) : 420

  return (
    <div
      role="region"
      {...rest}
      ref={ref}
      style={rootStyle}
      aria-label={resolvedAriaLabel}
      aria-labelledby={ariaLabelledBy}
      dir={resolvedDir}
      data-slot="root"
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={resolvedDensity}
      className={cx(!unstyled && 'kumi-trace', classNames?.root, className) || undefined}
    >
      {toolbar ? (
        <div
          role="toolbar"
          aria-label={labels.toolbarLabel}
          data-slot="toolbar"
          className={cx(!unstyled && 'kumi-trace-toolbar', classNames?.toolbar) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-trace-toolbar-start') || undefined}>
            {toolbarStart}
            <div
              data-slot="summary"
              className={cx(!unstyled && 'kumi-trace-summary', classNames?.summary) || undefined}
            >
              <span className={cx(!unstyled && 'kumi-trace-stat') || undefined}>
                <Clock size={12} aria-hidden="true" />
                <strong>{formatTraceDuration(metrics.totalDurationMs)}</strong>
              </span>
              <span
                className={cx(!unstyled && 'kumi-trace-stat-sep') || undefined}
                aria-hidden="true"
              />
              <span className={cx(!unstyled && 'kumi-trace-stat') || undefined}>
                {labels.spansSummary(metrics.allIds.length)}
              </span>
              {metrics.errorCount > 0 ? (
                <span
                  data-tone="error"
                  className={cx(!unstyled && 'kumi-trace-stat-pill') || undefined}
                >
                  <AlertCircle size={11} aria-hidden="true" />
                  {labels.errorsSummary(metrics.errorCount)}
                </span>
              ) : null}
              {metrics.totalTokens > 0 ? (
                <span className={cx(!unstyled && 'kumi-trace-stat-muted') || undefined}>
                  <Cpu size={11} aria-hidden="true" />
                  {labels.tokensSummary(formatTraceTokens(metrics.totalTokens))}
                </span>
              ) : null}
              {metrics.totalCostUsd > 0 ? (
                <span className={cx(!unstyled && 'kumi-trace-stat-muted') || undefined}>
                  <Coins size={11} aria-hidden="true" />
                  {formatTraceCost(metrics.totalCostUsd)}
                </span>
              ) : null}
            </div>
          </div>

          <div className={cx(!unstyled && 'kumi-trace-controls') || undefined}>
            <div className={cx(!unstyled && 'kumi-trace-search') || undefined}>
              <Search
                size={12}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-trace-search-icon') || undefined}
              />
              <input
                ref={searchInputRef}
                type="search"
                value={activeSearch}
                placeholder={labels.searchPlaceholder}
                aria-label={labels.searchLabel}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && activeSearch) {
                    event.stopPropagation()
                    setSearch('')
                  }
                }}
                className={cx(!unstyled && 'kumi-trace-search-input') || undefined}
              />
              {activeSearch ? (
                <button
                  type="button"
                  aria-label={labels.clearSearch}
                  onClick={() => {
                    setSearch('')
                    searchInputRef.current?.focus()
                  }}
                  className={cx(!unstyled && 'kumi-trace-search-clear') || undefined}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div
              role="group"
              aria-label={labels.filterGroupLabel}
              className={cx(!unstyled && 'kumi-trace-filter-group') || undefined}
            >
              {(
                [
                  { id: 'all', label: labels.filterAll },
                  { id: 'errors', label: labels.filterErrors, count: metrics.errorCount },
                  { id: 'slow', label: labels.filterSlow, count: metrics.slowCount }
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={activeFilter === opt.id}
                  data-active={activeFilter === opt.id ? 'true' : undefined}
                  onClick={() => setFilter(opt.id)}
                  className={cx(!unstyled && 'kumi-trace-filter-btn') || undefined}
                >
                  <span>{opt.label}</span>
                  {'count' in opt && opt.count > 0 ? (
                    <span className={cx(!unstyled && 'kumi-trace-filter-count') || undefined}>
                      {opt.count}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>

            <button
              type="button"
              aria-pressed={activeShowCritical}
              data-active={activeShowCritical ? 'true' : undefined}
              title={labels.criticalPathToggle}
              aria-label={labels.criticalPathToggle}
              onClick={toggleCritical}
              className={cx(!unstyled && 'kumi-trace-icon-btn') || undefined}
            >
              <Flame size={13} aria-hidden="true" />
            </button>

            {metrics.expandableIds.length > 0 ? (
              <button
                type="button"
                title={allExpanded ? labels.collapseAll : labels.expandAll}
                aria-label={allExpanded ? labels.collapseAll : labels.expandAll}
                onClick={handleToggleAllExpanded}
                className={cx(!unstyled && 'kumi-trace-icon-btn') || undefined}
              >
                {allExpanded ? (
                  <ChevronsDownUp size={13} aria-hidden="true" />
                ) : (
                  <ChevronsUpDown size={13} aria-hidden="true" />
                )}
              </button>
            ) : null}

            {isZoomed ? (
              <button
                type="button"
                onClick={() => {
                  setZoomRange([0, 1])
                  minimapRef.current?.focus()
                }}
                className={cx(!unstyled && 'kumi-trace-reset-zoom') || undefined}
              >
                <RotateCcw size={11} aria-hidden="true" />
                <span>{labels.resetZoom}</span>
              </button>
            ) : null}

            {toolbarEnd}
          </div>
        </div>
      ) : null}

      {showMinimap && metrics.allIds.length > 0 ? (
        <div
          ref={minimapRef}
          tabIndex={0}
          role="group"
          aria-roledescription={labels.minimapRoleDescription}
          aria-label={labels.minimapLabel}
          data-slot="minimap"
          onPointerDown={handleMinimapPointerDown}
          onKeyDown={handleMinimapKeyDown}
          className={cx(!unstyled && 'kumi-trace-minimap', classNames?.minimap) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-trace-minimap-bars') || undefined}>
            {metrics.allIds.slice(0, 48).map((id) => {
              const node = metrics.nodeById.get(id)
              if (!node) return null
              const leftPct = (node.offsetMs / effectiveDuration) * 100
              const widthPct = Math.max(0.8, (node.durationMs / effectiveDuration) * 100)
              return (
                <div
                  key={id}
                  data-kind={node.span.kind ?? 'custom'}
                  data-status={node.span.status ?? 'ok'}
                  className={cx(!unstyled && 'kumi-trace-minimap-bar') || undefined}
                  style={{
                    insetInlineStart: `${leftPct}%`,
                    width: `${Math.min(100 - leftPct, widthPct)}%`
                  }}
                />
              )
            })}
          </div>
          {isZoomed || brushPreview ? (
            <div
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-trace-minimap-window') || undefined}
              style={{
                insetInlineStart: `${activeWindow[0] * 100}%`,
                width: `${Math.max(1, (activeWindow[1] - activeWindow[0]) * 100)}%`
              }}
            />
          ) : null}
        </div>
      ) : null}

      <div className={cx(!unstyled && 'kumi-trace-main') || undefined}>
        <div
          ref={gridRef}
          tabIndex={-1}
          data-slot="body"
          className={cx(!unstyled && 'kumi-trace-grid', classNames?.body) || undefined}
        >
          <div
            role="treegrid"
            aria-label={resolvedAriaLabel}
            aria-labelledby={ariaLabelledBy}
            className={cx(!unstyled && 'kumi-trace-table') || undefined}
          >
            {/* Sticky Header Rowgroup */}
            <div
              role="rowgroup"
              className={cx(!unstyled && 'kumi-trace-header-group') || undefined}
            >
              <div
                role="row"
                data-slot="header"
                className={
                  cx(!unstyled && 'kumi-trace-header-row', classNames?.header) || undefined
                }
              >
                <div
                  role="columnheader"
                  className={cx(!unstyled && 'kumi-trace-col-span') || undefined}
                >
                  <span>{labels.spanColumnHeader}</span>
                  <div
                    role="separator"
                    tabIndex={0}
                    aria-orientation="vertical"
                    aria-label={labels.resizeHandleLabel}
                    aria-valuemin={MIN_TREE_WIDTH}
                    aria-valuemax={effectiveMaxTreeWidth}
                    aria-valuenow={activeTreeWidth}
                    onPointerDown={handleDividerPointerDown}
                    onKeyDown={(event) => {
                      const isRtl =
                        typeof window !== 'undefined' &&
                        window.getComputedStyle(event.currentTarget).direction === 'rtl'
                      const step = event.shiftKey ? 32 : 12
                      if (event.key === 'ArrowLeft') {
                        event.preventDefault()
                        setTreeWidth(activeTreeWidth + (isRtl ? step : -step))
                      } else if (event.key === 'ArrowRight') {
                        event.preventDefault()
                        setTreeWidth(activeTreeWidth + (isRtl ? -step : step))
                      } else if (event.key === 'Home') {
                        event.preventDefault()
                        setTreeWidth(MIN_TREE_WIDTH)
                      } else if (event.key === 'End') {
                        event.preventDefault()
                        setTreeWidth(effectiveMaxTreeWidth)
                      }
                    }}
                    className={cx(!unstyled && 'kumi-trace-resize-handle') || undefined}
                  />
                </div>

                <div
                  role="columnheader"
                  aria-label={labels.timelineColumnHeader}
                  className={cx(!unstyled && 'kumi-trace-col-ruler') || undefined}
                >
                  {rulerTicks.map((tick, idx) => (
                    <span
                      key={idx}
                      data-edge={
                        idx === 0 ? 'start' : idx === rulerTicks.length - 1 ? 'end' : undefined
                      }
                      style={{ insetInlineStart: `${tick.pct}%` }}
                      className={cx(!unstyled && 'kumi-trace-ruler-tick') || undefined}
                    >
                      {tick.label}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {rows.length > 0 ? (
              <div
                role="rowgroup"
                className={cx(!unstyled && 'kumi-trace-body-group') || undefined}
              >
                {rows.map((row, index) => {
                  const { node } = row
                  const { span } = node
                  const kind = span.kind ?? 'custom'
                  const status = span.status ?? 'ok'
                  const isSelected = activeSelectedId === span.id
                  const isFocused = effectiveFocusedId === span.id
                  const startPct = ((node.offsetMs - viewStartMs) / viewSpanMs) * 100
                  const endPct =
                    ((node.offsetMs + node.durationMs - viewStartMs) / viewSpanMs) * 100
                  const visibleStart = clamp(startPct, 0, 100)
                  const visibleEnd = clamp(endPct, 0, 100)
                  const barVisible =
                    node.durationMs === 0
                      ? startPct >= 0 && startPct <= 100
                      : endPct > 0 && startPct < 100
                  const widthPct = Math.max(0.6, visibleEnd - visibleStart)
                  const durationLabel = formatTraceDuration(node.durationMs)
                  const labelEstPx = durationLabel.length * 6.5 + 14
                  const barPx = (widthPct / 100) * laneWidthPx
                  const remainingRightPx = ((100 - visibleEnd) / 100) * laneWidthPx
                  const placeLabelInside = barPx >= labelEstPx
                  const placeLabelBefore = !placeLabelInside && remainingRightPx < labelEstPx

                  return (
                    <div
                      key={span.id}
                      data-slot="row"
                      data-span-id={span.id}
                      role="row"
                      tabIndex={isFocused ? 0 : -1}
                      aria-level={row.depth + 1}
                      aria-setsize={row.setSize}
                      aria-posinset={row.posInSet}
                      aria-expanded={row.hasChildren ? row.isExpanded : undefined}
                      aria-selected={isSelected}
                      data-selected={isSelected ? 'true' : undefined}
                      data-context-only={row.isContextOnly ? 'true' : undefined}
                      data-status={status}
                      data-critical={activeShowCritical && row.isCriticalPath ? 'true' : undefined}
                      onFocus={() => setFocusedId(span.id)}
                      onClick={() => {
                        setFocusedId(span.id)
                        setSelected(span.id)
                      }}
                      onKeyDown={(event) => handleRowKeyDown(event, index)}
                      className={cx(!unstyled && 'kumi-trace-row', classNames?.row) || undefined}
                    >
                      {/* Tree Cell */}
                      <div
                        role="gridcell"
                        data-slot="tree-cell"
                        style={{ paddingInlineStart: `${8 + row.depth * 14}px` }}
                        className={
                          cx(!unstyled && 'kumi-trace-tree-cell', classNames?.treeCell) || undefined
                        }
                      >
                        {row.hasChildren ? (
                          <button
                            type="button"
                            tabIndex={-1}
                            aria-label={
                              row.isExpanded
                                ? labels.collapseSpan(span.name)
                                : labels.expandSpan(span.name)
                            }
                            data-expanded={row.isExpanded ? 'true' : 'false'}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={(event) => {
                              event.stopPropagation()
                              toggleExpand(span.id)
                            }}
                            className={cx(!unstyled && 'kumi-trace-chevron-btn') || undefined}
                          >
                            <ChevronRight
                              size={12}
                              aria-hidden="true"
                              className={cx(!unstyled && 'kumi-trace-chevron') || undefined}
                            />
                          </button>
                        ) : (
                          <span
                            aria-hidden="true"
                            className={cx(!unstyled && 'kumi-trace-chevron-spacer') || undefined}
                          />
                        )}

                        <span
                          aria-hidden="true"
                          data-kind={kind}
                          data-status={status}
                          className={cx(!unstyled && 'kumi-trace-kind-dot') || undefined}
                        />

                        <span
                          title={span.name}
                          className={cx(!unstyled && 'kumi-trace-span-name') || undefined}
                        >
                          {span.name}
                        </span>

                        {status === 'error' ? (
                          <AlertCircle
                            size={12}
                            aria-hidden="true"
                            className={cx(!unstyled && 'kumi-trace-error-icon') || undefined}
                          />
                        ) : null}

                        {activeShowCritical && row.isCriticalPath ? (
                          <Flame
                            size={11}
                            aria-hidden="true"
                            className={cx(!unstyled && 'kumi-trace-critical-icon') || undefined}
                          />
                        ) : null}

                        {span.service ? (
                          <span
                            title={span.service}
                            className={cx(!unstyled && 'kumi-trace-service') || undefined}
                          >
                            {span.service}
                          </span>
                        ) : null}
                      </div>

                      {/* Waterfall Lane Cell */}
                      <div
                        role="gridcell"
                        data-slot="timeline-cell"
                        className={
                          cx(!unstyled && 'kumi-trace-lane-cell', classNames?.timelineCell) ||
                          undefined
                        }
                      >
                        <div
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-trace-gridlines') || undefined}
                        >
                          {rulerTicks.slice(1, -1).map((tick, idx) => (
                            <span
                              key={idx}
                              style={{ insetInlineStart: `${tick.pct}%` }}
                              className={cx(!unstyled && 'kumi-trace-gridline') || undefined}
                            />
                          ))}
                        </div>

                        {barVisible ? (
                          <div
                            data-slot="bar"
                            data-kind={kind}
                            data-status={status}
                            data-critical={
                              activeShowCritical && row.isCriticalPath ? 'true' : undefined
                            }
                            style={{
                              insetInlineStart: `${visibleStart}%`,
                              width: `${Math.min(100 - visibleStart, widthPct)}%`
                            }}
                            className={
                              cx(!unstyled && 'kumi-trace-bar', classNames?.bar) || undefined
                            }
                          >
                            {placeLabelInside ? (
                              <span
                                className={
                                  cx(!unstyled && 'kumi-trace-bar-label-inside') || undefined
                                }
                              >
                                {durationLabel}
                              </span>
                            ) : null}
                          </div>
                        ) : null}

                        {/* Viewport-relative event markers along the bar bottom rim (zoom-accurate & never overlap bar text) */}
                        {span.events?.map((evt, evtIdx) => {
                          if (!Number.isFinite(evt.timestampMs)) return null
                          const evtOffset = evt.timestampMs - metrics.minStartMs
                          const evtPct = ((evtOffset - viewStartMs) / viewSpanMs) * 100
                          if (evtPct < 0 || evtPct > 100) return null
                          return (
                            <span
                              key={`${evt.name}-${evtIdx}`}
                              title={`${evt.name} (+${formatTraceDuration(Math.max(0, evtOffset))})`}
                              data-level={evt.level ?? 'info'}
                              style={{ insetInlineStart: `${evtPct}%` }}
                              className={cx(!unstyled && 'kumi-trace-event-marker') || undefined}
                            />
                          )
                        })}

                        {barVisible && !placeLabelInside ? (
                          <span
                            data-align={placeLabelBefore ? 'before' : 'after'}
                            style={{
                              insetInlineStart: placeLabelBefore
                                ? `${Math.max(0, visibleStart)}%`
                                : `${Math.min(100, visibleStart + widthPct)}%`
                            }}
                            className={cx(!unstyled && 'kumi-trace-bar-label-outside') || undefined}
                          >
                            {durationLabel}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : null}
          </div>

          {rows.length === 0 ? (
            <div
              data-slot="empty"
              className={cx(!unstyled && 'kumi-trace-empty', classNames?.empty) || undefined}
            >
              <p className={cx(!unstyled && 'kumi-trace-empty-text') || undefined}>
                {metrics.allIds.length === 0 ? labels.emptyTitle : labels.noMatchesTitle}
              </p>
              {isFiltering ? (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('all')
                    setSearch('')
                    if (searchInputRef.current) {
                      searchInputRef.current.focus()
                    } else {
                      queueMicrotask(() => {
                        const first = metrics.roots[0]?.span.id
                        if (first) focusRow(first)
                      })
                    }
                  }}
                  className={cx(!unstyled && 'kumi-trace-empty-btn') || undefined}
                >
                  {labels.clearFilters}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {showDetails && selectedNode ? (
          <TraceDetailPanel
            key={selectedNode.span.id}
            node={selectedNode}
            minStartMs={metrics.minStartMs}
            isCriticalPath={metrics.criticalPathIds.has(selectedNode.span.id)}
            labels={labels}
            unstyled={unstyled}
            className={classNames?.detail}
            renderSpanDetail={renderSpanDetail}
            renderPayload={renderPayload}
            onClose={handleCloseDetail}
          />
        ) : null}
      </div>
    </div>
  )
}
