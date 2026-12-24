// Authentic Beacon SaaS Workflow Studio presets (Support Triage & RAG, Batch Invoice Processing with Iteration container, Incident Auto-Responder, Webhook Enrichment & Retry Loop).
import type {
  CanvasEdge,
  CanvasNode,
  WorkflowEnvVariable,
  WorkflowVariableDefinition
} from '@jeryfan/kumi/canvas'
import { BLOCK_ACCENT_COLORS, buildDynamicOutputs, getBlockIcon } from './nodeRegistry.js'
import type {
  AggregatorNodeData,
  AnswerNodeData,
  AssignerNodeData,
  ClassifierNodeData,
  CodeNodeData,
  EndNodeData,
  HttpNodeData,
  IfElseNodeData,
  IterationNodeData,
  KnowledgeNodeData,
  LlmNodeData,
  LoopNodeData,
  ParameterExtractorNodeData,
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
    description: 'Authenticated Beacon workspace member ID',
    value: 'usr_beacon_maya'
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
    value: 'run_beacon_001'
  }
]

export const DEFAULT_ENV_VARS: readonly WorkflowEnvVariable[] = [
  {
    id: 'env-channel',
    name: 'escalation_channel',
    valueType: 'string',
    value: '#billing-escalations',
    description: 'Target Slack/Pager channel for escalated Beacon support cases'
  },
  {
    id: 'env-floor',
    name: 'confidence_floor',
    valueType: 'number',
    value: 0.45,
    description: 'Minimum retrieval confidence score for automated response'
  },
  {
    id: 'env-api-key',
    name: 'webhook_api_key',
    valueType: 'secret',
    value: 'bc_live_9f8a7c6e4b2d1a0f',
    description: 'Bearer token used for outbound Beacon incident webhooks'
  }
]

export const DEFAULT_CONV_VARS: readonly WorkflowEnvVariable[] = [
  {
    id: 'conv-tier',
    name: 'customer_tier',
    valueType: 'string',
    value: 'enterprise',
    description: 'Customer billing tier persisted across conversation turns'
  },
  {
    id: 'conv-history',
    name: 'resolved_topics',
    valueType: 'array',
    value: ['webhook-idempotency', 'utc-rollups'],
    description: 'Topics resolved earlier in this customer session'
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
            value: 'env.confidence_floor',
            valueMode: 'variable'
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
        label: 'Customer Question',
        type: 'paragraph',
        required: true,
        placeholder: 'Ask about Beacon metering, billing, or incident runbooks…',
        defaultValue:
          'How does Beacon prevent duplicate Stripe billing when webhook retries arrive during a traffic spike?'
      },
      {
        id: 'f-locale',
        name: 'locale',
        label: 'Response Locale',
        type: 'select',
        required: false,
        defaultValue: 'en',
        options: ['en', 'es', 'ja']
      }
    ]
  }

  const kbData: KnowledgeNodeData = {
    queryVariable: 'node-start.user_query',
    datasets: ['engineering', 'billing'],
    retrievalMode: 'hybrid',
    topK: 4,
    scoreThreshold: 0.2,
    scoreThresholdEnabled: true,
    rerankEnabled: true,
    rerankModel: 'beacon-rerank-v2'
  }

  const llmData: LlmNodeData = {
    model: 'claude-sonnet-4',
    temperature: 0.2,
    topP: 0.9,
    maxTokens: 1024,
    temperatureEnabled: true,
    topPEnabled: true,
    maxTokensEnabled: true,
    presencePenalty: 0,
    presencePenaltyEnabled: false,
    frequencyPenalty: 0,
    frequencyPenaltyEnabled: false,
    stopSequences: [],
    stopSequencesEnabled: false,
    contextVariable: 'node-knowledge.result',
    messages: [
      {
        id: 'msg-sys',
        role: 'system',
        text: 'You are a Beacon Customer Engineering lead. Answer in {{node-start.locale}} for a {{conversation.customer_tier}} customer using verified workspace docs:\n{{node-knowledge.result}}'
      },
      {
        id: 'msg-user',
        role: 'user',
        text: '{{node-start.user_query}}'
      }
    ],
    visionEnabled: false,
    memoryEnabled: true,
    memoryWindow: 6,
    responseFormat: 'text',
    retryEnabled: true,
    maxRetries: 2,
    errorStrategy: 'none',
    defaultOutputText: 'Escalating to Beacon Customer Engineering for verification.'
  }

  const httpData: HttpNodeData = {
    method: 'POST',
    url: 'https://httpbin.org/post',
    authType: 'bearer',
    authValue: '{{env.webhook_api_key}}',
    authHeader: 'X-API-Key',
    headers: [{ id: 'h-1', key: 'X-Beacon-Channel', value: '{{env.escalation_channel}}' }],
    params: [{ id: 'p-1', key: 'tier', value: '{{conversation.customer_tier}}' }],
    bodyType: 'json',
    body: '{\n  "query": "{{node-start.user_query}}",\n  "confidence": {{node-knowledge.confidence}},\n  "channel": "{{env.escalation_channel}}"\n}',
    bodyFields: [],
    timeoutMs: 6000,
    retryEnabled: true,
    maxRetries: 2,
    errorStrategy: 'default-value',
    defaultOutputText:
      'Queued escalation ticket for {{env.escalation_channel}} (fallback handler active).'
  }

  const aggData: AggregatorNodeData = {
    variables: ['node-llm.text', 'node-http.body'],
    outputType: 'string',
    mode: 'first-non-empty'
  }

  const endData: EndNodeData = {
    outputs: [
      { id: 'end-1', name: 'final_answer', variable: 'node-agg.output' },
      { id: 'end-2', name: 'top_source', variable: 'node-knowledge.top_source' },
      { id: 'end-3', name: 'confidence', variable: 'node-knowledge.confidence' }
    ]
  }

  const nodes: readonly CanvasNode[] = [
    {
      id: 'node-start',
      type: 'start',
      title: 'Start',
      subtitle: 'Entry',
      position: { x: 40, y: 170 },
      width: 248,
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
      title: 'Beacon Wiki Retrieval',
      subtitle: 'Retrieval',
      position: { x: 356, y: 158 },
      width: 256,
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
      title: 'Confidence Gate',
      subtitle: 'Logic',
      description: 'Auto-answer when confidence >= env.confidence_floor, otherwise escalate.',
      position: { x: 684, y: 146 },
      width: 272,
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
      title: 'Support Synthesizer',
      subtitle: 'Model',
      position: { x: 1032, y: 36 },
      width: 270,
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
      title: 'Escalate Webhook',
      subtitle: 'Utilities',
      position: { x: 1032, y: 278 },
      width: 268,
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
      title: 'Merge Branch Output',
      subtitle: 'Logic',
      position: { x: 1378, y: 158 },
      width: 252,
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
      position: { x: 1700, y: 166 },
      width: 248,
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
      title: 'Beacon Triage Notes',
      position: { x: 356, y: 348 },
      width: 256,
      height: 112,
      resizable: true,
      collapsible: false,
      inputs: [],
      outputs: [],
      data: {
        text: 'Searches real Beacon workspace wiki pages. Lower confidence_floor in ENV or mock node-knowledge.confidence in Variable Inspect to test the HTTP escalation branch.'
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
      'Beacon wiki RAG retrieval + variable confidence gate + LLM / Webhook escalation + Aggregator',
    nodes,
    edges,
    envVars: DEFAULT_ENV_VARS,
    convVars: DEFAULT_CONV_VARS
  }
}

export function createBatchInvoicePreset(): WorkflowPreset {
  const startData: StartNodeData = {
    fields: [
      {
        id: 'f-batch',
        name: 'invoice_batch',
        label: 'Account Usage Batch (JSON list)',
        type: 'paragraph',
        required: true,
        defaultValue: '["Acme Cloud:480000:14", "Northstar AI:1250000:28", "Helios Labs:95000:6"]'
      },
      {
        id: 'f-cycle',
        name: 'billing_cycle',
        label: 'Billing Cycle',
        type: 'text',
        required: true,
        defaultValue: '2026-12'
      }
    ]
  }

  const iterData: IterationNodeData = {
    iteratorVariable: 'node-start.invoice_batch',
    outputVariable: 'node-iter-tpl.output',
    parallelMode: false,
    maxConcurrency: 3,
    errorHandling: 'terminated'
  }

  const calcCodeData: CodeNodeData = {
    language: 'python',
    inputs: [
      { id: 'ci-1', name: 'raw_row', variable: 'node-iter.item' },
      { id: 'ci-2', name: 'idx', variable: 'node-iter.index' }
    ],
    code: [
      'def main(raw_row: str = "", idx: int = 0):',
      '    parts = [p.strip() for p in str(raw_row or "").split(":")]',
      '    org = parts[0] if len(parts) > 0 and parts[0] else f"Org-{idx + 1}"',
      '    events = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 100000',
      '    seats = int(parts[2]) if len(parts) > 2 and parts[2].isdigit() else 5',
      '    tiers = [',
      '        ("Starter", 100000, 49.0, 4.5, 12.0),',
      '        ("Growth", 500000, 249.0, 3.2, 18.0),',
      '        ("Enterprise", 2500000, 1190.0, 1.9, 24.0),',
      '    ]',
      '    best = None',
      '    for name, included, base, over10k, seat_fee in tiers:',
      '        overage_units = max(0, (events - included + 9999) // 10000)',
      '        total = round(base + seats * seat_fee + overage_units * over10k, 2)',
      '        if best is None or total < best[1]:',
      '            best = (name, total)',
      '    return {',
      '        "org": org,',
      '        "tier": best[0],',
      '        "events": events,',
      '        "seats": seats,',
      '        "total_usd": best[1],',
      '    }'
    ].join('\n'),
    outputs: [
      { id: 'co-1', name: 'org', type: 'string' },
      { id: 'co-2', name: 'tier', type: 'string' },
      { id: 'co-3', name: 'events', type: 'number' },
      { id: 'co-4', name: 'seats', type: 'number' },
      { id: 'co-5', name: 'total_usd', type: 'number' }
    ],
    errorStrategy: 'none',
    defaultOutputText: ''
  }

  const lineTplData: TemplateNodeData = {
    inputs: [
      { id: 'lt-1', name: 'org', variable: 'node-iter-calc.org' },
      { id: 'lt-2', name: 'tier', variable: 'node-iter-calc.tier' },
      { id: 'lt-3', name: 'total_usd', variable: 'node-iter-calc.total_usd' },
      { id: 'lt-4', name: 'events', variable: 'node-iter-calc.events' }
    ],
    template: '{{org}} [{{tier}}] — ${{total_usd}} ({{events}} events)'
  }

  const summaryTplData: TemplateNodeData = {
    inputs: [
      { id: 'st-1', name: 'cycle', variable: 'node-start.billing_cycle' },
      { id: 'st-2', name: 'count', variable: 'node-iter.count' },
      { id: 'st-3', name: 'lines', variable: 'node-iter.output' }
    ],
    template:
      '### Beacon Billing Close — {{cycle}}\nProcessed {{count}} customer invoices:\n{% for row in lines %}- {{row}}\n{% endfor %}'
  }

  const endData: EndNodeData = {
    outputs: [
      { id: 'e-1', name: 'invoice_report', variable: 'node-summary.output' },
      { id: 'e-2', name: 'processed_count', variable: 'node-iter.count' },
      { id: 'e-3', name: 'line_items', variable: 'node-iter.output' }
    ]
  }

  const nodes: readonly CanvasNode[] = [
    {
      id: 'node-start',
      type: 'start',
      title: 'Start',
      subtitle: 'Entry',
      position: { x: 40, y: 184 },
      width: 248,
      collapsible: false,
      tone: 'accent',
      accentColor: BLOCK_ACCENT_COLORS.start,
      icon: getBlockIcon('start'),
      inputs: [],
      outputs: buildDynamicOutputs('start', startData),
      data: startData
    },
    {
      id: 'node-iter',
      type: 'iteration',
      variant: 'container',
      title: 'Iterate Customer Batch',
      subtitle: 'Flow Control',
      description: 'Computes optimal Beacon billing tier per customer account.',
      position: { x: 356, y: 80 },
      width: 632,
      height: 310,
      resizable: true,
      collapsible: true,
      tone: 'success',
      accentColor: BLOCK_ACCENT_COLORS.iteration,
      icon: getBlockIcon('iteration'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: buildDynamicOutputs('iteration', iterData),
      scopedVariables: [
        { name: 'item', label: 'Current item', type: 'any', description: 'Raw account usage row' },
        { name: 'index', label: 'Index', type: 'number', description: 'Zero-based batch index' }
      ],
      data: iterData
    },
    {
      id: 'node-iter-calc',
      type: 'code',
      parentId: 'node-iter',
      title: 'Compute Tier & Total',
      subtitle: 'Transform',
      position: { x: 388, y: 186 },
      width: 262,
      collapsible: false,
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.code,
      icon: getBlockIcon('code'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: buildDynamicOutputs('code', calcCodeData),
      data: calcCodeData
    },
    {
      id: 'node-iter-tpl',
      type: 'template',
      parentId: 'node-iter',
      title: 'Format Invoice Line',
      subtitle: 'Transform',
      position: { x: 704, y: 198 },
      width: 250,
      collapsible: false,
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.template,
      icon: getBlockIcon('template'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: buildDynamicOutputs('template', lineTplData),
      data: lineTplData
    },
    {
      id: 'node-summary',
      type: 'template',
      title: 'Billing Close Summary',
      subtitle: 'Transform',
      position: { x: 1066, y: 184 },
      width: 258,
      collapsible: false,
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.template,
      icon: getBlockIcon('template'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: buildDynamicOutputs('template', summaryTplData),
      data: summaryTplData
    },
    {
      id: 'node-end',
      type: 'end',
      title: 'End',
      subtitle: 'Output',
      position: { x: 1396, y: 184 },
      width: 248,
      collapsible: false,
      tone: 'warning',
      accentColor: BLOCK_ACCENT_COLORS.end,
      icon: getBlockIcon('end'),
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [],
      data: endData
    }
  ]

  const edges: readonly CanvasEdge[] = [
    {
      id: 'e-start-iter',
      source: 'node-start',
      sourcePort: 'out',
      target: 'node-iter',
      targetPort: 'in'
    },
    {
      id: 'e-calc-tpl',
      source: 'node-iter-calc',
      sourcePort: 'out',
      target: 'node-iter-tpl',
      targetPort: 'in'
    },
    {
      id: 'e-iter-summary',
      source: 'node-iter',
      sourcePort: 'out',
      target: 'node-summary',
      targetPort: 'in'
    },
    {
      id: 'e-summary-end',
      source: 'node-summary',
      sourcePort: 'out',
      target: 'node-end',
      targetPort: 'in'
    }
  ]

  return {
    id: 'batch-invoices',
    name: 'Batch Invoice Processing',
    description:
      'Iteration container sub-graph executing Python metering calculator across customer accounts',
    nodes,
    edges,
    envVars: DEFAULT_ENV_VARS,
    convVars: DEFAULT_CONV_VARS
  }
}

export function createIncidentAutoResponderPreset(): WorkflowPreset {
  const startData: StartNodeData = {
    fields: [
      {
        id: 'f-alert',
        name: 'alert_payload',
        label: 'Alert Message',
        type: 'paragraph',
        required: true,
        defaultValue:
          'SEV-1 alert: Stripe webhook dead-letter queue depth reached 1840 on billing-reconciler; notify priya@beacon.io immediately.'
      },
      {
        id: 'f-service',
        name: 'service',
        label: 'Affected Service',
        type: 'select',
        required: true,
        defaultValue: 'billing-reconciler',
        options: ['edge-ingest-api', 'utc-rollup-worker', 'billing-reconciler']
      }
    ]
  }

  const extractorData: ParameterExtractorNodeData = {
    queryVariable: 'node-start.alert_payload',
    model: 'gpt-4.1-mini',
    instructions: 'Extract incident severity, numeric DLQ backlog count, and owner email.',
    parameters: [
      {
        id: 'pe-1',
        name: 'severity',
        type: 'string',
        description: 'Severity level (SEV-1, SEV-2, SEV-3)',
        required: true,
        options: ['SEV-1', 'SEV-2', 'SEV-3']
      },
      {
        id: 'pe-2',
        name: 'dlq_depth',
        type: 'number',
        description: 'Dead-letter queue message depth',
        required: false
      },
      {
        id: 'pe-3',
        name: 'owner_email',
        type: 'string',
        description: 'Escalation contact email',
        required: false
      }
    ]
  }

  const kbData: KnowledgeNodeData = {
    queryVariable: 'node-start.alert_payload',
    datasets: ['incidents', 'operations'],
    retrievalMode: 'hybrid',
    topK: 3,
    scoreThreshold: 0.15,
    scoreThresholdEnabled: true,
    rerankEnabled: true,
    rerankModel: 'beacon-rerank-v2'
  }

  const classifierData: ClassifierNodeData = {
    queryVariable: 'node-start.alert_payload',
    model: 'gpt-4.1',
    temperature: 0.1,
    topP: 0.85,
    maxTokens: 256,
    temperatureEnabled: true,
    topPEnabled: false,
    maxTokensEnabled: true,
    instructions: 'Classify incident into Billing Ledger or Ingest Pipeline mitigation paths.',
    classes: [
      {
        id: 'cls-billing',
        name: 'Billing & Stripe DLQ',
        description: 'Stripe webhook backlog, double-billing, invoice sync failures'
      },
      {
        id: 'cls-ingest',
        name: 'Ingest & Rollup Lag',
        description: 'Edge API 5xx, UTC rollup delay, high container RSS memory'
      }
    ]
  }

  const assignerData: AssignerNodeData = {
    items: [
      {
        id: 'as-1',
        targetVariable: 'conversation.resolved_topics',
        operation: 'append',
        valueMode: 'variable',
        valueVariable: 'node-extractor.severity',
        value: ''
      }
    ]
  }

  const answerData: AnswerNodeData = {
    answer: [
      '### Incident Action Plan — {{node-extractor.severity}} ({{node-start.service}})',
      '- **Classification**: {{node-classifier.class_name}}',
      '- **Primary Owner**: {{node-extractor.owner_email}}',
      '- **DLQ Backlog**: {{node-extractor.dlq_depth}}',
      '- **Runbook Citation**: {{node-kb.top_source}}',
      '',
      '#### Recommended Mitigation',
      '{{node-kb.result}}'
    ].join('\n')
  }

  const endData: EndNodeData = {
    outputs: [
      { id: 'e-1', name: 'action_plan', variable: 'node-answer.answer' },
      { id: 'e-2', name: 'severity', variable: 'node-extractor.severity' },
      { id: 'e-3', name: 'owner_email', variable: 'node-extractor.owner_email' }
    ]
  }

  return {
    id: 'incident-responder',
    name: 'Incident Auto-Responder',
    description:
      'Parameter Extractor + Runbook Retrieval + Intent Classifier + Variable Assigner + Streaming Answer',
    nodes: [
      {
        id: 'node-start',
        type: 'start',
        title: 'Alert Trigger',
        subtitle: 'Entry',
        position: { x: 40, y: 170 },
        width: 248,
        collapsible: false,
        tone: 'accent',
        accentColor: BLOCK_ACCENT_COLORS.start,
        icon: getBlockIcon('start'),
        inputs: [],
        outputs: buildDynamicOutputs('start', startData),
        data: startData
      },
      {
        id: 'node-extractor',
        type: 'parameter-extractor',
        title: 'Extract Alert Fields',
        subtitle: 'Understanding',
        position: { x: 356, y: 162 },
        width: 260,
        collapsible: false,
        tone: 'info',
        accentColor: BLOCK_ACCENT_COLORS['parameter-extractor'],
        icon: getBlockIcon('parameter-extractor'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('parameter-extractor', extractorData),
        data: extractorData
      },
      {
        id: 'node-kb',
        type: 'knowledge',
        title: 'Fetch Incident Runbook',
        subtitle: 'Retrieval',
        position: { x: 688, y: 158 },
        width: 256,
        collapsible: false,
        tone: 'success',
        accentColor: BLOCK_ACCENT_COLORS.knowledge,
        icon: getBlockIcon('knowledge'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('knowledge', kbData),
        data: kbData
      },
      {
        id: 'node-classifier',
        type: 'classifier',
        title: 'Classify Incident Track',
        subtitle: 'Understanding',
        position: { x: 1018, y: 146 },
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
        id: 'node-assigner',
        type: 'assigner',
        title: 'Log Severity to Session',
        subtitle: 'Logic',
        position: { x: 1348, y: 166 },
        width: 256,
        collapsible: false,
        tone: 'warning',
        accentColor: BLOCK_ACCENT_COLORS.assigner,
        icon: getBlockIcon('assigner'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('assigner', assignerData),
        data: assignerData
      },
      {
        id: 'node-answer',
        type: 'answer',
        title: 'Stream Mitigation Plan',
        subtitle: 'Core',
        position: { x: 1676, y: 166 },
        width: 252,
        collapsible: false,
        tone: 'success',
        accentColor: BLOCK_ACCENT_COLORS.answer,
        icon: getBlockIcon('answer'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('answer', answerData),
        data: answerData
      },
      {
        id: 'node-end',
        type: 'end',
        title: 'End',
        subtitle: 'Output',
        position: { x: 1998, y: 166 },
        width: 248,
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
        target: 'node-extractor',
        targetPort: 'in'
      },
      {
        id: 'e-2',
        source: 'node-extractor',
        sourcePort: 'out',
        target: 'node-kb',
        targetPort: 'in'
      },
      {
        id: 'e-3',
        source: 'node-kb',
        sourcePort: 'out',
        target: 'node-classifier',
        targetPort: 'in'
      },
      {
        id: 'e-4',
        source: 'node-classifier',
        sourcePort: 'cls-billing',
        target: 'node-assigner',
        targetPort: 'in'
      },
      {
        id: 'e-5',
        source: 'node-classifier',
        sourcePort: 'cls-ingest',
        target: 'node-assigner',
        targetPort: 'in'
      },
      {
        id: 'e-6',
        source: 'node-assigner',
        sourcePort: 'out',
        target: 'node-answer',
        targetPort: 'in'
      },
      { id: 'e-7', source: 'node-answer', sourcePort: 'out', target: 'node-end', targetPort: 'in' }
    ],
    envVars: DEFAULT_ENV_VARS,
    convVars: DEFAULT_CONV_VARS
  }
}

export function createWebhookEnrichmentPreset(): WorkflowPreset {
  const startData: StartNodeData = {
    fields: [
      {
        id: 'f-org',
        name: 'account_slug',
        label: 'Customer Account Slug',
        type: 'text',
        required: true,
        defaultValue: 'acme-cloud'
      },
      {
        id: 'f-quota',
        name: 'quota_pct',
        label: 'Quota Usage %',
        type: 'number',
        required: true,
        defaultValue: 92
      }
    ]
  }

  const loopData: LoopNodeData = {
    maxIterations: 3,
    loopVars: [
      { id: 'lv-1', name: 'attempt_log', valueType: 'array', value: [] },
      { id: 'lv-2', name: 'ready', valueType: 'boolean', value: false }
    ],
    breakLogicalOperator: 'and',
    breakConditions: [
      {
        id: 'bc-1',
        variable: 'loop.ready',
        operator: 'is-true',
        value: '',
        valueMode: 'constant'
      }
    ]
  }

  const prepCodeData: CodeNodeData = {
    language: 'python',
    inputs: [
      { id: 'pc-1', name: 'slug', variable: 'node-start.account_slug' },
      { id: 'pc-2', name: 'pct', variable: 'node-start.quota_pct' },
      { id: 'pc-3', name: 'pass_idx', variable: 'loop.index' }
    ],
    code: [
      'def main(slug: str = "org", pct: float = 0, pass_idx: int = 0):',
      '    threshold = "100%" if float(pct or 0) >= 100 else ("90%" if float(pct or 0) >= 90 else "75%")',
      '    ready = int(pass_idx or 0) >= 1',
      '    return {',
      '        "note": f"pass-{int(pass_idx or 0) + 1}:{slug}:{threshold}",',
      '        "idempotency_key": f"quota-{slug}-{threshold}",',
      '        "ready": ready,',
      '    }'
    ].join('\n'),
    outputs: [
      { id: 'po-1', name: 'note', type: 'string' },
      { id: 'po-2', name: 'idempotency_key', type: 'string' },
      { id: 'po-3', name: 'ready', type: 'boolean' }
    ],
    errorStrategy: 'none',
    defaultOutputText: ''
  }

  const loopAssignerData: AssignerNodeData = {
    items: [
      {
        id: 'la-1',
        targetVariable: 'loop.attempt_log',
        operation: 'append',
        valueMode: 'variable',
        valueVariable: 'node-loop-code.note',
        value: ''
      },
      {
        id: 'la-2',
        targetVariable: 'loop.ready',
        operation: 'overwrite',
        valueMode: 'variable',
        valueVariable: 'node-loop-code.ready',
        value: ''
      }
    ]
  }

  const httpData: HttpNodeData = {
    method: 'POST',
    url: 'https://httpbin.org/post',
    authType: 'api-key',
    authHeader: 'X-Beacon-Key',
    authValue: '{{env.webhook_api_key}}',
    headers: [
      {
        id: 'h-1',
        key: 'Idempotency-Key',
        value: 'quota-{{node-start.account_slug}}-p{{node-loop.iterations}}'
      },
      { id: 'h-2', key: 'X-Channel', value: '{{env.escalation_channel}}' }
    ],
    params: [],
    bodyType: 'json',
    body: '{\n  "account": "{{node-start.account_slug}}",\n  "quota_pct": {{node-start.quota_pct}},\n  "passes": {{node-loop.iterations}}\n}',
    bodyFields: [],
    timeoutMs: 5000,
    retryEnabled: true,
    maxRetries: 2,
    errorStrategy: 'fail-branch',
    defaultOutputText: ''
  }

  const fallbackTplData: TemplateNodeData = {
    inputs: [{ id: 'ft-1', name: 'slug', variable: 'node-start.account_slug' }],
    template: 'Alert delivery queued to DLQ for {{slug}} (HTTP fail-branch fallback).'
  }

  const aggData: AggregatorNodeData = {
    variables: ['node-http.body', 'node-dlq.output'],
    outputType: 'string',
    mode: 'first-non-empty'
  }

  const endData: EndNodeData = {
    outputs: [
      { id: 'e-1', name: 'dispatch_result', variable: 'node-agg.output' },
      { id: 'e-2', name: 'loop_passes', variable: 'node-loop.iterations' }
    ]
  }

  return {
    id: 'webhook-enrichment',
    name: 'Webhook Enrichment & Alerting',
    description:
      'Loop container with mutable loop.* state + break condition + HTTP fail-branch DLQ routing',
    nodes: [
      {
        id: 'node-start',
        type: 'start',
        title: 'Quota Event',
        subtitle: 'Entry',
        position: { x: 40, y: 184 },
        width: 248,
        collapsible: false,
        tone: 'accent',
        accentColor: BLOCK_ACCENT_COLORS.start,
        icon: getBlockIcon('start'),
        inputs: [],
        outputs: buildDynamicOutputs('start', startData),
        data: startData
      },
      {
        id: 'node-loop',
        type: 'loop',
        variant: 'container',
        title: 'Enrichment Verification Loop',
        subtitle: 'Flow Control',
        position: { x: 356, y: 80 },
        width: 632,
        height: 310,
        resizable: true,
        collapsible: true,
        tone: 'warning',
        accentColor: BLOCK_ACCENT_COLORS.loop,
        icon: getBlockIcon('loop'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('loop', loopData),
        scopedVariables: [
          { name: 'index', key: 'loop.index', label: 'loop.index', type: 'number' },
          {
            name: 'attempt_log',
            key: 'loop.attempt_log',
            label: 'loop.attempt_log',
            type: 'array'
          },
          { name: 'ready', key: 'loop.ready', label: 'loop.ready', type: 'boolean' }
        ],
        data: loopData
      },
      {
        id: 'node-loop-code',
        type: 'code',
        parentId: 'node-loop',
        title: 'Build Idempotency Key',
        subtitle: 'Transform',
        position: { x: 388, y: 184 },
        width: 256,
        collapsible: false,
        tone: 'info',
        accentColor: BLOCK_ACCENT_COLORS.code,
        icon: getBlockIcon('code'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('code', prepCodeData),
        data: prepCodeData
      },
      {
        id: 'node-loop-assign',
        type: 'assigner',
        parentId: 'node-loop',
        title: 'Update Loop State',
        subtitle: 'Logic',
        position: { x: 698, y: 192 },
        width: 256,
        collapsible: false,
        tone: 'warning',
        accentColor: BLOCK_ACCENT_COLORS.assigner,
        icon: getBlockIcon('assigner'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('assigner', loopAssignerData),
        data: loopAssignerData
      },
      {
        id: 'node-http',
        type: 'http',
        title: 'Dispatch Alert Webhook',
        subtitle: 'Utilities',
        position: { x: 1064, y: 152 },
        width: 268,
        collapsible: false,
        tone: 'accent',
        accentColor: BLOCK_ACCENT_COLORS.http,
        icon: getBlockIcon('http'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('http', httpData),
        data: httpData
      },
      {
        id: 'node-dlq',
        type: 'template',
        title: 'Queue DLQ Fallback',
        subtitle: 'Transform',
        position: { x: 1404, y: 294 },
        width: 248,
        collapsible: false,
        tone: 'info',
        accentColor: BLOCK_ACCENT_COLORS.template,
        icon: getBlockIcon('template'),
        inputs: [{ id: 'in', side: 'left', hideLabel: true }],
        outputs: buildDynamicOutputs('template', fallbackTplData),
        data: fallbackTplData
      },
      {
        id: 'node-agg',
        type: 'aggregator',
        title: 'Merge Outcome',
        subtitle: 'Logic',
        position: { x: 1712, y: 168 },
        width: 252,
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
        position: { x: 2028, y: 176 },
        width: 248,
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
      { id: 'e-1', source: 'node-start', sourcePort: 'out', target: 'node-loop', targetPort: 'in' },
      {
        id: 'e-2',
        source: 'node-loop-code',
        sourcePort: 'out',
        target: 'node-loop-assign',
        targetPort: 'in'
      },
      { id: 'e-3', source: 'node-loop', sourcePort: 'out', target: 'node-http', targetPort: 'in' },
      { id: 'e-4', source: 'node-http', sourcePort: 'out', target: 'node-agg', targetPort: 'in' },
      {
        id: 'e-5',
        source: 'node-http',
        sourcePort: 'fail-branch',
        target: 'node-dlq',
        targetPort: 'in'
      },
      { id: 'e-6', source: 'node-dlq', sourcePort: 'out', target: 'node-agg', targetPort: 'in' },
      { id: 'e-7', source: 'node-agg', sourcePort: 'out', target: 'node-end', targetPort: 'in' }
    ],
    envVars: DEFAULT_ENV_VARS,
    convVars: DEFAULT_CONV_VARS
  }
}

export const WORKFLOW_PRESETS: readonly (() => WorkflowPreset)[] = [
  createSupportTriagePreset,
  createBatchInvoicePreset,
  createIncidentAutoResponderPreset,
  createWebhookEnrichmentPreset
]
