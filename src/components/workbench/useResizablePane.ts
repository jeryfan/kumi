// Internal pointer and keyboard horizontal pane-resize hook for workbench panes (private).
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

const KEYBOARD_STEP = 16
const KEYBOARD_LARGE_STEP = 48

export type WorkbenchResizeEdge = 'start' | 'end'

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
  readonly handleProps: {
    readonly onPointerDown: (event: PointerEvent<HTMLDivElement>) => void
    readonly onPointerMove: (event: PointerEvent<HTMLDivElement>) => void
    readonly onPointerUp: (event: PointerEvent<HTMLDivElement>) => void
    readonly onPointerCancel: (event: PointerEvent<HTMLDivElement>) => void
    readonly onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => void
    readonly onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void
    readonly onDoubleClick: () => void
  }
}

export function useResizablePane({
  active,
  edge,
  width: controlledWidth,
  defaultWidth,
  minWidth,
  maxWidth,
  onWidthChange
}: UseResizablePaneOptions): UseResizablePaneResult {
  const { dir } = useKumi()
  const normalizedMin = Math.min(minWidth, maxWidth)
  const normalizedMax = Math.max(minWidth, maxWidth)

  const [uncontrolledWidth, setUncontrolledWidth] = useState<number>(() =>
    clamp(defaultWidth, normalizedMin, normalizedMax)
  )
  const currentWidth = clamp(
    controlledWidth !== undefined ? controlledWidth : uncontrolledWidth,
    normalizedMin,
    normalizedMax
  )

  const [resizing, setResizing] = useState(false)
  const handleRef = useRef<HTMLDivElement | null>(null)
  const dragStateRef = useRef<{
    readonly pointerId: number
    readonly startX: number
    readonly startWidth: number
    readonly dirMultiplier: 1 | -1
  } | null>(null)

  const commitWidth = useCallback(
    (next: number) => {
      const clamped = Math.round(clamp(next, normalizedMin, normalizedMax))
      if (controlledWidth === undefined) {
        setUncontrolledWidth(clamped)
      }
      onWidthChange?.(clamped)
    },
    [controlledWidth, normalizedMax, normalizedMin, onWidthChange]
  )
  const commitWidthRef = useRef(commitWidth)
  useIsomorphicLayoutEffect(() => {
    commitWidthRef.current = commitWidth
  }, [commitWidth])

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

  // Pressing Escape or losing window focus during an active pointer resize cancels and restores startWidth.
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
      commitWidthRef.current(drag.startWidth)
    }
    const handleWindowBlur = () => {
      const drag = dragStateRef.current
      if (!drag) return
      dragStateRef.current = null
      setResizing(false)
      releaseDragCapture(handleRef.current, drag.pointerId)
      commitWidthRef.current(drag.startWidth)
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
      const isRtl = isElementRtl(event.currentTarget, dir)

      dragStateRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: currentWidth,
        dirMultiplier: getDirectionMultiplier(edge, isRtl)
      }
      setResizing(true)
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // Why: jsdom and synthetic pointer events do not support setPointerCapture.
      }
    },
    [active, currentWidth, dir, edge]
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
      const delta = (event.clientX - drag.startX) * drag.dirMultiplier
      commitWidth(drag.startWidth + delta)
    },
    [commitWidth, releaseDragCapture]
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
      commitWidth(drag.startWidth)
    },
    [commitWidth, releaseDragCapture]
  )

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (!active) return
      const step = event.shiftKey ? KEYBOARD_LARGE_STEP : KEYBOARD_STEP
      const dirMultiplier = getDirectionMultiplier(edge, isElementRtl(event.currentTarget, dir))
      switch (event.key) {
        case 'ArrowRight':
          event.preventDefault()
          commitWidth(currentWidth + step * dirMultiplier)
          break
        case 'ArrowLeft':
          event.preventDefault()
          commitWidth(currentWidth - step * dirMultiplier)
          break
        case 'Home':
          event.preventDefault()
          commitWidth(normalizedMin)
          break
        case 'End':
          event.preventDefault()
          commitWidth(normalizedMax)
          break
        default:
          break
      }
    },
    [active, commitWidth, currentWidth, dir, edge, normalizedMax, normalizedMin]
  )

  const onDoubleClick = useCallback(() => {
    if (!active) return
    commitWidth(defaultWidth)
  }, [active, commitWidth, defaultWidth])

  return {
    currentWidth,
    minWidth: normalizedMin,
    maxWidth: normalizedMax,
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

function getDirectionMultiplier(edge: WorkbenchResizeEdge, isRtl: boolean): 1 | -1 {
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
