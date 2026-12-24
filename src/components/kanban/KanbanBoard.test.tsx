// Unit and interaction tests for @jeryfan/kumi/kanban (KanbanBoard & pure kanbanUtils).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  computeDropTargetIndex,
  filterKanbanCards,
  getWipStatus,
  KanbanBoard,
  moveKanbanCard,
  type KanbanCardData,
  type KanbanColumnData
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
    expect(disabledCard?.getAttribute('aria-disabled')).toBe('true')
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
    expect(subtasksPills[0]?.getAttribute('data-complete')).toBeNull()
    expect(subtasksPills[0]?.getAttribute('aria-label')).toBe('2 of 5 subtasks completed')

    expect(subtasksPills[1]?.textContent).toContain('3/3')
    expect(subtasksPills[1]?.getAttribute('data-complete')).toBe('true')

    const commentsPills = container.querySelectorAll('[data-slot="card-comments"]')
    expect(commentsPills).toHaveLength(1)
    expect(commentsPills[0]?.textContent).toContain('4')
    expect(commentsPills[0]?.getAttribute('aria-label')).toBe('4 comments')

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
})
