// Internal-only popover adapter wrapping @base-ui/react/popover (L1 private — never export publicly).
import { Popover } from '@base-ui/react/popover'
import type { ReactElement, ReactNode } from 'react'
import { cx } from '../utils/index.js'
import { useAdapterDirection } from './Direction.js'
import type { AdapterFocusTarget } from './menuTypes.js'
import {
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer
} from './PortalContext.js'

export interface PopoverAdapterProps {
  readonly trigger: ReactElement
  readonly children?: ReactNode
  readonly open?: boolean
  readonly defaultOpen?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly modal?: boolean | 'trap-focus'
  readonly side?: 'top' | 'bottom' | 'left' | 'right' | 'inline-start' | 'inline-end'
  readonly align?: 'start' | 'center' | 'end'
  readonly sideOffset?: number
  readonly initialFocus?: AdapterFocusTarget
  readonly finalFocus?: AdapterFocusTarget
  readonly container?: AdapterPortalContainer
  readonly unstyled?: boolean
  readonly popupClassName?: string
  readonly positionerClassName?: string
  readonly ariaLabel?: string
}

export function PopoverAdapter({
  trigger,
  children,
  open,
  defaultOpen,
  onOpenChange,
  modal = false,
  side = 'bottom',
  align = 'end',
  sideOffset = 6,
  initialFocus,
  finalFocus,
  container,
  unstyled = false,
  popupClassName,
  positionerClassName,
  ariaLabel
}: PopoverAdapterProps): ReactNode {
  const adapterDir = useAdapterDirection()
  const portalDir = adapterDir === 'rtl' ? 'rtl' : undefined
  const contextContainer = useAdapterPortalContainer()
  const portalTarget = resolveAdapterPortalTarget(container, contextContainer)
  const hasChildren = children !== undefined && children !== null && children !== false

  return (
    <Popover.Root
      open={open}
      defaultOpen={defaultOpen}
      modal={modal}
      onOpenChange={(nextOpen) => {
        onOpenChange?.(nextOpen)
      }}
    >
      <Popover.Trigger render={trigger} />
      {hasChildren ? (
        <Popover.Portal container={portalTarget}>
          <Popover.Positioner
            positionMethod="fixed"
            side={side}
            align={align}
            sideOffset={sideOffset}
            dir={portalDir}
            data-kumi-scope={unstyled ? undefined : ''}
            className={cx(!unstyled && 'kumi-popover-positioner', positionerClassName) || undefined}
          >
            <Popover.Popup
              initialFocus={initialFocus}
              finalFocus={finalFocus}
              aria-label={ariaLabel}
              className={cx(!unstyled && 'kumi-popover-popup', popupClassName) || undefined}
            >
              {children}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      ) : null}
    </Popover.Root>
  )
}
