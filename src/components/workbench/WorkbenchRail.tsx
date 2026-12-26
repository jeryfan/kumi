// Vertical icon navigation rail with controlled/uncontrolled active item, roving keyboard navigation, tooltips, and footer slot.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { TooltipAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { useWorkbench } from './context.js'
import type { WorkbenchRailItem, WorkbenchRailLabels, WorkbenchRailProps } from './types.js'

export const DEFAULT_WORKBENCH_RAIL_LABELS: WorkbenchRailLabels = {
  navigation: 'Primary navigation'
}

export function WorkbenchRail({
  items,
  activeId: controlledActiveId,
  defaultActiveId,
  onActiveIdChange,
  header,
  footer,
  footerItems,
  activeFooterId,
  onFooterItemClick,
  showTooltips = true,
  ariaLabel,
  labels,
  unstyled: propUnstyled,
  className,
  classNames,
  ref,
  ...rest
}: WorkbenchRailProps): ReactNode {
  const { density } = useKumi()
  const shellContext = useWorkbench()
  const unstyled = propUnstyled ?? shellContext.unstyled
  const resolvedAriaLabel =
    rest['aria-label'] ??
    ariaLabel ??
    labels?.navigation ??
    DEFAULT_WORKBENCH_RAIL_LABELS.navigation

  const [uncontrolledActiveId, setUncontrolledActiveId] = useState<string | null>(() => {
    if (defaultActiveId !== undefined) return defaultActiveId
    return findFirstEnabledId(items)
  })

  const currentActiveId = useMemo<string | null>(() => {
    if (controlledActiveId !== undefined) {
      return controlledActiveId
    }
    if (
      uncontrolledActiveId !== null &&
      items.some((item) => item.id === uncontrolledActiveId && !item.disabled)
    ) {
      return uncontrolledActiveId
    }
    if (defaultActiveId === null && uncontrolledActiveId === null) {
      return null
    }
    return findFirstEnabledId(items)
  }, [controlledActiveId, defaultActiveId, items, uncontrolledActiveId])

  const focusableId = useMemo<string | null>(() => {
    if (currentActiveId !== null) {
      const activeMatch = items.find((item) => item.id === currentActiveId && !item.disabled)
      if (activeMatch) return activeMatch.id
    }
    return findFirstEnabledId(items)
  }, [currentActiveId, items])

  const buttonRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const buttonRefCallbacksRef = useRef<Map<string, (node: HTMLButtonElement | null) => void>>(
    new Map()
  )

  const getButtonRef = useCallback((id: string) => {
    let cb = buttonRefCallbacksRef.current.get(id)
    if (!cb) {
      cb = (node: HTMLButtonElement | null) => {
        if (node) {
          buttonRefs.current.set(id, node)
        } else {
          buttonRefs.current.delete(id)
        }
      }
      buttonRefCallbacksRef.current.set(id, cb)
    }
    return cb
  }, [])

  useEffect(() => {
    if (buttonRefCallbacksRef.current.size > items.length + 16) {
      const activeIds = new Set(items.map((item) => item.id))
      for (const key of buttonRefCallbacksRef.current.keys()) {
        if (!activeIds.has(key)) {
          buttonRefCallbacksRef.current.delete(key)
        }
      }
    }
  }, [items])

  const selectItem = useCallback(
    (id: string) => {
      if (controlledActiveId === undefined) {
        setUncontrolledActiveId(id)
      }
      onActiveIdChange?.(id)
    },
    [controlledActiveId, onActiveIdChange]
  )

  const handleItemKeyDown = useCallback(
    (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
      let targetIndex = -1
      switch (event.key) {
        case 'ArrowDown':
          targetIndex = findNextEnabledIndex(items, index, 1)
          break
        case 'ArrowUp':
          targetIndex = findNextEnabledIndex(items, index, -1)
          break
        case 'Home':
          targetIndex = items.findIndex((item) => !item.disabled)
          break
        case 'End':
          for (let i = items.length - 1; i >= 0; i -= 1) {
            if (!items[i]?.disabled) {
              targetIndex = i
              break
            }
          }
          break
        default:
          return
      }

      if (targetIndex < 0) return
      const targetItem = items[targetIndex]
      if (!targetItem) return

      event.preventDefault()
      buttonRefs.current.get(targetItem.id)?.focus()
      selectItem(targetItem.id)
    },
    [items, selectItem]
  )

  const hasHeader = hasRenderableNode(header)
  const hasFooterItems = Boolean(footerItems && footerItems.length > 0)
  const hasFooter = hasFooterItems || hasRenderableNode(footer)

  // Guarantee at most one aria-current="page" across both primary and footer sections.
  const winningFooterCurrentId = useMemo<string | null>(() => {
    if (!footerItems || footerItems.length === 0) return null
    let fallbackActiveId: string | null = null
    for (const item of footerItems) {
      const isFooterActive =
        item.active ??
        (activeFooterId !== undefined && activeFooterId !== null && item.id === activeFooterId)
      if (!isFooterActive) continue
      if (!item.disabled) return item.id
      if (fallbackActiveId === null) fallbackActiveId = item.id
    }
    return fallbackActiveId
  }, [activeFooterId, footerItems])

  return (
    <nav
      {...rest}
      ref={ref}
      aria-label={resolvedAriaLabel}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density === 'compact' ? 'compact' : undefined}
      data-slot="rail"
      className={cx(!unstyled && 'kumi-workbench-rail', classNames?.root, className) || undefined}
    >
      {hasHeader ? (
        <div
          data-slot="rail-header"
          className={cx(!unstyled && 'kumi-workbench-rail-header', classNames?.header) || undefined}
        >
          {header}
        </div>
      ) : null}

      <div
        data-slot="rail-nav"
        className={cx(!unstyled && 'kumi-workbench-rail-nav', classNames?.nav) || undefined}
      >
        {items.map((item, index) => {
          const isActive = item.id === currentActiveId
          const isCurrentPage = winningFooterCurrentId === null && isActive
          const isFocusable = item.id === focusableId
          const hasTooltip = showTooltips && !item.disabled
          const button = (
            <button
              key={item.id}
              ref={getButtonRef(item.id)}
              type="button"
              disabled={item.disabled}
              tabIndex={item.disabled ? -1 : isFocusable ? 0 : -1}
              aria-label={item.label}
              aria-current={isCurrentPage ? 'page' : undefined}
              title={hasTooltip ? undefined : (item.title ?? item.label)}
              data-slot="rail-item"
              data-item-id={item.id}
              data-active={isActive ? '' : undefined}
              data-disabled={item.disabled ? '' : undefined}
              className={cx(!unstyled && 'kumi-workbench-rail-item', classNames?.item) || undefined}
              onClick={() => {
                if (!item.disabled) {
                  selectItem(item.id)
                }
              }}
              onKeyDown={(event) => {
                handleItemKeyDown(index, event)
              }}
            >
              <span
                aria-hidden="true"
                data-slot="rail-item-icon"
                className={
                  cx(!unstyled && 'kumi-workbench-rail-item-icon', classNames?.itemIcon) ||
                  undefined
                }
              >
                {item.icon}
              </span>
              {hasRenderableNode(item.badge) ? (
                <span
                  data-slot="rail-item-badge"
                  className={
                    cx(!unstyled && 'kumi-workbench-rail-item-badge', classNames?.itemBadge) ||
                    undefined
                  }
                >
                  {item.badge}
                </span>
              ) : null}
            </button>
          )

          if (hasTooltip) {
            return (
              <TooltipAdapter
                key={item.id}
                label={item.title ?? item.label}
                side="inline-end"
                sideOffset={8}
                unstyled={unstyled}
              >
                {button}
              </TooltipAdapter>
            )
          }

          return button
        })}
      </div>

      {hasFooter ? (
        <div
          data-slot="rail-footer"
          className={cx(!unstyled && 'kumi-workbench-rail-footer', classNames?.footer) || undefined}
        >
          {footerItems?.map((item) => {
            const isActive =
              item.active ??
              (activeFooterId !== undefined &&
                activeFooterId !== null &&
                item.id === activeFooterId)
            const isCurrentPage = item.id === winningFooterCurrentId
            const hasTooltip = showTooltips && !item.disabled
            const button = (
              <button
                key={item.id}
                type="button"
                disabled={item.disabled}
                aria-label={item.label}
                aria-current={isCurrentPage ? 'page' : undefined}
                title={hasTooltip ? undefined : (item.title ?? item.label)}
                data-slot="rail-item"
                data-item-id={item.id}
                data-active={isActive ? '' : undefined}
                data-disabled={item.disabled ? '' : undefined}
                className={
                  cx(!unstyled && 'kumi-workbench-rail-item', classNames?.item) || undefined
                }
                onClick={() => {
                  if (item.disabled) return
                  item.onSelect?.()
                  onFooterItemClick?.(item.id)
                }}
              >
                <span
                  aria-hidden="true"
                  data-slot="rail-item-icon"
                  className={
                    cx(!unstyled && 'kumi-workbench-rail-item-icon', classNames?.itemIcon) ||
                    undefined
                  }
                >
                  {item.icon}
                </span>
                {hasRenderableNode(item.badge) ? (
                  <span
                    data-slot="rail-item-badge"
                    className={
                      cx(!unstyled && 'kumi-workbench-rail-item-badge', classNames?.itemBadge) ||
                      undefined
                    }
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            )

            if (hasTooltip) {
              return (
                <TooltipAdapter
                  key={item.id}
                  label={item.title ?? item.label}
                  side="inline-end"
                  sideOffset={8}
                  unstyled={unstyled}
                >
                  {button}
                </TooltipAdapter>
              )
            }

            return button
          })}
          {footer}
        </div>
      ) : null}
    </nav>
  )
}

function findFirstEnabledId(items: readonly WorkbenchRailItem[]): string | null {
  return items.find((item) => !item.disabled)?.id ?? null
}

function findNextEnabledIndex(
  items: readonly WorkbenchRailItem[],
  startIndex: number,
  step: 1 | -1
): number {
  const count = items.length
  if (count === 0) return -1
  for (let offset = 1; offset <= count; offset += 1) {
    const candidate = (startIndex + offset * step + count) % count
    if (!items[candidate]?.disabled) {
      return candidate
    }
  }
  return -1
}
