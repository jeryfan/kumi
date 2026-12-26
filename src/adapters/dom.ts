'use client'
// Internal-only L1 browser DOM helpers: blocking popup detection and effective writing direction resolution (private).

const BLOCKING_POPUP_SELECTOR =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]'
const VISIBLE_BLOCKING_POPUP_SELECTOR =
  '[role="menu"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"]), ' +
  '[role="dialog"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"]), ' +
  '[role="alertdialog"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"]), ' +
  '[role="listbox"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"])'

/**
 * Returns `true` when any visible blocking popup (`menu`, `dialog`, `alertdialog`, `listbox`)
 * is currently rendered in the document, allowing Escape handlers to defer to the active popup.
 */
export function hasVisibleBlockingPopup(): boolean {
  if (typeof document === 'undefined') return false
  const hasLayout =
    typeof document.documentElement?.getClientRects === 'function' &&
    document.documentElement.getClientRects().length > 0
  const active = document.activeElement
  let checkedActivePopup: Element | null = null
  if (active instanceof Element) {
    checkedActivePopup = active.closest(BLOCKING_POPUP_SELECTOR)
    if (checkedActivePopup && isPopupVisible(checkedActivePopup, hasLayout)) {
      return true
    }
  }
  const popups = document.querySelectorAll(VISIBLE_BLOCKING_POPUP_SELECTOR)
  for (const popup of popups) {
    if (popup === checkedActivePopup) continue
    if (isPopupVisible(popup, hasLayout)) {
      return true
    }
  }
  return false
}

/**
 * Resolves the effective text direction (`'ltr' | 'rtl'`) for a DOM element, checking computed CSS
 * direction first, then nearest `[dir]` ancestor, and falling back to `fallbackDir`.
 */
export function resolveEffectiveDirection(
  el: Element | null,
  fallbackDir: 'ltr' | 'rtl' = 'ltr'
): 'ltr' | 'rtl' {
  if (el) {
    if (typeof getComputedStyle === 'function') {
      const computed = getComputedStyle(el).direction
      if (computed === 'rtl') return 'rtl'
      if (computed === 'ltr') return 'ltr'
    }
    const closestDir = el.closest('[dir]')?.getAttribute('dir')?.toLowerCase()
    if (closestDir === 'rtl') return 'rtl'
    if (closestDir === 'ltr') return 'ltr'
  }
  return fallbackDir
}

function isPopupVisible(el: Element, hasLayout: boolean): boolean {
  if (!el.isConnected) return false
  if (
    el.hasAttribute('hidden') ||
    el.hasAttribute('data-closed') ||
    el.hasAttribute('inert') ||
    el.getAttribute('aria-hidden') === 'true'
  ) {
    return false
  }
  if (
    el instanceof HTMLElement &&
    (el.style.display === 'none' || el.style.visibility === 'hidden')
  ) {
    return false
  }
  if (el.closest('[hidden], [inert], [data-closed], [aria-hidden="true"]')) {
    return false
  }
  if (hasLayout && typeof el.getClientRects === 'function' && el.getClientRects().length === 0) {
    return false
  }
  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false
    }
  }
  return true
}
