// Unit tests for workflow engine, Canvas workflow extensions, VariableInspector, WorkflowRunPanel, WorkflowChecklist, WorkflowEnvPanel, and real-time collaboration.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { Canvas } from './Canvas.js'
import {
  createCanvasCollaboration,
  pickCollaboratorColor,
  type CanvasSyncMessage,
  type CanvasSyncTransport
} from './collaboration.js'
import { createCanvasController } from './controller.js'
import { createCanvasRegistry } from './registry.js'
import type { CanvasCollaborator, CanvasEdge, CanvasNode, CanvasNodeCatalogItem } from './types.js'
import { VariableInspector } from './VariableInspector.js'
import { WorkflowChecklist } from './WorkflowChecklist.js'
import {
  getOperatorsForVariableType,
  normalizeConditionOperator,
  WorkflowConditionBuilder,
  WorkflowKeyValueEditor
} from './WorkflowConditionBuilder.js'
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
  WorkflowOptionSelect,
  WorkflowParameterSlider,
  WorkflowSection,
  WorkflowSegmentedControl,
  WorkflowToggleRow,
  WorkflowVariableSelect
} from './WorkflowNodeDrawer.js'
import { WorkflowModelPicker, WorkflowPromptEditor } from './WorkflowPromptEditor.js'
import { WorkflowRunPanel } from './WorkflowRunPanel.js'
import { WorkflowTemplateEditor } from './WorkflowTemplateEditor.js'
import { WorkflowToolbar } from './WorkflowToolbar.js'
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
  {
    id: 'e1',
    source: 'n-start',
    sourcePort: 'out',
    target: 'n-llm',
    targetPort: 'in'
  },
  {
    id: 'e2',
    source: 'n-llm',
    sourcePort: 'out',
    target: 'n-end',
    targetPort: 'in'
  }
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
      {
        id: 'e-cycle',
        source: 'n-end',
        sourcePort: 'in',
        target: 'n-start',
        targetPort: 'out'
      }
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
        {
          id: 'e-loop',
          source: 'n-llm',
          sourcePort: 'out',
          target: 'n-start',
          targetPort: 'out'
        }
      ],
      globalVariables: GLOBAL_VARS
    })

    expect(
      detectWorkflowCycles(SAMPLE_NODES, [
        ...SAMPLE_EDGES,
        {
          id: 'e-loop',
          source: 'n-llm',
          sourcePort: 'out',
          target: 'n-start',
          targetPort: 'out'
        }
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
      variables: [
        {
          key: 'sys.env',
          name: 'env',
          scope: 'sys',
          type: 'string',
          value: 'prod'
        }
      ]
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
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Locate node on canvas: Knowledge Base'
      })
    )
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
    const firstStartBtn = screen.getAllByRole('button', {
      name: 'Start Run'
    })[0]
    if (!firstStartBtn) throw new Error('Expected Start Run button')
    fireEvent.click(firstStartBtn)
    expect(onRun).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('Required')

    fireEvent.change(screen.getByLabelText(/Query/i), {
      target: { value: 'How does it work?' }
    })
    const readyStartBtn = screen.getAllByRole('button', {
      name: 'Start Run'
    })[0]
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

    fireEvent.click(screen.getByRole('tab', { name: 'Detail' }))
    expect(screen.getByText('run-1')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: /Tracing/i }))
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
      {
        id: 'e-ac',
        source: 'n-a',
        sourcePort: 'out',
        target: 'n-c',
        targetPort: 'in'
      },
      {
        id: 'e-ab',
        source: 'n-a',
        sourcePort: 'out',
        target: 'n-b',
        targetPort: 'in'
      },
      {
        id: 'e-bc',
        source: 'n-b',
        sourcePort: 'out',
        target: 'n-c',
        targetPort: 'in'
      }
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
        variables: [
          {
            key: 'sys.env',
            name: 'env',
            scope: 'sys',
            type: 'string',
            value: 'prod'
          }
        ]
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

    expect(controller.getSnapshot().nodes[0]?.data).toEqual({
      text: 'First draft'
    })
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
    fireEvent.change(screen.getByPlaceholderText('0'), {
      target: { value: 'not-a-num' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert')).toBeTruthy()

    fireEvent.change(screen.getByPlaceholderText('0'), {
      target: { value: '3' }
    })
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

      const c1 = createCanvasController({
        initialNodes: SAMPLE_NODES,
        initialEdges: SAMPLE_EDGES
      })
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
    const c = createCanvasController({
      initialNodes: SAMPLE_NODES,
      initialEdges: SAMPLE_EDGES
    })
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
    const c = createCanvasController({
      initialNodes: SAMPLE_NODES,
      initialEdges: SAMPLE_EDGES
    })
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
          {
            id: 'v1',
            name: 'token',
            valueType: 'secret',
            value: 'hidden_key_xyz'
          }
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
    const c = createCanvasController({
      initialNodes: SAMPLE_NODES,
      initialEdges: SAMPLE_EDGES
    })
    const { container } = render(
      <Canvas controller={c} onNodeClick={onNodeClick} onPaneClick={onPaneClick} />
    )
    const nodeEl = container.querySelector('[data-node-id="n-llm"]')
    const viewportEl = container.querySelector('[data-slot="viewport"]')
    if (!nodeEl || !viewportEl) {
      throw new Error('Expected node and viewport elements to render')
    }

    // Non-drag click fires onNodeClick on pointerUp, NOT on pointerDown.
    fireEvent.pointerDown(nodeEl, {
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 100
    })
    expect(onNodeClick).not.toHaveBeenCalled()
    fireEvent.pointerUp(viewportEl, {
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 100
    })
    expect(onNodeClick).toHaveBeenCalledTimes(1)

    // Dragging a node must NOT fire onNodeClick.
    fireEvent.pointerDown(nodeEl, {
      button: 0,
      pointerId: 2,
      clientX: 100,
      clientY: 100
    })
    fireEvent.pointerMove(viewportEl, {
      button: 0,
      buttons: 1,
      pointerId: 2,
      clientX: 140,
      clientY: 120
    })
    fireEvent.pointerUp(viewportEl, {
      button: 0,
      pointerId: 2,
      clientX: 140,
      clientY: 120
    })
    expect(onNodeClick).toHaveBeenCalledTimes(1)

    // Middle-click pan tap must NOT trigger onPaneClick.
    fireEvent.pointerDown(viewportEl, {
      button: 1,
      pointerId: 3,
      clientX: 20,
      clientY: 20
    })
    fireEvent.pointerUp(viewportEl, {
      button: 1,
      pointerId: 3,
      clientX: 20,
      clientY: 20
    })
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
                  {
                    id: 'c1',
                    variable: 'n-start.query',
                    operator: 'contains',
                    value: 'kumi'
                  },
                  {
                    id: 'c2',
                    variable: 'n-start.query',
                    operator: 'not-empty',
                    value: ''
                  }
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

    fireEvent.change(screen.getByLabelText('Node title'), {
      target: { value: 'Synthesizer' }
    })
    expect(onTitleChange).toHaveBeenCalledWith('Synthesizer')

    fireEvent.click(screen.getByRole('button', { name: 'Toggle logical operator' }))
    expect(onBranchesChange).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Add ELIF Branch' }))
    expect(onBranchesChange).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Add message' }))
    expect(onMessagesChange).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Add row' }))
    expect(onKvChange).toHaveBeenCalled()

    const clearButtons = screen.getAllByRole('button', {
      name: 'Clear variable'
    })
    expect(clearButtons.length).toBeGreaterThan(0)
    const firstClear = clearButtons[0]
    if (!firstClear) throw new Error('Expected Clear variable button')
    fireEvent.click(firstClear)
    expect(onVarChange).toHaveBeenCalledWith('')
  })

  it('WorkflowTemplateEditor renders scope-colored valid & invalid pills, triggers / and { autocomplete, and deletes {{var}} atomically on Backspace', () => {
    const groups: readonly WorkflowVariableGroup[] = [
      {
        id: 'scope:sys',
        title: 'System',
        scope: 'sys',
        variables: [{ key: 'sys.query', name: 'query', scope: 'sys', type: 'string' }]
      },
      {
        id: 'node:n-start',
        title: 'Start',
        scope: 'node',
        nodeId: 'n-start',
        variables: [{ key: 'n-start.user', name: 'user', scope: 'node', type: 'string' }]
      }
    ]
    const refObj: { current: HTMLDivElement | null } = { current: null }

    function TemplateHarness() {
      const [val, setVal] = useState('Hello {{sys.query}} and {{missing.key}}')
      return (
        <WorkflowTemplateEditor
          ref={refObj}
          value={val}
          onChange={setVal}
          variableGroups={groups}
          ariaLabel="Prompt template"
        />
      )
    }

    const { container } = render(<TemplateHarness />)
    expect(refObj.current?.hasAttribute('data-kumi-scope')).toBe(true)

    const pills = container.querySelectorAll('[data-slot="pill"]')
    expect(pills).toHaveLength(2)
    expect(pills[0]?.getAttribute('data-scope')).toBe('sys')
    expect(pills[0]?.hasAttribute('data-valid')).toBe(true)
    expect(pills[1]?.hasAttribute('data-invalid')).toBe(true)
    expect(container.querySelector('[data-slot="unresolved"]')?.textContent).toContain(
      '{{missing.key}}'
    )

    const textarea = screen.getByRole('combobox', {
      name: 'Prompt template'
    }) as HTMLTextAreaElement // Why: Narrow combobox textarea in jsdom test.
    expect(textarea.getAttribute('aria-expanded')).toBe('false')

    // Typing `/` opens caret-anchored grouped variable autocomplete; ArrowDown + Enter inserts {{n-start.user}}.
    fireEvent.change(textarea, {
      target: { value: 'Hi /', selectionStart: 4, selectionEnd: 4 }
    })
    const listbox = screen.getByRole('listbox', { name: 'Insert variable' })
    expect(listbox).toBeTruthy()
    expect(textarea.getAttribute('aria-expanded')).toBe('true')
    expect(textarea.getAttribute('aria-controls')).toBe(listbox.id)
    fireEvent.keyDown(textarea, { key: 'ArrowDown' })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('Hi {{n-start.user}}')

    // Typing `{` opens autocomplete as well and inserts replacing `{`.
    fireEvent.change(textarea, {
      target: { value: 'Q: {sys', selectionStart: 7, selectionEnd: 7 }
    })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('Q: {{sys.query}}')

    // Atomic Backspace immediately after `}}` deletes the entire `{{sys.query}}` token in 1 keystroke.
    textarea.setSelectionRange(textarea.value.length, textarea.value.length)
    fireEvent.keyDown(textarea, { key: 'Backspace' })
    expect(textarea.value).toBe('Q: ')
  })

  it('WorkflowModelPicker searches provider-grouped models, renders capability badges & summary chip, and persists explicit parameter toggles', () => {
    const onModelChange = vi.fn()
    const onParamsChange = vi.fn()
    const { container } = render(
      <WorkflowModelPicker
        modelId="claude-sonnet-4"
        models={[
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
            capabilities: ['vision', 'json']
          }
        ]}
        onModelChange={onModelChange}
        parameters={{
          temperature: 0.35,
          topP: 0.9,
          maxTokens: 2048,
          temperatureEnabled: true,
          topPEnabled: true,
          maxTokensEnabled: true
        }}
        onParametersChange={onParamsChange}
      />
    )

    expect(container.querySelector('[data-slot="root"]')?.hasAttribute('data-kumi-scope')).toBe(
      true
    )
    expect(screen.getByText('T=0.35')).toBeTruthy()
    expect(screen.getByText('Vision')).toBeTruthy()

    // Searchable dropdown filters by provider and picks GPT-4.1.
    fireEvent.click(screen.getByRole('button', { name: 'Select model' }))
    const search = screen.getByRole('combobox', {
      name: 'Search models or providers…'
    })
    fireEvent.change(search, { target: { value: 'OpenAI' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onModelChange).toHaveBeenCalledWith('gpt-4.1')

    // Toggling parameter preset emits complete explicit *Enabled flags.
    fireEvent.click(screen.getByRole('button', { name: 'Configure model parameters' }))
    fireEvent.click(screen.getByRole('button', { name: 'Precise' }))
    expect(onParamsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        temperature: 0.1,
        temperatureEnabled: true,
        topPEnabled: true,
        maxTokensEnabled: true,
        presencePenaltyEnabled: false,
        frequencyPenaltyEnabled: false,
        stopSequencesEnabled: false
      })
    )
  })

  it('WorkflowConditionBuilder filters operators by variable type, toggles constant/variable RHS, and reorders ELIF branches', () => {
    expect(normalizeConditionOperator('equals')).toBe('is')
    expect(normalizeConditionOperator('is_empty')).toBe('empty')
    const numOps = getOperatorsForVariableType('number').map((o) => o.value)
    expect(numOps).toContain('gte')
    expect(numOps).not.toContain('starts-with')
    const strOps = getOperatorsForVariableType('string').map((o) => o.value)
    expect(strOps).toContain('starts-with')
    expect(strOps).not.toContain('gte')

    const onBranchesChange = vi.fn()
    const groups: readonly WorkflowVariableGroup[] = [
      {
        id: 'node:s',
        title: 'Start',
        scope: 'node',
        nodeId: 's',
        variables: [
          { key: 's.score', name: 'score', scope: 'node', type: 'number' },
          { key: 's.limit', name: 'limit', scope: 'node', type: 'number' }
        ]
      }
    ]

    const { container } = render(
      <WorkflowConditionBuilder
        branches={[
          {
            id: 'b-if',
            logicalOperator: 'and',
            conditions: [{ id: 'c1', variable: 's.score', operator: 'gte', value: '0.8' }]
          },
          {
            id: 'b-elif-1',
            logicalOperator: 'and',
            conditions: [{ id: 'c2', variable: 's.score', operator: 'lt', value: '0.5' }]
          },
          {
            id: 'b-elif-2',
            logicalOperator: 'and',
            conditions: [{ id: 'c3', variable: 's.score', operator: 'is', value: '0' }]
          }
        ]}
        variableGroups={groups}
        onChange={onBranchesChange}
      />
    )

    expect(container.querySelector('[data-slot="root"]')?.hasAttribute('data-kumi-scope')).toBe(
      true
    )

    // Switch first condition RHS from constant to variable mode.
    const modeButtons = screen.getAllByRole('button', {
      name: 'Compare against variable'
    })
    const firstModeBtn = modeButtons[0]
    if (!firstModeBtn) throw new Error('Expected variable mode toggle button')
    fireEvent.click(firstModeBtn)
    expect(onBranchesChange.mock.calls[0]?.[0]?.[0]?.conditions?.[0]?.valueMode).toBe('variable')

    // Move ELIF 2 up -> swaps b-elif-1 and b-elif-2 while keeping IF at index 0.
    fireEvent.click(screen.getByRole('button', { name: 'Move ELIF 2 branch up' }))
    const reordered = onBranchesChange.mock.calls[1]?.[0]
    expect(reordered?.map((b: { id: string }) => b.id)).toEqual(['b-if', 'b-elif-2', 'b-elif-1'])
  })

  it('WorkflowNodeDrawer supports floating appearance, headerMenuItems, and click-to-copy output chips; WorkflowRunPanel supports 4 tabs, Gantt waterfall, filters, rerun, and renderTrace', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const originalClipboard = navigator.clipboard
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })
    try {
      const onRerunFromStep = vi.fn()
      const { container: drawerContainer } = render(
        <WorkflowNodeDrawer
          nodeId="n-llm"
          appearance="floating"
          title="Synthesizer"
          headerMenuItems={[{ id: 'dup', label: 'Duplicate', onSelect: vi.fn() }]}
          outputs={[{ name: 'answer', type: 'string', description: 'Final reply' }]}
        >
          <div>Body</div>
        </WorkflowNodeDrawer>
      )

      expect(drawerContainer.querySelector('[data-appearance="floating"]')).not.toBeNull()
      expect(screen.getByRole('button', { name: 'Node actions' })).toBeTruthy()
      const copyChip = screen.getByRole('button', {
        name: /\{\{n-llm\.answer\}\}/i
      })
      fireEvent.click(copyChip)
      await waitFor(() => {
        expect(copyChip.hasAttribute('data-copied')).toBe(true)
      })
      expect(writeText).toHaveBeenCalledWith('{{n-llm.answer}}')

      const traceRun: WorkflowRunRecord = {
        id: 'run-42',
        mode: 'workflow',
        status: 'error',
        startedAt: '2026-12-24 08:00:00',
        durationMs: 1000,
        totalTokens: 320,
        outputs: { partial: true },
        error: 'Tool timeout',
        steps: [
          {
            id: 'step-iter',
            nodeId: 'iter-1',
            title: 'Iteration',
            status: 'success',
            startOffsetMs: 0,
            durationMs: 600
          },
          {
            id: 'step-child',
            parentStepId: 'step-iter',
            nodeId: 'child-1',
            title: 'Inner LLM',
            status: 'error',
            startOffsetMs: 100,
            durationMs: 450,
            error: 'Timeout'
          }
        ]
      }

      const { container: runContainer, rerender } = render(
        <WorkflowRunPanel
          appearance="floating"
          run={traceRun}
          defaultActiveTab="detail"
          onRerunFromStep={onRerunFromStep}
        />
      )
      expect(runContainer.querySelector('[data-appearance="floating"]')).not.toBeNull()
      expect(screen.getByText('run-42')).toBeTruthy()

      // Tracing tab renders Gantt waterfall bars, nested parentStepId indentation, filter pills, and rerun callback.
      fireEvent.click(screen.getByRole('tab', { name: /Tracing/i }))
      expect(runContainer.querySelectorAll('[data-slot="waterfall"]')).toHaveLength(2)
      expect(runContainer.querySelector('[data-depth="1"]')).not.toBeNull()

      fireEvent.click(screen.getByRole('button', { name: /Failed/i }))
      expect(runContainer.querySelectorAll('[data-slot="step-card"]')).toHaveLength(1)

      fireEvent.click(screen.getByRole('button', { name: 'Re-run from step: Inner LLM' }))
      expect(onRerunFromStep).toHaveBeenCalledWith(expect.objectContaining({ id: 'step-child' }))

      // Custom renderTrace slot overrides default trace view cleanly.
      rerender(
        <WorkflowRunPanel
          run={traceRun}
          activeTab="tracing"
          renderTrace={(r) => <div data-testid="custom-trace">Custom trace for {r.id}</div>}
        />
      )
      expect(screen.getByTestId('custom-trace').textContent).toContain('run-42')
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: originalClipboard,
        configurable: true
      })
    }
  })

  it('workflowEngine exposes container-scoped variables only to descendants and validates sub-graphs cleanly', () => {
    const nodesWithContainer: readonly CanvasNode[] = [
      {
        id: 'n-start',
        type: 'trigger',
        title: 'Start',
        position: { x: 0, y: 0 },
        inputs: [],
        outputs: [{ id: 'out' }],
        outputsSchema: [{ name: 'items', type: 'array' }],
        data: {}
      },
      {
        id: 'iter-1',
        type: 'iteration',
        variant: 'container',
        title: 'Iterator',
        position: { x: 260, y: 0 },
        inputs: [{ id: 'in' }],
        outputs: [{ id: 'out' }],
        outputsSchema: [{ name: 'results', type: 'array' }],
        scopedVariables: [
          { name: 'item', type: 'string' },
          { name: 'index', type: 'number' }
        ],
        data: {}
      },
      {
        id: 'inner-llm',
        type: 'llm',
        parentId: 'iter-1',
        title: 'Inner LLM',
        position: { x: 300, y: 80 },
        inputs: [{ id: 'in' }],
        outputs: [{ id: 'out' }],
        data: {
          prompt: 'Item {{iter-1.item}} (#{{iter-1.index}}) from {{n-start.items}}'
        }
      },
      {
        id: 'n-end',
        type: 'output',
        title: 'End',
        position: { x: 860, y: 0 },
        inputs: [{ id: 'in' }],
        outputs: [],
        data: { result: '{{iter-1.results}}' }
      }
    ]
    const edgesWithContainer: readonly CanvasEdge[] = [
      {
        id: 'e1',
        source: 'n-start',
        sourcePort: 'out',
        target: 'iter-1',
        targetPort: 'in'
      },
      {
        id: 'e2',
        source: 'iter-1',
        sourcePort: 'out',
        target: 'n-end',
        targetPort: 'in'
      }
    ]

    // Descendant inside container sees Start upstream outputs AND container scopedVariables.
    const innerVars = resolveUpstreamVariables({
      nodeId: 'inner-llm',
      nodes: nodesWithContainer,
      edges: edgesWithContainer
    }).flatMap((g) => g.variables.map((v) => v.key))
    expect(innerVars).toContain('n-start.items')
    expect(innerVars).toContain('iter-1.item')
    expect(innerVars).toContain('iter-1.index')

    // Downstream node outside container sees iter-1.results, NOT container-internal iter-1.item.
    const outerVars = resolveUpstreamVariables({
      nodeId: 'n-end',
      nodes: nodesWithContainer,
      edges: edgesWithContainer
    }).flatMap((g) => g.variables.map((v) => v.key))
    expect(outerVars).toContain('iter-1.results')
    expect(outerVars).not.toContain('iter-1.item')

    // Valid sub-graph passes validation with zero false errors/warnings.
    expect(
      validateWorkflowGraph({
        nodes: nodesWithContainer,
        edges: edgesWithContainer,
        entryNodeTypes: ['trigger'],
        terminalNodeTypes: ['output']
      })
    ).toHaveLength(0)

    // Referencing container-internal scopedVariable from outside container flags an error.
    const invalidOuterNodes = nodesWithContainer.map((n) =>
      n.id === 'n-end' ? { ...n, data: { result: '{{iter-1.item}}' } } : n
    )
    const issues = validateWorkflowGraph({
      nodes: invalidOuterNodes,
      edges: edgesWithContainer,
      entryNodeTypes: ['trigger'],
      terminalNodeTypes: ['output']
    })
    expect(issues.some((i) => i.severity === 'error' && i.nodeId === 'n-end')).toBe(true)
  })

  it('supports WorkflowTemplateEditor summary chips, brace dimming, popover flip above caret, and WorkflowVariableSelect keyboard navigation', () => {
    const groups: readonly WorkflowVariableGroup[] = [
      {
        id: 'scope:sys',
        title: 'System',
        scope: 'sys',
        variables: [{ key: 'sys.query', name: 'query', scope: 'sys', type: 'string' }]
      },
      {
        id: 'scope:env',
        title: 'Environment',
        scope: 'env',
        variables: [
          {
            key: 'env.floor',
            name: 'floor',
            scope: 'env',
            type: 'number',
            value: 0.7
          }
        ]
      }
    ]

    function SummaryHarness() {
      const [val, setVal] = useState('Prompt {{sys.query}} with {{env.floor}}')
      return (
        <WorkflowTemplateEditor
          value={val}
          onChange={setVal}
          variableGroups={groups}
          showVariableButton={false}
          ariaLabel="Summary template"
        />
      )
    }

    const { container, unmount } = render(<SummaryHarness />)
    // No trigger button -> no data-has-trigger dead right padding.
    expect(container.querySelector('[data-slot="root"]')?.hasAttribute('data-has-trigger')).toBe(
      false
    )
    // Inline backdrop pills dim braces while keeping exact text parity.
    expect(container.querySelectorAll('.kumi-wf-tpl-brace')).toHaveLength(4)
    expect(container.querySelector('[data-slot="pill"]')?.textContent).toBe('{{sys.query}}')
    // Referenced variables summary chip bar renders human-readable chips and removes tokens cleanly.
    const chips = container.querySelectorAll('[data-slot="summary-chip"]')
    expect(chips).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Remove variable: env.floor' }))
    expect(container.querySelectorAll('[data-slot="summary-chip"]')).toHaveLength(1)

    // Popover flips above caret when textarea sits near viewport bottom.
    const ta = screen.getByRole('combobox', {
      name: 'Summary template'
    }) as HTMLTextAreaElement // Why: Narrow combobox textarea in jsdom test.
    const originalInnerHeight = window.innerHeight
    Object.defineProperty(window, 'innerHeight', {
      value: 900,
      configurable: true
    })
    vi.spyOn(ta, 'getBoundingClientRect').mockReturnValue({
      x: 500,
      y: 820,
      top: 820,
      bottom: 880,
      left: 500,
      right: 840,
      width: 340,
      height: 60,
      toJSON: () => ({})
    })
    fireEvent.change(ta, {
      target: { value: 'Hi /', selectionStart: 4, selectionEnd: 4 }
    })
    const popup = screen.getByRole('listbox', { name: 'Insert variable' })
    const topPx = Number.parseFloat(popup.style.top)
    expect(topPx).toBeLessThan(820)
    expect(topPx + 296).toBeLessThanOrEqual(900)
    Object.defineProperty(window, 'innerHeight', {
      value: originalInnerHeight,
      configurable: true
    })
    unmount()

    // WorkflowVariableSelect supports ArrowDown/End/Home/Enter + aria-activedescendant.
    const onVarChange = vi.fn()
    render(<WorkflowVariableSelect value="" groups={groups} onChange={onVarChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select variable' }))
    const combo = screen.getByRole('combobox', { name: 'Search variables…' })
    expect(combo.getAttribute('aria-activedescendant')).toBeTruthy()
    fireEvent.keyDown(combo, { key: 'End' })
    fireEvent.keyDown(combo, { key: 'Enter' })
    expect(onVarChange).toHaveBeenCalledWith('env.floor')
  })

  it('deduplicates WorkflowRunPanel Start Run on Input tab, prioritizes failed step expansion with Iteration #N pills, and supports single-branch & full-width RHS WorkflowConditionBuilder', () => {
    const onRun = vi.fn()
    const runWithFailedAndIter: WorkflowRunRecord = {
      id: 'run-99',
      mode: 'workflow',
      status: 'error',
      durationMs: 900,
      steps: [
        {
          id: 's-iter',
          nodeId: 'iter-1',
          title: 'Batch',
          status: 'success',
          startOffsetMs: 0,
          durationMs: 600
        },
        {
          id: 's-fail',
          parentStepId: 's-iter',
          iterationIndex: 1,
          nodeId: 'llm-1',
          title: 'Inner LLM',
          status: 'error',
          startOffsetMs: 120,
          durationMs: 280,
          error: 'Bad response'
        },
        {
          id: 's-skip',
          nodeId: 'end-1',
          title: 'Reply',
          status: 'skipped',
          startOffsetMs: 600,
          durationMs: 10
        }
      ]
    }

    const { container, rerender } = render(
      <WorkflowRunPanel
        mode="workflow"
        inputFields={[{ name: 'q', label: 'Query' }]}
        onRun={onRun}
      />
    )
    // Exactly one Start Run button on Input tab when idle (no duplicate header button).
    expect(screen.getAllByRole('button', { name: 'Start Run' })).toHaveLength(1)

    rerender(
      <WorkflowRunPanel
        mode="workflow"
        run={runWithFailedAndIter}
        activeTab="tracing"
        onRun={onRun}
      />
    )
    // Header Re-run button appears on non-Input tabs.
    expect(screen.getByRole('button', { name: 'Re-run' })).toBeTruthy()
    // Iteration #2 pill renders for 0-based iterationIndex: 1.
    expect(screen.getByText('Iteration #2')).toBeTruthy()
    // Failed step auto-expands first instead of the trailing skipped step.
    const stepCards = container.querySelectorAll('[data-slot="step-card"]')
    expect(stepCards[1]?.hasAttribute('data-open')).toBe(true)
    expect(stepCards[2]?.hasAttribute('data-open')).toBe(false)

    // WorkflowConditionBuilder: allowMultipleBranches={false} hides Add ELIF and ELSE card; variable RHS renders dedicated row.
    const { container: condContainer } = render(
      <WorkflowConditionBuilder
        allowMultipleBranches={false}
        branches={[
          {
            id: 'b-break',
            logicalOperator: 'and',
            conditions: [
              {
                id: 'c1',
                variable: 'sys.query',
                operator: 'is',
                value: 'env.floor',
                valueMode: 'variable'
              }
            ]
          }
        ]}
        variableGroups={[
          {
            id: 'scope:env',
            title: 'Environment',
            scope: 'env',
            variables: [{ key: 'env.floor', name: 'floor', scope: 'env', type: 'number' }]
          }
        ]}
        onChange={vi.fn()}
      />
    )
    expect(condContainer.querySelector('[data-slot="add-elif"]')).toBeNull()
    expect(condContainer.querySelector('[data-slot="else-card"]')).toBeNull()
    expect(condContainer.querySelector('[data-slot="condition-rhs-row"]')).not.toBeNull()
  })

  it('triggers / variable autocomplete immediately after a closing }} pill without a space', () => {
    const onChange = vi.fn()
    render(
      <WorkflowTemplateEditor
        value="{{start.query}}"
        onChange={onChange}
        variableGroups={[
          {
            id: 'node:start',
            title: 'Start',
            scope: 'node',
            variables: [
              {
                key: 'start.query',
                name: 'query',
                scope: 'node',
                type: 'string'
              }
            ]
          }
        ]}
      />
    )
    const textarea = screen.getByRole('combobox') as HTMLTextAreaElement // Why: Narrow combobox element to set selection range in jsdom.
    const nextValue = '{{start.query}}/'
    fireEvent.change(textarea, {
      target: {
        value: nextValue,
        selectionStart: nextValue.length,
        selectionEnd: nextValue.length
      }
    })
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('never fakes Copied state when clipboard fails across VariableInspector, WorkflowEnvPanel, WorkflowNodeDrawer, and WorkflowRunPanel', async () => {
    const rejectWriteText = vi.fn().mockRejectedValue(new Error('Permission denied'))
    const originalClipboard = navigator.clipboard
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: rejectWriteText },
      configurable: true
    })
    try {
      const varGroups: readonly WorkflowVariableGroup[] = [
        {
          id: 'scope:sys',
          title: 'System',
          scope: 'sys',
          variables: [
            {
              key: 'sys.env',
              name: 'env',
              scope: 'sys',
              type: 'string',
              value: 'prod'
            }
          ]
        }
      ]
      const envVars: readonly WorkflowEnvVariable[] = [
        {
          id: 'e1',
          name: 'API_URL',
          valueType: 'string',
          value: 'https://example.test'
        }
      ]
      const runRecord: WorkflowRunRecord = {
        id: 'run-clipboard-fail',
        mode: 'workflow',
        status: 'success',
        outputs: { answer: 'ok' },
        steps: []
      }

      render(
        <div>
          <VariableInspector groups={varGroups} />
          <WorkflowEnvPanel scope="env" defaultVariables={envVars} />
          <WorkflowNodeDrawer
            nodeId="n1"
            title="Node"
            outputs={[{ name: 'text', type: 'string' }]}
          />
          <WorkflowRunPanel run={runRecord} activeTab="result" />
        </div>
      )

      const varsRegion = screen.getByRole('region', { name: 'Variable inspector' })
      const envRegion = screen.getByRole('region', { name: 'Environment variables' })
      fireEvent.click(within(varsRegion).getByRole('button', { name: 'Copy reference' }))
      fireEvent.click(within(envRegion).getByRole('button', { name: /Copy reference/i }))
      const outputCopyBtn = screen.getByRole('button', {
        name: /\{\{n1\.text\}\}/i
      })
      fireEvent.click(outputCopyBtn)
      fireEvent.click(screen.getAllByRole('button', { name: 'Copy' })[0] as HTMLElement)

      await waitFor(() => {
        expect(rejectWriteText).toHaveBeenCalledTimes(4)
      })
      expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
      expect(outputCopyBtn.hasAttribute('data-copied')).toBe(false)
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: originalClipboard,
        configurable: true
      })
    }
  })

  it('renders all 6 WorkflowNodeDrawer sub-controls standalone with data-kumi-scope, ref, ...rest, classNames, keyboard hints, and roving radiogroup', () => {
    const sectionRef: { current: HTMLElement | null } = { current: null }
    const varRef: { current: HTMLDivElement | null } = { current: null }
    const optRef: { current: HTMLDivElement | null } = { current: null }
    const toggleRef: { current: HTMLDivElement | null } = { current: null }
    const sliderRef: { current: HTMLDivElement | null } = { current: null }
    const segRef: { current: HTMLDivElement | null } = { current: null }
    const onSegmentChange = vi.fn()

    const groups: readonly WorkflowVariableGroup[] = [
      {
        id: 'scope:sys',
        title: 'System',
        scope: 'sys',
        variables: [{ key: 'sys.query', name: 'query', scope: 'sys', type: 'string' }]
      }
    ]

    const { rerender } = render(
      <div>
        <WorkflowSection
          ref={sectionRef}
          title="General"
          hint="Section help"
          data-testid="standalone-section"
          classNames={{ root: 'sec-root', body: 'sec-body' }}
        >
          <WorkflowVariableSelect
            ref={varRef}
            value="sys.query"
            groups={groups}
            onChange={vi.fn()}
            data-testid="standalone-var"
            labels={{ clearVariable: 'Reset var' }}
            classNames={{ root: 'var-root', clear: 'var-clear' }}
          />
          <WorkflowOptionSelect
            ref={optRef}
            value="a"
            options={[
              { value: 'a', label: 'Alpha' },
              { value: 'b', label: 'Beta' }
            ]}
            onValueChange={vi.fn()}
            ariaLabel="Choice"
            data-testid="standalone-opt"
            classNames={{ root: 'opt-root' }}
          />
          <WorkflowToggleRow
            ref={toggleRef}
            label="Streaming"
            hint="Stream tokens"
            checked
            onCheckedChange={vi.fn()}
            data-testid="standalone-toggle"
            classNames={{ root: 'tog-root' }}
          />
          <WorkflowParameterSlider
            ref={sliderRef}
            label="Temp"
            hint="Randomness"
            value={0.5}
            min={0}
            max={1}
            enabled
            onEnabledChange={vi.fn()}
            labels={{ enableParameter: (l) => `Toggle ${l}` }}
            onChange={vi.fn()}
            data-testid="standalone-slider"
            classNames={{ root: 'sld-root' }}
          />
          <WorkflowSegmentedControl
            ref={segRef}
            value="one"
            options={[
              { value: 'one', label: 'One' },
              { value: 'two', label: 'Two' },
              { value: 'three', label: 'Three' }
            ]}
            onValueChange={onSegmentChange}
            ariaLabel="Mode"
            data-testid="standalone-seg"
            classNames={{ root: 'seg-root', item: 'seg-item' }}
          />
        </WorkflowSection>
      </div>
    )

    for (const el of [
      sectionRef.current,
      varRef.current,
      optRef.current,
      toggleRef.current,
      sliderRef.current,
      segRef.current
    ]) {
      expect(el).not.toBeNull()
      expect(el?.hasAttribute('data-kumi-scope')).toBe(true)
    }

    expect(screen.getByTestId('standalone-section').classList.contains('sec-root')).toBe(true)
    expect(screen.getByTestId('standalone-var').classList.contains('var-root')).toBe(true)
    expect(screen.getByTestId('standalone-opt').classList.contains('opt-root')).toBe(true)
    expect(screen.getByTestId('standalone-toggle').classList.contains('tog-root')).toBe(true)
    expect(screen.getByTestId('standalone-slider').classList.contains('sld-root')).toBe(true)
    expect(screen.getByTestId('standalone-seg').classList.contains('seg-root')).toBe(true)

    // Custom label overrides on VariableSelect clear and ParameterSlider switch.
    expect(screen.getByRole('button', { name: 'Reset var' })).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Toggle Temp' })).toBeTruthy()

    // Hint triggers are keyboard-focusable buttons and ToggleRow hint is not nested inside <label>.
    const toggleHint = screen.getByRole('button', { name: 'Stream tokens' })
    expect(toggleHint.closest('label')).toBeNull()
    expect(screen.getByRole('button', { name: 'Section help' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Randomness' })).toBeTruthy()

    // Roving tabIndex + keyboard navigation on WorkflowSegmentedControl.
    const radios = within(screen.getByRole('radiogroup', { name: 'Mode' })).getAllByRole('radio')
    expect(radios[0]?.getAttribute('tabindex')).toBe('0')
    expect(radios[1]?.getAttribute('tabindex')).toBe('-1')
    expect(radios[2]?.getAttribute('tabindex')).toBe('-1')
    fireEvent.keyDown(radios[0] as HTMLElement, { key: 'ArrowRight' })
    expect(onSegmentChange).toHaveBeenCalledWith('two')
    fireEvent.keyDown(radios[0] as HTMLElement, { key: 'End' })
    expect(onSegmentChange).toHaveBeenCalledWith('three')

    // Unstyled omits data-kumi-scope cleanly.
    rerender(
      <WorkflowSegmentedControl
        ref={segRef}
        unstyled
        value="one"
        options={[{ value: 'one', label: 'One' }]}
        onValueChange={vi.fn()}
        ariaLabel="Mode"
      />
    )
    expect(segRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
  })

  it('wires WAI-ARIA tablist/tabpanel & density on WorkflowNodeDrawer and suppresses Safari IME keys in WorkflowTemplateEditor', () => {
    const onTabChange = vi.fn()
    const { container, rerender } = render(
      <KumiProvider density="compact">
        <WorkflowNodeDrawer
          title="Router"
          tabs={[
            { id: 'cfg:main', label: 'Settings' },
            { id: 'last run', label: 'Last Run' }
          ]}
          activeTab="cfg:main"
          onTabChange={onTabChange}
          labels={{ tabsLabel: 'Inspector sections' }}
        >
          <div>Settings body</div>
        </WorkflowNodeDrawer>
      </KumiProvider>
    )

    const root = container.querySelector('[data-slot="root"]')
    expect(root?.getAttribute('data-kumi-density')).toBe('compact')
    const tablist = screen.getByRole('tablist', { name: 'Inspector sections' })
    const tabs = within(tablist).getAllByRole('tab')
    const panel = screen.getByRole('tabpanel')
    expect(tabs[0]?.getAttribute('tabindex')).toBe('0')
    expect(tabs[1]?.getAttribute('tabindex')).toBe('-1')
    expect(tabs[0]?.getAttribute('aria-controls')).toBe(panel.id)
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0]?.id)

    fireEvent.keyDown(tabs[0] as HTMLElement, { key: 'ArrowRight' })
    expect(onTabChange).toHaveBeenCalledWith('last run')

    // Unstyled drawer must omit data-kumi-density.
    rerender(
      <KumiProvider density="compact">
        <WorkflowNodeDrawer title="Router" unstyled>
          <div>Body</div>
        </WorkflowNodeDrawer>
      </KumiProvider>
    )
    expect(container.querySelector('[data-slot="root"]')?.hasAttribute('data-kumi-density')).toBe(
      false
    )

    // Safari IME composition suppresses Backspace atomic deletion until compositionEnd.
    const onTemplateChange = vi.fn()
    render(
      <WorkflowTemplateEditor
        value="{{sys.q}}"
        onChange={onTemplateChange}
        ariaLabel="IME editor"
        variableGroups={[
          {
            id: 'scope:sys',
            title: 'System',
            scope: 'sys',
            variables: [{ key: 'sys.q', name: 'q', scope: 'sys', type: 'string' }]
          }
        ]}
      />
    )
    const combo = screen.getByRole('combobox', {
      name: 'IME editor'
    }) as HTMLTextAreaElement // Why: Narrow combobox textarea in jsdom test.
    combo.setSelectionRange(combo.value.length, combo.value.length)
    fireEvent.compositionStart(combo)
    fireEvent.keyDown(combo, { key: 'Backspace' })
    expect(onTemplateChange).not.toHaveBeenCalled()
    fireEvent.compositionEnd(combo)
    fireEvent.keyDown(combo, { key: 'Backspace' })
    expect(onTemplateChange).toHaveBeenCalledWith('')
  })

  it('wires custom labels across CanvasNodeCard, VariableInspector, WorkflowModelPicker, WorkflowPromptEditor, WorkflowTemplateEditor and uses WCAG AA collaborator colors', () => {
    const aaPalette = new Set([
      '#B54708',
      '#0E7490',
      '#047857',
      '#BE185D',
      '#1D4ED8',
      '#6D28D9',
      '#B91C1C',
      '#0F766E'
    ])
    for (let i = 0; i < 16; i += 1) {
      expect(aaPalette.has(pickCollaboratorColor(`peer-${i}`))).toBe(true)
    }

    const customNodes: readonly CanvasNode[] = [
      {
        id: 'c1',
        type: 'loop',
        variant: 'container',
        title: 'Loop',
        position: { x: 0, y: 0 },
        inputs: [{ id: 'in', label: 'In' }],
        outputs: [{ id: 'out', label: 'Out' }],
        data: {}
      },
      {
        id: 'n1',
        type: 'llm',
        parentId: 'c1',
        title: 'Child',
        position: { x: 40, y: 80 },
        inputs: [{ id: 'in', label: 'In' }],
        outputs: [],
        data: {}
      },
      {
        id: 'note1',
        type: 'kumi-note',
        variant: 'note',
        title: 'Memo',
        position: { x: 400, y: 0 },
        inputs: [],
        outputs: [],
        data: { text: 'Note' }
      }
    ]
    const peers: readonly CanvasCollaborator[] = [
      {
        id: 'p1',
        name: 'Alice',
        color: pickCollaboratorColor('p1'),
        editingNodeId: 'n1'
      }
    ]

    render(
      <div>
        <Canvas
          defaultNodes={customNodes}
          defaultEdges={[]}
          fitViewOnMount={false}
          collaborators={peers}
          issueCountByNodeId={{ n1: { errors: 2, warnings: 0 } }}
          labels={{
            portInput: '输入',
            portOutput: '输出',
            noteTitle: '便签标题',
            containerSubflow: '子流程',
            errorCount: (c) => `${c} 个错误`,
            activeCollaboratorsOnNode: (t) => `${t} 协作者`,
            collaboratorEditing: (n) => `${n} 编辑中`
          }}
        />
        <VariableInspector
          groups={[
            {
              id: 'scope:env',
              title: 'Env',
              scope: 'env',
              variables: [
                {
                  key: 'env.token',
                  name: 'token',
                  scope: 'env',
                  type: 'string',
                  secret: true,
                  value: 'secret-val'
                }
              ]
            }
          ]}
          labels={{
            secretTag: '密钥',
            revealSecret: '显示',
            revealSecretAria: '显示密钥'
          }}
        />
        <WorkflowPromptEditor
          messages={[{ id: 'm1', role: 'system', text: 'Hi' }]}
          variableGroups={[]}
          onChange={vi.fn()}
          labels={{ rolePrompt: (r) => `${r} 提示词` }}
        />
      </div>
    )

    expect(screen.getByRole('button', { name: 'Loop 输入 In' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Loop 输出 Out' })).toBeTruthy()
    expect(screen.getByLabelText('便签标题')).toBeTruthy()
    expect(screen.getByText('子流程')).toBeTruthy()
    expect(screen.getByLabelText('2 个错误')).toBeTruthy()
    expect(screen.getByLabelText('Child 协作者')).toBeTruthy()
    expect(screen.getByTitle('Alice 编辑中')).toBeTruthy()
    expect(screen.getAllByText('密钥').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: '显示密钥' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'system 提示词' })).toBeTruthy()
  })

  it('supports WorkflowNodeDrawer leading-edge keyboard resizing and collapsible Output Variables', () => {
    const onWidthChange = vi.fn()
    render(
      <WorkflowNodeDrawer
        nodeId="llm-1"
        appearance="floating"
        title="Intent Router"
        resizable
        defaultWidth={420}
        minWidth={340}
        maxWidth={640}
        onWidthChange={onWidthChange}
        onRunStep={vi.fn()}
        onClose={vi.fn()}
        outputs={[
          { name: 'text', type: 'string', description: 'Generated summary' },
          { name: 'usage', type: 'object', description: 'Token usage metadata' }
        ]}
      >
        <div>Settings body</div>
      </WorkflowNodeDrawer>
    )

    const region = screen.getByRole('region', { name: 'Node configuration' })
    expect(region.style.width).toBe('420px')

    const resizer = screen.getByRole('separator', { name: 'Resize node panel' })
    fireEvent.keyDown(resizer, { key: 'ArrowLeft' })
    expect(onWidthChange).toHaveBeenLastCalledWith(436)
    expect(region.style.width).toBe('436px')

    fireEvent.keyDown(resizer, { key: 'End' })
    expect(onWidthChange).toHaveBeenLastCalledWith(640)
    expect(region.style.width).toBe('640px')

    fireEvent.keyDown(resizer, { key: 'Home' })
    expect(onWidthChange).toHaveBeenLastCalledWith(340)
    expect(region.style.width).toBe('340px')

    // Collapsible Output Variables toggles open and closed cleanly
    const outputsToggle = screen.getByRole('button', { name: /Output Variables/i })
    expect(outputsToggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Generated summary')).toBeTruthy()

    fireEvent.click(outputsToggle)
    expect(outputsToggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Generated summary')).toBeNull()

    fireEvent.click(outputsToggle)
    expect(outputsToggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Generated summary')).toBeTruthy()
  })

  it('renders WorkflowToolbar standalone with Run/Stop, Checklist severity badges, ENV/Variables toggles, and headless overrides', () => {
    const onRun = vi.fn()
    const onStop = vi.fn()
    const onToggleChecklist = vi.fn()
    const onToggleEnv = vi.fn()
    const onToggleVariables = vi.fn()
    const toolbarRef: { current: HTMLDivElement | null } = { current: null }

    const { rerender } = render(
      <WorkflowToolbar
        ref={toolbarRef}
        onRun={onRun}
        onStop={onStop}
        errorCount={2}
        warningCount={1}
        checklistActive
        onToggleChecklist={onToggleChecklist}
        envCount={3}
        onToggleEnv={onToggleEnv}
        variableCount={5}
        overriddenVariableCount={1}
        onToggleVariables={onToggleVariables}
        leading={<span>Saved</span>}
        trailing={<button type="button">Publish</button>}
      />
    )

    const bar = screen.getByRole('toolbar', { name: 'Workflow studio actions' })
    expect(toolbarRef.current).toBe(bar)
    expect(bar.hasAttribute('data-kumi-scope')).toBe(true)
    expect(bar.getAttribute('data-appearance')).toBe('floating')

    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(onRun).toHaveBeenCalledTimes(1)

    const checklistBtn = screen.getByRole('button', { name: /Checklist: 2 errors, 1 warning/i })
    expect(checklistBtn.getAttribute('aria-pressed')).toBe('true')
    expect(checklistBtn.getAttribute('data-severity')).toBe('error')
    fireEvent.click(checklistBtn)
    expect(onToggleChecklist).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /ENV/i }))
    expect(onToggleEnv).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /Variables/i }))
    expect(onToggleVariables).toHaveBeenCalledTimes(1)

    // Running state transitions button to Stop
    rerender(
      <WorkflowToolbar
        running
        appearance="docked"
        unstyled
        classNames={{ root: 'custom-toolbar' }}
        onRun={onRun}
        onStop={onStop}
      />
    )
    const updatedBar = screen.getByRole('toolbar', { name: 'Workflow studio actions' })
    expect(updatedBar.classList.contains('custom-toolbar')).toBe(true)
    expect(updatedBar.hasAttribute('data-kumi-scope')).toBe(false)
    expect(updatedBar.getAttribute('data-appearance')).toBe('docked')
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it('highlights incident edges connected to selected nodes and stamps floating appearance across workflow panels', () => {
    const ctrl = createCanvasController({
      initialNodes: [
        {
          id: 'n1',
          type: 'start',
          title: 'Start',
          position: { x: 40, y: 100 },
          outputs: [{ id: 'out' }],
          data: {}
        },
        {
          id: 'n2',
          type: 'llm',
          title: 'LLM',
          position: { x: 320, y: 100 },
          inputs: [{ id: 'in' }],
          outputs: [{ id: 'out' }],
          data: {}
        },
        {
          id: 'n3',
          type: 'end',
          title: 'End',
          position: { x: 600, y: 100 },
          inputs: [{ id: 'in' }],
          data: {}
        }
      ],
      initialEdges: [
        { id: 'e12', source: 'n1', sourcePort: 'out', target: 'n2', targetPort: 'in' },
        { id: 'e23', source: 'n2', sourcePort: 'out', target: 'n3', targetPort: 'in' }
      ]
    })

    const { container } = render(
      <>
        <Canvas controller={ctrl} portLabels={false} nodeIconStyle="solid" fitViewOnMount={false} />
        <WorkflowChecklist appearance="floating" issues={[]} />
        <WorkflowEnvPanel appearance="floating" defaultVariables={[]} />
        <VariableInspector appearance="floating" groups={[]} />
      </>
    )

    expect(
      container.querySelector('[data-edge-id="e12"]')?.hasAttribute('data-incident-selected')
    ).toBe(false)
    expect(
      container.querySelector('[data-edge-id="e23"]')?.hasAttribute('data-incident-selected')
    ).toBe(false)

    // Selecting n1 highlights incident edge e12 while leaving e23 unhighlighted
    fireEvent.keyDown(screen.getByRole('group', { name: 'Start' }), { key: 'Enter' })
    expect(
      container.querySelector('[data-edge-id="e12"]')?.hasAttribute('data-incident-selected')
    ).toBe(true)
    expect(
      container.querySelector('[data-edge-id="e23"]')?.hasAttribute('data-incident-selected')
    ).toBe(false)

    expect(
      screen.getByRole('region', { name: 'Workflow checklist' }).getAttribute('data-appearance')
    ).toBe('floating')
    expect(
      screen.getByRole('region', { name: 'Environment variables' }).getAttribute('data-appearance')
    ).toBe('floating')
    expect(
      screen.getByRole('region', { name: 'Variable inspector' }).getAttribute('data-appearance')
    ).toBe('floating')
  })
})

function ControlledNumberHost() {
  const [vals, setVals] = useState<Record<string, unknown>>({})
  return (
    <WorkflowRunPanel
      inputFields={[
        {
          name: 'threshold',
          label: 'Threshold',
          type: 'number',
          required: true
        }
      ]}
      inputValues={vals}
      onInputValuesChange={setVals}
      onRun={vi.fn()}
    />
  )
}
