// Interactive showcase demos for all 6 L2 editor components: WorkflowCanvas, CodeEditor, MarkdownEditor, DataGrid, KanbanBoard, PropertyInspector (playground-only).
import {
  Canvas,
  createCanvasController,
  createCanvasRegistry,
  resolveUpstreamVariables,
  WorkflowConditionBuilder,
  WorkflowKeyValueEditor,
  WorkflowModelPicker,
  WorkflowNodeDrawer,
  WorkflowPromptEditor,
  WorkflowRunPanel,
  WorkflowSection,
  WorkflowSegmentedControl,
  WorkflowTemplateEditor,
  WorkflowToggleRow,
  type CanvasNode,
  type CanvasNodeCatalogItem,
  type WorkflowConditionBranch,
  type WorkflowKeyValueEntry,
  type WorkflowModelOption,
  type WorkflowModelParameters,
  type WorkflowPromptMessage,
  type WorkflowRunRecord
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
import {
  Bot,
  Columns3,
  Copy,
  GitBranch,
  Globe,
  ListCollapse,
  Play,
  Sparkles,
  Terminal,
  Trash2
} from 'lucide-react'
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'

const CTRL_BTN =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'
const CTRL_BTN_ACTIVE =
  'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring bg-kumi-surface-subtle px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45'

/* ============================================================================
 * 1. WorkflowCanvas — Production Multi-Node Support Triage Showcase
 * ========================================================================== */

interface WorkflowDemoNodeData {
  readonly description?: string
  readonly modelId?: string
  readonly modelParams?: WorkflowModelParameters
  readonly messages?: readonly WorkflowPromptMessage[]
  readonly structuredJson?: boolean
  readonly memoryEnabled?: boolean
  readonly branches?: readonly WorkflowConditionBranch[]
  readonly httpMethod?: 'GET' | 'POST' | 'PUT'
  readonly httpUrl?: string
  readonly kvEntries?: readonly WorkflowKeyValueEntry[]
  readonly template?: string
}

const DEMO_MODELS: readonly WorkflowModelOption[] = [
  {
    id: 'claude-sonnet-4',
    label: 'Claude Sonnet 4',
    provider: 'Anthropic',
    contextWindow: '200K',
    capabilities: ['vision', 'tools', 'reasoning']
  },
  {
    id: 'gpt-4.1',
    label: 'GPT-4.1',
    provider: 'OpenAI',
    contextWindow: '1M',
    capabilities: ['vision', 'tools', 'json']
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    provider: 'Google',
    contextWindow: '2M',
    capabilities: ['vision', 'tools', 'reasoning', 'json']
  }
]

const DEFAULT_MODEL_PARAMS: WorkflowModelParameters = {
  temperature: 0.3,
  topP: 0.85,
  maxTokens: 2048,
  temperatureEnabled: true,
  topPEnabled: true,
  maxTokensEnabled: true
}

function readNodeData(raw: unknown): WorkflowDemoNodeData {
  if (typeof raw !== 'object' || raw === null) return {}
  // Why: CanvasNode.data is erased to unknown in controller snapshots; safely narrow the known demo shape.
  return raw as WorkflowDemoNodeData
}

const NODE_ACCENTS: Readonly<Record<string, string>> = {
  trigger: '#3b82f6',
  llm: '#6366f1',
  branch: '#0ea5e9',
  http: '#d97706',
  output: '#059669'
}

const canvasRegistry = createCanvasRegistry()
  .register<'trigger', WorkflowDemoNodeData>({
    type: 'trigger',
    label: 'Start',
    render: ({ node }) => (
      <div className="space-y-1 text-[11px] text-kumi-fg-muted">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-kumi-fg">query</span>
          <span className="rounded bg-kumi-surface-subtle px-1 font-mono text-[9.5px]">string</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-kumi-fg">tier</span>
          <span className="rounded bg-kumi-surface-subtle px-1 font-mono text-[9.5px]">string</span>
        </div>
        <span className="sr-only">{node.id}</span>
      </div>
    )
  })
  .register<'llm', WorkflowDemoNodeData>({
    type: 'llm',
    label: 'LLM',
    render: ({ node }) => {
      const model = DEMO_MODELS.find((m) => m.id === node.data.modelId)
      return (
        <div className="space-y-1.5 text-[11px]">
          <div className="inline-flex items-center gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] text-kumi-fg">
            <Sparkles size={11} className="text-kumi-ring" aria-hidden="true" />
            <span>{model?.label ?? node.data.modelId ?? 'Claude Sonnet 4'}</span>
          </div>
          <div className="line-clamp-2 text-kumi-fg-muted">
            {node.data.messages?.[1]?.text ?? node.data.messages?.[0]?.text ?? ''}
          </div>
        </div>
      )
    }
  })
  .register<'branch', WorkflowDemoNodeData>({
    type: 'branch',
    label: 'IF / ELSE',
    render: ({ node }) => (
      <div className="space-y-1 text-[11px] text-kumi-fg-muted">
        <div className="flex items-center justify-between">
          <span className="font-mono font-semibold text-kumi-ring">IF</span>
          <span>{node.data.branches?.[0]?.conditions.length ?? 2} conditions</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="font-mono font-semibold text-kumi-fg">ELIF 1</span>
          <span>Urgent fallback</span>
        </div>
      </div>
    )
  })
  .register<'http', WorkflowDemoNodeData>({
    type: 'http',
    label: 'HTTP Request',
    render: ({ node }) => (
      <div className="flex items-center gap-1.5 text-[11px]">
        <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold text-kumi-warning">
          {node.data.httpMethod ?? 'POST'}
        </span>
        <span className="truncate font-mono text-kumi-fg-muted">
          {node.data.httpUrl ?? 'https://api.kumi.dev/escalate'}
        </span>
      </div>
    )
  })
  .register<'output', WorkflowDemoNodeData>({
    type: 'output',
    label: 'Answer',
    render: ({ node }) => (
      <div className="line-clamp-2 font-mono text-[11px] text-kumi-fg-muted">
        {node.data.template ?? '{{llm.text}}'}
      </div>
    )
  })

const NODE_CATALOG: readonly CanvasNodeCatalogItem<WorkflowDemoNodeData>[] = [
  {
    type: 'llm',
    label: 'LLM Step',
    category: 'AI',
    icon: <Bot size={14} />,
    tone: 'info',
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    createData: () => ({
      description: 'Classify customer intent and draft a concise reply.',
      modelId: 'claude-sonnet-4',
      modelParams: DEFAULT_MODEL_PARAMS,
      messages: [
        { id: 'm-sys', role: 'system', text: 'Classify urgency and answer concisely.' },
        { id: 'm-user', role: 'user', text: 'Ticket: {{start.query}}' }
      ],
      structuredJson: true
    })
  },
  {
    type: 'branch',
    label: 'IF / ELSE Router',
    category: 'Logic',
    icon: <GitBranch size={14} />,
    tone: 'accent',
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [
      { id: 'if', label: 'IF', side: 'right' },
      { id: 'else', label: 'ELSE', side: 'right' }
    ],
    createData: () => ({
      description: 'Route high-priority enterprise issues to escalation webhook.',
      branches: [
        {
          id: 'case-if',
          logicalOperator: 'and',
          conditions: [{ id: 'c1', variable: 'llm.severity', operator: 'is', value: 'high' }]
        }
      ]
    })
  },
  {
    type: 'http',
    label: 'HTTP Request',
    category: 'Tools',
    icon: <Globe size={14} />,
    tone: 'warning',
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    createData: () => ({
      description: 'Notify on-call channel via webhook.',
      httpMethod: 'POST',
      httpUrl: 'https://api.kumi.dev/v1/escalations',
      kvEntries: [{ id: 'h1', key: 'X-Priority', value: '{{llm.severity}}' }]
    })
  },
  {
    type: 'output',
    label: 'Final Answer',
    category: 'Flow',
    icon: <Sparkles size={14} />,
    tone: 'success',
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    createData: () => ({
      description: 'Return final synthesized response to the caller.',
      template: '{{llm.text}}'
    })
  }
]

const INITIAL_NODES: readonly CanvasNode<WorkflowDemoNodeData>[] = [
  {
    id: 'start',
    type: 'trigger',
    title: 'Start',
    position: { x: 36, y: 170 },
    width: 210,
    tone: 'accent',
    icon: <Play size={14} />,
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      { name: 'query', label: 'Customer Query', type: 'string', description: 'Raw ticket content' },
      { name: 'tier', label: 'Plan Tier', type: 'string', description: 'enterprise | pro | free' },
      { name: 'locale', label: 'Locale', type: 'string', description: 'BCP-47 response locale' }
    ],
    data: {
      description: 'Entry variables passed from the support portal webhook.',
      kvEntries: [
        {
          id: 'in-1',
          key: 'query',
          value: 'Checkout webhook timing out in EU region',
          type: 'string'
        },
        { id: 'in-2', key: 'tier', value: 'enterprise', type: 'string' },
        { id: 'in-3', key: 'locale', value: 'zh-CN', type: 'string' }
      ]
    }
  },
  {
    id: 'llm',
    type: 'llm',
    title: 'Intent Classifier',
    position: { x: 300, y: 148 },
    width: 244,
    tone: 'info',
    icon: <Bot size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      {
        name: 'text',
        label: 'Draft Reply',
        type: 'string',
        description: 'Generated customer response'
      },
      { name: 'severity', label: 'Severity', type: 'string', description: 'low | medium | high' },
      {
        name: 'usage',
        label: 'Token Usage',
        type: 'object',
        description: 'Prompt & completion tokens'
      }
    ],
    data: {
      description: 'Classify severity and draft a localized reply.',
      modelId: 'claude-sonnet-4',
      modelParams: DEFAULT_MODEL_PARAMS,
      structuredJson: true,
      memoryEnabled: false,
      messages: [
        {
          id: 'msg-sys',
          role: 'system',
          text: 'You are a senior support triage assistant. Respond in {{start.locale}} with clear remediation steps.'
        },
        {
          id: 'msg-user',
          role: 'user',
          text: 'Account tier: {{start.tier}}\nIssue description: {{start.query}}'
        }
      ]
    }
  },
  {
    id: 'branch',
    type: 'branch',
    title: 'Priority Router',
    position: { x: 604, y: 148 },
    width: 230,
    tone: 'accent',
    icon: <GitBranch size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [
      { id: 'if', label: 'Escalate', side: 'right' },
      { id: 'else', label: 'Direct', side: 'right' }
    ],
    outputsSchema: [
      {
        name: 'matchedBranch',
        label: 'Matched Branch',
        type: 'string',
        description: 'Selected route id'
      }
    ],
    data: {
      description: 'Escalate high-severity enterprise incidents to on-call engineering.',
      branches: [
        {
          id: 'branch-if',
          logicalOperator: 'and',
          conditions: [
            { id: 'cond-1', variable: 'llm.severity', operator: 'is', value: 'high' },
            { id: 'cond-2', variable: 'start.tier', operator: 'is', value: 'enterprise' }
          ]
        },
        {
          id: 'branch-elif',
          logicalOperator: 'or',
          conditions: [
            { id: 'cond-3', variable: 'start.query', operator: 'contains', value: 'outage' }
          ]
        }
      ]
    }
  },
  {
    id: 'http',
    type: 'http',
    title: 'Escalation Webhook',
    position: { x: 896, y: 78 },
    width: 232,
    tone: 'warning',
    icon: <Globe size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    outputs: [{ id: 'out', label: 'Out', side: 'right' }],
    outputsSchema: [
      { name: 'status', label: 'HTTP Status', type: 'number', description: 'Response status code' },
      {
        name: 'ticketId',
        label: 'Pager ID',
        type: 'string',
        description: 'Created incident identifier'
      }
    ],
    data: {
      description: 'Dispatch high-priority alert payload to the incident bridge.',
      httpMethod: 'POST',
      httpUrl: 'https://api.kumi.dev/v1/incidents/page',
      kvEntries: [
        { id: 'kv-1', key: 'Authorization', value: 'Bearer {{env.PAGER_TOKEN}}' },
        { id: 'kv-2', key: 'X-Customer-Tier', value: '{{start.tier}}' }
      ]
    }
  },
  {
    id: 'end',
    type: 'output',
    title: 'Final Answer',
    position: { x: 896, y: 244 },
    width: 232,
    tone: 'success',
    icon: <Sparkles size={14} />,
    inputs: [{ id: 'in', label: 'In', side: 'left' }],
    data: {
      description: 'Emit synthesized reply and optional escalation reference.',
      template: '{{llm.text}}\n\nEscalation Ref: {{http.ticketId}}'
    }
  }
]

const SAMPLE_NODE_RUN: WorkflowRunRecord = {
  id: 'run-step-9104',
  mode: 'single-step',
  status: 'success',
  targetNodeId: 'llm',
  targetNodeTitle: 'Intent Classifier',
  startedAt: new Date(Date.now() - 1420).toISOString(),
  durationMs: 684,
  totalTokens: 412,
  inputs: {
    query: 'Checkout webhook timing out in EU region',
    tier: 'enterprise',
    locale: 'zh-CN'
  },
  outputs: {
    severity: 'high',
    text: '已定位到 EU 区域 webhook 超时问题，已为企业级账号触发值班告警并附上临时重试建议。',
    usage: { promptTokens: 168, completionTokens: 244 }
  },
  steps: [
    {
      id: 'step-llm',
      nodeId: 'llm',
      title: 'Intent Classifier',
      nodeType: 'llm',
      status: 'success',
      startedAt: new Date(Date.now() - 1420).toISOString(),
      durationMs: 684,
      tokens: 412,
      inputs: { model: 'claude-sonnet-4', tier: 'enterprise' },
      outputs: { severity: 'high', confidence: 0.96 }
    }
  ]
}

export function WorkflowCanvasDemo(): ReactNode {
  const controller = useMemo(() => {
    const ctrl = createCanvasController({
      initialNodes: INITIAL_NODES,
      initialEdges: [
        { id: 'e1', source: 'start', sourcePort: 'out', target: 'llm', targetPort: 'in' },
        { id: 'e2', source: 'llm', sourcePort: 'out', target: 'branch', targetPort: 'in' },
        { id: 'e3', source: 'branch', sourcePort: 'if', target: 'http', targetPort: 'in' },
        { id: 'e4', source: 'http', sourcePort: 'out', target: 'end', targetPort: 'in' },
        { id: 'e5', source: 'branch', sourcePort: 'else', target: 'end', targetPort: 'in' }
      ],
      initialViewport: { x: 18, y: 18, zoom: 0.86 }
    })
    ctrl.selectNodes(['llm'])
    return ctrl
  }, [])

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )
  const [drawerTab, setDrawerTab] = useState<'settings' | 'last-run'>('settings')
  const [lastRunByNode, setLastRunByNode] = useState<Readonly<Record<string, WorkflowRunRecord>>>({
    llm: SAMPLE_NODE_RUN
  })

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
      edges: snapshot.edges,
      globalVariables: [
        { key: 'env.PAGER_TOKEN', name: 'PAGER_TOKEN', scope: 'env', type: 'string' }
      ]
    })
  }, [selectedNode, snapshot.edges, snapshot.nodes])

  const patchSelectedData = (patch: Partial<WorkflowDemoNodeData>) => {
    if (!selectedNode) return
    controller.updateNode(selectedNode.id, {
      data: { ...selectedData, ...patch }
    })
  }

  const handleRunStep = () => {
    if (!selectedNode) return
    const now = Date.now()
    const startedAt = new Date(now - 420).toISOString()
    const simulatedRun: WorkflowRunRecord = {
      id: `run-${selectedNode.id}-${now.toString(36).slice(-4)}`,
      mode: 'single-step',
      status: 'success',
      targetNodeId: selectedNode.id,
      targetNodeTitle: selectedNode.title,
      startedAt,
      durationMs: 420,
      totalTokens: selectedNode.type === 'llm' ? 386 : undefined,
      inputs: { nodeId: selectedNode.id, title: selectedNode.title },
      outputs:
        selectedNode.type === 'llm'
          ? {
              severity: 'high',
              text: '已识别为高优先级企业故障，建议立即路由至值班告警通道。'
            }
          : selectedNode.type === 'branch'
            ? { matchedBranch: 'IF (Escalate)' }
            : selectedNode.type === 'http'
              ? { status: 202, ticketId: 'INC-4829' }
              : { ok: true },
      steps: [
        {
          id: `step-${selectedNode.id}`,
          nodeId: selectedNode.id,
          title: selectedNode.title,
          nodeType: selectedNode.type,
          status: 'success',
          startedAt,
          durationMs: 420,
          tokens: selectedNode.type === 'llm' ? 386 : undefined,
          inputs: { upstreamCount: upstreamGroups.length },
          outputs: { status: 'completed' }
        }
      ]
    }
    setLastRunByNode((prev) => ({ ...prev, [selectedNode.id]: simulatedRun }))
    setDrawerTab('last-run')
  }

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden p-3">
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
          <div className="pointer-events-none absolute top-3 end-3 bottom-3 z-20 flex max-w-[calc(100%-24px)] justify-end">
            <WorkflowNodeDrawer
              nodeId={selectedNode.id}
              appearance="floating"
              resizable
              defaultWidth={420}
              minWidth={350}
              maxWidth={640}
              title={selectedNode.title}
              onTitleChange={(title) => controller.updateNode(selectedNode.id, { title })}
              description={selectedData.description ?? ''}
              onDescriptionChange={(description) => patchSelectedData({ description })}
              icon={selectedNode.icon}
              accentColor={NODE_ACCENTS[selectedNode.type]}
              onRunStep={handleRunStep}
              headerMenuItems={[
                {
                  type: 'item',
                  id: 'duplicate',
                  label: 'Duplicate node',
                  icon: <Copy size={13} />,
                  onSelect: () => {
                    controller.selectNodes([selectedNode.id])
                    controller.duplicateSelection()
                  }
                },
                { type: 'separator', id: 'sep' },
                {
                  type: 'item',
                  id: 'delete',
                  label: 'Delete node',
                  danger: true,
                  icon: <Trash2 size={13} />,
                  onSelect: () => {
                    controller.removeNodes([selectedNode.id])
                  }
                }
              ]}
              tabs={[
                { id: 'settings', label: 'Settings' },
                {
                  id: 'last-run',
                  label: 'Last Run',
                  badge: lastRunByNode[selectedNode.id] ? (
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-kumi-success" />
                  ) : undefined
                }
              ]}
              activeTab={drawerTab}
              onTabChange={(next) => {
                if (next === 'settings' || next === 'last-run') setDrawerTab(next)
              }}
              outputs={drawerTab === 'settings' ? selectedNode.outputsSchema : undefined}
              onClose={() => controller.clearSelection()}
              className="pointer-events-auto h-full"
            >
              {drawerTab === 'last-run' ? (
                <WorkflowRunPanel
                  mode="single-step"
                  showHeader={false}
                  run={lastRunByNode[selectedNode.id] ?? null}
                  onRun={() => handleRunStep()}
                  className="border-0 bg-transparent"
                />
              ) : selectedNode.type === 'llm' ? (
                <>
                  <WorkflowSection
                    title="Model"
                    hint="Select foundation model and tune sampling parameters"
                  >
                    <WorkflowModelPicker
                      modelId={selectedData.modelId ?? 'claude-sonnet-4'}
                      models={DEMO_MODELS}
                      onModelChange={(modelId) => patchSelectedData({ modelId })}
                      parameters={selectedData.modelParams ?? DEFAULT_MODEL_PARAMS}
                      onParametersChange={(modelParams) => patchSelectedData({ modelParams })}
                    />
                  </WorkflowSection>

                  <WorkflowSection
                    title="Prompt"
                    hint="Type / or { inside any message to insert upstream variable pills"
                  >
                    <WorkflowPromptEditor
                      messages={selectedData.messages ?? []}
                      onChange={(messages) => patchSelectedData({ messages })}
                      variableGroups={upstreamGroups}
                    />
                  </WorkflowSection>

                  <WorkflowSection title="Execution Options" collapsible defaultOpen={false}>
                    <WorkflowToggleRow
                      label="Structured JSON Output"
                      description="Enforce typed schema validation on model output"
                      checked={selectedData.structuredJson ?? true}
                      onCheckedChange={(structuredJson) => patchSelectedData({ structuredJson })}
                    />
                    <WorkflowToggleRow
                      label="Conversation Memory"
                      description="Inject trailing turns from session context"
                      checked={selectedData.memoryEnabled ?? false}
                      onCheckedChange={(memoryEnabled) => patchSelectedData({ memoryEnabled })}
                    />
                  </WorkflowSection>
                </>
              ) : selectedNode.type === 'branch' ? (
                <WorkflowSection
                  title="Routing Conditions"
                  hint="Evaluate IF / ELIF branches in order; click AND/OR pill to switch logic"
                >
                  <WorkflowConditionBuilder
                    branches={selectedData.branches ?? []}
                    onChange={(branches) => patchSelectedData({ branches })}
                    variableGroups={upstreamGroups}
                  />
                </WorkflowSection>
              ) : selectedNode.type === 'http' ? (
                <>
                  <WorkflowSection title="Request Method">
                    <WorkflowSegmentedControl
                      ariaLabel="HTTP method"
                      value={selectedData.httpMethod ?? 'POST'}
                      options={[
                        { value: 'GET', label: 'GET' },
                        { value: 'POST', label: 'POST' },
                        { value: 'PUT', label: 'PUT' }
                      ]}
                      onValueChange={(next) => {
                        if (next === 'GET' || next === 'POST' || next === 'PUT') {
                          patchSelectedData({ httpMethod: next })
                        }
                      }}
                    />
                  </WorkflowSection>
                  <WorkflowSection title="Endpoint URL">
                    <WorkflowTemplateEditor
                      value={selectedData.httpUrl ?? ''}
                      onChange={(httpUrl) => patchSelectedData({ httpUrl })}
                      variableGroups={upstreamGroups}
                      placeholder="https://api.kumi.dev/..."
                    />
                  </WorkflowSection>
                  <WorkflowSection title="Headers" badge={selectedData.kvEntries?.length ?? 0}>
                    <WorkflowKeyValueEditor
                      entries={selectedData.kvEntries ?? []}
                      onChange={(kvEntries) => patchSelectedData({ kvEntries })}
                      valueMode="template"
                      variableGroups={upstreamGroups}
                    />
                  </WorkflowSection>
                </>
              ) : selectedNode.type === 'trigger' ? (
                <WorkflowSection
                  title="Input Fields"
                  badge={selectedData.kvEntries?.length ?? 0}
                  hint="Schema of initial payload variables provided to downstream nodes"
                >
                  <WorkflowKeyValueEditor
                    entries={selectedData.kvEntries ?? []}
                    onChange={(kvEntries) => patchSelectedData({ kvEntries })}
                    keyPlaceholder="Variable name"
                    valuePlaceholder="Sample value"
                  />
                </WorkflowSection>
              ) : (
                <WorkflowSection
                  title="Answer Template"
                  hint="Compose output with {{node.var}} upstream variable references"
                >
                  <WorkflowTemplateEditor
                    value={selectedData.template ?? ''}
                    onChange={(template) => patchSelectedData({ template })}
                    variableGroups={upstreamGroups}
                    placeholder="Type / or { to insert variables…"
                  />
                </WorkflowSection>
              )}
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
          renderSelectionActions={(selected) => (
            <button
              type="button"
              onClick={() =>
                setRows((prev) =>
                  prev.map((row) =>
                    selected.some((item) => item.id === row.id)
                      ? { ...row, status: row.status === 'polished' ? 'stable' : 'polished' }
                      : row
                  )
                )
              }
              className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
            >
              Toggle Status ({selected.length})
            </button>
          )}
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
