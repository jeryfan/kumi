// Internal pure helper computing proportional collapsed left-edge rail ticks (zero DOM/React).
export interface CollapsedRailTick {
  readonly index: number
  readonly active: boolean
}

const DEFAULT_MAX_TICKS = 36
const FALLBACK_TICK_COUNT = 5

/**
 * Maps a 1-based `(totalItems, currentItem)` pair into at most `maxTicks` proportional horizontal ticks
 * for the collapsed left-edge viewer rail trigger.
 */
export function buildCollapsedRailTicks(
  totalItems: number,
  currentItem: number,
  maxTicks: number = DEFAULT_MAX_TICKS
): readonly CollapsedRailTick[] {
  const safeMax = Math.max(1, Math.trunc(maxTicks))
  if (!Number.isFinite(totalItems) || totalItems <= 0) {
    return Array.from({ length: Math.min(FALLBACK_TICK_COUNT, safeMax) }, (_, index) => ({
      index,
      active: index === 0
    }))
  }

  const safeTotal = Math.max(1, Math.trunc(totalItems))
  const tickCount = Math.min(safeTotal, safeMax)
  const clampedCurrent = Math.min(safeTotal, Math.max(1, Math.trunc(currentItem || 1)))
  const activeTickIndex =
    safeTotal <= 1 || tickCount <= 1
      ? 0
      : Math.min(
          tickCount - 1,
          Math.max(0, Math.round(((clampedCurrent - 1) / (safeTotal - 1)) * (tickCount - 1)))
        )

  const ticks: CollapsedRailTick[] = []
  for (let index = 0; index < tickCount; index += 1) {
    ticks.push({
      index,
      active: index === activeTickIndex
    })
  }
  return ticks
}
