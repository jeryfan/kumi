// Resize handle component: declarative <PanelHandle> marker and interactive Pointer Capture + WAI-ARIA separator.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode
} from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx, mergeRefs } from '../../utils/index.js'
import type { PanelHandleProps, PanelOrientation } from './types.js'

export interface InteractiveHandleProps {
  readonly orientation: PanelOrientation
  readonly valueNow: number
  readonly valueMin: number
  readonly valueMax: number
  readonly label: string
  readonly disabled?: boolean
  readonly unstyled: boolean
  readonly slotClassName?: string
  readonly handleProps?: Omit<PanelHandleProps, 'disabled'>
  readonly getContainerMainPx: () => number
  readonly onDragStart: () => void
  readonly onDragMove: (deltaPercent: number, containerMainPx: number) => void
  readonly onDragEnd: () => void
  readonly onDragCancel: () => void
  readonly onStepResize: (deltaPercent: number) => void
  readonly onResizeToMin: () => void
  readonly onResizeToMax: () => void
  readonly onReset: () => void
  readonly onToggleCollapse?: () => void
}

interface ActiveDragSession {
  readonly pointerId: number
  readonly startClientPos: number
  readonly containerMainPx: number
  readonly isRtl: boolean
}

interface PendingDragMove {
  readonly deltaPercent: number
  readonly containerMainPx: number
}

const KEYBOARD_STEP_PERCENT = 2
const KEYBOARD_LARGE_STEP_PERCENT = 10

function isElementRtl(el: HTMLElement | null, fallbackDir: 'ltr' | 'rtl'): boolean {
  if (el && typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(el).direction
    if (computed === 'rtl') return true
    if (computed === 'ltr') return false
  }
  return fallbackDir === 'rtl'
}

export function PanelHandle({
  disabled = false,
  className,
  ref,
  ...rest
}: PanelHandleProps): ReactNode {
  return (
    <div
      {...rest}
      ref={ref}
      role="separator"
      aria-disabled={disabled || undefined}
      data-slot="handle"
      data-disabled={disabled ? '' : undefined}
      className={cx('kumi-panel-handle', className) || undefined}
    />
  )
}

export function InteractivePanelHandle({
  orientation,
  valueNow,
  valueMin,
  valueMax,
  label,
  disabled = false,
  unstyled,
  slotClassName,
  handleProps,
  getContainerMainPx,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragCancel,
  onStepResize,
  onResizeToMin,
  onResizeToMax,
  onReset,
  onToggleCollapse
}: InteractiveHandleProps): ReactNode {
  const { dir } = useKumi()
  const [dragging, setDragging] = useState(false)
  const sessionRef = useRef<ActiveDragSession | null>(null)
  const handleElRef = useRef<HTMLDivElement | null>(null)
  const rafIdRef = useRef<number | null>(null)
  const pendingMoveRef = useRef<PendingDragMove | null>(null)
  const moveCallbackRef = useRef(onDragMove)
  const cancelCallbackRef = useRef(onDragCancel)

  useIsomorphicLayoutEffect(() => {
    moveCallbackRef.current = onDragMove
    cancelCallbackRef.current = onDragCancel
  }, [onDragCancel, onDragMove])

  const isHorizontal = orientation === 'horizontal'
  // WAI-ARIA separator semantics: a vertical bar separates horizontal (left/right) panes,
  // and a horizontal bar separates vertical (top/bottom) panes.
  const ariaOrientation = isHorizontal ? 'vertical' : 'horizontal'

  const cancelPendingFrame = useCallback(() => {
    if (rafIdRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafIdRef.current)
    }
    rafIdRef.current = null
    pendingMoveRef.current = null
  }, [])

  const flushPendingMove = useCallback(() => {
    if (rafIdRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafIdRef.current)
    }
    rafIdRef.current = null
    const pending = pendingMoveRef.current
    pendingMoveRef.current = null
    if (pending !== null) {
      moveCallbackRef.current(pending.deltaPercent, pending.containerMainPx)
    }
  }, [])

  const scheduleMoveFrame = useCallback(() => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return
    }
    const onFrame = (): void => {
      const pending = pendingMoveRef.current
      if (pending !== null && sessionRef.current !== null) {
        pendingMoveRef.current = null
        moveCallbackRef.current(pending.deltaPercent, pending.containerMainPx)
        rafIdRef.current = window.requestAnimationFrame(onFrame)
      } else {
        rafIdRef.current = null
      }
    }
    rafIdRef.current = window.requestAnimationFrame(onFrame)
  }, [])

  const finishSession = useCallback((el: HTMLDivElement | null, pointerId: number) => {
    sessionRef.current = null
    setDragging(false)
    if (el && typeof el.releasePointerCapture === 'function') {
      try {
        el.releasePointerCapture(pointerId)
      } catch {
        // Why: Synthetic jsdom pointer events or already-released captures may throw NotFoundError on releasePointerCapture.
      }
    }
  }, [])

  useEffect(() => {
    if (!disabled) return
    const session = sessionRef.current
    if (!session) return
    cancelPendingFrame()
    finishSession(handleElRef.current, session.pointerId)
    cancelCallbackRef.current()
  }, [cancelPendingFrame, disabled, finishSession])

  useEffect(() => {
    return () => {
      cancelPendingFrame()
      const session = sessionRef.current
      if (!session) return
      sessionRef.current = null
      const el = handleElRef.current
      if (el && typeof el.releasePointerCapture === 'function') {
        try {
          el.releasePointerCapture(session.pointerId)
        } catch {
          // Why: Handle element may already be detached or lack active capture on unmount.
        }
      }
      cancelCallbackRef.current()
    }
  }, [cancelPendingFrame])

  useEffect(() => {
    if (!dragging) return
    const handleWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const session = sessionRef.current
      if (!session) return
      event.preventDefault()
      event.stopPropagation()
      cancelPendingFrame()
      finishSession(handleElRef.current, session.pointerId)
      cancelCallbackRef.current()
    }
    const handleWindowBlur = () => {
      const session = sessionRef.current
      if (!session) return
      cancelPendingFrame()
      finishSession(handleElRef.current, session.pointerId)
      cancelCallbackRef.current()
    }
    window.addEventListener('keydown', handleWindowKeyDown, true)
    window.addEventListener('blur', handleWindowBlur)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown, true)
      window.removeEventListener('blur', handleWindowBlur)
    }
  }, [cancelPendingFrame, dragging, finishSession])

  const setMergedRef = useMemo(
    () => mergeRefs<HTMLDivElement>(handleElRef, handleProps?.ref),
    [handleProps?.ref]
  )

  const handlePointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      handleProps?.onPointerDown?.(event)
      if (disabled || event.button !== 0 || event.defaultPrevented || sessionRef.current !== null) {
        return
      }

      event.preventDefault()
      const el = event.currentTarget
      if (typeof el.setPointerCapture === 'function') {
        try {
          el.setPointerCapture(event.pointerId)
        } catch {
          // Why: Synthetic jsdom pointer events without an active browser pointer ID may reject setPointerCapture.
        }
      }

      const containerPx = getContainerMainPx()
      sessionRef.current = {
        pointerId: event.pointerId,
        startClientPos: isHorizontal ? event.clientX : event.clientY,
        containerMainPx: containerPx > 0 ? containerPx : 1000,
        isRtl: isHorizontal ? isElementRtl(el, dir) : false
      }
      setDragging(true)
      onDragStart()
    },
    [dir, disabled, getContainerMainPx, handleProps, isHorizontal, onDragStart]
  )

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      handleProps?.onPointerMove?.(event)
      const session = sessionRef.current
      if (!session || event.pointerId !== session.pointerId) return
      if (event.pointerType === 'mouse' && event.buttons === 0) {
        flushPendingMove()
        finishSession(event.currentTarget, session.pointerId)
        onDragEnd()
        return
      }

      const currentPos = isHorizontal ? event.clientX : event.clientY
      let deltaPx = currentPos - session.startClientPos
      if (session.isRtl) {
        deltaPx = -deltaPx
      }
      const deltaPercent = (deltaPx / session.containerMainPx) * 100
      if (rafIdRef.current === null) {
        moveCallbackRef.current(deltaPercent, session.containerMainPx)
        scheduleMoveFrame()
      } else {
        pendingMoveRef.current = { deltaPercent, containerMainPx: session.containerMainPx }
      }
    },
    [finishSession, flushPendingMove, handleProps, isHorizontal, onDragEnd, scheduleMoveFrame]
  )

  const handlePointerUp = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      handleProps?.onPointerUp?.(event)
      const session = sessionRef.current
      if (!session || event.pointerId !== session.pointerId) return
      flushPendingMove()
      finishSession(event.currentTarget, session.pointerId)
      onDragEnd()
    },
    [finishSession, flushPendingMove, handleProps, onDragEnd]
  )

  const handlePointerCancel = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      handleProps?.onPointerCancel?.(event)
      const session = sessionRef.current
      if (!session || event.pointerId !== session.pointerId) return
      cancelPendingFrame()
      finishSession(event.currentTarget, session.pointerId)
      onDragCancel()
    },
    [cancelPendingFrame, finishSession, handleProps, onDragCancel]
  )

  const handleLostPointerCapture = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      handleProps?.onLostPointerCapture?.(event)
      const session = sessionRef.current
      if (!session || event.pointerId !== session.pointerId) return
      flushPendingMove()
      finishSession(event.currentTarget, session.pointerId)
      onDragEnd()
    },
    [finishSession, flushPendingMove, handleProps, onDragEnd]
  )

  const handleDoubleClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      handleProps?.onDoubleClick?.(event)
      if (disabled) return
      onReset()
    },
    [disabled, handleProps, onReset]
  )

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      handleProps?.onKeyDown?.(event)
      if (disabled || event.defaultPrevented) return

      const step = event.shiftKey ? KEYBOARD_LARGE_STEP_PERCENT : KEYBOARD_STEP_PERCENT
      const isRtl = isElementRtl(event.currentTarget, dir)

      if (isHorizontal) {
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          onStepResize(isRtl ? -step : step)
          return
        }
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          onStepResize(isRtl ? step : -step)
          return
        }
      } else {
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          onStepResize(step)
          return
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault()
          onStepResize(-step)
          return
        }
      }

      if (event.key === 'Home') {
        event.preventDefault()
        onResizeToMin()
        return
      }
      if (event.key === 'End') {
        event.preventDefault()
        onResizeToMax()
        return
      }
      if (event.key === 'Enter' && onToggleCollapse) {
        event.preventDefault()
        onToggleCollapse()
      }
    },
    [
      dir,
      disabled,
      handleProps,
      isHorizontal,
      onResizeToMax,
      onResizeToMin,
      onStepResize,
      onToggleCollapse
    ]
  )

  const extraAttrs: HTMLAttributes<HTMLDivElement> = stripHandledProps(handleProps)

  return (
    <div
      {...extraAttrs}
      ref={setMergedRef}
      role="separator"
      aria-orientation={ariaOrientation}
      aria-valuenow={Math.round(valueNow)}
      aria-valuemin={Math.round(valueMin)}
      aria-valuemax={Math.round(valueMax)}
      aria-label={handleProps?.['aria-label'] ?? label}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      data-slot="handle"
      data-orientation={orientation}
      data-dragging={dragging ? '' : undefined}
      data-disabled={disabled ? '' : undefined}
      className={
        cx(!unstyled && 'kumi-panel-handle', slotClassName, handleProps?.className) || undefined
      }
      style={handleProps?.style}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handleLostPointerCapture}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
    >
      <span
        aria-hidden="true"
        data-slot="handle-indicator"
        className={cx(!unstyled && 'kumi-panel-handle-indicator') || undefined}
      />
    </div>
  )
}

function stripHandledProps(
  props: Omit<PanelHandleProps, 'disabled'> | undefined
): HTMLAttributes<HTMLDivElement> {
  if (!props) return {}
  const {
    ref: _ref,
    className: _className,
    style: _style,
    onPointerDown: _pd,
    onPointerMove: _pm,
    onPointerUp: _pu,
    onPointerCancel: _pc,
    onLostPointerCapture: _lpc,
    onDoubleClick: _dc,
    onKeyDown: _kd,
    ...rest
  } = props
  return rest
}
