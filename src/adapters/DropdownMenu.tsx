// Internal-only dropdown menu adapter wrapping @base-ui/react/menu (L1 private — never export publicly).
import { Menu } from '@base-ui/react/menu'
import type { ReactElement, ReactNode } from 'react'
import { cx } from '../utils/index.js'
import { renderAdapterMenuItems } from './MenuItems.js'
import type { AdapterMenuItem } from './menuTypes.js'
import {
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer
} from './PortalContext.js'

export interface DropdownMenuAdapterProps {
  readonly trigger: ReactElement
  readonly items?: readonly AdapterMenuItem[]
  readonly children?: ReactNode
  readonly open?: boolean
  readonly defaultOpen?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly modal?: boolean
  readonly side?: 'top' | 'bottom' | 'left' | 'right' | 'inline-start' | 'inline-end'
  readonly align?: 'start' | 'center' | 'end'
  readonly sideOffset?: number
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
  open,
  defaultOpen,
  onOpenChange,
  modal = false,
  side = 'bottom',
  align = 'end',
  sideOffset = 6,
  container,
  unstyled = false,
  popupClassName,
  positionerClassName,
  ariaLabel
}: DropdownMenuAdapterProps): ReactNode {
  const contextContainer = useAdapterPortalContainer()
  const portalTarget = resolveAdapterPortalTarget(container, contextContainer)

  const hasItems = Boolean(items && items.length > 0)
  const hasChildren = children !== undefined && children !== null && children !== false
  const canRenderPortal = hasItems || hasChildren

  return (
    <Menu.Root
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
            side={side}
            align={align}
            sideOffset={sideOffset}
            data-kumi-scope={unstyled ? undefined : ''}
            className={cx(!unstyled && 'kumi-menu-positioner', positionerClassName) || undefined}
          >
            <Menu.Popup
              aria-label={ariaLabel}
              className={cx(!unstyled && 'kumi-menu-popup', popupClassName) || undefined}
            >
              {hasItems && items ? renderAdapterMenuItems({ items, portalTarget, unstyled }) : null}
              {children}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      ) : null}
    </Menu.Root>
  )
}
