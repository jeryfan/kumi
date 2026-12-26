// SVG edge layer, live wire preview, and searchable midpoint + / x HTML controls for @jeryfan/kumi/workflow.
import { Plus, X } from 'lucide-react'
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { cx } from '../../utils/index.js'
import { CanvasNodePicker } from './CanvasNodePicker.js'
import {
  computeEdgeGeometry,
  getPortWorldPosition,
  type EdgeGeometry,
  type PortPosition
} from './geometry.js'
import type {
  WorkflowEdge,
  WorkflowEdgeStyle,
  WorkflowLabels,
  WorkflowNode,
  WorkflowNodeCatalogItem,
  WorkflowPoint,
  WorkflowSize,
  WorkflowSlot
} from './types.js'

export interface DraftWireState {
  readonly fromNodeId: string
  readonly fromPortId: string
  readonly fromKind: 'input' | 'output'
  readonly sourcePoint: PortPosition
  readonly targetPoint: PortPosition
  readonly snappedTarget: {
    readonly nodeId: string
    readonly portId: string
  } | null
}

export interface CanvasEdgesProps {
  readonly nodes: readonly WorkflowNode[]
  readonly edges: readonly WorkflowEdge[]
  readonly selectedEdgeIds: readonly string[]
  readonly selectedNodeIds?: readonly string[]
  readonly edgeStyle: WorkflowEdgeStyle
  readonly measuredSizes: Readonly<Record<string, WorkflowSize>>
  readonly measuredPortOffsets: Readonly<Record<string, WorkflowPoint>>
  readonly draftWire: DraftWireState | null
  readonly catalog: readonly WorkflowNodeCatalogItem[]
  readonly readOnly: boolean
  readonly labels: WorkflowLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<WorkflowSlot, string>>
  readonly onSelectEdge: (edge: WorkflowEdge, additive: boolean) => void
  readonly onDeleteEdge: (edgeId: string) => void
  readonly onInsertNodeOnEdge: (edgeId: string, catalogItem: WorkflowNodeCatalogItem) => void
}

interface ComputedEdgeRender {
  readonly edge: WorkflowEdge
  readonly geometry: EdgeGeometry
  readonly selected: boolean
  readonly incidentSelected: boolean
  readonly hovered: boolean
  readonly ariaLabel: string
}

export const CanvasEdges = memo(function CanvasEdges({
  nodes,
  edges,
  selectedEdgeIds,
  selectedNodeIds,
  edgeStyle,
  measuredSizes,
  measuredPortOffsets,
  draftWire,
  catalog,
  readOnly,
  labels,
  unstyled,
  classNames,
  onSelectEdge,
  onDeleteEdge,
  onInsertNodeOnEdge
}: CanvasEdgesProps): ReactNode {
  const markerPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null)
  const [openInsertEdgeId, setOpenInsertEdgeId] = useState<string | null>(null)
  const leaveTimerRef = useRef<number | null>(null)

  const clearLeaveTimer = useCallback(() => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
  }, [])

  const handleEdgePointerEnter = useCallback(
    (edgeId: string) => {
      clearLeaveTimer()
      setHoveredEdgeId(edgeId)
    },
    [clearLeaveTimer]
  )

  const handleEdgePointerLeave = useCallback(
    (edgeId: string) => {
      clearLeaveTimer()
      leaveTimerRef.current = window.setTimeout(() => {
        leaveTimerRef.current = null
        setHoveredEdgeId((prev) => (prev === edgeId ? null : prev))
      }, 120)
    },
    [clearLeaveTimer]
  )

  useEffect(() => clearLeaveTimer, [clearLeaveTimer])

  const nodeMap = useMemo(() => {
    const map = new Map<string, WorkflowNode>()
    for (const node of nodes) map.set(node.id, node)
    return map
  }, [nodes])

  const selectedSet = useMemo(() => new Set(selectedEdgeIds), [selectedEdgeIds])
  const selectedNodeSet = useMemo(() => new Set(selectedNodeIds ?? []), [selectedNodeIds])

  const computedEdges = useMemo<readonly ComputedEdgeRender[]>(() => {
    const items: ComputedEdgeRender[] = []
    for (const edge of edges) {
      const sourceNode = nodeMap.get(edge.source)
      const targetNode = nodeMap.get(edge.target)
      if (!sourceNode || !targetNode) continue
      const sourcePoint = getPortWorldPosition(
        sourceNode,
        edge.sourcePort,
        'output',
        measuredSizes,
        measuredPortOffsets
      )
      const targetPoint = getPortWorldPosition(
        targetNode,
        edge.targetPort,
        'input',
        measuredSizes,
        measuredPortOffsets
      )
      const geometry = computeEdgeGeometry(sourcePoint, targetPoint, edgeStyle)
      const edgeLabelText = edge.label?.trim()
      const ariaLabel = edgeLabelText
        ? `Connection from ${sourceNode.title} to ${targetNode.title}: ${edgeLabelText}`
        : `Connection from ${sourceNode.title} to ${targetNode.title}`
      items.push({
        edge,
        geometry,
        selected: selectedSet.has(edge.id),
        incidentSelected: selectedNodeSet.has(edge.source) || selectedNodeSet.has(edge.target),
        hovered: hoveredEdgeId === edge.id || openInsertEdgeId === edge.id,
        ariaLabel
      })
    }
    return items
  }, [
    edges,
    nodeMap,
    measuredSizes,
    measuredPortOffsets,
    edgeStyle,
    selectedSet,
    selectedNodeSet,
    hoveredEdgeId,
    openInsertEdgeId
  ])

  const draftGeometry = useMemo(() => {
    if (!draftWire) return null
    return computeEdgeGeometry(draftWire.sourcePoint, draftWire.targetPoint, edgeStyle)
  }, [draftWire, edgeStyle])

  useEffect(() => {
    if (openInsertEdgeId && !edges.some((e) => e.id === openInsertEdgeId)) {
      setOpenInsertEdgeId(null)
    }
  }, [edges, openInsertEdgeId])

  const insertableCatalog = useMemo(
    () =>
      catalog.filter(
        (item) =>
          item.variant !== 'note' &&
          (item.inputs?.length ?? 1) > 0 &&
          (item.outputs?.length ?? 1) > 0
      ),
    [catalog]
  )

  return (
    <>
      <svg
        data-slot="edges-layer"
        className={cx(!unstyled && 'kumi-canvas-edges-svg', classNames?.edgesLayer) || undefined}
      >
        <defs aria-hidden="true">
          {(
            [
              'idle',
              'hover',
              'incident',
              'selected',
              'active',
              'success',
              'warning',
              'error'
            ] as const
          ).map((variant) => (
            <marker
              key={variant}
              id={`${markerPrefix}-arrow-${variant}`}
              viewBox="0 0 14 10"
              refX="12.5"
              refY="5"
              markerWidth="10"
              markerHeight="7.5"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path
                d="M 1.25 1.6 L 9.2 5 L 1.25 8.4 L 3.25 5 z"
                className={cx(!unstyled && 'kumi-canvas-edge-arrow') || undefined}
                data-variant={variant}
              />
            </marker>
          ))}
        </defs>

        {computedEdges.map(({ edge, geometry, selected, incidentSelected, hovered, ariaLabel }) => {
          const isRunning = edge.status === 'running' || edge.animated
          const isFailBranch = edge.sourcePort === 'fail-branch' || edge.sourcePort === 'on-fail'
          const markerVariant = selected
            ? 'selected'
            : edge.status === 'error'
              ? 'error'
              : edge.status === 'exception'
                ? 'warning'
                : edge.status === 'success'
                  ? 'success'
                  : isRunning || edge.status === 'active'
                    ? 'active'
                    : isFailBranch
                      ? 'warning'
                      : hovered
                        ? 'hover'
                        : incidentSelected
                          ? 'incident'
                          : 'idle'

          return (
            <g
              key={edge.id}
              data-edge-id={edge.id}
              data-selected={selected ? '' : undefined}
              data-incident-selected={incidentSelected ? '' : undefined}
              data-hovered={hovered ? '' : undefined}
              data-status={edge.status ?? 'idle'}
              data-fail-branch={isFailBranch ? '' : undefined}
              data-animated={isRunning ? '' : undefined}
              className={cx(!unstyled && 'kumi-canvas-edge-group') || undefined}
              onPointerEnter={() => handleEdgePointerEnter(edge.id)}
              onPointerLeave={() => handleEdgePointerLeave(edge.id)}
            >
              {/* Wide invisible hit target for comfortable pointer hover, click, and keyboard focus */}
              <path
                d={geometry.path}
                role="button"
                tabIndex={0}
                aria-label={ariaLabel}
                aria-pressed={selected}
                className={cx(!unstyled && 'kumi-canvas-edge-hit') || undefined}
                onFocus={() => handleEdgePointerEnter(edge.id)}
                onBlur={() => handleEdgePointerLeave(edge.id)}
                onPointerDown={(event) => {
                  event.stopPropagation()
                }}
                onClick={(event) => {
                  event.stopPropagation()
                  onSelectEdge(edge, event.shiftKey || event.metaKey || event.ctrlKey)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    event.stopPropagation()
                    onSelectEdge(edge, event.shiftKey || event.metaKey || event.ctrlKey)
                    return
                  }
                  if (
                    (event.key === 'Delete' || event.key === 'Backspace') &&
                    !readOnly &&
                    edge.deletable !== false
                  ) {
                    event.preventDefault()
                    event.stopPropagation()
                    onDeleteEdge(edge.id)
                  }
                }}
              />
              {/* Visible stroke path */}
              <path
                d={geometry.path}
                aria-hidden="true"
                data-slot="edge-path"
                markerEnd={`url(#${markerPrefix}-arrow-${markerVariant})`}
                className={
                  cx(!unstyled && 'kumi-canvas-edge-path', classNames?.edgePath) || undefined
                }
              />
              {/* Animated flow pulse overlay */}
              {isRunning ? (
                <path
                  d={geometry.path}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-canvas-edge-flow') || undefined}
                />
              ) : null}
            </g>
          )
        })}

        {draftGeometry ? (
          <path
            d={draftGeometry.path}
            aria-hidden="true"
            data-snapped={draftWire?.snappedTarget ? '' : undefined}
            className={cx(!unstyled && 'kumi-canvas-draft-wire') || undefined}
          />
        ) : null}
      </svg>

      {/* Crisp HTML overlay for edge labels & midpoint + / x controls */}
      <div
        data-slot="edge-overlays"
        className={cx(!unstyled && 'kumi-canvas-edge-overlays') || undefined}
      >
        {computedEdges.map(({ edge, geometry, selected, hovered }) => {
          const showControls = !readOnly && (hovered || selected)
          const hasLabel = Boolean(edge.label && edge.label.trim().length > 0)
          if (!showControls && !hasLabel) return null

          return (
            <div
              key={edge.id}
              data-slot="edge-controls"
              data-edge-id={edge.id}
              data-active={showControls ? '' : undefined}
              data-has-label={hasLabel ? '' : undefined}
              className={
                cx(!unstyled && 'kumi-canvas-edge-midpoint', classNames?.edgeControls) || undefined
              }
              style={{
                transform: `translate(${geometry.midX}px, ${geometry.midY}px) translate(-50%, -50%)`
              }}
              onPointerEnter={() => handleEdgePointerEnter(edge.id)}
              onPointerLeave={() => handleEdgePointerLeave(edge.id)}
              onPointerDown={(event) => {
                event.stopPropagation()
              }}
            >
              {hasLabel ? (
                <button
                  type="button"
                  className={cx(!unstyled && 'kumi-canvas-edge-label') || undefined}
                  onClick={(event) => {
                    event.stopPropagation()
                    onSelectEdge(edge, event.shiftKey || event.metaKey || event.ctrlKey)
                  }}
                >
                  {edge.label}
                </button>
              ) : null}
              {showControls ? (
                <div className={cx(!unstyled && 'kumi-canvas-edge-actions') || undefined}>
                  {insertableCatalog.length > 0 ? (
                    <CanvasNodePicker
                      catalog={insertableCatalog}
                      open={openInsertEdgeId === edge.id}
                      onOpenChange={(nextOpen) => {
                        setOpenInsertEdgeId(nextOpen ? edge.id : null)
                      }}
                      side="bottom"
                      align="center"
                      sideOffset={8}
                      title={labels.insertNodeOnEdge}
                      searchPlaceholder={labels.searchNodes}
                      clearSearchLabel={labels.clearSearch}
                      defaultCategoryLabel={labels.defaultNodeCategory}
                      noteCategoryLabel={labels.noteCategory}
                      containerBadgeLabel={labels.containerSubflow}
                      emptyText={labels.noMatchingNodes}
                      unstyled={unstyled}
                      ariaLabel={labels.insertNodeOnEdge}
                      onSelectNode={(item) => {
                        setOpenInsertEdgeId(null)
                        onInsertNodeOnEdge(edge.id, item)
                      }}
                      trigger={
                        <button
                          type="button"
                          aria-label={labels.insertNodeOnEdge}
                          title={labels.insertNodeOnEdge}
                          className={cx(!unstyled && 'kumi-canvas-edge-action-btn') || undefined}
                          data-action="insert"
                        >
                          <Plus size={12} strokeWidth={2.4} />
                        </button>
                      }
                    />
                  ) : null}
                  {edge.deletable !== false ? (
                    <button
                      type="button"
                      aria-label={labels.deleteEdge}
                      title={labels.deleteEdge}
                      className={cx(!unstyled && 'kumi-canvas-edge-action-btn') || undefined}
                      data-action="delete"
                      onClick={(event) => {
                        event.stopPropagation()
                        onDeleteEdge(edge.id)
                      }}
                    >
                      <X size={12} strokeWidth={2.4} />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </>
  )
})
