// Cross-entity global search covering projects, topics, messages, numbered Drive docs, T-coded tasks, memories, and agents.

import type { WorkspaceStore } from '../store.js'
import type {
  AgentProfile,
  DriveFile,
  MemoryItem,
  Message,
  Project,
  SearchHit,
  SearchResponse,
  Task,
  Topic
} from '../types.js'

export function stripEntityTokensForSnippet(text: string): string {
  return text
    .replace(
      /\[\[(agent|doc|topic|task|project):([^|\]]+)\|([^\]]+)\]\]/g,
      (_full, kind: string, _id: string, label: string) => {
        if (kind === 'doc') return label.startsWith('#') ? label : `#${label}`
        if (kind === 'topic') return label.startsWith('#') ? label : `#${label}`
        if (kind === 'agent') return `@${label}`
        return label
      }
    )
    .replace(/\[\[[^\]]*$/g, '')
    .replace(/^[^[\]]*\]\]/g, '')
}

export function formatPlainPreview(text: string, maxLen = 140): string {
  return stripEntityTokensForSnippet(text).replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

function makeSnippet(text: string, needle: string, maxLen = 140): string {
  const clean = stripEntityTokensForSnippet(text).replace(/\s+/g, ' ').trim()
  if (!clean) {
    return ''
  }
  const idx = clean.toLowerCase().indexOf(needle)
  if (idx < 0 || clean.length <= maxLen) {
    return clean.slice(0, maxLen)
  }
  const start = Math.max(0, idx - 40)
  const end = Math.min(clean.length, start + maxLen)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < clean.length ? '…' : ''
  return `${prefix}${clean.slice(start, end)}${suffix}`
}

export async function searchWorkspace(
  store: WorkspaceStore,
  ownerId: string,
  rawQuery: string,
  limit = 40
): Promise<SearchResponse> {
  const query = rawQuery.trim()
  if (!query) {
    return { query: '', total: 0, hits: [] }
  }

  const lower = query.toLowerCase()
  const strippedHash = lower.startsWith('#') ? lower.slice(1) : lower
  const numericQuery = /^\d+$/.test(strippedHash) ? Number.parseInt(strippedHash, 10) : null

  const [projects, topics, messages, driveFiles, tasks, memories, agents] = await Promise.all([
    store.list<Project>('os_projects', ownerId),
    store.list<Topic>('os_topics', ownerId),
    store.list<Message>('os_messages', ownerId),
    store.list<DriveFile>('os_drive_files', ownerId),
    store.list<Task>('os_tasks', ownerId),
    store.list<MemoryItem>('os_memories', ownerId),
    store.list<AgentProfile>('os_agents', ownerId)
  ])

  const scored: Array<{ score: number; hit: SearchHit }> = []

  for (const file of driveFiles) {
    const exactDocNum = numericQuery !== null && file.docNumber === numericQuery
    const nameMatch = file.name.toLowerCase().includes(lower)
    const contentMatch = (file.content ?? '').toLowerCase().includes(lower)
    if (exactDocNum || nameMatch || contentMatch) {
      scored.push({
        score: exactDocNum ? 100 : nameMatch ? 80 : 45,
        hit: {
          kind: 'drive',
          id: file.id,
          title: `#${file.docNumber} ${file.name}`,
          snippet: makeSnippet(file.content ?? file.folderPath, lower),
          meta: {
            docNumber: file.docNumber,
            folderPath: file.folderPath,
            projectId: file.projectId,
            extension: file.extension
          }
        }
      })
    }
  }

  for (const task of tasks) {
    const exactCode = task.code.toLowerCase() === lower
    const codeMatch = task.code.toLowerCase().includes(lower)
    const titleMatch = task.title.toLowerCase().includes(lower)
    const descMatch = task.description.toLowerCase().includes(lower)
    const tagMatch = task.tags.some((t) => t.toLowerCase().includes(lower))
    if (exactCode || codeMatch || titleMatch || descMatch || tagMatch) {
      scored.push({
        score: exactCode ? 100 : codeMatch || titleMatch ? 82 : 50,
        hit: {
          kind: 'task',
          id: task.id,
          title: `${task.code} ${task.title}`,
          snippet: makeSnippet(task.description || task.title, lower),
          meta: {
            code: task.code,
            status: task.status,
            priority: task.priority,
            projectId: task.projectId,
            topicId: task.topicId
          }
        }
      })
    }
  }

  for (const topic of topics) {
    const titleMatch = topic.title.toLowerCase().includes(lower)
    const previewMatch = topic.lastMessagePreview.toLowerCase().includes(lower)
    if (titleMatch || previewMatch) {
      scored.push({
        score: titleMatch ? 85 : 42,
        hit: {
          kind: 'topic',
          id: topic.id,
          title: `#${topic.title}`,
          snippet: makeSnippet(topic.lastMessagePreview || topic.title, lower),
          meta: {
            projectId: topic.projectId,
            folderId: topic.folderId,
            leadAgentId: topic.leadAgentId,
            unreadCount: topic.unreadCount
          }
        }
      })
    }
  }

  for (const project of projects) {
    const nameMatch = project.name.toLowerCase().includes(lower)
    const descMatch = project.description.toLowerCase().includes(lower)
    if (nameMatch || descMatch) {
      scored.push({
        score: nameMatch ? 84 : 45,
        hit: {
          kind: 'project',
          id: project.id,
          title: project.name,
          snippet: makeSnippet(project.description || project.name, lower),
          meta: {
            pinned: project.pinned,
            color: project.color
          }
        }
      })
    }
  }

  for (const agent of agents) {
    const hay = `${agent.name} ${agent.displayName} ${agent.title}`.toLowerCase()
    if (hay.includes(lower)) {
      scored.push({
        score: agent.name.toLowerCase() === lower ? 95 : 78,
        hit: {
          kind: 'agent',
          id: agent.id,
          title: agent.displayName,
          snippet: agent.title,
          meta: {
            name: agent.name,
            roleKind: agent.roleKind,
            status: agent.status
          }
        }
      })
    }
  }

  for (const mem of memories) {
    const titleMatch = mem.title.toLowerCase().includes(lower)
    const contentMatch = mem.content.toLowerCase().includes(lower)
    if (titleMatch || contentMatch) {
      scored.push({
        score: titleMatch ? 72 : 40,
        hit: {
          kind: 'memory',
          id: mem.id,
          title: mem.title,
          snippet: makeSnippet(mem.content, lower),
          meta: {
            scope: mem.scope,
            category: mem.category,
            projectId: mem.projectId,
            agentId: mem.agentId,
            tokens: mem.tokens
          }
        }
      })
    }
  }

  const topicMap = new Map(topics.map((t) => [t.id, t]))
  for (const msg of messages) {
    if (msg.content.toLowerCase().includes(lower)) {
      const topic = topicMap.get(msg.topicId)
      scored.push({
        score: 38,
        hit: {
          kind: 'message',
          id: msg.id,
          title: `${msg.authorName} · #${topic?.title ?? msg.topicId}`,
          snippet: makeSnippet(msg.content, lower),
          meta: {
            topicId: msg.topicId,
            topicTitle: topic?.title ?? '',
            authorId: msg.authorId,
            createdAt: msg.createdAt
          }
        }
      })
    }
  }

  scored.sort((a, b) => b.score - a.score)
  const sliced = scored.slice(0, limit).map((s) => s.hit)

  return {
    query,
    total: scored.length,
    hits: sliced
  }
}
