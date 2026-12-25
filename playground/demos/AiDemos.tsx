// Interactive showcase demo for @jeryfan/kumi/ai (AgentThread, ReasoningBlock, ToolCallCard, PromptComposer) (playground-only).
import {
  AgentThread,
  PromptComposer,
  type AgentInlineEntity,
  type AgentMessage,
  type PromptMentionItem,
  type PromptModelOption,
  type PromptSlashCommand
} from '@jeryfan/kumi/ai'
import { highlightCodeToHtml } from '@jeryfan/kumi/code-editor'
import { Bookmark, FileText, Share2, Sparkles, Terminal } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

const MODELS: readonly PromptModelOption[] = [
  { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', badge: 'Balanced' },
  { value: 'gpt-4o', label: 'GPT-4o', badge: 'Fast' },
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
    id: 'tokens',
    command: 'tokens',
    label: 'Inspect Theme Tokens',
    description: 'Compare light and dark token contrast',
    insertText: '/tokens '
  }
]

const MENTIONS: readonly PromptMentionItem[] = [
  {
    id: 'tab-group',
    label: 'TabGroup.tsx',
    subtitle: 'src/components/tab-group',
    kind: 'file',
    icon: <FileText size={13} />
  },
  {
    id: 'agent-thread',
    label: 'AgentThread.tsx',
    subtitle: 'src/components/ai',
    kind: 'file',
    icon: <FileText size={13} />
  }
]

const INITIAL_MESSAGES: readonly AgentMessage[] = [
  {
    id: 'ai-u1',
    role: 'user',
    authorLabel: 'You',
    timestamp: '10:02',
    content:
      'Review [[doc:tokens|tokens.css]] and check [[agent:reviewer|Reviewer]] notes on [[task:T-104|T-104]] in [[topic:shell-polish|Shell Polish]].'
  },
  {
    id: 'ai-a1',
    role: 'assistant',
    authorLabel: 'Kumi Assistant',
    timestamp: '10:02',
    durationMs: 1840,
    meta: { model: 'claude-sonnet-4', tokens: 1240, durationMs: 1840, cost: '$0.0042' },
    parts: [
      {
        type: 'reasoning',
        id: 'r1',
        title: 'Inspecting CSS @layer order and token parity',
        status: 'complete',
        durationMs: 620,
        content:
          'Verified all 26 --kumi-* tokens exist in both src/tokens.css and src/themes/tokens.ts, and confirmed zero !important declarations across 31 component stylesheets.'
      },
      {
        type: 'tool-call',
        id: 'tc1',
        name: 'run_boundary_check',
        summary: 'Scanned 224 TS/TSX files and 31 CSS files',
        status: 'success',
        durationMs: 112,
        icon: <Terminal size={13} />,
        input: { script: 'scripts/check-boundaries.mjs' },
        output: { codeFiles: 224, cssFiles: 31, violations: 0 }
      },
      {
        type: 'tool-call',
        id: 'tc2',
        name: 'apply_token_patch',
        summary: 'Awaiting human confirmation before writing token update',
        status: 'awaiting-approval',
        approvalNote:
          'Approve or reject this tool call to test the built-in human-in-the-loop gate.',
        input: { file: 'src/themes/presets.ts', preset: 'warm-paper' }
      },
      {
        type: 'text',
        id: 't1',
        text: `Completed review of [[doc:tokens|tokens.css]] and [[task:T-104|T-104]].\n\n### Highlights\n- **Entity Chips**: Click any inline chip like [[agent:reviewer|Reviewer]] or [[topic:shell-polish|Shell Polish]] to trigger \`onEntityClick\`.\n- **Smooth Collapse**: Long messages automatically fade and collapse when \`collapseLongMessages\` is enabled, with an inline expand toggle.\n- **Custom Code Highlighting**: Wired directly to \`highlightCodeToHtml\` from \`@jeryfan/kumi/code-editor\`.\n\n\`\`\`ts\nimport { AgentThread, PromptComposer } from '@jeryfan/kumi/ai'\n\nexport const config = {\n  collapseLongMessages: { maxHeight: 220, minChars: 240 },\n  renderMessageActions: (msg) => <CustomActionBar message={msg} />\n}\n\`\`\`\n\nAll 27 components remain zero-global-pollution and work cleanly both inside and outside \`<KumiProvider>\`.`
      }
    ],
    citations: [
      { id: 'c1', label: 'tokens.css', title: 'src/tokens.css' },
      { id: 'c2', label: 'presets.ts', title: 'src/themes/presets.ts' }
    ]
  }
]

export function AiSuiteDemo(): ReactNode {
  const [messages, setMessages] = useState<readonly AgentMessage[]>(INITIAL_MESSAGES)
  const [model, setModel] = useState('claude-sonnet-4')
  const [streaming, setStreaming] = useState(false)
  const [eventLog, setEventLog] = useState<string>(
    'Click any inline entity chip, Approve/Deny the tool card, or send a prompt.'
  )
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current)
    }
  }, [])

  const handleEntityClick = (entity: AgentInlineEntity) => {
    setEventLog(
      `Entity clicked -> kind="${entity.kind}", id="${entity.id}", label="${entity.label}"`
    )
  }

  const handleApproval = (toolCallId: string, approved: boolean) => {
    setMessages((prev) =>
      prev.map((msg) => ({
        ...msg,
        parts: msg.parts?.map((part) =>
          part.type === 'tool-call' && part.id === toolCallId
            ? {
                ...part,
                status: approved ? 'success' : 'error',
                output: approved ? { applied: true } : undefined,
                error: approved ? undefined : 'Denied by reviewer in playground'
              }
            : part
        )
      }))
    )
    setEventLog(`Tool call "${toolCallId}" ${approved ? 'approved' : 'denied'}.`)
  }

  const handleSubmit = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed) return
    const userMsg: AgentMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      authorLabel: 'You',
      timestamp: 'Now',
      content: trimmed
    }
    const assistantId = `a-${Date.now() + 1}`
    const fullReply = `Received your prompt for **${model}**: "${trimmed}".\n\nReferenced [[doc:readme|README.md]] and verified [[task:T-108|T-108]] cleanly in pure client-side streaming simulation.`
    let cursor = 0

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
        content: ''
      }
    ])
    setStreaming(true)

    timerRef.current = window.setInterval(() => {
      cursor += 12
      const done = cursor >= fullReply.length
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: fullReply.slice(0, cursor),
                status: done ? 'complete' : 'streaming',
                durationMs: done ? 680 : undefined
              }
            : m
        )
      )
      if (done && timerRef.current !== null) {
        window.clearInterval(timerRef.current)
        timerRef.current = null
        setStreaming(false)
      }
    }, 35)
  }

  const handleStop = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    setStreaming(false)
    setMessages((prev) =>
      prev.map((m) => (m.status === 'streaming' ? { ...m, status: 'aborted' } : m))
    )
    setEventLog('Stopped streaming response.')
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 p-4">
      <div className="flex items-center justify-between gap-2 rounded-kumi-md border border-kumi-border bg-kumi-bg/65 px-3 py-1.5 text-[11.5px] text-kumi-fg-muted">
        <span className="inline-flex items-center gap-1.5 truncate">
          <Sparkles size={13} className="flex-shrink-0 text-kumi-ring" />
          <span className="truncate">{eventLog}</span>
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <AgentThread
          messages={messages}
          collapseLongMessages={{ maxHeight: 220, minChars: 240 }}
          highlightCode={highlightCodeToHtml}
          onEntityClick={handleEntityClick}
          onApproveToolCall={(toolCall) => handleApproval(toolCall.id, true)}
          onRejectToolCall={(toolCall) => handleApproval(toolCall.id, false)}
          renderMessageActions={(msg) =>
            msg.role === 'assistant' ? (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setEventLog(`Bookmarked message ${msg.id}`)}
                  className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  <Bookmark size={11.5} />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEventLog(`Shared message ${msg.id}`)}
                  className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  <Share2 size={11.5} />
                  <span>Share</span>
                </button>
              </div>
            ) : null
          }
          followUpPrompts={[
            {
              id: 'f1',
              label: 'Check RTL support',
              prompt: 'Inspect RTL layout across all shell components'
            },
            {
              id: 'f2',
              label: 'Summarize tree-shaking',
              prompt: 'Summarize @jeryfan/kumi tree-shaking budgets'
            }
          ]}
          onSelectFollowUp={(item) => handleSubmit(item.prompt)}
          className="min-h-0 flex-1 border-0"
        />
        <div className="border-t border-kumi-border p-3">
          <PromptComposer
            modelOptions={MODELS}
            modelValue={model}
            onModelChange={setModel}
            slashCommands={SLASH_COMMANDS}
            mentions={MENTIONS}
            streaming={streaming}
            onSubmit={(text) => handleSubmit(text)}
            onStop={handleStop}
            placeholder="Try typing / for commands or @ for files…"
          />
        </div>
      </div>
    </div>
  )
}
