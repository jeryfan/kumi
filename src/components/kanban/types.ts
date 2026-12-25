// Public TypeScript contracts for @jeryfan/kumi/kanban (L2 editors component — never expose L1 adapters).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { KumiDensity } from '../../provider/index.js'

export type KanbanPriority = 'urgent' | 'high' | 'medium' | 'low'

export type KanbanLayout = 'columns' | 'accordion'

export type KanbanWipStatus = 'none' | 'normal' | 'at-limit' | 'exceeded'

export interface KanbanTag {
  readonly id: string
  readonly label: string
  /** Optional CSS color token or hex value used to softly tint the tag pill. */
  readonly color?: string
}

export interface KanbanColumnData {
  readonly id: string
  readonly title: string
  /** Optional status indicator color (CSS color value or var). */
  readonly color?: string
  /** Optional icon rendered alongside the status dot/title. */
  readonly icon?: ReactNode
  /** Optional work-in-progress limit for visual threshold warnings. */
  readonly wipLimit?: number
  /** Prevents adding cards to or dragging cards into/out of this column when true. */
  readonly readOnly?: boolean
  /** Optional subtitle or description shown in tooltips/aria. */
  readonly description?: string
}

export interface KanbanSubtasks {
  readonly completed: number
  readonly total: number
}

export interface KanbanCardData<TData = unknown> {
  readonly id: string
  readonly columnId: string
  readonly title: string
  /** Optional short issue key or reference code (e.g., "KUMI-142"). */
  readonly identifier?: string
  readonly description?: string
  readonly priority?: KanbanPriority
  readonly tags?: readonly KanbanTag[]
  readonly assignee?: string
  readonly dueDate?: string
  readonly overdue?: boolean
  readonly subtasks?: KanbanSubtasks
  readonly commentCount?: number
  readonly disabled?: boolean
  readonly data?: TData
}

export interface KanbanCardMoveEvent<TData = unknown> {
  readonly cardId: string
  readonly card: KanbanCardData<TData>
  readonly fromColumnId: string
  readonly toColumnId: string
  readonly fromIndex: number
  readonly toIndex: number
}

export interface KanbanCardCreateEvent {
  readonly columnId: string
  readonly title: string
  /** Generated card ID used when KanbanBoard runs in uncontrolled mode. */
  readonly generatedId: string
}

export interface KanbanMenuActionItem {
  readonly type?: 'item'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly shortcut?: string
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly active?: boolean
  readonly onSelect: () => void
}

export interface KanbanMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

export interface KanbanMenuSubmenuItem {
  readonly type: 'submenu'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly items: readonly KanbanMenuItem[]
}

export type KanbanMenuItem = KanbanMenuActionItem | KanbanMenuSeparator | KanbanMenuSubmenuItem

export interface KanbanCardRenderContext {
  readonly column: KanbanColumnData
  readonly isSelected: boolean
  readonly isDragging: boolean
  readonly index: number
  readonly totalInColumn: number
}

export type KanbanSlot =
  | 'root'
  | 'toolbar'
  | 'searchInput'
  | 'board'
  | 'column'
  | 'columnHeader'
  | 'columnBody'
  | 'columnFooter'
  | 'accordionPanel'
  | 'card'
  | 'composer'
  | 'emptyColumn'

export interface KanbanLabels {
  readonly boardLabel: string
  readonly searchPlaceholder: string
  readonly clearSearch: string
  readonly addCard: string
  readonly addCardToColumn: (columnTitle: string) => string
  readonly addCardPlaceholder: string
  readonly confirmAdd: string
  readonly cancelAdd: string
  readonly collapseColumn: (columnTitle: string) => string
  readonly expandColumn: (columnTitle: string) => string
  readonly columnCardCount: (count: number, wipLimit?: number) => string
  readonly emptyColumn: string
  readonly emptySearchColumn: string
  readonly cardActions: (cardTitle: string) => string
  readonly draggableCardRoleDescription: string
  readonly cardKeyboardHint: string
  readonly moveToColumn: string
  readonly moveUp: string
  readonly moveDown: string
  readonly deleteCard: string
  readonly subtasksProgress: (completed: number, total: number) => string
  readonly commentsCount: (count: number) => string
  readonly priorityLabels: Readonly<Record<KanbanPriority, string>>
  readonly movedAnnouncement: (
    cardTitle: string,
    columnTitle: string,
    position: number,
    total: number
  ) => string
  readonly createdAnnouncement: (cardTitle: string, columnTitle: string) => string
  readonly deletedAnnouncement: (cardTitle: string) => string
  readonly collapsedAnnouncement: (columnTitle: string, collapsed: boolean) => string
}

export const DEFAULT_KANBAN_LABELS: KanbanLabels = {
  boardLabel: 'Kanban board',
  searchPlaceholder: 'Filter cards…',
  clearSearch: 'Clear filter',
  addCard: 'Add card',
  addCardToColumn: (columnTitle) => `Add card to ${columnTitle}`,
  addCardPlaceholder: 'Card title…',
  confirmAdd: 'Add',
  cancelAdd: 'Cancel',
  collapseColumn: (columnTitle) => `Collapse ${columnTitle}`,
  expandColumn: (columnTitle) => `Expand ${columnTitle}`,
  columnCardCount: (count, wipLimit) =>
    wipLimit && wipLimit > 0 ? `${count} of ${wipLimit} cards` : `${count} cards`,
  emptyColumn: 'No cards',
  emptySearchColumn: 'No matching cards',
  cardActions: (cardTitle) => `Actions for ${cardTitle}`,
  draggableCardRoleDescription: 'draggable card',
  cardKeyboardHint: 'Use arrow keys to navigate cards, or Alt plus arrow keys to move.',
  moveToColumn: 'Move to',
  moveUp: 'Move up',
  moveDown: 'Move down',
  deleteCard: 'Delete card',
  subtasksProgress: (completed, total) => `${completed} of ${total} subtasks completed`,
  commentsCount: (count) => `${count} ${count === 1 ? 'comment' : 'comments'}`,
  priorityLabels: {
    urgent: 'Urgent',
    high: 'High',
    medium: 'Medium',
    low: 'Low'
  },
  movedAnnouncement: (cardTitle, columnTitle, position, total) =>
    `Moved ${cardTitle} to ${columnTitle}, position ${position} of ${total}.`,
  createdAnnouncement: (cardTitle, columnTitle) => `Added ${cardTitle} to ${columnTitle}.`,
  deletedAnnouncement: (cardTitle) => `Deleted ${cardTitle}.`,
  collapsedAnnouncement: (columnTitle, collapsed) =>
    collapsed ? `Collapsed ${columnTitle} column.` : `Expanded ${columnTitle} column.`
}

export interface KanbanBoardProps<TData = unknown> extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children'
> {
  readonly columns: readonly KanbanColumnData[]
  readonly cards?: readonly KanbanCardData<TData>[]
  readonly defaultCards?: readonly KanbanCardData<TData>[]
  readonly onCardsChange?: (cards: readonly KanbanCardData<TData>[]) => void
  readonly onMoveCard?: (event: KanbanCardMoveEvent<TData>) => void
  readonly onCreateCard?: (event: KanbanCardCreateEvent) => void
  readonly onDeleteCard?: (card: KanbanCardData<TData>) => void
  readonly collapsedColumnIds?: readonly string[]
  readonly defaultCollapsedColumnIds?: readonly string[]
  readonly onCollapsedColumnIdsChange?: (ids: readonly string[]) => void
  /** Visual layout: horizontal multi-column board (`'columns'`, default) or narrow-sidebar collapsible status list (`'accordion'`). */
  readonly layout?: KanbanLayout
  /** Controlled expanded column IDs in `layout="accordion"` mode. */
  readonly expandedColumnIds?: readonly string[]
  /** Uncontrolled initial expanded column IDs in `layout="accordion"` mode. Defaults to `[]` (all collapsed). */
  readonly defaultExpandedColumnIds?: readonly string[]
  /** Fired when a status group expands or collapses in `layout="accordion"` mode. */
  readonly onExpandedColumnIdsChange?: (ids: readonly string[]) => void
  readonly searchQuery?: string
  readonly defaultSearchQuery?: string
  readonly onSearchQueryChange?: (query: string) => void
  /** Optional host filter predicate evaluated alongside searchQuery while preserving full WIP counts and drop indices. */
  readonly filterCard?: (card: KanbanCardData<TData>) => boolean
  readonly selectedCardId?: string | null
  readonly defaultSelectedCardId?: string | null
  readonly onSelectedCardIdChange?: (cardId: string | null) => void
  readonly onCardClick?: (card: KanbanCardData<TData>) => void
  readonly renderCard?: (card: KanbanCardData<TData>, context: KanbanCardRenderContext) => ReactNode
  readonly renderCardFooter?: (card: KanbanCardData<TData>) => ReactNode
  readonly renderColumnHeaderActions?: (column: KanbanColumnData) => ReactNode
  readonly getCardMenuItems?: (card: KanbanCardData<TData>) => readonly KanbanMenuItem[]
  /** Show top toolbar containing search and custom start/end slots. Defaults to true in `'columns'` layout and false in `'accordion'` layout (unless toolbarStart/toolbarEnd is set). */
  readonly toolbar?: boolean
  /** Show inline search filter in the toolbar. Defaults to true. */
  readonly searchable?: boolean
  readonly toolbarStart?: ReactNode
  readonly toolbarEnd?: ReactNode
  /** Allow creating new cards from column headers and footers. Defaults to true in `'columns'` layout, and when `onCreateCard` or `onCardsChange` is provided in `'accordion'` layout. */
  readonly allowCreate?: boolean
  /** Allow dragging cards with mouse/pointer and Alt+Arrow keys. Defaults to true. */
  readonly allowDrag?: boolean
  /** Allow collapsing columns into vertical rails. Defaults to true. */
  readonly allowCollapse?: boolean
  readonly density?: KumiDensity
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<KanbanSlot, string>>
  readonly labels?: Partial<KanbanLabels>
  readonly ref?: Ref<HTMLDivElement>
}
