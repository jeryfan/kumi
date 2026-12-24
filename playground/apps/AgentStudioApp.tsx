// Route #/agent: Personal AI — Beacon AI assistant workbench with server-side tool pipeline, HITL approvals, Artifact Studio, and TraceViewer (playground-only).
import {
  AgentThread,
  PromptComposer,
  type AgentArtifactRef,
  type AgentAttachment,
  type AgentCitation,
  type AgentFollowUpPrompt,
  type AgentMessage,
  type AgentMessagePart,
  type AgentStarterPrompt,
  type AgentToolCallPart,
  type PromptMentionItem,
  type PromptModelOption,
  type PromptSlashCommand,
  type ToolCallStatus
} from '@jeryfan/kumi/ai'
import { CodeEditor, highlightCodeToHtml, normalizeCodeLanguage } from '@jeryfan/kumi/code-editor'
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import { MarkdownEditor, renderMarkdownBlocks } from '@jeryfan/kumi/markdown-editor'
import { Panel, PanelGroup, PanelHandle } from '@jeryfan/kumi/panel-group'
import {
  TraceViewer,
  type TraceSpan,
  type TraceSpanKind,
  type TraceSpanStatus
} from '@jeryfan/kumi/trace-viewer'
import { FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import { SidebarWorkbench, WorkbenchCanvas, WorkbenchSidebar } from '@jeryfan/kumi/workbench'
import { useNavigate } from '@tanstack/react-router'
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  Calculator,
  Check,
  ChevronDown,
  Code2,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderCode,
  GitBranch,
  Globe,
  MessageSquarePlus,
  PanelLeft,
  Pencil,
  PictureInPicture2,
  Pin,
  PinOff,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { apiRequest } from '../apiClient.js'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { subscribeOwnedCollection } from '../firebase.js'
import { useStudioSettings } from '../studioSettings.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import { usePlaygroundWorkspace } from '../workspaceContext.js'

const LOCAL_SESSIONS_KEY = 'beacon:agent:sessions:v1'
const LOCAL_ASSISTANTS_KEY = 'beacon:agent:assistants:v1'

const MODEL_OPTIONS: readonly PromptModelOption[] = [
  {
    value: 'claude-sonnet-4',
    label: 'Claude Sonnet 4',
    description: 'Balanced reasoning, coding, and tool orchestration',
    badge: '200K'
  },
  {
    value: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    description: 'Long-context synthesis and analytical workflows',
    badge: '1M'
  },
  {
    value: 'gpt-4.1',
    label: 'GPT-4.1',
    description: 'Fast structured writing and specification drafting',
    badge: '128K'
  },
  {
    value: 'deepseek-r1',
    label: 'DeepSeek R1',
    description: 'Step-by-step mathematical and architectural reasoning',
    badge: 'Reasoning'
  }
]

const AVAILABLE_TOOLS = [
  {
    id: 'python_eval',
    label: 'Python Calculator',
    description: 'Run exact math, MRR/CAGR growth, and statistics'
  },
  {
    id: 'workspace_search',
    label: 'Workspace Search',
    description: 'Search Team Wiki pages, Code Studio files, and Work Studio issues'
  },
  {
    id: 'create_artifact',
    label: 'Artifact Generator',
    description: 'Generate Markdown specs, Mermaid diagrams, HTML widgets, CSVs, and code'
  },
  {
    id: 'create_task',
    label: 'Create Issue (HITL)',
    description: 'Propose Work Studio tickets requiring explicit approval'
  },
  {
    id: 'save_wiki_page',
    label: 'Save Wiki Page (HITL)',
    description: 'Propose Team Wiki pages requiring explicit approval'
  },
  {
    id: 'write_code_file',
    label: 'Write Code File (HITL)',
    description: 'Propose Code Studio files requiring explicit approval'
  }
] as const

const SAFE_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif'
])

type ArtifactKind = 'markdown' | 'mermaid' | 'html' | 'csv' | 'code' | 'json'

interface StudioArtifact {
  readonly id: string
  readonly title: string
  readonly kind: ArtifactKind
  readonly language: string
  readonly content: string
  readonly updatedAt: string
  readonly sourceRoute?: '/docs' | '/ide' | '/workstudio'
}

interface AssistantProfile {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly icon?: string
  readonly systemPrompt: string
  readonly defaultModel: string
  readonly enabledTools: readonly string[]
  readonly builtIn?: boolean
}

const BUILTIN_ASSISTANTS: readonly AssistantProfile[] = [
  {
    id: 'general',
    name: 'General Assistant',
    description:
      'Balanced partner for workspace search, calculations, artifacts, and issue drafting.',
    icon: 'sparkles',
    systemPrompt:
      'You are a concise, accurate product & engineering assistant for the Beacon workspace.',
    defaultModel: 'claude-sonnet-4',
    enabledTools: [
      'python_eval',
      'workspace_search',
      'create_artifact',
      'create_task',
      'save_wiki_page'
    ],
    builtIn: true
  },
  {
    id: 'code-partner',
    name: 'Code Partner',
    description:
      'Focused on TypeScript/Python implementation, debugging, and architecture diagrams.',
    icon: 'code',
    systemPrompt:
      'Prioritize strongly typed, minimal, production-ready code and clear failure handling.',
    defaultModel: 'claude-sonnet-4',
    enabledTools: ['python_eval', 'workspace_search', 'create_artifact', 'write_code_file'],
    builtIn: true
  },
  {
    id: 'data-analyst',
    name: 'Data & Math Analyst',
    description: 'Verifies metrics, MRR/CAGR growth, cohort tables, and CSV summaries with Python.',
    icon: 'bar-chart',
    systemPrompt: 'Always compute exact figures using python_eval before summarizing conclusions.',
    defaultModel: 'gemini-2.5-pro',
    enabledTools: ['python_eval', 'workspace_search', 'create_artifact'],
    builtIn: true
  },
  {
    id: 'tech-writer',
    name: 'Technical Writer',
    description: 'Drafts PRDs, incident runbooks, RFCs, and structured Team Wiki documentation.',
    icon: 'book-open',
    systemPrompt:
      'Produce clear, structured Markdown documentation with tables, checklists, and concise headings.',
    defaultModel: 'gpt-4.1',
    enabledTools: ['workspace_search', 'create_artifact', 'save_wiki_page'],
    builtIn: true
  }
]

const BUILTIN_ASSISTANT_IDS = new Set(BUILTIN_ASSISTANTS.map((a) => a.id))

const SLASH_COMMANDS: readonly PromptSlashCommand[] = [
  {
    id: 'cmd-calc',
    command: 'calc',
    label: 'Calculate',
    description: 'Run exact Python math, MRR/CAGR growth, or statistics',
    icon: <Calculator size={12.5} aria-hidden="true" />
  },
  {
    id: 'cmd-search',
    command: 'search',
    label: 'Search Workspace',
    description: 'Query Team Wiki pages, Code Studio files, and Work Studio issues',
    icon: <Search size={12.5} aria-hidden="true" />
  },
  {
    id: 'cmd-artifact',
    command: 'artifact',
    label: 'Create Artifact',
    description: 'Generate a Mermaid diagram, HTML widget, CSV table, spec, or code snippet',
    icon: <Sparkles size={12.5} aria-hidden="true" />
  },
  {
    id: 'cmd-ticket',
    command: 'ticket',
    label: 'Create Issue (Approval)',
    description: 'Propose a Work Studio ticket with human-in-the-loop approval',
    icon: <ShieldCheck size={12.5} aria-hidden="true" />
  }
]

const STARTER_PROMPTS: readonly AgentStarterPrompt[] = [
  {
    id: 'sp-mrr',
    title: 'Calculate MRR growth & CAGR',
    subtitle: 'Run exact Python calculations on revenue growth from 42k to 58.5k over 4 months',
    prompt: 'Calculate MRR growth from 42k to 58.5k over 4 months and CAGR',
    icon: <Calculator size={14} />
  },
  {
    id: 'sp-search',
    title: 'Search Stripe idempotency',
    subtitle: 'Search Beacon Team Wiki pages, Code Studio files, and Work Studio issues',
    prompt: 'Search my Wiki & Issues for Stripe webhook idempotency',
    icon: <Search size={14} />
  },
  {
    id: 'sp-mermaid',
    title: 'Event ingestion sequence diagram',
    subtitle: 'Generate a live Mermaid diagram rendered in Artifact Studio',
    prompt: 'Create a Mermaid sequence diagram artifact for event ingestion',
    icon: <GitBranch size={14} />
  },
  {
    id: 'sp-ticket',
    title: 'Create UTC rollup bug ticket',
    subtitle: 'Prepares a Work Studio issue payload awaiting your explicit approval',
    prompt: 'Create a Work Studio bug ticket for UTC rollup timezone fix (requires approval)',
    icon: <ShieldCheck size={14} />
  }
]

const FOLLOW_UP_PROMPTS: readonly AgentFollowUpPrompt[] = [
  {
    id: 'fu-html',
    label: 'Create an interactive HTML overage estimator widget',
    prompt: '/artifact Create an interactive HTML overage estimator widget',
    icon: <Globe size={12} aria-hidden="true" />
  },
  {
    id: 'fu-csv',
    label: 'Generate Beacon monthly growth CSV table',
    prompt: '/artifact Generate a CSV table of Beacon monthly growth metrics',
    icon: <FileSpreadsheet size={12} aria-hidden="true" />
  },
  {
    id: 'fu-search-tiers',
    label: 'Search Cycle 18 pricing tiers & runbooks',
    prompt: '/search Cycle 18 metering billing pricing tiers and incident runbook',
    icon: <Search size={12} aria-hidden="true" />
  }
]

interface SerializedCitation {
  readonly id: string
  readonly label: string
  readonly title?: string
  readonly excerpt?: string
  readonly sourceType?: 'wiki' | 'code' | 'task'
  readonly sourceId?: string
  readonly path?: string
  readonly score?: number
}

type SerializedMessagePart =
  | { readonly type: 'text'; readonly id?: string; readonly text: string }
  | {
      readonly type: 'reasoning'
      readonly id?: string
      readonly title?: string
      readonly content: string
      readonly durationMs?: number
    }
  | {
      readonly type: 'tool-call'
      readonly id: string
      readonly name: string
      readonly summary?: string
      readonly status: ToolCallStatus
      readonly durationMs?: number
      readonly input?: unknown
      readonly output?: unknown
      readonly error?: string
      readonly approvalNote?: string
      readonly artifactId?: string
      readonly artifactTitle?: string
      readonly artifactKind?: string
    }
  | {
      readonly type: 'artifact'
      readonly id?: string
      readonly artifactId: string
      readonly title: string
      readonly kind?: string
      readonly subtitle?: string
    }

interface SerializedAttachment {
  readonly id: string
  readonly name: string
  readonly mimeType?: string
  readonly size?: number
  readonly previewUrl?: string
}

interface SerializedMessage {
  readonly id: string
  readonly role: 'user' | 'assistant'
  readonly content?: string
  readonly reasoning?: string
  readonly parts?: readonly SerializedMessagePart[]
  readonly attachments?: readonly SerializedAttachment[]
  readonly citations?: readonly SerializedCitation[]
  readonly authorLabel?: string
  readonly timestamp?: string
  readonly status?: 'complete' | 'error' | 'aborted'
  readonly errorMessage?: string
  readonly meta?: {
    readonly model?: string
    readonly tokens?: number
    readonly durationMs?: number
    readonly cost?: string
  }
}

interface StoredAiSession {
  readonly id: string
  readonly ownerId?: string
  readonly title: string
  readonly assistantId: string
  readonly model: string
  readonly pinned: boolean
  readonly messages: readonly SerializedMessage[]
  readonly artifacts: readonly StudioArtifact[]
  readonly traces: readonly TraceSpan[]
  readonly updatedAt: string
}

interface BackendCitation {
  readonly id: string
  readonly sourceType: 'wiki' | 'code' | 'task'
  readonly sourceId: string
  readonly title: string
  readonly path?: string
  readonly line?: number
  readonly snippet: string
  readonly score: number
}

interface BackendToolCall {
  readonly id: string
  readonly name: string
  readonly status: 'awaiting-approval' | 'completed' | 'error' | 'rejected'
  readonly input?: Record<string, unknown>
  readonly output?: unknown
  readonly durationMs?: number
}

interface BackendArtifact {
  readonly id: string
  readonly title: string
  readonly kind: ArtifactKind
  readonly language: string
  readonly content: string
  readonly updatedAt?: string
}

interface BackendTraceSpan {
  readonly id: string
  readonly parentId?: string | null
  readonly name: string
  readonly kind?: string
  readonly status?: string
  readonly startMs: number
  readonly durationMs: number
  readonly tokens?:
    | number
    | {
        readonly input?: number
        readonly output?: number
        readonly total?: number
      }
  readonly costUsd?: number
  readonly input?: unknown
  readonly output?: unknown
  readonly metadata?: Readonly<Record<string, unknown>>
  readonly attributes?: Readonly<Record<string, unknown>>
}

interface BackendRespondResponse {
  readonly id: string
  readonly role: 'assistant'
  readonly content: string
  readonly reasoning?: string
  readonly parts?: readonly Record<string, unknown>[]
  readonly toolCalls?: readonly BackendToolCall[]
  readonly citations?: readonly BackendCitation[]
  readonly artifacts?: readonly BackendArtifact[]
  readonly model: string
  readonly tokens?: number
  readonly usage?: {
    readonly promptTokens: number
    readonly completionTokens: number
    readonly totalTokens: number
  }
  readonly createdAt: string
  readonly traces?: readonly BackendTraceSpan[]
}

interface BackendToolApproveResponse {
  readonly toolCallId: string
  readonly toolName: string
  readonly status: 'completed' | 'rejected'
  readonly targetApp?: 'workstudio' | 'docs' | 'ide'
  readonly record?: Readonly<Record<string, unknown>>
  readonly output: Readonly<Record<string, unknown>>
  readonly trace?: BackendTraceSpan
}

interface ActionBanner {
  readonly tone: 'info' | 'success' | 'warning' | 'error'
  readonly message: string
  readonly actionLabel?: string
  readonly onAction?: () => void
}

interface AssistantEditorDraft {
  readonly id: string | null
  readonly name: string
  readonly description: string
  readonly systemPrompt: string
  readonly defaultModel: string
  readonly enabledTools: readonly string[]
}

function renderAssistantIcon(icon?: string, size = 13.5): ReactNode {
  switch (icon) {
    case 'code':
      return <Code2 size={size} aria-hidden="true" />
    case 'bar-chart':
      return <BarChart3 size={size} aria-hidden="true" />
    case 'book-open':
      return <BookOpen size={size} aria-hidden="true" />
    case 'sparkles':
      return <Sparkles size={size} aria-hidden="true" />
    default:
      return <Bot size={size} aria-hidden="true" />
  }
}

function renderArtifactIcon(kind?: string, size = 14): ReactNode {
  switch (kind) {
    case 'mermaid':
      return <GitBranch size={size} aria-hidden="true" />
    case 'html':
      return <Globe size={size} aria-hidden="true" />
    case 'csv':
      return <FileSpreadsheet size={size} aria-hidden="true" />
    case 'code':
    case 'json':
      return <FileCode2 size={size} aria-hidden="true" />
    default:
      return <FileText size={size} aria-hidden="true" />
  }
}

function renderToolIcon(toolName: string): ReactNode {
  switch (toolName) {
    case 'python_eval':
      return <Calculator size={12.5} aria-hidden="true" />
    case 'workspace_search':
      return <Search size={12.5} aria-hidden="true" />
    case 'create_artifact':
      return <Sparkles size={12.5} aria-hidden="true" />
    case 'create_task':
    case 'save_wiki_page':
    case 'write_code_file':
      return <ShieldCheck size={12.5} aria-hidden="true" />
    default:
      return <Activity size={12.5} aria-hidden="true" />
  }
}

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

function formatTimeLabel(iso?: string): string {
  const dt = iso ? new Date(iso) : new Date()
  if (Number.isNaN(dt.getTime())) return ''
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function formatRelativeDate(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return ''
  const diffMs = Date.now() - dt.getTime()
  const diffMin = Math.floor(diffMs / 60_000)
  if (diffMin < 1) return 'Just now'
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  return dt.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function mapToolStatus(status: string): ToolCallStatus {
  switch (status) {
    case 'awaiting-approval':
      return 'awaiting-approval'
    case 'running':
      return 'running'
    case 'pending':
      return 'pending'
    case 'completed':
    case 'success':
      return 'success'
    default:
      return 'error'
  }
}

function getApprovalNote(toolName: string): string {
  switch (toolName) {
    case 'create_task':
      return 'Persist this proposed issue directly to Work Studio?'
    case 'save_wiki_page':
      return 'Save this proposed document to Team Wiki?'
    case 'write_code_file':
      return 'Write this proposed source file into Code Studio?'
    default:
      return 'Approve this workspace write action?'
  }
}

function toRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  // Why: Runtime guard verified a non-null plain JSON object before inspecting string keys.
  return value as Record<string, unknown>
}

function summarizeToolCall(tc: {
  readonly name: string
  readonly input?: unknown
  readonly output?: unknown
  readonly status?: string
}): string {
  const inp = toRecord(tc.input)
  const out = toRecord(tc.output)

  if (tc.name === 'python_eval') {
    if (out && 'error' in out && out.error) return String(out.error).slice(0, 80)
    return 'Isolated Python evaluation'
  }
  if (tc.name === 'workspace_search') {
    const count = typeof out?.matchCount === 'number' ? out.matchCount : null
    const q = typeof inp?.query === 'string' ? inp.query.slice(0, 48) : ''
    return count !== null ? `${count} matches · ${q}` : q || 'Wiki, Code & Issues'
  }
  if (tc.name === 'create_artifact') {
    const title = typeof inp?.title === 'string' ? inp.title : 'Artifact'
    const kind = typeof inp?.kind === 'string' ? inp.kind : ''
    return kind ? `${kind} · ${title}` : title
  }
  if (tc.name === 'create_task') {
    const createdId = typeof out?.createdId === 'string' ? out.createdId : null
    if (createdId) return `Created ${createdId.toUpperCase()} in Work Studio`
    const title = typeof inp?.title === 'string' ? inp.title.slice(0, 64) : 'New Work Studio issue'
    return title
  }
  if (tc.name === 'save_wiki_page') {
    const createdId = typeof out?.createdId === 'string' ? out.createdId : null
    if (createdId) return `Saved ${createdId} to Team Wiki`
    const title = typeof inp?.title === 'string' ? inp.title.slice(0, 64) : 'New Wiki page'
    return title
  }
  if (tc.name === 'write_code_file') {
    const createdId = typeof out?.createdId === 'string' ? out.createdId : null
    if (createdId) return `Wrote ${createdId} to Code Studio`
    const path = typeof inp?.path === 'string' ? inp.path : 'Code file'
    return path
  }
  return tc.name
}

function parseTraceKind(raw?: string): TraceSpanKind {
  switch (raw) {
    case 'agent':
    case 'llm':
    case 'tool':
    case 'retrieval':
    case 'workflow':
    case 'http':
    case 'db':
    case 'guardrail':
    case 'custom':
      return raw
    default:
      return 'custom'
  }
}

function parseTraceStatus(raw?: string): TraceSpanStatus {
  switch (raw) {
    case 'ok':
    case 'running':
    case 'error':
    case 'skipped':
      return raw
    default:
      return 'ok'
  }
}

const MODEL_LABEL_BY_ID = new Map(MODEL_OPTIONS.map((opt) => [opt.value, opt.label]))

function getModelLabel(modelId: string): string {
  return MODEL_LABEL_BY_ID.get(modelId) ?? modelId
}

function injectThemeIntoHtml(html: string, theme: 'light' | 'dark'): string {
  const colorSchemeStyle = `<style data-kumi-iframe-theme>:root{color-scheme:${theme};}</style>`
  if (/<html\b[^>]*>/i.test(html)) {
    const withThemeAttr = html.replace(/<html\b([^>]*)>/i, (_full, attrs: string) => {
      const cleaned = attrs.replace(/\sdata-theme=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      return `<html data-theme="${theme}"${cleaned}>`
    })
    if (/<head\b[^>]*>/i.test(withThemeAttr)) {
      return withThemeAttr.replace(/<head\b([^>]*)>/i, `<head$1>${colorSchemeStyle}`)
    }
    return `${colorSchemeStyle}${withThemeAttr}`
  }
  return `<!doctype html><html lang="en" data-theme="${theme}"><head><meta charset="UTF-8" />${colorSchemeStyle}</head><body data-theme="${theme}">${html}</body></html>`
}

function normalizeTraceSpan(raw: BackendTraceSpan): TraceSpan {
  const kind = parseTraceKind(raw.kind)
  const status = parseTraceStatus(raw.status)
  const tokens =
    typeof raw.tokens === 'number'
      ? { total: raw.tokens }
      : raw.tokens && typeof raw.tokens === 'object'
        ? raw.tokens
        : undefined
  return {
    id: raw.id,
    parentId: raw.parentId ?? null,
    name: raw.name,
    kind,
    status,
    startMs: Number.isFinite(raw.startMs) ? raw.startMs : 0,
    durationMs: Math.max(1, Number.isFinite(raw.durationMs) ? raw.durationMs : 1),
    tokens,
    costUsd: typeof raw.costUsd === 'number' ? raw.costUsd : undefined,
    input: raw.input,
    output: raw.output,
    attributes: raw.attributes ?? raw.metadata
  }
}

function spanHasTokens(span: TraceSpan): boolean {
  if (!span.tokens) return false
  const total =
    typeof span.tokens.total === 'number'
      ? span.tokens.total
      : (span.tokens.input ?? 0) + (span.tokens.output ?? 0)
  return total > 0
}

function normalizeTraceSpans(rawSpans: readonly BackendTraceSpan[]): readonly TraceSpan[] {
  const normalized = rawSpans.map(normalizeTraceSpan)
  // Avoid double-counting rolled-up parent tokens when child LLM spans already carry token totals.
  const parentIdsWithTokenChildren = new Set<string>()
  for (const span of normalized) {
    if (span.parentId && spanHasTokens(span)) {
      parentIdsWithTokenChildren.add(span.parentId)
    }
  }
  if (parentIdsWithTokenChildren.size === 0) return normalized
  return normalized.map((span) =>
    parentIdsWithTokenChildren.has(span.id) && spanHasTokens(span)
      ? { ...span, tokens: undefined }
      : span
  )
}

function toAgentArtifactRef(artifact: StudioArtifact): AgentArtifactRef {
  return {
    id: artifact.id,
    title: artifact.title,
    kind: artifact.kind.toUpperCase(),
    subtitle:
      artifact.language && artifact.language.toLowerCase() !== artifact.kind.toLowerCase()
        ? artifact.language
        : undefined,
    icon: renderArtifactIcon(artifact.kind, 15)
  }
}

function serializeMessages(list: readonly AgentMessage[]): readonly SerializedMessage[] {
  return list
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((msg) => {
      const parts: SerializedMessagePart[] | undefined = msg.parts?.map((p) => {
        if (p.type === 'text') {
          return { type: 'text', id: p.id, text: p.text }
        }
        if (p.type === 'reasoning') {
          return {
            type: 'reasoning',
            id: p.id,
            title: p.title,
            content: p.content,
            durationMs: p.durationMs
          }
        }
        if (p.type === 'artifact') {
          return {
            type: 'artifact',
            id: p.id,
            artifactId: p.artifact.id,
            title: p.artifact.title,
            kind: p.artifact.kind,
            subtitle: p.artifact.subtitle
          }
        }
        return {
          type: 'tool-call',
          id: p.id,
          name: p.name,
          summary: p.summary,
          status: p.status,
          durationMs: p.durationMs,
          input: p.input,
          output: p.output,
          error: p.error,
          approvalNote: p.approvalNote,
          artifactId: p.artifact?.id,
          artifactTitle: p.artifact?.title,
          artifactKind: p.artifact?.kind
        }
      })

      const textFallback =
        msg.content ??
        msg.parts
          ?.filter(
            (p): p is Extract<AgentMessagePart, { readonly type: 'text' }> => p.type === 'text'
          )
          .map((p) => p.text)
          .join('\n\n') ??
        ''

      const attachments: SerializedAttachment[] | undefined =
        msg.attachments && msg.attachments.length > 0
          ? msg.attachments.map((att) => ({
              id: att.id,
              name: att.name,
              mimeType: att.mimeType,
              size: att.size,
              previewUrl:
                att.previewUrl && !att.previewUrl.startsWith('blob:') ? att.previewUrl : undefined
            }))
          : undefined

      const citations: SerializedCitation[] | undefined = msg.citations?.map((c) => {
        const meta = c.artifact?.meta
        const sourceType =
          meta?.sourceType === 'wiki' || meta?.sourceType === 'code' || meta?.sourceType === 'task'
            ? meta.sourceType
            : undefined
        return {
          id: c.id,
          label: c.label,
          title: c.title,
          excerpt: c.excerpt,
          sourceType,
          sourceId: typeof meta?.sourceId === 'string' ? meta.sourceId : undefined,
          path: typeof meta?.path === 'string' ? meta.path : undefined,
          score: typeof meta?.score === 'number' ? meta.score : undefined
        }
      })

      return {
        id: msg.id,
        role: msg.role === 'user' ? 'user' : 'assistant',
        content: textFallback,
        parts,
        attachments,
        citations,
        authorLabel: msg.authorLabel,
        timestamp: msg.timestamp,
        status: msg.status === 'streaming' ? 'complete' : msg.status,
        errorMessage: msg.errorMessage,
        meta: msg.meta
      }
    })
}

function hydrateMessages(
  rawList: readonly SerializedMessage[],
  artifacts: readonly StudioArtifact[]
): readonly AgentMessage[] {
  const artifactById = new Map(artifacts.map((a) => [a.id, a]))
  return rawList.map((raw) => {
    const toolLinkedArtifactIds = new Set<string>()
    for (const p of raw.parts ?? []) {
      if (p.type === 'tool-call' && p.artifactId) {
        toolLinkedArtifactIds.add(p.artifactId)
      }
    }

    const hydratedParts: AgentMessagePart[] | undefined = raw.parts
      ?.filter((p) => !(p.type === 'artifact' && toolLinkedArtifactIds.has(p.artifactId)))
      .map((p): AgentMessagePart => {
        if (p.type === 'text') {
          return { type: 'text', id: p.id, text: p.text }
        }
        if (p.type === 'reasoning') {
          return {
            type: 'reasoning',
            id: p.id,
            title: p.title,
            content: p.content,
            status: 'complete',
            durationMs: p.durationMs
          }
        }
        if (p.type === 'artifact') {
          const found = artifactById.get(p.artifactId)
          return {
            type: 'artifact',
            id: p.id,
            artifact: found
              ? toAgentArtifactRef(found)
              : {
                  id: p.artifactId,
                  title: p.title,
                  kind: p.kind,
                  subtitle: p.subtitle,
                  icon: renderArtifactIcon(p.kind?.toLowerCase(), 15)
                }
          }
        }
        const linked = p.artifactId ? artifactById.get(p.artifactId) : undefined
        return {
          type: 'tool-call',
          id: p.id,
          name: p.name,
          summary: p.summary,
          status: mapToolStatus(p.status),
          durationMs: p.durationMs,
          input: p.input,
          output: p.output,
          error: p.error,
          approvalNote: p.approvalNote,
          icon: renderToolIcon(p.name),
          artifact: linked
            ? toAgentArtifactRef(linked)
            : p.artifactId
              ? {
                  id: p.artifactId,
                  title: p.artifactTitle ?? 'Artifact',
                  kind: p.artifactKind,
                  icon: renderArtifactIcon(p.artifactKind?.toLowerCase(), 14)
                }
              : undefined
        }
      })

    const hydratedAttachments: AgentAttachment[] | undefined =
      Array.isArray(raw.attachments) && raw.attachments.length > 0
        ? raw.attachments.map((att) => ({
            id: att.id,
            name: att.name,
            mimeType: att.mimeType,
            size: att.size,
            previewUrl: att.previewUrl
          }))
        : undefined

    const hydratedCitations: AgentCitation[] | undefined = raw.citations?.map((c) => ({
      id: c.id,
      label: c.label,
      title: c.title,
      excerpt: c.excerpt,
      artifact: {
        id: `cite:${c.sourceType ?? 'wiki'}:${c.sourceId ?? c.id}`,
        title: c.title ?? c.label,
        kind: c.sourceType ? c.sourceType.toUpperCase() : 'SOURCE',
        subtitle: c.path,
        meta: {
          sourceType: c.sourceType,
          sourceId: c.sourceId,
          path: c.path,
          score: c.score,
          excerpt: c.excerpt
        }
      }
    }))

    return {
      id: raw.id,
      role: raw.role,
      content: raw.content,
      parts: hydratedParts,
      attachments: hydratedAttachments,
      citations: hydratedCitations,
      authorLabel: raw.authorLabel,
      timestamp: raw.timestamp,
      status: raw.status ?? 'complete',
      errorMessage: raw.errorMessage,
      meta: raw.meta
    }
  })
}

function buildArtifactFilename(artifact: StudioArtifact): {
  readonly filename: string
  readonly extension: string
  readonly mimeType: string
} {
  const safeBase =
    artifact.title
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'artifact'

  if (artifact.kind === 'mermaid') {
    const filename = safeBase.endsWith('.mmd') ? safeBase : `${safeBase}.mmd`
    return { filename, extension: 'mmd', mimeType: 'text/vnd.mermaid' }
  }
  if (artifact.kind === 'html') {
    const filename = safeBase.endsWith('.html') ? safeBase : `${safeBase}.html`
    return { filename, extension: 'html', mimeType: 'text/html' }
  }
  if (artifact.kind === 'csv') {
    const filename = safeBase.endsWith('.csv') ? safeBase : `${safeBase}.csv`
    return { filename, extension: 'csv', mimeType: 'text/csv' }
  }
  if (artifact.kind === 'json') {
    const filename = safeBase.endsWith('.json') ? safeBase : `${safeBase}.json`
    return { filename, extension: 'json', mimeType: 'application/json' }
  }
  if (artifact.kind === 'code') {
    const lang = artifact.language.toLowerCase()
    const ext =
      lang === 'python' || lang === 'py'
        ? 'py'
        : lang === 'javascript' || lang === 'js'
          ? 'js'
          : lang === 'css'
            ? 'css'
            : lang === 'sql'
              ? 'sql'
              : 'ts'
    const filename = safeBase.includes('.') ? safeBase : `${safeBase}.${ext}`
    return { filename, extension: ext, mimeType: 'text/plain' }
  }
  const filename = safeBase.endsWith('.md') ? safeBase : `${safeBase}.md`
  return { filename, extension: 'md', mimeType: 'text/markdown' }
}

function loadLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    // Why: Local storage snapshots match the caller's typed session/assistant array format.
    return JSON.parse(raw) as T
  } catch {
    // Why: Corrupted or unavailable localStorage should gracefully fall back to empty defaults.
    return fallback
  }
}

function saveLocalJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Why: Ignore quota or private-mode storage errors while keeping in-memory state intact.
  }
}

function sortSessions(list: readonly StoredAiSession[]): readonly StoredAiSession[] {
  return list.toSorted((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1
    }
    return (b.updatedAt || '').localeCompare(a.updatedAt || '')
  })
}

function extractMentionReferences(
  prompt: string,
  attachments: readonly AgentAttachment[]
): readonly string[] {
  const refs = new Set<string>()
  const mentionRe = /@([a-zA-Z0-9._/-]+)/g
  let match: RegExpExecArray | null = mentionRe.exec(prompt)
  while (match) {
    const token = match[1]?.trim()
    if (token) refs.add(token)
    match = mentionRe.exec(prompt)
  }
  for (const att of attachments) {
    if (att.name.trim()) refs.add(att.name.trim())
  }
  return Array.from(refs)
}

export function AgentStudioApp(): ReactNode {
  const { user, ensureSignedIn } = useWorkspaceAuth()
  const { settings, resolvedTheme } = useStudioSettings()
  const { files, onPopoutResource } = usePlaygroundWorkspace()
  const navigate = useNavigate()
  const registry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [threadSearch, setThreadSearch] = useState('')

  // Assistants state (built-ins merged with custom assistants)
  const [customAssistants, setCustomAssistants] = useState<readonly AssistantProfile[]>(() =>
    loadLocalJson<readonly AssistantProfile[]>(LOCAL_ASSISTANTS_KEY, [])
  )
  const [activeAssistantId, setActiveAssistantId] = useState<string>('general')
  const [assistantMenuOpen, setAssistantMenuOpen] = useState(false)
  const [assistantEditor, setAssistantEditor] = useState<AssistantEditorDraft | null>(null)
  const [assistantEditorError, setAssistantEditorError] = useState<string | null>(null)
  const [savingAssistant, setSavingAssistant] = useState(false)
  const [confirmDeleteAssistantId, setConfirmDeleteAssistantId] = useState<string | null>(null)
  const [confirmDeleteModalAssistant, setConfirmDeleteModalAssistant] = useState(false)

  // Sessions state
  const [sessions, setSessions] = useState<readonly StoredAiSession[]>(() =>
    sortSessions(loadLocalJson<readonly StoredAiSession[]>(LOCAL_SESSIONS_KEY, []))
  )
  const [activeSessionId, setActiveSessionId] = useState<string>(() => `session-${Date.now()}`)
  const [sessionTitle, setSessionTitle] = useState<string>('New Conversation')
  const [sessionPinned, setSessionPinned] = useState<boolean>(false)
  const [editingHeaderTitle, setEditingHeaderTitle] = useState(false)
  const [headerTitleDraft, setHeaderTitleDraft] = useState('')
  const [renamingSidebarId, setRenamingSidebarId] = useState<string | null>(null)
  const [sidebarRenameDraft, setSidebarRenameDraft] = useState('')
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<string | null>(null)

  // Active thread state
  const [messages, setMessages] = useState<readonly AgentMessage[]>([])
  const [branchesByMsgId, setBranchesByMsgId] = useState<
    Readonly<Record<string, readonly AgentMessage[]>>
  >({})
  const [artifacts, setArtifacts] = useState<readonly StudioArtifact[]>([])
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null)
  const [artifactViewMode, setArtifactViewMode] = useState<'preview' | 'source'>('preview')
  const [traceSpans, setTraceSpans] = useState<readonly TraceSpan[]>([])
  const [selectedTraceSpanId, setSelectedTraceSpanId] = useState<string | null>(null)

  const [composerValue, setComposerValue] = useState('')
  const [attachments, setAttachments] = useState<readonly AgentAttachment[]>([])
  const [model, setModel] = useState<string>('claude-sonnet-4')
  const [streaming, setStreaming] = useState(false)

  // Right pane state (default closed for calm initial thread; auto-opens when an artifact arrives)
  const [showRightPane, setShowRightPane] = useState(false)
  const [rightPaneTab, setRightPaneTab] = useState<'artifact' | 'trace'>('artifact')

  // Sync & feedback banners
  const [syncState, setSyncState] = useState<'idle' | 'saving' | 'saved' | 'local'>('idle')
  const [banner, setBanner] = useState<ActionBanner | null>(null)
  const [artifactActionBusy, setArtifactActionBusy] = useState<'wiki' | 'code' | null>(null)

  const assistantMenuRef = useRef<HTMLDivElement | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const attachmentSeqRef = useRef(0)
  const attachmentUrlByIdRef = useRef<Map<string, string>>(new Map())
  const messagesRef = useRef(messages)
  const artifactsRef = useRef(artifacts)
  const tracesRef = useRef(traceSpans)
  useEffect(() => {
    messagesRef.current = messages
  }, [messages])
  useEffect(() => {
    artifactsRef.current = artifacts
  }, [artifacts])
  useEffect(() => {
    tracesRef.current = traceSpans
  }, [traceSpans])

  const assistants = useMemo<readonly AssistantProfile[]>(() => {
    const customMap = new Map(customAssistants.map((a) => [a.id, a]))
    const mergedBuiltins = BUILTIN_ASSISTANTS.map((b) => customMap.get(b.id) ?? b)
    const extras = customAssistants.filter((a) => !BUILTIN_ASSISTANT_IDS.has(a.id))
    return [...mergedBuiltins, ...extras]
  }, [customAssistants])

  const activeAssistant = useMemo(
    () => assistants.find((a) => a.id === activeAssistantId) ?? BUILTIN_ASSISTANTS[0],
    [activeAssistantId, assistants]
  )

  const activeArtifact = useMemo(
    () =>
      artifacts.find((a) => a.id === activeArtifactId) ?? artifacts[artifacts.length - 1] ?? null,
    [activeArtifactId, artifacts]
  )

  // Cleanup blob preview URLs and abort pending requests on unmount
  useEffect(
    () => () => {
      abortControllerRef.current?.abort()
      for (const url of attachmentUrlByIdRef.current.values()) {
        URL.revokeObjectURL(url)
      }
      attachmentUrlByIdRef.current.clear()
    },
    []
  )

  // Dismiss Custom Assistant modal via document-level Escape key even before clicking inside
  useEffect(() => {
    if (!assistantEditor) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setAssistantEditor(null)
        setAssistantEditorError(null)
        setConfirmDeleteModalAssistant(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [assistantEditor])

  // Dismiss compact assistant switcher popover on outside click or Escape
  useEffect(() => {
    if (!assistantMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node && assistantMenuRef.current?.contains(target)) return
      setAssistantMenuOpen(false)
      setConfirmDeleteAssistantId(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAssistantMenuOpen(false)
        setConfirmDeleteAssistantId(null)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [assistantMenuOpen])

  // Hydrate saved sessions & custom assistants from FastAPI + Firestore live sync when signed in
  useEffect(() => {
    if (!user) {
      setSessions(sortSessions(loadLocalJson<readonly StoredAiSession[]>(LOCAL_SESSIONS_KEY, [])))
      setCustomAssistants(loadLocalJson<readonly AssistantProfile[]>(LOCAL_ASSISTANTS_KEY, []))
      return
    }

    let cancelled = false
    void apiRequest<readonly StoredAiSession[]>('/api/agent/sessions', {
      requireAuth: true
    })
      .then((list) => {
        if (!cancelled && Array.isArray(list)) {
          setSessions(sortSessions(list))
        }
      })
      .catch(() => {
        // Why: Firestore subscription below still syncs owned sessions if REST bootstrap fails.
      })

    void apiRequest<readonly AssistantProfile[]>('/api/agent/assistants', {
      requireAuth: true
    })
      .then((list) => {
        if (!cancelled && Array.isArray(list)) {
          const customOnly = list.filter((a) => !BUILTIN_ASSISTANT_IDS.has(a.id))
          setCustomAssistants(customOnly)
        }
      })
      .catch(() => {
        // Why: Built-in assistants remain immediately available even if backend is offline.
      })

    const unsubSessions = subscribeOwnedCollection<StoredAiSession>(
      'ai_sessions',
      user.uid,
      (docs) => {
        setSessions(sortSessions(docs))
      },
      () => {
        // Why: subscribeOwnedCollection logs structured errors; preserve local session view.
      }
    )

    const unsubAssistants = subscribeOwnedCollection<AssistantProfile>(
      'ai_assistants',
      user.uid,
      (docs) => {
        setCustomAssistants(docs)
      },
      () => {
        // Why: subscribeOwnedCollection logs structured errors; keep built-in assistants active.
      }
    )

    return () => {
      cancelled = true
      unsubSessions()
      unsubAssistants()
    }
  }, [user])

  // Persist session helper (auto-saved via PUT /api/agent/sessions/{id} when signed in, localStorage fallback otherwise)
  const persistSession = useCallback(
    async (snapshot: {
      readonly id: string
      readonly title: string
      readonly assistantId: string
      readonly model: string
      readonly pinned: boolean
      readonly messages: readonly AgentMessage[]
      readonly artifacts: readonly StudioArtifact[]
      readonly traces: readonly TraceSpan[]
    }) => {
      const nowIso = new Date().toISOString()
      const payload: StoredAiSession = {
        id: snapshot.id,
        title: snapshot.title.trim() || 'New Conversation',
        assistantId: snapshot.assistantId,
        model: snapshot.model,
        pinned: snapshot.pinned,
        messages: serializeMessages(snapshot.messages),
        artifacts: snapshot.artifacts,
        traces: snapshot.traces,
        updatedAt: nowIso
      }

      setSessions((prev) => {
        const next = sortSessions([payload, ...prev.filter((s) => s.id !== payload.id)])
        if (!user) {
          saveLocalJson(LOCAL_SESSIONS_KEY, next)
        }
        return next
      })

      if (!user) {
        setSyncState('local')
        return
      }

      setSyncState('saving')
      try {
        await apiRequest(`/api/agent/sessions/${encodeURIComponent(payload.id)}`, {
          method: 'PUT',
          requireAuth: true,
          body: {
            id: payload.id,
            title: payload.title,
            assistantId: payload.assistantId,
            model: payload.model,
            pinned: payload.pinned,
            messages: payload.messages,
            artifacts: payload.artifacts,
            traces: payload.traces
          }
        })
        setSyncState('saved')
      } catch {
        // Why: Keep local UI state intact and surface subtle non-blocking local status if cloud save fails.
        setSyncState('local')
      }
    },
    [user]
  )

  const handleNewChat = useCallback(() => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setStreaming(false)
    const nextId = `session-${Date.now()}`
    setActiveSessionId(nextId)
    setSessionTitle('New Conversation')
    setSessionPinned(false)
    setMessages([])
    setBranchesByMsgId({})
    setArtifacts([])
    setActiveArtifactId(null)
    setTraceSpans([])
    setSelectedTraceSpanId(null)
    setShowRightPane(false)
    setConfirmDeleteSessionId(null)
    setBanner(null)
    setSyncState('idle')
  }, [])

  const handleSelectSession = useCallback((session: StoredAiSession) => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setStreaming(false)
    setActiveSessionId(session.id)
    setSessionTitle(session.title || 'Untitled Conversation')
    setSessionPinned(Boolean(session.pinned))
    setActiveAssistantId(session.assistantId || 'general')
    setModel(session.model || 'claude-sonnet-4')
    const loadedArtifacts = Array.isArray(session.artifacts) ? session.artifacts : []
    setArtifacts(loadedArtifacts)
    setActiveArtifactId(loadedArtifacts[loadedArtifacts.length - 1]?.id ?? null)
    const hydrated = hydrateMessages(
      Array.isArray(session.messages) ? session.messages : [],
      loadedArtifacts
    )
    setMessages(hydrated)
    setBranchesByMsgId({})
    const loadedTraces = Array.isArray(session.traces)
      ? normalizeTraceSpans(
          // Why: Normalize legacy or server-persisted trace entries into deduplicated TraceSpan shape.
          session.traces as unknown as readonly BackendTraceSpan[]
        )
      : []
    setTraceSpans(loadedTraces)
    setSelectedTraceSpanId(loadedTraces[0]?.id ?? null)
    setConfirmDeleteSessionId(null)
    setBanner(null)
  }, [])

  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      setConfirmDeleteSessionId(null)
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== sessionId)
        if (!user) {
          saveLocalJson(LOCAL_SESSIONS_KEY, next)
        }
        return next
      })
      if (activeSessionId === sessionId) {
        handleNewChat()
      }
      if (user) {
        try {
          await apiRequest(`/api/agent/sessions/${encodeURIComponent(sessionId)}`, {
            method: 'DELETE',
            requireAuth: true
          })
        } catch {
          // Why: Session was already removed optimistically; ignore stale delete failures.
        }
      }
    },
    [activeSessionId, handleNewChat, user]
  )

  const handleTogglePinSession = useCallback(
    async (session: StoredAiSession) => {
      const nextPinned = !session.pinned
      if (session.id === activeSessionId) {
        setSessionPinned(nextPinned)
        await persistSession({
          id: session.id,
          title: sessionTitle,
          assistantId: activeAssistantId,
          model,
          pinned: nextPinned,
          messages: messagesRef.current,
          artifacts: artifactsRef.current,
          traces: tracesRef.current
        })
        return
      }
      const updated: StoredAiSession = {
        ...session,
        pinned: nextPinned,
        updatedAt: new Date().toISOString()
      }
      setSessions((prev) => {
        const next = sortSessions([updated, ...prev.filter((s) => s.id !== session.id)])
        if (!user) saveLocalJson(LOCAL_SESSIONS_KEY, next)
        return next
      })
      if (user) {
        try {
          await apiRequest(`/api/agent/sessions/${encodeURIComponent(session.id)}`, {
            method: 'PUT',
            requireAuth: true,
            body: {
              id: updated.id,
              title: updated.title,
              assistantId: updated.assistantId || 'general',
              model: updated.model || 'claude-sonnet-4',
              pinned: updated.pinned,
              messages: updated.messages ?? [],
              artifacts: updated.artifacts ?? [],
              traces: updated.traces ?? []
            }
          })
        } catch {
          // Why: Pin state is updated locally; avoid unhandled rejection on transient network errors.
        }
      }
    },
    [activeAssistantId, activeSessionId, model, persistSession, sessionTitle, user]
  )

  const handleRenameSession = useCallback(
    async (sessionId: string, rawTitle: string) => {
      const clean = rawTitle.trim().slice(0, 160)
      if (!clean) return
      if (sessionId === activeSessionId) {
        setSessionTitle(clean)
        await persistSession({
          id: sessionId,
          title: clean,
          assistantId: activeAssistantId,
          model,
          pinned: sessionPinned,
          messages: messagesRef.current,
          artifacts: artifactsRef.current,
          traces: tracesRef.current
        })
        return
      }
      const target = sessions.find((s) => s.id === sessionId)
      if (!target) return
      const updated: StoredAiSession = {
        ...target,
        title: clean,
        updatedAt: new Date().toISOString()
      }
      setSessions((prev) => {
        const next = sortSessions([updated, ...prev.filter((s) => s.id !== sessionId)])
        if (!user) saveLocalJson(LOCAL_SESSIONS_KEY, next)
        return next
      })
      if (user) {
        try {
          await apiRequest(`/api/agent/sessions/${encodeURIComponent(sessionId)}`, {
            method: 'PUT',
            requireAuth: true,
            body: {
              id: updated.id,
              title: updated.title,
              assistantId: updated.assistantId || 'general',
              model: updated.model || 'claude-sonnet-4',
              pinned: Boolean(updated.pinned),
              messages: updated.messages ?? [],
              artifacts: updated.artifacts ?? [],
              traces: updated.traces ?? []
            }
          })
        } catch {
          // Why: Local rename applied optimistically; keep UI responsive on offline failure.
        }
      }
    },
    [activeAssistantId, activeSessionId, model, persistSession, sessionPinned, sessions, user]
  )

  // Assistant switching & custom assistant CRUD
  const handleSelectAssistant = useCallback(
    (assistant: AssistantProfile) => {
      setActiveAssistantId(assistant.id)
      setAssistantMenuOpen(false)
      setConfirmDeleteAssistantId(null)
      if (assistant.defaultModel) {
        setModel(assistant.defaultModel)
      }
      if (messagesRef.current.length > 0) {
        void persistSession({
          id: activeSessionId,
          title: sessionTitle,
          assistantId: assistant.id,
          model: assistant.defaultModel || model,
          pinned: sessionPinned,
          messages: messagesRef.current,
          artifacts: artifactsRef.current,
          traces: tracesRef.current
        })
      }
    },
    [activeSessionId, model, persistSession, sessionPinned, sessionTitle]
  )

  const handleOpenNewAssistantModal = useCallback(() => {
    setAssistantMenuOpen(false)
    setConfirmDeleteAssistantId(null)
    setConfirmDeleteModalAssistant(false)
    setAssistantEditorError(null)
    setAssistantEditor({
      id: null,
      name: '',
      description: '',
      systemPrompt:
        'You are a focused specialist assistant in the Beacon workspace. Give concise, actionable answers backed by tools.',
      defaultModel: model,
      enabledTools: ['python_eval', 'workspace_search', 'create_artifact']
    })
  }, [model])

  const handleOpenEditAssistantModal = useCallback((assistant: AssistantProfile) => {
    setAssistantMenuOpen(false)
    setConfirmDeleteAssistantId(null)
    setConfirmDeleteModalAssistant(false)
    setAssistantEditorError(null)
    setAssistantEditor({
      id: assistant.id,
      name: assistant.name,
      description: assistant.description,
      systemPrompt: assistant.systemPrompt,
      defaultModel: assistant.defaultModel,
      enabledTools: assistant.enabledTools
    })
  }, [])

  const handleCloseAssistantModal = useCallback(() => {
    setAssistantEditor(null)
    setAssistantEditorError(null)
    setConfirmDeleteModalAssistant(false)
  }, [])

  const handleSaveAssistant = useCallback(async () => {
    if (!assistantEditor || savingAssistant) return
    const name = assistantEditor.name.trim()
    const systemPrompt = assistantEditor.systemPrompt.trim()
    if (!name || !systemPrompt) {
      setAssistantEditorError(
        !name && !systemPrompt
          ? 'Assistant name and system prompt are required.'
          : !name
            ? 'Please enter an assistant name.'
            : 'Please provide a system prompt.'
      )
      return
    }
    setAssistantEditorError(null)
    setSavingAssistant(true)
    const slug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 36) || 'assistant'
    const id = assistantEditor.id ?? `custom-${slug}-${Date.now() % 10000}`
    const nextProfile: AssistantProfile = {
      id,
      name: name.slice(0, 80),
      description: assistantEditor.description.trim().slice(0, 300),
      icon: 'bot',
      systemPrompt: systemPrompt.slice(0, 8000),
      defaultModel: assistantEditor.defaultModel || 'claude-sonnet-4',
      enabledTools: [...assistantEditor.enabledTools]
    }

    setCustomAssistants((prev) => {
      const next = [...prev.filter((a) => a.id !== id), nextProfile]
      if (!user) saveLocalJson(LOCAL_ASSISTANTS_KEY, next)
      return next
    })
    setActiveAssistantId(id)
    setModel(nextProfile.defaultModel)

    try {
      if (user) {
        await apiRequest(`/api/agent/assistants/${encodeURIComponent(id)}`, {
          method: 'PUT',
          requireAuth: true,
          body: {
            id: nextProfile.id,
            name: nextProfile.name,
            description: nextProfile.description,
            icon: nextProfile.icon,
            systemPrompt: nextProfile.systemPrompt,
            defaultModel: nextProfile.defaultModel,
            enabledTools: nextProfile.enabledTools
          }
        })
        setBanner({
          tone: 'success',
          message: `Saved assistant "${nextProfile.name}" to workspace.`
        })
      } else {
        setBanner({
          tone: 'info',
          message: `Saved "${nextProfile.name}" locally. Sign in with Google to sync assistants across devices.`,
          actionLabel: 'Sign in',
          onAction: () => {
            void ensureSignedIn()
          }
        })
      }
      setAssistantEditor(null)
      setAssistantEditorError(null)
      setConfirmDeleteModalAssistant(false)
    } catch (err) {
      // Why: Surface backend save failure explicitly inside the open modal rather than behind the backdrop.
      setAssistantEditorError(
        err instanceof Error ? err.message : 'Failed to save custom assistant.'
      )
    } finally {
      setSavingAssistant(false)
    }
  }, [assistantEditor, ensureSignedIn, savingAssistant, user])

  const handleDeleteAssistant = useCallback(
    async (assistantId: string) => {
      if (BUILTIN_ASSISTANT_IDS.has(assistantId)) return
      setConfirmDeleteAssistantId(null)
      setConfirmDeleteModalAssistant(false)
      setCustomAssistants((prev) => {
        const next = prev.filter((a) => a.id !== assistantId)
        if (!user) saveLocalJson(LOCAL_ASSISTANTS_KEY, next)
        return next
      })
      if (activeAssistantId === assistantId) {
        setActiveAssistantId('general')
      }
      setAssistantEditor((prev) => (prev?.id === assistantId ? null : prev))
      setAssistantEditorError(null)
      if (user) {
        try {
          await apiRequest(`/api/agent/assistants/${encodeURIComponent(assistantId)}`, {
            method: 'DELETE',
            requireAuth: true
          })
        } catch {
          // Why: Assistant was removed locally; ignore stale delete error.
        }
      }
    },
    [activeAssistantId, user]
  )

  // Branch synchronization helper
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
        return { ...prev, [messageId]: normalized }
      })
    },
    []
  )

  const handleStop = useCallback(() => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setStreaming(false)
  }, [])

  // Real server-side agent turn via POST /api/agent/respond
  const executeAgentTurn = useCallback(
    async (
      promptText: string,
      submittedAttachments: readonly AgentAttachment[],
      options?: {
        readonly replaceFromMessageId?: string
        readonly regenerateMessage?: AgentMessage
        readonly editedUserMessage?: AgentMessage
      }
    ) => {
      const trimmed = promptText.trim()
      if (!trimmed && submittedAttachments.length === 0) return

      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      const nowLabel = formatTimeLabel()
      const stamp = Date.now()
      const userId = options?.editedUserMessage?.id ?? `msg-u-${stamp}`
      const regenerating = options?.regenerateMessage
      const assistantId = regenerating ? regenerating.id : `msg-a-${stamp + 1}`

      const existingBranches = regenerating
        ? (branchesByMsgId[regenerating.id] ?? [regenerating])
        : undefined
      const nextBranchIndex = existingBranches ? existingBranches.length : undefined
      const nextBranchCount = existingBranches ? existingBranches.length + 1 : undefined

      const placeholderAssistant: AgentMessage = {
        id: assistantId,
        role: 'assistant',
        authorLabel: activeAssistant.name,
        timestamp: nowLabel,
        status: 'streaming',
        branchIndex: nextBranchIndex,
        branchCount: nextBranchCount,
        parts: [
          {
            type: 'reasoning',
            id: `${assistantId}-r-pending`,
            status: 'streaming',
            content: `Running ${activeAssistant.name} pipeline with ${model}…`
          }
        ]
      }

      let baseHistoryMessages: readonly AgentMessage[]
      let nextMessagesBeforeResponse: readonly AgentMessage[]

      if (options?.editedUserMessage) {
        const idx = messagesRef.current.findIndex((m) => m.id === options.editedUserMessage?.id)
        baseHistoryMessages = idx >= 0 ? messagesRef.current.slice(0, idx) : messagesRef.current
        const updatedUser: AgentMessage = {
          ...options.editedUserMessage,
          content: trimmed,
          parts: undefined
        }
        nextMessagesBeforeResponse = [...baseHistoryMessages, updatedUser, placeholderAssistant]
      } else if (options?.replaceFromMessageId) {
        const idx = messagesRef.current.findIndex((m) => m.id === options.replaceFromMessageId)
        baseHistoryMessages = idx >= 0 ? messagesRef.current.slice(0, idx) : messagesRef.current
        if (regenerating) {
          syncBranchEntry(assistantId, placeholderAssistant, regenerating)
        }
        nextMessagesBeforeResponse = [...baseHistoryMessages, placeholderAssistant]
      } else {
        baseHistoryMessages = messagesRef.current
        const userMsg: AgentMessage = {
          id: userId,
          role: 'user',
          timestamp: nowLabel,
          content: trimmed || 'Analyze attached files.',
          attachments: submittedAttachments.length > 0 ? submittedAttachments : undefined
        }
        nextMessagesBeforeResponse = [...baseHistoryMessages, userMsg, placeholderAssistant]
      }

      setMessages(nextMessagesBeforeResponse)
      setStreaming(true)
      setBanner(null)

      const nextTitle =
        sessionTitle === 'New Conversation' && trimmed
          ? trimmed.replace(/^\/\w+\s*/, '').slice(0, 72) || 'New Conversation'
          : sessionTitle
      if (nextTitle !== sessionTitle) {
        setSessionTitle(nextTitle)
      }

      const historyPayload = baseHistoryMessages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-12)
        .map((m) => ({
          role: m.role,
          content:
            m.content ||
            m.parts
              ?.filter(
                (p): p is Extract<AgentMessagePart, { readonly type: 'text' }> => p.type === 'text'
              )
              .map((p) => p.text)
              .join('\n\n') ||
            ''
        }))

      const references = extractMentionReferences(trimmed, submittedAttachments)

      try {
        const response = await apiRequest<BackendRespondResponse>('/api/agent/respond', {
          method: 'POST',
          signal: controller.signal,
          body: {
            prompt: trimmed || 'Analyze attached files.',
            model,
            mode: activeAssistant.id,
            assistantId: activeAssistant.id,
            systemPrompt: activeAssistant.systemPrompt,
            enabledTools: [...activeAssistant.enabledTools],
            references,
            history: historyPayload
          }
        })

        const nowIso = response.createdAt || new Date().toISOString()
        const createdArtifacts: StudioArtifact[] = (response.artifacts ?? []).map((art) => ({
          id: art.id,
          title: art.title,
          kind: art.kind,
          language: art.language,
          content: art.content,
          updatedAt: art.updatedAt ?? nowIso
        }))

        const mergedArtifacts =
          createdArtifacts.length > 0
            ? [
                ...artifactsRef.current.filter(
                  (existing) => !createdArtifacts.some((created) => created.id === existing.id)
                ),
                ...createdArtifacts
              ]
            : artifactsRef.current

        if (createdArtifacts.length > 0) {
          setArtifacts(mergedArtifacts)
          const newest = createdArtifacts[createdArtifacts.length - 1]
          if (newest) {
            setActiveArtifactId(newest.id)
            setArtifactViewMode('preview')
            setRightPaneTab('artifact')
            setShowRightPane(true)
          }
        }

        const newTraces = normalizeTraceSpans(response.traces ?? [])
        const nextTraces = newTraces.length > 0 ? newTraces : tracesRef.current
        if (newTraces.length > 0) {
          setTraceSpans(newTraces)
          setSelectedTraceSpanId(newTraces[0]?.id ?? null)
        }

        const artifactMap = new Map(createdArtifacts.map((a) => [a.id, a]))
        const linkedArtifactIds = new Set<string>()
        const parts: AgentMessagePart[] = []

        if (response.reasoning) {
          const rootDur = newTraces[0]?.durationMs
          parts.push({
            type: 'reasoning',
            id: `${assistantId}-reason`,
            status: 'complete',
            durationMs: rootDur,
            content: response.reasoning
          })
        }

        for (const tc of response.toolCalls ?? []) {
          const outObj = toRecord(tc.output)
          const linkedArtId = typeof outObj?.artifactId === 'string' ? outObj.artifactId : undefined
          const linkedArt = linkedArtId ? artifactMap.get(linkedArtId) : undefined
          if (linkedArt) {
            linkedArtifactIds.add(linkedArt.id)
          }
          parts.push({
            type: 'tool-call',
            id: tc.id,
            name: tc.name,
            summary: summarizeToolCall(tc),
            status: mapToolStatus(tc.status),
            durationMs: tc.durationMs,
            input: tc.input,
            output: tc.output,
            approvalNote: tc.status === 'awaiting-approval' ? getApprovalNote(tc.name) : undefined,
            icon: renderToolIcon(tc.name),
            artifact: linkedArt ? toAgentArtifactRef(linkedArt) : undefined
          })
        }

        if (response.content) {
          parts.push({
            type: 'text',
            id: `${assistantId}-text`,
            text: response.content
          })
        }

        // Avoid duplicating an inline artifact card when ToolCallCard already links to it cleanly.
        for (const art of createdArtifacts) {
          if (linkedArtifactIds.has(art.id)) continue
          parts.push({
            type: 'artifact',
            id: `${assistantId}-art-${art.id}`,
            artifact: toAgentArtifactRef(art)
          })
        }

        const citations: AgentCitation[] = (response.citations ?? []).map((c) => ({
          id: c.id,
          label: c.title,
          title: c.path ? `${c.title} (${c.path})` : c.title,
          excerpt: c.snippet,
          artifact: {
            id: `cite:${c.sourceType}:${c.sourceId}`,
            title: c.title,
            kind: c.sourceType.toUpperCase(),
            subtitle: c.path,
            meta: {
              sourceType: c.sourceType,
              sourceId: c.sourceId,
              path: c.path,
              line: c.line,
              score: c.score,
              excerpt: c.snippet
            }
          }
        }))

        const rootSpan = newTraces[0]
        const totalTokens = response.usage?.totalTokens ?? response.tokens
        const costStr =
          typeof rootSpan?.costUsd === 'number' ? `$${rootSpan.costUsd.toFixed(4)}` : undefined

        const finalAssistant: AgentMessage = {
          id: assistantId,
          role: 'assistant',
          authorLabel: activeAssistant.name,
          timestamp: formatTimeLabel(nowIso),
          status: 'complete',
          branchIndex: nextBranchIndex,
          branchCount: nextBranchCount,
          content: response.content,
          parts,
          citations: citations.length > 0 ? citations : undefined,
          meta: {
            model: response.model || model,
            tokens: totalTokens,
            durationMs: rootSpan?.durationMs,
            cost: costStr
          }
        }

        const finalMessages = nextMessagesBeforeResponse.map((m) =>
          m.id === assistantId ? finalAssistant : m
        )
        setMessages(finalMessages)
        if (regenerating) {
          syncBranchEntry(assistantId, finalAssistant, regenerating)
        }

        await persistSession({
          id: activeSessionId,
          title: nextTitle,
          assistantId: activeAssistant.id,
          model,
          pinned: sessionPinned,
          messages: finalMessages,
          artifacts: mergedArtifacts,
          traces: nextTraces
        })
      } catch (err) {
        // Why: Convert abort or backend failures into explicit message status/error UI state.
        if (controller.signal.aborted) {
          const abortedMsg: AgentMessage = {
            ...placeholderAssistant,
            status: 'aborted',
            parts: [
              {
                type: 'reasoning',
                id: `${assistantId}-r-aborted`,
                status: 'complete',
                content: 'Request cancelled before completion.'
              }
            ]
          }
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? abortedMsg : m)))
          if (regenerating) {
            syncBranchEntry(assistantId, abortedMsg, regenerating)
          }
        } else {
          const errorMessage =
            err instanceof Error
              ? err.message
              : 'Failed to reach /api/agent/respond. Check that the backend server is running.'
          const errorMsg: AgentMessage = {
            ...placeholderAssistant,
            status: 'error',
            errorMessage,
            parts: []
          }
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? errorMsg : m)))
          if (regenerating) {
            syncBranchEntry(assistantId, errorMsg, regenerating)
          }
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }
        setStreaming(false)
      }
    },
    [
      activeAssistant,
      activeSessionId,
      branchesByMsgId,
      model,
      persistSession,
      sessionPinned,
      sessionTitle,
      syncBranchEntry
    ]
  )

  const handleSubmit = useCallback(
    (text: string, submittedAttachments: readonly AgentAttachment[]) => {
      setComposerValue('')
      setAttachments([])
      void executeAgentTurn(text, submittedAttachments)
    },
    [executeAgentTurn]
  )

  const handleAttachFiles = useCallback((incoming: readonly File[]) => {
    const next: AgentAttachment[] = incoming.map((file) => {
      attachmentSeqRef.current += 1
      const id = `att-${Date.now()}-${attachmentSeqRef.current}`
      const previewUrl = SAFE_IMAGE_MIME_TYPES.has(file.type)
        ? URL.createObjectURL(file)
        : undefined
      if (previewUrl) {
        attachmentUrlByIdRef.current.set(id, previewUrl)
      }
      return {
        id,
        name: file.name,
        mimeType: file.type || undefined,
        size: file.size,
        previewUrl
      }
    })
    setAttachments((prev) => [...prev, ...next])
  }, [])

  const handleRemoveAttachment = useCallback((id: string) => {
    const url = attachmentUrlByIdRef.current.get(id)
    if (url) {
      URL.revokeObjectURL(url)
      attachmentUrlByIdRef.current.delete(id)
    }
    setAttachments((prev) => prev.filter((item) => item.id !== id))
  }, [])

  // Human-in-the-loop tool approval / rejection via POST /api/agent/tools/approve
  const handleToolDecision = useCallback(
    async (toolCall: AgentToolCallPart, message: AgentMessage, approved: boolean) => {
      const validToolName =
        toolCall.name === 'create_task' ||
        toolCall.name === 'save_wiki_page' ||
        toolCall.name === 'write_code_file'
          ? toolCall.name
          : null

      if (!validToolName) {
        setBanner({
          tone: 'error',
          message: `Unsupported approval tool "${toolCall.name}".`
        })
        return
      }

      const inputPayload = toRecord(toolCall.input) ?? {}
      const tcMatch = /^tc-(\d+)-approve$/.exec(toolCall.id)
      const matchedRootSpan =
        (tcMatch ? tracesRef.current.find((s) => s.id === `span-root-${tcMatch[1]}`) : undefined) ??
        tracesRef.current.find((s) => !s.parentId) ??
        null
      const parentSpanId = matchedRootSpan?.id ?? null

      if (!user) {
        if (!approved) {
          const nextMessages = messagesRef.current.map((m) =>
            m.id !== message.id
              ? m
              : {
                  ...m,
                  parts: m.parts?.map((p) =>
                    p.type === 'tool-call' && p.id === toolCall.id
                      ? {
                          ...p,
                          status: 'error' as const,
                          summary: 'Rejected by user',
                          error: 'Action rejected before execution.',
                          output: { rejected: true }
                        }
                      : p
                  )
                }
          )
          const rejectSpan: TraceSpan = {
            id: `span-reject-${Date.now()}`,
            parentId: parentSpanId,
            name: `tool.rejected (${validToolName})`,
            kind: 'tool',
            status: 'ok',
            startMs: matchedRootSpan ? matchedRootSpan.startMs + matchedRootSpan.durationMs : 0,
            durationMs: 1,
            input: inputPayload,
            output: {
              rejected: true,
              toolCallId: toolCall.id,
              toolName: validToolName
            }
          }
          const nextTraces = [...tracesRef.current, rejectSpan]
          setMessages(nextMessages)
          setTraceSpans(nextTraces)
          await persistSession({
            id: activeSessionId,
            title: sessionTitle,
            assistantId: activeAssistant.id,
            model,
            pinned: sessionPinned,
            messages: nextMessages,
            artifacts: artifactsRef.current,
            traces: nextTraces
          })
          return
        }

        setBanner({
          tone: 'warning',
          message:
            'Sign in with Google to approve and persist this action to your Beacon cloud workspace (no local mock write was performed).',
          actionLabel: 'Sign in with Google',
          onAction: () => {
            void ensureSignedIn()
          }
        })
        return
      }

      // Mark tool call running while server persists
      setMessages((prev) =>
        prev.map((m) =>
          m.id !== message.id
            ? m
            : {
                ...m,
                parts: m.parts?.map((p) =>
                  p.type === 'tool-call' && p.id === toolCall.id
                    ? { ...p, status: 'running' as const }
                    : p
                )
              }
        )
      )

      try {
        const res = await apiRequest<BackendToolApproveResponse>('/api/agent/tools/approve', {
          method: 'POST',
          requireAuth: true,
          body: {
            toolCallId: toolCall.id,
            toolName: validToolName,
            approved,
            input: inputPayload,
            parentSpanId
          }
        })

        const createdId =
          typeof res.output.createdId === 'string'
            ? res.output.createdId
            : typeof res.record?.identifier === 'string'
              ? res.record.identifier
              : null
        const targetRoute: '/workstudio' | '/docs' | '/ide' | null =
          res.targetApp === 'workstudio'
            ? '/workstudio'
            : res.targetApp === 'docs'
              ? '/docs'
              : res.targetApp === 'ide'
                ? '/ide'
                : null

        const nextMessages = messagesRef.current.map((m) =>
          m.id !== message.id
            ? m
            : {
                ...m,
                parts: m.parts?.map((p) =>
                  p.type === 'tool-call' && p.id === toolCall.id
                    ? {
                        ...p,
                        status: approved ? ('success' as const) : ('error' as const),
                        summary: approved
                          ? summarizeToolCall({
                              name: validToolName,
                              input: inputPayload,
                              output: res.output
                            })
                          : 'Rejected by user',
                        error: approved ? undefined : 'Rejected by user',
                        output: res.output,
                        durationMs: res.trace?.durationMs
                      }
                    : p
                )
              }
        )

        const rawAppended = res.trace ? normalizeTraceSpan(res.trace) : null
        const appendedSpan = rawAppended
          ? {
              ...rawAppended,
              parentId: rawAppended.parentId ?? parentSpanId,
              startMs:
                rawAppended.startMs === 0 && matchedRootSpan
                  ? matchedRootSpan.startMs + matchedRootSpan.durationMs
                  : rawAppended.startMs
            }
          : null
        const nextTraces = appendedSpan ? [...tracesRef.current, appendedSpan] : tracesRef.current

        setMessages(nextMessages)
        if (appendedSpan) {
          setTraceSpans(nextTraces)
          setSelectedTraceSpanId(appendedSpan.id)
        }

        if (approved && createdId) {
          const targetLabel =
            targetRoute === '/workstudio'
              ? 'Work Studio'
              : targetRoute === '/docs'
                ? 'Team Wiki'
                : 'Code Studio'
          setBanner({
            tone: 'success',
            message: `Saved ${createdId.toUpperCase()} to ${targetLabel}.`,
            actionLabel: targetRoute ? `Open ${targetLabel}` : undefined,
            onAction: targetRoute
              ? () => {
                  void navigate({ to: targetRoute })
                }
              : undefined
          })
        } else if (!approved) {
          setBanner({
            tone: 'info',
            message: `Rejected "${validToolName}" — no workspace changes were made.`
          })
        }

        await persistSession({
          id: activeSessionId,
          title: sessionTitle,
          assistantId: activeAssistant.id,
          model,
          pinned: sessionPinned,
          messages: nextMessages,
          artifacts: artifactsRef.current,
          traces: nextTraces
        })
      } catch (err) {
        // Why: Surface tool approval failure in both the tool call card and top error banner.
        const errText = err instanceof Error ? err.message : 'Approval request failed.'
        setMessages((prev) =>
          prev.map((m) =>
            m.id !== message.id
              ? m
              : {
                  ...m,
                  parts: m.parts?.map((p) =>
                    p.type === 'tool-call' && p.id === toolCall.id
                      ? { ...p, status: 'error' as const, error: errText }
                      : p
                  )
                }
          )
        )
        setBanner({ tone: 'error', message: errText })
      }
    },
    [
      activeAssistant.id,
      activeSessionId,
      ensureSignedIn,
      model,
      navigate,
      persistSession,
      sessionPinned,
      sessionTitle,
      user
    ]
  )

  const handleOpenArtifact = useCallback((artifactRef: AgentArtifactRef) => {
    setActiveArtifactId(artifactRef.id)
    setArtifactViewMode('preview')
    setRightPaneTab('artifact')
    setShowRightPane(true)
  }, [])

  const handleClickCitation = useCallback((citation: AgentCitation) => {
    const meta = citation.artifact?.meta
    const sourceType =
      meta?.sourceType === 'wiki' || meta?.sourceType === 'code' || meta?.sourceType === 'task'
        ? meta.sourceType
        : 'wiki'
    const path = typeof meta?.path === 'string' ? meta.path : (citation.title ?? citation.label)
    const excerpt =
      citation.excerpt ??
      (typeof meta?.excerpt === 'string' ? meta.excerpt : 'Matched workspace excerpt.')
    const score = typeof meta?.score === 'number' ? meta.score : null
    const citeArtId = citation.artifact?.id ?? `cite-${citation.id}`
    const sourceRoute: '/docs' | '/ide' | '/workstudio' =
      sourceType === 'code' ? '/ide' : sourceType === 'task' ? '/workstudio' : '/docs'

    const previewContent = [
      `# ${citation.label}`,
      '',
      `- **Source**: \`${sourceType}\` · \`${path}\``,
      ...(score !== null ? [`- **Relevance Score**: ${score.toFixed(2)}`] : []),
      '',
      '## Matched Excerpt',
      '',
      excerpt
    ].join('\n')

    const citeArtifact: StudioArtifact = {
      id: citeArtId,
      title: `Source: ${citation.label}`,
      kind: 'markdown',
      language: 'markdown',
      content: previewContent,
      updatedAt: new Date().toISOString(),
      sourceRoute
    }

    setArtifacts((prev) => {
      const exists = prev.some((a) => a.id === citeArtId)
      return exists
        ? prev.map((a) => (a.id === citeArtId ? citeArtifact : a))
        : [...prev, citeArtifact]
    })
    setActiveArtifactId(citeArtId)
    setArtifactViewMode('preview')
    setRightPaneTab('artifact')
    setShowRightPane(true)
  }, [])

  const handleUpdateActiveArtifactContent = useCallback(
    (nextContent: string) => {
      if (!activeArtifact) return
      const nowIso = new Date().toISOString()
      const nextArtifacts = artifactsRef.current.map((a) =>
        a.id === activeArtifact.id ? { ...a, content: nextContent, updatedAt: nowIso } : a
      )
      setArtifacts(nextArtifacts)
    },
    [activeArtifact]
  )

  const handleSaveArtifactEdits = useCallback(() => {
    void persistSession({
      id: activeSessionId,
      title: sessionTitle,
      assistantId: activeAssistant.id,
      model,
      pinned: sessionPinned,
      messages: messagesRef.current,
      artifacts: artifactsRef.current,
      traces: tracesRef.current
    })
  }, [activeAssistant.id, activeSessionId, model, persistSession, sessionPinned, sessionTitle])

  const handleDownloadArtifact = useCallback(() => {
    if (!activeArtifact || typeof document === 'undefined') return
    const { filename, mimeType } = buildArtifactFilename(activeArtifact)
    const blob = new Blob([activeArtifact.content], { type: mimeType })
    const url = URL.createObjectURL(blob)
    try {
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }, [activeArtifact])

  const handleSaveArtifactToWiki = useCallback(async () => {
    if (!activeArtifact || artifactActionBusy) return
    if (!user) {
      setBanner({
        tone: 'warning',
        message: 'Sign in with Google to save artifacts into Team Wiki.',
        actionLabel: 'Sign in with Google',
        onAction: () => {
          void ensureSignedIn()
        }
      })
      return
    }
    setArtifactActionBusy('wiki')
    try {
      const slug =
        activeArtifact.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48) || 'artifact'
      const pageId = `wiki-${slug}-${Date.now() % 100000}`
      const markdownBody =
        activeArtifact.kind === 'markdown'
          ? activeArtifact.content
          : `# ${activeArtifact.title}\n\n\`\`\`${activeArtifact.language}\n${activeArtifact.content}\n\`\`\`\n`

      await apiRequest(`/api/docs/pages/${encodeURIComponent(pageId)}`, {
        method: 'PUT',
        requireAuth: true,
        body: {
          id: pageId,
          title: activeArtifact.title.slice(0, 160),
          category: 'Engineering',
          icon: 'file-text',
          tags: ['ai-artifact', activeArtifact.kind],
          content: markdownBody,
          starred: false,
          updatedBy: user.displayName || user.email || 'You'
        }
      })

      setBanner({
        tone: 'success',
        message: `Saved "${activeArtifact.title}" to Team Wiki.`,
        actionLabel: 'Open Team Wiki',
        onAction: () => {
          void navigate({ to: '/docs' })
        }
      })
    } catch (err) {
      // Why: Surface Team Wiki save errors explicitly in the status banner.
      setBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Failed to save artifact to Team Wiki.'
      })
    } finally {
      setArtifactActionBusy(null)
    }
  }, [activeArtifact, artifactActionBusy, ensureSignedIn, navigate, user])

  const handleOpenArtifactInCodeStudio = useCallback(async () => {
    if (!activeArtifact || artifactActionBusy) return
    if (!user) {
      setBanner({
        tone: 'warning',
        message: 'Sign in with Google to persist this artifact to Code Studio.',
        actionLabel: 'Sign in with Google',
        onAction: () => {
          void ensureSignedIn()
        }
      })
      return
    }
    setArtifactActionBusy('code')
    try {
      const { filename, extension } = buildArtifactFilename(activeArtifact)
      const folder =
        activeArtifact.kind === 'markdown' || activeArtifact.kind === 'mermaid'
          ? 'docs'
          : activeArtifact.kind === 'csv' || activeArtifact.kind === 'json'
            ? 'data'
            : 'src'
      const path = `${folder}/${filename}`
      const fileId = `art-${filename.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${Date.now() % 10000}`
      await apiRequest(`/api/code/files/${encodeURIComponent(fileId)}`, {
        method: 'PUT',
        requireAuth: true,
        body: {
          id: fileId,
          path,
          name: filename,
          folder,
          language: activeArtifact.language || extension,
          content: activeArtifact.content,
          isEntry: false
        }
      })
      setBanner({
        tone: 'success',
        message: `Saved ${path} to Code Studio.`,
        actionLabel: 'Open Code Studio',
        onAction: () => {
          void navigate({ to: '/ide' })
        }
      })
    } catch (err) {
      // Why: Surface Code Studio save errors explicitly in the status banner.
      setBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Failed to save artifact to Code Studio.'
      })
    } finally {
      setArtifactActionBusy(null)
    }
  }, [activeArtifact, artifactActionBusy, ensureSignedIn, navigate, user])

  const handlePopoutArtifact = useCallback(() => {
    if (!activeArtifact) return
    const { filename, extension, mimeType } = buildArtifactFilename(activeArtifact)
    const resource: ViewerResource = {
      id: activeArtifact.id,
      name: filename,
      extension,
      mimeType,
      source: { kind: 'text', text: activeArtifact.content }
    }
    onPopoutResource(resource)
  }, [activeArtifact, onPopoutResource])

  const handleEditMessage = useCallback(
    (message: AgentMessage, nextContent: string) => {
      void executeAgentTurn(nextContent, message.attachments ?? [], {
        editedUserMessage: message
      })
    },
    [executeAgentTurn]
  )

  const handleRegenerateMessage = useCallback(
    (message: AgentMessage) => {
      const idx = messagesRef.current.findIndex((m) => m.id === message.id)
      let prompt = ''
      let priorAttachments: readonly AgentAttachment[] = []
      for (let i = idx - 1; i >= 0; i -= 1) {
        const prev = messagesRef.current[i]
        if (prev?.role === 'user') {
          prompt = prev.content ?? ''
          priorAttachments = prev.attachments ?? []
          break
        }
      }
      if (!prompt) return
      void executeAgentTurn(prompt, priorAttachments, {
        replaceFromMessageId: message.id,
        regenerateMessage: message
      })
    },
    [executeAgentTurn]
  )

  const handleSwitchBranch = useCallback(
    (message: AgentMessage, nextIndex: number) => {
      const versions = branchesByMsgId[message.id]
      const target = versions?.[nextIndex]
      if (!target) return
      const nextMessages = messagesRef.current.map((m) => (m.id === message.id ? target : m))
      setMessages(nextMessages)
      void persistSession({
        id: activeSessionId,
        title: sessionTitle,
        assistantId: activeAssistant.id,
        model,
        pinned: sessionPinned,
        messages: nextMessages,
        artifacts: artifactsRef.current,
        traces: tracesRef.current
      })
    },
    [
      activeAssistant.id,
      activeSessionId,
      branchesByMsgId,
      model,
      persistSession,
      sessionPinned,
      sessionTitle
    ]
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

  const filteredSessions = useMemo(() => {
    const q = threadSearch.trim().toLowerCase()
    if (!q) return sessions
    return sessions.filter((s) => {
      if (s.title.toLowerCase().includes(q)) return true
      return (s.messages ?? []).some((m) => (m.content ?? '').toLowerCase().includes(q))
    })
  }, [sessions, threadSearch])

  const pinnedSessions = useMemo(() => filteredSessions.filter((s) => s.pinned), [filteredSessions])
  const recentSessions = useMemo(
    () => filteredSessions.filter((s) => !s.pinned),
    [filteredSessions]
  )

  const mermaidViewerResource = useMemo<ViewerResource | null>(() => {
    if (!activeArtifact || activeArtifact.kind !== 'mermaid') return null
    return {
      id: activeArtifact.id,
      name: `${activeArtifact.title}.mmd`,
      extension: 'mmd',
      mimeType: 'text/vnd.mermaid',
      source: { kind: 'text', text: activeArtifact.content }
    }
  }, [activeArtifact])

  const csvViewerResource = useMemo<ViewerResource | null>(() => {
    if (!activeArtifact || activeArtifact.kind !== 'csv') return null
    const { filename } = buildArtifactFilename(activeArtifact)
    return {
      id: activeArtifact.id,
      name: filename,
      extension: 'csv',
      mimeType: 'text/csv',
      source: { kind: 'text', text: activeArtifact.content }
    }
  }, [activeArtifact])

  const themedHtmlSrcDoc = useMemo(() => {
    if (!activeArtifact || activeArtifact.kind !== 'html') return ''
    return injectThemeIntoHtml(activeArtifact.content, resolvedTheme)
  }, [activeArtifact, resolvedTheme])

  const renderAgentMarkdown = useCallback(
    (md: string) => (
      <div className="kumi-md-prose max-w-none text-[13.5px] leading-relaxed [&>*:last-child]:mb-0">
        {renderMarkdownBlocks(md, { highlightCode: highlightCodeToHtml })}
      </div>
    ),
    []
  )

  const composerNode = (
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
      modelOptions={MODEL_OPTIONS}
      modelValue={model}
      onModelChange={setModel}
      placeholder={`Message ${activeAssistant.name}… Type / for tools or @ for files`}
    />
  )

  return (
    <div className="relative h-full w-full overflow-hidden">
      <SidebarWorkbench
        surface={settings.workbenchSurface}
        className={`h-full ${settings.silkBackdrop ? 'kumi-silk-workbench' : ''}`}
        sidebar={
          <WorkbenchSidebar
            open={sidebarOpen}
            defaultWidth={272}
            minWidth={224}
            maxWidth={360}
            ariaLabel="Personal AI threads and assistants"
            header={
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-md bg-kumi-ring/14 text-kumi-ring">
                      <Sparkles size={13.5} aria-hidden="true" />
                    </span>
                    <span className="text-xs font-semibold text-kumi-fg">Personal AI</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleNewChat}
                    className="inline-flex h-7 items-center gap-1 rounded-kumi-md bg-kumi-accent px-2.5 text-[11px] font-medium text-kumi-accent-fg transition-opacity hover:opacity-92"
                  >
                    <MessageSquarePlus size={12} aria-hidden="true" />
                    <span>New Chat</span>
                  </button>
                </div>

                <div className="relative">
                  <Search
                    size={12}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 start-2.5 -translate-y-1/2 text-kumi-fg-muted"
                  />
                  <input
                    type="text"
                    value={threadSearch}
                    onChange={(event) => setThreadSearch(event.target.value)}
                    placeholder="Search threads…"
                    aria-label="Search saved threads"
                    className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-6 text-xs text-kumi-fg outline-none transition-[border-color,box-shadow] placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
                  />
                  {threadSearch ? (
                    <button
                      type="button"
                      onClick={() => setThreadSearch('')}
                      aria-label="Clear thread search"
                      className="absolute top-1/2 end-1.5 inline-flex h-4.5 w-4.5 -translate-y-1/2 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-fg"
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            }
          >
            <div className="flex flex-col gap-3">
              {/* Compact Assistant Switcher */}
              <section aria-label="Assistants" ref={assistantMenuRef} className="relative">
                <div className="mb-1 flex items-center justify-between px-1">
                  <span className="text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                    Assistant
                  </span>
                  <button
                    type="button"
                    onClick={handleOpenNewAssistantModal}
                    className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-kumi-ring transition-colors hover:bg-kumi-ring/10"
                  >
                    <Plus size={11} aria-hidden="true" />
                    <span>New</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setAssistantMenuOpen((prev) => !prev)
                    setConfirmDeleteAssistantId(null)
                  }}
                  aria-expanded={assistantMenuOpen}
                  aria-haspopup="listbox"
                  title={activeAssistant.description}
                  className="flex w-full items-center gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 py-1.5 text-start transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover"
                >
                  <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm bg-kumi-ring/14 text-kumi-ring">
                    {renderAssistantIcon(activeAssistant.icon, 13)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium text-kumi-fg">
                      {activeAssistant.name}
                    </span>
                    <span className="block truncate text-[10.5px] text-kumi-fg-muted">
                      {getModelLabel(activeAssistant.defaultModel)} ·{' '}
                      {activeAssistant.enabledTools.length}{' '}
                      {activeAssistant.enabledTools.length === 1 ? 'tool' : 'tools'}
                    </span>
                  </span>
                  <ChevronDown
                    size={13}
                    aria-hidden="true"
                    className={`flex-shrink-0 text-kumi-fg-muted transition-transform ${
                      assistantMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {assistantMenuOpen ? (
                  <div
                    role="listbox"
                    aria-label="Choose assistant"
                    className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-kumi-md border border-kumi-border bg-kumi-surface p-1 shadow-kumi-lg"
                  >
                    {assistants.map((assistant) => {
                      const selected = assistant.id === activeAssistant.id
                      const isCustom = !BUILTIN_ASSISTANT_IDS.has(assistant.id)
                      const isConfirmingDelete = confirmDeleteAssistantId === assistant.id
                      return (
                        <div
                          key={assistant.id}
                          role="option"
                          aria-selected={selected}
                          className={`group flex items-center gap-1 rounded-kumi-sm px-1.5 py-1.5 transition-colors ${
                            selected
                              ? 'bg-kumi-ring/12 text-kumi-fg'
                              : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectAssistant(assistant)}
                            title={assistant.description}
                            className="flex min-w-0 flex-1 items-center gap-2 text-start"
                          >
                            <span
                              className={`inline-flex h-5.5 w-5.5 flex-shrink-0 items-center justify-center rounded-kumi-sm ${
                                selected
                                  ? 'bg-kumi-ring text-kumi-accent-fg'
                                  : 'bg-kumi-surface-subtle text-kumi-fg-muted'
                              }`}
                            >
                              {renderAssistantIcon(assistant.icon, 12)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[11.5px] font-medium text-kumi-fg">
                                {assistant.name}
                              </span>
                              <span className="block truncate text-[10px] text-kumi-fg-muted">
                                {getModelLabel(assistant.defaultModel)} ·{' '}
                                {assistant.enabledTools.length}{' '}
                                {assistant.enabledTools.length === 1 ? 'tool' : 'tools'}
                              </span>
                            </span>
                          </button>
                          {isCustom ? (
                            isConfirmingDelete ? (
                              <div className="flex flex-shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    void handleDeleteAssistant(assistant.id)
                                  }}
                                  className="inline-flex h-5 items-center rounded bg-kumi-danger px-1.5 text-[10px] font-semibold text-kumi-accent-fg hover:opacity-90"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAssistantId(null)}
                                  className="inline-flex h-5 items-center rounded border border-kumi-border bg-kumi-surface px-1.5 text-[10px] font-medium text-kumi-fg-muted hover:text-kumi-fg"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-shrink-0 items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditAssistantModal(assistant)}
                                  aria-label={`Edit ${assistant.name}`}
                                  title="Edit assistant"
                                  className="inline-flex h-5.5 w-5.5 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface hover:text-kumi-fg"
                                >
                                  <Pencil size={10.5} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAssistantId(assistant.id)}
                                  aria-label={`Delete ${assistant.name}`}
                                  title="Delete assistant"
                                  className="inline-flex h-5.5 w-5.5 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                                >
                                  <Trash2 size={10.5} aria-hidden="true" />
                                </button>
                              </div>
                            )
                          ) : selected ? (
                            <Check
                              size={12}
                              aria-hidden="true"
                              className="me-1 flex-shrink-0 text-kumi-ring"
                            />
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                ) : null}
              </section>

              {/* Saved Threads List */}
              <section aria-label="Saved threads" className="space-y-3">
                {pinnedSessions.length > 0 ? (
                  <div>
                    <div className="mb-1 px-1 text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                      Pinned ({pinnedSessions.length})
                    </div>
                    <div className="flex flex-col gap-0.5">
                      {pinnedSessions.map((session) => (
                        <ThreadListItem
                          key={session.id}
                          session={session}
                          active={session.id === activeSessionId}
                          isRenaming={renamingSidebarId === session.id}
                          isConfirmingDelete={confirmDeleteSessionId === session.id}
                          renameDraft={sidebarRenameDraft}
                          onRenameDraftChange={setSidebarRenameDraft}
                          onStartRename={() => {
                            setConfirmDeleteSessionId(null)
                            setRenamingSidebarId(session.id)
                            setSidebarRenameDraft(session.title)
                          }}
                          onCommitRename={() => {
                            void handleRenameSession(session.id, sidebarRenameDraft)
                            setRenamingSidebarId(null)
                          }}
                          onCancelRename={() => setRenamingSidebarId(null)}
                          onSelect={() => handleSelectSession(session)}
                          onTogglePin={() => {
                            void handleTogglePinSession(session)
                          }}
                          onRequestDelete={() => setConfirmDeleteSessionId(session.id)}
                          onCancelDelete={() => setConfirmDeleteSessionId(null)}
                          onConfirmDelete={() => {
                            void handleDeleteSession(session.id)
                          }}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}

                <div>
                  <div className="mb-1 flex items-center justify-between px-1">
                    <span className="text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                      Recent Threads
                    </span>
                    <span className="text-[10px] text-kumi-fg-muted">
                      {filteredSessions.length}
                    </span>
                  </div>
                  {recentSessions.length === 0 && pinnedSessions.length === 0 ? (
                    <div className="rounded-kumi-md border border-dashed border-kumi-border px-3 py-4 text-center text-[11px] text-kumi-fg-muted">
                      {threadSearch
                        ? 'No matching threads.'
                        : 'Threads auto-save here after your first message.'}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-0.5">
                      {recentSessions.map((session) => (
                        <ThreadListItem
                          key={session.id}
                          session={session}
                          active={session.id === activeSessionId}
                          isRenaming={renamingSidebarId === session.id}
                          isConfirmingDelete={confirmDeleteSessionId === session.id}
                          renameDraft={sidebarRenameDraft}
                          onRenameDraftChange={setSidebarRenameDraft}
                          onStartRename={() => {
                            setConfirmDeleteSessionId(null)
                            setRenamingSidebarId(session.id)
                            setSidebarRenameDraft(session.title)
                          }}
                          onCommitRename={() => {
                            void handleRenameSession(session.id, sidebarRenameDraft)
                            setRenamingSidebarId(null)
                          }}
                          onCancelRename={() => setRenamingSidebarId(null)}
                          onSelect={() => handleSelectSession(session)}
                          onTogglePin={() => {
                            void handleTogglePinSession(session)
                          }}
                          onRequestDelete={() => setConfirmDeleteSessionId(session.id)}
                          onCancelDelete={() => setConfirmDeleteSessionId(null)}
                          onConfirmDelete={() => {
                            void handleDeleteSession(session.id)
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
          </WorkbenchSidebar>
        }
      >
        <WorkbenchCanvas className="flex flex-col overflow-hidden">
          {/* Clean Top Header */}
          <header className="flex h-12 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface px-3">
            <div className="flex min-w-0 items-center gap-2">
              <TaskViewBackButton compact />
              <button
                type="button"
                onClick={() => setSidebarOpen((prev) => !prev)}
                aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
                title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <PanelLeft size={14} aria-hidden="true" />
              </button>

              {editingHeaderTitle ? (
                <input
                  type="text"
                  autoFocus
                  value={headerTitleDraft}
                  onChange={(event) => setHeaderTitleDraft(event.target.value)}
                  onBlur={() => {
                    if (headerTitleDraft.trim()) {
                      void handleRenameSession(activeSessionId, headerTitleDraft)
                    }
                    setEditingHeaderTitle(false)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      if (headerTitleDraft.trim()) {
                        void handleRenameSession(activeSessionId, headerTitleDraft)
                      }
                      setEditingHeaderTitle(false)
                    } else if (event.key === 'Escape') {
                      setEditingHeaderTitle(false)
                    }
                  }}
                  aria-label="Edit thread title"
                  className="h-7 w-52 max-w-[40vw] rounded-kumi-md border border-kumi-ring/60 bg-kumi-surface px-2 text-xs font-semibold text-kumi-fg outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setHeaderTitleDraft(sessionTitle)
                    setEditingHeaderTitle(true)
                  }}
                  title="Click to rename thread"
                  className="group flex min-w-0 items-center gap-1.5 rounded-kumi-md px-1.5 py-1 text-start transition-colors hover:bg-kumi-surface-hover"
                >
                  <span className="max-w-[240px] truncate text-xs font-semibold text-kumi-fg">
                    {sessionTitle}
                  </span>
                  <Pencil
                    size={11}
                    aria-hidden="true"
                    className="flex-shrink-0 text-kumi-fg-muted opacity-0 transition-opacity group-hover:opacity-100"
                  />
                </button>
              )}

              <span
                title={activeAssistant.description}
                className="hidden items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2.5 py-0.5 text-[11px] font-medium text-kumi-fg-muted md:inline-flex"
              >
                <span className="text-kumi-ring">
                  {renderAssistantIcon(activeAssistant.icon, 11.5)}
                </span>
                <span>{activeAssistant.name}</span>
              </span>

              {syncState === 'saving' ? (
                <span className="hidden text-[10.5px] text-kumi-fg-muted lg:inline">Saving…</span>
              ) : syncState === 'saved' ? (
                <span className="hidden items-center gap-1 text-[10.5px] text-kumi-success lg:inline-flex">
                  <Check size={11} aria-hidden="true" />
                  Synced
                </span>
              ) : null}
            </div>

            <div className="flex flex-shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (showRightPane && rightPaneTab === 'artifact') {
                    setShowRightPane(false)
                  } else {
                    setRightPaneTab('artifact')
                    setShowRightPane(true)
                  }
                }}
                aria-pressed={showRightPane && rightPaneTab === 'artifact'}
                className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2.5 text-[11.5px] font-medium transition-colors ${
                  showRightPane && rightPaneTab === 'artifact'
                    ? 'border-kumi-ring/45 bg-kumi-ring/10 text-kumi-fg'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                <FileCode2 size={12.5} aria-hidden="true" className="text-kumi-ring" />
                <span className="hidden sm:inline">Artifact Studio</span>
                {artifacts.length > 0 ? (
                  <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-kumi-ring/15 px-1 text-[10px] font-semibold text-kumi-ring">
                    {artifacts.length}
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (showRightPane && rightPaneTab === 'trace') {
                    setShowRightPane(false)
                  } else {
                    setRightPaneTab('trace')
                    setShowRightPane(true)
                  }
                }}
                aria-pressed={showRightPane && rightPaneTab === 'trace'}
                className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2.5 text-[11.5px] font-medium transition-colors ${
                  showRightPane && rightPaneTab === 'trace'
                    ? 'border-kumi-ring/45 bg-kumi-ring/10 text-kumi-fg'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                <Activity size={12.5} aria-hidden="true" className="text-kumi-ring" />
                <span className="hidden sm:inline">Execution Trace</span>
                {traceSpans.length > 0 ? (
                  <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-kumi-surface-subtle px-1 text-[10px] font-semibold text-kumi-fg-muted">
                    {traceSpans.length}
                  </span>
                ) : null}
              </button>

              <AccountStatusButton compact />
              <QuickThemeControls />
            </div>
          </header>

          {/* Action Feedback Banner */}
          {banner ? (
            <div
              role="status"
              className={`flex flex-shrink-0 items-center justify-between gap-3 border-b px-4 py-1.5 text-xs ${
                banner.tone === 'error'
                  ? 'border-kumi-danger/30 bg-kumi-danger/8 text-kumi-danger'
                  : banner.tone === 'warning'
                    ? 'border-kumi-warning/35 bg-kumi-warning/10 text-kumi-fg'
                    : banner.tone === 'success'
                      ? 'border-kumi-success/30 bg-kumi-success/10 text-kumi-fg'
                      : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg'
              }`}
            >
              <span className="min-w-0 truncate">{banner.message}</span>
              <div className="flex flex-shrink-0 items-center gap-2">
                {banner.actionLabel && banner.onAction ? (
                  <button
                    type="button"
                    onClick={banner.onAction}
                    className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50"
                  >
                    <span>{banner.actionLabel}</span>
                    <ExternalLink size={10.5} aria-hidden="true" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  aria-label="Dismiss notice"
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-fg"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}

          {/* Main Split Workspace: AgentThread stays mounted inside a stable PanelGroup tree */}
          <div className="min-h-0 flex-1 overflow-hidden">
            <PanelGroup orientation="horizontal" className="h-full w-full">
              <Panel id="agent-thread" defaultSize={showRightPane ? '54%' : '100%'} minSize="32%">
                <AgentThread
                  messages={messages}
                  groupToolCalls
                  renderMarkdown={renderAgentMarkdown}
                  highlightCode={highlightCodeToHtml}
                  renderToolPayload={renderStudioToolPayload}
                  onEditMessage={handleEditMessage}
                  onSwitchBranch={handleSwitchBranch}
                  onRegenerateMessage={handleRegenerateMessage}
                  onRetryMessage={handleRegenerateMessage}
                  onApproveToolCall={(tc, msg) => {
                    void handleToolDecision(tc, msg, true)
                  }}
                  onRejectToolCall={(tc, msg) => {
                    void handleToolDecision(tc, msg, false)
                  }}
                  onOpenArtifact={handleOpenArtifact}
                  onClickCitation={handleClickCitation}
                  activeArtifactId={activeArtifact?.id}
                  starterPrompts={STARTER_PROMPTS}
                  onSelectStarterPrompt={(sp) => {
                    void executeAgentTurn(sp.prompt, [])
                  }}
                  followUpPrompts={
                    messages.length > 0 && !streaming ? FOLLOW_UP_PROMPTS : undefined
                  }
                  onSelectFollowUp={(fu) => {
                    void executeAgentTurn(fu.prompt, [])
                  }}
                  composer={composerNode}
                  labels={{
                    emptyTitle: activeAssistant.name,
                    emptyDescription: activeAssistant.description
                  }}
                  className="h-full"
                />
              </Panel>

              {showRightPane ? <PanelHandle /> : null}

              {showRightPane ? (
                <Panel id="agent-studio-pane" defaultSize="46%" minSize="26%">
                  <section
                    aria-label={rightPaneTab === 'artifact' ? 'Artifact Studio' : 'Execution Trace'}
                    className="flex h-full flex-col overflow-hidden border-s border-kumi-border bg-kumi-surface"
                  >
                    {/* Compact Right Pane Header (header toggles handle switching without duplicate tabs) */}
                    <div className="flex h-9 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface-subtle/40 px-3">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {rightPaneTab === 'artifact' ? (
                          <FileCode2
                            size={12.5}
                            aria-hidden="true"
                            className="flex-shrink-0 text-kumi-ring"
                          />
                        ) : (
                          <Activity
                            size={12.5}
                            aria-hidden="true"
                            className="flex-shrink-0 text-kumi-ring"
                          />
                        )}
                        <span className="truncate text-[11.5px] font-semibold text-kumi-fg">
                          {rightPaneTab === 'artifact' ? 'Artifact Studio' : 'Execution Trace'}
                        </span>
                        {rightPaneTab === 'artifact' && artifacts.length > 0 ? (
                          <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-kumi-fg-muted">
                            {artifacts.length} {artifacts.length === 1 ? 'artifact' : 'artifacts'}
                          </span>
                        ) : null}
                        {rightPaneTab === 'trace' && traceSpans.length > 0 ? (
                          <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-kumi-fg-muted">
                            {traceSpans.length} {traceSpans.length === 1 ? 'span' : 'spans'}
                          </span>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowRightPane(false)}
                        aria-label="Close side pane"
                        title="Close side pane"
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </div>

                    {rightPaneTab === 'trace' ? (
                      <div className="min-h-0 flex-1 overflow-hidden">
                        <TraceViewer
                          spans={traceSpans}
                          selectedSpanId={selectedTraceSpanId}
                          onSelectedSpanIdChange={setSelectedTraceSpanId}
                          defaultTreeWidth={190}
                          showMinimap
                          showDetails
                          renderPayload={(payload) => renderStudioToolPayload(payload)}
                          className="h-full border-0"
                        />
                      </div>
                    ) : activeArtifact ? (
                      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                        {/* Artifact Switcher Strip (if multiple artifacts exist) */}
                        {artifacts.length > 1 ? (
                          <div className="flex flex-shrink-0 items-center gap-1 overflow-x-auto border-b border-kumi-border bg-kumi-surface-subtle/30 px-2.5 py-1.5">
                            {artifacts.map((art) => {
                              const isCurrent = art.id === activeArtifact.id
                              return (
                                <button
                                  key={art.id}
                                  type="button"
                                  onClick={() => {
                                    setActiveArtifactId(art.id)
                                    setArtifactViewMode('preview')
                                  }}
                                  className={`inline-flex max-w-[180px] flex-shrink-0 items-center gap-1.5 rounded-kumi-sm border px-2 py-1 text-[11px] font-medium transition-colors ${
                                    isCurrent
                                      ? 'border-kumi-ring/50 bg-kumi-surface text-kumi-fg'
                                      : 'border-transparent text-kumi-fg-muted hover:bg-kumi-surface hover:text-kumi-fg'
                                  }`}
                                >
                                  {renderArtifactIcon(art.kind, 11.5)}
                                  <span className="truncate">{art.title}</span>
                                </button>
                              )
                            })}
                          </div>
                        ) : null}

                        {/* Artifact Action Bar */}
                        <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface px-3 py-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm bg-kumi-ring/12 text-kumi-ring">
                              {renderArtifactIcon(activeArtifact.kind, 13)}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-kumi-fg">
                                {activeArtifact.title}
                              </div>
                              <div className="text-[10px] text-kumi-fg-muted uppercase">
                                {activeArtifact.language &&
                                activeArtifact.language.toLowerCase() !==
                                  activeArtifact.kind.toLowerCase()
                                  ? `${activeArtifact.kind} · ${activeArtifact.language}`
                                  : activeArtifact.kind}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            {activeArtifact.kind === 'html' ||
                            activeArtifact.kind === 'mermaid' ||
                            activeArtifact.kind === 'csv' ? (
                              <div
                                role="group"
                                aria-label="Artifact display mode"
                                className="inline-flex rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle p-0.5"
                              >
                                <button
                                  type="button"
                                  onClick={() => setArtifactViewMode('preview')}
                                  aria-pressed={artifactViewMode === 'preview'}
                                  className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium ${
                                    artifactViewMode === 'preview'
                                      ? 'bg-kumi-surface text-kumi-fg shadow-2xs'
                                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                                  }`}
                                >
                                  <Eye size={11} aria-hidden="true" />
                                  <span>Preview</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setArtifactViewMode('source')}
                                  aria-pressed={artifactViewMode === 'source'}
                                  className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium ${
                                    artifactViewMode === 'source'
                                      ? 'bg-kumi-surface text-kumi-fg shadow-2xs'
                                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                                  }`}
                                >
                                  <Code2 size={11} aria-hidden="true" />
                                  <span>Source</span>
                                </button>
                              </div>
                            ) : null}

                            {activeArtifact.sourceRoute ? (
                              <button
                                type="button"
                                onClick={() => {
                                  if (activeArtifact.sourceRoute) {
                                    void navigate({
                                      to: activeArtifact.sourceRoute
                                    })
                                  }
                                }}
                                className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50"
                              >
                                <ExternalLink size={11} aria-hidden="true" />
                                <span>Open Source</span>
                              </button>
                            ) : null}

                            <button
                              type="button"
                              onClick={handleDownloadArtifact}
                              title="Download artifact"
                              className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50"
                            >
                              <Download size={11.5} aria-hidden="true" />
                              <span className="hidden xl:inline">Download</span>
                            </button>

                            <button
                              type="button"
                              disabled={artifactActionBusy !== null}
                              onClick={() => {
                                void handleSaveArtifactToWiki()
                              }}
                              title="Save to Team Wiki"
                              className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 disabled:opacity-50"
                            >
                              <BookOpen size={11.5} aria-hidden="true" className="text-kumi-ring" />
                              <span className="hidden xl:inline">
                                {artifactActionBusy === 'wiki' ? 'Saving…' : 'Save to Wiki'}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={artifactActionBusy !== null}
                              onClick={() => {
                                void handleOpenArtifactInCodeStudio()
                              }}
                              title="Save & open in Code Studio"
                              className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 disabled:opacity-50"
                            >
                              <FolderCode
                                size={11.5}
                                aria-hidden="true"
                                className="text-kumi-ring"
                              />
                              <span className="hidden xl:inline">
                                {artifactActionBusy === 'code' ? 'Saving…' : 'Code Studio'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={handlePopoutArtifact}
                              title="Pop out artifact"
                              aria-label="Pop out artifact"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm border border-kumi-border bg-kumi-surface text-kumi-fg-muted transition-colors hover:border-kumi-ring/50 hover:text-kumi-fg"
                            >
                              <PictureInPicture2 size={12} aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {/* Interactive Artifact Body */}
                        <div className="min-h-0 flex-1 overflow-hidden">
                          {activeArtifact.kind === 'markdown' ? (
                            <MarkdownEditor
                              key={activeArtifact.id}
                              value={activeArtifact.content}
                              onValueChange={handleUpdateActiveArtifactContent}
                              onSave={handleSaveArtifactEdits}
                              defaultMode="preview"
                              density="compact"
                              showOutlineToggle={false}
                              highlightCode={highlightCodeToHtml}
                              className="h-full border-0"
                            />
                          ) : activeArtifact.kind === 'html' ? (
                            artifactViewMode === 'preview' ? (
                              <iframe
                                title={activeArtifact.title}
                                sandbox="allow-scripts"
                                srcDoc={themedHtmlSrcDoc}
                                className="h-full w-full border-0 bg-kumi-surface"
                              />
                            ) : (
                              <CodeEditor
                                key={`${activeArtifact.id}-src`}
                                value={activeArtifact.content}
                                onValueChange={handleUpdateActiveArtifactContent}
                                onSave={handleSaveArtifactEdits}
                                language="html"
                                className="h-full border-0"
                              />
                            )
                          ) : activeArtifact.kind === 'mermaid' ? (
                            artifactViewMode === 'preview' && mermaidViewerResource ? (
                              <FileViewer
                                key={`${activeArtifact.id}-preview`}
                                resource={mermaidViewerResource}
                                registry={registry}
                                toolbar="embedded"
                                className="h-full border-0"
                              />
                            ) : (
                              <CodeEditor
                                key={`${activeArtifact.id}-mmd-src`}
                                value={activeArtifact.content}
                                onValueChange={handleUpdateActiveArtifactContent}
                                onSave={handleSaveArtifactEdits}
                                language="plain"
                                className="h-full border-0"
                              />
                            )
                          ) : activeArtifact.kind === 'csv' ? (
                            artifactViewMode === 'preview' && csvViewerResource ? (
                              <FileViewer
                                key={`${activeArtifact.id}-csv-preview`}
                                resource={csvViewerResource}
                                registry={registry}
                                toolbar="embedded"
                                className="h-full border-0"
                              />
                            ) : (
                              <CodeEditor
                                key={`${activeArtifact.id}-csv-src`}
                                value={activeArtifact.content}
                                onValueChange={handleUpdateActiveArtifactContent}
                                onSave={handleSaveArtifactEdits}
                                language="plain"
                                className="h-full border-0"
                              />
                            )
                          ) : (
                            <CodeEditor
                              key={activeArtifact.id}
                              value={activeArtifact.content}
                              onValueChange={handleUpdateActiveArtifactContent}
                              onSave={handleSaveArtifactEdits}
                              language={normalizeCodeLanguage(activeArtifact.language)}
                              className="h-full border-0"
                            />
                          )}
                        </div>
                      </div>
                    ) : (
                      /* Empty Artifact Studio State */
                      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-kumi-ring/12 text-kumi-ring">
                          <Sparkles size={18} aria-hidden="true" />
                        </span>
                        <div className="space-y-1">
                          <h3 className="text-xs font-semibold text-kumi-fg">Artifact Studio</h3>
                          <p className="max-w-xs text-[11.5px] leading-relaxed text-kumi-fg-muted">
                            Generate live Markdown docs, Mermaid diagrams, interactive HTML widgets,
                            CSV tables, or TypeScript/Python code artifacts.
                          </p>
                        </div>
                        <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              void executeAgentTurn(
                                'Create a Mermaid sequence diagram artifact for event ingestion',
                                []
                              )
                            }}
                            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover"
                          >
                            <GitBranch size={11.5} aria-hidden="true" className="text-kumi-ring" />
                            <span>Mermaid Diagram</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void executeAgentTurn(
                                '/artifact Create an interactive HTML overage estimator widget',
                                []
                              )
                            }}
                            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover"
                          >
                            <Globe size={11.5} aria-hidden="true" className="text-kumi-ring" />
                            <span>HTML Widget</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void executeAgentTurn(
                                '/artifact Generate a CSV table of Beacon monthly growth metrics',
                                []
                              )
                            }}
                            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover"
                          >
                            <FileSpreadsheet
                              size={11.5}
                              aria-hidden="true"
                              className="text-kumi-ring"
                            />
                            <span>CSV Table</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                </Panel>
              ) : null}
            </PanelGroup>
          </div>
        </WorkbenchCanvas>
      </SidebarWorkbench>

      {/* Custom Assistant Creator / Editor Modal */}
      {assistantEditor ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="assistant-editor-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              handleCloseAssistantModal()
            }
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void handleSaveAssistant()
            }}
            className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface shadow-kumi-lg"
          >
            <div className="flex items-center justify-between border-b border-kumi-border px-4 py-3">
              <h2 id="assistant-editor-title" className="text-sm font-semibold text-kumi-fg">
                {assistantEditor.id ? 'Edit Custom Assistant' : 'New Custom Assistant'}
              </h2>
              <button
                type="button"
                onClick={handleCloseAssistantModal}
                aria-label="Close modal"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-4 text-xs">
              {assistantEditorError ? (
                <div
                  role="alert"
                  className="rounded-kumi-md border border-kumi-danger/35 bg-kumi-danger/10 px-3 py-2 text-[11.5px] font-medium text-kumi-danger"
                >
                  {assistantEditorError}
                </div>
              ) : null}

              <div className="space-y-1">
                <label htmlFor="asst-name" className="block font-medium text-kumi-fg">
                  Name
                </label>
                <input
                  id="asst-name"
                  type="text"
                  autoFocus
                  value={assistantEditor.name}
                  onChange={(event) => {
                    if (assistantEditorError) setAssistantEditorError(null)
                    setAssistantEditor((prev) =>
                      prev ? { ...prev, name: event.target.value } : null
                    )
                  }}
                  placeholder="e.g. Incident Commander"
                  className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg outline-none focus:border-kumi-ring"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="asst-desc" className="block font-medium text-kumi-fg">
                  Description
                </label>
                <input
                  id="asst-desc"
                  type="text"
                  value={assistantEditor.description}
                  onChange={(event) =>
                    setAssistantEditor((prev) =>
                      prev ? { ...prev, description: event.target.value } : null
                    )
                  }
                  placeholder="Short summary of when to use this assistant"
                  className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg outline-none focus:border-kumi-ring"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="asst-prompt" className="block font-medium text-kumi-fg">
                  System Prompt
                </label>
                <textarea
                  id="asst-prompt"
                  rows={4}
                  value={assistantEditor.systemPrompt}
                  onChange={(event) => {
                    if (assistantEditorError) setAssistantEditorError(null)
                    setAssistantEditor((prev) =>
                      prev ? { ...prev, systemPrompt: event.target.value } : null
                    )
                  }}
                  placeholder="Instructions guiding tone, precision, and tool usage…"
                  className="w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 text-xs leading-relaxed text-kumi-fg outline-none focus:border-kumi-ring"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block font-medium text-kumi-fg">Default Model</span>
                <div
                  role="radiogroup"
                  aria-label="Default Model"
                  className="grid grid-cols-2 gap-1.5"
                >
                  {MODEL_OPTIONS.map((opt) => {
                    const checked = assistantEditor.defaultModel === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        onClick={() =>
                          setAssistantEditor((prev) =>
                            prev ? { ...prev, defaultModel: opt.value } : null
                          )
                        }
                        className={`flex items-center justify-between rounded-kumi-md border px-2.5 py-2 text-start transition-colors ${
                          checked
                            ? 'border-kumi-ring bg-kumi-ring/10 text-kumi-fg'
                            : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:border-kumi-border-strong hover:text-kumi-fg'
                        }`}
                      >
                        <span className="truncate font-medium">{opt.label}</span>
                        {opt.badge ? (
                          <span className="ms-1 rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] text-kumi-fg-muted">
                            {opt.badge}
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block font-medium text-kumi-fg">Enabled Tools</span>
                <div className="space-y-1.5">
                  {AVAILABLE_TOOLS.map((tool) => {
                    const enabled = assistantEditor.enabledTools.includes(tool.id)
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() =>
                          setAssistantEditor((prev) => {
                            if (!prev) return null
                            const nextTools = prev.enabledTools.includes(tool.id)
                              ? prev.enabledTools.filter((t) => t !== tool.id)
                              : [...prev.enabledTools, tool.id]
                            return { ...prev, enabledTools: nextTools }
                          })
                        }
                        className={`flex w-full items-center justify-between gap-3 rounded-kumi-md border px-3 py-2 text-start transition-colors ${
                          enabled
                            ? 'border-kumi-ring/50 bg-kumi-ring/8 text-kumi-fg'
                            : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-[11.5px] font-medium text-kumi-fg">
                            {tool.label}
                          </span>
                          <span className="block text-[10.5px] text-kumi-fg-muted">
                            {tool.description}
                          </span>
                        </span>
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full p-0.5 transition-colors ${
                            enabled ? 'justify-end bg-kumi-ring' : 'justify-start bg-kumi-border'
                          }`}
                        >
                          <span className="h-4 w-4 rounded-full bg-white shadow-2xs" />
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-kumi-border bg-kumi-surface-subtle/40 px-4 py-2.5">
              <div>
                {assistantEditor.id && !BUILTIN_ASSISTANT_IDS.has(assistantEditor.id) ? (
                  confirmDeleteModalAssistant ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (assistantEditor.id) {
                            void handleDeleteAssistant(assistantEditor.id)
                          }
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-kumi-md bg-kumi-danger px-2.5 text-xs font-semibold text-kumi-accent-fg hover:opacity-92"
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        <span>Confirm Delete</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteModalAssistant(false)}
                        className="inline-flex h-7 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-xs font-medium text-kumi-fg-muted hover:text-kumi-fg"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteModalAssistant(true)}
                      className="inline-flex h-7 items-center gap-1 rounded-kumi-md px-2.5 text-xs font-medium text-kumi-danger hover:bg-kumi-danger/10"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  )
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCloseAssistantModal}
                  className="inline-flex h-7 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg-muted hover:text-kumi-fg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAssistant}
                  className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 text-xs font-medium text-kumi-accent-fg transition-opacity hover:opacity-92 disabled:opacity-50"
                >
                  <Check size={12} aria-hidden="true" />
                  <span>{savingAssistant ? 'Saving…' : 'Save Assistant'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  )
}

function ThreadListItem({
  session,
  active,
  isRenaming,
  isConfirmingDelete,
  renameDraft,
  onRenameDraftChange,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onSelect,
  onTogglePin,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete
}: {
  readonly session: StoredAiSession
  readonly active: boolean
  readonly isRenaming: boolean
  readonly isConfirmingDelete: boolean
  readonly renameDraft: string
  readonly onRenameDraftChange: (val: string) => void
  readonly onStartRename: () => void
  readonly onCommitRename: () => void
  readonly onCancelRename: () => void
  readonly onSelect: () => void
  readonly onTogglePin: () => void
  readonly onRequestDelete: () => void
  readonly onCancelDelete: () => void
  readonly onConfirmDelete: () => void
}): ReactNode {
  if (isRenaming) {
    return (
      <div className="flex items-center gap-1 rounded-kumi-md border border-kumi-ring/60 bg-kumi-surface px-2 py-1">
        <input
          type="text"
          autoFocus
          value={renameDraft}
          onChange={(event) => onRenameDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onCommitRename()
            if (event.key === 'Escape') onCancelRename()
          }}
          onBlur={onCommitRename}
          aria-label="Rename saved thread"
          className="min-w-0 flex-1 bg-transparent text-[11.5px] font-medium text-kumi-fg outline-none"
        />
      </div>
    )
  }

  const artifactCount = session.artifacts?.length ?? 0

  return (
    <div
      className={`group flex items-center gap-1 rounded-kumi-md px-2 py-1.5 transition-colors ${
        active
          ? 'bg-kumi-ring/12 text-kumi-fg'
          : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        onDoubleClick={onStartRename}
        className="min-w-0 flex-1 text-start"
      >
        <div className="truncate text-[12px] font-medium text-kumi-fg">
          {session.title || 'Untitled Conversation'}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-kumi-fg-muted">
          <span>{formatRelativeDate(session.updatedAt)}</span>
          {artifactCount > 0 ? (
            <span>
              · {artifactCount} {artifactCount === 1 ? 'artifact' : 'artifacts'}
            </span>
          ) : null}
        </div>
      </button>

      {isConfirmingDelete ? (
        <div className="flex flex-shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onConfirmDelete}
            aria-label={`Confirm delete ${session.title}`}
            className="inline-flex h-5 items-center rounded bg-kumi-danger px-1.5 text-[10px] font-semibold text-kumi-accent-fg hover:opacity-90"
          >
            Delete
          </button>
          <button
            type="button"
            onClick={onCancelDelete}
            aria-label="Cancel delete"
            className="inline-flex h-5 items-center rounded border border-kumi-border bg-kumi-surface px-1.5 text-[10px] font-medium text-kumi-fg-muted hover:text-kumi-fg"
          >
            Cancel
          </button>
        </div>
      ) : (
        <div className="flex flex-shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          <button
            type="button"
            onClick={onStartRename}
            aria-label={`Rename ${session.title}`}
            title="Rename thread"
            className="inline-flex h-5.5 w-5.5 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface hover:text-kumi-fg"
          >
            <Pencil size={10.5} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onTogglePin}
            aria-label={session.pinned ? `Unpin ${session.title}` : `Pin ${session.title}`}
            title={session.pinned ? 'Unpin thread' : 'Pin thread'}
            className="inline-flex h-5.5 w-5.5 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface hover:text-kumi-fg"
          >
            {session.pinned ? (
              <PinOff size={10.5} aria-hidden="true" />
            ) : (
              <Pin size={10.5} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onRequestDelete}
            aria-label={`Delete ${session.title}`}
            title="Delete thread"
            className="inline-flex h-5.5 w-5.5 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
          >
            <Trash2 size={10.5} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  )
}
