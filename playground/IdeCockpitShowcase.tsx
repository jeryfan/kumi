// Playground showcase combining PanelGroup + TabGroup + FileViewer (IDE Cockpit) and declarative PanelGroup.
import { archiveViewerPlugin } from '@jeryfan/kumi/archive'
import { markdownViewerPlugin } from '@jeryfan/kumi/markdown'
import { notebookViewerPlugin } from '@jeryfan/kumi/notebook'
import {
  createPanelController,
  Panel,
  PanelGroup,
  PanelHandle,
  type PanelControllerHandle
} from '@jeryfan/kumi/panel-group'
import { spreadsheetViewerPlugin } from '@jeryfan/kumi/spreadsheet'
import {
  createTabController,
  createTabRegistry,
  TabGroup,
  type TabController,
  type TabStatus
} from '@jeryfan/kumi/tab-group'
import { SortableTabBar, TabGroupDndProvider } from '@jeryfan/kumi/tab-group/dnd'
import {
  builtinViewerPlugins,
  createViewerRegistry,
  FileViewer,
  type ViewerResource,
  type ViewerRegistry,
  type ViewerStatus
} from '@jeryfan/kumi/viewer'
import { Columns2, Rows2 } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { SAMPLE_RESOURCES } from './sampleResources.js'

interface IdeTabMap {
  file: { readonly resource: ViewerResource }
}

function mapViewerStatus(status: ViewerStatus): TabStatus {
  if (status === 'loading') return 'loading'
  if (status === 'error') return 'error'
  return 'idle'
}

interface PaneTabsProps {
  readonly paneId: string
  readonly panelId: string
  readonly panelController: PanelControllerHandle
  readonly tabController: TabController<IdeTabMap>
  readonly onSplitPane: (panelId: string, edge: 'right' | 'bottom') => void
  readonly onTearOutResource: (resource: ViewerResource, clientX: number, clientY: number) => void
}

function PaneTabs({
  paneId,
  panelId,
  panelController,
  tabController,
  onSplitPane,
  onTearOutResource
}: PaneTabsProps): ReactNode {
  return (
    <TabGroup.Root
      controller={tabController}
      onEmpty={() => {
        panelController.closePanel(panelId)
      }}
    >
      <div className="flex h-full flex-col bg-kumi-surface">
        <SortableTabBar
          dndGroupId={paneId}
          variant="underline"
          size="sm"
          overflowMode="shrink"
          onTearOut={(tab, pointer) => {
            const params = tab.params as { readonly resource?: ViewerResource } | undefined
            if (params?.resource) {
              onTearOutResource(params.resource, pointer.clientX, pointer.clientY)
            }
          }}
          trailing={
            <div className="flex items-center gap-0.5 px-1">
              <button
                type="button"
                aria-label="Split right"
                title="Split right"
                onClick={() => onSplitPane(panelId, 'right')}
                className="kumi-icon-btn"
              >
                <Columns2 size={13} />
              </button>
              <button
                type="button"
                aria-label="Split down"
                title="Split down"
                onClick={() => onSplitPane(panelId, 'bottom')}
                className="kumi-icon-btn"
              >
                <Rows2 size={13} />
              </button>
            </div>
          }
        />
        <TabGroup.Viewport keepAlive className="min-h-0 flex-1" />
      </div>
    </TabGroup.Root>
  )
}

function createPaneTabController(
  viewerRegistry: ViewerRegistry,
  initialResources: readonly ViewerResource[]
): TabController<IdeTabMap> {
  const registry = createTabRegistry<IdeTabMap>().register('file', {
    title: ({ resource }) => resource.name,
    dedupeKey: ({ resource }) => resource.id ?? resource.name,
    keepAlive: true,
    render: ({ tab, actions, controller }) => (
      <FileViewer
        resource={tab.params.resource}
        registry={viewerRegistry}
        onStatusChange={(status) => actions.setStatus(mapViewerStatus(status))}
        onOpenResource={(child) =>
          controller.open({ type: 'file', params: { resource: child }, preview: true })
        }
        className="h-full"
      />
    )
  })
  const ctrl = createTabController({ registry })
  for (const res of initialResources) {
    ctrl.open({ type: 'file', params: { resource: res } })
  }
  return ctrl
}

export function IdeCockpitShowcase(): ReactNode {
  const [mode, setMode] = useState<'cockpit' | 'declarative'>('cockpit')
  const paneCounterRef = useRef(3)

  const viewerRegistry = useMemo(
    () =>
      createViewerRegistry()
        .use(builtinViewerPlugins())
        .use(markdownViewerPlugin())
        .use(notebookViewerPlugin())
        .use(spreadsheetViewerPlugin())
        .use(archiveViewerPlugin()),
    []
  )

  const tabControllersRef = useRef<Map<string, TabController<IdeTabMap>>>(new Map())
  const getOrCreateTabController = (paneId: string, seed: readonly ViewerResource[]) => {
    const existing = tabControllersRef.current.get(paneId)
    if (existing) return existing
    const created = createPaneTabController(viewerRegistry, seed)
    tabControllersRef.current.set(paneId, created)
    return created
  }

  const panelController = useMemo(() => {
    getOrCreateTabController('pane-1', [SAMPLE_RESOURCES[0], SAMPLE_RESOURCES[3]])
    getOrCreateTabController('pane-2', [SAMPLE_RESOURCES[1], SAMPLE_RESOURCES[5]])
    return createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root-branch',
        orientation: 'horizontal',
        sizes: [55, 45],
        children: [
          {
            type: 'leaf',
            id: 'leaf-1',
            activeItemId: 'pane-1',
            items: [{ id: 'pane-1', title: 'Editor Group 1' }]
          },
          {
            type: 'leaf',
            id: 'leaf-2',
            activeItemId: 'pane-2',
            items: [{ id: 'pane-2', title: 'Editor Group 2' }]
          }
        ]
      }
    })
  }, [viewerRegistry])

  const handleSplitPane = (panelId: string, edge: 'right' | 'bottom') => {
    const nextIdx = paneCounterRef.current
    paneCounterRef.current += 1
    const paneId = `pane-${nextIdx}`
    const seed = SAMPLE_RESOURCES[nextIdx % SAMPLE_RESOURCES.length]
    getOrCreateTabController(paneId, [seed])
    panelController.split(panelId, edge, {
      id: paneId,
      title: `Editor Group ${nextIdx}`
    })
  }

  const handleTearOut = (resource: ViewerResource, clientX: number, clientY: number) => {
    const target = panelController.hitTestDropZone(clientX, clientY)
    if (!target || !target.targetPanelId) return
    const edge = target.zone === 'center' ? 'right' : target.zone
    const nextIdx = paneCounterRef.current
    paneCounterRef.current += 1
    const paneId = `pane-${nextIdx}`
    getOrCreateTabController(paneId, [resource])
    panelController.split(target.targetPanelId, edge, {
      id: paneId,
      title: resource.name
    })
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface p-2 text-xs">
        <button
          type="button"
          onClick={() => setMode('cockpit')}
          className={`rounded-kumi-sm border px-2.5 py-1 ${
            mode === 'cockpit'
              ? 'border-kumi-accent bg-kumi-accent text-kumi-accent-fg'
              : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg'
          }`}
        >
          IDE Multi-Split + TabGroup + FileViewer
        </button>
        <button
          type="button"
          onClick={() => setMode('declarative')}
          className={`rounded-kumi-sm border px-2.5 py-1 ${
            mode === 'declarative'
              ? 'border-kumi-accent bg-kumi-accent text-kumi-accent-fg'
              : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg'
          }`}
        >
          Declarative Collapsible Workbench
        </button>
        <span className="ml-auto text-kumi-fg-muted">
          Split any pane infinitely with <code>headerMode=&quot;never&quot;</code> or tear out tabs
          into drop zones
        </span>
      </div>

      {mode === 'cockpit' ? (
        <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border">
          <TabGroupDndProvider>
            <PanelGroup
              controller={panelController}
              variant="hairline"
              headerMode="never"
              className="h-full"
              renderContent={({ panel, item }) => (
                <PaneTabs
                  paneId={item.id}
                  panelId={panel.id}
                  panelController={panelController}
                  tabController={getOrCreateTabController(item.id, [SAMPLE_RESOURCES[0]])}
                  onSplitPane={handleSplitPane}
                  onTearOutResource={handleTearOut}
                />
              )}
            />
          </TabGroupDndProvider>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
          <PanelGroup orientation="horizontal" variant="hairline" className="h-full">
            <Panel
              id="nav"
              defaultSize="220px"
              minSize="150px"
              maxSize="340px"
              collapsible
              collapsedSize="44px"
            >
              <div className="h-full bg-kumi-surface-subtle p-3 text-xs text-kumi-fg-muted">
                <strong className="block text-kumi-fg">Sidebar (220px)</strong>
                Drag handle past threshold to snap-collapse, or press Enter on the handle.
              </div>
            </Panel>
            <PanelHandle />
            <Panel id="center" minSize="35%">
              <PanelGroup orientation="vertical" variant="hairline" className="h-full">
                <Panel id="editor" minSize="35%">
                  <div className="h-full p-4 text-xs text-kumi-fg-muted">
                    <strong className="block text-sm text-kumi-fg">Nested Main Workspace</strong>
                    Supports mixed <code>px</code> and <code>%</code> constraints with Pointer
                    Capture and RTL keyboard resize.
                  </div>
                </Panel>
                <PanelHandle />
                <Panel id="drawer" defaultSize="30%" minSize="100px" collapsible>
                  <div className="h-full bg-kumi-surface-subtle p-3 text-xs text-kumi-fg-muted">
                    <strong className="block text-kumi-fg">Bottom Drawer (collapsible)</strong>
                    Double-click any resize handle to reset sizes.
                  </div>
                </Panel>
              </PanelGroup>
            </Panel>
            <PanelHandle />
            <Panel id="inspector" defaultSize="24%" minSize="160px" collapsible>
              <div className="h-full bg-kumi-surface-subtle p-3 text-xs text-kumi-fg-muted">
                <strong className="block text-kumi-fg">Inspector</strong>
                Right-hand collapsible declarative panel.
              </div>
            </Panel>
          </PanelGroup>
        </div>
      )}
    </div>
  )
}
