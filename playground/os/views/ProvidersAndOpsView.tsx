// BYOK model providers, scheduled automations, TraceViewer delegation activity, and workspace/appearance settings views.
import {
  KUMI_THEME_PRESETS,
  KUMI_THEME_PRESET_IDS,
  type KumiThemePresetId
} from '@jeryfan/kumi/themes'
import {
  TraceViewer,
  type TraceLabels,
  type TraceSpan,
  type TraceSpanKind,
  type TraceSpanStatus
} from '@jeryfan/kumi/trace-viewer'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Edit3,
  GitBranch,
  Globe,
  KeyRound,
  Loader2,
  Monitor,
  Moon,
  Palette,
  Play,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  X,
  Zap
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AccountStatusButton, useWorkspaceAuth } from '../../AuthProvider.js'
import { isValidHexColor, useStudioSettings, type OsLanguage } from '../../studioSettings.js'
import {
  ApiError,
  createProvider,
  createSchedule,
  deleteProvider,
  deleteSchedule,
  fetchRun,
  fetchRuns,
  runScheduleNow,
  testProvider,
  updateProvider,
  updateSchedule,
  updateWorkspace
} from '../api.js'
import type {
  AgentProfile,
  AgentRunRecord,
  AgentRunSpan,
  AgentRunStatus,
  AgentRunTrigger,
  Project,
  ProviderModelSpec,
  ProviderType,
  PublicProviderConfig,
  ScheduleJob,
  Topic,
  WorkspaceSettings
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

export interface ProvidersKeysViewProps {
  readonly language: OsLanguage
  readonly providers: readonly PublicProviderConfig[]
  readonly envProvidersAvailable: readonly string[]
  readonly workspace: WorkspaceSettings
  readonly onBack: () => void
  readonly onProvidersChange?: (providers: readonly PublicProviderConfig[]) => void
  readonly onWorkspaceChange?: (workspace: WorkspaceSettings) => void
}

export interface SchedulesViewProps {
  readonly language: OsLanguage
  readonly schedules: readonly ScheduleJob[]
  readonly agents: readonly AgentProfile[]
  readonly topics: readonly Topic[]
  readonly projects: readonly Project[]
  readonly onBack: () => void
  readonly onSchedulesChange?: (schedules: readonly ScheduleJob[]) => void
  readonly onOpenTopic?: (topicId: string) => void
  readonly onOpenRun?: (runId: string) => void
  readonly onOpenProviders?: () => void
}

export interface ActivityTracesViewProps {
  readonly language: OsLanguage
  readonly recentRuns: readonly AgentRunRecord[]
  readonly agents: readonly AgentProfile[]
  readonly topics: readonly Topic[]
  readonly onBack: () => void
  readonly onRunsChange?: (runs: readonly AgentRunRecord[]) => void
  readonly onOpenTopic?: (topicId: string) => void
}

export interface SettingsViewProps {
  readonly language: OsLanguage
  readonly workspace: WorkspaceSettings
  readonly onBack: () => void
  readonly onWorkspaceChange?: (workspace: WorkspaceSettings) => void
}

interface NoticeBanner {
  readonly tone: 'success' | 'warning' | 'error'
  readonly text: string
  readonly needsApiKey?: boolean
}

interface ProviderPreset {
  readonly key: string
  readonly labelZh: string
  readonly labelEn: string
  readonly name: string
  readonly providerType: ProviderType
  readonly baseUrl: string
  readonly defaultModels: readonly string[]
}

interface ProviderFormState {
  readonly name: string
  readonly providerType: ProviderType
  readonly baseUrl: string
  readonly apiKey: string
  readonly clearApiKey: boolean
  readonly modelIdsText: string
  readonly isDefault: boolean
  readonly enabled: boolean
}

interface ProviderLiveTest {
  readonly ok: boolean
  readonly latencyMs: number
  readonly message: string
}

interface ScheduleFormState {
  readonly name: string
  readonly description: string
  readonly intervalMinutes: number
  readonly cronExpr: string
  readonly targetAgentId: string
  readonly targetTopicId: string
  readonly projectId: string
  readonly prompt: string
  readonly enabled: boolean
}

const PROVIDER_DEFAULT_URLS: Readonly<Record<ProviderType, string>> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  google: 'https://generativelanguage.googleapis.com',
  mistral: 'https://api.mistral.ai',
  openrouter: 'https://openrouter.ai/api/v1',
  'openai-compatible': 'https://api.deepseek.com/v1'
}

const PROVIDER_DEFAULT_MODELS: Readonly<Record<ProviderType, readonly string[]>> = {
  openai: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
  anthropic: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
  google: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  mistral: ['mistral-large-latest'],
  openrouter: ['anthropic/claude-sonnet-4', 'openai/gpt-4o'],
  'openai-compatible': ['deepseek-chat', 'deepseek-reasoner']
}

const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    key: 'openai',
    labelZh: 'OpenAI',
    labelEn: 'OpenAI',
    name: 'OpenAI',
    providerType: 'openai',
    baseUrl: PROVIDER_DEFAULT_URLS.openai,
    defaultModels: PROVIDER_DEFAULT_MODELS.openai
  },
  {
    key: 'anthropic',
    labelZh: 'Anthropic',
    labelEn: 'Anthropic',
    name: 'Anthropic Claude',
    providerType: 'anthropic',
    baseUrl: PROVIDER_DEFAULT_URLS.anthropic,
    defaultModels: PROVIDER_DEFAULT_MODELS.anthropic
  },
  {
    key: 'google',
    labelZh: 'Google Gemini',
    labelEn: 'Google Gemini',
    name: 'Google Gemini',
    providerType: 'google',
    baseUrl: PROVIDER_DEFAULT_URLS.google,
    defaultModels: PROVIDER_DEFAULT_MODELS.google
  },
  {
    key: 'deepseek',
    labelZh: 'DeepSeek / 兼容接口',
    labelEn: 'DeepSeek / Compatible',
    name: 'DeepSeek',
    providerType: 'openai-compatible',
    baseUrl: PROVIDER_DEFAULT_URLS['openai-compatible'],
    defaultModels: PROVIDER_DEFAULT_MODELS['openai-compatible']
  },
  {
    key: 'openrouter',
    labelZh: 'OpenRouter',
    labelEn: 'OpenRouter',
    name: 'OpenRouter',
    providerType: 'openrouter',
    baseUrl: PROVIDER_DEFAULT_URLS.openrouter,
    defaultModels: PROVIDER_DEFAULT_MODELS.openrouter
  },
  {
    key: 'mistral',
    labelZh: 'Mistral',
    labelEn: 'Mistral',
    name: 'Mistral AI',
    providerType: 'mistral',
    baseUrl: PROVIDER_DEFAULT_URLS.mistral,
    defaultModels: PROVIDER_DEFAULT_MODELS.mistral
  }
]

const SCHEDULE_CADENCE_PRESETS: readonly {
  readonly minutes: number
  readonly cron: string
  readonly labelZh: string
  readonly labelEn: string
}[] = [
  { minutes: 15, cron: '*/15 * * * *', labelZh: '每 15 分钟', labelEn: 'Every 15m' },
  { minutes: 60, cron: '0 * * * *', labelZh: '每小时', labelEn: 'Hourly' },
  { minutes: 360, cron: '0 */6 * * *', labelZh: '每 6 小时', labelEn: 'Every 6h' },
  { minutes: 1440, cron: '0 9 * * *', labelZh: '每天 09:00', labelEn: 'Daily 09:00' },
  { minutes: 10080, cron: '0 10 * * 1', labelZh: '每周一 10:00', labelEn: 'Weekly Mon' }
]

const MEMORY_THRESHOLD_OPTIONS: readonly number[] = [60, 70, 80, 90]

const CUSTOM_ACCENT_SWATCHES: readonly {
  readonly hex: string
  readonly labelZh: string
  readonly labelEn: string
}[] = [
  { hex: '#262522', labelZh: '暖炭墨', labelEn: 'Charcoal Ink' },
  { hex: '#3b82f6', labelZh: '蔚蓝', labelEn: 'Azure' },
  { hex: '#4f46e5', labelZh: '靛青', labelEn: 'Indigo' },
  { hex: '#0d9488', labelZh: '青瓷', labelEn: 'Teal' },
  { hex: '#059669', labelZh: '翠绿', labelEn: 'Emerald' },
  { hex: '#d97706', labelZh: '琥珀', labelEn: 'Amber' },
  { hex: '#e11d48', labelZh: '朱红', labelEn: 'Rose' },
  { hex: '#7c3aed', labelZh: '绛紫', labelEn: 'Violet' }
]

const ZH_TRACE_LABELS: Partial<TraceLabels> = {
  region: '执行追踪瀑布图',
  toolbarLabel: '追踪筛选工具栏',
  filterGroupLabel: 'Span 筛选',
  searchPlaceholder: '搜索 Span 或工具…',
  searchLabel: '搜索 Span',
  clearSearch: '清空搜索',
  filterAll: '全部',
  filterErrors: '错误',
  filterSlow: '慢调用',
  criticalPathToggle: '关键路径',
  expandAll: '全部展开',
  collapseAll: '全部折叠',
  resetZoom: '重置缩放',
  spanColumnHeader: '执行节点 (Span)',
  timelineColumnHeader: '耗时瀑布轴',
  detailTabOverview: '概览',
  detailTabIo: '输入 / 输出',
  detailTabEvents: '事件日志',
  detailStart: '开始偏移',
  detailDuration: '总耗时',
  detailSelfTime: '自身耗时',
  detailTokens: 'Token 用量',
  detailCost: '估算费用',
  detailService: '执行者',
  detailStatus: '状态',
  detailAttributes: '元数据属性',
  detailInput: '输入参数',
  detailOutput: '输出结果',
  detailCopyPayload: '复制 JSON',
  detailCopiedPayload: '已复制',
  detailNoAttributes: '无附加属性',
  detailNoPayload: '无负载数据',
  detailNoEvents: '无事件记录',
  emptyTitle: '本次运行暂无可展示的 Span 轨迹',
  noMatchesTitle: '没有匹配的 Span',
  clearFilters: '清除筛选',
  criticalBadge: '关键路径',
  spansSummary: (count) => `${count} 个 Span`,
  errorsSummary: (count) => `${count} 错误`,
  tokensSummary: (formatted) => `${formatted} tok`,
  formatStatus: (status) => {
    switch (status) {
      case 'ok':
        return '成功'
      case 'running':
        return '运行中'
      case 'error':
        return '失败'
      case 'skipped':
        return '跳过'
    }
  },
  formatKind: (kind) => {
    switch (kind) {
      case 'agent':
        return 'Agent 回合'
      case 'llm':
        return '模型推理'
      case 'tool':
        return '工具调用'
      case 'workflow':
        return '跨话题委派'
      case 'retrieval':
        return '分层记忆'
      case 'http':
        return 'HTTP'
      case 'db':
        return '存储'
      case 'guardrail':
        return '护栏'
      case 'custom':
        return '自定义'
    }
  }
}

/* ============================================================================
 * 1. ProvidersKeysView (模型与密钥中心)
 * ========================================================================== */

export function ProvidersKeysView({
  language,
  providers,
  envProvidersAvailable,
  workspace,
  onBack,
  onProvidersChange,
  onWorkspaceChange
}: ProvidersKeysViewProps): ReactNode {
  const isZh = language === 'zh-CN'

  const [localProviders, setLocalProviders] = useState<readonly PublicProviderConfig[]>(providers)
  const [localWorkspace, setLocalWorkspace] = useState<WorkspaceSettings>(workspace)
  const [notice, setNotice] = useState<NoticeBanner | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [liveTests, setLiveTests] = useState<Readonly<Record<string, ProviderLiveTest>>>({})
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [savingRouting, setSavingRouting] = useState(false)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingProvider, setEditingProvider] = useState<PublicProviderConfig | null>(null)
  const [form, setForm] = useState<ProviderFormState>(() =>
    createProviderFormFromPreset(PROVIDER_PRESETS[0])
  )
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setLocalProviders(providers)
  }, [providers])

  useEffect(() => {
    setLocalWorkspace(workspace)
  }, [workspace])

  const readyByokProviders = useMemo(
    () => localProviders.filter((p) => p.enabled && p.hasApiKey),
    [localProviders]
  )
  const isRuntimeReady = readyByokProviders.length > 0 || envProvidersAvailable.length > 0

  const providerTypeOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: 'openai', label: 'OpenAI', description: PROVIDER_DEFAULT_URLS.openai },
      { value: 'anthropic', label: 'Anthropic', description: PROVIDER_DEFAULT_URLS.anthropic },
      { value: 'google', label: 'Google Gemini', description: PROVIDER_DEFAULT_URLS.google },
      {
        value: 'openai-compatible',
        label: isZh
          ? 'OpenAI 兼容接口 (DeepSeek / Ollama / 代理)'
          : 'OpenAI-Compatible (DeepSeek / Proxy)',
        description: PROVIDER_DEFAULT_URLS['openai-compatible']
      },
      { value: 'openrouter', label: 'OpenRouter', description: PROVIDER_DEFAULT_URLS.openrouter },
      { value: 'mistral', label: 'Mistral AI', description: PROVIDER_DEFAULT_URLS.mistral }
    ],
    [isZh]
  )

  const routingModelOptions = useMemo<readonly OsSelectOption[]>(() => {
    const opts: OsSelectOption[] = []
    const seen = new Set<string>()
    for (const p of localProviders) {
      for (const m of p.models) {
        if (seen.has(m.id)) continue
        seen.add(m.id)
        opts.push({
          value: m.id,
          label: m.name || m.id,
          description: m.id,
          badge: p.name
        })
      }
    }
    if (localWorkspace.defaultModelId && !seen.has(localWorkspace.defaultModelId)) {
      seen.add(localWorkspace.defaultModelId)
      opts.unshift({
        value: localWorkspace.defaultModelId,
        label: localWorkspace.defaultModelId,
        badge: isZh ? '当前默认' : 'Default'
      })
    }
    if (opts.length === 0) {
      for (const fallbackId of [
        'gpt-4o',
        'claude-sonnet-4-20250514',
        'gemini-2.5-flash',
        'deepseek-chat'
      ]) {
        opts.push({ value: fallbackId, label: fallbackId })
      }
    }
    return opts
  }, [localProviders, localWorkspace.defaultModelId, isZh])

  const openPresetModal = (preset?: ProviderPreset) => {
    setEditingProvider(null)
    setFormError(null)
    setForm(
      preset
        ? createProviderFormFromPreset(preset)
        : {
            name: '',
            providerType: 'openai-compatible',
            baseUrl: PROVIDER_DEFAULT_URLS['openai-compatible'],
            apiKey: '',
            clearApiKey: false,
            modelIdsText: PROVIDER_DEFAULT_MODELS['openai-compatible'].join(', '),
            isDefault: localProviders.length === 0,
            enabled: true
          }
    )
    setModalOpen(true)
  }

  const openEditModal = (prov: PublicProviderConfig) => {
    setEditingProvider(prov)
    setFormError(null)
    setForm({
      name: prov.name,
      providerType: prov.providerType,
      baseUrl: prov.baseUrl,
      apiKey: '',
      clearApiKey: false,
      modelIdsText: prov.models.map((m) => m.id).join(', '),
      isDefault: prov.isDefault,
      enabled: prov.enabled
    })
    setModalOpen(true)
  }

  const handleProviderTypeChange = (nextType: ProviderType) => {
    setForm((prev) => {
      const prevDefaultUrl = PROVIDER_DEFAULT_URLS[prev.providerType]
      const shouldReplaceUrl = !prev.baseUrl.trim() || prev.baseUrl.trim() === prevDefaultUrl
      const prevDefaultModels = PROVIDER_DEFAULT_MODELS[prev.providerType].join(', ')
      const shouldReplaceModels =
        !prev.modelIdsText.trim() || prev.modelIdsText.trim() === prevDefaultModels
      return {
        ...prev,
        providerType: nextType,
        baseUrl: shouldReplaceUrl ? PROVIDER_DEFAULT_URLS[nextType] : prev.baseUrl,
        modelIdsText: shouldReplaceModels
          ? PROVIDER_DEFAULT_MODELS[nextType].join(', ')
          : prev.modelIdsText
      }
    })
  }

  const handleSaveProvider = async () => {
    const name = form.name.trim()
    if (!name) {
      setFormError(isZh ? '请填写供应商名称。' : 'Provider name is required.')
      return
    }
    const parsedModels = parseModelSpecs(form.modelIdsText, form.providerType)
    setSaving(true)
    setFormError(null)

    try {
      if (editingProvider) {
        const updated = await updateProvider(editingProvider.id, {
          name,
          providerType: form.providerType,
          baseUrl: form.baseUrl.trim() || PROVIDER_DEFAULT_URLS[form.providerType],
          ...(form.clearApiKey
            ? { clearApiKey: true }
            : form.apiKey.trim()
              ? { apiKey: form.apiKey.trim() }
              : {}),
          models: parsedModels,
          isDefault: form.isDefault,
          enabled: form.enabled
        })
        const nextList = localProviders.map((p) => {
          if (p.id === updated.id) return updated
          return updated.isDefault && p.isDefault ? { ...p, isDefault: false } : p
        })
        setLocalProviders(nextList)
        onProvidersChange?.(nextList)
        setNotice({
          tone: 'success',
          text: isZh ? `已更新供应商「${updated.name}」。` : `Updated provider "${updated.name}".`
        })
      } else {
        const created = await createProvider({
          name,
          providerType: form.providerType,
          baseUrl: form.baseUrl.trim() || PROVIDER_DEFAULT_URLS[form.providerType],
          apiKey: form.apiKey.trim() || undefined,
          models: parsedModels,
          isDefault: form.isDefault,
          enabled: form.enabled
        })
        const nextList = [
          ...localProviders.map((p) =>
            created.isDefault && p.isDefault ? { ...p, isDefault: false } : p
          ),
          created
        ]
        setLocalProviders(nextList)
        onProvidersChange?.(nextList)
        setNotice({
          tone: 'success',
          text: isZh
            ? `已添加供应商「${created.name}」（密钥已由服务端 AES-256-GCM 加密）。`
            : `Added provider "${created.name}" (key encrypted server-side).`
        })
      }
      setModalOpen(false)
    } catch (err) {
      // Why: keep provider form open with exact server error message.
      setFormError(extractErrorText(err, isZh ? '保存供应商失败。' : 'Failed to save provider.'))
    } finally {
      setSaving(false)
    }
  }

  const handleToggleProvider = async (prov: PublicProviderConfig, enabled: boolean) => {
    setTogglingId(prov.id)
    setNotice(null)
    try {
      const updated = await updateProvider(prov.id, { enabled })
      const nextList = localProviders.map((p) => (p.id === updated.id ? updated : p))
      setLocalProviders(nextList)
      onProvidersChange?.(nextList)
    } catch (err) {
      // Why: show toggle error honestly instead of silently reverting.
      setNotice({
        tone: 'error',
        text: extractErrorText(err, isZh ? '更新供应商状态失败。' : 'Failed to toggle provider.')
      })
    } finally {
      setTogglingId(null)
    }
  }

  const handleTestProvider = async (prov: PublicProviderConfig) => {
    setTestingId(prov.id)
    setNotice(null)
    try {
      const raw = await testProvider(prov.id)
      const normalized = normalizeProviderTestResponse(raw, prov)
      setLiveTests((prev) => ({
        ...prev,
        [prov.id]: {
          ok: normalized.ok,
          latencyMs: normalized.latencyMs,
          message: normalized.message
        }
      }))
      const nextList = localProviders.map((p) =>
        p.id === normalized.provider.id ? normalized.provider : p
      )
      setLocalProviders(nextList)
      onProvidersChange?.(nextList)
      setNotice({
        tone: normalized.ok ? 'success' : 'error',
        text: normalized.ok
          ? isZh
            ? `${prov.name} 连通性测试通过（${normalized.latencyMs}ms）：${normalized.message}`
            : `${prov.name} connected (${normalized.latencyMs}ms): ${normalized.message}`
          : isZh
            ? `${prov.name} 连通性测试失败：${normalized.message}`
            : `${prov.name} connection failed: ${normalized.message}`
      })
    } catch (err) {
      // Why: surface network or provider test error honestly with exact detail.
      const msg = extractErrorText(err, isZh ? '连通性测试请求失败。' : 'Connection test failed.')
      setLiveTests((prev) => ({
        ...prev,
        [prov.id]: { ok: false, latencyMs: 0, message: msg }
      }))
      setNotice({ tone: 'error', text: `${prov.name}: ${msg}` })
    } finally {
      setTestingId(null)
    }
  }

  const handleDeleteProvider = async (prov: PublicProviderConfig) => {
    setDeletingId(prov.id)
    setNotice(null)
    try {
      await deleteProvider(prov.id)
      const nextList = localProviders.filter((p) => p.id !== prov.id)
      setLocalProviders(nextList)
      onProvidersChange?.(nextList)
      setConfirmDeleteId(null)
      setNotice({
        tone: 'success',
        text: isZh ? `已删除供应商「${prov.name}」。` : `Deleted provider "${prov.name}".`
      })
    } catch (err) {
      // Why: show deletion error honestly in inline banner.
      setNotice({
        tone: 'error',
        text: extractErrorText(err, isZh ? '删除供应商失败。' : 'Failed to delete provider.')
      })
    } finally {
      setDeletingId(null)
    }
  }

  const handleUpdateRouting = async (
    patch: Partial<Pick<WorkspaceSettings, 'autoRouteModels' | 'defaultModelId'>>
  ) => {
    setSavingRouting(true)
    setNotice(null)
    try {
      const updated = await updateWorkspace(patch)
      setLocalWorkspace(updated)
      onWorkspaceChange?.(updated)
    } catch (err) {
      // Why: report routing persistence error honestly instead of diverging UI state.
      setNotice({
        tone: 'error',
        text: extractErrorText(err, isZh ? '更新模型路由配置失败。' : 'Failed to update routing.')
      })
    } finally {
      setSavingRouting(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface text-kumi-fg">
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
              <KeyRound size={15} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
              <h1 className="truncate text-sm font-semibold text-kumi-fg">
                {isZh ? '模型与密钥中心' : 'Model Providers & API Keys'}
              </h1>
            </div>
            <p className="mt-0.5 truncate text-[11.5px] text-kumi-fg-muted">
              {isZh
                ? 'BYOK 密钥服务端 AES-256-GCM 加密存储，直连官方 pi-ai 驱动真实多 Agent 工具执行'
                : 'Encrypted BYOK API keys powering real pi-ai & pi-agent-core execution with live connectivity probes'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openPresetModal()}
          className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3 text-xs font-medium transition-opacity hover:opacity-90 ${KUMI_FOCUS_RING}`}
        >
          <Plus size={13.5} aria-hidden="true" />
          <span>{isZh ? '添加自定义供应商' : 'Add Custom Provider'}</span>
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-kumi-bg/45 px-5 py-5">
        <div className="mx-auto flex max-w-5xl flex-col gap-5">
          {/* Runtime Readiness Banner */}
          <section
            className={`flex flex-wrap items-center justify-between gap-3 rounded-kumi-lg border px-4 py-3 shadow-xs ${
              isRuntimeReady
                ? 'border-kumi-success/30 bg-kumi-success/[0.07]'
                : 'border-kumi-warning/40 bg-kumi-warning/[0.09]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {isRuntimeReady ? (
                <ShieldCheck
                  size={16}
                  className="mt-0.5 flex-shrink-0 text-kumi-success"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  size={16}
                  className="mt-0.5 flex-shrink-0 text-kumi-warning"
                  aria-hidden="true"
                />
              )}
              <div>
                <div
                  className={`text-xs font-semibold ${
                    isRuntimeReady ? 'text-kumi-success' : 'text-kumi-warning'
                  }`}
                >
                  {isRuntimeReady
                    ? isZh
                      ? '真实大模型引擎已就绪'
                      : 'Real LLM Runtime Ready'
                    : isZh
                      ? '尚未配置可用的大模型 API Key'
                      : 'No Real LLM Provider Configured Yet'}
                </div>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-kumi-fg/80">
                  {isRuntimeReady
                    ? isZh
                      ? `已启用 ${readyByokProviders.length} 个 BYOK 密钥供应商${envProvidersAvailable.length > 0 ? `，服务端环境变量亦可用：${envProvidersAvailable.join(', ')}` : ''}。明文密钥永不下发前端。`
                      : `${readyByokProviders.length} active BYOK provider(s)${envProvidersAvailable.length > 0 ? ` plus server env providers: ${envProvidersAvailable.join(', ')}` : ''}. Raw keys are never echoed to the client.`
                    : isZh
                      ? 'Kumi OS 拒绝伪造回复：请点击下方快捷预设添加 OpenAI、Anthropic、Gemini、DeepSeek 或任意兼容接口密钥。'
                      : 'Kumi OS never fabricates replies. Add an OpenAI, Anthropic, Gemini, DeepSeek, or custom compatible provider key below.'}
                </p>
              </div>
            </div>
            {envProvidersAvailable.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                {envProvidersAvailable.map((envName) => (
                  <span
                    key={envName}
                    className="rounded-full border border-kumi-success/30 bg-kumi-surface px-2 py-0.5 font-mono text-[10.5px] text-kumi-success"
                  >
                    ENV: {envName}
                  </span>
                ))}
              </div>
            ) : null}
          </section>

          {notice ? (
            <div
              role="status"
              className={`flex items-start justify-between gap-2 rounded-kumi-lg border px-3.5 py-2.5 text-xs ${
                notice.tone === 'error'
                  ? 'border-kumi-danger/30 bg-kumi-danger/10 text-kumi-danger'
                  : notice.tone === 'warning'
                    ? 'border-kumi-warning/30 bg-kumi-warning/10 text-kumi-warning'
                    : 'border-kumi-success/30 bg-kumi-success/10 text-kumi-success'
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                aria-label={isZh ? '关闭提示' : 'Dismiss'}
                onClick={() => setNotice(null)}
                className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded hover:bg-black/5"
              >
                <X size={12} />
              </button>
            </div>
          ) : null}

          {/* Quick-Add Presets */}
          <section className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-xs">
            <div className="text-xs font-semibold text-kumi-fg">
              {isZh ? '快速接入主流模型供应商' : 'Quick-Add Provider Presets'}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {PROVIDER_PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => openPresetModal(preset)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-bg/60 px-3 text-xs font-medium text-kumi-fg transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                >
                  <Plus size={12.5} className="text-kumi-ring" aria-hidden="true" />
                  <span>{isZh ? preset.labelZh : preset.labelEn}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Configured Providers List */}
          <section className="flex flex-col gap-3">
            {localProviders.length === 0 ? (
              <div className="rounded-kumi-lg border border-dashed border-kumi-border bg-kumi-surface py-10 text-center">
                <p className="text-xs font-medium text-kumi-fg">
                  {isZh ? '暂未添加自定义供应商' : 'No BYOK providers configured yet'}
                </p>
                <p className="mt-1 text-[11.5px] text-kumi-fg-muted">
                  {isZh
                    ? '选择上方任意快捷预设即可填入 API Key 并测试真实延迟。'
                    : 'Choose a preset above to save your encrypted API key and run a live connectivity probe.'}
                </p>
              </div>
            ) : (
              localProviders.map((prov) => {
                const live = liveTests[prov.id]
                const testStatus = live ? (live.ok ? 'ok' : 'error') : prov.lastTestStatus
                const testMessage = live ? live.message : prov.lastTestMessage
                const confirming = confirmDeleteId === prov.id

                return (
                  <article
                    key={prov.id}
                    className={`rounded-kumi-lg border bg-kumi-surface p-4 shadow-xs transition-colors ${
                      prov.enabled ? 'border-kumi-border' : 'border-kumi-border/70 opacity-75'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[13.5px] font-semibold text-kumi-fg">{prov.name}</h2>
                          <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted">
                            {prov.providerType}
                          </span>
                          {prov.isDefault ? (
                            <span className="rounded-full border border-kumi-ring/35 bg-kumi-ring/12 px-2 py-0.5 text-[10.5px] font-medium text-kumi-ring">
                              {isZh ? '默认' : 'Default'}
                            </span>
                          ) : null}
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                              prov.hasApiKey
                                ? 'border-kumi-success/30 bg-kumi-success/10 text-kumi-success'
                                : 'border-kumi-warning/35 bg-kumi-warning/10 text-kumi-warning'
                            }`}
                          >
                            {prov.hasApiKey
                              ? isZh
                                ? '已配置密钥'
                                : 'Key Configured'
                              : isZh
                                ? '未填密钥'
                                : 'Missing Key'}
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-kumi-fg-muted">
                          <span className="font-mono">{prov.baseUrl}</span>
                          {prov.maskedKey ? (
                            <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-kumi-fg">
                              {prov.maskedKey}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-shrink-0 flex-wrap items-center gap-2">
                        <OsToggleSwitch
                          checked={prov.enabled}
                          disabled={togglingId === prov.id}
                          onChange={(next) => {
                            void handleToggleProvider(prov, next)
                          }}
                          ariaLabel={isZh ? `启用供应商 ${prov.name}` : `Enable ${prov.name}`}
                        />

                        <button
                          type="button"
                          disabled={testingId === prov.id}
                          onClick={() => {
                            void handleTestProvider(prov)
                          }}
                          className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
                        >
                          {testingId === prov.id ? (
                            <Loader2 size={11.5} className="animate-spin" aria-hidden="true" />
                          ) : (
                            <Plug size={11.5} aria-hidden="true" />
                          )}
                          <span>{isZh ? '测试连通性' : 'Test Connection'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditModal(prov)}
                          className={`inline-flex h-7 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                        >
                          <Edit3 size={11.5} aria-hidden="true" />
                          <span>{isZh ? '编辑' : 'Edit'}</span>
                        </button>

                        {confirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === prov.id}
                              onClick={() => {
                                void handleDeleteProvider(prov)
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
                            aria-label={isZh ? `删除供应商 ${prov.name}` : `Delete ${prov.name}`}
                            onClick={() => setConfirmDeleteId(prov.id)}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger ${KUMI_FOCUS_RING}`}
                          >
                            <Trash2 size={12.5} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Model Chips */}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {prov.models.map((m) => (
                        <span
                          key={m.id}
                          className="inline-flex items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-bg/70 px-2 py-0.5 font-mono text-[10.5px] text-kumi-fg"
                        >
                          <span>{m.id}</span>
                          {m.reasoning ? (
                            <Sparkles size={10} className="text-kumi-ring" aria-hidden="true" />
                          ) : null}
                        </span>
                      ))}
                    </div>

                    {/* Last Connectivity Test Status */}
                    {testStatus || testMessage ? (
                      <div
                        className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-kumi-md border px-2.5 py-1.5 text-[11px] ${
                          testStatus === 'ok'
                            ? 'border-kumi-success/25 bg-kumi-success/[0.06] text-kumi-success'
                            : 'border-kumi-danger/25 bg-kumi-danger/[0.06] text-kumi-danger'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          {testStatus === 'ok' ? (
                            <CheckCircle2 size={12.5} aria-hidden="true" />
                          ) : (
                            <AlertTriangle size={12.5} aria-hidden="true" />
                          )}
                          <span>{testMessage}</span>
                          {live && live.latencyMs > 0 ? (
                            <span className="rounded bg-black/5 px-1.5 py-0.2 font-mono font-semibold">
                              {live.latencyMs}ms
                            </span>
                          ) : null}
                        </div>
                        {prov.lastTestedAt ? (
                          <span className="text-[10.5px] opacity-80">
                            {formatRelativeTime(prov.lastTestedAt, language)}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                )
              })
            )}
          </section>

          {/* Workspace AUTO Model Routing Card */}
          <section className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Cpu size={14} className="text-kumi-ring" aria-hidden="true" />
                  <h2 className="text-xs font-semibold text-kumi-fg">
                    {isZh ? '工作区 AUTO 模型路由策略' : 'Workspace AUTO Model Routing'}
                  </h2>
                </div>
                <p className="mt-1 text-[11.5px] text-kumi-fg-muted">
                  {isZh
                    ? '当话题或 Agent 选择 AUTO 时，系统按默认模型与已启用的默认供应商自动解析最优推理模型。'
                    : 'When a topic or agent uses AUTO, Kumi OS routes turns to your default model across enabled providers.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-kumi-fg-muted">
                  {isZh ? '启用智能路由' : 'Auto-route'}
                </span>
                <OsToggleSwitch
                  checked={localWorkspace.autoRouteModels}
                  disabled={savingRouting}
                  onChange={(next) => {
                    void handleUpdateRouting({ autoRouteModels: next })
                  }}
                  ariaLabel={isZh ? '启用 AUTO 模型路由' : 'Enable AUTO model routing'}
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-kumi-border/75 pt-3">
              <span className="text-xs font-medium text-kumi-fg">
                {isZh ? '全局默认模型' : 'Default Model'}
              </span>
              <OsSelect
                value={localWorkspace.defaultModelId}
                options={routingModelOptions}
                onChange={(val) => {
                  void handleUpdateRouting({ defaultModelId: val })
                }}
                ariaLabel={isZh ? '选择工作区默认模型' : 'Select workspace default model'}
                className="w-64"
              />
              {savingRouting ? (
                <Loader2 size={13} className="animate-spin text-kumi-fg-muted" aria-hidden="true" />
              ) : null}
            </div>
          </section>
        </div>
      </div>

      {/* Create / Edit Provider Modal */}
      <OsModal
        open={modalOpen}
        title={
          editingProvider
            ? isZh
              ? `编辑供应商 · ${editingProvider.name}`
              : `Edit Provider · ${editingProvider.name}`
            : isZh
              ? '添加模型供应商'
              : 'Add Model Provider'
        }
        subtitle={
          isZh
            ? 'API Key 仅单向加密入库，编辑时若留空将保留已保存密钥'
            : 'API keys are encrypted one-way on the server; leave blank while editing to keep the saved key'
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
                void handleSaveProvider()
              }}
              className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3.5 text-xs font-medium hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
            >
              {saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
              <span>
                {editingProvider ? (isZh ? '保存配置' : 'Save') : isZh ? '添加供应商' : 'Add'}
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '供应商名称' : 'Provider Name'}
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(ev) => setForm((prev) => ({ ...prev, name: ev.target.value }))}
                placeholder="OpenAI / DeepSeek / Ollama"
                className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
              />
            </div>

            <div>
              <span className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '接口协议类型' : 'Provider Type'}
              </span>
              <OsSelect
                value={form.providerType}
                options={providerTypeOptions}
                onChange={(val) => {
                  if (isProviderType(val)) {
                    handleProviderTypeChange(val)
                  }
                }}
                ariaLabel={isZh ? '选择供应商协议类型' : 'Select provider type'}
                className="w-full"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? 'Base URL（支持中转代理 / DeepSeek / Ollama）' : 'Base URL'}
            </label>
            <input
              type="text"
              value={form.baseUrl}
              onChange={(ev) => setForm((prev) => ({ ...prev, baseUrl: ev.target.value }))}
              placeholder={PROVIDER_DEFAULT_URLS[form.providerType]}
              className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-kumi-fg">API Key</label>
              {editingProvider?.hasApiKey ? (
                <div className="flex items-center gap-2">
                  <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted">
                    {form.clearApiKey
                      ? isZh
                        ? '保存后将清除密钥'
                        : 'Key will be cleared'
                      : (editingProvider.maskedKey ?? '••••')}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        clearApiKey: !prev.clearApiKey,
                        apiKey: ''
                      }))
                    }
                    className="text-[11px] font-medium text-kumi-danger hover:underline"
                  >
                    {form.clearApiKey
                      ? isZh
                        ? '撤销清除'
                        : 'Undo Clear'
                      : isZh
                        ? '清除密钥'
                        : 'Clear Key'}
                  </button>
                </div>
              ) : null}
            </div>
            <input
              type="password"
              autoComplete="new-password"
              disabled={form.clearApiKey}
              value={form.apiKey}
              onChange={(ev) =>
                setForm((prev) => ({ ...prev, apiKey: ev.target.value, clearApiKey: false }))
              }
              placeholder={
                editingProvider?.hasApiKey
                  ? isZh
                    ? '输入新密钥以覆盖（留空保持原密钥不变）'
                    : 'Enter a new key to replace (leave empty to keep existing)'
                  : 'sk-...'
              }
              className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-xs text-kumi-fg disabled:opacity-50 ${KUMI_FOCUS_RING}`}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh
                ? '模型 ID 列表（英文逗号或换行分隔）'
                : 'Model IDs (comma or newline separated)'}
            </label>
            <textarea
              rows={3}
              value={form.modelIdsText}
              onChange={(ev) => setForm((prev) => ({ ...prev, modelIdsText: ev.target.value }))}
              placeholder="gpt-4o, gpt-4o-mini, o3-mini"
              className={`w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 font-mono text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <div className="flex items-center gap-2">
              <OsToggleSwitch
                checked={form.isDefault}
                onChange={(next) => setForm((prev) => ({ ...prev, isDefault: next }))}
                ariaLabel={isZh ? '设为默认供应商' : 'Set as default provider'}
              />
              <span className="text-xs text-kumi-fg">
                {isZh ? '设为默认供应商' : 'Set as default'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <OsToggleSwitch
                checked={form.enabled}
                onChange={(next) => setForm((prev) => ({ ...prev, enabled: next }))}
                ariaLabel={isZh ? '启用此供应商' : 'Enable provider'}
              />
              <span className="text-xs text-kumi-fg">{isZh ? '启用' : 'Enabled'}</span>
            </div>
          </div>
        </div>
      </OsModal>
    </div>
  )
}

/* ============================================================================
 * 2. SchedulesView (定时任务与自动驾驶)
 * ========================================================================== */

export function SchedulesView({
  language,
  schedules,
  agents,
  topics,
  projects,
  onBack,
  onSchedulesChange,
  onOpenTopic,
  onOpenRun,
  onOpenProviders
}: SchedulesViewProps): ReactNode {
  const isZh = language === 'zh-CN'

  const [localSchedules, setLocalSchedules] = useState<readonly ScheduleJob[]>(schedules)
  const [notice, setNotice] = useState<NoticeBanner | null>(null)
  const [runningId, setRunningId] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingJob, setEditingJob] = useState<ScheduleJob | null>(null)
  const [form, setForm] = useState<ScheduleFormState>(() =>
    createEmptyScheduleForm(agents[0]?.id ?? '', topics[0]?.id ?? '')
  )
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setLocalSchedules(schedules)
  }, [schedules])

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents])
  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics])
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  const agentOptions = useMemo<readonly OsSelectOption[]>(
    () => agents.map((a) => ({ value: a.id, label: a.displayName || a.name, badge: a.roleKind })),
    [agents]
  )
  const topicOptions = useMemo<readonly OsSelectOption[]>(
    () => topics.map((t) => ({ value: t.id, label: `# ${t.title}` })),
    [topics]
  )
  const projectOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: '', label: isZh ? '不限定项目' : 'No Project Binding' },
      ...projects.map((p) => ({ value: p.id, label: p.name }))
    ],
    [projects, isZh]
  )

  const openCreateModal = () => {
    setEditingJob(null)
    setFormError(null)
    setForm(createEmptyScheduleForm(agents[0]?.id ?? '', topics[0]?.id ?? ''))
    setModalOpen(true)
  }

  const openEditModal = (job: ScheduleJob) => {
    setEditingJob(job)
    setFormError(null)
    setForm({
      name: job.name,
      description: job.description,
      intervalMinutes: job.intervalMinutes,
      cronExpr: job.cronExpr,
      targetAgentId: job.targetAgentId,
      targetTopicId: job.targetTopicId,
      projectId: job.projectId ?? '',
      prompt: job.prompt,
      enabled: job.enabled
    })
    setModalOpen(true)
  }

  const handleToggleEnabled = async (job: ScheduleJob, nextEnabled: boolean) => {
    setTogglingId(job.id)
    setNotice(null)
    try {
      const updated = await updateSchedule(job.id, { enabled: nextEnabled })
      const nextList = localSchedules.map((j) => (j.id === updated.id ? updated : j))
      setLocalSchedules(nextList)
      onSchedulesChange?.(nextList)
    } catch (err) {
      // Why: surface schedule toggle errors honestly to the user.
      setNotice({
        tone: 'error',
        text: extractErrorText(err, isZh ? '更新定时任务开关失败。' : 'Failed to update schedule.')
      })
    } finally {
      setTogglingId(null)
    }
  }

  const handleRunNow = async (job: ScheduleJob) => {
    setRunningId(job.id)
    setNotice(null)
    try {
      const res = await runScheduleNow(job.id)
      const nextList = localSchedules.map((j) => (j.id === res.schedule.id ? res.schedule : j))
      setLocalSchedules(nextList)
      onSchedulesChange?.(nextList)
      if (res.error) {
        setNotice({
          tone: 'error',
          text: `${job.name}: ${res.error}`
        })
      } else {
        setNotice({
          tone: 'success',
          text: isZh
            ? `定时任务「${job.name}」执行完成（${res.run ? `${res.run.totalTokens} tokens · ${formatDurationMs(res.run.durationMs)}` : '已写入目标话题'}）。`
            : `Schedule "${job.name}" completed${res.run ? ` (${res.run.totalTokens} tokens · ${formatDurationMs(res.run.durationMs)})` : ''}.`
        })
      }
    } catch (err) {
      // Why: honestly detect NEEDS_API_KEY and guide the user directly to Provider settings.
      const isNeedsKey = err instanceof ApiError && err.code === 'NEEDS_API_KEY'
      setNotice({
        tone: isNeedsKey ? 'warning' : 'error',
        needsApiKey: isNeedsKey,
        text: extractErrorText(
          err,
          isZh ? '触发定时任务失败，请检查模型密钥配置。' : 'Failed to execute schedule.'
        )
      })
    } finally {
      setRunningId(null)
    }
  }

  const handleSave = async () => {
    const name = form.name.trim()
    const prompt = form.prompt.trim()
    if (!name || !prompt) {
      setFormError(
        isZh ? '请填写任务名称与执行提示词。' : 'Name and execution prompt are required.'
      )
      return
    }
    if (!form.targetAgentId || !form.targetTopicId) {
      setFormError(
        isZh ? '请选择目标 Agent 与目标话题。' : 'Select both target agent and target topic.'
      )
      return
    }

    setSaving(true)
    setFormError(null)
    const payload = {
      name,
      description: form.description.trim(),
      intervalMinutes: Math.max(1, Math.floor(form.intervalMinutes || 60)),
      cronExpr:
        form.cronExpr.trim() || `*/${Math.max(1, Math.floor(form.intervalMinutes || 60))} * * * *`,
      targetAgentId: form.targetAgentId,
      targetTopicId: form.targetTopicId,
      projectId: form.projectId || null,
      prompt,
      enabled: form.enabled
    }

    try {
      if (editingJob) {
        const updated = await updateSchedule(editingJob.id, payload)
        const nextList = localSchedules.map((j) => (j.id === updated.id ? updated : j))
        setLocalSchedules(nextList)
        onSchedulesChange?.(nextList)
        setNotice({
          tone: 'success',
          text: isZh ? `已更新定时任务「${updated.name}」。` : `Updated schedule "${updated.name}".`
        })
      } else {
        const created = await createSchedule(payload)
        const nextList = [created, ...localSchedules]
        setLocalSchedules(nextList)
        onSchedulesChange?.(nextList)
        setNotice({
          tone: 'success',
          text: isZh ? `已创建定时任务「${created.name}」。` : `Created schedule "${created.name}".`
        })
      }
      setModalOpen(false)
    } catch (err) {
      // Why: keep modal open with validation/API failure message.
      setFormError(extractErrorText(err, isZh ? '保存定时任务失败。' : 'Failed to save schedule.'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (job: ScheduleJob) => {
    setDeletingId(job.id)
    setNotice(null)
    try {
      await deleteSchedule(job.id)
      const nextList = localSchedules.filter((j) => j.id !== job.id)
      setLocalSchedules(nextList)
      onSchedulesChange?.(nextList)
      setConfirmDeleteId(null)
      setNotice({
        tone: 'success',
        text: isZh ? `已删除定时任务「${job.name}」。` : `Deleted schedule "${job.name}".`
      })
    } catch (err) {
      // Why: report deletion error inline instead of silently ignoring.
      setNotice({
        tone: 'error',
        text: extractErrorText(err, isZh ? '删除定时任务失败。' : 'Failed to delete schedule.')
      })
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface text-kumi-fg">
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
              <Clock size={15} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
              <h1 className="truncate text-sm font-semibold text-kumi-fg">
                {isZh ? '定时任务与自动驾驶' : 'Scheduled Automations'}
              </h1>
            </div>
            <p className="mt-0.5 truncate text-[11.5px] text-kumi-fg-muted">
              {isZh
                ? '服务端真实 60s 轮询调度器，按周期唤醒指定 Agent 向话题投递巡检与周报'
                : 'Real server-side scheduler waking specialist agents on cadence to post digests & audits into topics'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3 text-xs font-medium transition-opacity hover:opacity-90 ${KUMI_FOCUS_RING}`}
        >
          <Plus size={13.5} aria-hidden="true" />
          <span>{isZh ? '新建定时任务' : 'New Schedule'}</span>
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-kumi-bg/45 px-5 py-5">
        <div className="mx-auto flex max-w-5xl flex-col gap-4">
          {notice ? (
            <div
              role="status"
              className={`flex flex-wrap items-center justify-between gap-2 rounded-kumi-lg border px-3.5 py-2.5 text-xs ${
                notice.tone === 'error'
                  ? 'border-kumi-danger/30 bg-kumi-danger/10 text-kumi-danger'
                  : notice.tone === 'warning'
                    ? 'border-kumi-warning/35 bg-kumi-warning/10 text-kumi-warning'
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
              <div className="flex items-center gap-2">
                {notice.needsApiKey && onOpenProviders ? (
                  <button
                    type="button"
                    onClick={onOpenProviders}
                    className={`rounded-kumi-sm border border-current/35 bg-kumi-surface px-2.5 py-1 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                  >
                    {isZh ? '去配置模型与密钥' : 'Configure API Keys'}
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label={isZh ? '关闭提示' : 'Dismiss'}
                  onClick={() => setNotice(null)}
                  className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-black/5"
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          ) : null}

          {localSchedules.length === 0 ? (
            <div className="rounded-kumi-lg border border-dashed border-kumi-border bg-kumi-surface py-12 text-center">
              <p className="text-xs font-medium text-kumi-fg">
                {isZh ? '暂无定时自动化任务' : 'No scheduled jobs yet'}
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className={`bg-kumi-accent text-kumi-accent-fg mt-3 inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3 text-xs font-medium hover:opacity-90 ${KUMI_FOCUS_RING}`}
              >
                <Plus size={13} aria-hidden="true" />
                <span>{isZh ? '新建定时任务' : 'Create Schedule'}</span>
              </button>
            </div>
          ) : (
            localSchedules.map((job) => {
              const targetAgent = agentMap.get(job.targetAgentId)
              const targetTopic = topicMap.get(job.targetTopicId)
              const project = job.projectId ? projectMap.get(job.projectId) : undefined
              const statusBadge = scheduleStatusMeta(job.lastStatus, isZh)
              const confirming = confirmDeleteId === job.id

              return (
                <article
                  key={job.id}
                  className={`rounded-kumi-lg border bg-kumi-surface p-4 shadow-xs transition-colors ${
                    job.enabled ? 'border-kumi-border' : 'border-kumi-border/70 opacity-75'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[13.5px] font-semibold text-kumi-fg">{job.name}</h2>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${statusBadge.toneClass}`}
                        >
                          {statusBadge.label}
                        </span>
                        <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted">
                          {job.cronExpr} · {formatIntervalLabel(job.intervalMinutes, isZh)}
                        </span>
                      </div>
                      {job.description ? (
                        <p className="mt-1 text-xs text-kumi-fg-muted">{job.description}</p>
                      ) : null}
                    </div>

                    <div className="flex flex-shrink-0 flex-wrap items-center gap-2">
                      <OsToggleSwitch
                        checked={job.enabled}
                        disabled={togglingId === job.id}
                        onChange={(next) => {
                          void handleToggleEnabled(job, next)
                        }}
                        ariaLabel={
                          isZh ? `启停定时任务 ${job.name}` : `Toggle schedule ${job.name}`
                        }
                      />

                      <button
                        type="button"
                        disabled={runningId === job.id}
                        onClick={() => {
                          void handleRunNow(job)
                        }}
                        className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring/40 bg-kumi-ring/10 px-2.5 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/18 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
                      >
                        {runningId === job.id ? (
                          <Loader2 size={11.5} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Play size={11.5} aria-hidden="true" />
                        )}
                        <span>{isZh ? '立即运行' : 'Run Now'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(job)}
                        className={`inline-flex h-7 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                      >
                        <Edit3 size={11.5} aria-hidden="true" />
                        <span>{isZh ? '编辑' : 'Edit'}</span>
                      </button>

                      {confirming ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingId === job.id}
                            onClick={() => {
                              void handleDelete(job)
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
                          aria-label={isZh ? `删除定时任务 ${job.name}` : `Delete ${job.name}`}
                          onClick={() => setConfirmDeleteId(job.id)}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger ${KUMI_FOCUS_RING}`}
                        >
                          <Trash2 size={12.5} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Target Badges */}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {targetAgent ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[11px] text-kumi-fg">
                        <AgentAvatarBadge agent={targetAgent} size="xs" />
                        <span>{targetAgent.displayName || targetAgent.name}</span>
                      </span>
                    ) : null}

                    {targetTopic ? (
                      onOpenTopic ? (
                        <button
                          type="button"
                          onClick={() => onOpenTopic(targetTopic.id)}
                          className={`rounded-full border border-kumi-border bg-kumi-surface-subtle px-2.5 py-0.5 text-[11px] text-kumi-fg hover:border-kumi-ring/50 hover:text-kumi-ring ${KUMI_FOCUS_RING}`}
                        >
                          # {targetTopic.title}
                        </button>
                      ) : (
                        <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2.5 py-0.5 text-[11px] text-kumi-fg">
                          # {targetTopic.title}
                        </span>
                      )
                    ) : null}

                    {project ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-kumi-border bg-kumi-bg px-2 py-0.5 text-[11px] text-kumi-fg-muted">
                        <ProjectIconBadge project={project} size="xs" />
                        <span>{project.name}</span>
                      </span>
                    ) : null}
                  </div>

                  <p className="mt-2.5 rounded-kumi-md border border-kumi-border/75 bg-kumi-bg/60 p-2.5 text-xs leading-relaxed text-kumi-fg/85">
                    {job.prompt}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-kumi-border/60 pt-2 text-[11px] text-kumi-fg-muted">
                    <div className="flex flex-wrap items-center gap-3">
                      <span>
                        {isZh ? '上次运行：' : 'Last run: '}
                        {job.lastRunAt
                          ? formatRelativeTime(job.lastRunAt, language)
                          : isZh
                            ? '尚未运行'
                            : 'Never'}
                      </span>
                      <span>
                        {isZh ? '下次计划：' : 'Next run: '}
                        {job.enabled
                          ? formatFutureRelativeTime(job.nextRunAt, isZh)
                          : isZh
                            ? '已暂停'
                            : 'Paused'}
                      </span>
                    </div>
                    {job.lastRunId && onOpenRun ? (
                      <button
                        type="button"
                        onClick={() => onOpenRun(job.lastRunId ?? '')}
                        className="text-kumi-ring hover:underline"
                      >
                        {isZh ? '查看最近执行追踪 →' : 'Inspect Last Trace →'}
                      </button>
                    ) : null}
                  </div>
                </article>
              )
            })
          )}
        </div>
      </div>

      {/* Create / Edit Schedule Modal */}
      <OsModal
        open={modalOpen}
        title={
          editingJob
            ? isZh
              ? `编辑定时任务 · ${editingJob.name}`
              : `Edit Schedule · ${editingJob.name}`
            : isZh
              ? '新建定时任务'
              : 'Create Scheduled Automation'
        }
        subtitle={
          isZh
            ? '设置执行周期、唤醒专家与目标话题，服务端将自动按计划触发真实 Agent 回合'
            : 'Configure cadence, target specialist, and topic for automated pi-agent-core turns'
        }
        onClose={() => {
          if (!saving) setModalOpen(false)
        }}
        maxWidth="max-w-xl"
      >
        <div className="flex flex-col gap-3.5">
          {formError ? (
            <div className="rounded-kumi-md border border-kumi-danger/30 bg-kumi-danger/10 px-3 py-2 text-xs text-kumi-danger">
              {formError}
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '任务名称' : 'Schedule Name'}
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(ev) => setForm((prev) => ({ ...prev, name: ev.target.value }))}
              placeholder={isZh ? '例如：每日记忆健康巡检' : 'e.g., Daily Memory Health Audit'}
              className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '任务描述（可选）' : 'Description (Optional)'}
            </label>
            <input
              type="text"
              value={form.description}
              onChange={(ev) => setForm((prev) => ({ ...prev, description: ev.target.value }))}
              placeholder={
                isZh ? '简要说明自动巡检目标与产出物' : 'Short summary of this automated workflow'
              }
              className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-kumi-fg">
              {isZh ? '执行频率预设' : 'Cadence Presets'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {SCHEDULE_CADENCE_PRESETS.map((preset) => {
                const active = form.intervalMinutes === preset.minutes
                return (
                  <button
                    key={preset.minutes}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        intervalMinutes: preset.minutes,
                        cronExpr: preset.cron
                      }))
                    }
                    className={`h-7 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                      active
                        ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                    }`}
                  >
                    {isZh ? preset.labelZh : preset.labelEn}
                  </button>
                )
              })}
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-kumi-fg-muted">
                  {isZh ? '间隔（分钟）' : 'Interval (Minutes)'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={43200}
                  value={form.intervalMinutes}
                  onChange={(ev) => {
                    const parsed = Number.parseInt(ev.target.value, 10)
                    setForm((prev) => ({
                      ...prev,
                      intervalMinutes: Number.isFinite(parsed) && parsed > 0 ? parsed : 60
                    }))
                  }}
                  className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-kumi-fg-muted">
                  {isZh ? 'Cron 表达式标签' : 'Cron Expression'}
                </label>
                <input
                  type="text"
                  value={form.cronExpr}
                  onChange={(ev) => setForm((prev) => ({ ...prev, cronExpr: ev.target.value }))}
                  placeholder="0 9 * * *"
                  className={`h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <span className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '执行 Agent' : 'Target Agent'}
              </span>
              <OsSelect
                value={form.targetAgentId}
                options={agentOptions}
                onChange={(val) => setForm((prev) => ({ ...prev, targetAgentId: val }))}
                ariaLabel={isZh ? '选择执行 Agent' : 'Select target agent'}
                className="w-full"
              />
            </div>

            <div>
              <span className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '投递话题' : 'Target Topic'}
              </span>
              <OsSelect
                value={form.targetTopicId}
                options={topicOptions}
                onChange={(val) => setForm((prev) => ({ ...prev, targetTopicId: val }))}
                ariaLabel={isZh ? '选择目标话题' : 'Select target topic'}
                className="w-full"
              />
            </div>

            <div>
              <span className="mb-1 block text-xs font-medium text-kumi-fg">
                {isZh ? '关联项目' : 'Project'}
              </span>
              <OsSelect
                value={form.projectId}
                options={projectOptions}
                onChange={(val) => setForm((prev) => ({ ...prev, projectId: val }))}
                ariaLabel={isZh ? '选择关联项目' : 'Select project'}
                className="w-full"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '触发提示词' : 'Execution Prompt'}
            </label>
            <textarea
              rows={4}
              value={form.prompt}
              onChange={(ev) => setForm((prev) => ({ ...prev, prompt: ev.target.value }))}
              placeholder={
                isZh
                  ? '描述定时唤醒后 Agent 需调用的工具与输出结构…'
                  : 'Describe the tools and report format the agent should run on each tick…'
              }
              className={`w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 text-xs leading-relaxed text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          </div>

          <div className="flex items-center justify-between border-t border-kumi-border pt-3">
            <div className="flex items-center gap-2">
              <OsToggleSwitch
                checked={form.enabled}
                onChange={(next) => setForm((prev) => ({ ...prev, enabled: next }))}
                ariaLabel={isZh ? '启用定时任务' : 'Enable schedule'}
              />
              <span className="text-xs text-kumi-fg">{isZh ? '启用调度' : 'Enabled'}</span>
            </div>

            <div className="flex items-center gap-2">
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
                  void handleSave()
                }}
                className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-3.5 text-xs font-medium hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
              >
                {saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
                <span>
                  {editingJob ? (isZh ? '保存任务' : 'Save') : isZh ? '创建任务' : 'Create'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </OsModal>
    </div>
  )
}

/* ============================================================================
 * 3. ActivityTracesView (委派拓扑与运行追踪)
 * ========================================================================== */

export function ActivityTracesView({
  language,
  recentRuns,
  agents,
  topics,
  onBack,
  onRunsChange,
  onOpenTopic
}: ActivityTracesViewProps): ReactNode {
  const isZh = language === 'zh-CN'

  const [runs, setRuns] = useState<readonly AgentRunRecord[]>(recentRuns)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(recentRuns[0]?.id ?? null)
  const [detailedRun, setDetailedRun] = useState<AgentRunRecord | null>(null)
  const [triggerFilter, setTriggerFilter] = useState<'all' | AgentRunTrigger>('all')
  const [refreshing, setRefreshing] = useState(false)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  useEffect(() => {
    setRuns(recentRuns)
    if (!selectedRunId && recentRuns[0]) {
      setSelectedRunId(recentRuns[0].id)
    }
  }, [recentRuns, selectedRunId])

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents])
  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics])

  const refreshRuns = useCallback(async () => {
    setRefreshing(true)
    setErrorText(null)
    try {
      const res = await fetchRuns()
      setRuns(res.items)
      onRunsChange?.(res.items)
      if (res.items.length > 0 && !res.items.some((r) => r.id === selectedRunId)) {
        setSelectedRunId(res.items[0]?.id ?? null)
      }
    } catch (err) {
      // Why: display run-fetch errors inline without clearing previously loaded history.
      setErrorText(extractErrorText(err, isZh ? '刷新运行轨迹失败。' : 'Failed to refresh runs.'))
    } finally {
      setRefreshing(false)
    }
  }, [isZh, onRunsChange, selectedRunId])

  const filteredRuns = useMemo(() => {
    if (triggerFilter === 'all') return runs
    return runs.filter((r) => r.trigger === triggerFilter)
  }, [runs, triggerFilter])

  const activeRunFromList = useMemo(
    () =>
      filteredRuns.find((r) => r.id === selectedRunId) ??
      runs.find((r) => r.id === selectedRunId) ??
      filteredRuns[0] ??
      null,
    [filteredRuns, runs, selectedRunId]
  )

  useEffect(() => {
    const targetId = activeRunFromList?.id
    if (!targetId) {
      setDetailedRun(null)
      return
    }
    let cancelled = false
    setLoadingDetail(true)
    void fetchRun(targetId)
      .then((full) => {
        if (!cancelled) setDetailedRun(full)
      })
      .catch(() => {
        // Why: fall back to the list record if individual run fetch fails transiently.
        if (!cancelled) setDetailedRun(activeRunFromList)
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeRunFromList])

  const inspectedRun =
    detailedRun && activeRunFromList && detailedRun.id === activeRunFromList.id
      ? detailedRun
      : activeRunFromList

  const traceSpans = useMemo<readonly TraceSpan[]>(() => {
    if (!inspectedRun) return []
    return mapRunToTraceSpans(inspectedRun)
  }, [inspectedRun])

  const summaryStats = useMemo(() => {
    let delegations = 0
    let totalTokens = 0
    let totalCost = 0
    for (const run of runs) {
      if (run.trigger === 'delegation' || run.parentRunId) delegations += 1
      totalTokens += run.totalTokens
      totalCost += run.costUsd
    }
    return { delegations, totalTokens, totalCost }
  }, [runs])

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface text-kumi-fg">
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
              <Zap size={15} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
              <h1 className="truncate text-sm font-semibold text-kumi-fg">
                {isZh ? '委派拓扑与运行追踪' : 'Delegation Topology & Execution Traces'}
              </h1>
            </div>
            <p className="mt-0.5 truncate text-[11.5px] text-kumi-fg-muted">
              {isZh
                ? '全链路观测多 Agent 对话、跨话题委派、工具调用与记忆检索 Span 耗时与输入输出'
                : 'Inspect live multi-agent runs, cross-topic delegations, tool spans, and I/O payloads with TraceViewer'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={refreshing}
          onClick={() => {
            void refreshRuns()
          }}
          className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
        >
          <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
          <span>{isZh ? '刷新轨迹' : 'Refresh Runs'}</span>
        </button>
      </header>

      {/* Filter Strip */}
      <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-kumi-border bg-kumi-bg/60 px-5 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['all', isZh ? '全部' : 'All'],
              ['chat', isZh ? '对话' : 'Chat'],
              ['delegation', isZh ? '跨话题委派' : 'Delegation'],
              ['task', isZh ? '任务派发' : 'Task Dispatch'],
              ['schedule', isZh ? '定时任务' : 'Schedule'],
              ['memory-consolidate', isZh ? '记忆整理' : 'Memory']
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTriggerFilter(key)}
              className={`h-7 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                triggerFilter === key
                  ? 'border-kumi-ring/50 bg-kumi-surface text-kumi-fg shadow-xs'
                  : 'border-transparent text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-kumi-fg-muted">
          <span>
            {runs.length} {isZh ? '次运行' : 'runs'}
          </span>
          <span>·</span>
          <span>
            {summaryStats.delegations} {isZh ? '次委派' : 'delegations'}
          </span>
          <span>·</span>
          <span>{summaryStats.totalTokens.toLocaleString()} tok</span>
          <span>·</span>
          <span>${summaryStats.totalCost.toFixed(4)}</span>
        </div>
      </div>

      {errorText ? (
        <div className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-danger/25 bg-kumi-danger/10 px-5 py-2 text-xs text-kumi-danger">
          <span>{errorText}</span>
          <button type="button" onClick={() => setErrorText(null)} className="hover:opacity-75">
            <X size={12} />
          </button>
        </div>
      ) : null}

      {/* Split View */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Left Runs List */}
        <aside className="flex max-h-[42vh] w-full flex-shrink-0 flex-col border-b border-kumi-border bg-kumi-bg/40 lg:max-h-none lg:w-[360px] lg:border-e lg:border-b-0 xl:w-[400px]">
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {filteredRuns.length === 0 ? (
              <div className="rounded-kumi-lg border border-dashed border-kumi-border bg-kumi-surface px-4 py-10 text-center">
                <Activity size={18} className="mx-auto text-kumi-fg-muted/70" aria-hidden="true" />
                <p className="mt-2 text-xs font-medium text-kumi-fg">
                  {isZh ? '暂无运行追踪记录' : 'No execution traces yet'}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-kumi-fg-muted">
                  {isZh
                    ? '在话题发起真实对话、派发任务或运行定时任务后，这里将实时呈现完整 Span 瀑布图。'
                    : 'Run a real chat turn, task dispatch, or scheduled automation to inspect its live span waterfall here.'}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {filteredRuns.map((run) => {
                  const selected = inspectedRun?.id === run.id
                  const agent = agentMap.get(run.agentId)
                  const topic = topicMap.get(run.topicId)
                  const parentTopic = run.parentTopicId
                    ? topicMap.get(run.parentTopicId)
                    : undefined
                  const triggerMeta = runTriggerMeta(run.trigger, isZh)
                  const statusMeta = runStatusMeta(run.status, isZh)

                  return (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => setSelectedRunId(run.id)}
                      className={`w-full rounded-kumi-lg border p-3 text-start transition-colors ${KUMI_FOCUS_RING} ${
                        selected
                          ? 'border-kumi-ring/60 bg-kumi-surface shadow-xs'
                          : 'border-kumi-border bg-kumi-surface/80 hover:border-kumi-border-strong hover:bg-kumi-surface'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.2 text-[10px] font-medium ${triggerMeta.toneClass}`}
                          >
                            {triggerMeta.label}
                          </span>
                          <span
                            className={`rounded-full border px-1.5 py-0.2 text-[10px] font-medium ${statusMeta.toneClass}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>
                        <span className="flex-shrink-0 text-[10.5px] text-kumi-fg-muted">
                          {formatRelativeTime(run.startedAt, language)}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {agent ? (
                            <AgentAvatarBadge agent={agent} size="xs" />
                          ) : (
                            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-kumi-surface-subtle text-[9px] font-semibold">
                              {run.agentName.slice(0, 1)}
                            </span>
                          )}
                          <span className="truncate text-xs font-semibold text-kumi-fg">
                            {run.agentName}
                          </span>
                        </div>
                        <span className="truncate font-mono text-[10.5px] text-kumi-fg-muted">
                          {run.modelId}
                        </span>
                      </div>

                      {topic ? (
                        <div className="mt-1.5 truncate text-[11px] text-kumi-fg-muted">
                          # {topic.title}
                        </div>
                      ) : null}

                      {run.parentRunId || parentTopic ? (
                        <div className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded bg-kumi-ring/10 px-1.5 py-0.5 text-[10.5px] text-kumi-ring">
                          <GitBranch size={10.5} className="flex-shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {parentTopic
                              ? isZh
                                ? `委派自 #${parentTopic.title}`
                                : `Delegated from #${parentTopic.title}`
                              : isZh
                                ? `父级运行 ${run.parentRunId?.slice(0, 10) ?? ''}`
                                : `Parent ${run.parentRunId?.slice(0, 10) ?? ''}`}
                          </span>
                        </div>
                      ) : null}

                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-kumi-border/60 pt-1.5 font-mono text-[10.5px] tabular-nums text-kumi-fg-muted">
                        <span>{formatDurationMs(run.durationMs)}</span>
                        <span>{run.totalTokens.toLocaleString()} tok</span>
                        <span>${run.costUsd.toFixed(4)}</span>
                        <span>
                          {run.spans.length} {isZh ? 'span' : 'spans'}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Right TraceViewer Pane */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-kumi-surface">
          {inspectedRun ? (
            <>
              <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface px-4 py-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-kumi-fg">
                    {inspectedRun.agentName}
                  </span>
                  <code className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted">
                    {inspectedRun.modelId}
                  </code>
                  {topicMap.get(inspectedRun.topicId) ? (
                    onOpenTopic ? (
                      <button
                        type="button"
                        onClick={() => onOpenTopic(inspectedRun.topicId)}
                        className={`rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[11px] text-kumi-fg hover:border-kumi-ring/50 hover:text-kumi-ring ${KUMI_FOCUS_RING}`}
                      >
                        # {topicMap.get(inspectedRun.topicId)?.title}
                      </button>
                    ) : (
                      <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[11px] text-kumi-fg-muted">
                        # {topicMap.get(inspectedRun.topicId)?.title}
                      </span>
                    )
                  ) : null}
                  {loadingDetail ? (
                    <Loader2
                      size={12.5}
                      className="animate-spin text-kumi-fg-muted"
                      aria-hidden="true"
                    />
                  ) : null}
                </div>

                <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums text-kumi-fg-muted">
                  <span>{formatDurationMs(inspectedRun.durationMs)}</span>
                  <span>
                    in {inspectedRun.inputTokens.toLocaleString()} / out{' '}
                    {inspectedRun.outputTokens.toLocaleString()}
                  </span>
                  <span>${inspectedRun.costUsd.toFixed(4)}</span>
                </div>
              </div>

              {inspectedRun.error ? (
                <div className="flex flex-shrink-0 items-center gap-2 border-b border-kumi-danger/25 bg-kumi-danger/10 px-4 py-2 text-xs text-kumi-danger">
                  <AlertTriangle size={13.5} className="flex-shrink-0" aria-hidden="true" />
                  <span className="truncate">{inspectedRun.error}</span>
                </div>
              ) : null}

              <div className="min-h-0 flex-1">
                <TraceViewer
                  key={inspectedRun.id}
                  spans={traceSpans}
                  defaultSelectedSpanId={traceSpans[1]?.id ?? traceSpans[0]?.id ?? null}
                  showMinimap={true}
                  showDetails={true}
                  defaultTreeWidth={240}
                  labels={isZh ? ZH_TRACE_LABELS : undefined}
                  className="h-full"
                />
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <Zap size={22} className="text-kumi-fg-muted/60" aria-hidden="true" />
              <p className="mt-2 text-xs font-medium text-kumi-fg">
                {isZh
                  ? '选择左侧任意运行记录以查看执行瀑布图'
                  : 'Select a run on the left to inspect its trace'}
              </p>
              <p className="mt-1 max-w-sm text-[11.5px] text-kumi-fg-muted">
                {isZh
                  ? '支持逐层展开 llm、tool、delegation 与 memory Span，并检查实时输入输出负载。'
                  : 'Inspect llm, tool, delegation, and memory spans with live input/output JSON inspection.'}
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

/* ============================================================================
 * 4. SettingsView (工作区与外观设置)
 * ========================================================================== */

const THEME_PRESET_ZH: Readonly<
  Record<KumiThemePresetId, { readonly name: string; readonly tagline: string }>
> = {
  'warm-paper': {
    name: '暖纸 (Warm Paper)',
    tagline: '柔和暖白纸感画布搭配深炭墨色文字，长时间专注阅读与协作更舒适。'
  },
  neutral: {
    name: '中性工作室 (Studio Neutral)',
    tagline: '克制干净的纯中性灰阶与清晰层级，适配高密度工程与多面板视图。'
  },
  celadon: {
    name: '天青瓷 (Celadon)',
    tagline: '清润青瓷雾面与冷青灰点缀，沉静通透的文档与知识库质感。'
  },
  matcha: {
    name: '抹茶青 (Matcha)',
    tagline: '低饱和草木灰绿与松叶深色强调，舒缓眼部疲劳的轻量工作区氛围。'
  },
  lavender: {
    name: '暮雾紫 (Lavender)',
    tagline: '微薰衣草薄雾底色与静谧靛紫焦环，兼顾现代感与高可读对比度。'
  },
  amber: {
    name: '琥珀暖光 (Amber)',
    tagline: '柔和燕麦底色与温润琥珀强调，适合长文编辑与内容创作流程。'
  },
  champagne: {
    name: '香槟缎 (Champagne)',
    tagline: '温雅暖杏与细腻沙金层次，呈现沉稳精致的高级桌面端观感。'
  },
  glacier: {
    name: '冰川蓝 (Glacier)',
    tagline: '清爽极地冰蓝与深邃海蓝强调，清晰锐利的数据分析与研发视角。'
  },
  pearl: {
    name: '珍珠白 (Pearl)',
    tagline: '细腻柔光珠白与淡玫瑰灰边界，轻盈通透的现代极简界面体验。'
  }
}

export function SettingsView({
  language,
  workspace,
  onBack,
  onWorkspaceChange
}: SettingsViewProps): ReactNode {
  const isZh = language === 'zh-CN'
  const { settings, resolvedTheme, updateSettings, resetSettings } = useStudioSettings()
  const { user, authReady } = useWorkspaceAuth()

  const [localWorkspace, setLocalWorkspace] = useState<WorkspaceSettings>(workspace)
  const [workspaceNameInput, setWorkspaceNameInput] = useState(workspace.name)
  const [hexInput, setHexInput] = useState(settings.customAccentColor ?? '')
  const [savingWorkspace, setSavingWorkspace] = useState(false)
  const [notice, setNotice] = useState<NoticeBanner | null>(null)

  useEffect(() => {
    setLocalWorkspace(workspace)
    setWorkspaceNameInput(workspace.name)
  }, [workspace])

  useEffect(() => {
    setHexInput(settings.customAccentColor ?? '')
  }, [settings.customAccentColor])

  const patchWorkspaceSafely = async (
    patch: Partial<
      Pick<WorkspaceSettings, 'name' | 'language' | 'themePreset' | 'memoryConsolidateThreshold'>
    >,
    successMsg?: string
  ) => {
    setSavingWorkspace(true)
    setNotice(null)
    try {
      const updated = await updateWorkspace(patch)
      setLocalWorkspace(updated)
      onWorkspaceChange?.(updated)
      if (successMsg) {
        setNotice({ tone: 'success', text: successMsg })
      }
    } catch (err) {
      // Why: report backend workspace persistence errors clearly without silent failure.
      setNotice({
        tone: 'error',
        text: extractErrorText(
          err,
          isZh ? '保存工作区设置失败。' : 'Failed to save workspace settings.'
        )
      })
    } finally {
      setSavingWorkspace(false)
    }
  }

  const handleSaveName = () => {
    const trimmed = workspaceNameInput.trim()
    if (!trimmed) {
      setNotice({
        tone: 'error',
        text: isZh ? '工作区名称不能为空。' : 'Workspace name cannot be empty.'
      })
      return
    }
    void patchWorkspaceSafely(
      { name: trimmed },
      isZh ? `已更新工作区名称为「${trimmed}」。` : `Workspace renamed to "${trimmed}".`
    )
  }

  const handleLanguageChange = (nextLang: OsLanguage) => {
    updateSettings({ language: nextLang })
    void patchWorkspaceSafely({ language: nextLang })
  }

  const handleThemePresetSelect = (presetId: KumiThemePresetId) => {
    updateSettings({ themePreset: presetId })
    void patchWorkspaceSafely({ themePreset: presetId })
  }

  const handleThresholdSelect = (threshold: number) => {
    void patchWorkspaceSafely(
      { memoryConsolidateThreshold: threshold },
      isZh
        ? `已将记忆自动整合警戒线更新为 ${threshold}%。`
        : `Updated memory overload threshold to ${threshold}%.`
    )
  }

  const handleHexChange = (raw: string) => {
    setHexInput(raw)
    const normalized = raw.trim()
    if (normalized === '') {
      updateSettings({ customAccentColor: null })
      return
    }
    const candidate = normalized.startsWith('#') ? normalized : `#${normalized}`
    if (isValidHexColor(candidate)) {
      updateSettings({ customAccentColor: candidate.toLowerCase() })
    }
  }

  const handleResetAll = () => {
    resetSettings()
    setHexInput('')
    void patchWorkspaceSafely(
      {
        language: 'zh-CN',
        themePreset: 'warm-paper',
        memoryConsolidateThreshold: 80
      },
      isZh
        ? '已恢复默认 Warm Paper 外观、简体中文与 80% 记忆阈值。'
        : 'Restored default Warm Paper appearance, language, and 80% memory threshold.'
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface text-kumi-fg">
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
              <Settings size={15} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
              <h1 className="truncate text-sm font-semibold text-kumi-fg">
                {isZh ? '工作区与外观设置' : 'Workspace & Appearance Settings'}
              </h1>
            </div>
            <p className="mt-0.5 truncate text-[11.5px] text-kumi-fg-muted">
              {isZh
                ? '管理工作区资料、Google 账号云端同步、双语界面、Kumi 主题预设与记忆治理阈值'
                : 'Manage workspace profile, Google account sync, language, Kumi theme presets, and memory thresholds'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={savingWorkspace}
          onClick={handleResetAll}
          className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
        >
          <RotateCcw size={13} aria-hidden="true" />
          <span>{isZh ? '恢复默认设置' : 'Reset Defaults'}</span>
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-kumi-bg/45 px-5 py-5">
        <div className="mx-auto flex max-w-4xl flex-col gap-5">
          {notice ? (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 rounded-kumi-lg border px-3.5 py-2.5 text-xs ${
                notice.tone === 'error'
                  ? 'border-kumi-danger/30 bg-kumi-danger/10 text-kumi-danger'
                  : 'border-kumi-success/30 bg-kumi-success/10 text-kumi-success'
              }`}
            >
              <span>{notice.text}</span>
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

          {/* Workspace Profile & Google Account Card */}
          <section className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-xs">
            <h2 className="text-xs font-semibold text-kumi-fg">
              {isZh ? '工作区资料与云端账号' : 'Workspace Profile & Account'}
            </h2>

            <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-kumi-md border border-kumi-border bg-kumi-bg/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-kumi-fg">
                    {isZh ? '工作区名称' : 'Workspace Name'}
                  </label>
                  <span className="rounded-full border border-kumi-ring/35 bg-kumi-ring/12 px-2 py-0.5 text-[10px] font-semibold text-kumi-ring">
                    {localWorkspace.planBadge}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    value={workspaceNameInput}
                    onChange={(ev) => setWorkspaceNameInput(ev.target.value)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter') handleSaveName()
                    }}
                    className={`h-8 min-w-0 flex-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
                  />
                  <button
                    type="button"
                    disabled={savingWorkspace || workspaceNameInput.trim() === localWorkspace.name}
                    onClick={handleSaveName}
                    className={`bg-kumi-accent text-kumi-accent-fg inline-flex h-8 items-center rounded-kumi-md px-3 text-xs font-medium transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:border disabled:border-kumi-border disabled:bg-kumi-surface-subtle disabled:text-kumi-fg-muted disabled:opacity-100 ${KUMI_FOCUS_RING}`}
                  >
                    {isZh ? '保存' : 'Save'}
                  </button>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-3 rounded-kumi-md border border-kumi-border bg-kumi-bg/50 p-3.5">
                <div>
                  <div className="text-xs font-medium text-kumi-fg">
                    {isZh ? 'Google 账号同步' : 'Google Account Sync'}
                  </div>
                  <p className="mt-1 text-[11px] text-kumi-fg-muted">
                    {!authReady
                      ? isZh
                        ? '正在检查登录状态…'
                        : 'Checking sign-in status…'
                      : user
                        ? isZh
                          ? `已登录 ${user.email || user.displayName || 'Google 账号'}，数据按账号隔离持久化。`
                          : `Signed in as ${user.email || user.displayName || 'Google Account'} with isolated cloud persistence.`
                        : isZh
                          ? '当前处于访客会话隔离模式，登录 Google 账号即可跨设备同步全部话题、云盘与密钥。'
                          : 'Running in isolated guest session mode. Sign in with Google to sync workspaces across devices.'}
                  </p>
                </div>
                <div>
                  <AccountStatusButton size="md" language={language} />
                </div>
              </div>
            </div>
          </section>

          {/* Language Switch */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-xs">
            <div className="flex items-start gap-2.5">
              <Globe size={15} className="mt-0.5 text-kumi-ring" aria-hidden="true" />
              <div>
                <h2 className="text-xs font-semibold text-kumi-fg">
                  {isZh ? '界面语言' : 'Interface Language'}
                </h2>
                <p className="mt-0.5 text-[11px] text-kumi-fg-muted">
                  {isZh
                    ? '同时同步本地偏好与工作区服务端语言配置'
                    : 'Synchronizes both local studio preference and workspace server setting'}
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-1 rounded-kumi-md bg-kumi-surface-subtle p-1">
              {(
                [
                  ['zh-CN', '简体中文'],
                  ['en-US', 'English']
                ] as const
              ).map(([langCode, label]) => (
                <button
                  key={langCode}
                  type="button"
                  onClick={() => handleLanguageChange(langCode)}
                  className={`h-7 rounded-kumi-sm px-3 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                    settings.language === langCode
                      ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          {/* Appearance & Theme Presets */}
          <section className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-xs">
            <div className="flex items-center gap-2">
              <Palette size={15} className="text-kumi-ring" aria-hidden="true" />
              <h2 className="text-xs font-semibold text-kumi-fg">
                {isZh ? '外观与主题系统' : 'Appearance & Theme System'}
              </h2>
            </div>

            {/* Polarity Segmented Cards */}
            <div className="mt-3.5">
              <span className="mb-1.5 block text-[11.5px] font-medium text-kumi-fg">
                {isZh ? '明暗模式' : 'Color Mode'}
              </span>
              <div className="grid grid-cols-3 gap-2.5">
                {(
                  [
                    ['light', isZh ? '浅色' : 'Light', Sun],
                    ['dark', isZh ? '深色' : 'Dark', Moon],
                    ['system', isZh ? '跟随系统' : 'System', Monitor]
                  ] as const
                ).map(([mode, label, Icon]) => {
                  const active = settings.themeMode === mode
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateSettings({ themeMode: mode })}
                      className={`flex items-center justify-center gap-2 rounded-kumi-md border px-3 py-2.5 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                        active
                          ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                          : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                      }`}
                    >
                      <Icon size={14} aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Theme Preset Grid */}
            <div className="mt-4">
              <span className="mb-2 block text-[11.5px] font-medium text-kumi-fg">
                {isZh ? 'Kumi 色彩主题预设' : 'Kumi Theme Presets'}
              </span>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {KUMI_THEME_PRESET_IDS.map((presetId) => {
                  const preset = KUMI_THEME_PRESETS[presetId]
                  const active = settings.themePreset === presetId
                  const isWarmPaper = presetId === 'warm-paper'
                  const localizedMeta = THEME_PRESET_ZH[presetId]
                  return (
                    <button
                      key={presetId}
                      type="button"
                      onClick={() => handleThemePresetSelect(presetId)}
                      className={`flex flex-col rounded-kumi-lg border p-3 text-start transition-colors ${KUMI_FOCUS_RING} ${
                        active
                          ? 'border-kumi-ring bg-kumi-surface-subtle/70 shadow-xs'
                          : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong'
                      }`}
                    >
                      <div
                        className="mb-2.5 flex h-7 w-full items-center justify-between rounded-kumi-sm border border-black/10 px-2"
                        style={{
                          background:
                            resolvedTheme === 'dark' ? preset.backdrop.dark : preset.backdrop.light
                        }}
                      >
                        <div className="flex items-center gap-1">
                          {preset.swatches.map((color, idx) => (
                            <span
                              key={`${presetId}-${idx}`}
                              className="h-3.5 w-3.5 rounded-full border border-black/15"
                              style={{ backgroundColor: color }}
                            />
                          ))}
                        </div>
                        {active ? (
                          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-kumi-ring text-white">
                            <Check size={10} />
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-kumi-fg">
                          {isZh && localizedMeta ? localizedMeta.name : preset.name}
                        </span>
                        {isWarmPaper ? (
                          <span className="rounded-full border border-kumi-ring/35 bg-kumi-ring/12 px-1.5 py-0.2 text-[9.5px] font-medium text-kumi-ring">
                            {isZh ? '默认推荐' : 'Default'}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-kumi-fg-muted">
                        {isZh && localizedMeta ? localizedMeta.tagline : preset.tagline}
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Custom Accent Swatches + Hex Input */}
            <div className="mt-4 border-t border-kumi-border/75 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-kumi-fg">
                  {isZh ? '自定义强调色' : 'Custom Accent Color'}
                </span>
                {settings.customAccentColor ? (
                  <button
                    type="button"
                    onClick={() => updateSettings({ customAccentColor: null })}
                    className="text-[11px] text-kumi-ring hover:underline"
                  >
                    {isZh ? '恢复预设强调色' : 'Use Preset Default'}
                  </button>
                ) : null}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => updateSettings({ customAccentColor: null })}
                  className={`h-7 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${KUMI_FOCUS_RING} ${
                    settings.customAccentColor === null
                      ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                      : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                  }`}
                >
                  {isZh ? '自动' : 'Auto'}
                </button>

                {CUSTOM_ACCENT_SWATCHES.map((swatch) => {
                  const active = settings.customAccentColor?.toLowerCase() === swatch.hex
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={isZh ? swatch.labelZh : swatch.labelEn}
                      aria-label={isZh ? swatch.labelZh : swatch.labelEn}
                      onClick={() => updateSettings({ customAccentColor: swatch.hex })}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full border-2 transition-transform ${KUMI_FOCUS_RING} ${
                        active
                          ? 'scale-105 border-kumi-fg ring-2 ring-kumi-ring/35'
                          : 'border-kumi-fg/25 hover:scale-105 hover:border-kumi-fg/55'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    >
                      {active ? (
                        <Check size={12} className="text-white" aria-hidden="true" />
                      ) : null}
                    </button>
                  )
                })}

                <input
                  type="text"
                  value={hexInput}
                  onChange={(ev) => handleHexChange(ev.target.value)}
                  placeholder="#5b6b82"
                  aria-label={isZh ? '自定义 Hex 强调色' : 'Custom Hex accent color'}
                  className={`h-7 w-24 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 font-mono text-xs text-kumi-fg ${KUMI_FOCUS_RING}`}
                />
              </div>
            </div>

            {/* Density & Direction */}
            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-kumi-border/75 pt-4 sm:grid-cols-2">
              <div>
                <span className="mb-1.5 block text-[11.5px] font-medium text-kumi-fg">
                  {isZh ? '界面密度' : 'Layout Density'}
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['comfortable', isZh ? '舒适' : 'Comfortable'],
                      ['compact', isZh ? '紧凑' : 'Compact']
                    ] as const
                  ).map(([density, label]) => (
                    <button
                      key={density}
                      type="button"
                      onClick={() => updateSettings({ density })}
                      className={`h-8 rounded-kumi-md border px-3 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                        settings.density === density
                          ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                          : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-[11.5px] font-medium text-kumi-fg">
                  {isZh ? '排版方向' : 'Reading Direction'}
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['ltr', isZh ? '从左到右 (LTR)' : 'LTR'],
                      ['rtl', isZh ? '从右到左 (RTL)' : 'RTL']
                    ] as const
                  ).map(([dir, label]) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => updateSettings({ dir })}
                      className={`h-8 rounded-kumi-md border px-3 text-xs font-medium transition-colors ${KUMI_FOCUS_RING} ${
                        settings.dir === dir
                          ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                          : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Memory Auto-Consolidation Threshold */}
          <section className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-semibold text-kumi-fg">
                  {isZh ? '记忆自动整合警戒阈值' : 'Memory Auto-Consolidation Threshold'}
                </h2>
                <p className="mt-0.5 text-[11px] text-kumi-fg-muted">
                  {isZh
                    ? '当任意 Agent 真实记忆利用率达到或超过此百分比时，标记为已超载并触发侧栏预警。'
                    : 'Flag any agent as overloaded and surface sidebar alerts once active token utilization reaches this percentage.'}
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5">
                {MEMORY_THRESHOLD_OPTIONS.map((pct) => {
                  const active = localWorkspace.memoryConsolidateThreshold === pct
                  return (
                    <button
                      key={pct}
                      type="button"
                      disabled={savingWorkspace}
                      onClick={() => handleThresholdSelect(pct)}
                      className={`h-8 rounded-full border px-3 font-mono text-xs font-medium transition-colors disabled:opacity-50 ${KUMI_FOCUS_RING} ${
                        active
                          ? 'border-kumi-ring bg-kumi-ring/12 text-kumi-fg'
                          : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                      }`}
                    >
                      {pct}%
                    </button>
                  )
                })}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
 * Internal Helpers
 * ========================================================================== */

function createProviderFormFromPreset(preset: ProviderPreset): ProviderFormState {
  return {
    name: preset.name,
    providerType: preset.providerType,
    baseUrl: preset.baseUrl,
    apiKey: '',
    clearApiKey: false,
    modelIdsText: preset.defaultModels.join(', '),
    isDefault: false,
    enabled: true
  }
}

function createEmptyScheduleForm(agentId: string, topicId: string): ScheduleFormState {
  return {
    name: '',
    description: '',
    intervalMinutes: 1440,
    cronExpr: '0 9 * * *',
    targetAgentId: agentId,
    targetTopicId: topicId,
    projectId: '',
    prompt: '',
    enabled: true
  }
}

function isProviderType(value: string): value is ProviderType {
  return (
    value === 'openai' ||
    value === 'anthropic' ||
    value === 'google' ||
    value === 'mistral' ||
    value === 'openrouter' ||
    value === 'openai-compatible'
  )
}

function defaultApiForType(providerType: ProviderType): string {
  switch (providerType) {
    case 'openai':
      return 'openai-responses'
    case 'anthropic':
      return 'anthropic-messages'
    case 'google':
      return 'google-generative-ai'
    case 'mistral':
      return 'mistral-conversations'
    case 'openrouter':
    case 'openai-compatible':
      return 'openai-completions'
  }
}

function parseModelSpecs(
  rawText: string,
  providerType: ProviderType
): readonly ProviderModelSpec[] {
  const ids = rawText
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
  const finalIds = ids.length > 0 ? ids : PROVIDER_DEFAULT_MODELS[providerType]
  const api = defaultApiForType(providerType)
  const seen = new Set<string>()
  const specs: ProviderModelSpec[] = []

  for (const id of finalIds) {
    if (seen.has(id)) continue
    seen.add(id)
    const lower = id.toLowerCase()
    const reasoning =
      lower.includes('reasoner') ||
      lower.includes('o1') ||
      lower.includes('o3') ||
      lower.includes('r1') ||
      lower.includes('thinking') ||
      lower.includes('sonnet-4') ||
      lower.includes('gemini-2.5')
    specs.push({
      id,
      name: id,
      api,
      contextWindow: lower.includes('gemini') ? 1_000_000 : 128_000,
      maxTokens: 16_384,
      reasoning
    })
  }
  return specs
}

function normalizeProviderTestResponse(
  raw: unknown,
  fallbackProvider: PublicProviderConfig
): {
  readonly ok: boolean
  readonly latencyMs: number
  readonly message: string
  readonly provider: PublicProviderConfig
} {
  if (raw !== null && typeof raw === 'object') {
    // Why: support both flat api.ts shape { ok, latencyMs, message, provider } and backend nested { provider, result }.
    const rec = raw as Record<string, unknown>
    let nested: Record<string, unknown> = rec
    if (rec.result !== null && typeof rec.result === 'object') {
      // Why: backend opsRoutes returns { provider, result: ProviderTestResult }.
      nested = rec.result as Record<string, unknown>
    }
    let provider: PublicProviderConfig = fallbackProvider
    if (rec.provider !== null && typeof rec.provider === 'object') {
      // Why: backend always includes the updated PublicProviderConfig under `provider`.
      provider = rec.provider as PublicProviderConfig
    }
    const ok = typeof nested.ok === 'boolean' ? nested.ok : provider.lastTestStatus === 'ok'
    const latencyMs = typeof nested.latencyMs === 'number' ? nested.latencyMs : 0
    const message =
      typeof nested.message === 'string'
        ? nested.message
        : (provider.lastTestMessage ?? (ok ? 'OK' : 'Test failed'))
    return { ok, latencyMs, message, provider }
  }
  return {
    ok: false,
    latencyMs: 0,
    message: 'Unexpected test response.',
    provider: fallbackProvider
  }
}

function scheduleStatusMeta(
  status: ScheduleJob['lastStatus'],
  isZh: boolean
): { readonly label: string; readonly toneClass: string } {
  switch (status) {
    case 'running':
      return {
        label: isZh ? '运行中' : 'Running',
        toneClass: 'border-kumi-info/30 bg-kumi-info/10 text-kumi-info'
      }
    case 'success':
      return {
        label: isZh ? '上次成功' : 'Last OK',
        toneClass: 'border-kumi-success/30 bg-kumi-success/10 text-kumi-success'
      }
    case 'error':
      return {
        label: isZh ? '上次失败' : 'Last Error',
        toneClass: 'border-kumi-danger/30 bg-kumi-danger/10 text-kumi-danger'
      }
    default:
      return {
        label: isZh ? '待调度' : 'Idle',
        toneClass: 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted'
      }
  }
}

function formatIntervalLabel(minutes: number, isZh: boolean): string {
  if (minutes < 60) return isZh ? `每 ${minutes} 分钟` : `Every ${minutes}m`
  if (minutes % 1440 === 0) {
    const days = minutes / 1440
    return isZh ? `每 ${days} 天` : days === 1 ? 'Daily' : `Every ${days}d`
  }
  const hours = Math.round((minutes / 60) * 10) / 10
  return isZh ? `每 ${hours} 小时` : `Every ${hours}h`
}

function formatFutureRelativeTime(iso: string | null, isZh: boolean): string {
  if (!iso) return isZh ? '未排期' : 'Unscheduled'
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return isZh ? '未排期' : 'Unscheduled'
  const diffMs = ts - Date.now()
  if (diffMs <= 60_000) return isZh ? '即将运行' : 'Due now'
  const mins = Math.round(diffMs / 60_000)
  if (mins < 60) return isZh ? `${mins} 分钟后` : `in ${mins}m`
  const hours = Math.round(mins / 60)
  if (hours < 24) return isZh ? `${hours} 小时后` : `in ${hours}h`
  const days = Math.round(hours / 24)
  return isZh ? `${days} 天后` : `in ${days}d`
}

function formatDurationMs(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return '0ms'
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`
  const secs = durationMs / 1000
  if (secs < 60) return `${secs.toFixed(1)}s`
  const mins = Math.floor(secs / 60)
  const rem = Math.round(secs % 60)
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`
}

function runTriggerMeta(
  trigger: AgentRunTrigger,
  isZh: boolean
): { readonly label: string; readonly toneClass: string } {
  switch (trigger) {
    case 'chat':
      return {
        label: isZh ? '对话' : 'Chat',
        toneClass: 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg'
      }
    case 'delegation':
      return {
        label: isZh ? '跨话题委派' : 'Delegation',
        toneClass: 'border-kumi-ring/35 bg-kumi-ring/12 text-kumi-ring'
      }
    case 'task':
      return {
        label: isZh ? '任务派发' : 'Task Dispatch',
        toneClass: 'border-kumi-info/30 bg-kumi-info/10 text-kumi-info'
      }
    case 'schedule':
      return {
        label: isZh ? '定时任务' : 'Schedule',
        toneClass: 'border-kumi-warning/35 bg-kumi-warning/10 text-kumi-warning'
      }
    case 'memory-consolidate':
      return {
        label: isZh ? '记忆整理' : 'Memory',
        toneClass: 'border-kumi-success/30 bg-kumi-success/10 text-kumi-success'
      }
  }
}

function runStatusMeta(
  status: AgentRunStatus,
  isZh: boolean
): { readonly label: string; readonly toneClass: string } {
  switch (status) {
    case 'running':
      return {
        label: isZh ? '运行中' : 'Running',
        toneClass: 'border-kumi-info/30 bg-kumi-info/10 text-kumi-info'
      }
    case 'success':
      return {
        label: isZh ? '成功' : 'Success',
        toneClass: 'border-kumi-success/30 bg-kumi-success/10 text-kumi-success'
      }
    case 'error':
      return {
        label: isZh ? '失败' : 'Error',
        toneClass: 'border-kumi-danger/30 bg-kumi-danger/10 text-kumi-danger'
      }
    case 'aborted':
      return {
        label: isZh ? '已中止' : 'Aborted',
        toneClass: 'border-kumi-warning/30 bg-kumi-warning/10 text-kumi-warning'
      }
  }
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

function mapRunStatusToTraceStatus(status: AgentRunStatus): TraceSpanStatus {
  switch (status) {
    case 'success':
      return 'ok'
    case 'running':
      return 'running'
    case 'error':
      return 'error'
    case 'aborted':
      return 'skipped'
  }
}

function mapRunToTraceSpans(run: AgentRunRecord): readonly TraceSpan[] {
  const runStartMs = Date.parse(run.startedAt)
  const rootSpan: TraceSpan = {
    id: run.id,
    parentId: null,
    name: `${run.agentName} · ${run.trigger}`,
    service: run.modelId,
    kind: 'agent',
    status: mapRunStatusToTraceStatus(run.status),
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
      runId: run.id,
      topicId: run.topicId,
      agentId: run.agentId,
      trigger: run.trigger,
      modelId: run.modelId,
      ...(run.parentRunId ? { parentRunId: run.parentRunId } : {}),
      ...(run.parentTopicId ? { parentTopicId: run.parentTopicId } : {})
    }
  }

  let fallbackCursorMs = 0
  const childSpans: TraceSpan[] = run.spans.map((span) => {
    const parsedSpanStart = Date.parse(span.startedAt)
    const startMs =
      Number.isFinite(runStartMs) && Number.isFinite(parsedSpanStart)
        ? Math.max(0, parsedSpanStart - runStartMs)
        : fallbackCursorMs
    const durationMs = Math.max(1, span.durationMs)
    fallbackCursorMs = Math.max(fallbackCursorMs, startMs + durationMs)

    return {
      id: span.id,
      parentId: span.parentId ?? run.id,
      name: span.name,
      service: run.agentName,
      kind: mapSpanKind(span.kind),
      status: mapSpanStatus(span.status),
      startMs,
      durationMs,
      tokens: span.tokens !== undefined ? { total: span.tokens } : undefined,
      errorMessage: span.error ?? undefined,
      input: span.input,
      output: span.output,
      attributes: {
        osSpanKind: span.kind,
        startedAt: span.startedAt
      }
    }
  })

  return [rootSpan, ...childSpans]
}

function extractErrorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message || fallback
  if (err instanceof Error && err.message) return err.message
  return fallback
}
