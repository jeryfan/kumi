// Unit and interaction tests for @jeryfan/kumi/kanban (KanbanBoard & pure kanbanUtils).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DirectionAdapter } from '../../adapters/index.js'
import { KumiProvider } from '../../provider/index.js'
import {
  computeDropTargetIndex,
  filterKanbanCards,
  getWipStatus,
  KanbanBoard,
  moveKanbanCard,
  type KanbanCardData,
  type KanbanCardRenderContext,
  type KanbanColumnData,
  type KanbanLayout
} from './index.js'

afterEach(cleanup)

const COLUMNS: readonly KanbanColumnData[] = [
  { id: 'backlog', title: 'Backlog', color: '#64748b' },
  { id: 'progress', title: 'In Progress', color: '#3b82f6', wipLimit: 2 },
  { id: 'review', title: 'In Review', color: '#f59e0b', wipLimit: 1 },
  { id: 'done', title: 'Done', color: '#10b981' }
]

const SAMPLE_CARDS: readonly KanbanCardData[] = [
  {
    id: 'c1',
    columnId: 'backlog',
    identifier: 'KUMI-101',
    title: 'Audit dark contrast tokens',
    priority: 'medium',
    assignee: 'Maya Lin',
    tags: [{ id: 't1', label: 'Tokens' }]
  },
  {
    id: 'c2',
    columnId: 'progress',
    identifier: 'KUMI-102',
    title: 'Ship virtualized DataGrid',
    priority: 'urgent',
    assignee: 'Kenji Sato',
    dueDate: 'Dec 24',
    overdue: true,
    tags: [{ id: 't2', label: 'Editors' }]
  },
  {
    id: 'c3',
    columnId: 'progress',
    identifier: 'KUMI-103',
    title: 'Polish CommandPalette fuzzy DP',
    priority: 'high',
    assignee: 'Elena Rostova'
  },
  {
    id: 'c4',
    columnId: 'review',
    identifier: 'KUMI-104',
    title: 'Verify TreeView RTL focus',
    priority: 'low',
    assignee: 'Devon Park'
  }
]

function createMockDataTransfer() {
  const store = new Map<string, string>()
  return {
    effectAllowed: 'move',
    dropEffect: 'move',
    setData: (type: string, val: string) => store.set(type, val),
    getData: (type: string) => store.get(type) ?? ''
  }
}

function ControlledHarness() {
  const [cards, setCards] = useState<readonly KanbanCardData[]>(SAMPLE_CARDS)
  return <KanbanBoard columns={COLUMNS} cards={cards} onCardsChange={setCards} />
}

describe('kanbanUtils', () => {
  it('reorders cards within the same column and across columns without dropping items or corrupting duplicate IDs', () => {
    const sameCol = moveKanbanCard(SAMPLE_CARDS, 'c3', 'progress', 0)
    expect(sameCol.event).toMatchObject({
      cardId: 'c3',
      fromColumnId: 'progress',
      toColumnId: 'progress',
      fromIndex: 1,
      toIndex: 0
    })
    const progressIds = sameCol.cards.filter((c) => c.columnId === 'progress').map((c) => c.id)
    expect(progressIds).toEqual(['c3', 'c2'])
    expect(sameCol.cards).toHaveLength(SAMPLE_CARDS.length)

    const crossCol = moveKanbanCard(sameCol.cards, 'c2', 'done', 0)
    expect(crossCol.event).toMatchObject({
      cardId: 'c2',
      fromColumnId: 'progress',
      toColumnId: 'done',
      toIndex: 0
    })
    expect(crossCol.cards.find((c) => c.id === 'c2')?.columnId).toBe('done')

    const noop = moveKanbanCard(SAMPLE_CARDS, 'c2', 'progress', 0)
    expect(noop.event).toBeNull()
    expect(noop.cards).toBe(SAMPLE_CARDS)

    const dupCards: readonly KanbanCardData[] = [
      { id: 'dup', columnId: 'backlog', title: 'First' },
      { id: 'other', columnId: 'done', title: 'Other' },
      { id: 'dup', columnId: 'done', title: 'Second' }
    ]
    const dupMoved = moveKanbanCard(dupCards, 'dup', 'review', 0)
    expect(dupMoved.cards).toHaveLength(dupCards.length)
  })

  it('computes accurate post-removal drop indices including self-drop no-op', () => {
    const colCards: readonly KanbanCardData[] = [
      { id: 'a', columnId: 'c', title: 'A' },
      { id: 'b', columnId: 'c', title: 'B' },
      { id: 'c', columnId: 'c', title: 'C' },
      { id: 'd', columnId: 'c', title: 'D' }
    ]
    expect(computeDropTargetIndex(colCards, 'a', 'a', 'after')).toBe(0)
    expect(computeDropTargetIndex(colCards, 'b', 'c', 'before')).toBe(1)
    expect(computeDropTargetIndex(colCards, 'b', 'c', 'after')).toBe(2)
    expect(computeDropTargetIndex(colCards, 'd', 'b', 'before')).toBe(1)
    expect(computeDropTargetIndex(colCards, 'a', null, 'after')).toBe(3)
  })

  it('filters multi-token queries across title, identifier, assignee, priority, and tags', () => {
    expect(filterKanbanCards(SAMPLE_CARDS, '   ')).toBe(SAMPLE_CARDS)
    expect(filterKanbanCards(SAMPLE_CARDS, 'kumi-102 urgent')).toHaveLength(1)
    expect(filterKanbanCards(SAMPLE_CARDS, 'maya tokens')).toHaveLength(1)
    expect(filterKanbanCards(SAMPLE_CARDS, 'nonexistent')).toHaveLength(0)
  })

  it('evaluates WIP thresholds accurately', () => {
    expect(getWipStatus(3, undefined)).toBe('none')
    expect(getWipStatus(1, 3)).toBe('normal')
    expect(getWipStatus(2, 2)).toBe('at-limit')
    expect(getWipStatus(3, 2)).toBe('exceeded')
  })
})

describe('KanbanBoard', () => {
  it('renders columns, cards, WIP limit indicators, accessible priority imgs, and standalone data-kumi-scope', () => {
    const ref = createRef<HTMLDivElement>()
    render(<KanbanBoard ref={ref} columns={COLUMNS} defaultCards={SAMPLE_CARDS} />)

    const region = screen.getByRole('region', { name: 'Kanban board' })
    expect(ref.current).toBe(region)
    expect(region.getAttribute('data-kumi-scope')).toBe('')
    expect(region.getAttribute('data-kumi-density')).toBe('comfortable')

    const progressSection = region.querySelector('section[data-column-id="progress"]')
    expect(progressSection?.getAttribute('data-wip')).toBe('at-limit')
    expect(screen.getByText('2/2')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Urgent' })).toBeTruthy()
    expect(screen.getByText('Ship virtualized DataGrid')).toBeTruthy()
    expect(screen.getByText('KUMI-102')).toBeTruthy()
  })

  it('supports Alt+Arrow keyboard movement across columns (including standalone RTL) with focus retention', () => {
    const onMoveCard = vi.fn()
    render(<KanbanBoard columns={COLUMNS} defaultCards={SAMPLE_CARDS} onMoveCard={onMoveCard} />)

    const card = screen.getByText('Polish CommandPalette fuzzy DP').closest('article')
    expect(card).not.toBeNull()
    if (!card) return

    card.focus()
    fireEvent.keyDown(card, { key: 'ArrowUp', altKey: true })
    expect(onMoveCard).toHaveBeenLastCalledWith(
      expect.objectContaining({
        cardId: 'c3',
        fromColumnId: 'progress',
        toColumnId: 'progress',
        fromIndex: 1,
        toIndex: 0
      })
    )
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c3')

    const movedCard = screen.getByText('Polish CommandPalette fuzzy DP').closest('article')
    expect(movedCard).not.toBeNull()
    if (!movedCard) return

    fireEvent.keyDown(movedCard, { key: 'ArrowRight', altKey: true })
    expect(onMoveCard).toHaveBeenLastCalledWith(
      expect.objectContaining({
        cardId: 'c3',
        fromColumnId: 'progress',
        toColumnId: 'review'
      })
    )
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c3')
    const reviewSection = document.querySelector('section[data-column-id="review"]')
    expect(reviewSection?.getAttribute('data-wip')).toBe('exceeded')
  })

  it('mirrors horizontal Alt+Arrow movement under standalone dir="rtl"', () => {
    const onMoveCard = vi.fn()
    render(
      <KanbanBoard
        dir="rtl"
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        onMoveCard={onMoveCard}
      />
    )

    const card = screen.getByText('Ship virtualized DataGrid').closest('article')
    expect(card).not.toBeNull()
    if (!card) return

    card.focus()
    fireEvent.keyDown(card, { key: 'ArrowLeft', altKey: true })
    expect(onMoveCard).toHaveBeenLastCalledWith(
      expect.objectContaining({
        cardId: 'c2',
        fromColumnId: 'progress',
        toColumnId: 'review'
      })
    )
  })

  it('supports native HTML5 DnD into collapsed rails, rejects self-drop and external drags', () => {
    const onMoveCard = vi.fn()
    render(
      <KanbanBoard
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        defaultCollapsedColumnIds={['done']}
        onMoveCard={onMoveCard}
      />
    )

    const sourceCard = screen.getByText('Ship virtualized DataGrid').closest('article')
    const doneColumn = document.querySelector('section[data-column-id="done"]')
    expect(sourceCard).not.toBeNull()
    expect(doneColumn).not.toBeNull()
    if (!sourceCard || !doneColumn) return

    // Dropping card onto itself is a strict no-op (never teleports to bottom).
    const selfDt = createMockDataTransfer()
    fireEvent.dragStart(sourceCard, { dataTransfer: selfDt })
    fireEvent.dragOver(sourceCard, { dataTransfer: selfDt })
    fireEvent.drop(sourceCard, { dataTransfer: selfDt })
    fireEvent.dragEnd(sourceCard, { dataTransfer: selfDt })
    expect(onMoveCard).not.toHaveBeenCalled()

    // External non-kanban drag is ignored without mutating board.
    const externalDt = createMockDataTransfer()
    externalDt.setData('text/plain', 'external-text')
    fireEvent.dragOver(doneColumn, { dataTransfer: externalDt })
    fireEvent.drop(doneColumn, { dataTransfer: externalDt })
    expect(onMoveCard).not.toHaveBeenCalled()

    // Dropping into collapsed column moves cleanly and clears drop state.
    const dt = createMockDataTransfer()
    fireEvent.dragStart(sourceCard, { dataTransfer: dt })
    fireEvent.dragOver(doneColumn, { dataTransfer: dt })
    expect(doneColumn.getAttribute('data-drop-active')).toBe('true')
    fireEvent.drop(doneColumn, { dataTransfer: dt })
    fireEvent.dragEnd(sourceCard, { dataTransfer: dt })

    expect(onMoveCard).toHaveBeenCalledWith(
      expect.objectContaining({
        cardId: 'c2',
        fromColumnId: 'progress',
        toColumnId: 'done',
        toIndex: 0
      })
    )
    expect(doneColumn.getAttribute('data-drop-active')).toBeNull()
  })

  it('retains focus when collapsing and expanding columns via rail toggle buttons', () => {
    const onCollapsedChange = vi.fn()
    render(
      <KanbanBoard
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        onCollapsedColumnIdsChange={onCollapsedChange}
      />
    )

    const collapseBtn = screen.getByRole('button', {
      name: 'Collapse Backlog'
    })
    collapseBtn.focus()
    fireEvent.click(collapseBtn)
    expect(onCollapsedChange).toHaveBeenCalledWith(['backlog'])

    const expandBtn = screen.getByRole('button', { name: /Expand Backlog/ })
    expect(document.activeElement).toBe(expandBtn)
    expect(screen.queryByText('Audit dark contrast tokens')).toBeNull()

    fireEvent.click(expandBtn)
    expect(onCollapsedChange).toHaveBeenLastCalledWith([])
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Collapse Backlog' }))
    expect(screen.getByText('Audit dark contrast tokens')).toBeTruthy()
  })

  it('supports controlled cards + onCardsChange parity for create and delete, and focuses created/sibling cards', () => {
    render(<ControlledHarness />)

    const addHeaderBtn = screen.getByRole('button', {
      name: 'Add card to Done'
    })
    fireEvent.click(addHeaderBtn)

    const input = screen.getByPlaceholderText('Card title…')
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: 'Publish release notes' } })
    fireEvent.submit(input.closest('form') ?? input)

    const createdCard = screen.getByText('Publish release notes').closest('article')
    expect(createdCard).not.toBeNull()
    expect(document.activeElement).toBe(createdCard)

    // Delete first card in In Progress via menu and verify focus shifts to sibling card.
    const menuTrigger = screen.getByRole('button', {
      name: 'Actions for Ship virtualized DataGrid'
    })
    fireEvent.click(menuTrigger)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete card' }))

    expect(screen.queryByText('Ship virtualized DataGrid')).toBeNull()
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c3')
  })

  it('cancels inline composer on Escape returning focus and guards disabled/readOnly items', () => {
    const onCardClick = vi.fn()
    const readOnlyCols: readonly KanbanColumnData[] = [
      { id: 'locked', title: 'Locked', readOnly: true },
      { id: 'open', title: 'Open' }
    ]
    const cards: readonly KanbanCardData[] = [
      { id: 'd1', columnId: 'open', title: 'Disabled Task', disabled: true }
    ]

    render(<KanbanBoard columns={readOnlyCols} defaultCards={cards} onCardClick={onCardClick} />)

    expect(screen.queryByRole('button', { name: 'Add card to Locked' })).toBeNull()

    const disabledCard = screen.getByText('Disabled Task').closest('article')
    expect(disabledCard?.getAttribute('data-disabled')).toBe('true')
    expect(disabledCard?.getAttribute('aria-disabled')).toBeNull()
    expect(disabledCard?.getAttribute('tabindex')).toBe('-1')
    if (disabledCard) {
      fireEvent.click(disabledCard)
      fireEvent.keyDown(disabledCard, { key: 'Enter' })
    }
    expect(onCardClick).not.toHaveBeenCalled()

    const addBtn = screen.getByRole('button', { name: 'Add card to Open' })
    fireEvent.click(addBtn)
    const input = screen.getByPlaceholderText('Card title…')
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByPlaceholderText('Card title…')).toBeNull()
    expect(document.activeElement).toBe(addBtn)
  })

  it('filters cards live from toolbar search, clears on Escape/button with focus return, and preserves WIP status', () => {
    render(
      <KanbanBoard
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        filterCard={(card) => card.priority !== 'low'}
      />
    )

    expect(screen.queryByText('Verify TreeView RTL focus')).toBeNull()
    const reviewSection = document.querySelector('section[data-column-id="review"]')
    expect(reviewSection?.getAttribute('data-wip')).toBe('at-limit')

    const searchInput = screen.getByRole('searchbox', {
      name: 'Filter cards…'
    })
    fireEvent.change(searchInput, { target: { value: 'DataGrid' } })

    expect(screen.getByText('Ship virtualized DataGrid')).toBeTruthy()
    expect(screen.queryByText('Polish CommandPalette fuzzy DP')).toBeNull()

    const progressSection = document.querySelector('section[data-column-id="progress"]')
    expect(progressSection).not.toBeNull()
    if (progressSection) {
      expect(within(progressSection as HTMLElement).getByText('1/2')).toBeTruthy() // Why: narrowing Element to HTMLElement for testing-library within().
    }

    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }))
    expect(document.activeElement).toBe(searchInput)
    expect(screen.getByText('Polish CommandPalette fuzzy DP')).toBeTruthy()

    fireEvent.change(searchInput, { target: { value: 'DataGrid' } })
    fireEvent.keyDown(searchInput, { key: 'Escape' })
    expect((searchInput as HTMLInputElement).value).toBe('') // Why: asserting controlled searchbox clears cleanly on Escape.
  })

  it('ignores clicks on interactive renderCardFooter controls without triggering onCardClick', () => {
    const onCardClick = vi.fn()
    const onFooterAction = vi.fn()
    render(
      <KanbanBoard
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        onCardClick={onCardClick}
        renderCardFooter={(card) => (
          <button type="button" onClick={() => onFooterAction(card.id)}>
            Inspect {card.id}
          </button>
        )}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Inspect c1' }))
    expect(onFooterAction).toHaveBeenCalledWith('c1')
    expect(onCardClick).not.toHaveBeenCalled()
  })

  it('respects unstyled mode, custom classNames, visually-hidden live region, and live KumiProvider density', () => {
    const { rerender } = render(
      <KumiProvider density="compact">
        <KanbanBoard
          columns={COLUMNS}
          defaultCards={SAMPLE_CARDS}
          unstyled
          classNames={{ root: 'custom-board' }}
        />
      </KumiProvider>
    )

    const region = screen.getByRole('region', { name: 'Kanban board' })
    expect(region.className).toBe('custom-board')
    expect(region.getAttribute('data-kumi-scope')).toBeNull()
    expect(region.getAttribute('data-kumi-density')).toBe('compact')

    const status = screen.getByRole('status')
    expect(status.style.position).toBe('absolute')

    rerender(
      <KumiProvider density="comfortable">
        <KanbanBoard columns={COLUMNS} defaultCards={SAMPLE_CARDS} />
      </KumiProvider>
    )
    expect(region.getAttribute('data-kumi-density')).toBe('comfortable')
    expect(region.classList.contains('kumi-kanban')).toBe(true)
  })

  it('renders subtasks progress and commentCount meta pills on cards and custom renderColumnHeaderActions', () => {
    const onColumnAction = vi.fn()
    const { container } = render(
      <KanbanBoard
        columns={COLUMNS}
        defaultCards={[
          {
            id: 'k1',
            columnId: 'backlog',
            title: 'Ship work studio metadata',
            subtasks: { completed: 2, total: 5 },
            commentCount: 4
          },
          {
            id: 'k2',
            columnId: 'progress',
            title: 'Done checklist card',
            subtasks: { completed: 3, total: 3 },
            commentCount: 0
          }
        ]}
        renderColumnHeaderActions={(column) => (
          <button type="button" onClick={() => onColumnAction(column.id)}>
            Sort {column.title}
          </button>
        )}
      />
    )

    const subtasksPills = container.querySelectorAll('[data-slot="card-subtasks"]')
    expect(subtasksPills).toHaveLength(2)
    expect(subtasksPills[0]?.textContent).toContain('2/5')
    expect(subtasksPills[0]?.textContent).toContain('2 of 5 subtasks completed')
    expect(subtasksPills[0]?.getAttribute('data-complete')).toBeNull()
    expect(subtasksPills[0]?.getAttribute('aria-label')).toBeNull()
    expect(subtasksPills[0]?.getAttribute('title')).toBe('2 of 5 subtasks completed')

    expect(subtasksPills[1]?.textContent).toContain('3/3')
    expect(subtasksPills[1]?.getAttribute('data-complete')).toBe('true')

    const commentsPills = container.querySelectorAll('[data-slot="card-comments"]')
    expect(commentsPills).toHaveLength(1)
    expect(commentsPills[0]?.textContent).toContain('4')
    expect(commentsPills[0]?.textContent).toContain('4 comments')
    expect(commentsPills[0]?.getAttribute('aria-label')).toBeNull()
    expect(commentsPills[0]?.getAttribute('title')).toBe('4 comments')

    fireEvent.click(screen.getByRole('button', { name: 'Sort Backlog' }))
    expect(onColumnAction).toHaveBeenCalledWith('backlog')
  })

  it('renders 5-column boards and preserves assignee and metadata containers on crowded card footers', () => {
    const fiveColumns: readonly KanbanColumnData[] = [
      ...COLUMNS,
      { id: 'archived', title: 'Archived', color: '#94a3b8' }
    ]
    const { container } = render(
      <KanbanBoard
        columns={fiveColumns}
        density="compact"
        defaultCards={[
          {
            id: 'crowded-1',
            columnId: 'progress',
            identifier: 'ENG-201',
            title: 'Prevent assignee truncation on crowded cards',
            priority: 'urgent',
            assignee: 'Kenji Sato',
            subtasks: { completed: 2, total: 3 },
            commentCount: 2,
            dueDate: 'Dec 27',
            tags: [{ id: 'pts', label: '5pt' }]
          }
        ]}
      />
    )

    expect(container.querySelectorAll('section.kumi-kanban-column')).toHaveLength(5)
    const footerStart = container.querySelector('.kumi-kanban-card-footer-start')
    const footerEnd = container.querySelector('.kumi-kanban-card-footer-end')
    expect(footerStart?.textContent).toContain('Kenji Sato')
    expect(footerEnd?.textContent).toContain('2/3')
    expect(footerEnd?.textContent).toContain('2')
    expect(footerEnd?.textContent).toContain('Dec 27')
  })

  it('maintains roving tabIndex across cards with Arrow, Home, End, and fallback when active card disappears or collapses', () => {
    const cardsWithDisabledFirst: readonly KanbanCardData[] = [
      { id: 'd0', columnId: 'backlog', title: 'Disabled leading card', disabled: true },
      ...SAMPLE_CARDS,
      { id: 'c5', columnId: 'progress', title: 'Third progress task' }
    ]
    const { container } = render(
      <KanbanBoard columns={COLUMNS} defaultCards={cardsWithDisabledFirst} />
    )

    const getTabbableIds = () =>
      Array.from(container.querySelectorAll('article[data-slot="card"]'))
        .filter((el) => el.getAttribute('tabindex') === '0')
        .map((el) => el.getAttribute('data-card-id'))

    const getCardEl = (id: string) =>
      container.querySelector<HTMLElement>(`article[data-card-id="${id}"]`)

    // Initial roving tab stop skips disabled leading card and marks only 1 card tabbable.
    expect(getTabbableIds()).toEqual(['c1'])
    expect(getCardEl('d0')?.getAttribute('tabindex')).toBe('-1')
    expect(getCardEl('c2')?.getAttribute('tabindex')).toBe('-1')

    const c1 = getCardEl('c1')
    expect(c1).not.toBeNull()
    if (!c1) return
    c1.focus()

    // Horizontal ArrowRight jumps to In Progress column and updates roving tabIndex.
    fireEvent.keyDown(c1, { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c3')
    expect(getTabbableIds()).toEqual(['c3'])

    // ArrowUp / ArrowDown / Home / End navigate vertically within column and keep 1 tabbable card.
    const c3 = getCardEl('c3')
    expect(c3).not.toBeNull()
    if (!c3) return
    fireEvent.keyDown(c3, { key: 'ArrowUp' })
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c2')
    expect(getTabbableIds()).toEqual(['c2'])

    const c2 = getCardEl('c2')
    expect(c2).not.toBeNull()
    if (!c2) return
    fireEvent.keyDown(c2, { key: 'End' })
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c5')
    expect(getTabbableIds()).toEqual(['c5'])

    const c5 = getCardEl('c5')
    expect(c5).not.toBeNull()
    if (!c5) return
    fireEvent.keyDown(c5, { key: 'Home' })
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c2')
    expect(getTabbableIds()).toEqual(['c2'])

    // Ctrl+End / Ctrl+Home jump to board-wide extremes.
    fireEvent.keyDown(c2, { key: 'End', ctrlKey: true })
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c4')
    expect(getTabbableIds()).toEqual(['c4'])

    const c4 = getCardEl('c4')
    expect(c4).not.toBeNull()
    if (!c4) return
    fireEvent.keyDown(c4, { key: 'ArrowLeft' })
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c2')
    expect(getTabbableIds()).toEqual(['c2'])

    // Collapsing active card's column falls back to the first visible non-disabled card (c1, skipping d0).
    fireEvent.click(screen.getByRole('button', { name: 'Collapse In Progress' }))
    expect(getTabbableIds()).toEqual(['c1'])

    // Filtering out the active card falls back to the first remaining visible non-disabled card.
    const searchInput = screen.getByRole('searchbox', { name: 'Filter cards…' })
    fireEvent.change(searchInput, { target: { value: 'TreeView' } })
    expect(getTabbableIds()).toEqual(['c4'])
  })

  it('clears pendingFocusRef cleanly when a controlled column rejects expansion during keyboard move', () => {
    const onCollapsedChange = vi.fn()
    const { rerender } = render(
      <KanbanBoard
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        collapsedColumnIds={['review']}
        onCollapsedColumnIdsChange={onCollapsedChange}
      />
    )

    const card = screen.getByText('Ship virtualized DataGrid').closest('article')
    expect(card).not.toBeNull()
    if (!card) return

    card.focus()
    fireEvent.keyDown(card, { key: 'ArrowRight', altKey: true })

    // Host rejected expansion (collapsedColumnIds stays ['review']), so focus falls back to the collapsed rail.
    expect(onCollapsedChange).toHaveBeenCalledWith([])
    const expandReviewBtn = screen.getByRole('button', { name: /Expand In Review/ })
    expect(document.activeElement).toBe(expandReviewBtn)

    // Move focus elsewhere, then later expand the column externally: stale pendingFocusRef must NOT steal focus!
    const searchInput = screen.getByRole('searchbox', { name: 'Filter cards…' })
    searchInput.focus()
    expect(document.activeElement).toBe(searchInput)

    rerender(
      <KanbanBoard
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        collapsedColumnIds={[]}
        onCollapsedColumnIdsChange={onCollapsedChange}
      />
    )
    expect(document.activeElement).toBe(searchInput)
  })

  it('guards search Escape and inline composer Escape/Enter during CJK IME composition', () => {
    const onCreateCard = vi.fn()
    render(
      <KanbanBoard columns={COLUMNS} defaultCards={SAMPLE_CARDS} onCreateCard={onCreateCard} />
    )

    const searchInput = screen.getByRole('searchbox', { name: 'Filter cards…' })
    fireEvent.change(searchInput, { target: { value: 'DataGrid' } })

    // Safari-style compositionStart/End ref guard blocks Escape while composing.
    fireEvent.compositionStart(searchInput)
    fireEvent.keyDown(searchInput, { key: 'Escape' })
    expect((searchInput as HTMLInputElement).value).toBe('DataGrid') // Why: narrowing searchbox element to inspect input value.
    fireEvent.compositionEnd(searchInput)

    // Native keyCode 229 IME fallback also blocks Escape.
    fireEvent.keyDown(searchInput, { key: 'Escape', keyCode: 229 })
    expect((searchInput as HTMLInputElement).value).toBe('DataGrid') // Why: narrowing searchbox element to inspect input value.

    // Once composition ends, normal Escape clears the search filter.
    fireEvent.keyDown(searchInput, { key: 'Escape' })
    expect((searchInput as HTMLInputElement).value).toBe('') // Why: narrowing searchbox element to inspect input value.

    // Inline composer also guards Escape & Enter while composing.
    fireEvent.click(screen.getByRole('button', { name: 'Add card to Done' }))
    const composerInput = screen.getByPlaceholderText('Card title…')
    fireEvent.change(composerInput, { target: { value: '漢字タスク' } })
    fireEvent.compositionStart(composerInput)
    fireEvent.keyDown(composerInput, { key: 'Escape' })
    expect(screen.getByPlaceholderText('Card title…')).toBeTruthy()
    const enterEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true
    })
    composerInput.dispatchEvent(enterEvent)
    expect(enterEvent.defaultPrevented).toBe(true)
    expect(onCreateCard).not.toHaveBeenCalled()

    fireEvent.compositionEnd(composerInput)
    fireEvent.keyDown(composerInput, { key: 'Escape' })
    expect(screen.queryByPlaceholderText('Card title…')).toBeNull()
  })

  it('emits data-slot attributes on every KanbanSlot root element', () => {
    const { container } = render(<KanbanBoard columns={COLUMNS} defaultCards={SAMPLE_CARDS} />)

    // Open composer in Backlog so composer slot is mounted alongside emptyColumn (Done).
    fireEvent.click(screen.getByRole('button', { name: 'Add card to Backlog' }))

    const expectedSlots = [
      'root',
      'toolbar',
      'search-input',
      'board',
      'column',
      'column-header',
      'column-body',
      'column-footer',
      'card',
      'composer',
      'empty-column'
    ]
    for (const slot of expectedSlots) {
      expect(container.querySelector(`[data-slot="${slot}"]`)).not.toBeNull()
    }
  })

  it('propagates standalone dir="rtl" via DirectionAdapter to portaled menus and detects inherited DOM & adapter RTL', () => {
    // 1. Standalone dir="rtl" wraps in DirectionAdapter so portaled dropdown menu inherits dir="rtl".
    const { unmount } = render(
      <KanbanBoard dir="rtl" columns={COLUMNS} defaultCards={SAMPLE_CARDS} />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Ship virtualized DataGrid' }))
    const standaloneMenuItem = screen.getByRole('menuitem', { name: 'Delete card' })
    expect(standaloneMenuItem.closest('[dir="rtl"]')).not.toBeNull()
    unmount()

    // 2. Inherited DOM <div dir="rtl"> flips arrow navigation & portals dir="rtl" without forcing dir="ltr" on root.
    const onMoveCard = vi.fn()
    const { container, unmount: unmountInherited } = render(
      <div dir="rtl">
        <KanbanBoard columns={COLUMNS} defaultCards={SAMPLE_CARDS} onMoveCard={onMoveCard} />
      </div>
    )
    const rootEl = container.querySelector('[data-slot="root"]')
    expect(rootEl?.getAttribute('dir')).toBeNull()

    const c2 = screen.getByText('Ship virtualized DataGrid').closest('article')
    expect(c2).not.toBeNull()
    if (!c2) return
    c2.focus()

    // In RTL, plain ArrowLeft moves visually left into the next logical column (review -> c4).
    fireEvent.keyDown(c2, { key: 'ArrowLeft' })
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c4')

    // In RTL, plain ArrowRight moves visually right back to progress -> c2.
    const c4 = screen.getByText('Verify TreeView RTL focus').closest('article')
    expect(c4).not.toBeNull()
    if (!c4) return
    fireEvent.keyDown(c4, { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c2')

    // In RTL, Alt+ArrowLeft moves card into next logical column (review).
    fireEvent.keyDown(c2, { key: 'Alt', altKey: true })
    fireEvent.keyDown(c2, { key: 'ArrowLeft', altKey: true })
    expect(onMoveCard).toHaveBeenCalledWith(
      expect.objectContaining({
        cardId: 'c2',
        fromColumnId: 'progress',
        toColumnId: 'review'
      })
    )

    // Portaled card menu also inherits dir="rtl" from the detected DOM ancestor.
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Audit dark contrast tokens' }))
    const inheritedMenuItem = screen.getByRole('menuitem', { name: 'Delete card' })
    expect(inheritedMenuItem.closest('[dir="rtl"]')).not.toBeNull()
    unmountInherited()

    // 3. Inherited DirectionAdapter RTL flips horizontal arrow navigation too.
    render(
      <DirectionAdapter direction="rtl">
        <KanbanBoard columns={COLUMNS} defaultCards={SAMPLE_CARDS} />
      </DirectionAdapter>
    )
    const backlogCard = screen.getByText('Audit dark contrast tokens').closest('article')
    expect(backlogCard).not.toBeNull()
    if (!backlogCard) return
    backlogCard.focus()
    fireEvent.keyDown(backlogCard, { key: 'ArrowLeft' })
    expect(document.activeElement?.getAttribute('data-card-id')).toBe('c2')
  })

  it('uses valid WAI-ARIA attributes on selected/disabled article cards and role-less metadata badges', () => {
    const { container } = render(
      <KanbanBoard
        columns={COLUMNS}
        defaultSelectedCardId="c1"
        defaultCards={[
          {
            id: 'c1',
            columnId: 'backlog',
            title: 'Selected card',
            subtasks: { completed: 1, total: 2 },
            commentCount: 3
          },
          {
            id: 'c2',
            columnId: 'backlog',
            title: 'Disabled card',
            disabled: true
          }
        ]}
      />
    )

    const selectedCard = container.querySelector('article[data-card-id="c1"]')
    expect(selectedCard?.getAttribute('data-selected')).toBe('true')
    expect(selectedCard?.getAttribute('aria-current')).toBeNull()
    expect(selectedCard?.getAttribute('aria-disabled')).toBeNull()

    const disabledCard = container.querySelector('article[data-card-id="c2"]')
    expect(disabledCard?.getAttribute('data-disabled')).toBe('true')
    expect(disabledCard?.getAttribute('aria-disabled')).toBeNull()
    expect(disabledCard?.getAttribute('aria-current')).toBeNull()

    // Neither subtasks nor comments role-less spans expose invalid aria-label.
    const subtasks = container.querySelector('[data-slot="card-subtasks"]')
    const comments = container.querySelector('[data-slot="card-comments"]')
    expect(subtasks?.getAttribute('aria-label')).toBeNull()
    expect(subtasks?.getAttribute('title')).toBe('1 of 2 subtasks completed')
    expect(subtasks?.querySelector('span[aria-hidden="true"]')?.textContent).toBe('1/2')
    expect(subtasks?.textContent).toContain('1 of 2 subtasks completed')
    expect(comments?.getAttribute('aria-label')).toBeNull()
    expect(comments?.getAttribute('title')).toBe('3 comments')
    expect(comments?.querySelector('span[aria-hidden="true"]')?.textContent).toBe('3')
    expect(comments?.textContent).toContain('3 comments')
  })

  it('supports custom renderCard with full KanbanCardRenderContext, selection, and stable callback refs', () => {
    const observedContexts: KanbanCardRenderContext[] = []
    const rootRefSpy = vi.fn()
    const onCardClick = vi.fn()

    const { container } = render(
      <KanbanBoard
        ref={rootRefSpy}
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        onCardClick={onCardClick}
        renderCard={(card, ctx) => {
          if (card.id === 'c2') {
            observedContexts.push(ctx)
          }
          return (
            <div data-testid={`custom-${card.id}`}>
              <span>{card.title}</span>
              <span>
                {ctx.column.id}:{ctx.index}/{ctx.totalInColumn}:
                {ctx.isSelected ? 'selected' : 'idle'}:{ctx.isDragging ? 'drag' : 'rest'}
              </span>
            </div>
          )
        }}
      />
    )

    const c2Article = container.querySelector('article[data-card-id="c2"]')
    expect(c2Article?.getAttribute('aria-label')).toBe('Ship virtualized DataGrid')
    expect(c2Article?.getAttribute('aria-labelledby')).toBeNull()
    expect(screen.getByTestId('custom-c2').textContent).toContain('progress:0/2:idle:rest')

    // Clicking custom card selects it and updates renderCard context without thrashing root callback ref.
    expect(rootRefSpy).toHaveBeenCalledTimes(1)
    if (c2Article) {
      fireEvent.click(c2Article)
    }
    expect(onCardClick).toHaveBeenCalledWith(expect.objectContaining({ id: 'c2' }))
    expect(screen.getByTestId('custom-c2').textContent).toContain('progress:0/2:selected:rest')
    expect(c2Article?.getAttribute('tabindex')).toBe('0')
    expect(rootRefSpy).toHaveBeenCalledTimes(1)
    expect(observedContexts.at(-1)).toMatchObject({
      column: expect.objectContaining({ id: 'progress' }),
      isSelected: true,
      isDragging: false,
      index: 0,
      totalInColumn: 2
    })
  })
})

function ControlledAccordionHarness({
  initialExpanded = []
}: {
  readonly initialExpanded?: readonly string[]
}) {
  const [expanded, setExpanded] = useState<readonly string[]>(initialExpanded)
  return (
    <KanbanBoard
      layout="accordion"
      columns={COLUMNS}
      defaultCards={SAMPLE_CARDS}
      expandedColumnIds={expanded}
      onExpandedColumnIdsChange={setExpanded}
    />
  )
}

describe('KanbanBoard layout="accordion"', () => {
  it('starts collapsed by default, toggles via click and Enter/Space with aria-expanded & aria-controls, and supports header arrow navigation', () => {
    const layout: KanbanLayout = 'accordion'
    const onExpandedChange = vi.fn()
    const colsWithUncolored: readonly KanbanColumnData[] = [
      ...COLUMNS,
      { id: 'triage', title: 'Triage' }
    ]

    const { container } = render(
      <KanbanBoard
        layout={layout}
        columns={colsWithUncolored}
        defaultCards={SAMPLE_CARDS}
        onExpandedColumnIdsChange={onExpandedChange}
      />
    )

    const region = screen.getByRole('region', { name: 'Kanban board' })
    expect(region.getAttribute('data-layout')).toBe('accordion')
    expect(region.getAttribute('data-kumi-scope')).toBe('')
    // Toolbar is omitted by default in narrow-sidebar accordion layout.
    expect(container.querySelector('[data-slot="toolbar"]')).toBeNull()

    // All groups start collapsed with zero expanded panels and no dangling aria-controls.
    expect(container.querySelectorAll('[data-slot="accordion-panel"]')).toHaveLength(0)
    expect(screen.queryByText('Audit dark contrast tokens')).toBeNull()

    const backlogBtn = screen.getByRole('button', { name: /Backlog/ })
    const progressBtn = screen.getByRole('button', { name: /In Progress/ })
    const triageBtn = screen.getByRole('button', { name: /Triage/ })

    expect(backlogBtn.getAttribute('aria-expanded')).toBe('false')
    expect(backlogBtn.getAttribute('aria-controls')).toBeNull()
    expect(progressBtn.getAttribute('aria-expanded')).toBe('false')

    // Status dot uses column.color when supplied and leaves fallback var(--kumi-fg-muted) in CSS when omitted.
    const backlogDot = backlogBtn.querySelector<HTMLElement>('.kumi-kanban-accordion-dot')
    const triageDot = triageBtn.querySelector<HTMLElement>('.kumi-kanban-accordion-dot')
    expect(backlogDot?.style.getPropertyValue('--_kumi-col-dot')).toBe('#64748b')
    expect(triageDot?.style.getPropertyValue('--_kumi-col-dot')).toBe('')

    // Click expands Backlog and wires aria-controls to mounted accordion-panel.
    fireEvent.click(backlogBtn)
    expect(onExpandedChange).toHaveBeenLastCalledWith(['backlog'])
    expect(backlogBtn.getAttribute('aria-expanded')).toBe('true')
    const panelId = backlogBtn.getAttribute('aria-controls')
    expect(panelId).not.toBeNull()
    const panel = panelId ? document.getElementById(panelId) : null
    expect(panel?.getAttribute('data-slot')).toBe('accordion-panel')
    expect(screen.getByText('Audit dark contrast tokens')).toBeTruthy()

    const backlogChevron = container.querySelector(
      'section[data-column-id="backlog"] .kumi-kanban-accordion-chevron'
    )
    expect(backlogChevron?.getAttribute('data-expanded')).toBe('true')

    // Click again collapses Backlog cleanly.
    fireEvent.click(backlogBtn)
    expect(onExpandedChange).toHaveBeenLastCalledWith([])
    expect(backlogBtn.getAttribute('aria-expanded')).toBe('false')
    expect(backlogBtn.getAttribute('aria-controls')).toBeNull()
    expect(backlogChevron?.getAttribute('data-expanded')).toBe('false')
    expect(screen.queryByText('Audit dark contrast tokens')).toBeNull()

    // Keyboard Enter and Space toggle expand/collapse on focused header trigger.
    backlogBtn.focus()
    fireEvent.keyDown(backlogBtn, { key: 'Enter' })
    expect(backlogBtn.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(backlogBtn, { key: ' ' })
    expect(backlogBtn.getAttribute('aria-expanded')).toBe('false')

    // ArrowDown / ArrowUp / End / Home move focus across accordion status headers.
    fireEvent.keyDown(backlogBtn, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(progressBtn)
    fireEvent.keyDown(progressBtn, { key: 'End' })
    expect(document.activeElement).toBe(triageBtn)
    fireEvent.keyDown(triageBtn, { key: 'Home' })
    expect(document.activeElement).toBe(backlogBtn)
    fireEvent.keyDown(backlogBtn, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(triageBtn)
  })

  it('supports defaultExpandedColumnIds, inline empty label, and controlled expandedColumnIds', () => {
    const { unmount } = render(
      <KanbanBoard
        layout="accordion"
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        defaultExpandedColumnIds={['done']}
      />
    )

    const doneBtn = screen.getByRole('button', { name: /Done/ })
    expect(doneBtn.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('No cards')).toBeTruthy()
    unmount()

    // Controlled harness updates cleanly on click.
    const { unmount: unmountHarness } = render(
      <ControlledAccordionHarness initialExpanded={['progress']} />
    )
    const progressBtn = screen.getByRole('button', { name: /In Progress/ })
    const reviewBtn = screen.getByRole('button', { name: /In Review/ })
    expect(progressBtn.getAttribute('aria-expanded')).toBe('true')
    expect(reviewBtn.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('Ship virtualized DataGrid')).toBeTruthy()

    fireEvent.click(reviewBtn)
    expect(reviewBtn.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Verify TreeView RTL focus')).toBeTruthy()

    fireEvent.click(progressBtn)
    expect(progressBtn.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Ship virtualized DataGrid')).toBeNull()
    unmountHarness()

    // Controlled expandedColumnIds without updating parent never mutates internal state.
    const onExpandedChange = vi.fn()
    render(
      <KanbanBoard
        layout="accordion"
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        expandedColumnIds={['backlog']}
        onExpandedColumnIdsChange={onExpandedChange}
      />
    )
    const controlledReviewBtn = screen.getByRole('button', { name: /In Review/ })
    fireEvent.click(controlledReviewBtn)
    expect(onExpandedChange).toHaveBeenCalledWith(['backlog', 'review'])
    expect(controlledReviewBtn.getAttribute('aria-expanded')).toBe('false')
  })

  it('renders compact card metadata, fires onCardClick, supports roving vertical navigation, and honors custom renderCard', () => {
    const onCardClick = vi.fn()
    const cardsWithDisabled: readonly KanbanCardData[] = [
      ...SAMPLE_CARDS,
      {
        id: 'c5',
        columnId: 'backlog',
        title: 'Locked backlog item',
        disabled: true
      }
    ]

    const { container, unmount } = render(
      <KanbanBoard
        layout="accordion"
        columns={COLUMNS}
        defaultCards={cardsWithDisabled}
        defaultExpandedColumnIds={['backlog', 'progress']}
        onCardClick={onCardClick}
      />
    )

    const panels = container.querySelectorAll('[data-slot="accordion-panel"]')
    expect(panels).toHaveLength(2)

    // Metadata: title, identifier, priority dot img, assignee, tags, dueDate.
    expect(screen.getByText('Ship virtualized DataGrid')).toBeTruthy()
    expect(screen.getByText('KUMI-102')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Urgent' })).toBeTruthy()
    expect(screen.getByText('Kenji Sato')).toBeTruthy()
    expect(screen.getByText('Editors')).toBeTruthy()
    expect(screen.getByText('Dec 24')).toBeTruthy()

    // Clicking enabled card selects it and fires onCardClick.
    const c2Article = container.querySelector<HTMLElement>('article[data-card-id="c2"]')
    expect(c2Article).not.toBeNull()
    if (!c2Article) return
    fireEvent.click(c2Article)
    expect(onCardClick).toHaveBeenCalledWith(expect.objectContaining({ id: 'c2' }))
    expect(c2Article.getAttribute('data-selected')).toBe('true')

    // Disabled card ignores click and Enter.
    const disabledCard = container.querySelector<HTMLElement>('article[data-card-id="c5"]')
    expect(disabledCard).not.toBeNull()
    if (disabledCard) {
      fireEvent.click(disabledCard)
      fireEvent.keyDown(disabledCard, { key: 'Enter' })
    }
    expect(onCardClick).toHaveBeenCalledTimes(1)

    // Roving tabIndex + vertical ArrowDown/ArrowUp across expanded groups (skipping disabled c5).
    const c1Article = container.querySelector<HTMLElement>('article[data-card-id="c1"]')
    expect(c1Article).not.toBeNull()
    if (c1Article) {
      c1Article.focus()
      fireEvent.keyDown(c1Article, { key: 'ArrowDown' })
      expect(document.activeElement?.getAttribute('data-card-id')).toBe('c2')
      fireEvent.keyDown(c2Article, { key: 'ArrowUp' })
      expect(document.activeElement?.getAttribute('data-card-id')).toBe('c1')
    }
    unmount()

    // Custom renderCard inside expanded accordion panel.
    const observedContexts: KanbanCardRenderContext[] = []
    render(
      <KanbanBoard
        layout="accordion"
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        defaultExpandedColumnIds={['progress']}
        onCardClick={onCardClick}
        renderCard={(card, ctx) => {
          observedContexts.push(ctx)
          return (
            <div data-testid={`acc-custom-${card.id}`}>
              {card.title} ({ctx.index + 1}/{ctx.totalInColumn})
            </div>
          )
        }}
      />
    )
    expect(screen.getByTestId('acc-custom-c2').textContent).toBe('Ship virtualized DataGrid (1/2)')
    expect(screen.getByTestId('acc-custom-c3').textContent).toBe(
      'Polish CommandPalette fuzzy DP (2/2)'
    )
    expect(observedContexts[0]?.column.id).toBe('progress')
  })

  it('supports onCreateCard quick-add in accordion header and hides + when omitted or read-only', () => {
    // Without onCreateCard/onCardsChange (controlled or uncontrolled), accordion omits + buttons by default.
    const { unmount } = render(
      <KanbanBoard layout="accordion" columns={COLUMNS} defaultCards={SAMPLE_CARDS} />
    )
    expect(screen.queryByRole('button', { name: 'Add card to Backlog' })).toBeNull()
    unmount()

    // Controlled read-only accordion without onCreateCard/onCardsChange also omits + buttons.
    const { unmount: unmountControlled } = render(
      <KanbanBoard layout="accordion" columns={COLUMNS} cards={SAMPLE_CARDS} />
    )
    expect(screen.queryByRole('button', { name: 'Add card to Backlog' })).toBeNull()
    unmountControlled()

    // With onCreateCard provided, clicking + expands the collapsed group, focuses composer, and creates card.
    const onCreateCard = vi.fn()
    const colsWithReadOnly: readonly KanbanColumnData[] = [
      { id: 'backlog', title: 'Backlog', color: '#64748b' },
      { id: 'locked', title: 'Locked', readOnly: true }
    ]
    render(
      <KanbanBoard
        layout="accordion"
        columns={colsWithReadOnly}
        defaultCards={SAMPLE_CARDS}
        onCreateCard={onCreateCard}
      />
    )

    expect(screen.queryByRole('button', { name: 'Add card to Locked' })).toBeNull()

    const addBacklogBtn = screen.getByRole('button', { name: 'Add card to Backlog' })
    const backlogBtn = screen.getByRole('button', { name: /^Backlog\b/ })
    expect(backlogBtn.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(addBacklogBtn)
    expect(backlogBtn.getAttribute('aria-expanded')).toBe('true')
    const input = screen.getByPlaceholderText('Card title…')
    expect(document.activeElement).toBe(input)

    fireEvent.change(input, { target: { value: 'Draft sidebar checklist' } })
    fireEvent.submit(input.closest('form') ?? input)

    expect(onCreateCard).toHaveBeenCalledWith(
      expect.objectContaining({
        columnId: 'backlog',
        title: 'Draft sidebar checklist'
      })
    )
    expect(screen.getByText('Draft sidebar checklist')).toBeTruthy()

    // Opening composer and pressing Escape closes composer and returns focus to + button.
    fireEvent.click(addBacklogBtn)
    const cancelInput = screen.getByPlaceholderText('Card title…')
    fireEvent.keyDown(cancelInput, { key: 'Escape' })
    expect(screen.queryByPlaceholderText('Card title…')).toBeNull()
    expect(document.activeElement).toBe(addBacklogBtn)
  })

  it('supports unstyled, density="compact", optional toolbar search, and RTL in accordion layout', () => {
    // 1. unstyled + custom classNames + compact density via KumiProvider
    const { container, unmount } = render(
      <KumiProvider density="compact">
        <KanbanBoard
          layout="accordion"
          columns={COLUMNS}
          defaultCards={SAMPLE_CARDS}
          defaultExpandedColumnIds={['backlog', 'done']}
          unstyled
          classNames={{
            root: 'acc-root',
            board: 'acc-board',
            column: 'acc-group',
            columnHeader: 'acc-header',
            accordionPanel: 'acc-panel',
            card: 'acc-card',
            emptyColumn: 'acc-empty'
          }}
        />
      </KumiProvider>
    )

    const root = screen.getByRole('region', { name: 'Kanban board' })
    expect(root.className).toBe('acc-root')
    expect(root.getAttribute('data-kumi-scope')).toBeNull()
    expect(root.getAttribute('data-kumi-density')).toBe('compact')
    expect(root.getAttribute('data-layout')).toBe('accordion')
    expect(container.querySelector('[data-slot="board"]')?.className).toBe('acc-board')
    expect(container.querySelector('[data-slot="column"]')?.className).toBe('acc-group')
    expect(container.querySelector('[data-slot="column-header"]')?.className).toBe('acc-header')
    expect(container.querySelector('[data-slot="accordion-panel"]')?.className).toBe('acc-panel')
    expect(container.querySelector('[data-slot="card"]')?.className).toBe('acc-card')
    expect(container.querySelector('[data-slot="empty-column"]')?.className).toBe('acc-empty')
    // Zero kumi-* classes anywhere in unstyled accordion DOM.
    expect(container.querySelector('[class*="kumi-kanban"]')).toBeNull()
    unmount()

    // 2. RTL (standalone dir="rtl") + density="compact" + optional toolbar filtering
    const { container: rtlContainer, unmount: unmountRtl } = render(
      <KanbanBoard
        layout="accordion"
        dir="rtl"
        density="compact"
        toolbar
        columns={COLUMNS}
        defaultCards={SAMPLE_CARDS}
        defaultExpandedColumnIds={['progress']}
      />
    )

    const rtlRoot = screen.getByRole('region', { name: 'Kanban board' })
    expect(rtlRoot.getAttribute('dir')).toBe('rtl')
    expect(rtlRoot.getAttribute('data-kumi-density')).toBe('compact')
    const chevrons = rtlContainer.querySelectorAll('.kumi-kanban-accordion-chevron')
    expect(chevrons.length).toBe(4)
    for (const chevron of chevrons) {
      expect(chevron.getAttribute('data-dir')).toBe('rtl')
    }
    const progressChevron = rtlContainer.querySelector(
      'section[data-column-id="progress"] .kumi-kanban-accordion-chevron'
    )
    expect(progressChevron?.getAttribute('data-expanded')).toBe('true')

    // Portaled card menu inside RTL accordion inherits dir="rtl".
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Ship virtualized DataGrid' }))
    const rtlMenuItem = screen.getByRole('menuitem', { name: 'Delete card' })
    expect(rtlMenuItem.closest('[dir="rtl"]')).not.toBeNull()

    // Optional toolbar search filters accordion panel cards cleanly.
    const searchInput = screen.getByRole('searchbox', { name: 'Filter cards…' })
    fireEvent.change(searchInput, { target: { value: 'DataGrid' } })
    expect(screen.getByText('Ship virtualized DataGrid')).toBeTruthy()
    expect(screen.queryByText('Polish CommandPalette fuzzy DP')).toBeNull()
    unmountRtl()

    // 3. Inherited DirectionAdapter RTL propagates data-dir="rtl" to accordion chevrons.
    const { container: adapterRtlContainer } = render(
      <DirectionAdapter direction="rtl">
        <KanbanBoard layout="accordion" columns={COLUMNS} defaultCards={SAMPLE_CARDS} />
      </DirectionAdapter>
    )
    const adapterChevron = adapterRtlContainer.querySelector('.kumi-kanban-accordion-chevron')
    expect(adapterChevron?.getAttribute('data-dir')).toBe('rtl')
  })
})
