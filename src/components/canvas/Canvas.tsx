// Workflow-grade infinite node-and-edge canvas component for @jeryfan/kumi/canvas (L2 editors domain).
import { CheckSquare, Maximize2, Plus, StickyNote, Workflow } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import { ContextMenuAdapter, PortalAdapter, type AdapterMenuItem } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, mergeRefs } from '../../utils/index.js'
import { CanvasControls } from './CanvasControls.js'
import { CanvasEdges, type DraftWireState } from './CanvasEdges.js'
import { CanvasMinimap } from './CanvasMinimap.js'
import { CanvasNodeCard } from './CanvasNodeCard.js'
import { CanvasNodePickerPanel } from './CanvasNodePicker.js'
import { createCanvasController, validateCanvasConnection } from './controller.js'
import {
  computeAlignmentSnap,
  computeFitViewport,
  CONTAINER_HEADER_HEIGHT,
  CONTAINER_PADDING,
  DEFAULT_GRID_SIZE,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_WIDTH,
  getNodeRect,
  getNodesBoundingRect,
  getNodeSize,
  getPortWorldPosition,
  normalizeRect,
  PORT_MAGNET_RADIUS,
  rectsIntersect,
  resolveViewportSafeArea,
  screenToWorld,
  snapPointToGrid,
  type SnapGuideLine
} from './geometry.js'
import {
  DEFAULT_CANVAS_LABELS,
  type CanvasCollaborator,
  type CanvasConnection,
  type CanvasController,
  type CanvasEdge,
  type CanvasInteractionMode,
  type CanvasLabels,
  type CanvasNode,
  type CanvasNodeCatalogItem,
  type CanvasNodePatch,
  type CanvasPoint,
  type CanvasPortDefinition,
  type CanvasPortSide,
  type CanvasProps,
  type CanvasRect,
  type CanvasSize,
  type CanvasViewport
} from './types.js'

const EMPTY_NODES: readonly CanvasNode[] = []
const EMPTY_EDGES: readonly CanvasEdge[] = []
const WHEEL_LINE_PX = 16
const WHEEL_PAGE_PX = 240
const ZOOM_STOPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const

interface WireDropPickerState {
  readonly fromNodeId: string
  readonly fromPortId: string
  readonly fromKind: 'input' | 'output'
  readonly worldPoint: CanvasPoint
  readonly clientPoint: CanvasPoint
}

interface ClipboardSnapshot {
  readonly nodes: readonly CanvasNode[]
  readonly edges: readonly CanvasEdge[]
  pasteCount: number
}

type ActiveGesture =
  | {
      readonly kind: 'pan'
      readonly pointerId: number
      readonly button: number
      readonly startClientX: number
      readonly startClientY: number
      readonly startViewport: CanvasViewport
      readonly clickedNodeId?: string
    }
  | {
      readonly kind: 'marquee'
      readonly pointerId: number
      readonly startWorld: CanvasPoint
      readonly currentWorld: CanvasPoint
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
      readonly startPositions: Readonly<Record<string, CanvasPoint>>
      readonly narrowToNodeId: string | null
      readonly clickedNodeId: string
    }
  | {
      readonly kind: 'resize-node'
      readonly pointerId: number
      readonly nodeId: string
      readonly startClientX: number
      readonly startClientY: number
      readonly startSize: CanvasSize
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

export function Canvas(props: CanvasProps): ReactNode {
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
  const labels = useMemo<CanvasLabels>(
    () => ({ ...DEFAULT_CANVAS_LABELS, ...customLabels }),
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
        // Why: Discriminated union props from CanvasControlledProps must be stripped before spreading onto the root div.
        delete (cleaned as Record<string, unknown>)[key]
      }
    }
    return cleaned
  }, [restProps])

  const canConnectRef = useRef(canConnect)
  canConnectRef.current = canConnect

  const [internalController] = useState<CanvasController>(() =>
    createCanvasController({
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

  // Keep internal controller synced with declarative controlled props without echo loops.
  const prevControlledNodesRef = useRef(declarativeNodes)
  const prevControlledEdgesRef = useRef(declarativeEdges)
  const prevControlledViewportRef = useRef(declarativeViewport)
  const lastEmittedRef = useRef<{
    nodes: readonly CanvasNode[] | undefined
    edges: readonly CanvasEdge[] | undefined
    viewport: CanvasViewport | undefined
  }>({
    nodes: undefined,
    edges: undefined,
    viewport: undefined
  })
  const syncingFromPropsRef = useRef(false)

  // Track last notified snapshot to avoid duplicate change notifications.
  const prevNotifiedRef = useRef({
    nodes: snapshot.nodes,
    edges: snapshot.edges,
    viewport: snapshot.viewport,
    selectedNodeIds: snapshot.selectedNodeIds,
    selectedEdgeIds: snapshot.selectedEdgeIds
  })

  useEffect(() => {
    if (externalController) return
    const nodesEcho =
      declarativeNodes !== undefined && declarativeNodes === lastEmittedRef.current.nodes
    const edgesEcho =
      declarativeEdges !== undefined && declarativeEdges === lastEmittedRef.current.edges
    const viewportEcho =
      declarativeViewport !== undefined &&
      lastEmittedRef.current.viewport !== undefined &&
      declarativeViewport.x === lastEmittedRef.current.viewport.x &&
      declarativeViewport.y === lastEmittedRef.current.viewport.y &&
      declarativeViewport.zoom === lastEmittedRef.current.viewport.zoom

    if (nodesEcho) prevControlledNodesRef.current = declarativeNodes
    if (edgesEcho) prevControlledEdgesRef.current = declarativeEdges
    if (viewportEcho) prevControlledViewportRef.current = declarativeViewport

    const nodesChanged =
      declarativeNodes !== undefined &&
      !nodesEcho &&
      declarativeNodes !== prevControlledNodesRef.current
    const edgesChanged =
      declarativeEdges !== undefined &&
      !edgesEcho &&
      declarativeEdges !== prevControlledEdgesRef.current
    const viewportChanged =
      declarativeViewport !== undefined &&
      !viewportEcho &&
      declarativeViewport !== prevControlledViewportRef.current

    if (!nodesChanged && !edgesChanged && !viewportChanged) return

    const before = internalController.getSnapshot()
    if (nodesChanged || edgesChanged) {
      if (nodesChanged) {
        prevControlledNodesRef.current = declarativeNodes
        lastEmittedRef.current.nodes = undefined
      }
      if (edgesChanged) {
        prevControlledEdgesRef.current = declarativeEdges
        lastEmittedRef.current.edges = undefined
      }
      internalController.replaceGraph(
        nodesChanged ? declarativeNodes : before.nodes,
        edgesChanged ? declarativeEdges : before.edges,
        { recordHistory: false }
      )
    }
    if (viewportChanged && declarativeViewport) {
      prevControlledViewportRef.current = declarativeViewport
      lastEmittedRef.current.viewport = undefined
      internalController.setViewport(declarativeViewport)
    }
    const synced = internalController.getSnapshot()
    if (synced !== before) {
      syncingFromPropsRef.current = true
      prevNotifiedRef.current = {
        nodes: synced.nodes,
        edges: synced.edges,
        viewport: synced.viewport,
        selectedNodeIds: synced.selectedNodeIds,
        selectedEdgeIds: synced.selectedEdgeIds
      }
    }
  }, [
    externalController,
    internalController,
    declarativeNodes,
    declarativeEdges,
    declarativeViewport
  ])

  useEffect(() => {
    if (syncingFromPropsRef.current) {
      syncingFromPropsRef.current = false
      return
    }
    const prev = prevNotifiedRef.current
    if (!externalController) {
      if (snapshot.nodes !== prev.nodes && snapshot.nodes !== declarativeNodes) {
        lastEmittedRef.current.nodes = snapshot.nodes
        onNodesChange?.(snapshot.nodes)
      }
      if (snapshot.edges !== prev.edges && snapshot.edges !== declarativeEdges) {
        lastEmittedRef.current.edges = snapshot.edges
        onEdgesChange?.(snapshot.edges)
      }
    }
    if (
      snapshot.viewport.x !== prev.viewport.x ||
      snapshot.viewport.y !== prev.viewport.y ||
      snapshot.viewport.zoom !== prev.viewport.zoom
    ) {
      if (!externalController) {
        lastEmittedRef.current.viewport = snapshot.viewport
      }
      onViewportChange?.(snapshot.viewport)
    }
    if (
      snapshot.selectedNodeIds !== prev.selectedNodeIds ||
      snapshot.selectedEdgeIds !== prev.selectedEdgeIds
    ) {
      onSelectionChange?.({
        nodeIds: snapshot.selectedNodeIds,
        edgeIds: snapshot.selectedEdgeIds
      })
    }
    prevNotifiedRef.current = {
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      viewport: snapshot.viewport,
      selectedNodeIds: snapshot.selectedNodeIds,
      selectedEdgeIds: snapshot.selectedEdgeIds
    }
  }, [
    externalController,
    snapshot.nodes,
    snapshot.edges,
    snapshot.viewport,
    snapshot.selectedNodeIds,
    snapshot.selectedEdgeIds,
    declarativeNodes,
    declarativeEdges,
    declarativeViewport,
    onNodesChange,
    onEdgesChange,
    onViewportChange,
    onSelectionChange
  ])

  const [uncontrolledMode, setUncontrolledMode] =
    useState<CanvasInteractionMode>(defaultInteractionMode)
  const interactionMode = controlledMode ?? uncontrolledMode
  const setInteractionMode = useCallback(
    (next: CanvasInteractionMode) => {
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
  const effectiveMode: CanvasInteractionMode = spaceHeld ? 'hand' : interactionMode

  const rootRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const mergedRootRef = useMemo(() => mergeRefs(rootRef, ref), [ref])

  const [containerSize, setContainerSize] = useState<CanvasSize>({ width: 0, height: 0 })
  const [measuredSizes, setMeasuredSizes] = useState<Readonly<Record<string, CanvasSize>>>({})
  const [measuredPortOffsets, setMeasuredPortOffsets] = useState<
    Readonly<Record<string, CanvasPoint>>
  >({})

  const gestureRef = useRef<ActiveGesture | null>(null)
  const [draggingNodeIds, setDraggingNodeIds] = useState<ReadonlySet<string>>(() => new Set())
  const [dropTargetContainerId, setDropTargetContainerId] = useState<string | null>(null)
  const dropTargetContainerIdRef = useRef<string | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const [marqueeRect, setMarqueeRect] = useState<CanvasRect | null>(null)
  const [activeSnapGuides, setActiveSnapGuides] = useState<readonly SnapGuideLine[]>([])
  const [draftWire, setDraftWire] = useState<DraftWireState | null>(null)
  const draftWireRef = useRef<DraftWireState | null>(null)
  const [wireOrigin, setWireOrigin] = useState<{
    readonly nodeId: string
    readonly portId: string
    readonly kind: 'input' | 'output'
  } | null>(null)
  const [wireDropPicker, setWireDropPicker] = useState<WireDropPickerState | null>(null)
  const wireDropPickerRef = useRef<HTMLDivElement | null>(null)
  const clipboardRef = useRef<ClipboardSnapshot | null>(null)
  const contextWorldPointRef = useRef<CanvasPoint>({ x: 160, y: 120 })
  const arrowNudgeTimerRef = useRef<number | null>(null)
  const arrowNudgeActiveRef = useRef(false)
  const userAdjustedViewportRef = useRef(false)
  const lastAutoFitViewportRef = useRef<CanvasViewport | null>(null)

  const updateDropTargetContainer = useCallback((nextId: string | null) => {
    if (dropTargetContainerIdRef.current === nextId) return
    dropTargetContainerIdRef.current = nextId
    setDropTargetContainerId(nextId)
  }, [])

  useEffect(() => {
    if (!wireDropPicker) return
    const handleDocPointerDown = (event: PointerEvent): void => {
      const target = event.target instanceof Node ? event.target : null
      if (target && wireDropPickerRef.current?.contains(target)) return
      setWireDropPicker(null)
    }
    const handleDocKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setWireDropPicker(null)
      }
    }
    document.addEventListener('pointerdown', handleDocPointerDown, true)
    document.addEventListener('keydown', handleDocKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handleDocPointerDown, true)
      document.removeEventListener('keydown', handleDocKeyDown)
    }
  }, [wireDropPicker])

  const updateDraftWire = useCallback((next: DraftWireState | null) => {
    draftWireRef.current = next
    setDraftWire(next)
  }, [])

  const flushArrowNudge = useCallback(() => {
    if (arrowNudgeTimerRef.current !== null) {
      window.clearTimeout(arrowNudgeTimerRef.current)
      arrowNudgeTimerRef.current = null
    }
    if (arrowNudgeActiveRef.current) {
      arrowNudgeActiveRef.current = false
      activeController.commitTransaction()
    }
  }, [activeController])

  useEffect(() => flushArrowNudge, [flushArrowNudge])

  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot
  const containerSizeRef = useRef(containerSize)
  containerSizeRef.current = containerSize
  const measuredSizesRef = useRef(measuredSizes)
  measuredSizesRef.current = measuredSizes
  const measuredPortOffsetsRef = useRef(measuredPortOffsets)
  measuredPortOffsetsRef.current = measuredPortOffsets
  const viewportPaddingRef = useRef(viewportPadding)
  viewportPaddingRef.current = viewportPadding

  const hiddenByCollapsedAncestor = useMemo(
    () => collectHiddenByCollapsedAncestor(snapshot.nodes),
    [snapshot.nodes]
  )
  const hiddenByCollapsedAncestorRef = useRef(hiddenByCollapsedAncestor)
  hiddenByCollapsedAncestorRef.current = hiddenByCollapsedAncestor

  const catalog = useMemo<readonly CanvasNodeCatalogItem[]>(() => {
    if (nodeCatalog) return nodeCatalog
    if (registry) return registry.list()
    return []
  }, [nodeCatalog, registry])

  // Measure viewport dimensions reactively.
  useLayoutEffect(() => {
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
      const next: Record<string, CanvasSize> = {}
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
      const next: Record<string, CanvasPoint> = {}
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
    (nodeId: string, size: CanvasSize, portOffsets: Readonly<Record<string, CanvasPoint>>) => {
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
        const next: Record<string, CanvasPoint> = {}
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

  const handleAutoLayout = useCallback(() => {
    if (readOnly) return
    flushArrowNudge()
    activeController.autoLayout({
      direction: layoutDirection,
      measuredSizes: measuredSizesRef.current
    })
    // Fit nicely after re-laying out nodes.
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
      // Allow nested scrollable inputs/panels inside a node card to scroll naturally unless zooming.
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

  // Purely precompute compatible target ports while wiring (zero ref reads during render).
  const compatiblePortKeys = useMemo<ReadonlySet<string> | null>(() => {
    if (!wireOrigin) return null
    const targetKind: 'input' | 'output' = wireOrigin.kind === 'output' ? 'input' : 'output'
    const keys = new Set<string>()
    for (const candidateNode of snapshot.nodes) {
      if (candidateNode.id === wireOrigin.nodeId) continue
      const candidatePorts =
        targetKind === 'input' ? (candidateNode.inputs ?? []) : (candidateNode.outputs ?? [])
      for (const candidatePort of candidatePorts) {
        const connection: CanvasConnection =
          wireOrigin.kind === 'output'
            ? {
                source: wireOrigin.nodeId,
                sourcePort: wireOrigin.portId,
                target: candidateNode.id,
                targetPort: candidatePort.id
              }
            : {
                source: candidateNode.id,
                sourcePort: candidatePort.id,
                target: wireOrigin.nodeId,
                targetPort: wireOrigin.portId
              }
        if (validateCanvasConnection(connection, snapshot.nodes, snapshot.edges, canConnect)) {
          keys.add(`${candidateNode.id}:${targetKind}:${candidatePort.id}`)
        }
      }
    }
    return keys
  }, [wireOrigin, snapshot.nodes, snapshot.edges, canConnect])

  // Shared magnet-snap target lookup for pointermove and fast pointerup completion.
  const findSnappedWireTarget = useCallback(
    (
      fromNodeId: string,
      fromPortId: string,
      fromKind: 'input' | 'output',
      cursorWorld: CanvasPoint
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
          const connection: CanvasConnection =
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
            !validateCanvasConnection(connection, snap.nodes, snap.edges, canConnectRef.current)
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
            snapped = { nodeId: candidateNode.id, portId: candidatePort.id, pos: candidatePos }
          }
        }
      }
      return snapped
    },
    []
  )

  // Cancel any in-flight gesture cleanly (Escape / pointercancel / window.blur / lostpointercapture).
  const cancelActiveGesture = useCallback(
    (rollbackTransaction: boolean) => {
      const g = gestureRef.current
      if (!g) return
      gestureRef.current = null
      setIsPanning(false)
      setDraggingNodeIds((prev) => (prev.size > 0 ? new Set() : prev))
      updateDropTargetContainer(null)
      setMarqueeRect(null)
      setActiveSnapGuides([])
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
  }, [cancelActiveGesture, flushArrowNudge])

  const captureViewportPointer = (pointerId: number): void => {
    const el = viewportRef.current
    if (!el) return
    try {
      el.setPointerCapture(pointerId)
    } catch {
      // Why: Synthetic jsdom events may not register an active OS pointer id.
    }
  }

  const releaseViewportPointer = (pointerId: number): void => {
    const el = viewportRef.current
    if (!el) return
    try {
      if (el.hasPointerCapture(pointerId)) {
        el.releasePointerCapture(pointerId)
      }
    } catch {
      // Why: Pointer capture may already have been released on blur/cancel.
    }
  }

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
    (event: ReactPointerEvent<HTMLDivElement>, node: CanvasNode) => {
      if (gestureRef.current !== null) return
      const viewportEl = viewportRef.current
      if (!viewportEl) return
      flushArrowNudge()

      rootRef.current?.focus({ preventScroll: true })

      // In Hand mode, dragging pans naturally; releasing without movement still selects & clicks the node.
      if (effectiveMode === 'hand') {
        event.preventDefault()
        userAdjustedViewportRef.current = true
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
      const startPositions: Record<string, CanvasPoint> = {}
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
    [effectiveMode, activeController, onNodeClick, readOnly, flushArrowNudge]
  )

  const handleStartNodeResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, node: CanvasNode) => {
      if (event.button !== 0 || readOnly || node.locked || gestureRef.current !== null) return
      flushArrowNudge()
      event.preventDefault()
      activeController.beginTransaction()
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
    [readOnly, activeController, flushArrowNudge]
  )

  const handleStartPortWire = useCallback(
    (
      event: ReactPointerEvent<HTMLButtonElement>,
      node: CanvasNode,
      port: CanvasPortDefinition,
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
    [readOnly, updateDraftWire, flushArrowNudge]
  )

  const handleViewportPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const viewportEl = viewportRef.current
    if (viewportEl && onCursorMove) {
      const rect = viewportEl.getBoundingClientRect()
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

    const g = gestureRef.current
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
      const rect = viewportEl.getBoundingClientRect()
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
        gestureRef.current = { ...g, moved: true, shiftDetached: nextShiftDetached }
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
        const movingRects: CanvasRect[] = []
        const otherRects: CanvasRect[] = []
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

      setActiveSnapGuides(guides)
      const nextPositions: Record<string, CanvasPoint> = {}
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
      const rect = viewportEl.getBoundingClientRect()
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
        : { x: cursorWorld.x, y: cursorWorld.y, side: getOppositePortSide(originPos.side) }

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
          const center: CanvasPoint = {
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
      let dropWorldPoint: CanvasPoint | null = null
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
            target = { nodeId: freshSnapped.nodeId, portId: freshSnapped.portId }
          }
        }
      }
      if (target) {
        const connection: CanvasConnection =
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
          if (validateCanvasConnection(connection, snap.nodes, snap.edges, canConnectRef.current)) {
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
          } else if (!readOnly && catalog.length > 0) {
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
    setIsPanning(false)
    setDraggingNodeIds((prev) => (prev.size > 0 ? new Set() : prev))
    updateDropTargetContainer(null)
    setMarqueeRect(null)
    setActiveSnapGuides([])
    updateDraftWire(null)
    setWireOrigin(null)
  }

  const handleViewportPointerCancel = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const g = gestureRef.current
    if (!g || g.pointerId !== event.pointerId) return
    releaseViewportPointer(event.pointerId)
    cancelActiveGesture(true)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing) return
    const target = event.target instanceof Element ? event.target : null
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        (target instanceof HTMLElement && target.isContentEditable))
    ) {
      return
    }
    if (target?.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="toolbar"]')) {
      return
    }

    const mod = event.metaKey || event.ctrlKey
    const key = event.key.toLowerCase()

    if (event.code === 'Space') {
      if (
        target?.closest(
          'button, a, [role="button"], [role="menuitem"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], summary'
        )
      ) {
        return
      }
      event.preventDefault()
      if (!event.repeat) {
        setSpaceHeld(true)
      }
      return
    }

    if (event.key === 'Escape') {
      flushArrowNudge()
      if (wireDropPicker !== null) {
        event.preventDefault()
        setWireDropPicker(null)
        return
      }
      if (gestureRef.current !== null) {
        event.preventDefault()
        cancelActiveGesture(true)
        return
      }
      const liveSnap = activeController.getSnapshot()
      if (liveSnap.selectedNodeIds.length > 0 || liveSnap.selectedEdgeIds.length > 0) {
        event.preventDefault()
        activeController.clearSelection()
      }
      return
    }

    if (!mod && key === 'v') {
      event.preventDefault()
      setInteractionMode('select')
      return
    }
    if (!mod && key === 'h') {
      event.preventDefault()
      setInteractionMode('hand')
      return
    }

    if (key === '0') {
      event.preventDefault()
      handleFitView()
      return
    }

    if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      handleZoomAtCenter(stepZoomStop(snapshotRef.current.viewport.zoom, 1, minZoom, maxZoom))
      return
    }
    if (event.key === '-') {
      event.preventDefault()
      handleZoomAtCenter(stepZoomStop(snapshotRef.current.viewport.zoom, -1, minZoom, maxZoom))
      return
    }

    if (mod && key === 'a') {
      event.preventDefault()
      activeController.selectAll()
      return
    }

    if (mod && key === 'c') {
      const liveSnap = activeController.getSnapshot()
      if (liveSnap.selectedNodeIds.length > 0) {
        event.preventDefault()
        const copySet = new Set<string>(liveSnap.selectedNodeIds)
        for (const descId of collectCanvasDescendants(liveSnap.nodes, liveSnap.selectedNodeIds)) {
          copySet.add(descId)
        }
        const copiedNodes = liveSnap.nodes.filter((n) => copySet.has(n.id))
        const copiedEdges = liveSnap.edges.filter(
          (e) => copySet.has(e.source) && copySet.has(e.target)
        )
        clipboardRef.current = {
          nodes: copiedNodes,
          edges: copiedEdges,
          pasteCount: 0
        }
      }
      return
    }

    if (readOnly) return

    if (mod && key === 'v') {
      const clip = clipboardRef.current
      if (clip && clip.nodes.length > 0) {
        event.preventDefault()
        flushArrowNudge()
        clip.pasteCount += 1
        const offsetX = 36 * clip.pasteCount
        const offsetY = 36 * clip.pasteCount
        // Order parents before children so newly created container IDs resolve before child addNode calls.
        const sortedClipNodes = sortNodesByContainerDepth(clip.nodes)
        const idMap = new Map<string, string>()
        const pastedIds: string[] = []
        activeController.beginTransaction()
        for (const orig of sortedClipNodes) {
          const mappedParent = orig.parentId
            ? (idMap.get(orig.parentId) ?? orig.parentId)
            : undefined
          const created = activeController.addNode({
            type: orig.type,
            variant: orig.variant,
            parentId: mappedParent,
            noteColor: orig.noteColor,
            title: orig.title,
            subtitle: orig.subtitle,
            description: orig.description,
            position: {
              x: orig.position.x + offsetX,
              y: orig.position.y + offsetY
            },
            width: orig.width,
            height: orig.height,
            minWidth: orig.minWidth,
            minHeight: orig.minHeight,
            resizable: orig.resizable,
            collapsible: orig.collapsible,
            collapsed: orig.collapsed,
            locked: false,
            tone: orig.tone,
            accentColor: orig.accentColor,
            icon: orig.icon,
            inputs: orig.inputs,
            outputs: orig.outputs,
            outputsSchema: orig.outputsSchema,
            scopedVariables: orig.scopedVariables,
            data: cloneClipboardData(orig.data)
          })
          idMap.set(orig.id, created.id)
          pastedIds.push(created.id)
        }
        for (const edge of clip.edges) {
          const nextSource = idMap.get(edge.source)
          const nextTarget = idMap.get(edge.target)
          if (nextSource && nextTarget) {
            activeController.connect(
              {
                source: nextSource,
                sourcePort: edge.sourcePort,
                target: nextTarget,
                targetPort: edge.targetPort
              },
              {
                label: edge.label,
                animated: edge.animated
              }
            )
          }
        }
        if (pastedIds.length > 0) {
          activeController.selectNodes(pastedIds, 'replace')
        }
        activeController.commitTransaction()
      }
      return
    }

    if (mod && key === 'z') {
      event.preventDefault()
      flushArrowNudge()
      if (event.shiftKey) {
        activeController.redo()
      } else {
        activeController.undo()
      }
      return
    }
    if (mod && key === 'y') {
      event.preventDefault()
      flushArrowNudge()
      activeController.redo()
      return
    }
    if (mod && key === 'd') {
      event.preventDefault()
      flushArrowNudge()
      activeController.duplicateSelection()
      return
    }

    const isCanvasOrNodeFocus =
      target !== null &&
      (target.getAttribute('data-slot') === 'root' || target.getAttribute('data-slot') === 'node')

    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (!isCanvasOrNodeFocus) return
      flushArrowNudge()
      if (
        snapshotRef.current.selectedNodeIds.length > 0 ||
        snapshotRef.current.selectedEdgeIds.length > 0
      ) {
        event.preventDefault()
        activeController.deleteSelection()
      }
      return
    }

    if (
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight'
    ) {
      if (!isCanvasOrNodeFocus) return
      const selected = snapshotRef.current.selectedNodeIds
      if (selected.length === 0) return
      event.preventDefault()
      const step = snapToGrid
        ? event.shiftKey
          ? gridSize * 2
          : gridSize
        : event.shiftKey
          ? gridSize
          : 2
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
      const nextPositions: Record<string, CanvasPoint> = {}
      for (const node of snapshotRef.current.nodes) {
        if (selected.includes(node.id) && !node.locked) {
          nextPositions[node.id] = { x: node.position.x + dx, y: node.position.y + dy }
        }
      }
      if (Object.keys(nextPositions).length === 0) return
      if (!arrowNudgeActiveRef.current) {
        arrowNudgeActiveRef.current = true
        activeController.beginTransaction()
      }
      activeController.moveNodes(nextPositions, { recordHistory: false })
      if (arrowNudgeTimerRef.current !== null) {
        window.clearTimeout(arrowNudgeTimerRef.current)
      }
      arrowNudgeTimerRef.current = window.setTimeout(() => {
        arrowNudgeTimerRef.current = null
        if (arrowNudgeActiveRef.current) {
          arrowNudgeActiveRef.current = false
          activeController.commitTransaction()
        }
      }, 400)
    }
  }

  const handleAddNodeAtPosition = useCallback(
    (item: CanvasNodeCatalogItem, worldPosition?: CanvasPoint) => {
      if (readOnly) return
      flushArrowNudge()
      const snap = snapshotRef.current
      const size = containerSizeRef.current
      const safe = resolveViewportSafeArea(size, viewportPaddingRef.current)
      const w = item.defaultWidth ?? DEFAULT_NODE_WIDTH
      const h = item.defaultHeight ?? DEFAULT_NODE_HEIGHT
      const targetPos: CanvasPoint = worldPosition ?? {
        x: Math.round((safe.x + safe.width / 2 - snap.viewport.x) / snap.viewport.zoom - w / 2),
        y: Math.round((safe.y + safe.height / 2 - snap.viewport.y) / snap.viewport.zoom - h / 2)
      }
      const pos = snapToGrid ? snapPointToGrid(targetPos, gridSize) : targetPos
      const hidden = hiddenByCollapsedAncestorRef.current
      const parentContainer =
        worldPosition && item.variant !== 'container' && item.variant !== 'note'
          ? findContainerAtWorldPoint(
              snap.nodes.filter((n) => !hidden.has(n.id)),
              worldPosition,
              measuredSizesRef.current
            )
          : null
      activeController.addNode({
        type: item.type,
        variant: item.variant,
        parentId: parentContainer?.id,
        noteColor: item.noteColor,
        title: item.label,
        subtitle: item.category,
        position: pos,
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
      })
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [readOnly, snapToGrid, gridSize, activeController, flushArrowNudge]
  )

  const handleAddStickyNote = useCallback(
    (worldPosition?: CanvasPoint) => {
      if (readOnly || !enableNotes) return
      flushArrowNudge()
      const snap = snapshotRef.current
      const size = containerSizeRef.current
      const safe = resolveViewportSafeArea(size, viewportPaddingRef.current)
      const w = 236
      const h = 136
      const targetPos: CanvasPoint = worldPosition ?? {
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
    (edgeId: string, item: CanvasNodeCatalogItem) => {
      if (readOnly) return
      flushArrowNudge()
      const beforeIds = new Set(activeController.getSnapshot().edges.map((e) => e.id))
      const created = activeController.insertNodeOnEdge(
        edgeId,
        {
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
          data: item.createData ? item.createData() : {}
        },
        { measuredSizes: measuredSizesRef.current, snapToGrid }
      )
      if (created && onConnectCallback) {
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
      }
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [readOnly, activeController, flushArrowNudge, snapToGrid, onConnectCallback]
  )

  const handleAppendConnectedNode = useCallback(
    (sourceNodeId: string, sourcePortId: string, item: CanvasNodeCatalogItem) => {
      if (readOnly) return
      flushArrowNudge()
      const beforeIds = new Set(activeController.getSnapshot().edges.map((e) => e.id))
      const created = activeController.appendConnectedNode(
        sourceNodeId,
        sourcePortId,
        {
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
          data: item.createData ? item.createData() : {}
        },
        { measuredSizes: measuredSizesRef.current, snapToGrid }
      )
      if (created && onConnectCallback) {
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
      }
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [readOnly, activeController, flushArrowNudge, snapToGrid, onConnectCallback]
  )

  const handlePrependConnectedNode = useCallback(
    (targetNodeId: string, targetPortId: string, item: CanvasNodeCatalogItem) => {
      if (readOnly) return
      flushArrowNudge()
      const beforeIds = new Set(activeController.getSnapshot().edges.map((e) => e.id))
      const created = activeController.prependConnectedNode(
        targetNodeId,
        targetPortId,
        {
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
          data: item.createData ? item.createData() : {}
        },
        { measuredSizes: measuredSizesRef.current, snapToGrid }
      )
      if (created && onConnectCallback) {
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
      }
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [readOnly, activeController, flushArrowNudge, snapToGrid, onConnectCallback]
  )

  const handleChangeNodeType = useCallback(
    (targetNode: CanvasNode, item: CanvasNodeCatalogItem) => {
      if (readOnly || targetNode.locked) return
      flushArrowNudge()
      if (onChangeNodeType) {
        onChangeNodeType(targetNode, item)
        return
      }
      const replaced = activeController.changeNodeType(targetNode.id, {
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
        data: item.createData ? item.createData() : {}
      })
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
        const byId = new Map<string, CanvasNode>()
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
    (edge: CanvasEdge, additive: boolean) => {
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
    (id: string, patch: CanvasNodePatch) => {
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
    (targetNode: CanvasNode, additive: boolean) => {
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
    (item: CanvasNodeCatalogItem) => {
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
    (containerNode: CanvasNode, item: CanvasNodeCatalogItem) => {
      if (readOnly) return
      flushArrowNudge()
      const existingChildren = snapshotRef.current.nodes.filter(
        (n) => n.parentId === containerNode.id
      )
      const col = existingChildren.length % 2
      const row = Math.floor(existingChildren.length / 2)
      const targetPos: CanvasPoint = {
        x: Math.round(containerNode.position.x + CONTAINER_PADDING + col * 268),
        y: Math.round(
          containerNode.position.y + CONTAINER_HEADER_HEIGHT + CONTAINER_PADDING + row * 144
        )
      }
      const pos = snapToGrid ? snapPointToGrid(targetPos, gridSize) : targetPos
      activeController.addNode({
        type: item.type,
        variant: item.variant,
        parentId: containerNode.id,
        noteColor: item.noteColor,
        title: item.label,
        subtitle: item.category,
        position: pos,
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
      })
    },
    [readOnly, flushArrowNudge, snapToGrid, gridSize, activeController]
  )

  const handleSelectWireDropNode = useCallback(
    (item: CanvasNodeCatalogItem) => {
      if (!wireDropPicker || readOnly) return
      flushArrowNudge()
      const { fromNodeId, fromPortId, fromKind, worldPoint } = wireDropPicker
      const w = item.defaultWidth ?? DEFAULT_NODE_WIDTH
      const targetPos: CanvasPoint =
        fromKind === 'output'
          ? { x: Math.round(worldPoint.x), y: Math.round(worldPoint.y - 24) }
          : { x: Math.round(worldPoint.x - w), y: Math.round(worldPoint.y - 24) }
      const snap = snapshotRef.current
      const hidden = hiddenByCollapsedAncestorRef.current
      const containerAtDrop = findContainerAtWorldPoint(
        snap.nodes.filter((n) => !hidden.has(n.id)),
        worldPoint,
        measuredSizesRef.current
      )
      const beforeIds = new Set(activeController.getSnapshot().edges.map((e) => e.id))
      const nodeInput = {
        type: item.type,
        variant: item.variant,
        parentId: containerAtDrop?.id,
        noteColor: item.noteColor,
        title: item.label,
        subtitle: item.category,
        position: targetPos,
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
      if (created && onConnectCallback) {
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
      }
      setWireDropPicker(null)
      queueMicrotask(() => {
        rootRef.current?.focus({ preventScroll: true })
      })
    },
    [wireDropPicker, readOnly, flushArrowNudge, activeController, snapToGrid, onConnectCallback]
  )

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
        icon: <Workflow size={14} />,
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

  const remoteCollaborators = useMemo(
    () => (collaborators ?? []).filter((peer) => !peer.isSelf),
    [collaborators]
  )

  const collaboratorsByNodeId = useMemo(() => {
    const map: Record<string, CanvasCollaborator[]> = {}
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
    draftWire?.snappedTarget && draftWire
      ? `${draftWire.snappedTarget.nodeId}:${draftWire.fromKind === 'output' ? 'input' : 'output'}:${draftWire.snappedTarget.portId}`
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

  const wireDropStyle = useMemo<CSSProperties | undefined>(() => {
    if (!wireDropPicker) return undefined
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768
    const left = Math.round(clamp(wireDropPicker.clientPoint.x, 12, Math.max(12, vw - 284)))
    const top = Math.round(clamp(wireDropPicker.clientPoint.y, 12, Math.max(12, vh - 340)))
    return {
      position: 'fixed',
      left,
      top
    }
  }, [wireDropPicker])

  const renderNodeCard = (node: CanvasNode): ReactNode => {
    const def = registry?.get(node.type)
    const bodyRenderer = def?.render ?? renderNode
    return (
      <CanvasNodeCard
        key={node.id}
        node={node}
        selected={selectedNodeSet.has(node.id)}
        dragging={draggingNodeIds.has(node.id)}
        highlighted={highlightedNodeSet.has(node.id)}
        dropTarget={node.variant === 'container' && dropTargetContainerId === node.id}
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
        activeWireFrom={wireOrigin}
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
        onStartNodeDrag={handleStartNodeDrag}
        onStartNodeResize={handleStartNodeResize}
        onStartPortWire={handleStartPortWire}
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
      data-panning={isPanning ? '' : undefined}
      data-wiring={draftWire ? '' : undefined}
      className={cx(!unstyled && 'kumi-canvas-viewport', classNames?.viewport) || undefined}
      onPointerDown={handleViewportPointerDown}
      onPointerMove={handleViewportPointerMove}
      onPointerUp={handleViewportPointerUp}
      onPointerCancel={handleViewportPointerCancel}
      onPointerLeave={() => onCursorMove?.(null)}
      onLostPointerCapture={handleViewportPointerCancel}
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
        style={worldStyle}
        className={cx(!unstyled && 'kumi-canvas-world', classNames?.world) || undefined}
      >
        {/* Snap Alignment Hairlines */}
        {activeSnapGuides.length > 0 ? (
          <svg
            data-slot="snap-guides"
            aria-hidden="true"
            className={
              cx(!unstyled && 'kumi-canvas-snap-guides', classNames?.snapGuides) || undefined
            }
          >
            {activeSnapGuides.map((guide, index) =>
              guide.orientation === 'vertical' ? (
                <line
                  key={`v-${index}-${guide.position}`}
                  x1={guide.position}
                  y1={guide.start}
                  x2={guide.position}
                  y2={guide.end}
                  className={cx(!unstyled && 'kumi-canvas-snap-line') || undefined}
                />
              ) : (
                <line
                  key={`h-${index}-${guide.position}`}
                  x1={guide.start}
                  y1={guide.position}
                  x2={guide.end}
                  y2={guide.position}
                  className={cx(!unstyled && 'kumi-canvas-snap-line') || undefined}
                />
              )
            )}
          </svg>
        ) : null}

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
          edgeStyle={edgeStyle}
          measuredSizes={measuredSizes}
          measuredPortOffsets={measuredPortOffsets}
          draftWire={draftWire}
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
        {remoteCursorPeers.length > 0 ? (
          <div
            data-slot="collaborator-cursors"
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-canvas-cursors-layer') || undefined}
          >
            {remoteCursorPeers.map((peer) => {
              if (!peer.cursor) return null
              // Why: Custom CSS variable passes collaborator cursor color without inline color hacks.
              const cursorStyle = {
                transform: `translate3d(${peer.cursor.x}px, ${peer.cursor.y}px, 0) scale(${1 / Math.max(0.25, snapshot.viewport.zoom)})`,
                '--_kumi-peer-color': peer.color
              } as CSSProperties
              return (
                <div
                  key={peer.id}
                  style={cursorStyle}
                  className={cx(!unstyled && 'kumi-canvas-remote-cursor') || undefined}
                >
                  <svg
                    width="15"
                    height="17"
                    viewBox="0 0 15 17"
                    fill="none"
                    className={cx(!unstyled && 'kumi-canvas-remote-cursor-arrow') || undefined}
                  >
                    <path
                      d="M1.2 1.2L13.5 7.4L7.7 9.2L5.6 15.3L1.2 1.2Z"
                      fill="currentColor"
                      stroke="var(--kumi-surface)"
                      strokeWidth="1.2"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className={cx(!unstyled && 'kumi-canvas-remote-cursor-label') || undefined}>
                    {peer.name}
                  </span>
                </div>
              )
            })}
          </div>
        ) : null}

        {/* Marquee Selection Box */}
        {marqueeRect ? (
          <div
            data-slot="marquee"
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-canvas-marquee', classNames?.marquee) || undefined}
            style={{
              transform: `translate3d(${marqueeRect.x}px, ${marqueeRect.y}px, 0)`,
              width: marqueeRect.width,
              height: marqueeRect.height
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
      {...domRestProps}
      ref={mergedRootRef}
      role="region"
      aria-roledescription="interactive workflow canvas"
      aria-label={domRestProps['aria-label'] ?? labels.canvasRegion}
      tabIndex={domRestProps.tabIndex ?? 0}
      dir={domRestProps.dir ?? (dir === 'rtl' ? 'rtl' : undefined)}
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
      {wireDropPicker && wireDropCatalog.length > 0 ? (
        <PortalAdapter unstyled={unstyled}>
          <div
            ref={wireDropPickerRef}
            data-slot="wire-drop-picker"
            style={wireDropStyle}
            className={
              cx(
                !unstyled && 'kumi-popover-popup',
                !unstyled && 'kumi-canvas-node-picker',
                !unstyled && 'kumi-canvas-wire-drop-picker'
              ) || undefined
            }
          >
            <CanvasNodePickerPanel
              catalog={wireDropCatalog}
              open
              title={
                wireDropPicker.fromKind === 'output'
                  ? labels.connectNextNode
                  : labels.connectPrevNode
              }
              searchPlaceholder={labels.searchNodes}
              emptyText={labels.noMatchingNodes}
              onSelectNode={handleSelectWireDropNode}
              onRequestClose={() => setWireDropPicker(null)}
              unstyled={unstyled}
              ariaLabel={
                wireDropPicker.fromKind === 'output'
                  ? labels.connectNextNode
                  : labels.connectPrevNode
              }
            />
          </div>
        </PortalAdapter>
      ) : null}
    </div>
  )
}

function stepZoomStop(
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

function collectCanvasDescendants(
  nodes: readonly CanvasNode[],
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

function sortNodesByContainerDepth(nodes: readonly CanvasNode[]): readonly CanvasNode[] {
  const byId = new Map<string, CanvasNode>()
  for (const n of nodes) byId.set(n.id, n)

  const depthOf = (node: CanvasNode): number => {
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

function collectHiddenByCollapsedAncestor(nodes: readonly CanvasNode[]): ReadonlySet<string> {
  const collapsedIds = nodes
    .filter((n) => n.variant === 'container' && Boolean(n.collapsed))
    .map((n) => n.id)
  if (collapsedIds.length === 0) return new Set()
  return collectCanvasDescendants(nodes, collapsedIds)
}

function getReparentableDraggedNodes(
  nodes: readonly CanvasNode[],
  movingSet: ReadonlySet<string>
): readonly CanvasNode[] {
  const byId = new Map<string, CanvasNode>()
  for (const n of nodes) byId.set(n.id, n)

  const hasMovingAncestor = (node: CanvasNode): boolean => {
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

function findDragReparentContainer(
  nodes: readonly CanvasNode[],
  movingIds: readonly string[],
  clickedNodeId: string,
  measuredSizes: Readonly<Record<string, CanvasSize>>,
  hiddenIds: ReadonlySet<string>
): CanvasNode | null {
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
  const center: CanvasPoint = {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2
  }
  const hit = findContainerAtWorldPoint(candidateContainers, center, measuredSizes)
  if (!hit || hit.id === primary.parentId) return null
  return hit
}

function isPointInRect(point: CanvasPoint, rect: CanvasRect): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  )
}

function findContainerAtWorldPoint(
  nodes: readonly CanvasNode[],
  worldPoint: CanvasPoint,
  measuredSizes: Readonly<Record<string, CanvasSize>>
): CanvasNode | null {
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

function cloneClipboardData(data: unknown): unknown {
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

function getOppositePortSide(side: CanvasPortSide): CanvasPortSide {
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

function extractNodeIdFromPortKey(key: string): string {
  const inputIdx = key.indexOf(':input:')
  if (inputIdx >= 0) return key.slice(0, inputIdx)
  const outputIdx = key.indexOf(':output:')
  if (outputIdx >= 0) return key.slice(0, outputIdx)
  const sep = key.indexOf(':')
  return sep >= 0 ? key.slice(0, sep) : key
}

function unionRects(rects: readonly CanvasRect[]): CanvasRect {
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
