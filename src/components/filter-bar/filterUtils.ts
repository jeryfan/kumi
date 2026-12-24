// Pure, server-safe rule evaluation, sorting, and operator helpers for @jeryfan/kumi/filter-bar.
import type {
  FilterBarGetters,
  FilterBarState,
  FilterFacet,
  FilterFieldValue,
  FilterOperator,
  FilterRule,
  FilterSortComparable
} from './types.js'

const DEFAULT_OPERATORS_BY_KIND: Readonly<Record<FilterFacet['kind'], readonly FilterOperator[]>> =
  {
    select: ['is', 'is-not'],
    'multi-select': ['includes', 'excludes', 'is', 'is-not'],
    boolean: ['is'],
    text: ['contains', 'is', 'is-not']
  }

export function getFacetOperators(facet: FilterFacet): readonly FilterOperator[] {
  if (facet.operators && facet.operators.length > 0) {
    return facet.operators
  }
  return DEFAULT_OPERATORS_BY_KIND[facet.kind]
}

export function matchesFilterRule<T>(
  item: T,
  rule: FilterRule,
  getters: FilterBarGetters<T>
): boolean {
  const targets = rule.values
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0)
  if (targets.length === 0) {
    return true
  }

  const raw = readFieldValue(item, rule.facetId, getters)
  const fieldValues = normalizeFieldValues(raw)

  switch (rule.operator) {
    case 'is':
    case 'includes':
      return fieldValues.some((value) => targets.includes(value))
    case 'is-not':
    case 'excludes':
      return !fieldValues.some((value) => targets.includes(value))
    case 'contains':
      return fieldValues.some((value) => targets.some((target) => value.includes(target)))
  }
}

export function applyFilterBarRules<T>(
  items: readonly T[],
  state: FilterBarState,
  getters: FilterBarGetters<T>
): readonly T[] {
  const rules = state.rules ?? []
  const searchTokens = tokenizeSearchQuery(state.searchQuery ?? '')

  const filtered = items.filter((item) => {
    if (searchTokens.length > 0) {
      const haystack = readSearchText(item, getters)
      for (const token of searchTokens) {
        if (!haystack.includes(token)) {
          return false
        }
      }
    }

    for (const rule of rules) {
      if (!matchesFilterRule(item, rule, getters)) {
        return false
      }
    }

    return true
  })

  const sort = state.sort
  if (!sort || !sort.field) {
    return filtered
  }

  const directionMultiplier = sort.direction === 'desc' ? -1 : 1
  const customComparator = getters.sortComparators?.[sort.field]

  return filtered.toSorted((a, b) => {
    if (customComparator) {
      return customComparator(a, b) * directionMultiplier
    }
    const left = readSortValue(a, sort.field, getters)
    const right = readSortValue(b, sort.field, getters)
    return compareSortValues(left, right, directionMultiplier)
  })
}

function readFieldValue<T>(
  item: T,
  facetId: string,
  getters: FilterBarGetters<T>
): FilterFieldValue {
  const fieldGetter = getters.fields?.[facetId]
  if (fieldGetter) {
    return fieldGetter(item)
  }
  if (getters.getFieldValue) {
    return getters.getFieldValue(item, facetId)
  }
  return undefined
}

function normalizeFieldValues(raw: FilterFieldValue): readonly string[] {
  if (raw === null || raw === undefined) {
    return []
  }
  if (Array.isArray(raw)) {
    const normalized: string[] = []
    for (const entry of raw) {
      if (entry !== null && entry !== undefined) {
        normalized.push(String(entry).trim().toLowerCase())
      }
    }
    return normalized
  }
  return [String(raw).trim().toLowerCase()]
}

function tokenizeSearchQuery(query: string): readonly string[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) {
    return []
  }
  return trimmed.split(/\s+/).filter((token) => token.length > 0)
}

function readSearchText<T>(item: T, getters: FilterBarGetters<T>): string {
  if (getters.getSearchText) {
    const raw = getters.getSearchText(item)
    if (Array.isArray(raw)) {
      return raw
        .filter((part): part is string => typeof part === 'string' && part.length > 0)
        .join(' ')
        .toLowerCase()
    }
    return typeof raw === 'string' ? raw.toLowerCase() : ''
  }

  if (getters.fields) {
    const parts: string[] = []
    for (const getter of Object.values(getters.fields)) {
      const value = getter(item)
      if (value === null || value === undefined) continue
      if (Array.isArray(value)) {
        for (const entry of value) {
          parts.push(String(entry))
        }
      } else {
        parts.push(String(value))
      }
    }
    return parts.join(' ').toLowerCase()
  }

  if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
    return String(item).toLowerCase()
  }
  return ''
}

function readSortValue<T>(
  item: T,
  field: string,
  getters: FilterBarGetters<T>
): FilterSortComparable {
  if (getters.getSortValue) {
    return getters.getSortValue(item, field)
  }
  const raw = readFieldValue(item, field, getters)
  if (
    raw === null ||
    raw === undefined ||
    typeof raw === 'string' ||
    typeof raw === 'number' ||
    typeof raw === 'boolean'
  ) {
    return raw
  }
  return raw.map((entry) => String(entry)).join(', ')
}

function compareSortValues(
  left: FilterSortComparable,
  right: FilterSortComparable,
  directionMultiplier: 1 | -1
): number {
  const leftMissing = left === null || left === undefined
  const rightMissing = right === null || right === undefined
  if (leftMissing && rightMissing) return 0
  if (leftMissing) return 1
  if (rightMissing) return -1

  if (left instanceof Date && right instanceof Date) {
    return (left.getTime() - right.getTime()) * directionMultiplier
  }
  if (typeof left === 'number' && typeof right === 'number') {
    if (Number.isNaN(left) && Number.isNaN(right)) return 0
    if (Number.isNaN(left)) return 1
    if (Number.isNaN(right)) return -1
    return (left - right) * directionMultiplier
  }
  if (typeof left === 'boolean' && typeof right === 'boolean') {
    return (Number(left) - Number(right)) * directionMultiplier
  }
  return (
    String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' }) *
    directionMultiplier
  )
}
