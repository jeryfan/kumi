// Built-in Workflow Studio templates, initial environment/conversation variables, and JSON DSL helpers.
import type {
  CanvasEdge,
  CanvasNode,
  WorkflowEnvVariable,
  WorkflowVariableDefinition
} from '@jeryfan/kumi/canvas'
import { BLOCK_ACCENT_COLORS, buildDynamicOutputs, getBlockIcon } from './nodeRegistry.js'
import type {
  AggregatorNodeData,
  ClassifierNodeData,
  CodeNodeData,
  EndNodeData,
  HttpNodeData,
  IfElseNodeData,
  KnowledgeNodeData,
  LlmNodeData,
  StartNodeData,
  TemplateNodeData
} from './types.js'

export interface WorkflowPreset {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly nodes: readonly CanvasNode[]
  readonly edges: readonly CanvasEdge[]
  readonly envVars: readonly WorkflowEnvVariable[]
  readonly convVars: readonly WorkflowEnvVariable[]
}

export const SYSTEM_VARIABLES: readonly WorkflowVariableDefinition[] = [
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
    key: 'sys.workflow_run_id',
    name: 'workflow_run_id',
    scope: 'sys',
    type: 'string',
    description: 'Unique identifier of the active workflow execution',
    value: 'run_live_001'
  }
]

export const DEFAULT_ENV_VARS: readonly WorkflowEnvVariable[] = [
  {
    id: 'env-channel',
    name: 'escalation_channel',
    valueType: 'string',
    value: '#support-tier2',
    description: 'Target Slack/Pager channel for escalated tickets'
  },
  {
    id: 'env-floor',
    name: 'confidence_floor',
    valueType: 'number',
    value: 0.8,
    description: 'Minimum retrieval confidence score for auto-answering'
  },
  {
    id: 'env-api-key',
    name: 'webhook_api_key',
    valueType: 'secret',
    value: 'km_live_9f8a7c6e4b2d1a0f',
    description: 'Bearer token used by HTTP escalation webhook'
  }
]

export const DEFAULT_CONV_VARS: readonly WorkflowEnvVariable[] = [
  {
    id: 'conv-tier',
    name: 'customer_tier',
    valueType: 'string',
    value: 'enterprise',
    description: 'Active conversation customer tier persisted across turns'
  },
  {
    id: 'conv-history',
    name: 'resolved_topics',
    valueType: 'array',
    value: ['portal-isolation', 'theme-bridge'],
    description: 'Topics already covered in this conversation session'
  }
]

export function createSupportTriagePreset(): WorkflowPreset {
  const ifElseData: IfElseNodeData = {
    cases: [
      {
        id: 'case-if',
        logicalOperator: 'and',
        conditions: [
          {
            id: 'cond-score',
            variable: 'node-knowledge.confidence',
            operator: 'gte',
            value: '0.80'
          }
        ]
      }
    ]
  }

  const startData: StartNodeData = {
    fields: [
      {
        id: 'f-query',
        name: 'user_query',
        label: 'User Query',
        type: 'paragraph',
        required: true,
        defaultValue: 'How does Kumi isolate dark-mode portals across nested scopes?'
      },
      {
        id: 'f-locale',
        name: 'locale',
        label: 'Locale',
        type: 'select',
        required: false,
        defaultValue: 'en',
        options: ['en', 'zh-CN', 'ja']
      },
      {
        id: 'f-low-conf',
        name: 'simulate_low_confidence',
        label: 'Simulate Low Confidence (< 0.80)',
        type: 'boolean',
        required: false,
        defaultValue: false
      }
    ]
  }

  const kbData: KnowledgeNodeData = {
    queryVariable: 'node-start.user_query',
    datasets: ['kumi-architecture-docs', 'component-api-reference'],
    topK: 5,
    scoreThreshold: 0.78,
    rerankEnabled: true
  }

  const llmData: LlmNodeData = {
    model: 'claude-sonnet-4',
    temperature: 0.2,
    topP: 0.9,
    maxTokens: 1024,
    contextVariable: 'node-knowledge.result',
    messages: [
      {
        id: 'msg-sys',
        role: 'system',
        text: 'Answer in {{node-start.locale}} for {{conversation.customer_tier}} customer using verified docs:\n{{node-knowledge.result}}'
      },
      {
        id: 'msg-user',
        role: 'user',
        text: '{{node-start.user_query}}'
      }
    ],
    retryEnabled: true,
    maxRetries: 2,
    errorStrategy: 'none',
    defaultOutputText: 'Fallback technical summary.'
  }

  const httpData: HttpNodeData = {
    method: 'POST',
    url: 'https://api.kumi.dev/v1/tickets/escalate',
    authType: 'bearer',
    authValue: '{{env.webhook_api_key}}',
    headers: [{ id: 'h-1', key: 'X-Channel', value: '{{env.escalation_channel}}' }],
    params: [{ id: 'p-1', key: 'tier', value: '{{conversation.customer_tier}}' }],
    bodyType: 'json',
    body: '{"query":"{{node-start.user_query}}","confidence":{{node-knowledge.confidence}},"channel":"{{env.escalation_channel}}"}',
    timeoutMs: 4000,
    retryEnabled: true,
    maxRetries: 2,
    errorStrategy: 'none'
  }

  const aggData: AggregatorNodeData = {
    variables: ['node-llm.text', 'node-http.body'],
    outputType: 'string'
  }

  const endData: EndNodeData = {
    outputs: [
      { id: 'end-1', name: 'final_answer', variable: 'node-agg.output' },
      { id: 'end-2', name: 'top_source', variable: 'node-knowledge.top_source' }
    ]
  }

  const nodes: readonly CanvasNode[] = [
    {
      id: 'node-start',
      type: 'start',
      title: 'Start',
      subtitle: 'Entry',
      position: { x: 40, y: 170 },
      width: 244,
      collapsible: false,
      tone: 'accent',
      accentColor: BLOCK_ACCENT_COLORS.start,
      icon: getBlockIcon('start'),
      inputs: [],
      outputs: buildDynamicOutputs('start', startData),
      data: startData
    },
    {
      id: 'node-knowledge',
      type: 'knowledge',
      title: 'Knowledge Retrieval',
      subtitle: 'Retrieval',
      position: { x: 356, y: 158 },
      width: 252,
      collapsible: false,
      tone: 'success',
      accentColor: BLOCK_ACCENT_COLORS.knowledge,
      icon: getBlockIcon('knowledge'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: buildDynamicOutputs('knowledge', kbData),
      data: kbData
    },
    {
      id: 'node-router',
      type: 'if-else',
      title: 'IF / ELSE',
      subtitle: 'Logic',
      description: 'Auto-answer when confidence >= 0.80, otherwise escalate.',
      position: { x: 682, y: 146 },
      width: 268,
      collapsible: false,
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS['if-else'],
      icon: getBlockIcon('if-else'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: buildDynamicOutputs('if-else', ifElseData),
      data: ifElseData
    },
    {
      id: 'node-llm',
      type: 'llm',
      title: 'LLM Synthesizer',
      subtitle: 'Model',
      position: { x: 1026, y: 36 },
      width: 266,
      resizable: true,
      collapsible: false,
      tone: 'accent',
      accentColor: BLOCK_ACCENT_COLORS.llm,
      icon: getBlockIcon('llm'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: buildDynamicOutputs('llm', llmData),
      data: llmData
    },
    {
      id: 'node-http',
      type: 'http',
      title: 'Escalate Ticket',
      subtitle: 'Utilities',
      position: { x: 1026, y: 274 },
      width: 266,
      collapsible: false,
      tone: 'accent',
      accentColor: BLOCK_ACCENT_COLORS.http,
      icon: getBlockIcon('http'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: buildDynamicOutputs('http', httpData),
      data: httpData
    },
    {
      id: 'node-agg',
      type: 'aggregator',
      title: 'Variable Aggregator',
      subtitle: 'Logic',
      position: { x: 1368, y: 158 },
      width: 248,
      collapsible: false,
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.aggregator,
      icon: getBlockIcon('aggregator'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: buildDynamicOutputs('aggregator', aggData),
      data: aggData
    },
    {
      id: 'node-end',
      type: 'end',
      title: 'End',
      subtitle: 'Output',
      position: { x: 1688, y: 166 },
      width: 244,
      collapsible: false,
      tone: 'warning',
      accentColor: BLOCK_ACCENT_COLORS.end,
      icon: getBlockIcon('end'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [],
      data: endData
    },
    {
      id: 'note-guide',
      type: 'kumi-note',
      variant: 'note',
      noteColor: 'amber',
      title: 'Interactive Tips',
      position: { x: 356, y: 344 },
      width: 252,
      height: 112,
      resizable: true,
      collapsible: false,
      inputs: [],
      outputs: [],
      data: {
        text: 'Click any node to configure its rules, prompts, or outputs. Open a second browser tab via Online Users to see live multi-tab collaboration sync.'
      }
    }
  ]

  const edges: readonly CanvasEdge[] = [
    {
      id: 'e-start-kb',
      source: 'node-start',
      sourcePort: 'out',
      target: 'node-knowledge',
      targetPort: 'in'
    },
    {
      id: 'e-kb-router',
      source: 'node-knowledge',
      sourcePort: 'out',
      target: 'node-router',
      targetPort: 'in'
    },
    {
      id: 'e-router-llm',
      source: 'node-router',
      sourcePort: 'case-if',
      target: 'node-llm',
      targetPort: 'in'
    },
    {
      id: 'e-router-http',
      source: 'node-router',
      sourcePort: 'else',
      target: 'node-http',
      targetPort: 'in'
    },
    {
      id: 'e-llm-agg',
      source: 'node-llm',
      sourcePort: 'out',
      target: 'node-agg',
      targetPort: 'in'
    },
    {
      id: 'e-http-agg',
      source: 'node-http',
      sourcePort: 'out',
      target: 'node-agg',
      targetPort: 'in'
    },
    { id: 'e-agg-end', source: 'node-agg', sourcePort: 'out', target: 'node-end', targetPort: 'in' }
  ]

  return {
    id: 'support-triage',
    name: 'Support Triage & RAG',
    description:
      'Knowledge retrieval + IF/ELSE confidence routing + LLM / HTTP escalation + Aggregator',
    nodes,
    edges,
    envVars: DEFAULT_ENV_VARS,
    convVars: DEFAULT_CONV_VARS
  }
}

export function createClassifierPipelinePreset(): WorkflowPreset {
  const startData: StartNodeData = {
    fields: [
      {
        id: 'f-input',
        name: 'user_query',
        label: 'User Request',
        type: 'paragraph',
        required: true,
        defaultValue: 'Calculate token usage summary for Q4 billing export'
      }
    ]
  }
  const classifierData: ClassifierNodeData = {
    queryVariable: 'node-start.user_query',
    model: 'gpt-4.1',
    classes: [
      { id: 'cls-code', name: 'Data & Code' },
      { id: 'cls-docs', name: 'Documentation Q&A' },
      { id: 'cls-template', name: 'Quick Format' }
    ]
  }
  const codeData: CodeNodeData = {
    language: 'typescript',
    inputs: [{ id: 'in-1', name: 'query', variable: 'node-start.user_query' }],
    code: 'export function main({ query }: { query: string }) {\n  return {\n    summary: `Analyzed (${query.length} chars): ${query}`,\n    tokens_est: Math.ceil(query.length / 4)\n  }\n}',
    outputs: [
      { id: 'out-1', name: 'summary', type: 'string' },
      { id: 'out-2', name: 'tokens_est', type: 'number' }
    ]
  }
  const llmData: LlmNodeData = {
    model: 'gemini-2.5-pro',
    temperature: 0.3,
    topP: 0.9,
    maxTokens: 1024,
    contextVariable: '',
    messages: [
      { id: 'm1', role: 'system', text: 'Provide a concise architecture explanation.' },
      { id: 'm2', role: 'user', text: '{{node-start.user_query}}' }
    ],
    retryEnabled: false,
    maxRetries: 1,
    errorStrategy: 'none',
    defaultOutputText: ''
  }
  const tplData: TemplateNodeData = {
    inputs: [{ id: 't-1', name: 'query', variable: 'node-start.user_query' }],
    template: '### Formatted Brief\n- Request: {{query}}\n- Channel: {{env.escalation_channel}}'
  }
  const aggData: AggregatorNodeData = {
    variables: ['node-code.summary', 'node-llm.text', 'node-template.output'],
    outputType: 'string'
  }
  const endData: EndNodeData = {
    outputs: [
      { id: 'e-1', name: 'result', variable: 'node-agg.output' },
      { id: 'e-2', name: 'intent', variable: 'node-classifier.class_name' }
    ]
  }

  return {
    id: 'classifier-pipeline',
    name: 'Intent Classifier & Code',
    description:
      '3-way Question Classifier branching into Code Transform, LLM, and Template Transform',
    nodes: [
      {
        id: 'node-start',
        type: 'start',
        title: 'Start',
        subtitle: 'Entry',
        position: { x: 40, y: 185 },
        width: 244,
        collapsible: false,
        tone: 'accent',
        accentColor: BLOCK_ACCENT_COLORS.start,
        icon: getBlockIcon('start'),
        inputs: [],
        outputs: buildDynamicOutputs('start', startData),
        data: startData
      },
      {
        id: 'node-classifier',
        type: 'classifier',
        title: 'Question Classifier',
        subtitle: 'Understanding',
        position: { x: 356, y: 155 },
        width: 256,
        collapsible: false,
        tone: 'info',
        accentColor: BLOCK_ACCENT_COLORS.classifier,
        icon: getBlockIcon('classifier'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('classifier', classifierData),
        data: classifierData
      },
      {
        id: 'node-code',
        type: 'code',
        title: 'Code Transform',
        subtitle: 'Transform',
        position: { x: 700, y: 30 },
        width: 252,
        collapsible: false,
        tone: 'info',
        accentColor: BLOCK_ACCENT_COLORS.code,
        icon: getBlockIcon('code'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('code', codeData),
        data: codeData
      },
      {
        id: 'node-llm',
        type: 'llm',
        title: 'Docs LLM',
        subtitle: 'Model',
        position: { x: 700, y: 188 },
        width: 252,
        collapsible: false,
        tone: 'accent',
        accentColor: BLOCK_ACCENT_COLORS.llm,
        icon: getBlockIcon('llm'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('llm', llmData),
        data: llmData
      },
      {
        id: 'node-template',
        type: 'template',
        title: 'Template Format',
        subtitle: 'Transform',
        position: { x: 700, y: 348 },
        width: 252,
        collapsible: false,
        tone: 'info',
        accentColor: BLOCK_ACCENT_COLORS.template,
        icon: getBlockIcon('template'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('template', tplData),
        data: tplData
      },
      {
        id: 'node-agg',
        type: 'aggregator',
        title: 'Variable Aggregator',
        subtitle: 'Logic',
        position: { x: 1036, y: 186 },
        width: 248,
        collapsible: false,
        tone: 'info',
        accentColor: BLOCK_ACCENT_COLORS.aggregator,
        icon: getBlockIcon('aggregator'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('aggregator', aggData),
        data: aggData
      },
      {
        id: 'node-end',
        type: 'end',
        title: 'End',
        subtitle: 'Output',
        position: { x: 1358, y: 192 },
        width: 244,
        collapsible: false,
        tone: 'warning',
        accentColor: BLOCK_ACCENT_COLORS.end,
        icon: getBlockIcon('end'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: [],
        data: endData
      }
    ],
    edges: [
      {
        id: 'e-1',
        source: 'node-start',
        sourcePort: 'out',
        target: 'node-classifier',
        targetPort: 'in'
      },
      {
        id: 'e-2',
        source: 'node-classifier',
        sourcePort: 'cls-code',
        target: 'node-code',
        targetPort: 'in'
      },
      {
        id: 'e-3',
        source: 'node-classifier',
        sourcePort: 'cls-docs',
        target: 'node-llm',
        targetPort: 'in'
      },
      {
        id: 'e-4',
        source: 'node-classifier',
        sourcePort: 'cls-template',
        target: 'node-template',
        targetPort: 'in'
      },
      { id: 'e-5', source: 'node-code', sourcePort: 'out', target: 'node-agg', targetPort: 'in' },
      { id: 'e-6', source: 'node-llm', sourcePort: 'out', target: 'node-agg', targetPort: 'in' },
      {
        id: 'e-7',
        source: 'node-template',
        sourcePort: 'out',
        target: 'node-agg',
        targetPort: 'in'
      },
      { id: 'e-8', source: 'node-agg', sourcePort: 'out', target: 'node-end', targetPort: 'in' }
    ],
    envVars: DEFAULT_ENV_VARS,
    convVars: DEFAULT_CONV_VARS
  }
}

export function createBlankStarterPreset(): WorkflowPreset {
  const startData: StartNodeData = {
    fields: [
      {
        id: 'f-prompt',
        name: 'prompt',
        label: 'Prompt',
        type: 'paragraph',
        required: true,
        defaultValue: 'Summarize key benefits of composable UI libraries.'
      }
    ]
  }
  const llmData: LlmNodeData = {
    model: 'claude-sonnet-4',
    temperature: 0.4,
    topP: 0.9,
    maxTokens: 1024,
    contextVariable: '',
    messages: [
      { id: 'm-1', role: 'system', text: 'Be clear, concise, and structured.' },
      { id: 'm-2', role: 'user', text: '{{node-start.prompt}}' }
    ],
    retryEnabled: false,
    maxRetries: 1,
    errorStrategy: 'none',
    defaultOutputText: ''
  }
  const endData: EndNodeData = {
    outputs: [{ id: 'end-1', name: 'answer', variable: 'node-llm.text' }]
  }

  return {
    id: 'blank-starter',
    name: 'Minimal Prompt Flow',
    description: 'Clean Start → LLM → End canvas ready for custom orchestration',
    nodes: [
      {
        id: 'node-start',
        type: 'start',
        title: 'Start',
        subtitle: 'Entry',
        position: { x: 80, y: 170 },
        width: 244,
        collapsible: false,
        tone: 'accent',
        accentColor: BLOCK_ACCENT_COLORS.start,
        icon: getBlockIcon('start'),
        inputs: [],
        outputs: buildDynamicOutputs('start', startData),
        data: startData
      },
      {
        id: 'node-llm',
        type: 'llm',
        title: 'LLM',
        subtitle: 'Model',
        position: { x: 420, y: 158 },
        width: 266,
        resizable: true,
        collapsible: false,
        tone: 'accent',
        accentColor: BLOCK_ACCENT_COLORS.llm,
        icon: getBlockIcon('llm'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('llm', llmData),
        data: llmData
      },
      {
        id: 'node-end',
        type: 'end',
        title: 'End',
        subtitle: 'Output',
        position: { x: 778, y: 170 },
        width: 244,
        collapsible: false,
        tone: 'warning',
        accentColor: BLOCK_ACCENT_COLORS.end,
        icon: getBlockIcon('end'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: [],
        data: endData
      }
    ],
    edges: [
      { id: 'e-1', source: 'node-start', sourcePort: 'out', target: 'node-llm', targetPort: 'in' },
      { id: 'e-2', source: 'node-llm', sourcePort: 'out', target: 'node-end', targetPort: 'in' }
    ],
    envVars: DEFAULT_ENV_VARS,
    convVars: DEFAULT_CONV_VARS
  }
}

export const WORKFLOW_PRESETS: readonly (() => WorkflowPreset)[] = [
  createSupportTriagePreset,
  createClassifierPipelinePreset,
  createBlankStarterPreset
]
