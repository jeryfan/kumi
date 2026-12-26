// Unified TabGroup workbench component (declarative and controller modes) plus detached compound Root / Bar / Viewport.
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { TabBar } from './TabBar.js'
import { TabViewport } from './TabViewport.js'
import { TabGroupInternalProvider, type InternalTabGroupContextValue } from './context.js'
import { getTabControllerInternals } from './controller.js'
import { resolveTabGroupLabels } from './labels.js'
import type {
  TabControllerHandle,
  TabGroupBarProps,
  TabGroupClassNames,
  TabGroupControllerProps,
  TabGroupDeclarativeProps,
  TabGroupLabels,
  TabGroupProps,
  TabGroupRootProps,
  TabGroupViewportProps,
  TabItem,
  TabMenuItem,
  TabMenuResult,
  TabRenderState,
  TabStatus
} from './types.js'

export interface TabGroupComponent {
  <TParams = unknown>(props: TabGroupProps<TParams>): ReactNode
  readonly Root: (props: TabGroupRootProps) => ReactNode
  readonly Bar: (props: TabGroupBarProps) => ReactNode
  readonly Viewport: (props: TabGroupViewportProps) => ReactNode
}

const EMPTY_CLASS_NAMES: TabGroupClassNames = {}
const EMPTY_STRING_SET: ReadonlySet<string> = new Set()

function isControllerProps<TParams>(
  props: TabGroupProps<TParams>
): props is TabGroupControllerProps {
  return props.controller !== undefined
}

function findInitialActiveId<TParams>(
  items: readonly TabItem<TParams>[],
  defaultActiveId: string | null | undefined
): string | null {
  if (defaultActiveId !== undefined) {
    if (defaultActiveId === null) return null
    const match = items.find((item) => item.id === defaultActiveId && !item.disabled)
    if (match) return match.id
  }
  return items.find((item) => !item.disabled)?.id ?? null
}

function useEdgeTriggeredOnEmpty(tabCount: number, onEmpty: (() => void) | undefined): void {
  const prevCountRef = useRef<number>(tabCount)
  const onEmptyRef = useRef(onEmpty)
  useIsomorphicLayoutEffect(() => {
    onEmptyRef.current = onEmpty
  }, [onEmpty])

  useEffect(() => {
    const prev = prevCountRef.current
    prevCountRef.current = tabCount
    if (prev > 0 && tabCount === 0) {
      onEmptyRef.current?.()
    }
  }, [tabCount])
}

function useMountedPanelIds(
  initialActiveId: string | null,
  hasBuiltInViewport: boolean
): {
  readonly mountedPanelIds: ReadonlySet<string>
  readonly syncMountedPanelIds: (ids: readonly string[]) => void
} {
  const [mountedPanelIds, setMountedPanelIds] = useState<ReadonlySet<string>>(() =>
    hasBuiltInViewport && initialActiveId ? new Set([initialActiveId]) : EMPTY_STRING_SET
  )

  const syncMountedPanelIds = useCallback((ids: readonly string[]) => {
    setMountedPanelIds((prev) => {
      if (prev.size === ids.length && ids.every((id) => prev.has(id))) {
        return prev
      }
      return ids.length === 0 ? EMPTY_STRING_SET : new Set(ids)
    })
  }, [])

  return { mountedPanelIds, syncMountedPanelIds }
}

interface ControllerBridgeOptions {
  readonly controller: TabControllerHandle
  readonly allowCloseLast?: boolean
  readonly onEmpty?: () => void
  readonly labels?: Partial<TabGroupLabels>
  readonly unstyled?: boolean
  readonly classNames?: TabGroupClassNames
  readonly hasBuiltInViewport?: boolean
}

function useControllerContextValue({
  controller,
  allowCloseLast: allowCloseLastProp,
  onEmpty,
  labels: labelOverrides,
  unstyled = false,
  classNames = EMPTY_CLASS_NAMES,
  hasBuiltInViewport = false
}: ControllerBridgeOptions): InternalTabGroupContextValue {
  const baseId = useId()
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getServerSnapshot
  )

  useEdgeTriggeredOnEmpty(snapshot.tabs.length, onEmpty)
  const { mountedPanelIds, syncMountedPanelIds } = useMountedPanelIds(
    snapshot.activeId,
    hasBuiltInViewport
  )

  const resolvedLabels = useMemo(() => resolveTabGroupLabels(labelOverrides), [labelOverrides])
  const internals = getTabControllerInternals(controller)
  const allowCloseLast = allowCloseLastProp ?? internals?.allowCloseLast ?? true

  return useMemo<InternalTabGroupContextValue>(
    () => ({
      baseId,
      tabs: snapshot.tabs,
      activeId: snapshot.activeId,
      canUndoClose: snapshot.canUndoClose,
      labels: resolvedLabels,
      unstyled,
      classNames,
      allowCloseLast,
      capabilities: {
        canClose: true,
        canPin: true,
        canKeepOpen: true,
        canRename: true,
        canDuplicate: Boolean(internals),
        canReopenClosed: true
      },
      controllerHandle: controller,
      activate: (id) => controller.activate(id),
      close: (id) => {
        if (!allowCloseLast && controller.getSnapshot().tabs.length <= 1) {
          return Promise.resolve(false)
        }
        return controller.close(id)
      },
      closeOthers: (id) => controller.closeOthers(id),
      closeToRight: (id) => controller.closeToRight(id),
      closeAll: async () => {
        if (!allowCloseLast) {
          const current = controller.getSnapshot()
          if (current.tabs.length <= 1) return
          const hasProtectedTab = current.tabs.some((tab) => tab.pinned || tab.closable === false)
          if (!hasProtectedTab) {
            const keepId = current.activeId ?? current.tabs[0]?.id
            if (keepId) {
              await controller.closeOthers(keepId)
              return
            }
          }
        }
        await controller.closeAll()
      },
      pin: (id) => controller.pin(id),
      unpin: (id) => controller.unpin(id),
      keepOpen: (id) => controller.keepOpen(id),
      rename: (id, nextTitle) => controller.rename(id, nextTitle),
      duplicate: (tab) => {
        internals?.duplicate(tab.id)
      },
      reopenClosed: () => {
        controller.undoClose()
      },
      reorder: (fromIndex, toIndex) => controller.reorder(fromIndex, toIndex),
      mountedPanelIds,
      syncMountedPanelIds,
      getRegistryMenuItems: internals
        ? (tab) => {
            const type = tab.type ?? 'default'
            const def = internals.getDefinition(type)
            if (!def?.getMenuItems) return undefined
            const instance = snapshot.tabs.find((item) => item.id === tab.id)
            if (!instance) return undefined
            return def.getMenuItems(instance, internals.createActions(instance.id))
          }
        : undefined,
      renderRegistryHoverPreview: internals
        ? (tab) => {
            const type = tab.type ?? 'default'
            const def = internals.getDefinition(type)
            if (!def?.renderHoverPreview) return undefined
            const instance = snapshot.tabs.find((item) => item.id === tab.id)
            if (!instance) return undefined
            return def.renderHoverPreview(instance)
          }
        : undefined,
      renderRegistryContent: internals
        ? (tab, state) => {
            const type = tab.type ?? 'default'
            const def = internals.getDefinition(type)
            if (!def) return undefined
            const instance = snapshot.tabs.find((item) => item.id === tab.id)
            if (!instance) return undefined
            return def.render({
              tab: instance,
              active: state.active,
              visible: state.visible,
              actions: internals.createActions(instance.id),
              controller: internals.getErasedController()
            })
          }
        : undefined
    }),
    [
      baseId,
      snapshot,
      resolvedLabels,
      unstyled,
      classNames,
      allowCloseLast,
      controller,
      internals,
      mountedPanelIds,
      syncMountedPanelIds
    ]
  )
}

export function TabGroupRoot({
  controller,
  allowCloseLast,
  onEmpty,
  labels,
  unstyled = false,
  classNames,
  children
}: TabGroupRootProps): ReactNode {
  const ctxValue = useControllerContextValue({
    controller,
    allowCloseLast,
    onEmpty,
    labels,
    unstyled,
    classNames
  })
  return <TabGroupInternalProvider value={ctxValue}>{children}</TabGroupInternalProvider>
}

function TabGroupControllerView({
  controller,
  variant = 'pill',
  size,
  orientation = 'horizontal',
  overflowMode,
  pinnedCompact,
  windowDragRegion,
  barVisibility,
  keepAlive,
  loadingOverlay,
  leading,
  inlineTrailing,
  trailing,
  emptyState,
  onNewTab,
  newTabMenuItems,
  getNewTabMenuItems,
  newTabButton,
  allowCloseLast,
  onEmpty,
  contextMenu,
  actionsButton,
  actionsButtonIcon,
  closeButtonVisibility,
  tabAction,
  closeIcon,
  tabActionIcon,
  renderTabAction,
  getMenuItems,
  renderTab,
  renderStatusIndicator,
  renderLoading,
  renderHoverPreview,
  renderContent,
  labels,
  unstyled = false,
  classNames = EMPTY_CLASS_NAMES,
  className,
  style,
  ref,
  ...rest
}: TabGroupControllerProps): ReactNode {
  const { density } = useKumi()
  const ctxValue = useControllerContextValue({
    controller,
    allowCloseLast,
    onEmpty,
    labels,
    unstyled,
    classNames,
    hasBuiltInViewport: true
  })

  return (
    <TabGroupInternalProvider value={ctxValue}>
      <div
        {...rest}
        ref={ref}
        data-kumi-scope={unstyled ? undefined : ''}
        data-kumi-density={density === 'compact' ? 'compact' : undefined}
        data-slot="root"
        data-orientation={orientation}
        data-variant={variant}
        style={style}
        className={cx(!unstyled && 'kumi-tab-group', classNames.root, className) || undefined}
      >
        <TabBar
          variant={variant}
          size={size}
          orientation={orientation}
          overflowMode={overflowMode}
          pinnedCompact={pinnedCompact}
          windowDragRegion={windowDragRegion}
          barVisibility={barVisibility}
          leading={leading}
          inlineTrailing={inlineTrailing}
          trailing={trailing}
          onNewTab={onNewTab}
          newTabMenuItems={newTabMenuItems}
          getNewTabMenuItems={getNewTabMenuItems}
          newTabButton={newTabButton}
          contextMenu={contextMenu}
          actionsButton={actionsButton}
          actionsButtonIcon={actionsButtonIcon}
          closeButtonVisibility={closeButtonVisibility}
          tabAction={tabAction}
          closeIcon={closeIcon}
          tabActionIcon={tabActionIcon}
          renderTabAction={renderTabAction}
          getMenuItems={getMenuItems}
          renderTab={renderTab}
          renderStatusIndicator={renderStatusIndicator}
          renderHoverPreview={renderHoverPreview}
        />
        <TabViewport
          keepAlive={keepAlive}
          loadingOverlay={loadingOverlay}
          emptyState={emptyState}
          renderLoading={renderLoading}
          renderContent={renderContent}
        />
      </div>
    </TabGroupInternalProvider>
  )
}

function TabGroupDeclarativeView<TParams = unknown>({
  items,
  activeId: controlledActiveId,
  defaultActiveId,
  onActiveIdChange,
  onClose,
  onCloseMany,
  onBeforeClose,
  onPinChange,
  onKeepOpen,
  onRename,
  onDuplicate,
  onReopenClosed,
  renderContent,
  variant = 'pill',
  size,
  orientation = 'horizontal',
  overflowMode,
  pinnedCompact,
  windowDragRegion,
  barVisibility,
  keepAlive,
  loadingOverlay,
  leading,
  inlineTrailing,
  trailing,
  emptyState,
  onNewTab,
  newTabMenuItems,
  getNewTabMenuItems,
  newTabButton,
  allowCloseLast = true,
  onEmpty,
  contextMenu,
  actionsButton,
  actionsButtonIcon,
  closeButtonVisibility,
  tabAction,
  closeIcon,
  tabActionIcon,
  renderTabAction,
  getMenuItems,
  renderTab,
  renderStatusIndicator,
  renderLoading,
  renderHoverPreview,
  labels,
  unstyled = false,
  classNames = EMPTY_CLASS_NAMES,
  className,
  style,
  ref,
  ...rest
}: TabGroupDeclarativeProps<TParams>): ReactNode {
  const baseId = useId()
  const { density } = useKumi()
  const [uncontrolledActiveId, setUncontrolledActiveId] = useState<string | null>(() =>
    findInitialActiveId(items, defaultActiveId)
  )
  const [explicitNullActive, setExplicitNullActive] = useState<boolean>(defaultActiveId === null)
  const pendingClosesRef = useRef<Map<string, Promise<boolean>>>(new Map())
  const itemsRef = useRef(items)
  useIsomorphicLayoutEffect(() => {
    itemsRef.current = items
  }, [items])

  useEdgeTriggeredOnEmpty(items.length, onEmpty)

  const effectiveActiveId = useMemo(() => {
    if (controlledActiveId !== undefined) {
      return controlledActiveId
    }
    if (
      uncontrolledActiveId !== null &&
      items.some((item) => item.id === uncontrolledActiveId && !item.disabled)
    ) {
      return uncontrolledActiveId
    }
    if (uncontrolledActiveId === null && explicitNullActive) {
      return null
    }
    return items.find((item) => !item.disabled)?.id ?? null
  }, [controlledActiveId, uncontrolledActiveId, explicitNullActive, items])

  const { mountedPanelIds, syncMountedPanelIds } = useMountedPanelIds(effectiveActiveId, true)

  const resolvedLabels = useMemo(() => resolveTabGroupLabels(labels), [labels])

  const activate = useCallback(
    (nextId: string | null) => {
      if (nextId !== null) {
        const target = itemsRef.current.find((item) => item.id === nextId)
        if (!target || target.disabled) return
      }
      if (controlledActiveId === undefined) {
        setUncontrolledActiveId(nextId)
        setExplicitNullActive(nextId === null)
      }
      onActiveIdChange?.(nextId)
    },
    [controlledActiveId, onActiveIdChange]
  )

  const closeSingle = useCallback(
    (id: string): Promise<boolean> => {
      const existing = pendingClosesRef.current.get(id)
      if (existing) return existing

      if (!allowCloseLast && itemsRef.current.length <= 1) {
        return Promise.resolve(false)
      }

      const tab = itemsRef.current.find((item) => item.id === id)
      if (!tab || tab.closable === false) {
        return Promise.resolve(false)
      }

      let settled = false
      const task = (async (): Promise<boolean> => {
        try {
          if (onBeforeClose) {
            const allowed = await onBeforeClose(tab)
            if (!allowed) return false
          }
          if (!allowCloseLast && itemsRef.current.length <= 1) {
            return false
          }
          if (onClose) {
            await onClose(id)
          } else if (onCloseMany) {
            await onCloseMany([id])
          }
          return true
        } finally {
          settled = true
          pendingClosesRef.current.delete(id)
        }
      })()

      if (!settled) {
        pendingClosesRef.current.set(id, task)
      }
      return task
    },
    [allowCloseLast, onBeforeClose, onClose, onCloseMany]
  )

  const closeTargets = useCallback(
    async (targets: readonly TabItem<TParams>[]): Promise<void> => {
      const available = targets.filter((tab) => !pendingClosesRef.current.has(tab.id))
      if (available.length === 0) return

      const resolvers = new Map<string, (value: boolean) => void>()
      for (const tab of available) {
        pendingClosesRef.current.set(
          tab.id,
          new Promise<boolean>((resolve) => {
            resolvers.set(tab.id, resolve)
          })
        )
      }

      const approvedIds: string[] = []
      const approvedSet = new Set<string>()
      try {
        for (const tab of available) {
          if (onBeforeClose) {
            const allowed = await onBeforeClose(tab)
            if (!allowed) continue
          }
          approvedIds.push(tab.id)
          approvedSet.add(tab.id)
        }
        if (approvedIds.length === 0) return
        if (onCloseMany) {
          await onCloseMany(approvedIds)
          return
        }
        if (onClose) {
          for (const id of approvedIds) {
            await onClose(id)
          }
        }
      } finally {
        for (const tab of available) {
          pendingClosesRef.current.delete(tab.id)
          resolvers.get(tab.id)?.(approvedSet.has(tab.id))
        }
      }
    },
    [onBeforeClose, onClose, onCloseMany]
  )

  const closeOthers = useCallback(
    async (id: string): Promise<void> => {
      const targets = itemsRef.current.filter(
        (item) => item.id !== id && !item.pinned && item.closable !== false
      )
      await closeTargets(targets)
    },
    [closeTargets]
  )

  const closeToRight = useCallback(
    async (id: string): Promise<void> => {
      const anchorIndex = itemsRef.current.findIndex((item) => item.id === id)
      if (anchorIndex === -1) return
      const targets = itemsRef.current
        .slice(anchorIndex + 1)
        .filter((item) => !item.pinned && item.closable !== false)
      await closeTargets(targets)
    },
    [closeTargets]
  )

  const closeAll = useCallback(async (): Promise<void> => {
    if (!allowCloseLast) {
      if (itemsRef.current.length <= 1) return
      const hasProtectedTab = itemsRef.current.some(
        (item) => item.pinned || item.closable === false
      )
      const keepId = hasProtectedTab ? null : (effectiveActiveId ?? itemsRef.current[0]?.id ?? null)
      const targets = itemsRef.current.filter(
        (item) => item.id !== keepId && !item.pinned && item.closable !== false
      )
      await closeTargets(targets)
      return
    }
    const targets = itemsRef.current.filter((item) => !item.pinned && item.closable !== false)
    await closeTargets(targets)
  }, [allowCloseLast, closeTargets, effectiveActiveId])

  const ctxValue = useMemo<InternalTabGroupContextValue>(
    () => ({
      baseId,
      // Why: TabItem<TParams> is read-only covariant in TParams for internal context distribution.
      tabs: items as readonly TabItem<unknown>[],
      activeId: effectiveActiveId,
      canUndoClose: Boolean(onReopenClosed),
      labels: resolvedLabels,
      unstyled,
      classNames,
      allowCloseLast,
      capabilities: {
        canClose: Boolean(onClose || onCloseMany),
        canPin: Boolean(onPinChange),
        canKeepOpen: Boolean(onKeepOpen),
        canRename: Boolean(onRename),
        canDuplicate: Boolean(onDuplicate),
        canReopenClosed: Boolean(onReopenClosed)
      },
      controllerHandle: null,
      activate,
      close: closeSingle,
      closeOthers,
      closeToRight,
      closeAll,
      pin: (id) => onPinChange?.(id, true),
      unpin: (id) => onPinChange?.(id, false),
      keepOpen: (id) => onKeepOpen?.(id),
      rename: (id, nextTitle) => onRename?.(id, nextTitle),
      duplicate: (tab) => {
        // Why: tab originates directly from items: readonly TabItem<TParams>[].
        onDuplicate?.(tab as TabItem<TParams>)
      },
      reopenClosed: () => {
        onReopenClosed?.()
      },
      reorder: () => undefined,
      mountedPanelIds,
      syncMountedPanelIds
    }),
    [
      baseId,
      items,
      effectiveActiveId,
      onReopenClosed,
      resolvedLabels,
      unstyled,
      classNames,
      allowCloseLast,
      onClose,
      onCloseMany,
      onPinChange,
      onKeepOpen,
      onRename,
      onDuplicate,
      activate,
      closeSingle,
      closeOthers,
      closeToRight,
      closeAll,
      mountedPanelIds,
      syncMountedPanelIds
    ]
  )

  const bridgedGetMenuItems = useMemo(
    () =>
      getMenuItems
        ? (tab: TabItem<unknown>): TabMenuResult | readonly TabMenuItem[] =>
            // Why: tab originates directly from items: readonly TabItem<TParams>[].
            getMenuItems(tab as TabItem<TParams>)
        : undefined,
    [getMenuItems]
  )

  const bridgedRenderTab = useMemo(
    () =>
      renderTab
        ? (tab: TabItem<unknown>, state: TabRenderState): ReactNode =>
            // Why: tab originates directly from items: readonly TabItem<TParams>[].
            renderTab(tab as TabItem<TParams>, state)
        : undefined,
    [renderTab]
  )

  const bridgedRenderTabAction = useMemo(
    () =>
      renderTabAction
        ? (tab: TabItem<unknown>, state: TabRenderState): ReactNode =>
            // Why: tab originates directly from items: readonly TabItem<TParams>[].
            renderTabAction(tab as TabItem<TParams>, state)
        : undefined,
    [renderTabAction]
  )

  const bridgedRenderStatusIndicator = useMemo(
    () =>
      renderStatusIndicator
        ? (statusCtx: { readonly status: TabStatus; readonly tab: TabItem<unknown> }): ReactNode =>
            renderStatusIndicator({
              status: statusCtx.status,
              // Why: tab originates directly from items: readonly TabItem<TParams>[].
              tab: statusCtx.tab as TabItem<TParams>
            })
        : undefined,
    [renderStatusIndicator]
  )

  const bridgedRenderLoading = useMemo(
    () =>
      renderLoading
        ? (loadingCtx: { readonly tab: TabItem<unknown> }): ReactNode =>
            renderLoading({
              // Why: tab originates directly from items: readonly TabItem<TParams>[].
              tab: loadingCtx.tab as TabItem<TParams>
            })
        : undefined,
    [renderLoading]
  )

  const bridgedRenderHoverPreview = useMemo(
    () =>
      renderHoverPreview
        ? (tab: TabItem<unknown>): ReactNode =>
            // Why: tab originates directly from items: readonly TabItem<TParams>[].
            renderHoverPreview(tab as TabItem<TParams>)
        : undefined,
    [renderHoverPreview]
  )

  const bridgedRenderContent = useMemo(
    () =>
      renderContent
        ? (
            tab: TabItem<unknown>,
            state: { readonly active: boolean; readonly visible: boolean }
          ): ReactNode =>
            // Why: tab originates directly from items: readonly TabItem<TParams>[].
            renderContent(tab as TabItem<TParams>, state)
        : undefined,
    [renderContent]
  )

  return (
    <TabGroupInternalProvider value={ctxValue}>
      <div
        {...rest}
        ref={ref}
        data-kumi-scope={unstyled ? undefined : ''}
        data-kumi-density={density === 'compact' ? 'compact' : undefined}
        data-slot="root"
        data-orientation={orientation}
        data-variant={variant}
        style={style}
        className={cx(!unstyled && 'kumi-tab-group', classNames.root, className) || undefined}
      >
        <TabBar
          variant={variant}
          size={size}
          orientation={orientation}
          overflowMode={overflowMode}
          pinnedCompact={pinnedCompact}
          windowDragRegion={windowDragRegion}
          barVisibility={barVisibility}
          leading={leading}
          inlineTrailing={inlineTrailing}
          trailing={trailing}
          onNewTab={onNewTab}
          newTabMenuItems={newTabMenuItems}
          getNewTabMenuItems={getNewTabMenuItems}
          newTabButton={newTabButton}
          contextMenu={contextMenu}
          actionsButton={actionsButton}
          actionsButtonIcon={actionsButtonIcon}
          closeButtonVisibility={closeButtonVisibility}
          tabAction={tabAction}
          closeIcon={closeIcon}
          tabActionIcon={tabActionIcon}
          renderTabAction={bridgedRenderTabAction}
          getMenuItems={bridgedGetMenuItems}
          renderTab={bridgedRenderTab}
          renderStatusIndicator={bridgedRenderStatusIndicator}
          renderHoverPreview={bridgedRenderHoverPreview}
        />
        <TabViewport
          keepAlive={keepAlive}
          loadingOverlay={loadingOverlay}
          emptyState={emptyState}
          renderLoading={bridgedRenderLoading}
          renderContent={bridgedRenderContent}
        />
      </div>
    </TabGroupInternalProvider>
  )
}

function TabGroupImpl<TParams = unknown>(props: TabGroupProps<TParams>): ReactNode {
  if (isControllerProps(props)) {
    return <TabGroupControllerView {...props} />
  }
  return <TabGroupDeclarativeView {...props} />
}

export const TabGroup: TabGroupComponent = Object.assign(TabGroupImpl, {
  Root: TabGroupRoot,
  Bar: TabBar,
  Viewport: TabViewport
})
