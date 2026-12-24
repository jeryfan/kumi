// Pure internal helpers for PropertyInspector value comparison, clamping, filtering, and validation.
import type {
  InspectorField,
  InspectorFieldValidation,
  InspectorKvEntry,
  InspectorLabels,
  InspectorSection,
  InspectorValues
} from './types.js'

export const DEFAULT_INSPECTOR_LABELS: InspectorLabels = {
  region: 'Property inspector',
  searchPlaceholder: 'Filter properties…',
  searchLabel: 'Filter properties',
  clearSearch: 'Clear filter',
  resetField: (label) => `Reset ${label} to default`,
  resetAll: 'Reset all',
  modifiedCount: (count) => `${count} modified`,
  emptyTitle: 'No properties to inspect.',
  noMatchesTitle: 'No matching properties.',
  noMatchesAction: 'Clear filter',
  selectPlaceholder: 'Select…',
  addTagPlaceholder: 'Add item…',
  removeTag: (tag) => `Remove ${tag}`,
  addKvPair: 'Add entry',
  removeKvPair: (index) => `Remove entry ${index + 1}`,
  keyPlaceholder: 'Key',
  valuePlaceholder: 'Value',
  kvKeyLabel: (label, index) => `${label} key ${index + 1}`,
  kvValueLabel: (label, index) => `${label} value ${index + 1}`,
  colorPickerLabel: (label) => `Pick color for ${label}`,
  scrubHint: 'Drag horizontally to adjust value',
  variablePlaceholder: 'Select variable…',
  insertVariable: 'Insert variable',
  searchVariables: 'Search variables…',
  noVariables: 'No upstream variables available.',
  clearVariable: 'Clear variable',
  unresolvedVariable: 'Unresolved variable',
  variablesGroup: 'Variables',
  templateSlashHint: 'Type /'
}

export const DEFAULT_COLOR_SWATCHES: readonly string[] = [
  '#4b718a',
  '#2563eb',
  '#0f766e',
  '#16a34a',
  '#ca8a04',
  '#ea580c',
  '#dc2626',
  '#7c3aed'
]

export function resolveInspectorLabels(overrides?: Partial<InspectorLabels>): InspectorLabels {
  if (!overrides) return DEFAULT_INSPECTOR_LABELS
  return { ...DEFAULT_INSPECTOR_LABELS, ...overrides }
}

export function isInspectorKvEntry(value: unknown): value is InspectorKvEntry {
  if (typeof value !== 'object' || value === null) return false
  return (
    'key' in value &&
    'value' in value &&
    typeof value.key === 'string' &&
    typeof value.value === 'string'
  )
}

export function readStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

export function readKvEntries(value: unknown): readonly InspectorKvEntry[] {
  if (!Array.isArray(value)) return []
  return value.filter(isInspectorKvEntry)
}

export function cloneInspectorValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value instanceof Date) return new Date(value.getTime())
  if (Array.isArray(value)) {
    if (seen.has(value)) return value
    seen.add(value)
    return value.map((item) => cloneInspectorValue(item, seen))
  }
  if (isPlainRecord(value)) {
    if (seen.has(value)) return value
    seen.add(value)
    const copy: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      copy[k] = cloneInspectorValue(v, seen)
    }
    return copy
  }
  return value
}

export function areInspectorValuesEqual(
  a: unknown,
  b: unknown,
  seen = new WeakMap<object, WeakSet<object>>()
): boolean {
  if (Object.is(a, b)) return true
  if (a instanceof Date && b instanceof Date) {
    return Object.is(a.getTime(), b.getTime())
  }
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) {
    return true
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    const paired = seen.get(a)
    if (paired?.has(b)) return true
    if (paired) paired.add(b)
    else seen.set(a, new WeakSet([b]))
    for (let i = 0; i < a.length; i += 1) {
      if (!areInspectorValuesEqual(a[i], b[i], seen)) return false
    }
    return true
  }
  if (isPlainRecord(a) && isPlainRecord(b)) {
    const aEntries = Object.entries(a)
    const bEntries = Object.entries(b)
    if (aEntries.length !== bEntries.length) return false
    const paired = seen.get(a)
    if (paired?.has(b)) return true
    if (paired) paired.add(b)
    else seen.set(a, new WeakSet([b]))
    for (const [key, val] of aEntries) {
      if (!Object.hasOwn(b, key)) return false
      const bVal = Object.getOwnPropertyDescriptor(b, key)?.value
      if (!areInspectorValuesEqual(val, bVal, seen)) return false
    }
    return true
  }
  return false
}

export function resolveFieldValue(field: InspectorField, values: InspectorValues): unknown {
  const current = Object.hasOwn(values, field.key) ? values[field.key] : undefined
  return current !== undefined ? current : field.defaultValue
}

export function isFieldModified(field: InspectorField, value: unknown): boolean {
  if (field.defaultValue === undefined) return false
  if (value === undefined) return false
  return !areInspectorValuesEqual(value, field.defaultValue)
}

export function isFieldHidden(field: InspectorField, values: InspectorValues): boolean {
  if (typeof field.hidden === 'function') {
    return field.hidden(values)
  }
  return field.hidden === true
}

export function resolveFieldLayout(
  field: InspectorField,
  inspectorLayout: 'auto' | 'row' | 'stack'
): 'row' | 'stack' {
  if (field.layout) return field.layout
  if (inspectorLayout !== 'auto') return inspectorLayout
  if (
    field.kind === 'textarea' ||
    field.kind === 'code' ||
    field.kind === 'template' ||
    field.kind === 'tags' ||
    field.kind === 'kv' ||
    field.kind === 'slider' ||
    field.kind === 'custom'
  ) {
    return 'stack'
  }
  return 'row'
}

export function getStepDecimals(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0
  const text = String(step).toLowerCase()
  const expIndex = text.indexOf('e-')
  if (expIndex >= 0) {
    const mantissa = text.slice(0, expIndex)
    const dotInMantissa = mantissa.indexOf('.')
    const mantissaDecimals = dotInMantissa >= 0 ? mantissa.length - dotInMantissa - 1 : 0
    const exp = Number.parseInt(text.slice(expIndex + 2), 10)
    return Number.isFinite(exp) ? exp + mantissaDecimals : mantissaDecimals
  }
  const dotIndex = text.indexOf('.')
  return dotIndex >= 0 ? text.length - dotIndex - 1 : 0
}

export function clampInspectorNumber(
  raw: number,
  options: {
    readonly min?: number
    readonly max?: number
    readonly step?: number
  }
): number {
  let next = Number.isFinite(raw) ? raw : 0
  if (options.min !== undefined && Number.isFinite(options.min)) {
    next = Math.max(options.min, next)
  }
  if (options.max !== undefined && Number.isFinite(options.max)) {
    next = Math.min(options.max, next)
  }
  const decimals = options.step !== undefined ? getStepDecimals(options.step) : 0
  if (decimals > 0) {
    const factor = 10 ** Math.min(decimals, 8)
    next = Math.round(next * factor) / factor
  }
  return Object.is(next, -0) ? 0 : next
}

export function isValidHexColor(value: string): boolean {
  const trimmed = value.trim()
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) || /^#[0-9a-fA-F]{3}$/.test(trimmed)
}

export function normalizeHexColor(value: string, fallback = '#4b718a'): string {
  const trimmed = value.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase()
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1]
    const g = trimmed[2]
    const b = trimmed[3]
    if (r && g && b) {
      return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
    }
  }
  return fallback
}

export function validateInspectorField(
  field: InspectorField,
  value: unknown,
  values: InspectorValues
): InspectorFieldValidation | null {
  if (!field.validate) return null
  const result = field.validate(value, values)
  if (!result) return null
  if (typeof result === 'string') {
    const trimmed = result.trim()
    return trimmed ? { level: 'error', message: trimmed } : null
  }
  const trimmed = result.message.trim()
  return trimmed ? { level: result.level, message: trimmed } : null
}

export interface FilteredInspectorSection {
  readonly section: InspectorSection
  readonly fields: readonly InspectorField[]
}

export function filterInspectorSections(
  sections: readonly InspectorSection[],
  values: InspectorValues,
  query: string
): readonly FilteredInspectorSection[] {
  const normalized = query.trim().toLowerCase()
  const result: FilteredInspectorSection[] = []
  for (const section of sections) {
    const visibleFields = section.fields.filter((field) => !isFieldHidden(field, values))
    if (visibleFields.length === 0) continue
    if (!normalized) {
      result.push({ section, fields: visibleFields })
      continue
    }
    const sectionMatches =
      section.title.toLowerCase().includes(normalized) ||
      (section.description?.toLowerCase().includes(normalized) ?? false)
    const matchedFields = sectionMatches
      ? visibleFields
      : visibleFields.filter((field) => {
          return (
            field.label.toLowerCase().includes(normalized) ||
            field.key.toLowerCase().includes(normalized) ||
            (field.description?.toLowerCase().includes(normalized) ?? false)
          )
        })
    if (matchedFields.length > 0) {
      result.push({ section, fields: matchedFields })
    }
  }
  return result
}

export function formatReadonlyValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') return value || '—'
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map((item) => String(item)).join(', ')
  try {
    return JSON.stringify(value)
  } catch {
    // Why: Fallback safely for exotic host objects (BigInt/cyclic) in readonly display.
    return String(value)
  }
}

export function buildDefaultValuesFromSections(
  sections: readonly InspectorSection[],
  initial?: InspectorValues
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const section of sections) {
    for (const field of section.fields) {
      if (field.defaultValue !== undefined) {
        out[field.key] = cloneInspectorValue(field.defaultValue)
      }
    }
  }
  if (initial) {
    for (const [k, v] of Object.entries(initial)) {
      out[k] = cloneInspectorValue(v)
    }
  }
  return out
}

function isPlainRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}
