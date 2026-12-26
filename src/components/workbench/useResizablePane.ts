// Internal pointer and keyboard horizontal/vertical pane-resize hooks for workbench panes (private).
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject
} from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp } from '../../utils/index.js'

export type WorkbenchHorizontalResizeEdge = 'start' | 'end'
export type WorkbenchVerticalResizeEdge = 'top' | 'bottom'
export type WorkbenchResizeEdge = WorkbenchHorizontalResizeEdge | WorkbenchVerticalResizeEdge

export interface UseResizablePaneHandleProps {
  readonly onPointerDown: (event: PointerEvent<HTMLDivElement>) => void
  readonly onPointerMove: (event: PointerEvent<HTMLDivElement>) => void
  readonly onPointerUp: (event: PointerEvent<HTMLDivElement>) => void
  readonly onPointerCancel: (event: PointerEvent<HTMLDivElement>) => void
  readonly onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => void
  readonly onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void
  readonly onDoubleClick: () => void
}

export interface UseResizablePaneOptions {
  readonly active: boolean
  readonly edge: WorkbenchResizeEdge
  readonly width: number | undefined
  readonly defaultWidth: number
  readonly minWidth: number
  readonly maxWidth: number
  readonly onWidthChange: ((width: number) => void) | undefined
}

export interface UseResizablePaneResult {
  readonly currentWidth: number
  readonly minWidth: number
  readonly maxWidth: number
  readonly resizing: boolean
  readonly handleRef: RefObject<HTMLDivElement | null>
  readonly handleProps: UseResizablePaneHandleProps
}

export interface UseResizableVerticalPaneOptions {
  readonly active: boolean
  readonly edge?: WorkbenchVerticalResizeEdge
  readonly size: number | undefined
  readonly defaultSize: number
  readonly minSize: number
  readonly maxSize: number
  readonly onSizeChange: ((size: number) => void) | undefined
}

export interface UseResizableVerticalPaneResult {
  readonly currentSize: number
  readonly minSize: number
  readonly maxSize: number
  readonly resizing: boolean
  readonly handleRef: RefObject<HTMLDivElement | null>
  readonly handleProps: UseResizablePaneHandleProps
}

export function useResizablePane({
  active,
  edge,
  width,
  defaultWidth,
  minWidth,
  maxWidth,
  onWidthChange
}: UseResizablePaneOptions): UseResizablePaneResult {
  const result = useResizableAxis({
    active,
    edge,
    size: width,
    defaultSize: defaultWidth,
    minSize: minWidth,
    maxSize: maxWidth,
    onSizeChange: onWidthChange
  })

  return {
    currentWidth: result.currentSize,
    minWidth: result.minSize,
    maxWidth: result.maxSize,
    resizing: result.resizing,
    handleRef: result.handleRef,
    handleProps: result.handleProps
  }
}

export function useResizableVerticalPane({
  active,
  edge = 'top',
  size,
  defaultSize,
  minSize,
  maxSize,
  onSizeChange
}: UseResizableVerticalPaneOptions): UseResizableVerticalPaneResult {
  return useResizableAxis({
    active,
    edge,
    size,
    defaultSize,
    minSize,
    maxSize,
    onSizeChange
  })
}

const KEYBOARD_STEP = 16
const KEYBOARD_LARGE_STEP = 48

interface UseResizableAxisOptions {
  readonly active: boolean
  readonly edge: WorkbenchResizeEdge
  readonly size: number | undefined
  readonly defaultSize: number
  readonly minSize: number
  readonly maxSize: number
  readonly onSizeChange: ((size: number) => void) | undefined
}

function useResizableAxis({
  active,
  edge,
  size: controlledSize,
  defaultSize,
  minSize,
  maxSize,
  onSizeChange
}: UseResizableAxisOptions): UseResizableVerticalPaneResult {
  const { dir } = useKumi()
  const isVertical = isVerticalEdge(edge)
  const normalizedMin = Math.min(minSize, maxSize)
  const normalizedMax = Math.max(minSize, maxSize)

  const [uncontrolledSize, setUncontrolledSize] = useState<number>(() =>
    clamp(defaultSize, normalizedMin, normalizedMax)
  )
  const currentSize = clamp(
    controlledSize !== undefined ? controlledSize : uncontrolledSize,
    normalizedMin,
    normalizedMax
  )

  const [resizing, setResizing] = useState(false)
  const handleRef = useRef<HTMLDivElement | null>(null)
  const dragStateRef = useRef<{
    readonly pointerId: number
    readonly startPos: number
    readonly startSize: number
    readonly dirMultiplier: 1 | -1
    readonly minSize: number
    readonly maxSize: number
    lastCommittedSize: number
  } | null>(null)

  const commitSize = useCallback(
    (next: number, minBound = normalizedMin, maxBound = normalizedMax) => {
      const clamped = Math.round(clamp(next, minBound, maxBound))
      if (controlledSize === undefined) {
        setUncontrolledSize(clamped)
      }
      onSizeChange?.(clamped)
      return clamped
    },
    [controlledSize, normalizedMax, normalizedMin, onSizeChange]
  )
  const commitSizeRef = useRef(commitSize)
  useIsomorphicLayoutEffect(() => {
    commitSizeRef.current = commitSize
  }, [commitSize])

  const applyDragSize = useCallback((rawSize: number) => {
    const drag = dragStateRef.current
    if (!drag) return
    const clamped = Math.round(clamp(rawSize, drag.minSize, drag.maxSize))
    if (clamped === drag.lastCommittedSize) return
    drag.lastCommittedSize = clamped
    commitSizeRef.current(clamped, drag.minSize, drag.maxSize)
  }, [])

  const releaseDragCapture = useCallback((el: HTMLDivElement | null, pointerId: number) => {
    if (el && typeof el.releasePointerCapture === 'function') {
      try {
        el.releasePointerCapture(pointerId)
      } catch {
        // Why: jsdom and synthetic pointer events do not support releasePointerCapture.
      }
    }
  }, [])

  // Clear active resize state if pane closes or resizing is disabled mid-drag.
  useEffect(() => {
    if (active) return
    const drag = dragStateRef.current
    if (!drag) return
    dragStateRef.current = null
    setResizing(false)
    releaseDragCapture(handleRef.current, drag.pointerId)
  }, [active, releaseDragCapture])

  // Clear active resize state on unmount.
  useEffect(() => {
    return () => {
      const drag = dragStateRef.current
      if (!drag) return
      dragStateRef.current = null
      releaseDragCapture(handleRef.current, drag.pointerId)
    }
  }, [releaseDragCapture])

  // Pressing Escape or losing window focus during an active pointer resize cancels and restores startSize.
  useEffect(() => {
    if (!resizing) return
    const handleWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const drag = dragStateRef.current
      if (!drag) return
      event.preventDefault()
      event.stopPropagation()
      dragStateRef.current = null
      setResizing(false)
      releaseDragCapture(handleRef.current, drag.pointerId)
      commitSizeRef.current(drag.startSize, drag.minSize, drag.maxSize)
    }
    const handleWindowBlur = () => {
      const drag = dragStateRef.current
      if (!drag) return
      dragStateRef.current = null
      setResizing(false)
      releaseDragCapture(handleRef.current, drag.pointerId)
      commitSizeRef.current(drag.startSize, drag.minSize, drag.maxSize)
    }
    window.addEventListener('keydown', handleWindowKeyDown, true)
    window.addEventListener('blur', handleWindowBlur)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown, true)
      window.removeEventListener('blur', handleWindowBlur)
    }
  }, [releaseDragCapture, resizing])

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!active || event.button !== 0 || dragStateRef.current !== null) return
      event.preventDefault()
      const isRtl = isVertical ? false : isElementRtl(event.currentTarget, dir)

      dragStateRef.current = {
        pointerId: event.pointerId,
        startPos: isVertical ? event.clientY : event.clientX,
        startSize: currentSize,
        dirMultiplier: getDirectionMultiplier(edge, isRtl),
        minSize: normalizedMin,
        maxSize: normalizedMax,
        lastCommittedSize: currentSize
      }
      setResizing(true)
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // Why: jsdom and synthetic pointer events do not support setPointerCapture.
      }
    },
    [active, currentSize, dir, edge, isVertical, normalizedMax, normalizedMin]
  )

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      if (event.pointerType === 'mouse' && event.buttons === 0) {
        dragStateRef.current = null
        setResizing(false)
        releaseDragCapture(event.currentTarget, event.pointerId)
        return
      }
      const pos = isVertical ? event.clientY : event.clientX
      const nextSize = drag.startSize + (pos - drag.startPos) * drag.dirMultiplier
      applyDragSize(nextSize)
    },
    [applyDragSize, isVertical, releaseDragCapture]
  )

  const finishResize = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      dragStateRef.current = null
      setResizing(false)
      releaseDragCapture(event.currentTarget, event.pointerId)
    },
    [releaseDragCapture]
  )

  const onPointerCancel = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      dragStateRef.current = null
      setResizing(false)
      releaseDragCapture(event.currentTarget, event.pointerId)
      commitSizeRef.current(drag.startSize, drag.minSize, drag.maxSize)
    },
    [releaseDragCapture]
  )

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (!active) return
      const step = event.shiftKey ? KEYBOARD_LARGE_STEP : KEYBOARD_STEP
      const dirMultiplier = getDirectionMultiplier(
        edge,
        isVertical ? false : isElementRtl(event.currentTarget, dir)
      )

      if (isVertical) {
        switch (event.key) {
          case 'ArrowDown':
            event.preventDefault()
            commitSize(currentSize + step * dirMultiplier)
            break
          case 'ArrowUp':
            event.preventDefault()
            commitSize(currentSize - step * dirMultiplier)
            break
          case 'Home':
            event.preventDefault()
            commitSize(normalizedMin)
            break
          case 'End':
            event.preventDefault()
            commitSize(normalizedMax)
            break
          default:
            break
        }
        return
      }

      switch (event.key) {
        case 'ArrowRight':
          event.preventDefault()
          commitSize(currentSize + step * dirMultiplier)
          break
        case 'ArrowLeft':
          event.preventDefault()
          commitSize(currentSize - step * dirMultiplier)
          break
        case 'Home':
          event.preventDefault()
          commitSize(normalizedMin)
          break
        case 'End':
          event.preventDefault()
          commitSize(normalizedMax)
          break
        default:
          break
      }
    },
    [active, commitSize, currentSize, dir, edge, isVertical, normalizedMax, normalizedMin]
  )

  const onDoubleClick = useCallback(() => {
    if (!active) return
    commitSize(defaultSize)
  }, [active, commitSize, defaultSize])

  return {
    currentSize,
    minSize: normalizedMin,
    maxSize: normalizedMax,
    resizing,
    handleRef,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishResize,
      onPointerCancel,
      onLostPointerCapture: finishResize,
      onKeyDown,
      onDoubleClick
    }
  }
}

function isVerticalEdge(edge: WorkbenchResizeEdge): edge is WorkbenchVerticalResizeEdge {
  return edge === 'top' || edge === 'bottom'
}

function getDirectionMultiplier(edge: WorkbenchResizeEdge, isRtl: boolean): 1 | -1 {
  if (edge === 'bottom') return 1
  if (edge === 'top') return -1
  if (edge === 'end') {
    return isRtl ? -1 : 1
  }
  return isRtl ? 1 : -1
}

function isElementRtl(el: HTMLElement | null, fallbackDir: 'ltr' | 'rtl'): boolean {
  if (el && typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(el).direction
    if (computed === 'rtl') return true
    if (computed === 'ltr') return false
  }
  return fallbackDir === 'rtl'
}
