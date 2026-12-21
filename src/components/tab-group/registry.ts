// Strongly-typed chainable tab type registry and private runtime lookup bridge for TabGroup.
import type { ReactNode } from 'react'
import type {
  TabController,
  TabInstance,
  TabInstanceActions,
  TabMenuItem,
  TabMenuResult,
  TabRegistry,
  TabRenderState,
  TabTypeDefinition
} from './types.js'

/** Internal type-erased definition stored behind a WeakMap so public .d.ts stays clean. */
export interface ErasedTabTypeDefinition {
  readonly title: (params: unknown) => string
  readonly subtitle?: (params: unknown) => string | undefined
  readonly icon?: ReactNode | ((params: unknown, state: TabRenderState) => ReactNode)
  readonly dedupeKey?: (params: unknown) => string | null
  readonly closable?: boolean
  readonly renameable?: boolean
  readonly keepAlive?: boolean
  readonly loadingOverlay?: boolean
  readonly onBeforeClose?: (tab: TabInstance<unknown>) => boolean | Promise<boolean>
  readonly getMenuItems?: (
    tab: TabInstance<unknown>,
    actions: TabInstanceActions<unknown>
  ) => TabMenuResult | readonly TabMenuItem[]
  readonly renderHoverPreview?: (tab: TabInstance<unknown>) => ReactNode
  readonly render: (ctx: {
    readonly tab: TabInstance<unknown>
    readonly active: boolean
    readonly visible: boolean
    readonly actions: TabInstanceActions<unknown>
    readonly controller: TabController<Record<string, unknown>>
  }) => ReactNode
}

const REGISTRY_STORE = new WeakMap<object, ReadonlyMap<string, ErasedTabTypeDefinition>>()

function eraseDefinition<TMap extends object, K extends keyof TMap & string>(
  definition: TabTypeDefinition<TMap, K>
): ErasedTabTypeDefinition {
  const { title, subtitle, icon, dedupeKey, onBeforeClose, getMenuItems, renderHoverPreview } =
    definition

  return {
    title:
      typeof title === 'function'
        ? (params) => {
            // Why: runtime tab.type dispatch guarantees params matches TMap[K] for the registered key.
            return title(params as TMap[K])
          }
        : () => title,
    subtitle:
      subtitle === undefined
        ? undefined
        : typeof subtitle === 'function'
          ? (params) => {
              // Why: runtime tab.type dispatch guarantees params matches TMap[K] for the registered key.
              return subtitle(params as TMap[K])
            }
          : () => subtitle,
    icon:
      typeof icon === 'function'
        ? (params, state) => {
            // Why: runtime tab.type dispatch guarantees params matches TMap[K] for the registered key.
            return icon(params as TMap[K], state)
          }
        : icon,
    dedupeKey:
      dedupeKey === undefined
        ? undefined
        : (params) => {
            // Why: runtime tab.type dispatch guarantees params matches TMap[K] for the registered key.
            return dedupeKey(params as TMap[K])
          },
    closable: definition.closable,
    renameable: definition.renameable,
    keepAlive: definition.keepAlive,
    loadingOverlay: definition.loadingOverlay,
    onBeforeClose:
      onBeforeClose === undefined
        ? undefined
        : (tab) => {
            // Why: runtime tab.type dispatch guarantees TabInstance params match TMap[K].
            return onBeforeClose(tab as TabInstance<TMap[K]>)
          },
    getMenuItems:
      getMenuItems === undefined
        ? undefined
        : (tab, actions) => {
            return getMenuItems(
              // Why: runtime tab.type dispatch guarantees TabInstance params match TMap[K].
              tab as TabInstance<TMap[K]>,
              // Why: TabInstanceActions delegates directly to the owning typed controller for this tab.
              actions as TabInstanceActions<TMap[K]>
            )
          },
    renderHoverPreview:
      renderHoverPreview === undefined
        ? undefined
        : (tab) => {
            // Why: runtime tab.type dispatch guarantees TabInstance params match TMap[K].
            return renderHoverPreview(tab as TabInstance<TMap[K]>)
          },
    render: (ctx) => {
      return definition.render({
        // Why: runtime tab.type dispatch guarantees TabInstance params match TMap[K].
        tab: ctx.tab as TabInstance<TMap[K]>,
        active: ctx.active,
        visible: ctx.visible,
        // Why: TabInstanceActions delegates directly to the owning typed controller for this tab.
        actions: ctx.actions as TabInstanceActions<TMap[K]>,
        // Why: the owning controller was constructed with this TabRegistry<TMap>.
        controller: ctx.controller as unknown as TabController<TMap>
      })
    }
  }
}

export function createTabRegistry<
  TMap extends object = Record<string, unknown>
>(): TabRegistry<TMap> {
  return buildTabRegistry<TMap>(new Map())
}

function buildTabRegistry<TMap extends object>(
  entries: ReadonlyMap<string, ErasedTabTypeDefinition>
): TabRegistry<TMap> {
  const registry: TabRegistry<TMap> = {
    register<K extends keyof TMap & string>(
      type: K,
      definition: TabTypeDefinition<TMap, K>
    ): TabRegistry<TMap> {
      const nextEntries = new Map(entries)
      nextEntries.set(type, eraseDefinition(definition))
      return buildTabRegistry<TMap>(nextEntries)
    }
  }

  REGISTRY_STORE.set(registry, entries)
  return registry
}

/** Internal helper for controller/viewport/bar to look up a tab type definition without polluting public types. */
export function getTabRegistryDefinition(
  registry: object | undefined,
  type: string
): ErasedTabTypeDefinition | undefined {
  if (!registry) return undefined
  return REGISTRY_STORE.get(registry)?.get(type)
}
