// Global workspace CommandPalette modal for Kumi OS: quick actions plus debounced live /api/search across all workspace entities.
import {
  CommandPalette,
  type CommandItem,
  type CommandPaletteLabels
} from '@jeryfan/kumi/command-palette'
import {
  Bot,
  CheckSquare,
  FileText,
  FolderKanban,
  FolderPlus,
  HardDrive,
  Hash,
  KeyRound,
  Layers,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  PlusSquare,
  Sun
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { searchWorkspace } from './api.js'
import type { SearchHit, WorkspaceLanguage } from './types.js'

export interface GlobalSearchModalProps {
  readonly language: WorkspaceLanguage
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly isDark?: boolean
  readonly onCreateTopic: () => void
  readonly onCreateProject: () => void
  readonly onCreateTask: () => void
  readonly onOpenDrive: () => void
  readonly onOpenMemory: () => void
  readonly onOpenProviders: () => void
  readonly onToggleTheme: () => void
  readonly onSelectProject: (projectId: string) => void
  readonly onSelectTopic: (topicId: string) => void
  readonly onOpenDoc: (ref: { readonly fileId?: string; readonly docNumber?: number }) => void
  readonly onOpenTask: (taskId: string) => void
  readonly onOpenAgent: (agentId: string) => void
}

const SEARCH_DEBOUNCE_MS = 160

const HIT_KIND_ORDER: readonly SearchHit['kind'][] = [
  'drive',
  'task',
  'topic',
  'project',
  'agent',
  'memory',
  'message'
]

export function GlobalSearchModal(props: GlobalSearchModalProps): ReactNode {
  const {
    language,
    open,
    onOpenChange,
    isDark = false,
    onCreateTopic,
    onCreateProject,
    onCreateTask,
    onOpenDrive,
    onOpenMemory,
    onOpenProviders,
    onToggleTheme,
    onSelectProject,
    onSelectTopic,
    onOpenDoc,
    onOpenTask,
    onOpenAgent
  } = props

  const isZh = language === 'zh-CN'
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<readonly SearchHit[]>([])
  const [loading, setLoading] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const requestSeqRef = useRef(0)

  // Reset search state cleanly whenever modal closes
  useEffect(() => {
    if (!open) {
      requestSeqRef.current += 1
      setQuery('')
      setHits([])
      setLoading(false)
      setSearchError(null)
    }
  }, [open])

  // Debounced live search against GET /api/search?q=...
  useEffect(() => {
    if (!open) return
    const trimmed = query.trim()
    if (!trimmed) {
      requestSeqRef.current += 1
      setHits([])
      setLoading(false)
      setSearchError(null)
      return
    }

    const seq = requestSeqRef.current + 1
    requestSeqRef.current = seq
    setLoading(true)
    setSearchError(null)

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await searchWorkspace(trimmed)
          if (requestSeqRef.current !== seq) return
          setHits(response.hits)
          setLoading(false)
        } catch (err) {
          // Why: surface search network/API failure cleanly in the palette empty state instead of throwing.
          if (requestSeqRef.current !== seq) return
          setHits([])
          setSearchError(err instanceof Error ? err.message : isZh ? '搜索失败' : 'Search failed')
          setLoading(false)
        }
      })()
    }, SEARCH_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [open, query, isZh])

  const quickActionItems = useMemo<readonly CommandItem[]>(() => {
    const group = isZh ? '快捷操作' : 'Quick Actions'
    return [
      {
        id: 'action:new-topic',
        group,
        label: isZh ? '新建话题' : 'New Topic',
        subtitle: isZh ? '开启新的多 Agent 协作对话' : 'Start a new multi-agent topic thread',
        keywords: ['new topic', 'topic', 'chat', '新建话题', '话题', '对话'],
        icon: <MessageSquarePlus size={15} aria-hidden="true" />,
        onSelect: onCreateTopic
      },
      {
        id: 'action:new-project',
        group,
        label: isZh ? '新建项目' : 'New Project',
        subtitle: isZh
          ? '创建独立项目空间与专属记忆作用域'
          : 'Create a project workspace and memory scope',
        keywords: ['new project', 'project', '新建项目', '项目'],
        icon: <FolderPlus size={15} aria-hidden="true" />,
        onSelect: onCreateProject
      },
      {
        id: 'action:new-task',
        group,
        label: isZh ? '新建任务' : 'New Task',
        subtitle: isZh ? '添加看板任务并指派负责人 Agent' : 'Add a board task and assign an agent',
        keywords: ['new task', 'task', 'kanban', 'board', '新建任务', '任务', '看板'],
        icon: <PlusSquare size={15} aria-hidden="true" />,
        onSelect: onCreateTask
      },
      {
        id: 'action:open-drive',
        group,
        label: isZh ? '打开云盘' : 'Open Cloud Drive',
        subtitle: isZh
          ? '浏览、编辑或上传编号文档与调研报告'
          : 'Browse, edit, and upload numbered workspace docs',
        keywords: ['drive', 'cloud', 'docs', 'files', '云盘', '文档', '报告'],
        icon: <HardDrive size={15} aria-hidden="true" />,
        onSelect: onOpenDrive
      },
      {
        id: 'action:open-memory',
        group,
        label: isZh ? '打开记忆中心' : 'Open Memory Center',
        subtitle: isZh
          ? '查看 Agent 容量水位、TTL 过期与一键整理'
          : 'Inspect agent memory budgets, TTL, and consolidation',
        keywords: ['memory', 'tokens', 'ttl', '记忆', '记忆中心', '容量'],
        icon: <Layers size={15} aria-hidden="true" />,
        onSelect: onOpenMemory
      },
      {
        id: 'action:open-providers',
        group,
        label: isZh ? '配置模型与密钥' : 'Configure Models & API Keys',
        subtitle: isZh
          ? '管理 OpenAI / Anthropic / Gemini / 兼容供应商'
          : 'Configure BYOK model providers and API keys',
        keywords: ['model', 'api', 'key', 'provider', 'llm', '模型', '密钥', '供应商'],
        icon: <KeyRound size={15} aria-hidden="true" />,
        onSelect: onOpenProviders
      },
      {
        id: 'action:toggle-theme',
        group,
        label: isZh
          ? isDark
            ? '切换浅色主题'
            : '切换深色主题'
          : isDark
            ? 'Switch to Light Theme'
            : 'Switch to Dark Theme',
        subtitle: isZh
          ? '在 Warm Paper 浅色与深色模式间切换'
          : 'Toggle between Warm Paper light and dark appearance',
        keywords: ['theme', 'dark', 'light', 'appearance', '主题', '浅色', '深色', '切换'],
        icon: isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />,
        onSelect: onToggleTheme
      }
    ]
  }, [
    isZh,
    isDark,
    onCreateTopic,
    onCreateProject,
    onCreateTask,
    onOpenDrive,
    onOpenMemory,
    onOpenProviders,
    onToggleTheme
  ])

  const items = useMemo<readonly CommandItem[]>(() => {
    const trimmed = query.trim().toLowerCase()
    const matchingQuickActions = trimmed
      ? quickActionItems.filter((item) => matchesCommandLocally(item, trimmed))
      : quickActionItems

    if (!trimmed) {
      return matchingQuickActions
    }

    const groupedHits = new Map<SearchHit['kind'], CommandItem[]>()
    for (const hit of hits) {
      const cmd = mapSearchHitToCommandItem(hit, language, {
        onSelectProject,
        onSelectTopic,
        onOpenDoc,
        onOpenTask,
        onOpenMemory,
        onOpenAgent
      })
      const bucket = groupedHits.get(hit.kind) ?? []
      bucket.push(cmd)
      groupedHits.set(hit.kind, bucket)
    }

    const orderedHitItems: CommandItem[] = []
    for (const kind of HIT_KIND_ORDER) {
      const bucket = groupedHits.get(kind)
      if (bucket && bucket.length > 0) {
        orderedHitItems.push(...bucket)
      }
    }

    return [...orderedHitItems, ...matchingQuickActions]
  }, [
    query,
    quickActionItems,
    hits,
    language,
    onSelectProject,
    onSelectTopic,
    onOpenDoc,
    onOpenTask,
    onOpenMemory,
    onOpenAgent
  ])

  const labels = useMemo<Partial<CommandPaletteLabels>>(
    () => buildPaletteLabels(language),
    [language]
  )

  return (
    <CommandPalette
      mode="modal"
      open={open}
      onOpenChange={onOpenChange}
      query={query}
      onQueryChange={setQuery}
      items={items}
      loading={loading}
      filter={false}
      closeOnSelect
      labels={labels}
      emptyState={
        searchError ? (
          <div className="px-4 py-8 text-center text-xs text-kumi-danger">{searchError}</div>
        ) : undefined
      }
    />
  )
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function matchesCommandLocally(item: CommandItem, lowerQuery: string): boolean {
  if (item.label.toLowerCase().includes(lowerQuery)) return true
  if (item.subtitle && item.subtitle.toLowerCase().includes(lowerQuery)) return true
  if (item.keywords) {
    return item.keywords.some((kw) => kw.toLowerCase().includes(lowerQuery))
  }
  return false
}

function hitGroupLabel(kind: SearchHit['kind'], lang: WorkspaceLanguage): string {
  const isZh = lang === 'zh-CN'
  switch (kind) {
    case 'project':
      return isZh ? '项目' : 'Projects'
    case 'topic':
      return isZh ? '话题' : 'Topics'
    case 'message':
      return isZh ? '聊天消息' : 'Messages'
    case 'drive':
      return isZh ? '云盘文档' : 'Cloud Drive'
    case 'task':
      return isZh ? '看板任务' : 'Tasks'
    case 'memory':
      return isZh ? '记忆条目' : 'Memories'
    case 'agent':
      return isZh ? 'Agent 团队' : 'Agents'
  }
}

function hitIcon(kind: SearchHit['kind']): ReactNode {
  switch (kind) {
    case 'project':
      return <FolderKanban size={15} className="text-kumi-ring" aria-hidden="true" />
    case 'topic':
      return <Hash size={15} className="text-kumi-fg-muted" aria-hidden="true" />
    case 'message':
      return <MessageSquare size={15} className="text-kumi-fg-muted" aria-hidden="true" />
    case 'drive':
      return <FileText size={15} className="text-kumi-info" aria-hidden="true" />
    case 'task':
      return <CheckSquare size={15} className="text-kumi-warning" aria-hidden="true" />
    case 'memory':
      return <Layers size={15} className="text-kumi-success" aria-hidden="true" />
    case 'agent':
      return <Bot size={15} className="text-kumi-ring" aria-hidden="true" />
  }
}

function hitBadge(hit: SearchHit, lang: WorkspaceLanguage): ReactNode {
  const isZh = lang === 'zh-CN'
  switch (hit.kind) {
    case 'drive': {
      const docNum = hit.meta.docNumber
      if (typeof docNum === 'number') {
        return (
          <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-kumi-ring">
            #{docNum}
          </span>
        )
      }
      return undefined
    }
    case 'task': {
      const code = hit.meta.code
      if (typeof code === 'string') {
        return (
          <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-kumi-fg-muted">
            {code}
          </span>
        )
      }
      return undefined
    }
    case 'memory': {
      const scope = hit.meta.scope
      if (typeof scope === 'string') {
        const label =
          scope === 'team'
            ? isZh
              ? '团队'
              : 'Team'
            : scope === 'project'
              ? isZh
                ? '项目'
                : 'Project'
              : scope === 'agent'
                ? isZh
                  ? 'Agent'
                  : 'Agent'
                : isZh
                  ? '话题'
                  : 'Topic'
        return (
          <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[10.5px] text-kumi-fg-muted">
            {label}
          </span>
        )
      }
      return undefined
    }
    case 'agent': {
      const roleKind = hit.meta.roleKind
      if (roleKind === 'chief' || roleKind === 'specialist') {
        return (
          <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[10.5px] text-kumi-fg-muted">
            {roleKind === 'chief' ? (isZh ? '大总管' : 'Chief') : isZh ? '专职' : 'Specialist'}
          </span>
        )
      }
      return undefined
    }
    default:
      return undefined
  }
}

interface HitActionHandlers {
  readonly onSelectProject: (projectId: string) => void
  readonly onSelectTopic: (topicId: string) => void
  readonly onOpenDoc: (ref: { readonly fileId?: string; readonly docNumber?: number }) => void
  readonly onOpenTask: (taskId: string) => void
  readonly onOpenMemory: () => void
  readonly onOpenAgent: (agentId: string) => void
}

function mapSearchHitToCommandItem(
  hit: SearchHit,
  lang: WorkspaceLanguage,
  handlers: HitActionHandlers
): CommandItem {
  const onSelect = () => {
    switch (hit.kind) {
      case 'project':
        handlers.onSelectProject(hit.id)
        break
      case 'topic':
        handlers.onSelectTopic(hit.id)
        break
      case 'message': {
        const topicId = typeof hit.meta.topicId === 'string' ? hit.meta.topicId : ''
        if (topicId) handlers.onSelectTopic(topicId)
        break
      }
      case 'drive': {
        const docNumber = typeof hit.meta.docNumber === 'number' ? hit.meta.docNumber : undefined
        handlers.onOpenDoc({ fileId: hit.id, docNumber })
        break
      }
      case 'task':
        handlers.onOpenTask(hit.id)
        break
      case 'memory':
        handlers.onOpenMemory()
        break
      case 'agent':
        handlers.onOpenAgent(hit.id)
        break
    }
  }

  const cleanSnippet = cleanSearchSnippet(hit.snippet)

  return {
    id: `hit:${hit.kind}:${hit.id}`,
    group: hitGroupLabel(hit.kind, lang),
    label: hit.title,
    subtitle: cleanSnippet || undefined,
    icon: hitIcon(hit.kind),
    badge: hitBadge(hit, lang),
    onSelect
  }
}

const ENTITY_TOKEN_RE = /\[\[(topic|doc|agent|task|project):[^|[\]\r\n]+\|([^[\]\r\n]+)\]\]/g

function cleanSearchSnippet(raw: string | null | undefined): string {
  if (!raw) return ''
  return raw
    .replace(ENTITY_TOKEN_RE, (_match, kind: string, label: string) => {
      if (kind === 'doc' || kind === 'topic') return `#${label}`
      if (kind === 'agent') return `@${label}`
      return label
    })
    .replace(/(^|\s)#{1,6}\s+/g, '$1')
    .replace(/(^|\s)>\s+/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function buildPaletteLabels(lang: WorkspaceLanguage): Partial<CommandPaletteLabels> {
  if (lang !== 'zh-CN') {
    return {
      dialogTitle: 'Global Workspace Search',
      searchPlaceholder: 'Search #3468, T-283, topics, messages, memories, or commands…',
      searchLabel: 'Search workspace and commands',
      emptyTitle: 'No matching results',
      emptyDescription: 'Try a document number (e.g. 3468), task code (T-283), or topic keyword.'
    }
  }
  return {
    dialogTitle: '全局搜索与快捷命令',
    searchPlaceholder: '搜索文档 #3468、任务 T-283、话题、消息、记忆或快捷操作…',
    searchLabel: '全局搜索与快捷命令',
    clearSearch: '清空搜索',
    back: '返回',
    rootBreadcrumb: '搜索',
    recentGroup: '最近使用',
    resultsLabel: '搜索结果',
    emptyTitle: '未找到匹配结果',
    emptyDescription: '试试输入文档编号（如 3468）、任务编号（如 T-283）或关键词。',
    loadingLabel: '正在搜索工作区…',
    navigateHint: '移动',
    selectHint: '打开',
    backHint: '返回',
    closeHint: '关闭'
  }
}
