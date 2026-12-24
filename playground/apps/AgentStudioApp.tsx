// Route #/agent: Agent Studio — split-pane AI agent thread + live artifact viewer workspace (playground-only).
import {
  AgentThread,
  PromptComposer,
  type AgentArtifactRef,
  type AgentAttachment,
  type AgentFollowUpPrompt,
  type AgentMessage,
  type AgentStarterPrompt,
  type AgentToolCallPart,
  type PromptMentionItem,
  type PromptSlashCommand
} from '@jeryfan/kumi/ai'
import { WorkflowOptionSelect } from '@jeryfan/kumi/canvas'
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import { Panel, PanelGroup, PanelHandle } from '@jeryfan/kumi/panel-group'
import { TraceViewer, type TraceSpan } from '@jeryfan/kumi/trace-viewer'
import { FileViewer } from '@jeryfan/kumi/viewer'
import { sanitizeMarkdownHtml } from '@jeryfan/kumi/viewer/sanitize'
import {
  Activity,
  Bot,
  Check,
  Cloud,
  FileCode2,
  FileSpreadsheet,
  FileText,
  GitBranch,
  PanelRight,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  X
} from 'lucide-react'
import { Marked } from 'marked'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { subscribeOwnedCollection, writeOwnedDocument } from '../firebase.js'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import { usePlaygroundWorkspace } from '../workspaceContext.js'
import { createInitialAgentTrace, createTurnTrace } from './agentTraceData.js'

const MODEL_OPTIONS = ['claude-sonnet-4', 'gemini-2.5-pro', 'gpt-4.1'] as const
const MODEL_SELECT_ITEMS = [
  { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', badge: '200K' },
  { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', badge: '1M' },
  { value: 'gpt-4.1', label: 'GPT-4.1', badge: '128K' }
] as const
const studioMarkdown = new Marked({ gfm: true, breaks: false })

function renderStudioMarkdown(markdown: string): ReactNode {
  const rendered = studioMarkdown.parse(markdown, { async: false })
  const safeHtml = sanitizeMarkdownHtml(typeof rendered === 'string' ? rendered : '')
  return (
    <div
      className="kumi-markdown-prose max-w-none text-[13.5px] leading-[1.62] [&_ol:last-child]:mb-0 [&_p:last-child]:mb-0 [&_pre:last-child]:mb-0 [&_ul:last-child]:mb-0"
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  )
}

const SAFE_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif'
])

function renderStudioToolPayload(payload: unknown): ReactNode {
  if (payload !== null && typeof payload === 'object') {
    return (
      <JsonViewer
        value={payload}
        toolbar={false}
        defaultExpandDepth={2}
        className="max-h-60 border-0"
      />
    )
  }
  return (
    <pre className="kumi-ai-code-block">
      <code>{String(payload)}</code>
    </pre>
  )
}

const SLASH_COMMANDS: readonly PromptSlashCommand[] = [
  {
    id: 'cmd-review',
    command: 'review',
    label: 'Architecture Review',
    description: 'Audit domain boundaries, portal isolation, and TypeScript invariants',
    icon: <Search size={12.5} aria-hidden="true" />
  },
  {
    id: 'cmd-deploy',
    command: 'deploy',
    label: 'Release Preflight',
    description: 'Run gated release verification check (requires human approval)',
    icon: <ShieldCheck size={12.5} aria-hidden="true" />
  },
  {
    id: 'cmd-audit',
    command: 'audit',
    label: 'Bundle Budgets',
    description: 'Inspect bundle-budgets.xlsx and highlight tree-shaking headroom',
    icon: <FileSpreadsheet size={12.5} aria-hidden="true" />
  },
  {
    id: 'cmd-trace',
    command: 'trace',
    label: 'Execution Waterfall',
    description: 'Open the Run Waterfall inspector and summarize span timings',
    icon: <Activity size={12.5} aria-hidden="true" />
  }
]

const STARTER_PROMPTS: readonly AgentStarterPrompt[] = [
  {
    id: 'sp-arch',
    title: 'Review layout engine',
    subtitle: 'Trace binary split-tree invariants and inspect layoutEngine.ts',
    prompt: 'Review layoutEngine.ts and explain how panel split ratios stay balanced.',
    icon: <FileCode2 size={14} />
  },
  {
    id: 'sp-deploy',
    title: 'Run release preflight',
    subtitle: 'Trigger a human-in-the-loop approval gate before executing pack checks',
    prompt: '/deploy Verify release bundle budgets and pack sandboxes.',
    icon: <ShieldCheck size={14} />
  },
  {
    id: 'sp-diagram',
    title: 'Inspect data pipeline',
    subtitle: 'Open system-flow.mmd and summarize the zero-peer plugin stages',
    prompt: 'Summarize the file viewer pipeline in system-flow.mmd.',
    icon: <GitBranch size={14} />
  }
]

const FOLLOW_UP_PROMPTS: readonly AgentFollowUpPrompt[] = [
  {
    id: 'fu-preflight',
    label: 'Run release preflight (requires approval)',
    prompt: '/deploy Verify release bundle budgets and pack sandboxes.',
    icon: <ShieldCheck size={12} aria-hidden="true" />
  },
  {
    id: 'fu-layout',
    label: 'Explain layoutEngine.ts split ratios',
    prompt: 'Review @layoutEngine.ts and explain how panel split ratios stay balanced.',
    icon: <FileCode2 size={12} aria-hidden="true" />
  },
  {
    id: 'fu-budgets',
    label: 'Audit bundle-budgets.xlsx',
    prompt: '/audit Check @bundle-budgets.xlsx and report which chunks have the tightest budget.',
    icon: <FileSpreadsheet size={12} aria-hidden="true" />
  }
]

const ARCHITECTURE_ARTIFACT: AgentArtifactRef = {
  id: 'file-architecture-notes',
  title: 'Architecture Notes.md',
  kind: 'Markdown',
  subtitle: 'Layering & portal isolation spec',
  icon: <FileText size={15} />
}

const SYSTEM_FLOW_ARTIFACT: AgentArtifactRef = {
  id: 'file-system-flow',
  title: 'system-flow.mmd',
  kind: 'Mermaid',
  subtitle: 'Viewer pipeline diagram',
  icon: <GitBranch size={15} />
}

const LAYOUT_ENGINE_ARTIFACT: AgentArtifactRef = {
  id: 'file-layout-engine',
  title: 'layoutEngine.ts',
  kind: 'TypeScript',
  subtitle: 'src/layoutEngine.ts',
  icon: <FileCode2 size={15} />
}

function createInitialAssistantBranches(): readonly AgentMessage[] {
  const version1: AgentMessage = {
    id: 'msg-a1',
    role: 'assistant',
    authorLabel: 'Kumi Agent',
    timestamp: '09:41',
    status: 'complete',
    branchIndex: 0,
    branchCount: 2,
    meta: {
      model: 'claude-sonnet-4',
      tokens: 418,
      durationMs: 1800,
      cost: '$0.004'
    },
    citations: [
      {
        id: 'cit-arch',
        label: 'Architecture Notes.md',
        title: 'L0 → L1 → L2 Portal Isolation',
        artifact: ARCHITECTURE_ARTIFACT
      },
      {
        id: 'cit-flow',
        label: 'system-flow.mmd',
        title: 'Viewer plugin pipeline',
        artifact: SYSTEM_FLOW_ARTIFACT
      }
    ],
    parts: [
      {
        type: 'reasoning',
        id: 'r-1',
        durationMs: 1800,
        status: 'complete',
        content:
          '1. Locate KumiProvider portal host creation logic and adapter resolveAdapterPortalTarget.\n2. Confirm nested theme overrides spawn an isolated [data-kumi-portal-host] rather than escaping to document.body.\n3. Verify Architecture Notes.md and system-flow.mmd match the current L0 -> L1 -> L2 layering.'
      },
      {
        type: 'tool-call',
        id: 'tc-1',
        name: 'search_workspace',
        summary: 'internalPortalHostRef · data-kumi-portal-host',
        status: 'success',
        durationMs: 64,
        icon: <Search size={12.5} />,
        input: {
          query: 'data-kumi-portal-host',
          paths: ['src/provider/', 'src/adapters/']
        },
        output: {
          matches: 4,
          files: ['src/provider/KumiProvider.tsx', 'src/adapters/Portal.tsx']
        },
        artifact: ARCHITECTURE_ARTIFACT
      },
      {
        type: 'tool-call',
        id: 'tc-2',
        name: 'verify_boundaries',
        summary: 'check-boundaries.mjs (0 violations)',
        status: 'success',
        durationMs: 118,
        icon: <Terminal size={12.5} />,
        input: { command: 'pnpm run check:boundaries' },
        output: { status: 'OK', domains: ['shell', 'viewers', 'editors', 'ai'], violations: 0 }
      },
      {
        type: 'text',
        id: 't-1',
        text:
          'Each `<KumiProvider>` that introduces a visual scope override (`data-theme`, `className`, `style`, `dir`, or `density`) mounts a zero-footprint `[data-kumi-portal-host]` inside that subtree.\n\n' +
          'All L1 adapters (`DropdownMenu`, `ContextMenu`, `Popover`, `Tooltip`, `ModalOverlay`, `Portal`) resolve through `resolveAdapterPortalTarget` and defer ref mounting until `useLayoutEffect`, ensuring popups never flash on `document.body` under the wrong theme.\n\n' +
          '```tsx\n<KumiProvider data-theme="dark">\n  <AgentThread messages={messages} groupToolCalls renderToolPayload={renderJson} />\n</KumiProvider>\n```'
      },
      {
        type: 'artifact',
        id: 'art-part-1',
        artifact: ARCHITECTURE_ARTIFACT
      }
    ]
  }

  const version2: AgentMessage = {
    id: 'msg-a1',
    role: 'assistant',
    authorLabel: 'Kumi Agent',
    timestamp: '09:41',
    status: 'complete',
    branchIndex: 1,
    branchCount: 2,
    meta: {
      model: 'claude-sonnet-4',
      tokens: 342,
      durationMs: 1420,
      cost: '$0.003'
    },
    citations: [
      {
        id: 'cit-arch-v2',
        label: 'Architecture Notes.md',
        artifact: ARCHITECTURE_ARTIFACT
      },
      {
        id: 'cit-layout-v2',
        label: 'layoutEngine.ts',
        artifact: LAYOUT_ENGINE_ARTIFACT
      }
    ],
    parts: [
      {
        type: 'tool-call',
        id: 'tc-v2-1',
        name: 'verify_boundaries',
        summary: 'L0 → L1 → L2 portal contract check',
        status: 'success',
        durationMs: 92,
        icon: <Terminal size={12.5} />,
        input: { scope: 'portals', strict: true },
        output: { isolatedHost: true, firstFrameEscape: false, violations: 0 }
      },
      {
        type: 'text',
        id: 't-v2-1',
        text:
          'Short checklist for nested dark-mode portal safety in `@jeryfan/kumi`:\n\n' +
          '1. **Automatic portal host**: Overriding `data-theme`, `dir`, or `density` on `<KumiProvider>` mounts a scoped `[data-kumi-portal-host]`.\n' +
          '2. **First-frame safety**: `PortalAdapter` waits for `useLayoutEffect` when given an unattached `RefObject`, preventing light-mode flash on `document.body`.\n' +
          '3. **Zero cross-domain imports**: `ai`, `shell`, `editors`, and `viewers` never import each other directly.'
      }
    ]
  }

  return [version1, version2]
}

function createInitialThreadState(): {
  readonly messages: readonly AgentMessage[]
  readonly branchesByMsgId: Readonly<Record<string, readonly AgentMessage[]>>
} {
  const initialBranches = createInitialAssistantBranches()
  const firstBranch = initialBranches[0]
  return {
    messages: [
      {
        id: 'msg-u1',
        role: 'user',
        timestamp: '09:41',
        content:
          'Audit how Kumi isolates dark-mode portals across nested scopes and link the relevant architecture doc.'
      },
      ...(firstBranch ? [firstBranch] : [])
    ],
    branchesByMsgId: {
      'msg-a1': initialBranches
    }
  }
}

interface SavedAiSession {
  readonly id: string
  readonly ownerId: string
  readonly title: string
  readonly model: string
  readonly messages: ReadonlyArray<{
    readonly id: string
    readonly role: 'user' | 'assistant'
    readonly authorLabel?: string
    readonly timestamp?: string
    readonly content?: string
  }>
  readonly traces?: readonly TraceSpan[]
  readonly updatedAt: string
}

function serializeAgentMessages(list: readonly AgentMessage[]): SavedAiSession['messages'] {
  return list.map((msg) => {
    const textParts =
      msg.parts
        ?.filter((p): p is Extract<typeof p, { type: 'text' }> => p.type === 'text')
        .map((p) => p.text)
        .join('\n\n') ?? ''
    return {
      id: msg.id,
      role: msg.role === 'user' ? 'user' : 'assistant',
      authorLabel: msg.authorLabel,
      timestamp: msg.timestamp,
      content: msg.content || textParts
    }
  })
}

export function AgentStudioApp(): ReactNode {
  const { user } = useWorkspaceAuth()
  const { files, filesById } = usePlaygroundWorkspace()
  const registry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const initialThread = useMemo(() => createInitialThreadState(), [])
  const [messages, setMessages] = useState<readonly AgentMessage[]>(() => initialThread.messages)
  const [branchesByMsgId, setBranchesByMsgId] = useState<
    Readonly<Record<string, readonly AgentMessage[]>>
  >(() => initialThread.branchesByMsgId)
  const [composerValue, setComposerValue] = useState('')
  const [attachments, setAttachments] = useState<readonly AgentAttachment[]>([])
  const [model, setModel] = useState<(typeof MODEL_OPTIONS)[number]>('claude-sonnet-4')
  const [useMarkedRenderer, setUseMarkedRenderer] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [showArtifactPane, setShowArtifactPane] = useState(true)
  const [rightPaneMode, setRightPaneMode] = useState<'artifact' | 'trace'>('artifact')
  const [activeArtifactId, setActiveArtifactId] = useState<string>('file-architecture-notes')
  const [traceSpans, setTraceSpans] = useState<readonly TraceSpan[]>(() =>
    createInitialAgentTrace('claude-sonnet-4')
  )
  const [selectedTraceSpanId, setSelectedTraceSpanId] = useState<string | null>('span-synth')
  const [savedSessions, setSavedSessions] = useState<readonly SavedAiSession[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string>('default-session')
  const [savingSession, setSavingSession] = useState(false)
  const [sessionSavedFlash, setSessionSavedFlash] = useState(false)

  useEffect(() => {
    if (!user) {
      setSavedSessions([])
      return
    }
    return subscribeOwnedCollection<SavedAiSession>(
      'ai_sessions',
      user.uid,
      (items) => {
        const sorted = items.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        setSavedSessions(sorted)
      },
      () => {
        // Why: structured error is already logged by subscribeOwnedCollection; keep local session usable.
      }
    )
  }, [user])

  const handleSaveSession = useCallback(async () => {
    if (!user || savingSession) return
    setSavingSession(true)
    try {
      const firstUser = messages.find((m) => m.role === 'user')
      const title = (firstUser?.content?.trim() || 'Personal AI Session').slice(0, 120)
      const docId =
        activeSessionId === 'default-session' ? `session-${Date.now()}` : activeSessionId
      await writeOwnedDocument('ai_sessions', docId, user.uid, {
        title,
        model,
        messages: serializeAgentMessages(messages),
        traces: traceSpans,
        updatedAt: new Date().toISOString()
      })
      setActiveSessionId(docId)
      setSessionSavedFlash(true)
      window.setTimeout(() => setSessionSavedFlash(false), 1800)
    } catch {
      // Why: writeOwnedDocument logs structured Firestore error; avoid unhandled rejection in click handler.
    } finally {
      setSavingSession(false)
    }
  }, [activeSessionId, messages, model, savingSession, traceSpans, user])

  const handleSelectSavedSession = useCallback(
    (sessionId: string) => {
      const match = savedSessions.find((s) => s.id === sessionId)
      if (!match) return
      setActiveSessionId(match.id)
      const matchedModel = MODEL_OPTIONS.find((opt) => opt === match.model)
      if (matchedModel) setModel(matchedModel)
      setMessages(
        match.messages.map((m) => ({
          id: m.id,
          role: m.role,
          authorLabel: m.authorLabel,
          timestamp: m.timestamp,
          status: 'complete',
          content: m.content ?? ''
        }))
      )
      setBranchesByMsgId({})
      if (match.traces && match.traces.length > 0) {
        setTraceSpans(match.traces)
        setSelectedTraceSpanId(match.traces[0]?.id ?? null)
      }
    },
    [savedSessions]
  )

  const timersRef = useRef<number[]>([])
  const activeStreamMsgIdRef = useRef<string | null>(null)
  const attachmentSeqRef = useRef(0)
  const attachmentUrlByIdRef = useRef<Map<string, string>>(new Map())
  const messagesRef = useRef(messages)
  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id)
    }
    timersRef.current = []
  }, [])

  const revokeAttachmentUrlById = useCallback((id: string) => {
    const url = attachmentUrlByIdRef.current.get(id)
    if (url) {
      URL.revokeObjectURL(url)
      attachmentUrlByIdRef.current.delete(id)
    }
  }, [])

  const revokeAllPreviewUrls = useCallback(() => {
    for (const url of attachmentUrlByIdRef.current.values()) {
      URL.revokeObjectURL(url)
    }
    attachmentUrlByIdRef.current.clear()
  }, [])

  const cleanupRemovedMessages = useCallback(
    (removed: readonly AgentMessage[]) => {
      if (removed.length === 0) return
      const removedIds = new Set<string>()
      for (const msg of removed) {
        removedIds.add(msg.id)
        for (const att of msg.attachments ?? []) {
          revokeAttachmentUrlById(att.id)
        }
      }
      setBranchesByMsgId((prev) => {
        let changed = false
        const next: Record<string, readonly AgentMessage[]> = {}
        for (const [key, list] of Object.entries(prev)) {
          if (removedIds.has(key)) {
            changed = true
          } else {
            next[key] = list
          }
        }
        return changed ? next : prev
      })
    },
    [revokeAttachmentUrlById]
  )

  const syncBranchEntry = useCallback(
    (messageId: string, updated: AgentMessage, fallbackSeed?: AgentMessage) => {
      setBranchesByMsgId((prev) => {
        const existing = prev[messageId]
        const base = existing ?? (fallbackSeed ? [fallbackSeed] : null)
        if (!base) return prev
        const targetIdx = updated.branchIndex ?? base.length - 1
        const nextList =
          targetIdx >= 0 && targetIdx < base.length
            ? base.map((item, idx) => (idx === targetIdx ? updated : item))
            : [...base, updated]
        const normalized = nextList.map((item, idx) => ({
          ...item,
          branchIndex: idx,
          branchCount: nextList.length
        }))
        return {
          ...prev,
          [messageId]: normalized
        }
      })
    },
    []
  )

  useEffect(
    () => () => {
      clearTimers()
      revokeAllPreviewUrls()
    },
    [clearTimers, revokeAllPreviewUrls]
  )

  const workspaceMentions = useMemo<readonly PromptMentionItem[]>(
    () =>
      files.map((item) => ({
        id: item.id,
        label: item.name,
        kind: item.extension || item.folder,
        subtitle: `${item.folder}/${item.name}`,
        insertText: `@${item.name} `
      })),
    [files]
  )

  const activeFile = useMemo(
    () => filesById.get(activeArtifactId) ?? files[0] ?? null,
    [filesById, activeArtifactId, files]
  )

  const handleOpenArtifact = useCallback((artifact: AgentArtifactRef) => {
    setActiveArtifactId(artifact.id)
    setRightPaneMode('artifact')
    setShowArtifactPane(true)
  }, [])

  const abortActiveStreamMessage = useCallback(
    (skipMessageId?: string) => {
      const msgId = activeStreamMsgIdRef.current
      activeStreamMsgIdRef.current = null
      if (!msgId || msgId === skipMessageId) return
      const current = messagesRef.current.find((m) => m.id === msgId)
      if (!current) return
      const abortedCopy: AgentMessage = {
        ...current,
        status: 'aborted',
        parts: current.parts?.map((p) =>
          p.type === 'reasoning' && p.status === 'streaming'
            ? { ...p, status: 'complete' }
            : p.type === 'tool-call' && p.status === 'running'
              ? { ...p, status: 'error', error: 'Cancelled by user' }
              : p
        )
      }
      setMessages((prev) => prev.map((m) => (m.id === msgId ? abortedCopy : m)))
      syncBranchEntry(msgId, abortedCopy)
    },
    [syncBranchEntry]
  )

  const handleStop = useCallback(() => {
    clearTimers()
    setStreaming(false)
    setTraceSpans((prev) =>
      prev.length === 0
        ? prev
        : prev.map((span, idx) =>
            idx === prev.length - 1
              ? { ...span, status: 'error', errorMessage: 'Cancelled by user' }
              : span
          )
    )
    abortActiveStreamMessage()
  }, [clearTimers, abortActiveStreamMessage])

  const runSimulatedTurn = useCallback(
    (
      promptText: string,
      submittedAttachments: readonly AgentAttachment[],
      options?: {
        readonly replaceFromMessageId?: string
        readonly regenerateMessage?: AgentMessage
        readonly editedUserMessage?: AgentMessage
      }
    ) => {
      clearTimers()
      const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      const stamp = Date.now()
      const userId = options?.editedUserMessage?.id ?? `msg-u-${stamp}`
      const regenerating = options?.regenerateMessage
      const assistantId = regenerating ? regenerating.id : `msg-a-${stamp + 1}`

      abortActiveStreamMessage(assistantId)
      activeStreamMsgIdRef.current = assistantId

      const lower = promptText.toLowerCase()
      const isPreflight =
        lower.startsWith('/deploy') ||
        lower.includes('preflight') ||
        lower.includes('approval') ||
        lower.includes('release')
      const wantsTrace = lower.startsWith('/trace')

      if (wantsTrace) {
        setRightPaneMode('trace')
        setShowArtifactPane(true)
      }

      const targetArtifact: AgentArtifactRef =
        lower.includes('diagram') || lower.includes('flow')
          ? SYSTEM_FLOW_ARTIFACT
          : lower.includes('budget') || lower.includes('xlsx') || lower.includes('/audit')
            ? {
                id: 'file-bundle-budgets',
                title: 'bundle-budgets.xlsx',
                kind: 'Spreadsheet',
                subtitle: 'Chunk budget audit',
                icon: <FileSpreadsheet size={15} />
              }
            : lower.includes('architecture') || lower.includes('/review')
              ? ARCHITECTURE_ARTIFACT
              : LAYOUT_ENGINE_ARTIFACT

      const existingBranches = regenerating
        ? (branchesByMsgId[regenerating.id] ?? [regenerating])
        : undefined
      const nextBranchIndex = existingBranches ? existingBranches.length : undefined
      const nextBranchCount = existingBranches ? existingBranches.length + 1 : undefined

      const initialAssistant: AgentMessage = {
        id: assistantId,
        role: 'assistant',
        authorLabel: 'Kumi Agent',
        timestamp: nowLabel,
        status: 'streaming',
        branchIndex: nextBranchIndex,
        branchCount: nextBranchCount,
        parts: [
          {
            type: 'reasoning',
            id: `${assistantId}-r-${stamp}`,
            status: 'streaming',
            content: isPreflight
              ? 'Preparing workspace preflight command and verifying write-safety before requesting operator approval…'
              : `Inspecting workspace context for "${promptText.slice(0, 64)}"…`
          }
        ]
      }

      if (options?.editedUserMessage) {
        const editedId = options.editedUserMessage.id
        const targetIdx = messages.findIndex((m) => m.id === editedId)
        if (targetIdx >= 0) {
          cleanupRemovedMessages(messages.slice(targetIdx + 1))
        }
        const updatedUser: AgentMessage = {
          ...options.editedUserMessage,
          content: promptText,
          parts: undefined
        }
        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.id === editedId)
          const base = idx >= 0 ? prev.slice(0, idx) : prev
          return [...base, updatedUser, initialAssistant]
        })
      } else if (options?.replaceFromMessageId) {
        const replaceId = options.replaceFromMessageId
        const targetIdx = messages.findIndex((m) => m.id === replaceId)
        if (targetIdx >= 0) {
          cleanupRemovedMessages(messages.slice(targetIdx + 1))
        }
        if (regenerating) {
          syncBranchEntry(assistantId, initialAssistant, regenerating)
        }
        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.id === replaceId)
          const base = idx >= 0 ? prev.slice(0, idx) : prev
          return [...base, initialAssistant]
        })
      } else {
        const userMsg: AgentMessage = {
          id: userId,
          role: 'user',
          timestamp: nowLabel,
          content: promptText || 'Analyze attached files.',
          attachments: submittedAttachments.length > 0 ? submittedAttachments : undefined
        }
        setMessages((prev) => [...prev, userMsg, initialAssistant])
      }

      setStreaming(true)
      const runId = String(stamp)
      setTraceSpans(createTurnTrace(runId, model, promptText, targetArtifact.title))
      setSelectedTraceSpanId(`span-${runId}-synth`)

      // Human-in-the-loop approval flow (/deploy or release preflight)
      if (isPreflight) {
        timersRef.current.push(
          window.setTimeout(() => {
            activeStreamMsgIdRef.current = null
            setStreaming(false)
            const gatedAssistant: AgentMessage = {
              id: assistantId,
              role: 'assistant',
              authorLabel: 'Kumi Agent',
              timestamp: nowLabel,
              status: 'complete',
              branchIndex: nextBranchIndex,
              branchCount: nextBranchCount,
              parts: [
                {
                  type: 'reasoning',
                  id: `${assistantId}-r-${stamp}`,
                  status: 'complete',
                  durationMs: 480,
                  content:
                    '1. Collected release verification targets (format, boundaries, craft, pack matrix).\n2. Paused execution behind human-in-the-loop approval gate before running workspace scripts.'
                },
                {
                  type: 'tool-call',
                  id: `${assistantId}-tc-preflight-${stamp}`,
                  name: 'run_release_preflight',
                  summary: 'check + verify:pack (12 sandboxes)',
                  status: 'awaiting-approval',
                  icon: <ShieldCheck size={12.5} />,
                  approvalNote:
                    'Execute full workspace typecheck, boundary check, and tarball pack verification?',
                  input: {
                    commands: ['pnpm run check', 'pnpm run verify:pack'],
                    sandboxes: ['zero-peer', 'node-esm', 'worker', 'tailwind-v4'],
                    dryRun: true
                  }
                }
              ]
            }
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? gatedAssistant : m)))
            if (regenerating) {
              syncBranchEntry(assistantId, gatedAssistant, regenerating)
            }
          }, 520)
        )
        return
      }

      const reasoningFull =
        `Inspecting workspace context for "${promptText.slice(0, 64)}".\n` +
        `Selected ${targetArtifact.title} as primary reference and verified zero cross-domain imports between ai and viewers.`

      timersRef.current.push(
        window.setTimeout(() => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    parts: [
                      {
                        type: 'reasoning',
                        id: `${assistantId}-r-${stamp}`,
                        status: 'complete',
                        durationMs: 760,
                        content: reasoningFull
                      },
                      {
                        type: 'tool-call',
                        id: `${assistantId}-tc-1-${stamp}`,
                        name: 'inspect_artifact',
                        summary: targetArtifact.title,
                        status: 'running',
                        icon: <Search size={12.5} />,
                        input: { artifact: targetArtifact.title, model }
                      }
                    ]
                  }
                : m
            )
          )
        }, 480)
      )

      const replyChunks = [
        `Opened **${targetArtifact.title}** via the decoupled \`onOpenArtifact\` bridge without coupling \`@jeryfan/kumi/ai\` to \`@jeryfan/kumi/viewer\`.`,
        `\n\nKey verified properties:\n- **Domain isolation**: \`ai\` renders pure UI primitives and emits typed \`AgentArtifactRef\` callbacks.\n- **Structured inspection**: tool inputs and outputs render through the host-provided \`JsonViewer\` slot.`,
        `\n\n\`\`\`ts\n<AgentThread\n  messages={messages}\n  renderToolPayload={(payload) => <JsonViewer value={payload} toolbar={false} />}`,
        `\n  activeArtifactId="${targetArtifact.id}"\n  onOpenArtifact={(art) => openInViewer(art.id)}\n/>\n\`\`\``
      ]

      timersRef.current.push(
        window.setTimeout(() => {
          if (!wantsTrace) {
            setActiveArtifactId(targetArtifact.id)
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    parts: [
                      {
                        type: 'reasoning',
                        id: `${assistantId}-r-${stamp}`,
                        status: 'complete',
                        durationMs: 760,
                        content: reasoningFull
                      },
                      {
                        type: 'tool-call',
                        id: `${assistantId}-tc-1-${stamp}`,
                        name: 'inspect_artifact',
                        summary: targetArtifact.title,
                        status: 'success',
                        durationMs: 134,
                        icon: <Search size={12.5} />,
                        input: { artifact: targetArtifact.title, model },
                        output: { resolved: true, artifactId: targetArtifact.id },
                        artifact: targetArtifact
                      },
                      {
                        type: 'tool-call',
                        id: `${assistantId}-tc-2-${stamp}`,
                        name: 'verify_invariants',
                        summary: 'zero cross-domain imports',
                        status: 'success',
                        durationMs: 58,
                        icon: <Terminal size={12.5} />,
                        input: { domain: 'ai', artifactId: targetArtifact.id },
                        output: { ok: true, warnings: 0 }
                      },
                      {
                        type: 'text',
                        id: `${assistantId}-t-${stamp}`,
                        text: replyChunks[0] ?? ''
                      }
                    ]
                  }
                : m
            )
          )
        }, 950)
      )

      timersRef.current.push(
        window.setTimeout(() => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    parts: (m.parts ?? []).map((p) =>
                      p.type === 'text' ? { ...p, text: `${replyChunks[0]}${replyChunks[1]}` } : p
                    )
                  }
                : m
            )
          )
        }, 1350)
      )

      timersRef.current.push(
        window.setTimeout(() => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    parts: (m.parts ?? []).map((p) =>
                      p.type === 'text'
                        ? { ...p, text: `${replyChunks[0]}${replyChunks[1]}${replyChunks[2]}` }
                        : p
                    )
                  }
                : m
            )
          )
        }, 1720)
      )

      timersRef.current.push(
        window.setTimeout(() => {
          activeStreamMsgIdRef.current = null
          setStreaming(false)
          const completedMsg: AgentMessage = {
            id: assistantId,
            role: 'assistant',
            authorLabel: 'Kumi Agent',
            timestamp: nowLabel,
            status: 'complete',
            branchIndex: nextBranchIndex,
            branchCount: nextBranchCount,
            meta: {
              model,
              tokens: 364 + (stamp % 90),
              durationMs: 1240,
              cost: '$0.003'
            },
            citations: [
              {
                id: `${assistantId}-cit-1`,
                label: targetArtifact.title,
                artifact: targetArtifact
              },
              {
                id: `${assistantId}-cit-2`,
                label: 'Architecture Notes.md',
                artifact: ARCHITECTURE_ARTIFACT
              }
            ],
            parts: [
              {
                type: 'reasoning',
                id: `${assistantId}-r-${stamp}`,
                status: 'complete',
                durationMs: 760,
                content: reasoningFull
              },
              {
                type: 'tool-call',
                id: `${assistantId}-tc-1-${stamp}`,
                name: 'inspect_artifact',
                summary: targetArtifact.title,
                status: 'success',
                durationMs: 134,
                icon: <Search size={12.5} />,
                input: { artifact: targetArtifact.title, model },
                output: { resolved: true, artifactId: targetArtifact.id },
                artifact: targetArtifact
              },
              {
                type: 'tool-call',
                id: `${assistantId}-tc-2-${stamp}`,
                name: 'verify_invariants',
                summary: 'zero cross-domain imports',
                status: 'success',
                durationMs: 58,
                icon: <Terminal size={12.5} />,
                input: { domain: 'ai', artifactId: targetArtifact.id },
                output: { ok: true, warnings: 0 }
              },
              {
                type: 'text',
                id: `${assistantId}-t-${stamp}`,
                text: replyChunks.join('')
              },
              {
                type: 'artifact',
                id: `${assistantId}-art-${stamp}`,
                artifact: targetArtifact
              }
            ]
          }

          setMessages((prev) => prev.map((m) => (m.id === assistantId ? completedMsg : m)))
          if (regenerating) {
            syncBranchEntry(assistantId, completedMsg, regenerating)
          }
        }, 2120)
      )
    },
    [
      abortActiveStreamMessage,
      branchesByMsgId,
      cleanupRemovedMessages,
      clearTimers,
      messages,
      model,
      syncBranchEntry
    ]
  )

  const handleApproveToolCall = useCallback(
    (toolCall: AgentToolCallPart, message: AgentMessage) => {
      clearTimers()
      abortActiveStreamMessage(message.id)
      setStreaming(true)
      activeStreamMsgIdRef.current = message.id
      setMessages((prev) =>
        prev.map((m) =>
          m.id === message.id
            ? {
                ...m,
                status: 'streaming',
                parts: (m.parts ?? []).map((p) =>
                  p.type === 'tool-call' && p.id === toolCall.id
                    ? { ...p, status: 'running', summary: 'Running verification suite…' }
                    : p
                )
              }
            : m
        )
      )

      timersRef.current.push(
        window.setTimeout(() => {
          activeStreamMsgIdRef.current = null
          setStreaming(false)
          const latest = messagesRef.current.find((m) => m.id === message.id) ?? message
          const finalized: AgentMessage = {
            ...latest,
            status: 'complete',
            meta: {
              model,
              tokens: 214,
              durationMs: 680,
              cost: '$0.002'
            },
            citations: [
              {
                id: `${message.id}-cit-budgets`,
                label: 'bundle-budgets.xlsx',
                artifact: {
                  id: 'file-bundle-budgets',
                  title: 'bundle-budgets.xlsx',
                  kind: 'Spreadsheet',
                  subtitle: 'Chunk budget audit',
                  icon: <FileSpreadsheet size={15} />
                }
              }
            ],
            parts: [
              ...(latest.parts ?? []).map((p) =>
                p.type === 'tool-call' && p.id === toolCall.id
                  ? {
                      ...p,
                      status: 'success' as const,
                      durationMs: 680,
                      summary: '8 checks · 12 pack sandboxes passed',
                      output: {
                        passed: true,
                        checks: 8,
                        packSandboxes: 12,
                        violations: 0,
                        readyForRelease: true
                      }
                    }
                  : p
              ),
              {
                type: 'text',
                id: `${message.id}-approved-summary`,
                text: 'Release preflight completed with **0 boundary violations** and all **12 pack sandboxes** green. Ready for tagging.'
              }
            ]
          }
          setMessages((prev) => prev.map((m) => (m.id === message.id ? finalized : m)))
          syncBranchEntry(message.id, finalized)
        }, 680)
      )
    },
    [abortActiveStreamMessage, clearTimers, model, syncBranchEntry]
  )

  const handleRejectToolCall = useCallback(
    (toolCall: AgentToolCallPart, message: AgentMessage) => {
      const latest = messagesRef.current.find((m) => m.id === message.id) ?? message
      const rejected: AgentMessage = {
        ...latest,
        status: 'complete',
        parts: [
          ...(latest.parts ?? []).map((p) =>
            p.type === 'tool-call' && p.id === toolCall.id
              ? {
                  ...p,
                  status: 'error' as const,
                  summary: 'Rejected by operator',
                  error: 'Execution rejected by reviewer before running workspace commands.'
                }
              : p
          ),
          {
            type: 'text',
            id: `${message.id}-rejected-note`,
            text: 'Preflight execution was **cancelled** before any scripts ran. Use `/deploy` again whenever you want to re-run it.'
          }
        ]
      }
      setMessages((prev) => prev.map((m) => (m.id === message.id ? rejected : m)))
      syncBranchEntry(message.id, rejected)
    },
    [syncBranchEntry]
  )

  const handleSwitchBranch = useCallback(
    (message: AgentMessage, nextIndex: number) => {
      const variants = branchesByMsgId[message.id]
      if (!variants) return
      const target = variants[nextIndex]
      if (!target) return
      setMessages((prev) =>
        prev.map((m) =>
          m.id === message.id
            ? { ...target, branchIndex: nextIndex, branchCount: variants.length }
            : m
        )
      )
    },
    [branchesByMsgId]
  )

  const handleEditMessage = useCallback(
    (message: AgentMessage, nextContent: string) => {
      runSimulatedTurn(nextContent, [], { editedUserMessage: message })
    },
    [runSimulatedTurn]
  )

  const handleSubmit = useCallback(
    (text: string, submittedAttachments: readonly AgentAttachment[]) => {
      setComposerValue('')
      setAttachments([])
      runSimulatedTurn(text, submittedAttachments)
    },
    [runSimulatedTurn]
  )

  const handleAttachFiles = useCallback((incoming: readonly File[]) => {
    const nextItems: AgentAttachment[] = incoming.map((file) => {
      attachmentSeqRef.current += 1
      const id = `att-${attachmentSeqRef.current}`
      let previewUrl: string | undefined
      if (SAFE_IMAGE_MIME_TYPES.has(file.type) && typeof URL.createObjectURL === 'function') {
        previewUrl = URL.createObjectURL(file)
        attachmentUrlByIdRef.current.set(id, previewUrl)
      }
      return {
        id,
        name: file.name,
        mimeType: file.type,
        size: file.size,
        previewUrl
      }
    })
    setAttachments((prev) => [...prev, ...nextItems])
  }, [])

  const handleRemoveAttachment = useCallback(
    (id: string) => {
      revokeAttachmentUrlById(id)
      setAttachments((prev) => prev.filter((a) => a.id !== id))
    },
    [revokeAttachmentUrlById]
  )

  const handleResetThread = useCallback(() => {
    clearTimers()
    revokeAllPreviewUrls()
    activeStreamMsgIdRef.current = null
    setStreaming(false)
    setComposerValue('')
    setAttachments([])
    setMessages([])
    setBranchesByMsgId({})
    setTraceSpans([])
    setSelectedTraceSpanId(null)
  }, [clearTimers, revokeAllPreviewUrls])

  const handleLoadSample = useCallback(() => {
    clearTimers()
    revokeAllPreviewUrls()
    activeStreamMsgIdRef.current = null
    setStreaming(false)
    setComposerValue('')
    setAttachments([])
    const fresh = createInitialThreadState()
    setMessages(fresh.messages)
    setBranchesByMsgId(fresh.branchesByMsgId)
    setActiveArtifactId('file-architecture-notes')
    setTraceSpans(createInitialAgentTrace(model))
    setSelectedTraceSpanId('span-synth')
  }, [clearTimers, revokeAllPreviewUrls, model])

  const handleRegenerateMessage = useCallback(
    (msg: AgentMessage) => {
      const idx = messages.findIndex((m) => m.id === msg.id)
      let prevUser: AgentMessage | undefined
      for (let i = idx - 1; i >= 0; i -= 1) {
        if (messages[i]?.role === 'user') {
          prevUser = messages[i]
          break
        }
      }
      runSimulatedTurn(prevUser?.content ?? 'Summarize the active artifact.', [], {
        replaceFromMessageId: msg.id,
        regenerateMessage: msg
      })
    },
    [messages, runSimulatedTurn]
  )

  const hasAwaitingApproval = useMemo(
    () =>
      messages.some((m) =>
        m.parts?.some((p) => p.type === 'tool-call' && p.status === 'awaiting-approval')
      ),
    [messages]
  )

  const threadPane = (
    <AgentThread
      messages={messages}
      renderMarkdown={useMarkedRenderer ? renderStudioMarkdown : undefined}
      renderToolPayload={renderStudioToolPayload}
      activeArtifactId={
        showArtifactPane && rightPaneMode === 'artifact' ? activeArtifactId : undefined
      }
      onOpenArtifact={handleOpenArtifact}
      onEditMessage={handleEditMessage}
      onSwitchBranch={handleSwitchBranch}
      onApproveToolCall={handleApproveToolCall}
      onRejectToolCall={handleRejectToolCall}
      starterPrompts={STARTER_PROMPTS}
      onSelectStarterPrompt={(item) => runSimulatedTurn(item.prompt, [])}
      followUpPrompts={hasAwaitingApproval ? undefined : FOLLOW_UP_PROMPTS}
      onSelectFollowUp={(item) => runSimulatedTurn(item.prompt, [])}
      onRegenerateMessage={handleRegenerateMessage}
      composer={
        <PromptComposer
          value={composerValue}
          onValueChange={setComposerValue}
          onSubmit={handleSubmit}
          streaming={streaming}
          onStop={handleStop}
          attachments={attachments}
          onAttachFiles={handleAttachFiles}
          onRemoveAttachment={handleRemoveAttachment}
          slashCommands={SLASH_COMMANDS}
          mentions={workspaceMentions}
          placeholder="Ask anything, type / for commands or @ to mention workspace files…"
          leadingSlot={
            <div className="inline-flex items-center gap-1.5">
              <Bot size={13} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
              <WorkflowOptionSelect
                ariaLabel="Model"
                size="sm"
                value={model}
                options={MODEL_SELECT_ITEMS}
                onValueChange={(next) => {
                  const found = MODEL_OPTIONS.find((opt) => opt === next)
                  if (found) setModel(found)
                }}
                className="min-w-[148px]"
              />
            </div>
          }
        />
      }
    />
  )

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg">
      {/* Compact Header */}
      <header className="flex h-11 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <TaskViewBackButton compact />
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <Sparkles size={14} className="text-kumi-ring" aria-hidden="true" />
          <span className="truncate text-[13px] font-semibold tracking-tight text-kumi-fg">
            Personal AI
          </span>
          <span className="hidden rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] font-medium text-kumi-fg-muted sm:inline-flex">
            {model}
          </span>
          {savedSessions.length > 0 ? (
            <WorkflowOptionSelect
              ariaLabel="Saved sessions"
              size="sm"
              value={activeSessionId}
              placeholder="Saved sessions…"
              options={savedSessions.map((session) => ({
                value: session.id,
                label: session.title,
                badge: session.model
              }))}
              onValueChange={handleSelectSavedSession}
              className="hidden max-w-[200px] lg:inline-flex"
            />
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {user ? (
            <button
              type="button"
              disabled={savingSession}
              onClick={() => {
                void handleSaveSession()
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-50"
            >
              {sessionSavedFlash ? (
                <Check size={13} className="text-kumi-success" aria-hidden="true" />
              ) : (
                <Cloud size={13} aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {sessionSavedFlash ? 'Saved' : savingSession ? 'Saving…' : 'Save'}
              </span>
            </button>
          ) : null}

          {messages.length === 0 ? (
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Load sample</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setActiveSessionId('default-session')
                handleResetThread()
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
            >
              <Plus size={13} aria-hidden="true" />
              <span>New</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setUseMarkedRenderer((prev) => !prev)}
            aria-pressed={useMarkedRenderer}
            aria-label="Toggle Marked markdown renderer"
            title="Toggle marked + sanitizeMarkdownHtml custom renderMarkdown mode"
            className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2 text-[11.5px] font-medium transition-colors ${
              useMarkedRenderer
                ? 'border-kumi-ring/50 bg-kumi-ring/10 text-kumi-fg'
                : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <FileText size={13} aria-hidden="true" />
            <span className="hidden md:inline">Marked</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (showArtifactPane && rightPaneMode === 'trace') {
                setShowArtifactPane(false)
              } else {
                setRightPaneMode('trace')
                setShowArtifactPane(true)
              }
            }}
            aria-pressed={showArtifactPane && rightPaneMode === 'trace'}
            aria-label="Toggle execution trace pane"
            className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2 text-[11.5px] font-medium transition-colors ${
              showArtifactPane && rightPaneMode === 'trace'
                ? 'border-kumi-ring/50 bg-kumi-ring/10 text-kumi-fg'
                : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <Activity size={13} aria-hidden="true" />
            <span className="hidden sm:inline">Trace</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (showArtifactPane && rightPaneMode === 'artifact') {
                setShowArtifactPane(false)
              } else {
                setRightPaneMode('artifact')
                setShowArtifactPane(true)
              }
            }}
            aria-pressed={showArtifactPane && rightPaneMode === 'artifact'}
            aria-label="Toggle artifact pane"
            className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2 text-[11.5px] font-medium transition-colors ${
              showArtifactPane && rightPaneMode === 'artifact'
                ? 'border-kumi-ring/50 bg-kumi-ring/10 text-kumi-fg'
                : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <PanelRight size={13} aria-hidden="true" />
            <span className="hidden sm:inline">Artifact</span>
          </button>

          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <AccountStatusButton />
          <QuickThemeControls />
        </div>
      </header>

      {/* Split-Pane Agent Thread + Artifact / Execution Trace Pane (AgentThread remains mounted across pane toggles) */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <PanelGroup orientation="horizontal" variant="hairline">
          <Panel id="agent-thread" defaultSize="52%" minSize="32%">
            <div className="h-full w-full overflow-hidden">{threadPane}</div>
          </Panel>
          {showArtifactPane ? (
            <>
              <PanelHandle />
              <Panel id="agent-artifact" defaultSize="48%" minSize="30%">
                <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface">
                  <div className="flex h-9 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface-subtle/60 px-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="inline-flex items-center rounded-kumi-md border border-kumi-border bg-kumi-surface p-0.5">
                        <button
                          type="button"
                          aria-pressed={rightPaneMode === 'artifact'}
                          onClick={() => setRightPaneMode('artifact')}
                          className={`h-5 rounded-[4px] px-2 text-[11px] font-medium transition-colors ${
                            rightPaneMode === 'artifact'
                              ? 'bg-kumi-surface-subtle text-kumi-fg'
                              : 'text-kumi-fg-muted hover:text-kumi-fg'
                          }`}
                        >
                          Artifact
                        </button>
                        <button
                          type="button"
                          aria-pressed={rightPaneMode === 'trace'}
                          onClick={() => setRightPaneMode('trace')}
                          className={`h-5 rounded-[4px] px-2 text-[11px] font-medium transition-colors ${
                            rightPaneMode === 'trace'
                              ? 'bg-kumi-surface-subtle text-kumi-fg'
                              : 'text-kumi-fg-muted hover:text-kumi-fg'
                          }`}
                        >
                          Trace
                        </button>
                      </div>
                      <span className="truncate text-xs font-semibold text-kumi-fg">
                        {rightPaneMode === 'trace'
                          ? 'Run Waterfall'
                          : (activeFile?.resource.name ?? 'Artifact')}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label="Close inspector pane"
                      onClick={() => setShowArtifactPane(false)}
                      className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-hidden">
                    {rightPaneMode === 'trace' ? (
                      <TraceViewer
                        spans={traceSpans}
                        selectedSpanId={selectedTraceSpanId}
                        onSelectedSpanIdChange={setSelectedTraceSpanId}
                        defaultTreeWidth={236}
                        renderPayload={(payload) => (
                          <JsonViewer value={payload} toolbar={false} defaultExpandDepth={2} />
                        )}
                      />
                    ) : activeFile ? (
                      <FileViewer
                        resource={activeFile.resource}
                        registry={registry}
                        toolbar={false}
                      />
                    ) : null}
                  </div>
                </div>
              </Panel>
            </>
          ) : null}
        </PanelGroup>
      </div>
    </div>
  )
}
