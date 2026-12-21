// Strongly-typed optional panel content registry factory (createPanelRegistry) with internal erased bridge.
import type { ReactNode } from 'react'
import type {
  PanelController,
  PanelInstance,
  PanelItemActions,
  PanelLeafNode,
  PanelRegistry,
  PanelTypeDefinition
} from './types.js'

export interface InternalPanelTypeDefinition {
  readonly title: string | ((params: unknown) => string)
  readonly icon?: ReactNode | ((params: unknown) => ReactNode)
  readonly closable?: boolean
  readonly loadingOverlay?: boolean
  readonly render: (ctx: {
    readonly panel: PanelLeafNode
    readonly item: PanelInstance<unknown>
    readonly active: boolean
    readonly maximized: boolean
    readonly actions: PanelItemActions<unknown>
    readonly controller: PanelController<Record<string, unknown>>
  }) => ReactNode
}

const REGISTRY_ENTRIES = new WeakMap<object, ReadonlyMap<string, InternalPanelTypeDefinition>>()

export function getInternalRegistryMap(
  registry: object | undefined
): ReadonlyMap<string, InternalPanelTypeDefinition> | undefined {
  if (!registry) return undefined
  return REGISTRY_ENTRIES.get(registry)
}

export function createPanelRegistry<
  TMap extends object = Record<string, unknown>
>(): PanelRegistry<TMap> {
  return buildRegistry<TMap>(new Map())
}

function buildRegistry<TMap extends object>(
  entries: ReadonlyMap<string, InternalPanelTypeDefinition>
): PanelRegistry<TMap> {
  const registry: PanelRegistry<TMap> = {
    register<K extends keyof TMap & string>(
      type: K,
      definition: PanelTypeDefinition<TMap, K>
    ): PanelRegistry<TMap> {
      const nextEntries = new Map(entries)
      const titleDef = definition.title
      const iconDef = definition.icon
      const erased: InternalPanelTypeDefinition = {
        title:
          typeof titleDef === 'function'
            ? (params: unknown) => {
                // Why: Registry entries are keyed by literal `K` and only invoked with params created for type `K`.
                return titleDef(params as TMap[K])
              }
            : titleDef,
        icon:
          typeof iconDef === 'function'
            ? (params: unknown) => {
                // Why: Registry entries are keyed by literal `K` and only invoked with params created for type `K`.
                return iconDef(params as TMap[K])
              }
            : iconDef,
        closable: definition.closable,
        loadingOverlay: definition.loadingOverlay,
        render: (ctx) => {
          // Why: `item.type` matched `K` at lookup time, so `item.params` and `controller` correspond to `TMap[K]` and `TMap`.
          const typedItem = ctx.item as PanelInstance<TMap[K]>
          // Why: `actions.updateParams` accepts an updater for `TMap[K]` and forwards it to the erased controller store.
          const typedActions: PanelItemActions<TMap[K]> = {
            close: ctx.actions.close,
            setStatus: ctx.actions.setStatus,
            updateParams: (updater) => {
              ctx.actions.updateParams((prev) => {
                // Why: Stored params for item of type `K` match `TMap[K]`.
                return updater(prev as TMap[K])
              })
            }
          }
          // Why: Controller owns this registry and therefore carries the matching `TMap` open/split contract.
          const typedController = ctx.controller as unknown as PanelController<TMap>
          return definition.render({
            panel: ctx.panel,
            item: typedItem,
            active: ctx.active,
            maximized: ctx.maximized,
            actions: typedActions,
            controller: typedController
          })
        }
      }
      nextEntries.set(type, erased)
      return buildRegistry<TMap>(nextEntries)
    }
  }

  REGISTRY_ENTRIES.set(registry, entries)
  return registry
}
