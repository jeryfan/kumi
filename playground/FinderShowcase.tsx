// Playground showcase integrating PanelGroup (finder-ui master-detail tiling) with FileViewer & all format plugins.
import {
  createPanelController,
  createPanelRegistry,
  PanelGroup,
  type PanelItemStatus,
  type PanelLayoutMode
} from '@jeryfan/kumi/panel-group'
import { FileViewer, type ViewerResource, type ViewerStatus } from '@jeryfan/kumi/viewer'
import {
  BookOpen,
  FileCode,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Layers,
  Presentation,
  RotateCcw,
  Undo2
} from 'lucide-react'
import { useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { createPlaygroundViewerRegistry } from './createPlaygroundRegistry.js'
import { SAMPLE_RESOURCES } from './sampleResources.js'
import { useStudioSettings } from './studioSettings.js'

interface FinderPanelMap {
  main: undefined
  file: ViewerResource
}

function toPanelStatus(status: ViewerStatus): PanelItemStatus {
  if (status === 'loading') return 'loading'
  if (status === 'error') return 'error'
  return 'idle'
}

function renderResourceIcon(ext?: string): ReactNode {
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

export function FinderShowcase(): ReactNode {
  const { settings } = useStudioSettings()
  const railDockedRef = useRef(settings.viewerDefaultRailDocked)
  railDockedRef.current = settings.viewerDefaultRailDocked
  const viewerRegistry = useMemo(() => createPlaygroundViewerRegistry(), [])

  const panelController = useMemo(() => {
    const registry = createPanelRegistry<FinderPanelMap>()
      .register('main', {
        title: 'Files',
        closable: false,
        render: ({ controller }) => (
          <div className="flex h-full flex-col gap-3 overflow-auto overscroll-contain p-4 text-xs">
            <div>
              <h3 className="text-sm font-semibold text-kumi-fg">Workspace Explorer</h3>
              <p className="mt-1 text-kumi-fg-muted">
                Open PDF, PPTX, XLSX, DOCX, Markdown, or ZIP files to auto-tile Bento cards. Hover
                the left-edge ticks on PDF / PPTX for floating thumbnails, or click Search (
                <code>Cmd/Ctrl+F</code>) for floating Find.
              </p>
            </div>
            <ul className="space-y-1.5">
              {SAMPLE_RESOURCES.map((res) => (
                <li key={res.id ?? res.name}>
                  <button
                    type="button"
                    onClick={() =>
                      controller.open({
                        id: res.id ?? res.name,
                        type: 'file',
                        params: res
                      })
                    }
                    className="flex w-full items-center justify-between rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle px-3 py-2 text-start text-xs text-kumi-fg hover:bg-kumi-surface-hover"
                  >
                    <span className="inline-flex items-center gap-2 font-medium">
                      {renderResourceIcon(res.extension)}
                      {res.name}
                    </span>
                    <span className="font-mono text-[10px] text-kumi-fg-muted opacity-75">
                      .{res.extension}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )
      })
      .register('file', {
        title: (resource) => resource.name,
        render: ({ item, actions, controller }) => (
          <FileViewer
            resource={item.params}
            registry={viewerRegistry}
            defaultRailDocked={railDockedRef.current}
            onStatusChange={(status) => actions.setStatus(toPanelStatus(status))}
            onOpenResource={(child) =>
              controller.open({
                id: child.id ?? child.name,
                type: 'file',
                params: child
              })
            }
            className="h-full"
          />
        )
      })

    return createPanelController({
      registry,
      initialRoot: {
        type: 'leaf',
        id: 'primary',
        role: 'primary',
        activeItemId: 'finder-main',
        items: [{ id: 'finder-main', type: 'main', title: 'Files', closable: false }]
      },
      primary: {
        panelId: 'primary',
        side: 'left',
        tileStrategy: 'auto-grid',
        defaultLayoutMode: 'split',
        compactBreakpoint: 680,
        sizeRules: (count) => (count <= 1 ? '42%' : count === 2 ? '36%' : '30%')
      }
    })
  }, [viewerRegistry])

  const snapshot = useSyncExternalStore(
    panelController.subscribe,
    panelController.getSnapshot,
    panelController.getServerSnapshot
  )

  const nextMode: PanelLayoutMode = snapshot.layoutMode === 'grouped' ? 'split' : 'grouped'

  return (
    <div className="flex h-full flex-col bg-kumi-surface">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-kumi-border bg-kumi-surface px-3 py-2 text-xs">
        <button
          type="button"
          onClick={() => panelController.setLayoutMode(nextMode)}
          className="inline-flex items-center gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2.5 py-1 text-kumi-fg hover:bg-kumi-surface-hover"
        >
          <Layers size={13} />
          Switch to {nextMode === 'grouped' ? 'Grouped' : 'Split'}
        </button>
        <button
          type="button"
          onClick={() => panelController.equalize()}
          className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2.5 py-1 text-kumi-fg hover:bg-kumi-surface-hover"
        >
          Equalize
        </button>
        <button
          type="button"
          onClick={() => panelController.resetSizes()}
          className="inline-flex items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2.5 py-1 text-kumi-fg hover:bg-kumi-surface-hover"
        >
          <RotateCcw size={13} />
          Reset Sizes
        </button>
        <button
          type="button"
          disabled={!snapshot.canUndo}
          onClick={() => panelController.undo()}
          className="inline-flex items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2.5 py-1 text-kumi-fg disabled:opacity-40"
        >
          <Undo2 size={13} />
          Undo
        </button>
        <span className="ms-auto text-kumi-fg-muted">
          Mode: <strong className="font-mono text-kumi-fg">{snapshot.layoutMode ?? 'split'}</strong>
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden bg-kumi-bg p-2">
        <PanelGroup
          controller={panelController}
          variant="cards"
          headerMode="auto"
          draggable
          loadingOverlay={false}
          className="h-full"
        />
      </div>
    </div>
  )
}
