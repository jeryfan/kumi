// Typed chainable node registry for @jeryfan/kumi/canvas (L2 editors domain).
import type { CanvasNodeTypeDefinition, CanvasRegistry } from './types.js'

export function createCanvasRegistry<
  TMap extends object = Record<string, never>
>(): CanvasRegistry<TMap> {
  const entries = new Map<string, CanvasNodeTypeDefinition>()

  const registry: CanvasRegistry<TMap> = {
    register<K extends string, TData = unknown>(
      definition: CanvasNodeTypeDefinition<TData, K>
    ): CanvasRegistry<TMap & Record<K, TData>> {
      // Why: Internal Map stores type-erased definitions while preserving fluent public generic accumulation.
      entries.set(definition.type, definition as unknown as CanvasNodeTypeDefinition)
      // Why: Returning the same registry instance typed with the expanded map matches Kumi's chainable registry pattern.
      return registry as unknown as CanvasRegistry<TMap & Record<K, TData>>
    },

    get(type: string): CanvasNodeTypeDefinition | undefined {
      return entries.get(type)
    },

    list(): readonly CanvasNodeTypeDefinition[] {
      return Array.from(entries.values())
    },

    has(type: string): boolean {
      return entries.has(type)
    }
  }

  return registry
}
