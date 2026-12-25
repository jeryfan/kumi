// White-box tiered memory metering, TTL expiration cleanup, and scope-preserving consolidation engine.

import { randomUUID } from 'node:crypto'
import type { WorkspaceStore } from '../store.js'
import type {
  AgentMemoryMetrics,
  AgentProfile,
  MemoryCapacityReport,
  MemoryCategory,
  MemoryItem,
  WorkspaceSettings
} from '../types.js'
import type { WorkspaceEventBus } from './eventBus.js'

const EXPIRING_SOON_WINDOW_MS = 48 * 60 * 60 * 1000

export function estimateTokens(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) {
    return 0
  }
  let cjkCount = 0
  let otherCount = 0
  for (const ch of trimmed) {
    const code = ch.codePointAt(0) ?? 0
    const isCjk =
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    if (isCjk) {
      cjkCount += 1
    } else {
      otherCount += 1
    }
  }
  return Math.max(1, Math.ceil(cjkCount * 1.2 + otherCount / 3.8))
}

export function estimateMemoryTokens(title: string, content: string): number {
  return estimateTokens(`${title}\n${content}`)
}

export function isMemoryExpired(item: MemoryItem, nowMs: number = Date.now()): boolean {
  if (!item.expiresAt) {
    return false
  }
  const parsed = Date.parse(item.expiresAt)
  return Number.isFinite(parsed) && parsed <= nowMs
}

export function isMemoryExpiringSoon(
  item: MemoryItem,
  nowMs: number = Date.now(),
  windowMs: number = EXPIRING_SOON_WINDOW_MS
): boolean {
  if (!item.expiresAt) {
    return false
  }
  const parsed = Date.parse(item.expiresAt)
  if (!Number.isFinite(parsed) || parsed <= nowMs) {
    return false
  }
  return parsed - nowMs <= windowMs
}

function normalizeForSimilarity(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function tokenizeBigrams(text: string): Set<string> {
  const normalized = normalizeForSimilarity(text).replace(/\s+/g, '')
  const tokens = new Set<string>()
  if (normalized.length <= 2) {
    if (normalized.length > 0) {
      tokens.add(normalized)
    }
    return tokens
  }
  for (let i = 0; i < normalized.length - 1; i += 1) {
    tokens.add(normalized.slice(i, i + 2))
  }
  return tokens
}

export function computeTextSimilarity(a: string, b: string): number {
  const setA = tokenizeBigrams(a)
  const setB = tokenizeBigrams(b)
  if (setA.size === 0 || setB.size === 0) {
    return 0
  }
  let intersection = 0
  for (const gram of setA) {
    if (setB.has(gram)) {
      intersection += 1
    }
  }
  const union = setA.size + setB.size - intersection
  const jaccard = union === 0 ? 0 : intersection / union
  const minSize = Math.min(setA.size, setB.size)
  const overlap = minSize >= 10 ? intersection / minSize : 0
  return Math.max(jaccard, overlap * 0.78)
}

export function doesAgentLoadMemory(agent: AgentProfile, item: MemoryItem): boolean {
  if (item.scope === 'team') {
    return true
  }
  if (item.scope === 'project') {
    if (agent.roleKind === 'chief') {
      return true
    }
    return Boolean(item.projectId && agent.projectIds.includes(item.projectId))
  }
  if (item.scope === 'agent') {
    return item.agentId === agent.id
  }
  return false
}

export function selectActiveMemoriesForAgent(
  agent: AgentProfile,
  allMemories: readonly MemoryItem[],
  nowMs: number = Date.now()
): MemoryItem[] {
  return allMemories.filter(
    (item) => !isMemoryExpired(item, nowMs) && doesAgentLoadMemory(agent, item)
  )
}

export function selectMemoriesForTopicTurn(
  agent: AgentProfile,
  topicId: string,
  allMemories: readonly MemoryItem[],
  nowMs: number = Date.now()
): MemoryItem[] {
  return allMemories.filter((item) => {
    if (isMemoryExpired(item, nowMs)) {
      return false
    }
    if (item.scope === 'topic') {
      return item.topicId === topicId
    }
    return doesAgentLoadMemory(agent, item)
  })
}

function memoryScopeKey(item: MemoryItem): string {
  return `${item.scope}::${item.projectId ?? ''}::${item.agentId ?? ''}::${item.topicId ?? ''}`
}

function findRedundantClusters(memories: readonly MemoryItem[]): MemoryItem[][] {
  const byScope = new Map<string, MemoryItem[]>()
  for (const item of memories) {
    const key = memoryScopeKey(item)
    const list = byScope.get(key) ?? []
    list.push(item)
    byScope.set(key, list)
  }

  const clusters: MemoryItem[][] = []
  for (const group of byScope.values()) {
    if (group.length < 2) {
      continue
    }
    const visited = new Set<string>()
    for (let i = 0; i < group.length; i += 1) {
      const seed = group[i]
      if (!seed || visited.has(seed.id)) {
        continue
      }
      const cluster: MemoryItem[] = [seed]
      visited.add(seed.id)
      const seedTitle = normalizeForSimilarity(seed.title)
      const seedCombined = `${seed.title} ${seed.content}`

      for (let j = i + 1; j < group.length; j += 1) {
        const candidate = group[j]
        if (!candidate || visited.has(candidate.id)) {
          continue
        }
        const candTitle = normalizeForSimilarity(candidate.title)
        const titleSimilarity =
          seedTitle.length > 0 && candTitle.length > 0
            ? computeTextSimilarity(seedTitle, candTitle)
            : 0
        const sameTitle =
          (seedTitle.length > 0 && seedTitle === candTitle) || titleSimilarity >= 0.6
        const similarity = computeTextSimilarity(
          seedCombined,
          `${candidate.title} ${candidate.content}`
        )
        const bothProgress =
          seed.category === 'progress' && candidate.category === 'progress' && similarity >= 0.25

        if (sameTitle || similarity >= 0.45 || bothProgress) {
          cluster.push(candidate)
          visited.add(candidate.id)
        }
      }
      if (cluster.length >= 2) {
        clusters.push(cluster)
      }
    }
  }

  return clusters
}

export function computeAgentMemoryMetrics(
  agent: AgentProfile,
  allMemories: readonly MemoryItem[],
  thresholdPct: number,
  nowMs: number = Date.now()
): AgentMemoryMetrics {
  const scopedMemories = allMemories.filter((item) => doesAgentLoadMemory(agent, item))
  let teamTokens = 0
  let projectTokens = 0
  let agentTokens = 0
  let expiredMemoryCount = 0
  let expiringSoonCount = 0
  const loadedProjects = new Set<string>()
  const activeItems: MemoryItem[] = []

  for (const item of scopedMemories) {
    if (isMemoryExpired(item, nowMs)) {
      expiredMemoryCount += 1
      continue
    }
    if (isMemoryExpiringSoon(item, nowMs)) {
      expiringSoonCount += 1
    }
    activeItems.push(item)
    const tokens = item.tokens > 0 ? item.tokens : estimateMemoryTokens(item.title, item.content)
    if (item.scope === 'team') {
      teamTokens += tokens
    } else if (item.scope === 'project') {
      projectTokens += tokens
      if (item.projectId) {
        loadedProjects.add(item.projectId)
      }
    } else if (item.scope === 'agent') {
      agentTokens += tokens
    }
  }

  const totalActiveTokens = teamTokens + projectTokens + agentTokens
  const budget = Math.max(1, agent.memoryBudgetTokens)
  const utilizationPct = Number(((totalActiveTokens / budget) * 100).toFixed(1))
  const clusters = findRedundantClusters(activeItems)
  const redundantCount = clusters.reduce((sum, cluster) => sum + (cluster.length - 1), 0)

  return {
    agentId: agent.id,
    agentName: agent.name,
    displayName: agent.displayName,
    roleKind: agent.roleKind,
    budgetTokens: budget,
    teamTokens,
    projectTokens,
    agentTokens,
    totalActiveTokens,
    utilizationPct,
    overloaded: utilizationPct >= thresholdPct,
    loadedProjectCount: loadedProjects.size,
    loadedMemoryCount: activeItems.length,
    expiredMemoryCount,
    expiringSoonCount,
    redundantCount
  }
}

export async function computeMemoryCapacityReport(
  store: WorkspaceStore,
  ownerId: string,
  now: Date = new Date()
): Promise<MemoryCapacityReport> {
  const [workspace, agents, memories] = await Promise.all([
    store.get<WorkspaceSettings>('os_workspaces', ownerId, 'default'),
    store.list<AgentProfile>('os_agents', ownerId),
    store.list<MemoryItem>('os_memories', ownerId)
  ])

  const thresholdPct = workspace?.memoryConsolidateThreshold ?? 80
  const nowMs = now.getTime()

  let activeMemories = 0
  let expiredMemories = 0
  let expiringSoonMemories = 0
  let withTtlCount = 0
  let totalActiveTokens = 0

  for (const item of memories) {
    if (item.expiresAt) {
      withTtlCount += 1
    }
    if (isMemoryExpired(item, nowMs)) {
      expiredMemories += 1
    } else {
      activeMemories += 1
      totalActiveTokens +=
        item.tokens > 0 ? item.tokens : estimateMemoryTokens(item.title, item.content)
      if (isMemoryExpiringSoon(item, nowMs)) {
        expiringSoonMemories += 1
      }
    }
  }

  const sortedAgents = [...agents].sort((a, b) => {
    if (a.roleKind !== b.roleKind) {
      return a.roleKind === 'chief' ? -1 : 1
    }
    return a.name.localeCompare(b.name)
  })

  const agentMetrics = sortedAgents.map((agent) =>
    computeAgentMemoryMetrics(agent, memories, thresholdPct, nowMs)
  )
  const overloadedAgents = agentMetrics.filter((m) => m.overloaded)
  const ttlAdoptionPct =
    memories.length === 0 ? 0 : Number(((withTtlCount / memories.length) * 100).toFixed(1))

  return {
    computedAt: now.toISOString(),
    thresholdPct,
    totalMemories: memories.length,
    activeMemories,
    expiredMemories,
    expiringSoonMemories,
    ttlAdoptionPct,
    totalActiveTokens,
    overloadedAgents,
    agents: agentMetrics
  }
}

export interface CleanExpiredResult {
  deletedIds: string[]
  deletedCount: number
  reclaimedTokens: number
  report: MemoryCapacityReport
}

export async function cleanExpiredMemories(
  store: WorkspaceStore,
  eventBus: WorkspaceEventBus,
  ownerId: string,
  now: Date = new Date()
): Promise<CleanExpiredResult> {
  const memories = await store.list<MemoryItem>('os_memories', ownerId)
  const nowMs = now.getTime()
  const expired = memories.filter((item) => isMemoryExpired(item, nowMs))

  let reclaimedTokens = 0
  const deletedIds: string[] = []
  for (const item of expired) {
    reclaimedTokens +=
      item.tokens > 0 ? item.tokens : estimateMemoryTokens(item.title, item.content)
    await store.delete('os_memories', ownerId, item.id)
    deletedIds.push(item.id)
  }

  const report = await computeMemoryCapacityReport(store, ownerId, now)
  if (deletedIds.length > 0) {
    eventBus.emit(ownerId, 'memory:cleaned', {
      deletedIds,
      deletedCount: deletedIds.length,
      reclaimedTokens,
      report
    })
  }

  return {
    deletedIds,
    deletedCount: deletedIds.length,
    reclaimedTokens,
    report
  }
}

export type MemoryClusterSummarizer = (
  cluster: readonly MemoryItem[]
) => Promise<{ title: string; content: string; category?: MemoryCategory } | null>

export interface ConsolidateMemoriesOptions {
  agentId?: string
  mode?: 'auto' | 'deterministic'
  summarizeCluster?: MemoryClusterSummarizer
  now?: Date
}

export interface ConsolidateMemoriesResult {
  agentId: string | null
  expiredDeletedIds: string[]
  consolidatedGroups: number
  deletedIds: string[]
  createdIds: string[]
  beforeTokens: number
  afterTokens: number
  reclaimedTokens: number
  report: MemoryCapacityReport
}

function deterministicMergeCluster(cluster: readonly MemoryItem[]): {
  title: string
  content: string
  category: MemoryCategory
} {
  const sorted = [...cluster].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const primary = sorted[0]
  if (!primary) {
    throw new Error('Cannot merge empty memory cluster.')
  }

  const seenLines = new Set<string>()
  const mergedLines: string[] = []

  for (const item of sorted) {
    const rawLines = item.content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    for (const line of rawLines) {
      const normalized = normalizeForSimilarity(line)
      if (!normalized) {
        continue
      }
      let duplicate = false
      for (const existing of seenLines) {
        if (existing === normalized || computeTextSimilarity(existing, normalized) >= 0.72) {
          duplicate = true
          break
        }
      }
      if (!duplicate) {
        seenLines.add(normalized)
        mergedLines.push(line)
      }
    }
  }

  const compactLines = mergedLines.slice(0, 6)
  return {
    title: primary.title.replace(/（重复.*）|\(dup.*\)/gi, '').trim() || primary.title,
    content: compactLines.join('\n'),
    category: primary.category
  }
}

function compactLongMemoryContent(content: string): string {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (lines.length <= 2) {
    return content.length > 180 ? `${content.slice(0, 176).trimEnd()}…` : content
  }
  const deduplicated: string[] = []
  for (const line of lines) {
    const norm = normalizeForSimilarity(line)
    if (
      deduplicated.some((prev) => computeTextSimilarity(normalizeForSimilarity(prev), norm) >= 0.7)
    ) {
      continue
    }
    deduplicated.push(line)
    if (deduplicated.length >= 3) {
      break
    }
  }
  return deduplicated.join('\n')
}

export async function consolidateAgentMemories(
  store: WorkspaceStore,
  eventBus: WorkspaceEventBus,
  ownerId: string,
  options: ConsolidateMemoriesOptions = {}
): Promise<ConsolidateMemoriesResult> {
  const now = options.now ?? new Date()
  const nowIso = now.toISOString()
  const nowMs = now.getTime()

  const [workspace, agents, initialMemories] = await Promise.all([
    store.get<WorkspaceSettings>('os_workspaces', ownerId, 'default'),
    store.list<AgentProfile>('os_agents', ownerId),
    store.list<MemoryItem>('os_memories', ownerId)
  ])
  const thresholdPct = workspace?.memoryConsolidateThreshold ?? 80
  const targetAgent = options.agentId
    ? (agents.find((a) => a.id === options.agentId) ?? null)
    : null

  const relevantMemories = targetAgent
    ? initialMemories.filter((m) => doesAgentLoadMemory(targetAgent, m))
    : initialMemories

  const beforeTokens = relevantMemories
    .filter((m) => !isMemoryExpired(m, nowMs))
    .reduce(
      (sum, item) =>
        sum + (item.tokens > 0 ? item.tokens : estimateMemoryTokens(item.title, item.content)),
      0
    )

  // Step 1: Delete expired TTL items within scope.
  const expiredDeletedIds: string[] = []
  for (const item of relevantMemories) {
    if (isMemoryExpired(item, nowMs)) {
      await store.delete('os_memories', ownerId, item.id)
      expiredDeletedIds.push(item.id)
    }
  }

  let activePool = relevantMemories.filter((m) => !isMemoryExpired(m, nowMs))
  const deletedIds: string[] = [...expiredDeletedIds]
  const createdIds: string[] = []
  let consolidatedGroups = 0

  // Step 2: Merge redundant clusters while STRICTLY preserving (scope, projectId, agentId, topicId).
  const clusters = findRedundantClusters(activePool)
  const replacedIds = new Set<string>()

  for (const cluster of clusters) {
    const anchor = cluster[0]
    if (!anchor) {
      continue
    }

    let merged: { title: string; content: string; category?: MemoryCategory } | null = null
    if (options.mode !== 'deterministic' && options.summarizeCluster) {
      try {
        merged = await options.summarizeCluster(cluster)
      } catch {
        // Why: Fall back to deterministic cluster merge if optional LLM summarizer fails transiently.
        merged = null
      }
    }
    const finalMerged = merged ?? deterministicMergeCluster(cluster)
    const category = finalMerged.category ?? anchor.category

    // Preserve earliest TTL if every memory in the cluster had an expiresAt; otherwise null.
    const expiryDates = cluster
      .map((m) => m.expiresAt)
      .filter((val): val is string => typeof val === 'string' && val.length > 0)
      .sort()
    const preservedExpiresAt =
      expiryDates.length === cluster.length ? (expiryDates[0] ?? null) : null

    const consolidatedId = `mem-cons-${randomUUID().slice(0, 8)}`
    const mergedItem: MemoryItem = {
      id: consolidatedId,
      scope: anchor.scope,
      projectId: anchor.projectId,
      agentId: anchor.agentId,
      topicId: anchor.topicId,
      title: finalMerged.title,
      content: finalMerged.content,
      category,
      tokens: estimateMemoryTokens(finalMerged.title, finalMerged.content),
      expiresAt: preservedExpiresAt,
      consolidatedFromIds: cluster.map((m) => m.id),
      createdBy: 'system:memory-consolidate',
      createdAt: nowIso,
      updatedAt: nowIso
    }

    await store.put('os_memories', ownerId, mergedItem)
    createdIds.push(consolidatedId)
    consolidatedGroups += 1

    for (const oldItem of cluster) {
      await store.delete('os_memories', ownerId, oldItem.id)
      deletedIds.push(oldItem.id)
      replacedIds.add(oldItem.id)
    }
    activePool = [...activePool.filter((m) => !replacedIds.has(m.id)), mergedItem]
  }

  // Step 3: If target agent (or Chief) is STILL overloaded above thresholdPct, compact verbose entries within their own scope/projectId.
  const checkAgents = targetAgent ? [targetAgent] : agents
  for (const agent of checkAgents) {
    const metrics = computeAgentMemoryMetrics(agent, activePool, thresholdPct, nowMs)
    if (!metrics.overloaded) {
      continue
    }
    const targetTokens = Math.floor(agent.memoryBudgetTokens * ((thresholdPct - 8) / 100))
    let runningTokens = metrics.totalActiveTokens

    const verboseCandidates = activePool
      .filter((m) => doesAgentLoadMemory(agent, m) && m.tokens >= 180)
      .sort((a, b) => b.tokens - a.tokens)

    for (const candidate of verboseCandidates) {
      if (runningTokens <= targetTokens) {
        break
      }
      const compactedContent = compactLongMemoryContent(candidate.content)
      const compactedTokens = estimateMemoryTokens(candidate.title, compactedContent)
      if (compactedTokens >= candidate.tokens) {
        continue
      }
      const updated: MemoryItem = {
        ...candidate,
        content: compactedContent,
        tokens: compactedTokens,
        updatedAt: nowIso
      }
      await store.put('os_memories', ownerId, updated)
      runningTokens -= candidate.tokens - compactedTokens
      consolidatedGroups += 1
      activePool = activePool.map((m) => (m.id === updated.id ? updated : m))
    }
  }

  const report = await computeMemoryCapacityReport(store, ownerId, now)
  const afterTokens = targetAgent
    ? (report.agents.find((a) => a.agentId === targetAgent.id)?.totalActiveTokens ?? 0)
    : report.totalActiveTokens
  const reclaimedTokens = Math.max(0, beforeTokens - afterTokens)

  eventBus.emit(ownerId, 'memory:consolidated', {
    agentId: targetAgent?.id ?? null,
    consolidatedGroups,
    deletedIds,
    createdIds,
    reclaimedTokens,
    report
  })

  return {
    agentId: targetAgent?.id ?? null,
    expiredDeletedIds,
    consolidatedGroups,
    deletedIds,
    createdIds,
    beforeTokens,
    afterTokens,
    reclaimedTokens,
    report
  }
}
