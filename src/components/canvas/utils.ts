// Pure server-safe geometry, magnetic snapping, resize, URL sanitization, history, and AI context helpers for Canvas.
import { clamp } from '../../utils/index.js'
import type {
  CanvasAiContextPayload,
  CanvasAlignGuide,
  CanvasAnchorSide,
  CanvasEdge,
  CanvasHistory,
  CanvasHistorySnapshot,
  CanvasItem,
  CanvasPoint,
  CanvasRect,
  CanvasResizeHandle,
  CanvasStickyColor,
  CanvasViewport
} from './types.js'

export interface CanvasSnapResult {
  readonly x: number
  readonly y: number
  readonly dx: number
  readonly dy: number
  readonly guides: readonly CanvasAlignGuide[]
}

export interface CanvasEdgeGeometry {
  readonly path: string
  readonly midX: number
  readonly midY: number
  readonly sourcePoint: CanvasPoint
  readonly targetPoint: CanvasPoint
  readonly sourceSide: CanvasAnchorSide
  readonly targetSide: CanvasAnchorSide
}

export const CANVAS_STICKY_COLORS: readonly CanvasStickyColor[] = [
  'amber',
  'rose',
  'sage',
  'sky',
  'violet',
  'stone'
] as const

export const CANVAS_RESIZE_HANDLES: readonly CanvasResizeHandle[] = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w'
] as const

export const CANVAS_ANCHOR_SIDES: readonly CanvasAnchorSide[] = [
  'top',
  'right',
  'bottom',
  'left'
] as const

export const CANVAS_MIN_ZOOM = 0.2
export const CANVAS_MAX_ZOOM = 3
export const CANVAS_SNAP_THRESHOLD = 6
export const CANVAS_MIN_ITEM_WIDTH = 120
export const CANVAS_MIN_ITEM_HEIGHT = 72
export const CANVAS_MIN_FRAME_WIDTH = 240
export const CANVAS_MIN_FRAME_HEIGHT = 180
export const CANVAS_MAX_HISTORY = 50

const SAFE_RASTER_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i
const RELATIVE_PATH_RE = /^(?:\/(?!\/)|\.\/|\.\.\/)/

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/**
 * Validates and normalizes URLs for Canvas images and links.
 * Allows https:, http:, safe relative paths (/, ./, ../), and safe raster data:image/(png|jpeg|webp|gif);base64,.
 * Strictly rejects javascript:, vbscript:, protocol-relative //, backslashes \, and data:image/svg+xml.
 */
export function sanitizeCanvasUrl(
  url: string | undefined,
  options?: { readonly allowDataImage?: boolean }
): string | undefined {
  if (typeof url !== 'string') return undefined
  const trimmed = url.trim()
  if (trimmed.length === 0 || hasControlChar(trimmed) || trimmed.includes('\\')) return undefined

  if (RELATIVE_PATH_RE.test(trimmed)) {
    return trimmed
  }

  const allowDataImage = options?.allowDataImage ?? true
  if (trimmed.toLowerCase().startsWith('data:')) {
    return allowDataImage && SAFE_RASTER_DATA_IMAGE_RE.test(trimmed) ? trimmed : undefined
  }

  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? trimmed : undefined
  } catch {
    // Why: malformed or scheme-less arbitrary strings should fail safely instead of throwing during render.
    return undefined
  }
}

/**
 * Validates URLs for Canvas images and links.
 * Allows https:, http:, safe relative paths (/, ./, ../), and safe raster data:image/(png|jpeg|webp|gif);base64,.
 * Strictly rejects javascript:, vbscript:, protocol-relative //, backslashes \, and data:image/svg+xml.
 */
export function isSafeCanvasUrl(
  url: string | undefined,
  options?: { readonly allowDataImage?: boolean }
): boolean {
  return sanitizeCanvasUrl(url, options) !== undefined
}

export function extractSafeDomain(href: string | undefined): string | undefined {
  const safeHref = sanitizeCanvasUrl(href, { allowDataImage: false })
  if (!safeHref || RELATIVE_PATH_RE.test(safeHref)) return undefined
  try {
    return new URL(safeHref).hostname.replace(/^www\./, '')
  } catch {
    // Why: fallback gracefully when a safe relative path cannot be parsed as an absolute URL.
    return undefined
  }
}

export { normalizeMarqueeRect, rectsIntersect } from './viewport.js'

export function getItemsInsideFrame(
  frame: CanvasItem,
  items: readonly CanvasItem[]
): readonly CanvasItem[] {
  const right = frame.x + frame.width
  const bottom = frame.y + frame.height
  return items.filter((item) => {
    if (item.id === frame.id || item.kind === 'frame') return false
    const centerX = item.x + item.width / 2
    const centerY = item.y + item.height / 2
    return centerX >= frame.x && centerX <= right && centerY >= frame.y && centerY <= bottom
  })
}

const GUIDE_OVERHANG = 14
const SNAP_EPSILON = 0.01

export function computeAlignmentSnap(
  movingRect: CanvasRect,
  siblings: readonly CanvasRect[],
  threshold: number = CANVAS_SNAP_THRESHOLD
): CanvasSnapResult {
  if (siblings.length === 0 || threshold <= 0) {
    return { x: movingRect.x, y: movingRect.y, dx: 0, dy: 0, guides: [] }
  }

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
  let bestAbsDx = threshold + 1
  let bestDy = 0
  let bestAbsDy = threshold + 1

  for (const sib of siblings) {
    const sibX = [sib.x, sib.x + sib.width / 2, sib.x + sib.width]
    for (const mx of movingX) {
      for (const sx of sibX) {
        const diff = sx - mx
        const absDiff = Math.abs(diff)
        if (absDiff <= threshold && absDiff < bestAbsDx) {
          bestAbsDx = absDiff
          bestDx = diff
        }
      }
    }

    const sibY = [sib.y, sib.y + sib.height / 2, sib.y + sib.height]
    for (const my of movingY) {
      for (const sy of sibY) {
        const diff = sy - my
        const absDiff = Math.abs(diff)
        if (absDiff <= threshold && absDiff < bestAbsDy) {
          bestAbsDy = absDiff
          bestDy = diff
        }
      }
    }
  }

  const dx = bestAbsDx <= threshold ? bestDx : 0
  const dy = bestAbsDy <= threshold ? bestDy : 0
  const snappedX = movingRect.x + dx
  const snappedY = movingRect.y + dy
  const snappedRect: CanvasRect = {
    x: snappedX,
    y: snappedY,
    width: movingRect.width,
    height: movingRect.height
  }

  const guides: CanvasAlignGuide[] = []

  if (bestAbsDx <= threshold) {
    const snappedXs = [snappedX, snappedX + snappedRect.width / 2, snappedX + snappedRect.width]
    const verticalByPos = new Map<number, { start: number; end: number }>()
    for (const sib of siblings) {
      const sibXs = [sib.x, sib.x + sib.width / 2, sib.x + sib.width]
      for (const mx of snappedXs) {
        for (const sx of sibXs) {
          if (Math.abs(mx - sx) <= SNAP_EPSILON) {
            const key = Math.round(sx * 2) / 2
            const start = Math.min(snappedRect.y, sib.y) - GUIDE_OVERHANG
            const end =
              Math.max(snappedRect.y + snappedRect.height, sib.y + sib.height) + GUIDE_OVERHANG
            const existing = verticalByPos.get(key)
            if (existing) {
              existing.start = Math.min(existing.start, start)
              existing.end = Math.max(existing.end, end)
            } else {
              verticalByPos.set(key, { start, end })
            }
          }
        }
      }
    }
    for (const [position, span] of verticalByPos) {
      guides.push({ orientation: 'vertical', position, start: span.start, end: span.end })
    }
  }

  if (bestAbsDy <= threshold) {
    const snappedYs = [snappedY, snappedY + snappedRect.height / 2, snappedY + snappedRect.height]
    const horizontalByPos = new Map<number, { start: number; end: number }>()
    for (const sib of siblings) {
      const sibYs = [sib.y, sib.y + sib.height / 2, sib.y + sib.height]
      for (const my of snappedYs) {
        for (const sy of sibYs) {
          if (Math.abs(my - sy) <= SNAP_EPSILON) {
            const key = Math.round(sy * 2) / 2
            const start = Math.min(snappedRect.x, sib.x) - GUIDE_OVERHANG
            const end =
              Math.max(snappedRect.x + snappedRect.width, sib.x + sib.width) + GUIDE_OVERHANG
            const existing = horizontalByPos.get(key)
            if (existing) {
              existing.start = Math.min(existing.start, start)
              existing.end = Math.max(existing.end, end)
            } else {
              horizontalByPos.set(key, { start, end })
            }
          }
        }
      }
    }
    for (const [position, span] of horizontalByPos) {
      guides.push({ orientation: 'horizontal', position, start: span.start, end: span.end })
    }
  }

  return { x: snappedX, y: snappedY, dx, dy, guides }
}

export function resizeRectByHandle(
  rect: CanvasRect,
  handle: CanvasResizeHandle,
  dx: number,
  dy: number,
  options?: { readonly minWidth?: number; readonly minHeight?: number }
): CanvasRect {
  const minWidth = options?.minWidth ?? CANVAS_MIN_ITEM_WIDTH
  const minHeight = options?.minHeight ?? CANVAS_MIN_ITEM_HEIGHT

  let x = rect.x
  let y = rect.y
  let width = rect.width
  let height = rect.height

  if (handle.includes('e')) {
    width = Math.max(minWidth, rect.width + dx)
  }
  if (handle.includes('w')) {
    const nextWidth = Math.max(minWidth, rect.width - dx)
    x = rect.x + (rect.width - nextWidth)
    width = nextWidth
  }
  if (handle.includes('s')) {
    height = Math.max(minHeight, rect.height + dy)
  }
  if (handle.includes('n')) {
    const nextHeight = Math.max(minHeight, rect.height - dy)
    y = rect.y + (rect.height - nextHeight)
    height = nextHeight
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  }
}

export function computeBoundingRect(items: readonly CanvasRect[]): CanvasRect | null {
  if (items.length === 0) return null
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  for (const item of items) {
    minX = Math.min(minX, item.x)
    minY = Math.min(minY, item.y)
    maxX = Math.max(maxX, item.x + item.width)
    maxY = Math.max(maxY, item.y + item.height)
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY)
  }
}

export function computeCanvasFitViewport(
  items: readonly CanvasItem[],
  containerSize: { readonly width: number; readonly height: number },
  options?: {
    readonly padding?: number
    readonly minZoom?: number
    readonly maxZoom?: number
  }
): CanvasViewport {
  const bounds = computeBoundingRect(items)
  if (!bounds || containerSize.width <= 0 || containerSize.height <= 0) {
    return { x: 0, y: 0, zoom: 1 }
  }

  const padding = options?.padding ?? 64
  const minZoom = options?.minZoom ?? CANVAS_MIN_ZOOM
  const maxZoom = options?.maxZoom ?? 1.15
  const availW = Math.max(80, containerSize.width - padding * 2)
  const availH = Math.max(80, containerSize.height - padding * 2)
  const rawZoom = Math.min(availW / bounds.width, availH / bounds.height)
  const zoom = Math.round(clamp(rawZoom, minZoom, maxZoom) * 1000) / 1000
  const x = Math.round((containerSize.width - bounds.width * zoom) / 2 - bounds.x * zoom)
  const y = Math.round((containerSize.height - bounds.height * zoom) / 2 - bounds.y * zoom)

  return { x, y, zoom }
}

export function getItemAnchorPoint(item: CanvasRect, side: CanvasAnchorSide): CanvasPoint {
  switch (side) {
    case 'top':
      return { x: item.x + item.width / 2, y: item.y }
    case 'right':
      return { x: item.x + item.width, y: item.y + item.height / 2 }
    case 'bottom':
      return { x: item.x + item.width / 2, y: item.y + item.height }
    case 'left':
      return { x: item.x, y: item.y + item.height / 2 }
  }
}

export function computeCanvasEdgePath(source: CanvasRect, target: CanvasRect): CanvasEdgeGeometry {
  const sCx = source.x + source.width / 2
  const sCy = source.y + source.height / 2
  const tCx = target.x + target.width / 2
  const tCy = target.y + target.height / 2
  const dx = tCx - sCx
  const dy = tCy - sCy

  let sourceSide: CanvasAnchorSide
  let targetSide: CanvasAnchorSide

  if (Math.abs(dx) >= Math.abs(dy)) {
    sourceSide = dx >= 0 ? 'right' : 'left'
    targetSide = dx >= 0 ? 'left' : 'right'
  } else {
    sourceSide = dy >= 0 ? 'bottom' : 'top'
    targetSide = dy >= 0 ? 'top' : 'bottom'
  }

  const sourcePoint = getItemAnchorPoint(source, sourceSide)
  const targetPoint = getItemAnchorPoint(target, targetSide)
  return buildCubicEdgeGeometry(sourcePoint, sourceSide, targetPoint, targetSide)
}

export function computeDraftEdgePath(
  sourcePoint: CanvasPoint,
  sourceSide: CanvasAnchorSide,
  cursorPoint: CanvasPoint
): string {
  const dx = cursorPoint.x - sourcePoint.x
  const dy = cursorPoint.y - sourcePoint.y
  const targetSide: CanvasAnchorSide =
    Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'left' : 'right') : dy >= 0 ? 'top' : 'bottom'
  return buildCubicEdgeGeometry(sourcePoint, sourceSide, cursorPoint, targetSide).path
}

export function findTargetItemAtWorldPoint(
  point: CanvasPoint,
  items: readonly CanvasItem[],
  excludeId: string,
  halo: number = 14
): CanvasItem | null {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]
    if (!item || item.id === excludeId || item.kind === 'frame') continue
    if (
      point.x >= item.x - halo &&
      point.x <= item.x + item.width + halo &&
      point.y >= item.y - halo &&
      point.y <= item.y + item.height + halo
    ) {
      return item
    }
  }
  return null
}

export function buildAiContextPayload(
  items: readonly CanvasItem[],
  edges: readonly CanvasEdge[],
  selectedIds?: readonly string[]
): CanvasAiContextPayload {
  const includedItems = resolveIncludedAiItems(items, selectedIds)
  const itemById = new Map<string, CanvasItem>()
  for (const item of includedItems) {
    itemById.set(item.id, item)
  }

  const relevantEdges = edges.filter(
    (edge) => itemById.has(edge.source) && itemById.has(edge.target)
  )

  const lines: string[] = [
    '# Spatial Board Context',
    '',
    `> ${includedItems.length} ${includedItems.length === 1 ? 'item' : 'items'}, ${relevantEdges.length} ${relevantEdges.length === 1 ? 'connection' : 'connections'}`
  ]

  const frames = includedItems.filter((item) => item.kind === 'frame')
  const assignedIds = new Set<string>()

  for (const frame of frames) {
    assignedIds.add(frame.id)
    const children = getItemsInsideFrame(frame, includedItems)
    lines.push('', `## Frame: ${formatItemHeading(frame)}`)
    if (frame.content?.trim()) {
      lines.push('', frame.content.trim())
    }
    for (const child of children) {
      assignedIds.add(child.id)
      appendMarkdownCard(lines, child)
    }
  }

  const standaloneItems = includedItems.filter((item) => !assignedIds.has(item.id))
  if (standaloneItems.length > 0) {
    if (frames.length > 0) {
      lines.push('', '## Standalone Items')
    }
    for (const item of standaloneItems) {
      appendMarkdownCard(lines, item)
    }
  }

  if (relevantEdges.length > 0) {
    lines.push('', '## Connections')
    for (const edge of relevantEdges) {
      const sourceItem = itemById.get(edge.source)
      const targetItem = itemById.get(edge.target)
      const sourceLabel = sourceItem ? formatItemHeading(sourceItem) : edge.source
      const targetLabel = targetItem ? formatItemHeading(targetItem) : edge.target
      const edgeSuffix = edge.label?.trim() ? ` (${edge.label.trim()})` : ''
      lines.push(`- **${sourceLabel}** -> **${targetLabel}**${edgeSuffix}`)
    }
  }

  return {
    items: includedItems,
    edges: relevantEdges,
    markdownContext: lines.join('\n').trim()
  }
}

export function createCanvasHistory(initial: CanvasHistorySnapshot): CanvasHistory {
  return {
    past: [],
    present: initial,
    future: []
  }
}

export function pushCanvasHistory(
  history: CanvasHistory,
  next: CanvasHistorySnapshot,
  maxLength: number = CANVAS_MAX_HISTORY
): CanvasHistory {
  const nextPast = [...history.past, history.present]
  const trimmedPast =
    nextPast.length > maxLength ? nextPast.slice(nextPast.length - maxLength) : nextPast
  return {
    past: trimmedPast,
    present: next,
    future: []
  }
}

export function undoCanvasHistory(history: CanvasHistory): CanvasHistory {
  if (history.past.length === 0) return history
  const previous = history.past[history.past.length - 1]
  if (!previous) return history
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future]
  }
}

export function redoCanvasHistory(history: CanvasHistory): CanvasHistory {
  if (history.future.length === 0) return history
  const next = history.future[0]
  if (!next) return history
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1)
  }
}

export function canUndoCanvasHistory(history: CanvasHistory): boolean {
  return history.past.length > 0
}

export function canRedoCanvasHistory(history: CanvasHistory): boolean {
  return history.future.length > 0
}

function buildCubicEdgeGeometry(
  sourcePoint: CanvasPoint,
  sourceSide: CanvasAnchorSide,
  targetPoint: CanvasPoint,
  targetSide: CanvasAnchorSide
): CanvasEdgeGeometry {
  const dist = Math.hypot(targetPoint.x - sourcePoint.x, targetPoint.y - sourcePoint.y)
  const offset = clamp(dist * 0.36, 36, 136)
  const c1 = applyAnchorNormal(sourcePoint, sourceSide, offset)
  const c2 = applyAnchorNormal(targetPoint, targetSide, offset)

  const midX = 0.125 * sourcePoint.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * targetPoint.x
  const midY = 0.125 * sourcePoint.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * targetPoint.y

  const path = `M ${roundCoord(sourcePoint.x)} ${roundCoord(sourcePoint.y)} C ${roundCoord(c1.x)} ${roundCoord(c1.y)}, ${roundCoord(c2.x)} ${roundCoord(c2.y)}, ${roundCoord(targetPoint.x)} ${roundCoord(targetPoint.y)}`

  return {
    path,
    midX: roundCoord(midX),
    midY: roundCoord(midY),
    sourcePoint,
    targetPoint,
    sourceSide,
    targetSide
  }
}

function applyAnchorNormal(
  point: CanvasPoint,
  side: CanvasAnchorSide,
  offset: number
): CanvasPoint {
  switch (side) {
    case 'top':
      return { x: point.x, y: point.y - offset }
    case 'right':
      return { x: point.x + offset, y: point.y }
    case 'bottom':
      return { x: point.x, y: point.y + offset }
    case 'left':
      return { x: point.x - offset, y: point.y }
  }
}

function roundCoord(value: number): number {
  return Math.round(value * 10) / 10
}

function resolveIncludedAiItems(
  items: readonly CanvasItem[],
  selectedIds?: readonly string[]
): readonly CanvasItem[] {
  if (!selectedIds || selectedIds.length === 0) return items
  const selectedSet = new Set(selectedIds)
  const includedIds = new Set<string>()

  for (const item of items) {
    if (!selectedSet.has(item.id)) continue
    includedIds.add(item.id)
    if (item.kind === 'frame') {
      for (const child of getItemsInsideFrame(item, items)) {
        includedIds.add(child.id)
      }
    }
  }

  return items.filter((item) => includedIds.has(item.id))
}

function formatItemHeading(item: CanvasItem): string {
  const title = item.title?.trim()
  if (title) return title
  return `${item.kind.charAt(0).toUpperCase()}${item.kind.slice(1)} (${item.id})`
}

function appendMarkdownCard(lines: string[], item: CanvasItem): void {
  const kindTag = item.kind.charAt(0).toUpperCase() + item.kind.slice(1)
  const colorMeta = item.color && item.kind === 'sticky' ? ` · ${item.color}` : ''
  lines.push('', `### [${kindTag}${colorMeta}] ${formatItemHeading(item)}`)

  if (item.tags && item.tags.length > 0) {
    lines.push(`Tags: ${item.tags.map((tag) => `#${tag}`).join(', ')}`)
  }

  if (item.kind === 'link') {
    const safeHref = sanitizeCanvasUrl(item.href, { allowDataImage: false })
    if (safeHref) {
      const domain = item.domain ?? extractSafeDomain(safeHref)
      lines.push(domain ? `URL: ${safeHref} (${domain})` : `URL: ${safeHref}`)
    }
  }

  if (item.kind === 'image') {
    if (item.imageAlt?.trim()) {
      lines.push(`Alt: ${item.imageAlt.trim()}`)
    }
    const safeImage = sanitizeCanvasUrl(item.imageUrl)
    if (safeImage) {
      const previewUrl = safeImage.toLowerCase().startsWith('data:')
        ? '[inline raster image]'
        : safeImage
      lines.push(`Image: ${previewUrl}`)
    }
  }

  if (item.content?.trim()) {
    lines.push('', item.content.trim())
  }
}
