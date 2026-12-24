// Collapsible and pointer/keyboard-resizable workbench sidebar panel supporting LTR and RTL layouts.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode
} from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, hasRenderableNode } from '../../utils/index.js'
import { useWorkbenchContext } from './context.js'
import type { WorkbenchSidebarLabels, WorkbenchSidebarProps } from './types.js'

const DEFAULT_SIDEBAR_WIDTH = 240
const DEFAULT_MIN_WIDTH = 180
const DEFAULT_MAX_WIDTH = 420
const KEYBOARD_STEP = 16
const KEYBOARD_LARGE_STEP = 48

export const DEFAULT_WORKBENCH_SIDEBAR_LABELS: WorkbenchSidebarLabels = {
  sidebar: 'Sidebar',
  resizeHandle: 'Resize sidebar'
}

export function WorkbenchSidebar({
  open = true,
  width: controlledWidth,
  defaultWidth = DEFAULT_SIDEBAR_WIDTH,
  onWidthChange,
  minWidth = DEFAULT_MIN_WIDTH,
  maxWidth = DEFAULT_MAX_WIDTH,
  resizable = true,
  header,
  footer,
  children,
  ariaLabel,
  resizeLabel,
  labels,
  unstyled: propUnstyled,
  className,
  classNames,
  style,
  ref,
  ...rest
}: WorkbenchSidebarProps): ReactNode {
  const { dir } = useKumi()
  const shellContext = useWorkbenchContext()
  const unstyled = propUnstyled ?? shellContext.unstyled

  const resolvedAriaLabel =
    rest['aria-label'] ?? ariaLabel ?? labels?.sidebar ?? DEFAULT_WORKBENCH_SIDEBAR_LABELS.sidebar
  const resolvedResizeLabel =
    resizeLabel ?? labels?.resizeHandle ?? DEFAULT_WORKBENCH_SIDEBAR_LABELS.resizeHandle

  const isOpen = open
  const hasHeader = hasRenderableNode(header)
  const hasFooter = hasRenderableNode(footer)

  const [uncontrolledWidth, setUncontrolledWidth] = useState<number>(() =>
    clamp(defaultWidth, minWidth, maxWidth)
  )
  const currentWidth = clamp(
    controlledWidth !== undefined ? controlledWidth : uncontrolledWidth,
    minWidth,
    maxWidth
  )

  const [resizing, setResizing] = useState(false)
  const resizeHandleRef = useRef<HTMLDivElement | null>(null)
  const dragStateRef = useRef<{
    readonly pointerId: number
    readonly startX: number
    readonly startWidth: number
    readonly dirMultiplier: 1 | -1
  } | null>(null)

  const commitWidth = useCallback(
    (next: number) => {
      const clamped = Math.round(clamp(next, minWidth, maxWidth))
      if (controlledWidth === undefined) {
        setUncontrolledWidth(clamped)
      }
      onWidthChange?.(clamped)
    },
    [controlledWidth, maxWidth, minWidth, onWidthChange]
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

  // Clear active resize state if sidebar closes or resizing is disabled mid-drag.
  useEffect(() => {
    if (isOpen && resizable) return
    const drag = dragStateRef.current
    if (!drag) return
    dragStateRef.current = null
    setResizing(false)
    releaseDragCapture(resizeHandleRef.current, drag.pointerId)
  }, [isOpen, releaseDragCapture, resizable])

  // Clear active resize state on unmount.
  useEffect(() => {
    return () => {
      const drag = dragStateRef.current
      if (!drag) return
      dragStateRef.current = null
      releaseDragCapture(resizeHandleRef.current, drag.pointerId)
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
      releaseDragCapture(resizeHandleRef.current, drag.pointerId)
      commitWidthRef.current(drag.startWidth)
    }
    const handleWindowBlur = () => {
      const drag = dragStateRef.current
      if (!drag) return
      dragStateRef.current = null
      setResizing(false)
      releaseDragCapture(resizeHandleRef.current, drag.pointerId)
      commitWidthRef.current(drag.startWidth)
    }
    window.addEventListener('keydown', handleWindowKeyDown, true)
    window.addEventListener('blur', handleWindowBlur)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown, true)
      window.removeEventListener('blur', handleWindowBlur)
    }
  }, [releaseDragCapture, resizing])

  const handleResizePointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!resizable || event.button !== 0 || dragStateRef.current !== null) return
      event.preventDefault()
      const isRtl = isElementRtl(event.currentTarget, dir)

      dragStateRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: currentWidth,
        dirMultiplier: isRtl ? -1 : 1
      }
      setResizing(true)
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // Why: jsdom and synthetic pointer events do not support setPointerCapture.
      }
    },
    [currentWidth, dir, resizable]
  )

  const handleResizePointerMove = useCallback(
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

  const handleResizePointerCancel = useCallback(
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

  const handleResizeKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (!resizable) return
      const step = event.shiftKey ? KEYBOARD_LARGE_STEP : KEYBOARD_STEP
      const dirMultiplier = isElementRtl(event.currentTarget, dir) ? -1 : 1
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
          commitWidth(minWidth)
          break
        case 'End':
          event.preventDefault()
          commitWidth(maxWidth)
          break
        default:
          break
      }
    },
    [commitWidth, currentWidth, dir, maxWidth, minWidth, resizable]
  )

  const mergedStyle: CSSProperties = {
    ...style,
    width: isOpen ? `${currentWidth}px` : undefined
  }

  return (
    <aside
      {...rest}
      ref={ref}
      hidden={!isOpen}
      inert={!isOpen || undefined}
      aria-label={resolvedAriaLabel}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="sidebar"
      data-state={isOpen ? 'open' : 'closed'}
      data-resizing={resizing ? '' : undefined}
      style={mergedStyle}
      className={
        cx(!unstyled && 'kumi-workbench-sidebar', classNames?.root, className) || undefined
      }
    >
      {hasHeader ? (
        <div
          data-slot="sidebar-header"
          className={
            cx(!unstyled && 'kumi-workbench-sidebar-header', classNames?.header) || undefined
          }
        >
          {header}
        </div>
      ) : null}

      <div
        data-slot="sidebar-body"
        className={cx(!unstyled && 'kumi-workbench-sidebar-body', classNames?.body) || undefined}
      >
        {children}
      </div>

      {hasFooter ? (
        <div
          data-slot="sidebar-footer"
          className={
            cx(!unstyled && 'kumi-workbench-sidebar-footer', classNames?.footer) || undefined
          }
        >
          {footer}
        </div>
      ) : null}

      {resizable && isOpen ? (
        <div
          ref={resizeHandleRef}
          role="separator"
          aria-orientation="vertical"
          aria-label={resolvedResizeLabel}
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={currentWidth}
          tabIndex={0}
          data-slot="sidebar-resize-handle"
          data-resizing={resizing ? '' : undefined}
          className={
            cx(!unstyled && 'kumi-workbench-sidebar-resize', classNames?.resizeHandle) || undefined
          }
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={finishResize}
          onPointerCancel={handleResizePointerCancel}
          onLostPointerCapture={finishResize}
          onKeyDown={handleResizeKeyDown}
          onDoubleClick={() => {
            commitWidth(defaultWidth)
          }}
        />
      ) : null}
    </aside>
  )
}

function isElementRtl(el: HTMLElement | null, fallbackDir: 'ltr' | 'rtl'): boolean {
  if (el && typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(el).direction
    if (computed === 'rtl') return true
    if (computed === 'ltr') return false
  }
  return fallbackDir === 'rtl'
}
