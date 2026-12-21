// Pure explicit-unit (%/px) constraint math, drag clamping, magnetic snap-to-collapse, and narrow-container shrink (internal).
import { clamp } from '../../utils/index.js'
import type { PanelConstraints, PanelSize } from './types.js'

export interface ParsedPanelSize {
  readonly value: number
  readonly unit: '%' | 'px'
}

export interface ResolvedPanelConstraints {
  readonly minPercent: number
  readonly maxPercent: number
  readonly defaultPercent: number | null
  readonly collapsible: boolean
  readonly collapsedPercent: number
  readonly collapseThresholdPercent: number
}

export interface PairResizeResult {
  readonly sizes: readonly number[]
  readonly collapsed: readonly boolean[]
}

const PANEL_SIZE_RE = /^(\d+(?:\.\d+)?)(%|px)$/
const FALLBACK_CONTAINER_PX = 1000
const SIZE_PRECISION = 10000

export function tryParsePanelSize(raw: unknown): ParsedPanelSize | null {
  if (typeof raw !== 'string') return null
  const match = PANEL_SIZE_RE.exec(raw.trim())
  if (!match) return null
  const value = Number(match[1])
  const unit = match[2]
  if (!Number.isFinite(value) || value < 0) return null
  if (unit !== '%' && unit !== 'px') return null
  return { value, unit }
}

export function parsePanelSize(size: PanelSize): ParsedPanelSize {
  const parsed = tryParsePanelSize(size)
  if (!parsed) {
    throw new RangeError(`Invalid PanelSize "${String(size)}": expected non-negative % or px`)
  }
  return parsed
}

export function panelSizeToPercent(
  size: PanelSize | undefined,
  containerPx: number,
  fallbackPercent: number
): number {
  if (size === undefined) return fallbackPercent
  const parsed = parsePanelSize(size)
  if (parsed.unit === '%') {
    return clamp(parsed.value, 0, 100)
  }
  const basisPx = containerPx > 0 ? containerPx : FALLBACK_CONTAINER_PX
  return clamp((parsed.value / basisPx) * 100, 0, 100)
}

export function normalizeSizes(sizes: readonly number[]): number[] {
  const count = sizes.length
  if (count === 0) return []
  if (count === 1) return [100]

  const cleaned = sizes.map((v) => (Number.isFinite(v) && v > 0 ? v : 0))
  const total = cleaned.reduce((acc, v) => acc + v, 0)
  if (total <= 0) {
    const equal = roundSize(100 / count)
    const result = Array.from({ length: count }, () => equal)
    const partial = equal * (count - 1)
    result[count - 1] = roundSize(100 - partial)
    return result
  }

  const scaled = cleaned.map((v) => roundSize((v / total) * 100))
  const sumExceptLast = scaled.slice(0, -1).reduce((acc, v) => acc + v, 0)
  const remainder = roundSize(100 - sumExceptLast)
  if (remainder >= 0) {
    scaled[count - 1] = remainder
    return scaled
  }

  // Distribute tiny rounding overshoot from the largest entry so total is strictly 100.
  let maxIndex = 0
  for (let i = 1; i < count; i += 1) {
    if ((scaled[i] ?? 0) > (scaled[maxIndex] ?? 0)) {
      maxIndex = i
    }
  }
  const fullSum = scaled.reduce((acc, v) => acc + v, 0)
  scaled[maxIndex] = Math.max(0, roundSize((scaled[maxIndex] ?? 0) + (100 - fullSum)))
  return scaled
}

function panelSizeToRawPercent(
  size: PanelSize | undefined,
  containerPx: number,
  fallbackPercent: number
): number {
  if (size === undefined) return fallbackPercent
  const parsed = parsePanelSize(size)
  if (parsed.unit === '%') {
    return Math.max(0, parsed.value)
  }
  const basisPx = containerPx > 0 ? containerPx : FALLBACK_CONTAINER_PX
  return Math.max(0, (parsed.value / basisPx) * 100)
}

export function resolvePanelConstraints(
  constraints: PanelConstraints | undefined,
  containerPx: number
): ResolvedPanelConstraints {
  const minPercent =
    constraints?.minSize !== undefined
      ? panelSizeToRawPercent(constraints.minSize, containerPx, 0)
      : 0
  const rawMax =
    constraints?.maxSize !== undefined
      ? panelSizeToPercent(constraints.maxSize, containerPx, 100)
      : 100
  const maxPercent = Math.max(minPercent, rawMax)
  const defaultPercent =
    constraints?.defaultSize !== undefined
      ? panelSizeToPercent(constraints.defaultSize, containerPx, 0)
      : null
  const collapsible = Boolean(constraints?.collapsible)
  const collapsedPercent =
    constraints?.collapsedSize !== undefined
      ? panelSizeToPercent(constraints.collapsedSize, containerPx, 0)
      : 0
  const collapseThresholdPercent =
    constraints?.collapseThreshold !== undefined
      ? panelSizeToPercent(constraints.collapseThreshold, containerPx, collapsedPercent)
      : minPercent > collapsedPercent
        ? collapsedPercent + (minPercent - collapsedPercent) / 2
        : Math.max(collapsedPercent, 5)

  return {
    minPercent,
    maxPercent,
    defaultPercent,
    collapsible,
    collapsedPercent,
    collapseThresholdPercent
  }
}

export function resolveEffectiveBounds(
  constraintsList: readonly (PanelConstraints | undefined)[],
  collapsedList: readonly boolean[],
  containerPx: number
): readonly {
  readonly min: number
  readonly max: number
  readonly resolved: ResolvedPanelConstraints
}[] {
  const resolvedList = constraintsList.map((c) => resolvePanelConstraints(c, containerPx))
  const rawMins = resolvedList.map((r, i) => (collapsedList[i] ? r.collapsedPercent : r.minPercent))
  const rawMaxs = resolvedList.map((r, i) => (collapsedList[i] ? r.collapsedPercent : r.maxPercent))

  const minSum = rawMins.reduce((acc, v) => acc + v, 0)
  const effectiveMins = [...rawMins]
  const effectiveMaxs = [...rawMaxs]

  // Gracefully shrink minimum bounds proportionally when container is narrower than sum of minSizes.
  if (minSum > 100) {
    let collapsedSum = 0
    let nonCollapsedMinSum = 0
    for (let i = 0; i < effectiveMins.length; i += 1) {
      if (collapsedList[i]) {
        collapsedSum += effectiveMins[i] ?? 0
      } else {
        nonCollapsedMinSum += effectiveMins[i] ?? 0
      }
    }

    if (collapsedSum < 100 && nonCollapsedMinSum > 0) {
      const scale = (100 - collapsedSum) / nonCollapsedMinSum
      for (let i = 0; i < effectiveMins.length; i += 1) {
        if (!collapsedList[i]) {
          effectiveMins[i] = (effectiveMins[i] ?? 0) * scale
        }
      }
    } else {
      const scale = 100 / minSum
      for (let i = 0; i < effectiveMins.length; i += 1) {
        effectiveMins[i] = (effectiveMins[i] ?? 0) * scale
      }
    }

    for (let i = 0; i < effectiveMaxs.length; i += 1) {
      effectiveMaxs[i] = Math.max(effectiveMaxs[i] ?? 0, effectiveMins[i] ?? 0)
    }
  }

  const maxSum = effectiveMaxs.reduce((acc, v) => acc + v, 0)
  if (maxSum < 100) {
    const expandableIndices: number[] = []
    for (let i = 0; i < effectiveMaxs.length; i += 1) {
      if (!collapsedList[i]) expandableIndices.push(i)
    }
    const targetIndices =
      expandableIndices.length > 0
        ? expandableIndices
        : Array.from({ length: effectiveMaxs.length }, (_, i) => i)
    const deficit = 100 - maxSum
    const share = deficit / targetIndices.length
    for (const idx of targetIndices) {
      effectiveMaxs[idx] = (effectiveMaxs[idx] ?? 0) + share
    }
  }

  return resolvedList.map((resolved, i) => ({
    min: effectiveMins[i] ?? 0,
    max: Math.max(effectiveMins[i] ?? 0, effectiveMaxs[i] ?? 100),
    resolved
  }))
}

export function enforceBranchConstraints(
  sizes: readonly number[],
  constraintsList: readonly (PanelConstraints | undefined)[],
  collapsedList: readonly boolean[],
  containerPx: number
): number[] {
  const count = sizes.length
  if (count === 0) return []
  if (count === 1) return [100]

  const bounds = resolveEffectiveBounds(constraintsList, collapsedList, containerPx)
  const working = sizes.map((size, i) => {
    const bound = bounds[i]
    if (!bound) return Math.max(0, size)
    if (collapsedList[i]) return bound.min
    return clamp(size, bound.min, bound.max)
  })

  // Water-filling redistribution so every panel stays within [min, max] while summing to 100.
  for (let iter = 0; iter < 12; iter += 1) {
    const sum = working.reduce((acc, v) => acc + v, 0)
    const diff = 100 - sum
    if (Math.abs(diff) < 1e-4) break

    const adjustable: number[] = []
    for (let i = 0; i < count; i += 1) {
      const bound = bounds[i]
      if (!bound || collapsedList[i]) continue
      const current = working[i] ?? 0
      if (diff > 0 && current < bound.max - 1e-6) {
        adjustable.push(i)
      } else if (diff < 0 && current > bound.min + 1e-6) {
        adjustable.push(i)
      }
    }

    if (adjustable.length === 0) break
    const deltaPerItem = diff / adjustable.length
    for (const idx of adjustable) {
      const bound = bounds[idx]
      if (!bound) continue
      working[idx] = clamp((working[idx] ?? 0) + deltaPerItem, bound.min, bound.max)
    }
  }

  return normalizeSizes(working)
}

export function computeInitialSizes(
  constraintsList: readonly (PanelConstraints | undefined)[],
  collapsedList: readonly boolean[],
  containerPx: number
): number[] {
  const count = constraintsList.length
  if (count === 0) return []
  if (count === 1) return [100]

  const resolvedList = constraintsList.map((c) => resolvePanelConstraints(c, containerPx))
  const draft: Array<number | null> = resolvedList.map((r, i) => {
    if (collapsedList[i]) return r.collapsedPercent
    if (r.defaultPercent !== null) return r.defaultPercent
    return null
  })

  let assignedSum = 0
  let unassignedCount = 0
  for (const val of draft) {
    if (val === null) {
      unassignedCount += 1
    } else {
      assignedSum += val
    }
  }

  const remaining = Math.max(0, 100 - assignedSum)
  const fallbackShare = unassignedCount > 0 ? remaining / unassignedCount : 0
  const rawSizes = draft.map((val) => (val === null ? fallbackShare : val))

  return enforceBranchConstraints(rawSizes, constraintsList, collapsedList, containerPx)
}

export function computePairResize(
  sizes: readonly number[],
  handleIndex: number,
  deltaPercent: number,
  constraintsList: readonly (PanelConstraints | undefined)[],
  collapsedList: readonly boolean[],
  containerPx: number
): PairResizeResult {
  const leftIdx = handleIndex
  const rightIdx = handleIndex + 1
  if (leftIdx < 0 || rightIdx >= sizes.length) {
    return { sizes: [...sizes], collapsed: [...collapsedList] }
  }

  const nextSizes = [...sizes]
  const nextCollapsed = [...collapsedList]
  const leftSize = sizes[leftIdx] ?? 0
  const rightSize = sizes[rightIdx] ?? 0
  const pairTotal = leftSize + rightSize

  const leftResolved = resolvePanelConstraints(constraintsList[leftIdx], containerPx)
  const rightResolved = resolvePanelConstraints(constraintsList[rightIdx], containerPx)

  let rawLeft = leftSize + deltaPercent
  let rawRight = rightSize - deltaPercent

  // Evaluate magnetic collapse/expand transitions on the left panel.
  if (leftResolved.collapsible) {
    if (!collapsedList[leftIdx] && rawLeft < leftResolved.collapseThresholdPercent) {
      nextCollapsed[leftIdx] = true
    } else if (collapsedList[leftIdx] && rawLeft >= leftResolved.collapseThresholdPercent) {
      nextCollapsed[leftIdx] = false
      rawLeft = Math.max(rawLeft, leftResolved.minPercent)
      rawRight = pairTotal - rawLeft
    }
  }

  // Evaluate magnetic collapse/expand transitions on the right panel.
  if (rightResolved.collapsible) {
    if (!collapsedList[rightIdx] && rawRight < rightResolved.collapseThresholdPercent) {
      nextCollapsed[rightIdx] = true
    } else if (collapsedList[rightIdx] && rawRight >= rightResolved.collapseThresholdPercent) {
      nextCollapsed[rightIdx] = false
      rawRight = Math.max(rawRight, rightResolved.minPercent)
      rawLeft = pairTotal - rawRight
    }
  }

  const bounds = resolveEffectiveBounds(constraintsList, nextCollapsed, containerPx)
  const leftBound = bounds[leftIdx]
  const rightBound = bounds[rightIdx]

  if (!leftBound || !rightBound) {
    return { sizes: normalizeSizes(nextSizes), collapsed: nextCollapsed }
  }

  if (nextCollapsed[leftIdx] && !nextCollapsed[rightIdx]) {
    const snappedLeft = Math.min(leftBound.min, pairTotal)
    nextSizes[leftIdx] = snappedLeft
    nextSizes[rightIdx] = Math.max(0, pairTotal - snappedLeft)
  } else if (nextCollapsed[rightIdx] && !nextCollapsed[leftIdx]) {
    const snappedRight = Math.min(rightBound.min, pairTotal)
    nextSizes[rightIdx] = snappedRight
    nextSizes[leftIdx] = Math.max(0, pairTotal - snappedRight)
  } else if (nextCollapsed[leftIdx] && nextCollapsed[rightIdx]) {
    nextSizes[leftIdx] = leftBound.min
    nextSizes[rightIdx] = Math.max(0, pairTotal - leftBound.min)
  } else {
    const minLeft = Math.max(leftBound.min, pairTotal - rightBound.max)
    const maxLeft = Math.min(leftBound.max, pairTotal - rightBound.min)
    const clampedLeft =
      minLeft <= maxLeft ? clamp(rawLeft, minLeft, maxLeft) : clamp(rawLeft, 0, pairTotal)
    nextSizes[leftIdx] = clampedLeft
    nextSizes[rightIdx] = Math.max(0, pairTotal - clampedLeft)
  }

  return {
    sizes: normalizeSizes(nextSizes),
    collapsed: nextCollapsed
  }
}

export function computeCollapseToggle(
  sizes: readonly number[],
  panelIndex: number,
  targetCollapsed: boolean,
  savedExpandSize: number | undefined,
  constraintsList: readonly (PanelConstraints | undefined)[],
  collapsedList: readonly boolean[],
  containerPx: number
): PairResizeResult {
  if (panelIndex < 0 || panelIndex >= sizes.length) {
    return { sizes: [...sizes], collapsed: [...collapsedList] }
  }
  if (sizes.length === 1) {
    const nextCollapsed = [...collapsedList]
    nextCollapsed[0] = targetCollapsed
    return { sizes: [100], collapsed: nextCollapsed }
  }

  const nextSizes = [...sizes]
  const nextCollapsed = [...collapsedList]
  const resolved = resolvePanelConstraints(constraintsList[panelIndex], containerPx)
  const currentSize = sizes[panelIndex] ?? 0
  nextCollapsed[panelIndex] = targetCollapsed

  const desiredSize = targetCollapsed
    ? resolved.collapsedPercent
    : Math.max(resolved.minPercent, savedExpandSize ?? resolved.defaultPercent ?? 20)

  const delta = desiredSize - currentSize
  nextSizes[panelIndex] = desiredSize

  // Prefer transferring size to/from the immediate neighbor first, then remaining open siblings.
  const donorOrder: number[] = []
  if (panelIndex + 1 < sizes.length && !nextCollapsed[panelIndex + 1]) {
    donorOrder.push(panelIndex + 1)
  }
  if (panelIndex - 1 >= 0 && !nextCollapsed[panelIndex - 1]) {
    donorOrder.push(panelIndex - 1)
  }
  for (let i = 0; i < sizes.length; i += 1) {
    if (i !== panelIndex && !nextCollapsed[i] && !donorOrder.includes(i)) {
      donorOrder.push(i)
    }
  }

  const bounds = resolveEffectiveBounds(constraintsList, nextCollapsed, containerPx)
  let remainingToAbsorb = -delta
  for (const idx of donorOrder) {
    if (Math.abs(remainingToAbsorb) < 1e-4) break
    const bound = bounds[idx]
    if (!bound) continue
    const prev = nextSizes[idx] ?? 0
    const next = clamp(prev + remainingToAbsorb, bound.min, bound.max)
    nextSizes[idx] = next
    remainingToAbsorb -= next - prev
  }

  return {
    sizes: enforceBranchConstraints(nextSizes, constraintsList, nextCollapsed, containerPx),
    collapsed: nextCollapsed
  }
}

function roundSize(value: number): number {
  return Math.round(value * SIZE_PRECISION) / SIZE_PRECISION
}
