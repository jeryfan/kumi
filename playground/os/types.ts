// Strongly typed frontend mirror of Kumi OS backend domain types, SSE stream events, and workspace navigation state.

export type WorkspaceLanguage = 'zh-CN' | 'en-US'
export type OsLanguage = WorkspaceLanguage

export interface WorkspaceSettings {
  readonly id: string
  readonly name: string
  readonly planBadge: string
  readonly language: WorkspaceLanguage
  readonly defaultModelId: string
  readonly autoRouteModels: boolean
  readonly themePreset: string
  readonly memoryConsolidateThreshold: number
  readonly updatedAt: string
}

export interface Project {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly iconText: string
  readonly color: string
  readonly pinned: boolean
  readonly order: number
  readonly defaultAgentIds: readonly string[]
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TopicFolder {
  readonly id: string
  readonly name: string
  readonly order: number
  readonly collapsed: boolean
  readonly createdAt: string
  readonly updatedAt: string
}

export interface Topic {
  readonly id: string
  readonly title: string
  readonly projectId: string | null
  readonly folderId: string | null
  readonly pinned: boolean
  readonly leadAgentId: string
  readonly participantAgentIds: readonly string[]
  readonly unreadCount: number
  readonly lastMessageAt: string | null
  readonly lastMessagePreview: string
  readonly autoRoute: boolean
  readonly createdAt: string
  readonly updatedAt: string
}

export type EntityMentionKind = 'topic' | 'doc' | 'agent' | 'task' | 'project'

export interface MessageEntityMention {
  readonly kind: EntityMentionKind
  readonly id: string
  readonly label: string
}

export interface MessageAttachment {
  readonly fileId: string
  readonly docNumber: number
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
}

export interface MessageToolCall {
  readonly id: string
  readonly name: string
  readonly args: Record<string, unknown>
  readonly status: 'running' | 'success' | 'error'
  readonly summary: string
  readonly result?: unknown
  readonly durationMs?: number
}

export interface TokenUsage {
  readonly inputTokens: number
  readonly outputTokens: number
  readonly totalTokens: number
  readonly costUsd: number
}

export interface OsMessage {
  readonly id: string
  readonly topicId: string
  readonly role: 'user' | 'assistant' | 'system'
  readonly authorType: 'human' | 'agent' | 'system'
  readonly authorId: string
  readonly authorName: string
  readonly authorAvatar: string
  readonly content: string
  readonly mentions: readonly MessageEntityMention[]
  readonly attachments: readonly MessageAttachment[]
  readonly toolCalls: readonly MessageToolCall[]
  readonly runId?: string
  readonly durationMs?: number
  readonly modelId?: string
  readonly usage?: TokenUsage
  readonly delegatedFromTopicId?: string
  readonly delegatedFromAgentId?: string
  readonly createdAt: string
}

export type TaskStatus = 'todo' | 'in_progress' | 'pending_review' | 'done'
export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low'

export interface OsTask {
  readonly id: string
  readonly code: string
  readonly title: string
  readonly description: string
  readonly status: TaskStatus
  readonly priority: TaskPriority
  readonly projectId: string | null
  readonly topicId: string | null
  readonly assigneeAgentId: string | null
  readonly linkedDocIds: readonly string[]
  readonly reviewerNote: string | null
  readonly runId: string | null
  readonly tags: readonly string[]
  readonly createdBy: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly completedAt: string | null
}

export interface DriveFileVersion {
  readonly version: number
  readonly content: string
  readonly updatedAt: string
  readonly updatedBy: string
}

export interface DriveFile {
  readonly id: string
  readonly docNumber: number
  readonly name: string
  readonly folderPath: string
  readonly mimeType: string
  readonly extension: string
  readonly content?: string
  readonly base64Data?: string
  readonly sizeBytes: number
  readonly projectId: string | null
  readonly createdBy: string
  readonly sourceTopicId: string | null
  readonly versions: readonly DriveFileVersion[]
  readonly createdAt: string
  readonly updatedAt: string
}

export interface DriveFileSummary {
  readonly id: string
  readonly docNumber: number
  readonly name: string
  readonly folderPath: string
  readonly mimeType: string
  readonly extension: string
  readonly sizeBytes: number
  readonly projectId: string | null
  readonly createdBy: string
  readonly sourceTopicId: string | null
  readonly versionCount: number
  readonly preview: string
  readonly createdAt: string
  readonly updatedAt: string
}

export type AgentRoleKind = 'chief' | 'specialist'
export type AgentStatus = 'idle' | 'running' | 'waiting'

export interface AgentProfile {
  readonly id: string
  readonly name: string
  readonly displayName: string
  readonly title: string
  readonly avatar: string
  readonly color: string
  readonly roleKind: AgentRoleKind
  readonly systemPrompt: string
  readonly projectIds: readonly string[]
  readonly defaultModelId: string | null
  readonly enabledTools: readonly string[]
  readonly enabledSkillIds: readonly string[]
  readonly memoryBudgetTokens: number
  readonly status: AgentStatus
  readonly activeTaskId: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type MemoryScope = 'team' | 'project' | 'agent' | 'topic'
export type MemoryCategory = 'fact' | 'preference' | 'decision' | 'progress' | 'instruction'

export interface MemoryItem {
  readonly id: string
  readonly scope: MemoryScope
  readonly projectId: string | null
  readonly agentId: string | null
  readonly topicId: string | null
  readonly title: string
  readonly content: string
  readonly category: MemoryCategory
  readonly tokens: number
  readonly expiresAt: string | null
  readonly consolidatedFromIds: readonly string[]
  readonly createdBy: string
  readonly createdAt: string
  readonly updatedAt: string
}

export interface AgentMemoryMetrics {
  readonly agentId: string
  readonly agentName: string
  readonly displayName: string
  readonly roleKind: AgentRoleKind
  readonly budgetTokens: number
  readonly teamTokens: number
  readonly projectTokens: number
  readonly agentTokens: number
  readonly totalActiveTokens: number
  readonly utilizationPct: number
  readonly overloaded: boolean
  readonly loadedProjectCount: number
  readonly loadedMemoryCount: number
  readonly expiredMemoryCount: number
  readonly expiringSoonCount: number
  readonly redundantCount: number
}

export interface MemoryCapacityReport {
  readonly computedAt: string
  readonly thresholdPct: number
  readonly totalMemories: number
  readonly activeMemories: number
  readonly expiredMemories: number
  readonly expiringSoonMemories: number
  readonly ttlAdoptionPct: number
  readonly totalActiveTokens: number
  readonly overloadedAgents: readonly AgentMemoryMetrics[]
  readonly agents: readonly AgentMemoryMetrics[]
}

export type ProviderType =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'mistral'
  | 'openrouter'
  | 'openai-compatible'

export interface ProviderModelSpec {
  readonly id: string
  readonly name: string
  readonly api: string
  readonly contextWindow: number
  readonly maxTokens: number
  readonly reasoning: boolean
}

export interface PublicProviderConfig {
  readonly id: string
  readonly name: string
  readonly providerType: ProviderType
  readonly baseUrl: string
  readonly maskedKey?: string
  readonly hasApiKey: boolean
  readonly models: readonly ProviderModelSpec[]
  readonly isDefault: boolean
  readonly enabled: boolean
  readonly lastTestedAt?: string | null
  readonly lastTestStatus?: 'ok' | 'error' | null
  readonly lastTestMessage?: string | null
  readonly updatedAt: string
}

export interface ScheduleJob {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly cronExpr: string
  readonly intervalMinutes: number
  readonly targetAgentId: string
  readonly targetTopicId: string
  readonly projectId: string | null
  readonly prompt: string
  readonly enabled: boolean
  readonly lastRunAt: string | null
  readonly nextRunAt: string | null
  readonly lastStatus: 'idle' | 'running' | 'success' | 'error' | null
  readonly lastRunId: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type SkillCategory = 'core' | 'custom' | 'mcp'

export interface SkillDefinition {
  readonly id: string
  readonly name: string
  readonly slug: string
  readonly description: string
  readonly instructions: string
  readonly category: SkillCategory
  readonly enabled: boolean
  readonly agentIds: readonly string[]
  readonly mcpEndpoint?: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type AgentRunTrigger = 'chat' | 'delegation' | 'task' | 'schedule' | 'memory-consolidate'

export type AgentRunStatus = 'running' | 'success' | 'error' | 'aborted'

export interface AgentRunSpan {
  readonly id: string
  readonly parentId?: string | null
  readonly name: string
  readonly kind: 'llm' | 'tool' | 'delegation' | 'memory'
  readonly status: 'running' | 'success' | 'error'
  readonly startedAt: string
  readonly durationMs: number
  readonly input?: unknown
  readonly output?: unknown
  readonly tokens?: number
  readonly error?: string | null
}

export interface AgentRunRecord {
  readonly id: string
  readonly topicId: string
  readonly agentId: string
  readonly agentName: string
  readonly parentRunId?: string | null
  readonly parentTopicId?: string | null
  readonly trigger: AgentRunTrigger
  readonly status: AgentRunStatus
  readonly modelId: string
  readonly startedAt: string
  readonly finishedAt: string | null
  readonly durationMs: number
  readonly inputTokens: number
  readonly outputTokens: number
  readonly totalTokens: number
  readonly costUsd: number
  readonly spans: readonly AgentRunSpan[]
  readonly error?: string | null
  readonly createdAt: string
}

export interface AuthPrincipal {
  readonly ownerId: string
  readonly mode: 'firebase' | 'guest'
  readonly email?: string
  readonly displayName?: string
}

export interface SearchHit {
  readonly kind: 'project' | 'topic' | 'message' | 'drive' | 'task' | 'memory' | 'agent'
  readonly id: string
  readonly title: string
  readonly snippet: string
  readonly meta: Record<string, unknown>
}

export interface SearchResponse {
  readonly query: string
  readonly total: number
  readonly hits: readonly SearchHit[]
}

export interface BootstrapPayload {
  readonly principal: AuthPrincipal
  readonly workspace: WorkspaceSettings
  readonly projects: readonly Project[]
  readonly folders: readonly TopicFolder[]
  readonly topics: readonly Topic[]
  readonly agents: readonly AgentProfile[]
  readonly tasks: readonly OsTask[]
  readonly driveFiles: readonly DriveFileSummary[]
  readonly memoryReport: MemoryCapacityReport
  readonly providers: readonly PublicProviderConfig[]
  readonly schedules: readonly ScheduleJob[]
  readonly skills: readonly SkillDefinition[]
  readonly recentRuns: readonly AgentRunRecord[]
  readonly activeTopicId: string | null
  readonly envProvidersAvailable: readonly string[]
}

export type ChatStreamEvent =
  | {
      readonly type: 'run_start'
      readonly runId: string
      readonly agentId: string
      readonly agentName: string
      readonly modelId: string
      readonly userMessage?: OsMessage
    }
  | { readonly type: 'thinking_delta'; readonly runId: string; readonly delta: string }
  | { readonly type: 'text_delta'; readonly runId: string; readonly delta: string }
  | { readonly type: 'tool_start'; readonly runId: string; readonly toolCall: MessageToolCall }
  | { readonly type: 'tool_end'; readonly runId: string; readonly toolCall: MessageToolCall }
  | {
      readonly type: 'message_done'
      readonly runId: string
      readonly message: OsMessage
      readonly run: AgentRunRecord
    }
  | {
      readonly type: 'error'
      readonly runId?: string
      readonly code: string
      readonly message: string
    }

export type MainViewKind =
  | 'topic'
  | 'drive'
  | 'board-full'
  | 'settings'
  | 'memory'
  | 'agents'
  | 'schedules'
  | 'skills'
  | 'providers'
  | 'activity'

export type RightDrawerView =
  | { readonly kind: 'board' }
  | { readonly kind: 'task'; readonly taskId: string }
  | { readonly kind: 'doc'; readonly fileId?: string; readonly docNumber?: number }
  | { readonly kind: 'agent'; readonly agentId: string }
  | { readonly kind: 'run'; readonly runId: string }

export interface StreamingTurnState {
  readonly runId: string
  readonly topicId: string
  readonly agentId: string
  readonly agentName: string
  readonly modelId: string
  readonly thinkingText: string
  readonly contentText: string
  readonly toolCalls: readonly MessageToolCall[]
  readonly startedAtMs: number
}
