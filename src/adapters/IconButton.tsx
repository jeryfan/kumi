// Internal-only accessible icon button with optional tooltip adapter (L1 private — never export publicly).
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { cx } from '../utils/index.js'
import type { AdapterPortalContainer } from './PortalContext.js'
import { TooltipAdapter } from './Tooltip.js'

export interface IconButtonAdapterProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children' | 'aria-label'
> {
  readonly label: string
  readonly icon: ReactNode
  readonly active?: boolean
  readonly showTooltip?: boolean
  readonly portalContainer?: AdapterPortalContainer
  readonly unstyled?: boolean
  readonly ref?: Ref<HTMLButtonElement>
}

export function IconButtonAdapter({
  label,
  icon,
  active = false,
  showTooltip = true,
  portalContainer,
  unstyled = false,
  className,
  title,
  type = 'button',
  ref,
  ...rest
}: IconButtonAdapterProps): ReactNode {
  const button = (
    <button
      {...rest}
      ref={ref}
      type={type}
      aria-label={label}
      title={showTooltip ? title : (title ?? label)}
      data-active={active ? '' : undefined}
      className={cx(!unstyled && 'kumi-icon-btn', className) || undefined}
    >
      {icon}
    </button>
  )

  if (!showTooltip) {
    return button
  }

  return (
    <TooltipAdapter
      label={label}
      container={portalContainer}
      disabled={Boolean(rest.disabled)}
      unstyled={unstyled}
    >
      {button}
    </TooltipAdapter>
  )
}
