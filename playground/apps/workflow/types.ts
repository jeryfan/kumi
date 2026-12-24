// Strongly typed node schemas, condition operators, presets, version snapshots, and sync metadata for the Workflow Studio playground.
import type {
  CanvasSerializedState,
  WorkflowEnvVariable,
  WorkflowVariableValueType
} from '@jeryfan/kumi/canvas'

export type StartFieldType = 'text' | 'paragraph' | 'number' | 'select' | 'boolean'

export interface StartInputField {
  readonly id: string
  readonly name: string
  readonly label: string
  readonly type: StartFieldType
  readonly required: boolean
  readonly defaultValue?: string | number | boolean
  readonly options?: readonly string[]
}

export interface StartNodeData {
  readonly fields: readonly StartInputField[]
}

export interface KnowledgeNodeData {
  readonly queryVariable: string
  readonly datasets: readonly string[]
  readonly topK: number
  readonly scoreThreshold: number
  readonly rerankEnabled: boolean
}

export interface ClassifierClass {
  readonly id: string
  readonly name: string
}

export interface ClassifierNodeData {
  readonly queryVariable: string
  readonly model: string
  readonly classes: readonly ClassifierClass[]
}

export type ConditionOperator =
  | 'contains'
  | 'not_contains'
  | 'equals'
  | 'not_equals'
  | 'starts_with'
  | 'ends_with'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'is_empty'
  | 'is_not_empty'

export interface IfElseCondition {
  readonly id: string
  readonly variable: string
  readonly operator: ConditionOperator
  readonly value: string
}

export interface IfElseCase {
  readonly id: string
  readonly logicalOperator: 'and' | 'or'
  readonly conditions: readonly IfElseCondition[]
}

export interface IfElseNodeData {
  readonly cases: readonly IfElseCase[]
}

export type LlmErrorStrategy = 'none' | 'default-value' | 'fail-branch'

export interface LlmPromptMessage {
  readonly id: string
  readonly role: 'system' | 'user' | 'assistant'
  readonly text: string
}

export interface LlmNodeData {
  readonly model: string
  readonly temperature: number
  readonly topP: number
  readonly maxTokens: number
  readonly contextVariable: string
  readonly messages: readonly LlmPromptMessage[]
  readonly retryEnabled: boolean
  readonly maxRetries: number
  readonly errorStrategy: LlmErrorStrategy
  readonly defaultOutputText: string
}

export interface VariableBinding {
  readonly id: string
  readonly name: string
  readonly variable: string
}

export interface TypedOutputField {
  readonly id: string
  readonly name: string
  readonly type: WorkflowVariableValueType
}

export interface CodeNodeData {
  readonly language: 'typescript' | 'python'
  readonly inputs: readonly VariableBinding[]
  readonly code: string
  readonly outputs: readonly TypedOutputField[]
}

export interface TemplateNodeData {
  readonly inputs: readonly VariableBinding[]
  readonly template: string
}

export interface AggregatorNodeData {
  readonly variables: readonly string[]
  readonly outputType: WorkflowVariableValueType
}

export interface KeyValueRow {
  readonly id: string
  readonly key: string
  readonly value: string
}

export interface HttpNodeData {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly url: string
  readonly authType: 'none' | 'bearer' | 'api-key'
  readonly authValue: string
  readonly headers: readonly KeyValueRow[]
  readonly params: readonly KeyValueRow[]
  readonly bodyType: 'none' | 'json' | 'raw'
  readonly body: string
  readonly timeoutMs: number
  readonly retryEnabled: boolean
  readonly maxRetries: number
  readonly errorStrategy: LlmErrorStrategy
}

export interface EndNodeData {
  readonly outputs: readonly VariableBinding[]
}

export interface WorkflowNodeMap {
  readonly start: StartNodeData
  readonly knowledge: KnowledgeNodeData
  readonly classifier: ClassifierNodeData
  readonly 'if-else': IfElseNodeData
  readonly llm: LlmNodeData
  readonly code: CodeNodeData
  readonly template: TemplateNodeData
  readonly aggregator: AggregatorNodeData
  readonly http: HttpNodeData
  readonly end: EndNodeData
}

export type WorkflowBlockType = keyof WorkflowNodeMap

export interface WorkflowVersionSnapshot {
  readonly id: string
  readonly label: string
  readonly notes: string
  readonly createdAt: string
  readonly graph: CanvasSerializedState
  readonly envVars: readonly WorkflowEnvVariable[]
  readonly convVars: readonly WorkflowEnvVariable[]
}

export interface WorkflowDslDocument {
  readonly schemaVersion: 1
  readonly name: string
  readonly exportedAt: string
  readonly graph: CanvasSerializedState
  readonly envVars: readonly WorkflowEnvVariable[]
  readonly convVars: readonly WorkflowEnvVariable[]
}

export interface WorkflowSyncMeta {
  readonly workflowName: string
  readonly envVars: readonly WorkflowEnvVariable[]
  readonly convVars: readonly WorkflowEnvVariable[]
}

export const AVAILABLE_MODELS = [
  { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', badge: 'Balanced' },
  { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', badge: 'Reasoning' },
  { value: 'gpt-4.1', label: 'GPT-4.1', badge: 'Fast' },
  { value: 'deepseek-r1', label: 'DeepSeek R1', badge: 'Open' }
] as const

export const AVAILABLE_DATASETS = [
  { id: 'kumi-architecture-docs', label: 'Kumi Architecture Docs', chunks: 142 },
  { id: 'component-api-reference', label: 'Component API Reference', chunks: 318 },
  { id: 'incident-runbooks', label: 'Incident Runbooks', chunks: 86 },
  { id: 'billing-and-sla-faq', label: 'Billing & SLA FAQ', chunks: 64 }
] as const

export const CONDITION_OPERATORS: readonly {
  readonly value: ConditionOperator
  readonly label: string
  readonly unary?: boolean
}[] = [
  { value: 'gte', label: '>=' },
  { value: 'gt', label: '>' },
  { value: 'lte', label: '<=' },
  { value: 'lt', label: '<' },
  { value: 'equals', label: 'is' },
  { value: 'not_equals', label: 'is not' },
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'starts_with', label: 'starts with' },
  { value: 'ends_with', label: 'ends with' },
  { value: 'is_empty', label: 'is empty', unary: true },
  { value: 'is_not_empty', label: 'is not empty', unary: true }
]
