// Interactive showcase demos for all 6 L2 editor components: WorkflowCanvas, CodeEditor, MarkdownEditor, DataGrid, KanbanBoard, PropertyInspector (playground-only).
import {
  Canvas,
  createCanvasController,
  createCanvasRegistry,
  resolveUpstreamVariables,
  WorkflowNodeDrawer,
  WorkflowSection,
  WorkflowTemplateEditor,
  type CanvasNode,
  type CanvasNodeCatalogItem
} from '@jeryfan/kumi/canvas'
import { CodeEditor, type CodeEditorDiagnostic, type CodeLanguage } from '@jeryfan/kumi/code-editor'
import { DataGrid, type DataGridColumn } from '@jeryfan/kumi/data-grid'
import {
  PropertyInspector,
  type InspectorSection,
  type InspectorValues
} from '@jeryfan/kumi/inspector'
import {
  KanbanBoard,
  type KanbanCardData,
  type KanbanColumnData,
  type KanbanLayout
} from '@jeryfan/kumi/kanban'
import { MarkdownViewer } from '@jeryfan/kumi/markdown'
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
import { Bot, Columns3, GitBranch, ListCollapse, Play, Sparkles, Terminal } from 'lucide-react'
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'

const CTRL_BTN =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'
const CTRL_BTN_ACTIVE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring bg-kumi-surface-subtle px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'

/* ============================================================================
 * 1. WorkflowCanvas
 * ========================================================================== */

interface DemoNodeData {
  readonly prompt?: string
  readonly model?: string
}

function readNodeData(raw: unknown): DemoNodeData {
  if (typeof raw !== 'object' || raw === null) return {}
  // Why: CanvasNode.data is type-erased to unknown in controller snapshots; narrowing verifies string fields safely.
  const rec = raw as Record<string, unknown>
  return {
    prompt: typeof rec.prompt === 'string' ? rec.prompt : undefined,
    model: typeof rec.model === 'string' ? rec.model : undefined
  }
}

const canvasRegistry = createCanvasRegistry()
  .register<'trigger', DemoNodeData>({
    type: 'trigger',
    label: 'Start Trigger',
    render: ({ node }) => (
      <div className="text-[11px] text-kumi-fg-muted">
        Entry payload: <code className="font-mono text-kumi-fg">query, locale</code>
        <span className="sr-only">{node.id}</span>
      </div>
    )
  })
  .register<'llm', DemoNodeData>({
    type: 'llm',
    label: 'LLM Step',
    render: ({ node }) => (
      <div className="space-y-1 text-[11px]">
        <div className="font-mono text-kumi-fg">{node.data.model ?? 'claude-sonnet-4'}</div>
        <div className="line-clamp-2 text-kumi-fg-muted">{node.data.prompt ?? ''}</div>
      </div>
    )
  })
  .register<'output', DemoNodeData>({
    type: 'output',
    label: 'Final Response',
    render: ({ node }) => (
      <div className="text-[11px] text-kumi-fg-muted">
        Returns <code className="font-mono text-kumi-fg">{node.data.prompt ?? '{{llm.text}}'}</code>
      </div>
    )
  })

const NODE_CATALOG: readonly CanvasNodeCatalogItem<DemoNodeData>[] = [
  {
    type: 'llm',
    label: 'LLM Step',
    category: 'AI',
    icon: <Bot size={14} />,
    tone: 'info',
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    createData: () => ({ model: 'claude-sonnet-4', prompt: 'Summarize {{start.query}}' })
  },
  {
    type: 'output',
    label: 'Output',
    category: 'Flow',
    icon: <Sparkles size={14} />,
    tone: 'success',
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    createData: () => ({ prompt: '{{llm.text}}' })
  }
]

const INITIAL_NODES: readonly CanvasNode<DemoNodeData>[] = [
  {
    id: 'start',
    type: 'trigger',
    title: 'Start Trigger',
    position: { x: 40, y: 140 },
    width: 220,
    tone: 'accent',
    icon: <Play size={14} />,
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      { name: 'query', label: 'User Query', type: 'string' },
      { name: 'locale', label: 'Locale', type: 'string' }
    ],
    data: {}
  },
  {
    id: 'llm',
    type: 'llm',
    title: 'Draft Summary',
    position: { x: 340, y: 120 },
    width: 250,
    tone: 'info',
    icon: <Bot size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [{ name: 'text', label: 'Summary Text', type: 'string' }],
    data: {
      model: 'claude-sonnet-4',
      prompt: 'Summarize {{start.query}} in {{start.locale}} with crisp bullet points.'
    }
  },
  {
    id: 'end',
    type: 'output',
    title: 'Final Response',
    position: { x: 670, y: 140 },
    width: 220,
    tone: 'success',
    icon: <GitBranch size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    data: { prompt: '{{llm.text}}' }
  }
]

export function WorkflowCanvasDemo(): ReactNode {
  const controller = useMemo(
    () =>
      createCanvasController({
        initialNodes: INITIAL_NODES,
        initialEdges: [
          { id: 'e1', source: 'start', sourcePort: 'out', target: 'llm', targetPort: 'in' },
          { id: 'e2', source: 'llm', sourcePort: 'out', target: 'end', targetPort: 'in' }
        ]
      }),
    []
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )
  const selectedNode = useMemo(() => {
    const id = snapshot.selectedNodeIds[0]
    return id ? (snapshot.nodes.find((n) => n.id === id) ?? null) : null
  }, [snapshot.nodes, snapshot.selectedNodeIds])

  const selectedData = useMemo(
    () => (selectedNode ? readNodeData(selectedNode.data) : {}),
    [selectedNode]
  )

  const upstreamGroups = useMemo(() => {
    if (!selectedNode) return []
    return resolveUpstreamVariables({
      nodeId: selectedNode.id,
      nodes: snapshot.nodes,
      edges: snapshot.edges
    })
  }, [selectedNode, snapshot.edges, snapshot.nodes])

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden p-4">
      <div className="relative h-full w-full overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <Canvas
          controller={controller}
          registry={canvasRegistry}
          nodeCatalog={NODE_CATALOG}
          controlsLayout="rail"
          showMinimap
          className="h-full border-0"
        />

        {selectedNode ? (
          <div className="absolute top-3 end-3 bottom-3 z-20 w-80 max-w-[calc(100%-24px)]">
            <WorkflowNodeDrawer
              nodeId={selectedNode.id}
              appearance="floating"
              title={selectedNode.title}
              onTitleChange={(title) => controller.updateNode(selectedNode.id, { title })}
              icon={selectedNode.icon}
              outputs={selectedNode.outputsSchema}
              onClose={() => controller.clearSelection()}
              className="h-full"
            >
              <WorkflowSection title="Prompt Template (type / or {)">
                <WorkflowTemplateEditor
                  value={selectedData.prompt ?? ''}
                  onChange={(nextPrompt) =>
                    controller.updateNode(selectedNode.id, {
                      data: { ...selectedData, prompt: nextPrompt }
                    })
                  }
                  variableGroups={upstreamGroups}
                  placeholder="Type / or { to insert upstream variables…"
                />
              </WorkflowSection>
            </WorkflowNodeDrawer>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/* ============================================================================
 * 2. CodeEditor
 * ========================================================================== */

const CODE_SAMPLES: Readonly<Record<'typescript' | 'json' | 'css', string>> = {
  typescript: `import { KumiProvider } from '@jeryfan/kumi'\nimport { getThemePresetVariables } from '@jeryfan/kumi/themes'\n\nexport function AppShell({ children }: { children: React.ReactNode }) {\n  const vars = getThemePresetVariables('warm-paper', 'light')\n  return <KumiProvider style={vars}>{children}</KumiProvider>\n}\n`,
  json: `{\n  "name": "@jeryfan/kumi",\n  "exports": {\n    ".": "./dist/index.js",\n    "./themes": "./dist/themes/index.js"\n  }\n}\n`,
  css: `@layer theme.kumi {\n  :root {\n    --kumi-bg: #f8f7f5;\n    --kumi-ring: #5b6b82;\n  }\n}\n`
}

const TS_DIAGNOSTICS: readonly CodeEditorDiagnostic[] = [
  {
    line: 4,
    severity: 'info',
    source: 'kumi',
    message: 'Server-Safe helper getThemePresetVariables can run in RSC.'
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

interface ComponentRow {
  readonly id: string
  readonly name: string
  readonly domain: 'shell' | 'viewers' | 'editors' | 'ai'
  readonly subpath: string
  readonly gzipBytes: number
  readonly status: 'stable' | 'polished'
}

const INITIAL_ROWS: readonly ComponentRow[] = Array.from({ length: 120 }, (_, idx) => {
  const domains = ['shell', 'viewers', 'editors', 'ai'] as const
  const domain = domains[idx % domains.length]
  return {
    id: `row-${idx + 1}`,
    name: `Component #${String(idx + 1).padStart(3, '0')}`,
    domain,
    subpath: `@jeryfan/kumi/${domain}-${idx + 1}`,
    gzipBytes: 1200 + ((idx * 347) % 6400),
    status: idx % 3 === 0 ? 'polished' : 'stable'
  }
})

export function DataGridDemo(): ReactNode {
  const [rows, setRows] = useState<readonly ComponentRow[]>(INITIAL_ROWS)

  const columns = useMemo<readonly DataGridColumn<ComponentRow>[]>(
    () => [
      {
        id: 'name',
        header: 'Component',
        accessorKey: 'name',
        width: 190,
        pinned: 'left',
        sortable: true,
        editable: true,
        editKind: 'text'
      },
      {
        id: 'domain',
        header: 'Domain',
        accessorKey: 'domain',
        width: 120,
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
        width: 240,
        sortable: true
      },
      {
        id: 'gzipBytes',
        header: 'Gzip (B)',
        accessorKey: 'gzipBytes',
        width: 130,
        align: 'end',
        numeric: true,
        sortable: true,
        editable: true,
        editKind: 'number'
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        width: 120,
        sortable: true
      }
    ],
    []
  )

  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
        <DataGrid
          rows={rows}
          columns={columns}
          getRowId={(row) => row.id}
          selectionMode="multiple"
          onCellCommit={(targetRow, columnId, nextValue) => {
            setRows((prev) =>
              prev.map((row) => {
                if (row.id !== targetRow.id) return row
                if (columnId === 'name') return { ...row, name: nextValue }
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
    identifier: 'KUMI-12',
    title: 'Add keyboard focus tests for WorkbenchRail',
    priority: 'medium',
    assignee: 'Lin'
  },
  {
    id: 'k2',
    columnId: 'in_progress',
    identifier: 'KUMI-15',
    title: 'Refine warm-paper dark contrast tokens',
    priority: 'high',
    assignee: 'Alex',
    subtasks: { completed: 2, total: 3 }
  },
  {
    id: 'k3',
    columnId: 'review',
    identifier: 'KUMI-18',
    title: 'Verify KanbanBoard accordion layout ARIA',
    priority: 'urgent',
    assignee: 'Sam',
    commentCount: 4
  },
  {
    id: 'k4',
    columnId: 'done',
    identifier: 'KUMI-09',
    title: 'Ship SidebarWorkbench collapsible rightPanel',
    priority: 'low',
    assignee: 'Lin'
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
          onMoveCard={({ cardId, toColumnId }) => {
            setCards((prev) =>
              prev.map((c) => (c.id === cardId ? { ...c, columnId: toColumnId } : c))
            )
          }}
          onCreateCard={({ columnId, title }) => {
            setCards((prev) => [
              ...prev,
              {
                id: `k-${Date.now()}`,
                columnId,
                identifier: `KUMI-${prev.length + 20}`,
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
        key: 'width',
        label: 'Width',
        kind: 'number',
        defaultValue: 320,
        min: 180,
        max: 640,
        unit: 'px',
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
  width: 320,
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
