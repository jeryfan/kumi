// Agent team roster management and pi-agent-core built-in tools + custom/MCP skills hub.
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Cpu,
  Edit3,
  Globe,
  LayoutGrid,
  Loader2,
  Plus,
  Puzzle,
  Search,
  Sparkles,
  Trash2,
  Wrench,
  X
} from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { OsLanguage } from '../../studioSettings.js'
import {
  ApiError,
  createAgent,
  createSkill,
  deleteAgent,
  deleteSkill,
  updateAgent,
  updateSkill
} from '../api.js'
import type {
  AgentMemoryMetrics,
  AgentProfile,
  AgentRoleKind,
  AgentStatus,
  MemoryCapacityReport,
  Project,
  PublicProviderConfig,
  SkillCategory,
  SkillDefinition
} from '../types.js'
import {
  AgentAvatarBadge,
  KUMI_FOCUS_RING,
  OsModal,
  OsSelect,
  OsToggleSwitch,
  ProjectIconBadge,
  formatRelativeTime,
  type OsSelectOption
} from '../uiPrimitives.js'

export interface AgentRosterViewProps {
  readonly language: OsLanguage
  readonly agents: readonly AgentProfile[]
  readonly projects: readonly Project[]
  readonly providers: readonly PublicProviderConfig[]
  readonly memoryReport: MemoryCapacityReport
  readonly onBack: () => void
  readonly onAgentsChange?: (agents: readonly AgentProfile[]) => void
  readonly onOpenMemory?: () => void
}

export interface SkillsToolsViewProps {
  readonly language: OsLanguage
  readonly skills: readonly SkillDefinition[]
  readonly agents: readonly AgentProfile[]
  readonly onBack: () => void
  readonly onSkillsChange?: (skills: readonly SkillDefinition[]) => void
}

interface PiBuiltinToolInfo {
  readonly name: string
  readonly labelZh: string
  readonly labelEn: string
  readonly domainZh: string
  readonly domainEn: string
  readonly descriptionZh: string
  readonly descriptionEn: string
  readonly paramsSummary: string
}

interface NoticeState {
  readonly tone: 'success' | 'error'
  readonly text: string
}

interface AgentFormState {
  readonly name: string
  readonly displayName: string
  readonly title: string
  readonly avatar: string
  readonly color: string
  readonly roleKind: AgentRoleKind
  readonly memoryBudgetTokens: number
  readonly defaultModelId: string
  readonly projectIds: readonly string[]
  readonly enabledTools: readonly string[]
  readonly systemPrompt: string
}

interface SkillFormState {
  readonly name: string
  readonly slug: string
  readonly description: string
  readonly category: SkillCategory
  readonly enabled: boolean
  readonly agentIds: readonly string[]
  readonly mcpEndpoint: string
  readonly instructions: string
}

const PI_BUILTIN_TOOLS: readonly PiBuiltinToolInfo[] = [
  {
    name: 'create_task',
    labelZh: '创建看板任务',
    labelEn: 'Create Kanban Task',
    domainZh: '任务协同',
    domainEn: 'Kanban',
    descriptionZh: '创建带自动递增 T-xxx 编号的看板任务，并返回可点击内联实体标签。',
    descriptionEn:
      'Create a Kanban task with automatic T-xxx numbering and return its inline chip token.',
    paramsSummary: 'title, description?, priority?, status?, projectId?, assigneeAgentId?'
  },
  {
    name: 'update_task_status',
    labelZh: '更新任务状态',
    labelEn: 'Update Task Status',
    domainZh: '任务协同',
    domainEn: 'Kanban',
    descriptionZh: '流转任务状态（todo / in_progress / pending_review / done），可挂载文档与备注。',
    descriptionEn:
      'Transition task status across todo, in_progress, pending_review, and done with linked docs.',
    paramsSummary: 'taskId, status, reviewerNote?, assigneeAgentId?, linkedDocIds?'
  },
  {
    name: 'list_tasks',
    labelZh: '查询任务列表',
    labelEn: 'List Tasks',
    domainZh: '任务协同',
    domainEn: 'Kanban',
    descriptionZh: '按状态、项目、话题或责任 Agent 检索当前看板任务队列。',
    descriptionEn: 'Query Kanban tasks filtered by status, projectId, topicId, or assigneeAgentId.',
    paramsSummary: 'status?, projectId?, topicId?, assigneeAgentId?'
  },
  {
    name: 'dispatch_to_topic',
    labelZh: '跨话题派发任务',
    labelEn: 'Dispatch to Topic',
    domainZh: '跨话题编排',
    domainEn: 'Delegation',
    descriptionZh: '向目标话题写入委派消息、递增未读数，并在受控深度上限内异步唤醒目标专职 Agent。',
    descriptionEn:
      'Delegate work to another topic, increment unread count, and asynchronously wake the target specialist.',
    paramsSummary:
      'targetTopicId?, targetTopicTitle?, targetAgentId?, message, taskId?, wakeTargetAgent?'
  },
  {
    name: 'read_drive_file',
    labelZh: '读取云盘文档',
    labelEn: 'Read Drive Document',
    domainZh: '云盘文档',
    domainEn: 'Cloud Drive',
    descriptionZh: '按文件 ID、#docNumber 编号或文件名模糊查询读取完整文档正文。',
    descriptionEn:
      'Read full content of a numbered Cloud Drive file by fileId, docNumber, or name.',
    paramsSummary: 'fileId?, docNumber?, nameQuery?'
  },
  {
    name: 'write_drive_file',
    labelZh: '写入云盘文档',
    labelEn: 'Write Drive Document',
    domainZh: '云盘文档',
    domainEn: 'Cloud Drive',
    descriptionZh: '新建带全局编号的云盘报告/规范文档，或为现有文档追加新版本历史。',
    descriptionEn:
      'Create a new numbered Cloud Drive document or append a version to an existing file.',
    paramsSummary: 'name, content, folderPath?, projectId?, fileId?'
  },
  {
    name: 'search_memories',
    labelZh: '检索分层记忆',
    labelEn: 'Search Tiered Memories',
    domainZh: '记忆引擎',
    domainEn: 'Memory',
    descriptionZh: '按关键词与作用域检索分层记忆，并同步返回各 Agent 实时容量与过载报告。',
    descriptionEn:
      'Search team/project/agent/topic memories and inspect live capacity overload metrics.',
    paramsSummary: 'query?, scope?, projectId?, agentId?, includeExpired?'
  },
  {
    name: 'save_memory',
    labelZh: '写入分层记忆',
    labelEn: 'Save Tiered Memory',
    domainZh: '记忆引擎',
    domainEn: 'Memory',
    descriptionZh: '向指定作用域持久化结构化记忆条目，自动计量 Token 并支持显式 TTL 过期时间。',
    descriptionEn:
      'Persist a structured memory item in team, project, agent, or topic scope with token metering and TTL.',
    paramsSummary: 'scope, title, content, category, projectId?, agentId?, expiresAt?'
  },
  {
    name: 'consolidate_memories',
    labelZh: '整合与清理记忆',
    labelEn: 'Consolidate Memories',
    domainZh: '记忆引擎',
    domainEn: 'Memory',
    descriptionZh: '自动清理已过期 TTL 记忆并按原作用域与 projectId 分桶合并冗余条目。',
    descriptionEn:
      'Clean expired TTL entries and merge redundant clusters while strictly preserving projectId scopes.',
    paramsSummary: 'agentId?'
  },
  {
    name: 'list_workspace_entities',
    labelZh: '列举工作区实体',
    labelEn: 'List Workspace Entities',
    domainZh: '工作区目录',
    domainEn: 'Workspace',
    descriptionZh: '列出所有项目、话题、Agent 与云盘编号文档的精确 ID，便于准确生成内联实体引用。',
    descriptionEn:
      'Enumerate projects, topics, agents, and numbered Drive docs with exact IDs for entity citations.',
    paramsSummary: '(no parameters)'
  }
]

const ALL_BUILTIN_TOOL_NAMES: readonly string[] = PI_BUILTIN_TOOLS.map((t) => t.name)

const AVATAR_PRESETS: readonly string[] = [
  'CH',
  'SD',
  'RS',
  'QA',
  'OP',
  'AI',
  '🧭',
  '🛠️',
  '🔬',
  '🛡️',
  '🚀',
  '📐'
]

const COLOR_SWATCHES: readonly string[] = [
  '#262522',
  '#2563eb',
  '#7c3aed',
  '#059669',
  '#d97706',
  '#dc2626',
  '#0891b2',
  '#db2777',
  '#4f46e5',
  '#64748b'
]

const BUDGET_PRESETS: readonly number[] = [2000, 4000, 8000, 16000]

export function AgentRosterView({
  language,
  agents,
  projects,
  providers,
  memoryReport,
  onBack,
  onAgentsChange,
  onOpenMemory
}: AgentRosterViewProps): ReactNode {
  const isZh = language === 'zh-CN'

  const [localAgents, setLocalAgents] = useState<readonly AgentProfile[]>(agents)
  const [notice, setNotice] = useState<NoticeState | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingAgent, setEditingAgent] = useState<AgentProfile | null>(null)
  const [form, setForm] = useState<AgentFormState>(() => createEmptyAgentForm())
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  useEffect(() => {
    setLocalAgents(agents)
  }, [agents])

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const metricsMap = useMemo(
    () => new Map<string, AgentMemoryMetrics>(memoryReport.agents.map((m) => [m.agentId, m])),
    [memoryReport.agents]
  )

  const modelOptions = useMemo<readonly OsSelectOption[]>(() => {
    const options: OsSelectOption[] = [
      {
        value: '',
        label: isZh ? 'AUTO（跟随工作区路由）' : 'AUTO (Workspace Routing)',
        badge: 'AUTO'
      }
    ]
    const seen = new Set<string>([''])
    for (const prov of providers) {
      for (const model of prov.models) {
        if (seen.has(model.id)) continue
        seen.add(model.id)
        options.push({
          value: model.id,
          label: model.name || model.id,
          description: model.id,
          badge: prov.name
        })
      }
    }
    if (form.defaultModelId && !seen.has(form.defaultModelId)) {
      options.push({
        value: form.defaultModelId,
        label: form.defaultModelId,
        badge: isZh ? '当前配置' : 'Current'
      })
    }
    return options
  }, [providers, form.defaultModelId, isZh])

  const budgetOptions = useMemo<readonly OsSelectOption[]>(() => {
    const values = new Set<number>(BUDGET_PRESETS)
    if (form.memoryBudgetTokens > 0) {
      values.add(form.memoryBudgetTokens)
    }
    return Array.from(values)
      .toSorted((a, b) => a - b)
      .map((tokens) => ({
        value: String(tokens),
        label: `${tokens.toLocaleString()} tokens`,
        badge: BUDGET_PRESETS.includes(tokens) ? undefined : isZh ? '当前预算' : 'Current'
      }))
  }, [form.memoryBudgetTokens, isZh])

  const openCreateModal = () => {
    setEditingAgent(null)
    setFormError(null)
    setConfirmDeleteId(null)
    setForm(createEmptyAgentForm())
    setModalOpen(true)
  }

  const openEditModal = (agent: AgentProfile) => {
    setEditingAgent(agent)
    setFormError(null)
    setConfirmDeleteId(null)
    setForm({
      name: agent.name,
      displayName: agent.displayName,
      title: agent.title,
      avatar: agent.avatar,
      color: agent.color || '#2563eb',
      roleKind: agent.roleKind,
      memoryBudgetTokens: agent.memoryBudgetTokens,
      defaultModelId: agent.defaultModelId ?? '',
      projectIds: [...agent.projectIds],
      enabledTools:
        agent.enabledTools.length === 0 ? [...ALL_BUILTIN_TOOL_NAMES] : [...agent.enabledTools],
      systemPrompt: agent.systemPrompt
    })
    setModalOpen(true)
  }

  const toggleProject = (projectId: string) => {
    setForm((prev) => {
      const exists = prev.projectIds.includes(projectId)
      return {
        ...prev,
        projectIds: exists
          ? prev.projectIds.filter((id) => id !== projectId)
          : [...prev.projectIds, projectId]
      }
    })
  }

  const toggleTool = (toolName: string) => {
    setForm((prev) => {
      const exists = prev.enabledTools.includes(toolName)
      return {
        ...prev,
        enabledTools: exists
          ? prev.enabledTools.filter((t) => t !== toolName)
          : [...prev.enabledTools, toolName]
      }
    })
  }

  const handleSave = async () => {
    const name = form.name.trim()
    const systemPrompt = form.systemPrompt.trim()
    if (!name) {
      setFormError(isZh ? '请填写 Agent 名称。' : 'Agent name is required.')
      return
    }
    if (!systemPrompt) {
      setFormError(isZh ? '请填写 System Prompt。' : 'System prompt is required.')
      return
    }

    setSaving(true)
    setFormError(null)
    const payload = {
      name,
      displayName: form.displayName.trim() || name,
      title: form.title.trim(),
      avatar: form.avatar.trim() || name.slice(0, 2).toUpperCase(),
      color: form.color || '#2563eb',
      roleKind: form.roleKind,
      memoryBudgetTokens: form.memoryBudgetTokens,
      defaultModelId: form.defaultModelId.trim() ? form.defaultModelId.trim() : null,
      projectIds: form.projectIds,
      enabledTools: form.enabledTools,
      systemPrompt
    }

    try {
      if (editingAgent) {
        const updated = await updateAgent(editingAgent.id, payload)
        const nextList = localAgents.map((a) => (a.id === updated.id ? updated : a))
        setLocalAgents(nextList)
        onAgentsChange?.(nextList)
        setNotice({
          tone: 'success',
          text: isZh
            ? `已更新 Agent「${updated.displayName}」。`
            : `Updated "${updated.displayName}".`
        })
      } else {
        const created = await createAgent(payload)
        const nextList = [...localAgents, created]
        setLocalAgents(nextList)
        onAgentsChange?.(nextList)
        setNotice({
          tone: 'success',
          text: isZh
            ? `已新增 Agent「${created.displayName}」。`
            : `Created "${created.displayName}".`
        })
      }
      setModalOpen(false)
    } catch (err) {
      // Why: show validation/network error inside the modal without losing user edits.
      setFormError(extractErrorText(err, isZh ? '保存 Agent 失败。' : 'Failed to save agent.'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (agent: AgentProfile) => {
    setDeleting(true)
    setNotice(null)
    try {
      await deleteAgent(agent.id)
      const nextList = localAgents.filter((a) => a.id !== agent.id)
      setLocalAgents(nextList)
      onAgentsChange?.(nextList)
      setConfirmDeleteId(null)
      if (editingAgent?.id === agent.id) {
        setModalOpen(false)
      }
      setNotice({
        tone: 'success',
        text: isZh ? `已删除 Agent「${agent.displayName}」。` : `Deleted "${agent.displayName}".`
      })
    } catch (err) {
      // Why: report deletion failure honestly in the inline notice banner.
      setNotice({
        tone: 'error',
        text: extractErrorText(err, isZh ? '删除 Agent 失败。' : 'Failed to delete agent.')
      })
    } finally {
      setDeleting(false)
    }
  }

  const chiefCount = localAgents.filter((a) => a.roleKind === 'chief').length
  const specialistCount = localAgents.length - chiefCount

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface text-kumi-fg">
      {/* Top Header Bar */}
      <header className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className={`inline-flex h-8 flex-shrink-0 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
          >
            <ArrowLeft size={13.5} aria-hidden="true" />
            <span>{isZh ? '返回对话' : 'Back to Chat'}</span>
          </button>
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <LayoutGrid size={15} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
              <h1 className="truncate text-sm font-semibold text-kumi-fg">
                {isZh ? 'Agent 团队花名册' : 'Agent Team Roster'}
              </h1>
            </div>
            <p className="mt-0.5 truncate text-[11.5px] text-kumi-fg-muted">
              {isZh
                ? `共 ${localAgents.length} 位协作成员（${chiefCount} 位大总管 · ${specialistCount} 位专职专家），配置项目边界、记忆预算与 pi 工具权限`
                : `${localAgents.length} agents (${chiefCount} chief · ${specialistCount} specialists) — manage projects, memory budgets, models, and pi tools`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3 text-xs font-medium transition-opacity hover:opacity-90 ${KUMI_FOCUS_RING}`}
        >
          <Plus size={13.5} aria-hidden="true" />
          <span>{isZh ? '新增 Agent' : 'New Agent'}</span>
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-kumi-bg/45 px-5 py-5">
        <div className="mx-auto flex max-w-6xl flex-col gap-4">
          {notice ? (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 rounded-kumi-lg border px-3.5 py-2.5 text-xs ${
                notice.tone === 'error'
                  ? 'border-kumi-danger/30 bg-kumi-danger/10 text-kumi-danger'
                  : 'border-kumi-success/30 bg-kumi-success/10 text-kumi-success'
              }`}
            >
              <div className="flex items-center gap-2">
                {notice.tone === 'success' ? (
                  <CheckCircle2 size={14} aria-hidden="true" />
                ) : (
                  <AlertTriangle size={14} aria-hidden="true" />
                )}
                <span>{notice.text}</span>
              </div>
              <button
                type="button"
                aria-label={isZh ? '关闭提示' : 'Dismiss'}
                onClick={() => setNotice(null)}
                className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-black/5"
              >
                <X size={12} />
              </button>
            </div>
          ) : null}

          {/* Agent Card Grid */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {localAgents.map((agent) => {
              const metrics = metricsMap.get(agent.id)
              const status = agentStatusMeta(agent.status, isZh)
              const effectiveToolCount =
                agent.enabledTools.length === 0
                  ? PI_BUILTIN_TOOLS.length
                  : agent.enabledTools.length
              const confirming = confirmDeleteId === agent.id

              return (
                <article
                  key={agent.id}
                  className="flex flex-col justify-between rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-xs transition-colors hover:border-kumi-border-strong"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <AgentAvatarBadge agent={agent} size="md" />
                        <div className="min-w-0">
                          <h2
                            title={agent.displayName || agent.name}
                            className="truncate text-[13.5px] font-semibold text-kumi-fg"
                          >
                            {agent.displayName || agent.name}
                          </h2>
                          <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
                            <span
                              className={`flex-shrink-0 whitespace-nowrap rounded-full border px-1.5 py-0.2 text-[10px] font-medium ${
                                agent.roleKind === 'chief'
                                  ? 'border-kumi-ring/35 bg-kumi-ring/12 text-kumi-ring'
                                  : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted'
                              }`}
                            >
                              {agent.roleKind === 'chief'
                                ? isZh
                                  ? '大总管'
                                  : 'Chief'
                                : isZh
                                  ? '专职'
                                  : 'Specialist'}
                            </span>
                            <p className="min-w-0 truncate text-[11.5px] text-kumi-fg-muted">
                              {agent.title || `@${agent.name}`}
                            </p>
                          </div>
                        </div>
                      </div>

                      <span
                        className={`inline-flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${status.toneClass}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${status.dotClass}`}
                          aria-hidden="true"
                        />
                        <span>{status.label}</span>
                      </span>
                    </div>

                    {/* Memory Utilization Pill */}
                    {metrics ? (
                      <div className="mt-3 rounded-kumi-md border border-kumi-border/80 bg-kumi-bg/60 px-2.5 py-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-kumi-fg-muted">
                            {isZh ? '记忆容量水位' : 'Memory Utilization'}
                          </span>
                          {onOpenMemory ? (
                            <button
                              type="button"
                              onClick={onOpenMemory}
                              className={`font-mono font-semibold tabular-nums hover:underline ${
                                metrics.overloaded ? 'text-kumi-danger' : 'text-kumi-fg'
                              }`}
                            >
                              {metrics.utilizationPct}% ·{' '}
                              {metrics.totalActiveTokens.toLocaleString()}/
                              {metrics.budgetTokens.toLocaleString()} tok
                            </button>
                          ) : (
                            <span
                              className={`font-mono font-semibold tabular-nums ${
                                metrics.overloaded ? 'text-kumi-danger' : 'text-kumi-fg'
                              }`}
                            >
                              {metrics.utilizationPct}% ·{' '}
                              {metrics.totalActiveTokens.toLocaleString()}/
                              {metrics.budgetTokens.toLocaleString()} tok
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-kumi-surface-subtle">
                          <div
                            className={`h-full rounded-full transition-all ${
                              metrics.overloaded ? 'bg-kumi-danger' : 'bg-kumi-ring'
                            }`}
                            style={{ width: `${Math.min(100, metrics.utilizationPct)}%` }}
                          />
                        </div>
                      </div>
                    ) : null}

                    {/* Bound Projects */}
                    <div className="mt-3">
                      <div className="text-[10.5px] font-medium text-kumi-fg-muted">
                        {isZh ? '负责项目' : 'Assigned Projects'}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {agent.roleKind === 'chief' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-kumi-ring/30 bg-kumi-ring/10 px-2 py-0.5 text-[10.5px] font-medium text-kumi-ring">
                            <Sparkles size={10} aria-hidden="true" />
                            <span>
                              {isZh
                                ? `统筹全部 ${projects.length} 个项目`
                                : `All ${projects.length} projects`}
                            </span>
                          </span>
                        ) : agent.projectIds.length === 0 ? (
                          <span className="text-[11px] text-kumi-fg-muted">
                            {isZh ? '暂未绑定特定项目' : 'No projects bound'}
                          </span>
                        ) : (
                          agent.projectIds.slice(0, 4).map((pid) => {
                            const proj = projectMap.get(pid)
                            if (!proj) return null
                            return (
                              <span
                                key={pid}
                                className="inline-flex items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] text-kumi-fg"
                              >
                                <ProjectIconBadge project={proj} size="xs" />
                                <span className="max-w-[96px] truncate">{proj.name}</span>
                              </span>
                            )
                          })
                        )}
                        {agent.roleKind !== 'chief' && agent.projectIds.length > 4 ? (
                          <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] text-kumi-fg-muted">
                            +{agent.projectIds.length - 4}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Tools & Model Metadata */}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-kumi-fg-muted">
                      <span className="inline-flex items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-bg/70 px-2 py-0.5">
                        <Wrench size={11} aria-hidden="true" />
                        <span>
                          {isZh
                            ? `${effectiveToolCount} / ${PI_BUILTIN_TOOLS.length} 工具`
                            : `${effectiveToolCount} / ${PI_BUILTIN_TOOLS.length} tools`}
                        </span>
                      </span>
                      <span className="inline-flex max-w-full items-center gap-1 truncate rounded-kumi-sm border border-kumi-border bg-kumi-bg/70 px-2 py-0.5 font-mono text-[10.5px]">
                        <Cpu size={11} className="flex-shrink-0" aria-hidden="true" />
                        <span className="truncate">{agent.defaultModelId || 'AUTO'}</span>
                      </span>
                    </div>

                    <p className="mt-3 line-clamp-2 text-[11.5px] leading-relaxed text-kumi-fg-muted">
                      {agent.systemPrompt}
                    </p>
                  </div>

                  {/* Card Actions */}
                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-kumi-border/75 pt-3">
                    <span className="text-[10.5px] text-kumi-fg-muted">@{agent.name}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(agent)}
                        className={`inline-flex h-7 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                      >
                        <Edit3 size={11.5} aria-hidden="true" />
                        <span>{isZh ? '编辑配置' : 'Configure'}</span>
                      </button>

                      {confirming ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => {
                              void handleDelete(agent)
                            }}
                            className={`inline-flex h-7 items-center rounded-kumi-md bg-kumi-danger px-2 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
                          >
                            {isZh ? '确认' : 'Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className={`inline-flex h-7 items-center rounded-kumi-md border border-kumi-border px-1.5 text-[11px] text-kumi-fg-muted hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                          >
                            {isZh ? '取消' : 'Cancel'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={isZh ? `删除 ${agent.displayName}` : `Delete ${agent.name}`}
                          onClick={() => setConfirmDeleteId(agent.id)}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-danger/10 hover:text-kumi-danger ${KUMI_FOCUS_RING}`}
                        >
                          <Trash2 size={12.5} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      </div>

      {/* Create / Edit Agent Modal */}
      <OsModal
        open={modalOpen}
        title={
          editingAgent
            ? isZh
              ? `编辑 Agent · ${editingAgent.displayName}`
              : `Edit Agent · ${editingAgent.name}`
            : isZh
              ? '新增 Agent 协作成员'
              : 'Create New Agent'
        }
        subtitle={
          isZh
            ? '配置角色定位、记忆 Token 预算、模型路由、负责项目与内置 pi 工具权限'
            : 'Configure role kind, memory budget, default model, projects, and pi built-in tools'
        }
        closeLabel={isZh ? '关闭' : 'Close'}
        onClose={() => {
          if (!saving && !deleting) setModalOpen(false)
        }}
        maxWidth="max-w-2xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {editingAgent ? (
                <button
                  type="button"
                  disabled={saving || deleting}
                  onClick={() => {
                    void handleDelete(editingAgent)
                  }}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-danger/35 bg-kumi-danger/10 px-3 text-xs font-medium text-kumi-danger hover:bg-kumi-danger/15 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
                >
                  {deleting ? (
                    <Loader2 size={12.5} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 size={12.5} aria-hidden="true" />
                  )}
                  <span>{isZh ? '删除此 Agent' : 'Delete Agent'}</span>
                </button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving || deleting}
                onClick={() => setModalOpen(false)}
                className={`inline-flex h-8 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={saving || deleting}
                onClick={() => {
                  void handleSave()
                }}
                className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3.5 text-xs font-medium hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
              >
                {saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
                <span>
                  {editingAgent
                    ? isZh
                      ? '保存配置'
                      : 'Save Changes'
                    : isZh
                      ? '创建 Agent'
                      : 'Create Agent'}
                </span>
              </button>
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          {formError ? (
            <div className="rounded-kumi-md border border-kumi-danger/30 bg-kumi-danger/10 px-3 py-2 text-xs text-kumi-danger">
              {formError}
            </div>
          ) : null}

          {/* Identity preview + name fields */}
          <div className="flex flex-col gap-3 rounded-kumi-md border border-kumi-border bg-kumi-bg/50 p-3 sm:flex-row sm:items-center">
            <AgentAvatarBadge
              agent={{
                name: form.name || 'AG',
                displayName: form.displayName || form.name || 'Agent',
                avatar: form.avatar || 'AI',
                color: form.color
              }}
              size="md"
            />
            <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-kumi-fg">
                  {isZh ? '标识名' : 'Handle Name'}
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(ev) => setForm((prev) => ({ ...prev, name: ev.target.value }))}
                  placeholder={isZh ? '例如：Frontend Lead' : 'e.g., Frontend Lead'}
                  className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-kumi-fg">
                  {isZh ? '展示名称' : 'Display Name'}
                </label>
                <input
                  type="text"
                  value={form.displayName}
                  onChange={(ev) => setForm((prev) => ({ ...prev, displayName: ev.target.value }))}
                  placeholder={isZh ? '例如：Frontend Lead（前端架构）' : 'e.g., Frontend Lead'}
                  className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
                />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '职责头衔' : 'Role Title'}
            </label>
            <input
              type="text"
              value={form.title}
              onChange={(ev) => setForm((prev) => ({ ...prev, title: ev.target.value }))}
              placeholder={
                isZh
                  ? '例如：全栈内核与 Agent Runtime 工程师'
                  : 'e.g., Full-stack & Agent Runtime Engineer'
              }
              className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>

          {/* Avatar presets & Color swatches */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-xs font-medium text-kumi-fg">
                {isZh ? '头像图标 / 字母预设' : 'Avatar Preset'}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {AVATAR_PRESETS.map((preset) => {
                  const active = form.avatar === preset
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, avatar: preset }))}
                      className={`inline-flex h-7 min-w-7 items-center justify-center rounded-kumi-sm border px-1.5 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                        active
                          ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                          : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                      }`}
                    >
                      {preset}
                    </button>
                  )
                })}
                <input
                  type="text"
                  maxLength={4}
                  value={form.avatar}
                  onChange={(ev) => setForm((prev) => ({ ...prev, avatar: ev.target.value }))}
                  aria-label={isZh ? '自定义头像字符' : 'Custom avatar text'}
                  className={`h-7 w-14 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-1.5 text-center text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
                />
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-kumi-fg">
                {isZh ? '主题色标' : 'Badge Color'}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {COLOR_SWATCHES.map((swatch) => {
                  const active = form.color.toLowerCase() === swatch.toLowerCase()
                  return (
                    <button
                      key={swatch}
                      type="button"
                      aria-label={swatch}
                      onClick={() => setForm((prev) => ({ ...prev, color: swatch }))}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full border-2 transition-transform ${KUMI_FOCUS_RING} ${
                        active
                          ? 'scale-105 border-kumi-fg ring-2 ring-kumi-ring/35'
                          : 'border-kumi-fg/25 hover:scale-105 hover:border-kumi-fg/55'
                      }`}
                      style={{ backgroundColor: swatch }}
                    >
                      {active ? (
                        <Check size={12} className="text-white" aria-hidden="true" />
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Role Kind + Memory Budget + Default Model */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <span className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '角色层级' : 'Role Kind'}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['chief', isZh ? '大总管' : 'Chief'],
                    ['specialist', isZh ? '专职' : 'Specialist']
                  ] as const
                ).map(([kind, label]) => {
                  const active = form.roleKind === kind
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, roleKind: kind }))}
                      className={`h-8 rounded-kumi-md border px-2 text-[11.5px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                        active
                          ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                          : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                      }`}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <span className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '记忆 Token 预算' : 'Memory Budget'}
              </span>
              <OsSelect
                value={String(form.memoryBudgetTokens)}
                options={budgetOptions}
                onChange={(val) => {
                  const parsed = Number.parseInt(val, 10)
                  if (Number.isFinite(parsed) && parsed > 0) {
                    setForm((prev) => ({ ...prev, memoryBudgetTokens: parsed }))
                  }
                }}
                ariaLabel={isZh ? '选择记忆预算' : 'Select memory budget'}
                className="w-full"
              />
            </div>

            <div>
              <span className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '默认模型' : 'Default Model'}
              </span>
              <OsSelect
                value={form.defaultModelId}
                options={modelOptions}
                onChange={(val) => setForm((prev) => ({ ...prev, defaultModelId: val }))}
                ariaLabel={isZh ? '选择默认模型' : 'Select default model'}
                className="w-full"
              />
            </div>
          </div>

          {/* Assigned Projects */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-kumi-fg">
                {isZh ? '绑定项目空间' : 'Assigned Projects'}
              </span>
              {form.roleKind === 'chief' ? (
                <span className="text-[11px] text-kumi-ring">
                  {isZh
                    ? '大总管运行时默认覆盖全量活跃项目记忆'
                    : 'Chief automatically spans all active project memories'}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {projects.map((proj) => {
                const selected = form.projectIds.includes(proj.id)
                return (
                  <button
                    key={proj.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleProject(proj.id)}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                      selected
                        ? 'border-kumi-ring bg-kumi-ring/12 text-kumi-fg'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                    }`}
                  >
                    <ProjectIconBadge project={proj} size="xs" />
                    <span>{proj.name}</span>
                    {selected ? <Check size={11} className="text-kumi-ring" /> : null}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Enabled pi Built-in Tools */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-kumi-fg">
                {isZh
                  ? `启用的 pi 内置工具 (${form.enabledTools.length}/${PI_BUILTIN_TOOLS.length})`
                  : `Enabled pi Built-in Tools (${form.enabledTools.length}/${PI_BUILTIN_TOOLS.length})`}
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({ ...prev, enabledTools: [...ALL_BUILTIN_TOOL_NAMES] }))
                  }
                  className="text-kumi-ring hover:underline"
                >
                  {isZh ? '全选' : 'Select All'}
                </button>
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, enabledTools: [] }))}
                  className="text-kumi-fg-muted hover:underline"
                >
                  {isZh ? '清空' : 'Clear'}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PI_BUILTIN_TOOLS.map((tool) => {
                const enabled = form.enabledTools.includes(tool.name)
                return (
                  <button
                    key={tool.name}
                    type="button"
                    aria-pressed={enabled}
                    onClick={() => toggleTool(tool.name)}
                    title={isZh ? tool.descriptionZh : tool.descriptionEn}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 font-mono text-[11px] transition-colors ${KUMI_FOCUS_RING} ${
                      enabled
                        ? 'border-kumi-ring bg-kumi-ring/12 font-medium text-kumi-fg'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                    }`}
                  >
                    {enabled ? (
                      <Check size={11} className="text-kumi-ring" aria-hidden="true" />
                    ) : null}
                    <span>{tool.name}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* System Prompt */}
          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '系统提示词' : 'System Prompt'}
            </label>
            <textarea
              rows={5}
              value={form.systemPrompt}
              onChange={(ev) => setForm((prev) => ({ ...prev, systemPrompt: ev.target.value }))}
              placeholder={
                isZh
                  ? '定义该 Agent 的专业边界、工作流纪律与汇报风格…'
                  : 'Define role expertise, workflow guardrails, and output style…'
              }
              className={`w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 text-xs leading-relaxed text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>
        </div>
      </OsModal>
    </div>
  )
}

export function SkillsToolsView({
  language,
  skills,
  agents,
  onBack,
  onSkillsChange
}: SkillsToolsViewProps): ReactNode {
  const isZh = language === 'zh-CN'

  const [localSkills, setLocalSkills] = useState<readonly SkillDefinition[]>(skills)
  const [activeTab, setActiveTab] = useState<'builtin' | 'custom'>('builtin')
  const [categoryFilter, setCategoryFilter] = useState<'all' | SkillCategory>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [notice, setNotice] = useState<NoticeState | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingSkill, setEditingSkill] = useState<SkillDefinition | null>(null)
  const [form, setForm] = useState<SkillFormState>(() => createEmptySkillForm())
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setLocalSkills(skills)
  }, [skills])

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents])

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return PI_BUILTIN_TOOLS
    return PI_BUILTIN_TOOLS.filter((tool) => {
      const hay =
        `${tool.name} ${tool.labelZh} ${tool.labelEn} ${tool.descriptionZh} ${tool.descriptionEn} ${tool.domainZh} ${tool.domainEn}`.toLowerCase()
      return hay.includes(q)
    })
  }, [searchQuery])

  const filteredSkills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return localSkills.filter((skill) => {
      if (categoryFilter !== 'all' && skill.category !== categoryFilter) return false
      if (!q) return true
      const hay =
        `${skill.name} ${skill.slug} ${skill.description} ${skill.instructions} ${skill.mcpEndpoint ?? ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [localSkills, categoryFilter, searchQuery])

  const openCreateSkillModal = () => {
    setActiveTab('custom')
    setEditingSkill(null)
    setFormError(null)
    setForm(createEmptySkillForm())
    setModalOpen(true)
  }

  const openEditSkillModal = (skill: SkillDefinition) => {
    setEditingSkill(skill)
    setFormError(null)
    setForm({
      name: skill.name,
      slug: skill.slug,
      description: skill.description,
      category: skill.category,
      enabled: skill.enabled,
      agentIds: [...skill.agentIds],
      mcpEndpoint: skill.mcpEndpoint ?? '',
      instructions: skill.instructions
    })
    setModalOpen(true)
  }

  const toggleSkillAgent = (agentId: string) => {
    setForm((prev) => {
      const exists = prev.agentIds.includes(agentId)
      return {
        ...prev,
        agentIds: exists
          ? prev.agentIds.filter((id) => id !== agentId)
          : [...prev.agentIds, agentId]
      }
    })
  }

  const handleToggleEnabled = async (skill: SkillDefinition, nextEnabled: boolean) => {
    setTogglingId(skill.id)
    setNotice(null)
    try {
      const updated = await updateSkill(skill.id, { enabled: nextEnabled })
      const nextList = localSkills.map((s) => (s.id === updated.id ? updated : s))
      setLocalSkills(nextList)
      onSkillsChange?.(nextList)
    } catch (err) {
      // Why: display toggle failure honestly without pretending the switch saved.
      setNotice({
        tone: 'error',
        text: extractErrorText(err, isZh ? '切换技能状态失败。' : 'Failed to toggle skill.')
      })
    } finally {
      setTogglingId(null)
    }
  }

  const handleSaveSkill = async () => {
    const name = form.name.trim()
    const instructions = form.instructions.trim()
    if (!name) {
      setFormError(isZh ? '请填写技能名称。' : 'Skill name is required.')
      return
    }
    if (!instructions) {
      setFormError(
        isZh ? '请填写技能指令（Markdown）。' : 'Skill Markdown instructions are required.'
      )
      return
    }

    setSaving(true)
    setFormError(null)
    const mcpEndpoint = form.mcpEndpoint.trim() ? form.mcpEndpoint.trim() : null
    try {
      if (editingSkill) {
        const updated = await updateSkill(editingSkill.id, {
          name,
          slug: form.slug.trim() || undefined,
          description: form.description.trim(),
          category: form.category,
          enabled: form.enabled,
          agentIds: form.agentIds,
          mcpEndpoint,
          instructions
        })
        const nextList = localSkills.map((s) => (s.id === updated.id ? updated : s))
        setLocalSkills(nextList)
        onSkillsChange?.(nextList)
        setNotice({
          tone: 'success',
          text: isZh ? `已更新技能「${updated.name}」。` : `Updated skill "${updated.name}".`
        })
      } else {
        const created = await createSkill({
          name,
          slug: form.slug.trim() || undefined,
          description: form.description.trim(),
          category: form.category,
          enabled: form.enabled,
          agentIds: form.agentIds,
          mcpEndpoint,
          instructions
        })
        const nextList = [...localSkills, created]
        setLocalSkills(nextList)
        onSkillsChange?.(nextList)
        setNotice({
          tone: 'success',
          text: isZh ? `已创建技能「${created.name}」。` : `Created skill "${created.name}".`
        })
      }
      setModalOpen(false)
    } catch (err) {
      // Why: keep modal open with error detail when saving fails.
      setFormError(extractErrorText(err, isZh ? '保存技能失败。' : 'Failed to save skill.'))
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteSkill = async (skill: SkillDefinition) => {
    setDeletingId(skill.id)
    setNotice(null)
    try {
      await deleteSkill(skill.id)
      const nextList = localSkills.filter((s) => s.id !== skill.id)
      setLocalSkills(nextList)
      onSkillsChange?.(nextList)
      setConfirmDeleteId(null)
      setNotice({
        tone: 'success',
        text: isZh ? `已删除技能「${skill.name}」。` : `Deleted skill "${skill.name}".`
      })
    } catch (err) {
      // Why: display deletion error honestly without dropping the card.
      setNotice({
        tone: 'error',
        text: extractErrorText(err, isZh ? '删除技能失败。' : 'Failed to delete skill.')
      })
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface text-kumi-fg">
      {/* Top Header Bar */}
      <header className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className={`inline-flex h-8 flex-shrink-0 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
          >
            <ArrowLeft size={13.5} aria-hidden="true" />
            <span>{isZh ? '返回对话' : 'Back to Chat'}</span>
          </button>
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Puzzle size={15} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
              <h1 className="truncate text-sm font-semibold text-kumi-fg">
                {isZh ? '技能与工具中心' : 'Skills & Tools Hub'}
              </h1>
            </div>
            <p className="mt-0.5 truncate text-[11.5px] text-kumi-fg-muted">
              {isZh
                ? '查看 10 项真实 pi-agent-core 内置工具授权矩阵，并管理自定义 Markdown 技能与 MCP 扩展'
                : 'Inspect the 10 real pi-agent-core built-in tools and manage custom Markdown skills & MCP endpoints'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateSkillModal}
          className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3 text-xs font-medium transition-opacity hover:opacity-90 ${KUMI_FOCUS_RING}`}
        >
          <Plus size={13.5} aria-hidden="true" />
          <span>{isZh ? '新建技能' : 'New Skill'}</span>
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-kumi-bg/45 px-5 py-5">
        <div className="mx-auto flex max-w-6xl flex-col gap-4">
          {notice ? (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 rounded-kumi-lg border px-3.5 py-2.5 text-xs ${
                notice.tone === 'error'
                  ? 'border-kumi-danger/30 bg-kumi-danger/10 text-kumi-danger'
                  : 'border-kumi-success/30 bg-kumi-success/10 text-kumi-success'
              }`}
            >
              <div className="flex items-center gap-2">
                {notice.tone === 'success' ? (
                  <CheckCircle2 size={14} aria-hidden="true" />
                ) : (
                  <AlertTriangle size={14} aria-hidden="true" />
                )}
                <span>{notice.text}</span>
              </div>
              <button
                type="button"
                aria-label={isZh ? '关闭提示' : 'Dismiss'}
                onClick={() => setNotice(null)}
                className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-black/5"
              >
                <X size={12} />
              </button>
            </div>
          ) : null}

          {/* Tabs + Search Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-kumi-lg border border-kumi-border bg-kumi-surface px-3.5 py-2.5 shadow-xs">
            <div
              role="tablist"
              className="inline-flex items-center gap-1 rounded-kumi-md bg-kumi-surface-subtle p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'builtin'}
                onClick={() => setActiveTab('builtin')}
                className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-sm px-3 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                  activeTab === 'builtin'
                    ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                    : 'text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                <Wrench size={12.5} aria-hidden="true" />
                <span>
                  {isZh
                    ? `内置 pi 工具集 (${PI_BUILTIN_TOOLS.length})`
                    : `Built-in pi Tools (${PI_BUILTIN_TOOLS.length})`}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'custom'}
                onClick={() => setActiveTab('custom')}
                className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-sm px-3 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                  activeTab === 'custom'
                    ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                    : 'text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                <Puzzle size={12.5} aria-hidden="true" />
                <span>
                  {isZh
                    ? `自定义技能与 MCP (${localSkills.length})`
                    : `Custom Skills & MCP (${localSkills.length})`}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeTab === 'custom' ? (
                <div className="flex items-center gap-1">
                  {(
                    [
                      ['all', isZh ? '全部' : 'All'],
                      ['core', isZh ? '核心' : 'Core'],
                      ['custom', isZh ? '自定义' : 'Custom'],
                      ['mcp', 'MCP']
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCategoryFilter(key)}
                      className={`h-7 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                        categoryFilter === key
                          ? 'border-kumi-ring/50 bg-kumi-surface-subtle text-kumi-fg'
                          : 'border-transparent text-kumi-fg-muted hover:bg-kumi-surface-hover'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="relative w-56">
                <Search
                  size={13}
                  className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-kumi-fg-muted"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(ev) => setSearchQuery(ev.target.value)}
                  placeholder={isZh ? '搜索工具或技能…' : 'Search tools or skills…'}
                  className={`h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-bg/60 ps-8 pe-6 text-xs text-kumi-fg placeholder:text-kumi-fg-muted ${KUMI_FOCUS_RING}`}
                />
                {searchQuery ? (
                  <button
                    type="button"
                    aria-label={isZh ? '清空搜索' : 'Clear search'}
                    onClick={() => setSearchQuery('')}
                    className="absolute end-1.5 top-1/2 -translate-y-1/2 text-kumi-fg-muted hover:text-kumi-fg"
                  >
                    <X size={11.5} />
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          {activeTab === 'builtin' ? (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {filteredTools.map((tool) => {
                const enabledAgents = agents.filter(
                  (a) => a.enabledTools.length === 0 || a.enabledTools.includes(tool.name)
                )
                return (
                  <article
                    key={tool.name}
                    className="flex flex-col justify-between rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <code className="rounded-kumi-sm border border-kumi-ring/25 bg-kumi-ring/10 px-2 py-0.5 font-mono text-xs font-semibold text-kumi-ring">
                            {tool.name}
                          </code>
                          <span className="text-xs font-semibold text-kumi-fg">
                            {isZh ? tool.labelZh : tool.labelEn}
                          </span>
                        </div>
                        <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] text-kumi-fg-muted">
                          {isZh ? tool.domainZh : tool.domainEn}
                        </span>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-kumi-fg/85">
                        {isZh ? tool.descriptionZh : tool.descriptionEn}
                      </p>

                      <div className="mt-2.5 rounded-kumi-sm bg-kumi-bg/70 px-2.5 py-1.5 font-mono text-[10.5px] text-kumi-fg-muted">
                        args: {tool.paramsSummary}
                      </div>
                    </div>

                    <div className="mt-3 border-t border-kumi-border/70 pt-2.5">
                      <div className="text-[10.5px] font-medium text-kumi-fg-muted">
                        {isZh
                          ? `已授权 Agent (${enabledAgents.length}/${agents.length})`
                          : `Enabled on Agents (${enabledAgents.length}/${agents.length})`}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {enabledAgents.map((agent) => (
                          <span
                            key={agent.id}
                            className="inline-flex items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] text-kumi-fg"
                          >
                            <AgentAvatarBadge agent={agent} size="xs" />
                            <span>{agent.name}</span>
                          </span>
                        ))}
                        {enabledAgents.length === 0 ? (
                          <span className="text-[11px] text-kumi-fg-muted">
                            {isZh ? '暂无 Agent 启用' : 'Not enabled on any agent'}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredSkills.length === 0 ? (
                <div className="rounded-kumi-lg border border-dashed border-kumi-border bg-kumi-surface py-12 text-center">
                  <p className="text-xs font-medium text-kumi-fg">
                    {isZh
                      ? '暂无匹配的自定义技能或 MCP 扩展'
                      : 'No matching skills or MCP extensions'}
                  </p>
                  <button
                    type="button"
                    onClick={openCreateSkillModal}
                    className={`bg-kumi-accent text-kumi-accent-fg mt-3 inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3 text-xs font-medium hover:opacity-90 ${KUMI_FOCUS_RING}`}
                  >
                    <Plus size={13} aria-hidden="true" />
                    <span>{isZh ? '新建技能' : 'Create Skill'}</span>
                  </button>
                </div>
              ) : (
                filteredSkills.map((skill) => {
                  const confirming = confirmDeleteId === skill.id
                  const isDeleting = deletingId === skill.id
                  return (
                    <article
                      key={skill.id}
                      className={`rounded-kumi-lg border bg-kumi-surface p-4 shadow-xs transition-colors ${
                        skill.enabled
                          ? 'border-kumi-border hover:border-kumi-border-strong'
                          : 'border-kumi-border/70 opacity-75'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-[13.5px] font-semibold text-kumi-fg">
                              {skill.name}
                            </h2>
                            <code className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted">
                              {skill.slug}
                            </code>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${skillCategoryTone(skill.category)}`}
                            >
                              {skillCategoryLabel(skill.category, isZh)}
                            </span>
                          </div>
                          {skill.description ? (
                            <p className="mt-1 text-xs text-kumi-fg-muted">{skill.description}</p>
                          ) : null}
                        </div>

                        <div className="flex flex-shrink-0 items-center gap-2">
                          <OsToggleSwitch
                            checked={skill.enabled}
                            disabled={togglingId === skill.id}
                            onChange={(next) => {
                              void handleToggleEnabled(skill, next)
                            }}
                            ariaLabel={
                              isZh ? `启用或停用技能 ${skill.name}` : `Toggle skill ${skill.name}`
                            }
                          />
                          <button
                            type="button"
                            onClick={() => openEditSkillModal(skill)}
                            className={`inline-flex h-7 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                          >
                            <Edit3 size={11.5} aria-hidden="true" />
                            <span>{isZh ? '编辑' : 'Edit'}</span>
                          </button>

                          {confirming ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => {
                                  void handleDeleteSkill(skill)
                                }}
                                className={`inline-flex h-7 items-center rounded-kumi-md bg-kumi-danger px-2 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
                              >
                                {isZh ? '确认' : 'Delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className={`inline-flex h-7 items-center rounded-kumi-md border border-kumi-border px-1.5 text-[11px] text-kumi-fg-muted hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                              >
                                {isZh ? '取消' : 'Cancel'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-label={isZh ? `删除技能 ${skill.name}` : `Delete ${skill.name}`}
                              onClick={() => setConfirmDeleteId(skill.id)}
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger ${KUMI_FOCUS_RING}`}
                            >
                              <Trash2 size={12.5} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      {skill.mcpEndpoint ? (
                        <div className="mt-2.5 inline-flex max-w-full items-center gap-1.5 rounded-kumi-sm border border-kumi-info/25 bg-kumi-info/10 px-2.5 py-1 font-mono text-[11px] text-kumi-info">
                          <Globe size={11.5} className="flex-shrink-0" aria-hidden="true" />
                          <span className="truncate">MCP: {skill.mcpEndpoint}</span>
                        </div>
                      ) : null}

                      <pre className="mt-2.5 max-h-36 overflow-y-auto whitespace-pre-wrap rounded-kumi-md border border-kumi-border/75 bg-kumi-bg/60 p-2.5 font-mono text-[11px] leading-relaxed text-kumi-fg/85">
                        {skill.instructions}
                      </pre>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-kumi-border/60 pt-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10.5px] text-kumi-fg-muted">
                            {isZh ? '挂载 Agent：' : 'Assigned:'}
                          </span>
                          {skill.agentIds.length === 0 ? (
                            <span className="rounded-full bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] text-kumi-fg-muted">
                              {isZh ? '全部 Agent 可用' : 'All Agents'}
                            </span>
                          ) : (
                            skill.agentIds.map((aid) => {
                              const ag = agentMap.get(aid)
                              if (!ag) return null
                              return (
                                <span
                                  key={aid}
                                  className="inline-flex items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] text-kumi-fg"
                                >
                                  <AgentAvatarBadge agent={ag} size="xs" />
                                  <span>{ag.name}</span>
                                </span>
                              )
                            })
                          )}
                        </div>
                        <span className="text-[10.5px] text-kumi-fg-muted">
                          {formatRelativeTime(skill.updatedAt, language)}
                        </span>
                      </div>
                    </article>
                  )
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Skill Modal */}
      <OsModal
        open={modalOpen}
        title={
          editingSkill
            ? isZh
              ? `编辑技能 · ${editingSkill.name}`
              : `Edit Skill · ${editingSkill.name}`
            : isZh
              ? '新建自定义技能 / MCP'
              : 'Create Skill / MCP Extension'
        }
        subtitle={
          isZh
            ? '编写可注入 Agent 系统上下文的 Markdown 技能规范或绑定外部 MCP 服务端点'
            : 'Author reusable Markdown skill instructions or attach an external MCP endpoint'
        }
        onClose={() => {
          if (!saving) setModalOpen(false)
        }}
        maxWidth="max-w-2xl"
      >
        <div className="flex flex-col gap-3.5">
          {formError ? (
            <div className="rounded-kumi-md border border-kumi-danger/30 bg-kumi-danger/10 px-3 py-2 text-xs text-kumi-danger">
              {formError}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '技能名称' : 'Skill Name'}
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(ev) => setForm((prev) => ({ ...prev, name: ev.target.value }))}
                placeholder={isZh ? '例如：代码安全审查规范' : 'e.g., Security Code Review'}
                className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '标识 Slug（可选）' : 'Slug (Optional)'}
              </label>
              <input
                type="text"
                value={form.slug}
                onChange={(ev) => setForm((prev) => ({ ...prev, slug: ev.target.value }))}
                placeholder="security-review"
                className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '技能分类' : 'Category'}
              </span>
              <div className="inline-flex items-center gap-1.5">
                {(
                  [
                    ['core', isZh ? '核心 Core' : 'Core'],
                    ['custom', isZh ? '自定义 Custom' : 'Custom'],
                    ['mcp', 'MCP']
                  ] as const
                ).map(([cat, label]) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, category: cat }))}
                    className={`h-7 rounded-full border px-3 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                      form.category === cat
                        ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-4">
              <OsToggleSwitch
                checked={form.enabled}
                onChange={(next) => setForm((prev) => ({ ...prev, enabled: next }))}
                ariaLabel={isZh ? '启用该技能' : 'Enable skill'}
              />
              <span className="text-xs text-kumi-fg">{isZh ? '启用技能' : 'Enabled'}</span>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '简要说明' : 'Description'}
            </label>
            <input
              type="text"
              value={form.description}
              onChange={(ev) => setForm((prev) => ({ ...prev, description: ev.target.value }))}
              placeholder={
                isZh
                  ? '一句话描述该技能的适用场景与价值'
                  : 'Short summary of when agents should apply this skill'
              }
              className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? 'MCP Endpoint（可选）' : 'MCP Endpoint (Optional)'}
            </label>
            <input
              type="text"
              value={form.mcpEndpoint}
              onChange={(ev) => setForm((prev) => ({ ...prev, mcpEndpoint: ev.target.value }))}
              placeholder="https://mcp.example.com/sse"
              className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-kumi-fg">
              {isZh
                ? '挂载 Agent（留空表示对全员生效）'
                : 'Assigned Agents (leave empty for all agents)'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {agents.map((agent) => {
                const selected = form.agentIds.includes(agent.id)
                return (
                  <button
                    key={agent.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleSkillAgent(agent.id)}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                      selected
                        ? 'border-kumi-ring bg-kumi-ring/12 text-kumi-fg'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                    }`}
                  >
                    <AgentAvatarBadge agent={agent} size="xs" />
                    <span>{agent.name}</span>
                    {selected ? <Check size={11} className="text-kumi-ring" /> : null}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? 'Markdown 指令正文' : 'Markdown Instructions'}
            </label>
            <textarea
              rows={7}
              value={form.instructions}
              onChange={(ev) => setForm((prev) => ({ ...prev, instructions: ev.target.value }))}
              placeholder={
                isZh
                  ? '编写 Agent 在执行此技能时需遵循的步骤、工具调用约定与输出格式…'
                  : 'Write step-by-step Markdown instructions, tool usage rules, and verification checks…'
              }
              className={`w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 font-mono text-xs leading-relaxed text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-kumi-border pt-3">
            <button
              type="button"
              disabled={saving}
              onClick={() => setModalOpen(false)}
              className={`inline-flex h-8 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                void handleSaveSkill()
              }}
              className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3.5 text-xs font-medium hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
            >
              {saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
              <span>
                {editingSkill
                  ? isZh
                    ? '保存技能'
                    : 'Save Skill'
                  : isZh
                    ? '创建技能'
                    : 'Create Skill'}
              </span>
            </button>
          </div>
        </div>
      </OsModal>
    </div>
  )
}

function createEmptyAgentForm(): AgentFormState {
  return {
    name: '',
    displayName: '',
    title: '',
    avatar: 'AI',
    color: '#2563eb',
    roleKind: 'specialist',
    memoryBudgetTokens: 4000,
    defaultModelId: '',
    projectIds: [],
    enabledTools: [...ALL_BUILTIN_TOOL_NAMES],
    systemPrompt: ''
  }
}

function createEmptySkillForm(): SkillFormState {
  return {
    name: '',
    slug: '',
    description: '',
    category: 'custom',
    enabled: true,
    agentIds: [],
    mcpEndpoint: '',
    instructions: ''
  }
}

function agentStatusMeta(
  status: AgentStatus,
  isZh: boolean
): { readonly label: string; readonly toneClass: string; readonly dotClass: string } {
  switch (status) {
    case 'running':
      return {
        label: isZh ? '运行中' : 'Running',
        toneClass: 'border-kumi-info/30 bg-kumi-info/10 text-kumi-info',
        dotClass: 'bg-kumi-info animate-pulse'
      }
    case 'waiting':
      return {
        label: isZh ? '等待中' : 'Waiting',
        toneClass: 'border-kumi-warning/30 bg-kumi-warning/10 text-kumi-warning',
        dotClass: 'bg-kumi-warning'
      }
    case 'idle':
      return {
        label: isZh ? '空闲' : 'Idle',
        toneClass: 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted',
        dotClass: 'bg-kumi-success'
      }
  }
}

function skillCategoryLabel(category: SkillCategory, isZh: boolean): string {
  switch (category) {
    case 'core':
      return isZh ? '核心' : 'Core'
    case 'custom':
      return isZh ? '自定义' : 'Custom'
    case 'mcp':
      return 'MCP'
  }
}

function skillCategoryTone(category: SkillCategory): string {
  switch (category) {
    case 'core':
      return 'border-kumi-ring/35 bg-kumi-ring/12 text-kumi-ring'
    case 'custom':
      return 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted'
    case 'mcp':
      return 'border-kumi-info/35 bg-kumi-info/12 text-kumi-info'
  }
}

function extractErrorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message || fallback
  if (err instanceof Error && err.message) return err.message
  return fallback
}
