// Internal-only dropdown menu adapter wrapping @base-ui/react/menu (L1 private — never export publicly).
import { Menu } from '@base-ui/react/menu'
import type { ReactElement, ReactNode } from 'react'
import { cx } from '../utils/index.js'
import type { AdapterVirtualAnchor } from './ContextMenu.js'
import { useAdapterDirection } from './Direction.js'
import { renderAdapterMenuItems } from './MenuItems.js'
import type { AdapterFocusTarget, AdapterMenuItem } from './menuTypes.js'
import {
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer
} from './PortalContext.js'

export interface DropdownMenuAdapterProps {
  readonly trigger: ReactElement
  readonly items?: readonly AdapterMenuItem[]
  readonly children?: ReactNode
  readonly disabled?: boolean
  readonly open?: boolean
  readonly defaultOpen?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly modal?: boolean
  readonly anchor?: HTMLElement | AdapterVirtualAnchor | null
  readonly side?: 'top' | 'bottom' | 'left' | 'right' | 'inline-start' | 'inline-end'
  readonly align?: 'start' | 'center' | 'end'
  readonly sideOffset?: number
  readonly finalFocus?: AdapterFocusTarget
  readonly container?: AdapterPortalContainer
  readonly unstyled?: boolean
  readonly popupClassName?: string
  readonly positionerClassName?: string
  readonly ariaLabel?: string
}

export function DropdownMenuAdapter({
  trigger,
  items,
  children,
  disabled = false,
  open,
  defaultOpen,
  onOpenChange,
  modal = false,
  anchor,
  side = 'bottom',
  align = 'end',
  sideOffset = 6,
  finalFocus,
  container,
  unstyled = false,
  popupClassName,
  positionerClassName,
  ariaLabel
}: DropdownMenuAdapterProps): ReactNode {
  const adapterDir = useAdapterDirection()
  const portalDir = adapterDir === 'rtl' ? 'rtl' : undefined
  const contextContainer = useAdapterPortalContainer()
  const portalTarget = resolveAdapterPortalTarget(container, contextContainer)

  const hasItems = Boolean(items && items.length > 0)
  const hasChildren = children !== undefined && children !== null && children !== false
  const canRenderPortal = hasItems || hasChildren
  const effectiveDisabled = disabled || (open === undefined && !canRenderPortal)

  return (
    <Menu.Root
      disabled={effectiveDisabled}
      open={open}
      defaultOpen={defaultOpen}
      modal={modal}
      onOpenChange={(nextOpen) => {
        onOpenChange?.(nextOpen)
      }}
    >
      <Menu.Trigger render={trigger} />
      {canRenderPortal ? (
        <Menu.Portal container={portalTarget}>
          <Menu.Positioner
            positionMethod="fixed"
            anchor={anchor ?? undefined}
            side={side}
            align={align}
            sideOffset={sideOffset}
            dir={portalDir}
            data-kumi-scope={unstyled ? undefined : ''}
            className={cx(!unstyled && 'kumi-menu-positioner', positionerClassName) || undefined}
          >
            <Menu.Popup
              finalFocus={finalFocus}
              aria-label={ariaLabel}
              className={cx(!unstyled && 'kumi-menu-popup', popupClassName) || undefined}
            >
              {hasItems && items
                ? renderAdapterMenuItems({ items, portalTarget, unstyled, portalDir })
                : null}
              {children}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      ) : null}
    </Menu.Root>
  )
}
