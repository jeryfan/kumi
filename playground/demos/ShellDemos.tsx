// Interactive component showcase pages for all 8 L2 shell components (playground-only).
import { ChatThread, type ChatMessageItem, type ChatThreadVariant } from '@jeryfan/kumi/chat-thread'
import {
  CommandPalette,
  type CommandItem,
  type CommandPalettePlacement,
  type CommandPaletteScope
} from '@jeryfan/kumi/command-palette'
import { Content, type ContentShadow } from '@jeryfan/kumi/content'
import {
  applyFilterBarRules,
  FilterBar,
  type FilterFacet,
  type FilterPreset,
  type FilterRule,
  type FilterSortOption,
  type FilterSortValue
} from '@jeryfan/kumi/filter-bar'
import { createPanelController, PanelGroup } from '@jeryfan/kumi/panel-group'
import {
  createTabController,
  createTabRegistry,
  TabGroup,
  type TabCloseButtonVisibility,
  type TabGroupVariant
} from '@jeryfan/kumi/tab-group'
import { SortableTabBar } from '@jeryfan/kumi/tab-group/dnd'
import { TreeView, type TreeNodeData } from '@jeryfan/kumi/tree-view'
import {
  SidebarWorkbench,
  TabbedWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  WorkbenchTopBar
} from '@jeryfan/kumi/workbench'
import {
  Bell,
  Code2,
  Columns2,
  FileCode2,
  FileText,
  Folder,
  FolderKanban,
  Inbox,
  LayoutGrid,
  List,
  Loader2,
  Maximize2,
  Palette,
  PanelRight,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Terminal,
  Undo2
} from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'

const CTRL_BTN =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'
const CTRL_BTN_ACTIVE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring bg-kumi-surface-subtle px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'

/* ============================================================================
 * 1. TabGroup
 * ========================================================================== */

type DemoTabMap = {
  code: { readonly filename: string; readonly summary: string }
  preview: { readonly title: string }
}

const tabRegistry = createTabRegistry<DemoTabMap>()
  .register('code', {
    title: (params) => params.filename.split('/').at(-1) ?? 'Code',
    render: ({ tab }) => (
      <div className="flex h-full flex-col gap-3 p-5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-xs font-semibold text-kumi-fg">
            {tab.params.filename}
          </span>
          <span className="rounded-full bg-kumi-surface-subtle px-2 py-0.5 text-[11px] text-kumi-fg-muted">
            {tab.pinned ? 'Pinned' : tab.preview ? 'Preview' : 'Persistent'}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-kumi-fg-muted">{tab.params.summary}</p>
        <div className="rounded-kumi-md border border-kumi-border bg-kumi-bg/60 p-3 font-mono text-xs text-kumi-fg">
          {`export const tabId = '${tab.id}';\n// Scroll & local input state stay intact while switching tabs.`}
        </div>
      </div>
    )
  })
  .register('preview', {
    title: (params) => params.title,
    render: ({ tab }) => (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <Sparkles size={20} className="text-kumi-ring" />
        <div className="text-sm font-semibold text-kumi-fg">{tab.params.title}</div>
        <p className="max-w-sm text-xs text-kumi-fg-muted">
          Right-click any tab or click the trailing actions button to pin, duplicate, rename, or
          close other tabs.
        </p>
      </div>
    )
  })

export function TabGroupDemo(): ReactNode {
  const counterRef = useRef(5)
  const controller = useMemo(
    () =>
      createTabController<DemoTabMap>({
        registry: tabRegistry,
        initialTabs: [
          {
            id: 'tab-1',
            type: 'code',
            title: 'TabGroup.tsx',
            pinned: true,
            params: {
              filename: 'src/components/tab-group/TabGroup.tsx',
              summary: 'Pinned tab — supports declarative and controller-driven modes.'
            }
          },
          {
            id: 'tab-2',
            type: 'code',
            title: 'controller.ts',
            params: {
              filename: 'src/components/tab-group/controller.ts',
              summary: 'Covariant TabControllerHandle with open/close/pin/reorder/rename.'
            }
          },
          {
            id: 'tab-3',
            type: 'preview',
            title: 'Design Spec',
            preview: true,
            params: { title: 'Interactive TabGroup Preview Surface' }
          },
          {
            id: 'tab-4',
            type: 'code',
            title: 'SortableTabBar.tsx',
            params: {
              filename: 'src/components/tab-group/dnd/SortableTabBar.tsx',
              summary: 'Optional @dnd-kit subpath (@jeryfan/kumi/tab-group/dnd).'
            }
          }
        ],
        initialActiveId: 'tab-1'
      }),
    []
  )

  const [variant, setVariant] = useState<TabGroupVariant>('chrome')
  const [closeVis, setCloseVis] = useState<TabCloseButtonVisibility>('auto')
  const [allowCloseLast, setAllowCloseLast] = useState(true)
  const [useDnd, setUseDnd] = useState(true)
  const [simLoading, setSimLoading] = useState(false)

  const toggleActiveLoading = () => {
    const activeId = controller.getSnapshot().activeId
    if (!activeId) return
    const next = !simLoading
    setSimLoading(next)
    controller.setStatus(activeId, next ? 'loading' : 'idle')
  }

  const handleAddTab = () => {
    const idx = counterRef.current++
    controller.open({
      type: 'code',
      title: `Module${idx}.tsx`,
      params: {
        filename: `src/modules/Module${idx}.tsx`,
        summary: `Dynamically opened tab #${idx}. Try dragging or right-clicking the tab strip.`
      }
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['chrome', 'underline', 'pill'] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setVariant(v)}
            className={variant === v ? CTRL_BTN_ACTIVE : CTRL_BTN}
          >
            variant: {v}
          </button>
        ))}
        <span className="h-4 w-px bg-kumi-border" />
        {(['auto', 'always', 'active', 'hover'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => setCloseVis(mode)}
            className={closeVis === mode ? CTRL_BTN_ACTIVE : CTRL_BTN}
          >
            close: {mode}
          </button>
        ))}
        <span className="h-4 w-px bg-kumi-border" />
        <button
          type="button"
          onClick={() => setUseDnd((v) => !v)}
          className={useDnd ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          DnD: {useDnd ? 'ON' : 'OFF'}
        </button>
        <button
          type="button"
          onClick={() => setAllowCloseLast((v) => !v)}
          className={allowCloseLast ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          allowCloseLast: {allowCloseLast ? 'true' : 'false'}
        </button>
        <button
          type="button"
          onClick={toggleActiveLoading}
          className={simLoading ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <Loader2 size={12} className={simLoading ? 'animate-spin' : ''} />
          <span>{simLoading ? 'Stop Loading' : 'Simulate Loading'}</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        {useDnd ? (
          <TabGroup.Root controller={controller} allowCloseLast={allowCloseLast}>
            <div className="flex h-full flex-col">
              <SortableTabBar
                variant={variant}
                closeButtonVisibility={closeVis}
                onNewTab={handleAddTab}
              />
              <TabGroup.Viewport className="min-h-0 flex-1" />
            </div>
          </TabGroup.Root>
        ) : (
          <TabGroup
            controller={controller}
            variant={variant}
            closeButtonVisibility={closeVis}
            allowCloseLast={allowCloseLast}
            onNewTab={handleAddTab}
            className="h-full"
          />
        )}
      </div>
    </div>
  )
}

/* ============================================================================
 * 2. PanelGroup
 * ========================================================================== */

export function PanelGroupDemo(): ReactNode {
  const paneCounterRef = useRef(4)
  const controller = useMemo(
    () =>
      createPanelController({
        initialRoot: {
          type: 'branch',
          id: 'root-split',
          orientation: 'horizontal',
          sizes: [54, 46],
          children: [
            {
              type: 'leaf',
              id: 'pane-left',
              activeItemId: 'item-editor',
              items: [
                {
                  id: 'item-editor',
                  type: 'pane',
                  title: 'Editor.tsx',
                  params: {
                    note: 'Type notes here, then toggle Split ↔ Grouped to test Portal preservation.'
                  }
                },
                {
                  id: 'item-spec',
                  type: 'pane',
                  title: 'Architecture.md',
                  params: {
                    note: 'Drag any panel header to dock into top/bottom/left/right/center zones.'
                  }
                }
              ]
            },
            {
              type: 'leaf',
              id: 'pane-right',
              activeItemId: 'item-preview',
              items: [
                {
                  id: 'item-preview',
                  type: 'pane',
                  title: 'Live Output',
                  params: {
                    note: 'Resize the divider, maximize a pane, or Undo/Redo layout changes.'
                  }
                }
              ]
            }
          ]
        }
      }),
    []
  )

  const [grouped, setGrouped] = useState(false)

  const handleToggleMode = () => {
    const next = !grouped
    setGrouped(next)
    controller.setLayoutMode(next ? 'grouped' : 'split')
  }

  const handleAddPane = () => {
    const idx = paneCounterRef.current++
    const activePanelId = controller.getSnapshot().activePanelId
    const input = {
      id: `item-${idx}`,
      type: 'pane',
      title: `Panel #${idx}`,
      params: { note: `Panel #${idx} opened dynamically via controller.` }
    }
    if (activePanelId) {
      controller.split(activePanelId, 'right', input)
    } else {
      controller.open(input)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={handleAddPane} className={CTRL_BTN}>
          <Plus size={12} />
          <span>Split New Panel</span>
        </button>
        <button
          type="button"
          onClick={handleToggleMode}
          className={grouped ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <Columns2 size={12} />
          <span>Mode: {grouped ? 'Grouped' : 'Split'}</span>
        </button>
        <button type="button" onClick={() => controller.undo()} className={CTRL_BTN}>
          <Undo2 size={12} />
          <span>Undo</span>
        </button>
        <button type="button" onClick={() => controller.redo()} className={CTRL_BTN}>
          <RotateCcw size={12} />
          <span>Redo</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <PanelGroup
          controller={controller}
          preserveState
          className="h-full"
          renderContent={({ item }) => (
            <div className="flex h-full flex-col gap-3 p-4">
              <div className="text-xs font-semibold text-kumi-fg">{item.title}</div>
              <p className="text-xs text-kumi-fg-muted">
                {typeof item.params === 'object' && item.params !== null && 'note' in item.params
                  ? String(item.params.note)
                  : ''}
              </p>
              <textarea
                rows={4}
                defaultValue={`Stateful draft inside ${item.title} — preserved across Split ↔ Grouped & dock moves!`}
                aria-label={`Draft for ${item.title}`}
                className="w-full flex-1 resize-none rounded-kumi-md border border-kumi-border bg-kumi-bg/60 p-2.5 text-xs text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45"
              />
            </div>
          )}
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 3. Workbench
 * ========================================================================== */

export function WorkbenchDemo(): ReactNode {
  const [shellMode, setShellMode] = useState<'sidebar' | 'tabbed'>('sidebar')
  const [rightOpen, setRightOpen] = useState(true)
  const [railValue, setRailValue] = useState('files')

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShellMode('sidebar')}
          className={shellMode === 'sidebar' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          SidebarWorkbench (3-pane)
        </button>
        <button
          type="button"
          onClick={() => setShellMode('tabbed')}
          className={shellMode === 'tabbed' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          TabbedWorkbench (Top Bar)
        </button>
        {shellMode === 'sidebar' ? (
          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className={rightOpen ? CTRL_BTN_ACTIVE : CTRL_BTN}
          >
            <PanelRight size={12} />
            <span>rightPanel: {rightOpen ? 'Open' : 'Collapsed'}</span>
          </button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-bg">
        {shellMode === 'sidebar' ? (
          <SidebarWorkbench
            className="h-full"
            rightPanelOpen={rightOpen}
            onRightPanelOpenChange={setRightOpen}
            defaultRightPanelWidth={240}
            rightPanelResizable
            sidebar={
              <WorkbenchSidebar defaultWidth={200} resizable>
                <div className="space-y-1 p-3 text-xs">
                  <div className="mb-2 text-[11px] font-semibold text-kumi-fg-muted uppercase">
                    Sidebar
                  </div>
                  {['Overview', 'Components', 'Tokens', 'Accessibility'].map((item) => (
                    <div
                      key={item}
                      className="rounded-kumi-sm px-2 py-1.5 text-kumi-fg hover:bg-kumi-surface-hover"
                    >
                      {item}
                    </div>
                  ))}
                </div>
              </WorkbenchSidebar>
            }
            rightPanel={
              <div className="flex h-full flex-col gap-2 p-3 text-xs">
                <div className="font-semibold text-kumi-fg">Resizable Right Panel</div>
                <p className="text-kumi-fg-muted">
                  Drag the left handle or use ArrowLeft / ArrowRight when focused on the separator.
                </p>
              </div>
            }
          >
            <WorkbenchCanvas className="flex flex-col items-center justify-center gap-2 p-6 text-center">
              <div className="text-sm font-semibold text-kumi-fg">SidebarWorkbench Canvas</div>
              <p className="max-w-sm text-xs text-kumi-fg-muted">
                Full-height resizable left sidebar + central canvas + optional collapsible/resizable
                rightPanel.
              </p>
            </WorkbenchCanvas>
          </SidebarWorkbench>
        ) : (
          <TabbedWorkbench
            className="h-full"
            topBar={
              <WorkbenchTopBar
                leading={<span className="px-2 text-xs font-semibold text-kumi-fg">Studio</span>}
                center={
                  <div className="flex items-center gap-1 text-xs text-kumi-fg-muted">
                    <span className="rounded-kumi-sm bg-kumi-surface-subtle px-2.5 py-1 font-medium text-kumi-fg">
                      README.md
                    </span>
                    <span className="rounded-kumi-sm px-2.5 py-1 hover:bg-kumi-surface-hover">
                      tokens.css
                    </span>
                  </div>
                }
                trailing={
                  <span className="px-2 font-mono text-[11px] text-kumi-fg-muted">v0.1.0</span>
                }
              />
            }
            rail={
              <WorkbenchRail
                activeId={railValue}
                onActiveIdChange={setRailValue}
                items={[
                  { id: 'files', label: 'Files', icon: <Folder size={16} /> },
                  { id: 'search', label: 'Search', icon: <Search size={16} /> },
                  { id: 'board', label: 'Tasks', icon: <FolderKanban size={16} /> }
                ]}
                footerItems={[{ id: 'settings', label: 'Settings', icon: <Settings size={16} /> }]}
                onFooterItemClick={() => setRailValue('files')}
              />
            }
            sidebar={
              <WorkbenchSidebar defaultWidth={190} resizable>
                <div className="p-3 text-xs text-kumi-fg-muted">
                  Active rail section:{' '}
                  <strong className="font-mono text-kumi-fg">{railValue}</strong>
                </div>
              </WorkbenchSidebar>
            }
          >
            <WorkbenchCanvas className="flex items-center justify-center p-6 text-xs text-kumi-fg-muted">
              TabbedWorkbench main workspace region
            </WorkbenchCanvas>
          </TabbedWorkbench>
        )}
      </div>
    </div>
  )
}

/* ============================================================================
 * 4. Content
 * ========================================================================== */

export function ContentDemo(): ReactNode {
  const [shadow, setShadow] = useState<ContentShadow>('md')
  const [resizable, setResizable] = useState(true)
  const [loading, setLoading] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [droppedFiles, setDroppedFiles] = useState<readonly string[]>([])
  const [lastAction, setLastAction] = useState('Right-click inside the card to open context menu.')

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['none', 'sm', 'md', 'lg'] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setShadow(s)}
            className={shadow === s ? CTRL_BTN_ACTIVE : CTRL_BTN}
          >
            shadow: {s}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setResizable((v) => !v)}
          className={resizable ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          resizable: {resizable ? '4-edge' : 'off'}
        </button>
        <button
          type="button"
          onClick={() => setLoading((v) => !v)}
          className={loading ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          loading: {loading ? 'true' : 'false'}
        </button>
        <button
          type="button"
          onClick={() => setMaximized((v) => !v)}
          className={maximized ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <Maximize2 size={12} />
          <span>{maximized ? 'Restore' : 'Maximize'}</span>
        </button>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-kumi-lg border border-dashed border-kumi-border bg-kumi-bg/50 p-6">
        <Content
          bordered
          radius="lg"
          padding="md"
          shadow={shadow}
          scrollShadow
          resizable={resizable}
          defaultWidth={520}
          defaultHeight={320}
          loading={loading}
          maximizable
          maximized={maximized}
          onMaximizedChange={setMaximized}
          onFileDrop={(files) => setDroppedFiles(files.map((f) => f.name))}
          contextMenuItems={[
            {
              id: 'toggle-loading',
              label: loading ? 'Stop Loading' : 'Trigger Loading',
              onSelect: () => {
                setLoading((v) => !v)
                setLastAction('Toggled loading from context menu')
              }
            },
            {
              id: 'toggle-max',
              label: maximized ? 'Restore Size' : 'Maximize Container',
              onSelect: () => setMaximized((v) => !v)
            },
            { type: 'separator', id: 'sep-1' },
            {
              id: 'reset',
              label: 'Reset Shadow to md',
              onSelect: () => {
                setShadow('md')
                setLastAction('Reset shadow to md')
              }
            }
          ]}
          header={
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-kumi-fg">Interactive Content Surface</span>
              <span className="text-kumi-fg-muted">{lastAction}</span>
            </div>
          }
          footer={
            <div className="flex items-center justify-between text-[11px] text-kumi-fg-muted">
              <span>Drag any of the 4 edges to resize · Drop OS files anywhere</span>
              {droppedFiles.length > 0 ? (
                <span className="font-mono text-kumi-ring">Dropped: {droppedFiles.join(', ')}</span>
              ) : null}
            </div>
          }
        >
          <div className="space-y-3 text-xs leading-relaxed text-kumi-fg-muted">
            {Array.from({ length: 8 }, (_, idx) => (
              <p key={idx}>
                Section {idx + 1} — Scroll inside this container to inspect automatic top/bottom{' '}
                <code className="rounded bg-kumi-surface-subtle px-1 py-0.5 text-kumi-fg">
                  scrollShadow
                </code>{' '}
                edges, delayed frosted loading overlay with inert body protection, and 4-edge
                pointer/keyboard resizing.
              </p>
            ))}
          </div>
        </Content>
      </div>
    </div>
  )
}

/* ============================================================================
 * 5. TreeView
 * ========================================================================== */

const INITIAL_TREE: readonly TreeNodeData[] = [
  {
    id: 'src',
    label: 'src',
    icon: <Folder size={14} />,
    children: [
      {
        id: 'src/adapters',
        label: 'adapters',
        icon: <Folder size={14} />,
        children: [
          { id: 'src/adapters/Portal.tsx', label: 'Portal.tsx', icon: <FileCode2 size={14} /> },
          { id: 'src/adapters/Select.tsx', label: 'Select.tsx', icon: <FileCode2 size={14} /> }
        ]
      },
      {
        id: 'src/components',
        label: 'components',
        icon: <Folder size={14} />,
        children: [
          { id: 'src/components/tab-group', label: 'tab-group', icon: <Folder size={14} /> },
          { id: 'src/components/panel-group', label: 'panel-group', icon: <Folder size={14} /> },
          { id: 'src/components/viewer', label: 'viewer', icon: <Folder size={14} /> },
          { id: 'src/components/ai', label: 'ai', icon: <Folder size={14} /> }
        ]
      },
      { id: 'src/tokens.css', label: 'tokens.css', icon: <FileText size={14} />, badge: '26' }
    ]
  },
  {
    id: 'docs',
    label: 'docs',
    icon: <Folder size={14} />,
    children: [
      { id: 'docs/architecture.md', label: 'architecture.md', icon: <FileText size={14} /> },
      { id: 'docs/styling.md', label: 'styling.md', icon: <FileText size={14} /> }
    ]
  }
]

export function TreeViewDemo(): ReactNode {
  const [nodes, setNodes] = useState<readonly TreeNodeData[]>(INITIAL_TREE)
  const [query, setQuery] = useState('')
  const [selectedIds, setSelectedIds] = useState<readonly string[]>(['src/tokens.css'])

  const renameNode = (
    list: readonly TreeNodeData[],
    targetId: string,
    nextLabel: string
  ): readonly TreeNodeData[] =>
    list.map((node) => ({
      ...node,
      label: node.id === targetId ? nextLabel : node.label,
      children: node.children ? renameNode(node.children, targetId, nextLabel) : undefined
    }))

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
          placeholder="Filter tree nodes…"
          aria-label="Filter tree nodes"
          className="h-7 w-60 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45"
        />
        <span className="text-xs text-kumi-fg-muted">
          Selected:{' '}
          <strong className="font-mono text-kumi-fg">{selectedIds.join(', ') || 'none'}</strong>
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface p-2">
        <TreeView
          nodes={nodes}
          defaultExpandedIds={['src', 'src/adapters', 'src/components', 'docs']}
          selectionMode="multiple"
          selectedIds={selectedIds}
          onSelectedIdsChange={setSelectedIds}
          searchQuery={query}
          onRename={(node, nextName) => setNodes((prev) => renameNode(prev, node.id, nextName))}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 6. CommandPalette
 * ========================================================================== */

export function CommandPaletteDemo(): ReactNode {
  const [modalOpen, setModalOpen] = useState(false)
  const [modalPlacement, setModalPlacement] = useState<CommandPalettePlacement>('bottom')
  const [inputPos, setInputPos] = useState<'top' | 'bottom'>('bottom')
  const [loading, setLoading] = useState(false)
  const [lastCommand, setLastCommand] = useState(
    'Try the bottom scope tabs, Ctrl+Tab, or open the bottom-docked sheet.'
  )

  const scopes = useMemo<readonly CommandPaletteScope[]>(
    () => [
      { id: 'all', label: 'All', badge: 6 },
      { id: 'commands', label: 'Commands', badge: 2 },
      { id: 'files', label: 'Files', badge: 2 },
      { id: 'settings', label: 'Settings', badge: 2 }
    ],
    []
  )

  const items = useMemo<readonly CommandItem[]>(
    () =>
      loading
        ? []
        : [
            {
              id: 'open-terminal',
              label: 'Toggle Integrated Terminal',
              subtitle: 'Open or collapse workspace shell pane',
              scope: 'commands',
              group: 'Commands',
              icon: <Terminal size={14} />,
              shortcut: ['⌘', 'J'],
              onSelect: () => setLastCommand('Command: Toggle Integrated Terminal')
            },
            {
              id: 'nested-actions',
              label: 'Component Generators…',
              subtitle: 'Drill into scaffold commands (Esc pops back)',
              scope: 'commands',
              group: 'Commands',
              icon: <Code2 size={14} />,
              children: [
                {
                  id: 'gen-shell',
                  label: 'Scaffold Shell Component',
                  onSelect: () => setLastCommand('Nested: Scaffold Shell Component')
                },
                {
                  id: 'gen-viewer',
                  label: 'Scaffold Viewer Plugin',
                  onSelect: () => setLastCommand('Nested: Scaffold Viewer Plugin')
                }
              ]
            },
            {
              id: 'file-tokens',
              label: 'src/tokens.css',
              subtitle: 'Semantic theme tokens inside @layer theme.kumi',
              scope: 'files',
              group: 'Files',
              icon: <FileCode2 size={14} />,
              shortcut: ['⌘', 'P'],
              onSelect: () => setLastCommand('Opened file: src/tokens.css')
            },
            {
              id: 'file-palette',
              label: 'src/components/command-palette/CommandPalette.tsx',
              subtitle: 'Bottom scope menu bar & multi-page fuzzy search',
              scope: 'files',
              group: 'Files',
              icon: <FileText size={14} />,
              onSelect: () => setLastCommand('Opened file: CommandPalette.tsx')
            },
            {
              id: 'open-theme',
              label: 'Switch Theme Preset',
              subtitle: 'Cycle across 9 built-in theme palettes',
              scope: 'settings',
              group: 'Settings',
              icon: <Palette size={14} />,
              shortcut: ['T'],
              onSelect: () => setLastCommand('Setting: Switch Theme Preset')
            },
            {
              id: 'open-notifications',
              label: 'Notification Preferences',
              subtitle: 'Configure workspace alerts & quiet hours',
              scope: 'settings',
              group: 'Settings',
              icon: <Bell size={14} />,
              onSelect: () => setLastCommand('Setting: Notification Preferences')
            }
          ],
    [loading]
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setModalPlacement('bottom')
            setModalOpen(true)
          }}
          className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 text-[11.5px] font-medium text-kumi-accent-fg hover:opacity-90"
        >
          <Search size={12.5} aria-hidden="true" />
          <span>Open Bottom Sheet</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setModalPlacement('top')
            setModalOpen(true)
          }}
          className={CTRL_BTN}
        >
          <Search size={12} aria-hidden="true" />
          <span>Open Top Modal</span>
        </button>
        <button
          type="button"
          onClick={() => setInputPos((p) => (p === 'bottom' ? 'top' : 'bottom'))}
          className={inputPos === 'bottom' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <span>Input Position: {inputPos}</span>
        </button>
        <button
          type="button"
          onClick={() => setLoading((v) => !v)}
          className={loading ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <RefreshCw size={12} aria-hidden="true" />
          <span>{loading ? 'Loading: ON (spinner-only)' : 'Test Loading Spinner'}</span>
        </button>
        <span className="ms-auto truncate font-mono text-[11px] text-kumi-fg-muted">
          {lastCommand}
        </span>
      </div>

      {/* Live Inline Showcase demonstrating Bottom Scope Menu Bar + Bottom/Top Input */}
      <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col justify-end pb-2">
        <CommandPalette
          mode="inline"
          inputPosition={inputPos}
          items={items}
          scopes={scopes}
          loading={loading}
          labels={{
            searchPlaceholder: 'Search commands, files, or press Ctrl+Tab to switch scopes…'
          }}
          footerEnd={
            <span className="inline-flex items-center gap-1 text-[11px] text-kumi-fg-muted">
              <kbd className="rounded border border-kumi-border bg-kumi-surface px-1 py-0.5 font-mono text-[9.5px]">
                Ctrl+Tab
              </kbd>
              <span>Scope</span>
            </span>
          }
        />
      </div>

      <CommandPalette
        open={modalOpen}
        onOpenChange={setModalOpen}
        placement={modalPlacement}
        inputPosition={modalPlacement === 'bottom' ? 'bottom' : 'top'}
        items={items}
        scopes={scopes}
        loading={loading}
        labels={{ searchPlaceholder: 'Type a command, file path, or press Ctrl+Tab…' }}
      />
    </div>
  )
}

/* ============================================================================
 * 7. FilterBar
 * ========================================================================== */

interface PackageEntry {
  readonly id: string
  readonly name: string
  readonly domain: 'shell' | 'viewers' | 'editors' | 'ai'
  readonly zeroPeer: boolean
  readonly tests: number
}

const SAMPLE_PACKAGES: readonly PackageEntry[] = [
  { id: '1', name: 'TabGroup', domain: 'shell', zeroPeer: true, tests: 54 },
  { id: '2', name: 'PanelGroup', domain: 'shell', zeroPeer: true, tests: 62 },
  { id: '3', name: 'FileViewer', domain: 'viewers', zeroPeer: true, tests: 48 },
  { id: '4', name: 'PdfViewer', domain: 'viewers', zeroPeer: false, tests: 31 },
  { id: '5', name: 'WorkflowCanvas', domain: 'editors', zeroPeer: true, tests: 74 },
  { id: '6', name: 'DataGrid', domain: 'editors', zeroPeer: true, tests: 45 },
  { id: '7', name: 'KanbanBoard', domain: 'editors', zeroPeer: true, tests: 39 },
  { id: '8', name: 'AgentThread', domain: 'ai', zeroPeer: true, tests: 52 }
]

const FILTER_FACETS: readonly FilterFacet[] = [
  {
    id: 'domain',
    label: 'Domain',
    kind: 'multi-select',
    options: [
      { value: 'shell', label: 'Shell' },
      { value: 'viewers', label: 'Viewers' },
      { value: 'editors', label: 'Editors' },
      { value: 'ai', label: 'AI' }
    ]
  },
  {
    id: 'zeroPeer',
    label: 'Zero Optional Peer',
    kind: 'boolean',
    trueLabel: 'Zero Peer',
    falseLabel: 'Has Peer'
  }
]

const FILTER_SORT_OPTIONS: readonly FilterSortOption[] = [
  { id: 'name', label: 'Name', defaultDirection: 'asc' },
  { id: 'tests', label: 'Test Count', defaultDirection: 'desc' }
]

const FILTER_PRESETS: readonly FilterPreset[] = [
  {
    id: 'zero-peer-editors',
    label: 'Zero-Peer Editors',
    rules: [
      { id: 'r1', facetId: 'domain', operator: 'includes', values: ['editors'] },
      { id: 'r2', facetId: 'zeroPeer', operator: 'is', values: ['true'] }
    ]
  }
]

export function FilterBarDemo(): ReactNode {
  const [rules, setRules] = useState<readonly FilterRule[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [sort, setSort] = useState<FilterSortValue | null>({ field: 'tests', direction: 'desc' })
  const [view, setView] = useState('grid')

  const filtered = useMemo(
    () =>
      applyFilterBarRules(
        SAMPLE_PACKAGES,
        { rules, searchQuery, sort },
        {
          fields: {
            domain: (item) => item.domain,
            zeroPeer: (item) => item.zeroPeer
          },
          getSearchText: (item) => [item.name, item.domain],
          getSortValue: (item, field) => (field === 'tests' ? item.tests : item.name)
        }
      ),
    [rules, searchQuery, sort]
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <FilterBar
        facets={FILTER_FACETS}
        rules={rules}
        onRulesChange={setRules}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        sortOptions={FILTER_SORT_OPTIONS}
        sort={sort}
        onSortChange={setSort}
        presets={FILTER_PRESETS}
        views={[
          { id: 'grid', label: 'Grid', icon: <LayoutGrid size={13} /> },
          { id: 'list', label: 'List', icon: <List size={13} /> }
        ]}
        activeView={view}
        onActiveViewChange={setView}
        resultCount={filtered.length}
        totalCount={SAMPLE_PACKAGES.length}
      />

      <div
        className={
          view === 'grid'
            ? 'grid grid-cols-1 gap-2.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-4'
            : 'flex flex-col gap-2 overflow-y-auto'
        }
      >
        {filtered.map((pkg) => (
          <div
            key={pkg.id}
            className="flex items-center justify-between rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 py-2.5 text-xs"
          >
            <div>
              <div className="font-semibold text-kumi-fg">{pkg.name}</div>
              <div className="mt-0.5 text-[11px] text-kumi-fg-muted">
                {pkg.domain} · {pkg.zeroPeer ? 'zero-peer' : 'optional peer'}
              </div>
            </div>
            <span className="rounded-full bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[11px] text-kumi-fg">
              {pkg.tests} tests
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ============================================================================
 * 8. ChatThread
 * ========================================================================== */

const INITIAL_CHAT: readonly ChatMessageItem[] = [
  {
    id: 'm1',
    author: { id: 'u1', name: 'Lin', initials: 'LN', badge: 'Maintainer' },
    body: 'Shipped `warm-paper` preset and collapsible `rightPanel` on `SidebarWorkbench`.',
    createdAt: '2026-12-24T09:10:00Z',
    timestampLabel: '09:10',
    pinned: true,
    reactions: [
      { emoji: '🚀', count: 3, reactedByMe: true },
      { emoji: '👀', count: 1, reactedByMe: false }
    ]
  },
  {
    id: 'm2',
    author: { id: 'u2', name: 'Alex', initials: 'AX' },
    body: 'Verified all 7 `verify:pack` sandboxes pass with zero optional peers!',
    createdAt: '2026-12-24T09:14:00Z',
    timestampLabel: '09:14',
    replyCount: 2,
    isOwn: true
  }
]

export function ChatThreadDemo(): ReactNode {
  const [variant, setVariant] = useState<ChatThreadVariant>('channel')
  const [messages, setMessages] = useState<readonly ChatMessageItem[]>(INITIAL_CHAT)

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        {(['channel', 'comments'] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setVariant(v)}
            className={variant === v ? CTRL_BTN_ACTIVE : CTRL_BTN}
          >
            <Inbox size={12} />
            <span>variant: {v}</span>
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <ChatThread
          variant={variant}
          messages={messages}
          mentions={[
            { id: 'u1', label: 'Lin', kind: 'user', subtitle: 'Maintainer' },
            { id: 'u2', label: 'Alex', kind: 'user', subtitle: 'Core' },
            { id: 'c1', label: 'design-tokens', kind: 'channel' }
          ]}
          onSendMessage={(body) => {
            setMessages((prev) => [
              ...prev,
              {
                id: `m-${Date.now()}`,
                author: { id: 'u2', name: 'You', initials: 'YO' },
                body,
                createdAt: new Date().toISOString(),
                timestampLabel: 'Now',
                isOwn: true
              }
            ])
          }}
          onToggleReaction={(messageId, emoji) => {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== messageId) return m
                const current = m.reactions ?? []
                const existing = current.find((r) => r.emoji === emoji)
                const nextReactions = existing
                  ? current
                      .map((r) =>
                        r.emoji === emoji
                          ? {
                              ...r,
                              reactedByMe: !r.reactedByMe,
                              count: r.reactedByMe ? r.count - 1 : r.count + 1
                            }
                          : r
                      )
                      .filter((r) => r.count > 0)
                  : [...current, { emoji, count: 1, reactedByMe: true }]
                return { ...m, reactions: nextReactions }
              })
            )
          }}
          onTogglePin={(message) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === message.id ? { ...m, pinned: !m.pinned } : m))
            )
          }}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}
