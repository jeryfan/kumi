// White-box tiered memory center with real agent capacity metering, TTL cleanup, consolidation, and full CRUD.
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Edit3,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { OsLanguage } from '../../studioSettings.js'
import {
  ApiError,
  cleanExpiredMemories,
  consolidateMemories,
  createMemory,
  deleteMemory,
  fetchMemories,
  updateMemory
} from '../api.js'
import type {
  AgentMemoryMetrics,
  AgentProfile,
  MemoryCapacityReport,
  MemoryCategory,
  MemoryItem,
  MemoryScope,
  Project,
  Topic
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

export interface MemoryCenterViewProps {
  readonly language: OsLanguage
  readonly memoryReport: MemoryCapacityReport
  readonly agents: readonly AgentProfile[]
  readonly projects: readonly Project[]
  readonly topics?: readonly Topic[]
  readonly onBack: () => void
  readonly onMemoryReportChange?: (report: MemoryCapacityReport) => void
}

type ScopeFilter = 'all' | MemoryScope
type CategoryFilter = 'all' | MemoryCategory
type TtlPreset = 'keep' | 'none' | '24h' | '3d' | '7d' | '14d' | '30d' | 'custom'

interface NoticeBanner {
  readonly tone: 'success' | 'warning' | 'error'
  readonly text: string
}

interface MemoryFormState {
  readonly title: string
  readonly scope: MemoryScope
  readonly projectId: string
  readonly agentId: string
  readonly topicId: string
  readonly category: MemoryCategory
  readonly content: string
  readonly ttlPreset: TtlPreset
  readonly customDate: string
  readonly originalProjectId: string | null
  readonly originalExpiresAt: string | null
}

const SCOPE_ORDER: readonly MemoryScope[] = ['team', 'project', 'agent', 'topic']
const CATEGORY_ORDER: readonly MemoryCategory[] = [
  'fact',
  'decision',
  'instruction',
  'preference',
  'progress'
]

export function MemoryCenterView({
  language,
  memoryReport,
  agents,
  projects,
  topics = [],
  onBack,
  onMemoryReportChange
}: MemoryCenterViewProps): ReactNode {
  const isZh = language === 'zh-CN'

  const [memories, setMemories] = useState<readonly MemoryItem[]>([])
  const [report, setReport] = useState<MemoryCapacityReport>(memoryReport)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [consolidatingTarget, setConsolidatingTarget] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [notice, setNotice] = useState<NoticeBanner | null>(null)

  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all')
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [expiredOnly, setExpiredOnly] = useState(false)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<MemoryItem | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [form, setForm] = useState<MemoryFormState>(() =>
    createEmptyForm(projects[0]?.id ?? '', agents[0]?.id ?? '', topics[0]?.id ?? '')
  )

  useEffect(() => {
    setReport(memoryReport)
  }, [memoryReport])

  const loadMemories = useCallback(
    async (silent: boolean) => {
      if (silent) {
        setRefreshing(true)
      } else {
        setLoading(true)
      }
      try {
        const res = await fetchMemories()
        setMemories(res.items)
        setReport(res.report)
        onMemoryReportChange?.(res.report)
      } catch (err) {
        // Why: surface load failures honestly in an inline error banner instead of crashing the view.
        setNotice({
          tone: 'error',
          text: extractErrorMessage(
            err,
            isZh ? '加载分层记忆失败，请稍后重试。' : 'Failed to load memories.'
          )
        })
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [isZh, onMemoryReportChange]
  )

  useEffect(() => {
    void loadMemories(false)
  }, [loadMemories])

  useEffect(() => {
    if (!memoryReport.computedAt) return
    void loadMemories(true)
  }, [memoryReport.computedAt, loadMemories])

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents])
  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics])

  const nowMs = Date.now()

  const scopeCounts = useMemo(() => {
    const counts: Record<ScopeFilter, number> = {
      all: memories.length,
      team: 0,
      project: 0,
      agent: 0,
      topic: 0
    }
    for (const item of memories) {
      counts[item.scope] += 1
    }
    return counts
  }, [memories])

  const filteredMemories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return memories.filter((item) => {
      if (scopeFilter !== 'all' && item.scope !== scopeFilter) return false
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false
      if (expiredOnly && !isExpired(item.expiresAt, nowMs)) return false
      if (q) {
        const projectName = item.projectId ? (projectMap.get(item.projectId)?.name ?? '') : ''
        const agentName = item.agentId
          ? `${agentMap.get(item.agentId)?.name ?? ''} ${agentMap.get(item.agentId)?.displayName ?? ''}`
          : ''
        const topicTitle = item.topicId ? (topicMap.get(item.topicId)?.title ?? '') : ''
        const haystack =
          `${item.title}\n${item.content}\n${item.category}\n${projectName}\n${agentName}\n${topicTitle}\n${item.id}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [
    memories,
    scopeFilter,
    categoryFilter,
    expiredOnly,
    searchQuery,
    nowMs,
    projectMap,
    agentMap,
    topicMap
  ])

  const categoryFilterOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: 'all', label: isZh ? '全部分类' : 'All Categories' },
      ...CATEGORY_ORDER.map((cat) => ({
        value: cat,
        label: categoryLabel(cat, isZh)
      }))
    ],
    [isZh]
  )

  const formCategoryOptions = useMemo<readonly OsSelectOption[]>(
    () =>
      CATEGORY_ORDER.map((cat) => ({
        value: cat,
        label: categoryLabel(cat, isZh)
      })),
    [isZh]
  )

  const projectOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: '', label: isZh ? '未绑定项目' : 'Unassigned Project' },
      ...projects.map((p) => ({ value: p.id, label: p.name }))
    ],
    [projects, isZh]
  )

  const agentOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: '', label: isZh ? '选择 Agent…' : 'Select Agent…' },
      ...agents.map((a) => ({ value: a.id, label: a.displayName || a.name }))
    ],
    [agents, isZh]
  )

  const topicOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: '', label: isZh ? '选择话题…' : 'Select Topic…' },
      ...topics.map((t) => ({ value: t.id, label: `# ${t.title}` }))
    ],
    [topics, isZh]
  )

  const openCreateModal = () => {
    setEditingItem(null)
    setFormError(null)
    setForm(createEmptyForm(projects[0]?.id ?? '', agents[0]?.id ?? '', topics[0]?.id ?? ''))
    setModalOpen(true)
  }

  const openEditModal = (item: MemoryItem) => {
    setEditingItem(item)
    setFormError(null)
    const initialDate = item.expiresAt ? item.expiresAt.slice(0, 10) : ''
    setForm({
      title: item.title,
      scope: item.scope,
      projectId: item.projectId ?? '',
      agentId: item.agentId ?? '',
      topicId: item.topicId ?? '',
      category: item.category,
      content: item.content,
      ttlPreset: item.expiresAt ? 'keep' : 'none',
      customDate: initialDate,
      originalProjectId: item.projectId,
      originalExpiresAt: item.expiresAt
    })
    setModalOpen(true)
  }

  const handleCleanExpired = async () => {
    setCleaning(true)
    setNotice(null)
    try {
      const res = await cleanExpiredMemories()
      const removed = extractCleanCount(res)
      setReport(res.report)
      onMemoryReportChange?.(res.report)
      await loadMemories(true)
      setNotice({
        tone: removed > 0 ? 'success' : 'warning',
        text:
          removed > 0
            ? isZh
              ? `已清理 ${removed} 条过期记忆，回收 ${res.reclaimedTokens.toLocaleString()} tokens。`
              : `Removed ${removed} expired memories and reclaimed ${res.reclaimedTokens.toLocaleString()} tokens.`
            : isZh
              ? '当前没有已过期的记忆条目需要清理。'
              : 'No expired memories found to clean.'
      })
    } catch (err) {
      // Why: display server cleanup failure cleanly without throwing unhandled rejection.
      setNotice({
        tone: 'error',
        text: extractErrorMessage(
          err,
          isZh ? '清理过期记忆失败。' : 'Failed to clean expired items.'
        )
      })
    } finally {
      setCleaning(false)
    }
  }

  const handleConsolidate = async (agentId?: string, agentLabel?: string) => {
    const targetKey = agentId ?? '__all__'
    setConsolidatingTarget(targetKey)
    setNotice(null)
    try {
      const res = await consolidateMemories(agentId ? { agentId, mode: 'auto' } : { mode: 'auto' })
      const stats = extractConsolidationStats(res)
      setReport(res.report)
      onMemoryReportChange?.(res.report)
      await loadMemories(true)
      const scopeDesc = agentLabel
        ? isZh
          ? `${agentLabel} 记忆整理完成`
          : `Consolidated ${agentLabel}`
        : isZh
          ? '全工作区记忆整理完成'
          : 'Workspace consolidation complete'
      setNotice({
        tone: 'success',
        text: isZh
          ? `${scopeDesc}：合并/压缩 ${stats.groups} 组，清理过期 ${stats.expiredRemoved} 条，回收 ${stats.reclaimedTokens.toLocaleString()} tokens，原有项目作用域（projectId）均已严格保留。`
          : `${scopeDesc}: merged/compacted ${stats.groups} group(s), removed ${stats.expiredRemoved} expired, reclaimed ${stats.reclaimedTokens.toLocaleString()} tokens with all projectId scopes preserved.`
      })
    } catch (err) {
      // Why: show consolidation errors honestly to the user in the view banner.
      setNotice({
        tone: 'error',
        text: extractErrorMessage(err, isZh ? '智能整理记忆失败。' : 'Memory consolidation failed.')
      })
    } finally {
      setConsolidatingTarget(null)
    }
  }

  const handleSaveMemory = async () => {
    const title = form.title.trim()
    const content = form.content.trim()
    if (!title || !content) {
      setFormError(isZh ? '请填写记忆标题与内容。' : 'Title and content are required.')
      return
    }
    if (form.scope === 'project' && !form.projectId) {
      setFormError(
        isZh ? '项目级记忆必须选择所属项目。' : 'Select a project for project-scoped memory.'
      )
      return
    }
    if (form.scope === 'agent' && !form.agentId) {
      setFormError(
        isZh ? 'Agent 专属记忆必须选择所属 Agent。' : 'Select an agent for agent-scoped memory.'
      )
      return
    }
    const resolvedExpiresAt = computeExpiresAtIso(form)
    if (form.ttlPreset === 'custom' && resolvedExpiresAt === null) {
      setFormError(
        isZh ? '请输入合法的过期日期（YYYY-MM-DD）。' : 'Enter a valid expiry date (YYYY-MM-DD).'
      )
      return
    }

    setSaving(true)
    setFormError(null)
    try {
      if (editingItem) {
        // Strictly preserve original projectId by default when editing project-scoped memory.
        const nextProjectId =
          form.scope === 'project' ? form.projectId || editingItem.projectId : null
        const res = await updateMemory(editingItem.id, {
          scope: form.scope,
          projectId: nextProjectId,
          agentId: form.scope === 'agent' ? form.agentId || editingItem.agentId : null,
          title,
          content,
          category: form.category,
          expiresAt: resolvedExpiresAt
        })
        setReport(res.report)
        onMemoryReportChange?.(res.report)
        setNotice({
          tone: 'success',
          text: isZh ? `已更新记忆《${title}》。` : `Updated memory "${title}".`
        })
      } else {
        const res = await createMemory({
          scope: form.scope,
          projectId: form.scope === 'project' ? form.projectId : null,
          agentId: form.scope === 'agent' ? form.agentId : null,
          topicId: form.scope === 'topic' ? form.topicId || null : null,
          title,
          content,
          category: form.category,
          expiresAt: resolvedExpiresAt
        })
        setReport(res.report)
        onMemoryReportChange?.(res.report)
        setNotice({
          tone: 'success',
          text: isZh ? `已新增记忆《${title}》。` : `Created memory "${title}".`
        })
      }
      setModalOpen(false)
      await loadMemories(true)
    } catch (err) {
      // Why: keep modal open with actionable validation/API message when saving fails.
      setFormError(extractErrorMessage(err, isZh ? '保存记忆失败。' : 'Failed to save memory.'))
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteMemory = async (item: MemoryItem) => {
    setDeletingId(item.id)
    setNotice(null)
    try {
      const res = await deleteMemory(item.id)
      setMemories((prev) => prev.filter((m) => m.id !== item.id))
      setReport(res.report)
      onMemoryReportChange?.(res.report)
      setConfirmDeleteId(null)
      setNotice({
        tone: 'success',
        text: isZh ? `已删除记忆《${item.title}》。` : `Deleted memory "${item.title}".`
      })
    } catch (err) {
      // Why: surface deletion errors inline without clearing the list item.
      setNotice({
        tone: 'error',
        text: extractErrorMessage(err, isZh ? '删除记忆失败。' : 'Failed to delete memory.')
      })
    } finally {
      setDeletingId(null)
    }
  }

  const estimatedFormTokens = useMemo(
    () => estimateTokensPreview(`${form.title}\n${form.content}`),
    [form.title, form.content]
  )

  const overloadedCount = report.overloadedAgents.length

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
              <Layers size={15} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
              <h1 className="truncate text-sm font-semibold text-kumi-fg">
                {isZh ? '白盒分层记忆中心' : 'White-Box Tiered Memory Center'}
              </h1>
            </div>
            <p className="mt-0.5 truncate text-[11.5px] text-kumi-fg-muted">
              {isZh
                ? '实时计量大总管与专职 Agent 上下文负载、TTL 过期清理与作用域保真整合'
                : 'Real-time agent capacity metering, TTL expiration hygiene, and scope-preserving consolidation'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void loadMemories(true)
            }}
            disabled={refreshing}
            className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{isZh ? '刷新' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3 text-xs font-medium transition-opacity hover:opacity-90 ${KUMI_FOCUS_RING}`}
          >
            <Plus size={13.5} aria-hidden="true" />
            <span>{isZh ? '新增记忆' : 'New Memory'}</span>
          </button>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div className="min-h-0 flex-1 overflow-y-auto bg-kumi-bg/45 px-5 py-5">
        <div className="mx-auto flex max-w-6xl flex-col gap-5">
          {notice ? (
            <div
              role="status"
              className={`flex items-start justify-between gap-3 rounded-kumi-lg border px-3.5 py-2.5 text-xs ${
                notice.tone === 'error'
                  ? 'border-kumi-danger/30 bg-kumi-danger/10 text-kumi-danger'
                  : notice.tone === 'warning'
                    ? 'border-kumi-warning/30 bg-kumi-warning/10 text-kumi-warning'
                    : 'border-kumi-success/30 bg-kumi-success/10 text-kumi-success'
              }`}
            >
              <div className="flex items-start gap-2">
                {notice.tone === 'success' ? (
                  <CheckCircle2 size={14} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
                )}
                <span className="leading-relaxed">{notice.text}</span>
              </div>
              <button
                type="button"
                aria-label={isZh ? '关闭提示' : 'Dismiss'}
                onClick={() => setNotice(null)}
                className={`inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-current/80 hover:bg-black/5 ${KUMI_FOCUS_RING}`}
              >
                <X size={12} />
              </button>
            </div>
          ) : null}

          {/* Top KPI Strip (4 compact cards) */}
          <section
            aria-label={isZh ? '记忆核心指标' : 'Memory Key Metrics'}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
          >
            <div className="rounded-kumi-lg border border-kumi-border bg-kumi-surface px-4 py-3.5 shadow-xs">
              <div className="text-[11px] font-medium text-kumi-fg-muted">
                {isZh ? '活跃记忆条目' : 'Active Memories'}
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
                <span className="text-xl font-semibold text-kumi-fg">{report.activeMemories}</span>
                <span className="text-xs text-kumi-fg-muted">/ {report.totalMemories}</span>
              </div>
              <div className="mt-1 text-[11px] text-kumi-fg-muted">
                {isZh
                  ? `团队 ${scopeCounts.team} · 项目 ${scopeCounts.project} · 专属 ${scopeCounts.agent}`
                  : `Team ${scopeCounts.team} · Proj ${scopeCounts.project} · Agent ${scopeCounts.agent}`}
              </div>
            </div>

            <div className="rounded-kumi-lg border border-kumi-border bg-kumi-surface px-4 py-3.5 shadow-xs">
              <div className="text-[11px] font-medium text-kumi-fg-muted">
                {isZh ? '活跃 Token 总量' : 'Total Active Tokens'}
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
                <span className="text-xl font-semibold text-kumi-fg">
                  {report.totalActiveTokens.toLocaleString()}
                </span>
                <span className="text-xs text-kumi-fg-muted">tok</span>
              </div>
              <div className="mt-1 text-[11px] text-kumi-fg-muted">
                {isZh
                  ? `自动整合警戒线：${report.thresholdPct}%`
                  : `Consolidation threshold: ${report.thresholdPct}%`}
              </div>
            </div>

            <div className="rounded-kumi-lg border border-kumi-border bg-kumi-surface px-4 py-3.5 shadow-xs">
              <div className="text-[11px] font-medium text-kumi-fg-muted">
                {isZh ? 'TTL 过期策略覆盖率' : 'TTL Policy Coverage'}
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-xl font-semibold text-kumi-fg">{report.ttlAdoptionPct}%</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span
                  className={
                    report.expiredMemories > 0
                      ? 'font-medium text-kumi-danger'
                      : 'text-kumi-fg-muted'
                  }
                >
                  {isZh ? `${report.expiredMemories} 已过期` : `${report.expiredMemories} expired`}
                </span>
                <span className="text-kumi-fg-muted">·</span>
                <span
                  className={
                    report.expiringSoonMemories > 0
                      ? 'font-medium text-kumi-warning'
                      : 'text-kumi-fg-muted'
                  }
                >
                  {isZh
                    ? `${report.expiringSoonMemories} 即将过期`
                    : `${report.expiringSoonMemories} expiring soon`}
                </span>
              </div>
            </div>

            <div
              className={`rounded-kumi-lg border px-4 py-3.5 shadow-xs ${
                overloadedCount > 0
                  ? 'border-kumi-danger/35 bg-kumi-danger/[0.06]'
                  : 'border-kumi-border bg-kumi-surface'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[11px] font-medium ${
                    overloadedCount > 0 ? 'text-kumi-danger' : 'text-kumi-fg-muted'
                  }`}
                >
                  {isZh ? '过载告警 Agent 数' : 'Overloaded Agents'}
                </span>
                {overloadedCount > 0 ? (
                  <AlertTriangle size={14} className="text-kumi-danger" aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={14} className="text-kumi-success" aria-hidden="true" />
                )}
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 font-mono tabular-nums">
                <span
                  className={`text-xl font-semibold ${
                    overloadedCount > 0 ? 'text-kumi-danger' : 'text-kumi-success'
                  }`}
                >
                  {overloadedCount}
                </span>
                <span className="text-xs text-kumi-fg-muted">/ {report.agents.length}</span>
              </div>
              <div className="mt-1 text-[11px] leading-snug text-kumi-fg-muted break-words">
                {overloadedCount > 0
                  ? report.overloadedAgents
                      .map((a) => `${a.displayName || a.agentName} ${a.utilizationPct}%`)
                      .join(' · ')
                  : isZh
                    ? '全部 Agent 处于安全水位'
                    : 'All agents within safe capacity'}
              </div>
            </div>
          </section>

          {/* Agent Capacity Metering Panel */}
          <section className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-kumi-border pb-3">
              <div>
                <h2 className="text-xs font-semibold text-kumi-fg">
                  {isZh ? 'Agent 真实容量水位面板' : 'Real Agent Capacity Metering'}
                </h2>
                <p className="mt-0.5 text-[11px] text-kumi-fg-muted">
                  {isZh
                    ? '按运行时真实上下文注入量计量：大总管加载团队 + 全部活跃项目 + 自身记忆；专职 Agent 仅加载绑定项目'
                    : 'True prompt injection metering: Chief loads team + all active projects + own memories; Specialists load bound projects only'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-kumi-fg-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-kumi-info" aria-hidden="true" />
                  <span>{isZh ? '团队全局' : 'Team'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-kumi-warning" aria-hidden="true" />
                  <span>{isZh ? '项目级' : 'Project'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-kumi-ring" aria-hidden="true" />
                  <span>{isZh ? 'Agent 专属' : 'Agent'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-3 w-0.5 border-e border-dashed border-kumi-danger"
                    aria-hidden="true"
                  />
                  <span>
                    {report.thresholdPct}% {isZh ? '警戒线' : 'Threshold'}
                  </span>
                </span>
              </div>
            </div>

            <div className="mt-3 flex flex-col divide-y divide-kumi-border/75">
              {report.agents.map((metrics) => (
                <AgentCapacityRow
                  key={metrics.agentId}
                  metrics={metrics}
                  profile={agentMap.get(metrics.agentId)}
                  thresholdPct={report.thresholdPct}
                  isZh={isZh}
                  busy={consolidatingTarget === metrics.agentId}
                  disabled={consolidatingTarget !== null}
                  onConsolidate={() => {
                    void handleConsolidate(
                      metrics.agentId,
                      metrics.displayName || metrics.agentName
                    )
                  }}
                />
              ))}
              {report.agents.length === 0 ? (
                <div className="py-6 text-center text-xs text-kumi-fg-muted">
                  {isZh ? '暂无 Agent 容量记录。' : 'No agents found.'}
                </div>
              ) : null}
            </div>
          </section>

          {/* Global Action Bar */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-kumi-lg border border-kumi-border bg-kumi-surface px-4 py-3 shadow-xs">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-kumi-fg">
                {isZh ? '记忆治理操作' : 'Memory Governance Actions'}
              </div>
              <div className="mt-0.5 text-[11px] text-kumi-fg-muted">
                {isZh
                  ? '一键清理失效 TTL 或按 (scope, projectId, agentId) 分桶合并冗余条目，绝不扁平化跨项目记忆'
                  : 'Clean expired TTL items or consolidate redundant clusters strictly within each (scope, projectId, agentId) bucket'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={cleaning || consolidatingTarget !== null}
                onClick={() => {
                  void handleCleanExpired()
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md border px-3 text-xs font-medium transition-colors disabled:opacity-50 ${KUMI_FOCUS_RING} ${
                  report.expiredMemories > 0
                    ? 'border-kumi-warning/40 bg-kumi-warning/10 text-kumi-warning hover:bg-kumi-warning/15'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg hover:bg-kumi-surface-hover'
                }`}
              >
                {cleaning ? (
                  <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Clock size={13} aria-hidden="true" />
                )}
                <span>{isZh ? '清理已过期记忆' : 'Clean Expired'}</span>
                {report.expiredMemories > 0 ? (
                  <span className="rounded-full bg-kumi-warning px-1.5 py-0.2 text-[10px] font-semibold text-white">
                    {report.expiredMemories}
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                disabled={consolidatingTarget !== null}
                onClick={() => {
                  void handleConsolidate()
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
              >
                {consolidatingTarget === '__all__' ? (
                  <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles size={13} className="text-kumi-ring" aria-hidden="true" />
                )}
                <span>{isZh ? '一键智能整理' : 'Auto-Consolidate All'}</span>
              </button>

              <button
                type="button"
                onClick={openCreateModal}
                className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3 text-xs font-medium transition-opacity hover:opacity-90 ${KUMI_FOCUS_RING}`}
              >
                <Plus size={13.5} aria-hidden="true" />
                <span>{isZh ? '新增记忆' : 'Add Memory'}</span>
              </button>
            </div>
          </section>

          {/* Filterable White-Box Memory List */}
          <section className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-xs">
            <div className="flex flex-col gap-3 border-b border-kumi-border pb-3.5">
              {/* Scope Filter Pills */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label={isZh ? '按作用域筛选记忆' : 'Filter memories by scope'}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {(
                    [
                      ['all', isZh ? '全部' : 'All'],
                      ['team', isZh ? '团队全局' : 'Team'],
                      ['project', isZh ? '项目级' : 'Project'],
                      ['agent', isZh ? 'Agent 专属' : 'Agent'],
                      ['topic', isZh ? '话题临时' : 'Topic']
                    ] as const
                  ).map(([scopeKey, label]) => {
                    const active = scopeFilter === scopeKey
                    return (
                      <button
                        key={scopeKey}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setScopeFilter(scopeKey)}
                        className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                          active
                            ? 'border-kumi-ring/50 bg-kumi-surface-subtle text-kumi-fg'
                            : 'border-transparent bg-transparent text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                        }`}
                      >
                        <span>{label}</span>
                        <span className="font-mono text-[10.5px] text-kumi-fg-muted">
                          {scopeCounts[scopeKey]}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <div className="flex items-center gap-2 text-xs text-kumi-fg-muted">
                  <OsToggleSwitch
                    checked={expiredOnly}
                    onChange={setExpiredOnly}
                    ariaLabel={isZh ? '仅显示已过期记忆' : 'Show expired memories only'}
                  />
                  <span>
                    {isZh
                      ? `仅看已过期 (${report.expiredMemories})`
                      : `Expired only (${report.expiredMemories})`}
                  </span>
                </div>
              </div>

              {/* Search + Category Select */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-[200px] flex-1">
                  <Search
                    size={13.5}
                    className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-kumi-fg-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(ev) => setSearchQuery(ev.target.value)}
                    placeholder={
                      isZh
                        ? '搜索标题、正文、项目或 Agent…'
                        : 'Search title, content, project, or agent…'
                    }
                    className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-bg/60 ps-8 pe-7 text-xs text-kumi-fg placeholder:text-kumi-fg-muted ${KUMI_FOCUS_RING}`}
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      aria-label={isZh ? '清空搜索' : 'Clear search'}
                      onClick={() => setSearchQuery('')}
                      className="absolute end-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-fg"
                    >
                      <X size={12} />
                    </button>
                  ) : null}
                </div>

                <OsSelect
                  value={categoryFilter}
                  options={categoryFilterOptions}
                  onChange={(val) => {
                    if (val === 'all' || isMemoryCategory(val)) {
                      setCategoryFilter(val)
                    }
                  }}
                  ariaLabel={isZh ? '按分类筛选记忆' : 'Filter memories by category'}
                  className="w-40"
                />
              </div>
            </div>

            {/* Memory List Body */}
            <div className="mt-3.5 flex flex-col gap-3">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-xs text-kumi-fg-muted">
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                  <span>{isZh ? '正在读取分层记忆…' : 'Loading memories…'}</span>
                </div>
              ) : filteredMemories.length === 0 ? (
                <div className="rounded-kumi-md border border-dashed border-kumi-border bg-kumi-bg/40 py-10 text-center">
                  <p className="text-xs font-medium text-kumi-fg">
                    {isZh ? '没有匹配的记忆条目' : 'No matching memories'}
                  </p>
                  <p className="mt-1 text-[11.5px] text-kumi-fg-muted">
                    {isZh
                      ? '尝试调整筛选条件，或点击右上角「新增记忆」手动录入结构化知识。'
                      : 'Adjust your filters or create a new structured memory entry.'}
                  </p>
                </div>
              ) : (
                filteredMemories.map((item) => {
                  const project = item.projectId ? projectMap.get(item.projectId) : undefined
                  const agent = item.agentId ? agentMap.get(item.agentId) : undefined
                  const topic = item.topicId ? topicMap.get(item.topicId) : undefined
                  const ttlBadge = formatTtlStatus(item.expiresAt, nowMs, isZh)
                  const confirming = confirmDeleteId === item.id
                  const isDeleting = deletingId === item.id

                  return (
                    <article
                      key={item.id}
                      className={`rounded-kumi-lg border p-3.5 transition-colors ${
                        ttlBadge.expired
                          ? 'border-kumi-danger/30 bg-kumi-danger/[0.03]'
                          : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${scopeToneClass(item.scope)}`}
                          >
                            {scopeLabel(item.scope, isZh)}
                          </span>

                          {project ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg">
                              <ProjectIconBadge project={project} size="xs" />
                              <span className="max-w-[140px] truncate">{project.name}</span>
                            </span>
                          ) : item.projectId ? (
                            <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted">
                              {item.projectId}
                            </span>
                          ) : null}

                          {agent ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg">
                              <AgentAvatarBadge agent={agent} size="xs" />
                              <span className="max-w-[140px] truncate">{agent.name}</span>
                            </span>
                          ) : item.agentId ? (
                            <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted">
                              {item.agentId}
                            </span>
                          ) : null}

                          {topic ? (
                            <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] text-kumi-fg-muted">
                              # {topic.title}
                            </span>
                          ) : null}

                          <span className="rounded-full border border-kumi-border bg-kumi-bg px-2 py-0.5 text-[10.5px] text-kumi-fg-muted">
                            {categoryLabel(item.category, isZh)}
                          </span>

                          <span className="rounded-full bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-kumi-fg-muted">
                            {item.tokens} tok
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${ttlBadge.toneClass}`}
                          >
                            <Clock size={10} aria-hidden="true" />
                            <span>{ttlBadge.label}</span>
                          </span>

                          {item.consolidatedFromIds.length > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-kumi-ring/25 bg-kumi-ring/10 px-2 py-0.5 text-[10.5px] text-kumi-ring">
                              <Sparkles size={10} aria-hidden="true" />
                              <span>
                                {isZh
                                  ? `整合自 ${item.consolidatedFromIds.length} 条`
                                  : `Merged from ${item.consolidatedFromIds.length}`}
                              </span>
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className={`inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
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
                                  void handleDeleteMemory(item)
                                }}
                                className={`inline-flex h-7 items-center gap-1 rounded-kumi-sm bg-kumi-danger px-2 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
                              >
                                {isDeleting ? <Loader2 size={11} className="animate-spin" /> : null}
                                <span>{isZh ? '确认删除' : 'Confirm'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className={`inline-flex h-7 items-center rounded-kumi-sm border border-kumi-border px-1.5 text-[11px] text-kumi-fg-muted hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                              >
                                {isZh ? '取消' : 'Cancel'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-label={isZh ? `删除 ${item.title}` : `Delete ${item.title}`}
                              onClick={() => setConfirmDeleteId(item.id)}
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-danger/10 hover:text-kumi-danger ${KUMI_FOCUS_RING}`}
                            >
                              <Trash2 size={12.5} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      <h3 className="mt-2.5 text-[13px] font-semibold text-kumi-fg">
                        {item.title}
                      </h3>
                      <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-kumi-fg/85">
                        {item.content}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-kumi-border/60 pt-2 text-[11px] text-kumi-fg-muted">
                        <span className="font-mono">{item.id}</span>
                        <span>
                          {isZh ? '更新于 ' : 'Updated '}
                          {formatRelativeTime(item.updatedAt, language)}
                          {' · '}
                          {isZh ? '来源 ' : 'By '}
                          {agentMap.get(item.createdBy)?.name ?? item.createdBy}
                        </span>
                      </div>
                    </article>
                  )
                })
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Create / Edit Memory Modal */}
      <OsModal
        open={modalOpen}
        title={
          editingItem
            ? isZh
              ? '编辑分层记忆'
              : 'Edit Memory Entry'
            : isZh
              ? '新增分层记忆'
              : 'Create Memory Entry'
        }
        subtitle={
          editingItem && editingItem.projectId
            ? isZh
              ? `严格保留原项目作用域：${projectMap.get(editingItem.projectId)?.name ?? editingItem.projectId}`
              : `Preserving original project scope: ${projectMap.get(editingItem.projectId)?.name ?? editingItem.projectId}`
            : isZh
              ? '结构化写入团队、项目、Agent 或话题级白盒记忆'
              : 'Add a structured white-box memory to team, project, agent, or topic scope'
        }
        closeLabel={isZh ? '关闭' : 'Close'}
        onClose={() => {
          if (!saving) setModalOpen(false)
        }}
        maxWidth="max-w-xl"
        footer={
          <div className="flex items-center justify-end gap-2">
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
                void handleSaveMemory()
              }}
              className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3.5 text-xs font-medium hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
            >
              {saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
              <span>
                {editingItem ? (isZh ? '保存更改' : 'Save Changes') : isZh ? '创建记忆' : 'Create'}
              </span>
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-3.5">
          {formError ? (
            <div className="rounded-kumi-md border border-kumi-danger/30 bg-kumi-danger/10 px-3 py-2 text-xs text-kumi-danger">
              {formError}
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '记忆标题' : 'Title'}
            </label>
            <input
              type="text"
              value={form.title}
              onChange={(ev) => setForm((prev) => ({ ...prev, title: ev.target.value }))}
              placeholder={
                isZh ? '例如：发布门禁与安全规范' : 'e.g., Release checklist & constraints'
              }
              className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg placeholder:text-kumi-fg-muted ${KUMI_FOCUS_RING}`}
            />
          </div>

          <div>
            <span className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '作用域层级' : 'Memory Scope'}
            </span>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {SCOPE_ORDER.map((scope) => {
                const active = form.scope === scope
                return (
                  <button
                    key={scope}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        scope,
                        projectId:
                          scope === 'project'
                            ? prev.projectId || prev.originalProjectId || projects[0]?.id || ''
                            : prev.projectId,
                        agentId:
                          scope === 'agent' ? prev.agentId || agents[0]?.id || '' : prev.agentId,
                        topicId:
                          scope === 'topic' ? prev.topicId || topics[0]?.id || '' : prev.topicId
                      }))
                    }
                    className={`h-8 rounded-kumi-md border px-2 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                      active
                        ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                    }`}
                  >
                    {scopeLabel(scope, isZh)}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {form.scope === 'project' ? (
              <div>
                <span className="mb-1 block text-xs font-medium text-kumi-fg">
                  {isZh ? '绑定项目（projectId）' : 'Bound Project'}
                </span>
                <OsSelect
                  value={form.projectId}
                  options={projectOptions}
                  onChange={(val) => setForm((prev) => ({ ...prev, projectId: val }))}
                  ariaLabel={isZh ? '选择所属项目' : 'Select project'}
                  className="w-full"
                />
              </div>
            ) : null}

            {form.scope === 'agent' ? (
              <div>
                <span className="mb-1 block text-xs font-medium text-kumi-fg">
                  {isZh ? '专属 Agent' : 'Target Agent'}
                </span>
                <OsSelect
                  value={form.agentId}
                  options={agentOptions}
                  onChange={(val) => setForm((prev) => ({ ...prev, agentId: val }))}
                  ariaLabel={isZh ? '选择所属 Agent' : 'Select agent'}
                  className="w-full"
                />
              </div>
            ) : null}

            {form.scope === 'topic' ? (
              <div>
                <span className="mb-1 block text-xs font-medium text-kumi-fg">
                  {isZh ? '关联话题' : 'Target Topic'}
                </span>
                <OsSelect
                  value={form.topicId}
                  options={topicOptions}
                  onChange={(val) => setForm((prev) => ({ ...prev, topicId: val }))}
                  ariaLabel={isZh ? '选择关联话题' : 'Select topic'}
                  className="w-full"
                />
              </div>
            ) : null}

            <div>
              <span className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '记忆分类' : 'Category'}
              </span>
              <OsSelect
                value={form.category}
                options={formCategoryOptions}
                onChange={(val) => {
                  if (isMemoryCategory(val)) {
                    setForm((prev) => ({
                      ...prev,
                      category: val,
                      ttlPreset:
                        !editingItem && val === 'progress' && prev.ttlPreset === 'none'
                          ? '14d'
                          : prev.ttlPreset
                    }))
                  }
                }}
                ariaLabel={isZh ? '选择记忆分类' : 'Select category'}
                className="w-full"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-kumi-fg">
                {isZh ? 'TTL 过期策略' : 'TTL Expiration Policy'}
              </span>
              {form.category === 'progress' ? (
                <span className="text-[11px] text-kumi-warning">
                  {isZh ? '进度类记忆建议设置 7–14 天 TTL' : 'Recommended: 7–14d TTL for progress'}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {buildTtlPresetOptions(Boolean(editingItem && form.originalExpiresAt), isZh).map(
                ([preset, label]) => {
                  const active = form.ttlPreset === preset
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, ttlPreset: preset }))}
                      className={`h-7 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                        active
                          ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                          : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                      }`}
                    >
                      {label}
                    </button>
                  )
                }
              )}
            </div>
            {form.ttlPreset === 'custom' ? (
              <input
                type="text"
                value={form.customDate}
                onChange={(ev) => setForm((prev) => ({ ...prev, customDate: ev.target.value }))}
                placeholder="YYYY-MM-DD"
                className={`mt-2 h-8 w-44 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
              />
            ) : null}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-kumi-fg">
                {isZh ? '记忆正文' : 'Content'}
              </label>
              <span className="font-mono text-[11px] text-kumi-fg-muted">
                ~{estimatedFormTokens} tok
              </span>
            </div>
            <textarea
              rows={6}
              value={form.content}
              onChange={(ev) => setForm((prev) => ({ ...prev, content: ev.target.value }))}
              placeholder={
                isZh
                  ? '清晰记录事实、约束、决策或偏好条目…'
                  : 'Write concise, factual context, decisions, or preferences…'
              }
              className={`w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 text-xs leading-relaxed text-kumi-fg placeholder:text-kumi-fg-muted ${KUMI_FOCUS_RING}`}
            />
          </div>
        </div>
      </OsModal>
    </div>
  )
}

function AgentCapacityRow({
  metrics,
  profile,
  thresholdPct,
  isZh,
  busy,
  disabled,
  onConsolidate
}: {
  readonly metrics: AgentMemoryMetrics
  readonly profile: AgentProfile | undefined
  readonly thresholdPct: number
  readonly isZh: boolean
  readonly busy: boolean
  readonly disabled: boolean
  readonly onConsolidate: () => void
}): ReactNode {
  const maxScaleTokens = Math.max(metrics.budgetTokens, metrics.totalActiveTokens, 1)
  const teamWidthPct = (metrics.teamTokens / maxScaleTokens) * 100
  const projectWidthPct = (metrics.projectTokens / maxScaleTokens) * 100
  const agentWidthPct = (metrics.agentTokens / maxScaleTokens) * 100
  const thresholdMarkerPct = Math.min(
    99,
    Math.max(2, ((metrics.budgetTokens * (thresholdPct / 100)) / maxScaleTokens) * 100)
  )
  const boundProjectCount = profile ? profile.projectIds.length : metrics.loadedProjectCount

  return (
    <div className="flex flex-col gap-2 py-3 first:pt-1 last:pb-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {profile ? <AgentAvatarBadge agent={profile} size="sm" /> : null}
          <span className="text-xs font-semibold text-kumi-fg">
            {metrics.displayName || metrics.agentName}
          </span>
          <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] text-kumi-fg-muted">
            {metrics.roleKind === 'chief'
              ? isZh
                ? `大总管 · 含全部项目 (${metrics.loadedProjectCount})`
                : `Chief · All Projects (${metrics.loadedProjectCount})`
              : isZh
                ? `专职 · 绑定 ${boundProjectCount} 项目`
                : `Specialist · ${boundProjectCount} projects`}
          </span>

          {metrics.overloaded ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-kumi-danger/35 bg-kumi-danger/12 px-2 py-0.5 text-[10.5px] font-semibold text-kumi-danger">
              <AlertTriangle size={10.5} aria-hidden="true" />
              <span>{isZh ? '已超载' : 'Overloaded'}</span>
            </span>
          ) : (
            <span className="rounded-full border border-kumi-success/30 bg-kumi-success/10 px-2 py-0.5 text-[10.5px] font-medium text-kumi-success">
              {isZh ? '正常' : 'Healthy'}
            </span>
          )}

          {metrics.redundantCount > 0 ? (
            <span className="rounded-full border border-kumi-warning/30 bg-kumi-warning/10 px-2 py-0.5 text-[10.5px] text-kumi-warning">
              {isZh
                ? `${metrics.redundantCount} 冗余可合并`
                : `${metrics.redundantCount} redundant`}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="font-mono text-xs tabular-nums">
            <span
              className={`font-semibold ${
                metrics.overloaded ? 'text-kumi-danger' : 'text-kumi-fg'
              }`}
            >
              {metrics.totalActiveTokens.toLocaleString()}
            </span>
            <span className="text-kumi-fg-muted">
              {' / '}
              {metrics.budgetTokens.toLocaleString()} tok
            </span>
            <span
              className={`ms-2 font-semibold ${
                metrics.overloaded ? 'text-kumi-danger' : 'text-kumi-fg-muted'
              }`}
            >
              {metrics.utilizationPct}%
            </span>
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={onConsolidate}
            className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${KUMI_FOCUS_RING} ${
              metrics.overloaded || metrics.redundantCount > 0
                ? 'border-kumi-ring/45 bg-kumi-ring/10 text-kumi-fg hover:bg-kumi-ring/18'
                : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            {busy ? (
              <Loader2 size={11.5} className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles size={11.5} aria-hidden="true" />
            )}
            <span>{isZh ? '整理该 Agent 记忆' : 'Consolidate Agent'}</span>
          </button>
        </div>
      </div>

      {/* Stacked Horizontal Progress Bar with Threshold Marker */}
      <div className="relative h-2.5 w-full overflow-visible rounded-full bg-kumi-surface-subtle">
        <div className="flex h-full w-full overflow-hidden rounded-full">
          {metrics.teamTokens > 0 ? (
            <div
              title={`${isZh ? '团队全局' : 'Team'}: ${metrics.teamTokens} tok`}
              className="h-full bg-kumi-info transition-all duration-300"
              style={{ width: `${teamWidthPct}%` }}
            />
          ) : null}
          {metrics.projectTokens > 0 ? (
            <div
              title={`${isZh ? '项目级' : 'Project'}: ${metrics.projectTokens} tok`}
              className="h-full bg-kumi-warning transition-all duration-300"
              style={{ width: `${projectWidthPct}%` }}
            />
          ) : null}
          {metrics.agentTokens > 0 ? (
            <div
              title={`${isZh ? 'Agent 专属' : 'Agent'}: ${metrics.agentTokens} tok`}
              className="h-full bg-kumi-ring transition-all duration-300"
              style={{ width: `${agentWidthPct}%` }}
            />
          ) : null}
        </div>
        <div
          aria-hidden="true"
          title={`${thresholdPct}% ${isZh ? '超载警戒线' : 'Overload threshold'}`}
          className="pointer-events-none absolute -top-0.5 -bottom-0.5 w-0.5 bg-kumi-danger"
          style={{ insetInlineStart: `${thresholdMarkerPct}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-kumi-fg-muted">
        <span className="font-mono tabular-nums">
          {isZh
            ? `团队 ${metrics.teamTokens} · 项目 ${metrics.projectTokens} · 专属 ${metrics.agentTokens} tok（共 ${metrics.loadedMemoryCount} 条活跃记忆）`
            : `Team ${metrics.teamTokens} · Project ${metrics.projectTokens} · Agent ${metrics.agentTokens} tok (${metrics.loadedMemoryCount} active)`}
        </span>
        {metrics.expiredMemoryCount > 0 || metrics.expiringSoonCount > 0 ? (
          <span>
            {metrics.expiredMemoryCount > 0
              ? isZh
                ? `含 ${metrics.expiredMemoryCount} 条已过期`
                : `${metrics.expiredMemoryCount} expired`
              : ''}
            {metrics.expiredMemoryCount > 0 && metrics.expiringSoonCount > 0 ? ' · ' : ''}
            {metrics.expiringSoonCount > 0
              ? isZh
                ? `${metrics.expiringSoonCount} 条 48h 内到期`
                : `${metrics.expiringSoonCount} expiring <48h`
              : ''}
          </span>
        ) : null}
      </div>
    </div>
  )
}

function createEmptyForm(
  defaultProjectId: string,
  defaultAgentId: string,
  defaultTopicId: string
): MemoryFormState {
  return {
    title: '',
    scope: 'project',
    projectId: defaultProjectId,
    agentId: defaultAgentId,
    topicId: defaultTopicId,
    category: 'fact',
    content: '',
    ttlPreset: 'none',
    customDate: '',
    originalProjectId: null,
    originalExpiresAt: null
  }
}

function buildTtlPresetOptions(
  includeKeep: boolean,
  isZh: boolean
): readonly (readonly [TtlPreset, string])[] {
  const options: (readonly [TtlPreset, string])[] = []
  if (includeKeep) {
    options.push(['keep', isZh ? '保持原过期时间' : 'Keep Existing'])
  }
  options.push(
    ['none', isZh ? '永不过期' : 'No Expiry'],
    ['24h', isZh ? '24 小时' : '24h'],
    ['7d', isZh ? '7 天' : '7d'],
    ['14d', isZh ? '14 天' : '14d'],
    ['30d', isZh ? '30 天' : '30d'],
    ['custom', isZh ? '自定义日期' : 'Custom Date']
  )
  return options
}

function computeExpiresAtIso(form: MemoryFormState): string | null {
  if (form.ttlPreset === 'keep') {
    return form.originalExpiresAt
  }
  if (form.ttlPreset === 'none') {
    return null
  }
  const now = Date.now()
  if (form.ttlPreset === '24h') return new Date(now + 24 * 3_600_000).toISOString()
  if (form.ttlPreset === '3d') return new Date(now + 3 * 24 * 3_600_000).toISOString()
  if (form.ttlPreset === '7d') return new Date(now + 7 * 24 * 3_600_000).toISOString()
  if (form.ttlPreset === '14d') return new Date(now + 14 * 24 * 3_600_000).toISOString()
  if (form.ttlPreset === '30d') return new Date(now + 30 * 24 * 3_600_000).toISOString()
  const trimmed = form.customDate.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null
  const parsed = Date.parse(`${trimmed}T23:59:59.000Z`)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null
}

function isExpired(expiresAt: string | null, nowMs: number): boolean {
  if (!expiresAt) return false
  const parsed = Date.parse(expiresAt)
  return Number.isFinite(parsed) && parsed <= nowMs
}

function formatTtlStatus(
  expiresAt: string | null,
  nowMs: number,
  isZh: boolean
): { readonly expired: boolean; readonly label: string; readonly toneClass: string } {
  if (!expiresAt) {
    return {
      expired: false,
      label: isZh ? '永不过期' : 'No Expiry',
      toneClass: 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted'
    }
  }
  const ts = Date.parse(expiresAt)
  if (!Number.isFinite(ts)) {
    return {
      expired: false,
      label: isZh ? '永不过期' : 'No Expiry',
      toneClass: 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted'
    }
  }
  const remainingMs = ts - nowMs
  if (remainingMs <= 0) {
    return {
      expired: true,
      label: isZh ? '已过期' : 'Expired',
      toneClass: 'border-kumi-danger/35 bg-kumi-danger/12 text-kumi-danger'
    }
  }
  const hours = Math.max(1, Math.ceil(remainingMs / 3_600_000))
  if (hours <= 48) {
    return {
      expired: false,
      label: isZh ? `剩余 ${hours} 小时` : `${hours}h left`,
      toneClass: 'border-kumi-warning/35 bg-kumi-warning/12 text-kumi-warning'
    }
  }
  const days = Math.ceil(remainingMs / (24 * 3_600_000))
  return {
    expired: false,
    label: isZh ? `剩余 ${days} 天` : `${days}d left`,
    toneClass: 'border-kumi-info/30 bg-kumi-info/10 text-kumi-info'
  }
}

function scopeLabel(scope: MemoryScope, isZh: boolean): string {
  switch (scope) {
    case 'team':
      return isZh ? '团队全局' : 'Team'
    case 'project':
      return isZh ? '项目级' : 'Project'
    case 'agent':
      return isZh ? 'Agent 专属' : 'Agent'
    case 'topic':
      return isZh ? '话题临时' : 'Topic'
  }
}

function scopeToneClass(scope: MemoryScope): string {
  switch (scope) {
    case 'team':
      return 'border-kumi-info/30 bg-kumi-info/10 text-kumi-info'
    case 'project':
      return 'border-kumi-warning/30 bg-kumi-warning/10 text-kumi-warning'
    case 'agent':
      return 'border-kumi-ring/35 bg-kumi-ring/12 text-kumi-ring'
    case 'topic':
      return 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted'
  }
}

function categoryLabel(category: MemoryCategory, isZh: boolean): string {
  switch (category) {
    case 'fact':
      return isZh ? '事实' : 'Fact'
    case 'preference':
      return isZh ? '偏好' : 'Preference'
    case 'decision':
      return isZh ? '决策' : 'Decision'
    case 'progress':
      return isZh ? '进度' : 'Progress'
    case 'instruction':
      return isZh ? '指令' : 'Instruction'
  }
}

function isMemoryCategory(value: string): value is MemoryCategory {
  return (
    value === 'fact' ||
    value === 'preference' ||
    value === 'decision' ||
    value === 'progress' ||
    value === 'instruction'
  )
}

function estimateTokensPreview(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  let cjk = 0
  let other = 0
  for (const ch of trimmed) {
    const code = ch.codePointAt(0) ?? 0
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f)
    ) {
      cjk += 1
    } else {
      other += 1
    }
  }
  return Math.max(1, Math.ceil(cjk * 1.2 + other / 3.8))
}

function extractCleanCount(raw: unknown): number {
  if (raw !== null && typeof raw === 'object') {
    // Why: read either api.ts's removedCount or backend memoryService's deletedCount defensively.
    const rec = raw as Record<string, unknown>
    if (typeof rec.removedCount === 'number') return rec.removedCount
    if (typeof rec.deletedCount === 'number') return rec.deletedCount
  }
  return 0
}

function extractConsolidationStats(raw: unknown): {
  readonly groups: number
  readonly expiredRemoved: number
  readonly reclaimedTokens: number
} {
  if (raw !== null && typeof raw === 'object') {
    // Why: normalize both api.ts's declared fields and backend memoryService's field names safely.
    const rec = raw as Record<string, unknown>
    const groups =
      typeof rec.mergedClusters === 'number'
        ? rec.mergedClusters
        : typeof rec.consolidatedGroups === 'number'
          ? rec.consolidatedGroups
          : 0
    const expiredRemoved =
      typeof rec.removedExpiredCount === 'number'
        ? rec.removedExpiredCount
        : Array.isArray(rec.expiredDeletedIds)
          ? rec.expiredDeletedIds.length
          : 0
    const reclaimedTokens = typeof rec.reclaimedTokens === 'number' ? rec.reclaimedTokens : 0
    return { groups, expiredRemoved, reclaimedTokens }
  }
  return { groups: 0, expiredRemoved: 0, reclaimedTokens: 0 }
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message || fallback
  if (err instanceof Error && err.message) return err.message
  return fallback
}
