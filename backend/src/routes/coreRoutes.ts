// Core workspace routes: bootstrap, settings, projects, topic folders, topics, streaming chat, and forwarding.

import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import { detectEnvProviders, NeedsApiKeyError, toPublicProvider } from '../runtime/modelResolver.js'
import { parseInlineEntityMentions } from '../runtime/tools.js'
import { ensureWorkspaceSeeded } from '../seed.js'
import { computeMemoryCapacityReport } from '../services/memoryService.js'
import { formatPlainPreview } from '../services/searchService.js'
import type {
  AgentProfile,
  AgentRunRecord,
  BootstrapPayload,
  DriveFile,
  Message,
  Project,
  ProviderConfig,
  ScheduleJob,
  SkillDefinition,
  Task,
  Topic,
  TopicFolder,
  WorkspaceSettings
} from '../types.js'
import {
  HttpError,
  parseJsonBody,
  toDriveFileSummary,
  type AppEnv,
  type RouteServices
} from './helpers.js'

const workspacePatchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  planBadge: z.string().min(1).max(24).optional(),
  language: z.enum(['zh-CN', 'en-US']).optional(),
  defaultModelId: z.string().min(1).max(120).optional(),
  autoRouteModels: z.boolean().optional(),
  themePreset: z.string().min(1).max(64).optional(),
  memoryConsolidateThreshold: z.number().min(30).max(100).optional()
})

const projectCreateSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(600).optional(),
  iconText: z.string().min(1).max(4).optional(),
  color: z.string().min(1).max(32).optional(),
  pinned: z.boolean().optional(),
  order: z.number().optional(),
  defaultAgentIds: z.array(z.string()).optional()
})

const projectPatchSchema = projectCreateSchema.partial()

const folderCreateSchema = z.object({
  name: z.string().min(1).max(80),
  order: z.number().optional(),
  collapsed: z.boolean().optional()
})

const folderPatchSchema = folderCreateSchema.partial()

const topicCreateSchema = z.object({
  title: z.string().min(1).max(120),
  projectId: z.string().nullable().optional(),
  folderId: z.string().nullable().optional(),
  pinned: z.boolean().optional(),
  leadAgentId: z.string().min(1).optional(),
  participantAgentIds: z.array(z.string()).optional(),
  autoRoute: z.boolean().optional()
})

const topicPatchSchema = topicCreateSchema.partial()

const entityMentionSchema = z.object({
  kind: z.enum(['topic', 'doc', 'agent', 'task', 'project']),
  id: z.string().min(1),
  label: z.string().min(1)
})

const attachmentSchema = z.object({
  fileId: z.string().min(1),
  docNumber: z.number().int(),
  name: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().min(0)
})

const sendMessageSchema = z.object({
  content: z.string().min(1).max(40_000),
  mentions: z.array(entityMentionSchema).optional(),
  attachments: z.array(attachmentSchema).optional(),
  modelId: z.string().nullable().optional(),
  agentId: z.string().nullable().optional()
})

const forwardMessageSchema = z.object({
  targetTopicId: z.string().min(1),
  messageId: z.string().min(1).optional(),
  content: z.string().min(1).max(40_000).optional(),
  note: z.string().max(2000).optional()
})

export function createCoreRoutes(services: RouteServices): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  const { store, eventBus, engine } = services

  app.get('/api/bootstrap', async (c) => {
    const principal = c.get('principal')
    const ownerId = principal.ownerId
    await ensureWorkspaceSeeded(store, ownerId)

    const [
      workspace,
      projects,
      folders,
      topics,
      agents,
      tasks,
      driveFiles,
      memoryReport,
      providers,
      schedules,
      skills,
      runs
    ] = await Promise.all([
      store.get<WorkspaceSettings>('os_workspaces', ownerId, 'default'),
      store.list<Project>('os_projects', ownerId),
      store.list<TopicFolder>('os_topic_folders', ownerId),
      store.list<Topic>('os_topics', ownerId),
      store.list<AgentProfile>('os_agents', ownerId),
      store.list<Task>('os_tasks', ownerId),
      store.list<DriveFile>('os_drive_files', ownerId),
      computeMemoryCapacityReport(store, ownerId),
      store.list<ProviderConfig>('os_providers', ownerId),
      store.list<ScheduleJob>('os_schedules', ownerId),
      store.list<SkillDefinition>('os_skills', ownerId),
      store.list<AgentRunRecord>('os_runs', ownerId)
    ])

    if (!workspace) {
      throw new HttpError(500, 'Workspace initialization failed.', 'BOOTSTRAP_FAILED')
    }

    projects.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order)
    folders.sort((a, b) => a.order - b.order)
    topics.sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        (b.lastMessageAt ?? b.updatedAt).localeCompare(a.lastMessageAt ?? a.updatedAt)
    )
    agents.sort((a, b) => {
      if (a.roleKind !== b.roleKind) return a.roleKind === 'chief' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    tasks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    driveFiles.sort((a, b) => b.docNumber - a.docNumber)
    runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt))

    const defaultTopic = topics.find((t) => t.id === 'topic-memory-opt') ?? topics[0] ?? null

    const payload: BootstrapPayload = {
      principal,
      workspace,
      projects,
      folders,
      topics,
      agents,
      tasks,
      driveFiles: driveFiles.map(toDriveFileSummary),
      memoryReport,
      providers: providers.map(toPublicProvider),
      schedules,
      skills,
      recentRuns: runs.slice(0, 30),
      activeTopicId: defaultTopic?.id ?? null,
      envProvidersAvailable: detectEnvProviders()
    }

    return c.json(payload)
  })

  app.patch('/api/workspace', async (c) => {
    const ownerId = c.get('principal').ownerId
    await ensureWorkspaceSeeded(store, ownerId)
    const body = await parseJsonBody(c, workspacePatchSchema)
    const existing = await store.get<WorkspaceSettings>('os_workspaces', ownerId, 'default')
    if (!existing) {
      throw new HttpError(404, 'Workspace not found.', 'NOT_FOUND')
    }
    const updated: WorkspaceSettings = {
      ...existing,
      ...body,
      updatedAt: new Date().toISOString()
    }
    await store.put('os_workspaces', ownerId, updated)
    eventBus.emit(ownerId, 'workspace:updated', { workspace: updated })
    return c.json(updated)
  })

  // Projects
  app.get('/api/projects', async (c) => {
    const ownerId = c.get('principal').ownerId
    const projects = await store.list<Project>('os_projects', ownerId)
    projects.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order)
    return c.json({ items: projects })
  })

  app.post('/api/projects', async (c) => {
    const ownerId = c.get('principal').ownerId
    const body = await parseJsonBody(c, projectCreateSchema)
    const existing = await store.list<Project>('os_projects', ownerId)
    const nowIso = new Date().toISOString()
    const project: Project = {
      id: `proj-${randomUUID().slice(0, 8)}`,
      name: body.name.trim(),
      description: body.description?.trim() ?? '',
      iconText: body.iconText ?? body.name.trim().slice(0, 1).toUpperCase(),
      color: body.color ?? '#6366f1',
      pinned: body.pinned ?? false,
      order: body.order ?? existing.length,
      defaultAgentIds: body.defaultAgentIds ?? ['agent-chief'],
      createdAt: nowIso,
      updatedAt: nowIso
    }
    await store.put('os_projects', ownerId, project)
    eventBus.emit(ownerId, 'project:created', { project })
    return c.json(project, 201)
  })

  app.patch('/api/projects/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<Project>('os_projects', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Project not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, projectPatchSchema)
    const updated: Project = {
      ...existing,
      ...body,
      name: body.name !== undefined ? body.name.trim() : existing.name,
      description: body.description !== undefined ? body.description.trim() : existing.description,
      updatedAt: new Date().toISOString()
    }
    await store.put('os_projects', ownerId, updated)
    eventBus.emit(ownerId, 'project:updated', { project: updated })
    return c.json(updated)
  })

  app.delete('/api/projects/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    await store.delete('os_projects', ownerId, id)
    eventBus.emit(ownerId, 'project:deleted', { id })
    return c.json({ deleted: true, id })
  })

  // Topic folders
  app.get('/api/topic-folders', async (c) => {
    const ownerId = c.get('principal').ownerId
    const folders = await store.list<TopicFolder>('os_topic_folders', ownerId)
    folders.sort((a, b) => a.order - b.order)
    return c.json({ items: folders })
  })

  app.post('/api/topic-folders', async (c) => {
    const ownerId = c.get('principal').ownerId
    const body = await parseJsonBody(c, folderCreateSchema)
    const existing = await store.list<TopicFolder>('os_topic_folders', ownerId)
    const nowIso = new Date().toISOString()
    const folder: TopicFolder = {
      id: `folder-${randomUUID().slice(0, 8)}`,
      name: body.name.trim(),
      order: body.order ?? existing.length,
      collapsed: body.collapsed ?? false,
      createdAt: nowIso,
      updatedAt: nowIso
    }
    await store.put('os_topic_folders', ownerId, folder)
    eventBus.emit(ownerId, 'folder:created', { folder })
    return c.json(folder, 201)
  })

  app.patch('/api/topic-folders/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<TopicFolder>('os_topic_folders', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Topic folder not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, folderPatchSchema)
    const updated: TopicFolder = {
      ...existing,
      ...body,
      name: body.name !== undefined ? body.name.trim() : existing.name,
      updatedAt: new Date().toISOString()
    }
    await store.put('os_topic_folders', ownerId, updated)
    eventBus.emit(ownerId, 'folder:updated', { folder: updated })
    return c.json(updated)
  })

  app.delete('/api/topic-folders/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    await store.delete('os_topic_folders', ownerId, id)
    const topics = await store.list<Topic>('os_topics', ownerId)
    const nowIso = new Date().toISOString()
    for (const topic of topics) {
      if (topic.folderId === id) {
        const updated: Topic = { ...topic, folderId: null, updatedAt: nowIso }
        await store.put('os_topics', ownerId, updated)
        eventBus.emit(ownerId, 'topic:updated', { topic: updated })
      }
    }
    eventBus.emit(ownerId, 'folder:deleted', { id })
    return c.json({ deleted: true, id })
  })

  // Topics
  app.get('/api/topics', async (c) => {
    const ownerId = c.get('principal').ownerId
    const projectId = c.req.query('projectId')
    let topics = await store.list<Topic>('os_topics', ownerId)
    if (projectId) {
      topics = topics.filter((t) => t.projectId === projectId)
    }
    topics.sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        (b.lastMessageAt ?? b.updatedAt).localeCompare(a.lastMessageAt ?? a.updatedAt)
    )
    return c.json({ items: topics })
  })

  app.post('/api/topics', async (c) => {
    const ownerId = c.get('principal').ownerId
    const body = await parseJsonBody(c, topicCreateSchema)
    const nowIso = new Date().toISOString()
    const leadAgentId = body.leadAgentId ?? 'agent-chief'
    const participants = Array.from(new Set([leadAgentId, ...(body.participantAgentIds ?? [])]))
    const topic: Topic = {
      id: `topic-${randomUUID().slice(0, 8)}`,
      title: body.title.trim(),
      projectId: body.projectId ?? null,
      folderId: body.folderId ?? null,
      pinned: body.pinned ?? false,
      leadAgentId,
      participantAgentIds: participants,
      unreadCount: 0,
      lastMessageAt: null,
      lastMessagePreview: '',
      autoRoute: body.autoRoute ?? true,
      createdAt: nowIso,
      updatedAt: nowIso
    }
    await store.put('os_topics', ownerId, topic)
    eventBus.emit(ownerId, 'topic:created', { topic })
    return c.json(topic, 201)
  })

  app.patch('/api/topics/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<Topic>('os_topics', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Topic not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, topicPatchSchema)
    const updated: Topic = {
      ...existing,
      ...body,
      title: body.title !== undefined ? body.title.trim() : existing.title,
      updatedAt: new Date().toISOString()
    }
    await store.put('os_topics', ownerId, updated)
    eventBus.emit(ownerId, 'topic:updated', { topic: updated })
    return c.json(updated)
  })

  app.delete('/api/topics/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    await store.delete('os_topics', ownerId, id)
    const messages = await store.list<Message>('os_messages', ownerId)
    for (const msg of messages) {
      if (msg.topicId === id) {
        await store.delete('os_messages', ownerId, msg.id)
      }
    }
    eventBus.emit(ownerId, 'topic:deleted', { id })
    return c.json({ deleted: true, id })
  })

  app.post('/api/topics/:id/read', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<Topic>('os_topics', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Topic not found.', 'NOT_FOUND')
    }
    const updated: Topic = {
      ...existing,
      unreadCount: 0,
      updatedAt: new Date().toISOString()
    }
    await store.put('os_topics', ownerId, updated)
    eventBus.emit(ownerId, 'topic:updated', { topic: updated })
    return c.json(updated)
  })

  // Messages & Real Streaming Chat
  app.get('/api/topics/:id/messages', async (c) => {
    const ownerId = c.get('principal').ownerId
    const topicId = c.req.param('id')
    const topic = await store.get<Topic>('os_topics', ownerId, topicId)
    if (!topic) {
      throw new HttpError(404, 'Topic not found.', 'NOT_FOUND')
    }
    const all = await store.list<Message>('os_messages', ownerId)
    const items = all
      .filter((m) => m.topicId === topicId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    return c.json({ topicId, items })
  })

  app.post('/api/topics/:id/messages', async (c) => {
    const ownerId = c.get('principal').ownerId
    const topicId = c.req.param('id')
    const body = await parseJsonBody(c, sendMessageSchema)

    // Pre-validate topic existence and real API key BEFORE opening SSE stream.
    try {
      await engine.resolveTurnContext({
        ownerId,
        topicId,
        agentId: body.agentId,
        modelId: body.modelId,
        mentions: body.mentions
      })
    } catch (err) {
      if (err instanceof NeedsApiKeyError) {
        return c.json(
          {
            code: err.code,
            error: err.code,
            message: err.message
          },
          400
        )
      }
      if (err instanceof Error && err.message.includes('not found')) {
        throw new HttpError(404, err.message, 'NOT_FOUND')
      }
      throw err
    }

    const abortController = new AbortController()

    return streamSSE(c, async (stream) => {
      stream.onAbort(() => {
        abortController.abort()
      })

      try {
        await engine.runTopicTurn({
          ownerId,
          topicId,
          userContent: body.content,
          mentions: body.mentions,
          attachments: body.attachments,
          modelId: body.modelId,
          agentId: body.agentId,
          abortSignal: abortController.signal,
          onStreamEvent: async (ev) => {
            await stream.writeSSE({
              event: ev.type,
              data: JSON.stringify(ev)
            })
          }
        })
      } catch (err) {
        const code = err instanceof NeedsApiKeyError ? err.code : 'RUNTIME_ERROR'
        const message = err instanceof Error ? err.message : 'Unexpected agent execution error.'
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({ type: 'error', code, message })
        })
      }
    })
  })

  app.post('/api/topics/:id/forward', async (c) => {
    const ownerId = c.get('principal').ownerId
    const sourceTopicId = c.req.param('id')
    const body = await parseJsonBody(c, forwardMessageSchema)

    const [sourceTopic, targetTopic] = await Promise.all([
      store.get<Topic>('os_topics', ownerId, sourceTopicId),
      store.get<Topic>('os_topics', ownerId, body.targetTopicId)
    ])
    if (!sourceTopic || !targetTopic) {
      throw new HttpError(404, 'Source or target topic not found.', 'NOT_FOUND')
    }

    let forwardBody = body.content?.trim() ?? ''
    let attachments: Message['attachments'] = []
    if (body.messageId) {
      const original = await store.get<Message>('os_messages', ownerId, body.messageId)
      if (!original) {
        throw new HttpError(404, 'Message to forward not found.', 'NOT_FOUND')
      }
      forwardBody = original.content
      attachments = original.attachments
    }
    if (!forwardBody) {
      throw new HttpError(
        400,
        'Provide either messageId or content to forward.',
        'VALIDATION_ERROR'
      )
    }

    const notePrefix = body.note?.trim() ? `${body.note.trim()}\n\n---\n` : ''
    const content = `【转发自 [[topic:${sourceTopic.id}|${sourceTopic.title}]]】\n${notePrefix}${forwardBody}`
    const nowIso = new Date().toISOString()

    const forwarded: Message = {
      id: `msg-${randomUUID().slice(0, 8)}`,
      topicId: targetTopic.id,
      role: 'user',
      authorType: 'human',
      authorId: ownerId,
      authorName: 'Workspace Owner',
      authorAvatar: 'ME',
      content,
      mentions: parseInlineEntityMentions(content),
      attachments,
      toolCalls: [],
      delegatedFromTopicId: sourceTopic.id,
      createdAt: nowIso
    }

    const updatedTarget: Topic = {
      ...targetTopic,
      unreadCount: targetTopic.unreadCount + 1,
      lastMessageAt: nowIso,
      lastMessagePreview: formatPlainPreview(content),
      updatedAt: nowIso
    }

    await Promise.all([
      store.put('os_messages', ownerId, forwarded),
      store.put('os_topics', ownerId, updatedTarget)
    ])

    eventBus.emit(ownerId, 'message:created', {
      topicId: targetTopic.id,
      message: forwarded
    })
    eventBus.emit(ownerId, 'topic:updated', { topic: updatedTarget })

    return c.json({ message: forwarded, targetTopic: updatedTarget }, 201)
  })

  app.delete('/api/topics/:id/messages', async (c) => {
    const ownerId = c.get('principal').ownerId
    const topicId = c.req.param('id')
    const topic = await store.get<Topic>('os_topics', ownerId, topicId)
    if (!topic) {
      throw new HttpError(404, 'Topic not found.', 'NOT_FOUND')
    }
    const all = await store.list<Message>('os_messages', ownerId)
    let deletedCount = 0
    for (const msg of all) {
      if (msg.topicId === topicId) {
        await store.delete('os_messages', ownerId, msg.id)
        deletedCount += 1
      }
    }
    const updatedTopic: Topic = {
      ...topic,
      lastMessageAt: null,
      lastMessagePreview: '',
      unreadCount: 0,
      updatedAt: new Date().toISOString()
    }
    await store.put('os_topics', ownerId, updatedTopic)
    eventBus.emit(ownerId, 'topic:updated', { topic: updatedTopic })
    return c.json({ cleared: true, topicId, deletedCount })
  })

  app.post('/api/runs/:id/abort', (c) => {
    const ownerId = c.get('principal').ownerId
    const runId = c.req.param('id')
    const aborted = engine.abortRun(ownerId, runId)
    return c.json({ runId, aborted })
  })

  return app
}
