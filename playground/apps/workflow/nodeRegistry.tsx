// Node registry, dynamic port/output schema builders, and crisp compact node cards with inline branch handles for Workflow Studio.
import {
  createCanvasRegistry,
  type CanvasNode,
  type CanvasPortDefinition,
  type WorkflowNodeOutputSchema
} from '@jeryfan/kumi/canvas'
import {
  Bot,
  Braces,
  Code2,
  Database,
  FileCode2,
  Flag,
  GitBranch,
  Globe,
  Layers,
  Play,
  RotateCw,
  Tag
} from 'lucide-react'
import type { ReactNode } from 'react'
import {
  CONDITION_OPERATORS,
  type AggregatorNodeData,
  type ClassifierNodeData,
  type CodeNodeData,
  type EndNodeData,
  type IfElseNodeData,
  type StartNodeData,
  type WorkflowBlockType,
  type WorkflowNodeMap
} from './types.js'

export const BLOCK_ACCENT_COLORS: Readonly<Record<WorkflowBlockType, string>> = {
  start: '#2970FF',
  knowledge: '#16B364',
  classifier: '#0E9384',
  'if-else': '#06AED4',
  llm: '#6172F3',
  code: '#2E90FA',
  template: '#0284C7',
  aggregator: '#3B82F6',
  http: '#875BF7',
  end: '#F79009'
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

  if (type === 'llm' || type === 'http') {
    // Why: LLM and HTTP nodes share the optional errorStrategy field.
    const strategy = (data as { readonly errorStrategy?: string } | undefined)?.errorStrategy
    if (strategy === 'fail-branch') {
      return [
        { id: 'out', side: 'right', hideLabel: true },
        { id: 'fail-branch', label: 'FAIL', side: 'right', inline: true, color: '#F79009' }
      ]
    }
    return [{ id: 'out', side: 'right', hideLabel: true }]
  }

  return [{ id: 'out', side: 'right', hideLabel: true }]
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
        type: f.type === 'number' ? 'number' : f.type === 'boolean' ? 'boolean' : 'string',
        description: f.label || `Workflow input ${f.name}`
      }))
    }
    case 'knowledge':
      return [
        { name: 'result', type: 'array', description: 'Top-K matched documentation chunks' },
        {
          name: 'confidence',
          type: 'number',
          description: 'Highest retrieval similarity score (0–1)'
        },
        { name: 'top_source', type: 'string', description: 'Primary cited document path' }
      ]
    case 'classifier':
      return [
        { name: 'class_name', type: 'string', description: 'Matched intent class label' },
        { name: 'class_id', type: 'string', description: 'Matched intent class identifier' }
      ]
    case 'if-else':
      return [{ name: 'matched_case', type: 'string', description: 'Selected branch identifier' }]
    case 'llm':
      return [
        { name: 'text', type: 'string', description: 'Generated assistant response text' },
        { name: 'usage', type: 'object', description: 'Token consumption metadata' }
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
          description: 'First non-empty value from active branch'
        }
      ]
    }
    case 'http':
      return [
        { name: 'body', type: 'string', description: 'Response body payload' },
        { name: 'status_code', type: 'number', description: 'HTTP status code' },
        { name: 'headers', type: 'object', description: 'HTTP response headers' }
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
      <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[10.5px] italic text-kumi-fg-muted">
        Unbound
      </span>
    )
  }
  const { scope, field } = formatVarChip(varKey)
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-kumi-ring/25 bg-kumi-ring/8 px-1.5 py-0.5 font-mono text-[10.5px] leading-none text-kumi-fg">
      <Braces size={10} className="shrink-0 text-kumi-ring" />
      {scope ? <span className="truncate text-kumi-fg-muted">{scope} /</span> : null}
      <span className="truncate font-semibold text-kumi-ring">{field}</span>
    </span>
  )
}

function operatorSymbol(op: string): string {
  return CONDITION_OPERATORS.find((item) => item.value === op)?.label ?? op
}

export function createWorkflowRegistry() {
  return createCanvasRegistry<WorkflowNodeMap>()
    .register({
      type: 'start',
      label: 'Start',
      description: 'Define initial workflow input parameters',
      category: 'Core',
      tone: 'accent',
      accentColor: BLOCK_ACCENT_COLORS.start,
      icon: getBlockIcon('start'),
      defaultWidth: 244,
      collapsible: false,
      inputs: [],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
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
                  <span className="truncate font-mono text-[11px] font-medium text-kumi-fg">
                    {field.name}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {field.required ? (
                    <span className="text-[9.5px] font-semibold uppercase text-kumi-fg-muted">
                      req
                    </span>
                  ) : null}
                  <span className="rounded bg-kumi-surface px-1 py-0.5 font-mono text-[9.5px] uppercase text-kumi-fg-muted">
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
      description: 'Query vector indexes for grounded context chunks',
      category: 'Core',
      tone: 'success',
      accentColor: BLOCK_ACCENT_COLORS.knowledge,
      icon: getBlockIcon('knowledge'),
      defaultWidth: 252,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        queryVariable: 'node-start.user_query',
        datasets: ['kumi-architecture-docs'],
        topK: 5,
        scoreThreshold: 0.78,
        rerankEnabled: true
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
                  <span className="truncate font-medium text-kumi-fg">{ds}</span>
                </div>
              ))
            ) : (
              <span className="text-kumi-fg-muted italic">No knowledge base selected</span>
            )}
          </div>
          <div className="flex items-center justify-between text-[10.5px] text-kumi-fg-muted">
            <span>Top-{node.data.topK}</span>
            <span>Score ≥ {node.data.scoreThreshold.toFixed(2)}</span>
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
      description: 'Route queries into semantic intent categories',
      category: 'Understanding',
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.classifier,
      icon: getBlockIcon('classifier'),
      defaultWidth: 252,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [
        { id: 'cls-tech', label: 'Technical Support', side: 'right', inline: true },
        { id: 'cls-billing', label: 'Billing & Account', side: 'right', inline: true }
      ],
      createData: () => ({
        queryVariable: 'node-start.user_query',
        model: 'gpt-4.1',
        classes: [
          { id: 'cls-tech', name: 'Technical Support' },
          { id: 'cls-billing', name: 'Billing & Account' }
        ]
      }),
      render: ({ node, renderPort }) => (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between rounded-md bg-kumi-surface-subtle px-2 py-1">
            <span className="font-mono text-[10.5px] font-medium text-kumi-fg">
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
                <span className="text-[10px] font-semibold uppercase tracking-wide text-kumi-fg-muted">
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
      type: 'if-else',
      label: 'IF / ELSE',
      description: 'Split execution into conditional branches with AND/OR rules',
      category: 'Logic',
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS['if-else'],
      icon: getBlockIcon('if-else'),
      defaultWidth: 268,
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
                value: '0.80'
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
                    caseItem.conditions.map((cond, condIdx) => (
                      <div key={cond.id} className="relative">
                        <div className="flex items-center gap-1 rounded-md bg-kumi-surface-subtle px-1.5 py-1">
                          <div className="min-w-0 shrink">
                            <VarPill varKey={cond.variable} />
                          </div>
                          <span className="shrink-0 text-[10px] font-medium text-kumi-fg-muted">
                            {operatorSymbol(cond.operator)}
                          </span>
                          {cond.operator !== 'is_empty' && cond.operator !== 'is_not_empty' ? (
                            <span className="truncate font-mono text-[10.5px] font-semibold text-kumi-fg">
                              {cond.value || '""'}
                            </span>
                          ) : null}
                        </div>
                        {condIdx < caseItem.conditions.length - 1 ? (
                          <div className="flex justify-end pe-1 pt-0.5 text-[9.5px] font-bold uppercase text-kumi-ring">
                            {caseItem.logicalOperator}
                          </div>
                        ) : null}
                      </div>
                    ))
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
      type: 'llm',
      label: 'LLM',
      description: 'Invoke language models with structured prompt messages',
      category: 'Core',
      tone: 'accent',
      accentColor: BLOCK_ACCENT_COLORS.llm,
      icon: getBlockIcon('llm'),
      defaultWidth: 266,
      resizable: true,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        model: 'claude-sonnet-4',
        temperature: 0.2,
        topP: 0.9,
        maxTokens: 1024,
        contextVariable: 'node-knowledge.result',
        messages: [
          {
            id: 'msg-sys',
            role: 'system',
            text: 'You are a concise technical specialist. Answer in {{node-start.locale}} using verified context:\n{{node-knowledge.result}}'
          },
          {
            id: 'msg-user',
            role: 'user',
            text: '{{node-start.user_query}}'
          }
        ],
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
              T={node.data.temperature.toFixed(1)}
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
          <div className="flex items-center justify-between text-[10.5px] text-kumi-fg-muted">
            <span>{node.data.messages.length} prompt messages</span>
            {node.data.retryEnabled ? (
              <span className="inline-flex items-center gap-1 rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[9.5px] font-medium text-kumi-fg">
                <RotateCw size={9.5} />
                Retry {node.data.maxRetries}×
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
      type: 'code',
      label: 'Code',
      description: 'Execute TypeScript or Python transformations with typed outputs',
      category: 'Transform',
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.code,
      icon: getBlockIcon('code'),
      defaultWidth: 248,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        language: 'typescript',
        inputs: [{ id: 'in-1', name: 'query', variable: 'node-start.user_query' }],
        code: 'export function main({ query }: { query: string }) {\n  return {\n    normalized: query.trim(),\n    word_count: query.trim().split(/\\s+/).length\n  }\n}',
        outputs: [
          { id: 'out-1', name: 'normalized', type: 'string' },
          { id: 'out-2', name: 'word_count', type: 'number' }
        ]
      }),
      render: ({ node }) => (
        <div className="space-y-1 text-[11px]">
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
        </div>
      )
    })
    .register({
      type: 'template',
      label: 'Template',
      description: 'Format variables into clean Markdown or structured text',
      category: 'Transform',
      tone: 'info',
      accentColor: BLOCK_ACCENT_COLORS.template,
      icon: getBlockIcon('template'),
      defaultWidth: 244,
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
        outputType: 'string'
      }),
      render: ({ node }) => (
        <div className="space-y-1 text-[11px]">
          <div className="text-[10px] font-medium uppercase tracking-wide text-kumi-fg-muted">
            Assign Variables ({node.data.outputType})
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
      description: 'Call REST webhooks or internal microservices with auth & headers',
      category: 'Utilities',
      tone: 'accent',
      accentColor: BLOCK_ACCENT_COLORS.http,
      icon: getBlockIcon('http'),
      defaultWidth: 262,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [{ id: 'out', side: 'right', hideLabel: true }],
      createData: () => ({
        method: 'POST',
        url: 'https://api.kumi.dev/v1/tickets/escalate',
        authType: 'bearer',
        authValue: '{{env.webhook_api_key}}',
        headers: [{ id: 'h-1', key: 'X-Channel', value: '{{env.escalation_channel}}' }],
        params: [],
        bodyType: 'json',
        body: '{"query":"{{node-start.user_query}}","confidence":{{node-knowledge.confidence}}}',
        timeoutMs: 4000,
        retryEnabled: true,
        maxRetries: 2,
        errorStrategy: 'none'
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
      type: 'end',
      label: 'End',
      description: 'Collect final workflow output variables returned to caller',
      category: 'Core',
      tone: 'warning',
      accentColor: BLOCK_ACCENT_COLORS.end,
      icon: getBlockIcon('end'),
      defaultWidth: 244,
      collapsible: false,
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [],
      createData: () => ({
        outputs: [
          { id: 'end-1', name: 'final_answer', variable: 'node-agg.output' },
          { id: 'end-2', name: 'source', variable: 'node-knowledge.top_source' }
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
                  className="flex items-center justify-between gap-1.5 rounded-md bg-kumi-surface-subtle px-2 py-1"
                >
                  <span className="truncate font-mono text-[10.5px] font-semibold text-kumi-fg">
                    {out.name}
                  </span>
                  <VarPill varKey={out.variable} />
                </div>
              ))
            )}
          </div>
        )
      }
    })
}
