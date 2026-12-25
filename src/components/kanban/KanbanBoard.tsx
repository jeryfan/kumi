// Interactive KanbanBoard component with multi-column DnD, narrow-sidebar accordion layout, WIP limits, keyboard navigation, and inline creation (L2 editors).
'use client'

import {
  AlertCircle,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  MessageSquare,
  Plus,
  Search,
  SignalHigh,
  SignalMedium,
  Trash2,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import {
  DirectionAdapter,
  DropdownMenuAdapter,
  useAdapterDirection,
  useIsomorphicLayoutEffect,
  VISUALLY_HIDDEN_STYLE,
  type AdapterMenuItem
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx, mergeRefs, sanitizeDomId } from '../../utils/index.js'
import {
  computeDropTargetIndex,
  filterKanbanCards,
  getAssigneeInitials,
  getWipStatus,
  groupCardsByColumn,
  moveKanbanCard
} from './kanbanUtils.js'
import {
  DEFAULT_KANBAN_LABELS,
  type KanbanBoardProps,
  type KanbanCardData,
  type KanbanColumnData,
  type KanbanLabels,
  type KanbanMenuItem,
  type KanbanPriority
} from './types.js'

interface DropTargetState {
  readonly columnId: string
  readonly cardId: string | null
  readonly position: 'before' | 'after'
}

type PendingFocusTarget =
  | {
      readonly kind: 'card'
      readonly cardId: string
      readonly targetColumnId?: string
      readonly fallbackColumnId?: string
    }
  | { readonly kind: 'collapse'; readonly columnId: string; readonly expectedCollapsed: boolean }
  | { readonly kind: 'add'; readonly columnId: string }
  | { readonly kind: 'search' }

const DRAG_MIME_PREFIX = 'application/x-kumi-kanban-card'
const INTERACTIVE_CHILD_SELECTOR =
  'button, a[href], input, textarea, select, [role="button"], [contenteditable="true"]'

export function KanbanBoard<TData = unknown>(props: KanbanBoardProps<TData>): ReactNode {
  const {
    columns,
    cards: controlledCards,
    defaultCards = [],
    onCardsChange,
    onMoveCard,
    onCreateCard,
    onDeleteCard,
    collapsedColumnIds: controlledCollapsed,
    defaultCollapsedColumnIds = [],
    onCollapsedColumnIdsChange,
    layout = 'columns',
    expandedColumnIds: controlledExpanded,
    defaultExpandedColumnIds = [],
    onExpandedColumnIdsChange,
    searchQuery: controlledSearch,
    defaultSearchQuery = '',
    onSearchQueryChange,
    filterCard,
    selectedCardId: controlledSelectedId,
    defaultSelectedCardId = null,
    onSelectedCardIdChange,
    onCardClick,
    renderCard,
    renderCardFooter,
    renderColumnHeaderActions,
    getCardMenuItems,
    toolbar: toolbarProp,
    searchable = true,
    toolbarStart,
    toolbarEnd,
    allowCreate: allowCreateProp,
    allowDrag = true,
    allowCollapse = true,
    density: densityProp,
    unstyled = false,
    classNames,
    labels: labelOverrides,
    className,
    ref,
    ...rest
  } = props

  const isAccordion = layout === 'accordion'
  const toolbar =
    toolbarProp ?? (!isAccordion || toolbarStart !== undefined || toolbarEnd !== undefined)
  const allowCreate =
    allowCreateProp ??
    (isAccordion ? onCreateCard !== undefined || onCardsChange !== undefined : true)

  const kumi = useKumi()
  const density = densityProp ?? kumi.density
  const explicitDir: 'ltr' | 'rtl' | undefined =
    rest.dir === 'rtl' || rest.dir === 'ltr' ? rest.dir : undefined
  const adapterDir = useAdapterDirection()
  const contextDir: 'ltr' | 'rtl' = adapterDir === 'rtl' || kumi.dir === 'rtl' ? 'rtl' : 'ltr'
  const [inheritedDir, setInheritedDir] = useState<'ltr' | 'rtl' | null>(null)
  const effectiveDir: 'ltr' | 'rtl' =
    explicitDir ?? (contextDir === 'rtl' ? 'rtl' : (inheritedDir ?? 'ltr'))
  const isRtl = effectiveDir === 'rtl'
  const baseId = useId()
  const sanitizedBaseId = sanitizeDomId('kumi-kb', baseId)
  const dragMimeType = `${DRAG_MIME_PREFIX}-${sanitizedBaseId}`
  const kbHintId = `${sanitizedBaseId}-kb-hint`

  const labels = useMemo<KanbanLabels>(
    () => ({
      ...DEFAULT_KANBAN_LABELS,
      ...labelOverrides,
      priorityLabels: {
        ...DEFAULT_KANBAN_LABELS.priorityLabels,
        ...labelOverrides?.priorityLabels
      }
    }),
    [labelOverrides]
  )

  const [uncontrolledCards, setUncontrolledCards] =
    useState<readonly KanbanCardData<TData>[]>(defaultCards)
  const isCardsControlled = controlledCards !== undefined
  const cards = isCardsControlled ? controlledCards : uncontrolledCards

  const [uncontrolledCollapsed, setUncontrolledCollapsed] =
    useState<readonly string[]>(defaultCollapsedColumnIds)
  const collapsedIds = controlledCollapsed ?? uncontrolledCollapsed
  const collapsedSet = useMemo(() => new Set(collapsedIds), [collapsedIds])

  const [uncontrolledExpanded, setUncontrolledExpanded] =
    useState<readonly string[]>(defaultExpandedColumnIds)
  const isExpandedControlled = controlledExpanded !== undefined
  const expandedIds = isExpandedControlled ? controlledExpanded : uncontrolledExpanded
  const expandedSet = useMemo(() => new Set(expandedIds), [expandedIds])

  const [uncontrolledSearch, setUncontrolledSearch] = useState(defaultSearchQuery)
  const searchQuery = controlledSearch ?? uncontrolledSearch

  const [uncontrolledSelectedId, setUncontrolledSelectedId] = useState<string | null>(
    defaultSelectedCardId
  )
  const selectedCardId =
    controlledSelectedId !== undefined ? controlledSelectedId : uncontrolledSelectedId

  const [activeCardId, setActiveCardId] = useState<string | null>(defaultSelectedCardId)
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null)
  const [composerColumnId, setComposerColumnId] = useState<string | null>(null)
  const [composerTitle, setComposerTitle] = useState('')
  const [announcement, setAnnouncement] = useState('')

  const boardRef = useRef<HTMLDivElement | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const mergedRootRef = useMemo(() => mergeRefs(rootRef, ref), [ref])
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const composerFormRef = useRef<HTMLFormElement | null>(null)
  const composerInputRef = useRef<HTMLInputElement | null>(null)
  const lastFocusedComposerRef = useRef<string | null>(null)
  const {
    elementsRef: cardElMapRef,
    getRefCallback: getCardRef,
    pruneKeys: pruneCardRefs
  } = useKeyedElementMap<HTMLElement>()
  const {
    elementsRef: addButtonMapRef,
    getRefCallback: getAddButtonRef,
    pruneKeys: pruneAddButtonRefs
  } = useKeyedElementMap<HTMLButtonElement>()
  const {
    elementsRef: collapseBtnMapRef,
    getRefCallback: getCollapseBtnRef,
    pruneKeys: pruneCollapseBtnRefs
  } = useKeyedElementMap<HTMLButtonElement>()
  const pendingFocusRef = useRef<PendingFocusTarget | null>(null)
  const skipMenuReturnFocusRef = useRef(false)
  const cardIdCounterRef = useRef(1)
  const draggingCardIdRef = useRef<string | null>(null)
  const dragFromInteractiveRef = useRef(false)
  const searchComposingRef = useRef(false)
  const composerComposingRef = useRef(false)
  const lastAnnouncementRef = useRef('')

  const announce = useCallback((message: string) => {
    const next = message === lastAnnouncementRef.current ? `${message}\u200B` : message
    lastAnnouncementRef.current = next
    setAnnouncement(next)
  }, [])

  const columnById = useMemo(() => {
    const map = new Map<string, KanbanColumnData>()
    for (const col of columns) {
      map.set(col.id, col)
    }
    return map
  }, [columns])

  const cardIdSet = useMemo(() => new Set(cards.map((card) => card.id)), [cards])
  const totalByColumn = useMemo(() => groupCardsByColumn(columns, cards), [columns, cards])
  const filteredCards = useMemo(() => {
    const searched = filterKanbanCards(cards, searchQuery)
    return filterCard ? searched.filter(filterCard) : searched
  }, [cards, filterCard, searchQuery])
  const visibleByColumn = useMemo(
    () => groupCardsByColumn(columns, filteredCards),
    [columns, filteredCards]
  )
  const isFiltering = searchQuery.trim().length > 0 || filterCard !== undefined

  const visibleBoardCards = useMemo(() => {
    const list: KanbanCardData<TData>[] = []
    for (const col of columns) {
      if (isAccordion ? !expandedSet.has(col.id) : allowCollapse && collapsedSet.has(col.id)) {
        continue
      }
      const colCards = visibleByColumn.get(col.id)
      if (colCards) {
        for (const card of colCards) {
          list.push(card)
        }
      }
    }
    return list
  }, [allowCollapse, collapsedSet, columns, expandedSet, isAccordion, visibleByColumn])

  const tabbableCardId = useMemo(() => {
    if (activeCardId !== null) {
      const active = visibleBoardCards.find((card) => card.id === activeCardId)
      if (active && !active.disabled) return active.id
    }
    if (selectedCardId !== null) {
      const selected = visibleBoardCards.find((card) => card.id === selectedCardId)
      if (selected && !selected.disabled) return selected.id
    }
    const firstEnabled = visibleBoardCards.find((card) => !card.disabled)
    return firstEnabled?.id ?? null
  }, [activeCardId, selectedCardId, visibleBoardCards])

  const focusCardById = useCallback(
    (cardId: string) => {
      setActiveCardId(cardId)
      const cardEl = cardElMapRef.current.get(cardId)
      if (cardEl) {
        cardEl.focus()
        cardEl.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      }
    },
    [cardElMapRef]
  )

  useEffect(() => {
    pruneCardRefs(cardIdSet)
  }, [cardIdSet, pruneCardRefs])

  useEffect(() => {
    pruneAddButtonRefs(columnById)
    pruneCollapseBtnRefs(columnById)
  }, [columnById, pruneAddButtonRefs, pruneCollapseBtnRefs])

  useIsomorphicLayoutEffect(() => {
    if (explicitDir !== undefined) {
      setInheritedDir(null)
      return
    }
    const detected = detectElementDir(rootRef.current)
    setInheritedDir((prev) => (prev === detected ? prev : detected))
  }, [explicitDir, contextDir])

  const canCreateInColumn = useCallback(
    (column: KanbanColumnData | undefined): boolean =>
      Boolean(
        allowCreate &&
        column &&
        !column.readOnly &&
        (!isCardsControlled || onCardsChange !== undefined || onCreateCard !== undefined)
      ),
    [allowCreate, isCardsControlled, onCardsChange, onCreateCard]
  )

  const canDeleteCardInColumn = useCallback(
    (card: KanbanCardData<TData>, column: KanbanColumnData | undefined): boolean =>
      Boolean(
        column &&
        !column.readOnly &&
        !card.disabled &&
        (!isCardsControlled || onDeleteCard !== undefined || onCardsChange !== undefined)
      ),
    [isCardsControlled, onCardsChange, onDeleteCard]
  )

  useIsomorphicLayoutEffect(() => {
    const pending = pendingFocusRef.current
    if (!pending) return

    if (pending.kind === 'search') {
      pendingFocusRef.current = null
      if (searchQuery.length === 0) {
        searchInputRef.current?.focus()
      }
      return
    }

    if (pending.kind === 'collapse') {
      pendingFocusRef.current = null
      if (collapsedSet.has(pending.columnId) === pending.expectedCollapsed) {
        collapseBtnMapRef.current.get(pending.columnId)?.focus()
      }
      return
    }

    if (pending.kind === 'add') {
      pendingFocusRef.current = null
      const target =
        addButtonMapRef.current.get(pending.columnId) ??
        collapseBtnMapRef.current.get(pending.columnId)
      target?.focus()
      return
    }

    if (pending.targetColumnId !== undefined) {
      const cardData = cards.find((item) => item.id === pending.cardId)
      const isTargetCollapsed = isAccordion
        ? !expandedSet.has(pending.targetColumnId)
        : allowCollapse && collapsedSet.has(pending.targetColumnId)
      if (!cardData || cardData.columnId !== pending.targetColumnId) {
        pendingFocusRef.current = null
        return
      }
      if (isTargetCollapsed) {
        pendingFocusRef.current = null
        const fallbackColumnId = pending.fallbackColumnId ?? pending.targetColumnId
        const fallback =
          collapseBtnMapRef.current.get(fallbackColumnId) ??
          addButtonMapRef.current.get(fallbackColumnId)
        fallback?.focus()
        return
      }
    }

    pendingFocusRef.current = null
    const cardEl = cardElMapRef.current.get(pending.cardId)
    if (cardEl) {
      setActiveCardId((prev) => (prev === pending.cardId ? prev : pending.cardId))
      cardEl.focus()
      cardEl.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      return
    }
    if (pending.fallbackColumnId) {
      const fallback =
        addButtonMapRef.current.get(pending.fallbackColumnId) ??
        collapseBtnMapRef.current.get(pending.fallbackColumnId)
      fallback?.focus()
    }
  }, [
    addButtonMapRef,
    allowCollapse,
    cardElMapRef,
    cards,
    collapseBtnMapRef,
    collapsedSet,
    composerColumnId,
    expandedSet,
    filteredCards,
    isAccordion,
    searchQuery
  ])

  useIsomorphicLayoutEffect(() => {
    if (!composerColumnId) {
      lastFocusedComposerRef.current = null
      return
    }
    if (composerInputRef.current && lastFocusedComposerRef.current !== composerColumnId) {
      lastFocusedComposerRef.current = composerColumnId
      composerInputRef.current.focus()
      composerFormRef.current?.scrollIntoView?.({
        block: 'nearest',
        inline: 'nearest'
      })
    }
  }, [composerColumnId, expandedSet, isAccordion])

  const clearDragState = useCallback(() => {
    draggingCardIdRef.current = null
    dragFromInteractiveRef.current = false
    setDraggingCardId(null)
    setDropTarget(null)
  }, [])

  useEffect(() => {
    if (draggingCardId === null) return
    const handleGlobalEnd = () => {
      clearDragState()
    }
    window.addEventListener('dragend', handleGlobalEnd)
    window.addEventListener('drop', handleGlobalEnd)
    return () => {
      window.removeEventListener('dragend', handleGlobalEnd)
      window.removeEventListener('drop', handleGlobalEnd)
    }
  }, [clearDragState, draggingCardId])

  const setSearch = useCallback(
    (next: string) => {
      if (controlledSearch === undefined) {
        setUncontrolledSearch(next)
      }
      onSearchQueryChange?.(next)
    },
    [controlledSearch, onSearchQueryChange]
  )

  const setSelected = useCallback(
    (next: string | null) => {
      if (controlledSelectedId === undefined) {
        setUncontrolledSelectedId(next)
      }
      onSelectedCardIdChange?.(next)
    },
    [controlledSelectedId, onSelectedCardIdChange]
  )

  const toggleColumnCollapsed = useCallback(
    (column: KanbanColumnData, preserveFocus = false) => {
      if (!allowCollapse) return
      if (controlledCollapsed !== undefined && onCollapsedColumnIdsChange === undefined) return
      const isCurrentlyCollapsed = collapsedSet.has(column.id)
      const nextCollapsed = !isCurrentlyCollapsed
      const next = isCurrentlyCollapsed
        ? collapsedIds.filter((id) => id !== column.id)
        : [...collapsedIds, column.id]
      if (controlledCollapsed === undefined) {
        setUncontrolledCollapsed(next)
      }
      onCollapsedColumnIdsChange?.(next)
      if (!isCurrentlyCollapsed && composerColumnId === column.id) {
        composerComposingRef.current = false
        setComposerColumnId(null)
        setComposerTitle('')
      }
      if (preserveFocus) {
        pendingFocusRef.current = {
          kind: 'collapse',
          columnId: column.id,
          expectedCollapsed: nextCollapsed
        }
      }
      announce(labels.collapsedAnnouncement(column.title, nextCollapsed))
    },
    [
      allowCollapse,
      announce,
      collapsedIds,
      collapsedSet,
      composerColumnId,
      controlledCollapsed,
      labels,
      onCollapsedColumnIdsChange
    ]
  )

  const toggleAccordionColumn = useCallback(
    (column: KanbanColumnData) => {
      if (isExpandedControlled && onExpandedColumnIdsChange === undefined) return
      const isCurrentlyExpanded = expandedSet.has(column.id)
      const nextExpanded = !isCurrentlyExpanded
      const next = isCurrentlyExpanded
        ? expandedIds.filter((id) => id !== column.id)
        : [...expandedIds, column.id]
      if (!isExpandedControlled) {
        setUncontrolledExpanded(next)
      }
      onExpandedColumnIdsChange?.(next)
      if (isCurrentlyExpanded && composerColumnId === column.id) {
        composerComposingRef.current = false
        setComposerColumnId(null)
        setComposerTitle('')
      }
      announce(labels.collapsedAnnouncement(column.title, !nextExpanded))
    },
    [
      announce,
      composerColumnId,
      expandedIds,
      expandedSet,
      isExpandedControlled,
      labels,
      onExpandedColumnIdsChange
    ]
  )

  const ensureAccordionColumnExpanded = useCallback(
    (column: KanbanColumnData): boolean => {
      if (expandedSet.has(column.id)) return true
      if (isExpandedControlled && onExpandedColumnIdsChange === undefined) return false
      const next = [...expandedIds, column.id]
      if (!isExpandedControlled) {
        setUncontrolledExpanded(next)
      }
      onExpandedColumnIdsChange?.(next)
      return true
    },
    [expandedIds, expandedSet, isExpandedControlled, onExpandedColumnIdsChange]
  )

  const handleAccordionHeaderKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, column: KanbanColumnData, colIndex: number) => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (!event.repeat) {
          toggleAccordionColumn(column)
        }
        return
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if (columns.length === 0) return

      let nextIndex: number | null = null
      if (event.key === 'ArrowDown') {
        nextIndex = (colIndex + 1) % columns.length
      } else if (event.key === 'ArrowUp') {
        nextIndex = (colIndex - 1 + columns.length) % columns.length
      } else if (event.key === 'Home') {
        nextIndex = 0
      } else if (event.key === 'End') {
        nextIndex = columns.length - 1
      }

      if (nextIndex !== null) {
        const targetColumn = columns[nextIndex]
        if (targetColumn) {
          event.preventDefault()
          collapseBtnMapRef.current.get(targetColumn.id)?.focus()
        }
      }
    },
    [collapseBtnMapRef, columns, toggleAccordionColumn]
  )

  const commitMove = useCallback(
    (cardId: string, toColumnId: string, toIndex: number, restoreFocus = false) => {
      const targetColumn = columnById.get(toColumnId)
      if (!targetColumn || targetColumn.readOnly) return
      const sourceCard = cards.find((item) => item.id === cardId)
      if (!sourceCard || sourceCard.disabled) return
      const sourceColumn = columnById.get(sourceCard.columnId)
      if (sourceColumn?.readOnly) return

      const result = moveKanbanCard(cards, cardId, toColumnId, toIndex)
      if (!result.event) return

      if (restoreFocus) {
        setActiveCardId(cardId)
        pendingFocusRef.current = {
          kind: 'card',
          cardId,
          targetColumnId: toColumnId,
          fallbackColumnId: toColumnId
        }
      }

      if (!isCardsControlled) {
        setUncontrolledCards(result.cards)
      }
      onCardsChange?.(result.cards)
      onMoveCard?.(result.event)

      const targetTotal = result.cards.filter((item) => item.columnId === toColumnId).length
      announce(
        labels.movedAnnouncement(
          result.event.card.title,
          targetColumn.title,
          result.event.toIndex + 1,
          targetTotal
        )
      )
    },
    [announce, cards, columnById, isCardsControlled, labels, onCardsChange, onMoveCard]
  )

  const handleDeleteCard = useCallback(
    (card: KanbanCardData<TData>, fromMenu = false) => {
      const col = columnById.get(card.columnId)
      if (!canDeleteCardInColumn(card, col)) return

      const visibleColCards = visibleByColumn.get(card.columnId) ?? []
      const idx = visibleColCards.findIndex((item) => item.id === card.id)
      const neighbor = visibleColCards[idx + 1] ?? visibleColCards[idx - 1]
      if (fromMenu) {
        skipMenuReturnFocusRef.current = true
      }
      setActiveCardId(neighbor ? neighbor.id : null)
      pendingFocusRef.current = neighbor
        ? { kind: 'card', cardId: neighbor.id, fallbackColumnId: card.columnId }
        : { kind: 'add', columnId: card.columnId }

      const next = cards.filter((item) => item.id !== card.id)
      if (!isCardsControlled) {
        setUncontrolledCards(next)
      }
      onCardsChange?.(next)
      if (selectedCardId === card.id) {
        setSelected(null)
      }
      onDeleteCard?.(card)
      announce(labels.deletedAnnouncement(card.title))
    },
    [
      announce,
      canDeleteCardInColumn,
      cards,
      columnById,
      isCardsControlled,
      labels,
      onCardsChange,
      onDeleteCard,
      selectedCardId,
      setSelected,
      visibleByColumn
    ]
  )

  const openComposer = useCallback(
    (columnId: string) => {
      const col = columnById.get(columnId)
      if (!col || !canCreateInColumn(col)) return
      if (isAccordion) {
        if (!ensureAccordionColumnExpanded(col)) return
      } else if (allowCollapse && collapsedSet.has(columnId)) {
        toggleColumnCollapsed(col, false)
      }
      composerComposingRef.current = false
      setComposerColumnId(columnId)
      setComposerTitle('')
    },
    [
      allowCollapse,
      canCreateInColumn,
      collapsedSet,
      columnById,
      ensureAccordionColumnExpanded,
      isAccordion,
      toggleColumnCollapsed
    ]
  )

  const closeComposer = useCallback((returnFocusColumnId?: string) => {
    composerComposingRef.current = false
    setComposerColumnId(null)
    setComposerTitle('')
    if (returnFocusColumnId) {
      pendingFocusRef.current = { kind: 'add', columnId: returnFocusColumnId }
    }
  }, [])

  const submitComposer = useCallback(
    (columnId: string) => {
      const trimmed = composerTitle.trim()
      if (!trimmed) return
      const col = columnById.get(columnId)
      if (!col || !canCreateInColumn(col)) return

      const generatedId = `card-${sanitizedBaseId}-${cardIdCounterRef.current}`
      cardIdCounterRef.current += 1

      const created: KanbanCardData<TData> = {
        id: generatedId,
        columnId,
        title: trimmed
      }
      const next = [...cards, created]

      setActiveCardId(generatedId)
      pendingFocusRef.current = {
        kind: 'card',
        cardId: generatedId,
        fallbackColumnId: columnId
      }

      if (!isCardsControlled) {
        setUncontrolledCards(next)
      }
      onCardsChange?.(next)
      onCreateCard?.({ columnId, title: trimmed, generatedId })
      announce(labels.createdAnnouncement(trimmed, col.title))
      composerComposingRef.current = false
      setComposerTitle('')
      setComposerColumnId(null)
    },
    [
      announce,
      canCreateInColumn,
      cards,
      columnById,
      composerTitle,
      isCardsControlled,
      labels,
      onCardsChange,
      onCreateCard,
      sanitizedBaseId
    ]
  )

  const handleCardDragStart = useCallback(
    (event: DragEvent<HTMLElement>, card: KanbanCardData<TData>, column: KanbanColumnData) => {
      if (!allowDrag || card.disabled || column.readOnly || dragFromInteractiveRef.current) {
        dragFromInteractiveRef.current = false
        event.preventDefault()
        return
      }
      draggingCardIdRef.current = card.id
      setDraggingCardId(card.id)
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData(dragMimeType, card.id)
      event.dataTransfer.setData('text/plain', card.id)
    },
    [allowDrag, dragMimeType]
  )

  const getActiveDraggedId = useCallback(
    (event: DragEvent<HTMLElement>): string | null => {
      const localId = draggingCardIdRef.current
      if (localId && cardIdSet.has(localId)) return localId
      const fromMime = event.dataTransfer.getData(dragMimeType)
      if (fromMime && cardIdSet.has(fromMime)) return fromMime
      return null
    },
    [cardIdSet, dragMimeType]
  )

  const handleCardDragOver = useCallback(
    (event: DragEvent<HTMLElement>, column: KanbanColumnData, overCard: KanbanCardData<TData>) => {
      if (!allowDrag) return
      const activeId = getActiveDraggedId(event)
      if (!activeId) return
      if (column.readOnly || activeId === overCard.id) {
        event.stopPropagation()
        setDropTarget(null)
        return
      }
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'move'

      const rect = event.currentTarget.getBoundingClientRect()
      const midpoint = rect.top + rect.height / 2
      const position: 'before' | 'after' = event.clientY < midpoint ? 'before' : 'after'
      setDropTarget((prev) =>
        prev &&
        prev.columnId === column.id &&
        prev.cardId === overCard.id &&
        prev.position === position
          ? prev
          : { columnId: column.id, cardId: overCard.id, position }
      )
    },
    [allowDrag, getActiveDraggedId]
  )

  const handleColumnDragOver = useCallback(
    (event: DragEvent<HTMLElement>, column: KanbanColumnData) => {
      if (!allowDrag) return
      const activeId = getActiveDraggedId(event)
      if (!activeId) return
      if (column.readOnly) {
        setDropTarget(null)
        return
      }
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      setDropTarget((prev) =>
        prev && prev.columnId === column.id && prev.cardId === null
          ? prev
          : { columnId: column.id, cardId: null, position: 'after' }
      )
    },
    [allowDrag, getActiveDraggedId]
  )

  const handleDropOnCard = useCallback(
    (event: DragEvent<HTMLElement>, column: KanbanColumnData, overCard: KanbanCardData<TData>) => {
      if (!allowDrag) return
      const activeId = getActiveDraggedId(event)
      if (!activeId) return
      event.preventDefault()
      event.stopPropagation()
      if (column.readOnly || activeId === overCard.id) {
        clearDragState()
        return
      }
      const rect = event.currentTarget.getBoundingClientRect()
      const position: 'before' | 'after' =
        dropTarget && dropTarget.columnId === column.id && dropTarget.cardId === overCard.id
          ? dropTarget.position
          : event.clientY < rect.top + rect.height / 2
            ? 'before'
            : 'after'
      const columnCards = totalByColumn.get(column.id) ?? []
      const targetIndex = computeDropTargetIndex(columnCards, activeId, overCard.id, position)
      commitMove(activeId, column.id, targetIndex, false)
      clearDragState()
    },
    [allowDrag, clearDragState, commitMove, dropTarget, getActiveDraggedId, totalByColumn]
  )

  const handleDropOnColumn = useCallback(
    (event: DragEvent<HTMLElement>, column: KanbanColumnData) => {
      if (!allowDrag) return
      const activeId = getActiveDraggedId(event)
      if (!activeId) return
      event.preventDefault()
      event.stopPropagation()
      if (column.readOnly) {
        clearDragState()
        return
      }
      const columnCards = totalByColumn.get(column.id) ?? []
      const targetIndex = computeDropTargetIndex(columnCards, activeId, null, 'after')
      commitMove(activeId, column.id, targetIndex, false)
      clearDragState()
    },
    [allowDrag, clearDragState, commitMove, getActiveDraggedId, totalByColumn]
  )

  const handleBoardDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    const boardEl = boardRef.current
    if (!boardEl) return
    // Why: relatedTarget is an EventTarget; checking Node containment prevents flicker when crossing child elements.
    const nextTarget = event.relatedTarget as Node | null
    if (nextTarget && boardEl.contains(nextTarget)) {
      return
    }
    if (nextTarget === null) {
      const rect = boardEl.getBoundingClientRect()
      if (
        event.clientX > rect.left &&
        event.clientX < rect.right &&
        event.clientY > rect.top &&
        event.clientY < rect.bottom
      ) {
        return
      }
    }
    setDropTarget(null)
  }, [])

  const moveCardVertically = useCallback(
    (card: KanbanCardData<TData>, direction: -1 | 1, restoreFocus: boolean) => {
      const visibleColCards = visibleByColumn.get(card.columnId) ?? []
      const visibleIdx = visibleColCards.findIndex((item) => item.id === card.id)
      if (visibleIdx < 0) return
      const neighbor = visibleColCards[visibleIdx + direction]
      if (!neighbor) return

      const fullColCards = totalByColumn.get(card.columnId) ?? []
      const targetIndex = computeDropTargetIndex(
        fullColCards,
        card.id,
        neighbor.id,
        direction < 0 ? 'before' : 'after'
      )
      commitMove(card.id, card.columnId, targetIndex, restoreFocus)
    },
    [commitMove, totalByColumn, visibleByColumn]
  )

  const moveCardHorizontally = useCallback(
    (card: KanbanCardData<TData>, delta: -1 | 1, restoreFocus: boolean) => {
      const colIndex = columns.findIndex((col) => col.id === card.columnId)
      if (colIndex < 0) return
      for (let i = colIndex + delta; i >= 0 && i < columns.length; i += delta) {
        const candidate = columns[i]
        if (candidate && !candidate.readOnly) {
          if (restoreFocus) {
            if (isAccordion) {
              ensureAccordionColumnExpanded(candidate)
            } else if (allowCollapse && collapsedSet.has(candidate.id)) {
              toggleColumnCollapsed(candidate, false)
            }
          }
          const targetCards = totalByColumn.get(candidate.id) ?? []
          commitMove(card.id, candidate.id, targetCards.length, restoreFocus)
          return
        }
      }
    },
    [
      allowCollapse,
      collapsedSet,
      columns,
      commitMove,
      ensureAccordionColumnExpanded,
      isAccordion,
      toggleColumnCollapsed,
      totalByColumn
    ]
  )

  const handleCardKeyDown = useCallback(
    (
      event: KeyboardEvent<HTMLElement>,
      card: KanbanCardData<TData>,
      column: KanbanColumnData,
      visibleIndex: number
    ) => {
      if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return

      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (card.disabled) return
        setActiveCardId(card.id)
        setSelected(card.id)
        onCardClick?.(card)
        return
      }

      const colCards = visibleByColumn.get(column.id) ?? []
      const colIdx = columns.findIndex((c) => c.id === column.id)
      const runtimeIsRtl =
        explicitDir !== undefined
          ? explicitDir === 'rtl'
          : contextDir === 'rtl' || detectElementDir(rootRef.current) === 'rtl'

      if (event.altKey && allowDrag && !card.disabled && !column.readOnly) {
        if (event.key === 'ArrowUp') {
          event.preventDefault()
          moveCardVertically(card, -1, true)
          return
        }
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          moveCardVertically(card, 1, true)
          return
        }
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          moveCardHorizontally(card, runtimeIsRtl ? 1 : -1, true)
          return
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          moveCardHorizontally(card, runtimeIsRtl ? -1 : 1, true)
          return
        }
      }

      if (!event.altKey && (event.ctrlKey || event.metaKey)) {
        if (event.key === 'Home') {
          const firstOnBoard = visibleBoardCards[0]
          if (firstOnBoard) {
            event.preventDefault()
            focusCardById(firstOnBoard.id)
          }
          return
        }
        if (event.key === 'End') {
          const lastOnBoard = visibleBoardCards[visibleBoardCards.length - 1]
          if (lastOnBoard) {
            event.preventDefault()
            focusCardById(lastOnBoard.id)
          }
          return
        }
      }

      if (!event.altKey && !event.metaKey && !event.ctrlKey) {
        if (event.key === 'Home') {
          const firstInCol = colCards[0]
          if (firstInCol) {
            event.preventDefault()
            focusCardById(firstInCol.id)
          }
          return
        }
        if (event.key === 'End') {
          const lastInCol = colCards[colCards.length - 1]
          if (lastInCol) {
            event.preventDefault()
            focusCardById(lastInCol.id)
          }
          return
        }
        if (event.key === 'ArrowUp') {
          if (isAccordion) {
            const boardIdx = visibleBoardCards.findIndex((item) => item.id === card.id)
            for (let i = boardIdx - 1; i >= 0; i -= 1) {
              const prev = visibleBoardCards[i]
              if (prev && !prev.disabled) {
                event.preventDefault()
                focusCardById(prev.id)
                return
              }
            }
            return
          }
          const prevCard = colCards[visibleIndex - 1]
          if (prevCard) {
            event.preventDefault()
            focusCardById(prevCard.id)
          }
          return
        }
        if (event.key === 'ArrowDown') {
          if (isAccordion) {
            const boardIdx = visibleBoardCards.findIndex((item) => item.id === card.id)
            for (let i = boardIdx + 1; i < visibleBoardCards.length; i += 1) {
              const next = visibleBoardCards[i]
              if (next && !next.disabled) {
                event.preventDefault()
                focusCardById(next.id)
                return
              }
            }
            return
          }
          const nextCard = colCards[visibleIndex + 1]
          if (nextCard) {
            event.preventDefault()
            focusCardById(nextCard.id)
          }
          return
        }
        if (!isAccordion && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          const step = (event.key === 'ArrowRight' ? 1 : -1) * (runtimeIsRtl ? -1 : 1)
          for (let i = colIdx + step; i >= 0 && i < columns.length; i += step) {
            const candidate = columns[i]
            if (!candidate || (allowCollapse && collapsedSet.has(candidate.id))) continue
            const candidateCards = visibleByColumn.get(candidate.id) ?? []
            if (candidateCards.length > 0) {
              event.preventDefault()
              const target =
                candidateCards[Math.min(visibleIndex, candidateCards.length - 1)] ??
                candidateCards[0]
              if (target) {
                focusCardById(target.id)
              }
              return
            }
          }
        }
      }
    },
    [
      allowCollapse,
      allowDrag,
      collapsedSet,
      columns,
      contextDir,
      explicitDir,
      focusCardById,
      isAccordion,
      moveCardHorizontally,
      moveCardVertically,
      onCardClick,
      setSelected,
      visibleBoardCards,
      visibleByColumn
    ]
  )

  const handleMenuFinalFocus = useCallback(() => {
    if (skipMenuReturnFocusRef.current) {
      skipMenuReturnFocusRef.current = false
      return false
    }
    return true
  }, [])

  const buildCardMenuItems = useCallback(
    (
      card: KanbanCardData<TData>,
      column: KanbanColumnData,
      visibleIndex: number,
      visibleTotal: number
    ): readonly AdapterMenuItem[] => {
      const items: AdapterMenuItem[] = []
      const customItems = getCardMenuItems?.(card)
      if (customItems && customItems.length > 0) {
        items.push(...mapKanbanMenuItems(customItems))
        items.push({ type: 'separator', id: `${card.id}-sep-custom` })
      }

      const canMove = allowDrag && !card.disabled && !column.readOnly
      if (canMove) {
        const movableColumns = columns.filter((col) => col.id !== column.id && !col.readOnly)
        if (movableColumns.length > 0) {
          items.push({
            type: 'submenu',
            id: `${card.id}-move-to`,
            label: labels.moveToColumn,
            icon: <ArrowRightLeft size={13} />,
            items: movableColumns.map((targetCol) => ({
              id: `${card.id}-move-${targetCol.id}`,
              label: targetCol.title,
              icon: (
                <span
                  className={cx(!unstyled && 'kumi-kanban-menu-dot') || undefined}
                  style={
                    targetCol.color
                      ? ({ '--_kumi-col-dot': targetCol.color } as CSSProperties) // Why: CSS custom property sets per-column dot color without inline color hacks.
                      : undefined
                  }
                />
              ),
              onSelect: () => {
                skipMenuReturnFocusRef.current = true
                if (isAccordion) {
                  ensureAccordionColumnExpanded(targetCol)
                } else if (allowCollapse && collapsedSet.has(targetCol.id)) {
                  toggleColumnCollapsed(targetCol, false)
                }
                const targetCards = totalByColumn.get(targetCol.id) ?? []
                commitMove(card.id, targetCol.id, targetCards.length, true)
              }
            }))
          })
        }

        items.push({
          id: `${card.id}-move-up`,
          label: labels.moveUp,
          icon: <ArrowUp size={13} />,
          disabled: visibleIndex <= 0,
          onSelect: () => {
            skipMenuReturnFocusRef.current = true
            moveCardVertically(card, -1, true)
          }
        })

        items.push({
          id: `${card.id}-move-down`,
          label: labels.moveDown,
          icon: <ArrowDown size={13} />,
          disabled: visibleIndex >= visibleTotal - 1,
          onSelect: () => {
            skipMenuReturnFocusRef.current = true
            moveCardVertically(card, 1, true)
          }
        })
      }

      if (canDeleteCardInColumn(card, column)) {
        if (items.length > 0) {
          items.push({ type: 'separator', id: `${card.id}-sep-delete` })
        }
        items.push({
          id: `${card.id}-delete`,
          label: labels.deleteCard,
          icon: <Trash2 size={13} />,
          danger: true,
          onSelect: () => handleDeleteCard(card, true)
        })
      }

      return items
    },
    [
      allowCollapse,
      allowDrag,
      canDeleteCardInColumn,
      collapsedSet,
      columns,
      commitMove,
      ensureAccordionColumnExpanded,
      getCardMenuItems,
      handleDeleteCard,
      isAccordion,
      labels,
      moveCardVertically,
      toggleColumnCollapsed,
      totalByColumn,
      unstyled
    ]
  )

  const renderComposerForm = (columnId: string): ReactNode => (
    <form
      ref={composerFormRef}
      data-slot="composer"
      className={cx(!unstyled && 'kumi-kanban-composer', classNames?.composer) || undefined}
      onSubmit={(event) => {
        event.preventDefault()
        submitComposer(columnId)
      }}
    >
      <input
        ref={composerInputRef}
        type="text"
        value={composerTitle}
        onChange={(event) => setComposerTitle(event.target.value)}
        onCompositionStart={() => {
          composerComposingRef.current = true
        }}
        onCompositionEnd={() => {
          composerComposingRef.current = false
        }}
        onBlur={() => {
          composerComposingRef.current = false
        }}
        onKeyDown={(event) => {
          if (
            event.nativeEvent.isComposing ||
            composerComposingRef.current ||
            event.keyCode === 229
          ) {
            if (event.key === 'Enter') {
              event.preventDefault()
            }
            return
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            closeComposer(columnId)
          }
        }}
        placeholder={labels.addCardPlaceholder}
        aria-label={labels.addCardPlaceholder}
        className={cx(!unstyled && 'kumi-kanban-composer-input') || undefined}
      />
      <div className={cx(!unstyled && 'kumi-kanban-composer-actions') || undefined}>
        <button
          type="submit"
          disabled={composerTitle.trim().length === 0}
          className={cx(!unstyled && 'kumi-kanban-composer-submit') || undefined}
        >
          {labels.confirmAdd}
        </button>
        <button
          type="button"
          onClick={() => closeComposer(columnId)}
          className={cx(!unstyled && 'kumi-kanban-composer-cancel') || undefined}
        >
          {labels.cancelAdd}
        </button>
      </div>
    </form>
  )

  const showToolbar =
    toolbar && (searchable || toolbarStart !== undefined || toolbarEnd !== undefined)
  const rootAriaLabel =
    rest['aria-labelledby'] !== undefined
      ? rest['aria-label']
      : (rest['aria-label'] ?? labels.boardLabel)

  return (
    <DirectionAdapter direction={effectiveDir}>
      <div
        {...rest}
        ref={mergedRootRef}
        role={rest.role ?? 'region'}
        aria-label={rootAriaLabel}
        data-slot="root"
        data-layout={layout}
        data-kumi-scope={unstyled ? undefined : ''}
        data-kumi-density={density}
        onPointerDown={(event) => {
          pendingFocusRef.current = null
          rest.onPointerDown?.(event)
        }}
        className={cx(!unstyled && 'kumi-kanban', classNames?.root, className) || undefined}
      >
        <div role="status" aria-live="polite" aria-atomic="true" style={VISUALLY_HIDDEN_STYLE}>
          {announcement}
        </div>
        <div id={kbHintId} style={VISUALLY_HIDDEN_STYLE}>
          {labels.cardKeyboardHint}
        </div>

        {showToolbar ? (
          <div
            data-slot="toolbar"
            className={cx(!unstyled && 'kumi-kanban-toolbar', classNames?.toolbar) || undefined}
          >
            <div className={cx(!unstyled && 'kumi-kanban-toolbar-start') || undefined}>
              {toolbarStart}
              {searchable ? (
                <div className={cx(!unstyled && 'kumi-kanban-search-wrap') || undefined}>
                  <Search
                    size={13}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-kanban-search-icon') || undefined}
                  />
                  <input
                    ref={searchInputRef}
                    type="search"
                    data-slot="search-input"
                    value={searchQuery}
                    onChange={(event) => setSearch(event.target.value)}
                    onCompositionStart={() => {
                      searchComposingRef.current = true
                    }}
                    onCompositionEnd={() => {
                      searchComposingRef.current = false
                    }}
                    onBlur={() => {
                      searchComposingRef.current = false
                    }}
                    onKeyDown={(event) => {
                      if (
                        event.nativeEvent.isComposing ||
                        searchComposingRef.current ||
                        event.keyCode === 229
                      ) {
                        return
                      }
                      if (event.key === 'Escape' && searchQuery.length > 0) {
                        event.preventDefault()
                        setSearch('')
                      }
                    }}
                    placeholder={labels.searchPlaceholder}
                    aria-label={labels.searchPlaceholder}
                    className={
                      cx(!unstyled && 'kumi-kanban-search-input', classNames?.searchInput) ||
                      undefined
                    }
                  />
                  {searchQuery.length > 0 ? (
                    <button
                      type="button"
                      aria-label={labels.clearSearch}
                      onClick={() => {
                        pendingFocusRef.current = { kind: 'search' }
                        setSearch('')
                      }}
                      className={cx(!unstyled && 'kumi-kanban-search-clear') || undefined}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
            {toolbarEnd !== undefined ? (
              <div className={cx(!unstyled && 'kumi-kanban-toolbar-end') || undefined}>
                {toolbarEnd}
              </div>
            ) : null}
          </div>
        ) : null}

        <div
          ref={boardRef}
          data-slot="board"
          data-layout={layout}
          onDragLeave={handleBoardDragLeave}
          className={
            cx(
              !unstyled && 'kumi-kanban-board',
              !unstyled && isAccordion && 'kumi-kanban-accordion',
              classNames?.board
            ) || undefined
          }
        >
          {columns.map((column, colIndex) => {
            const totalCards = totalByColumn.get(column.id) ?? []
            const visibleCards = visibleByColumn.get(column.id) ?? []
            const wipStatus = getWipStatus(totalCards.length, column.wipLimit)
            const isColumnDropActive = dropTarget?.columnId === column.id
            const headingId = `${sanitizedBaseId}-col-${colIndex}`
            const countDesc = labels.columnCardCount(totalCards.length, column.wipLimit)
            const countText = formatCountBadge(
              visibleCards.length,
              totalCards.length,
              column.wipLimit,
              isFiltering
            )
            const canCreate = canCreateInColumn(column)
            const isComposerOpen = composerColumnId === column.id && canCreate
            const dotStyle = column.color
              ? ({ '--_kumi-col-dot': column.color } as CSSProperties) // Why: CSS custom property styles column accent dot cleanly.
              : undefined

            if (isAccordion) {
              const isExpanded = expandedSet.has(column.id)
              const triggerId = `${sanitizedBaseId}-acc-btn-${colIndex}`
              const panelId = `${sanitizedBaseId}-acc-panel-${colIndex}`

              return (
                <section
                  key={column.id}
                  aria-labelledby={headingId}
                  data-slot="column"
                  data-column-id={column.id}
                  data-expanded={isExpanded ? 'true' : 'false'}
                  data-wip={wipStatus}
                  data-drop-active={isColumnDropActive ? 'true' : undefined}
                  onDragOver={(event) => handleColumnDragOver(event, column)}
                  onDrop={(event) => handleDropOnColumn(event, column)}
                  className={
                    cx(!unstyled && 'kumi-kanban-accordion-group', classNames?.column) || undefined
                  }
                >
                  <div
                    data-slot="column-header"
                    data-expanded={isExpanded ? 'true' : 'false'}
                    className={
                      cx(!unstyled && 'kumi-kanban-accordion-header', classNames?.columnHeader) ||
                      undefined
                    }
                  >
                    <h3
                      id={headingId}
                      className={cx(!unstyled && 'kumi-kanban-accordion-heading') || undefined}
                    >
                      <button
                        ref={getCollapseBtnRef(column.id)}
                        id={triggerId}
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={isExpanded ? panelId : undefined}
                        onClick={() => toggleAccordionColumn(column)}
                        onKeyDown={(event) => handleAccordionHeaderKeyDown(event, column, colIndex)}
                        className={cx(!unstyled && 'kumi-kanban-accordion-trigger') || undefined}
                      >
                        <span
                          className={cx(!unstyled && 'kumi-kanban-accordion-dot') || undefined}
                          style={dotStyle}
                          aria-hidden="true"
                        />
                        {column.icon ? (
                          <span
                            className={cx(!unstyled && 'kumi-kanban-col-icon') || undefined}
                            aria-hidden="true"
                          >
                            {column.icon}
                          </span>
                        ) : null}
                        <span
                          title={column.description ?? column.title}
                          className={cx(!unstyled && 'kumi-kanban-accordion-title') || undefined}
                        >
                          {column.title}
                        </span>{' '}
                        <span
                          className={cx(!unstyled && 'kumi-kanban-accordion-count') || undefined}
                          data-wip={wipStatus}
                        >
                          <span aria-hidden="true">{countText}</span>
                          <span style={VISUALLY_HIDDEN_STYLE}>{countDesc}</span>
                        </span>
                      </button>
                    </h3>

                    {canCreate || renderColumnHeaderActions ? (
                      <div
                        className={cx(!unstyled && 'kumi-kanban-accordion-actions') || undefined}
                      >
                        {renderColumnHeaderActions ? renderColumnHeaderActions(column) : null}
                        {canCreate ? (
                          <button
                            ref={getAddButtonRef(column.id)}
                            type="button"
                            aria-label={labels.addCardToColumn(column.title)}
                            onClick={() => openComposer(column.id)}
                            className={
                              cx(!unstyled && 'kumi-kanban-accordion-add-btn') || undefined
                            }
                          >
                            <Plus size={13} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    <span
                      className={cx(!unstyled && 'kumi-kanban-accordion-chevron') || undefined}
                      data-expanded={isExpanded ? 'true' : 'false'}
                      data-dir={effectiveDir}
                      aria-hidden="true"
                    >
                      <ChevronRight size={14} />
                    </span>
                  </div>

                  {isExpanded ? (
                    <div
                      id={panelId}
                      role="region"
                      aria-labelledby={triggerId}
                      data-slot="accordion-panel"
                      className={
                        cx(
                          !unstyled && 'kumi-kanban-accordion-panel',
                          classNames?.columnBody,
                          classNames?.accordionPanel
                        ) || undefined
                      }
                    >
                      {visibleCards.length === 0 && !isComposerOpen ? (
                        <div
                          data-slot="empty-column"
                          className={
                            cx(
                              !unstyled && 'kumi-kanban-accordion-empty',
                              classNames?.emptyColumn
                            ) || undefined
                          }
                        >
                          {isFiltering ? labels.emptySearchColumn : labels.emptyColumn}
                        </div>
                      ) : null}

                      {visibleCards.map((card, visibleIndex) => {
                        const isSelected = selectedCardId === card.id
                        const isDragging = draggingCardId === card.id
                        const isTabbable = tabbableCardId === card.id
                        const showBeforeLine =
                          dropTarget?.columnId === column.id &&
                          dropTarget.cardId === card.id &&
                          dropTarget.position === 'before'
                        const showAfterLine =
                          dropTarget?.columnId === column.id &&
                          dropTarget.cardId === card.id &&
                          dropTarget.position === 'after'
                        const menuItems = buildCardMenuItems(
                          card,
                          column,
                          visibleIndex,
                          visibleCards.length
                        )
                        const isCardDraggable = allowDrag && !card.disabled && !column.readOnly
                        const cardTitleId = `${sanitizedBaseId}-card-${colIndex}-${visibleIndex}`
                        const hasMetaRow = Boolean(
                          card.identifier ||
                          (card.tags && card.tags.length > 0) ||
                          card.assignee ||
                          card.dueDate ||
                          (card.subtasks && card.subtasks.total > 0) ||
                          (card.commentCount !== undefined && card.commentCount > 0) ||
                          renderCardFooter
                        )

                        return (
                          <div
                            key={card.id}
                            className={
                              cx(!unstyled && 'kumi-kanban-accordion-card-slot') || undefined
                            }
                            onDragOver={(event) => handleCardDragOver(event, column, card)}
                            onDrop={(event) => handleDropOnCard(event, column, card)}
                          >
                            {showBeforeLine ? (
                              <div
                                aria-hidden="true"
                                data-position="before"
                                className={
                                  cx(!unstyled && 'kumi-kanban-drop-indicator') || undefined
                                }
                              />
                            ) : null}

                            <article
                              ref={getCardRef(card.id)}
                              tabIndex={isTabbable ? 0 : -1}
                              draggable={isCardDraggable}
                              aria-labelledby={renderCard ? undefined : cardTitleId}
                              aria-label={renderCard ? card.title : undefined}
                              aria-describedby={isCardDraggable ? kbHintId : undefined}
                              aria-roledescription={
                                isCardDraggable ? labels.draggableCardRoleDescription : undefined
                              }
                              data-slot="card"
                              data-card-id={card.id}
                              data-selected={isSelected ? 'true' : undefined}
                              data-dragging={isDragging ? 'true' : undefined}
                              data-disabled={card.disabled ? 'true' : undefined}
                              onFocus={() => {
                                if (!card.disabled) {
                                  setActiveCardId((prev) => (prev === card.id ? prev : card.id))
                                }
                              }}
                              onPointerDown={(event) => {
                                dragFromInteractiveRef.current = isInteractiveCardChild(
                                  event.target,
                                  event.currentTarget
                                )
                              }}
                              onMouseDown={(event) => {
                                dragFromInteractiveRef.current = isInteractiveCardChild(
                                  event.target,
                                  event.currentTarget
                                )
                              }}
                              onDragStart={(event) => handleCardDragStart(event, card, column)}
                              onDragEnd={clearDragState}
                              onClick={(event) => {
                                if (card.disabled) return
                                if (isInteractiveCardChild(event.target, event.currentTarget))
                                  return
                                setActiveCardId(card.id)
                                setSelected(card.id)
                                onCardClick?.(card)
                              }}
                              onKeyDown={(event) =>
                                handleCardKeyDown(event, card, column, visibleIndex)
                              }
                              className={
                                cx(!unstyled && 'kumi-kanban-accordion-card', classNames?.card) ||
                                undefined
                              }
                            >
                              {renderCard ? (
                                renderCard(card, {
                                  column,
                                  isSelected,
                                  isDragging,
                                  index: visibleIndex,
                                  totalInColumn: visibleCards.length
                                })
                              ) : (
                                <>
                                  <div
                                    className={
                                      cx(!unstyled && 'kumi-kanban-accordion-card-row') || undefined
                                    }
                                  >
                                    {card.priority ? (
                                      <span
                                        role="img"
                                        className={
                                          cx(!unstyled && 'kumi-kanban-accordion-priority') ||
                                          undefined
                                        }
                                        data-priority={card.priority}
                                        title={labels.priorityLabels[card.priority]}
                                        aria-label={labels.priorityLabels[card.priority]}
                                      />
                                    ) : null}
                                    <div
                                      id={cardTitleId}
                                      className={
                                        cx(!unstyled && 'kumi-kanban-accordion-card-title') ||
                                        undefined
                                      }
                                    >
                                      {card.title}
                                    </div>
                                    {menuItems.length > 0 ? (
                                      <div
                                        className={
                                          cx(!unstyled && 'kumi-kanban-card-menu-wrap') || undefined
                                        }
                                        onClick={(event) => event.stopPropagation()}
                                        onKeyDown={(event) => event.stopPropagation()}
                                      >
                                        <DropdownMenuAdapter
                                          modal={false}
                                          side="bottom"
                                          align="end"
                                          items={menuItems}
                                          finalFocus={handleMenuFinalFocus}
                                          unstyled={unstyled}
                                          ariaLabel={labels.cardActions(card.title)}
                                          trigger={
                                            <button
                                              type="button"
                                              aria-label={labels.cardActions(card.title)}
                                              className={
                                                cx(!unstyled && 'kumi-kanban-card-menu-btn') ||
                                                undefined
                                              }
                                            >
                                              <Ellipsis size={13} aria-hidden="true" />
                                            </button>
                                          }
                                        />
                                      </div>
                                    ) : null}
                                  </div>

                                  {hasMetaRow ? (
                                    <div
                                      className={
                                        cx(!unstyled && 'kumi-kanban-accordion-card-meta') ||
                                        undefined
                                      }
                                    >
                                      {card.identifier ? (
                                        <span
                                          className={
                                            cx(!unstyled && 'kumi-kanban-card-id') || undefined
                                          }
                                        >
                                          {card.identifier}
                                        </span>
                                      ) : null}
                                      {card.tags && card.tags.length > 0
                                        ? card.tags.map((tag) => (
                                            <span
                                              key={tag.id}
                                              className={
                                                cx(!unstyled && 'kumi-kanban-tag') || undefined
                                              }
                                              style={createCssVarStyle(
                                                '--_kumi-tag-color',
                                                tag.color
                                              )}
                                            >
                                              <span
                                                className={
                                                  cx(!unstyled && 'kumi-kanban-tag-label') ||
                                                  undefined
                                                }
                                              >
                                                {tag.label}
                                              </span>
                                            </span>
                                          ))
                                        : null}
                                      {card.assignee ? (
                                        <span
                                          className={
                                            cx(!unstyled && 'kumi-kanban-assignee') || undefined
                                          }
                                          title={card.assignee}
                                        >
                                          <span
                                            className={
                                              cx(!unstyled && 'kumi-kanban-avatar') || undefined
                                            }
                                            aria-hidden="true"
                                          >
                                            {getAssigneeInitials(card.assignee)}
                                          </span>
                                          <span
                                            className={
                                              cx(!unstyled && 'kumi-kanban-assignee-name') ||
                                              undefined
                                            }
                                          >
                                            {card.assignee}
                                          </span>
                                        </span>
                                      ) : null}
                                      {card.subtasks && card.subtasks.total > 0 ? (
                                        <span
                                          data-slot="card-subtasks"
                                          data-complete={
                                            card.subtasks.completed >= card.subtasks.total
                                              ? 'true'
                                              : undefined
                                          }
                                          title={labels.subtasksProgress(
                                            card.subtasks.completed,
                                            card.subtasks.total
                                          )}
                                          className={
                                            cx(!unstyled && 'kumi-kanban-meta-pill') || undefined
                                          }
                                        >
                                          <CheckSquare size={11} aria-hidden="true" />
                                          <span aria-hidden="true">
                                            {card.subtasks.completed}/{card.subtasks.total}
                                          </span>
                                          <span style={VISUALLY_HIDDEN_STYLE}>
                                            {labels.subtasksProgress(
                                              card.subtasks.completed,
                                              card.subtasks.total
                                            )}
                                          </span>
                                        </span>
                                      ) : null}
                                      {card.commentCount !== undefined && card.commentCount > 0 ? (
                                        <span
                                          data-slot="card-comments"
                                          title={labels.commentsCount(card.commentCount)}
                                          className={
                                            cx(!unstyled && 'kumi-kanban-meta-pill') || undefined
                                          }
                                        >
                                          <MessageSquare size={11} aria-hidden="true" />
                                          <span aria-hidden="true">{card.commentCount}</span>
                                          <span style={VISUALLY_HIDDEN_STYLE}>
                                            {labels.commentsCount(card.commentCount)}
                                          </span>
                                        </span>
                                      ) : null}
                                      {card.dueDate ? (
                                        <span
                                          className={
                                            cx(!unstyled && 'kumi-kanban-due') || undefined
                                          }
                                          data-overdue={card.overdue ? 'true' : undefined}
                                        >
                                          <Calendar size={11} aria-hidden="true" />
                                          <span>{card.dueDate}</span>
                                        </span>
                                      ) : null}
                                      {renderCardFooter ? renderCardFooter(card) : null}
                                    </div>
                                  ) : null}
                                </>
                              )}
                            </article>

                            {showAfterLine ? (
                              <div
                                aria-hidden="true"
                                data-position="after"
                                className={
                                  cx(!unstyled && 'kumi-kanban-drop-indicator') || undefined
                                }
                              />
                            ) : null}
                          </div>
                        )
                      })}

                      {dropTarget?.columnId === column.id && dropTarget.cardId === null ? (
                        <div
                          aria-hidden="true"
                          data-position="end"
                          className={cx(!unstyled && 'kumi-kanban-drop-end') || undefined}
                        />
                      ) : null}

                      {isComposerOpen ? renderComposerForm(column.id) : null}
                    </div>
                  ) : null}
                </section>
              )
            }

            const isCollapsed = allowCollapse && collapsedSet.has(column.id)

            if (isCollapsed) {
              return (
                <section
                  key={column.id}
                  aria-labelledby={headingId}
                  data-slot="column"
                  data-column-id={column.id}
                  data-collapsed="true"
                  data-wip={wipStatus}
                  data-drop-active={isColumnDropActive ? 'true' : undefined}
                  onDragOver={(event) => handleColumnDragOver(event, column)}
                  onDrop={(event) => handleDropOnColumn(event, column)}
                  className={cx(!unstyled && 'kumi-kanban-column', classNames?.column) || undefined}
                >
                  <button
                    ref={getCollapseBtnRef(column.id)}
                    type="button"
                    aria-label={`${labels.expandColumn(column.title)} (${countDesc})`}
                    aria-expanded={false}
                    onClick={() => toggleColumnCollapsed(column, true)}
                    className={cx(!unstyled && 'kumi-kanban-collapsed-rail') || undefined}
                  >
                    <span
                      className={cx(!unstyled && 'kumi-kanban-collapse-icon') || undefined}
                      aria-hidden="true"
                    >
                      {isRtl ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
                    </span>
                    <span
                      className={cx(!unstyled && 'kumi-kanban-col-dot') || undefined}
                      style={dotStyle}
                      aria-hidden="true"
                    />
                    <span
                      id={headingId}
                      className={cx(!unstyled && 'kumi-kanban-collapsed-title') || undefined}
                    >
                      {column.title}
                    </span>
                    <span
                      className={cx(!unstyled && 'kumi-kanban-col-count') || undefined}
                      data-wip={wipStatus}
                      aria-hidden="true"
                    >
                      {countText}
                    </span>
                  </button>
                </section>
              )
            }

            return (
              <section
                key={column.id}
                aria-labelledby={headingId}
                data-slot="column"
                data-column-id={column.id}
                data-collapsed="false"
                data-wip={wipStatus}
                data-drop-active={isColumnDropActive ? 'true' : undefined}
                onDragOver={(event) => handleColumnDragOver(event, column)}
                onDrop={(event) => handleDropOnColumn(event, column)}
                className={cx(!unstyled && 'kumi-kanban-column', classNames?.column) || undefined}
              >
                <header
                  data-slot="column-header"
                  className={
                    cx(!unstyled && 'kumi-kanban-column-header', classNames?.columnHeader) ||
                    undefined
                  }
                >
                  <div className={cx(!unstyled && 'kumi-kanban-column-title-group') || undefined}>
                    <span
                      className={cx(!unstyled && 'kumi-kanban-col-dot') || undefined}
                      style={dotStyle}
                      aria-hidden="true"
                    />
                    {column.icon ? (
                      <span
                        className={cx(!unstyled && 'kumi-kanban-col-icon') || undefined}
                        aria-hidden="true"
                      >
                        {column.icon}
                      </span>
                    ) : null}
                    <h3
                      id={headingId}
                      title={column.description ?? column.title}
                      className={cx(!unstyled && 'kumi-kanban-col-title') || undefined}
                    >
                      {column.title}
                    </h3>
                    <span
                      className={cx(!unstyled && 'kumi-kanban-col-count') || undefined}
                      data-wip={wipStatus}
                    >
                      <span aria-hidden="true">{countText}</span>
                      <span style={VISUALLY_HIDDEN_STYLE}>{countDesc}</span>
                    </span>
                  </div>

                  <div className={cx(!unstyled && 'kumi-kanban-column-actions') || undefined}>
                    {renderColumnHeaderActions ? renderColumnHeaderActions(column) : null}
                    {canCreate ? (
                      <button
                        ref={getAddButtonRef(column.id)}
                        type="button"
                        aria-label={labels.addCardToColumn(column.title)}
                        onClick={() => openComposer(column.id)}
                        className={cx(!unstyled && 'kumi-kanban-icon-btn') || undefined}
                      >
                        <Plus size={14} aria-hidden="true" />
                      </button>
                    ) : null}
                    {allowCollapse ? (
                      <button
                        ref={getCollapseBtnRef(column.id)}
                        type="button"
                        aria-label={labels.collapseColumn(column.title)}
                        aria-expanded={true}
                        onClick={() => toggleColumnCollapsed(column, true)}
                        className={cx(!unstyled && 'kumi-kanban-icon-btn') || undefined}
                      >
                        {isRtl ? (
                          <ChevronRight size={14} aria-hidden="true" />
                        ) : (
                          <ChevronLeft size={14} aria-hidden="true" />
                        )}
                      </button>
                    ) : null}
                  </div>
                </header>

                <div
                  data-slot="column-body"
                  className={
                    cx(!unstyled && 'kumi-kanban-column-body', classNames?.columnBody) || undefined
                  }
                >
                  {visibleCards.length === 0 && !isComposerOpen ? (
                    <div
                      data-slot="empty-column"
                      className={
                        cx(!unstyled && 'kumi-kanban-empty-col', classNames?.emptyColumn) ||
                        undefined
                      }
                    >
                      {isFiltering ? labels.emptySearchColumn : labels.emptyColumn}
                    </div>
                  ) : null}

                  {visibleCards.map((card, visibleIndex) => {
                    const isSelected = selectedCardId === card.id
                    const isDragging = draggingCardId === card.id
                    const isTabbable = tabbableCardId === card.id
                    const showBeforeLine =
                      dropTarget?.columnId === column.id &&
                      dropTarget.cardId === card.id &&
                      dropTarget.position === 'before'
                    const showAfterLine =
                      dropTarget?.columnId === column.id &&
                      dropTarget.cardId === card.id &&
                      dropTarget.position === 'after'
                    const menuItems = buildCardMenuItems(
                      card,
                      column,
                      visibleIndex,
                      visibleCards.length
                    )
                    const isCardDraggable = allowDrag && !card.disabled && !column.readOnly
                    const cardTitleId = `${sanitizedBaseId}-card-${colIndex}-${visibleIndex}`

                    return (
                      <div
                        key={card.id}
                        className={cx(!unstyled && 'kumi-kanban-card-slot') || undefined}
                        onDragOver={(event) => handleCardDragOver(event, column, card)}
                        onDrop={(event) => handleDropOnCard(event, column, card)}
                      >
                        {showBeforeLine ? (
                          <div
                            aria-hidden="true"
                            data-position="before"
                            className={cx(!unstyled && 'kumi-kanban-drop-indicator') || undefined}
                          />
                        ) : null}

                        <article
                          ref={getCardRef(card.id)}
                          tabIndex={isTabbable ? 0 : -1}
                          draggable={isCardDraggable}
                          aria-labelledby={renderCard ? undefined : cardTitleId}
                          aria-label={renderCard ? card.title : undefined}
                          aria-describedby={isCardDraggable ? kbHintId : undefined}
                          aria-roledescription={
                            isCardDraggable ? labels.draggableCardRoleDescription : undefined
                          }
                          data-slot="card"
                          data-card-id={card.id}
                          data-selected={isSelected ? 'true' : undefined}
                          data-dragging={isDragging ? 'true' : undefined}
                          data-disabled={card.disabled ? 'true' : undefined}
                          onFocus={() => {
                            if (!card.disabled) {
                              setActiveCardId((prev) => (prev === card.id ? prev : card.id))
                            }
                          }}
                          onPointerDown={(event) => {
                            dragFromInteractiveRef.current = isInteractiveCardChild(
                              event.target,
                              event.currentTarget
                            )
                          }}
                          onMouseDown={(event) => {
                            dragFromInteractiveRef.current = isInteractiveCardChild(
                              event.target,
                              event.currentTarget
                            )
                          }}
                          onDragStart={(event) => handleCardDragStart(event, card, column)}
                          onDragEnd={clearDragState}
                          onClick={(event) => {
                            if (card.disabled) return
                            if (isInteractiveCardChild(event.target, event.currentTarget)) return
                            setActiveCardId(card.id)
                            setSelected(card.id)
                            onCardClick?.(card)
                          }}
                          onKeyDown={(event) =>
                            handleCardKeyDown(event, card, column, visibleIndex)
                          }
                          className={
                            cx(!unstyled && 'kumi-kanban-card', classNames?.card) || undefined
                          }
                        >
                          {renderCard ? (
                            renderCard(card, {
                              column,
                              isSelected,
                              isDragging,
                              index: visibleIndex,
                              totalInColumn: visibleCards.length
                            })
                          ) : (
                            <>
                              <div className={cx(!unstyled && 'kumi-kanban-card-top') || undefined}>
                                <div
                                  className={cx(!unstyled && 'kumi-kanban-card-meta') || undefined}
                                >
                                  {card.priority ? (
                                    <span
                                      role="img"
                                      className={
                                        cx(!unstyled && 'kumi-kanban-priority') || undefined
                                      }
                                      data-priority={card.priority}
                                      title={labels.priorityLabels[card.priority]}
                                      aria-label={labels.priorityLabels[card.priority]}
                                    >
                                      {renderPriorityIcon(card.priority)}
                                    </span>
                                  ) : null}
                                  {card.identifier ? (
                                    <span
                                      className={
                                        cx(!unstyled && 'kumi-kanban-card-id') || undefined
                                      }
                                    >
                                      {card.identifier}
                                    </span>
                                  ) : null}
                                </div>

                                {menuItems.length > 0 ? (
                                  <div
                                    className={
                                      cx(!unstyled && 'kumi-kanban-card-menu-wrap') || undefined
                                    }
                                    onClick={(event) => event.stopPropagation()}
                                    onKeyDown={(event) => event.stopPropagation()}
                                  >
                                    <DropdownMenuAdapter
                                      modal={false}
                                      side="bottom"
                                      align="end"
                                      items={menuItems}
                                      finalFocus={handleMenuFinalFocus}
                                      unstyled={unstyled}
                                      ariaLabel={labels.cardActions(card.title)}
                                      trigger={
                                        <button
                                          type="button"
                                          aria-label={labels.cardActions(card.title)}
                                          className={
                                            cx(!unstyled && 'kumi-kanban-card-menu-btn') ||
                                            undefined
                                          }
                                        >
                                          <Ellipsis size={13} aria-hidden="true" />
                                        </button>
                                      }
                                    />
                                  </div>
                                ) : null}
                              </div>

                              <div
                                id={cardTitleId}
                                className={cx(!unstyled && 'kumi-kanban-card-title') || undefined}
                              >
                                {card.title}
                              </div>

                              {card.description ? (
                                <p
                                  className={cx(!unstyled && 'kumi-kanban-card-desc') || undefined}
                                >
                                  {card.description}
                                </p>
                              ) : null}

                              {card.tags && card.tags.length > 0 ? (
                                <div
                                  className={cx(!unstyled && 'kumi-kanban-card-tags') || undefined}
                                >
                                  {card.tags.map((tag) => (
                                    <span
                                      key={tag.id}
                                      className={cx(!unstyled && 'kumi-kanban-tag') || undefined}
                                      style={
                                        tag.color
                                          ? ({ '--_kumi-tag-color': tag.color } as CSSProperties) // Why: CSS custom property tints tag pill cleanly in light/dark themes.
                                          : undefined
                                      }
                                    >
                                      <span
                                        className={
                                          cx(!unstyled && 'kumi-kanban-tag-label') || undefined
                                        }
                                      >
                                        {tag.label}
                                      </span>
                                    </span>
                                  ))}
                                </div>
                              ) : null}

                              {card.assignee ||
                              card.dueDate ||
                              (card.subtasks && card.subtasks.total > 0) ||
                              (card.commentCount !== undefined && card.commentCount > 0) ||
                              renderCardFooter ? (
                                <div
                                  className={
                                    cx(!unstyled && 'kumi-kanban-card-footer') || undefined
                                  }
                                >
                                  <div
                                    className={
                                      cx(!unstyled && 'kumi-kanban-card-footer-start') || undefined
                                    }
                                  >
                                    {card.assignee ? (
                                      <span
                                        className={
                                          cx(!unstyled && 'kumi-kanban-assignee') || undefined
                                        }
                                        title={card.assignee}
                                      >
                                        <span
                                          className={
                                            cx(!unstyled && 'kumi-kanban-avatar') || undefined
                                          }
                                          aria-hidden="true"
                                        >
                                          {getAssigneeInitials(card.assignee)}
                                        </span>
                                        <span
                                          className={
                                            cx(!unstyled && 'kumi-kanban-assignee-name') ||
                                            undefined
                                          }
                                        >
                                          {card.assignee}
                                        </span>
                                      </span>
                                    ) : null}
                                    {renderCardFooter ? renderCardFooter(card) : null}
                                  </div>

                                  {(card.subtasks && card.subtasks.total > 0) ||
                                  (card.commentCount !== undefined && card.commentCount > 0) ||
                                  card.dueDate ? (
                                    <div
                                      className={
                                        cx(!unstyled && 'kumi-kanban-card-footer-end') || undefined
                                      }
                                    >
                                      {card.subtasks && card.subtasks.total > 0 ? (
                                        <span
                                          data-slot="card-subtasks"
                                          data-complete={
                                            card.subtasks.completed >= card.subtasks.total
                                              ? 'true'
                                              : undefined
                                          }
                                          title={labels.subtasksProgress(
                                            card.subtasks.completed,
                                            card.subtasks.total
                                          )}
                                          className={
                                            cx(!unstyled && 'kumi-kanban-meta-pill') || undefined
                                          }
                                        >
                                          <CheckSquare size={11} aria-hidden="true" />
                                          <span aria-hidden="true">
                                            {card.subtasks.completed}/{card.subtasks.total}
                                          </span>
                                          <span style={VISUALLY_HIDDEN_STYLE}>
                                            {labels.subtasksProgress(
                                              card.subtasks.completed,
                                              card.subtasks.total
                                            )}
                                          </span>
                                        </span>
                                      ) : null}
                                      {card.commentCount !== undefined && card.commentCount > 0 ? (
                                        <span
                                          data-slot="card-comments"
                                          title={labels.commentsCount(card.commentCount)}
                                          className={
                                            cx(!unstyled && 'kumi-kanban-meta-pill') || undefined
                                          }
                                        >
                                          <MessageSquare size={11} aria-hidden="true" />
                                          <span aria-hidden="true">{card.commentCount}</span>
                                          <span style={VISUALLY_HIDDEN_STYLE}>
                                            {labels.commentsCount(card.commentCount)}
                                          </span>
                                        </span>
                                      ) : null}
                                      {card.dueDate ? (
                                        <span
                                          className={
                                            cx(!unstyled && 'kumi-kanban-due') || undefined
                                          }
                                          data-overdue={card.overdue ? 'true' : undefined}
                                        >
                                          <Calendar size={11} aria-hidden="true" />
                                          <span>{card.dueDate}</span>
                                        </span>
                                      ) : null}
                                    </div>
                                  ) : null}
                                </div>
                              ) : null}
                            </>
                          )}
                        </article>

                        {showAfterLine ? (
                          <div
                            aria-hidden="true"
                            data-position="after"
                            className={cx(!unstyled && 'kumi-kanban-drop-indicator') || undefined}
                          />
                        ) : null}
                      </div>
                    )
                  })}

                  {dropTarget?.columnId === column.id && dropTarget.cardId === null ? (
                    <div
                      aria-hidden="true"
                      data-position="end"
                      className={cx(!unstyled && 'kumi-kanban-drop-end') || undefined}
                    />
                  ) : null}

                  {isComposerOpen ? renderComposerForm(column.id) : null}
                </div>

                {canCreate && !isComposerOpen ? (
                  <footer
                    data-slot="column-footer"
                    className={
                      cx(!unstyled && 'kumi-kanban-column-footer', classNames?.columnFooter) ||
                      undefined
                    }
                  >
                    <button
                      type="button"
                      onClick={() => openComposer(column.id)}
                      className={cx(!unstyled && 'kumi-kanban-add-trigger') || undefined}
                    >
                      <Plus size={13} aria-hidden="true" />
                      <span>{labels.addCard}</span>
                    </button>
                  </footer>
                ) : null}
              </section>
            )
          })}
        </div>
      </div>
    </DirectionAdapter>
  )
}

function useKeyedElementMap<T extends HTMLElement>(): {
  readonly elementsRef: RefObject<Map<string, T>>
  readonly getRefCallback: (key: string) => (node: T | null) => void
  readonly pruneKeys: (activeKeys: { readonly has: (key: string) => boolean }) => void
} {
  const elementsRef = useRef(new Map<string, T>())
  const callbacksRef = useRef(new Map<string, (node: T | null) => void>())

  const getRefCallback = useCallback((key: string) => {
    let cb = callbacksRef.current.get(key)
    if (!cb) {
      let attachedNode: T | null = null
      cb = (node: T | null) => {
        if (node) {
          attachedNode = node
          elementsRef.current.set(key, node)
        } else if (attachedNode !== null && elementsRef.current.get(key) === attachedNode) {
          attachedNode = null
          elementsRef.current.delete(key)
        }
      }
      callbacksRef.current.set(key, cb)
    }
    return cb
  }, [])

  const pruneKeys = useCallback((activeKeys: { readonly has: (key: string) => boolean }) => {
    for (const key of callbacksRef.current.keys()) {
      if (!activeKeys.has(key) && !elementsRef.current.has(key)) {
        callbacksRef.current.delete(key)
      }
    }
  }, [])

  return { elementsRef, getRefCallback, pruneKeys }
}

function detectElementDir(el: HTMLElement | null): 'ltr' | 'rtl' | null {
  if (!el) return null
  const closestDir = el.closest('[dir]')?.getAttribute('dir')?.toLowerCase()
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const computed = window.getComputedStyle(el).direction
    if (computed === 'rtl') return 'rtl'
    if (closestDir === 'rtl' || closestDir === 'ltr') return closestDir
    if (computed === 'ltr') return 'ltr'
    return null
  }
  return closestDir === 'rtl' || closestDir === 'ltr' ? closestDir : null
}

function isInteractiveCardChild(target: EventTarget | null, cardEl: HTMLElement): boolean {
  if (!(target instanceof Element)) return false
  const interactive = target.closest(INTERACTIVE_CHILD_SELECTOR)
  return Boolean(interactive && interactive !== cardEl && cardEl.contains(interactive))
}

function mapKanbanMenuItems(items: readonly KanbanMenuItem[]): readonly AdapterMenuItem[] {
  return items.map((item) => {
    if (item.type === 'separator') {
      return item
    }
    if (item.type === 'submenu') {
      return {
        type: 'submenu',
        id: item.id,
        label: item.label,
        icon: item.icon,
        disabled: item.disabled,
        items: mapKanbanMenuItems(item.items)
      }
    }
    return {
      type: 'item',
      id: item.id,
      label: item.label,
      icon: item.icon,
      shortcut: item.shortcut,
      disabled: item.disabled,
      danger: item.danger,
      active: item.active,
      onSelect: item.onSelect
    }
  })
}

function formatCountBadge(
  visibleCount: number,
  totalCount: number,
  wipLimit: number | undefined,
  isFiltering: boolean
): string {
  if (isFiltering && visibleCount !== totalCount) {
    return `${visibleCount}/${totalCount}`
  }
  if (wipLimit !== undefined && wipLimit > 0) {
    return `${totalCount}/${wipLimit}`
  }
  return String(totalCount)
}

function renderPriorityIcon(priority: KanbanPriority): ReactNode {
  switch (priority) {
    case 'urgent':
      return <AlertCircle size={12} aria-hidden="true" />
    case 'high':
      return <SignalHigh size={12} aria-hidden="true" />
    case 'medium':
      return <SignalMedium size={12} aria-hidden="true" />
    case 'low':
      return <ArrowDown size={12} aria-hidden="true" />
  }
}

function createCssVarStyle(
  property: `--${string}`,
  value: string | undefined
): CSSProperties | undefined {
  if (!value) return undefined
  // Why: React.CSSProperties does not index arbitrary CSS custom properties cleanly without casting.
  return { [property]: value } as CSSProperties
}
