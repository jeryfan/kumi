// Work domain routes: 4-status Kanban tasks (with human review loop), numbered Cloud Drive, and White-Box Tiered Memory Engine.

import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { z } from 'zod'
import { NeedsApiKeyError } from '../runtime/modelResolver.js'
import {
  extractNextDocNumber,
  extractNextTaskCode,
  parseInlineEntityMentions
} from '../runtime/tools.js'
import {
  cleanExpiredMemories,
  computeMemoryCapacityReport,
  consolidateAgentMemories,
  estimateMemoryTokens,
  isMemoryExpired
} from '../services/memoryService.js'
import { formatPlainPreview } from '../services/searchService.js'
import type { AgentProfile, DriveFile, MemoryItem, Message, Task, Topic } from '../types.js'
import {
  HttpError,
  parseJsonBody,
  toDriveFileSummary,
  type AppEnv,
  type RouteServices
} from './helpers.js'

const taskCreateSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(6000).optional(),
  status: z.enum(['todo', 'in_progress', 'pending_review', 'done']).optional(),
  priority: z.enum(['urgent', 'high', 'medium', 'low']).optional(),
  projectId: z.string().nullable().optional(),
  topicId: z.string().nullable().optional(),
  assigneeAgentId: z.string().nullable().optional(),
  linkedDocIds: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional()
})

const taskPatchSchema = taskCreateSchema.partial().extend({
  reviewerNote: z.string().max(4000).nullable().optional()
})

const taskApproveSchema = z
  .object({
    reviewerNote: z.string().max(2000).optional()
  })
  .optional()

const taskRejectSchema = z.object({
  feedback: z.string().min(1).max(4000).optional(),
  reviewerNote: z.string().min(1).max(4000).optional(),
  wakeAssignee: z.boolean().optional()
})

const taskDispatchSchema = z
  .object({
    targetTopicId: z.string().optional(),
    assigneeAgentId: z.string().optional(),
    instructions: z.string().max(4000).optional(),
    wakeAgent: z.boolean().optional()
  })
  .optional()

const driveCreateSchema = z.object({
  name: z.string().min(1).max(180),
  folderPath: z.string().max(240).optional(),
  mimeType: z.string().max(120).optional(),
  extension: z.string().max(24).optional(),
  content: z.string().max(500_000).optional(),
  base64Data: z.string().max(2_000_000).optional(),
  projectId: z.string().nullable().optional(),
  sourceTopicId: z.string().nullable().optional()
})

const drivePatchSchema = driveCreateSchema.partial()

const memoryCreateSchema = z.object({
  scope: z.enum(['team', 'project', 'agent', 'topic']),
  projectId: z.string().nullable().optional(),
  agentId: z.string().nullable().optional(),
  topicId: z.string().nullable().optional(),
  title: z.string().min(1).max(200),
  content: z.string().min(1).max(10_000),
  category: z.enum(['fact', 'preference', 'decision', 'progress', 'instruction']),
  expiresAt: z.string().nullable().optional()
})

const memoryPatchSchema = memoryCreateSchema.partial()

const memoryConsolidateSchema = z
  .object({
    agentId: z.string().optional(),
    mode: z.enum(['auto', 'deterministic']).optional()
  })
  .optional()

function parseExt(name: string): string {
  const idx = name.lastIndexOf('.')
  if (idx <= 0 || idx === name.length - 1) return 'md'
  return name.slice(idx + 1).toLowerCase()
}

function defaultMimeForExt(ext: string): string {
  switch (ext) {
    case 'json':
      return 'application/json'
    case 'txt':
      return 'text/plain'
    case 'pdf':
      return 'application/pdf'
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'csv':
      return 'text/csv'
    default:
      return 'text/markdown'
  }
}

export function createWorkRoutes(services: RouteServices): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  const { store, eventBus, engine } = services

  // ===================== TASKS =====================
  app.get('/api/tasks', async (c) => {
    const ownerId = c.get('principal').ownerId
    const status = c.req.query('status')
    const projectId = c.req.query('projectId')
    const topicId = c.req.query('topicId')
    const assigneeAgentId = c.req.query('assigneeAgentId')

    let items = await store.list<Task>('os_tasks', ownerId)
    if (status) items = items.filter((t) => t.status === status)
    if (projectId) items = items.filter((t) => t.projectId === projectId)
    if (topicId) items = items.filter((t) => t.topicId === topicId)
    if (assigneeAgentId) items = items.filter((t) => t.assigneeAgentId === assigneeAgentId)
    items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return c.json({ items })
  })

  app.post('/api/tasks', async (c) => {
    const ownerId = c.get('principal').ownerId
    const body = await parseJsonBody(c, taskCreateSchema)
    const existing = await store.list<Task>('os_tasks', ownerId)
    const nowIso = new Date().toISOString()
    const status = body.status ?? 'todo'
    const task: Task = {
      id: `task-${randomUUID().slice(0, 8)}`,
      code: extractNextTaskCode(existing),
      title: body.title.trim(),
      description: body.description?.trim() ?? '',
      status,
      priority: body.priority ?? 'medium',
      projectId: body.projectId ?? null,
      topicId: body.topicId ?? null,
      assigneeAgentId: body.assigneeAgentId ?? null,
      linkedDocIds: body.linkedDocIds ?? [],
      reviewerNote: null,
      runId: null,
      tags: body.tags ?? [],
      createdBy: ownerId,
      createdAt: nowIso,
      updatedAt: nowIso,
      completedAt: status === 'done' ? nowIso : null
    }
    await store.put('os_tasks', ownerId, task)
    eventBus.emit(ownerId, 'task:created', { task })
    return c.json(task, 201)
  })

  app.patch('/api/tasks/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<Task>('os_tasks', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Task not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, taskPatchSchema)
    const nowIso = new Date().toISOString()
    const nextStatus = body.status ?? existing.status
    const updated: Task = {
      ...existing,
      ...body,
      title: body.title !== undefined ? body.title.trim() : existing.title,
      description: body.description !== undefined ? body.description.trim() : existing.description,
      status: nextStatus,
      completedAt: nextStatus === 'done' ? (existing.completedAt ?? nowIso) : null,
      updatedAt: nowIso
    }
    await store.put('os_tasks', ownerId, updated)
    eventBus.emit(ownerId, 'task:updated', { task: updated })
    return c.json(updated)
  })

  app.delete('/api/tasks/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    await store.delete('os_tasks', ownerId, id)
    eventBus.emit(ownerId, 'task:deleted', { id })
    return c.json({ deleted: true, id })
  })

  app.post('/api/tasks/:id/approve', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<Task>('os_tasks', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Task not found.', 'NOT_FOUND')
    }
    let reviewerNote = '人类审阅通过并归档。'
    const contentType = c.req.header('content-type') ?? ''
    if (contentType.includes('application/json')) {
      const parsed = await parseJsonBody(c, taskApproveSchema)
      if (parsed?.reviewerNote?.trim()) {
        reviewerNote = parsed.reviewerNote.trim()
      }
    }

    const nowIso = new Date().toISOString()
    const updated: Task = {
      ...existing,
      status: 'done',
      reviewerNote,
      completedAt: nowIso,
      updatedAt: nowIso
    }
    await store.put('os_tasks', ownerId, updated)
    eventBus.emit(ownerId, 'task:updated', { task: updated })

    let topicMessage: Message | null = null
    if (updated.topicId) {
      const topic = await store.get<Topic>('os_topics', ownerId, updated.topicId)
      if (topic) {
        const text = `【审批通过】任务 [[task:${updated.id}|${updated.code}]]《${updated.title}》已由人类验收通过并标记完成。\n审阅备注：${reviewerNote}`
        topicMessage = {
          id: `msg-${randomUUID().slice(0, 8)}`,
          topicId: topic.id,
          role: 'system',
          authorType: 'human',
          authorId: ownerId,
          authorName: 'Workspace Owner',
          authorAvatar: 'ME',
          content: text,
          mentions: parseInlineEntityMentions(text),
          attachments: [],
          toolCalls: [],
          createdAt: nowIso
        }
        await store.put('os_messages', ownerId, topicMessage)
        const nextTopic: Topic = {
          ...topic,
          lastMessageAt: nowIso,
          lastMessagePreview: formatPlainPreview(text),
          updatedAt: nowIso
        }
        await store.put('os_topics', ownerId, nextTopic)
        eventBus.emit(ownerId, 'message:created', { topicId: topic.id, message: topicMessage })
        eventBus.emit(ownerId, 'topic:updated', { topic: nextTopic })
      }
    }

    return c.json({ task: updated, message: topicMessage })
  })

  app.post('/api/tasks/:id/reject', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<Task>('os_tasks', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Task not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, taskRejectSchema)
    const feedback = (body.feedback ?? body.reviewerNote ?? '').trim()
    if (!feedback) {
      throw new HttpError(400, 'Reject requires feedback or reviewerNote.', 'VALIDATION_ERROR')
    }

    const nowIso = new Date().toISOString()
    const updated: Task = {
      ...existing,
      status: 'in_progress',
      reviewerNote: feedback,
      completedAt: null,
      updatedAt: nowIso
    }
    await store.put('os_tasks', ownerId, updated)
    eventBus.emit(ownerId, 'task:updated', { task: updated })

    let topicMessage: Message | null = null
    const targetTopicId = updated.topicId ?? 'topic-dev'
    const topic = await store.get<Topic>('os_topics', ownerId, targetTopicId)
    if (topic) {
      const assigneeChip = updated.assigneeAgentId
        ? `，请 [[agent:${updated.assigneeAgentId}|责任专家]] 跟进修订`
        : ''
      const text = `【审批驳回】任务 [[task:${updated.id}|${updated.code}]]《${updated.title}》退回进行中${assigneeChip}。\n驳回意见：${feedback}`
      topicMessage = {
        id: `msg-${randomUUID().slice(0, 8)}`,
        topicId: topic.id,
        role: 'system',
        authorType: 'human',
        authorId: ownerId,
        authorName: 'Workspace Owner',
        authorAvatar: 'ME',
        content: text,
        mentions: parseInlineEntityMentions(text),
        attachments: [],
        toolCalls: [],
        createdAt: nowIso
      }
      await store.put('os_messages', ownerId, topicMessage)
      const nextTopic: Topic = {
        ...topic,
        unreadCount: topic.unreadCount + 1,
        lastMessageAt: nowIso,
        lastMessagePreview: formatPlainPreview(text),
        updatedAt: nowIso
      }
      await store.put('os_topics', ownerId, nextTopic)
      eventBus.emit(ownerId, 'message:created', { topicId: topic.id, message: topicMessage })
      eventBus.emit(ownerId, 'topic:updated', { topic: nextTopic })

      if (body.wakeAssignee && updated.assigneeAgentId) {
        // Check model availability first; if unavailable, do not throw away the rejection!
        let canWake = false
        try {
          await engine.resolveTurnContext({
            ownerId,
            topicId: topic.id,
            agentId: updated.assigneeAgentId
          })
          canWake = true
        } catch {
          // Why: Rejection persistence succeeds even if BYOK key is not yet configured; return wokeAssignee=false honestly.
          canWake = false
        }
        if (canWake) {
          void engine.runDelegatedTurn({
            ownerId,
            parentRunId: `reject-${updated.id}`,
            depth: 1,
            request: {
              targetTopicId: topic.id,
              targetAgentId: updated.assigneeAgentId,
              sourceTopicId: topic.id,
              sourceAgentId: ownerId,
              delegationMessage: `人类审阅驳回了任务 ${updated.code}《${updated.title}》，请根据以下意见修订并重新提交审批：\n${feedback}`,
              taskId: updated.id
            }
          })
          return c.json({ task: updated, message: topicMessage, wokeAssignee: true })
        }
      }
    }

    return c.json({ task: updated, message: topicMessage, wokeAssignee: false })
  })

  app.post('/api/tasks/:id/dispatch', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<Task>('os_tasks', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Task not found.', 'NOT_FOUND')
    }

    let body: z.infer<typeof taskDispatchSchema> = undefined
    const contentType = c.req.header('content-type') ?? ''
    if (contentType.includes('application/json')) {
      body = await parseJsonBody(c, taskDispatchSchema)
    }

    const targetTopicId = body?.targetTopicId ?? existing.topicId ?? 'topic-dev'
    const topic = await store.get<Topic>('os_topics', ownerId, targetTopicId)
    if (!topic) {
      throw new HttpError(404, 'Target topic for dispatch not found.', 'NOT_FOUND')
    }

    const assigneeAgentId = body?.assigneeAgentId ?? existing.assigneeAgentId ?? topic.leadAgentId
    const agent = await store.get<AgentProfile>('os_agents', ownerId, assigneeAgentId)
    const wakeAgent = body?.wakeAgent !== false

    if (wakeAgent) {
      try {
        await engine.resolveTurnContext({
          ownerId,
          topicId: topic.id,
          agentId: assigneeAgentId
        })
      } catch (err) {
        if (err instanceof NeedsApiKeyError) {
          return c.json({ code: err.code, error: err.code, message: err.message }, 400)
        }
        throw err
      }
    }

    const nowIso = new Date().toISOString()
    const updated: Task = {
      ...existing,
      status: existing.status === 'todo' ? 'in_progress' : existing.status,
      topicId: topic.id,
      assigneeAgentId,
      updatedAt: nowIso
    }
    await store.put('os_tasks', ownerId, updated)
    eventBus.emit(ownerId, 'task:updated', { task: updated })

    const extraInstructions = body?.instructions?.trim()
      ? `\n补充说明：${body.instructions.trim()}`
      : ''
    const dispatchText = `【任务派发】已将 [[task:${updated.id}|${updated.code}]]《${updated.title}》派发给 [[agent:${assigneeAgentId}|${agent?.name ?? assigneeAgentId}]] 执行。${extraInstructions}`
    const dispatchMsg: Message = {
      id: `msg-${randomUUID().slice(0, 8)}`,
      topicId: topic.id,
      role: 'system',
      authorType: 'human',
      authorId: ownerId,
      authorName: 'Workspace Owner',
      authorAvatar: 'ME',
      content: dispatchText,
      mentions: parseInlineEntityMentions(dispatchText),
      attachments: [],
      toolCalls: [],
      createdAt: nowIso
    }
    await store.put('os_messages', ownerId, dispatchMsg)

    const updatedTopic: Topic = {
      ...topic,
      unreadCount: topic.unreadCount + 1,
      lastMessageAt: nowIso,
      lastMessagePreview: formatPlainPreview(dispatchText),
      updatedAt: nowIso
    }
    await store.put('os_topics', ownerId, updatedTopic)
    eventBus.emit(ownerId, 'message:created', { topicId: topic.id, message: dispatchMsg })
    eventBus.emit(ownerId, 'topic:updated', { topic: updatedTopic })

    if (wakeAgent) {
      void engine.runDelegatedTurn({
        ownerId,
        parentRunId: `dispatch-${updated.id}`,
        depth: 1,
        request: {
          targetTopicId: topic.id,
          targetAgentId: assigneeAgentId,
          sourceTopicId: topic.id,
          sourceAgentId: ownerId,
          delegationMessage: `请认领并执行任务 ${updated.code}《${updated.title}》：\n${updated.description}${extraInstructions}`,
          taskId: updated.id
        }
      })
    }

    return c.json({ task: updated, message: dispatchMsg, dispatched: true, wakeAgent })
  })

  // ===================== CLOUD DRIVE =====================
  app.get('/api/drive', async (c) => {
    const ownerId = c.get('principal').ownerId
    const projectId = c.req.query('projectId')
    const includeContent = c.req.query('includeContent') === 'true'
    let files = await store.list<DriveFile>('os_drive_files', ownerId)
    if (projectId) {
      files = files.filter((f) => f.projectId === projectId)
    }
    files.sort((a, b) => b.docNumber - a.docNumber)
    return c.json({
      items: includeContent ? files : files.map(toDriveFileSummary)
    })
  })

  app.post('/api/drive', async (c) => {
    const ownerId = c.get('principal').ownerId
    const body = await parseJsonBody(c, driveCreateSchema)
    const existing = await store.list<DriveFile>('os_drive_files', ownerId)
    const docNumber = extractNextDocNumber(existing)
    const ext = body.extension?.trim() || parseExt(body.name)
    const content = body.content ?? ''
    const sizeBytes = body.base64Data
      ? Buffer.from(body.base64Data, 'base64').byteLength
      : Buffer.byteLength(content, 'utf8')
    const nowIso = new Date().toISOString()

    const file: DriveFile = {
      id: `doc-${docNumber}`,
      docNumber,
      name: body.name.trim(),
      folderPath: body.folderPath?.trim() || '/工作产出',
      mimeType: body.mimeType?.trim() || defaultMimeForExt(ext),
      extension: ext,
      content: body.base64Data ? body.content : content,
      base64Data: body.base64Data,
      sizeBytes,
      projectId: body.projectId ?? null,
      createdBy: ownerId,
      sourceTopicId: body.sourceTopicId ?? null,
      versions: content ? [{ version: 1, content, updatedAt: nowIso, updatedBy: ownerId }] : [],
      createdAt: nowIso,
      updatedAt: nowIso
    }

    await store.put('os_drive_files', ownerId, file)
    eventBus.emit(ownerId, 'drive:created', { file: toDriveFileSummary(file) })
    return c.json(file, 201)
  })

  app.get('/api/drive/by-number/:docNumber', async (c) => {
    const ownerId = c.get('principal').ownerId
    const rawNum = c.req.param('docNumber').replace(/^#/, '')
    const docNumber = Number.parseInt(rawNum, 10)
    if (!Number.isFinite(docNumber)) {
      throw new HttpError(400, 'Invalid document number.', 'VALIDATION_ERROR')
    }
    const files = await store.list<DriveFile>('os_drive_files', ownerId)
    const found = files.find((f) => f.docNumber === docNumber)
    if (!found) {
      throw new HttpError(404, `Drive document #${docNumber} not found.`, 'NOT_FOUND')
    }
    return c.json(found)
  })

  app.get('/api/drive/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const file = await store.get<DriveFile>('os_drive_files', ownerId, id)
    if (!file) {
      throw new HttpError(404, 'Drive file not found.', 'NOT_FOUND')
    }
    return c.json(file)
  })

  app.patch('/api/drive/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<DriveFile>('os_drive_files', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Drive file not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, drivePatchSchema)
    const nowIso = new Date().toISOString()
    const contentChanged = body.content !== undefined && body.content !== existing.content
    const nextVersion = existing.versions.reduce((max, v) => Math.max(max, v.version), 0) + 1
    const versions =
      contentChanged && body.content !== undefined
        ? [
            ...existing.versions,
            {
              version: nextVersion,
              content: body.content,
              updatedAt: nowIso,
              updatedBy: ownerId
            }
          ]
        : existing.versions

    const nextContent = body.content !== undefined ? body.content : existing.content
    const nextBase64 = body.base64Data !== undefined ? body.base64Data : existing.base64Data
    const sizeBytes = nextBase64
      ? Buffer.from(nextBase64, 'base64').byteLength
      : Buffer.byteLength(nextContent ?? '', 'utf8')

    const updated: DriveFile = {
      ...existing,
      name: body.name !== undefined ? body.name.trim() : existing.name,
      folderPath: body.folderPath !== undefined ? body.folderPath.trim() : existing.folderPath,
      mimeType: body.mimeType ?? existing.mimeType,
      extension: body.extension ?? existing.extension,
      projectId: body.projectId !== undefined ? body.projectId : existing.projectId,
      content: nextContent,
      base64Data: nextBase64,
      sizeBytes,
      versions,
      updatedAt: nowIso
    }

    await store.put('os_drive_files', ownerId, updated)
    eventBus.emit(ownerId, 'drive:updated', { file: toDriveFileSummary(updated) })
    return c.json(updated)
  })

  app.delete('/api/drive/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    await store.delete('os_drive_files', ownerId, id)
    eventBus.emit(ownerId, 'drive:deleted', { id })
    return c.json({ deleted: true, id })
  })

  // ===================== MEMORIES =====================
  app.get('/api/memories/metrics', async (c) => {
    const ownerId = c.get('principal').ownerId
    const report = await computeMemoryCapacityReport(store, ownerId)
    return c.json(report)
  })

  app.post('/api/memories/clean-expired', async (c) => {
    const ownerId = c.get('principal').ownerId
    const result = await cleanExpiredMemories(store, eventBus, ownerId)
    return c.json(result)
  })

  app.post('/api/memories/consolidate', async (c) => {
    const ownerId = c.get('principal').ownerId
    let body: z.infer<typeof memoryConsolidateSchema> = undefined
    const contentType = c.req.header('content-type') ?? ''
    if (contentType.includes('application/json')) {
      body = await parseJsonBody(c, memoryConsolidateSchema)
    }
    const mode = body?.mode ?? 'auto'
    const summarizeCluster =
      mode === 'deterministic' ? undefined : await engine.createLlmMemorySummarizer(ownerId)

    const result = await consolidateAgentMemories(store, eventBus, ownerId, {
      agentId: body?.agentId,
      mode,
      summarizeCluster
    })
    return c.json(result)
  })

  app.get('/api/memories', async (c) => {
    const ownerId = c.get('principal').ownerId
    const scope = c.req.query('scope')
    const projectId = c.req.query('projectId')
    const agentId = c.req.query('agentId')
    const includeExpired = c.req.query('includeExpired') !== 'false'
    const nowMs = Date.now()

    let items = await store.list<MemoryItem>('os_memories', ownerId)
    if (!includeExpired) items = items.filter((m) => !isMemoryExpired(m, nowMs))
    if (scope) items = items.filter((m) => m.scope === scope)
    if (projectId) items = items.filter((m) => m.projectId === projectId)
    if (agentId) items = items.filter((m) => m.agentId === agentId)
    items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

    const report = await computeMemoryCapacityReport(store, ownerId)
    return c.json({ items, report })
  })

  app.post('/api/memories', async (c) => {
    const ownerId = c.get('principal').ownerId
    const body = await parseJsonBody(c, memoryCreateSchema)
    const nowIso = new Date().toISOString()
    const memory: MemoryItem = {
      id: `mem-${randomUUID().slice(0, 8)}`,
      scope: body.scope,
      projectId: body.scope === 'project' ? (body.projectId ?? null) : null,
      agentId: body.scope === 'agent' ? (body.agentId ?? null) : null,
      topicId: body.scope === 'topic' ? (body.topicId ?? null) : null,
      title: body.title.trim(),
      content: body.content.trim(),
      category: body.category,
      tokens: estimateMemoryTokens(body.title, body.content),
      expiresAt: body.expiresAt ?? null,
      consolidatedFromIds: [],
      createdBy: ownerId,
      createdAt: nowIso,
      updatedAt: nowIso
    }
    await store.put('os_memories', ownerId, memory)
    const report = await computeMemoryCapacityReport(store, ownerId)
    eventBus.emit(ownerId, 'memory:created', { memory, report })
    return c.json({ memory, report }, 201)
  })

  app.patch('/api/memories/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    const existing = await store.get<MemoryItem>('os_memories', ownerId, id)
    if (!existing) {
      throw new HttpError(404, 'Memory item not found.', 'NOT_FOUND')
    }
    const body = await parseJsonBody(c, memoryPatchSchema)
    const nextTitle = body.title !== undefined ? body.title.trim() : existing.title
    const nextContent = body.content !== undefined ? body.content.trim() : existing.content
    const updated: MemoryItem = {
      ...existing,
      ...body,
      title: nextTitle,
      content: nextContent,
      tokens: estimateMemoryTokens(nextTitle, nextContent),
      updatedAt: new Date().toISOString()
    }
    await store.put('os_memories', ownerId, updated)
    const report = await computeMemoryCapacityReport(store, ownerId)
    eventBus.emit(ownerId, 'memory:updated', { memory: updated, report })
    return c.json({ memory: updated, report })
  })

  app.delete('/api/memories/:id', async (c) => {
    const ownerId = c.get('principal').ownerId
    const id = c.req.param('id')
    await store.delete('os_memories', ownerId, id)
    const report = await computeMemoryCapacityReport(store, ownerId)
    eventBus.emit(ownerId, 'memory:deleted', { id, report })
    return c.json({ deleted: true, id, report })
  })

  return app
}
