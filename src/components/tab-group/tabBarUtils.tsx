// Internal-only TabBar DOM/RTL, coarse-pointer, status indicator, overflow metric, and DnD helpers (never export publicly).
import { Loader2 } from 'lucide-react'
import { useSyncExternalStore, type ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import type {
  TabGroupLabels,
  TabGroupOrientation,
  TabItem,
  TabRenderState,
  TabStatus
} from './types.js'

export interface OverflowState {
  readonly isOverflowing: boolean
  readonly canScrollStart: boolean
  readonly canScrollEnd: boolean
}

export const INITIAL_OVERFLOW: OverflowState = {
  isOverflowing: false,
  canScrollStart: false,
  canScrollEnd: false
}

export function isElementRtl(el: HTMLElement | null, fallbackDir: 'ltr' | 'rtl'): boolean {
  if (el && typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(el).direction
    if (computed === 'rtl') return true
    if (computed === 'ltr') return false
  }
  return fallbackDir === 'rtl'
}

export function useIsCoarsePointer(): boolean {
  return useSyncExternalStore(
    subscribeCoarsePointer,
    getClientCoarsePointer,
    getServerCoarsePointer
  )
}

export function renderDefaultStatusIndicator(
  status: TabStatus,
  labels: TabGroupLabels,
  unstyled: boolean,
  slotClassName: string | undefined
): ReactNode {
  if (status === 'idle') return null
  const label = getStatusAriaLabel(status, labels)
  return (
    <span
      role={label ? 'img' : undefined}
      data-slot="tabStatus"
      data-status={status}
      aria-label={label}
      className={cx(!unstyled && 'kumi-tab-status', slotClassName) || undefined}
    >
      {status === 'loading' ? (
        <Loader2
          size={14}
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-tab-spinner') || undefined}
        />
      ) : (
        <span
          aria-hidden="true"
          className={
            cx(
              !unstyled && 'kumi-tab-status-dot',
              !unstyled && status === 'running' && 'kumi-tab-status-dot-running',
              !unstyled && status === 'error' && 'kumi-tab-status-dot-error'
            ) || undefined
          }
        />
      )}
    </span>
  )
}

export function resolveTabIcon(
  icon: TabItem<unknown>['icon'],
  state: TabRenderState
): ReactNode | undefined {
  if (icon === undefined) return undefined
  if (typeof icon === 'function') return icon(state)
  return icon
}

export function computeOverflowState(
  element: HTMLDivElement | null,
  orientation: TabGroupOrientation
): OverflowState {
  if (!element) return INITIAL_OVERFLOW
  const scrollSize = orientation === 'vertical' ? element.scrollHeight : element.scrollWidth
  const clientSize = orientation === 'vertical' ? element.clientHeight : element.clientWidth
  const rawScrollPos = orientation === 'vertical' ? element.scrollTop : element.scrollLeft
  const scrollPos = Math.abs(rawScrollPos)
  const isOverflowing = scrollSize > clientSize + 1
  if (!isOverflowing) return INITIAL_OVERFLOW
  return {
    isOverflowing: true,
    canScrollStart: scrollPos > 1,
    canScrollEnd: scrollPos + clientSize < scrollSize - 1
  }
}

export function sanitizeDndAttributes(
  attributes: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!attributes) return {}
  const cleaned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(attributes)) {
    // Keep WAI-ARIA tab semantics and roving tabIndex owned by TabBar.
    if (key === 'role' || key === 'tabIndex' || key === 'aria-disabled') {
      continue
    }
    cleaned[key] = value
  }
  return cleaned
}

export function invokeOptionalListener(
  listeners: Record<string, unknown> | undefined,
  eventName: string,
  event: unknown
): void {
  const fn = listeners?.[eventName]
  if (typeof fn === 'function') {
    fn(event)
  }
}

export function filterTabsByQuery(
  tabs: readonly TabItem<unknown>[],
  query: string
): readonly TabItem<unknown>[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return tabs
  return tabs.filter((tab) => {
    if (tab.title.toLowerCase().includes(trimmed)) return true
    if (tab.subtitle && tab.subtitle.toLowerCase().includes(trimmed)) return true
    return false
  })
}

const getServerCoarsePointer = (): boolean => false

function getClientCoarsePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(pointer: coarse)').matches
}

function subscribeCoarsePointer(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const media = window.matchMedia('(pointer: coarse)')
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', callback)
    return () => {
      media.removeEventListener('change', callback)
    }
  }
  return () => {}
}

function getStatusAriaLabel(status: TabStatus, labels: TabGroupLabels): string | undefined {
  if (status === 'loading') return labels.loading
  if (status === 'running') return labels.running
  if (status === 'error') return labels.error
  return undefined
}
