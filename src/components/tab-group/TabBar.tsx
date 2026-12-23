// Five-segment accessible TabBar: variants, sizes, density, RTL keyboard, inline rename, status, 3-way menu, overflow search, pointer close lock, and hover preview.
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MoreHorizontal,
  Pin,
  Plus,
  Search,
  X
} from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode
} from 'react'
import {
  ContextMenuAdapter,
  DropdownMenuAdapter,
  IconButtonAdapter,
  PopoverAdapter,
  PortalAdapter,
  TooltipAdapter
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import {
  buildTabMenuItems,
  createTabRenderState,
  getPanelElementId,
  getTabElementId,
  useTabGroupInternal
} from './context.js'
import { usePointerCloseLock } from './pointerCloseLock.js'
import type {
  TabGroupBarProps,
  TabGroupLabels,
  TabGroupOrientation,
  TabItem,
  TabRenderState,
  TabStatus
} from './types.js'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

function isElementRtl(el: HTMLElement | null, fallbackDir: 'ltr' | 'rtl'): boolean {
  if (el && typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(el).direction
    if (computed === 'rtl') return true
    if (computed === 'ltr') return false
  }
  return fallbackDir === 'rtl'
}

/** Internal-only integration hooks consumed by dnd/SortableTabBar. */
export interface TabItemDndProps {
  readonly ref?: (el: HTMLElement | null) => void
  readonly style?: CSSProperties
  readonly attributes?: Record<string, unknown>
  readonly listeners?: Record<string, unknown>
  readonly isDragging?: boolean
}

export interface InternalTabBarDndIntegration {
  readonly isDragActive?: boolean
  readonly listRefCallback?: (el: HTMLDivElement | null) => void
  readonly wrapList?: (listContent: ReactNode) => ReactNode
  readonly wrapTab?: (
    tab: TabItem<unknown>,
    index: number,
    renderTabItem: (dndProps?: TabItemDndProps) => ReactNode
  ) => ReactNode
  readonly dropIndicator?: {
    readonly index: number
    readonly position: 'before' | 'after'
  } | null
  readonly renderDropIndicator?: (position: 'before' | 'after') => ReactNode
  readonly onListDragOver?: (event: DragEvent<HTMLDivElement>) => void
  readonly onListDragLeave?: (event: DragEvent<HTMLDivElement>) => void
  readonly onListDrop?: (event: DragEvent<HTMLDivElement>) => void
}

export interface TabBarBaseProps extends TabGroupBarProps {
  readonly dndIntegration?: InternalTabBarDndIntegration
}

interface OverflowState {
  readonly isOverflowing: boolean
  readonly canScrollStart: boolean
  readonly canScrollEnd: boolean
}

interface KeyboardMenuState {
  readonly tabId: string
  readonly anchor: HTMLElement
}

interface HoverPreviewState {
  readonly tabId: string
  readonly top: number
  readonly left: number
}

const INITIAL_OVERFLOW: OverflowState = {
  isOverflowing: false,
  canScrollStart: false,
  canScrollEnd: false
}

const HOVER_PREVIEW_DELAY_MS = 250

const getServerCoarsePointer = (): boolean => false

function getClientCoarsePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(pointer: coarse)').matches
}

function subscribeCoarsePointer(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const media = window.matchMedia('(pointer: coarse)')
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', callback)
    return () => {
      media.removeEventListener('change', callback)
    }
  }
  return () => {}
}

function useIsCoarsePointer(): boolean {
  return useSyncExternalStore(
    subscribeCoarsePointer,
    getClientCoarsePointer,
    getServerCoarsePointer
  )
}

function getStatusAriaLabel(status: TabStatus, labels: TabGroupLabels): string | undefined {
  if (status === 'loading') return labels.loading
  if (status === 'running') return labels.running
  if (status === 'error') return labels.error
  return undefined
}

function renderDefaultStatusIndicator(
  status: TabStatus,
  labels: TabGroupLabels,
  unstyled: boolean,
  slotClassName: string | undefined
): ReactNode {
  if (status === 'idle') return null
  const label = getStatusAriaLabel(status, labels)
  return (
    <span
      role={label ? 'img' : undefined}
      data-slot="tabStatus"
      data-status={status}
      aria-label={label}
      className={cx(!unstyled && 'kumi-tab-status', slotClassName) || undefined}
    >
      {status === 'loading' ? (
        <Loader2
          size={14}
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-tab-spinner') || undefined}
        />
      ) : (
        <span
          aria-hidden="true"
          className={
            cx(
              !unstyled && 'kumi-tab-status-dot',
              !unstyled && status === 'running' && 'kumi-tab-status-dot-running',
              !unstyled && status === 'error' && 'kumi-tab-status-dot-error'
            ) || undefined
          }
        />
      )}
    </span>
  )
}

function resolveTabIcon(
  icon: TabItem<unknown>['icon'],
  state: TabRenderState
): ReactNode | undefined {
  if (icon === undefined) return undefined
  if (typeof icon === 'function') return icon(state)
  return icon
}

function computeOverflowState(
  element: HTMLDivElement | null,
  orientation: TabGroupOrientation
): OverflowState {
  if (!element) return INITIAL_OVERFLOW
  const scrollSize = orientation === 'vertical' ? element.scrollHeight : element.scrollWidth
  const clientSize = orientation === 'vertical' ? element.clientHeight : element.clientWidth
  const rawScrollPos = orientation === 'vertical' ? element.scrollTop : element.scrollLeft
  const scrollPos = Math.abs(rawScrollPos)
  const isOverflowing = scrollSize > clientSize + 1
  if (!isOverflowing) return INITIAL_OVERFLOW
  return {
    isOverflowing: true,
    canScrollStart: scrollPos > 1,
    canScrollEnd: scrollPos + clientSize < scrollSize - 1
  }
}

function sanitizeDndAttributes(
  attributes: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!attributes) return {}
  const cleaned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(attributes)) {
    // Keep WAI-ARIA tab semantics and roving tabIndex owned by TabBar.
    if (key === 'role' || key === 'tabIndex' || key === 'aria-disabled') {
      continue
    }
    cleaned[key] = value
  }
  return cleaned
}

function invokeOptionalListener(
  listeners: Record<string, unknown> | undefined,
  eventName: string,
  event: unknown
): void {
  const fn = listeners?.[eventName]
  if (typeof fn === 'function') {
    fn(event)
  }
}

function filterTabsByQuery(
  tabs: readonly TabItem<unknown>[],
  query: string
): readonly TabItem<unknown>[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return tabs
  return tabs.filter((tab) => {
    if (tab.title.toLowerCase().includes(trimmed)) return true
    if (tab.subtitle && tab.subtitle.toLowerCase().includes(trimmed)) return true
    return false
  })
}

export function TabBarBase({
  variant = 'pill',
  size = 'md',
  orientation = 'horizontal',
  overflowMode = 'scroll',
  pinnedCompact = false,
  windowDragRegion = false,
  barVisibility = 'always',
  leading,
  inlineTrailing,
  trailing,
  onNewTab,
  newTabMenuItems,
  getNewTabMenuItems,
  newTabButton,
  contextMenu = true,
  actionsButton = 'auto',
  actionsButtonIcon,
  closeButtonVisibility = 'auto',
  tabAction = 'close',
  closeIcon,
  tabActionIcon,
  renderTabAction,
  getMenuItems,
  renderTab,
  renderStatusIndicator,
  renderHoverPreview,
  dndIntegration,
  className,
  style,
  ref,
  onPointerLeave,
  onMouseLeave,
  ...rest
}: TabBarBaseProps): ReactNode {
  const ctx = useTabGroupInternal('TabGroup.Bar')
  const { dir, density } = useKumi()
  const isCoarsePointer = useIsCoarsePointer()

  const { tabs, activeId, labels, unstyled, classNames, baseId } = ctx
  const listRef = useRef<HTMLDivElement | null>(null)
  const tabElementRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const tabRefCallbacksRef = useRef<
    Map<
      string,
      {
        readonly dndRef: ((el: HTMLElement | null) => void) | undefined
        readonly callback: (el: HTMLDivElement | null) => void
      }
    >
  >(new Map())
  const renameInputRef = useRef<HTMLInputElement | null>(null)
  const renamingTabIdRef = useRef<string | null>(null)
  const renameHandledRef = useRef<boolean>(false)
  const pendingFocusAfterDeleteRef = useRef<boolean>(false)
  const overflowMenuRef = useRef<HTMLDivElement | null>(null)
  const overflowSearchInputRef = useRef<HTMLInputElement | null>(null)
  const hoverPreviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activeIdRef = useRef<string | null>(activeId)
  activeIdRef.current = activeId

  const [renamingTabId, setRenamingTabId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState<string>('')
  const [focusedTabId, setFocusedTabId] = useState<string | null>(null)
  const [overflowState, setOverflowState] = useState<OverflowState>(INITIAL_OVERFLOW)
  const [overflowOpen, setOverflowOpen] = useState<boolean>(false)
  const [overflowQuery, setOverflowQuery] = useState<string>('')
  const [actionsMenuOpen, setActionsMenuOpen] = useState<boolean>(false)
  const [newTabMenuOpen, setNewTabMenuOpen] = useState<boolean>(false)
  const [tabActionMenuTabId, setTabActionMenuTabId] = useState<string | null>(null)
  const [keyboardMenu, setKeyboardMenu] = useState<KeyboardMenuState | null>(null)
  const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null)

  const isVisible =
    barVisibility === 'always' ||
    (barVisibility === 'non-empty' && tabs.length >= 1) ||
    (barVisibility === 'multiple' && tabs.length >= 2)

  const normalTabCount = useMemo(() => tabs.filter((tab) => !tab.pinned).length, [tabs])
  const { lockedWidth, isLocked, lockForElement, releaseLock } = usePointerCloseLock({
    enabled: orientation === 'horizontal' && overflowMode === 'shrink',
    normalTabCount
  })

  const clearHoverPreviewTimer = useCallback(() => {
    if (hoverPreviewTimerRef.current !== null) {
      clearTimeout(hoverPreviewTimerRef.current)
      hoverPreviewTimerRef.current = null
    }
  }, [])

  const dismissHoverPreview = useCallback(() => {
    clearHoverPreviewTimer()
    setHoverPreview(null)
  }, [clearHoverPreviewTimer])

  const getTabRefCallback = useCallback(
    (tabId: string, dndRef: ((el: HTMLElement | null) => void) | undefined) => {
      const existing = tabRefCallbacksRef.current.get(tabId)
      if (existing && existing.dndRef === dndRef) {
        return existing.callback
      }
      const callback = (el: HTMLDivElement | null) => {
        if (el) {
          tabElementRefs.current.set(tabId, el)
        } else {
          tabElementRefs.current.delete(tabId)
        }
        dndRef?.(el)
      }
      tabRefCallbacksRef.current.set(tabId, { dndRef, callback })
      return callback
    },
    []
  )

  const menuFinalFocus = useCallback(() => renamingTabIdRef.current === null, [])

  const updateOverflow = useCallback(() => {
    const next = computeOverflowState(listRef.current, orientation)
    setOverflowState((prev) =>
      prev.isOverflowing === next.isOverflowing &&
      prev.canScrollStart === next.canScrollStart &&
      prev.canScrollEnd === next.canScrollEnd
        ? prev
        : next
    )
  }, [orientation])

  const scrollActiveTabIntoView = useCallback(() => {
    const currentActiveId = activeIdRef.current
    if (!currentActiveId) return
    const el = tabElementRefs.current.get(currentActiveId)
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [])

  const scrollTabsBy = useCallback(
    (direction: 'start' | 'end') => {
      const el = listRef.current
      if (!el || orientation !== 'horizontal') return
      const step = Math.max(160, Math.round(el.clientWidth * 0.65))
      const isRtl = isElementRtl(el, dir)
      const sign = direction === 'end' ? 1 : -1
      const delta = (isRtl ? -sign : sign) * step
      if (typeof el.scrollBy === 'function') {
        el.scrollBy({ left: delta, behavior: 'smooth' })
      } else {
        el.scrollLeft += delta
      }
      updateOverflow()
    },
    [dir, orientation, updateOverflow]
  )

  const setListRef = useCallback(
    (el: HTMLDivElement | null) => {
      listRef.current = el
      dndIntegration?.listRefCallback?.(el)
    },
    [dndIntegration]
  )

  useEffect(() => {
    return () => {
      clearHoverPreviewTimer()
    }
  }, [clearHoverPreviewTimer])

  useEffect(() => {
    const validIds = new Set(tabs.map((tab) => tab.id))
    for (const tabId of tabRefCallbacksRef.current.keys()) {
      if (!validIds.has(tabId)) {
        tabRefCallbacksRef.current.delete(tabId)
      }
    }
  }, [tabs])

  useIsomorphicLayoutEffect(() => {
    if (!isVisible) return
    updateOverflow()
  }, [isVisible, tabs, orientation, updateOverflow])

  useEffect(() => {
    if (!isVisible) return
    const el = listRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      updateOverflow()
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [isVisible, updateOverflow])

  useIsomorphicLayoutEffect(() => {
    if (!isVisible || !activeId) return
    scrollActiveTabIntoView()
    if (typeof requestAnimationFrame !== 'function') return
    const rafId = requestAnimationFrame(() => {
      scrollActiveTabIntoView()
      updateOverflow()
    })
    return () => {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId)
      }
    }
  }, [activeId, isVisible, tabs.length, scrollActiveTabIntoView, updateOverflow])

  useEffect(() => {
    if (!isVisible || orientation !== 'horizontal') return
    const el = listRef.current
    if (!el) return
    const handleNativeWheel = (event: globalThis.WheelEvent) => {
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth)
      if (maxScroll <= 0) return
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        const prevScrollLeft = el.scrollLeft
        const isRtl = isElementRtl(el, dir)
        const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientWidth : 1
        const delta = event.deltaY * multiplier
        if (isRtl) {
          const rawNext = prevScrollLeft - delta
          const clampedNext =
            prevScrollLeft <= 0 ? Math.max(-maxScroll, Math.min(0, rawNext)) : rawNext
          if (clampedNext !== prevScrollLeft) {
            el.scrollLeft = clampedNext
          }
        } else {
          const clampedNext = Math.max(0, Math.min(maxScroll, prevScrollLeft + delta))
          if (clampedNext !== prevScrollLeft) {
            el.scrollLeft = clampedNext
          }
        }
        if (el.scrollLeft !== prevScrollLeft) {
          event.preventDefault()
          updateOverflow()
        }
      }
    }
    el.addEventListener('wheel', handleNativeWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', handleNativeWheel)
    }
  }, [dir, isVisible, orientation, updateOverflow])

  useEffect(() => {
    if (!pendingFocusAfterDeleteRef.current) return
    pendingFocusAfterDeleteRef.current = false
    const nextFocusId =
      (activeId && tabs.some((tab) => tab.id === activeId && !tab.disabled) ? activeId : null) ??
      tabs.find((tab) => !tab.disabled)?.id ??
      null
    if (nextFocusId) {
      tabElementRefs.current.get(nextFocusId)?.focus()
    }
  }, [tabs, activeId])

  useEffect(() => {
    if (renamingTabId === null) return
    const input = renameInputRef.current
    if (input) {
      input.focus()
      input.select()
    }
  }, [renamingTabId])

  useEffect(() => {
    if (renamingTabId && !tabs.some((tab) => tab.id === renamingTabId)) {
      renamingTabIdRef.current = null
      setRenamingTabId(null)
    }
    if (hoverPreview && !tabs.some((tab) => tab.id === hoverPreview.tabId)) {
      dismissHoverPreview()
    }
    if (keyboardMenu && !tabs.some((tab) => tab.id === keyboardMenu.tabId)) {
      setKeyboardMenu(null)
    }
    if (tabActionMenuTabId && !tabs.some((tab) => tab.id === tabActionMenuTabId)) {
      setTabActionMenuTabId(null)
    }
  }, [tabs, renamingTabId, hoverPreview, keyboardMenu, tabActionMenuTabId, dismissHoverPreview])

  const startRename = useCallback(
    (tab: TabItem<unknown>) => {
      renameHandledRef.current = false
      renamingTabIdRef.current = tab.id
      setRenameDraft(tab.title)
      setRenamingTabId(tab.id)
      dismissHoverPreview()
    },
    [dismissHoverPreview]
  )

  const commitRename = useCallback(
    (tabId: string, restoreFocus: boolean) => {
      if (renameHandledRef.current) return
      renameHandledRef.current = true
      renamingTabIdRef.current = null
      const trimmed = renameDraft.trim()
      setRenamingTabId(null)
      if (trimmed.length > 0) {
        ctx.rename(tabId, trimmed)
      }
      if (restoreFocus) {
        tabElementRefs.current.get(tabId)?.focus()
      }
    },
    [ctx, renameDraft]
  )

  const cancelRename = useCallback((tabId: string) => {
    if (renameHandledRef.current) return
    renameHandledRef.current = true
    renamingTabIdRef.current = null
    setRenamingTabId(null)
    tabElementRefs.current.get(tabId)?.focus()
  }, [])

  const buildMenuForTab = useCallback(
    (tab: TabItem<unknown>) =>
      buildTabMenuItems({
        ctx,
        tab,
        onStartRename: startRename,
        getMenuItems
      }),
    [ctx, getMenuItems, startRename]
  )

  const rovingTabId = useMemo(() => {
    if (focusedTabId && tabs.some((tab) => tab.id === focusedTabId && !tab.disabled)) {
      return focusedTabId
    }
    if (activeId && tabs.some((tab) => tab.id === activeId && !tab.disabled)) {
      return activeId
    }
    return tabs.find((tab) => !tab.disabled)?.id ?? null
  }, [focusedTabId, activeId, tabs])

  const activeTab = useMemo(
    () => (activeId ? (tabs.find((tab) => tab.id === activeId) ?? null) : null),
    [activeId, tabs]
  )

  const keyboardMenuTab = useMemo(
    () => (keyboardMenu ? (tabs.find((tab) => tab.id === keyboardMenu.tabId) ?? null) : null),
    [keyboardMenu, tabs]
  )

  const hoverPreviewRenderer = renderHoverPreview ?? ctx.renderRegistryHoverPreview
  const hoverPreviewTab = useMemo(
    () => (hoverPreview ? (tabs.find((tab) => tab.id === hoverPreview.tabId) ?? null) : null),
    [hoverPreview, tabs]
  )
  const hoverPreviewId = `${baseId}-hover-preview`
  const renderedHoverPreview =
    hoverPreview && hoverPreviewTab && hoverPreviewRenderer
      ? hoverPreviewRenderer(hoverPreviewTab)
      : null
  const hasRenderedHoverPreview =
    hoverPreview !== null &&
    renderedHoverPreview !== null &&
    renderedHoverPreview !== undefined &&
    renderedHoverPreview !== false

  const openHoverPreview = useCallback(
    (
      tabId: string,
      target: HTMLElement,
      isRenaming: boolean,
      isDragging: boolean,
      delayMs: number
    ) => {
      clearHoverPreviewTimer()
      if (!hoverPreviewRenderer || isRenaming || isDragging) return
      const showPreview = () => {
        hoverPreviewTimerRef.current = null
        if (!target.isConnected) return
        const rect = target.getBoundingClientRect()
        const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280
        const viewportH = typeof window !== 'undefined' ? window.innerHeight : 720
        const isRtl = isElementRtl(target, dir)
        const previewW = 240
        const previewH = 120
        const rawLeft =
          orientation === 'vertical'
            ? isRtl
              ? rect.left - previewW - 6
              : rect.right + 6
            : isRtl
              ? rect.right - previewW
              : rect.left
        const rawTop = orientation === 'vertical' ? rect.top : rect.bottom + 6
        setHoverPreview({
          tabId,
          top: Math.max(8, Math.min(rawTop, Math.max(8, viewportH - previewH - 8))),
          left: Math.max(8, Math.min(rawLeft, Math.max(8, viewportW - previewW - 8)))
        })
      }
      if (delayMs <= 0) {
        showPreview()
        return
      }
      hoverPreviewTimerRef.current = setTimeout(showPreview, delayMs)
    },
    [clearHoverPreviewTimer, dir, hoverPreviewRenderer, orientation]
  )

  useEffect(() => {
    if (!hoverPreview) return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        dismissHoverPreview()
      }
    }
    const handleWindowDismiss = () => {
      dismissHoverPreview()
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', handleWindowDismiss)
    window.addEventListener('blur', handleWindowDismiss)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleWindowDismiss)
      window.removeEventListener('blur', handleWindowDismiss)
    }
  }, [hoverPreview, dismissHoverPreview])

  const isLastTabCloseLocked = !ctx.allowCloseLast && tabs.length <= 1

  const showActionsButton = useMemo(() => {
    if (!activeTab || tabs.length === 0) return false
    if (actionsButton === 'never') return false
    if (actionsButton === 'always') return true
    return isCoarsePointer || contextMenu === false
  }, [activeTab, tabs.length, actionsButton, isCoarsePointer, contextMenu])

  const filteredOverflowTabs = useMemo(
    () => filterTabsByQuery(tabs, overflowQuery),
    [tabs, overflowQuery]
  )

  const handleTabKeyDown = useCallback(
    (tab: TabItem<unknown>, event: KeyboardEvent<HTMLDivElement>) => {
      if (renamingTabId === tab.id) return
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return
      }

      if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
        event.preventDefault()
        event.stopPropagation()
        if (!tab.disabled && buildMenuForTab(tab).length > 0) {
          dismissHoverPreview()
          setKeyboardMenu({ tabId: tab.id, anchor: event.currentTarget })
        }
        return
      }

      if (event.key === 'Escape' && hoverPreview !== null) {
        event.preventDefault()
        dismissHoverPreview()
        return
      }

      if (event.key === 'Delete') {
        if (!tab.disabled && !tab.pinned && tab.closable !== false && !isLastTabCloseLocked) {
          event.preventDefault()
          pendingFocusAfterDeleteRef.current = true
          void ctx.close(tab.id).then((closed) => {
            if (!closed) {
              pendingFocusAfterDeleteRef.current = false
            }
          })
        }
        return
      }

      if (event.key === 'Enter' || event.key === ' ') {
        if (!tab.disabled) {
          event.preventDefault()
          ctx.activate(tab.id)
        }
        return
      }

      const enabledTabs = tabs.filter((item) => !item.disabled)
      if (enabledTabs.length === 0) return

      const currentIdx = enabledTabs.findIndex((item) => item.id === tab.id)
      const isRtl = isElementRtl(event.currentTarget, dir)
      let targetTab: TabItem<unknown> | undefined

      if (event.key === 'Home') {
        targetTab = enabledTabs[0]
      } else if (event.key === 'End') {
        targetTab = enabledTabs[enabledTabs.length - 1]
      } else if (
        orientation === 'horizontal' &&
        (event.key === 'ArrowRight' || event.key === 'ArrowLeft')
      ) {
        const forward = event.key === 'ArrowRight' ? !isRtl : isRtl
        const delta = forward ? 1 : -1
        const baseIdx = currentIdx === -1 ? 0 : currentIdx
        const nextIdx = (baseIdx + delta + enabledTabs.length) % enabledTabs.length
        targetTab = enabledTabs[nextIdx]
      } else if (
        orientation === 'vertical' &&
        (event.key === 'ArrowDown' || event.key === 'ArrowUp')
      ) {
        const delta = event.key === 'ArrowDown' ? 1 : -1
        const baseIdx = currentIdx === -1 ? 0 : currentIdx
        const nextIdx = (baseIdx + delta + enabledTabs.length) % enabledTabs.length
        targetTab = enabledTabs[nextIdx]
      }

      if (targetTab) {
        event.preventDefault()
        setFocusedTabId(targetTab.id)
        tabElementRefs.current.get(targetTab.id)?.focus()
        ctx.activate(targetTab.id)
      }
    },
    [
      buildMenuForTab,
      ctx,
      dir,
      dismissHoverPreview,
      hoverPreview,
      isLastTabCloseLocked,
      orientation,
      renamingTabId,
      tabs
    ]
  )

  const handleSpacerDoubleClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return
      onNewTab?.()
    },
    [onNewTab]
  )

  const renderSingleTab = (
    tab: TabItem<unknown>,
    index: number,
    dndProps?: TabItemDndProps
  ): ReactNode => {
    const isActive = tab.id === activeId
    const status: TabStatus = tab.status ?? 'idle'
    const renderState = createTabRenderState(tab, isActive)
    const isRenaming = renamingTabId === tab.id
    const isCompactPinned = Boolean(tab.pinned && pinnedCompact)
    const resolvedIcon = resolveTabIcon(tab.icon, renderState)
    const showCloseButton =
      ctx.capabilities.canClose &&
      !tab.disabled &&
      !tab.pinned &&
      tab.closable !== false &&
      !isLastTabCloseLocked
    const isNormalLocked = !tab.pinned && lockedWidth !== null

    const customStatusNode = renderStatusIndicator
      ? renderStatusIndicator({ status, tab })
      : undefined
    const statusNode =
      renderStatusIndicator !== undefined ? (
        customStatusNode !== null && customStatusNode !== undefined ? (
          <span
            data-slot="tabStatus"
            data-status={status}
            className={cx(!unstyled && 'kumi-tab-status', classNames.tabStatus) || undefined}
          >
            {customStatusNode}
          </span>
        ) : null
      ) : (
        renderDefaultStatusIndicator(status, labels, unstyled, classNames.tabStatus)
      )

    const shouldReplaceIconWithSpinner = renderStatusIndicator === undefined && status === 'loading'

    const tabInlineStyle: CSSProperties | undefined = (() => {
      if (!isNormalLocked && !dndProps?.style) return undefined
      return {
        ...(isNormalLocked
          ? {
              width: `${lockedWidth}px`,
              flexGrow: 0,
              flexShrink: 0,
              flexBasis: `${lockedWidth}px`
            }
          : undefined),
        ...dndProps?.style
      }
    })()

    const dndAttrs = sanitizeDndAttributes(dndProps?.attributes)
    const dndListeners = dndProps?.listeners

    const renameInputNode = (
      <input
        ref={renameInputRef}
        type="text"
        value={renameDraft}
        aria-label={labels.rename}
        data-slot="rename-input"
        className={cx(!unstyled && 'kumi-tab-rename-input') || undefined}
        onChange={(event) => setRenameDraft(event.target.value)}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            commitRename(tab.id, true)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            cancelRename(tab.id)
          }
        }}
        onBlur={() => {
          if (renameHandledRef.current) return
          commitRename(tab.id, false)
        }}
      />
    )

    const mainContent = renderTab ? (
      <span data-slot="content" className={cx(!unstyled && 'kumi-tab-content') || undefined}>
        {isRenaming ? renameInputNode : renderTab(tab, renderState)}
      </span>
    ) : (
      <span data-slot="content" className={cx(!unstyled && 'kumi-tab-content') || undefined}>
        {statusNode}
        {resolvedIcon !== undefined && !shouldReplaceIconWithSpinner ? (
          <span
            data-slot="icon"
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-tab-icon') || undefined}
          >
            {resolvedIcon}
          </span>
        ) : null}
        {isRenaming ? (
          renameInputNode
        ) : isCompactPinned && resolvedIcon !== undefined ? (
          <span data-slot="title" className={cx(!unstyled && 'kumi-sr-only') || undefined}>
            {tab.title}
          </span>
        ) : (
          <span
            data-slot="title-group"
            className={cx(!unstyled && 'kumi-tab-title-group') || undefined}
          >
            <span data-slot="title" className={cx(!unstyled && 'kumi-tab-title') || undefined}>
              {tab.title}
            </span>
            {tab.subtitle ? (
              <span
                data-slot="subtitle"
                className={cx(!unstyled && 'kumi-tab-subtitle') || undefined}
              >
                {tab.subtitle}
              </span>
            ) : null}
          </span>
        )}
        {tab.badge !== undefined && !isCompactPinned && !isRenaming ? (
          <span data-slot="badge" className={cx(!unstyled && 'kumi-tab-badge') || undefined}>
            {tab.badge}
          </span>
        ) : null}
      </span>
    )

    const tabElement: ReactElement = (
      <div
        {...dndAttrs}
        ref={getTabRefCallback(tab.id, dndProps?.ref)}
        id={getTabElementId(baseId, tab.id)}
        role="tab"
        aria-selected={isActive}
        aria-controls={getPanelElementId(baseId, tab.id)}
        aria-disabled={tab.disabled || undefined}
        aria-label={isCompactPinned ? tab.title : undefined}
        tabIndex={tab.id === rovingTabId ? 0 : -1}
        aria-describedby={
          hasRenderedHoverPreview && hoverPreview?.tabId === tab.id ? hoverPreviewId : undefined
        }
        data-slot="tab"
        data-tab-id={tab.id}
        data-active={isActive ? '' : undefined}
        data-pinned={tab.pinned ? '' : undefined}
        data-preview={tab.preview ? '' : undefined}
        data-dirty={tab.dirty ? '' : undefined}
        data-status={status}
        data-disabled={tab.disabled ? '' : undefined}
        data-renaming={isRenaming ? '' : undefined}
        data-pinned-compact={isCompactPinned ? '' : undefined}
        data-close-locked={isNormalLocked ? '' : undefined}
        data-dragging={dndProps?.isDragging ? '' : undefined}
        data-menu-open={tabActionMenuTabId === tab.id ? '' : undefined}
        style={tabInlineStyle}
        className={cx(!unstyled && 'kumi-tab', classNames.tab) || undefined}
        onPointerDown={(event) => {
          invokeOptionalListener(dndListeners, 'onPointerDown', event)
        }}
        onMouseDown={(event) => {
          if (event.button === 1) {
            event.preventDefault()
          }
          invokeOptionalListener(dndListeners, 'onMouseDown', event)
        }}
        onClick={() => {
          if (tab.disabled || isRenaming) return
          setFocusedTabId(tab.id)
          ctx.activate(tab.id)
        }}
        onAuxClick={(event) => {
          if (event.button !== 1) return
          if (!tab.disabled && !tab.pinned && tab.closable !== false && !isLastTabCloseLocked) {
            event.preventDefault()
            void ctx.close(tab.id)
          }
        }}
        onDoubleClick={(event) => {
          event.stopPropagation()
          if (tab.disabled || isRenaming) return
          if (tab.preview && ctx.capabilities.canKeepOpen) {
            ctx.keepOpen(tab.id)
          } else if (tab.renameable && ctx.capabilities.canRename) {
            startRename(tab)
          }
        }}
        onFocus={(event) => {
          if (!tab.disabled) {
            setFocusedTabId(tab.id)
          }
          openHoverPreview(
            tab.id,
            event.currentTarget,
            isRenaming,
            Boolean(dndProps?.isDragging),
            0
          )
        }}
        onBlur={() => {
          clearHoverPreviewTimer()
          setHoverPreview((prev) => (prev?.tabId === tab.id ? null : prev))
        }}
        onKeyDown={(event) => {
          if (dndIntegration?.isDragActive || dndProps?.isDragging) {
            return
          }
          const isSpaceKey = event.key === ' ' || event.code === 'Space'
          const isEditableTarget =
            event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
          if (dndIntegration && isSpaceKey && !isRenaming && !tab.disabled && !isEditableTarget) {
            invokeOptionalListener(dndListeners, 'onKeyDown', event)
            if (event.defaultPrevented) {
              return
            }
          }
          handleTabKeyDown(tab, event)
          if (!event.defaultPrevented) {
            invokeOptionalListener(dndListeners, 'onKeyDown', event)
          }
        }}
        onMouseEnter={(event) => {
          openHoverPreview(
            tab.id,
            event.currentTarget,
            isRenaming,
            Boolean(dndProps?.isDragging),
            HOVER_PREVIEW_DELAY_MS
          )
        }}
        onMouseLeave={() => {
          clearHoverPreviewTimer()
          setHoverPreview((prev) => (prev?.tabId === tab.id ? null : prev))
        }}
      >
        {mainContent}
        {(() => {
          const standaloneDirtyDot = tab.dirty ? (
            <span
              data-slot="dirty-dot"
              aria-hidden="true"
              className={
                cx(!unstyled && 'kumi-tab-dirty-dot kumi-tab-dirty-dot-standalone') || undefined
              }
            />
          ) : null

          if (renderTabAction !== undefined) {
            const customActionNode = renderTabAction(tab, renderState)
            return customActionNode ?? standaloneDirtyDot
          }

          if (tabAction === 'menu') {
            const hasMenuActions =
              getMenuItems !== undefined ||
              ctx.getRegistryMenuItems !== undefined ||
              ctx.capabilities.canClose ||
              ctx.capabilities.canPin ||
              ctx.capabilities.canKeepOpen ||
              ctx.capabilities.canRename ||
              ctx.capabilities.canDuplicate ||
              ctx.capabilities.canReopenClosed
            const showTabMenuButton = !isCompactPinned && !tab.disabled && hasMenuActions
            if (
              !showTabMenuButton ||
              (closeButtonVisibility === 'active' && !isActive && tab.dirty)
            ) {
              return standaloneDirtyDot
            }
            const isMenuOpen = tabActionMenuTabId === tab.id
            const menuItems = isMenuOpen ? buildMenuForTab(tab) : []
            return (
              <DropdownMenuAdapter
                open={isMenuOpen}
                onOpenChange={(nextOpen) => {
                  if (nextOpen) {
                    dismissHoverPreview()
                    if (buildMenuForTab(tab).length === 0) return
                  }
                  setTabActionMenuTabId(nextOpen ? tab.id : null)
                }}
                items={menuItems}
                finalFocus={menuFinalFocus}
                unstyled={unstyled}
                ariaLabel={labels.moreActions}
                trigger={
                  <button
                    type="button"
                    tabIndex={-1}
                    data-slot="tabAction"
                    data-menu-open={isMenuOpen ? '' : undefined}
                    aria-label={labels.moreActions}
                    aria-hidden={closeButtonVisibility === 'active' && !isActive ? true : undefined}
                    disabled={closeButtonVisibility === 'active' && !isActive ? true : undefined}
                    className={cx(!unstyled && 'kumi-tab-close', classNames.tabClose) || undefined}
                    onPointerDown={(event) => {
                      event.stopPropagation()
                    }}
                    onClick={(event) => {
                      event.stopPropagation()
                    }}
                  >
                    {tab.dirty ? (
                      <span
                        data-slot="dirty-dot"
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-tab-dirty-dot') || undefined}
                      />
                    ) : null}
                    <span
                      aria-hidden="true"
                      className={cx(!unstyled && 'kumi-tab-close-icon') || undefined}
                    >
                      {tabActionIcon ?? <MoreHorizontal size={12} aria-hidden="true" />}
                    </span>
                  </button>
                }
              />
            )
          }

          if (showCloseButton && !(closeButtonVisibility === 'active' && !isActive && tab.dirty)) {
            return (
              <button
                type="button"
                tabIndex={-1}
                data-slot="tabClose"
                aria-label={labels.closeTab(tab.title)}
                aria-hidden={closeButtonVisibility === 'active' && !isActive ? true : undefined}
                disabled={closeButtonVisibility === 'active' && !isActive ? true : undefined}
                className={cx(!unstyled && 'kumi-tab-close', classNames.tabClose) || undefined}
                onPointerDown={(event) => {
                  event.stopPropagation()
                }}
                onClick={(event) => {
                  event.stopPropagation()
                  const engagedLock = event.detail > 0
                  if (engagedLock) {
                    lockForElement(tabElementRefs.current.get(tab.id) ?? null)
                  }
                  void ctx.close(tab.id).then((closed) => {
                    if (engagedLock && !closed) {
                      releaseLock()
                    }
                  })
                }}
              >
                {tab.dirty ? (
                  <span
                    data-slot="dirty-dot"
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-tab-dirty-dot') || undefined}
                  />
                ) : null}
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-tab-close-icon') || undefined}
                >
                  {closeIcon ?? <X size={12} aria-hidden="true" />}
                </span>
              </button>
            )
          }

          return standaloneDirtyDot
        })()}
      </div>
    )

    const dropBefore =
      dndIntegration?.dropIndicator?.index === index &&
      dndIntegration.dropIndicator.position === 'before'
        ? dndIntegration.renderDropIndicator?.('before')
        : null
    const dropAfter =
      dndIntegration?.dropIndicator?.index === index &&
      dndIntegration.dropIndicator.position === 'after'
        ? dndIntegration.renderDropIndicator?.('after')
        : null

    const hasPotentialMenuActions =
      getMenuItems !== undefined ||
      ctx.getRegistryMenuItems !== undefined ||
      ctx.capabilities.canClose ||
      ctx.capabilities.canPin ||
      (Boolean(tab.preview) && ctx.capabilities.canKeepOpen) ||
      (Boolean(tab.renameable) && ctx.capabilities.canRename) ||
      ctx.capabilities.canDuplicate ||
      ctx.capabilities.canReopenClosed

    const tabTriggerElement: ReactElement =
      tab.tooltip !== undefined ? (
        <TooltipAdapter
          label={tab.tooltip}
          disabled={isRenaming || Boolean(hoverPreviewRenderer)}
          unstyled={unstyled}
        >
          {tabElement}
        </TooltipAdapter>
      ) : (
        tabElement
      )

    return (
      <Fragment key={tab.id}>
        {dropBefore}
        <ContextMenuAdapter
          disabled={!contextMenu || Boolean(tab.disabled) || isRenaming || !hasPotentialMenuActions}
          onOpenChange={(nextOpen) => {
            if (nextOpen) {
              dismissHoverPreview()
            }
          }}
          getItems={() => buildMenuForTab(tab)}
          finalFocus={menuFinalFocus}
          unstyled={unstyled}
          ariaLabel={labels.moreActions}
        >
          {tabTriggerElement}
        </ContextMenuAdapter>
        {dropAfter}
      </Fragment>
    )
  }

  const rawTabsList = (
    <>
      {tabs.map((tab, index) =>
        dndIntegration?.wrapTab ? (
          <Fragment key={tab.id}>
            {dndIntegration.wrapTab(tab, index, (dndProps) =>
              renderSingleTab(tab, index, dndProps)
            )}
          </Fragment>
        ) : (
          renderSingleTab(tab, index)
        )
      )}
      {dndIntegration?.dropIndicator?.index === tabs.length
        ? dndIntegration.renderDropIndicator?.('after')
        : null}
    </>
  )

  const listContent = dndIntegration?.wrapList ? dndIntegration.wrapList(rawTabsList) : rawTabsList

  const hasNewTabMenu = Boolean(
    (newTabMenuItems !== undefined && newTabMenuItems.length > 0) ||
    getNewTabMenuItems !== undefined
  )
  const shouldRenderNewTabControl =
    newTabButton === false
      ? false
      : hasNewTabMenu || (newTabButton === true && onNewTab !== undefined)
  const resolvedNewTabMenuItems = newTabMenuOpen
    ? getNewTabMenuItems
      ? getNewTabMenuItems()
      : (newTabMenuItems ?? [])
    : []

  const newTabControlNode: ReactNode = shouldRenderNewTabControl ? (
    hasNewTabMenu ? (
      <DropdownMenuAdapter
        open={newTabMenuOpen}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            dismissHoverPreview()
            const nextItems = getNewTabMenuItems ? getNewTabMenuItems() : (newTabMenuItems ?? [])
            if (nextItems.length === 0) return
          }
          setNewTabMenuOpen(nextOpen)
        }}
        items={resolvedNewTabMenuItems}
        unstyled={unstyled}
        ariaLabel={labels.newTabMenu}
        trigger={
          <IconButtonAdapter
            label={labels.newTab}
            icon={<Plus size={14} aria-hidden="true" />}
            showTooltip={false}
            unstyled={unstyled}
            data-slot="new-tab-menu-trigger"
            className={cx(!unstyled && 'kumi-tab-new-btn') || undefined}
          />
        }
      />
    ) : onNewTab ? (
      <IconButtonAdapter
        label={labels.newTab}
        icon={<Plus size={14} aria-hidden="true" />}
        unstyled={unstyled}
        data-slot="new-tab-button"
        className={cx(!unstyled && 'kumi-tab-new-btn') || undefined}
        onClick={onNewTab}
      />
    ) : null
  ) : null

  const showOverflowMenu = tabs.length > 0 && overflowState.isOverflowing
  const showActiveActionsMenu = tabs.length > 0 && showActionsButton && activeTab !== null

  useEffect(() => {
    if (!showOverflowMenu && (overflowOpen || overflowQuery !== '')) {
      setOverflowOpen(false)
      setOverflowQuery('')
    }
  }, [showOverflowMenu, overflowOpen, overflowQuery])

  useEffect(() => {
    if (!showActiveActionsMenu && actionsMenuOpen) {
      setActionsMenuOpen(false)
    }
  }, [showActiveActionsMenu, actionsMenuOpen])

  useEffect(() => {
    if ((!shouldRenderNewTabControl || !hasNewTabMenu) && newTabMenuOpen) {
      setNewTabMenuOpen(false)
    }
  }, [shouldRenderNewTabControl, hasNewTabMenu, newTabMenuOpen])

  const handleOverflowKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const key = event.key
    if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') {
      return
    }
    const isSearchTarget =
      event.target instanceof HTMLInputElement && event.target.dataset.slot === 'overflow-search'
    if (isSearchTarget && (key === 'Home' || key === 'End')) {
      return
    }
    const container = overflowMenuRef.current
    if (!container) return
    const searchEl = container.querySelector<HTMLInputElement>('[data-slot="overflow-search"]')
    const options = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        '[data-slot="overflow-item-select"]:not(:disabled)'
      )
    )
    if (isSearchTarget) {
      if (options.length === 0) return
      event.preventDefault()
      event.stopPropagation()
      const targetOption = key === 'ArrowDown' ? options[0] : options[options.length - 1]
      targetOption?.focus()
      return
    }
    const focusables: HTMLElement[] = [...(searchEl ? [searchEl] : []), ...options]
    if (focusables.length === 0) return
    event.preventDefault()
    event.stopPropagation()
    if (key === 'Home') {
      ;(options[0] ?? focusables[0])?.focus()
      return
    }
    if (key === 'End') {
      ;(options[options.length - 1] ?? focusables[focusables.length - 1])?.focus()
      return
    }
    const currentEl = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const currentIdx = currentEl ? focusables.indexOf(currentEl) : -1
    const nextIdx =
      key === 'ArrowDown'
        ? currentIdx < 0
          ? 0
          : (currentIdx + 1) % focusables.length
        : currentIdx <= 0
          ? focusables.length - 1
          : currentIdx - 1
    focusables[nextIdx]?.focus()
  }, [])

  if (!isVisible) {
    return null
  }

  return (
    <div
      {...rest}
      ref={ref}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="bar"
      data-variant={variant}
      data-size={size}
      data-density={density}
      data-orientation={orientation}
      data-overflow-mode={overflowMode}
      data-close-visibility={closeButtonVisibility}
      data-window-drag-region={windowDragRegion ? '' : undefined}
      data-close-locked={isLocked ? '' : undefined}
      style={style}
      className={cx(!unstyled && 'kumi-tab-bar', classNames.bar, className) || undefined}
      onPointerLeave={(event) => {
        releaseLock()
        onPointerLeave?.(event)
      }}
      onMouseLeave={(event) => {
        releaseLock()
        onMouseLeave?.(event)
      }}
    >
      {leading !== undefined ? (
        <div data-slot="leading" className={cx(!unstyled && 'kumi-tab-bar-leading') || undefined}>
          {leading}
        </div>
      ) : null}

      <div
        data-slot="tabs-region"
        className={cx(!unstyled && 'kumi-tab-bar-tabs-region') || undefined}
      >
        {orientation === 'horizontal' && overflowState.isOverflowing ? (
          <IconButtonAdapter
            label={labels.scrollPrevious ?? 'Scroll to previous tabs'}
            icon={<ChevronLeft size={14} aria-hidden="true" />}
            disabled={!overflowState.canScrollStart}
            showTooltip={false}
            unstyled={unstyled}
            data-slot="scroll-start"
            className={cx(!unstyled && 'kumi-tab-scroll-btn') || undefined}
            onClick={() => scrollTabsBy('start')}
          />
        ) : null}

        <div
          ref={setListRef}
          role="tablist"
          aria-label={labels.tabList}
          aria-orientation={orientation}
          data-slot="list"
          data-overflow-start={overflowState.canScrollStart ? '' : undefined}
          data-overflow-end={overflowState.canScrollEnd ? '' : undefined}
          className={cx(!unstyled && 'kumi-tab-list', classNames.list) || undefined}
          onScroll={() => {
            updateOverflow()
            dismissHoverPreview()
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setFocusedTabId(null)
            }
          }}
          onDragOver={dndIntegration?.onListDragOver}
          onDragLeave={dndIntegration?.onListDragLeave}
          onDrop={dndIntegration?.onListDrop}
        >
          {listContent}
        </div>

        {orientation === 'horizontal' && overflowState.isOverflowing ? (
          <IconButtonAdapter
            label={labels.scrollNext ?? 'Scroll to next tabs'}
            icon={<ChevronRight size={14} aria-hidden="true" />}
            disabled={!overflowState.canScrollEnd}
            showTooltip={false}
            unstyled={unstyled}
            data-slot="scroll-end"
            className={cx(!unstyled && 'kumi-tab-scroll-btn') || undefined}
            onClick={() => scrollTabsBy('end')}
          />
        ) : null}

        {newTabControlNode !== null || inlineTrailing !== undefined ? (
          <div
            data-slot="inline-trailing"
            className={cx(!unstyled && 'kumi-tab-bar-inline-trailing') || undefined}
          >
            {newTabControlNode}
            {inlineTrailing}
          </div>
        ) : null}
      </div>

      <div
        data-slot="spacer"
        className={cx(!unstyled && 'kumi-tab-bar-spacer') || undefined}
        onDoubleClick={handleSpacerDoubleClick}
      />

      {showOverflowMenu || showActiveActionsMenu || trailing !== undefined ? (
        <div data-slot="trailing" className={cx(!unstyled && 'kumi-tab-bar-trailing') || undefined}>
          {showOverflowMenu ? (
            <PopoverAdapter
              open={overflowOpen}
              onOpenChange={(nextOpen) => {
                if (nextOpen) dismissHoverPreview()
                setOverflowOpen(nextOpen)
                if (!nextOpen) {
                  setOverflowQuery('')
                }
              }}
              initialFocus={overflowSearchInputRef}
              unstyled={unstyled}
              ariaLabel={labels.overflowMenu}
              popupClassName={cx(!unstyled && 'kumi-tab-overflow-popup') || undefined}
              trigger={
                <IconButtonAdapter
                  label={labels.overflowMenu}
                  icon={<ChevronDown size={14} aria-hidden="true" />}
                  showTooltip={false}
                  unstyled={unstyled}
                  data-slot="overflow-trigger"
                  className={cx(!unstyled && 'kumi-tab-overflow-btn') || undefined}
                />
              }
            >
              <div
                ref={overflowMenuRef}
                data-slot="overflow-menu"
                className={cx(!unstyled && 'kumi-tab-overflow-menu') || undefined}
                onKeyDown={handleOverflowKeyDown}
              >
                <div
                  data-slot="overflow-search-box"
                  className={cx(!unstyled && 'kumi-tab-overflow-search-box') || undefined}
                >
                  <Search
                    size={13}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-tab-overflow-search-icon') || undefined}
                  />
                  <input
                    ref={overflowSearchInputRef}
                    type="search"
                    value={overflowQuery}
                    placeholder={labels.searchTabsPlaceholder}
                    aria-label={labels.searchTabsPlaceholder}
                    aria-controls={`${baseId}-overflow-listbox`}
                    data-slot="overflow-search"
                    className={cx(!unstyled && 'kumi-tab-overflow-search') || undefined}
                    onChange={(event) => setOverflowQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') return
                      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                        return
                      }
                      if (event.key === 'Home' || event.key === 'End') {
                        event.stopPropagation()
                        return
                      }
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        const firstEnabled = filteredOverflowTabs.find((t) => !t.disabled)
                        if (firstEnabled) {
                          event.preventDefault()
                          ctx.activate(firstEnabled.id)
                          setOverflowOpen(false)
                          setOverflowQuery('')
                        }
                      }
                      event.stopPropagation()
                    }}
                  />
                </div>
                <div
                  id={`${baseId}-overflow-listbox`}
                  role="listbox"
                  aria-label={labels.overflowMenu}
                  data-slot="overflow-list"
                  className={cx(!unstyled && 'kumi-tab-overflow-list') || undefined}
                >
                  {filteredOverflowTabs.length === 0 ? (
                    <div
                      data-slot="overflow-empty"
                      className={cx(!unstyled && 'kumi-tab-overflow-empty') || undefined}
                    >
                      {labels.noMatchingTabs}
                    </div>
                  ) : (
                    filteredOverflowTabs.map((tab) => {
                      const status: TabStatus = tab.status ?? 'idle'
                      const isTabActive = tab.id === activeId
                      const canCloseInList =
                        ctx.capabilities.canClose &&
                        !tab.disabled &&
                        !tab.pinned &&
                        tab.closable !== false &&
                        !isLastTabCloseLocked
                      return (
                        <div
                          key={tab.id}
                          role="none"
                          data-slot="overflow-item"
                          data-active={isTabActive ? '' : undefined}
                          data-status={status}
                          className={cx(!unstyled && 'kumi-tab-overflow-item') || undefined}
                        >
                          <button
                            type="button"
                            role="option"
                            aria-selected={isTabActive}
                            aria-disabled={tab.disabled || undefined}
                            disabled={tab.disabled}
                            data-slot="overflow-item-select"
                            className={cx(!unstyled && 'kumi-tab-overflow-item-btn') || undefined}
                            onClick={() => {
                              if (tab.disabled) return
                              ctx.activate(tab.id)
                              setOverflowOpen(false)
                              setOverflowQuery('')
                            }}
                          >
                            {tab.pinned ? (
                              <Pin
                                size={12}
                                aria-hidden="true"
                                className={cx(!unstyled && 'kumi-tab-overflow-pin') || undefined}
                              />
                            ) : null}
                            {status !== 'idle'
                              ? renderDefaultStatusIndicator(status, labels, unstyled, undefined)
                              : null}
                            <span
                              className={
                                cx(!unstyled && 'kumi-tab-overflow-item-title') || undefined
                              }
                            >
                              {tab.title}
                            </span>
                            {tab.subtitle ? (
                              <span
                                className={
                                  cx(!unstyled && 'kumi-tab-overflow-item-subtitle') || undefined
                                }
                              >
                                {tab.subtitle}
                              </span>
                            ) : null}
                          </button>
                          {canCloseInList ? (
                            <button
                              type="button"
                              aria-label={labels.closeTab(tab.title)}
                              data-slot="overflow-item-close"
                              className={
                                cx(!unstyled && 'kumi-tab-overflow-item-close') || undefined
                              }
                              onClick={(event) => {
                                event.stopPropagation()
                                void ctx.close(tab.id)
                              }}
                            >
                              <X size={12} aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            </PopoverAdapter>
          ) : null}

          {showActiveActionsMenu && activeTab ? (
            <DropdownMenuAdapter
              open={actionsMenuOpen}
              onOpenChange={(nextOpen) => {
                if (nextOpen) {
                  dismissHoverPreview()
                  if (buildMenuForTab(activeTab).length === 0) return
                }
                setActionsMenuOpen(nextOpen)
              }}
              items={actionsMenuOpen ? buildMenuForTab(activeTab) : []}
              finalFocus={menuFinalFocus}
              unstyled={unstyled}
              ariaLabel={labels.moreActions}
              trigger={
                <IconButtonAdapter
                  label={labels.moreActions}
                  icon={actionsButtonIcon ?? <MoreHorizontal size={14} aria-hidden="true" />}
                  showTooltip={false}
                  unstyled={unstyled}
                  data-slot="actions-button"
                  className={cx(!unstyled && 'kumi-tab-actions-btn') || undefined}
                />
              }
            />
          ) : null}

          {trailing}
        </div>
      ) : null}

      {keyboardMenu && keyboardMenuTab ? (
        <ContextMenuAdapter
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              setKeyboardMenu(null)
            }
          }}
          anchor={keyboardMenu.anchor}
          items={buildMenuForTab(keyboardMenuTab)}
          finalFocus={() => {
            if (renamingTabIdRef.current !== null) return false
            return keyboardMenu.anchor.isConnected ? keyboardMenu.anchor : false
          }}
          unstyled={unstyled}
          ariaLabel={labels.moreActions}
        >
          <span hidden aria-hidden="true" />
        </ContextMenuAdapter>
      ) : null}

      {hasRenderedHoverPreview && hoverPreview ? (
        <PortalAdapter
          unstyled={unstyled}
          className={cx(!unstyled && 'kumi-tab-hover-preview-portal') || undefined}
        >
          <div
            id={hoverPreviewId}
            role="tooltip"
            data-slot="hover-preview"
            style={{
              position: 'fixed',
              top: `${hoverPreview.top}px`,
              left: `${hoverPreview.left}px`,
              zIndex: 'var(--kumi-z-tooltip)'
            }}
            className={cx(!unstyled && 'kumi-tab-hover-preview') || undefined}
          >
            {renderedHoverPreview}
          </div>
        </PortalAdapter>
      ) : null}
    </div>
  )
}

export function TabBar(props: TabGroupBarProps): ReactNode {
  return <TabBarBase {...props} />
}
