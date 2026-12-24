// Unit tests for workflow engine, Canvas workflow extensions, VariableInspector, WorkflowRunPanel, WorkflowChecklist, WorkflowEnvPanel, and real-time collaboration.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Canvas } from './Canvas.js'
import {
  createCanvasCollaboration,
  type CanvasSyncMessage,
  type CanvasSyncTransport
} from './collaboration.js'
import { createCanvasController } from './controller.js'
import { createCanvasRegistry } from './registry.js'
import type { CanvasCollaborator, CanvasEdge, CanvasNode, CanvasNodeCatalogItem } from './types.js'
import { VariableInspector } from './VariableInspector.js'
import { WorkflowChecklist } from './WorkflowChecklist.js'
import { WorkflowConditionBuilder, WorkflowKeyValueEditor } from './WorkflowConditionBuilder.js'
import {
  detectWorkflowCycles,
  extractTemplateVariables,
  getUpstreamNodeIds,
  interpolateTemplateVariables,
  resolveUpstreamVariables,
  validateWorkflowGraph
} from './workflowEngine.js'
import { WorkflowEnvPanel } from './WorkflowEnvPanel.js'
import {
  WorkflowNodeDrawer,
  WorkflowSection,
  WorkflowVariableSelect
} from './WorkflowNodeDrawer.js'
import { WorkflowModelPicker, WorkflowPromptEditor } from './WorkflowPromptEditor.js'
import { WorkflowRunPanel } from './WorkflowRunPanel.js'
import type {
  WorkflowEnvVariable,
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

  it('supports prependConnectedNode and changeNodeType with edge remapping and undo', () => {
    const controller = createCanvasController({
      initialNodes: SAMPLE_NODES,
      initialEdges: SAMPLE_EDGES
    })

    const prepended = controller.prependConnectedNode('n-llm', 'in', {
      type: 'guard',
      title: 'Input Guard',
      inputs: [{ id: 'in' }],
      outputs: [{ id: 'out' }]
    })
    expect(prepended).not.toBeNull()
    expect(
      controller.getSnapshot().edges.some((e) => e.source === prepended?.id && e.target === 'n-llm')
    ).toBe(true)

    const replaced = controller.changeNodeType('n-llm', {
      type: 'code',
      title: 'Code Transform',
      inputs: [{ id: 'code-in' }],
      outputs: [{ id: 'code-out' }],
      data: { runtime: 'ts' }
    })
    expect(replaced?.type).toBe('code')
    expect(replaced?.id).toBe('n-llm')
    const afterEdges = controller.getSnapshot().edges
    expect(afterEdges.some((e) => e.target === 'n-llm' && e.targetPort === 'code-in')).toBe(true)
    expect(afterEdges.some((e) => e.source === 'n-llm' && e.sourcePort === 'code-out')).toBe(true)

    expect(controller.undo()).toBe(true)
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'n-llm')?.type).toBe('llm')
  })

  it('renders rail layout, inline branch ports via renderPort, collaborator cursors, and node presence badges', () => {
    const registry = createCanvasRegistry().register({
      type: 'branch',
      label: 'Branch',
      inputs: [{ id: 'in', side: 'left', hideLabel: true }],
      outputs: [
        { id: 'if-case', label: 'IF', side: 'right', inline: true },
        { id: 'else', label: 'ELSE', side: 'right', inline: true }
      ],
      render: ({ renderPort }) => (
        <div>
          <div data-testid="row-if">IF {renderPort('if-case', 'output')}</div>
          <div data-testid="row-else">ELSE {renderPort('else', 'output')}</div>
        </div>
      )
    })

    const controller = createCanvasController({
      registry,
      initialNodes: [
        {
          id: 'n-branch',
          type: 'branch',
          title: 'Router',
          description: 'Routes high-confidence requests',
          position: { x: 100, y: 100 },
          inputs: [{ id: 'in', side: 'left', hideLabel: true }],
          outputs: [
            { id: 'if-case', label: 'IF', side: 'right', inline: true },
            { id: 'else', label: 'ELSE', side: 'right', inline: true }
          ],
          data: {}
        }
      ]
    })

    const peers: readonly CanvasCollaborator[] = [
      {
        id: 'peer-2',
        name: 'Maya',
        color: '#7A5AF8',
        cursor: { x: 240, y: 180 },
        editingNodeId: 'n-branch'
      }
    ]

    const { container } = render(
      <Canvas
        controller={controller}
        registry={registry}
        controlsLayout="rail"
        portLabels={false}
        nodeIconStyle="solid"
        collaborators={peers}
        bottomOverlay={<button type="button">Bottom Dock Pill</button>}
        fitViewOnMount={false}
      />
    )

    expect(container.querySelector('[data-layout="rail"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Bottom Dock Pill' })).toBeTruthy()
    expect(screen.getByText('Routes high-confidence requests')).toBeTruthy()
    // Inline branch ports render inside the custom rows, not duplicated in generic port rows.
    expect(container.querySelectorAll('[data-inline-port]')).toHaveLength(4)
    // Collaborator cursor + node presence pill both render cleanly.
    expect(container.querySelector('[data-slot="collaborator-cursors"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="node-collaborators"]')).not.toBeNull()
    expect(screen.getAllByText('Maya').length).toBeGreaterThanOrEqual(2)
  })

  it('supports WorkflowEnvPanel CRUD, secret masking, and validation', () => {
    const initial: readonly WorkflowEnvVariable[] = [
      {
        id: 'env-1',
        name: 'api_token',
        valueType: 'secret',
        value: 'sk_live_secret_999',
        description: 'Webhook secret'
      }
    ]
    const onChange = vi.fn()

    render(<WorkflowEnvPanel defaultVariables={initial} onVariablesChange={onChange} />)

    // Secret is masked initially and can be revealed on click.
    expect(screen.getByText('••••••••••••')).toBeTruthy()
    expect(screen.queryByText('sk_live_secret_999')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reveal secret' }))
    expect(screen.getByText('sk_live_secret_999')).toBeTruthy()

    // Create a new number variable with validation check.
    fireEvent.click(screen.getByRole('button', { name: 'Add Variable' }))
    fireEvent.click(screen.getByRole('radio', { name: 'number' }))
    fireEvent.change(screen.getByPlaceholderText('e.g. api_base_url'), {
      target: { value: 'max_retries' }
    })
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: 'not-a-num' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert')).toBeTruthy()

    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText('max_retries')).toBeTruthy()
    expect(onChange).toHaveBeenCalled()
  })

  it('masks secret variables in VariableInspector and switches runs via WorkflowRunPanel history', () => {
    const groups: readonly WorkflowVariableGroup[] = [
      {
        id: 'scope:env',
        title: 'Environment',
        scope: 'env',
        variables: [
          {
            key: 'env.secret_key',
            name: 'secret_key',
            scope: 'env',
            type: 'string',
            secret: true,
            value: 'top_secret_val'
          }
        ]
      }
    ]
    render(<VariableInspector groups={groups} />)
    expect(screen.getByText('••••••••••••')).toBeTruthy()
    expect(screen.queryByText('top_secret_val')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reveal secret value' }))
    expect(screen.getByText('top_secret_val')).toBeTruthy()

    const onSelectHistoryRun = vi.fn()
    const run1: WorkflowRunRecord = {
      id: 'run-1',
      mode: 'workflow',
      status: 'success',
      durationMs: 210,
      steps: []
    }
    const run2: WorkflowRunRecord = {
      id: 'run-2',
      mode: 'workflow',
      status: 'error',
      durationMs: 95,
      steps: []
    }
    render(
      <WorkflowRunPanel run={run1} history={[run1, run2]} onSelectHistoryRun={onSelectHistoryRun} />
    )
    fireEvent.click(screen.getByRole('button', { name: /#1/ }))
    expect(onSelectHistoryRun).toHaveBeenCalledWith(run2)
  })

  it('synchronizes graph mutations, metadata, cursors, and presence across peers via createCanvasCollaboration', async () => {
    vi.useFakeTimers()
    try {
      const busListeners = new Set<(msg: CanvasSyncMessage) => void>()
      const createBusTransport = (): CanvasSyncTransport => {
        const localListeners = new Set<(msg: CanvasSyncMessage) => void>()
        const forward = (msg: CanvasSyncMessage) => {
          for (const fn of localListeners) fn(msg)
        }
        busListeners.add(forward)
        return {
          send(message) {
            for (const fn of busListeners) fn(message)
          },
          subscribe(listener) {
            localListeners.add(listener)
            return () => localListeners.delete(listener)
          },
          close() {
            busListeners.delete(forward)
            localListeners.clear()
          }
        }
      }

      const c1 = createCanvasController({ initialNodes: SAMPLE_NODES, initialEdges: SAMPLE_EDGES })
      const c2 = createCanvasController({ initialNodes: [], initialEdges: [] })
      const onRemoteMeta2 = vi.fn()

      const peer1 = createCanvasCollaboration(c1, {
        transport: createBusTransport(),
        user: { id: 'u1', name: 'Alex', color: '#2970FF' },
        getMeta: () => ({ workflowName: 'Live Synced Flow' })
      })
      const peer2 = createCanvasCollaboration(c2, {
        transport: createBusTransport(),
        user: { id: 'u2', name: 'Maya', color: '#7A5AF8' },
        onRemoteMeta: onRemoteMeta2
      })

      // Joining peer2 triggers hello -> peer1 responds with full graph + meta immediately.
      expect(c2.getSnapshot().nodes).toHaveLength(SAMPLE_NODES.length)
      expect(onRemoteMeta2).toHaveBeenCalledWith({ workflowName: 'Live Synced Flow' }, 'u1')
      expect(peer1.getSnapshot().collaborators.map((c) => c.name)).toEqual(['Alex', 'Maya'])

      // Editing a node in peer1 syncs to peer2 after debounce without echo loops.
      c1.updateNode('n-llm', { title: 'Updated LLM' })
      vi.advanceTimersByTime(50)
      expect(c2.getSnapshot().nodes.find((n) => n.id === 'n-llm')?.title).toBe('Updated LLM')

      // Presence cursor + editingNodeId propagate to remote peer.
      peer1.setEditingNode('n-llm')
      peer1.setCursor({ x: 320, y: 140 })
      const alexInPeer2 = peer2.getSnapshot().collaborators.find((c) => c.id === 'u1')
      expect(alexInPeer2?.editingNodeId).toBe('n-llm')
      expect(alexInPeer2?.cursor).toEqual({ x: 320, y: 140 })

      // Leaving removes peer from online roster.
      peer1.destroy()
      expect(peer2.getSnapshot().collaborators).toHaveLength(1)
      peer2.destroy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects stale revisions and breaks ties deterministically in createCanvasCollaboration', () => {
    const busListeners = new Set<(msg: CanvasSyncMessage) => void>()
    const transport: CanvasSyncTransport = {
      send(message) {
        for (const fn of busListeners) fn(message)
      },
      subscribe(listener) {
        busListeners.add(listener)
        return () => busListeners.delete(listener)
      },
      close() {
        busListeners.clear()
      }
    }
    const c = createCanvasController({ initialNodes: SAMPLE_NODES, initialEdges: SAMPLE_EDGES })
    const peer = createCanvasCollaboration(c, {
      transport,
      user: { id: 'peer-b', name: 'Beta', color: '#2970FF' }
    })

    // Advance local revision to 2 via graph update from peer-c.
    const serialized = c.serialize()
    const newerNodes = serialized.nodes.map((n) =>
      n.id === 'n-llm' ? { ...n, title: 'Rev 2 Title' } : n
    )
    for (const fn of busListeners) {
      fn({
        kind: 'graph',
        senderId: 'peer-c',
        graph: { rev: 2, nodes: newerNodes, edges: serialized.edges }
      })
    }
    expect(c.getSnapshot().nodes.find((n) => n.id === 'n-llm')?.title).toBe('Rev 2 Title')

    // Stale revision 1 must be ignored.
    const staleNodes = serialized.nodes.map((n) =>
      n.id === 'n-llm' ? { ...n, title: 'Stale Rev 1' } : n
    )
    for (const fn of busListeners) {
      fn({
        kind: 'graph',
        senderId: 'peer-z',
        graph: { rev: 1, nodes: staleNodes, edges: serialized.edges }
      })
    }
    expect(c.getSnapshot().nodes.find((n) => n.id === 'n-llm')?.title).toBe('Rev 2 Title')

    // Equal revision 2 with smaller senderId loses deterministic tie-break; larger senderId wins.
    const losingTieNodes = serialized.nodes.map((n) =>
      n.id === 'n-llm' ? { ...n, title: 'Losing Tie' } : n
    )
    for (const fn of busListeners) {
      fn({
        kind: 'graph',
        senderId: 'peer-a',
        graph: { rev: 2, nodes: losingTieNodes, edges: serialized.edges }
      })
    }
    expect(c.getSnapshot().nodes.find((n) => n.id === 'n-llm')?.title).toBe('Rev 2 Title')

    const winningTieNodes = serialized.nodes.map((n) =>
      n.id === 'n-llm' ? { ...n, title: 'Winning Tie' } : n
    )
    for (const fn of busListeners) {
      fn({
        kind: 'graph',
        senderId: 'peer-z',
        graph: { rev: 2, nodes: winningTieNodes, edges: serialized.edges }
      })
    }
    expect(c.getSnapshot().nodes.find((n) => n.id === 'n-llm')?.title).toBe('Winning Tie')
    peer.destroy()
  })

  it('keeps controller.deserialize atomic on malformed payloads and groups transaction mutations into 1 undo step', () => {
    const c = createCanvasController({ initialNodes: SAMPLE_NODES, initialEdges: SAMPLE_EDGES })
    const beforeNodes = c.getSnapshot().nodes
    const beforeEdges = c.getSnapshot().edges

    // Malformed node position must throw WITHOUT clobbering existing state.
    expect(() =>
      c.deserialize({
        version: 1,
        nodes: [
          {
            id: 'bad-node',
            type: 'llm',
            title: 'Broken',
            position: { x: Number.NaN, y: 10 },
            data: {}
          }
        ],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 }
      })
    ).toThrow()
    expect(c.getSnapshot().nodes).toEqual(beforeNodes)
    expect(c.getSnapshot().edges).toEqual(beforeEdges)

    // beginTransaction -> updateNode + removeEdges -> commitTransaction must undo in 1 single step.
    c.beginTransaction()
    c.updateNode('n-llm', { title: 'Atomic Update' })
    c.removeEdges(['e2'])
    c.commitTransaction()
    expect(c.getSnapshot().nodes.find((n) => n.id === 'n-llm')?.title).toBe('Atomic Update')
    expect(c.getSnapshot().edges.some((e) => e.id === 'e2')).toBe(false)

    expect(c.undo()).toBe(true)
    expect(c.getSnapshot().nodes.find((n) => n.id === 'n-llm')?.title).toBe('LLM')
    expect(c.getSnapshot().edges.some((e) => e.id === 'e2')).toBe(true)
  })

  it('masks secret editing in VariableInspector and handles WorkflowEnvPanel scope reset, secret type switch, and radiogroup keys', () => {
    const onChangeValue = vi.fn()
    const groups: readonly WorkflowVariableGroup[] = [
      {
        id: 'scope:env',
        title: 'Environment',
        scope: 'env',
        variables: [
          {
            key: 'env.api_token',
            name: 'api_token',
            scope: 'env',
            type: 'string',
            secret: true,
            value: 'tok_secret_123'
          }
        ]
      }
    ]
    const { unmount } = render(<VariableInspector groups={groups} onChangeValue={onChangeValue} />)
    fireEvent.click(screen.getByRole('button', { name: 'Mock value' }))
    const maskedInput = screen.getByLabelText('Mock value')
    expect(maskedInput.getAttribute('type')).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: 'Reveal secret value' }))
    expect(screen.getByLabelText('Mock value').getAttribute('type')).toBe('text')
    unmount()

    // WorkflowEnvPanel: switching unrevealed secret -> string clears value; ArrowRight navigates radios; scope switch resets form.
    const { rerender } = render(
      <WorkflowEnvPanel
        scope="env"
        defaultVariables={[
          { id: 'v1', name: 'token', valueType: 'secret', value: 'hidden_key_xyz' }
        ]}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Edit variable: token' }))
    const secretRadio = screen.getByRole('radio', { name: 'secret' })
    expect(secretRadio.getAttribute('aria-checked')).toBe('true')
    fireEvent.keyDown(secretRadio, { key: 'ArrowRight' })
    const stringRadio = screen.getByRole('radio', { name: 'string' })
    expect(stringRadio.getAttribute('aria-checked')).toBe('true')
    // Secret value must have been cleared when switching type without revealing.
    const valueInput = screen.getByLabelText('Value')
    expect(valueInput instanceof HTMLInputElement ? valueInput.value : null).toBe('')

    rerender(<WorkflowEnvPanel scope="conversation" defaultVariables={[]} />)
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('preserves controlled decimal drafts in WorkflowRunPanel and defers Canvas onNodeClick until pointerUp', () => {
    const { unmount } = render(<ControlledNumberHost />)
    const input = screen.getByLabelText(/Threshold/)
    fireEvent.change(input, { target: { value: '1.' } })
    expect(input instanceof HTMLInputElement ? input.value : null).toBe('1.')
    fireEvent.change(input, { target: { value: '1.5' } })
    expect(input instanceof HTMLInputElement ? input.value : null).toBe('1.5')
    unmount()

    const onNodeClick = vi.fn()
    const onPaneClick = vi.fn()
    const c = createCanvasController({ initialNodes: SAMPLE_NODES, initialEdges: SAMPLE_EDGES })
    const { container } = render(
      <Canvas controller={c} onNodeClick={onNodeClick} onPaneClick={onPaneClick} />
    )
    const nodeEl = container.querySelector('[data-node-id="n-llm"]')
    const viewportEl = container.querySelector('[data-slot="viewport"]')
    if (!nodeEl || !viewportEl) {
      throw new Error('Expected node and viewport elements to render')
    }

    // Non-drag click fires onNodeClick on pointerUp, NOT on pointerDown.
    fireEvent.pointerDown(nodeEl, { button: 0, pointerId: 1, clientX: 100, clientY: 100 })
    expect(onNodeClick).not.toHaveBeenCalled()
    fireEvent.pointerUp(viewportEl, { button: 0, pointerId: 1, clientX: 100, clientY: 100 })
    expect(onNodeClick).toHaveBeenCalledTimes(1)

    // Dragging a node must NOT fire onNodeClick.
    fireEvent.pointerDown(nodeEl, { button: 0, pointerId: 2, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(viewportEl, {
      button: 0,
      buttons: 1,
      pointerId: 2,
      clientX: 140,
      clientY: 120
    })
    fireEvent.pointerUp(viewportEl, { button: 0, pointerId: 2, clientX: 140, clientY: 120 })
    expect(onNodeClick).toHaveBeenCalledTimes(1)

    // Middle-click pan tap must NOT trigger onPaneClick.
    fireEvent.pointerDown(viewportEl, { button: 1, pointerId: 3, clientX: 20, clientY: 20 })
    fireEvent.pointerUp(viewportEl, { button: 1, pointerId: 3, clientX: 20, clientY: 20 })
    expect(onPaneClick).not.toHaveBeenCalled()
  })

  it('renders WorkflowNodeDrawer, WorkflowVariableSelect, WorkflowModelPicker, WorkflowPromptEditor, WorkflowConditionBuilder, and WorkflowKeyValueEditor without native select/checkbox/range controls', () => {
    const onTitleChange = vi.fn()
    const onVarChange = vi.fn()
    const onParamsChange = vi.fn()
    const onMessagesChange = vi.fn()
    const onBranchesChange = vi.fn()
    const onKvChange = vi.fn()

    const variableGroups: readonly WorkflowVariableGroup[] = [
      {
        id: 'node:start',
        title: 'Start',
        scope: 'node',
        nodeId: 'n-start',
        variables: [
          {
            key: 'n-start.query',
            name: 'query',
            scope: 'node',
            nodeId: 'n-start',
            nodeTitle: 'Start',
            type: 'string'
          }
        ]
      }
    ]

    const { container } = render(
      <WorkflowNodeDrawer
        title="Answer LLM"
        onTitleChange={onTitleChange}
        description="Generates answer"
        tabs={[
          { id: 'settings', label: 'Settings' },
          { id: 'run', label: 'Last Run' }
        ]}
        activeTab="settings"
        outputs={[{ name: 'text', type: 'string', description: 'Generated answer' }]}
      >
        <WorkflowSection title="Model" collapsible defaultOpen>
          <WorkflowModelPicker
            modelId="claude-sonnet-4"
            models={[
              {
                id: 'claude-sonnet-4',
                label: 'Claude Sonnet 4',
                provider: 'Anthropic',
                contextWindow: '200K'
              }
            ]}
            onModelChange={vi.fn()}
            parameters={{ temperature: 0.2, topP: 0.9, maxTokens: 1024 }}
            onParametersChange={onParamsChange}
          />
        </WorkflowSection>

        <WorkflowSection title="Variable">
          <WorkflowVariableSelect
            value="n-start.query"
            groups={variableGroups}
            onChange={onVarChange}
          />
        </WorkflowSection>

        <WorkflowSection title="Prompt">
          <WorkflowPromptEditor
            messages={[{ id: 'm1', role: 'system', text: 'Answer {{n-start.query}}' }]}
            variableGroups={variableGroups}
            onChange={onMessagesChange}
          />
        </WorkflowSection>

        <WorkflowSection title="Conditions">
          <WorkflowConditionBuilder
            branches={[
              {
                id: 'b1',
                logicalOperator: 'and',
                conditions: [
                  { id: 'c1', variable: 'n-start.query', operator: 'contains', value: 'kumi' },
                  { id: 'c2', variable: 'n-start.query', operator: 'not-empty', value: '' }
                ]
              }
            ]}
            variableGroups={variableGroups}
            onChange={onBranchesChange}
          />
        </WorkflowSection>

        <WorkflowSection title="Headers">
          <WorkflowKeyValueEditor
            entries={[{ id: 'h1', key: 'Accept', value: 'application/json' }]}
            onChange={onKvChange}
          />
        </WorkflowSection>
      </WorkflowNodeDrawer>
    )

    expect(container.querySelectorAll('select').length).toBe(0)
    expect(container.querySelectorAll('input[type="checkbox"]').length).toBe(0)

    fireEvent.change(screen.getByLabelText('Node title'), { target: { value: 'Synthesizer' } })
    expect(onTitleChange).toHaveBeenCalledWith('Synthesizer')

    fireEvent.click(screen.getByRole('button', { name: 'Toggle logical operator' }))
    expect(onBranchesChange).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Add ELIF Branch' }))
    expect(onBranchesChange).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Add message' }))
    expect(onMessagesChange).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Add row' }))
    expect(onKvChange).toHaveBeenCalled()

    const clearButtons = screen.getAllByRole('button', { name: 'Clear variable' })
    expect(clearButtons.length).toBeGreaterThan(0)
    const firstClear = clearButtons[0]
    if (!firstClear) throw new Error('Expected Clear variable button')
    fireEvent.click(firstClear)
    expect(onVarChange).toHaveBeenCalledWith('')
  })
})

function ControlledNumberHost() {
  const [vals, setVals] = useState<Record<string, unknown>>({})
  return (
    <WorkflowRunPanel
      inputFields={[{ name: 'threshold', label: 'Threshold', type: 'number', required: true }]}
      inputValues={vals}
      onInputValuesChange={setVals}
      onRun={vi.fn()}
    />
  )
}
