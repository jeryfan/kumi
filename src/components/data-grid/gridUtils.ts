// Pure sorting, filtering, sticky pinned offset, and variable-height virtual window helpers for @jeryfan/kumi/data-grid.
import type { DataGridColumn, DataGridSortItem } from './types.js'

export const DEFAULT_COLUMN_WIDTH = 160
export const DEFAULT_MIN_COLUMN_WIDTH = 72
export const DEFAULT_MAX_COLUMN_WIDTH = 640
export const SELECTION_COLUMN_WIDTH = 40
export const EXPAND_COLUMN_WIDTH = 34
export const DEFAULT_EXPANDED_ROW_HEIGHT = 64

const GRID_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base'
})

export interface IndexedGridRow<TRow> {
  readonly row: TRow
  readonly id: string
}

export interface ResolvedColumnLayout<TRow> {
  readonly column: DataGridColumn<TRow>
  readonly width: number
  readonly minWidth: number
  readonly maxWidth: number
  readonly pinSide: 'left' | 'right' | false
  readonly stickyOffset: number
  readonly contentOffset: number
  readonly isPinnedBoundary: boolean
}

export interface VirtualRange {
  readonly startIndex: number
  readonly endIndex: number
  readonly topSpacer: number
  readonly bottomSpacer: number
  readonly totalHeight: number
}

function isMissingSortValue(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'number' && Number.isNaN(value))
}

export function getCellRawValue<TRow>(row: TRow, column: DataGridColumn<TRow>): unknown {
  if (column.accessorFn) {
    return column.accessorFn(row)
  }
  if (column.accessorKey) {
    // Why: accessorKey is constrained to keyof TRow & string, safely indexing TRow.
    return (row as Readonly<Record<string, unknown>>)[column.accessorKey]
  }
  return undefined
}

export function getColumnHeaderText<TRow>(column: DataGridColumn<TRow>): string {
  if (column.headerLabel) return column.headerLabel
  if (typeof column.header === 'string') return column.header
  if (typeof column.header === 'number') return String(column.header)
  return column.id
}

export function filterGridRows<TRow>(
  rows: readonly TRow[],
  columns: readonly DataGridColumn<TRow>[],
  query: string,
  filterRow?: (row: TRow) => boolean
): readonly TRow[] {
  const normalized = query.trim().toLowerCase()
  const tokens = normalized.length > 0 ? normalized.split(/\s+/).filter((t) => t.length > 0) : []
  if (!filterRow && tokens.length === 0) return rows

  return rows.filter(
    (row) =>
      (!filterRow || filterRow(row)) &&
      (tokens.length === 0 || matchesRowSearch(row, columns, tokens))
  )
}

export function filterIndexedRows<TRow>(
  entries: readonly IndexedGridRow<TRow>[],
  columns: readonly DataGridColumn<TRow>[],
  query: string,
  filterRow?: (row: TRow) => boolean
): readonly IndexedGridRow<TRow>[] {
  const normalized = query.trim().toLowerCase()
  const tokens = normalized.length > 0 ? normalized.split(/\s+/).filter((t) => t.length > 0) : []
  if (!filterRow && tokens.length === 0) return entries

  return entries.filter(
    (entry) =>
      (!filterRow || filterRow(entry.row)) &&
      (tokens.length === 0 || matchesRowSearch(entry.row, columns, tokens))
  )
}

function matchesRowSearch<TRow>(
  row: TRow,
  columns: readonly DataGridColumn<TRow>[],
  tokens: readonly string[]
): boolean {
  const parts: string[] = []
  for (const col of columns) {
    if (col.formatFilterValue) {
      parts.push(col.formatFilterValue(row))
    } else {
      const val = getCellRawValue(row, col)
      if (val !== undefined && val !== null) {
        parts.push(String(val))
      }
    }
  }
  const haystack = parts.join(' ').toLowerCase()
  return tokens.every((token) => haystack.includes(token))
}

export function sortGridRows<TRow>(
  rows: readonly TRow[],
  columns: readonly DataGridColumn<TRow>[],
  sorting: readonly DataGridSortItem[]
): readonly TRow[] {
  if (sorting.length === 0 || rows.length <= 1) return rows
  const activeSpecs = buildActiveSortSpecs(columns, sorting)
  if (activeSpecs.length === 0) return rows

  return rows.toSorted((a, b) => compareRowsBySpecs(a, b, activeSpecs))
}

export function sortIndexedRows<TRow>(
  entries: readonly IndexedGridRow<TRow>[],
  columns: readonly DataGridColumn<TRow>[],
  sorting: readonly DataGridSortItem[]
): readonly IndexedGridRow<TRow>[] {
  if (sorting.length === 0 || entries.length <= 1) return entries
  const activeSpecs = buildActiveSortSpecs(columns, sorting)
  if (activeSpecs.length === 0) return entries

  return entries.toSorted((a, b) => compareRowsBySpecs(a.row, b.row, activeSpecs))
}

interface ActiveSortSpec<TRow> {
  readonly col: DataGridColumn<TRow>
  readonly direction: 'asc' | 'desc'
}

function buildActiveSortSpecs<TRow>(
  columns: readonly DataGridColumn<TRow>[],
  sorting: readonly DataGridSortItem[]
): readonly ActiveSortSpec<TRow>[] {
  const colMap = new Map<string, DataGridColumn<TRow>>()
  for (const col of columns) {
    colMap.set(col.id, col)
  }
  const specs: ActiveSortSpec<TRow>[] = []
  for (const item of sorting) {
    const col = colMap.get(item.columnId)
    if (col) {
      specs.push({ col, direction: item.direction })
    }
  }
  return specs
}

function compareRowsBySpecs<TRow>(
  a: TRow,
  b: TRow,
  activeSpecs: readonly ActiveSortSpec<TRow>[]
): number {
  for (const { col, direction } of activeSpecs) {
    if (col.sortFn) {
      const cmp = col.sortFn(a, b)
      if (cmp !== 0) {
        return direction === 'asc' ? cmp : -cmp
      }
      continue
    }

    const valA = getCellRawValue(a, col)
    const valB = getCellRawValue(b, col)
    const missingA = isMissingSortValue(valA)
    const missingB = isMissingSortValue(valB)
    // Always sort missing values (null / undefined / NaN) last in both asc and desc modes.
    if (missingA && missingB) continue
    if (missingA) return 1
    if (missingB) return -1

    const cmp = compareUnknownValues(valA, valB)
    if (cmp !== 0) {
      return direction === 'asc' ? cmp : -cmp
    }
  }
  return 0
}

export function compareUnknownValues(a: unknown, b: unknown): number {
  if (a === b) return 0
  if (isMissingSortValue(a) && isMissingSortValue(b)) return 0
  if (isMissingSortValue(a)) return 1
  if (isMissingSortValue(b)) return -1
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return a === b ? 0 : a ? 1 : -1
  }
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() - b.getTime()
  }
  return GRID_COLLATOR.compare(String(a), String(b))
}

export function toggleSortColumn(
  current: readonly DataGridSortItem[],
  columnId: string,
  multi: boolean
): readonly DataGridSortItem[] {
  const existingIdx = current.findIndex((item) => item.columnId === columnId)
  const existing = existingIdx >= 0 ? current[existingIdx] : undefined

  if (!multi) {
    if (!existing) return [{ columnId, direction: 'asc' }]
    if (existing.direction === 'asc') return [{ columnId, direction: 'desc' }]
    return []
  }

  if (!existing) {
    return [...current, { columnId, direction: 'asc' }]
  }
  if (existing.direction === 'asc') {
    return [
      ...current.slice(0, existingIdx),
      { columnId, direction: 'desc' },
      ...current.slice(existingIdx + 1)
    ]
  }
  return [...current.slice(0, existingIdx), ...current.slice(existingIdx + 1)]
}

export function resolveColumnLayouts<TRow>(
  columns: readonly DataGridColumn<TRow>[],
  widths: Readonly<Record<string, number>>,
  leadingOffset: number
): {
  readonly ordered: readonly ResolvedColumnLayout<TRow>[]
  readonly totalWidth: number
  readonly leadingPinnedWidth: number
  readonly trailingPinnedWidth: number
} {
  const leftPinned: DataGridColumn<TRow>[] = []
  const center: DataGridColumn<TRow>[] = []
  const rightPinned: DataGridColumn<TRow>[] = []

  for (const col of columns) {
    if (col.pinned === 'left') leftPinned.push(col)
    else if (col.pinned === 'right') rightPinned.push(col)
    else center.push(col)
  }

  const orderedCols = [...leftPinned, ...center, ...rightPinned]
  const rawWidths = orderedCols.map((col) => {
    const minWidth =
      typeof col.minWidth === 'number' && Number.isFinite(col.minWidth) && col.minWidth > 0
        ? col.minWidth
        : DEFAULT_MIN_COLUMN_WIDTH
    const rawMax =
      typeof col.maxWidth === 'number' && Number.isFinite(col.maxWidth) && col.maxWidth > 0
        ? col.maxWidth
        : DEFAULT_MAX_COLUMN_WIDTH
    const maxWidth = Math.max(minWidth, rawMax)
    const override = widths[col.id]
    const fallbackWidth =
      typeof col.width === 'number' && Number.isFinite(col.width) ? col.width : DEFAULT_COLUMN_WIDTH
    const raw = typeof override === 'number' && Number.isFinite(override) ? override : fallbackWidth
    return {
      col,
      width: Math.max(minWidth, Math.min(maxWidth, Math.round(raw))),
      minWidth,
      maxWidth
    }
  })

  // Compute left sticky offsets from leading system columns (selection + expand).
  const leftOffsets = new Map<string, number>()
  let leftCursor = leadingOffset
  for (const entry of rawWidths) {
    if (entry.col.pinned === 'left') {
      leftOffsets.set(entry.col.id, leftCursor)
      leftCursor += entry.width
    }
  }

  // Compute right sticky offsets from the trailing edge inward.
  const rightOffsets = new Map<string, number>()
  let rightCursor = 0
  for (let i = rawWidths.length - 1; i >= 0; i -= 1) {
    const entry = rawWidths[i]
    if (entry && entry.col.pinned === 'right') {
      rightOffsets.set(entry.col.id, rightCursor)
      rightCursor += entry.width
    }
  }

  const lastLeftId = leftPinned[leftPinned.length - 1]?.id
  const firstRightId = rightPinned[0]?.id

  let totalWidth = leadingOffset
  const ordered: ResolvedColumnLayout<TRow>[] = rawWidths.map(
    ({ col, width, minWidth, maxWidth }) => {
      const contentOffset = totalWidth
      totalWidth += width
      const pinSide = col.pinned === 'left' ? 'left' : col.pinned === 'right' ? 'right' : false
      const stickyOffset =
        pinSide === 'left'
          ? (leftOffsets.get(col.id) ?? 0)
          : pinSide === 'right'
            ? (rightOffsets.get(col.id) ?? 0)
            : 0
      const isPinnedBoundary =
        (pinSide === 'left' && col.id === lastLeftId) ||
        (pinSide === 'right' && col.id === firstRightId)
      return {
        column: col,
        width,
        minWidth,
        maxWidth,
        pinSide,
        stickyOffset,
        contentOffset,
        isPinnedBoundary
      }
    }
  )

  return {
    ordered,
    totalWidth,
    leadingPinnedWidth: leftCursor,
    trailingPinnedWidth: rightCursor
  }
}

export function buildRowOffsets<TRow>(
  entries: readonly IndexedGridRow<TRow>[],
  rowHeight: number,
  expandedSet: ReadonlySet<string>,
  expandedHeights: ReadonlyMap<string, number>
): Float64Array {
  const safeRowHeight = Math.max(20, rowHeight)
  const offsets = new Float64Array(entries.length + 1)
  let acc = 0
  offsets[0] = 0
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    let step = safeRowHeight
    if (entry && expandedSet.has(entry.id)) {
      const measured = expandedHeights.get(entry.id)
      step +=
        typeof measured === 'number' && Number.isFinite(measured) && measured > 0
          ? measured
          : DEFAULT_EXPANDED_ROW_HEIGHT
    }
    acc += step
    offsets[i + 1] = acc
  }
  return offsets
}

function findRowIndexAtOffset(offsets: Float64Array, targetY: number, rowCount: number): number {
  let low = 0
  let high = rowCount - 1
  while (low < high) {
    const mid = (low + high + 1) >>> 1
    if ((offsets[mid] ?? 0) <= targetY) {
      low = mid
    } else {
      high = mid - 1
    }
  }
  return low
}

export function computeVariableVirtualRange(
  offsets: Float64Array,
  scrollTop: number,
  viewportHeight: number,
  overscan: number,
  fallbackVisibleCount: number = 40
): VirtualRange {
  const totalRows = Math.max(0, offsets.length - 1)
  const totalHeight = offsets[totalRows] ?? 0
  if (totalRows <= 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      topSpacer: 0,
      bottomSpacer: 0,
      totalHeight: 0
    }
  }

  if (viewportHeight <= 0) {
    const endIndex = Math.min(totalRows, fallbackVisibleCount)
    const endOffset = offsets[endIndex] ?? totalHeight
    return {
      startIndex: 0,
      endIndex,
      topSpacer: 0,
      bottomSpacer: Math.max(0, totalHeight - endOffset),
      totalHeight
    }
  }

  const maxScrollTop = Math.max(0, totalHeight - viewportHeight)
  const clampedScrollTop = Math.max(0, Math.min(scrollTop, maxScrollTop))
  const visibleStart = findRowIndexAtOffset(offsets, clampedScrollTop, totalRows)
  const visibleBottom = clampedScrollTop + viewportHeight
  let visibleEnd = findRowIndexAtOffset(offsets, visibleBottom, totalRows) + 1
  if (visibleEnd < visibleStart + 1) {
    visibleEnd = visibleStart + 1
  }

  const startIndex = Math.max(0, visibleStart - overscan)
  const endIndex = Math.min(totalRows, Math.max(startIndex, visibleEnd + overscan))
  const topSpacer = offsets[startIndex] ?? 0
  const endOffset = offsets[endIndex] ?? totalHeight

  return {
    startIndex,
    endIndex,
    topSpacer,
    bottomSpacer: Math.max(0, totalHeight - endOffset),
    totalHeight
  }
}

export function computeVirtualRange(
  totalRows: number,
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  overscan: number,
  fallbackVisibleCount: number = 40
): VirtualRange {
  const safeRowHeight = Math.max(20, rowHeight)
  const totalHeight = Math.max(0, totalRows) * safeRowHeight
  if (totalRows <= 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      topSpacer: 0,
      bottomSpacer: 0,
      totalHeight: 0
    }
  }
  if (viewportHeight <= 0) {
    const endIndex = Math.min(totalRows, fallbackVisibleCount)
    return {
      startIndex: 0,
      endIndex,
      topSpacer: 0,
      bottomSpacer: Math.max(0, (totalRows - endIndex) * safeRowHeight),
      totalHeight
    }
  }

  const maxScrollTop = Math.max(0, totalHeight - viewportHeight)
  const clampedScrollTop = Math.max(0, Math.min(scrollTop, maxScrollTop))
  const visibleStart = Math.floor(clampedScrollTop / safeRowHeight)
  const visibleCount = Math.ceil(viewportHeight / safeRowHeight) + 1
  const startIndex = Math.max(0, Math.min(totalRows - 1, visibleStart - overscan))
  const endIndex = Math.min(totalRows, Math.max(startIndex, visibleStart + visibleCount + overscan))
  return {
    startIndex,
    endIndex,
    topSpacer: startIndex * safeRowHeight,
    bottomSpacer: Math.max(0, (totalRows - endIndex) * safeRowHeight),
    totalHeight
  }
}

export function formatCellText(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value instanceof Date) return value.toISOString()
  return String(value)
}
