// Pure, server-safe class-name, numeric clamping, DOM ID sanitization, ref-merging, and node-presence helpers (internal L0, never exported publicly).

export type RefCallbackLike<T> = {
  bivarianceHack(instance: T | null): void | (() => unknown)
}['bivarianceHack']

export interface RefObjectLike<T> {
  current: T | null
}

export type MergeableRef<T> = RefCallbackLike<T> | RefObjectLike<T> | null | undefined

/**
 * Sanitizes React 19 `useId()` output (e.g. `«r0»`, `:r1:`) into a CSS-selector & SVG `url(#...)` safe `[a-zA-Z0-9_-]` ID.
 */
export function sanitizeDomId(prefix: string, rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+|-+$/g, '')
  return `${prefix}-${cleaned || 'id'}`
}

export function cx(...classes: ReadonlyArray<string | false | null | undefined>): string {
  const result: string[] = []
  for (const item of classes) {
    if (typeof item === 'string' && item.length > 0) {
      result.push(item)
    }
  }
  return result.join(' ')
}

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min
  if (value < min) return min
  if (value > max) return max
  return value
}

export function hasRenderableNode(node: unknown): boolean {
  return node !== undefined && node !== null && typeof node !== 'boolean'
}

export function mergeRefs<T>(
  ...refs: ReadonlyArray<MergeableRef<T>>
): (instance: T | null) => void | (() => void) {
  return (instance: T | null) => {
    if (instance === null) {
      for (const ref of refs) {
        if (typeof ref === 'function') {
          ref(null)
        } else if (ref && 'current' in ref) {
          ref.current = null
        }
      }
      return undefined
    }

    const cleanups: Array<() => void> = []
    for (const ref of refs) {
      if (typeof ref === 'function') {
        const result = ref(instance)
        if (typeof result === 'function') {
          cleanups.push(() => {
            result()
          })
        } else {
          cleanups.push(() => {
            ref(null)
          })
        }
      } else if (ref && 'current' in ref) {
        ref.current = instance
        cleanups.push(() => {
          ref.current = null
        })
      }
    }

    if (cleanups.length === 0) {
      return undefined
    }

    let cleaned = false
    return () => {
      if (cleaned) return
      cleaned = true
      for (const cleanup of cleanups) {
        cleanup()
      }
    }
  }
}
