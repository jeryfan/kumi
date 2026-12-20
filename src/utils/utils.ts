// Pure, server-safe class-name and numeric clamping helpers (internal L0, never exported publicly).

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
