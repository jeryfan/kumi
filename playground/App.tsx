// Kumi Studio desktop workbench playground built on @jeryfan/kumi/workbench, TabGroup, PanelGroup, and FileViewer.
import { KumiProvider } from '@jeryfan/kumi'
import {
  createTabController,
  createTabRegistry,
  TabGroup,
  type TabStatus
} from '@jeryfan/kumi/tab-group'
import { SortableTabBar, TabGroupDndProvider } from '@jeryfan/kumi/tab-group/dnd'
import { createThemeVariables } from '@jeryfan/kumi/themes'
import { FileViewer, type ViewerResource, type ViewerStatus } from '@jeryfan/kumi/viewer'
import {
  SidebarWorkbench,
  TabbedWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  WorkbenchStatusBar,
  WorkbenchTopBar,
  type WorkbenchRailItem
} from '@jeryfan/kumi/workbench'
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileCode,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  FolderOpen,
  Home,
  LayoutGrid,
  PanelLeft,
  PanelTop,
  Plus,
  Presentation,
  Settings
} from 'lucide-react'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { createPlaygroundViewerRegistry } from './createPlaygroundRegistry.js'
import { HomeView } from './HomeView.js'
import { SAMPLE_RESOURCES } from './sampleResources.js'
import { SettingsView } from './SettingsView.js'
import {
  DEFAULT_STUDIO_SETTINGS,
  STUDIO_ACCENT_PRESETS,
  StudioSettingsProvider,
  useStudioSettings,
  useSystemDarkMode,
  type SettingsCategoryId,
  type StudioSettings,
  type StudioSettingsContextValue
} from './studioSettings.js'

const TabGroupShowcase = lazy(() =>
  import('./TabGroupShowcase.js').then((m) => ({ default: m.TabGroupShowcase }))
)
const FinderShowcase = lazy(() =>
  import('./FinderShowcase.js').then((m) => ({ default: m.FinderShowcase }))
)
const IdeCockpitShowcase = lazy(() =>
  import('./IdeCockpitShowcase.js').then((m) => ({ default: m.IdeCockpitShowcase }))
)

interface WorkspaceTabMap {
  home: undefined
  finder: undefined
  ide: undefined
  tabs: undefined
  file: { readonly resource: ViewerResource }
  settings: { readonly category?: SettingsCategoryId }
}

function mapViewerStatus(status: ViewerStatus): TabStatus {
  if (status === 'loading') return 'loading'
  if (status === 'error') return 'error'
  return 'idle'
}

function renderFileIcon(ext?: string): ReactNode {
  switch (ext) {
    case 'pdf':
      return <BookOpen size={14} className="text-kumi-danger" />
    case 'pptx':
      return <Presentation size={14} className="text-kumi-warning" />
    case 'xlsx':
    case 'csv':
      return <FileSpreadsheet size={14} className="text-kumi-success" />
    case 'docx':
    case 'md':
      return <FileText size={14} className="text-kumi-info" />
    case 'zip':
      return <FolderArchive size={14} className="text-kumi-info" />
    default:
      return <FileCode size={14} className="text-kumi-fg-muted" />
  }
}

function StandaloneFileTab({
  resource,
  onStatusChange,
  onOpenResource
}: {
  readonly resource: ViewerResource
  readonly onStatusChange: (status: ViewerStatus) => void
  readonly onOpenResource: (child: ViewerResource) => void
}): ReactNode {
  const { settings } = useStudioSettings()
  const viewerRegistry = useMemo(() => createPlaygroundViewerRegistry(), [])
  return (
    <FileViewer
      resource={resource}
      registry={viewerRegistry}
      defaultRailDocked={settings.viewerDefaultRailDocked}
      onStatusChange={onStatusChange}
      onOpenResource={onOpenResource}
      className="h-full"
    />
  )
}

export function App(): ReactNode {
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_STUDIO_SETTINGS)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [settingsCategory, setSettingsCategory] = useState<SettingsCategoryId>('appearance')
  const systemPrefersDark = useSystemDarkMode()

  const resolvedTheme: 'light' | 'dark' =
    settings.themeMode === 'system' ? (systemPrefersDark ? 'dark' : 'light') : settings.themeMode

  const updateSettings = useCallback((patch: Partial<StudioSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      if (patch.workbenchLayout === 'sidebar' && prev.workbenchLayout !== 'sidebar') {
        setSidebarOpen(true)
      }
      return next
    })
  }, [])

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_STUDIO_SETTINGS)
  }, [])

  const openWorkspaceRef = useRef<
    (target: 'home' | 'finder' | 'ide' | 'tabs' | 'settings') => void
  >(() => {})
  const openFileRef = useRef<(resource: ViewerResource) => void>(() => {})

  const tabController = useMemo(() => {
    const registry = createTabRegistry<WorkspaceTabMap>()
      .register('home', {
        title: 'Home',
        icon: <Home size={14} />,
        dedupeKey: () => 'studio-home',
        keepAlive: true,
        render: () => (
          <HomeView
            onOpenWorkspace={(target) => openWorkspaceRef.current(target)}
            onOpenFile={(res) => openFileRef.current(res)}
          />
        )
      })
      .register('finder', {
        title: 'Finder',
        icon: <FolderOpen size={14} />,
        dedupeKey: () => 'studio-finder',
        keepAlive: true,
        render: () => (
          <Suspense
            fallback={<div className="p-6 text-xs text-kumi-fg-muted">Loading Finder…</div>}
          >
            <FinderShowcase />
          </Suspense>
        )
      })
      .register('ide', {
        title: 'IDE Cockpit',
        icon: <LayoutGrid size={14} />,
        dedupeKey: () => 'studio-ide',
        keepAlive: true,
        render: () => (
          <Suspense
            fallback={<div className="p-6 text-xs text-kumi-fg-muted">Loading IDE Cockpit…</div>}
          >
            <IdeCockpitShowcase />
          </Suspense>
        )
      })
      .register('tabs', {
        title: 'TabGroup Lab',
        icon: <PanelTop size={14} />,
        dedupeKey: () => 'studio-tabs',
        keepAlive: true,
        render: () => (
          <Suspense
            fallback={<div className="p-6 text-xs text-kumi-fg-muted">Loading TabGroup Lab…</div>}
          >
            <TabGroupShowcase />
          </Suspense>
        )
      })
      .register('file', {
        title: ({ resource }) => resource.name,
        icon: ({ resource }) => renderFileIcon(resource.extension),
        dedupeKey: ({ resource }) => `studio-file:${resource.id ?? resource.name}`,
        keepAlive: true,
        render: ({ tab, actions }) => (
          <StandaloneFileTab
            resource={tab.params.resource}
            onStatusChange={(status) => actions.setStatus(mapViewerStatus(status))}
            onOpenResource={(child) => openFileRef.current(child)}
          />
        )
      })
      .register('settings', {
        title: 'Settings',
        icon: <Settings size={14} />,
        dedupeKey: () => 'studio-settings',
        keepAlive: true,
        render: () => <SettingsView />
      })

    const ctrl = createTabController({ registry })
    ctrl.open({ id: 'tab-home', type: 'home' })
    ctrl.open({ id: 'tab-finder', type: 'finder' })
    ctrl.open({ id: 'tab-ide', type: 'ide' })
    ctrl.activate('tab-finder')
    return ctrl
  }, [])

  const snapshot = useSyncExternalStore(
    tabController.subscribe,
    tabController.getSnapshot,
    tabController.getServerSnapshot
  )

  const openWorkspace = useCallback(
    (target: 'home' | 'finder' | 'ide' | 'tabs' | 'settings', category?: SettingsCategoryId) => {
      if (target === 'settings') {
        if (category) {
          setSettingsCategory(category)
        }
        tabController.open({
          id: 'tab-settings',
          type: 'settings',
          params: { category }
        })
        return
      }
      if (target === 'home') {
        tabController.open({ id: 'tab-home', type: 'home' })
      } else if (target === 'finder') {
        tabController.open({ id: 'tab-finder', type: 'finder' })
      } else if (target === 'ide') {
        tabController.open({ id: 'tab-ide', type: 'ide' })
      } else {
        tabController.open({ id: 'tab-tabs', type: 'tabs' })
      }
    },
    [tabController]
  )

  const openFile = useCallback(
    (resource: ViewerResource) => {
      tabController.open({
        id: `tab-file-${resource.id ?? resource.name}`,
        type: 'file',
        params: { resource }
      })
    },
    [tabController]
  )

  const openSettings = useCallback(
    (category?: SettingsCategoryId) => {
      openWorkspace('settings', category)
    },
    [openWorkspace]
  )

  openWorkspaceRef.current = (target) => {
    openWorkspace(target)
  }
  openFileRef.current = openFile

  // Functional Back / Forward navigation history across active tabs.
  const [historyState, setHistoryState] = useState<{
    readonly stack: readonly string[]
    readonly index: number
  }>({
    stack: ['tab-finder'],
    index: 0
  })
  const skipHistoryPushRef = useRef(false)

  useEffect(() => {
    const activeId = snapshot.activeId
    if (!activeId) return
    if (skipHistoryPushRef.current) {
      skipHistoryPushRef.current = false
      return
    }
    setHistoryState((prev) => {
      if (prev.stack[prev.index] === activeId) {
        return prev
      }
      const nextStack = [...prev.stack.slice(0, prev.index + 1), activeId].slice(-30)
      return { stack: nextStack, index: nextStack.length - 1 }
    })
  }, [snapshot.activeId])

  const canGoBack = historyState.index > 0
  const canGoForward = historyState.index < historyState.stack.length - 1

  const navigateHistory = useCallback(
    (delta: -1 | 1) => {
      const targetIndex = historyState.index + delta
      const targetTabId = historyState.stack[targetIndex]
      if (!targetTabId) return
      const exists = snapshot.tabs.some((t) => t.id === targetTabId)
      if (!exists) return
      skipHistoryPushRef.current = true
      setHistoryState((prev) => ({ ...prev, index: targetIndex }))
      tabController.activate(targetTabId)
    },
    [historyState.index, historyState.stack, snapshot.tabs, tabController]
  )

  const handleNewTab = useCallback(() => {
    const existingIds = new Set(snapshot.tabs.map((t) => t.id))
    const nextResource = SAMPLE_RESOURCES.find(
      (res) => !existingIds.has(`tab-file-${res.id ?? res.name}`)
    )
    if (nextResource) {
      openFile(nextResource)
      return
    }
    openWorkspace('home')
  }, [openFile, openWorkspace, snapshot.tabs])

  const activeTab = snapshot.tabs.find((tab) => tab.id === snapshot.activeId)
  const activeRailId: string | null =
    activeTab?.type === 'home' ||
    activeTab?.type === 'finder' ||
    activeTab?.type === 'ide' ||
    activeTab?.type === 'tabs'
      ? activeTab.type
      : null
  const isSettingsActive = activeTab?.type === 'settings'

  const railItems = useMemo<readonly WorkbenchRailItem[]>(
    () => [
      { id: 'home', label: 'Home', icon: <Home size={18} strokeWidth={1.8} /> },
      { id: 'finder', label: 'Finder Workspace', icon: <FolderOpen size={18} strokeWidth={1.8} /> },
      { id: 'ide', label: 'IDE Cockpit', icon: <LayoutGrid size={18} strokeWidth={1.8} /> },
      { id: 'tabs', label: 'TabGroup Lab', icon: <PanelTop size={18} strokeWidth={1.8} /> }
    ],
    []
  )

  const accentPreset =
    STUDIO_ACCENT_PRESETS.find((item) => item.id === settings.accentId) ?? STUDIO_ACCENT_PRESETS[0]
  const themeVars = createThemeVariables(
    accentPreset.accent ? { accent: accentPreset.accent, accentFg: accentPreset.accentFg } : {}
  )

  const settingsContextValue = useMemo<StudioSettingsContextValue>(
    () => ({
      settings,
      resolvedTheme,
      activeSettingsCategory: settingsCategory,
      setActiveSettingsCategory: setSettingsCategory,
      updateSettings,
      resetSettings,
      openSettings
    }),
    [openSettings, resetSettings, resolvedTheme, settings, settingsCategory, updateSettings]
  )

  const sidebarToggleButton = (
    <button
      type="button"
      aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
      aria-pressed={sidebarOpen}
      title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
      onClick={() => setSidebarOpen((prev) => !prev)}
      className="kumi-icon-btn"
    >
      <PanelLeft size={15} strokeWidth={1.8} />
    </button>
  )

  const railNode = (
    <WorkbenchRail
      items={railItems}
      activeId={activeRailId}
      onActiveIdChange={(id) => {
        if (id === 'home' || id === 'finder' || id === 'ide' || id === 'tabs') {
          openWorkspace(id)
        }
      }}
      header={
        settings.workbenchLayout === 'sidebar' ? (
          <div className="mb-1 flex flex-col items-center gap-2">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-kumi-md bg-kumi-accent text-[11px] font-bold text-kumi-accent-fg shadow-kumi-sm"
              aria-hidden="true"
            >
              K
            </div>
            {sidebarToggleButton}
          </div>
        ) : undefined
      }
      footer={
        <>
          <button
            type="button"
            aria-label="Settings"
            aria-current={isSettingsActive ? 'page' : undefined}
            title="Settings"
            data-active={isSettingsActive ? '' : undefined}
            onClick={() => openSettings()}
            className="kumi-workbench-rail-item"
          >
            <Settings size={18} strokeWidth={1.8} />
          </button>
          <div
            aria-hidden="true"
            title="Kumi Studio"
            className="flex h-7 w-7 items-center justify-center rounded-full border border-kumi-border bg-kumi-surface text-[11px] font-semibold text-kumi-fg shadow-kumi-sm"
          >
            K
          </div>
        </>
      }
    />
  )

  const sidebarNode = (
    <WorkbenchSidebar
      open={sidebarOpen}
      defaultWidth={236}
      minWidth={184}
      maxWidth={360}
      ariaLabel="Workspace explorer"
      header={
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
            Explorer
          </span>
          <span className="rounded bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
            {SAMPLE_RESOURCES.length} files
          </span>
        </div>
      }
      footer={
        <button
          type="button"
          onClick={() => openSettings('workbench')}
          className="flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-xs text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
        >
          <Settings size={13} />
          <span>Workbench preferences</span>
        </button>
      }
    >
      <div className="space-y-4">
        <div className="space-y-0.5">
          <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
            Views
          </div>
          {(
            [
              { id: 'home', label: 'Home', icon: <Home size={13} /> },
              { id: 'finder', label: 'Finder Workspace', icon: <FolderOpen size={13} /> },
              { id: 'ide', label: 'IDE Cockpit', icon: <LayoutGrid size={13} /> },
              { id: 'tabs', label: 'TabGroup Lab', icon: <PanelTop size={13} /> }
            ] as const
          ).map((entry) => {
            const active = activeRailId === entry.id
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => openWorkspace(entry.id)}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs font-medium transition-colors ${
                  active
                    ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                {entry.icon}
                <span className="truncate">{entry.label}</span>
              </button>
            )
          })}
        </div>

        <div className="space-y-0.5">
          <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
            Sample Documents
          </div>
          {SAMPLE_RESOURCES.map((res) => {
            const tabId = `tab-file-${res.id ?? res.name}`
            const active = snapshot.activeId === tabId
            return (
              <button
                key={res.id ?? res.name}
                type="button"
                onClick={() => openFile(res)}
                className={`flex w-full items-center gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-xs transition-colors ${
                  active
                    ? 'bg-kumi-surface font-medium text-kumi-fg shadow-kumi-sm'
                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <span className="flex-shrink-0">{renderFileIcon(res.extension)}</span>
                <span className="min-w-0 flex-1 truncate">{res.name}</span>
              </button>
            )
          })}
        </div>
      </div>
    </WorkbenchSidebar>
  )

  const newTabButton = (
    <button
      type="button"
      aria-label="New tab"
      title="Open sample document in new tab"
      onClick={handleNewTab}
      className="kumi-icon-btn"
    >
      <Plus size={14} />
    </button>
  )

  const tabBarNode = settings.tabEnableDnd ? (
    <SortableTabBar
      variant={settings.workbenchLayout === 'tabbed' ? 'pill' : 'underline'}
      size="sm"
      overflowMode="scroll"
      contextMenu={settings.tabContextMenu}
      actionsButton={settings.tabActionsButton}
      closeButtonVisibility={settings.tabCloseButtonVisibility}
      onNewTab={handleNewTab}
      inlineTrailing={newTabButton}
    />
  ) : (
    <TabGroup.Bar
      variant={settings.workbenchLayout === 'tabbed' ? 'pill' : 'underline'}
      size="sm"
      overflowMode="scroll"
      contextMenu={settings.tabContextMenu}
      actionsButton={settings.tabActionsButton}
      closeButtonVisibility={settings.tabCloseButtonVisibility}
      onNewTab={handleNewTab}
      inlineTrailing={newTabButton}
    />
  )

  const topBarNode = (
    <WorkbenchTopBar
      windowDragRegion
      leading={
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 pe-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]/85 ring-1 ring-black/10" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]/85 ring-1 ring-black/10" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]/85 ring-1 ring-black/10" />
          </div>
          {sidebarToggleButton}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              aria-label="Back"
              title="Previous tab"
              disabled={!canGoBack}
              onClick={() => navigateHistory(-1)}
              className="kumi-icon-btn"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              aria-label="Forward"
              title="Next tab"
              disabled={!canGoForward}
              onClick={() => navigateHistory(1)}
              className="kumi-icon-btn"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      }
      center={tabBarNode}
    />
  )

  const statusBarNode = settings.showStatusBar ? (
    <WorkbenchStatusBar
      leading={
        <>
          <span className="font-mono">@jeryfan/kumi</span>
          <span>·</span>
          <span>
            {settings.workbenchLayout === 'tabbed' ? 'TabbedWorkbench' : 'SidebarWorkbench'}
          </span>
          <span>·</span>
          <span>{settings.workbenchSurface}</span>
        </>
      }
      trailing={
        <>
          <span>{snapshot.tabs.length} tabs</span>
          <span>·</span>
          <span className="uppercase">{settings.dir}</span>
          <span>·</span>
          <span>{settings.density}</span>
        </>
      }
    />
  ) : undefined

  const canvasViewport = (
    <TabGroup.Viewport
      keepAlive
      className="min-h-0 flex-1"
      emptyState={
        <HomeView onOpenWorkspace={(target) => openWorkspace(target)} onOpenFile={openFile} />
      }
    />
  )

  return (
    <StudioSettingsProvider value={settingsContextValue}>
      <KumiProvider
        data-theme={resolvedTheme}
        dir={settings.dir}
        density={settings.density}
        style={themeVars}
        className={`h-full w-full overflow-hidden ${
          settings.shadcnBridge ? 'host-shadcn-demo kumi-shadcn-bridge' : ''
        }`}
      >
        <TabGroupDndProvider>
          <TabGroup.Root controller={tabController}>
            {settings.workbenchLayout === 'tabbed' ? (
              <TabbedWorkbench
                surface={settings.workbenchSurface}
                topBar={topBarNode}
                rail={railNode}
                sidebar={sidebarNode}
                statusBar={statusBarNode}
              >
                <WorkbenchCanvas>{canvasViewport}</WorkbenchCanvas>
              </TabbedWorkbench>
            ) : (
              <SidebarWorkbench
                surface={settings.workbenchSurface}
                rail={railNode}
                sidebar={sidebarNode}
                statusBar={statusBarNode}
              >
                <WorkbenchCanvas header={<div className="min-w-0 flex-1">{tabBarNode}</div>}>
                  {canvasViewport}
                </WorkbenchCanvas>
              </SidebarWorkbench>
            )}
          </TabGroup.Root>
        </TabGroupDndProvider>
      </KumiProvider>
    </StudioSettingsProvider>
  )
}
