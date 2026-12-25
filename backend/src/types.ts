// Complete domain types for Kumi OS backend entities, API contracts, and runtime telemetry.

export type WorkspaceLanguage = 'zh-CN' | 'en-US'

export interface WorkspaceSettings {
  id: string
  name: string
  planBadge: string
  language: WorkspaceLanguage
  defaultModelId: string
  autoRouteModels: boolean
  themePreset: string
  memoryConsolidateThreshold: number
  updatedAt: string
}

export interface Project {
  id: string
  name: string
  description: string
  iconText: string
  color: string
  pinned: boolean
  order: number
  defaultAgentIds: string[]
  createdAt: string
  updatedAt: string
}

export interface TopicFolder {
  id: string
  name: string
  order: number
  collapsed: boolean
  createdAt: string
  updatedAt: string
}

export interface Topic {
  id: string
  title: string
  projectId: string | null
  folderId: string | null
  pinned: boolean
  leadAgentId: string
  participantAgentIds: string[]
  unreadCount: number
  lastMessageAt: string | null
  lastMessagePreview: string
  autoRoute: boolean
  createdAt: string
  updatedAt: string
}

export type EntityMentionKind = 'topic' | 'doc' | 'agent' | 'task' | 'project'

export interface MessageEntityMention {
  kind: EntityMentionKind
  id: string
  label: string
}

export interface MessageAttachment {
  fileId: string
  docNumber: number
  name: string
  mimeType: string
  sizeBytes: number
}

export interface MessageToolCall {
  id: string
  name: string
  args: Record<string, unknown>
  status: 'running' | 'success' | 'error'
  summary: string
  result?: unknown
  durationMs?: number
}

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  totalTokens: number
  costUsd: number
}

export interface Message {
  id: string
  topicId: string
  role: 'user' | 'assistant' | 'system'
  authorType: 'human' | 'agent' | 'system'
  authorId: string
  authorName: string
  authorAvatar: string
  content: string
  mentions: MessageEntityMention[]
  attachments: MessageAttachment[]
  toolCalls: MessageToolCall[]
  runId?: string
  durationMs?: number
  modelId?: string
  usage?: TokenUsage
  delegatedFromTopicId?: string
  delegatedFromAgentId?: string
  createdAt: string
}

export type TaskStatus = 'todo' | 'in_progress' | 'pending_review' | 'done'
export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low'

export interface Task {
  id: string
  code: string
  title: string
  description: string
  status: TaskStatus
  priority: TaskPriority
  projectId: string | null
  topicId: string | null
  assigneeAgentId: string | null
  linkedDocIds: string[]
  reviewerNote: string | null
  runId: string | null
  tags: string[]
  createdBy: string
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export interface DriveFileVersion {
  version: number
  content: string
  updatedAt: string
  updatedBy: string
}

export interface DriveFile {
  id: string
  docNumber: number
  name: string
  folderPath: string
  mimeType: string
  extension: string
  content?: string
  base64Data?: string
  sizeBytes: number
  projectId: string | null
  createdBy: string
  sourceTopicId: string | null
  versions: DriveFileVersion[]
  createdAt: string
  updatedAt: string
}

export interface DriveFileSummary {
  id: string
  docNumber: number
  name: string
  folderPath: string
  mimeType: string
  extension: string
  sizeBytes: number
  projectId: string | null
  createdBy: string
  sourceTopicId: string | null
  versionCount: number
  preview: string
  createdAt: string
  updatedAt: string
}

export type AgentRoleKind = 'chief' | 'specialist'
export type AgentStatus = 'idle' | 'running' | 'waiting'

export interface AgentProfile {
  id: string
  name: string
  displayName: string
  title: string
  avatar: string
  color: string
  roleKind: AgentRoleKind
  systemPrompt: string
  projectIds: string[]
  defaultModelId: string | null
  enabledTools: string[]
  enabledSkillIds: string[]
  memoryBudgetTokens: number
  status: AgentStatus
  activeTaskId: string | null
  createdAt: string
  updatedAt: string
}

export type MemoryScope = 'team' | 'project' | 'agent' | 'topic'
export type MemoryCategory = 'fact' | 'preference' | 'decision' | 'progress' | 'instruction'

export interface MemoryItem {
  id: string
  scope: MemoryScope
  projectId: string | null
  agentId: string | null
  topicId: string | null
  title: string
  content: string
  category: MemoryCategory
  tokens: number
  expiresAt: string | null
  consolidatedFromIds: string[]
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface AgentMemoryMetrics {
  agentId: string
  agentName: string
  displayName: string
  roleKind: AgentRoleKind
  budgetTokens: number
  teamTokens: number
  projectTokens: number
  agentTokens: number
  totalActiveTokens: number
  utilizationPct: number
  overloaded: boolean
  loadedProjectCount: number
  loadedMemoryCount: number
  expiredMemoryCount: number
  expiringSoonCount: number
  redundantCount: number
}

export interface MemoryCapacityReport {
  computedAt: string
  thresholdPct: number
  totalMemories: number
  activeMemories: number
  expiredMemories: number
  expiringSoonMemories: number
  ttlAdoptionPct: number
  totalActiveTokens: number
  overloadedAgents: AgentMemoryMetrics[]
  agents: AgentMemoryMetrics[]
}

export type ProviderType =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'mistral'
  | 'openrouter'
  | 'openai-compatible'

export interface ProviderModelSpec {
  id: string
  name: string
  api: string
  contextWindow: number
  maxTokens: number
  reasoning: boolean
}

export interface ProviderConfig {
  id: string
  name: string
  providerType: ProviderType
  baseUrl: string
  encryptedApiKey?: string
  maskedKey?: string
  hasApiKey: boolean
  models: ProviderModelSpec[]
  isDefault: boolean
  enabled: boolean
  lastTestedAt?: string | null
  lastTestStatus?: 'ok' | 'error' | null
  lastTestMessage?: string | null
  updatedAt: string
}

export type PublicProviderConfig = Omit<ProviderConfig, 'encryptedApiKey'>

export interface ScheduleJob {
  id: string
  name: string
  description: string
  cronExpr: string
  intervalMinutes: number
  targetAgentId: string
  targetTopicId: string
  projectId: string | null
  prompt: string
  enabled: boolean
  lastRunAt: string | null
  nextRunAt: string | null
  lastStatus: 'idle' | 'running' | 'success' | 'error' | null
  lastRunId: string | null
  createdAt: string
  updatedAt: string
}

export type SkillCategory = 'core' | 'custom' | 'mcp'

export interface SkillDefinition {
  id: string
  name: string
  slug: string
  description: string
  instructions: string
  category: SkillCategory
  enabled: boolean
  agentIds: string[]
  mcpEndpoint?: string | null
  createdAt: string
  updatedAt: string
}

export type AgentRunTrigger = 'chat' | 'delegation' | 'task' | 'schedule' | 'memory-consolidate'

export type AgentRunStatus = 'running' | 'success' | 'error' | 'aborted'

export interface AgentRunSpan {
  id: string
  parentId?: string | null
  name: string
  kind: 'llm' | 'tool' | 'delegation' | 'memory'
  status: 'running' | 'success' | 'error'
  startedAt: string
  durationMs: number
  input?: unknown
  output?: unknown
  tokens?: number
  error?: string | null
}

export interface AgentRunRecord {
  id: string
  topicId: string
  agentId: string
  agentName: string
  parentRunId?: string | null
  parentTopicId?: string | null
  trigger: AgentRunTrigger
  status: AgentRunStatus
  modelId: string
  startedAt: string
  finishedAt: string | null
  durationMs: number
  inputTokens: number
  outputTokens: number
  totalTokens: number
  costUsd: number
  spans: AgentRunSpan[]
  error?: string | null
  createdAt: string
}

export interface AuthPrincipal {
  ownerId: string
  mode: 'firebase' | 'guest'
  email?: string
  displayName?: string
}

export interface WorkspaceEvent {
  type: string
  timestamp: string
  payload: Record<string, unknown>
}

export interface SearchHit {
  kind: 'project' | 'topic' | 'message' | 'drive' | 'task' | 'memory' | 'agent'
  id: string
  title: string
  snippet: string
  meta: Record<string, unknown>
}

export interface SearchResponse {
  query: string
  total: number
  hits: SearchHit[]
}

export interface BootstrapPayload {
  principal: AuthPrincipal
  workspace: WorkspaceSettings
  projects: Project[]
  folders: TopicFolder[]
  topics: Topic[]
  agents: AgentProfile[]
  tasks: Task[]
  driveFiles: DriveFileSummary[]
  memoryReport: MemoryCapacityReport
  providers: PublicProviderConfig[]
  schedules: ScheduleJob[]
  skills: SkillDefinition[]
  recentRuns: AgentRunRecord[]
  activeTopicId: string | null
  envProvidersAvailable: string[]
}

export const OS_COLLECTIONS = [
  'os_workspaces',
  'os_projects',
  'os_topic_folders',
  'os_topics',
  'os_messages',
  'os_tasks',
  'os_drive_files',
  'os_agents',
  'os_memories',
  'os_providers',
  'os_schedules',
  'os_skills',
  'os_runs'
] as const

export type OsCollectionName = (typeof OS_COLLECTIONS)[number]
