// End-to-end integration test exercising real @earendil-works/pi-agent-core Agent + @earendil-works/pi-ai fauxProvider tool execution, cross-topic delegation, Drive writes, memory writes, and span tracing.

import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxToolCall
} from '@earendil-works/pi-ai'
import { describe, expect, it } from 'vitest'
import type { BackendConfig } from '../config.js'
import { PiRuntimeEngine, type ChatStreamEvent } from '../runtime/piEngine.js'
import { ensureWorkspaceSeeded } from '../seed.js'
import { WorkspaceEventBus } from '../services/eventBus.js'
import { InMemoryWorkspaceStore } from '../store.js'
import type { AgentRunRecord, DriveFile, MemoryItem, Message, Task, Topic } from '../types.js'

function makeTestConfig(): BackendConfig {
  return {
    port: 8080,
    projectId: 'test-project',
    firestoreDatabaseId: 'kumi-studio-db',
    staticDir: '/tmp/nonexistent-static',
    isCloudRun: false,
    storeMode: 'memory',
    encryptionSecret: 'integration-test-secret',
    schedulerEnabled: false
  }
}

describe('PiRuntimeEngine real pi-agent-core + pi-ai integration', () => {
  it('executes create_task, write_drive_file, save_memory, and async cross-topic dispatch_to_topic end to end', async () => {
    const store = new InMemoryWorkspaceStore()
    const eventBus = new WorkspaceEventBus()
    const ownerId = 'guest_pi_integration'
    await ensureWorkspaceSeeded(store, ownerId)

    const beforeDevTopic = await store.get<Topic>('os_topics', ownerId, 'topic-dev')
    const initialDevUnread = beforeDevTopic?.unreadCount ?? 0

    // Configure official @earendil-works/pi-ai fauxProvider driving deterministic tool calls!
    const faux = fauxProvider({
      provider: 'faux-kumi',
      models: [{ id: 'faux-kumi-model', name: 'Faux Kumi Test Model' }],
      tokensPerSecond: 100_000
    })
    const models = createModels()
    models.setProvider(faux.provider)

    let createdTaskId = ''
    let turnStep = 0

    faux.setResponses([
      // Step 1: Chief calls create_task, write_drive_file, and save_memory in parallel/batch
      () => {
        turnStep += 1
        return fauxAssistantMessage([
          fauxToolCall('create_task', {
            title: '落地白盒记忆 TTL 自动清理器',
            description: '每日定时扫描过期记忆并输出回收报告',
            priority: 'high',
            projectId: 'proj-dokobot',
            topicId: 'topic-dev',
            assigneeAgentId: 'agent-senior-dev',
            tags: ['memory', 'ttl']
          }),
          fauxToolCall('write_drive_file', {
            name: 'TTL 自动清理设计方案.md',
            content: '# TTL 自动清理设计方案\n\n采用每日定时清理与 80% 预警联动机制。',
            folderPath: '/架构规范',
            projectId: 'proj-dokobot'
          }),
          fauxToolCall('save_memory', {
            scope: 'project',
            projectId: 'proj-dokobot',
            title: 'TTL 自动清理上线决议',
            content: '已批准每日自动清理过期 progress 记忆并记录回收 Token 指标。',
            category: 'decision'
          })
        ])
      },
      // Step 2: Chief inspects created task ID from tool results and calls dispatch_to_topic to wake Senior Developer
      (context) => {
        turnStep += 1
        const transcriptJson = JSON.stringify(context.messages)
        const match = /task-[a-f0-9]{8}/.exec(transcriptJson)
        createdTaskId = match ? match[0] : ''
        return fauxAssistantMessage([
          fauxToolCall('dispatch_to_topic', {
            targetTopicId: 'topic-dev',
            targetAgentId: 'agent-senior-dev',
            message: `请依据新文档 #3472 推进任务 ${createdTaskId} 实施。`,
            ...(createdTaskId ? { taskId: createdTaskId } : {}),
            wakeTargetAgent: true
          })
        ])
      },
      // Step 3: Chief finishes parent turn in #记忆优化
      () => {
        turnStep += 1
        return fauxAssistantMessage([
          fauxText(
            `已完成全部编排：新建云盘文档 [[doc:doc-3472|3472]]，沉淀项目决策记忆，并派发 [[agent:agent-senior-dev|Senior Developer]] 到 [[topic:topic-dev|功能开发]] 落地实现。`
          )
        ])
      },
      // Step 4: Delegated child turn — Senior Developer wakes up in #功能开发 and reads #3472
      () => {
        turnStep += 1
        return fauxAssistantMessage([fauxToolCall('read_drive_file', { docNumber: 3472 })])
      },
      // Step 5: Senior Developer posts completion summary in #功能开发 (task auto-moves to pending_review)
      () => {
        turnStep += 1
        return fauxAssistantMessage([
          fauxText(
            '已阅读 [[doc:doc-3472|3472]] 并完成 TTL 自动清理器开发与单测验证，任务已提交 pending_review 等待人类审批。'
          )
        ])
      }
    ])

    const engine = new PiRuntimeEngine({
      store,
      config: makeTestConfig(),
      eventBus,
      modelOverride: {
        models,
        model: faux.getModel(),
        providerName: 'Faux Kumi'
      }
    })

    const streamedEvents: ChatStreamEvent[] = []
    const result = await engine.runTopicTurn({
      ownerId,
      topicId: 'topic-memory-opt',
      userContent:
        '请拆解 TTL 自动清理任务、写入方案文档、记录决议，并派发给 Senior Developer 在功能开发话题执行。',
      onStreamEvent: (ev) => {
        streamedEvents.push(ev)
      }
    })

    // Wait for async child delegation turn to settle cleanly
    await engine.waitForPendingDelegations()

    // 1. Verify parent turn streaming & tool execution
    expect(turnStep).toBe(5)
    expect(result.run.status).toBe('success')
    expect(result.assistantMessage.content).toContain('[[doc:doc-3472|3472]]')
    expect(result.assistantMessage.toolCalls.map((tc) => tc.name)).toEqual([
      'create_task',
      'write_drive_file',
      'save_memory',
      'dispatch_to_topic'
    ])
    expect(result.assistantMessage.toolCalls.every((tc) => tc.status === 'success')).toBe(true)

    const eventTypes = new Set(streamedEvents.map((e) => e.type))
    expect(eventTypes.has('run_start')).toBe(true)
    expect(eventTypes.has('tool_start')).toBe(true)
    expect(eventTypes.has('tool_end')).toBe(true)
    expect(eventTypes.has('text_delta')).toBe(true)
    expect(eventTypes.has('message_done')).toBe(true)

    // 2. Verify task created on Kanban board AND progressed todo -> in_progress -> pending_review by delegated specialist!
    expect(createdTaskId).toMatch(/^task-/)
    const createdTask = await store.get<Task>('os_tasks', ownerId, createdTaskId)
    expect(createdTask).not.toBeNull()
    expect(createdTask?.title).toBe('落地白盒记忆 TTL 自动清理器')
    expect(createdTask?.status).toBe('pending_review')
    expect(createdTask?.code).toMatch(/^T-\d+$/)

    // 3. Verify numbered Cloud Drive file #3472 was created
    const createdDoc = await store.get<DriveFile>('os_drive_files', ownerId, 'doc-3472')
    expect(createdDoc).not.toBeNull()
    expect(createdDoc?.docNumber).toBe(3472)
    expect(createdDoc?.name).toBe('TTL 自动清理设计方案.md')

    // 4. Verify memory item was saved with token metering
    const memories = await store.list<MemoryItem>('os_memories', ownerId)
    const savedMem = memories.find((m) => m.title === 'TTL 自动清理上线决议')
    expect(savedMem).toBeDefined()
    expect(savedMem?.scope).toBe('project')
    expect(savedMem?.projectId).toBe('proj-dokobot')
    expect(savedMem?.tokens).toBeGreaterThan(0)

    // 5. Verify cross-topic delegation posted messages & incremented #功能开发 unreadCount
    const afterDevTopic = await store.get<Topic>('os_topics', ownerId, 'topic-dev')
    expect(afterDevTopic?.unreadCount).toBe(initialDevUnread + 2) // 1 delegation system note + 1 specialist reply

    const allMessages = await store.list<Message>('os_messages', ownerId)
    const devMessages = allMessages.filter((m) => m.topicId === 'topic-dev')
    expect(devMessages.some((m) => m.delegatedFromTopicId === 'topic-memory-opt')).toBe(true)
    expect(
      devMessages.some(
        (m) =>
          m.authorId === 'agent-senior-dev' && m.content.includes('已阅读 [[doc:doc-3472|3472]]')
      )
    ).toBe(true)

    // 6. Verify parent & child AgentRunRecord traces with spans
    const runs = await store.list<AgentRunRecord>('os_runs', ownerId)
    expect(runs.length).toBe(2)
    const parentRun = runs.find((r) => r.id === result.run.id)
    const childRun = runs.find((r) => r.parentRunId === result.run.id)

    expect(parentRun).toBeDefined()
    expect(parentRun?.spans.some((s) => s.kind === 'llm')).toBe(true)
    expect(parentRun?.spans.some((s) => s.kind === 'delegation')).toBe(true)
    expect(parentRun?.spans.some((s) => s.kind === 'memory')).toBe(true)

    expect(childRun).toBeDefined()
    expect(childRun?.trigger).toBe('delegation')
    expect(childRun?.agentId).toBe('agent-senior-dev')
    expect(childRun?.topicId).toBe('topic-dev')
    expect(childRun?.status).toBe('success')
    expect(childRun?.spans.some((s) => s.name === 'read_drive_file')).toBe(true)
  })
})
