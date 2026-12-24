// Public TypeScript contracts for @jeryfan/kumi/log-viewer (L2 viewers component — zero optional peers).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { KumiDensity } from '../../provider/index.js'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'success'

export type LogTimestampFormat = 'time' | 'iso' | 'relative' | 'hidden'

export interface LogEntry<TData = unknown> {
  readonly id: string
  readonly timestamp?: string | number | Date
  readonly level: LogLevel
  /** Optional subsystem or service tag (e.g., "vite", "tsc", "vitest", "agent"). */
  readonly source?: string
  readonly message: string
  /** Optional structured payload or stack trace displayed in an expandable inline drawer. */
  readonly details?: unknown
  /** Optional execution duration in milliseconds rendered as a compact pill. */
  readonly durationMs?: number
  /** Optional collapsed duplicate count (e.g., 3 renders "×3"). */
  readonly count?: number
  readonly data?: TData
}

export type LogViewerSlot =
  | 'root'
  | 'toolbar'
  | 'levelFilter'
  | 'searchInput'
  | 'viewport'
  | 'row'
  | 'details'
  | 'followBanner'
  | 'empty'

export interface LogViewerLabels {
  readonly viewerLabel: string
  readonly toolbarLabel: string
  readonly levelFilterLabel: string
  readonly allLevels: string
  readonly levelLabels: Readonly<Record<LogLevel, string>>
  readonly levelShortLabels: Readonly<Record<LogLevel, string>>
  readonly repeatCountLabel: (count: number) => string
  readonly searchPlaceholder: string
  readonly clearSearch: string
  readonly matchCase: string
  readonly previousMatch: string
  readonly nextMatch: string
  readonly matchCount: (current: number, total: number) => string
  readonly noMatches: string
  readonly toggleWrap: string
  readonly cycleTimestamp: (current: LogTimestampFormat) => string
  readonly toggleFollow: string
  readonly jumpToLatest: string
  readonly newEntriesCount: (count: number) => string
  readonly copyLine: string
  readonly copiedLine: string
  readonly copyAll: string
  readonly copiedAll: string
  readonly downloadLogs: string
  readonly clearLogs: string
  readonly expandDetails: string
  readonly collapseDetails: string
  readonly emptyLogs: string
  readonly emptyFilteredLogs: string
  readonly clearFilters: string
}

export const DEFAULT_LOG_VIEWER_LABELS: LogViewerLabels = {
  viewerLabel: 'Log console',
  toolbarLabel: 'Log console controls',
  levelFilterLabel: 'Filter by log level',
  allLevels: 'All',
  levelLabels: {
    error: 'Error',
    warn: 'Warn',
    info: 'Info',
    success: 'Success',
    debug: 'Debug'
  },
  levelShortLabels: {
    error: 'ERR',
    warn: 'WRN',
    info: 'INF',
    success: 'OK',
    debug: 'DBG'
  },
  repeatCountLabel: (count) => `Repeated ${count} times`,
  searchPlaceholder: 'Filter logs…',
  clearSearch: 'Clear search',
  matchCase: 'Match case',
  previousMatch: 'Previous match',
  nextMatch: 'Next match',
  matchCount: (current, total) => `${current} / ${total}`,
  noMatches: '0 matches',
  toggleWrap: 'Toggle line wrap',
  cycleTimestamp: (current) => `Timestamp format: ${current}`,
  toggleFollow: 'Auto-follow latest output',
  jumpToLatest: 'Jump to latest',
  newEntriesCount: (count) => `+${count} new`,
  copyLine: 'Copy log line',
  copiedLine: 'Copied log line',
  copyAll: 'Copy visible logs',
  copiedAll: 'Copied logs',
  downloadLogs: 'Download logs',
  clearLogs: 'Clear logs',
  expandDetails: 'Expand entry details',
  collapseDetails: 'Collapse entry details',
  emptyLogs: 'No log output yet',
  emptyFilteredLogs: 'No log entries match the current filters',
  clearFilters: 'Reset filters'
}

export interface LogViewerProps<TData = unknown> extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children'
> {
  readonly entries: readonly LogEntry<TData>[]
  readonly levels?: readonly LogLevel[]
  readonly defaultLevels?: readonly LogLevel[]
  readonly onLevelsChange?: (levels: readonly LogLevel[]) => void
  readonly searchQuery?: string
  readonly defaultSearchQuery?: string
  readonly onSearchQueryChange?: (query: string) => void
  readonly caseSensitive?: boolean
  readonly defaultCaseSensitive?: boolean
  readonly onCaseSensitiveChange?: (caseSensitive: boolean) => void
  readonly wrapLines?: boolean
  readonly defaultWrapLines?: boolean
  readonly onWrapLinesChange?: (wrapLines: boolean) => void
  readonly timestampFormat?: LogTimestampFormat
  readonly defaultTimestampFormat?: LogTimestampFormat
  readonly onTimestampFormatChange?: (format: LogTimestampFormat) => void
  readonly follow?: boolean
  readonly defaultFollow?: boolean
  readonly onFollowChange?: (follow: boolean) => void
  readonly expandedIds?: readonly string[]
  readonly defaultExpandedIds?: readonly string[]
  readonly onExpandedIdsChange?: (ids: readonly string[]) => void
  readonly showLineNumbers?: boolean
  readonly toolbar?: boolean
  readonly toolbarStart?: ReactNode
  readonly toolbarEnd?: ReactNode
  readonly onClear?: () => void
  readonly onDownload?: (serialized: string, entries: readonly LogEntry<TData>[]) => void
  readonly onCopyEntry?: (entry: LogEntry<TData>, serialized: string) => void
  readonly onEntryClick?: (entry: LogEntry<TData>) => void
  readonly renderEntryDetails?: (entry: LogEntry<TData>) => ReactNode
  /** Minimum filtered entry count before variable-height virtualization activates. Defaults to 80. */
  readonly virtualizeThreshold?: number
  readonly density?: KumiDensity
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<LogViewerSlot, string>>
  readonly labels?: Partial<LogViewerLabels>
  readonly ref?: Ref<HTMLDivElement>
}
