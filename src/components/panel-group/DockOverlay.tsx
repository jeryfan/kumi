// Scoped 5-zone compass, outer group dock bar, preview rect, and drag ghost rendered via PortalAdapter (internal).
import type { ReactNode } from 'react'
import { PortalAdapter } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import type { PanelDropTarget, PanelDropZone } from './types.js'
import type { ActivePanelDrag } from './usePanelDrag.js'

export interface DockOverlayProps {
  readonly dragState: ActivePanelDrag | null
  readonly externalDropTarget: PanelDropTarget | null
  readonly targetPanelRect: DOMRect | null
  readonly unstyled: boolean
  readonly className?: string
}

const COMPASS_ZONES: readonly PanelDropZone[] = ['top', 'left', 'center', 'right', 'bottom']

export function DockOverlay({
  dragState,
  externalDropTarget,
  targetPanelRect,
  unstyled,
  className
}: DockOverlayProps): ReactNode {
  const activePointerDrag = dragState && dragState.active ? dragState : null
  const dropTarget = activePointerDrag ? activePointerDrag.dropTarget : externalDropTarget

  if (!activePointerDrag && !dropTarget) {
    return null
  }

  return (
    <PortalAdapter unstyled={unstyled}>
      <div
        data-slot="dock-overlay"
        className={cx(!unstyled && 'kumi-panel-dock-overlay', className) || undefined}
      >
        {dropTarget && dropTarget.scope === 'panel' ? (
          <div
            data-slot="dock-preview"
            data-scope={dropTarget.scope}
            data-zone={dropTarget.zone}
            className={cx(!unstyled && 'kumi-panel-dock-preview') || undefined}
            style={{
              left: `${dropTarget.previewRect.left}px`,
              top: `${dropTarget.previewRect.top}px`,
              width: `${dropTarget.previewRect.width}px`,
              height: `${dropTarget.previewRect.height}px`
            }}
          />
        ) : null}

        {dropTarget && dropTarget.scope === 'panel' && targetPanelRect ? (
          <div
            data-slot="dock-compass"
            className={cx(!unstyled && 'kumi-panel-dock-compass') || undefined}
            style={{
              left: `${targetPanelRect.left + targetPanelRect.width / 2}px`,
              top: `${targetPanelRect.top + targetPanelRect.height / 2}px`
            }}
          >
            {COMPASS_ZONES.map((zone) => (
              <span
                key={zone}
                data-slot={`dock-compass-${zone}`}
                data-zone={zone}
                data-active={dropTarget.zone === zone ? '' : undefined}
                className={cx(!unstyled && 'kumi-panel-dock-compass-cell') || undefined}
              />
            ))}
          </div>
        ) : null}

        {dropTarget && dropTarget.scope === 'group' ? (
          <div
            data-slot="dock-edge-bar"
            data-zone={dropTarget.zone}
            className={cx(!unstyled && 'kumi-panel-dock-edge-bar') || undefined}
            style={{
              left: `${dropTarget.previewRect.left}px`,
              top: `${dropTarget.previewRect.top}px`,
              width: `${dropTarget.previewRect.width}px`,
              height: `${dropTarget.previewRect.height}px`
            }}
          />
        ) : null}

        {activePointerDrag ? (
          <div
            data-slot="drag-ghost"
            className={cx(!unstyled && 'kumi-panel-drag-ghost') || undefined}
            style={{
              left: `${activePointerDrag.currentX + 12}px`,
              top: `${activePointerDrag.currentY + 12}px`
            }}
          >
            {activePointerDrag.item.icon ? (
              <span aria-hidden="true" data-slot="drag-ghost-icon">
                {activePointerDrag.item.icon}
              </span>
            ) : null}
            <span data-slot="drag-ghost-title">{activePointerDrag.item.title}</span>
          </div>
        ) : null}
      </div>
    </PortalAdapter>
  )
}
