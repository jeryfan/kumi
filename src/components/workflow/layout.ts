// Zero-dependency recursive Sugiyama-inspired layered DAG auto-layout for @jeryfan/kumi/workflow (supports containers, cycles, and disconnected subgraphs).
import { CONTAINER_HEADER_HEIGHT, CONTAINER_PADDING, getNodeSize } from './geometry.js'
import type {
  WorkflowEdge,
  WorkflowLayoutOptions,
  WorkflowNode,
  WorkflowPoint,
  WorkflowSize
} from './types.js'

const DEFAULT_NODE_GAP_X = 96
const DEFAULT_NODE_GAP_Y = 48
const MIN_CONTAINER_WIDTH = 320
const MIN_CONTAINER_HEIGHT = 200

export interface WorkflowAutoLayoutResult {
  readonly positions: Record<string, WorkflowPoint>
  readonly sizes: Record<string, WorkflowSize>
}

export function computeAutoLayout(
  nodes: readonly WorkflowNode[],
  edges: readonly WorkflowEdge[],
  options: WorkflowLayoutOptions = {}
): WorkflowAutoLayoutResult {
  if (nodes.length === 0) return { positions: {}, sizes: {} }

  const direction = options.direction ?? 'LR'
  const gapX = options.nodeGapX ?? DEFAULT_NODE_GAP_X
  const gapY = options.nodeGapY ?? DEFAULT_NODE_GAP_Y
  const startX = options.startX ?? 64
  const startY = options.startY ?? 64

  const nodeMap = new Map<string, WorkflowNode>()
  for (const node of nodes) {
    nodeMap.set(node.id, node)
  }

  // Resolve valid parent links safely (ignore missing parents, non-containers, and cyclic chains).
  const resolvedParent = new Map<string, string>()
  const childrenByParent = new Map<string, WorkflowNode[]>()
  for (const node of nodes) {
    if (!node.parentId) continue
    const parent = nodeMap.get(node.parentId)
    if (!parent || parent.variant !== 'container' || parent.id === node.id) continue
    if (createsParentCycle(node.id, parent.id, nodeMap)) continue
    resolvedParent.set(node.id, parent.id)
    const bucket = childrenByParent.get(parent.id) ?? []
    bucket.push(node)
    childrenByParent.set(parent.id, bucket)
  }

  const effectiveSizes: Record<string, WorkflowSize> = { ...options.measuredSizes }
  const computedSizes: Record<string, WorkflowSize> = {}
  const relativeChildPositions = new Map<string, Record<string, WorkflowPoint>>()

  // Bottom-up recursive container layout so parent graphs size around laid-out containers accurately.
  const laidOutContainers = new Set<string>()
  const layoutContainerChildren = (container: WorkflowNode): void => {
    if (laidOutContainers.has(container.id)) return
    laidOutContainers.add(container.id)

    const children = childrenByParent.get(container.id) ?? []
    if (children.length === 0) return

    for (const child of children) {
      if (child.variant === 'container') {
        layoutContainerChildren(child)
      }
    }

    const childGapX = Math.max(48, Math.round(gapX * 0.72))
    const childGapY = Math.max(32, Math.round(gapY * 0.75))
    const childResult = layoutFlatGraph(
      children,
      projectGroupEdges(children, edges, resolvedParent),
      {
        direction,
        nodeGapX: childGapX,
        nodeGapY: childGapY,
        startX: 0,
        startY: 0,
        measuredSizes: effectiveSizes
      }
    )

    let maxRight = 0
    let maxBottom = 0
    for (const child of children) {
      const pos = childResult[child.id] ?? { x: 0, y: 0 }
      const size = getNodeSize(child, effectiveSizes)
      maxRight = Math.max(maxRight, pos.x + size.width)
      maxBottom = Math.max(maxBottom, pos.y + size.height)
    }

    const nextSize: WorkflowSize = {
      width: Math.max(
        container.minWidth ?? MIN_CONTAINER_WIDTH,
        Math.round(maxRight + CONTAINER_PADDING * 2)
      ),
      height: Math.max(
        container.minHeight ?? MIN_CONTAINER_HEIGHT,
        Math.round(maxBottom + CONTAINER_HEADER_HEIGHT + CONTAINER_PADDING * 2)
      )
    }
    computedSizes[container.id] = nextSize
    effectiveSizes[container.id] = nextSize
    relativeChildPositions.set(container.id, childResult)
  }

  const topLevelNodes = nodes.filter((node) => !resolvedParent.has(node.id))
  for (const node of topLevelNodes) {
    if (node.variant === 'container') {
      layoutContainerChildren(node)
    }
  }

  const topPositions = layoutFlatGraph(
    topLevelNodes,
    projectGroupEdges(topLevelNodes, edges, resolvedParent),
    {
      direction,
      nodeGapX: gapX,
      nodeGapY: gapY,
      startX,
      startY,
      measuredSizes: effectiveSizes
    }
  )

  const positions: Record<string, WorkflowPoint> = { ...topPositions }

  // Top-down placement of container descendants into absolute world coordinates.
  const placeDescendants = (containerId: string, origin: WorkflowPoint): void => {
    const relMap = relativeChildPositions.get(containerId)
    const children = childrenByParent.get(containerId) ?? []
    if (!relMap || children.length === 0) return

    const contentOriginX = origin.x + CONTAINER_PADDING
    const contentOriginY = origin.y + CONTAINER_HEADER_HEIGHT + CONTAINER_PADDING

    for (const child of children) {
      const rel = relMap[child.id] ?? { x: 0, y: 0 }
      const worldPos: WorkflowPoint = {
        x: Math.round(contentOriginX + rel.x),
        y: Math.round(contentOriginY + rel.y)
      }
      positions[child.id] = worldPos
      if (child.variant === 'container') {
        placeDescendants(child.id, worldPos)
      }
    }
  }

  for (const node of topLevelNodes) {
    if (node.variant === 'container') {
      const origin = positions[node.id] ?? node.position
      placeDescendants(node.id, origin)
    }
  }

  return { positions, sizes: computedSizes }
}

export function computeAutoLayoutPositions(
  nodes: readonly WorkflowNode[],
  edges: readonly WorkflowEdge[],
  options: WorkflowLayoutOptions = {}
): Record<string, WorkflowPoint> {
  return computeAutoLayout(nodes, edges, options).positions
}

function createsParentCycle(
  nodeId: string,
  candidateParentId: string,
  nodeMap: ReadonlyMap<string, WorkflowNode>
): boolean {
  const seen = new Set<string>([nodeId])
  let cursor: string | undefined = candidateParentId
  while (cursor) {
    if (seen.has(cursor)) return true
    seen.add(cursor)
    cursor = nodeMap.get(cursor)?.parentId
  }
  return false
}

function projectGroupEdges(
  groupNodes: readonly WorkflowNode[],
  edges: readonly WorkflowEdge[],
  resolvedParent: ReadonlyMap<string, string>
): readonly WorkflowEdge[] {
  const memberIds = new Set(groupNodes.map((n) => n.id))
  const liftToGroupMember = (id: string): string | null => {
    let cursor: string | undefined = id
    const seen = new Set<string>()
    while (cursor && !seen.has(cursor)) {
      if (memberIds.has(cursor)) return cursor
      seen.add(cursor)
      cursor = resolvedParent.get(cursor)
    }
    return null
  }

  const projected: WorkflowEdge[] = []
  const seenPairs = new Set<string>()
  for (const edge of edges) {
    const src = liftToGroupMember(edge.source)
    const tgt = liftToGroupMember(edge.target)
    if (!src || !tgt || src === tgt) continue
    const key = `${src}->${tgt}`
    if (seenPairs.has(key)) continue
    seenPairs.add(key)
    projected.push({ ...edge, source: src, target: tgt })
  }
  return projected
}

function layoutFlatGraph(
  nodes: readonly WorkflowNode[],
  edges: readonly WorkflowEdge[],
  options: WorkflowLayoutOptions
): Record<string, WorkflowPoint> {
  if (nodes.length === 0) return {}

  const direction = options.direction ?? 'LR'
  const gapX = options.nodeGapX ?? DEFAULT_NODE_GAP_X
  const gapY = options.nodeGapY ?? DEFAULT_NODE_GAP_Y
  const startX = options.startX ?? 64
  const startY = options.startY ?? 64
  const measuredSizes = options.measuredSizes

  const nodeMap = new Map<string, WorkflowNode>()
  const originalOrder = new Map<string, number>()
  nodes.forEach((node, index) => {
    nodeMap.set(node.id, node)
    originalOrder.set(node.id, index)
  })

  // Build adjacency with cycle-breaking back-edge elimination via DFS.
  const outgoing = new Map<string, string[]>()
  const incoming = new Map<string, string[]>()
  for (const node of nodes) {
    outgoing.set(node.id, [])
    incoming.set(node.id, [])
  }

  const validEdges = edges.filter(
    (edge) => edge.source !== edge.target && nodeMap.has(edge.source) && nodeMap.has(edge.target)
  )

  const state = new Map<string, 0 | 1 | 2>()
  const rawAdj = new Map<string, string[]>()
  for (const node of nodes) {
    rawAdj.set(node.id, [])
  }
  for (const edge of validEdges) {
    const list = rawAdj.get(edge.source)
    if (list && !list.includes(edge.target)) {
      list.push(edge.target)
    }
  }

  const dagEdges: Array<{ readonly source: string; readonly target: string }> = []
  const visit = (id: string): void => {
    state.set(id, 1)
    for (const next of rawAdj.get(id) ?? []) {
      const nextState = state.get(next) ?? 0
      if (nextState === 1) {
        // Skip back-edge to keep layering acyclic.
        continue
      }
      dagEdges.push({ source: id, target: next })
      if (nextState === 0) {
        visit(next)
      }
    }
    state.set(id, 2)
  }

  // Prefer nodes with zero incoming raw edges as DFS roots so entry nodes always land in layer 0.
  const rawInDegree = new Map<string, number>()
  for (const node of nodes) rawInDegree.set(node.id, 0)
  for (const edge of validEdges) {
    rawInDegree.set(edge.target, (rawInDegree.get(edge.target) ?? 0) + 1)
  }
  const orderedNodes = nodes.toSorted((a, b) => {
    const degDiff = (rawInDegree.get(a.id) ?? 0) - (rawInDegree.get(b.id) ?? 0)
    if (degDiff !== 0) return degDiff
    return (originalOrder.get(a.id) ?? 0) - (originalOrder.get(b.id) ?? 0)
  })
  for (const node of orderedNodes) {
    if ((state.get(node.id) ?? 0) === 0) {
      visit(node.id)
    }
  }

  const inDegree = new Map<string, number>()
  for (const node of nodes) inDegree.set(node.id, 0)
  for (const edge of dagEdges) {
    outgoing.get(edge.source)?.push(edge.target)
    incoming.get(edge.target)?.push(edge.source)
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1)
  }

  // Split into connected components so isolated graphs stack neatly instead of colliding.
  const undirected = new Map<string, Set<string>>()
  for (const node of nodes) undirected.set(node.id, new Set())
  for (const edge of dagEdges) {
    undirected.get(edge.source)?.add(edge.target)
    undirected.get(edge.target)?.add(edge.source)
  }

  const visitedComp = new Set<string>()
  const components: string[][] = []
  for (const node of orderedNodes) {
    if (visitedComp.has(node.id)) continue
    const comp: string[] = []
    const queue: string[] = [node.id]
    visitedComp.add(node.id)
    while (queue.length > 0) {
      const curr = queue.shift()
      if (!curr) continue
      comp.push(curr)
      for (const neighbor of undirected.get(curr) ?? []) {
        if (!visitedComp.has(neighbor)) {
          visitedComp.add(neighbor)
          queue.push(neighbor)
        }
      }
    }
    components.push(comp)
  }

  const positions: Record<string, WorkflowPoint> = {}
  let componentCursorCross = direction === 'LR' ? startY : startX

  for (const comp of components) {
    const compSet = new Set(comp)
    const layerOf = new Map<string, number>()
    const localIn = new Map<string, number>()
    const queue: string[] = []

    for (const id of comp) {
      const deg = inDegree.get(id) ?? 0
      localIn.set(id, deg)
      if (deg === 0) {
        layerOf.set(id, 0)
        queue.push(id)
      }
    }

    while (queue.length > 0) {
      const curr = queue.shift()
      if (!curr) continue
      const currLayer = layerOf.get(curr) ?? 0
      for (const next of outgoing.get(curr) ?? []) {
        if (!compSet.has(next)) continue
        layerOf.set(next, Math.max(layerOf.get(next) ?? 0, currLayer + 1))
        const rem = (localIn.get(next) ?? 1) - 1
        localIn.set(next, rem)
        if (rem === 0) {
          queue.push(next)
        }
      }
    }

    // Group into layers and reduce edge crossings via barycenter ordering (2 passes).
    const maxLayer = Math.max(0, ...comp.map((id) => layerOf.get(id) ?? 0))
    const layers: string[][] = Array.from({ length: maxLayer + 1 }, () => [])
    for (const id of comp) {
      const layer = layerOf.get(id) ?? 0
      layers[layer]?.push(id)
    }

    for (const layer of layers) {
      layer.sort((a, b) => (originalOrder.get(a) ?? 0) - (originalOrder.get(b) ?? 0))
    }

    const orderIndex = new Map<string, number>()
    const refreshOrder = (): void => {
      for (const layer of layers) {
        layer.forEach((id, idx) => orderIndex.set(id, idx))
      }
    }
    refreshOrder()

    for (let pass = 0; pass < 2; pass += 1) {
      for (let l = 1; l < layers.length; l += 1) {
        const layer = layers[l]
        if (!layer) continue
        layer.sort((a, b) => {
          const scoreA = averageNeighborIndex(incoming.get(a) ?? [], orderIndex, a)
          const scoreB = averageNeighborIndex(incoming.get(b) ?? [], orderIndex, b)
          if (scoreA !== scoreB) return scoreA - scoreB
          return (originalOrder.get(a) ?? 0) - (originalOrder.get(b) ?? 0)
        })
        refreshOrder()
      }
      for (let l = layers.length - 2; l >= 0; l -= 1) {
        const layer = layers[l]
        if (!layer) continue
        layer.sort((a, b) => {
          const scoreA = averageNeighborIndex(outgoing.get(a) ?? [], orderIndex, a)
          const scoreB = averageNeighborIndex(outgoing.get(b) ?? [], orderIndex, b)
          if (scoreA !== scoreB) return scoreA - scoreB
          return (originalOrder.get(a) ?? 0) - (originalOrder.get(b) ?? 0)
        })
        refreshOrder()
      }
    }

    // Compute per-layer primary extent and cross-axis total span so every layer centers gracefully.
    const layerMainSizes: number[] = []
    const layerCrossSpans: number[] = []
    let maxCrossSpan = 0

    for (const layer of layers) {
      let maxMain = 0
      let crossTotal = 0
      layer.forEach((id, idx) => {
        const node = nodeMap.get(id)
        if (!node) return
        const size = getNodeSize(node, measuredSizes)
        const mainDim = direction === 'LR' ? size.width : size.height
        const crossDim = direction === 'LR' ? size.height : size.width
        maxMain = Math.max(maxMain, mainDim)
        crossTotal += crossDim + (idx > 0 ? (direction === 'LR' ? gapY : gapX) : 0)
      })
      layerMainSizes.push(maxMain)
      layerCrossSpans.push(crossTotal)
      maxCrossSpan = Math.max(maxCrossSpan, crossTotal)
    }

    let mainCursor = direction === 'LR' ? startX : startY
    layers.forEach((layer, layerIdx) => {
      const layerMain = layerMainSizes[layerIdx] ?? 0
      const layerSpan = layerCrossSpans[layerIdx] ?? 0
      let crossCursor = componentCursorCross + (maxCrossSpan - layerSpan) / 2

      for (const id of layer) {
        const node = nodeMap.get(id)
        if (!node) continue
        const size = getNodeSize(node, measuredSizes)
        if (direction === 'LR') {
          positions[id] = {
            x: Math.round(mainCursor),
            y: Math.round(crossCursor)
          }
          crossCursor += size.height + gapY
        } else {
          positions[id] = {
            x: Math.round(crossCursor),
            y: Math.round(mainCursor)
          }
          crossCursor += size.width + gapX
        }
      }

      mainCursor += layerMain + (direction === 'LR' ? gapX : gapY)
    })

    componentCursorCross += maxCrossSpan + (direction === 'LR' ? gapY * 1.5 : gapX * 1.5)
  }

  return positions
}

function averageNeighborIndex(
  neighbors: readonly string[],
  orderIndex: ReadonlyMap<string, number>,
  fallbackId: string
): number {
  if (neighbors.length === 0) {
    return orderIndex.get(fallbackId) ?? 0
  }
  let sum = 0
  let count = 0
  for (const id of neighbors) {
    const idx = orderIndex.get(id)
    if (idx !== undefined) {
      sum += idx
      count += 1
    }
  }
  return count > 0 ? sum / count : (orderIndex.get(fallbackId) ?? 0)
}
