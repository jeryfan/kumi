// Pure filtering, literal highlight segmentation, timestamp formatting, cycle-safe cached serialization, and prefix-sum virtualization math for LogViewer.
import type { LogEntry, LogLevel, LogTimestampFormat } from './types.js'

export const ALL_LOG_LEVELS: readonly LogLevel[] = ['error', 'warn', 'info', 'success', 'debug']

export const TIMESTAMP_FORMATS: readonly LogTimestampFormat[] = [
  'time',
  'relative',
  'iso',
  'hidden'
]

export interface HighlightSegment {
  readonly text: string
  readonly match: boolean
}

export interface LogVirtualWindow {
  readonly startIndex: number
  readonly endIndex: number
  readonly totalHeight: number
}

const payloadCache = new WeakMap<object, string>()

export function countEntriesByLevel<TData>(
  entries: readonly LogEntry<TData>[]
): Readonly<Record<LogLevel, number>> {
  const counts: Record<LogLevel, number> = {
    error: 0,
    warn: 0,
    info: 0,
    success: 0,
    debug: 0
  }
  for (const entry of entries) {
    counts[entry.level] += 1
  }
  return counts
}

export function formatDetailsPayload(details: unknown): string {
  if (details === undefined) return ''
  if (typeof details === 'string') return details
  if (details instanceof Error) {
    return details.stack ?? `${details.name}: ${details.message}`
  }

  const isCacheableObj = typeof details === 'object' && details !== null
  if (isCacheableObj) {
    const cached = payloadCache.get(details)
    if (cached !== undefined) return cached
  }

  const ancestors: object[] = []
  let formatted: string
  try {
    formatted =
      JSON.stringify(
        details,
        function replacer(this: unknown, _key: string, value: unknown) {
          if (typeof value === 'bigint') {
            return value.toString()
          }
          if (value instanceof Error) {
            return { name: value.name, message: value.message, stack: value.stack }
          }
          if (typeof value === 'object' && value !== null) {
            while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) {
              ancestors.pop()
            }
            if (ancestors.includes(value)) {
              return '[Circular]'
            }
            ancestors.push(value)
          }
          return value
        },
        2
      ) ?? String(details)
  } catch {
    // Why: Fallback to String() when custom toJSON throws or exotic host objects cannot be serialized.
    formatted = String(details)
  }

  if (isCacheableObj) {
    payloadCache.set(details, formatted)
  }
  return formatted
}

export function filterLogEntries<TData>(
  entries: readonly LogEntry<TData>[],
  activeLevels: readonly LogLevel[],
  query: string,
  caseSensitive: boolean
): readonly LogEntry<TData>[] {
  const hasLevelFilter = activeLevels.length > 0 && activeLevels.length < ALL_LOG_LEVELS.length
  const levelSet = hasLevelFilter ? new Set(activeLevels) : null
  const trimmed = query.trim()
  const needle = caseSensitive ? trimmed : trimmed.toLowerCase()

  if (!levelSet && needle.length === 0) {
    return entries
  }

  return entries.filter((entry) => {
    if (levelSet && !levelSet.has(entry.level)) {
      return false
    }
    if (needle.length === 0) {
      return true
    }
    if (fieldMatches(entry.message, needle, caseSensitive)) return true
    if (entry.source && fieldMatches(entry.source, needle, caseSensitive)) return true
    if (fieldMatches(entry.level, needle, caseSensitive)) return true
    if (entry.details !== undefined) {
      return fieldMatches(formatDetailsPayload(entry.details), needle, caseSensitive)
    }
    return false
  })
}

export function splitHighlightSegments(
  text: string,
  query: string,
  caseSensitive: boolean
): readonly HighlightSegment[] {
  const trimmed = query.trim()
  if (trimmed.length === 0 || text.length === 0) {
    return [{ text, match: false }]
  }

  const needle = caseSensitive ? trimmed : trimmed.toLowerCase()
  const haystack = caseSensitive ? text : text.toLowerCase()

  if (haystack.length !== text.length) {
    return splitHighlightWithCharMap(text, needle)
  }

  const segments: HighlightSegment[] = []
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

export function parseTimestampMs(timestamp: string | number | Date | undefined): number | null {
  if (timestamp === undefined) return null
  if (timestamp instanceof Date) {
    const ms = timestamp.getTime()
    return Number.isFinite(ms) ? ms : null
  }
  if (typeof timestamp === 'number') {
    return Number.isFinite(timestamp) ? timestamp : null
  }
  const parsed = Date.parse(timestamp)
  return Number.isFinite(parsed) ? parsed : null
}

export function findBaseTimestampMs<TData>(entries: readonly LogEntry<TData>[]): number | null {
  for (const entry of entries) {
    const ms = parseTimestampMs(entry.timestamp)
    if (ms !== null) return ms
  }
  return null
}

export function formatLogTimestamp(
  timestamp: string | number | Date | undefined,
  format: LogTimestampFormat,
  baseTimestampMs: number | null
): string {
  if (format === 'hidden' || timestamp === undefined) return ''
  const ms = parseTimestampMs(timestamp)
  if (ms === null) {
    return typeof timestamp === 'string' ? timestamp : ''
  }

  if (format === 'iso') {
    return new Date(ms).toISOString()
  }

  if (format === 'relative') {
    const deltaMs = baseTimestampMs === null ? 0 : Math.max(0, ms - baseTimestampMs)
    if (deltaMs < 1000) {
      return `+${Math.round(deltaMs)}ms`
    }
    if (deltaMs < 60_000) {
      return `+${(deltaMs / 1000).toFixed(2)}s`
    }
    const mins = Math.floor(deltaMs / 60_000)
    const secs = ((deltaMs % 60_000) / 1000).toFixed(1)
    return `+${mins}m ${secs}s`
  }

  const d = new Date(ms)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  const millis = String(d.getMilliseconds()).padStart(3, '0')
  return `${hh}:${mm}:${ss}.${millis}`
}

export function formatDurationMs(durationMs: number | undefined): string {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) {
    return ''
  }
  if (durationMs < 1000) {
    return `${Math.round(durationMs)}ms`
  }
  return `${(durationMs / 1000).toFixed(2)}s`
}

export function serializeLogEntry<TData>(
  entry: LogEntry<TData>,
  timestampFormat: LogTimestampFormat,
  baseTimestampMs: number | null
): string {
  const parts: string[] = []
  const ts = formatLogTimestamp(
    entry.timestamp,
    timestampFormat === 'hidden' ? 'time' : timestampFormat,
    baseTimestampMs
  )
  if (ts) parts.push(`[${ts}]`)
  parts.push(`[${entry.level.toUpperCase()}]`)
  if (entry.source) parts.push(`[${entry.source}]`)
  parts.push(entry.message)
  if (entry.durationMs !== undefined) {
    const dur = formatDurationMs(entry.durationMs)
    if (dur) parts.push(`(${dur})`)
  }
  const line = parts.join(' ')
  if (entry.details !== undefined) {
    return `${line}\n${formatDetailsPayload(entry.details)}`
  }
  return line
}

export function serializeLogEntries<TData>(
  entries: readonly LogEntry<TData>[],
  timestampFormat: LogTimestampFormat,
  baseTimestampMsOverride?: number | null
): string {
  const baseMs =
    baseTimestampMsOverride !== undefined ? baseTimestampMsOverride : findBaseTimestampMs(entries)
  return entries.map((entry) => serializeLogEntry(entry, timestampFormat, baseMs)).join('\n')
}

export function buildRowOffsets(count: number, getHeight: (index: number) => number): Float64Array {
  const offsets = new Float64Array(count + 1)
  let acc = 0
  for (let i = 0; i < count; i += 1) {
    offsets[i] = acc
    acc += getHeight(i)
  }
  offsets[count] = acc
  return offsets
}

export function computeLogVirtualWindow(
  offsets: Float64Array,
  count: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = 8
): LogVirtualWindow {
  const totalHeight = offsets[count] ?? 0
  if (count === 0) {
    return { startIndex: 0, endIndex: -1, totalHeight: 0 }
  }

  const clampedTop = Math.max(0, scrollTop)
  const bottom = clampedTop + Math.max(viewportHeight, 1)

  let lo = 0
  let hi = count - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if ((offsets[mid + 1] ?? totalHeight) <= clampedTop) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  const firstVisible = lo

  lo = firstVisible
  hi = count - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if ((offsets[mid] ?? 0) < bottom) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  const lastVisible = (offsets[lo] ?? 0) < bottom ? lo : Math.max(firstVisible, lo - 1)

  return {
    startIndex: Math.max(0, firstVisible - overscan),
    endIndex: Math.min(count - 1, lastVisible + overscan),
    totalHeight
  }
}

function fieldMatches(value: string, needle: string, caseSensitive: boolean): boolean {
  return (caseSensitive ? value : value.toLowerCase()).includes(needle)
}

function splitHighlightWithCharMap(text: string, lowerNeedle: string): readonly HighlightSegment[] {
  let lower = ''
  const origStart: number[] = []
  const origEnd: number[] = []

  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charAt(i)
    const folded = ch.toLowerCase()
    for (let j = 0; j < folded.length; j += 1) {
      origStart.push(i)
      origEnd.push(i + 1)
    }
    lower += folded
  }

  const segments: HighlightSegment[] = []
  let origCursor = 0
  let searchPos = 0
  let hit = lower.indexOf(lowerNeedle, searchPos)

  while (hit !== -1) {
    const matchStart = origStart[hit] ?? origCursor
    const matchEnd = origEnd[hit + lowerNeedle.length - 1] ?? matchStart
    if (matchStart > origCursor) {
      segments.push({ text: text.slice(origCursor, matchStart), match: false })
    }
    if (matchEnd > matchStart) {
      segments.push({ text: text.slice(matchStart, matchEnd), match: true })
    }
    origCursor = Math.max(origCursor, matchEnd)
    searchPos = hit + lowerNeedle.length
    hit = lower.indexOf(lowerNeedle, searchPos)
  }

  if (origCursor < text.length) {
    segments.push({ text: text.slice(origCursor), match: false })
  }

  return segments.length > 0 ? segments : [{ text, match: false }]
}
