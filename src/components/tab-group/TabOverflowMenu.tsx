// Internal-only overflow tab search popover with WAI-ARIA compliant listbox options, sibling close actions, and keyboard navigation (never export publicly).
import { ChevronDown, Pin, Search, X } from 'lucide-react'
import { useCallback, useMemo, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { IconButtonAdapter, PopoverAdapter } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import { filterTabsByQuery, renderDefaultStatusIndicator } from './tabBarUtils.js'
import type { TabGroupLabels, TabItem, TabStatus } from './types.js'

export interface TabOverflowMenuProps {
  readonly baseId: string
  readonly tabs: readonly TabItem<unknown>[]
  readonly activeId: string | null
  readonly open: boolean
  readonly query: string
  readonly canClose: boolean
  readonly isLastTabCloseLocked: boolean
  readonly labels: TabGroupLabels
  readonly unstyled: boolean
  readonly onOpenChange: (nextOpen: boolean) => void
  readonly onQueryChange: (nextQuery: string) => void
  readonly onActivateTab: (tabId: string) => void
  readonly onCloseTab: (tabId: string) => Promise<boolean>
}

export function TabOverflowMenu({
  baseId,
  tabs,
  activeId,
  open,
  query,
  canClose,
  isLastTabCloseLocked,
  labels,
  unstyled,
  onOpenChange,
  onQueryChange,
  onActivateTab,
  onCloseTab
}: TabOverflowMenuProps): ReactNode {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const filteredTabs = useMemo(() => filterTabsByQuery(tabs, query), [tabs, query])
  const listboxId = `${baseId}-overflow-listbox`
  const hasMatches = filteredTabs.length > 0

  const canCloseTab = useCallback(
    (tab: TabItem<unknown>): boolean =>
      canClose && !tab.disabled && !tab.pinned && tab.closable !== false && !isLastTabCloseLocked,
    [canClose, isLastTabCloseLocked]
  )

  const hasAnyClosable = useMemo(
    () => filteredTabs.some((tab) => canCloseTab(tab)),
    [filteredTabs, canCloseTab]
  )

  const handleMenuKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const key = event.key
    if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') {
      return
    }
    const isSearchTarget =
      event.target instanceof HTMLInputElement && event.target.dataset.slot === 'overflow-search'
    if (isSearchTarget && (key === 'Home' || key === 'End')) {
      return
    }
    const container = menuRef.current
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

  return (
    <PopoverAdapter
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen)
        if (!nextOpen) {
          onQueryChange('')
        }
      }}
      initialFocus={searchInputRef}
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
        ref={menuRef}
        data-slot="overflow-menu"
        className={cx(!unstyled && 'kumi-tab-overflow-menu') || undefined}
        onKeyDown={handleMenuKeyDown}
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
            ref={searchInputRef}
            type="search"
            value={query}
            placeholder={labels.searchTabsPlaceholder}
            aria-label={labels.searchTabsPlaceholder}
            aria-controls={hasMatches ? listboxId : undefined}
            data-slot="overflow-search"
            className={cx(!unstyled && 'kumi-tab-overflow-search') || undefined}
            onChange={(event) => onQueryChange(event.target.value)}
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
                const firstEnabled = filteredTabs.find((tab) => !tab.disabled)
                if (firstEnabled) {
                  event.preventDefault()
                  onActivateTab(firstEnabled.id)
                  onOpenChange(false)
                  onQueryChange('')
                }
              }
              event.stopPropagation()
            }}
          />
        </div>

        {!hasMatches ? (
          <div
            role="status"
            data-slot="overflow-empty"
            className={cx(!unstyled && 'kumi-tab-overflow-empty') || undefined}
          >
            {labels.noMatchingTabs}
          </div>
        ) : (
          <div
            data-slot="overflow-list"
            className={cx(!unstyled && 'kumi-tab-overflow-list-shell') || undefined}
          >
            {/* WAI-ARIA listbox contains strictly role="option" children; close buttons stay in a sibling column */}
            <div
              id={listboxId}
              role="listbox"
              aria-label={labels.overflowMenu}
              className={cx(!unstyled && 'kumi-tab-overflow-list') || undefined}
            >
              {filteredTabs.map((tab) => {
                const status: TabStatus = tab.status ?? 'idle'
                const isTabActive = tab.id === activeId
                const closable = canCloseTab(tab)
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="option"
                    aria-selected={isTabActive}
                    aria-disabled={tab.disabled || undefined}
                    disabled={tab.disabled}
                    data-slot="overflow-item-select"
                    data-active={isTabActive ? '' : undefined}
                    data-status={status}
                    className={cx(!unstyled && 'kumi-tab-overflow-item-btn') || undefined}
                    onKeyDown={(event) => {
                      if (event.key === 'Delete' && closable) {
                        event.preventDefault()
                        event.stopPropagation()
                        void onCloseTab(tab.id)
                      }
                    }}
                    onClick={() => {
                      if (tab.disabled) return
                      onActivateTab(tab.id)
                      onOpenChange(false)
                      onQueryChange('')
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
                    <span className={cx(!unstyled && 'kumi-tab-overflow-item-title') || undefined}>
                      {tab.title}
                    </span>
                    {tab.subtitle ? (
                      <span
                        className={cx(!unstyled && 'kumi-tab-overflow-item-subtitle') || undefined}
                      >
                        {tab.subtitle}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            {hasAnyClosable ? (
              <div
                data-slot="overflow-actions"
                className={cx(!unstyled && 'kumi-tab-overflow-actions') || undefined}
              >
                {filteredTabs.map((tab) => {
                  const isTabActive = tab.id === activeId
                  const closable = canCloseTab(tab)
                  return (
                    <div
                      key={tab.id}
                      data-slot="overflow-item"
                      data-active={isTabActive ? '' : undefined}
                      className={cx(!unstyled && 'kumi-tab-overflow-action-row') || undefined}
                    >
                      {closable ? (
                        <button
                          type="button"
                          aria-label={labels.closeTab(tab.title)}
                          data-slot="overflow-item-close"
                          className={cx(!unstyled && 'kumi-tab-overflow-item-close') || undefined}
                          onClick={(event) => {
                            event.stopPropagation()
                            void onCloseTab(tab.id)
                          }}
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </PopoverAdapter>
  )
}
