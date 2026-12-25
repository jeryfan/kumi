// Ten real pi-agent-core AgentTool definitions using @earendil-works/pi-schema for Kumi OS operations.

import { randomUUID } from 'node:crypto'
import type { AgentInitialState, AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { arr, bool, num, obj, oneOf, opt, str } from '@earendil-works/pi-schema'
import type { WorkspaceEventBus } from '../services/eventBus.js'
import {
  computeMemoryCapacityReport,
  consolidateAgentMemories,
  estimateMemoryTokens,
  isMemoryExpired
} from '../services/memoryService.js'
import { formatPlainPreview } from '../services/searchService.js'
import type { WorkspaceStore } from '../store.js'
import type {
  AgentProfile,
  DriveFile,
  MemoryCategory,
  MemoryItem,
  MemoryScope,
  Message,
  MessageEntityMention,
  Project,
  Task,
  TaskPriority,
  TaskStatus,
  Topic
} from '../types.js'

export interface DelegationWakeRequest {
  targetTopicId: string
  targetAgentId: string
  sourceTopicId: string
  sourceAgentId: string
  delegationMessage: string
  taskId?: string | null
}

export interface WorkspaceToolContext {
  ownerId: string
  store: WorkspaceStore
  eventBus: WorkspaceEventBus
  agent: AgentProfile
  topic: Topic
  runId: string
  delegationDepth: number
  scheduleDelegation: (req: DelegationWakeRequest) => void
}

function textResult<T>(text: string, details: T, isError?: boolean): AgentToolResult<T> {
  return {
    content: [{ type: 'text', text }],
    details,
    isError
  }
}

export function extractNextTaskCode(existingTasks: readonly Task[]): string {
  let maxNum = 280
  for (const task of existingTasks) {
    const match = /^T-(\d+)$/i.exec(task.code)
    if (match && match[1]) {
      const parsed = Number.parseInt(match[1], 10)
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed
      }
    }
  }
  return `T-${maxNum + 1}`
}

export function extractNextDocNumber(existingFiles: readonly DriveFile[]): number {
  let maxNum = 3471
  for (const file of existingFiles) {
    if (Number.isFinite(file.docNumber) && file.docNumber > maxNum) {
      maxNum = file.docNumber
    }
  }
  return maxNum + 1
}

function parseExtension(filename: string): string {
  const idx = filename.lastIndexOf('.')
  if (idx <= 0 || idx === filename.length - 1) {
    return 'md'
  }
  return filename.slice(idx + 1).toLowerCase()
}

function guessMimeType(ext: string): string {
  switch (ext) {
    case 'json':
      return 'application/json'
    case 'txt':
      return 'text/plain'
    case 'csv':
      return 'text/csv'
    case 'html':
      return 'text/html'
    case 'ts':
    case 'tsx':
    case 'js':
      return 'text/typescript'
    default:
      return 'text/markdown'
  }
}

export function parseInlineEntityMentions(text: string): MessageEntityMention[] {
  const regex = /\[\[(topic|doc|agent|task|project):([^|\]]+)\|([^\]]+)\]\]/g
  const mentions: MessageEntityMention[] = []
  const seen = new Set<string>()
  let match: RegExpExecArray | null = regex.exec(text)
  while (match !== null) {
    const kind = match[1] as MessageEntityMention['kind'] // Why: Regex capture group 1 strictly matches the 5 EntityMentionKind literals.
    const id = (match[2] ?? '').trim()
    const label = (match[3] ?? '').trim()
    const dedupeKey = `${kind}:${id}`
    if (id && label && !seen.has(dedupeKey)) {
      seen.add(dedupeKey)
      mentions.push({ kind, id, label })
    }
    match = regex.exec(text)
  }
  return mentions
}

export function buildWorkspaceTools(
  ctx: WorkspaceToolContext
): NonNullable<AgentInitialState['tools']> {
  const createTaskSchema = obj({
    title: str({ description: 'Concise actionable task title' }),
    description: opt(str({ description: 'Detailed task acceptance criteria and context' })),
    priority: opt(oneOf(['urgent', 'high', 'medium', 'low'] as const)),
    status: opt(oneOf(['todo', 'in_progress', 'pending_review', 'done'] as const)),
    projectId: opt(str({ description: 'Target project ID (defaults to current topic project)' })),
    topicId: opt(str({ description: 'Linked topic ID (defaults to current topic)' })),
    assigneeAgentId: opt(str({ description: 'Assigned specialist agent ID' })),
    linkedDocIds: opt(arr(str())),
    tags: opt(arr(str()))
  })

  const createTaskTool: AgentTool<typeof createTaskSchema, Record<string, unknown>> = {
    name: 'create_task',
    label: '创建看板任务',
    description:
      'Create a new Kanban task with an automatic T-xxx code and return its ID and inline chip token.',
    parameters: createTaskSchema,
    async execute(_toolCallId, params) {
      const existing = await ctx.store.list<Task>('os_tasks', ctx.ownerId)
      const nowIso = new Date().toISOString()
      const id = `task-${randomUUID().slice(0, 8)}`
      const code = extractNextTaskCode(existing)
      const status: TaskStatus = params.status ?? 'todo'
      const priority: TaskPriority = params.priority ?? 'medium'

      const task: Task = {
        id,
        code,
        title: params.title.trim(),
        description: params.description?.trim() ?? '',
        status,
        priority,
        projectId: params.projectId ?? ctx.topic.projectId,
        topicId: params.topicId ?? ctx.topic.id,
        assigneeAgentId: params.assigneeAgentId ?? ctx.agent.id,
        linkedDocIds: params.linkedDocIds ?? [],
        reviewerNote: null,
        runId: ctx.runId,
        tags: params.tags ?? [],
        createdBy: ctx.agent.id,
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: status === 'done' ? nowIso : null
      }

      await ctx.store.put('os_tasks', ctx.ownerId, task)
      ctx.eventBus.emit(ctx.ownerId, 'task:created', { task })

      return textResult(
        `Created task ${task.code} (${task.title}) with status "${task.status}". Reference token: [[task:${task.id}|${task.code}]]`,
        { summary: `已创建任务 ${task.code}《${task.title}》`, task }
      )
    }
  }

  const updateTaskStatusSchema = obj({
    taskId: str({ description: 'Task ID (e.g. task-286) or task code (e.g. T-286)' }),
    status: oneOf(['todo', 'in_progress', 'pending_review', 'done'] as const),
    reviewerNote: opt(str({ description: 'Optional progress or review summary note' })),
    assigneeAgentId: opt(str()),
    linkedDocIds: opt(arr(str()))
  })

  const updateTaskStatusTool: AgentTool<typeof updateTaskStatusSchema, Record<string, unknown>> = {
    name: 'update_task_status',
    label: '更新任务状态',
    description:
      'Update a Kanban task status (todo, in_progress, pending_review, done) and optionally attach linked docs or notes.',
    parameters: updateTaskStatusSchema,
    async execute(_toolCallId, params) {
      const tasks = await ctx.store.list<Task>('os_tasks', ctx.ownerId)
      const found = tasks.find(
        (t) => t.id === params.taskId || t.code.toLowerCase() === params.taskId.trim().toLowerCase()
      )
      if (!found) {
        return textResult(
          `Task "${params.taskId}" not found.`,
          { summary: `未找到任务 ${params.taskId}` },
          true
        )
      }

      const nowIso = new Date().toISOString()
      const mergedDocs = params.linkedDocIds
        ? Array.from(new Set([...found.linkedDocIds, ...params.linkedDocIds]))
        : found.linkedDocIds

      const updated: Task = {
        ...found,
        status: params.status,
        assigneeAgentId: params.assigneeAgentId ?? found.assigneeAgentId,
        reviewerNote: params.reviewerNote !== undefined ? params.reviewerNote : found.reviewerNote,
        linkedDocIds: mergedDocs,
        runId: ctx.runId,
        updatedAt: nowIso,
        completedAt: params.status === 'done' ? nowIso : null
      }
      await ctx.store.put('os_tasks', ctx.ownerId, updated)
      ctx.eventBus.emit(ctx.ownerId, 'task:updated', { task: updated })

      return textResult(
        `Updated task ${updated.code} (${updated.title}) -> status "${updated.status}".`,
        { summary: `已更新 ${updated.code} 状态为 ${updated.status}`, task: updated }
      )
    }
  }

  const listTasksSchema = obj({
    status: opt(oneOf(['todo', 'in_progress', 'pending_review', 'done'] as const)),
    projectId: opt(str()),
    topicId: opt(str()),
    assigneeAgentId: opt(str())
  })

  const listTasksTool: AgentTool<typeof listTasksSchema, Record<string, unknown>> = {
    name: 'list_tasks',
    label: '查询任务列表',
    description:
      'List Kanban tasks filtered by optional status, projectId, topicId, or assigneeAgentId.',
    parameters: listTasksSchema,
    async execute(_toolCallId, params) {
      const all = await ctx.store.list<Task>('os_tasks', ctx.ownerId)
      const filtered = all
        .filter((t) => {
          if (params.status && t.status !== params.status) return false
          if (params.projectId && t.projectId !== params.projectId) return false
          if (params.topicId && t.topicId !== params.topicId) return false
          if (params.assigneeAgentId && t.assigneeAgentId !== params.assigneeAgentId) return false
          return true
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

      const compact = filtered.map((t) => ({
        id: t.id,
        code: t.code,
        title: t.title,
        status: t.status,
        priority: t.priority,
        projectId: t.projectId,
        topicId: t.topicId,
        assigneeAgentId: t.assigneeAgentId
      }))
      return textResult(JSON.stringify({ count: compact.length, tasks: compact }, null, 2), {
        summary: `查询到 ${compact.length} 条任务`,
        count: compact.length
      })
    }
  }

  const dispatchToTopicSchema = obj({
    targetTopicId: opt(str({ description: 'Target topic ID (e.g. topic-dev)' })),
    targetTopicTitle: opt(str({ description: 'Fallback target topic title if ID is unknown' })),
    targetAgentId: opt(
      str({ description: 'Target specialist agent ID to wake in the destination topic' })
    ),
    message: str({ description: 'Delegation brief posted into the target topic' }),
    taskId: opt(
      str({ description: 'Optional linked task ID to move through in_progress -> pending_review' })
    ),
    wakeTargetAgent: opt(
      bool({
        description: 'Whether to asynchronously wake the target specialist agent (default true)'
      })
    )
  })

  const dispatchToTopicTool: AgentTool<typeof dispatchToTopicSchema, Record<string, unknown>> = {
    name: 'dispatch_to_topic',
    label: '跨话题派发任务',
    description:
      'Delegate work to another topic, increment its unread count, and optionally asynchronously wake the target specialist agent.',
    parameters: dispatchToTopicSchema,
    async execute(_toolCallId, params) {
      const topics = await ctx.store.list<Topic>('os_topics', ctx.ownerId)
      const targetTopic =
        (params.targetTopicId ? topics.find((t) => t.id === params.targetTopicId) : undefined) ??
        (params.targetTopicTitle
          ? topics.find(
              (t) =>
                t.title.toLowerCase() === params.targetTopicTitle?.trim().toLowerCase() ||
                t.title.includes(params.targetTopicTitle?.trim() ?? '')
            )
          : undefined)

      if (!targetTopic) {
        return textResult(
          `Target topic not found (id=${params.targetTopicId ?? ''}, title=${params.targetTopicTitle ?? ''}).`,
          { summary: '未找到目标话题' },
          true
        )
      }

      const agents = await ctx.store.list<AgentProfile>('os_agents', ctx.ownerId)
      const targetAgent =
        agents.find((a) => a.id === (params.targetAgentId ?? targetTopic.leadAgentId)) ??
        agents.find((a) => a.id === targetTopic.leadAgentId) ??
        ctx.agent

      const nowIso = new Date().toISOString()
      const delegatedText = `【跨话题派发 · 来自 [[topic:${ctx.topic.id}|${ctx.topic.title}]]】\n${params.message.trim()}`
      const delegatedMessage: Message = {
        id: `msg-${randomUUID().slice(0, 8)}`,
        topicId: targetTopic.id,
        role: 'system',
        authorType: 'agent',
        authorId: ctx.agent.id,
        authorName: ctx.agent.name,
        authorAvatar: ctx.agent.avatar,
        content: delegatedText,
        mentions: parseInlineEntityMentions(delegatedText),
        attachments: [],
        toolCalls: [],
        delegatedFromTopicId: ctx.topic.id,
        delegatedFromAgentId: ctx.agent.id,
        createdAt: nowIso
      }
      await ctx.store.put('os_messages', ctx.ownerId, delegatedMessage)

      const updatedTopic: Topic = {
        ...targetTopic,
        unreadCount: targetTopic.unreadCount + 1,
        lastMessageAt: nowIso,
        lastMessagePreview: formatPlainPreview(params.message),
        updatedAt: nowIso
      }
      await ctx.store.put('os_topics', ctx.ownerId, updatedTopic)

      ctx.eventBus.emit(ctx.ownerId, 'message:created', {
        topicId: targetTopic.id,
        message: delegatedMessage
      })
      ctx.eventBus.emit(ctx.ownerId, 'topic:updated', { topic: updatedTopic })

      const shouldWake = params.wakeTargetAgent !== false
      const wakeScheduled = shouldWake && ctx.delegationDepth < 2
      if (wakeScheduled) {
        ctx.scheduleDelegation({
          targetTopicId: targetTopic.id,
          targetAgentId: targetAgent.id,
          sourceTopicId: ctx.topic.id,
          sourceAgentId: ctx.agent.id,
          delegationMessage: params.message.trim(),
          taskId: params.taskId ?? null
        })
      }

      return textResult(
        `Dispatched to [[topic:${targetTopic.id}|${targetTopic.title}]] for [[agent:${targetAgent.id}|${targetAgent.name}]] (wakeScheduled=${String(wakeScheduled)}, unreadCount=${updatedTopic.unreadCount}).`,
        {
          summary: `已派发至 #${targetTopic.title}（${targetAgent.name}）`,
          targetTopicId: targetTopic.id,
          targetAgentId: targetAgent.id,
          messageId: delegatedMessage.id,
          wakeScheduled
        }
      )
    }
  }

  const readDriveFileSchema = obj({
    fileId: opt(str({ description: 'Cloud Drive file ID (e.g. doc-3468)' })),
    docNumber: opt(num({ description: 'Numeric cloud drive document number (e.g. 3468)' })),
    nameQuery: opt(str({ description: 'Substring match against document filename' }))
  })

  const readDriveFileTool: AgentTool<typeof readDriveFileSchema, Record<string, unknown>> = {
    name: 'read_drive_file',
    label: '读取云盘文档',
    description:
      'Read full content of a numbered Cloud Drive document by fileId, docNumber, or filename query.',
    parameters: readDriveFileSchema,
    async execute(_toolCallId, params) {
      const files = await ctx.store.list<DriveFile>('os_drive_files', ctx.ownerId)
      const found =
        (params.fileId ? files.find((f) => f.id === params.fileId) : undefined) ??
        (params.docNumber !== undefined
          ? files.find((f) => f.docNumber === params.docNumber)
          : undefined) ??
        (params.nameQuery
          ? files.find((f) =>
              f.name.toLowerCase().includes(params.nameQuery?.trim().toLowerCase() ?? '')
            )
          : undefined)

      if (!found) {
        return textResult(
          'Requested Cloud Drive file was not found.',
          { summary: '未找到指定云盘文档' },
          true
        )
      }

      const body = found.content ?? '(Binary file without inline text content)'
      return textResult(
        `Document #${found.docNumber} (${found.name}) [id=${found.id}, path=${found.folderPath}]:\n\n${body}`,
        {
          summary: `已读取文档 #${found.docNumber}《${found.name}》`,
          fileId: found.id,
          docNumber: found.docNumber,
          name: found.name
        }
      )
    }
  }

  const writeDriveFileSchema = obj({
    name: str({ description: 'Filename including extension (e.g. 治理方案.md)' }),
    content: str({ description: 'Full text/Markdown/JSON content of the document' }),
    folderPath: opt(str({ description: 'Virtual folder path, defaults to /工作产出' })),
    projectId: opt(str()),
    fileId: opt(
      str({
        description: 'Optional existing file ID to append a new version instead of creating new'
      })
    )
  })

  const writeDriveFileTool: AgentTool<typeof writeDriveFileSchema, Record<string, unknown>> = {
    name: 'write_drive_file',
    label: '写入云盘文档',
    description:
      'Create a new numbered Cloud Drive document or append a version to an existing file. Returns [[doc:id|docNumber]].',
    parameters: writeDriveFileSchema,
    async execute(_toolCallId, params) {
      const files = await ctx.store.list<DriveFile>('os_drive_files', ctx.ownerId)
      const nowIso = new Date().toISOString()
      const existing = params.fileId ? files.find((f) => f.id === params.fileId) : undefined

      if (existing) {
        const nextVersion = existing.versions.reduce((max, v) => Math.max(max, v.version), 0) + 1
        const updated: DriveFile = {
          ...existing,
          name: params.name.trim() || existing.name,
          folderPath: params.folderPath?.trim() || existing.folderPath,
          content: params.content,
          sizeBytes: Buffer.byteLength(params.content, 'utf8'),
          versions: [
            ...existing.versions,
            {
              version: nextVersion,
              content: params.content,
              updatedAt: nowIso,
              updatedBy: ctx.agent.id
            }
          ],
          updatedAt: nowIso
        }
        await ctx.store.put('os_drive_files', ctx.ownerId, updated)
        ctx.eventBus.emit(ctx.ownerId, 'drive:updated', {
          fileId: updated.id,
          docNumber: updated.docNumber,
          name: updated.name
        })
        return textResult(
          `Updated document #${updated.docNumber} (${updated.name}) to v${nextVersion}. Reference: [[doc:${updated.id}|${updated.docNumber}]]`,
          {
            summary: `已更新文档 #${updated.docNumber}（v${nextVersion}）`,
            fileId: updated.id,
            docNumber: updated.docNumber
          }
        )
      }

      const docNumber = extractNextDocNumber(files)
      const extension = parseExtension(params.name)
      const id = `doc-${docNumber}`
      const created: DriveFile = {
        id,
        docNumber,
        name: params.name.trim(),
        folderPath: params.folderPath?.trim() || '/工作产出',
        mimeType: guessMimeType(extension),
        extension,
        content: params.content,
        sizeBytes: Buffer.byteLength(params.content, 'utf8'),
        projectId: params.projectId ?? ctx.topic.projectId,
        createdBy: ctx.agent.id,
        sourceTopicId: ctx.topic.id,
        versions: [
          {
            version: 1,
            content: params.content,
            updatedAt: nowIso,
            updatedBy: ctx.agent.id
          }
        ],
        createdAt: nowIso,
        updatedAt: nowIso
      }
      await ctx.store.put('os_drive_files', ctx.ownerId, created)
      ctx.eventBus.emit(ctx.ownerId, 'drive:created', {
        fileId: created.id,
        docNumber: created.docNumber,
        name: created.name
      })

      return textResult(
        `Created Cloud Drive document #${created.docNumber} (${created.name}). Reference: [[doc:${created.id}|${created.docNumber}]]`,
        {
          summary: `已创建云盘文档 #${created.docNumber}《${created.name}》`,
          fileId: created.id,
          docNumber: created.docNumber
        }
      )
    }
  }

  const searchMemoriesSchema = obj({
    query: opt(str({ description: 'Optional keyword to search across title and content' })),
    scope: opt(oneOf(['team', 'project', 'agent', 'topic', 'all'] as const)),
    projectId: opt(str()),
    agentId: opt(str()),
    includeExpired: opt(bool())
  })

  const searchMemoriesTool: AgentTool<typeof searchMemoriesSchema, Record<string, unknown>> = {
    name: 'search_memories',
    label: '检索分层记忆',
    description:
      'Search tiered memories (team/project/agent/topic) and inspect live capacity metrics.',
    parameters: searchMemoriesSchema,
    async execute(_toolCallId, params) {
      const [all, report] = await Promise.all([
        ctx.store.list<MemoryItem>('os_memories', ctx.ownerId),
        computeMemoryCapacityReport(ctx.store, ctx.ownerId)
      ])
      const nowMs = Date.now()
      const q = params.query?.trim().toLowerCase() ?? ''
      const matched = all.filter((m) => {
        if (!params.includeExpired && isMemoryExpired(m, nowMs)) return false
        if (params.scope && params.scope !== 'all' && m.scope !== params.scope) return false
        if (params.projectId && m.projectId !== params.projectId) return false
        if (params.agentId && m.agentId !== params.agentId) return false
        if (q) {
          const hay = `${m.title}\n${m.content}\n${m.category}`.toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      })

      const payload = {
        matchedCount: matched.length,
        overloadedAgents: report.overloadedAgents.map((a) => ({
          agentId: a.agentId,
          name: a.agentName,
          utilizationPct: a.utilizationPct,
          totalActiveTokens: a.totalActiveTokens,
          budgetTokens: a.budgetTokens
        })),
        expiredMemories: report.expiredMemories,
        memories: matched.slice(0, 20).map((m) => ({
          id: m.id,
          scope: m.scope,
          projectId: m.projectId,
          agentId: m.agentId,
          title: m.title,
          content: m.content,
          category: m.category,
          tokens: m.tokens,
          expiresAt: m.expiresAt,
          expired: isMemoryExpired(m, nowMs)
        }))
      }

      return textResult(JSON.stringify(payload, null, 2), {
        summary: `检索到 ${matched.length} 条记忆（过期 ${report.expiredMemories} 条）`,
        matchedCount: matched.length
      })
    }
  }

  const saveMemorySchema = obj({
    scope: oneOf(['team', 'project', 'agent', 'topic'] as const),
    title: str({ description: 'Short descriptive memory title' }),
    content: str({ description: 'Concise factual/decision/preference memory content' }),
    category: oneOf(['fact', 'preference', 'decision', 'progress', 'instruction'] as const),
    projectId: opt(str({ description: 'Required when scope is project' })),
    agentId: opt(str({ description: 'Defaults to current agent when scope is agent' })),
    topicId: opt(str({ description: 'Defaults to current topic when scope is topic' })),
    expiresAt: opt(
      str({ description: 'Optional ISO-8601 TTL timestamp (recommended for progress memories)' })
    )
  })

  const saveMemoryTool: AgentTool<typeof saveMemorySchema, Record<string, unknown>> = {
    name: 'save_memory',
    label: '写入分层记忆',
    description:
      'Persist a structured memory item in the appropriate scope (team/project/agent/topic) with token metering and optional TTL.',
    parameters: saveMemorySchema,
    async execute(_toolCallId, params) {
      const nowIso = new Date().toISOString()
      const scope: MemoryScope = params.scope
      const category: MemoryCategory = params.category
      const projectId = scope === 'project' ? (params.projectId ?? ctx.topic.projectId) : null
      const agentId = scope === 'agent' ? (params.agentId ?? ctx.agent.id) : null
      const topicId = scope === 'topic' ? (params.topicId ?? ctx.topic.id) : null

      const item: MemoryItem = {
        id: `mem-${randomUUID().slice(0, 8)}`,
        scope,
        projectId,
        agentId,
        topicId,
        title: params.title.trim(),
        content: params.content.trim(),
        category,
        tokens: estimateMemoryTokens(params.title, params.content),
        expiresAt: params.expiresAt ?? null,
        consolidatedFromIds: [],
        createdBy: ctx.agent.id,
        createdAt: nowIso,
        updatedAt: nowIso
      }

      await ctx.store.put('os_memories', ctx.ownerId, item)
      const report = await computeMemoryCapacityReport(ctx.store, ctx.ownerId)
      ctx.eventBus.emit(ctx.ownerId, 'memory:created', { memory: item, report })

      const overloadedNames = report.overloadedAgents.map(
        (a) => `${a.agentName}(${a.utilizationPct}%)`
      )
      const warning =
        overloadedNames.length > 0
          ? ` Warning: overloaded agents >= ${report.thresholdPct}%: ${overloadedNames.join(', ')}.`
          : ''

      return textResult(
        `Saved ${item.scope} memory "${item.title}" (${item.tokens} tokens, id=${item.id}).${warning}`,
        {
          summary: `已写入 ${item.scope} 记忆《${item.title}》（${item.tokens} tokens）`,
          memory: item
        }
      )
    }
  }

  const consolidateMemoriesSchema = obj({
    agentId: opt(
      str({ description: 'Optional specific agent ID; omit to consolidate workspace-wide' })
    )
  })

  const consolidateMemoriesTool: AgentTool<
    typeof consolidateMemoriesSchema,
    Record<string, unknown>
  > = {
    name: 'consolidate_memories',
    label: '整合与清理记忆',
    description:
      'Clean expired TTL memories and merge redundant entries while strictly preserving each memory projectId and scope.',
    parameters: consolidateMemoriesSchema,
    async execute(_toolCallId, params) {
      const result = await consolidateAgentMemories(ctx.store, ctx.eventBus, ctx.ownerId, {
        agentId: params.agentId,
        mode: 'deterministic'
      })
      return textResult(
        JSON.stringify(
          {
            consolidatedGroups: result.consolidatedGroups,
            expiredDeleted: result.expiredDeletedIds.length,
            deletedCount: result.deletedIds.length,
            createdCount: result.createdIds.length,
            reclaimedTokens: result.reclaimedTokens,
            overloadedAgentsAfter: result.report.overloadedAgents.map((a) => ({
              agentId: a.agentId,
              utilizationPct: a.utilizationPct
            }))
          },
          null,
          2
        ),
        {
          summary: `已整合 ${result.consolidatedGroups} 组记忆，回收 ${result.reclaimedTokens} tokens`,
          result
        }
      )
    }
  }

  const listWorkspaceEntitiesSchema = obj({})

  const listWorkspaceEntitiesTool: AgentTool<
    typeof listWorkspaceEntitiesSchema,
    Record<string, unknown>
  > = {
    name: 'list_workspace_entities',
    label: '列举工作区实体',
    description:
      'List available projects, topics, agents, and recent Cloud Drive documents with exact IDs for entity chip citations.',
    parameters: listWorkspaceEntitiesSchema,
    async execute() {
      const [projects, topics, agents, files] = await Promise.all([
        ctx.store.list<Project>('os_projects', ctx.ownerId),
        ctx.store.list<Topic>('os_topics', ctx.ownerId),
        ctx.store.list<AgentProfile>('os_agents', ctx.ownerId),
        ctx.store.list<DriveFile>('os_drive_files', ctx.ownerId)
      ])

      const directory = {
        projects: projects.map((p) => ({ id: p.id, name: p.name, pinned: p.pinned })),
        topics: topics.map((t) => ({
          id: t.id,
          title: t.title,
          projectId: t.projectId,
          leadAgentId: t.leadAgentId
        })),
        agents: agents.map((a) => ({
          id: a.id,
          name: a.name,
          displayName: a.displayName,
          roleKind: a.roleKind
        })),
        driveDocs: files
          .sort((a, b) => b.docNumber - a.docNumber)
          .slice(0, 20)
          .map((f) => ({ id: f.id, docNumber: f.docNumber, name: f.name }))
      }

      return textResult(JSON.stringify(directory, null, 2), {
        summary: `已列出 ${projects.length} 项目 / ${topics.length} 话题 / ${agents.length} Agent / ${files.length} 文档`
      })
    }
  }

  // Cast each concretely parameterized AgentTool into AgentInitialState['tools'] cleanly (zero `any` in our code).
  const rawTools: unknown[] = [
    createTaskTool,
    updateTaskStatusTool,
    listTasksTool,
    dispatchToTopicTool,
    readDriveFileTool,
    writeDriveFileTool,
    searchMemoriesTool,
    saveMemoryTool,
    consolidateMemoriesTool,
    listWorkspaceEntitiesTool
  ]
  const allTools = rawTools as NonNullable<AgentInitialState['tools']> // Why: Heterogeneous AgentTool<Schema<T>> array widens to pi-agent-core's AgentInitialState['tools'] contract without introducing explicit any.

  if (ctx.agent.enabledTools.length === 0) {
    return allTools
  }
  const allowed = new Set(ctx.agent.enabledTools)
  return allTools.filter((tool) => allowed.has(tool.name))
}
