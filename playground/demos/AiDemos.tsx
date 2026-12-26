// Interactive showcase demo for @jeryfan/kumi/ai (AgentThread, PromptComposer, MessageBubble inline editing, and AgentProcessTimeline) (playground-only).
import {
  AgentProcessTimeline,
  AgentThread,
  MessageBubble,
  PromptComposer,
  type AgentAttachment,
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
  Paperclip,
  Play,
  Plug,
  Search,
  Square,
  Terminal
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

const SAMPLE_ARCH_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAAC0CAIAAABqhmJGAAACy0lEQVR42u3awQnCQBRF0ZRgPxZgBVYQCbi3Ad1akTW4tgD3okQ0C0GiYAEyE3SUfx63gg8HZjHVpbtJ+tMqJ5AAlgSwJIAlgCUBLAlgSQBLAEsCWBLAEsCSAJYEsCSAJYAlASwJYEkASwBLAlgSwBLAksIArps2bKm3Gm2WYUu91XjVhaok4OO5D1ge4MP9GrA8wKeuDxLAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAP8FvBssU4qMuDUWwEMMMAAAwywJ7QnNMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAA/wzgsGUADlsG4FAVAyypbABLAEsCWBLAEsCSAJYEsCSAJYAlASwJYAlgSQBLAlgSwBLAkgCWBLAkgCWAJQEsqQzg7W4vaWAlAfdmNmAAmwEMsBnAZgawGcAAmwEMsBnAZgawGcAAmwEMsBnAZgADbAbwZwFPpnPpGbcAC2CAARbAAAMsgAEWwAADLIABBlgAAwywAPaRwwxggM0ABtgMYDMD2AxggM0ANjOAzQAG2AxggM0Afq1uWql4AAMsgAGWAAZYAhhgAQwwwAIYYAlggCWAfeQwA9jMADYDGGAzgAE2A9gMYIDNAAbYDGAzA9gMYIDNAAbYDGAzA9gMYIDNADYzgM0A/jZgSQMrBlhS2QCWAJYEsCSAJYAlASwJYEkASwBLAlgSwBLAkgCWBLAkgCWAJQEsCWBJAEsASwJYEsASwJL+qgdA/hFKq9XEvgAAAABJRU5ErkJggg=='

const SAMPLE_DIFF_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAAC0CAIAAABqhmJGAAACHklEQVR42u3dsQmAMBRFUStbSzt7XSE7OIo72Fu6gUPoRq5g6QIpBIMkcuBMELjVD7yqaQegUJUnAAEDAgYEDAIGBAwIGBAwCBgQMCBgEDAgYEDAgIBBwICAgWwC7voAJCRgELCAQcCAgEHAAgYBCxgEDAgYBCxgEHDcuh38mOQEjIARMAIWsIARsIAFLGAEjIAF7IwEAhYwCBgQMAhYwCBgQMCAgEHAAgYBA/kGDNhGAgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCAgEHAz9RjABISMAhYwCBgQMAgYAGDgAUMAgYEDAIWMAgY+F3A07nDxwQsYAQsYAEjYAGDgAWMgAUsYATsjAQIGAQsYBAwIGAQsIBBwAIGAQMCBgELGAQsYCg8YMA6ISBgEDAgYEDAgIBBwICAAQEDvlKCv9CAgAEBg4AFDAIGBAwCFjAIWMAgYEDAIGAD31jlFrCAEbCAEbCABYyABSxgBCxgELAzEghYwCBgAYOAAQGDgAUMAgYEDAIWMAhYwCBgIKeAAeuEgIBBwICAAQEDAgYBAwIGBAy8DbjrA5CQgEHAAgYBAwIGAQsYBCxgEDAgYBCwgEHAcfNyUTRRCRgBI2AELGABI2ABC1jACBgB44wEAhYwCBgQMAhYwCBgAYOAAQGDgAUMAgZKDRiwjQQIGAQMCBgQMCBgEDAgYEDAgIBBwICAAQGDgAEBAwIGBAwCBgQMJHMD0CJV3v6uO7IAAAAASUVORK5CYII='

const MODELS: readonly PromptModelOption[] = [
  { value: 'gpt-5', label: 'GPT-5', badge: 'Reasoning' },
  { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', badge: 'Balanced' },
  { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', badge: '1M ctx' }
]

const SLASH_COMMANDS: readonly PromptSlashCommand[] = [
  {
    id: 'review',
    command: 'review',
    label: 'Review Diff',
    description: 'Audit accessibility, keyboard focus, and token contrast',
    insertText: '/review '
  },
  {
    id: 'mcp',
    command: 'mcp',
    label: 'Inspect MCP Tools',
    description: 'List connected MCP servers and available tool schemas',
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
    id: 'styles',
    label: 'ai.css',
    subtitle: 'src/components/ai',
    kind: 'file',
    icon: <FileText size={13} />
  }
]

const INITIAL_PROCESS_STEPS: readonly AgentProcessStep[] = [
  {
    id: 'st-think',
    kind: 'thinking',
    title: 'Checking elevation tokens and inline editor parity',
    status: 'success',
    durationMs: 1240,
    content:
      'Auditing composer border contrast across nested light/dark scopes, verifying auto-resize stability in MessageInlineEditor, and checking open PR verification results.'
  },
  {
    id: 'st-read',
    kind: 'tool',
    title: 'Read src/components/ai/ai.css',
    subtitle: 'tokens & elevation',
    status: 'success',
    durationMs: 86,
    toolName: 'read_file',
    icon: <Search size={13} />,
    input: { path: 'src/components/ai/ai.css', range: [1, 160] },
    output: { layers: ['components.kumi'], themes: ['light', 'dark', 'nested'] }
  },
  {
    id: 'st-mcp',
    kind: 'mcp',
    title: 'list_pull_requests',
    subtitle: 'jeryfan/kumi · open',
    status: 'success',
    durationMs: 290,
    toolName: 'list_pull_requests',
    mcpServer: {
      name: 'github',
      icon: <GitPullRequest size={12.5} />,
      transport: 'http'
    },
    input: { repo: 'jeryfan/kumi', state: 'open', limit: 5 },
    output: {
      openPrs: 2,
      latest: '#52 polish(ai): sculptural composer & in-place message edit'
    }
  },
  {
    id: 'st-sub',
    kind: 'subagent',
    title: 'Verification Runner',
    subtitle: 'vitest · oxlint · boundaries',
    status: 'success',
    durationMs: 1940,
    subagent: {
      id: 'sub-qa-1',
      name: 'Verification Runner',
      steps: [
        {
          id: 'sub-1',
          kind: 'tool',
          title: 'vitest run src/components/ai',
          subtitle: '42 passed',
          status: 'success',
          durationMs: 1380,
          icon: <Terminal size={12.5} />,
          output: { files: 4, passed: 42, failed: 0 }
        },
        {
          id: 'sub-2',
          kind: 'status',
          title: 'Boundary & craft checks clean',
          status: 'success',
          durationMs: 110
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
      'Audit the elevation tokens in [[doc:theme-spec|Surface Elevation Spec]] and align the composer with the inline message editor.',
    attachments: [
      {
        id: 'att-img-1',
        kind: 'image',
        name: 'elevation-study.png',
        url: SAMPLE_ARCH_PNG,
        thumbnailUrl: SAMPLE_ARCH_PNG,
        mimeType: 'image/png',
        size: 18420
      },
      {
        id: 'att-file-1',
        kind: 'file',
        name: 'surface-tokens.pdf',
        extension: 'pdf',
        mimeType: 'application/pdf',
        size: 438_272
      }
    ]
  },
  {
    id: 'ai-a1',
    role: 'assistant',
    authorLabel: 'Kumi',
    timestamp: '10:02',
    durationMs: 3560,
    meta: { model: 'gpt-5', tokens: 1240 },
    parts: [
      {
        type: 'process',
        id: 'proc-1',
        steps: INITIAL_PROCESS_STEPS
      },
      {
        type: 'text',
        id: 't1',
        text: `Both surfaces now share a single hairline-and-ambient-lift elevation language across [[doc:theme-spec|Surface Elevation Spec]] and [[task:AI-14|AI-14]].\n\n- **Unified Floating Card**: Soft layered shadow, \`22px\` expanded radius (morphing smoothly from a \`48px\` capsule pill), and whisper-quiet focus halo without harsh outer outlines.\n- **In-Place Message Editing**: Editing unlocks the message card directly with borderless auto-resizing text, recessed media pills, and an integrated footer.\n\n\`\`\`ts\nimport { AgentThread, MessageBubble, PromptComposer } from '@jeryfan/kumi/ai'\n\`\`\``
      }
    ],
    citations: [
      { id: 'c1', label: 'PromptComposer.tsx', title: 'src/components/ai/PromptComposer.tsx' },
      { id: 'c2', label: 'MessageBubble.tsx', title: 'src/components/ai/MessageBubble.tsx' }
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
      authorName: 'Kumi',
      previewText:
        'Both surfaces now share a single hairline-and-ambient-lift elevation language across light and dark scopes.'
    },
    content:
      'Keep the user bubble surface calm and neutral so code blocks and the floating composer carry the visual focus.'
  }
]

const TAB_BTN =
  'inline-flex h-6 items-center rounded-full px-2.5 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:text-kumi-fg'
const TAB_BTN_ACTIVE =
  'inline-flex h-6 items-center rounded-full bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg shadow-kumi-sm'
const QUIET_CTRL =
  'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-40'
const QUIET_CTRL_ACTIVE =
  'inline-flex h-7 items-center gap-1.5 rounded-full bg-kumi-surface-subtle px-2.5 text-[11.5px] font-medium text-kumi-fg'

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
  const [model, setModel] = useState('gpt-5')
  const [streaming, setStreaming] = useState(false)
  const [standaloneBubble, setStandaloneBubble] = useState<{
    readonly text: string
    readonly attachments: readonly AgentAttachment[]
    readonly quote: MessageQuoteRef | null
  }>({
    text: 'Here are the updated elevation captures and protocol notes for the review pass.',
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
      previewText: 'Keep attachments and quoted references intact when revising a prompt.'
    }
  })
  const [standaloneSteps, setStandaloneSteps] =
    useState<readonly AgentProcessStep[]>(INITIAL_PROCESS_STEPS)
  const [standaloneLive, setStandaloneLive] = useState(false)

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
      const tid = window.setTimeout(() => {
        setVoiceState('idle')
        setComposerValue((prev) =>
          prev
            ? `${prev} Summarize open PR checks via GitHub MCP.`
            : 'Summarize open PR checks via GitHub MCP.'
        )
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
  }

  const plusMenuItems = useMemo<readonly PromptPlusMenuItem[]>(
    () => [
      {
        id: 'attach-sample-img',
        label: 'Attach Architecture Capture',
        description: 'PNG · 18 KB',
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
        }
      },
      {
        id: 'attach-sample-file',
        label: 'Attach Spec Document',
        description: 'PDF · 188 KB',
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
        }
      }
    ],
    []
  )

  const handleQuoteMessage = (msg: AgentMessage) => {
    const firstText =
      msg.content ??
      msg.parts?.find(
        (part): part is Extract<typeof part, { type: 'text' }> => part.type === 'text'
      )?.text ??
      ''
    setReplyingTo({
      messageId: msg.id,
      authorName: msg.authorLabel ?? (msg.role === 'user' ? 'You' : 'Kumi'),
      previewText: firstText.replace(/\s+/g, ' ').slice(0, 120),
      attachmentCount: msg.attachments?.length
    })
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
        authorLabel: 'Kumi',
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
                title: 'Inspecting workspace and selecting tools',
                status: 'running',
                content:
                  'Checking local component styles, test assertions, and connected GitHub MCP status…'
              }
            ]
          }
        ]
      }
    ])
    setReplyingTo(null)
    setPendingAttachments([])
    setStreaming(true)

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
                          title: 'Inspecting workspace and selecting tools',
                          status: 'success',
                          durationMs: 740,
                          content:
                            'Checking local component styles, test assertions, and connected GitHub MCP status.'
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
                          title: 'Search ai.css elevation tokens',
                          subtitle: '5 scopes',
                          status: 'running',
                          icon: <Search size={12.5} />,
                          input: { query: '--_kumi-ai-composer' }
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
                          title: 'Inspecting workspace and selecting tools',
                          status: 'success',
                          durationMs: 740,
                          content:
                            'Checking local component styles, test assertions, and connected GitHub MCP status.'
                        },
                        {
                          id: stepReadId,
                          kind: 'tool',
                          title: 'Read src/components/ai/PromptComposer.tsx',
                          subtitle: 'compact ↔ expanded',
                          status: 'success',
                          durationMs: 132,
                          icon: <FileText size={12.5} />,
                          output: { layoutModes: ['expanded', 'compact', 'auto'] }
                        },
                        {
                          id: stepSearchId,
                          kind: 'tool',
                          title: 'Search ai.css elevation tokens',
                          subtitle: '5 scopes',
                          status: 'success',
                          durationMs: 108,
                          icon: <Search size={12.5} />,
                          output: { matches: 5 }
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
                  durationMs: 2180,
                  parts: [
                    {
                      type: 'process',
                      id: `proc-${assistantId}`,
                      steps: [
                        {
                          id: stepThinkId,
                          kind: 'thinking',
                          title: 'Inspecting workspace and selecting tools',
                          status: 'success',
                          durationMs: 740,
                          content:
                            'Checking local component styles, test assertions, and connected GitHub MCP status.'
                        },
                        {
                          id: stepReadId,
                          kind: 'tool',
                          title: 'Read src/components/ai/PromptComposer.tsx',
                          subtitle: 'compact ↔ expanded',
                          status: 'success',
                          durationMs: 132,
                          icon: <FileText size={12.5} />,
                          output: { layoutModes: ['expanded', 'compact', 'auto'] }
                        },
                        {
                          id: stepSearchId,
                          kind: 'tool',
                          title: 'Search ai.css elevation tokens',
                          subtitle: '5 scopes',
                          status: 'success',
                          durationMs: 108,
                          icon: <Search size={12.5} />,
                          output: { matches: 5 }
                        },
                        {
                          id: stepMcpId,
                          kind: 'mcp',
                          title: 'fetch_ci_summary',
                          subtitle: 'jeryfan/kumi · main',
                          status: 'success',
                          durationMs: 390,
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
                      text: `All checks are green on **main** for **"${promptText}"** (${model}). The composer card, compact pill expansion, and in-place message editor are aligned across both themes.`
                    }
                  ]
                }
              : m
          )
        )
        setStreaming(false)
      }, 2350)
    )
  }

  const handleStop = () => {
    clearRunTimers()
    setStreaming(false)
    setMessages((prev) =>
      prev.map((m) => (m.status === 'streaming' ? { ...m, status: 'aborted' } : m))
    )
  }

  const formattedVoiceDuration = `0:${String(voiceSeconds).padStart(2, '0')}`

  const composerElement = (
    <div className={composerLayout === 'compact' ? 'mx-auto w-full max-w-[440px]' : 'w-full'}>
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
        placeholder="Ask anything…"
      />
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface">
      {/* Whisper-quiet floating control bar */}
      <div className="mx-auto flex w-full max-w-[760px] shrink-0 items-center justify-between gap-2 px-6 pt-3 pb-1">
        <div
          role="tablist"
          aria-label="AI views"
          className="inline-flex items-center gap-0.5 rounded-full bg-kumi-surface-subtle/85 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewTab === 'thread'}
            onClick={() => setViewTab('thread')}
            className={viewTab === 'thread' ? TAB_BTN_ACTIVE : TAB_BTN}
          >
            Thread
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewTab === 'bubble'}
            onClick={() => setViewTab('bubble')}
            className={viewTab === 'bubble' ? TAB_BTN_ACTIVE : TAB_BTN}
          >
            Bubbles
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewTab === 'timeline'}
            onClick={() => setViewTab('timeline')}
            className={viewTab === 'timeline' ? TAB_BTN_ACTIVE : TAB_BTN}
          >
            Timeline
          </button>
        </div>

        {viewTab === 'thread' ? (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setComposerLayout((prev) => (prev === 'expanded' ? 'compact' : 'expanded'))
              }
              className={composerLayout === 'compact' ? QUIET_CTRL_ACTIVE : QUIET_CTRL}
            >
              {composerLayout === 'compact' ? 'Compact' : 'Expanded'}
            </button>
            <button
              type="button"
              onClick={
                streaming
                  ? handleStop
                  : () => triggerLiveAgentFlow('Check open PRs and verify AI suite tests', [])
              }
              className={streaming ? QUIET_CTRL_ACTIVE : QUIET_CTRL}
            >
              {streaming ? (
                <Square size={10} fill="currentColor" strokeWidth={0} aria-hidden="true" />
              ) : (
                <Play size={11} aria-hidden="true" />
              )}
              <span>{streaming ? 'Stop' : 'Stream'}</span>
            </button>
          </div>
        ) : viewTab === 'timeline' ? (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setTimelineVariant((prev) => (prev === 'timeline' ? 'cards' : 'timeline'))
              }
              className={QUIET_CTRL}
            >
              {timelineVariant === 'timeline' ? 'Timeline' : 'Cards'}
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
              className={standaloneLive ? QUIET_CTRL_ACTIVE : QUIET_CTRL}
            >
              {standaloneLive ? 'Live' : 'Settled'}
            </button>
          </div>
        ) : null}
      </div>

      {viewTab === 'thread' ? (
        <AgentThread
          messages={messages}
          collapseLongMessages={{ maxHeight: 380, minChars: 700 }}
          highlightCode={highlightCodeToHtml}
          onQuoteMessage={handleQuoteMessage}
          onEditDraft={handleEditDraft}
          followUpPrompts={[
            {
              id: 'f1',
              label: 'Check GitHub MCP status',
              prompt: 'Check AI suite tests and inspect open GitHub MCP pull requests'
            }
          ]}
          onSelectFollowUp={(item) => triggerLiveAgentFlow(item.prompt, [])}
          composer={composerElement}
          className="min-h-0 flex-1 border-0"
        />
      ) : viewTab === 'bubble' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-6 pb-16">
          <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5">
            <MessageBubble
              role="user"
              authorLabel="You"
              timestamp="10:15"
              groupPosition="first"
              content={standaloneBubble.text}
              attachments={standaloneBubble.attachments}
              quote={standaloneBubble.quote ?? undefined}
              onQuoteClick={() => {}}
              onPreviewAttachment={() => {}}
              onAttachEditFiles={(files) =>
                files.map((file) => ({
                  id: `edit-${Date.now().toString(36)}-${file.name}`,
                  kind: file.type.startsWith('image/') ? 'image' : 'file',
                  name: file.name,
                  mimeType: file.type || undefined,
                  size: file.size
                }))
              }
              onEditSubmit={(draft) => setStandaloneBubble(draft)}
              onQuote={() => {}}
            />
            <MessageBubble
              role="user"
              authorLabel="You"
              timestamp="10:15"
              groupPosition="last"
              content="Let's verify both light and dark surface contrast before merging."
              onQuote={() => {}}
            />
            <MessageBubble
              role="assistant"
              assistantStyle="bubble"
              groupPosition="single"
              authorLabel="Kumi"
              timestamp="10:16"
              highlightCode={highlightCodeToHtml}
              quote={{
                messageId: 'sb-1',
                authorName: 'You',
                previewText: 'Here are the updated elevation captures and protocol notes.'
              }}
              content={`Checked both light and dark token cascades.\n\n\`\`\`css\n.kumi-ai-composer {\n  border-radius: 22px;\n  border: 1px solid var(--_kumi-ai-composer-border);\n}\n\`\`\``}
              onQuoteClick={() => {}}
              onQuote={() => {}}
              onRegenerate={() => {}}
            />
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-6">
          <div className="mx-auto w-full max-w-[760px]">
            <AgentProcessTimeline
              steps={standaloneSteps}
              variant={timelineVariant}
              turnActive={standaloneLive}
              autoCollapseOnComplete={false}
            />
          </div>
        </div>
      )}
    </div>
  )
}
