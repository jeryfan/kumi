// Unit tests for Dify-inspired workflow engine, Canvas workflow extensions, VariableInspector, WorkflowRunPanel, and WorkflowChecklist.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Canvas } from './Canvas.js'
import { createCanvasController } from './controller.js'
import type { CanvasEdge, CanvasNode, CanvasNodeCatalogItem } from './types.js'
import { VariableInspector } from './VariableInspector.js'
import { WorkflowChecklist } from './WorkflowChecklist.js'
import {
  detectWorkflowCycles,
  extractTemplateVariables,
  getUpstreamNodeIds,
  interpolateTemplateVariables,
  resolveUpstreamVariables,
  validateWorkflowGraph
} from './workflowEngine.js'
import { WorkflowRunPanel } from './WorkflowRunPanel.js'
import type {
  WorkflowRunRecord,
  WorkflowValidationIssue,
  WorkflowVariableDefinition,
  WorkflowVariableGroup
} from './workflowTypes.js'

afterEach(cleanup)

const SAMPLE_NODES: readonly CanvasNode[] = [
  {
    id: 'n-start',
    type: 'trigger',
    title: 'Start',
    position: { x: 0, y: 0 },
    inputs: [],
    outputs: [{ id: 'out', label: 'Out' }],
    outputsSchema: [{ name: 'query', type: 'string' }],
    data: {}
  },
  {
    id: 'n-llm',
    type: 'llm',
    title: 'LLM',
    position: { x: 300, y: 0 },
    inputs: [{ id: 'in', label: 'In' }],
    outputs: [{ id: 'out', label: 'Out' }],
    outputsSchema: [{ name: 'answer', type: 'string' }],
    data: { prompt: 'Answer {{n-start.query}} with {{sys.env}}' }
  },
  {
    id: 'n-end',
    type: 'output',
    title: 'End',
    position: { x: 600, y: 0 },
    inputs: [{ id: 'in', label: 'In' }],
    outputs: [],
    data: { template: '{{n-llm.answer}}' }
  },
  {
    id: 'n-note',
    type: 'kumi-note',
    variant: 'note',
    noteColor: 'amber',
    title: 'Sticky Note',
    position: { x: 40, y: 200 },
    inputs: [],
    outputs: [],
    data: { text: 'Annotation text' }
  }
]

const SAMPLE_EDGES: readonly CanvasEdge[] = [
  { id: 'e1', source: 'n-start', sourcePort: 'out', target: 'n-llm', targetPort: 'in' },
  { id: 'e2', source: 'n-llm', sourcePort: 'out', target: 'n-end', targetPort: 'in' }
]

const GLOBAL_VARS: readonly WorkflowVariableDefinition[] = [
  { key: 'sys.env', name: 'env', scope: 'sys', type: 'string', value: 'prod' }
]

describe('workflowEngine', () => {
  it('extracts and interpolates template variables safely', () => {
    const keys = extractTemplateVariables('Hi {{ sys.env }} and {{n-start.query}} and {{sys.env}}')
    expect(keys).toEqual(['sys.env', 'n-start.query'])

    const rendered = interpolateTemplateVariables(
      'Env={{sys.env}} Q={{n-start.query}} X={{missing}}',
      {
        'sys.env': 'prod',
        'n-start.query': 'hello'
      }
    )
    expect(rendered).toBe('Env=prod Q=hello X={{missing}}')
  })

  it('resolves upstream DAG ancestors in furthest-first order without looping on cycles', () => {
    const cyclicEdges: readonly CanvasEdge[] = [
      ...SAMPLE_EDGES,
      { id: 'e-cycle', source: 'n-end', sourcePort: 'in', target: 'n-start', targetPort: 'out' }
    ]
    expect(getUpstreamNodeIds('n-end', SAMPLE_EDGES)).toEqual(['n-start', 'n-llm'])
    expect(getUpstreamNodeIds('n-llm', cyclicEdges)).toContain('n-start')

    const groups = resolveUpstreamVariables({
      nodeId: 'n-end',
      nodes: SAMPLE_NODES,
      edges: SAMPLE_EDGES,
      globalVariables: GLOBAL_VARS,
      runtimeValues: { 'n-start.query': 'hello', 'n-llm.answer': 'world' },
      overriddenKeys: new Set(['n-start.query'])
    })
    expect(groups.map((g) => g.id)).toEqual(['scope:sys', 'node:n-start', 'node:n-llm'])
    expect(groups[1]?.variables[0]?.value).toBe('hello')
    expect(groups[1]?.variables[0]?.overridden).toBe(true)
  })

  it('validates graph cleanly, ignoring sticky notes and catching broken refs and cycles', () => {
    const okIssues = validateWorkflowGraph({
      nodes: SAMPLE_NODES,
      edges: SAMPLE_EDGES,
      entryNodeTypes: ['trigger'],
      terminalNodeTypes: ['output'],
      globalVariables: GLOBAL_VARS
    })
    expect(okIssues).toHaveLength(0)

    const llmNode = SAMPLE_NODES[1]
    if (!llmNode) throw new Error('Expected sample LLM node')
    const brokenNodes: readonly CanvasNode[] = [
      ...SAMPLE_NODES.slice(0, 1),
      {
        ...llmNode,
        data: { prompt: 'Bad {{n-end.answer}} and {{unknown.var}}' }
      },
      ...SAMPLE_NODES.slice(2)
    ]

    const brokenIssues = validateWorkflowGraph({
      nodes: brokenNodes,
      edges: [
        ...SAMPLE_EDGES,
        { id: 'e-loop', source: 'n-llm', sourcePort: 'out', target: 'n-start', targetPort: 'out' }
      ],
      globalVariables: GLOBAL_VARS
    })

    expect(
      detectWorkflowCycles(SAMPLE_NODES, [
        ...SAMPLE_EDGES,
        { id: 'e-loop', source: 'n-llm', sourcePort: 'out', target: 'n-start', targetPort: 'out' }
      ]).length
    ).toBeGreaterThan(0)
    expect(brokenIssues.some((i) => i.id.includes('cycle'))).toBe(true)
    expect(brokenIssues.some((i) => i.id.includes('unknown.var'))).toBe(true)
  })
})

describe('Canvas workflow controller & UI extensions', () => {
  it('appends a connected downstream node in a single atomic undo step and preserves sticky notes in autoLayout', () => {
    const controller = createCanvasController({
      initialNodes: SAMPLE_NODES,
      initialEdges: SAMPLE_EDGES
    })

    const created = controller.appendConnectedNode('n-llm', 'out', {
      type: 'code',
      title: 'Transform',
      inputs: [{ id: 'in' }],
      outputs: [{ id: 'out' }]
    })
    expect(created).not.toBeNull()
    expect(controller.getSnapshot().nodes).toHaveLength(5)
    expect(controller.getSnapshot().edges).toHaveLength(3)

    // Single undo reverts both the added node and the auto-wired edge.
    controller.undo()
    expect(controller.getSnapshot().nodes).toHaveLength(4)
    expect(controller.getSnapshot().edges).toHaveLength(2)

    // Auto layout keeps sticky notes stationary and round-trips through serialize/deserialize.
    controller.autoLayout()
    const noteAfterLayout = controller.getSnapshot().nodes.find((n) => n.id === 'n-note')
    expect(noteAfterLayout?.position).toEqual({ x: 40, y: 200 })

    const serialized = controller.serialize()
    controller.deserialize(serialized)
    const noteRestored = controller.getSnapshot().nodes.find((n) => n.id === 'n-note')
    expect(noteRestored?.variant).toBe('note')
    expect(noteRestored?.noteColor).toBe('amber')
  })

  it('fires onRunNode from floating quick bar and renders sticky note editor', () => {
    const onRunNode = vi.fn()
    const catalog: readonly CanvasNodeCatalogItem[] = [
      {
        type: 'code',
        label: 'Code',
        category: 'Logic',
        inputs: [{ id: 'in' }],
        outputs: [{ id: 'out' }]
      }
    ]
    const controller = createCanvasController({
      initialNodes: SAMPLE_NODES,
      initialEdges: SAMPLE_EDGES
    })

    render(
      <Canvas
        controller={controller}
        nodeCatalog={catalog}
        onRunNode={onRunNode}
        issueCountByNodeId={{ 'n-llm': { errors: 1, warnings: 0 } }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Run this step: LLM' }))
    expect(onRunNode).toHaveBeenCalledTimes(1)
    expect(onRunNode.mock.calls[0]?.[0]?.id).toBe('n-llm')

    // Sticky note inline textarea updates node data cleanly.
    const noteArea = screen.getByDisplayValue('Annotation text')
    fireEvent.change(noteArea, { target: { value: 'Updated note' } })
    const updatedNote = controller.getSnapshot().nodes.find((n) => n.id === 'n-note')
    const updatedData =
      typeof updatedNote?.data === 'object' &&
      updatedNote.data !== null &&
      'text' in updatedNote.data
        ? updatedNote.data.text
        : undefined
    expect(updatedData).toBe('Updated note')
  })
})

describe('VariableInspector', () => {
  const groups: readonly WorkflowVariableGroup[] = [
    {
      id: 'scope:sys',
      title: 'System',
      scope: 'sys',
      variables: [{ key: 'sys.env', name: 'env', scope: 'sys', type: 'string', value: 'prod' }]
    },
    {
      id: 'node:n-kb',
      title: 'Knowledge Base',
      scope: 'node',
      nodeId: 'n-kb',
      nodeStatus: 'success',
      variables: [
        {
          key: 'n-kb.confidence',
          name: 'confidence',
          scope: 'node',
          type: 'number',
          nodeId: 'n-kb',
          value: 0.94,
          overridden: true
        },
        {
          key: 'n-kb.meta',
          name: 'meta',
          scope: 'node',
          type: 'object',
          nodeId: 'n-kb',
          value: { topK: 5 }
        }
      ]
    }
  ]

  it('filters variables, validates JSON mock edits, and triggers reset/focus/run callbacks', () => {
    const onChangeValue = vi.fn()
    const onResetVariable = vi.fn()
    const onResetAll = vi.fn()
    const onFocusNode = vi.fn()
    const onRunNode = vi.fn()

    render(
      <VariableInspector
        groups={groups}
        onChangeValue={onChangeValue}
        onResetVariable={onResetVariable}
        onResetAll={onResetAll}
        onFocusNode={onFocusNode}
        onRunNode={onRunNode}
      />
    )

    // Focus and run callbacks on node group.
    fireEvent.click(screen.getByRole('button', { name: 'Locate node on canvas: Knowledge Base' }))
    expect(onFocusNode).toHaveBeenCalledWith('n-kb')
    fireEvent.click(screen.getByRole('button', { name: 'Run this step: Knowledge Base' }))
    expect(onRunNode).toHaveBeenCalledWith('n-kb')

    // Select object variable and test JSON validation + valid override.
    fireEvent.click(screen.getByRole('option', { name: /meta/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Mock value' }))
    const editor = screen.getByRole('textbox', { name: 'Mock value' })
    fireEvent.change(editor, { target: { value: '{broken' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(onChangeValue).not.toHaveBeenCalled()

    fireEvent.change(editor, { target: { value: '{"topK": 8}' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(onChangeValue).toHaveBeenCalledWith(expect.objectContaining({ key: 'n-kb.meta' }), {
      topK: 8
    })

    // Clear overrides callback.
    fireEvent.click(screen.getByRole('button', { name: 'Clear overrides' }))
    expect(onResetAll).toHaveBeenCalledTimes(1)

    // Reset single overridden variable.
    fireEvent.click(screen.getByRole('option', { name: /confidence/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset value' }))
    expect(onResetVariable).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'n-kb.confidence' })
    )
  })
})

describe('WorkflowRunPanel & WorkflowChecklist', () => {
  it('validates required inputs, triggers onRun, and displays Result & Trace tabs', () => {
    const onRun = vi.fn()
    const onFocusNode = vi.fn()
    const sampleRun: WorkflowRunRecord = {
      id: 'run-1',
      mode: 'workflow',
      status: 'success',
      durationMs: 420,
      totalTokens: 184,
      inputs: { query: 'test' },
      outputs: { answer: 'done' },
      steps: [
        {
          id: 'step-1',
          nodeId: 'n-llm',
          title: 'LLM',
          status: 'success',
          durationMs: 420,
          tokens: 184,
          inputs: { prompt: 'hello' },
          outputs: { answer: 'done' }
        }
      ]
    }

    const { rerender } = render(
      <WorkflowRunPanel
        mode="workflow"
        inputFields={[{ name: 'query', label: 'Query', required: true }]}
        onRun={onRun}
        onFocusNode={onFocusNode}
      />
    )

    // Missing required field blocks run.
    const firstStartBtn = screen.getAllByRole('button', { name: 'Start Run' })[0]
    if (!firstStartBtn) throw new Error('Expected Start Run button')
    fireEvent.click(firstStartBtn)
    expect(onRun).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('Required')

    fireEvent.change(screen.getByLabelText(/Query/i), { target: { value: 'How does it work?' } })
    const readyStartBtn = screen.getAllByRole('button', { name: 'Start Run' })[0]
    if (!readyStartBtn) throw new Error('Expected Start Run button')
    fireEvent.click(readyStartBtn)
    expect(onRun).toHaveBeenCalledWith({ query: 'How does it work?' })

    rerender(
      <WorkflowRunPanel
        mode="workflow"
        inputFields={[{ name: 'query', label: 'Query', required: true }]}
        run={sampleRun}
        defaultActiveTab="result"
        onRun={onRun}
        onFocusNode={onFocusNode}
      />
    )

    fireEvent.click(screen.getByRole('tab', { name: 'Result' }))
    expect(screen.getByText('420ms')).toBeTruthy()
    expect(screen.getByText('184')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: /Trace/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Locate node on canvas: LLM' }))
    expect(onFocusNode).toHaveBeenCalledWith('n-llm')
  })

  it('filters checklist issues and locates offending nodes on click', () => {
    const onSelectIssue = vi.fn()
    const issues: readonly WorkflowValidationIssue[] = [
      {
        id: 'i1',
        severity: 'error',
        nodeId: 'n-llm',
        nodeTitle: 'LLM',
        message: 'Unknown variable {{foo.bar}}'
      },
      {
        id: 'i2',
        severity: 'warning',
        nodeId: 'n-kb',
        nodeTitle: 'Knowledge',
        message: 'Unused output'
      }
    ]

    const { rerender } = render(<WorkflowChecklist issues={issues} onSelectIssue={onSelectIssue} />)

    expect(screen.getByText('1 error')).toBeTruthy()
    expect(screen.getByText('1 warning')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Errors (1)' }))
    const list = screen.getByRole('region', { name: 'Workflow checklist' })
    expect(within(list).queryByText('Unused output')).toBeNull()

    fireEvent.click(within(list).getByRole('button', { name: /Unknown variable/i }))
    expect(onSelectIssue).toHaveBeenCalledWith(issues[0])

    rerender(<WorkflowChecklist issues={[]} onSelectIssue={onSelectIssue} />)
    expect(screen.getByText('All checks passed')).toBeTruthy()
  })

  it('orders upstream nodes topologically even when shortcut edges exist and respects empty getNodeOutputs', () => {
    const nodes: readonly CanvasNode[] = [
      {
        id: 'n-a',
        type: 'trigger',
        title: 'A',
        position: { x: 0, y: 0 },
        outputsSchema: [{ name: 'seed', type: 'string' }],
        data: {}
      },
      {
        id: 'n-b',
        type: 'transform',
        title: 'B',
        position: { x: 200, y: 0 },
        outputsSchema: [{ name: 'mid', type: 'string' }],
        data: {}
      },
      {
        id: 'n-c',
        type: 'output',
        title: 'C',
        position: { x: 400, y: 0 },
        data: {}
      }
    ]
    const edges: readonly CanvasEdge[] = [
      { id: 'e-ac', source: 'n-a', sourcePort: 'out', target: 'n-c', targetPort: 'in' },
      { id: 'e-ab', source: 'n-a', sourcePort: 'out', target: 'n-b', targetPort: 'in' },
      { id: 'e-bc', source: 'n-b', sourcePort: 'out', target: 'n-c', targetPort: 'in' }
    ]

    expect(getUpstreamNodeIds('n-c', edges)).toEqual(['n-a', 'n-b'])

    const groups = resolveUpstreamVariables({
      nodeId: 'n-c',
      nodes,
      edges,
      getNodeOutputs: (node) => (node.id === 'n-a' ? [] : (node.outputsSchema ?? []))
    })
    expect(groups.map((g) => g.nodeId)).toEqual(['n-b'])
  })

  it('respects controlled selectedVariableKey={null} and shows filtered empty checklist state', () => {
    const groups: readonly WorkflowVariableGroup[] = [
      {
        id: 'scope:sys',
        title: 'System',
        scope: 'sys',
        variables: [{ key: 'sys.env', name: 'env', scope: 'sys', type: 'string', value: 'prod' }]
      }
    ]

    render(<VariableInspector groups={groups} selectedVariableKey={null} />)
    expect(screen.getByText('Select a variable to inspect or override its value.')).toBeTruthy()

    const warningOnly: readonly WorkflowValidationIssue[] = [
      {
        id: 'w1',
        severity: 'warning',
        nodeId: 'n-1',
        nodeTitle: 'Node 1',
        message: 'Disconnected output'
      }
    ]
    render(<WorkflowChecklist issues={warningOnly} />)
    fireEvent.click(screen.getByRole('button', { name: 'Errors (0)' }))
    expect(screen.getByText('No matching issues in this filter.')).toBeTruthy()
    expect(screen.queryByText('All checks passed')).toBeNull()
  })

  it('groups sticky note edits into a single undo transaction', () => {
    const controller = createCanvasController({
      initialNodes: [
        {
          id: 'note-1',
          type: 'kumi-note',
          variant: 'note',
          noteColor: 'amber',
          title: 'Note',
          position: { x: 40, y: 40 },
          data: { text: '' }
        }
      ]
    })

    render(<Canvas controller={controller} fitViewOnMount={false} />)
    const textarea = screen.getByPlaceholderText('Write a workflow note…')
    fireEvent.focus(textarea)
    fireEvent.change(textarea, { target: { value: 'First' } })
    fireEvent.change(textarea, { target: { value: 'First draft' } })
    fireEvent.blur(textarea)

    expect(controller.getSnapshot().nodes[0]?.data).toEqual({ text: 'First draft' })
    expect(controller.undo()).toBe(true)
    expect(controller.getSnapshot().nodes[0]?.data).toEqual({ text: '' })
  })
})
