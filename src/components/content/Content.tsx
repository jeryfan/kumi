// High-level workspace Content container supporting normal surface props and opt-in advanced capabilities (context menu, 4-edge resize, shadow, scroll shadows, loading, maximize, file drop).
import { Loader2, Upload } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import { ContextMenuAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx } from '../../utils/index.js'
import { ContentContext } from './context.js'
import type {
  ContentContextValue,
  ContentLabels,
  ContentProps,
  ContentResizeEdge,
  ContentSize
} from './types.js'

const ALL_RESIZE_EDGES: readonly ContentResizeEdge[] = ['top', 'right', 'bottom', 'left']
const KEYBOARD_RESIZE_STEP = 12
const KEYBOARD_RESIZE_STEP_LARGE = 40

const DEFAULT_CONTENT_LABELS: ContentLabels = {
  loading: 'Loading...',
  dropFiles: 'Drop files here',
  contextMenu: 'Content actions',
  resizeHandle: (edge: ContentResizeEdge) => `Resize ${edge} edge`
}

interface ResizeGesture {
  readonly pointerId: number
  readonly edge: ContentResizeEdge
  readonly startX: number
  readonly startY: number
  readonly startWidth: number
  readonly startHeight: number
}

function resolveResizeEdges(resizable: ContentProps['resizable']): readonly ContentResizeEdge[] {
  if (!resizable) return []
  if (resizable === true) return ALL_RESIZE_EDGES
  const unique: ContentResizeEdge[] = []
  for (const edge of resizable) {
    if (
      (edge === 'top' || edge === 'right' || edge === 'bottom' || edge === 'left') &&
      !unique.includes(edge)
    ) {
      unique.push(edge)
    }
  }
  return unique
}

function isFileDragEvent(event: DragEvent<HTMLDivElement>): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  return Array.from(types).includes('Files')
}

export function Content({
  surface = 'default',
  padding = 'none',
  radius = 'none',
  shadow = 'none',
  bordered = false,
  scrollable = true,
  maxWidth,
  header,
  footer,
  active = false,
  contextMenuItems,
  getContextMenuItems,
  resizable = false,
  width: controlledWidth,
  defaultWidth,
  onWidthChange,
  height: controlledHeight,
  defaultHeight,
  onHeightChange,
  minWidth = 120,
  maxResizeWidth,
  minHeight = 80,
  maxResizeHeight,
  onResize,
  onResizeEnd,
  scrollShadow = false,
  loading = false,
  loadingOverlay,
  maximizable = false,
  maximized: controlledMaximized,
  defaultMaximized = false,
  onMaximizedChange,
  onFileDrop,
  dropOverlay,
  labels: labelOverrides,
  unstyled = false,
  classNames,
  className,
  style,
  ref,
  children,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  ...rest
}: ContentProps): ReactNode {
  const { dir } = useKumi()
  const labels = useMemo<ContentLabels>(
    () =>
      labelOverrides ? { ...DEFAULT_CONTENT_LABELS, ...labelOverrides } : DEFAULT_CONTENT_LABELS,
    [labelOverrides]
  )

  const rootElRef = useRef<HTMLDivElement | null>(null)
  const bodyElRef = useRef<HTMLDivElement | null>(null)
  const gestureRef = useRef<ResizeGesture | null>(null)
  const latestSizeRef = useRef<ContentSize>({})
  const dragDepthRef = useRef(0)

  const [uncontrolledWidth, setUncontrolledWidth] = useState<number | undefined>(defaultWidth)
  const [uncontrolledHeight, setUncontrolledHeight] = useState<number | undefined>(defaultHeight)
  const [uncontrolledMaximized, setUncontrolledMaximized] = useState<boolean>(defaultMaximized)
  const [resizingEdge, setResizingEdge] = useState<ContentResizeEdge | null>(null)
  const [dropActive, setDropActive] = useState<boolean>(false)
  const [scrollEdge, setScrollEdge] = useState<{
    readonly top: boolean
    readonly bottom: boolean
  }>({ top: false, bottom: false })

  const currentWidth = controlledWidth !== undefined ? controlledWidth : uncontrolledWidth
  const currentHeight = controlledHeight !== undefined ? controlledHeight : uncontrolledHeight
  const currentMaximized =
    maximizable && (controlledMaximized !== undefined ? controlledMaximized : uncontrolledMaximized)

  const resizeEdges = useMemo(
    () => (currentMaximized ? [] : resolveResizeEdges(resizable)),
    [currentMaximized, resizable]
  )

  const hasContextMenu = Boolean(
    (contextMenuItems !== undefined && contextMenuItems.length > 0) ||
    getContextMenuItems !== undefined
  )

  const setMergedRef = useCallback(
    (node: HTMLDivElement | null) => {
      rootElRef.current = node
      if (typeof ref === 'function') {
        ref(node)
      } else if (ref && 'current' in ref) {
        // Why: React 19 RefObject allows mutating `.current` when forwarding external ref objects.
        ;(ref as { current: HTMLDivElement | null }).current = node
      }
    },
    [ref]
  )

  const setMaximized = useCallback(
    (next: boolean) => {
      if (!maximizable) return
      if (controlledMaximized === undefined) {
        setUncontrolledMaximized(next)
      }
      onMaximizedChange?.(next)
    },
    [controlledMaximized, maximizable, onMaximizedChange]
  )

  const toggleMaximized = useCallback(() => {
    setMaximized(!currentMaximized)
  }, [currentMaximized, setMaximized])

  // Allow pressing Escape to restore a maximized Content container.
  useEffect(() => {
    if (!currentMaximized) return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setMaximized(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [currentMaximized, setMaximized])

  // Track scroll boundary shadows only when `scrollShadow` and `scrollable` are enabled.
  useEffect(() => {
    if (!scrollShadow || !scrollable) {
      setScrollEdge((prev) => (prev.top || prev.bottom ? { top: false, bottom: false } : prev))
      return
    }
    const el = bodyElRef.current
    if (!el) return

    const updateEdges = () => {
      const top = el.scrollTop > 2
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2
      setScrollEdge((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }))
    }

    updateEdges()
    el.addEventListener('scroll', updateEdges, { passive: true })
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateEdges)
      observer.observe(el)
    }
    return () => {
      el.removeEventListener('scroll', updateEdges)
      observer?.disconnect()
    }
  }, [scrollShadow, scrollable])

  const clampWidth = useCallback(
    (raw: number): number => {
      const upper =
        maxResizeWidth !== undefined ? Math.max(minWidth, maxResizeWidth) : Number.POSITIVE_INFINITY
      return Math.round(clamp(raw, minWidth, upper))
    },
    [maxResizeWidth, minWidth]
  )

  const clampHeight = useCallback(
    (raw: number): number => {
      const upper =
        maxResizeHeight !== undefined
          ? Math.max(minHeight, maxResizeHeight)
          : Number.POSITIVE_INFINITY
      return Math.round(clamp(raw, minHeight, upper))
    },
    [maxResizeHeight, minHeight]
  )

  const applyResizedDimension = useCallback(
    (
      edge: ContentResizeEdge,
      nextWidth: number | undefined,
      nextHeight: number | undefined
    ): ContentSize => {
      let resolvedWidth = currentWidth
      let resolvedHeight = currentHeight

      if (nextWidth !== undefined) {
        resolvedWidth = clampWidth(nextWidth)
        if (controlledWidth === undefined) {
          setUncontrolledWidth(resolvedWidth)
        }
        onWidthChange?.(resolvedWidth)
      }
      if (nextHeight !== undefined) {
        resolvedHeight = clampHeight(nextHeight)
        if (controlledHeight === undefined) {
          setUncontrolledHeight(resolvedHeight)
        }
        onHeightChange?.(resolvedHeight)
      }

      const nextSize: ContentSize = {
        ...(resolvedWidth !== undefined ? { width: resolvedWidth } : undefined),
        ...(resolvedHeight !== undefined ? { height: resolvedHeight } : undefined)
      }
      latestSizeRef.current = nextSize
      onResize?.(nextSize, edge)
      return nextSize
    },
    [
      clampHeight,
      clampWidth,
      controlledHeight,
      controlledWidth,
      currentHeight,
      currentWidth,
      onHeightChange,
      onResize,
      onWidthChange
    ]
  )

  const handleResizePointerDown = useCallback(
    (edge: ContentResizeEdge, event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()

      const rootEl = rootElRef.current
      const rect = rootEl?.getBoundingClientRect()
      const startWidth = currentWidth ?? Math.round(rect?.width ?? minWidth)
      const startHeight = currentHeight ?? Math.round(rect?.height ?? minHeight)

      gestureRef.current = {
        pointerId: event.pointerId,
        edge,
        startX: event.clientX,
        startY: event.clientY,
        startWidth,
        startHeight
      }
      latestSizeRef.current = { width: startWidth, height: startHeight }
      setResizingEdge(edge)

      if (typeof event.currentTarget.setPointerCapture === 'function') {
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Why: Synthetic jsdom pointer events may lack an active pointer ID for capture.
        }
      }
    },
    [currentHeight, currentWidth, minHeight, minWidth]
  )

  const handleResizePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) return
      event.preventDefault()

      const dx = event.clientX - gesture.startX
      const dy = event.clientY - gesture.startY
      const dirSign = dir === 'rtl' ? -1 : 1

      if (gesture.edge === 'right') {
        applyResizedDimension(gesture.edge, gesture.startWidth + dx * dirSign, undefined)
      } else if (gesture.edge === 'left') {
        applyResizedDimension(gesture.edge, gesture.startWidth - dx * dirSign, undefined)
      } else if (gesture.edge === 'bottom') {
        applyResizedDimension(gesture.edge, undefined, gesture.startHeight + dy)
      } else {
        applyResizedDimension(gesture.edge, undefined, gesture.startHeight - dy)
      }
    },
    [applyResizedDimension, dir]
  )

  const finishResizeGesture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) return
      gestureRef.current = null
      setResizingEdge(null)
      if (typeof event.currentTarget.releasePointerCapture === 'function') {
        try {
          event.currentTarget.releasePointerCapture(event.pointerId)
        } catch {
          // Why: Pointer capture may already have been released on pointercancel or unmount.
        }
      }
      onResizeEnd?.(latestSizeRef.current, gesture.edge)
    },
    [onResizeEnd]
  )

  const handleResizeKeyDown = useCallback(
    (edge: ContentResizeEdge, event: KeyboardEvent<HTMLDivElement>) => {
      const step = event.shiftKey ? KEYBOARD_RESIZE_STEP_LARGE : KEYBOARD_RESIZE_STEP
      const rootEl = rootElRef.current
      const rect = rootEl?.getBoundingClientRect()
      const baseWidth = currentWidth ?? Math.round(rect?.width ?? minWidth)
      const baseHeight = currentHeight ?? Math.round(rect?.height ?? minHeight)
      const isHorizontal = edge === 'left' || edge === 'right'
      const dirSign = dir === 'rtl' ? -1 : 1

      if (isHorizontal && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
        event.preventDefault()
        const rawDelta = (event.key === 'ArrowRight' ? step : -step) * dirSign
        const delta = edge === 'right' ? rawDelta : -rawDelta
        const nextSize = applyResizedDimension(edge, baseWidth + delta, undefined)
        onResizeEnd?.(nextSize, edge)
      } else if (!isHorizontal && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault()
        const rawDelta = event.key === 'ArrowDown' ? step : -step
        const delta = edge === 'bottom' ? rawDelta : -rawDelta
        const nextSize = applyResizedDimension(edge, undefined, baseHeight + delta)
        onResizeEnd?.(nextSize, edge)
      }
    },
    [applyResizedDimension, currentHeight, currentWidth, dir, minHeight, minWidth, onResizeEnd]
  )

  const handleDragEnter = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      onDragEnter?.(event)
      if (!onFileDrop || !isFileDragEvent(event)) return
      event.preventDefault()
      dragDepthRef.current += 1
      setDropActive(true)
    },
    [onDragEnter, onFileDrop]
  )

  const handleDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      onDragOver?.(event)
      if (!onFileDrop || !isFileDragEvent(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    },
    [onDragOver, onFileDrop]
  )

  const handleDragLeave = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      onDragLeave?.(event)
      if (!onFileDrop) return
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
      if (dragDepthRef.current === 0) {
        setDropActive(false)
      }
    },
    [onDragLeave, onFileDrop]
  )

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      onDrop?.(event)
      if (!onFileDrop) return
      dragDepthRef.current = 0
      setDropActive(false)
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (files.length === 0) return
      event.preventDefault()
      onFileDrop(files)
    },
    [onDrop, onFileDrop]
  )

  const resolveContextMenu = useCallback(() => {
    if (getContextMenuItems) {
      return getContextMenuItems()
    }
    return contextMenuItems ?? []
  }, [contextMenuItems, getContextMenuItems])

  const contextValue = useMemo<ContentContextValue>(
    () => ({
      surface,
      active,
      loading,
      maximized: currentMaximized,
      setMaximized,
      toggleMaximized,
      width: currentWidth,
      height: currentHeight,
      unstyled
    }),
    [
      active,
      currentHeight,
      currentMaximized,
      currentWidth,
      loading,
      setMaximized,
      surface,
      toggleMaximized,
      unstyled
    ]
  )

  const mergedStyle = useMemo<CSSProperties | undefined>(() => {
    if (currentMaximized || (currentWidth === undefined && currentHeight === undefined)) {
      return style
    }
    return {
      ...style,
      ...(currentWidth !== undefined ? { width: `${currentWidth}px`, flexShrink: 0 } : undefined),
      ...(currentHeight !== undefined ? { height: `${currentHeight}px`, flexShrink: 0 } : undefined)
    }
  }, [currentHeight, currentMaximized, currentWidth, style])

  const innerStyle = useMemo<CSSProperties | undefined>(() => {
    if (maxWidth === undefined) return undefined
    return {
      maxWidth: typeof maxWidth === 'number' ? `${maxWidth}px` : maxWidth
    }
  }, [maxWidth])

  const rootElement = (
    <div
      {...rest}
      ref={setMergedRef}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="root"
      data-surface={surface}
      data-padding={padding}
      data-radius={radius}
      data-shadow={shadow}
      data-bordered={bordered ? '' : undefined}
      data-scrollable={scrollable ? '' : undefined}
      data-active={active ? '' : undefined}
      data-loading={loading ? '' : undefined}
      data-maximized={currentMaximized ? '' : undefined}
      data-resizing={resizingEdge ?? undefined}
      data-drop-active={dropActive ? '' : undefined}
      data-scroll-top={scrollShadow && scrollEdge.top ? '' : undefined}
      data-scroll-bottom={scrollShadow && scrollEdge.bottom ? '' : undefined}
      style={mergedStyle}
      className={cx(!unstyled && 'kumi-content', classNames?.root, className) || undefined}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {header !== undefined && header !== null ? (
        <div
          data-slot="header"
          className={cx(!unstyled && 'kumi-content-header', classNames?.header) || undefined}
        >
          {header}
        </div>
      ) : null}

      <div
        data-slot="body-shell"
        className={cx(!unstyled && 'kumi-content-body-shell') || undefined}
      >
        <div
          ref={bodyElRef}
          data-slot="body"
          inert={loading ? true : undefined}
          className={cx(!unstyled && 'kumi-content-body', classNames?.body) || undefined}
        >
          {maxWidth !== undefined ? (
            <div
              data-slot="inner"
              style={innerStyle}
              className={cx(!unstyled && 'kumi-content-inner', classNames?.inner) || undefined}
            >
              {children}
            </div>
          ) : (
            children
          )}
        </div>

        {loading ? (
          <div
            role="status"
            aria-live="polite"
            data-slot="loading"
            className={cx(!unstyled && 'kumi-content-loading', classNames?.loading) || undefined}
          >
            {loadingOverlay ?? (
              <span className={cx(!unstyled && 'kumi-content-loading-pill') || undefined}>
                <Loader2
                  size={14}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-content-spinner') || undefined}
                />
                <span>{labels.loading}</span>
              </span>
            )}
          </div>
        ) : null}

        {dropActive ? (
          <div
            aria-live="polite"
            data-slot="dropOverlay"
            className={
              cx(!unstyled && 'kumi-content-drop-overlay', classNames?.dropOverlay) || undefined
            }
          >
            {dropOverlay ?? (
              <div className={cx(!unstyled && 'kumi-content-drop-card') || undefined}>
                <Upload size={18} aria-hidden="true" />
                <span>{labels.dropFiles}</span>
              </div>
            )}
          </div>
        ) : null}
      </div>

      {footer !== undefined && footer !== null ? (
        <div
          data-slot="footer"
          className={cx(!unstyled && 'kumi-content-footer', classNames?.footer) || undefined}
        >
          {footer}
        </div>
      ) : null}

      {resizeEdges.map((edge) => {
        const isHorizontal = edge === 'left' || edge === 'right'
        return (
          <div
            key={edge}
            role="separator"
            tabIndex={0}
            aria-label={labels.resizeHandle(edge)}
            aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
            aria-valuemin={isHorizontal ? minWidth : minHeight}
            aria-valuemax={isHorizontal ? maxResizeWidth : maxResizeHeight}
            aria-valuenow={isHorizontal ? currentWidth : currentHeight}
            data-slot="resizeHandle"
            data-edge={edge}
            data-active={resizingEdge === edge ? '' : undefined}
            className={
              cx(
                !unstyled && 'kumi-content-resize-handle',
                !unstyled && `kumi-content-resize-${edge}`,
                classNames?.resizeHandle
              ) || undefined
            }
            onPointerDown={(event) => handleResizePointerDown(edge, event)}
            onPointerMove={handleResizePointerMove}
            onPointerUp={finishResizeGesture}
            onPointerCancel={finishResizeGesture}
            onKeyDown={(event) => handleResizeKeyDown(edge, event)}
          />
        )
      })}
    </div>
  )

  return (
    <ContentContext value={contextValue}>
      {hasContextMenu ? (
        <ContextMenuAdapter
          getItems={resolveContextMenu}
          unstyled={unstyled}
          ariaLabel={labels.contextMenu}
        >
          {rootElement}
        </ContextMenuAdapter>
      ) : (
        rootElement
      )}
    </ContentContext>
  )
}
