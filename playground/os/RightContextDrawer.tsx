// Right context drawer for Kumi OS: accordion Kanban board, task review/detail, Drive preview/edit, Agent capacity gauge, and Run TraceViewer.
import {
  KanbanBoard,
  type KanbanCardData,
  type KanbanColumnData,
  type KanbanLabels
} from '@jeryfan/kumi/kanban'
import { MarkdownEditor, type MarkdownEditorLabels } from '@jeryfan/kumi/markdown-editor'
import {
  TraceViewer,
  type TraceLabels,
  type TraceSpan,
  type TraceSpanKind,
  type TraceSpanStatus
} from '@jeryfan/kumi/trace-viewer'
import { FileViewer, type FileViewerLabels, type ViewerResource } from '@jeryfan/kumi/viewer'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  AtSign,
  CheckCircle2,
  Columns3,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  FolderKanban,
  Hash,
  Loader2,
  Maximize2,
  PanelRightClose,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { fetchDriveFile, fetchDriveFileByNumber, fetchRun, updateDriveFile } from './api.js'
import type {
  AgentMemoryMetrics,
  AgentProfile,
  AgentRunRecord,
  AgentRunSpan,
  DriveFile,
  DriveFileSummary,
  MemoryCapacityReport,
  OsTask,
  Project,
  RightDrawerView,
  TaskPriority,
  TaskStatus,
  Topic,
  WorkspaceLanguage
} from './types.js'
import {
  AgentAvatarBadge,
  formatBytes,
  formatRelativeTime,
  KUMI_FOCUS_RING,
  OsModal,
  OsSelect,
  OsToggleSwitch,
  priorityMeta,
  ProjectIconBadge,
  statusMeta,
  type OsSelectOption
} from './uiPrimitives.js'

export interface RightContextDrawerProps {
  readonly language: WorkspaceLanguage
  readonly drawerView: RightDrawerView
  readonly tasks: readonly OsTask[]
  readonly projects: readonly Project[]
  readonly topics: readonly Topic[]
  readonly agents: readonly AgentProfile[]
  readonly driveFiles: readonly DriveFileSummary[]
  readonly memoryReport: MemoryCapacityReport
  readonly selectedProjectId: string | null
  readonly activeTopicId: string | null
  readonly onSwitchToBoard: () => void
  readonly onOpenFullBoard: () => void
  readonly onCloseDrawer: () => void
  readonly onOpenTask: (taskId: string) => void
  readonly onOpenDoc: (ref: { readonly fileId?: string; readonly docNumber?: number }) => void
  readonly onOpenAgent: (agentId: string) => void
  readonly onOpenRun: (runId: string) => void
  readonly onSelectTopic: (topicId: string) => void
  readonly onOpenAgentsManager: (agentId?: string) => void
  readonly onInsertDocMention: (file: Pick<DriveFile, 'id' | 'docNumber' | 'name'>) => void
  readonly onCreateTask: (input: {
    readonly title: string
    readonly description?: string
    readonly status?: TaskStatus
    readonly priority?: TaskPriority
    readonly projectId?: string | null
    readonly topicId?: string | null
    readonly assigneeAgentId?: string | null
  }) => Promise<OsTask | void> | void
  readonly onUpdateTask: (
    taskId: string,
    patch: Partial<{
      readonly title: string
      readonly description: string
      readonly status: TaskStatus
      readonly priority: TaskPriority
      readonly projectId: string | null
      readonly topicId: string | null
      readonly assigneeAgentId: string | null
      readonly linkedDocIds: readonly string[]
      readonly reviewerNote: string | null
      readonly tags: readonly string[]
    }>
  ) => Promise<OsTask | void> | void
  readonly onDeleteTask: (taskId: string) => Promise<void> | void
  readonly onApproveTask: (taskId: string, reviewerNote?: string) => Promise<OsTask | void> | void
  readonly onRejectTask: (
    taskId: string,
    feedback: string,
    wakeAssignee: boolean
  ) => Promise<OsTask | void> | void
  readonly onDispatchTask: (
    taskId: string,
    input?: {
      readonly targetTopicId?: string
      readonly assigneeAgentId?: string
      readonly instructions?: string
      readonly wakeAgent?: boolean
    }
  ) => Promise<{
    readonly task: OsTask
    readonly dispatched: boolean
    readonly warning?: string
  } | void> | void
  readonly onConsolidateAgent: (agentId: string) => Promise<{
    readonly mergedClusters: number
    readonly removedExpiredCount: number
    readonly reclaimedTokens: number
  } | void> | void
  readonly onDriveFileUpdated?: (file: DriveFile) => void
}

const TASK_STATUS_ORDER: readonly TaskStatus[] = ['todo', 'in_progress', 'pending_review', 'done']

const TASK_PRIORITY_ORDER: readonly TaskPriority[] = ['urgent', 'high', 'medium', 'low']

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx'])

const EDITABLE_TEXT_EXTENSIONS = new Set([
  'md',
  'markdown',
  'mdx',
  'txt',
  'json',
  'jsonl',
  'yaml',
  'yml',
  'toml',
  'xml',
  'html',
  'htm',
  'css',
  'scss',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'py',
  'sh',
  'bash',
  'sql',
  'csv',
  'tsv',
  'log',
  'env',
  'ini',
  'conf',
  'go',
  'rs',
  'java'
])

const FILTER_ALL = '__all__'
const FILTER_UNASSIGNED = '__unassigned__'

export function RightContextDrawer(props: RightContextDrawerProps): ReactNode {
  const {
    language,
    drawerView,
    tasks,
    projects,
    topics,
    agents,
    driveFiles,
    memoryReport,
    selectedProjectId,
    activeTopicId,
    onSwitchToBoard,
    onOpenFullBoard,
    onCloseDrawer,
    onOpenTask,
    onOpenDoc,
    onOpenAgent,
    onOpenRun,
    onSelectTopic,
    onOpenAgentsManager,
    onInsertDocMention,
    onCreateTask,
    onUpdateTask,
    onDeleteTask,
    onApproveTask,
    onRejectTask,
    onDispatchTask,
    onConsolidateAgent,
    onDriveFileUpdated
  } = props

  const isZh = language === 'zh-CN'

  const [filterOpen, setFilterOpen] = useState(false)
  const [projectFilter, setProjectFilter] = useState<string>(FILTER_ALL)
  const [priorityFilter, setPriorityFilter] = useState<string>(FILTER_ALL)
  const [assigneeFilter, setAssigneeFilter] = useState<string>(FILTER_ALL)
  const [createModalOpen, setCreateModalOpen] = useState(false)

  const activeTask = useMemo(
    () =>
      drawerView.kind === 'task' ? (tasks.find((t) => t.id === drawerView.taskId) ?? null) : null,
    [drawerView, tasks]
  )

  const activeAgent = useMemo(
    () =>
      drawerView.kind === 'agent'
        ? (agents.find((a) => a.id === drawerView.agentId) ?? null)
        : null,
    [drawerView, agents]
  )

  const activeDocSummary = useMemo(() => {
    if (drawerView.kind !== 'doc') return null
    if (drawerView.fileId) {
      return driveFiles.find((f) => f.id === drawerView.fileId) ?? null
    }
    if (drawerView.docNumber !== undefined) {
      return driveFiles.find((f) => f.docNumber === drawerView.docNumber) ?? null
    }
    return null
  }, [drawerView, driveFiles])

  const hasActiveFilters =
    projectFilter !== FILTER_ALL || priorityFilter !== FILTER_ALL || assigneeFilter !== FILTER_ALL

  const effectiveProjectFilter =
    projectFilter !== FILTER_ALL ? projectFilter : (selectedProjectId ?? FILTER_ALL)

  const headerContextTitle = useMemo(() => {
    switch (drawerView.kind) {
      case 'board':
        return isZh ? '看板' : 'Board'
      case 'task':
        return activeTask ? activeTask.code : isZh ? '任务详情' : 'Task Detail'
      case 'doc':
        if (activeDocSummary) return `#${activeDocSummary.docNumber} ${activeDocSummary.name}`
        if (drawerView.docNumber !== undefined) return `#${drawerView.docNumber}`
        return isZh ? '文档预览' : 'Document'
      case 'agent':
        return activeAgent ? activeAgent.displayName : isZh ? 'Agent 档案' : 'Agent Profile'
      case 'run':
        return isZh ? '执行追踪' : 'Run Trace'
    }
  }, [drawerView, activeTask, activeDocSummary, activeAgent, isZh])

  return (
    <aside
      aria-label={isZh ? '右侧上下文面板' : 'Right context drawer'}
      className="flex h-full w-full flex-col overflow-hidden bg-kumi-bg text-kumi-fg"
    >
      {/* 44px clean hairline header bar */}
      <header className="flex h-11 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border px-3">
        {drawerView.kind === 'board' ? (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <Columns3 size={15} className="flex-shrink-0 text-kumi-fg-muted" aria-hidden="true" />
              <span className="truncate text-[13px] font-semibold tracking-tight text-kumi-fg">
                {isZh ? '看板' : 'Board'}
              </span>
              <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums text-kumi-fg-muted">
                {tasks.length}
              </span>
            </div>
            <div className="flex flex-shrink-0 items-center gap-0.5">
              <button
                type="button"
                aria-label={isZh ? '筛选任务' : 'Filter tasks'}
                aria-pressed={filterOpen}
                title={isZh ? '筛选任务' : 'Filter tasks'}
                onClick={() => setFilterOpen((prev) => !prev)}
                className={`relative inline-flex h-7 w-7 items-center justify-center rounded-kumi-md transition-colors ${KUMI_FOCUS_RING} ${
                  filterOpen || hasActiveFilters
                    ? 'bg-kumi-surface-subtle text-kumi-fg'
                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <Filter size={14} aria-hidden="true" />
                {hasActiveFilters ? (
                  <span
                    aria-hidden="true"
                    className="absolute end-1 top-1 h-1.5 w-1.5 rounded-full bg-kumi-ring"
                  />
                ) : null}
              </button>
              <button
                type="button"
                aria-label={isZh ? '展开全屏看板' : 'Expand to full Kanban board'}
                title={isZh ? '展开全屏看板' : 'Expand to full Kanban board'}
                onClick={onOpenFullBoard}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
              >
                <Maximize2 size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={isZh ? '收起右侧面板' : 'Collapse right panel'}
                title={isZh ? '收起右侧面板' : 'Collapse right panel'}
                onClick={onCloseDrawer}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
              >
                <PanelRightClose size={14} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onSwitchToBoard}
                className={`inline-flex flex-shrink-0 items-center gap-1 rounded-kumi-md px-1.5 py-1 text-[12px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
              >
                <ArrowLeft size={13} aria-hidden="true" />
                <span>{isZh ? '看板' : 'Board'}</span>
              </button>
              <span aria-hidden="true" className="text-kumi-border-strong">
                /
              </span>
              <span
                title={headerContextTitle}
                className="truncate text-[12.5px] font-semibold text-kumi-fg"
              >
                {headerContextTitle}
              </span>
            </div>
            <button
              type="button"
              aria-label={isZh ? '收起右侧面板' : 'Collapse right panel'}
              title={isZh ? '收起右侧面板' : 'Collapse right panel'}
              onClick={onCloseDrawer}
              className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
            >
              <PanelRightClose size={14} aria-hidden="true" />
            </button>
          </>
        )}
      </header>

      {/* Main Context Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {drawerView.kind === 'board' ? (
          <DrawerBoardPanel
            language={language}
            tasks={tasks}
            projects={projects}
            agents={agents}
            selectedProjectId={selectedProjectId}
            activeTopicId={activeTopicId}
            filterOpen={filterOpen}
            projectFilter={projectFilter}
            priorityFilter={priorityFilter}
            assigneeFilter={assigneeFilter}
            effectiveProjectFilter={effectiveProjectFilter}
            onProjectFilterChange={setProjectFilter}
            onPriorityFilterChange={setPriorityFilter}
            onAssigneeFilterChange={setAssigneeFilter}
            onResetFilters={() => {
              setProjectFilter(FILTER_ALL)
              setPriorityFilter(FILTER_ALL)
              setAssigneeFilter(FILTER_ALL)
            }}
            onOpenTask={onOpenTask}
            onCreateTask={onCreateTask}
            onUpdateTask={onUpdateTask}
            onDeleteTask={onDeleteTask}
            onOpenCreateModal={() => setCreateModalOpen(true)}
          />
        ) : drawerView.kind === 'task' ? (
          <DrawerTaskDetailPanel
            language={language}
            task={activeTask}
            projects={projects}
            topics={topics}
            agents={agents}
            driveFiles={driveFiles}
            activeTopicId={activeTopicId}
            onSwitchToBoard={onSwitchToBoard}
            onOpenDoc={onOpenDoc}
            onOpenAgent={onOpenAgent}
            onOpenRun={onOpenRun}
            onSelectTopic={onSelectTopic}
            onUpdateTask={onUpdateTask}
            onDeleteTask={onDeleteTask}
            onApproveTask={onApproveTask}
            onRejectTask={onRejectTask}
            onDispatchTask={onDispatchTask}
          />
        ) : drawerView.kind === 'doc' ? (
          <DrawerDocumentPanel
            language={language}
            fileId={drawerView.fileId}
            docNumber={drawerView.docNumber}
            projects={projects}
            onInsertDocMention={onInsertDocMention}
            onDriveFileUpdated={onDriveFileUpdated}
          />
        ) : drawerView.kind === 'agent' ? (
          <DrawerAgentProfilePanel
            language={language}
            agent={activeAgent}
            metrics={memoryReport.agents.find((m) => m.agentId === drawerView.agentId) ?? null}
            thresholdPct={memoryReport.thresholdPct}
            projects={projects}
            tasks={tasks}
            onOpenTask={onOpenTask}
            onConsolidateAgent={onConsolidateAgent}
            onOpenAgentsManager={onOpenAgentsManager}
          />
        ) : (
          <DrawerRunTracePanel
            language={language}
            runId={drawerView.runId}
            agents={agents}
            topics={topics}
            onSelectTopic={onSelectTopic}
            onOpenAgent={onOpenAgent}
          />
        )}
      </div>

      {/* Create Task Modal */}
      <CreateTaskModal
        open={createModalOpen}
        language={language}
        projects={projects}
        agents={agents}
        defaultProjectId={effectiveProjectFilter === FILTER_ALL ? null : effectiveProjectFilter}
        defaultTopicId={activeTopicId}
        onClose={() => setCreateModalOpen(false)}
        onSubmit={async (payload) => {
          await onCreateTask(payload)
          setCreateModalOpen(false)
        }}
      />
    </aside>
  )
}

/* -------------------------------------------------------------------------- */
/* 1. Accordion Board View                                                    */
/* -------------------------------------------------------------------------- */

interface DrawerBoardPanelProps {
  readonly language: WorkspaceLanguage
  readonly tasks: readonly OsTask[]
  readonly projects: readonly Project[]
  readonly agents: readonly AgentProfile[]
  readonly selectedProjectId: string | null
  readonly activeTopicId: string | null
  readonly filterOpen: boolean
  readonly projectFilter: string
  readonly priorityFilter: string
  readonly assigneeFilter: string
  readonly effectiveProjectFilter: string
  readonly onProjectFilterChange: (next: string) => void
  readonly onPriorityFilterChange: (next: string) => void
  readonly onAssigneeFilterChange: (next: string) => void
  readonly onResetFilters: () => void
  readonly onOpenTask: (taskId: string) => void
  readonly onCreateTask: RightContextDrawerProps['onCreateTask']
  readonly onUpdateTask: RightContextDrawerProps['onUpdateTask']
  readonly onDeleteTask: RightContextDrawerProps['onDeleteTask']
  readonly onOpenCreateModal: () => void
}

function DrawerBoardPanel(props: DrawerBoardPanelProps): ReactNode {
  const {
    language,
    tasks,
    projects,
    agents,
    selectedProjectId,
    activeTopicId,
    filterOpen,
    projectFilter,
    priorityFilter,
    assigneeFilter,
    effectiveProjectFilter,
    onProjectFilterChange,
    onPriorityFilterChange,
    onAssigneeFilterChange,
    onResetFilters,
    onOpenTask,
    onCreateTask,
    onUpdateTask,
    onDeleteTask,
    onOpenCreateModal
  } = props

  const isZh = language === 'zh-CN'

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents])
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  const columns = useMemo<readonly KanbanColumnData[]>(
    () =>
      TASK_STATUS_ORDER.map((status) => {
        const meta = statusMeta(status, language)
        return {
          id: status,
          title: meta.label,
          color: meta.color
        }
      }),
    [language]
  )

  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (effectiveProjectFilter !== FILTER_ALL && task.projectId !== effectiveProjectFilter) {
        return false
      }
      if (priorityFilter !== FILTER_ALL && task.priority !== priorityFilter) {
        return false
      }
      if (assigneeFilter === FILTER_UNASSIGNED) {
        if (task.assigneeAgentId !== null) return false
      } else if (assigneeFilter !== FILTER_ALL && task.assigneeAgentId !== assigneeFilter) {
        return false
      }
      return true
    })
  }, [tasks, effectiveProjectFilter, priorityFilter, assigneeFilter])

  const cards = useMemo<readonly KanbanCardData<OsTask>[]>(
    () =>
      filteredTasks.map((task) => {
        const agent = task.assigneeAgentId ? agentMap.get(task.assigneeAgentId) : undefined
        const project = task.projectId ? projectMap.get(task.projectId) : undefined
        const tags = [
          ...(project
            ? [{ id: `proj-${project.id}`, label: project.name, color: project.color }]
            : []),
          ...task.tags.slice(0, 2).map((tag) => ({ id: `tag-${tag}`, label: tag }))
        ]
        return {
          id: task.id,
          columnId: task.status,
          title: task.title,
          identifier: task.code,
          priority: task.priority,
          assignee: agent?.displayName,
          tags,
          data: task
        }
      }),
    [filteredTasks, agentMap, projectMap]
  )

  const projectOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_ALL, label: isZh ? '全部项目' : 'All projects' },
      ...projects.map((p) => ({ value: p.id, label: p.name }))
    ],
    [projects, isZh]
  )

  const priorityOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_ALL, label: isZh ? '全部优先级' : 'All priorities' },
      ...TASK_PRIORITY_ORDER.map((pr) => ({
        value: pr,
        label: priorityMeta(pr, language).label
      }))
    ],
    [language, isZh]
  )

  const assigneeOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_ALL, label: isZh ? '全部负责人' : 'All assignees' },
      { value: FILTER_UNASSIGNED, label: isZh ? '未指派' : 'Unassigned' },
      ...agents.map((a) => ({ value: a.id, label: a.displayName }))
    ],
    [agents, isZh]
  )

  const kanbanLabels = useMemo(() => buildKanbanLabels(language), [language])

  const activeSidebarProject =
    projectFilter === FILTER_ALL && selectedProjectId
      ? (projectMap.get(selectedProjectId) ?? null)
      : null

  const hasLocalFilter =
    projectFilter !== FILTER_ALL || priorityFilter !== FILTER_ALL || assigneeFilter !== FILTER_ALL

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {filterOpen ? (
        <div className="flex flex-col gap-2 border-b border-kumi-border bg-kumi-surface/65 px-3 py-2.5">
          <div className="grid grid-cols-1 gap-1.5">
            <OsSelect
              size="xs"
              value={projectFilter}
              options={projectOptions}
              onChange={onProjectFilterChange}
              ariaLabel={isZh ? '按项目筛选' : 'Filter by project'}
              className="w-full"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <OsSelect
                size="xs"
                value={priorityFilter}
                options={priorityOptions}
                onChange={onPriorityFilterChange}
                ariaLabel={isZh ? '按优先级筛选' : 'Filter by priority'}
                className="w-full"
              />
              <OsSelect
                size="xs"
                value={assigneeFilter}
                options={assigneeOptions}
                onChange={onAssigneeFilterChange}
                ariaLabel={isZh ? '按负责人筛选' : 'Filter by assignee'}
                className="w-full"
              />
            </div>
          </div>
          {hasLocalFilter ? (
            <div className="flex items-center justify-between text-[11px] text-kumi-fg-muted">
              <span>
                {isZh ? `已筛选 ${filteredTasks.length} 项` : `${filteredTasks.length} matching`}
              </span>
              <button
                type="button"
                onClick={onResetFilters}
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium text-kumi-ring hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                {isZh ? '重置筛选' : 'Reset'}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {activeSidebarProject ? (
        <div className="flex items-center gap-1.5 border-b border-kumi-border/60 bg-kumi-surface-subtle/50 px-3 py-1.5 text-[11px] text-kumi-fg-muted">
          <ProjectIconBadge project={activeSidebarProject} size="xs" />
          <span className="truncate">
            {isZh
              ? `项目视图：${activeSidebarProject.name}`
              : `Project: ${activeSidebarProject.name}`}
          </span>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2.5">
        <KanbanBoard<OsTask>
          layout="accordion"
          columns={columns}
          cards={cards}
          defaultExpandedColumnIds={[]}
          toolbar={false}
          allowCreate
          allowDrag
          density="compact"
          labels={kanbanLabels}
          onCardClick={(card) => onOpenTask(card.id)}
          onCreateCard={(event) => {
            const status: TaskStatus = isTaskStatus(event.columnId) ? event.columnId : 'todo'
            void onCreateTask({
              title: event.title,
              status,
              priority: 'medium',
              projectId: effectiveProjectFilter === FILTER_ALL ? null : effectiveProjectFilter,
              topicId: activeTopicId
            })
          }}
          onMoveCard={(event) => {
            if (event.toColumnId !== event.fromColumnId && isTaskStatus(event.toColumnId)) {
              void onUpdateTask(event.cardId, { status: event.toColumnId })
            }
          }}
          onDeleteCard={(card) => {
            void onDeleteTask(card.id)
          }}
          className="bg-transparent"
          classNames={{
            root: 'bg-transparent border-0 shadow-none'
          }}
        />
      </div>

      {/* Subtle bottom quick-create button */}
      <div className="flex-shrink-0 border-t border-kumi-border px-3 py-2.5">
        <button
          type="button"
          onClick={onOpenCreateModal}
          className={`flex w-full items-center justify-center gap-1.5 rounded-kumi-md border border-dashed border-kumi-border-strong/80 bg-kumi-surface/60 px-3 py-1.5 text-xs font-medium text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
        >
          <Plus size={13} aria-hidden="true" />
          <span>{isZh ? '新建任务' : 'New Task'}</span>
        </button>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 2. Task Detail & Human Review Loop                                         */
/* -------------------------------------------------------------------------- */

interface DrawerTaskDetailPanelProps {
  readonly language: WorkspaceLanguage
  readonly task: OsTask | null
  readonly projects: readonly Project[]
  readonly topics: readonly Topic[]
  readonly agents: readonly AgentProfile[]
  readonly driveFiles: readonly DriveFileSummary[]
  readonly activeTopicId: string | null
  readonly onSwitchToBoard: () => void
  readonly onOpenDoc: (ref: { readonly fileId?: string; readonly docNumber?: number }) => void
  readonly onOpenAgent: (agentId: string) => void
  readonly onOpenRun: (runId: string) => void
  readonly onSelectTopic: (topicId: string) => void
  readonly onUpdateTask: RightContextDrawerProps['onUpdateTask']
  readonly onDeleteTask: RightContextDrawerProps['onDeleteTask']
  readonly onApproveTask: RightContextDrawerProps['onApproveTask']
  readonly onRejectTask: RightContextDrawerProps['onRejectTask']
  readonly onDispatchTask: RightContextDrawerProps['onDispatchTask']
}

function DrawerTaskDetailPanel(props: DrawerTaskDetailPanelProps): ReactNode {
  const {
    language,
    task,
    projects,
    topics,
    agents,
    driveFiles,
    activeTopicId,
    onSwitchToBoard,
    onOpenDoc,
    onOpenAgent,
    onOpenRun,
    onSelectTopic,
    onUpdateTask,
    onDeleteTask,
    onApproveTask,
    onRejectTask,
    onDispatchTask
  } = props

  const isZh = language === 'zh-CN'

  const [titleDraft, setTitleDraft] = useState(task?.title ?? '')
  const [descDraft, setDescDraft] = useState(task?.description ?? '')
  const [reviewNote, setReviewNote] = useState('')
  const [wakeAssignee, setWakeAssignee] = useState(true)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState<'approve' | 'reject' | 'dispatch' | 'delete' | null>(
    null
  )
  const [statusNotice, setStatusNotice] = useState<{
    readonly tone: 'ok' | 'warn' | 'error'
    readonly text: string
  } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    setTitleDraft(task?.title ?? '')
    setDescDraft(task?.description ?? '')
    setReviewNote('')
    setReviewError(null)
    setStatusNotice(null)
    setConfirmDelete(false)
  }, [task?.id, task?.title, task?.description])

  const statusOptions = useMemo<readonly OsSelectOption[]>(
    () =>
      TASK_STATUS_ORDER.map((s) => ({
        value: s,
        label: statusMeta(s, language).label
      })),
    [language]
  )

  const priorityOptions = useMemo<readonly OsSelectOption[]>(
    () =>
      TASK_PRIORITY_ORDER.map((pr) => ({
        value: pr,
        label: priorityMeta(pr, language).label
      })),
    [language]
  )

  const assigneeOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_UNASSIGNED, label: isZh ? '未指派' : 'Unassigned' },
      ...agents.map((a) => ({
        value: a.id,
        label: a.displayName,
        description: a.title
      }))
    ],
    [agents, isZh]
  )

  const projectOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_UNASSIGNED, label: isZh ? '未关联项目' : 'No project' },
      ...projects.map((p) => ({ value: p.id, label: p.name }))
    ],
    [projects, isZh]
  )

  if (!task) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-kumi-fg-muted">
        <p>{isZh ? '未找到该任务或已被删除。' : 'Task not found or already deleted.'}</p>
        <button
          type="button"
          onClick={onSwitchToBoard}
          className={`rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-1.5 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
        >
          {isZh ? '返回看板' : 'Back to Board'}
        </button>
      </div>
    )
  }

  const sMeta = statusMeta(task.status, language)
  const pMeta = priorityMeta(task.priority, language)
  const linkedDocs = task.linkedDocIds
    .map((id) => driveFiles.find((f) => f.id === id))
    .filter((f): f is DriveFileSummary => f !== undefined)
  const sourceTopic = task.topicId ? (topics.find((t) => t.id === task.topicId) ?? null) : null
  const assigneeAgent = task.assigneeAgentId
    ? (agents.find((a) => a.id === task.assigneeAgentId) ?? null)
    : null
  const isDirty = titleDraft.trim() !== task.title || descDraft !== task.description

  const handleSaveTitleDesc = async () => {
    const trimmed = titleDraft.trim()
    if (!trimmed) {
      setTitleDraft(task.title)
      return
    }
    if (trimmed === task.title && descDraft === task.description) return
    try {
      await onUpdateTask(task.id, { title: trimmed, description: descDraft })
      setStatusNotice({ tone: 'ok', text: isZh ? '任务内容已保存' : 'Task updated' })
    } catch (err) {
      // Why: surface API failure cleanly inside the drawer without throwing unhandled promise rejections.
      setStatusNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : isZh ? '保存失败' : 'Save failed'
      })
    }
  }

  const handleApprove = async () => {
    setActionBusy('approve')
    setReviewError(null)
    setStatusNotice(null)
    try {
      await onApproveTask(task.id, reviewNote.trim() || undefined)
      setReviewNote('')
      setStatusNotice({ tone: 'ok', text: isZh ? '已通过并标记完成' : 'Approved and completed' })
    } catch (err) {
      // Why: keep review action errors visible inline so the reviewer can retry.
      setReviewError(err instanceof Error ? err.message : isZh ? '审批失败' : 'Approve failed')
    } finally {
      setActionBusy(null)
    }
  }

  const handleReject = async () => {
    const feedback = reviewNote.trim()
    if (!feedback) {
      setReviewError(
        isZh
          ? '请先填写打回修改意见，方便负责人精准修订。'
          : 'Please enter revision feedback before rejecting.'
      )
      return
    }
    setActionBusy('reject')
    setReviewError(null)
    setStatusNotice(null)
    try {
      await onRejectTask(task.id, feedback, wakeAssignee)
      setReviewNote('')
      setStatusNotice({
        tone: 'warn',
        text: wakeAssignee
          ? isZh
            ? '已打回修改并唤醒负责人 Agent'
            : 'Rejected and woke assignee agent'
          : isZh
            ? '已打回至执行中'
            : 'Rejected back to In Progress'
      })
    } catch (err) {
      // Why: report backend reject failure inline rather than dropping the error silently.
      setReviewError(err instanceof Error ? err.message : isZh ? '打回失败' : 'Reject failed')
    } finally {
      setActionBusy(null)
    }
  }

  const handleDispatch = async () => {
    setActionBusy('dispatch')
    setStatusNotice(null)
    try {
      const result = await onDispatchTask(task.id, {
        targetTopicId: task.topicId ?? activeTopicId ?? undefined,
        assigneeAgentId: task.assigneeAgentId ?? undefined,
        wakeAgent: true
      })
      if (result && result.warning) {
        setStatusNotice({ tone: 'warn', text: result.warning })
      } else {
        setStatusNotice({
          tone: 'ok',
          text: isZh ? '已派发给 Agent 执行' : 'Dispatched to agent'
        })
      }
    } catch (err) {
      // Why: dispatch errors (such as missing API key) are shown cleanly as an inline status alert.
      setStatusNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : isZh ? '派发失败' : 'Dispatch failed'
      })
    } finally {
      setActionBusy(null)
    }
  }

  const handleDelete = async () => {
    setActionBusy('delete')
    try {
      await onDeleteTask(task.id)
      onSwitchToBoard()
    } catch (err) {
      // Why: display delete failure inline and keep the task panel open on error.
      setStatusNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : isZh ? '删除失败' : 'Delete failed'
      })
      setActionBusy(null)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 py-3.5">
      {/* Identity Badges */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[11px] font-semibold text-kumi-fg">
          {task.code}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface px-2 py-0.5 text-[11px] font-medium text-kumi-fg">
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: sMeta.color }}
          />
          {sMeta.label}
        </span>
        <span
          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${pMeta.toneClass}`}
        >
          {pMeta.label}
        </span>
        <span className="ms-auto text-[10.5px] text-kumi-fg-muted">
          {formatRelativeTime(task.updatedAt, language)}
        </span>
      </div>

      {/* Inline Editable Title & Description */}
      <div className="mt-3 space-y-2">
        <textarea
          rows={2}
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => {
            if (isDirty) void handleSaveTitleDesc()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              e.currentTarget.blur()
            }
          }}
          aria-label={isZh ? '任务标题' : 'Task title'}
          className={`w-full resize-none rounded-kumi-md border border-transparent bg-transparent px-1.5 py-1 text-[14px] font-semibold leading-snug text-kumi-fg transition-colors hover:border-kumi-border focus:border-kumi-ring focus:bg-kumi-surface ${KUMI_FOCUS_RING}`}
        />
        <textarea
          value={descDraft}
          onChange={(e) => setDescDraft(e.target.value)}
          onBlur={() => {
            if (isDirty) void handleSaveTitleDesc()
          }}
          rows={3}
          placeholder={
            isZh ? '补充任务目标、验收标准或上下文…' : 'Add goal, acceptance criteria, or context…'
          }
          aria-label={isZh ? '任务描述' : 'Task description'}
          className={`w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-2 text-xs leading-relaxed text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
        />
        {isDirty ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleSaveTitleDesc()}
              className={`inline-flex items-center gap-1 rounded-kumi-md bg-kumi-accent px-2.5 py-1 text-[11.5px] font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 ${KUMI_FOCUS_RING}`}
            >
              <Save size={12} aria-hidden="true" />
              <span>{isZh ? '保存修改' : 'Save'}</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Human Review Loop Panel (prominent warm-amber card when pending_review) */}
      {task.status === 'pending_review' ? (
        <section
          aria-label={isZh ? '人工确认与验收' : 'Human Review'}
          className="mt-3.5 rounded-kumi-lg border border-kumi-warning/35 bg-kumi-warning/10 p-3"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2
              size={15}
              className="flex-shrink-0 text-kumi-warning"
              aria-hidden="true"
            />
            <h3 className="text-xs font-semibold text-kumi-fg">
              {isZh ? '等待你的确认与验收' : 'Awaiting Your Confirmation'}
            </h3>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-kumi-fg-muted">
            {isZh
              ? '审阅 Agent 提交的交付物，可附带验收意见直接通过，或填写修改意见打回重做。'
              : 'Review deliverables from the agent. Approve to complete, or reject with revision feedback.'}
          </p>
          <textarea
            value={reviewNote}
            onChange={(e) => {
              setReviewNote(e.target.value)
              if (reviewError) setReviewError(null)
            }}
            rows={2}
            placeholder={
              isZh
                ? '验收备注（通过时可选，打回修改时必填）…'
                : 'Review note (optional for approve, required for reject)…'
            }
            aria-label={isZh ? '验收备注' : 'Review note'}
            className={`mt-2 w-full resize-y rounded-kumi-md border border-kumi-warning/30 bg-kumi-surface px-2.5 py-1.5 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-kumi-fg-muted">
              {isZh ? '打回时自动唤醒负责人 Agent' : 'Auto-wake assignee on reject'}
            </span>
            <OsToggleSwitch
              checked={wakeAssignee}
              onChange={setWakeAssignee}
              ariaLabel={isZh ? '打回时自动唤醒负责人 Agent' : 'Auto-wake assignee on reject'}
            />
          </div>
          {reviewError ? (
            <p className="mt-2 text-[11px] font-medium text-kumi-danger">{reviewError}</p>
          ) : null}
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              disabled={actionBusy !== null}
              onClick={() => void handleApprove()}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-kumi-md bg-kumi-success px-2.5 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
            >
              {actionBusy === 'approve' ? (
                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 size={13} aria-hidden="true" />
              )}
              <span>{isZh ? '通过并完成' : 'Approve & Complete'}</span>
            </button>
            <button
              type="button"
              disabled={actionBusy !== null}
              onClick={() => void handleReject()}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-kumi-md border border-kumi-warning/45 bg-kumi-surface px-2.5 py-1.5 text-xs font-medium text-kumi-warning transition-colors hover:bg-kumi-warning/15 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
            >
              {actionBusy === 'reject' ? (
                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              ) : (
                <RotateCcw size={13} aria-hidden="true" />
              )}
              <span>{isZh ? '打回修改' : 'Request Changes'}</span>
            </button>
          </div>
        </section>
      ) : task.reviewerNote ? (
        <div className="mt-3 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/60 px-2.5 py-2">
          <div className="text-[10.5px] font-medium text-kumi-fg-muted">
            {isZh ? '最近审阅备注' : 'Latest Review Note'}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-kumi-fg">{task.reviewerNote}</p>
        </div>
      ) : null}

      {/* Inline Status Notice */}
      {statusNotice ? (
        <div
          className={`mt-3 flex items-center justify-between gap-2 rounded-kumi-md border px-2.5 py-1.5 text-[11.5px] ${
            statusNotice.tone === 'ok'
              ? 'border-kumi-success/30 bg-kumi-success/10 text-kumi-success'
              : statusNotice.tone === 'warn'
                ? 'border-kumi-warning/30 bg-kumi-warning/10 text-kumi-warning'
                : 'border-kumi-danger/30 bg-kumi-danger/10 text-kumi-danger'
          }`}
        >
          <span className="min-w-0 flex-1">{statusNotice.text}</span>
          <button
            type="button"
            aria-label={isZh ? '关闭提示' : 'Dismiss'}
            onClick={() => setStatusNotice(null)}
            className="opacity-75 hover:opacity-100"
          >
            <X size={12} />
          </button>
        </div>
      ) : null}

      {/* Structured Selectors */}
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <label className="space-y-1">
          <span className="block text-[11px] font-medium text-kumi-fg-muted">
            {isZh ? '状态' : 'Status'}
          </span>
          <OsSelect
            size="xs"
            value={task.status}
            options={statusOptions}
            onChange={(val) => {
              if (isTaskStatus(val)) void onUpdateTask(task.id, { status: val })
            }}
            ariaLabel={isZh ? '更改状态' : 'Change status'}
            className="w-full"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] font-medium text-kumi-fg-muted">
            {isZh ? '优先级' : 'Priority'}
          </span>
          <OsSelect
            size="xs"
            value={task.priority}
            options={priorityOptions}
            onChange={(val) => {
              if (isTaskPriority(val)) void onUpdateTask(task.id, { priority: val })
            }}
            ariaLabel={isZh ? '更改优先级' : 'Change priority'}
            className="w-full"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] font-medium text-kumi-fg-muted">
            {isZh ? '负责 Agent' : 'Assignee'}
          </span>
          <OsSelect
            size="xs"
            value={task.assigneeAgentId ?? FILTER_UNASSIGNED}
            options={assigneeOptions}
            onChange={(val) =>
              void onUpdateTask(task.id, {
                assigneeAgentId: val === FILTER_UNASSIGNED ? null : val
              })
            }
            ariaLabel={isZh ? '更改负责 Agent' : 'Change assignee agent'}
            className="w-full"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] font-medium text-kumi-fg-muted">
            {isZh ? '所属项目' : 'Project'}
          </span>
          <OsSelect
            size="xs"
            value={task.projectId ?? FILTER_UNASSIGNED}
            options={projectOptions}
            onChange={(val) =>
              void onUpdateTask(task.id, {
                projectId: val === FILTER_UNASSIGNED ? null : val
              })
            }
            ariaLabel={isZh ? '更改所属项目' : 'Change project'}
            className="w-full"
          />
        </label>
      </div>

      {/* Quick Assignee Profile Jump */}
      {assigneeAgent ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => onOpenAgent(assigneeAgent.id)}
            className={`inline-flex items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface px-2 py-1 text-[11.5px] text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
          >
            <AgentAvatarBadge agent={assigneeAgent} size="xs" />
            <span className="font-medium">{assigneeAgent.displayName}</span>
            <span className="text-[10.5px] text-kumi-fg-muted">
              {isZh ? '查看记忆与档案' : 'Profile'}
            </span>
          </button>
        </div>
      ) : null}

      {/* Linked Source Topic & Linked Drive Docs */}
      {sourceTopic || linkedDocs.length > 0 || task.tags.length > 0 ? (
        <div className="mt-4 space-y-2.5 border-t border-kumi-border pt-3.5">
          {sourceTopic ? (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-kumi-fg-muted">
                {isZh ? '关联来源话题' : 'Source Topic'}
              </div>
              <button
                type="button"
                onClick={() => onSelectTopic(sourceTopic.id)}
                className={`inline-flex max-w-full items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-1 text-xs font-medium text-kumi-fg transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                <Hash size={12} className="flex-shrink-0 text-kumi-fg-muted" aria-hidden="true" />
                <span className="truncate">{sourceTopic.title}</span>
                <ExternalLink
                  size={11}
                  className="flex-shrink-0 text-kumi-fg-muted"
                  aria-hidden="true"
                />
              </button>
            </div>
          ) : null}

          {linkedDocs.length > 0 ? (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-kumi-fg-muted">
                {isZh ? '关联云盘文档' : 'Linked Documents'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {linkedDocs.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => onOpenDoc({ fileId: doc.id, docNumber: doc.docNumber })}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 py-1 text-[11.5px] text-kumi-fg transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                  >
                    <FileText
                      size={12}
                      className="flex-shrink-0 text-kumi-ring"
                      aria-hidden="true"
                    />
                    <span className="font-mono text-[10.5px] font-semibold text-kumi-fg-muted">
                      #{doc.docNumber}
                    </span>
                    <span className="truncate">{doc.name}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {task.tags.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {task.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] text-kumi-fg-muted"
                >
                  {tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Execution & Destructive Actions */}
      <div className="mt-5 space-y-2 border-t border-kumi-border pt-3.5">
        <button
          type="button"
          disabled={actionBusy !== null}
          onClick={() => void handleDispatch()}
          className={`flex w-full items-center justify-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 py-2 text-xs font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
        >
          {actionBusy === 'dispatch' ? (
            <Loader2 size={13} className="animate-spin" aria-hidden="true" />
          ) : (
            <Send size={13} aria-hidden="true" />
          )}
          <span>{isZh ? '派发给 Agent 执行' : 'Dispatch to Agent'}</span>
        </button>

        {task.runId ? (
          <button
            type="button"
            onClick={() => {
              if (task.runId) onOpenRun(task.runId)
            }}
            className={`flex w-full items-center justify-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-1.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
          >
            <Activity size={13} className="text-kumi-ring" aria-hidden="true" />
            <span>{isZh ? '查看执行追踪' : 'Inspect Execution Trace'}</span>
          </button>
        ) : null}

        {confirmDelete ? (
          <div className="flex items-center justify-between gap-2 rounded-kumi-md border border-kumi-danger/35 bg-kumi-danger/8 px-2.5 py-2">
            <span className="text-[11.5px] font-medium text-kumi-danger">
              {isZh ? '确认永久删除此任务？' : 'Delete this task?'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className={`rounded px-2 py-1 text-[11px] text-kumi-fg-muted hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={actionBusy !== null}
                onClick={() => void handleDelete()}
                className={`rounded bg-kumi-danger px-2 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
              >
                {isZh ? '删除' : 'Delete'}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className={`flex w-full items-center justify-center gap-1.5 rounded-kumi-md px-3 py-1.5 text-xs font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-danger/10 hover:text-kumi-danger ${KUMI_FOCUS_RING}`}
          >
            <Trash2 size={13} aria-hidden="true" />
            <span>{isZh ? '删除任务' : 'Delete Task'}</span>
          </button>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 3. Document Preview & Edit Mode                                            */
/* -------------------------------------------------------------------------- */

interface DrawerDocumentPanelProps {
  readonly language: WorkspaceLanguage
  readonly fileId?: string
  readonly docNumber?: number
  readonly projects: readonly Project[]
  readonly onInsertDocMention: (file: Pick<DriveFile, 'id' | 'docNumber' | 'name'>) => void
  readonly onDriveFileUpdated?: (file: DriveFile) => void
}

function DrawerDocumentPanel(props: DrawerDocumentPanelProps): ReactNode {
  const { language, fileId, docNumber, projects, onInsertDocMention, onDriveFileUpdated } = props
  const isZh = language === 'zh-CN'

  const [file, setFile] = useState<DriveFile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<'preview' | 'edit'>('preview')
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const registry = useMemo(() => getPlaygroundViewerRegistry(language), [language])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setSaveMessage(null)
    setMode('preview')

    const load = async () => {
      try {
        let fetched: DriveFile
        if (fileId) {
          fetched = await fetchDriveFile(fileId)
        } else if (docNumber !== undefined) {
          fetched = await fetchDriveFileByNumber(docNumber)
        } else {
          throw new Error(isZh ? '缺少文档标识符' : 'Missing document identifier')
        }
        if (cancelled) return
        setFile(fetched)
        setDraft(fetched.content ?? '')
        setLoading(false)
      } catch (err) {
        // Why: surface document load error cleanly in the drawer with a Retry action.
        if (cancelled) return
        setFile(null)
        setError(
          err instanceof Error ? err.message : isZh ? '加载文档失败' : 'Failed to load document'
        )
        setLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [fileId, docNumber, reloadTick, isZh])

  const editable = file ? isEditableDriveFile(file) : false
  const isMarkdown = file ? isMarkdownDriveFile(file) : false
  const isDirty = file !== null && editable && draft !== (file.content ?? '')

  const viewerResource = useMemo<ViewerResource | null>(
    () => (file ? driveFileToViewerResource(file) : null),
    [file]
  )

  const viewerLabels = useMemo(() => buildFileViewerLabels(language), [language])
  const mdEditorLabels = useMemo(() => buildMarkdownEditorLabels(language), [language])

  const project = useMemo(
    () => (file?.projectId ? (projects.find((p) => p.id === file.projectId) ?? null) : null),
    [file, projects]
  )

  const handleSave = useCallback(async () => {
    if (!file || !editable) return
    setSaving(true)
    setSaveMessage(null)
    try {
      const updated = await updateDriveFile(file.id, { content: draft })
      setFile(updated)
      setDraft(updated.content ?? '')
      onDriveFileUpdated?.(updated)
      setSaveMessage(
        isZh ? `已保存 v${updated.versions.length}` : `Saved v${updated.versions.length}`
      )
    } catch (err) {
      // Why: display save failure inline without losing the user's unsaved draft.
      setSaveMessage(
        err instanceof Error ? err.message : isZh ? '保存失败' : 'Failed to save version'
      )
    } finally {
      setSaving(false)
    }
  }, [file, editable, draft, onDriveFileUpdated, isZh])

  if (loading) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-xs text-kumi-fg-muted">
        <Loader2 size={18} className="animate-spin text-kumi-ring" aria-hidden="true" />
        <span>{isZh ? '正在加载云盘文档…' : 'Loading document…'}</span>
      </div>
    )
  }

  if (error || !file) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <AlertTriangle size={20} className="text-kumi-warning" aria-hidden="true" />
        <p className="text-xs text-kumi-fg-muted">
          {error ?? (isZh ? '未找到该文档' : 'Document not found')}
        </p>
        <button
          type="button"
          onClick={() => setReloadTick((n) => n + 1)}
          className={`inline-flex items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-1.5 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
        >
          <RefreshCw size={12} aria-hidden="true" />
          <span>{isZh ? '重试' : 'Retry'}</span>
        </button>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Document Meta & Actions Bar */}
      <div className="flex-shrink-0 space-y-2 border-b border-kumi-border bg-kumi-surface/65 px-3 py-2.5">
        <div className="flex items-start gap-2">
          <span className="mt-0.5 flex-shrink-0 rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-kumi-ring">
            #{file.docNumber}
          </span>
          <div className="min-w-0 flex-1">
            <h3 title={file.name} className="truncate text-xs font-semibold text-kumi-fg">
              {file.name}
            </h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-kumi-fg-muted">
              <span>{formatBytes(file.sizeBytes)}</span>
              <span>·</span>
              <span>v{Math.max(1, file.versions.length)}</span>
              {project ? (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <ProjectIconBadge project={project} size="xs" />
                    <span className="truncate">{project.name}</span>
                  </span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {editable ? (
            <div
              role="group"
              aria-label={isZh ? '文档视图模式' : 'Document mode'}
              className="inline-flex rounded-kumi-md border border-kumi-border bg-kumi-bg p-0.5"
            >
              <button
                type="button"
                onClick={() => setMode('preview')}
                className={`inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-[11px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                  mode === 'preview'
                    ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                    : 'text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                <Eye size={11} aria-hidden="true" />
                <span>{isZh ? '预览' : 'Preview'}</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('edit')}
                className={`inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-[11px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                  mode === 'edit'
                    ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                    : 'text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                <Pencil size={11} aria-hidden="true" />
                <span>{isZh ? '编辑' : 'Edit'}</span>
              </button>
            </div>
          ) : null}

          {mode === 'edit' && editable ? (
            <button
              type="button"
              disabled={saving || !isDirty}
              onClick={() => void handleSave()}
              className={`inline-flex items-center gap-1 rounded-kumi-md bg-kumi-accent px-2 py-1 text-[11px] font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 disabled:opacity-45 ${KUMI_FOCUS_RING}`}
            >
              {saving ? (
                <Loader2 size={11} className="animate-spin" aria-hidden="true" />
              ) : (
                <Save size={11} aria-hidden="true" />
              )}
              <span>{isZh ? '保存版本' : 'Save Version'}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => onInsertDocMention(file)}
            className={`inline-flex items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 py-1 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
          >
            <AtSign size={11} className="text-kumi-ring" aria-hidden="true" />
            <span>{isZh ? '引用到当前话题' : 'Cite in Topic'}</span>
          </button>

          <button
            type="button"
            aria-label={isZh ? '下载文档' : 'Download document'}
            title={isZh ? '下载文档' : 'Download document'}
            onClick={() => downloadDriveFile(file)}
            className={`ms-auto inline-flex h-6 w-6 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
          >
            <Download size={12} aria-hidden="true" />
          </button>
        </div>

        {saveMessage ? (
          <div className="text-[11px] font-medium text-kumi-success">{saveMessage}</div>
        ) : null}
      </div>

      {/* Viewer / Editor Body */}
      <div className="min-h-0 flex-1 overflow-hidden bg-kumi-surface">
        {mode === 'preview' ? (
          <FileViewer
            resource={viewerResource}
            registry={registry}
            toolbar="embedded"
            rail={false}
            onDownload={() => downloadDriveFile(file)}
            labels={viewerLabels}
            className="h-full border-0"
          />
        ) : isMarkdown ? (
          <MarkdownEditor
            value={draft}
            onValueChange={setDraft}
            defaultMode="write"
            showOutlineToggle={false}
            statusBar={false}
            density="compact"
            onSave={() => {
              void handleSave()
            }}
            labels={mdEditorLabels}
            className="h-full border-0"
          />
        ) : (
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                e.preventDefault()
                void handleSave()
              }
            }}
            aria-label={isZh ? '文档源码编辑' : 'Document source editor'}
            className={`h-full w-full resize-none bg-kumi-surface p-3 font-mono text-xs leading-relaxed text-kumi-fg focus:outline-none`}
          />
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 4. Agent Profile & Memory Capacity Gauge                                   */
/* -------------------------------------------------------------------------- */

interface DrawerAgentProfilePanelProps {
  readonly language: WorkspaceLanguage
  readonly agent: AgentProfile | null
  readonly metrics: AgentMemoryMetrics | null
  readonly thresholdPct: number
  readonly projects: readonly Project[]
  readonly tasks: readonly OsTask[]
  readonly onOpenTask: (taskId: string) => void
  readonly onConsolidateAgent: RightContextDrawerProps['onConsolidateAgent']
  readonly onOpenAgentsManager: (agentId?: string) => void
}

function DrawerAgentProfilePanel(props: DrawerAgentProfilePanelProps): ReactNode {
  const {
    language,
    agent,
    metrics,
    thresholdPct,
    projects,
    tasks,
    onOpenTask,
    onConsolidateAgent,
    onOpenAgentsManager
  } = props

  const isZh = language === 'zh-CN'
  const [consolidating, setConsolidating] = useState(false)
  const [consolidateResult, setConsolidateResult] = useState<string | null>(null)

  useEffect(() => {
    setConsolidateResult(null)
  }, [agent?.id])

  if (!agent) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-xs text-kumi-fg-muted">
        {isZh ? '未找到该 Agent。' : 'Agent not found.'}
      </div>
    )
  }

  const statusInfo = agentStatusMeta(agent.status, language)
  const assignedProjects =
    agent.roleKind === 'chief' ? projects : projects.filter((p) => agent.projectIds.includes(p.id))
  const agentTasks = tasks.filter((t) => t.assigneeAgentId === agent.id)
  const activeAgentTasks = agentTasks.filter((t) => t.status !== 'done')

  const budget = Math.max(1, metrics?.budgetTokens ?? agent.memoryBudgetTokens)
  const used = metrics?.totalActiveTokens ?? 0
  const pct = metrics?.utilizationPct ?? Math.round((used / budget) * 1000) / 10
  const overloaded = metrics?.overloaded ?? pct >= thresholdPct

  const barScale = Math.max(budget, used)
  const teamWidthPct = metrics ? Math.min(100, (metrics.teamTokens / barScale) * 100) : 0
  const projectWidthPct = metrics
    ? Math.min(100 - teamWidthPct, (metrics.projectTokens / barScale) * 100)
    : 0
  const agentWidthPct = metrics
    ? Math.min(100 - teamWidthPct - projectWidthPct, (metrics.agentTokens / barScale) * 100)
    : 0
  const thresholdMarkerPct = Math.min(
    98,
    Math.max(4, ((budget * (thresholdPct / 100)) / barScale) * 100)
  )

  const handleConsolidate = async () => {
    setConsolidating(true)
    setConsolidateResult(null)
    try {
      const res = await onConsolidateAgent(agent.id)
      if (res) {
        setConsolidateResult(
          isZh
            ? `已整理完成：合并 ${res.mergedClusters} 组冗余，清理 ${res.removedExpiredCount} 条过期，释放 ${res.reclaimedTokens} tok`
            : `Consolidated: merged ${res.mergedClusters}, pruned ${res.removedExpiredCount} expired, reclaimed ${res.reclaimedTokens} tok`
        )
      } else {
        setConsolidateResult(isZh ? '记忆整理完成' : 'Memory consolidated')
      }
    } catch (err) {
      // Why: keep memory consolidation errors visible inside the agent profile card.
      setConsolidateResult(
        err instanceof Error ? err.message : isZh ? '整理失败' : 'Consolidation failed'
      )
    } finally {
      setConsolidating(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 py-3.5">
      {/* Agent Identity Card */}
      <div className="flex items-start gap-3">
        <AgentAvatarBadge agent={agent} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate text-sm font-semibold text-kumi-fg">{agent.displayName}</h3>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                agent.roleKind === 'chief'
                  ? 'bg-kumi-ring/15 text-kumi-ring'
                  : 'bg-kumi-surface-subtle text-kumi-fg-muted'
              }`}
            >
              {agent.roleKind === 'chief'
                ? isZh
                  ? '大总管'
                  : 'Chief'
                : isZh
                  ? '专职 Agent'
                  : 'Specialist'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-kumi-fg-muted">{agent.title}</p>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-kumi-fg-muted">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${statusInfo.dotClass}`} />
            <span>{statusInfo.label}</span>
            <span>·</span>
            <span className="font-mono text-[10.5px]">@{agent.name}</span>
          </div>
        </div>
      </div>

      {/* Real-time Memory Capacity Gauge */}
      <section
        aria-label={isZh ? '实时记忆容量仪表盘' : 'Real-time Memory Capacity Gauge'}
        className={`mt-4 rounded-kumi-lg border p-3 ${
          overloaded
            ? 'border-kumi-danger/35 bg-kumi-danger/6'
            : 'border-kumi-border bg-kumi-surface'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-kumi-fg">
            {isZh ? '记忆容量水位' : 'Memory Capacity'}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
              overloaded
                ? 'bg-kumi-danger/15 text-kumi-danger'
                : pct >= thresholdPct * 0.8
                  ? 'bg-kumi-warning/15 text-kumi-warning'
                  : 'bg-kumi-success/15 text-kumi-success'
            }`}
          >
            {pct.toFixed(1)}%
          </span>
        </div>

        <div className="mt-1 flex items-baseline justify-between text-[11px] text-kumi-fg-muted">
          <span className="tabular-nums">
            {used.toLocaleString()} / {budget.toLocaleString()} tok
          </span>
          <span>{isZh ? `阈值 ${thresholdPct}%` : `Threshold ${thresholdPct}%`}</span>
        </div>

        {/* Stacked Progress Bar */}
        <div className="relative mt-2 h-2.5 w-full overflow-hidden rounded-full bg-kumi-surface-subtle">
          <div className="flex h-full w-full">
            {teamWidthPct > 0 ? (
              <div
                style={{ width: `${teamWidthPct}%` }}
                className="h-full bg-kumi-info transition-all"
                title={
                  isZh
                    ? `团队全局: ${metrics?.teamTokens ?? 0} tok`
                    : `Team: ${metrics?.teamTokens ?? 0} tok`
                }
              />
            ) : null}
            {projectWidthPct > 0 ? (
              <div
                style={{ width: `${projectWidthPct}%` }}
                className="h-full bg-kumi-warning transition-all"
                title={
                  isZh
                    ? `项目级: ${metrics?.projectTokens ?? 0} tok`
                    : `Project: ${metrics?.projectTokens ?? 0} tok`
                }
              />
            ) : null}
            {agentWidthPct > 0 ? (
              <div
                style={{ width: `${agentWidthPct}%` }}
                className="h-full bg-kumi-success transition-all"
                title={
                  isZh
                    ? `个人记忆: ${metrics?.agentTokens ?? 0} tok`
                    : `Agent: ${metrics?.agentTokens ?? 0} tok`
                }
              />
            ) : null}
          </div>
          <span
            aria-hidden="true"
            style={{ insetInlineStart: `${thresholdMarkerPct}%` }}
            className="absolute bottom-0 top-0 w-0.5 bg-kumi-fg/65"
          />
        </div>

        {/* Token Breakdown */}
        <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-kumi-sm bg-kumi-surface-subtle/70 px-1.5 py-1.5">
            <div className="flex items-center justify-center gap-1 text-[10px] text-kumi-fg-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-kumi-info" aria-hidden="true" />
              <span>{isZh ? '团队' : 'Team'}</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] font-semibold tabular-nums text-kumi-fg">
              {(metrics?.teamTokens ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="rounded-kumi-sm bg-kumi-surface-subtle/70 px-1.5 py-1.5">
            <div className="flex items-center justify-center gap-1 text-[10px] text-kumi-fg-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-kumi-warning" aria-hidden="true" />
              <span>{isZh ? '项目' : 'Project'}</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] font-semibold tabular-nums text-kumi-fg">
              {(metrics?.projectTokens ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="rounded-kumi-sm bg-kumi-surface-subtle/70 px-1.5 py-1.5">
            <div className="flex items-center justify-center gap-1 text-[10px] text-kumi-fg-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-kumi-success" aria-hidden="true" />
              <span>{isZh ? '个人' : 'Agent'}</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] font-semibold tabular-nums text-kumi-fg">
              {(metrics?.agentTokens ?? 0).toLocaleString()}
            </div>
          </div>
        </div>

        {overloaded ? (
          <div className="mt-2.5 flex items-start gap-1.5 rounded-kumi-md border border-kumi-danger/30 bg-kumi-danger/10 px-2 py-1.5 text-[11px] text-kumi-danger">
            <AlertTriangle size={13} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
            <span>
              {isZh
                ? `记忆负载已超 ${thresholdPct}% 警戒线（加载 ${metrics?.loadedMemoryCount ?? 0} 条，含 ${metrics?.loadedProjectCount ?? 0} 个项目）。建议立即整理。`
                : `Memory load exceeds ${thresholdPct}% threshold (${metrics?.loadedMemoryCount ?? 0} entries across ${metrics?.loadedProjectCount ?? 0} projects).`}
            </span>
          </div>
        ) : null}

        {consolidateResult ? (
          <p className="mt-2 text-[11px] leading-relaxed text-kumi-fg-muted">{consolidateResult}</p>
        ) : null}

        <button
          type="button"
          disabled={consolidating}
          onClick={() => void handleConsolidate()}
          className={`mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-kumi-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${KUMI_FOCUS_RING} ${
            overloaded
              ? 'bg-kumi-accent text-kumi-accent-fg hover:opacity-90'
              : 'border border-kumi-border bg-kumi-bg text-kumi-fg hover:bg-kumi-surface-hover'
          }`}
        >
          {consolidating ? (
            <Loader2 size={13} className="animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles size={13} aria-hidden="true" />
          )}
          <span>{isZh ? '整理记忆' : 'Consolidate Memory'}</span>
        </button>
      </section>

      {/* Assigned Projects */}
      <section className="mt-4 space-y-2">
        <div className="flex items-center justify-between text-[11px] font-medium text-kumi-fg-muted">
          <span>
            {agent.roleKind === 'chief'
              ? isZh
                ? '全局负责项目'
                : 'Global Project Scope'
              : isZh
                ? '绑定项目'
                : 'Assigned Projects'}
          </span>
          <span className="tabular-nums">{assignedProjects.length}</span>
        </div>
        {assignedProjects.length === 0 ? (
          <p className="text-xs text-kumi-fg-muted">
            {isZh ? '暂未绑定特定项目' : 'No assigned projects'}
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {assignedProjects.map((project) => (
              <span
                key={project.id}
                className="inline-flex items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 py-1 text-[11.5px] text-kumi-fg"
              >
                <ProjectIconBadge project={project} size="xs" />
                <span className="truncate">{project.name}</span>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Active Tasks Assigned to Agent */}
      <section className="mt-4 space-y-2">
        <div className="flex items-center justify-between text-[11px] font-medium text-kumi-fg-muted">
          <span>{isZh ? '进行中任务' : 'Active Tasks'}</span>
          <span className="tabular-nums">
            {activeAgentTasks.length} / {agentTasks.length}
          </span>
        </div>
        {activeAgentTasks.length === 0 ? (
          <p className="rounded-kumi-md border border-dashed border-kumi-border px-3 py-3 text-center text-xs text-kumi-fg-muted">
            {isZh ? '当前无待处理任务' : 'No active tasks assigned'}
          </p>
        ) : (
          <div className="space-y-1.5">
            {activeAgentTasks.map((task) => {
              const sMeta = statusMeta(task.status, language)
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onOpenTask(task.id)}
                  className={`flex w-full items-start gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-2 text-start transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                >
                  <span
                    aria-hidden="true"
                    className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full"
                    style={{ backgroundColor: sMeta.color }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-kumi-fg">{task.title}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-kumi-fg-muted">
                      <span className="font-mono">{task.code}</span>
                      <span>·</span>
                      <span>{sMeta.label}</span>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </section>

      {/* Manage in Agent Roster Button */}
      <div className="mt-5 border-t border-kumi-border pt-3.5">
        <button
          type="button"
          onClick={() => onOpenAgentsManager(agent.id)}
          className={`flex w-full items-center justify-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-2 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
        >
          <SlidersHorizontal size={13} aria-hidden="true" />
          <span>{isZh ? '在团队管理中编辑' : 'Edit in Agent Roster'}</span>
        </button>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 5. Run Trace Mode                                                          */
/* -------------------------------------------------------------------------- */

interface DrawerRunTracePanelProps {
  readonly language: WorkspaceLanguage
  readonly runId: string
  readonly agents: readonly AgentProfile[]
  readonly topics: readonly Topic[]
  readonly onSelectTopic: (topicId: string) => void
  readonly onOpenAgent: (agentId: string) => void
}

function DrawerRunTracePanel(props: DrawerRunTracePanelProps): ReactNode {
  const { language, runId, agents, topics, onSelectTopic, onOpenAgent } = props
  const isZh = language === 'zh-CN'

  const [run, setRun] = useState<AgentRunRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    const load = async () => {
      try {
        const fetched = await fetchRun(runId)
        if (cancelled) return
        setRun(fetched)
        setLoading(false)
      } catch (err) {
        // Why: surface trace loading errors cleanly inside the drawer with retry support.
        if (cancelled) return
        setRun(null)
        setError(
          err instanceof Error
            ? err.message
            : isZh
              ? '加载运行追踪失败'
              : 'Failed to load run trace'
        )
        setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [runId, reloadTick, isZh])

  const spans = useMemo<readonly TraceSpan[]>(() => (run ? mapRunToTraceSpans(run) : []), [run])
  const traceLabels = useMemo(() => buildTraceLabels(language), [language])

  if (loading) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-xs text-kumi-fg-muted">
        <Loader2 size={18} className="animate-spin text-kumi-ring" aria-hidden="true" />
        <span>{isZh ? '正在加载执行链路…' : 'Loading run trace…'}</span>
      </div>
    )
  }

  if (error || !run) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <AlertTriangle size={20} className="text-kumi-warning" aria-hidden="true" />
        <p className="text-xs text-kumi-fg-muted">
          {error ?? (isZh ? '未找到执行记录' : 'Run record not found')}
        </p>
        <button
          type="button"
          onClick={() => setReloadTick((n) => n + 1)}
          className={`inline-flex items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-1.5 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
        >
          <RefreshCw size={12} aria-hidden="true" />
          <span>{isZh ? '重试' : 'Retry'}</span>
        </button>
      </div>
    )
  }

  const agent = agents.find((a) => a.id === run.agentId) ?? null
  const topic = topics.find((t) => t.id === run.topicId) ?? null

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Compact Run Summary */}
      <div className="flex-shrink-0 space-y-2 border-b border-kumi-border bg-kumi-surface/65 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenAgent(run.agentId)}
            className={`inline-flex min-w-0 items-center gap-1.5 rounded-kumi-sm text-xs font-semibold text-kumi-fg hover:text-kumi-ring ${KUMI_FOCUS_RING}`}
          >
            {agent ? <AgentAvatarBadge agent={agent} size="xs" /> : null}
            <span className="truncate">{run.agentName}</span>
          </button>
          <span
            className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
              run.status === 'success'
                ? 'bg-kumi-success/15 text-kumi-success'
                : run.status === 'running'
                  ? 'bg-kumi-info/15 text-kumi-info'
                  : 'bg-kumi-danger/15 text-kumi-danger'
            }`}
          >
            {runStatusLabel(run.status, language)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-kumi-fg-muted">
          <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px]">
            {run.modelId || 'auto'}
          </span>
          <span className="tabular-nums">{formatDurationMs(run.durationMs)}</span>
          <span>·</span>
          <span className="tabular-nums">{run.totalTokens.toLocaleString()} tok</span>
          {run.costUsd > 0 ? (
            <>
              <span>·</span>
              <span className="tabular-nums">${run.costUsd.toFixed(4)}</span>
            </>
          ) : null}
        </div>

        {topic ? (
          <button
            type="button"
            onClick={() => onSelectTopic(topic.id)}
            className={`inline-flex max-w-full items-center gap-1 text-[11px] text-kumi-fg-muted hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
          >
            <Hash size={11} aria-hidden="true" />
            <span className="truncate">{topic.title}</span>
          </button>
        ) : null}

        {run.error ? (
          <div className="rounded-kumi-sm border border-kumi-danger/30 bg-kumi-danger/10 px-2 py-1 text-[11px] text-kumi-danger">
            {run.error}
          </div>
        ) : null}
      </div>

      {/* Kumi TraceViewer */}
      <div className="min-h-0 flex-1 overflow-hidden bg-kumi-surface">
        <TraceViewer
          spans={spans}
          density="compact"
          showMinimap={false}
          showDetails
          defaultTreeWidth={156}
          labels={traceLabels}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Shared Create Task Modal                                                   */
/* -------------------------------------------------------------------------- */

interface CreateTaskModalProps {
  readonly open: boolean
  readonly language: WorkspaceLanguage
  readonly projects: readonly Project[]
  readonly agents: readonly AgentProfile[]
  readonly defaultProjectId: string | null
  readonly defaultTopicId: string | null
  readonly onClose: () => void
  readonly onSubmit: (input: {
    readonly title: string
    readonly description?: string
    readonly status: TaskStatus
    readonly priority: TaskPriority
    readonly projectId: string | null
    readonly topicId: string | null
    readonly assigneeAgentId: string | null
  }) => Promise<void>
}

function CreateTaskModal(props: CreateTaskModalProps): ReactNode {
  const { open, language, projects, agents, defaultProjectId, defaultTopicId, onClose, onSubmit } =
    props
  const isZh = language === 'zh-CN'

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<TaskStatus>('todo')
  const [priority, setPriority] = useState<TaskPriority>('medium')
  const [projectId, setProjectId] = useState<string>(defaultProjectId ?? FILTER_UNASSIGNED)
  const [assigneeId, setAssigneeId] = useState<string>(FILTER_UNASSIGNED)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setTitle('')
    setDescription('')
    setStatus('todo')
    setPriority('medium')
    setProjectId(defaultProjectId ?? FILTER_UNASSIGNED)
    setAssigneeId(FILTER_UNASSIGNED)
    setError(null)
  }, [open, defaultProjectId])

  const statusOptions = useMemo<readonly OsSelectOption[]>(
    () => TASK_STATUS_ORDER.map((s) => ({ value: s, label: statusMeta(s, language).label })),
    [language]
  )
  const priorityOptions = useMemo<readonly OsSelectOption[]>(
    () => TASK_PRIORITY_ORDER.map((p) => ({ value: p, label: priorityMeta(p, language).label })),
    [language]
  )
  const projectOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_UNASSIGNED, label: isZh ? '未关联项目' : 'No project' },
      ...projects.map((p) => ({ value: p.id, label: p.name }))
    ],
    [projects, isZh]
  )
  const assigneeOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_UNASSIGNED, label: isZh ? '未指派' : 'Unassigned' },
      ...agents.map((a) => ({ value: a.id, label: a.displayName, description: a.title }))
    ],
    [agents, isZh]
  )

  const handleSubmit = async () => {
    const trimmed = title.trim()
    if (!trimmed) {
      setError(isZh ? '请输入任务标题' : 'Please enter a task title')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await onSubmit({
        title: trimmed,
        description: description.trim() || undefined,
        status,
        priority,
        projectId: projectId === FILTER_UNASSIGNED ? null : projectId,
        topicId: defaultTopicId,
        assigneeAgentId: assigneeId === FILTER_UNASSIGNED ? null : assigneeId
      })
    } catch (err) {
      // Why: keep modal open and show backend validation/network error inline.
      setError(err instanceof Error ? err.message : isZh ? '创建任务失败' : 'Failed to create task')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <OsModal
      open={open}
      title={isZh ? '新建任务' : 'Create Task'}
      subtitle={
        isZh
          ? '创建后可直接派发给专职 Agent 或追踪验收进度'
          : 'Create a task to track or dispatch to an agent'
      }
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-kumi-fg">{isZh ? '任务标题' : 'Title'}</span>
          <input
            type="text"
            autoFocus
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              if (error) setError(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void handleSubmit()
              }
            }}
            placeholder={
              isZh
                ? '例如：梳理 Chief 记忆超载原因并输出方案'
                : 'e.g. Audit Chief memory budget overload'
            }
            className={`w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-2 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-kumi-fg">
            {isZh ? '任务说明（可选）' : 'Description (optional)'}
          </span>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={
              isZh
                ? '背景上下文、交付物要求或关联文档…'
                : 'Context, expected deliverables, or acceptance criteria…'
            }
            className={`w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-2 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '初始状态' : 'Status'}
            </span>
            <OsSelect
              value={status}
              options={statusOptions}
              onChange={(v) => {
                if (isTaskStatus(v)) setStatus(v)
              }}
              ariaLabel={isZh ? '初始状态' : 'Initial status'}
              className="w-full"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '优先级' : 'Priority'}
            </span>
            <OsSelect
              value={priority}
              options={priorityOptions}
              onChange={(v) => {
                if (isTaskPriority(v)) setPriority(v)
              }}
              ariaLabel={isZh ? '优先级' : 'Priority'}
              className="w-full"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '所属项目' : 'Project'}
            </span>
            <OsSelect
              value={projectId}
              options={projectOptions}
              onChange={setProjectId}
              ariaLabel={isZh ? '所属项目' : 'Project'}
              className="w-full"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '负责 Agent' : 'Assignee'}
            </span>
            <OsSelect
              value={assigneeId}
              options={assigneeOptions}
              onChange={setAssigneeId}
              ariaLabel={isZh ? '负责 Agent' : 'Assignee'}
              className="w-full"
            />
          </label>
        </div>

        {error ? <p className="text-xs font-medium text-kumi-danger">{error}</p> : null}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className={`rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-1.5 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className={`inline-flex items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3.5 py-1.5 text-xs font-medium text-kumi-accent-fg hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            {submitting ? (
              <Loader2 size={13} className="animate-spin" aria-hidden="true" />
            ) : (
              <FolderKanban size={13} aria-hidden="true" />
            )}
            <span>{isZh ? '创建任务' : 'Create Task'}</span>
          </button>
        </div>
      </div>
    </OsModal>
  )
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function isTaskStatus(value: string): value is TaskStatus {
  return (
    value === 'todo' || value === 'in_progress' || value === 'pending_review' || value === 'done'
  )
}

function isTaskPriority(value: string): value is TaskPriority {
  return value === 'urgent' || value === 'high' || value === 'medium' || value === 'low'
}

function normalizeExt(file: Pick<DriveFile, 'extension' | 'name'>): string {
  const raw = (file.extension || file.name.split('.').pop() || '').toLowerCase()
  return raw.startsWith('.') ? raw.slice(1) : raw
}

function isMarkdownDriveFile(file: Pick<DriveFile, 'extension' | 'name' | 'mimeType'>): boolean {
  const ext = normalizeExt(file)
  return MARKDOWN_EXTENSIONS.has(ext) || file.mimeType === 'text/markdown'
}

function isEditableDriveFile(file: DriveFile): boolean {
  if (file.base64Data && file.content === undefined) return false
  const ext = normalizeExt(file)
  if (EDITABLE_TEXT_EXTENSIONS.has(ext)) return true
  return file.mimeType.startsWith('text/') || file.mimeType === 'application/json'
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  try {
    const clean = base64.includes(',') ? (base64.split(',').pop() ?? '') : base64
    const binary = window.atob(clean)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  } catch {
    // Why: malformed base64 falls back to an empty byte array so FileViewer renders an error/empty view cleanly instead of crashing.
    return new Uint8Array(0)
  }
}

function driveFileToViewerResource(file: DriveFile): ViewerResource {
  const ext = normalizeExt(file)
  const source =
    file.base64Data && file.content === undefined
      ? ({ kind: 'bytes', bytes: decodeBase64ToBytes(file.base64Data) } as const)
      : ({ kind: 'text', text: file.content ?? '' } as const)
  return {
    id: file.id,
    name: file.name,
    mimeType: file.mimeType || undefined,
    extension: ext || undefined,
    size: file.sizeBytes,
    source
  }
}

function downloadDriveFile(file: DriveFile): void {
  const blob =
    file.base64Data && file.content === undefined
      ? new Blob([decodeBase64ToBytes(file.base64Data).slice().buffer], {
          type: file.mimeType || 'application/octet-stream'
        })
      : new Blob([file.content ?? ''], {
          type: file.mimeType || 'text/plain;charset=utf-8'
        })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file.name
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function agentStatusMeta(
  status: AgentProfile['status'],
  lang: WorkspaceLanguage
): { readonly label: string; readonly dotClass: string } {
  switch (status) {
    case 'running':
      return {
        label: lang === 'zh-CN' ? '执行中' : 'Running',
        dotClass: 'bg-kumi-info animate-pulse'
      }
    case 'waiting':
      return {
        label: lang === 'zh-CN' ? '等待确认' : 'Waiting',
        dotClass: 'bg-kumi-warning'
      }
    case 'idle':
      return {
        label: lang === 'zh-CN' ? '空闲待命' : 'Idle',
        dotClass: 'bg-kumi-success'
      }
  }
}

function runStatusLabel(status: AgentRunRecord['status'], lang: WorkspaceLanguage): string {
  switch (status) {
    case 'running':
      return lang === 'zh-CN' ? '运行中' : 'Running'
    case 'success':
      return lang === 'zh-CN' ? '成功' : 'Success'
    case 'error':
      return lang === 'zh-CN' ? '失败' : 'Error'
    case 'aborted':
      return lang === 'zh-CN' ? '已中止' : 'Aborted'
  }
}

function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function mapSpanKind(kind: AgentRunSpan['kind']): TraceSpanKind {
  switch (kind) {
    case 'llm':
      return 'llm'
    case 'tool':
      return 'tool'
    case 'delegation':
      return 'workflow'
    case 'memory':
      return 'retrieval'
  }
}

function mapSpanStatus(status: AgentRunSpan['status']): TraceSpanStatus {
  switch (status) {
    case 'success':
      return 'ok'
    case 'running':
      return 'running'
    case 'error':
      return 'error'
  }
}

function mapRunToTraceSpans(run: AgentRunRecord): readonly TraceSpan[] {
  const parsedRunStart = Date.parse(run.startedAt)
  const baseMs = Number.isNaN(parsedRunStart) ? 0 : parsedRunStart
  const rootStatus: TraceSpanStatus =
    run.status === 'success'
      ? 'ok'
      : run.status === 'running'
        ? 'running'
        : run.status === 'aborted'
          ? 'skipped'
          : 'error'

  const rootSpan: TraceSpan = {
    id: run.id,
    parentId: null,
    name: `${run.agentName} (${run.trigger})`,
    service: run.modelId || 'kumi-agent',
    kind: 'agent',
    status: rootStatus,
    startMs: 0,
    durationMs: Math.max(1, run.durationMs),
    tokens: {
      input: run.inputTokens,
      output: run.outputTokens,
      total: run.totalTokens
    },
    costUsd: run.costUsd,
    errorMessage: run.error ?? undefined,
    attributes: {
      trigger: run.trigger,
      topicId: run.topicId,
      modelId: run.modelId
    }
  }

  const childSpans: TraceSpan[] = run.spans.map((span) => {
    const parsedStart = Date.parse(span.startedAt)
    const offset = Number.isNaN(parsedStart) ? 0 : Math.max(0, parsedStart - baseMs)
    return {
      id: span.id,
      parentId: span.parentId ?? run.id,
      name: span.name,
      service: run.agentName,
      kind: mapSpanKind(span.kind),
      status: mapSpanStatus(span.status),
      startMs: offset,
      durationMs: Math.max(1, span.durationMs),
      tokens: span.tokens !== undefined ? { total: span.tokens } : undefined,
      errorMessage: span.error ?? undefined,
      input: span.input,
      output: span.output
    }
  })

  return [rootSpan, ...childSpans]
}

function buildKanbanLabels(lang: WorkspaceLanguage): Partial<KanbanLabels> | undefined {
  if (lang !== 'zh-CN') return undefined
  return {
    boardLabel: '任务看板',
    searchPlaceholder: '搜索任务…',
    clearSearch: '清除筛选',
    addCard: '新建任务',
    addCardToColumn: (columnTitle) => `在「${columnTitle}」新建任务`,
    addCardPlaceholder: '输入任务标题，回车创建…',
    confirmAdd: '创建',
    cancelAdd: '取消',
    collapseColumn: (columnTitle) => `收起 ${columnTitle}`,
    expandColumn: (columnTitle) => `展开 ${columnTitle}`,
    columnCardCount: (count, wipLimit) =>
      wipLimit && wipLimit > 0 ? `${count} / ${wipLimit} 项任务` : `${count} 项任务`,
    emptyColumn: '暂无任务',
    emptySearchColumn: '无匹配任务',
    cardActions: (cardTitle) => `「${cardTitle}」的操作`,
    draggableCardRoleDescription: '可拖拽任务卡片',
    cardKeyboardHint: '使用方向键切换任务，Alt + 方向键移动任务。',
    moveToColumn: '移动到',
    moveUp: '上移',
    moveDown: '下移',
    deleteCard: '删除任务',
    subtasksProgress: (completed, total) => `已完成 ${completed}/${total} 项子任务`,
    commentsCount: (count) => `${count} 条评论`,
    priorityLabels: {
      urgent: '紧急',
      high: '高',
      medium: '中',
      low: '低'
    },
    movedAnnouncement: (cardTitle, columnTitle, position, total) =>
      `已将「${cardTitle}」移动至「${columnTitle}」第 ${position}/${total} 位。`,
    createdAnnouncement: (cardTitle, columnTitle) => `已在「${columnTitle}」创建「${cardTitle}」。`,
    deletedAnnouncement: (cardTitle) => `已删除「${cardTitle}」。`,
    collapsedAnnouncement: (columnTitle, collapsed) =>
      collapsed ? `已收起「${columnTitle}」列。` : `已展开「${columnTitle}」列。`
  }
}

function buildFileViewerLabels(lang: WorkspaceLanguage): Partial<FileViewerLabels> | undefined {
  if (lang !== 'zh-CN') return undefined
  return {
    toolbar: '文件预览工具栏',
    loading: '正在渲染预览…',
    retry: '重试',
    download: '下载',
    zoom: '缩放',
    zoomIn: '放大',
    zoomOut: '缩小',
    fitWidth: '适应宽度',
    fitPage: '适应页面',
    actualSize: '实际大小',
    rotateClockwise: '顺时针旋转',
    fullscreen: '全屏查看',
    exitFullscreen: '退出全屏',
    find: '查找',
    findPlaceholder: '在文档中查找…',
    findMatchCase: '区分大小写',
    findPrevious: '上一个匹配',
    findNext: '下一个匹配',
    closeFind: '关闭查找',
    toggleOutline: '切换大纲',
    toggleThumbnails: '切换缩略图',
    pages: '页面',
    outline: '大纲',
    showRail: '显示导航栏',
    dockRail: '固定导航栏',
    undockRail: '取消固定导航栏',
    moreActions: '更多操作',
    unsupportedTitle: '暂不支持在线预览',
    unsupportedDescription: '请点击右上角下载按钮到本地查看。',
    errorTitle: '预览加载失败',
    showHtmlSource: '查看源码',
    showRenderedHtml: '查看渲染',
    showLineNumbers: '显示行号',
    hideLineNumbers: '隐藏行号',
    enableWordWrap: '开启自动换行',
    disableWordWrap: '关闭自动换行'
  }
}

function buildMarkdownEditorLabels(
  lang: WorkspaceLanguage
): Partial<MarkdownEditorLabels> | undefined {
  if (lang !== 'zh-CN') return undefined
  return {
    modeWrite: '编辑',
    modeSplit: '分栏',
    modePreview: '预览',
    placeholder: '使用 Markdown 编写文档内容，输入 / 插入块…',
    emptyPreview: '暂无可预览内容'
  }
}

function buildTraceLabels(lang: WorkspaceLanguage): Partial<TraceLabels> | undefined {
  if (lang !== 'zh-CN') return undefined
  return {
    region: 'Agent 执行追踪',
    searchPlaceholder: '过滤 Span…',
    filterAll: '全部',
    filterErrors: '错误',
    filterSlow: '慢调用',
    spanColumnHeader: '调用步骤',
    timelineColumnHeader: '时间线',
    detailTabOverview: '概览',
    detailTabIo: '输入 / 输出',
    detailTabEvents: '事件',
    detailStart: '起始偏移',
    detailDuration: '耗时',
    detailSelfTime: '自身耗时',
    detailTokens: 'Tokens',
    detailCost: '成本',
    detailService: '服务 / 模型',
    detailStatus: '状态',
    detailInput: '输入参数',
    detailOutput: '输出结果',
    detailNoPayload: '无载荷数据',
    emptyTitle: '暂无执行步骤',
    noMatchesTitle: '无匹配步骤',
    clearFilters: '清除筛选'
  }
}
