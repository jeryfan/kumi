// Tests for White-Box Tiered Memory capacity metering, Chief cross-project overload detection, TTL cleanup, and scope-preserving consolidation.

import { describe, expect, it } from 'vitest'
import { ensureWorkspaceSeeded } from '../seed.js'
import { WorkspaceEventBus } from '../services/eventBus.js'
import {
  cleanExpiredMemories,
  computeMemoryCapacityReport,
  consolidateAgentMemories,
  estimateMemoryTokens
} from '../services/memoryService.js'
import { InMemoryWorkspaceStore } from '../store.js'
import type { MemoryItem } from '../types.js'

describe('memoryService capacity metering and governance', () => {
  it('accurately counts team + ALL active projects + own agent memory for Chief and detects >80% overload', async () => {
    const store = new InMemoryWorkspaceStore()
    const ownerId = 'guest_mem_test_1'
    const now = new Date('2026-12-24T12:00:00.000Z')
    await ensureWorkspaceSeeded(store, ownerId, now)

    const report = await computeMemoryCapacityReport(store, ownerId, now)
    const chief = report.agents.find((a) => a.agentId === 'agent-chief')
    const seniorDev = report.agents.find((a) => a.agentId === 'agent-senior-dev')

    expect(chief).toBeDefined()
    expect(seniorDev).toBeDefined()

    // Chief MUST load memories across ALL active projects (7 distinct projects in seed!), NOT just max single project!
    expect(chief?.loadedProjectCount).toBeGreaterThanOrEqual(6)
    expect(chief?.projectTokens).toBeGreaterThan(2000)
    expect(chief?.totalActiveTokens).toBeGreaterThan(chief?.budgetTokens ?? 4000)
    expect(chief?.utilizationPct).toBeGreaterThan(100)
    expect(chief?.overloaded).toBe(true)
    expect(report.overloadedAgents.some((a) => a.agentId === 'agent-chief')).toBe(true)

    // Specialist only loads its own assigned projectIds (NOT all 7 projects)
    expect(seniorDev?.loadedProjectCount).toBeLessThan(chief?.loadedProjectCount ?? 0)
    expect(seniorDev?.totalActiveTokens).toBeLessThan(chief?.totalActiveTokens ?? 0)
    expect(seniorDev?.redundantCount).toBeGreaterThanOrEqual(1)

    // Seed has 2 expired TTL memories and 1 expiring soon
    expect(report.expiredMemories).toBe(2)
    expect(report.expiringSoonMemories).toBe(1)
  })

  it('cleanExpiredMemories deletes expired TTL items and reclaims tokens without deleting active memories', async () => {
    const store = new InMemoryWorkspaceStore()
    const eventBus = new WorkspaceEventBus()
    const ownerId = 'guest_mem_test_2'
    const now = new Date('2026-12-24T12:00:00.000Z')
    await ensureWorkspaceSeeded(store, ownerId, now)

    const before = await store.list<MemoryItem>('os_memories', ownerId)
    const cleaned = await cleanExpiredMemories(store, eventBus, ownerId, now)

    expect(cleaned.deletedCount).toBe(2)
    expect(cleaned.deletedIds).toContain('mem-ttl-expired-1')
    expect(cleaned.deletedIds).toContain('mem-ttl-expired-2')
    expect(cleaned.reclaimedTokens).toBeGreaterThan(0)
    expect(cleaned.report.expiredMemories).toBe(0)
    expect(cleaned.report.expiringSoonMemories).toBe(1)

    const after = await store.list<MemoryItem>('os_memories', ownerId)
    expect(after.length).toBe(before.length - 2)
  })

  it('consolidateAgentMemories merges duplicates while strictly preserving projectId and never flattening across projects', async () => {
    const store = new InMemoryWorkspaceStore()
    const eventBus = new WorkspaceEventBus()
    const ownerId = 'guest_mem_test_3'
    const now = new Date('2026-12-24T12:00:00.000Z')
    await ensureWorkspaceSeeded(store, ownerId, now)

    // Add a duplicate project-scoped memory specifically in proj-dokobot
    const dupDokobotTitle = 'Dokobot 内核：白盒分层记忆与 80% 自动整合设计约束（重复副本）'
    const dupDokobotContent =
      'Dokobot 记忆分为 team、project、agent、topic 四个层级。大总管 Chief 必须累加 team + 全量活跃 project 记忆 + 自身 agent 记忆，严禁按单项目漏算。整合时严格保留 projectId。'
    await store.put<MemoryItem>('os_memories', ownerId, {
      id: 'mem-proj-dokobot-dup',
      scope: 'project',
      projectId: 'proj-dokobot',
      agentId: null,
      topicId: 'topic-memory-opt',
      title: dupDokobotTitle,
      content: dupDokobotContent,
      category: 'decision',
      tokens: estimateMemoryTokens(dupDokobotTitle, dupDokobotContent),
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-chief',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    })

    const result = await consolidateAgentMemories(store, eventBus, ownerId, {
      mode: 'deterministic',
      now
    })

    expect(result.expiredDeletedIds.length).toBe(2)
    expect(result.consolidatedGroups).toBeGreaterThanOrEqual(2)
    expect(result.reclaimedTokens).toBeGreaterThan(0)

    const remaining = await store.list<MemoryItem>('os_memories', ownerId)

    // Every project-scoped memory MUST retain a non-null projectId!
    const projectMemories = remaining.filter((m) => m.scope === 'project')
    expect(projectMemories.length).toBeGreaterThanOrEqual(5)
    for (const pm of projectMemories) {
      expect(pm.projectId).toBeTruthy()
    }

    // Consolidated Dokobot memory preserved projectId='proj-dokobot' and recorded consolidatedFromIds!
    const dokobotConsolidated = projectMemories.find(
      (m) => m.projectId === 'proj-dokobot' && m.consolidatedFromIds.length >= 2
    )
    expect(dokobotConsolidated).toBeDefined()
    expect(dokobotConsolidated?.consolidatedFromIds).toContain('mem-proj-dokobot')
    expect(dokobotConsolidated?.consolidatedFromIds).toContain('mem-proj-dokobot-dup')

    // Senior Developer's 2 duplicate agent memories were consolidated into 1 preserving agentId!
    const devAgentMemories = remaining.filter(
      (m) => m.scope === 'agent' && m.agentId === 'agent-senior-dev'
    )
    expect(devAgentMemories.length).toBe(1)
    expect(devAgentMemories[0]?.consolidatedFromIds).toContain('mem-agent-dev-dup-1')
    expect(devAgentMemories[0]?.consolidatedFromIds).toContain('mem-agent-dev-dup-2')

    // Chief's private memory stayed agent-scoped and was NOT promoted to team!
    const chiefPrivate = remaining.find((m) => m.id === 'mem-agent-chief-private')
    expect(chiefPrivate?.scope).toBe('agent')
    expect(chiefPrivate?.agentId).toBe('agent-chief')

    // Chief utilization brought below 80% threshold after consolidation!
    const chiefAfter = result.report.agents.find((a) => a.agentId === 'agent-chief')
    expect(chiefAfter?.overloaded).toBe(false)
    expect(chiefAfter?.utilizationPct).toBeLessThan(80)
  })
})
