// Pure-frontend @jeryfan/kumi Component Library Playground built with SidebarWorkbench + CommandPalette (playground-only).
import { CommandPalette, type CommandItem } from '@jeryfan/kumi/command-palette'
import { SidebarWorkbench, WorkbenchCanvas, WorkbenchSidebar } from '@jeryfan/kumi/workbench'
import {
  Blocks,
  Bot,
  Code2,
  Eye,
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
import { AiSuiteDemo } from './demos/AiDemos.js'
import {
  CodeEditorDemo,
  DataGridDemo,
  KanbanBoardDemo,
  MarkdownEditorDemo,
  PropertyInspectorDemo,
  WorkflowCanvasDemo
} from './demos/EditorDemos.js'
import {
  ChatThreadDemo,
  CommandPaletteDemo,
  ContentDemo,
  FilterBarDemo,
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
    case 'filter-bar':
      return <FilterBarDemo />
    case 'chat-thread':
      return <ChatThreadDemo />
    case 'file-viewer':
      return <FileViewerDemo />
    case 'log-viewer':
      return <LogViewerDemo />
    case 'json-viewer':
      return <JsonViewerDemo />
    case 'trace-viewer':
      return <TraceViewerDemo />
    case 'canvas':
      return <WorkflowCanvasDemo />
    case 'code-editor':
      return <CodeEditorDemo />
    case 'markdown-editor':
      return <MarkdownEditorDemo />
    case 'data-grid':
      return <DataGridDemo />
    case 'kanban':
      return <KanbanBoardDemo />
    case 'inspector':
      return <PropertyInspectorDemo />
    case 'ai':
      return <AiSuiteDemo />
  }
}

export interface PlaygroundShellProps {
  readonly componentId: string
  readonly onSelectComponent: (id: ComponentDemoId) => void
}

export function PlaygroundShell({
  componentId,
  onSelectComponent
}: PlaygroundShellProps): ReactNode {
  const { settings, resolvedTheme, updateSettings } = useStudioSettings()
  const isZh = settings.language === 'zh-CN'

  const activeItem = getCatalogItem(componentId)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [themePanelOpen, setThemePanelOpen] = useState(true)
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

  const paletteItems = useMemo<readonly CommandItem[]>(
    () =>
      COMPONENT_CATALOG.map((item) => ({
        id: item.id,
        label: isZh ? `${item.title} · ${item.titleZh}` : item.title,
        subtitle: isZh ? item.summaryZh : item.summaryEn,
        group: DOMAIN_GROUPS.find((g) => g.id === item.domain)?.[isZh ? 'labelZh' : 'labelEn'],
        keywords: [...item.keywords, item.subpath],
        icon: <DomainIcon domain={item.domain} />,
        onSelect: () => onSelectComponent(item.id)
      })),
    [isZh, onSelectComponent]
  )

  return (
    <div className="flex h-full w-full overflow-hidden bg-kumi-bg text-kumi-fg">
      <SidebarWorkbench
        surface="flat"
        className="h-full w-full"
        rightPanelOpen={themePanelOpen}
        onRightPanelOpenChange={setThemePanelOpen}
        defaultRightPanelWidth={284}
        rightPanelMinWidth={248}
        rightPanelMaxWidth={360}
        rightPanelResizable
        rightPanelResizeLabel={isZh ? '调整主题调试面板宽度' : 'Resize theme panel'}
        rightPanelLabel={isZh ? '主题与环境调试面板' : 'Theme and environment controls'}
        sidebar={
          <WorkbenchSidebar
            open={sidebarOpen}
            defaultWidth={248}
            minWidth={210}
            maxWidth={320}
            resizable
            ariaLabel={isZh ? '组件目录' : 'Component catalog'}
            resizeLabel={isZh ? '调整组件目录宽度' : 'Resize component sidebar'}
          >
            <div className="flex h-full min-h-0 flex-col bg-kumi-bg select-none">
              <div className="flex h-11 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border px-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-[7px] bg-kumi-accent text-xs font-bold text-kumi-accent-fg"
                  >
                    K
                  </span>
                  <span className="truncate text-[13px] font-semibold tracking-tight text-kumi-fg">
                    @jeryfan/kumi
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  title={isZh ? '收起组件目录' : 'Collapse sidebar'}
                  aria-label={isZh ? '收起组件目录' : 'Collapse sidebar'}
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
                    <span>{isZh ? '跳转组件…' : 'Jump to component…'}</span>
                  </span>
                  <kbd className="rounded border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px]">
                    ⌘K
                  </kbd>
                </button>
              </div>

              <nav
                aria-label={isZh ? '组件列表' : 'Components'}
                className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-2"
              >
                {DOMAIN_GROUPS.map((group) => {
                  const items = COMPONENT_CATALOG.filter((item) => item.domain === group.id)
                  return (
                    <div key={group.id}>
                      <div className="mb-1 flex items-center gap-1.5 px-2 text-[10.5px] font-semibold tracking-wide text-kumi-fg-muted uppercase">
                        <DomainIcon domain={group.id} />
                        <span>{isZh ? group.labelZh : group.labelEn}</span>
                      </div>
                      <div className="space-y-0.5">
                        {items.map((item) => {
                          const isActive = item.id === activeItem.id
                          return (
                            <button
                              key={item.id}
                              type="button"
                              aria-current={isActive ? 'page' : undefined}
                              onClick={() => onSelectComponent(item.id)}
                              className={`flex w-full items-center justify-between gap-2 rounded-kumi-md px-2.5 py-1.5 text-start text-xs transition-colors ${FOCUS_RING} ${
                                isActive
                                  ? 'bg-kumi-surface text-kumi-fg font-medium shadow-[inset_0_0_0_1px_var(--kumi-border)]'
                                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                              }`}
                            >
                              <span className="truncate">{item.title}</span>
                              {isZh ? (
                                <span className="truncate text-[11px] text-kumi-fg-muted">
                                  {item.titleZh}
                                </span>
                              ) : null}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </nav>

              <footer className="flex flex-shrink-0 items-center justify-between border-t border-kumi-border px-3 py-2 text-[11px] text-kumi-fg-muted">
                <span>{isZh ? '27 高阶组件 · 零后端' : '27 Components · Static'}</span>
                <span className="font-mono">v0.1.0</span>
              </footer>
            </div>
          </WorkbenchSidebar>
        }
        rightPanel={<ThemeControlsPanel onClose={() => setThemePanelOpen(false)} />}
      >
        <WorkbenchCanvas className="flex h-full min-h-0 flex-col bg-kumi-surface">
          <header className="flex h-11 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              {!sidebarOpen ? (
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  title={isZh ? '展开组件目录' : 'Expand sidebar'}
                  aria-label={isZh ? '展开组件目录' : 'Expand sidebar'}
                  className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
                >
                  <PanelLeft size={15} aria-hidden="true" />
                </button>
              ) : null}
              <h1 className="truncate text-sm font-semibold tracking-tight text-kumi-fg">
                {activeItem.title}
              </h1>
              <code className="hidden rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[11px] text-kumi-fg-muted sm:inline">
                {activeItem.subpath}
              </code>
            </div>

            <div className="flex flex-shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })
                }
                title={isZh ? '切换明暗模式' : 'Toggle light/dark'}
                aria-label={isZh ? '切换明暗模式' : 'Toggle light/dark'}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
              >
                {resolvedTheme === 'dark' ? (
                  <Sun size={13.5} aria-hidden="true" />
                ) : (
                  <Moon size={13.5} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                aria-pressed={themePanelOpen}
                onClick={() => setThemePanelOpen((v) => !v)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2.5 text-xs font-medium transition-colors ${FOCUS_RING} ${
                  themePanelOpen
                    ? 'border-kumi-ring bg-kumi-surface-subtle text-kumi-fg'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <Palette size={13} aria-hidden="true" />
                <span>{isZh ? '主题调试' : 'Theme'}</span>
              </button>
            </div>
          </header>

          <main className="min-h-0 flex-1 overflow-hidden bg-kumi-bg/35">
            {renderComponentStage(activeItem.id)}
          </main>
        </WorkbenchCanvas>
      </SidebarWorkbench>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={paletteItems}
        labels={{
          searchPlaceholder: isZh ? '搜索全部 27 个组件与子路径…' : 'Search all 27 components…'
        }}
      />
    </div>
  )
}
