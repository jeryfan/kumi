// Component interaction, keyboard, accessibility, RTL, and headless tests for @jeryfan/kumi/workflow.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  Workflow,
  WorkflowRunPanel,
  createWorkflowController,
  createWorkflowRegistry,
  type WorkflowEdge,
  type WorkflowNode,
  type WorkflowRunFileValue
} from './index.js'

afterEach(cleanup)

const DEMO_NODES: readonly WorkflowNode[] = [
  {
    id: 'n1',
    type: 'trigger',
    title: 'User Trigger',
    subtitle: 'Entry',
    position: { x: 60, y: 100 },
    tone: 'accent',
    inputs: [],
    outputs: [{ id: 'out', label: 'Payload' }],
    data: { note: 'Start payload' }
  },
  {
    id: 'n2',
    type: 'router',
    title: 'Intent Router',
    subtitle: 'Branch',
    position: { x: 400, y: 100 },
    tone: 'warning',
    status: 'running',
    durationMs: 128,
    inputs: [{ id: 'in', label: 'Input' }],
    outputs: [
      { id: 'true', label: 'Match' },
      { id: 'false', label: 'Fallback' }
    ],
    data: { rule: 'score > 0.8' }
  }
]

const DEMO_EDGES: readonly WorkflowEdge[] = [
  {
    id: 'e1',
    source: 'n1',
    sourcePort: 'out',
    target: 'n2',
    targetPort: 'in',
    label: 'Query',
    animated: true
  }
]

describe('<Workflow />', () => {
  it('renders standalone without KumiProvider with data-kumi-scope, nodes, edges, controls, and minimap', () => {
    const { container } = render(
      <Workflow
        defaultNodes={DEMO_NODES}
        defaultEdges={DEMO_EDGES}
        fitViewOnMount={false}
        renderNode={({ node }) => <div data-testid={`body-${node.id}`}>{node.title} body</div>}
      />
    )

    const root = container.querySelector('[data-slot="root"]')
    expect(root).not.toBeNull()
    expect(root?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(screen.getByText('User Trigger')).toBeTruthy()
    expect(screen.getByText('Intent Router')).toBeTruthy()
    expect(screen.getByTestId('body-n1')).toBeTruthy()
    expect(screen.getByText('128ms')).toBeTruthy()
    expect(container.querySelectorAll('[data-slot="edge-path"]')).toHaveLength(1)
    expect(container.querySelector('[data-slot="controls"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="minimap"]')).not.toBeNull()
  })

  it('supports unstyled mode, custom classNames, ref forwarding, and custom labels', () => {
    const refObj: { current: HTMLDivElement | null } = { current: null }
    const { container } = render(
      <Workflow
        ref={refObj}
        defaultNodes={DEMO_NODES}
        defaultEdges={DEMO_EDGES}
        fitViewOnMount={false}
        unstyled
        classNames={{
          root: 'custom-root',
          node: 'custom-node',
          controls: 'custom-controls'
        }}
        labels={{ canvasRegion: 'My Flow', fitView: 'Center Graph' }}
      />
    )

    expect(refObj.current).toBeInstanceOf(HTMLDivElement)
    expect(refObj.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(refObj.current?.classList.contains('kumi-canvas')).toBe(false)
    expect(refObj.current?.classList.contains('custom-root')).toBe(true)
    expect(container.querySelectorAll('.custom-node')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Center Graph' })).toBeTruthy()
  })

  it('supports keyboard shortcuts: select all, nudge, duplicate, undo/redo, mode switch, delete, and Escape', () => {
    const controller = createWorkflowController({
      initialNodes: DEMO_NODES,
      initialEdges: DEMO_EDGES
    })

    const { container } = render(<Workflow controller={controller} fitViewOnMount={false} />)
    const root = container.querySelector('[data-slot="root"]') as HTMLElement

    // Switch mode H / V
    fireEvent.keyDown(root, { key: 'h' })
    expect(container.querySelector('[data-slot="viewport"]')?.getAttribute('data-mode')).toBe(
      'hand'
    )
    fireEvent.keyDown(root, { key: 'v' })
    expect(container.querySelector('[data-slot="viewport"]')?.getAttribute('data-mode')).toBe(
      'select'
    )

    // Select all -> nudge -> undo -> redo
    fireEvent.keyDown(root, { key: 'a', ctrlKey: true })
    expect(controller.getSnapshot().selectedNodeIds).toEqual(['n1', 'n2'])

    fireEvent.keyDown(root, { key: 'ArrowRight', shiftKey: true })
    expect(controller.getSnapshot().nodes[0]?.position.x).toBe(76)

    fireEvent.keyDown(root, { key: 'z', ctrlKey: true })
    expect(controller.getSnapshot().nodes[0]?.position.x).toBe(60)

    fireEvent.keyDown(root, { key: 'z', ctrlKey: true, shiftKey: true })
    expect(controller.getSnapshot().nodes[0]?.position.x).toBe(76)

    // Duplicate selection
    fireEvent.keyDown(root, { key: 'd', ctrlKey: true })
    expect(controller.getSnapshot().nodes).toHaveLength(4)

    // Delete duplicated selection
    fireEvent.keyDown(root, { key: 'Delete' })
    expect(controller.getSnapshot().nodes).toHaveLength(2)

    // Escape clears selection
    act(() => {
      controller.selectNodes(['n1'])
    })
    fireEvent.keyDown(root, { key: 'Escape' })
    expect(controller.getSnapshot().selectedNodeIds).toEqual([])
  })

  it('supports toggling collapse, deleting selected edge via midpoint button, and auto-layout from dock', () => {
    const registry = createWorkflowRegistry().register({
      type: 'llm',
      label: 'LLM Node',
      inputs: [{ id: 'in' }],
      outputs: [{ id: 'out' }]
    })
    const controller = createWorkflowController({
      initialNodes: DEMO_NODES,
      initialEdges: DEMO_EDGES,
      registry
    })

    const { container } = render(
      <Workflow controller={controller} registry={registry} fitViewOnMount={false} />
    )

    // Collapse first node
    const collapseButtons = screen.getAllByRole('button', {
      name: 'Collapse node'
    })
    expect(collapseButtons.length).toBeGreaterThan(0)
    fireEvent.click(collapseButtons[0] as HTMLElement)
    expect(controller.getSnapshot().nodes[0]?.collapsed).toBe(true)

    // Select edge -> midpoint delete button appears and removes edge
    act(() => {
      controller.selectEdges(['e1'])
    })
    const deleteEdgeBtn = screen.getByRole('button', {
      name: 'Remove connection'
    })
    fireEvent.click(deleteEdgeBtn)
    expect(controller.getSnapshot().edges).toHaveLength(0)

    // Auto layout button works cleanly
    const layoutBtn = screen.getByRole('button', { name: 'Auto layout' })
    fireEvent.click(layoutBtn)
    expect(controller.getSnapshot().nodes).toHaveLength(2)

    // Toggle minimap off/on
    const minimapToggle = screen.getByRole('button', {
      name: 'Toggle minimap'
    })
    fireEvent.click(minimapToggle)
    expect(container.querySelector('[data-slot="minimap"]')).toBeNull()
    fireEvent.click(minimapToggle)
    expect(container.querySelector('[data-slot="minimap"]')).not.toBeNull()
  })

  it('preserves dir="ltr" on world stage while reflecting RTL on root chrome and suppresses keyboard shortcuts inside inputs', () => {
    const onNodesChange = vi.fn()
    const { container } = render(
      <KumiProvider dir="rtl">
        <Workflow
          defaultNodes={DEMO_NODES}
          defaultEdges={DEMO_EDGES}
          fitViewOnMount={false}
          onNodesChange={onNodesChange}
          renderNode={({ node }) => <input aria-label={`edit-${node.id}`} defaultValue="abc" />}
        />
      </KumiProvider>
    )

    const root = container.querySelector('[data-slot="root"]') as HTMLElement
    const viewport = container.querySelector('[data-slot="viewport"]') as HTMLElement
    const world = container.querySelector('[data-slot="world"]') as HTMLElement
    expect(root.getAttribute('dir')).toBe('rtl')
    expect(viewport.getAttribute('dir')).toBe('ltr')
    expect(world.getAttribute('dir')).toBe('ltr')

    // Typing Delete inside an embedded node input must NOT delete nodes
    const input = screen.getByLabelText('edit-n1')
    fireEvent.keyDown(input, { key: 'Delete' })
    expect(container.querySelectorAll('[data-slot="node"]')).toHaveLength(2)
  })

  it('allows hosts to override Canvas root role and aria-roledescription via props and labels', () => {
    const { container } = render(
      <Workflow
        defaultNodes={DEMO_NODES}
        defaultEdges={DEMO_EDGES}
        fitViewOnMount={false}
        role="application"
        labels={{ canvasRoleDescription: 'custom flow board' }}
      />
    )
    const root = container.querySelector('[data-slot="root"]')
    expect(root?.getAttribute('role')).toBe('application')
    expect(root?.getAttribute('aria-roledescription')).toBe('custom flow board')
  })

  it('does not infinite-loop in controlled declarative mode on add, collapse, or drag', () => {
    const onNodesChangeSpy = vi.fn()
    function ControlledHarness() {
      const [nodes, setNodes] = useState<readonly WorkflowNode[]>(DEMO_NODES)
      return (
        <Workflow
          nodes={nodes}
          defaultEdges={DEMO_EDGES}
          fitViewOnMount={false}
          nodeCatalog={[
            {
              type: 'step',
              label: 'Step Node',
              inputs: [{ id: 'in' }],
              outputs: [{ id: 'out' }]
            }
          ]}
          onNodesChange={(next) => {
            onNodesChangeSpy(next)
            setNodes(next)
          }}
        />
      )
    }

    const { container } = render(<ControlledHarness />)
    expect(onNodesChangeSpy).toHaveBeenCalledTimes(0)

    // Collapse first node in controlled mode -> exactly 1 state update, zero render loop
    const collapseButtons = screen.getAllByRole('button', {
      name: 'Collapse node'
    })
    fireEvent.click(collapseButtons[0] as HTMLElement)
    expect(onNodesChangeSpy).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-node-id="n1"]')?.hasAttribute('data-collapsed')).toBe(
      true
    )

    // Drag second node -> commits cleanly without feedback loop
    const node2 = container.querySelector('[data-node-id="n2"]') as HTMLElement
    const viewport = container.querySelector('[data-slot="viewport"]') as HTMLElement
    fireEvent.pointerDown(node2, {
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 100
    })
    fireEvent.pointerMove(viewport, {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 140,
      clientY: 120
    })
    fireEvent.pointerUp(viewport, { pointerId: 1, clientX: 140, clientY: 120 })
    expect(onNodesChangeSpy.mock.calls.length).toBeLessThan(5)
    expect(node2.style.transform).toContain('440px')

    // Add (duplicate) node in controlled mode -> exactly 1 more emission, zero loop
    const callsBeforeAdd = onNodesChangeSpy.mock.calls.length
    const root = container.querySelector('[data-slot="root"]') as HTMLElement
    fireEvent.keyDown(root, { key: 'd', ctrlKey: true })
    expect(onNodesChangeSpy.mock.calls.length).toBe(callsBeforeAdd + 1)
    expect(container.querySelectorAll('[data-slot="node"]')).toHaveLength(3)
  })

  it('does not clear selection or start dragging when clicking an input or SVG inside a node card', () => {
    const controller = createWorkflowController({
      initialNodes: DEMO_NODES,
      initialEdges: DEMO_EDGES
    })
    const { container } = render(
      <Workflow
        controller={controller}
        fitViewOnMount={false}
        renderNode={({ node }) => (
          <div>
            <input aria-label={`field-${node.id}`} defaultValue="hello" />
            <button type="button" aria-label={`action-${node.id}`}>
              <svg data-testid={`icon-${node.id}`} width="12" height="12" viewBox="0 0 12 12">
                <circle cx="6" cy="6" r="5" />
              </svg>
            </button>
          </div>
        )}
      />
    )

    const input = screen.getByLabelText('field-n1')
    const viewport = container.querySelector('[data-slot="viewport"]') as HTMLElement

    // PointerDown on embedded input selects the node and does NOT bubble to viewport clearSelection or drag
    fireEvent.pointerDown(input, {
      button: 0,
      pointerId: 2,
      clientX: 50,
      clientY: 50
    })
    expect(controller.getSnapshot().selectedNodeIds).toEqual(['n1'])
    fireEvent.pointerMove(viewport, {
      pointerId: 2,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 120,
      clientY: 90
    })
    expect(controller.getSnapshot().nodes[0]?.position).toEqual({
      x: 60,
      y: 100
    })

    // PointerDown on an SVG child inside a button must NOT start dragging or clear selection
    const svgIcon = screen.getByTestId('icon-n2')
    fireEvent.pointerDown(svgIcon, {
      button: 0,
      pointerId: 3,
      clientX: 50,
      clientY: 50
    })
    expect(controller.getSnapshot().selectedNodeIds).toEqual(['n2'])
    fireEvent.pointerMove(viewport, {
      pointerId: 3,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 150,
      clientY: 150
    })
    expect(controller.getSnapshot().nodes[1]?.position).toEqual({
      x: 400,
      y: 100
    })
  })

  it('does not leak ArrowDown, Space, or Escape from an open menu into canvas shortcuts', () => {
    const controller = createWorkflowController({
      initialNodes: DEMO_NODES,
      initialEdges: DEMO_EDGES
    })
    act(() => {
      controller.selectNodes(['n1'])
    })

    const { container } = render(
      <Workflow
        controller={controller}
        fitViewOnMount={false}
        topStartOverlay={
          <div role="menu" aria-label="Sample menu">
            <button type="button" role="menuitem">
              Menu Action
            </button>
          </div>
        }
      />
    )

    const menuItem = screen.getByRole('menuitem', { name: 'Menu Action' })
    const viewport = container.querySelector('[data-slot="viewport"]') as HTMLElement

    fireEvent.keyDown(menuItem, { key: 'ArrowDown' })
    expect(controller.getSnapshot().nodes[0]?.position).toEqual({
      x: 60,
      y: 100
    })

    fireEvent.keyDown(menuItem, { code: 'Space', key: ' ' })
    expect(viewport.getAttribute('data-mode')).toBe('select')

    fireEvent.keyDown(menuItem, { key: 'Escape' })
    expect(controller.getSnapshot().selectedNodeIds).toEqual(['n1'])
  })

  it('complies with ARIA 1.2: root uses role="region" and nodes omit invalid aria-selected', () => {
    const { container } = render(
      <Workflow defaultNodes={DEMO_NODES} defaultEdges={DEMO_EDGES} fitViewOnMount={false} />
    )

    const root = container.querySelector('[data-slot="root"]')
    expect(root?.getAttribute('role')).toBe('region')
    expect(root?.getAttribute('aria-roledescription')).toBe('interactive workflow canvas')

    const nodes = container.querySelectorAll('[data-slot="node"]')
    expect(nodes).toHaveLength(2)
    for (const nodeEl of nodes) {
      expect(nodeEl.getAttribute('role')).toBe('group')
      expect(nodeEl.getAttribute('aria-roledescription')).toBe('node')
      expect(nodeEl.hasAttribute('aria-selected')).toBe(false)
    }
  })

  it('does not start a wire on port right-click', () => {
    const { container } = render(
      <Workflow defaultNodes={DEMO_NODES} defaultEdges={DEMO_EDGES} fitViewOnMount={false} />
    )

    const outPort = container.querySelector('[data-port-key="n1:output:out"]') as HTMLElement
    const viewport = container.querySelector('[data-slot="viewport"]') as HTMLElement
    expect(outPort).not.toBeNull()

    fireEvent.pointerDown(outPort, {
      button: 2,
      pointerId: 4,
      clientX: 80,
      clientY: 120
    })
    expect(viewport.hasAttribute('data-wiring')).toBe(false)
    expect(container.querySelector('.kumi-canvas-draft-wire')).toBeNull()
  })

  it('supports Cmd/Ctrl+C and Cmd/Ctrl+V clipboard copy/paste preserving edges and atomic undo', () => {
    const controller = createWorkflowController({
      initialNodes: DEMO_NODES,
      initialEdges: DEMO_EDGES
    })
    const { container } = render(<Workflow controller={controller} fitViewOnMount={false} />)
    const root = container.querySelector('[data-slot="root"]') as HTMLElement

    fireEvent.keyDown(root, { key: 'a', ctrlKey: true })
    fireEvent.keyDown(root, { key: 'c', ctrlKey: true })
    fireEvent.keyDown(root, { key: 'v', ctrlKey: true })

    expect(controller.getSnapshot().nodes).toHaveLength(4)
    expect(controller.getSnapshot().edges).toHaveLength(2)

    // Single undo reverts all pasted nodes and edges cleanly.
    fireEvent.keyDown(root, { key: 'z', ctrlKey: true })
    expect(controller.getSnapshot().nodes).toHaveLength(2)
    expect(controller.getSnapshot().edges).toHaveLength(1)
  })

  it('snaps zoom buttons and +/- keyboard shortcuts to clean preset stops', () => {
    const controller = createWorkflowController({
      initialNodes: DEMO_NODES,
      initialEdges: DEMO_EDGES,
      initialViewport: { x: 0, y: 0, zoom: 1 }
    })
    const { container } = render(<Workflow controller={controller} fitViewOnMount={false} />)
    const root = container.querySelector('[data-slot="root"]') as HTMLElement

    fireEvent.keyDown(root, { key: '+' })
    expect(controller.getSnapshot().viewport.zoom).toBe(1.25)

    fireEvent.keyDown(root, { key: '+' })
    expect(controller.getSnapshot().viewport.zoom).toBe(1.5)

    fireEvent.keyDown(root, { key: '-' })
    expect(controller.getSnapshot().viewport.zoom).toBe(1.25)

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(controller.getSnapshot().viewport.zoom).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(controller.getSnapshot().viewport.zoom).toBe(0.75)
  })

  it('opens anchored node picker or invokes onDropConnectNew when dropping a wire on empty canvas pane', () => {
    const onDropConnectNew = vi.fn()
    const controller = createWorkflowController({
      initialNodes: DEMO_NODES,
      initialEdges: []
    })
    const { container, rerender } = render(
      <Workflow
        controller={controller}
        fitViewOnMount={false}
        onDropConnectNew={onDropConnectNew}
        nodeCatalog={[
          {
            type: 'llm',
            label: 'LLM Step',
            category: 'AI',
            inputs: [{ id: 'in' }],
            outputs: [{ id: 'out' }]
          }
        ]}
      />
    )

    const outPort = container.querySelector('[data-port-key="n1:output:out"]') as HTMLElement
    const viewport = container.querySelector('[data-slot="viewport"]') as HTMLElement

    // 1. With onDropConnectNew callback provided: fires callback with source metadata and drop coordinates.
    fireEvent.pointerDown(outPort, {
      button: 0,
      pointerId: 11,
      clientX: 100,
      clientY: 100
    })
    fireEvent.pointerMove(viewport, {
      pointerId: 11,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 280,
      clientY: 220
    })
    fireEvent.pointerUp(viewport, {
      button: 0,
      pointerId: 11,
      clientX: 280,
      clientY: 220
    })
    expect(onDropConnectNew).toHaveBeenCalledTimes(1)
    expect(onDropConnectNew.mock.calls[0]?.[0]).toMatchObject({
      fromNodeId: 'n1',
      fromPortId: 'out',
      fromKind: 'output'
    })

    // 2. Without onDropConnectNew: opens anchored wire-drop-picker and connects newly chosen node.
    rerender(
      <Workflow
        controller={controller}
        fitViewOnMount={false}
        nodeCatalog={[
          {
            type: 'llm',
            label: 'LLM Step',
            category: 'AI',
            inputs: [{ id: 'in' }],
            outputs: [{ id: 'out' }]
          }
        ]}
      />
    )
    fireEvent.pointerDown(outPort, {
      button: 0,
      pointerId: 12,
      clientX: 100,
      clientY: 100
    })
    fireEvent.pointerMove(viewport, {
      pointerId: 12,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 300,
      clientY: 240
    })
    fireEvent.pointerUp(viewport, {
      button: 0,
      pointerId: 12,
      clientX: 300,
      clientY: 240
    })

    const option = screen.getByRole('option', { name: /LLM Step/i })
    fireEvent.click(option)
    expect(controller.getSnapshot().nodes).toHaveLength(3)
    expect(controller.getSnapshot().edges).toHaveLength(1)
    expect(controller.getSnapshot().edges[0]?.source).toBe('n1')
  })

  it('renders sub-graph container frames with child count, add-child button, and fail-branch warning arrow markers', () => {
    const onAddChildNode = vi.fn()
    const nodesWithContainer: readonly WorkflowNode[] = [
      {
        id: 'iter-1',
        type: 'iteration',
        variant: 'container',
        title: 'Batch Iteration',
        position: { x: 40, y: 40 },
        width: 520,
        height: 300,
        inputs: [{ id: 'in' }],
        outputs: [{ id: 'out' }, { id: 'fail-branch', label: 'Fail' }],
        data: {}
      },
      {
        id: 'child-1',
        type: 'llm',
        parentId: 'iter-1',
        title: 'Inner LLM',
        position: { x: 80, y: 120 },
        inputs: [{ id: 'in' }],
        outputs: [{ id: 'out' }],
        data: {}
      },
      {
        id: 'fallback-1',
        type: 'output',
        title: 'Fallback Handler',
        position: { x: 640, y: 200 },
        inputs: [{ id: 'in' }],
        outputs: [],
        data: {}
      }
    ]
    const edgesWithFail: readonly WorkflowEdge[] = [
      {
        id: 'e-fail',
        source: 'iter-1',
        sourcePort: 'fail-branch',
        target: 'fallback-1',
        targetPort: 'in'
      }
    ]

    const { container } = render(
      <Workflow
        defaultNodes={nodesWithContainer}
        defaultEdges={edgesWithFail}
        onAddChildNode={onAddChildNode}
        fitViewOnMount={false}
      />
    )

    // Container renders before its children in DOM order with child count badge.
    const renderedNodes = Array.from(container.querySelectorAll('[data-slot="node"]'))
    expect(renderedNodes[0]?.getAttribute('data-variant')).toBe('container')
    expect(renderedNodes[0]?.getAttribute('data-node-id')).toBe('iter-1')
    expect(screen.getByText('1 node')).toBeTruthy()

    // Clicking the internal + button invokes onAddChildNode with the container node.
    fireEvent.click(screen.getByRole('button', { name: 'Add child node: Batch Iteration' }))
    expect(onAddChildNode).toHaveBeenCalledTimes(1)
    expect(onAddChildNode.mock.calls[0]?.[0]?.id).toBe('iter-1')

    // Fail-branch edge references the warning SVG arrow marker instead of idle grey.
    const edgePath = container.querySelector('[data-slot="edge-path"]')
    expect(edgePath?.getAttribute('marker-end')).toContain('arrow-warning')
  })

  it('splits containers-layer beneath edges-layer and nodes-layer, hides collapsed container descendants & edges, and supports drag-to-reparent and Shift-drag detach', () => {
    const controller = createWorkflowController({
      initialNodes: [
        {
          id: 'iter-1',
          type: 'iteration',
          variant: 'container',
          title: 'Batch Loop',
          position: { x: 300, y: 80 },
          width: 460,
          height: 280,
          inputs: [{ id: 'in' }],
          outputs: [{ id: 'out' }],
          data: {}
        },
        {
          id: 'child-a',
          type: 'llm',
          parentId: 'iter-1',
          title: 'Inner A',
          position: { x: 340, y: 150 },
          width: 180,
          height: 90,
          inputs: [{ id: 'in' }],
          outputs: [{ id: 'out' }],
          data: {}
        },
        {
          id: 'child-b',
          type: 'code',
          parentId: 'iter-1',
          title: 'Inner B',
          position: { x: 540, y: 150 },
          width: 180,
          height: 90,
          inputs: [{ id: 'in' }],
          outputs: [{ id: 'out' }],
          data: {}
        },
        {
          id: 'free-node',
          type: 'llm',
          title: 'Free Node',
          position: { x: 40, y: 150 },
          width: 180,
          height: 90,
          inputs: [{ id: 'in' }],
          outputs: [{ id: 'out' }],
          data: {}
        }
      ],
      initialEdges: [
        {
          id: 'e-in',
          source: 'free-node',
          sourcePort: 'out',
          target: 'iter-1',
          targetPort: 'in'
        },
        {
          id: 'e-sub',
          source: 'child-a',
          sourcePort: 'out',
          target: 'child-b',
          targetPort: 'in'
        }
      ],
      initialViewport: { x: 0, y: 0, zoom: 1 }
    })

    const { container } = render(<Workflow controller={controller} fitViewOnMount={false} />)
    const world = container.querySelector('[data-slot="world"]') as HTMLElement
    const worldChildren = Array.from(world.children).map((el) => el.getAttribute('data-slot'))
    const containersIdx = worldChildren.indexOf('containers-layer')
    const edgesIdx = worldChildren.indexOf('edges-layer')
    const nodesIdx = worldChildren.indexOf('nodes-layer')
    expect(containersIdx).toBeGreaterThanOrEqual(0)
    expect(edgesIdx).toBeGreaterThan(containersIdx)
    expect(nodesIdx).toBeGreaterThan(edgesIdx)

    // Container renders inside containers-layer; child & free nodes render inside nodes-layer.
    expect(
      container.querySelector('[data-slot="containers-layer"] [data-node-id="iter-1"]')
    ).not.toBeNull()
    expect(
      container.querySelector('[data-slot="nodes-layer"] [data-node-id="child-a"]')
    ).not.toBeNull()
    expect(container.querySelectorAll('[data-slot="edge-path"]')).toHaveLength(2)

    // Collapsing container hides all descendants and their edges while keeping child-count summary pill visible.
    act(() => {
      controller.toggleNodeCollapse('iter-1', true)
    })
    expect(container.querySelector('[data-node-id="child-a"]')).toBeNull()
    expect(container.querySelector('[data-node-id="child-b"]')).toBeNull()
    expect(container.querySelectorAll('[data-slot="edge-path"]')).toHaveLength(1)
    const countPill = container.querySelector('[data-slot="container-count"]')
    expect(countPill?.hasAttribute('data-collapsed')).toBe(true)
    expect(countPill?.textContent).toContain('2 nodes')

    // Expanding container restores children and internal edge cleanly.
    act(() => {
      controller.toggleNodeCollapse('iter-1', false)
    })
    expect(container.querySelector('[data-node-id="child-a"]')).not.toBeNull()
    expect(container.querySelectorAll('[data-slot="edge-path"]')).toHaveLength(2)

    // Dragging free-node into expanded iter-1 marks drop-target="true" and reparents atomically on pointerUp.
    const freeNodeEl = container.querySelector('[data-node-id="free-node"]') as HTMLElement
    const viewport = container.querySelector('[data-slot="viewport"]') as HTMLElement
    fireEvent.pointerDown(freeNodeEl, {
      button: 0,
      pointerId: 21,
      clientX: 100,
      clientY: 180
    })
    fireEvent.pointerMove(viewport, {
      pointerId: 21,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 460,
      clientY: 220
    })
    const containerEl = container.querySelector('[data-node-id="iter-1"]') as HTMLElement
    expect(containerEl.getAttribute('data-drop-target')).toBe('true')
    fireEvent.pointerUp(viewport, {
      button: 0,
      pointerId: 21,
      clientX: 460,
      clientY: 220
    })
    expect(containerEl.hasAttribute('data-drop-target')).toBe(false)
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'free-node')?.parentId).toBe(
      'iter-1'
    )

    // Shift-dragging a child outside its parent container bounds detaches without stretching parent.
    const widthBeforeDetach = controller.getSnapshot().nodes.find((n) => n.id === 'iter-1')?.width
    const childBEl = container.querySelector('[data-node-id="child-b"]') as HTMLElement
    fireEvent.pointerDown(childBEl, {
      button: 0,
      pointerId: 22,
      clientX: 600,
      clientY: 180
    })
    fireEvent.pointerMove(viewport, {
      pointerId: 22,
      pointerType: 'mouse',
      buttons: 1,
      shiftKey: true,
      clientX: 1200,
      clientY: 600
    })
    fireEvent.pointerUp(viewport, {
      button: 0,
      pointerId: 22,
      shiftKey: true,
      clientX: 1200,
      clientY: 600
    })
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'child-b')?.parentId).toBeUndefined()
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'iter-1')?.width).toBe(
      widthBeforeDetach
    )
  })

  it('opens independent single node pickers from both empty-stage and header Add Child triggers on Iteration containers, creates children with parentId, and auto-expands container bounds while nudging downstream siblings', () => {
    const controller = createWorkflowController({
      initialNodes: [
        {
          id: 'iter-empty',
          type: 'iteration',
          variant: 'container',
          title: 'Batch Iteration',
          position: { x: 80, y: 80 },
          width: 360,
          height: 210,
          inputs: [{ id: 'in' }],
          outputs: [{ id: 'out' }],
          data: {}
        },
        {
          id: 'downstream',
          type: 'end',
          title: 'Downstream End',
          position: { x: 500, y: 120 },
          width: 240,
          inputs: [{ id: 'in' }],
          outputs: [],
          data: {}
        }
      ],
      initialEdges: [
        {
          id: 'e-iter-end',
          source: 'iter-empty',
          sourcePort: 'out',
          target: 'downstream',
          targetPort: 'in'
        }
      ],
      initialViewport: { x: 0, y: 0, zoom: 1 }
    })

    const { container } = render(
      <Workflow
        controller={controller}
        fitViewOnMount={false}
        nodeCatalog={[
          {
            type: 'code',
            label: 'Code Transform',
            category: 'Transform',
            inputs: [{ id: 'in' }],
            outputs: [{ id: 'out' }]
          },
          {
            type: 'http',
            label: 'HTTP Request',
            category: 'I/O',
            inputs: [{ id: 'in' }],
            outputs: [{ id: 'out' }]
          },
          {
            type: 'iteration',
            variant: 'container',
            label: 'Nested Iteration',
            category: 'Logic',
            inputs: [{ id: 'in' }],
            outputs: [{ id: 'out' }]
          }
        ]}
      />
    )

    // 1. Clicking empty-stage Add Child opens exactly one picker popover (never duplicating or auto-dismissing with header trigger).
    const emptyAddBtn = container.querySelector(
      '[data-node-id="iter-empty"] [data-child-picker-source="empty"]'
    )
    expect(emptyAddBtn).not.toBeNull()
    fireEvent.pointerDown(emptyAddBtn as HTMLElement, { button: 0, pointerId: 31 })
    fireEvent.click(emptyAddBtn as HTMLElement)

    const pickersAfterEmptyClick = document.body.querySelectorAll('.kumi-canvas-node-picker')
    expect(pickersAfterEmptyClick).toHaveLength(1)

    // Container catalog items are excluded from childCatalog; picking Code Transform adds child with parentId === 'iter-empty'.
    expect(screen.queryByRole('option', { name: /Nested Iteration/i })).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: /Code Transform/i }))

    const snapAfterFirst = controller.getSnapshot()
    const firstChildren = snapAfterFirst.nodes.filter((n) => n.parentId === 'iter-empty')
    expect(firstChildren).toHaveLength(1)
    expect(firstChildren[0]?.type).toBe('code')
    const iterAfterFirst = snapAfterFirst.nodes.find((n) => n.id === 'iter-empty')
    expect((iterAfterFirst?.height ?? 0) > 210).toBe(true)

    // 2. Collapse container, then click header compact '+' trigger -> opens single picker, auto-expands container, adds second child non-overlapping, and nudges downstream sibling clear of the expanded right border.
    act(() => {
      controller.toggleNodeCollapse('iter-empty', true)
    })
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'iter-empty')?.collapsed).toBe(true)

    const headerAddBtn = container.querySelector(
      '[data-node-id="iter-empty"] [data-child-picker-source="header"]'
    )
    expect(headerAddBtn).not.toBeNull()
    fireEvent.pointerDown(headerAddBtn as HTMLElement, { button: 0, pointerId: 32 })
    fireEvent.click(headerAddBtn as HTMLElement)
    expect(document.body.querySelectorAll('.kumi-canvas-node-picker')).toHaveLength(1)

    fireEvent.click(screen.getByRole('option', { name: /HTTP Request/i }))

    const snapAfterSecond = controller.getSnapshot()
    const iterAfterSecond = snapAfterSecond.nodes.find((n) => n.id === 'iter-empty')
    const downstreamAfterSecond = snapAfterSecond.nodes.find((n) => n.id === 'downstream')
    expect(iterAfterSecond?.collapsed).toBe(false)
    const secondChildren = snapAfterSecond.nodes.filter((n) => n.parentId === 'iter-empty')
    expect(secondChildren).toHaveLength(2)
    expect(secondChildren[1]?.type).toBe('http')
    expect(secondChildren[1]?.position.x).toBeGreaterThan(secondChildren[0]?.position.x ?? 0)
    expect((iterAfterSecond?.width ?? 0) > 360).toBe(true)
    expect(downstreamAfterSecond?.position.x ?? 0).toBeGreaterThanOrEqual(
      (iterAfterSecond?.position.x ?? 0) + (iterAfterSecond?.width ?? 0) + 48
    )
  })

  it('exposes only clean Workflow* public symbols without retracted atomic controls, legacy Canvas aliases, collaboration, or LLM editors', async () => {
    const publicExports = Object.keys(await import('./index.js'))
    expect(publicExports).toContain('Workflow')
    expect(publicExports).toContain('createWorkflowController')
    expect(publicExports).toContain('validateWorkflowConnection')
    expect(publicExports).toContain('createWorkflowRegistry')
    expect(publicExports).toContain('DEFAULT_WORKFLOW_LABELS')
    expect(publicExports).toContain('WorkflowNodeDrawer')
    expect(publicExports).toContain('WorkflowVariableSelect')
    expect(publicExports).toContain('WorkflowInputFieldEditor')
    expect(publicExports).toContain('WorkflowRunPanel')

    const forbidden = [
      'WorkflowOptionSelect',
      'WorkflowParameterSlider',
      'WorkflowSection',
      'WorkflowSegmentedControl',
      'WorkflowToggleRow',
      'WorkflowCanvas',
      'WorkflowModelPicker',
      'WorkflowPromptEditor',
      'createCanvasController',
      'createCanvasRegistry',
      'validateCanvasConnection',
      'DEFAULT_CANVAS_LABELS',
      'createBroadcastChannelTransport',
      'createCanvasCollaboration',
      'createWorkflowCollaboration',
      'pickCollaboratorColor'
    ]
    for (const sym of forbidden) {
      expect(publicExports).not.toContain(sym)
    }
  })

  it('reverts controlled graph when host rejects node deletion or move instead of diverging permanently', () => {
    const onNodesChange = vi.fn()
    const { container } = render(
      <Workflow
        nodes={DEMO_NODES}
        edges={DEMO_EDGES}
        fitViewOnMount={false}
        onNodesChange={onNodesChange}
      />
    )

    // Select n1 and attempt Delete -> host ignores onNodesChange -> graph stays aligned with prop
    const node1 = container.querySelector('[data-node-id="n1"]')
    const root = container.querySelector('[data-slot="root"]')
    if (!(node1 instanceof HTMLElement) || !(root instanceof HTMLElement)) {
      throw new Error('Expected node1 and workflow root')
    }
    fireEvent.pointerDown(node1, { button: 0, pointerId: 1, clientX: 80, clientY: 120 })
    fireEvent.pointerUp(node1, { button: 0, pointerId: 1, clientX: 80, clientY: 120 })
    fireEvent.keyDown(root, { key: 'Delete' })

    expect(onNodesChange).toHaveBeenCalledTimes(1)
    expect(container.querySelectorAll('[data-slot="node"]')).toHaveLength(2)
    expect(container.querySelector('[data-node-id="n1"]')).not.toBeNull()

    // Attempt dragging n2 -> host rejects -> n2 stays at controlled position (400, 100)
    const node2 = container.querySelector('[data-node-id="n2"]')
    const viewport = container.querySelector('[data-slot="viewport"]')
    if (!(node2 instanceof HTMLElement) || !(viewport instanceof HTMLElement)) {
      throw new Error('Expected node2 and viewport')
    }
    fireEvent.pointerDown(node2, { button: 0, pointerId: 2, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(viewport, {
      pointerId: 2,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 180,
      clientY: 150
    })
    fireEvent.pointerUp(viewport, { pointerId: 2, clientX: 180, clientY: 150 })

    expect(onNodesChange.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(container.querySelector('[data-node-id="n2"]')?.getAttribute('style')).toContain('400px')
  })

  it('notifies onSelectionChange with pruned IDs when controlled props remove a selected node', () => {
    const onSelectionChange = vi.fn()
    const { container, rerender } = render(
      <Workflow
        nodes={DEMO_NODES}
        edges={DEMO_EDGES}
        fitViewOnMount={false}
        onSelectionChange={onSelectionChange}
      />
    )

    // Select n1
    const node1 = container.querySelector('[data-node-id="n1"]')
    if (!(node1 instanceof HTMLElement)) {
      throw new Error('Expected node1')
    }
    fireEvent.pointerDown(node1, { button: 0, pointerId: 1, clientX: 80, clientY: 120 })
    fireEvent.pointerUp(node1, { button: 0, pointerId: 1, clientX: 80, clientY: 120 })
    expect(onSelectionChange).toHaveBeenLastCalledWith({ nodeIds: ['n1'], edgeIds: [] })

    // Updating an unrelated node must NOT spuriously emit onSelectionChange
    onSelectionChange.mockClear()
    const updatedUnrelated = DEMO_NODES.map((n) =>
      n.id === 'n2' ? { ...n, title: 'Intent Router v2' } : n
    )
    rerender(
      <Workflow
        nodes={updatedUnrelated}
        edges={DEMO_EDGES}
        fitViewOnMount={false}
        onSelectionChange={onSelectionChange}
      />
    )
    expect(onSelectionChange).not.toHaveBeenCalled()

    // Removing the selected node n1 via controlled props MUST emit pruned selection
    rerender(
      <Workflow
        nodes={updatedUnrelated.filter((n) => n.id !== 'n1')}
        edges={[]}
        fitViewOnMount={false}
        onSelectionChange={onSelectionChange}
      />
    )
    expect(onSelectionChange).toHaveBeenCalledTimes(1)
    expect(onSelectionChange).toHaveBeenLastCalledWith({ nodeIds: [], edgeIds: [] })
  })

  it('WorkflowRunPanel preserves real File instances, supports async onUploadFile safely, and renders exception status', async () => {
    const onInputValuesChange = vi.fn()
    const rawFile = new File(['hello world'], 'brief.pdf', { type: 'application/pdf' })

    const { container, rerender } = render(
      <WorkflowRunPanel
        inputFields={[{ name: 'doc', label: 'Document', type: 'file', uploadMethod: 'local_file' }]}
        onInputValuesChange={onInputValuesChange}
      />
    )

    const nativeInput = container.querySelector('input[type="file"]')
    if (!(nativeInput instanceof HTMLInputElement)) {
      throw new Error('Expected native file input')
    }

    // Without onUploadFile: File object is preserved directly on WorkflowRunFileValue
    fireEvent.change(nativeInput, { target: { files: [rawFile] } })
    expect(onInputValuesChange).toHaveBeenCalledTimes(1)
    // Why: Vitest mock call arguments are typed as unknown[].
    const firstPayload = onInputValuesChange.mock.calls[0]?.[0] as Record<string, unknown>
    // Why: Narrow uploaded file field value to WorkflowRunFileValue for assertions.
    const directFileVal = firstPayload.doc as WorkflowRunFileValue
    expect(directFileVal.file).toBe(rawFile)
    expect(directFileVal.file instanceof File).toBe(true)

    // With async onUploadFile: merges returned metadata and preserves file if omitted
    const uploadedFile = new File(['v2'], 'contract.pdf', { type: 'application/pdf' })
    const onUploadFile = vi.fn(async (file: File) => ({
      id: 'srv-42',
      name: file.name,
      transferMethod: 'remote_url' as const,
      url: 'https://uploads.example.com/srv-42/contract.pdf'
    }))

    rerender(
      <WorkflowRunPanel
        inputFields={[{ name: 'doc', label: 'Document', type: 'file', uploadMethod: 'local_file' }]}
        onInputValuesChange={onInputValuesChange}
        onUploadFile={onUploadFile}
      />
    )

    fireEvent.change(nativeInput, { target: { files: [uploadedFile] } })
    await waitFor(() => {
      expect(onUploadFile).toHaveBeenCalledWith(
        uploadedFile,
        expect.objectContaining({ name: 'doc' })
      )
      expect(onInputValuesChange).toHaveBeenCalledTimes(2)
    })
    // Why: Vitest mock call arguments are typed as unknown[].
    const secondPayload = onInputValuesChange.mock.calls[1]?.[0] as Record<string, unknown>
    // Why: Narrow uploaded file field value to WorkflowRunFileValue for assertions.
    const hookFileVal = secondPayload.doc as WorkflowRunFileValue
    expect(hookFileVal).toMatchObject({
      id: 'srv-42',
      name: 'contract.pdf',
      transferMethod: 'remote_url',
      url: 'https://uploads.example.com/srv-42/contract.pdf'
    })
    expect(hookFileVal.file).toBe(uploadedFile)

    // Rejected onUploadFile surfaces inline validation error without unhandled rejection
    const failingUpload = vi.fn(async () => {
      throw new Error('Upload quota exceeded')
    })
    rerender(
      <WorkflowRunPanel
        inputFields={[{ name: 'doc', label: 'Document', type: 'file', uploadMethod: 'local_file' }]}
        onInputValuesChange={onInputValuesChange}
        onUploadFile={failingUpload}
      />
    )
    fireEvent.change(nativeInput, { target: { files: [uploadedFile] } })
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Upload quota exceeded')
    })

    // Exception status renders in header badge, Detail step count chips, and Tracing filters/default expansion
    rerender(
      <WorkflowRunPanel
        activeTab="detail"
        run={{
          id: 'run-exc-1',
          mode: 'workflow',
          status: 'exception',
          durationMs: 240,
          steps: [
            { id: 's1', nodeId: 'n1', title: 'Start', status: 'success', durationMs: 40 },
            {
              id: 's2',
              nodeId: 'n2',
              title: 'HTTP Fetch',
              status: 'exception',
              durationMs: 200,
              error: 'Timeout fell back to fail-branch'
            }
          ]
        }}
      />
    )
    expect(screen.getAllByText('Exception').length).toBeGreaterThanOrEqual(1)
    expect(
      container.querySelector('.kumi-wf-run-count-chip[data-status="exception"]')?.textContent
    ).toContain('1 exception')

    rerender(
      <WorkflowRunPanel
        activeTab="tracing"
        run={{
          id: 'run-exc-1',
          mode: 'workflow',
          status: 'exception',
          durationMs: 240,
          steps: [
            { id: 's1', nodeId: 'n1', title: 'Start', status: 'success', durationMs: 40 },
            {
              id: 's2',
              nodeId: 'n2',
              title: 'HTTP Fetch',
              status: 'exception',
              durationMs: 200,
              error: 'Timeout fell back to fail-branch'
            }
          ]
        }}
      />
    )
    // Exception step is auto-expanded by default and counted under the Failed trace filter
    const failedFilterBtn = screen.getByRole('button', { name: /Failed/i })
    expect(failedFilterBtn.textContent).toContain('1')
    fireEvent.click(failedFilterBtn)
    expect(screen.getByText('HTTP Fetch')).toBeTruthy()
    expect(screen.queryByText('Start')).toBeNull()
    expect(
      container
        .querySelector('[data-slot="step-card"][data-status="exception"]')
        ?.hasAttribute('data-open')
    ).toBe(true)
  })

  it('exposes interactive edges and node ports/resizers to keyboard navigation with Enter/Space and Delete/Backspace', () => {
    const onEdgesChange = vi.fn()
    const onNodesChange = vi.fn()
    const resizableNodes: readonly WorkflowNode[] = [
      ...DEMO_NODES,
      {
        id: 'n3',
        type: 'note',
        variant: 'note',
        title: 'Design Note',
        position: { x: 80, y: 320 },
        width: 240,
        height: 150,
        resizable: true,
        inputs: [],
        outputs: [],
        data: { text: 'Notes' }
      }
    ]
    const registry = createWorkflowRegistry().register({
      type: 'action',
      label: 'HTTP Action',
      inputs: [{ id: 'in', label: 'In' }],
      outputs: [{ id: 'out', label: 'Out' }]
    })

    const { container } = render(
      <Workflow
        defaultNodes={resizableNodes}
        defaultEdges={DEMO_EDGES}
        registry={registry}
        fitViewOnMount={false}
        onEdgesChange={onEdgesChange}
        onNodesChange={onNodesChange}
      />
    )

    // Interactive edges SVG is NOT aria-hidden; hit target is a focusable button with ARIA label.
    const edgesSvg = container.querySelector('[data-slot="edges-layer"]')
    expect(edgesSvg?.hasAttribute('aria-hidden')).toBe(false)

    const edgeHit = container.querySelector('[data-edge-id="e1"] .kumi-canvas-edge-hit')
    expect(edgeHit).not.toBeNull()
    if (!edgeHit) return
    expect(edgeHit.getAttribute('role')).toBe('button')
    expect(edgeHit.getAttribute('tabindex')).toBe('0')
    expect(edgeHit.getAttribute('aria-label')).toContain('User Trigger')
    expect(edgeHit.getAttribute('aria-label')).toContain('Intent Router')
    expect(edgeHit.getAttribute('aria-label')).toContain('Query')

    // Enter selects edge; Delete removes it.
    fireEvent.keyDown(edgeHit, { key: 'Enter' })
    expect(container.querySelector('[data-edge-id="e1"]')?.hasAttribute('data-selected')).toBe(true)
    fireEvent.keyDown(edgeHit, { key: 'Delete' })
    expect(container.querySelector('[data-edge-id="e1"]')).toBeNull()
    expect(onEdgesChange).toHaveBeenLastCalledWith([])

    // Port handles expose role=button, tabIndex=0, aria-label, and Enter/Space keyboard trigger.
    const outPort = container.querySelector<HTMLButtonElement>(
      '[data-node-id="n1"] [data-slot="port"][data-port-id="out"]'
    )
    expect(outPort).not.toBeNull()
    if (!outPort) return
    expect(outPort.getAttribute('role')).toBe('button')
    expect(outPort.getAttribute('tabindex')).toBe('0')
    expect(outPort.getAttribute('aria-label')).toBe('User Trigger output Payload')

    fireEvent.keyDown(outPort, { key: 'Enter' })
    expect(outPort.getAttribute('aria-expanded')).toBe('true')

    // Resizable node handle is keyboard focusable and resizes via Arrow keys.
    const resizer = container.querySelector<HTMLElement>(
      '[data-node-id="n3"] .kumi-canvas-node-resizer'
    )
    expect(resizer).not.toBeNull()
    if (!resizer) return
    expect(resizer.getAttribute('role')).toBe('button')
    expect(resizer.getAttribute('tabindex')).toBe('0')
    expect(resizer.getAttribute('aria-label')).toBe('Resize Design Note')

    fireEvent.keyDown(resizer, { key: 'ArrowRight' })
    const updatedNodes = onNodesChange.mock.calls.at(-1)?.[0] as readonly WorkflowNode[] // Why: vitest mock call args are typed as unknown[].
    expect(updatedNodes.find((n) => n.id === 'n3')?.width).toBe(256)
  })
})
