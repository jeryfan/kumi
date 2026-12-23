// Route #/agent: Agent Studio — split-pane AI agent thread + live artifact viewer workspace (playground-only).
import {
  AgentThread,
  PromptComposer,
  type AgentArtifactRef,
  type AgentAttachment,
  type AgentMessage,
  type AgentStarterPrompt
} from '@jeryfan/kumi/ai'
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import { Panel, PanelGroup, PanelHandle } from '@jeryfan/kumi/panel-group'
import { TraceViewer, type TraceSpan } from '@jeryfan/kumi/trace-viewer'
import { FileViewer } from '@jeryfan/kumi/viewer'
import { sanitizeMarkdownHtml } from '@jeryfan/kumi/viewer/sanitize'
import {
  Activity,
  Bot,
  FileCode2,
  FileSpreadsheet,
  FileText,
  GitBranch,
  PanelRight,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Terminal,
  X
} from 'lucide-react'
import { Marked } from 'marked'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import { usePlaygroundWorkspace } from '../workspaceContext.js'
import { createInitialAgentTrace, createTurnTrace } from './agentTraceData.js'

const MODEL_OPTIONS = ['claude-sonnet-4', 'gemini-2.5-pro', 'gpt-4.1'] as const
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

const STARTER_PROMPTS: readonly AgentStarterPrompt[] = [
  {
    id: 'sp-arch',
    title: 'Review layout engine',
    subtitle: 'Trace binary split-tree invariants and inspect layoutEngine.ts',
    prompt: 'Review layoutEngine.ts and explain how panel split ratios stay balanced.',
    icon: <FileCode2 size={14} />
  },
  {
    id: 'sp-diagram',
    title: 'Inspect data pipeline',
    subtitle: 'Open system-flow.mmd and summarize the zero-peer plugin stages',
    prompt: 'Summarize the file viewer pipeline in system-flow.mmd.',
    icon: <GitBranch size={14} />
  },
  {
    id: 'sp-budgets',
    title: 'Audit bundle budgets',
    subtitle: 'Inspect bundle-budgets.xlsx and highlight tree-shaking headroom',
    prompt: 'Check bundle-budgets.xlsx and report which chunks have the tightest budget.',
    icon: <FileSpreadsheet size={14} />
  }
]

function createInitialThread(): readonly AgentMessage[] {
  return [
    {
      id: 'msg-u1',
      role: 'user',
      timestamp: '09:41',
      content:
        'Audit how Kumi isolates dark-mode portals across nested scopes and link the relevant architecture doc.'
    },
    {
      id: 'msg-a1',
      role: 'assistant',
      authorLabel: 'Kumi Agent',
      timestamp: '09:41',
      status: 'complete',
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
          artifact: {
            id: 'file-architecture-notes',
            title: 'Architecture Notes.md',
            kind: 'Markdown',
            subtitle: 'docs/Architecture Notes.md'
          }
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
            '```tsx\n<KumiProvider data-theme="dark">\n  <AgentThread messages={messages} />\n</KumiProvider>\n```'
        },
        {
          type: 'artifact',
          id: 'art-part-1',
          artifact: {
            id: 'file-architecture-notes',
            title: 'Architecture Notes.md',
            kind: 'Markdown',
            subtitle: 'Layering & portal isolation spec',
            icon: <FileText size={15} />
          }
        }
      ]
    }
  ]
}

export function AgentStudioApp(): ReactNode {
  const { files, filesById } = usePlaygroundWorkspace()
  const registry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const [messages, setMessages] = useState<readonly AgentMessage[]>(() => createInitialThread())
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

  const timersRef = useRef<number[]>([])
  const activeStreamMsgIdRef = useRef<string | null>(null)

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id)
    }
    timersRef.current = []
  }, [])

  useEffect(() => clearTimers, [clearTimers])

  const activeFile = useMemo(
    () => filesById.get(activeArtifactId) ?? files[0] ?? null,
    [filesById, activeArtifactId, files]
  )

  const handleOpenArtifact = useCallback((artifact: AgentArtifactRef) => {
    setActiveArtifactId(artifact.id)
    setRightPaneMode('artifact')
    setShowArtifactPane(true)
  }, [])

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
    const msgId = activeStreamMsgIdRef.current
    activeStreamMsgIdRef.current = null
    if (!msgId) return
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              status: 'aborted',
              parts: m.parts?.map((p) =>
                p.type === 'reasoning' && p.status === 'streaming'
                  ? { ...p, status: 'complete' }
                  : p.type === 'tool-call' && p.status === 'running'
                    ? { ...p, status: 'error', error: 'Cancelled by user' }
                    : p
              )
            }
          : m
      )
    )
  }, [clearTimers])

  const runSimulatedTurn = useCallback(
    (
      promptText: string,
      submittedAttachments: readonly AgentAttachment[],
      options?: { readonly replaceFromMessageId?: string }
    ) => {
      clearTimers()
      const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      const stamp = Date.now()
      const userId = `msg-u-${stamp}`
      const assistantId = `msg-a-${stamp + 1}`
      activeStreamMsgIdRef.current = assistantId

      const lower = promptText.toLowerCase()
      const targetArtifact: AgentArtifactRef =
        lower.includes('diagram') || lower.includes('flow')
          ? {
              id: 'file-system-flow',
              title: 'system-flow.mmd',
              kind: 'Mermaid',
              subtitle: 'Viewer pipeline diagram',
              icon: <GitBranch size={15} />
            }
          : lower.includes('budget') || lower.includes('xlsx') || lower.includes('bundle')
            ? {
                id: 'file-bundle-budgets',
                title: 'bundle-budgets.xlsx',
                kind: 'Spreadsheet',
                subtitle: 'Chunk budget audit',
                icon: <FileSpreadsheet size={15} />
              }
            : {
                id: 'file-layout-engine',
                title: 'layoutEngine.ts',
                kind: 'TypeScript',
                subtitle: 'src/layoutEngine.ts',
                icon: <FileCode2 size={15} />
              }

      const initialAssistant: AgentMessage = {
        id: assistantId,
        role: 'assistant',
        authorLabel: 'Kumi Agent',
        timestamp: nowLabel,
        status: 'streaming',
        parts: [
          {
            type: 'reasoning',
            id: `${assistantId}-r`,
            status: 'streaming',
            content: `Inspecting workspace context for "${promptText.slice(0, 64)}"…`
          }
        ]
      }

      if (options?.replaceFromMessageId) {
        const replaceId = options.replaceFromMessageId
        setMessages((prev) => {
          const targetIdx = prev.findIndex((m) => m.id === replaceId)
          const base = targetIdx >= 0 ? prev.slice(0, targetIdx) : prev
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
                        id: `${assistantId}-r`,
                        status: 'complete',
                        durationMs: 920,
                        content: reasoningFull
                      },
                      {
                        type: 'tool-call',
                        id: `${assistantId}-tc`,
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
        }, 550)
      )

      // Stream code fence across two chunks so mid-stream open fence rendering is visible live.
      const replyChunks = [
        `Opened **${targetArtifact.title}** via the decoupled \`onOpenArtifact\` bridge without coupling \`@jeryfan/kumi/ai\` to \`@jeryfan/kumi/viewer\`.`,
        `\n\nKey verified properties:\n- **Domain isolation**: \`ai\` renders pure UI primitives and emits typed \`AgentArtifactRef\` callbacks.\n- **Streaming UX**: scrolling up pauses auto-follow and surfaces the Jump to latest pill.`,
        `\n\n\`\`\`ts\n<AgentThread\n  messages={messages}`,
        `\n  activeArtifactId="${targetArtifact.id}"\n  onOpenArtifact={(art) => openInViewer(art.id)}\n/>\n\`\`\``
      ]

      timersRef.current.push(
        window.setTimeout(() => {
          setActiveArtifactId(targetArtifact.id)
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    parts: [
                      {
                        type: 'reasoning',
                        id: `${assistantId}-r`,
                        status: 'complete',
                        durationMs: 920,
                        content: reasoningFull
                      },
                      {
                        type: 'tool-call',
                        id: `${assistantId}-tc`,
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
                        type: 'text',
                        id: `${assistantId}-t`,
                        text: replyChunks[0] ?? ''
                      }
                    ]
                  }
                : m
            )
          )
        }, 1050)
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
        }, 1450)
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
        }, 1850)
      )

      timersRef.current.push(
        window.setTimeout(() => {
          activeStreamMsgIdRef.current = null
          setStreaming(false)
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    status: 'complete',
                    parts: [
                      ...(m.parts ?? []).map((p) =>
                        p.type === 'text' ? { ...p, text: replyChunks.join('') } : p
                      ),
                      {
                        type: 'artifact',
                        id: `${assistantId}-art`,
                        artifact: targetArtifact
                      }
                    ]
                  }
                : m
            )
          )
        }, 2300)
      )
    },
    [clearTimers, model]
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
    setAttachments((prev) => [
      ...prev,
      ...incoming.map((file, idx) => ({
        id: `att-${Date.now()}-${idx}`,
        name: file.name,
        mimeType: file.type,
        size: file.size
      }))
    ])
  }, [])

  const handleResetThread = useCallback(() => {
    clearTimers()
    activeStreamMsgIdRef.current = null
    setStreaming(false)
    setComposerValue('')
    setAttachments([])
    setMessages([])
    setTraceSpans([])
    setSelectedTraceSpanId(null)
  }, [clearTimers])

  const handleLoadSample = useCallback(() => {
    clearTimers()
    activeStreamMsgIdRef.current = null
    setStreaming(false)
    setComposerValue('')
    setAttachments([])
    setMessages(createInitialThread())
    setActiveArtifactId('file-architecture-notes')
    setTraceSpans(createInitialAgentTrace(model))
    setSelectedTraceSpanId('span-synth')
  }, [clearTimers, model])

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
        replaceFromMessageId: msg.id
      })
    },
    [messages, runSimulatedTurn]
  )

  const threadPane = (
    <AgentThread
      messages={messages}
      renderMarkdown={useMarkedRenderer ? renderStudioMarkdown : undefined}
      activeArtifactId={
        showArtifactPane && rightPaneMode === 'artifact' ? activeArtifactId : undefined
      }
      onOpenArtifact={handleOpenArtifact}
      starterPrompts={STARTER_PROMPTS}
      onSelectStarterPrompt={(item) => runSimulatedTurn(item.prompt, [])}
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
          onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
          leadingSlot={
            <label className="inline-flex items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle px-2 py-1 text-[11px] font-medium text-kumi-fg-muted focus-within:border-kumi-ring focus-within:ring-2 focus-within:ring-kumi-ring/35">
              <Bot size={12} className="text-kumi-ring" aria-hidden="true" />
              <select
                aria-label="Model"
                value={model}
                onChange={(event) => {
                  const next = MODEL_OPTIONS.find((opt) => opt === event.target.value)
                  if (next) setModel(next)
                }}
                className="bg-kumi-surface-subtle text-[11px] font-medium text-kumi-fg focus:outline-none"
              >
                {MODEL_OPTIONS.map((opt) => (
                  <option key={opt} value={opt} className="bg-kumi-surface text-kumi-fg">
                    {opt}
                  </option>
                ))}
              </select>
            </label>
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
            Agent Studio
          </span>
          <span className="hidden rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] font-medium text-kumi-fg-muted sm:inline-flex">
            {model}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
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
              onClick={handleResetThread}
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
