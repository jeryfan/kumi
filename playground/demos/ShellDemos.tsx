// Interactive component showcase pages for all 8 L2 shell components (playground-only).
import { ChatThread, type ChatMessageItem, type ChatThreadVariant } from '@jeryfan/kumi/chat-thread'
import { CodeEditor, type CodeLanguage } from '@jeryfan/kumi/code-editor'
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
import { LogViewer, type LogEntry } from '@jeryfan/kumi/log-viewer'
import { createPanelController, PanelGroup } from '@jeryfan/kumi/panel-group'
import {
  createTabController,
  createTabRegistry,
  TabGroup,
  type TabCloseButtonVisibility,
  type TabGroupVariant
} from '@jeryfan/kumi/tab-group'
import { SortableTabBar } from '@jeryfan/kumi/tab-group/dnd'
import {
  TreePathBar,
  TreeView,
  type TreeDropPosition,
  type TreeNodeData
} from '@jeryfan/kumi/tree-view'
import {
  SidebarWorkbench,
  TabbedWorkbench,
  WorkbenchCanvas,
  WorkbenchPanel,
  WorkbenchRail,
  WorkbenchSidebar,
  WorkbenchStatusBar,
  WorkbenchStatusBarButton,
  WorkbenchStatusBarItem,
  WorkbenchTopBar,
  type WorkbenchSurface
} from '@jeryfan/kumi/workbench'
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Code2,
  Columns2,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  GitBranch,
  Inbox,
  LayoutGrid,
  List,
  Loader2,
  Maximize2,
  MessageSquare,
  Palette,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Terminal,
  Trash2,
  Undo2,
  X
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

const INITIAL_PANEL_ROOT = {
  type: 'branch' as const,
  id: 'root-split',
  orientation: 'horizontal' as const,
  sizes: [54, 46],
  children: [
    {
      type: 'leaf' as const,
      id: 'pane-left',
      activeItemId: 'item-editor',
      items: [
        {
          id: 'item-editor',
          type: 'pane',
          title: 'Editor.tsx',
          icon: <FileCode2 size={13} />,
          params: {
            note: 'Drag this tab or panel header onto any other panel to open the 5-zone dock compass (Top / Bottom / Left / Right / Center).'
          }
        },
        {
          id: 'item-spec',
          type: 'pane',
          title: 'Architecture.md',
          icon: <FileText size={13} />,
          params: {
            note: 'Drag individual grouped tabs out into their own split pane — local draft & counter state stay mounted via PanelPortalPool.'
          }
        }
      ]
    },
    {
      type: 'branch' as const,
      id: 'right-stack',
      orientation: 'vertical' as const,
      sizes: [56, 44],
      children: [
        {
          type: 'leaf' as const,
          id: 'pane-preview',
          activeItemId: 'item-preview',
          items: [
            {
              id: 'item-preview',
              type: 'pane',
              title: 'Live Preview',
              icon: <Sparkles size={13} />,
              params: {
                note: 'Drop another panel onto Center to group tabs, or onto any edge to split dynamically. Drag dividers to resize.'
              }
            }
          ]
        },
        {
          type: 'leaf' as const,
          id: 'pane-console',
          activeItemId: 'item-console',
          items: [
            {
              id: 'item-console',
              type: 'pane',
              title: 'Console',
              icon: <Terminal size={13} />,
              params: {
                note: 'Try maximizing this pane, equalizing sizes, switching cards/hairline, or Undo/Redo after dragging.'
              }
            }
          ]
        }
      ]
    }
  ]
}

function StatefulPaneBody({
  title,
  note
}: {
  readonly title: string
  readonly note: string
}): ReactNode {
  const [counter, setCounter] = useState(1)
  return (
    <div className="flex h-full flex-col gap-2.5 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-kumi-fg">{title}</span>
        <button
          type="button"
          onClick={() => setCounter((n) => n + 1)}
          className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 font-mono text-[11px] text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
        >
          <span>State #{counter}</span>
        </button>
      </div>
      <p className="text-xs leading-relaxed text-kumi-fg-muted">{note}</p>
      <textarea
        rows={3}
        defaultValue={`Draft inside ${title} — preserved across drag-dock moves and Split ↔ Grouped switches.`}
        aria-label={`Draft for ${title}`}
        className="w-full flex-1 resize-none rounded-kumi-md border border-kumi-border bg-kumi-bg/60 p-2.5 text-xs text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45"
      />
    </div>
  )
}

export function PanelGroupDemo(): ReactNode {
  const paneCounterRef = useRef(5)
  const [layoutSeed, setLayoutSeed] = useState(0)
  const [controller, setController] = useState(() =>
    createPanelController({
      initialRoot: INITIAL_PANEL_ROOT
    })
  )

  const [grouped, setGrouped] = useState(false)
  const [draggable, setDraggable] = useState(true)
  const [variant, setVariant] = useState<'cards' | 'hairline'>('cards')
  const [tearOutHint, setTearOutHint] = useState<string | null>(null)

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
      icon: <LayoutGrid size={13} />,
      params: { note: `Panel #${idx} opened dynamically — drag its header to dock anywhere.` }
    }
    if (activePanelId) {
      controller.split(activePanelId, 'right', input)
    } else {
      controller.open(input)
    }
  }

  const handleReset = () => {
    setGrouped(false)
    setTearOutHint(null)
    setController(createPanelController({ initialRoot: INITIAL_PANEL_ROOT }))
    setLayoutSeed((s) => s + 1)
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
          onClick={() => setDraggable((v) => !v)}
          className={draggable ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <span>Draggable: {draggable ? 'ON' : 'OFF'}</span>
        </button>
        <button
          type="button"
          onClick={handleToggleMode}
          className={grouped ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <Columns2 size={12} />
          <span>Mode: {grouped ? 'Grouped' : 'Split'}</span>
        </button>
        <button
          type="button"
          onClick={() => setVariant((v) => (v === 'cards' ? 'hairline' : 'cards'))}
          className={CTRL_BTN}
        >
          <span>Variant: {variant}</span>
        </button>
        <button type="button" onClick={() => controller.equalize()} className={CTRL_BTN}>
          <span>Equalize</span>
        </button>
        <button type="button" onClick={() => controller.undo()} className={CTRL_BTN}>
          <Undo2 size={12} />
          <span>Undo</span>
        </button>
        <button type="button" onClick={() => controller.redo()} className={CTRL_BTN}>
          <RotateCcw size={12} />
          <span>Redo</span>
        </button>
        <button type="button" onClick={handleReset} className={CTRL_BTN}>
          <RefreshCw size={12} />
          <span>Reset</span>
        </button>
        <span className="ms-auto text-[11.5px] text-kumi-fg-muted">
          {tearOutHint ??
            'Drag any panel header or tab to dock into Top / Bottom / Left / Right / Center'}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <PanelGroup
          key={layoutSeed}
          controller={controller}
          variant={variant}
          draggable={draggable}
          preserveState
          onTearOut={(_panel, item) => {
            setTearOutHint(`Tear-out triggered for "${item.title}" (ready to spawn sub-window)`)
          }}
          className="h-full"
          renderContent={({ item }) => (
            <StatefulPaneBody
              title={item.title}
              note={
                typeof item.params === 'object' && item.params !== null && 'note' in item.params
                  ? String(item.params.note)
                  : ''
              }
            />
          )}
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 3. Workbench
 * ========================================================================== */

interface WorkbenchDemoFile {
  readonly id: string
  readonly path: string
  readonly title: string
  readonly language: CodeLanguage
  readonly languageLabel: string
  readonly symbols: readonly {
    readonly kind: 'fn' | 'type' | 'var'
    readonly name: string
    readonly line: number
  }[]
  readonly content: string
}

const WORKBENCH_FILES: readonly WorkbenchDemoFile[] = [
  {
    id: 'workbench-tsx',
    path: 'src/app/StudioShell.tsx',
    title: 'StudioShell.tsx',
    language: 'typescript',
    languageLabel: 'TypeScript',
    symbols: [
      { kind: 'type', name: 'StudioShellProps', line: 5 },
      { kind: 'fn', name: 'StudioShell', line: 10 },
      { kind: 'var', name: 'DEFAULT_PANEL_HEIGHT', line: 3 }
    ],
    content: `import {
  SidebarWorkbench,
  WorkbenchCanvas,
  WorkbenchPanel,
  WorkbenchSidebar,
  WorkbenchStatusBar
} from '@jeryfan/kumi/workbench'

const DEFAULT_PANEL_HEIGHT = 188

export interface StudioShellProps {
  readonly surface?: 'flat' | 'framed'
}

export function StudioShell({ surface = 'flat' }: StudioShellProps) {
  return (
    <SidebarWorkbench
      surface={surface}
      defaultRightPanelWidth={264}
      defaultBottomPanelHeight={DEFAULT_PANEL_HEIGHT}
      sidebar={<WorkbenchSidebar title="Explorer" resizable />}
      rightPanel={<WorkbenchPanel title="Outline" />}
      bottomPanel={<WorkbenchPanel title="Output" />}
      statusBar={<WorkbenchStatusBar leading="main" trailing="UTF-8" />}
    >
      <WorkbenchCanvas header={<span>StudioShell.tsx</span>}>
        {/* Main editor viewport */}
      </WorkbenchCanvas>
    </SidebarWorkbench>
  )
}`
  },
  {
    id: 'tokens-css',
    path: 'src/styles/tokens.css',
    title: 'tokens.css',
    language: 'css',
    languageLabel: 'CSS',
    symbols: [
      { kind: 'var', name: '--kumi-workbench-header-height', line: 3 },
      { kind: 'var', name: '--kumi-workbench-statusbar-height', line: 4 },
      { kind: 'var', name: '--kumi-workbench-frame-gap', line: 5 }
    ],
    content: `@layer theme.kumi {
  :root {
    --kumi-workbench-header-height: 40px;
    --kumi-workbench-statusbar-height: 26px;
    --kumi-workbench-frame-gap: 8px;
    --kumi-surface: #ffffff;
    --kumi-surface-subtle: #f4f4f5;
    --kumi-border: #e4e4e7;
    --kumi-ring: #4b718a;
  }
}`
  },
  {
    id: 'pipeline-ts',
    path: 'src/runtime/pipeline.ts',
    title: 'pipeline.ts',
    language: 'typescript',
    languageLabel: 'TypeScript',
    symbols: [
      { kind: 'type', name: 'PipelineStep', line: 1 },
      { kind: 'fn', name: 'executePipeline', line: 7 }
    ],
    content: `export interface PipelineStep {
  readonly id: string
  readonly timeoutMs: number
  readonly retries: number
}

export async function executePipeline(steps: readonly PipelineStep[]): Promise<number> {
  let completed = 0
  for (const step of steps) {
    if (step.timeoutMs <= 0) {
      throw new Error(\`Invalid timeout for step \${step.id}\`)
    }
    completed += 1
  }
  return completed
}`
  },
  {
    id: 'readme-md',
    path: 'README.md',
    title: 'README.md',
    language: 'markdown',
    languageLabel: 'Markdown',
    symbols: [
      { kind: 'var', name: 'Production Shell Regions', line: 3 },
      { kind: 'var', name: 'Pixel Alignment Contract', line: 9 }
    ],
    content: `# @jeryfan/kumi/workbench

## Production Shell Regions
- Activity Rail (\`WorkbenchRail\`) with keyboard navigation & badges
- Resizable Left Sidebar (\`WorkbenchSidebar\`) with aligned 40px header
- Center Workspace (\`WorkbenchCanvas\`) with seamless TabGroup integration
- Collapsible & Resizable Bottom Panel + Right Panel (\`WorkbenchPanel\`)
- Full-width Desktop Status Bar (\`WorkbenchStatusBar\`)

## Pixel Alignment Contract
All headers align to \`--kumi-workbench-header-height\` (40px / 36px compact) with zero vertical drift.`
  }
]

const WORKBENCH_LOGS: readonly LogEntry[] = [
  {
    id: 'wb-l1',
    timestamp: '09:41:02.114',
    level: 'info',
    source: 'tsc',
    message: 'Compiled 230 source files in 412ms with 0 errors'
  },
  {
    id: 'wb-l2',
    timestamp: '09:41:02.490',
    level: 'info',
    source: 'boundaries',
    message: '[check-boundaries] OK — L0 → L1 → L2 DAG verified (0 violations)'
  },
  {
    id: 'wb-l3',
    timestamp: '09:41:03.012',
    level: 'warn',
    source: 'pipeline.ts:11',
    message: 'Retry backoff defaults to 500ms when step.retries > 0'
  },
  {
    id: 'wb-l4',
    timestamp: '09:41:03.240',
    level: 'warn',
    source: 'tokens.css:5',
    message: 'Compact density overrides --kumi-workbench-frame-gap to 6px'
  },
  {
    id: 'wb-l5',
    timestamp: '09:41:03.880',
    level: 'info',
    source: 'verify-pack',
    message: '7/7 pack sandboxes verified (Node16 / NodeNext / Bundler, skipLibCheck: false)'
  }
]

const WORKBENCH_PROBLEMS = [
  {
    id: 'prob-1',
    fileId: 'pipeline-ts',
    file: 'src/runtime/pipeline.ts',
    line: 11,
    severity: 'warning' as const,
    message: 'Consider capping step.retries to avoid unbounded backoff latency.'
  },
  {
    id: 'prob-2',
    fileId: 'tokens-css',
    file: 'src/styles/tokens.css',
    line: 5,
    severity: 'warning' as const,
    message: 'Verify framed gap token stays symmetrical in compact density.'
  }
]

export function WorkbenchDemo(): ReactNode {
  const [shellMode, setShellMode] = useState<'sidebar' | 'tabbed'>('sidebar')
  const [surface, setSurface] = useState<WorkbenchSurface>('flat')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [rightOpen, setRightOpen] = useState(true)
  const [bottomOpen, setBottomOpen] = useState(true)
  const [showStatusBar, setShowStatusBar] = useState(true)
  const [railValue, setRailValue] = useState<'files' | 'search' | 'checks'>('files')
  const [searchQuery, setSearchQuery] = useState('')
  const [bottomTab, setBottomTab] = useState<'output' | 'problems'>('output')
  const [activeFileId, setActiveFileId] = useState<string>('workbench-tsx')
  const [openFileIds, setOpenFileIds] = useState<readonly string[]>([
    'workbench-tsx',
    'tokens-css',
    'pipeline-ts'
  ])
  const [fileContents, setFileContents] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(WORKBENCH_FILES.map((file) => [file.id, file.content]))
  )

  const activeFile = WORKBENCH_FILES.find((f) => f.id === activeFileId) ?? WORKBENCH_FILES[0]
  const activeCode = fileContents[activeFile.id] ?? activeFile.content

  const openFile = (fileId: string) => {
    setActiveFileId(fileId)
    setOpenFileIds((prev) => (prev.includes(fileId) ? prev : [...prev, fileId]))
  }

  const closeFile = (fileId: string) => {
    setOpenFileIds((prev) => {
      if (prev.length <= 1) return prev
      const next = prev.filter((id) => id !== fileId)
      if (activeFileId === fileId && next[0]) {
        setActiveFileId(next[0])
      }
      return next
    })
  }

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return []
    const hits: {
      readonly fileId: string
      readonly title: string
      readonly line: number
      readonly preview: string
    }[] = []
    for (const file of WORKBENCH_FILES) {
      const text = fileContents[file.id] ?? file.content
      const lines = text.split('\n')
      lines.forEach((lineText, idx) => {
        if (lineText.toLowerCase().includes(q)) {
          hits.push({ fileId: file.id, title: file.title, line: idx + 1, preview: lineText.trim() })
        }
      })
    }
    return hits
  }, [fileContents, searchQuery])

  const fileTree = useMemo<readonly TreeNodeData[]>(
    () => [
      {
        id: 'folder-src',
        label: 'src',
        icon: <Folder size={13.5} />,
        expandedIcon: <FolderOpen size={13.5} />,
        children: [
          {
            id: 'workbench-tsx',
            label: 'StudioShell.tsx',
            icon: <FileCode2 size={13.5} />,
            badge: 'TSX'
          },
          {
            id: 'tokens-css',
            label: 'tokens.css',
            icon: <FileCode2 size={13.5} />,
            badge: 'CSS'
          },
          {
            id: 'pipeline-ts',
            label: 'pipeline.ts',
            icon: <FileCode2 size={13.5} />,
            badge: 'TS'
          }
        ]
      },
      {
        id: 'readme-md',
        label: 'README.md',
        icon: <FileText size={13.5} />
      }
    ],
    []
  )

  const railNode = (
    <WorkbenchRail
      activeId={sidebarOpen ? railValue : null}
      onActiveIdChange={(nextId) => {
        if (nextId !== 'files' && nextId !== 'search' && nextId !== 'checks') return
        if (sidebarOpen && railValue === nextId) {
          setSidebarOpen(false)
        } else {
          setRailValue(nextId)
          setSidebarOpen(true)
        }
      }}
      items={[
        { id: 'files', label: 'Explorer', icon: <Folder size={16} /> },
        { id: 'search', label: 'Search', icon: <Search size={16} /> },
        { id: 'checks', label: 'Checks', icon: <CheckCircle2 size={16} />, badge: 2 }
      ]}
      footerItems={[
        {
          id: 'surface',
          label: `Switch to ${surface === 'flat' ? 'framed' : 'flat'} surface`,
          icon: <Settings size={16} />,
          onSelect: () => setSurface((prev) => (prev === 'flat' ? 'framed' : 'flat'))
        }
      ]}
    />
  )

  const sidebarTitle =
    railValue === 'files' ? 'Explorer' : railValue === 'search' ? 'Search' : 'Workspace Checks'

  const sidebarNode = (
    <WorkbenchSidebar
      open={sidebarOpen}
      defaultWidth={216}
      minWidth={176}
      maxWidth={320}
      resizable
      title={sidebarTitle}
      headerActions={
        <button
          type="button"
          aria-label="Collapse sidebar"
          onClick={() => setSidebarOpen(false)}
          className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
        >
          <PanelLeft size={13} aria-hidden="true" />
        </button>
      }
    >
      {railValue === 'files' ? (
        <TreeView
          nodes={fileTree}
          defaultExpandedIds={['folder-src']}
          selectedIds={[activeFileId]}
          onSelectedIdsChange={(ids) => {
            const first = ids[0]
            if (first && WORKBENCH_FILES.some((f) => f.id === first)) {
              openFile(first)
            }
          }}
          className="h-full border-0 bg-transparent"
        />
      ) : railValue === 'search' ? (
        <div className="flex flex-col gap-2 p-2.5 text-xs">
          <input
            type="text"
            value={searchQuery}
            onChange={(ev) => setSearchQuery(ev.target.value)}
            placeholder="Search across files…"
            aria-label="Search workspace files"
            className="h-7 w-full rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-xs text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45"
          />
          {searchQuery.trim() === '' ? (
            <p className="px-0.5 text-[11px] text-kumi-fg-muted">
              Try searching for <code className="font-mono text-kumi-fg">Workbench</code> or{' '}
              <code className="font-mono text-kumi-fg">timeout</code>.
            </p>
          ) : searchMatches.length === 0 ? (
            <p className="px-0.5 text-[11px] text-kumi-fg-muted">No matching lines.</p>
          ) : (
            <div className="space-y-1">
              {searchMatches.map((hit) => (
                <button
                  key={`${hit.fileId}-${hit.line}`}
                  type="button"
                  onClick={() => openFile(hit.fileId)}
                  className="flex w-full flex-col rounded-kumi-sm border border-kumi-border/70 bg-kumi-surface px-2 py-1.5 text-start transition-colors hover:border-kumi-ring/60"
                >
                  <span className="font-mono text-[10.5px] font-semibold text-kumi-fg">
                    {hit.title}:{hit.line}
                  </span>
                  <span className="truncate font-mono text-[10.5px] text-kumi-fg-muted">
                    {hit.preview}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2 p-2.5 text-xs">
          <div className="rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5">
            <div className="flex items-center gap-1.5 font-medium text-kumi-fg">
              <CheckCircle2 size={13} className="text-kumi-success" />
              <span>Typecheck & Pack</span>
            </div>
            <p className="mt-1 text-[11px] text-kumi-fg-muted">
              7/7 verify:pack sandboxes green · 0 peer leaks
            </p>
          </div>
          {WORKBENCH_PROBLEMS.map((prob) => (
            <button
              key={prob.id}
              type="button"
              onClick={() => openFile(prob.fileId)}
              className="flex w-full flex-col gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 text-start transition-colors hover:border-kumi-ring/60"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-kumi-warning">
                <AlertTriangle size={12} />
                <span className="font-mono">
                  {prob.file}:{prob.line}
                </span>
              </div>
              <span className="text-[11px] leading-snug text-kumi-fg-muted">{prob.message}</span>
            </button>
          ))}
        </div>
      )}
    </WorkbenchSidebar>
  )

  const tabStrip = (
    <div className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto">
      {openFileIds.map((fileId) => {
        const file = WORKBENCH_FILES.find((f) => f.id === fileId)
        if (!file) return null
        const active = file.id === activeFile.id
        return (
          <div
            key={file.id}
            className={`group inline-flex h-7 shrink-0 items-center gap-1.5 rounded-kumi-sm border px-2 text-xs transition-colors ${
              active
                ? 'border-kumi-border bg-kumi-surface font-medium text-kumi-fg shadow-xs'
                : 'border-transparent text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveFileId(file.id)}
              className="inline-flex items-center gap-1.5 focus-visible:outline-none"
            >
              <FileCode2 size={12.5} aria-hidden="true" />
              <span>{file.title}</span>
            </button>
            {openFileIds.length > 1 ? (
              <button
                type="button"
                aria-label={`Close ${file.title}`}
                onClick={() => closeFile(file.id)}
                className="inline-flex h-4 w-4 items-center justify-center rounded-xs text-kumi-fg-muted opacity-65 hover:bg-kumi-surface-subtle hover:text-kumi-fg hover:opacity-100"
              >
                <X size={11} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        )
      })}
    </div>
  )

  const layoutActionButtons = (
    <div className="inline-flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label="Toggle bottom panel"
        aria-pressed={bottomOpen}
        onClick={() => setBottomOpen((v) => !v)}
        className={`inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm transition-colors ${
          bottomOpen
            ? 'bg-kumi-surface-subtle text-kumi-fg'
            : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
        }`}
      >
        <PanelBottom size={13} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Toggle right panel"
        aria-pressed={rightOpen}
        onClick={() => setRightOpen((v) => !v)}
        className={`inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm transition-colors ${
          rightOpen
            ? 'bg-kumi-surface-subtle text-kumi-fg'
            : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
        }`}
      >
        <PanelRight size={13} aria-hidden="true" />
      </button>
    </div>
  )

  const bottomPanelNode = (
    <WorkbenchPanel
      icon={<Terminal size={13.5} />}
      ariaLabel="Workspace bottom panel"
      tabs={
        <div className="inline-flex items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => setBottomTab('output')}
            className={`rounded-kumi-sm px-2 py-0.5 transition-colors ${
              bottomTab === 'output'
                ? 'bg-kumi-surface-subtle font-medium text-kumi-fg'
                : 'text-kumi-fg-muted hover:text-kumi-fg'
            }`}
          >
            Output
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('problems')}
            className={`inline-flex items-center gap-1 rounded-kumi-sm px-2 py-0.5 transition-colors ${
              bottomTab === 'problems'
                ? 'bg-kumi-surface-subtle font-medium text-kumi-fg'
                : 'text-kumi-fg-muted hover:text-kumi-fg'
            }`}
          >
            <span>Problems</span>
            <span className="rounded-full bg-kumi-warning/15 px-1.5 font-mono text-[10px] text-kumi-warning">
              2
            </span>
          </button>
        </div>
      }
      onClose={() => setBottomOpen(false)}
    >
      {bottomTab === 'output' ? (
        <LogViewer
          entries={WORKBENCH_LOGS}
          toolbar={false}
          defaultFollow={false}
          defaultWrapLines
          density="compact"
          className="h-full border-0"
        />
      ) : (
        <div className="divide-y divide-kumi-border text-xs">
          {WORKBENCH_PROBLEMS.map((prob) => (
            <button
              key={prob.id}
              type="button"
              onClick={() => openFile(prob.fileId)}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-start transition-colors hover:bg-kumi-surface-hover"
            >
              <AlertTriangle size={13} className="shrink-0 text-kumi-warning" />
              <span className="min-w-0 flex-1 truncate text-kumi-fg">{prob.message}</span>
              <span className="shrink-0 font-mono text-[11px] text-kumi-fg-muted">
                {prob.file}:{prob.line}
              </span>
            </button>
          ))}
        </div>
      )}
    </WorkbenchPanel>
  )

  const rightPanelNode = (
    <WorkbenchPanel
      title="Outline & Meta"
      icon={<List size={13.5} />}
      badge={String(activeFile.symbols.length)}
      onClose={() => setRightOpen(false)}
      footer={
        <div className="flex w-full items-center justify-between gap-2 font-mono text-[10.5px] text-kumi-fg-muted">
          <span>{activeCode.split('\n').length} lines</span>
          <span>{activeCode.length} chars</span>
        </div>
      }
    >
      <div className="space-y-3 p-3 text-xs">
        <div className="rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/60 p-2.5">
          <div className="text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
            Active File
          </div>
          <div className="mt-1 truncate font-mono text-[11.5px] font-medium text-kumi-fg">
            {activeFile.path}
          </div>
          <div className="mt-1 text-[11px] text-kumi-fg-muted">
            Language: <span className="text-kumi-fg">{activeFile.languageLabel}</span>
          </div>
        </div>

        <div>
          <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
            Symbols
          </div>
          <div className="space-y-1">
            {activeFile.symbols.map((sym) => (
              <div
                key={`${activeFile.id}-${sym.name}`}
                className="flex items-center justify-between rounded-kumi-sm px-2 py-1.5 transition-colors hover:bg-kumi-surface-hover"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <span className="rounded bg-kumi-ring/12 px-1 py-0.5 font-mono text-[9.5px] font-semibold text-kumi-ring uppercase">
                    {sym.kind}
                  </span>
                  <span className="truncate font-mono text-[11.5px] text-kumi-fg">{sym.name}</span>
                </span>
                <span className="font-mono text-[10.5px] text-kumi-fg-muted">L{sym.line}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </WorkbenchPanel>
  )

  const statusBarNode = showStatusBar ? (
    <WorkbenchStatusBar
      leading={
        <>
          <WorkbenchStatusBarItem icon={<GitBranch size={11.5} />}>main</WorkbenchStatusBarItem>
          <WorkbenchStatusBarButton
            icon={<AlertTriangle size={11.5} />}
            tone="warning"
            onClick={() => {
              setBottomTab('problems')
              setBottomOpen(true)
            }}
          >
            0 errors · 2 warnings
          </WorkbenchStatusBarButton>
        </>
      }
      trailing={
        <>
          <WorkbenchStatusBarItem>{activeFile.languageLabel}</WorkbenchStatusBarItem>
          <WorkbenchStatusBarItem>UTF-8</WorkbenchStatusBarItem>
          <WorkbenchStatusBarButton
            active={bottomOpen}
            icon={<PanelBottom size={11.5} />}
            onClick={() => setBottomOpen((v) => !v)}
          >
            Panel
          </WorkbenchStatusBarButton>
          <WorkbenchStatusBarButton
            active={rightOpen}
            icon={<PanelRight size={11.5} />}
            onClick={() => setRightOpen((v) => !v)}
          >
            Outline
          </WorkbenchStatusBarButton>
        </>
      }
    />
  ) : undefined

  const editorBody = (
    <CodeEditor
      value={activeCode}
      onValueChange={(next) => setFileContents((prev) => ({ ...prev, [activeFile.id]: next }))}
      language={activeFile.language}
      toolbar={false}
      statusBar={false}
      className="h-full border-0 rounded-none"
    />
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShellMode('sidebar')}
          className={shellMode === 'sidebar' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          SidebarWorkbench
        </button>
        <button
          type="button"
          onClick={() => setShellMode('tabbed')}
          className={shellMode === 'tabbed' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          TabbedWorkbench
        </button>
        <button
          type="button"
          onClick={() => setSurface((s) => (s === 'flat' ? 'framed' : 'flat'))}
          className={CTRL_BTN}
        >
          <span>surface: {surface}</span>
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen((v) => !v)}
          className={sidebarOpen ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <PanelLeft size={12} />
          <span>Sidebar</span>
        </button>
        <button
          type="button"
          onClick={() => setBottomOpen((v) => !v)}
          className={bottomOpen ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <PanelBottom size={12} />
          <span>Bottom</span>
        </button>
        <button
          type="button"
          onClick={() => setRightOpen((v) => !v)}
          className={rightOpen ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <PanelRight size={12} />
          <span>Right</span>
        </button>
        <button
          type="button"
          onClick={() => setShowStatusBar((v) => !v)}
          className={showStatusBar ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <span>StatusBar</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-bg">
        {shellMode === 'sidebar' ? (
          <SidebarWorkbench
            className="h-full"
            surface={surface}
            rail={railNode}
            sidebar={sidebarNode}
            rightPanel={rightPanelNode}
            rightPanelOpen={rightOpen}
            onRightPanelOpenChange={setRightOpen}
            defaultRightPanelWidth={248}
            rightPanelMinWidth={200}
            rightPanelMaxWidth={380}
            rightPanelResizable
            bottomPanel={bottomPanelNode}
            bottomPanelOpen={bottomOpen}
            onBottomPanelOpenChange={setBottomOpen}
            defaultBottomPanelHeight={164}
            bottomPanelMinHeight={116}
            bottomPanelMaxHeight={320}
            bottomPanelResizable
            statusBar={statusBarNode}
          >
            <WorkbenchCanvas
              header={
                <>
                  {tabStrip}
                  {layoutActionButtons}
                </>
              }
            >
              {editorBody}
            </WorkbenchCanvas>
          </SidebarWorkbench>
        ) : (
          <TabbedWorkbench
            className="h-full"
            surface={surface}
            topBar={
              <WorkbenchTopBar
                leading={
                  <span className="inline-flex items-center gap-1.5 px-1.5 text-xs font-semibold text-kumi-fg">
                    <Sparkles size={13} className="text-kumi-ring" aria-hidden="true" />
                    <span>Kumi Studio</span>
                  </span>
                }
                center={tabStrip}
                trailing={layoutActionButtons}
              />
            }
            rail={railNode}
            sidebar={sidebarNode}
            rightPanel={rightPanelNode}
            rightPanelOpen={rightOpen}
            onRightPanelOpenChange={setRightOpen}
            defaultRightPanelWidth={248}
            rightPanelMinWidth={200}
            rightPanelMaxWidth={380}
            rightPanelResizable
            bottomPanel={bottomPanelNode}
            bottomPanelOpen={bottomOpen}
            onBottomPanelOpenChange={setBottomOpen}
            defaultBottomPanelHeight={164}
            bottomPanelMinHeight={116}
            bottomPanelMaxHeight={320}
            bottomPanelResizable
            statusBar={statusBarNode}
          >
            <WorkbenchCanvas>{editorBody}</WorkbenchCanvas>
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
    expandedIcon: <FolderOpen size={14} />,
    children: [
      {
        id: 'src/adapters',
        label: 'adapters',
        icon: <Folder size={14} />,
        expandedIcon: <FolderOpen size={14} />,
        children: [
          { id: 'src/adapters/Portal.tsx', label: 'Portal.tsx', icon: <FileCode2 size={14} /> },
          { id: 'src/adapters/Select.tsx', label: 'Select.tsx', icon: <FileCode2 size={14} /> }
        ]
      },
      {
        id: 'src/components',
        label: 'components',
        icon: <Folder size={14} />,
        expandedIcon: <FolderOpen size={14} />,
        children: [
          {
            id: 'src/components/canvas',
            label: 'canvas',
            icon: <Folder size={14} />,
            expandedIcon: <FolderOpen size={14} />,
            badge: 'studio',
            children: [
              {
                id: 'src/components/canvas/Canvas.tsx',
                label: 'Canvas.tsx',
                icon: <FileCode2 size={14} />
              },
              {
                id: 'src/components/canvas/WorkflowToolbar.tsx',
                label: 'WorkflowToolbar.tsx',
                icon: <FileCode2 size={14} />
              }
            ]
          },
          { id: 'src/components/tab-group', label: 'tab-group', icon: <Folder size={14} /> },
          { id: 'src/components/panel-group', label: 'panel-group', icon: <Folder size={14} /> },
          { id: 'src/components/viewer', label: 'viewer', icon: <Folder size={14} /> }
        ]
      },
      { id: 'src/tokens.css', label: 'tokens.css', icon: <FileText size={14} />, badge: '26' }
    ]
  },
  {
    id: 'docs',
    label: 'docs',
    icon: <Folder size={14} />,
    expandedIcon: <FolderOpen size={14} />,
    children: [
      { id: 'docs/architecture.md', label: 'architecture.md', icon: <FileText size={14} /> },
      { id: 'docs/styling.md', label: 'styling.md', icon: <FileText size={14} /> }
    ]
  },
  {
    id: 'dist',
    label: 'dist (lazy)',
    icon: <Folder size={14} />,
    expandedIcon: <FolderOpen size={14} />,
    hasChildren: true,
    badge: 'async'
  }
]

function renameTreeNode(
  list: readonly TreeNodeData[],
  targetId: string,
  nextLabel: string
): readonly TreeNodeData[] {
  return list.map((node) => ({
    ...node,
    label: node.id === targetId ? nextLabel : node.label,
    children: node.children ? renameTreeNode(node.children, targetId, nextLabel) : undefined
  }))
}

function deleteTreeNode(list: readonly TreeNodeData[], targetId: string): readonly TreeNodeData[] {
  return list
    .filter((node) => node.id !== targetId)
    .map((node) =>
      node.children ? { ...node, children: deleteTreeNode(node.children, targetId) } : node
    )
}

function insertTreeChild(
  list: readonly TreeNodeData[],
  parentId: string | null,
  newNode: TreeNodeData
): readonly TreeNodeData[] {
  if (parentId === null) return [...list, newNode]
  return list.map((node) => {
    if (node.id === parentId) {
      return { ...node, children: [...(node.children ?? []), newNode] }
    }
    return node.children
      ? { ...node, children: insertTreeChild(node.children, parentId, newNode) }
      : node
  })
}

function treeContainsId(node: TreeNodeData, targetId: string): boolean {
  if (node.id === targetId) return true
  return (node.children ?? []).some((child) => treeContainsId(child, targetId))
}

function extractTreeNode(
  list: readonly TreeNodeData[],
  sourceId: string
): { readonly found: TreeNodeData | null; readonly rest: readonly TreeNodeData[] } {
  let found: TreeNodeData | null = null
  const rest: TreeNodeData[] = []
  for (const node of list) {
    if (node.id === sourceId) {
      found = node
      continue
    }
    if (node.children) {
      const sub = extractTreeNode(node.children, sourceId)
      if (sub.found) {
        found = sub.found
        rest.push({ ...node, children: sub.rest })
        continue
      }
    }
    rest.push(node)
  }
  return { found, rest }
}

function insertTreeRelative(
  list: readonly TreeNodeData[],
  targetId: string,
  position: TreeDropPosition,
  moving: TreeNodeData
): readonly TreeNodeData[] {
  const next: TreeNodeData[] = []
  for (const node of list) {
    if (node.id === targetId) {
      if (position === 'before') {
        next.push(moving, node)
      } else if (position === 'after') {
        next.push(node, moving)
      } else {
        next.push({ ...node, children: [...(node.children ?? []), moving] })
      }
      continue
    }
    if (node.children) {
      next.push({
        ...node,
        children: insertTreeRelative(node.children, targetId, position, moving)
      })
    } else {
      next.push(node)
    }
  }
  return next
}

function moveTreeNode(
  list: readonly TreeNodeData[],
  sourceId: string,
  targetId: string,
  position: TreeDropPosition
): readonly TreeNodeData[] {
  if (sourceId === targetId) return list
  const { found, rest } = extractTreeNode(list, sourceId)
  if (!found || treeContainsId(found, targetId)) return list
  return insertTreeRelative(rest, targetId, position, found)
}

export function TreeViewDemo(): ReactNode {
  const [nodes, setNodes] = useState<readonly TreeNodeData[]>(INITIAL_TREE)
  const [selectedIds, setSelectedIds] = useState<readonly string[]>(['src/tokens.css'])
  const [lastEvent, setLastEvent] = useState(
    'Right-click any row, press F2 to rename, drag to reorder, or expand dist (lazy).'
  )

  const handleLoadChildren = async (node: TreeNodeData): Promise<void> => {
    if (node.id !== 'dist' || node.children) return
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 450)
    })
    const lazyChildren: readonly TreeNodeData[] = [
      { id: 'dist/index.js', label: 'index.js', icon: <FileCode2 size={14} />, badge: '4.1 KB' },
      {
        id: 'dist/canvas.js',
        label: 'canvas.js',
        icon: <FileCode2 size={14} />,
        badge: '32 KB'
      },
      { id: 'dist/styles.css', label: 'styles.css', icon: <FileText size={14} />, badge: '18 KB' }
    ]
    setNodes((prev) =>
      prev.map((item) =>
        item.id === 'dist'
          ? { ...item, label: 'dist', badge: '3', hasChildren: false, children: lazyChildren }
          : item
      )
    )
    setLastEvent('Lazy-loaded 3 build artifacts inside dist/')
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-kumi-fg-muted">
          Selected:{' '}
          <strong className="font-mono text-kumi-fg">{selectedIds.join(', ') || 'none'}</strong>
          <span className="mx-2 text-kumi-border-strong">·</span>
          <span>{lastEvent}</span>
        </span>
        <button
          type="button"
          onClick={() => {
            setNodes(INITIAL_TREE)
            setSelectedIds(['src/tokens.css'])
            setLastEvent('Reset tree to initial snapshot')
          }}
          className={CTRL_BTN}
        >
          <RotateCcw size={12} />
          <span>Reset Tree</span>
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <div className="border-b border-kumi-border bg-kumi-surface-subtle/55 px-2.5 py-1">
          <TreePathBar
            nodes={nodes}
            activeId={selectedIds[0] ?? null}
            rootLabel="kumi"
            onSelect={(node) => {
              setSelectedIds([node.id])
              setLastEvent(`Navigated via TreePathBar → ${node.label}`)
            }}
          />
        </div>
        <TreeView
          nodes={nodes}
          defaultExpandedIds={['src', 'src/adapters', 'src/components', 'src/components/canvas']}
          selectionMode="multiple"
          selectedIds={selectedIds}
          onSelectedIdsChange={setSelectedIds}
          searchable
          allowDrag
          onMoveNode={(sourceId, targetId, position) => {
            setNodes((prev) => moveTreeNode(prev, sourceId, targetId, position))
            setLastEvent(`Moved ${sourceId} ${position} ${targetId}`)
          }}
          onRename={(node, nextName) => {
            setNodes((prev) => renameTreeNode(prev, node.id, nextName))
            setLastEvent(`Renamed ${node.label} → ${nextName}`)
          }}
          onCreate={(parentId, label) => {
            const id = `${parentId ?? 'root'}/${label}-${Date.now().toString(36)}`
            const isFile = label.includes('.')
            setNodes((prev) =>
              insertTreeChild(prev, parentId, {
                id,
                label,
                icon: isFile ? <FileCode2 size={14} /> : <Folder size={14} />,
                children: isFile ? undefined : []
              })
            )
            setSelectedIds([id])
            setLastEvent(`Created ${label}`)
          }}
          onLoadChildren={handleLoadChildren}
          getContextMenuItems={(node, helpers) => [
            {
              id: 'new-item',
              label: 'New File Inside…',
              icon: <Plus size={13} />,
              onSelect: () => helpers.startCreate({ parentId: node.id, placeholder: 'helper.ts' })
            },
            {
              id: 'rename',
              label: 'Rename',
              icon: <Pencil size={13} />,
              shortcut: 'F2',
              onSelect: () => helpers.startRename()
            },
            { type: 'separator', id: 'sep-del' },
            {
              id: 'delete',
              label: 'Delete',
              icon: <Trash2 size={13} />,
              danger: true,
              onSelect: () => {
                setNodes((prev) => deleteTreeNode(prev, node.id))
                setSelectedIds((prev) => prev.filter((id) => id !== node.id))
                setLastEvent(`Deleted ${node.label}`)
              }
            }
          ]}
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
    author: { id: 'u1', name: 'Lin', initials: 'LN', badge: 'Maintainer', avatarColor: '#4f46e5' },
    body: 'Shipped the unified floating workflow studio panels (`WorkflowToolbar`, `WorkflowNodeDrawer`, `WorkflowRunPanel`) and incident-edge highlighting.',
    createdAt: '2026-12-24T09:10:00Z',
    timestampLabel: '09:10',
    pinned: true,
    reactions: [
      { emoji: '🚀', count: 4, reactedByMe: true },
      { emoji: '✨', count: 2, reactedByMe: false }
    ]
  },
  {
    id: 'm2',
    author: { id: 'u1', name: 'Lin', initials: 'LN', badge: 'Maintainer', avatarColor: '#4f46e5' },
    body: 'Consecutive messages within the grouping window fold avatar and header chrome automatically for crisp reading rhythm.',
    createdAt: '2026-12-24T09:10:40Z',
    timestampLabel: '09:10'
  },
  {
    id: 'm3',
    author: { id: 'u3', name: 'Maya', initials: 'MY', badge: 'Design', avatarColor: '#0f766e' },
    body: 'Uploaded the dark-mode elevation contrast audit and updated focus-ring checks across all 27 components.',
    createdAt: '2026-12-24T09:13:00Z',
    timestampLabel: '09:13',
    replyCount: 3,
    replyAuthors: [
      { id: 'u1', name: 'Lin', initials: 'LN', avatarColor: '#4f46e5' },
      { id: 'u2', name: 'Alex', initials: 'AX', avatarColor: '#d97706' }
    ],
    attachments: [
      {
        id: 'att-1',
        name: 'dark-elevation-audit.json',
        kind: 'json',
        meta: '14.2 KB · 27 surfaces',
        icon: <Paperclip size={13} />
      },
      {
        id: 'att-2',
        name: 'workflow-ports-spec.svg',
        kind: 'svg',
        meta: '6.8 KB · vector',
        icon: <Paperclip size={13} />
      }
    ],
    reactions: [{ emoji: '👀', count: 2, reactedByMe: false }]
  },
  {
    id: 'm4',
    author: { id: 'u2', name: 'Alex', initials: 'AX', avatarColor: '#d97706' },
    body: 'Verified all `verify:pack` sandboxes pass with zero optional peers! Hover this message to edit or delete your own post.',
    createdAt: '2026-12-24T09:15:00Z',
    timestampLabel: '09:15',
    replyCount: 2,
    isOwn: true
  },
  {
    id: 'm5',
    author: { id: 'u1', name: 'Lin', initials: 'LN', badge: 'Maintainer', avatarColor: '#4f46e5' },
    body: 'Added bottom selection-bar clearance to `DataGrid` so rows at the bottom of virtualized tables stay fully visible while bulk actions are open.',
    createdAt: '2026-12-24T09:22:00Z',
    timestampLabel: '09:22',
    reactions: [{ emoji: '👍', count: 3, reactedByMe: true }]
  },
  {
    id: 'm6',
    author: { id: 'u3', name: 'Maya', initials: 'MY', badge: 'Design', avatarColor: '#0f766e' },
    body: 'Type `@` or `#` in the composer below to test mention and channel autocomplete, or click any reply pill to inspect its thread.',
    createdAt: '2026-12-24T09:24:00Z',
    timestampLabel: '09:24'
  }
]

const SAMPLE_THREAD_REPLIES: Readonly<
  Record<
    string,
    readonly {
      readonly id: string
      readonly author: string
      readonly body: string
      readonly time: string
    }[]
  >
> = {
  m3: [
    {
      id: 'r1',
      author: 'Lin',
      body: 'Fixed the bottom-docked CommandPalette shadow tint in dark mode — zero white halo now.',
      time: '09:14'
    },
    {
      id: 'r2',
      author: 'Alex',
      body: 'Confirmed TabGroup chrome variant seam and TraceViewer filter elevation look clean.',
      time: '09:16'
    },
    {
      id: 'r3',
      author: 'Maya',
      body: 'Sign-off complete! Ready for final verification.',
      time: '09:18'
    }
  ],
  m4: [
    {
      id: 'r4',
      author: 'Lin',
      body: 'Also verified `WorkflowToolbar` exports cleanly in both NodeNext and Bundler matrices.',
      time: '09:17'
    },
    {
      id: 'r5',
      author: 'Maya',
      body: 'Awesome — zero peer leaks confirmed.',
      time: '09:19'
    }
  ]
}

export function ChatThreadDemo(): ReactNode {
  const [variant, setVariant] = useState<ChatThreadVariant>('channel')
  const [messages, setMessages] = useState<readonly ChatMessageItem[]>(INITIAL_CHAT)
  const [showTyping, setShowTyping] = useState(false)
  const [unreadBeforeId, setUnreadBeforeId] = useState<string | null>('m5')
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const activeThreadMessage = useMemo(
    () => messages.find((m) => m.id === activeThreadId) ?? null,
    [messages, activeThreadId]
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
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
        <button
          type="button"
          onClick={() => setShowTyping((v) => !v)}
          className={showTyping ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <MessageSquare size={12} />
          <span>{showTyping ? 'Typing: On' : 'Simulate Typing'}</span>
        </button>
        <button
          type="button"
          onClick={() => setUnreadBeforeId((prev) => (prev ? null : 'm5'))}
          className={unreadBeforeId ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <span>{unreadBeforeId ? 'Clear Unread Divider' : 'Show Unread Divider'}</span>
        </button>
        {notice ? <span className="ml-auto text-xs text-kumi-fg-muted">{notice}</span> : null}
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <div className="min-w-0 flex-1">
          <ChatThread
            variant={variant}
            messages={messages}
            currentUserId="u2"
            unreadBeforeId={unreadBeforeId}
            typingUsers={showTyping ? [{ id: 'u3', name: 'Maya', initials: 'MY' }] : undefined}
            mentions={[
              { id: 'u1', label: 'Lin', kind: 'user', subtitle: 'Maintainer' },
              { id: 'u2', label: 'Alex', kind: 'user', subtitle: 'Core' },
              { id: 'u3', label: 'Maya', kind: 'user', subtitle: 'Design' }
            ]}
            channels={[
              { id: 'c1', label: 'design-tokens', kind: 'channel', subtitle: 'Theme presets' },
              { id: 'c2', label: 'workflow-studio', kind: 'channel', subtitle: 'Canvas & DAG' }
            ]}
            onSendMessage={(body) => {
              setMessages((prev) => [
                ...prev,
                {
                  id: `m-${Date.now()}`,
                  author: { id: 'u2', name: 'Alex', initials: 'AX', avatarColor: '#d97706' },
                  body,
                  createdAt: new Date().toISOString(),
                  timestampLabel: 'Now',
                  isOwn: true
                }
              ])
              setUnreadBeforeId(null)
            }}
            onEditMessage={(messageId, nextBody) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === messageId
                    ? { ...m, body: nextBody, editedAt: new Date().toISOString() }
                    : m
                )
              )
              setNotice('Saved message edit')
            }}
            onDeleteMessage={(messageId) => {
              setMessages((prev) => prev.filter((m) => m.id !== messageId))
              if (activeThreadId === messageId) setActiveThreadId(null)
              setNotice('Deleted message')
            }}
            onOpenThread={(message) => {
              setActiveThreadId(message.id)
              setNotice(`Opened thread for ${message.author.name}'s message`)
            }}
            onOpenAttachment={(attachment) => {
              setNotice(`Inspected attachment: ${attachment.name}`)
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

        {activeThreadMessage ? (
          <aside className="flex w-72 shrink-0 flex-col border-l border-kumi-border bg-kumi-surface-subtle/40">
            <div className="flex items-center justify-between border-b border-kumi-border px-3 py-2.5">
              <div className="text-xs font-semibold text-kumi-fg">
                Thread · {activeThreadMessage.author.name}
              </div>
              <button
                type="button"
                aria-label="Close thread preview"
                onClick={() => setActiveThreadId(null)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <X size={13} />
              </button>
            </div>
            <div className="border-b border-kumi-border/70 px-3 py-2.5 text-xs text-kumi-fg-muted">
              {activeThreadMessage.body}
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
              {(SAMPLE_THREAD_REPLIES[activeThreadMessage.id] ?? []).length > 0 ? (
                (SAMPLE_THREAD_REPLIES[activeThreadMessage.id] ?? []).map((reply) => (
                  <div
                    key={reply.id}
                    className="rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <strong className="font-semibold text-kumi-fg">{reply.author}</strong>
                      <span className="text-kumi-fg-muted">{reply.time}</span>
                    </div>
                    <p className="mt-1 leading-relaxed text-kumi-fg-muted">{reply.body}</p>
                  </div>
                ))
              ) : (
                <div className="text-xs text-kumi-fg-muted">No replies yet in this thread.</div>
              )}
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  )
}
