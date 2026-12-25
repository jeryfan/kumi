// Hono REST API tests covering auth isolation, bootstrap, CRUD, human review loop, Drive #docNumber, BYOK encryption, search, and honest NEEDS_API_KEY errors.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createKumiApp } from '../app.js'
import type { BackendConfig } from '../config.js'
import { InMemoryWorkspaceStore } from '../store.js'
import type {
  BootstrapPayload,
  DriveFile,
  MemoryCapacityReport,
  Message,
  Project,
  ProviderConfig,
  PublicProviderConfig,
  SearchResponse,
  Task,
  Topic
} from '../types.js'

function createTestServer() {
  const config: BackendConfig = {
    port: 8080,
    projectId: 'test-project',
    firestoreDatabaseId: 'kumi-studio-db',
    staticDir: '/tmp/kumi-no-static',
    isCloudRun: false,
    storeMode: 'memory',
    encryptionSecret: 'api-test-secret-key',
    schedulerEnabled: false
  }
  const store = new InMemoryWorkspaceStore()
  return createKumiApp({ config, store })
}

const SESSION_HEADERS = {
  'Content-Type': 'application/json',
  'X-Kumi-Session-Id': 'session_alpha_001'
}

describe('Kumi OS Hono REST API', () => {
  const savedEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    for (const key of [
      'OPENAI_API_KEY',
      'ANTHROPIC_API_KEY',
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
      'MISTRAL_API_KEY',
      'OPENROUTER_API_KEY'
    ]) {
      savedEnv[key] = process.env[key]
      delete process.env[key]
    }
  })

  afterEach(() => {
    for (const [key, val] of Object.entries(savedEnv)) {
      if (val === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = val
      }
    }
  })

  it('serves /api/health without auth, enforces credentials on /api/*, and returns JSON 404 for unknown API paths', async () => {
    const { app } = createTestServer()

    const health = await app.request('/api/health')
    expect(health.status).toBe(200)
    const healthBody = (await health.json()) as { ok: boolean; storeMode: string }
    expect(healthBody.ok).toBe(true)
    expect(healthBody.storeMode).toBe('memory')

    const unauth = await app.request('/api/bootstrap')
    expect(unauth.status).toBe(401)

    const badSession = await app.request('/api/bootstrap', {
      headers: { 'X-Kumi-Session-Id': 'bad!' }
    })
    expect(badSession.status).toBe(401)

    const notFound = await app.request('/api/nonexistent-endpoint', {
      headers: SESSION_HEADERS
    })
    expect(notFound.status).toBe(404)
    const errBody = (await notFound.json()) as { code: string }
    expect(errBody.code).toBe('NOT_FOUND')
  })

  it('bootstraps realistic initial Kumi OS workspace idempotently and isolates separate sessions', async () => {
    const { app } = createTestServer()

    const res = await app.request('/api/bootstrap', { headers: SESSION_HEADERS })
    expect(res.status).toBe(200)
    const data = (await res.json()) as BootstrapPayload

    expect(data.workspace.name).toBe('Kumi OS')
    expect(data.projects.length).toBe(9)
    expect(data.folders.length).toBe(1)
    expect(data.topics.length).toBe(11)
    expect(data.agents.length).toBe(5)
    expect(data.tasks.length).toBe(20)
    expect(data.driveFiles.some((f) => f.docNumber === 3468)).toBe(true)
    expect(data.skills.length).toBe(4)
    expect(data.schedules.length).toBe(2)
    expect(data.activeTopicId).toBe('topic-memory-opt')
    expect(data.memoryReport.overloadedAgents.some((a) => a.agentId === 'agent-chief')).toBe(true)

    // Mutate workspace name and verify second bootstrap NEVER overwrites user edits
    const patchRes = await app.request('/api/workspace', {
      method: 'PATCH',
      headers: SESSION_HEADERS,
      body: JSON.stringify({ name: 'My Custom Studio' })
    })
    expect(patchRes.status).toBe(200)

    const res2 = await app.request('/api/bootstrap', { headers: SESSION_HEADERS })
    const data2 = (await res2.json()) as BootstrapPayload
    expect(data2.workspace.name).toBe('My Custom Studio')

    // Different session gets isolated workspace with default name
    const otherRes = await app.request('/api/bootstrap', {
      headers: { 'X-Kumi-Session-Id': 'session_beta_999' }
    })
    const otherData = (await otherRes.json()) as BootstrapPayload
    expect(otherData.workspace.name).toBe('Kumi OS')
  })

  it('supports Projects, Topics, Tasks approve/reject human review loop, Drive #docNumber lookup, and Global Search', async () => {
    const { app } = createTestServer()
    await app.request('/api/bootstrap', { headers: SESSION_HEADERS })

    // Create & update Project
    const createProj = await app.request('/api/projects', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({
        name: 'Edge Runtime',
        description: 'V8 isolate testing',
        pinned: true
      })
    })
    expect(createProj.status).toBe(201)
    const createdProj = (await createProj.json()) as Project
    expect(createdProj.name).toBe('Edge Runtime')

    // Create Topic and mark read
    const createTopic = await app.request('/api/topics', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({ title: '边缘性能调优', projectId: createdProj.id })
    })
    expect(createTopic.status).toBe(201)
    const createdTopic = (await createTopic.json()) as Topic

    // Forward message to new topic and clear unread
    const forwardRes = await app.request('/api/topics/topic-memory-opt/forward', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({
        targetTopicId: createdTopic.id,
        messageId: 'msg-mem-2',
        note: '请参考此调研报告'
      })
    })
    expect(forwardRes.status).toBe(201)
    const forwarded = (await forwardRes.json()) as { targetTopic: Topic }
    expect(forwarded.targetTopic.unreadCount).toBe(1)

    const readRes = await app.request(`/api/topics/${createdTopic.id}/read`, {
      method: 'POST',
      headers: SESSION_HEADERS
    })
    expect(readRes.status).toBe(200)
    const readTopic = (await readRes.json()) as Topic
    expect(readTopic.unreadCount).toBe(0)

    // Approve pending_review task T-283
    const approveRes = await app.request('/api/tasks/task-283/approve', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({ reviewerNote: '报告数据详实，准予归档。' })
    })
    expect(approveRes.status).toBe(200)
    const approved = (await approveRes.json()) as { task: Task; message: Message }
    expect(approved.task.status).toBe('done')
    expect(approved.task.completedAt).toBeTruthy()
    expect(approved.message.content).toContain('审批通过')

    // Reject pending_review task T-284 with feedback -> moves back to in_progress & writes feedback to topic
    const rejectRes = await app.request('/api/tasks/task-284/reject', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({ feedback: '请补充容器冷启动时间压测数据。' })
    })
    expect(rejectRes.status).toBe(200)
    const rejected = (await rejectRes.json()) as { task: Task; message: Message }
    expect(rejected.task.status).toBe('in_progress')
    expect(rejected.task.reviewerNote).toContain('冷启动时间')
    expect(rejected.message.content).toContain('审批驳回')

    // Cloud Drive #3468 lookup + version increment on PATCH
    const doc3468Res = await app.request('/api/drive/by-number/3468', {
      headers: SESSION_HEADERS
    })
    expect(doc3468Res.status).toBe(200)
    const doc3468 = (await doc3468Res.json()) as DriveFile
    expect(doc3468.docNumber).toBe(3468)
    expect(doc3468.content).toContain('102%–168%')

    const patchDoc = await app.request('/api/drive/doc-3468', {
      method: 'PATCH',
      headers: SESSION_HEADERS,
      body: JSON.stringify({ content: `${doc3468.content}\n\n## 5. 人类审批结论\n已通过。` })
    })
    expect(patchDoc.status).toBe(200)
    const updatedDoc = (await patchDoc.json()) as DriveFile
    expect(updatedDoc.versions.length).toBe(2)

    // Global search by #docNumber and by T-code
    const searchDocRes = await app.request('/api/search?q=%233468', {
      headers: SESSION_HEADERS
    })
    expect(searchDocRes.status).toBe(200)
    const searchDoc = (await searchDocRes.json()) as SearchResponse
    expect(searchDoc.hits[0]?.kind).toBe('drive')
    expect(searchDoc.hits[0]?.id).toBe('doc-3468')

    const search3468Res = await app.request('/api/search?q=3468', {
      headers: SESSION_HEADERS
    })
    expect(search3468Res.status).toBe(200)
    const search3468 = (await search3468Res.json()) as SearchResponse
    expect(search3468.hits.length).toBeGreaterThan(0)
    for (const hit of search3468.hits) {
      expect(hit.snippet).not.toContain('[[')
      expect(hit.snippet).not.toContain(']]')
    }

    const searchTaskRes = await app.request('/api/search?q=T-283', {
      headers: SESSION_HEADERS
    })
    const searchTask = (await searchTaskRes.json()) as SearchResponse
    expect(searchTask.hits[0]?.kind).toBe('task')
    expect(searchTask.hits[0]?.id).toBe('task-283')
  })

  it('encrypts BYOK keys at rest, masks public responses, and returns honest NEEDS_API_KEY when unconfigured', async () => {
    const { app, services } = createTestServer()
    await app.request('/api/bootstrap', { headers: SESSION_HEADERS })

    // Sending a chat message without any configured API key MUST return structured NEEDS_API_KEY (ZERO fake replies!)
    const chatRes = await app.request('/api/topics/topic-memory-opt/messages', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({ content: '帮我总结一下今天的任务进度' })
    })
    expect(chatRes.status).toBe(400)
    const chatErr = (await chatRes.json()) as { code: string; message: string }
    expect(chatErr.code).toBe('NEEDS_API_KEY')
    expect(chatErr.message).toContain('尚未配置大模型 API Key')

    // Save a BYOK provider -> raw secret MUST NOT appear in API response, and store MUST hold encrypted envelope
    const rawKey = 'sk-proj-secretvalue9876543210ABCD'
    const createProv = await app.request('/api/providers', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({
        name: 'OpenAI Primary',
        providerType: 'openai',
        apiKey: rawKey,
        isDefault: true
      })
    })
    expect(createProv.status).toBe(201)
    const rawJsonText = await createProv.text()
    expect(rawJsonText).not.toContain(rawKey)
    expect(rawJsonText).not.toContain('encryptedApiKey')

    const pubProv = JSON.parse(rawJsonText) as PublicProviderConfig
    expect(pubProv.hasApiKey).toBe(true)
    expect(pubProv.maskedKey).toBe('sk-...ABCD')

    const stored = await services.store.get<ProviderConfig>(
      'os_providers',
      'guest_session_alpha_001',
      pubProv.id
    )
    expect(stored?.encryptedApiKey?.startsWith('v1.')).toBe(true)
    expect(stored?.encryptedApiKey).not.toContain(rawKey)

    // Memory metrics, clean-expired, and consolidate REST endpoints
    const metricsRes = await app.request('/api/memories/metrics', {
      headers: SESSION_HEADERS
    })
    expect(metricsRes.status).toBe(200)
    const metrics = (await metricsRes.json()) as MemoryCapacityReport
    expect(metrics.overloadedAgents.length).toBeGreaterThanOrEqual(1)
    expect(metrics.expiredMemories).toBe(2)

    const cleanRes = await app.request('/api/memories/clean-expired', {
      method: 'POST',
      headers: SESSION_HEADERS
    })
    expect(cleanRes.status).toBe(200)
    const cleaned = (await cleanRes.json()) as { deletedCount: number; reclaimedTokens: number }
    expect(cleaned.deletedCount).toBe(2)
    expect(cleaned.reclaimedTokens).toBeGreaterThan(0)

    const consolidateRes = await app.request('/api/memories/consolidate', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({ mode: 'deterministic' })
    })
    expect(consolidateRes.status).toBe(200)
    const consolidated = (await consolidateRes.json()) as {
      consolidatedGroups: number
      report: MemoryCapacityReport
    }
    expect(consolidated.consolidatedGroups).toBeGreaterThanOrEqual(1)
    expect(consolidated.report.agents.find((a) => a.agentId === 'agent-chief')?.overloaded).toBe(
      false
    )

    // Schedule manual run honestly reports NEEDS_API_KEY if provider key is missing (remove the dummy provider first)
    await app.request(`/api/providers/${pubProv.id}`, {
      method: 'DELETE',
      headers: SESSION_HEADERS
    })
    const schedRunRes = await app.request('/api/schedules/sched-memory-daily/run', {
      method: 'POST',
      headers: SESSION_HEADERS
    })
    expect(schedRunRes.status).toBe(400)
    const schedErr = (await schedRunRes.json()) as { code: string }
    expect(schedErr.code).toBe('NEEDS_API_KEY')
  })

  it('streams SSE events from POST /api/topics/:id/messages and verifies POST /api/providers/:id/test using official pi-ai fauxProvider', async () => {
    const { createModels, fauxAssistantMessage, fauxProvider, fauxText } =
      await import('@earendil-works/pi-ai')
    const faux = fauxProvider({
      provider: 'faux-sse',
      models: [{ id: 'faux-sse-model', name: 'Faux SSE' }],
      tokensPerSecond: 100_000
    })
    const models = createModels()
    models.setProvider(faux.provider)
    faux.setResponses([
      fauxAssistantMessage([fauxText('OK')]),
      fauxAssistantMessage([fauxText('已收到请求，这是来自真实 pi-agent-core 的流式回复。')])
    ])

    const config: BackendConfig = {
      port: 8080,
      projectId: 'test-project',
      firestoreDatabaseId: 'kumi-studio-db',
      staticDir: '/tmp/kumi-no-static',
      isCloudRun: false,
      storeMode: 'memory',
      encryptionSecret: 'api-test-secret-key',
      schedulerEnabled: false
    }
    const store = new InMemoryWorkspaceStore()
    const { app } = createKumiApp({
      config,
      store,
      modelOverride: { models, model: faux.getModel(), providerName: 'Faux SSE' }
    })

    await app.request('/api/bootstrap', { headers: SESSION_HEADERS })

    // Create provider & test connection
    const createProv = await app.request('/api/providers', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({
        name: 'Faux Provider',
        providerType: 'openai-compatible',
        apiKey: 'sk-test-1234567890'
      })
    })
    const prov = (await createProv.json()) as PublicProviderConfig

    const testRes = await app.request(`/api/providers/${prov.id}/test`, {
      method: 'POST',
      headers: SESSION_HEADERS
    })
    expect(testRes.status).toBe(200)
    const testPayload = (await testRes.json()) as {
      provider: PublicProviderConfig
      result: { ok: boolean; latencyMs: number }
    }
    expect(testPayload.result.ok).toBe(true)
    expect(testPayload.provider.lastTestStatus).toBe('ok')

    // Stream chat turn via SSE
    const sseRes = await app.request('/api/topics/topic-memory-opt/messages', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({ content: '测试 SSE 流式输出' })
    })
    expect(sseRes.status).toBe(200)
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream')
    const bodyText = await sseRes.text()
    expect(bodyText).toContain('event: run_start')
    expect(bodyText).toContain('event: text_delta')
    expect(bodyText).toContain('event: message_done')
    expect(bodyText).toContain('真实 pi-agent-core 的流式回复')
  })

  it('sets non-buffering headers on GET /api/events and emits structured payload envelopes on task approval', async () => {
    const { app, services } = createTestServer()
    await app.request('/api/bootstrap', { headers: SESSION_HEADERS })

    const received: Array<{ type: string; payload: Record<string, unknown> }> = []
    const unsubscribe = services.eventBus.subscribe('guest_session_alpha_001', (ev) => {
      received.push({ type: ev.type, payload: ev.payload })
    })

    const controller = new AbortController()
    const eventsRes = await app.request('/api/events?sessionId=session_alpha_001', {
      signal: controller.signal
    })
    expect(eventsRes.status).toBe(200)
    expect(eventsRes.headers.get('cache-control')).toContain('no-cache')
    expect(eventsRes.headers.get('x-accel-buffering')).toBe('no')

    const approveRes = await app.request('/api/tasks/task-283/approve', {
      method: 'POST',
      headers: SESSION_HEADERS,
      body: JSON.stringify({ reviewerNote: 'SSE verification pass' })
    })
    expect(approveRes.status).toBe(200)
    const approved = (await approveRes.json()) as { task: Task; message: Message | null }
    expect(approved.task.id).toBe('task-283')
    expect(approved.task.status).toBe('done')
    expect(approved.message).not.toBeNull()

    const taskEvent = received.find((e) => e.type === 'task:updated')
    const msgEvent = received.find((e) => e.type === 'message:created')
    expect(taskEvent?.payload.task).toMatchObject({ id: 'task-283', status: 'done' })
    expect(msgEvent?.payload.topicId).toBe('topic-memory-opt')
    expect(msgEvent?.payload.message).toMatchObject({ role: 'system' })

    controller.abort()
    unsubscribe()
  })
})
