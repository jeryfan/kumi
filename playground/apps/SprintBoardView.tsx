// Sprint Board view powered by @jeryfan/kumi/kanban for the Knowledge Browser workspace (playground-only).
import {
  KanbanBoard,
  moveKanbanCard,
  type KanbanCardCreateEvent,
  type KanbanCardData,
  type KanbanCardMoveEvent,
  type KanbanColumnData,
  type KanbanMenuItem,
  type KanbanPriority
} from '@jeryfan/kumi/kanban'
import { FileText } from 'lucide-react'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'

interface SprintCardMeta {
  readonly linkedFileId?: string
  readonly linkedLabel?: string
}

export interface SprintBoardViewProps {
  readonly onOpenFileId: (fileId: string) => void
}

type PriorityFilter = 'all' | KanbanPriority

const SPRINT_COLUMNS: readonly KanbanColumnData[] = [
  { id: 'backlog', title: 'Backlog', color: '#64748b' },
  { id: 'in-progress', title: 'In Progress', color: '#3b82f6', wipLimit: 3 },
  { id: 'in-review', title: 'In Review', color: '#f59e0b', wipLimit: 2 },
  { id: 'done', title: 'Done', color: '#10b981' }
]

const INITIAL_SPRINT_CARDS: readonly KanbanCardData<SprintCardMeta>[] = [
  {
    id: 'sprint-201',
    columnId: 'backlog',
    identifier: 'KUMI-201',
    title: 'Publish zero-peer bundle budgets',
    description: 'Automate tree-shake checks across all subpaths in CI.',
    priority: 'medium',
    assignee: 'Maya Lin',
    dueDate: 'Dec 29',
    tags: [{ id: 'perf', label: 'Perf', color: '#0ea5e9' }],
    data: { linkedFileId: 'file-bundle-budgets', linkedLabel: 'Budget' }
  },
  {
    id: 'sprint-202',
    columnId: 'backlog',
    identifier: 'KUMI-202',
    title: 'Add RTL logical offset checks for split gutters',
    description: 'Ensure drag handles mirror direction cleanly under dir="rtl".',
    priority: 'low',
    assignee: 'Devon Park',
    dueDate: 'Jan 04',
    tags: [{ id: 'a11y', label: 'RTL', color: '#8b5cf6' }]
  },
  {
    id: 'sprint-203',
    columnId: 'backlog',
    identifier: 'KUMI-203',
    title: 'Finalize Q2 architecture RFC review',
    description: 'Align viewer plugin isolation and worker packaging notes.',
    priority: 'high',
    assignee: 'Elena Rostova',
    dueDate: 'Dec 28',
    tags: [{ id: 'docs', label: 'RFC', color: '#6366f1' }],
    data: { linkedFileId: 'file-kumi-spec', linkedLabel: 'Spec PDF' }
  },
  {
    id: 'sprint-204',
    columnId: 'in-progress',
    identifier: 'KUMI-204',
    title: 'Harden SVG sanitizer allowlist rules',
    description: 'Strip foreignObject payloads and validate xlink targets.',
    priority: 'urgent',
    assignee: 'Kenji Sato',
    dueDate: 'Dec 22',
    overdue: true,
    tags: [
      { id: 'sec', label: 'Security', color: '#ef4444' },
      { id: 'viewers', label: 'Viewers', color: '#f59e0b' }
    ],
    data: { linkedFileId: 'file-design-spec', linkedLabel: 'Design Spec' }
  },
  {
    id: 'sprint-205',
    columnId: 'in-progress',
    identifier: 'KUMI-205',
    title: 'Variable-height row virtualization for DataGrid',
    description: 'Track ResizeObserver measurements for expanded detail panels.',
    priority: 'high',
    assignee: 'Maya Lin',
    dueDate: 'Dec 25',
    tags: [{ id: 'editors', label: 'Editors', color: '#3b82f6' }],
    data: { linkedFileId: 'file-analysis-ipynb', linkedLabel: 'Benchmarks' }
  },
  {
    id: 'sprint-206',
    columnId: 'in-progress',
    identifier: 'KUMI-206',
    title: 'Multi-page fuzzy scoring for CommandPalette',
    description: 'Rank subsequence word-boundary hits with live side preview.',
    priority: 'high',
    assignee: 'Sora Takahashi',
    dueDate: 'Dec 26',
    tags: [{ id: 'shell', label: 'Shell', color: '#14b8a6' }]
  },
  {
    id: 'sprint-207',
    columnId: 'in-review',
    identifier: 'KUMI-207',
    title: 'Non-modal anchored context menus in TreeView',
    description: 'Eliminate outside-click lockout on rapid A-to-B right clicks.',
    priority: 'high',
    assignee: 'Devon Park',
    dueDate: 'Dec 24',
    tags: [{ id: 'shell', label: 'Shell', color: '#14b8a6' }],
    data: { linkedFileId: 'file-system-flow', linkedLabel: 'Flow' }
  },
  {
    id: 'sprint-208',
    columnId: 'in-review',
    identifier: 'KUMI-208',
    title: 'Dark elevation surface polish across workbenches',
    description: 'Balance hairline contrast and top-edge specular depth.',
    priority: 'medium',
    assignee: 'Elena Rostova',
    dueDate: 'Dec 25',
    tags: [{ id: 'design', label: 'Theme', color: '#ec4899' }],
    data: { linkedFileId: 'file-product-roadmap', linkedLabel: 'Roadmap' }
  },
  {
    id: 'sprint-209',
    columnId: 'done',
    identifier: 'KUMI-209',
    title: 'Ship Coze-grade infinite WorkflowCanvas',
    description: 'Bezier ports, minimap, auto-layout, and live execution trace.',
    priority: 'high',
    assignee: 'Kenji Sato',
    dueDate: 'Dec 20',
    tags: [{ id: 'editors', label: 'Editors', color: '#3b82f6' }]
  },
  {
    id: 'sprint-210',
    columnId: 'done',
    identifier: 'KUMI-210',
    title: 'Ship AgentThread, ReasoningBlock & ToolCallCard',
    description: 'Streaming transcript, tool inspection, and attachment composer.',
    priority: 'medium',
    assignee: 'Sora Takahashi',
    dueDate: 'Dec 21',
    tags: [{ id: 'ai', label: 'AI', color: '#8b5cf6' }]
  },
  {
    id: 'sprint-211',
    columnId: 'done',
    identifier: 'KUMI-211',
    title: 'Upgrade multi-sandbox verify-pack matrix',
    description: 'Validate Node16, NodeNext, Bundler, and zero-peer subpaths.',
    priority: 'low',
    assignee: 'Maya Lin',
    dueDate: 'Dec 19',
    tags: [{ id: 'infra', label: 'Infra', color: '#10b981' }]
  }
]

const PRIORITY_FILTERS: readonly { readonly id: PriorityFilter; readonly label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'urgent', label: 'Urgent' },
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'low', label: 'Low' }
]

export function SprintBoardView({ onOpenFileId }: SprintBoardViewProps): ReactNode {
  const [cards, setCards] =
    useState<readonly KanbanCardData<SprintCardMeta>[]>(INITIAL_SPRINT_CARDS)
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all')
  const nextIssueNumRef = useRef(212)

  const filterCard = useCallback(
    (card: KanbanCardData<SprintCardMeta>) =>
      priorityFilter === 'all' || card.priority === priorityFilter,
    [priorityFilter]
  )

  const handleMoveCard = useCallback((event: KanbanCardMoveEvent<SprintCardMeta>) => {
    setCards((prev) => moveKanbanCard(prev, event.cardId, event.toColumnId, event.toIndex).cards)
  }, [])

  const handleCreateCard = useCallback(
    (event: KanbanCardCreateEvent) => {
      const issueNum = nextIssueNumRef.current
      nextIssueNumRef.current += 1
      const created: KanbanCardData<SprintCardMeta> = {
        id: event.generatedId,
        columnId: event.columnId,
        identifier: `KUMI-${issueNum}`,
        title: event.title,
        priority: priorityFilter === 'all' ? 'medium' : priorityFilter,
        assignee: 'Elena Rostova'
      }
      setCards((prev) => [...prev, created])
    },
    [priorityFilter]
  )

  const handleDeleteCard = useCallback((card: KanbanCardData<SprintCardMeta>) => {
    setCards((prev) => prev.filter((item) => item.id !== card.id))
  }, [])

  const getCardMenuItems = useCallback(
    (card: KanbanCardData<SprintCardMeta>): readonly KanbanMenuItem[] => {
      const linkedFileId = card.data?.linkedFileId
      if (!linkedFileId) return []
      return [
        {
          id: `open-doc-${card.id}`,
          label: `Open ${card.data?.linkedLabel ?? 'linked doc'}`,
          icon: <FileText size={13} />,
          onSelect: () => onOpenFileId(linkedFileId)
        }
      ]
    },
    [onOpenFileId]
  )

  const renderCardFooter = useCallback(
    (card: KanbanCardData<SprintCardMeta>): ReactNode => {
      const linkedFileId = card.data?.linkedFileId
      if (!linkedFileId) return null
      return (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onOpenFileId(linkedFileId)
          }}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-kumi-fg-muted transition-colors hover:border-kumi-ring/50 hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/60"
        >
          <FileText size={10} aria-hidden="true" />
          <span>{card.data?.linkedLabel ?? 'Doc'}</span>
        </button>
      )
    },
    [onOpenFileId]
  )

  const toolbarEnd = useMemo(
    () => (
      <div className="inline-flex items-center gap-1" role="group" aria-label="Filter by priority">
        {PRIORITY_FILTERS.map((item) => {
          const active = priorityFilter === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => setPriorityFilter(item.id)}
              className={`h-7 rounded-kumi-md px-2.5 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/60 ${
                active
                  ? 'bg-kumi-accent text-kumi-accent-fg shadow-xs'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              {item.label}
            </button>
          )
        })}
      </div>
    ),
    [priorityFilter]
  )

  return (
    <KanbanBoard
      columns={SPRINT_COLUMNS}
      cards={cards}
      filterCard={priorityFilter === 'all' ? undefined : filterCard}
      onMoveCard={handleMoveCard}
      onCreateCard={handleCreateCard}
      onDeleteCard={handleDeleteCard}
      getCardMenuItems={getCardMenuItems}
      renderCardFooter={renderCardFooter}
      toolbarEnd={toolbarEnd}
      aria-label="Q2 Sprint Board"
      className="h-full w-full"
    />
  )
}
