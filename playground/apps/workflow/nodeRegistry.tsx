// Full 15-node workflow registry, sub-graph container scoped variables, dynamic port/output schema builders, and token-native node cards for Workflow Studio.
import {
  createCanvasRegistry,
  normalizeConditionOperator,
  type CanvasNode,
  type CanvasPortDefinition,
  type WorkflowNodeOutputSchema
} from '@jeryfan/kumi/canvas'
import {
  Bot,
  Braces,
  Code2,
  Database,
  Eye,
  FileCode2,
  Flag,
  GitBranch,
  Globe,
  Layers,
  ListChecks,
  MessageSquareText,
  Play,
  RefreshCw,
  Repeat,
  RotateCw,
  SlidersHorizontal,
  Tag
} from 'lucide-react'
import type { ReactNode } from 'react'
import {
  BEACON_DEFAULT_DATASETS,
  STUDIO_CONDITION_OPERATORS,
  type AggregatorNodeData,
  type ClassifierNodeData,
  type CodeNodeData,
  type EndNodeData,
  type IfElseNodeData,
  type LoopNodeData,
  type ParameterExtractorNodeData,
  type StartNodeData,
  type WorkflowBlockType,
  type WorkflowNodeMap
} from './types.js'

export const BLOCK_ACCENT_COLORS: Readonly<Record<WorkflowBlockType, string>> = {
  start: 'var(--kumi-info)',
  knowledge: 'var(--kumi-success)',
  classifier: 'color-mix(in srgb, var(--kumi-success) 55%, var(--kumi-info))',
  'if-else': 'color-mix(in srgb, var(--kumi-info) 72%, var(--kumi-ring))',
  llm: 'var(--kumi-ring)',
  code: 'color-mix(in srgb, var(--kumi-info) 85%, var(--kumi-fg))',
  template: 'color-mix(in srgb, var(--kumi-ring) 68%, var(--kumi-info))',
  aggregator: 'var(--kumi-info)',
  http: 'color-mix(in srgb, var(--kumi-ring) 76%, var(--kumi-danger) 24%)',
  iteration: 'color-mix(in srgb, var(--kumi-info) 65%, var(--kumi-success) 35%)',
  loop: 'color-mix(in srgb, var(--kumi-warning) 62%, var(--kumi-info) 38%)',
  'parameter-extractor': 'color-mix(in srgb, var(--kumi-ring) 60%, var(--kumi-success) 40%)',
  assigner: 'color-mix(in srgb, var(--kumi-warning) 72%, var(--kumi-ring) 28%)',
  answer: 'var(--kumi-success)',
  end: 'var(--kumi-warning)'
}

export const CODE_STARTER_TEMPLATES: Readonly<
  Record<'python' | 'javascript' | 'typescript', string>
> = {
  python:
    'def main(query: str = ""):\n    cleaned = (query or "").strip()\n    words = [w for w in cleaned.split() if w]\n    return {\n        "normalized": cleaned,\n        "word_count": len(words),\n    }\n',
  javascript:
    'export function main({ query }) {\n  const cleaned = String(query || "").trim()\n  const words = cleaned ? cleaned.split(" ") : []\n  return {\n    normalized: cleaned,\n    word_count: words.length\n  }\n}\n',
  typescript:
    'export function main({ query }: { query: string }) {\n  const cleaned = String(query || "").trim()\n  const words = cleaned ? cleaned.split(" ") : []\n  return {\n    normalized: cleaned,\n    word_count: words.length\n  }\n}\n'
}

export function getBlockIcon(type: string, size = 13.5): ReactNode {
  switch (type) {
    case 'start':
      return <Play size={size} fill="currentColor" />
    case 'knowledge':
      return <Database size={size} />
    case 'classifier':
      return <Tag size={size} />
    case 'if-else':
      return <GitBranch size={size} />
    case 'llm':
      return <Bot size={size} />
    case 'code':
      return <Code2 size={size} />
    case 'template':
      return <FileCode2 size={size} />
    case 'aggregator':
      return <Layers size={size} />
    case 'http':
      return <Globe size={size} />
    case 'iteration':
      return <Repeat size={size} />
    case 'loop':
      return <RefreshCw size={size} />
    case 'parameter-extractor':
      return <ListChecks size={size} />
    case 'assigner':
      return <SlidersHorizontal size={size} />
    case 'answer':
      return <MessageSquareText size={size} />
    case 'end':
      return <Flag size={size} />
    default:
      return <Braces size={size} />
  }
}

export function buildDynamicOutputs(type: string, data: unknown): readonly CanvasPortDefinition[] {
  if (type === 'end') return []

  if (type === 'if-else') {
    // Why: Callers invoke buildDynamicOutputs with typed IfElseNodeData for if-else nodes.
    const d = data as IfElseNodeData | undefined
    const cases = d?.cases ?? []
    return [
      ...cases.map((c, idx) => ({
        id: c.id,
        label: idx === 0 ? 'IF' : `ELIF ${idx}`,
        side: 'right' as const,
        inline: true
      })),
      { id: 'else', label: 'ELSE', side: 'right' as const, inline: true }
    ]
  }

  if (type === 'classifier') {
    // Why: Callers invoke buildDynamicOutputs with typed ClassifierNodeData for classifier nodes.
    const d = data as ClassifierNodeData | undefined
    const classes = d?.classes ?? []
    return classes.map((cls) => ({
      id: cls.id,
      label: cls.name,
      side: 'right' as const,
      inline: true
    }))
  }

  if (type === 'llm' || type === 'http' || type === 'code') {
    // Why: LLM, HTTP, and Code nodes share the optional errorStrategy field for fail-branch ports.
    const strategy = (data as { readonly errorStrategy?: string } | undefined)?.errorStrategy
    if (strategy === 'fail-branch') {
      return [
        { id: 'out', side: 'right', hideLabel: true },
        {
          id: 'fail-branch',
          label: 'FAIL',
          side: 'right',
          inline: true,
          color: 'var(--kumi-warning)'
        }
      ]
    }
    return [{ id: 'out', side: 'right', hideLabel: true }]
  }

  return [{ id: 'out', side: 'right', hideLabel: true }]
}

export function getContainerScopedVariables(node: CanvasNode): readonly WorkflowNodeOutputSchema[] {
  if (node.type === 'iteration') {
    return [
      {
        name: 'item',
        label: 'Current item',
        type: 'any',
        description: 'Element from the input list for the active iteration'
      },
      {
        name: 'index',
        label: 'Index',
        type: 'number',
        description: 'Zero-based iteration index'
      }
    ]
  }
  if (node.type === 'loop') {
    // Why: Registry guarantees loop nodes hold LoopNodeData.
    const data = node.data as LoopNodeData | undefined
    const loopVars = data?.loopVars ?? []
    return [
      {
        name: 'index',
        key: 'loop.index',
        label: 'loop.index',
        type: 'number',
        description: 'Zero-based loop pass index'
      },
      ...loopVars
        .filter((lv) => lv.name.trim().length > 0)
        .map<WorkflowNodeOutputSchema>((lv) => ({
          name: lv.name,
          key: `loop.${lv.name}`,
          label: `loop.${lv.name}`,
          type: lv.valueType,
          description: `Mutable loop variable (${lv.valueType})`
        }))
    ]
  }
  return node.scopedVariables ?? []
}

export function getWorkflowNodeOutputsSchema(
  node: CanvasNode
): readonly WorkflowNodeOutputSchema[] {
  switch (node.type) {
    case 'start': {
      // Why: Registry guarantees start nodes hold StartNodeData.
      const data = node.data as StartNodeData
      return (data.fields ?? []).map((f) => ({
        name: f.name,
        label: f.label || f.name,
        type:
          f.type === 'number'
            ? 'number'
            : f.type === 'boolean'
              ? 'boolean'
              : f.type === 'file'
                ? 'file'
                : f.type === 'object'
                  ? 'object'
                  : 'string',
        description: f.label || `Workflow input ${f.name}`
      }))
    }
    case 'knowledge':
      return [
        { name: 'result', type: 'string', description: 'Combined formatted context excerpts' },
        { name: 'chunks', type: 'array', description: 'Top-K matched chunk objects with scores' },
        { name: 'citations', type: 'array', description: 'Source citation records' },
        {
          name: 'confidence',
          type: 'number',
          description: 'Highest retrieval similarity score (0–1)'
        },
        { name: 'top_source', type: 'string', description: 'Primary cited document path' },
        { name: 'count', type: 'number', description: 'Number of matched chunks' }
      ]
    case 'classifier':
      return [
        { name: 'class_name', type: 'string', description: 'Matched intent class label' },
        { name: 'class_id', type: 'string', description: 'Matched intent class identifier' },
        { name: 'confidence', type: 'number', description: 'Classification confidence (0–1)' }
      ]
    case 'if-else':
      return [
        { name: 'matched_case', type: 'string', description: 'Selected branch identifier' },
        { name: 'matched', type: 'boolean', description: 'True when an IF/ELIF branch matched' }
      ]
    case 'llm':
      return [
        { name: 'text', type: 'string', description: 'Generated assistant response text' },
        { name: 'usage', type: 'object', description: 'Token consumption metadata' },
        { name: 'model', type: 'string', description: 'Model identifier executed' }
      ]
    case 'code': {
      // Why: Registry guarantees code nodes hold CodeNodeData.
      const data = node.data as CodeNodeData
      return (data.outputs ?? []).map((o) => ({
        name: o.name,
        type: o.type,
        description: `Code output (${o.type})`
      }))
    }
    case 'template':
      return [{ name: 'output', type: 'string', description: 'Rendered template string' }]
    case 'aggregator': {
      // Why: Registry guarantees aggregator nodes hold AggregatorNodeData.
      const data = node.data as AggregatorNodeData
      return [
        {
          name: 'output',
          type: data.outputType ?? 'any',
          description: 'Aggregated value across upstream branches'
        }
      ]
    }
    case 'http':
      return [
        { name: 'body', type: 'string', description: 'Raw HTTP response body' },
        { name: 'status_code', type: 'number', description: 'HTTP status code' },
        { name: 'json', type: 'object', description: 'Parsed JSON body when available' },
        { name: 'headers', type: 'object', description: 'HTTP response headers' }
      ]
    case 'iteration':
      return [
        { name: 'output', type: 'array', description: 'Collected outputs for each iterated item' },
        { name: 'results', type: 'array', description: 'Alias for collected iteration results' },
        { name: 'count', type: 'number', description: 'Total completed iterations' }
      ]
    case 'loop':
      return [
        { name: 'iterations', type: 'number', description: 'Total loop passes executed' },
        { name: 'terminatedBy', type: 'string', description: 'Termination reason' },
        { name: 'loop', type: 'object', description: 'Final loop variable state snapshot' },
        { name: 'output', type: 'any', description: 'Output of the final loop iteration' }
      ]
    case 'parameter-extractor': {
      // Why: Registry guarantees parameter-extractor nodes hold ParameterExtractorNodeData.
      const data = node.data as ParameterExtractorNodeData
      return [
        ...(data.parameters ?? [])
          .filter((p) => p.name.trim().length > 0)
          .map<WorkflowNodeOutputSchema>((p) => ({
            name: p.name,
            type: p.type,
            description: p.description || `Extracted ${p.type} field`
          })),
        {
          name: '__is_success',
          type: 'number',
          description: '1 when all required fields extracted'
        },
        {
          name: '__reason',
          type: 'string',
          description: 'Failure reason when extraction incomplete'
        }
      ]
    }
    case 'assigner':
      return [
        { name: 'assigned', type: 'object', description: 'Map of mutated variables and new values' }
      ]
    case 'answer':
      return [
        { name: 'answer', type: 'string', description: 'Streamed reply payload' },
        { name: 'text', type: 'string', description: 'Rendered answer text' }
      ]
    case 'end': {
      // Why: Registry guarantees end nodes hold EndNodeData.
      const data = node.data as EndNodeData
      return (data.outputs ?? []).map((o) => ({
        name: o.name,
        type: 'any',
        description: `Final workflow output ${o.name}`
      }))
    }
    default:
      return []
  }
}

function formatVarChip(refKey: string): { readonly scope: string; readonly field: string } {
  const idx = refKey.indexOf('.')
  if (idx < 0) return { scope: '', field: refKey }
  const rawScope = refKey.slice(0, idx)
  const field = refKey.slice(idx + 1)
  const cleanScope = rawScope.replace(/^node-/, '').replace(/^wf-/, '')
  return { scope: cleanScope, field }
}

function VarPill({ varKey }: { readonly varKey: string }): ReactNode {
  if (!varKey) {
    return (
      <span className="inline-flex shrink-0 rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[10.5px] italic text-kumi-fg-muted">
        Unbound
      </span>
    )
  }
  const { scope, field } = formatVarChip(varKey)
  return (
    <span
      title={`{{${varKey}}}`}
      className="inline-flex min-w-0 max-w-full shrink items-center gap-1 rounded-md border border-kumi-ring/25 bg-kumi-ring/8 px-1.5 py-0.5 font-mono text-[10.5px] leading-tight text-kumi-fg"
    >
      <Braces size={10} className="shrink-0 text-kumi-ring" />
      {scope ? (
        <span className="max-w-[104px] shrink-0 truncate text-kumi-fg-muted">{scope} /</span>
      ) : null}
      <span className="min-w-0 truncate font-semibold text-kumi-ring">{field}</span>
    </span>
  )
}

function operatorSymbol(op: string): string {
  const canonical = normalizeConditionOperator(op)
  return STUDIO_CONDITION_OPERATORS.find((item) => item.value === canonical)?.label ?? canonical
}

function isUnaryOperator(op: string): boolean {
  const canonical = normalizeConditionOperator(op)
  return Boolean(STUDIO_CONDITION_OPERATORS.find((item) => item.value === canonical)?.unary)
}

export interface WorkflowRegistryOptions {
  readonly getDatasetLabel?: (datasetId: string) => string
}

function defaultDatasetLabel(id: string): string {
  return BEACON_DEFAULT_DATASETS.find((d) => d.id === id)?.label ?? id
}

export function createWorkflowRegistry(options: WorkflowRegistryOptions = {}) {
  const resolveDatasetLabel = options.getDatasetLabel ?? defaultDatasetLabel

  return createCanvasRegistry<WorkflowNodeMap>()
    .register({
      type: 'start',
      label: 'Start',
      description: 'Define initial workflow input parameters',
      category: 'Core',
      tone: 'accent',
      accentColor: BLOCK_ACCENT_COLORS.start,
      icon: getBlockIcon('start'),
      defaultWidth: 256,
      collapsible: false,
      inputs: [],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        fields: [
          {
            id: 'f-query',
            name: 'user_query',
            label: 'Customer Question',
            type: 'paragraph',
            required: true,
            defaultValue:
              'How does Beacon prevent duplicate Stripe billing when webhook retries arrive?'
          },
          {
            id: 'f-locale',
            name: 'locale',
            label: 'Locale',
            type: 'select',
            required: false,
            defaultValue: 'en',
            options: ['en', 'es', 'ja']
          }
        ]
      }),
      render: ({ node }) => {
        const fields = node.data.fields ?? []
        if (fields.length === 0) {
          return <div className="text-[11px] italic text-kumi-fg-muted">No input variables</div>
        }
        return (
          <div className="space-y-1">
            {fields.map((field) => (
              <div
                key={field.id}
                className="flex items-center justify-between gap-2 rounded-md bg-kumi-surface-subtle px-2 py-1"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <Braces size={11} className="shrink-0 text-kumi-ring" />
                  <span
                    title={field.name}
                    className="truncate font-mono text-[11px] font-medium text-kumi-fg"
                  >
                    {field.name}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {field.required ? (
                    <span className="rounded bg-kumi-ring/10 px-1 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide text-kumi-ring">
                      REQ
                    </span>
                  ) : null}
                  <span className="rounded border border-kumi-border/80 bg-kumi-surface px-1.5 py-0.5 font-mono text-[9px] uppercase text-kumi-fg-muted">
                    {field.type}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )
      }
    })
    .register({
      type: 'knowledge',
      label: 'Knowledge Retrieval',
      description: 'Search Beacon workspace wiki datasets for grounded context chunks',
      category: 'Core',
      tone: 'success',
      accentColor: BLOCK_ACCENT_COLORS.knowledge,
      icon: getBlockIcon('knowledge'),
      defaultWidth: 256,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: (): WorkflowNodeMap['knowledge'] => ({
        queryVariable: 'node-start.user_query',
        datasets: ['engineering', 'billing'],
        retrievalMode: 'hybrid',
        topK: 4,
        scoreThreshold: 0.25,
        scoreThresholdEnabled: true,
        rerankEnabled: true,
        rerankModel: 'beacon-rerank-v2'
      }),
      render: ({ node }) => (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex flex-wrap gap-1">
            {(node.data.datasets ?? []).length > 0 ? (
              node.data.datasets.map((ds) => (
                <div
                  key={ds}
                  className="flex w-full items-center gap-1.5 rounded-md bg-kumi-surface-subtle px-2 py-1"
                >
                  <Database size={11} className="shrink-0 text-kumi-success" />
                  <span className="truncate font-medium text-kumi-fg">
                    {resolveDatasetLabel(ds)}
                  </span>
                </div>
              ))
            ) : (
              <span className="italic text-kumi-fg-muted">No workspace dataset selected</span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-kumi-fg-muted">
            <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[9.5px] uppercase">
              {node.data.retrievalMode ?? 'hybrid'}
            </span>
            <span>Top-{node.data.topK}</span>
            {node.data.scoreThresholdEnabled !== false ? (
              <span>Score ≥ {node.data.scoreThreshold.toFixed(2)}</span>
            ) : null}
            {node.data.rerankEnabled ? (
              <span className="rounded bg-kumi-success/12 px-1.5 py-0.5 text-[9.5px] font-semibold text-kumi-success">
                Rerank
              </span>
            ) : null}
          </div>
        </div>
      )
    })
    .register({
      type: 'classifier',
      label: 'Question Classifier',
      description: 'Route incoming payloads into semantic intent categories',
      category: 'Understanding',
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.classifier,
      icon: getBlockIcon('classifier'),
      defaultWidth: 256,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [
        { id: 'cls-billing', label: 'Billing & Metering', side: 'right', inline: true },
        { id: 'cls-incident', label: 'Ingest & Incident', side: 'right', inline: true }
      ],
      createData: () => ({
        queryVariable: 'node-start.user_query',
        model: 'gpt-4.1',
        temperature: 0.1,
        topP: 0.85,
        maxTokens: 256,
        temperatureEnabled: true,
        topPEnabled: false,
        maxTokensEnabled: true,
        instructions: 'Classify based on primary customer intent and urgency.',
        classes: [
          {
            id: 'cls-billing',
            name: 'Billing & Metering',
            description: 'Invoices, Stripe sync, quota alerts, pricing tiers'
          },
          {
            id: 'cls-incident',
            name: 'Ingest & Incident',
            description: 'API outages, DLQ backlog, latency spikes, rollbacks'
          }
        ]
      }),
      render: ({ node, renderPort }) => (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-1.5 rounded-md bg-kumi-surface-subtle px-2 py-1">
            <span className="truncate font-mono text-[10.5px] font-medium text-kumi-fg">
              {node.data.model}
            </span>
            <VarPill varKey={node.data.queryVariable} />
          </div>
          <div className="space-y-1">
            {(node.data.classes ?? []).map((cls, idx) => (
              <div
                key={cls.id}
                className="relative flex items-center justify-between gap-2 rounded-md border border-kumi-border bg-kumi-surface-subtle/70 px-2 py-1.5"
              >
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-kumi-fg-muted">
                  Class {idx + 1}
                </span>
                <span className="truncate text-[11px] font-medium text-kumi-fg">{cls.name}</span>
                {renderPort(cls.id, 'output')}
              </div>
            ))}
          </div>
        </div>
      )
    })
    .register({
      type: 'parameter-extractor',
      label: 'Parameter Extractor',
      description: 'Extract typed structured fields from unstructured text using an LLM',
      category: 'Understanding',
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS['parameter-extractor'],
      icon: getBlockIcon('parameter-extractor'),
      defaultWidth: 260,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        queryVariable: 'node-start.user_query',
        model: 'gpt-4.1-mini',
        instructions: 'Extract severity, numeric count, and contact email if present.',
        parameters: [
          {
            id: 'ext-1',
            name: 'severity',
            type: 'string',
            description: 'Incident severity tier (SEV-1, SEV-2, SEV-3)',
            required: true,
            options: ['SEV-1', 'SEV-2', 'SEV-3']
          },
          {
            id: 'ext-2',
            name: 'owner_email',
            type: 'string',
            description: 'Primary on-call owner email address',
            required: false
          }
        ]
      }),
      render: ({ node }) => (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-1.5 rounded-md bg-kumi-surface-subtle px-2 py-1">
            <span className="truncate font-mono text-[10.5px] font-medium text-kumi-fg">
              {node.data.model}
            </span>
            <VarPill varKey={node.data.queryVariable} />
          </div>
          <div className="flex flex-wrap gap-1">
            {(node.data.parameters ?? []).length > 0 ? (
              node.data.parameters.map((param) => (
                <span
                  key={param.id}
                  className="inline-flex items-center gap-1 rounded border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg"
                >
                  <span>{param.name}</span>
                  <span className="text-kumi-fg-muted">{param.type}</span>
                </span>
              ))
            ) : (
              <span className="italic text-kumi-fg-muted">No fields configured</span>
            )}
          </div>
        </div>
      )
    })
    .register({
      type: 'if-else',
      label: 'IF / ELSE',
      description: 'Split execution into type-aware conditional branches with AND/OR rules',
      category: 'Logic',
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS['if-else'],
      icon: getBlockIcon('if-else'),
      defaultWidth: 288,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [
        { id: 'case-if', label: 'IF', side: 'right', inline: true },
        { id: 'else', label: 'ELSE', side: 'right', inline: true }
      ],
      createData: () => ({
        cases: [
          {
            id: 'case-if',
            logicalOperator: 'and',
            conditions: [
              {
                id: 'cond-1',
                variable: 'node-knowledge.confidence',
                operator: 'gte',
                value: '0.45',
                valueMode: 'constant'
              }
            ]
          }
        ]
      }),
      render: ({ node, renderPort }) => {
        const cases = node.data.cases ?? []
        return (
          <div className="space-y-1.5 text-[11px]">
            {cases.map((caseItem, caseIdx) => (
              <div key={caseItem.id} className="space-y-1">
                <div className="relative flex h-6 items-center justify-between px-0.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-kumi-fg-muted">
                    {cases.length > 1 ? `Case ${caseIdx + 1}` : ''}
                  </span>
                  <span className="text-[11px] font-bold tracking-wide text-kumi-fg">
                    {caseIdx === 0 ? 'IF' : 'ELIF'}
                  </span>
                  {renderPort(caseItem.id, 'output')}
                </div>
                <div className="space-y-1">
                  {caseItem.conditions.length === 0 ? (
                    <div className="rounded-md bg-kumi-surface-subtle px-2 py-1 text-[10.5px] italic text-kumi-fg-muted">
                      Condition not set
                    </div>
                  ) : (
                    caseItem.conditions.map((cond, condIdx) => {
                      const unary = isUnaryOperator(cond.operator)
                      const rhsIsVariable = !unary && cond.valueMode === 'variable'
                      return (
                        <div key={cond.id} className="relative">
                          {rhsIsVariable ? (
                            <div className="flex flex-col gap-1 rounded-md bg-kumi-surface-subtle px-2 py-1.5">
                              <div className="flex min-w-0 items-center">
                                <VarPill varKey={cond.variable} />
                              </div>
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="shrink-0 rounded border border-kumi-border/80 bg-kumi-surface px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-kumi-fg-muted">
                                  {operatorSymbol(cond.operator)}
                                </span>
                                <VarPill varKey={cond.value} />
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1 rounded-md bg-kumi-surface-subtle px-2 py-1.5">
                              <VarPill varKey={cond.variable} />
                              <span className="shrink-0 rounded border border-kumi-border/80 bg-kumi-surface px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-kumi-fg-muted">
                                {operatorSymbol(cond.operator)}
                              </span>
                              {!unary ? (
                                <span className="min-w-0 truncate font-mono text-[10.5px] font-semibold text-kumi-fg">
                                  {cond.value || '""'}
                                </span>
                              ) : null}
                            </div>
                          )}
                          {condIdx < caseItem.conditions.length - 1 ? (
                            <div className="flex justify-end pe-1 pt-0.5 text-[9.5px] font-bold uppercase text-kumi-ring">
                              {caseItem.logicalOperator}
                            </div>
                          ) : null}
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            ))}

            <div className="relative flex h-6 items-center justify-end border-t border-kumi-border/70 px-0.5 pt-1">
              <span className="text-[11px] font-bold tracking-wide text-kumi-fg-muted">ELSE</span>
              {renderPort('else', 'output')}
            </div>
          </div>
        )
      }
    })
    .register({
      type: 'iteration',
      variant: 'container',
      label: 'Iteration',
      description: 'Run a sub-graph across every item of an input array and collect outputs',
      category: 'Flow Control',
      tone: 'success',
      accentColor: BLOCK_ACCENT_COLORS.iteration,
      icon: getBlockIcon('iteration'),
      defaultWidth: 560,
      defaultHeight: 280,
      resizable: true,
      collapsible: true,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      scopedVariables: [
        { name: 'item', label: 'Current item', type: 'any', description: 'Active list item' },
        { name: 'index', label: 'Index', type: 'number', description: 'Zero-based item index' }
      ],
      createData: () => ({
        iteratorVariable: '',
        outputVariable: '',
        parallelMode: false,
        maxConcurrency: 4,
        errorHandling: 'terminated'
      }),
      render: ({ node }) => (
        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
          <span className="font-semibold uppercase tracking-wide text-kumi-fg-muted">Input</span>
          <VarPill varKey={node.data.iteratorVariable} />
          <span className="text-kumi-fg-muted">→</span>
          <span className="font-semibold uppercase tracking-wide text-kumi-fg-muted">Output</span>
          <VarPill varKey={node.data.outputVariable} />
          <span className="ms-auto rounded border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-kumi-fg/80">
            item · index
          </span>
        </div>
      )
    })
    .register({
      type: 'loop',
      variant: 'container',
      label: 'Loop',
      description: 'Repeat a sub-graph with mutable loop variables until break conditions match',
      category: 'Flow Control',
      tone: 'warning',
      accentColor: BLOCK_ACCENT_COLORS.loop,
      icon: getBlockIcon('loop'),
      defaultWidth: 560,
      defaultHeight: 280,
      resizable: true,
      collapsible: true,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      scopedVariables: [{ name: 'index', key: 'loop.index', label: 'loop.index', type: 'number' }],
      createData: () => ({
        maxIterations: 5,
        loopVars: [
          { id: 'lv-1', name: 'attempt_count', valueType: 'number', value: 0 },
          { id: 'lv-2', name: 'done', valueType: 'boolean', value: false }
        ],
        breakLogicalOperator: 'and',
        breakConditions: [
          {
            id: 'bc-1',
            variable: 'loop.done',
            operator: 'is-true',
            value: '',
            valueMode: 'constant'
          }
        ]
      }),
      render: ({ node }) => {
        const varCount = (node.data.loopVars ?? []).length
        const ruleCount = (node.data.breakConditions ?? []).length
        return (
          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
            <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold text-kumi-fg">
              Max {node.data.maxIterations}×
            </span>
            <span className="text-kumi-fg-muted">
              {varCount} {varCount === 1 ? 'loop var' : 'loop vars'}
            </span>
            <span className="text-kumi-fg-muted">·</span>
            <span className="text-kumi-fg-muted">
              {ruleCount} {ruleCount === 1 ? 'break rule' : 'break rules'}
            </span>
          </div>
        )
      }
    })
    .register({
      type: 'llm',
      label: 'LLM',
      description: 'Invoke language models with inline variable prompts and structured outputs',
      category: 'Core',
      tone: 'accent',
      accentColor: BLOCK_ACCENT_COLORS.llm,
      icon: getBlockIcon('llm'),
      defaultWidth: 270,
      resizable: true,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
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
            text: 'You are a Beacon technical specialist. Answer in {{node-start.locale}} using verified workspace docs:\n{{node-knowledge.result}}'
          },
          {
            id: 'msg-user',
            role: 'user',
            text: '{{node-start.user_query}}'
          }
        ],
        visionEnabled: false,
        visionVariable: '',
        memoryEnabled: false,
        memoryWindow: 6,
        responseFormat: 'text',
        structuredSchema: '',
        retryEnabled: false,
        maxRetries: 2,
        errorStrategy: 'none',
        defaultOutputText: 'Unable to synthesize response.'
      }),
      render: ({ node, renderPort }) => (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2 rounded-md bg-kumi-surface-subtle px-2 py-1">
            <span className="truncate font-mono text-[11px] font-semibold text-kumi-fg">
              {node.data.model}
            </span>
            <span className="shrink-0 font-mono text-[10px] text-kumi-fg-muted">
              {node.data.temperatureEnabled === false
                ? 'Default'
                : `T=${node.data.temperature.toFixed(1)}`}
            </span>
          </div>
          {node.data.contextVariable ? (
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-medium uppercase tracking-wide text-kumi-fg-muted">
                Context
              </span>
              <VarPill varKey={node.data.contextVariable} />
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-kumi-fg-muted">
            <span>{node.data.messages.length} msgs</span>
            <div className="flex flex-wrap items-center gap-1">
              {node.data.visionEnabled ? (
                <span className="inline-flex items-center gap-0.5 rounded bg-kumi-info/12 px-1.5 py-0.5 text-[9.5px] font-semibold text-kumi-info">
                  <Eye size={9} />
                  Vision
                </span>
              ) : null}
              {node.data.responseFormat === 'json' ? (
                <span className="rounded bg-kumi-ring/12 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-kumi-ring">
                  JSON
                </span>
              ) : null}
              {node.data.memoryEnabled ? (
                <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[9.5px] font-medium text-kumi-fg">
                  Mem {node.data.memoryWindow ?? 6}
                </span>
              ) : null}
              {node.data.retryEnabled ? (
                <span className="inline-flex items-center gap-0.5 rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[9.5px] font-medium text-kumi-fg">
                  <RotateCw size={9} />
                  {node.data.maxRetries}×
                </span>
              ) : null}
            </div>
          </div>
          {node.data.errorStrategy === 'fail-branch' ? (
            <div className="relative flex h-6 items-center justify-between rounded-md bg-kumi-warning/10 px-2 text-[10.5px] font-semibold text-kumi-warning">
              <span>Exception</span>
              <span>FAIL</span>
              {renderPort('fail-branch', 'output')}
            </div>
          ) : null}
        </div>
      )
    })
    .register({
      type: 'code',
      label: 'Code',
      description: 'Execute sandboxed Python, JavaScript, or TypeScript transforms',
      category: 'Transform',
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.code,
      icon: getBlockIcon('code'),
      defaultWidth: 256,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        language: 'python',
        inputs: [{ id: 'in-1', name: 'query', variable: 'node-start.user_query' }],
        code: CODE_STARTER_TEMPLATES.python,
        outputs: [
          { id: 'out-1', name: 'normalized', type: 'string' },
          { id: 'out-2', name: 'word_count', type: 'number' }
        ],
        errorStrategy: 'none',
        defaultOutputText: ''
      }),
      render: ({ node, renderPort }) => (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between rounded-md bg-kumi-surface-subtle px-2 py-1">
            <span className="font-mono text-[10.5px] font-semibold uppercase text-kumi-fg">
              {node.data.language}
            </span>
            <span className="text-[10px] text-kumi-fg-muted">
              {node.data.inputs.length} in · {node.data.outputs.length} out
            </span>
          </div>
          {node.data.outputs.length > 0 ? (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {node.data.outputs.map((out) => (
                <span
                  key={out.id}
                  className="rounded border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted"
                >
                  {out.name}: {out.type}
                </span>
              ))}
            </div>
          ) : null}
          {node.data.errorStrategy === 'fail-branch' ? (
            <div className="relative flex h-6 items-center justify-between rounded-md bg-kumi-warning/10 px-2 text-[10.5px] font-semibold text-kumi-warning">
              <span>Exception</span>
              <span>FAIL</span>
              {renderPort('fail-branch', 'output')}
            </div>
          ) : null}
        </div>
      )
    })
    .register({
      type: 'template',
      label: 'Template',
      description: 'Render Markdown or structured text with inline variable interpolation',
      category: 'Transform',
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.template,
      icon: getBlockIcon('template'),
      defaultWidth: 248,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        inputs: [{ id: 't-1', name: 'query', variable: 'node-start.user_query' }],
        template: 'Summary for "{{query}}"\nStatus: verified'
      }),
      render: ({ node }) => (
        <div className="rounded-md bg-kumi-surface-subtle px-2 py-1.5 font-mono text-[10.5px] leading-snug text-kumi-fg-muted">
          <p className="m-0 line-clamp-2">{node.data.template || 'Empty template'}</p>
        </div>
      )
    })
    .register({
      type: 'assigner',
      label: 'Variable Assigner',
      description: 'Mutate conversation.* or loop.* variables across turns and passes',
      category: 'Logic',
      tone: 'warning',
      accentColor: BLOCK_ACCENT_COLORS.assigner,
      icon: getBlockIcon('assigner'),
      defaultWidth: 256,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        items: [
          {
            id: 'asgn-1',
            targetVariable: 'conversation.resolved_topics',
            operation: 'append',
            valueMode: 'constant',
            valueVariable: '',
            value: 'billing-triage'
          }
        ]
      }),
      render: ({ node }) => (
        <div className="space-y-1 text-[11px]">
          {(node.data.items ?? []).length > 0 ? (
            node.data.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-1.5 rounded-md bg-kumi-surface-subtle px-2 py-1"
              >
                <div className="min-w-0 shrink">
                  <VarPill varKey={item.targetVariable} />
                </div>
                <span className="shrink-0 rounded bg-kumi-surface px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-kumi-fg-muted">
                  {item.operation}
                </span>
              </div>
            ))
          ) : (
            <span className="italic text-kumi-fg-muted">No variable assignments</span>
          )}
        </div>
      )
    })
    .register({
      type: 'aggregator',
      label: 'Variable Aggregator',
      description: 'Merge branch outputs into one unified variable for downstream nodes',
      category: 'Logic',
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.aggregator,
      icon: getBlockIcon('aggregator'),
      defaultWidth: 252,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        variables: ['node-llm.text', 'node-http.body'],
        outputType: 'string',
        mode: 'first-non-empty'
      }),
      render: ({ node }) => (
        <div className="space-y-1 text-[11px]">
          <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-kumi-fg-muted">
            <span>{node.data.mode ?? 'first-non-empty'}</span>
            <span className="font-mono">{node.data.outputType}</span>
          </div>
          <div className="flex flex-col gap-1">
            {(node.data.variables ?? []).length > 0 ? (
              node.data.variables.map((v, idx) => (
                <div key={`${v}-${idx}`} className="flex items-center">
                  <VarPill varKey={v} />
                </div>
              ))
            ) : (
              <span className="text-[10.5px] italic text-kumi-fg-muted">
                No branch variables bound
              </span>
            )}
          </div>
        </div>
      )
    })
    .register({
      type: 'http',
      label: 'HTTP Request',
      description: 'Call REST webhooks or internal services with auth, cURL import & retries',
      category: 'Utilities',
      tone: 'accent',
      accentColor: BLOCK_ACCENT_COLORS.http,
      icon: getBlockIcon('http'),
      defaultWidth: 268,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        method: 'POST',
        url: 'https://httpbin.org/post',
        authType: 'bearer',
        authValue: '{{env.webhook_api_key}}',
        authHeader: 'X-API-Key',
        authUsername: '',
        headers: [{ id: 'h-1', key: 'X-Channel', value: '{{env.escalation_channel}}' }],
        params: [],
        bodyType: 'json',
        body: '{\n  "query": "{{node-start.user_query}}",\n  "channel": "{{env.escalation_channel}}"\n}',
        bodyFields: [],
        timeoutMs: 6000,
        retryEnabled: true,
        maxRetries: 2,
        errorStrategy: 'default-value',
        defaultOutputText: '{"queued":true,"channel":"{{env.escalation_channel}}"}'
      }),
      render: ({ node, renderPort }) => (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center gap-1.5 rounded-md bg-kumi-surface-subtle px-2 py-1">
            <span className="shrink-0 rounded bg-kumi-surface px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase text-kumi-fg">
              {node.data.method}
            </span>
            <span className="truncate font-mono text-[10.5px] text-kumi-fg-muted">
              {node.data.url || 'https://…'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1 text-[9.5px] font-mono text-kumi-fg-muted">
            {node.data.authType !== 'none' ? (
              <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 uppercase">
                {node.data.authType}
              </span>
            ) : null}
            {node.data.bodyType !== 'none' ? (
              <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 uppercase">
                {node.data.bodyType}
              </span>
            ) : null}
            {node.data.retryEnabled ? (
              <span className="inline-flex items-center gap-0.5 rounded bg-kumi-surface-subtle px-1.5 py-0.5">
                <RotateCw size={9} />
                {node.data.maxRetries}×
              </span>
            ) : null}
          </div>
          {node.data.errorStrategy === 'fail-branch' ? (
            <div className="relative flex h-6 items-center justify-between rounded-md bg-kumi-warning/10 px-2 text-[10.5px] font-semibold text-kumi-warning">
              <span>Exception</span>
              <span>FAIL</span>
              {renderPort('fail-branch', 'output')}
            </div>
          ) : null}
        </div>
      )
    })
    .register({
      type: 'answer',
      label: 'Answer',
      description: 'Stream a formatted reply directly to the caller mid-workflow',
      category: 'Core',
      tone: 'success',
      accentColor: BLOCK_ACCENT_COLORS.answer,
      icon: getBlockIcon('answer'),
      defaultWidth: 252,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        answer: '### Beacon Response\n{{node-llm.text}}'
      }),
      render: ({ node }) => (
        <div className="rounded-md bg-kumi-surface-subtle px-2 py-1.5 font-mono text-[10.5px] leading-snug text-kumi-fg-muted">
          <p className="m-0 line-clamp-2">{node.data.answer || 'Empty answer template'}</p>
        </div>
      )
    })
    .register({
      type: 'end',
      label: 'End',
      description: 'Collect final workflow output variables returned to caller',
      category: 'Core',
      tone: 'warning',
      accentColor: BLOCK_ACCENT_COLORS.end,
      icon: getBlockIcon('end'),
      defaultWidth: 268,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [],
      createData: () => ({
        outputs: [
          { id: 'end-1', name: 'final_answer', variable: 'node-agg.output' },
          { id: 'end-2', name: 'top_source', variable: 'node-knowledge.top_source' }
        ]
      }),
      render: ({ node }) => {
        const outputs = node.data.outputs ?? []
        return (
          <div className="space-y-1 text-[11px]">
            {outputs.length === 0 ? (
              <span className="italic text-kumi-fg-muted">No output variables mapped</span>
            ) : (
              outputs.map((out) => (
                <div
                  key={out.id}
                  className="flex flex-col gap-1 rounded-md bg-kumi-surface-subtle px-2 py-1.5"
                >
                  <span
                    title={out.name}
                    className="truncate font-mono text-[10.5px] font-semibold text-kumi-fg"
                  >
                    {out.name}
                  </span>
                  <div className="flex min-w-0 items-center">
                    <VarPill varKey={out.variable} />
                  </div>
                </div>
              ))
            )}
          </div>
        )
      }
    })
}
