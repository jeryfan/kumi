// Internal-only tooltip adapter wrapping @base-ui/react/tooltip (L1 private — never export publicly).
import { Tooltip } from '@base-ui/react/tooltip'
import { useMemo, type HTMLAttributes, type ReactElement, type ReactNode, type Ref } from 'react'
import { cx, mergeRefs } from '../utils/index.js'
import { useAdapterDirection } from './Direction.js'
import {
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer
} from './PortalContext.js'

export interface TooltipAdapterProps extends Omit<HTMLAttributes<HTMLButtonElement>, 'children'> {
  readonly label: ReactNode
  readonly children: ReactElement
  readonly container?: AdapterPortalContainer
  readonly side?: 'top' | 'bottom' | 'left' | 'right' | 'inline-start' | 'inline-end'
  readonly sideOffset?: number
  readonly disabled?: boolean
  readonly unstyled?: boolean
  readonly popupClassName?: string
  readonly ref?: Ref<HTMLElement>
}

export function TooltipAdapter({
  label,
  children,
  container,
  side,
  sideOffset = 6,
  disabled = false,
  unstyled = false,
  popupClassName,
  ref,
  ...triggerRest
}: TooltipAdapterProps): ReactNode {
  const adapterDir = useAdapterDirection()
  const portalDir = adapterDir === 'rtl' ? 'rtl' : undefined
  const contextContainer = useAdapterPortalContainer()
  const portalTarget = resolveAdapterPortalTarget(container, contextContainer)
  const triggerRef = useMemo(() => (ref ? mergeRefs<HTMLElement>(ref) : undefined), [ref])

  return (
    <Tooltip.Root disabled={disabled}>
      <Tooltip.Trigger {...triggerRest} ref={triggerRef} render={children} />
      <Tooltip.Portal container={portalTarget}>
        <Tooltip.Positioner
          positionMethod="fixed"
          side={side}
          sideOffset={sideOffset}
          dir={portalDir}
          data-kumi-scope={unstyled ? undefined : ''}
          className={cx(!unstyled && 'kumi-tooltip-positioner') || undefined}
        >
          <Tooltip.Popup className={cx(!unstyled && 'kumi-tooltip', popupClassName) || undefined}>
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
