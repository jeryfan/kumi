// Interactive showcase demo for @jeryfan/kumi/ai (AgentThread, PromptComposer dual-form, MessageBubble quote/edit, AgentProcessTimeline Thinking/Tool/MCP/Subagent) (playground-only).
import {
  AgentProcessTimeline,
  AgentThread,
  MessageBubble,
  PromptComposer,
  type AgentAttachment,
  type AgentInlineEntity,
  type AgentMessage,
  type AgentProcessStep,
  type EditableMessageDraft,
  type MessageQuoteRef,
  type PromptComposerLayout,
  type PromptMentionItem,
  type PromptModelOption,
  type PromptPlusMenuItem,
  type PromptSlashCommand,
  type PromptVoiceState
} from '@jeryfan/kumi/ai'
import { highlightCodeToHtml } from '@jeryfan/kumi/code-editor'
import {
  FileText,
  GitPullRequest,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Mic,
  Paperclip,
  Play,
  Plug,
  Search,
  Sparkles,
  Terminal
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

const SAMPLE_ARCH_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAAC0CAIAAABqhmJGAAACy0lEQVR42u3awQnCQBRF0ZRgPxZgBVYQCbi3Ad1akTW4tgD3okQ0C0GiYAEyE3SUfx63gg8HZjHVpbtJ+tMqJ5AAlgSwJIAlgCUBLAlgSQBLAEsCWBLAEsCSAJYEsCSAJYAlASwJYEkASwBLAlgSwBLAksIArps2bKm3Gm2WYUu91XjVhaok4OO5D1ge4MP9GrA8wKeuDxLAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAP8FvBssU4qMuDUWwEMMMAAAwywJ7QnNMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAA/wzgsGUADlsG4FAVAyypbABLAEsCWBLAEsCSAJYEsCSAJYAlASwJYAlgSQBLAlgSwBLAkgCWBLAkgCWAJQEsqQzg7W4vaWAlAfdmNmAAmwEMsBnAZgawGcAAmwEMsBnAZgawGcAAmwEMsBnAZgADbAbwZwFPpnPpGbcAC2CAARbAAAMsgAEWwAADLIABBlgAAwywAPaRwwxggM0ABtgMYDMD2AxggM0ANjOAzQAG2AxggM0Afq1uWql4AAMsgAGWAAZYAhhgAQwwwAIYYAlggCWAfeQwA9jMADYDGGAzgAE2A9gMYIDNAAbYDGAzA9gMYIDNAAbYDGAzA9gMYIDNADYzgM0A/jZgSQMrBlhS2QCWAJYEsCSAJYAlASwJYEkASwBLAlgSwBLAkgCWBLAkgCWAJQEsCWBJAEsASwJYEsASwJL+qgdA/hFKq9XEvgAAAABJRU5ErkJggg=='

const SAMPLE_DIFF_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAAC0CAIAAABqhmJGAAACHklEQVR42u3dsQmAMBRFUStbSzt7XSE7OIo72Fu6gUPoRq5g6QIpBIMkcuBMELjVD7yqaQegUJUnAAEDAgYEDAIGBAwIGBAwCBgQMCBgEDAgYEDAgIBBwICAgWwC7voAJCRgELCAQcCAgEHAAgYBCxgEDAgYBCxgEHDcuh38mOQEjIARMAIWsIARsIAFLGAEjIAF7IwEAhYwCBgQMAhYwCBgQMCAgEHAAgYBA/kGDNhGAgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCAgEHAz9RjABISMAhYwCBgQMAgYAGDgAUMAgYEDAIWMAgY+F3A07nDxwQsYAQsYAEjYAGDgAWMgAUsYATsjAQIGAQsYBAwIGAQsIBBwAIGAQMCBgELGAQsYCg8YMA6ISBgEDAgYEDAgIBBwICAAQEDvlKCv9CAgAEBg4AFDAIGBAwCFjAIWMAgYEDAIGAD31jlFrCAEbCAEbCABYyABSxgBCxgELAzEghYwCBgAYOAAQGDgAUMAgYEDAIWMAhYwCBgIKeAAeuEgIBBwICAAQEDAgYBAwIGBAy8DbjrA5CQgEHAAgYBAwIGAQsYBCxgEDAgYBCwgEHAcfNyUTRRCRgBI2AELGABI2ABC1jACBgB44wEAhYwCBgQMAhYwCBgAYOAAQGDgAUMAgZKDRiwjQQIGAQMCBgQMCBgEDAgYEDAgIBBwICAAQGDgAEBAwIGBAwCBgQMJHMD0CJV3v6uO7IAAAAASUVORK5CYII='

const MODELS: readonly PromptModelOption[] = [
  { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', badge: 'Balanced' },
  { value: 'gpt-5', label: 'GPT-5', badge: 'Reasoning' },
  { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', badge: '1M ctx' }
]

const SLASH_COMMANDS: readonly PromptSlashCommand[] = [
  {
    id: 'audit',
    command: 'audit',
    label: 'Audit Component A11y',
    description: 'Check ARIA roles, keyboard nav, and focus contrast',
    insertText: '/audit '
  },
  {
    id: 'mcp',
    command: 'mcp',
    label: 'Inspect MCP Tools',
    description: 'List connected MCP servers and pending approvals',
    insertText: '/mcp '
  }
]

const MENTIONS: readonly PromptMentionItem[] = [
  {
    id: 'composer',
    label: 'PromptComposer.tsx',
    subtitle: 'src/components/ai',
    kind: 'file',
    icon: <FileText size={13} />
  },
  {
    id: 'timeline',
    label: 'AgentProcessTimeline.tsx',
    subtitle: 'src/components/ai',
    kind: 'file',
    icon: <FileText size={13} />
  }
]

const INITIAL_PROCESS_STEPS: readonly AgentProcessStep[] = [
  {
    id: 'st-think',
    kind: 'thinking',
    title: 'Planning component contract verification',
    status: 'success',
    durationMs: 1420,
    content:
      'Checking structured MessageBubble attachment rendering (1/2-4/5+ image grids and file cards), verifying quote-reply scroll & highlight target, and inspecting MCP approval gate before modifying release notes.'
  },
  {
    id: 'st-read',
    kind: 'tool',
    title: 'Read src/components/ai/types.ts',
    subtitle: 'lines 1–180',
    status: 'success',
    durationMs: 94,
    toolName: 'read_file',
    icon: <Search size={13} />,
    input: { path: 'src/components/ai/types.ts', range: [1, 180] },
    output: { exports: ['MessageBubble', 'AgentProcessTimeline', 'PromptComposer'] }
  },
  {
    id: 'st-mcp',
    kind: 'mcp',
    title: 'list_pull_requests',
    subtitle: 'jeryfan/kumi · open',
    status: 'awaiting-approval',
    toolName: 'list_pull_requests',
    mcpServer: {
      name: 'github',
      icon: <GitPullRequest size={12.5} />,
      transport: 'http'
    },
    input: { repo: 'jeryfan/kumi', state: 'open', limit: 5 },
    approval: {
      reason: 'Read open pull requests from github MCP server to attach release context.',
      approveLabel: 'Approve MCP',
      rejectLabel: 'Reject'
    }
  },
  {
    id: 'st-sub',
    kind: 'subagent',
    title: 'Verification Runner',
    subtitle: 'vitest · oxlint · boundaries',
    status: 'success',
    durationMs: 2180,
    subagent: {
      id: 'sub-qa-1',
      name: 'Verification Runner',
      steps: [
        {
          id: 'sub-1',
          kind: 'tool',
          title: 'Run vitest src/components/ai/',
          subtitle: '42 passed',
          status: 'success',
          durationMs: 1420,
          icon: <Terminal size={12.5} />,
          output: { files: 4, passed: 42, failed: 0 }
        },
        {
          id: 'sub-2',
          kind: 'status',
          title: 'Boundary & craft guardrails clean',
          status: 'success',
          durationMs: 120
        }
      ]
    }
  }
]

const INITIAL_MESSAGES: readonly AgentMessage[] = [
  {
    id: 'ai-u1',
    role: 'user',
    authorLabel: 'You',
    timestamp: '10:02',
    groupPosition: 'single',
    content:
      'Review the updated [[doc:ai-spec|AI Suite Blueprint]] and verify the quote-reply + MCP timeline flow.',
    attachments: [
      {
        id: 'att-img-1',
        kind: 'image',
        name: 'ai-suite-architecture.png',
        url: SAMPLE_ARCH_PNG,
        thumbnailUrl: SAMPLE_ARCH_PNG,
        mimeType: 'image/png',
        size: 18420
      },
      {
        id: 'att-file-1',
        kind: 'file',
        name: 'kumi-ai-contract.pdf',
        extension: 'pdf',
        mimeType: 'application/pdf',
        size: 438_272
      }
    ]
  },
  {
    id: 'ai-a1',
    role: 'assistant',
    authorLabel: 'Kumi Assistant',
    timestamp: '10:02',
    durationMs: 3690,
    meta: { model: 'claude-sonnet-4', tokens: 1480, durationMs: 3690, cost: '$0.0049' },
    parts: [
      {
        type: 'process',
        id: 'proc-1',
        steps: INITIAL_PROCESS_STEPS
      },
      {
        type: 'text',
        id: 't1',
        text: `Verified the Phase 2 & Phase 3 contracts across [[doc:ai-spec|AI Suite Blueprint]] and [[task:AI-02|AI-02]].\n\n- **Dual-Form Composer**: Switch to **Mobile Compact** above to test the 44px single-line pill (\`+\` left, mic right) expanding smoothly into the desktop rounded card on focus.\n- **Lossless Edit & Quote**: Hover any message to **Reply** (quotes into the composer) or **Edit** your sent message — image/file attachments and quotes stay intact on resend.\n- **MCP & Subagent Timeline**: Approve or Reject the pending \`github / list_pull_requests\` MCP step directly inline.\n\n\`\`\`ts\nimport { AgentProcessTimeline, MessageBubble, PromptComposer } from '@jeryfan/kumi/ai'\n\`\`\``
      }
    ],
    citations: [
      { id: 'c1', label: 'MessageBubble.tsx', title: 'src/components/ai/MessageBubble.tsx' },
      {
        id: 'c2',
        label: 'AgentProcessTimeline.tsx',
        title: 'src/components/ai/AgentProcessTimeline.tsx'
      }
    ]
  },
  {
    id: 'ai-u2',
    role: 'user',
    authorLabel: 'You',
    timestamp: '10:04',
    groupPosition: 'single',
    quote: {
      messageId: 'ai-a1',
      authorName: 'Kumi Assistant',
      previewText:
        'Verified the Phase 2 & Phase 3 contracts across AI Suite Blueprint — Dual-Form Composer, Lossless Edit & Quote, MCP Timeline.'
    },
    content:
      'Looks clean! Click the quote pill above to jump & highlight the original assistant message, or edit this bubble without losing the quote.'
  }
]

const CTRL_BTN =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover'
const CTRL_BTN_ACTIVE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-sm border border-kumi-ring bg-kumi-ring/10 px-2.5 text-xs font-medium text-kumi-fg'

export function AiSuiteDemo(): ReactNode {
  const [viewTab, setViewTab] = useState<'thread' | 'bubble' | 'timeline'>('thread')
  const [composerLayout, setComposerLayout] = useState<PromptComposerLayout>('expanded')
  const [timelineVariant, setTimelineVariant] = useState<'timeline' | 'cards'>('timeline')
  const [messages, setMessages] = useState<readonly AgentMessage[]>(INITIAL_MESSAGES)
  const [pendingAttachments, setPendingAttachments] = useState<readonly AgentAttachment[]>([])
  const [replyingTo, setReplyingTo] = useState<MessageQuoteRef | null>(null)
  const [composerValue, setComposerValue] = useState('')
  const [voiceState, setVoiceState] = useState<PromptVoiceState>('idle')
  const [voiceSeconds, setVoiceSeconds] = useState(0)
  const [model, setModel] = useState('claude-sonnet-4')
  const [streaming, setStreaming] = useState(false)
  const [standaloneBubble, setStandaloneBubble] = useState<{
    readonly text: string
    readonly attachments: readonly AgentAttachment[]
    readonly quote: MessageQuoteRef | null
  }>({
    text: 'Attached the new architecture diagram & diff preview — click Edit to verify lossless editing preserves images, files, and the quoted reference.',
    attachments: [
      {
        id: 'sb-img-1',
        kind: 'image',
        name: 'architecture-flow.png',
        url: SAMPLE_ARCH_PNG,
        thumbnailUrl: SAMPLE_ARCH_PNG,
        mimeType: 'image/png',
        size: 18420
      },
      {
        id: 'sb-img-2',
        kind: 'image',
        name: 'timeline-diff.png',
        url: SAMPLE_DIFF_PNG,
        thumbnailUrl: SAMPLE_DIFF_PNG,
        mimeType: 'image/png',
        size: 15240
      },
      {
        id: 'sb-file-1',
        kind: 'file',
        name: 'mcp-protocol-notes.md',
        extension: 'md',
        mimeType: 'text/markdown',
        size: 24_576
      }
    ],
    quote: {
      messageId: 'ref-orig',
      authorName: 'Design Review',
      previewText: 'Make sure editing a sent message preserves images, files, and quoted context.'
    }
  })
  const [standaloneSteps, setStandaloneSteps] =
    useState<readonly AgentProcessStep[]>(INITIAL_PROCESS_STEPS)
  const [standaloneLive, setStandaloneLive] = useState(false)
  const [eventLog, setEventLog] = useState<string>(
    'Try Mobile Compact composer, Voice state, Quote reply, Lossless Edit, or MCP Approval.'
  )

  const timersRef = useRef<number[]>([])
  const voiceIntervalRef = useRef<number | null>(null)

  const clearRunTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id)
    }
    timersRef.current = []
  }

  useEffect(() => {
    return () => {
      clearRunTimers()
      if (voiceIntervalRef.current !== null) window.clearInterval(voiceIntervalRef.current)
    }
  }, [])

  const handleVoiceToggle = () => {
    if (voiceState === 'idle') {
      setVoiceState('recording')
      setVoiceSeconds(0)
      setEventLog('Voice recording active — click Finish to simulate transcription.')
      voiceIntervalRef.current = window.setInterval(() => {
        setVoiceSeconds((s) => s + 1)
      }, 1000)
      return
    }
    if (voiceState === 'recording') {
      if (voiceIntervalRef.current !== null) {
        window.clearInterval(voiceIntervalRef.current)
        voiceIntervalRef.current = null
      }
      setVoiceState('transcribing')
      setEventLog('Transcribing audio clip…')
      const tid = window.setTimeout(() => {
        setVoiceState('idle')
        setComposerValue((prev) =>
          prev
            ? `${prev} Summarize the open PR checks via GitHub MCP.`
            : 'Summarize the open PR checks via GitHub MCP.'
        )
        setEventLog('Voice transcript inserted into PromptComposer.')
      }, 850)
      timersRef.current.push(tid)
    }
  }

  const handleVoiceCancel = () => {
    if (voiceIntervalRef.current !== null) {
      window.clearInterval(voiceIntervalRef.current)
      voiceIntervalRef.current = null
    }
    setVoiceState('idle')
    setVoiceSeconds(0)
    setEventLog('Voice recording cancelled.')
  }

  const plusMenuItems = useMemo<readonly PromptPlusMenuItem[]>(
    () => [
      {
        id: 'attach-sample-img',
        label: 'Attach Architecture Diagram',
        description: 'Insert sample SVG image attachment',
        icon: <ImageIcon size={13.5} />,
        onSelect: () => {
          setPendingAttachments((prev) => [
            ...prev,
            {
              id: `img-${Date.now().toString(36)}`,
              kind: 'image',
              name: 'timeline-diff.png',
              url: SAMPLE_DIFF_PNG,
              thumbnailUrl: SAMPLE_DIFF_PNG,
              mimeType: 'image/png',
              size: 15240
            }
          ])
          setEventLog('Attached sample image to composer.')
        }
      },
      {
        id: 'attach-sample-file',
        label: 'Attach Spec Document',
        description: 'Insert sample PDF file attachment',
        icon: <Paperclip size={13.5} />,
        onSelect: () => {
          setPendingAttachments((prev) => [
            ...prev,
            {
              id: `file-${Date.now().toString(36)}`,
              kind: 'file',
              name: 'release-checklist.pdf',
              extension: 'pdf',
              mimeType: 'application/pdf',
              size: 192_400
            }
          ])
          setEventLog('Attached release-checklist.pdf to composer.')
        }
      }
    ],
    []
  )

  const handleEntityClick = (entity: AgentInlineEntity) => {
    setEventLog(
      `Entity clicked -> kind="${entity.kind}", id="${entity.id}", label="${entity.label}"`
    )
  }

  const handleStepApproval = (stepId: string, approved: boolean) => {
    const patchSteps = (steps: readonly AgentProcessStep[]): readonly AgentProcessStep[] =>
      steps.map((step) =>
        step.id === stepId
          ? {
              ...step,
              status: approved ? 'success' : 'error',
              durationMs: approved ? 310 : 45,
              output: approved
                ? { openPrs: 2, latest: '#48 feat(ai): dual-form composer & process timeline' }
                : undefined,
              error: approved ? undefined : 'Rejected by reviewer'
            }
          : step
      )

    setMessages((prev) =>
      prev.map((msg) => ({
        ...msg,
        parts: msg.parts?.map((part) =>
          part.type === 'process' ? { ...part, steps: patchSteps(part.steps) } : part
        )
      }))
    )
    setStandaloneSteps((prev) => patchSteps(prev))
    setEventLog(`MCP step "${stepId}" ${approved ? 'approved' : 'rejected'}.`)
  }

  const handleQuoteMessage = (msg: AgentMessage) => {
    const firstText =
      msg.content ??
      msg.parts?.find(
        (part): part is Extract<typeof part, { type: 'text' }> => part.type === 'text'
      )?.text ??
      ''
    setReplyingTo({
      messageId: msg.id,
      authorName: msg.authorLabel ?? (msg.role === 'user' ? 'You' : 'Kumi Assistant'),
      previewText: firstText.replace(/\s+/g, ' ').slice(0, 120),
      attachmentCount: msg.attachments?.length
    })
    setEventLog(`Quoting message "${msg.id}" in PromptComposer.`)
  }

  const handleEditDraft = (msg: AgentMessage, draft: EditableMessageDraft) => {
    setMessages((prev) =>
      prev.map((item) =>
        item.id === msg.id
          ? {
              ...item,
              content: draft.text,
              attachments: draft.attachments,
              quote: draft.quote ?? undefined
            }
          : item
      )
    )
    setEventLog(
      `Lossless edit saved (${draft.attachments.length} attachment(s), quote ${draft.quote ? 'preserved' : 'cleared'}).`
    )
  }

  const triggerLiveAgentFlow = (promptText: string, attachments: readonly AgentAttachment[]) => {
    clearRunTimers()
    const userMsg: AgentMessage = {
      id: `u-${Date.now().toString(36)}`,
      role: 'user',
      authorLabel: 'You',
      timestamp: 'Now',
      groupPosition: 'single',
      content: promptText,
      attachments: attachments.length > 0 ? attachments : undefined,
      quote: replyingTo ?? undefined
    }
    const assistantId = `a-${Date.now().toString(36)}`
    const stepThinkId = `live-think-${assistantId}`
    const stepReadId = `live-read-${assistantId}`
    const stepSearchId = `live-search-${assistantId}`
    const stepMcpId = `live-mcp-${assistantId}`

    setMessages((prev) => [
      ...prev,
      userMsg,
      {
        id: assistantId,
        role: 'assistant',
        authorLabel: 'Kumi Assistant',
        timestamp: 'Now',
        status: 'streaming',
        meta: { model },
        parts: [
          {
            type: 'process',
            id: `proc-${assistantId}`,
            steps: [
              {
                id: stepThinkId,
                kind: 'thinking',
                title: 'Analyzing request and selecting tools',
                status: 'running',
                content:
                  'Breaking down the prompt into workspace inspection, parallel search, and MCP verification…'
              }
            ]
          }
        ]
      }
    ])
    setReplyingTo(null)
    setPendingAttachments([])
    setStreaming(true)
    setEventLog('Streaming live agent flow: Thinking → Parallel Tools → MCP → Final Reply')

    timersRef.current.push(
      window.setTimeout(() => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  parts: [
                    {
                      type: 'process',
                      id: `proc-${assistantId}`,
                      steps: [
                        {
                          id: stepThinkId,
                          kind: 'thinking',
                          title: 'Analyzing request and selecting tools',
                          status: 'success',
                          durationMs: 780,
                          content:
                            'Breaking down the prompt into workspace inspection, parallel search, and MCP verification. Running read_file and grep_code concurrently.'
                        },
                        {
                          id: stepReadId,
                          kind: 'tool',
                          title: 'Read src/components/ai/PromptComposer.tsx',
                          subtitle: 'compact ↔ expanded',
                          status: 'running',
                          icon: <FileText size={12.5} />,
                          input: { path: 'src/components/ai/PromptComposer.tsx' }
                        },
                        {
                          id: stepSearchId,
                          kind: 'tool',
                          title: 'Search MCP step tests',
                          subtitle: '4 matches',
                          status: 'running',
                          icon: <Search size={12.5} />,
                          input: { query: 'mcpServer' }
                        }
                      ]
                    }
                  ]
                }
              : m
          )
        )
      }, 750)
    )

    timersRef.current.push(
      window.setTimeout(() => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  parts: [
                    {
                      type: 'process',
                      id: `proc-${assistantId}`,
                      steps: [
                        {
                          id: stepThinkId,
                          kind: 'thinking',
                          title: 'Analyzing request and selecting tools',
                          status: 'success',
                          durationMs: 780,
                          content:
                            'Breaking down the prompt into workspace inspection, parallel search, and MCP verification. Running read_file and grep_code concurrently.'
                        },
                        {
                          id: stepReadId,
                          kind: 'tool',
                          title: 'Read src/components/ai/PromptComposer.tsx',
                          subtitle: 'compact ↔ expanded',
                          status: 'success',
                          durationMs: 140,
                          icon: <FileText size={12.5} />,
                          output: { lines: 612, layoutModes: ['expanded', 'compact', 'auto'] }
                        },
                        {
                          id: stepSearchId,
                          kind: 'tool',
                          title: 'Search MCP step tests',
                          subtitle: '4 matches',
                          status: 'success',
                          durationMs: 118,
                          icon: <Search size={12.5} />,
                          output: { matches: 4 }
                        },
                        {
                          id: stepMcpId,
                          kind: 'mcp',
                          title: 'fetch_ci_summary',
                          subtitle: 'jeryfan/kumi · main',
                          status: 'running',
                          toolName: 'fetch_ci_summary',
                          mcpServer: {
                            name: 'github',
                            icon: <Plug size={12.5} />,
                            transport: 'http'
                          },
                          input: { branch: 'main' }
                        }
                      ]
                    }
                  ]
                }
              : m
          )
        )
      }, 1500)
    )

    timersRef.current.push(
      window.setTimeout(() => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  status: 'complete',
                  durationMs: 2240,
                  parts: [
                    {
                      type: 'process',
                      id: `proc-${assistantId}`,
                      steps: [
                        {
                          id: stepThinkId,
                          kind: 'thinking',
                          title: 'Analyzing request and selecting tools',
                          status: 'success',
                          durationMs: 780,
                          content:
                            'Breaking down the prompt into workspace inspection, parallel search, and MCP verification.'
                        },
                        {
                          id: stepReadId,
                          kind: 'tool',
                          title: 'Read src/components/ai/PromptComposer.tsx',
                          subtitle: 'compact ↔ expanded',
                          status: 'success',
                          durationMs: 140,
                          icon: <FileText size={12.5} />,
                          output: { lines: 612 }
                        },
                        {
                          id: stepSearchId,
                          kind: 'tool',
                          title: 'Search MCP step tests',
                          subtitle: '4 matches',
                          status: 'success',
                          durationMs: 118,
                          icon: <Search size={12.5} />,
                          output: { matches: 4 }
                        },
                        {
                          id: stepMcpId,
                          kind: 'mcp',
                          title: 'fetch_ci_summary',
                          subtitle: 'jeryfan/kumi · main',
                          status: 'success',
                          durationMs: 420,
                          toolName: 'fetch_ci_summary',
                          mcpServer: {
                            name: 'github',
                            icon: <Plug size={12.5} />,
                            transport: 'http'
                          },
                          output: { status: 'green', checks: '42/42 ai tests' }
                        }
                      ]
                    },
                    {
                      type: 'text',
                      id: `reply-${assistantId}`,
                      text: `Completed live run for **"${promptText}"** using **${model}**.\n\nNotice how the 4-step process (Thinking → Parallel Tools → MCP) automatically collapsed into a compact summary row once all steps succeeded cleanly.`
                    }
                  ]
                }
              : m
          )
        )
        setStreaming(false)
        setEventLog('Live agent flow settled and auto-collapsed.')
      }, 2350)
    )
  }

  const handleStop = () => {
    clearRunTimers()
    setStreaming(false)
    setMessages((prev) =>
      prev.map((m) => (m.status === 'streaming' ? { ...m, status: 'aborted' } : m))
    )
    setEventLog('Generation stopped — turnActive guard halted orphaned step spinners.')
  }

  const formattedVoiceDuration = `0:${String(voiceSeconds).padStart(2, '0')}`

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setViewTab('thread')}
          className={viewTab === 'thread' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <MessageSquare size={12.5} />
          <span>AgentThread + Composer</span>
        </button>
        <button
          type="button"
          onClick={() => setViewTab('bubble')}
          className={viewTab === 'bubble' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <Layers size={12.5} />
          <span>MessageBubble</span>
        </button>
        <button
          type="button"
          onClick={() => setViewTab('timeline')}
          className={viewTab === 'timeline' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <Plug size={12.5} />
          <span>AgentProcessTimeline</span>
        </button>

        {viewTab === 'thread' ? (
          <>
            <span className="mx-1 h-4 w-px bg-kumi-border" aria-hidden="true" />
            <button
              type="button"
              onClick={() =>
                setComposerLayout((prev) =>
                  prev === 'expanded' ? 'compact' : prev === 'compact' ? 'auto' : 'expanded'
                )
              }
              className={composerLayout === 'compact' ? CTRL_BTN_ACTIVE : CTRL_BTN}
            >
              <span>
                Composer:{' '}
                {composerLayout === 'expanded'
                  ? 'Desktop Expanded'
                  : composerLayout === 'compact'
                    ? 'Mobile Compact'
                    : 'Auto'}
              </span>
            </button>
            <button type="button" onClick={handleVoiceToggle} className={CTRL_BTN}>
              <Mic size={12} />
              <span>{voiceState === 'idle' ? 'Simulate Voice' : `Voice: ${voiceState}`}</span>
            </button>
            <button
              type="button"
              disabled={streaming}
              onClick={() =>
                triggerLiveAgentFlow('Run parallel verification and fetch GitHub MCP status', [])
              }
              className={CTRL_BTN}
            >
              <Play size={12} />
              <span>Simulate Live Flow</span>
            </button>
          </>
        ) : viewTab === 'timeline' ? (
          <>
            <span className="mx-1 h-4 w-px bg-kumi-border" aria-hidden="true" />
            <button
              type="button"
              onClick={() =>
                setTimelineVariant((prev) => (prev === 'timeline' ? 'cards' : 'timeline'))
              }
              className={CTRL_BTN}
            >
              <span>Variant: {timelineVariant}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setStandaloneLive((prev) => {
                  const next = !prev
                  setStandaloneSteps((steps) =>
                    steps.map((s) =>
                      s.id === 'st-think' ? { ...s, status: next ? 'running' : 'success' } : s
                    )
                  )
                  return next
                })
              }}
              className={standaloneLive ? CTRL_BTN_ACTIVE : CTRL_BTN}
            >
              <span>{standaloneLive ? 'Streaming: ON' : 'Streaming: Settled'}</span>
            </button>
          </>
        ) : null}

        <span className="ms-auto inline-flex max-w-sm items-center gap-1.5 truncate text-[11.5px] text-kumi-fg-muted">
          <Sparkles size={12.5} className="shrink-0 text-kumi-ring" />
          <span className="truncate">{eventLog}</span>
        </span>
      </div>

      {viewTab === 'thread' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
          <AgentThread
            messages={messages}
            collapseLongMessages={{ maxHeight: 260, minChars: 340 }}
            highlightCode={highlightCodeToHtml}
            onEntityClick={handleEntityClick}
            onQuoteMessage={handleQuoteMessage}
            onJumpToQuote={(targetId) => setEventLog(`Jumped & highlighted message "${targetId}".`)}
            onEditDraft={handleEditDraft}
            onPreviewAttachment={(att) => setEventLog(`Preview attachment: ${att.name}`)}
            onApproveStep={(step) => handleStepApproval(step.id, true)}
            onRejectStep={(step) => handleStepApproval(step.id, false)}
            onOpenSubagent={(subId) => setEventLog(`Opened subagent view: ${subId}`)}
            followUpPrompts={[
              {
                id: 'f1',
                label: 'Run live parallel flow',
                prompt: 'Check AI suite tests and inspect open GitHub MCP pull requests'
              }
            ]}
            onSelectFollowUp={(item) => triggerLiveAgentFlow(item.prompt, [])}
            className="min-h-0 flex-1 border-0"
          />
          <div
            className={`border-t border-kumi-border p-3 ${
              composerLayout === 'compact' ? 'mx-auto w-full max-w-[400px]' : ''
            }`}
          >
            <PromptComposer
              layout={composerLayout}
              value={composerValue}
              onValueChange={setComposerValue}
              modelOptions={MODELS}
              modelValue={model}
              onModelChange={setModel}
              slashCommands={SLASH_COMMANDS}
              mentions={MENTIONS}
              plusMenuItems={plusMenuItems}
              attachments={pendingAttachments}
              onAttachFiles={(files) => {
                const next: AgentAttachment[] = files.map((file) => ({
                  id: `upload-${Date.now().toString(36)}-${file.name}`,
                  kind: file.type.startsWith('image/') ? 'image' : 'file',
                  name: file.name,
                  mimeType: file.type || undefined,
                  size: file.size
                }))
                setPendingAttachments((prev) => [...prev, ...next])
              }}
              onRemoveAttachment={(id) =>
                setPendingAttachments((prev) => prev.filter((item) => item.id !== id))
              }
              replyingTo={replyingTo}
              onCancelReply={() => setReplyingTo(null)}
              voiceState={voiceState}
              voiceDuration={formattedVoiceDuration}
              onVoiceToggle={handleVoiceToggle}
              onVoiceCancel={handleVoiceCancel}
              streaming={streaming}
              onSubmit={(text, atts) => {
                setComposerValue('')
                triggerLiveAgentFlow(text, atts)
              }}
              onStop={handleStop}
              placeholder={
                composerLayout === 'compact'
                  ? 'Tap to expand composer…'
                  : 'Ask anything, type / or @, or click + to attach…'
              }
            />
          </div>
        </div>
      ) : viewTab === 'bubble' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4">
          <MessageBubble
            role="user"
            authorLabel="You"
            timestamp="10:15"
            groupPosition="first"
            content={standaloneBubble.text}
            attachments={standaloneBubble.attachments}
            quote={standaloneBubble.quote ?? undefined}
            onQuoteClick={(id) => setEventLog(`Clicked standalone quote -> ${id}`)}
            onPreviewAttachment={(att) => setEventLog(`Previewed standalone media: ${att.name}`)}
            onEditSubmit={(draft) => {
              setStandaloneBubble(draft)
              setEventLog(
                `Standalone MessageBubble edited cleanly (${draft.attachments.length} attachments, quote ${draft.quote ? 'kept' : 'removed'}).`
              )
            }}
            onQuote={() => setEventLog('Quoted standalone user bubble.')}
          />
          <MessageBubble
            role="user"
            authorLabel="You"
            timestamp="10:16"
            groupPosition="last"
            quote={{
              messageId: 'deleted-msg',
              authorName: 'System',
              deleted: true
            }}
            content="Grouped consecutive bubble with tight corners and deleted-quote fallback."
          />
          <MessageBubble
            role="assistant"
            assistantStyle="bubble"
            authorLabel="Kumi Assistant"
            timestamp="10:16"
            highlightCode={highlightCodeToHtml}
            content={`Standalone **MessageBubble** works both inside \`AgentThread\` and independently with \`assistantStyle="flat" | "bubble"\`, grouped corners, multi-image grids, and lossless \`EditableMessageDraft\`.`}
            onQuote={() => setEventLog('Quoted standalone assistant bubble.')}
            onRegenerate={() => setEventLog('Triggered regenerate on standalone bubble.')}
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4">
          <AgentProcessTimeline
            steps={standaloneSteps}
            variant={timelineVariant}
            turnActive={standaloneLive}
            autoCollapseOnComplete={false}
            onApproveStep={(step) => handleStepApproval(step.id, true)}
            onRejectStep={(step) => handleStepApproval(step.id, false)}
            onOpenSubagent={(subId) => setEventLog(`Opened subagent: ${subId}`)}
          />
        </div>
      )}
    </div>
  )
}
