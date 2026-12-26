// Interactive SVG minimap for @jeryfan/kumi/workflow with click/drag viewport navigation.
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import { cx } from '../../utils/index.js'
import { getNodeRect, getNodesBoundingRect } from './geometry.js'
import type {
  WorkflowEdge,
  WorkflowLabels,
  WorkflowNode,
  WorkflowRect,
  WorkflowSize,
  WorkflowSlot,
  WorkflowViewport
} from './types.js'

const MINIMAP_PADDING = 140

export interface CanvasMinimapProps {
  readonly nodes: readonly WorkflowNode[]
  readonly edges: readonly WorkflowEdge[]
  readonly selectedNodeIds: readonly string[]
  readonly viewport: WorkflowViewport
  readonly containerSize: WorkflowSize
  readonly measuredSizes: Readonly<Record<string, WorkflowSize>>
  readonly labels: WorkflowLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<WorkflowSlot, string>>
  readonly onPanToWorldCenter: (worldX: number, worldY: number) => void
}

export const CanvasMinimap = memo(function CanvasMinimap({
  nodes,
  edges,
  selectedNodeIds,
  viewport,
  containerSize,
  measuredSizes,
  labels,
  unstyled,
  classNames,
  onPanToWorldCenter
}: CanvasMinimapProps): ReactNode {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const draggingPointerIdRef = useRef<number | null>(null)
  const dragSceneBoundsRef = useRef<WorkflowRect | null>(null)

  const selectedSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds])

  const orderedNodes = useMemo(
    () =>
      nodes.toSorted((a, b) => {
        const aScore = a.variant === 'container' ? 0 : 1
        const bScore = b.variant === 'container' ? 0 : 1
        return aScore - bScore
      }),
    [nodes]
  )

  const viewWorldRect = useMemo<WorkflowRect>(() => {
    const safeZoom = Math.max(0.05, viewport.zoom)
    const width = Math.max(1, containerSize.width) / safeZoom
    const height = Math.max(1, containerSize.height) / safeZoom
    return {
      x: -viewport.x / safeZoom,
      y: -viewport.y / safeZoom,
      width,
      height
    }
  }, [viewport, containerSize])

  const sceneBounds = useMemo<WorkflowRect>(() => {
    const nodesBounds = getNodesBoundingRect(nodes, measuredSizes)
    if (!nodesBounds) {
      return {
        x: viewWorldRect.x - MINIMAP_PADDING,
        y: viewWorldRect.y - MINIMAP_PADDING,
        width: viewWorldRect.width + MINIMAP_PADDING * 2,
        height: viewWorldRect.height + MINIMAP_PADDING * 2
      }
    }
    const minX = Math.min(nodesBounds.x, viewWorldRect.x) - MINIMAP_PADDING
    const minY = Math.min(nodesBounds.y, viewWorldRect.y) - MINIMAP_PADDING
    const maxX =
      Math.max(nodesBounds.x + nodesBounds.width, viewWorldRect.x + viewWorldRect.width) +
      MINIMAP_PADDING
    const maxY =
      Math.max(nodesBounds.y + nodesBounds.height, viewWorldRect.y + viewWorldRect.height) +
      MINIMAP_PADDING
    return {
      x: minX,
      y: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY)
    }
  }, [nodes, measuredSizes, viewWorldRect])

  const nodeRectMap = useMemo(() => {
    const map = new Map<string, WorkflowRect>()
    for (const node of nodes) {
      map.set(node.id, getNodeRect(node, measuredSizes))
    }
    return map
  }, [nodes, measuredSizes])

  const panFromClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current
      if (!svg) return
      const rect = svg.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return

      const bounds = dragSceneBoundsRef.current ?? sceneBounds
      // Account for SVG preserveAspectRatio="xMidYMid meet" letterbox offsets.
      const scale = Math.min(rect.width / bounds.width, rect.height / bounds.height)
      const renderedW = bounds.width * scale
      const renderedH = bounds.height * scale
      const offsetX = (rect.width - renderedW) / 2
      const offsetY = (rect.height - renderedH) / 2

      const worldX = bounds.x + (clientX - rect.left - offsetX) / scale
      const worldY = bounds.y + (clientY - rect.top - offsetY) / scale
      onPanToWorldCenter(worldX, worldY)
    },
    [sceneBounds, onPanToWorldCenter]
  )

  const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (event.button !== 0 || draggingPointerIdRef.current !== null) return
    event.stopPropagation()
    event.preventDefault()
    draggingPointerIdRef.current = event.pointerId
    dragSceneBoundsRef.current = sceneBounds
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Why: Synthetic jsdom pointer events may not have an active pointerId for setPointerCapture.
    }
    panFromClientPoint(event.clientX, event.clientY)
  }

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (draggingPointerIdRef.current !== event.pointerId) return
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      draggingPointerIdRef.current = null
      dragSceneBoundsRef.current = null
      return
    }
    event.stopPropagation()
    panFromClientPoint(event.clientX, event.clientY)
  }

  const releaseDrag = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (draggingPointerIdRef.current !== event.pointerId) return
    draggingPointerIdRef.current = null
    dragSceneBoundsRef.current = null
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // Why: Pointer capture may already have been released on blur/cancel.
    }
  }

  return (
    <div
      role="region"
      aria-label={labels.minimapRegion}
      data-slot="minimap"
      className={cx(!unstyled && 'kumi-canvas-minimap', classNames?.minimap) || undefined}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        viewBox={`${sceneBounds.x} ${sceneBounds.y} ${sceneBounds.width} ${sceneBounds.height}`}
        preserveAspectRatio="xMidYMid meet"
        className={cx(!unstyled && 'kumi-canvas-minimap-svg') || undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={releaseDrag}
        onPointerCancel={releaseDrag}
        onLostPointerCapture={releaseDrag}
      >
        {/* Minimap container frames (behind edges and cards) */}
        {orderedNodes.map((node) => {
          if (node.variant !== 'container') return null
          const rect = nodeRectMap.get(node.id)
          if (!rect) return null
          const isSelected = selectedSet.has(node.id)
          let nodeStyle: CSSProperties | undefined
          if (node.accentColor) {
            // Why: Custom CSS variable threads host node accentColor cleanly into minimap SVG fill/stroke.
            nodeStyle = { '--_kumi-minimap-accent': node.accentColor } as CSSProperties
          }
          return (
            <rect
              key={node.id}
              x={rect.x}
              y={rect.y}
              width={rect.width}
              height={rect.height}
              rx={20}
              style={nodeStyle}
              data-variant="container"
              data-selected={isSelected ? '' : undefined}
              data-status={node.status ?? 'idle'}
              data-tone={node.tone ?? 'neutral'}
              className={cx(!unstyled && 'kumi-canvas-minimap-node') || undefined}
            />
          )
        })}

        {/* Minimap edges */}
        {edges.map((edge) => {
          const s = nodeRectMap.get(edge.source)
          const t = nodeRectMap.get(edge.target)
          if (!s || !t) return null
          return (
            <line
              key={edge.id}
              x1={s.x + s.width}
              y1={s.y + s.height / 2}
              x2={t.x}
              y2={t.y + t.height / 2}
              className={cx(!unstyled && 'kumi-canvas-minimap-edge') || undefined}
            />
          )
        })}

        {/* Minimap nodes with colored accents */}
        {orderedNodes.map((node) => {
          if (node.variant === 'container') return null
          const rect = nodeRectMap.get(node.id)
          if (!rect) return null
          const isSelected = selectedSet.has(node.id)
          const hasAccent = Boolean(node.accentColor)
          let nodeStyle: CSSProperties | undefined
          if (node.accentColor) {
            // Why: Custom CSS variable threads host node accentColor cleanly into minimap SVG fill/stroke.
            nodeStyle = { '--_kumi-minimap-accent': node.accentColor } as CSSProperties
          }
          const accentBarWidth = Math.min(28, Math.max(14, rect.width * 0.14))
          return (
            <g key={node.id} style={nodeStyle}>
              <rect
                x={rect.x}
                y={rect.y}
                width={rect.width}
                height={rect.height}
                rx={16}
                data-variant={node.variant ?? 'default'}
                data-has-accent={hasAccent ? '' : undefined}
                data-selected={isSelected ? '' : undefined}
                data-status={node.status ?? 'idle'}
                data-tone={node.tone ?? 'neutral'}
                className={cx(!unstyled && 'kumi-canvas-minimap-node') || undefined}
              />
              {node.variant !== 'note' ? (
                <rect
                  x={rect.x + 12}
                  y={rect.y + 16}
                  width={accentBarWidth}
                  height={Math.max(18, rect.height - 32)}
                  rx={6}
                  data-has-accent={hasAccent ? '' : undefined}
                  data-tone={node.tone ?? 'neutral'}
                  data-status={node.status ?? 'idle'}
                  className={cx(!unstyled && 'kumi-canvas-minimap-node-accent') || undefined}
                />
              ) : null}
            </g>
          )
        })}

        {/* Active viewport lens */}
        <rect
          x={viewWorldRect.x}
          y={viewWorldRect.y}
          width={viewWorldRect.width}
          height={viewWorldRect.height}
          rx={12}
          className={cx(!unstyled && 'kumi-canvas-minimap-lens') || undefined}
        />
      </svg>
    </div>
  )
})
