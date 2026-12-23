// Pure deterministic state, grouping, filtering, and drop-index calculations for KanbanBoard (internal & exported helpers).
import { clamp } from '../../utils/index.js'
import type {
  KanbanCardData,
  KanbanCardMoveEvent,
  KanbanColumnData,
  KanbanWipStatus
} from './types.js'

export interface MoveKanbanCardResult<TData = unknown> {
  readonly cards: readonly KanbanCardData<TData>[]
  readonly event: KanbanCardMoveEvent<TData> | null
}

/**
 * Purely moves or reorders a card into `toColumnId` at post-removal 0-based `toIndex`.
 * Preserves relative order of all other columns and cards, returning `event: null` on no-op.
 */
export function moveKanbanCard<TData = unknown>(
  cards: readonly KanbanCardData<TData>[],
  cardId: string,
  toColumnId: string,
  toIndex: number
): MoveKanbanCardResult<TData> {
  const sourceCard = cards.find((item) => item.id === cardId)
  if (!sourceCard) {
    return { cards, event: null }
  }

  const fromColumnId = sourceCard.columnId
  const buckets = new Map<string, KanbanCardData<TData>[]>()
  let fromIndex = -1

  for (const item of cards) {
    let bucket = buckets.get(item.columnId)
    if (!bucket) {
      bucket = []
      buckets.set(item.columnId, bucket)
    }
    if (fromIndex < 0 && item === sourceCard) {
      fromIndex = bucket.length
    }
    bucket.push(item)
  }

  if (fromIndex < 0) {
    return { cards, event: null }
  }

  const sourceBucket = buckets.get(fromColumnId)
  if (!sourceBucket) {
    return { cards, event: null }
  }

  sourceBucket.splice(fromIndex, 1)

  let targetBucket = buckets.get(toColumnId)
  if (!targetBucket) {
    targetBucket = []
    buckets.set(toColumnId, targetBucket)
  }

  const clampedIndex = clamp(Math.trunc(toIndex), 0, targetBucket.length)
  if (fromColumnId === toColumnId && fromIndex === clampedIndex) {
    return { cards, event: null }
  }

  const movedCard: KanbanCardData<TData> =
    fromColumnId === toColumnId ? sourceCard : { ...sourceCard, columnId: toColumnId }

  targetBucket.splice(clampedIndex, 0, movedCard)

  const nextCards: KanbanCardData<TData>[] = []
  for (const bucket of buckets.values()) {
    for (const item of bucket) {
      nextCards.push(item)
    }
  }

  return {
    cards: nextCards,
    event: {
      cardId,
      card: movedCard,
      fromColumnId,
      toColumnId,
      fromIndex,
      toIndex: clampedIndex
    }
  }
}

/**
 * Computes the post-removal insertion index in a column's full unfiltered list
 * when dropping `draggedCardId` before/after `overCardId` (or at the column end when `overCardId` is null).
 */
export function computeDropTargetIndex<TData = unknown>(
  targetColumnCards: readonly KanbanCardData<TData>[],
  draggedCardId: string,
  overCardId: string | null,
  position: 'before' | 'after'
): number {
  if (overCardId === draggedCardId) {
    const existingIndex = targetColumnCards.findIndex((item) => item.id === draggedCardId)
    return existingIndex >= 0 ? existingIndex : targetColumnCards.length
  }
  const withoutDragged = targetColumnCards.filter((item) => item.id !== draggedCardId)
  if (overCardId === null) {
    return withoutDragged.length
  }
  const overIndex = withoutDragged.findIndex((item) => item.id === overCardId)
  if (overIndex < 0) {
    return withoutDragged.length
  }
  return position === 'before' ? overIndex : overIndex + 1
}

export function groupCardsByColumn<TData = unknown>(
  columns: readonly KanbanColumnData[],
  cards: readonly KanbanCardData<TData>[]
): ReadonlyMap<string, readonly KanbanCardData<TData>[]> {
  const map = new Map<string, KanbanCardData<TData>[]>()
  for (const col of columns) {
    map.set(col.id, [])
  }
  for (const card of cards) {
    const bucket = map.get(card.columnId)
    if (bucket) {
      bucket.push(card)
    }
  }
  return map
}

export function filterKanbanCards<TData = unknown>(
  cards: readonly KanbanCardData<TData>[],
  query: string
): readonly KanbanCardData<TData>[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0)

  if (tokens.length === 0) {
    return cards
  }

  return cards.filter((card) => {
    const haystackParts: string[] = [card.title]
    if (card.identifier) haystackParts.push(card.identifier)
    if (card.description) haystackParts.push(card.description)
    if (card.assignee) haystackParts.push(card.assignee)
    if (card.priority) haystackParts.push(card.priority)
    if (card.dueDate) haystackParts.push(card.dueDate)
    if (card.tags) {
      for (const tag of card.tags) {
        haystackParts.push(tag.label)
      }
    }
    const haystack = haystackParts.join(' ').toLowerCase()
    return tokens.every((token) => haystack.includes(token))
  })
}

export function getWipStatus(count: number, wipLimit?: number): KanbanWipStatus {
  if (wipLimit === undefined || wipLimit <= 0) {
    return 'none'
  }
  if (count > wipLimit) {
    return 'exceeded'
  }
  if (count === wipLimit) {
    return 'at-limit'
  }
  return 'normal'
}

export function getAssigneeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0)
  if (parts.length === 0) return '?'
  const first = parts[0]
  if (parts.length === 1) {
    return first ? first.slice(0, 2).toUpperCase() : '?'
  }
  const last = parts[parts.length - 1]
  return `${first?.[0] ?? ''}${last?.[0] ?? ''}`.toUpperCase()
}
