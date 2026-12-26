// Five-segment accessible TabBar orchestrating variants, sizes, density, RTL keyboard nav, inline rename, 3-way menu, overflow search, pointer close lock, and hover preview.
import { ChevronLeft, ChevronRight, MoreHorizontal, Plus } from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode
} from 'react'
import {
  ContextMenuAdapter,
  DropdownMenuAdapter,
  IconButtonAdapter,
  useIsomorphicLayoutEffect
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { buildTabMenuItems, useTabGroupInternal } from './context.js'
import { usePointerCloseLock } from './pointerCloseLock.js'
import { TabBarItem } from './TabBarItem.js'
import {
  computeHoverPreviewPosition,
  TabHoverPreview,
  type HoverPreviewState
} from './TabHoverPreview.js'
import { TabOverflowMenu } from './TabOverflowMenu.js'
import {
  computeOverflowState,
  INITIAL_OVERFLOW,
  isElementRtl,
  useIsCoarsePointer,
  type OverflowState
} from './tabBarUtils.js'
import type { TabGroupBarProps, TabItem } from './types.js'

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

interface KeyboardMenuState {
  readonly tabId: string
  readonly anchor: HTMLElement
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
  const tabWrapperRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const tabTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const tabWrapperRefCallbacksRef = useRef<
    Map<
      string,
      {
        readonly dndRef: ((el: HTMLElement | null) => void) | undefined
        readonly callback: (el: HTMLDivElement | null) => void
      }
    >
  >(new Map())
  const tabTriggerRefCallbacksRef = useRef<Map<string, (el: HTMLButtonElement | null) => void>>(
    new Map()
  )
  const renameInputRef = useRef<HTMLInputElement | null>(null)
  const renamingTabIdRef = useRef<string | null>(null)
  const renameHandledRef = useRef<boolean>(false)
  const pendingFocusAfterDeleteRef = useRef<boolean>(false)
  const hoverPreviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activeIdRef = useRef<string | null>(activeId)
  useIsomorphicLayoutEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])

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

  const dismissHoverPreviewForTab = useCallback(
    (tabId: string) => {
      clearHoverPreviewTimer()
      setHoverPreview((prev) => (prev?.tabId === tabId ? null : prev))
    },
    [clearHoverPreviewTimer]
  )

  const getTabWrapperRefCallback = useCallback(
    (tabId: string, dndRef: ((el: HTMLElement | null) => void) | undefined) => {
      const existing = tabWrapperRefCallbacksRef.current.get(tabId)
      if (existing && existing.dndRef === dndRef) {
        return existing.callback
      }
      const callback = (el: HTMLDivElement | null) => {
        if (el) {
          tabWrapperRefs.current.set(tabId, el)
        } else {
          tabWrapperRefs.current.delete(tabId)
        }
        dndRef?.(el)
      }
      tabWrapperRefCallbacksRef.current.set(tabId, { dndRef, callback })
      return callback
    },
    []
  )

  const getTabTriggerRefCallback = useCallback((tabId: string) => {
    let cb = tabTriggerRefCallbacksRef.current.get(tabId)
    if (!cb) {
      cb = (el: HTMLButtonElement | null) => {
        if (el) {
          tabTriggerRefs.current.set(tabId, el)
        } else {
          tabTriggerRefs.current.delete(tabId)
        }
      }
      tabTriggerRefCallbacksRef.current.set(tabId, cb)
    }
    return cb
  }, [])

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
    const el =
      tabWrapperRefs.current.get(currentActiveId) ?? tabTriggerRefs.current.get(currentActiveId)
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

  const dndListRefCallback = dndIntegration?.listRefCallback
  const setListRef = useCallback(
    (el: HTMLDivElement | null) => {
      listRef.current = el
      dndListRefCallback?.(el)
    },
    [dndListRefCallback]
  )

  useEffect(() => {
    return () => {
      clearHoverPreviewTimer()
    }
  }, [clearHoverPreviewTimer])

  useEffect(() => {
    const validIds = new Set(tabs.map((tab) => tab.id))
    for (const tabId of tabWrapperRefCallbacksRef.current.keys()) {
      if (!validIds.has(tabId)) {
        tabWrapperRefCallbacksRef.current.delete(tabId)
      }
    }
    for (const tabId of tabTriggerRefCallbacksRef.current.keys()) {
      if (!validIds.has(tabId)) {
        tabTriggerRefCallbacksRef.current.delete(tabId)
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
      tabTriggerRefs.current.get(nextFocusId)?.focus()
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
        tabTriggerRefs.current.get(tabId)?.focus()
      }
    },
    [ctx, renameDraft]
  )

  const cancelRename = useCallback((tabId: string) => {
    if (renameHandledRef.current) return
    renameHandledRef.current = true
    renamingTabIdRef.current = null
    setRenamingTabId(null)
    tabTriggerRefs.current.get(tabId)?.focus()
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
        setHoverPreview(computeHoverPreviewPosition(tabId, target, orientation, dir))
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

  const handleCloseWithPointerLock = useCallback(
    (tabId: string, isPointerClick: boolean) => {
      if (isPointerClick) {
        const wrapperEl = tabWrapperRefs.current.get(tabId) ?? null
        const triggerEl = tabTriggerRefs.current.get(tabId) ?? null
        const measureEl =
          wrapperEl && wrapperEl.getBoundingClientRect().width > 0 ? wrapperEl : triggerEl
        lockForElement(measureEl)
      }
      void ctx.close(tabId).then((closed) => {
        if (isPointerClick && !closed) {
          releaseLock()
        }
      })
    },
    [ctx, lockForElement, releaseLock]
  )

  const handleTabActionMenuOpenChange = useCallback(
    (tab: TabItem<unknown>, nextOpen: boolean) => {
      if (nextOpen) {
        dismissHoverPreview()
        if (buildMenuForTab(tab).length === 0) return
      }
      setTabActionMenuTabId(nextOpen ? tab.id : null)
    },
    [buildMenuForTab, dismissHoverPreview]
  )

  const handleTabKeyDown = useCallback(
    (tab: TabItem<unknown>, event: KeyboardEvent<HTMLButtonElement>) => {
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
        tabTriggerRefs.current.get(targetTab.id)?.focus()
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
  ): ReactNode => (
    <TabBarItem
      key={tab.id}
      ctx={ctx}
      tab={tab}
      index={index}
      isActive={tab.id === activeId}
      isRoving={tab.id === rovingTabId}
      isRenaming={renamingTabId === tab.id}
      renameDraft={renameDraft}
      renameInputRef={renameInputRef}
      renameHandledRef={renameHandledRef}
      pinnedCompact={pinnedCompact}
      lockedWidth={lockedWidth}
      isLastTabCloseLocked={isLastTabCloseLocked}
      contextMenu={contextMenu}
      closeButtonVisibility={closeButtonVisibility}
      tabAction={tabAction}
      closeIcon={closeIcon}
      tabActionIcon={tabActionIcon}
      tabActionMenuOpen={tabActionMenuTabId === tab.id}
      hoverPreviewActive={hasRenderedHoverPreview && hoverPreview?.tabId === tab.id}
      hoverPreviewId={hoverPreviewId}
      hasHoverPreviewRenderer={Boolean(hoverPreviewRenderer)}
      dndProps={dndProps}
      dndIntegration={dndIntegration}
      getWrapperRef={getTabWrapperRefCallback}
      getTriggerRef={getTabTriggerRefCallback}
      getMenuItems={getMenuItems}
      renderTab={renderTab}
      renderTabAction={renderTabAction}
      renderStatusIndicator={renderStatusIndicator}
      buildMenuForTab={buildMenuForTab}
      menuFinalFocus={menuFinalFocus}
      onFocusTab={setFocusedTabId}
      onStartRename={startRename}
      onRenameDraftChange={setRenameDraft}
      onCommitRename={commitRename}
      onCancelRename={cancelRename}
      onTabActionMenuOpenChange={handleTabActionMenuOpenChange}
      onCloseWithPointerLock={handleCloseWithPointerLock}
      onTabKeyDown={handleTabKeyDown}
      onOpenHoverPreview={openHoverPreview}
      onDismissHoverPreviewForTab={dismissHoverPreviewForTab}
      onDismissAllHoverPreviews={dismissHoverPreview}
    />
  )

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

  if (!isVisible) {
    return null
  }

  return (
    <div
      {...rest}
      ref={ref}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density === 'compact' ? 'compact' : undefined}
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
            <TabOverflowMenu
              baseId={baseId}
              tabs={tabs}
              activeId={activeId}
              open={overflowOpen}
              query={overflowQuery}
              canClose={ctx.capabilities.canClose}
              isLastTabCloseLocked={isLastTabCloseLocked}
              labels={labels}
              unstyled={unstyled}
              onOpenChange={(nextOpen) => {
                if (nextOpen) dismissHoverPreview()
                setOverflowOpen(nextOpen)
              }}
              onQueryChange={setOverflowQuery}
              onActivateTab={(tabId) => ctx.activate(tabId)}
              onCloseTab={(tabId) => ctx.close(tabId)}
            />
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
        <TabHoverPreview
          id={hoverPreviewId}
          position={hoverPreview}
          content={renderedHoverPreview}
          unstyled={unstyled}
        />
      ) : null}
    </div>
  )
}

export function TabBar(props: TabGroupBarProps): ReactNode {
  return <TabBarBase {...props} />
}
