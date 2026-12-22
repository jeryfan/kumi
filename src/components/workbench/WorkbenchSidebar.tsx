// Collapsible and pointer/keyboard-resizable workbench sidebar panel supporting LTR and RTL layouts.
import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode
} from 'react'
import { useKumi } from '../../provider/KumiProvider.js'
import { clamp, cx } from '../../utils/index.js'
import { useWorkbenchContext } from './context.js'
import type { WorkbenchSidebarProps } from './types.js'

const DEFAULT_SIDEBAR_WIDTH = 240
const DEFAULT_MIN_WIDTH = 180
const DEFAULT_MAX_WIDTH = 420
const KEYBOARD_STEP = 16
const KEYBOARD_FINE_STEP = 4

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
  ariaLabel = 'Sidebar',
  resizeLabel = 'Resize sidebar',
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

  const isOpen = open

  const [uncontrolledWidth, setUncontrolledWidth] = useState<number>(() =>
    clamp(defaultWidth, minWidth, maxWidth)
  )
  const currentWidth = clamp(
    controlledWidth !== undefined ? controlledWidth : uncontrolledWidth,
    minWidth,
    maxWidth
  )

  const [resizing, setResizing] = useState(false)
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

  const handleResizePointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!resizable || event.button !== 0) return
      event.preventDefault()
      const computedDir =
        typeof getComputedStyle === 'function'
          ? getComputedStyle(event.currentTarget).direction
          : dir
      const isRtl = computedDir === 'rtl' || dir === 'rtl'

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
      const delta = (event.clientX - drag.startX) * drag.dirMultiplier
      commitWidth(drag.startWidth + delta)
    },
    [commitWidth]
  )

  const finishResize = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragStateRef.current = null
    setResizing(false)
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Why: jsdom and synthetic pointer events do not support releasePointerCapture.
    }
  }, [])

  const handleResizeKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (!resizable) return
      const step = event.shiftKey ? KEYBOARD_FINE_STEP : KEYBOARD_STEP
      const dirMultiplier = dir === 'rtl' ? -1 : 1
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
      aria-label={ariaLabel}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="sidebar"
      data-state={isOpen ? 'open' : 'closed'}
      data-resizing={resizing ? '' : undefined}
      style={mergedStyle}
      className={
        cx(!unstyled && 'kumi-workbench-sidebar', className, classNames?.root) || undefined
      }
    >
      {header ? (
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

      {footer ? (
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
          role="separator"
          aria-orientation="vertical"
          aria-label={resizeLabel}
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
          onPointerCancel={finishResize}
          onKeyDown={handleResizeKeyDown}
          onDoubleClick={() => {
            commitWidth(defaultWidth)
          }}
        />
      ) : null}
    </aside>
  )
}
