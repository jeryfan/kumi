// Zoomable, rotatable, and pannable viewport stage supporting wheel/pinch zoom, pointer drag, and RTL layouts.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref
} from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { clamp, cx, mergeRefs } from '../../utils/index.js'
import { useViewerStageControls } from './context.js'

export type ZoomableFitMode = 'none' | 'width' | 'page'

export interface ZoomableStageProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly zoom?: number
  readonly defaultZoom?: number
  readonly onZoomChange?: (zoom: number) => void
  readonly minZoom?: number
  readonly maxZoom?: number
  readonly rotation?: number
  readonly fitMode?: ZoomableFitMode
  readonly onFitModeChange?: (mode: ZoomableFitMode) => void
  readonly fitRequestKey?: number
  readonly autoFit?: 'none' | 'contain'
  readonly autoFitMaxZoom?: number
  readonly autoFitKey?: string | number
  readonly pannable?: boolean
  readonly wheelZoom?: boolean
  readonly checkerboard?: boolean
  readonly unstyled?: boolean
  readonly className?: string
  readonly ref?: Ref<HTMLDivElement>
  readonly children: ReactNode
}

interface PanOffset {
  readonly x: number
  readonly y: number
}

interface PointerPoint {
  readonly x: number
  readonly y: number
}

const DEFAULT_MIN_ZOOM = 0.1
const DEFAULT_MAX_ZOOM = 5
const WHEEL_ZOOM_STEP = 0.12
const AUTO_RECENTER_ZOOM_THRESHOLD = 1.02

export function ZoomableStage({
  zoom: controlledZoom,
  defaultZoom = 1,
  onZoomChange,
  minZoom = DEFAULT_MIN_ZOOM,
  maxZoom = DEFAULT_MAX_ZOOM,
  rotation = 0,
  fitMode = 'none',
  onFitModeChange,
  fitRequestKey = 0,
  autoFit = 'none',
  autoFitMaxZoom = 1,
  autoFitKey,
  pannable = true,
  wheelZoom = true,
  checkerboard = false,
  unstyled = false,
  className,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onLostPointerCapture,
  onDoubleClick,
  ref,
  children,
  ...rest
}: ZoomableStageProps): ReactNode {
  const stageControls = useViewerStageControls()
  const [uncontrolledZoom, setUncontrolledZoom] = useState<number>(() =>
    clamp(defaultZoom, minZoom, maxZoom)
  )
  const [pan, setPan] = useState<PanOffset>({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const activePointersRef = useRef<Map<number, PointerPoint>>(new Map())
  const dragOriginRef = useRef<{
    readonly pointerId: number
    readonly startX: number
    readonly startY: number
    readonly originPanX: number
    readonly originPanY: number
  } | null>(null)
  const pinchOriginRef = useRef<{
    readonly distance: number
    readonly startZoom: number
  } | null>(null)
  const lastFitRequestKeyRef = useRef(fitRequestKey)
  const fitRequestKeyRef = useRef(fitRequestKey)
  const appliedAutoFitKeyRef = useRef<string | number | undefined>(undefined)
  const manualZoomOverrideRef = useRef(false)

  const currentZoom = clamp(controlledZoom ?? uncontrolledZoom, minZoom, maxZoom)
  const isControlled = controlledZoom !== undefined
  const isControlledRef = useRef(isControlled)
  const onZoomChangeRef = useRef(onZoomChange)
  const onFitModeChangeRef = useRef(onFitModeChange)
  const stageControlsRef = useRef(stageControls)
  useIsomorphicLayoutEffect(() => {
    fitRequestKeyRef.current = fitRequestKey
    isControlledRef.current = isControlled
    onZoomChangeRef.current = onZoomChange
    onFitModeChangeRef.current = onFitModeChange
    stageControlsRef.current = stageControls
  }, [fitRequestKey, isControlled, onFitModeChange, onZoomChange, stageControls])

  const commitZoom = useCallback(
    (nextZoom: number) => {
      const clamped = roundZoom(clamp(nextZoom, minZoom, maxZoom))
      if (!isControlledRef.current) {
        setUncontrolledZoom(clamped)
      }
      onZoomChangeRef.current?.(clamped)
    },
    [maxZoom, minZoom]
  )

  const clearFitMode = useCallback(() => {
    manualZoomOverrideRef.current = true
    onFitModeChangeRef.current?.('none')
    stageControlsRef.current.setFitMode('none')
  }, [])

  // Reset pan whenever an explicit fit or actual-size request fires so content never stays off-center.
  useEffect(() => {
    if (fitRequestKey > 0) {
      setPan((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }))
    }
  }, [fitRequestKey])

  // Auto-recenter pan only when the scaled content fits completely within the viewport (prevents trapped off-center state without breaking panning on oversized images).
  useEffect(() => {
    const viewport = viewportRef.current
    const content = contentRef.current
    const viewportWidth = viewport ? viewport.clientWidth : 0
    const viewportHeight = viewport ? viewport.clientHeight : 0
    const naturalWidth = content ? content.offsetWidth : 0
    const naturalHeight = content ? content.offsetHeight : 0

    let shouldRecenter = false
    if (viewportWidth > 0 && viewportHeight > 0 && naturalWidth > 0 && naturalHeight > 0) {
      const normalizedRotation = ((rotation % 360) + 360) % 360
      const swapped = normalizedRotation === 90 || normalizedRotation === 270
      const scaledWidth = (swapped ? naturalHeight : naturalWidth) * currentZoom
      const scaledHeight = (swapped ? naturalWidth : naturalHeight) * currentZoom
      shouldRecenter = scaledWidth <= viewportWidth + 1 && scaledHeight <= viewportHeight + 1
    } else {
      shouldRecenter = currentZoom <= AUTO_RECENTER_ZOOM_THRESHOLD
    }

    if (shouldRecenter) {
      setPan((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }))
    }
  }, [currentZoom, rotation])

  // Clear in-flight pointer gestures if pannable turns off (e.g. SlidesViewer zooming back to <= 1.02).
  useEffect(() => {
    if (!pannable) {
      activePointersRef.current.clear()
      dragOriginRef.current = null
      pinchOriginRef.current = null
      setDragging(false)
    }
  }, [pannable])

  useEffect(() => {
    if (fitRequestKey !== lastFitRequestKeyRef.current) {
      lastFitRequestKeyRef.current = fitRequestKey
      manualZoomOverrideRef.current = false
    }
    if (fitRequestKey <= 0 || fitMode === 'none' || manualZoomOverrideRef.current) {
      return
    }
    const viewport = viewportRef.current
    const content = contentRef.current
    if (!viewport || !content) {
      return
    }

    const viewportWidth = viewport.clientWidth - 32
    const viewportHeight = viewport.clientHeight - 32
    const naturalWidth = content.offsetWidth
    const naturalHeight = content.offsetHeight
    if (viewportWidth <= 0 || viewportHeight <= 0 || naturalWidth <= 0 || naturalHeight <= 0) {
      return
    }

    const normalizedRotation = ((rotation % 360) + 360) % 360
    const swapped = normalizedRotation === 90 || normalizedRotation === 270
    const effectiveWidth = swapped ? naturalHeight : naturalWidth
    const effectiveHeight = swapped ? naturalWidth : naturalHeight

    const ratioW = viewportWidth / effectiveWidth
    const ratioH = viewportHeight / effectiveHeight
    const targetZoom = fitMode === 'width' ? ratioW : Math.min(ratioW, ratioH)

    setPan({ x: 0, y: 0 })
    commitZoom(targetZoom)
  }, [commitZoom, fitMode, fitRequestKey, rotation])

  const currentZoomRef = useRef(currentZoom)
  useEffect(() => {
    currentZoomRef.current = currentZoom
  }, [currentZoom])

  useEffect(() => {
    if (
      autoFit !== 'contain' ||
      autoFitKey === undefined ||
      appliedAutoFitKeyRef.current === autoFitKey
    ) {
      return
    }
    if (fitRequestKeyRef.current === 0) {
      manualZoomOverrideRef.current = false
    }
    const viewport = viewportRef.current
    const content = contentRef.current
    if (!viewport || !content) {
      return
    }

    const tryAutoFit = (): boolean => {
      if (
        manualZoomOverrideRef.current ||
        fitRequestKeyRef.current > 0 ||
        Math.abs(currentZoomRef.current - 1) >= 0.01
      ) {
        appliedAutoFitKeyRef.current = autoFitKey
        return true
      }
      const viewportWidth = viewport.clientWidth - 32
      const viewportHeight = viewport.clientHeight - 32
      const naturalWidth = content.offsetWidth
      const naturalHeight = content.offsetHeight
      if (viewportWidth <= 0 || viewportHeight <= 0 || naturalWidth <= 0 || naturalHeight <= 0) {
        return false
      }
      const fitRatio = Math.min(viewportWidth / naturalWidth, viewportHeight / naturalHeight)
      const targetZoom = roundZoom(clamp(Math.min(fitRatio, autoFitMaxZoom), minZoom, maxZoom))
      appliedAutoFitKeyRef.current = autoFitKey
      if (Math.abs(targetZoom - currentZoomRef.current) >= 0.01) {
        setPan({ x: 0, y: 0 })
        commitZoom(targetZoom)
      }
      return true
    }

    if (tryAutoFit() || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(() => {
      if (tryAutoFit()) {
        observer.disconnect()
      }
    })
    observer.observe(viewport)
    observer.observe(content)
    return () => {
      observer.disconnect()
    }
  }, [autoFit, autoFitKey, autoFitMaxZoom, commitZoom, maxZoom, minZoom])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || !wheelZoom) {
      return
    }
    const onNativeWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        return
      }
      event.preventDefault()
      clearFitMode()
      const factor = event.deltaY < 0 ? 1 + WHEEL_ZOOM_STEP : 1 / (1 + WHEEL_ZOOM_STEP)
      commitZoom(currentZoomRef.current * factor)
    }
    viewport.addEventListener('wheel', onNativeWheel, { passive: false })
    return () => {
      viewport.removeEventListener('wheel', onNativeWheel)
    }
  }, [clearFitMode, commitZoom, wheelZoom])

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      onPointerDown?.(event)
      if (event.defaultPrevented || !pannable) {
        return
      }
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return
      }
      activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (typeof event.currentTarget.setPointerCapture === 'function') {
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Why: Synthetic jsdom pointer events may not have an active pointer ID for capture.
        }
      }

      const pointerCount = activePointersRef.current.size
      if (pointerCount === 2) {
        const points = Array.from(activePointersRef.current.values())
        if (points[0] && points[1]) {
          pinchOriginRef.current = {
            distance: measureDistance(points[0], points[1]),
            startZoom: currentZoom
          }
          dragOriginRef.current = null
          setDragging(false)
        }
        return
      }

      if (pointerCount !== 1) {
        pinchOriginRef.current = null
        dragOriginRef.current = null
        setDragging(false)
        return
      }

      dragOriginRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originPanX: pan.x,
        originPanY: pan.y
      }
      setDragging(true)
    },
    [currentZoom, onPointerDown, pan.x, pan.y, pannable]
  )

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      onPointerMove?.(event)
      if (!activePointersRef.current.has(event.pointerId)) {
        return
      }
      activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })

      const pointerCount = activePointersRef.current.size
      if (pointerCount === 2 && pinchOriginRef.current) {
        const points = Array.from(activePointersRef.current.values())
        if (points[0] && points[1] && pinchOriginRef.current.distance > 0) {
          const nextDistance = measureDistance(points[0], points[1])
          const scaleRatio = nextDistance / pinchOriginRef.current.distance
          clearFitMode()
          commitZoom(pinchOriginRef.current.startZoom * scaleRatio)
        }
        return
      }

      if (pointerCount !== 1) {
        return
      }

      const origin = dragOriginRef.current
      if (!origin || origin.pointerId !== event.pointerId) {
        return
      }

      const deltaX = event.clientX - origin.startX
      const deltaY = event.clientY - origin.startY
      setPan({
        x: origin.originPanX + deltaX,
        y: origin.originPanY + deltaY
      })
    },
    [clearFitMode, commitZoom, onPointerMove]
  )

  const releasePointer = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(event.pointerId)
    if (
      typeof event.currentTarget.hasPointerCapture === 'function' &&
      typeof event.currentTarget.releasePointerCapture === 'function'
    ) {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId)
        }
      } catch {
        // Why: Pointer capture may already have been released before pointerup or lostpointercapture fires.
      }
    }
    if (activePointersRef.current.size !== 2) {
      pinchOriginRef.current = null
    }
    if (dragOriginRef.current?.pointerId === event.pointerId) {
      dragOriginRef.current = null
      setDragging(false)
    }
  }, [])

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      onPointerUp?.(event)
      releasePointer(event)
    },
    [onPointerUp, releasePointer]
  )

  const handlePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      onPointerCancel?.(event)
      releasePointer(event)
    },
    [onPointerCancel, releasePointer]
  )

  const handleLostPointerCapture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      onLostPointerCapture?.(event)
      releasePointer(event)
    },
    [onLostPointerCapture, releasePointer]
  )

  const handleDoubleClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      onDoubleClick?.(event)
      if (event.defaultPrevented || !pannable) {
        return
      }
      setPan({ x: 0, y: 0 })
      clearFitMode()
      if (currentZoom !== 1) {
        commitZoom(1)
      }
    },
    [clearFitMode, commitZoom, currentZoom, onDoubleClick, pannable]
  )

  return (
    <div
      {...rest}
      ref={mergeRefs(viewportRef, ref)}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="zoom-viewport"
      data-pannable={pannable ? '' : undefined}
      data-dragging={dragging ? '' : undefined}
      data-checkerboard={checkerboard ? '' : undefined}
      className={
        cx(
          !unstyled && 'kumi-zoom-stage',
          !unstyled && checkerboard && 'kumi-zoom-stage-checkerboard',
          className
        ) || undefined
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handleLostPointerCapture}
      onDoubleClick={handleDoubleClick}
    >
      <div
        ref={contentRef}
        data-slot="zoom-canvas"
        className={cx(!unstyled && 'kumi-zoom-canvas') || undefined}
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${currentZoom}) rotate(${rotation}deg)`
        }}
      >
        {children}
      </div>
    </div>
  )
}

function measureDistance(a: PointerPoint, b: PointerPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

function roundZoom(value: number): number {
  return Math.round(value * 100) / 100
}
