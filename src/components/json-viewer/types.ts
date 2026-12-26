// Public TypeScript contracts for @jeryfan/kumi/json-viewer (L2 viewers component — zero optional peers).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { KumiDensity } from '../../provider/index.js'

export type JsonValueKind =
  | 'object'
  | 'array'
  | 'string'
  | 'number'
  | 'boolean'
  | 'null'
  | 'undefined'
  | 'circular'

export type JsonViewMode = 'tree' | 'raw'

export interface JsonTreeNode {
  readonly path: string
  readonly parentPath: string | null
  readonly keyName: string | null
  readonly isArrayIndex: boolean
  readonly depth: number
  readonly posInSet: number
  readonly setSize: number
  readonly kind: JsonValueKind
  readonly value: unknown
  readonly childCount: number
  readonly expandable: boolean
  readonly previewText: string
  readonly formattedValue: string
}

export type JsonViewerSlot = 'root' | 'toolbar' | 'searchInput' | 'tree' | 'row' | 'raw' | 'error'

export interface JsonViewerLabels {
  readonly viewerLabel: string
  readonly toolbarLabel: string
  readonly viewModeGroupLabel: string
  readonly treeView: string
  readonly rawView: string
  readonly treeViewAction: string
  readonly rawViewAction: string
  readonly searchPlaceholder: string
  readonly clearSearch: string
  readonly matchCase: string
  readonly previousMatch: string
  readonly nextMatch: string
  readonly matchCount: (current: number, total: number) => string
  readonly noMatches: string
  readonly expandAll: string
  readonly collapseAll: string
  readonly sortKeys: string
  readonly copyJson: string
  readonly copiedJson: string
  readonly copyPath: string
  readonly copiedPath: string
  readonly copyValue: string
  readonly copiedValue: string
  readonly expandNode: (label: string) => string
  readonly collapseNode: (label: string) => string
  readonly invalidJsonTitle: string
  readonly truncatedNotice: (limit: number) => string
  readonly itemCount: (count: number) => string
  readonly keyCount: (count: number) => string
}

export const DEFAULT_JSON_VIEWER_LABELS: JsonViewerLabels = {
  viewerLabel: 'JSON explorer',
  toolbarLabel: 'JSON viewer controls',
  viewModeGroupLabel: 'JSON view mode',
  treeView: 'Tree',
  rawView: 'Raw',
  treeViewAction: 'Tree view',
  rawViewAction: 'Raw JSON',
  searchPlaceholder: 'Search keys or values…',
  clearSearch: 'Clear search',
  matchCase: 'Match case',
  previousMatch: 'Previous match',
  nextMatch: 'Next match',
  matchCount: (current, total) => `${current} / ${total}`,
  noMatches: '0 matches',
  expandAll: 'Expand all',
  collapseAll: 'Collapse all',
  sortKeys: 'Sort keys alphabetically',
  copyJson: 'Copy JSON',
  copiedJson: 'Copied JSON',
  copyPath: 'Copy JSONPath',
  copiedPath: 'Copied JSONPath',
  copyValue: 'Copy value',
  copiedValue: 'Copied value',
  expandNode: (label) => `Expand ${label}`,
  collapseNode: (label) => `Collapse ${label}`,
  invalidJsonTitle: 'Invalid JSON syntax',
  truncatedNotice: (limit) =>
    `Display capped at ${limit.toLocaleString()} nodes for responsiveness.`,
  itemCount: (count) => (count === 1 ? '1 item' : `${count} items`),
  keyCount: (count) => (count === 1 ? '1 key' : `${count} keys`)
}

export interface JsonViewerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Parsed JS/JSON value to inspect (mutually optional with `rawText`). */
  readonly value?: unknown
  /** Optional raw JSON text parsed safely into an interactive tree (surfaces syntax errors cleanly). */
  readonly rawText?: string
  /** Optional root label shown on the top-level object/array node (e.g., filename or "root"). */
  readonly rootName?: string
  /** Initial depth automatically expanded on mount. Defaults to 2. */
  readonly defaultExpandDepth?: number
  readonly viewMode?: JsonViewMode
  readonly defaultViewMode?: JsonViewMode
  readonly onViewModeChange?: (mode: JsonViewMode) => void
  readonly searchQuery?: string
  readonly defaultSearchQuery?: string
  readonly onSearchQueryChange?: (query: string) => void
  readonly caseSensitive?: boolean
  readonly defaultCaseSensitive?: boolean
  readonly onCaseSensitiveChange?: (caseSensitive: boolean) => void
  readonly sortKeys?: boolean
  readonly defaultSortKeys?: boolean
  readonly onSortKeysChange?: (sortKeys: boolean) => void
  readonly expandedPaths?: readonly string[]
  readonly defaultExpandedPaths?: readonly string[]
  readonly onExpandedPathsChange?: (paths: readonly string[]) => void
  /** Optional controlled active match index (0-based) for integrating with external find bars. */
  readonly activeMatchIndex?: number
  /** Initial active match index (0-based) in uncontrolled mode. Defaults to 0. */
  readonly defaultActiveMatchIndex?: number
  readonly onActiveMatchIndexChange?: (index: number) => void
  readonly onMatchCountChange?: (count: number) => void
  /** Maximum visible tree nodes rendered before capping. Defaults to 8000. */
  readonly maxNodes?: number
  readonly toolbar?: boolean
  readonly toolbarStart?: ReactNode
  readonly toolbarEnd?: ReactNode
  readonly onCopyPath?: (path: string) => void
  readonly onCopyValue?: (path: string, serialized: string) => void
  readonly onNodeSelect?: (node: JsonTreeNode) => void
  readonly density?: KumiDensity
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<JsonViewerSlot, string>>
  readonly labels?: Partial<JsonViewerLabels>
  readonly ref?: Ref<HTMLDivElement>
}
