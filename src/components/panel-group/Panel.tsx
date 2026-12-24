// Panel container component: declarative <Panel> and controller-driven leaf panel with portal slots, two-layer loading, and Solo maximize.
import { ChevronRight, Loader2 } from 'lucide-react'
import { useCallback, useId, type PointerEvent, type ReactNode } from 'react'
import { IconButtonAdapter, VISUALLY_HIDDEN_STYLE } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import type { PanelControllerInternalBridge } from './controller.js'
import { PanelHeader } from './PanelHeader.js'
import type { PanelPortalEntryData, PortalHostRegistry } from './PanelPortalPool.js'
import type {
  PanelCloseButtonVisibility,
  PanelControllerHandle,
  PanelGroupClassNames,
  PanelGroupLabels,
  PanelHeaderActionsContext,
  PanelHeaderMode,
  PanelItem,
  PanelItemStatus,
  PanelLayoutMode,
  PanelLeafNode,
  PanelMenuItem,
  PanelMenuResult,
  PanelMoreActionsButtonMode,
  PanelProps
} from './types.js'

export interface ControllerPanelViewProps {
  readonly panel: PanelLeafNode
  readonly sizePercent: number
  readonly activePanelId: string | null
  readonly maximizedPanelId: string | null
  readonly totalPanels: number
  readonly secondaryPanelCount: number
  readonly layoutMode?: PanelLayoutMode
  readonly headerMode: PanelHeaderMode
  readonly closeButtonVisibility: PanelCloseButtonVisibility
  readonly draggable: boolean
  readonly contextMenu: boolean
  readonly moreActionsButton: PanelMoreActionsButtonMode
  readonly moreActionsIcon?: ReactNode
  readonly usePortalPool: boolean
  readonly portalRegistry: PortalHostRegistry
  readonly loadingOverlay: boolean
  readonly unstyled: boolean
  readonly labels: PanelGroupLabels
  readonly classNames?: PanelGroupClassNames
  readonly controller: PanelControllerHandle
  readonly internalBridge?: PanelControllerInternalBridge
  readonly getMenuItems?: (
    panel: PanelLeafNode,
    item: PanelItem<unknown> | null
  ) => PanelMenuResult | readonly PanelMenuItem[]
  readonly renderItemContent: (entry: PanelPortalEntryData) => ReactNode
  readonly renderHeaderActions?: (ctx: PanelHeaderActionsContext) => ReactNode
  readonly renderPanelHeader?: (ctx: {
    readonly panel: PanelLeafNode
    readonly active: boolean
    readonly maximized: boolean
    readonly controller: PanelControllerHandle
  }) => ReactNode
  readonly renderStatusIndicator?: (ctx: {
    readonly status: PanelItemStatus
    readonly item: PanelItem<unknown>
  }) => ReactNode
  readonly renderLoading?: (ctx: { readonly item: PanelItem<unknown> }) => ReactNode
  readonly onStartDrag: (
    event: PointerEvent<HTMLElement>,
    panel: PanelLeafNode,
    item: PanelItem<unknown>,
    kind: 'panel' | 'item'
  ) => void
}

export function Panel({
  id,
  defaultSize: _defaultSize,
  minSize: _minSize,
  maxSize: _maxSize,
  collapsible: _collapsible,
  collapsed,
  defaultCollapsed: _defaultCollapsed,
  collapsedSize: _collapsedSize,
  collapseThreshold: _collapseThreshold,
  onCollapsedChange: _onCollapsedChange,
  className,
  ref,
  children,
  ...rest
}: PanelProps): ReactNode {
  return (
    <div
      {...rest}
      ref={ref}
      data-slot="panel"
      data-panel-id={id}
      data-collapsed={collapsed ? '' : undefined}
      className={cx('kumi-panel', className) || undefined}
    >
      {children}
    </div>
  )
}

export function ControllerPanelView({
  panel,
  sizePercent,
  activePanelId,
  maximizedPanelId,
  totalPanels,
  secondaryPanelCount,
  layoutMode,
  headerMode,
  closeButtonVisibility,
  draggable,
  contextMenu,
  moreActionsButton,
  moreActionsIcon,
  usePortalPool,
  portalRegistry,
  loadingOverlay,
  unstyled,
  labels,
  classNames,
  controller,
  internalBridge,
  getMenuItems,
  renderItemContent,
  renderHeaderActions,
  renderPanelHeader,
  renderStatusIndicator,
  renderLoading,
  onStartDrag
}: ControllerPanelViewProps): ReactNode {
  const panelBaseId = useId()
  const isActive = activePanelId === panel.id
  const isMaximized = maximizedPanelId === panel.id
  const isObscuredByMaximize = maximizedPanelId !== null && !isMaximized
  const isCollapsed = Boolean(panel.collapsed)

  const activeItem =
    panel.items.find((item) => item.id === panel.activeItemId) ?? panel.items[0] ?? null
  const activeStatus: PanelItemStatus = activeItem?.status ?? 'idle'
  const isBusy = activeStatus === 'loading'

  const registryDef = internalBridge?.getRegistryDefinition(activeItem?.type)
  const effectiveLoadingOverlay =
    activeItem?.loadingOverlay ?? registryDef?.loadingOverlay ?? loadingOverlay
  const isOverlayLoading = isBusy && effectiveLoadingOverlay === true

  const showHeader =
    headerMode === 'always' ||
    (headerMode === 'auto' && (totalPanels > 1 || panel.items.length > 1))
  const hasBuiltInTabs = panel.items.length >= 2 && showHeader && !renderPanelHeader && !isCollapsed

  const panelRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (!internalBridge) return
      if (el) {
        internalBridge.registerPanelElement(panel.id, el)
        return () => {
          if (internalBridge.getPanelElement(panel.id) === el) {
            internalBridge.registerPanelElement(panel.id, null)
          }
        }
      }
      return undefined
    },
    [internalBridge, panel.id]
  )

  const handlePanelActivate = useCallback(() => {
    if (!isObscuredByMaximize) {
      controller.focusPanel(panel.id)
    }
  }, [controller, isObscuredByMaximize, panel.id])

  const isCollapsedEmpty = isCollapsed && sizePercent <= 0

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      inert={isObscuredByMaximize || undefined}
      aria-hidden={isObscuredByMaximize || undefined}
      data-slot="panel"
      data-panel-id={panel.id}
      data-role={panel.role}
      data-active={isActive ? '' : undefined}
      data-maximized={isMaximized ? '' : undefined}
      data-collapsed={isCollapsed ? '' : undefined}
      data-collapsed-empty={isCollapsedEmpty ? '' : undefined}
      data-status={activeStatus}
      className={cx(!unstyled && 'kumi-panel', classNames?.panel) || undefined}
      style={
        isMaximized
          ? undefined
          : {
              flexGrow: sizePercent,
              flexShrink: 1,
              flexBasis: '0%'
            }
      }
      onPointerDown={handlePanelActivate}
      onFocus={handlePanelActivate}
    >
      {isCollapsed ? (
        <div
          data-slot="panel-collapsed-rail"
          className={cx(!unstyled && 'kumi-panel-collapsed-rail') || undefined}
        >
          <IconButtonAdapter
            label={labels.expandPanel}
            icon={
              <ChevronRight
                size={14}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-panel-collapsed-chevron') || undefined}
              />
            }
            unstyled={unstyled}
            showTooltip={false}
            onClick={() => controller.expandPanel(panel.id)}
          />
          {activeItem ? (
            <span
              data-slot="panel-collapsed-title"
              className={cx(!unstyled && 'kumi-panel-collapsed-title') || undefined}
            >
              {activeItem.title}
            </span>
          ) : null}
        </div>
      ) : null}

      {!isCollapsed && showHeader ? (
        renderPanelHeader ? (
          <div
            data-slot="panel-header"
            data-active={isActive ? '' : undefined}
            className={cx(!unstyled && 'kumi-panel-header', classNames?.panelHeader) || undefined}
          >
            {renderPanelHeader({
              panel,
              active: isActive,
              maximized: isMaximized,
              controller
            })}
          </div>
        ) : (
          <PanelHeader
            panel={panel}
            panelBaseId={panelBaseId}
            activeItem={activeItem}
            active={isActive}
            maximized={isMaximized}
            totalPanels={totalPanels}
            secondaryPanelCount={secondaryPanelCount}
            layoutMode={layoutMode}
            closeButtonVisibility={closeButtonVisibility}
            draggable={draggable}
            contextMenu={contextMenu}
            moreActionsButton={moreActionsButton}
            moreActionsIcon={moreActionsIcon}
            unstyled={unstyled}
            labels={labels}
            classNames={classNames}
            controller={controller}
            internalBridge={internalBridge}
            getMenuItems={getMenuItems}
            renderHeaderActions={renderHeaderActions}
            renderStatusIndicator={renderStatusIndicator}
            onStartDrag={onStartDrag}
          />
        )
      ) : null}

      <div
        data-slot="panel-body"
        hidden={isCollapsed}
        inert={isCollapsed || undefined}
        aria-hidden={isCollapsedEmpty ? true : undefined}
        aria-busy={isBusy ? 'true' : undefined}
        className={cx(!unstyled && 'kumi-panel-body', classNames?.panelBody) || undefined}
      >
        <div
          data-slot="panel-content-layer"
          inert={isOverlayLoading || undefined}
          className={cx(!unstyled && 'kumi-panel-content-layer') || undefined}
        >
          {panel.items.map((item) => {
            const isItemActive = item.id === activeItem?.id
            const tabpanelId = hasBuiltInTabs ? `${panelBaseId}-tabpanel-${item.id}` : undefined
            const tabpanelRole = hasBuiltInTabs ? 'tabpanel' : undefined
            const tabpanelLabelledBy = hasBuiltInTabs ? `${panelBaseId}-tab-${item.id}` : undefined
            if (usePortalPool) {
              return (
                <PortalSlotHost
                  key={item.id}
                  itemId={item.id}
                  active={isItemActive}
                  tabpanelId={tabpanelId}
                  tabpanelRole={tabpanelRole}
                  tabpanelLabelledBy={tabpanelLabelledBy}
                  registry={portalRegistry}
                  unstyled={unstyled}
                />
              )
            }
            return (
              <div
                key={item.id}
                id={tabpanelId}
                role={tabpanelRole}
                aria-labelledby={tabpanelLabelledBy}
                hidden={!isItemActive}
                inert={!isItemActive || undefined}
                data-slot="panel-slot"
                data-item-id={item.id}
                className={cx(!unstyled && 'kumi-panel-slot') || undefined}
              >
                {renderItemContent({
                  panel,
                  item,
                  active: isActive && isItemActive,
                  maximized: isMaximized
                })}
              </div>
            )
          })}
        </div>

        {isOverlayLoading && activeItem ? (
          <div
            data-slot="panel-loading"
            className={cx(!unstyled && 'kumi-panel-loading', classNames?.panelLoading) || undefined}
          >
            {renderLoading ? (
              renderLoading({ item: activeItem })
            ) : (
              <DefaultLoadingOverlay label={labels.loading} unstyled={unstyled} />
            )}
          </div>
        ) : null}

        <div
          role="status"
          aria-live="polite"
          style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
          className={cx(!unstyled && 'kumi-sr-only') || undefined}
        >
          {isOverlayLoading ? labels.loading : ''}
        </div>
      </div>
    </div>
  )
}

interface PortalSlotHostProps {
  readonly itemId: string
  readonly active: boolean
  readonly tabpanelId?: string
  readonly tabpanelRole?: 'tabpanel'
  readonly tabpanelLabelledBy?: string
  readonly registry: PortalHostRegistry
  readonly unstyled: boolean
}

function PortalSlotHost({
  itemId,
  active,
  tabpanelId,
  tabpanelRole,
  tabpanelLabelledBy,
  registry,
  unstyled
}: PortalSlotHostProps): ReactNode {
  const slotRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (el) {
        registry.mountHost(itemId, el)
        return () => {
          registry.unmountHost(itemId, el)
        }
      }
      return undefined
    },
    [itemId, registry]
  )

  return (
    <div
      ref={slotRef}
      id={tabpanelId}
      role={tabpanelRole}
      aria-labelledby={tabpanelLabelledBy}
      hidden={!active}
      inert={!active || undefined}
      data-slot="panel-slot"
      data-item-id={itemId}
      className={cx(!unstyled && 'kumi-panel-slot') || undefined}
    />
  )
}

function DefaultLoadingOverlay({
  label,
  unstyled
}: {
  readonly label: string
  readonly unstyled: boolean
}): ReactNode {
  return (
    <div
      aria-hidden="true"
      data-slot="panel-loading-indicator"
      className={cx(!unstyled && 'kumi-panel-loading-indicator') || undefined}
    >
      <Loader2 size={14} className={cx(!unstyled && 'kumi-panel-status-spinner') || undefined} />
      <span>{label}</span>
    </div>
  )
}
