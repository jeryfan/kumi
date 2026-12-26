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
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import {
  ContextMenuAdapter,
  useIsomorphicLayoutEffect,
  VISUALLY_HIDDEN_STYLE,
  type AdapterVirtualAnchor
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, hasRenderableNode, mergeRefs } from '../../utils/index.js'
import { ContentContext } from './context.js'
import type {
  ContentContextValue,
  ContentLabels,
  ContentMenuItem,
  ContentProps,
  ContentResizeEdge,
  ContentSize
} from './types.js'

const ALL_RESIZE_EDGES: readonly ContentResizeEdge[] = ['top', 'right', 'bottom', 'left']
const KEYBOARD_RESIZE_STEP = 12
const KEYBOARD_RESIZE_STEP_LARGE = 40

export const DEFAULT_CONTENT_LABELS: ContentLabels = {
  loading: 'Loading...',
  dropFiles: 'Drop files here',
  contextMenu: 'Content actions',
  resizeHandle: (edge: ContentResizeEdge) => `Resize ${edge} edge`
}

interface DragBounds {
  readonly minWidth: number
  readonly maxWidth: number
  readonly minHeight: number
  readonly maxHeight: number
}

interface ResizeGesture {
  readonly pointerId: number
  readonly edge: ContentResizeEdge
  readonly startX: number
  readonly startY: number
  readonly startWidth: number
  readonly startHeight: number
  readonly initialWidth: number | undefined
  readonly initialHeight: number | undefined
  readonly bounds: DragBounds
}

interface ActiveContextMenuState {
  readonly anchor: AdapterVirtualAnchor
  readonly items: readonly ContentMenuItem[]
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
  loadingContent,
  maximizable = false,
  maximized: controlledMaximized,
  defaultMaximized = false,
  onMaximizedChange,
  onFileDrop,
  dropContent,
  labels: labelOverrides,
  unstyled = false,
  classNames,
  className,
  style,
  ref,
  children,
  onContextMenu,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  ...rest
}: ContentProps): ReactNode {
  const { density } = useKumi()
  const labels = useMemo<ContentLabels>(
    () =>
      labelOverrides ? { ...DEFAULT_CONTENT_LABELS, ...labelOverrides } : DEFAULT_CONTENT_LABELS,
    [labelOverrides]
  )

  const rootElRef = useRef<HTMLDivElement | null>(null)
  const bodyElRef = useRef<HTMLDivElement | null>(null)
  const innerElRef = useRef<HTMLDivElement | null>(null)
  const activeHandleElRef = useRef<HTMLDivElement | null>(null)
  const gestureRef = useRef<ResizeGesture | null>(null)
  const latestSizeRef = useRef<ContentSize>({})
  const onResizeEndRef = useRef(onResizeEnd)
  useIsomorphicLayoutEffect(() => {
    onResizeEndRef.current = onResizeEnd
  }, [onResizeEnd])

  const [uncontrolledWidth, setUncontrolledWidth] = useState<number | undefined>(defaultWidth)
  const [uncontrolledHeight, setUncontrolledHeight] = useState<number | undefined>(defaultHeight)
  const [uncontrolledMaximized, setUncontrolledMaximized] = useState<boolean>(defaultMaximized)
  const [resizingEdge, setResizingEdge] = useState<ContentResizeEdge | null>(null)
  const [dropActive, setDropActive] = useState<boolean>(false)
  const [contextMenuState, setContextMenuState] = useState<ActiveContextMenuState | null>(null)
  const [measuredSize, setMeasuredSize] = useState<{
    readonly width: number
    readonly height: number
  }>({ width: 0, height: 0 })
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

  const hasHeader = hasRenderableNode(header)
  const hasFooter = hasRenderableNode(footer)
  const hasContextMenu = Boolean(
    (contextMenuItems !== undefined && contextMenuItems.length > 0) ||
    getContextMenuItems !== undefined
  )

  const setMergedRef = useMemo(() => mergeRefs<HTMLDivElement>(rootElRef, ref), [ref])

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

  const releaseResizeCapture = useCallback((el: HTMLDivElement | null, pointerId: number) => {
    if (el && typeof el.releasePointerCapture === 'function') {
      try {
        el.releasePointerCapture(pointerId)
      } catch {
        // Why: Pointer capture may already have been released or unsupported on synthetic jsdom events.
      }
    }
  }, [])

  const cancelActiveResize = useCallback(
    (handleEl: HTMLDivElement | null) => {
      const gesture = gestureRef.current
      if (!gesture) return
      gestureRef.current = null
      activeHandleElRef.current = null
      setResizingEdge(null)
      releaseResizeCapture(handleEl, gesture.pointerId)

      const isHorizontal = gesture.edge === 'left' || gesture.edge === 'right'
      const restoredWidth = isHorizontal ? gesture.initialWidth : currentWidth
      const restoredHeight = isHorizontal ? currentHeight : gesture.initialHeight
      const restored: ContentSize = {
        ...(restoredWidth !== undefined ? { width: restoredWidth } : undefined),
        ...(restoredHeight !== undefined ? { height: restoredHeight } : undefined)
      }
      latestSizeRef.current = restored

      if (isHorizontal) {
        if (controlledWidth === undefined) {
          setUncontrolledWidth(gesture.initialWidth)
        }
        if (gesture.initialWidth !== undefined) {
          onWidthChange?.(gesture.initialWidth)
        }
      } else {
        if (controlledHeight === undefined) {
          setUncontrolledHeight(gesture.initialHeight)
        }
        if (gesture.initialHeight !== undefined) {
          onHeightChange?.(gesture.initialHeight)
        }
      }

      onResize?.(restored, gesture.edge)
      onResizeEndRef.current?.(restored, gesture.edge)
    },
    [
      controlledHeight,
      controlledWidth,
      currentHeight,
      currentWidth,
      onHeightChange,
      onResize,
      onWidthChange,
      releaseResizeCapture
    ]
  )

  const finishActiveResize = useCallback(
    (handleEl: HTMLDivElement | null) => {
      const gesture = gestureRef.current
      if (!gesture) return
      gestureRef.current = null
      activeHandleElRef.current = null
      setResizingEdge(null)
      releaseResizeCapture(handleEl, gesture.pointerId)
      onResizeEndRef.current?.(latestSizeRef.current, gesture.edge)
    },
    [releaseResizeCapture]
  )

  // Allow Escape (capture) and window blur to cancel an active resize cleanly.
  useEffect(() => {
    if (resizingEdge === null) return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (!gestureRef.current) return
      event.preventDefault()
      event.stopPropagation()
      cancelActiveResize(activeHandleElRef.current)
    }
    const handleWindowBlur = () => {
      if (!gestureRef.current) return
      cancelActiveResize(activeHandleElRef.current)
    }
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('blur', handleWindowBlur)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('blur', handleWindowBlur)
    }
  }, [cancelActiveResize, resizingEdge])

  // Escape restores a maximized Content container when no visible popup or deeper maximized descendant claims it.
  useEffect(() => {
    if (!currentMaximized) return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (gestureRef.current) return
      if (hasVisibleBlockingPopup()) return
      if (rootElRef.current?.querySelector('[data-maximized]') !== null) return
      event.preventDefault()
      setMaximized(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [currentMaximized, setMaximized])

  // Guarantee OS file drop overlay clears even if drag leaves the browser window or drops elsewhere.
  useEffect(() => {
    if (!dropActive) return
    const clearDrop = () => {
      setDropActive(false)
    }
    window.addEventListener('drop', clearDrop)
    window.addEventListener('dragend', clearDrop)
    return () => {
      window.removeEventListener('drop', clearDrop)
      window.removeEventListener('dragend', clearDrop)
    }
  }, [dropActive])

  useEffect(() => {
    if (!onFileDrop && dropActive) {
      setDropActive(false)
    }
  }, [dropActive, onFileDrop])

  useEffect(() => {
    if (!hasContextMenu && contextMenuState !== null) {
      setContextMenuState(null)
    }
  }, [contextMenuState, hasContextMenu])

  // Finish any active resize gesture if resizing is disabled or the container maximizes mid-drag.
  useEffect(() => {
    const gesture = gestureRef.current
    if (!gesture || resizeEdges.includes(gesture.edge)) return
    finishActiveResize(activeHandleElRef.current)
  }, [finishActiveResize, resizeEdges])

  // Clean up any active resize gesture on unmount.
  useEffect(() => {
    return () => {
      const gesture = gestureRef.current
      if (!gesture) return
      gestureRef.current = null
      const handleEl = activeHandleElRef.current
      activeHandleElRef.current = null
      if (handleEl && typeof handleEl.releasePointerCapture === 'function') {
        try {
          handleEl.releasePointerCapture(gesture.pointerId)
        } catch {
          // Why: Handle element may be detached or lack active pointer capture on unmount.
        }
      }
      onResizeEndRef.current?.(latestSizeRef.current, gesture.edge)
    }
  }, [])

  // Measure auto-sized root box when resize handles are present so separator aria-valuenow is always numeric.
  useEffect(() => {
    if (resizeEdges.length === 0) return
    const el = rootElRef.current
    if (!el) return
    const syncMeasured = () => {
      const rect = el.getBoundingClientRect()
      const nextWidth = Math.round(el.offsetWidth || rect.width)
      const nextHeight = Math.round(el.offsetHeight || rect.height)
      setMeasuredSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      )
    }
    syncMeasured()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncMeasured)
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [resizeEdges.length])

  // Track scroll boundary shadows (observing both body and inner content wrapper for async child growth).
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
      if (innerElRef.current) {
        observer.observe(innerElRef.current)
      }
    }
    return () => {
      el.removeEventListener('scroll', updateEdges)
      observer?.disconnect()
    }
  }, [maxWidth, padding, scrollShadow, scrollable])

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
      nextHeight: number | undefined,
      bounds?: DragBounds
    ): ContentSize => {
      let resolvedWidth = currentWidth
      let resolvedHeight = currentHeight

      if (nextWidth !== undefined) {
        resolvedWidth = bounds
          ? Math.round(clamp(nextWidth, bounds.minWidth, bounds.maxWidth))
          : clampWidth(nextWidth)
        if (controlledWidth === undefined) {
          setUncontrolledWidth(resolvedWidth)
        }
        onWidthChange?.(resolvedWidth)
      }
      if (nextHeight !== undefined) {
        resolvedHeight = bounds
          ? Math.round(clamp(nextHeight, bounds.minHeight, bounds.maxHeight))
          : clampHeight(nextHeight)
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
      if (gestureRef.current !== null) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()

      const rootEl = rootElRef.current
      const rect = rootEl?.getBoundingClientRect()
      const startWidth = currentWidth ?? Math.round(rect?.width ?? minWidth)
      const startHeight = currentHeight ?? Math.round(rect?.height ?? minHeight)
      const bounds = resolveDragBounds(rootEl, minWidth, maxResizeWidth, minHeight, maxResizeHeight)

      gestureRef.current = {
        pointerId: event.pointerId,
        edge,
        startX: event.clientX,
        startY: event.clientY,
        startWidth,
        startHeight,
        initialWidth: currentWidth,
        initialHeight: currentHeight,
        bounds
      }
      activeHandleElRef.current = event.currentTarget
      latestSizeRef.current = {
        ...(currentWidth !== undefined ? { width: currentWidth } : undefined),
        ...(currentHeight !== undefined ? { height: currentHeight } : undefined)
      }
      setResizingEdge(edge)

      if (typeof event.currentTarget.setPointerCapture === 'function') {
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Why: Synthetic jsdom pointer events may lack an active pointer ID for capture.
        }
      }
    },
    [currentHeight, currentWidth, maxResizeHeight, maxResizeWidth, minHeight, minWidth]
  )

  const handleResizePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) return
      if (event.pointerType === 'mouse' && event.buttons === 0) {
        finishActiveResize(event.currentTarget)
        return
      }
      event.preventDefault()

      const dx = event.clientX - gesture.startX
      const dy = event.clientY - gesture.startY

      // Resize handles are positioned physically (left/right/top/bottom) in both LTR and RTL.
      if (gesture.edge === 'right') {
        applyResizedDimension(gesture.edge, gesture.startWidth + dx, undefined, gesture.bounds)
      } else if (gesture.edge === 'left') {
        applyResizedDimension(gesture.edge, gesture.startWidth - dx, undefined, gesture.bounds)
      } else if (gesture.edge === 'bottom') {
        applyResizedDimension(gesture.edge, undefined, gesture.startHeight + dy, gesture.bounds)
      } else {
        applyResizedDimension(gesture.edge, undefined, gesture.startHeight - dy, gesture.bounds)
      }
    },
    [applyResizedDimension, finishActiveResize]
  )

  const finishResizeGesture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) return
      finishActiveResize(event.currentTarget)
    },
    [finishActiveResize]
  )

  const handleResizePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) return
      cancelActiveResize(event.currentTarget)
    },
    [cancelActiveResize]
  )

  const handleResizeLostPointerCapture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) return
      finishActiveResize(event.currentTarget)
    },
    [finishActiveResize]
  )

  const handleResizeKeyDown = useCallback(
    (edge: ContentResizeEdge, event: KeyboardEvent<HTMLDivElement>) => {
      const step = event.shiftKey ? KEYBOARD_RESIZE_STEP_LARGE : KEYBOARD_RESIZE_STEP
      const rootEl = rootElRef.current
      const rect = rootEl?.getBoundingClientRect()
      const baseWidth = currentWidth ?? Math.round(rect?.width ?? minWidth)
      const baseHeight = currentHeight ?? Math.round(rect?.height ?? minHeight)
      const isHorizontal = edge === 'left' || edge === 'right'

      if (event.key === 'Home') {
        event.preventDefault()
        const nextSize = isHorizontal
          ? applyResizedDimension(edge, minWidth, undefined)
          : applyResizedDimension(edge, undefined, minHeight)
        onResizeEnd?.(nextSize, edge)
      } else if (event.key === 'End') {
        const targetMax = isHorizontal ? maxResizeWidth : maxResizeHeight
        if (targetMax !== undefined) {
          event.preventDefault()
          const nextSize = isHorizontal
            ? applyResizedDimension(edge, targetMax, undefined)
            : applyResizedDimension(edge, undefined, targetMax)
          onResizeEnd?.(nextSize, edge)
        }
      } else if (isHorizontal && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
        event.preventDefault()
        const rawDelta = event.key === 'ArrowRight' ? step : -step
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
    [
      applyResizedDimension,
      currentHeight,
      currentWidth,
      maxResizeHeight,
      maxResizeWidth,
      minHeight,
      minWidth,
      onResizeEnd
    ]
  )

  const handleDragEnter = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      onDragEnter?.(event)
      if (!onFileDrop || !isFileDragEvent(event)) return
      event.preventDefault()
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
      if (
        event.relatedTarget instanceof Node &&
        event.currentTarget.contains(event.relatedTarget)
      ) {
        return
      }
      setDropActive(false)
    },
    [onDragLeave, onFileDrop]
  )

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      onDrop?.(event)
      if (!onFileDrop) return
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

  const handleContextMenu = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      onContextMenu?.(event)
      if (!hasContextMenu || event.defaultPrevented) return
      const items = resolveContextMenu()
      if (items.length === 0) return
      event.preventDefault()
      setContextMenuState({
        anchor: createPointAnchor(event.clientX, event.clientY),
        items
      })
    },
    [hasContextMenu, onContextMenu, resolveContextMenu]
  )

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

  const fallbackWidth = measuredSize.width > 0 ? measuredSize.width : (defaultWidth ?? minWidth)
  const fallbackHeight =
    measuredSize.height > 0 ? measuredSize.height : (defaultHeight ?? minHeight)

  return (
    <ContentContext value={contextValue}>
      <div
        {...rest}
        ref={setMergedRef}
        data-kumi-scope={unstyled ? undefined : ''}
        data-kumi-density={density === 'compact' ? 'compact' : undefined}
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
        onContextMenu={hasContextMenu || onContextMenu ? handleContextMenu : undefined}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {hasHeader ? (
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
            aria-busy={loading ? true : undefined}
            inert={loading ? true : undefined}
            className={cx(!unstyled && 'kumi-content-body', classNames?.body) || undefined}
          >
            <div
              ref={innerElRef}
              data-slot={
                maxWidth !== undefined
                  ? 'inner'
                  : scrollShadow && scrollable
                    ? 'scroll-content'
                    : 'inner'
              }
              style={innerStyle}
              className={
                cx(
                  !unstyled &&
                    (maxWidth !== undefined
                      ? 'kumi-content-inner'
                      : scrollShadow && scrollable
                        ? 'kumi-content-scroll-content'
                        : 'kumi-content-inner'),
                  classNames?.inner
                ) || undefined
              }
            >
              {children}
            </div>
          </div>

          <span
            role="status"
            aria-live="polite"
            aria-atomic="true"
            style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
            className={cx(!unstyled && 'kumi-content-sr-only') || undefined}
          >
            {loading ? labels.loading : ''}
          </span>

          {loading ? (
            <div
              data-slot="loading"
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-content-loading', classNames?.loading) || undefined}
            >
              {loadingContent ?? (
                <span className={cx(!unstyled && 'kumi-content-loading-pill') || undefined}>
                  <Loader2
                    size={18}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-content-spinner') || undefined}
                  />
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
              {dropContent ?? (
                <div className={cx(!unstyled && 'kumi-content-drop-card') || undefined}>
                  <Upload size={18} aria-hidden="true" />
                  <span>{labels.dropFiles}</span>
                </div>
              )}
            </div>
          ) : null}
        </div>

        {hasFooter ? (
          <div
            data-slot="footer"
            className={cx(!unstyled && 'kumi-content-footer', classNames?.footer) || undefined}
          >
            {footer}
          </div>
        ) : null}

        {resizeEdges.map((edge) => {
          const isHorizontal = edge === 'left' || edge === 'right'
          const ariaValueNow = isHorizontal
            ? (currentWidth ?? fallbackWidth)
            : (currentHeight ?? fallbackHeight)
          return (
            <div
              key={edge}
              role="separator"
              tabIndex={0}
              aria-label={labels.resizeHandle(edge)}
              aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
              aria-valuemin={isHorizontal ? minWidth : minHeight}
              aria-valuemax={isHorizontal ? maxResizeWidth : maxResizeHeight}
              aria-valuenow={ariaValueNow}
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
              onPointerCancel={handleResizePointerCancel}
              onLostPointerCapture={handleResizeLostPointerCapture}
              onKeyDown={(event) => handleResizeKeyDown(edge, event)}
            />
          )
        })}

        {hasContextMenu && contextMenuState ? (
          <ContextMenuAdapter
            open
            onOpenChange={(nextOpen) => {
              if (!nextOpen) {
                setContextMenuState(null)
              }
            }}
            anchor={contextMenuState.anchor}
            items={contextMenuState.items}
            unstyled={unstyled}
            ariaLabel={labels.contextMenu}
          >
            <span hidden aria-hidden="true" />
          </ContextMenuAdapter>
        ) : null}
      </div>
    </ContentContext>
  )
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

const BLOCKING_POPUP_SELECTOR =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]'
const VISIBLE_BLOCKING_POPUP_SELECTOR =
  '[role="menu"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"]), ' +
  '[role="dialog"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"]), ' +
  '[role="alertdialog"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"]), ' +
  '[role="listbox"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"])'

function hasVisibleBlockingPopup(): boolean {
  const hasLayout =
    typeof document.documentElement?.getClientRects === 'function' &&
    document.documentElement.getClientRects().length > 0
  const active = document.activeElement
  let checkedActivePopup: Element | null = null
  if (active instanceof Element) {
    checkedActivePopup = active.closest(BLOCKING_POPUP_SELECTOR)
    if (checkedActivePopup && isPopupVisible(checkedActivePopup, hasLayout)) {
      return true
    }
  }
  const popups = document.querySelectorAll(VISIBLE_BLOCKING_POPUP_SELECTOR)
  for (const popup of popups) {
    if (popup === checkedActivePopup) continue
    if (isPopupVisible(popup, hasLayout)) {
      return true
    }
  }
  return false
}

function isPopupVisible(el: Element, hasLayout: boolean): boolean {
  if (!el.isConnected) return false
  if (
    el.hasAttribute('hidden') ||
    el.hasAttribute('data-closed') ||
    el.hasAttribute('inert') ||
    el.getAttribute('aria-hidden') === 'true'
  ) {
    return false
  }
  if (
    el instanceof HTMLElement &&
    (el.style.display === 'none' || el.style.visibility === 'hidden')
  ) {
    return false
  }
  if (el.closest('[hidden], [inert], [data-closed], [aria-hidden="true"]')) {
    return false
  }
  if (hasLayout && typeof el.getClientRects === 'function' && el.getClientRects().length === 0) {
    return false
  }
  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false
    }
  }
  return true
}

function parseComputedPx(value: string | undefined): number | undefined {
  if (!value || !value.endsWith('px')) return undefined
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function resolveDragBounds(
  el: HTMLElement | null,
  propMinWidth: number,
  propMaxWidth: number | undefined,
  propMinHeight: number,
  propMaxHeight: number | undefined
): DragBounds {
  const computed = el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null
  const cssMinWidth = parseComputedPx(computed?.minWidth)
  const cssMaxWidth = parseComputedPx(computed?.maxWidth)
  const cssMinHeight = parseComputedPx(computed?.minHeight)
  const cssMaxHeight = parseComputedPx(computed?.maxHeight)

  const minW = Math.max(propMinWidth, cssMinWidth ?? 0)
  const propUpperW =
    propMaxWidth !== undefined ? Math.max(minW, propMaxWidth) : Number.POSITIVE_INFINITY
  const maxW =
    cssMaxWidth !== undefined ? Math.max(minW, Math.min(propUpperW, cssMaxWidth)) : propUpperW

  const minH = Math.max(propMinHeight, cssMinHeight ?? 0)
  const propUpperH =
    propMaxHeight !== undefined ? Math.max(minH, propMaxHeight) : Number.POSITIVE_INFINITY
  const maxH =
    cssMaxHeight !== undefined ? Math.max(minH, Math.min(propUpperH, cssMaxHeight)) : propUpperH

  return { minWidth: minW, maxWidth: maxW, minHeight: minH, maxHeight: maxH }
}

function isFileDragEvent(event: DragEvent<HTMLDivElement>): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  return Array.from(types).includes('Files')
}

function createPointAnchor(clientX: number, clientY: number): AdapterVirtualAnchor {
  return {
    getBoundingClientRect: (): DOMRect => {
      if (typeof DOMRect === 'function') {
        return new DOMRect(clientX, clientY, 0, 0)
      }
      return {
        x: clientX,
        y: clientY,
        left: clientX,
        top: clientY,
        right: clientX,
        bottom: clientY,
        width: 0,
        height: 0,
        toJSON: () => ({})
      }
    }
  }
}
