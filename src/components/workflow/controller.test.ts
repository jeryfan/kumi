// Unit tests for @jeryfan/kumi/workflow controller, connection validation, DAG auto-layout, transactions, and serialization.
import { describe, expect, it, vi } from 'vitest'
import { computeEdgeGeometry } from './geometry.js'
import {
  computeAutoLayoutPositions,
  createWorkflowController,
  createWorkflowRegistry,
  type WorkflowNode
} from './index.js'

const SAMPLE_NODES: readonly WorkflowNode[] = [
  {
    id: 'start',
    type: 'trigger',
    title: 'Start',
    position: { x: 40, y: 100 },
    inputs: [],
    outputs: [{ id: 'out', label: 'Query', dataType: 'text' }],
    data: { query: 'hello' }
  },
  {
    id: 'llm',
    type: 'llm',
    title: 'LLM Reasoner',
    position: { x: 380, y: 100 },
    inputs: [{ id: 'in', label: 'Prompt', dataType: 'text', maxConnections: 1 }],
    outputs: [{ id: 'out', label: 'Answer', dataType: 'text' }],
    data: { model: 'gpt-4.1' }
  },
  {
    id: 'end',
    type: 'output',
    title: 'Reply',
    position: { x: 720, y: 100 },
    inputs: [{ id: 'in', label: 'Result', dataType: 'text' }],
    outputs: [],
    data: {}
  }
]

describe('createWorkflowController', () => {
  it('supports adding, updating, moving, collapsing, duplicating, and Undo/Redo history', () => {
    const registry = createWorkflowRegistry().register({
      type: 'transform',
      label: 'Transform',
      tone: 'info',
      inputs: [{ id: 'in' }],
      outputs: [{ id: 'out' }],
      createData: () => ({ script: 'return input' })
    })

    const controller = createWorkflowController({
      initialNodes: SAMPLE_NODES,
      registry
    })

    const added = controller.addNode({ type: 'transform', position: { x: 200, y: 300 } })
    expect(controller.getSnapshot().nodes).toHaveLength(4)
    expect(added.title).toBe('Transform')
    expect(added.data).toEqual({ script: 'return input' })
    expect(controller.getSnapshot().canUndo).toBe(true)

    controller.toggleNodeCollapse(added.id)
    expect(controller.getSnapshot().nodes.find((n) => n.id === added.id)?.collapsed).toBe(true)

    const dupes = controller.duplicateSelection({ x: 40, y: 40 })
    expect(dupes).toHaveLength(1)
    expect(dupes[0]?.position).toEqual({ x: 240, y: 340 })

    expect(controller.undo()).toBe(true)
    expect(controller.getSnapshot().nodes).toHaveLength(4)
    expect(controller.redo()).toBe(true)
    expect(controller.getSnapshot().nodes).toHaveLength(5)
  })

  it('enforces self-loop, duplicate, dataType, maxConnections, and custom canConnect guards', () => {
    const canConnect = vi.fn(() => true)
    const controller = createWorkflowController({
      initialNodes: [
        ...SAMPLE_NODES,
        {
          id: 'num',
          type: 'metric',
          title: 'Metric',
          position: { x: 40, y: 260 },
          inputs: [],
          outputs: [{ id: 'out', dataType: 'number' }],
          data: {}
        }
      ],
      canConnect
    })

    // Self-loop blocked
    expect(
      controller.connect({ source: 'llm', sourcePort: 'out', target: 'llm', targetPort: 'in' })
    ).toBeNull()

    // DataType mismatch blocked (number -> text)
    expect(
      controller.connect({ source: 'num', sourcePort: 'out', target: 'llm', targetPort: 'in' })
    ).toBeNull()

    // Valid connection succeeds
    const edge1 = controller.connect({
      source: 'start',
      sourcePort: 'out',
      target: 'llm',
      targetPort: 'in'
    })
    expect(edge1).not.toBeNull()

    // Duplicate blocked
    expect(
      controller.connect({ source: 'start', sourcePort: 'out', target: 'llm', targetPort: 'in' })
    ).toBeNull()

    // maxConnections: 1 on llm:in blocks second incoming edge
    const start2 = controller.addNode({
      type: 'trigger',
      position: { x: 40, y: 400 },
      inputs: [],
      outputs: [{ id: 'out', dataType: 'text' }]
    })
    expect(
      controller.connect({ source: start2.id, sourcePort: 'out', target: 'llm', targetPort: 'in' })
    ).toBeNull()
    expect(canConnect).toHaveBeenCalled()
  })

  it('atomically inserts a node on an existing edge and undoes in one step', () => {
    const controller = createWorkflowController({
      initialNodes: SAMPLE_NODES,
      initialEdges: [
        { id: 'e1', source: 'start', sourcePort: 'out', target: 'end', targetPort: 'in' }
      ]
    })

    const inserted = controller.insertNodeOnEdge('e1', {
      type: 'filter',
      title: 'Filter',
      inputs: [{ id: 'in' }],
      outputs: [{ id: 'out' }]
    })
    expect(inserted).not.toBeNull()
    const snap = controller.getSnapshot()
    expect(snap.nodes).toHaveLength(4)
    expect(snap.edges).toHaveLength(2)
    expect(snap.edges.some((e) => e.source === 'start' && e.target === inserted?.id)).toBe(true)
    expect(snap.edges.some((e) => e.source === inserted?.id && e.target === 'end')).toBe(true)

    // Single Undo restores original direct edge cleanly
    expect(controller.undo()).toBe(true)
    const undone = controller.getSnapshot()
    expect(undone.nodes).toHaveLength(3)
    expect(undone.edges).toHaveLength(1)
    expect(undone.edges[0]?.id).toBe('e1')
  })

  it('coalesces drag transactions into one history entry and supports cancelTransaction rollback', () => {
    const controller = createWorkflowController({ initialNodes: SAMPLE_NODES })

    controller.beginTransaction()
    controller.moveNodes({ start: { x: 80, y: 120 } }, { recordHistory: false })
    controller.moveNodes({ start: { x: 140, y: 160 } }, { recordHistory: false })
    controller.commitTransaction()

    expect(controller.getSnapshot().nodes[0]?.position).toEqual({ x: 140, y: 160 })
    expect(controller.undo()).toBe(true)
    expect(controller.getSnapshot().nodes[0]?.position).toEqual({ x: 40, y: 100 })

    // Cancel rolls back live drag immediately
    controller.beginTransaction()
    controller.moveNodes({ start: { x: 500, y: 500 } }, { recordHistory: false })
    controller.cancelTransaction()
    expect(controller.getSnapshot().nodes[0]?.position).toEqual({ x: 40, y: 100 })
  })

  it('computes acyclic layered auto-layout safely even with cycles and disconnected components', () => {
    const cyclicNodes: WorkflowNode[] = [
      { id: 'a', type: 'step', title: 'A', position: { x: 500, y: 500 }, data: {} },
      { id: 'b', type: 'step', title: 'B', position: { x: 10, y: 10 }, data: {} },
      { id: 'c', type: 'step', title: 'C', position: { x: 20, y: 20 }, data: {} },
      { id: 'island', type: 'step', title: 'Island', position: { x: 900, y: 0 }, data: {} }
    ]
    const cyclicEdges = [
      { id: 'e1', source: 'a', sourcePort: 'out', target: 'b', targetPort: 'in' },
      { id: 'e2', source: 'b', sourcePort: 'out', target: 'c', targetPort: 'in' },
      { id: 'e3', source: 'c', sourcePort: 'out', target: 'a', targetPort: 'in' }
    ]

    const posLR = computeAutoLayoutPositions(cyclicNodes, cyclicEdges, { direction: 'LR' })
    expect(Object.keys(posLR)).toHaveLength(4)
    expect(posLR.a?.x).toBeLessThan(posLR.b?.x ?? 0)
    expect(posLR.b?.x).toBeLessThan(posLR.c?.x ?? 0)
    expect(Math.abs((posLR.island?.y ?? 0) - (posLR.a?.y ?? 0))).toBeGreaterThanOrEqual(120)

    const posTB = computeAutoLayoutPositions(cyclicNodes, cyclicEdges, { direction: 'TB' })
    expect(posTB.a?.y).toBeLessThan(posTB.b?.y ?? 0)
  })

  it('serializes and deserializes graph state cleanly with version validation', () => {
    const controller = createWorkflowController({
      initialNodes: SAMPLE_NODES,
      initialEdges: [
        { id: 'e1', source: 'start', sourcePort: 'out', target: 'llm', targetPort: 'in' }
      ],
      initialViewport: { x: 48, y: 24, zoom: 0.9 }
    })

    const saved = controller.serialize()
    expect(saved.version).toBe(1)
    expect(saved.nodes).toHaveLength(3)
    expect(saved.edges).toHaveLength(1)

    const restored = createWorkflowController()
    restored.deserialize(saved)
    expect(restored.getSnapshot().nodes.map((n) => n.id)).toEqual(['start', 'llm', 'end'])
    expect(restored.getSnapshot().viewport).toEqual({ x: 48, y: 24, zoom: 0.9 })
  })

  it('rejects connections into explicit inputs: [] or out of explicit outputs: []', () => {
    const controller = createWorkflowController({ initialNodes: SAMPLE_NODES })

    // Trigger node has inputs: [] -> cannot receive incoming connection
    expect(
      controller.connect({
        source: 'llm',
        sourcePort: 'out',
        target: 'start',
        targetPort: 'in'
      })
    ).toBeNull()

    // Output node has outputs: [] -> cannot originate outgoing connection
    expect(
      controller.connect({
        source: 'end',
        sourcePort: 'out',
        target: 'llm',
        targetPort: 'in'
      })
    ).toBeNull()
  })

  it('nudges downstream nodes right when inserting on a tight edge and restores everything on a single undo', () => {
    const tightNodes: readonly WorkflowNode[] = [
      {
        id: 'n1',
        type: 'trigger',
        title: 'Start',
        position: { x: 40, y: 120 },
        width: 224,
        inputs: [],
        outputs: [{ id: 'out', dataType: 'text' }],
        data: {}
      },
      {
        id: 'n2',
        type: 'llm',
        title: 'LLM',
        position: { x: 344, y: 120 },
        width: 244,
        inputs: [{ id: 'in', dataType: 'text' }],
        outputs: [{ id: 'out', dataType: 'text' }],
        data: {}
      },
      {
        id: 'n3',
        type: 'output',
        title: 'Output',
        position: { x: 668, y: 120 },
        width: 226,
        inputs: [{ id: 'in', dataType: 'text' }],
        outputs: [],
        data: {}
      }
    ]
    const controller = createWorkflowController({
      initialNodes: tightNodes,
      initialEdges: [
        { id: 'e1', source: 'n1', sourcePort: 'out', target: 'n2', targetPort: 'in' },
        { id: 'e2', source: 'n2', sourcePort: 'out', target: 'n3', targetPort: 'in' }
      ]
    })

    const inserted = controller.insertNodeOnEdge('e1', {
      type: 'code',
      title: 'Transform',
      width: 240,
      inputs: [
        { id: 'num-in', dataType: 'number' },
        { id: 'text-in', dataType: 'text' }
      ],
      outputs: [
        { id: 'num-out', dataType: 'number' },
        { id: 'text-out', dataType: 'text' }
      ]
    })
    expect(inserted).not.toBeNull()

    const after = controller.getSnapshot()
    const n1 = after.nodes.find((n) => n.id === 'n1')
    const n2 = after.nodes.find((n) => n.id === 'n2')
    const n3 = after.nodes.find((n) => n.id === 'n3')
    const mid = after.nodes.find((n) => n.id === inserted?.id)

    // Source stays anchored; new node has 56px gap on both sides; downstream n2 & n3 shifted right with zero overlap.
    expect(n1?.position.x).toBe(40)
    expect(mid?.position.x).toBe(40 + 224 + 56)
    expect(n2?.position.x).toBeGreaterThanOrEqual((mid?.position.x ?? 0) + 240 + 56)
    expect(n3?.position.x).toBeGreaterThan(668)

    // Preferred dataType-compatible ports were selected instead of blind index 0.
    expect(after.edges.some((e) => e.target === mid?.id && e.targetPort === 'text-in')).toBe(true)
    expect(after.edges.some((e) => e.source === mid?.id && e.sourcePort === 'text-out')).toBe(true)

    // Single Undo restores original positions and single direct edge atomically.
    expect(controller.undo()).toBe(true)
    const undone = controller.getSnapshot()
    expect(undone.nodes).toHaveLength(3)
    expect(undone.nodes.find((n) => n.id === 'n2')?.position.x).toBe(344)
    expect(undone.nodes.find((n) => n.id === 'n3')?.position.x).toBe(668)
    expect(undone.edges.map((e) => e.id)).toEqual(['e1', 'e2'])
  })

  it('preserves unchanged array identity in replaceGraph and guards no-op updateEdge calls', () => {
    const controller = createWorkflowController({
      initialNodes: SAMPLE_NODES,
      initialEdges: [
        { id: 'e1', source: 'start', sourcePort: 'out', target: 'llm', targetPort: 'in' }
      ]
    })
    const initial = controller.getSnapshot()
    const listener = vi.fn()
    controller.subscribe(listener)

    // Replacing with exact same references is a no-op
    controller.replaceGraph(initial.nodes, initial.edges)
    expect(listener).not.toHaveBeenCalled()

    // Replacing only nodes preserves the exact edges array identity
    const nextNodes = initial.nodes.map((n) => ({ ...n }))
    controller.replaceGraph(nextNodes, initial.edges)
    expect(controller.getSnapshot().edges).toBe(initial.edges)
    expect(listener).toHaveBeenCalledTimes(1)

    // Updating an edge with identical fields does not emit
    controller.updateEdge('e1', { status: undefined, animated: undefined })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('arcs backward horizontal bezier and smoothstep edges vertically instead of collapsing flat', () => {
    const source = { x: 700, y: 124, side: 'right' as const }
    const target = { x: 100, y: 124, side: 'left' as const }

    const bezier = computeEdgeGeometry(source, target, 'bezier')
    expect(bezier.midY).toBeLessThan(source.y - 60)

    const smoothstep = computeEdgeGeometry(source, target, 'smoothstep')
    expect(smoothstep.midY).toBeLessThan(source.y - 60)

    // Downward-offset backward loop curves cleanly underneath instead of cutting across nodes.
    const lowTarget = { x: 100, y: 184, side: 'left' as const }
    const underBezier = computeEdgeGeometry(source, lowTarget, 'bezier')
    expect(underBezier.midY).toBeGreaterThan(lowTarget.y + 60)

    // Widely separated vertical rows glide through the middle corridor between rows.
    const farTarget = { x: 100, y: 344, side: 'left' as const }
    const midBezier = computeEdgeGeometry(source, farTarget, 'bezier')
    expect(midBezier.midY).toBe((source.y + farTarget.y) / 2)
  })

  it('supports sub-graph container nodes: atomic move, auto-grow, reparenting, recursive autoLayout, cascade/detach removal, and serialization', () => {
    const controller = createWorkflowController({
      initialNodes: [
        {
          id: 'start',
          type: 'trigger',
          title: 'Start',
          position: { x: 20, y: 100 },
          inputs: [],
          outputs: [{ id: 'out' }],
          data: {}
        },
        {
          id: 'iter',
          type: 'iteration',
          variant: 'container',
          title: 'Iteration',
          position: { x: 340, y: 60 },
          width: 460,
          height: 260,
          inputs: [{ id: 'in' }],
          outputs: [{ id: 'out' }],
          scopedVariables: [
            { name: 'item', type: 'string' },
            { name: 'index', type: 'number' }
          ],
          data: {}
        },
        {
          id: 'child-a',
          type: 'llm',
          parentId: 'iter',
          title: 'Step A',
          position: { x: 380, y: 130 },
          width: 200,
          height: 100,
          inputs: [{ id: 'in' }],
          outputs: [{ id: 'out' }],
          data: {}
        },
        {
          id: 'child-b',
          type: 'code',
          parentId: 'iter',
          title: 'Step B',
          position: { x: 640, y: 130 },
          width: 200,
          height: 100,
          inputs: [{ id: 'in' }],
          outputs: [{ id: 'out' }],
          data: {}
        }
      ],
      initialEdges: [
        { id: 'e-in', source: 'start', sourcePort: 'out', target: 'iter', targetPort: 'in' },
        { id: 'e-sub', source: 'child-a', sourcePort: 'out', target: 'child-b', targetPort: 'in' }
      ]
    })

    // Moving the container atomically translates all unlocked descendants by the same delta.
    controller.moveNodes({ iter: { x: 440, y: 110 } })
    let snap = controller.getSnapshot()
    expect(snap.nodes.find((n) => n.id === 'child-a')?.position).toEqual({ x: 480, y: 180 })
    expect(snap.nodes.find((n) => n.id === 'child-b')?.position).toEqual({ x: 740, y: 180 })

    // Dragging a child past the container's right/bottom border smoothly auto-grows the container.
    controller.moveNodes({ 'child-b': { x: 1020, y: 420 } })
    snap = controller.getSnapshot()
    const grownIter = snap.nodes.find((n) => n.id === 'iter')
    expect((grownIter?.width ?? 0) + (grownIter?.position.x ?? 0)).toBeGreaterThanOrEqual(
      1020 + 200 + 24
    )
    expect((grownIter?.height ?? 0) + (grownIter?.position.y ?? 0)).toBeGreaterThanOrEqual(
      420 + 100 + 24
    )

    // Reparenting detaches and reattaches cleanly, rejecting self/cyclic parents.
    controller.reparentNode('child-b', null)
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'child-b')?.parentId).toBeUndefined()
    controller.reparentNode('iter', 'iter')
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'iter')?.parentId).toBeUndefined()
    controller.reparentNode('child-b', 'iter')
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'child-b')?.parentId).toBe('iter')

    // Recursive autoLayout lays out children inside the container and wraps container dimensions cleanly.
    controller.autoLayout({ direction: 'LR' })
    snap = controller.getSnapshot()
    const laidIter = snap.nodes.find((n) => n.id === 'iter')
    const laidA = snap.nodes.find((n) => n.id === 'child-a')
    const laidB = snap.nodes.find((n) => n.id === 'child-b')
    expect(laidA && laidB && laidA.position.x < laidB.position.x).toBe(true)
    expect(laidIter && laidA && laidA.position.x >= laidIter.position.x + 24).toBe(true)
    expect(
      laidIter && laidB && laidB.position.x + 200 <= laidIter.position.x + (laidIter.width ?? 0)
    ).toBe(true)

    // Serialize & deserialize preserves parentId & scopedVariables cleanly.
    const serialized = controller.serialize()
    const restored = createWorkflowController()
    restored.deserialize(serialized)
    expect(restored.getSnapshot().nodes.find((n) => n.id === 'child-a')?.parentId).toBe('iter')
    expect(restored.getSnapshot().nodes.find((n) => n.id === 'iter')?.scopedVariables).toHaveLength(
      2
    )

    // Deleting a container with cascadeChildren: false detaches children with zero dangling parentId.
    controller.removeNodes(['iter'], { cascadeChildren: false })
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'iter')).toBeUndefined()
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'child-a')?.parentId).toBeUndefined()

    // Undo restores container + children, then default cascade delete removes container and unlocked children.
    expect(controller.undo()).toBe(true)
    controller.removeNodes(['iter'])
    expect(controller.getSnapshot().nodes.map((n) => n.id)).toEqual(['start'])
  })

  it('frames fitView and focusNode inside unobstructed viewportPadding safe area and honors expandContainers: false', () => {
    const controller = createWorkflowController({
      initialNodes: [
        {
          id: 'c1',
          type: 'iteration',
          variant: 'container',
          title: 'Loop',
          position: { x: 100, y: 100 },
          width: 400,
          height: 240,
          data: {}
        },
        {
          id: 'child',
          type: 'llm',
          parentId: 'c1',
          title: 'Inner',
          position: { x: 140, y: 160 },
          width: 200,
          height: 100,
          data: {}
        }
      ]
    })

    // focusNode centers node in the unobstructed [60, 1200 - 420] = [60, 780] safe area (centerX = 420).
    controller.focusNode(
      'child',
      { width: 1200, height: 800 },
      {
        zoom: 1,
        viewportPadding: { left: 60, right: 420, top: 40, bottom: 40 }
      }
    )
    let vp = controller.getSnapshot().viewport
    // child world centerX = 140 + 100 = 240; screen centerX = 240 * 1 + vp.x = 420 => vp.x = 180.
    expect(vp.x).toBe(180)
    expect(vp.y).toBe(190)

    // Object-form overload works identically.
    controller.focusNode('child', {
      containerSize: { width: 1200, height: 800 },
      zoom: 1,
      viewportPadding: { right: 400 }
    })
    vp = controller.getSnapshot().viewport
    expect(vp.x).toBe(400 - 240)

    // fitView shifts content left so right edge stays clear of 420px right drawer.
    controller.fitView(
      { width: 1200, height: 800 },
      { padding: 40, viewportPadding: { left: 60, right: 420 } }
    )
    vp = controller.getSnapshot().viewport
    const rightEdgeOnScreen = (100 + 400) * vp.zoom + vp.x
    expect(rightEdgeOnScreen).toBeLessThanOrEqual(1200 - 420)

    // moveNodes with expandContainers: false lets Shift-detach move child outside without stretching parent.
    controller.moveNodes({ child: { x: 900, y: 500 } }, { expandContainers: false })
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'c1')?.width).toBe(400)
    expect(controller.getSnapshot().nodes.find((n) => n.id === 'c1')?.height).toBe(240)
  })
})
