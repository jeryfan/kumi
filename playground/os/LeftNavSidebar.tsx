// Left navigation sidebar for Kumi OS with Warm Paper desktop aesthetic, Projects/Topics hierarchy, modals, and 7-icon control dock.
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Hash,
  KeyRound,
  Layers,
  LayoutGrid,
  MessageSquarePlus,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Puzzle,
  Search,
  Settings,
  Trash2,
  X,
  Zap
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AccountStatusButton } from '../AuthProvider.js'
import type {
  AgentProfile,
  MainViewKind,
  MemoryCapacityReport,
  OsLanguage,
  Project,
  Topic,
  TopicFolder,
  WorkspaceSettings
} from './types.js'
import {
  formatRelativeTime,
  KUMI_FOCUS_RING,
  OsModal,
  OsSelect,
  OsToggleSwitch,
  ProjectIconBadge,
  type OsSelectOption
} from './uiPrimitives.js'

export interface LeftNavSidebarProps {
  readonly language: OsLanguage
  readonly workspace: WorkspaceSettings
  readonly mainView: MainViewKind
  readonly onSelectMainView: (view: MainViewKind) => void
  readonly projects: readonly Project[]
  readonly selectedProjectId: string | null
  readonly onSelectProject: (projectId: string | null) => void
  readonly folders: readonly TopicFolder[]
  readonly topics: readonly Topic[]
  readonly activeTopicId: string | null
  readonly onSelectTopic: (topicId: string) => void
  readonly agents: readonly AgentProfile[]
  readonly driveFileCount: number
  readonly memoryReport: MemoryCapacityReport
  readonly hasAnyApiKey: boolean
  readonly onCollapseSidebar: () => void
  readonly onOpenSearch: () => void
  readonly onCreateProject: (input: {
    readonly name: string
    readonly description?: string
    readonly iconText?: string
    readonly color?: string
    readonly pinned?: boolean
  }) => Promise<void> | void
  readonly onUpdateProject: (
    id: string,
    patch: Partial<{
      readonly name: string
      readonly description: string
      readonly iconText: string
      readonly color: string
      readonly pinned: boolean
    }>
  ) => Promise<void> | void
  readonly onDeleteProject: (id: string) => Promise<void> | void
  readonly onCreateTopic: (input: {
    readonly title: string
    readonly projectId?: string | null
    readonly folderId?: string | null
    readonly leadAgentId?: string
  }) => Promise<void> | void
  readonly onCreateFolder: (name: string) => Promise<void> | void
  readonly onToggleFolder: (folder: TopicFolder) => Promise<void> | void
  readonly onRenameFolder: (folder: TopicFolder, name: string) => Promise<void> | void
  readonly onDeleteFolder: (folderId: string) => Promise<void> | void
  readonly onQuickCreateTask: () => void
  readonly onQuickCreateDoc: () => void
  readonly onToggleTopicPin?: (topic: Topic) => Promise<void> | void
  readonly onDeleteTopic?: (topicId: string) => Promise<void> | void
}

type OpenMenuState =
  | null
  | { readonly kind: 'quick-create' }
  | { readonly kind: 'topics-add' }
  | { readonly kind: 'project'; readonly id: string }
  | { readonly kind: 'folder'; readonly id: string }
  | { readonly kind: 'topic'; readonly id: string }

interface ProjectModalState {
  readonly mode: 'create' | 'edit'
  readonly project: Project | null
}

interface FolderModalState {
  readonly mode: 'create' | 'rename'
  readonly folder: TopicFolder | null
}

interface ConfirmDeleteState {
  readonly kind: 'project' | 'folder' | 'topic'
  readonly id: string
  readonly label: string
}

const PROJECT_COLOR_SWATCHES: readonly string[] = [
  '#3b82f6',
  '#8b5cf6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#0ea5e9',
  '#64748b'
]

export function LeftNavSidebar({
  language,
  workspace,
  mainView,
  onSelectMainView,
  projects,
  selectedProjectId,
  onSelectProject,
  folders,
  topics,
  activeTopicId,
  onSelectTopic,
  agents,
  driveFileCount,
  memoryReport,
  hasAnyApiKey,
  onCollapseSidebar,
  onOpenSearch,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onCreateTopic,
  onCreateFolder,
  onToggleFolder,
  onRenameFolder,
  onDeleteFolder,
  onQuickCreateTask,
  onQuickCreateDoc,
  onToggleTopicPin,
  onDeleteTopic
}: LeftNavSidebarProps): ReactNode {
  const isZh = language === 'zh-CN'

  const [openMenu, setOpenMenu] = useState<OpenMenuState>(null)
  const [projectsSectionOpen, setProjectsSectionOpen] = useState(true)
  const [pinnedProjectsOpen, setPinnedProjectsOpen] = useState(true)
  const [topicsSectionOpen, setTopicsSectionOpen] = useState(true)
  const [pinnedTopicsOpen, setPinnedTopicsOpen] = useState(true)
  const [otherTopicsOpen, setOtherTopicsOpen] = useState(true)
  const [topicFilterMode, setTopicFilterMode] = useState<'all' | 'unread'>('all')

  const [projectModal, setProjectModal] = useState<ProjectModalState | null>(null)
  const [topicModalOpen, setTopicModalOpen] = useState(false)
  const [topicModalDefaultFolderId, setTopicModalDefaultFolderId] = useState<string>('')
  const [folderModal, setFolderModal] = useState<FolderModalState | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<ConfirmDeleteState | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const sidebarRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!openMenu) return
    const handleMouseDown = (ev: MouseEvent) => {
      // Why: EventTarget in document mousedown is a DOM Node when checking popover boundaries.
      const target = ev.target as Node | null
      if (!target) return
      const insideMenu =
        target instanceof Element && target.closest('[data-os-nav-menu-root]') !== null
      if (!insideMenu) {
        setOpenMenu(null)
      }
    }
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setOpenMenu(null)
      }
    }
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [openMenu])

  const sortedProjects = useMemo(
    () => projects.toSorted((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
    [projects]
  )
  const pinnedProjects = useMemo(() => sortedProjects.filter((p) => p.pinned), [sortedProjects])
  const regularProjects = useMemo(() => sortedProjects.filter((p) => !p.pinned), [sortedProjects])

  const selectedProject = useMemo(
    () => (selectedProjectId ? (projects.find((p) => p.id === selectedProjectId) ?? null) : null),
    [projects, selectedProjectId]
  )

  const sortedFolders = useMemo(
    () => folders.toSorted((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
    [folders]
  )
  const folderIdSet = useMemo(() => new Set(sortedFolders.map((f) => f.id)), [sortedFolders])

  const projectScopedTopics = useMemo(
    () => (selectedProjectId ? topics.filter((t) => t.projectId === selectedProjectId) : topics),
    [topics, selectedProjectId]
  )

  const totalUnreadCount = useMemo(
    () => projectScopedTopics.reduce((acc, t) => acc + Math.max(0, t.unreadCount), 0),
    [projectScopedTopics]
  )

  const visibleTopics = useMemo(() => {
    const filtered =
      topicFilterMode === 'unread'
        ? projectScopedTopics.filter((t) => t.unreadCount > 0)
        : projectScopedTopics
    return filtered.toSorted((a, b) => {
      const timeA = a.lastMessageAt ? Date.parse(a.lastMessageAt) : Date.parse(a.updatedAt)
      const timeB = b.lastMessageAt ? Date.parse(b.lastMessageAt) : Date.parse(b.updatedAt)
      return (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA)
    })
  }, [projectScopedTopics, topicFilterMode])

  const pinnedTopics = useMemo(() => visibleTopics.filter((t) => t.pinned), [visibleTopics])

  const topicsByFolder = useMemo(() => {
    const map = new Map<string, Topic[]>()
    for (const folder of sortedFolders) {
      map.set(folder.id, [])
    }
    for (const topic of visibleTopics) {
      if (topic.pinned) continue
      if (topic.folderId && folderIdSet.has(topic.folderId)) {
        const list = map.get(topic.folderId)
        if (list) list.push(topic)
      }
    }
    return map
  }, [sortedFolders, visibleTopics, folderIdSet])

  const otherTopics = useMemo(
    () => visibleTopics.filter((t) => !t.pinned && (!t.folderId || !folderIdSet.has(t.folderId))),
    [visibleTopics, folderIdSet]
  )

  const defaultLeadAgentId = useMemo(() => {
    const chief = agents.find((a) => a.roleKind === 'chief')
    return chief?.id ?? agents[0]?.id ?? ''
  }, [agents])

  const openCreateTopicModal = (folderId = '') => {
    setTopicModalDefaultFolderId(folderId)
    setTopicModalOpen(true)
    setOpenMenu(null)
  }

  const openCreateProjectModal = () => {
    setProjectModal({ mode: 'create', project: null })
    setOpenMenu(null)
  }

  const openEditProjectModal = (project: Project) => {
    setProjectModal({ mode: 'edit', project })
    setOpenMenu(null)
  }

  const openCreateFolderModal = () => {
    setFolderModal({ mode: 'create', folder: null })
    setOpenMenu(null)
  }

  const openRenameFolderModal = (folder: TopicFolder) => {
    setFolderModal({ mode: 'rename', folder })
    setOpenMenu(null)
  }

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return
    setDeleteBusy(true)
    try {
      if (confirmDelete.kind === 'project') {
        await onDeleteProject(confirmDelete.id)
      } else if (confirmDelete.kind === 'folder') {
        await onDeleteFolder(confirmDelete.id)
      } else if (confirmDelete.kind === 'topic' && onDeleteTopic) {
        await onDeleteTopic(confirmDelete.id)
      }
      setConfirmDelete(null)
    } finally {
      setDeleteBusy(false)
    }
  }

  const overloadedCount = memoryReport.overloadedAgents.length

  const dockItems: readonly {
    readonly view: MainViewKind
    readonly label: string
    readonly icon: ReactNode
    readonly badgeTone?: 'danger' | 'warning'
    readonly badgeTitle?: string
  }[] = [
    {
      view: 'settings',
      label: isZh ? '设置' : 'Settings',
      icon: <Settings size={15} aria-hidden="true" />
    },
    {
      view: 'memory',
      label:
        overloadedCount > 0
          ? isZh
            ? `记忆管理（${overloadedCount} 个 Agent 超载）`
            : `Memory (${overloadedCount} overloaded)`
          : isZh
            ? '记忆管理'
            : 'Memory Center',
      icon: <Layers size={15} aria-hidden="true" />,
      badgeTone: overloadedCount > 0 ? 'danger' : undefined
    },
    {
      view: 'agents',
      label: isZh ? 'Agent 团队' : 'Agents',
      icon: <LayoutGrid size={15} aria-hidden="true" />
    },
    {
      view: 'schedules',
      label: isZh ? '定时任务' : 'Schedules',
      icon: <Clock size={15} aria-hidden="true" />
    },
    {
      view: 'skills',
      label: isZh ? '技能与工具' : 'Skills & Tools',
      icon: <Puzzle size={15} aria-hidden="true" />
    },
    {
      view: 'providers',
      label: !hasAnyApiKey
        ? isZh
          ? '模型与密钥（尚未配置 API Key）'
          : 'Models & Keys (API key required)'
        : isZh
          ? '模型与密钥'
          : 'Models & Keys',
      icon: <KeyRound size={15} aria-hidden="true" />,
      badgeTone: !hasAnyApiKey ? 'warning' : undefined
    },
    {
      view: 'activity',
      label: isZh ? '委派与追踪' : 'Activity & Traces',
      icon: <Zap size={15} aria-hidden="true" />
    }
  ]

  const renderProjectRow = (project: Project): ReactNode => {
    const isSelected = selectedProjectId === project.id
    const isMenuOpen = openMenu?.kind === 'project' && openMenu.id === project.id

    return (
      <div
        key={project.id}
        data-os-nav-menu-root=""
        className={`group relative flex items-center gap-1 rounded-kumi-md px-1.5 py-1 transition-colors ${
          isSelected
            ? 'bg-kumi-surface-subtle text-kumi-fg shadow-[inset_0_0_0_1px_var(--kumi-border)]'
            : 'text-kumi-fg hover:bg-kumi-surface-hover'
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectProject(isSelected ? null : project.id)}
          title={project.description || project.name}
          aria-pressed={isSelected}
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-kumi-sm py-0.5 text-start ${KUMI_FOCUS_RING}`}
        >
          <ProjectIconBadge project={project} size="sm" />
          <span
            className={`truncate text-[12.5px] leading-5 ${
              isSelected ? 'font-medium text-kumi-fg' : 'text-kumi-fg/90'
            }`}
          >
            {project.name}
          </span>
        </button>

        {isSelected ? (
          <button
            type="button"
            onClick={() => onSelectProject(null)}
            aria-label={isZh ? '清除项目筛选' : 'Clear project filter'}
            title={isZh ? '清除项目筛选' : 'Clear project filter'}
            className={`inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
          >
            <X size={11.5} aria-hidden="true" />
          </button>
        ) : null}

        <button
          type="button"
          aria-label={isZh ? `管理项目 ${project.name}` : `Manage project ${project.name}`}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          onClick={() =>
            setOpenMenu((prev) =>
              prev?.kind === 'project' && prev.id === project.id
                ? null
                : { kind: 'project', id: project.id }
            )
          }
          className={`inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-opacity hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING} ${
            isMenuOpen
              ? 'opacity-100'
              : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          }`}
        >
          <MoreHorizontal size={13} aria-hidden="true" />
        </button>

        {isMenuOpen ? (
          <div
            role="menu"
            className="absolute end-1 top-full z-40 mt-1 w-36 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-1 shadow-kumi-md"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenu(null)
                void onUpdateProject(project.id, { pinned: !project.pinned })
              }}
              className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
            >
              {project.pinned ? (
                <PinOff size={12.5} className="text-kumi-fg-muted" aria-hidden="true" />
              ) : (
                <Pin size={12.5} className="text-kumi-fg-muted" aria-hidden="true" />
              )}
              <span>
                {project.pinned ? (isZh ? '取消置顶' : 'Unpin') : isZh ? '置顶项目' : 'Pin project'}
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => openEditProjectModal(project)}
              className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
            >
              <Pencil size={12.5} className="text-kumi-fg-muted" aria-hidden="true" />
              <span>{isZh ? '编辑项目' : 'Edit project'}</span>
            </button>
            <div className="my-1 border-t border-kumi-border" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenu(null)
                setConfirmDelete({ kind: 'project', id: project.id, label: project.name })
              }}
              className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-danger hover:bg-kumi-danger/10 ${KUMI_FOCUS_RING}`}
            >
              <Trash2 size={12.5} aria-hidden="true" />
              <span>{isZh ? '删除项目' : 'Delete project'}</span>
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  const renderTopicRow = (topic: Topic, indented = false): ReactNode => {
    const isActive = mainView === 'topic' && activeTopicId === topic.id
    const hasUnread = topic.unreadCount > 0
    const relTime = formatRelativeTime(topic.lastMessageAt ?? topic.updatedAt, language)
    const isMenuOpen = openMenu?.kind === 'topic' && openMenu.id === topic.id
    const hasMicroMenu = Boolean(onToggleTopicPin || onDeleteTopic)

    return (
      <div
        key={topic.id}
        data-os-nav-menu-root=""
        className={`group relative flex items-center gap-1 rounded-kumi-md py-1 transition-colors ${
          indented ? 'ps-4 pe-1.5' : 'px-1.5'
        } ${
          isActive
            ? 'bg-kumi-surface-subtle text-kumi-fg shadow-[inset_0_0_0_1px_var(--kumi-border)]'
            : 'text-kumi-fg hover:bg-kumi-surface-hover'
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectTopic(topic.id)}
          aria-current={isActive ? 'page' : undefined}
          title={topic.lastMessagePreview || topic.title}
          className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-kumi-sm py-0.5 text-start ${KUMI_FOCUS_RING}`}
        >
          <span className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center">
            {hasUnread ? (
              <span className="h-1.5 w-1.5 rounded-full bg-kumi-ring" aria-hidden="true" />
            ) : (
              <Hash
                size={12.5}
                className={isActive ? 'text-kumi-fg' : 'text-kumi-fg-muted/80'}
                aria-hidden="true"
              />
            )}
          </span>
          <span
            className={`min-w-0 flex-1 truncate text-[12.5px] leading-5 ${
              isActive || hasUnread ? 'font-medium text-kumi-fg' : 'text-kumi-fg/88'
            }`}
          >
            {topic.title}
          </span>
          {hasUnread ? (
            <span className="inline-flex h-4 min-w-[16px] flex-shrink-0 items-center justify-center rounded-full bg-kumi-ring/15 px-1 text-[10px] font-semibold tabular-nums text-kumi-ring">
              {topic.unreadCount > 99 ? '99+' : topic.unreadCount}
            </span>
          ) : null}
          {relTime ? (
            <span
              className={`flex-shrink-0 text-[10.5px] tabular-nums text-kumi-fg-muted/85 ${
                hasMicroMenu ? 'group-hover:hidden' : ''
              }`}
            >
              {relTime}
            </span>
          ) : null}
        </button>

        {hasMicroMenu ? (
          <button
            type="button"
            aria-label={isZh ? `话题操作 ${topic.title}` : `Topic actions ${topic.title}`}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            onClick={() =>
              setOpenMenu((prev) =>
                prev?.kind === 'topic' && prev.id === topic.id
                  ? null
                  : { kind: 'topic', id: topic.id }
              )
            }
            className={`inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING} ${
              isMenuOpen
                ? 'inline-flex'
                : 'hidden group-hover:inline-flex focus-visible:inline-flex'
            }`}
          >
            <MoreHorizontal size={13} aria-hidden="true" />
          </button>
        ) : null}

        {isMenuOpen && hasMicroMenu ? (
          <div
            role="menu"
            className="absolute end-1 top-full z-40 mt-1 w-36 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-1 shadow-kumi-md"
          >
            {onToggleTopicPin ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null)
                  void onToggleTopicPin(topic)
                }}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                {topic.pinned ? (
                  <PinOff size={12.5} className="text-kumi-fg-muted" aria-hidden="true" />
                ) : (
                  <Pin size={12.5} className="text-kumi-fg-muted" aria-hidden="true" />
                )}
                <span>
                  {topic.pinned ? (isZh ? '取消置顶' : 'Unpin') : isZh ? '置顶话题' : 'Pin topic'}
                </span>
              </button>
            ) : null}
            {onDeleteTopic ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null)
                  setConfirmDelete({ kind: 'topic', id: topic.id, label: topic.title })
                }}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-danger hover:bg-kumi-danger/10 ${KUMI_FOCUS_RING}`}
              >
                <Trash2 size={12.5} aria-hidden="true" />
                <span>{isZh ? '删除话题' : 'Delete topic'}</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <aside
      ref={sidebarRef}
      aria-label={isZh ? '工作区导航' : 'Workspace navigation'}
      className="flex h-full w-full flex-col overflow-hidden bg-kumi-bg text-kumi-fg select-none"
    >
      {/* 1. Top Brand Header */}
      <div className="flex-shrink-0 border-b border-kumi-border/75 px-2.5 pt-2.5 pb-2">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-[7px] bg-kumi-accent text-[12px] font-bold tracking-tight text-kumi-accent-fg shadow-xs"
            >
              K
            </span>
            <span className="truncate text-[13.5px] font-semibold tracking-tight text-kumi-fg">
              {workspace.name}
            </span>
            {workspace.planBadge ? (
              <span className="inline-flex flex-shrink-0 items-center whitespace-nowrap rounded-full border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 text-[9.5px] font-semibold tracking-wide text-kumi-fg-muted uppercase">
                {workspace.planBadge}
              </span>
            ) : null}
          </div>
          <div className="flex flex-shrink-0 items-center gap-1">
            <AccountStatusButton compact size="sm" rounded="md" language={language} />
            <button
              type="button"
              onClick={onCollapseSidebar}
              title={isZh ? '收起侧边栏' : 'Collapse sidebar'}
              aria-label={isZh ? '收起侧边栏' : 'Collapse sidebar'}
              className={`inline-flex h-6.5 w-6.5 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
            >
              <PanelLeftClose size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. Primary Quick Actions */}
      <div className="flex-shrink-0 space-y-0.5 px-2 pt-2 pb-1.5">
        <div data-os-nav-menu-root="" className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={openMenu?.kind === 'quick-create'}
            onClick={() =>
              setOpenMenu((prev) =>
                prev?.kind === 'quick-create' ? null : { kind: 'quick-create' }
              )
            }
            className={`flex w-full items-center justify-between gap-2 rounded-kumi-md px-2 py-1.5 text-[12.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
          >
            <span className="flex items-center gap-2">
              <span className="inline-flex h-4.5 w-4.5 items-center justify-center rounded-[5px] border border-kumi-border bg-kumi-surface text-kumi-fg shadow-xs">
                <Plus size={12} aria-hidden="true" />
              </span>
              <span>{isZh ? '新建' : 'New'}</span>
            </span>
            <ChevronDown
              size={12.5}
              className={`text-kumi-fg-muted transition-transform ${
                openMenu?.kind === 'quick-create' ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {openMenu?.kind === 'quick-create' ? (
            <div
              role="menu"
              className="absolute start-0 top-full z-40 mt-1 w-full rounded-kumi-lg border border-kumi-border bg-kumi-surface p-1 shadow-kumi-md"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => openCreateTopicModal('')}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2.5 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                <MessageSquarePlus size={13.5} className="text-kumi-fg-muted" aria-hidden="true" />
                <span>{isZh ? '新建话题' : 'New Topic'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={openCreateProjectModal}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2.5 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                <FolderPlus size={13.5} className="text-kumi-fg-muted" aria-hidden="true" />
                <span>{isZh ? '新建项目' : 'New Project'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null)
                  onQuickCreateTask()
                }}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2.5 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                <CheckSquare size={13.5} className="text-kumi-fg-muted" aria-hidden="true" />
                <span>{isZh ? '新建任务' : 'New Task'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null)
                  onQuickCreateDoc()
                }}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2.5 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
              >
                <FilePlus2 size={13.5} className="text-kumi-fg-muted" aria-hidden="true" />
                <span>{isZh ? '新建云盘文档' : 'New Drive Doc'}</span>
              </button>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onOpenSearch}
          className={`flex w-full items-center justify-between gap-2 rounded-kumi-md px-2 py-1.5 text-[12.5px] text-kumi-fg/90 transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
        >
          <span className="flex items-center gap-2">
            <Search size={14} className="text-kumi-fg-muted" aria-hidden="true" />
            <span>{isZh ? '搜索' : 'Search'}</span>
          </span>
          <kbd className="rounded border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-kumi-mono text-[10px] text-kumi-fg-muted">
            ⌘K
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => onSelectMainView('drive')}
          aria-current={mainView === 'drive' ? 'page' : undefined}
          className={`flex w-full items-center justify-between gap-2 rounded-kumi-md px-2 py-1.5 text-[12.5px] transition-colors ${KUMI_FOCUS_RING} ${
            mainView === 'drive'
              ? 'bg-kumi-surface-subtle font-medium text-kumi-fg shadow-[inset_0_0_0_1px_var(--kumi-border)]'
              : 'text-kumi-fg/90 hover:bg-kumi-surface-hover hover:text-kumi-fg'
          }`}
        >
          <span className="flex items-center gap-2">
            <HardDrive
              size={14}
              className={mainView === 'drive' ? 'text-kumi-fg' : 'text-kumi-fg-muted'}
              aria-hidden="true"
            />
            <span>{isZh ? '云盘' : 'Drive'}</span>
          </span>
          <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums text-kumi-fg-muted">
            {driveFileCount}
          </span>
        </button>
      </div>

      {/* Scrollable Projects & Topics Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {/* 3. Projects Section */}
        <section aria-label={isZh ? '项目' : 'Projects'} className="mt-2">
          <div className="flex items-center justify-between gap-1 px-1.5 py-1">
            <button
              type="button"
              onClick={() => setProjectsSectionOpen((prev) => !prev)}
              aria-expanded={projectsSectionOpen}
              className={`flex min-w-0 items-center gap-1 rounded-kumi-sm py-0.5 text-[11px] font-semibold tracking-wide text-kumi-fg-muted uppercase hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
            >
              {projectsSectionOpen ? (
                <ChevronDown size={12} aria-hidden="true" />
              ) : (
                <ChevronRight size={12} aria-hidden="true" />
              )}
              <span>{isZh ? '项目' : 'Projects'}</span>
              <span className="ms-0.5 font-normal tabular-nums text-kumi-fg-muted/80">
                {projects.length}
              </span>
            </button>
            <button
              type="button"
              onClick={openCreateProjectModal}
              title={isZh ? '新建项目' : 'Create project'}
              aria-label={isZh ? '新建项目' : 'Create project'}
              className={`inline-flex h-5 w-5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
            >
              <Plus size={13} aria-hidden="true" />
            </button>
          </div>

          {projectsSectionOpen ? (
            <div className="mt-0.5 space-y-0.5">
              {pinnedProjects.length > 0 ? (
                <div>
                  <button
                    type="button"
                    onClick={() => setPinnedProjectsOpen((prev) => !prev)}
                    aria-expanded={pinnedProjectsOpen}
                    className={`flex w-full items-center gap-1 rounded-kumi-sm px-2 py-0.5 text-[11px] text-kumi-fg-muted hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
                  >
                    {pinnedProjectsOpen ? (
                      <ChevronDown size={11} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={11} aria-hidden="true" />
                    )}
                    <span>
                      {isZh ? `置顶 ${pinnedProjects.length}` : `Pinned ${pinnedProjects.length}`}
                    </span>
                  </button>
                  {pinnedProjectsOpen ? (
                    <div className="mt-0.5 space-y-0.5">
                      {pinnedProjects.map((project) => renderProjectRow(project))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {pinnedProjects.length > 0 && regularProjects.length > 0 ? (
                <div className="my-1.5 border-t border-kumi-border/55" />
              ) : null}

              {regularProjects.length > 0 ? (
                <div className="space-y-0.5">
                  {regularProjects.map((project) => renderProjectRow(project))}
                </div>
              ) : null}

              {projects.length === 0 ? (
                <p className="px-2.5 py-1.5 text-[11.5px] text-kumi-fg-muted">
                  {isZh ? '暂无项目' : 'No projects yet'}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>

        <div className="my-2.5 border-t border-kumi-border/65" />

        {/* 4. Topics Section */}
        <section aria-label={isZh ? '话题' : 'Topics'}>
          <div className="flex items-center justify-between gap-1 px-1.5 py-1">
            <button
              type="button"
              onClick={() => setTopicsSectionOpen((prev) => !prev)}
              aria-expanded={topicsSectionOpen}
              className={`flex min-w-0 items-center gap-1 rounded-kumi-sm py-0.5 text-[11px] font-semibold tracking-wide text-kumi-fg-muted uppercase hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
            >
              {topicsSectionOpen ? (
                <ChevronDown size={12} aria-hidden="true" />
              ) : (
                <ChevronRight size={12} aria-hidden="true" />
              )}
              <span>{isZh ? '话题' : 'Topics'}</span>
              {totalUnreadCount > 0 ? (
                <span className="ms-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-kumi-ring/15 px-1 text-[10px] font-semibold tabular-nums text-kumi-ring">
                  {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
                </span>
              ) : null}
            </button>

            <div className="flex items-center gap-1">
              <div
                role="group"
                aria-label={isZh ? '话题筛选' : 'Filter topics'}
                className="inline-flex items-center rounded-full border border-kumi-border bg-kumi-surface p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setTopicFilterMode('all')}
                  aria-pressed={topicFilterMode === 'all'}
                  className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none transition-colors ${KUMI_FOCUS_RING} ${
                    topicFilterMode === 'all'
                      ? 'bg-kumi-surface-subtle font-medium text-kumi-fg'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  {isZh ? '全部' : 'All'}
                </button>
                <button
                  type="button"
                  onClick={() => setTopicFilterMode('unread')}
                  aria-pressed={topicFilterMode === 'unread'}
                  className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none transition-colors ${KUMI_FOCUS_RING} ${
                    topicFilterMode === 'unread'
                      ? 'bg-kumi-surface-subtle font-medium text-kumi-fg'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  {isZh ? '未读' : 'Unread'}
                </button>
              </div>

              <div data-os-nav-menu-root="" className="relative">
                <button
                  type="button"
                  aria-label={isZh ? '新建话题或目录' : 'New topic or folder'}
                  aria-haspopup="menu"
                  aria-expanded={openMenu?.kind === 'topics-add'}
                  onClick={() =>
                    setOpenMenu((prev) =>
                      prev?.kind === 'topics-add' ? null : { kind: 'topics-add' }
                    )
                  }
                  className={`inline-flex h-5 w-5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
                >
                  <Plus size={13} aria-hidden="true" />
                </button>
                {openMenu?.kind === 'topics-add' ? (
                  <div
                    role="menu"
                    className="absolute end-0 top-full z-40 mt-1 w-36 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-1 shadow-kumi-md"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openCreateTopicModal('')}
                      className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                    >
                      <MessageSquarePlus
                        size={12.5}
                        className="text-kumi-fg-muted"
                        aria-hidden="true"
                      />
                      <span>{isZh ? '新建话题' : 'New Topic'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={openCreateFolderModal}
                      className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                    >
                      <FolderPlus size={12.5} className="text-kumi-fg-muted" aria-hidden="true" />
                      <span>{isZh ? '新建目录' : 'New Folder'}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {selectedProject ? (
            <div className="mx-1.5 mt-1 mb-1.5 flex items-center justify-between gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 py-1 text-[11px] text-kumi-fg-muted">
              <span className="flex min-w-0 items-center gap-1.5">
                <ProjectIconBadge project={selectedProject} size="xs" />
                <span className="truncate font-medium text-kumi-fg">{selectedProject.name}</span>
              </span>
              <button
                type="button"
                onClick={() => onSelectProject(null)}
                aria-label={isZh ? '退出项目筛选' : 'Clear project filter'}
                className={`inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
              >
                <X size={11} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          {topicsSectionOpen ? (
            <div className="mt-0.5 space-y-1">
              {/* Pinned Topics */}
              {pinnedTopics.length > 0 ? (
                <div>
                  <button
                    type="button"
                    onClick={() => setPinnedTopicsOpen((prev) => !prev)}
                    aria-expanded={pinnedTopicsOpen}
                    className={`flex w-full items-center gap-1 rounded-kumi-sm px-2 py-0.5 text-[11px] text-kumi-fg-muted hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
                  >
                    {pinnedTopicsOpen ? (
                      <ChevronDown size={11} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={11} aria-hidden="true" />
                    )}
                    <span>
                      {isZh ? `置顶 ${pinnedTopics.length}` : `Pinned ${pinnedTopics.length}`}
                    </span>
                  </button>
                  {pinnedTopicsOpen ? (
                    <div className="mt-0.5 space-y-0.5">
                      {pinnedTopics.map((topic) => renderTopicRow(topic))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Custom Topic Folders */}
              {sortedFolders.map((folder) => {
                const folderTopics = topicsByFolder.get(folder.id) ?? []
                const isFolderMenuOpen = openMenu?.kind === 'folder' && openMenu.id === folder.id

                return (
                  <div key={folder.id} data-os-nav-menu-root="" className="relative">
                    <div className="group flex items-center gap-1 rounded-kumi-md px-1.5 py-0.5 hover:bg-kumi-surface-hover">
                      <button
                        type="button"
                        onClick={() => {
                          void onToggleFolder(folder)
                        }}
                        aria-expanded={!folder.collapsed}
                        className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-kumi-sm py-0.5 text-start text-[11.5px] font-medium text-kumi-fg-muted hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
                      >
                        {folder.collapsed ? (
                          <ChevronRight size={11.5} className="flex-shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown size={11.5} className="flex-shrink-0" aria-hidden="true" />
                        )}
                        {folder.collapsed ? (
                          <Folder size={12.5} className="flex-shrink-0" aria-hidden="true" />
                        ) : (
                          <FolderOpen size={12.5} className="flex-shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate">{folder.name}</span>
                        <span className="flex-shrink-0 font-normal tabular-nums text-kumi-fg-muted/75">
                          {folderTopics.length}
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-label={
                          isZh ? `目录操作 ${folder.name}` : `Folder actions ${folder.name}`
                        }
                        aria-haspopup="menu"
                        aria-expanded={isFolderMenuOpen}
                        onClick={() =>
                          setOpenMenu((prev) =>
                            prev?.kind === 'folder' && prev.id === folder.id
                              ? null
                              : { kind: 'folder', id: folder.id }
                          )
                        }
                        className={`inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-opacity hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING} ${
                          isFolderMenuOpen
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                        }`}
                      >
                        <MoreHorizontal size={13} aria-hidden="true" />
                      </button>
                    </div>

                    {isFolderMenuOpen ? (
                      <div
                        role="menu"
                        className="absolute end-1 top-7 z-40 w-40 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-1 shadow-kumi-md"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openCreateTopicModal(folder.id)}
                          className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                        >
                          <Plus size={12.5} className="text-kumi-fg-muted" aria-hidden="true" />
                          <span>{isZh ? '在此目录新建话题' : 'New topic here'}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openRenameFolderModal(folder)}
                          className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING}`}
                        >
                          <Pencil size={12.5} className="text-kumi-fg-muted" aria-hidden="true" />
                          <span>{isZh ? '重命名目录' : 'Rename folder'}</span>
                        </button>
                        <div className="my-1 border-t border-kumi-border" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenu(null)
                            setConfirmDelete({ kind: 'folder', id: folder.id, label: folder.name })
                          }}
                          className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs text-kumi-danger hover:bg-kumi-danger/10 ${KUMI_FOCUS_RING}`}
                        >
                          <Trash2 size={12.5} aria-hidden="true" />
                          <span>{isZh ? '删除目录' : 'Delete folder'}</span>
                        </button>
                      </div>
                    ) : null}

                    {!folder.collapsed ? (
                      <div className="mt-0.5 space-y-0.5">
                        {folderTopics.length > 0 ? (
                          folderTopics.map((topic) => renderTopicRow(topic, true))
                        ) : (
                          <p className="ps-6 py-1 text-[11px] text-kumi-fg-muted/75">
                            {isZh ? '暂无话题' : 'Empty folder'}
                          </p>
                        )}
                      </div>
                    ) : null}
                  </div>
                )
              })}

              {/* Other Unpinned, Unfoldered Topics */}
              {otherTopics.length > 0 ? (
                <div>
                  <button
                    type="button"
                    onClick={() => setOtherTopicsOpen((prev) => !prev)}
                    aria-expanded={otherTopicsOpen}
                    className={`flex w-full items-center gap-1 rounded-kumi-sm px-2 py-0.5 text-[11px] text-kumi-fg-muted hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
                  >
                    {otherTopicsOpen ? (
                      <ChevronDown size={11} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={11} aria-hidden="true" />
                    )}
                    <span>
                      {isZh ? `其他 ${otherTopics.length}` : `Other ${otherTopics.length}`}
                    </span>
                  </button>
                  {otherTopicsOpen ? (
                    <div className="mt-0.5 space-y-0.5">
                      {otherTopics.map((topic) => renderTopicRow(topic))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {visibleTopics.length === 0 ? (
                <p className="px-2.5 py-2 text-[11.5px] text-kumi-fg-muted">
                  {topicFilterMode === 'unread'
                    ? isZh
                      ? '暂无未读话题'
                      : 'No unread topics'
                    : isZh
                      ? '暂无话题'
                      : 'No topics yet'}
                </p>
              ) : null}

              {/* Inline + 新建 button at bottom of Topics */}
              <button
                type="button"
                onClick={() => openCreateTopicModal('')}
                className={`mt-1 flex w-full items-center gap-1.5 rounded-kumi-md px-2 py-1.5 text-[12px] text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
              >
                <Plus size={13} aria-hidden="true" />
                <span>{isZh ? '新建话题' : 'New topic'}</span>
              </button>
            </div>
          ) : null}
        </section>
      </div>

      {/* 5. Bottom 7-Icon Control Dock */}
      <nav
        aria-label={isZh ? '系统管理入口' : 'Workspace controls'}
        className="flex flex-shrink-0 items-center justify-between gap-0.5 border-t border-kumi-border bg-kumi-bg px-2 py-1.5"
      >
        {dockItems.map((item) => {
          const active = mainView === item.view
          return (
            <button
              key={item.view}
              type="button"
              onClick={() => onSelectMainView(item.view)}
              title={item.label}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className={`relative inline-flex h-8 w-8 items-center justify-center rounded-kumi-md transition-colors ${KUMI_FOCUS_RING} ${
                active
                  ? 'bg-kumi-surface-subtle text-kumi-fg shadow-[inset_0_0_0_1px_var(--kumi-border)]'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              {item.icon}
              {item.badgeTone ? (
                <span
                  aria-hidden="true"
                  className={`absolute end-1.5 top-1.5 h-1.5 w-1.5 rounded-full ring-2 ring-kumi-bg ${
                    item.badgeTone === 'danger' ? 'bg-kumi-danger' : 'bg-kumi-warning'
                  }`}
                />
              ) : null}
            </button>
          )
        })}
      </nav>

      {/* Create / Edit Project Modal */}
      <ProjectEditorModal
        language={language}
        modalState={projectModal}
        onClose={() => setProjectModal(null)}
        onCreate={onCreateProject}
        onUpdate={onUpdateProject}
        onRequestDelete={(project) => {
          setProjectModal(null)
          setConfirmDelete({ kind: 'project', id: project.id, label: project.name })
        }}
      />

      {/* Create Topic Modal */}
      <CreateTopicModal
        language={language}
        open={topicModalOpen}
        projects={sortedProjects}
        folders={sortedFolders}
        agents={agents}
        defaultProjectId={selectedProjectId ?? ''}
        defaultFolderId={topicModalDefaultFolderId}
        defaultLeadAgentId={defaultLeadAgentId}
        onClose={() => setTopicModalOpen(false)}
        onCreate={onCreateTopic}
      />

      {/* Create / Rename Folder Modal */}
      <FolderEditorModal
        language={language}
        modalState={folderModal}
        onClose={() => setFolderModal(null)}
        onCreate={onCreateFolder}
        onRename={onRenameFolder}
      />

      {/* Confirm Delete Modal */}
      <OsModal
        open={confirmDelete !== null}
        title={
          confirmDelete?.kind === 'project'
            ? isZh
              ? '删除项目'
              : 'Delete Project'
            : confirmDelete?.kind === 'folder'
              ? isZh
                ? '删除目录'
                : 'Delete Folder'
              : isZh
                ? '删除话题'
                : 'Delete Topic'
        }
        onClose={() => {
          if (!deleteBusy) setConfirmDelete(null)
        }}
        maxWidth="max-w-sm"
      >
        <p className="text-xs leading-relaxed text-kumi-fg-muted">
          {confirmDelete?.kind === 'folder'
            ? isZh
              ? `确定要删除目录「${confirmDelete.label}」吗？其中的话题将保留并移动到「其他」。`
              : `Delete folder "${confirmDelete.label}"? Topics inside will be moved to "Other".`
            : confirmDelete?.kind === 'project'
              ? isZh
                ? `确定要删除项目「${confirmDelete.label}」吗？此操作无法撤销。`
                : `Delete project "${confirmDelete.label}"? This cannot be undone.`
              : isZh
                ? `确定要删除话题「${confirmDelete?.label ?? ''}」及其全部消息吗？`
                : `Delete topic "${confirmDelete?.label ?? ''}" and all its messages?`}
        </p>
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={deleteBusy}
            onClick={() => setConfirmDelete(null)}
            className={`inline-flex h-8 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={deleteBusy}
            onClick={() => {
              void handleConfirmDelete()
            }}
            className={`inline-flex h-8 items-center rounded-kumi-md bg-kumi-danger px-3 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            {deleteBusy ? (isZh ? '删除中…' : 'Deleting…') : isZh ? '确认删除' : 'Delete'}
          </button>
        </div>
      </OsModal>
    </aside>
  )
}

function ProjectEditorModal({
  language,
  modalState,
  onClose,
  onCreate,
  onUpdate,
  onRequestDelete
}: {
  readonly language: OsLanguage
  readonly modalState: ProjectModalState | null
  readonly onClose: () => void
  readonly onCreate: LeftNavSidebarProps['onCreateProject']
  readonly onUpdate: LeftNavSidebarProps['onUpdateProject']
  readonly onRequestDelete: (project: Project) => void
}): ReactNode {
  const isZh = language === 'zh-CN'
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [iconText, setIconText] = useState('')
  const [color, setColor] = useState(PROJECT_COLOR_SWATCHES[0] ?? '#3b82f6')
  const [pinned, setPinned] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  useEffect(() => {
    if (!modalState) return
    if (modalState.mode === 'edit' && modalState.project) {
      setName(modalState.project.name)
      setDescription(modalState.project.description)
      setIconText(modalState.project.iconText)
      setColor(modalState.project.color || '#3b82f6')
      setPinned(modalState.project.pinned)
    } else {
      setName('')
      setDescription('')
      setIconText('')
      setColor(PROJECT_COLOR_SWATCHES[0] ?? '#3b82f6')
      setPinned(false)
    }
    setErrorText(null)
  }, [modalState])

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!modalState) return
    const trimmedName = name.trim()
    if (!trimmedName) {
      setErrorText(isZh ? '请输入项目名称' : 'Project name is required')
      return
    }
    setSubmitting(true)
    setErrorText(null)
    try {
      const normalizedIcon = (iconText.trim() || trimmedName.slice(0, 1)).slice(0, 2).toUpperCase()
      if (modalState.mode === 'edit' && modalState.project) {
        await onUpdate(modalState.project.id, {
          name: trimmedName,
          description: description.trim(),
          iconText: normalizedIcon,
          color,
          pinned
        })
      } else {
        await onCreate({
          name: trimmedName,
          description: description.trim(),
          iconText: normalizedIcon,
          color,
          pinned
        })
      }
      onClose()
    } catch (err) {
      // Why: surface backend validation or network errors directly in the modal instead of closing silently.
      setErrorText(err instanceof Error ? err.message : isZh ? '保存失败' : 'Failed to save')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <OsModal
      open={modalState !== null}
      title={
        modalState?.mode === 'edit'
          ? isZh
            ? '编辑项目'
            : 'Edit Project'
          : isZh
            ? '新建项目'
            : 'Create Project'
      }
      subtitle={
        isZh
          ? '项目用于组织话题、云盘文档与项目级分层记忆空间。'
          : 'Projects scope topics, Drive documents, and project-level agent memories.'
      }
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <form onSubmit={(ev) => void handleSubmit(ev)} className="space-y-3.5">
        <div className="flex items-center gap-3 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/60 px-3 py-2">
          <ProjectIconBadge
            project={{
              name: name.trim() || 'P',
              iconText: (iconText.trim() || name.trim().slice(0, 1) || 'P').toUpperCase(),
              color
            }}
            size="md"
          />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-kumi-fg">
              {name.trim() || (isZh ? '未命名项目' : 'Untitled Project')}
            </div>
            <div className="truncate text-[11px] text-kumi-fg-muted">
              {description.trim() ||
                (isZh ? '用于隔离上下文与任务看板' : 'Context & board workspace')}
            </div>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-kumi-fg">
            {isZh ? '项目名称' : 'Project Name'}
          </label>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(ev) => setName(ev.target.value)}
            placeholder={isZh ? '例如：Kumi OS 记忆专项' : 'e.g., Memory Architecture'}
            className={`h-8.5 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-kumi-fg">
            {isZh ? '简介（可选）' : 'Description (optional)'}
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(ev) => setDescription(ev.target.value)}
            placeholder={isZh ? '简要说明项目目标与协作范围…' : 'Describe project scope…'}
            className={`w-full resize-none rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-1.5 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '图标标识（1-2 字）' : 'Icon Text (1-2 chars)'}
            </label>
            <input
              type="text"
              maxLength={2}
              value={iconText}
              onChange={(ev) => setIconText(ev.target.value)}
              placeholder="K"
              className={`h-8.5 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg uppercase placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
            />
          </div>
          <div className="flex flex-col justify-between">
            <span className="text-xs font-medium text-kumi-fg">
              {isZh ? '置顶在侧边栏' : 'Pin in Sidebar'}
            </span>
            <div className="flex h-8.5 items-center gap-2">
              <OsToggleSwitch
                checked={pinned}
                onChange={setPinned}
                ariaLabel={isZh ? '置顶项目' : 'Pin project'}
              />
              <span className="text-[11.5px] text-kumi-fg-muted">
                {pinned ? (isZh ? '已置顶' : 'Pinned') : isZh ? '普通' : 'Normal'}
              </span>
            </div>
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium text-kumi-fg">
            {isZh ? '主题色标' : 'Accent Color'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {PROJECT_COLOR_SWATCHES.map((swatch) => {
              const selected = color.toLowerCase() === swatch.toLowerCase()
              return (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`${isZh ? '选择颜色' : 'Choose color'} ${swatch}`}
                  aria-pressed={selected}
                  onClick={() => setColor(swatch)}
                  className={`h-6 w-6 rounded-full transition-transform ${KUMI_FOCUS_RING} ${
                    selected
                      ? 'scale-110 ring-2 ring-kumi-ring ring-offset-2 ring-offset-kumi-surface'
                      : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              )
            })}
          </div>
        </div>

        {errorText ? (
          <p role="alert" className="text-xs text-kumi-danger">
            {errorText}
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2 pt-1">
          {modalState?.mode === 'edit' && modalState.project ? (
            <button
              type="button"
              onClick={() => {
                if (modalState.project) onRequestDelete(modalState.project)
              }}
              className={`inline-flex h-8 items-center gap-1.5 rounded-kumi-md px-2.5 text-xs font-medium text-kumi-danger hover:bg-kumi-danger/10 ${KUMI_FOCUS_RING}`}
            >
              <Trash2 size={13} aria-hidden="true" />
              <span>{isZh ? '删除' : 'Delete'}</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className={`inline-flex h-8 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting || name.trim().length === 0}
              className={`inline-flex h-8 items-center rounded-kumi-md bg-kumi-accent px-3.5 text-xs font-medium text-kumi-accent-fg hover:opacity-90 disabled:opacity-45 ${KUMI_FOCUS_RING}`}
            >
              {submitting
                ? isZh
                  ? '保存中…'
                  : 'Saving…'
                : modalState?.mode === 'edit'
                  ? isZh
                    ? '保存修改'
                    : 'Save'
                  : isZh
                    ? '创建项目'
                    : 'Create'}
            </button>
          </div>
        </div>
      </form>
    </OsModal>
  )
}

function CreateTopicModal({
  language,
  open,
  projects,
  folders,
  agents,
  defaultProjectId,
  defaultFolderId,
  defaultLeadAgentId,
  onClose,
  onCreate
}: {
  readonly language: OsLanguage
  readonly open: boolean
  readonly projects: readonly Project[]
  readonly folders: readonly TopicFolder[]
  readonly agents: readonly AgentProfile[]
  readonly defaultProjectId: string
  readonly defaultFolderId: string
  readonly defaultLeadAgentId: string
  readonly onClose: () => void
  readonly onCreate: LeftNavSidebarProps['onCreateTopic']
}): ReactNode {
  const isZh = language === 'zh-CN'
  const [title, setTitle] = useState('')
  const [projectId, setProjectId] = useState(defaultProjectId)
  const [folderId, setFolderId] = useState(defaultFolderId)
  const [leadAgentId, setLeadAgentId] = useState(defaultLeadAgentId)
  const [submitting, setSubmitting] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setTitle('')
    setProjectId(defaultProjectId)
    setFolderId(defaultFolderId)
    setLeadAgentId(defaultLeadAgentId)
    setErrorText(null)
  }, [open, defaultProjectId, defaultFolderId, defaultLeadAgentId])

  const projectOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: '', label: isZh ? '不关联项目' : 'No project' },
      ...projects.map((p) => ({ value: p.id, label: p.name }))
    ],
    [isZh, projects]
  )

  const folderOptions = useMemo<readonly OsSelectOption[]>(
    () => [
      { value: '', label: isZh ? '无目录（放入「其他」）' : 'No folder (Other)' },
      ...folders.map((f) => ({ value: f.id, label: f.name }))
    ],
    [isZh, folders]
  )

  const agentOptions = useMemo<readonly OsSelectOption[]>(
    () =>
      agents.map((a) => ({
        value: a.id,
        label: a.name,
        description: a.title,
        badge: a.roleKind === 'chief' ? (isZh ? '大总管' : 'Chief') : undefined
      })),
    [agents, isZh]
  )

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) {
      setErrorText(isZh ? '请输入话题标题' : 'Topic title is required')
      return
    }
    setSubmitting(true)
    setErrorText(null)
    try {
      await onCreate({
        title: trimmed,
        projectId: projectId || null,
        folderId: folderId || null,
        leadAgentId: leadAgentId || undefined
      })
      onClose()
    } catch (err) {
      // Why: display creation failure message inside modal so user can retry without losing form inputs.
      setErrorText(err instanceof Error ? err.message : isZh ? '创建失败' : 'Failed to create')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <OsModal
      open={open}
      title={isZh ? '新建话题' : 'New Topic'}
      subtitle={
        isZh
          ? '围绕具体目标创建一个多 Agent 协作对话话题。'
          : 'Start a focused multi-agent collaboration topic.'
      }
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <form onSubmit={(ev) => void handleSubmit(ev)} className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-kumi-fg">
            {isZh ? '话题标题' : 'Topic Title'}
          </label>
          <input
            type="text"
            autoFocus
            value={title}
            onChange={(ev) => setTitle(ev.target.value)}
            placeholder={isZh ? '例如：记忆过期策略优化' : 'e.g., Memory TTL optimization'}
            className={`h-8.5 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
        </div>

        <div>
          <span className="mb-1 block text-xs font-medium text-kumi-fg">
            {isZh ? '主控 Agent' : 'Lead Agent'}
          </span>
          <OsSelect
            value={leadAgentId}
            options={agentOptions}
            onChange={setLeadAgentId}
            ariaLabel={isZh ? '选择主控 Agent' : 'Select lead agent'}
            className="w-full"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '关联项目' : 'Project'}
            </span>
            <OsSelect
              value={projectId}
              options={projectOptions}
              onChange={setProjectId}
              ariaLabel={isZh ? '选择关联项目' : 'Select project'}
              className="w-full"
            />
          </div>
          <div>
            <span className="mb-1 block text-xs font-medium text-kumi-fg">
              {isZh ? '所属目录' : 'Folder'}
            </span>
            <OsSelect
              value={folderId}
              options={folderOptions}
              onChange={setFolderId}
              ariaLabel={isZh ? '选择所属目录' : 'Select folder'}
              className="w-full"
            />
          </div>
        </div>

        {errorText ? (
          <p role="alert" className="text-xs text-kumi-danger">
            {errorText}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className={`inline-flex h-8 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={submitting || title.trim().length === 0}
            className={`inline-flex h-8 items-center rounded-kumi-md bg-kumi-accent px-3.5 text-xs font-medium text-kumi-accent-fg hover:opacity-90 disabled:opacity-45 ${KUMI_FOCUS_RING}`}
          >
            {submitting ? (isZh ? '创建中…' : 'Creating…') : isZh ? '创建话题' : 'Create Topic'}
          </button>
        </div>
      </form>
    </OsModal>
  )
}

function FolderEditorModal({
  language,
  modalState,
  onClose,
  onCreate,
  onRename
}: {
  readonly language: OsLanguage
  readonly modalState: FolderModalState | null
  readonly onClose: () => void
  readonly onCreate: LeftNavSidebarProps['onCreateFolder']
  readonly onRename: LeftNavSidebarProps['onRenameFolder']
}): ReactNode {
  const isZh = language === 'zh-CN'
  const [name, setName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  useEffect(() => {
    if (!modalState) return
    setName(modalState.mode === 'rename' && modalState.folder ? modalState.folder.name : '')
    setErrorText(null)
  }, [modalState])

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!modalState) return
    const trimmed = name.trim()
    if (!trimmed) {
      setErrorText(isZh ? '请输入目录名称' : 'Folder name is required')
      return
    }
    setSubmitting(true)
    setErrorText(null)
    try {
      if (modalState.mode === 'rename' && modalState.folder) {
        await onRename(modalState.folder, trimmed)
      } else {
        await onCreate(trimmed)
      }
      onClose()
    } catch (err) {
      // Why: keep folder dialog open and surface error details when API request rejects.
      setErrorText(err instanceof Error ? err.message : isZh ? '操作失败' : 'Operation failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <OsModal
      open={modalState !== null}
      title={
        modalState?.mode === 'rename'
          ? isZh
            ? '重命名目录'
            : 'Rename Folder'
          : isZh
            ? '新建话题目录'
            : 'New Topic Folder'
      }
      onClose={onClose}
      maxWidth="max-w-sm"
    >
      <form onSubmit={(ev) => void handleSubmit(ev)} className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-kumi-fg">
            {isZh ? '目录名称' : 'Folder Name'}
          </label>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(ev) => setName(ev.target.value)}
            placeholder={isZh ? '例如：专项优化' : 'e.g., Focused Sprints'}
            className={`h-8.5 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 ${KUMI_FOCUS_RING}`}
          />
        </div>

        {errorText ? (
          <p role="alert" className="text-xs text-kumi-danger">
            {errorText}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className={`inline-flex h-8 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover disabled:opacity-50 ${KUMI_FOCUS_RING}`}
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={submitting || name.trim().length === 0}
            className={`inline-flex h-8 items-center rounded-kumi-md bg-kumi-accent px-3.5 text-xs font-medium text-kumi-accent-fg hover:opacity-90 disabled:opacity-45 ${KUMI_FOCUS_RING}`}
          >
            {submitting
              ? isZh
                ? '保存中…'
                : 'Saving…'
              : modalState?.mode === 'rename'
                ? isZh
                  ? '保存'
                  : 'Save'
                : isZh
                  ? '创建目录'
                  : 'Create'}
          </button>
        </div>
      </form>
    </OsModal>
  )
}
