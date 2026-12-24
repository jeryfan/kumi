'use client'
// Internal-only React client hooks, visually-hidden style & browser helpers (L1 private — never export publicly).
import { useEffect, useLayoutEffect, type CSSProperties } from 'react'

/**
 * Inline fallback matching `.kumi-sr-only` so visually-hidden assistive text stays hidden even when `unstyled={true}`.
 */
export const VISUALLY_HIDDEN_STYLE: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  borderWidth: 0
}

/**
 * SSR-safe layout effect: uses `useLayoutEffect` in browsers and falls back to `useEffect` on the server.
 */
export const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

/**
 * Copies text via the Clipboard API and resolves `true` ONLY when the write actually succeeds.
 * Returns `false` when the Clipboard API is unavailable or rejects (never fakes success).
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.writeText !== 'function'
  ) {
    return false
  }
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Why: Clipboard write may reject when permission is denied or document is unfocused; callers surface failure honestly via boolean return.
    return false
  }
}

/**
 * Checks whether the user prefers reduced motion so programmatic smooth scrolling can degrade to instant scroll.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
