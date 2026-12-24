// Public TypeScript contracts, slots, and labels for @jeryfan/kumi/filter-bar (L2 shell domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type FilterFacetKind = 'select' | 'multi-select' | 'boolean' | 'text'

export type FilterOperator = 'is' | 'is-not' | 'includes' | 'excludes' | 'contains'

export type FilterSortDirection = 'asc' | 'desc'

export type FilterBarDensity = 'comfortable' | 'compact'

export interface FilterFacetOption {
  readonly value: string
  readonly label: string
  readonly icon?: ReactNode
  readonly color?: string
  readonly badge?: string
  readonly count?: number
  readonly disabled?: boolean
}

export interface FilterFacet {
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly kind: FilterFacetKind
  readonly options?: readonly FilterFacetOption[]
  readonly operators?: readonly FilterOperator[]
  readonly placeholder?: string
  readonly trueLabel?: string
  readonly falseLabel?: string
}

export interface FilterRule {
  readonly id: string
  readonly facetId: string
  readonly operator: FilterOperator
  readonly values: readonly string[]
}

export interface FilterSortOption {
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly badge?: string
  readonly defaultDirection?: FilterSortDirection
}

export interface FilterSortValue {
  readonly field: string
  readonly direction: FilterSortDirection
}

export interface FilterPreset {
  readonly id: string
  readonly label: string
  readonly description?: string
  readonly icon?: ReactNode
  readonly rules: readonly FilterRule[]
  readonly searchQuery?: string
  readonly sort?: FilterSortValue | null
}

export interface FilterViewOption {
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly badge?: ReactNode
  readonly disabled?: boolean
}

export interface FilterBarState {
  readonly rules?: readonly FilterRule[]
  readonly searchQuery?: string
  readonly sort?: FilterSortValue | null
}

export type FilterFieldValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly (string | number | boolean)[]

export type FilterSortComparable = string | number | boolean | Date | null | undefined

export interface FilterBarGetters<T> {
  readonly getFieldValue?: (item: T, facetId: string) => FilterFieldValue
  readonly fields?: Readonly<Record<string, (item: T) => FilterFieldValue>>
  readonly getSearchText?: (item: T) => string | readonly (string | null | undefined)[]
  readonly getSortValue?: (item: T, field: string) => FilterSortComparable
  readonly sortComparators?: Readonly<Record<string, (a: T, b: T) => number>>
}

export type FilterBarSlot =
  | 'root'
  | 'mainRow'
  | 'searchWrap'
  | 'searchInput'
  | 'searchClear'
  | 'chips'
  | 'chip'
  | 'chipFacet'
  | 'chipOperator'
  | 'chipValue'
  | 'chipRemove'
  | 'addFilterButton'
  | 'popover'
  | 'popoverSearch'
  | 'popoverList'
  | 'popoverItem'
  | 'clearButton'
  | 'controls'
  | 'presetsButton'
  | 'sortWrap'
  | 'sortSelect'
  | 'sortDirectionButton'
  | 'viewSwitcher'
  | 'viewButton'
  | 'resultCount'

export interface FilterBarLabels {
  readonly toolbarLabel: string
  readonly searchPlaceholder: string
  readonly searchLabel: string
  readonly clearSearch: string
  readonly addFilter: string
  readonly addFilterAriaLabel: string
  readonly filterPopoverLabel: string
  readonly filterSearchPlaceholder: string
  readonly valueSearchPlaceholder: string
  readonly textValuePlaceholder: string
  readonly backToFacets: string
  readonly apply: string
  readonly done: string
  readonly removeFilter: (label: string) => string
  readonly editFilter: (label: string) => string
  readonly clearAll: string
  readonly noMatches: string
  readonly presets: string
  readonly presetsLabel: string
  readonly sortPlaceholder: string
  readonly sortLabel: string
  readonly sortAscending: string
  readonly sortDescending: string
  readonly viewSwitcherLabel: string
  readonly trueLabel: string
  readonly falseLabel: string
  readonly moreValues: (count: number) => string
  readonly resultCount: (shown: number, total?: number) => string
  readonly operators: Readonly<Record<FilterOperator, string>>
}

export type FilterBarLabelsInput = Partial<Omit<FilterBarLabels, 'operators'>> & {
  readonly operators?: Partial<Record<FilterOperator, string>>
}

export const DEFAULT_FILTER_BAR_LABELS: FilterBarLabels = {
  toolbarLabel: 'Filters and view controls',
  searchPlaceholder: 'Search…',
  searchLabel: 'Search items',
  clearSearch: 'Clear search',
  addFilter: 'Filter',
  addFilterAriaLabel: 'Add filter',
  filterPopoverLabel: 'Filter options',
  filterSearchPlaceholder: 'Filter by field…',
  valueSearchPlaceholder: 'Search values…',
  textValuePlaceholder: 'Type a value…',
  backToFacets: 'Back to fields',
  apply: 'Apply',
  done: 'Done',
  removeFilter: (label) => `Remove ${label} filter`,
  editFilter: (label) => `Edit ${label} filter`,
  clearAll: 'Clear all',
  noMatches: 'No matching options',
  presets: 'Presets',
  presetsLabel: 'Saved filter presets',
  sortPlaceholder: 'Sort by…',
  sortLabel: 'Sort field',
  sortAscending: 'Sort ascending',
  sortDescending: 'Sort descending',
  viewSwitcherLabel: 'Switch view',
  trueLabel: 'True',
  falseLabel: 'False',
  moreValues: (count) => `+${count}`,
  resultCount: (shown, total) => (total !== undefined ? `${shown} / ${total}` : `${shown}`),
  operators: {
    is: 'is',
    'is-not': 'is not',
    includes: 'includes',
    excludes: 'excludes',
    contains: 'contains'
  }
}

export interface FilterBarProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly facets?: readonly FilterFacet[]
  readonly rules?: readonly FilterRule[]
  readonly defaultRules?: readonly FilterRule[]
  readonly onRulesChange?: (rules: readonly FilterRule[]) => void
  readonly searchable?: boolean
  readonly searchQuery?: string
  readonly defaultSearchQuery?: string
  readonly onSearchQueryChange?: (query: string) => void
  readonly sortOptions?: readonly FilterSortOption[]
  readonly sort?: FilterSortValue | null
  readonly defaultSort?: FilterSortValue | null
  readonly onSortChange?: (sort: FilterSortValue | null) => void
  readonly presets?: readonly FilterPreset[]
  readonly activePresetId?: string | null
  readonly onApplyPreset?: (preset: FilterPreset) => void
  readonly views?: readonly FilterViewOption[]
  readonly activeView?: string
  readonly defaultActiveView?: string
  readonly onActiveViewChange?: (viewId: string) => void
  readonly onClearAll?: () => void
  readonly resultCount?: number
  readonly totalCount?: number
  readonly density?: FilterBarDensity
  readonly leadingSlot?: ReactNode
  readonly trailingSlot?: ReactNode
  readonly labels?: FilterBarLabelsInput
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<FilterBarSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
