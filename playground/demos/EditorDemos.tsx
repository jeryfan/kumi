// Interactive showcase demos for CodeEditor, MarkdownEditor, DataGrid, KanbanBoard, and PropertyInspector (playground-only).
import { CodeEditor, type CodeEditorDiagnostic, type CodeLanguage } from '@jeryfan/kumi/code-editor'
import { DataGrid, type DataGridColumn } from '@jeryfan/kumi/data-grid'
import {
  PropertyInspector,
  type InspectorSection,
  type InspectorValues
} from '@jeryfan/kumi/inspector'
import {
  KanbanBoard,
  moveKanbanCard,
  type KanbanCardData,
  type KanbanColumnData,
  type KanbanLayout
} from '@jeryfan/kumi/kanban'
import { MarkdownViewer } from '@jeryfan/kumi/markdown'
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
import { Columns3, ListCollapse, Terminal } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'

const CTRL_BTN =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'
const CTRL_BTN_ACTIVE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring bg-kumi-surface-subtle px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'

/* ============================================================================
 * 2. CodeEditor
 * ========================================================================== */

const CODE_SAMPLES: Readonly<Record<'typescript' | 'json' | 'css', string>> = {
  typescript: `import { KumiProvider, type KumiDensity } from '@jeryfan/kumi'
import { getThemePresetVariables, type KumiThemePresetId } from '@jeryfan/kumi/themes'
import { CommandPalette, type CommandItem, type CommandPaletteScope } from '@jeryfan/kumi/command-palette'
import { useMemo, useState, type ReactNode } from 'react'

export interface WorkspaceShellProps {
  readonly preset?: KumiThemePresetId
  readonly theme?: 'light' | 'dark'
  readonly density?: KumiDensity
  readonly children: ReactNode
}

const SCOPES: readonly CommandPaletteScope[] = [
  { id: 'all', label: 'All' },
  { id: 'commands', label: 'Commands' },
  { id: 'files', label: 'Files' }
]

export function WorkspaceShell({
  preset = 'warm-paper',
  theme = 'light',
  density = 'default',
  children
}: WorkspaceShellProps): ReactNode {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const themeVars = useMemo(() => getThemePresetVariables(preset, theme), [preset, theme])

  const items: readonly CommandItem[] = [
    { id: 'new-flow', label: 'Create Workflow', scope: 'commands', shortcut: '⌘N' },
    { id: 'tokens', label: 'src/tokens.css', scope: 'files' }
  ]

  return (
    <KumiProvider theme={theme} density={density} style={themeVars}>
      {children}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={items}
        scopes={SCOPES}
      />
    </KumiProvider>
  )
}
`,
  json: `{
  "name": "@jeryfan/kumi",
  "version": "0.1.0",
  "type": "module",
  "sideEffects": ["**/*.css"],
  "exports": {
    ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js" },
    "./styles.css": "./dist/styles.css",
    "./tailwind.css": "./dist/tailwind.css",
    "./themes": { "types": "./dist/themes/index.d.ts", "import": "./dist/themes/index.js" },
    "./canvas": { "types": "./dist/components/canvas/index.d.ts", "import": "./dist/components/canvas/index.js" },
    "./data-grid": { "types": "./dist/components/data-grid/index.d.ts", "import": "./dist/components/data-grid/index.js" },
    "./command-palette": { "types": "./dist/components/command-palette/index.d.ts", "import": "./dist/components/command-palette/index.js" }
  }
}
`,
  css: `@layer theme.kumi {
  :root {
    --kumi-bg: #f8f7f5;
    --kumi-surface: #ffffff;
    --kumi-surface-subtle: #f3f1ed;
    --kumi-border: #e5e1d8;
    --kumi-ring: #5b6b82;
    --kumi-radius-md: 7px;
    --kumi-radius-lg: 10px;
  }

  [data-theme='dark'] {
    --kumi-bg: #111110;
    --kumi-surface: #181816;
    --kumi-surface-subtle: #20201d;
    --kumi-border: #2c2b27;
    --kumi-ring: #8fa3be;
  }
}
`
}

const TS_DIAGNOSTICS: readonly CodeEditorDiagnostic[] = [
  {
    line: 2,
    severity: 'info',
    source: 'kumi',
    message: 'getThemePresetVariables is server-safe and zero-runtime in React Server Components.'
  },
  {
    line: 28,
    severity: 'warning',
    source: 'react-hooks',
    message: 'Memoize items array with useMemo to avoid rebuilding fuzzy index on every render.'
  },
  {
    line: 35,
    severity: 'error',
    source: 'ts(2322)',
    message: 'Provide onSelect handler on CommandItem or handle command execution in onSelectItem.'
  }
]

export function CodeEditorDemo(): ReactNode {
  const [lang, setLang] = useState<'typescript' | 'json' | 'css'>('typescript')
  const [codeByLang, setCodeByLang] = useState<Record<string, string>>({ ...CODE_SAMPLES })

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        {(['typescript', 'json', 'css'] as const).map((next) => (
          <button
            key={next}
            type="button"
            onClick={() => setLang(next)}
            className={lang === next ? CTRL_BTN_ACTIVE : CTRL_BTN}
          >
            <Terminal size={12} />
            <span>{next}</span>
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <CodeEditor
          value={codeByLang[lang] ?? ''}
          onValueChange={(next) => setCodeByLang((prev) => ({ ...prev, [lang]: next }))}
          language={lang as CodeLanguage}
          diagnostics={lang === 'typescript' ? TS_DIAGNOSTICS : []}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 3. MarkdownEditor
 * ========================================================================== */

const INITIAL_MARKDOWN = `# Component Craft Checklist

Type \`/\` on a new line to open the built-in block command menu.

## Quality Gates
- [x] Zero \`!important\` and zero global resets
- [x] All 27 components work without \`<KumiProvider>\`
- [x] \`verify:pack\` passes across Node16 / NodeNext / Bundler

## Example
\`\`\`tsx
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
\`\`\`
`

export function MarkdownEditorDemo(): ReactNode {
  const [markdown, setMarkdown] = useState(INITIAL_MARKDOWN)

  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <MarkdownEditor
          value={markdown}
          onValueChange={setMarkdown}
          defaultMode="split"
          renderPreview={(source) => (
            <MarkdownViewer
              source={{ kind: 'text', text: source }}
              toolbar={false}
              className="border-0"
            />
          )}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 4. DataGrid
 * ========================================================================== */

interface ServiceTelemetryRow {
  readonly id: string
  readonly service: string
  readonly domain: 'shell' | 'viewers' | 'editors' | 'ai'
  readonly subpath: string
  readonly gzipBytes: number
  readonly p95Ms: number
  readonly status: 'healthy' | 'degraded'
  readonly owner: string
}

const SERVICE_SEEDS = [
  { name: 'TabGroup', domain: 'shell' as const, subpath: '@jeryfan/kumi/tab-group', owner: 'Lin' },
  {
    name: 'PanelGroup',
    domain: 'shell' as const,
    subpath: '@jeryfan/kumi/panel-group',
    owner: 'Alex'
  },
  {
    name: 'CommandPalette',
    domain: 'shell' as const,
    subpath: '@jeryfan/kumi/command-palette',
    owner: 'Sam'
  },
  { name: 'TreeView', domain: 'shell' as const, subpath: '@jeryfan/kumi/tree-view', owner: 'Lin' },
  {
    name: 'FileViewer',
    domain: 'viewers' as const,
    subpath: '@jeryfan/kumi/viewer',
    owner: 'Maya'
  },
  {
    name: 'LogViewer',
    domain: 'viewers' as const,
    subpath: '@jeryfan/kumi/log-viewer',
    owner: 'Alex'
  },
  {
    name: 'TraceViewer',
    domain: 'viewers' as const,
    subpath: '@jeryfan/kumi/trace-viewer',
    owner: 'Maya'
  },
  {
    name: 'WorkflowCanvas',
    domain: 'editors' as const,
    subpath: '@jeryfan/kumi/canvas',
    owner: 'Sam'
  },
  {
    name: 'DataGrid',
    domain: 'editors' as const,
    subpath: '@jeryfan/kumi/data-grid',
    owner: 'Lin'
  },
  {
    name: 'AgentThread',
    domain: 'ai' as const,
    subpath: '@jeryfan/kumi/ai',
    owner: 'Maya'
  }
]

const INITIAL_ROWS: readonly ServiceTelemetryRow[] = Array.from({ length: 80 }, (_, idx) => {
  const seed = SERVICE_SEEDS[idx % SERVICE_SEEDS.length]
  const batch = Math.floor(idx / SERVICE_SEEDS.length) + 1
  return {
    id: `row-${idx + 1}`,
    service: batch === 1 ? seed.name : `${seed.name} · R${batch}`,
    domain: seed.domain,
    subpath: seed.subpath,
    gzipBytes: 2400 + ((idx * 613) % 9800),
    p95Ms: 8 + ((idx * 17) % 140),
    status: idx % 9 === 0 ? 'degraded' : 'healthy',
    owner: seed.owner
  }
})

export function DataGridDemo(): ReactNode {
  const [rows, setRows] = useState<readonly ServiceTelemetryRow[]>(INITIAL_ROWS)
  const [loading, setLoading] = useState(false)

  const columns = useMemo<readonly DataGridColumn<ServiceTelemetryRow>[]>(
    () => [
      {
        id: 'service',
        header: 'Module',
        accessorKey: 'service',
        width: 196,
        pinned: 'left',
        sortable: true,
        editable: true,
        editKind: 'text'
      },
      {
        id: 'domain',
        header: 'Domain',
        accessorKey: 'domain',
        width: 112,
        sortable: true,
        editable: true,
        editKind: 'select',
        editOptions: [
          { value: 'shell', label: 'shell' },
          { value: 'viewers', label: 'viewers' },
          { value: 'editors', label: 'editors' },
          { value: 'ai', label: 'ai' }
        ]
      },
      {
        id: 'subpath',
        header: 'Export Subpath',
        accessorKey: 'subpath',
        width: 230,
        sortable: true
      },
      {
        id: 'gzipBytes',
        header: 'Gzip (B)',
        accessorKey: 'gzipBytes',
        width: 118,
        align: 'end',
        numeric: true,
        sortable: true,
        editable: true,
        editKind: 'number'
      },
      {
        id: 'p95Ms',
        header: 'Render P95',
        accessorKey: 'p95Ms',
        width: 112,
        align: 'end',
        numeric: true,
        sortable: true,
        cell: ({ row }) => `${row.p95Ms} ms`
      },
      {
        id: 'status',
        header: 'Health',
        accessorKey: 'status',
        width: 118,
        sortable: true,
        cell: ({ row }) => (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              row.status === 'healthy'
                ? 'bg-kumi-success/12 text-kumi-success'
                : 'bg-kumi-warning/15 text-kumi-warning'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                row.status === 'healthy' ? 'bg-kumi-success' : 'bg-kumi-warning'
              }`}
            />
            {row.status}
          </span>
        )
      }
    ],
    []
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-kumi-fg-muted">
          80 virtualized rows · zero-jump floating multi-select bar · double-click cells to edit
        </span>
        <button
          type="button"
          onClick={() => setLoading((prev) => !prev)}
          className={loading ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <span>{loading ? 'Skeleton: ON' : 'Test Skeleton Loading'}</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <DataGrid
          rows={rows}
          columns={columns}
          getRowId={(row) => row.id}
          loading={loading}
          selectionMode="multiple"
          renderExpandedRow={(row) => (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs text-kumi-fg-muted">
              <div>
                <span className="font-medium text-kumi-fg">{row.service}</span> · Maintainer:{' '}
                <span className="text-kumi-fg">{row.owner}</span> · Subpath{' '}
                <code className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-kumi-fg">
                  {row.subpath}
                </code>
              </div>
              <span className="font-mono text-[11px]">
                Bundle {row.gzipBytes.toLocaleString()} B · P95 {row.p95Ms}ms
              </span>
            </div>
          )}
          renderSelectionActions={(selected) => (
            <button
              type="button"
              onClick={() =>
                setRows((prev) =>
                  prev.map((row) =>
                    selected.some((item) => item.id === row.id)
                      ? { ...row, status: row.status === 'healthy' ? 'degraded' : 'healthy' }
                      : row
                  )
                )
              }
              className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
            >
              Toggle Health ({selected.length})
            </button>
          )}
          onCellCommit={(targetRow, columnId, nextValue) => {
            setRows((prev) =>
              prev.map((row) => {
                if (row.id !== targetRow.id) return row
                if (columnId === 'service') return { ...row, service: nextValue }
                if (columnId === 'gzipBytes') {
                  const parsed = Number(nextValue)
                  return Number.isFinite(parsed) ? { ...row, gzipBytes: parsed } : row
                }
                if (
                  columnId === 'domain' &&
                  (nextValue === 'shell' ||
                    nextValue === 'viewers' ||
                    nextValue === 'editors' ||
                    nextValue === 'ai')
                ) {
                  return { ...row, domain: nextValue }
                }
                return row
              })
            )
          }}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 5. KanbanBoard (Columns & Narrow-Sidebar Accordion)
 * ========================================================================== */

const KANBAN_COLUMNS: readonly KanbanColumnData[] = [
  { id: 'todo', title: 'To Do', color: '#78716c' },
  { id: 'in_progress', title: 'In Progress', color: '#2563eb', wipLimit: 2 },
  { id: 'review', title: 'Review', color: '#d97706' },
  { id: 'done', title: 'Done', color: '#059669' }
]

const INITIAL_CARDS: readonly KanbanCardData[] = [
  {
    id: 'k1',
    columnId: 'todo',
    identifier: 'KUMI-41',
    title: 'Add keyboard focus tests for WorkbenchRail',
    description: 'Verify roving focus when collapsing sidebar on narrow containers.',
    priority: 'medium',
    assignee: 'Lin',
    tags: [{ id: 't-a11y', label: 'a11y', color: '#2563eb' }],
    dueDate: 'Dec 29'
  },
  {
    id: 'k2',
    columnId: 'todo',
    identifier: 'KUMI-44',
    title: 'Benchmark 10k virtualized rows in LogViewer',
    priority: 'low',
    assignee: 'Alex',
    tags: [{ id: 't-perf', label: 'perf', color: '#64748b' }]
  },
  {
    id: 'k3',
    columnId: 'in_progress',
    identifier: 'KUMI-35',
    title: 'Unify WorkflowToolbar floating orchestration controls',
    description:
      'Connect live Run/Stop, Checklist severity badges, ENV CRUD, and VariableInspector.',
    priority: 'urgent',
    assignee: 'Sam',
    tags: [
      { id: 't-canvas', label: 'canvas', color: '#4f46e5' },
      { id: 't-polish', label: 'polish', color: '#0284c7' }
    ],
    subtasks: { completed: 4, total: 5 },
    commentCount: 6,
    dueDate: 'Dec 25',
    overdue: true
  },
  {
    id: 'k4',
    columnId: 'in_progress',
    identifier: 'KUMI-38',
    title: 'Refine DataGrid floating selection bar bottom clearance',
    priority: 'high',
    assignee: 'Lin',
    tags: [{ id: 't-grid', label: 'data-grid', color: '#d97706' }],
    subtasks: { completed: 2, total: 3 },
    dueDate: 'Dec 27'
  },
  {
    id: 'k5',
    columnId: 'in_progress',
    identifier: 'KUMI-39',
    title: 'Audit dark-mode elevation across all 27 components',
    priority: 'high',
    assignee: 'Maya',
    tags: [{ id: 't-theme', label: 'theme', color: '#7c3aed' }],
    commentCount: 3
  },
  {
    id: 'k6',
    columnId: 'review',
    identifier: 'KUMI-32',
    title: 'Verify CommandPalette bottom scope menu and bottom sheet',
    priority: 'high',
    assignee: 'Alex',
    tags: [{ id: 't-shell', label: 'shell', color: '#0284c7' }],
    commentCount: 4,
    subtasks: { completed: 3, total: 3 }
  },
  {
    id: 'k7',
    columnId: 'review',
    identifier: 'KUMI-34',
    title: 'Convert all loading states to spinner-only accessibility contract',
    priority: 'medium',
    assignee: 'Maya',
    tags: [{ id: 't-a11y-2', label: 'a11y', color: '#059669' }]
  },
  {
    id: 'k8',
    columnId: 'done',
    identifier: 'KUMI-21',
    title: 'Ship SidebarWorkbench collapsible rightPanel',
    priority: 'low',
    assignee: 'Lin',
    tags: [{ id: 't-shell-2', label: 'shell', color: '#059669' }]
  },
  {
    id: 'k9',
    columnId: 'done',
    identifier: 'KUMI-24',
    title: 'Add 4-tier nested light/dark CSS variable cascades',
    priority: 'medium',
    assignee: 'Sam',
    tags: [{ id: 't-tokens', label: 'tokens', color: '#64748b' }]
  }
]

export function KanbanBoardDemo(): ReactNode {
  const [layout, setLayout] = useState<KanbanLayout>('columns')
  const [cards, setCards] = useState<readonly KanbanCardData[]>(INITIAL_CARDS)

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setLayout('columns')}
          className={layout === 'columns' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <Columns3 size={12} />
          <span>layout: columns</span>
        </button>
        <button
          type="button"
          onClick={() => setLayout('accordion')}
          className={layout === 'accordion' ? CTRL_BTN_ACTIVE : CTRL_BTN}
        >
          <ListCollapse size={12} />
          <span>layout: accordion (narrow sidebar)</span>
        </button>
      </div>

      <div
        className={`min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface ${
          layout === 'accordion' ? 'mx-auto w-full max-w-sm' : 'w-full'
        }`}
      >
        <KanbanBoard
          layout={layout}
          columns={KANBAN_COLUMNS}
          cards={cards}
          allowCreate
          allowDrag
          allowCollapse
          toolbar={layout === 'columns'}
          searchable={layout === 'columns'}
          onMoveCard={({ cardId, toColumnId, toIndex }) => {
            setCards((prev) => moveKanbanCard(prev, cardId, toColumnId, toIndex).cards)
          }}
          onCreateCard={({ columnId, title }) => {
            setCards((prev) => [
              ...prev,
              {
                id: `k-${Date.now()}`,
                columnId,
                identifier: `KUMI-${prev.length + 45}`,
                title,
                priority: 'medium'
              }
            ])
          }}
          onDeleteCard={(card) => {
            setCards((prev) => prev.filter((c) => c.id !== card.id))
          }}
          className="h-full border-0"
        />
      </div>
    </div>
  )
}

/* ============================================================================
 * 6. PropertyInspector
 * ========================================================================== */

const INSPECTOR_SECTIONS: readonly InspectorSection[] = [
  {
    id: 'general',
    title: 'Component Surface',
    fields: [
      { key: 'title', label: 'Title', kind: 'text', defaultValue: 'Release Spec' },
      {
        key: 'variant',
        label: 'Variant',
        kind: 'select',
        defaultValue: 'chrome',
        options: [
          { value: 'chrome', label: 'Chrome' },
          { value: 'underline', label: 'Underline' },
          { value: 'pill', label: 'Pill' }
        ]
      },
      {
        key: 'maxTokens',
        label: 'Max Tokens',
        kind: 'number',
        defaultValue: 2048,
        min: 128,
        max: 32768,
        unit: 'tokens',
        scrub: true
      },
      {
        key: 'opacity',
        label: 'Opacity',
        kind: 'slider',
        defaultValue: 0.92,
        min: 0,
        max: 1,
        step: 0.02
      },
      {
        key: 'accent',
        label: 'Accent',
        kind: 'color',
        defaultValue: '#5b6b82',
        swatches: ['#262522', '#5b6b82', '#0d9488', '#d97706']
      },
      { key: 'resizable', label: 'Resizable', kind: 'boolean', defaultValue: true }
    ]
  },
  {
    id: 'advanced',
    title: 'Variables & Metadata',
    fields: [
      {
        key: 'inputVar',
        label: 'Upstream Variable',
        kind: 'variable',
        defaultValue: 'start.query',
        variables: [
          { key: 'start.query', name: 'query', group: 'Start', valueType: 'string' },
          { key: 'llm.text', name: 'text', group: 'LLM', valueType: 'string' }
        ]
      },
      {
        key: 'prompt',
        label: 'Template',
        kind: 'template',
        defaultValue: 'Inspect {{start.query}} with {{llm.text}}',
        variables: [
          { key: 'start.query', name: 'query', group: 'Start', valueType: 'string' },
          { key: 'llm.text', name: 'text', group: 'LLM', valueType: 'string' }
        ]
      },
      { key: 'tags', label: 'Tags', kind: 'tags', defaultValue: ['react-19', 'esm', 'base-ui'] },
      {
        key: 'headers',
        label: 'Headers',
        kind: 'kv',
        defaultValue: [{ key: 'Accept', value: 'application/json' }]
      }
    ]
  }
]

const INITIAL_INSPECTOR_VALUES: InspectorValues = {
  title: 'Release Spec',
  variant: 'chrome',
  maxTokens: 2048,
  opacity: 0.92,
  accent: '#5b6b82',
  resizable: true,
  inputVar: 'start.query',
  prompt: 'Inspect {{start.query}} with {{llm.text}}',
  tags: ['react-19', 'esm', 'base-ui'],
  headers: [{ key: 'Accept', value: 'application/json' }]
}

export function PropertyInspectorDemo(): ReactNode {
  const [values, setValues] = useState<InspectorValues>(INITIAL_INSPECTOR_VALUES)

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(320px,420px)_1fr]">
      <div className="min-h-0 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <PropertyInspector
          sections={INSPECTOR_SECTIONS}
          values={values}
          onChange={(next) => setValues(next)}
          searchable
          className="h-full border-0"
        />
      </div>

      <div className="flex min-h-0 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4">
        <div className="mb-2 text-xs font-semibold text-kumi-fg">Live Inspector Values</div>
        <pre className="min-h-0 flex-1 overflow-auto rounded-kumi-md border border-kumi-border bg-kumi-bg/65 p-3 font-mono text-xs text-kumi-fg">
          {JSON.stringify(values, null, 2)}
        </pre>
      </div>
    </div>
  )
}
