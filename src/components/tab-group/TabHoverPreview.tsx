// Internal-only portaled tab hover preview tooltip and viewport-clamped positioning helper (never export publicly).
import type { ReactNode } from 'react'
import { PortalAdapter } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import { isElementRtl } from './tabBarUtils.js'
import type { TabGroupOrientation } from './types.js'

export interface HoverPreviewState {
  readonly tabId: string
  readonly top: number
  readonly left: number
}

export interface TabHoverPreviewProps {
  readonly id: string
  readonly position: HoverPreviewState
  readonly content: ReactNode
  readonly unstyled: boolean
}

const PREVIEW_ESTIMATED_WIDTH = 240
const PREVIEW_ESTIMATED_HEIGHT = 120
const PREVIEW_EDGE_MARGIN = 8
const PREVIEW_ANCHOR_GAP = 6

export function computeHoverPreviewPosition(
  tabId: string,
  target: HTMLElement,
  orientation: TabGroupOrientation,
  fallbackDir: 'ltr' | 'rtl'
): HoverPreviewState {
  const rect = target.getBoundingClientRect()
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 720
  const isRtl = isElementRtl(target, fallbackDir)
  const rawLeft =
    orientation === 'vertical'
      ? isRtl
        ? rect.left - PREVIEW_ESTIMATED_WIDTH - PREVIEW_ANCHOR_GAP
        : rect.right + PREVIEW_ANCHOR_GAP
      : isRtl
        ? rect.right - PREVIEW_ESTIMATED_WIDTH
        : rect.left
  const rawTop = orientation === 'vertical' ? rect.top : rect.bottom + PREVIEW_ANCHOR_GAP

  return {
    tabId,
    top: Math.max(
      PREVIEW_EDGE_MARGIN,
      Math.min(
        rawTop,
        Math.max(PREVIEW_EDGE_MARGIN, viewportH - PREVIEW_ESTIMATED_HEIGHT - PREVIEW_EDGE_MARGIN)
      )
    ),
    left: Math.max(
      PREVIEW_EDGE_MARGIN,
      Math.min(
        rawLeft,
        Math.max(PREVIEW_EDGE_MARGIN, viewportW - PREVIEW_ESTIMATED_WIDTH - PREVIEW_EDGE_MARGIN)
      )
    )
  }
}

export function TabHoverPreview({
  id,
  position,
  content,
  unstyled
}: TabHoverPreviewProps): ReactNode {
  return (
    <PortalAdapter
      unstyled={unstyled}
      className={cx(!unstyled && 'kumi-tab-hover-preview-portal') || undefined}
    >
      <div
        id={id}
        role="tooltip"
        data-slot="hover-preview"
        style={{
          position: 'fixed',
          top: `${position.top}px`,
          left: `${position.left}px`,
          zIndex: 'var(--kumi-z-tooltip)'
        }}
        className={cx(!unstyled && 'kumi-tab-hover-preview') || undefined}
      >
        {content}
      </div>
    </PortalAdapter>
  )
}
