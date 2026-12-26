// Full generic Workflow Studio showcase demonstrating typed 8-type Start fields, all 7 generic node editors, ENV/CONV panels, Fail Branch, DSL export, and File/Form test runs (playground-only).
import {
  Workflow as Canvas,
  createWorkflowController as createCanvasController,
  createWorkflowRegistry as createCanvasRegistry,
  DEFAULT_WORKFLOW_AGGREGATOR_CONFIG,
  DEFAULT_WORKFLOW_CODE_CONFIG,
  DEFAULT_WORKFLOW_HTTP_CONFIG,
  DEFAULT_WORKFLOW_ITERATION_CONFIG,
  DEFAULT_WORKFLOW_NODE_ERROR_CONFIG,
  inputFieldsToOutputSchemas,
  inputFieldsToRunFields,
  resolveUpstreamVariables,
  validateWorkflowGraph,
  VariableInspector,
  WorkflowChecklist,
  WorkflowCodeConfigEditor,
  WorkflowConditionBuilder,
  WorkflowEnvPanel,
  WorkflowErrorHandlingSection,
  WorkflowHttpConfigEditor,
  WorkflowInputFieldEditor,
  WorkflowIterationConfigEditor,
  WorkflowNodeDrawer,
  WorkflowOutputMappingEditor,
  WorkflowRunPanel,
  WorkflowSection,
  WorkflowTemplateEditor,
  WorkflowToolbar,
  WorkflowVariableAggregatorEditor,
  WorkflowVariableAssignerEditor,
  type CanvasNode,
  type CanvasNodeCatalogItem,
  type CanvasNodeIssueSummary,
  type WorkflowAggregatorConfig,
  type WorkflowAssignerItem,
  type WorkflowCodeConfig,
  type WorkflowConditionBranch,
  type WorkflowEnvVariable,
  type WorkflowHttpConfig,
  type WorkflowIterationConfig,
  type WorkflowNodeErrorConfig,
  type WorkflowNodeOutputSchema,
  type WorkflowOutputMappingItem,
  type WorkflowNodeDrawerNextStep,
  type WorkflowRunRecord,
  type WorkflowRunStep,
  type WorkflowStartInputField,
  type WorkflowSystemVariableItem,
  type WorkflowVariableDefinition
} from '@jeryfan/kumi/workflow'
import {
  AlignLeft,
  Braces,
  Check,
  CheckSquare,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileText,
  Files,
  Flag,
  GitBranch,
  GitMerge,
  Globe,
  Hash,
  Layers,
  ListFilter,
  Play,
  Puzzle,
  Repeat,
  SlidersHorizontal,
  Trash2,
  Type,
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

interface WorkflowDemoNodeData {
  readonly description?: string
  readonly startFields?: readonly WorkflowStartInputField[]
  readonly codeConfig?: WorkflowCodeConfig
  readonly branches?: readonly WorkflowConditionBranch[]
  readonly httpConfig?: WorkflowHttpConfig
  readonly template?: string
  readonly iterationConfig?: WorkflowIterationConfig
  readonly aggregatorConfig?: WorkflowAggregatorConfig
  readonly assignerItems?: readonly WorkflowAssignerItem[]
  readonly outputMappings?: readonly WorkflowOutputMappingItem[]
  readonly errorConfig?: WorkflowNodeErrorConfig
  readonly customEndpoint?: string
}

type StudioSideOverlay = 'none' | 'run' | 'checklist' | 'env'

const NODE_ACCENTS: Readonly<Record<string, string>> = {
  start: '#2563eb',
  code: '#059669',
  'if-else': '#0891b2',
  http: '#7c3aed',
  template: '#d97706',
  iteration: '#0284c7',
  loop: '#0369a1',
  'variable-aggregator': '#4f46e5',
  'variable-assigner': '#db2777',
  end: '#0d9488',
  'custom-hook': '#475569'
}

const SYSTEM_VARIABLES: readonly WorkflowSystemVariableItem[] = [
  { key: 'sys.user_id', type: 'string', description: 'Authenticated caller identifier' },
  { key: 'sys.workflow_id', type: 'string', description: 'Workflow definition identifier' },
  { key: 'sys.workflow_run_id', type: 'string', description: 'Unique run execution ID' },
  { key: 'sys.files', type: 'array', description: 'Uploaded attachments list' }
]

const INITIAL_START_FIELDS: readonly WorkflowStartInputField[] = [
  {
    id: 'f-title',
    variable: 'request_title',
    label: 'Incident Title',
    type: 'text-input',
    required: true,
    maxLength: 120,
    placeholder: 'Describe the incident…',
    defaultValue: 'Checkout webhook timing out in EU region'
  },
  {
    id: 'f-env',
    variable: 'environment',
    label: 'Environment',
    type: 'select',
    required: true,
    options: ['production', 'staging', 'sandbox'],
    defaultValue: 'production'
  },
  {
    id: 'f-score',
    variable: 'priority_score',
    label: 'Priority Score',
    type: 'number',
    required: true,
    min: 1,
    max: 10,
    step: 1,
    defaultValue: 8
  },
  {
    id: 'f-oncall',
    variable: 'notify_oncall',
    label: 'Notify On-Call',
    type: 'checkbox',
    defaultValue: true
  },
  {
    id: 'f-file',
    variable: 'attachment',
    label: 'Diagnostic Attachment',
    type: 'file',
    allowedFileTypes: ['document', 'image'],
    uploadMethod: 'both'
  }
]

const INITIAL_CODE_CONFIG: WorkflowCodeConfig = {
  language: 'javascript',
  inputs: [
    { id: 'ci-1', name: 'title', variableKey: 'start.request_title' },
    { id: 'ci-2', name: 'env', variableKey: 'start.environment' },
    { id: 'ci-3', name: 'score', variableKey: 'start.priority_score' }
  ],
  code: `function main({ title, env, score }) {
  const severity = env === 'production' && score >= 7 ? 'high' : 'normal'
  return {
    severity,
    summary: \`[\${env.toUpperCase()}] \${title} (score \${score}/10)\`
  }
}`,
  outputs: [
    { id: 'co-1', name: 'severity', type: 'string' },
    { id: 'co-2', name: 'summary', type: 'string' }
  ]
}

const INITIAL_HTTP_CONFIG: WorkflowHttpConfig = {
  method: 'POST',
  url: '{{env.ESCALATION_ENDPOINT}}/v1/incidents/page',
  auth: {
    type: 'api-key',
    authType: 'bearer',
    apiKey: '{{env.PAGER_TOKEN}}'
  },
  headers: [
    { id: 'h-1', key: 'Content-Type', value: 'application/json' },
    { id: 'h-2', key: 'X-Severity', value: '{{code.severity}}' }
  ],
  params: [{ id: 'p-1', key: 'queue', value: '{{env.SUPPORT_QUEUE}}' }],
  bodyType: 'json',
  bodyText:
    '{\n  "title": "{{start.request_title}}",\n  "severity": "{{code.severity}}",\n  "summary": "{{code.summary}}"\n}',
  bodyFormEntries: [],
  bodyBinaryVar: '',
  timeout: { connect: 10, read: 30, write: 15 },
  sslVerify: true,
  followRedirects: true
}

const INITIAL_ENV_VARS: readonly WorkflowEnvVariable[] = [
  {
    id: 'env-endpoint',
    name: 'ESCALATION_ENDPOINT',
    valueType: 'string',
    value: 'https://api.kumi.dev',
    description: 'Base URL for incident escalation webhook'
  },
  {
    id: 'env-pager',
    name: 'PAGER_TOKEN',
    valueType: 'secret',
    value: 'km_live_84729018472a',
    description: 'Bearer credential for escalation API'
  },
  {
    id: 'env-queue',
    name: 'SUPPORT_QUEUE',
    valueType: 'string',
    value: 'enterprise-eu',
    description: 'Default routing queue tag'
  }
]

const INITIAL_CONV_VARS: readonly WorkflowEnvVariable[] = [
  {
    id: 'conv-escalations',
    name: 'escalation_count',
    valueType: 'number',
    value: 0,
    description: 'Running count of escalated incidents in this session'
  },
  {
    id: 'conv-last-ticket',
    name: 'last_ticket_id',
    valueType: 'string',
    value: '',
    description: 'Most recent incident ticket ID written by Variable Assigner'
  }
]

const HTTP_METHOD_BADGE_CLASSES: Readonly<Record<WorkflowHttpConfig['method'], string>> = {
  GET: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  POST: 'bg-amber-500/14 text-amber-700 dark:text-amber-300',
  PUT: 'bg-blue-500/14 text-blue-700 dark:text-blue-300',
  PATCH: 'bg-violet-500/14 text-violet-700 dark:text-violet-300',
  DELETE: 'bg-rose-500/14 text-rose-700 dark:text-rose-300',
  HEAD: 'bg-slate-500/14 text-slate-700 dark:text-slate-300'
}

function renderStartFieldTypeIcon(type: WorkflowStartInputField['type']): ReactNode {
  switch (type) {
    case 'text-input':
      return (
        <Type size={12} className="shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
      )
    case 'paragraph':
      return (
        <AlignLeft
          size={12}
          className="shrink-0 text-blue-600 dark:text-blue-400"
          aria-hidden="true"
        />
      )
    case 'select':
      return (
        <ListFilter
          size={12}
          className="shrink-0 text-violet-600 dark:text-violet-400"
          aria-hidden="true"
        />
      )
    case 'number':
      return (
        <Hash size={12} className="shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
      )
    case 'checkbox':
      return (
        <CheckSquare
          size={12}
          className="shrink-0 text-emerald-600 dark:text-emerald-400"
          aria-hidden="true"
        />
      )
    case 'file':
      return (
        <FileText
          size={12}
          className="shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
      )
    case 'file-list':
      return (
        <Files
          size={12}
          className="shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
      )
    case 'json':
      return <Braces size={12} className="shrink-0 text-kumi-fg-muted" aria-hidden="true" />
  }
}

const NODE_CATALOG: readonly CanvasNodeCatalogItem<WorkflowDemoNodeData>[] = [
  {
    type: 'if-else',
    label: 'IF / ELSE',
    description: 'Route execution across conditional IF / ELIF / ELSE branches',
    category: 'Logic',
    icon: <GitBranch size={14} />,
    tone: 'info',
    accentColor: NODE_ACCENTS['if-else'],
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [
      { id: 'case-if', label: 'IF', side: 'right', inline: true },
      { id: 'else', label: 'ELSE', side: 'right', inline: true }
    ],
    createData: () => ({
      description: 'Branch by upstream variable conditions.',
      branches: [
        {
          id: 'case-if',
          logicalOperator: 'and',
          conditions: [{ id: 'c1', variable: 'code.severity', operator: 'is', value: 'high' }]
        }
      ]
    })
  },
  {
    type: 'iteration',
    variant: 'container',
    label: 'Iteration',
    description: 'Iterate child subflow over every item in an input array',
    category: 'Logic',
    icon: <Layers size={14} />,
    tone: 'info',
    accentColor: NODE_ACCENTS.iteration,
    defaultWidth: 400,
    defaultHeight: 236,
    resizable: true,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    scopedVariables: [
      { name: 'item', label: 'Current Item', type: 'any' },
      { name: 'index', label: 'Index', type: 'number' }
    ],
    outputsSchema: [{ name: 'output', label: 'Iteration Output', type: 'array' }],
    createData: () => ({
      description: 'Array batch subflow container with parallel & error policies.',
      iterationConfig: { ...DEFAULT_WORKFLOW_ITERATION_CONFIG, mode: 'iteration', parallel: true }
    })
  },
  {
    type: 'loop',
    variant: 'container',
    label: 'Loop',
    description: 'Repeat child subflow until break condition or max iterations',
    category: 'Logic',
    icon: <Repeat size={14} />,
    tone: 'info',
    accentColor: NODE_ACCENTS.loop,
    defaultWidth: 400,
    defaultHeight: 236,
    resizable: true,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    scopedVariables: [{ name: 'index', label: 'Loop Index', type: 'number' }],
    createData: () => ({
      description: 'Conditional loop subflow container.',
      iterationConfig: {
        ...DEFAULT_WORKFLOW_ITERATION_CONFIG,
        mode: 'loop',
        maxLoops: 10,
        loopVariables: [{ id: 'lv-1', name: 'attempt', type: 'number', value: '0' }]
      }
    })
  },
  {
    type: 'variable-aggregator',
    label: 'Variable Aggregator',
    description: 'Merge mutually exclusive branch outputs into one variable',
    category: 'Logic',
    icon: <GitMerge size={14} />,
    tone: 'accent',
    accentColor: NODE_ACCENTS['variable-aggregator'],
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [{ name: 'output', label: 'Merged Output', type: 'any' }],
    createData: () => ({
      description: 'Unify results from parallel or conditional paths.',
      aggregatorConfig: DEFAULT_WORKFLOW_AGGREGATOR_CONFIG
    })
  },
  {
    type: 'variable-assigner',
    label: 'Variable Assigner',
    description: 'Write, append, or increment conversation and loop variables',
    category: 'Logic',
    icon: <SlidersHorizontal size={14} />,
    tone: 'accent',
    accentColor: NODE_ACCENTS['variable-assigner'],
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    createData: () => ({
      description: 'Persist state updates to session variables.',
      assignerItems: [
        {
          id: 'as-1',
          targetVariable: 'conversation.escalation_count',
          operation: 'add',
          inputMode: 'constant',
          value: '1'
        }
      ]
    })
  },
  {
    type: 'code',
    label: 'Code',
    description: 'Run JavaScript or Python transformation with typed I/O',
    category: 'Transform & I/O',
    icon: <Code2 size={14} />,
    tone: 'success',
    accentColor: NODE_ACCENTS.code,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [{ name: 'result', label: 'Result', type: 'string' }],
    createData: () => ({
      description: 'Pure transformation step with typed input & output variables.',
      codeConfig: DEFAULT_WORKFLOW_CODE_CONFIG,
      errorConfig: DEFAULT_WORKFLOW_NODE_ERROR_CONFIG
    })
  },
  {
    type: 'http',
    label: 'HTTP Request',
    description: 'Call REST APIs with Auth, Params, Headers, Body & Timeout',
    category: 'Transform & I/O',
    icon: <Globe size={14} />,
    tone: 'warning',
    accentColor: NODE_ACCENTS.http,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      { name: 'status_code', label: 'Status Code', type: 'number' },
      { name: 'body', label: 'Response Body', type: 'string' },
      { name: 'headers', label: 'Response Headers', type: 'object' }
    ],
    createData: () => ({
      description: 'HTTP request with auth, retries, and error branch support.',
      httpConfig: DEFAULT_WORKFLOW_HTTP_CONFIG,
      errorConfig: DEFAULT_WORKFLOW_NODE_ERROR_CONFIG
    })
  },
  {
    type: 'template',
    label: 'Template Transform',
    description: 'Format structured text or markdown with {{variable}} chips',
    category: 'Transform & I/O',
    icon: <FileCode2 size={14} />,
    tone: 'warning',
    accentColor: NODE_ACCENTS.template,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [{ name: 'output', label: 'Rendered Text', type: 'string' }],
    createData: () => ({
      description: 'Compose reusable template payloads from upstream variables.',
      template: '{{code.summary}}'
    })
  },
  {
    type: 'end',
    label: 'End',
    description: 'Map upstream variables into the final workflow output',
    category: 'Transform & I/O',
    icon: <Flag size={14} />,
    tone: 'success',
    accentColor: NODE_ACCENTS.end,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    createData: () => ({
      description: 'Declare final output fields returned to the caller.',
      outputMappings: []
    })
  },
  {
    type: 'custom-hook',
    label: 'Custom Plugin Node',
    description: 'Host-registered custom extension (e.g. AI, DB, or ERP adapter)',
    category: 'Custom Extension',
    icon: <Puzzle size={14} />,
    tone: 'neutral',
    accentColor: NODE_ACCENTS['custom-hook'],
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [{ name: 'payload', label: 'Custom Payload', type: 'object' }],
    createData: () => ({
      description: 'Example of a host-defined custom node registered via createCanvasRegistry().',
      customEndpoint: 'plugin://host-extension/v1'
    })
  }
]

const INITIAL_NODES: readonly CanvasNode<WorkflowDemoNodeData>[] = [
  {
    id: 'start',
    type: 'start',
    title: 'Start',
    position: { x: 20, y: 120 },
    width: 240,
    tone: 'accent',
    accentColor: NODE_ACCENTS.start,
    icon: <Play size={13} fill="currentColor" />,
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: inputFieldsToOutputSchemas(INITIAL_START_FIELDS, 'start'),
    data: {
      description: 'Typed entry schema supporting text, select, number, checkbox, file & JSON.',
      startFields: INITIAL_START_FIELDS
    }
  },
  {
    id: 'code',
    type: 'code',
    title: 'Score & Normalize',
    position: { x: 296, y: 132 },
    width: 240,
    tone: 'success',
    accentColor: NODE_ACCENTS.code,
    icon: <Code2 size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: INITIAL_CODE_CONFIG.outputs.map((o) => ({
      name: o.name,
      label: o.name,
      type: o.type
    })),
    data: {
      description: 'Evaluate priority score & environment to classify severity.',
      codeConfig: INITIAL_CODE_CONFIG,
      errorConfig: { ...DEFAULT_WORKFLOW_NODE_ERROR_CONFIG, retryEnabled: false }
    }
  },
  {
    id: 'branch',
    type: 'if-else',
    title: 'Priority Router',
    position: { x: 572, y: 120 },
    width: 240,
    tone: 'info',
    accentColor: NODE_ACCENTS['if-else'],
    icon: <GitBranch size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [
      { id: 'case-if', label: 'IF', side: 'right', inline: true },
      { id: 'else', label: 'ELSE', side: 'right', inline: true }
    ],
    data: {
      description: 'Escalate high-severity production incidents to Pager webhook.',
      branches: [
        {
          id: 'case-if',
          logicalOperator: 'and',
          conditions: [
            { id: 'c1', variable: 'code.severity', operator: 'is', value: 'high' },
            { id: 'c2', variable: 'start.notify_oncall', operator: 'is', value: 'true' }
          ]
        }
      ]
    }
  },
  {
    id: 'http',
    type: 'http',
    title: 'Escalation Webhook',
    position: { x: 852, y: 18 },
    width: 240,
    tone: 'warning',
    accentColor: NODE_ACCENTS.http,
    icon: <Globe size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      { name: 'status_code', label: 'Status Code', type: 'number' },
      { name: 'body', label: 'Response Body', type: 'string' },
      { name: 'headers', label: 'Headers', type: 'object' }
    ],
    data: {
      description: 'Page on-call SRE via authenticated REST API with retry policy.',
      httpConfig: INITIAL_HTTP_CONFIG,
      errorConfig: {
        retryEnabled: true,
        maxRetries: 3,
        retryIntervalMs: 800,
        strategy: 'none',
        defaultValue: ''
      }
    }
  },
  {
    id: 'iter',
    type: 'iteration',
    variant: 'container',
    title: 'Batch Notify',
    position: { x: 852, y: 184 },
    width: 380,
    height: 228,
    resizable: true,
    tone: 'info',
    accentColor: NODE_ACCENTS.iteration,
    icon: <Layers size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    scopedVariables: [
      { name: 'item', label: 'Current Item', type: 'any' },
      { name: 'index', label: 'Index', type: 'number' }
    ],
    outputsSchema: [{ name: 'output', label: 'Batch Results', type: 'array' }],
    data: {
      description: 'Fan-out subflow iterating over incident attachments or notification targets.',
      iterationConfig: {
        ...DEFAULT_WORKFLOW_ITERATION_CONFIG,
        mode: 'iteration',
        inputVariable: 'sys.files',
        parallel: true,
        parallelNums: 5
      }
    }
  },
  {
    id: 'agg',
    type: 'variable-aggregator',
    title: 'Merge Branches',
    position: { x: 1292, y: 118 },
    width: 240,
    tone: 'accent',
    accentColor: NODE_ACCENTS['variable-aggregator'],
    icon: <GitMerge size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [{ name: 'output', label: 'Merged Result', type: 'string' }],
    data: {
      description: 'Collect active branch output into a single response variable.',
      aggregatorConfig: {
        groupEnabled: false,
        variables: ['http.body', 'iter.output'],
        groups: []
      }
    }
  },
  {
    id: 'end',
    type: 'end',
    title: 'End Output',
    position: { x: 1568, y: 118 },
    width: 240,
    tone: 'success',
    accentColor: NODE_ACCENTS.end,
    icon: <Flag size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    data: {
      description: 'Expose final structured workflow outputs to the caller.',
      outputMappings: [
        { id: 'om-1', name: 'severity', variableKey: 'code.severity' },
        { id: 'om-2', name: 'result', variableKey: 'agg.output' }
      ]
    }
  }
]

const INITIAL_EDGES = [
  { id: 'e1', source: 'start', sourcePort: 'out', target: 'code', targetPort: 'in' },
  { id: 'e2', source: 'code', sourcePort: 'out', target: 'branch', targetPort: 'in' },
  { id: 'e3', source: 'branch', sourcePort: 'case-if', target: 'http', targetPort: 'in' },
  { id: 'e4', source: 'branch', sourcePort: 'else', target: 'iter', targetPort: 'in' },
  { id: 'e5', source: 'http', sourcePort: 'out', target: 'agg', targetPort: 'in' },
  { id: 'e6', source: 'iter', sourcePort: 'out', target: 'agg', targetPort: 'in' },
  { id: 'e7', source: 'agg', sourcePort: 'out', target: 'end', targetPort: 'in' }
] as const

const canvasRegistry = createCanvasRegistry()
  .register<'start', WorkflowDemoNodeData>({
    type: 'start',
    label: 'Start',
    render: ({ node }) => {
      const fields = node.data.startFields ?? []
      return (
        <div className="space-y-1">
          {fields.slice(0, 5).map((field) => (
            <div
              key={field.id}
              className="flex h-6 items-center justify-between gap-1.5 rounded-md bg-kumi-surface-subtle/90 px-2 ring-1 ring-kumi-border/45 ring-inset"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Braces size={11} className="shrink-0 text-kumi-info" aria-hidden="true" />
                <span className="truncate font-mono text-[11px] font-medium text-kumi-fg">
                  {field.variable}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5">
                {field.hidden ? (
                  <span className="font-mono text-[8.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                    HIDDEN
                  </span>
                ) : field.required ? (
                  <span className="text-[8.5px] font-medium tracking-wider text-kumi-fg-muted uppercase">
                    REQUIRED
                  </span>
                ) : null}
                {renderStartFieldTypeIcon(field.type)}
              </span>
            </div>
          ))}
          {fields.length > 5 ? (
            <div className="px-1 text-[10px] font-medium text-kumi-fg-muted">
              +{fields.length - 5} more fields
            </div>
          ) : null}
        </div>
      )
    }
  })
  .register<'code', WorkflowDemoNodeData>({
    type: 'code',
    label: 'Code',
    render: ({ node }) => {
      const cfg = node.data.codeConfig ?? DEFAULT_WORKFLOW_CODE_CONFIG
      const isPython = cfg.language === 'python3'
      return (
        <div className="space-y-1">
          <div className="flex h-6 items-center justify-between gap-2 rounded-md bg-kumi-surface-subtle/90 px-2 text-[10.5px] ring-1 ring-kumi-border/45 ring-inset">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wide text-emerald-700 dark:text-emerald-300">
                {isPython ? 'PY' : 'JS'}
              </span>
              <span className="truncate font-medium text-kumi-fg">
                {isPython ? 'Python 3' : 'JavaScript'}
              </span>
            </span>
            <span className="shrink-0 font-mono text-[9.5px] text-kumi-fg-muted">
              {cfg.inputs.length} in · {cfg.outputs.length} out
            </span>
          </div>
          {cfg.outputs.slice(0, 3).map((out) => (
            <div
              key={out.id}
              className="flex h-6 items-center justify-between gap-1.5 rounded-md bg-kumi-surface-subtle/65 px-2 ring-1 ring-kumi-border/35 ring-inset"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Braces
                  size={10.5}
                  className="shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span className="truncate font-mono text-[10.5px] font-medium text-kumi-fg">
                  {out.name}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[9.5px] text-kumi-fg-muted">{out.type}</span>
            </div>
          ))}
        </div>
      )
    }
  })
  .register<'if-else', WorkflowDemoNodeData>({
    type: 'if-else',
    label: 'IF / ELSE',
    render: ({ node, renderPort }) => {
      const firstBranch = node.data.branches?.[0]
      const conditions = firstBranch?.conditions ?? []
      return (
        <div className="space-y-1.5">
          <div className="space-y-1">
            <div className="relative flex h-6 items-center justify-between px-1">
              <span className="font-mono text-[9.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                CASE 1
              </span>
              <span className="text-[11px] font-semibold tracking-wide text-kumi-fg">IF</span>
              {renderPort('case-if', 'output')}
            </div>
            {conditions.length === 0 ? (
              <div className="flex h-6 items-center rounded-md bg-kumi-surface-subtle/80 px-2 text-[10px] text-kumi-fg-muted ring-1 ring-kumi-border/40 ring-inset">
                Condition not set
              </div>
            ) : (
              <div className="space-y-1">
                {conditions.slice(0, 2).map((cond, idx) => (
                  <div key={cond.id} className="space-y-1">
                    <div className="flex h-6 items-center gap-1.5 rounded-md bg-kumi-surface-subtle/90 px-2 font-mono text-[10px] ring-1 ring-kumi-border/45 ring-inset">
                      <Braces size={10} className="shrink-0 text-kumi-info" aria-hidden="true" />
                      <span className="min-w-0 truncate font-medium text-kumi-fg">
                        {cond.variable.split('.').at(-1) || 'var'}
                      </span>
                      <span className="shrink-0 text-kumi-fg-muted">{cond.operator}</span>
                      <span className="min-w-0 truncate font-semibold text-kumi-fg">
                        {cond.value || '""'}
                      </span>
                    </div>
                    {idx < Math.min(conditions.length, 2) - 1 ? (
                      <div className="flex justify-end pe-1">
                        <span className="rounded bg-kumi-surface px-1.5 py-0.25 font-mono text-[8.5px] font-bold tracking-wider text-kumi-ring uppercase ring-1 ring-kumi-border/70">
                          {(firstBranch?.logicalOperator ?? 'and').toUpperCase()}
                        </span>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="relative flex h-6 items-center justify-between rounded-md bg-kumi-surface-subtle/60 px-2 ring-1 ring-kumi-border/35 ring-inset">
            <span className="text-[9.5px] text-kumi-fg-muted">Fallback path</span>
            <span className="text-[11px] font-semibold tracking-wide text-kumi-fg-muted">ELSE</span>
            {renderPort('else', 'output')}
          </div>
        </div>
      )
    }
  })
  .register<'http', WorkflowDemoNodeData>({
    type: 'http',
    label: 'HTTP Request',
    render: ({ node, renderPort }) => {
      const cfg = node.data.httpConfig ?? DEFAULT_WORKFLOW_HTTP_CONFIG
      const hasFailBranch = node.data.errorConfig?.strategy === 'fail-branch'
      const methodClasses =
        HTTP_METHOD_BADGE_CLASSES[cfg.method] ?? 'bg-kumi-ring/15 text-kumi-ring'
      return (
        <div className="space-y-1">
          <div className="flex min-h-7 items-center gap-1.5 rounded-md bg-kumi-surface-subtle/90 p-1 ring-1 ring-kumi-border/45 ring-inset">
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-wide ring-1 ring-current/15 ring-inset ${methodClasses}`}
            >
              {cfg.method}
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-kumi-fg">
              {cfg.url || 'https://…'}
            </span>
          </div>
          <div className="flex h-5.5 items-center justify-between gap-1.5 rounded-md bg-kumi-surface-subtle/55 px-2 font-mono text-[9.5px] text-kumi-fg-muted ring-1 ring-kumi-border/30 ring-inset">
            <span className="truncate">
              {node.data.errorConfig?.retryEnabled
                ? `Retry ×${node.data.errorConfig.maxRetries}`
                : 'No retry'}
            </span>
            <span className="shrink-0">
              {cfg.auth.type === 'api-key' ? 'Bearer Auth' : 'Public'}
            </span>
          </div>
          {hasFailBranch ? (
            <div className="relative flex h-6 items-center justify-between rounded-md border border-amber-500/35 bg-amber-500/10 px-2 text-[9.5px] font-semibold text-amber-700 dark:text-amber-300">
              <span className="tracking-wide">ON FAIL</span>
              <span className="font-normal">Error branch</span>
              {renderPort('on-fail', 'output')}
            </div>
          ) : null}
        </div>
      )
    }
  })
  .register<'template', WorkflowDemoNodeData>({
    type: 'template',
    label: 'Template Transform',
    render: ({ node }) => {
      const tpl = node.data.template ?? ''
      const varMatches = tpl.match(/\{\{[^}]+\}\}/g) ?? []
      return (
        <div className="space-y-1">
          <div className="flex items-center justify-between px-0.5 text-[9.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
            <span>Template</span>
            <span className="font-mono font-medium normal-case">
              {varMatches.length} {varMatches.length === 1 ? 'var' : 'vars'}
            </span>
          </div>
          <div className="rounded-md bg-kumi-surface-subtle/90 px-2 py-1.5 font-mono text-[10px] leading-snug text-kumi-fg ring-1 ring-kumi-border/45 ring-inset">
            <p className="m-0 line-clamp-2">{tpl || 'No template configured'}</p>
          </div>
        </div>
      )
    }
  })
  .register<'variable-aggregator', WorkflowDemoNodeData>({
    type: 'variable-aggregator',
    label: 'Variable Aggregator',
    render: ({ node }) => {
      const vars = node.data.aggregatorConfig?.variables ?? []
      return (
        <div className="space-y-1">
          {vars.length === 0 ? (
            <div className="flex h-6 items-center rounded-md bg-kumi-surface-subtle/65 px-2 text-[10px] text-kumi-fg-muted ring-1 ring-kumi-border/35 ring-inset">
              No branch variables selected
            </div>
          ) : (
            vars.slice(0, 3).map((v) => {
              const [owner, fieldName] = v.includes('.') ? v.split('.', 2) : ['', v]
              return (
                <div
                  key={v}
                  className="flex h-6 items-center gap-1.5 rounded-md bg-kumi-surface-subtle/90 px-2 font-mono text-[10px] ring-1 ring-kumi-border/45 ring-inset"
                >
                  <Braces size={10.5} className="shrink-0 text-kumi-info" aria-hidden="true" />
                  {owner ? (
                    <>
                      <span className="shrink-0 text-kumi-fg-muted">{owner}</span>
                      <span className="shrink-0 text-kumi-border-strong">/</span>
                    </>
                  ) : null}
                  <span className="min-w-0 truncate font-medium text-kumi-fg">{fieldName}</span>
                </div>
              )
            })
          )}
        </div>
      )
    }
  })
  .register<'variable-assigner', WorkflowDemoNodeData>({
    type: 'variable-assigner',
    label: 'Variable Assigner',
    render: ({ node }) => {
      const items = node.data.assignerItems ?? []
      return (
        <div className="flex h-6 items-center justify-between rounded-md bg-kumi-surface-subtle/85 px-2 text-[10px] text-kumi-fg-muted ring-1 ring-kumi-border/45 ring-inset">
          <span className="font-medium text-kumi-fg">Write State</span>
          <span className="font-mono">
            {items.length} {items.length === 1 ? 'var' : 'vars'}
          </span>
        </div>
      )
    }
  })
  .register<'iteration', WorkflowDemoNodeData>({
    type: 'iteration',
    label: 'Iteration',
    render: ({ node }) => {
      const cfg = node.data.iterationConfig ?? DEFAULT_WORKFLOW_ITERATION_CONFIG
      return (
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-kumi-fg-muted">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
            <Braces size={10.5} className="shrink-0 text-kumi-info" aria-hidden="true" />
            <span className="truncate font-mono text-[10px] text-kumi-fg">
              {cfg.inputVariable || 'unassigned'}
            </span>
          </span>
          <span className="shrink-0 rounded-full border border-amber-500/35 bg-amber-500/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wide text-amber-700 uppercase dark:text-amber-300">
            {cfg.parallel ? `Parallel ×${cfg.parallelNums ?? 5}` : 'Sequential'}
          </span>
        </div>
      )
    }
  })
  .register<'loop', WorkflowDemoNodeData>({
    type: 'loop',
    label: 'Loop',
    render: ({ node }) => {
      const cfg = node.data.iterationConfig ?? DEFAULT_WORKFLOW_ITERATION_CONFIG
      return (
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-kumi-fg-muted">
          <span className="font-mono text-[10px]">{cfg.loopVariables?.length ?? 0} loop vars</span>
          <span className="shrink-0 rounded-full border border-sky-500/35 bg-sky-500/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wide text-sky-700 uppercase dark:text-sky-300">
            Max {cfg.maxLoops ?? 10}
          </span>
        </div>
      )
    }
  })
  .register<'end', WorkflowDemoNodeData>({
    type: 'end',
    label: 'End',
    render: ({ node }) => {
      const mappings = node.data.outputMappings ?? []
      return (
        <div className="space-y-1">
          {mappings.map((item) => (
            <div
              key={item.id}
              className="flex h-6 items-center justify-between gap-2 rounded-md bg-kumi-surface-subtle/90 px-2 text-[10px] ring-1 ring-kumi-border/45 ring-inset"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Braces
                  size={10.5}
                  className="shrink-0 text-teal-600 dark:text-teal-400"
                  aria-hidden="true"
                />
                <span className="truncate font-mono font-medium text-kumi-fg">{item.name}</span>
              </span>
              <span className="max-w-[104px] shrink-0 truncate rounded bg-kumi-surface px-1.5 py-0.5 font-mono text-[9.5px] text-kumi-fg-muted ring-1 ring-kumi-border/55 ring-inset">
                {item.variableKey || '—'}
              </span>
            </div>
          ))}
        </div>
      )
    }
  })
  .register<'custom-hook', WorkflowDemoNodeData>({
    type: 'custom-hook',
    label: 'Custom Plugin Node',
    render: ({ node }) => (
      <div className="truncate rounded-md border border-dashed border-kumi-border bg-kumi-surface-subtle/60 px-2 py-1 font-mono text-[10px] text-kumi-fg-muted">
        {node.data.customEndpoint ?? 'plugin://host-extension/v1'}
      </div>
    )
  })

export function WorkflowCanvasDemo(): ReactNode {
  const controller = useMemo(
    () =>
      createCanvasController({
        initialNodes: INITIAL_NODES,
        initialEdges: INITIAL_EDGES,
        initialViewport: { x: 24, y: 40, zoom: 0.72 }
      }),
    []
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )

  const [sideOverlay, setSideOverlay] = useState<StudioSideOverlay>('none')
  const [envTab, setEnvTab] = useState<'env' | 'conversation'>('env')
  const [varsOpen, setVarsOpen] = useState(false)
  const [drawerTab, setDrawerTab] = useState<'settings' | 'last-run'>('settings')
  const [envVariables, setEnvVariables] = useState<readonly WorkflowEnvVariable[]>(INITIAL_ENV_VARS)
  const [convVariables, setConvVariables] =
    useState<readonly WorkflowEnvVariable[]>(INITIAL_CONV_VARS)
  const [mockOverrides, setMockOverrides] = useState<Readonly<Record<string, unknown>>>({})
  const [activeWorkflowRun, setActiveWorkflowRun] = useState<WorkflowRunRecord | null>(null)
  const [runHistory, setRunHistory] = useState<readonly WorkflowRunRecord[]>([])
  const [lastRunByNode, setLastRunByNode] = useState<
    Readonly<Record<string, WorkflowRunRecord | null>>
  >({})
  const [dslCopied, setDslCopied] = useState(false)
  const runTimersRef = useRef<number[]>([])

  const clearRunTimers = useCallback(() => {
    for (const timer of runTimersRef.current) {
      window.clearTimeout(timer)
    }
    runTimersRef.current = []
  }, [])

  useEffect(() => () => clearRunTimers(), [clearRunTimers])

  const selectedNode = useMemo(() => {
    const id = snapshot.selectedNodeIds[0]
    return id ? (snapshot.nodes.find((n) => n.id === id) ?? null) : null
  }, [snapshot.nodes, snapshot.selectedNodeIds])

  const selectedData: WorkflowDemoNodeData =
    (selectedNode?.data as WorkflowDemoNodeData | undefined) ?? {}

  const startNode = useMemo(
    () => snapshot.nodes.find((n) => n.type === 'start') ?? null,
    [snapshot.nodes]
  )
  const startFields = useMemo<readonly WorkflowStartInputField[]>(
    () =>
      (startNode?.data as WorkflowDemoNodeData | undefined)?.startFields ?? INITIAL_START_FIELDS,
    [startNode]
  )
  const runInputFields = useMemo(() => inputFieldsToRunFields(startFields), [startFields])

  const patchSelectedData = useCallback(
    (patch: Partial<WorkflowDemoNodeData>, extraNodePatch?: Partial<CanvasNode>) => {
      if (!selectedNode) return
      controller.updateNode(selectedNode.id, {
        ...extraNodePatch,
        data: { ...selectedData, ...patch }
      })
    },
    [controller, selectedData, selectedNode]
  )

  const handleStartFieldsChange = useCallback(
    (nextFields: readonly WorkflowStartInputField[]) => {
      if (!selectedNode) return
      const nextOutputs = inputFieldsToOutputSchemas(nextFields, selectedNode.id)
      patchSelectedData({ startFields: nextFields }, { outputsSchema: nextOutputs })
    },
    [patchSelectedData, selectedNode]
  )

  const handleCodeConfigChange = useCallback(
    (nextConfig: WorkflowCodeConfig) => {
      const nextOutputs: readonly WorkflowNodeOutputSchema[] = nextConfig.outputs.map((out) => ({
        name: out.name,
        label: out.name,
        type: out.type
      }))
      patchSelectedData({ codeConfig: nextConfig }, { outputsSchema: nextOutputs })
    },
    [patchSelectedData]
  )

  const handleErrorConfigChange = useCallback(
    (nextError: WorkflowNodeErrorConfig) => {
      if (!selectedNode) return
      const baseOutputs = (selectedNode.outputs ?? []).filter((p) => p.id !== 'on-fail')
      const nextOutputs =
        nextError.strategy === 'fail-branch'
          ? [
              ...baseOutputs,
              { id: 'on-fail', label: 'ON FAIL', side: 'right' as const, inline: true }
            ]
          : baseOutputs
      patchSelectedData({ errorConfig: nextError }, { outputs: nextOutputs })
    },
    [patchSelectedData, selectedNode]
  )

  const globalVariables = useMemo<readonly WorkflowVariableDefinition[]>(
    () => [
      ...SYSTEM_VARIABLES.map((sys) => ({
        key: sys.key,
        name: sys.key.replace(/^sys\./, ''),
        label: sys.key,
        type: sys.type,
        scope: 'sys' as const,
        description: sys.description
      })),
      ...envVariables.map((env) => ({
        key: `env.${env.name}`,
        name: env.name,
        label: env.name,
        type: (env.valueType === 'number' ? 'number' : 'string') as 'string' | 'number',
        scope: 'env' as const,
        secret: env.valueType === 'secret',
        value: env.value,
        description: env.description
      })),
      ...convVariables.map((conv) => ({
        key: `conversation.${conv.name}`,
        name: conv.name,
        label: conv.name,
        type: (conv.valueType === 'number'
          ? 'number'
          : conv.valueType === 'object'
            ? 'object'
            : conv.valueType === 'array'
              ? 'array'
              : 'string') as 'string' | 'number' | 'object' | 'array',
        scope: 'conversation' as const,
        value: conv.value,
        description: conv.description
      }))
    ],
    [convVariables, envVariables]
  )

  const runtimeValues = useMemo<Readonly<Record<string, unknown>>>(() => {
    const base: Record<string, unknown> = {
      'sys.user_id': 'usr_8472',
      'sys.workflow_id': 'wf_incident_triage',
      'sys.workflow_run_id': activeWorkflowRun?.id ?? 'run_preview',
      'code.severity': 'high',
      'code.summary': '[PRODUCTION] Checkout webhook timing out in EU region (score 8/10)',
      'http.status_code': 202,
      'http.body': '{"ticketId":"INC-4829","status":"paged"}',
      'iter.output': ['[PRODUCTION] Checkout webhook timing out — notified #sre-triage'],
      'agg.output': '{"ticketId":"INC-4829","status":"paged"}'
    }
    for (const field of startFields) {
      base[`start.${field.variable}`] = field.defaultValue ?? ''
    }
    for (const env of envVariables) {
      base[`env.${env.name}`] = env.value
    }
    for (const conv of convVariables) {
      base[`conversation.${conv.name}`] = conv.value
    }
    return { ...base, ...mockOverrides }
  }, [activeWorkflowRun?.id, convVariables, envVariables, mockOverrides, startFields])

  const overriddenKeys = useMemo(() => new Set(Object.keys(mockOverrides)), [mockOverrides])

  const upstreamGroups = useMemo(
    () =>
      selectedNode
        ? resolveUpstreamVariables({
            nodeId: selectedNode.id,
            nodes: snapshot.nodes,
            edges: snapshot.edges,
            globalVariables,
            runtimeValues,
            overriddenKeys
          })
        : [],
    [globalVariables, overriddenKeys, runtimeValues, selectedNode, snapshot.edges, snapshot.nodes]
  )

  const conversationTargetGroups = useMemo(
    () => [
      {
        id: 'conversation-vars',
        title: 'Conversation Variables',
        scope: 'conversation' as const,
        variables: globalVariables.filter((v) => v.scope === 'conversation')
      }
    ],
    [globalVariables]
  )

  const inspectorGroups = useMemo(
    () =>
      resolveUpstreamVariables({
        nodeId: 'end',
        nodes: snapshot.nodes,
        edges: snapshot.edges,
        globalVariables,
        runtimeValues,
        overriddenKeys
      }),
    [globalVariables, overriddenKeys, runtimeValues, snapshot.edges, snapshot.nodes]
  )

  const validationIssues = useMemo(
    () =>
      validateWorkflowGraph({
        nodes: snapshot.nodes,
        edges: snapshot.edges,
        entryNodeTypes: ['start'],
        terminalNodeTypes: ['end'],
        globalVariables
      }),
    [globalVariables, snapshot.edges, snapshot.nodes]
  )

  const issueCounts = useMemo(() => {
    let errors = 0
    let warnings = 0
    const byNode: Record<string, CanvasNodeIssueSummary> = {}
    for (const issue of validationIssues) {
      if (issue.severity === 'error') errors += 1
      else warnings += 1
      if (issue.nodeId) {
        const prev = byNode[issue.nodeId] ?? { errors: 0, warnings: 0 }
        byNode[issue.nodeId] = {
          errors: prev.errors + (issue.severity === 'error' ? 1 : 0),
          warnings: prev.warnings + (issue.severity === 'warning' ? 1 : 0)
        }
      }
    }
    return { errors, warnings, byNode }
  }, [validationIssues])

  const handleRunStep = useCallback(
    (targetNode?: CanvasNode) => {
      const node = targetNode ?? selectedNode
      if (!node) return
      const stepRun: WorkflowRunRecord = {
        id: `step-${Date.now().toString(36).slice(-4)}`,
        mode: 'single-step',
        status: 'success',
        targetNodeId: node.id,
        targetNodeTitle: node.title,
        startedAt: new Date().toISOString(),
        durationMs: 145,
        inputs: { nodeId: node.id, type: node.type },
        outputs: { status: 'ok', executedNode: node.title },
        steps: [
          {
            id: `s-${node.id}`,
            nodeId: node.id,
            title: node.title,
            nodeType: node.type,
            status: 'success',
            startOffsetMs: 0,
            durationMs: 145,
            inputs: { nodeId: node.id },
            outputs: { status: 'ok' }
          }
        ]
      }
      controller.setNodeStatus(node.id, 'success', { durationMs: 145 })
      setLastRunByNode((prev) => ({ ...prev, [node.id]: stepRun }))
      setDrawerTab('last-run')
    },
    [controller, selectedNode]
  )

  const handleStopWorkflow = useCallback(() => {
    clearRunTimers()
    for (const node of controller.getSnapshot().nodes) {
      if (node.status === 'running') controller.setNodeStatus(node.id, 'idle')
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
      const title =
        typeof inputs?.request_title === 'string' && inputs.request_title.trim()
          ? inputs.request_title
          : 'Checkout webhook timing out in EU region'
      const env = typeof inputs?.environment === 'string' ? inputs.environment : 'production'
      const score = typeof inputs?.priority_score === 'number' ? inputs.priority_score : 8
      const notify = typeof inputs?.notify_oncall === 'boolean' ? inputs.notify_oncall : true
      const escalate = env === 'production' && score >= 7 && notify

      const planSteps: readonly {
        readonly nodeId: string
        readonly edgeIn?: string
        readonly title: string
        readonly nodeType: string
        readonly durationMs: number
        readonly outputs: Record<string, unknown>
      }[] = [
        {
          nodeId: 'start',
          title: 'Start',
          nodeType: 'start',
          durationMs: 12,
          outputs: {
            request_title: title,
            environment: env,
            priority_score: score,
            notify_oncall: notify,
            attachment: inputs?.attachment ?? null
          }
        },
        {
          nodeId: 'code',
          edgeIn: 'e1',
          title: 'Score & Normalize',
          nodeType: 'code',
          durationMs: 38,
          outputs: {
            severity: escalate ? 'high' : 'normal',
            summary: `[${env.toUpperCase()}] ${title} (score ${score}/10)`
          }
        },
        {
          nodeId: 'branch',
          edgeIn: 'e2',
          title: 'Priority Router',
          nodeType: 'if-else',
          durationMs: 9,
          outputs: { matchedBranch: escalate ? 'IF (Escalate)' : 'ELSE (Batch Notify)' }
        },
        escalate
          ? {
              nodeId: 'http',
              edgeIn: 'e3',
              title: 'Escalation Webhook',
              nodeType: 'http',
              durationMs: 214,
              outputs: { status_code: 202, body: '{"ticketId":"INC-4829","status":"paged"}' }
            }
          : {
              nodeId: 'iter',
              edgeIn: 'e4',
              title: 'Batch Notify',
              nodeType: 'iteration',
              durationMs: 42,
              outputs: {
                output: [`Batch notification queued: [${env.toUpperCase()}] ${title}`]
              }
            },
        {
          nodeId: 'agg',
          edgeIn: escalate ? 'e5' : 'e6',
          title: 'Merge Branches',
          nodeType: 'variable-aggregator',
          durationMs: 8,
          outputs: {
            output: escalate
              ? '{"ticketId":"INC-4829","status":"paged"}'
              : `Batch notification queued: [${env.toUpperCase()}] ${title}`
          }
        },
        {
          nodeId: 'end',
          edgeIn: 'e7',
          title: 'End Output',
          nodeType: 'end',
          durationMs: 6,
          outputs: {
            severity: escalate ? 'high' : 'normal',
            result: escalate
              ? '{"ticketId":"INC-4829","status":"paged"}'
              : `Batch notification queued: [${env.toUpperCase()}] ${title}`
          }
        }
      ]

      for (const node of controller.getSnapshot().nodes) {
        controller.setNodeStatus(node.id, 'idle')
      }
      for (const edge of controller.getSnapshot().edges) {
        controller.updateEdge(edge.id, { status: 'idle', animated: false })
      }
      controller.updateEdge(escalate ? 'e4' : 'e3', { status: 'skipped', animated: false })
      controller.updateEdge(escalate ? 'e6' : 'e5', { status: 'skipped', animated: false })

      setActiveWorkflowRun({
        id: runId,
        mode: 'workflow',
        status: 'running',
        startedAt: startIso,
        inputs: {
          request_title: title,
          environment: env,
          priority_score: score,
          notify_oncall: notify,
          ...(inputs?.attachment ? { attachment: inputs.attachment } : {})
        },
        steps: []
      })

      let elapsed = 0
      const completedSteps: WorkflowRunStep[] = []

      planSteps.forEach((plan, index) => {
        const startDelay = index * 280
        const finishDelay = startDelay + 230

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
            prev ? { ...prev, steps: [...completedSteps, runningStep] } : null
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
            outputs: plan.outputs,
            startedAt: new Date().toISOString()
          }
          elapsed += plan.durationMs
          completedSteps.push(doneStep)
          const isLast = index === planSteps.length - 1
          const nextRecord: WorkflowRunRecord = {
            id: runId,
            mode: 'workflow',
            status: isLast ? 'success' : 'running',
            startedAt: startIso,
            durationMs: elapsed,
            inputs: {
              request_title: title,
              environment: env,
              priority_score: score,
              notify_oncall: notify,
              ...(inputs?.attachment ? { attachment: inputs.attachment } : {})
            },
            outputs: isLast ? plan.outputs : undefined,
            steps: [...completedSteps]
          }
          setActiveWorkflowRun(nextRecord)
          if (isLast) {
            setRunHistory((prev) => [nextRecord, ...prev].slice(0, 6))
          }
        }, finishDelay)

        runTimersRef.current.push(tStart, tFinish)
      })
    },
    [clearRunTimers, controller]
  )

  const handleExportDsl = useCallback(() => {
    const payload = JSON.stringify(
      {
        graph: controller.serialize(),
        environment_variables: envVariables,
        conversation_variables: convVariables
      },
      null,
      2
    )
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(payload).catch(() => undefined)
    }
    setDslCopied(true)
    window.setTimeout(() => setDslCopied(false), 1600)
  }, [controller, convVariables, envVariables])

  const selectedNextSteps = useMemo<readonly WorkflowNodeDrawerNextStep[] | undefined>(() => {
    if (!selectedNode || selectedNode.type === 'end' || drawerTab !== 'settings') {
      return undefined
    }
    const nodeById = new Map(snapshot.nodes.map((n) => [n.id, n]))
    const portLabelsById = new Map((selectedNode.outputs ?? []).map((p) => [p.id, p.label ?? p.id]))
    const steps: WorkflowNodeDrawerNextStep[] = []
    for (const edge of snapshot.edges) {
      if (edge.source !== selectedNode.id) continue
      const target = nodeById.get(edge.target)
      if (!target) continue
      const branchLabel =
        edge.sourcePort !== 'out'
          ? (portLabelsById.get(edge.sourcePort) ?? edge.sourcePort)
          : undefined
      steps.push({
        id: target.id,
        title: target.title,
        ...(branchLabel ? { branchLabel } : {}),
        icon: target.icon,
        accentColor: NODE_ACCENTS[target.type],
        onSelect: () => controller.selectNodes([target.id])
      })
    }
    return steps
  }, [controller, drawerTab, selectedNode, snapshot.edges, snapshot.nodes])

  const isWorkflowRunning = activeWorkflowRun?.status === 'running'
  const showNodeDrawer = Boolean(selectedNode) && sideOverlay === 'none'
  const hasRightOverlay = showNodeDrawer || sideOverlay !== 'none'
  const canvasViewportPadding = useMemo(
    () => ({
      left: 64,
      top: 64,
      bottom: varsOpen ? 248 : 24,
      right: hasRightOverlay ? 452 : 24
    }),
    [hasRightOverlay, varsOpen]
  )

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
          viewportPadding={canvasViewportPadding}
          issueCountByNodeId={issueCounts.byNode}
          onRunNode={(node) => handleRunStep(node)}
          onNodeClick={() => {
            setSideOverlay('none')
            setVarsOpen(false)
          }}
          topStartOverlay={
            <div className="inline-flex items-center gap-2 rounded-kumi-lg border border-kumi-border bg-kumi-surface/92 px-3 py-1.5 text-xs shadow-sm backdrop-blur-md">
              <Workflow size={13.5} className="text-kumi-ring" aria-hidden="true" />
              <span className="font-semibold tracking-tight text-kumi-fg">
                Incident Triage Pipeline
              </span>
              <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                {snapshot.nodes.length} nodes
              </span>
            </div>
          }
          topEndOverlay={
            <WorkflowToolbar
              appearance="floating"
              running={isWorkflowRunning}
              onRun={() => {
                controller.clearSelection()
                setVarsOpen(false)
                setSideOverlay('run')
                handleRunWorkflow()
              }}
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
              envCount={envVariables.length + convVariables.length}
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
              trailing={
                <button
                  type="button"
                  onClick={handleExportDsl}
                  title="Copy serialized workflow DSL JSON"
                  className="inline-flex h-7 items-center gap-1 rounded-kumi-sm px-2 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  {dslCopied ? (
                    <Check size={12.5} className="text-kumi-success" />
                  ) : (
                    <Download size={12.5} />
                  )}
                  <span>{dslCopied ? 'Copied DSL' : 'DSL'}</span>
                </button>
              }
            />
          }
          className="h-full border-0"
        />

        {/* Right Floating Panel Layer: Node Drawer / Workflow Run Panel / Checklist / ENV & CONV */}
        {showNodeDrawer && selectedNode ? (
          <div className="pointer-events-none absolute top-[62px] end-3.5 bottom-3.5 z-20 flex max-w-[calc(100%-28px)] justify-end">
            <WorkflowNodeDrawer
              nodeId={selectedNode.id}
              appearance="floating"
              resizable
              defaultWidth={432}
              minWidth={356}
              maxWidth={640}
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
                  onSelect: () => controller.removeNodes([selectedNode.id])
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
              nextSteps={selectedNextSteps}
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
              ) : selectedNode.type === 'start' ? (
                <WorkflowInputFieldEditor
                  fields={selectedData.startFields ?? []}
                  onChange={handleStartFieldsChange}
                  systemVariables={SYSTEM_VARIABLES}
                />
              ) : selectedNode.type === 'code' ? (
                <>
                  <WorkflowCodeConfigEditor
                    value={selectedData.codeConfig ?? DEFAULT_WORKFLOW_CODE_CONFIG}
                    onChange={handleCodeConfigChange}
                    variableGroups={upstreamGroups}
                  />
                  <WorkflowErrorHandlingSection
                    value={selectedData.errorConfig ?? DEFAULT_WORKFLOW_NODE_ERROR_CONFIG}
                    onChange={handleErrorConfigChange}
                    collapsible
                    defaultOpen={false}
                  />
                </>
              ) : selectedNode.type === 'if-else' ? (
                <WorkflowSection
                  title="Routing Conditions"
                  hint="Evaluate IF / ELIF branches in order; click AND/OR pill to toggle logic"
                >
                  <WorkflowConditionBuilder
                    branches={selectedData.branches ?? []}
                    onChange={(branches) => patchSelectedData({ branches })}
                    variableGroups={upstreamGroups}
                  />
                </WorkflowSection>
              ) : selectedNode.type === 'http' ? (
                <>
                  <WorkflowHttpConfigEditor
                    value={selectedData.httpConfig ?? DEFAULT_WORKFLOW_HTTP_CONFIG}
                    onChange={(httpConfig) => patchSelectedData({ httpConfig })}
                    variableGroups={upstreamGroups}
                  />
                  <WorkflowErrorHandlingSection
                    value={selectedData.errorConfig ?? DEFAULT_WORKFLOW_NODE_ERROR_CONFIG}
                    onChange={handleErrorConfigChange}
                    collapsible
                    defaultOpen
                  />
                </>
              ) : selectedNode.type === 'template' ? (
                <WorkflowSection
                  title="Template Expression"
                  hint="Type / or { to insert upstream variable chips"
                >
                  <WorkflowTemplateEditor
                    value={selectedData.template ?? ''}
                    onChange={(template) => patchSelectedData({ template })}
                    variableGroups={upstreamGroups}
                    placeholder="Compose output with {{node.var}}…"
                  />
                </WorkflowSection>
              ) : selectedNode.type === 'iteration' || selectedNode.type === 'loop' ? (
                <WorkflowIterationConfigEditor
                  value={
                    selectedData.iterationConfig ?? {
                      ...DEFAULT_WORKFLOW_ITERATION_CONFIG,
                      mode: selectedNode.type === 'loop' ? 'loop' : 'iteration'
                    }
                  }
                  onChange={(iterationConfig) => patchSelectedData({ iterationConfig })}
                  variableGroups={upstreamGroups}
                />
              ) : selectedNode.type === 'variable-aggregator' ? (
                <WorkflowVariableAggregatorEditor
                  value={selectedData.aggregatorConfig ?? DEFAULT_WORKFLOW_AGGREGATOR_CONFIG}
                  onChange={(aggregatorConfig) => patchSelectedData({ aggregatorConfig })}
                  variableGroups={upstreamGroups}
                />
              ) : selectedNode.type === 'variable-assigner' ? (
                <WorkflowVariableAssignerEditor
                  items={selectedData.assignerItems ?? []}
                  onChange={(assignerItems) => patchSelectedData({ assignerItems })}
                  targetVariableGroups={conversationTargetGroups}
                  sourceVariableGroups={upstreamGroups}
                />
              ) : selectedNode.type === 'end' ? (
                <WorkflowOutputMappingEditor
                  items={selectedData.outputMappings ?? []}
                  onChange={(outputMappings) => patchSelectedData({ outputMappings })}
                  variableGroups={upstreamGroups}
                />
              ) : (
                <WorkflowSection
                  title="Custom Extension Config"
                  hint="Host apps register any custom domain node (e.g. AI, DB, ERP) via createCanvasRegistry()."
                >
                  <WorkflowTemplateEditor
                    value={selectedData.customEndpoint ?? 'plugin://host-extension/v1'}
                    onChange={(customEndpoint) => patchSelectedData({ customEndpoint })}
                    variableGroups={upstreamGroups}
                    placeholder="plugin://…"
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
              inputFields={runInputFields}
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
              className="pointer-events-auto h-full w-[420px]"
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
              className="pointer-events-auto h-full w-[368px]"
            />
          </div>
        ) : sideOverlay === 'env' ? (
          <div className="pointer-events-none absolute top-[62px] end-3.5 bottom-3.5 z-20 flex max-w-[calc(100%-28px)] justify-end">
            <WorkflowEnvPanel
              appearance="floating"
              scope={envTab}
              variables={envTab === 'env' ? envVariables : convVariables}
              onVariablesChange={envTab === 'env' ? setEnvVariables : setConvVariables}
              onClose={() => setSideOverlay('none')}
              headerExtra={
                <div className="inline-flex items-center rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setEnvTab('env')}
                    className={`rounded-xs px-2 py-0.5 font-medium transition-colors ${
                      envTab === 'env'
                        ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                        : 'text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    ENV ({envVariables.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnvTab('conversation')}
                    className={`rounded-xs px-2 py-0.5 font-medium transition-colors ${
                      envTab === 'conversation'
                        ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                        : 'text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    CONV ({convVariables.length})
                  </button>
                </div>
              }
              className="pointer-events-auto h-full w-[392px]"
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
