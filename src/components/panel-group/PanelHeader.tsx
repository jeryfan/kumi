// Adaptive panel header with grouped item tabs, Layer 1 status micro-indicators, action buttons, and unified Dropdown/Context menu (internal).
import {
  Columns2,
  GripVertical,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PanelBottom,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  PanelTop,
  SlidersHorizontal,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
  type ReactNode
} from 'react'
import { ContextMenuAdapter, DropdownMenuAdapter, IconButtonAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import type { PanelControllerInternalBridge } from './controller.js'
import type {
  PanelCloseButtonVisibility,
  PanelControllerHandle,
  PanelGroupClassNames,
  PanelGroupLabels,
  PanelHeaderActionsContext,
  PanelItem,
  PanelItemStatus,
  PanelLayoutMode,
  PanelLeafNode,
  PanelMenuItem,
  PanelMenuResult,
  PanelMoreActionsButtonMode
} from './types.js'

const COARSE_POINTER_QUERY = '(pointer: coarse)'

function subscribeCoarsePointer(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => undefined
  }
  const mql = window.matchMedia(COARSE_POINTER_QUERY)
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }
  return () => undefined
}

function getCoarsePointerSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia(COARSE_POINTER_QUERY).matches
}

function useIsCoarsePointer(): boolean {
  return useSyncExternalStore(subscribeCoarsePointer, getCoarsePointerSnapshot, () => false)
}

export const DEFAULT_PANEL_GROUP_LABELS: PanelGroupLabels = {
  resizeHandle: 'Resize panels',
  splitPanel: 'Split panel',
  splitRight: 'Split right',
  splitDown: 'Split down',
  splitLeft: 'Split left',
  splitUp: 'Split up',
  groupPanels: 'Group panels',
  ungroupPanels: 'Ungroup panels',
  maximizePanel: 'Maximize panel',
  unmaximizePanel: 'Restore panel',
  collapsePanel: 'Collapse panel',
  expandPanel: 'Expand panel',
  equalizeSizes: 'Equalize sizes',
  closePanel: (title: string) => (title ? `Close ${title}` : 'Close panel'),
  moreActions: 'More panel actions',
  loading: 'Loading',
  running: 'Running',
  error: 'Error',
  panelTabs: 'Panel tabs'
}

export interface PanelHeaderProps {
  readonly panel: PanelLeafNode
  readonly panelBaseId: string
  readonly activeItem: PanelItem<unknown> | null
  readonly active: boolean
  readonly maximized: boolean
  readonly totalPanels: number
  readonly secondaryPanelCount: number
  readonly layoutMode?: PanelLayoutMode
  readonly closeButtonVisibility: PanelCloseButtonVisibility
  readonly draggable: boolean
  readonly contextMenu: boolean
  readonly moreActionsButton: PanelMoreActionsButtonMode
  readonly moreActionsIcon?: ReactNode
  readonly unstyled: boolean
  readonly labels: PanelGroupLabels
  readonly classNames?: PanelGroupClassNames
  readonly controller: PanelControllerHandle
  readonly internalBridge?: PanelControllerInternalBridge
  readonly getMenuItems?: (
    panel: PanelLeafNode,
    item: PanelItem<unknown> | null
  ) => PanelMenuResult | readonly PanelMenuItem[]
  readonly renderHeaderActions?: (ctx: PanelHeaderActionsContext) => ReactNode
  readonly renderStatusIndicator?: (ctx: {
    readonly status: PanelItemStatus
    readonly item: PanelItem<unknown>
  }) => ReactNode
  readonly onStartDrag: (
    event: PointerEvent<HTMLElement>,
    panel: PanelLeafNode,
    item: PanelItem<unknown>,
    kind: 'panel' | 'item'
  ) => void
}

export function PanelHeader({
  panel,
  panelBaseId,
  activeItem,
  active,
  maximized,
  totalPanels,
  secondaryPanelCount,
  layoutMode,
  closeButtonVisibility,
  draggable,
  contextMenu,
  moreActionsButton,
  moreActionsIcon,
  unstyled,
  labels,
  classNames,
  controller,
  internalBridge,
  getMenuItems,
  renderHeaderActions,
  renderStatusIndicator,
  onStartDrag
}: PanelHeaderProps): ReactNode {
  const { dir } = useKumi()
  const isCoarsePointer = useIsCoarsePointer()
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [tabsOverflow, setTabsOverflow] = useState<{ start: boolean; end: boolean }>({
    start: false,
    end: false
  })
  const contextTargetItemRef = useRef<PanelItem<unknown> | null>(activeItem)
  const tabsListRef = useRef<HTMLDivElement | null>(null)

  const primaryConfig = internalBridge?.getPrimaryConfig()
  const isPrimaryPanel = Boolean(primaryConfig && panel.id === primaryConfig.panelId)
  const hasMultipleItems = panel.items.length >= 2

  useEffect(() => {
    if (!hasMultipleItems) {
      setTabsOverflow((prev) => (prev.start || prev.end ? { start: false, end: false } : prev))
      return
    }
    const el = tabsListRef.current
    if (!el) return

    const updateOverflow = () => {
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth)
      if (maxScroll <= 1) {
        setTabsOverflow((prev) => (prev.start || prev.end ? { start: false, end: false } : prev))
        return
      }
      const computedDir =
        typeof getComputedStyle === 'function' ? getComputedStyle(el).direction : dir
      const isRtl = computedDir === 'rtl' || (computedDir !== 'ltr' && dir === 'rtl')
      const offsetFromStart = isRtl ? Math.abs(el.scrollLeft) : Math.max(0, el.scrollLeft)
      const nextStart = offsetFromStart > 2
      const nextEnd = maxScroll - offsetFromStart > 2
      setTabsOverflow((prev) =>
        prev.start === nextStart && prev.end === nextEnd ? prev : { start: nextStart, end: nextEnd }
      )
    }

    const handleWheel = (event: globalThis.WheelEvent) => {
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth)
      if (maxScroll <= 0) return
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        const prevScrollLeft = el.scrollLeft
        const computedDir =
          typeof getComputedStyle === 'function' ? getComputedStyle(el).direction : dir
        const isRtl = computedDir === 'rtl' || (computedDir !== 'ltr' && dir === 'rtl')
        const multiplier =
          event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? Math.max(1, el.clientWidth) : 1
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

    updateOverflow()
    el.addEventListener('wheel', handleWheel, { passive: false })
    el.addEventListener('scroll', updateOverflow, { passive: true })
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateOverflow)
      ro.observe(el)
    }
    return () => {
      el.removeEventListener('wheel', handleWheel)
      el.removeEventListener('scroll', updateOverflow)
      ro?.disconnect()
    }
  }, [dir, hasMultipleItems, panel.items.length])

  const canGroupViaMode = Boolean(
    primaryConfig && !isPrimaryPanel && layoutMode === 'split' && secondaryPanelCount >= 2
  )
  const canUngroupViaMode = Boolean(
    primaryConfig && !isPrimaryPanel && layoutMode === 'grouped' && panel.items.length >= 2
  )
  const canUngroupDirectly = !canUngroupViaMode && panel.items.length >= 2

  const checkItemClosable = useCallback(
    (item: PanelItem<unknown>): boolean => {
      if (internalBridge) return internalBridge.isItemClosable(item, panel)
      return item.closable !== false
    },
    [internalBridge, panel]
  )

  const buildMenuItems = useCallback(
    (targetItem: PanelItem<unknown> | null): readonly PanelMenuItem[] => {
      const builtin: PanelMenuItem[] = []

      if (targetItem && panel.items.length >= 2) {
        builtin.push({
          type: 'submenu',
          id: 'kumi:split-item',
          label: labels.splitPanel,
          icon: <Columns2 size={14} />,
          items: [
            {
              id: 'kumi:split-right',
              label: labels.splitRight,
              icon: <PanelRight size={14} />,
              onSelect: () => controller.moveItem(panel.id, targetItem.id, panel.id, 'right')
            },
            {
              id: 'kumi:split-down',
              label: labels.splitDown,
              icon: <PanelBottom size={14} />,
              onSelect: () => controller.moveItem(panel.id, targetItem.id, panel.id, 'bottom')
            },
            {
              id: 'kumi:split-left',
              label: labels.splitLeft,
              icon: <PanelLeft size={14} />,
              onSelect: () => controller.moveItem(panel.id, targetItem.id, panel.id, 'left')
            },
            {
              id: 'kumi:split-up',
              label: labels.splitUp,
              icon: <PanelTop size={14} />,
              onSelect: () => controller.moveItem(panel.id, targetItem.id, panel.id, 'top')
            }
          ]
        })
      }

      if (canGroupViaMode) {
        builtin.push({
          id: 'kumi:group',
          label: labels.groupPanels,
          icon: <Layers size={14} />,
          onSelect: () => controller.setLayoutMode('grouped')
        })
      } else if (canUngroupViaMode) {
        builtin.push({
          id: 'kumi:ungroup',
          label: labels.ungroupPanels,
          icon: <LayoutGrid size={14} />,
          onSelect: () => controller.setLayoutMode('split')
        })
      } else if (canUngroupDirectly) {
        builtin.push({
          id: 'kumi:ungroup',
          label: labels.ungroupPanels,
          icon: <LayoutGrid size={14} />,
          onSelect: () => controller.ungroupPanel(panel.id)
        })
      }

      builtin.push({
        id: 'kumi:maximize',
        label: maximized ? labels.unmaximizePanel : labels.maximizePanel,
        icon: maximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />,
        onSelect: () => {
          if (maximized) {
            controller.unmaximizePanel()
          } else {
            controller.maximizePanel(panel.id)
          }
        }
      })

      if (totalPanels >= 2) {
        builtin.push({
          id: 'kumi:equalize',
          label: labels.equalizeSizes,
          icon: <SlidersHorizontal size={14} />,
          onSelect: () => controller.equalize()
        })
      }

      if (panel.constraints?.collapsible) {
        builtin.push({
          id: 'kumi:collapse',
          label: panel.collapsed ? labels.expandPanel : labels.collapsePanel,
          icon: panel.collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />,
          onSelect: () => controller.toggleCollapse(panel.id)
        })
      }

      const canCloseTarget = targetItem ? checkItemClosable(targetItem) : false
      if (targetItem && canCloseTarget) {
        if (builtin.length > 0) {
          builtin.push({ type: 'separator', id: 'kumi:sep-close' })
        }
        builtin.push({
          id: 'kumi:close',
          label: labels.closePanel(targetItem.title),
          icon: <X size={14} />,
          danger: true,
          onSelect: () => {
            if (panel.items.length > 1) {
              controller.closeItem(targetItem.id)
            } else {
              controller.closePanel(panel.id)
            }
          }
        })
      }

      if (!getMenuItems) {
        return builtin
      }

      const custom = getMenuItems(panel, targetItem)
      return mergeMenuItems(builtin, custom)
    },
    [
      canGroupViaMode,
      canUngroupDirectly,
      canUngroupViaMode,
      checkItemClosable,
      controller,
      getMenuItems,
      labels,
      maximized,
      panel,
      totalPanels
    ]
  )

  const handleHeaderPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      controller.focusPanel(panel.id)
      if (draggable && activeItem) {
        onStartDrag(event, panel, activeItem, 'panel')
      }
    },
    [activeItem, controller, draggable, onStartDrag, panel]
  )

  const handleHeaderContextMenuCapture = useCallback(() => {
    contextTargetItemRef.current = activeItem
  }, [activeItem])

  const getContextItems = useCallback(
    () => buildMenuItems(contextTargetItemRef.current ?? activeItem),
    [activeItem, buildMenuItems]
  )

  const dropdownItems = dropdownOpen ? buildMenuItems(activeItem) : undefined
  const activeClosable = activeItem ? checkItemClosable(activeItem) : false
  const showMoreActionsButton =
    moreActionsButton === 'always'
      ? true
      : moreActionsButton === 'never'
        ? false
        : Boolean(
            getMenuItems !== undefined ||
            hasMultipleItems ||
            panel.constraints?.collapsible ||
            contextMenu === false ||
            isCoarsePointer
          )

  useEffect(() => {
    if (!showMoreActionsButton && dropdownOpen) {
      setDropdownOpen(false)
    }
  }, [dropdownOpen, showMoreActionsButton])

  const headerContent = (
    <div
      data-slot="panel-header"
      data-active={active ? '' : undefined}
      data-draggable={draggable ? '' : undefined}
      data-close-visibility={closeButtonVisibility}
      className={cx(!unstyled && 'kumi-panel-header', classNames?.panelHeader) || undefined}
      onPointerDown={handleHeaderPointerDown}
      onContextMenuCapture={handleHeaderContextMenuCapture}
    >
      {hasMultipleItems ? (
        <div
          ref={tabsListRef}
          role="tablist"
          aria-label={labels.panelTabs ?? 'Panel tabs'}
          data-slot="panel-tabs"
          data-overflow-start={tabsOverflow.start ? '' : undefined}
          data-overflow-end={tabsOverflow.end ? '' : undefined}
          className={cx(!unstyled && 'kumi-panel-tabs') || undefined}
        >
          {panel.items.map((item, itemIdx) => {
            const isTabActive = item.id === activeItem?.id
            const tabClosable = checkItemClosable(item)
            return (
              <div
                key={item.id}
                role="presentation"
                data-slot="panel-tab-item"
                data-item-id={item.id}
                data-active={isTabActive ? '' : undefined}
                data-status={item.status ?? 'idle'}
                className={cx(!unstyled && 'kumi-panel-tab') || undefined}
                onPointerDown={(event) => {
                  event.stopPropagation()
                  controller.focusPanel(panel.id)
                  if (draggable) {
                    onStartDrag(event, panel, item, 'item')
                  }
                }}
                onContextMenuCapture={() => {
                  contextTargetItemRef.current = item
                }}
              >
                <button
                  type="button"
                  id={`${panelBaseId}-tab-${item.id}`}
                  role="tab"
                  tabIndex={isTabActive ? 0 : -1}
                  aria-selected={isTabActive}
                  aria-controls={`${panelBaseId}-tabpanel-${item.id}`}
                  data-slot="panel-tab"
                  data-item-id={item.id}
                  data-active={isTabActive ? '' : undefined}
                  data-status={item.status ?? 'idle'}
                  className={cx(!unstyled && 'kumi-panel-tab-trigger') || undefined}
                  onClick={() => controller.activateItem(panel.id, item.id)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      controller.activateItem(panel.id, item.id)
                      return
                    }
                    if ((event.key === 'Delete' || event.key === 'Backspace') && tabClosable) {
                      event.preventDefault()
                      const remainingItems = panel.items.filter(
                        (candidate) => candidate.id !== item.id
                      )
                      const nextFocusIdx = Math.min(itemIdx, remainingItems.length - 1)
                      const tablist =
                        tabsListRef.current ?? event.currentTarget.closest('[role="tablist"]')
                      controller.closeItem(item.id)
                      if (remainingItems.length >= 2 && tablist) {
                        queueMicrotask(() => {
                          const nextTabs = tablist.querySelectorAll<HTMLElement>('[role="tab"]')
                          nextTabs[nextFocusIdx]?.focus()
                        })
                      }
                      return
                    }
                    if (
                      contextMenu &&
                      (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
                    ) {
                      event.preventDefault()
                      contextTargetItemRef.current = item
                      const rect = event.currentTarget.getBoundingClientRect()
                      event.currentTarget.dispatchEvent(
                        new MouseEvent('contextmenu', {
                          bubbles: true,
                          cancelable: true,
                          clientX: Math.round(rect.left + rect.width / 2),
                          clientY: Math.round(rect.bottom)
                        })
                      )
                      return
                    }
                    const computedDir =
                      typeof getComputedStyle === 'function'
                        ? getComputedStyle(event.currentTarget).direction
                        : dir
                    const isRtl = computedDir === 'rtl' || (computedDir !== 'ltr' && dir === 'rtl')
                    const nextKey = isRtl ? 'ArrowLeft' : 'ArrowRight'
                    const prevKey = isRtl ? 'ArrowRight' : 'ArrowLeft'
                    let nextIdx: number | null = null
                    if (event.key === nextKey) {
                      nextIdx = (itemIdx + 1) % panel.items.length
                    } else if (event.key === prevKey) {
                      nextIdx = (itemIdx - 1 + panel.items.length) % panel.items.length
                    } else if (event.key === 'Home') {
                      nextIdx = 0
                    } else if (event.key === 'End') {
                      nextIdx = panel.items.length - 1
                    }
                    if (nextIdx === null) return
                    const targetItem = panel.items[nextIdx]
                    if (!targetItem) return
                    event.preventDefault()
                    controller.activateItem(panel.id, targetItem.id)
                    const tablist =
                      tabsListRef.current ?? event.currentTarget.closest('[role="tablist"]')
                    const tabs = tablist?.querySelectorAll<HTMLElement>('[role="tab"]')
                    const targetTab = tabs?.[nextIdx]
                    if (targetTab) {
                      targetTab.focus()
                      if (typeof targetTab.scrollIntoView === 'function') {
                        targetTab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                      }
                    }
                  }}
                >
                  {item.icon !== undefined ? (
                    <span
                      aria-hidden="true"
                      data-slot="panel-tab-icon"
                      className={cx(!unstyled && 'kumi-panel-tab-icon') || undefined}
                    >
                      {item.icon}
                    </span>
                  ) : null}
                  <StatusIndicator
                    item={item}
                    labels={labels}
                    unstyled={unstyled}
                    slotClassName={classNames?.panelStatus}
                    renderStatusIndicator={renderStatusIndicator}
                  />
                  <span
                    data-slot="panel-tab-title"
                    className={cx(!unstyled && 'kumi-panel-tab-title') || undefined}
                  >
                    {item.title}
                  </span>
                </button>
                {tabClosable ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    data-panel-no-drag=""
                    data-slot="panel-tab-close"
                    aria-label={labels.closePanel(item.title)}
                    aria-hidden={
                      closeButtonVisibility === 'active' && !isTabActive ? true : undefined
                    }
                    disabled={closeButtonVisibility === 'active' && !isTabActive ? true : undefined}
                    className={cx(!unstyled && 'kumi-panel-tab-close') || undefined}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation()
                      controller.closeItem(item.id)
                    }}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : (
        <div
          data-slot="panel-heading"
          className={cx(!unstyled && 'kumi-panel-heading') || undefined}
        >
          {draggable ? (
            <span
              aria-hidden="true"
              data-slot="panel-drag-grip"
              className={cx(!unstyled && 'kumi-panel-drag-grip') || undefined}
            >
              <GripVertical size={12} aria-hidden="true" />
            </span>
          ) : null}
          {activeItem?.icon !== undefined ? (
            <span
              aria-hidden="true"
              data-slot="panel-icon"
              className={cx(!unstyled && 'kumi-panel-icon') || undefined}
            >
              {activeItem.icon}
            </span>
          ) : null}
          {activeItem ? (
            <StatusIndicator
              item={activeItem}
              labels={labels}
              unstyled={unstyled}
              slotClassName={classNames?.panelStatus}
              renderStatusIndicator={renderStatusIndicator}
            />
          ) : null}
          <span
            data-slot="panel-title"
            className={cx(!unstyled && 'kumi-panel-title') || undefined}
          >
            {activeItem?.title ?? ''}
          </span>
        </div>
      )}

      <div
        data-slot="panel-actions"
        data-panel-no-drag=""
        className={cx(!unstyled && 'kumi-panel-actions') || undefined}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {renderHeaderActions
          ? renderHeaderActions({
              panel,
              item: activeItem,
              active,
              maximized,
              controller
            })
          : null}

        {canGroupViaMode ? (
          <IconButtonAdapter
            label={labels.groupPanels}
            icon={<Layers size={14} aria-hidden="true" />}
            unstyled={unstyled}
            showTooltip={false}
            data-slot="panel-group-btn"
            onClick={() => controller.setLayoutMode('grouped')}
          />
        ) : null}

        {canUngroupViaMode || canUngroupDirectly ? (
          <IconButtonAdapter
            label={labels.ungroupPanels}
            icon={<LayoutGrid size={14} aria-hidden="true" />}
            unstyled={unstyled}
            showTooltip={false}
            data-slot="panel-ungroup-btn"
            onClick={() => {
              if (canUngroupViaMode) {
                controller.setLayoutMode('split')
              } else {
                controller.ungroupPanel(panel.id)
              }
            }}
          />
        ) : null}

        <IconButtonAdapter
          label={maximized ? labels.unmaximizePanel : labels.maximizePanel}
          icon={
            maximized ? (
              <Minimize2 size={14} aria-hidden="true" />
            ) : (
              <Maximize2 size={14} aria-hidden="true" />
            )
          }
          active={maximized}
          unstyled={unstyled}
          showTooltip={false}
          data-slot="panel-maximize-btn"
          onClick={() => {
            if (maximized) {
              controller.unmaximizePanel()
            } else {
              controller.maximizePanel(panel.id)
            }
          }}
        />

        {showMoreActionsButton ? (
          <DropdownMenuAdapter
            open={dropdownOpen}
            onOpenChange={(nextOpen) => {
              if (nextOpen && buildMenuItems(activeItem).length === 0) return
              setDropdownOpen(nextOpen)
            }}
            items={dropdownItems}
            unstyled={unstyled}
            ariaLabel={labels.moreActions}
            trigger={
              <button
                type="button"
                aria-label={labels.moreActions}
                title={labels.moreActions}
                data-slot="panel-more-btn"
                data-panel-no-drag=""
                className={cx(!unstyled && 'kumi-icon-btn') || undefined}
              >
                {moreActionsIcon ?? <MoreHorizontal size={14} aria-hidden="true" />}
              </button>
            }
          />
        ) : null}

        {!hasMultipleItems && activeItem && activeClosable ? (
          <IconButtonAdapter
            label={labels.closePanel(activeItem.title)}
            icon={<X size={14} aria-hidden="true" />}
            unstyled={unstyled}
            showTooltip={false}
            data-slot="panel-close-btn"
            onClick={() => {
              controller.closePanel(panel.id)
            }}
          />
        ) : null}
      </div>
    </div>
  )

  return (
    <ContextMenuAdapter
      disabled={!contextMenu}
      getItems={getContextItems}
      unstyled={unstyled}
      ariaLabel={labels.moreActions}
    >
      {headerContent}
    </ContextMenuAdapter>
  )
}

interface StatusIndicatorProps {
  readonly item: PanelItem<unknown>
  readonly labels: PanelGroupLabels
  readonly unstyled: boolean
  readonly slotClassName?: string
  readonly renderStatusIndicator?: (ctx: {
    readonly status: PanelItemStatus
    readonly item: PanelItem<unknown>
  }) => ReactNode
}

function StatusIndicator({
  item,
  labels,
  unstyled,
  slotClassName,
  renderStatusIndicator
}: StatusIndicatorProps): ReactNode {
  const status: PanelItemStatus = item.status ?? 'idle'

  if (renderStatusIndicator) {
    const custom = renderStatusIndicator({ status, item })
    if (custom === null || custom === undefined || custom === false) return null
    return (
      <span
        data-slot="panel-status"
        data-status={status}
        className={cx(!unstyled && 'kumi-panel-status', slotClassName) || undefined}
      >
        {custom}
      </span>
    )
  }

  if (status === 'idle') return null

  if (status === 'loading') {
    return (
      <span
        role="img"
        data-slot="panel-status"
        data-status="loading"
        aria-label={labels.loading}
        className={cx(!unstyled && 'kumi-panel-status', slotClassName) || undefined}
      >
        <Loader2
          size={13}
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-panel-status-spinner') || undefined}
        />
      </span>
    )
  }

  if (status === 'running') {
    return (
      <span
        role="img"
        data-slot="panel-status"
        data-status="running"
        aria-label={labels.running}
        className={cx(!unstyled && 'kumi-panel-status', slotClassName) || undefined}
      >
        <span
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-panel-status-dot') || undefined}
        />
      </span>
    )
  }

  return (
    <span
      role="img"
      data-slot="panel-status"
      data-status="error"
      aria-label={labels.error}
      className={cx(!unstyled && 'kumi-panel-status', slotClassName) || undefined}
    >
      <span aria-hidden="true" className={cx(!unstyled && 'kumi-panel-status-dot') || undefined} />
    </span>
  )
}

function isPanelMenuResult(
  custom: PanelMenuResult | readonly PanelMenuItem[]
): custom is PanelMenuResult {
  return !Array.isArray(custom)
}

function mergeMenuItems(
  builtin: readonly PanelMenuItem[],
  custom: PanelMenuResult | readonly PanelMenuItem[]
): readonly PanelMenuItem[] {
  const result: PanelMenuResult = isPanelMenuResult(custom)
    ? custom
    : { placement: 'after', items: custom }

  const placement = result.placement ?? 'after'
  if (placement === 'replace') {
    return result.items
  }
  if (result.items.length === 0) {
    return builtin
  }
  if (builtin.length === 0) {
    return result.items
  }
  if (placement === 'before') {
    return [...result.items, { type: 'separator', id: 'kumi:sep-custom-before' }, ...builtin]
  }
  return [...builtin, { type: 'separator', id: 'kumi:sep-custom-after' }, ...result.items]
}
