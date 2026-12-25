// Full-width center views for Kumi OS: multi-column FullKanbanView and two-pane CloudDriveView with TreeView, FileViewer, MarkdownEditor, and version history.
import {
  KanbanBoard,
  type KanbanCardData,
  type KanbanColumnData,
  type KanbanLabels
} from '@jeryfan/kumi/kanban'
import { MarkdownEditor, type MarkdownEditorLabels } from '@jeryfan/kumi/markdown-editor'
import { TreeView, type TreeNodeData, type TreeViewLabels } from '@jeryfan/kumi/tree-view'
import { FileViewer, type FileViewerLabels, type ViewerResource } from '@jeryfan/kumi/viewer'
import {
  AlertTriangle,
  ArrowLeft,
  AtSign,
  CheckCircle2,
  Columns3,
  Download,
  Eye,
  File,
  FileCode2,
  FileImage,
  FileJson,
  FilePlus2,
  FileText,
  Folder,
  FolderKanban,
  FolderOpen,
  HardDrive,
  History,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode
} from 'react'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { createDriveFile, deleteDriveFile, fetchDriveFile, updateDriveFile } from './api.js'
import type {
  AgentProfile,
  DriveFile,
  DriveFileSummary,
  OsTask,
  Project,
  TaskPriority,
  TaskStatus,
  WorkspaceLanguage
} from './types.js'
import {
  formatBytes,
  formatRelativeTime,
  KUMI_FOCUS_RING,
  OsModal,
  OsSelect,
  priorityMeta,
  ProjectIconBadge,
  statusMeta,
  type OsSelectOption
} from './uiPrimitives.js'

export interface FullKanbanViewProps {
  readonly language: WorkspaceLanguage
  readonly tasks: readonly OsTask[]
  readonly projects: readonly Project[]
  readonly agents: readonly AgentProfile[]
  readonly selectedProjectId: string | null
  readonly activeTopicId: string | null
  readonly selectedTaskId?: string | null
  readonly onBack: () => void
  readonly onOpenTask: (taskId: string) => void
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
}

export interface CloudDriveViewProps {
  readonly language: WorkspaceLanguage
  readonly driveFiles: readonly DriveFileSummary[]
  readonly projects: readonly Project[]
  readonly selectedProjectId: string | null
  readonly activeTopicId: string | null
  readonly initialFileId?: string | null
  readonly onBack: () => void
  readonly onInsertDocMention: (file: Pick<DriveFile, 'id' | 'docNumber' | 'name'>) => void
  readonly onDriveFileCreated?: (file: DriveFile) => void
  readonly onDriveFileUpdated?: (file: DriveFile) => void
  readonly onDriveFileDeleted?: (fileId: string) => void
}

interface DriveTreeNodeMeta {
  readonly kind: 'folder' | 'file'
  readonly fileId?: string
  readonly folderPath?: string
}

const TASK_STATUS_ORDER: readonly TaskStatus[] = ['todo', 'in_progress', 'pending_review', 'done']

const TASK_PRIORITY_ORDER: readonly TaskPriority[] = ['urgent', 'high', 'medium', 'low']

const FILTER_ALL = '__all__'
const FILTER_UNASSIGNED = '__unassigned__'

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

const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'go',
  'rs',
  'java',
  'sql',
  'sh',
  'bash',
  'css',
  'scss',
  'html',
  'xml',
  'yaml',
  'yml',
  'toml'
])

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico'])

const FOLDER_PRESETS_ZH = ['/调研报告', '/架构规范', '/运维与成本', '/产品文档', '/上传附件']
const FOLDER_PRESETS_EN = ['/Research', '/Specs', '/Operations', '/Product Docs', '/Uploads']

function normalizeDriveFolderPath(raw: string, fallback: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return fallback
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return withLeading.replace(/\/+$/, '') || fallback
}

/* -------------------------------------------------------------------------- */
/* FullKanbanView                                                             */
/* -------------------------------------------------------------------------- */

export function FullKanbanView(props: FullKanbanViewProps): ReactNode {
  const {
    language,
    tasks,
    projects,
    agents,
    selectedProjectId,
    activeTopicId,
    selectedTaskId = null,
    onBack,
    onOpenTask,
    onCreateTask,
    onUpdateTask,
    onDeleteTask
  } = props

  const isZh = language === 'zh-CN'

  const [projectFilter, setProjectFilter] = useState<string>(selectedProjectId ?? FILTER_ALL)
  const [assigneeFilter, setAssigneeFilter] = useState<string>(FILTER_ALL)
  const [priorityFilter, setPriorityFilter] = useState<string>(FILTER_ALL)
  const [createOpen, setCreateOpen] = useState(false)

  useEffect(() => {
    setProjectFilter(selectedProjectId ?? FILTER_ALL)
  }, [selectedProjectId])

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
      if (projectFilter !== FILTER_ALL && task.projectId !== projectFilter) return false
      if (priorityFilter !== FILTER_ALL && task.priority !== priorityFilter) return false
      if (assigneeFilter === FILTER_UNASSIGNED) {
        if (task.assigneeAgentId !== null) return false
      } else if (assigneeFilter !== FILTER_ALL && task.assigneeAgentId !== assigneeFilter) {
        return false
      }
      return true
    })
  }, [tasks, projectFilter, priorityFilter, assigneeFilter])

  const cards = useMemo<readonly KanbanCardData<OsTask>[]>(
    () =>
      filteredTasks.map((task) => {
        const agent = task.assigneeAgentId ? agentMap.get(task.assigneeAgentId) : undefined
        const project = task.projectId ? projectMap.get(task.projectId) : undefined
        const tags = [
          ...(project
            ? [{ id: `proj-${project.id}`, label: project.name, color: project.color }]
            : []),
          ...task.tags.slice(0, 3).map((tag) => ({ id: `tag-${tag}`, label: tag }))
        ]
        return {
          id: task.id,
          columnId: task.status,
          title: task.title,
          identifier: task.code,
          description: task.description || undefined,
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
      { value: FILTER_ALL, label: isZh ? '全部项目' : 'All Projects' },
      ...projects.map((p) => ({ value: p.id, label: p.name }))
    ],
    [projects, isZh]
  )

  const assigneeOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_ALL, label: isZh ? '全部负责人' : 'All Assignees' },
      { value: FILTER_UNASSIGNED, label: isZh ? '未指派' : 'Unassigned' },
      ...agents.map((a) => ({ value: a.id, label: a.displayName }))
    ],
    [agents, isZh]
  )

  const priorityOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_ALL, label: isZh ? '全部优先级' : 'All Priorities' },
      ...TASK_PRIORITY_ORDER.map((pr) => ({
        value: pr,
        label: priorityMeta(pr, language).label
      }))
    ],
    [language, isZh]
  )

  const kanbanLabels = useMemo(() => buildKanbanLabels(language), [language])
  const pendingReviewCount = useMemo(
    () => filteredTasks.filter((t) => t.status === 'pending_review').length,
    [filteredTasks]
  )

  const hasFilters =
    projectFilter !== FILTER_ALL || assigneeFilter !== FILTER_ALL || priorityFilter !== FILTER_ALL

  return (
    <section
      aria-label={isZh ? '全屏看板总览' : 'Full Kanban Board'}
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg"
    >
      {/* Top Bar */}
      <header className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className={`inline-flex flex-shrink-0 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-bg px-2.5 py-1 text-xs font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
          >
            <ArrowLeft size={13} aria-hidden="true" />
            <span>{isZh ? '返回话题' : 'Back to Topic'}</span>
          </button>
          <div className="flex min-w-0 items-center gap-2">
            <Columns3 size={15} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
            <h1 className="truncate text-sm font-semibold tracking-tight text-kumi-fg">
              {isZh ? '看板总览' : 'Kanban Overview'}
            </h1>
            <span className="flex-shrink-0 rounded-full bg-kumi-surface-subtle px-2 py-0.5 text-[11px] font-medium tabular-nums text-kumi-fg-muted">
              {isZh ? `${filteredTasks.length} 项` : `${filteredTasks.length} tasks`}
            </span>
            {pendingReviewCount > 0 ? (
              <span className="inline-flex flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-kumi-warning/15 px-2 py-0.5 text-[11px] font-medium text-kumi-warning">
                <CheckCircle2 size={11} aria-hidden="true" />
                <span>
                  {isZh ? `${pendingReviewCount} 待确认` : `${pendingReviewCount} to review`}
                </span>
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <OsSelect
            size="xs"
            value={projectFilter}
            options={projectOptions}
            onChange={setProjectFilter}
            ariaLabel={isZh ? '按项目筛选' : 'Filter by project'}
            className="w-32"
          />
          <OsSelect
            size="xs"
            value={assigneeFilter}
            options={assigneeOptions}
            onChange={setAssigneeFilter}
            ariaLabel={isZh ? '按负责人筛选' : 'Filter by assignee'}
            className="w-32"
          />
          <OsSelect
            size="xs"
            value={priorityFilter}
            options={priorityOptions}
            onChange={setPriorityFilter}
            ariaLabel={isZh ? '按优先级筛选' : 'Filter by priority'}
            className="w-28"
          />
          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setProjectFilter(FILTER_ALL)
                setAssigneeFilter(FILTER_ALL)
                setPriorityFilter(FILTER_ALL)
              }}
              className={`rounded-kumi-md px-2 py-1 text-[11.5px] font-medium text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
            >
              {isZh ? '清除' : 'Clear'}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className={`inline-flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-kumi-md bg-kumi-accent px-2.5 py-1.5 text-xs font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 ${KUMI_FOCUS_RING}`}
          >
            <Plus size={13} aria-hidden="true" />
            <span>{isZh ? '新建任务' : 'New Task'}</span>
          </button>
        </div>
      </header>

      {/* Multi-Column Kumi KanbanBoard */}
      <div className="min-h-0 flex-1 overflow-hidden bg-kumi-bg/45 p-3">
        <KanbanBoard<OsTask>
          layout="columns"
          columns={columns}
          cards={cards}
          selectedCardId={selectedTaskId}
          allowCreate
          allowDrag
          allowCollapse
          toolbar
          searchable
          labels={kanbanLabels}
          onCardClick={(card) => onOpenTask(card.id)}
          onCreateCard={(event) => {
            const status: TaskStatus = isTaskStatus(event.columnId) ? event.columnId : 'todo'
            void onCreateTask({
              title: event.title,
              status,
              priority: 'medium',
              projectId: projectFilter === FILTER_ALL ? null : projectFilter,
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
          renderCardFooter={(card) => {
            const task = card.data
            if (!task) return null
            const docCount = task.linkedDocIds.length
            if (docCount === 0 && task.status !== 'pending_review') return null
            return (
              <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-kumi-border/60 pt-1.5 text-[10.5px] text-kumi-fg-muted">
                {task.status === 'pending_review' ? (
                  <span className="inline-flex flex-shrink-0 items-center gap-1 whitespace-nowrap font-medium text-kumi-warning">
                    <CheckCircle2 size={11} className="flex-shrink-0" aria-hidden="true" />
                    <span>{isZh ? '待人工确认' : 'Needs Review'}</span>
                  </span>
                ) : (
                  <span />
                )}
                {docCount > 0 ? (
                  <span className="inline-flex flex-shrink-0 items-center gap-1 tabular-nums">
                    <Paperclip size={10} aria-hidden="true" />
                    <span>{docCount}</span>
                  </span>
                ) : null}
              </div>
            )
          }}
          className="h-full"
        />
      </div>

      {/* Create Task Modal */}
      <FullBoardCreateTaskModal
        open={createOpen}
        language={language}
        projects={projects}
        agents={agents}
        defaultProjectId={projectFilter === FILTER_ALL ? null : projectFilter}
        defaultTopicId={activeTopicId}
        onClose={() => setCreateOpen(false)}
        onSubmit={async (payload) => {
          await onCreateTask(payload)
          setCreateOpen(false)
        }}
      />
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* CloudDriveView                                                             */
/* -------------------------------------------------------------------------- */

export function CloudDriveView(props: CloudDriveViewProps): ReactNode {
  const {
    language,
    driveFiles,
    projects,
    selectedProjectId,
    activeTopicId,
    initialFileId = null,
    onBack,
    onInsertDocMention,
    onDriveFileCreated,
    onDriveFileUpdated,
    onDriveFileDeleted
  } = props

  const isZh = language === 'zh-CN'
  const registry = useMemo(() => getPlaygroundViewerRegistry(language), [language])
  const uploadInputRef = useRef<HTMLInputElement | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [projectFilter, setProjectFilter] = useState<string>(selectedProjectId ?? FILTER_ALL)
  const [selectedFileId, setSelectedFileId] = useState<string | null>(
    initialFileId ?? driveFiles[0]?.id ?? null
  )
  const [expandedFolderIds, setExpandedFolderIds] = useState<readonly string[]>([])

  const [activeFile, setActiveFile] = useState<DriveFile | null>(null)
  const [fileLoading, setFileLoading] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const [viewMode, setViewMode] = useState<'preview' | 'edit'>('preview')
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [showVersions, setShowVersions] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const [createDocOpen, setCreateDocOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [toast, setToast] = useState<{
    readonly tone: 'ok' | 'error'
    readonly text: string
  } | null>(null)

  useEffect(() => {
    setProjectFilter(selectedProjectId ?? FILTER_ALL)
  }, [selectedProjectId])

  useEffect(() => {
    if (initialFileId) {
      setSelectedFileId(initialFileId)
    }
  }, [initialFileId])

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const strippedHash = q.startsWith('#') ? q.slice(1) : q
    return driveFiles.filter((file) => {
      if (projectFilter !== FILTER_ALL && file.projectId !== projectFilter) {
        return false
      }
      if (!q) return true
      const docNumStr = String(file.docNumber)
      if (docNumStr === strippedHash || `#${docNumStr}`.includes(q)) return true
      if (file.name.toLowerCase().includes(q)) return true
      if (file.folderPath.toLowerCase().includes(q)) return true
      if (file.preview.toLowerCase().includes(q)) return true
      return false
    })
  }, [driveFiles, projectFilter, searchQuery])

  // Auto-select first matching file if current selection disappears
  useEffect(() => {
    if (filteredFiles.length === 0) {
      if (selectedFileId !== null) setSelectedFileId(null)
      return
    }
    if (!selectedFileId || !filteredFiles.some((f) => f.id === selectedFileId)) {
      setSelectedFileId(filteredFiles[0]?.id ?? null)
    }
  }, [filteredFiles, selectedFileId])

  // Fetch full DriveFile whenever selectedFileId changes
  useEffect(() => {
    if (!selectedFileId) {
      setActiveFile(null)
      setFileLoading(false)
      setFileError(null)
      return
    }
    let cancelled = false
    setFileLoading(true)
    setFileError(null)
    setViewMode('preview')
    setShowVersions(false)
    setConfirmDelete(false)

    const load = async () => {
      try {
        const loaded = await fetchDriveFile(selectedFileId)
        if (cancelled) return
        setActiveFile(loaded)
        setDraft(loaded.content ?? '')
        setFileLoading(false)
      } catch (err) {
        // Why: show recoverable error state inside the right viewer pane when loading a Drive file fails.
        if (cancelled) return
        setActiveFile(null)
        setFileError(
          err instanceof Error ? err.message : isZh ? '加载文档失败' : 'Failed to load file'
        )
        setFileLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [selectedFileId, reloadTick, isZh])

  // Build folder-grouped TreeView nodes
  const treeNodes = useMemo<readonly TreeNodeData<DriveTreeNodeMeta>[]>(() => {
    const groups = new Map<string, DriveFileSummary[]>()
    const defaultFolder = isZh ? '/未分类' : '/General'
    for (const file of filteredFiles) {
      const folder = normalizeDriveFolderPath(file.folderPath, defaultFolder)
      const list = groups.get(folder) ?? []
      list.push(file)
      groups.set(folder, list)
    }

    const sortedFolders = Array.from(groups.entries()).toSorted(([a], [b]) =>
      a.localeCompare(b, 'zh-CN')
    )
    return sortedFolders.map(([folderName, files]) => {
      const sortedFiles = files.toSorted((a, b) => b.docNumber - a.docNumber)
      return {
        id: `folder:${folderName}`,
        label: folderName,
        icon: <Folder size={14} className="text-kumi-fg-muted" aria-hidden="true" />,
        expandedIcon: <FolderOpen size={14} className="text-kumi-ring" aria-hidden="true" />,
        badge: (
          <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] tabular-nums text-kumi-fg-muted">
            {sortedFiles.length}
          </span>
        ),
        data: { kind: 'folder', folderPath: folderName },
        children: sortedFiles.map((file) => ({
          id: file.id,
          label: file.name,
          icon: fileKindIcon(file),
          badge: (
            <span className="rounded bg-kumi-surface-subtle px-1 py-0.5 font-mono text-[10px] font-semibold text-kumi-fg-muted">
              #{file.docNumber}
            </span>
          ),
          data: { kind: 'file', fileId: file.id }
        }))
      }
    })
  }, [filteredFiles, isZh])

  // Auto-expand every newly appearing folder (including newly created/uploaded doc folders)
  const seenFoldersRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const nextToExpand: string[] = []
    for (const node of treeNodes) {
      if (!seenFoldersRef.current.has(node.id)) {
        seenFoldersRef.current.add(node.id)
        nextToExpand.push(node.id)
      }
    }
    if (nextToExpand.length > 0) {
      setExpandedFolderIds((prev) => Array.from(new Set([...prev, ...nextToExpand])))
    }
  }, [treeNodes])

  const projectOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_ALL, label: isZh ? '全部项目' : 'All Projects' },
      ...projects.map((p) => ({ value: p.id, label: p.name }))
    ],
    [projects, isZh]
  )

  const editable = activeFile ? isEditableDriveFile(activeFile) : false
  const isMarkdown = activeFile ? isMarkdownDriveFile(activeFile) : false
  const isDirty = activeFile !== null && editable && draft !== (activeFile.content ?? '')

  const viewerResource = useMemo<ViewerResource | null>(
    () => (activeFile ? driveFileToViewerResource(activeFile) : null),
    [activeFile]
  )

  const viewerLabels = useMemo(() => buildFileViewerLabels(language), [language])
  const mdEditorLabels = useMemo(() => buildMarkdownEditorLabels(language), [language])
  const treeLabels = useMemo(() => buildTreeViewLabels(language), [language])

  const showToast = useCallback((tone: 'ok' | 'error', text: string) => {
    setToast({ tone, text })
  }, [])

  const handleSave = useCallback(async () => {
    if (!activeFile || !editable) return
    setSaving(true)
    try {
      const updated = await updateDriveFile(activeFile.id, { content: draft })
      setActiveFile(updated)
      setDraft(updated.content ?? '')
      onDriveFileUpdated?.(updated)
      showToast(
        'ok',
        isZh
          ? `已保存新版本 v${updated.versions.length}`
          : `Saved version v${updated.versions.length}`
      )
    } catch (err) {
      // Why: report Drive save failure in the banner while keeping the user's draft intact.
      showToast('error', err instanceof Error ? err.message : isZh ? '保存失败' : 'Save failed')
    } finally {
      setSaving(false)
    }
  }, [activeFile, editable, draft, onDriveFileUpdated, showToast, isZh])

  const handleDelete = useCallback(async () => {
    if (!activeFile) return
    setDeleting(true)
    try {
      const removedId = activeFile.id
      await deleteDriveFile(removedId)
      setConfirmDelete(false)
      setActiveFile(null)
      onDriveFileDeleted?.(removedId)
      showToast('ok', isZh ? '文档已删除' : 'File deleted')
    } catch (err) {
      // Why: display delete error cleanly without unmounting the current file.
      showToast('error', err instanceof Error ? err.message : isZh ? '删除失败' : 'Delete failed')
    } finally {
      setDeleting(false)
    }
  }, [activeFile, onDriveFileDeleted, showToast, isZh])

  const handleUploadChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0]
    event.target.value = ''
    if (!picked) return
    setUploading(true)
    try {
      const ext = (picked.name.split('.').pop() ?? '').toLowerCase()
      const isTextLike =
        EDITABLE_TEXT_EXTENSIONS.has(ext) ||
        picked.type.startsWith('text/') ||
        picked.type === 'application/json'

      let created: DriveFile
      if (isTextLike) {
        const text = await picked.text()
        created = await createDriveFile({
          name: picked.name,
          folderPath: isZh ? '/上传附件' : '/Uploads',
          mimeType: picked.type || inferMimeType(ext),
          extension: ext || 'txt',
          content: text,
          projectId: projectFilter === FILTER_ALL ? null : projectFilter,
          sourceTopicId: activeTopicId
        })
      } else {
        const base64Data = await readFileAsBase64(picked)
        created = await createDriveFile({
          name: picked.name,
          folderPath: isZh ? '/上传附件' : '/Uploads',
          mimeType: picked.type || 'application/octet-stream',
          extension: ext || 'bin',
          base64Data,
          projectId: projectFilter === FILTER_ALL ? null : projectFilter,
          sourceTopicId: activeTopicId
        })
      }

      onDriveFileCreated?.(created)
      const folderNodeId = `folder:${normalizeDriveFolderPath(created.folderPath, isZh ? '/上传附件' : '/Uploads')}`
      setExpandedFolderIds((prev) => (prev.includes(folderNodeId) ? prev : [...prev, folderNodeId]))
      setSelectedFileId(created.id)
      setActiveFile(created)
      setDraft(created.content ?? '')
      showToast(
        'ok',
        isZh
          ? `已上传 #${created.docNumber} ${created.name}`
          : `Uploaded #${created.docNumber} ${created.name}`
      )
    } catch (err) {
      // Why: show upload errors cleanly inline in the Cloud Drive toolbar.
      showToast('error', err instanceof Error ? err.message : isZh ? '上传失败' : 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  const activeProject = activeFile?.projectId
    ? (projectMap.get(activeFile.projectId) ?? null)
    : null

  return (
    <section
      aria-label={isZh ? '云盘文档中心' : 'Cloud Drive'}
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg"
    >
      {/* Top Toolbar */}
      <header className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-kumi-border bg-kumi-surface px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className={`inline-flex items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-bg px-2.5 py-1 text-xs font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
          >
            <ArrowLeft size={13} aria-hidden="true" />
            <span>{isZh ? '返回话题' : 'Back to Topic'}</span>
          </button>
          <div className="flex min-w-0 items-center gap-2">
            <HardDrive size={16} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
            <h1 className="truncate text-sm font-semibold tracking-tight text-kumi-fg">
              {isZh ? '云盘 · 统一文档与报告中心' : 'Cloud Drive · Documents & Reports'}
            </h1>
            <span className="rounded-full bg-kumi-surface-subtle px-2 py-0.5 text-[11px] font-medium tabular-nums text-kumi-fg-muted">
              {filteredFiles.length}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Search Input */}
          <div className="relative">
            <Search
              size={13}
              aria-hidden="true"
              className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-kumi-fg-muted"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isZh ? '搜索 #编号 或文档名…' : 'Search #number or name…'}
              aria-label={isZh ? '搜索云盘文档' : 'Search Cloud Drive'}
              className={`h-7 w-48 rounded-kumi-md border border-kumi-border bg-kumi-bg pe-7 ps-8 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label={isZh ? '清空搜索' : 'Clear search'}
                onClick={() => setSearchQuery('')}
                className="absolute end-2 top-1/2 -translate-y-1/2 text-kumi-fg-muted hover:text-kumi-fg"
              >
                <X size={12} />
              </button>
            ) : null}
          </div>

          <OsSelect
            size="xs"
            value={projectFilter}
            options={projectOptions}
            onChange={setProjectFilter}
            ariaLabel={isZh ? '按项目筛选文档' : 'Filter documents by project'}
            className="w-36"
          />

          <button
            type="button"
            onClick={() => setCreateDocOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-2.5 py-1.5 text-xs font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 ${KUMI_FOCUS_RING}`}
          >
            <FilePlus2 size={13} aria-hidden="true" />
            <span>{isZh ? '新建文档' : 'New Document'}</span>
          </button>

          <button
            type="button"
            disabled={uploading}
            onClick={() => uploadInputRef.current?.click()}
            className={`inline-flex items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-1.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            {uploading ? (
              <Loader2 size={13} className="animate-spin" aria-hidden="true" />
            ) : (
              <Upload size={13} aria-hidden="true" />
            )}
            <span>{isZh ? '上传文件' : 'Upload File'}</span>
          </button>
          <input
            ref={uploadInputRef}
            type="file"
            className="hidden"
            onChange={(e) => void handleUploadChange(e)}
          />
        </div>
      </header>

      {/* Inline Toast Bar */}
      {toast ? (
        <div
          className={`flex flex-shrink-0 items-center justify-between gap-2 border-b px-4 py-1.5 text-xs ${
            toast.tone === 'ok'
              ? 'border-kumi-success/25 bg-kumi-success/10 text-kumi-success'
              : 'border-kumi-danger/25 bg-kumi-danger/10 text-kumi-danger'
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            aria-label={isZh ? '关闭提示' : 'Dismiss'}
            onClick={() => setToast(null)}
            className="opacity-75 hover:opacity-100"
          >
            <X size={13} />
          </button>
        </div>
      ) : null}

      {/* Split Two-Pane Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Folder/File TreeView Pane */}
        <aside
          aria-label={isZh ? '云盘目录树' : 'Drive folders'}
          className="flex w-[256px] flex-shrink-0 flex-col border-e border-kumi-border bg-kumi-bg"
        >
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            <TreeView<DriveTreeNodeMeta>
              nodes={treeNodes}
              expandedIds={expandedFolderIds}
              onExpandedIdsChange={setExpandedFolderIds}
              expandOnClick="row"
              selectionMode="single"
              selectedIds={selectedFileId ? [selectedFileId] : []}
              activeId={selectedFileId}
              searchable={false}
              indentGuides
              density="compact"
              labels={treeLabels}
              onActivate={(node) => {
                if (node.data?.kind === 'file' && node.data.fileId) {
                  setSelectedFileId(node.data.fileId)
                }
              }}
              onSelectedIdsChange={(ids) => {
                const first = ids[0]
                if (first && !first.startsWith('folder:')) {
                  setSelectedFileId(first)
                }
              }}
              className="h-full border-0 bg-transparent"
            />
          </div>
        </aside>

        {/* Right File Viewer / Editor Pane */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-kumi-surface">
          {!selectedFileId ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-kumi-fg-muted">
              <HardDrive size={28} className="opacity-40" aria-hidden="true" />
              <div className="text-sm font-medium text-kumi-fg">
                {isZh ? '选择左侧文档开始预览或编辑' : 'Select a document from the tree'}
              </div>
              <p className="max-w-xs text-xs">
                {isZh
                  ? '支持 Markdown、JSON、PDF、Office 文档、表格与代码文件的统一编号管理与版本留存。'
                  : 'Browse, edit, version, and cite numbered workspace documents and uploaded attachments.'}
              </p>
            </div>
          ) : fileLoading ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-kumi-fg-muted">
              <Loader2 size={18} className="animate-spin text-kumi-ring" aria-hidden="true" />
              <span>{isZh ? '正在加载文档内容…' : 'Loading document…'}</span>
            </div>
          ) : fileError || !activeFile ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <AlertTriangle size={20} className="text-kumi-warning" aria-hidden="true" />
              <p className="text-xs text-kumi-fg-muted">
                {fileError ?? (isZh ? '无法读取该文档' : 'Unable to load document')}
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
          ) : (
            <>
              {/* Selected File Header */}
              <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex-shrink-0 rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-xs font-semibold text-kumi-ring">
                    #{activeFile.docNumber}
                  </span>
                  <div className="min-w-0">
                    <h2
                      title={activeFile.name}
                      className="truncate text-[13.5px] font-semibold text-kumi-fg"
                    >
                      {activeFile.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-kumi-fg-muted">
                      <span>
                        {normalizeDriveFolderPath(
                          activeFile.folderPath,
                          isZh ? '/调研报告' : '/Research'
                        )}
                      </span>
                      <span>·</span>
                      <span>{formatBytes(activeFile.sizeBytes)}</span>
                      <span>·</span>
                      <span>{formatRelativeTime(activeFile.updatedAt, language)}</span>
                      {activeProject ? (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <ProjectIconBadge project={activeProject} size="xs" />
                            <span>{activeProject.name}</span>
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
                      aria-label={isZh ? '切换预览或编辑' : 'Toggle preview or edit'}
                      className="inline-flex rounded-kumi-md border border-kumi-border bg-kumi-bg p-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => setViewMode('preview')}
                        className={`inline-flex items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11.5px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                          viewMode === 'preview'
                            ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                            : 'text-kumi-fg-muted hover:text-kumi-fg'
                        }`}
                      >
                        <Eye size={12} aria-hidden="true" />
                        <span>{isZh ? '预览' : 'Preview'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('edit')}
                        className={`inline-flex items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11.5px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                          viewMode === 'edit'
                            ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                            : 'text-kumi-fg-muted hover:text-kumi-fg'
                        }`}
                      >
                        <Pencil size={12} aria-hidden="true" />
                        <span>{isZh ? '编辑' : 'Edit'}</span>
                      </button>
                    </div>
                  ) : null}

                  {viewMode === 'edit' && editable ? (
                    <button
                      type="button"
                      disabled={saving || !isDirty}
                      onClick={() => void handleSave()}
                      className={`inline-flex items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-2.5 py-1.5 text-xs font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 disabled:opacity-45 ${KUMI_FOCUS_RING}`}
                    >
                      {saving ? (
                        <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Save size={12} aria-hidden="true" />
                      )}
                      <span>{isZh ? '保存版本' : 'Save Version'}</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => onInsertDocMention(activeFile)}
                    className={`inline-flex items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-1.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                  >
                    <AtSign size={12} className="text-kumi-ring" aria-hidden="true" />
                    <span>{isZh ? '引用到话题' : 'Cite in Topic'}</span>
                  </button>

                  <button
                    type="button"
                    aria-expanded={showVersions}
                    onClick={() => setShowVersions((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-kumi-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                      showVersions
                        ? 'border-kumi-ring/45 bg-kumi-surface-subtle text-kumi-fg'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                    }`}
                  >
                    <History size={12} aria-hidden="true" />
                    <span className="tabular-nums">v{Math.max(1, activeFile.versions.length)}</span>
                  </button>

                  <button
                    type="button"
                    aria-label={isZh ? '下载文件' : 'Download file'}
                    title={isZh ? '下载文件' : 'Download file'}
                    onClick={() => downloadDriveFile(activeFile)}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
                  >
                    <Download size={13} aria-hidden="true" />
                  </button>

                  {confirmDelete ? (
                    <div className="inline-flex items-center gap-1 rounded-kumi-md border border-kumi-danger/35 bg-kumi-danger/10 px-2 py-0.5">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleDelete()}
                        className={`text-[11px] font-semibold text-kumi-danger hover:underline disabled:opacity-50 ${KUMI_FOCUS_RING}`}
                      >
                        {isZh ? '确认删除' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="text-kumi-fg-muted hover:text-kumi-fg"
                        aria-label={isZh ? '取消删除' : 'Cancel delete'}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={isZh ? '删除文档' : 'Delete document'}
                      title={isZh ? '删除文档' : 'Delete document'}
                      onClick={() => setConfirmDelete(true)}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted transition-colors hover:border-kumi-danger/40 hover:bg-kumi-danger/10 hover:text-kumi-danger ${KUMI_FOCUS_RING}`}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Collapsible Version History Drawer */}
              {showVersions ? (
                <div className="max-h-44 flex-shrink-0 overflow-y-auto border-b border-kumi-border bg-kumi-bg/70 px-4 py-2.5">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold text-kumi-fg">
                      {isZh ? '版本历史' : 'Version History'} ({activeFile.versions.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowVersions(false)}
                      className="text-[11px] text-kumi-fg-muted hover:text-kumi-fg"
                    >
                      {isZh ? '收起' : 'Close'}
                    </button>
                  </div>
                  {activeFile.versions.length === 0 ? (
                    <p className="text-xs text-kumi-fg-muted">
                      {isZh
                        ? '暂无历史快照（二进制附件仅保留当前文件）'
                        : 'No text version snapshots yet.'}
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {activeFile.versions.toReversed().map((ver) => (
                        <div
                          key={ver.version}
                          className="flex items-center justify-between gap-3 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-kumi-fg">
                              v{ver.version}
                            </span>
                            <span className="truncate text-kumi-fg-muted">
                              {ver.updatedBy} · {formatRelativeTime(ver.updatedAt, language)}
                            </span>
                          </div>
                          {editable ? (
                            <button
                              type="button"
                              onClick={() => {
                                setDraft(ver.content)
                                setViewMode('edit')
                                showToast(
                                  'ok',
                                  isZh
                                    ? `已载入 v${ver.version} 到编辑器，点击「保存版本」即可生效`
                                    : `Loaded v${ver.version} into editor. Click Save Version to apply.`
                                )
                              }}
                              className={`inline-flex flex-shrink-0 items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-kumi-ring hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                            >
                              <RotateCcw size={11} aria-hidden="true" />
                              <span>{isZh ? '恢复此版' : 'Load'}</span>
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              {/* Viewer / Editor Content Stage */}
              <div className="min-h-0 flex-1 overflow-hidden">
                {viewMode === 'preview' ? (
                  <FileViewer
                    resource={viewerResource}
                    registry={registry}
                    toolbar="embedded"
                    onDownload={() => downloadDriveFile(activeFile)}
                    labels={viewerLabels}
                    className="h-full border-0"
                  />
                ) : isMarkdown ? (
                  <MarkdownEditor
                    value={draft}
                    onValueChange={setDraft}
                    defaultMode="split"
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
                    aria-label={isZh ? '编辑文档内容' : 'Edit document source'}
                    className="h-full w-full resize-none bg-kumi-surface p-4 font-mono text-xs leading-relaxed text-kumi-fg focus:outline-none"
                  />
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create Document Modal */}
      <CreateDocumentModal
        open={createDocOpen}
        language={language}
        projects={projects}
        defaultProjectId={projectFilter === FILTER_ALL ? null : projectFilter}
        defaultTopicId={activeTopicId}
        onClose={() => setCreateDocOpen(false)}
        onCreated={(created) => {
          setCreateDocOpen(false)
          onDriveFileCreated?.(created)
          const folderNodeId = `folder:${normalizeDriveFolderPath(created.folderPath, isZh ? '/调研报告' : '/Research')}`
          setExpandedFolderIds((prev) =>
            prev.includes(folderNodeId) ? prev : [...prev, folderNodeId]
          )
          setSelectedFileId(created.id)
          setActiveFile(created)
          setDraft(created.content ?? '')
          setViewMode('edit')
          showToast(
            'ok',
            isZh
              ? `已创建 #${created.docNumber} ${created.name}`
              : `Created #${created.docNumber} ${created.name}`
          )
        }}
      />
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Modals                                                                     */
/* -------------------------------------------------------------------------- */

interface FullBoardCreateTaskModalProps {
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

function FullBoardCreateTaskModal(props: FullBoardCreateTaskModalProps): ReactNode {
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
      // Why: keep create modal open with inline error if the API rejects the payload.
      setError(err instanceof Error ? err.message : isZh ? '创建任务失败' : 'Failed to create task')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <OsModal
      open={open}
      title={isZh ? '新建任务' : 'New Task'}
      subtitle={
        isZh ? '添加到看板并指派给团队 Agent' : 'Add a task to the board and assign an agent'
      }
      closeLabel={isZh ? '关闭' : 'Close'}
      onClose={onClose}
      maxWidth="max-w-md"
      footer={
        <div className="flex items-center justify-end gap-2">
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
      }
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
            placeholder={isZh ? '输入清晰可验收的任务标题…' : 'Enter a clear task title…'}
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
                ? '目标背景、交付标准或关联文档…'
                : 'Context, expected output, or acceptance criteria…'
            }
            className={`w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-2 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '状态' : 'Status'}
            </span>
            <OsSelect
              value={status}
              options={statusOptions}
              onChange={(v) => {
                if (isTaskStatus(v)) setStatus(v)
              }}
              ariaLabel={isZh ? '初始状态' : 'Status'}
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
      </div>
    </OsModal>
  )
}

interface CreateDocumentModalProps {
  readonly open: boolean
  readonly language: WorkspaceLanguage
  readonly projects: readonly Project[]
  readonly defaultProjectId: string | null
  readonly defaultTopicId: string | null
  readonly onClose: () => void
  readonly onCreated: (file: DriveFile) => void
}

function CreateDocumentModal(props: CreateDocumentModalProps): ReactNode {
  const { open, language, projects, defaultProjectId, defaultTopicId, onClose, onCreated } = props
  const isZh = language === 'zh-CN'

  const [name, setName] = useState('')
  const [folderPath, setFolderPath] = useState(isZh ? '/调研报告' : '/Research')
  const [projectId, setProjectId] = useState<string>(defaultProjectId ?? FILTER_UNASSIGNED)
  const [content, setContent] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setName('')
    setFolderPath(isZh ? '/调研报告' : '/Research')
    setProjectId(defaultProjectId ?? FILTER_UNASSIGNED)
    setContent('')
    setError(null)
  }, [open, defaultProjectId, isZh])

  const projectOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: FILTER_UNASSIGNED, label: isZh ? '未关联项目' : 'No project' },
      ...projects.map((p) => ({ value: p.id, label: p.name }))
    ],
    [projects, isZh]
  )

  const presets = isZh ? FOLDER_PRESETS_ZH : FOLDER_PRESETS_EN

  const handleSubmit = async () => {
    const rawName = name.trim()
    if (!rawName) {
      setError(isZh ? '请输入文档名称' : 'Please enter a file name')
      return
    }
    const finalName = rawName.includes('.') ? rawName : `${rawName}.md`
    const ext = (finalName.split('.').pop() ?? 'md').toLowerCase()
    const initialBody =
      content.trim() ||
      (ext === 'md'
        ? `# ${finalName.replace(/\.md$/i, '')}\n\n`
        : ext === 'json'
          ? '{\n  \n}\n'
          : '')

    setSubmitting(true)
    setError(null)
    try {
      const created = await createDriveFile({
        name: finalName,
        folderPath: normalizeDriveFolderPath(folderPath, isZh ? '/调研报告' : '/Research'),
        mimeType: inferMimeType(ext),
        extension: ext,
        content: initialBody,
        projectId: projectId === FILTER_UNASSIGNED ? null : projectId,
        sourceTopicId: defaultTopicId
      })
      onCreated(created)
    } catch (err) {
      // Why: keep document creation modal open so the user can fix validation or retry.
      setError(
        err instanceof Error ? err.message : isZh ? '创建文档失败' : 'Failed to create document'
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <OsModal
      open={open}
      title={isZh ? '新建云盘文档' : 'New Cloud Drive Document'}
      subtitle={
        isZh
          ? '自动分配全局 #文档编号，可在话题中直接引用'
          : 'Automatically receives a global #doc number for inline topic citations'
      }
      closeLabel={isZh ? '关闭' : 'Close'}
      onClose={onClose}
      maxWidth="max-w-md"
      footer={
        <div className="flex items-center justify-end gap-2">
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
              <FilePlus2 size={13} aria-hidden="true" />
            )}
            <span>{isZh ? '创建文档' : 'Create Document'}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-kumi-fg">
            {isZh ? '文档名称' : 'File Name'}
          </span>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (error) setError(null)
            }}
            placeholder={isZh ? '例如：记忆分层治理方案.md' : 'e.g. Memory Architecture Spec.md'}
            className={`w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-2 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
        </label>

        <div className="space-y-1.5">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-kumi-fg">{isZh ? '目录分类' : 'Folder'}</span>
            <input
              type="text"
              value={folderPath}
              onChange={(e) => setFolderPath(e.target.value)}
              className={`w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-1.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </label>
          <div className="flex flex-wrap gap-1">
            {presets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setFolderPath(preset)}
                className={`rounded-full border px-2 py-0.5 text-[10.5px] transition-colors ${KUMI_FOCUS_RING} ${
                  folderPath === preset
                    ? 'border-kumi-ring/50 bg-kumi-ring/12 font-medium text-kumi-ring'
                    : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-kumi-fg">{isZh ? '关联项目' : 'Project'}</span>
          <OsSelect
            value={projectId}
            options={projectOptions}
            onChange={setProjectId}
            ariaLabel={isZh ? '关联项目' : 'Project'}
            className="w-full"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-kumi-fg">
            {isZh ? '初始内容（可选）' : 'Initial Content (optional)'}
          </span>
          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={
              isZh
                ? '留空将自动生成 Markdown 标题模板…'
                : 'Leave blank to initialize with a Markdown heading…'
            }
            className={`w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-2 font-mono text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
        </label>

        {error ? <p className="text-xs font-medium text-kumi-danger">{error}</p> : null}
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

function normalizeExt(file: Pick<DriveFileSummary, 'extension' | 'name'>): string {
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

function inferMimeType(ext: string): string {
  switch (ext) {
    case 'md':
    case 'markdown':
      return 'text/markdown'
    case 'json':
      return 'application/json'
    case 'csv':
      return 'text/csv'
    case 'html':
    case 'htm':
      return 'text/html'
    case 'xml':
      return 'application/xml'
    default:
      return 'text/plain'
  }
}

function fileKindIcon(file: Pick<DriveFileSummary, 'extension' | 'name' | 'mimeType'>): ReactNode {
  const ext = normalizeExt(file)
  if (ext === 'json' || ext === 'jsonl') {
    return <FileJson size={13} className="text-kumi-warning" aria-hidden="true" />
  }
  if (IMAGE_EXTENSIONS.has(ext) || file.mimeType.startsWith('image/')) {
    return <FileImage size={13} className="text-kumi-info" aria-hidden="true" />
  }
  if (CODE_EXTENSIONS.has(ext)) {
    return <FileCode2 size={13} className="text-kumi-ring" aria-hidden="true" />
  }
  if (MARKDOWN_EXTENSIONS.has(ext) || ext === 'txt' || ext === 'pdf') {
    return <FileText size={13} className="text-kumi-fg-muted" aria-hidden="true" />
  }
  return <File size={13} className="text-kumi-fg-muted" aria-hidden="true" />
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
    // Why: invalid base64 content falls back to an empty byte array instead of crashing the viewer.
    return new Uint8Array(0)
  }
}

async function readFileAsBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length))
    binary += String.fromCharCode(...slice)
  }
  return window.btoa(binary)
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

function buildKanbanLabels(lang: WorkspaceLanguage): Partial<KanbanLabels> | undefined {
  if (lang !== 'zh-CN') return undefined
  return {
    boardLabel: '任务看板总览',
    searchPlaceholder: '搜索任务标题、编号或标签…',
    clearSearch: '清除搜索',
    addCard: '新建任务',
    addCardToColumn: (columnTitle) => `在「${columnTitle}」新建任务`,
    addCardPlaceholder: '输入任务标题，回车添加…',
    confirmAdd: '添加',
    cancelAdd: '取消',
    collapseColumn: (columnTitle) => `折叠 ${columnTitle}`,
    expandColumn: (columnTitle) => `展开 ${columnTitle}`,
    columnCardCount: (count, wipLimit) =>
      wipLimit && wipLimit > 0 ? `${count} / ${wipLimit} 项任务` : `${count} 项任务`,
    emptyColumn: '暂无任务',
    emptySearchColumn: '无匹配任务',
    cardActions: (cardTitle) => `「${cardTitle}」的操作`,
    draggableCardRoleDescription: '可拖拽任务卡片',
    cardKeyboardHint: '使用方向键切换任务，Alt + 方向键移动任务。',
    moveToColumn: '移动到列',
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
      collapsed ? `已折叠「${columnTitle}」列。` : `已展开「${columnTitle}」列。`
  }
}

function buildTreeViewLabels(lang: WorkspaceLanguage): Partial<TreeViewLabels> | undefined {
  if (lang !== 'zh-CN') return undefined
  return {
    treeLabel: '云盘文件夹与文档',
    emptyTitle: '暂无文档',
    noMatchesTitle: '没有匹配的文档'
  }
}

function buildFileViewerLabels(lang: WorkspaceLanguage): Partial<FileViewerLabels> | undefined {
  if (lang !== 'zh-CN') return undefined
  return {
    toolbar: '文件预览工具栏',
    loading: '正在加载预览…',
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
    findPlaceholder: '在文档内查找…',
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
    unsupportedDescription: '该文件格式未注册预览器，可点击右上角下载到本地查看。',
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
    outlineTitle: '大纲',
    outlineEmpty: '暂无标题',
    placeholder: '使用 Markdown 编写内容，输入 / 插入块…',
    emptyPreview: '暂无预览内容'
  }
}
