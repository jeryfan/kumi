// Internal-only tooltip adapter wrapping @base-ui/react/tooltip (L1 private — never export publicly).
import { Tooltip } from '@base-ui/react/tooltip'
import type { ReactElement, ReactNode } from 'react'
import { cx } from '../utils/index.js'
import { useAdapterPortalContainer, type AdapterPortalContainer } from './PortalContext.js'

export interface TooltipAdapterProps {
  readonly label: ReactNode
  readonly children: ReactElement
  readonly container?: AdapterPortalContainer
  readonly sideOffset?: number
  readonly unstyled?: boolean
  readonly popupClassName?: string
}

export function TooltipAdapter({
  label,
  children,
  container,
  sideOffset = 6,
  unstyled = false,
  popupClassName
}: TooltipAdapterProps): ReactNode {
  const contextContainer = useAdapterPortalContainer()
  const resolvedContainer = container !== undefined ? container : contextContainer

  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal container={resolvedContainer ?? undefined}>
        <Tooltip.Positioner
          positionMethod="fixed"
          sideOffset={sideOffset}
          className={cx(!unstyled && 'kumi-tooltip-positioner')}
        >
          <Tooltip.Popup className={cx(!unstyled && 'kumi-tooltip', popupClassName)}>
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export function TooltipProviderAdapter({ children }: { readonly children: ReactNode }): ReactNode {
  return <Tooltip.Provider>{children}</Tooltip.Provider>
}
