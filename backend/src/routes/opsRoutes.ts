// Operations routes: agents, encrypted BYOK providers (+ test), schedules (+ run), skills, run traces, search, and live SSE events.

import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import { encryptSecret, maskApiKey } from '../crypto.js'
import {
  DEFAULT_PROVIDER_BASE_URLS,
  DEFAULT_PROVIDER_MODELS,
  NeedsApiKeyError,
  testProviderConnection,
  toPublicProvider,
  type RuntimeModelOverride
} from '../runtime/modelResolver.js'
import { computeNextRunAt } from '../services/scheduler.js'
import { searchWorkspace } from '../services/searchService.js'
import type {
  AgentProfile,
  AgentRunRecord,
  ProviderConfig,
  ScheduleJob,
  SkillDefinition
} from '../types.js'
import { HttpError, parseJsonBody, type AppEnv, type RouteServices } from './helpers.js'

const agentCreateSchema = z.object({
  name: z.string().min(1).max(80),
  displayName: z.string().min(1).max(100).optional(),
  title: z.string().max(140).optional(),
  avatar: z.string().min(1).max(8).optional(),
  color: z.string().min(1).max(32).optional(),
  roleKind: z.enum(['chief', 'specialist']).optional(),
  systemPrompt: z.string().min(1).max(12_000),
  projectIds: z.array(z.string()).optional(),
  defaultModelId: z.string().nullable().optional(),
  enabledTools: z.array(z.string()).optional(),
  enabledSkillIds: z.array(z.string()).optional(),
  memoryBudgetTokens: z.number().int().min(500).max(64_000).optional()
})

const agentPatchSchema = agentCreateSchema.partial()

const providerModelSpecSchema = z.object({
  id: z.string().min(1).max(160),
  name: z.string().min(1).max(160),
  api: z.string().min(1).max(64),
  contextWindow: z.number().int().min(1024).default(128_000),
  maxTokens: z.number().int().min(256).default(8_192),
  reasoning: z.boolean().default(false)
})

const providerCreateSchema = z.object({
  name: z.string().min(1).max(80),
  providerType: z.enum([
    'openai',
    'anthropic',
    'google',
    'mistral',
    'openrouter',
    'openai-compatible'
  ]),
  baseUrl: z.string().max(300).optional(),
  apiKey: z.string().max(512).optional(),
  models: z.array(providerModelSpecSchema).optional(),
  isDefault: z.boolean().optional(),
  enabled: z.boolean().optional()
})

const providerPatchSchema = providerCreateSchema.partial().extend({
  clearApiKey: z.boolean().optional()
})

const scheduleCreateSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  cronExpr: z.string().min(1).max(64).optional(),
  intervalMinutes: z.number().int().min(1).max(43_200).default(1440),
  targetAgentId: z.string().min(1),
  targetTopicId: z.string().min(1),
  projectId: z.string().nullable().optional(),
  prompt: z.string().min(1).max(8000),
  enabled: z.boolean().optional()
})

const schedulePatchSchema = scheduleCreateSchema.partial()

const skillCreateSchema = z.object({
  name: z.string().min(1).max(100),
  slug: z.string().min(1).max(80).optional(),
  description: z.string().max(500).optional(),
  instructions: z.string().min(1).max(12_000),
  category: z.enum(['core', 'custom', 'mcp']).optional(),
  enabled: z.boolean().optional(),
  agentIds: z.array(z.string()).optional(),
  mcpEndpoint: z.string().max(400).nullable().optional()
})

const skillPatchSchema = skillCreateSchema.partial()

export function createOpsRoutes(
  services: RouteServices,
  modelOverride?: RuntimeModelOverride | null
): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  const { config, store, eventBus, scheduler } = services

  // ===================== AGENTS =====================
  app.get('/api/agents', async (c) => {
    const ownerId = c.get('principal').ownerId
    const agents = await store.list<AgentProfile>('os_agents', ownerId)
    agents.sort((a, b) => {
      if (a.roleKind !== b.roleKind) return a.roleKind === 'chief' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    return c.json({ items: agents })
  })

  app.post('/api/agents', async (c) => {
    const ownerId = c.get('principal').ownerId
    const body = await parseJsonBody(c, agentCreateSchema)
    const nowIso = new Date().toISOString()
    const agent: AgentProfile = {
      id: `agent-${randomUUID().slice(0, 8)}`,
      name: body.name.trim(),
      displayName: body.displayName?.trim() || body.name.trim(),
      title: body.title?.trim() ?? '专项协作专家',
      avatar: body.avatar?.trim() || body.name.trim().slice(0, 2).toUpperCase(),
      color: body.color ?? '#2563eb',
      roleKind: body.roleKind ?? 'specialist',
      systemPrompt: body.systemPrompt.trim(),
      projectIds: body.projectIds ?? [],
      defaultModelId: body.defaultModelId ?? null,
      enabledTools: body.enabledTools ?? [],
      enabledSkillIds: body.enabledSkillIds ?? [],
      memoryBudgetTokens: body.memoryBudgetTokens ?? 3000,
      status: 'idle',
      activeTaskId: null,
      createdAt: nowIso,
      updatedAt: nowIso
    }
    await store.put('os_agents', ownerId, agent)
    eventBus.emit(ownerId, 'agent:created', { agent })
    return c.json(agent, 201)
  })

  app.patch('/api/agents/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<AgentProfile>('os_agents', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Agent not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, agentPatchSchema)
    const updated: AgentProfile = {
      ...existing,
      ...body,
      name: body.name !== undefined ? body.name.trim() : existing.name,
      displayName: body.displayName !== undefined ? body.displayName.trim() : existing.displayName,
      systemPrompt:
        body.systemPrompt !== undefined ? body.systemPrompt.trim() : existing.systemPrompt,
      updatedAt: new Date().toISOString()
    }
    await store.put('os_agents', ownerId, updated)
    eventBus.emit(ownerId, 'agent:updated', { agent: updated })
    return c.json(updated)
  })

  app.delete('/api/agents/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    await store.delete('os_agents', ownerId, id)
    eventBus.emit(ownerId, 'agent:deleted', { id })
    return c.json({ deleted: true, id })
  })

  // ===================== PROVIDERS (ENCRYPTED BYOK) =====================
  app.get('/api/providers', async (c) => {
    const ownerId = c.get('principal').ownerId
    const items = await store.list<ProviderConfig>('os_providers', ownerId)
    items.sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    return c.json({ items: items.map(toPublicProvider) })
  })

  app.post('/api/providers', async (c) => {
    const ownerId = c.get('principal').ownerId
    const body = await parseJsonBody(c, providerCreateSchema)
    const existing = await store.list<ProviderConfig>('os_providers', ownerId)
    const nowIso = new Date().toISOString()

    const isDefault = body.isDefault ?? existing.length === 0
    if (isDefault) {
      for (const prev of existing) {
        if (prev.isDefault) {
          await store.put('os_providers', ownerId, {
            ...prev,
            isDefault: false,
            updatedAt: nowIso
          })
        }
      }
    }

    const rawKey = body.apiKey?.trim() ?? ''
    const hasApiKey = rawKey.length > 0
    const provider: ProviderConfig = {
      id: `prov-${randomUUID().slice(0, 8)}`,
      name: body.name.trim(),
      providerType: body.providerType,
      baseUrl: body.baseUrl?.trim() || DEFAULT_PROVIDER_BASE_URLS[body.providerType],
      encryptedApiKey: hasApiKey ? encryptSecret(rawKey, config.encryptionSecret) : undefined,
      maskedKey: hasApiKey ? maskApiKey(rawKey) : undefined,
      hasApiKey,
      models:
        body.models && body.models.length > 0
          ? body.models
          : DEFAULT_PROVIDER_MODELS[body.providerType],
      isDefault,
      enabled: body.enabled ?? true,
      lastTestedAt: null,
      lastTestStatus: null,
      lastTestMessage: null,
      updatedAt: nowIso
    }

    await store.put('os_providers', ownerId, provider)
    const pub = toPublicProvider(provider)
    eventBus.emit(ownerId, 'provider:created', { provider: pub })
    return c.json(pub, 201)
  })

  app.patch('/api/providers/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<ProviderConfig>('os_providers', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Provider not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, providerPatchSchema)
    const nowIso = new Date().toISOString()

    if (body.isDefault === true) {
      const all = await store.list<ProviderConfig>('os_providers', ownerId)
      for (const other of all) {
        if (other.id !== id && other.isDefault) {
          await store.put('os_providers', ownerId, {
            ...other,
            isDefault: false,
            updatedAt: nowIso
          })
        }
      }
    }

    let encryptedApiKey = existing.encryptedApiKey
    let maskedKey = existing.maskedKey
    let hasApiKey = existing.hasApiKey

    if (body.clearApiKey) {
      encryptedApiKey = undefined
      maskedKey = undefined
      hasApiKey = false
    } else if (body.apiKey && body.apiKey.trim().length > 0) {
      const rawKey = body.apiKey.trim()
      encryptedApiKey = encryptSecret(rawKey, config.encryptionSecret)
      maskedKey = maskApiKey(rawKey)
      hasApiKey = true
    }

    const updated: ProviderConfig = {
      ...existing,
      name: body.name !== undefined ? body.name.trim() : existing.name,
      providerType: body.providerType ?? existing.providerType,
      baseUrl: body.baseUrl !== undefined ? body.baseUrl.trim() : existing.baseUrl,
      models: body.models ?? existing.models,
      isDefault: body.isDefault ?? existing.isDefault,
      enabled: body.enabled ?? existing.enabled,
      encryptedApiKey,
      maskedKey,
      hasApiKey,
      updatedAt: nowIso
    }

    await store.put('os_providers', ownerId, updated)
    const pub = toPublicProvider(updated)
    eventBus.emit(ownerId, 'provider:updated', { provider: pub })
    return c.json(pub)
  })

  app.delete('/api/providers/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    await store.delete('os_providers', ownerId, id)
    eventBus.emit(ownerId, 'provider:deleted', { id })
    return c.json({ deleted: true, id })
  })

  app.post('/api/providers/:id/test', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<ProviderConfig>('os_providers', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Provider not found.', 'NOT_FOUND')
    }

    const result = await testProviderConnection(existing, config, modelOverride)
    const nowIso = new Date().toISOString()
    const updated: ProviderConfig = {
      ...existing,
      lastTestedAt: nowIso,
      lastTestStatus: result.ok ? 'ok' : 'error',
      lastTestMessage: result.message,
      updatedAt: nowIso
    }
    await store.put('os_providers', ownerId, updated)
    const pub = toPublicProvider(updated)
    eventBus.emit(ownerId, 'provider:updated', { provider: pub })
    return c.json({ provider: pub, result })
  })

  // ===================== SCHEDULES =====================
  app.get('/api/schedules', async (c) => {
    const ownerId = c.get('principal').ownerId
    const items = await store.list<ScheduleJob>('os_schedules', ownerId)
    items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return c.json({ items })
  })

  app.post('/api/schedules', async (c) => {
    const ownerId = c.get('principal').ownerId
    const body = await parseJsonBody(c, scheduleCreateSchema)
    const now = new Date()
    const nowIso = now.toISOString()
    const job: ScheduleJob = {
      id: `sched-${randomUUID().slice(0, 8)}`,
      name: body.name.trim(),
      description: body.description?.trim() ?? '',
      cronExpr: body.cronExpr?.trim() || `*/${body.intervalMinutes} * * * *`,
      intervalMinutes: body.intervalMinutes,
      targetAgentId: body.targetAgentId,
      targetTopicId: body.targetTopicId,
      projectId: body.projectId ?? null,
      prompt: body.prompt.trim(),
      enabled: body.enabled ?? true,
      lastRunAt: null,
      nextRunAt: computeNextRunAt(body.intervalMinutes, now),
      lastStatus: 'idle',
      lastRunId: null,
      createdAt: nowIso,
      updatedAt: nowIso
    }
    await store.put('os_schedules', ownerId, job)
    eventBus.emit(ownerId, 'schedule:created', { schedule: job })
    return c.json(job, 201)
  })

  app.patch('/api/schedules/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<ScheduleJob>('os_schedules', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Schedule not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, schedulePatchSchema)
    const now = new Date()
    const intervalMinutes = body.intervalMinutes ?? existing.intervalMinutes
    const updated: ScheduleJob = {
      ...existing,
      ...body,
      name: body.name !== undefined ? body.name.trim() : existing.name,
      prompt: body.prompt !== undefined ? body.prompt.trim() : existing.prompt,
      intervalMinutes,
      nextRunAt:
        body.intervalMinutes !== undefined
          ? computeNextRunAt(intervalMinutes, now)
          : existing.nextRunAt,
      updatedAt: now.toISOString()
    }
    await store.put('os_schedules', ownerId, updated)
    eventBus.emit(ownerId, 'schedule:updated', { schedule: updated })
    return c.json(updated)
  })

  app.delete('/api/schedules/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    await store.delete('os_schedules', ownerId, id)
    eventBus.emit(ownerId, 'schedule:deleted', { id })
    return c.json({ deleted: true, id })
  })

  app.post('/api/schedules/:id/run', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    try {
      const result = await scheduler.runScheduleNow(ownerId, id)
      return c.json(result)
    } catch (err) {
      if (err instanceof NeedsApiKeyError) {
        return c.json({ code: err.code, error: err.code, message: err.message }, 400)
      }
      if (err instanceof Error && err.message.includes('not found')) {
        throw new HttpError(404, err.message, 'NOT_FOUND')
      }
      throw err
    }
  })

  // ===================== SKILLS =====================
  app.get('/api/skills', async (c) => {
    const ownerId = c.get('principal').ownerId
    const items = await store.list<SkillDefinition>('os_skills', ownerId)
    items.sort((a, b) => a.name.localeCompare(b.name))
    return c.json({ items })
  })

  app.post('/api/skills', async (c) => {
    const ownerId = c.get('principal').ownerId
    const body = await parseJsonBody(c, skillCreateSchema)
    const nowIso = new Date().toISOString()
    const slug =
      body.slug?.trim() ||
      body.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') ||
      `skill-${randomUUID().slice(0, 6)}`
    const skill: SkillDefinition = {
      id: `skill-${randomUUID().slice(0, 8)}`,
      name: body.name.trim(),
      slug,
      description: body.description?.trim() ?? '',
      instructions: body.instructions.trim(),
      category: body.category ?? 'custom',
      enabled: body.enabled ?? true,
      agentIds: body.agentIds ?? [],
      mcpEndpoint: body.mcpEndpoint ?? null,
      createdAt: nowIso,
      updatedAt: nowIso
    }
    await store.put('os_skills', ownerId, skill)
    eventBus.emit(ownerId, 'skill:created', { skill })
    return c.json(skill, 201)
  })

  app.patch('/api/skills/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<SkillDefinition>('os_skills', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Skill not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, skillPatchSchema)
    const updated: SkillDefinition = {
      ...existing,
      ...body,
      name: body.name !== undefined ? body.name.trim() : existing.name,
      instructions:
        body.instructions !== undefined ? body.instructions.trim() : existing.instructions,
      updatedAt: new Date().toISOString()
    }
    await store.put('os_skills', ownerId, updated)
    eventBus.emit(ownerId, 'skill:updated', { skill: updated })
    return c.json(updated)
  })

  app.delete('/api/skills/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    await store.delete('os_skills', ownerId, id)
    eventBus.emit(ownerId, 'skill:deleted', { id })
    return c.json({ deleted: true, id })
  })

  // ===================== RUNS & TRACES =====================
  app.get('/api/runs', async (c) => {
    const ownerId = c.get('principal').ownerId
    const topicId = c.req.query('topicId')
    const agentId = c.req.query('agentId')
    const limitParam = Number.parseInt(c.req.query('limit') ?? '50', 10)
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 50

    let items = await store.list<AgentRunRecord>('os_runs', ownerId)
    if (topicId) items = items.filter((r) => r.topicId === topicId)
    if (agentId) items = items.filter((r) => r.agentId === agentId)
    items.sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    return c.json({ items: items.slice(0, limit) })
  })

  app.get('/api/runs/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const run = await store.get<AgentRunRecord>('os_runs', ownerId, id)
    if (!run) {
      throw new HttpError(404, 'Run record not found.', 'NOT_FOUND')
    }
    return c.json(run)
  })

  // ===================== GLOBAL SEARCH =====================
  app.get('/api/search', async (c) => {
    const ownerId = c.get('principal').ownerId
    const q = c.req.query('q') ?? ''
    const limitParam = Number.parseInt(c.req.query('limit') ?? '40', 10)
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 100) : 40
    const response = await searchWorkspace(store, ownerId, q, limit)
    return c.json(response)
  })

  // ===================== LIVE SSE EVENT STREAM =====================
  app.get('/api/events', (c) => {
    const ownerId = c.get('principal').ownerId
    c.header('Cache-Control', 'no-cache, no-transform')
    c.header('X-Accel-Buffering', 'no')
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: 'connected',
        data: JSON.stringify({
          type: 'connected',
          ownerId,
          timestamp: new Date().toISOString()
        })
      })

      const unsubscribe = eventBus.subscribe(ownerId, (event) => {
        void stream.writeSSE({
          event: event.type,
          data: JSON.stringify(event)
        })
      })

      let closed = false
      const heartbeat = setInterval(() => {
        if (!closed) {
          void stream.writeSSE({
            event: 'heartbeat',
            data: JSON.stringify({ timestamp: new Date().toISOString() })
          })
        }
      }, 20_000)

      await new Promise<void>((resolve) => {
        const cleanup = () => {
          if (closed) return
          closed = true
          clearInterval(heartbeat)
          unsubscribe()
          resolve()
        }
        stream.onAbort(cleanup)
        c.req.raw.signal.addEventListener('abort', cleanup, { once: true })
      })
    })
  })

  return app
}
