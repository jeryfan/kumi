// Pure math helpers for @jeryfan/kumi/canvas: transforms, port geometry, Bezier/SmoothStep paths, snapping, and marquee hits.
import { clamp } from '../../utils/index.js'
import type {
  CanvasEdgeStyle,
  CanvasNode,
  CanvasPoint,
  CanvasPortDefinition,
  CanvasPortSide,
  CanvasRect,
  CanvasSize,
  CanvasViewport,
  CanvasViewportPadding
} from './types.js'

export const DEFAULT_NODE_WIDTH = 248
export const DEFAULT_NODE_HEIGHT = 128
export const DEFAULT_CONTAINER_WIDTH = 520
export const DEFAULT_CONTAINER_HEIGHT = 320
export const CONTAINER_HEADER_HEIGHT = 96
export const CONTAINER_PADDING = 24
export const COLLAPSED_NODE_HEIGHT = 48
export const DEFAULT_MIN_ZOOM = 0.2
export const DEFAULT_MAX_ZOOM = 2.5
export const DEFAULT_GRID_SIZE = 16
export const SNAP_GUIDE_THRESHOLD = 6
export const PORT_MAGNET_RADIUS = 26

export interface PortPosition {
  readonly x: number
  readonly y: number
  readonly side: CanvasPortSide
}

export interface EdgeGeometry {
  readonly path: string
  readonly midX: number
  readonly midY: number
  readonly sourcePoint: PortPosition
  readonly targetPoint: PortPosition
}

export interface SnapGuideLine {
  readonly orientation: 'vertical' | 'horizontal'
  readonly position: number
  readonly start: number
  readonly end: number
}

export interface SnapCalculationResult {
  readonly deltaX: number
  readonly deltaY: number
  readonly guides: readonly SnapGuideLine[]
}

export function screenToWorld(
  screenPoint: CanvasPoint,
  containerRect: Pick<DOMRectReadOnly, 'left' | 'top'>,
  viewport: CanvasViewport
): CanvasPoint {
  return {
    x: (screenPoint.x - containerRect.left - viewport.x) / viewport.zoom,
    y: (screenPoint.y - containerRect.top - viewport.y) / viewport.zoom
  }
}

export function worldToScreen(worldPoint: CanvasPoint, viewport: CanvasViewport): CanvasPoint {
  return {
    x: worldPoint.x * viewport.zoom + viewport.x,
    y: worldPoint.y * viewport.zoom + viewport.y
  }
}

export function zoomViewportAtPoint(
  viewport: CanvasViewport,
  nextZoom: number,
  anchorLocal: CanvasPoint,
  minZoom: number = DEFAULT_MIN_ZOOM,
  maxZoom: number = DEFAULT_MAX_ZOOM
): CanvasViewport {
  const clampedZoom = Math.round(clamp(nextZoom, minZoom, maxZoom) * 1000) / 1000
  const worldX = (anchorLocal.x - viewport.x) / viewport.zoom
  const worldY = (anchorLocal.y - viewport.y) / viewport.zoom
  return {
    x: anchorLocal.x - worldX * clampedZoom,
    y: anchorLocal.y - worldY * clampedZoom,
    zoom: clampedZoom
  }
}

export function getNodeSize(
  node: CanvasNode,
  measuredSizes?: Readonly<Record<string, CanvasSize>>
): CanvasSize {
  const measured = measuredSizes?.[node.id]
  const fallbackWidth = node.variant === 'container' ? DEFAULT_CONTAINER_WIDTH : DEFAULT_NODE_WIDTH
  const fallbackHeight =
    node.variant === 'container' ? DEFAULT_CONTAINER_HEIGHT : DEFAULT_NODE_HEIGHT
  const width = node.width ?? measured?.width ?? fallbackWidth
  const height = node.collapsed
    ? Math.min(measured?.height ?? COLLAPSED_NODE_HEIGHT, 64)
    : (node.height ?? measured?.height ?? fallbackHeight)
  return { width, height }
}

export function getNodeRect(
  node: CanvasNode,
  measuredSizes?: Readonly<Record<string, CanvasSize>>
): CanvasRect {
  const size = getNodeSize(node, measuredSizes)
  return {
    x: node.position.x,
    y: node.position.y,
    width: size.width,
    height: size.height
  }
}

export function getNodesBoundingRect(
  nodes: readonly CanvasNode[],
  measuredSizes?: Readonly<Record<string, CanvasSize>>
): CanvasRect | null {
  if (nodes.length === 0) return null
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  for (const node of nodes) {
    const rect = getNodeRect(node, measuredSizes)
    minX = Math.min(minX, rect.x)
    minY = Math.min(minY, rect.y)
    maxX = Math.max(maxX, rect.x + rect.width)
    maxY = Math.max(maxY, rect.y + rect.height)
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY)
  }
}

export function resolveViewportSafeArea(
  containerSize: CanvasSize,
  viewportPadding?: CanvasViewportPadding
): CanvasRect {
  const left = Math.max(0, viewportPadding?.left ?? 0)
  const right = Math.max(0, viewportPadding?.right ?? 0)
  const top = Math.max(0, viewportPadding?.top ?? 0)
  const bottom = Math.max(0, viewportPadding?.bottom ?? 0)
  const width = Math.max(80, containerSize.width - left - right)
  const height = Math.max(80, containerSize.height - top - bottom)
  const x =
    left + right < containerSize.width ? left : Math.max(0, (containerSize.width - width) / 2)
  const y =
    top + bottom < containerSize.height ? top : Math.max(0, (containerSize.height - height) / 2)
  return { x, y, width, height }
}

export function computeFitViewport(
  bounds: CanvasRect,
  containerSize: CanvasSize,
  options?: {
    readonly padding?: number
    readonly viewportPadding?: CanvasViewportPadding
    readonly minZoom?: number
    readonly maxZoom?: number
  }
): CanvasViewport {
  const safe = resolveViewportSafeArea(containerSize, options?.viewportPadding)
  const padding = options?.padding ?? 56
  const minZoom = options?.minZoom ?? DEFAULT_MIN_ZOOM
  const maxZoom = options?.maxZoom ?? 1.15
  const availW = Math.max(80, safe.width - padding * 2)
  const availH = Math.max(80, safe.height - padding * 2)
  const rawZoom = Math.min(availW / bounds.width, availH / bounds.height)
  const zoom = Math.round(clamp(rawZoom, minZoom, maxZoom) * 1000) / 1000
  const x = safe.x + (safe.width - bounds.width * zoom) / 2 - bounds.x * zoom
  const y = safe.y + (safe.height - bounds.height * zoom) / 2 - bounds.y * zoom
  return { x, y, zoom }
}

export function resolvePortSide(
  port: CanvasPortDefinition,
  kind: 'input' | 'output'
): CanvasPortSide {
  if (port.side) return port.side
  return kind === 'input' ? 'left' : 'right'
}

export function getPortWorldPosition(
  node: CanvasNode,
  portId: string,
  kind: 'input' | 'output',
  measuredSizes?: Readonly<Record<string, CanvasSize>>,
  measuredPortOffsets?: Readonly<Record<string, CanvasPoint>>
): PortPosition {
  const ports = kind === 'input' ? (node.inputs ?? []) : (node.outputs ?? [])
  const portIndex = Math.max(
    0,
    ports.findIndex((item) => item.id === portId)
  )
  const port = ports[portIndex]
  const side: CanvasPortSide = port
    ? resolvePortSide(port, kind)
    : kind === 'input'
      ? 'left'
      : 'right'

  const offsetKey = `${node.id}:${kind}:${portId}`
  const measuredOffset = measuredPortOffsets?.[offsetKey]
  if (measuredOffset) {
    return {
      x: node.position.x + measuredOffset.x,
      y: node.position.y + measuredOffset.y,
      side
    }
  }

  const size = getNodeSize(node, measuredSizes)
  const sameSidePorts = ports.filter((item) => resolvePortSide(item, kind) === side)
  const sideIndex = Math.max(
    0,
    sameSidePorts.findIndex((item) => item.id === portId)
  )
  const totalOnSide = Math.max(1, sameSidePorts.length)

  if (side === 'left' || side === 'right') {
    const x = side === 'left' ? node.position.x : node.position.x + size.width
    if (node.collapsed || totalOnSide === 1) {
      return {
        x,
        y: node.position.y + Math.min(24, size.height / 2),
        side
      }
    }
    const startY = Math.min(size.height - 16, 56)
    const span = Math.max(24, size.height - startY - 16)
    const step = totalOnSide > 1 ? span / (totalOnSide - 1) : 0
    return {
      x,
      y: node.position.y + startY + sideIndex * step,
      side
    }
  }

  const y = side === 'top' ? node.position.y : node.position.y + size.height
  const ratio = (sideIndex + 1) / (totalOnSide + 1)
  return {
    x: node.position.x + size.width * ratio,
    y,
    side
  }
}

function getControlVector(side: CanvasPortSide, distance: number): CanvasPoint {
  switch (side) {
    case 'right':
      return { x: distance, y: 0 }
    case 'left':
      return { x: -distance, y: 0 }
    case 'bottom':
      return { x: 0, y: distance }
    case 'top':
      return { x: 0, y: -distance }
  }
}

export function computeEdgeGeometry(
  sourcePoint: PortPosition,
  targetPoint: PortPosition,
  style: CanvasEdgeStyle = 'bezier'
): EdgeGeometry {
  if (style === 'smoothstep') {
    return computeSmoothStepEdge(sourcePoint, targetPoint)
  }

  const dx = targetPoint.x - sourcePoint.x
  const dy = targetPoint.y - sourcePoint.y
  const straightDist = Math.hypot(dx, dy)
  const isBackwardHorizontal =
    (sourcePoint.side === 'right' && targetPoint.side === 'left' && dx < 0) ||
    (sourcePoint.side === 'left' && targetPoint.side === 'right' && dx > 0)

  if (isBackwardHorizontal) {
    // Route loop-back horizontal edges smoothly around/underneath nodes via two C1-continuous cubic segments.
    const outDir = sourcePoint.side === 'right' ? 1 : -1
    const inDir = targetPoint.side === 'left' ? -1 : 1
    const stub = clamp(44 + Math.abs(dx) * 0.05, 44, 72)
    const midX = (sourcePoint.x + targetPoint.x) / 2
    const clearance = clamp(96 + Math.abs(dx) * 0.08, 96, 168)
    const midY =
      Math.abs(dy) >= 120
        ? (sourcePoint.y + targetPoint.y) / 2
        : dy > 32
          ? Math.max(sourcePoint.y, targetPoint.y) + clearance
          : Math.min(sourcePoint.y, targetPoint.y) - clearance

    const c1x = sourcePoint.x + outDir * stub
    const c1y = sourcePoint.y
    const c2x = sourcePoint.x + outDir * stub
    const c2y = midY
    const c3x = targetPoint.x + inDir * stub
    const c3y = midY
    const c4x = targetPoint.x + inDir * stub
    const c4y = targetPoint.y

    const path = `M ${formatCoord(sourcePoint.x)} ${formatCoord(sourcePoint.y)} C ${formatCoord(c1x)} ${formatCoord(c1y)}, ${formatCoord(c2x)} ${formatCoord(c2y)}, ${formatCoord(midX)} ${formatCoord(midY)} C ${formatCoord(c3x)} ${formatCoord(c3y)}, ${formatCoord(c4x)} ${formatCoord(c4y)}, ${formatCoord(targetPoint.x)} ${formatCoord(targetPoint.y)}`
    return { path, midX, midY, sourcePoint, targetPoint }
  }

  const curvature = clamp(Math.max(Math.abs(dx) * 0.45, straightDist * 0.3), 36, 175)
  const c1Vec = getControlVector(sourcePoint.side, curvature)
  const c2Vec = getControlVector(targetPoint.side, curvature)
  const c1x = sourcePoint.x + c1Vec.x
  const c1y = sourcePoint.y + c1Vec.y
  const c2x = targetPoint.x + c2Vec.x
  const c2y = targetPoint.y + c2Vec.y

  // Cubic Bezier midpoint at t = 0.5: 0.125*P0 + 0.375*P1 + 0.375*P2 + 0.125*P3
  const midX = 0.125 * sourcePoint.x + 0.375 * c1x + 0.375 * c2x + 0.125 * targetPoint.x
  const midY = 0.125 * sourcePoint.y + 0.375 * c1y + 0.375 * c2y + 0.125 * targetPoint.y

  const path = `M ${formatCoord(sourcePoint.x)} ${formatCoord(sourcePoint.y)} C ${formatCoord(c1x)} ${formatCoord(c1y)}, ${formatCoord(c2x)} ${formatCoord(c2y)}, ${formatCoord(targetPoint.x)} ${formatCoord(targetPoint.y)}`
  return { path, midX, midY, sourcePoint, targetPoint }
}

function computeSmoothStepEdge(source: PortPosition, target: PortPosition): EdgeGeometry {
  const stub = 24
  const startVec = getControlVector(source.side, stub)
  const endVec = getControlVector(target.side, stub)

  const p0: CanvasPoint = { x: source.x, y: source.y }
  const p1: CanvasPoint = { x: source.x + startVec.x, y: source.y + startVec.y }
  const p4: CanvasPoint = { x: target.x + endVec.x, y: target.y + endVec.y }
  const p5: CanvasPoint = { x: target.x, y: target.y }

  const isHorizontal =
    (source.side === 'left' || source.side === 'right') &&
    (target.side === 'left' || target.side === 'right')

  let waypoints: readonly CanvasPoint[]
  if (isHorizontal) {
    const dx = target.x - source.x
    const dy = target.y - source.y
    const isForwardRight = source.side === 'right' && target.side === 'left' && dx >= 0
    const isForwardLeft = source.side === 'left' && target.side === 'right' && dx <= 0
    if (isForwardRight || isForwardLeft) {
      if ((source.side === 'right' && p4.x >= p1.x) || (source.side === 'left' && p4.x <= p1.x)) {
        const midX = (p1.x + p4.x) / 2
        waypoints = [p0, p1, { x: midX, y: p1.y }, { x: midX, y: p4.y }, p4, p5]
      } else {
        const midX = (p0.x + p5.x) / 2
        waypoints = [p0, { x: midX, y: p0.y }, { x: midX, y: p5.y }, p5]
      }
    } else {
      const routeY =
        Math.abs(dy) >= 120
          ? (p1.y + p4.y) / 2
          : dy > 32
            ? Math.max(p1.y, p4.y) + 96
            : Math.min(p1.y, p4.y) - 96
      waypoints = [p0, p1, { x: p1.x, y: routeY }, { x: p4.x, y: routeY }, p4, p5]
    }
  } else {
    const midY = (p1.y + p4.y) / 2
    waypoints = [p0, p1, { x: p1.x, y: midY }, { x: p4.x, y: midY }, p4, p5]
  }

  const simplified = deduplicateWaypoints(waypoints)
  const path = buildRoundedPolylinePath(simplified, 10)
  const mid = getPolylineMidpoint(simplified)

  return {
    path,
    midX: mid.x,
    midY: mid.y,
    sourcePoint: source,
    targetPoint: target
  }
}

function deduplicateWaypoints(points: readonly CanvasPoint[]): CanvasPoint[] {
  const out: CanvasPoint[] = []
  for (const pt of points) {
    const prev = out[out.length - 1]
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.5) {
      out.push(pt)
    }
  }
  return out
}

function buildRoundedPolylinePath(points: readonly CanvasPoint[], radius: number): string {
  const first = points[0]
  if (!first) return ''
  if (points.length === 1) return `M ${formatCoord(first.x)} ${formatCoord(first.y)}`

  const cmds: string[] = [`M ${formatCoord(first.x)} ${formatCoord(first.y)}`]
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1]
    const curr = points[i]
    const next = points[i + 1]
    if (!prev || !curr || !next) continue

    const v1x = prev.x - curr.x
    const v1y = prev.y - curr.y
    const v2x = next.x - curr.x
    const v2y = next.y - curr.y
    const len1 = Math.hypot(v1x, v1y)
    const len2 = Math.hypot(v2x, v2y)

    if (len1 < 1 || len2 < 1) {
      cmds.push(`L ${formatCoord(curr.x)} ${formatCoord(curr.y)}`)
      continue
    }

    const r = Math.min(radius, len1 / 2, len2 / 2)
    const startX = curr.x + (v1x / len1) * r
    const startY = curr.y + (v1y / len1) * r
    const endX = curr.x + (v2x / len2) * r
    const endY = curr.y + (v2y / len2) * r

    cmds.push(`L ${formatCoord(startX)} ${formatCoord(startY)}`)
    cmds.push(
      `Q ${formatCoord(curr.x)} ${formatCoord(curr.y)} ${formatCoord(endX)} ${formatCoord(endY)}`
    )
  }

  const last = points[points.length - 1]
  if (last) {
    cmds.push(`L ${formatCoord(last.x)} ${formatCoord(last.y)}`)
  }
  return cmds.join(' ')
}

function getPolylineMidpoint(points: readonly CanvasPoint[]): CanvasPoint {
  const first = points[0]
  if (!first) return { x: 0, y: 0 }
  if (points.length === 1) return first

  let totalLen = 0
  const segments: Array<{
    readonly a: CanvasPoint
    readonly b: CanvasPoint
    readonly len: number
  }> = []
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (!a || !b) continue
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    segments.push({ a, b, len })
    totalLen += len
  }

  const half = totalLen / 2
  let walked = 0
  for (const seg of segments) {
    if (walked + seg.len >= half && seg.len > 0) {
      const ratio = (half - walked) / seg.len
      return {
        x: seg.a.x + (seg.b.x - seg.a.x) * ratio,
        y: seg.a.y + (seg.b.y - seg.a.y) * ratio
      }
    }
    walked += seg.len
  }
  return points[points.length - 1] ?? first
}

export function rectsIntersect(a: CanvasRect, b: CanvasRect): boolean {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  )
}

export function normalizeRect(a: CanvasPoint, b: CanvasPoint): CanvasRect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y)
  }
}

export function snapPointToGrid(point: CanvasPoint, gridSize: number): CanvasPoint {
  if (gridSize <= 1) return point
  return {
    x: Math.round(point.x / gridSize) * gridSize,
    y: Math.round(point.y / gridSize) * gridSize
  }
}

export function computeAlignmentSnap(
  movingRect: CanvasRect,
  otherRects: readonly CanvasRect[],
  threshold: number = SNAP_GUIDE_THRESHOLD
): SnapCalculationResult {
  const movingX = [
    movingRect.x,
    movingRect.x + movingRect.width / 2,
    movingRect.x + movingRect.width
  ]
  const movingY = [
    movingRect.y,
    movingRect.y + movingRect.height / 2,
    movingRect.y + movingRect.height
  ]

  let bestDx = 0
  let bestDistX = threshold + 1
  let bestSnapX: number | null = null
  let bestMatchRectX: CanvasRect | null = null

  let bestDy = 0
  let bestDistY = threshold + 1
  let bestSnapY: number | null = null
  let bestMatchRectY: CanvasRect | null = null

  for (const target of otherRects) {
    const targetX = [target.x, target.x + target.width / 2, target.x + target.width]
    for (const mx of movingX) {
      for (const tx of targetX) {
        const diff = tx - mx
        const dist = Math.abs(diff)
        if (dist <= threshold && dist < bestDistX) {
          bestDistX = dist
          bestDx = diff
          bestSnapX = tx
          bestMatchRectX = target
        }
      }
    }

    const targetY = [target.y, target.y + target.height / 2, target.y + target.height]
    for (const my of movingY) {
      for (const ty of targetY) {
        const diff = ty - my
        const dist = Math.abs(diff)
        if (dist <= threshold && dist < bestDistY) {
          bestDistY = dist
          bestDy = diff
          bestSnapY = ty
          bestMatchRectY = target
        }
      }
    }
  }

  const guides: SnapGuideLine[] = []
  if (bestSnapX !== null && bestMatchRectX !== null) {
    const snappedTop = movingRect.y + bestDy
    const snappedBottom = snappedTop + movingRect.height
    guides.push({
      orientation: 'vertical',
      position: bestSnapX,
      start: Math.min(snappedTop, bestMatchRectX.y) - 24,
      end: Math.max(snappedBottom, bestMatchRectX.y + bestMatchRectX.height) + 24
    })
  }
  if (bestSnapY !== null && bestMatchRectY !== null) {
    const snappedLeft = movingRect.x + bestDx
    const snappedRight = snappedLeft + movingRect.width
    guides.push({
      orientation: 'horizontal',
      position: bestSnapY,
      start: Math.min(snappedLeft, bestMatchRectY.x) - 24,
      end: Math.max(snappedRight, bestMatchRectY.x + bestMatchRectY.width) + 24
    })
  }

  return { deltaX: bestDx, deltaY: bestDy, guides }
}

function formatCoord(value: number): string {
  return String(Math.round(value * 100) / 100)
}
