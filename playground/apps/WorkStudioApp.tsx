// Route #/workstudio: Beacon Work Studio — Cycle planning, KanbanBoard, DataGrid, FilterBar, PropertyInspector, MarkdownEditor specs, subtasks, and ChatThread comments with FastAPI + Firestore persistence (playground-only).
import {
  ChatThread,
  type ChatMentionCandidate,
  type ChatMessageItem
} from '@jeryfan/kumi/chat-thread'
import { highlightCodeToHtml } from '@jeryfan/kumi/code-editor'
import { Content } from '@jeryfan/kumi/content'
import { DataGrid, type DataGridColumn, type DataGridSortItem } from '@jeryfan/kumi/data-grid'
import {
  applyFilterBarRules,
  FilterBar,
  type FilterBarGetters,
  type FilterFacet,
  type FilterPreset,
  type FilterRule,
  type FilterSortOption,
  type FilterSortValue,
  type FilterViewOption
} from '@jeryfan/kumi/filter-bar'
import { PropertyInspector, type InspectorSection } from '@jeryfan/kumi/inspector'
import {
  KanbanBoard,
  type KanbanCardCreateEvent,
  type KanbanCardData,
  type KanbanCardMoveEvent,
  type KanbanColumnData,
  type KanbanPriority
} from '@jeryfan/kumi/kanban'
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  AlertTriangle,
  Bug,
  Check,
  Cloud,
  KanbanSquare,
  ListChecks,
  MessageSquare,
  PanelRightOpen,
  Plus,
  Sparkles,
  Table2,
  Trash2,
  Wrench,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode
} from 'react'
import { apiRequest } from '../apiClient.js'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { subscribeOwnedCollection } from '../firebase.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'

type IssueStatus = 'backlog' | 'todo' | 'in-progress' | 'review' | 'done'
type IssueType = 'feature' | 'bug' | 'chore'

interface WorkSubtask {
  readonly id: string
  readonly title: string
  readonly done: boolean
}

interface WorkComment {
  readonly id: string
  readonly authorName: string
  readonly authorInitials: string
  readonly body: string
  readonly createdAt: string
}

interface WorkIssue {
  readonly id: string
  readonly identifier: string
  readonly title: string
  readonly description: string
  readonly issueType: IssueType
  readonly status: IssueStatus
  readonly priority: KanbanPriority
  readonly assignee: string
  readonly sprint: string
  readonly estimate: number
  readonly dueDate?: string
  readonly order: number
  readonly tags: readonly string[]
  readonly subtasks: readonly WorkSubtask[]
  readonly comments: readonly WorkComment[]
  readonly updatedAt: string
}

interface RawWorkIssueDoc {
  readonly id: string
  readonly identifier?: string
  readonly title?: string
  readonly description?: string
  readonly issueType?: string
  readonly status?: string
  readonly priority?: string
  readonly assignee?: string
  readonly sprint?: string
  readonly estimate?: number
  readonly dueDate?: string | null
  readonly order?: number
  readonly tags?: readonly unknown[]
  readonly subtasks?: readonly unknown[]
  readonly comments?: readonly unknown[]
  readonly updatedAt?: string
}

interface BootstrapTasksResponse {
  readonly bootstrapped: boolean
  readonly tasks: readonly RawWorkIssueDoc[]
}

interface CreateIssueDraft {
  readonly title: string
  readonly description: string
  readonly issueType: IssueType
  readonly status: IssueStatus
  readonly priority: KanbanPriority
  readonly assignee: string
  readonly sprint: string
  readonly estimate: number
  readonly dueDate: string
  readonly tags: readonly string[]
}

const COLUMNS: readonly KanbanColumnData[] = [
  { id: 'backlog', title: 'Backlog', color: '#64748b' },
  { id: 'todo', title: 'Todo', color: '#6366f1' },
  { id: 'in-progress', title: 'In Progress', color: '#3b82f6', wipLimit: 3 },
  { id: 'review', title: 'In Review', color: '#f59e0b', wipLimit: 2 },
  { id: 'done', title: 'Done', color: '#10b981' }
]

const STATUS_LABELS: Readonly<Record<IssueStatus, string>> = {
  backlog: 'Backlog',
  todo: 'Todo',
  'in-progress': 'In Progress',
  review: 'In Review',
  done: 'Done'
}

const ISSUE_TYPE_META: Readonly<
  Record<IssueType, { readonly label: string; readonly pillClass: string }>
> = {
  feature: {
    label: 'Feature',
    pillClass: 'border-kumi-ring/30 bg-kumi-ring/10 text-kumi-ring'
  },
  bug: {
    label: 'Bug',
    pillClass: 'border-kumi-danger/30 bg-kumi-danger/10 text-kumi-danger'
  },
  chore: {
    label: 'Chore',
    pillClass: 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted'
  }
}

const PRIORITY_COLORS: Readonly<Record<KanbanPriority, string>> = {
  urgent: 'text-kumi-danger bg-kumi-danger/10 border-kumi-danger/30',
  high: 'text-kumi-warning bg-kumi-warning/10 border-kumi-warning/30',
  medium: 'text-kumi-ring bg-kumi-ring/10 border-kumi-ring/25',
  low: 'text-kumi-fg-muted bg-kumi-surface-subtle border-kumi-border'
}

const PRIORITY_RANK: Readonly<Record<KanbanPriority, number>> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3
}

const TEAM_ROSTER: readonly string[] = [
  'Kenji Sato',
  'Priya Nair',
  'Maya Lin',
  'Alex Rivera',
  'Unassigned'
]

const CYCLE_OPTIONS: readonly string[] = ['Cycle 18', 'Cycle 19', 'Backlog']

const VIEW_OPTIONS: readonly FilterViewOption[] = [
  { id: 'board', label: 'Board', icon: <KanbanSquare size={12} /> },
  { id: 'table', label: 'Table', icon: <Table2 size={12} /> }
]

const SORT_OPTIONS: readonly FilterSortOption[] = [
  { id: 'order', label: 'Order', defaultDirection: 'asc' },
  { id: 'priority', label: 'Priority', defaultDirection: 'asc' },
  { id: 'estimate', label: 'Estimate', defaultDirection: 'desc' },
  { id: 'dueDate', label: 'Due Date', defaultDirection: 'asc' }
]

const FILTER_PRESETS: readonly FilterPreset[] = [
  {
    id: 'all',
    label: 'All Issues',
    description: 'Show every cycle and backlog item',
    rules: [],
    searchQuery: '',
    sort: { field: 'order', direction: 'asc' }
  },
  {
    id: 'active-cycle',
    label: 'Active Cycle',
    description: 'Focus on Beacon Cycle 18 deliverables',
    rules: [{ id: 'preset-cycle-18', facetId: 'sprint', operator: 'is', values: ['Cycle 18'] }],
    searchQuery: '',
    sort: { field: 'order', direction: 'asc' }
  },
  {
    id: 'urgent-high',
    label: 'Urgent & High',
    description: 'Prioritize critical & high-severity work',
    rules: [
      {
        id: 'preset-urgent-high',
        facetId: 'priority',
        operator: 'includes',
        values: ['urgent', 'high']
      }
    ],
    searchQuery: '',
    sort: { field: 'priority', direction: 'asc' }
  },
  {
    id: 'bugs',
    label: 'Bugs',
    description: 'Active defects across cycles',
    rules: [{ id: 'preset-bugs', facetId: 'issueType', operator: 'is', values: ['bug'] }],
    searchQuery: '',
    sort: { field: 'priority', direction: 'asc' }
  }
]

function createStarterBeaconIssues(): readonly WorkIssue[] {
  const nowIso = '2026-12-24T08:00:00Z'
  return [
    {
      id: 'eng-201',
      identifier: 'ENG-201',
      title: 'Stripe webhook idempotency & retry dead-letter queue',
      description:
        'Ensure duplicate `invoice.finalized` and `customer.subscription.updated` webhooks are safely deduplicated using event IDs, with exponential backoff and a dead-letter queue after 5 failed attempts.',
      issueType: 'feature',
      status: 'in-progress',
      priority: 'urgent',
      assignee: 'Kenji Sato',
      sprint: 'Cycle 18',
      estimate: 5,
      dueDate: '2026-12-30',
      order: 100,
      tags: ['billing', 'reliability', 'stripe'],
      subtasks: [
        { id: 'st-201-1', title: 'Persist processed Stripe event IDs with 7-day TTL', done: true },
        { id: 'st-201-2', title: 'Add exponential backoff retry worker', done: true },
        { id: 'st-201-3', title: 'Expose DLQ replay CLI & alert webhook', done: false }
      ],
      comments: [
        {
          id: 'cmt-201-1',
          authorName: 'Kenji Sato',
          authorInitials: 'KS',
          body: 'Idempotency store is live in staging. Running replay tests against duplicate webhook bursts next.',
          createdAt: '2026-12-23T15:18:00Z'
        },
        {
          id: 'cmt-201-2',
          authorName: 'Maya Lin',
          authorInitials: 'ML',
          body: "Let's surface DLQ count on the Operations status card once the metric endpoint lands.",
          createdAt: '2026-12-24T09:42:00Z'
        }
      ],
      updatedAt: nowIso
    },
    {
      id: 'eng-202',
      identifier: 'ENG-202',
      title: 'Streaming CSV export for >100k usage events without OOM',
      description:
        'Replace buffered pandas/in-memory export with chunked streaming generator so enterprise accounts exporting 250k+ daily rows stay under 64MB worker RSS.',
      issueType: 'feature',
      status: 'review',
      priority: 'high',
      assignee: 'Priya Nair',
      sprint: 'Cycle 18',
      estimate: 3,
      dueDate: '2026-12-28',
      order: 100,
      tags: ['exports', 'performance'],
      subtasks: [
        { id: 'st-202-1', title: 'Stream cursor batches of 2,000 rows', done: true },
        { id: 'st-202-2', title: 'Verify UTF-8 BOM & RFC 4180 quoting in Excel', done: true }
      ],
      comments: [],
      updatedAt: nowIso
    },
    {
      id: 'eng-203',
      identifier: 'ENG-203',
      title: 'SAML SSO assertion clock-skew tolerance (60s window)',
      description:
        'Allow configurable ±60s `NotBefore` / `NotOnOrAfter` clock skew when validating Okta and Entra ID SAML assertions to stop intermittent login rejections.',
      issueType: 'bug',
      status: 'in-progress',
      priority: 'high',
      assignee: 'Kenji Sato',
      sprint: 'Cycle 18',
      estimate: 2,
      dueDate: '2026-12-29',
      order: 200,
      tags: ['auth', 'enterprise'],
      subtasks: [
        { id: 'st-203-1', title: 'Add skew unit tests for boundary timestamps', done: false }
      ],
      comments: [],
      updatedAt: nowIso
    },
    {
      id: 'eng-204',
      identifier: 'ENG-204',
      title: 'Usage alert threshold notifications via webhook & email',
      description:
        'Trigger configurable alerts at 75%, 90%, and 100% of monthly included event quotas with cooldown suppression to prevent duplicate pages.',
      issueType: 'feature',
      status: 'todo',
      priority: 'medium',
      assignee: 'Maya Lin',
      sprint: 'Cycle 18',
      estimate: 5,
      dueDate: '2027-01-03',
      order: 100,
      tags: ['alerts', 'notifications'],
      subtasks: [],
      comments: [],
      updatedAt: nowIso
    },
    {
      id: 'eng-205',
      identifier: 'ENG-205',
      title: 'Fix timezone rollover bug in daily rollup aggregation',
      description:
        'Orgs configured in UTC-8 see the last 8 hours of month-end usage shifted into the next billing cycle when the rollup worker uses local container time instead of explicit UTC.',
      issueType: 'bug',
      status: 'todo',
      priority: 'urgent',
      assignee: 'Priya Nair',
      sprint: 'Cycle 18',
      estimate: 3,
      dueDate: '2026-12-27',
      order: 200,
      tags: ['metering', 'bug'],
      subtasks: [
        { id: 'st-205-1', title: 'Enforce UTC-anchored day boundary in rollup SQL', done: false },
        { id: 'st-205-2', title: 'Backfill affected November usage records', done: false }
      ],
      comments: [],
      updatedAt: nowIso
    },
    {
      id: 'eng-206',
      identifier: 'ENG-206',
      title: 'Role-based API key scoping (read-only vs ingest-only)',
      description:
        'Support fine-grained API key permissions so ingestion agents can only call `/v1/events` while BI tools hold read-only analytics tokens.',
      issueType: 'feature',
      status: 'done',
      priority: 'medium',
      assignee: 'Kenji Sato',
      sprint: 'Cycle 18',
      estimate: 3,
      dueDate: '2026-12-22',
      order: 100,
      tags: ['security', 'api'],
      subtasks: [
        { id: 'st-206-1', title: 'Add scope bitmask validation middleware', done: true },
        { id: 'st-206-2', title: 'Document key rotation flow in Team Wiki', done: true }
      ],
      comments: [],
      updatedAt: nowIso
    },
    {
      id: 'eng-207',
      identifier: 'ENG-207',
      title: 'Dark-mode contrast audit for embedded billing widgets',
      description:
        'Verify WCAG AA contrast ratios across embedded usage charts, invoice status badges, and overage banners in dark host portals.',
      issueType: 'chore',
      status: 'backlog',
      priority: 'low',
      assignee: 'Maya Lin',
      sprint: 'Cycle 19',
      estimate: 2,
      order: 100,
      tags: ['design', 'a11y'],
      subtasks: [],
      comments: [],
      updatedAt: nowIso
    },
    {
      id: 'eng-208',
      identifier: 'ENG-208',
      title: 'Per-seat vs metered overage hybrid invoice line items',
      description:
        'Split hybrid contracts into clear base platform, active seat, and metered overage line items with transparent unit math on PDF receipts.',
      issueType: 'feature',
      status: 'backlog',
      priority: 'high',
      assignee: 'Alex Rivera',
      sprint: 'Cycle 19',
      estimate: 8,
      order: 200,
      tags: ['billing', 'pricing'],
      subtasks: [],
      comments: [],
      updatedAt: nowIso
    }
  ]
}

function isIssueStatus(value: unknown): value is IssueStatus {
  return (
    value === 'backlog' ||
    value === 'todo' ||
    value === 'in-progress' ||
    value === 'review' ||
    value === 'done'
  )
}

function isIssueType(value: unknown): value is IssueType {
  return value === 'feature' || value === 'bug' || value === 'chore'
}

function isPriority(value: unknown): value is KanbanPriority {
  return value === 'urgent' || value === 'high' || value === 'medium' || value === 'low'
}

function initialsFromName(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0)
  if (parts.length === 0) return 'YO'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  const first = parts[0]?.[0] ?? 'Y'
  const last = parts[parts.length - 1]?.[0] ?? 'O'
  return `${first}${last}`.toUpperCase()
}

function computeNextIssueIdentity(issues: readonly WorkIssue[]): {
  readonly id: string
  readonly identifier: string
} {
  let maxNum = 200
  for (const issue of issues) {
    const match = /^ENG-(\d+)$/.exec(issue.identifier)
    if (match) {
      const parsed = Number(match[1])
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed
      }
    }
  }
  const nextNum = maxNum + 1
  const baseId = `eng-${nextNum}`
  const existingIds = new Set(issues.map((i) => i.id))
  const id = existingIds.has(baseId) ? `${baseId}-${Date.now().toString(36)}` : baseId
  return { id, identifier: `ENG-${nextNum}` }
}

function sortIssuesByOrder(list: readonly WorkIssue[]): readonly WorkIssue[] {
  return list.toSorted((a, b) => {
    if (a.order !== b.order) return a.order - b.order
    return a.identifier.localeCompare(b.identifier, undefined, { numeric: true })
  })
}

function normalizeWorkIssue(raw: RawWorkIssueDoc, fallbackOrder: number): WorkIssue | null {
  if (!raw.id || typeof raw.id !== 'string') return null
  const identifier =
    typeof raw.identifier === 'string' && /^[A-Z]+-[0-9]+$/.test(raw.identifier)
      ? raw.identifier
      : `ENG-${201 + fallbackOrder}`
  const subtasks: WorkSubtask[] = []
  if (Array.isArray(raw.subtasks)) {
    for (const entry of raw.subtasks) {
      if (!entry || typeof entry !== 'object') continue
      // Why: Narrowing untyped Firestore subtask document object into WorkSubtask fields.
      const obj = entry as Record<string, unknown>
      if (typeof obj.id === 'string' && typeof obj.title === 'string' && obj.title.trim()) {
        subtasks.push({
          id: obj.id,
          title: obj.title,
          done: Boolean(obj.done)
        })
      }
    }
  }
  const comments: WorkComment[] = []
  if (Array.isArray(raw.comments)) {
    for (const entry of raw.comments) {
      if (!entry || typeof entry !== 'object') continue
      // Why: Narrowing untyped Firestore comment document object into WorkComment fields.
      const obj = entry as Record<string, unknown>
      if (typeof obj.id === 'string' && typeof obj.body === 'string' && obj.body.trim()) {
        const authorName =
          typeof obj.authorName === 'string' && obj.authorName.trim() ? obj.authorName : 'Team'
        comments.push({
          id: obj.id,
          authorName,
          authorInitials:
            typeof obj.authorInitials === 'string' && obj.authorInitials.trim()
              ? obj.authorInitials.slice(0, 4)
              : initialsFromName(authorName),
          body: obj.body,
          createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString()
        })
      }
    }
  }
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : []

  return {
    id: raw.id,
    identifier,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : 'Untitled issue',
    description: typeof raw.description === 'string' ? raw.description : '',
    issueType: isIssueType(raw.issueType) ? raw.issueType : 'feature',
    status: isIssueStatus(raw.status) ? raw.status : 'todo',
    priority: isPriority(raw.priority) ? raw.priority : 'medium',
    assignee: typeof raw.assignee === 'string' && raw.assignee.trim() ? raw.assignee : 'Unassigned',
    sprint: typeof raw.sprint === 'string' && raw.sprint.trim() ? raw.sprint : 'Cycle 18',
    estimate:
      typeof raw.estimate === 'number' && Number.isFinite(raw.estimate)
        ? Math.max(0, Math.min(100, raw.estimate))
        : 2,
    dueDate: typeof raw.dueDate === 'string' && raw.dueDate.trim() ? raw.dueDate : undefined,
    order:
      typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : fallbackOrder * 100,
    tags,
    subtasks,
    comments,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString()
  }
}

function buildIssuePayload(issue: WorkIssue): Record<string, unknown> {
  return {
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title.trim() || 'Untitled issue',
    description: issue.description.slice(0, 4000),
    issueType: issue.issueType,
    status: issue.status,
    priority: issue.priority,
    assignee: issue.assignee.trim() || 'Unassigned',
    sprint: issue.sprint.trim() || 'Cycle 18',
    estimate: Math.max(0, Math.min(100, issue.estimate)),
    dueDate: issue.dueDate?.trim() || null,
    order: issue.order,
    tags: issue.tags.slice(0, 20),
    subtasks: issue.subtasks.slice(0, 50),
    comments: issue.comments.slice(0, 100)
  }
}

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
] as const

const INSPECTOR_LABELS = {
  addTagPlaceholder: 'Add tag…'
} as const

const SORTABLE_FILTER_FIELDS = new Set(['priority', 'estimate', 'dueDate'])

function stripMarkdownForPreview(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?|```/g, ' '))
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(^|\n)[ \t]*#{1,6}[ \t]+/g, '$1')
    .replace(/(^|\n)[ \t]*>[ \t]?/g, '$1')
    .replace(/(^|\n)[ \t]*[-*+][ \t]+\[[ xX]\][ \t]+/g, '$1')
    .replace(/(^|\n)[ \t]*[-*+][ \t]+/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(^|[\s(])(\*|_)([^*_]+)\2(?=[\s).,!?:;]|$)/g, '$1$3')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function formatCompactDueDate(isoDate?: string): string | undefined {
  if (!isoDate) return undefined
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!match) return isoDate.trim() || undefined
  const monthIdx = Number(match[2]) - 1
  const day = Number(match[3])
  const monthName = MONTH_SHORT_NAMES[monthIdx]
  if (!monthName || !Number.isFinite(day)) return isoDate
  return `${monthName} ${day}`
}

function formatCommentTimestamp(createdAt: string | Date): string {
  const date = createdAt instanceof Date ? createdAt : new Date(createdAt)
  if (Number.isNaN(date.getTime())) {
    return typeof createdAt === 'string' ? createdAt : ''
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(date)
}

function extractFilterDefaults(rules: readonly FilterRule[]): {
  readonly sprint?: string
  readonly priority?: KanbanPriority
  readonly issueType?: IssueType
} {
  let sprint: string | undefined
  let priority: KanbanPriority | undefined
  let issueType: IssueType | undefined

  for (const rule of rules) {
    if (rule.operator !== 'is' && rule.operator !== 'includes') continue
    const firstVal = rule.values[0]
    if (!firstVal) continue
    if (rule.facetId === 'sprint' && !sprint) {
      sprint = firstVal
    } else if (rule.facetId === 'priority' && !priority && isPriority(firstVal)) {
      priority = firstVal
    } else if (rule.facetId === 'issueType' && !issueType && isIssueType(firstVal)) {
      issueType = firstVal
    }
  }
  return { sprint, priority, issueType }
}

function hasOpenFloatingPopup(): boolean {
  if (typeof document === 'undefined') return false
  return Boolean(
    document.querySelector(
      '[role="listbox"], [role="menu"], [data-slot="select-popup"], .kumi-md-slash-menu, .kumi-chat-composer-suggestions'
    )
  )
}

function renderIssueTypeIcon(type: IssueType, size = 12): ReactNode {
  switch (type) {
    case 'bug':
      return <Bug size={size} aria-hidden="true" />
    case 'chore':
      return <Wrench size={size} aria-hidden="true" />
    default:
      return <Sparkles size={size} aria-hidden="true" />
  }
}

function buildInspectorSections(
  assigneeOptions: readonly string[],
  cycleOptions: readonly string[],
  collapseSecondary: boolean
): readonly InspectorSection[] {
  return [
    {
      id: 'properties',
      title: 'Properties',
      fields: [
        {
          key: 'status',
          label: 'Status',
          kind: 'select',
          layout: 'row',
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
          layout: 'row',
          options: [
            { value: 'urgent', label: 'Urgent' },
            { value: 'high', label: 'High' },
            { value: 'medium', label: 'Medium' },
            { value: 'low', label: 'Low' }
          ]
        },
        {
          key: 'assignee',
          label: 'Assignee',
          kind: 'select',
          layout: 'row',
          options: assigneeOptions.map((name) => ({ value: name, label: name }))
        },
        {
          key: 'sprint',
          label: 'Cycle',
          kind: 'select',
          layout: 'row',
          options: cycleOptions.map((cycle) => ({ value: cycle, label: cycle }))
        }
      ]
    },
    {
      id: 'details',
      title: 'Details & Schedule',
      defaultCollapsed: collapseSecondary,
      fields: [
        {
          key: 'issueType',
          label: 'Type',
          kind: 'select',
          layout: 'row',
          options: [
            { value: 'feature', label: 'Feature' },
            { value: 'bug', label: 'Bug' },
            { value: 'chore', label: 'Chore' }
          ]
        },
        {
          key: 'estimate',
          label: 'Points',
          kind: 'number',
          layout: 'row',
          min: 0,
          max: 100,
          step: 1,
          unit: 'pts'
        },
        {
          key: 'dueDate',
          label: 'Due Date',
          kind: 'custom',
          layout: 'row',
          render: ({ id, labelId, value, onChange, disabled, readOnly }) => (
            <input
              id={id}
              aria-labelledby={labelId}
              type="date"
              value={typeof value === 'string' ? value : ''}
              disabled={disabled}
              readOnly={readOnly}
              onChange={(event) => onChange(event.target.value)}
              className="h-7 w-full rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 font-mono text-[11.5px] text-kumi-fg outline-none transition-[border-color,box-shadow] hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
            />
          )
        },
        {
          key: 'tags',
          label: 'Tags',
          kind: 'tags',
          layout: 'row'
        }
      ]
    }
  ]
}

export function WorkStudioApp(): ReactNode {
  const search = useSearch({ from: '/workstudio' })
  const navigate = useNavigate({ from: '/workstudio' })
  const viewMode = search.view ?? 'board'
  const { user } = useWorkspaceAuth()

  const [issues, setIssues] = useState<readonly WorkIssue[]>(createStarterBeaconIssues)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [syncLabel, setSyncLabel] = useState<'local' | 'saving' | 'synced' | 'error'>('local')
  const [syncError, setSyncError] = useState<string | null>(null)

  // FilterBar & DataGrid synchronized sorting/filter state
  const [filterRules, setFilterRules] = useState<readonly FilterRule[]>([])
  const [filterQuery, setFilterQuery] = useState('')
  const [filterSort, setFilterSort] = useState<FilterSortValue | null>({
    field: 'order',
    direction: 'asc'
  })
  const [gridSorting, setGridSorting] = useState<readonly DataGridSortItem[]>([])
  const [activePresetId, setActivePresetId] = useState<string | null>('all')

  // Quick-Create Issue modal state + focus management
  const [createOpen, setCreateOpen] = useState(false)
  const createModalRef = useRef<HTMLDivElement | null>(null)
  const createReturnFocusRef = useRef<HTMLElement | null>(null)
  const [createDraft, setCreateDraft] = useState<CreateIssueDraft>({
    title: '',
    description: '',
    issueType: 'feature',
    status: 'todo',
    priority: 'medium',
    assignee: 'Kenji Sato',
    sprint: 'Cycle 18',
    estimate: 3,
    dueDate: '',
    tags: []
  })

  // Issue detail drawer local state (title draft, subtask input & markdown description draft)
  const [titleDraft, setTitleDraft] = useState('')
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('')
  const [descriptionDraft, setDescriptionDraft] = useState('')
  const descriptionSaveTimerRef = useRef<number | null>(null)
  const pendingDescriptionRef = useRef<{ readonly id: string; readonly value: string } | null>(null)
  const bootstrapDoneRef = useRef(false)
  const issuesRef = useRef(issues)
  issuesRef.current = issues

  const currentAuthorName = useMemo(() => {
    const raw = user?.displayName || (user?.email ? user.email.split('@')[0] : '') || 'Alex Rivera'
    return raw.trim() || 'Alex Rivera'
  }, [user?.displayName, user?.email])

  const assigneeOptions = useMemo(() => {
    const set = new Set<string>(TEAM_ROSTER)
    if (user?.displayName) set.add(user.displayName)
    for (const issue of issues) {
      if (issue.assignee) set.add(issue.assignee)
    }
    return [...set]
  }, [issues, user?.displayName])

  const cycleOptions = useMemo(() => {
    const set = new Set<string>(CYCLE_OPTIONS)
    for (const issue of issues) {
      if (issue.sprint) set.add(issue.sprint)
    }
    return [...set]
  }, [issues])

  const drawerInspectorSections = useMemo(
    () => buildInspectorSections(assigneeOptions, cycleOptions, true),
    [assigneeOptions, cycleOptions]
  )

  const createInspectorSections = useMemo(
    () => buildInspectorSections(assigneeOptions, cycleOptions, false),
    [assigneeOptions, cycleOptions]
  )

  const syncGridSortFromFilter = useCallback((nextSort: FilterSortValue | null) => {
    if (nextSort && SORTABLE_FILTER_FIELDS.has(nextSort.field)) {
      setGridSorting([{ columnId: nextSort.field, direction: nextSort.direction }])
    } else {
      setGridSorting([])
    }
  }, [])

  const handleFilterSortChange = useCallback(
    (nextSort: FilterSortValue | null) => {
      setFilterSort(nextSort)
      syncGridSortFromFilter(nextSort)
    },
    [syncGridSortFromFilter]
  )

  const handleGridSortingChange = useCallback((nextSorting: readonly DataGridSortItem[]) => {
    setGridSorting(nextSorting)
    const primary = nextSorting[0]
    if (!primary) {
      setFilterSort({ field: 'order', direction: 'asc' })
      return
    }
    if (SORTABLE_FILTER_FIELDS.has(primary.columnId)) {
      setFilterSort({ field: primary.columnId, direction: primary.direction })
    } else {
      setFilterSort(null)
    }
  }, [])

  const closeCreateModal = useCallback(() => {
    setCreateOpen(false)
    const returnEl = createReturnFocusRef.current
    createReturnFocusRef.current = null
    if (returnEl && returnEl.isConnected) {
      window.requestAnimationFrame(() => returnEl.focus())
    }
  }, [])

  const openCreateModal = useCallback(
    (initialStatus: IssueStatus = 'todo') => {
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        createReturnFocusRef.current = document.activeElement
      }
      const inherited = extractFilterDefaults(filterRules)
      setCreateDraft({
        title: '',
        description: '',
        issueType: inherited.issueType ?? 'feature',
        status: initialStatus,
        priority: inherited.priority ?? 'medium',
        assignee: user?.displayName || 'Kenji Sato',
        sprint: inherited.sprint ?? 'Cycle 18',
        estimate: 3,
        dueDate: '',
        tags: []
      })
      setCreateOpen(true)
    },
    [filterRules, user?.displayName]
  )

  // Global `C` shortcut to open Quick-Create Issue modal & `Escape` to close modal/drawer
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (hasOpenFloatingPopup()) return
        if (createOpen) {
          event.preventDefault()
          closeCreateModal()
          return
        }
        if (confirmDeleteId) {
          event.preventDefault()
          setConfirmDeleteId(null)
          return
        }
        if (selectedId) {
          event.preventDefault()
          setSelectedId(null)
          return
        }
        return
      }
      if (
        createOpen ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.key.toLowerCase() !== 'c'
      ) {
        return
      }
      const target = event.target instanceof HTMLElement ? event.target : null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          target.closest('[contenteditable="true"]'))
      ) {
        return
      }
      event.preventDefault()
      openCreateModal('todo')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeCreateModal, confirmDeleteId, createOpen, openCreateModal, selectedId])

  // Focus trap inside Quick-Create modal
  useEffect(() => {
    if (!createOpen) return
    const dialogEl = createModalRef.current
    if (!dialogEl) return
    const onTrapKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const focusables = Array.from(
        dialogEl.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null)
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (!first || !last) return
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    dialogEl.addEventListener('keydown', onTrapKeyDown)
    return () => dialogEl.removeEventListener('keydown', onTrapKeyDown)
  }, [createOpen])

  // Signed-in bootstrap via POST /api/tasks/bootstrap + Firestore subscription (supports empty task list!)
  useEffect(() => {
    if (!user) {
      bootstrapDoneRef.current = false
      setSyncLabel('local')
      setSyncError(null)
      return
    }

    let cancelled = false
    bootstrapDoneRef.current = false

    const applyDocs = (docs: readonly RawWorkIssueDoc[]) => {
      const normalized: WorkIssue[] = []
      docs.forEach((doc, idx) => {
        const parsed = normalizeWorkIssue(doc, idx + 1)
        if (parsed) normalized.push(parsed)
      })
      setIssues(sortIssuesByOrder(normalized))
    }

    void apiRequest<BootstrapTasksResponse>('/api/tasks/bootstrap', {
      method: 'POST',
      requireAuth: true
    })
      .then((res) => {
        if (cancelled) return
        bootstrapDoneRef.current = true
        if (Array.isArray(res.tasks)) {
          applyDocs(res.tasks)
        }
        setSyncLabel('synced')
        setSyncError(null)
      })
      .catch((err) => {
        // Why: Report bootstrap failure explicitly instead of masking offline/auth errors.
        if (cancelled) return
        bootstrapDoneRef.current = true
        setSyncLabel('error')
        setSyncError(err instanceof Error ? err.message : 'Failed to sync tasks')
      })

    const unsub = subscribeOwnedCollection<RawWorkIssueDoc>(
      'tasks',
      user.uid,
      (docs) => {
        if (cancelled) return
        if (docs.length === 0 && !bootstrapDoneRef.current) return
        applyDocs(docs)
        setSyncLabel('synced')
        setSyncError(null)
      },
      (err) => {
        if (cancelled) return
        setSyncLabel('error')
        setSyncError(err.message)
      }
    )

    return () => {
      cancelled = true
      unsub()
    }
  }, [user])

  // Single FastAPI write path: PUT /api/tasks/{id}
  const persistIssue = useCallback(
    async (issue: WorkIssue) => {
      if (!user) return
      setSyncLabel('saving')
      try {
        await apiRequest(`/api/tasks/${encodeURIComponent(issue.id)}`, {
          method: 'PUT',
          requireAuth: true,
          body: buildIssuePayload(issue)
        })
        setSyncLabel('synced')
        setSyncError(null)
      } catch (err) {
        // Why: Surface save failures visibly so users never lose edits silently.
        setSyncLabel('error')
        setSyncError(err instanceof Error ? err.message : 'Failed to save issue')
      }
    },
    [user]
  )

  const persistMove = useCallback(
    async (taskId: string, status: IssueStatus, order: number, sprint?: string) => {
      if (!user) return
      setSyncLabel('saving')
      try {
        await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/move`, {
          method: 'PATCH',
          requireAuth: true,
          body: { status, order, sprint: sprint ?? null }
        })
        setSyncLabel('synced')
        setSyncError(null)
      } catch (err) {
        // Why: Report drag-move persistence errors visibly.
        setSyncLabel('error')
        setSyncError(err instanceof Error ? err.message : 'Failed to move issue')
      }
    },
    [user]
  )

  const handleDeleteIssue = useCallback(
    async (id: string) => {
      setConfirmDeleteId(null)
      setIssues((prev) => prev.filter((item) => item.id !== id))
      setSelectedId((prev) => (prev === id ? null : prev))
      if (!user) return
      setSyncLabel('saving')
      try {
        await apiRequest(`/api/tasks/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          requireAuth: true
        })
        setSyncLabel('synced')
        setSyncError(null)
      } catch (err) {
        // Why: Report delete persistence errors visibly.
        setSyncLabel('error')
        setSyncError(err instanceof Error ? err.message : 'Failed to delete issue')
      }
    },
    [user]
  )

  const selectedIssue = useMemo(
    () => issues.find((item) => item.id === selectedId) ?? null,
    [issues, selectedId]
  )

  // Keep title & description drafts synced and flush pending debounced edits when switching issues
  const lastSelectedIdRef = useRef<string | null>(null)
  const flushPendingDescriptionRef = useRef<() => void>(() => {})
  useEffect(() => {
    const nextId = selectedIssue?.id ?? null
    if (nextId !== lastSelectedIdRef.current) {
      flushPendingDescriptionRef.current()
      lastSelectedIdRef.current = nextId
      setDescriptionDraft(selectedIssue?.description ?? '')
      setNewSubtaskTitle('')
      setConfirmDeleteId(null)
    }
  }, [selectedIssue])

  useEffect(() => {
    setTitleDraft(selectedIssue?.title ?? '')
  }, [selectedIssue?.id, selectedIssue?.title])

  useEffect(
    () => () => {
      flushPendingDescriptionRef.current()
    },
    []
  )

  // FilterBar facets & rule evaluation
  const filterFacets = useMemo<readonly FilterFacet[]>(() => {
    const tagCounts = new Map<string, number>()
    for (const issue of issues) {
      for (const tag of issue.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
      }
    }
    return [
      {
        id: 'sprint',
        label: 'Cycle',
        kind: 'select',
        options: cycleOptions.map((cycle) => ({
          value: cycle,
          label: cycle,
          count: issues.filter((i) => i.sprint === cycle).length
        }))
      },
      {
        id: 'priority',
        label: 'Priority',
        kind: 'multi-select',
        options: [
          {
            value: 'urgent',
            label: 'Urgent',
            color: '#ef4444',
            count: issues.filter((i) => i.priority === 'urgent').length
          },
          {
            value: 'high',
            label: 'High',
            color: '#f59e0b',
            count: issues.filter((i) => i.priority === 'high').length
          },
          {
            value: 'medium',
            label: 'Medium',
            color: '#6366f1',
            count: issues.filter((i) => i.priority === 'medium').length
          },
          {
            value: 'low',
            label: 'Low',
            color: '#64748b',
            count: issues.filter((i) => i.priority === 'low').length
          }
        ]
      },
      {
        id: 'assignee',
        label: 'Assignee',
        kind: 'multi-select',
        options: assigneeOptions.map((name) => ({
          value: name,
          label: name,
          count: issues.filter((i) => i.assignee === name).length
        }))
      },
      {
        id: 'issueType',
        label: 'Type',
        kind: 'multi-select',
        options: [
          {
            value: 'feature',
            label: 'Feature',
            count: issues.filter((i) => i.issueType === 'feature').length
          },
          {
            value: 'bug',
            label: 'Bug',
            count: issues.filter((i) => i.issueType === 'bug').length
          },
          {
            value: 'chore',
            label: 'Chore',
            count: issues.filter((i) => i.issueType === 'chore').length
          }
        ]
      },
      {
        id: 'tags',
        label: 'Tag',
        kind: 'multi-select',
        options: [...tagCounts.entries()]
          .toSorted((a, b) => a[0].localeCompare(b[0]))
          .map(([tag, count]) => ({ value: tag, label: tag, count }))
      }
    ]
  }, [assigneeOptions, cycleOptions, issues])

  const filterGetters = useMemo<FilterBarGetters<WorkIssue>>(
    () => ({
      fields: {
        sprint: (item) => item.sprint,
        priority: (item) => item.priority,
        assignee: (item) => item.assignee,
        issueType: (item) => item.issueType,
        tags: (item) => item.tags,
        status: (item) => item.status
      },
      getSearchText: (item) => [
        item.identifier,
        item.title,
        item.description,
        item.assignee,
        item.sprint,
        item.issueType,
        ...item.tags
      ],
      getSortValue: (item, field) => {
        if (field === 'order') return item.order
        if (field === 'estimate') return item.estimate
        if (field === 'dueDate') return item.dueDate ?? '9999-12-31'
        return item.identifier
      },
      sortComparators: {
        priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
        order: (a, b) =>
          a.order !== b.order
            ? a.order - b.order
            : a.identifier.localeCompare(b.identifier, undefined, { numeric: true })
      }
    }),
    []
  )

  const sortedAllIssues = useMemo(
    () =>
      applyFilterBarRules(issues, { rules: [], searchQuery: '', sort: filterSort }, filterGetters),
    [filterGetters, filterSort, issues]
  )

  const filteredIssues = useMemo(
    () =>
      applyFilterBarRules(
        issues,
        { rules: filterRules, searchQuery: filterQuery, sort: filterSort },
        filterGetters
      ),
    [filterGetters, filterQuery, filterRules, filterSort, issues]
  )

  const hasActiveFilters = filterRules.length > 0 || filterQuery.trim().length > 0
  const filteredIdSet = useMemo(
    () => new Set(filteredIssues.map((issue) => issue.id)),
    [filteredIssues]
  )

  // Sprint velocity & WIP limit metrics
  const velocityMetrics = useMemo(() => {
    let totalPts = 0
    let donePts = 0
    let doneCount = 0
    let inProgressCount = 0
    let reviewCount = 0
    for (const issue of filteredIssues) {
      totalPts += issue.estimate
      if (issue.status === 'done') {
        donePts += issue.estimate
        doneCount += 1
      } else if (issue.status === 'in-progress') {
        inProgressCount += 1
      } else if (issue.status === 'review') {
        reviewCount += 1
      }
    }
    const pct = totalPts > 0 ? Math.round((donePts / totalPts) * 100) : 0

    // WIP check across all workspace issues per column wipLimit
    const wipAlerts: string[] = []
    for (const col of COLUMNS) {
      if (!col.wipLimit) continue
      const count = issues.filter((i) => i.status === col.id).length
      if (count > col.wipLimit) {
        wipAlerts.push(`${col.title} ${count}/${col.wipLimit}`)
      }
    }
    return { totalPts, donePts, doneCount, inProgressCount, reviewCount, pct, wipAlerts }
  }, [filteredIssues, issues])

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), [])

  // Build Kanban cards with clean plain-text previews, compact due dates, and story-point tag badges
  const kanbanCards = useMemo<readonly KanbanCardData[]>(
    () =>
      sortedAllIssues.map((issue) => ({
        id: issue.id,
        columnId: issue.status,
        identifier: issue.identifier,
        title: issue.title,
        description: stripMarkdownForPreview(issue.description),
        priority: issue.priority,
        assignee: issue.assignee,
        dueDate: formatCompactDueDate(issue.dueDate),
        overdue: Boolean(issue.dueDate && issue.status !== 'done' && issue.dueDate < todayIso),
        subtasks:
          issue.subtasks.length > 0
            ? {
                completed: issue.subtasks.filter((s) => s.done).length,
                total: issue.subtasks.length
              }
            : undefined,
        commentCount: issue.comments.length,
        tags: [
          { id: `type:${issue.issueType}`, label: ISSUE_TYPE_META[issue.issueType].label },
          { id: `pts:${issue.estimate}`, label: `${issue.estimate}pt` },
          ...issue.tags.map((t) => ({ id: t, label: t }))
        ]
      })),
    [sortedAllIssues, todayIso]
  )

  // Drag-move with real fractional ordering + PATCH /api/tasks/{id}/move
  const handleCardMove = useCallback(
    (event: KanbanCardMoveEvent) => {
      const nextStatus = isIssueStatus(event.toColumnId) ? event.toColumnId : null
      if (!nextStatus) return
      const current = issuesRef.current
      const moving = current.find((item) => item.id === event.cardId)
      if (!moving) return

      const destPeers = current
        .filter((item) => item.status === nextStatus && item.id !== event.cardId)
        .toSorted((a, b) => a.order - b.order)

      const clampedIdx = Math.max(0, Math.min(destPeers.length, event.toIndex))
      let nextOrder: number
      if (destPeers.length === 0) {
        nextOrder = 100
      } else if (clampedIdx === 0) {
        const firstOrder = destPeers[0]?.order ?? 100
        nextOrder = firstOrder > 2 ? Number((firstOrder / 2).toFixed(4)) : firstOrder - 100
      } else if (clampedIdx >= destPeers.length) {
        const lastOrder = destPeers[destPeers.length - 1]?.order ?? 100
        nextOrder = lastOrder + 100
      } else {
        const prevOrder = destPeers[clampedIdx - 1]?.order ?? 0
        const afterOrder = destPeers[clampedIdx]?.order ?? prevOrder + 100
        nextOrder = Number(((prevOrder + afterOrder) / 2).toFixed(4))
      }

      const nowIso = new Date().toISOString()
      setIssues((prev) =>
        sortIssuesByOrder(
          prev.map((item) =>
            item.id === event.cardId
              ? { ...item, status: nextStatus, order: nextOrder, updatedAt: nowIso }
              : item
          )
        )
      )
      void persistMove(event.cardId, nextStatus, nextOrder, moving.sprint)
    },
    [persistMove]
  )

  // Create issue (inline Kanban column composer or Quick-Create modal)
  const createIssueRecord = useCallback(
    (draft: CreateIssueDraft) => {
      const current = issuesRef.current
      const { id, identifier } = computeNextIssueIdentity(current)
      const colOrders = current.filter((i) => i.status === draft.status).map((i) => i.order)
      const minOrder = colOrders.length > 0 ? Math.min(...colOrders) : 200
      const order = minOrder > 2 ? Number((minOrder / 2).toFixed(4)) : minOrder - 100

      const created: WorkIssue = {
        id,
        identifier,
        title: draft.title.trim() || `New issue ${identifier}`,
        description: draft.description,
        issueType: draft.issueType,
        status: draft.status,
        priority: draft.priority,
        assignee: draft.assignee.trim() || 'Unassigned',
        sprint: draft.sprint.trim() || 'Cycle 18',
        estimate: Math.max(0, Math.min(100, draft.estimate)),
        dueDate: draft.dueDate.trim() || undefined,
        order,
        tags: draft.tags,
        subtasks: [],
        comments: [],
        updatedAt: new Date().toISOString()
      }

      setIssues((prev) => sortIssuesByOrder([created, ...prev]))
      setSelectedId(created.id)
      void persistIssue(created)
    },
    [persistIssue]
  )

  const handleKanbanCreate = useCallback(
    (event: KanbanCardCreateEvent) => {
      const status = isIssueStatus(event.columnId) ? event.columnId : 'todo'
      const inherited = extractFilterDefaults(filterRules)
      createIssueRecord({
        title: event.title,
        description: '',
        issueType: inherited.issueType ?? 'feature',
        status,
        priority: inherited.priority ?? 'medium',
        assignee: currentAuthorName,
        sprint: inherited.sprint ?? 'Cycle 18',
        estimate: 2,
        dueDate: '',
        tags: []
      })
    },
    [createIssueRecord, currentAuthorName, filterRules]
  )

  const handleSubmitCreateModal = useCallback(
    (event?: FormEvent) => {
      event?.preventDefault()
      if (!createDraft.title.trim()) return
      createIssueRecord(createDraft)
      closeCreateModal()
    },
    [closeCreateModal, createDraft, createIssueRecord]
  )

  // Mutate and persist an existing issue
  const updateIssue = useCallback(
    (issueId: string, updater: (prev: WorkIssue) => WorkIssue) => {
      let nextIssue: WorkIssue | null = null
      setIssues((prev) =>
        sortIssuesByOrder(
          prev.map((item) => {
            if (item.id !== issueId) return item
            nextIssue = { ...updater(item), updatedAt: new Date().toISOString() }
            return nextIssue
          })
        )
      )
      if (nextIssue) {
        void persistIssue(nextIssue)
      }
    },
    [persistIssue]
  )

  const handleCommitTitleDraft = useCallback(() => {
    if (!selectedIssue) return
    const trimmed = titleDraft.trim()
    if (!trimmed) {
      setTitleDraft(selectedIssue.title)
      return
    }
    if (trimmed !== selectedIssue.title) {
      updateIssue(selectedIssue.id, (prev) => ({ ...prev, title: trimmed }))
    }
  }, [selectedIssue, titleDraft, updateIssue])

  const handleInspectorChange = useCallback(
    (key: string, nextValue: unknown) => {
      if (!selectedIssue) return
      updateIssue(selectedIssue.id, (prev) => ({
        ...prev,
        status: key === 'status' && isIssueStatus(nextValue) ? nextValue : prev.status,
        priority: key === 'priority' && isPriority(nextValue) ? nextValue : prev.priority,
        assignee: key === 'assignee' && typeof nextValue === 'string' ? nextValue : prev.assignee,
        sprint: key === 'sprint' && typeof nextValue === 'string' ? nextValue : prev.sprint,
        issueType: key === 'issueType' && isIssueType(nextValue) ? nextValue : prev.issueType,
        estimate:
          key === 'estimate' && typeof nextValue === 'number' && Number.isFinite(nextValue)
            ? Math.max(0, Math.min(100, nextValue))
            : prev.estimate,
        dueDate:
          key === 'dueDate' && typeof nextValue === 'string'
            ? nextValue.trim() || undefined
            : prev.dueDate,
        tags:
          key === 'tags' && Array.isArray(nextValue)
            ? nextValue.filter((v): v is string => typeof v === 'string')
            : prev.tags
      }))
    },
    [selectedIssue, updateIssue]
  )

  flushPendingDescriptionRef.current = () => {
    if (descriptionSaveTimerRef.current !== null) {
      window.clearTimeout(descriptionSaveTimerRef.current)
      descriptionSaveTimerRef.current = null
    }
    const pending = pendingDescriptionRef.current
    if (pending) {
      pendingDescriptionRef.current = null
      updateIssue(pending.id, (prev) => ({ ...prev, description: pending.value }))
    }
  }

  const handleDescriptionChange = useCallback(
    (nextMarkdown: string) => {
      setDescriptionDraft(nextMarkdown)
      if (!selectedIssue) return
      const targetId = selectedIssue.id
      pendingDescriptionRef.current = { id: targetId, value: nextMarkdown }
      if (descriptionSaveTimerRef.current !== null) {
        window.clearTimeout(descriptionSaveTimerRef.current)
      }
      descriptionSaveTimerRef.current = window.setTimeout(() => {
        descriptionSaveTimerRef.current = null
        const pending = pendingDescriptionRef.current
        if (pending && pending.id === targetId) {
          pendingDescriptionRef.current = null
          updateIssue(targetId, (prev) => ({ ...prev, description: pending.value }))
        }
      }, 650)
    },
    [selectedIssue, updateIssue]
  )

  const handleDescriptionSaveNow = useCallback(
    (markdown: string) => {
      if (!selectedIssue) return
      if (descriptionSaveTimerRef.current !== null) {
        window.clearTimeout(descriptionSaveTimerRef.current)
        descriptionSaveTimerRef.current = null
      }
      pendingDescriptionRef.current = null
      setDescriptionDraft(markdown)
      updateIssue(selectedIssue.id, (prev) => ({ ...prev, description: markdown }))
    },
    [selectedIssue, updateIssue]
  )

  // Sub-tasks checklist CRUD
  const handleToggleSubtask = useCallback(
    (subtaskId: string) => {
      if (!selectedIssue) return
      updateIssue(selectedIssue.id, (prev) => ({
        ...prev,
        subtasks: prev.subtasks.map((st) => (st.id === subtaskId ? { ...st, done: !st.done } : st))
      }))
    },
    [selectedIssue, updateIssue]
  )

  const handleAddSubtask = useCallback(
    (event: FormEvent) => {
      event.preventDefault()
      const title = newSubtaskTitle.trim()
      if (!selectedIssue || !title) return
      const created: WorkSubtask = {
        id: `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        title,
        done: false
      }
      setNewSubtaskTitle('')
      updateIssue(selectedIssue.id, (prev) => ({
        ...prev,
        subtasks: [...prev.subtasks, created]
      }))
    },
    [newSubtaskTitle, selectedIssue, updateIssue]
  )

  const handleDeleteSubtask = useCallback(
    (subtaskId: string) => {
      if (!selectedIssue) return
      updateIssue(selectedIssue.id, (prev) => ({
        ...prev,
        subtasks: prev.subtasks.filter((st) => st.id !== subtaskId)
      }))
    },
    [selectedIssue, updateIssue]
  )

  // Comments thread submission via POST /api/tasks/{id}/comments
  const handleAddComment = useCallback(
    async (text: string) => {
      const body = text.trim()
      if (!selectedIssue || !body) return
      const targetId = selectedIssue.id
      const authorInitials = initialsFromName(currentAuthorName)
      const optimistic: WorkComment = {
        id: `cmt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        authorName: currentAuthorName,
        authorInitials,
        body,
        createdAt: new Date().toISOString()
      }

      setIssues((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? { ...item, comments: [...item.comments, optimistic], updatedAt: optimistic.createdAt }
            : item
        )
      )

      if (!user) return
      setSyncLabel('saving')
      try {
        const updatedRaw = await apiRequest<RawWorkIssueDoc>(
          `/api/tasks/${encodeURIComponent(targetId)}/comments`,
          {
            method: 'POST',
            requireAuth: true,
            body: {
              body,
              authorName: currentAuthorName,
              authorInitials
            }
          }
        )
        const normalized = normalizeWorkIssue(updatedRaw, 1)
        if (normalized) {
          setIssues((prev) => prev.map((item) => (item.id === targetId ? normalized : item)))
        }
        setSyncLabel('synced')
        setSyncError(null)
      } catch (err) {
        // Why: Surface comment submission errors explicitly instead of failing silently.
        setSyncLabel('error')
        setSyncError(err instanceof Error ? err.message : 'Failed to post comment')
      }
    },
    [currentAuthorName, selectedIssue, user]
  )

  const handleEditComment = useCallback(
    (commentId: string, nextBody: string) => {
      const trimmed = nextBody.trim()
      if (!selectedIssue || !trimmed) return
      updateIssue(selectedIssue.id, (prev) => ({
        ...prev,
        comments: prev.comments.map((c) => (c.id === commentId ? { ...c, body: trimmed } : c))
      }))
    },
    [selectedIssue, updateIssue]
  )

  const handleDeleteComment = useCallback(
    (commentId: string) => {
      if (!selectedIssue) return
      updateIssue(selectedIssue.id, (prev) => ({
        ...prev,
        comments: prev.comments.filter((c) => c.id !== commentId)
      }))
    },
    [selectedIssue, updateIssue]
  )

  const commentMessages = useMemo<readonly ChatMessageItem[]>(() => {
    if (!selectedIssue) return []
    return selectedIssue.comments.map((comment) => ({
      id: comment.id,
      author: {
        id: comment.authorName.toLowerCase().replace(/\s+/g, '-'),
        name: comment.authorName,
        initials: comment.authorInitials
      },
      body: comment.body,
      createdAt: comment.createdAt,
      isOwn: comment.authorName === currentAuthorName
    }))
  }, [currentAuthorName, selectedIssue])

  const mentionCandidates = useMemo<readonly ChatMentionCandidate[]>(
    () =>
      assigneeOptions
        .filter((name) => name !== 'Unassigned')
        .map((name) => ({
          id: name.toLowerCase().replace(/\s+/g, '-'),
          label: name,
          initials: initialsFromName(name),
          kind: 'user'
        })),
    [assigneeOptions]
  )

  // Typed inline-editable DataGrid columns (`select` | `number` | `text`)
  const gridColumns = useMemo<readonly DataGridColumn<WorkIssue>[]>(
    () => [
      {
        id: 'identifier',
        header: 'Key',
        accessorKey: 'identifier',
        width: 96,
        pinned: 'left',
        sortable: true,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              setSelectedId(row.id)
            }}
            title={`Open ${row.identifier} details`}
            className="inline-flex items-center gap-1 rounded-kumi-sm font-mono text-[11px] font-semibold text-kumi-fg-muted transition-colors hover:text-kumi-ring hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
          >
            <span>{row.identifier}</span>
          </button>
        )
      },
      {
        id: 'issueType',
        header: 'Type',
        accessorKey: 'issueType',
        width: 96,
        sortable: true,
        editable: true,
        editKind: 'select',
        editOptions: [
          { value: 'feature', label: 'Feature' },
          { value: 'bug', label: 'Bug' },
          { value: 'chore', label: 'Chore' }
        ],
        cell: ({ row }) => {
          const meta = ISSUE_TYPE_META[row.issueType]
          return (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${meta.pillClass}`}
            >
              {renderIssueTypeIcon(row.issueType, 10.5)}
              <span>{meta.label}</span>
            </span>
          )
        }
      },
      {
        id: 'title',
        header: 'Issue',
        accessorKey: 'title',
        width: 360,
        minWidth: 240,
        sortable: true,
        editable: true,
        editKind: 'text',
        cell: ({ row }) => (
          <div className="group/title flex w-full min-w-0 items-center justify-between gap-2">
            <span className="truncate font-medium text-kumi-fg">{row.title}</span>
            <button
              type="button"
              aria-label={`Inspect ${row.identifier}`}
              title={`Open ${row.identifier} details`}
              onClick={(event) => {
                event.stopPropagation()
                setSelectedId(row.id)
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted opacity-0 transition-opacity group-hover/title:opacity-100 hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:opacity-100"
            >
              <PanelRightOpen size={12} aria-hidden="true" />
            </button>
          </div>
        )
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        width: 120,
        sortable: true,
        editable: true,
        editKind: 'select',
        editOptions: [
          { value: 'backlog', label: 'Backlog' },
          { value: 'todo', label: 'Todo' },
          { value: 'in-progress', label: 'In Progress' },
          { value: 'review', label: 'In Review' },
          { value: 'done', label: 'Done' }
        ],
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
        width: 96,
        sortable: true,
        editable: true,
        editKind: 'select',
        editOptions: [
          { value: 'urgent', label: 'Urgent' },
          { value: 'high', label: 'High' },
          { value: 'medium', label: 'Medium' },
          { value: 'low', label: 'Low' }
        ],
        sortFn: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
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
        width: 132,
        sortable: true,
        editable: true,
        editKind: 'select',
        editOptions: assigneeOptions.map((name) => ({ value: name, label: name }))
      },
      {
        id: 'sprint',
        header: 'Cycle',
        accessorKey: 'sprint',
        width: 100,
        sortable: true,
        editable: true,
        editKind: 'select',
        editOptions: cycleOptions.map((cycle) => ({ value: cycle, label: cycle }))
      },
      {
        id: 'estimate',
        header: 'Points',
        accessorKey: 'estimate',
        width: 78,
        align: 'end',
        numeric: true,
        sortable: true,
        editable: true,
        editKind: 'number',
        editValue: (row) => String(row.estimate),
        cell: ({ row }) => <span className="font-mono text-xs">{row.estimate} pt</span>
      },
      {
        id: 'dueDate',
        header: 'Due',
        accessorKey: 'dueDate',
        width: 96,
        sortable: true,
        editable: true,
        editKind: 'text',
        editValue: (row) => row.dueDate ?? '',
        cell: ({ row }) => (
          <span
            title={row.dueDate ?? undefined}
            className={`font-mono text-[11px] ${
              row.dueDate && row.status !== 'done' && row.dueDate < todayIso
                ? 'font-semibold text-kumi-danger'
                : 'text-kumi-fg-muted'
            }`}
          >
            {formatCompactDueDate(row.dueDate) ?? '—'}
          </span>
        )
      },
      {
        id: 'activity',
        header: 'Progress',
        width: 100,
        accessorFn: (row) => row.subtasks.length + row.comments.length,
        cell: ({ row }) => {
          const doneSub = row.subtasks.filter((s) => s.done).length
          return (
            <div className="inline-flex items-center gap-2 font-mono text-[11px] text-kumi-fg-muted">
              {row.subtasks.length > 0 ? (
                <span className="inline-flex items-center gap-0.5">
                  <ListChecks size={11} />
                  {doneSub}/{row.subtasks.length}
                </span>
              ) : null}
              {row.comments.length > 0 ? (
                <span className="inline-flex items-center gap-0.5">
                  <MessageSquare size={11} />
                  {row.comments.length}
                </span>
              ) : null}
              {row.subtasks.length === 0 && row.comments.length === 0 ? <span>—</span> : null}
            </div>
          )
        }
      }
    ],
    [assigneeOptions, cycleOptions, todayIso]
  )

  const nextIdentityPreview = useMemo(() => computeNextIssueIdentity(issues), [issues])

  const selectedSubtaskDone = selectedIssue
    ? selectedIssue.subtasks.filter((s) => s.done).length
    : 0
  const selectedSubtaskTotal = selectedIssue ? selectedIssue.subtasks.length : 0
  const selectedSubtaskPct =
    selectedSubtaskTotal > 0 ? Math.round((selectedSubtaskDone / selectedSubtaskTotal) * 100) : 0

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg">
      {/* Top Studio Bar with Integrated Sprint Velocity & WIP Pill */}
      <header className="flex h-11.5 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <TaskViewBackButton compact />
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <span className="truncate text-[13px] font-semibold tracking-tight text-kumi-fg">
            Beacon — Cycle 18
          </span>

          {/* Compact Integrated Sprint Velocity & WIP Status */}
          <span className="hidden h-4 w-px bg-kumi-border md:inline-block" aria-hidden="true" />
          <div className="hidden items-center gap-2 md:flex">
            <span className="font-mono text-[11px] text-kumi-fg-muted">
              {velocityMetrics.donePts}/{velocityMetrics.totalPts} pts · {velocityMetrics.pct}%
            </span>
            <div
              role="progressbar"
              aria-label="Cycle story points completion"
              aria-valuenow={velocityMetrics.pct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1.5 w-16 overflow-hidden rounded-full bg-kumi-border/70"
            >
              <div
                className="h-full rounded-full bg-kumi-success transition-[width] duration-200"
                style={{ width: `${velocityMetrics.pct}%` }}
              />
            </div>
            {velocityMetrics.wipAlerts.length > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-kumi-warning/40 bg-kumi-warning/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-kumi-warning">
                <AlertTriangle size={10.5} aria-hidden="true" />
                <span>WIP exceeded: {velocityMetrics.wipAlerts.join(', ')}</span>
              </span>
            ) : (
              <span className="hidden items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface-subtle/60 px-2 py-0.5 font-mono text-[10px] text-kumi-fg-muted lg:inline-flex">
                <Check size={10} className="text-kumi-success" aria-hidden="true" />
                <span>WIP healthy</span>
              </span>
            )}
          </div>

          {syncLabel !== 'local' ? (
            <span
              title={syncError ?? undefined}
              className={`hidden items-center gap-1 font-mono text-[10px] xl:inline-flex ${
                syncLabel === 'error' ? 'text-kumi-danger' : 'text-kumi-fg-muted'
              }`}
            >
              <Cloud size={11} className={syncLabel === 'synced' ? 'text-kumi-success' : ''} />
              {syncLabel === 'saving'
                ? 'Saving…'
                : syncLabel === 'synced'
                  ? 'Synced'
                  : 'Sync error'}
            </span>
          ) : null}
        </div>

        <div className="flex flex-shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => openCreateModal('todo')}
            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-2.5 text-[11.5px] font-semibold text-kumi-accent-fg transition-opacity hover:opacity-90"
          >
            <Plus size={12.5} aria-hidden="true" />
            <span>New Issue</span>
            <kbd className="hidden rounded border border-current/25 bg-current/10 px-1 font-mono text-[9.5px] sm:inline">
              C
            </kbd>
          </button>

          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <AccountStatusButton compact />
          <QuickThemeControls />
        </div>
      </header>

      {/* Unified FilterBar (Facets, Presets, Sort, and Native Board | Table View Switcher) */}
      <div className="flex-shrink-0 border-b border-kumi-border bg-kumi-surface px-3 py-2">
        <FilterBar
          facets={filterFacets}
          rules={filterRules}
          onRulesChange={(next) => {
            setFilterRules(next)
            setActivePresetId(null)
          }}
          searchQuery={filterQuery}
          onSearchQueryChange={(next) => {
            setFilterQuery(next)
            setActivePresetId(null)
          }}
          sortOptions={SORT_OPTIONS}
          sort={filterSort}
          onSortChange={handleFilterSortChange}
          presets={FILTER_PRESETS}
          activePresetId={activePresetId === 'all' ? null : activePresetId}
          onApplyPreset={(preset) => {
            setActivePresetId(preset.id)
            syncGridSortFromFilter(preset.sort ?? { field: 'order', direction: 'asc' })
          }}
          views={VIEW_OPTIONS}
          activeView={viewMode}
          onActiveViewChange={(nextView) => {
            if (nextView === 'board' || nextView === 'table') {
              void navigate({ search: { view: nextView }, replace: true })
            }
          }}
          onClearAll={() => {
            setFilterRules([])
            setFilterQuery('')
            setFilterSort({ field: 'order', direction: 'asc' })
            setGridSorting([])
            setActivePresetId('all')
          }}
          resultCount={filteredIssues.length}
          totalCount={issues.length}
          density="compact"
          labels={{ searchPlaceholder: 'Search issues…' }}
          className="border-0 bg-transparent p-0"
        />
      </div>

      {/* Main Workspace: Board or Table + Resizable Issue Detail Drawer */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="min-w-0 flex-1 overflow-hidden">
          {viewMode === 'board' ? (
            <KanbanBoard
              columns={COLUMNS}
              cards={kanbanCards}
              toolbar={false}
              allowCreate={false}
              selectedCardId={selectedId}
              filterCard={hasActiveFilters ? (card) => filteredIdSet.has(card.id) : undefined}
              renderColumnHeaderActions={(column) => (
                <button
                  type="button"
                  aria-label={`Add issue to ${column.title}`}
                  title={`New issue in ${column.title}`}
                  onClick={() => openCreateModal(isIssueStatus(column.id) ? column.id : 'todo')}
                  className="kumi-kanban-icon-btn"
                >
                  <Plus size={14} aria-hidden="true" />
                </button>
              )}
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
              rows={sortedAllIssues}
              columns={gridColumns}
              getRowId={(row) => row.id}
              toolbar={false}
              sorting={gridSorting}
              onSortingChange={handleGridSortingChange}
              filterRow={hasActiveFilters ? (row) => filteredIdSet.has(row.id) : undefined}
              selectionMode="single"
              selectedRowIds={selectedId ? [selectedId] : []}
              onSelectedRowIdsChange={(ids) => setSelectedId(ids[0] ?? null)}
              onCellCommit={(row, columnId, nextValue) => {
                updateIssue(row.id, (prev) => {
                  switch (columnId) {
                    case 'title':
                      return nextValue.trim() ? { ...prev, title: nextValue.trim() } : prev
                    case 'issueType':
                      return isIssueType(nextValue) ? { ...prev, issueType: nextValue } : prev
                    case 'status':
                      return isIssueStatus(nextValue) ? { ...prev, status: nextValue } : prev
                    case 'priority':
                      return isPriority(nextValue) ? { ...prev, priority: nextValue } : prev
                    case 'assignee':
                      return { ...prev, assignee: nextValue.trim() || 'Unassigned' }
                    case 'sprint':
                      return { ...prev, sprint: nextValue.trim() || 'Cycle 18' }
                    case 'estimate': {
                      const num = Number(nextValue)
                      return Number.isFinite(num)
                        ? { ...prev, estimate: Math.max(0, Math.min(100, num)) }
                        : prev
                    }
                    case 'dueDate':
                      return { ...prev, dueDate: nextValue.trim() || undefined }
                    default:
                      return prev
                  }
                })
              }}
              className="h-full border-0"
            />
          )}
        </div>

        {/* Rich Issue Detail Drawer */}
        {selectedIssue ? (
          <Content
            surface="default"
            shadow="none"
            scrollable={false}
            resizable={['left']}
            defaultWidth={480}
            minWidth={380}
            maxResizeWidth={680}
            padding="none"
            className="h-full flex-shrink-0 border-s border-kumi-border bg-kumi-surface"
          >
            <div className="flex h-full flex-col overflow-hidden">
              {/* Drawer Header */}
              <div className="flex h-10 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border px-3.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-kumi-fg">
                    {selectedIssue.identifier}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${ISSUE_TYPE_META[selectedIssue.issueType].pillClass}`}
                  >
                    {renderIssueTypeIcon(selectedIssue.issueType, 10.5)}
                    <span>{ISSUE_TYPE_META[selectedIssue.issueType].label}</span>
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {confirmDeleteId === selectedIssue.id ? (
                    <div className="inline-flex items-center gap-1 rounded-kumi-sm border border-kumi-danger/40 bg-kumi-danger/10 px-1.5 py-0.5">
                      <span className="text-[10.5px] font-medium text-kumi-danger">Delete?</span>
                      <button
                        type="button"
                        onClick={() => {
                          void handleDeleteIssue(selectedIssue.id)
                        }}
                        className="rounded-[3px] bg-kumi-danger px-1.5 py-0.5 text-[10px] font-semibold text-kumi-bg transition-opacity hover:opacity-90"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-[3px] px-1 py-0.5 text-[10px] font-medium text-kumi-fg-muted hover:text-kumi-fg"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label="Delete issue"
                      title="Delete issue"
                      onClick={() => setConfirmDeleteId(selectedIssue.id)}
                      className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Close issue details"
                    title="Close issue details (Esc)"
                    onClick={() => setSelectedId(null)}
                    className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                  >
                    <X size={13.5} />
                  </button>
                </div>
              </div>

              {/* Drawer Scroll Body */}
              <div className="min-h-0 flex-1 overflow-y-auto">
                {/* Hoisted Full-Width Editable Issue Title */}
                <div className="border-b border-kumi-border px-3.5 py-2.5">
                  <textarea
                    value={titleDraft}
                    rows={Math.max(1, Math.min(3, Math.ceil(titleDraft.trim().length / 62)))}
                    aria-label="Issue title"
                    placeholder="Issue summary…"
                    onChange={(event) => setTitleDraft(event.target.value)}
                    onBlur={handleCommitTitleDraft}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault()
                        handleCommitTitleDraft()
                        event.currentTarget.blur()
                      }
                    }}
                    className="w-full resize-none rounded-kumi-sm border border-transparent bg-transparent px-1 py-0.5 text-[15px] leading-snug font-semibold tracking-tight text-kumi-fg outline-none transition-colors hover:border-kumi-border focus:border-kumi-ring/60 focus:bg-kumi-surface-subtle/40"
                  />
                </div>

                {/* 1. Structured Properties (Primary open, Secondary collapsed cleanly) */}
                <div className="border-b border-kumi-border">
                  <PropertyInspector
                    key={selectedIssue.id}
                    sections={drawerInspectorSections}
                    values={{
                      status: selectedIssue.status,
                      priority: selectedIssue.priority,
                      assignee: selectedIssue.assignee,
                      sprint: selectedIssue.sprint,
                      issueType: selectedIssue.issueType,
                      estimate: selectedIssue.estimate,
                      dueDate: selectedIssue.dueDate ?? '',
                      tags: selectedIssue.tags
                    }}
                    onChange={(_nextValues, detail) =>
                      handleInspectorChange(detail.key, detail.value)
                    }
                    labels={INSPECTOR_LABELS}
                    searchable={false}
                    className="rounded-none border-0"
                  />
                </div>

                {/* 2. Markdown Specification Editor */}
                <section className="flex flex-col gap-2 border-b border-kumi-border p-3.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[11px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                      Specification
                    </h3>
                    <span className="font-mono text-[10px] text-kumi-fg-muted">
                      Markdown · Cmd/Ctrl+S
                    </span>
                  </div>
                  <div className="h-[232px]">
                    <MarkdownEditor
                      key={`spec-${selectedIssue.id}`}
                      value={descriptionDraft}
                      onValueChange={handleDescriptionChange}
                      onSave={handleDescriptionSaveNow}
                      density="compact"
                      showOutlineToggle={false}
                      defaultMode="write"
                      statusBar={false}
                      highlightCode={highlightCodeToHtml}
                      placeholder="Write technical specification, acceptance criteria, or / for blocks…"
                      className="h-full w-full"
                    />
                  </div>
                </section>

                {/* 3. Sub-tasks Checklist */}
                <section className="flex flex-col gap-2.5 border-b border-kumi-border p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ListChecks size={13} className="text-kumi-ring" aria-hidden="true" />
                      <h3 className="text-[11px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                        Sub-tasks
                      </h3>
                    </div>
                    <span className="font-mono text-[11px] text-kumi-fg-muted">
                      {selectedSubtaskDone}/{selectedSubtaskTotal}
                    </span>
                  </div>

                  {selectedSubtaskTotal > 0 ? (
                    <div
                      role="progressbar"
                      aria-label="Sub-task completion"
                      aria-valuenow={selectedSubtaskPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-1.5 w-full overflow-hidden rounded-full bg-kumi-border/65"
                    >
                      <div
                        className="h-full rounded-full bg-kumi-success transition-[width] duration-200"
                        style={{ width: `${selectedSubtaskPct}%` }}
                      />
                    </div>
                  ) : null}

                  {selectedIssue.subtasks.length > 0 ? (
                    <ul className="m-0 flex list-none flex-col gap-1 p-0">
                      {selectedIssue.subtasks.map((subtask) => (
                        <li
                          key={subtask.id}
                          className="group flex items-center justify-between gap-2 rounded-kumi-sm px-1.5 py-1 transition-colors hover:bg-kumi-surface-subtle"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={subtask.done}
                              aria-label={
                                subtask.done
                                  ? `Mark "${subtask.title}" incomplete`
                                  : `Mark "${subtask.title}" complete`
                              }
                              onClick={() => handleToggleSubtask(subtask.id)}
                              className={`inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
                                subtask.done
                                  ? 'border-kumi-success bg-kumi-success text-kumi-bg'
                                  : 'border-kumi-border-strong bg-kumi-surface text-transparent hover:border-kumi-ring'
                              }`}
                            >
                              <Check size={10.5} strokeWidth={2.75} aria-hidden="true" />
                            </button>
                            <span
                              className={`min-w-0 flex-1 text-xs ${
                                subtask.done ? 'text-kumi-fg-muted line-through' : 'text-kumi-fg'
                              }`}
                            >
                              {subtask.title}
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-label={`Delete sub-task ${subtask.title}`}
                            onClick={() => handleDeleteSubtask(subtask.id)}
                            className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted opacity-0 transition-opacity group-hover:opacity-100 hover:bg-kumi-danger/10 hover:text-kumi-danger focus-visible:opacity-100"
                          >
                            <X size={11.5} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="m-0 text-[11.5px] text-kumi-fg-muted">
                      No sub-tasks yet. Break down implementation steps below.
                    </p>
                  )}

                  <form onSubmit={handleAddSubtask} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newSubtaskTitle}
                      onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      placeholder="Add a sub-task…"
                      aria-label="New sub-task title"
                      className="h-7 min-w-0 flex-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-xs text-kumi-fg outline-none placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60"
                    />
                    <button
                      type="submit"
                      disabled={!newSubtaskTitle.trim()}
                      className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-45"
                    >
                      <Plus size={11.5} />
                      <span>Add</span>
                    </button>
                  </form>
                </section>

                {/* 4. Comments Thread powered by @jeryfan/kumi/chat-thread */}
                <section className="flex flex-col gap-2 p-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <MessageSquare size={13} className="text-kumi-ring" aria-hidden="true" />
                      <h3 className="text-[11px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                        Comments
                      </h3>
                    </div>
                    <span className="font-mono text-[11px] text-kumi-fg-muted">
                      {selectedIssue.comments.length}
                    </span>
                  </div>
                  <div className="h-[296px] rounded-kumi-md border border-kumi-border bg-kumi-surface">
                    <ChatThread
                      variant="comments"
                      messages={commentMessages}
                      currentUserId={currentAuthorName.toLowerCase().replace(/\s+/g, '-')}
                      mentions={mentionCandidates}
                      formatTimestamp={formatCommentTimestamp}
                      composerPlaceholder={`Comment on ${selectedIssue.identifier}…`}
                      onSendMessage={(text) => {
                        void handleAddComment(text)
                      }}
                      onEditMessage={handleEditComment}
                      onDeleteMessage={handleDeleteComment}
                      className="h-full"
                    />
                  </div>
                </section>
              </div>
            </div>
          </Content>
        ) : null}
      </div>

      {/* Quick-Create Issue Modal (`C` shortcut or `+ New Issue`) */}
      {createOpen ? (
        <div
          ref={createModalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="beacon-create-issue-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeCreateModal()
          }}
        >
          <Content
            surface="default"
            shadow="lg"
            scrollable={false}
            padding="none"
            className="flex max-h-[88vh] w-full max-w-[640px] flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface"
          >
            <div className="flex h-11 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border px-4">
              <div className="flex items-center gap-2">
                <span className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[11px] font-semibold text-kumi-fg-muted">
                  {nextIdentityPreview.identifier}
                </span>
                <h2
                  id="beacon-create-issue-title"
                  className="m-0 text-sm font-semibold text-kumi-fg"
                >
                  Create Issue
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close create issue modal"
                onClick={closeCreateModal}
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <X size={14} />
              </button>
            </div>

            <form
              onSubmit={handleSubmitCreateModal}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault()
                  handleSubmitCreateModal()
                }
              }}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="border-b border-kumi-border px-4 py-3">
                  <input
                    type="text"
                    autoFocus
                    required
                    value={createDraft.title}
                    onChange={(event) =>
                      setCreateDraft((prev) => ({ ...prev, title: event.target.value }))
                    }
                    placeholder="Issue summary…"
                    aria-label="Issue title"
                    className="h-9 w-full rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2.5 text-sm font-semibold text-kumi-fg outline-none placeholder:font-normal placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60"
                  />
                </div>

                <div className="border-b border-kumi-border">
                  <PropertyInspector
                    sections={createInspectorSections}
                    values={{
                      status: createDraft.status,
                      priority: createDraft.priority,
                      assignee: createDraft.assignee,
                      sprint: createDraft.sprint,
                      issueType: createDraft.issueType,
                      estimate: createDraft.estimate,
                      dueDate: createDraft.dueDate,
                      tags: createDraft.tags
                    }}
                    onChange={(_nextValues, detail) => {
                      const { key, value } = detail
                      setCreateDraft((prev) => ({
                        ...prev,
                        status: key === 'status' && isIssueStatus(value) ? value : prev.status,
                        priority: key === 'priority' && isPriority(value) ? value : prev.priority,
                        assignee:
                          key === 'assignee' && typeof value === 'string' ? value : prev.assignee,
                        sprint: key === 'sprint' && typeof value === 'string' ? value : prev.sprint,
                        issueType:
                          key === 'issueType' && isIssueType(value) ? value : prev.issueType,
                        estimate:
                          key === 'estimate' && typeof value === 'number' && Number.isFinite(value)
                            ? Math.max(0, Math.min(100, value))
                            : prev.estimate,
                        dueDate:
                          key === 'dueDate' && typeof value === 'string' ? value : prev.dueDate,
                        tags:
                          key === 'tags' && Array.isArray(value)
                            ? value.filter((t): t is string => typeof t === 'string')
                            : prev.tags
                      }))
                    }}
                    labels={INSPECTOR_LABELS}
                    searchable={false}
                    className="rounded-none border-0"
                  />
                </div>

                <div className="flex flex-col gap-2 p-3.5">
                  <div className="text-[11px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                    Description (Markdown)
                  </div>
                  <div className="h-[196px]">
                    <MarkdownEditor
                      value={createDraft.description}
                      onValueChange={(next) =>
                        setCreateDraft((prev) => ({ ...prev, description: next }))
                      }
                      density="compact"
                      showOutlineToggle={false}
                      defaultMode="write"
                      statusBar={false}
                      highlightCode={highlightCodeToHtml}
                      placeholder="Describe context, impact, and acceptance criteria…"
                      className="h-full w-full"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-shrink-0 items-center justify-between gap-2 border-t border-kumi-border bg-kumi-surface-subtle/50 px-4 py-2.5">
                <span className="font-mono text-[10.5px] text-kumi-fg-muted">
                  Tip: Press Esc to cancel · Cmd/Ctrl+Enter to create
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeCreateModal}
                    className="inline-flex h-8 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!createDraft.title.trim()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3.5 text-xs font-semibold text-kumi-accent-fg transition-opacity hover:opacity-90 disabled:opacity-45"
                  >
                    <Plus size={13} />
                    <span>Create {nextIdentityPreview.identifier}</span>
                  </button>
                </div>
              </div>
            </form>
          </Content>
        </div>
      ) : null}
    </div>
  )
}
