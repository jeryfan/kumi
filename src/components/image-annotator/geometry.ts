// Pure, server-safe normalized geometry, SVG path builders, hit-testing, translation, and undo/redo history helpers for ImageAnnotator.
import { clamp } from '../../utils/index.js'
import type { ImageAnnotation, NormalizedBounds, NormalizedPoint, PinAnnotation } from './types.js'

export const SVG_VIEWBOX_SIZE = 1000
export const MIN_RECT_SIZE = 0.008
export const MIN_ARROW_LENGTH = 0.012
export const MIN_FREEHAND_POINTS = 2
export const MIN_FREEHAND_POINT_DELTA = 0.003
export const MAX_HISTORY_ENTRIES = 100

export interface ArrowSvgGeometry {
  readonly shaftPath: string
  readonly headPath: string
  readonly lineX2: number
  readonly lineY2: number
}

export interface AnnotationHistoryState {
  readonly past: readonly (readonly ImageAnnotation[])[]
  readonly present: readonly ImageAnnotation[]
  readonly future: readonly (readonly ImageAnnotation[])[]
}

export function clampNormalized(value: number): number {
  return clamp(value, 0, 1)
}

export function clampPoint(point: NormalizedPoint): NormalizedPoint {
  return {
    x: clampNormalized(point.x),
    y: clampNormalized(point.y)
  }
}

export function toViewBoxCoord(normalized: number): number {
  return roundCoord(clampNormalized(normalized) * SVG_VIEWBOX_SIZE)
}

export function clientPointToNormalized(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>
): NormalizedPoint {
  if (rect.width <= 0 || rect.height <= 0) {
    return { x: 0, y: 0 }
  }
  return {
    x: roundNormalized(clampNormalized((clientX - rect.left) / rect.width)),
    y: roundNormalized(clampNormalized((clientY - rect.top) / rect.height))
  }
}

export function normalizeRect(start: NormalizedPoint, end: NormalizedPoint): NormalizedBounds {
  const s = clampPoint(start)
  const e = clampPoint(end)
  const x = roundNormalized(Math.min(s.x, e.x))
  const y = roundNormalized(Math.min(s.y, e.y))
  const width = roundNormalized(Math.abs(e.x - s.x))
  const height = roundNormalized(Math.abs(e.y - s.y))
  return { x, y, width, height }
}

export function getAnnotationBounds(annotation: ImageAnnotation): NormalizedBounds {
  switch (annotation.type) {
    case 'rect':
      return {
        x: clampNormalized(annotation.x),
        y: clampNormalized(annotation.y),
        width: clamp(annotation.width, 0, 1),
        height: clamp(annotation.height, 0, 1)
      }
    case 'arrow': {
      const minX = clampNormalized(Math.min(annotation.x1, annotation.x2))
      const maxX = clampNormalized(Math.max(annotation.x1, annotation.x2))
      const minY = clampNormalized(Math.min(annotation.y1, annotation.y2))
      const maxY = clampNormalized(Math.max(annotation.y1, annotation.y2))
      return {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY
      }
    }
    case 'pin':
      return {
        x: clampNormalized(annotation.x),
        y: clampNormalized(annotation.y),
        width: 0,
        height: 0
      }
    case 'freehand': {
      if (annotation.points.length === 0) {
        return { x: 0, y: 0, width: 0, height: 0 }
      }
      let minX = 1
      let minY = 1
      let maxX = 0
      let maxY = 0
      for (const pt of annotation.points) {
        const cx = clampNormalized(pt.x)
        const cy = clampNormalized(pt.y)
        if (cx < minX) minX = cx
        if (cy < minY) minY = cy
        if (cx > maxX) maxX = cx
        if (cy > maxY) maxY = cy
      }
      return {
        x: minX,
        y: minY,
        width: Math.max(0, maxX - minX),
        height: Math.max(0, maxY - minY)
      }
    }
  }
}

export function getAnnotationAnchorPoint(annotation: ImageAnnotation): NormalizedPoint {
  switch (annotation.type) {
    case 'pin':
      return clampPoint({ x: annotation.x, y: annotation.y })
    case 'rect':
      return clampPoint({
        x: annotation.x + annotation.width,
        y: annotation.y
      })
    case 'arrow':
      return clampPoint({
        x: (annotation.x1 + annotation.x2) / 2,
        y: (annotation.y1 + annotation.y2) / 2
      })
    case 'freehand': {
      const bounds = getAnnotationBounds(annotation)
      return clampPoint({
        x: bounds.x + bounds.width / 2,
        y: bounds.y
      })
    }
  }
}

export function distanceToSegment(
  point: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint
): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  if (lengthSq === 0) {
    return Math.hypot(point.x - a.x, point.y - a.y)
  }
  const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq, 0, 1)
  const projX = a.x + t * dx
  const projY = a.y + t * dy
  return Math.hypot(point.x - projX, point.y - projY)
}

export function isPointNearAnnotation(
  point: NormalizedPoint,
  annotation: ImageAnnotation,
  tolerance = 0.025
): boolean {
  switch (annotation.type) {
    case 'pin':
      return Math.hypot(point.x - annotation.x, point.y - annotation.y) <= tolerance
    case 'rect': {
      const withinOuter =
        point.x >= annotation.x - tolerance &&
        point.x <= annotation.x + annotation.width + tolerance &&
        point.y >= annotation.y - tolerance &&
        point.y <= annotation.y + annotation.height + tolerance
      return withinOuter
    }
    case 'arrow':
      return (
        distanceToSegment(
          point,
          { x: annotation.x1, y: annotation.y1 },
          { x: annotation.x2, y: annotation.y2 }
        ) <= tolerance
      )
    case 'freehand': {
      const { points } = annotation
      if (points.length === 0) return false
      if (points.length === 1) {
        const only = points[0]
        return only ? Math.hypot(point.x - only.x, point.y - only.y) <= tolerance : false
      }
      for (let i = 1; i < points.length; i += 1) {
        const prev = points[i - 1]
        const curr = points[i]
        if (prev && curr && distanceToSegment(point, prev, curr) <= tolerance) {
          return true
        }
      }
      return false
    }
  }
}

export function findHitAnnotation(
  point: NormalizedPoint,
  annotations: readonly ImageAnnotation[],
  tolerance = 0.025
): ImageAnnotation | null {
  for (let i = annotations.length - 1; i >= 0; i -= 1) {
    const candidate = annotations[i]
    if (candidate && isPointNearAnnotation(point, candidate, tolerance)) {
      return candidate
    }
  }
  return null
}

/**
 * Builds crisp proportional SVG shaft and arrowhead paths inside the 0..1000 viewBox.
 * Passing `aspectRatio` (image width / height) keeps arrowhead angles visually symmetric
 * even when the SVG stretches with `preserveAspectRatio="none"` across non-square images.
 */
export function buildArrowGeometry(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strokeWidth = 3,
  aspectRatio = 1
): ArrowSvgGeometry {
  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1
  const sx1 = clampNormalized(x1) * SVG_VIEWBOX_SIZE
  const sy1 = clampNormalized(y1) * SVG_VIEWBOX_SIZE
  const sx2 = clampNormalized(x2) * SVG_VIEWBOX_SIZE
  const sy2 = clampNormalized(y2) * SVG_VIEWBOX_SIZE

  // Compute direction and head wings in isotropic space so aspect distortion cancels out.
  const isoDx = (sx2 - sx1) * safeAspect
  const isoDy = sy2 - sy1
  const isoLength = Math.hypot(isoDx, isoDy)

  if (isoLength < 0.5) {
    return { shaftPath: '', headPath: '', lineX2: roundCoord(sx2), lineY2: roundCoord(sy2) }
  }

  const ux = isoDx / isoLength
  const uy = isoDy / isoLength

  const desiredHeadLen = 14 + clamp(strokeWidth, 1, 12) * 4.5
  const headLen = Math.min(desiredHeadLen, isoLength * 0.44)
  const headHalfWidth = headLen * 0.52

  // Pull the shaft tip slightly inside the arrowhead base so rounded stroke caps never poke through.
  const shaftRetract = headLen * 0.68
  const baseIsoX = sx2 * safeAspect - ux * headLen
  const baseIsoY = sy2 - uy * headLen

  const shaftEndIsoX = sx2 * safeAspect - ux * shaftRetract
  const shaftEndIsoY = sy2 - uy * shaftRetract

  const perpX = -uy
  const perpY = ux

  const leftIsoX = baseIsoX + perpX * headHalfWidth
  const leftIsoY = baseIsoY + perpY * headHalfWidth
  const rightIsoX = baseIsoX - perpX * headHalfWidth
  const rightIsoY = baseIsoY - perpY * headHalfWidth

  const tipX = roundCoord(sx2)
  const tipY = roundCoord(sy2)
  const leftX = roundCoord(leftIsoX / safeAspect)
  const leftY = roundCoord(leftIsoY)
  const rightX = roundCoord(rightIsoX / safeAspect)
  const rightY = roundCoord(rightIsoY)
  const lineX2 = roundCoord(shaftEndIsoX / safeAspect)
  const lineY2 = roundCoord(shaftEndIsoY)

  const shaftPath = `M ${roundCoord(sx1)} ${roundCoord(sy1)} L ${lineX2} ${lineY2}`
  const headPath = `M ${tipX} ${tipY} L ${leftX} ${leftY} L ${rightX} ${rightY} Z`

  return { shaftPath, headPath, lineX2, lineY2 }
}

/**
 * Builds a smooth quadratic Bézier SVG path in 0..1000 viewBox space from normalized points.
 */
export function buildFreehandPath(points: readonly NormalizedPoint[]): string {
  if (points.length === 0) return ''

  const first = points[0]
  if (!first) return ''

  const x0 = toViewBoxCoord(first.x)
  const y0 = toViewBoxCoord(first.y)

  if (points.length === 1) {
    return `M ${x0} ${y0} L ${x0} ${y0}`
  }

  if (points.length === 2) {
    const second = points[1]
    if (!second) return `M ${x0} ${y0}`
    return `M ${x0} ${y0} L ${toViewBoxCoord(second.x)} ${toViewBoxCoord(second.y)}`
  }

  const segments: string[] = [`M ${x0} ${y0}`]

  for (let i = 1; i < points.length - 1; i += 1) {
    const curr = points[i]
    const next = points[i + 1]
    if (!curr || !next) continue
    const cx = toViewBoxCoord(curr.x)
    const cy = toViewBoxCoord(curr.y)
    const midX = roundCoord((cx + toViewBoxCoord(next.x)) / 2)
    const midY = roundCoord((cy + toViewBoxCoord(next.y)) / 2)
    segments.push(`Q ${cx} ${cy} ${midX} ${midY}`)
  }

  const last = points[points.length - 1]
  if (last) {
    segments.push(`L ${toViewBoxCoord(last.x)} ${toViewBoxCoord(last.y)}`)
  }

  return segments.join(' ')
}

/**
 * Translates an annotation by `(dx, dy)` while clamping the delta so its entire bounding box
 * remains strictly within `[0..1]`, preserving shape proportions at canvas edges.
 */
export function translateAnnotation<T extends ImageAnnotation>(
  annotation: T,
  dx: number,
  dy: number
): T {
  const bounds = getAnnotationBounds(annotation)
  const safeDx = clamp(dx, -bounds.x, 1 - (bounds.x + bounds.width))
  const safeDy = clamp(dy, -bounds.y, 1 - (bounds.y + bounds.height))

  switch (annotation.type) {
    case 'rect': {
      const next = {
        ...annotation,
        x: roundNormalized(clampNormalized(annotation.x + safeDx)),
        y: roundNormalized(clampNormalized(annotation.y + safeDy))
      }
      // Why: TypeScript cannot narrow generic `T` inside a discriminated union switch return.
      return next as T
    }
    case 'arrow': {
      const next = {
        ...annotation,
        x1: roundNormalized(clampNormalized(annotation.x1 + safeDx)),
        y1: roundNormalized(clampNormalized(annotation.y1 + safeDy)),
        x2: roundNormalized(clampNormalized(annotation.x2 + safeDx)),
        y2: roundNormalized(clampNormalized(annotation.y2 + safeDy))
      }
      // Why: TypeScript cannot narrow generic `T` inside a discriminated union switch return.
      return next as T
    }
    case 'pin': {
      const next = {
        ...annotation,
        x: roundNormalized(clampNormalized(annotation.x + safeDx)),
        y: roundNormalized(clampNormalized(annotation.y + safeDy))
      }
      // Why: TypeScript cannot narrow generic `T` inside a discriminated union switch return.
      return next as T
    }
    case 'freehand': {
      const next = {
        ...annotation,
        points: annotation.points.map((pt) => ({
          x: roundNormalized(clampNormalized(pt.x + safeDx)),
          y: roundNormalized(clampNormalized(pt.y + safeDy))
        }))
      }
      // Why: TypeScript cannot narrow generic `T` inside a discriminated union switch return.
      return next as T
    }
  }
}

export function getPinDisplayNumber(
  pin: PinAnnotation,
  annotations: readonly ImageAnnotation[]
): number {
  if (typeof pin.index === 'number' && Number.isFinite(pin.index) && pin.index >= 1) {
    return Math.floor(pin.index)
  }
  let ordinal = 0
  for (const item of annotations) {
    if (item.type === 'pin') {
      ordinal += 1
      if (item.id === pin.id) return ordinal
    }
  }
  return ordinal + 1
}

export function getNextPinIndex(annotations: readonly ImageAnnotation[]): number {
  let maxIndex = 0
  let pinCount = 0
  for (const item of annotations) {
    if (item.type === 'pin') {
      pinCount += 1
      if (typeof item.index === 'number' && Number.isFinite(item.index) && item.index > maxIndex) {
        maxIndex = Math.floor(item.index)
      }
    }
  }
  return Math.max(maxIndex, pinCount) + 1
}

export function createAnnotationId(
  type: ImageAnnotation['type'],
  existing: readonly ImageAnnotation[]
): string {
  const used = new Set(existing.map((item) => item.id))
  let seq = existing.length + 1
  let candidate = `${type}-${seq}`
  while (used.has(candidate)) {
    seq += 1
    candidate = `${type}-${seq}`
  }
  return candidate
}

export function createAnnotationHistory(
  initial: readonly ImageAnnotation[]
): AnnotationHistoryState {
  return {
    past: [],
    present: initial,
    future: []
  }
}

export function pushAnnotationHistory(
  history: AnnotationHistoryState,
  next: readonly ImageAnnotation[],
  maxEntries = MAX_HISTORY_ENTRIES
): AnnotationHistoryState {
  const nextPast = [...history.past, history.present]
  const trimmedPast =
    nextPast.length > maxEntries ? nextPast.slice(nextPast.length - maxEntries) : nextPast
  return {
    past: trimmedPast,
    present: next,
    future: []
  }
}

export function undoAnnotationHistory(history: AnnotationHistoryState): AnnotationHistoryState {
  if (history.past.length === 0) return history
  const previous = history.past[history.past.length - 1]
  if (!previous) return history
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future]
  }
}

export function redoAnnotationHistory(history: AnnotationHistoryState): AnnotationHistoryState {
  if (history.future.length === 0) return history
  const next = history.future[0]
  if (!next) return history
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1)
  }
}

function roundCoord(value: number): number {
  return Math.round(value * 100) / 100
}

function roundNormalized(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}
