// Public TypeScript contracts, slots, and labels for @jeryfan/kumi/tree-view (L2 shell domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type TreeSelectionMode = 'none' | 'single' | 'multiple'
export type TreeDensity = 'comfortable' | 'compact'
export type TreeDropPosition = 'before' | 'inside' | 'after'
export type TreeExpandOnClick = 'row' | 'chevron'

export interface TreeNodeData<TData = unknown> {
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly expandedIcon?: ReactNode
  readonly badge?: ReactNode
  readonly disabled?: boolean
  readonly hasChildren?: boolean
  readonly children?: readonly TreeNodeData<TData>[]
  readonly data?: TData
}

export interface TreeContextMenuActionItem {
  readonly type?: 'item'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly shortcut?: string
  readonly danger?: boolean
  readonly disabled?: boolean
  readonly onSelect?: () => void
}

export interface TreeContextMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

export type TreeContextMenuItem = TreeContextMenuActionItem | TreeContextMenuSeparator

export interface TreeStartCreateOptions {
  readonly parentId?: string | null
  readonly defaultLabel?: string
  readonly placeholder?: string
}

export interface TreeContextMenuHelpers {
  readonly startRename: () => void
  readonly startCreate: (options?: TreeStartCreateOptions) => void
}

export interface TreeEmptyRenderContext {
  readonly query: string
  readonly isSearching: boolean
  readonly clearSearch: () => void
}

export type TreeViewSlot =
  | 'root'
  | 'searchBar'
  | 'searchInput'
  | 'searchClear'
  | 'list'
  | 'item'
  | 'indentGuide'
  | 'chevron'
  | 'icon'
  | 'label'
  | 'renameInput'
  | 'createInput'
  | 'dropIndicator'
  | 'badge'
  | 'actions'
  | 'emptyState'
  | 'contextMenuPopup'

export interface TreeViewLabels {
  readonly treeLabel: string
  readonly searchPlaceholder: string
  readonly searchLabel: string
  readonly clearSearch: string
  readonly expandNode: (label: string) => string
  readonly collapseNode: (label: string) => string
  readonly renameNode: (label: string) => string
  readonly createNode: string
  readonly createPlaceholder: string
  readonly loadingChildren: string
  readonly emptyTitle: string
  readonly noMatchesTitle: string
  readonly nodeActions: (label: string) => string
}

export const DEFAULT_TREE_VIEW_LABELS: TreeViewLabels = {
  treeLabel: 'Tree view',
  searchPlaceholder: 'Filter items…',
  searchLabel: 'Filter tree items',
  clearSearch: 'Clear filter',
  expandNode: (label) => `Expand ${label}`,
  collapseNode: (label) => `Collapse ${label}`,
  renameNode: (label) => `Rename ${label}`,
  createNode: 'Create item',
  createPlaceholder: 'New item…',
  loadingChildren: 'Loading…',
  emptyTitle: 'No items',
  noMatchesTitle: 'No matching items',
  nodeActions: (label) => `${label} actions`
}

export interface TreeViewProps<TData = unknown> extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onSelect'
> {
  readonly nodes: readonly TreeNodeData<TData>[]
  readonly expandedIds?: readonly string[]
  readonly defaultExpandedIds?: readonly string[]
  readonly defaultExpandAll?: boolean
  readonly onExpandedIdsChange?: (ids: readonly string[]) => void
  readonly expandOnClick?: TreeExpandOnClick
  readonly selectionMode?: TreeSelectionMode
  readonly selectedIds?: readonly string[]
  readonly defaultSelectedIds?: readonly string[]
  readonly onSelectedIdsChange?: (ids: readonly string[]) => void
  readonly activeId?: string | null
  readonly searchable?: boolean
  readonly searchQuery?: string
  readonly defaultSearchQuery?: string
  readonly onSearchQueryChange?: (query: string) => void
  readonly onActivate?: (node: TreeNodeData<TData>) => void
  readonly onRename?: (node: TreeNodeData<TData>, nextLabel: string) => void
  readonly onCreate?: (parentId: string | null, label: string) => void
  readonly allowDrag?: boolean
  readonly allowDropInsideLeaf?: boolean
  readonly canDrop?: (sourceId: string, targetId: string, position: TreeDropPosition) => boolean
  readonly onMoveNode?: (sourceId: string, targetId: string, position: TreeDropPosition) => void
  readonly onLoadChildren?: (node: TreeNodeData<TData>) => Promise<void> | void
  readonly renderActions?: (node: TreeNodeData<TData>) => ReactNode
  readonly renderEmpty?: (context: TreeEmptyRenderContext) => ReactNode
  readonly getContextMenuItems?: (
    node: TreeNodeData<TData>,
    helpers: TreeContextMenuHelpers
  ) => readonly TreeContextMenuItem[]
  readonly indentGuides?: boolean
  readonly indentSize?: number
  readonly itemHeight?: number
  readonly overscan?: number
  readonly virtualize?: boolean
  readonly density?: TreeDensity
  readonly emptyState?: ReactNode
  readonly labels?: Partial<TreeViewLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<TreeViewSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export type TreePathBarSlot =
  | 'root'
  | 'list'
  | 'item'
  | 'trigger'
  | 'icon'
  | 'label'
  | 'separator'
  | 'popover'
  | 'tree'

export interface TreePathBarLabels {
  readonly navLabel: string
  readonly popoverLabel: (label: string) => string
  readonly searchPlaceholder: string
  readonly searchLabel: string
  readonly clearSearch: string
  readonly emptyTitle: string
  readonly noMatchesTitle: string
}

export const DEFAULT_TREE_PATH_BAR_LABELS: TreePathBarLabels = {
  navLabel: 'Breadcrumb path',
  popoverLabel: (label) => `Items in ${label}`,
  searchPlaceholder: 'Filter items…',
  searchLabel: 'Filter items',
  clearSearch: 'Clear filter',
  emptyTitle: 'No items',
  noMatchesTitle: 'No matching items'
}

export interface TreePathBarProps<TData = unknown> extends Omit<
  HTMLAttributes<HTMLElement>,
  'children' | 'onSelect'
> {
  readonly nodes: readonly TreeNodeData<TData>[]
  readonly activeId?: string | null
  readonly onSelect?: (node: TreeNodeData<TData>) => void
  readonly rootLabel?: string
  readonly rootIcon?: ReactNode
  readonly searchable?: boolean
  readonly density?: TreeDensity
  readonly labels?: Partial<TreePathBarLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<TreePathBarSlot, string>>
  readonly ref?: Ref<HTMLElement>
}
