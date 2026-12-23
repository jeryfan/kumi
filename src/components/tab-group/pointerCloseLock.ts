// Chrome-style tab width lock during consecutive pointer close-button clicks (internal Phase 2 helper).
import { useCallback, useEffect, useRef, useState } from 'react'

export interface PointerCloseLockState {
  readonly lockedWidth: number | null
}

export interface UsePointerCloseLockOptions {
  readonly enabled: boolean
  readonly normalTabCount: number
}

export interface UsePointerCloseLockResult {
  readonly lockedWidth: number | null
  readonly isLocked: boolean
  readonly lockForElement: (tabElement: HTMLElement | null) => void
  readonly releaseLock: () => void
}

/** Pure transition: engages lock at measured pixel width unless already locked at a valid width. */
export function engagePointerCloseLock(
  prev: PointerCloseLockState,
  measuredWidth: number
): PointerCloseLockState {
  if (prev.lockedWidth !== null) {
    return prev
  }
  if (!Number.isFinite(measuredWidth) || measuredWidth <= 0) {
    return prev
  }
  return { lockedWidth: Math.round(measuredWidth * 100) / 100 }
}

/** Pure transition: releases any active width lock. */
export function releasePointerCloseLock(prev: PointerCloseLockState): PointerCloseLockState {
  if (prev.lockedWidth === null) return prev
  return { lockedWidth: null }
}

export function usePointerCloseLock({
  enabled,
  normalTabCount
}: UsePointerCloseLockOptions): UsePointerCloseLockResult {
  const [state, setState] = useState<PointerCloseLockState>({ lockedWidth: null })
  const prevCountRef = useRef<number>(normalTabCount)

  const releaseLock = useCallback(() => {
    setState((prev) => releasePointerCloseLock(prev))
  }, [])

  const lockForElement = useCallback(
    (tabElement: HTMLElement | null) => {
      if (!enabled || !tabElement) return
      const width = tabElement.getBoundingClientRect().width
      setState((prev) => engagePointerCloseLock(prev, width))
    },
    [enabled]
  )

  useEffect(() => {
    const prevCount = prevCountRef.current
    prevCountRef.current = normalTabCount
    // Release lock if disabled, empty, or tabs were added (breaking consecutive-close sequence).
    if (!enabled || normalTabCount <= 0 || normalTabCount > prevCount) {
      setState((prev) => releasePointerCloseLock(prev))
    }
  }, [enabled, normalTabCount])

  useEffect(() => {
    if (!enabled || state.lockedWidth === null || typeof window === 'undefined') return
    const handleResize = () => {
      setState((prev) => releasePointerCloseLock(prev))
    }
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
    }
  }, [enabled, state.lockedWidth])

  return {
    lockedWidth: enabled ? state.lockedWidth : null,
    isLocked: enabled && state.lockedWidth !== null,
    lockForElement,
    releaseLock
  }
}
