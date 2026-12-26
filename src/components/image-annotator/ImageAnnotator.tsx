'use client'
// Studio-grade zero-dependency visual Image & Screenshot Annotator with normalized [0..1] vector shapes, numbered pins, inline comment popovers, zoom, undo/redo, and optional sidebar (L2 viewers).
import {
  ArrowUpRight,
  Check,
  Download,
  Eraser,
  Eye,
  MapPin,
  MessageSquare,
  MousePointer2,
  PanelRight,
  Pencil,
  Redo2,
  RotateCcw,
  Square,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SyntheticEvent,
  type WheelEvent as ReactWheelEvent
} from 'react'
import { IconButtonAdapter, PopoverAdapter, TooltipAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, mergeRefs } from '../../utils/index.js'
import { AnnotationSidebar } from './AnnotationSidebar.js'
import { CommentPopoverContent } from './CommentPopoverContent.js'
import {
  buildArrowGeometry,
  buildFreehandPath,
  clientPointToNormalized,
  createAnnotationHistory,
  createAnnotationId,
  getAnnotationAnchorPoint,
  getNextPinIndex,
  getPinDisplayNumber,
  MIN_ARROW_LENGTH,
  MIN_FREEHAND_POINT_DELTA,
  MIN_FREEHAND_POINTS,
  MIN_RECT_SIZE,
  normalizeRect,
  pushAnnotationHistory,
  redoAnnotationHistory,
  SVG_VIEWBOX_SIZE,
  toViewBoxCoord,
  translateAnnotation,
  undoAnnotationHistory,
  type AnnotationHistoryState
} from './geometry.js'
import {
  DEFAULT_ANNOTATION_COLORS,
  DEFAULT_COLOR_NAMES,
  DEFAULT_IMAGE_ANNOTATOR_LABELS,
  DEFAULT_STROKE_WIDTHS,
  type AnnotationTool,
  type ArrowAnnotation,
  type FreehandAnnotation,
  type ImageAnnotation,
  type ImageAnnotatorLabels,
  type ImageAnnotatorProps,
  type NormalizedPoint,
  type PinAnnotation,
  type RectAnnotation
} from './types.js'

const MIN_ZOOM = 0.5
const MAX_ZOOM = 3
const ZOOM_STEP = 0.25
const DRAG_ACTIVATION_THRESHOLD = 0.004
const EMPTY_ANNOTATIONS: readonly ImageAnnotation[] = []

type DrawingDraft =
  | {
      readonly type: 'rect'
      readonly pointerId: number
      readonly start: NormalizedPoint
      readonly current: NormalizedPoint
    }
  | {
      readonly type: 'arrow'
      readonly pointerId: number
      readonly start: NormalizedPoint
      readonly current: NormalizedPoint
    }
  | {
      readonly type: 'freehand'
      readonly pointerId: number
      readonly points: readonly NormalizedPoint[]
    }

interface DragState {
  readonly id: string
  readonly pointerId: number
  readonly origin: NormalizedPoint
  readonly initial: ImageAnnotation
  readonly current: ImageAnnotation
  readonly moved: boolean
}

interface ImageSize {
  readonly width: number
  readonly height: number
}

export function ImageAnnotator(props: ImageAnnotatorProps): ReactNode {
  const {
    src,
    alt = '',
    annotations: controlledAnnotations,
    defaultAnnotations = EMPTY_ANNOTATIONS,
    onAnnotationsChange,
    tool: controlledTool,
    defaultTool = 'select',
    onToolChange,
    color: controlledColor,
    defaultColor,
    onColorChange,
    colors: colorsProp,
    strokeWidth: controlledStrokeWidth,
    defaultStrokeWidth = 3,
    onStrokeWidthChange,
    selectedId: controlledSelectedId,
    defaultSelectedId = null,
    onSelectedIdChange,
    showToolbar = true,
    showSidebar = false,
    readOnly = false,
    zoomable = true,
    onExport,
    toolbarEnd,
    density: densityProp,
    labels: labelOverrides,
    unstyled = false,
    classNames,
    className,
    onKeyDown: userOnKeyDown,
    ref,
    ...rest
  } = props

  const kumi = useKumi()
  const density = densityProp ?? kumi.density
  const explicitDir = rest.dir === 'rtl' || rest.dir === 'ltr' ? rest.dir : undefined
  const stampedDir = explicitDir ?? (kumi.dir === 'rtl' ? 'rtl' : undefined)

  const labels = useMemo<ImageAnnotatorLabels>(
    () => ({
      ...DEFAULT_IMAGE_ANNOTATOR_LABELS,
      ...labelOverrides
    }),
    [labelOverrides]
  )

  const palette = useMemo(
    () => (colorsProp && colorsProp.length > 0 ? colorsProp : DEFAULT_ANNOTATION_COLORS),
    [colorsProp]
  )

  const initialColor = defaultColor ?? palette[0] ?? DEFAULT_ANNOTATION_COLORS[0] ?? '#e11d48'

  const isAnnotationsControlled = controlledAnnotations !== undefined
  const [history, setHistory] = useState<AnnotationHistoryState>(() =>
    createAnnotationHistory(controlledAnnotations ?? defaultAnnotations)
  )
  const lastEmittedAnnotationsRef = useRef<readonly ImageAnnotation[] | null>(null)
  const annotations = isAnnotationsControlled ? controlledAnnotations : history.present

  useEffect(() => {
    if (!isAnnotationsControlled) return
    if (controlledAnnotations === lastEmittedAnnotationsRef.current) return
    setHistory((prev) =>
      prev.present === controlledAnnotations ? prev : createAnnotationHistory(controlledAnnotations)
    )
  }, [controlledAnnotations, isAnnotationsControlled])

  const [uncontrolledTool, setUncontrolledTool] = useState<AnnotationTool>(defaultTool)
  const activeTool: AnnotationTool = readOnly ? 'select' : (controlledTool ?? uncontrolledTool)

  const [uncontrolledColor, setUncontrolledColor] = useState<string>(initialColor)
  const activeColor = controlledColor ?? uncontrolledColor

  const [uncontrolledStrokeWidth, setUncontrolledStrokeWidth] = useState<number>(defaultStrokeWidth)
  const activeStrokeWidth = controlledStrokeWidth ?? uncontrolledStrokeWidth

  const [uncontrolledSelectedId, setUncontrolledSelectedId] = useState<string | null>(
    defaultSelectedId
  )
  const selectedId =
    controlledSelectedId !== undefined ? controlledSelectedId : uncontrolledSelectedId

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(showSidebar)
  useEffect(() => {
    setSidebarOpen(showSidebar)
  }, [showSidebar])

  const [zoom, setZoom] = useState<number>(1)
  const effectiveZoom = zoomable ? zoom : 1
  const zoomPercent = Math.round(effectiveZoom * 100)

  const [commentOpenId, setCommentOpenId] = useState<string | null>(null)
  const [autoFocusCommentId, setAutoFocusCommentId] = useState<string | null>(null)
  const [draft, setDraft] = useState<DrawingDraft | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [aspectRatio, setAspectRatio] = useState<number>(1)
  const [baseImageSize, setBaseImageSize] = useState<ImageSize>({ width: 0, height: 0 })

  const rootRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  const commentTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const suppressNextClickRef = useRef<boolean>(false)
  const mergedRootRef = useMemo(() => mergeRefs<HTMLDivElement>(rootRef, ref), [ref])

  const commitSelectedId = useCallback(
    (nextId: string | null) => {
      if (controlledSelectedId === undefined) {
        setUncontrolledSelectedId(nextId)
      }
      onSelectedIdChange?.(nextId)
    },
    [controlledSelectedId, onSelectedIdChange]
  )

  const commitTool = useCallback(
    (nextTool: AnnotationTool) => {
      if (readOnly) return
      if (controlledTool === undefined) {
        setUncontrolledTool(nextTool)
      }
      onToolChange?.(nextTool)
      if (nextTool !== 'select') {
        setCommentOpenId(null)
        setAutoFocusCommentId(null)
      }
    },
    [controlledTool, onToolChange, readOnly]
  )

  const commitColor = useCallback(
    (nextColor: string) => {
      if (readOnly) return
      if (controlledColor === undefined) {
        setUncontrolledColor(nextColor)
      }
      onColorChange?.(nextColor)
    },
    [controlledColor, onColorChange, readOnly]
  )

  const commitStrokeWidth = useCallback(
    (nextWidth: number) => {
      if (readOnly) return
      if (controlledStrokeWidth === undefined) {
        setUncontrolledStrokeWidth(nextWidth)
      }
      onStrokeWidthChange?.(nextWidth)
    },
    [controlledStrokeWidth, onStrokeWidthChange, readOnly]
  )

  const commitAnnotations = useCallback(
    (next: readonly ImageAnnotation[]) => {
      lastEmittedAnnotationsRef.current = next
      setHistory((prev) => pushAnnotationHistory({ ...prev, present: annotations }, next))
      onAnnotationsChange?.(next)
    },
    [annotations, onAnnotationsChange]
  )

  const canUndo = !readOnly && history.past.length > 0
  const canRedo = !readOnly && history.future.length > 0

  const handleUndo = useCallback(() => {
    if (readOnly || history.past.length === 0) return
    const nextHistory = undoAnnotationHistory({ ...history, present: annotations })
    lastEmittedAnnotationsRef.current = nextHistory.present
    setHistory(nextHistory)
    onAnnotationsChange?.(nextHistory.present)
    if (selectedId && !nextHistory.present.some((item) => item.id === selectedId)) {
      commitSelectedId(null)
      setCommentOpenId(null)
    }
  }, [annotations, commitSelectedId, history, onAnnotationsChange, readOnly, selectedId])

  const handleRedo = useCallback(() => {
    if (readOnly || history.future.length === 0) return
    const nextHistory = redoAnnotationHistory({ ...history, present: annotations })
    lastEmittedAnnotationsRef.current = nextHistory.present
    setHistory(nextHistory)
    onAnnotationsChange?.(nextHistory.present)
    if (selectedId && !nextHistory.present.some((item) => item.id === selectedId)) {
      commitSelectedId(null)
      setCommentOpenId(null)
    }
  }, [annotations, commitSelectedId, history, onAnnotationsChange, readOnly, selectedId])

  const handleDeleteById = useCallback(
    (id: string) => {
      if (readOnly) return
      const next = annotations.filter((item) => item.id !== id)
      if (next.length === annotations.length) return
      commitAnnotations(next)
      if (selectedId === id) {
        commitSelectedId(null)
      }
      if (commentOpenId === id) {
        setCommentOpenId(null)
        setAutoFocusCommentId(null)
      }
    },
    [annotations, commentOpenId, commitAnnotations, commitSelectedId, readOnly, selectedId]
  )

  const handleDeleteSelected = useCallback(() => {
    if (selectedId) {
      handleDeleteById(selectedId)
    }
  }, [handleDeleteById, selectedId])

  const handleClearAll = useCallback(() => {
    if (readOnly || annotations.length === 0) return
    commitAnnotations([])
    commitSelectedId(null)
    setCommentOpenId(null)
    setAutoFocusCommentId(null)
  }, [annotations.length, commitAnnotations, commitSelectedId, readOnly])

  const handleSaveComment = useCallback(
    (id: string, comment: string) => {
      if (readOnly) return
      const target = annotations.find((item) => item.id === id)
      if (!target) return
      const normalizedComment = comment.length > 0 ? comment : undefined
      if (target.comment === normalizedComment) return
      const next = annotations.map((item) =>
        item.id === id ? { ...item, comment: normalizedComment } : item
      )
      commitAnnotations(next)
    },
    [annotations, commitAnnotations, readOnly]
  )

  const handleTogglePinResolved = useCallback(
    (id: string) => {
      if (readOnly) return
      const next = annotations.map((item) =>
        item.id === id && item.type === 'pin' ? { ...item, resolved: !item.resolved } : item
      )
      commitAnnotations(next)
    },
    [annotations, commitAnnotations, readOnly]
  )

  const handleZoomIn = useCallback(() => {
    if (!zoomable) return
    setZoom((prev) => roundZoom(clamp(prev + ZOOM_STEP, MIN_ZOOM, MAX_ZOOM)))
  }, [zoomable])

  const handleZoomOut = useCallback(() => {
    if (!zoomable) return
    setZoom((prev) => roundZoom(clamp(prev - ZOOM_STEP, MIN_ZOOM, MAX_ZOOM)))
  }, [zoomable])

  const handleZoomReset = useCallback(() => {
    if (!zoomable) return
    setZoom(1)
  }, [zoomable])

  const handleStageWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>) => {
      if (!zoomable || (!event.ctrlKey && !event.metaKey)) return
      event.preventDefault()
      const direction = event.deltaY < 0 ? 1 : -1
      setZoom((prev) => roundZoom(clamp(prev + direction * 0.15, MIN_ZOOM, MAX_ZOOM)))
    },
    [zoomable]
  )

  const handleImageLoad = useCallback((event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setAspectRatio(img.naturalWidth / img.naturalHeight)
    }
    if (img.clientWidth > 0 && img.clientHeight > 0) {
      setBaseImageSize({ width: img.clientWidth, height: img.clientHeight })
    }
  }, [])

  useEffect(() => {
    const img = imageRef.current
    if (!img || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (img.clientWidth > 0 && img.clientHeight > 0) {
        setBaseImageSize({ width: img.clientWidth, height: img.clientHeight })
      }
    })
    observer.observe(img)
    return () => observer.disconnect()
  }, [src])

  const getNormalizedPointer = useCallback(
    (clientX: number, clientY: number): NormalizedPoint | null => {
      const frame = frameRef.current
      if (!frame) return null
      return clientPointToNormalized(clientX, clientY, frame.getBoundingClientRect())
    },
    []
  )

  const beginDragAnnotation = useCallback(
    (annotation: ImageAnnotation, event: ReactPointerEvent<Element>) => {
      if (readOnly || activeTool !== 'select') return
      if (typeof event.button === 'number' && event.button !== 0) return
      const point = getNormalizedPointer(event.clientX, event.clientY)
      if (!point) return
      event.stopPropagation()
      const pointerId = normalizePointerId(event.pointerId)
      safeSetPointerCapture(frameRef.current, pointerId)
      commitSelectedId(annotation.id)
      setDrag({
        id: annotation.id,
        pointerId,
        origin: point,
        initial: annotation,
        current: annotation,
        moved: false
      })
    },
    [activeTool, commitSelectedId, getNormalizedPointer, readOnly]
  )

  const handleFramePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (typeof event.button === 'number' && event.button !== 0) return
      if (isInteractiveSubtarget(event.target)) return
      if (readOnly) return

      if (activeTool === 'select' || activeTool === 'pin') {
        return
      }

      const point = getNormalizedPointer(event.clientX, event.clientY)
      if (!point) return

      const pointerId = normalizePointerId(event.pointerId)
      safeSetPointerCapture(event.currentTarget, pointerId)
      setCommentOpenId(null)
      setAutoFocusCommentId(null)

      if (activeTool === 'rect') {
        setDraft({ type: 'rect', pointerId, start: point, current: point })
      } else if (activeTool === 'arrow') {
        setDraft({ type: 'arrow', pointerId, start: point, current: point })
      } else if (activeTool === 'freehand') {
        setDraft({ type: 'freehand', pointerId, points: [point] })
      }
    },
    [activeTool, getNormalizedPointer, readOnly]
  )

  const handleFramePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const pointerId = normalizePointerId(event.pointerId)

      if (drag && drag.pointerId === pointerId) {
        const point = getNormalizedPointer(event.clientX, event.clientY)
        if (!point) return
        const dx = point.x - drag.origin.x
        const dy = point.y - drag.origin.y
        const moved = drag.moved || Math.hypot(dx, dy) >= DRAG_ACTIVATION_THRESHOLD
        if (!moved) return
        const nextAnnotation = translateAnnotation(drag.initial, dx, dy)
        setDrag((prev) => (prev ? { ...prev, current: nextAnnotation, moved: true } : null))
        return
      }

      if (!draft || draft.pointerId !== pointerId) return
      const point = getNormalizedPointer(event.clientX, event.clientY)
      if (!point) return

      if (draft.type === 'rect' || draft.type === 'arrow') {
        setDraft({ ...draft, current: point })
      } else {
        const last = draft.points[draft.points.length - 1]
        if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= MIN_FREEHAND_POINT_DELTA) {
          setDraft({ ...draft, points: [...draft.points, point] })
        }
      }
    },
    [drag, draft, getNormalizedPointer]
  )

  const finishPointerInteraction = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
      const pointerId = normalizePointerId(event.pointerId)
      safeReleasePointerCapture(event.currentTarget, pointerId)

      if (drag && drag.pointerId === pointerId) {
        if (!cancelled && drag.moved) {
          suppressNextClickRef.current = true
          const next = annotations.map((item) => (item.id === drag.id ? drag.current : item))
          commitAnnotations(next)
        }
        setDrag(null)
        return
      }

      if (!draft || draft.pointerId !== pointerId) return
      setDraft(null)
      if (cancelled || readOnly) return

      const endPoint = getNormalizedPointer(event.clientX, event.clientY)

      if (draft.type === 'rect') {
        const finalEnd = endPoint ?? draft.current
        const bounds = normalizeRect(draft.start, finalEnd)
        if (bounds.width >= MIN_RECT_SIZE && bounds.height >= MIN_RECT_SIZE) {
          const rectAnnotation: RectAnnotation = {
            id: createAnnotationId('rect', annotations),
            type: 'rect',
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height,
            color: activeColor,
            strokeWidth: activeStrokeWidth
          }
          commitAnnotations([...annotations, rectAnnotation])
          commitSelectedId(rectAnnotation.id)
        }
        return
      }

      if (draft.type === 'arrow') {
        const finalEnd = endPoint ?? draft.current
        const length = Math.hypot(finalEnd.x - draft.start.x, finalEnd.y - draft.start.y)
        if (length >= MIN_ARROW_LENGTH) {
          const arrowAnnotation: ArrowAnnotation = {
            id: createAnnotationId('arrow', annotations),
            type: 'arrow',
            x1: draft.start.x,
            y1: draft.start.y,
            x2: finalEnd.x,
            y2: finalEnd.y,
            color: activeColor,
            strokeWidth: activeStrokeWidth
          }
          commitAnnotations([...annotations, arrowAnnotation])
          commitSelectedId(arrowAnnotation.id)
        }
        return
      }

      const finalPoints =
        endPoint &&
        (draft.points.length === 0 ||
          Math.hypot(
            endPoint.x - (draft.points[draft.points.length - 1]?.x ?? 0),
            endPoint.y - (draft.points[draft.points.length - 1]?.y ?? 0)
          ) >= MIN_FREEHAND_POINT_DELTA)
          ? [...draft.points, endPoint]
          : draft.points

      if (finalPoints.length >= MIN_FREEHAND_POINTS) {
        const freehandAnnotation: FreehandAnnotation = {
          id: createAnnotationId('freehand', annotations),
          type: 'freehand',
          points: finalPoints,
          color: activeColor,
          strokeWidth: activeStrokeWidth
        }
        commitAnnotations([...annotations, freehandAnnotation])
        commitSelectedId(freehandAnnotation.id)
      }
    },
    [
      activeColor,
      activeStrokeWidth,
      annotations,
      commitAnnotations,
      commitSelectedId,
      drag,
      draft,
      getNormalizedPointer,
      readOnly
    ]
  )

  const handleFrameClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false
        return
      }
      if (isInteractiveSubtarget(event.target)) return

      if (activeTool === 'pin' && !readOnly) {
        const point = getNormalizedPointer(event.clientX, event.clientY)
        if (!point) return
        const newPin: PinAnnotation = {
          id: createAnnotationId('pin', annotations),
          type: 'pin',
          x: point.x,
          y: point.y,
          index: getNextPinIndex(annotations),
          color: activeColor,
          resolved: false
        }
        commitAnnotations([...annotations, newPin])
        commitSelectedId(newPin.id)
        setAutoFocusCommentId(newPin.id)
        setCommentOpenId(newPin.id)
        return
      }

      if (activeTool === 'select' || readOnly) {
        commitSelectedId(null)
        setCommentOpenId(null)
        setAutoFocusCommentId(null)
      }
    },
    [
      activeColor,
      activeTool,
      annotations,
      commitAnnotations,
      commitSelectedId,
      getNormalizedPointer,
      readOnly
    ]
  )

  const handleShapeClick = useCallback(
    (annotation: ImageAnnotation, event: ReactMouseEvent<Element>) => {
      if (activeTool !== 'select' && !readOnly) return
      event.stopPropagation()
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false
        return
      }
      commitSelectedId(annotation.id)
      setAutoFocusCommentId(null)
      setCommentOpenId(annotation.id)
    },
    [activeTool, commitSelectedId, readOnly]
  )

  const handlePopoverOpenChange = useCallback(
    (id: string, nextOpen: boolean) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false
        return
      }
      if (nextOpen) {
        commitSelectedId(id)
        setCommentOpenId(id)
      } else {
        setCommentOpenId((current) => (current === id ? null : current))
        setAutoFocusCommentId((current) => (current === id ? null : current))
      }
    },
    [commitSelectedId]
  )

  const handleRootKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      userOnKeyDown?.(event)
      if (event.defaultPrevented) return
      if (isEditableTarget(event.target)) return

      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()

      if (mod && key === 'z') {
        if (readOnly) return
        event.preventDefault()
        if (event.shiftKey) {
          handleRedo()
        } else {
          handleUndo()
        }
        return
      }

      if (mod && key === 'y') {
        if (readOnly) return
        event.preventDefault()
        handleRedo()
        return
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (!readOnly && selectedId) {
          event.preventDefault()
          handleDeleteSelected()
        }
        return
      }

      if (event.key === 'Escape') {
        if (draft) {
          setDraft(null)
          return
        }
        if (commentOpenId) {
          setCommentOpenId(null)
          setAutoFocusCommentId(null)
          return
        }
        if (selectedId) {
          commitSelectedId(null)
        }
        return
      }

      if (!mod && !event.altKey) {
        if (!readOnly) {
          if (key === 'v') {
            commitTool('select')
            return
          }
          if (key === 'r') {
            commitTool('rect')
            return
          }
          if (key === 'a') {
            commitTool('arrow')
            return
          }
          if (key === 'p') {
            commitTool('pin')
            return
          }
          if (key === 'd') {
            commitTool('freehand')
            return
          }
        }
        if (zoomable) {
          if (event.key === '+' || event.key === '=') {
            event.preventDefault()
            handleZoomIn()
          } else if (event.key === '-') {
            event.preventDefault()
            handleZoomOut()
          } else if (event.key === '0') {
            event.preventDefault()
            handleZoomReset()
          }
        }
      }
    },
    [
      commentOpenId,
      commitSelectedId,
      commitTool,
      draft,
      handleDeleteSelected,
      handleRedo,
      handleUndo,
      handleZoomIn,
      handleZoomOut,
      handleZoomReset,
      readOnly,
      selectedId,
      userOnKeyDown,
      zoomable
    ]
  )

  const displayAnnotations = useMemo(() => {
    if (!drag || !drag.moved) return annotations
    return annotations.map((item) => (item.id === drag.id ? drag.current : item))
  }, [annotations, drag])

  const vectorAnnotations = useMemo(
    () => displayAnnotations.filter((item) => item.type !== 'pin'),
    [displayAnnotations]
  )

  const pinAnnotations = useMemo(
    () => displayAnnotations.filter((item): item is PinAnnotation => item.type === 'pin'),
    [displayAnnotations]
  )

  const anchoredShapes = useMemo(
    () =>
      vectorAnnotations.filter(
        (item) =>
          item.id === selectedId ||
          item.id === commentOpenId ||
          Boolean(item.comment && item.comment.trim().length > 0)
      ),
    [commentOpenId, selectedId, vectorAnnotations]
  )

  const zoomSizerStyle = useMemo<CSSProperties | undefined>(() => {
    if (effectiveZoom <= 1 || baseImageSize.width <= 0 || baseImageSize.height <= 0) {
      return undefined
    }
    return {
      width: `${Math.round(baseImageSize.width * effectiveZoom)}px`,
      height: `${Math.round(baseImageSize.height * effectiveZoom)}px`
    }
  }, [baseImageSize.height, baseImageSize.width, effectiveZoom])

  const frameStyle = useMemo<CSSProperties | undefined>(() => {
    if (effectiveZoom === 1) return undefined
    const hasSizer = effectiveZoom > 1 && baseImageSize.width > 0 && baseImageSize.height > 0
    return {
      transform: `scale(${effectiveZoom})`,
      transformOrigin: hasSizer ? 'top left' : 'center center'
    }
  }, [baseImageSize.height, baseImageSize.width, effectiveZoom])

  const toolItems: readonly {
    readonly id: AnnotationTool
    readonly label: string
    readonly icon: ReactNode
  }[] = [
    { id: 'select', label: labels.selectTool, icon: <MousePointer2 size={14} /> },
    { id: 'rect', label: labels.rectTool, icon: <Square size={14} /> },
    { id: 'arrow', label: labels.arrowTool, icon: <ArrowUpRight size={15} /> },
    { id: 'pin', label: labels.pinTool, icon: <MapPin size={14} /> },
    { id: 'freehand', label: labels.freehandTool, icon: <Pencil size={14} /> }
  ]

  return (
    <div
      {...rest}
      ref={mergedRootRef}
      role="region"
      aria-label={rest['aria-label'] ?? labels.annotatorLabel}
      tabIndex={rest.tabIndex ?? 0}
      dir={stampedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density}
      data-tool={activeTool}
      data-readonly={readOnly ? '' : undefined}
      data-zoom={zoomPercent}
      className={cx(!unstyled && 'kumi-image-annotator', classNames?.root, className) || undefined}
      onKeyDown={handleRootKeyDown}
    >
      {showToolbar ? (
        <div
          role="toolbar"
          aria-label={labels.toolbarLabel}
          className={
            cx(!unstyled && 'kumi-image-annotator-toolbar', classNames?.toolbar) || undefined
          }
        >
          <div className={cx(!unstyled && 'kumi-image-annotator-toolbar-start') || undefined}>
            {readOnly ? (
              <span className={cx(!unstyled && 'kumi-image-annotator-readonly-badge') || undefined}>
                <Eye size={13} aria-hidden="true" />
                <span>{labels.readOnlyBadge}</span>
              </span>
            ) : (
              <>
                <div
                  role="group"
                  aria-label={labels.toolsGroupLabel}
                  className={cx(!unstyled && 'kumi-image-annotator-tools') || undefined}
                >
                  {toolItems.map((item) => {
                    const isActive = activeTool === item.id
                    return (
                      <TooltipAdapter key={item.id} label={item.label} unstyled={unstyled}>
                        <button
                          type="button"
                          aria-label={item.label}
                          aria-pressed={isActive}
                          data-active={isActive ? '' : undefined}
                          className={cx(!unstyled && 'kumi-image-annotator-tool-btn') || undefined}
                          onClick={() => commitTool(item.id)}
                        >
                          {item.icon}
                        </button>
                      </TooltipAdapter>
                    )
                  })}
                </div>

                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-image-annotator-divider') || undefined}
                />

                <div
                  role="group"
                  aria-label={labels.colorsGroupLabel}
                  className={cx(!unstyled && 'kumi-image-annotator-colors') || undefined}
                >
                  {palette.map((swatch) => {
                    const isSelected = activeColor.toLowerCase() === swatch.toLowerCase()
                    const swatchName = DEFAULT_COLOR_NAMES[swatch.toLowerCase()] ?? swatch
                    const swatchLabel = labels.colorOption(swatchName)
                    return (
                      <TooltipAdapter key={swatch} label={swatchLabel} unstyled={unstyled}>
                        <button
                          type="button"
                          aria-label={swatchLabel}
                          aria-pressed={isSelected}
                          data-active={isSelected ? '' : undefined}
                          className={
                            cx(!unstyled && 'kumi-image-annotator-swatch-btn') || undefined
                          }
                          onClick={() => commitColor(swatch)}
                        >
                          <span
                            aria-hidden="true"
                            className={
                              cx(!unstyled && 'kumi-image-annotator-swatch-dot') || undefined
                            }
                            style={{ backgroundColor: swatch }}
                          />
                        </button>
                      </TooltipAdapter>
                    )
                  })}
                </div>

                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-image-annotator-divider') || undefined}
                />

                <div
                  role="group"
                  aria-label={labels.strokeWidthGroupLabel}
                  className={cx(!unstyled && 'kumi-image-annotator-strokes') || undefined}
                >
                  {DEFAULT_STROKE_WIDTHS.map((width) => {
                    const isSelected = activeStrokeWidth === width
                    const widthLabel = labels.strokeWidthOption(width)
                    const dotSize = width === 2 ? 4 : width === 3 ? 6 : 9
                    return (
                      <TooltipAdapter key={width} label={widthLabel} unstyled={unstyled}>
                        <button
                          type="button"
                          aria-label={widthLabel}
                          aria-pressed={isSelected}
                          data-active={isSelected ? '' : undefined}
                          className={
                            cx(!unstyled && 'kumi-image-annotator-stroke-btn') || undefined
                          }
                          onClick={() => commitStrokeWidth(width)}
                        >
                          <span
                            aria-hidden="true"
                            className={
                              cx(!unstyled && 'kumi-image-annotator-stroke-dot') || undefined
                            }
                            style={{
                              width: `${dotSize}px`,
                              height: `${dotSize}px`,
                              backgroundColor: isSelected ? activeColor : undefined
                            }}
                          />
                        </button>
                      </TooltipAdapter>
                    )
                  })}
                </div>

                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-image-annotator-divider') || undefined}
                />

                <div className={cx(!unstyled && 'kumi-image-annotator-history-group') || undefined}>
                  <IconButtonAdapter
                    label={labels.undo}
                    icon={<Undo2 size={14} />}
                    disabled={!canUndo}
                    unstyled={unstyled}
                    onClick={handleUndo}
                  />
                  <IconButtonAdapter
                    label={labels.redo}
                    icon={<Redo2 size={14} />}
                    disabled={!canRedo}
                    unstyled={unstyled}
                    onClick={handleRedo}
                  />
                  <IconButtonAdapter
                    label={labels.deleteSelected}
                    icon={<Trash2 size={14} />}
                    disabled={!selectedId}
                    unstyled={unstyled}
                    onClick={handleDeleteSelected}
                  />
                  <IconButtonAdapter
                    label={labels.clearAll}
                    icon={<Eraser size={14} />}
                    disabled={annotations.length === 0}
                    unstyled={unstyled}
                    onClick={handleClearAll}
                  />
                </div>
              </>
            )}
          </div>

          <div className={cx(!unstyled && 'kumi-image-annotator-toolbar-end') || undefined}>
            {zoomable ? (
              <div
                className={
                  cx(!unstyled && 'kumi-image-annotator-zoom-bar', classNames?.zoomBar) || undefined
                }
              >
                <IconButtonAdapter
                  label={labels.zoomOut}
                  icon={<ZoomOut size={14} />}
                  disabled={effectiveZoom <= MIN_ZOOM}
                  unstyled={unstyled}
                  onClick={handleZoomOut}
                />
                <TooltipAdapter label={labels.zoomReset} unstyled={unstyled}>
                  <button
                    type="button"
                    className={cx(!unstyled && 'kumi-image-annotator-zoom-readout') || undefined}
                    onClick={handleZoomReset}
                  >
                    {labels.zoomLevel(zoomPercent)}
                  </button>
                </TooltipAdapter>
                <IconButtonAdapter
                  label={labels.zoomIn}
                  icon={<ZoomIn size={14} />}
                  disabled={effectiveZoom >= MAX_ZOOM}
                  unstyled={unstyled}
                  onClick={handleZoomIn}
                />
                <IconButtonAdapter
                  label={labels.zoomReset}
                  icon={<RotateCcw size={13} />}
                  disabled={effectiveZoom === 1}
                  unstyled={unstyled}
                  onClick={handleZoomReset}
                />
              </div>
            ) : null}

            <IconButtonAdapter
              label={labels.toggleSidebar}
              icon={<PanelRight size={14} />}
              active={sidebarOpen}
              aria-pressed={sidebarOpen}
              unstyled={unstyled}
              onClick={() => setSidebarOpen((prev) => !prev)}
            />

            {onExport ? (
              <button
                type="button"
                className={cx(!unstyled && 'kumi-image-annotator-export-btn') || undefined}
                onClick={() => onExport(annotations)}
              >
                <Download size={13} aria-hidden="true" />
                <span>{labels.exportAction}</span>
              </button>
            ) : null}

            {toolbarEnd}
          </div>
        </div>
      ) : null}

      <div className={cx(!unstyled && 'kumi-image-annotator-workspace') || undefined}>
        <div
          className={cx(!unstyled && 'kumi-image-annotator-stage', classNames?.stage) || undefined}
          onWheel={handleStageWheel}
        >
          <div className={cx(!unstyled && 'kumi-image-annotator-stage-inner') || undefined}>
            <div
              className={cx(!unstyled && 'kumi-image-annotator-zoom-sizer') || undefined}
              style={zoomSizerStyle}
            >
              <div
                ref={frameRef}
                role="application"
                aria-label={labels.stageLabel}
                data-tool={activeTool}
                data-dragging={drag?.moved ? '' : undefined}
                data-drawing={draft ? '' : undefined}
                className={cx(!unstyled && 'kumi-image-annotator-frame') || undefined}
                style={frameStyle}
                onPointerDown={handleFramePointerDown}
                onPointerMove={handleFramePointerMove}
                onPointerUp={(event) => finishPointerInteraction(event, false)}
                onPointerCancel={(event) => finishPointerInteraction(event, true)}
                onClick={handleFrameClick}
              >
                <img
                  ref={imageRef}
                  src={src}
                  alt={alt}
                  draggable={false}
                  onLoad={handleImageLoad}
                  className={
                    cx(!unstyled && 'kumi-image-annotator-image', classNames?.image) || undefined
                  }
                />

                <svg
                  viewBox={`0 0 ${SVG_VIEWBOX_SIZE} ${SVG_VIEWBOX_SIZE}`}
                  preserveAspectRatio="none"
                  className={
                    cx(!unstyled && 'kumi-image-annotator-overlay', classNames?.overlay) ||
                    undefined
                  }
                >
                  {vectorAnnotations.map((annotation, idx) => {
                    const isSelected = annotation.id === selectedId
                    const interactiveShape = activeTool === 'select' || readOnly

                    if (annotation.type === 'rect') {
                      const rx = toViewBoxCoord(annotation.x)
                      const ry = toViewBoxCoord(annotation.y)
                      const rw = toViewBoxCoord(annotation.width)
                      const rh = toViewBoxCoord(annotation.height)
                      return (
                        <g
                          key={annotation.id}
                          role="button"
                          tabIndex={interactiveShape ? 0 : -1}
                          aria-label={labels.shapeAriaLabel('rect', idx + 1, annotation.comment)}
                          data-kumi-annotator-shape=""
                          data-annotation-id={annotation.id}
                          data-annotation-type="rect"
                          data-selected={isSelected ? '' : undefined}
                          className={cx(!unstyled && 'kumi-image-annotator-shape') || undefined}
                          onPointerDown={(event) => beginDragAnnotation(annotation, event)}
                          onClick={(event) => handleShapeClick(annotation, event)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              commitSelectedId(annotation.id)
                              setAutoFocusCommentId(null)
                              setCommentOpenId(annotation.id)
                            }
                          }}
                        >
                          {isSelected ? (
                            <rect
                              x={rx}
                              y={ry}
                              width={rw}
                              height={rh}
                              fill="none"
                              stroke={annotation.color}
                              strokeOpacity={0.28}
                              strokeWidth={annotation.strokeWidth + 6}
                              vectorEffect="non-scaling-stroke"
                              pointerEvents="none"
                            />
                          ) : null}
                          <rect
                            x={rx}
                            y={ry}
                            width={rw}
                            height={rh}
                            fill={annotation.color}
                            fillOpacity={isSelected ? 0.08 : 0.02}
                            stroke={annotation.color}
                            strokeWidth={annotation.strokeWidth}
                            vectorEffect="non-scaling-stroke"
                          />
                          <rect
                            x={rx}
                            y={ry}
                            width={rw}
                            height={rh}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={Math.max(14, annotation.strokeWidth * 4)}
                            vectorEffect="non-scaling-stroke"
                          />
                        </g>
                      )
                    }

                    if (annotation.type === 'arrow') {
                      const geo = buildArrowGeometry(
                        annotation.x1,
                        annotation.y1,
                        annotation.x2,
                        annotation.y2,
                        annotation.strokeWidth,
                        aspectRatio
                      )
                      if (!geo.shaftPath) return null
                      return (
                        <g
                          key={annotation.id}
                          role="button"
                          tabIndex={interactiveShape ? 0 : -1}
                          aria-label={labels.shapeAriaLabel('arrow', idx + 1, annotation.comment)}
                          data-kumi-annotator-shape=""
                          data-annotation-id={annotation.id}
                          data-annotation-type="arrow"
                          data-selected={isSelected ? '' : undefined}
                          className={cx(!unstyled && 'kumi-image-annotator-shape') || undefined}
                          onPointerDown={(event) => beginDragAnnotation(annotation, event)}
                          onClick={(event) => handleShapeClick(annotation, event)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              commitSelectedId(annotation.id)
                              setAutoFocusCommentId(null)
                              setCommentOpenId(annotation.id)
                            }
                          }}
                        >
                          <path
                            d={geo.shaftPath}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={Math.max(16, annotation.strokeWidth * 4)}
                            strokeLinecap="round"
                            vectorEffect="non-scaling-stroke"
                          />
                          {isSelected ? (
                            <path
                              d={geo.shaftPath}
                              fill="none"
                              stroke={annotation.color}
                              strokeOpacity={0.28}
                              strokeWidth={annotation.strokeWidth + 6}
                              strokeLinecap="round"
                              vectorEffect="non-scaling-stroke"
                              pointerEvents="none"
                            />
                          ) : null}
                          <path
                            d={geo.shaftPath}
                            fill="none"
                            stroke={annotation.color}
                            strokeWidth={annotation.strokeWidth}
                            strokeLinecap="round"
                            vectorEffect="non-scaling-stroke"
                          />
                          <path d={geo.headPath} fill={annotation.color} />
                        </g>
                      )
                    }

                    const freehandPath = buildFreehandPath(annotation.points)
                    if (!freehandPath) return null
                    return (
                      <g
                        key={annotation.id}
                        role="button"
                        tabIndex={interactiveShape ? 0 : -1}
                        aria-label={labels.shapeAriaLabel('freehand', idx + 1, annotation.comment)}
                        data-kumi-annotator-shape=""
                        data-annotation-id={annotation.id}
                        data-annotation-type="freehand"
                        data-selected={isSelected ? '' : undefined}
                        className={cx(!unstyled && 'kumi-image-annotator-shape') || undefined}
                        onPointerDown={(event) => beginDragAnnotation(annotation, event)}
                        onClick={(event) => handleShapeClick(annotation, event)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            commitSelectedId(annotation.id)
                            setAutoFocusCommentId(null)
                            setCommentOpenId(annotation.id)
                          }
                        }}
                      >
                        <path
                          d={freehandPath}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={Math.max(16, annotation.strokeWidth * 4)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                        />
                        {isSelected ? (
                          <path
                            d={freehandPath}
                            fill="none"
                            stroke={annotation.color}
                            strokeOpacity={0.28}
                            strokeWidth={annotation.strokeWidth + 6}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                            pointerEvents="none"
                          />
                        ) : null}
                        <path
                          d={freehandPath}
                          fill="none"
                          stroke={annotation.color}
                          strokeWidth={annotation.strokeWidth}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    )
                  })}

                  {renderDraftSvg(draft, activeColor, activeStrokeWidth, aspectRatio)}
                </svg>

                <div className={cx(!unstyled && 'kumi-image-annotator-pins-layer') || undefined}>
                  {anchoredShapes.map((shape) => {
                    const anchor = getAnnotationAnchorPoint(shape)
                    const isOpen = commentOpenId === shape.id
                    const hasComment = Boolean(shape.comment && shape.comment.trim().length > 0)
                    return (
                      <div
                        key={`anchor-${shape.id}`}
                        className={cx(!unstyled && 'kumi-image-annotator-anchor-wrap') || undefined}
                        style={{
                          left: `${anchor.x * 100}%`,
                          top: `${anchor.y * 100}%`
                        }}
                      >
                        <PopoverAdapter
                          open={isOpen}
                          onOpenChange={(nextOpen) => handlePopoverOpenChange(shape.id, nextOpen)}
                          side="top"
                          align="center"
                          sideOffset={8}
                          initialFocus={
                            autoFocusCommentId === shape.id ? commentTextareaRef : false
                          }
                          ariaLabel={labels.commentPopoverLabel}
                          unstyled={unstyled}
                          popupClassName={
                            cx(
                              !unstyled && 'kumi-image-annotator-popover',
                              classNames?.commentPopover
                            ) || undefined
                          }
                          trigger={
                            <button
                              type="button"
                              data-kumi-annotator-shape-anchor=""
                              data-has-comment={hasComment ? '' : undefined}
                              aria-label={`${labels.editComment}: ${
                                shape.type !== 'freehand' && shape.label
                                  ? shape.label
                                  : labels.annotationTypeLabel(shape.type)
                              }`}
                              className={
                                cx(!unstyled && 'kumi-image-annotator-shape-anchor') || undefined
                              }
                              style={{ borderColor: shape.color, color: shape.color }}
                              onClick={(event) => event.stopPropagation()}
                            >
                              <MessageSquare size={10} aria-hidden="true" />
                            </button>
                          }
                        >
                          <CommentPopoverContent
                            annotation={shape}
                            readOnly={readOnly}
                            labels={labels}
                            unstyled={unstyled}
                            textareaRef={commentTextareaRef}
                            onSaveComment={handleSaveComment}
                            onToggleResolved={handleTogglePinResolved}
                            onDelete={handleDeleteById}
                            onClose={() => {
                              setCommentOpenId(null)
                              setAutoFocusCommentId(null)
                            }}
                          />
                        </PopoverAdapter>
                      </div>
                    )
                  })}

                  {pinAnnotations.map((pin) => {
                    const pinNumber = getPinDisplayNumber(pin, displayAnnotations)
                    const isSelected = pin.id === selectedId
                    const isOpen = commentOpenId === pin.id
                    const isResolved = Boolean(pin.resolved)
                    const hasComment = Boolean(pin.comment && pin.comment.trim().length > 0)

                    return (
                      <div
                        key={pin.id}
                        className={cx(!unstyled && 'kumi-image-annotator-pin-wrap') || undefined}
                        style={{
                          left: `${pin.x * 100}%`,
                          top: `${pin.y * 100}%`
                        }}
                      >
                        <PopoverAdapter
                          open={isOpen}
                          onOpenChange={(nextOpen) => handlePopoverOpenChange(pin.id, nextOpen)}
                          side="right"
                          align="start"
                          sideOffset={10}
                          initialFocus={autoFocusCommentId === pin.id ? commentTextareaRef : false}
                          ariaLabel={labels.commentPopoverLabel}
                          unstyled={unstyled}
                          popupClassName={
                            cx(
                              !unstyled && 'kumi-image-annotator-popover',
                              classNames?.commentPopover
                            ) || undefined
                          }
                          trigger={
                            <button
                              type="button"
                              data-kumi-annotator-pin=""
                              data-annotation-id={pin.id}
                              data-pin-index={pinNumber}
                              data-selected={isSelected ? '' : undefined}
                              data-resolved={isResolved ? '' : undefined}
                              data-has-comment={hasComment ? '' : undefined}
                              aria-label={labels.pinAriaLabel(pinNumber, pin.comment)}
                              className={
                                cx(!unstyled && 'kumi-image-annotator-pin', classNames?.pin) ||
                                undefined
                              }
                              style={{ backgroundColor: pin.color }}
                              onPointerDown={(event) => beginDragAnnotation(pin, event)}
                              onClick={(event) => {
                                event.stopPropagation()
                                if (suppressNextClickRef.current) {
                                  event.preventDefault()
                                  suppressNextClickRef.current = false
                                }
                              }}
                            >
                              <span
                                className={
                                  cx(!unstyled && 'kumi-image-annotator-pin-num') || undefined
                                }
                              >
                                {pinNumber}
                              </span>
                              {isResolved ? (
                                <span
                                  aria-hidden="true"
                                  className={
                                    cx(!unstyled && 'kumi-image-annotator-pin-check') || undefined
                                  }
                                >
                                  <Check size={8} strokeWidth={3} />
                                </span>
                              ) : null}
                            </button>
                          }
                        >
                          <CommentPopoverContent
                            annotation={pin}
                            pinNumber={pinNumber}
                            readOnly={readOnly}
                            labels={labels}
                            unstyled={unstyled}
                            textareaRef={commentTextareaRef}
                            onSaveComment={handleSaveComment}
                            onToggleResolved={handleTogglePinResolved}
                            onDelete={handleDeleteById}
                            onClose={() => {
                              setCommentOpenId(null)
                              setAutoFocusCommentId(null)
                            }}
                          />
                        </PopoverAdapter>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {sidebarOpen ? (
          <AnnotationSidebar
            annotations={displayAnnotations}
            selectedId={selectedId}
            readOnly={readOnly}
            labels={labels}
            unstyled={unstyled}
            className={classNames?.sidebar}
            onSelect={(id) => {
              commitSelectedId(id)
            }}
            onOpenComment={(id) => {
              commitSelectedId(id)
              setAutoFocusCommentId(id)
              setCommentOpenId(id)
            }}
            onDelete={handleDeleteById}
            onClose={() => setSidebarOpen(false)}
          />
        ) : null}
      </div>
    </div>
  )
}

function renderDraftSvg(
  draft: DrawingDraft | null,
  color: string,
  strokeWidth: number,
  aspectRatio: number
): ReactNode {
  if (!draft) return null

  if (draft.type === 'rect') {
    const bounds = normalizeRect(draft.start, draft.current)
    return (
      <rect
        data-draft="rect"
        x={toViewBoxCoord(bounds.x)}
        y={toViewBoxCoord(bounds.y)}
        width={toViewBoxCoord(bounds.width)}
        height={toViewBoxCoord(bounds.height)}
        fill={color}
        fillOpacity={0.08}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeDasharray="6 4"
        vectorEffect="non-scaling-stroke"
        pointerEvents="none"
      />
    )
  }

  if (draft.type === 'arrow') {
    const geo = buildArrowGeometry(
      draft.start.x,
      draft.start.y,
      draft.current.x,
      draft.current.y,
      strokeWidth,
      aspectRatio
    )
    if (!geo.shaftPath) return null
    return (
      <g data-draft="arrow" pointerEvents="none" opacity={0.88}>
        <path
          d={geo.shaftPath}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <path d={geo.headPath} fill={color} />
      </g>
    )
  }

  const path = buildFreehandPath(draft.points)
  if (!path) return null
  return (
    <path
      data-draft="freehand"
      d={path}
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      vectorEffect="non-scaling-stroke"
      pointerEvents="none"
      opacity={0.9}
    />
  )
}

function normalizePointerId(pointerId: number | undefined): number {
  return typeof pointerId === 'number' && Number.isFinite(pointerId) ? pointerId : 1
}

function safeSetPointerCapture(element: Element | null, pointerId: number): void {
  if (!element || typeof element.setPointerCapture !== 'function') return
  try {
    element.setPointerCapture(pointerId)
  } catch {
    // Why: synthetic pointer events in tests or detached DOM nodes may reject pointer capture.
  }
}

function safeReleasePointerCapture(element: Element | null, pointerId: number): void {
  if (!element || typeof element.releasePointerCapture !== 'function') return
  try {
    if (typeof element.hasPointerCapture === 'function' && !element.hasPointerCapture(pointerId)) {
      return
    }
    element.releasePointerCapture(pointerId)
  } catch {
    // Why: synthetic pointer events in tests or already-released captures may throw NotFoundError.
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || target.isContentEditable) {
    return true
  }
  return Boolean(target.closest('input, textarea, [contenteditable="true"]'))
}

function isInteractiveSubtarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest(
      '[data-kumi-annotator-pin], [data-kumi-annotator-shape-anchor], [data-kumi-annotator-popover]'
    )
  )
}

function roundZoom(value: number): number {
  return Math.round(value * 100) / 100
}
