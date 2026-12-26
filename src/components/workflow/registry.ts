// Typed chainable node registry for @jeryfan/kumi/workflow (L2 editors domain).
import type { WorkflowNodeTypeDefinition, WorkflowRegistry } from './types.js'

export function createWorkflowRegistry<
  TMap extends object = Record<string, never>
>(): WorkflowRegistry<TMap> {
  const entries = new Map<string, WorkflowNodeTypeDefinition>()

  const registry: WorkflowRegistry<TMap> = {
    register<K extends string, TData = unknown>(
      definition: WorkflowNodeTypeDefinition<TData, K>
    ): WorkflowRegistry<TMap & Record<K, TData>> {
      // Why: Internal Map stores type-erased definitions while preserving fluent public generic accumulation.
      entries.set(definition.type, definition as unknown as WorkflowNodeTypeDefinition)
      // Why: Returning the same registry instance typed with the expanded map matches Kumi's chainable registry pattern.
      return registry as unknown as WorkflowRegistry<TMap & Record<K, TData>>
    },

    get(type: string): WorkflowNodeTypeDefinition | undefined {
      return entries.get(type)
    },

    list(): readonly WorkflowNodeTypeDefinition[] {
      return Array.from(entries.values())
    },

    has(type: string): boolean {
      return entries.has(type)
    }
  }

  return registry
}
