// Strongly typed 15-node workflow schemas, canonical condition operators, dataset descriptors, version snapshots, and sync metadata for Workflow Studio.
import {
  DEFAULT_CONDITION_OPERATORS,
  type CanvasSerializedState,
  type WorkflowConditionOperatorOption,
  type WorkflowEnvVariable,
  type WorkflowModelOption,
  type WorkflowVariableValueType
} from '@jeryfan/kumi/canvas'

export type StartFieldType =
  | 'text'
  | 'paragraph'
  | 'number'
  | 'select'
  | 'boolean'
  | 'file'
  | 'object'

export interface StartInputField {
  readonly id: string
  readonly name: string
  readonly label: string
  readonly type: StartFieldType
  readonly required: boolean
  readonly placeholder?: string
  readonly maxLength?: number
  readonly defaultValue?: string | number | boolean
  readonly options?: readonly string[]
}

export interface StartNodeData {
  readonly fields: readonly StartInputField[]
}

export type KnowledgeRetrievalMode = 'vector' | 'full-text' | 'hybrid'

export interface KnowledgeDatasetOption {
  readonly id: string
  readonly label: string
  readonly category: string
  readonly chunks: number
  readonly description?: string
}

export interface KnowledgeNodeData {
  readonly queryVariable: string
  readonly datasets: readonly string[]
  readonly retrievalMode?: KnowledgeRetrievalMode
  readonly topK: number
  readonly scoreThreshold: number
  readonly scoreThresholdEnabled?: boolean
  readonly rerankEnabled: boolean
  readonly rerankModel?: string
  readonly metadataFilter?: string
}

export interface ClassifierClass {
  readonly id: string
  readonly name: string
  readonly description?: string
}

export interface ClassifierNodeData {
  readonly queryVariable: string
  readonly model: string
  readonly temperature?: number
  readonly topP?: number
  readonly maxTokens?: number
  readonly temperatureEnabled?: boolean
  readonly topPEnabled?: boolean
  readonly maxTokensEnabled?: boolean
  readonly instructions?: string
  readonly classes: readonly ClassifierClass[]
}

export type ConditionOperator =
  | 'is'
  | 'is-not'
  | 'contains'
  | 'not-contains'
  | 'starts-with'
  | 'ends-with'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'empty'
  | 'not-empty'
  | 'is-true'
  | 'is-false'
  | 'in'
  | 'not-in'
  | 'regex'

export interface IfElseCondition {
  readonly id: string
  readonly variable: string
  readonly operator: ConditionOperator
  readonly value: string
  readonly valueMode?: 'constant' | 'variable'
}

export interface IfElseCase {
  readonly id: string
  readonly logicalOperator: 'and' | 'or'
  readonly conditions: readonly IfElseCondition[]
}

export interface IfElseNodeData {
  readonly cases: readonly IfElseCase[]
}

export type NodeErrorStrategy = 'none' | 'default-value' | 'fail-branch'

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
  readonly temperatureEnabled?: boolean
  readonly topPEnabled?: boolean
  readonly maxTokensEnabled?: boolean
  readonly presencePenalty?: number
  readonly presencePenaltyEnabled?: boolean
  readonly frequencyPenalty?: number
  readonly frequencyPenaltyEnabled?: boolean
  readonly stopSequences?: readonly string[]
  readonly stopSequencesEnabled?: boolean
  readonly contextVariable: string
  readonly messages: readonly LlmPromptMessage[]
  readonly visionEnabled?: boolean
  readonly visionVariable?: string
  readonly memoryEnabled?: boolean
  readonly memoryWindow?: number
  readonly responseFormat?: 'text' | 'json'
  readonly structuredSchema?: string
  readonly retryEnabled: boolean
  readonly maxRetries: number
  readonly errorStrategy: NodeErrorStrategy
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

export type CodeNodeLanguage = 'python' | 'javascript' | 'typescript'

export interface CodeNodeData {
  readonly language: CodeNodeLanguage
  readonly inputs: readonly VariableBinding[]
  readonly code: string
  readonly outputs: readonly TypedOutputField[]
  readonly errorStrategy?: NodeErrorStrategy
  readonly defaultOutputText?: string
}

export interface TemplateNodeData {
  readonly inputs: readonly VariableBinding[]
  readonly template: string
}

export type AggregatorMode = 'first-non-empty' | 'merge-list' | 'merge-object' | 'concat'

export interface AggregatorNodeData {
  readonly variables: readonly string[]
  readonly outputType: WorkflowVariableValueType
  readonly mode?: AggregatorMode
}

export interface KeyValueRow {
  readonly id: string
  readonly key: string
  readonly value: string
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type HttpAuthType = 'none' | 'bearer' | 'api-key' | 'basic'
export type HttpBodyType = 'none' | 'json' | 'form-data' | 'x-www-form-urlencoded' | 'raw'

export interface HttpNodeData {
  readonly method: HttpMethod
  readonly url: string
  readonly authType: HttpAuthType
  readonly authValue: string
  readonly authHeader?: string
  readonly authUsername?: string
  readonly headers: readonly KeyValueRow[]
  readonly params: readonly KeyValueRow[]
  readonly bodyType: HttpBodyType
  readonly body: string
  readonly bodyFields?: readonly KeyValueRow[]
  readonly timeoutMs: number
  readonly retryEnabled: boolean
  readonly maxRetries: number
  readonly errorStrategy: NodeErrorStrategy
  readonly defaultOutputText?: string
}

export type IterationErrorHandling = 'terminated' | 'continue-on-error' | 'remove-abnormal'

export interface IterationNodeData {
  readonly iteratorVariable: string
  readonly outputVariable: string
  readonly parallelMode?: boolean
  readonly maxConcurrency?: number
  readonly errorHandling?: IterationErrorHandling
}

export interface LoopVariableDefinition {
  readonly id: string
  readonly name: string
  readonly valueType: 'string' | 'number' | 'boolean' | 'array' | 'object'
  readonly value: unknown
}

export interface LoopNodeData {
  readonly maxIterations: number
  readonly loopVars: readonly LoopVariableDefinition[]
  readonly breakLogicalOperator: 'and' | 'or'
  readonly breakConditions: readonly IfElseCondition[]
}

export interface ExtractorParameter {
  readonly id: string
  readonly name: string
  readonly type: 'string' | 'number' | 'boolean' | 'array' | 'object'
  readonly description: string
  readonly required: boolean
  readonly options?: readonly string[]
}

export interface ParameterExtractorNodeData {
  readonly queryVariable: string
  readonly model: string
  readonly instructions: string
  readonly parameters: readonly ExtractorParameter[]
}

export type AssignerOperation =
  | 'overwrite'
  | 'clear'
  | 'append'
  | 'extend'
  | 'add'
  | 'subtract'
  | 'multiply'
  | 'divide'

export interface AssignerItem {
  readonly id: string
  readonly targetVariable: string
  readonly operation: AssignerOperation
  readonly valueMode: 'variable' | 'constant'
  readonly valueVariable: string
  readonly value: string
}

export interface AssignerNodeData {
  readonly items: readonly AssignerItem[]
}

export interface AnswerNodeData {
  readonly answer: string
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
  readonly iteration: IterationNodeData
  readonly loop: LoopNodeData
  readonly 'parameter-extractor': ParameterExtractorNodeData
  readonly assigner: AssignerNodeData
  readonly answer: AnswerNodeData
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

export type WorkflowRunOrigin = 'cloud' | 'server' | 'local'

export const STUDIO_MODELS: readonly WorkflowModelOption[] = [
  {
    id: 'claude-sonnet-4',
    label: 'Claude Sonnet 4',
    provider: 'Anthropic',
    contextWindow: '200K',
    maxOutputTokens: 16384,
    capabilities: ['vision', 'tools', 'json', 'reasoning'],
    badge: 'Balanced'
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    provider: 'Google',
    contextWindow: '1M',
    maxOutputTokens: 16384,
    capabilities: ['vision', 'tools', 'json', 'reasoning'],
    badge: 'Reasoning'
  },
  {
    id: 'gpt-4.1',
    label: 'GPT-4.1',
    provider: 'OpenAI',
    contextWindow: '128K',
    maxOutputTokens: 16384,
    capabilities: ['vision', 'tools', 'json'],
    badge: 'Fast'
  },
  {
    id: 'gpt-4.1-mini',
    label: 'GPT-4.1 Mini',
    provider: 'OpenAI',
    contextWindow: '128K',
    maxOutputTokens: 8192,
    capabilities: ['vision', 'tools', 'json'],
    badge: 'Low Latency'
  },
  {
    id: 'deepseek-r1',
    label: 'DeepSeek R1',
    provider: 'DeepSeek',
    contextWindow: '128K',
    maxOutputTokens: 8192,
    capabilities: ['reasoning', 'json'],
    badge: 'Open'
  }
]

export const BEACON_DEFAULT_DATASETS: readonly KnowledgeDatasetOption[] = [
  {
    id: 'all-wiki',
    label: 'All Beacon Workspace Wiki',
    category: 'All',
    chunks: 28,
    description: 'Complete team handbook, metering architecture, PRDs, and operational runbooks'
  },
  {
    id: 'engineering',
    label: 'Engineering & Metering Architecture',
    category: 'Engineering',
    chunks: 12,
    description: 'Edge Ingest API, UTC rollup workers, DB migration checklists, API versioning'
  },
  {
    id: 'incidents',
    label: 'Incident Response Runbooks',
    category: 'Engineering',
    chunks: 5,
    description: 'SEV-1/2/3 severity matrix, Stripe webhook DLQ checks, on-call triage'
  },
  {
    id: 'billing',
    label: 'Cycle 18 Billing & Pricing PRD',
    category: 'Product',
    chunks: 6,
    description: 'Starter, Growth, and Enterprise volume tiers, quota alerts, Stripe reconciliation'
  },
  {
    id: 'operations',
    label: 'Release & Rollback Playbooks',
    category: 'Operations',
    chunks: 5,
    description: 'Canary rollout stages (10% / 50% / 100%) and instant rollback criteria'
  }
]

export const STUDIO_CONDITION_OPERATORS: readonly WorkflowConditionOperatorOption[] = [
  ...DEFAULT_CONDITION_OPERATORS,
  {
    value: 'is-true',
    label: 'is true',
    aliases: ['is_true'],
    unary: true,
    types: ['boolean', 'any']
  },
  {
    value: 'is-false',
    label: 'is false',
    aliases: ['is_false'],
    unary: true,
    types: ['boolean', 'any']
  },
  {
    value: 'in',
    label: 'in list',
    types: ['string', 'number', 'any']
  },
  {
    value: 'not-in',
    label: 'not in list',
    aliases: ['not_in'],
    types: ['string', 'number', 'any']
  },
  {
    value: 'regex',
    label: 'matches regex',
    types: ['string', 'any']
  }
]
