// Strongly typed REST & SSE client for Kumi OS backend with Firebase Auth Bearer + opaque guest session support.
import { auth } from '../firebase.js'
import type {
  AgentProfile,
  AgentRunRecord,
  BootstrapPayload,
  ChatStreamEvent,
  DriveFile,
  DriveFileSummary,
  MemoryCapacityReport,
  MemoryCategory,
  MemoryItem,
  MemoryScope,
  MessageAttachment,
  MessageEntityMention,
  OsMessage,
  OsTask,
  Project,
  ProviderModelSpec,
  ProviderType,
  PublicProviderConfig,
  ScheduleJob,
  SearchResponse,
  SkillCategory,
  SkillDefinition,
  TaskPriority,
  TaskStatus,
  Topic,
  TopicFolder,
  WorkspaceSettings
} from './types.js'

const SESSION_STORAGE_KEY = 'kumi-os:guest-session-id'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export function getOrCreateGuestSessionId(): string {
  if (typeof window === 'undefined') {
    return 'ssr-guest-session'
  }
  try {
    const existing = window.localStorage.getItem(SESSION_STORAGE_KEY)
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing
    }
    const fresh =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
    window.localStorage.setItem(SESSION_STORAGE_KEY, fresh)
    return fresh
  } catch {
    // Why: restricted storage contexts fall back to an ephemeral in-memory session identifier.
    return `ephemeral_${Date.now().toString(36)}`
  }
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'X-Kumi-Session-Id': getOrCreateGuestSessionId()
  }
  const user = auth.currentUser
  if (user) {
    try {
      const token = await user.getIdToken()
      if (token) {
        headers.Authorization = `Bearer ${token}`
      }
    } catch {
      // Why: expired/offline Firebase token falls back gracefully to guest session header without blocking UI load.
    }
  }
  return headers
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  try {
    // Why: backend JSON error payloads follow { code?, error?, message?, detail? }.
    const body = (await res.json()) as {
      code?: unknown
      error?: unknown
      message?: unknown
      detail?: unknown
    }
    const code =
      typeof body.code === 'string'
        ? body.code
        : typeof body.error === 'string'
          ? body.error
          : `HTTP_${res.status}`
    const message =
      typeof body.message === 'string'
        ? body.message
        : typeof body.detail === 'string'
          ? body.detail
          : `Request failed (${res.status})`
    return new ApiError(res.status, code, message)
  } catch {
    // Why: non-JSON error body from proxy or network layer falls back to HTTP status text.
    return new ApiError(res.status, `HTTP_${res.status}`, res.statusText || `HTTP ${res.status}`)
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const authHeaders = await buildAuthHeaders()
  const headers: Record<string, string> = {
    ...authHeaders,
    ...(init?.body ? { 'Content-Type': 'application/json' } : {})
  }
  const timeoutController = init?.signal ? null : new AbortController()
  const timeoutId =
    timeoutController && typeof window !== 'undefined'
      ? window.setTimeout(() => timeoutController.abort(), 20_000)
      : null
  try {
    const res = await fetch(path, {
      ...init,
      signal: init?.signal ?? timeoutController?.signal,
      headers: {
        ...headers,
        ...(init?.headers as Record<string, string> | undefined)
      }
    })
    if (!res.ok) {
      throw await parseErrorResponse(res)
    }
    if (res.status === 204) {
      // Why: callers expecting void on 204 No Content do not consume a JSON payload.
      return undefined as T
    }
    return (await res.json()) as T
  } finally {
    if (timeoutId !== null) window.clearTimeout(timeoutId)
  }
}

export async function fetchBootstrap(): Promise<BootstrapPayload> {
  return requestJson<BootstrapPayload>('/api/bootstrap')
}

export async function updateWorkspace(
  patch: Partial<
    Pick<
      WorkspaceSettings,
      | 'name'
      | 'planBadge'
      | 'language'
      | 'defaultModelId'
      | 'autoRouteModels'
      | 'themePreset'
      | 'memoryConsolidateThreshold'
    >
  >
): Promise<WorkspaceSettings> {
  return requestJson<WorkspaceSettings>('/api/workspace', {
    method: 'PATCH',
    body: JSON.stringify(patch)
  })
}

export async function createProject(input: {
  readonly name: string
  readonly description?: string
  readonly iconText?: string
  readonly color?: string
  readonly pinned?: boolean
  readonly defaultAgentIds?: readonly string[]
}): Promise<Project> {
  return requestJson<Project>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export async function updateProject(
  id: string,
  patch: Partial<{
    readonly name: string
    readonly description: string
    readonly iconText: string
    readonly color: string
    readonly pinned: boolean
    readonly order: number
    readonly defaultAgentIds: readonly string[]
  }>
): Promise<Project> {
  return requestJson<Project>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  })
}

export async function deleteProject(id: string): Promise<void> {
  await requestJson<unknown>(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createTopicFolder(input: {
  readonly name: string
  readonly collapsed?: boolean
}): Promise<TopicFolder> {
  return requestJson<TopicFolder>('/api/topic-folders', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export async function updateTopicFolder(
  id: string,
  patch: Partial<{ readonly name: string; readonly order: number; readonly collapsed: boolean }>
): Promise<TopicFolder> {
  return requestJson<TopicFolder>(`/api/topic-folders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  })
}

export async function deleteTopicFolder(id: string): Promise<void> {
  await requestJson<unknown>(`/api/topic-folders/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createTopic(input: {
  readonly title: string
  readonly projectId?: string | null
  readonly folderId?: string | null
  readonly pinned?: boolean
  readonly leadAgentId?: string
  readonly participantAgentIds?: readonly string[]
  readonly autoRoute?: boolean
}): Promise<Topic> {
  return requestJson<Topic>('/api/topics', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export async function updateTopic(
  id: string,
  patch: Partial<{
    readonly title: string
    readonly projectId: string | null
    readonly folderId: string | null
    readonly pinned: boolean
    readonly leadAgentId: string
    readonly participantAgentIds: readonly string[]
    readonly autoRoute: boolean
  }>
): Promise<Topic> {
  return requestJson<Topic>(`/api/topics/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  })
}

export async function deleteTopic(id: string): Promise<void> {
  await requestJson<unknown>(`/api/topics/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function markTopicRead(id: string): Promise<Topic> {
  return requestJson<Topic>(`/api/topics/${encodeURIComponent(id)}/read`, { method: 'POST' })
}

export async function fetchTopicMessages(
  topicId: string
): Promise<{ readonly topicId: string; readonly items: readonly OsMessage[] }> {
  return requestJson<{ readonly topicId: string; readonly items: readonly OsMessage[] }>(
    `/api/topics/${encodeURIComponent(topicId)}/messages`
  )
}

export async function clearTopicMessages(topicId: string): Promise<void> {
  await requestJson<unknown>(`/api/topics/${encodeURIComponent(topicId)}/messages`, {
    method: 'DELETE'
  })
}

export async function forwardTopicMessage(
  sourceTopicId: string,
  input: {
    readonly targetTopicId: string
    readonly messageId?: string
    readonly content?: string
    readonly note?: string
  }
): Promise<{ readonly message: OsMessage; readonly topic: Topic }> {
  const raw = await requestJson<{
    readonly message: OsMessage
    readonly targetTopic?: Topic
    readonly topic?: Topic
  }>(`/api/topics/${encodeURIComponent(sourceTopicId)}/forward`, {
    method: 'POST',
    body: JSON.stringify(input)
  })
  return {
    message: raw.message,
    topic: (raw.targetTopic ?? raw.topic) as Topic // Why: backend coreRoutes returns targetTopic; fallback keeps compatibility with topic alias.
  }
}

export async function abortAgentRun(runId: string): Promise<void> {
  await requestJson<unknown>(`/api/runs/${encodeURIComponent(runId)}/abort`, { method: 'POST' })
}

export async function streamTopicMessage(
  topicId: string,
  input: {
    readonly content: string
    readonly mentions?: readonly MessageEntityMention[]
    readonly attachments?: readonly MessageAttachment[]
    readonly modelId?: string | null
    readonly agentId?: string | null
  },
  onEvent: (event: ChatStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const authHeaders = await buildAuthHeaders()
  const res = await fetch(`/api/topics/${encodeURIComponent(topicId)}/messages`, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream'
    },
    body: JSON.stringify(input),
    signal
  })
  if (!res.ok) {
    throw await parseErrorResponse(res)
  }
  const reader = res.body?.getReader()
  if (!reader) {
    throw new ApiError(500, 'NO_STREAM', 'Server returned an empty response body.')
  }
  const decoder = new TextDecoder()
  let buffer = ''

  const dispatchBlock = (rawBlock: string) => {
    const lines = rawBlock.split(/\r?\n/)
    const dataLines: string[] = []
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart())
      }
    }
    if (dataLines.length === 0) return
    const payload = dataLines.join('\n')
    try {
      // Why: SSE blocks from POST /api/topics/:id/messages are JSON-encoded ChatStreamEvent records.
      const parsed = JSON.parse(payload) as ChatStreamEvent
      if (parsed && typeof parsed.type === 'string') {
        onEvent(parsed)
      }
    } catch {
      // Why: ignore malformed partial SSE frames without crashing active stream reader.
    }
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        dispatchBlock(block)
        boundary = buffer.indexOf('\n\n')
      }
    }
    const tail = buffer.trim()
    if (tail) dispatchBlock(tail)
  } finally {
    reader.releaseLock()
  }
}

export async function createTask(input: {
  readonly title: string
  readonly description?: string
  readonly status?: TaskStatus
  readonly priority?: TaskPriority
  readonly projectId?: string | null
  readonly topicId?: string | null
  readonly assigneeAgentId?: string | null
  readonly linkedDocIds?: readonly string[]
  readonly tags?: readonly string[]
}): Promise<OsTask> {
  return requestJson<OsTask>('/api/tasks', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export async function updateTask(
  id: string,
  patch: Partial<{
    readonly title: string
    readonly description: string
    readonly status: TaskStatus
    readonly priority: TaskPriority
    readonly projectId: string | null
    readonly topicId: string | null
    readonly assigneeAgentId: string | null
    readonly linkedDocIds: readonly string[]
    readonly reviewerNote: string | null
    readonly tags: readonly string[]
  }>
): Promise<OsTask> {
  return requestJson<OsTask>(`/api/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  })
}

export async function deleteTask(id: string): Promise<void> {
  await requestJson<unknown>(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export interface TaskReviewResult {
  readonly task: OsTask
  readonly message: OsMessage | null
  readonly wokeAssignee?: boolean
}

export async function approveTask(id: string, reviewerNote?: string): Promise<TaskReviewResult> {
  const raw = await requestJson<
    { readonly task?: OsTask; readonly message?: OsMessage | null } | OsTask
  >(`/api/tasks/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: JSON.stringify(reviewerNote ? { reviewerNote } : {})
  })
  if ('task' in raw && raw.task) {
    return { task: raw.task, message: raw.message ?? null }
  }
  // Why: guard fallback in case a proxy or legacy response returns bare OsTask directly.
  return { task: raw as OsTask, message: null }
}

export async function rejectTask(
  id: string,
  input: { readonly feedback: string; readonly wakeAssignee?: boolean }
): Promise<TaskReviewResult> {
  const raw = await requestJson<
    | {
        readonly task?: OsTask
        readonly message?: OsMessage | null
        readonly wokeAssignee?: boolean
      }
    | OsTask
  >(`/api/tasks/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    body: JSON.stringify(input)
  })
  if ('task' in raw && raw.task) {
    return {
      task: raw.task,
      message: raw.message ?? null,
      wokeAssignee: raw.wokeAssignee
    }
  }
  // Why: guard fallback in case a proxy or legacy response returns bare OsTask directly.
  return { task: raw as OsTask, message: null, wokeAssignee: false }
}

export async function dispatchTask(
  id: string,
  input?: {
    readonly targetTopicId?: string
    readonly assigneeAgentId?: string
    readonly instructions?: string
    readonly wakeAgent?: boolean
  }
): Promise<{
  readonly task: OsTask
  readonly message?: OsMessage | null
  readonly dispatched: boolean
  readonly wakeAgent?: boolean
  readonly warning?: string
}> {
  return requestJson<{
    readonly task: OsTask
    readonly message?: OsMessage | null
    readonly dispatched: boolean
    readonly wakeAgent?: boolean
    readonly warning?: string
  }>(`/api/tasks/${encodeURIComponent(id)}/dispatch`, {
    method: 'POST',
    body: JSON.stringify(input ?? {})
  })
}

export async function fetchDriveFiles(): Promise<{ readonly items: readonly DriveFileSummary[] }> {
  return requestJson<{ readonly items: readonly DriveFileSummary[] }>('/api/drive')
}

export async function fetchDriveFile(id: string): Promise<DriveFile> {
  return requestJson<DriveFile>(`/api/drive/${encodeURIComponent(id)}`)
}

export async function fetchDriveFileByNumber(docNumber: number): Promise<DriveFile> {
  return requestJson<DriveFile>(`/api/drive/by-number/${docNumber}`)
}

export async function createDriveFile(input: {
  readonly name: string
  readonly folderPath?: string
  readonly mimeType?: string
  readonly extension?: string
  readonly content?: string
  readonly base64Data?: string
  readonly projectId?: string | null
  readonly sourceTopicId?: string | null
}): Promise<DriveFile> {
  return requestJson<DriveFile>('/api/drive', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export async function updateDriveFile(
  id: string,
  patch: Partial<{
    readonly name: string
    readonly folderPath: string
    readonly content: string
    readonly projectId: string | null
  }>
): Promise<DriveFile> {
  return requestJson<DriveFile>(`/api/drive/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  })
}

export async function deleteDriveFile(id: string): Promise<void> {
  await requestJson<unknown>(`/api/drive/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function fetchMemories(): Promise<{
  readonly items: readonly MemoryItem[]
  readonly report: MemoryCapacityReport
}> {
  return requestJson<{
    readonly items: readonly MemoryItem[]
    readonly report: MemoryCapacityReport
  }>('/api/memories')
}

export async function createMemory(input: {
  readonly scope: MemoryScope
  readonly projectId?: string | null
  readonly agentId?: string | null
  readonly topicId?: string | null
  readonly title: string
  readonly content: string
  readonly category: MemoryCategory
  readonly expiresAt?: string | null
}): Promise<{ readonly memory: MemoryItem; readonly report: MemoryCapacityReport }> {
  return requestJson<{ readonly memory: MemoryItem; readonly report: MemoryCapacityReport }>(
    '/api/memories',
    {
      method: 'POST',
      body: JSON.stringify(input)
    }
  )
}

export async function updateMemory(
  id: string,
  patch: Partial<{
    readonly scope: MemoryScope
    readonly projectId: string | null
    readonly agentId: string | null
    readonly title: string
    readonly content: string
    readonly category: MemoryCategory
    readonly expiresAt: string | null
  }>
): Promise<{ readonly memory: MemoryItem; readonly report: MemoryCapacityReport }> {
  return requestJson<{ readonly memory: MemoryItem; readonly report: MemoryCapacityReport }>(
    `/api/memories/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch)
    }
  )
}

export async function deleteMemory(id: string): Promise<{ readonly report: MemoryCapacityReport }> {
  return requestJson<{ readonly report: MemoryCapacityReport }>(
    `/api/memories/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  )
}

export async function cleanExpiredMemories(): Promise<{
  readonly removedCount: number
  readonly reclaimedTokens: number
  readonly report: MemoryCapacityReport
}> {
  const raw = await requestJson<{
    readonly deletedCount?: number
    readonly removedCount?: number
    readonly reclaimedTokens: number
    readonly report: MemoryCapacityReport
  }>('/api/memories/clean-expired', { method: 'POST' })
  return {
    removedCount: raw.deletedCount ?? raw.removedCount ?? 0,
    reclaimedTokens: raw.reclaimedTokens,
    report: raw.report
  }
}

export async function consolidateMemories(input?: {
  readonly agentId?: string
  readonly mode?: 'auto' | 'deterministic'
}): Promise<{
  readonly mergedClusters: number
  readonly removedExpiredCount: number
  readonly reclaimedTokens: number
  readonly modeUsed: string
  readonly report: MemoryCapacityReport
}> {
  const raw = await requestJson<{
    readonly consolidatedGroups?: number
    readonly mergedClusters?: number
    readonly expiredDeletedIds?: readonly string[]
    readonly removedExpiredCount?: number
    readonly reclaimedTokens: number
    readonly modeUsed?: string
    readonly report: MemoryCapacityReport
  }>('/api/memories/consolidate', {
    method: 'POST',
    body: JSON.stringify(input ?? { mode: 'auto' })
  })
  return {
    mergedClusters: raw.consolidatedGroups ?? raw.mergedClusters ?? 0,
    removedExpiredCount: raw.expiredDeletedIds?.length ?? raw.removedExpiredCount ?? 0,
    reclaimedTokens: raw.reclaimedTokens,
    modeUsed: raw.modeUsed ?? input?.mode ?? 'auto',
    report: raw.report
  }
}

export async function createAgent(input: {
  readonly name: string
  readonly displayName?: string
  readonly title?: string
  readonly avatar?: string
  readonly color?: string
  readonly roleKind?: 'chief' | 'specialist'
  readonly systemPrompt: string
  readonly projectIds?: readonly string[]
  readonly defaultModelId?: string | null
  readonly enabledTools?: readonly string[]
  readonly enabledSkillIds?: readonly string[]
  readonly memoryBudgetTokens?: number
}): Promise<AgentProfile> {
  return requestJson<AgentProfile>('/api/agents', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export async function updateAgent(
  id: string,
  patch: Partial<{
    readonly name: string
    readonly displayName: string
    readonly title: string
    readonly avatar: string
    readonly color: string
    readonly roleKind: 'chief' | 'specialist'
    readonly systemPrompt: string
    readonly projectIds: readonly string[]
    readonly defaultModelId: string | null
    readonly enabledTools: readonly string[]
    readonly enabledSkillIds: readonly string[]
    readonly memoryBudgetTokens: number
  }>
): Promise<AgentProfile> {
  return requestJson<AgentProfile>(`/api/agents/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  })
}

export async function deleteAgent(id: string): Promise<void> {
  await requestJson<unknown>(`/api/agents/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function createProvider(input: {
  readonly name: string
  readonly providerType: ProviderType
  readonly baseUrl?: string
  readonly apiKey?: string
  readonly models?: readonly ProviderModelSpec[]
  readonly isDefault?: boolean
  readonly enabled?: boolean
}): Promise<PublicProviderConfig> {
  return requestJson<PublicProviderConfig>('/api/providers', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export async function updateProvider(
  id: string,
  patch: Partial<{
    readonly name: string
    readonly providerType: ProviderType
    readonly baseUrl: string
    readonly apiKey: string
    readonly clearApiKey: boolean
    readonly models: readonly ProviderModelSpec[]
    readonly isDefault: boolean
    readonly enabled: boolean
  }>
): Promise<PublicProviderConfig> {
  return requestJson<PublicProviderConfig>(`/api/providers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  })
}

export async function deleteProvider(id: string): Promise<void> {
  await requestJson<unknown>(`/api/providers/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function testProvider(id: string): Promise<{
  readonly ok: boolean
  readonly latencyMs: number
  readonly message: string
  readonly provider: PublicProviderConfig
}> {
  const raw = await requestJson<{
    readonly ok?: boolean
    readonly latencyMs?: number
    readonly message?: string
    readonly result?: {
      readonly ok: boolean
      readonly latencyMs: number
      readonly message: string
    }
    readonly provider: PublicProviderConfig
  }>(`/api/providers/${encodeURIComponent(id)}/test`, { method: 'POST' })
  return {
    ok: raw.result?.ok ?? raw.ok ?? false,
    latencyMs: raw.result?.latencyMs ?? raw.latencyMs ?? 0,
    message: raw.result?.message ?? raw.message ?? '',
    provider: raw.provider
  }
}

export async function createSchedule(input: {
  readonly name: string
  readonly description?: string
  readonly cronExpr?: string
  readonly intervalMinutes: number
  readonly targetAgentId: string
  readonly targetTopicId: string
  readonly projectId?: string | null
  readonly prompt: string
  readonly enabled?: boolean
}): Promise<ScheduleJob> {
  return requestJson<ScheduleJob>('/api/schedules', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export async function updateSchedule(
  id: string,
  patch: Partial<{
    readonly name: string
    readonly description: string
    readonly cronExpr: string
    readonly intervalMinutes: number
    readonly targetAgentId: string
    readonly targetTopicId: string
    readonly projectId: string | null
    readonly prompt: string
    readonly enabled: boolean
  }>
): Promise<ScheduleJob> {
  return requestJson<ScheduleJob>(`/api/schedules/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  })
}

export async function deleteSchedule(id: string): Promise<void> {
  await requestJson<unknown>(`/api/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function runScheduleNow(id: string): Promise<{
  readonly schedule: ScheduleJob
  readonly run?: AgentRunRecord
  readonly error?: string
}> {
  return requestJson<{
    readonly schedule: ScheduleJob
    readonly run?: AgentRunRecord
    readonly error?: string
  }>(`/api/schedules/${encodeURIComponent(id)}/run`, { method: 'POST' })
}

export async function createSkill(input: {
  readonly name: string
  readonly slug?: string
  readonly description?: string
  readonly instructions: string
  readonly category?: SkillCategory
  readonly enabled?: boolean
  readonly agentIds?: readonly string[]
  readonly mcpEndpoint?: string | null
}): Promise<SkillDefinition> {
  return requestJson<SkillDefinition>('/api/skills', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export async function updateSkill(
  id: string,
  patch: Partial<{
    readonly name: string
    readonly slug: string
    readonly description: string
    readonly instructions: string
    readonly category: SkillCategory
    readonly enabled: boolean
    readonly agentIds: readonly string[]
    readonly mcpEndpoint: string | null
  }>
): Promise<SkillDefinition> {
  return requestJson<SkillDefinition>(`/api/skills/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  })
}

export async function deleteSkill(id: string): Promise<void> {
  await requestJson<unknown>(`/api/skills/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function fetchRuns(): Promise<{ readonly items: readonly AgentRunRecord[] }> {
  return requestJson<{ readonly items: readonly AgentRunRecord[] }>('/api/runs')
}

export async function fetchRun(id: string): Promise<AgentRunRecord> {
  return requestJson<AgentRunRecord>(`/api/runs/${encodeURIComponent(id)}`)
}

export async function searchWorkspace(q: string): Promise<SearchResponse> {
  return requestJson<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}`)
}

export function subscribeWorkspaceEvents(
  onEvent: (eventType: string, payload: Record<string, unknown>) => void
): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {}
  }

  let closed = false
  let source: EventSource | null = null
  let reconnectTimer: number | null = null

  const EVENT_NAMES = [
    'workspace:updated',
    'project:created',
    'project:updated',
    'project:deleted',
    'folder:created',
    'folder:updated',
    'folder:deleted',
    'topic:created',
    'topic:updated',
    'topic:deleted',
    'message:created',
    'task:created',
    'task:updated',
    'task:deleted',
    'drive:created',
    'drive:updated',
    'drive:deleted',
    'memory:created',
    'memory:updated',
    'memory:deleted',
    'agent:created',
    'agent:updated',
    'agent:deleted',
    'agent:status',
    'provider:created',
    'provider:updated',
    'provider:deleted',
    'schedule:created',
    'schedule:updated',
    'schedule:deleted',
    'skill:created',
    'skill:updated',
    'skill:deleted',
    'run:started',
    'run:finished'
  ] as const

  const connect = async () => {
    if (closed) return
    const params = new URLSearchParams()
    params.set('sessionId', getOrCreateGuestSessionId())
    const user = auth.currentUser
    if (user) {
      try {
        const token = await user.getIdToken()
        if (token) params.set('token', token)
      } catch {
        // Why: proceed with guest session query parameter if Firebase token refresh fails offline.
      }
    }
    if (closed) return
    const es = new EventSource(`/api/events?${params.toString()}`)
    source = es
    for (const name of EVENT_NAMES) {
      es.addEventListener(name, (raw) => {
        if (!(raw instanceof MessageEvent) || typeof raw.data !== 'string') return
        try {
          // Why: backend SSE bus wraps event fields inside { type, timestamp, payload }.
          const parsed = JSON.parse(raw.data) as Record<string, unknown>
          const rawPayload = parsed.payload
          const data =
            rawPayload !== null && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
              ? (rawPayload as Record<string, unknown>) // Why: unwrap WorkspaceEvent.payload object emitted by WorkspaceEventBus.
              : parsed
          onEvent(name, data)
        } catch {
          // Why: ignore malformed event frames to keep subscription alive.
        }
      })
    }
    es.addEventListener('error', () => {
      es.close()
      if (!closed) {
        reconnectTimer = window.setTimeout(() => {
          void connect()
        }, 3500)
      }
    })
  }

  const handlePageUnload = () => {
    closed = true
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    source?.close()
    source = null
  }

  window.addEventListener('beforeunload', handlePageUnload)
  window.addEventListener('pagehide', handlePageUnload)
  void connect()

  return () => {
    handlePageUnload()
    window.removeEventListener('beforeunload', handlePageUnload)
    window.removeEventListener('pagehide', handlePageUnload)
  }
}
