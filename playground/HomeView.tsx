// Clean desktop welcome launchpad tab for Kumi Studio with quick-open workspace cards and sample file shortcuts.
import type { ViewerResource } from '@jeryfan/kumi/viewer'
import {
  ArrowUpRight,
  BookOpen,
  FileCode,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  FolderOpen,
  LayoutGrid,
  PanelTop,
  Presentation,
  Settings
} from 'lucide-react'
import type { ReactNode } from 'react'
import { SAMPLE_RESOURCES } from './sampleResources.js'

export interface HomeViewProps {
  readonly onOpenWorkspace: (target: 'finder' | 'ide' | 'tabs' | 'settings') => void
  readonly onOpenFile: (resource: ViewerResource) => void
}

function getFileIcon(ext?: string): ReactNode {
  switch (ext) {
    case 'pdf':
      return <BookOpen size={15} className="text-kumi-danger" />
    case 'pptx':
      return <Presentation size={15} className="text-kumi-warning" />
    case 'xlsx':
    case 'csv':
      return <FileSpreadsheet size={15} className="text-kumi-success" />
    case 'docx':
    case 'md':
      return <FileText size={15} className="text-kumi-info" />
    case 'zip':
      return <FolderArchive size={15} className="text-kumi-info" />
    default:
      return <FileCode size={15} className="text-kumi-fg-muted" />
  }
}

export function HomeView({ onOpenWorkspace, onOpenFile }: HomeViewProps): ReactNode {
  return (
    <div className="h-full overflow-y-auto overscroll-contain px-8 py-10">
      <div className="mx-auto flex max-w-4xl flex-col gap-8">
        <header className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2.5 py-0.5 text-[11px] font-medium text-kumi-fg-muted">
            @jeryfan/kumi
            <span className="opacity-40">·</span>
            Desktop Component Workbench
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-kumi-fg">Kumi Studio</h1>
          <p className="max-w-2xl text-sm text-kumi-fg-muted">
            Composable high-level React 19 workbench shells, multi-tab strips, split-pane layouts,
            and multi-format file viewers — switch shell topologies, theme tokens, and interaction
            policies live from Settings.
          </p>
        </header>

        <section aria-label="Workspaces" className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-kumi-fg-muted">
            Workspaces
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(
              [
                {
                  id: 'finder',
                  title: 'Finder Workspace',
                  description:
                    'Master-detail PanelGroup tiling with live PDF, PPTX, XLSX, DOCX, Markdown, and ZIP FileViewer.',
                  icon: <FolderOpen size={17} />
                },
                {
                  id: 'ide',
                  title: 'IDE Cockpit',
                  description:
                    'Infinite nested splits combining PanelGroup, sortable TabGroup panes, and tear-out docking.',
                  icon: <LayoutGrid size={17} />
                },
                {
                  id: 'tabs',
                  title: 'TabGroup Lab',
                  description:
                    'Detached desktop titlebar, WeChat-style modal, and narrow vertical side-panel tab configurations.',
                  icon: <PanelTop size={17} />
                },
                {
                  id: 'settings',
                  title: 'Workbench Settings',
                  description:
                    'Switch between TabbedWorkbench and SidebarWorkbench, framed vs flat surfaces, themes, and tab rules.',
                  icon: <Settings size={17} />
                }
              ] as const
            ).map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onOpenWorkspace(card.id)}
                className="group flex flex-col gap-2 rounded-kumi-lg border border-kumi-border bg-kumi-surface-subtle/60 p-4 text-start transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover/70"
              >
                <div className="flex items-center justify-between text-kumi-fg">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface shadow-kumi-sm">
                    {card.icon}
                  </span>
                  <ArrowUpRight
                    size={15}
                    className="text-kumi-fg-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-kumi-fg"
                  />
                </div>
                <div>
                  <div className="text-sm font-medium text-kumi-fg">{card.title}</div>
                  <p className="mt-0.5 text-xs leading-relaxed text-kumi-fg-muted">
                    {card.description}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>

        <section aria-label="Quick open sample files" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-kumi-fg-muted">
              Open Document in Tab
            </h2>
            <span className="text-[11px] text-kumi-fg-muted">
              Click any file to launch a standalone FileViewer tab
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SAMPLE_RESOURCES.map((res) => (
              <button
                key={res.id ?? res.name}
                type="button"
                onClick={() => onOpenFile(res)}
                className="flex items-center gap-2.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-2.5 text-start transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-subtle"
              >
                <span className="flex-shrink-0">{getFileIcon(res.extension)}</span>
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-kumi-fg">
                  {res.name}
                </span>
                <span className="flex-shrink-0 rounded border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                  .{res.extension}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
