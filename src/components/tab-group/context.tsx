// Internal React context and shared menu-building helpers for TabGroup, TabBar, TabViewport, and dnd/SortableTabBar.
import { createContext, useContext, type ReactNode } from 'react'
import type {
  TabControllerHandle,
  TabGroupClassNames,
  TabGroupLabels,
  TabItem,
  TabMenuItem,
  TabMenuResult,
  TabRenderState
} from './types.js'

export interface TabGroupCapabilities {
  readonly canClose: boolean
  readonly canPin: boolean
  readonly canKeepOpen: boolean
  readonly canRename: boolean
  readonly canDuplicate: boolean
  readonly canReopenClosed: boolean
}

export interface InternalTabGroupContextValue {
  readonly baseId: string
  readonly tabs: readonly TabItem<unknown>[]
  readonly activeId: string | null
  readonly canUndoClose: boolean
  readonly labels: TabGroupLabels
  readonly unstyled: boolean
  readonly classNames: TabGroupClassNames
  readonly allowCloseLast: boolean
  readonly capabilities: TabGroupCapabilities
  readonly controllerHandle: TabControllerHandle | null
  readonly activate: (id: string | null) => void
  readonly close: (id: string) => Promise<boolean>
  readonly closeOthers: (id: string) => Promise<void>
  readonly closeToRight: (id: string) => Promise<void>
  readonly closeAll: () => Promise<void>
  readonly pin: (id: string) => void
  readonly unpin: (id: string) => void
  readonly keepOpen: (id: string) => void
  readonly rename: (id: string, nextTitle: string) => void
  readonly duplicate: (tab: TabItem<unknown>) => void
  readonly reopenClosed: () => void
  readonly reorder: (fromIndex: number, toIndex: number) => void
  readonly mountedPanelIds: ReadonlySet<string>
  readonly syncMountedPanelIds: (ids: readonly string[]) => void
  readonly getRegistryMenuItems?: (
    tab: TabItem<unknown>
  ) => TabMenuResult | readonly TabMenuItem[] | undefined
  readonly renderRegistryHoverPreview?: (tab: TabItem<unknown>) => ReactNode
  readonly renderRegistryContent?: (
    tab: TabItem<unknown>,
    state: { readonly active: boolean; readonly visible: boolean }
  ) => ReactNode | undefined
}

const TabGroupInternalContext = createContext<InternalTabGroupContextValue | null>(null)

export interface TabGroupInternalProviderProps {
  readonly value: InternalTabGroupContextValue
  readonly children: ReactNode
}

export function TabGroupInternalProvider({
  value,
  children
}: TabGroupInternalProviderProps): ReactNode {
  return (
    <TabGroupInternalContext.Provider value={value}>{children}</TabGroupInternalContext.Provider>
  )
}

export function useTabGroupInternal(componentName: string): InternalTabGroupContextValue {
  const ctx = useContext(TabGroupInternalContext)
  if (!ctx) {
    throw new Error(`<${componentName}> must be rendered inside <TabGroup.Root> or <TabGroup>.`)
  }
  return ctx
}

export function getTabElementId(baseId: string, tabId: string): string {
  return `${baseId}-tab-${tabId}`
}

export function getPanelElementId(baseId: string, tabId: string): string {
  return `${baseId}-panel-${tabId}`
}

export function createTabRenderState(tab: TabItem<unknown>, active: boolean): TabRenderState {
  return {
    active,
    pinned: Boolean(tab.pinned),
    preview: Boolean(tab.preview),
    dirty: Boolean(tab.dirty),
    status: tab.status ?? 'idle'
  }
}

function isTabMenuItemArray(
  value: TabMenuResult | readonly TabMenuItem[]
): value is readonly TabMenuItem[] {
  return Array.isArray(value)
}

function normalizeMenuResult(
  result: TabMenuResult | readonly TabMenuItem[] | undefined
): TabMenuResult | null {
  if (!result) return null
  if (isTabMenuItemArray(result)) {
    return { placement: 'after', items: result }
  }
  return { placement: result.placement ?? 'after', items: result.items }
}

function pruneSeparators(items: readonly TabMenuItem[]): readonly TabMenuItem[] {
  const out: TabMenuItem[] = []
  for (const item of items) {
    if (item.type === 'separator') {
      if (out.length === 0) continue
      const prev = out[out.length - 1]
      if (prev && prev.type === 'separator') continue
    }
    out.push(item)
  }
  while (out.length > 0 && out[out.length - 1]?.type === 'separator') {
    out.pop()
  }
  return out
}

function mergeMenuResult(
  base: readonly TabMenuItem[],
  addition: TabMenuResult | null,
  separatorId: string
): readonly TabMenuItem[] {
  if (!addition) return base
  const placement = addition.placement ?? 'after'
  if (placement === 'replace') {
    return pruneSeparators(addition.items)
  }
  if (addition.items.length === 0) {
    return base
  }
  if (base.length === 0) {
    return pruneSeparators(addition.items)
  }
  if (placement === 'before') {
    return pruneSeparators([...addition.items, { type: 'separator', id: separatorId }, ...base])
  }
  return pruneSeparators([...base, { type: 'separator', id: separatorId }, ...addition.items])
}

export interface BuildTabMenuOptions {
  readonly ctx: InternalTabGroupContextValue
  readonly tab: TabItem<unknown>
  readonly onStartRename: (tab: TabItem<unknown>) => void
  readonly getMenuItems?: (tab: TabItem<unknown>) => TabMenuResult | readonly TabMenuItem[]
}

export function buildTabMenuItems({
  ctx,
  tab,
  onStartRename,
  getMenuItems
}: BuildTabMenuOptions): readonly TabMenuItem[] {
  const { tabs, labels, capabilities, canUndoClose, allowCloseLast } = ctx
  const tabIndex = tabs.findIndex((item) => item.id === tab.id)
  const isLastLocked = !allowCloseLast && tabs.length <= 1
  const isClosable = tab.closable !== false && !isLastLocked
  const hasOtherClosable = tabs.some(
    (item) => item.id !== tab.id && !item.pinned && item.closable !== false
  )
  const hasRightClosable =
    tabIndex !== -1 &&
    tabs.slice(tabIndex + 1).some((item) => !item.pinned && item.closable !== false)
  const hasAnyClosable =
    !isLastLocked && tabs.some((item) => !item.pinned && item.closable !== false)

  const builtIn: TabMenuItem[] = []

  if (tab.preview && capabilities.canKeepOpen) {
    builtIn.push({
      id: 'kumi-keep-open',
      label: labels.keepOpen,
      onSelect: () => {
        ctx.keepOpen(tab.id)
      }
    })
  }

  if (capabilities.canPin) {
    builtIn.push({
      id: tab.pinned ? 'kumi-unpin' : 'kumi-pin',
      label: tab.pinned ? labels.unpinTab : labels.pinTab,
      onSelect: () => {
        if (tab.pinned) {
          ctx.unpin(tab.id)
        } else {
          ctx.pin(tab.id)
        }
      }
    })
  }

  if (tab.renameable && capabilities.canRename) {
    builtIn.push({
      id: 'kumi-rename',
      label: labels.rename,
      onSelect: () => {
        onStartRename(tab)
      }
    })
  }

  if (capabilities.canDuplicate) {
    builtIn.push({
      id: 'kumi-duplicate',
      label: labels.duplicate,
      onSelect: () => {
        ctx.duplicate(tab)
      }
    })
  }

  if (capabilities.canClose) {
    builtIn.push({ type: 'separator', id: 'kumi-sep-close' })
    builtIn.push({
      id: 'kumi-close',
      label: labels.close,
      disabled: !isClosable,
      onSelect: () => {
        void ctx.close(tab.id)
      }
    })
    builtIn.push({
      id: 'kumi-close-others',
      label: labels.closeOthers,
      disabled: !hasOtherClosable,
      onSelect: () => {
        void ctx.closeOthers(tab.id)
      }
    })
    builtIn.push({
      id: 'kumi-close-right',
      label: labels.closeToRight,
      disabled: !hasRightClosable,
      onSelect: () => {
        void ctx.closeToRight(tab.id)
      }
    })
    builtIn.push({
      id: 'kumi-close-all',
      label: labels.closeAll,
      disabled: !hasAnyClosable,
      danger: true,
      onSelect: () => {
        void ctx.closeAll()
      }
    })
  }

  if (capabilities.canReopenClosed) {
    builtIn.push({ type: 'separator', id: 'kumi-sep-reopen' })
    builtIn.push({
      id: 'kumi-reopen-closed',
      label: labels.reopenClosed,
      disabled: !canUndoClose,
      onSelect: () => {
        ctx.reopenClosed()
      }
    })
  }

  let merged = pruneSeparators(builtIn)

  const registryMenu = normalizeMenuResult(ctx.getRegistryMenuItems?.(tab))
  merged = mergeMenuResult(merged, registryMenu, 'kumi-sep-registry')

  const propMenu = normalizeMenuResult(getMenuItems?.(tab))
  merged = mergeMenuResult(merged, propMenu, 'kumi-sep-custom')

  return merged
}
