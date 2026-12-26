// Pure internal graph, container hierarchy, geometry, and catalog helpers for Canvas (private).
import { getNodeRect, rectsIntersect } from './geometry.js'
import type {
  WorkflowAddNodeInput,
  WorkflowNode,
  WorkflowNodeCatalogItem,
  WorkflowPoint,
  WorkflowPortSide,
  WorkflowRect,
  WorkflowSize
} from './types.js'

const ZOOM_STOPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const

export function stepZoomStop(
  current: number,
  direction: 1 | -1,
  minZoom: number,
  maxZoom: number
): number {
  const epsilon = 0.015
  const stops: number[] = []
  if (minZoom < ZOOM_STOPS[0] - epsilon) stops.push(minZoom)
  for (const s of ZOOM_STOPS) {
    if (s >= minZoom - 0.001 && s <= maxZoom + 0.001) {
      stops.push(s)
    }
  }
  const lastStop = stops[stops.length - 1]
  if (lastStop === undefined || maxZoom > lastStop + epsilon) {
    stops.push(maxZoom)
  }
  if (direction > 0) {
    for (const s of stops) {
      if (s > current + epsilon) return s
    }
    return maxZoom
  }
  for (let i = stops.length - 1; i >= 0; i -= 1) {
    const s = stops[i]
    if (s !== undefined && s < current - epsilon) return s
  }
  return minZoom
}

export function buildCatalogNodeFields(
  item: WorkflowNodeCatalogItem
): Omit<WorkflowAddNodeInput, 'position'> {
  return {
    type: item.type,
    variant: item.variant,
    noteColor: item.noteColor,
    title: item.label,
    subtitle: item.category,
    width: item.defaultWidth,
    height: item.defaultHeight,
    resizable: item.resizable,
    collapsible: item.collapsible,
    tone: item.tone,
    accentColor: item.accentColor,
    icon: item.icon,
    inputs: item.inputs,
    outputs: item.outputs,
    outputsSchema: item.outputsSchema,
    scopedVariables: item.scopedVariables,
    data: item.createData ? item.createData() : {}
  }
}

export function collectCanvasDescendants(
  nodes: readonly WorkflowNode[],
  rootIds: readonly string[]
): ReadonlySet<string> {
  const childrenByParent = new Map<string, string[]>()
  for (const node of nodes) {
    if (!node.parentId) continue
    const list = childrenByParent.get(node.parentId) ?? []
    list.push(node.id)
    childrenByParent.set(node.parentId, list)
  }
  const visited = new Set<string>(rootIds)
  const descendants = new Set<string>()
  const queue: string[] = [...rootIds]
  while (queue.length > 0) {
    const curr = queue.shift()
    if (!curr) continue
    for (const childId of childrenByParent.get(curr) ?? []) {
      if (visited.has(childId)) continue
      visited.add(childId)
      descendants.add(childId)
      queue.push(childId)
    }
  }
  return descendants
}

export function sortNodesByContainerDepth(nodes: readonly WorkflowNode[]): readonly WorkflowNode[] {
  const byId = new Map<string, WorkflowNode>()
  for (const n of nodes) byId.set(n.id, n)

  const depthOf = (node: WorkflowNode): number => {
    let depth = 0
    const seen = new Set<string>([node.id])
    let cursor = node.parentId
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor)
      depth += 1
      cursor = byId.get(cursor)?.parentId
    }
    return depth
  }

  return nodes.toSorted((a, b) => {
    const aContainer = a.variant === 'container' ? 0 : 1
    const bContainer = b.variant === 'container' ? 0 : 1
    if (aContainer !== bContainer) return aContainer - bContainer
    return depthOf(a) - depthOf(b)
  })
}

export function collectHiddenByCollapsedAncestor(
  nodes: readonly WorkflowNode[]
): ReadonlySet<string> {
  const collapsedIds = nodes
    .filter((n) => n.variant === 'container' && Boolean(n.collapsed))
    .map((n) => n.id)
  if (collapsedIds.length === 0) return new Set()
  return collectCanvasDescendants(nodes, collapsedIds)
}

export function getReparentableDraggedNodes(
  nodes: readonly WorkflowNode[],
  movingSet: ReadonlySet<string>
): readonly WorkflowNode[] {
  const byId = new Map<string, WorkflowNode>()
  for (const n of nodes) byId.set(n.id, n)

  const hasMovingAncestor = (node: WorkflowNode): boolean => {
    const seen = new Set<string>([node.id])
    let cursor = node.parentId
    while (cursor && !seen.has(cursor)) {
      if (movingSet.has(cursor)) return true
      seen.add(cursor)
      cursor = byId.get(cursor)?.parentId
    }
    return false
  }

  return nodes.filter(
    (n) =>
      movingSet.has(n.id) &&
      !n.locked &&
      n.variant !== 'container' &&
      n.variant !== 'note' &&
      !hasMovingAncestor(n)
  )
}

export function findDragReparentContainer(
  nodes: readonly WorkflowNode[],
  movingIds: readonly string[],
  clickedNodeId: string,
  measuredSizes: Readonly<Record<string, WorkflowSize>>,
  hiddenIds: ReadonlySet<string>
): WorkflowNode | null {
  const movingSet = new Set(movingIds)
  const eligible = getReparentableDraggedNodes(nodes, movingSet)
  if (eligible.length === 0) return null
  const primary = eligible.find((n) => n.id === clickedNodeId) ?? eligible[0]
  if (!primary) return null

  const excludedIds = new Set<string>(movingSet)
  for (const descId of collectCanvasDescendants(nodes, movingIds)) {
    excludedIds.add(descId)
  }
  const candidateContainers = nodes.filter(
    (n) =>
      n.variant === 'container' && !n.collapsed && !excludedIds.has(n.id) && !hiddenIds.has(n.id)
  )
  if (candidateContainers.length === 0) return null

  const rect = getNodeRect(primary, measuredSizes)
  const center: WorkflowPoint = {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2
  }
  const hit = findContainerAtWorldPoint(candidateContainers, center, measuredSizes)
  if (!hit || hit.id === primary.parentId) return null
  return hit
}

export function isPointInRect(point: WorkflowPoint, rect: WorkflowRect): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  )
}

export function findContainerAtWorldPoint(
  nodes: readonly WorkflowNode[],
  worldPoint: WorkflowPoint,
  measuredSizes: Readonly<Record<string, WorkflowSize>>
): WorkflowNode | null {
  const containers = sortNodesByContainerDepth(
    nodes.filter((n) => n.variant === 'container' && !n.collapsed)
  )
  // Iterate from deepest container outward so nested containers take precedence.
  for (let i = containers.length - 1; i >= 0; i -= 1) {
    const candidate = containers[i]
    if (!candidate) continue
    const rect = getNodeRect(candidate, measuredSizes)
    if (isPointInRect(worldPoint, rect)) {
      return candidate
    }
  }
  return null
}

export function cloneClipboardData(data: unknown): unknown {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(data)
    } catch {
      // Why: Node data may include non-cloneable host references; fall back to shallow clone cleanly.
    }
  }
  if (Array.isArray(data)) return [...data]
  if (typeof data === 'object' && data !== null) return { ...data }
  return data
}

export function getOppositePortSide(side: WorkflowPortSide): WorkflowPortSide {
  switch (side) {
    case 'right':
      return 'left'
    case 'left':
      return 'right'
    case 'bottom':
      return 'top'
    case 'top':
      return 'bottom'
  }
}

export function extractNodeIdFromPortKey(key: string): string {
  const inputIdx = key.indexOf(':input:')
  if (inputIdx >= 0) return key.slice(0, inputIdx)
  const outputIdx = key.indexOf(':output:')
  if (outputIdx >= 0) return key.slice(0, outputIdx)
  const sep = key.indexOf(':')
  return sep >= 0 ? key.slice(0, sep) : key
}

export function unionRects(rects: readonly WorkflowRect[]): WorkflowRect {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const r of rects) {
    minX = Math.min(minX, r.x)
    minY = Math.min(minY, r.y)
    maxX = Math.max(maxX, r.x + r.width)
    maxY = Math.max(maxY, r.y + r.height)
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY)
  }
}

export function findNonOverlappingPosition(
  preferredPos: WorkflowPoint,
  size: WorkflowSize,
  existingNodes: readonly WorkflowNode[],
  measuredSizes: Readonly<Record<string, WorkflowSize>>,
  gap = 28
): WorkflowPoint {
  if (existingNodes.length === 0) return preferredPos

  const paddedRects = existingNodes.map((node) => {
    const r = getNodeRect(node, measuredSizes)
    return {
      x: r.x - gap,
      y: r.y - gap,
      width: r.width + gap * 2,
      height: r.height + gap * 2
    }
  })

  const collides = (pos: WorkflowPoint): boolean => {
    const candidate: WorkflowRect = {
      x: pos.x,
      y: pos.y,
      width: size.width,
      height: size.height
    }
    return paddedRects.some((rect) => rectsIntersect(candidate, rect))
  }

  if (!collides(preferredPos)) return preferredPos

  // Compute vertical band extents of nodes overlapping our horizontal lane so new nodes settle neatly below/above first.
  const laneRects = paddedRects.filter(
    (r) => r.x <= preferredPos.x + size.width && r.x + r.width >= preferredPos.x
  )
  const candidates: WorkflowPoint[] = []
  if (laneRects.length > 0) {
    let maxBottom = Number.NEGATIVE_INFINITY
    let minTop = Number.POSITIVE_INFINITY
    for (const r of laneRects) {
      maxBottom = Math.max(maxBottom, r.y + r.height)
      minTop = Math.min(minTop, r.y)
    }
    candidates.push(
      { x: Math.round(preferredPos.x), y: Math.round(maxBottom + 8) },
      { x: Math.round(preferredPos.x), y: Math.round(minTop - size.height - 8) }
    )
  }

  const stepX = Math.round(size.width + gap + 24)
  const stepY = Math.round(size.height + gap + 24)
  const offsets: readonly (readonly [number, number])[] = [
    [0, stepY],
    [0, -stepY],
    [stepX, 0],
    [-stepX, 0],
    [stepX, stepY],
    [-stepX, stepY],
    [stepX, -stepY],
    [-stepX, -stepY],
    [0, stepY * 2],
    [stepX * 2, 0]
  ]
  for (const [dx, dy] of offsets) {
    candidates.push({
      x: Math.round(preferredPos.x + dx),
      y: Math.round(preferredPos.y + dy)
    })
  }

  for (const candidate of candidates) {
    if (!collides(candidate)) return candidate
  }

  return {
    x: Math.round(preferredPos.x + 36),
    y: Math.round(preferredPos.y + 36)
  }
}
