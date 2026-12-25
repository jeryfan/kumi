// Interactive showcase demos for all 6 L2 editor components: WorkflowCanvas, CodeEditor, MarkdownEditor, DataGrid, KanbanBoard, PropertyInspector (playground-only).
import {
  Canvas,
  createCanvasController,
  createCanvasRegistry,
  resolveUpstreamVariables,
  validateWorkflowGraph,
  VariableInspector,
  WorkflowChecklist,
  WorkflowConditionBuilder,
  WorkflowEnvPanel,
  WorkflowKeyValueEditor,
  WorkflowModelPicker,
  WorkflowNodeDrawer,
  WorkflowPromptEditor,
  WorkflowRunPanel,
  WorkflowSection,
  WorkflowSegmentedControl,
  WorkflowTemplateEditor,
  WorkflowToggleRow,
  WorkflowToolbar,
  type CanvasNode,
  type CanvasNodeCatalogItem,
  type CanvasNodeIssueSummary,
  type WorkflowConditionBranch,
  type WorkflowEnvVariable,
  type WorkflowKeyValueEntry,
  type WorkflowModelOption,
  type WorkflowModelParameters,
  type WorkflowPromptMessage,
  type WorkflowRunRecord,
  type WorkflowRunStep,
  type WorkflowVariableDefinition
} from '@jeryfan/kumi/canvas'
import { CodeEditor, type CodeEditorDiagnostic, type CodeLanguage } from '@jeryfan/kumi/code-editor'
import { DataGrid, type DataGridColumn } from '@jeryfan/kumi/data-grid'
import {
  PropertyInspector,
  type InspectorSection,
  type InspectorValues
} from '@jeryfan/kumi/inspector'
import {
  KanbanBoard,
  moveKanbanCard,
  type KanbanCardData,
  type KanbanColumnData,
  type KanbanLayout
} from '@jeryfan/kumi/kanban'
import { MarkdownViewer } from '@jeryfan/kumi/markdown'
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
import {
  Bot,
  Code2,
  Columns3,
  Copy,
  Database,
  GitBranch,
  Globe,
  Layers,
  ListCollapse,
  Play,
  Sparkles,
  Terminal,
  Trash2,
  Workflow,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'

const CTRL_BTN =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'
const CTRL_BTN_ACTIVE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring bg-kumi-surface-subtle px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'

/* ============================================================================
 * 1. WorkflowCanvas — Full Workflow Studio Orchestration Showcase
 * ========================================================================== */

interface WorkflowDemoNodeData {
  readonly description?: string
  readonly modelId?: string
  readonly modelParams?: WorkflowModelParameters
  readonly messages?: readonly WorkflowPromptMessage[]
  readonly structuredJson?: boolean
  readonly memoryEnabled?: boolean
  readonly branches?: readonly WorkflowConditionBranch[]
  readonly httpMethod?: 'GET' | 'POST' | 'PUT'
  readonly httpUrl?: string
  readonly kvEntries?: readonly WorkflowKeyValueEntry[]
  readonly template?: string
}

type StudioSideOverlay = 'none' | 'run' | 'checklist' | 'env'

const DEMO_MODELS: readonly WorkflowModelOption[] = [
  {
    id: 'claude-sonnet-4',
    label: 'Claude Sonnet 4',
    provider: 'Anthropic',
    contextWindow: '200K',
    capabilities: ['vision', 'tools', 'reasoning']
  },
  {
    id: 'gpt-4.1',
    label: 'GPT-4.1',
    provider: 'OpenAI',
    contextWindow: '1M',
    capabilities: ['vision', 'tools', 'json']
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    provider: 'Google',
    contextWindow: '2M',
    capabilities: ['vision', 'tools', 'reasoning', 'json']
  }
]

const DEFAULT_MODEL_PARAMS: WorkflowModelParameters = {
  temperature: 0.3,
  topP: 0.85,
  maxTokens: 2048,
  temperatureEnabled: true,
  topPEnabled: true,
  maxTokensEnabled: true
}

function readNodeData(raw: unknown): WorkflowDemoNodeData {
  if (typeof raw !== 'object' || raw === null) return {}
  // Why: CanvasNode.data is erased to unknown in controller snapshots; safely narrow the known demo shape.
  return raw as WorkflowDemoNodeData
}

const NODE_ACCENTS: Readonly<Record<string, string>> = {
  trigger: '#2563eb',
  llm: '#4f46e5',
  branch: '#0284c7',
  http: '#7c3aed',
  knowledge: '#d97706',
  code: '#0f766e',
  iteration: '#475569',
  output: '#059669'
}

const canvasRegistry = createCanvasRegistry()
  .register<'trigger', WorkflowDemoNodeData>({
    type: 'trigger',
    label: 'Start',
    render: ({ node }) => {
      const entries = node.data.kvEntries ?? [
        { id: 'f1', key: 'query', value: '', type: 'string' },
        { id: 'f2', key: 'tier', value: '', type: 'string' },
        { id: 'f3', key: 'locale', value: '', type: 'string' }
      ]
      return (
        <div className="space-y-1 text-[11px]">
          {entries.slice(0, 3).map((entry) => (
            <div
              key={entry.id}
              className="flex items-center justify-between gap-2 rounded-kumi-sm bg-kumi-surface-subtle/85 px-2 py-1"
            >
              <span className="inline-flex min-w-0 items-center gap-1 font-mono text-[10.5px] text-kumi-fg">
                <span className="text-kumi-ring">{'{x}'}</span>
                <span className="truncate">{entry.key || 'field'}</span>
              </span>
              <span className="flex-shrink-0 font-mono text-[9.5px] text-kumi-fg-muted">
                {entry.type ?? 'string'}
              </span>
            </div>
          ))}
        </div>
      )
    }
  })
  .register<'llm', WorkflowDemoNodeData>({
    type: 'llm',
    label: 'LLM',
    render: ({ node }) => {
      const model = DEMO_MODELS.find((m) => m.id === node.data.modelId)
      return (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2 rounded-kumi-sm bg-kumi-surface-subtle/85 px-2 py-1">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-kumi-fg">
              <Sparkles size={11} className="flex-shrink-0 text-kumi-ring" aria-hidden="true" />
              <span className="truncate">
                {model?.label ?? node.data.modelId ?? 'Claude Sonnet 4'}
              </span>
            </span>
            <span className="flex-shrink-0 rounded bg-kumi-surface px-1 py-0.5 font-mono text-[9.5px] text-kumi-fg-muted">
              {model?.contextWindow ?? '200K'}
            </span>
          </div>
          <div className="line-clamp-2 px-0.5 text-[11px] leading-snug text-kumi-fg-muted">
            {node.data.messages?.[1]?.text ?? node.data.messages?.[0]?.text ?? ''}
          </div>
        </div>
      )
    }
  })
  .register<'branch', WorkflowDemoNodeData>({
    type: 'branch',
    label: 'IF / ELSE',
    render: ({ node, renderPort }) => {
      const ifBranch = node.data.branches?.[0]
      const firstCond = ifBranch?.conditions[0]
      return (
        <div className="space-y-1.5 text-[11px]">
          <div className="relative flex flex-col gap-1 rounded-kumi-sm bg-kumi-surface-subtle/85 px-2 py-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold tracking-wide text-kumi-ring">
                IF
              </span>
              <span className="font-mono text-[9.5px] text-kumi-fg-muted">
                {(ifBranch?.logicalOperator ?? 'and').toUpperCase()} ·{' '}
                {ifBranch?.conditions.length ?? 2}
              </span>
            </div>
            {firstCond ? (
              <div className="truncate font-mono text-[10px] text-kumi-fg">
                {firstCond.variable}{' '}
                <span className="text-kumi-fg-muted">{firstCond.operator}</span> {firstCond.value}
              </div>
            ) : null}
            {renderPort('if', 'output')}
          </div>
          <div className="relative flex items-center justify-between rounded-kumi-sm bg-kumi-surface-subtle/60 px-2 py-1">
            <span className="font-mono text-[10px] font-semibold text-kumi-fg-muted">ELSE</span>
            <span className="text-[10px] text-kumi-fg-muted">Direct reply</span>
            {renderPort('else', 'output')}
          </div>
        </div>
      )
    }
  })
  .register<'http', WorkflowDemoNodeData>({
    type: 'http',
    label: 'HTTP Request',
    render: ({ node }) => (
      <div className="flex items-center gap-1.5 rounded-kumi-sm bg-kumi-surface-subtle/85 px-2 py-1.5 text-[11px]">
        <span className="flex-shrink-0 rounded bg-kumi-surface px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-kumi-warning">
          {node.data.httpMethod ?? 'POST'}
        </span>
        <span className="truncate font-mono text-[10.5px] text-kumi-fg-muted">
          {(node.data.httpUrl ?? 'https://api.kumi.dev/v1/incidents/page').replace(
            /^https?:\/\//,
            ''
          )}
        </span>
      </div>
    )
  })
  .register<'knowledge', WorkflowDemoNodeData>({
    type: 'knowledge',
    label: 'Knowledge Retrieval',
    render: ({ node }) => (
      <div className="rounded-kumi-sm bg-kumi-surface-subtle/85 px-2 py-1.5 text-[11px] text-kumi-fg-muted">
        <span className="font-mono text-kumi-fg">Top-K = 4</span> ·{' '}
        {node.data.description ?? 'Support runbooks'}
      </div>
    )
  })
  .register<'code', WorkflowDemoNodeData>({
    type: 'code',
    label: 'Code Transform',
    render: ({ node }) => (
      <div className="rounded-kumi-sm bg-kumi-surface-subtle/85 px-2 py-1.5 font-mono text-[10.5px] text-kumi-fg-muted">
        {node.data.template ?? 'return { severity, routed: true }'}
      </div>
    )
  })
  .register<'output', WorkflowDemoNodeData>({
    type: 'output',
    label: 'Answer',
    render: ({ node }) => (
      <div className="line-clamp-2 rounded-kumi-sm bg-kumi-surface-subtle/85 px-2 py-1.5 font-mono text-[10.5px] text-kumi-fg-muted">
        {node.data.template ?? '{{llm.text}}'}
      </div>
    )
  })

const NODE_CATALOG: readonly CanvasNodeCatalogItem<WorkflowDemoNodeData>[] = [
  {
    type: 'llm',
    label: 'LLM',
    description: 'Invoke a foundation model with variable prompts',
    category: 'AI',
    icon: <Bot size={14} />,
    tone: 'info',
    accentColor: NODE_ACCENTS.llm,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      { name: 'text', label: 'Response', type: 'string', description: 'Generated completion' }
    ],
    createData: () => ({
      description: 'Classify customer intent and draft a concise reply.',
      modelId: 'claude-sonnet-4',
      modelParams: DEFAULT_MODEL_PARAMS,
      messages: [
        { id: 'm-sys', role: 'system', text: 'Classify urgency and answer concisely.' },
        { id: 'm-user', role: 'user', text: 'Ticket: {{start.query}}' }
      ],
      structuredJson: true
    })
  },
  {
    type: 'knowledge',
    label: 'Knowledge Retrieval',
    description: 'Query vector index for grounded context snippets',
    category: 'AI',
    icon: <Database size={14} />,
    tone: 'warning',
    accentColor: NODE_ACCENTS.knowledge,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [{ name: 'chunks', label: 'Chunks', type: 'array' }],
    createData: () => ({
      description: 'Search enterprise SLA runbooks & incident playbooks.'
    })
  },
  {
    type: 'branch',
    label: 'IF / ELSE',
    description: 'Route execution based on multi-branch condition rules',
    category: 'Logic',
    icon: <GitBranch size={14} />,
    tone: 'accent',
    accentColor: NODE_ACCENTS.branch,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [
      { id: 'if', label: 'IF', side: 'right', inline: true },
      { id: 'else', label: 'ELSE', side: 'right', inline: true }
    ],
    createData: () => ({
      description: 'Route high-priority enterprise issues to escalation webhook.',
      branches: [
        {
          id: 'case-if',
          logicalOperator: 'and',
          conditions: [{ id: 'c1', variable: 'llm.severity', operator: 'is', value: 'high' }]
        }
      ]
    })
  },
  {
    type: 'iteration',
    variant: 'container',
    label: 'Iteration Subflow',
    description: 'Run child nodes over every element in an array',
    category: 'Logic',
    icon: <Layers size={14} />,
    tone: 'neutral',
    accentColor: NODE_ACCENTS.iteration,
    defaultWidth: 360,
    defaultHeight: 210,
    resizable: true,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    scopedVariables: [
      { name: 'item', label: 'Current Item', type: 'any' },
      { name: 'index', label: 'Index', type: 'number' }
    ],
    createData: () => ({
      description: 'Parallel batch processor container'
    })
  },
  {
    type: 'http',
    label: 'HTTP Request',
    description: 'Call external REST APIs or webhooks with headers',
    category: 'Tools',
    icon: <Globe size={14} />,
    tone: 'warning',
    accentColor: NODE_ACCENTS.http,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      { name: 'status', label: 'Status', type: 'number' },
      { name: 'body', label: 'Body', type: 'object' }
    ],
    createData: () => ({
      description: 'Notify on-call channel via webhook.',
      httpMethod: 'POST',
      httpUrl: 'https://api.kumi.dev/v1/escalations',
      kvEntries: [{ id: 'h1', key: 'X-Priority', value: '{{llm.severity}}' }]
    })
  },
  {
    type: 'code',
    label: 'Code Transform',
    description: 'Shape structured payloads with pure JS/TS expressions',
    category: 'Tools',
    icon: <Code2 size={14} />,
    tone: 'success',
    accentColor: NODE_ACCENTS.code,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [{ name: 'result', label: 'Result', type: 'object' }],
    createData: () => ({
      description: 'Normalize ticket severity and SLA deadline.',
      template: 'return { priority: llm.severity, escalated: true }'
    })
  },
  {
    type: 'output',
    label: 'Final Answer',
    description: 'Return final templated response to the caller',
    category: 'Flow',
    icon: <Sparkles size={14} />,
    tone: 'success',
    accentColor: NODE_ACCENTS.output,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    createData: () => ({
      description: 'Return final synthesized response to the caller.',
      template: '{{llm.text}}'
    })
  }
]

const INITIAL_NODES: readonly CanvasNode<WorkflowDemoNodeData>[] = [
  {
    id: 'start',
    type: 'trigger',
    title: 'Start',
    position: { x: 24, y: 158 },
    width: 214,
    tone: 'accent',
    accentColor: NODE_ACCENTS.trigger,
    icon: <Play size={13} fill="currentColor" />,
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      { name: 'query', label: 'Customer Query', type: 'string', description: 'Raw ticket content' },
      { name: 'tier', label: 'Plan Tier', type: 'string', description: 'enterprise | pro | free' },
      { name: 'locale', label: 'Locale', type: 'string', description: 'BCP-47 response locale' }
    ],
    data: {
      description: 'Entry variables from support portal webhook.',
      kvEntries: [
        {
          id: 'in-1',
          key: 'query',
          value: 'Checkout webhook timing out in EU region',
          type: 'string'
        },
        { id: 'in-2', key: 'tier', value: 'enterprise', type: 'string' },
        { id: 'in-3', key: 'locale', value: 'zh-CN', type: 'string' }
      ]
    }
  },
  {
    id: 'llm',
    type: 'llm',
    title: 'Intent Classifier',
    position: { x: 288, y: 148 },
    width: 246,
    tone: 'info',
    accentColor: NODE_ACCENTS.llm,
    icon: <Bot size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      {
        name: 'text',
        label: 'Draft Reply',
        type: 'string',
        description: 'Generated customer response'
      },
      { name: 'severity', label: 'Severity', type: 'string', description: 'low | medium | high' },
      {
        name: 'usage',
        label: 'Token Usage',
        type: 'object',
        description: 'Prompt & completion tokens'
      }
    ],
    data: {
      description: 'Classify severity and draft a localized reply.',
      modelId: 'claude-sonnet-4',
      modelParams: DEFAULT_MODEL_PARAMS,
      structuredJson: true,
      memoryEnabled: false,
      messages: [
        {
          id: 'msg-sys',
          role: 'system',
          text: 'You are a senior support triage assistant. Respond in {{start.locale}} with clear remediation steps.'
        },
        {
          id: 'msg-user',
          role: 'user',
          text: 'Account tier: {{start.tier}}\nIssue description: {{start.query}}'
        }
      ]
    }
  },
  {
    id: 'branch',
    type: 'branch',
    title: 'Priority Router',
    position: { x: 586, y: 140 },
    width: 236,
    tone: 'accent',
    accentColor: NODE_ACCENTS.branch,
    icon: <GitBranch size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [
      { id: 'if', label: 'Escalate', side: 'right', inline: true },
      { id: 'else', label: 'Direct', side: 'right', inline: true }
    ],
    outputsSchema: [
      {
        name: 'matchedBranch',
        label: 'Matched Branch',
        type: 'string',
        description: 'Selected route id'
      }
    ],
    data: {
      description: 'Escalate high-severity enterprise incidents.',
      branches: [
        {
          id: 'branch-if',
          logicalOperator: 'and',
          conditions: [
            { id: 'cond-1', variable: 'llm.severity', operator: 'is', value: 'high' },
            { id: 'cond-2', variable: 'start.tier', operator: 'is', value: 'enterprise' }
          ]
        },
        {
          id: 'branch-elif',
          logicalOperator: 'or',
          conditions: [
            { id: 'cond-3', variable: 'start.query', operator: 'contains', value: 'outage' }
          ]
        }
      ]
    }
  },
  {
    id: 'http',
    type: 'http',
    title: 'Escalation Webhook',
    position: { x: 880, y: 74 },
    width: 232,
    tone: 'warning',
    accentColor: NODE_ACCENTS.http,
    icon: <Globe size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      { name: 'status', label: 'HTTP Status', type: 'number', description: 'Response status code' },
      {
        name: 'ticketId',
        label: 'Pager ID',
        type: 'string',
        description: 'Created incident identifier'
      }
    ],
    data: {
      description: 'Dispatch alert payload to incident bridge.',
      httpMethod: 'POST',
      httpUrl: 'https://api.kumi.dev/v1/incidents/page',
      kvEntries: [
        { id: 'kv-1', key: 'Authorization', value: 'Bearer {{env.PAGER_TOKEN}}' },
        { id: 'kv-2', key: 'X-Customer-Tier', value: '{{start.tier}}' }
      ]
    }
  },
  {
    id: 'end',
    type: 'output',
    title: 'Final Answer',
    position: { x: 880, y: 236 },
    width: 232,
    tone: 'success',
    accentColor: NODE_ACCENTS.output,
    icon: <Sparkles size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    data: {
      description: 'Emit synthesized reply with optional ref.',
      template: '{{llm.text}}\n\nEscalation Ref: {{http.ticketId}}'
    }
  }
]

const INITIAL_ENV_VARS: readonly WorkflowEnvVariable[] = [
  {
    id: 'env-pager',
    name: 'PAGER_TOKEN',
    valueType: 'secret',
    value: 'kumi_live_pager_9a8f31c2',
    description: 'Bearer secret for PagerDuty escalation bridge'
  },
  {
    id: 'env-queue',
    name: 'SUPPORT_QUEUE',
    valueType: 'string',
    value: 'eu-enterprise-oncall',
    description: 'Default routing queue for high-severity tickets'
  }
]

const SAMPLE_NODE_RUN: WorkflowRunRecord = {
  id: 'run-step-9104',
  mode: 'single-step',
  status: 'success',
  targetNodeId: 'llm',
  targetNodeTitle: 'Intent Classifier',
  startedAt: new Date(Date.now() - 1420).toISOString(),
  durationMs: 684,
  totalTokens: 412,
  inputs: {
    query: 'Checkout webhook timing out in EU region',
    tier: 'enterprise',
    locale: 'zh-CN'
  },
  outputs: {
    severity: 'high',
    text: '已定位到 EU 区域 webhook 超时问题，已为企业级账号触发值班告警并附上临时重试建议。',
    usage: { promptTokens: 168, completionTokens: 244 }
  },
  steps: [
    {
      id: 'step-llm',
      nodeId: 'llm',
      title: 'Intent Classifier',
      nodeType: 'llm',
      status: 'success',
      startedAt: new Date(Date.now() - 1420).toISOString(),
      durationMs: 684,
      tokens: 412,
      inputs: { model: 'claude-sonnet-4', tier: 'enterprise' },
      outputs: { severity: 'high', confidence: 0.96 }
    }
  ]
}

export function WorkflowCanvasDemo(): ReactNode {
  const controller = useMemo(() => {
    const ctrl = createCanvasController({
      initialNodes: INITIAL_NODES,
      initialEdges: [
        { id: 'e1', source: 'start', sourcePort: 'out', target: 'llm', targetPort: 'in' },
        { id: 'e2', source: 'llm', sourcePort: 'out', target: 'branch', targetPort: 'in' },
        { id: 'e3', source: 'branch', sourcePort: 'if', target: 'http', targetPort: 'in' },
        { id: 'e4', source: 'http', sourcePort: 'out', target: 'end', targetPort: 'in' },
        { id: 'e5', source: 'branch', sourcePort: 'else', target: 'end', targetPort: 'in' }
      ],
      initialViewport: { x: 24, y: 24, zoom: 0.86 }
    })
    ctrl.selectNodes(['llm'])
    return ctrl
  }, [])

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )
  const [drawerTab, setDrawerTab] = useState<'settings' | 'last-run'>('settings')
  const [sideOverlay, setSideOverlay] = useState<StudioSideOverlay>('none')
  const [varsOpen, setVarsOpen] = useState(false)
  const [envVariables, setEnvVariables] = useState<readonly WorkflowEnvVariable[]>(INITIAL_ENV_VARS)
  const [mockOverrides, setMockOverrides] = useState<Readonly<Record<string, unknown>>>({})
  const [lastRunByNode, setLastRunByNode] = useState<Readonly<Record<string, WorkflowRunRecord>>>({
    llm: SAMPLE_NODE_RUN
  })
  const [activeWorkflowRun, setActiveWorkflowRun] = useState<WorkflowRunRecord | null>(null)
  const [runHistory, setRunHistory] = useState<readonly WorkflowRunRecord[]>([])
  const runTimersRef = useRef<number[]>([])

  const clearRunTimers = useCallback(() => {
    for (const id of runTimersRef.current) {
      window.clearTimeout(id)
    }
    runTimersRef.current = []
  }, [])

  useEffect(() => clearRunTimers, [clearRunTimers])

  const selectedNode = useMemo(() => {
    const id = snapshot.selectedNodeIds[0]
    return id ? (snapshot.nodes.find((n) => n.id === id) ?? null) : null
  }, [snapshot.nodes, snapshot.selectedNodeIds])

  const selectedData = useMemo(
    () => (selectedNode ? readNodeData(selectedNode.data) : {}),
    [selectedNode]
  )

  const globalVarDefinitions = useMemo<readonly WorkflowVariableDefinition[]>(
    () =>
      envVariables.map((item) => ({
        key: `env.${item.name}`,
        name: item.name,
        scope: 'env' as const,
        type: item.valueType === 'secret' ? 'string' : item.valueType,
        secret: item.valueType === 'secret',
        value: item.value,
        description: item.description
      })),
    [envVariables]
  )

  const validationIssues = useMemo(
    () =>
      validateWorkflowGraph({
        nodes: snapshot.nodes,
        edges: snapshot.edges,
        entryNodeTypes: ['trigger'],
        terminalNodeTypes: ['output'],
        globalVariables: globalVarDefinitions
      }),
    [globalVarDefinitions, snapshot.edges, snapshot.nodes]
  )

  const issueCounts = useMemo(() => {
    const byNode: Record<string, { errors: number; warnings: number }> = {}
    let errors = 0
    let warnings = 0
    for (const issue of validationIssues) {
      if (issue.severity === 'error') errors += 1
      else warnings += 1
      if (issue.nodeId) {
        const entry = byNode[issue.nodeId] ?? { errors: 0, warnings: 0 }
        if (issue.severity === 'error') entry.errors += 1
        else entry.warnings += 1
        byNode[issue.nodeId] = entry
      }
    }
    return {
      errors,
      warnings,
      byNode: byNode as Readonly<Record<string, CanvasNodeIssueSummary>>
    }
  }, [validationIssues])

  const upstreamGroups = useMemo(() => {
    if (!selectedNode) return []
    return resolveUpstreamVariables({
      nodeId: selectedNode.id,
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      globalVariables: globalVarDefinitions
    })
  }, [globalVarDefinitions, selectedNode, snapshot.edges, snapshot.nodes])

  const runtimeValues = useMemo<Readonly<Record<string, unknown>>>(
    () => ({
      'start.query': 'Checkout webhook timing out in EU region',
      'start.tier': 'enterprise',
      'start.locale': 'zh-CN',
      'llm.severity': 'high',
      'llm.text': '已定位到 EU 区域 webhook 超时问题，已为企业级账号触发值班告警。',
      'branch.matchedBranch': 'IF (Escalate)',
      'http.status': 202,
      'http.ticketId': 'INC-4829',
      ...mockOverrides
    }),
    [mockOverrides]
  )

  const inspectorGroups = useMemo(
    () =>
      resolveUpstreamVariables({
        nodeId: 'end',
        nodes: snapshot.nodes,
        edges: snapshot.edges,
        globalVariables: globalVarDefinitions,
        runtimeValues,
        overriddenKeys: new Set(Object.keys(mockOverrides))
      }),
    [globalVarDefinitions, mockOverrides, runtimeValues, snapshot.edges, snapshot.nodes]
  )

  const patchSelectedData = (patch: Partial<WorkflowDemoNodeData>) => {
    if (!selectedNode) return
    controller.updateNode(selectedNode.id, {
      data: { ...selectedData, ...patch }
    })
  }

  const handleRunStep = useCallback(
    (target?: CanvasNode) => {
      const node = target ?? selectedNode
      if (!node) return
      if (target) {
        controller.selectNodes([target.id])
        setSideOverlay('none')
      }
      const now = Date.now()
      const startedAt = new Date(now - 420).toISOString()
      const simulatedRun: WorkflowRunRecord = {
        id: `run-${node.id}-${now.toString(36).slice(-4)}`,
        mode: 'single-step',
        status: 'success',
        targetNodeId: node.id,
        targetNodeTitle: node.title,
        startedAt,
        durationMs: 420,
        totalTokens: node.type === 'llm' ? 386 : undefined,
        inputs: { nodeId: node.id, title: node.title },
        outputs:
          node.type === 'llm'
            ? {
                severity: 'high',
                text: '已识别为高优先级企业故障，建议立即路由至值班告警通道。'
              }
            : node.type === 'branch'
              ? { matchedBranch: 'IF (Escalate)' }
              : node.type === 'http'
                ? { status: 202, ticketId: 'INC-4829' }
                : { ok: true },
        steps: [
          {
            id: `step-${node.id}`,
            nodeId: node.id,
            title: node.title,
            nodeType: node.type,
            status: 'success',
            startedAt,
            durationMs: 420,
            tokens: node.type === 'llm' ? 386 : undefined,
            inputs: { nodeId: node.id },
            outputs: { status: 'completed' }
          }
        ]
      }
      controller.setNodeStatus(node.id, 'success', { durationMs: 420 })
      setLastRunByNode((prev) => ({ ...prev, [node.id]: simulatedRun }))
      setDrawerTab('last-run')
    },
    [controller, selectedNode]
  )

  const handleStopWorkflow = useCallback(() => {
    clearRunTimers()
    for (const node of controller.getSnapshot().nodes) {
      if (node.status === 'running') {
        controller.setNodeStatus(node.id, 'idle')
      }
    }
    for (const edge of controller.getSnapshot().edges) {
      if (edge.status === 'running' || edge.animated) {
        controller.updateEdge(edge.id, { status: 'idle', animated: false })
      }
    }
    setActiveWorkflowRun((prev) => (prev ? { ...prev, status: 'aborted' } : null))
  }, [clearRunTimers, controller])

  const handleRunWorkflow = useCallback(
    (inputs?: Record<string, unknown>) => {
      clearRunTimers()
      controller.clearSelection()
      setVarsOpen(false)
      setSideOverlay('run')

      const runId = `wf-run-${Date.now().toString(36).slice(-4)}`
      const startIso = new Date().toISOString()
      const resolvedQuery =
        typeof inputs?.query === 'string' && inputs.query.trim()
          ? inputs.query
          : 'Checkout webhook timing out in EU region'
      const resolvedTier = typeof inputs?.tier === 'string' ? inputs.tier : 'enterprise'

      const executionPlan: readonly {
        readonly nodeId: string
        readonly edgeIn?: string
        readonly title: string
        readonly nodeType: string
        readonly durationMs: number
        readonly tokens?: number
        readonly outputs: Record<string, unknown>
      }[] = [
        {
          nodeId: 'start',
          title: 'Start',
          nodeType: 'trigger',
          durationMs: 14,
          outputs: { query: resolvedQuery, tier: resolvedTier, locale: 'zh-CN' }
        },
        {
          nodeId: 'llm',
          edgeIn: 'e1',
          title: 'Intent Classifier',
          nodeType: 'llm',
          durationMs: 642,
          tokens: 418,
          outputs: {
            severity: 'high',
            text: '已定位到 EU 区域 webhook 超时故障，已升级至企业值班响应通道。'
          }
        },
        {
          nodeId: 'branch',
          edgeIn: 'e2',
          title: 'Priority Router',
          nodeType: 'branch',
          durationMs: 12,
          outputs: { matchedBranch: 'IF (Escalate)' }
        },
        {
          nodeId: 'http',
          edgeIn: 'e3',
          title: 'Escalation Webhook',
          nodeType: 'http',
          durationMs: 218,
          outputs: { status: 202, ticketId: 'INC-4829' }
        },
        {
          nodeId: 'end',
          edgeIn: 'e4',
          title: 'Final Answer',
          nodeType: 'output',
          durationMs: 18,
          outputs: {
            answer:
              '已定位到 EU 区域 webhook 超时故障，已升级至企业值班响应通道。\n\nEscalation Ref: INC-4829'
          }
        }
      ]

      // Reset all node & edge statuses before starting
      for (const node of controller.getSnapshot().nodes) {
        controller.setNodeStatus(node.id, 'idle')
      }
      for (const edge of controller.getSnapshot().edges) {
        controller.updateEdge(edge.id, { status: 'idle', animated: false })
      }
      controller.updateEdge('e5', { status: 'skipped', animated: false })

      const initialRun: WorkflowRunRecord = {
        id: runId,
        mode: 'workflow',
        status: 'running',
        startedAt: startIso,
        inputs: { query: resolvedQuery, tier: resolvedTier },
        steps: []
      }
      setActiveWorkflowRun(initialRun)

      let elapsed = 0
      const completedSteps: WorkflowRunStep[] = []

      executionPlan.forEach((plan, index) => {
        const startDelay = index * 360
        const finishDelay = startDelay + 300

        const tStart = window.setTimeout(() => {
          if (plan.edgeIn) {
            controller.updateEdge(plan.edgeIn, { status: 'running', animated: true })
          }
          controller.setNodeStatus(plan.nodeId, 'running')
          const runningStep: WorkflowRunStep = {
            id: `${runId}-${plan.nodeId}`,
            nodeId: plan.nodeId,
            title: plan.title,
            nodeType: plan.nodeType,
            status: 'running',
            startOffsetMs: elapsed,
            startedAt: new Date().toISOString()
          }
          setActiveWorkflowRun((prev) =>
            prev
              ? {
                  ...prev,
                  steps: [...completedSteps, runningStep]
                }
              : null
          )
        }, startDelay)

        const tFinish = window.setTimeout(() => {
          if (plan.edgeIn) {
            controller.updateEdge(plan.edgeIn, { status: 'success', animated: false })
          }
          controller.setNodeStatus(plan.nodeId, 'success', { durationMs: plan.durationMs })
          const doneStep: WorkflowRunStep = {
            id: `${runId}-${plan.nodeId}`,
            nodeId: plan.nodeId,
            title: plan.title,
            nodeType: plan.nodeType,
            status: 'success',
            startOffsetMs: elapsed,
            durationMs: plan.durationMs,
            tokens: plan.tokens,
            startedAt: new Date().toISOString(),
            outputs: plan.outputs
          }
          elapsed += plan.durationMs
          completedSteps.push(doneStep)

          const isLast = index === executionPlan.length - 1
          const nextRecord: WorkflowRunRecord = {
            id: runId,
            mode: 'workflow',
            status: isLast ? 'success' : 'running',
            startedAt: startIso,
            durationMs: elapsed,
            totalTokens: 418,
            inputs: { query: resolvedQuery, tier: resolvedTier },
            outputs: isLast ? plan.outputs : undefined,
            steps: [...completedSteps]
          }
          setActiveWorkflowRun(nextRecord)
          if (isLast) {
            setRunHistory((prev) => [nextRecord, ...prev].slice(0, 5))
          }
        }, finishDelay)

        runTimersRef.current.push(tStart, tFinish)
      })
    },
    [clearRunTimers, controller]
  )

  const isWorkflowRunning = activeWorkflowRun?.status === 'running'
  const showNodeDrawer = Boolean(selectedNode) && sideOverlay === 'none'

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden p-3">
      <div className="relative h-full w-full overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <Canvas
          controller={controller}
          registry={canvasRegistry}
          nodeCatalog={NODE_CATALOG}
          controlsLayout="rail"
          portLabels={false}
          nodeIconStyle="solid"
          showMinimap
          issueCountByNodeId={issueCounts.byNode}
          onRunNode={(node) => handleRunStep(node)}
          onNodeClick={() => {
            setSideOverlay('none')
            setVarsOpen(false)
          }}
          topStartOverlay={
            <div className="inline-flex items-center gap-2 rounded-kumi-lg border border-kumi-border bg-kumi-surface/92 px-3 py-1.5 text-xs shadow-sm backdrop-blur-md">
              <Workflow size={13.5} className="text-kumi-ring" aria-hidden="true" />
              <span className="font-semibold tracking-tight text-kumi-fg">Support Triage Flow</span>
              <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                {snapshot.nodes.length} nodes
              </span>
            </div>
          }
          topEndOverlay={
            <WorkflowToolbar
              appearance="floating"
              running={isWorkflowRunning}
              onRun={() => handleRunWorkflow()}
              onStop={handleStopWorkflow}
              checklistActive={sideOverlay === 'checklist'}
              errorCount={issueCounts.errors}
              warningCount={issueCounts.warnings}
              onToggleChecklist={() => {
                controller.clearSelection()
                setVarsOpen(false)
                setSideOverlay((prev) => (prev === 'checklist' ? 'none' : 'checklist'))
              }}
              envActive={sideOverlay === 'env'}
              envCount={envVariables.length}
              onToggleEnv={() => {
                controller.clearSelection()
                setVarsOpen(false)
                setSideOverlay((prev) => (prev === 'env' ? 'none' : 'env'))
              }}
              variablesActive={varsOpen}
              variableCount={Object.keys(runtimeValues).length}
              overriddenVariableCount={Object.keys(mockOverrides).length}
              onToggleVariables={() => {
                setVarsOpen((prev) => {
                  const next = !prev
                  if (next) {
                    controller.clearSelection()
                    setSideOverlay('none')
                  }
                  return next
                })
              }}
            />
          }
          className="h-full border-0"
        />

        {/* Right Floating Panel Layer: Node Drawer / Workflow Run Panel / Checklist / ENV */}
        {showNodeDrawer && selectedNode ? (
          <div className="pointer-events-none absolute top-[62px] end-3.5 bottom-3.5 z-20 flex max-w-[calc(100%-28px)] justify-end">
            <WorkflowNodeDrawer
              nodeId={selectedNode.id}
              appearance="floating"
              resizable
              defaultWidth={412}
              minWidth={340}
              maxWidth={620}
              title={selectedNode.title}
              onTitleChange={(title) => controller.updateNode(selectedNode.id, { title })}
              description={selectedData.description ?? ''}
              onDescriptionChange={(description) => patchSelectedData({ description })}
              icon={selectedNode.icon}
              accentColor={NODE_ACCENTS[selectedNode.type]}
              onRunStep={() => handleRunStep(selectedNode)}
              headerMenuItems={[
                {
                  type: 'item',
                  id: 'duplicate',
                  label: 'Duplicate node',
                  icon: <Copy size={13} />,
                  onSelect: () => {
                    controller.selectNodes([selectedNode.id])
                    controller.duplicateSelection()
                  }
                },
                { type: 'separator', id: 'sep' },
                {
                  type: 'item',
                  id: 'delete',
                  label: 'Delete node',
                  danger: true,
                  icon: <Trash2 size={13} />,
                  onSelect: () => {
                    controller.removeNodes([selectedNode.id])
                  }
                }
              ]}
              tabs={[
                { id: 'settings', label: 'Settings' },
                {
                  id: 'last-run',
                  label: 'Last Run',
                  badge: lastRunByNode[selectedNode.id] ? (
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-kumi-success" />
                  ) : undefined
                }
              ]}
              activeTab={drawerTab}
              onTabChange={(next) => {
                if (next === 'settings' || next === 'last-run') setDrawerTab(next)
              }}
              outputs={drawerTab === 'settings' ? selectedNode.outputsSchema : undefined}
              onClose={() => controller.clearSelection()}
              className="pointer-events-auto h-full"
            >
              {drawerTab === 'last-run' ? (
                <WorkflowRunPanel
                  mode="single-step"
                  showHeader={false}
                  run={lastRunByNode[selectedNode.id] ?? null}
                  onRun={() => handleRunStep(selectedNode)}
                  className="border-0 bg-transparent"
                />
              ) : selectedNode.type === 'llm' ? (
                <>
                  <WorkflowSection
                    title="Model"
                    hint="Select foundation model and tune sampling parameters"
                  >
                    <WorkflowModelPicker
                      modelId={selectedData.modelId ?? 'claude-sonnet-4'}
                      models={DEMO_MODELS}
                      onModelChange={(modelId) => patchSelectedData({ modelId })}
                      parameters={selectedData.modelParams ?? DEFAULT_MODEL_PARAMS}
                      onParametersChange={(modelParams) => patchSelectedData({ modelParams })}
                    />
                  </WorkflowSection>

                  <WorkflowSection
                    title="Prompt"
                    hint="Type / or { inside any message to insert upstream variable pills"
                  >
                    <WorkflowPromptEditor
                      messages={selectedData.messages ?? []}
                      onChange={(messages) => patchSelectedData({ messages })}
                      variableGroups={upstreamGroups}
                    />
                  </WorkflowSection>

                  <WorkflowSection title="Execution Options" collapsible defaultOpen={false}>
                    <WorkflowToggleRow
                      label="Structured JSON Output"
                      description="Enforce typed schema validation on model output"
                      checked={selectedData.structuredJson ?? true}
                      onCheckedChange={(structuredJson) => patchSelectedData({ structuredJson })}
                    />
                    <WorkflowToggleRow
                      label="Conversation Memory"
                      description="Inject trailing turns from session context"
                      checked={selectedData.memoryEnabled ?? false}
                      onCheckedChange={(memoryEnabled) => patchSelectedData({ memoryEnabled })}
                    />
                  </WorkflowSection>
                </>
              ) : selectedNode.type === 'branch' ? (
                <WorkflowSection
                  title="Routing Conditions"
                  hint="Evaluate IF / ELIF branches in order; click AND/OR pill to switch logic"
                >
                  <WorkflowConditionBuilder
                    branches={selectedData.branches ?? []}
                    onChange={(branches) => patchSelectedData({ branches })}
                    variableGroups={upstreamGroups}
                  />
                </WorkflowSection>
              ) : selectedNode.type === 'http' ? (
                <>
                  <WorkflowSection title="Request Method">
                    <WorkflowSegmentedControl
                      ariaLabel="HTTP method"
                      value={selectedData.httpMethod ?? 'POST'}
                      options={[
                        { value: 'GET', label: 'GET' },
                        { value: 'POST', label: 'POST' },
                        { value: 'PUT', label: 'PUT' }
                      ]}
                      onValueChange={(next) => {
                        if (next === 'GET' || next === 'POST' || next === 'PUT') {
                          patchSelectedData({ httpMethod: next })
                        }
                      }}
                    />
                  </WorkflowSection>
                  <WorkflowSection title="Endpoint URL">
                    <WorkflowTemplateEditor
                      value={selectedData.httpUrl ?? ''}
                      onChange={(httpUrl) => patchSelectedData({ httpUrl })}
                      variableGroups={upstreamGroups}
                      placeholder="https://api.kumi.dev/..."
                    />
                  </WorkflowSection>
                  <WorkflowSection title="Headers" badge={selectedData.kvEntries?.length ?? 0}>
                    <WorkflowKeyValueEditor
                      entries={selectedData.kvEntries ?? []}
                      onChange={(kvEntries) => patchSelectedData({ kvEntries })}
                      valueMode="template"
                      variableGroups={upstreamGroups}
                    />
                  </WorkflowSection>
                </>
              ) : selectedNode.type === 'trigger' ? (
                <WorkflowSection
                  title="Input Fields"
                  badge={selectedData.kvEntries?.length ?? 0}
                  hint="Schema of initial payload variables provided to downstream nodes"
                >
                  <WorkflowKeyValueEditor
                    entries={selectedData.kvEntries ?? []}
                    onChange={(kvEntries) => patchSelectedData({ kvEntries })}
                    keyPlaceholder="Variable name"
                    valuePlaceholder="Sample value"
                  />
                </WorkflowSection>
              ) : (
                <WorkflowSection
                  title="Answer Template"
                  hint="Compose output with {{node.var}} upstream variable references"
                >
                  <WorkflowTemplateEditor
                    value={selectedData.template ?? ''}
                    onChange={(template) => patchSelectedData({ template })}
                    variableGroups={upstreamGroups}
                    placeholder="Type / or { to insert variables…"
                  />
                </WorkflowSection>
              )}
            </WorkflowNodeDrawer>
          </div>
        ) : sideOverlay === 'run' ? (
          <div className="pointer-events-none absolute top-[62px] end-3.5 bottom-3.5 z-20 flex max-w-[calc(100%-28px)] justify-end">
            <WorkflowRunPanel
              appearance="floating"
              mode="workflow"
              inputFields={[
                {
                  name: 'query',
                  label: 'Customer Query',
                  type: 'textarea',
                  required: true,
                  defaultValue: 'Checkout webhook timing out in EU region'
                },
                {
                  name: 'tier',
                  label: 'Account Tier',
                  type: 'select',
                  defaultValue: 'enterprise',
                  options: [
                    { value: 'enterprise', label: 'Enterprise' },
                    { value: 'pro', label: 'Pro' },
                    { value: 'free', label: 'Free' }
                  ]
                }
              ]}
              run={activeWorkflowRun}
              history={runHistory}
              onSelectHistoryRun={(record) => setActiveWorkflowRun(record)}
              onClearHistory={() => setRunHistory([])}
              onRun={(inputs) => handleRunWorkflow(inputs)}
              onStop={handleStopWorkflow}
              onFocusNode={(nodeId) => {
                controller.selectNodes([nodeId])
                setSideOverlay('none')
              }}
              headerExtra={
                <button
                  type="button"
                  aria-label="Close test run panel"
                  onClick={() => setSideOverlay('none')}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  <X size={13.5} aria-hidden="true" />
                </button>
              }
              className="pointer-events-auto h-full w-[400px]"
            />
          </div>
        ) : sideOverlay === 'checklist' ? (
          <div className="pointer-events-none absolute top-[62px] end-3.5 bottom-3.5 z-20 flex max-w-[calc(100%-28px)] justify-end">
            <WorkflowChecklist
              appearance="floating"
              issues={validationIssues}
              onSelectIssue={(issue) => {
                if (issue.nodeId) {
                  controller.selectNodes([issue.nodeId])
                  setSideOverlay('none')
                }
              }}
              headerExtra={
                <button
                  type="button"
                  aria-label="Close checklist"
                  onClick={() => setSideOverlay('none')}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  <X size={13.5} aria-hidden="true" />
                </button>
              }
              className="pointer-events-auto h-full w-[360px]"
            />
          </div>
        ) : sideOverlay === 'env' ? (
          <div className="pointer-events-none absolute top-[62px] end-3.5 bottom-3.5 z-20 flex max-w-[calc(100%-28px)] justify-end">
            <WorkflowEnvPanel
              appearance="floating"
              variables={envVariables}
              onVariablesChange={setEnvVariables}
              onClose={() => setSideOverlay('none')}
              className="pointer-events-auto h-full w-[368px]"
            />
          </div>
        ) : null}

        {/* Bottom Floating Variable Inspector Drawer */}
        {varsOpen ? (
          <div className="pointer-events-none absolute inset-x-3.5 bottom-3.5 z-20 flex justify-end md:start-[296px]">
            <VariableInspector
              appearance="floating"
              groups={inspectorGroups}
              onChangeValue={(variable, nextValue) =>
                setMockOverrides((prev) => ({ ...prev, [variable.key]: nextValue }))
              }
              onResetVariable={(variable) =>
                setMockOverrides((prev) => {
                  const next = { ...prev }
                  delete next[variable.key]
                  return next
                })
              }
              onResetAll={() => setMockOverrides({})}
              onFocusNode={(nodeId) => {
                controller.selectNodes([nodeId])
                setSideOverlay('none')
                setVarsOpen(false)
              }}
              onRunNode={(nodeId) => {
                const target = snapshot.nodes.find((n) => n.id === nodeId)
                if (target) handleRunStep(target)
              }}
              onClose={() => setVarsOpen(false)}
              className="pointer-events-auto h-[228px] w-full max-w-[740px]"
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}

/* ============================================================================
 * 2. CodeEditor
 * ========================================================================== */

const CODE_SAMPLES: Readonly<Record<'typescript' | 'json' | 'css', string>> = {
  typescript: `import { KumiProvider, type KumiDensity } from '@jeryfan/kumi'
import { getThemePresetVariables, type KumiThemePresetId } from '@jeryfan/kumi/themes'
import { CommandPalette, type CommandItem, type CommandPaletteScope } from '@jeryfan/kumi/command-palette'
import { useMemo, useState, type ReactNode } from 'react'

export interface WorkspaceShellProps {
  readonly preset?: KumiThemePresetId
  readonly theme?: 'light' | 'dark'
  readonly density?: KumiDensity
  readonly children: ReactNode
}

const SCOPES: readonly CommandPaletteScope[] = [
  { id: 'all', label: 'All' },
  { id: 'commands', label: 'Commands' },
  { id: 'files', label: 'Files' }
]

export function WorkspaceShell({
  preset = 'warm-paper',
  theme = 'light',
  density = 'default',
  children
}: WorkspaceShellProps): ReactNode {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const themeVars = useMemo(() => getThemePresetVariables(preset, theme), [preset, theme])

  const items: readonly CommandItem[] = [
    { id: 'new-flow', label: 'Create Workflow', scope: 'commands', shortcut: '⌘N' },
    { id: 'tokens', label: 'src/tokens.css', scope: 'files' }
  ]

  return (
    <KumiProvider theme={theme} density={density} style={themeVars}>
      {children}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={items}
        scopes={SCOPES}
      />
    </KumiProvider>
  )
}
`,
  json: `{
  "name": "@jeryfan/kumi",
  "version": "0.1.0",
  "type": "module",
  "sideEffects": ["**/*.css"],
  "exports": {
    ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js" },
    "./styles.css": "./dist/styles.css",
    "./tailwind.css": "./dist/tailwind.css",
    "./themes": { "types": "./dist/themes/index.d.ts", "import": "./dist/themes/index.js" },
    "./canvas": { "types": "./dist/components/canvas/index.d.ts", "import": "./dist/components/canvas/index.js" },
    "./data-grid": { "types": "./dist/components/data-grid/index.d.ts", "import": "./dist/components/data-grid/index.js" },
    "./command-palette": { "types": "./dist/components/command-palette/index.d.ts", "import": "./dist/components/command-palette/index.js" }
  }
}
`,
  css: `@layer theme.kumi {
  :root {
    --kumi-bg: #f8f7f5;
    --kumi-surface: #ffffff;
    --kumi-surface-subtle: #f3f1ed;
    --kumi-border: #e5e1d8;
    --kumi-ring: #5b6b82;
    --kumi-radius-md: 7px;
    --kumi-radius-lg: 10px;
  }

  [data-theme='dark'] {
    --kumi-bg: #111110;
    --kumi-surface: #181816;
    --kumi-surface-subtle: #20201d;
    --kumi-border: #2c2b27;
    --kumi-ring: #8fa3be;
  }
}
`
}

const TS_DIAGNOSTICS: readonly CodeEditorDiagnostic[] = [
  {
    line: 2,
    severity: 'info',
    source: 'kumi',
    message: 'getThemePresetVariables is server-safe and zero-runtime in React Server Components.'
  },
  {
    line: 28,
    severity: 'warning',
    source: 'react-hooks',
    message: 'Memoize items array with useMemo to avoid rebuilding fuzzy index on every render.'
  },
  {
    line: 35,
    severity: 'error',
    source: 'ts(2322)',
    message: 'Provide onSelect handler on CommandItem or handle command execution in onSelectItem.'
  }
]

export function CodeEditorDemo(): ReactNode {
  const [lang, setLang] = useState<'typescript' | 'json' | 'css'>('typescript')
  const [codeByLang, setCodeByLang] = useState<Record<string, string>>({ ...CODE_SAMPLES })

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        {(['typescript', 'json', 'css'] as const).map((next) => (
          <button
            key={next}
            type="button"
            onClick={() => setLang(next)}
            className={lang === next ? CTRL_BTN_ACTIVE : CTRL_BTN}
          >
            <Terminal size={12} />
            <span>{next}</span>
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <CodeEditor
          value={codeByLang[lang] ?? ''}
          onValueChange={(next) => setCodeByLang((prev) => ({ ...prev, [lang]: next }))}
          language={lang as CodeLanguage}
          diagnostics={lang === 'typescript' ? TS_DIAGNOSTICS : []}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 3. MarkdownEditor
 * ========================================================================== */

const INITIAL_MARKDOWN = `# Component Craft Checklist

Type \`/\` on a new line to open the built-in block command menu.

## Quality Gates
- [x] Zero \`!important\` and zero global resets
- [x] All 27 components work without \`<KumiProvider>\`
- [x] \`verify:pack\` passes across Node16 / NodeNext / Bundler

## Example
\`\`\`tsx
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
\`\`\`
`

export function MarkdownEditorDemo(): ReactNode {
  const [markdown, setMarkdown] = useState(INITIAL_MARKDOWN)

  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <MarkdownEditor
          value={markdown}
          onValueChange={setMarkdown}
          defaultMode="split"
          renderPreview={(source) => (
            <MarkdownViewer
              source={{ kind: 'text', text: source }}
              toolbar={false}
              className="border-0"
            />
          )}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 4. DataGrid
 * ========================================================================== */

interface ServiceTelemetryRow {
  readonly id: string
  readonly service: string
  readonly domain: 'shell' | 'viewers' | 'editors' | 'ai'
  readonly subpath: string
  readonly gzipBytes: number
  readonly p95Ms: number
  readonly status: 'healthy' | 'degraded'
  readonly owner: string
}

const SERVICE_SEEDS = [
  { name: 'TabGroup', domain: 'shell' as const, subpath: '@jeryfan/kumi/tab-group', owner: 'Lin' },
  {
    name: 'PanelGroup',
    domain: 'shell' as const,
    subpath: '@jeryfan/kumi/panel-group',
    owner: 'Alex'
  },
  {
    name: 'CommandPalette',
    domain: 'shell' as const,
    subpath: '@jeryfan/kumi/command-palette',
    owner: 'Sam'
  },
  { name: 'TreeView', domain: 'shell' as const, subpath: '@jeryfan/kumi/tree-view', owner: 'Lin' },
  {
    name: 'FileViewer',
    domain: 'viewers' as const,
    subpath: '@jeryfan/kumi/viewer',
    owner: 'Maya'
  },
  {
    name: 'LogViewer',
    domain: 'viewers' as const,
    subpath: '@jeryfan/kumi/log-viewer',
    owner: 'Alex'
  },
  {
    name: 'TraceViewer',
    domain: 'viewers' as const,
    subpath: '@jeryfan/kumi/trace-viewer',
    owner: 'Maya'
  },
  {
    name: 'WorkflowCanvas',
    domain: 'editors' as const,
    subpath: '@jeryfan/kumi/canvas',
    owner: 'Sam'
  },
  {
    name: 'DataGrid',
    domain: 'editors' as const,
    subpath: '@jeryfan/kumi/data-grid',
    owner: 'Lin'
  },
  {
    name: 'AgentThread',
    domain: 'ai' as const,
    subpath: '@jeryfan/kumi/ai',
    owner: 'Maya'
  }
]

const INITIAL_ROWS: readonly ServiceTelemetryRow[] = Array.from({ length: 80 }, (_, idx) => {
  const seed = SERVICE_SEEDS[idx % SERVICE_SEEDS.length]
  const batch = Math.floor(idx / SERVICE_SEEDS.length) + 1
  return {
    id: `row-${idx + 1}`,
    service: batch === 1 ? seed.name : `${seed.name} · R${batch}`,
    domain: seed.domain,
    subpath: seed.subpath,
    gzipBytes: 2400 + ((idx * 613) % 9800),
    p95Ms: 8 + ((idx * 17) % 140),
    status: idx % 9 === 0 ? 'degraded' : 'healthy',
    owner: seed.owner
  }
})

export function DataGridDemo(): ReactNode {
  const [rows, setRows] = useState<readonly ServiceTelemetryRow[]>(INITIAL_ROWS)
  const [loading, setLoading] = useState(false)

  const columns = useMemo<readonly DataGridColumn<ServiceTelemetryRow>[]>(
    () => [
      {
        id: 'service',
        header: 'Module',
        accessorKey: 'service',
        width: 196,
        pinned: 'left',
        sortable: true,
        editable: true,
        editKind: 'text'
      },
      {
        id: 'domain',
        header: 'Domain',
        accessorKey: 'domain',
        width: 112,
        sortable: true,
        editable: true,
        editKind: 'select',
        editOptions: [
          { value: 'shell', label: 'shell' },
          { value: 'viewers', label: 'viewers' },
          { value: 'editors', label: 'editors' },
          { value: 'ai', label: 'ai' }
        ]
      },
      {
        id: 'subpath',
        header: 'Export Subpath',
        accessorKey: 'subpath',
        width: 230,
        sortable: true
      },
      {
        id: 'gzipBytes',
        header: 'Gzip (B)',
        accessorKey: 'gzipBytes',
        width: 118,
        align: 'end',
        numeric: true,
        sortable: true,
        editable: true,
        editKind: 'number'
      },
      {
        id: 'p95Ms',
        header: 'Render P95',
        accessorKey: 'p95Ms',
        width: 112,
        align: 'end',
        numeric: true,
        sortable: true,
        cell: ({ row }) => `${row.p95Ms} ms`
      },
      {
        id: 'status',
        header: 'Health',
        accessorKey: 'status',
        width: 118,
        sortable: true,
        cell: ({ row }) => (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              row.status === 'healthy'
                ? 'bg-kumi-success/12 text-kumi-success'
                : 'bg-kumi-warning/15 text-kumi-warning'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                row.status === 'healthy' ? 'bg-kumi-success' : 'bg-kumi-warning'
              }`}
            />
            {row.status}
          </span>
        )
      }
    ],
    []
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-kumi-fg-muted">
          80 virtualized rows · zero-jump floating multi-select bar · double-click cells to edit
        </span>
        <button
          type="button"
          onClick={() => setLoading((prev) => !prev)}
          className={loading ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <span>{loading ? 'Skeleton: ON' : 'Test Skeleton Loading'}</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <DataGrid
          rows={rows}
          columns={columns}
          getRowId={(row) => row.id}
          loading={loading}
          selectionMode="multiple"
          renderExpandedRow={(row) => (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs text-kumi-fg-muted">
              <div>
                <span className="font-medium text-kumi-fg">{row.service}</span> · Maintainer:{' '}
                <span className="text-kumi-fg">{row.owner}</span> · Subpath{' '}
                <code className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-kumi-fg">
                  {row.subpath}
                </code>
              </div>
              <span className="font-mono text-[11px]">
                Bundle {row.gzipBytes.toLocaleString()} B · P95 {row.p95Ms}ms
              </span>
            </div>
          )}
          renderSelectionActions={(selected) => (
            <button
              type="button"
              onClick={() =>
                setRows((prev) =>
                  prev.map((row) =>
                    selected.some((item) => item.id === row.id)
                      ? { ...row, status: row.status === 'healthy' ? 'degraded' : 'healthy' }
                      : row
                  )
                )
              }
              className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
            >
              Toggle Health ({selected.length})
            </button>
          )}
          onCellCommit={(targetRow, columnId, nextValue) => {
            setRows((prev) =>
              prev.map((row) => {
                if (row.id !== targetRow.id) return row
                if (columnId === 'service') return { ...row, service: nextValue }
                if (columnId === 'gzipBytes') {
                  const parsed = Number(nextValue)
                  return Number.isFinite(parsed) ? { ...row, gzipBytes: parsed } : row
                }
                if (
                  columnId === 'domain' &&
                  (nextValue === 'shell' ||
                    nextValue === 'viewers' ||
                    nextValue === 'editors' ||
                    nextValue === 'ai')
                ) {
                  return { ...row, domain: nextValue }
                }
                return row
              })
            )
          }}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 5. KanbanBoard (Columns & Narrow-Sidebar Accordion)
 * ========================================================================== */

const KANBAN_COLUMNS: readonly KanbanColumnData[] = [
  { id: 'todo', title: 'To Do', color: '#78716c' },
  { id: 'in_progress', title: 'In Progress', color: '#2563eb', wipLimit: 2 },
  { id: 'review', title: 'Review', color: '#d97706' },
  { id: 'done', title: 'Done', color: '#059669' }
]

const INITIAL_CARDS: readonly KanbanCardData[] = [
  {
    id: 'k1',
    columnId: 'todo',
    identifier: 'KUMI-41',
    title: 'Add keyboard focus tests for WorkbenchRail',
    description: 'Verify roving focus when collapsing sidebar on narrow containers.',
    priority: 'medium',
    assignee: 'Lin',
    tags: [{ id: 't-a11y', label: 'a11y', color: '#2563eb' }],
    dueDate: 'Dec 29'
  },
  {
    id: 'k2',
    columnId: 'todo',
    identifier: 'KUMI-44',
    title: 'Benchmark 10k virtualized rows in LogViewer',
    priority: 'low',
    assignee: 'Alex',
    tags: [{ id: 't-perf', label: 'perf', color: '#64748b' }]
  },
  {
    id: 'k3',
    columnId: 'in_progress',
    identifier: 'KUMI-35',
    title: 'Unify WorkflowToolbar floating orchestration controls',
    description:
      'Connect live Run/Stop, Checklist severity badges, ENV CRUD, and VariableInspector.',
    priority: 'urgent',
    assignee: 'Sam',
    tags: [
      { id: 't-canvas', label: 'canvas', color: '#4f46e5' },
      { id: 't-polish', label: 'polish', color: '#0284c7' }
    ],
    subtasks: { completed: 4, total: 5 },
    commentCount: 6,
    dueDate: 'Dec 25',
    overdue: true
  },
  {
    id: 'k4',
    columnId: 'in_progress',
    identifier: 'KUMI-38',
    title: 'Refine DataGrid floating selection bar bottom clearance',
    priority: 'high',
    assignee: 'Lin',
    tags: [{ id: 't-grid', label: 'data-grid', color: '#d97706' }],
    subtasks: { completed: 2, total: 3 },
    dueDate: 'Dec 27'
  },
  {
    id: 'k5',
    columnId: 'in_progress',
    identifier: 'KUMI-39',
    title: 'Audit dark-mode elevation across all 27 components',
    priority: 'high',
    assignee: 'Maya',
    tags: [{ id: 't-theme', label: 'theme', color: '#7c3aed' }],
    commentCount: 3
  },
  {
    id: 'k6',
    columnId: 'review',
    identifier: 'KUMI-32',
    title: 'Verify CommandPalette bottom scope menu and bottom sheet',
    priority: 'high',
    assignee: 'Alex',
    tags: [{ id: 't-shell', label: 'shell', color: '#0284c7' }],
    commentCount: 4,
    subtasks: { completed: 3, total: 3 }
  },
  {
    id: 'k7',
    columnId: 'review',
    identifier: 'KUMI-34',
    title: 'Convert all loading states to spinner-only accessibility contract',
    priority: 'medium',
    assignee: 'Maya',
    tags: [{ id: 't-a11y-2', label: 'a11y', color: '#059669' }]
  },
  {
    id: 'k8',
    columnId: 'done',
    identifier: 'KUMI-21',
    title: 'Ship SidebarWorkbench collapsible rightPanel',
    priority: 'low',
    assignee: 'Lin',
    tags: [{ id: 't-shell-2', label: 'shell', color: '#059669' }]
  },
  {
    id: 'k9',
    columnId: 'done',
    identifier: 'KUMI-24',
    title: 'Add 4-tier nested light/dark CSS variable cascades',
    priority: 'medium',
    assignee: 'Sam',
    tags: [{ id: 't-tokens', label: 'tokens', color: '#64748b' }]
  }
]

export function KanbanBoardDemo(): ReactNode {
  const [layout, setLayout] = useState<KanbanLayout>('columns')
  const [cards, setCards] = useState<readonly KanbanCardData[]>(INITIAL_CARDS)

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setLayout('columns')}
          className={layout === 'columns' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <Columns3 size={12} />
          <span>layout: columns</span>
        </button>
        <button
          type="button"
          onClick={() => setLayout('accordion')}
          className={layout === 'accordion' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <ListCollapse size={12} />
          <span>layout: accordion (narrow sidebar)</span>
        </button>
      </div>

      <div
        className={`min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface ${
          layout === 'accordion' ? 'mx-auto w-full max-w-sm' : 'w-full'
        }`}
      >
        <KanbanBoard
          layout={layout}
          columns={KANBAN_COLUMNS}
          cards={cards}
          allowCreate
          allowDrag
          allowCollapse
          toolbar={layout === 'columns'}
          searchable={layout === 'columns'}
          onMoveCard={({ cardId, toColumnId, toIndex }) => {
            setCards((prev) => moveKanbanCard(prev, cardId, toColumnId, toIndex).cards)
          }}
          onCreateCard={({ columnId, title }) => {
            setCards((prev) => [
              ...prev,
              {
                id: `k-${Date.now()}`,
                columnId,
                identifier: `KUMI-${prev.length + 45}`,
                title,
                priority: 'medium'
              }
            ])
          }}
          onDeleteCard={(card) => {
            setCards((prev) => prev.filter((c) => c.id !== card.id))
          }}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 6. PropertyInspector
 * ========================================================================== */

const INSPECTOR_SECTIONS: readonly InspectorSection[] = [
  {
    id: 'general',
    title: 'Component Surface',
    fields: [
      { key: 'title', label: 'Title', kind: 'text', defaultValue: 'Release Spec' },
      {
        key: 'variant',
        label: 'Variant',
        kind: 'select',
        defaultValue: 'chrome',
        options: [
          { value: 'chrome', label: 'Chrome' },
          { value: 'underline', label: 'Underline' },
          { value: 'pill', label: 'Pill' }
        ]
      },
      {
        key: 'maxTokens',
        label: 'Max Tokens',
        kind: 'number',
        defaultValue: 2048,
        min: 128,
        max: 32768,
        unit: 'tokens',
        scrub: true
      },
      {
        key: 'opacity',
        label: 'Opacity',
        kind: 'slider',
        defaultValue: 0.92,
        min: 0,
        max: 1,
        step: 0.02
      },
      {
        key: 'accent',
        label: 'Accent',
        kind: 'color',
        defaultValue: '#5b6b82',
        swatches: ['#262522', '#5b6b82', '#0d9488', '#d97706']
      },
      { key: 'resizable', label: 'Resizable', kind: 'boolean', defaultValue: true }
    ]
  },
  {
    id: 'advanced',
    title: 'Variables & Metadata',
    fields: [
      {
        key: 'inputVar',
        label: 'Upstream Variable',
        kind: 'variable',
        defaultValue: 'start.query',
        variables: [
          { key: 'start.query', name: 'query', group: 'Start', valueType: 'string' },
          { key: 'llm.text', name: 'text', group: 'LLM', valueType: 'string' }
        ]
      },
      {
        key: 'prompt',
        label: 'Template',
        kind: 'template',
        defaultValue: 'Inspect {{start.query}} with {{llm.text}}',
        variables: [
          { key: 'start.query', name: 'query', group: 'Start', valueType: 'string' },
          { key: 'llm.text', name: 'text', group: 'LLM', valueType: 'string' }
        ]
      },
      { key: 'tags', label: 'Tags', kind: 'tags', defaultValue: ['react-19', 'esm', 'base-ui'] },
      {
        key: 'headers',
        label: 'Headers',
        kind: 'kv',
        defaultValue: [{ key: 'Accept', value: 'application/json' }]
      }
    ]
  }
]

const INITIAL_INSPECTOR_VALUES: InspectorValues = {
  title: 'Release Spec',
  variant: 'chrome',
  maxTokens: 2048,
  opacity: 0.92,
  accent: '#5b6b82',
  resizable: true,
  inputVar: 'start.query',
  prompt: 'Inspect {{start.query}} with {{llm.text}}',
  tags: ['react-19', 'esm', 'base-ui'],
  headers: [{ key: 'Accept', value: 'application/json' }]
}

export function PropertyInspectorDemo(): ReactNode {
  const [values, setValues] = useState<InspectorValues>(INITIAL_INSPECTOR_VALUES)

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(320px,420px)_1fr]">
      <div className="min-h-0 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <PropertyInspector
          sections={INSPECTOR_SECTIONS}
          values={values}
          onChange={(next) => setValues(next)}
          searchable
          className="h-full border-0"
        />
      </div>

      <div className="flex min-h-0 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4">
        <div className="mb-2 text-xs font-semibold text-kumi-fg">Live Inspector Values</div>
        <pre className="min-h-0 flex-1 overflow-auto rounded-kumi-md border border-kumi-border bg-kumi-bg/65 p-3 font-mono text-xs text-kumi-fg">
          {JSON.stringify(values, null, 2)}
        </pre>
      </div>
    </div>
  )
}
