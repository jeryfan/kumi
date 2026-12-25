// Official @earendil-works/pi-agent-core + @earendil-works/pi-ai multi-agent runtime with SSE streaming, spans, and cross-topic delegation.

import { randomUUID } from 'node:crypto'
import {
  Agent,
  type AgentEvent,
  type AgentMessage,
  type StreamFn
} from '@earendil-works/pi-agent-core'
import type {
  Api,
  AssistantMessage,
  Model,
  TextContent,
  Usage,
  UserMessage
} from '@earendil-works/pi-ai'
import type { BackendConfig } from '../config.js'
import type { WorkspaceEventBus } from '../services/eventBus.js'
import {
  selectMemoriesForTopicTurn,
  type MemoryClusterSummarizer
} from '../services/memoryService.js'
import { formatPlainPreview } from '../services/searchService.js'
import type { WorkspaceStore } from '../store.js'
import type {
  AgentProfile,
  AgentRunRecord,
  AgentRunSpan,
  AgentRunTrigger,
  DriveFile,
  MemoryCategory,
  MemoryItem,
  Message,
  MessageAttachment,
  MessageEntityMention,
  MessageToolCall,
  Project,
  SkillDefinition,
  Task,
  Topic,
  WorkspaceSettings
} from '../types.js'
import {
  resolveRuntimeModel,
  type ResolvedModelRuntime,
  type RuntimeModelOverride
} from './modelResolver.js'
import {
  buildWorkspaceTools,
  parseInlineEntityMentions,
  type DelegationWakeRequest
} from './tools.js'

export type ChatStreamEvent =
  | {
      type: 'run_start'
      runId: string
      agentId: string
      agentName: string
      modelId: string
      userMessage?: Message
    }
  | { type: 'thinking_delta'; runId: string; delta: string }
  | { type: 'text_delta'; runId: string; delta: string }
  | { type: 'tool_start'; runId: string; toolCall: MessageToolCall }
  | { type: 'tool_end'; runId: string; toolCall: MessageToolCall }
  | { type: 'message_done'; runId: string; message: Message; run: AgentRunRecord }
  | { type: 'error'; runId?: string; code: string; message: string }

export interface RunTopicTurnParams {
  ownerId: string
  topicId: string
  userContent: string
  attachments?: MessageAttachment[]
  mentions?: MessageEntityMention[]
  modelId?: string | null
  agentId?: string | null
  trigger?: AgentRunTrigger
  parentRunId?: string | null
  parentTopicId?: string | null
  delegationDepth?: number
  skipUserMessage?: boolean
  incrementUnreadOnReply?: boolean
  onStreamEvent?: (event: ChatStreamEvent) => void | Promise<void>
  abortSignal?: AbortSignal
}

export interface RunTopicTurnResult {
  run: AgentRunRecord
  userMessage?: Message
  assistantMessage: Message
}

interface ActiveRunHandle {
  ownerId: string
  agent: Agent
  abortController: AbortController
}

function emptyUsage(): Usage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: 0
    }
  }
}

function extractAssistantText(message: AssistantMessage): string {
  return message.content
    .filter((block): block is TextContent => block.type === 'text')
    .map((block) => block.text)
    .join('')
}

function safeRecord(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown> // Why: Narrowed plain object check for tool call argument serialization.
  }
  return {}
}

function summarizeToolResult(toolName: string, result: unknown, isError: boolean): string {
  if (result !== null && typeof result === 'object') {
    const rec = result as Record<string, unknown> // Why: Narrowed object check to read AgentToolResult.details.summary cleanly.
    const details = rec.details
    if (details !== null && typeof details === 'object') {
      const summary = (details as Record<string, unknown>).summary // Why: Checked non-null object before reading optional summary field.
      if (typeof summary === 'string' && summary.trim().length > 0) {
        return summary.trim()
      }
    }
    const content = rec.content
    if (Array.isArray(content) && content.length > 0) {
      const first = content[0]
      if (first !== null && typeof first === 'object') {
        const text = (first as Record<string, unknown>).text // Why: Checked non-null object before reading TextContent.text.
        if (typeof text === 'string' && text.trim().length > 0) {
          return text.trim().slice(0, 140)
        }
      }
    }
  }
  return isError ? `${toolName} 执行失败` : `${toolName} 执行完成`
}

function classifyToolSpanKind(toolName: string): AgentRunSpan['kind'] {
  if (toolName === 'dispatch_to_topic') {
    return 'delegation'
  }
  if (
    toolName === 'search_memories' ||
    toolName === 'save_memory' ||
    toolName === 'consolidate_memories'
  ) {
    return 'memory'
  }
  return 'tool'
}

export class PiRuntimeEngine {
  private readonly store: WorkspaceStore
  private readonly config: BackendConfig
  private readonly eventBus: WorkspaceEventBus
  private readonly modelOverride: RuntimeModelOverride | null
  private readonly activeRuns = new Map<string, ActiveRunHandle>()
  private readonly pendingDelegations = new Set<Promise<void>>()

  constructor(deps: {
    store: WorkspaceStore
    config: BackendConfig
    eventBus: WorkspaceEventBus
    modelOverride?: RuntimeModelOverride | null
  }) {
    this.store = deps.store
    this.config = deps.config
    this.eventBus = deps.eventBus
    this.modelOverride = deps.modelOverride ?? null
  }

  async resolveTurnContext(params: {
    ownerId: string
    topicId: string
    agentId?: string | null
    modelId?: string | null
    mentions?: readonly MessageEntityMention[]
  }): Promise<{
    workspace: WorkspaceSettings | null
    topic: Topic
    agent: AgentProfile
    runtime: ResolvedModelRuntime
  }> {
    const [workspace, topic, agents] = await Promise.all([
      this.store.get<WorkspaceSettings>('os_workspaces', params.ownerId, 'default'),
      this.store.get<Topic>('os_topics', params.ownerId, params.topicId),
      this.store.list<AgentProfile>('os_agents', params.ownerId)
    ])

    if (!topic) {
      throw new Error(`Topic "${params.topicId}" not found.`)
    }

    const mentionedAgentId = params.mentions?.find((m) => m.kind === 'agent')?.id
    const requestedAgentId = params.agentId || mentionedAgentId || topic.leadAgentId
    const agent =
      agents.find((a) => a.id === requestedAgentId) ??
      agents.find((a) => a.roleKind === 'chief') ??
      agents[0]

    if (!agent) {
      throw new Error('Workspace has no configured agents.')
    }

    const requestedModelId =
      params.modelId || agent.defaultModelId || workspace?.defaultModelId || null

    const runtime = await resolveRuntimeModel({
      store: this.store,
      config: this.config,
      ownerId: params.ownerId,
      requestedModelId,
      override: this.modelOverride
    })

    return { workspace, topic, agent, runtime }
  }

  abortRun(ownerId: string, runId: string): boolean {
    const handle = this.activeRuns.get(runId)
    if (!handle || handle.ownerId !== ownerId) {
      return false
    }
    handle.abortController.abort()
    handle.agent.abort()
    return true
  }

  async waitForPendingDelegations(): Promise<void> {
    while (this.pendingDelegations.size > 0) {
      await Promise.allSettled(Array.from(this.pendingDelegations))
    }
  }

  async runTopicTurn(params: RunTopicTurnParams): Promise<RunTopicTurnResult> {
    const parsedMentions = [
      ...(params.mentions ?? []),
      ...parseInlineEntityMentions(params.userContent)
    ]
    const dedupedMentions: MessageEntityMention[] = []
    const seenMentionKeys = new Set<string>()
    for (const m of parsedMentions) {
      const key = `${m.kind}:${m.id}`
      if (!seenMentionKeys.has(key)) {
        seenMentionKeys.add(key)
        dedupedMentions.push(m)
      }
    }

    const { topic, agent, runtime } = await this.resolveTurnContext({
      ownerId: params.ownerId,
      topicId: params.topicId,
      agentId: params.agentId,
      modelId: params.modelId,
      mentions: dedupedMentions
    })

    const nowIso = new Date().toISOString()
    const runId = `run-${randomUUID().slice(0, 10)}`
    const trigger: AgentRunTrigger = params.trigger ?? 'chat'
    const delegationDepth = params.delegationDepth ?? 0

    let userMessage: Message | undefined
    if (!params.skipUserMessage) {
      userMessage = {
        id: `msg-${randomUUID().slice(0, 8)}`,
        topicId: topic.id,
        role: 'user',
        authorType: 'human',
        authorId: params.ownerId,
        authorName: 'Workspace Owner',
        authorAvatar: 'ME',
        content: params.userContent,
        mentions: dedupedMentions,
        attachments: params.attachments ?? [],
        toolCalls: [],
        createdAt: nowIso
      }
      await this.store.put('os_messages', params.ownerId, userMessage)
      await this.store.put('os_topics', params.ownerId, {
        ...topic,
        lastMessageAt: nowIso,
        lastMessagePreview: formatPlainPreview(params.userContent),
        updatedAt: nowIso
      })
      this.eventBus.emit(params.ownerId, 'message:created', {
        topicId: topic.id,
        message: userMessage
      })
    }

    const emitStream = async (event: ChatStreamEvent): Promise<void> => {
      if (params.onStreamEvent) {
        await params.onStreamEvent(event)
      }
    }

    const startedAtMs = Date.now()
    const startedAtIso = new Date(startedAtMs).toISOString()
    const runRecord: AgentRunRecord = {
      id: runId,
      topicId: topic.id,
      agentId: agent.id,
      agentName: agent.name,
      parentRunId: params.parentRunId ?? null,
      parentTopicId: params.parentTopicId ?? null,
      trigger,
      status: 'running',
      modelId: runtime.model.id,
      startedAt: startedAtIso,
      finishedAt: null,
      durationMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      spans: [],
      error: null,
      createdAt: startedAtIso
    }
    await this.store.put('os_runs', params.ownerId, runRecord)
    this.eventBus.emit(params.ownerId, 'run:started', { run: runRecord })

    const runningAgent: AgentProfile = {
      ...agent,
      status: 'running',
      updatedAt: startedAtIso
    }
    await this.store.put('os_agents', params.ownerId, runningAgent)
    this.eventBus.emit(params.ownerId, 'agent:status', {
      agentId: agent.id,
      status: 'running',
      topicId: topic.id,
      runId
    })

    await emitStream({
      type: 'run_start',
      runId,
      agentId: agent.id,
      agentName: agent.name,
      modelId: runtime.model.id,
      userMessage
    })

    const [systemPrompt, priorHistory] = await Promise.all([
      this.buildSystemPrompt({
        ownerId: params.ownerId,
        agent,
        topic,
        mentions: dedupedMentions,
        attachments: params.attachments ?? []
      }),
      this.loadPriorMessages({
        ownerId: params.ownerId,
        topicId: topic.id,
        excludeMessageId: userMessage?.id,
        model: runtime.model
      })
    ])

    const queuedDelegations: DelegationWakeRequest[] = []
    const tools = buildWorkspaceTools({
      ownerId: params.ownerId,
      store: this.store,
      eventBus: this.eventBus,
      agent,
      topic,
      runId,
      delegationDepth,
      scheduleDelegation: (req) => {
        queuedDelegations.push(req)
      }
    })

    const streamFn: StreamFn = (model, context, options) =>
      runtime.models.streamSimple(model, context, options)

    const piAgent = new Agent({
      initialState: {
        systemPrompt,
        model: runtime.model,
        tools,
        messages: priorHistory
      },
      streamFn,
      sessionId: `${params.ownerId}:${topic.id}`
    })

    const abortController = new AbortController()
    this.activeRuns.set(runId, {
      ownerId: params.ownerId,
      agent: piAgent,
      abortController
    })

    const onExternalAbort = (): void => {
      abortController.abort()
      piAgent.abort()
    }
    if (params.abortSignal) {
      if (params.abortSignal.aborted) {
        onExternalAbort()
      } else {
        params.abortSignal.addEventListener('abort', onExternalAbort, { once: true })
      }
    }

    const toolCallsById = new Map<string, MessageToolCall>()
    const toolCallOrder: string[] = []
    const spans: AgentRunSpan[] = []
    const openToolSpans = new Map<string, { span: AgentRunSpan; startedMs: number }>()
    let activeLlmSpan: { span: AgentRunSpan; startedMs: number } | null = null
    let finalAssistantText = ''
    let streamedTextBuffer = ''
    let totalInputTokens = 0
    let totalOutputTokens = 0
    let totalTokens = 0
    let totalCostUsd = 0
    let finalStopReason: AssistantMessage['stopReason'] | null = null
    let finalErrorMessage: string | null = null

    const unsubscribe = piAgent.subscribe(async (event: AgentEvent) => {
      switch (event.type) {
        case 'turn_start': {
          const startedMs = Date.now()
          const llmSpan: AgentRunSpan = {
            id: `span-${randomUUID().slice(0, 8)}`,
            name: `LLM ${runtime.model.id}`,
            kind: 'llm',
            status: 'running',
            startedAt: new Date(startedMs).toISOString(),
            durationMs: 0
          }
          spans.push(llmSpan)
          activeLlmSpan = { span: llmSpan, startedMs }
          break
        }
        case 'message_update': {
          const sub = event.assistantMessageEvent
          if (sub.type === 'thinking_delta' && sub.delta) {
            await emitStream({ type: 'thinking_delta', runId, delta: sub.delta })
            this.eventBus.emit(params.ownerId, 'chat:thinking_delta', {
              topicId: topic.id,
              runId,
              delta: sub.delta
            })
          } else if (sub.type === 'text_delta' && sub.delta) {
            streamedTextBuffer += sub.delta
            await emitStream({ type: 'text_delta', runId, delta: sub.delta })
            this.eventBus.emit(params.ownerId, 'chat:text_delta', {
              topicId: topic.id,
              runId,
              delta: sub.delta
            })
          }
          break
        }
        case 'tool_execution_start': {
          const args = safeRecord(event.args)
          const startedMs = Date.now()
          const tc: MessageToolCall = {
            id: event.toolCallId,
            name: event.toolName,
            args,
            status: 'running',
            summary: `正在调用 ${event.toolName}...`
          }
          toolCallsById.set(event.toolCallId, tc)
          toolCallOrder.push(event.toolCallId)

          const toolSpan: AgentRunSpan = {
            id: `span-${randomUUID().slice(0, 8)}`,
            parentId: activeLlmSpan?.span.id ?? null,
            name: event.toolName,
            kind: classifyToolSpanKind(event.toolName),
            status: 'running',
            startedAt: new Date(startedMs).toISOString(),
            durationMs: 0,
            input: args
          }
          spans.push(toolSpan)
          openToolSpans.set(event.toolCallId, { span: toolSpan, startedMs })

          await emitStream({ type: 'tool_start', runId, toolCall: tc })
          this.eventBus.emit(params.ownerId, 'chat:tool_start', {
            topicId: topic.id,
            runId,
            toolCall: tc
          })
          break
        }
        case 'tool_execution_end': {
          const existing = toolCallsById.get(event.toolCallId)
          const openSpan = openToolSpans.get(event.toolCallId)
          const durationMs =
            event.durationMs ?? (openSpan ? Math.max(0, Date.now() - openSpan.startedMs) : 0)
          const summary = summarizeToolResult(event.toolName, event.result, event.isError)
          const finishedCall: MessageToolCall = {
            id: event.toolCallId,
            name: event.toolName,
            args: existing?.args ?? {},
            status: event.isError ? 'error' : 'success',
            summary,
            result: event.result,
            durationMs
          }
          toolCallsById.set(event.toolCallId, finishedCall)
          if (openSpan) {
            openSpan.span.status = event.isError ? 'error' : 'success'
            openSpan.span.durationMs = durationMs
            openSpan.span.output = summary
            if (event.isError) {
              openSpan.span.error = summary
            }
            openToolSpans.delete(event.toolCallId)
          }

          await emitStream({ type: 'tool_end', runId, toolCall: finishedCall })
          this.eventBus.emit(params.ownerId, 'chat:tool_end', {
            topicId: topic.id,
            runId,
            toolCall: finishedCall
          })
          break
        }
        case 'turn_end': {
          const msg = event.message
          if (msg.role === 'assistant') {
            const turnText = extractAssistantText(msg)
            if (turnText.trim().length > 0) {
              finalAssistantText = turnText
            }
            totalInputTokens += msg.usage.input
            totalOutputTokens += msg.usage.output
            totalTokens += msg.usage.totalTokens
            totalCostUsd += msg.usage.cost.total
            finalStopReason = msg.stopReason
            if (msg.errorMessage) {
              finalErrorMessage = msg.errorMessage
            }
            if (activeLlmSpan) {
              activeLlmSpan.span.status =
                msg.stopReason === 'error' || msg.stopReason === 'aborted' ? 'error' : 'success'
              activeLlmSpan.span.durationMs = Math.max(0, Date.now() - activeLlmSpan.startedMs)
              activeLlmSpan.span.tokens = msg.usage.totalTokens
              if (msg.errorMessage) {
                activeLlmSpan.span.error = msg.errorMessage
              }
              activeLlmSpan = null
            }
          }
          break
        }
        default:
          break
      }
    })

    try {
      await piAgent.prompt(params.userContent)
      await piAgent.waitForIdle()
    } catch (err) {
      finalErrorMessage = err instanceof Error ? err.message : 'Agent runtime execution error.'
    } finally {
      unsubscribe()
      this.activeRuns.delete(runId)
      if (params.abortSignal) {
        params.abortSignal.removeEventListener('abort', onExternalAbort)
      }
    }

    const finishedAtMs = Date.now()
    const finishedAtIso = new Date(finishedAtMs).toISOString()
    const durationMs = Math.max(1, finishedAtMs - startedAtMs)
    const wasAborted = abortController.signal.aborted || finalStopReason === 'aborted'
    const hasError = !wasAborted && (finalStopReason === 'error' || Boolean(finalErrorMessage))

    const resolvedContent =
      finalAssistantText.trim() ||
      streamedTextBuffer.trim() ||
      (wasAborted
        ? '本轮生成已由用户主动中止。'
        : hasError
          ? `模型调用失败：${finalErrorMessage ?? '未知错误'}`
          : '已完成相关工具调用与状态更新。')

    const orderedToolCalls = toolCallOrder
      .map((id) => toolCallsById.get(id))
      .filter((tc): tc is MessageToolCall => Boolean(tc))

    const assistantMessage: Message = {
      id: `msg-${randomUUID().slice(0, 8)}`,
      topicId: topic.id,
      role: 'assistant',
      authorType: 'agent',
      authorId: agent.id,
      authorName: agent.name,
      authorAvatar: agent.avatar,
      content: resolvedContent,
      mentions: parseInlineEntityMentions(resolvedContent),
      attachments: [],
      toolCalls: orderedToolCalls,
      runId,
      durationMs,
      modelId: runtime.model.id,
      usage: {
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        totalTokens,
        costUsd: Number(totalCostUsd.toFixed(6))
      },
      delegatedFromTopicId: params.parentTopicId ?? undefined,
      createdAt: finishedAtIso
    }

    const finalRun: AgentRunRecord = {
      ...runRecord,
      status: wasAborted ? 'aborted' : hasError ? 'error' : 'success',
      finishedAt: finishedAtIso,
      durationMs,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      totalTokens,
      costUsd: Number(totalCostUsd.toFixed(6)),
      spans,
      error: finalErrorMessage
    }

    const latestTopic =
      (await this.store.get<Topic>('os_topics', params.ownerId, topic.id)) ?? topic
    const updatedTopic: Topic = {
      ...latestTopic,
      unreadCount: params.incrementUnreadOnReply
        ? latestTopic.unreadCount + 1
        : latestTopic.unreadCount,
      lastMessageAt: finishedAtIso,
      lastMessagePreview: formatPlainPreview(resolvedContent),
      updatedAt: finishedAtIso
    }

    const idleAgent: AgentProfile = {
      ...agent,
      status: 'idle',
      updatedAt: finishedAtIso
    }

    await Promise.all([
      this.store.put('os_messages', params.ownerId, assistantMessage),
      this.store.put('os_runs', params.ownerId, finalRun),
      this.store.put('os_topics', params.ownerId, updatedTopic),
      this.store.put('os_agents', params.ownerId, idleAgent)
    ])

    this.eventBus.emit(params.ownerId, 'message:created', {
      topicId: topic.id,
      message: assistantMessage
    })
    this.eventBus.emit(params.ownerId, 'topic:updated', { topic: updatedTopic })
    this.eventBus.emit(params.ownerId, 'agent:status', {
      agentId: agent.id,
      status: 'idle',
      topicId: topic.id,
      runId
    })
    this.eventBus.emit(params.ownerId, 'run:finished', { run: finalRun })

    if (hasError) {
      await emitStream({
        type: 'error',
        runId,
        code: 'MODEL_ERROR',
        message: finalErrorMessage ?? 'Model execution error'
      })
    }
    await emitStream({
      type: 'message_done',
      runId,
      message: assistantMessage,
      run: finalRun
    })

    // Trigger any queued cross-topic delegations asynchronously (depth <= 2).
    for (const req of queuedDelegations) {
      const childJob = this.runDelegatedTurn({
        ownerId: params.ownerId,
        request: req,
        parentRunId: runId,
        depth: delegationDepth + 1
      }).catch(() => {
        // Why: Background delegation errors are already recorded on child AgentRunRecord and SSE bus; prevent unhandled rejection crashes.
      })
      this.pendingDelegations.add(childJob)
      void childJob.finally(() => {
        this.pendingDelegations.delete(childJob)
      })
    }

    return {
      run: finalRun,
      userMessage,
      assistantMessage
    }
  }

  async runDelegatedTurn(params: {
    ownerId: string
    request: DelegationWakeRequest
    parentRunId: string
    depth: number
  }): Promise<void> {
    if (params.depth > 2) {
      return
    }

    const { ownerId, request } = params
    let linkedTask: Task | null = null
    if (request.taskId) {
      linkedTask = await this.store.get<Task>('os_tasks', ownerId, request.taskId)
      if (linkedTask && linkedTask.status === 'todo') {
        const nowIso = new Date().toISOString()
        linkedTask = {
          ...linkedTask,
          status: 'in_progress',
          assigneeAgentId: request.targetAgentId,
          updatedAt: nowIso
        }
        await this.store.put('os_tasks', ownerId, linkedTask)
        this.eventBus.emit(ownerId, 'task:updated', { task: linkedTask })
      }
    }

    const taskHint = linkedTask
      ? `\n关联任务：[[task:${linkedTask.id}|${linkedTask.code}]]（${linkedTask.title}），完成后请将其状态更新为 pending_review 等待人工验收。`
      : ''

    const promptText = [
      `你收到了来自话题 [[topic:${request.sourceTopicId}|来源话题]] 的跨话题派发任务：`,
      request.delegationMessage,
      taskHint,
      '请在本话题中直接推进执行、调用所需工具，并汇报结果摘要。'
    ].join('\n')

    const result = await this.runTopicTurn({
      ownerId,
      topicId: request.targetTopicId,
      userContent: promptText,
      agentId: request.targetAgentId,
      trigger: 'delegation',
      parentRunId: params.parentRunId,
      parentTopicId: request.sourceTopicId,
      delegationDepth: params.depth,
      skipUserMessage: true,
      incrementUnreadOnReply: true
    })

    if (linkedTask && result.run.status === 'success') {
      const latest = await this.store.get<Task>('os_tasks', ownerId, linkedTask.id)
      if (latest && latest.status === 'in_progress') {
        const nowIso = new Date().toISOString()
        const submitted: Task = {
          ...latest,
          status: 'pending_review',
          runId: result.run.id,
          updatedAt: nowIso
        }
        await this.store.put('os_tasks', ownerId, submitted)
        this.eventBus.emit(ownerId, 'task:updated', { task: submitted })
      }
    }
  }

  async createLlmMemorySummarizer(ownerId: string): Promise<MemoryClusterSummarizer | undefined> {
    let runtime: ResolvedModelRuntime
    try {
      runtime = await resolveRuntimeModel({
        store: this.store,
        config: this.config,
        ownerId,
        override: this.modelOverride
      })
    } catch {
      // Why: Deterministic maintenance consolidation remains available when no LLM API key is configured yet.
      return undefined
    }

    return async (cluster: readonly MemoryItem[]) => {
      const serialized = cluster
        .map((m, idx) => `[${idx + 1}] (${m.scope}/${m.category}) ${m.title}\n${m.content}`)
        .join('\n\n')

      const response = await runtime.models.completeSimple(
        runtime.model,
        {
          systemPrompt:
            'You compact redundant workspace memory entries into one concise, high-signal Simplified Chinese JSON object {"title": "...", "content": "...", "category": "fact|preference|decision|progress|instruction"}. Return ONLY valid JSON.',
          messages: [
            {
              role: 'user',
              content: `Merge these overlapping memories without losing key facts or rules:\n\n${serialized}`,
              timestamp: Date.now()
            }
          ]
        },
        { maxTokens: 512, timeoutMs: 20_000 }
      )

      if (response.stopReason === 'error') {
        return null
      }
      const raw = extractAssistantText(response).trim()
      const jsonMatch = /\{[\s\S]*\}/.exec(raw)
      if (!jsonMatch) {
        return null
      }
      try {
        const parsed: unknown = JSON.parse(jsonMatch[0])
        if (parsed !== null && typeof parsed === 'object') {
          const obj = parsed as Record<string, unknown> // Why: Checked parsed JSON is a non-null object before extracting fields.
          const title = typeof obj.title === 'string' ? obj.title.trim() : ''
          const content = typeof obj.content === 'string' ? obj.content.trim() : ''
          const validCategories = new Set<MemoryCategory>([
            'fact',
            'preference',
            'decision',
            'progress',
            'instruction'
          ])
          const category =
            typeof obj.category === 'string' && validCategories.has(obj.category as MemoryCategory) // Why: Checked membership against closed validCategories set.
              ? (obj.category as MemoryCategory)
              : undefined
          if (title && content) {
            return { title, content, category }
          }
        }
      } catch {
        // Why: Ignore malformed model JSON and let consolidateAgentMemories fall back to deterministic merge.
      }
      return null
    }
  }

  private async buildSystemPrompt(params: {
    ownerId: string
    agent: AgentProfile
    topic: Topic
    mentions: readonly MessageEntityMention[]
    attachments: readonly MessageAttachment[]
  }): Promise<string> {
    const [allMemories, allSkills, allProjects, allFiles, allTasks, allTopics] = await Promise.all([
      this.store.list<MemoryItem>('os_memories', params.ownerId),
      this.store.list<SkillDefinition>('os_skills', params.ownerId),
      this.store.list<Project>('os_projects', params.ownerId),
      this.store.list<DriveFile>('os_drive_files', params.ownerId),
      this.store.list<Task>('os_tasks', params.ownerId),
      this.store.list<Topic>('os_topics', params.ownerId)
    ])

    const activeMemories = selectMemoriesForTopicTurn(params.agent, params.topic.id, allMemories)
    const activeSkills = allSkills.filter(
      (s) =>
        s.enabled &&
        (params.agent.enabledSkillIds.includes(s.id) || s.agentIds.includes(params.agent.id))
    )
    const currentProject = params.topic.projectId
      ? (allProjects.find((p) => p.id === params.topic.projectId) ?? null)
      : null

    const sections: string[] = [
      `# Role: ${params.agent.displayName} (${params.agent.title})`,
      params.agent.systemPrompt,
      `# Active Context\n- Topic: #${params.topic.title} (id=${params.topic.id})\n- Project: ${currentProject ? `${currentProject.name} (id=${currentProject.id})` : 'Workspace Global'}\n- Citation syntax: use [[doc:fileId|docNumber]], [[topic:topicId|title]], [[agent:agentId|name]], [[task:taskId|code]], [[project:projectId|name]] when referencing entities.`
    ]

    if (activeMemories.length > 0) {
      const memoryLines = activeMemories.map((m) => {
        const scopeTag = m.projectId ? `${m.scope}:${m.projectId}` : m.scope
        return `- [${scopeTag}/${m.category}] ${m.title}: ${m.content.replace(/\s+/g, ' ')}`
      })
      sections.push(
        `# Tiered Active Memories (${activeMemories.length} items)\n${memoryLines.join('\n')}`
      )
    }

    if (activeSkills.length > 0) {
      const skillLines = activeSkills.map(
        (s) => `## Skill: ${s.name} (${s.slug})\n${s.instructions}`
      )
      sections.push(`# Enabled Skills\n${skillLines.join('\n\n')}`)
    }

    // Resolve explicitly mentioned documents, tasks, topics, and attachments.
    const resolvedNotes: string[] = []
    const docIds = new Set<string>([
      ...params.attachments.map((a) => a.fileId),
      ...params.mentions.filter((m) => m.kind === 'doc').map((m) => m.id)
    ])
    for (const docId of docIds) {
      const file = allFiles.find((f) => f.id === docId || String(f.docNumber) === docId)
      if (file) {
        const excerpt = (file.content ?? '').slice(0, 3500)
        resolvedNotes.push(
          `### Referenced Drive Doc #${file.docNumber} (${file.name}, id=${file.id})\n${excerpt}`
        )
      }
    }

    for (const mention of params.mentions) {
      if (mention.kind === 'task') {
        const task = allTasks.find((t) => t.id === mention.id || t.code === mention.id)
        if (task) {
          resolvedNotes.push(
            `### Referenced Task ${task.code} (${task.title}, status=${task.status}, priority=${task.priority})\n${task.description}`
          )
        }
      } else if (mention.kind === 'topic') {
        const refTopic = allTopics.find((t) => t.id === mention.id)
        if (refTopic) {
          resolvedNotes.push(
            `### Referenced Topic #${refTopic.title} (id=${refTopic.id}, leadAgent=${refTopic.leadAgentId})\nLast preview: ${refTopic.lastMessagePreview}`
          )
        }
      }
    }

    if (resolvedNotes.length > 0) {
      sections.push(`# Referenced Entities\n${resolvedNotes.join('\n\n')}`)
    }

    return sections.join('\n\n')
  }

  private async loadPriorMessages(params: {
    ownerId: string
    topicId: string
    excludeMessageId?: string
    model: Model<Api>
  }): Promise<AgentMessage[]> {
    const all = await this.store.list<Message>('os_messages', params.ownerId)
    const topicMessages = all
      .filter((m) => m.topicId === params.topicId && m.id !== params.excludeMessageId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-16)

    const history: AgentMessage[] = []
    for (const msg of topicMessages) {
      const timestamp = Date.parse(msg.createdAt) || Date.now()
      if (msg.role === 'user' || msg.role === 'system') {
        const userMsg: UserMessage = {
          role: 'user',
          content: msg.role === 'system' ? `[System Note] ${msg.content}` : msg.content,
          timestamp
        }
        history.push(userMsg)
      } else if (msg.role === 'assistant') {
        const assistantMsg: AssistantMessage = {
          role: 'assistant',
          content: [{ type: 'text', text: msg.content }],
          api: params.model.api,
          provider: params.model.provider,
          model: params.model.id,
          usage: emptyUsage(),
          stopReason: 'stop',
          timestamp
        }
        history.push(assistantMsg)
      }
    }
    return history
  }
}
