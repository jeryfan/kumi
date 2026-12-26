// Serene @jeryfan/kumi Playground shell with a single 48px unified topbar, quiet 248px navigation sidebar, CommandPalette, and Theme Studio drawer (playground-only).
import {
  CommandPalette,
  type CommandItem,
  type CommandPaletteScope
} from '@jeryfan/kumi/command-palette'
import { SidebarWorkbench, WorkbenchCanvas, WorkbenchSidebar } from '@jeryfan/kumi/workbench'
import {
  Blocks,
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  Code2,
  Copy,
  Eye,
  Moon,
  Palette,
  PanelLeft,
  Search,
  Sun
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  COMPONENT_CATALOG,
  DOMAIN_GROUPS,
  getCatalogItem,
  type ComponentDemoId,
  type ComponentDomainId
} from './catalog.js'
import { ComponentDocPage, type ComponentDocTab } from './ComponentDocPage.js'
import { AiSuiteDemo } from './demos/AiDemos.js'
import { AnnotatorDemo } from './demos/AnnotatorDemo.js'
import { CanvasDemo } from './demos/CanvasDemo.js'
import { CodeEditorDemo, MarkdownEditorDemo, PropertyInspectorDemo } from './demos/EditorDemos.js'
import {
  ChatThreadDemo,
  CommandPaletteDemo,
  ContentDemo,
  PanelGroupDemo,
  TabGroupDemo,
  WorkbenchDemo
} from './demos/ShellDemos.js'
import {
  FileViewerDemo,
  JsonViewerDemo,
  LogViewerDemo,
  TraceViewerDemo
} from './demos/ViewerDemos.js'
import { WorkflowCanvasDemo } from './demos/WorkflowStudioDemo.js'
import { COMPONENT_DOCS_META } from './docsMeta.js'
import { DocsHomePage } from './DocsHomePage.js'
import { useStudioSettings } from './studioSettings.js'
import { ThemeControlsPanel } from './ThemeControlsPanel.js'

const SOFT_FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/25'

const GHOST_ICON_BTN = `inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${SOFT_FOCUS}`

const SIDEBAR_DOMAIN_LABEL_ZH: Readonly<Record<ComponentDomainId, string>> = {
  shell: '工作台壳',
  viewers: '文件浏览',
  editors: '编辑与画布',
  ai: 'AI 套件'
}

const DOC_TABS: readonly {
  readonly id: ComponentDocTab
  readonly labelEn: string
  readonly labelZh: string
}[] = [
  { id: 'preview', labelEn: 'Preview', labelZh: '预览' },
  { id: 'code', labelEn: 'Code', labelZh: '代码' },
  { id: 'api', labelEn: 'API', labelZh: 'API' }
]

function DomainIcon({ domain }: { readonly domain: ComponentDomainId }): ReactNode {
  switch (domain) {
    case 'shell':
      return <Blocks size={13} aria-hidden="true" />
    case 'viewers':
      return <Eye size={13} aria-hidden="true" />
    case 'editors':
      return <Code2 size={13} aria-hidden="true" />
    case 'ai':
      return <Bot size={13} aria-hidden="true" />
  }
}

function renderComponentStage(id: ComponentDemoId): ReactNode {
  switch (id) {
    case 'tab-group':
      return <TabGroupDemo />
    case 'panel-group':
      return <PanelGroupDemo />
    case 'workbench':
      return <WorkbenchDemo />
    case 'content':
      return <ContentDemo />
    case 'command-palette':
      return <CommandPaletteDemo />
    case 'chat-thread':
      return <ChatThreadDemo />
    case 'annotator':
      return <AnnotatorDemo />
    case 'file-viewer':
      return <FileViewerDemo />
    case 'log-viewer':
      return <LogViewerDemo />
    case 'json-viewer':
      return <JsonViewerDemo />
    case 'trace-viewer':
      return <TraceViewerDemo />
    case 'canvas':
      return <CanvasDemo />
    case 'workflow':
      return <WorkflowCanvasDemo />
    case 'code-editor':
      return <CodeEditorDemo />
    case 'markdown-editor':
      return <MarkdownEditorDemo />
    case 'inspector':
      return <PropertyInspectorDemo />
    case 'ai':
      return <AiSuiteDemo />
  }
}

export interface PlaygroundShellProps {
  /** Undefined renders the Docs Overview home page; a ComponentDemoId renders its structured doc page. */
  readonly componentId?: string
  readonly onGoHome: () => void
  readonly onSelectComponent: (id: ComponentDemoId) => void
}

export function PlaygroundShell({
  componentId,
  onGoHome,
  onSelectComponent
}: PlaygroundShellProps): ReactNode {
  const { settings, resolvedTheme, updateSettings } = useStudioSettings()
  const isZh = settings.language === 'zh-CN'

  const activeItem = componentId ? getCatalogItem(componentId) : null
  const activeMeta = activeItem ? COMPONENT_DOCS_META[activeItem.id] : null

  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [themePanelOpen, setThemePanelOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [activeDocTab, setActiveDocTab] = useState<ComponentDocTab>('preview')
  const [copiedImport, setCopiedImport] = useState(false)
  const [expandedDomains, setExpandedDomains] = useState<
    Readonly<Record<ComponentDomainId, boolean>>
  >({
    shell: true,
    viewers: true,
    editors: true,
    ai: true
  })
  const copyTimerRef = useRef<number | null>(null)
  const activeDomain = activeItem?.domain

  useEffect(() => {
    setActiveDocTab('preview')
    setCopiedImport(false)
  }, [componentId])

  useEffect(() => {
    if (!activeDomain) return
    setExpandedDomains((prev) => (prev[activeDomain] ? prev : { ...prev, [activeDomain]: true }))
  }, [activeDomain])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault()
        setPaletteOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handleCopyImport = () => {
    if (!activeMeta || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return
    void navigator.clipboard
      .writeText(activeMeta.importStatement)
      .then(() => {
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current)
        }
        setCopiedImport(true)
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedImport(false)
          copyTimerRef.current = null
        }, 1400)
      })
      .catch(() => {
        // Why: clipboard write may be rejected in restricted preview contexts.
      })
  }

  const navDomainGroups = useMemo(
    () =>
      DOMAIN_GROUPS.map((group) => ({
        id: group.id,
        label: isZh ? SIDEBAR_DOMAIN_LABEL_ZH[group.id] : group.labelEn,
        items: COMPONENT_CATALOG.filter((item) => item.domain === group.id)
      })),
    [isZh]
  )

  const paletteScopes = useMemo<readonly CommandPaletteScope[]>(
    () => [
      { id: 'all', label: isZh ? '全部' : 'All', badge: COMPONENT_CATALOG.length + 1 },
      {
        id: 'shell',
        label: 'Shell',
        badge: COMPONENT_CATALOG.filter((c) => c.domain === 'shell').length
      },
      {
        id: 'viewers',
        label: 'Viewers',
        badge: COMPONENT_CATALOG.filter((c) => c.domain === 'viewers').length
      },
      {
        id: 'editors',
        label: 'Editors',
        badge: COMPONENT_CATALOG.filter((c) => c.domain === 'editors').length
      },
      {
        id: 'ai',
        label: 'AI',
        badge: COMPONENT_CATALOG.filter((c) => c.domain === 'ai').length
      }
    ],
    [isZh]
  )

  const paletteItems = useMemo<readonly CommandItem[]>(
    () => [
      {
        id: 'overview',
        label: isZh ? '概览 · Overview' : 'Overview',
        subtitle: isZh ? '快速安装与全领域组件目录' : 'Quick install and component directory',
        group: isZh ? '开始使用' : 'Getting Started',
        scope: 'all',
        icon: <BookOpen size={14} aria-hidden="true" />,
        onSelect: onGoHome
      },
      ...COMPONENT_CATALOG.map((item) => ({
        id: item.id,
        label: isZh ? `${item.title} · ${item.titleZh}` : item.title,
        subtitle: isZh ? item.summaryZh : item.summaryEn,
        group: DOMAIN_GROUPS.find((g) => g.id === item.domain)?.[isZh ? 'labelZh' : 'labelEn'],
        scope: item.domain,
        keywords: [...item.keywords, item.subpath],
        icon: <DomainIcon domain={item.domain} />,
        onSelect: () => onSelectComponent(item.id)
      }))
    ],
    [isZh, onGoHome, onSelectComponent]
  )

  return (
    <div className="flex h-full w-full overflow-hidden bg-kumi-bg text-kumi-fg">
      <SidebarWorkbench
        surface="flat"
        className="h-full w-full"
        rightPanelOpen={themePanelOpen}
        onRightPanelOpenChange={setThemePanelOpen}
        defaultRightPanelWidth={288}
        rightPanelMinWidth={260}
        rightPanelMaxWidth={368}
        rightPanelResizable
        rightPanelResizeLabel={isZh ? '调整主题面板宽度' : 'Resize theme studio'}
        rightPanelLabel={isZh ? '主题与环境调试面板' : 'Theme studio'}
        sidebar={
          <WorkbenchSidebar
            open={sidebarOpen}
            defaultWidth={248}
            minWidth={212}
            maxWidth={320}
            resizable
            ariaLabel={isZh ? '组件文档导航' : 'Documentation navigation'}
            resizeLabel={isZh ? '调整文档导航宽度' : 'Resize navigation sidebar'}
          >
            <div className="flex h-full min-h-0 flex-col bg-kumi-bg select-none">
              {/* Quiet Brand Header aligned to 48px topbar */}
              <div className="flex h-12 shrink-0 items-center justify-between px-3">
                <button
                  type="button"
                  onClick={onGoHome}
                  className={`flex min-w-0 items-center gap-2 rounded-md px-1 py-1 text-start transition-opacity hover:opacity-85 ${SOFT_FOCUS}`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-[6px] bg-kumi-fg text-[11px] font-bold tracking-tight text-kumi-bg"
                  >
                    K
                  </span>
                  <span className="truncate text-[13.5px] font-semibold tracking-tight text-kumi-fg">
                    Kumi
                  </span>
                  <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.25 font-mono text-[10px] font-medium text-kumi-fg-muted">
                    v0.1
                  </span>
                </button>
              </div>

              {/* Sleek Hairline Search Trigger */}
              <div className="shrink-0 px-2.5 pb-2">
                <button
                  type="button"
                  onClick={() => setPaletteOpen(true)}
                  className={`flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-kumi-border/60 bg-kumi-surface-subtle/60 px-2.5 text-[12px] text-kumi-fg-muted transition-colors hover:border-kumi-border hover:bg-kumi-surface-subtle hover:text-kumi-fg ${SOFT_FOCUS}`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Search size={13} className="opacity-75" aria-hidden="true" />
                    <span>{isZh ? '搜索…' : 'Search…'}</span>
                  </span>
                  <kbd className="rounded border border-kumi-border/65 bg-kumi-surface/85 px-1.5 py-0.25 font-mono text-[10px] text-kumi-fg-muted/85">
                    ⌘K
                  </kbd>
                </button>
              </div>

              {/* Quiet Linear/Codex Collapsible Navigation */}
              <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
                <nav
                  aria-label={isZh ? '组件目录' : 'Component directory'}
                  className="flex flex-col gap-0.5 text-[12.5px]"
                >
                  <button
                    type="button"
                    onClick={onGoHome}
                    aria-current={activeItem === null ? 'page' : undefined}
                    className={`flex h-[30px] w-full items-center gap-2 rounded-[7px] px-2 text-start transition-colors ${SOFT_FOCUS} ${
                      activeItem === null
                        ? 'bg-kumi-fg/[0.075] font-medium text-kumi-fg dark:bg-kumi-fg/10'
                        : 'text-kumi-fg-muted hover:bg-kumi-fg/[0.045] hover:text-kumi-fg dark:hover:bg-kumi-fg/[0.055]'
                    }`}
                  >
                    <BookOpen size={13} className="shrink-0 opacity-80" aria-hidden="true" />
                    <span className="truncate">{isZh ? '概览' : 'Overview'}</span>
                  </button>

                  {navDomainGroups.map((group) => {
                    const expanded = expandedDomains[group.id]
                    const listId = `kumi-pg-nav-group-${group.id}`
                    return (
                      <div key={group.id} className="mt-1">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={listId}
                          onClick={() =>
                            setExpandedDomains((prev) => ({
                              ...prev,
                              [group.id]: !prev[group.id]
                            }))
                          }
                          className={`flex h-[30px] w-full items-center gap-1.5 rounded-[7px] px-1.5 text-start text-kumi-fg-muted transition-colors hover:bg-kumi-fg/[0.045] hover:text-kumi-fg dark:hover:bg-kumi-fg/[0.055] ${SOFT_FOCUS}`}
                        >
                          <ChevronRight
                            size={12}
                            aria-hidden="true"
                            className={`shrink-0 opacity-65 transition-transform duration-150 ${
                              expanded ? 'rotate-90' : 'rtl:rotate-180'
                            }`}
                          />
                          <span className="inline-flex shrink-0 items-center opacity-80">
                            <DomainIcon domain={group.id} />
                          </span>
                          <span className="min-w-0 flex-1 truncate font-medium text-kumi-fg/85">
                            {group.label}
                          </span>
                          <span className="shrink-0 px-1 font-mono text-[10px] text-kumi-fg-muted/65">
                            {group.items.length}
                          </span>
                        </button>

                        {expanded ? (
                          <ul id={listId} className="mt-0.5 flex flex-col gap-0.5 ps-4">
                            {group.items.map((item) => {
                              const isActive = activeItem?.id === item.id
                              return (
                                <li key={item.id}>
                                  <button
                                    type="button"
                                    onClick={() => onSelectComponent(item.id)}
                                    aria-current={isActive ? 'page' : undefined}
                                    className={`flex h-[30px] w-full items-center rounded-[7px] px-2.5 text-start transition-colors ${SOFT_FOCUS} ${
                                      isActive
                                        ? 'bg-kumi-fg/[0.075] font-medium text-kumi-fg dark:bg-kumi-fg/10'
                                        : 'text-kumi-fg-muted hover:bg-kumi-fg/[0.045] hover:text-kumi-fg dark:hover:bg-kumi-fg/[0.055]'
                                    }`}
                                  >
                                    <span className="truncate">{item.title}</span>
                                  </button>
                                </li>
                              )
                            })}
                          </ul>
                        ) : null}
                      </div>
                    )
                  })}
                </nav>
              </div>

              <div className="flex shrink-0 items-center justify-between border-t border-kumi-border/60 px-3.5 py-2 text-[10.5px] text-kumi-fg-muted/75">
                <span>@jeryfan/kumi</span>
                <span className="font-mono">25 modules</span>
              </div>
            </div>
          </WorkbenchSidebar>
        }
        rightPanel={<ThemeControlsPanel onClose={() => setThemePanelOpen(false)} />}
      >
        <WorkbenchCanvas className="flex h-full min-h-0 flex-col bg-kumi-bg">
          {/* ONE Serene 48px Unified Topbar */}
          <header className="grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-kumi-border/75 bg-kumi-surface/85 px-3 backdrop-blur-md">
            {/* Left Zone: Sidebar toggle + Title + Subpath copy chip */}
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                aria-pressed={sidebarOpen}
                title={
                  sidebarOpen
                    ? isZh
                      ? '收起侧栏'
                      : 'Collapse sidebar'
                    : isZh
                      ? '展开侧栏'
                      : 'Expand sidebar'
                }
                aria-label={
                  sidebarOpen
                    ? isZh
                      ? '收起侧栏'
                      : 'Collapse sidebar'
                    : isZh
                      ? '展开侧栏'
                      : 'Expand sidebar'
                }
                className={GHOST_ICON_BTN}
              >
                <PanelLeft size={15} aria-hidden="true" />
              </button>

              {activeItem && activeMeta ? (
                <div className="flex min-w-0 items-center gap-2">
                  <h1 className="truncate text-[13.5px] font-semibold tracking-tight text-kumi-fg">
                    {activeItem.title}
                  </h1>
                  <button
                    type="button"
                    onClick={handleCopyImport}
                    title={activeMeta.importStatement}
                    aria-label={
                      copiedImport
                        ? isZh
                          ? '已复制导入语句'
                          : 'Copied import statement'
                        : isZh
                          ? `复制 ${activeMeta.importStatement}`
                          : `Copy ${activeMeta.importStatement}`
                    }
                    className={`group hidden h-6 max-w-[230px] items-center gap-1.5 rounded-md px-2 font-mono text-[11px] text-kumi-fg-muted/85 transition-colors hover:bg-kumi-surface-subtle hover:text-kumi-fg md:inline-flex ${SOFT_FOCUS}`}
                  >
                    <span className="truncate">{activeItem.subpath}</span>
                    {copiedImport ? (
                      <Check
                        size={11.5}
                        className="shrink-0 text-kumi-success"
                        aria-hidden="true"
                      />
                    ) : (
                      <Copy
                        size={11.5}
                        className="shrink-0 opacity-0 transition-opacity group-hover:opacity-75 group-focus-visible:opacity-75"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </div>
              ) : (
                <h1 className="truncate text-[13.5px] font-semibold tracking-tight text-kumi-fg">
                  {isZh ? '概览' : 'Overview'}
                </h1>
              )}
            </div>

            {/* Center Zone: Codex/Linear Segmented Pill (Component Routes Only) */}
            <div className="flex items-center justify-center">
              {activeItem ? (
                <div
                  role="tablist"
                  aria-label={isZh ? '文档视图切换' : 'Documentation view'}
                  className="inline-flex items-center rounded-lg border border-kumi-border/50 bg-kumi-surface-subtle/80 p-0.5"
                >
                  {DOC_TABS.map((tab) => {
                    const active = activeDocTab === tab.id
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveDocTab(tab.id)}
                        className={`inline-flex h-6.5 items-center justify-center rounded-[6px] px-2.5 text-[11.5px] font-medium transition-all ${SOFT_FOCUS} ${
                          active
                            ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                            : 'text-kumi-fg-muted hover:text-kumi-fg'
                        }`}
                      >
                        {isZh ? tab.labelZh : tab.labelEn}
                      </button>
                    )
                  })}
                </div>
              ) : null}
            </div>

            {/* Right Zone: Minimal Quiet Ghost Icon Buttons */}
            <div className="flex items-center justify-end gap-0.5">
              <button
                type="button"
                onClick={() => updateSettings({ language: isZh ? 'en-US' : 'zh-CN' })}
                title={isZh ? 'Switch to English' : '切换中文'}
                aria-label={isZh ? 'Switch to English' : '切换中文'}
                className={`inline-flex h-7 items-center justify-center rounded-md px-2 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${SOFT_FOCUS}`}
              >
                {isZh ? 'EN' : '中'}
              </button>

              <button
                type="button"
                onClick={() =>
                  updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })
                }
                title={
                  resolvedTheme === 'dark'
                    ? isZh
                      ? '浅色模式'
                      : 'Light mode'
                    : isZh
                      ? '深色模式'
                      : 'Dark mode'
                }
                aria-label={
                  resolvedTheme === 'dark'
                    ? isZh
                      ? '浅色模式'
                      : 'Light mode'
                    : isZh
                      ? '深色模式'
                      : 'Dark mode'
                }
                className={GHOST_ICON_BTN}
              >
                {resolvedTheme === 'dark' ? (
                  <Sun size={14.5} aria-hidden="true" />
                ) : (
                  <Moon size={14.5} aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                aria-pressed={themePanelOpen}
                onClick={() => setThemePanelOpen((v) => !v)}
                title={isZh ? '主题工作室' : 'Theme studio'}
                aria-label={isZh ? '主题工作室' : 'Theme studio'}
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors ${SOFT_FOCUS} ${
                  themePanelOpen
                    ? 'bg-kumi-surface-subtle text-kumi-fg'
                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <Palette size={14.5} aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Unobstructed Main Surface */}
          <main className="min-h-0 flex-1 overflow-hidden">
            {activeItem ? (
              <ComponentDocPage
                item={activeItem}
                stage={renderComponentStage(activeItem.id)}
                activeTab={activeDocTab}
              />
            ) : (
              <DocsHomePage
                onSelectComponent={onSelectComponent}
                onOpenCommandPalette={() => setPaletteOpen(true)}
              />
            )}
          </main>
        </WorkbenchCanvas>
      </SidebarWorkbench>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={paletteItems}
        scopes={paletteScopes}
        labels={{
          searchPlaceholder: isZh
            ? '搜索组件、子路径或按 Ctrl+Tab 切换领域…'
            : 'Search components, subpaths, or press Ctrl+Tab to switch domains…'
        }}
      />
    </div>
  )
}
