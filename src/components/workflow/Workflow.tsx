'use client'
// Workflow orchestration infinite node-and-edge editor component for @jeryfan/kumi/workflow (L2 editors domain).
import { CheckSquare, Maximize2, Plus, StickyNote, Workflow as WorkflowIcon } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode
} from 'react'
import {
  ContextMenuAdapter,
  useIsomorphicLayoutEffect,
  type AdapterMenuItem
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, mergeRefs } from '../../utils/index.js'
import { CanvasControls } from './CanvasControls.js'
import { CanvasEdges } from './CanvasEdges.js'
import {
  buildCatalogNodeFields,
  collectHiddenByCollapsedAncestor,
  extractNodeIdFromPortKey,
  findContainerAtWorldPoint,
  findNonOverlappingPosition,
  sortNodesByContainerDepth,
  stepZoomStop
} from './canvasHelpers.js'
import { CanvasMinimap } from './CanvasMinimap.js'
import { CanvasNodeCard } from './CanvasNodeCard.js'
import {
  CanvasCollaboratorCursors,
  CanvasSnapGuides,
  CanvasWireDropPicker,
  type WireDropPickerState
} from './CanvasStageOverlays.js'
import { createWorkflowController, validateWorkflowConnection } from './controller.js'
import {
  computeFitViewport,
  CONTAINER_HEADER_HEIGHT,
  CONTAINER_PADDING,
  DEFAULT_CONTAINER_HEIGHT,
  DEFAULT_CONTAINER_WIDTH,
  DEFAULT_GRID_SIZE,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_WIDTH,
  getNodeRect,
  getNodesBoundingRect,
  rectsIntersect,
  resolveViewportSafeArea,
  screenToWorld,
  snapPointToGrid
} from './geometry.js'
import {
  DEFAULT_WORKFLOW_LABELS,
  type WorkflowCollaborator,
  type WorkflowConnection,
  type WorkflowController,
  type WorkflowEdge,
  type WorkflowEdgeStatus,
  type WorkflowInteractionMode,
  type WorkflowLabels,
  type WorkflowNode,
  type WorkflowNodeCatalogItem,
  type WorkflowNodePatch,
  type WorkflowPoint,
  type WorkflowProps,
  type WorkflowSize,
  type WorkflowViewport
} from './types.js'
import { useCanvasControllerSync } from './useCanvasControllerSync.js'
import { useCanvasGestures } from './useCanvasGestures.js'
import { useCanvasKeyboard } from './useCanvasKeyboard.js'

const EMPTY_NODES: readonly WorkflowNode[] = []
const EMPTY_EDGES: readonly WorkflowEdge[] = []
const WHEEL_LINE_PX = 16
const WHEEL_PAGE_PX = 240
const EDGE_STATUS_PRIORITY: Readonly<Record<WorkflowEdgeStatus, number>> = {
  error: 6,
  exception: 5,
  running: 4,
  success: 3,
  active: 2,
  skipped: 1,
  idle: 0
}

export function Workflow(props: WorkflowProps): ReactNode {
  const {
    controller: externalController,
    registry,
    nodeCatalog,
    renderNode,
    renderNodeHeaderActions,
    renderNodeFloatingToolbar,
    onRunNode,
    onAddChildNode,
    onDropConnectNew,
    onChangeNodeType,
    enableNotes = true,
    highlightedNodeIds,
    issueCountByNodeId,
    collaborators,
    showCollaboratorCursors: controlledShowCursors,
    defaultShowCollaboratorCursors = true,
    onShowCollaboratorCursorsChange,
    onCursorMove,
    interactionMode: controlledMode,
    defaultInteractionMode = 'select',
    onInteractionModeChange,
    controlsLayout = 'dock',
    portLabels = true,
    nodeIconStyle = 'tinted',
    edgeStyle = 'bezier',
    layoutDirection = 'LR',
    showGrid = true,
    showControls = true,
    showMinimap: controlledShowMinimap,
    defaultShowMinimap = true,
    onShowMinimapChange,
    snapToGrid: controlledSnapToGrid,
    defaultSnapToGrid = false,
    onSnapToGridChange,
    snapGuides = true,
    gridSize = DEFAULT_GRID_SIZE,
    minZoom = DEFAULT_MIN_ZOOM,
    maxZoom = DEFAULT_MAX_ZOOM,
    readOnly = false,
    fitViewOnMount = true,
    viewportPadding,
    contextMenu: contextMenuEnabled = true,
    getCanvasMenuItems,
    getNodeMenuItems,
    canConnect,
    onNodeClick,
    onNodeDoubleClick,
    onEdgeClick,
    onPaneClick,
    onSelectionChange,
    onViewportChange,
    topStartOverlay,
    topEndOverlay,
    bottomOverlay,
    controlsExtra,
    emptyState,
    labels: customLabels,
    unstyled = false,
    classNames,
    className,
    style,
    ref,
    ...restProps
  } = props

  const { dir, density } = useKumi()
  const labels = useMemo<WorkflowLabels>(
    () => ({ ...DEFAULT_WORKFLOW_LABELS, ...customLabels }),
    [customLabels]
  )

  // Extract declarative-mode props safely without leaking them to DOM attributes.
  const declarativeNodes = externalController ? undefined : props.nodes
  const declarativeDefaultNodes = externalController ? undefined : props.defaultNodes
  const declarativeEdges = externalController ? undefined : props.edges
  const declarativeDefaultEdges = externalController ? undefined : props.defaultEdges
  const declarativeViewport = externalController ? undefined : props.viewport
  const declarativeDefaultViewport = externalController ? undefined : props.defaultViewport
  const onNodesChange = externalController ? undefined : props.onNodesChange
  const onEdgesChange = externalController ? undefined : props.onEdgesChange
  const onConnectCallback = externalController ? undefined : props.onConnect

  const domRestProps = useMemo(() => {
    const cleaned = { ...restProps }
    const omittedKeys = [
      'nodes',
      'defaultNodes',
      'edges',
      'defaultEdges',
      'viewport',
      'defaultViewport',
      'onNodesChange',
      'onEdgesChange',
      'onConnect'
    ] as const
    for (const key of omittedKeys) {
      if (key in cleaned) {
        // Why: Discriminated union props from WorkflowControlledProps must be stripped before spreading onto the root div.
        delete (cleaned as Record<string, unknown>)[key]
      }
    }
    return cleaned
  }, [restProps])

  const canConnectRef = useRef(canConnect)

  const [internalController] = useState<WorkflowController>(() =>
    createWorkflowController({
      initialNodes: declarativeNodes ?? declarativeDefaultNodes ?? EMPTY_NODES,
      initialEdges: declarativeEdges ?? declarativeDefaultEdges ?? EMPTY_EDGES,
      initialViewport: declarativeViewport ?? declarativeDefaultViewport,
      registry,
      minZoom,
      maxZoom,
      gridSize,
      canConnect: (...args) => canConnectRef.current?.(...args) ?? true
    })
  )

  const activeController = externalController ?? internalController
  const snapshot = useSyncExternalStore(
    activeController.subscribe,
    activeController.getSnapshot,
    activeController.getSnapshot
  )

  useCanvasControllerSync({
    externalController,
    internalController,
    snapshot,
    declarativeNodes,
    declarativeEdges,
    declarativeViewport,
    onNodesChange,
    onEdgesChange,
    onViewportChange,
    onSelectionChange
  })

  const [uncontrolledMode, setUncontrolledMode] =
    useState<WorkflowInteractionMode>(defaultInteractionMode)
  const interactionMode = controlledMode ?? uncontrolledMode
  const setInteractionMode = useCallback(
    (next: WorkflowInteractionMode) => {
      if (controlledMode === undefined) setUncontrolledMode(next)
      onInteractionModeChange?.(next)
    },
    [controlledMode, onInteractionModeChange]
  )

  const [uncontrolledShowMinimap, setUncontrolledShowMinimap] = useState(defaultShowMinimap)
  const showMinimap = controlledShowMinimap ?? uncontrolledShowMinimap
  const toggleMinimap = useCallback(() => {
    const next = !showMinimap
    if (controlledShowMinimap === undefined) setUncontrolledShowMinimap(next)
    onShowMinimapChange?.(next)
  }, [showMinimap, controlledShowMinimap, onShowMinimapChange])

  const [uncontrolledSnapToGrid, setUncontrolledSnapToGrid] = useState(defaultSnapToGrid)
  const snapToGrid = controlledSnapToGrid ?? uncontrolledSnapToGrid
  const toggleSnapToGrid = useCallback(() => {
    const next = !snapToGrid
    if (controlledSnapToGrid === undefined) setUncontrolledSnapToGrid(next)
    onSnapToGridChange?.(next)
  }, [snapToGrid, controlledSnapToGrid, onSnapToGridChange])

  const [uncontrolledShowCursors, setUncontrolledShowCursors] = useState(
    defaultShowCollaboratorCursors
  )
  const showCursors = controlledShowCursors ?? uncontrolledShowCursors
  const toggleCollaboratorCursors = useCallback(() => {
    const next = !showCursors
    if (controlledShowCursors === undefined) setUncontrolledShowCursors(next)
    onShowCollaboratorCursorsChange?.(next)
  }, [showCursors, controlledShowCursors, onShowCollaboratorCursorsChange])

  const [spaceHeld, setSpaceHeld] = useState(false)
  const effectiveMode: WorkflowInteractionMode = spaceHeld ? 'hand' : interactionMode

  const rootRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const mergedRootRef = useMemo(() => mergeRefs(rootRef, ref), [ref])

  const [containerSize, setContainerSize] = useState<WorkflowSize>({
    width: 0,
    height: 0
  })
  const [measuredSizes, setMeasuredSizes] = useState<Readonly<Record<string, WorkflowSize>>>({})
  const [measuredPortOffsets, setMeasuredPortOffsets] = useState<
    Readonly<Record<string, WorkflowPoint>>
  >({})
  const [wireDropPicker, setWireDropPicker] = useState<WireDropPickerState | null>(null)

  const contextWorldPointRef = useRef<WorkflowPoint>({ x: 160, y: 120 })
  const userAdjustedViewportRef = useRef(false)
  const lastAutoFitViewportRef = useRef<WorkflowViewport | null>(null)

  const snapshotRef = useRef(snapshot)
  const containerSizeRef = useRef(containerSize)
  const measuredSizesRef = useRef(measuredSizes)
  const measuredPortOffsetsRef = useRef(measuredPortOffsets)
  const viewportPaddingRef = useRef(viewportPadding)

  const hiddenByCollapsedAncestor = useMemo(
    () => collectHiddenByCollapsedAncestor(snapshot.nodes),
    [snapshot.nodes]
  )
  const hiddenByCollapsedAncestorRef = useRef(hiddenByCollapsedAncestor)

  useIsomorphicLayoutEffect(() => {
    canConnectRef.current = canConnect
    snapshotRef.current = snapshot
    containerSizeRef.current = containerSize
    measuredSizesRef.current = measuredSizes
    measuredPortOffsetsRef.current = measuredPortOffsets
    viewportPaddingRef.current = viewportPadding
    hiddenByCollapsedAncestorRef.current = hiddenByCollapsedAncestor
  })

  const catalog = useMemo<readonly WorkflowNodeCatalogItem[]>(() => {
    if (nodeCatalog) return nodeCatalog
    if (registry) return registry.list()
    return []
  }, [nodeCatalog, registry])

  // Measure viewport dimensions reactively (SSR-safe).
  useIsomorphicLayoutEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const update = (): void => {
      const w = el.clientWidth
      const h = el.clientHeight
      setContainerSize((prev) =>
        prev.width === w && prev.height === h ? prev : { width: w, height: h }
      )
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Optional initial fitView once container has real dimensions and nodes are present.
  const didInitialFitRef = useRef(false)
  const didPostMeasureFitRef = useRef(false)
  useEffect(() => {
    if (
      didInitialFitRef.current ||
      !fitViewOnMount ||
      declarativeViewport !== undefined ||
      declarativeDefaultViewport !== undefined
    ) {
      return
    }
    if (containerSize.width <= 0 || containerSize.height <= 0) return
    if (snapshot.nodes.length === 0) return
    didInitialFitRef.current = true
    const hidden = hiddenByCollapsedAncestorRef.current
    const visible = snapshotRef.current.nodes.filter((n) => !hidden.has(n.id))
    const bounds = getNodesBoundingRect(visible, measuredSizesRef.current)
    if (bounds) {
      const nextViewport = computeFitViewport(bounds, containerSize, {
        padding: 64,
        viewportPadding: viewportPaddingRef.current,
        minZoom,
        maxZoom: Math.min(maxZoom, 1.08)
      })
      lastAutoFitViewportRef.current = nextViewport
      activeController.setViewport(nextViewport)
    }
  }, [
    fitViewOnMount,
    declarativeViewport,
    declarativeDefaultViewport,
    containerSize,
    snapshot.nodes.length,
    activeController,
    minZoom,
    maxZoom
  ])

  // Re-run initial fitView once right after first real card measurements commit (never overriding user pan/zoom).
  useEffect(() => {
    if (
      !fitViewOnMount ||
      !didInitialFitRef.current ||
      didPostMeasureFitRef.current ||
      userAdjustedViewportRef.current ||
      declarativeViewport !== undefined ||
      declarativeDefaultViewport !== undefined
    ) {
      return
    }
    if (containerSize.width <= 0 || containerSize.height <= 0) return
    if (Object.keys(measuredSizes).length === 0) return
    const lastAuto = lastAutoFitViewportRef.current
    const currVp = snapshotRef.current.viewport
    if (
      lastAuto &&
      (Math.abs(currVp.x - lastAuto.x) > 0.5 ||
        Math.abs(currVp.y - lastAuto.y) > 0.5 ||
        Math.abs(currVp.zoom - lastAuto.zoom) > 0.001)
    ) {
      userAdjustedViewportRef.current = true
      didPostMeasureFitRef.current = true
      return
    }
    const hidden = hiddenByCollapsedAncestorRef.current
    const visible = snapshotRef.current.nodes.filter((n) => !hidden.has(n.id))
    const bounds = getNodesBoundingRect(visible, measuredSizes)
    didPostMeasureFitRef.current = true
    if (bounds) {
      const nextViewport = computeFitViewport(bounds, containerSize, {
        padding: 64,
        viewportPadding: viewportPaddingRef.current,
        minZoom,
        maxZoom: Math.min(maxZoom, 1.08)
      })
      lastAutoFitViewportRef.current = nextViewport
      activeController.setViewport(nextViewport)
    }
  }, [
    fitViewOnMount,
    declarativeViewport,
    declarativeDefaultViewport,
    containerSize,
    measuredSizes,
    activeController,
    minZoom,
    maxZoom
  ])

  // Prune stale measurements for removed nodes.
  useEffect(() => {
    const validIds = new Set(snapshot.nodes.map((n) => n.id))
    setMeasuredSizes((prev) => {
      const keys = Object.keys(prev)
      if (keys.every((id) => validIds.has(id))) return prev
      const next: Record<string, WorkflowSize> = {}
      for (const id of keys) {
        const val = prev[id]
        if (validIds.has(id) && val) next[id] = val
      }
      return next
    })
    setMeasuredPortOffsets((prev) => {
      const keys = Object.keys(prev)
      let stale = false
      for (const key of keys) {
        if (!validIds.has(extractNodeIdFromPortKey(key))) {
          stale = true
          break
        }
      }
      if (!stale) return prev
      const next: Record<string, WorkflowPoint> = {}
      for (const key of keys) {
        const val = prev[key]
        if (validIds.has(extractNodeIdFromPortKey(key)) && val) {
          next[key] = val
        }
      }
      return next
    })
  }, [snapshot.nodes])

  // Track measured card sizes & exact port offsets for dead-center edge attachment.
  const handleMeasureNode = useCallback(
    (nodeId: string, size: WorkflowSize, portOffsets: Readonly<Record<string, WorkflowPoint>>) => {
      setMeasuredSizes((prev) => {
        const curr = prev[nodeId]
        if (
          curr &&
          Math.abs(curr.width - size.width) < 0.5 &&
          Math.abs(curr.height - size.height) < 0.5
        ) {
          return prev
        }
        return { ...prev, [nodeId]: size }
      })
      setMeasuredPortOffsets((prev) => {
        let prevCount = 0
        for (const key of Object.keys(prev)) {
          if (extractNodeIdFromPortKey(key) === nodeId) prevCount += 1
        }
        const nextEntries = Object.entries(portOffsets)
        let changed = prevCount !== nextEntries.length
        if (!changed) {
          for (const [key, pt] of nextEntries) {
            const curr = prev[key]
            if (!curr || Math.abs(curr.x - pt.x) >= 0.5 || Math.abs(curr.y - pt.y) >= 0.5) {
              changed = true
              break
            }
          }
        }
        if (!changed) return prev
        const next: Record<string, WorkflowPoint> = {}
        for (const [key, pt] of Object.entries(prev)) {
          if (extractNodeIdFromPortKey(key) !== nodeId) {
            next[key] = pt
          }
        }
        for (const [key, pt] of nextEntries) {
          next[key] = pt
        }
        return next
      })
    },
    []
  )

  const handleFitView = useCallback(() => {
    userAdjustedViewportRef.current = true
    const size = containerSizeRef.current
    if (size.width <= 0 || size.height <= 0) return
    const hidden = hiddenByCollapsedAncestorRef.current
    const visible = snapshotRef.current.nodes.filter((n) => !hidden.has(n.id))
    const bounds = getNodesBoundingRect(visible, measuredSizesRef.current)
    if (!bounds) {
      activeController.setViewport({ x: 0, y: 0, zoom: 1 })
      return
    }
    activeController.setViewport(
      computeFitViewport(bounds, size, {
        padding: 64,
        viewportPadding: viewportPaddingRef.current,
        minZoom,
        maxZoom: Math.min(maxZoom, 1.15)
      })
    )
  }, [activeController, minZoom, maxZoom])

  const handleZoomAtCenter = useCallback(
    (nextZoom: number) => {
      userAdjustedViewportRef.current = true
      const size = containerSizeRef.current
      const safe = resolveViewportSafeArea(size, viewportPaddingRef.current)
      activeController.zoomTo(nextZoom, {
        x: safe.x + safe.width / 2,
        y: safe.y + safe.height / 2
      })
    },
    [activeController]
  )

  const handlePanToWorldCenter = useCallback(
    (worldX: number, worldY: number) => {
      userAdjustedViewportRef.current = true
      const size = containerSizeRef.current
      const safe = resolveViewportSafeArea(size, viewportPaddingRef.current)
      const zoom = snapshotRef.current.viewport.zoom
      activeController.setViewport({
        x: safe.x + safe.width / 2 - worldX * zoom,
        y: safe.y + safe.height / 2 - worldY * zoom,
        zoom
      })
    },
    [activeController]
  )

  // Non-passive wheel listener: Ctrl/Cmd+wheel zooms at cursor; regular wheel pans smoothly.
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return

    const onWheel = (event: WheelEvent): void => {
      const target = event.target instanceof Element ? event.target : null
      if (!event.ctrlKey && !event.metaKey && target?.closest('[data-canvas-scrollable]')) {
        return
      }
      event.preventDefault()
      userAdjustedViewportRef.current = true

      const unitScale =
        event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? WHEEL_PAGE_PX : 1
      const dx = event.deltaX * unitScale
      const dy = event.deltaY * unitScale

      if (event.ctrlKey || event.metaKey) {
        const rect = el.getBoundingClientRect()
        const clampedDy = clamp(dy, -60, 60)
        const factor = Math.exp(-clampedDy * 0.004)
        const currentZoom = snapshotRef.current.viewport.zoom
        activeController.zoomTo(clamp(currentZoom * factor, minZoom, maxZoom), {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top
        })
      } else {
        activeController.panBy(-dx, -dy)
      }
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
    }
  }, [activeController, minZoom, maxZoom])

  // Bridge flushArrowNudge cleanly between gesture hook and keyboard hook without circular deps.
  const flushArrowNudgeRef = useRef<() => void>(() => undefined)
  const flushArrowNudgeProxy = useCallback(() => {
    flushArrowNudgeRef.current()
  }, [])

  const gestures = useCanvasGestures({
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
    catalogLength: catalog.length,
    declarativeEdges,
    onEdgesChange,
    onConnectCallback,
    onDropConnectNew,
    onNodeClick,
    onPaneClick,
    onCursorMove,
    flushArrowNudge: flushArrowNudgeProxy,
    setSpaceHeld,
    setWireDropPicker
  })

  const { flushArrowNudge, handleKeyDown } = useCanvasKeyboard({
    activeController,
    snapshotRef,
    readOnly,
    snapToGrid,
    gridSize,
    minZoom,
    maxZoom,
    wireDropPicker,
    setWireDropPicker,
    setSpaceHeld,
    setInteractionMode,
    handleFitView,
    handleZoomAtCenter,
    hasActiveGesture: gestures.hasActiveGesture,
    cancelActiveGesture: gestures.cancelActiveGesture
  })
  useIsomorphicLayoutEffect(() => {
    flushArrowNudgeRef.current = flushArrowNudge
  }, [flushArrowNudge])

  // Purely precompute compatible target ports while wiring (zero ref reads during render).
  const compatiblePortKeys = useMemo<ReadonlySet<string> | null>(() => {
    if (!gestures.wireOrigin) return null
    const origin = gestures.wireOrigin
    const targetKind: 'input' | 'output' = origin.kind === 'output' ? 'input' : 'output'
    const keys = new Set<string>()
    for (const candidateNode of snapshot.nodes) {
      if (candidateNode.id === origin.nodeId) continue
      const candidatePorts =
        targetKind === 'input' ? (candidateNode.inputs ?? []) : (candidateNode.outputs ?? [])
      for (const candidatePort of candidatePorts) {
        const connection: WorkflowConnection =
          origin.kind === 'output'
            ? {
                source: origin.nodeId,
                sourcePort: origin.portId,
                target: candidateNode.id,
                targetPort: candidatePort.id
              }
            : {
                source: candidateNode.id,
                sourcePort: candidatePort.id,
                target: origin.nodeId,
                targetPort: origin.portId
              }
        if (validateWorkflowConnection(connection, snapshot.nodes, snapshot.edges, canConnect)) {
          keys.add(`${candidateNode.id}:${targetKind}:${candidatePort.id}`)
        }
      }
    }
    return keys
  }, [gestures.wireOrigin, snapshot.nodes, snapshot.edges, canConnect])

  const emitNewEdges = useCallback(
    (beforeIds: ReadonlySet<string>) => {
      if (!onConnectCallback) return
      for (const edge of activeController.getSnapshot().edges) {
        if (!beforeIds.has(edge.id)) {
          onConnectCallback({
            source: edge.source,
            sourcePort: edge.sourcePort,
            target: edge.target,
            targetPort: edge.targetPort
          })
        }
      }
    },
    [activeController, onConnectCallback]
  )

  const handleAutoLayout = useCallback(() => {
    if (readOnly) return
    flushArrowNudge()
    activeController.autoLayout({
      direction: layoutDirection,
      measuredSizes: measuredSizesRef.current
    })
    const size = containerSizeRef.current
    if (size.width > 0 && size.height > 0) {
      const latestNodes = activeController.getSnapshot().nodes
      const hidden = collectHiddenByCollapsedAncestor(latestNodes)
      const visible = latestNodes.filter((n) => !hidden.has(n.id))
      const bounds = getNodesBoundingRect(visible, measuredSizesRef.current)
      if (bounds) {
        activeController.setViewport(
          computeFitViewport(bounds, size, {
            padding: 64,
            viewportPadding: viewportPaddingRef.current,
            minZoom,
            maxZoom: Math.min(maxZoom, 1.08)
          })
        )
      }
    }
  }, [readOnly, flushArrowNudge, activeController, layoutDirection, minZoom, maxZoom])

  const handleAddNodeAtPosition = useCallback(
    (item: WorkflowNodeCatalogItem, worldPosition?: WorkflowPoint) => {
      if (readOnly) return
      flushArrowNudge()
      const snap = snapshotRef.current
      const size = containerSizeRef.current
      const safe = resolveViewportSafeArea(size, viewportPaddingRef.current)
      const isContainerItem = item.variant === 'container'
      const w =
        item.defaultWidth ?? (isContainerItem ? DEFAULT_CONTAINER_WIDTH : DEFAULT_NODE_WIDTH)
      const h =
        item.defaultHeight ?? (isContainerItem ? DEFAULT_CONTAINER_HEIGHT : DEFAULT_NODE_HEIGHT)
      const hidden = hiddenByCollapsedAncestorRef.current
      const visibleNodes = snap.nodes.filter((n) => !hidden.has(n.id))
      const preferredCenterPos: WorkflowPoint = {
        x: Math.round((safe.x + safe.width / 2 - snap.viewport.x) / snap.viewport.zoom - w / 2),
        y: Math.round((safe.y + safe.height / 2 - snap.viewport.y) / snap.viewport.zoom - h / 2)
      }
      const targetPos: WorkflowPoint =
        worldPosition ??
        findNonOverlappingPosition(
          preferredCenterPos,
          { width: w, height: h },
          visibleNodes,
          measuredSizesRef.current
        )
      const pos = snapToGrid ? snapPointToGrid(targetPos, gridSize) : targetPos
      const parentContainer =
        worldPosition && item.variant !== 'container' && item.variant !== 'note'
          ? findContainerAtWorldPoint(visibleNodes, worldPosition, measuredSizesRef.current)
          : null
      activeController.addNode({
        ...buildCatalogNodeFields(item),
        parentId: parentContainer?.id,
        position: pos
      })
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [readOnly, snapToGrid, gridSize, activeController, flushArrowNudge]
  )

  const handleAddStickyNote = useCallback(
    (worldPosition?: WorkflowPoint) => {
      if (readOnly || !enableNotes) return
      flushArrowNudge()
      const snap = snapshotRef.current
      const size = containerSizeRef.current
      const safe = resolveViewportSafeArea(size, viewportPaddingRef.current)
      const w = 236
      const h = 136
      const targetPos: WorkflowPoint = worldPosition ?? {
        x: Math.round((safe.x + safe.width / 2 - snap.viewport.x) / snap.viewport.zoom - w / 2),
        y: Math.round((safe.y + safe.height / 2 - snap.viewport.y) / snap.viewport.zoom - h / 2)
      }
      const pos = snapToGrid ? snapPointToGrid(targetPos, gridSize) : targetPos
      activeController.addNode({
        type: 'kumi-note',
        variant: 'note',
        noteColor: 'amber',
        title: labels.addStickyNote,
        position: pos,
        width: w,
        height: h,
        resizable: true,
        collapsible: false,
        inputs: [],
        outputs: [],
        data: { text: '' }
      })
    },
    [
      readOnly,
      enableNotes,
      snapToGrid,
      gridSize,
      activeController,
      flushArrowNudge,
      labels.addStickyNote
    ]
  )

  const handleInsertNodeOnEdge = useCallback(
    (edgeId: string, item: WorkflowNodeCatalogItem) => {
      if (readOnly) return
      flushArrowNudge()
      const beforeIds = new Set(activeController.getSnapshot().edges.map((e) => e.id))
      const created = activeController.insertNodeOnEdge(edgeId, buildCatalogNodeFields(item), {
        measuredSizes: measuredSizesRef.current,
        snapToGrid
      })
      if (created) emitNewEdges(beforeIds)
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [readOnly, activeController, flushArrowNudge, snapToGrid, emitNewEdges]
  )

  const handleAppendConnectedNode = useCallback(
    (sourceNodeId: string, sourcePortId: string, item: WorkflowNodeCatalogItem) => {
      if (readOnly) return
      flushArrowNudge()
      const beforeIds = new Set(activeController.getSnapshot().edges.map((e) => e.id))
      const created = activeController.appendConnectedNode(
        sourceNodeId,
        sourcePortId,
        buildCatalogNodeFields(item),
        { measuredSizes: measuredSizesRef.current, snapToGrid }
      )
      if (created) emitNewEdges(beforeIds)
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [readOnly, activeController, flushArrowNudge, snapToGrid, emitNewEdges]
  )

  const handlePrependConnectedNode = useCallback(
    (targetNodeId: string, targetPortId: string, item: WorkflowNodeCatalogItem) => {
      if (readOnly) return
      flushArrowNudge()
      const beforeIds = new Set(activeController.getSnapshot().edges.map((e) => e.id))
      const created = activeController.prependConnectedNode(
        targetNodeId,
        targetPortId,
        buildCatalogNodeFields(item),
        { measuredSizes: measuredSizesRef.current, snapToGrid }
      )
      if (created) emitNewEdges(beforeIds)
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [readOnly, activeController, flushArrowNudge, snapToGrid, emitNewEdges]
  )

  const handleChangeNodeType = useCallback(
    (targetNode: WorkflowNode, item: WorkflowNodeCatalogItem) => {
      if (readOnly || targetNode.locked) return
      flushArrowNudge()
      if (onChangeNodeType) {
        onChangeNodeType(targetNode, item)
        return
      }
      const replaced = activeController.changeNodeType(targetNode.id, buildCatalogNodeFields(item))
      if (replaced) {
        onNodeClick?.(replaced)
      }
    },
    [readOnly, flushArrowNudge, onChangeNodeType, activeController, onNodeClick]
  )

  const handleFocusNodeById = useCallback(
    (nodeId: string) => {
      userAdjustedViewportRef.current = true
      const size = containerSizeRef.current
      const currentNodes = activeController.getSnapshot().nodes
      const target = currentNodes.find((n) => n.id === nodeId)
      if (target && hiddenByCollapsedAncestorRef.current.has(nodeId)) {
        const byId = new Map<string, WorkflowNode>()
        for (const n of currentNodes) byId.set(n.id, n)
        let cursor = target.parentId
        const seen = new Set<string>([nodeId])
        while (cursor && !seen.has(cursor)) {
          seen.add(cursor)
          const ancestor = byId.get(cursor)
          if (ancestor?.variant === 'container' && ancestor.collapsed) {
            activeController.toggleNodeCollapse(ancestor.id, false)
          }
          cursor = ancestor?.parentId
        }
      }
      activeController.selectNodes([nodeId], 'replace')
      if (size.width > 0 && size.height > 0) {
        activeController.focusNode(nodeId, size, {
          viewportPadding: viewportPaddingRef.current,
          measuredSizes: measuredSizesRef.current
        })
      }
      if (target) {
        onNodeClick?.(target)
      }
    },
    [activeController, onNodeClick]
  )

  // Hoisted stable callbacks so panning/zooming never re-renders memoized node cards or edges.
  const handleSelectEdge = useCallback(
    (edge: WorkflowEdge, additive: boolean) => {
      rootRef.current?.focus({ preventScroll: true })
      activeController.selectEdges([edge.id], additive ? 'toggle' : 'replace')
      onEdgeClick?.(edge)
    },
    [activeController, onEdgeClick]
  )

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      flushArrowNudge()
      activeController.removeEdges([edgeId])
    },
    [activeController, flushArrowNudge]
  )

  const handleUpdateNodeData = useCallback(
    (id: string, updater: unknown | ((prev: unknown) => unknown)) => {
      flushArrowNudge()
      activeController.updateNodeData(id, updater)
    },
    [activeController, flushArrowNudge]
  )

  const handleUpdateNode = useCallback(
    (id: string, patch: WorkflowNodePatch) => {
      flushArrowNudge()
      activeController.updateNode(id, patch)
    },
    [activeController, flushArrowNudge]
  )

  const handleBeginNoteTransaction = useCallback(() => {
    flushArrowNudge()
    activeController.beginTransaction()
  }, [activeController, flushArrowNudge])

  const handleCommitNoteTransaction = useCallback(() => {
    activeController.commitTransaction()
  }, [activeController])

  const handleSelectNode = useCallback(
    (targetNode: WorkflowNode, additive: boolean) => {
      const wasSelected = snapshotRef.current.selectedNodeIds.includes(targetNode.id)
      activeController.selectNodes([targetNode.id], additive ? 'toggle' : 'replace')
      if (!(additive && wasSelected)) {
        onNodeClick?.(targetNode)
      }
    },
    [activeController, onNodeClick]
  )

  const handleToggleNodeCollapse = useCallback(
    (id: string) => {
      flushArrowNudge()
      activeController.toggleNodeCollapse(id)
    },
    [activeController, flushArrowNudge]
  )

  const handleDetachNode = useCallback(
    (id: string) => {
      flushArrowNudge()
      activeController.reparentNode(id, undefined)
    },
    [activeController, flushArrowNudge]
  )

  const handleDuplicateNode = useCallback(
    (id: string) => {
      flushArrowNudge()
      activeController.selectNodes([id], 'replace')
      activeController.duplicateSelection()
    },
    [activeController, flushArrowNudge]
  )

  const handleDeleteNode = useCallback(
    (id: string) => {
      flushArrowNudge()
      activeController.removeNodes([id])
    },
    [activeController, flushArrowNudge]
  )

  const handleAddNodeAtCenter = useCallback(
    (item: WorkflowNodeCatalogItem) => {
      handleAddNodeAtPosition(item)
    },
    [handleAddNodeAtPosition]
  )

  const handleAddStickyNoteAtCenter = useCallback(() => {
    handleAddStickyNote()
  }, [handleAddStickyNote])

  const handleUndo = useCallback(() => {
    flushArrowNudge()
    activeController.undo()
  }, [activeController, flushArrowNudge])

  const handleRedo = useCallback(() => {
    flushArrowNudge()
    activeController.redo()
  }, [activeController, flushArrowNudge])

  const handleZoomIn = useCallback(() => {
    handleZoomAtCenter(stepZoomStop(snapshotRef.current.viewport.zoom, 1, minZoom, maxZoom))
  }, [handleZoomAtCenter, minZoom, maxZoom])

  const handleZoomOut = useCallback(() => {
    handleZoomAtCenter(stepZoomStop(snapshotRef.current.viewport.zoom, -1, minZoom, maxZoom))
  }, [handleZoomAtCenter, minZoom, maxZoom])

  const handleAddCatalogChildNode = useCallback(
    (containerNode: WorkflowNode, item: WorkflowNodeCatalogItem) => {
      if (readOnly) return
      flushArrowNudge()
      if (containerNode.collapsed) {
        activeController.toggleNodeCollapse(containerNode.id, false)
      }
      const existingChildren = activeController
        .getSnapshot()
        .nodes.filter((n) => n.parentId === containerNode.id)
      const childW = item.defaultWidth ?? DEFAULT_NODE_WIDTH
      const childH = item.defaultHeight ?? DEFAULT_NODE_HEIGHT
      const colStep = Math.max(childW + 60, 300)
      const rowStep = Math.max(childH + 36, 164)
      const baseX = Math.round(containerNode.position.x + CONTAINER_PADDING)
      const baseY = Math.round(
        containerNode.position.y + CONTAINER_HEADER_HEIGHT + CONTAINER_PADDING
      )
      const childRects = existingChildren.map((child) =>
        getNodeRect(child, measuredSizesRef.current)
      )
      let targetPos: WorkflowPoint = { x: baseX, y: baseY }
      for (let slot = existingChildren.length; slot < existingChildren.length + 12; slot += 1) {
        const col = slot % 2
        const row = Math.floor(slot / 2)
        const candidate: WorkflowPoint = {
          x: Math.round(baseX + col * colStep),
          y: Math.round(baseY + row * rowStep)
        }
        const candidateRect = {
          x: candidate.x - 16,
          y: candidate.y - 16,
          width: childW + 32,
          height: childH + 32
        }
        if (!childRects.some((r) => rectsIntersect(candidateRect, r))) {
          targetPos = candidate
          break
        }
      }
      const pos = snapToGrid ? snapPointToGrid(targetPos, gridSize) : targetPos
      activeController.addNode({
        ...buildCatalogNodeFields(item),
        parentId: containerNode.id,
        position: pos
      })
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [readOnly, flushArrowNudge, snapToGrid, gridSize, activeController]
  )

  const handleSelectWireDropNode = useCallback(
    (item: WorkflowNodeCatalogItem) => {
      if (!wireDropPicker || readOnly) return
      flushArrowNudge()
      const { fromNodeId, fromPortId, fromKind, worldPoint } = wireDropPicker
      const w = item.defaultWidth ?? DEFAULT_NODE_WIDTH
      const targetPos: WorkflowPoint =
        fromKind === 'output'
          ? { x: Math.round(worldPoint.x), y: Math.round(worldPoint.y - 24) }
          : {
              x: Math.round(worldPoint.x - w),
              y: Math.round(worldPoint.y - 24)
            }
      const snap = snapshotRef.current
      const hidden = hiddenByCollapsedAncestorRef.current
      const containerAtDrop = findContainerAtWorldPoint(
        snap.nodes.filter((n) => !hidden.has(n.id)),
        worldPoint,
        measuredSizesRef.current
      )
      const beforeIds = new Set(activeController.getSnapshot().edges.map((e) => e.id))
      const nodeInput = {
        ...buildCatalogNodeFields(item),
        parentId: containerAtDrop?.id,
        position: targetPos
      }
      const created =
        fromKind === 'output'
          ? activeController.appendConnectedNode(fromNodeId, fromPortId, nodeInput, {
              measuredSizes: measuredSizesRef.current,
              snapToGrid
            })
          : activeController.prependConnectedNode(fromNodeId, fromPortId, nodeInput, {
              measuredSizes: measuredSizesRef.current,
              snapToGrid
            })
      if (created) emitNewEdges(beforeIds)
      setWireDropPicker(null)
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [wireDropPicker, readOnly, flushArrowNudge, activeController, snapToGrid, emitNewEdges]
  )

  const handleCloseWireDropPicker = useCallback(() => {
    setWireDropPicker(null)
  }, [])

  const getCanvasContextMenuItems = useCallback((): readonly AdapterMenuItem[] => {
    const worldPt = contextWorldPointRef.current
    const defaults: AdapterMenuItem[] = []
    if (!readOnly && (catalog.length > 0 || enableNotes)) {
      if (catalog.length > 0) {
        defaults.push({
          type: 'submenu',
          id: 'kumi-canvas-add-here',
          label: labels.addNodeHere,
          icon: <Plus size={14} />,
          items: catalog.map((item) => ({
            id: `kumi-canvas-add-${item.type}`,
            label: item.label,
            icon: item.icon,
            onSelect: () => handleAddNodeAtPosition(item, worldPt)
          }))
        })
      }
      if (enableNotes) {
        defaults.push({
          id: 'kumi-canvas-add-note',
          label: labels.addStickyNote,
          icon: <StickyNote size={14} />,
          onSelect: () => handleAddStickyNote(worldPt)
        })
      }
      defaults.push({ type: 'separator', id: 'kumi-canvas-sep-1' })
    }
    if (!readOnly && snapshotRef.current.nodes.length > 0) {
      defaults.push({
        id: 'kumi-canvas-layout',
        label: labels.autoLayout,
        icon: <WorkflowIcon size={14} />,
        onSelect: handleAutoLayout
      })
    }
    defaults.push({
      id: 'kumi-canvas-fit',
      label: labels.fitView,
      icon: <Maximize2 size={14} />,
      shortcut: '0',
      onSelect: handleFitView
    })
    if (snapshotRef.current.nodes.length > 0) {
      defaults.push({
        id: 'kumi-canvas-select-all',
        label: labels.selectAll,
        icon: <CheckSquare size={14} />,
        shortcut: '⌘A',
        onSelect: () => activeController.selectAll()
      })
    }

    const custom = getCanvasMenuItems?.(worldPt)
    if (!custom) return defaults
    if (custom.placement === 'replace') return custom.items
    if (custom.placement === 'before') {
      return custom.items.length > 0 && defaults.length > 0
        ? [...custom.items, { type: 'separator', id: 'kumi-canvas-custom-before' }, ...defaults]
        : [...custom.items, ...defaults]
    }
    return custom.items.length > 0 && defaults.length > 0
      ? [...defaults, { type: 'separator', id: 'kumi-canvas-custom-after' }, ...custom.items]
      : [...defaults, ...custom.items]
  }, [
    readOnly,
    catalog,
    enableNotes,
    labels,
    handleAddNodeAtPosition,
    handleAddStickyNote,
    handleAutoLayout,
    handleFitView,
    activeController,
    getCanvasMenuItems
  ])

  const connectableCatalog = useMemo(
    () => catalog.filter((item) => item.variant !== 'note' && (item.inputs?.length ?? 1) > 0),
    [catalog]
  )
  const prependCatalog = useMemo(
    () => catalog.filter((item) => item.variant !== 'note' && (item.outputs?.length ?? 1) > 0),
    [catalog]
  )
  const changeCatalog = useMemo(
    () => catalog.filter((item) => item.variant !== 'note' && item.variant !== 'container'),
    [catalog]
  )
  const childCatalog = useMemo(
    () => catalog.filter((item) => item.variant !== 'note' && item.variant !== 'container'),
    [catalog]
  )

  const wireDropCatalog = useMemo(() => {
    if (!wireDropPicker) return []
    const originNode = snapshot.nodes.find((n) => n.id === wireDropPicker.fromNodeId)
    const originPort =
      wireDropPicker.fromKind === 'output'
        ? originNode?.outputs?.find((p) => p.id === wireDropPicker.fromPortId)
        : originNode?.inputs?.find((p) => p.id === wireDropPicker.fromPortId)
    const base = wireDropPicker.fromKind === 'output' ? connectableCatalog : prependCatalog
    const expectedType = originPort?.dataType
    if (!expectedType || expectedType === 'any') return base
    return base.filter((item) => {
      const targetPorts = wireDropPicker.fromKind === 'output' ? item.inputs : item.outputs
      if (!targetPorts || targetPorts.length === 0) return true
      return targetPorts.some(
        (p) => !p.dataType || p.dataType === 'any' || p.dataType === expectedType
      )
    })
  }, [wireDropPicker, snapshot.nodes, connectableCatalog, prependCatalog])

  const orderedNodes = useMemo(() => sortNodesByContainerDepth(snapshot.nodes), [snapshot.nodes])
  const visibleOrderedNodes = useMemo(
    () => orderedNodes.filter((n) => !hiddenByCollapsedAncestor.has(n.id)),
    [orderedNodes, hiddenByCollapsedAncestor]
  )
  const visibleContainerNodes = useMemo(
    () => visibleOrderedNodes.filter((n) => n.variant === 'container'),
    [visibleOrderedNodes]
  )
  const visibleRegularNodes = useMemo(
    () => visibleOrderedNodes.filter((n) => n.variant !== 'container'),
    [visibleOrderedNodes]
  )
  const visibleEdges = useMemo(
    () =>
      snapshot.edges.filter(
        (e) => !hiddenByCollapsedAncestor.has(e.source) && !hiddenByCollapsedAncestor.has(e.target)
      ),
    [snapshot.edges, hiddenByCollapsedAncestor]
  )

  const childCountByContainerId = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const node of snapshot.nodes) {
      if (node.parentId) {
        counts[node.parentId] = (counts[node.parentId] ?? 0) + 1
      }
    }
    return counts
  }, [snapshot.nodes])

  const outgoingCountByPortByNode = useMemo(() => {
    const counts: Record<string, Record<string, number>> = {}
    for (const edge of snapshot.edges) {
      const nodeBucket = counts[edge.source] ?? {}
      nodeBucket[edge.sourcePort] = (nodeBucket[edge.sourcePort] ?? 0) + 1
      counts[edge.source] = nodeBucket
    }
    return counts
  }, [snapshot.edges])

  const incomingCountByPortByNode = useMemo(() => {
    const counts: Record<string, Record<string, number>> = {}
    for (const edge of snapshot.edges) {
      const nodeBucket = counts[edge.target] ?? {}
      nodeBucket[edge.targetPort] = (nodeBucket[edge.targetPort] ?? 0) + 1
      counts[edge.target] = nodeBucket
    }
    return counts
  }, [snapshot.edges])

  const { outgoingStatusByPortByNode, incomingStatusByPortByNode } = useMemo(() => {
    const outMap: Record<string, Record<string, WorkflowEdgeStatus>> = {}
    const inMap: Record<string, Record<string, WorkflowEdgeStatus>> = {}
    for (const edge of snapshot.edges) {
      const effectiveStatus: WorkflowEdgeStatus =
        edge.status && edge.status !== 'idle'
          ? edge.status
          : edge.animated
            ? 'running'
            : edge.sourcePort === 'fail-branch' || edge.sourcePort === 'on-fail'
              ? 'exception'
              : 'idle'

      const outBucket = outMap[edge.source] ?? {}
      const prevOut = outBucket[edge.sourcePort]
      if (!prevOut || EDGE_STATUS_PRIORITY[effectiveStatus] > EDGE_STATUS_PRIORITY[prevOut]) {
        outBucket[edge.sourcePort] = effectiveStatus
      }
      outMap[edge.source] = outBucket

      const inBucket = inMap[edge.target] ?? {}
      const prevIn = inBucket[edge.targetPort]
      if (!prevIn || EDGE_STATUS_PRIORITY[effectiveStatus] > EDGE_STATUS_PRIORITY[prevIn]) {
        inBucket[edge.targetPort] = effectiveStatus
      }
      inMap[edge.target] = inBucket
    }
    return { outgoingStatusByPortByNode: outMap, incomingStatusByPortByNode: inMap }
  }, [snapshot.edges])

  const remoteCollaborators = useMemo(
    () => (collaborators ?? []).filter((peer) => !peer.isSelf),
    [collaborators]
  )

  const collaboratorsByNodeId = useMemo(() => {
    const map: Record<string, WorkflowCollaborator[]> = {}
    for (const peer of remoteCollaborators) {
      const activeIds = new Set<string>(peer.selectedNodeIds ?? [])
      if (peer.editingNodeId) activeIds.add(peer.editingNodeId)
      for (const nodeId of activeIds) {
        const list = map[nodeId] ?? []
        list.push(peer)
        map[nodeId] = list
      }
    }
    return map
  }, [remoteCollaborators])

  const remoteCursorPeers = useMemo(
    () => (showCursors ? remoteCollaborators.filter((peer) => Boolean(peer.cursor)) : []),
    [showCursors, remoteCollaborators]
  )

  const highlightedNodeSet = useMemo(() => new Set(highlightedNodeIds ?? []), [highlightedNodeIds])
  const selectedNodeSet = useMemo(
    () => new Set(snapshot.selectedNodeIds),
    [snapshot.selectedNodeIds]
  )
  const snappedPortKey =
    gestures.draftWire?.snappedTarget && gestures.draftWire
      ? `${gestures.draftWire.snappedTarget.nodeId}:${gestures.draftWire.fromKind === 'output' ? 'input' : 'output'}:${gestures.draftWire.snappedTarget.portId}`
      : null

  const gridSpacing = useMemo(() => {
    let step = Math.max(1, gridSize) * Math.max(0.05, snapshot.viewport.zoom)
    while (step < 10) {
      step *= 2
    }
    return step
  }, [gridSize, snapshot.viewport.zoom])
  const gridDotSize = clamp(1.15 * Math.sqrt(snapshot.viewport.zoom), 0.9, 1.8)
  const gridStyle = useMemo<CSSProperties>(
    () => ({
      backgroundSize: `${gridSpacing}px ${gridSpacing}px`,
      backgroundPosition: `${snapshot.viewport.x}px ${snapshot.viewport.y}px`,
      // Why: CSS custom property passes zoom-adapted dot radius cleanly into radial-gradient grid.
      ...({ '--_kumi-grid-dot': `${gridDotSize}px` } as CSSProperties)
    }),
    [gridSpacing, gridDotSize, snapshot.viewport.x, snapshot.viewport.y]
  )

  const worldStyle = useMemo<CSSProperties>(
    () => ({
      transform: `translate3d(${snapshot.viewport.x}px, ${snapshot.viewport.y}px, 0) scale(${snapshot.viewport.zoom})`
    }),
    [snapshot.viewport.x, snapshot.viewport.y, snapshot.viewport.zoom]
  )

  const renderNodeCard = (node: WorkflowNode): ReactNode => {
    const def = registry?.get(node.type)
    const bodyRenderer = def?.render ?? renderNode
    return (
      <CanvasNodeCard
        key={node.id}
        node={node}
        selected={selectedNodeSet.has(node.id)}
        dragging={gestures.draggingNodeIds.has(node.id)}
        highlighted={highlightedNodeSet.has(node.id)}
        dropTarget={node.variant === 'container' && gestures.dropTargetContainerId === node.id}
        childCount={childCountByContainerId[node.id] ?? 0}
        issueSummary={issueCountByNodeId?.[node.id]}
        activeCollaborators={collaboratorsByNodeId[node.id]}
        readOnly={readOnly}
        contextMenuEnabled={contextMenuEnabled}
        portLabels={portLabels}
        nodeIconStyle={nodeIconStyle}
        connectCatalog={connectableCatalog}
        prependCatalog={prependCatalog}
        changeCatalog={changeCatalog}
        childCatalog={childCatalog}
        outgoingCountByPort={outgoingCountByPortByNode[node.id]}
        incomingCountByPort={incomingCountByPortByNode[node.id]}
        outgoingStatusByPort={outgoingStatusByPortByNode[node.id]}
        incomingStatusByPort={incomingStatusByPortByNode[node.id]}
        activeWireFrom={gestures.wireOrigin}
        snappedPortKey={snappedPortKey}
        compatiblePortKeys={compatiblePortKeys}
        renderBody={bodyRenderer}
        renderHeaderActions={renderNodeHeaderActions}
        renderFloatingToolbar={renderNodeFloatingToolbar}
        getNodeMenuItems={getNodeMenuItems}
        labels={labels}
        unstyled={unstyled}
        classNames={classNames}
        onUpdateData={handleUpdateNodeData}
        onUpdateNode={handleUpdateNode}
        onBeginTransaction={handleBeginNoteTransaction}
        onCommitTransaction={handleCommitNoteTransaction}
        onSelectNode={handleSelectNode}
        onDoubleClickNode={onNodeDoubleClick}
        onRunNode={onRunNode}
        onAddChildNode={onAddChildNode}
        onAddCatalogChildNode={handleAddCatalogChildNode}
        onAppendConnectedNode={handleAppendConnectedNode}
        onPrependConnectedNode={handlePrependConnectedNode}
        onChangeNodeType={handleChangeNodeType}
        onStartNodeDrag={gestures.handleStartNodeDrag}
        onStartNodeResize={gestures.handleStartNodeResize}
        onStartPortWire={gestures.handleStartPortWire}
        onToggleCollapse={handleToggleNodeCollapse}
        onDetachNode={handleDetachNode}
        onDuplicateNode={handleDuplicateNode}
        onDeleteNode={handleDeleteNode}
        onMeasureNode={handleMeasureNode}
      />
    )
  }

  const viewportStage = (
    <div
      ref={viewportRef}
      data-slot="viewport"
      dir="ltr"
      data-mode={effectiveMode}
      data-panning={gestures.isPanning ? '' : undefined}
      data-wiring={gestures.draftWire ? '' : undefined}
      className={cx(!unstyled && 'kumi-canvas-viewport', classNames?.viewport) || undefined}
      onPointerDown={gestures.handleViewportPointerDown}
      onPointerMove={gestures.handleViewportPointerMove}
      onPointerUp={gestures.handleViewportPointerUp}
      onPointerCancel={gestures.handleViewportPointerCancel}
      onPointerLeave={() => onCursorMove?.(null)}
      onLostPointerCapture={gestures.handleViewportPointerCancel}
      onDoubleClick={(event) => {
        const target = event.target instanceof Element ? event.target : null
        if (event.target !== event.currentTarget && target?.getAttribute('data-slot') !== 'grid') {
          return
        }
        handleFitView()
      }}
      onContextMenuCapture={(event) => {
        const el = viewportRef.current
        if (!el) return
        const rect = el.getBoundingClientRect()
        contextWorldPointRef.current = screenToWorld(
          { x: event.clientX, y: event.clientY },
          rect,
          snapshotRef.current.viewport
        )
      }}
    >
      {showGrid ? (
        <div
          data-slot="grid"
          aria-hidden="true"
          style={gridStyle}
          className={cx(!unstyled && 'kumi-canvas-grid', classNames?.grid) || undefined}
        />
      ) : null}

      {/* Transformed World Coordinate Stage (pinned dir="ltr" inside RTL-aware chrome) */}
      <div
        data-slot="world"
        dir="ltr"
        style={worldStyle}
        className={cx(!unstyled && 'kumi-canvas-world', classNames?.world) || undefined}
      >
        {/* Snap Alignment Hairlines */}
        <CanvasSnapGuides
          guides={gestures.activeSnapGuides}
          unstyled={unstyled}
          className={classNames?.snapGuides}
        />

        {/* Layer 0: Sub-Graph Container Frames (strictly beneath edges & child cards) */}
        <div
          data-slot="containers-layer"
          className={
            cx(!unstyled && 'kumi-canvas-containers-layer', classNames?.containersLayer) ||
            undefined
          }
        >
          {visibleContainerNodes.map(renderNodeCard)}
        </div>

        {/* Layer 1 (edges-svg) & Layer 3 (edge-overlays): Edges & Midpoint Controls */}
        <CanvasEdges
          nodes={visibleOrderedNodes}
          edges={visibleEdges}
          selectedEdgeIds={snapshot.selectedEdgeIds}
          selectedNodeIds={snapshot.selectedNodeIds}
          edgeStyle={edgeStyle}
          measuredSizes={measuredSizes}
          measuredPortOffsets={measuredPortOffsets}
          draftWire={gestures.draftWire}
          catalog={catalog}
          readOnly={readOnly}
          labels={labels}
          unstyled={unstyled}
          classNames={classNames}
          onSelectEdge={handleSelectEdge}
          onDeleteEdge={handleDeleteEdge}
          onInsertNodeOnEdge={handleInsertNodeOnEdge}
        />

        {/* Layer 2: Regular Nodes, Child Nodes & Sticky Notes */}
        <div
          data-slot="nodes-layer"
          className={
            cx(!unstyled && 'kumi-canvas-nodes-layer', classNames?.nodesLayer) || undefined
          }
        >
          {visibleRegularNodes.map(renderNodeCard)}
        </div>

        {/* Live Collaborator Cursors Layer */}
        <CanvasCollaboratorCursors
          peers={remoteCursorPeers}
          zoom={snapshot.viewport.zoom}
          unstyled={unstyled}
        />

        {/* Marquee Selection Box */}
        {gestures.marqueeRect ? (
          <div
            data-slot="marquee"
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-canvas-marquee', classNames?.marquee) || undefined}
            style={{
              transform: `translate3d(${gestures.marqueeRect.x}px, ${gestures.marqueeRect.y}px, 0)`,
              width: gestures.marqueeRect.width,
              height: gestures.marqueeRect.height
            }}
          />
        ) : null}
      </div>

      {/* Empty State */}
      {snapshot.nodes.length === 0 ? (
        <div
          data-slot="empty-state"
          className={cx(!unstyled && 'kumi-canvas-empty', classNames?.emptyState) || undefined}
        >
          {emptyState ?? (
            <div className={cx(!unstyled && 'kumi-canvas-empty-card') || undefined}>
              <p className={cx(!unstyled && 'kumi-canvas-empty-title') || undefined}>
                {labels.emptyTitle}
              </p>
              <p className={cx(!unstyled && 'kumi-canvas-empty-desc') || undefined}>
                {labels.emptyDescription}
              </p>
            </div>
          )}
        </div>
      ) : null}
    </div>
  )

  const minimapElement = showMinimap ? (
    <CanvasMinimap
      nodes={visibleOrderedNodes}
      edges={visibleEdges}
      selectedNodeIds={snapshot.selectedNodeIds}
      viewport={snapshot.viewport}
      containerSize={containerSize}
      measuredSizes={measuredSizes}
      labels={labels}
      unstyled={unstyled}
      classNames={classNames}
      onPanToWorldCenter={handlePanToWorldCenter}
    />
  ) : null

  return (
    <div
      role="region"
      aria-roledescription={labels.canvasRoleDescription}
      aria-label={labels.canvasRegion}
      tabIndex={0}
      dir={dir === 'rtl' ? 'rtl' : undefined}
      {...domRestProps}
      ref={mergedRootRef}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      data-controls-layout={controlsLayout}
      data-readonly={readOnly ? '' : undefined}
      style={style}
      className={cx(!unstyled && 'kumi-canvas', classNames?.root, className) || undefined}
      onKeyDown={(event) => {
        handleKeyDown(event)
        domRestProps.onKeyDown?.(event)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          flushArrowNudge()
        }
        domRestProps.onBlur?.(event)
      }}
    >
      {contextMenuEnabled ? (
        <ContextMenuAdapter
          getItems={getCanvasContextMenuItems}
          unstyled={unstyled}
          ariaLabel={labels.canvasRegion}
        >
          {viewportStage}
        </ContextMenuAdapter>
      ) : (
        viewportStage
      )}

      {/* Optional Host Corner & Bottom Overlays */}
      {topStartOverlay ? (
        <div
          className={cx(!unstyled && 'kumi-canvas-overlay-start') || undefined}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {topStartOverlay}
        </div>
      ) : null}

      {topEndOverlay ? (
        <div
          className={cx(!unstyled && 'kumi-canvas-overlay-end') || undefined}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {topEndOverlay}
        </div>
      ) : null}

      {bottomOverlay ? (
        <div
          className={cx(!unstyled && 'kumi-canvas-overlay-bottom') || undefined}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {bottomOverlay}
        </div>
      ) : null}

      {/* Controls: Floating Bottom-Center Dock OR Left Vertical Rail + Bottom-Left Bar */}
      {showControls ? (
        <CanvasControls
          layout={controlsLayout}
          interactionMode={effectiveMode}
          onInteractionModeChange={setInteractionMode}
          nodes={snapshot.nodes}
          catalog={catalog}
          enableNotes={enableNotes}
          onAddNode={handleAddNodeAtCenter}
          onAddNote={handleAddStickyNoteAtCenter}
          onFocusNode={handleFocusNodeById}
          onAutoLayout={handleAutoLayout}
          snapToGrid={snapToGrid}
          onToggleSnapToGrid={toggleSnapToGrid}
          canUndo={snapshot.canUndo}
          canRedo={snapshot.canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          zoom={snapshot.viewport.zoom}
          minZoom={minZoom}
          maxZoom={maxZoom}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onZoomTo={handleZoomAtCenter}
          onFitView={handleFitView}
          showMinimap={showMinimap}
          onToggleMinimap={toggleMinimap}
          minimapNode={controlsLayout === 'rail' ? minimapElement : undefined}
          hasCollaborators={remoteCollaborators.length > 0}
          showCollaboratorCursors={showCursors}
          onToggleCollaboratorCursors={toggleCollaboratorCursors}
          readOnly={readOnly}
          hasNodes={snapshot.nodes.length > 0}
          extra={controlsExtra}
          labels={labels}
          unstyled={unstyled}
          classNames={classNames}
        />
      ) : null}

      {/* Floating Bottom-Right Interactive Minimap (dock layout only; rail stacks it above bottom-left zoom) */}
      {controlsLayout === 'dock' ? minimapElement : null}

      {/* Wire Drop-on-Pane Anchored Node Picker */}
      <CanvasWireDropPicker
        picker={wireDropPicker}
        catalog={wireDropCatalog}
        labels={labels}
        unstyled={unstyled}
        classNames={classNames}
        onSelectNode={handleSelectWireDropNode}
        onRequestClose={handleCloseWireDropPicker}
      />
    </div>
  )
}
