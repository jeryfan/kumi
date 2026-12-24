// Route #/workstudio: Work Studio — Project & Sprint Management Workspace combining KanbanBoard, DataGrid, PropertyInspector, and Content with Firestore persistence (playground-only).
import { WorkflowSegmentedControl } from '@jeryfan/kumi/canvas'
import { Content } from '@jeryfan/kumi/content'
import { DataGrid, type DataGridColumn } from '@jeryfan/kumi/data-grid'
import { PropertyInspector, type InspectorSection } from '@jeryfan/kumi/inspector'
import {
  KanbanBoard,
  moveKanbanCard,
  type KanbanCardCreateEvent,
  type KanbanCardData,
  type KanbanCardMoveEvent,
  type KanbanColumnData,
  type KanbanPriority
} from '@jeryfan/kumi/kanban'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { CheckCircle2, Cloud, KanbanSquare, Plus, Table2, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { apiRequest } from '../apiClient.js'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { deleteOwnedDocument, subscribeOwnedCollection, writeOwnedDocument } from '../firebase.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'

type IssueStatus = 'backlog' | 'todo' | 'in-progress' | 'review' | 'done'

interface WorkIssue {
  readonly id: string
  readonly identifier: string
  readonly title: string
  readonly description: string
  readonly status: IssueStatus
  readonly priority: KanbanPriority
  readonly assignee: string
  readonly sprint: string
  readonly estimate: number
  readonly tags: readonly string[]
  readonly updatedAt: string
}

const COLUMNS: readonly KanbanColumnData[] = [
  { id: 'backlog', title: 'Backlog', color: '#64748b' },
  { id: 'todo', title: 'Todo', color: '#6366f1' },
  { id: 'in-progress', title: 'In Progress', color: '#3b82f6', wipLimit: 3 },
  { id: 'review', title: 'In Review', color: '#f59e0b', wipLimit: 2 },
  { id: 'done', title: 'Done', color: '#10b981' }
]

const STATUS_LABELS: Record<IssueStatus, string> = {
  backlog: 'Backlog',
  todo: 'Todo',
  'in-progress': 'In Progress',
  review: 'In Review',
  done: 'Done'
}

const PRIORITY_COLORS: Record<KanbanPriority, string> = {
  urgent: 'text-kumi-danger bg-kumi-danger/10 border-kumi-danger/30',
  high: 'text-kumi-warning bg-kumi-warning/10 border-kumi-warning/30',
  medium: 'text-kumi-ring bg-kumi-ring/10 border-kumi-ring/25',
  low: 'text-kumi-fg-muted bg-kumi-surface-subtle border-kumi-border'
}

const INITIAL_ISSUES: readonly WorkIssue[] = [
  {
    id: 'work-101',
    identifier: 'WORK-101',
    title: 'Replace native browser selects with Base UI adapters',
    description:
      'Audit every component and studio drawer to eliminate OS-native select, checkbox, and range widgets.',
    status: 'done',
    priority: 'urgent',
    assignee: 'Maya Lin',
    sprint: 'Sprint 14',
    estimate: 5,
    tags: ['design-system', 'a11y'],
    updatedAt: '2026-12-23T18:00:00Z'
  },
  {
    id: 'work-102',
    identifier: 'WORK-102',
    title: 'Cross-device WebSocket sync for Workflow Studio',
    description:
      'Relay live peer cursors, node editing badges, and graph patches across browsers via FastAPI WebSocket rooms.',
    status: 'in-progress',
    priority: 'high',
    assignee: 'Kenji Sato',
    sprint: 'Sprint 14',
    estimate: 8,
    tags: ['workflow', 'realtime'],
    updatedAt: '2026-12-23T19:20:00Z'
  },
  {
    id: 'work-103',
    identifier: 'WORK-103',
    title: 'Fix WorkbenchCanvas outer frame padding background seam',
    description:
      'Ensure framed canvas gutters stay transparent so sidebar chrome merges seamlessly around rounded card corners.',
    status: 'review',
    priority: 'high',
    assignee: 'Elena Rostova',
    sprint: 'Sprint 14',
    estimate: 2,
    tags: ['shell', 'visual-polish'],
    updatedAt: '2026-12-23T20:10:00Z'
  },
  {
    id: 'work-104',
    identifier: 'WORK-104',
    title: 'Add SSRF guardrails to server-side HTTP workflow node',
    description:
      'Validate target DNS resolution against private, loopback, and metadata IP ranges before dispatching outbound calls.',
    status: 'in-progress',
    priority: 'urgent',
    assignee: 'Devon Park',
    sprint: 'Sprint 14',
    estimate: 5,
    tags: ['security', 'backend'],
    updatedAt: '2026-12-23T17:45:00Z'
  },
  {
    id: 'work-105',
    identifier: 'WORK-105',
    title: 'Build Personal AI multi-session history & trace persistence',
    description:
      'Allow users to switch saved assistant sessions, approve tool calls, and inspect execution span waterfalls.',
    status: 'todo',
    priority: 'high',
    assignee: 'Sora Takahashi',
    sprint: 'Sprint 14',
    estimate: 5,
    tags: ['ai', 'traces'],
    updatedAt: '2026-12-23T16:15:00Z'
  },
  {
    id: 'work-106',
    identifier: 'WORK-106',
    title: 'Inline Markdown editor and favorites in Team Wiki',
    description:
      'Support editing, previewing, and starring team knowledge pages with live cloud persistence.',
    status: 'todo',
    priority: 'medium',
    assignee: 'Maya Lin',
    sprint: 'Sprint 14',
    estimate: 3,
    tags: ['docs', 'editor'],
    updatedAt: '2026-12-23T15:30:00Z'
  },
  {
    id: 'work-107',
    identifier: 'WORK-107',
    title: 'Thread reply drawer and reaction counters in Team Chat',
    description:
      'Persist channel discussions and threaded replies across sessions with instant pop-out file reading.',
    status: 'backlog',
    priority: 'medium',
    assignee: 'Devon Park',
    sprint: 'Sprint 15',
    estimate: 3,
    tags: ['chat', 'collab'],
    updatedAt: '2026-12-23T14:00:00Z'
  },
  {
    id: 'work-108',
    identifier: 'WORK-108',
    title: 'Benchmark tree-shaking budgets across all 20 zero-peer subpaths',
    description: 'Verify every new workflow builder keeps gzipped bundle budgets tight in CI.',
    status: 'backlog',
    priority: 'low',
    assignee: 'Elena Rostova',
    sprint: 'Sprint 15',
    estimate: 2,
    tags: ['perf', 'ci'],
    updatedAt: '2026-12-23T12:40:00Z'
  }
]

const ISSUE_INSPECTOR_SECTIONS: readonly InspectorSection[] = [
  {
    id: 'core',
    title: 'Details',
    fields: [
      { key: 'title', label: 'Title', kind: 'text' },
      {
        key: 'status',
        label: 'Status',
        kind: 'select',
        options: [
          { value: 'backlog', label: 'Backlog' },
          { value: 'todo', label: 'Todo' },
          { value: 'in-progress', label: 'In Progress' },
          { value: 'review', label: 'In Review' },
          { value: 'done', label: 'Done' }
        ]
      },
      {
        key: 'priority',
        label: 'Priority',
        kind: 'select',
        options: [
          { value: 'urgent', label: 'Urgent' },
          { value: 'high', label: 'High' },
          { value: 'medium', label: 'Medium' },
          { value: 'low', label: 'Low' }
        ]
      },
      { key: 'assignee', label: 'Assignee', kind: 'text' },
      { key: 'sprint', label: 'Sprint', kind: 'text' },
      { key: 'estimate', label: 'Points', kind: 'slider', min: 1, max: 13, step: 1, unit: 'pt' },
      { key: 'tags', label: 'Labels', kind: 'tags' }
    ]
  },
  {
    id: 'spec',
    title: 'Specification',
    fields: [{ key: 'description', label: 'Description', kind: 'textarea', rows: 5 }]
  }
]

function isIssueStatus(value: unknown): value is IssueStatus {
  return (
    value === 'backlog' ||
    value === 'todo' ||
    value === 'in-progress' ||
    value === 'review' ||
    value === 'done'
  )
}

function isPriority(value: unknown): value is KanbanPriority {
  return value === 'urgent' || value === 'high' || value === 'medium' || value === 'low'
}

export function WorkStudioApp(): ReactNode {
  const search = useSearch({ from: '/workstudio' })
  const navigate = useNavigate({ from: '/workstudio' })
  const viewMode = search.view ?? 'board'
  const { user } = useWorkspaceAuth()

  const [issues, setIssues] = useState<readonly WorkIssue[]>(INITIAL_ISSUES)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [syncLabel, setSyncLabel] = useState<'local' | 'saving' | 'synced'>('local')
  const seqRef = useRef(109)

  useEffect(() => {
    if (!user) {
      setSyncLabel('local')
      return
    }
    return subscribeOwnedCollection<WorkIssue>(
      'tasks',
      user.uid,
      (docs) => {
        if (docs.length > 0) {
          setIssues(docs)
          setSyncLabel('synced')
        }
      },
      () => {
        // Why: Permission errors are logged structurally inside firebase.ts.
      }
    )
  }, [user])

  const persistIssue = useCallback(
    async (issue: WorkIssue) => {
      if (!user) return
      setSyncLabel('saving')
      const { id, ...fields } = issue
      const payload = { ...fields, updatedAt: new Date().toISOString() }
      try {
        await writeOwnedDocument('tasks', id, user.uid, payload)
        await apiRequest(`/api/tasks/${encodeURIComponent(id)}`, {
          method: 'PUT',
          body: { id, ...payload }
        }).catch(() => {
          // Why: Firestore direct write already completed even when running without FastAPI locally.
        })
        setSyncLabel('synced')
      } catch {
        // Why: writeOwnedDocument logs structured Firestore errors; revert status indicator cleanly.
        setSyncLabel('local')
      }
    },
    [user]
  )

  const selectedIssue = useMemo(
    () => issues.find((item) => item.id === selectedId) ?? null,
    [issues, selectedId]
  )

  const kanbanCards = useMemo<readonly KanbanCardData[]>(
    () =>
      issues.map((issue) => ({
        id: issue.id,
        columnId: issue.status,
        identifier: issue.identifier,
        title: issue.title,
        description: issue.description,
        priority: issue.priority,
        assignee: issue.assignee,
        dueDate: `${issue.estimate} pt · ${issue.sprint}`,
        tags: issue.tags.map((t) => ({ id: t, label: t }))
      })),
    [issues]
  )

  const handleCardMove = useCallback(
    (event: KanbanCardMoveEvent) => {
      const nextStatus = isIssueStatus(event.toColumnId) ? event.toColumnId : null
      if (!nextStatus) return
      const { cards: reordered } = moveKanbanCard(
        kanbanCards,
        event.cardId,
        event.toColumnId,
        event.toIndex
      )
      const byId = new Map(issues.map((item) => [item.id, item]))
      const nextIssues: WorkIssue[] = []
      let movedIssue: WorkIssue | null = null
      for (const card of reordered) {
        const existing = byId.get(card.id)
        if (!existing) continue
        if (existing.id === event.cardId) {
          movedIssue = { ...existing, status: nextStatus, updatedAt: new Date().toISOString() }
          nextIssues.push(movedIssue)
        } else {
          nextIssues.push(existing)
        }
      }
      setIssues(nextIssues)
      if (movedIssue) {
        void persistIssue(movedIssue)
      }
    },
    [issues, kanbanCards, persistIssue]
  )

  const handleCreateIssue = useCallback(
    (columnId: IssueStatus, title: string) => {
      const num = seqRef.current++
      const created: WorkIssue = {
        id: `work-${num}-${Date.now().toString(36)}`,
        identifier: `WORK-${num}`,
        title: title.trim() || `New issue ${num}`,
        description: '',
        status: columnId,
        priority: 'medium',
        assignee: user?.displayName || 'You',
        sprint: 'Sprint 14',
        estimate: 2,
        tags: ['sprint-14'],
        updatedAt: new Date().toISOString()
      }
      setIssues((prev) => [created, ...prev])
      setSelectedId(created.id)
      void persistIssue(created)
    },
    [persistIssue, user?.displayName]
  )

  const handleKanbanCreate = useCallback(
    (event: KanbanCardCreateEvent) => {
      const status = isIssueStatus(event.columnId) ? event.columnId : 'todo'
      handleCreateIssue(status, event.title)
    },
    [handleCreateIssue]
  )

  const handleDeleteIssue = useCallback(
    async (id: string) => {
      setIssues((prev) => prev.filter((item) => item.id !== id))
      if (selectedId === id) setSelectedId(null)
      if (!user) return
      try {
        await deleteOwnedDocument('tasks', id, user.uid)
      } catch {
        // Why: deleteOwnedDocument logs structured Firestore errors; still attempt backend cleanup.
      }
      await apiRequest(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {
        // Why: Firestore delete already executed.
      })
    },
    [selectedId, user]
  )

  const handleInspectorChange = useCallback(
    (key: string, nextValue: unknown) => {
      if (!selectedIssue) return
      const updated: WorkIssue = {
        ...selectedIssue,
        title: key === 'title' && typeof nextValue === 'string' ? nextValue : selectedIssue.title,
        description:
          key === 'description' && typeof nextValue === 'string'
            ? nextValue
            : selectedIssue.description,
        status: key === 'status' && isIssueStatus(nextValue) ? nextValue : selectedIssue.status,
        priority: key === 'priority' && isPriority(nextValue) ? nextValue : selectedIssue.priority,
        assignee:
          key === 'assignee' && typeof nextValue === 'string' ? nextValue : selectedIssue.assignee,
        sprint:
          key === 'sprint' && typeof nextValue === 'string' ? nextValue : selectedIssue.sprint,
        estimate:
          key === 'estimate' && typeof nextValue === 'number' && Number.isFinite(nextValue)
            ? nextValue
            : selectedIssue.estimate,
        tags:
          key === 'tags' && Array.isArray(nextValue)
            ? nextValue.filter((v): v is string => typeof v === 'string')
            : selectedIssue.tags,
        updatedAt: new Date().toISOString()
      }
      setIssues((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
      void persistIssue(updated)
    },
    [persistIssue, selectedIssue]
  )

  const gridColumns = useMemo<readonly DataGridColumn<WorkIssue>[]>(
    () => [
      {
        id: 'identifier',
        header: 'Key',
        accessorKey: 'identifier',
        width: 104,
        pinned: 'left',
        sortable: true,
        cell: ({ row }) => (
          <span className="font-mono text-[11px] font-semibold text-kumi-fg-muted">
            {row.identifier}
          </span>
        )
      },
      {
        id: 'title',
        header: 'Issue',
        accessorKey: 'title',
        width: 320,
        sortable: true,
        editable: true
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        width: 124,
        sortable: true,
        cell: ({ row }) => (
          <span className="inline-flex items-center rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[11px] font-medium text-kumi-fg">
            {STATUS_LABELS[row.status]}
          </span>
        )
      },
      {
        id: 'priority',
        header: 'Priority',
        accessorKey: 'priority',
        width: 102,
        sortable: true,
        cell: ({ row }) => (
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase ${PRIORITY_COLORS[row.priority]}`}
          >
            {row.priority}
          </span>
        )
      },
      {
        id: 'assignee',
        header: 'Assignee',
        accessorKey: 'assignee',
        width: 140,
        sortable: true,
        editable: true
      },
      {
        id: 'sprint',
        header: 'Sprint',
        accessorKey: 'sprint',
        width: 112,
        sortable: true
      },
      {
        id: 'estimate',
        header: 'Points',
        accessorKey: 'estimate',
        width: 82,
        align: 'end',
        numeric: true,
        sortable: true,
        cell: ({ row }) => <span className="font-mono text-xs">{row.estimate} pt</span>
      }
    ],
    []
  )

  const completedCount = issues.filter((i) => i.status === 'done').length

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg">
      <header className="flex h-11.5 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <TaskViewBackButton compact />
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <span className="truncate text-[13px] font-semibold tracking-tight text-kumi-fg">
            Work Studio
          </span>
          <span className="hidden items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted sm:inline-flex">
            <CheckCircle2 size={11} className="text-kumi-success" />
            {completedCount}/{issues.length} done
          </span>
          {syncLabel !== 'local' ? (
            <span className="hidden items-center gap-1 font-mono text-[10px] text-kumi-fg-muted md:inline-flex">
              <Cloud size={11} className={syncLabel === 'synced' ? 'text-kumi-success' : ''} />
              {syncLabel === 'saving' ? 'Saving…' : 'Synced'}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <WorkflowSegmentedControl
            value={viewMode}
            size="sm"
            ariaLabel="Work Studio view mode"
            options={[
              { value: 'board', label: 'Board', icon: <KanbanSquare size={12} /> },
              { value: 'table', label: 'Table', icon: <Table2 size={12} /> }
            ]}
            onValueChange={(next) => {
              if (next === 'board' || next === 'table') {
                void navigate({ search: { view: next }, replace: true })
              }
            }}
          />

          <button
            type="button"
            onClick={() => handleCreateIssue('todo', 'Untitled issue')}
            className="inline-flex h-7 items-center gap-1 rounded-kumi-md bg-kumi-accent px-2.5 text-[11.5px] font-semibold text-kumi-accent-fg transition-opacity hover:opacity-90"
          >
            <Plus size={12.5} aria-hidden="true" />
            <span>New Issue</span>
          </button>

          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <AccountStatusButton compact />
          <QuickThemeControls />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="min-w-0 flex-1 overflow-hidden">
          {viewMode === 'board' ? (
            <KanbanBoard
              columns={COLUMNS}
              cards={kanbanCards}
              onMoveCard={handleCardMove}
              onCreateCard={handleKanbanCreate}
              onCardClick={(card) => setSelectedId(card.id)}
              onDeleteCard={(card) => {
                void handleDeleteIssue(card.id)
              }}
              className="h-full border-0"
            />
          ) : (
            <DataGrid
              rows={issues}
              columns={gridColumns}
              getRowId={(row) => row.id}
              selectionMode="single"
              selectedRowIds={selectedId ? [selectedId] : []}
              onSelectedRowIdsChange={(ids) => setSelectedId(ids[0] ?? null)}
              onRowClick={(row) => setSelectedId(row.id)}
              onCellCommit={(row, columnId, nextValue) => {
                const updated: WorkIssue =
                  columnId === 'title'
                    ? { ...row, title: nextValue, updatedAt: new Date().toISOString() }
                    : columnId === 'assignee'
                      ? { ...row, assignee: nextValue, updatedAt: new Date().toISOString() }
                      : row
                setIssues((prev) => prev.map((i) => (i.id === updated.id ? updated : i)))
                void persistIssue(updated)
              }}
              className="h-full border-0"
            />
          )}
        </div>

        {selectedIssue ? (
          <Content
            surface="default"
            shadow="none"
            resizable={['left']}
            defaultWidth={348}
            minWidth={290}
            maxResizeWidth={480}
            padding="none"
            className="h-full flex-shrink-0 border-s border-kumi-border bg-kumi-surface"
          >
            <div className="flex h-full flex-col overflow-hidden">
              <div className="flex h-10 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border px-3">
                <span className="font-mono text-xs font-semibold text-kumi-fg">
                  {selectedIssue.identifier}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Delete issue"
                    onClick={() => {
                      void handleDeleteIssue(selectedIssue.id)
                    }}
                    className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                  >
                    <Trash2 size={13} />
                  </button>
                  <button
                    type="button"
                    aria-label="Close inspector"
                    onClick={() => setSelectedId(null)}
                    className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                  >
                    <X size={13.5} />
                  </button>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                <PropertyInspector
                  key={selectedIssue.id}
                  sections={ISSUE_INSPECTOR_SECTIONS}
                  values={{
                    title: selectedIssue.title,
                    status: selectedIssue.status,
                    priority: selectedIssue.priority,
                    assignee: selectedIssue.assignee,
                    sprint: selectedIssue.sprint,
                    estimate: selectedIssue.estimate,
                    tags: selectedIssue.tags,
                    description: selectedIssue.description
                  }}
                  onChange={(_nextValues, detail) =>
                    handleInspectorChange(detail.key, detail.value)
                  }
                  searchable={false}
                  className="h-full border-0"
                />
              </div>
            </div>
          </Content>
        ) : null}
      </div>
    </div>
  )
}
