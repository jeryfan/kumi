'use client'
// Internal pointer gesture state machine for Canvas: pan, marquee, node drag/reparent, resize, and magnetic port wiring (private).
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent
} from 'react'
import {
  collectCanvasDescendants,
  findContainerAtWorldPoint,
  findDragReparentContainer,
  getOppositePortSide,
  getReparentableDraggedNodes,
  isPointInRect,
  unionRects
} from './canvasHelpers.js'
import type { DraftWireState } from './CanvasEdges.js'
import type { WireDropPickerState } from './CanvasStageOverlays.js'
import { validateWorkflowConnection } from './controller.js'
import {
  computeAlignmentSnap,
  getNodeRect,
  getNodeSize,
  getPortWorldPosition,
  normalizeRect,
  PORT_MAGNET_RADIUS,
  rectsIntersect,
  screenToWorld,
  snapPointToGrid,
  type SnapGuideLine
} from './geometry.js'
import type {
  WorkflowConnection,
  WorkflowController,
  WorkflowDropConnectContext,
  WorkflowEdge,
  WorkflowInteractionMode,
  WorkflowNode,
  WorkflowPoint,
  WorkflowPortDefinition,
  WorkflowRect,
  WorkflowSize,
  WorkflowSnapshot,
  WorkflowViewport
} from './types.js'

type ActiveGesture =
  | {
      readonly kind: 'pan'
      readonly pointerId: number
      readonly button: number
      readonly startClientX: number
      readonly startClientY: number
      readonly startViewport: WorkflowViewport
      readonly clickedNodeId?: string
    }
  | {
      readonly kind: 'marquee'
      readonly pointerId: number
      readonly startWorld: WorkflowPoint
      readonly currentWorld: WorkflowPoint
      readonly additive: boolean
      readonly initialSelection: readonly string[]
      readonly moved: boolean
    }
  | {
      readonly kind: 'drag-nodes'
      readonly pointerId: number
      readonly startClientX: number
      readonly startClientY: number
      readonly moved: boolean
      readonly shiftDetached: boolean
      readonly nodeIds: readonly string[]
      readonly startPositions: Readonly<Record<string, WorkflowPoint>>
      readonly narrowToNodeId: string | null
      readonly clickedNodeId: string
    }
  | {
      readonly kind: 'resize-node'
      readonly pointerId: number
      readonly nodeId: string
      readonly startClientX: number
      readonly startClientY: number
      readonly startSize: WorkflowSize
    }
  | {
      readonly kind: 'wire'
      readonly pointerId: number
      readonly fromNodeId: string
      readonly fromPortId: string
      readonly fromKind: 'input' | 'output'
      readonly startClientX: number
      readonly startClientY: number
    }

export interface UseCanvasGesturesOptions {
  readonly activeController: WorkflowController
  readonly rootRef: MutableRefObject<HTMLDivElement | null>
  readonly viewportRef: MutableRefObject<HTMLDivElement | null>
  readonly snapshotRef: MutableRefObject<WorkflowSnapshot>
  readonly measuredSizesRef: MutableRefObject<Readonly<Record<string, WorkflowSize>>>
  readonly measuredPortOffsetsRef: MutableRefObject<Readonly<Record<string, WorkflowPoint>>>
  readonly hiddenByCollapsedAncestorRef: MutableRefObject<ReadonlySet<string>>
  readonly canConnectRef: MutableRefObject<
    | ((
        connection: WorkflowConnection,
        nodes: readonly WorkflowNode[],
        edges: readonly WorkflowEdge[]
      ) => boolean)
    | undefined
  >
  readonly userAdjustedViewportRef: MutableRefObject<boolean>
  readonly effectiveMode: WorkflowInteractionMode
  readonly readOnly: boolean
  readonly snapToGrid: boolean
  readonly snapGuides: boolean
  readonly gridSize: number
  readonly catalogLength: number
  readonly declarativeEdges: readonly WorkflowEdge[] | undefined
  readonly onEdgesChange: ((edges: readonly WorkflowEdge[]) => void) | undefined
  readonly onConnectCallback: ((connection: WorkflowConnection) => void) | undefined
  readonly onDropConnectNew: ((context: WorkflowDropConnectContext) => void) | undefined
  readonly onNodeClick: ((node: WorkflowNode) => void) | undefined
  readonly onPaneClick: (() => void) | undefined
  readonly onCursorMove: ((worldPoint: WorkflowPoint | null) => void) | undefined
  readonly flushArrowNudge: () => void
  readonly setSpaceHeld: (held: boolean) => void
  readonly setWireDropPicker: (next: WireDropPickerState | null) => void
}

export interface UseCanvasGesturesResult {
  readonly draggingNodeIds: ReadonlySet<string>
  readonly dropTargetContainerId: string | null
  readonly isPanning: boolean
  readonly marqueeRect: WorkflowRect | null
  readonly activeSnapGuides: readonly SnapGuideLine[]
  readonly draftWire: DraftWireState | null
  readonly wireOrigin: {
    readonly nodeId: string
    readonly portId: string
    readonly kind: 'input' | 'output'
  } | null
  readonly hasActiveGesture: () => boolean
  readonly cancelActiveGesture: (rollbackTransaction: boolean) => void
  readonly handleViewportPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void
  readonly handleViewportPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void
  readonly handleViewportPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void
  readonly handleViewportPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void
  readonly handleStartNodeDrag: (
    event: ReactPointerEvent<HTMLDivElement>,
    node: WorkflowNode
  ) => void
  readonly handleStartNodeResize: (
    event: ReactPointerEvent<HTMLDivElement>,
    node: WorkflowNode
  ) => void
  readonly handleStartPortWire: (
    event: ReactPointerEvent<HTMLButtonElement>,
    node: WorkflowNode,
    port: WorkflowPortDefinition,
    kind: 'input' | 'output'
  ) => void
}

export function useCanvasGestures({
  activeController,
  rootRef,
  viewportRef,
  snapshotRef,
  measuredSizesRef,
  measuredPortOffsetsRef,
  hiddenByCollapsedAncestorRef,
  canConnectRef,
  userAdjustedViewportRef,
  effectiveMode,
  readOnly,
  snapToGrid,
  snapGuides,
  gridSize,
  catalogLength,
  declarativeEdges,
  onEdgesChange,
  onConnectCallback,
  onDropConnectNew,
  onNodeClick,
  onPaneClick,
  onCursorMove,
  flushArrowNudge,
  setSpaceHeld,
  setWireDropPicker
}: UseCanvasGesturesOptions): UseCanvasGesturesResult {
  const gestureRef = useRef<ActiveGesture | null>(null)
  const gestureViewportRectRef = useRef<DOMRect | null>(null)
  const [draggingNodeIds, setDraggingNodeIds] = useState<ReadonlySet<string>>(() => new Set())
  const [dropTargetContainerId, setDropTargetContainerId] = useState<string | null>(null)
  const dropTargetContainerIdRef = useRef<string | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const [marqueeRect, setMarqueeRect] = useState<WorkflowRect | null>(null)
  const [activeSnapGuides, setActiveSnapGuides] = useState<readonly SnapGuideLine[]>([])
  const [draftWire, setDraftWire] = useState<DraftWireState | null>(null)
  const draftWireRef = useRef<DraftWireState | null>(null)
  const [wireOrigin, setWireOrigin] = useState<{
    readonly nodeId: string
    readonly portId: string
    readonly kind: 'input' | 'output'
  } | null>(null)

  const updateDropTargetContainer = useCallback((nextId: string | null) => {
    if (dropTargetContainerIdRef.current === nextId) return
    dropTargetContainerIdRef.current = nextId
    setDropTargetContainerId(nextId)
  }, [])

  const updateDraftWire = useCallback((next: DraftWireState | null) => {
    draftWireRef.current = next
    setDraftWire(next)
  }, [])

  const findSnappedWireTarget = useCallback(
    (
      fromNodeId: string,
      fromPortId: string,
      fromKind: 'input' | 'output',
      cursorWorld: WorkflowPoint
    ) => {
      const snap = snapshotRef.current
      const targetKind: 'input' | 'output' = fromKind === 'output' ? 'input' : 'output'
      let bestDist = PORT_MAGNET_RADIUS / Math.max(0.5, Math.min(1.2, snap.viewport.zoom))
      let snapped: {
        readonly nodeId: string
        readonly portId: string
        readonly pos: ReturnType<typeof getPortWorldPosition>
      } | null = null

      for (const candidateNode of snap.nodes) {
        if (candidateNode.id === fromNodeId) continue
        const candidatePorts =
          targetKind === 'input' ? (candidateNode.inputs ?? []) : (candidateNode.outputs ?? [])
        for (const candidatePort of candidatePorts) {
          const connection: WorkflowConnection =
            fromKind === 'output'
              ? {
                  source: fromNodeId,
                  sourcePort: fromPortId,
                  target: candidateNode.id,
                  targetPort: candidatePort.id
                }
              : {
                  source: candidateNode.id,
                  sourcePort: candidatePort.id,
                  target: fromNodeId,
                  targetPort: fromPortId
                }
          if (
            !validateWorkflowConnection(connection, snap.nodes, snap.edges, canConnectRef.current)
          ) {
            continue
          }
          const candidatePos = getPortWorldPosition(
            candidateNode,
            candidatePort.id,
            targetKind,
            measuredSizesRef.current,
            measuredPortOffsetsRef.current
          )
          const dist = Math.hypot(candidatePos.x - cursorWorld.x, candidatePos.y - cursorWorld.y)
          if (dist <= bestDist) {
            bestDist = dist
            snapped = {
              nodeId: candidateNode.id,
              portId: candidatePort.id,
              pos: candidatePos
            }
          }
        }
      }
      return snapped
    },
    [snapshotRef, canConnectRef, measuredSizesRef, measuredPortOffsetsRef]
  )

  const cancelActiveGesture = useCallback(
    (rollbackTransaction: boolean) => {
      const g = gestureRef.current
      if (!g) return
      gestureRef.current = null
      gestureViewportRectRef.current = null
      setIsPanning(false)
      setDraggingNodeIds((prev) => (prev.size > 0 ? new Set() : prev))
      updateDropTargetContainer(null)
      setMarqueeRect(null)
      setActiveSnapGuides((prev) => (prev.length === 0 ? prev : []))
      updateDraftWire(null)
      setWireOrigin(null)
      if (rollbackTransaction && (g.kind === 'drag-nodes' || g.kind === 'resize-node')) {
        activeController.cancelTransaction()
      }
    },
    [activeController, updateDraftWire, updateDropTargetContainer]
  )

  // Global window blur + Space release guard so gestures or Space pan never freeze.
  useEffect(() => {
    const handleWindowBlur = (): void => {
      setSpaceHeld(false)
      flushArrowNudge()
      cancelActiveGesture(true)
    }
    const handleWindowKeyUp = (event: KeyboardEvent): void => {
      if (event.code === 'Space') {
        setSpaceHeld(false)
      }
    }
    window.addEventListener('blur', handleWindowBlur)
    window.addEventListener('keyup', handleWindowKeyUp)
    return () => {
      window.removeEventListener('blur', handleWindowBlur)
      window.removeEventListener('keyup', handleWindowKeyUp)
    }
  }, [cancelActiveGesture, flushArrowNudge, setSpaceHeld])

  const captureViewportPointer = useCallback(
    (pointerId: number): void => {
      const el = viewportRef.current
      if (!el) return
      try {
        el.setPointerCapture(pointerId)
      } catch {
        // Why: Synthetic jsdom events may not register an active OS pointer id.
      }
    },
    [viewportRef]
  )

  const releaseViewportPointer = useCallback(
    (pointerId: number): void => {
      const el = viewportRef.current
      if (!el) return
      try {
        if (el.hasPointerCapture(pointerId)) {
          el.releasePointerCapture(pointerId)
        }
      } catch {
        // Why: Pointer capture may already have been released on blur/cancel.
      }
    },
    [viewportRef]
  )

  const handleViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (gestureRef.current !== null) return
    const viewportEl = viewportRef.current
    if (!viewportEl) return
    // Ignore React-bubbled pointer events coming from portaled menus, popovers, or dialogs.
    if (event.target instanceof Node && !viewportEl.contains(event.target)) {
      return
    }
    flushArrowNudge()

    // Focus root so keyboard shortcuts work immediately after clicking the canvas.
    rootRef.current?.focus({ preventScroll: true })

    // Middle mouse or Hand mode / Space-hold -> Pan viewport.
    if (event.button === 1 || (event.button === 0 && effectiveMode === 'hand')) {
      event.preventDefault()
      userAdjustedViewportRef.current = true
      gestureViewportRectRef.current = viewportEl.getBoundingClientRect()
      gestureRef.current = {
        kind: 'pan',
        pointerId: event.pointerId,
        button: event.button,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startViewport: snapshotRef.current.viewport
      }
      setIsPanning(true)
      captureViewportPointer(event.pointerId)
      return
    }

    // Left click on empty canvas in Select mode -> Marquee selection.
    if (event.button === 0) {
      const rect = viewportEl.getBoundingClientRect()
      gestureViewportRectRef.current = rect
      const startWorld = screenToWorld(
        { x: event.clientX, y: event.clientY },
        rect,
        snapshotRef.current.viewport
      )
      const additive = event.shiftKey || event.metaKey || event.ctrlKey
      if (!additive) {
        activeController.clearSelection()
      }
      gestureRef.current = {
        kind: 'marquee',
        pointerId: event.pointerId,
        startWorld,
        currentWorld: startWorld,
        additive,
        initialSelection: additive ? snapshotRef.current.selectedNodeIds : [],
        moved: false
      }
      captureViewportPointer(event.pointerId)
    }
  }

  const handleStartNodeDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, node: WorkflowNode) => {
      if (gestureRef.current !== null) return
      const viewportEl = viewportRef.current
      if (!viewportEl) return
      flushArrowNudge()

      rootRef.current?.focus({ preventScroll: true })

      // In Hand mode, dragging pans naturally; releasing without movement still selects & clicks the node.
      if (effectiveMode === 'hand') {
        event.preventDefault()
        userAdjustedViewportRef.current = true
        gestureViewportRectRef.current = viewportEl.getBoundingClientRect()
        gestureRef.current = {
          kind: 'pan',
          pointerId: event.pointerId,
          button: event.button,
          startClientX: event.clientX,
          startClientY: event.clientY,
          startViewport: snapshotRef.current.viewport,
          clickedNodeId: node.id
        }
        setIsPanning(true)
        captureViewportPointer(event.pointerId)
        return
      }

      const additive = event.shiftKey || event.metaKey || event.ctrlKey
      const snap = snapshotRef.current
      const alreadySelected = snap.selectedNodeIds.includes(node.id)
      if (additive) {
        activeController.selectNodes([node.id], 'toggle')
        if (alreadySelected) {
          return
        }
      } else if (!alreadySelected) {
        activeController.selectNodes([node.id], 'replace')
      }

      const narrowToNodeId =
        !additive && alreadySelected && snap.selectedNodeIds.length > 1 ? node.id : null

      if (readOnly || node.locked) {
        if (narrowToNodeId) {
          activeController.selectNodes([narrowToNodeId], 'replace')
        }
        onNodeClick?.(node)
        return
      }

      const liveSnap = activeController.getSnapshot()
      const nextSelected = liveSnap.selectedNodeIds
      const baseDragIds = nextSelected.includes(node.id) ? nextSelected : [node.id]
      const expandedDragIds = new Set<string>(baseDragIds)
      for (const descId of collectCanvasDescendants(liveSnap.nodes, baseDragIds)) {
        expandedDragIds.add(descId)
      }
      const startPositions: Record<string, WorkflowPoint> = {}
      for (const n of liveSnap.nodes) {
        if (expandedDragIds.has(n.id) && !n.locked) {
          startPositions[n.id] = { x: n.position.x, y: n.position.y }
        }
      }
      const movableIds = Object.keys(startPositions)
      if (movableIds.length === 0) {
        onNodeClick?.(node)
        return
      }

      event.preventDefault()
      gestureViewportRectRef.current = viewportEl.getBoundingClientRect()
      gestureRef.current = {
        kind: 'drag-nodes',
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        moved: false,
        shiftDetached: event.shiftKey,
        nodeIds: movableIds,
        startPositions,
        narrowToNodeId,
        clickedNodeId: node.id
      }
      captureViewportPointer(event.pointerId)
    },
    [
      effectiveMode,
      activeController,
      onNodeClick,
      readOnly,
      flushArrowNudge,
      viewportRef,
      rootRef,
      userAdjustedViewportRef,
      snapshotRef,
      captureViewportPointer
    ]
  )

  const handleStartNodeResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, node: WorkflowNode) => {
      if (event.button !== 0 || readOnly || node.locked || gestureRef.current !== null) return
      flushArrowNudge()
      event.preventDefault()
      activeController.beginTransaction()
      gestureViewportRectRef.current = viewportRef.current?.getBoundingClientRect() ?? null
      gestureRef.current = {
        kind: 'resize-node',
        pointerId: event.pointerId,
        nodeId: node.id,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startSize: getNodeSize(node, measuredSizesRef.current)
      }
      captureViewportPointer(event.pointerId)
    },
    [
      readOnly,
      activeController,
      flushArrowNudge,
      measuredSizesRef,
      viewportRef,
      captureViewportPointer
    ]
  )

  const handleStartPortWire = useCallback(
    (
      event: ReactPointerEvent<HTMLButtonElement>,
      node: WorkflowNode,
      port: WorkflowPortDefinition,
      kind: 'input' | 'output'
    ) => {
      if (event.button !== 0 || readOnly || gestureRef.current !== null) return
      flushArrowNudge()
      setWireDropPicker(null)
      event.preventDefault()
      const originPos = getPortWorldPosition(
        node,
        port.id,
        kind,
        measuredSizesRef.current,
        measuredPortOffsetsRef.current
      )
      const oppositePoint = {
        x: originPos.x,
        y: originPos.y,
        side: getOppositePortSide(originPos.side)
      }
      gestureViewportRectRef.current = viewportRef.current?.getBoundingClientRect() ?? null
      gestureRef.current = {
        kind: 'wire',
        pointerId: event.pointerId,
        fromNodeId: node.id,
        fromPortId: port.id,
        fromKind: kind,
        startClientX: event.clientX,
        startClientY: event.clientY
      }
      setWireOrigin({ nodeId: node.id, portId: port.id, kind })
      updateDraftWire({
        fromNodeId: node.id,
        fromPortId: port.id,
        fromKind: kind,
        sourcePoint: kind === 'output' ? originPos : oppositePoint,
        targetPoint: kind === 'output' ? oppositePoint : originPos,
        snappedTarget: null
      })
      captureViewportPointer(event.pointerId)
    },
    [
      readOnly,
      updateDraftWire,
      flushArrowNudge,
      setWireDropPicker,
      measuredSizesRef,
      measuredPortOffsetsRef,
      viewportRef,
      captureViewportPointer
    ]
  )

  const handleViewportPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const viewportEl = viewportRef.current
    const g = gestureRef.current
    const activeGestureRect = g ? gestureViewportRectRef.current : null

    if (viewportEl && onCursorMove) {
      const rect = activeGestureRect ?? viewportEl.getBoundingClientRect()
      const worldPoint = screenToWorld(
        { x: event.clientX, y: event.clientY },
        rect,
        snapshotRef.current.viewport
      )
      onCursorMove({
        x: Math.round(worldPoint.x),
        y: Math.round(worldPoint.y)
      })
    }

    if (!g || g.pointerId !== event.pointerId) return
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      cancelActiveGesture(true)
      return
    }

    if (!viewportEl) return
    const snap = snapshotRef.current

    if (g.kind === 'pan') {
      const dx = event.clientX - g.startClientX
      const dy = event.clientY - g.startClientY
      activeController.setViewport({
        x: g.startViewport.x + dx,
        y: g.startViewport.y + dy,
        zoom: g.startViewport.zoom
      })
      return
    }

    if (g.kind === 'marquee') {
      const rect = activeGestureRect ?? viewportEl.getBoundingClientRect()
      const currentWorld = screenToWorld(
        { x: event.clientX, y: event.clientY },
        rect,
        snap.viewport
      )
      const box = normalizeRect(g.startWorld, currentWorld)
      const moved = g.moved || box.width > 3 || box.height > 3
      gestureRef.current = { ...g, currentWorld, moved }
      if (box.width > 3 || box.height > 3) {
        setMarqueeRect(box)
        const hidden = hiddenByCollapsedAncestorRef.current
        const hits = snap.nodes
          .filter(
            (node) =>
              !hidden.has(node.id) &&
              rectsIntersect(box, getNodeRect(node, measuredSizesRef.current))
          )
          .map((node) => node.id)
        const nextIds = g.additive ? Array.from(new Set([...g.initialSelection, ...hits])) : hits
        activeController.selectNodes(nextIds, 'replace')
      }
      return
    }

    if (g.kind === 'drag-nodes') {
      const rawDx = (event.clientX - g.startClientX) / snap.viewport.zoom
      const rawDy = (event.clientY - g.startClientY) / snap.viewport.zoom
      if (
        !g.moved &&
        Math.hypot(event.clientX - g.startClientX, event.clientY - g.startClientY) < 2
      ) {
        return
      }
      const shiftHeld = event.shiftKey
      const nextShiftDetached = g.shiftDetached || shiftHeld
      if (!g.moved) {
        gestureRef.current = {
          ...g,
          moved: true,
          shiftDetached: nextShiftDetached
        }
        activeController.beginTransaction()
        setDraggingNodeIds(new Set(g.nodeIds))
      } else if (nextShiftDetached !== g.shiftDetached) {
        gestureRef.current = { ...g, shiftDetached: nextShiftDetached }
      }

      let dx = rawDx
      let dy = rawDy
      let guides: readonly SnapGuideLine[] = []

      const firstId = g.nodeIds[0]
      const firstStart = firstId ? g.startPositions[firstId] : undefined
      if (snapToGrid && firstStart) {
        const snappedFirst = snapPointToGrid(
          { x: firstStart.x + dx, y: firstStart.y + dy },
          gridSize
        )
        dx = snappedFirst.x - firstStart.x
        dy = snappedFirst.y - firstStart.y
      } else if (snapGuides) {
        const movingSet = new Set(g.nodeIds)
        const hidden = hiddenByCollapsedAncestorRef.current
        const movingRects: WorkflowRect[] = []
        const otherRects: WorkflowRect[] = []
        for (const node of snap.nodes) {
          if (hidden.has(node.id)) continue
          if (movingSet.has(node.id)) {
            const startPos = g.startPositions[node.id] ?? node.position
            const sz = getNodeSize(node, measuredSizesRef.current)
            movingRects.push({
              x: startPos.x + dx,
              y: startPos.y + dy,
              width: sz.width,
              height: sz.height
            })
          } else {
            otherRects.push(getNodeRect(node, measuredSizesRef.current))
          }
        }
        if (movingRects.length > 0 && otherRects.length > 0) {
          const union = unionRects(movingRects)
          const snapped = computeAlignmentSnap(union, otherRects)
          dx += snapped.deltaX
          dy += snapped.deltaY
          guides = snapped.guides
        }
      }

      setActiveSnapGuides((prev) => (prev.length === 0 && guides.length === 0 ? prev : guides))
      const nextPositions: Record<string, WorkflowPoint> = {}
      for (const id of g.nodeIds) {
        const startPos = g.startPositions[id]
        if (!startPos) continue
        nextPositions[id] = {
          x: Math.round((startPos.x + dx) * 10) / 10,
          y: Math.round((startPos.y + dy) * 10) / 10
        }
      }
      activeController.moveNodes(nextPositions, {
        recordHistory: false,
        expandContainers: !shiftHeld
      })

      // Detect whether non-container dragged node(s) hover an expanded target container for drag-to-reparent.
      const liveNodes = activeController.getSnapshot().nodes
      const targetContainer = findDragReparentContainer(
        liveNodes,
        g.nodeIds,
        g.clickedNodeId,
        measuredSizesRef.current,
        hiddenByCollapsedAncestorRef.current
      )
      updateDropTargetContainer(targetContainer?.id ?? null)
      return
    }

    if (g.kind === 'resize-node') {
      const dx = (event.clientX - g.startClientX) / snap.viewport.zoom
      const dy = (event.clientY - g.startClientY) / snap.viewport.zoom
      activeController.resizeNode(
        g.nodeId,
        {
          width: g.startSize.width + dx,
          height: g.startSize.height + dy
        },
        { recordHistory: false }
      )
      return
    }

    if (g.kind === 'wire') {
      const rect = activeGestureRect ?? viewportEl.getBoundingClientRect()
      const cursorWorld = screenToWorld({ x: event.clientX, y: event.clientY }, rect, snap.viewport)
      const originNode = snap.nodes.find((n) => n.id === g.fromNodeId)
      if (!originNode) return
      const originPos = getPortWorldPosition(
        originNode,
        g.fromPortId,
        g.fromKind,
        measuredSizesRef.current,
        measuredPortOffsetsRef.current
      )
      const snapped = findSnappedWireTarget(g.fromNodeId, g.fromPortId, g.fromKind, cursorWorld)
      const endPoint = snapped
        ? snapped.pos
        : {
            x: cursorWorld.x,
            y: cursorWorld.y,
            side: getOppositePortSide(originPos.side)
          }

      updateDraftWire({
        fromNodeId: g.fromNodeId,
        fromPortId: g.fromPortId,
        fromKind: g.fromKind,
        sourcePoint: g.fromKind === 'output' ? originPos : endPoint,
        targetPoint: g.fromKind === 'output' ? endPoint : originPos,
        snappedTarget: snapped ? { nodeId: snapped.nodeId, portId: snapped.portId } : null
      })
    }
  }

  const handleViewportPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const g = gestureRef.current
    if (!g || g.pointerId !== event.pointerId) return
    releaseViewportPointer(event.pointerId)

    if (g.kind === 'pan') {
      const dist = Math.hypot(event.clientX - g.startClientX, event.clientY - g.startClientY)
      if (g.button === 0 && dist < 4) {
        if (g.clickedNodeId) {
          const clicked = snapshotRef.current.nodes.find((n) => n.id === g.clickedNodeId)
          if (clicked) {
            activeController.selectNodes([clicked.id], 'replace')
            onNodeClick?.(clicked)
          }
        } else {
          activeController.clearSelection()
          onPaneClick?.()
        }
      }
    } else if (g.kind === 'marquee') {
      if (!g.moved && !g.additive) {
        onPaneClick?.()
      }
    } else if (g.kind === 'drag-nodes') {
      if (g.moved) {
        const liveNodes = activeController.getSnapshot().nodes
        const hidden = hiddenByCollapsedAncestorRef.current
        const movingSet = new Set(g.nodeIds)
        const detachByShift = event.shiftKey || g.shiftDetached
        const eligibleNodes = getReparentableDraggedNodes(liveNodes, movingSet)
        const excludedIds = new Set<string>(movingSet)
        for (const descId of collectCanvasDescendants(liveNodes, g.nodeIds)) {
          excludedIds.add(descId)
        }
        const candidateContainers = liveNodes.filter(
          (n) =>
            n.variant === 'container' && !n.collapsed && !excludedIds.has(n.id) && !hidden.has(n.id)
        )

        for (const dragged of eligibleNodes) {
          const rect = getNodeRect(dragged, measuredSizesRef.current)
          const center: WorkflowPoint = {
            x: rect.x + rect.width / 2,
            y: rect.y + rect.height / 2
          }
          const targetContainer = findContainerAtWorldPoint(
            candidateContainers,
            center,
            measuredSizesRef.current
          )
          if (targetContainer && targetContainer.id !== dragged.parentId) {
            activeController.reparentNode(dragged.id, targetContainer.id)
          } else if (dragged.parentId && detachByShift) {
            const currentParent = liveNodes.find((n) => n.id === dragged.parentId)
            const outsideParent =
              !currentParent ||
              !isPointInRect(center, getNodeRect(currentParent, measuredSizesRef.current))
            if (outsideParent) {
              activeController.reparentNode(dragged.id, undefined)
            }
          }
        }
        activeController.commitTransaction()
      } else {
        if (g.narrowToNodeId) {
          activeController.selectNodes([g.narrowToNodeId], 'replace')
        }
        const clicked = snapshotRef.current.nodes.find((n) => n.id === g.clickedNodeId)
        if (clicked) {
          onNodeClick?.(clicked)
        }
      }
    } else if (g.kind === 'resize-node') {
      activeController.commitTransaction()
    } else if (g.kind === 'wire') {
      let target = draftWireRef.current?.snappedTarget ?? null
      const viewportEl = viewportRef.current
      let dropWorldPoint: WorkflowPoint | null = null
      if (viewportEl) {
        const rect = viewportEl.getBoundingClientRect()
        dropWorldPoint = screenToWorld(
          { x: event.clientX, y: event.clientY },
          rect,
          snapshotRef.current.viewport
        )
        if (!target) {
          const freshSnapped = findSnappedWireTarget(
            g.fromNodeId,
            g.fromPortId,
            g.fromKind,
            dropWorldPoint
          )
          if (freshSnapped) {
            target = {
              nodeId: freshSnapped.nodeId,
              portId: freshSnapped.portId
            }
          }
        }
      }
      if (target) {
        const connection: WorkflowConnection =
          g.fromKind === 'output'
            ? {
                source: g.fromNodeId,
                sourcePort: g.fromPortId,
                target: target.nodeId,
                targetPort: target.portId
              }
            : {
                source: target.nodeId,
                sourcePort: target.portId,
                target: g.fromNodeId,
                targetPort: g.fromPortId
              }
        if (declarativeEdges !== undefined && !onEdgesChange && onConnectCallback) {
          const snap = activeController.getSnapshot()
          if (
            validateWorkflowConnection(connection, snap.nodes, snap.edges, canConnectRef.current)
          ) {
            onConnectCallback(connection)
          }
        } else {
          const created = activeController.connect(connection)
          if (created) {
            onConnectCallback?.(connection)
          }
        }
      } else if (dropWorldPoint) {
        const dragDist = Math.hypot(event.clientX - g.startClientX, event.clientY - g.startClientY)
        if (dragDist >= 8) {
          if (onDropConnectNew) {
            onDropConnectNew({
              fromNodeId: g.fromNodeId,
              fromPortId: g.fromPortId,
              fromKind: g.fromKind,
              worldPoint: {
                x: Math.round(dropWorldPoint.x),
                y: Math.round(dropWorldPoint.y)
              }
            })
          } else if (!readOnly && catalogLength > 0) {
            setWireDropPicker({
              fromNodeId: g.fromNodeId,
              fromPortId: g.fromPortId,
              fromKind: g.fromKind,
              worldPoint: {
                x: Math.round(dropWorldPoint.x),
                y: Math.round(dropWorldPoint.y)
              },
              clientPoint: {
                x: event.clientX,
                y: event.clientY
              }
            })
          }
        }
      }
    }

    gestureRef.current = null
    gestureViewportRectRef.current = null
    setIsPanning(false)
    setDraggingNodeIds((prev) => (prev.size > 0 ? new Set() : prev))
    updateDropTargetContainer(null)
    setMarqueeRect(null)
    setActiveSnapGuides((prev) => (prev.length === 0 ? prev : []))
    updateDraftWire(null)
    setWireOrigin(null)
  }

  const handleViewportPointerCancel = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const g = gestureRef.current
    if (!g || g.pointerId !== event.pointerId) return
    releaseViewportPointer(event.pointerId)
    cancelActiveGesture(true)
  }

  const hasActiveGesture = useCallback(() => gestureRef.current !== null, [])

  return {
    draggingNodeIds,
    dropTargetContainerId,
    isPanning,
    marqueeRect,
    activeSnapGuides,
    draftWire,
    wireOrigin,
    hasActiveGesture,
    cancelActiveGesture,
    handleViewportPointerDown,
    handleViewportPointerMove,
    handleViewportPointerUp,
    handleViewportPointerCancel,
    handleStartNodeDrag,
    handleStartNodeResize,
    handleStartPortWire
  }
}
