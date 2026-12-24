// Internal-only single tab item renderer with role="presentation" wrapper, role="tab" label trigger button, sibling close/menu actions, and inline rename (never export publicly).
import { MoreHorizontal, X } from 'lucide-react'
import {
  Fragment,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject
} from 'react'
import {
  ContextMenuAdapter,
  DropdownMenuAdapter,
  TooltipAdapter,
  VISUALLY_HIDDEN_STYLE
} from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import {
  createTabRenderState,
  getPanelElementId,
  getTabElementId,
  type InternalTabGroupContextValue
} from './context.js'
import type { InternalTabBarDndIntegration, TabItemDndProps } from './TabBar.js'
import {
  invokeOptionalListener,
  renderDefaultStatusIndicator,
  resolveTabIcon,
  sanitizeDndAttributes
} from './tabBarUtils.js'
import type {
  TabCloseButtonVisibility,
  TabItem,
  TabMenuItem,
  TabMenuResult,
  TabRenderState,
  TabStatus
} from './types.js'

const HOVER_PREVIEW_DELAY_MS = 250

export interface TabBarItemProps {
  readonly ctx: InternalTabGroupContextValue
  readonly tab: TabItem<unknown>
  readonly index: number
  readonly isActive: boolean
  readonly isRoving: boolean
  readonly isRenaming: boolean
  readonly renameDraft: string
  readonly renameInputRef: RefObject<HTMLInputElement | null>
  readonly renameHandledRef: RefObject<boolean>
  readonly pinnedCompact: boolean
  readonly lockedWidth: number | null
  readonly isLastTabCloseLocked: boolean
  readonly contextMenu: boolean
  readonly closeButtonVisibility: TabCloseButtonVisibility
  readonly tabAction: 'close' | 'menu'
  readonly closeIcon?: ReactNode
  readonly tabActionIcon?: ReactNode
  readonly tabActionMenuOpen: boolean
  readonly hoverPreviewActive: boolean
  readonly hoverPreviewId: string
  readonly hasHoverPreviewRenderer: boolean
  readonly dndProps?: TabItemDndProps
  readonly dndIntegration?: InternalTabBarDndIntegration
  readonly getWrapperRef: (
    tabId: string,
    dndRef: ((el: HTMLElement | null) => void) | undefined
  ) => (el: HTMLDivElement | null) => void
  readonly getTriggerRef: (tabId: string) => (el: HTMLButtonElement | null) => void
  readonly getMenuItems?: (tab: TabItem<unknown>) => TabMenuResult | readonly TabMenuItem[]
  readonly renderTab?: (tab: TabItem<unknown>, state: TabRenderState) => ReactNode
  readonly renderTabAction?: (tab: TabItem<unknown>, state: TabRenderState) => ReactNode
  readonly renderStatusIndicator?: (ctx: {
    readonly status: TabStatus
    readonly tab: TabItem<unknown>
  }) => ReactNode
  readonly buildMenuForTab: (tab: TabItem<unknown>) => readonly TabMenuItem[]
  readonly menuFinalFocus: () => boolean
  readonly onFocusTab: (tabId: string) => void
  readonly onStartRename: (tab: TabItem<unknown>) => void
  readonly onRenameDraftChange: (draft: string) => void
  readonly onCommitRename: (tabId: string, restoreFocus: boolean) => void
  readonly onCancelRename: (tabId: string) => void
  readonly onTabActionMenuOpenChange: (tab: TabItem<unknown>, nextOpen: boolean) => void
  readonly onCloseWithPointerLock: (tabId: string, isPointerClick: boolean) => void
  readonly onTabKeyDown: (tab: TabItem<unknown>, event: KeyboardEvent<HTMLButtonElement>) => void
  readonly onOpenHoverPreview: (
    tabId: string,
    target: HTMLElement,
    isRenaming: boolean,
    isDragging: boolean,
    delayMs: number
  ) => void
  readonly onDismissHoverPreviewForTab: (tabId: string) => void
  readonly onDismissAllHoverPreviews: () => void
}

export function TabBarItem({
  ctx,
  tab,
  index,
  isActive,
  isRoving,
  isRenaming,
  renameDraft,
  renameInputRef,
  renameHandledRef,
  pinnedCompact,
  lockedWidth,
  isLastTabCloseLocked,
  contextMenu,
  closeButtonVisibility,
  tabAction,
  closeIcon,
  tabActionIcon,
  tabActionMenuOpen,
  hoverPreviewActive,
  hoverPreviewId,
  hasHoverPreviewRenderer,
  dndProps,
  dndIntegration,
  getWrapperRef,
  getTriggerRef,
  getMenuItems,
  renderTab,
  renderTabAction,
  renderStatusIndicator,
  buildMenuForTab,
  menuFinalFocus,
  onFocusTab,
  onStartRename,
  onRenameDraftChange,
  onCommitRename,
  onCancelRename,
  onTabActionMenuOpenChange,
  onCloseWithPointerLock,
  onTabKeyDown,
  onOpenHoverPreview,
  onDismissHoverPreviewForTab,
  onDismissAllHoverPreviews
}: TabBarItemProps): ReactNode {
  const { labels, unstyled, classNames, baseId, mountedPanelIds } = ctx
  const status: TabStatus = tab.status ?? 'idle'
  const renderState = createTabRenderState(tab, isActive)
  const isCompactPinned = Boolean(tab.pinned && pinnedCompact)
  const resolvedIcon = resolveTabIcon(tab.icon, renderState)
  const isPanelMounted = mountedPanelIds.has(tab.id)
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
      onChange={(event) => onRenameDraftChange(event.target.value)}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') {
          event.preventDefault()
          onCommitRename(tab.id, true)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          onCancelRename(tab.id)
        }
      }}
      onBlur={() => {
        if (renameHandledRef.current) return
        onCommitRename(tab.id, false)
      }}
    />
  )

  const triggerInnerContent = renderTab ? (
    <span data-slot="content" className={cx(!unstyled && 'kumi-tab-content') || undefined}>
      {renderTab(tab, renderState)}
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
      {isCompactPinned && resolvedIcon !== undefined ? (
        <span
          data-slot="title"
          style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
          className={cx(!unstyled && 'kumi-sr-only') || undefined}
        >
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
      {tab.badge !== undefined && !isCompactPinned ? (
        <span data-slot="badge" className={cx(!unstyled && 'kumi-tab-badge') || undefined}>
          {tab.badge}
        </span>
      ) : null}
    </span>
  )

  const standaloneDirtyDot = tab.dirty ? (
    <span
      data-slot="dirty-dot"
      aria-hidden="true"
      className={cx(!unstyled && 'kumi-tab-dirty-dot kumi-tab-dirty-dot-standalone') || undefined}
    />
  ) : null

  const trailingAction = (() => {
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
      if (!showTabMenuButton || (closeButtonVisibility === 'active' && !isActive && tab.dirty)) {
        return standaloneDirtyDot
      }
      const menuItems = tabActionMenuOpen ? buildMenuForTab(tab) : []
      return (
        <DropdownMenuAdapter
          open={tabActionMenuOpen}
          onOpenChange={(nextOpen) => onTabActionMenuOpenChange(tab, nextOpen)}
          items={menuItems}
          finalFocus={menuFinalFocus}
          unstyled={unstyled}
          ariaLabel={labels.moreActions}
          trigger={
            <button
              type="button"
              tabIndex={-1}
              data-slot="tabAction"
              data-menu-open={tabActionMenuOpen ? '' : undefined}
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
            onCloseWithPointerLock(tab.id, event.detail > 0)
          }}
        >
          {tab.dirty ? (
            <span
              data-slot="dirty-dot"
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-tab-dirty-dot') || undefined}
            />
          ) : null}
          <span aria-hidden="true" className={cx(!unstyled && 'kumi-tab-close-icon') || undefined}>
            {closeIcon ?? <X size={12} aria-hidden="true" />}
          </span>
        </button>
      )
    }

    return standaloneDirtyDot
  })()

  const showStandaloneDirtyInsideTab =
    trailingAction === standaloneDirtyDot && standaloneDirtyDot !== null
  const siblingActionNode = showStandaloneDirtyInsideTab ? null : trailingAction

  const tabTriggerButton: ReactElement = (
    <button
      ref={getTriggerRef(tab.id)}
      type="button"
      id={getTabElementId(baseId, tab.id)}
      role="tab"
      aria-selected={isActive}
      aria-controls={isPanelMounted ? getPanelElementId(baseId, tab.id) : undefined}
      aria-disabled={tab.disabled || undefined}
      aria-label={isCompactPinned || isRenaming ? tab.title : undefined}
      tabIndex={isRenaming ? -1 : isRoving ? 0 : -1}
      aria-describedby={hoverPreviewActive ? hoverPreviewId : undefined}
      data-slot="tab-trigger"
      data-tab-id={tab.id}
      data-active={isActive ? '' : undefined}
      data-pinned={tab.pinned ? '' : undefined}
      data-pinned-compact={isCompactPinned ? '' : undefined}
      data-disabled={tab.disabled ? '' : undefined}
      data-dragging={dndProps?.isDragging ? '' : undefined}
      style={isRenaming ? VISUALLY_HIDDEN_STYLE : undefined}
      className={cx(!unstyled && (isRenaming ? 'kumi-sr-only' : 'kumi-tab-trigger')) || undefined}
      onClick={() => {
        if (tab.disabled || isRenaming) return
        onFocusTab(tab.id)
        ctx.activate(tab.id)
      }}
      onDoubleClick={(event) => {
        event.stopPropagation()
        if (tab.disabled || isRenaming) return
        if (tab.preview && ctx.capabilities.canKeepOpen) {
          ctx.keepOpen(tab.id)
        } else if (tab.renameable && ctx.capabilities.canRename) {
          onStartRename(tab)
        }
      }}
      onFocus={(event) => {
        if (!tab.disabled) {
          onFocusTab(tab.id)
        }
        onOpenHoverPreview(
          tab.id,
          event.currentTarget,
          isRenaming,
          Boolean(dndProps?.isDragging),
          0
        )
      }}
      onBlur={() => {
        onDismissHoverPreviewForTab(tab.id)
      }}
      onMouseEnter={(event) => {
        onOpenHoverPreview(
          tab.id,
          event.currentTarget,
          isRenaming,
          Boolean(dndProps?.isDragging),
          HOVER_PREVIEW_DELAY_MS
        )
      }}
      onMouseLeave={() => {
        onDismissHoverPreviewForTab(tab.id)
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
        onTabKeyDown(tab, event)
        if (!event.defaultPrevented) {
          invokeOptionalListener(dndListeners, 'onKeyDown', event)
        }
      }}
    >
      {isRenaming ? null : (
        <>
          {triggerInnerContent}
          {showStandaloneDirtyInsideTab ? standaloneDirtyDot : null}
        </>
      )}
    </button>
  )

  const tabWrapperElement: ReactElement = (
    <div
      {...dndAttrs}
      ref={getWrapperRef(tab.id, dndProps?.ref)}
      role="presentation"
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
      data-menu-open={tabActionMenuOpen ? '' : undefined}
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
      onAuxClick={(event) => {
        if (event.button !== 1) return
        if (!tab.disabled && !tab.pinned && tab.closable !== false && !isLastTabCloseLocked) {
          event.preventDefault()
          void ctx.close(tab.id)
        }
      }}
    >
      {/* WAI-ARIA tab trigger button: keeps close/menu buttons and rename input as siblings inside role="presentation" */}
      {tab.tooltip !== undefined ? (
        <TooltipAdapter
          label={tab.tooltip}
          disabled={isRenaming || hasHoverPreviewRenderer}
          unstyled={unstyled}
        >
          {tabTriggerButton}
        </TooltipAdapter>
      ) : (
        tabTriggerButton
      )}

      {isRenaming ? (
        <span data-slot="content" className={cx(!unstyled && 'kumi-tab-content') || undefined}>
          {renderTab ? (
            renameInputNode
          ) : (
            <>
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
              {renameInputNode}
            </>
          )}
        </span>
      ) : null}

      {siblingActionNode}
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

  return (
    <Fragment key={tab.id}>
      {dropBefore}
      <ContextMenuAdapter
        disabled={!contextMenu || Boolean(tab.disabled) || isRenaming || !hasPotentialMenuActions}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            onDismissAllHoverPreviews()
          }
        }}
        getItems={() => buildMenuForTab(tab)}
        finalFocus={menuFinalFocus}
        unstyled={unstyled}
        ariaLabel={labels.moreActions}
      >
        {tabWrapperElement}
      </ContextMenuAdapter>
      {dropAfter}
    </Fragment>
  )
}
