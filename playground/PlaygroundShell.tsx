// Production-grade @jeryfan/kumi Component Library Documentation Site shell dogfooding SidebarWorkbench, TreeView, CommandPalette (with bottom scope bar), DocsHomePage, and ComponentDocPage (playground-only).
import {
  CommandPalette,
  type CommandItem,
  type CommandPaletteScope
} from '@jeryfan/kumi/command-palette'
import { TreeView, type TreeNodeData } from '@jeryfan/kumi/tree-view'
import { SidebarWorkbench, WorkbenchCanvas, WorkbenchSidebar } from '@jeryfan/kumi/workbench'
import {
  Blocks,
  BookOpen,
  Bot,
  ChevronRight,
  Code2,
  Eye,
  Languages,
  Moon,
  Palette,
  PanelLeft,
  PanelLeftClose,
  Search,
  Sun
} from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  COMPONENT_CATALOG,
  DOMAIN_GROUPS,
  getCatalogItem,
  type ComponentDemoId,
  type ComponentDomainId
} from './catalog.js'
import { ComponentDocPage } from './ComponentDocPage.js'
import { AiSuiteDemo } from './demos/AiDemos.js'
import { CanvasDemo } from './demos/CanvasDemo.js'
import { CodeEditorDemo, MarkdownEditorDemo, PropertyInspectorDemo } from './demos/EditorDemos.js'
import { ElementPickerDemo } from './demos/ElementPickerDemo.js'
import { ImageAnnotatorDemo } from './demos/ImageAnnotatorDemo.js'
import { WorkflowCanvasDemo } from './demos/WorkflowStudioDemo.js'
import {
  ChatThreadDemo,
  CommandPaletteDemo,
  ContentDemo,
  PanelGroupDemo,
  TabGroupDemo,
  TreeViewDemo,
  WorkbenchDemo
} from './demos/ShellDemos.js'
import {
  FileViewerDemo,
  JsonViewerDemo,
  LogViewerDemo,
  TraceViewerDemo
} from './demos/ViewerDemos.js'
import { DocsHomePage } from './DocsHomePage.js'
import { useStudioSettings } from './studioSettings.js'
import { ThemeControlsPanel } from './ThemeControlsPanel.js'

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45 focus-visible:ring-offset-1 focus-visible:ring-offset-kumi-surface'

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
    case 'tree-view':
      return <TreeViewDemo />
    case 'command-palette':
      return <CommandPaletteDemo />
    case 'chat-thread':
      return <ChatThreadDemo />
    case 'element-picker':
      return <ElementPickerDemo />
    case 'file-viewer':
      return <FileViewerDemo />
    case 'log-viewer':
      return <LogViewerDemo />
    case 'json-viewer':
      return <JsonViewerDemo />
    case 'trace-viewer':
      return <TraceViewerDemo />
    case 'image-annotator':
      return <ImageAnnotatorDemo />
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
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [themePanelOpen, setThemePanelOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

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

  const navTreeNodes = useMemo<readonly TreeNodeData[]>(
    () => [
      {
        id: 'overview',
        label: isZh ? '总览 · Overview' : 'Overview & Quick Start',
        icon: <BookOpen size={13.5} aria-hidden="true" />
      },
      ...DOMAIN_GROUPS.map((group) => {
        const domainItems = COMPONENT_CATALOG.filter((item) => item.domain === group.id)
        return {
          id: `domain:${group.id}`,
          label: isZh ? group.labelZh : group.labelEn,
          icon: <DomainIcon domain={group.id} />,
          badge: String(domainItems.length),
          children: domainItems.map((item) => ({
            id: item.id,
            label: isZh ? `${item.title} · ${item.titleZh}` : item.title
          }))
        }
      })
    ],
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
        label: isZh ? '文档总览 · Overview' : 'Documentation Overview',
        subtitle: isZh
          ? '快速安装、9 套主题预设与子路径导出矩阵'
          : 'Quick install, theme presets, and subpath matrix',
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

  const selectedTreeIds = useMemo<readonly string[]>(
    () => [activeItem ? activeItem.id : 'overview'],
    [activeItem]
  )

  const activeDomainMeta = activeItem ? DOMAIN_GROUPS.find((g) => g.id === activeItem.domain) : null

  return (
    <div className="flex h-full w-full overflow-hidden bg-kumi-bg text-kumi-fg">
      <SidebarWorkbench
        surface="flat"
        className="h-full w-full"
        rightPanelOpen={themePanelOpen}
        onRightPanelOpenChange={setThemePanelOpen}
        defaultRightPanelWidth={288}
        rightPanelMinWidth={256}
        rightPanelMaxWidth={368}
        rightPanelResizable
        rightPanelResizeLabel={isZh ? '调整主题面板宽度' : 'Resize theme studio'}
        rightPanelLabel={isZh ? '主题与环境调试面板' : 'Theme studio'}
        sidebar={
          <WorkbenchSidebar
            open={sidebarOpen}
            defaultWidth={260}
            minWidth={220}
            maxWidth={340}
            resizable
            ariaLabel={isZh ? '组件文档导航' : 'Documentation navigation'}
            resizeLabel={isZh ? '调整文档导航宽度' : 'Resize navigation sidebar'}
          >
            <div className="flex h-full min-h-0 flex-col bg-kumi-bg select-none">
              <div className="flex h-12 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border px-3">
                <button
                  type="button"
                  onClick={onGoHome}
                  className={`flex min-w-0 items-center gap-2 rounded-kumi-sm px-1 py-0.5 text-start transition-opacity hover:opacity-85 ${FOCUS_RING}`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-[7px] bg-kumi-accent text-xs font-bold text-kumi-accent-fg"
                  >
                    K
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold tracking-tight text-kumi-fg">
                      @jeryfan/kumi
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  title={isZh ? '收起导航栏' : 'Collapse sidebar'}
                  aria-label={isZh ? '收起导航栏' : 'Collapse sidebar'}
                  className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
                >
                  <PanelLeftClose size={15} aria-hidden="true" />
                </button>
              </div>

              <div className="flex-shrink-0 px-2.5 pt-2.5 pb-1.5">
                <button
                  type="button"
                  onClick={() => setPaletteOpen(true)}
                  className={`flex h-8 w-full items-center justify-between gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:text-kumi-fg ${FOCUS_RING}`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Search size={13} aria-hidden="true" />
                    <span>{isZh ? '搜索文档与组件…' : 'Search docs…'}</span>
                  </span>
                  <kbd className="rounded border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px]">
                    ⌘K
                  </kbd>
                </button>
              </div>

              {/* Navigation Tree dogfooding @jeryfan/kumi/tree-view */}
              <div className="min-h-0 flex-1 overflow-hidden px-1.5 py-1">
                <TreeView
                  nodes={navTreeNodes}
                  defaultExpandedIds={[
                    'domain:shell',
                    'domain:viewers',
                    'domain:editors',
                    'domain:ai'
                  ]}
                  selectionMode="single"
                  selectedIds={selectedTreeIds}
                  onSelectedIdsChange={(ids) => {
                    const nextId = ids[0]
                    if (!nextId || nextId.startsWith('domain:')) return
                    if (nextId === 'overview') {
                      onGoHome()
                      return
                    }
                    const found = COMPONENT_CATALOG.find((item) => item.id === nextId)
                    if (found) onSelectComponent(found.id)
                  }}
                  onActivate={(node) => {
                    if (node.id === 'overview') {
                      onGoHome()
                      return
                    }
                    const found = COMPONENT_CATALOG.find((item) => item.id === node.id)
                    if (found) onSelectComponent(found.id)
                  }}
                  className="h-full border-0 bg-transparent"
                />
              </div>

              <div className="flex flex-shrink-0 items-center justify-between border-t border-kumi-border px-3 py-2 text-[11px] text-kumi-fg-muted">
                <span>React 19 · ESM</span>
                <span className="font-mono">27 components</span>
              </div>
            </div>
          </WorkbenchSidebar>
        }
        rightPanel={<ThemeControlsPanel onClose={() => setThemePanelOpen(false)} />}
      >
        <WorkbenchCanvas className="flex h-full min-h-0 flex-col bg-kumi-bg">
          {/* Clean Editorial Docs Top Bar */}
          <header className="flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-4">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              {!sidebarOpen ? (
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  title={isZh ? '展开导航栏' : 'Expand sidebar'}
                  aria-label={isZh ? '展开导航栏' : 'Expand sidebar'}
                  className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
                >
                  <PanelLeft size={15} aria-hidden="true" />
                </button>
              ) : null}

              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={onGoHome}
                  className={`rounded-kumi-sm px-1.5 py-0.5 font-medium transition-colors ${FOCUS_RING} ${
                    activeItem ? 'text-kumi-fg-muted hover:text-kumi-fg' : 'text-kumi-fg'
                  }`}
                >
                  {isZh ? '组件文档' : 'Docs'}
                </button>
                {activeItem && activeDomainMeta ? (
                  <>
                    <ChevronRight
                      size={12}
                      className="flex-shrink-0 text-kumi-fg-muted/60"
                      aria-hidden="true"
                    />
                    <span className="hidden truncate text-kumi-fg-muted sm:inline">
                      {isZh ? activeDomainMeta.labelZh : activeDomainMeta.labelEn}
                    </span>
                    <ChevronRight
                      size={12}
                      className="hidden flex-shrink-0 text-kumi-fg-muted/60 sm:inline"
                      aria-hidden="true"
                    />
                    <span className="truncate font-semibold text-kumi-fg">{activeItem.title}</span>
                  </>
                ) : null}
              </nav>
            </div>

            <div className="flex flex-shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => updateSettings({ language: isZh ? 'en-US' : 'zh-CN' })}
                title={isZh ? 'Switch to English' : '切换中文'}
                aria-label={isZh ? 'Switch to English' : '切换中文'}
                className={`inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
              >
                <Languages size={13} aria-hidden="true" />
                <span>{isZh ? 'EN' : '中文'}</span>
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
                className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
              >
                {resolvedTheme === 'dark' ? (
                  <Sun size={14} aria-hidden="true" />
                ) : (
                  <Moon size={14} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                aria-pressed={themePanelOpen}
                onClick={() => setThemePanelOpen((v) => !v)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-sm border px-2.5 text-xs font-medium transition-colors ${FOCUS_RING} ${
                  themePanelOpen
                    ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <Palette size={13} aria-hidden="true" />
                <span className="hidden sm:inline">{isZh ? '主题' : 'Theme'}</span>
              </button>
            </div>
          </header>

          {/* Main Docs Surface */}
          <main className="min-h-0 flex-1 overflow-hidden">
            {activeItem ? (
              <ComponentDocPage
                item={activeItem}
                stage={renderComponentStage(activeItem.id)}
                onSelectComponent={onSelectComponent}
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

      {/* Global CommandPalette showcasing our bottom scope filter bar */}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={paletteItems}
        scopes={paletteScopes}
        labels={{
          searchPlaceholder: isZh
            ? '搜索全部 27 个组件、子路径或按 Ctrl+Tab 切换领域…'
            : 'Search all 27 components, subpaths, or press Ctrl+Tab to switch domains…'
        }}
      />
    </div>
  )
}
