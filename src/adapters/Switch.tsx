// Internal-only switch adapter wrapping @base-ui/react/switch (L1 private — never export publicly).
import { Switch } from '@base-ui/react/switch'
import type { ReactNode } from 'react'
import { cx } from '../utils/index.js'

export interface SwitchAdapterProps {
  readonly id?: string
  readonly checked: boolean
  readonly onCheckedChange: (checked: boolean) => void
  readonly disabled?: boolean
  readonly readOnly?: boolean
  readonly ariaLabel?: string
  readonly ariaDescribedBy?: string
  readonly size?: 'sm' | 'md'
  readonly unstyled?: boolean
  readonly className?: string
  readonly thumbClassName?: string
}

export function SwitchAdapter({
  id,
  checked,
  onCheckedChange,
  disabled = false,
  readOnly = false,
  ariaLabel,
  ariaDescribedBy,
  size = 'md',
  unstyled = false,
  className,
  thumbClassName
}: SwitchAdapterProps): ReactNode {
  return (
    <Switch.Root
      id={id}
      checked={checked}
      disabled={disabled}
      readOnly={readOnly}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      data-size={size}
      onCheckedChange={(nextChecked) => {
        if (!disabled && !readOnly) {
          onCheckedChange(nextChecked)
        }
      }}
      className={cx(!unstyled && 'kumi-switch-root', className) || undefined}
    >
      <Switch.Thumb className={cx(!unstyled && 'kumi-switch-thumb', thumbClassName) || undefined} />
    </Switch.Root>
  )
}
