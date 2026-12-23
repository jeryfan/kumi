// Zoomable, rotatable, and pannable viewport stage supporting wheel/pinch zoom, pointer drag, and RTL layouts.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import { clamp, cx } from '../../utils/index.js'
import { useViewerStageControls } from './context.js'

export type ZoomableFitMode = 'none' | 'width' | 'page'

export interface ZoomableStageProps {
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

const DEFAULT_MIN_ZOOM = 0.25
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
  children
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
  fitRequestKeyRef.current = fitRequestKey
  const appliedAutoFitKeyRef = useRef<string | number | undefined>(undefined)
  const manualZoomOverrideRef = useRef(false)

  const currentZoom = clamp(controlledZoom ?? uncontrolledZoom, minZoom, maxZoom)
  const isControlledRef = useRef(controlledZoom !== undefined)
  isControlledRef.current = controlledZoom !== undefined
  const onZoomChangeRef = useRef(onZoomChange)
  onZoomChangeRef.current = onZoomChange
  const onFitModeChangeRef = useRef(onFitModeChange)
  onFitModeChangeRef.current = onFitModeChange
  const stageControlsRef = useRef(stageControls)
  stageControlsRef.current = stageControls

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

  // Auto-recenter whenever zoom drops to <= 1.02 (prevents trapped off-center state when zooming out).
  useEffect(() => {
    if (currentZoom <= AUTO_RECENTER_ZOOM_THRESHOLD) {
      setPan((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }))
    }
  }, [currentZoom])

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
      if (!pannable) {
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
    [currentZoom, pan.x, pan.y, pannable]
  )

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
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
    [clearFitMode, commitZoom]
  )

  const releasePointer = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(event.pointerId)
    if (activePointersRef.current.size !== 2) {
      pinchOriginRef.current = null
    }
    if (dragOriginRef.current?.pointerId === event.pointerId) {
      dragOriginRef.current = null
      setDragging(false)
    }
  }, [])

  const handleDoubleClick = useCallback(() => {
    setPan({ x: 0, y: 0 })
    clearFitMode()
    if (currentZoom !== 1) {
      commitZoom(1)
    }
  }, [clearFitMode, commitZoom, currentZoom])

  return (
    <div
      ref={viewportRef}
      data-slot="zoom-viewport"
      data-pannable={pannable ? '' : undefined}
      data-dragging={dragging ? '' : undefined}
      data-checkerboard={checkerboard ? '' : undefined}
      className={cx(
        !unstyled && 'kumi-zoom-stage',
        !unstyled && checkerboard && 'kumi-zoom-stage-checkerboard',
        className
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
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
