// Flagship Kumi OS 3-pane multi-agent team operating system shell powered by @jeryfan/kumi and official pi-agent-core backend.
import type { AgentInlineEntity } from '@jeryfan/kumi/ai'
import { SidebarWorkbench, WorkbenchCanvas, WorkbenchSidebar } from '@jeryfan/kumi/workbench'
import { AlertCircle, CheckCircle2, Info, Loader2, PanelLeftOpen, RefreshCw, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useWorkspaceAuth } from '../AuthProvider.js'
import { useStudioSettings } from '../studioSettings.js'
import {
  abortAgentRun,
  ApiError,
  approveTask,
  clearTopicMessages,
  consolidateMemories,
  createDriveFile,
  createProject,
  createTask,
  createTopic,
  createTopicFolder,
  deleteProject,
  deleteTask,
  deleteTopic,
  deleteTopicFolder,
  dispatchTask,
  fetchBootstrap,
  fetchTopicMessages,
  forwardTopicMessage,
  markTopicRead,
  rejectTask,
  streamTopicMessage,
  subscribeWorkspaceEvents,
  updateProject,
  updateTask,
  updateTopic,
  updateTopicFolder
} from './api.js'
import { CloudDriveView, FullKanbanView } from './FullBoardAndDrive.js'
import { GlobalSearchModal } from './GlobalSearchModal.js'
import { LeftNavSidebar } from './LeftNavSidebar.js'
import { RightContextDrawer } from './RightContextDrawer.js'
import { TopicChatPane } from './TopicChatPane.js'
import type {
  AgentProfile,
  AgentRunRecord,
  BootstrapPayload,
  DriveFile,
  DriveFileSummary,
  MainViewKind,
  MemoryCapacityReport,
  MessageAttachment,
  MessageEntityMention,
  OsMessage,
  OsTask,
  Project,
  PublicProviderConfig,
  RightDrawerView,
  ScheduleJob,
  SkillDefinition,
  StreamingTurnState,
  TaskPriority,
  Topic,
  TopicFolder,
  WorkspaceSettings
} from './types.js'
import { KUMI_FOCUS_RING, OsModal, OsSelect, type OsSelectOption } from './uiPrimitives.js'
import { AgentRosterView, SkillsToolsView } from './views/AgentsAndSkillsView.js'
import { MemoryCenterView } from './views/MemoryCenterView.js'
import {
  ActivityTracesView,
  ProvidersKeysView,
  SchedulesView,
  SettingsView
} from './views/ProvidersAndOpsView.js'

interface ToastItem {
  readonly id: number
  readonly message: string
  readonly tone: 'info' | 'success' | 'warning' | 'error'
}

function upsertById<T extends { readonly id: string }>(
  list: readonly T[],
  item: T,
  prepend = false
): readonly T[] {
  const idx = list.findIndex((entry) => entry.id === item.id)
  if (idx === -1) {
    return prepend ? [item, ...list] : [...list, item]
  }
  const next = list.slice()
  next[idx] = item
  return next
}

function removeById<T extends { readonly id: string }>(
  list: readonly T[],
  id: string
): readonly T[] {
  return list.filter((entry) => entry.id !== id)
}

function toDriveSummary(file: DriveFile): DriveFileSummary {
  const rawPreview = (file.content ?? '').replace(/\s+/g, ' ').trim()
  return {
    id: file.id,
    docNumber: file.docNumber,
    name: file.name,
    folderPath: file.folderPath,
    mimeType: file.mimeType,
    extension: file.extension,
    sizeBytes: file.sizeBytes,
    projectId: file.projectId,
    createdBy: file.createdBy,
    sourceTopicId: file.sourceTopicId,
    versionCount: file.versions.length,
    preview: rawPreview.slice(0, 140),
    createdAt: file.createdAt,
    updatedAt: file.updatedAt
  }
}

export function KumiOSApp({
  initialMainView = 'topic'
}: {
  readonly initialMainView?: MainViewKind
}): ReactNode {
  const { settings, resolvedTheme, updateSettings } = useStudioSettings()
  const { user, authReady } = useWorkspaceAuth()
  const language = settings.language
  const isZh = language === 'zh-CN'

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [workspace, setWorkspace] = useState<WorkspaceSettings | null>(null)
  const [projects, setProjects] = useState<readonly Project[]>([])
  const [folders, setFolders] = useState<readonly TopicFolder[]>([])
  const [topics, setTopics] = useState<readonly Topic[]>([])
  const [agents, setAgents] = useState<readonly AgentProfile[]>([])
  const [tasks, setTasks] = useState<readonly OsTask[]>([])
  const [driveFiles, setDriveFiles] = useState<readonly DriveFileSummary[]>([])
  const [memoryReport, setMemoryReport] = useState<MemoryCapacityReport | null>(null)
  const [providers, setProviders] = useState<readonly PublicProviderConfig[]>([])
  const [schedules, setSchedules] = useState<readonly ScheduleJob[]>([])
  const [skills, setSkills] = useState<readonly SkillDefinition[]>([])
  const [recentRuns, setRecentRuns] = useState<readonly AgentRunRecord[]>([])
  const [envProvidersAvailable, setEnvProvidersAvailable] = useState<readonly string[]>([])

  const [mainView, setMainView] = useState<MainViewKind>(initialMainView)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  const [activeTopicId, setActiveTopicId] = useState<string | null>(null)
  const [messagesByTopic, setMessagesByTopic] = useState<Record<string, readonly OsMessage[]>>({})
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [streamingTurn, setStreamingTurn] = useState<StreamingTurnState | null>(null)
  const [chatInlineError, setChatInlineError] = useState<{
    readonly code?: string
    readonly message: string
  } | null>(null)

  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [rightDrawerOpen, setRightDrawerOpen] = useState(true)
  const [drawerView, setDrawerView] = useState<RightDrawerView>({ kind: 'board' })
  const [searchOpen, setSearchOpen] = useState(false)
  const [externalDraftInsert, setExternalDraftInsert] = useState<{
    readonly seq: number
    readonly text: string
    readonly mention?: MessageEntityMention
  } | null>(null)
  const [driveInitialFileId, setDriveInitialFileId] = useState<string | null>(null)

  const [quickTaskOpen, setQuickTaskOpen] = useState(false)
  const [quickTaskTitle, setQuickTaskTitle] = useState('')
  const [quickTaskDesc, setQuickTaskDesc] = useState('')
  const [quickTaskPriority, setQuickTaskPriority] = useState<TaskPriority>('medium')
  const [quickTaskAssignee, setQuickTaskAssignee] = useState<string>('')
  const [quickTaskBusy, setQuickTaskBusy] = useState(false)

  const [quickDocOpen, setQuickDocOpen] = useState(false)
  const [quickDocName, setQuickDocName] = useState('')
  const [quickDocContent, setQuickDocContent] = useState('')
  const [quickDocBusy, setQuickDocBusy] = useState(false)

  const [toasts, setToasts] = useState<readonly ToastItem[]>([])
  const toastSeqRef = useRef(0)
  const draftSeqRef = useRef(0)
  const abortControllerRef = useRef<AbortController | null>(null)
  const activeTopicIdRef = useRef<string | null>(null)
  activeTopicIdRef.current = activeTopicId

  const notify = useCallback(
    (message: string, tone: 'info' | 'success' | 'warning' | 'error' = 'info') => {
      const id = ++toastSeqRef.current
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }])
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id))
      }, 3600)
    },
    []
  )

  const applyBootstrap = useCallback((data: BootstrapPayload) => {
    setWorkspace(data.workspace)
    setProjects(data.projects)
    setFolders(data.folders)
    setTopics(data.topics)
    setAgents(data.agents)
    setTasks(data.tasks)
    setDriveFiles(data.driveFiles)
    setMemoryReport(data.memoryReport)
    setProviders(data.providers)
    setSchedules(data.schedules)
    setSkills(data.skills)
    setRecentRuns(data.recentRuns)
    setEnvProvidersAvailable(data.envProvidersAvailable)
    setActiveTopicId((prev) => {
      if (prev && data.topics.some((t) => t.id === prev)) return prev
      return data.activeTopicId ?? data.topics[0]?.id ?? null
    })
  }, [])

  const loadWorkspace = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const data = await fetchBootstrap()
      applyBootstrap(data)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load Kumi OS workspace.')
    } finally {
      setLoading(false)
    }
  }, [applyBootstrap])

  useEffect(() => {
    if (!authReady) return
    setMessagesByTopic({})
    void loadWorkspace()
  }, [authReady, loadWorkspace, user?.uid])

  // Load topic messages when active topic changes
  useEffect(() => {
    if (!activeTopicId) return
    let cancelled = false
    setMessagesLoading(true)
    void fetchTopicMessages(activeTopicId)
      .then((res) => {
        if (cancelled) return
        setMessagesByTopic((prev) => ({ ...prev, [activeTopicId]: res.items }))
      })
      .catch((err: unknown) => {
        if (cancelled) return
        notify(err instanceof Error ? err.message : 'Failed to load messages', 'error')
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeTopicId, notify])

  // Real-time workspace SSE event subscription
  useEffect(() => {
    if (!authReady) return
    const unsub = subscribeWorkspaceEvents((eventType, payload) => {
      switch (eventType) {
        case 'workspace:updated': {
          const next = payload.workspace as WorkspaceSettings | undefined // Why: backend SSE payload shape for workspace:updated.
          if (next) setWorkspace(next)
          break
        }
        case 'project:created':
        case 'project:updated': {
          const project = payload.project as Project | undefined // Why: backend SSE payload shape for project events.
          if (project) setProjects((prev) => upsertById(prev, project))
          break
        }
        case 'project:deleted': {
          const id = typeof payload.id === 'string' ? payload.id : null
          if (id) setProjects((prev) => removeById(prev, id))
          break
        }
        case 'folder:created':
        case 'folder:updated': {
          const folder = payload.folder as TopicFolder | undefined // Why: backend SSE payload shape for folder events.
          if (folder) setFolders((prev) => upsertById(prev, folder))
          break
        }
        case 'folder:deleted': {
          const id = typeof payload.id === 'string' ? payload.id : null
          if (id) setFolders((prev) => removeById(prev, id))
          break
        }
        case 'topic:created':
        case 'topic:updated': {
          const topic = payload.topic as Topic | undefined // Why: backend SSE payload shape for topic events.
          if (topic) setTopics((prev) => upsertById(prev, topic))
          break
        }
        case 'topic:deleted': {
          const id = typeof payload.id === 'string' ? payload.id : null
          if (id) setTopics((prev) => removeById(prev, id))
          break
        }
        case 'message:created': {
          const topicId = typeof payload.topicId === 'string' ? payload.topicId : null
          const message = payload.message as OsMessage | undefined // Why: backend SSE payload shape for message:created.
          if (topicId && message) {
            setMessagesByTopic((prev) => {
              const existing = prev[topicId]
              if (!existing) return prev
              return { ...prev, [topicId]: upsertById(existing, message) }
            })
          }
          break
        }
        case 'task:created':
        case 'task:updated': {
          const task = payload.task as OsTask | undefined // Why: backend SSE payload shape for task events.
          if (task) setTasks((prev) => upsertById(prev, task, eventType === 'task:created'))
          break
        }
        case 'task:deleted': {
          const id = typeof payload.id === 'string' ? payload.id : null
          if (id) setTasks((prev) => removeById(prev, id))
          break
        }
        case 'drive:created':
        case 'drive:updated': {
          const file = payload.file as DriveFileSummary | undefined // Why: backend SSE payload shape for drive events.
          if (file) setDriveFiles((prev) => upsertById(prev, file, eventType === 'drive:created'))
          break
        }
        case 'drive:deleted': {
          const id = typeof payload.id === 'string' ? payload.id : null
          if (id) setDriveFiles((prev) => removeById(prev, id))
          break
        }
        case 'memory:created':
        case 'memory:updated':
        case 'memory:deleted': {
          const report = payload.report as MemoryCapacityReport | undefined // Why: backend memory SSE events include recomputed report.
          if (report) setMemoryReport(report)
          break
        }
        case 'agent:created':
        case 'agent:updated': {
          const agent = payload.agent as AgentProfile | undefined // Why: backend SSE payload shape for agent events.
          if (agent) setAgents((prev) => upsertById(prev, agent))
          break
        }
        case 'agent:deleted': {
          const id = typeof payload.id === 'string' ? payload.id : null
          if (id) setAgents((prev) => removeById(prev, id))
          break
        }
        case 'agent:status': {
          const agentId = typeof payload.agentId === 'string' ? payload.agentId : null
          const status = payload.status as AgentProfile['status'] | undefined // Why: backend SSE agent:status emits valid AgentStatus.
          if (agentId && status) {
            setAgents((prev) =>
              prev.map((a) =>
                a.id === agentId
                  ? {
                      ...a,
                      status,
                      activeTaskId:
                        typeof payload.activeTaskId === 'string' || payload.activeTaskId === null
                          ? payload.activeTaskId
                          : a.activeTaskId
                    }
                  : a
              )
            )
          }
          break
        }
        case 'provider:created':
        case 'provider:updated': {
          const provider = payload.provider as PublicProviderConfig | undefined // Why: backend SSE payload shape for provider events.
          if (provider) setProviders((prev) => upsertById(prev, provider))
          break
        }
        case 'provider:deleted': {
          const id = typeof payload.id === 'string' ? payload.id : null
          if (id) setProviders((prev) => removeById(prev, id))
          break
        }
        case 'schedule:created':
        case 'schedule:updated': {
          const schedule = payload.schedule as ScheduleJob | undefined // Why: backend SSE payload shape for schedule events.
          if (schedule) setSchedules((prev) => upsertById(prev, schedule))
          break
        }
        case 'schedule:deleted': {
          const id = typeof payload.id === 'string' ? payload.id : null
          if (id) setSchedules((prev) => removeById(prev, id))
          break
        }
        case 'skill:created':
        case 'skill:updated': {
          const skill = payload.skill as SkillDefinition | undefined // Why: backend SSE payload shape for skill events.
          if (skill) setSkills((prev) => upsertById(prev, skill))
          break
        }
        case 'skill:deleted': {
          const id = typeof payload.id === 'string' ? payload.id : null
          if (id) setSkills((prev) => removeById(prev, id))
          break
        }
        case 'run:started':
        case 'run:finished': {
          const run = payload.run as AgentRunRecord | undefined // Why: backend SSE payload shape for run events.
          if (run) setRecentRuns((prev) => upsertById(prev, run, true).slice(0, 60))
          break
        }
        default:
          break
      }
    })
    return unsub
  }, [authReady, user?.uid])

  // Global Cmd/Ctrl+K shortcut for search
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault()
        setSearchOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const hasAnyApiKey = useMemo(
    () => envProvidersAvailable.length > 0 || providers.some((p) => p.enabled && p.hasApiKey),
    [envProvidersAvailable.length, providers]
  )

  const activeTopic = useMemo(
    () => topics.find((t) => t.id === activeTopicId) ?? null,
    [activeTopicId, topics]
  )

  const activeMessages = useMemo(
    () => (activeTopicId ? (messagesByTopic[activeTopicId] ?? []) : []),
    [activeTopicId, messagesByTopic]
  )

  const handleSelectTopic = useCallback(
    (topicId: string) => {
      setActiveTopicId(topicId)
      setMainView('topic')
      setChatInlineError(null)
      const target = topics.find((t) => t.id === topicId)
      if (target && target.unreadCount > 0) {
        setTopics((prev) => prev.map((t) => (t.id === topicId ? { ...t, unreadCount: 0 } : t)))
        void markTopicRead(topicId).catch(() => {
          // Why: unread read-receipt failure is non-fatal and will resync on next bootstrap.
        })
      }
    },
    [topics]
  )

  const handleOpenDocInDrawer = useCallback(
    (ref: { readonly fileId?: string; readonly docNumber?: number }) => {
      setDrawerView({ kind: 'doc', fileId: ref.fileId, docNumber: ref.docNumber })
      setRightDrawerOpen(true)
    },
    []
  )

  const handleOpenTaskInDrawer = useCallback((taskId: string) => {
    setDrawerView({ kind: 'task', taskId })
    setRightDrawerOpen(true)
  }, [])

  const handleOpenAgentInDrawer = useCallback((agentId: string) => {
    setDrawerView({ kind: 'agent', agentId })
    setRightDrawerOpen(true)
  }, [])

  const handleOpenRunInDrawer = useCallback((runId: string) => {
    setDrawerView({ kind: 'run', runId })
    setRightDrawerOpen(true)
  }, [])

  const handleEntityClick = useCallback(
    (entity: AgentInlineEntity) => {
      switch (entity.kind) {
        case 'topic': {
          const found = topics.find(
            (t) => t.id === entity.id || t.title.toLowerCase() === entity.label.toLowerCase()
          )
          if (found) {
            handleSelectTopic(found.id)
          } else {
            notify(
              isZh ? `未找到话题：${entity.label}` : `Topic not found: ${entity.label}`,
              'warning'
            )
          }
          break
        }
        case 'doc': {
          const numericMatch = entity.id.replace(/^doc-/, '')
          const parsedNum = Number.parseInt(numericMatch, 10)
          const byId = driveFiles.find((f) => f.id === entity.id)
          if (byId) {
            handleOpenDocInDrawer({ fileId: byId.id, docNumber: byId.docNumber })
          } else if (!Number.isNaN(parsedNum)) {
            handleOpenDocInDrawer({ docNumber: parsedNum })
          } else {
            const labelNum = Number.parseInt(entity.label.replace(/^#/, ''), 10)
            if (!Number.isNaN(labelNum)) {
              handleOpenDocInDrawer({ docNumber: labelNum })
            }
          }
          break
        }
        case 'agent': {
          const found = agents.find(
            (a) =>
              a.id === entity.id ||
              a.name.toLowerCase() === entity.label.toLowerCase() ||
              a.displayName.toLowerCase() === entity.label.toLowerCase()
          )
          if (found) {
            handleOpenAgentInDrawer(found.id)
          }
          break
        }
        case 'task': {
          const found = tasks.find(
            (t) =>
              t.id === entity.id ||
              t.code.toLowerCase() === entity.label.replace(/^#/, '').toLowerCase()
          )
          if (found) {
            handleOpenTaskInDrawer(found.id)
          }
          break
        }
        case 'project': {
          const found = projects.find((p) => p.id === entity.id || p.name === entity.label)
          if (found) {
            setSelectedProjectId(found.id)
          }
          break
        }
      }
    },
    [
      agents,
      driveFiles,
      handleOpenAgentInDrawer,
      handleOpenDocInDrawer,
      handleOpenTaskInDrawer,
      handleSelectTopic,
      isZh,
      notify,
      projects,
      tasks,
      topics
    ]
  )

  const handleInsertDocMention = useCallback(
    (file: Pick<DriveFile, 'id' | 'docNumber' | 'name'>) => {
      const token = `[[doc:${file.id}|${file.docNumber}]] `
      setExternalDraftInsert({
        seq: ++draftSeqRef.current,
        text: token,
        mention: { kind: 'doc', id: file.id, label: String(file.docNumber) }
      })
      setMainView('topic')
      notify(
        isZh ? `已插入文档 #${file.docNumber} 引用` : `Inserted #${file.docNumber} citation`,
        'info'
      )
    },
    [isZh, notify]
  )

  const handleSendMessage = useCallback(
    async (input: {
      readonly content: string
      readonly mentions: readonly MessageEntityMention[]
      readonly attachments: readonly MessageAttachment[]
      readonly modelId: string | null
    }) => {
      const topicId = activeTopicIdRef.current
      if (!topicId) return
      setChatInlineError(null)
      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      try {
        await streamTopicMessage(
          topicId,
          {
            content: input.content,
            mentions: input.mentions,
            attachments: input.attachments,
            modelId: input.modelId
          },
          (ev) => {
            if (ev.type === 'run_start') {
              if (ev.userMessage) {
                const userMsg = ev.userMessage
                setMessagesByTopic((prev) => ({
                  ...prev,
                  [topicId]: upsertById(prev[topicId] ?? [], userMsg)
                }))
              }
              setStreamingTurn({
                runId: ev.runId,
                topicId,
                agentId: ev.agentId,
                agentName: ev.agentName,
                modelId: ev.modelId,
                thinkingText: '',
                contentText: '',
                toolCalls: [],
                startedAtMs: Date.now()
              })
            } else if (ev.type === 'thinking_delta') {
              setStreamingTurn((prev) =>
                prev && prev.runId === ev.runId
                  ? { ...prev, thinkingText: prev.thinkingText + ev.delta }
                  : prev
              )
            } else if (ev.type === 'text_delta') {
              setStreamingTurn((prev) =>
                prev && prev.runId === ev.runId
                  ? { ...prev, contentText: prev.contentText + ev.delta }
                  : prev
              )
            } else if (ev.type === 'tool_start') {
              setStreamingTurn((prev) =>
                prev && prev.runId === ev.runId
                  ? { ...prev, toolCalls: [...prev.toolCalls, ev.toolCall] }
                  : prev
              )
            } else if (ev.type === 'tool_end') {
              setStreamingTurn((prev) =>
                prev && prev.runId === ev.runId
                  ? {
                      ...prev,
                      toolCalls: prev.toolCalls.map((tc) =>
                        tc.id === ev.toolCall.id ? ev.toolCall : tc
                      )
                    }
                  : prev
              )
            } else if (ev.type === 'message_done') {
              setMessagesByTopic((prev) => ({
                ...prev,
                [topicId]: upsertById(prev[topicId] ?? [], ev.message)
              }))
              setRecentRuns((prev) => upsertById(prev, ev.run, true).slice(0, 60))
              setStreamingTurn(null)
            } else if (ev.type === 'error') {
              setStreamingTurn(null)
              setChatInlineError({ code: ev.code, message: ev.message })
            }
          },
          controller.signal
        )
      } catch (err) {
        setStreamingTurn(null)
        if (err instanceof DOMException && err.name === 'AbortError') {
          notify(isZh ? '已停止生成' : 'Generation stopped', 'info')
          return
        }
        if (err instanceof ApiError) {
          setChatInlineError({ code: err.code, message: err.message })
        } else {
          setChatInlineError({
            message: err instanceof Error ? err.message : 'Failed to send message.'
          })
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }
      }
    },
    [isZh, notify]
  )

  const handleAbortRun = useCallback(async (runId: string) => {
    abortControllerRef.current?.abort()
    setStreamingTurn(null)
    try {
      await abortAgentRun(runId)
    } catch {
      // Why: run may have already terminated server-side before abort arrived.
    }
  }, [])

  const handleQuickCreateTaskSubmit = async () => {
    const title = quickTaskTitle.trim()
    if (!title) return
    setQuickTaskBusy(true)
    try {
      const created = await createTask({
        title,
        description: quickTaskDesc.trim() || undefined,
        status: 'todo',
        priority: quickTaskPriority,
        projectId: selectedProjectId ?? activeTopic?.projectId ?? null,
        topicId: activeTopicId,
        assigneeAgentId: quickTaskAssignee || null
      })
      setTasks((prev) => upsertById(prev, created, true))
      setQuickTaskTitle('')
      setQuickTaskDesc('')
      setQuickTaskOpen(false)
      setRightDrawerOpen(true)
      setDrawerView({ kind: 'task', taskId: created.id })
      notify(isZh ? `已创建任务 ${created.code}` : `Created task ${created.code}`, 'success')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Create task failed', 'error')
    } finally {
      setQuickTaskBusy(false)
    }
  }

  const handleQuickCreateDocSubmit = async () => {
    const rawName = quickDocName.trim()
    if (!rawName) return
    const name = rawName.includes('.') ? rawName : `${rawName}.md`
    setQuickDocBusy(true)
    try {
      const created = await createDriveFile({
        name,
        folderPath: isZh ? '/调研报告' : '/Reports',
        content: quickDocContent || `# ${rawName}\n\n`,
        projectId: selectedProjectId ?? activeTopic?.projectId ?? null,
        sourceTopicId: activeTopicId
      })
      setDriveFiles((prev) => upsertById(prev, toDriveSummary(created), true))
      setQuickDocName('')
      setQuickDocContent('')
      setQuickDocOpen(false)
      handleOpenDocInDrawer({ fileId: created.id, docNumber: created.docNumber })
      notify(
        isZh ? `已新建云盘文档 #${created.docNumber}` : `Created doc #${created.docNumber}`,
        'success'
      )
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Create doc failed', 'error')
    } finally {
      setQuickDocBusy(false)
    }
  }

  const agentSelectOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: '', label: isZh ? '未指派' : 'Unassigned' },
      ...agents.map((a) => ({ value: a.id, label: `${a.displayName} (${a.name})` }))
    ],
    [agents, isZh]
  )

  const priorityOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: 'urgent', label: isZh ? '紧急' : 'Urgent' },
      { value: 'high', label: isZh ? '高' : 'High' },
      { value: 'medium', label: isZh ? '中' : 'Medium' },
      { value: 'low', label: isZh ? '低' : 'Low' }
    ],
    [isZh]
  )

  if (loading && !workspace) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-kumi-bg text-kumi-fg-muted">
        <div className="flex items-center gap-2.5 text-xs font-medium">
          <Loader2 size={16} className="animate-spin text-kumi-ring" />
          <span>{isZh ? '正在启动 Kumi OS 多 Agent 工作台…' : 'Loading Kumi OS Workspace…'}</span>
        </div>
      </div>
    )
  }

  if (loadError || !workspace || !memoryReport) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-kumi-bg p-6">
        <div className="max-w-md rounded-kumi-lg border border-kumi-border bg-kumi-surface p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-kumi-danger">
            <AlertCircle size={16} />
            <span>{isZh ? '工作台初始化失败' : 'Failed to initialize workspace'}</span>
          </div>
          <p className="mt-2 text-xs text-kumi-fg-muted">
            {loadError ?? 'Unknown workspace error.'}
          </p>
          <button
            type="button"
            onClick={() => {
              void loadWorkspace()
            }}
            className={`mt-4 inline-flex h-8 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 text-xs font-medium text-kumi-accent-fg ${KUMI_FOCUS_RING}`}
          >
            <RefreshCw size={13} />
            <span>{isZh ? '重试连接' : 'Retry'}</span>
          </button>
        </div>
      </div>
    )
  }

  const showRightPanel =
    mainView === 'topic' || (mainView === 'board-full' && drawerView.kind !== 'board')

  const renderCenterView = (): ReactNode => {
    switch (mainView) {
      case 'drive':
        return (
          <CloudDriveView
            language={language}
            driveFiles={driveFiles}
            projects={projects}
            selectedProjectId={selectedProjectId}
            activeTopicId={activeTopicId}
            initialFileId={driveInitialFileId}
            onBack={() => setMainView('topic')}
            onInsertDocMention={handleInsertDocMention}
            onDriveFileCreated={(file) =>
              setDriveFiles((prev) => upsertById(prev, toDriveSummary(file), true))
            }
            onDriveFileUpdated={(file) =>
              setDriveFiles((prev) => upsertById(prev, toDriveSummary(file)))
            }
            onDriveFileDeleted={(fileId) => setDriveFiles((prev) => removeById(prev, fileId))}
          />
        )
      case 'board-full':
        return (
          <FullKanbanView
            language={language}
            tasks={tasks}
            projects={projects}
            agents={agents}
            selectedProjectId={selectedProjectId}
            activeTopicId={activeTopicId}
            selectedTaskId={drawerView.kind === 'task' ? drawerView.taskId : null}
            onBack={() => setMainView('topic')}
            onOpenTask={handleOpenTaskInDrawer}
            onCreateTask={async (input) => {
              const created = await createTask(input)
              setTasks((prev) => upsertById(prev, created, true))
              return created
            }}
            onUpdateTask={async (taskId, patch) => {
              const updated = await updateTask(taskId, patch)
              setTasks((prev) => upsertById(prev, updated))
              return updated
            }}
            onDeleteTask={async (taskId) => {
              await deleteTask(taskId)
              setTasks((prev) => removeById(prev, taskId))
            }}
          />
        )
      case 'memory':
        return (
          <MemoryCenterView
            language={language}
            memoryReport={memoryReport}
            agents={agents}
            projects={projects}
            topics={topics}
            onBack={() => setMainView('topic')}
            onMemoryReportChange={setMemoryReport}
          />
        )
      case 'agents':
        return (
          <AgentRosterView
            language={language}
            agents={agents}
            projects={projects}
            providers={providers}
            memoryReport={memoryReport}
            onBack={() => setMainView('topic')}
            onAgentsChange={setAgents}
            onOpenMemory={() => setMainView('memory')}
          />
        )
      case 'skills':
        return (
          <SkillsToolsView
            language={language}
            skills={skills}
            agents={agents}
            onBack={() => setMainView('topic')}
            onSkillsChange={setSkills}
          />
        )
      case 'providers':
        return (
          <ProvidersKeysView
            language={language}
            providers={providers}
            envProvidersAvailable={envProvidersAvailable}
            workspace={workspace}
            onBack={() => setMainView('topic')}
            onProvidersChange={setProviders}
            onWorkspaceChange={setWorkspace}
          />
        )
      case 'schedules':
        return (
          <SchedulesView
            language={language}
            schedules={schedules}
            agents={agents}
            topics={topics}
            projects={projects}
            onBack={() => setMainView('topic')}
            onSchedulesChange={setSchedules}
            onOpenTopic={handleSelectTopic}
            onOpenRun={handleOpenRunInDrawer}
            onOpenProviders={() => setMainView('providers')}
          />
        )
      case 'activity':
        return (
          <ActivityTracesView
            language={language}
            recentRuns={recentRuns}
            agents={agents}
            topics={topics}
            onBack={() => setMainView('topic')}
            onRunsChange={setRecentRuns}
            onOpenTopic={handleSelectTopic}
          />
        )
      case 'settings':
        return (
          <SettingsView
            language={language}
            workspace={workspace}
            onBack={() => setMainView('topic')}
            onWorkspaceChange={setWorkspace}
          />
        )
      case 'topic':
      default:
        return (
          <TopicChatPane
            language={language}
            topic={activeTopic}
            topics={topics}
            projects={projects}
            folders={folders}
            agents={agents}
            tasks={tasks}
            driveFiles={driveFiles}
            providers={providers}
            messages={activeMessages}
            messagesLoading={messagesLoading}
            streamingTurn={streamingTurn?.topicId === activeTopicId ? streamingTurn : null}
            hasAnyApiKey={hasAnyApiKey}
            workspaceDefaultModelId={workspace.defaultModelId}
            rightDrawerOpen={rightDrawerOpen}
            inlineError={chatInlineError}
            onDismissError={() => setChatInlineError(null)}
            externalDraftInsert={externalDraftInsert}
            onSendMessage={handleSendMessage}
            onAbortRun={handleAbortRun}
            onUpdateTopic={async (topicId, patch) => {
              const updated = await updateTopic(topicId, patch)
              setTopics((prev) => upsertById(prev, updated))
            }}
            onClearMessages={async (topicId) => {
              await clearTopicMessages(topicId)
              setMessagesByTopic((prev) => ({ ...prev, [topicId]: [] }))
              notify(isZh ? '已清空话题消息' : 'Topic messages cleared', 'info')
            }}
            onDeleteTopic={async (topicId) => {
              await deleteTopic(topicId)
              setTopics((prev) => {
                const next = removeById(prev, topicId)
                if (activeTopicId === topicId) {
                  setActiveTopicId(next[0]?.id ?? null)
                }
                return next
              })
              notify(isZh ? '已删除话题' : 'Topic deleted', 'info')
            }}
            onForwardMessage={async (input) => {
              const res = await forwardTopicMessage(input.sourceTopicId, {
                targetTopicId: input.targetTopicId,
                messageId: input.messageId,
                note: input.note
              })
              if (res.topic) {
                setTopics((prev) => upsertById(prev, res.topic))
              }
              if (res.message) {
                const targetId = res.message.topicId
                setMessagesByTopic((prev) => {
                  const existing = prev[targetId]
                  if (!existing) return prev
                  return { ...prev, [targetId]: upsertById(existing, res.message) }
                })
              }
              notify(isZh ? '已转发至目标话题' : 'Message forwarded', 'success')
            }}
            onSaveToDrive={async (input) => {
              const created = await createDriveFile({
                name: input.name,
                folderPath: isZh ? '/对话沉淀' : '/Saved Notes',
                content: input.content,
                projectId: input.projectId,
                sourceTopicId: input.sourceTopicId
              })
              setDriveFiles((prev) => upsertById(prev, toDriveSummary(created), true))
              notify(
                isZh
                  ? `已保存到云盘 #${created.docNumber}`
                  : `Saved to Drive #${created.docNumber}`,
                'success'
              )
              return created
            }}
            onUploadFileToDrive={async (input) => {
              const created = await createDriveFile(input)
              setDriveFiles((prev) => upsertById(prev, toDriveSummary(created), true))
              return created
            }}
            onEntityClick={handleEntityClick}
            onOpenAgent={handleOpenAgentInDrawer}
            onOpenRun={handleOpenRunInDrawer}
            onOpenProviders={() => setMainView('providers')}
            onOpenRightDrawer={() => setRightDrawerOpen(true)}
            onSelectTopic={handleSelectTopic}
            onSelectProject={setSelectedProjectId}
            onNotify={notify}
          />
        )
    }
  }

  return (
    <div className="kumi-os-shell relative flex h-full w-full overflow-hidden bg-kumi-bg text-kumi-fg">
      <SidebarWorkbench
        surface="flat"
        rightPanelOpen={showRightPanel && rightDrawerOpen}
        onRightPanelOpenChange={setRightDrawerOpen}
        defaultRightPanelWidth={336}
        rightPanelMinWidth={280}
        rightPanelMaxWidth={560}
        rightPanelResizable
        rightPanelResizeLabel={isZh ? '调整右侧看板宽度' : 'Resize right panel'}
        rightPanelLabel={isZh ? '右侧看板与详情抽屉' : 'Right board and inspector panel'}
        className="h-full w-full"
        sidebar={
          <WorkbenchSidebar
            open={sidebarOpen}
            defaultWidth={260}
            minWidth={224}
            maxWidth={340}
            resizable
            ariaLabel={isZh ? '工作区导航' : 'Workspace navigation'}
            resizeLabel={isZh ? '调整左侧边栏宽度' : 'Resize sidebar'}
          >
            <LeftNavSidebar
              language={language}
              workspace={workspace}
              mainView={mainView}
              onSelectMainView={(view) => {
                setMainView(view)
                if (view === 'drive') setDriveInitialFileId(null)
              }}
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={setSelectedProjectId}
              folders={folders}
              topics={topics}
              activeTopicId={activeTopicId}
              onSelectTopic={handleSelectTopic}
              agents={agents}
              driveFileCount={driveFiles.length}
              memoryReport={memoryReport}
              hasAnyApiKey={hasAnyApiKey}
              onCollapseSidebar={() => setSidebarOpen(false)}
              onOpenSearch={() => setSearchOpen(true)}
              onCreateProject={async (input) => {
                const created = await createProject(input)
                setProjects((prev) => upsertById(prev, created))
                notify(
                  isZh ? `已新建项目 ${created.name}` : `Created project ${created.name}`,
                  'success'
                )
              }}
              onUpdateProject={async (id, patch) => {
                const updated = await updateProject(id, patch)
                setProjects((prev) => upsertById(prev, updated))
              }}
              onDeleteProject={async (id) => {
                await deleteProject(id)
                setProjects((prev) => removeById(prev, id))
                if (selectedProjectId === id) setSelectedProjectId(null)
              }}
              onCreateTopic={async (input) => {
                const created = await createTopic(input)
                setTopics((prev) => upsertById(prev, created, true))
                handleSelectTopic(created.id)
                notify(
                  isZh ? `已新建话题 #${created.title}` : `Created topic #${created.title}`,
                  'success'
                )
              }}
              onCreateFolder={async (name) => {
                const created = await createTopicFolder({ name })
                setFolders((prev) => upsertById(prev, created))
              }}
              onToggleFolder={async (folder) => {
                const updated = await updateTopicFolder(folder.id, { collapsed: !folder.collapsed })
                setFolders((prev) => upsertById(prev, updated))
              }}
              onRenameFolder={async (folder, name) => {
                const updated = await updateTopicFolder(folder.id, { name })
                setFolders((prev) => upsertById(prev, updated))
              }}
              onDeleteFolder={async (folderId) => {
                await deleteTopicFolder(folderId)
                setFolders((prev) => removeById(prev, folderId))
                setTopics((prev) =>
                  prev.map((t) => (t.folderId === folderId ? { ...t, folderId: null } : t))
                )
              }}
              onQuickCreateTask={() => setQuickTaskOpen(true)}
              onQuickCreateDoc={() => setQuickDocOpen(true)}
              onToggleTopicPin={async (topic) => {
                const updated = await updateTopic(topic.id, { pinned: !topic.pinned })
                setTopics((prev) => upsertById(prev, updated))
              }}
              onDeleteTopic={async (topicId) => {
                await deleteTopic(topicId)
                setTopics((prev) => {
                  const next = removeById(prev, topicId)
                  if (activeTopicId === topicId) setActiveTopicId(next[0]?.id ?? null)
                  return next
                })
              }}
            />
          </WorkbenchSidebar>
        }
        rightPanel={
          showRightPanel ? (
            <RightContextDrawer
              language={language}
              drawerView={drawerView}
              tasks={tasks}
              projects={projects}
              topics={topics}
              agents={agents}
              driveFiles={driveFiles}
              memoryReport={memoryReport}
              selectedProjectId={selectedProjectId}
              activeTopicId={activeTopicId}
              onSwitchToBoard={() => setDrawerView({ kind: 'board' })}
              onOpenFullBoard={() => {
                setDrawerView({ kind: 'board' })
                setMainView('board-full')
              }}
              onCloseDrawer={() => {
                if (mainView === 'board-full') {
                  setDrawerView({ kind: 'board' })
                } else {
                  setRightDrawerOpen(false)
                }
              }}
              onOpenTask={handleOpenTaskInDrawer}
              onOpenDoc={handleOpenDocInDrawer}
              onOpenAgent={handleOpenAgentInDrawer}
              onOpenRun={handleOpenRunInDrawer}
              onSelectTopic={handleSelectTopic}
              onOpenAgentsManager={() => setMainView('agents')}
              onInsertDocMention={handleInsertDocMention}
              onCreateTask={async (input) => {
                const created = await createTask(input)
                setTasks((prev) => upsertById(prev, created, true))
                notify(
                  isZh ? `已创建任务 ${created.code}` : `Created task ${created.code}`,
                  'success'
                )
                return created
              }}
              onUpdateTask={async (taskId, patch) => {
                const updated = await updateTask(taskId, patch)
                setTasks((prev) => upsertById(prev, updated))
                return updated
              }}
              onDeleteTask={async (taskId) => {
                await deleteTask(taskId)
                setTasks((prev) => removeById(prev, taskId))
                setDrawerView({ kind: 'board' })
                notify(isZh ? '已删除任务' : 'Task deleted', 'info')
              }}
              onApproveTask={async (taskId, reviewerNote) => {
                const res = await approveTask(taskId, reviewerNote)
                setTasks((prev) => upsertById(prev, res.task))
                if (res.message) {
                  const topicMsg = res.message
                  setMessagesByTopic((prev) => {
                    const existing = prev[topicMsg.topicId]
                    if (!existing) return prev
                    return { ...prev, [topicMsg.topicId]: upsertById(existing, topicMsg) }
                  })
                }
                notify(
                  isZh ? `任务 ${res.task.code} 已通过并完成` : `Approved ${res.task.code}`,
                  'success'
                )
                return res.task
              }}
              onRejectTask={async (taskId, feedback, wakeAssignee) => {
                const res = await rejectTask(taskId, { feedback, wakeAssignee })
                setTasks((prev) => upsertById(prev, res.task))
                if (res.message) {
                  const topicMsg = res.message
                  setMessagesByTopic((prev) => {
                    const existing = prev[topicMsg.topicId]
                    if (!existing) return prev
                    return { ...prev, [topicMsg.topicId]: upsertById(existing, topicMsg) }
                  })
                }
                notify(
                  isZh
                    ? `已打回 ${res.task.code} 并反馈至话题`
                    : `Requested changes on ${res.task.code}`,
                  'warning'
                )
                return res.task
              }}
              onDispatchTask={async (taskId, input) => {
                const res = await dispatchTask(taskId, input)
                setTasks((prev) => upsertById(prev, res.task))
                if (res.message) {
                  const topicMsg = res.message
                  setMessagesByTopic((prev) => {
                    const existing = prev[topicMsg.topicId]
                    if (!existing) return prev
                    return { ...prev, [topicMsg.topicId]: upsertById(existing, topicMsg) }
                  })
                }
                notify(
                  isZh ? `已派发 ${res.task.code} 给负责 Agent` : `Dispatched ${res.task.code}`,
                  'success'
                )
                return res
              }}
              onConsolidateAgent={async (agentId) => {
                const res = await consolidateMemories({ agentId, mode: 'auto' })
                setMemoryReport(res.report)
                notify(
                  isZh
                    ? `记忆整理完成，释放 ${res.reclaimedTokens} tokens`
                    : `Consolidated memory, reclaimed ${res.reclaimedTokens} tokens`,
                  'success'
                )
                return {
                  mergedClusters: res.mergedClusters,
                  removedExpiredCount: res.removedExpiredCount,
                  reclaimedTokens: res.reclaimedTokens
                }
              }}
              onDriveFileUpdated={(file) =>
                setDriveFiles((prev) => upsertById(prev, toDriveSummary(file)))
              }
            />
          ) : undefined
        }
      >
        <WorkbenchCanvas className="relative flex h-full w-full flex-col overflow-hidden">
          {!sidebarOpen ? (
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label={isZh ? '展开左侧边栏' : 'Expand sidebar'}
              title={isZh ? '展开左侧边栏' : 'Expand sidebar'}
              className={`absolute start-2.5 top-2 z-20 inline-flex h-7 w-7 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted shadow-xs hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
            >
              <PanelLeftOpen size={14} />
            </button>
          ) : null}
          {renderCenterView()}
        </WorkbenchCanvas>
      </SidebarWorkbench>

      <GlobalSearchModal
        language={language}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        isDark={resolvedTheme === 'dark'}
        onCreateTopic={() => {
          setSidebarOpen(true)
          setMainView('topic')
        }}
        onCreateProject={() => setSidebarOpen(true)}
        onCreateTask={() => setQuickTaskOpen(true)}
        onOpenDrive={() => setMainView('drive')}
        onOpenMemory={() => setMainView('memory')}
        onOpenProviders={() => setMainView('providers')}
        onToggleTheme={() =>
          updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })
        }
        onSelectProject={(projectId) => {
          setSelectedProjectId(projectId)
          setMainView('topic')
        }}
        onSelectTopic={handleSelectTopic}
        onOpenDoc={handleOpenDocInDrawer}
        onOpenTask={handleOpenTaskInDrawer}
        onOpenAgent={handleOpenAgentInDrawer}
      />

      <OsModal
        open={quickTaskOpen}
        title={isZh ? '新建任务' : 'New Task'}
        subtitle={
          isZh
            ? '任务将实时同步至右栏看板并可派发给 Agent 执行'
            : 'Syncs directly to the live board'
        }
        closeLabel={isZh ? '关闭' : 'Close'}
        onClose={() => setQuickTaskOpen(false)}
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '任务标题' : 'Title'}
            </label>
            <input
              type="text"
              value={quickTaskTitle}
              onChange={(ev) => setQuickTaskTitle(ev.target.value)}
              placeholder={isZh ? '例如：修复大总管全项目记忆统计口径' : 'Task title…'}
              className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '详细说明' : 'Description'}
            </label>
            <textarea
              rows={3}
              value={quickTaskDesc}
              onChange={(ev) => setQuickTaskDesc(ev.target.value)}
              placeholder={isZh ? '补充验收标准、关联文档或上下文…' : 'Acceptance criteria…'}
              className={`w-full resize-none rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '优先级' : 'Priority'}
              </label>
              <OsSelect
                value={quickTaskPriority}
                options={priorityOptions}
                onChange={(val) => setQuickTaskPriority(val as TaskPriority)} // Why: priorityOptions values are strictly TaskPriority literals.
                ariaLabel={isZh ? '任务优先级' : 'Task priority'}
                className="w-full"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '指派 Agent' : 'Assignee'}
              </label>
              <OsSelect
                value={quickTaskAssignee}
                options={agentSelectOptions}
                onChange={setQuickTaskAssignee}
                ariaLabel={isZh ? '指派 Agent' : 'Assignee'}
                className="w-full"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQuickTaskOpen(false)}
              className={`h-8 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!quickTaskTitle.trim() || quickTaskBusy}
              onClick={() => {
                void handleQuickCreateTaskSubmit()
              }}
              className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3.5 text-xs font-semibold text-kumi-accent-fg disabled:opacity-50 ${KUMI_FOCUS_RING}`}
            >
              {quickTaskBusy ? <Loader2 size={12} className="animate-spin" /> : null}
              <span>{isZh ? '创建任务' : 'Create Task'}</span>
            </button>
          </div>
        </div>
      </OsModal>

      <OsModal
        open={quickDocOpen}
        title={isZh ? '新建云盘文档' : 'New Cloud Drive Doc'}
        subtitle={
          isZh ? '自动分配全局数字编号，可在任意话题中通过 @ 引用' : 'Auto-assigned document number'
        }
        closeLabel={isZh ? '关闭' : 'Close'}
        onClose={() => setQuickDocOpen(false)}
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '文件名' : 'File Name'}
            </label>
            <input
              type="text"
              value={quickDocName}
              onChange={(ev) => setQuickDocName(ev.target.value)}
              placeholder={isZh ? '例如：架构评审纪要.md' : 'architecture-notes.md'}
              className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '初始 Markdown 内容' : 'Initial Markdown'}
            </label>
            <textarea
              rows={5}
              value={quickDocContent}
              onChange={(ev) => setQuickDocContent(ev.target.value)}
              placeholder="# 标题..."
              className={`w-full resize-none rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 font-mono text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQuickDocOpen(false)}
              className={`h-8 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!quickDocName.trim() || quickDocBusy}
              onClick={() => {
                void handleQuickCreateDocSubmit()
              }}
              className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3.5 text-xs font-semibold text-kumi-accent-fg disabled:opacity-50 ${KUMI_FOCUS_RING}`}
            >
              {quickDocBusy ? <Loader2 size={12} className="animate-spin" /> : null}
              <span>{isZh ? '创建文档' : 'Create Doc'}</span>
            </button>
          </div>
        </div>
      </OsModal>

      {toasts.length > 0 ? (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 end-4 z-50 flex flex-col gap-1.5"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto flex items-center gap-2 rounded-kumi-lg border border-kumi-border bg-kumi-surface px-3 py-2 text-xs font-medium text-kumi-fg shadow-lg"
            >
              {toast.tone === 'success' ? (
                <CheckCircle2 size={14} className="flex-shrink-0 text-kumi-success" />
              ) : toast.tone === 'error' ? (
                <AlertCircle size={14} className="flex-shrink-0 text-kumi-danger" />
              ) : (
                <Info size={14} className="flex-shrink-0 text-kumi-ring" />
              )}
              <span>{toast.message}</span>
              <button
                type="button"
                aria-label={isZh ? '关闭通知' : 'Dismiss'}
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== toast.id))}
                className="ms-1 text-kumi-fg-muted hover:text-kumi-fg"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
