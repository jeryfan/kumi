'use client'
// Freeform multimodal spatial board component for @jeryfan/kumi/canvas (L2 editors domain).
import {
  BringToFront,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Frame,
  Globe,
  Hand,
  Image as ImageIcon,
  Lock,
  Maximize2,
  Minus,
  MousePointer2,
  Plus,
  Redo2,
  SendToBack,
  ShieldAlert,
  StickyNote,
  Trash2,
  Undo2,
  Unlock,
  X
} from 'lucide-react'
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import {
  IconButtonAdapter,
  TooltipAdapter,
  useIsomorphicLayoutEffect
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, hasRenderableNode, mergeRefs, sanitizeDomId } from '../../utils/index.js'
import {
  DEFAULT_CANVAS_LABELS,
  type CanvasAlignGuide,
  type CanvasAnchorSide,
  type CanvasEdge,
  type CanvasHistory,
  type CanvasItem,
  type CanvasLabels,
  type CanvasPoint,
  type CanvasProps,
  type CanvasRect,
  type CanvasResizeHandle,
  type CanvasSlot,
  type CanvasStickyColor,
  type CanvasTool,
  type CanvasViewport
} from './types.js'
import {
  canRedoCanvasHistory,
  canUndoCanvasHistory,
  computeAlignmentSnap,
  computeBoundingRect,
  computeDraftEdgePath,
  computeCanvasEdgePath,
  computeCanvasFitViewport,
  createCanvasHistory,
  extractSafeDomain,
  findTargetItemAtWorldPoint,
  CANVAS_ANCHOR_SIDES,
  CANVAS_MAX_ZOOM,
  CANVAS_MIN_FRAME_HEIGHT,
  CANVAS_MIN_FRAME_WIDTH,
  CANVAS_MIN_ITEM_HEIGHT,
  CANVAS_MIN_ITEM_WIDTH,
  CANVAS_MIN_ZOOM,
  CANVAS_RESIZE_HANDLES,
  CANVAS_STICKY_COLORS,
  getItemAnchorPoint,
  getItemsInsideFrame,
  normalizeMarqueeRect,
  pushCanvasHistory,
  rectsIntersect,
  redoCanvasHistory,
  resizeRectByHandle,
  sanitizeCanvasUrl,
  undoCanvasHistory
} from './utils.js'

const EMPTY_ITEMS: readonly CanvasItem[] = []
const EMPTY_EDGES: readonly CanvasEdge[] = []
const EMPTY_IDS: readonly string[] = []
const DEFAULT_VIEWPORT: CanvasViewport = { x: 0, y: 0, zoom: 1 }
const ZOOM_STEP = 1.2
const DRAG_THRESHOLD_PX = 2
const FRAME_GROUP_PADDING_X = 32
const FRAME_GROUP_PADDING_TOP = 52
const FRAME_GROUP_PADDING_BOTTOM = 32
const GRID_BASE_STEP = 24
const WHEEL_LINE_PX = 16
const WHEEL_PAGE_PX = 240

type ActiveGesture =
  | {
      readonly kind: 'pan'
      readonly startClientX: number
      readonly startClientY: number
      readonly startViewport: CanvasViewport
    }
  | {
      readonly kind: 'drag'
      readonly startClientX: number
      readonly startClientY: number
      readonly initialItems: readonly CanvasItem[]
      readonly movingIds: ReadonlySet<string>
      readonly initialBounds: CanvasRect
      hasMoved: boolean
    }
  | {
      readonly kind: 'resize'
      readonly itemId: string
      readonly handle: CanvasResizeHandle
      readonly startClientX: number
      readonly startClientY: number
      readonly initialRect: CanvasRect
      readonly initialItems: readonly CanvasItem[]
      readonly minWidth: number
      readonly minHeight: number
      hasMoved: boolean
    }
  | {
      readonly kind: 'marquee'
      readonly startLocal: CanvasPoint
      readonly startWorld: CanvasPoint
      readonly additive: boolean
      readonly baseSelectedIds: readonly string[]
      hasMoved: boolean
    }
  | {
      readonly kind: 'wire'
      readonly sourceId: string
      readonly sourceSide: CanvasAnchorSide
      readonly sourcePoint: CanvasPoint
      cursorWorld: CanvasPoint
      targetId: string | null
    }

interface WiringOverlayState {
  readonly sourceId: string
  readonly sourceSide: CanvasAnchorSide
  readonly sourcePoint: CanvasPoint
  readonly cursorWorld: CanvasPoint
  readonly targetId: string | null
}

interface EditingDraft {
  readonly id: string
  readonly title: string
  readonly content: string
}

export function Canvas(props: CanvasProps): ReactNode {
  const {
    items: controlledItems,
    defaultItems,
    onItemsChange,
    edges: controlledEdges,
    defaultEdges,
    onEdgesChange,
    selectedIds: controlledSelectedIds,
    defaultSelectedIds,
    onSelectedIdsChange,
    viewport: controlledViewport,
    defaultViewport,
    onViewportChange,
    renderSelectionActions,
    renderItem,
    toolbarEnd,
    readOnly = false,
    showGrid = true,
    snapToGuides = true,
    minZoom = CANVAS_MIN_ZOOM,
    maxZoom = CANVAS_MAX_ZOOM,
    density: propDensity,
    labels: customLabels,
    unstyled = false,
    classNames,
    className,
    style,
    onKeyDown: userOnKeyDown,
    ref,
    ...restProps
  } = props

  const kumi = useKumi()
  const resolvedDensity = propDensity ?? kumi.density
  const portalContainer = kumi.portalContainer
  const labels = useMemo<CanvasLabels>(
    () => (customLabels ? { ...DEFAULT_CANVAS_LABELS, ...customLabels } : DEFAULT_CANVAS_LABELS),
    [customLabels]
  )

  const rawId = useId()
  const markerIdleId = useMemo(() => sanitizeDomId('kumi-fc-arrow-idle', rawId), [rawId])
  const markerHoverId = useMemo(() => sanitizeDomId('kumi-fc-arrow-hover', rawId), [rawId])
  const markerSelectedId = useMemo(() => sanitizeDomId('kumi-fc-arrow-selected', rawId), [rawId])

  const [uncontrolledItems, setUncontrolledItems] = useState<readonly CanvasItem[]>(
    () => defaultItems ?? EMPTY_ITEMS
  )
  const [uncontrolledEdges, setUncontrolledEdges] = useState<readonly CanvasEdge[]>(
    () => defaultEdges ?? EMPTY_EDGES
  )
  const [uncontrolledSelectedIds, setUncontrolledSelectedIds] = useState<readonly string[]>(
    () => defaultSelectedIds ?? EMPTY_IDS
  )
  const [uncontrolledViewport, setUncontrolledViewport] = useState<CanvasViewport>(
    () => defaultViewport ?? DEFAULT_VIEWPORT
  )

  const items = controlledItems ?? uncontrolledItems
  const edges = controlledEdges ?? uncontrolledEdges
  const selectedIds = controlledSelectedIds ?? uncontrolledSelectedIds
  const viewport = controlledViewport ?? uncontrolledViewport

  const [history, setHistory] = useState<CanvasHistory>(() => createCanvasHistory({ items, edges }))
  const [tool, setTool] = useState<CanvasTool>('select')
  const [spacePressed, setSpacePressed] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const [draggingIds, setDraggingIds] = useState<ReadonlySet<string>>(() => new Set())
  const [alignGuides, setAlignGuides] = useState<readonly CanvasAlignGuide[]>([])
  const [marqueeLocalRect, setMarqueeLocalRect] = useState<CanvasRect | null>(null)
  const [wiringState, setWiringState] = useState<WiringOverlayState | null>(null)
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null)
  const [editingDraft, setEditingDraft] = useState<EditingDraft | null>(null)
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null)

  const rootRef = useRef<HTMLDivElement | null>(null)
  const viewportElRef = useRef<HTMLDivElement | null>(null)
  const mergedRootRef = useMemo(() => mergeRefs<HTMLDivElement>(rootRef, ref), [ref])
  const gestureRef = useRef<ActiveGesture | null>(null)
  const idCounterRef = useRef(0)

  const itemsRef = useRef(items)
  const edgesRef = useRef(edges)
  const selectedIdsRef = useRef(selectedIds)
  const viewportRef = useRef(viewport)
  const historyRef = useRef(history)
  const readOnlyRef = useRef(readOnly)
  const snapToGuidesRef = useRef(snapToGuides)
  const minZoomRef = useRef(minZoom)
  const maxZoomRef = useRef(maxZoom)
  const editingDraftRef = useRef(editingDraft)
  const selectedEdgeIdRef = useRef(selectedEdgeId)
  const orderedItemIdsRef = useRef<readonly string[]>(EMPTY_IDS)
  const onItemsChangeRef = useRef(onItemsChange)
  const onEdgesChangeRef = useRef(onEdgesChange)
  const onSelectedIdsChangeRef = useRef(onSelectedIdsChange)
  const onViewportChangeRef = useRef(onViewportChange)

  useIsomorphicLayoutEffect(() => {
    itemsRef.current = items
    edgesRef.current = edges
    selectedIdsRef.current = selectedIds
    viewportRef.current = viewport
    historyRef.current = history
    readOnlyRef.current = readOnly
    snapToGuidesRef.current = snapToGuides
    minZoomRef.current = minZoom
    maxZoomRef.current = maxZoom
    editingDraftRef.current = editingDraft
    selectedEdgeIdRef.current = selectedEdgeId
    onItemsChangeRef.current = onItemsChange
    onEdgesChangeRef.current = onEdgesChange
    onSelectedIdsChangeRef.current = onSelectedIdsChange
    onViewportChangeRef.current = onViewportChange
  })

  const isItemsControlled = controlledItems !== undefined
  const isEdgesControlled = controlledEdges !== undefined
  const isSelectedControlled = controlledSelectedIds !== undefined
  const isViewportControlled = controlledViewport !== undefined

  const emitItems = useCallback(
    (next: readonly CanvasItem[]) => {
      itemsRef.current = next
      if (!isItemsControlled) {
        setUncontrolledItems(next)
      }
      onItemsChangeRef.current?.(next)
    },
    [isItemsControlled]
  )

  const emitEdges = useCallback(
    (next: readonly CanvasEdge[]) => {
      edgesRef.current = next
      if (!isEdgesControlled) {
        setUncontrolledEdges(next)
      }
      onEdgesChangeRef.current?.(next)
    },
    [isEdgesControlled]
  )

  const emitSelectedIds = useCallback(
    (next: readonly string[]) => {
      selectedIdsRef.current = next
      if (!isSelectedControlled) {
        setUncontrolledSelectedIds(next)
      }
      onSelectedIdsChangeRef.current?.(next)
    },
    [isSelectedControlled]
  )

  const emitViewport = useCallback(
    (next: CanvasViewport) => {
      viewportRef.current = next
      if (!isViewportControlled) {
        setUncontrolledViewport(next)
      }
      onViewportChangeRef.current?.(next)
    },
    [isViewportControlled]
  )

  const recordHistoryStep = useCallback(
    (
      prevItems: readonly CanvasItem[],
      prevEdges: readonly CanvasEdge[],
      nextItems: readonly CanvasItem[],
      nextEdges: readonly CanvasEdge[]
    ) => {
      const baseHistory: CanvasHistory = {
        ...historyRef.current,
        present: { items: prevItems, edges: prevEdges }
      }
      const nextHistory = pushCanvasHistory(baseHistory, {
        items: nextItems,
        edges: nextEdges
      })
      historyRef.current = nextHistory
      setHistory(nextHistory)
    },
    []
  )

  const commitChange = useCallback(
    (nextItems: readonly CanvasItem[], nextEdges: readonly CanvasEdge[] = edgesRef.current) => {
      const prevItems = itemsRef.current
      const prevEdges = edgesRef.current
      recordHistoryStep(prevItems, prevEdges, nextItems, nextEdges)
      if (nextItems !== prevItems) {
        emitItems(nextItems)
      }
      if (nextEdges !== prevEdges) {
        emitEdges(nextEdges)
      }
    },
    [emitEdges, emitItems, recordHistoryStep]
  )

  const nextGeneratedId = useCallback((prefix: string): string => {
    idCounterRef.current += 1
    return `${prefix}-${Date.now().toString(36)}-${idCounterRef.current}`
  }, [])

  const clientToLocalPoint = useCallback((clientX: number, clientY: number): CanvasPoint => {
    const rect = viewportElRef.current?.getBoundingClientRect()
    if (!rect) return { x: clientX, y: clientY }
    return { x: clientX - rect.left, y: clientY - rect.top }
  }, [])

  const clientToWorldPoint = useCallback(
    (clientX: number, clientY: number): CanvasPoint => {
      const local = clientToLocalPoint(clientX, clientY)
      const vp = viewportRef.current
      return {
        x: (local.x - vp.x) / vp.zoom,
        y: (local.y - vp.y) / vp.zoom
      }
    },
    [clientToLocalPoint]
  )

  const commitEditingDraft = useCallback(
    (draft: EditingDraft | null) => {
      if (!draft) return
      setEditingDraft(null)
      const current = itemsRef.current
      const existing = current.find((item) => item.id === draft.id)
      if (!existing) return
      const prevTitle = existing.title ?? ''
      const prevContent = existing.content ?? ''
      if (prevTitle === draft.title && prevContent === draft.content) return
      const nextItems = current.map((item) =>
        item.id === draft.id ? { ...item, title: draft.title, content: draft.content } : item
      )
      commitChange(nextItems)
    },
    [commitChange]
  )

  const startEditingItem = useCallback(
    (item: CanvasItem) => {
      if (readOnlyRef.current || item.locked) return
      setSelectedEdgeId(null)
      emitSelectedIds([item.id])
      setEditingDraft({
        id: item.id,
        title: item.title ?? '',
        content: item.content ?? ''
      })
    },
    [emitSelectedIds]
  )

  const handleUndo = useCallback(() => {
    if (readOnlyRef.current) return
    const currentHistory = historyRef.current
    if (!canUndoCanvasHistory(currentHistory)) return
    const undone = undoCanvasHistory(currentHistory)
    historyRef.current = undone
    setHistory(undone)
    setEditingDraft(null)
    emitItems(undone.present.items)
    emitEdges(undone.present.edges)
  }, [emitEdges, emitItems])

  const handleRedo = useCallback(() => {
    if (readOnlyRef.current) return
    const currentHistory = historyRef.current
    if (!canRedoCanvasHistory(currentHistory)) return
    const redone = redoCanvasHistory(currentHistory)
    historyRef.current = redone
    setHistory(redone)
    setEditingDraft(null)
    emitItems(redone.present.items)
    emitEdges(redone.present.edges)
  }, [emitEdges, emitItems])

  const zoomAtCenter = useCallback(
    (targetZoom: number) => {
      const vp = viewportRef.current
      const clampedZoom =
        Math.round(clamp(targetZoom, minZoomRef.current, maxZoomRef.current) * 1000) / 1000
      const rect = viewportElRef.current?.getBoundingClientRect()
      const anchorX = rect && rect.width > 0 ? rect.width / 2 : 400
      const anchorY = rect && rect.height > 0 ? rect.height / 2 : 300
      const worldX = (anchorX - vp.x) / vp.zoom
      const worldY = (anchorY - vp.y) / vp.zoom
      emitViewport({
        x: Math.round(anchorX - worldX * clampedZoom),
        y: Math.round(anchorY - worldY * clampedZoom),
        zoom: clampedZoom
      })
    },
    [emitViewport]
  )

  const handleZoomIn = useCallback(() => {
    zoomAtCenter(viewportRef.current.zoom * ZOOM_STEP)
  }, [zoomAtCenter])

  const handleZoomOut = useCallback(() => {
    zoomAtCenter(viewportRef.current.zoom / ZOOM_STEP)
  }, [zoomAtCenter])

  const handleZoomReset = useCallback(() => {
    zoomAtCenter(1)
  }, [zoomAtCenter])

  const handleFitView = useCallback(() => {
    const rect = viewportElRef.current?.getBoundingClientRect()
    const width = rect && rect.width > 0 ? rect.width : 960
    const height = rect && rect.height > 0 ? rect.height : 600
    const nextVp = computeCanvasFitViewport(
      itemsRef.current,
      { width, height },
      {
        minZoom: minZoomRef.current,
        maxZoom: Math.min(maxZoomRef.current, 1.15)
      }
    )
    emitViewport(nextVp)
  }, [emitViewport])

  const handleAddItem = useCallback(
    (kind: 'sticky' | 'note' | 'frame') => {
      if (readOnlyRef.current) return
      const vp = viewportRef.current
      const rect = viewportElRef.current?.getBoundingClientRect()
      const centerX = ((rect && rect.width > 0 ? rect.width : 880) / 2 - vp.x) / vp.zoom
      const centerY = ((rect && rect.height > 0 ? rect.height : 560) / 2 - vp.y) / vp.zoom
      const cascade = (idCounterRef.current % 6) * 24

      const currentItems = itemsRef.current
      const zValues = currentItems.map((item) => item.zIndex ?? 0)
      const maxZ = zValues.length > 0 ? Math.max(...zValues) : 0
      const minZ = zValues.length > 0 ? Math.min(...zValues) : 0

      let width = 224
      let height = 188
      let title = labels.untitledSticky
      let content = ''
      let color: CanvasStickyColor | undefined =
        CANVAS_STICKY_COLORS[idCounterRef.current % CANVAS_STICKY_COLORS.length]
      let zIndex = maxZ + 1

      if (kind === 'note') {
        width = 280
        height = 204
        title = labels.untitledNote
        content = '- Capture key insight\n- Link supporting evidence'
        color = undefined
      } else if (kind === 'frame') {
        width = 480
        height = 340
        title = labels.untitledFrame
        content = ''
        color = 'stone'
        zIndex = minZ - 1
      }

      const id = nextGeneratedId(kind)
      const created: CanvasItem = {
        id,
        kind,
        x: Math.round(centerX - width / 2 + cascade),
        y: Math.round(centerY - height / 2 + cascade),
        width,
        height,
        title,
        content,
        color,
        zIndex
      }

      const nextItems = [...currentItems, created]
      setSelectedEdgeId(null)
      commitChange(nextItems)
      emitSelectedIds([id])
      setFocusedItemId(id)
      setTool('select')
    },
    [commitChange, emitSelectedIds, labels, nextGeneratedId]
  )

  const handleDeleteSelection = useCallback(() => {
    if (readOnlyRef.current) return
    const currentSelected = selectedIdsRef.current
    if (currentSelected.length > 0) {
      const selectedSet = new Set(currentSelected)
      const nextItems = itemsRef.current.filter((item) => !selectedSet.has(item.id) || item.locked)
      const removedIds = new Set(
        itemsRef.current
          .filter((item) => selectedSet.has(item.id) && !item.locked)
          .map((item) => item.id)
      )
      if (removedIds.size === 0) return
      const nextEdges = edgesRef.current.filter(
        (edge) => !removedIds.has(edge.source) && !removedIds.has(edge.target)
      )
      setEditingDraft(null)
      commitChange(nextItems, nextEdges)
      emitSelectedIds(currentSelected.filter((id) => !removedIds.has(id)))
      return
    }
    const activeEdgeId = selectedEdgeIdRef.current
    if (activeEdgeId) {
      const nextEdges = edgesRef.current.filter((edge) => edge.id !== activeEdgeId)
      if (nextEdges.length === edgesRef.current.length) return
      setSelectedEdgeId(null)
      commitChange(itemsRef.current, nextEdges)
    }
  }, [commitChange, emitSelectedIds])

  const handleDuplicateSelection = useCallback(() => {
    if (readOnlyRef.current) return
    const selectedSet = new Set(selectedIdsRef.current)
    if (selectedSet.size === 0) return
    const current = itemsRef.current
    const maxZ = current.reduce((acc, item) => Math.max(acc, item.zIndex ?? 0), 0)
    const clones: CanvasItem[] = []
    let zCursor = maxZ
    for (const item of current) {
      if (!selectedSet.has(item.id)) continue
      zCursor += 1
      clones.push({
        ...item,
        id: nextGeneratedId(item.kind),
        x: item.x + 28,
        y: item.y + 28,
        locked: false,
        zIndex: item.kind === 'frame' ? (item.zIndex ?? 0) : zCursor
      })
    }
    if (clones.length === 0) return
    commitChange([...current, ...clones])
    emitSelectedIds(clones.map((clone) => clone.id))
  }, [commitChange, emitSelectedIds, nextGeneratedId])

  const handleSetColor = useCallback(
    (color: CanvasStickyColor) => {
      if (readOnlyRef.current) return
      const selectedSet = new Set(selectedIdsRef.current)
      let changed = false
      const nextItems = itemsRef.current.map((item) => {
        if (!selectedSet.has(item.id) || (item.kind !== 'sticky' && item.kind !== 'frame')) {
          return item
        }
        changed = true
        return { ...item, color }
      })
      if (changed) {
        commitChange(nextItems)
      }
    },
    [commitChange]
  )

  const handleGroupIntoFrame = useCallback(() => {
    if (readOnlyRef.current) return
    const selectedSet = new Set(selectedIdsRef.current)
    const targets = itemsRef.current.filter(
      (item) => selectedSet.has(item.id) && item.kind !== 'frame'
    )
    if (targets.length < 2) return
    const bounds = computeBoundingRect(targets)
    if (!bounds) return
    const minZ = itemsRef.current.reduce((acc, item) => Math.min(acc, item.zIndex ?? 0), 0)
    const frameId = nextGeneratedId('frame')
    const newFrame: CanvasItem = {
      id: frameId,
      kind: 'frame',
      x: Math.round(bounds.x - FRAME_GROUP_PADDING_X),
      y: Math.round(bounds.y - FRAME_GROUP_PADDING_TOP),
      width: Math.max(CANVAS_MIN_FRAME_WIDTH, Math.round(bounds.width + FRAME_GROUP_PADDING_X * 2)),
      height: Math.max(
        CANVAS_MIN_FRAME_HEIGHT,
        Math.round(bounds.height + FRAME_GROUP_PADDING_TOP + FRAME_GROUP_PADDING_BOTTOM)
      ),
      title: labels.untitledFrame,
      color: 'stone',
      zIndex: minZ - 1
    }
    commitChange([...itemsRef.current, newFrame])
    emitSelectedIds([frameId])
  }, [commitChange, emitSelectedIds, labels.untitledFrame, nextGeneratedId])

  const handleReorderSelection = useCallback(
    (direction: 'forward' | 'backward') => {
      if (readOnlyRef.current) return
      const selectedSet = new Set(selectedIdsRef.current)
      if (selectedSet.size === 0) return
      const current = itemsRef.current
      const zValues = current.map((item) => item.zIndex ?? 0)
      const extremeZ =
        direction === 'forward'
          ? (zValues.length > 0 ? Math.max(...zValues) : 0) + 1
          : (zValues.length > 0 ? Math.min(...zValues) : 0) - 1
      const nextItems = current.map((item) =>
        selectedSet.has(item.id) ? { ...item, zIndex: extremeZ } : item
      )
      commitChange(nextItems)
    },
    [commitChange]
  )

  const handleToggleLock = useCallback(() => {
    if (readOnlyRef.current) return
    const selectedSet = new Set(selectedIdsRef.current)
    if (selectedSet.size === 0) return
    const selectedItemsList = itemsRef.current.filter((item) => selectedSet.has(item.id))
    const shouldLock = selectedItemsList.some((item) => !item.locked)
    const nextItems = itemsRef.current.map((item) =>
      selectedSet.has(item.id) ? { ...item, locked: shouldLock } : item
    )
    commitChange(nextItems)
  }, [commitChange])

  const clearSelection = useCallback(() => {
    setSelectedEdgeId(null)
    emitSelectedIds(EMPTY_IDS)
  }, [emitSelectedIds])

  const handleDeleteEdgeById = useCallback(
    (edgeId: string) => {
      if (readOnlyRef.current) return
      const nextEdges = edgesRef.current.filter((edge) => edge.id !== edgeId)
      if (nextEdges.length === edgesRef.current.length) return
      if (selectedEdgeIdRef.current === edgeId) {
        setSelectedEdgeId(null)
      }
      commitChange(itemsRef.current, nextEdges)
    },
    [commitChange]
  )

  // Track global Space key for temporary hand-pan tool.
  useEffect(() => {
    const onWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || event.defaultPrevented) return
      if (isEditableTarget(event.target)) return
      if (
        event.target instanceof Element &&
        event.target.closest(
          '[data-item-id], [data-edge-id], button, a[href], [role="button"], [role="menuitem"]'
        )
      ) {
        return
      }
      const root = rootRef.current
      if (!root || !root.contains(document.activeElement)) return
      event.preventDefault()
      setSpacePressed(true)
    }
    const onWindowKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.code === 'Space') {
        setSpacePressed(false)
      }
    }
    const onWindowBlur = () => {
      setSpacePressed(false)
    }
    window.addEventListener('keydown', onWindowKeyDown)
    window.addEventListener('keyup', onWindowKeyUp)
    window.addEventListener('blur', onWindowBlur)
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown)
      window.removeEventListener('keyup', onWindowKeyUp)
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [])

  // Native non-passive wheel handler for smooth zoom (Ctrl/Cmd+wheel) and infinite pan.
  useEffect(() => {
    const viewportEl = viewportElRef.current
    if (!viewportEl) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const factor =
        event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? WHEEL_PAGE_PX : 1
      const dx = event.deltaX * factor
      const dy = event.deltaY * factor
      const vp = viewportRef.current

      if (event.ctrlKey || event.metaKey) {
        const rect = viewportEl.getBoundingClientRect()
        const anchorX = event.clientX - rect.left
        const anchorY = event.clientY - rect.top
        const scaleMultiplier = Math.exp(-dy * 0.0025)
        const nextZoom =
          Math.round(
            clamp(vp.zoom * scaleMultiplier, minZoomRef.current, maxZoomRef.current) * 1000
          ) / 1000
        const worldX = (anchorX - vp.x) / vp.zoom
        const worldY = (anchorY - vp.y) / vp.zoom
        emitViewport({
          x: Math.round(anchorX - worldX * nextZoom),
          y: Math.round(anchorY - worldY * nextZoom),
          zoom: nextZoom
        })
      } else {
        emitViewport({
          ...vp,
          x: Math.round(vp.x - dx),
          y: Math.round(vp.y - dy)
        })
      }
    }
    viewportEl.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      viewportEl.removeEventListener('wheel', onWheel)
    }
  }, [emitViewport])

  // Global pointer tracking for drag, resize, pan, marquee lasso, and edge wiring.
  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const gesture = gestureRef.current
      if (!gesture) return

      if (gesture.kind === 'pan') {
        const dx = event.clientX - gesture.startClientX
        const dy = event.clientY - gesture.startClientY
        emitViewport({
          ...gesture.startViewport,
          x: Math.round(gesture.startViewport.x + dx),
          y: Math.round(gesture.startViewport.y + dy)
        })
        return
      }

      if (gesture.kind === 'drag') {
        const rawScreenDx = event.clientX - gesture.startClientX
        const rawScreenDy = event.clientY - gesture.startClientY
        if (!gesture.hasMoved && Math.hypot(rawScreenDx, rawScreenDy) < DRAG_THRESHOLD_PX) {
          return
        }
        if (!gesture.hasMoved) {
          gesture.hasMoved = true
          setDraggingIds(gesture.movingIds)
        }

        const zoom = viewportRef.current.zoom || 1
        const rawDx = rawScreenDx / zoom
        const rawDy = rawScreenDy / zoom

        let finalDx = rawDx
        let finalDy = rawDy

        if (snapToGuidesRef.current && !event.altKey) {
          const movedBounds: CanvasRect = {
            x: gesture.initialBounds.x + rawDx,
            y: gesture.initialBounds.y + rawDy,
            width: gesture.initialBounds.width,
            height: gesture.initialBounds.height
          }
          const siblingRects: CanvasRect[] = gesture.initialItems.filter(
            (item) => !gesture.movingIds.has(item.id)
          )
          const snap = computeAlignmentSnap(movedBounds, siblingRects)
          finalDx = rawDx + snap.dx
          finalDy = rawDy + snap.dy
          setAlignGuides(snap.guides)
        } else {
          setAlignGuides([])
        }

        const nextItems = gesture.initialItems.map((item) => {
          if (!gesture.movingIds.has(item.id)) return item
          return {
            ...item,
            x: Math.round(item.x + finalDx),
            y: Math.round(item.y + finalDy)
          }
        })
        emitItems(nextItems)
        return
      }

      if (gesture.kind === 'resize') {
        const zoom = viewportRef.current.zoom || 1
        const dx = (event.clientX - gesture.startClientX) / zoom
        const dy = (event.clientY - gesture.startClientY) / zoom
        gesture.hasMoved = true
        const resized = resizeRectByHandle(gesture.initialRect, gesture.handle, dx, dy, {
          minWidth: gesture.minWidth,
          minHeight: gesture.minHeight
        })
        const nextItems = gesture.initialItems.map((item) =>
          item.id === gesture.itemId
            ? {
                ...item,
                x: resized.x,
                y: resized.y,
                width: resized.width,
                height: resized.height
              }
            : item
        )
        emitItems(nextItems)
        return
      }

      if (gesture.kind === 'marquee') {
        const currentLocal = clientToLocalPoint(event.clientX, event.clientY)
        const currentWorld = clientToWorldPoint(event.clientX, event.clientY)
        if (
          !gesture.hasMoved &&
          Math.hypot(currentLocal.x - gesture.startLocal.x, currentLocal.y - gesture.startLocal.y) <
            DRAG_THRESHOLD_PX
        ) {
          return
        }
        gesture.hasMoved = true
        setMarqueeLocalRect(normalizeMarqueeRect(gesture.startLocal, currentLocal))

        const worldRect = normalizeMarqueeRect(gesture.startWorld, currentWorld)
        const hits: string[] = []
        for (const item of itemsRef.current) {
          if (!rectsIntersect(worldRect, item)) continue
          if (
            item.kind === 'frame' &&
            worldRect.x > item.x &&
            worldRect.x + worldRect.width < item.x + item.width &&
            worldRect.y > item.y &&
            worldRect.y + worldRect.height < item.y + item.height
          ) {
            continue
          }
          hits.push(item.id)
        }
        const merged = gesture.additive
          ? Array.from(new Set([...gesture.baseSelectedIds, ...hits]))
          : hits
        emitSelectedIds(merged)
        return
      }

      if (gesture.kind === 'wire') {
        const cursorWorld = clientToWorldPoint(event.clientX, event.clientY)
        const target = findTargetItemAtWorldPoint(cursorWorld, itemsRef.current, gesture.sourceId)
        gesture.cursorWorld = cursorWorld
        gesture.targetId = target ? target.id : null
        setWiringState({
          sourceId: gesture.sourceId,
          sourceSide: gesture.sourceSide,
          sourcePoint: gesture.sourcePoint,
          cursorWorld,
          targetId: gesture.targetId
        })
      }
    }

    const finishGesture = () => {
      const gesture = gestureRef.current
      if (!gesture) return
      gestureRef.current = null

      if (gesture.kind === 'pan') {
        setIsPanning(false)
        return
      }

      if (gesture.kind === 'drag') {
        setAlignGuides([])
        setDraggingIds(new Set())
        if (gesture.hasMoved) {
          recordHistoryStep(
            gesture.initialItems,
            edgesRef.current,
            itemsRef.current,
            edgesRef.current
          )
        }
        return
      }

      if (gesture.kind === 'resize') {
        if (gesture.hasMoved) {
          recordHistoryStep(
            gesture.initialItems,
            edgesRef.current,
            itemsRef.current,
            edgesRef.current
          )
        }
        return
      }

      if (gesture.kind === 'marquee') {
        setMarqueeLocalRect(null)
        return
      }

      if (gesture.kind === 'wire') {
        const { sourceId, targetId } = gesture
        setWiringState(null)
        if (targetId && targetId !== sourceId && !readOnlyRef.current) {
          const exists = edgesRef.current.some(
            (edge) => edge.source === sourceId && edge.target === targetId
          )
          if (!exists) {
            const newEdge: CanvasEdge = {
              id: nextGeneratedId('edge'),
              source: sourceId,
              target: targetId
            }
            commitChange(itemsRef.current, [...edgesRef.current, newEdge])
          }
        }
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', finishGesture)
    window.addEventListener('pointercancel', finishGesture)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', finishGesture)
      window.removeEventListener('pointercancel', finishGesture)
    }
  }, [
    clientToLocalPoint,
    clientToWorldPoint,
    commitChange,
    emitItems,
    emitSelectedIds,
    emitViewport,
    nextGeneratedId,
    recordHistoryStep
  ])

  const handleViewportPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (editingDraft) {
        commitEditingDraft(editingDraft)
      }
      rootRef.current?.focus({ preventScroll: true })

      // Middle-mouse, Hand tool, or Space+drag initiates infinite pan.
      if (event.button === 1 || tool === 'hand' || spacePressed) {
        if (event.button === 1) {
          event.preventDefault()
        }
        setIsPanning(true)
        gestureRef.current = {
          kind: 'pan',
          startClientX: event.clientX,
          startClientY: event.clientY,
          startViewport: viewportRef.current
        }
        return
      }

      if (event.button !== 0) return

      setSelectedEdgeId(null)
      if (!event.shiftKey) {
        emitSelectedIds(EMPTY_IDS)
      }

      const startLocal = clientToLocalPoint(event.clientX, event.clientY)
      const startWorld = clientToWorldPoint(event.clientX, event.clientY)
      gestureRef.current = {
        kind: 'marquee',
        startLocal,
        startWorld,
        additive: event.shiftKey,
        baseSelectedIds: selectedIdsRef.current,
        hasMoved: false
      }
    },
    [
      clientToLocalPoint,
      clientToWorldPoint,
      commitEditingDraft,
      editingDraft,
      emitSelectedIds,
      spacePressed,
      tool
    ]
  )

  const handleItemPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, item: CanvasItem) => {
      if (event.button === 1 || tool === 'hand' || spacePressed) {
        return
      }
      if (event.button !== 0) return

      const activeDraft = editingDraftRef.current
      // Allow inline edit controls and links to handle clicks cleanly.
      if (activeDraft?.id === item.id) {
        event.stopPropagation()
        return
      }

      event.stopPropagation()
      if (activeDraft) {
        commitEditingDraft(activeDraft)
      }
      setFocusedItemId(item.id)
      event.currentTarget.focus({ preventScroll: true })
      setSelectedEdgeId(null)

      const currentSelected = selectedIdsRef.current
      let nextSelected: readonly string[]
      if (event.shiftKey) {
        nextSelected = currentSelected.includes(item.id)
          ? currentSelected.filter((id) => id !== item.id)
          : [...currentSelected, item.id]
      } else if (currentSelected.includes(item.id)) {
        nextSelected = currentSelected
      } else {
        nextSelected = [item.id]
      }
      emitSelectedIds(nextSelected)

      if (readOnlyRef.current || item.locked) return

      const currentItems = itemsRef.current
      const movingSet = new Set<string>()
      for (const candidate of currentItems) {
        if (!nextSelected.includes(candidate.id) || candidate.locked) continue
        movingSet.add(candidate.id)
        if (candidate.kind === 'frame') {
          for (const child of getItemsInsideFrame(candidate, currentItems)) {
            if (!child.locked) {
              movingSet.add(child.id)
            }
          }
        }
      }
      if (movingSet.size === 0) return

      const movingItems = currentItems.filter((candidate) => movingSet.has(candidate.id))
      const initialBounds = computeBoundingRect(movingItems)
      if (!initialBounds) return

      gestureRef.current = {
        kind: 'drag',
        startClientX: event.clientX,
        startClientY: event.clientY,
        initialItems: currentItems,
        movingIds: movingSet,
        initialBounds,
        hasMoved: false
      }
    },
    [commitEditingDraft, emitSelectedIds, spacePressed, tool]
  )

  const handleResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, item: CanvasItem, handle: CanvasResizeHandle) => {
      if (readOnlyRef.current || item.locked || event.button !== 0) return
      event.stopPropagation()
      event.preventDefault()

      gestureRef.current = {
        kind: 'resize',
        itemId: item.id,
        handle,
        startClientX: event.clientX,
        startClientY: event.clientY,
        initialRect: { x: item.x, y: item.y, width: item.width, height: item.height },
        initialItems: itemsRef.current,
        minWidth: item.kind === 'frame' ? CANVAS_MIN_FRAME_WIDTH : CANVAS_MIN_ITEM_WIDTH,
        minHeight: item.kind === 'frame' ? CANVAS_MIN_FRAME_HEIGHT : CANVAS_MIN_ITEM_HEIGHT,
        hasMoved: false
      }
    },
    []
  )

  const handleAnchorPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, item: CanvasItem, side: CanvasAnchorSide) => {
      if (readOnlyRef.current || event.button !== 0) return
      event.stopPropagation()
      event.preventDefault()

      const sourcePoint = getItemAnchorPoint(item, side)
      const cursorWorld = clientToWorldPoint(event.clientX, event.clientY)
      gestureRef.current = {
        kind: 'wire',
        sourceId: item.id,
        sourceSide: side,
        sourcePoint,
        cursorWorld,
        targetId: null
      }
      setWiringState({
        sourceId: item.id,
        sourceSide: side,
        sourcePoint,
        cursorWorld,
        targetId: null
      })
    },
    [clientToWorldPoint]
  )

  const nudgeSelectedItems = useCallback(
    (key: string, shiftKey: boolean): boolean => {
      if (readOnlyRef.current) return false
      const selectedSet = new Set(selectedIdsRef.current)
      if (selectedSet.size === 0) return false
      const step = shiftKey ? 24 : 8
      const dx = key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : 0
      const dy = key === 'ArrowDown' ? step : key === 'ArrowUp' ? -step : 0
      const movingSet = new Set<string>()
      for (const candidate of itemsRef.current) {
        if (!selectedSet.has(candidate.id) || candidate.locked) continue
        movingSet.add(candidate.id)
        if (candidate.kind === 'frame') {
          for (const child of getItemsInsideFrame(candidate, itemsRef.current)) {
            if (!child.locked) movingSet.add(child.id)
          }
        }
      }
      if (movingSet.size === 0) return false
      const nextItems = itemsRef.current.map((item) =>
        movingSet.has(item.id) ? { ...item, x: item.x + dx, y: item.y + dy } : item
      )
      commitChange(nextItems)
      return true
    },
    [commitChange]
  )

  const focusCanvasItemElement = useCallback((itemId: string) => {
    setFocusedItemId(itemId)
    const root = rootRef.current
    if (!root) return
    const candidates = root.querySelectorAll<HTMLElement>('[data-item-id]')
    for (const el of candidates) {
      if (el.dataset.itemId === itemId) {
        el.focus({ preventScroll: true })
        break
      }
    }
  }, [])

  const handleItemFocus = useCallback((itemId: string) => {
    setFocusedItemId(itemId)
  }, [])

  const handleItemBlur = useCallback(
    (event: FocusEvent<HTMLDivElement>, itemId: string) => {
      const currentDraft = editingDraftRef.current
      if (currentDraft?.id !== itemId) return
      const nextFocus = event.relatedTarget
      if (nextFocus instanceof Node && event.currentTarget.contains(nextFocus)) {
        return
      }
      commitEditingDraft(currentDraft)
    },
    [commitEditingDraft]
  )

  const handleUpdateEditingDraft = useCallback(
    (patch: Partial<Pick<EditingDraft, 'title' | 'content'>>) => {
      setEditingDraft((prev) => (prev ? { ...prev, ...patch } : prev))
    },
    []
  )

  const handleItemKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>, item: CanvasItem) => {
      if (isEditableTarget(event.target)) {
        return
      }

      const isSelfTarget = event.target === event.currentTarget
      const activeDraft = editingDraftRef.current

      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (activeDraft) {
          commitEditingDraft(activeDraft)
        } else {
          setSelectedEdgeId(null)
          emitSelectedIds(EMPTY_IDS)
        }
        return
      }

      if ((event.key === 'Enter' || event.key === ' ') && isSelfTarget) {
        event.preventDefault()
        event.stopPropagation()
        if (activeDraft?.id === item.id) return
        const currentSelected = selectedIdsRef.current
        const isCurrentlySelected = currentSelected.includes(item.id)
        if (event.shiftKey) {
          setSelectedEdgeId(null)
          emitSelectedIds(
            isCurrentlySelected
              ? currentSelected.filter((id) => id !== item.id)
              : [...currentSelected, item.id]
          )
        } else if (isCurrentlySelected) {
          startEditingItem(item)
        } else {
          setSelectedEdgeId(null)
          emitSelectedIds([item.id])
        }
        return
      }

      if ((event.key === 'Delete' || event.key === 'Backspace') && !activeDraft) {
        event.preventDefault()
        event.stopPropagation()
        handleDeleteSelection()
        return
      }

      if (
        !activeDraft &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        (event.key === 'ArrowUp' ||
          event.key === 'ArrowDown' ||
          event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight')
      ) {
        if (selectedIdsRef.current.length > 0) {
          event.preventDefault()
          event.stopPropagation()
          nudgeSelectedItems(event.key, event.shiftKey)
          return
        }
        if (isSelfTarget) {
          const orderedIds = orderedItemIdsRef.current
          const currentIdx = orderedIds.indexOf(item.id)
          if (currentIdx >= 0 && orderedIds.length > 1) {
            event.preventDefault()
            event.stopPropagation()
            const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
            const nextId = orderedIds[(currentIdx + delta + orderedIds.length) % orderedIds.length]
            if (nextId) {
              focusCanvasItemElement(nextId)
            }
          }
        }
        return
      }

      if (
        isSelfTarget &&
        !activeDraft &&
        selectedIdsRef.current.length === 0 &&
        (event.key === 'Home' || event.key === 'End')
      ) {
        const orderedIds = orderedItemIdsRef.current
        const nextId = event.key === 'Home' ? orderedIds[0] : orderedIds[orderedIds.length - 1]
        if (nextId) {
          event.preventDefault()
          event.stopPropagation()
          focusCanvasItemElement(nextId)
        }
      }
    },
    [
      commitEditingDraft,
      emitSelectedIds,
      focusCanvasItemElement,
      handleDeleteSelection,
      nudgeSelectedItems,
      startEditingItem
    ]
  )

  const handleRootKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      userOnKeyDown?.(event)
      if (event.defaultPrevented) return

      // Guard board shortcuts while typing inside inline inputs or textareas.
      if (isEditableTarget(event.target)) {
        return
      }

      const mod = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()

      if (mod && key === 'z') {
        event.preventDefault()
        if (event.shiftKey) {
          handleRedo()
        } else {
          handleUndo()
        }
        return
      }
      if (mod && key === 'y') {
        event.preventDefault()
        handleRedo()
        return
      }
      if (mod && key === 'd') {
        event.preventDefault()
        handleDuplicateSelection()
        return
      }
      if (mod && key === 'a') {
        event.preventDefault()
        emitSelectedIds(itemsRef.current.map((item) => item.id))
        return
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        handleDeleteSelection()
        return
      }

      if (event.key === 'Escape') {
        setSelectedEdgeId(null)
        emitSelectedIds(EMPTY_IDS)
        return
      }

      if (!mod && !event.altKey) {
        if (key === 'v') {
          setTool('select')
          return
        }
        if (key === 'h') {
          setTool('hand')
          return
        }
        if (key === 's' && !readOnlyRef.current) {
          event.preventDefault()
          handleAddItem('sticky')
          return
        }
        if (key === 'n' && !readOnlyRef.current) {
          event.preventDefault()
          handleAddItem('note')
          return
        }
        if (key === 'f' && !readOnlyRef.current) {
          event.preventDefault()
          handleAddItem('frame')
          return
        }
        if (key === '0') {
          event.preventDefault()
          handleFitView()
          return
        }
        if (event.key === '+' || event.key === '=') {
          event.preventDefault()
          handleZoomIn()
          return
        }
        if (event.key === '-') {
          event.preventDefault()
          handleZoomOut()
          return
        }

        if (
          !readOnlyRef.current &&
          (event.key === 'ArrowUp' ||
            event.key === 'ArrowDown' ||
            event.key === 'ArrowLeft' ||
            event.key === 'ArrowRight')
        ) {
          if (selectedIdsRef.current.length === 0) return
          event.preventDefault()
          nudgeSelectedItems(event.key, event.shiftKey)
        }
      }
    },
    [
      emitSelectedIds,
      handleAddItem,
      handleDeleteSelection,
      handleDuplicateSelection,
      handleFitView,
      handleRedo,
      handleUndo,
      handleZoomIn,
      handleZoomOut,
      nudgeSelectedItems,
      userOnKeyDown
    ]
  )

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const { frameItems, cardItems, itemById } = useMemo(() => {
    const frames: CanvasItem[] = []
    const cards: CanvasItem[] = []
    const byId = new Map<string, CanvasItem>()
    for (const item of items) {
      byId.set(item.id, item)
      if (item.kind === 'frame') {
        frames.push(item)
      } else {
        cards.push(item)
      }
    }
    frames.sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
    cards.sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
    return { frameItems: frames, cardItems: cards, itemById: byId }
  }, [items])

  const orderedItemIds = useMemo<readonly string[]>(
    () => [...frameItems.map((frame) => frame.id), ...cardItems.map((card) => card.id)],
    [cardItems, frameItems]
  )

  useIsomorphicLayoutEffect(() => {
    orderedItemIdsRef.current = orderedItemIds
  }, [orderedItemIds])

  const activeTabItemId = useMemo<string | null>(() => {
    if (focusedItemId && itemById.has(focusedItemId)) return focusedItemId
    const firstSelected = selectedIds.find((id) => itemById.has(id))
    if (firstSelected) return firstSelected
    return orderedItemIds[0] ?? null
  }, [focusedItemId, itemById, orderedItemIds, selectedIds])

  const frameChildCountById = useMemo(() => {
    const map = new Map<string, number>()
    for (const frame of frameItems) {
      map.set(frame.id, getItemsInsideFrame(frame, items).length)
    }
    return map
  }, [frameItems, items])

  const selectedItems = useMemo(
    () => items.filter((item) => selectedSet.has(item.id)),
    [items, selectedSet]
  )

  const selectedEdges = useMemo(() => {
    if (selectedEdgeId !== null) {
      const matched = edges.find((edge) => edge.id === selectedEdgeId)
      return matched ? [matched] : EMPTY_EDGES
    }
    if (selectedItems.length === 0) return EMPTY_EDGES
    const includedIds = new Set<string>()
    for (const item of selectedItems) {
      includedIds.add(item.id)
      if (item.kind === 'frame') {
        for (const child of getItemsInsideFrame(item, items)) {
          includedIds.add(child.id)
        }
      }
    }
    return edges.filter((edge) => includedIds.has(edge.source) && includedIds.has(edge.target))
  }, [edges, items, selectedEdgeId, selectedItems])

  const selectedNonFrameCount = useMemo(
    () => selectedItems.filter((item) => item.kind !== 'frame').length,
    [selectedItems]
  )

  const hasColorableSelection = useMemo(
    () => selectedItems.some((item) => item.kind === 'sticky' || item.kind === 'frame'),
    [selectedItems]
  )

  const activeColor = useMemo(() => {
    const colorable = selectedItems.find((item) => item.kind === 'sticky' || item.kind === 'frame')
    return colorable?.color
  }, [selectedItems])

  const allSelectedLocked =
    selectedItems.length > 0 && selectedItems.every((item) => Boolean(item.locked))

  const renderedEdges = useMemo(() => {
    const list: Array<{
      readonly edge: CanvasEdge
      readonly path: string
      readonly midX: number
      readonly midY: number
      readonly ariaLabel: string
    }> = []
    for (const edge of edges) {
      const source = itemById.get(edge.source)
      const target = itemById.get(edge.target)
      if (!source || !target) continue
      const geom = computeCanvasEdgePath(source, target)
      const sourceLabel = getItemAriaLabel(source, labels)
      const targetLabel = getItemAriaLabel(target, labels)
      const ariaLabel = edge.label?.trim()
        ? `Connection from ${sourceLabel} to ${targetLabel}: ${edge.label.trim()}`
        : `Connection from ${sourceLabel} to ${targetLabel}`
      list.push({ edge, path: geom.path, midX: geom.midX, midY: geom.midY, ariaLabel })
    }
    return list
  }, [edges, itemById, labels])

  const effectiveMode: CanvasTool = spacePressed ? 'hand' : tool
  const canUndo = canUndoCanvasHistory(history)
  const canRedo = canRedoCanvasHistory(history)
  const zoomPercent = `${Math.round(viewport.zoom * 100)}%`

  const gridStyle = useMemo<CSSProperties>(() => {
    const scaledStep = Math.max(10, GRID_BASE_STEP * viewport.zoom)
    const dotSize = clamp(viewport.zoom * 1.15, 0.85, 1.8)
    return {
      backgroundSize: `${scaledStep}px ${scaledStep}px`,
      backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      ['--_kumi-fc-dot-size' as string]: `${dotSize}px` // Why: CSS custom property passes zoom-scaled dot radius without inline gradient duplication.
    }
  }, [viewport.x, viewport.y, viewport.zoom])

  const worldStyle = useMemo<CSSProperties>(
    () => ({
      transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0) scale(${viewport.zoom})`
    }),
    [viewport.x, viewport.y, viewport.zoom]
  )

  const slotClass = useCallback(
    (slot: CanvasSlot, defaultClass: string): string | undefined =>
      cx(!unstyled && defaultClass, classNames?.[slot]) || undefined,
    [classNames, unstyled]
  )

  const frameClassName =
    cx(!unstyled && 'kumi-free-canvas-frame', classNames?.item, classNames?.frame) || undefined
  const itemClassName = slotClass('item', 'kumi-free-canvas-item')
  const stickyClassName = slotClass('sticky', 'kumi-free-canvas-sticky-inner')
  const noteClassName = slotClass('note', 'kumi-free-canvas-note-inner')
  const imageClassName = slotClass('image', 'kumi-free-canvas-image-inner')
  const linkClassName = slotClass('link', 'kumi-free-canvas-link-inner')
  const anchorClassName = slotClass('anchor', 'kumi-free-canvas-anchor')
  const resizeHandleClassName = slotClass('resizeHandle', 'kumi-free-canvas-resize-handle')

  const selectionActionsNode =
    selectedItems.length > 0 && renderSelectionActions
      ? renderSelectionActions({
          selectedItems,
          selectedEdges,
          items,
          edges,
          clearSelection
        })
      : null
  const hasSelectionActions = hasRenderableNode(selectionActionsNode)
  const hasBuiltInSelectionBarControls = selectedItems.length > 1 || !readOnly
  const showSelectionBar =
    selectedItems.length > 0 && (hasBuiltInSelectionBarControls || hasSelectionActions)

  return (
    <div
      {...restProps}
      ref={mergedRootRef}
      role="region"
      aria-label={restProps['aria-label'] ?? labels.boardRegion}
      tabIndex={restProps.tabIndex ?? 0}
      dir={restProps.dir ?? kumi.dir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="root"
      data-kumi-density={unstyled ? undefined : resolvedDensity}
      data-readonly={readOnly ? '' : undefined}
      className={cx(!unstyled && 'kumi-free-canvas', classNames?.root, className) || undefined}
      style={style}
      onKeyDown={handleRootKeyDown}
    >
      <div
        ref={viewportElRef}
        data-slot="viewport"
        data-tool={effectiveMode}
        data-panning={isPanning ? '' : undefined}
        data-wiring={wiringState ? '' : undefined}
        className={slotClass('viewport', 'kumi-free-canvas-viewport')}
        onPointerDown={handleViewportPointerDown}
      >
        {showGrid ? (
          <div
            data-slot="grid"
            aria-hidden="true"
            className={slotClass('grid', 'kumi-free-canvas-grid')}
            style={gridStyle}
          />
        ) : null}

        <div
          data-slot="world"
          className={slotClass('world', 'kumi-free-canvas-world')}
          style={worldStyle}
        >
          {/* Frames Artboard Layer (strictly beneath connectors and cards) */}
          <div
            data-slot="framesLayer"
            className={slotClass('framesLayer', 'kumi-free-canvas-frames-layer')}
          >
            {frameItems.map((frame) => {
              const isSelected = selectedSet.has(frame.id)
              const isSingleSelected = isSelected && selectedIds.length === 1
              const itemDraft = editingDraft?.id === frame.id ? editingDraft : null
              const childCount = frameChildCountById.get(frame.id) ?? 0
              return (
                <CanvasFrameItem
                  key={frame.id}
                  frame={frame}
                  isSelected={isSelected}
                  isSingleSelected={isSingleSelected}
                  isDragging={draggingIds.has(frame.id)}
                  isTabStop={activeTabItemId === frame.id}
                  childCount={childCount}
                  editingDraft={itemDraft}
                  readOnly={readOnly}
                  unstyled={unstyled}
                  labels={labels}
                  frameClassName={frameClassName}
                  resizeHandleClassName={resizeHandleClassName}
                  onItemPointerDown={handleItemPointerDown}
                  onStartEditingItem={startEditingItem}
                  onItemBlur={handleItemBlur}
                  onItemFocus={handleItemFocus}
                  onItemKeyDown={handleItemKeyDown}
                  onUpdateEditingDraft={handleUpdateEditingDraft}
                  onCommitEditingDraft={commitEditingDraft}
                  onResizePointerDown={handleResizePointerDown}
                />
              )
            })}
          </div>

          {/* Connector Edges SVG Layer */}
          <svg
            data-slot="edgesLayer"
            className={slotClass('edgesLayer', 'kumi-free-canvas-edges-svg')}
          >
            <defs aria-hidden="true">
              <marker
                id={markerIdleId}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path
                  d="M 1 1.5 L 8.5 5 L 1 8.5 z"
                  className={cx(!unstyled && 'kumi-free-canvas-edge-arrow')}
                  data-variant="idle"
                />
              </marker>
              <marker
                id={markerHoverId}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path
                  d="M 1 1.5 L 8.5 5 L 1 8.5 z"
                  className={cx(!unstyled && 'kumi-free-canvas-edge-arrow')}
                  data-variant="hover"
                />
              </marker>
              <marker
                id={markerSelectedId}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path
                  d="M 1 1.5 L 8.5 5 L 1 8.5 z"
                  className={cx(!unstyled && 'kumi-free-canvas-edge-arrow')}
                  data-variant="selected"
                />
              </marker>
            </defs>

            {renderedEdges.map(({ edge, path, ariaLabel }) => {
              const isEdgeSelected = selectedEdgeId === edge.id
              const isEdgeHovered = hoveredEdgeId === edge.id
              const markerUrl = isEdgeSelected
                ? `url(#${markerSelectedId})`
                : isEdgeHovered
                  ? `url(#${markerHoverId})`
                  : `url(#${markerIdleId})`
              return (
                <g
                  key={edge.id}
                  data-slot="edge"
                  data-edge-id={edge.id}
                  data-selected={isEdgeSelected ? '' : undefined}
                  data-hovered={isEdgeHovered ? '' : undefined}
                  className={slotClass('edge', 'kumi-free-canvas-edge-group')}
                >
                  <path
                    d={path}
                    role="button"
                    tabIndex={0}
                    aria-label={ariaLabel}
                    aria-pressed={isEdgeSelected}
                    className={cx(!unstyled && 'kumi-free-canvas-edge-hit')}
                    onPointerEnter={() => setHoveredEdgeId(edge.id)}
                    onPointerLeave={() =>
                      setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))
                    }
                    onFocus={() => setHoveredEdgeId(edge.id)}
                    onBlur={() => setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))}
                    onPointerDown={(event) => {
                      event.stopPropagation()
                      emitSelectedIds(EMPTY_IDS)
                      setSelectedEdgeId(edge.id)
                      rootRef.current?.focus({ preventScroll: true })
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        event.stopPropagation()
                        emitSelectedIds(EMPTY_IDS)
                        setSelectedEdgeId(edge.id)
                        return
                      }
                      if (event.key === 'Delete' || event.key === 'Backspace') {
                        event.preventDefault()
                        event.stopPropagation()
                        handleDeleteEdgeById(edge.id)
                        return
                      }
                      if (event.key === 'Escape' && isEdgeSelected) {
                        event.preventDefault()
                        event.stopPropagation()
                        setSelectedEdgeId(null)
                      }
                    }}
                  />
                  <path
                    d={path}
                    aria-hidden="true"
                    markerEnd={markerUrl}
                    data-dashed={edge.dashed ? '' : undefined}
                    className={cx(!unstyled && 'kumi-free-canvas-edge-path')}
                  />
                </g>
              )
            })}

            {wiringState ? (
              <path
                d={computeDraftEdgePath(
                  wiringState.sourcePoint,
                  wiringState.sourceSide,
                  wiringState.cursorWorld
                )}
                aria-hidden="true"
                markerEnd={`url(#${markerSelectedId})`}
                data-snapped={wiringState.targetId ? '' : undefined}
                className={cx(!unstyled && 'kumi-free-canvas-draft-wire')}
              />
            ) : null}
          </svg>

          {/* HTML Edge Labels & Selected-Edge Delete Overlay */}
          <div className={cx(!unstyled && 'kumi-free-canvas-edge-overlays')}>
            {renderedEdges.map(({ edge, midX, midY }) => {
              const isEdgeSelected = selectedEdgeId === edge.id
              if (!edge.label && !isEdgeSelected) return null
              return (
                <div
                  key={edge.id}
                  className={cx(!unstyled && 'kumi-free-canvas-edge-midpoint')}
                  style={{
                    transform: `translate3d(${midX}px, ${midY}px, 0) translate(-50%, -50%)`
                  }}
                >
                  {edge.label ? (
                    <button
                      type="button"
                      data-slot="edgeLabel"
                      data-selected={isEdgeSelected ? '' : undefined}
                      className={slotClass('edgeLabel', 'kumi-free-canvas-edge-label')}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => {
                        emitSelectedIds(EMPTY_IDS)
                        setSelectedEdgeId(edge.id)
                      }}
                    >
                      {edge.label}
                    </button>
                  ) : null}
                  {isEdgeSelected && !readOnly ? (
                    <button
                      type="button"
                      aria-label={labels.deleteEdge}
                      className={cx(!unstyled && 'kumi-free-canvas-edge-delete')}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => handleDeleteEdgeById(edge.id)}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>

          {/* Multimodal Cards Layer */}
          <div
            data-slot="itemsLayer"
            className={slotClass('itemsLayer', 'kumi-free-canvas-items-layer')}
          >
            {cardItems.map((item) => {
              const isSelected = selectedSet.has(item.id)
              const isSingleSelected = isSelected && selectedIds.length === 1
              const itemDraft = editingDraft?.id === item.id ? editingDraft : null
              const isWireTarget = wiringState?.targetId === item.id
              return (
                <CanvasCardItem
                  key={item.id}
                  item={item}
                  isSelected={isSelected}
                  isSingleSelected={isSingleSelected}
                  isDragging={draggingIds.has(item.id)}
                  isWireTarget={isWireTarget}
                  isTabStop={activeTabItemId === item.id}
                  editingDraft={itemDraft}
                  readOnly={readOnly}
                  unstyled={unstyled}
                  labels={labels}
                  itemClassName={itemClassName}
                  stickyClassName={stickyClassName}
                  noteClassName={noteClassName}
                  imageClassName={imageClassName}
                  linkClassName={linkClassName}
                  anchorClassName={anchorClassName}
                  resizeHandleClassName={resizeHandleClassName}
                  renderItem={renderItem}
                  onItemPointerDown={handleItemPointerDown}
                  onStartEditingItem={startEditingItem}
                  onItemBlur={handleItemBlur}
                  onItemFocus={handleItemFocus}
                  onItemKeyDown={handleItemKeyDown}
                  onUpdateEditingDraft={handleUpdateEditingDraft}
                  onCommitEditingDraft={commitEditingDraft}
                  onResizePointerDown={handleResizePointerDown}
                  onAnchorPointerDown={handleAnchorPointerDown}
                />
              )
            })}
          </div>

          {/* Smart Magnetic Alignment Guides Layer */}
          {alignGuides.length > 0 ? (
            <svg
              data-slot="guidesLayer"
              className={slotClass('guidesLayer', 'kumi-free-canvas-guides-svg')}
              aria-hidden="true"
            >
              {alignGuides.map((guide, idx) =>
                guide.orientation === 'vertical' ? (
                  <line
                    key={`v-${guide.position}-${idx}`}
                    x1={guide.position}
                    y1={guide.start}
                    x2={guide.position}
                    y2={guide.end}
                    className={cx(!unstyled && 'kumi-free-canvas-guide-line')}
                  />
                ) : (
                  <line
                    key={`h-${guide.position}-${idx}`}
                    x1={guide.start}
                    y1={guide.position}
                    x2={guide.end}
                    y2={guide.position}
                    className={cx(!unstyled && 'kumi-free-canvas-guide-line')}
                  />
                )
              )}
            </svg>
          ) : null}
        </div>

        {/* Marquee Lasso Multi-Select Rectangle */}
        {marqueeLocalRect ? (
          <div
            data-slot="marquee"
            aria-hidden="true"
            className={slotClass('marquee', 'kumi-free-canvas-marquee')}
            style={{
              transform: `translate3d(${marqueeLocalRect.x}px, ${marqueeLocalRect.y}px, 0)`,
              width: marqueeLocalRect.width,
              height: marqueeLocalRect.height
            }}
          />
        ) : null}

        {/* Empty State Hint */}
        {items.length === 0 ? (
          <div data-slot="empty" className={slotClass('empty', 'kumi-free-canvas-empty')}>
            {labels.emptyHint}
          </div>
        ) : null}
      </div>

      {/* Top-End Custom Toolbar Slot */}
      {toolbarEnd ? (
        <div
          data-slot="toolbarEnd"
          className={slotClass('toolbarEnd', 'kumi-free-canvas-toolbar-end')}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {toolbarEnd}
        </div>
      ) : null}

      {/* Floating Contextual Selection Bar */}
      {showSelectionBar ? (
        <div
          role="toolbar"
          aria-label={labels.selectionBarLabel}
          data-slot="selectionBar"
          className={slotClass('selectionBar', 'kumi-free-canvas-selection-bar')}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {selectedItems.length > 1 ? (
            <span className={cx(!unstyled && 'kumi-free-canvas-selection-count')}>
              {labels.selectedCount(selectedItems.length)}
            </span>
          ) : null}

          {!readOnly && hasColorableSelection ? (
            <div className={cx(!unstyled && 'kumi-free-canvas-color-swatches')}>
              {CANVAS_STICKY_COLORS.map((color) => (
                <TooltipAdapter
                  key={color}
                  label={labels.colorOption(color)}
                  container={portalContainer}
                  unstyled={unstyled}
                >
                  <button
                    type="button"
                    aria-label={labels.colorOption(color)}
                    data-color={color}
                    data-active={activeColor === color ? '' : undefined}
                    className={cx(!unstyled && 'kumi-free-canvas-color-dot')}
                    onClick={() => handleSetColor(color)}
                  />
                </TooltipAdapter>
              ))}
            </div>
          ) : null}

          {!readOnly && selectedNonFrameCount >= 2 ? (
            <>
              <span className={cx(!unstyled && 'kumi-free-canvas-bar-sep')} aria-hidden="true" />
              <button
                type="button"
                className={cx(!unstyled && 'kumi-free-canvas-bar-action')}
                onClick={handleGroupIntoFrame}
              >
                <Frame size={13} aria-hidden="true" />
                <span>{labels.groupIntoFrame}</span>
              </button>
            </>
          ) : null}

          {!readOnly ? (
            <>
              <span className={cx(!unstyled && 'kumi-free-canvas-bar-sep')} aria-hidden="true" />
              <IconButtonAdapter
                label={labels.bringForward}
                icon={<BringToFront size={14} aria-hidden="true" />}
                portalContainer={portalContainer}
                unstyled={unstyled}
                className={cx(!unstyled && 'kumi-free-canvas-bar-icon-btn')}
                onClick={() => handleReorderSelection('forward')}
              />
              <IconButtonAdapter
                label={labels.sendBackward}
                icon={<SendToBack size={14} aria-hidden="true" />}
                portalContainer={portalContainer}
                unstyled={unstyled}
                className={cx(!unstyled && 'kumi-free-canvas-bar-icon-btn')}
                onClick={() => handleReorderSelection('backward')}
              />
              <IconButtonAdapter
                label={allSelectedLocked ? labels.unlockItem : labels.lockItem}
                icon={
                  allSelectedLocked ? (
                    <Unlock size={14} aria-hidden="true" />
                  ) : (
                    <Lock size={14} aria-hidden="true" />
                  )
                }
                active={allSelectedLocked}
                portalContainer={portalContainer}
                unstyled={unstyled}
                className={cx(!unstyled && 'kumi-free-canvas-bar-icon-btn')}
                onClick={handleToggleLock}
              />
              <IconButtonAdapter
                label={labels.duplicate}
                icon={<Copy size={14} aria-hidden="true" />}
                portalContainer={portalContainer}
                unstyled={unstyled}
                className={cx(!unstyled && 'kumi-free-canvas-bar-icon-btn')}
                onClick={handleDuplicateSelection}
              />
              <IconButtonAdapter
                label={labels.deleteItem}
                icon={<Trash2 size={14} aria-hidden="true" />}
                portalContainer={portalContainer}
                unstyled={unstyled}
                className={cx(
                  !unstyled && 'kumi-free-canvas-bar-icon-btn',
                  !unstyled && 'kumi-free-canvas-bar-danger'
                )}
                onClick={handleDeleteSelection}
              />
            </>
          ) : null}

          {hasSelectionActions ? (
            <>
              {hasBuiltInSelectionBarControls ? (
                <span className={cx(!unstyled && 'kumi-free-canvas-bar-sep')} aria-hidden="true" />
              ) : null}
              {selectionActionsNode}
            </>
          ) : null}
        </div>
      ) : null}

      {/* Bottom Floating Studio Dock */}
      <div
        role="toolbar"
        aria-label={labels.dockLabel}
        data-slot="dock"
        className={slotClass('dock', 'kumi-free-canvas-dock')}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className={cx(!unstyled && 'kumi-free-canvas-dock-segment')}>
          <IconButtonAdapter
            label={labels.selectTool}
            icon={<MousePointer2 size={14} aria-hidden="true" />}
            active={effectiveMode === 'select'}
            portalContainer={portalContainer}
            unstyled={unstyled}
            className={cx(!unstyled && 'kumi-free-canvas-dock-btn')}
            onClick={() => setTool('select')}
          />
          <IconButtonAdapter
            label={labels.handTool}
            icon={<Hand size={14} aria-hidden="true" />}
            active={effectiveMode === 'hand'}
            portalContainer={portalContainer}
            unstyled={unstyled}
            className={cx(!unstyled && 'kumi-free-canvas-dock-btn')}
            onClick={() => setTool('hand')}
          />
        </div>

        {!readOnly ? (
          <>
            <span className={cx(!unstyled && 'kumi-free-canvas-dock-sep')} aria-hidden="true" />
            <IconButtonAdapter
              label={labels.addSticky}
              icon={<StickyNote size={14} aria-hidden="true" />}
              portalContainer={portalContainer}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-free-canvas-dock-btn')}
              onClick={() => handleAddItem('sticky')}
            />
            <IconButtonAdapter
              label={labels.addNote}
              icon={<FileText size={14} aria-hidden="true" />}
              portalContainer={portalContainer}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-free-canvas-dock-btn')}
              onClick={() => handleAddItem('note')}
            />
            <IconButtonAdapter
              label={labels.addFrame}
              icon={<Frame size={14} aria-hidden="true" />}
              portalContainer={portalContainer}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-free-canvas-dock-btn')}
              onClick={() => handleAddItem('frame')}
            />
            <span className={cx(!unstyled && 'kumi-free-canvas-dock-sep')} aria-hidden="true" />
            <IconButtonAdapter
              label={labels.undo}
              icon={<Undo2 size={14} aria-hidden="true" />}
              disabled={!canUndo}
              portalContainer={portalContainer}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-free-canvas-dock-btn')}
              onClick={handleUndo}
            />
            <IconButtonAdapter
              label={labels.redo}
              icon={<Redo2 size={14} aria-hidden="true" />}
              disabled={!canRedo}
              portalContainer={portalContainer}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-free-canvas-dock-btn')}
              onClick={handleRedo}
            />
          </>
        ) : null}

        <span className={cx(!unstyled && 'kumi-free-canvas-dock-sep')} aria-hidden="true" />

        <IconButtonAdapter
          label={labels.zoomOut}
          icon={<Minus size={14} aria-hidden="true" />}
          disabled={viewport.zoom <= minZoom + 0.001}
          portalContainer={portalContainer}
          unstyled={unstyled}
          className={cx(!unstyled && 'kumi-free-canvas-dock-btn')}
          onClick={handleZoomOut}
        />
        <TooltipAdapter label={labels.zoomReset} container={portalContainer} unstyled={unstyled}>
          <button
            type="button"
            aria-label={labels.zoomReset}
            className={cx(!unstyled && 'kumi-free-canvas-zoom-readout')}
            onClick={handleZoomReset}
          >
            {zoomPercent}
          </button>
        </TooltipAdapter>
        <IconButtonAdapter
          label={labels.zoomIn}
          icon={<Plus size={14} aria-hidden="true" />}
          disabled={viewport.zoom >= maxZoom - 0.001}
          portalContainer={portalContainer}
          unstyled={unstyled}
          className={cx(!unstyled && 'kumi-free-canvas-dock-btn')}
          onClick={handleZoomIn}
        />
        <IconButtonAdapter
          label={labels.fitView}
          icon={<Maximize2 size={14} aria-hidden="true" />}
          disabled={items.length === 0}
          portalContainer={portalContainer}
          unstyled={unstyled}
          className={cx(!unstyled && 'kumi-free-canvas-dock-btn')}
          onClick={handleFitView}
        />
      </div>
    </div>
  )
}

interface CanvasFrameItemProps {
  readonly frame: CanvasItem
  readonly isSelected: boolean
  readonly isSingleSelected: boolean
  readonly isDragging: boolean
  readonly isTabStop: boolean
  readonly childCount: number
  readonly editingDraft: EditingDraft | null
  readonly readOnly: boolean
  readonly unstyled: boolean
  readonly labels: CanvasLabels
  readonly frameClassName: string | undefined
  readonly resizeHandleClassName: string | undefined
  readonly onItemPointerDown: (event: ReactPointerEvent<HTMLDivElement>, item: CanvasItem) => void
  readonly onStartEditingItem: (item: CanvasItem) => void
  readonly onItemBlur: (event: FocusEvent<HTMLDivElement>, itemId: string) => void
  readonly onItemFocus: (itemId: string) => void
  readonly onItemKeyDown: (event: KeyboardEvent<HTMLDivElement>, item: CanvasItem) => void
  readonly onUpdateEditingDraft: (patch: Partial<Pick<EditingDraft, 'title' | 'content'>>) => void
  readonly onCommitEditingDraft: (draft: EditingDraft | null) => void
  readonly onResizePointerDown: (
    event: ReactPointerEvent<HTMLButtonElement>,
    item: CanvasItem,
    handle: CanvasResizeHandle
  ) => void
}

const CanvasFrameItem = memo(function CanvasFrameItem({
  frame,
  isSelected,
  isSingleSelected,
  isDragging,
  isTabStop,
  childCount,
  editingDraft,
  readOnly,
  unstyled,
  labels,
  frameClassName,
  resizeHandleClassName,
  onItemPointerDown,
  onStartEditingItem,
  onItemBlur,
  onItemFocus,
  onItemKeyDown,
  onUpdateEditingDraft,
  onCommitEditingDraft,
  onResizePointerDown
}: CanvasFrameItemProps): ReactNode {
  const frameElRef = useRef<HTMLDivElement | null>(null)
  const isEditing = editingDraft !== null

  return (
    <div
      ref={frameElRef}
      role="group"
      aria-roledescription="canvas frame"
      aria-label={getItemAriaLabel(frame, labels)}
      aria-selected={isSelected}
      tabIndex={isTabStop ? 0 : -1}
      data-slot="frame"
      data-item-id={frame.id}
      data-kind="frame"
      data-color={frame.color ?? 'stone'}
      data-selected={isSelected ? '' : undefined}
      data-dragging={isDragging ? '' : undefined}
      data-locked={frame.locked ? '' : undefined}
      className={frameClassName}
      style={{
        transform: `translate3d(${frame.x}px, ${frame.y}px, 0)`,
        width: frame.width,
        height: frame.height
      }}
      onPointerDown={(event) => onItemPointerDown(event, frame)}
      onDoubleClick={(event) => {
        event.stopPropagation()
        onStartEditingItem(frame)
      }}
      onFocus={() => onItemFocus(frame.id)}
      onBlur={(event) => onItemBlur(event, frame.id)}
      onKeyDown={(event) => onItemKeyDown(event, frame)}
    >
      <div className={cx(!unstyled && 'kumi-free-canvas-frame-pill')}>
        <Frame size={12} aria-hidden="true" />
        {isEditing ? (
          <input
            type="text"
            aria-label={labels.titlePlaceholder}
            value={editingDraft.title}
            autoFocus
            className={cx(!unstyled && 'kumi-free-canvas-frame-title-input')}
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(event) => onUpdateEditingDraft({ title: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Escape' || event.key === 'Enter') {
                event.preventDefault()
                event.stopPropagation()
                onCommitEditingDraft(editingDraft)
                frameElRef.current?.focus({ preventScroll: true })
              }
            }}
          />
        ) : (
          <span className={cx(!unstyled && 'kumi-free-canvas-frame-title')}>
            {frame.title || labels.untitledFrame}
          </span>
        )}
        {childCount > 0 ? (
          <span className={cx(!unstyled && 'kumi-free-canvas-frame-count')}>{childCount}</span>
        ) : null}
        {frame.locked ? <Lock size={11} aria-hidden="true" /> : null}
      </div>
      {renderItemResizeHandles(
        frame,
        isSingleSelected,
        isEditing,
        readOnly,
        labels,
        resizeHandleClassName,
        onResizePointerDown
      )}
    </div>
  )
})

interface CanvasCardItemProps {
  readonly item: CanvasItem
  readonly isSelected: boolean
  readonly isSingleSelected: boolean
  readonly isDragging: boolean
  readonly isWireTarget: boolean
  readonly isTabStop: boolean
  readonly editingDraft: EditingDraft | null
  readonly readOnly: boolean
  readonly unstyled: boolean
  readonly labels: CanvasLabels
  readonly itemClassName: string | undefined
  readonly stickyClassName: string | undefined
  readonly noteClassName: string | undefined
  readonly imageClassName: string | undefined
  readonly linkClassName: string | undefined
  readonly anchorClassName: string | undefined
  readonly resizeHandleClassName: string | undefined
  readonly renderItem: CanvasProps['renderItem']
  readonly onItemPointerDown: (event: ReactPointerEvent<HTMLDivElement>, item: CanvasItem) => void
  readonly onStartEditingItem: (item: CanvasItem) => void
  readonly onItemBlur: (event: FocusEvent<HTMLDivElement>, itemId: string) => void
  readonly onItemFocus: (itemId: string) => void
  readonly onItemKeyDown: (event: KeyboardEvent<HTMLDivElement>, item: CanvasItem) => void
  readonly onUpdateEditingDraft: (patch: Partial<Pick<EditingDraft, 'title' | 'content'>>) => void
  readonly onCommitEditingDraft: (draft: EditingDraft | null) => void
  readonly onResizePointerDown: (
    event: ReactPointerEvent<HTMLButtonElement>,
    item: CanvasItem,
    handle: CanvasResizeHandle
  ) => void
  readonly onAnchorPointerDown: (
    event: ReactPointerEvent<HTMLButtonElement>,
    item: CanvasItem,
    side: CanvasAnchorSide
  ) => void
}

const CanvasCardItem = memo(function CanvasCardItem({
  item,
  isSelected,
  isSingleSelected,
  isDragging,
  isWireTarget,
  isTabStop,
  editingDraft,
  readOnly,
  unstyled,
  labels,
  itemClassName,
  stickyClassName,
  noteClassName,
  imageClassName,
  linkClassName,
  anchorClassName,
  resizeHandleClassName,
  renderItem,
  onItemPointerDown,
  onStartEditingItem,
  onItemBlur,
  onItemFocus,
  onItemKeyDown,
  onUpdateEditingDraft,
  onCommitEditingDraft,
  onResizePointerDown,
  onAnchorPointerDown
}: CanvasCardItemProps): ReactNode {
  const cardElRef = useRef<HTMLDivElement | null>(null)
  const isEditing = editingDraft !== null

  const finishInlineEdit = (draft: EditingDraft): void => {
    onCommitEditingDraft(draft)
    cardElRef.current?.focus({ preventScroll: true })
  }

  const renderCardBody = (): ReactNode => {
    if (renderItem) {
      const custom = renderItem(item, { selected: isSelected, editing: isEditing })
      if (custom !== undefined && custom !== null) {
        return custom
      }
    }

    if (item.kind === 'sticky') {
      return (
        <div data-slot="sticky" className={stickyClassName}>
          <div className={cx(!unstyled && 'kumi-free-canvas-card-head')}>
            {editingDraft ? (
              <input
                type="text"
                aria-label={labels.titlePlaceholder}
                placeholder={labels.titlePlaceholder}
                value={editingDraft.title}
                autoFocus
                className={cx(!unstyled && 'kumi-free-canvas-inline-title')}
                onPointerDown={(event) => event.stopPropagation()}
                onChange={(event) => onUpdateEditingDraft({ title: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' || event.key === 'Enter') {
                    event.preventDefault()
                    event.stopPropagation()
                    finishInlineEdit(editingDraft)
                  }
                }}
              />
            ) : (
              <span className={cx(!unstyled && 'kumi-free-canvas-sticky-title')}>
                {item.title || labels.untitledSticky}
              </span>
            )}
            {item.locked ? (
              <Lock
                size={12}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-free-canvas-lock-icon')}
              />
            ) : null}
          </div>
          {editingDraft ? (
            <textarea
              aria-label={labels.contentPlaceholder}
              placeholder={labels.contentPlaceholder}
              value={editingDraft.content}
              className={cx(!unstyled && 'kumi-free-canvas-inline-textarea')}
              onPointerDown={(event) => event.stopPropagation()}
              onChange={(event) => onUpdateEditingDraft({ content: event.target.value })}
              onKeyDown={(event) => {
                if (
                  event.key === 'Escape' ||
                  ((event.metaKey || event.ctrlKey) && event.key === 'Enter')
                ) {
                  event.preventDefault()
                  event.stopPropagation()
                  finishInlineEdit(editingDraft)
                }
              }}
            />
          ) : (
            <div className={cx(!unstyled && 'kumi-free-canvas-sticky-body')}>
              {item.content || (
                <span className={cx(!unstyled && 'kumi-free-canvas-placeholder')}>
                  {labels.contentPlaceholder}
                </span>
              )}
            </div>
          )}
        </div>
      )
    }

    if (item.kind === 'note') {
      return (
        <div data-slot="note" className={noteClassName}>
          <div className={cx(!unstyled && 'kumi-free-canvas-note-head')}>
            <FileText
              size={14}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-free-canvas-note-icon')}
            />
            {editingDraft ? (
              <input
                type="text"
                aria-label={labels.titlePlaceholder}
                placeholder={labels.titlePlaceholder}
                value={editingDraft.title}
                autoFocus
                className={cx(!unstyled && 'kumi-free-canvas-inline-title')}
                onPointerDown={(event) => event.stopPropagation()}
                onChange={(event) => onUpdateEditingDraft({ title: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' || event.key === 'Enter') {
                    event.preventDefault()
                    event.stopPropagation()
                    finishInlineEdit(editingDraft)
                  }
                }}
              />
            ) : (
              <span className={cx(!unstyled && 'kumi-free-canvas-note-title')}>
                {item.title || labels.untitledNote}
              </span>
            )}
            {item.locked ? (
              <Lock
                size={12}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-free-canvas-lock-icon')}
              />
            ) : null}
          </div>
          {editingDraft ? (
            <textarea
              aria-label={labels.contentPlaceholder}
              placeholder={labels.contentPlaceholder}
              value={editingDraft.content}
              className={cx(!unstyled && 'kumi-free-canvas-inline-textarea')}
              onPointerDown={(event) => event.stopPropagation()}
              onChange={(event) => onUpdateEditingDraft({ content: event.target.value })}
              onKeyDown={(event) => {
                if (
                  event.key === 'Escape' ||
                  ((event.metaKey || event.ctrlKey) && event.key === 'Enter')
                ) {
                  event.preventDefault()
                  event.stopPropagation()
                  finishInlineEdit(editingDraft)
                }
              }}
            />
          ) : (
            <div className={cx(!unstyled && 'kumi-free-canvas-note-body')}>
              {item.content ? (
                renderStructuredNoteContent(item.content, unstyled)
              ) : (
                <span className={cx(!unstyled && 'kumi-free-canvas-placeholder')}>
                  {labels.contentPlaceholder}
                </span>
              )}
            </div>
          )}
          {item.tags && item.tags.length > 0 ? (
            <div className={cx(!unstyled && 'kumi-free-canvas-tags')}>
              {item.tags.map((tag) => (
                <span key={tag} className={cx(!unstyled && 'kumi-free-canvas-tag')}>
                  #{tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      )
    }

    if (item.kind === 'image') {
      const hasUrl = Boolean(item.imageUrl?.trim())
      const safeImageUrl = sanitizeCanvasUrl(item.imageUrl)
      return (
        <div data-slot="image" className={imageClassName}>
          <div className={cx(!unstyled && 'kumi-free-canvas-image-stage')}>
            {safeImageUrl ? (
              <img
                src={safeImageUrl}
                alt={item.imageAlt ?? item.title ?? labels.untitledImage}
                draggable={false}
                className={cx(!unstyled && 'kumi-free-canvas-image-media')}
              />
            ) : hasUrl ? (
              <div data-unsafe-url="" className={cx(!unstyled && 'kumi-free-canvas-unsafe-box')}>
                <ShieldAlert size={18} aria-hidden="true" />
                <span>{labels.unsafeUrlBlocked}</span>
              </div>
            ) : (
              <div className={cx(!unstyled && 'kumi-free-canvas-image-empty')}>
                <ImageIcon size={22} aria-hidden="true" />
              </div>
            )}
          </div>
          <div className={cx(!unstyled && 'kumi-free-canvas-image-caption')}>
            {editingDraft ? (
              <input
                type="text"
                aria-label={labels.titlePlaceholder}
                placeholder={labels.titlePlaceholder}
                value={editingDraft.title}
                autoFocus
                className={cx(!unstyled && 'kumi-free-canvas-inline-title')}
                onPointerDown={(event) => event.stopPropagation()}
                onChange={(event) => onUpdateEditingDraft({ title: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' || event.key === 'Enter') {
                    event.preventDefault()
                    event.stopPropagation()
                    finishInlineEdit(editingDraft)
                  }
                }}
              />
            ) : (
              <span className={cx(!unstyled && 'kumi-free-canvas-image-title')}>
                {item.title || labels.untitledImage}
              </span>
            )}
            {item.locked ? (
              <Lock
                size={12}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-free-canvas-lock-icon')}
              />
            ) : null}
          </div>
        </div>
      )
    }

    if (item.kind === 'link') {
      const hasHref = Boolean(item.href?.trim())
      const safeHrefUrl = sanitizeCanvasUrl(item.href, { allowDataImage: false })
      const resolvedDomain = item.domain ?? extractSafeDomain(safeHrefUrl)
      return (
        <div data-slot="link" className={linkClassName}>
          <div className={cx(!unstyled && 'kumi-free-canvas-link-top')}>
            <span className={cx(!unstyled && 'kumi-free-canvas-link-badge')}>
              <Globe size={13} aria-hidden="true" />
            </span>
            <span className={cx(!unstyled && 'kumi-free-canvas-link-domain')}>
              {resolvedDomain ||
                (hasHref && !safeHrefUrl ? labels.unsafeUrlBlocked : labels.untitledLink)}
            </span>
            {safeHrefUrl ? (
              <a
                href={safeHrefUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={labels.openLink}
                className={cx(!unstyled && 'kumi-free-canvas-link-open')}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            ) : hasHref ? (
              <span
                data-unsafe-url=""
                className={cx(!unstyled && 'kumi-free-canvas-unsafe-pill')}
                title={labels.unsafeUrlBlocked}
              >
                <ShieldAlert size={12} aria-hidden="true" />
              </span>
            ) : null}
          </div>
          {editingDraft ? (
            <>
              <input
                type="text"
                aria-label={labels.titlePlaceholder}
                placeholder={labels.titlePlaceholder}
                value={editingDraft.title}
                autoFocus
                className={cx(!unstyled && 'kumi-free-canvas-inline-title')}
                onPointerDown={(event) => event.stopPropagation()}
                onChange={(event) => onUpdateEditingDraft({ title: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' || event.key === 'Enter') {
                    event.preventDefault()
                    event.stopPropagation()
                    finishInlineEdit(editingDraft)
                  }
                }}
              />
              <textarea
                aria-label={labels.contentPlaceholder}
                placeholder={labels.contentPlaceholder}
                value={editingDraft.content}
                className={cx(!unstyled && 'kumi-free-canvas-inline-textarea')}
                onPointerDown={(event) => event.stopPropagation()}
                onChange={(event) => onUpdateEditingDraft({ content: event.target.value })}
                onKeyDown={(event) => {
                  if (
                    event.key === 'Escape' ||
                    ((event.metaKey || event.ctrlKey) && event.key === 'Enter')
                  ) {
                    event.preventDefault()
                    event.stopPropagation()
                    finishInlineEdit(editingDraft)
                  }
                }}
              />
            </>
          ) : (
            <>
              <div className={cx(!unstyled && 'kumi-free-canvas-link-title')}>
                {item.title || labels.untitledLink}
              </div>
              {item.content ? (
                <p className={cx(!unstyled && 'kumi-free-canvas-link-desc')}>{item.content}</p>
              ) : null}
            </>
          )}
          {item.tags && item.tags.length > 0 ? (
            <div className={cx(!unstyled && 'kumi-free-canvas-tags')}>
              {item.tags.map((tag) => (
                <span key={tag} className={cx(!unstyled && 'kumi-free-canvas-tag')}>
                  #{tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      )
    }

    // Fallback for kind === 'custom' without a custom renderItem.
    return (
      <div className={cx(!unstyled && 'kumi-free-canvas-note-inner')}>
        <div className={cx(!unstyled && 'kumi-free-canvas-note-head')}>
          <span className={cx(!unstyled && 'kumi-free-canvas-note-title')}>
            {item.title || item.id}
          </span>
        </div>
        {item.content ? (
          <div className={cx(!unstyled && 'kumi-free-canvas-note-body')}>{item.content}</div>
        ) : null}
      </div>
    )
  }

  return (
    <div
      ref={cardElRef}
      role="group"
      aria-roledescription="canvas card"
      aria-label={getItemAriaLabel(item, labels)}
      aria-selected={isSelected}
      tabIndex={isTabStop ? 0 : -1}
      data-slot="item"
      data-item-id={item.id}
      data-kind={item.kind}
      data-color={item.color}
      data-selected={isSelected ? '' : undefined}
      data-editing={isEditing ? '' : undefined}
      data-dragging={isDragging ? '' : undefined}
      data-locked={item.locked ? '' : undefined}
      data-wire-target={isWireTarget ? '' : undefined}
      className={itemClassName}
      style={{
        transform: `translate3d(${item.x}px, ${item.y}px, 0)`,
        width: item.width,
        height: item.height
      }}
      onPointerDown={(event) => onItemPointerDown(event, item)}
      onDoubleClick={(event) => {
        event.stopPropagation()
        onStartEditingItem(item)
      }}
      onFocus={() => onItemFocus(item.id)}
      onBlur={(event) => onItemBlur(event, item.id)}
      onKeyDown={(event) => onItemKeyDown(event, item)}
    >
      {renderCardBody()}

      {/* 4 Subtle Connector Anchor Dots */}
      {!readOnly && !isEditing
        ? CANVAS_ANCHOR_SIDES.map((side) => (
            <button
              key={side}
              type="button"
              data-slot="anchor"
              data-side={side}
              aria-label={labels.connectFrom}
              className={anchorClassName}
              onPointerDown={(event) => onAnchorPointerDown(event, item, side)}
            />
          ))
        : null}

      {/* 8-Direction Resize Handles */}
      {renderItemResizeHandles(
        item,
        isSingleSelected,
        isEditing,
        readOnly,
        labels,
        resizeHandleClassName,
        onResizePointerDown
      )}
    </div>
  )
})

function renderItemResizeHandles(
  item: CanvasItem,
  isSingleSelected: boolean,
  isEditing: boolean,
  readOnly: boolean,
  labels: CanvasLabels,
  resizeHandleClassName: string | undefined,
  onResizePointerDown: (
    event: ReactPointerEvent<HTMLButtonElement>,
    item: CanvasItem,
    handle: CanvasResizeHandle
  ) => void
): ReactNode {
  if (readOnly || item.locked || !isSingleSelected || isEditing) {
    return null
  }
  return CANVAS_RESIZE_HANDLES.map((handle) => (
    <button
      key={handle}
      type="button"
      data-slot="resizeHandle"
      data-handle={handle}
      aria-label={labels.resizeHandle(handle)}
      className={resizeHandleClassName}
      onPointerDown={(event) => onResizePointerDown(event, item, handle)}
    />
  ))
}

function getDefaultItemTitle(kind: CanvasItem['kind'], labels: CanvasLabels): string {
  switch (kind) {
    case 'frame':
      return labels.untitledFrame
    case 'sticky':
      return labels.untitledSticky
    case 'note':
      return labels.untitledNote
    case 'image':
      return labels.untitledImage
    case 'link':
      return labels.untitledLink
    default:
      return labels.untitledNote
  }
}

function getItemAriaLabel(item: CanvasItem, labels: CanvasLabels): string {
  const title = item.title?.trim()
  if (title) return title
  return item.kind === 'custom' ? item.id : getDefaultItemTitle(item.kind, labels)
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return false
}

function renderStructuredNoteContent(content: string, unstyled: boolean): ReactNode {
  const lines = content.split('\n')
  return lines.map((line, index) => {
    const trimmed = line.trim()
    if (trimmed.length === 0) {
      return <div key={index} className={cx(!unstyled && 'kumi-free-canvas-note-spacer')} />
    }
    if (/^#{1,3}\s+/.test(trimmed)) {
      const text = trimmed.replace(/^#{1,3}\s+/, '')
      return (
        <div key={index} className={cx(!unstyled && 'kumi-free-canvas-note-heading')}>
          {renderInlineFormatting(text, unstyled)}
        </div>
      )
    }
    const checkMatch = trimmed.match(/^-\s*\[([ xX])\]\s+(.*)$/)
    if (checkMatch) {
      const checked = checkMatch[1]?.toLowerCase() === 'x'
      const body = checkMatch[2] ?? ''
      return (
        <div
          key={index}
          data-checked={checked ? '' : undefined}
          className={cx(!unstyled && 'kumi-free-canvas-note-check')}
        >
          <span className={cx(!unstyled && 'kumi-free-canvas-note-check-box')} aria-hidden="true">
            {checked ? <Check size={9} strokeWidth={2.75} /> : null}
          </span>
          <span>{renderInlineFormatting(body, unstyled)}</span>
        </div>
      )
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      const text = trimmed.replace(/^[-*•]\s+/, '')
      return (
        <div key={index} className={cx(!unstyled && 'kumi-free-canvas-note-bullet')}>
          <span className={cx(!unstyled && 'kumi-free-canvas-note-dot')} aria-hidden="true" />
          <span>{renderInlineFormatting(text, unstyled)}</span>
        </div>
      )
    }
    return (
      <p key={index} className={cx(!unstyled && 'kumi-free-canvas-note-line')}>
        {renderInlineFormatting(trimmed, unstyled)}
      </p>
    )
  })
}

const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|`[^`]+`)/g

function renderInlineFormatting(text: string, unstyled: boolean): ReactNode {
  const parts = text.split(INLINE_TOKEN_RE)
  if (parts.length === 1) return text
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className={cx(!unstyled && 'kumi-free-canvas-inline-code')}>
          {part.slice(1, -1)}
        </code>
      )
    }
    return part
  })
}
