// Public TypeScript contracts, slots, and labels for @jeryfan/kumi/data-grid (L2 editors domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type DataGridSortDirection = 'asc' | 'desc'
export type DataGridAlign = 'start' | 'center' | 'end'
export type DataGridPinSide = 'left' | 'right' | false
export type DataGridSelectionMode = 'none' | 'single' | 'multiple'
export type DataGridDensity = 'comfortable' | 'compact'
export type DataGridEditKind = 'text' | 'number' | 'select'

export interface DataGridEditOption {
  readonly value: string
  readonly label: string
  readonly description?: string
  readonly badge?: string
  readonly disabled?: boolean
}

export interface DataGridSortItem {
  readonly columnId: string
  readonly direction: DataGridSortDirection
}

export interface DataGridCellContext<TRow> {
  readonly row: TRow
  readonly rowId: string
  readonly rowIndex: number
  readonly column: DataGridColumn<TRow>
  readonly value: unknown
  readonly selected: boolean
  readonly editing: boolean
}

export interface DataGridColumn<TRow> {
  readonly id: string
  readonly header: ReactNode
  readonly headerLabel?: string
  readonly headerIcon?: ReactNode
  readonly accessorKey?: keyof TRow & string
  readonly accessorFn?: (row: TRow) => unknown
  readonly cell?: (context: DataGridCellContext<TRow>) => ReactNode
  readonly width?: number
  readonly minWidth?: number
  readonly maxWidth?: number
  readonly align?: DataGridAlign
  readonly sortable?: boolean
  readonly sortFn?: (a: TRow, b: TRow) => number
  readonly resizable?: boolean
  readonly pinned?: DataGridPinSide
  readonly hideable?: boolean
  readonly editable?: boolean
  readonly editKind?: DataGridEditKind
  readonly editOptions?: readonly DataGridEditOption[]
  readonly editValue?: (row: TRow) => string
  readonly formatFilterValue?: (row: TRow) => string
  readonly numeric?: boolean
}

export type DataGridSlot =
  | 'root'
  | 'toolbar'
  | 'searchInput'
  | 'selectionBar'
  | 'scrollContainer'
  | 'header'
  | 'headerCell'
  | 'body'
  | 'row'
  | 'cell'
  | 'expandedRow'
  | 'emptyState'
  | 'footer'

export interface DataGridLabels {
  readonly gridRegion: string
  readonly searchPlaceholder: string
  readonly searchLabel: string
  readonly clearSearch: string
  readonly columns: string
  readonly resetColumns: string
  readonly densityComfortable: string
  readonly densityCompact: string
  readonly toggleDensity: string
  readonly selectAll: string
  readonly selectionColumn: string
  readonly selectRow: (rowIndex: number) => string
  readonly selectedCount: (count: number) => string
  readonly clearSelection: string
  readonly rowCount: (visible: number, total: number) => string
  readonly expandRow: string
  readonly collapseRow: string
  readonly sortColumn: (column: string) => string
  readonly resizeColumn: (column: string) => string
  readonly editCell: (column: string) => string
  readonly emptyTitle: string
  readonly emptyDescription: string
  readonly noMatchesTitle: string
  readonly noMatchesDescription: string
  readonly loadingLabel: string
}

export const DEFAULT_DATA_GRID_LABELS: DataGridLabels = {
  gridRegion: 'Data grid',
  searchPlaceholder: 'Filter rows…',
  searchLabel: 'Filter rows',
  clearSearch: 'Clear filter',
  columns: 'Columns',
  resetColumns: 'Reset columns',
  densityComfortable: 'Comfortable',
  densityCompact: 'Compact',
  toggleDensity: 'Toggle row density',
  selectAll: 'Select all visible rows',
  selectionColumn: 'Selection',
  selectRow: (rowIndex) => `Select row ${rowIndex + 1}`,
  selectedCount: (count) => `${count} selected`,
  clearSelection: 'Clear',
  rowCount: (visible, total) =>
    visible === total
      ? `${total.toLocaleString('en-US')} rows`
      : `${visible.toLocaleString('en-US')} / ${total.toLocaleString('en-US')} rows`,
  expandRow: 'Expand row details',
  collapseRow: 'Collapse row details',
  sortColumn: (column) => `Sort by ${column}`,
  resizeColumn: (column) => `Resize ${column} column`,
  editCell: (column) => `Edit ${column}`,
  emptyTitle: 'No data',
  emptyDescription: 'There are no records to display yet.',
  noMatchesTitle: 'No matching rows',
  noMatchesDescription: 'Try adjusting your filter or clearing the search query.',
  loadingLabel: 'Loading rows…'
}

export interface DataGridProps<TRow> extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onSelect'
> {
  readonly rows: readonly TRow[]
  readonly columns: readonly DataGridColumn<TRow>[]
  readonly getRowId: (row: TRow, index: number) => string
  readonly sorting?: readonly DataGridSortItem[]
  readonly defaultSorting?: readonly DataGridSortItem[]
  readonly onSortingChange?: (sorting: readonly DataGridSortItem[]) => void
  readonly searchQuery?: string
  readonly defaultSearchQuery?: string
  readonly onSearchQueryChange?: (query: string) => void
  /** Optional host filter predicate evaluated alongside searchQuery. */
  readonly filterRow?: (row: TRow) => boolean
  readonly columnWidths?: Readonly<Record<string, number>>
  readonly defaultColumnWidths?: Readonly<Record<string, number>>
  readonly onColumnWidthsChange?: (widths: Readonly<Record<string, number>>) => void
  readonly hiddenColumnIds?: readonly string[]
  readonly defaultHiddenColumnIds?: readonly string[]
  readonly onHiddenColumnIdsChange?: (hiddenIds: readonly string[]) => void
  readonly selectionMode?: DataGridSelectionMode
  readonly selectedRowIds?: readonly string[]
  readonly defaultSelectedRowIds?: readonly string[]
  readonly onSelectedRowIdsChange?: (ids: readonly string[]) => void
  readonly expandedRowIds?: readonly string[]
  readonly defaultExpandedRowIds?: readonly string[]
  readonly onExpandedRowIdsChange?: (ids: readonly string[]) => void
  readonly renderExpandedRow?: (row: TRow) => ReactNode
  readonly onCellCommit?: (row: TRow, columnId: string, nextValue: string) => void
  readonly onRowClick?: (row: TRow) => void
  readonly onRowDoubleClick?: (row: TRow) => void
  readonly density?: DataGridDensity
  readonly defaultDensity?: DataGridDensity
  readonly onDensityChange?: (density: DataGridDensity) => void
  readonly rowHeight?: number
  readonly overscan?: number
  readonly toolbar?: boolean
  readonly footer?: boolean
  readonly toolbarStart?: ReactNode
  readonly toolbarEnd?: ReactNode
  readonly renderSelectionActions?: (selectedRows: readonly TRow[]) => ReactNode
  readonly loading?: boolean
  readonly emptyState?: ReactNode
  readonly striped?: boolean
  readonly bordered?: boolean
  readonly labels?: Partial<DataGridLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<DataGridSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
