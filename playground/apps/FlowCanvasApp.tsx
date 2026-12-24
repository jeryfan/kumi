// Route #/canvas: Dify-inspired Workflow Studio combining Canvas, PropertyInspector, VariableInspector, WorkflowRunPanel, WorkflowChecklist & JsonViewer (playground-only).
import { useKumi } from '@jeryfan/kumi'
import {
  Canvas,
  createCanvasController,
  createCanvasRegistry,
  extractTemplateVariables,
  interpolateTemplateVariables,
  resolveUpstreamVariables,
  validateWorkflowGraph,
  VariableInspector,
  WorkflowChecklist,
  WorkflowRunPanel,
  type CanvasEdge,
  type CanvasEdgeStyle,
  type CanvasNode,
  type CanvasNodeCatalogItem,
  type CanvasNodeIssueSummary,
  type WorkflowRunInputField,
  type WorkflowRunRecord,
  type WorkflowRunStep,
  type WorkflowVariableDefinition,
  type WorkflowVariableGroup
} from '@jeryfan/kumi/canvas'
import { Content } from '@jeryfan/kumi/content'
import { PropertyInspector, type InspectorVariableOption } from '@jeryfan/kumi/inspector'
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Code2,
  Database,
  GitBranch,
  Globe,
  Play,
  Send,
  SlidersHorizontal,
  Sparkles,
  Variable,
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
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import {
  applyNodeInspectorValues,
  buildNodeInspectorSections,
  DEFAULT_LLM_SYSTEM_PROMPT,
  DEFAULT_OUTPUT_TEMPLATE,
  DEFAULT_WEBHOOK_PAYLOAD,
  extractNodeInspectorValues,
  getFlowNodeOutputsSchema,
  type FlowCodeData,
  type FlowConditionData,
  type FlowHttpData,
  type FlowKnowledgeData,
  type FlowLlmData,
  type FlowOutputData,
  type FlowTriggerData
} from './flowNodeInspector.js'

interface FlowNodeMap {
  readonly trigger: FlowTriggerData
  readonly knowledge: FlowKnowledgeData
  readonly condition: FlowConditionData
  readonly llm: FlowLlmData
  readonly http: FlowHttpData
  readonly code: FlowCodeData
  readonly output: FlowOutputData
}

const GLOBAL_WORKFLOW_VARIABLES: readonly WorkflowVariableDefinition[] = [
  {
    key: 'sys.user_id',
    name: 'user_id',
    scope: 'sys',
    type: 'string',
    description: 'Authenticated requester identifier',
    value: 'usr_kumi_042'
  },
  {
    key: 'sys.app_env',
    name: 'app_env',
    scope: 'sys',
    type: 'string',
    description: 'Active deployment environment',
    value: 'production'
  },
  {
    key: 'env.escalation_channel',
    name: 'escalation_channel',
    scope: 'env',
    type: 'string',
    description: 'Pager / Slack escalation channel',
    value: '#support-tier2'
  },
  {
    key: 'env.confidence_floor',
    name: 'confidence_floor',
    scope: 'env',
    type: 'number',
    description: 'Minimum retrieval confidence to auto-answer',
    value: 0.8
  }
]

const INITIAL_RUNTIME_VALUES: Readonly<Record<string, unknown>> = {
  'sys.user_id': 'usr_kumi_042',
  'sys.app_env': 'production',
  'env.escalation_channel': '#support-tier2',
  'env.confidence_floor': 0.8,
  'node-start.user_query': 'How does Kumi isolate dark-mode portals across nested scopes?',
  'node-start.locale': 'en',
  'node-knowledge.chunks': [
    {
      doc: 'docs/architecture/styling-and-theming.md',
      score: 0.94,
      excerpt: 'Nested KumiProvider overrides mount an isolated [data-kumi-portal-host].'
    },
    {
      doc: 'src/adapters/Portal.tsx',
      score: 0.89,
      excerpt: 'Deferred ref mounting waits for useLayoutEffect so popups never flash on body.'
    }
  ],
  'node-knowledge.confidence': 0.94,
  'node-knowledge.top_source': 'docs/architecture/styling-and-theming.md',
  'node-router.branch': 'technical',
  'node-router.matched': true,
  'node-llm.answer':
    'KumiProvider mounts a zero-footprint [data-kumi-portal-host] whenever a subtree overrides theme or density, and L1 adapters defer ref targets until useLayoutEffect.',
  'node-llm.citations': ['docs/architecture/styling-and-theming.md', 'src/adapters/Portal.tsx']
}

const WORKFLOW_INPUT_FIELDS: readonly WorkflowRunInputField[] = [
  {
    name: 'user_query',
    label: 'user_query',
    type: 'textarea',
    required: true,
    placeholder: 'Ask a technical support question…',
    defaultValue: 'How does Kumi isolate dark-mode portals across nested scopes?'
  },
  {
    name: 'locale',
    label: 'locale',
    type: 'select',
    defaultValue: 'en',
    options: [
      { value: 'en', label: 'English (en)' },
      { value: 'zh-CN', label: 'Chinese (zh-CN)' },
      { value: 'ja', label: 'Japanese (ja)' }
    ]
  },
  {
    name: 'simulate_low_confidence',
    label: 'Simulate low retrieval confidence (< 0.80)',
    type: 'boolean',
    description: 'Forces Intent Router down the Ticket Escalation webhook branch.',
    defaultValue: false
  }
]

function createFlowRegistry() {
  return createCanvasRegistry<FlowNodeMap>()
    .register({
      type: 'trigger',
      label: 'Start',
      description: 'Define workflow input variables',
      category: 'Entry',
      tone: 'accent',
      icon: <Sparkles size={14} />,
      defaultWidth: 232,
      inputs: [],
      outputs: [{ id: 'out', label: 'Payload', dataType: 'any' }],
      createData: () => ({ triggerType: 'Chat Input', fields: ['user_query', 'locale'] }),
      render: ({ node }) => (
        <div className="space-y-1.5 text-[11.5px]">
          <div className="flex items-center justify-between text-kumi-fg-muted">
            <span>Source</span>
            <span className="font-medium text-kumi-fg">{node.data.triggerType}</span>
          </div>
          <div className="flex flex-wrap gap-1 pt-0.5">
            {node.data.fields.map((field) => (
              <span
                key={field}
                className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted"
              >
                {field}
              </span>
            ))}
          </div>
        </div>
      )
    })
    .register({
      type: 'knowledge',
      label: 'Knowledge Retrieval',
      description: 'Search vector index for grounded chunks',
      category: 'Retrieval',
      tone: 'info',
      icon: <Database size={14} />,
      defaultWidth: 248,
      inputs: [{ id: 'in', label: 'Query', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Chunks', dataType: 'any' }],
      createData: () => ({
        queryVariable: 'node-start.user_query',
        dataset: 'kumi-docs-v2',
        topK: 5,
        threshold: 0.78
      }),
      render: ({ node }) => (
        <div className="space-y-1.5 text-[11.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-kumi-fg-muted">Index</span>
            <span className="truncate font-mono text-[11px] font-medium text-kumi-fg">
              {node.data.dataset}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
            <div className="rounded-kumi-sm bg-kumi-surface-subtle px-2 py-1">
              <div className="text-[10px] text-kumi-fg-muted">Top-K</div>
              <div className="font-mono text-[11px] font-semibold text-kumi-fg">
                {node.data.topK}
              </div>
            </div>
            <div className="rounded-kumi-sm bg-kumi-surface-subtle px-2 py-1">
              <div className="text-[10px] text-kumi-fg-muted">Min score</div>
              <div className="font-mono text-[11px] font-semibold text-kumi-fg">
                {node.data.threshold.toFixed(2)}
              </div>
            </div>
          </div>
        </div>
      )
    })
    .register({
      type: 'condition',
      label: 'IF / ELSE Router',
      description: 'Branch execution by score or condition',
      category: 'Logic',
      tone: 'warning',
      icon: <GitBranch size={14} />,
      defaultWidth: 248,
      inputs: [{ id: 'in', label: 'Context', dataType: 'any' }],
      outputs: [
        { id: 'technical', label: 'Technical', dataType: 'any' },
        { id: 'escalate', label: 'Escalate', dataType: 'any' }
      ],
      createData: () => ({
        scoreVariable: 'node-knowledge.confidence',
        expression: 'confidence >= 0.80',
        branches: ['Technical', 'Escalate']
      }),
      render: ({ node }) => (
        <div className="space-y-1.5">
          <div className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle/80 px-2 py-1.5 font-mono text-[11px] text-kumi-fg">
            {node.data.expression}
          </div>
          {node.data.branches.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {node.data.branches.map((branch) => (
                <span
                  key={branch}
                  className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted"
                >
                  {branch}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      )
    })
    .register({
      type: 'llm',
      label: 'LLM Reasoner',
      description: 'Synthesize responses with prompt templates',
      category: 'Model',
      tone: 'accent',
      icon: <Bot size={14} />,
      defaultWidth: 266,
      resizable: true,
      inputs: [{ id: 'in', label: 'Prompt', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Response', dataType: 'any' }],
      createData: () => ({
        model: 'claude-sonnet-4',
        temperature: 0.2,
        systemPrompt: DEFAULT_LLM_SYSTEM_PROMPT
      }),
      render: ({ node }) => (
        <div className="space-y-1.5 text-[11.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-kumi-fg">
              {node.data.model}
            </span>
            <span className="font-mono text-[10.5px] text-kumi-fg-muted">
              T={node.data.temperature.toFixed(1)}
            </span>
          </div>
          <p className="m-0 line-clamp-2 font-mono text-[10.5px] leading-snug text-kumi-fg-muted">
            {node.data.systemPrompt}
          </p>
        </div>
      )
    })
    .register({
      type: 'http',
      label: 'HTTP Webhook',
      description: 'Call external APIs or ticketing hooks',
      category: 'Integration',
      tone: 'success',
      icon: <Globe size={14} />,
      defaultWidth: 256,
      inputs: [{ id: 'in', label: 'Ticket', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Receipt', dataType: 'any' }],
      createData: () => ({
        method: 'POST',
        endpoint: '/v1/tickets/escalate',
        timeoutMs: 4000,
        payloadTemplate: DEFAULT_WEBHOOK_PAYLOAD
      }),
      render: ({ node }) => (
        <div className="space-y-1 text-[11.5px]">
          <div className="flex items-center gap-1.5">
            <span className="rounded-kumi-sm bg-kumi-success/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-kumi-success">
              {node.data.method}
            </span>
            <span className="truncate font-mono text-[11px] text-kumi-fg">
              {node.data.endpoint}
            </span>
          </div>
          <div className="text-[10.5px] text-kumi-fg-muted">Timeout {node.data.timeoutMs}ms</div>
        </div>
      )
    })
    .register({
      type: 'code',
      label: 'Code Transform',
      description: 'Run sandboxed TypeScript or Python logic',
      category: 'Logic',
      tone: 'info',
      icon: <Code2 size={14} />,
      defaultWidth: 242,
      inputs: [{ id: 'in', label: 'Input', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Output', dataType: 'any' }],
      createData: () => ({
        runtime: 'TypeScript',
        summary: 'Normalize citations and redact PII',
        expressionTemplate: 'return normalize({{node-start.user_query}})'
      }),
      render: ({ node }) => (
        <div className="space-y-1 text-[11.5px]">
          <span className="inline-block rounded-kumi-sm bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
            {node.data.runtime}
          </span>
          <p className="m-0 text-[11px] text-kumi-fg-muted">{node.data.summary}</p>
        </div>
      )
    })
    .register({
      type: 'output',
      label: 'Reply Output',
      description: 'Return final answer variables to caller',
      category: 'Delivery',
      tone: 'success',
      icon: <Send size={14} />,
      defaultWidth: 232,
      inputs: [{ id: 'in', label: 'Answer', dataType: 'any' }],
      outputs: [],
      createData: () => ({
        format: 'Markdown Stream',
        stream: true,
        responseTemplate: DEFAULT_OUTPUT_TEMPLATE
      }),
      render: ({ node }) => (
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="text-kumi-fg-muted">{node.data.format}</span>
          <span className="rounded-full bg-kumi-success/14 px-2 py-0.5 text-[10px] font-semibold text-kumi-success">
            {node.data.stream ? 'Stream' : 'JSON'}
          </span>
        </div>
      )
    })
}

function createInitialFlowNodes(): readonly CanvasNode[] {
  return [
    {
      id: 'node-start',
      type: 'trigger',
      title: 'Start',
      subtitle: 'Entry',
      position: { x: 40, y: 170 },
      width: 224,
      tone: 'accent',
      icon: <Sparkles size={14} />,
      inputs: [],
      outputs: [{ id: 'out', label: 'Payload', dataType: 'any' }],
      data: {
        triggerType: 'Chat Input',
        fields: ['user_query', 'locale']
      } satisfies FlowTriggerData
    },
    {
      id: 'node-knowledge',
      type: 'knowledge',
      title: 'Knowledge Base',
      subtitle: 'Retrieval',
      position: { x: 344, y: 158 },
      width: 244,
      tone: 'info',
      icon: <Database size={14} />,
      inputs: [{ id: 'in', label: 'Query', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Chunks', dataType: 'any' }],
      data: {
        queryVariable: 'node-start.user_query',
        dataset: 'kumi-docs-v2',
        topK: 5,
        threshold: 0.78
      } satisfies FlowKnowledgeData
    },
    {
      id: 'node-router',
      type: 'condition',
      title: 'Intent Router',
      subtitle: 'Logic',
      position: { x: 672, y: 156 },
      width: 246,
      tone: 'warning',
      icon: <GitBranch size={14} />,
      inputs: [{ id: 'in', label: 'Context', dataType: 'any' }],
      outputs: [
        { id: 'technical', label: 'Technical', dataType: 'any' },
        { id: 'escalate', label: 'Escalate', dataType: 'any' }
      ],
      data: {
        scoreVariable: 'node-knowledge.confidence',
        expression: 'confidence >= 0.80',
        branches: ['Technical', 'Escalate']
      } satisfies FlowConditionData
    },
    {
      id: 'node-llm',
      type: 'llm',
      title: 'LLM Synthesizer',
      subtitle: 'Model',
      position: { x: 1006, y: 54 },
      width: 266,
      resizable: true,
      tone: 'accent',
      icon: <Bot size={14} />,
      inputs: [{ id: 'in', label: 'Prompt', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Response', dataType: 'any' }],
      data: {
        model: 'claude-sonnet-4',
        temperature: 0.2,
        systemPrompt: DEFAULT_LLM_SYSTEM_PROMPT
      } satisfies FlowLlmData
    },
    {
      id: 'node-webhook',
      type: 'http',
      title: 'Ticket Escalation',
      subtitle: 'Integration',
      position: { x: 1006, y: 266 },
      width: 266,
      tone: 'success',
      icon: <Globe size={14} />,
      inputs: [{ id: 'in', label: 'Ticket', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Receipt', dataType: 'any' }],
      data: {
        method: 'POST',
        endpoint: '/v1/tickets/escalate',
        timeoutMs: 4000,
        payloadTemplate: DEFAULT_WEBHOOK_PAYLOAD
      } satisfies FlowHttpData
    },
    {
      id: 'node-output',
      type: 'output',
      title: 'Reply Output',
      subtitle: 'Delivery',
      position: { x: 1364, y: 162 },
      width: 226,
      tone: 'success',
      icon: <Send size={14} />,
      inputs: [{ id: 'in', label: 'Answer', dataType: 'any' }],
      outputs: [],
      data: {
        format: 'Markdown Stream',
        stream: true,
        responseTemplate: DEFAULT_OUTPUT_TEMPLATE
      } satisfies FlowOutputData
    },
    {
      id: 'note-triage',
      type: 'kumi-note',
      variant: 'note',
      noteColor: 'amber',
      title: 'Triage Policy',
      position: { x: 344, y: 346 },
      width: 244,
      height: 112,
      resizable: true,
      collapsible: false,
      inputs: [],
      outputs: [],
      data: {
        text: 'Confidence >= 0.80 routes straight to LLM Synthesizer. Mock node-knowledge.confidence < 0.80 in Variables to verify escalation.'
      }
    }
  ]
}

function createInitialFlowEdges(): readonly CanvasEdge[] {
  return [
    {
      id: 'edge-start-kb',
      source: 'node-start',
      sourcePort: 'out',
      target: 'node-knowledge',
      targetPort: 'in'
    },
    {
      id: 'edge-kb-router',
      source: 'node-knowledge',
      sourcePort: 'out',
      target: 'node-router',
      targetPort: 'in'
    },
    {
      id: 'edge-router-llm',
      source: 'node-router',
      sourcePort: 'technical',
      target: 'node-llm',
      targetPort: 'in',
      label: 'score >= 0.80'
    },
    {
      id: 'edge-router-webhook',
      source: 'node-router',
      sourcePort: 'escalate',
      target: 'node-webhook',
      targetPort: 'in',
      label: 'fallback'
    },
    {
      id: 'edge-llm-output',
      source: 'node-llm',
      sourcePort: 'out',
      target: 'node-output',
      targetPort: 'in'
    },
    {
      id: 'edge-webhook-output',
      source: 'node-webhook',
      sourcePort: 'out',
      target: 'node-output',
      targetPort: 'in'
    }
  ]
}

type RightDrawerMode = 'closed' | 'inspector' | 'run' | 'checklist'

function renderJsonPayload(payload: unknown): ReactNode {
  if (typeof payload === 'object' && payload !== null) {
    return (
      <JsonViewer
        value={payload}
        toolbar={false}
        defaultExpandDepth={2}
        className="max-h-52 border-0"
      />
    )
  }
  return (
    <pre className="m-0 overflow-auto bg-kumi-surface-subtle p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-kumi-fg">
      <code>{typeof payload === 'string' ? payload : String(payload ?? '')}</code>
    </pre>
  )
}

function readStringField(data: unknown, key: string): string | undefined {
  if (typeof data !== 'object' || data === null || !(key in data)) return undefined
  // Why: Runtime guard above confirms data is a non-null object containing key.
  const value = (data as Record<string, unknown>)[key]
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function collectTemplateVarsFromUnknown(value: unknown, out: Set<string>): void {
  if (typeof value === 'string') {
    for (const key of extractTemplateVariables(value)) {
      out.add(key)
    }
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectTemplateVarsFromUnknown(item, out)
    }
    return
  }
  if (typeof value === 'object' && value !== null) {
    for (const fieldValue of Object.values(value)) {
      collectTemplateVarsFromUnknown(fieldValue, out)
    }
  }
}

function extractFlowVariableRefs(node: CanvasNode): readonly string[] {
  const refs = new Set<string>()
  collectTemplateVarsFromUnknown(node.data, refs)
  if (node.type === 'knowledge') {
    const bound = readStringField(node.data, 'queryVariable')
    if (bound) refs.add(bound)
  } else if (node.type === 'condition') {
    const bound = readStringField(node.data, 'scoreVariable')
    if (bound) refs.add(bound)
  }
  return Array.from(refs)
}

function executeNodeSimulation(
  node: CanvasNode,
  varValues: Readonly<Record<string, unknown>>
): {
  readonly durationMs: number
  readonly tokens?: number
  readonly inputs: Readonly<Record<string, unknown>>
  readonly processData?: Readonly<Record<string, unknown>>
  readonly outputs: Readonly<Record<string, unknown>>
  readonly variablePatch: Readonly<Record<string, unknown>>
  readonly branchPort?: string
} {
  const defaultQuery = String(varValues['node-start.user_query'] ?? 'How does Kumi scope portals?')
  const locale = String(varValues['node-start.locale'] ?? 'en')
  const defaultConfidenceRaw = Number(varValues['node-knowledge.confidence'] ?? 0.94)
  const defaultConfidence = Number.isFinite(defaultConfidenceRaw) ? defaultConfidenceRaw : 0.94
  const floorRaw = Number(varValues['env.confidence_floor'] ?? 0.8)
  const floor = Number.isFinite(floorRaw) ? floorRaw : 0.8

  switch (node.type) {
    case 'trigger':
      return {
        durationMs: 18,
        inputs: { user_query: defaultQuery, locale },
        outputs: { user_query: defaultQuery, locale },
        variablePatch: {
          [`${node.id}.user_query`]: defaultQuery,
          [`${node.id}.locale`]: locale
        }
      }
    case 'knowledge': {
      // Why: Registry guarantees knowledge nodes hold FlowKnowledgeData.
      const data = node.data as FlowKnowledgeData
      const boundQuery =
        data.queryVariable && Object.hasOwn(varValues, data.queryVariable)
          ? String(varValues[data.queryVariable] ?? defaultQuery)
          : defaultQuery
      const chunks = [
        {
          doc: 'docs/architecture/styling-and-theming.md',
          score: defaultConfidence,
          excerpt: `Matched for "${boundQuery.slice(0, 48)}" in ${data.dataset}`
        },
        {
          doc: 'src/adapters/Portal.tsx',
          score: Number(Math.max(0.42, defaultConfidence - 0.05).toFixed(2)),
          excerpt: 'Portal targets resolve through resolveAdapterPortalTarget + useLayoutEffect.'
        }
      ]
      return {
        durationMs: 124,
        inputs: { query: boundQuery, dataset: data.dataset, topK: data.topK },
        processData: { threshold: data.threshold, matchedCount: chunks.length },
        outputs: {
          chunks,
          confidence: defaultConfidence,
          top_source: 'docs/architecture/styling-and-theming.md'
        },
        variablePatch: {
          [`${node.id}.chunks`]: chunks,
          [`${node.id}.confidence`]: defaultConfidence,
          [`${node.id}.top_source`]: 'docs/architecture/styling-and-theming.md'
        }
      }
    }
    case 'condition': {
      // Why: Registry guarantees condition nodes hold FlowConditionData.
      const data = node.data as FlowConditionData
      const rawBoundScore =
        data.scoreVariable && Object.hasOwn(varValues, data.scoreVariable)
          ? Number(varValues[data.scoreVariable])
          : defaultConfidence
      const score = Number.isFinite(rawBoundScore) ? rawBoundScore : defaultConfidence
      const matched = score >= floor
      const branch = matched ? 'technical' : 'escalate'
      return {
        durationMs: 32,
        inputs: { confidence: score, floor, scoreVariable: data.scoreVariable },
        processData: { expression: `confidence (${score.toFixed(2)}) >= ${floor.toFixed(2)}` },
        outputs: { branch, matched },
        branchPort: branch,
        variablePatch: {
          [`${node.id}.branch`]: branch,
          [`${node.id}.matched`]: matched
        }
      }
    }
    case 'llm': {
      // Why: Registry guarantees llm nodes hold FlowLlmData.
      const data = node.data as FlowLlmData
      const renderedPrompt = interpolateTemplateVariables(data.systemPrompt, varValues)
      const answer =
        `[${data.model} · ${locale}] Grounded answer for "${defaultQuery}": ` +
        'Each KumiProvider visual override mounts an isolated [data-kumi-portal-host] so popups inherit the exact subtree theme and never flash on document.body.'
      const citations = ['docs/architecture/styling-and-theming.md', 'src/adapters/Portal.tsx']
      return {
        durationMs: 368,
        tokens: 214,
        inputs: { model: data.model, temperature: data.temperature },
        processData: { renderedPrompt },
        outputs: { answer, citations },
        variablePatch: {
          [`${node.id}.answer`]: answer,
          [`${node.id}.citations`]: citations
        }
      }
    }
    case 'http': {
      // Why: Registry guarantees http nodes hold FlowHttpData.
      const data = node.data as FlowHttpData
      const renderedBody = interpolateTemplateVariables(data.payloadTemplate, varValues)
      const ticketId = `TKT-${String(Math.round(defaultConfidence * 1000)).padStart(4, '0')}`
      return {
        durationMs: 186,
        inputs: { method: data.method, endpoint: data.endpoint, timeoutMs: data.timeoutMs },
        processData: { body: renderedBody },
        outputs: { ticket_id: ticketId, status_code: 201 },
        variablePatch: {
          [`${node.id}.ticket_id`]: ticketId,
          [`${node.id}.status_code`]: 201
        }
      }
    }
    case 'code': {
      // Why: Registry guarantees code nodes hold FlowCodeData.
      const data = node.data as FlowCodeData
      const rendered = interpolateTemplateVariables(data.expressionTemplate, varValues)
      const transformed = { runtime: data.runtime, ok: true, preview: rendered.slice(0, 80) }
      return {
        durationMs: 44,
        inputs: { runtime: data.runtime },
        processData: { script: rendered },
        outputs: { transformed },
        variablePatch: { [`${node.id}.transformed`]: transformed }
      }
    }
    default: {
      const rawTemplate = readStringField(node.data, 'responseTemplate') ?? DEFAULT_OUTPUT_TEMPLATE
      const fallbackReply = varValues['node-webhook.ticket_id']
        ? `Escalated to support queue (${String(varValues['node-webhook.ticket_id'])}).`
        : interpolateTemplateVariables(rawTemplate, varValues)
      const reply =
        varValues['node-router.branch'] === 'escalate'
          ? `Escalated to ${String(varValues['env.escalation_channel'] ?? '#support-tier2')} · Ticket ${String(varValues['node-webhook.ticket_id'] ?? 'TKT-0640')}`
          : fallbackReply
      return {
        durationMs: 28,
        inputs: { template: rawTemplate },
        outputs: { reply },
        variablePatch: { [`${node.id}.reply`]: reply }
      }
    }
  }
}

interface PlannedStep {
  readonly node: CanvasNode
  readonly incomingEdgeId?: string
  readonly result: ReturnType<typeof executeNodeSimulation>
}

function buildDynamicExecutionPlan(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  initialVars: Readonly<Record<string, unknown>>,
  overriddenKeys: ReadonlySet<string>
): {
  readonly steps: readonly PlannedStep[]
  readonly skippedNodeIds: readonly string[]
} {
  const executableNodes = nodes.filter((n) => n.variant !== 'note')
  const nodeMap = new Map(executableNodes.map((n) => [n.id, n]))
  const workingVars: Record<string, unknown> = { ...initialVars }

  const entries = executableNodes.filter((n) => n.type === 'trigger')
  const startNodes =
    entries.length > 0
      ? entries
      : executableNodes.filter((n) => !edges.some((e) => e.target === n.id))

  const queue: Array<{ readonly nodeId: string; readonly edgeId?: string }> = startNodes.map(
    (n) => ({ nodeId: n.id })
  )
  const visited = new Set<string>()
  const steps: PlannedStep[] = []

  while (queue.length > 0) {
    const next = queue.shift()
    if (!next || visited.has(next.nodeId)) continue
    const node = nodeMap.get(next.nodeId)
    if (!node) continue
    visited.add(node.id)

    const result = executeNodeSimulation(node, workingVars)
    for (const [k, v] of Object.entries(result.variablePatch)) {
      if (!overriddenKeys.has(k)) {
        workingVars[k] = v
      }
    }
    steps.push({ node, incomingEdgeId: next.edgeId, result })

    const outgoing = edges.filter((e) => e.source === node.id)
    const matchedEdges =
      node.type === 'condition' && result.branchPort
        ? outgoing.filter((e) => e.sourcePort === result.branchPort)
        : outgoing
    const edgesToFollow = matchedEdges.length > 0 ? matchedEdges : outgoing.slice(0, 1)
    for (const edge of edgesToFollow) {
      if (!visited.has(edge.target)) {
        queue.push({ nodeId: edge.target, edgeId: edge.id })
      }
    }
  }

  const skippedNodeIds = executableNodes.filter((n) => !visited.has(n.id)).map((n) => n.id)
  return { steps, skippedNodeIds }
}

export function FlowCanvasApp(): ReactNode {
  const { dir } = useKumi()
  const [registry] = useState(() => createFlowRegistry())
  const catalog = useMemo<readonly CanvasNodeCatalogItem[]>(() => registry.list(), [registry])
  const [controller] = useState(() =>
    createCanvasController({
      initialNodes: createInitialFlowNodes(),
      initialEdges: createInitialFlowEdges(),
      registry
    })
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )

  const canvasWrapRef = useRef<HTMLDivElement | null>(null)
  const [edgeStyle, setEdgeStyle] = useState<CanvasEdgeStyle>('bezier')
  const [rightDrawer, setRightDrawer] = useState<RightDrawerMode>('inspector')
  const [nodeDrawerTab, setNodeDrawerTab] = useState<'settings' | 'last-run'>('settings')
  const [inspectorCollapsed, setInspectorCollapsed] = useState<readonly string[]>(['geometry'])
  const [varsOpen, setVarsOpen] = useState(false)
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<readonly string[]>([])

  const [runtimeValues, setRuntimeValues] = useState<Record<string, unknown>>(() => ({
    ...INITIAL_RUNTIME_VALUES
  }))
  const [overriddenKeys, setOverriddenKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [workflowRun, setWorkflowRun] = useState<WorkflowRunRecord | null>(null)
  const [nodeLastRuns, setNodeLastRuns] = useState<Readonly<Record<string, WorkflowRunRecord>>>({})

  const runtimeValuesRef = useRef(runtimeValues)
  runtimeValuesRef.current = runtimeValues
  const overriddenKeysRef = useRef(overriddenKeys)
  overriddenKeysRef.current = overriddenKeys
  const workflowTimersRef = useRef<number[]>([])
  const stepTimersRef = useRef<Map<string, number>>(new Map())
  const highlightTimerRef = useRef<number | null>(null)

  const clearWorkflowTimers = useCallback(() => {
    for (const timer of workflowTimersRef.current) {
      window.clearTimeout(timer)
    }
    workflowTimersRef.current = []
  }, [])

  const clearStepTimer = useCallback((nodeId?: string) => {
    if (nodeId) {
      const existing = stepTimersRef.current.get(nodeId)
      if (existing !== undefined) {
        window.clearTimeout(existing)
        stepTimersRef.current.delete(nodeId)
      }
      return
    }
    for (const timer of stepTimersRef.current.values()) {
      window.clearTimeout(timer)
    }
    stepTimersRef.current.clear()
  }, [])

  useEffect(
    () => () => {
      clearWorkflowTimers()
      clearStepTimer()
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
      }
    },
    [clearWorkflowTimers, clearStepTimer]
  )

  // Default-select LLM Synthesizer on mount so the inspector immediately demonstrates {{var}} template editing.
  useEffect(() => {
    if (controller.getSnapshot().selectedNodeIds.length === 0) {
      controller.selectNodes(['node-llm'], 'replace')
    }
  }, [controller])

  const selectedNode = useMemo(() => {
    const id = snapshot.selectedNodeIds[0]
    if (!id) return null
    return snapshot.nodes.find((n) => n.id === id) ?? null
  }, [snapshot.nodes, snapshot.selectedNodeIds])

  const selectedNodeId = selectedNode?.id ?? null
  const selectedNodeType = selectedNode?.type ?? null

  useEffect(() => {
    return () => {
      controller.commitTransaction()
    }
  }, [rightDrawer, selectedNodeId, controller])

  // Real-time Dify-style Pre-flight Checklist validation across the live DAG (templates + variable picker bindings).
  const validationIssues = useMemo(
    () =>
      validateWorkflowGraph({
        nodes: snapshot.nodes,
        edges: snapshot.edges,
        entryNodeTypes: ['trigger'],
        terminalNodeTypes: ['output'],
        globalVariables: GLOBAL_WORKFLOW_VARIABLES,
        getNodeOutputs: getFlowNodeOutputsSchema,
        extractVariableRefs: extractFlowVariableRefs,
        rules: [
          ({ nodes }) =>
            nodes
              .filter(
                (n) =>
                  n.type === 'http' &&
                  readStringField(n.data, 'endpoint') !== undefined &&
                  !readStringField(n.data, 'endpoint')?.startsWith('/')
              )
              .map((n) => ({
                id: `http-endpoint:${n.id}`,
                severity: 'error' as const,
                nodeId: n.id,
                nodeTitle: n.title,
                message: 'Webhook endpoint path must start with "/".',
                hint: 'Update Endpoint in the node inspector.'
              }))
        ]
      }),
    [snapshot.nodes, snapshot.edges]
  )

  const issueCountByNodeId = useMemo(() => {
    const summary: Record<string, CanvasNodeIssueSummary> = {}
    for (const issue of validationIssues) {
      if (!issue.nodeId) continue
      const prev = summary[issue.nodeId] ?? { errors: 0, warnings: 0 }
      summary[issue.nodeId] = {
        errors: prev.errors + (issue.severity === 'error' ? 1 : 0),
        warnings: prev.warnings + (issue.severity === 'warning' ? 1 : 0)
      }
    }
    return summary
  }, [validationIssues])

  const errorIssueCount = useMemo(
    () => validationIssues.filter((i) => i.severity === 'error').length,
    [validationIssues]
  )

  // Reachable upstream variables for the currently selected node -> fed into PropertyInspector variable/template fields.
  const selectedUpstreamOptions = useMemo<readonly InspectorVariableOption[]>(() => {
    if (!selectedNodeId) return []
    const groups = resolveUpstreamVariables({
      nodeId: selectedNodeId,
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      globalVariables: GLOBAL_WORKFLOW_VARIABLES,
      getNodeOutputs: getFlowNodeOutputsSchema,
      runtimeValues,
      overriddenKeys
    })
    return groups.flatMap((group) =>
      group.variables.map((v) => ({
        key: v.key,
        name: v.name,
        group: group.title,
        valueType: v.type,
        description: v.description
      }))
    )
  }, [selectedNodeId, snapshot.nodes, snapshot.edges, runtimeValues, overriddenKeys])

  const inspectorSections = useMemo(
    () =>
      selectedNodeId && selectedNodeType && selectedNode?.variant !== 'note'
        ? buildNodeInspectorSections(selectedNodeId, selectedNodeType, selectedUpstreamOptions)
        : [],
    [selectedNodeId, selectedNodeType, selectedNode?.variant, selectedUpstreamOptions]
  )

  const inspectorValues = useMemo(
    () => (selectedNode ? extractNodeInspectorValues(selectedNode) : {}),
    [selectedNode]
  )

  // All workflow variables grouped for the dockable VariableInspector.
  const variableInspectorGroups = useMemo<readonly WorkflowVariableGroup[]>(() => {
    const groups: WorkflowVariableGroup[] = []
    for (const scope of ['sys', 'env'] as const) {
      const vars = GLOBAL_WORKFLOW_VARIABLES.filter((v) => v.scope === scope).map((v) => ({
        ...v,
        value: Object.hasOwn(runtimeValues, v.key) ? runtimeValues[v.key] : v.value,
        overridden: overriddenKeys.has(v.key)
      }))
      if (vars.length > 0) {
        groups.push({
          id: `scope:${scope}`,
          title: scope === 'sys' ? 'System' : 'Environment',
          scope,
          variables: vars
        })
      }
    }

    for (const node of snapshot.nodes) {
      if (node.variant === 'note') continue
      const schema = getFlowNodeOutputsSchema(node)
      if (schema.length === 0) continue
      groups.push({
        id: `node:${node.id}`,
        title: node.title,
        scope: 'node',
        nodeId: node.id,
        nodeStatus: node.status,
        icon: node.icon,
        variables: schema.map((out) => {
          const key = `${node.id}.${out.name}`
          return {
            key,
            name: out.name,
            label: out.label ?? out.name,
            type: out.type,
            scope: 'node',
            nodeId: node.id,
            nodeTitle: node.title,
            description: out.description,
            value: runtimeValues[key],
            overridden: overriddenKeys.has(key)
          }
        })
      })
    }
    return groups
  }, [snapshot.nodes, runtimeValues, overriddenKeys])

  const focusAndFlashNode = useCallback(
    (nodeId: string, openInspector = false) => {
      controller.selectNodes([nodeId], 'replace')
      const wrap = canvasWrapRef.current
      if (wrap && wrap.clientWidth > 0 && wrap.clientHeight > 0) {
        controller.focusNode(nodeId, { width: wrap.clientWidth, height: wrap.clientHeight })
      }
      if (openInspector) {
        setRightDrawer('inspector')
        setNodeDrawerTab('settings')
      }
      setHighlightedNodeIds([nodeId])
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
      }
      highlightTimerRef.current = window.setTimeout(() => {
        highlightTimerRef.current = null
        setHighlightedNodeIds([])
      }, 1800)
    },
    [controller]
  )

  const resetCanvasRunVisuals = useCallback(() => {
    const snap = controller.getSnapshot()
    for (const node of snap.nodes) {
      controller.setNodeStatus(node.id, 'idle', { statusText: undefined, durationMs: undefined })
    }
    for (const edge of snap.edges) {
      controller.updateEdge(edge.id, { status: 'idle', animated: false })
    }
  }, [controller])

  // Single-step node execution (isolated timer per node so workflow runs are never clobbered).
  const handleRunSingleNode = useCallback(
    (node: CanvasNode, inputOverrides?: Record<string, unknown>) => {
      if (node.variant === 'note') return
      clearStepTimer(node.id)
      controller.selectNodes([node.id], 'replace')
      setRightDrawer('inspector')
      setNodeDrawerTab('last-run')

      const runId = `step-run-${Date.now()}`
      const workingVars: Record<string, unknown> = {
        ...runtimeValuesRef.current,
        ...inputOverrides
      }

      controller.setNodeStatus(node.id, 'running', {
        statusText: 'Running',
        durationMs: undefined
      })

      const runningRecord: WorkflowRunRecord = {
        id: runId,
        mode: 'single-step',
        status: 'running',
        targetNodeId: node.id,
        targetNodeTitle: node.title,
        inputs: inputOverrides ?? {},
        steps: [
          {
            id: `${runId}-${node.id}`,
            nodeId: node.id,
            title: node.title,
            nodeType: node.type,
            icon: node.icon,
            status: 'running',
            inputs: inputOverrides
          }
        ]
      }
      setNodeLastRuns((prev) => ({ ...prev, [node.id]: runningRecord }))

      const timer = window.setTimeout(() => {
        stepTimersRef.current.delete(node.id)
        const result = executeNodeSimulation(node, workingVars)
        controller.setNodeStatus(node.id, 'success', {
          statusText: 'Succeeded',
          durationMs: result.durationMs
        })

        // Persist node outputs into runtime variable inspector unless user explicitly mocked that key.
        setRuntimeValues((prev) => {
          const next = { ...prev }
          for (const [k, v] of Object.entries(result.variablePatch)) {
            if (!overriddenKeysRef.current.has(k)) {
              next[k] = v
            }
          }
          return next
        })

        const finishedRecord: WorkflowRunRecord = {
          id: runId,
          mode: 'single-step',
          status: 'success',
          targetNodeId: node.id,
          targetNodeTitle: node.title,
          durationMs: result.durationMs,
          totalTokens: result.tokens,
          inputs: result.inputs,
          outputs: result.outputs,
          steps: [
            {
              id: `${runId}-${node.id}`,
              nodeId: node.id,
              title: node.title,
              nodeType: node.type,
              icon: node.icon,
              status: 'success',
              durationMs: result.durationMs,
              tokens: result.tokens,
              inputs: result.inputs,
              processData: result.processData,
              outputs: result.outputs
            }
          ]
        }
        setNodeLastRuns((prev) => ({ ...prev, [node.id]: finishedRecord }))
      }, 280)

      stepTimersRef.current.set(node.id, timer)
    },
    [clearStepTimer, controller]
  )

  const handleStopSingleNode = useCallback(
    (nodeId: string) => {
      clearStepTimer(nodeId)
      controller.setNodeStatus(nodeId, 'idle', { statusText: undefined, durationMs: undefined })
      setNodeLastRuns((prev) => {
        const existing = prev[nodeId]
        if (!existing) return prev
        return { ...prev, [nodeId]: { ...existing, status: 'aborted' } }
      })
    },
    [clearStepTimer, controller]
  )

  // Full Workflow Test Run dynamically traversing live graph edges & respecting user mocks.
  const handleStartWorkflowRun = useCallback(
    (formInputs: Record<string, unknown>) => {
      clearWorkflowTimers()
      resetCanvasRunVisuals()

      const runId = `wf-run-${Date.now()}`
      const snap = controller.getSnapshot()

      const workingVars: Record<string, unknown> = { ...runtimeValuesRef.current }
      if (typeof formInputs.user_query === 'string' && formInputs.user_query.trim()) {
        workingVars['node-start.user_query'] = formInputs.user_query.trim()
      }
      if (typeof formInputs.locale === 'string') {
        workingVars['node-start.locale'] = formInputs.locale
      }
      if (!overriddenKeysRef.current.has('node-knowledge.confidence')) {
        workingVars['node-knowledge.confidence'] = formInputs.simulate_low_confidence ? 0.64 : 0.94
      }

      const { steps: plannedSteps, skippedNodeIds } = buildDynamicExecutionPlan(
        snap.nodes,
        snap.edges,
        workingVars,
        overriddenKeysRef.current
      )

      setWorkflowRun({
        id: runId,
        mode: 'workflow',
        status: 'running',
        inputs: formInputs,
        steps: []
      })

      let elapsed = 60
      let totalDuration = 0
      let totalTokens = 0
      const completedSteps: WorkflowRunStep[] = []
      let finalOutput: unknown = null

      for (const planned of plannedSteps) {
        const targetNode = planned.node
        const startAt = elapsed
        const finishAt = elapsed + 280

        workflowTimersRef.current.push(
          window.setTimeout(() => {
            if (planned.incomingEdgeId) {
              controller.updateEdge(planned.incomingEdgeId, { status: 'running', animated: true })
            }
            controller.setNodeStatus(targetNode.id, 'running', {
              statusText: 'Running',
              durationMs: undefined
            })
            setWorkflowRun((prev) =>
              prev && prev.id === runId
                ? {
                    ...prev,
                    steps: [
                      ...prev.steps.filter((s) => s.nodeId !== targetNode.id),
                      {
                        id: `${runId}-${targetNode.id}`,
                        nodeId: targetNode.id,
                        title: targetNode.title,
                        nodeType: targetNode.type,
                        icon: targetNode.icon,
                        status: 'running'
                      }
                    ]
                  }
                : prev
            )
          }, startAt)
        )

        workflowTimersRef.current.push(
          window.setTimeout(() => {
            if (planned.incomingEdgeId) {
              controller.updateEdge(planned.incomingEdgeId, { status: 'success', animated: false })
            }
            const res = planned.result
            for (const [k, v] of Object.entries(res.variablePatch)) {
              if (!overriddenKeysRef.current.has(k)) {
                workingVars[k] = v
              }
            }
            setRuntimeValues({ ...workingVars })
            controller.setNodeStatus(targetNode.id, 'success', {
              statusText: 'Succeeded',
              durationMs: res.durationMs
            })

            totalDuration += res.durationMs
            totalTokens += res.tokens ?? 0
            finalOutput = res.outputs

            const stepRecord: WorkflowRunStep = {
              id: `${runId}-${targetNode.id}`,
              nodeId: targetNode.id,
              title: targetNode.title,
              nodeType: targetNode.type,
              icon: targetNode.icon,
              status: 'success',
              durationMs: res.durationMs,
              tokens: res.tokens,
              inputs: res.inputs,
              processData: res.processData,
              outputs: res.outputs
            }
            completedSteps.push(stepRecord)

            setNodeLastRuns((prev) => ({
              ...prev,
              [targetNode.id]: {
                id: `${runId}-${targetNode.id}`,
                mode: 'single-step',
                status: 'success',
                targetNodeId: targetNode.id,
                targetNodeTitle: targetNode.title,
                durationMs: res.durationMs,
                totalTokens: res.tokens,
                inputs: res.inputs,
                outputs: res.outputs,
                steps: [stepRecord]
              }
            }))

            setWorkflowRun((prev) =>
              prev && prev.id === runId
                ? {
                    ...prev,
                    durationMs: totalDuration,
                    totalTokens: totalTokens > 0 ? totalTokens : undefined,
                    steps: [...completedSteps]
                  }
                : prev
            )
          }, finishAt)
        )

        elapsed = finishAt + 70
      }

      workflowTimersRef.current.push(
        window.setTimeout(() => {
          for (const skippedId of skippedNodeIds) {
            controller.setNodeStatus(skippedId, 'skipped', {
              statusText: 'Skipped',
              durationMs: undefined
            })
          }
          setWorkflowRun((prev) =>
            prev && prev.id === runId
              ? {
                  ...prev,
                  status: 'success',
                  durationMs: totalDuration,
                  totalTokens: totalTokens > 0 ? totalTokens : undefined,
                  outputs: finalOutput
                }
              : prev
          )
        }, elapsed + 40)
      )
    },
    [clearWorkflowTimers, resetCanvasRunVisuals, controller]
  )

  const handleStopRun = useCallback(() => {
    clearWorkflowTimers()
    resetCanvasRunVisuals()
    setWorkflowRun((prev) => (prev ? { ...prev, status: 'aborted' } : null))
  }, [clearWorkflowTimers, resetCanvasRunVisuals])

  const isRunning = workflowRun?.status === 'running'

  const singleStepInputFields = useMemo<readonly WorkflowRunInputField[]>(() => {
    if (!selectedNode) return []
    const groups = resolveUpstreamVariables({
      nodeId: selectedNode.id,
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      globalVariables: GLOBAL_WORKFLOW_VARIABLES,
      getNodeOutputs: getFlowNodeOutputsSchema,
      runtimeValues,
      overriddenKeys
    })
    return groups
      .flatMap((g) => g.variables)
      .filter((v) => v.scope === 'node' || v.key === 'env.confidence_floor')
      .slice(0, 4)
      .map((v) => ({
        name: v.key,
        label: v.key,
        type:
          v.type === 'number'
            ? 'number'
            : v.type === 'boolean'
              ? 'boolean'
              : v.type === 'array' || v.type === 'object'
                ? 'json'
                : 'text',
        defaultValue: v.value
      }))
  }, [selectedNode, snapshot.nodes, snapshot.edges, runtimeValues, overriddenKeys])

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg">
      {/* Studio Top Bar */}
      <header className="flex h-11 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <TaskViewBackButton compact />
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <span className="truncate text-[13px] font-semibold tracking-tight text-kumi-fg">
            Support Triage Workflow
          </span>
          <span className="hidden rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] font-medium text-kumi-fg-muted md:inline-flex">
            {isRunning
              ? 'Running…'
              : workflowRun?.status === 'success' && workflowRun.durationMs
                ? `Passed · ${workflowRun.durationMs}ms`
                : `${snapshot.nodes.filter((n) => n.variant !== 'note').length} nodes`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Edge curve style switch */}
          <div className="hidden items-center rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-0.5 lg:inline-flex">
            {(['bezier', 'smoothstep'] as const).map((styleOption) => (
              <button
                key={styleOption}
                type="button"
                aria-pressed={edgeStyle === styleOption}
                onClick={() => setEdgeStyle(styleOption)}
                className={`h-6 rounded-[4px] border px-2 text-[11px] font-medium transition-colors ${
                  edgeStyle === styleOption
                    ? 'border-kumi-border-strong bg-kumi-surface text-kumi-fg shadow-2xs'
                    : 'border-transparent text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                {styleOption === 'bezier' ? 'Bezier' : 'Step'}
              </button>
            ))}
          </div>

          {/* Checklist toggle button */}
          <button
            type="button"
            aria-pressed={rightDrawer === 'checklist'}
            onClick={() =>
              setRightDrawer((prev) => (prev === 'checklist' ? 'closed' : 'checklist'))
            }
            className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2 text-[11.5px] font-medium transition-colors ${
              rightDrawer === 'checklist'
                ? 'border-kumi-ring/50 bg-kumi-ring/10 text-kumi-fg'
                : errorIssueCount > 0
                  ? 'border-kumi-danger/40 bg-kumi-danger/10 text-kumi-danger hover:bg-kumi-danger/15'
                  : validationIssues.length > 0
                    ? 'border-kumi-warning/40 bg-kumi-warning/10 text-kumi-warning hover:bg-kumi-warning/15'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            {validationIssues.length === 0 ? (
              <CheckCircle2 size={13} className="text-kumi-success" />
            ) : (
              <AlertTriangle size={13} />
            )}
            <span className="hidden sm:inline">Checklist</span>
            {validationIssues.length > 0 ? (
              <span className="rounded-full bg-current/15 px-1.5 font-mono text-[10px] font-semibold">
                {validationIssues.length}
              </span>
            ) : null}
          </button>

          {/* Dockable Variable Inspector toggle */}
          <button
            type="button"
            aria-pressed={varsOpen}
            onClick={() => setVarsOpen((prev) => !prev)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2 text-[11.5px] font-medium transition-colors ${
              varsOpen
                ? 'border-kumi-ring/50 bg-kumi-ring/10 text-kumi-fg'
                : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <Variable size={13} />
            <span className="hidden sm:inline">Variables</span>
            {overriddenKeys.size > 0 ? (
              <span className="rounded-full bg-kumi-warning/20 px-1.5 font-mono text-[10px] font-semibold text-kumi-warning">
                {overriddenKeys.size}
              </span>
            ) : null}
          </button>

          {/* Test Run Drawer button */}
          <button
            type="button"
            aria-pressed={rightDrawer === 'run'}
            onClick={() => setRightDrawer((prev) => (prev === 'run' ? 'closed' : 'run'))}
            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-2.5 text-[11.5px] font-semibold text-kumi-accent-fg transition-opacity hover:opacity-90"
          >
            <Play size={11} fill="currentColor" />
            <span>Test Run</span>
          </button>

          {/* Node Inspector toggle */}
          <button
            type="button"
            aria-pressed={rightDrawer === 'inspector'}
            onClick={() => {
              if (rightDrawer === 'inspector') {
                setRightDrawer('closed')
              } else {
                if (snapshot.selectedNodeIds.length === 0) {
                  const defaultNode =
                    snapshot.nodes.find((n) => n.id === 'node-llm') ?? snapshot.nodes[0]
                  if (defaultNode) controller.selectNodes([defaultNode.id])
                }
                setRightDrawer('inspector')
              }
            }}
            className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2 text-[11.5px] font-medium transition-colors ${
              rightDrawer === 'inspector'
                ? 'border-kumi-ring/50 bg-kumi-ring/10 text-kumi-fg'
                : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <SlidersHorizontal size={13} />
            <span className="hidden md:inline">Inspector</span>
          </button>

          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <QuickThemeControls />
        </div>
      </header>

      {/* Main Split Stage: (Canvas + Docked VariableInspector) | Right Context Drawer */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left: Infinite Canvas + Optional Bottom Variable Inspector */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div ref={canvasWrapRef} className="min-h-0 flex-1">
            <Canvas
              controller={controller}
              registry={registry}
              nodeCatalog={catalog}
              edgeStyle={edgeStyle}
              enableNotes
              highlightedNodeIds={highlightedNodeIds}
              issueCountByNodeId={issueCountByNodeId}
              onRunNode={(node) => handleRunSingleNode(node)}
              onNodeClick={(node) => {
                if (node.variant !== 'note' && rightDrawer === 'inspector') {
                  setNodeDrawerTab('settings')
                }
              }}
              onNodeDoubleClick={(node) => {
                if (node.variant === 'note') return
                controller.selectNodes([node.id])
                setRightDrawer('inspector')
                setNodeDrawerTab('settings')
              }}
            />
          </div>

          {varsOpen ? (
            <Content
              surface="default"
              bordered
              padding="none"
              radius="none"
              resizable={['top']}
              defaultHeight={236}
              minHeight={176}
              maxResizeHeight={380}
              className="w-full flex-shrink-0 border-x-0 border-b-0"
            >
              <VariableInspector
                groups={variableInspectorGroups}
                onChangeValue={(variable, nextValue) => {
                  setRuntimeValues((prev) => ({ ...prev, [variable.key]: nextValue }))
                  setOverriddenKeys((prev) => {
                    const next = new Set(prev)
                    next.add(variable.key)
                    return next
                  })
                }}
                onResetVariable={(variable) => {
                  setRuntimeValues((prev) => ({
                    ...prev,
                    [variable.key]: INITIAL_RUNTIME_VALUES[variable.key]
                  }))
                  setOverriddenKeys((prev) => {
                    const next = new Set(prev)
                    next.delete(variable.key)
                    return next
                  })
                }}
                onResetAll={() => {
                  setRuntimeValues({ ...INITIAL_RUNTIME_VALUES })
                  setOverriddenKeys(new Set())
                }}
                onFocusNode={(nodeId) => focusAndFlashNode(nodeId, false)}
                onRunNode={(nodeId) => {
                  const target = controller.getSnapshot().nodes.find((n) => n.id === nodeId)
                  if (target) handleRunSingleNode(target)
                }}
                renderValue={(variable) => renderJsonPayload(variable.value)}
                onClose={() => setVarsOpen(false)}
              />
            </Content>
          ) : null}
        </div>

        {/* Right Context Drawer: Node Settings/Last Run | Workflow Test Run | Checklist */}
        {rightDrawer !== 'closed' ? (
          <Content
            surface="default"
            bordered
            padding="none"
            radius="none"
            resizable={dir === 'rtl' ? ['right'] : ['left']}
            defaultWidth={348}
            minWidth={286}
            maxResizeWidth={480}
            className="h-full flex-shrink-0 border-y-0 border-e-0"
          >
            {rightDrawer === 'inspector' ? (
              <div className="flex h-full min-h-0 flex-col">
                <div className="flex items-center justify-between gap-2 border-b border-kumi-border px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-xs font-semibold text-kumi-fg">
                      {selectedNode ? selectedNode.title : 'Node Inspector'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {selectedNode && selectedNode.variant !== 'note' ? (
                      <div className="inline-flex rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle p-0.5">
                        {(
                          [
                            { id: 'settings', label: 'Settings' },
                            { id: 'last-run', label: 'Last Run' }
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            aria-pressed={nodeDrawerTab === tab.id}
                            onClick={() => setNodeDrawerTab(tab.id)}
                            className={`h-5 rounded-[3px] px-2 text-[10.5px] font-medium transition-colors ${
                              nodeDrawerTab === tab.id
                                ? 'bg-kumi-surface text-kumi-fg shadow-2xs'
                                : 'text-kumi-fg-muted hover:text-kumi-fg'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <button
                      type="button"
                      aria-label="Close panel"
                      onClick={() => setRightDrawer('closed')}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>

                <div className="min-h-0 flex-1">
                  {selectedNode && selectedNode.variant !== 'note' ? (
                    nodeDrawerTab === 'settings' ? (
                      <PropertyInspector
                        key={selectedNode.id}
                        sections={inspectorSections}
                        values={inspectorValues}
                        collapsedSections={inspectorCollapsed}
                        onCollapsedSectionsChange={setInspectorCollapsed}
                        onFieldFocus={() => controller.beginTransaction()}
                        onFieldBlur={() => controller.commitTransaction()}
                        onChange={(nextValues, detail) =>
                          applyNodeInspectorValues(controller, selectedNode, nextValues, detail)
                        }
                        onResetAll={(resetValues) => {
                          controller.beginTransaction()
                          applyNodeInspectorValues(controller, selectedNode, resetValues)
                          controller.commitTransaction()
                        }}
                      />
                    ) : (
                      <WorkflowRunPanel
                        key={`last-run-${selectedNode.id}`}
                        mode="single-step"
                        showHeader
                        targetNode={{
                          id: selectedNode.id,
                          title: selectedNode.title,
                          icon: selectedNode.icon
                        }}
                        inputFields={singleStepInputFields}
                        run={nodeLastRuns[selectedNode.id] ?? null}
                        onRun={(inputs) => handleRunSingleNode(selectedNode, inputs)}
                        onStop={() => handleStopSingleNode(selectedNode.id)}
                        onClearRun={() =>
                          setNodeLastRuns((prev) => {
                            const next = { ...prev }
                            delete next[selectedNode.id]
                            return next
                          })
                        }
                        onFocusNode={(id) => focusAndFlashNode(id, false)}
                        renderPayload={(payload) => renderJsonPayload(payload)}
                      />
                    )
                  ) : (
                    <PropertyInspector
                      sections={[]}
                      searchable={false}
                      emptyState={
                        <span className="text-[11.5px] text-kumi-fg-muted">
                          Select a workflow node to configure parameters or run a single step.
                        </span>
                      }
                    />
                  )}
                </div>
              </div>
            ) : rightDrawer === 'run' ? (
              <WorkflowRunPanel
                mode="workflow"
                inputFields={WORKFLOW_INPUT_FIELDS}
                run={workflowRun}
                onRun={handleStartWorkflowRun}
                onStop={handleStopRun}
                onClearRun={() => {
                  resetCanvasRunVisuals()
                  setWorkflowRun(null)
                }}
                onFocusNode={(nodeId) => focusAndFlashNode(nodeId, false)}
                renderPayload={(payload) => renderJsonPayload(payload)}
                headerExtra={
                  <button
                    type="button"
                    aria-label="Close test run panel"
                    onClick={() => setRightDrawer('closed')}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                  >
                    <X size={13} />
                  </button>
                }
              />
            ) : (
              <WorkflowChecklist
                issues={validationIssues}
                className="h-full max-h-none"
                onSelectIssue={(issue) => {
                  if (issue.nodeId) {
                    focusAndFlashNode(issue.nodeId, true)
                  }
                }}
                headerExtra={
                  <button
                    type="button"
                    aria-label="Close checklist"
                    onClick={() => setRightDrawer('closed')}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                  >
                    <X size={13} />
                  </button>
                }
              />
            )}
          </Content>
        ) : null}
      </div>
    </div>
  )
}
