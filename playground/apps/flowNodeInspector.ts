// Schema builders, output schemas, and value mappers connecting FlowCanvasApp nodes to PropertyInspector (playground-only).
import type { CanvasController, CanvasNode, WorkflowNodeOutputSchema } from '@jeryfan/kumi/canvas'
import type {
  InspectorChangeDetail,
  InspectorSection,
  InspectorValues,
  InspectorVariableOption
} from '@jeryfan/kumi/inspector'

export const DEFAULT_LLM_SYSTEM_PROMPT =
  'Answer {{node-start.user_query}} in {{node-start.locale}} using verified chunks:\n{{node-knowledge.chunks}}'

export const DEFAULT_WEBHOOK_PAYLOAD =
  '{"channel":"{{env.escalation_channel}}","query":"{{node-start.user_query}}","confidence":{{node-knowledge.confidence}}}'

export const DEFAULT_OUTPUT_TEMPLATE =
  '{{node-llm.answer}}\n\n— Cited from {{node-knowledge.top_source}}'

const INITIAL_NODE_TITLES: Readonly<Record<string, string>> = {
  'node-start': 'Start',
  'node-knowledge': 'Knowledge Base',
  'node-router': 'Intent Router',
  'node-llm': 'LLM Synthesizer',
  'node-webhook': 'Ticket Escalation',
  'node-output': 'Reply Output'
}

export interface FlowTriggerData {
  readonly triggerType: string
  readonly fields: readonly string[]
}

export interface FlowKnowledgeData {
  readonly queryVariable: string
  readonly dataset: string
  readonly topK: number
  readonly threshold: number
}

export interface FlowConditionData {
  readonly scoreVariable: string
  readonly expression: string
  readonly branches: readonly string[]
}

export interface FlowLlmData {
  readonly model: string
  readonly temperature: number
  readonly systemPrompt: string
}

export interface FlowHttpData {
  readonly method: 'GET' | 'POST'
  readonly endpoint: string
  readonly timeoutMs: number
  readonly payloadTemplate: string
}

export interface FlowCodeData {
  readonly runtime: string
  readonly summary: string
  readonly expressionTemplate: string
}

export interface FlowOutputData {
  readonly format: string
  readonly stream: boolean
  readonly responseTemplate: string
}

export function getFlowNodeOutputsSchema(node: CanvasNode): readonly WorkflowNodeOutputSchema[] {
  switch (node.type) {
    case 'trigger':
      return [
        { name: 'user_query', type: 'string', description: 'Incoming end-user support question' },
        { name: 'locale', type: 'string', description: 'BCP-47 response locale (e.g. en, zh-CN)' }
      ]
    case 'knowledge':
      return [
        { name: 'chunks', type: 'array', description: 'Top-K retrieved documentation passages' },
        {
          name: 'confidence',
          type: 'number',
          description: 'Highest cosine similarity score (0–1)'
        },
        { name: 'top_source', type: 'string', description: 'Primary matched document path' }
      ]
    case 'condition':
      return [
        { name: 'branch', type: 'string', description: 'Selected routing branch identifier' },
        { name: 'matched', type: 'boolean', description: 'Whether the technical threshold passed' }
      ]
    case 'llm':
      return [
        { name: 'answer', type: 'string', description: 'Synthesized grounded response markdown' },
        { name: 'citations', type: 'array', description: 'Referenced architecture documents' }
      ]
    case 'http':
      return [
        { name: 'ticket_id', type: 'string', description: 'Created escalation ticket ID' },
        { name: 'status_code', type: 'number', description: 'Upstream HTTP status code' }
      ]
    case 'code':
      return [{ name: 'transformed', type: 'object', description: 'Normalized structured payload' }]
    case 'output':
      return [{ name: 'reply', type: 'string', description: 'Final delivered client response' }]
    default:
      return []
  }
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function readStrings(value: unknown, fallback: readonly string[]): readonly string[] {
  if (!Array.isArray(value)) return fallback
  return value.filter((item): item is string => typeof item === 'string')
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

export function buildNodeInspectorSections(
  nodeId: string,
  nodeType: string,
  upstreamVariables: readonly InspectorVariableOption[] = []
): readonly InspectorSection[] {
  const defaultTitle = INITIAL_NODE_TITLES[nodeId]
  const identitySection: InspectorSection = {
    id: 'identity',
    title: 'Identity',
    fields: [
      {
        key: 'title',
        label: 'Title',
        kind: 'text',
        defaultValue: defaultTitle,
        validate: (v) =>
          typeof v === 'string' && v.trim().length === 0 ? 'Title is required' : null
      },
      {
        key: 'nodeType',
        label: 'Type',
        kind: 'readonly'
      },
      {
        key: 'nodeId',
        label: 'Node ID',
        kind: 'readonly'
      }
    ]
  }

  const parameterSection = buildNodeParameterSection(nodeType, upstreamVariables)

  const geometrySection: InspectorSection = {
    id: 'geometry',
    title: 'Layout',
    defaultCollapsed: true,
    fields: [
      {
        key: 'x',
        label: 'Position X',
        kind: 'number',
        step: 4,
        unit: 'px'
      },
      {
        key: 'y',
        label: 'Position Y',
        kind: 'number',
        step: 4,
        unit: 'px'
      }
    ]
  }

  return parameterSection
    ? [identitySection, parameterSection, geometrySection]
    : [identitySection, geometrySection]
}

function buildNodeParameterSection(
  nodeType: string,
  upstreamVariables: readonly InspectorVariableOption[]
): InspectorSection | null {
  switch (nodeType) {
    case 'llm':
      return {
        id: 'model',
        title: 'Model & Prompt',
        fields: [
          {
            key: 'model',
            label: 'Model',
            kind: 'select',
            defaultValue: 'claude-sonnet-4',
            options: [
              { value: 'claude-sonnet-4', label: 'claude-sonnet-4', description: 'Balanced' },
              { value: 'gemini-2.5-pro', label: 'gemini-2.5-pro', description: 'Reasoning' },
              { value: 'gpt-4.1', label: 'gpt-4.1', description: 'Fast' }
            ]
          },
          {
            key: 'temperature',
            label: 'Temperature',
            kind: 'slider',
            min: 0,
            max: 1,
            step: 0.1,
            defaultValue: 0.2,
            formatValue: (v) => (typeof v === 'number' ? v.toFixed(1) : '0.2')
          },
          {
            key: 'systemPrompt',
            label: 'Prompt template',
            kind: 'template',
            rows: 5,
            defaultValue: DEFAULT_LLM_SYSTEM_PROMPT,
            variables: upstreamVariables,
            placeholder: 'Write instructions or type / to insert upstream variables…'
          }
        ]
      }
    case 'knowledge':
      return {
        id: 'retrieval',
        title: 'Retrieval',
        fields: [
          {
            key: 'queryVariable',
            label: 'Query variable',
            kind: 'variable',
            defaultValue: 'node-start.user_query',
            variables: upstreamVariables
          },
          {
            key: 'dataset',
            label: 'Index',
            kind: 'text',
            defaultValue: 'kumi-docs-v2'
          },
          {
            key: 'topK',
            label: 'Top-K',
            kind: 'number',
            min: 1,
            max: 20,
            step: 1,
            defaultValue: 5
          },
          {
            key: 'threshold',
            label: 'Min score',
            kind: 'slider',
            min: 0,
            max: 1,
            step: 0.02,
            defaultValue: 0.78,
            formatValue: (v) => (typeof v === 'number' ? v.toFixed(2) : '0.78')
          }
        ]
      }
    case 'condition':
      return {
        id: 'logic',
        title: 'Routing',
        fields: [
          {
            key: 'scoreVariable',
            label: 'Score input',
            kind: 'variable',
            defaultValue: 'node-knowledge.confidence',
            variables: upstreamVariables
          },
          {
            key: 'expression',
            label: 'Expression',
            kind: 'code',
            rows: 2,
            defaultValue: 'confidence >= 0.80'
          },
          {
            key: 'branches',
            label: 'Branches',
            kind: 'tags',
            defaultValue: ['Technical', 'Escalate']
          }
        ]
      }
    case 'http':
      return {
        id: 'http',
        title: 'Webhook',
        fields: [
          {
            key: 'method',
            label: 'Method',
            kind: 'select',
            defaultValue: 'POST',
            options: [
              { value: 'POST', label: 'POST' },
              { value: 'GET', label: 'GET' }
            ]
          },
          {
            key: 'endpoint',
            label: 'Endpoint',
            kind: 'text',
            defaultValue: '/v1/tickets/escalate',
            validate: (v) =>
              typeof v === 'string' && !v.startsWith('/') ? 'Path should start with /' : null
          },
          {
            key: 'timeoutMs',
            label: 'Timeout',
            kind: 'number',
            min: 500,
            max: 30000,
            step: 250,
            unit: 'ms',
            defaultValue: 4000
          },
          {
            key: 'payloadTemplate',
            label: 'JSON body',
            kind: 'template',
            rows: 3,
            defaultValue: DEFAULT_WEBHOOK_PAYLOAD,
            variables: upstreamVariables
          }
        ]
      }
    case 'trigger':
      return {
        id: 'trigger',
        title: 'Entry Payload',
        fields: [
          {
            key: 'triggerType',
            label: 'Source',
            kind: 'select',
            defaultValue: 'Chat Input',
            options: [
              { value: 'Chat Input', label: 'Chat Input' },
              { value: 'API Webhook', label: 'API Webhook' },
              { value: 'Cron Schedule', label: 'Cron Schedule' }
            ]
          },
          {
            key: 'fields',
            label: 'Input fields',
            kind: 'tags',
            defaultValue: ['user_query', 'locale']
          }
        ]
      }
    case 'code':
      return {
        id: 'code',
        title: 'Transform',
        fields: [
          {
            key: 'runtime',
            label: 'Runtime',
            kind: 'select',
            defaultValue: 'TypeScript',
            options: [
              { value: 'TypeScript', label: 'TypeScript' },
              { value: 'Python 3.12', label: 'Python 3.12' }
            ]
          },
          {
            key: 'summary',
            label: 'Summary',
            kind: 'text',
            defaultValue: 'Normalize citations and redact PII'
          },
          {
            key: 'expressionTemplate',
            label: 'Template input',
            kind: 'template',
            rows: 3,
            defaultValue: 'return normalize({{node-start.user_query}})',
            variables: upstreamVariables
          }
        ]
      }
    case 'output':
      return {
        id: 'output',
        title: 'Delivery',
        fields: [
          {
            key: 'format',
            label: 'Format',
            kind: 'select',
            defaultValue: 'Markdown Stream',
            options: [
              { value: 'Markdown Stream', label: 'Markdown Stream' },
              { value: 'Structured JSON', label: 'Structured JSON' },
              { value: 'Plain Text', label: 'Plain Text' }
            ]
          },
          {
            key: 'stream',
            label: 'Stream response',
            kind: 'boolean',
            defaultValue: true
          },
          {
            key: 'responseTemplate',
            label: 'Reply template',
            kind: 'template',
            rows: 3,
            defaultValue: DEFAULT_OUTPUT_TEMPLATE,
            variables: upstreamVariables
          }
        ]
      }
    default:
      return null
  }
}

export function extractNodeInspectorValues(node: CanvasNode): InspectorValues {
  const base: Record<string, unknown> = {
    title: node.title,
    nodeType: node.type,
    nodeId: node.id,
    x: Math.round(node.position.x),
    y: Math.round(node.position.y)
  }

  if (typeof node.data === 'object' && node.data !== null) {
    for (const [k, v] of Object.entries(node.data)) {
      base[k] = v
    }
  }
  return base
}

export function applyNodeInspectorValues(
  controller: CanvasController,
  node: CanvasNode,
  nextValues: InspectorValues,
  detail?: InspectorChangeDetail
): void {
  const singleKey = detail && detail.source !== 'reset-all' ? detail.key : undefined

  if (!singleKey || singleKey === 'title') {
    const nextTitle = readString(nextValues.title, node.title)
    if (nextTitle !== node.title) {
      controller.updateNode(node.id, { title: nextTitle })
    }
    if (singleKey === 'title') return
  }

  if (!singleKey || singleKey === 'x' || singleKey === 'y') {
    const nextX = readNumber(nextValues.x, node.position.x)
    const nextY = readNumber(nextValues.y, node.position.y)
    if (nextX !== node.position.x || nextY !== node.position.y) {
      controller.updateNode(node.id, { position: { x: nextX, y: nextY } })
    }
    if (singleKey === 'x' || singleKey === 'y') return
  }

  switch (node.type) {
    case 'llm':
      controller.updateNodeData<FlowLlmData>(node.id, (prev) => {
        const model = readString(nextValues.model, prev.model)
        const temperature = readNumber(nextValues.temperature, prev.temperature)
        const systemPrompt = readString(nextValues.systemPrompt, prev.systemPrompt)
        if (
          model === prev.model &&
          Object.is(temperature, prev.temperature) &&
          systemPrompt === prev.systemPrompt
        ) {
          return prev
        }
        return { model, temperature, systemPrompt }
      })
      break
    case 'knowledge':
      controller.updateNodeData<FlowKnowledgeData>(node.id, (prev) => {
        const queryVariable = readString(nextValues.queryVariable, prev.queryVariable)
        const dataset = readString(nextValues.dataset, prev.dataset)
        const topK = readNumber(nextValues.topK, prev.topK)
        const threshold = readNumber(nextValues.threshold, prev.threshold)
        if (
          queryVariable === prev.queryVariable &&
          dataset === prev.dataset &&
          Object.is(topK, prev.topK) &&
          Object.is(threshold, prev.threshold)
        ) {
          return prev
        }
        return { queryVariable, dataset, topK, threshold }
      })
      break
    case 'condition':
      controller.updateNodeData<FlowConditionData>(node.id, (prev) => {
        const scoreVariable = readString(nextValues.scoreVariable, prev.scoreVariable)
        const expression = readString(nextValues.expression, prev.expression)
        const branches = readStrings(nextValues.branches, prev.branches)
        if (
          scoreVariable === prev.scoreVariable &&
          expression === prev.expression &&
          sameStringArray(branches, prev.branches)
        ) {
          return prev
        }
        return { scoreVariable, expression, branches }
      })
      break
    case 'http':
      controller.updateNodeData<FlowHttpData>(node.id, (prev) => {
        const method =
          nextValues.method === 'GET' || nextValues.method === 'POST'
            ? nextValues.method
            : prev.method
        const endpoint = readString(nextValues.endpoint, prev.endpoint)
        const timeoutMs = readNumber(nextValues.timeoutMs, prev.timeoutMs)
        const payloadTemplate = readString(nextValues.payloadTemplate, prev.payloadTemplate)
        if (
          method === prev.method &&
          endpoint === prev.endpoint &&
          Object.is(timeoutMs, prev.timeoutMs) &&
          payloadTemplate === prev.payloadTemplate
        ) {
          return prev
        }
        return { method, endpoint, timeoutMs, payloadTemplate }
      })
      break
    case 'trigger':
      controller.updateNodeData<FlowTriggerData>(node.id, (prev) => {
        const triggerType = readString(nextValues.triggerType, prev.triggerType)
        const fields = readStrings(nextValues.fields, prev.fields)
        if (triggerType === prev.triggerType && sameStringArray(fields, prev.fields)) {
          return prev
        }
        return { triggerType, fields }
      })
      break
    case 'code':
      controller.updateNodeData<FlowCodeData>(node.id, (prev) => {
        const runtime = readString(nextValues.runtime, prev.runtime)
        const summary = readString(nextValues.summary, prev.summary)
        const expressionTemplate = readString(
          nextValues.expressionTemplate,
          prev.expressionTemplate
        )
        if (
          runtime === prev.runtime &&
          summary === prev.summary &&
          expressionTemplate === prev.expressionTemplate
        ) {
          return prev
        }
        return { runtime, summary, expressionTemplate }
      })
      break
    case 'output':
      controller.updateNodeData<FlowOutputData>(node.id, (prev) => {
        const format = readString(nextValues.format, prev.format)
        const stream = readBoolean(nextValues.stream, prev.stream)
        const responseTemplate = readString(nextValues.responseTemplate, prev.responseTemplate)
        if (
          format === prev.format &&
          stream === prev.stream &&
          responseTemplate === prev.responseTemplate
        ) {
          return prev
        }
        return { format, stream, responseTemplate }
      })
      break
  }
}
