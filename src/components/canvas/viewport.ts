// Shared pure infinite-canvas viewport and rectangle geometry primitives (L2 editors domain — consumed by Canvas and Workflow).
import { clamp } from '../../utils/index.js'

export interface CanvasPoint {
  readonly x: number
  readonly y: number
}

export interface CanvasRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface CanvasViewport {
  readonly x: number
  readonly y: number
  readonly zoom: number
}

export const DEFAULT_MIN_ZOOM = 0.2
export const DEFAULT_MAX_ZOOM = 2.5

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

export function rectsIntersect(a: CanvasRect, b: CanvasRect): boolean {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  )
}

export function normalizeMarqueeRect(a: CanvasPoint, b: CanvasPoint): CanvasRect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y)
  }
}
