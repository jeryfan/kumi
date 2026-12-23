// Route #/canvas: Flow Canvas — Coze-style AI workflow studio with live execution trace and node inspector (playground-only).
import { useKumi } from '@jeryfan/kumi'
import {
  Canvas,
  createCanvasController,
  createCanvasRegistry,
  type CanvasEdge,
  type CanvasEdgeStyle,
  type CanvasNode,
  type CanvasNodeCatalogItem
} from '@jeryfan/kumi/canvas'
import { Content } from '@jeryfan/kumi/content'
import {
  Bot,
  Code2,
  Database,
  GitBranch,
  Globe,
  Play,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'

interface TriggerNodeData {
  readonly triggerType: string
  readonly fields: readonly string[]
}

interface KnowledgeNodeData {
  readonly dataset: string
  readonly topK: number
  readonly threshold: number
}

interface ConditionNodeData {
  readonly expression: string
  readonly branches: readonly string[]
}

interface LlmNodeData {
  readonly model: string
  readonly temperature: number
  readonly systemPrompt: string
}

interface HttpNodeData {
  readonly method: 'GET' | 'POST'
  readonly endpoint: string
  readonly timeoutMs: number
}

interface CodeNodeData {
  readonly runtime: string
  readonly summary: string
}

interface OutputNodeData {
  readonly format: string
  readonly stream: boolean
}

interface FlowNodeMap {
  readonly trigger: TriggerNodeData
  readonly knowledge: KnowledgeNodeData
  readonly condition: ConditionNodeData
  readonly llm: LlmNodeData
  readonly http: HttpNodeData
  readonly code: CodeNodeData
  readonly output: OutputNodeData
}

interface RunTraceEntry {
  readonly nodeId: string
  readonly title: string
  readonly durationMs: number
  readonly outputPreview: string
}

function createFlowRegistry() {
  return createCanvasRegistry<FlowNodeMap>()
    .register({
      type: 'trigger',
      label: 'Start',
      category: 'Entry',
      tone: 'accent',
      icon: <Sparkles size={14} />,
      defaultWidth: 232,
      inputs: [],
      outputs: [{ id: 'out', label: 'Payload', dataType: 'any' }],
      createData: () => ({ triggerType: 'Chat Input', fields: ['user_query', 'locale'] }),
      render: ({ node }) => (
        <div className="space-y-1.5 text-[11.5px]">
          <div className="flex items-center justify-between text-kumi-fg-muted">
            <span>Source</span>
            <span className="font-medium text-kumi-fg">{node.data.triggerType}</span>
          </div>
          <div className="flex flex-wrap gap-1 pt-0.5">
            {node.data.fields.map((field) => (
              <span
                key={field}
                className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted"
              >
                {field}
              </span>
            ))}
          </div>
        </div>
      )
    })
    .register({
      type: 'knowledge',
      label: 'Knowledge',
      category: 'Retrieval',
      tone: 'info',
      icon: <Database size={14} />,
      defaultWidth: 248,
      inputs: [{ id: 'in', label: 'Query', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Chunks', dataType: 'any' }],
      createData: () => ({ dataset: 'kumi-docs-v2', topK: 5, threshold: 0.78 }),
      render: ({ node }) => (
        <div className="space-y-1.5 text-[11.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-kumi-fg-muted">Index</span>
            <span className="truncate font-mono text-[11px] font-medium text-kumi-fg">
              {node.data.dataset}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
            <div className="rounded-kumi-sm bg-kumi-surface-subtle px-2 py-1">
              <div className="text-[10px] text-kumi-fg-muted">Top-K</div>
              <div className="font-mono text-[11px] font-semibold text-kumi-fg">
                {node.data.topK}
              </div>
            </div>
            <div className="rounded-kumi-sm bg-kumi-surface-subtle px-2 py-1">
              <div className="text-[10px] text-kumi-fg-muted">Min score</div>
              <div className="font-mono text-[11px] font-semibold text-kumi-fg">
                {node.data.threshold.toFixed(2)}
              </div>
            </div>
          </div>
        </div>
      )
    })
    .register({
      type: 'condition',
      label: 'Intent Router',
      category: 'Logic',
      tone: 'warning',
      icon: <GitBranch size={14} />,
      defaultWidth: 248,
      inputs: [{ id: 'in', label: 'Context', dataType: 'any' }],
      outputs: [
        { id: 'technical', label: 'Technical', dataType: 'any' },
        { id: 'escalate', label: 'Escalate', dataType: 'any' }
      ],
      createData: () => ({
        expression: 'confidence >= 0.80',
        branches: ['Technical', 'Escalate']
      }),
      render: ({ node }) => (
        <div className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle/80 px-2 py-1.5 font-mono text-[11px] text-kumi-fg">
          {node.data.expression}
        </div>
      )
    })
    .register({
      type: 'llm',
      label: 'LLM Reasoner',
      category: 'Model',
      tone: 'accent',
      icon: <Bot size={14} />,
      defaultWidth: 262,
      resizable: true,
      inputs: [{ id: 'in', label: 'Prompt', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Response', dataType: 'any' }],
      createData: () => ({
        model: 'claude-sonnet-4',
        temperature: 0.2,
        systemPrompt: 'Answer with concise grounded citations.'
      }),
      render: ({ node }) => (
        <div className="space-y-1.5 text-[11.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-kumi-fg">
              {node.data.model}
            </span>
            <span className="font-mono text-[10.5px] text-kumi-fg-muted">
              T={node.data.temperature.toFixed(1)}
            </span>
          </div>
          <p className="m-0 line-clamp-2 text-[11px] leading-snug text-kumi-fg-muted">
            {node.data.systemPrompt}
          </p>
        </div>
      )
    })
    .register({
      type: 'http',
      label: 'Webhook Tool',
      category: 'Integration',
      tone: 'success',
      icon: <Globe size={14} />,
      defaultWidth: 248,
      inputs: [{ id: 'in', label: 'Ticket', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Receipt', dataType: 'any' }],
      createData: () => ({
        method: 'POST',
        endpoint: '/v1/tickets/escalate',
        timeoutMs: 4000
      }),
      render: ({ node }) => (
        <div className="space-y-1 text-[11.5px]">
          <div className="flex items-center gap-1.5">
            <span className="rounded-kumi-sm bg-kumi-success/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-kumi-success">
              {node.data.method}
            </span>
            <span className="truncate font-mono text-[11px] text-kumi-fg">
              {node.data.endpoint}
            </span>
          </div>
          <div className="text-[10.5px] text-kumi-fg-muted">Timeout {node.data.timeoutMs}ms</div>
        </div>
      )
    })
    .register({
      type: 'code',
      label: 'Code Transform',
      category: 'Logic',
      tone: 'info',
      icon: <Code2 size={14} />,
      defaultWidth: 242,
      inputs: [{ id: 'in', label: 'Input', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Output', dataType: 'any' }],
      createData: () => ({
        runtime: 'TypeScript',
        summary: 'Normalize citations and redact PII'
      }),
      render: ({ node }) => (
        <div className="space-y-1 text-[11.5px]">
          <span className="inline-block rounded-kumi-sm bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
            {node.data.runtime}
          </span>
          <p className="m-0 text-[11px] text-kumi-fg-muted">{node.data.summary}</p>
        </div>
      )
    })
    .register({
      type: 'output',
      label: 'Reply Output',
      category: 'Delivery',
      tone: 'success',
      icon: <Send size={14} />,
      defaultWidth: 232,
      inputs: [{ id: 'in', label: 'Answer', dataType: 'any' }],
      outputs: [],
      createData: () => ({ format: 'Markdown Stream', stream: true }),
      render: ({ node }) => (
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="text-kumi-fg-muted">{node.data.format}</span>
          <span className="rounded-full bg-kumi-success/14 px-2 py-0.5 text-[10px] font-semibold text-kumi-success">
            {node.data.stream ? 'Stream' : 'JSON'}
          </span>
        </div>
      )
    })
}

function createInitialFlowNodes(): readonly CanvasNode[] {
  return [
    {
      id: 'node-start',
      type: 'trigger',
      title: 'Start',
      subtitle: 'Entry',
      position: { x: 40, y: 170 },
      width: 224,
      tone: 'accent',
      icon: <Sparkles size={14} />,
      inputs: [],
      outputs: [{ id: 'out', label: 'Payload', dataType: 'any' }],
      data: {
        triggerType: 'Chat Input',
        fields: ['user_query', 'locale']
      } satisfies TriggerNodeData
    },
    {
      id: 'node-knowledge',
      type: 'knowledge',
      title: 'Knowledge Base',
      subtitle: 'Retrieval',
      position: { x: 344, y: 158 },
      width: 244,
      tone: 'info',
      icon: <Database size={14} />,
      inputs: [{ id: 'in', label: 'Query', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Chunks', dataType: 'any' }],
      data: { dataset: 'kumi-docs-v2', topK: 5, threshold: 0.78 } satisfies KnowledgeNodeData
    },
    {
      id: 'node-router',
      type: 'condition',
      title: 'Intent Router',
      subtitle: 'Logic',
      position: { x: 672, y: 156 },
      width: 246,
      tone: 'warning',
      icon: <GitBranch size={14} />,
      inputs: [{ id: 'in', label: 'Context', dataType: 'any' }],
      outputs: [
        { id: 'technical', label: 'Technical', dataType: 'any' },
        { id: 'escalate', label: 'Escalate', dataType: 'any' }
      ],
      data: {
        expression: 'confidence >= 0.80',
        branches: ['Technical', 'Escalate']
      } satisfies ConditionNodeData
    },
    {
      id: 'node-llm',
      type: 'llm',
      title: 'LLM Synthesizer',
      subtitle: 'Model',
      position: { x: 1006, y: 64 },
      width: 264,
      resizable: true,
      tone: 'accent',
      icon: <Bot size={14} />,
      inputs: [{ id: 'in', label: 'Prompt', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Response', dataType: 'any' }],
      data: {
        model: 'claude-sonnet-4',
        temperature: 0.2,
        systemPrompt: 'Synthesize concise answers with verified doc citations.'
      } satisfies LlmNodeData
    },
    {
      id: 'node-webhook',
      type: 'http',
      title: 'Ticket Escalation',
      subtitle: 'Integration',
      position: { x: 1006, y: 266 },
      width: 264,
      tone: 'success',
      icon: <Globe size={14} />,
      inputs: [{ id: 'in', label: 'Ticket', dataType: 'any' }],
      outputs: [{ id: 'out', label: 'Receipt', dataType: 'any' }],
      data: {
        method: 'POST',
        endpoint: '/v1/tickets/escalate',
        timeoutMs: 4000
      } satisfies HttpNodeData
    },
    {
      id: 'node-output',
      type: 'output',
      title: 'Reply Output',
      subtitle: 'Delivery',
      position: { x: 1354, y: 168 },
      width: 226,
      tone: 'success',
      icon: <Send size={14} />,
      inputs: [{ id: 'in', label: 'Answer', dataType: 'any' }],
      outputs: [],
      data: { format: 'Markdown Stream', stream: true } satisfies OutputNodeData
    }
  ]
}

function createInitialFlowEdges(): readonly CanvasEdge[] {
  return [
    {
      id: 'edge-start-kb',
      source: 'node-start',
      sourcePort: 'out',
      target: 'node-knowledge',
      targetPort: 'in'
    },
    {
      id: 'edge-kb-router',
      source: 'node-knowledge',
      sourcePort: 'out',
      target: 'node-router',
      targetPort: 'in'
    },
    {
      id: 'edge-router-llm',
      source: 'node-router',
      sourcePort: 'technical',
      target: 'node-llm',
      targetPort: 'in',
      label: 'score >= 0.80'
    },
    {
      id: 'edge-router-webhook',
      source: 'node-router',
      sourcePort: 'escalate',
      target: 'node-webhook',
      targetPort: 'in',
      label: 'fallback'
    },
    {
      id: 'edge-llm-output',
      source: 'node-llm',
      sourcePort: 'out',
      target: 'node-output',
      targetPort: 'in'
    },
    {
      id: 'edge-webhook-output',
      source: 'node-webhook',
      sourcePort: 'out',
      target: 'node-output',
      targetPort: 'in'
    }
  ]
}

const RUN_STEPS: readonly {
  readonly nodeId: string
  readonly edgeId?: string
  readonly durationMs: number
  readonly preview: string
}[] = [
  {
    nodeId: 'node-start',
    durationMs: 24,
    preview: '{"user_query":"How does Kumi scope portals in dark mode?","locale":"en"}'
  },
  {
    nodeId: 'node-knowledge',
    edgeId: 'edge-start-kb',
    durationMs: 148,
    preview: '5 chunks matched (top score 0.94: styling-and-theming.md)'
  },
  {
    nodeId: 'node-router',
    edgeId: 'edge-kb-router',
    durationMs: 62,
    preview: 'branch = "technical" (confidence 0.94 >= 0.80)'
  },
  {
    nodeId: 'node-llm',
    edgeId: 'edge-router-llm',
    durationMs: 412,
    preview: 'Generated grounded answer referencing KumiProvider internalPortalHostRef.'
  },
  {
    nodeId: 'node-output',
    edgeId: 'edge-llm-output',
    durationMs: 36,
    preview: 'Streamed 184 tokens to client channel.'
  }
]

export function FlowCanvasApp(): ReactNode {
  const { dir } = useKumi()
  const registry = useMemo(() => createFlowRegistry(), [])
  const catalog = useMemo<readonly CanvasNodeCatalogItem[]>(() => registry.list(), [registry])
  const controller = useMemo(
    () =>
      createCanvasController({
        initialNodes: createInitialFlowNodes(),
        initialEdges: createInitialFlowEdges(),
        registry
      }),
    [registry]
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )

  const [edgeStyle, setEdgeStyle] = useState<CanvasEdgeStyle>('bezier')
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [running, setRunning] = useState(false)
  const [traceLog, setTraceLog] = useState<readonly RunTraceEntry[]>([])
  const runTimersRef = useRef<number[]>([])

  const selectedNode = useMemo(() => {
    const id = snapshot.selectedNodeIds[0]
    if (!id) return null
    return snapshot.nodes.find((n) => n.id === id) ?? null
  }, [snapshot.nodes, snapshot.selectedNodeIds])

  const clearRunTimers = useCallback(() => {
    for (const timer of runTimersRef.current) {
      window.clearTimeout(timer)
    }
    runTimersRef.current = []
  }, [])

  useEffect(() => clearRunTimers, [clearRunTimers])

  useEffect(() => {
    if (!inspectorOpen) {
      controller.commitTransaction()
    }
  }, [inspectorOpen, controller])

  const graphSignature = useMemo(() => {
    const nodeSig = snapshot.nodes.map((n) => n.id).join(',')
    const edgeSig = snapshot.edges
      .map((e) => `${e.id}:${e.source}:${e.sourcePort}->${e.target}:${e.targetPort}`)
      .join(',')
    return `${nodeSig}|${edgeSig}`
  }, [snapshot.nodes, snapshot.edges])

  const prevGraphSignatureRef = useRef(graphSignature)
  useEffect(() => {
    if (prevGraphSignatureRef.current === graphSignature) return
    prevGraphSignatureRef.current = graphSignature
    if (running) return
    setTraceLog((prev) => (prev.length > 0 ? [] : prev))
    const snap = controller.getSnapshot()
    for (const node of snap.nodes) {
      if ((node.status && node.status !== 'idle') || node.durationMs !== undefined) {
        controller.setNodeStatus(node.id, 'idle', { statusText: undefined, durationMs: undefined })
      }
    }
    for (const edge of snap.edges) {
      if ((edge.status && edge.status !== 'idle') || edge.animated) {
        controller.updateEdge(edge.id, { status: 'idle', animated: false })
      }
    }
  }, [graphSignature, running, controller])

  const resetRunVisuals = useCallback(() => {
    clearRunTimers()
    setRunning(false)
    const snap = controller.getSnapshot()
    for (const node of snap.nodes) {
      controller.setNodeStatus(node.id, 'idle', { statusText: undefined, durationMs: undefined })
    }
    for (const edge of snap.edges) {
      controller.updateEdge(edge.id, { status: 'idle', animated: false })
    }
  }, [clearRunTimers, controller])

  const handleToggleRun = useCallback(() => {
    if (running) {
      resetRunVisuals()
      return
    }
    resetRunVisuals()
    setRunning(true)
    setTraceLog([])

    const snap = controller.getSnapshot()
    const nodeIds = new Set(snap.nodes.map((n) => n.id))
    const edgeIds = new Set(snap.edges.map((e) => e.id))

    let elapsed = 80
    for (const step of RUN_STEPS) {
      if (!nodeIds.has(step.nodeId)) continue
      const startAt = elapsed
      const finishAt = elapsed + 380

      runTimersRef.current.push(
        window.setTimeout(() => {
          if (step.edgeId && edgeIds.has(step.edgeId)) {
            controller.updateEdge(step.edgeId, { status: 'running', animated: true })
          }
          controller.setNodeStatus(step.nodeId, 'running', {
            statusText: 'Running',
            durationMs: undefined
          })
        }, startAt)
      )

      runTimersRef.current.push(
        window.setTimeout(() => {
          if (step.edgeId && edgeIds.has(step.edgeId)) {
            controller.updateEdge(step.edgeId, { status: 'success', animated: false })
          }
          controller.setNodeStatus(step.nodeId, 'success', {
            statusText: 'Succeeded',
            durationMs: step.durationMs
          })
          const targetNode = controller.getSnapshot().nodes.find((n) => n.id === step.nodeId)
          if (!targetNode) return
          setTraceLog((prev) => [
            ...prev,
            {
              nodeId: step.nodeId,
              title: targetNode.title,
              durationMs: step.durationMs,
              outputPreview: step.preview
            }
          ])
        }, finishAt)
      )

      elapsed = finishAt + 90
    }

    runTimersRef.current.push(
      window.setTimeout(() => {
        if (nodeIds.has('node-webhook')) {
          controller.setNodeStatus('node-webhook', 'skipped', {
            statusText: 'Skipped',
            durationMs: undefined
          })
        }
        setRunning(false)
      }, elapsed + 60)
    )
  }, [running, resetRunVisuals, controller])

  const totalRunMs = useMemo(
    () => traceLog.reduce((sum, entry) => sum + entry.durationMs, 0),
    [traceLog]
  )

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg">
      {/* Compact Studio Top Bar */}
      <header className="flex h-11 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <TaskViewBackButton compact />
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <span className="truncate text-[13px] font-semibold tracking-tight text-kumi-fg">
            Support Triage Flow
          </span>
          <span className="hidden rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] font-medium text-kumi-fg-muted sm:inline-flex">
            {running
              ? 'Running…'
              : totalRunMs > 0
                ? `Passed · ${totalRunMs}ms`
                : `${snapshot.nodes.length} nodes`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Edge curve style switch */}
          <div className="hidden items-center rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-0.5 sm:inline-flex">
            {(['bezier', 'smoothstep'] as const).map((styleOption) => (
              <button
                key={styleOption}
                type="button"
                aria-pressed={edgeStyle === styleOption}
                onClick={() => setEdgeStyle(styleOption)}
                className={`h-6 rounded-[4px] border px-2 text-[11px] font-medium transition-colors ${
                  edgeStyle === styleOption
                    ? 'border-kumi-border-strong bg-kumi-surface text-kumi-fg shadow-2xs'
                    : 'border-transparent text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                {styleOption === 'bezier' ? 'Bezier' : 'Step'}
              </button>
            ))}
          </div>

          {traceLog.length > 0 && !running ? (
            <button
              type="button"
              onClick={() => {
                resetRunVisuals()
                setTraceLog([])
              }}
              title="Reset run status"
              aria-label="Reset run status"
              className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
            >
              <RotateCcw size={13} />
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleToggleRun}
            className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md px-2.5 text-[11.5px] font-semibold transition-colors ${
              running
                ? 'border border-kumi-danger/40 bg-kumi-danger/10 text-kumi-danger hover:bg-kumi-danger/15'
                : 'bg-kumi-accent text-kumi-accent-fg hover:opacity-90'
            }`}
          >
            {running ? (
              <Square size={11} fill="currentColor" />
            ) : (
              <Play size={11} fill="currentColor" />
            )}
            <span>{running ? 'Stop' : 'Test Run'}</span>
          </button>

          <button
            type="button"
            onClick={() => setInspectorOpen((prev) => !prev)}
            aria-pressed={inspectorOpen}
            title="Toggle node inspector"
            aria-label="Toggle node inspector"
            className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2 text-[11.5px] font-medium transition-colors ${
              inspectorOpen
                ? 'border-kumi-ring/50 bg-kumi-ring/10 text-kumi-fg'
                : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <SlidersHorizontal size={13} />
            <span className="hidden sm:inline">Inspector</span>
          </button>

          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <QuickThemeControls />
        </div>
      </header>

      {/* Canvas Workspace + Floating/Docked Inspector */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="min-w-0 flex-1">
          <Canvas
            controller={controller}
            registry={registry}
            nodeCatalog={catalog}
            edgeStyle={edgeStyle}
            onNodeDoubleClick={() => setInspectorOpen(true)}
          />
        </div>

        {inspectorOpen ? (
          <Content
            surface="default"
            bordered
            padding="none"
            radius="none"
            resizable={dir === 'rtl' ? ['right'] : ['left']}
            defaultWidth={312}
            minWidth={260}
            maxWidth={440}
            className="h-full border-y-0 border-e-0"
            header={
              <div className="flex w-full items-center justify-between gap-2 px-3 py-2">
                <span className="truncate text-xs font-semibold text-kumi-fg">
                  {selectedNode ? selectedNode.title : 'Run Inspector'}
                </span>
                <button
                  type="button"
                  aria-label="Close inspector"
                  onClick={() => setInspectorOpen(false)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  <X size={13} />
                </button>
              </div>
            }
          >
            <div className="space-y-4 p-3.5 text-xs">
              {selectedNode ? (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="kumi-flow-node-title"
                      className="block text-[11px] font-medium text-kumi-fg-muted"
                    >
                      Title
                    </label>
                    <input
                      id="kumi-flow-node-title"
                      type="text"
                      value={selectedNode.title}
                      onFocus={() => controller.beginTransaction()}
                      onBlur={() => controller.commitTransaction()}
                      onChange={(event) =>
                        controller.updateNode(selectedNode.id, { title: event.target.value })
                      }
                      className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg focus:border-kumi-ring focus:outline-none"
                    />
                  </div>

                  {selectedNode.type === 'llm' ? (
                    <div className="space-y-2.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="kumi-flow-llm-model"
                          className="block text-[11px] font-medium text-kumi-fg-muted"
                        >
                          Model
                        </label>
                        <select
                          id="kumi-flow-llm-model"
                          value={(selectedNode.data as LlmNodeData).model}
                          onChange={(event) =>
                            controller.updateNodeData<LlmNodeData>(selectedNode.id, (prev) => ({
                              ...prev,
                              model: event.target.value
                            }))
                          }
                          className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-xs text-kumi-fg focus:border-kumi-ring focus:outline-none"
                        >
                          <option value="claude-sonnet-4">claude-sonnet-4</option>
                          <option value="gemini-2.5-pro">gemini-2.5-pro</option>
                          <option value="gpt-4.1">gpt-4.1</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="kumi-flow-llm-prompt"
                          className="block text-[11px] font-medium text-kumi-fg-muted"
                        >
                          System prompt
                        </label>
                        <textarea
                          id="kumi-flow-llm-prompt"
                          rows={3}
                          value={(selectedNode.data as LlmNodeData).systemPrompt}
                          onFocus={() => controller.beginTransaction()}
                          onBlur={() => controller.commitTransaction()}
                          onChange={(event) =>
                            controller.updateNodeData<LlmNodeData>(selectedNode.id, (prev) => ({
                              ...prev,
                              systemPrompt: event.target.value
                            }))
                          }
                          className="w-full rounded-kumi-md border border-kumi-border bg-kumi-surface p-2 text-xs leading-relaxed text-kumi-fg focus:border-kumi-ring focus:outline-none"
                        />
                      </div>
                    </div>
                  ) : null}

                  <div className="grid grid-cols-2 gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/60 p-2.5 font-mono text-[11px]">
                    <div>
                      <div className="text-[10px] text-kumi-fg-muted">Position X</div>
                      <div className="font-semibold text-kumi-fg">
                        {Math.round(selectedNode.position.x)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-kumi-fg-muted">Position Y</div>
                      <div className="font-semibold text-kumi-fg">
                        {Math.round(selectedNode.position.y)}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-kumi-md border border-dashed border-kumi-border p-3 text-center text-[11.5px] text-kumi-fg-muted">
                  Select a node to inspect parameters.
                </div>
              )}

              {traceLog.length > 0 ? (
                <div className="space-y-2 border-t border-kumi-border pt-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-kumi-fg">
                    <span>Execution Trace</span>
                    <span className="font-mono text-[10.5px] text-kumi-success">
                      {totalRunMs}ms
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {traceLog.map((entry) => (
                      <div
                        key={entry.nodeId}
                        className="rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/50 p-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-kumi-fg">{entry.title}</span>
                          <span className="font-mono text-[10px] text-kumi-fg-muted">
                            {entry.durationMs}ms
                          </span>
                        </div>
                        <p className="mt-1 mb-0 break-words font-mono text-[10.5px] text-kumi-fg-muted">
                          {entry.outputPreview}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </Content>
        ) : null}
      </div>
    </div>
  )
}
