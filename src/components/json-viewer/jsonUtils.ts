// Pure JSON parsing, JSONPath formatting, cycle-safe tree flattening, deep search, and serialization utilities for JsonViewer.
import type { JsonTreeNode, JsonValueKind } from './types.js'

export interface JsonHighlightSegment {
  readonly text: string
  readonly match: boolean
}

export interface JsonParseResult {
  readonly ok: true
  readonly value: unknown
}

export interface JsonParseFailure {
  readonly ok: false
  readonly error: string
}

export interface JsonSearchIndex {
  readonly matchedPaths: readonly string[]
  readonly matchedPathSet: ReadonlySet<string>
  readonly revealPathSet: ReadonlySet<string>
}

export interface FlattenedJsonTree {
  readonly nodes: readonly JsonTreeNode[]
  readonly truncated: boolean
}

export function parseJsonTextSafe(rawText: string): JsonParseResult | JsonParseFailure {
  const normalized = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText
  try {
    const parsed: unknown = JSON.parse(normalized)
    return { ok: true, value: parsed }
  } catch (err) {
    // Why: Invalid JSON input must surface a controlled syntax error state rather than throwing during render.
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to parse JSON input.'
    }
  }
}

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/

export function formatJsonPathSegment(parentPath: string, key: string | number): string {
  if (typeof key === 'number') {
    return `${parentPath}[${key}]`
  }
  if (IDENTIFIER_RE.test(key)) {
    return `${parentPath}.${key}`
  }
  return `${parentPath}[${JSON.stringify(key)}]`
}

export function classifyJsonValue(value: unknown): JsonValueKind {
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  if (value instanceof Date) return 'string'
  if (Array.isArray(value)) return 'array'
  switch (typeof value) {
    case 'string':
      return 'string'
    case 'number':
    case 'bigint':
      return 'number'
    case 'boolean':
      return 'boolean'
    case 'object':
      return 'object'
    default:
      return 'string'
  }
}

export function formatScalarValue(value: unknown, kind: JsonValueKind): string {
  if (value instanceof Date) {
    return JSON.stringify(Number.isFinite(value.getTime()) ? value.toISOString() : 'Invalid Date')
  }
  switch (kind) {
    case 'string':
      return JSON.stringify(typeof value === 'string' ? value : String(value))
    case 'number':
      return typeof value === 'bigint' ? `${value.toString()}n` : String(value)
    case 'boolean':
      return value ? 'true' : 'false'
    case 'null':
      return 'null'
    case 'undefined':
      return 'undefined'
    case 'circular':
      return '[Circular]'
    case 'array':
      return '[]'
    case 'object':
      return '{}'
  }
}

export const MAX_TRAVERSAL_DEPTH = 128
export const MAX_VISITED_NODES = 100_000

interface SerializationBudget {
  visited: number
  readonly maxDepth: number
  readonly maxVisited: number
}

export function serializeJsonSafely(
  value: unknown,
  sortKeys = false,
  space = 2,
  maxDepth = MAX_TRAVERSAL_DEPTH,
  maxVisitedNodes = MAX_VISITED_NODES
): string {
  if (value === undefined) return 'undefined'
  try {
    const normalized = normalizeForSerialization(value, sortKeys, new Set<object>(), 0, {
      visited: 0,
      maxDepth,
      maxVisited: maxVisitedNodes
    })
    return JSON.stringify(normalized, null, space) ?? String(value)
  } catch {
    // Why: Fallback to String() if exotic host objects throw inside custom getters or toJSON().
    return String(value)
  }
}

export function collectDefaultExpandedPaths(
  value: unknown,
  maxDepth: number,
  sortKeys: boolean,
  maxPaths = 4000,
  maxVisitedNodes = MAX_VISITED_NODES
): readonly string[] {
  const effectiveMaxDepth = Math.min(maxDepth, MAX_TRAVERSAL_DEPTH)
  if (effectiveMaxDepth <= 0) return []
  const result: string[] = []
  const ancestors = new Set<object>()
  let visited = 0

  function visit(current: unknown, path: string, depth: number): void {
    if (depth >= effectiveMaxDepth || result.length >= maxPaths || visited >= maxVisitedNodes) {
      return
    }
    visited += 1
    const kind = classifyJsonValue(current)
    if (kind !== 'object' && kind !== 'array') return
    const obj = current as object // Why: kind is verified object or array.
    if (ancestors.has(obj)) return

    const entries = getObjectEntries(current, kind, sortKeys)
    if (entries.length === 0) return

    result.push(path)
    ancestors.add(obj)
    for (const [key, childVal] of entries) {
      if (result.length >= maxPaths || visited >= maxVisitedNodes) break
      visit(childVal, formatJsonPathSegment(path, key), depth + 1)
    }
    ancestors.delete(obj)
  }

  visit(value, '$', 0)
  return result
}

export function searchJsonValue(
  value: unknown,
  query: string,
  caseSensitive: boolean,
  sortKeys: boolean,
  maxMatches = 2000,
  maxDepth = MAX_TRAVERSAL_DEPTH,
  maxVisitedNodes = MAX_VISITED_NODES
): JsonSearchIndex {
  const trimmed = query.trim()
  if (trimmed.length === 0) {
    return {
      matchedPaths: [],
      matchedPathSet: new Set(),
      revealPathSet: new Set()
    }
  }

  const effectiveMaxDepth = Math.min(maxDepth, MAX_TRAVERSAL_DEPTH)
  const needle = caseSensitive ? trimmed : trimmed.toLowerCase()
  const isPathQuery = trimmed.startsWith('$') || trimmed.includes('.') || trimmed.includes('[')
  const matchedPaths: string[] = []
  const matchedPathSet = new Set<string>()
  const revealPathSet = new Set<string>()
  const ancestors = new Set<object>()
  const ancestorChain: string[] = []
  let visited = 0

  function visit(
    current: unknown,
    path: string,
    parentPath: string | null,
    keyName: string | null,
    depth: number
  ): void {
    if (matchedPaths.length >= maxMatches || visited >= maxVisitedNodes) return
    visited += 1
    const kind = classifyJsonValue(current)
    const isContainer = kind === 'object' || kind === 'array'
    const isCircular = isContainer && ancestors.has(current as object) // Why: isContainer guarantees non-null object.
    const effectiveKind: JsonValueKind = isCircular ? 'circular' : kind
    const formatted = isContainer && !isCircular ? '' : formatScalarValue(current, effectiveKind)

    const keyMatched = keyName !== null && matchesNeedle(keyName, needle, caseSensitive)
    const valueMatched = formatted.length > 0 && matchesNeedle(formatted, needle, caseSensitive)
    const pathMatched =
      isPathQuery &&
      parentPath !== null &&
      matchesNeedle(path, needle, caseSensitive) &&
      !matchesNeedle(parentPath, needle, caseSensitive)

    if (keyMatched || valueMatched || pathMatched) {
      matchedPaths.push(path)
      matchedPathSet.add(path)
      for (const ancestorPath of ancestorChain) {
        revealPathSet.add(ancestorPath)
      }
    }

    if (!isContainer || isCircular || depth >= effectiveMaxDepth) return
    const obj = current as object // Why: isContainer guarantees non-null object.
    ancestors.add(obj)
    ancestorChain.push(path)
    const entries = getObjectEntries(current, kind, sortKeys)
    for (const [key, childVal] of entries) {
      if (matchedPaths.length >= maxMatches || visited >= maxVisitedNodes) break
      visit(childVal, formatJsonPathSegment(path, key), path, String(key), depth + 1)
    }
    ancestorChain.pop()
    ancestors.delete(obj)
  }

  visit(value, '$', null, null, 0)
  return { matchedPaths, matchedPathSet, revealPathSet }
}

export function buildFlattenedJsonTree(
  value: unknown,
  expandedPaths: ReadonlySet<string>,
  options: {
    readonly sortKeys: boolean
    readonly maxNodes: number
    readonly maxDepth?: number
    readonly maxVisitedNodes?: number
  }
): FlattenedJsonTree {
  const nodes: JsonTreeNode[] = []
  let truncated = false
  const ancestors = new Set<object>()
  const effectiveMaxDepth = Math.min(options.maxDepth ?? MAX_TRAVERSAL_DEPTH, MAX_TRAVERSAL_DEPTH)
  const maxVisited = options.maxVisitedNodes ?? MAX_VISITED_NODES
  let visited = 0

  function visit(
    current: unknown,
    path: string,
    parentPath: string | null,
    keyName: string | null,
    isArrayIndex: boolean,
    depth: number,
    posInSet: number,
    setSize: number
  ): void {
    if (nodes.length >= options.maxNodes || visited >= maxVisited) {
      truncated = true
      return
    }
    visited += 1

    const kind = classifyJsonValue(current)
    const isContainer = kind === 'object' || kind === 'array'
    const isCircular = isContainer && ancestors.has(current as object) // Why: isContainer guarantees non-null object.

    if (!isContainer || isCircular) {
      const effectiveKind: JsonValueKind = isCircular ? 'circular' : kind
      const formatted = formatScalarValue(current, effectiveKind)
      nodes.push({
        path,
        parentPath,
        keyName,
        isArrayIndex,
        depth,
        posInSet,
        setSize,
        kind: effectiveKind,
        value: current,
        childCount: 0,
        expandable: false,
        previewText: formatted,
        formattedValue: formatted
      })
      return
    }

    const entries = getObjectEntries(current, kind, options.sortKeys)
    const atDepthLimit = depth >= effectiveMaxDepth
    const expandable = entries.length > 0 && !atDepthLimit
    const previewText = buildContainerPreview(entries, kind)

    nodes.push({
      path,
      parentPath,
      keyName,
      isArrayIndex,
      depth,
      posInSet,
      setSize,
      kind,
      value: current,
      childCount: entries.length,
      expandable,
      previewText,
      formattedValue: kind === 'array' ? '[]' : '{}'
    })

    if (atDepthLimit && entries.length > 0 && expandedPaths.has(path)) {
      truncated = true
      return
    }

    if (!expandable || !expandedPaths.has(path)) {
      return
    }

    const obj = current as object // Why: isContainer guarantees non-null object.
    ancestors.add(obj)
    for (let i = 0; i < entries.length; i += 1) {
      if (nodes.length >= options.maxNodes || visited >= maxVisited) {
        truncated = true
        break
      }
      const entry = entries[i]
      if (!entry) continue
      const [key, childVal] = entry
      visit(
        childVal,
        formatJsonPathSegment(path, key),
        path,
        String(key),
        typeof key === 'number',
        depth + 1,
        i + 1,
        entries.length
      )
    }
    ancestors.delete(obj)
  }

  visit(value, '$', null, null, false, 0, 1, 1)
  return { nodes, truncated }
}

export function splitJsonHighlightSegments(
  text: string,
  query: string,
  caseSensitive: boolean
): readonly JsonHighlightSegment[] {
  const trimmed = query.trim()
  if (trimmed.length === 0 || text.length === 0) {
    return [{ text, match: false }]
  }

  const needle = caseSensitive ? trimmed : trimmed.toLowerCase()
  const haystack = caseSensitive ? text : text.toLowerCase()
  if (haystack.length !== text.length) {
    return splitHighlightWithCharMap(text, needle)
  }

  const segments: JsonHighlightSegment[] = []
  let cursor = 0
  let hit = haystack.indexOf(needle, cursor)
  while (hit !== -1) {
    if (hit > cursor) {
      segments.push({ text: text.slice(cursor, hit), match: false })
    }
    segments.push({ text: text.slice(hit, hit + needle.length), match: true })
    cursor = hit + needle.length
    hit = haystack.indexOf(needle, cursor)
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), match: false })
  }
  return segments.length > 0 ? segments : [{ text, match: false }]
}

export function findRawLineMatches(
  lines: readonly string[],
  query: string,
  caseSensitive: boolean
): readonly number[] {
  const trimmed = query.trim()
  if (trimmed.length === 0) return []
  const needle = caseSensitive ? trimmed : trimmed.toLowerCase()
  const matchedLineIndices: number[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (matchesNeedle(line, needle, caseSensitive)) {
      matchedLineIndices.push(i)
    }
  }
  return matchedLineIndices
}

function normalizeForSerialization(
  current: unknown,
  sortKeys: boolean,
  ancestors: Set<object>,
  depth: number,
  budget: SerializationBudget
): unknown {
  if (budget.visited >= budget.maxVisited) return '[Truncated]'
  budget.visited += 1

  if (current === null || current === undefined) return current
  if (typeof current === 'bigint') return current.toString()
  if (current instanceof Date) {
    return Number.isFinite(current.getTime()) ? current.toISOString() : null
  }
  if (typeof current !== 'object') return current

  if (ancestors.has(current)) return '[Circular]'
  if (depth >= budget.maxDepth) return '[Max Depth]'
  ancestors.add(current)

  if (Array.isArray(current)) {
    const out: unknown[] = []
    for (let i = 0; i < current.length; i += 1) {
      if (budget.visited >= budget.maxVisited) {
        out.push('[Truncated]')
        break
      }
      out.push(normalizeForSerialization(current[i], sortKeys, ancestors, depth + 1, budget))
    }
    ancestors.delete(current)
    return out
  }

  const record = current as Record<string, unknown> // Why: current is verified non-null non-array object.
  const keys = sortKeys ? Object.keys(record).toSorted() : Object.keys(record)
  const out: Record<string, unknown> = {}
  for (const key of keys) {
    if (budget.visited >= budget.maxVisited) {
      Object.defineProperty(out, '…', {
        value: '[Truncated]',
        enumerable: true,
        writable: true,
        configurable: true
      })
      break
    }
    const val = record[key]
    if (val !== undefined && typeof val !== 'function' && typeof val !== 'symbol') {
      Object.defineProperty(out, key, {
        value: normalizeForSerialization(val, sortKeys, ancestors, depth + 1, budget),
        enumerable: true,
        writable: true,
        configurable: true
      })
    }
  }
  ancestors.delete(current)
  return out
}

function getObjectEntries(
  value: unknown,
  kind: 'object' | 'array',
  sortKeys: boolean
): readonly (readonly [string | number, unknown])[] {
  if (kind === 'array') {
    const arr = value as readonly unknown[] // Why: kind === 'array' verified via Array.isArray.
    return arr.map((item, idx) => [idx, item] as const)
  }
  const record = value as Record<string, unknown> // Why: kind === 'object' guarantees non-null object.
  const keys = sortKeys ? Object.keys(record).toSorted() : Object.keys(record)
  return keys.map((key) => [key, record[key]] as const)
}

function buildContainerPreview(
  entries: readonly (readonly [string | number, unknown])[],
  kind: 'object' | 'array'
): string {
  if (entries.length === 0) {
    return kind === 'array' ? '[]' : '{}'
  }
  const previewLimit = 3
  const snippets: string[] = []
  for (let i = 0; i < Math.min(entries.length, previewLimit); i += 1) {
    const entry = entries[i]
    if (!entry) continue
    const [key, val] = entry
    const childKind = classifyJsonValue(val)
    let compact: string
    if (childKind === 'array') {
      compact = `[${(val as readonly unknown[]).length}]` // Why: childKind === 'array' verified via Array.isArray.
    } else if (childKind === 'object') {
      compact = '{…}'
    } else if (childKind === 'string' && !(val instanceof Date)) {
      const str = typeof val === 'string' ? val : String(val)
      compact = JSON.stringify(str.length > 24 ? `${str.slice(0, 24)}…` : str)
    } else {
      compact = formatScalarValue(val, childKind)
    }
    snippets.push(kind === 'array' ? compact : `${String(key)}: ${compact}`)
  }
  const suffix = entries.length > previewLimit ? ', …' : ''
  return kind === 'array'
    ? `[ ${snippets.join(', ')}${suffix} ]`
    : `{ ${snippets.join(', ')}${suffix} }`
}

function matchesNeedle(text: string, needle: string, caseSensitive: boolean): boolean {
  return (caseSensitive ? text : text.toLowerCase()).includes(needle)
}

function splitHighlightWithCharMap(
  text: string,
  lowerNeedle: string
): readonly JsonHighlightSegment[] {
  let lower = ''
  const origStart: number[] = []
  const origEnd: number[] = []

  for (let i = 0; i < text.length; i += 1) {
    const folded = text.charAt(i).toLowerCase()
    for (let j = 0; j < folded.length; j += 1) {
      origStart.push(i)
      origEnd.push(i + 1)
    }
    lower += folded
  }

  const segments: JsonHighlightSegment[] = []
  let origCursor = 0
  let searchPos = 0
  let hit = lower.indexOf(lowerNeedle, searchPos)
  while (hit !== -1) {
    const start = origStart[hit] ?? origCursor
    const end = origEnd[hit + lowerNeedle.length - 1] ?? start
    if (start > origCursor) {
      segments.push({ text: text.slice(origCursor, start), match: false })
    }
    if (end > start) {
      segments.push({ text: text.slice(start, end), match: true })
    }
    origCursor = Math.max(origCursor, end)
    searchPos = hit + lowerNeedle.length
    hit = lower.indexOf(lowerNeedle, searchPos)
  }
  if (origCursor < text.length) {
    segments.push({ text: text.slice(origCursor), match: false })
  }
  return segments.length > 0 ? segments : [{ text, match: false }]
}
