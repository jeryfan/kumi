// Virtualized/windowed page thumbnail sidebar rail shared by PdfViewer (Phase 3) and SlidesViewer (Phase 4).
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type UIEvent as ReactUIEvent
} from 'react'
import { cx } from '../../utils/index.js'
import type { ViewerThumbnailItem } from './types.js'

export interface ViewerThumbnailRailProps {
  readonly items: readonly ViewerThumbnailItem[]
  readonly activePage?: number
  readonly onSelectPage: (pageNumber: number) => void
  readonly renderThumbnail?: (item: ViewerThumbnailItem) => ReactNode
  readonly itemHeight?: number
  readonly overscan?: number
  readonly title?: string
  readonly emptyMessage?: string
  /** Hide the inner header when rendered inside FileViewer's floating/docked rail chrome. */
  readonly hideHeader?: boolean
  readonly unstyled?: boolean
  readonly className?: string
}

const DEFAULT_ITEM_HEIGHT = 136
const DEFAULT_OVERSCAN = 4
const FALLBACK_VIEWPORT_HEIGHT = 600
const EMPTY_THUMBNAILS: readonly ViewerThumbnailItem[] = []

export function ViewerThumbnailRail({
  items,
  activePage,
  onSelectPage,
  renderThumbnail,
  itemHeight = DEFAULT_ITEM_HEIGHT,
  overscan = DEFAULT_OVERSCAN,
  title = 'Pages',
  emptyMessage = 'No pages',
  hideHeader = false,
  unstyled = false,
  className
}: ViewerThumbnailRailProps): ReactNode {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const pendingFocusPageRef = useRef<number | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(FALLBACK_VIEWPORT_HEIGHT)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    const updateHeight = () => {
      if (el.clientHeight > 0) {
        setViewportHeight(el.clientHeight)
      }
    }
    updateHeight()

    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(updateHeight)
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [])

  const safeItemHeight = Math.max(48, itemHeight)
  const totalHeight = items.length * safeItemHeight

  // Keep the active thumbnail scrolled comfortably into view when activePage changes.
  useEffect(() => {
    if (activePage === undefined || items.length === 0) return
    const el = scrollRef.current
    if (!el || el.clientHeight <= 0) return
    const activeIdx = items.findIndex((item) => item.pageNumber === activePage)
    if (activeIdx < 0) return
    const itemTop = activeIdx * safeItemHeight
    const itemBottom = itemTop + safeItemHeight
    if (itemTop < el.scrollTop || itemBottom > el.scrollTop + el.clientHeight) {
      const centeredTop = Math.max(0, itemTop - el.clientHeight / 2 + safeItemHeight / 2)
      el.scrollTop = centeredTop
      setScrollTop(centeredTop)
    }
  }, [activePage, items, safeItemHeight])

  const { startIndex, visibleItems } = useMemo(() => {
    if (items.length === 0) {
      return { startIndex: 0, visibleItems: EMPTY_THUMBNAILS }
    }
    const rawStart = Math.floor(scrollTop / safeItemHeight) - overscan
    const start = Math.max(0, rawStart)
    const visibleCount = Math.ceil(viewportHeight / safeItemHeight) + overscan * 2
    const end = Math.min(items.length, start + visibleCount)
    return {
      startIndex: start,
      visibleItems: items.slice(start, end)
    }
  }, [items, overscan, safeItemHeight, scrollTop, viewportHeight])

  useEffect(() => {
    const targetPage = pendingFocusPageRef.current
    if (targetPage === null) return
    const btn = scrollRef.current?.querySelector<HTMLButtonElement>(
      `button[data-page="${targetPage}"]`
    )
    if (btn) {
      pendingFocusPageRef.current = null
      btn.focus()
    }
  }, [activePage, visibleItems])

  const handleScroll = (event: ReactUIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (items.length === 0) return
    const currentIdx = items.findIndex((item) => item.pageNumber === activePage)
    let target = undefined
    if (event.key === 'ArrowDown') {
      target = items[Math.min(items.length - 1, currentIdx < 0 ? 0 : currentIdx + 1)]
    } else if (event.key === 'ArrowUp') {
      target = items[Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1)]
    } else if (event.key === 'Home') {
      target = items[0]
    } else if (event.key === 'End') {
      target = items[items.length - 1]
    }
    if (!target) return
    event.preventDefault()
    pendingFocusPageRef.current = target.pageNumber
    onSelectPage(target.pageNumber)
  }

  return (
    <nav
      aria-label={title}
      data-slot="thumbnail-rail"
      className={cx(!unstyled && 'kumi-thumbnail-rail', className) || undefined}
      onKeyDown={handleKeyDown}
    >
      {!hideHeader ? (
        <div className={cx(!unstyled && 'kumi-rail-header') || undefined}>{title}</div>
      ) : null}
      {items.length === 0 ? (
        <p className={cx(!unstyled && 'kumi-rail-empty') || undefined}>{emptyMessage}</p>
      ) : (
        <div
          ref={scrollRef}
          data-slot="thumbnail-viewport"
          className={cx(!unstyled && 'kumi-thumbnail-viewport') || undefined}
          onScroll={handleScroll}
        >
          <div
            className={cx(!unstyled && 'kumi-thumbnail-spacer') || undefined}
            style={{ height: `${totalHeight}px` }}
          >
            <div
              className={cx(!unstyled && 'kumi-thumbnail-window') || undefined}
              style={{ transform: `translateY(${startIndex * safeItemHeight}px)` }}
            >
              {visibleItems.map((item) => {
                const isActive = activePage === item.pageNumber
                const pageLabel = item.label ?? `Page ${item.pageNumber}`

                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={pageLabel}
                    aria-current={isActive ? 'page' : undefined}
                    data-active={isActive ? '' : undefined}
                    data-page={item.pageNumber}
                    className={cx(!unstyled && 'kumi-thumbnail-item') || undefined}
                    style={{ height: `${safeItemHeight}px` }}
                    onClick={() => {
                      onSelectPage(item.pageNumber)
                    }}
                  >
                    <span className={cx(!unstyled && 'kumi-thumbnail-number') || undefined}>
                      {item.pageNumber}
                    </span>
                    <span
                      className={cx(!unstyled && 'kumi-thumbnail-preview') || undefined}
                      style={
                        item.aspectRatio ? { aspectRatio: String(item.aspectRatio) } : undefined
                      }
                    >
                      {renderThumbnail ? (
                        renderThumbnail(item)
                      ) : item.src ? (
                        <img
                          src={item.src}
                          alt={pageLabel}
                          loading="lazy"
                          className={cx(!unstyled && 'kumi-thumbnail-image') || undefined}
                        />
                      ) : (
                        <span
                          className={cx(!unstyled && 'kumi-thumbnail-placeholder') || undefined}
                        >
                          {item.pageNumber}
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </nav>
  )
}
