// Center topic conversation workspace powered by @jeryfan/kumi/ai AgentThread, with inline editing, forwarding, Drive saving, @ mentions, voice input, and file uploads.
import {
  AgentThread,
  type AgentArtifactRef,
  type AgentInlineEntity,
  type AgentMessage,
  type AgentMessagePart,
  type AgentThreadLabels,
  type AgentToolCallPart
} from '@jeryfan/kumi/ai'
import {
  Activity,
  AlertCircle,
  ArrowUp,
  AtSign,
  Check,
  CheckSquare,
  CornerDownRight,
  Download,
  Eraser,
  FilePlus2,
  FileText,
  Forward,
  Hash,
  KeyRound,
  Loader2,
  Mic,
  MicOff,
  MoreVertical,
  PanelRightOpen,
  Paperclip,
  Pin,
  PinOff,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import { createDriveFile } from './api.js'
import type {
  AgentProfile,
  DriveFile,
  DriveFileSummary,
  EntityMentionKind,
  MessageAttachment,
  MessageEntityMention,
  OsLanguage,
  OsMessage,
  OsTask,
  Project,
  PublicProviderConfig,
  StreamingTurnState,
  Topic,
  TopicFolder
} from './types.js'
import {
  AgentAvatarBadge,
  formatBytes,
  formatRelativeTime,
  KUMI_FOCUS_RING,
  OsModal,
  OsSelect,
  OsToggleSwitch,
  ProjectIconBadge,
  statusMeta,
  type OsSelectOption
} from './uiPrimitives.js'

export interface TopicChatPaneProps {
  readonly language: OsLanguage
  readonly topic: Topic | null
  readonly topics: readonly Topic[]
  readonly projects: readonly Project[]
  readonly folders: readonly TopicFolder[]
  readonly agents: readonly AgentProfile[]
  readonly tasks: readonly OsTask[]
  readonly driveFiles: readonly DriveFileSummary[]
  readonly providers: readonly PublicProviderConfig[]
  readonly messages: readonly OsMessage[]
  readonly messagesLoading?: boolean
  readonly streamingTurn: StreamingTurnState | null
  readonly hasAnyApiKey: boolean
  readonly workspaceDefaultModelId: string
  readonly rightDrawerOpen: boolean
  readonly inlineError?: { readonly code?: string; readonly message: string } | null
  readonly onDismissError?: () => void
  readonly externalDraftInsert?: {
    readonly seq: number
    readonly text: string
    readonly mention?: MessageEntityMention
  } | null
  readonly onSendMessage: (input: {
    readonly content: string
    readonly mentions: readonly MessageEntityMention[]
    readonly attachments: readonly MessageAttachment[]
    readonly modelId: string | null
  }) => Promise<void> | void
  readonly onAbortRun: (runId: string) => Promise<void> | void
  readonly onUpdateTopic: (
    topicId: string,
    patch: Partial<{
      readonly title: string
      readonly projectId: string | null
      readonly folderId: string | null
      readonly pinned: boolean
      readonly leadAgentId: string
      readonly autoRoute: boolean
    }>
  ) => Promise<void> | void
  readonly onClearMessages: (topicId: string) => Promise<void> | void
  readonly onDeleteTopic: (topicId: string) => Promise<void> | void
  readonly onForwardMessage: (input: {
    readonly sourceTopicId: string
    readonly targetTopicId: string
    readonly messageId: string
    readonly note?: string
  }) => Promise<void> | void
  readonly onSaveToDrive: (input: {
    readonly name: string
    readonly content: string
    readonly projectId: string | null
    readonly sourceTopicId: string
  }) => Promise<DriveFile | void> | void
  readonly onUploadFileToDrive?: (input: {
    readonly name: string
    readonly mimeType: string
    readonly extension: string
    readonly content?: string
    readonly base64Data?: string
    readonly projectId: string | null
    readonly sourceTopicId: string
  }) => Promise<DriveFile>
  readonly onEntityClick: (entity: AgentInlineEntity) => void
  readonly onOpenAgent: (agentId: string) => void
  readonly onOpenRun: (runId: string) => void
  readonly onOpenProviders: () => void
  readonly onOpenRightDrawer: () => void
  readonly onSelectTopic?: (topicId: string) => void
  readonly onSelectProject?: (projectId: string) => void
  readonly onNotify?: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void
}

interface MentionCandidate {
  readonly kind: EntityMentionKind
  readonly id: string
  readonly label: string
  readonly insertLabel: string
  readonly subtitle?: string
  readonly badge?: string
  readonly agent?: AgentProfile
  readonly statusColor?: string
}

interface SpeechRecognitionResultItem {
  readonly transcript: string
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean
  readonly 0?: SpeechRecognitionResultItem
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number
  readonly results: ArrayLike<SpeechRecognitionResultLike>
}

interface SpeechRecognitionInstance {
  lang: string
  continuous: boolean
  interimResults: boolean
  addEventListener: (
    type: 'result' | 'error' | 'end',
    listener: (ev: SpeechRecognitionEventLike & { readonly error?: string }) => void
  ) => void
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024
const TEXT_FILE_EXTENSIONS = new Set([
  'md',
  'markdown',
  'txt',
  'json',
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'css',
  'html',
  'htm',
  'csv',
  'yaml',
  'yml',
  'xml',
  'sql',
  'py',
  'sh',
  'toml',
  'ini',
  'log',
  'svg'
])

const INLINE_MENTION_RE = /\[\[(topic|doc|agent|task|project):([^|[\]\r\n]+)\|([^[\]\r\n]+)\]\]/g

const ZH_THREAD_LABELS: Partial<AgentThreadLabels> = {
  threadRegion: '话题对话',
  thinking: '思考中',
  thoughtFor: (duration) => `已思考 ${duration}`,
  thoughtComplete: '思考过程',
  toolPending: '等待中',
  toolAwaitingApproval: '等待确认',
  toolRunning: '执行中',
  toolSuccess: '已完成',
  toolError: '执行失败',
  toolInput: '输入参数',
  toolOutput: '输出结果',
  approve: '通过',
  reject: '驳回',
  toolGroupSummary: (count) => `调用了 ${count} 个工具`,
  toolGroupRunning: (count) => `正在执行 ${count} 个工具`,
  toolGroupAwaiting: (count) => `${count} 个工具待确认`,
  copy: '复制',
  copied: '已复制',
  wrapLines: '自动换行',
  unwrapLines: '取消换行',
  codeDefaultLanguage: '代码',
  tokenCount: (count) => `${count.toLocaleString('zh-CN')} tok`,
  edit: '编辑',
  saveAndResend: '保存并重发',
  cancel: '取消',
  regenerate: '重新生成',
  retry: '重试',
  openArtifact: '查看详情',
  citations: '引用来源',
  followUps: '建议追问',
  expandMessage: '展开消息',
  collapseMessage: '收起消息',
  duration: (duration) => `耗时 ${duration}`,
  jumpToLatest: '回到底部',
  assistantDefaultName: 'Agent',
  userDefaultName: '我',
  systemDefaultName: '系统',
  streamingStopped: '已停止生成'
}

export function TopicChatPane({
  language,
  topic,
  topics,
  projects,
  folders,
  agents,
  tasks,
  driveFiles,
  providers,
  messages,
  messagesLoading = false,
  streamingTurn,
  hasAnyApiKey,
  workspaceDefaultModelId,
  rightDrawerOpen,
  inlineError = null,
  onDismissError,
  externalDraftInsert = null,
  onSendMessage,
  onAbortRun,
  onUpdateTopic,
  onClearMessages,
  onDeleteTopic,
  onForwardMessage,
  onSaveToDrive,
  onUploadFileToDrive,
  onEntityClick,
  onOpenAgent,
  onOpenRun,
  onOpenProviders,
  onOpenRightDrawer,
  onSelectTopic,
  onSelectProject,
  onNotify
}: TopicChatPaneProps): ReactNode {
  const isZh = language === 'zh-CN'

  // Header state
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [headerPopover, setHeaderPopover] = useState<null | 'settings' | 'more'>(null)
  const [confirmAction, setConfirmAction] = useState<null | 'clear' | 'delete'>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const titleInputRef = useRef<HTMLInputElement | null>(null)
  const isTitleComposingRef = useRef(false)

  // Message actions state
  const [forwardModalMsg, setForwardModalMsg] = useState<OsMessage | null>(null)
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null)
  const [savedMsgIds, setSavedMsgIds] = useState<ReadonlySet<string>>(() => new Set())

  // Composer state
  const [draft, setDraft] = useState('')
  const [pendingAttachments, setPendingAttachments] = useState<readonly MessageAttachment[]>([])
  const [pendingMentions, setPendingMentions] = useState<readonly MessageEntityMention[]>([])
  const [selectedModelId, setSelectedModelId] = useState<string>('') // '' = AUTO
  const [uploadingFile, setUploadingFile] = useState(false)
  const [sending, setSending] = useState(false)
  const [listening, setListening] = useState(false)
  const [localToast, setLocalToast] = useState<{
    readonly text: string
    readonly tone: 'info' | 'success' | 'warning' | 'error'
  } | null>(null)

  // Floating @ mention popover state
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState('')
  const [mentionTriggerStart, setMentionTriggerStart] = useState<number | null>(null)
  const [mentionActiveIdx, setMentionActiveIdx] = useState(0)

  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const mentionContainerRef = useRef<HTMLDivElement | null>(null)
  const headerMenuRef = useRef<HTMLDivElement | null>(null)
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)
  const isComposerComposingRef = useRef(false)
  const lastExternalSeqRef = useRef<number>(0)
  const toastTimerRef = useRef<number | null>(null)

  const notify = useCallback(
    (text: string, tone: 'info' | 'success' | 'warning' | 'error' = 'info') => {
      if (onNotify) {
        onNotify(text, tone)
      }
      setLocalToast({ text, tone })
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
      toastTimerRef.current = window.setTimeout(() => {
        setLocalToast(null)
        toastTimerRef.current = null
      }, 3200)
    },
    [onNotify]
  )

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort()
        } catch {
          // Why: browser SpeechRecognition.abort() may throw if recognition already terminated.
        }
        recognitionRef.current = null
      }
    }
  }, [])

  // Reset inline header editing and popovers when topic changes
  useEffect(() => {
    setEditingTitle(false)
    setHeaderPopover(null)
    setConfirmAction(null)
    setMentionOpen(false)
    setMentionTriggerStart(null)
    setMentionQuery('')
  }, [topic?.id])

  // Auto-grow textarea height smoothly
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    const nextHeight = Math.min(180, Math.max(44, el.scrollHeight))
    el.style.height = `${nextHeight}px`
  }, [draft])

  // Handle external draft inserts (e.g. "引用到当前话题" from RightContextDrawer)
  useEffect(() => {
    if (!externalDraftInsert || externalDraftInsert.seq === lastExternalSeqRef.current) return
    lastExternalSeqRef.current = externalDraftInsert.seq
    const snippet = externalDraftInsert.text
    setDraft((prev) => {
      if (!prev) return `${snippet} `
      const needsSpace = !/\s$/.test(prev)
      return `${prev}${needsSpace ? ' ' : ''}${snippet} `
    })
    if (externalDraftInsert.mention) {
      const m = externalDraftInsert.mention
      setPendingMentions((prev) =>
        prev.some((item) => item.kind === m.kind && item.id === m.id) ? prev : [...prev, m]
      )
    }
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus()
    })
  }, [externalDraftInsert])

  // Close header popovers and mention menu on outside click / Escape
  useEffect(() => {
    if (!headerPopover && !mentionOpen) return
    const handleMouseDown = (ev: MouseEvent) => {
      // Why: EventTarget inside document mousedown is a DOM Node for containment checks.
      const target = ev.target as Node | null
      if (!target) return
      if (headerPopover && headerMenuRef.current && !headerMenuRef.current.contains(target)) {
        setHeaderPopover(null)
      }
      if (
        mentionOpen &&
        mentionContainerRef.current &&
        !mentionContainerRef.current.contains(target) &&
        textareaRef.current !== target
      ) {
        setMentionOpen(false)
      }
    }
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setHeaderPopover(null)
        setMentionOpen(false)
      }
    }
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [headerPopover, mentionOpen])

  // Focus inline title input when entering edit mode
  useEffect(() => {
    if (!editingTitle) return
    const frame = window.requestAnimationFrame(() => {
      const input = titleInputRef.current
      if (input) {
        input.focus()
        input.select()
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [editingTitle])

  const agentById = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents])
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const topicById = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics])
  const messageById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages])

  const linkedProject = topic?.projectId ? (projectById.get(topic.projectId) ?? null) : null
  const leadAgent = topic ? (agentById.get(topic.leadAgentId) ?? agents[0] ?? null) : null

  const participantAgents = useMemo(() => {
    if (!topic) return []
    const seen = new Set<string>()
    const list: AgentProfile[] = []
    for (const id of [topic.leadAgentId, ...topic.participantAgentIds]) {
      if (seen.has(id)) continue
      const found = agentById.get(id)
      if (found) {
        seen.add(id)
        list.push(found)
      }
    }
    return list
  }, [topic, agentById])

  const activeStreamingTurn =
    streamingTurn && topic && streamingTurn.topicId === topic.id ? streamingTurn : null

  // Model selector options: AUTO + enabled configured models
  const modelOptions = useMemo<readonly OsSelectOption[]>(() => {
    const opts: OsSelectOption[] = [
      {
        value: '',
        label: 'AUTO',
        description: workspaceDefaultModelId
          ? isZh
            ? `自动路由 · 默认 ${workspaceDefaultModelId}`
            : `Auto route · Default ${workspaceDefaultModelId}`
          : isZh
            ? '自动路由最佳可用模型'
            : 'Auto-route best available model',
        badge: isZh ? '自动' : 'Auto'
      }
    ]
    const seen = new Set<string>()
    for (const provider of providers) {
      if (!provider.enabled) continue
      for (const model of provider.models) {
        if (seen.has(model.id)) continue
        seen.add(model.id)
        opts.push({
          value: model.id,
          label: model.name || model.id,
          description: provider.name,
          badge: provider.hasApiKey ? undefined : isZh ? '无密钥' : 'No key'
        })
      }
    }
    return opts
  }, [providers, workspaceDefaultModelId, isZh])

  // Categorized @ mention candidates
  const mentionGroups = useMemo(() => {
    const q = mentionQuery.trim().toLowerCase()
    const matches = (fields: readonly (string | undefined)[]): boolean => {
      if (!q) return true
      return fields.some((f) => (f ?? '').toLowerCase().includes(q))
    }

    const agentItems: MentionCandidate[] = agents
      .filter((a) => matches([a.name, a.displayName, a.title]))
      .slice(0, 6)
      .map((a) => ({
        kind: 'agent',
        id: a.id,
        label: a.name,
        insertLabel: a.name,
        subtitle: a.title,
        badge: a.roleKind === 'chief' ? (isZh ? '大总管' : 'Chief') : undefined,
        agent: a
      }))

    const topicItems: MentionCandidate[] = topics
      .filter((t) => matches([t.title, t.lastMessagePreview]))
      .slice(0, 6)
      .map((t) => ({
        kind: 'topic',
        id: t.id,
        label: `#${t.title}`,
        insertLabel: t.title,
        subtitle: t.lastMessagePreview || undefined
      }))

    const docItems: MentionCandidate[] = driveFiles
      .filter((d) => matches([String(d.docNumber), `#${d.docNumber}`, d.name, d.folderPath]))
      .slice(0, 6)
      .map((d) => ({
        kind: 'doc',
        id: d.id,
        label: `#${d.docNumber} ${d.name}`,
        insertLabel: String(d.docNumber),
        subtitle: d.folderPath
      }))

    const taskItems: MentionCandidate[] = tasks
      .filter((t) => matches([t.code, t.title, t.description]))
      .slice(0, 6)
      .map((t) => ({
        kind: 'task',
        id: t.id,
        label: `${t.code} ${t.title}`,
        insertLabel: t.code,
        subtitle: statusMeta(t.status, language).label,
        statusColor: statusMeta(t.status, language).color
      }))

    return [
      {
        key: 'agent',
        heading: isZh ? 'Agent 成员' : 'Agents',
        items: agentItems
      },
      {
        key: 'topic',
        heading: isZh ? '话题' : 'Topics',
        items: topicItems
      },
      {
        key: 'doc',
        heading: isZh ? '云盘文档' : 'Cloud Drive',
        items: docItems
      },
      {
        key: 'task',
        heading: isZh ? '任务' : 'Tasks',
        items: taskItems
      }
    ].filter((g) => g.items.length > 0)
  }, [agents, topics, driveFiles, tasks, mentionQuery, isZh, language])

  const flatMentionCandidates = useMemo(
    () => mentionGroups.flatMap((g) => g.items),
    [mentionGroups]
  )

  useEffect(() => {
    setMentionActiveIdx(0)
  }, [mentionQuery, mentionOpen])

  // Map OsMessage[] + activeStreamingTurn -> Kumi AgentMessage[]
  const agentMessages = useMemo<readonly AgentMessage[]>(() => {
    const list: AgentMessage[] = messages.map((msg) => {
      const matchedAgent = agentById.get(msg.authorId)
      const sourceTopic = msg.delegatedFromTopicId
        ? topicById.get(msg.delegatedFromTopicId)
        : undefined
      const delegatedByAgent = msg.delegatedFromAgentId
        ? agentById.get(msg.delegatedFromAgentId)
        : undefined

      const parts: AgentMessagePart[] = []

      if (msg.delegatedFromTopicId) {
        const sourceTitle = sourceTopic?.title ?? msg.delegatedFromTopicId
        parts.push({
          type: 'artifact',
          id: `${msg.id}-delegation`,
          artifact: {
            id: `delegation:${msg.delegatedFromTopicId}`,
            title: isZh ? `来自 #${sourceTitle} 委派` : `Delegated from #${sourceTitle}`,
            subtitle: delegatedByAgent
              ? isZh
                ? `由 ${delegatedByAgent.name} 跨话题派发 · 点击跳转来源话题`
                : `Dispatched by ${delegatedByAgent.name} · Jump to source topic`
              : isZh
                ? '跨话题转发 / 委派 · 点击查看来源话题'
                : 'Cross-topic handoff · Jump to source topic',
            icon: <CornerDownRight size={13.5} aria-hidden="true" />,
            meta: {
              kind: 'delegation',
              topicId: msg.delegatedFromTopicId,
              topicTitle: sourceTitle
            }
          }
        })
      }

      for (const tc of msg.toolCalls) {
        const toolPart: AgentToolCallPart = {
          type: 'tool-call',
          id: tc.id,
          name: tc.name,
          summary: tc.summary,
          status: tc.status,
          durationMs: tc.durationMs,
          input: tc.args,
          output: tc.result
        }
        parts.push(toolPart)
      }

      if (msg.content.trim().length > 0) {
        parts.push({
          type: 'text',
          id: `${msg.id}-text`,
          text: msg.content
        })
      }

      // Render cross-topic agent dispatch dispatches with full editorial layout instead of pill-shaped system chip.
      const effectiveRole: AgentMessage['role'] =
        msg.role === 'system' && msg.delegatedFromTopicId && msg.authorType === 'agent'
          ? 'assistant'
          : msg.role

      const avatarNode =
        effectiveRole === 'assistant' ? (
          <AgentAvatarBadge
            agent={
              matchedAgent ?? {
                name: msg.authorName,
                displayName: msg.authorName,
                avatar: msg.authorAvatar,
                color: '#4f46e5'
              }
            }
            size="sm"
          />
        ) : undefined

      return {
        id: msg.id,
        role: effectiveRole,
        parts,
        status: 'complete',
        authorLabel:
          effectiveRole === 'assistant' ? (matchedAgent?.name ?? msg.authorName) : msg.authorName,
        timestamp: formatRelativeTime(msg.createdAt, language),
        durationMs: msg.durationMs,
        avatar: avatarNode,
        attachments:
          msg.attachments.length > 0
            ? msg.attachments.map((att) => ({
                id: att.fileId,
                name: `#${att.docNumber} ${att.name}`,
                mimeType: att.mimeType,
                size: att.sizeBytes
              }))
            : undefined,
        meta:
          msg.modelId || msg.usage
            ? {
                model: msg.modelId,
                tokens: msg.usage?.totalTokens,
                cost:
                  msg.usage && msg.usage.costUsd > 0
                    ? `$${msg.usage.costUsd.toFixed(4)}`
                    : undefined
              }
            : undefined
      }
    })

    if (activeStreamingTurn) {
      const streamAgent = agentById.get(activeStreamingTurn.agentId)
      const streamParts: AgentMessagePart[] = []
      if (activeStreamingTurn.thinkingText.length > 0) {
        streamParts.push({
          type: 'reasoning',
          id: `stream-reasoning-${activeStreamingTurn.runId}`,
          title: isZh ? '正在思考' : 'Thinking',
          content: activeStreamingTurn.thinkingText,
          status: activeStreamingTurn.contentText.length > 0 ? 'complete' : 'streaming'
        })
      }
      for (const tc of activeStreamingTurn.toolCalls) {
        streamParts.push({
          type: 'tool-call',
          id: tc.id,
          name: tc.name,
          summary: tc.summary,
          status: tc.status,
          durationMs: tc.durationMs,
          input: tc.args,
          output: tc.result
        })
      }
      if (activeStreamingTurn.contentText.length > 0) {
        streamParts.push({
          type: 'text',
          id: `stream-text-${activeStreamingTurn.runId}`,
          text: activeStreamingTurn.contentText
        })
      }

      list.push({
        id: `streaming-${activeStreamingTurn.runId}`,
        role: 'assistant',
        status: 'streaming',
        authorLabel: streamAgent?.name ?? activeStreamingTurn.agentName,
        avatar: (
          <AgentAvatarBadge
            agent={
              streamAgent ?? {
                name: activeStreamingTurn.agentName,
                displayName: activeStreamingTurn.agentName,
                avatar: activeStreamingTurn.agentName.slice(0, 2).toUpperCase(),
                color: '#4f46e5'
              }
            }
            size="sm"
          />
        ),
        parts: streamParts,
        meta: activeStreamingTurn.modelId ? { model: activeStreamingTurn.modelId } : undefined
      })
    }

    return list
  }, [messages, activeStreamingTurn, agentById, topicById, isZh, language])

  const handleOpenArtifact = useCallback(
    (artifact: AgentArtifactRef) => {
      const meta = artifact.meta
      if (meta && meta.kind === 'delegation' && typeof meta.topicId === 'string') {
        const label = typeof meta.topicTitle === 'string' ? meta.topicTitle : meta.topicId
        if (onSelectTopic) {
          onSelectTopic(meta.topicId)
        } else {
          onEntityClick({ kind: 'topic', id: meta.topicId, label })
        }
      }
    },
    [onEntityClick, onSelectTopic]
  )

  const handleSaveMessageToDrive = useCallback(
    async (msg: OsMessage) => {
      if (!topic || savingMsgId === msg.id) return
      setSavingMsgId(msg.id)
      try {
        const timestampTag = new Date().toISOString().slice(0, 10)
        const safeTopic = topic.title.replace(/[/\\:*?"<>|]/g, '-').slice(0, 32)
        const docName = `${safeTopic}-${msg.authorName}-${timestampTag}.md`
        const created = await onSaveToDrive({
          name: docName,
          content: msg.content,
          projectId: topic.projectId,
          sourceTopicId: topic.id
        })
        setSavedMsgIds((prev) => {
          const next = new Set(prev)
          next.add(msg.id)
          return next
        })
        const docTag = created ? ` #${created.docNumber}` : ''
        notify(isZh ? `已另存为云盘文档${docTag}` : `Saved to Cloud Drive${docTag}`, 'success')
      } catch (err) {
        // Why: surface Drive save errors via toast instead of failing silently.
        notify(
          err instanceof Error
            ? err.message
            : isZh
              ? '保存云盘文档失败'
              : 'Failed to save to Drive',
          'error'
        )
      } finally {
        setSavingMsgId(null)
      }
    },
    [topic, savingMsgId, onSaveToDrive, notify, isZh]
  )

  const renderMessageActions = useCallback(
    (agentMsg: AgentMessage): ReactNode => {
      const sourceMsg = messageById.get(agentMsg.id)
      if (!sourceMsg || sourceMsg.role !== 'assistant') return null
      const isSaving = savingMsgId === sourceMsg.id
      const isSaved = savedMsgIds.has(sourceMsg.id)

      return (
        <div className="inline-flex items-center gap-0.5">
          <button
            type="button"
            title={isZh ? '转发至其他话题' : 'Forward to topic'}
            aria-label={isZh ? '转发至其他话题' : 'Forward to topic'}
            onClick={() => setForwardModalMsg(sourceMsg)}
            className={`inline-flex h-6 items-center gap-1 rounded-kumi-sm px-1.5 text-[11px] text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
          >
            <Forward size={12} aria-hidden="true" />
            <span className="hidden sm:inline">{isZh ? '转发' : 'Forward'}</span>
          </button>

          <button
            type="button"
            disabled={isSaving}
            title={isZh ? '另存为云盘 Markdown 文档' : 'Save as Cloud Drive document'}
            aria-label={isZh ? '另存为云盘文档' : 'Save to Cloud Drive'}
            onClick={() => {
              void handleSaveMessageToDrive(sourceMsg)
            }}
            className={`inline-flex h-6 items-center gap-1 rounded-kumi-sm px-1.5 text-[11px] text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            {isSaving ? (
              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
            ) : isSaved ? (
              <Check size={12} className="text-kumi-success" aria-hidden="true" />
            ) : (
              <FilePlus2 size={12} aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {isSaved ? (isZh ? '已存云盘' : 'Saved') : isZh ? '存云盘' : 'Save doc'}
            </span>
          </button>

          {sourceMsg.runId ? (
            <button
              type="button"
              title={isZh ? '查看执行链路追踪' : 'View execution trace'}
              aria-label={isZh ? '查看执行链路' : 'View run trace'}
              onClick={() => {
                if (sourceMsg.runId) onOpenRun(sourceMsg.runId)
              }}
              className={`inline-flex h-6 items-center gap-1 rounded-kumi-sm px-1.5 text-[11px] text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
            >
              <Activity size={12} aria-hidden="true" />
              <span className="hidden sm:inline">{isZh ? '执行链路' : 'Trace'}</span>
            </button>
          ) : null}
        </div>
      )
    },
    [messageById, savingMsgId, savedMsgIds, isZh, handleSaveMessageToDrive, onOpenRun]
  )

  const handleCommitTitle = async () => {
    if (!topic) return
    const next = titleDraft.trim()
    setEditingTitle(false)
    if (!next || next === topic.title) return
    try {
      await onUpdateTopic(topic.id, { title: next })
    } catch (err) {
      // Why: notify user if persisting renamed topic title fails.
      notify(
        err instanceof Error ? err.message : isZh ? '修改标题失败' : 'Failed to rename topic',
        'error'
      )
    }
  }

  const handleExportMarkdown = () => {
    if (!topic) return
    setHeaderPopover(null)
    const lines: string[] = [
      `# ${topic.title}`,
      '',
      `> Exported from Kumi OS · ${new Date().toISOString()}`,
      ''
    ]
    for (const msg of messages) {
      lines.push(`## ${msg.authorName} (${msg.createdAt})`)
      lines.push('')
      lines.push(msg.content)
      lines.push('')
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${topic.title.replace(/[/\\:*?"<>|]/g, '-') || 'topic'}.md`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    notify(isZh ? '已导出 Markdown 对话记录' : 'Exported Markdown transcript', 'success')
  }

  const handleExecuteConfirm = async () => {
    if (!topic || !confirmAction) return
    setConfirmBusy(true)
    try {
      if (confirmAction === 'clear') {
        await onClearMessages(topic.id)
        notify(isZh ? '已清空话题消息' : 'Topic messages cleared', 'info')
      } else {
        await onDeleteTopic(topic.id)
      }
      setConfirmAction(null)
    } catch (err) {
      // Why: report failure when clearing or deleting topic rejects.
      notify(err instanceof Error ? err.message : isZh ? '操作失败' : 'Operation failed', 'error')
    } finally {
      setConfirmBusy(false)
    }
  }

  // Insert selected @ mention at caret
  const handleSelectMentionCandidate = (candidate: MentionCandidate) => {
    const token = `[[${candidate.kind}:${candidate.id}|${candidate.insertLabel}]] `
    const el = textareaRef.current
    const caretPos = el ? (el.selectionStart ?? draft.length) : draft.length

    let nextDraft: string
    let nextCaret: number
    if (mentionTriggerStart !== null && mentionTriggerStart <= caretPos) {
      nextDraft = draft.slice(0, mentionTriggerStart) + token + draft.slice(caretPos)
      nextCaret = mentionTriggerStart + token.length
    } else {
      const before = draft.slice(0, caretPos)
      const needsSpace = before.length > 0 && !/\s$/.test(before)
      const insert = `${needsSpace ? ' ' : ''}${token}`
      nextDraft = before + insert + draft.slice(caretPos)
      nextCaret = before.length + insert.length
    }

    setDraft(nextDraft)
    setPendingMentions((prev) =>
      prev.some((m) => m.kind === candidate.kind && m.id === candidate.id)
        ? prev
        : [...prev, { kind: candidate.kind, id: candidate.id, label: candidate.insertLabel }]
    )
    setMentionOpen(false)
    setMentionTriggerStart(null)
    setMentionQuery('')

    window.requestAnimationFrame(() => {
      const textarea = textareaRef.current
      if (textarea) {
        textarea.focus()
        textarea.setSelectionRange(nextCaret, nextCaret)
      }
    })
  }

  const handleDraftChange = (ev: ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = ev.target.value
    const caret = ev.target.selectionStart ?? nextVal.length
    setDraft(nextVal)

    // Detect active @ trigger token immediately before caret
    const prefix = nextVal.slice(0, caret)
    const atMatch = /(^|[\s\n])@([^\s@\n]*)$/.exec(prefix)
    if (atMatch) {
      const queryText = atMatch[2] ?? ''
      const startIndex = caret - queryText.length - 1
      setMentionTriggerStart(startIndex)
      setMentionQuery(queryText)
      setMentionOpen(true)
    } else if (mentionTriggerStart !== null) {
      setMentionOpen(false)
      setMentionTriggerStart(null)
      setMentionQuery('')
    }
  }

  const handleRemovePendingMention = (target: MessageEntityMention) => {
    setPendingMentions((prev) =>
      prev.filter((m) => !(m.kind === target.kind && m.id === target.id))
    )
    const exactToken = `[[${target.kind}:${target.id}|${target.label}]]`
    setDraft((prev) => prev.replace(`${exactToken} `, '').replace(exactToken, ''))
  }

  const handleSend = async () => {
    if (!topic || activeStreamingTurn || sending) return
    const trimmed = draft.trim()
    if (!trimmed && pendingAttachments.length === 0) return

    const inlineMentions = extractInlineMentions(trimmed)
    const mergedMentions: MessageEntityMention[] = []
    const seenKeys = new Set<string>()
    for (const m of [...inlineMentions, ...pendingMentions]) {
      const key = `${m.kind}:${m.id}`
      if (seenKeys.has(key)) continue
      seenKeys.add(key)
      mergedMentions.push(m)
    }

    const attachmentsToSend = [...pendingAttachments]
    const modelToSend = selectedModelId ? selectedModelId : null

    setSending(true)
    setMentionOpen(false)
    setMentionTriggerStart(null)
    setMentionQuery('')
    setDraft('')
    setPendingAttachments([])
    setPendingMentions([])

    try {
      await onSendMessage({
        content: trimmed,
        mentions: mergedMentions,
        attachments: attachmentsToSend,
        modelId: modelToSend
      })
    } catch (err) {
      // Why: restore unsent draft/attachments on failure so user does not lose typed message.
      setDraft(trimmed)
      setPendingAttachments(attachmentsToSend)
      setPendingMentions(mergedMentions)
      notify(
        err instanceof Error ? err.message : isZh ? '发送失败' : 'Failed to send message',
        'error'
      )
    } finally {
      setSending(false)
    }
  }

  const handleComposerKeyDown = (ev: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (ev.nativeEvent.isComposing || isComposerComposingRef.current || ev.keyCode === 229) {
      return
    }

    if (mentionOpen && flatMentionCandidates.length > 0) {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault()
        setMentionActiveIdx((prev) => (prev + 1) % flatMentionCandidates.length)
        return
      }
      if (ev.key === 'ArrowUp') {
        ev.preventDefault()
        setMentionActiveIdx(
          (prev) => (prev - 1 + flatMentionCandidates.length) % flatMentionCandidates.length
        )
        return
      }
      if (ev.key === 'Enter' || ev.key === 'Tab') {
        ev.preventDefault()
        const picked = flatMentionCandidates[mentionActiveIdx]
        if (picked) handleSelectMentionCandidate(picked)
        return
      }
      if (ev.key === 'Escape') {
        ev.preventDefault()
        setMentionOpen(false)
        setMentionTriggerStart(null)
        return
      }
    }

    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault()
      void handleSend()
    }
  }

  const handleToggleVoice = () => {
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // Why: stopping an already-ended speech session can throw InvalidStateError in some browsers.
      }
      setListening(false)
      return
    }

    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      notify(
        isZh
          ? '当前浏览器不支持语音识别（SpeechRecognition）'
          : 'Speech recognition is not supported in this browser',
        'warning'
      )
      return
    }

    try {
      const recognition = new Ctor()
      recognition.lang = language
      recognition.continuous = false
      recognition.interimResults = false
      recognition.addEventListener('result', (ev) => {
        let transcript = ''
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const item = ev.results[i]
          const chunk = item?.[0]?.transcript
          if (chunk) transcript += chunk
        }
        const cleaned = transcript.trim()
        if (cleaned) {
          setDraft((prev) => (prev ? `${prev} ${cleaned}` : cleaned))
          textareaRef.current?.focus()
        }
      })
      recognition.addEventListener('error', (ev) => {
        setListening(false)
        notify(
          isZh
            ? `语音识别中断：${ev.error ?? '未知错误'}`
            : `Speech recognition error: ${ev.error ?? 'unknown'}`,
          'warning'
        )
      })
      recognition.addEventListener('end', () => {
        setListening(false)
        recognitionRef.current = null
      })
      recognitionRef.current = recognition
      setListening(true)
      recognition.start()
    } catch (err) {
      // Why: microphone permission denial or unsupported secure context throws synchronously on start().
      setListening(false)
      notify(
        err instanceof Error
          ? err.message
          : isZh
            ? '无法启动语音识别'
            : 'Could not start speech recognition',
        'warning'
      )
    }
  }

  const handleFileChange = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file || !topic) return

    if (file.size > MAX_UPLOAD_BYTES) {
      notify(isZh ? '单文件上限为 8 MB' : 'Maximum single file size is 8 MB', 'warning')
      return
    }

    setUploadingFile(true)
    try {
      const dotIdx = file.name.lastIndexOf('.')
      const extension = dotIdx >= 0 ? file.name.slice(dotIdx + 1).toLowerCase() : 'txt'
      const mimeType =
        file.type ||
        (TEXT_FILE_EXTENSIONS.has(extension) ? 'text/plain' : 'application/octet-stream')
      const isText =
        TEXT_FILE_EXTENSIONS.has(extension) ||
        mimeType.startsWith('text/') ||
        mimeType === 'application/json'

      const payload = isText
        ? {
            name: file.name,
            mimeType,
            extension,
            content: await file.text(),
            projectId: topic.projectId,
            sourceTopicId: topic.id
          }
        : {
            name: file.name,
            mimeType,
            extension,
            base64Data: await readFileAsBase64(file),
            projectId: topic.projectId,
            sourceTopicId: topic.id
          }

      const uploaded = onUploadFileToDrive
        ? await onUploadFileToDrive(payload)
        : await createDriveFile(payload)

      setPendingAttachments((prev) => [
        ...prev,
        {
          fileId: uploaded.id,
          docNumber: uploaded.docNumber,
          name: uploaded.name,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes
        }
      ])
      notify(
        isZh ? `已上传至云盘 #${uploaded.docNumber}` : `Uploaded to Drive #${uploaded.docNumber}`,
        'success'
      )
    } catch (err) {
      // Why: report file read or Cloud Drive upload errors clearly to the user.
      notify(
        err instanceof Error ? err.message : isZh ? '文件上传失败' : 'File upload failed',
        'error'
      )
    } finally {
      setUploadingFile(false)
    }
  }

  const settingsLeadOptions = useMemo<readonly OsSelectOption[]>(
    () =>
      agents.map((a) => ({
        value: a.id,
        label: a.name,
        badge: a.roleKind === 'chief' ? (isZh ? '大总管' : 'Chief') : undefined
      })),
    [agents, isZh]
  )

  const settingsProjectOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: '', label: isZh ? '无关联项目' : 'No project' },
      ...projects.map((p) => ({ value: p.id, label: p.name }))
    ],
    [projects, isZh]
  )

  const settingsFolderOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: '', label: isZh ? '无目录（其他）' : 'No folder (Other)' },
      ...folders.map((f) => ({ value: f.id, label: f.name }))
    ],
    [folders, isZh]
  )

  if (!topic) {
    return (
      <section
        aria-label={isZh ? '话题对话区' : 'Topic conversation'}
        className="flex h-full w-full flex-col items-center justify-center bg-kumi-surface px-6 text-center text-kumi-fg"
      >
        <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted">
          <Hash size={20} aria-hidden="true" />
        </div>
        <h2 className="text-sm font-semibold text-kumi-fg">
          {isZh ? '选择一个话题开始协作' : 'Select a topic to start collaborating'}
        </h2>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-kumi-fg-muted">
          {isZh
            ? '从左侧导航选择已有话题，或点击「+ 新建」创建新的多 Agent 协作会话。'
            : 'Pick an existing topic from the sidebar or click "+ New" to start a multi-agent conversation.'}
        </p>
        {!rightDrawerOpen ? (
          <button
            type="button"
            onClick={onOpenRightDrawer}
            className={`mt-4 inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
          >
            <PanelRightOpen size={13.5} aria-hidden="true" />
            <span>{isZh ? '打开看板' : 'Open Board'}</span>
          </button>
        ) : null}
      </section>
    )
  }

  const canSend = (draft.trim().length > 0 || pendingAttachments.length > 0) && !sending

  return (
    <section
      aria-label={topic.title}
      className="relative flex h-full w-full min-w-0 flex-col overflow-hidden bg-kumi-surface text-kumi-fg"
    >
      {/* 1. Top Header Bar (44px clean hairline border-b) */}
      <header className="flex h-11 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Hash size={15} className="flex-shrink-0 text-kumi-fg-muted" aria-hidden="true" />

          {editingTitle ? (
            <input
              ref={titleInputRef}
              type="text"
              value={titleDraft}
              aria-label={isZh ? '编辑话题标题' : 'Edit topic title'}
              onChange={(ev) => setTitleDraft(ev.target.value)}
              onCompositionStart={() => {
                isTitleComposingRef.current = true
              }}
              onCompositionEnd={() => {
                isTitleComposingRef.current = false
              }}
              onBlur={() => {
                void handleCommitTitle()
              }}
              onKeyDown={(ev) => {
                if (
                  ev.nativeEvent.isComposing ||
                  isTitleComposingRef.current ||
                  ev.keyCode === 229
                ) {
                  return
                }
                if (ev.key === 'Enter') {
                  ev.preventDefault()
                  void handleCommitTitle()
                } else if (ev.key === 'Escape') {
                  ev.preventDefault()
                  setEditingTitle(false)
                  setTitleDraft(topic.title)
                }
              }}
              className={`h-7 min-w-[120px] max-w-[260px] rounded-kumi-sm border border-kumi-ring bg-kumi-surface px-2 text-[13.5px] font-semibold text-kumi-fg ${KUMI_FOCUS_RING}`}
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitleDraft(topic.title)
                setEditingTitle(true)
              }}
              title={isZh ? '点击重命名话题' : 'Click to rename topic'}
              className={`max-w-[240px] truncate rounded-kumi-sm px-1 py-0.5 text-start text-[13.5px] font-semibold tracking-tight text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
            >
              {topic.title}
            </button>
          )}

          {linkedProject ? (
            <button
              type="button"
              onClick={() => {
                if (onSelectProject) {
                  onSelectProject(linkedProject.id)
                } else {
                  onEntityClick({
                    kind: 'project',
                    id: linkedProject.id,
                    label: linkedProject.name
                  })
                }
              }}
              title={linkedProject.description || linkedProject.name}
              className={`hidden items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface-subtle/80 px-2 py-0.5 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:text-kumi-fg sm:inline-flex ${KUMI_FOCUS_RING}`}
            >
              <ProjectIconBadge project={linkedProject} size="xs" />
              <span className="max-w-[100px] truncate">{linkedProject.name}</span>
            </button>
          ) : null}

          {leadAgent ? (
            <button
              type="button"
              onClick={() => onOpenAgent(leadAgent.id)}
              title={
                isZh
                  ? `主控 Agent：${leadAgent.displayName}（点击查看详情）`
                  : `Lead Agent: ${leadAgent.displayName} (click for profile)`
              }
              className={`hidden items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface px-2 py-0.5 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover md:inline-flex ${KUMI_FOCUS_RING}`}
            >
              <AgentAvatarBadge agent={leadAgent} size="xs" />
              <span className="max-w-[110px] truncate">{leadAgent.name}</span>
            </button>
          ) : null}
        </div>

        <div ref={headerMenuRef} className="relative flex flex-shrink-0 items-center gap-1.5">
          {/* Participant agent mini-avatars */}
          {participantAgents.length > 0 ? (
            <div className="hidden items-center gap-0.5 pe-1 sm:flex">
              {participantAgents.slice(0, 4).map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => onOpenAgent(agent.id)}
                  title={agent.displayName}
                  aria-label={agent.displayName}
                  className={`rounded-full ring-2 ring-kumi-surface transition-transform hover:z-10 hover:scale-105 ${KUMI_FOCUS_RING}`}
                >
                  <AgentAvatarBadge agent={agent} size="sm" />
                </button>
              ))}
              {participantAgents.length > 4 ? (
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-kumi-border bg-kumi-surface-subtle text-[9.5px] font-semibold text-kumi-fg-muted ring-2 ring-kumi-surface">
                  +{participantAgents.length - 4}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Topic Settings Popover Trigger */}
          <button
            type="button"
            aria-label={isZh ? '话题设置' : 'Topic settings'}
            title={isZh ? '话题设置' : 'Topic settings'}
            aria-haspopup="dialog"
            aria-expanded={headerPopover === 'settings'}
            onClick={() => setHeaderPopover((prev) => (prev === 'settings' ? null : 'settings'))}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md transition-colors ${KUMI_FOCUS_RING} ${
              headerPopover === 'settings'
                ? 'bg-kumi-surface-subtle text-kumi-fg'
                : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <SlidersHorizontal size={14.5} aria-hidden="true" />
          </button>

          {/* More Actions Popover Trigger */}
          <button
            type="button"
            aria-label={isZh ? '更多话题操作' : 'More topic actions'}
            title={isZh ? '更多操作' : 'More actions'}
            aria-haspopup="menu"
            aria-expanded={headerPopover === 'more'}
            onClick={() => setHeaderPopover((prev) => (prev === 'more' ? null : 'more'))}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md transition-colors ${KUMI_FOCUS_RING} ${
              headerPopover === 'more'
                ? 'bg-kumi-surface-subtle text-kumi-fg'
                : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <MoreVertical size={14.5} aria-hidden="true" />
          </button>

          {/* Reopen Right Drawer button when closed */}
          {!rightDrawerOpen ? (
            <button
              type="button"
              onClick={onOpenRightDrawer}
              title={isZh ? '展开右侧看板' : 'Open right board drawer'}
              className={`ms-0.5 inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
            >
              <PanelRightOpen size={13.5} aria-hidden="true" />
              <span>{isZh ? '看板' : 'Board'}</span>
            </button>
          ) : null}

          {/* Topic Settings Popover */}
          {headerPopover === 'settings' ? (
            <div
              role="dialog"
              aria-label={isZh ? '话题配置' : 'Topic configuration'}
              className="absolute end-0 top-full z-40 mt-1.5 w-72 space-y-3 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-3.5 shadow-kumi-md"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-kumi-fg">
                  {isZh ? '话题协作设置' : 'Topic Settings'}
                </span>
                <button
                  type="button"
                  aria-label={isZh ? '关闭' : 'Close'}
                  onClick={() => setHeaderPopover(null)}
                  className={`inline-flex h-5 w-5 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
                >
                  <X size={12.5} aria-hidden="true" />
                </button>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-medium text-kumi-fg-muted">
                  {isZh ? '主控 Agent' : 'Lead Agent'}
                </span>
                <OsSelect
                  value={topic.leadAgentId}
                  options={settingsLeadOptions}
                  onChange={(val) => {
                    if (val) void onUpdateTopic(topic.id, { leadAgentId: val })
                  }}
                  ariaLabel={isZh ? '主控 Agent' : 'Lead Agent'}
                  size="xs"
                  className="w-full"
                />
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-medium text-kumi-fg-muted">
                  {isZh ? '所属项目' : 'Linked Project'}
                </span>
                <OsSelect
                  value={topic.projectId ?? ''}
                  options={settingsProjectOptions}
                  onChange={(val) => {
                    void onUpdateTopic(topic.id, { projectId: val || null })
                  }}
                  ariaLabel={isZh ? '所属项目' : 'Linked Project'}
                  size="xs"
                  className="w-full"
                />
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-medium text-kumi-fg-muted">
                  {isZh ? '所属目录' : 'Folder'}
                </span>
                <OsSelect
                  value={topic.folderId ?? ''}
                  options={settingsFolderOptions}
                  onChange={(val) => {
                    void onUpdateTopic(topic.id, { folderId: val || null })
                  }}
                  ariaLabel={isZh ? '所属目录' : 'Folder'}
                  size="xs"
                  className="w-full"
                />
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-kumi-border pt-2.5">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-kumi-fg">
                    {isZh ? '自动模型路由' : 'Auto-route model'}
                  </div>
                  <div className="text-[10.5px] text-kumi-fg-muted">
                    {isZh ? '按任务复杂度自动选择模型' : 'Route automatically per request'}
                  </div>
                </div>
                <OsToggleSwitch
                  checked={topic.autoRoute}
                  onChange={(next) => {
                    void onUpdateTopic(topic.id, { autoRoute: next })
                  }}
                  ariaLabel={isZh ? '自动模型路由' : 'Auto-route model'}
                />
              </div>
            </div>
          ) : null}

          {/* More Actions Popover */}
          {headerPopover === 'more' ? (
            <div
              role="menu"
              className="absolute end-0 top-full z-40 mt-1.5 w-44 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-1 shadow-kumi-md"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setHeaderPopover(null)
                  void onUpdateTopic(topic.id, { pinned: !topic.pinned })
                }}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2.5 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                {topic.pinned ? (
                  <PinOff size={13} className="text-kumi-fg-muted" aria-hidden="true" />
                ) : (
                  <Pin size={13} className="text-kumi-fg-muted" aria-hidden="true" />
                )}
                <span>
                  {topic.pinned
                    ? isZh
                      ? '取消置顶'
                      : 'Unpin topic'
                    : isZh
                      ? '置顶话题'
                      : 'Pin topic'}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={handleExportMarkdown}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2.5 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                <Download size={13} className="text-kumi-fg-muted" aria-hidden="true" />
                <span>{isZh ? '导出 Markdown' : 'Export Markdown'}</span>
              </button>

              <div className="my-1 border-t border-kumi-border" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setHeaderPopover(null)
                  setConfirmAction('clear')
                }}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2.5 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                <Eraser size={13} className="text-kumi-fg-muted" aria-hidden="true" />
                <span>{isZh ? '清空消息' : 'Clear messages'}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setHeaderPopover(null)
                  setConfirmAction('delete')
                }}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2.5 py-1.5 text-start text-xs text-kumi-danger hover:bg-kumi-danger/10 ${KUMI_FOCUS_RING}`}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>{isZh ? '删除话题' : 'Delete topic'}</span>
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {/* 2. Main Conversation Stream (powered by Kumi AgentThread) */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {messagesLoading && messages.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-kumi-fg-muted">
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            <span>{isZh ? '正在加载话题消息…' : 'Loading conversation…'}</span>
          </div>
        ) : (
          <AgentThread
            messages={agentMessages}
            collapseLongMessages={{ maxHeight: 260, minChars: 480 }}
            onEntityClick={(entity) => onEntityClick(entity)}
            onOpenArtifact={handleOpenArtifact}
            renderMessageActions={renderMessageActions}
            labels={isZh ? ZH_THREAD_LABELS : undefined}
            emptyState={
              <div className="mx-auto flex max-w-md flex-col items-center py-8 text-center">
                {leadAgent ? (
                  <div className="mb-3">
                    <AgentAvatarBadge agent={leadAgent} size="md" />
                  </div>
                ) : (
                  <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full border border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted">
                    <Sparkles size={18} aria-hidden="true" />
                  </div>
                )}
                <h3 className="text-sm font-semibold text-kumi-fg">
                  {isZh
                    ? `开始在 #${topic.title} 中协作`
                    : `Start collaborating in #${topic.title}`}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-kumi-fg-muted">
                  {leadAgent
                    ? isZh
                      ? `由 ${leadAgent.displayName} 主控，输入 @ 可引用 Agent、话题、云盘文档与任务。`
                      : `Led by ${leadAgent.displayName}. Type @ to reference agents, topics, Drive docs, or tasks.`
                    : isZh
                      ? '输入 @ 可随时引用 Agent、云盘文档、任务或其他话题。'
                      : 'Type @ anytime to mention agents, Drive docs, tasks, or topics.'}
                </p>
              </div>
            }
          />
        )}

        {/* Local Feedback Toast */}
        {localToast ? (
          <div
            role="status"
            aria-live="polite"
            className={`pointer-events-none absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-full border px-3 py-1.5 text-xs font-medium shadow-kumi-md backdrop-blur-sm ${
              localToast.tone === 'error'
                ? 'border-kumi-danger/30 bg-kumi-surface text-kumi-danger'
                : localToast.tone === 'warning'
                  ? 'border-kumi-warning/30 bg-kumi-surface text-kumi-warning'
                  : localToast.tone === 'success'
                    ? 'border-kumi-success/30 bg-kumi-surface text-kumi-success'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg'
            }`}
          >
            {localToast.text}
          </div>
        ) : null}
      </div>

      {/* 3. Honest Zero-Key Notice Banner + Inline Error Banner */}
      <div className="mx-auto w-full max-w-[780px] flex-shrink-0 space-y-2 px-4 pt-1">
        {!hasAnyApiKey ? (
          <div
            role={inlineError?.code === 'NEEDS_API_KEY' ? 'alert' : undefined}
            className={`flex flex-wrap items-center justify-between gap-2 rounded-kumi-lg border px-3.5 py-2 text-xs transition-colors ${
              inlineError?.code === 'NEEDS_API_KEY'
                ? 'border-kumi-warning/60 bg-kumi-warning/14 ring-1 ring-kumi-warning/30'
                : 'border-kumi-warning/30 bg-kumi-warning/8'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2 text-kumi-fg">
              <KeyRound size={14} className="flex-shrink-0 text-kumi-warning" aria-hidden="true" />
              <span className="leading-snug text-kumi-fg/90">
                {inlineError?.code === 'NEEDS_API_KEY'
                  ? inlineError.message
                  : isZh
                    ? '尚未配置模型 API Key。真实 pi-agent-core 执行需配置 OpenAI / Anthropic / Gemini / DeepSeek 或兼容接口密钥。'
                    : 'No model API key configured yet. Real pi-agent-core execution requires an OpenAI, Anthropic, Gemini, DeepSeek, or compatible key.'}
              </span>
            </div>
            <div className="flex flex-shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenProviders}
                className={`inline-flex h-7 flex-shrink-0 items-center gap-1 rounded-kumi-md border border-kumi-warning/40 bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                <span>{isZh ? '配置模型与密钥' : 'Configure Models & Keys'}</span>
              </button>
              {inlineError?.code === 'NEEDS_API_KEY' && onDismissError ? (
                <button
                  type="button"
                  aria-label={isZh ? '关闭提示' : 'Dismiss notice'}
                  onClick={onDismissError}
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {inlineError && !(inlineError.code === 'NEEDS_API_KEY' && !hasAnyApiKey) ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-kumi-lg border border-kumi-danger/30 bg-kumi-danger/8 px-3.5 py-2 text-xs text-kumi-danger"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <AlertCircle size={14} className="flex-shrink-0" aria-hidden="true" />
              <span className="leading-snug">{inlineError.message}</span>
            </div>
            <div className="flex flex-shrink-0 items-center gap-1.5">
              {inlineError.code === 'NEEDS_API_KEY' ? (
                <button
                  type="button"
                  onClick={onOpenProviders}
                  className={`inline-flex h-6.5 items-center rounded-kumi-md bg-kumi-accent px-2.5 text-[11px] font-medium text-kumi-accent-fg hover:opacity-90 ${KUMI_FOCUS_RING}`}
                >
                  {isZh ? '去配置密钥' : 'Configure API Key'}
                </button>
              ) : null}
              {onDismissError ? (
                <button
                  type="button"
                  aria-label={isZh ? '关闭错误提示' : 'Dismiss error'}
                  onClick={onDismissError}
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-danger/80 hover:bg-kumi-danger/10 hover:text-kumi-danger ${KUMI_FOCUS_RING}`}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* 4. Bottom Composer Card */}
      <div className="mx-auto w-full max-w-[780px] flex-shrink-0 px-4 pt-2 pb-3.5">
        <div className="relative rounded-[16px] border border-kumi-border bg-kumi-surface shadow-kumi-sm transition-colors focus-within:border-kumi-border-strong">
          {/* Floating @ Mention Picker */}
          {mentionOpen ? (
            <div
              ref={mentionContainerRef}
              role="listbox"
              aria-label={isZh ? '引用工作区对象' : 'Mention workspace entities'}
              className="absolute start-0 bottom-full z-40 mb-2 max-h-72 w-full max-w-md overflow-y-auto rounded-kumi-lg border border-kumi-border bg-kumi-surface p-1.5 shadow-kumi-md"
            >
              <div className="flex items-center justify-between gap-2 border-b border-kumi-border px-2 pb-1.5 mb-1">
                <span className="text-[11px] font-semibold text-kumi-fg-muted">
                  {isZh ? '引用 Agent / 话题 / 云盘 / 任务' : 'Mention Agent / Topic / Doc / Task'}
                </span>
                {mentionTriggerStart === null ? (
                  <input
                    type="text"
                    autoFocus
                    value={mentionQuery}
                    onChange={(ev) => setMentionQuery(ev.target.value)}
                    placeholder={isZh ? '过滤…' : 'Filter…'}
                    className={`h-6 w-32 rounded border border-kumi-border bg-kumi-surface-subtle px-2 text-[11px] text-kumi-fg ${KUMI_FOCUS_RING}`}
                  />
                ) : null}
              </div>

              {mentionGroups.length === 0 ? (
                <p className="px-2.5 py-3 text-center text-xs text-kumi-fg-muted">
                  {isZh ? '没有匹配的对象' : 'No matching items'}
                </p>
              ) : (
                (() => {
                  let runningIndex = 0
                  return mentionGroups.map((group) => (
                    <div key={group.key} className="mb-1 last:mb-0">
                      <div className="px-2 py-1 text-[10px] font-semibold tracking-wide text-kumi-fg-muted uppercase">
                        {group.heading}
                      </div>
                      {group.items.map((item) => {
                        const idx = runningIndex
                        runningIndex += 1
                        const active = idx === mentionActiveIdx
                        return (
                          <button
                            key={`${item.kind}:${item.id}`}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onMouseEnter={() => setMentionActiveIdx(idx)}
                            onMouseDown={(ev) => {
                              ev.preventDefault()
                              handleSelectMentionCandidate(item)
                            }}
                            className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs transition-colors ${
                              active
                                ? 'bg-kumi-surface-subtle text-kumi-fg'
                                : 'text-kumi-fg/90 hover:bg-kumi-surface-hover'
                            }`}
                          >
                            {item.kind === 'agent' && item.agent ? (
                              <AgentAvatarBadge agent={item.agent} size="xs" />
                            ) : item.kind === 'topic' ? (
                              <Hash
                                size={13}
                                className="flex-shrink-0 text-kumi-info"
                                aria-hidden="true"
                              />
                            ) : item.kind === 'doc' ? (
                              <FileText
                                size={13}
                                className="flex-shrink-0 text-kumi-ring"
                                aria-hidden="true"
                              />
                            ) : (
                              <span
                                aria-hidden="true"
                                className="inline-flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center"
                              >
                                <CheckSquare
                                  size={12.5}
                                  style={{ color: item.statusColor ?? 'var(--kumi-warning)' }}
                                />
                              </span>
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium">{item.label}</span>
                              {item.subtitle ? (
                                <span className="block truncate text-[10.5px] text-kumi-fg-muted">
                                  {item.subtitle}
                                </span>
                              ) : null}
                            </span>
                            {item.badge ? (
                              <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] text-kumi-fg-muted">
                                {item.badge}
                              </span>
                            ) : null}
                          </button>
                        )
                      })}
                    </div>
                  ))
                })()
              )}
            </div>
          ) : null}

          {/* Pending Attachments & Mentions Row */}
          {pendingAttachments.length > 0 || pendingMentions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-kumi-border/60 px-3 pt-2.5 pb-2">
              {pendingAttachments.map((att) => (
                <span
                  key={att.fileId}
                  className="inline-flex max-w-[220px] items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2.5 py-0.5 text-[11px] text-kumi-fg"
                >
                  <FileText
                    size={11.5}
                    className="flex-shrink-0 text-kumi-ring"
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium">
                    #{att.docNumber} {att.name}
                  </span>
                  <span className="flex-shrink-0 text-[10px] text-kumi-fg-muted">
                    {formatBytes(att.sizeBytes)}
                  </span>
                  <button
                    type="button"
                    aria-label={isZh ? `移除附件 ${att.name}` : `Remove attachment ${att.name}`}
                    onClick={() =>
                      setPendingAttachments((prev) =>
                        prev.filter((item) => item.fileId !== att.fileId)
                      )
                    }
                    className={`inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
                  >
                    <X size={10.5} aria-hidden="true" />
                  </button>
                </span>
              ))}

              {pendingMentions.map((m) => (
                <span
                  key={`${m.kind}:${m.id}`}
                  className="inline-flex max-w-[190px] items-center gap-1 rounded-full border border-kumi-ring/25 bg-kumi-ring/10 px-2 py-0.5 text-[11px] font-medium text-kumi-fg"
                >
                  <span className="truncate">
                    {m.kind === 'agent'
                      ? `@${m.label}`
                      : m.kind === 'doc'
                        ? `#${m.label}`
                        : m.kind === 'topic'
                          ? `#${m.label}`
                          : m.label}
                  </span>
                  <button
                    type="button"
                    aria-label={isZh ? `移除引用 ${m.label}` : `Remove mention ${m.label}`}
                    onClick={() => handleRemovePendingMention(m)}
                    className={`inline-flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-full text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
                  >
                    <X size={10} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          {/* Auto-growing Textarea */}
          <div className="px-3.5 pt-2.5 pb-1">
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={handleDraftChange}
              onKeyDown={handleComposerKeyDown}
              onCompositionStart={() => {
                isComposerComposingRef.current = true
              }}
              onCompositionEnd={() => {
                isComposerComposingRef.current = false
              }}
              placeholder={isZh ? '有什么可以帮你的?' : 'How can I help you?'}
              aria-label={isZh ? '发送消息' : 'Message input'}
              className="block max-h-[180px] min-h-[44px] w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-kumi-fg placeholder:text-kumi-fg-muted/75 focus:outline-none"
            />
          </div>

          {/* Bottom Composer Toolbar */}
          <div className="flex items-center justify-between gap-2 px-2.5 pt-1 pb-2">
            <div className="flex min-w-0 items-center gap-1">
              {/* Hidden File Upload Input */}
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(ev) => {
                  void handleFileChange(ev)
                }}
              />

              {/* Voice Input Button */}
              <button
                type="button"
                onClick={handleToggleVoice}
                title={
                  listening
                    ? isZh
                      ? '停止语音输入'
                      : 'Stop voice input'
                    : isZh
                      ? '语音输入'
                      : 'Voice input'
                }
                aria-label={isZh ? '语音输入' : 'Voice input'}
                aria-pressed={listening}
                className={`inline-flex h-7.5 w-7.5 items-center justify-center rounded-full transition-colors ${KUMI_FOCUS_RING} ${
                  listening
                    ? 'bg-kumi-danger/15 text-kumi-danger ring-2 ring-kumi-danger/35'
                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                {listening ? (
                  <MicOff size={15} aria-hidden="true" />
                ) : (
                  <Mic size={15} aria-hidden="true" />
                )}
              </button>

              {/* File Upload Button */}
              <button
                type="button"
                disabled={uploadingFile}
                onClick={() => fileInputRef.current?.click()}
                title={isZh ? '上传文件到云盘并附加' : 'Upload file to Drive and attach'}
                aria-label={isZh ? '上传文件附件' : 'Upload file attachment'}
                className={`inline-flex h-7.5 w-7.5 items-center justify-center rounded-full text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-50 ${KUMI_FOCUS_RING}`}
              >
                {uploadingFile ? (
                  <Loader2 size={14.5} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Paperclip size={15} aria-hidden="true" />
                )}
              </button>

              {/* @ Mention Trigger Button */}
              <button
                type="button"
                onClick={() => {
                  setMentionTriggerStart(null)
                  setMentionQuery('')
                  setMentionOpen((prev) => !prev)
                }}
                title={isZh ? '引用 Agent、话题、云盘文档或任务 (@)' : 'Mention entity (@)'}
                aria-label={isZh ? '引用对象' : 'Mention entity'}
                aria-expanded={mentionOpen}
                className={`inline-flex h-7.5 w-7.5 items-center justify-center rounded-full transition-colors ${KUMI_FOCUS_RING} ${
                  mentionOpen
                    ? 'bg-kumi-surface-subtle text-kumi-fg'
                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <AtSign size={15} aria-hidden="true" />
              </button>

              <span className="mx-1 h-4 w-px bg-kumi-border" aria-hidden="true" />

              {/* Model Selector (opens upward so it never clips at bottom of viewport) */}
              <OsSelect
                value={selectedModelId}
                options={modelOptions}
                onChange={setSelectedModelId}
                ariaLabel={isZh ? '选择对话模型' : 'Select model'}
                size="xs"
                className="min-w-[86px] max-w-[172px] [&>[role=listbox]]:top-auto [&>[role=listbox]]:bottom-full [&>[role=listbox]]:mt-0 [&>[role=listbox]]:mb-1.5 [&>[role=listbox]]:w-64"
              />
            </div>

            {/* Right Control: Circular Stop or Send */}
            {activeStreamingTurn ? (
              <button
                type="button"
                onClick={() => {
                  void onAbortRun(activeStreamingTurn.runId)
                }}
                title={isZh ? '停止生成' : 'Stop generating'}
                aria-label={isZh ? '停止生成' : 'Stop generating'}
                className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-kumi-danger text-white shadow-xs transition-opacity hover:opacity-90 ${KUMI_FOCUS_RING}`}
              >
                <Square size={12.5} fill="currentColor" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!canSend}
                onClick={() => {
                  void handleSend()
                }}
                title={isZh ? '发送 (Enter)' : 'Send (Enter)'}
                aria-label={isZh ? '发送消息' : 'Send message'}
                className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-kumi-accent text-kumi-accent-fg shadow-xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35 ${KUMI_FOCUS_RING}`}
              >
                {sending ? (
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowUp size={15.5} aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Forward Message Modal */}
      <ForwardMessageModal
        language={language}
        sourceTopic={topic}
        message={forwardModalMsg}
        topics={topics}
        onClose={() => setForwardModalMsg(null)}
        onForward={async (targetTopicId, note) => {
          if (!forwardModalMsg) return
          await onForwardMessage({
            sourceTopicId: topic.id,
            targetTopicId,
            messageId: forwardModalMsg.id,
            note: note || undefined
          })
          const targetTopic = topicById.get(targetTopicId)
          notify(
            isZh
              ? `已转发至 #${targetTopic?.title ?? targetTopicId}`
              : `Forwarded to #${targetTopic?.title ?? targetTopicId}`,
            'success'
          )
        }}
      />

      {/* Confirm Clear Messages / Delete Topic Modal */}
      <OsModal
        open={confirmAction !== null}
        title={
          confirmAction === 'clear'
            ? isZh
              ? '清空当前话题消息'
              : 'Clear Topic Messages'
            : isZh
              ? '删除当前话题'
              : 'Delete Topic'
        }
        onClose={() => {
          if (!confirmBusy) setConfirmAction(null)
        }}
        maxWidth="max-w-sm"
      >
        <p className="text-xs leading-relaxed text-kumi-fg-muted">
          {confirmAction === 'clear'
            ? isZh
              ? `确定要清空「#${topic.title}」中的全部聊天记录吗？云盘文档与看板任务不受影响。`
              : `Clear all messages in "#${topic.title}"? Cloud Drive files and tasks will remain intact.`
            : isZh
              ? `确定要永久删除话题「#${topic.title}」及其全部消息吗？`
              : `Permanently delete topic "#${topic.title}" and all of its messages?`}
        </p>
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={confirmBusy}
            onClick={() => setConfirmAction(null)}
            className={`inline-flex h-8 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={confirmBusy}
            onClick={() => {
              void handleExecuteConfirm()
            }}
            className={`inline-flex h-8 items-center rounded-kumi-md bg-kumi-danger px-3 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            {confirmBusy
              ? isZh
                ? '处理中…'
                : 'Working…'
              : confirmAction === 'clear'
                ? isZh
                  ? '确认清空'
                  : 'Clear'
                : isZh
                  ? '确认删除'
                  : 'Delete'}
          </button>
        </div>
      </OsModal>
    </section>
  )
}

function ForwardMessageModal({
  language,
  sourceTopic,
  message,
  topics,
  onClose,
  onForward
}: {
  readonly language: OsLanguage
  readonly sourceTopic: Topic
  readonly message: OsMessage | null
  readonly topics: readonly Topic[]
  readonly onClose: () => void
  readonly onForward: (targetTopicId: string, note: string) => Promise<void>
}): ReactNode {
  const isZh = language === 'zh-CN'
  const [targetTopicId, setTargetTopicId] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  const targetOptions = useMemo<readonly OsSelectOption[]>(() => {
    const others = topics.filter((t) => t.id !== sourceTopic.id)
    const list = others.length > 0 ? others : topics
    return list.map((t) => ({
      value: t.id,
      label: `#${t.title}`,
      description: t.lastMessagePreview || undefined
    }))
  }, [topics, sourceTopic.id])

  useEffect(() => {
    if (!message) return
    setTargetTopicId(targetOptions[0]?.value ?? '')
    setNote('')
    setErrorText(null)
  }, [message, targetOptions])

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!targetTopicId) {
      setErrorText(isZh ? '请选择目标话题' : 'Please select a target topic')
      return
    }
    setSubmitting(true)
    setErrorText(null)
    try {
      await onForward(targetTopicId, note.trim())
      onClose()
    } catch (err) {
      // Why: display forwarding error in modal so user can retry or choose another topic.
      setErrorText(err instanceof Error ? err.message : isZh ? '转发失败' : 'Forward failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <OsModal
      open={message !== null}
      title={isZh ? '转发消息至话题' : 'Forward Message to Topic'}
      subtitle={
        isZh
          ? `保留来源话题 #${sourceTopic.title} 的委派溯源标签`
          : `Preserves cross-topic delegation link from #${sourceTopic.title}`
      }
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <form onSubmit={(ev) => void handleSubmit(ev)} className="space-y-3.5">
        <div>
          <span className="mb-1 block text-xs font-medium text-kumi-fg">
            {isZh ? '目标话题' : 'Target Topic'}
          </span>
          <OsSelect
            value={targetTopicId}
            options={targetOptions}
            onChange={setTargetTopicId}
            ariaLabel={isZh ? '选择目标话题' : 'Select target topic'}
            className="w-full"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-kumi-fg">
            {isZh ? '附言说明（可选）' : 'Note (optional)'}
          </label>
          <textarea
            rows={2}
            value={note}
            onChange={(ev) => setNote(ev.target.value)}
            placeholder={
              isZh
                ? '例如：请 @Senior Developer 按此报告落实改造…'
                : 'e.g., Please follow up on these findings…'
            }
            className={`w-full resize-none rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-1.5 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
        </div>

        {message ? (
          <div className="rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/70 p-2.5 text-[11.5px] leading-relaxed text-kumi-fg-muted">
            <div className="mb-1 font-medium text-kumi-fg">{message.authorName}</div>
            <p className="line-clamp-4 whitespace-pre-wrap">{message.content}</p>
          </div>
        ) : null}

        {errorText ? (
          <p role="alert" className="text-xs text-kumi-danger">
            {errorText}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className={`inline-flex h-8 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={submitting || !targetTopicId}
            className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3.5 text-xs font-medium text-kumi-accent-fg hover:opacity-90 disabled:opacity-45 ${KUMI_FOCUS_RING}`}
          >
            <Forward size={12.5} aria-hidden="true" />
            <span>
              {submitting ? (isZh ? '转发中…' : 'Forwarding…') : isZh ? '确认转发' : 'Forward'}
            </span>
          </button>
        </div>
      </form>
    </OsModal>
  )
}

function extractInlineMentions(text: string): MessageEntityMention[] {
  const results: MessageEntityMention[] = []
  const seen = new Set<string>()
  for (const match of text.matchAll(INLINE_MENTION_RE)) {
    const rawKind = match[1]
    const rawId = match[2]?.trim()
    const rawLabel = match[3]?.trim()
    if (!rawKind || !rawId || !rawLabel) continue
    if (
      rawKind !== 'topic' &&
      rawKind !== 'doc' &&
      rawKind !== 'agent' &&
      rawKind !== 'task' &&
      rawKind !== 'project'
    ) {
      continue
    }
    const key = `${rawKind}:${rawId}`
    if (seen.has(key)) continue
    seen.add(key)
    results.push({ kind: rawKind, id: rawId, label: rawLabel })
  }
  return results
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  // Why: Web Speech API constructors are vendor-prefixed and omitted from standard lib.dom Window types.
  const win = window as unknown as {
    readonly SpeechRecognition?: SpeechRecognitionCtor
    readonly webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Failed to encode file as base64.'))
        return
      }
      const commaIdx = reader.result.indexOf(',')
      resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result)
    })
    reader.addEventListener('error', () => {
      reject(new Error('Failed to read selected file.'))
    })
    reader.readAsDataURL(file)
  })
}
