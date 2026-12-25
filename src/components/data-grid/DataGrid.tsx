// Linear/Feishu-caliber virtualized interactive DataGrid with sorting, resizing, pinning, filtering, selection, and inline editing.
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Columns3,
  Minus,
  RotateCcw,
  Rows3,
  Rows4,
  Search,
  X
} from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import {
  DirectionAdapter,
  IconButtonAdapter,
  PopoverAdapter,
  SelectAdapter,
  useAdapterDirection,
  useIsomorphicLayoutEffect,
  VISUALLY_HIDDEN_STYLE
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, mergeRefs } from '../../utils/index.js'
import {
  buildRowOffsets,
  computeVariableVirtualRange,
  EXPAND_COLUMN_WIDTH,
  filterIndexedRows,
  formatCellText,
  getCellRawValue,
  getColumnHeaderText,
  resolveColumnLayouts,
  SELECTION_COLUMN_WIDTH,
  sortIndexedRows,
  toggleSortColumn,
  type ResolvedColumnLayout
} from './gridUtils.js'
import {
  DEFAULT_DATA_GRID_LABELS,
  type DataGridColumn,
  type DataGridDensity,
  type DataGridLabels,
  type DataGridPinSide,
  type DataGridProps,
  type DataGridSortItem
} from './types.js'

const EMPTY_SORTING: readonly DataGridSortItem[] = []
const EMPTY_STRINGS: readonly string[] = []
const EMPTY_WIDTHS: Readonly<Record<string, number>> = {}
const DEFAULT_OVERSCAN = 8
const SELECTION_BAR_CLEARANCE = 54
const INTERACTIVE_ROW_TARGET_SELECTOR =
  'button, input, textarea, a, select, [role="button"], [role="checkbox"], [contenteditable="true"]'

interface ResizeSession {
  readonly pointerId: number
  readonly columnId: string
  readonly pinSide: DataGridPinSide
  readonly startClientX: number
  readonly startWidth: number
  readonly minWidth: number
  readonly maxWidth: number
  readonly initialWidths: Readonly<Record<string, number>>
}

interface EditingCellState {
  readonly rowId: string
  readonly columnId: string
  readonly initialDraft: string
  readonly draft: string
}

export function DataGrid<TRow>({
  rows,
  columns,
  getRowId,
  sorting: controlledSorting,
  defaultSorting = EMPTY_SORTING,
  onSortingChange,
  searchQuery: controlledSearch,
  defaultSearchQuery = '',
  onSearchQueryChange,
  filterRow,
  columnWidths: controlledWidths,
  defaultColumnWidths = EMPTY_WIDTHS,
  onColumnWidthsChange,
  hiddenColumnIds: controlledHiddenIds,
  defaultHiddenColumnIds = EMPTY_STRINGS,
  onHiddenColumnIdsChange,
  selectionMode = 'none',
  selectedRowIds: controlledSelectedIds,
  defaultSelectedRowIds = EMPTY_STRINGS,
  onSelectedRowIdsChange,
  expandedRowIds: controlledExpandedIds,
  defaultExpandedRowIds = EMPTY_STRINGS,
  onExpandedRowIdsChange,
  renderExpandedRow,
  onCellCommit,
  onRowClick,
  onRowDoubleClick,
  density: controlledDensity,
  defaultDensity,
  onDensityChange,
  rowHeight: propRowHeight,
  overscan = DEFAULT_OVERSCAN,
  toolbar = true,
  footer = true,
  toolbarStart,
  toolbarEnd,
  renderSelectionActions,
  loading = false,
  emptyState,
  striped = false,
  bordered = true,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  style,
  dir,
  ref,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  ...rest
}: DataGridProps<TRow>): ReactNode {
  const { dir: providerDir, density: providerDensity } = useKumi()
  const adapterDir = useAdapterDirection()
  const explicitDir = dir === 'rtl' || dir === 'ltr' ? dir : undefined
  const contextDir: 'ltr' | 'rtl' = adapterDir === 'rtl' || providerDir === 'rtl' ? 'rtl' : 'ltr'
  const rootRef = useRef<HTMLDivElement | null>(null)
  const mergedRootRef = useMemo(() => mergeRefs(rootRef, ref), [ref])
  const [inheritedDir, setInheritedDir] = useState<'ltr' | 'rtl' | null>(null)

  useIsomorphicLayoutEffect(() => {
    if (explicitDir !== undefined) {
      setInheritedDir((prev) => (prev === null ? prev : null))
      return
    }
    const detected = resolveDomDirection(rootRef.current)
    setInheritedDir((prev) => (prev === detected ? prev : detected))
  }, [explicitDir, contextDir])

  const effectiveDir: 'ltr' | 'rtl' = explicitDir ?? inheritedDir ?? contextDir
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const searchComposingRef = useRef(false)
  const labels = useMemo<DataGridLabels>(
    () => ({ ...DEFAULT_DATA_GRID_LABELS, ...customLabels }),
    [customLabels]
  )

  // Controlled / uncontrolled state pairs
  const [uncontrolledSorting, setUncontrolledSorting] =
    useState<readonly DataGridSortItem[]>(defaultSorting)
  const sorting = controlledSorting ?? uncontrolledSorting
  const setSorting = useCallback(
    (next: readonly DataGridSortItem[]) => {
      if (controlledSorting === undefined) setUncontrolledSorting(next)
      onSortingChange?.(next)
    },
    [controlledSorting, onSortingChange]
  )

  const [uncontrolledSearch, setUncontrolledSearch] = useState(defaultSearchQuery)
  const searchQuery = controlledSearch ?? uncontrolledSearch
  const setSearchQuery = useCallback(
    (next: string) => {
      if (controlledSearch === undefined) setUncontrolledSearch(next)
      onSearchQueryChange?.(next)
    },
    [controlledSearch, onSearchQueryChange]
  )

  const [uncontrolledWidths, setUncontrolledWidths] =
    useState<Readonly<Record<string, number>>>(defaultColumnWidths)
  const columnWidths = controlledWidths ?? uncontrolledWidths
  const setColumnWidths = useCallback(
    (next: Readonly<Record<string, number>>) => {
      if (controlledWidths === undefined) setUncontrolledWidths(next)
      onColumnWidthsChange?.(next)
    },
    [controlledWidths, onColumnWidthsChange]
  )

  const [uncontrolledHiddenIds, setUncontrolledHiddenIds] =
    useState<readonly string[]>(defaultHiddenColumnIds)
  const hiddenColumnIds = controlledHiddenIds ?? uncontrolledHiddenIds
  const setHiddenColumnIds = useCallback(
    (next: readonly string[]) => {
      if (controlledHiddenIds === undefined) setUncontrolledHiddenIds(next)
      onHiddenColumnIdsChange?.(next)
    },
    [controlledHiddenIds, onHiddenColumnIdsChange]
  )

  const [uncontrolledSelectedIds, setUncontrolledSelectedIds] =
    useState<readonly string[]>(defaultSelectedRowIds)
  const selectedRowIds = controlledSelectedIds ?? uncontrolledSelectedIds
  const setSelectedRowIds = useCallback(
    (next: readonly string[]) => {
      if (controlledSelectedIds === undefined) setUncontrolledSelectedIds(next)
      onSelectedRowIdsChange?.(next)
    },
    [controlledSelectedIds, onSelectedRowIdsChange]
  )

  const [uncontrolledExpandedIds, setUncontrolledExpandedIds] =
    useState<readonly string[]>(defaultExpandedRowIds)
  const expandedRowIds = controlledExpandedIds ?? uncontrolledExpandedIds
  const setExpandedRowIds = useCallback(
    (next: readonly string[]) => {
      if (controlledExpandedIds === undefined) setUncontrolledExpandedIds(next)
      onExpandedRowIdsChange?.(next)
    },
    [controlledExpandedIds, onExpandedRowIdsChange]
  )

  // Live reactivity to <KumiProvider density> unless user or prop explicitly overrides it.
  const [userDensity, setUserDensity] = useState<DataGridDensity | undefined>(defaultDensity)
  const density = controlledDensity ?? userDensity ?? providerDensity
  const toggleDensity = useCallback(() => {
    const next: DataGridDensity = density === 'compact' ? 'comfortable' : 'compact'
    if (controlledDensity === undefined) setUserDensity(next)
    onDensityChange?.(next)
  }, [density, controlledDensity, onDensityChange])

  const rowHeight = propRowHeight ?? (density === 'compact' ? 32 : 40)

  // Visible columns & sticky geometry
  const hiddenSet = useMemo(() => new Set(hiddenColumnIds), [hiddenColumnIds])
  const visibleColumns = useMemo(
    () => columns.filter((col) => !hiddenSet.has(col.id) || col.hideable === false),
    [columns, hiddenSet]
  )

  const hasSelectionColumn = selectionMode !== 'none'
  const hasExpandColumn = Boolean(renderExpandedRow)
  const leadingOffset =
    (hasSelectionColumn ? SELECTION_COLUMN_WIDTH : 0) + (hasExpandColumn ? EXPAND_COLUMN_WIDTH : 0)

  const {
    ordered: columnLayouts,
    totalWidth,
    leadingPinnedWidth,
    trailingPinnedWidth
  } = useMemo(
    () => resolveColumnLayouts(visibleColumns, columnWidths, leadingOffset),
    [visibleColumns, columnWidths, leadingOffset]
  )

  const stretchableColumnIds = useMemo(() => {
    const unpinned = columnLayouts.filter((layout) => layout.pinSide === false)
    if (unpinned.length === 0) return new Set<string>()
    const nonResized = unpinned.filter((layout) => !(layout.column.id in columnWidths))
    if (nonResized.length > 0) {
      return new Set(nonResized.map((layout) => layout.column.id))
    }
    const lastUnpinned = unpinned[unpinned.length - 1]
    return lastUnpinned ? new Set([lastUnpinned.column.id]) : new Set<string>()
  }, [columnLayouts, columnWidths])

  // Compute stable row IDs ONCE before filtering & sorting so selection and expansion always match.
  const rawEntries = useMemo(
    () => rows.map((row, idx) => ({ row, id: getRowId(row, idx) })),
    [rows, getRowId]
  )

  const filteredEntries = useMemo(
    () => filterIndexedRows(rawEntries, columns, searchQuery, filterRow),
    [rawEntries, columns, searchQuery, filterRow]
  )

  const processedEntries = useMemo(
    () =>
      sortIndexedRows(filteredEntries, columns, sorting).map((entry, idx) => ({
        row: entry.row,
        id: entry.id,
        index: idx
      })),
    [filteredEntries, columns, sorting]
  )

  // Selection & expansion sets
  const selectedSet = useMemo(() => new Set(selectedRowIds), [selectedRowIds])
  const expandedSet = useMemo(() => new Set(expandedRowIds), [expandedRowIds])
  const lastSelectedRowIdRef = useRef<string | null>(null)

  const selectedRows = useMemo(() => {
    if (selectedSet.size === 0) return []
    const matched: TRow[] = []
    for (const entry of rawEntries) {
      if (selectedSet.has(entry.id)) matched.push(entry.row)
    }
    return matched
  }, [rawEntries, selectedSet])

  const hasSelectionBar = (toolbar || Boolean(renderSelectionActions)) && selectedRows.length > 0
  const selectionBarClearance = hasSelectionBar && !unstyled ? SELECTION_BAR_CLEARANCE : 0

  // Measured expanded row heights for variable-height virtualization
  const expandedHeightsRef = useRef<Map<string, number>>(new Map())
  const [expandedMeasureVersion, setExpandedMeasureVersion] = useState(0)
  const handleExpandedHeightMeasure = useCallback((rowId: string, height: number) => {
    const prev = expandedHeightsRef.current.get(rowId)
    if (prev !== undefined && Math.abs(prev - height) < 1) return
    expandedHeightsRef.current.set(rowId, height)
    setExpandedMeasureVersion((v) => v + 1)
  }, [])

  // Prune cached expanded heights for removed rows so memory stays bounded across dataset updates.
  useEffect(() => {
    const heights = expandedHeightsRef.current
    if (heights.size === 0) return
    const activeIds = new Set(rawEntries.map((entry) => entry.id))
    for (const id of heights.keys()) {
      if (!activeIds.has(id)) {
        heights.delete(id)
      }
    }
  }, [rawEntries])

  const rowOffsets = useMemo(() => {
    void expandedMeasureVersion
    return buildRowOffsets(processedEntries, rowHeight, expandedSet, expandedHeightsRef.current)
  }, [processedEntries, rowHeight, expandedSet, expandedMeasureVersion])

  // Virtualization, sticky header & horizontal scroll metrics
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const headerRef = useRef<HTMLDivElement | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [headerHeight, setHeaderHeight] = useState(0)
  const [scrollEdges, setScrollEdges] = useState<{
    readonly scrolledStart: boolean
    readonly scrolledEnd: boolean
  }>({ scrolledStart: false, scrolledEnd: false })

  const syncScrollMetrics = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const nextTop = el.scrollTop
    const nextH = el.clientHeight
    const nextW = el.clientWidth
    const nextHeaderH = headerRef.current?.offsetHeight ?? 0

    setScrollTop((prev) => (Math.abs(prev - nextTop) >= 1 ? nextTop : prev))
    setViewportHeight((prev) => (prev === nextH ? prev : nextH))
    setViewportWidth((prev) => (prev === nextW ? prev : nextW))
    setHeaderHeight((prev) => (prev === nextHeaderH ? prev : nextHeaderH))

    const maxScrollX = Math.max(0, el.scrollWidth - el.clientWidth)
    const absScrollLeft = Math.abs(el.scrollLeft)
    const scrolledStart = maxScrollX > 1 && absScrollLeft > 1
    const scrolledEnd = maxScrollX > 1 && absScrollLeft < maxScrollX - 1
    setScrollEdges((prev) =>
      prev.scrolledStart === scrolledStart && prev.scrolledEnd === scrolledEnd
        ? prev
        : { scrolledStart, scrolledEnd }
    )
  }, [])

  // Mount ResizeObserver once so column resizing never tears it down at 60Hz.
  useIsomorphicLayoutEffect(() => {
    syncScrollMetrics()
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncScrollMetrics)
    observer.observe(el)
    return () => observer.disconnect()
  }, [syncScrollMetrics])

  // Re-sync scroll edge flags whenever layout dimensions change.
  useIsomorphicLayoutEffect(() => {
    syncScrollMetrics()
  }, [syncScrollMetrics, totalWidth, processedEntries.length, expandedRowIds.length, density])

  const availableViewportHeight = Math.max(0, viewportHeight - headerHeight)
  const totalBodyHeight = rowOffsets[rowOffsets.length - 1] ?? 0

  // Reset scroll to top when search query changes so filtered results are immediately visible.
  const prevSearchRef = useRef(searchQuery)
  useIsomorphicLayoutEffect(() => {
    if (prevSearchRef.current !== searchQuery) {
      prevSearchRef.current = searchQuery
      const el = scrollRef.current
      if (el && el.scrollTop !== 0) {
        el.scrollTop = 0
      }
      setScrollTop(0)
    }
  }, [searchQuery])

  // Clamp scrollTop when dataset shrinks while scrolled deep (eliminates blank-screen drift).
  useIsomorphicLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || availableViewportHeight <= 0) return
    const maxScrollTop = Math.max(
      0,
      totalBodyHeight + selectionBarClearance - availableViewportHeight
    )
    if (el.scrollTop > maxScrollTop + 1) {
      el.scrollTop = maxScrollTop
      setScrollTop(maxScrollTop)
    } else if (scrollTop > maxScrollTop + 1) {
      setScrollTop(maxScrollTop)
    }
  }, [totalBodyHeight, selectionBarClearance, availableViewportHeight, scrollTop])

  const virtualRange = useMemo(
    () => computeVariableVirtualRange(rowOffsets, scrollTop, availableViewportHeight, overscan),
    [rowOffsets, scrollTop, availableViewportHeight, overscan]
  )

  const visibleSlice = useMemo(
    () => processedEntries.slice(virtualRange.startIndex, virtualRange.endIndex),
    [processedEntries, virtualRange.startIndex, virtualRange.endIndex]
  )

  // Compute exact ARIA row counts & offsets accounting for loading/empty status rows and expanded detail rows.
  const { totalAriaRowCount, expandedBeforeVisibleStart } = useMemo(() => {
    if (loading || processedEntries.length === 0) {
      return {
        totalAriaRowCount: 2,
        expandedBeforeVisibleStart: 0
      }
    }
    if (!hasExpandColumn || expandedSet.size === 0) {
      return {
        totalAriaRowCount: processedEntries.length + 1,
        expandedBeforeVisibleStart: 0
      }
    }
    let totalExpanded = 0
    let beforeStart = 0
    for (let i = 0; i < processedEntries.length; i += 1) {
      const entry = processedEntries[i]
      if (entry && expandedSet.has(entry.id)) {
        totalExpanded += 1
        if (i < virtualRange.startIndex) {
          beforeStart += 1
        }
      }
    }
    return {
      totalAriaRowCount: processedEntries.length + totalExpanded + 1,
      expandedBeforeVisibleStart: beforeStart
    }
  }, [loading, hasExpandColumn, expandedSet, processedEntries, virtualRange.startIndex])

  const visibleSelectedCount = useMemo(() => {
    let count = 0
    for (const entry of processedEntries) {
      if (selectedSet.has(entry.id)) count += 1
    }
    return count
  }, [processedEntries, selectedSet])

  const allVisibleSelected =
    processedEntries.length > 0 && visibleSelectedCount === processedEntries.length
  const someVisibleSelected =
    visibleSelectedCount > 0 && visibleSelectedCount < processedEntries.length

  const toggleSelectAll = useCallback(() => {
    if (selectionMode !== 'multiple' || loading || processedEntries.length === 0) return
    if (allVisibleSelected) {
      const visibleIds = new Set(processedEntries.map((e) => e.id))
      setSelectedRowIds(selectedRowIds.filter((id) => !visibleIds.has(id)))
    } else {
      const merged = new Set(selectedRowIds)
      for (const entry of processedEntries) merged.add(entry.id)
      setSelectedRowIds(Array.from(merged))
    }
  }, [
    selectionMode,
    loading,
    allVisibleSelected,
    processedEntries,
    selectedRowIds,
    setSelectedRowIds
  ])

  const toggleRowSelection = useCallback(
    (rowId: string, rowIndex: number, shiftKey: boolean) => {
      if (selectionMode === 'none') return
      if (selectionMode === 'single') {
        setSelectedRowIds(selectedSet.has(rowId) ? [] : [rowId])
        lastSelectedRowIdRef.current = rowId
        return
      }

      if (shiftKey && lastSelectedRowIdRef.current !== null) {
        const anchorIndex = processedEntries.findIndex(
          (item) => item.id === lastSelectedRowIdRef.current
        )
        if (anchorIndex >= 0) {
          const start = Math.min(anchorIndex, rowIndex)
          const end = Math.max(anchorIndex, rowIndex)
          const next = new Set(selectedRowIds)
          for (let i = start; i <= end; i += 1) {
            const item = processedEntries[i]
            if (item) next.add(item.id)
          }
          setSelectedRowIds(Array.from(next))
          return
        }
      }

      const next = new Set(selectedRowIds)
      if (next.has(rowId)) {
        next.delete(rowId)
      } else {
        next.add(rowId)
      }
      setSelectedRowIds(Array.from(next))
      lastSelectedRowIdRef.current = rowId
    },
    [selectionMode, selectedSet, selectedRowIds, processedEntries, setSelectedRowIds]
  )

  const toggleRowExpand = useCallback(
    (rowId: string) => {
      const next = new Set(expandedRowIds)
      if (next.has(rowId)) next.delete(rowId)
      else next.add(rowId)
      setExpandedRowIds(Array.from(next))
    },
    [expandedRowIds, setExpandedRowIds]
  )

  // Column resize pointer + keyboard gesture with full safety guards
  const resizeSessionRef = useRef<ResizeSession | null>(null)
  const [resizingColumnId, setResizingColumnId] = useState<string | null>(null)

  const cancelResize = useCallback(() => {
    const session = resizeSessionRef.current
    if (!session) return
    resizeSessionRef.current = null
    setResizingColumnId(null)
    setColumnWidths(session.initialWidths)
  }, [setColumnWidths])

  useEffect(() => {
    if (!resizingColumnId) return
    const onBlur = (): void => cancelResize()
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancelResize()
      }
    }
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [resizingColumnId, cancelResize])

  const handleResizePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
    layout: ResolvedColumnLayout<TRow>
  ): void => {
    if (!event.isPrimary || event.button !== 0 || resizeSessionRef.current !== null) return
    event.stopPropagation()
    event.preventDefault()
    const renderedWidth = Math.round(
      event.currentTarget.parentElement?.getBoundingClientRect().width ?? 0
    )
    const startWidth =
      renderedWidth > 0 ? clamp(renderedWidth, layout.minWidth, layout.maxWidth) : layout.width
    resizeSessionRef.current = {
      pointerId: event.pointerId,
      columnId: layout.column.id,
      pinSide: layout.pinSide,
      startClientX: event.clientX,
      startWidth,
      minWidth: layout.minWidth,
      maxWidth: layout.maxWidth,
      initialWidths: columnWidths
    }
    setResizingColumnId(layout.column.id)
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Why: Synthetic jsdom pointer events may not have a registered OS pointerId.
    }
  }

  const handleResizePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const session = resizeSessionRef.current
    if (!session || session.pointerId !== event.pointerId) return
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      cancelResize()
      return
    }
    const rawDelta = event.clientX - session.startClientX
    const dirSign =
      resolveLiveDirection(event.currentTarget, explicitDir, effectiveDir) === 'rtl' ? -1 : 1
    // Right-pinned columns place the resize handle on their leading edge, so dragging toward start widens them.
    const sideSign = session.pinSide === 'right' ? -1 : 1
    const delta = rawDelta * dirSign * sideSign
    const nextWidth = Math.round(
      clamp(session.startWidth + delta, session.minWidth, session.maxWidth)
    )
    setColumnWidths({
      ...session.initialWidths,
      [session.columnId]: nextWidth
    })
  }

  const handleResizePointerEnd = (
    event: ReactPointerEvent<HTMLDivElement>,
    canceled: boolean
  ): void => {
    const session = resizeSessionRef.current
    if (!session || session.pointerId !== event.pointerId) return
    // Clear session ref BEFORE releasePointerCapture so any synchronous lostpointercapture cannot revert a completed resize.
    resizeSessionRef.current = null
    setResizingColumnId(null)
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // Why: Pointer capture may already have been released on blur/cancel.
    }
    if (canceled) {
      setColumnWidths(session.initialWidths)
    }
  }

  const handleResetColumnWidth = (columnId: string): void => {
    if (!(columnId in columnWidths)) return
    const next: Record<string, number> = {}
    for (const [key, val] of Object.entries(columnWidths)) {
      if (key !== columnId) next[key] = val
    }
    setColumnWidths(next)
  }

  const handleResizeKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
    layout: ResolvedColumnLayout<TRow>
  ): void => {
    const step = event.shiftKey ? 48 : 16
    const dirSign =
      resolveLiveDirection(event.currentTarget, explicitDir, effectiveDir) === 'rtl' ? -1 : 1
    const sideSign = layout.pinSide === 'right' ? -1 : 1
    const rightDelta = step * dirSign * sideSign

    if (event.key === 'ArrowRight') {
      event.preventDefault()
      event.stopPropagation()
      const nextWidth = Math.round(
        clamp(layout.width + rightDelta, layout.minWidth, layout.maxWidth)
      )
      setColumnWidths({ ...columnWidths, [layout.column.id]: nextWidth })
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      event.stopPropagation()
      const nextWidth = Math.round(
        clamp(layout.width - rightDelta, layout.minWidth, layout.maxWidth)
      )
      setColumnWidths({ ...columnWidths, [layout.column.id]: nextWidth })
    } else if (event.key === 'Home') {
      event.preventDefault()
      event.stopPropagation()
      setColumnWidths({ ...columnWidths, [layout.column.id]: layout.minWidth })
    } else if (event.key === 'End') {
      event.preventDefault()
      event.stopPropagation()
      setColumnWidths({ ...columnWidths, [layout.column.id]: layout.maxWidth })
    } else if (event.key === 'Enter' || event.key === '0') {
      event.preventDefault()
      event.stopPropagation()
      handleResetColumnWidth(layout.column.id)
    }
  }

  // Inline cell editing state (single-settlement ref prevents Enter/Tab + blur double-commit)
  const [editingCell, setEditingCell] = useState<EditingCellState | null>(null)
  const editSettledRef = useRef(false)
  const isComposingRef = useRef(false)
  const editInputRef = useRef<HTMLInputElement | null>(null)
  const editSelectWrapRef = useRef<HTMLDivElement | null>(null)

  const editingColumn = useMemo(
    () => (editingCell ? columns.find((col) => col.id === editingCell.columnId) : undefined),
    [editingCell, columns]
  )
  const isSelectEditing =
    editingColumn?.editKind === 'select' &&
    Boolean(editingColumn.editOptions && editingColumn.editOptions.length > 0)

  useEffect(() => {
    if (!editingCell) return
    if (editInputRef.current) {
      editInputRef.current.focus()
      if (editInputRef.current.type !== 'number') {
        editInputRef.current.select()
      }
      return
    }
    const active = typeof document !== 'undefined' ? document.activeElement : null
    if (active instanceof Element && active.closest('.kumi-select-popup, [role="listbox"]')) {
      return
    }
    const trigger = editSelectWrapRef.current?.querySelector<HTMLElement>(
      'button, [role="combobox"]'
    )
    trigger?.focus()
  }, [editingCell?.rowId, editingCell?.columnId])

  // Clear edit state if the edited row disappears from processedEntries (e.g., external update or filter).
  useEffect(() => {
    if (!editingCell) return
    const exists = processedEntries.some((entry) => entry.id === editingCell.rowId)
    if (!exists) {
      editSettledRef.current = true
      setEditingCell(null)
    }
  }, [editingCell, processedEntries])

  const startCellEdit = useCallback(
    (row: TRow, rowId: string, column: DataGridColumn<TRow>) => {
      if (!column.editable || !onCellCommit) return
      editSettledRef.current = false
      const initial = column.editValue
        ? column.editValue(row)
        : formatCellText(getCellRawValue(row, column))
      setEditingCell({
        rowId,
        columnId: column.id,
        initialDraft: initial,
        draft: initial
      })
    },
    [onCellCommit]
  )

  const cancelCellEdit = useCallback(() => {
    editSettledRef.current = true
    setEditingCell(null)
  }, [])

  // Dismiss inline select editing cleanly when clicking outside both the cell editor and its portaled listbox popup.
  useEffect(() => {
    if (!editingCell || !isSelectEditing || typeof document === 'undefined') return
    const handleOutsidePointerDown = (event: PointerEvent): void => {
      const target = event.target instanceof Element ? event.target : null
      if (!target) return
      if (editSelectWrapRef.current?.contains(target)) return
      if (target.closest('.kumi-select-popup, [role="listbox"], [role="option"]')) return
      cancelCellEdit()
    }
    document.addEventListener('pointerdown', handleOutsidePointerDown, true)
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown, true)
  }, [editingCell, isSelectEditing, cancelCellEdit])

  const commitCellEdit = useCallback(
    (row: TRow, columnId: string, initialDraft: string, draft: string) => {
      if (editSettledRef.current) return
      editSettledRef.current = true
      setEditingCell(null)
      if (draft !== initialDraft) {
        onCellCommit?.(row, columnId, draft)
      }
    },
    [onCellCommit]
  )

  // Roving cell focus & keyboard grid navigation (virtualized vertical + horizontal scroll-into-view)
  const [activeCell, setActiveCell] = useState<{
    readonly rowIndex: number
    readonly colIndex: number
  }>({ rowIndex: 0, colIndex: 0 })
  const pendingFocusRef = useRef<{
    readonly rowIndex: number
    readonly colIndex: number
  } | null>(null)

  useIsomorphicLayoutEffect(() => {
    const pending = pendingFocusRef.current
    if (!pending) return
    const cellEl = scrollRef.current?.querySelector<HTMLElement>(
      `[data-row-index="${pending.rowIndex}"][data-col-index="${pending.colIndex}"]`
    )
    if (cellEl) {
      pendingFocusRef.current = null
      cellEl.focus({ preventScroll: true })
    }
  }, [activeCell, virtualRange.startIndex, virtualRange.endIndex])

  const focusGridCell = useCallback(
    (nextRowIndex: number, nextColIndex: number) => {
      if (processedEntries.length === 0 || columnLayouts.length === 0) return
      const clampedRow = clamp(nextRowIndex, 0, processedEntries.length - 1)
      const clampedCol = clamp(nextColIndex, 0, columnLayouts.length - 1)
      pendingFocusRef.current = { rowIndex: clampedRow, colIndex: clampedCol }
      setActiveCell({ rowIndex: clampedRow, colIndex: clampedCol })

      const scrollEl = scrollRef.current
      if (scrollEl) {
        // Vertical scroll-into-view accounting for sticky header, variable expanded rows, and floating selection bar.
        const effViewportH = Math.max(0, scrollEl.clientHeight - headerHeight)
        if (effViewportH > 0) {
          const visibleBottomLimit =
            effViewportH > selectionBarClearance
              ? effViewportH - selectionBarClearance
              : effViewportH
          const targetTop = rowOffsets[clampedRow] ?? clampedRow * rowHeight
          const targetBottom = targetTop + rowHeight
          let nextScrollTop = scrollEl.scrollTop
          if (targetTop < scrollEl.scrollTop) {
            nextScrollTop = targetTop
          } else if (targetBottom > scrollEl.scrollTop + visibleBottomLimit) {
            nextScrollTop = Math.max(0, targetBottom - visibleBottomLimit)
          }
          if (Math.abs(nextScrollTop - scrollEl.scrollTop) >= 1) {
            scrollEl.scrollTop = nextScrollTop
            setScrollTop(nextScrollTop)
          }
        }

        // Horizontal scroll-into-view for non-pinned columns clearing both left and right pinned edges.
        const targetLayout = columnLayouts[clampedCol]
        if (targetLayout && targetLayout.pinSide === false && scrollEl.clientWidth > 0) {
          const absScroll = Math.abs(scrollEl.scrollLeft)
          const visibleStart = absScroll + leadingPinnedWidth
          const visibleEnd = absScroll + scrollEl.clientWidth - trailingPinnedWidth
          const cellStart = targetLayout.contentOffset
          const cellEnd = cellStart + targetLayout.width
          let nextAbsScroll = absScroll
          if (cellStart < visibleStart) {
            nextAbsScroll = Math.max(0, cellStart - leadingPinnedWidth)
          } else if (cellEnd > visibleEnd) {
            nextAbsScroll = Math.max(0, cellEnd - (scrollEl.clientWidth - trailingPinnedWidth))
          }
          if (Math.abs(nextAbsScroll - absScroll) >= 1) {
            const liveDir = resolveLiveDirection(scrollEl, explicitDir, effectiveDir)
            scrollEl.scrollLeft = liveDir === 'rtl' ? -nextAbsScroll : nextAbsScroll
          }
        }
      }

      // If the target cell is already mounted in the current window, focus it immediately after state sync.
      const existing = scrollRef.current?.querySelector<HTMLElement>(
        `[data-row-index="${clampedRow}"][data-col-index="${clampedCol}"]`
      )
      if (existing) {
        pendingFocusRef.current = null
        existing.focus({ preventScroll: true })
      }
    },
    [
      processedEntries.length,
      columnLayouts,
      headerHeight,
      selectionBarClearance,
      rowOffsets,
      rowHeight,
      leadingPinnedWidth,
      trailingPinnedWidth,
      explicitDir,
      effectiveDir
    ]
  )

  // Observe inline SelectAdapter trigger's aria-expanded state so closing the popup via
  // Escape, re-selecting the same option, or external dismiss always exits cell editing cleanly.
  useEffect(() => {
    if (!editingCell || !isSelectEditing || typeof document === 'undefined') return
    const wrap = editSelectWrapRef.current
    if (!wrap) return
    const trigger = wrap.querySelector<HTMLElement>('[role="combobox"], button')
    if (!trigger) return

    let wasOpen = trigger.getAttribute('aria-expanded') === 'true'
    const dismissIfClosed = (): void => {
      const isOpen = trigger.getAttribute('aria-expanded') === 'true'
      if (isOpen) {
        wasOpen = true
        return
      }
      if (!wasOpen || editSettledRef.current) return
      const cellEl = wrap.closest<HTMLElement>('[data-row-index][data-col-index]')
      const rowIdx = cellEl ? Number(cellEl.getAttribute('data-row-index')) : Number.NaN
      const colIdx = cellEl ? Number(cellEl.getAttribute('data-col-index')) : Number.NaN
      const active = document.activeElement
      const shouldRestoreFocus =
        !active ||
        active === document.body ||
        wrap.contains(active) ||
        Boolean(active.closest('.kumi-select-popup, [role="listbox"]'))
      cancelCellEdit()
      if (shouldRestoreFocus && Number.isInteger(rowIdx) && Number.isInteger(colIdx)) {
        focusGridCell(rowIdx, colIdx)
      }
    }

    if (typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(dismissIfClosed)
    observer.observe(trigger, {
      attributes: true,
      attributeFilter: ['aria-expanded']
    })
    return () => observer.disconnect()
  }, [editingCell?.rowId, editingCell?.columnId, isSelectEditing, cancelCellEdit, focusGridCell])

  const handleCellKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
    row: TRow,
    rowId: string,
    rowIndex: number,
    colIndex: number,
    column: DataGridColumn<TRow>
  ): void => {
    if (editingCell?.rowId === rowId && editingCell.columnId === column.id) {
      return
    }
    const target = event.target instanceof Element ? event.target : null
    if (
      target &&
      target !== event.currentTarget &&
      target.closest(INTERACTIVE_ROW_TARGET_SELECTOR)
    ) {
      return
    }

    const liveDir = resolveLiveDirection(event.currentTarget, explicitDir, effectiveDir)
    const stepRight = liveDir === 'rtl' ? -1 : 1
    const mod = event.metaKey || event.ctrlKey

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        focusGridCell(rowIndex + 1, colIndex)
        break
      case 'ArrowUp':
        event.preventDefault()
        focusGridCell(rowIndex - 1, colIndex)
        break
      case 'ArrowRight':
        event.preventDefault()
        focusGridCell(rowIndex, colIndex + stepRight)
        break
      case 'ArrowLeft':
        event.preventDefault()
        focusGridCell(rowIndex, colIndex - stepRight)
        break
      case 'Home':
        event.preventDefault()
        focusGridCell(mod ? 0 : rowIndex, 0)
        break
      case 'End':
        event.preventDefault()
        focusGridCell(mod ? processedEntries.length - 1 : rowIndex, columnLayouts.length - 1)
        break
      case 'PageDown': {
        event.preventDefault()
        const pageStep = Math.max(1, Math.floor((availableViewportHeight || 360) / rowHeight))
        focusGridCell(rowIndex + pageStep, colIndex)
        break
      }
      case 'PageUp': {
        event.preventDefault()
        const pageStep = Math.max(1, Math.floor((availableViewportHeight || 360) / rowHeight))
        focusGridCell(rowIndex - pageStep, colIndex)
        break
      }
      case ' ':
        if (selectionMode !== 'none') {
          event.preventDefault()
          toggleRowSelection(rowId, rowIndex, event.shiftKey)
        }
        break
      case 'Enter':
      case 'F2':
        if (column.editable && onCellCommit) {
          event.preventDefault()
          startCellEdit(row, rowId, column)
        }
        break
    }
  }

  // Clamp roving tabIndex into the currently mounted virtual slice so Tab always reaches the grid body.
  const effectiveRovingRow =
    visibleSlice.length > 0
      ? clamp(
          activeCell.rowIndex,
          virtualRange.startIndex,
          Math.max(virtualRange.startIndex, virtualRange.endIndex - 1)
        )
      : 0
  const effectiveRovingCol =
    columnLayouts.length > 0 ? clamp(activeCell.colIndex, 0, columnLayouts.length - 1) : 0

  // Hideable column metadata for opaque multi-toggle Popover
  const hideableColumns = useMemo(() => columns.filter((col) => col.hideable !== false), [columns])
  const hasColumnCustomizations = hiddenColumnIds.length > 0 || Object.keys(columnWidths).length > 0
  const showColumnsTrigger = hideableColumns.length > 0 || hasColumnCustomizations

  const sortMap = useMemo(() => {
    const map = new Map<string, { readonly direction: 'asc' | 'desc'; readonly order: number }>()
    sorting.forEach((item, idx) => {
      map.set(item.columnId, { direction: item.direction, order: idx + 1 })
    })
    return map
  }, [sorting])

  const totalColCount =
    columnLayouts.length + (hasSelectionColumn ? 1 : 0) + (hasExpandColumn ? 1 : 0)

  const hasLeftPinned = columnLayouts.some((l) => l.pinSide === 'left')
  const showLeadingShadow = scrollEdges.scrolledStart && !hasLeftPinned

  const scrollContainerStyle = useMemo<CSSProperties | undefined>(() => {
    if (viewportWidth <= 0) return undefined
    const customVars: Record<string, string> = {
      '--_kumi-grid-viewport-w': `${viewportWidth}px`
    }
    // Why: React's CSSProperties does not index private `--_*` custom properties directly.
    return customVars as CSSProperties
  }, [viewportWidth])

  const columnsPopover = showColumnsTrigger ? (
    <PopoverAdapter
      side="bottom"
      align="end"
      sideOffset={6}
      unstyled={unstyled}
      ariaLabel={labels.columns}
      popupClassName={cx(!unstyled && 'kumi-grid-columns-popover') || undefined}
      trigger={
        <IconButtonAdapter
          label={labels.columns}
          icon={<Columns3 size={14} aria-hidden="true" />}
          showTooltip={false}
          unstyled={unstyled}
        />
      }
    >
      <div className={cx(!unstyled && 'kumi-grid-columns-list') || undefined}>
        {hideableColumns.map((col) => {
          const isVisible = !hiddenSet.has(col.id)
          const isLastVisible = isVisible && visibleColumns.length <= 1
          const title = getColumnHeaderText(col)
          return (
            <button
              key={col.id}
              type="button"
              role="checkbox"
              aria-checked={isVisible}
              disabled={isLastVisible}
              data-checked={isVisible ? '' : undefined}
              className={cx(!unstyled && 'kumi-grid-columns-option') || undefined}
              onClick={() => {
                if (isVisible) {
                  setHiddenColumnIds([...hiddenColumnIds, col.id])
                } else {
                  setHiddenColumnIds(hiddenColumnIds.filter((id) => id !== col.id))
                }
              }}
            >
              <span
                aria-hidden="true"
                data-checked={isVisible ? '' : undefined}
                className={cx(!unstyled && 'kumi-grid-columns-check') || undefined}
              >
                {isVisible ? <Check size={11} strokeWidth={2.8} /> : null}
              </span>
              <span className={cx(!unstyled && 'kumi-grid-columns-label') || undefined}>
                {title}
              </span>
            </button>
          )
        })}
        {hasColumnCustomizations ? (
          <>
            {hideableColumns.length > 0 ? (
              <div
                role="separator"
                className={cx(!unstyled && 'kumi-grid-columns-sep') || undefined}
              />
            ) : null}
            <button
              type="button"
              className={cx(!unstyled && 'kumi-grid-columns-reset') || undefined}
              onClick={() => {
                setHiddenColumnIds([])
                setColumnWidths({})
              }}
            >
              <RotateCcw size={12.5} aria-hidden="true" />
              <span>{labels.resetColumns}</span>
            </button>
          </>
        ) : null}
      </div>
    </PopoverAdapter>
  ) : null

  // Compute starting ARIA row index for the first visible row in the virtual window.
  let runningAriaRowIndex = 2 + virtualRange.startIndex + expandedBeforeVisibleStart

  const content = (
    <div
      {...rest}
      ref={mergedRootRef}
      dir={dir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density}
      data-slot="root"
      data-bordered={bordered ? '' : undefined}
      data-striped={striped ? '' : undefined}
      data-resizing={resizingColumnId ? '' : undefined}
      data-has-selection={hasSelectionBar ? '' : undefined}
      style={style}
      className={cx(!unstyled && 'kumi-grid', classNames?.root, className) || undefined}
    >
      {/* Persistent Toolbar (Search + Facets + Density + Opaque Columns Popover) */}
      {toolbar ? (
        <div
          data-slot="toolbar"
          className={cx(!unstyled && 'kumi-grid-toolbar', classNames?.toolbar) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-grid-toolbar-start') || undefined}>
            <div className={cx(!unstyled && 'kumi-grid-search-wrap') || undefined}>
              <Search
                size={13}
                className={cx(!unstyled && 'kumi-grid-search-icon') || undefined}
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                aria-label={labels.searchLabel}
                placeholder={labels.searchPlaceholder}
                data-slot="search-input"
                className={
                  cx(!unstyled && 'kumi-grid-search-input', classNames?.searchInput) || undefined
                }
                onChange={(event) => setSearchQuery(event.target.value)}
                onCompositionStart={() => {
                  searchComposingRef.current = true
                }}
                onCompositionEnd={() => {
                  searchComposingRef.current = false
                }}
                onKeyDown={(event) => {
                  if (
                    event.nativeEvent.isComposing ||
                    searchComposingRef.current ||
                    event.keyCode === 229
                  ) {
                    return
                  }
                  if (event.key === 'Escape' && searchQuery.length > 0) {
                    event.preventDefault()
                    event.stopPropagation()
                    setSearchQuery('')
                    searchInputRef.current?.focus()
                  }
                }}
              />
              {searchQuery.length > 0 ? (
                <button
                  type="button"
                  aria-label={labels.clearSearch}
                  className={cx(!unstyled && 'kumi-grid-search-clear') || undefined}
                  onClick={() => {
                    setSearchQuery('')
                    searchInputRef.current?.focus()
                  }}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            {toolbarStart}
          </div>

          <div className={cx(!unstyled && 'kumi-grid-toolbar-end') || undefined}>
            {toolbarEnd}
            <IconButtonAdapter
              label={labels.toggleDensity}
              icon={
                density === 'compact' ? (
                  <Rows4 size={14} aria-hidden="true" />
                ) : (
                  <Rows3 size={14} aria-hidden="true" />
                )
              }
              active={density === 'compact'}
              aria-pressed={density === 'compact'}
              unstyled={unstyled}
              onClick={toggleDensity}
            />
            {columnsPopover}
          </div>
        </div>
      ) : null}

      {/* Scrollable Virtualized ARIA Grid Viewport */}
      <div
        ref={scrollRef}
        role="grid"
        aria-label={ariaLabelledBy ? ariaLabel : (ariaLabel ?? labels.gridRegion)}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-multiselectable={selectionMode === 'multiple' ? true : undefined}
        aria-rowcount={totalAriaRowCount}
        aria-colcount={totalColCount}
        aria-busy={loading || undefined}
        data-slot="scroll-container"
        style={scrollContainerStyle}
        className={cx(!unstyled && 'kumi-grid-scroll', classNames?.scrollContainer) || undefined}
        onScroll={syncScrollMetrics}
      >
        <div
          className={cx(!unstyled && 'kumi-grid-table') || undefined}
          style={{ minWidth: totalWidth }}
        >
          {/* Sticky Header Row */}
          <div
            ref={headerRef}
            role="rowgroup"
            data-slot="header"
            className={cx(!unstyled && 'kumi-grid-header', classNames?.header) || undefined}
          >
            <div
              role="row"
              aria-rowindex={1}
              className={cx(!unstyled && 'kumi-grid-header-row') || undefined}
            >
              {hasSelectionColumn ? (
                <div
                  role="columnheader"
                  aria-colindex={1}
                  data-pinned="left"
                  data-scrolled-edge={showLeadingShadow && !hasExpandColumn ? '' : undefined}
                  style={{ width: SELECTION_COLUMN_WIDTH, insetInlineStart: 0 }}
                  className={
                    cx(!unstyled && 'kumi-grid-header-cell', !unstyled && 'kumi-grid-sys-cell') ||
                    undefined
                  }
                >
                  {selectionMode === 'multiple' ? (
                    <button
                      type="button"
                      role="checkbox"
                      disabled={loading || processedEntries.length === 0}
                      aria-label={labels.selectAll}
                      aria-checked={
                        allVisibleSelected ? true : someVisibleSelected ? 'mixed' : false
                      }
                      data-checked={allVisibleSelected ? '' : undefined}
                      data-indeterminate={someVisibleSelected ? '' : undefined}
                      className={cx(!unstyled && 'kumi-grid-checkbox') || undefined}
                      onMouseDown={(event) => {
                        if (event.button === 0) event.preventDefault()
                      }}
                      onClick={toggleSelectAll}
                    >
                      {allVisibleSelected ? (
                        <Check size={11} strokeWidth={2.8} aria-hidden="true" />
                      ) : someVisibleSelected ? (
                        <Minus size={11} strokeWidth={2.8} aria-hidden="true" />
                      ) : null}
                    </button>
                  ) : (
                    <span
                      style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
                      className={cx(!unstyled && 'kumi-sr-only') || undefined}
                    >
                      {labels.selectionColumn}
                    </span>
                  )}
                </div>
              ) : null}

              {hasExpandColumn ? (
                <div
                  role="columnheader"
                  aria-colindex={hasSelectionColumn ? 2 : 1}
                  data-pinned="left"
                  data-scrolled-edge={showLeadingShadow ? '' : undefined}
                  style={{
                    width: EXPAND_COLUMN_WIDTH,
                    insetInlineStart: hasSelectionColumn ? SELECTION_COLUMN_WIDTH : 0
                  }}
                  className={
                    cx(!unstyled && 'kumi-grid-header-cell', !unstyled && 'kumi-grid-sys-cell') ||
                    undefined
                  }
                >
                  <span
                    style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
                    className={cx(!unstyled && 'kumi-sr-only') || undefined}
                  >
                    {labels.expandRow}
                  </span>
                </div>
              ) : null}

              {columnLayouts.map((layout, colIdx) => {
                const { column, width, pinSide, stickyOffset, isPinnedBoundary } = layout
                const sortInfo = sortMap.get(column.id)
                const isSortable = column.sortable !== false
                const headerText = getColumnHeaderText(column)
                const colAriaIndex =
                  colIdx + 1 + (hasSelectionColumn ? 1 : 0) + (hasExpandColumn ? 1 : 0)
                const showBoundaryShadow =
                  isPinnedBoundary &&
                  ((pinSide === 'left' && scrollEdges.scrolledStart) ||
                    (pinSide === 'right' && scrollEdges.scrolledEnd))

                const shouldStretch = stretchableColumnIds.has(column.id)
                const cellStyle: CSSProperties = {
                  ...(shouldStretch
                    ? { flex: `${width} 0 ${width}px`, minWidth: width }
                    : { width }),
                  ...(pinSide === 'left' ? { insetInlineStart: stickyOffset } : undefined),
                  ...(pinSide === 'right' ? { insetInlineEnd: stickyOffset } : undefined),
                  ...(pinSide === 'right' && isPinnedBoundary
                    ? { marginInlineStart: 'auto' }
                    : undefined)
                }

                return (
                  <div
                    key={column.id}
                    role="columnheader"
                    aria-colindex={colAriaIndex}
                    aria-sort={
                      !isSortable
                        ? undefined
                        : sortInfo
                          ? sortInfo.direction === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                    }
                    data-slot="header-cell"
                    data-column-id={column.id}
                    data-align={column.align ?? (column.numeric ? 'end' : 'start')}
                    data-pinned={pinSide || undefined}
                    data-scrolled-edge={showBoundaryShadow ? '' : undefined}
                    data-resizing={resizingColumnId === column.id ? '' : undefined}
                    style={cellStyle}
                    className={
                      cx(!unstyled && 'kumi-grid-header-cell', classNames?.headerCell) || undefined
                    }
                  >
                    {isSortable ? (
                      <button
                        type="button"
                        aria-label={labels.sortColumn(headerText)}
                        className={cx(!unstyled && 'kumi-grid-sort-btn') || undefined}
                        onClick={(event: ReactMouseEvent<HTMLButtonElement>) => {
                          setSorting(toggleSortColumn(sorting, column.id, event.shiftKey))
                        }}
                      >
                        {column.headerIcon ? (
                          <span
                            className={cx(!unstyled && 'kumi-grid-header-icon') || undefined}
                            aria-hidden="true"
                          >
                            {column.headerIcon}
                          </span>
                        ) : null}
                        <span className={cx(!unstyled && 'kumi-grid-header-label') || undefined}>
                          {column.header}
                        </span>
                        <span
                          className={cx(!unstyled && 'kumi-grid-sort-indicator') || undefined}
                          data-active={sortInfo ? '' : undefined}
                          aria-hidden="true"
                        >
                          {sortInfo?.direction === 'asc' ? (
                            <ArrowUp size={12} />
                          ) : sortInfo?.direction === 'desc' ? (
                            <ArrowDown size={12} />
                          ) : (
                            <ArrowUpDown size={11.5} />
                          )}
                          {sortInfo && sorting.length > 1 ? (
                            <span className={cx(!unstyled && 'kumi-grid-sort-order') || undefined}>
                              {sortInfo.order}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    ) : (
                      <div className={cx(!unstyled && 'kumi-grid-header-static') || undefined}>
                        {column.headerIcon ? (
                          <span
                            className={cx(!unstyled && 'kumi-grid-header-icon') || undefined}
                            aria-hidden="true"
                          >
                            {column.headerIcon}
                          </span>
                        ) : null}
                        <span className={cx(!unstyled && 'kumi-grid-header-label') || undefined}>
                          {column.header}
                        </span>
                      </div>
                    )}

                    {column.resizable !== false ? (
                      <div
                        role="separator"
                        tabIndex={0}
                        aria-orientation="vertical"
                        aria-label={labels.resizeColumn(headerText)}
                        aria-valuenow={width}
                        aria-valuemin={layout.minWidth}
                        aria-valuemax={layout.maxWidth}
                        data-pin-side={pinSide || undefined}
                        data-active={resizingColumnId === column.id ? '' : undefined}
                        className={cx(!unstyled && 'kumi-grid-resizer') || undefined}
                        onPointerDown={(event) => handleResizePointerDown(event, layout)}
                        onPointerMove={handleResizePointerMove}
                        onPointerUp={(event) => handleResizePointerEnd(event, false)}
                        onPointerCancel={(event) => handleResizePointerEnd(event, true)}
                        onLostPointerCapture={(event) => handleResizePointerEnd(event, true)}
                        onKeyDown={(event) => handleResizeKeyDown(event, layout)}
                        onDoubleClick={(event) => {
                          event.stopPropagation()
                          handleResetColumnWidth(column.id)
                        }}
                      />
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Virtualized Body Rows */}
          <div
            role="rowgroup"
            data-slot="body"
            className={cx(!unstyled && 'kumi-grid-body', classNames?.body) || undefined}
          >
            {loading ? (
              <div role="row" aria-rowindex={2}>
                <div
                  role="gridcell"
                  aria-colindex={1}
                  aria-colspan={totalColCount}
                  className={cx(!unstyled && 'kumi-grid-status-cell') || undefined}
                >
                  <div
                    role="status"
                    aria-label={labels.loadingLabel}
                    className={cx(!unstyled && 'kumi-grid-skeleton-list') || undefined}
                  >
                    {Array.from({ length: 8 }).map((_, idx) => (
                      <div
                        key={`skel-${idx}`}
                        style={{ height: rowHeight }}
                        className={cx(!unstyled && 'kumi-grid-skeleton-row') || undefined}
                      >
                        <span className={cx(!unstyled && 'kumi-grid-skeleton-bar') || undefined} />
                        <span className={cx(!unstyled && 'kumi-grid-skeleton-bar') || undefined} />
                        <span className={cx(!unstyled && 'kumi-grid-skeleton-bar') || undefined} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : processedEntries.length === 0 ? (
              <div role="row" aria-rowindex={2}>
                <div
                  role="gridcell"
                  aria-colindex={1}
                  aria-colspan={totalColCount}
                  data-slot="empty-state"
                  className={
                    cx(!unstyled && 'kumi-grid-empty', classNames?.emptyState) || undefined
                  }
                >
                  {emptyState ?? (
                    <div className={cx(!unstyled && 'kumi-grid-empty-inner') || undefined}>
                      <p className={cx(!unstyled && 'kumi-grid-empty-title') || undefined}>
                        {searchQuery.trim().length > 0 || (Boolean(filterRow) && rows.length > 0)
                          ? labels.noMatchesTitle
                          : labels.emptyTitle}
                      </p>
                      <p className={cx(!unstyled && 'kumi-grid-empty-desc') || undefined}>
                        {searchQuery.trim().length > 0 || (Boolean(filterRow) && rows.length > 0)
                          ? labels.noMatchesDescription
                          : labels.emptyDescription}
                      </p>
                      {searchQuery.trim().length > 0 ? (
                        <button
                          type="button"
                          className={cx(!unstyled && 'kumi-grid-empty-action') || undefined}
                          onClick={() => {
                            setSearchQuery('')
                            searchInputRef.current?.focus()
                          }}
                        >
                          {labels.clearSearch}
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <>
                {virtualRange.topSpacer > 0 ? (
                  <div
                    aria-hidden="true"
                    style={{ height: virtualRange.topSpacer }}
                    className={cx(!unstyled && 'kumi-grid-spacer') || undefined}
                  />
                ) : null}

                {visibleSlice.map(({ row, id: rowId, index: rowIndex }) => {
                  const isSelected = selectedSet.has(rowId)
                  const isExpanded = hasExpandColumn && expandedSet.has(rowId)
                  const dataAriaRowIndex = runningAriaRowIndex
                  runningAriaRowIndex += isExpanded ? 2 : 1

                  return (
                    <Fragment key={rowId}>
                      <div
                        role="row"
                        aria-rowindex={dataAriaRowIndex}
                        aria-selected={hasSelectionColumn ? isSelected : undefined}
                        data-slot="row"
                        data-row-id={rowId}
                        data-selected={isSelected ? '' : undefined}
                        data-expanded={isExpanded ? '' : undefined}
                        data-even={rowIndex % 2 === 1 ? '' : undefined}
                        style={{ height: rowHeight }}
                        className={cx(!unstyled && 'kumi-grid-row', classNames?.row) || undefined}
                        onClick={(event) => {
                          const target = event.target instanceof Element ? event.target : null
                          if (target?.closest(INTERACTIVE_ROW_TARGET_SELECTOR)) return
                          onRowClick?.(row)
                        }}
                        onDoubleClick={(event) => {
                          const target = event.target instanceof Element ? event.target : null
                          if (target?.closest(INTERACTIVE_ROW_TARGET_SELECTOR)) return
                          onRowDoubleClick?.(row)
                        }}
                      >
                        {hasSelectionColumn ? (
                          <div
                            role="gridcell"
                            aria-colindex={1}
                            data-pinned="left"
                            data-scrolled-edge={
                              showLeadingShadow && !hasExpandColumn ? '' : undefined
                            }
                            style={{
                              width: SELECTION_COLUMN_WIDTH,
                              insetInlineStart: 0
                            }}
                            className={
                              cx(
                                !unstyled && 'kumi-grid-cell',
                                !unstyled && 'kumi-grid-sys-cell'
                              ) || undefined
                            }
                          >
                            <button
                              type="button"
                              role="checkbox"
                              aria-label={labels.selectRow(rowIndex)}
                              aria-checked={isSelected}
                              data-checked={isSelected ? '' : undefined}
                              className={cx(!unstyled && 'kumi-grid-checkbox') || undefined}
                              onMouseDown={(event) => {
                                if (event.button === 0) event.preventDefault()
                              }}
                              onClick={(event) => {
                                event.stopPropagation()
                                toggleRowSelection(rowId, rowIndex, event.shiftKey)
                              }}
                            >
                              {isSelected ? (
                                <Check size={11} strokeWidth={2.8} aria-hidden="true" />
                              ) : null}
                            </button>
                          </div>
                        ) : null}

                        {hasExpandColumn ? (
                          <div
                            role="gridcell"
                            aria-colindex={hasSelectionColumn ? 2 : 1}
                            data-pinned="left"
                            data-scrolled-edge={showLeadingShadow ? '' : undefined}
                            style={{
                              width: EXPAND_COLUMN_WIDTH,
                              insetInlineStart: hasSelectionColumn ? SELECTION_COLUMN_WIDTH : 0
                            }}
                            className={
                              cx(
                                !unstyled && 'kumi-grid-cell',
                                !unstyled && 'kumi-grid-sys-cell'
                              ) || undefined
                            }
                          >
                            <button
                              type="button"
                              aria-label={isExpanded ? labels.collapseRow : labels.expandRow}
                              aria-expanded={isExpanded}
                              className={cx(!unstyled && 'kumi-grid-expand-btn') || undefined}
                              onMouseDown={(event) => {
                                if (event.button === 0) event.preventDefault()
                              }}
                              onClick={(event) => {
                                event.stopPropagation()
                                toggleRowExpand(rowId)
                              }}
                            >
                              <span
                                className={cx(!unstyled && 'kumi-grid-expand-chevron') || undefined}
                                aria-hidden="true"
                              >
                                {isExpanded ? (
                                  <ChevronDown size={13} />
                                ) : (
                                  <ChevronRight size={13} />
                                )}
                              </span>
                            </button>
                          </div>
                        ) : null}

                        {columnLayouts.map((layout, colIdx) => {
                          const { column, width, pinSide, stickyOffset, isPinnedBoundary } = layout
                          const rawValue = getCellRawValue(row, column)
                          const isEditing =
                            editingCell?.rowId === rowId && editingCell.columnId === column.id
                          const isRovingFocus =
                            effectiveRovingRow === rowIndex && effectiveRovingCol === colIdx
                          const colAriaIndex =
                            colIdx + 1 + (hasSelectionColumn ? 1 : 0) + (hasExpandColumn ? 1 : 0)
                          const showBoundaryShadow =
                            isPinnedBoundary &&
                            ((pinSide === 'left' && scrollEdges.scrolledStart) ||
                              (pinSide === 'right' && scrollEdges.scrolledEnd))

                          const shouldStretch = stretchableColumnIds.has(column.id)
                          const cellStyle: CSSProperties = {
                            ...(shouldStretch
                              ? { flex: `${width} 0 ${width}px`, minWidth: width }
                              : { width }),
                            ...(pinSide === 'left'
                              ? { insetInlineStart: stickyOffset }
                              : undefined),
                            ...(pinSide === 'right' ? { insetInlineEnd: stickyOffset } : undefined),
                            ...(pinSide === 'right' && isPinnedBoundary
                              ? { marginInlineStart: 'auto' }
                              : undefined)
                          }

                          return (
                            <div
                              key={column.id}
                              role="gridcell"
                              aria-colindex={colAriaIndex}
                              tabIndex={isRovingFocus ? 0 : -1}
                              data-slot="cell"
                              data-row-index={rowIndex}
                              data-col-index={colIdx}
                              data-column-id={column.id}
                              data-align={column.align ?? (column.numeric ? 'end' : 'start')}
                              data-numeric={column.numeric ? '' : undefined}
                              data-editable={column.editable && onCellCommit ? '' : undefined}
                              data-editing={isEditing ? '' : undefined}
                              data-pinned={pinSide || undefined}
                              data-scrolled-edge={showBoundaryShadow ? '' : undefined}
                              style={cellStyle}
                              className={
                                cx(!unstyled && 'kumi-grid-cell', classNames?.cell) || undefined
                              }
                              onFocus={() => {
                                setActiveCell((prev) =>
                                  prev.rowIndex === rowIndex && prev.colIndex === colIdx
                                    ? prev
                                    : { rowIndex, colIndex: colIdx }
                                )
                              }}
                              onClick={(event) => {
                                if (isEditing) {
                                  event.stopPropagation()
                                }
                              }}
                              onDoubleClick={(event) => {
                                if (isEditing) {
                                  event.stopPropagation()
                                  return
                                }
                                if (!column.editable || !onCellCommit) return
                                event.stopPropagation()
                                startCellEdit(row, rowId, column)
                              }}
                              onKeyDown={(event) =>
                                handleCellKeyDown(event, row, rowId, rowIndex, colIdx, column)
                              }
                            >
                              {isEditing && editingCell ? (
                                column.editKind === 'select' &&
                                column.editOptions &&
                                column.editOptions.length > 0 ? (
                                  <div
                                    ref={editSelectWrapRef}
                                    data-slot="cell-editor"
                                    data-edit-kind="select"
                                    className={
                                      cx(!unstyled && 'kumi-grid-edit-select-wrap') || undefined
                                    }
                                    onClick={(event) => event.stopPropagation()}
                                    onDoubleClick={(event) => event.stopPropagation()}
                                    onKeyDownCapture={(event) => {
                                      if (event.key === 'Escape') {
                                        event.preventDefault()
                                        event.stopPropagation()
                                        cancelCellEdit()
                                        focusGridCell(rowIndex, colIdx)
                                      }
                                    }}
                                  >
                                    <SelectAdapter
                                      defaultOpen
                                      value={editingCell.draft}
                                      options={column.editOptions}
                                      ariaLabel={labels.editCell(getColumnHeaderText(column))}
                                      size="sm"
                                      unstyled={unstyled}
                                      className={
                                        cx(!unstyled && 'kumi-grid-edit-select') || undefined
                                      }
                                      onValueChange={(nextValue) => {
                                        commitCellEdit(
                                          row,
                                          column.id,
                                          editingCell.initialDraft,
                                          nextValue
                                        )
                                        focusGridCell(rowIndex, colIdx)
                                      }}
                                    />
                                  </div>
                                ) : (
                                  <input
                                    ref={editInputRef}
                                    type={column.editKind === 'number' ? 'number' : 'text'}
                                    inputMode={column.editKind === 'number' ? 'decimal' : undefined}
                                    data-slot="cell-editor"
                                    data-edit-kind={column.editKind ?? 'text'}
                                    aria-label={labels.editCell(getColumnHeaderText(column))}
                                    value={editingCell.draft}
                                    className={cx(!unstyled && 'kumi-grid-edit-input') || undefined}
                                    onClick={(event) => event.stopPropagation()}
                                    onDoubleClick={(event) => event.stopPropagation()}
                                    onChange={(event) =>
                                      setEditingCell((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              draft: event.target.value
                                            }
                                          : null
                                      )
                                    }
                                    onCompositionStart={() => {
                                      isComposingRef.current = true
                                    }}
                                    onCompositionEnd={() => {
                                      isComposingRef.current = false
                                    }}
                                    onKeyDown={(event) => {
                                      if (
                                        event.nativeEvent.isComposing ||
                                        isComposingRef.current ||
                                        event.keyCode === 229
                                      ) {
                                        return
                                      }
                                      if (event.key === 'Enter') {
                                        event.preventDefault()
                                        event.stopPropagation()
                                        commitCellEdit(
                                          row,
                                          column.id,
                                          editingCell.initialDraft,
                                          editingCell.draft
                                        )
                                        focusGridCell(rowIndex, colIdx)
                                      } else if (event.key === 'Escape') {
                                        event.preventDefault()
                                        event.stopPropagation()
                                        cancelCellEdit()
                                        focusGridCell(rowIndex, colIdx)
                                      } else if (event.key === 'Tab') {
                                        event.preventDefault()
                                        event.stopPropagation()
                                        commitCellEdit(
                                          row,
                                          column.id,
                                          editingCell.initialDraft,
                                          editingCell.draft
                                        )
                                        focusGridCell(rowIndex, colIdx + (event.shiftKey ? -1 : 1))
                                      }
                                    }}
                                    onBlur={() =>
                                      commitCellEdit(
                                        row,
                                        column.id,
                                        editingCell.initialDraft,
                                        editingCell.draft
                                      )
                                    }
                                  />
                                )
                              ) : column.cell ? (
                                column.cell({
                                  row,
                                  rowId,
                                  rowIndex,
                                  column,
                                  value: rawValue,
                                  selected: isSelected,
                                  editing: false
                                })
                              ) : (
                                <span
                                  className={cx(!unstyled && 'kumi-grid-cell-text') || undefined}
                                >
                                  {formatCellText(rawValue)}
                                </span>
                              )}
                            </div>
                          )
                        })}
                      </div>

                      {isExpanded && renderExpandedRow ? (
                        <ExpandedRowContainer
                          rowId={rowId}
                          ariaRowIndex={dataAriaRowIndex + 1}
                          totalColCount={totalColCount}
                          unstyled={unstyled}
                          className={classNames?.expandedRow}
                          onHeightMeasure={handleExpandedHeightMeasure}
                        >
                          {renderExpandedRow(row)}
                        </ExpandedRowContainer>
                      ) : null}
                    </Fragment>
                  )
                })}

                {virtualRange.bottomSpacer > 0 ? (
                  <div
                    aria-hidden="true"
                    style={{ height: virtualRange.bottomSpacer }}
                    className={cx(!unstyled && 'kumi-grid-spacer') || undefined}
                  />
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Floating Contextual Selection Action Bar (zero layout shift on 0 <-> N row selection) */}
      {hasSelectionBar ? (
        <div
          data-slot="selection-bar"
          data-floating=""
          data-has-footer={footer ? '' : undefined}
          className={
            cx(!unstyled && 'kumi-grid-selection-bar', classNames?.selectionBar) || undefined
          }
        >
          <span className={cx(!unstyled && 'kumi-grid-selection-count') || undefined}>
            {labels.selectedCount(selectedRows.length)}
          </span>
          <button
            type="button"
            className={cx(!unstyled && 'kumi-grid-text-btn') || undefined}
            onClick={() => setSelectedRowIds([])}
          >
            {labels.clearSelection}
          </button>
          {renderSelectionActions ? (
            <div className={cx(!unstyled && 'kumi-grid-selection-actions') || undefined}>
              {renderSelectionActions(selectedRows)}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Minimal Status Footer */}
      {footer ? (
        <div
          data-slot="footer"
          className={cx(!unstyled && 'kumi-grid-footer', classNames?.footer) || undefined}
        >
          <span className={cx(!unstyled && 'kumi-grid-footer-count') || undefined}>
            {labels.rowCount(processedEntries.length, rows.length)}
          </span>
          {sorting.length > 0 ? (
            <span className={cx(!unstyled && 'kumi-grid-footer-meta') || undefined}>
              {sorting
                .map((s) => {
                  const col = columns.find((c) => c.id === s.columnId)
                  return `${col ? getColumnHeaderText(col) : s.columnId} ${s.direction === 'asc' ? '↑' : '↓'}`
                })
                .join(' · ')}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )

  return <DirectionAdapter direction={effectiveDir}>{content}</DirectionAdapter>
}

interface ExpandedRowContainerProps {
  readonly rowId: string
  readonly ariaRowIndex: number
  readonly totalColCount: number
  readonly unstyled: boolean
  readonly className?: string
  readonly onHeightMeasure: (rowId: string, height: number) => void
  readonly children: ReactNode
}

function ExpandedRowContainer({
  rowId,
  ariaRowIndex,
  totalColCount,
  unstyled,
  className,
  onHeightMeasure,
  children
}: ExpandedRowContainerProps): ReactNode {
  const rowRef = useRef<HTMLDivElement | null>(null)

  useIsomorphicLayoutEffect(() => {
    const el = rowRef.current
    if (!el) return
    const report = (): void => {
      const next = Math.ceil(el.getBoundingClientRect().height)
      if (next > 0) onHeightMeasure(rowId, next)
    }
    report()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(report)
    observer.observe(el)
    return () => observer.disconnect()
  }, [rowId, onHeightMeasure])

  return (
    <div
      ref={rowRef}
      role="row"
      aria-rowindex={ariaRowIndex}
      data-slot="expanded-row"
      className={cx(!unstyled && 'kumi-grid-expanded-row', className) || undefined}
    >
      <div
        role="gridcell"
        aria-colindex={1}
        aria-colspan={totalColCount}
        className={cx(!unstyled && 'kumi-grid-expanded-cell') || undefined}
      >
        {children}
      </div>
    </div>
  )
}

function resolveDomDirection(el: HTMLElement | null): 'ltr' | 'rtl' | null {
  if (!el) return null
  if (typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(el).direction
    if (computed === 'rtl') return 'rtl'
  }
  const closestDir = el.closest('[dir]')?.getAttribute('dir')?.toLowerCase()
  if (closestDir === 'rtl') return 'rtl'
  if (closestDir === 'ltr') return 'ltr'
  return null
}

function resolveLiveDirection(
  el: HTMLElement | null,
  explicitDir: 'ltr' | 'rtl' | undefined,
  fallbackDir: 'ltr' | 'rtl'
): 'ltr' | 'rtl' {
  if (explicitDir !== undefined) return explicitDir
  return resolveDomDirection(el) ?? fallbackDir
}
