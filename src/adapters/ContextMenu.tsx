// Internal-only context menu adapter wrapping @base-ui/react/context-menu (L1 private — never export publicly).
import { ContextMenu } from '@base-ui/react/context-menu'
import { useState, type ReactElement, type ReactNode } from 'react'
import { cx } from '../utils/index.js'
import { renderAdapterMenuItems } from './MenuItems.js'
import type { AdapterMenuItem } from './menuTypes.js'
import {
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer
} from './PortalContext.js'

export interface ContextMenuAdapterProps {
  readonly children: ReactElement
  readonly items?: readonly AdapterMenuItem[]
  readonly getItems?: () => readonly AdapterMenuItem[]
  readonly disabled?: boolean
  readonly open?: boolean
  readonly defaultOpen?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly anchor?: HTMLElement | null
  readonly container?: AdapterPortalContainer
  readonly unstyled?: boolean
  readonly popupClassName?: string
  readonly positionerClassName?: string
  readonly ariaLabel?: string
}

export function ContextMenuAdapter({
  children,
  items,
  getItems,
  disabled = false,
  open,
  defaultOpen,
  onOpenChange,
  anchor,
  container,
  unstyled = false,
  popupClassName,
  positionerClassName,
  ariaLabel
}: ContextMenuAdapterProps): ReactNode {
  const contextContainer = useAdapterPortalContainer()
  const portalTarget = resolveAdapterPortalTarget(container, contextContainer)
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen ?? false)

  if (disabled) {
    return children
  }

  const isOpen = open !== undefined ? open : uncontrolledOpen
  const resolvedItems = items ?? (isOpen && getItems ? getItems() : [])

  return (
    <ContextMenu.Root
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={(nextOpen) => {
        if (open === undefined) {
          setUncontrolledOpen(nextOpen)
        }
        onOpenChange?.(nextOpen)
      }}
    >
      <ContextMenu.Trigger render={children} />
      <ContextMenu.Portal container={portalTarget}>
        <ContextMenu.Positioner
          positionMethod="fixed"
          anchor={anchor ?? undefined}
          data-kumi-scope={unstyled ? undefined : ''}
          className={cx(!unstyled && 'kumi-menu-positioner', positionerClassName) || undefined}
        >
          <ContextMenu.Popup
            aria-label={ariaLabel}
            className={cx(!unstyled && 'kumi-menu-popup', popupClassName) || undefined}
          >
            {resolvedItems.length > 0
              ? renderAdapterMenuItems({ items: resolvedItems, portalTarget, unstyled })
              : null}
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}
