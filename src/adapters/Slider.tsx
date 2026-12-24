// Internal-only slider adapter wrapping @base-ui/react/slider (L1 private — never export publicly).
import { Slider } from '@base-ui/react/slider'
import type { FocusEventHandler, ReactNode } from 'react'
import { cx } from '../utils/index.js'

export interface SliderAdapterProps {
  readonly id?: string
  readonly value: number
  readonly min?: number
  readonly max?: number
  readonly step?: number
  readonly disabled?: boolean
  readonly invalid?: boolean
  readonly ariaLabel?: string
  readonly ariaLabelledBy?: string
  readonly ariaValueText?: string
  readonly ariaDescribedBy?: string
  readonly onValueChange: (value: number) => void
  readonly onValueCommitted?: (value: number) => void
  readonly onFocus?: FocusEventHandler<HTMLInputElement>
  readonly onBlur?: FocusEventHandler<HTMLInputElement>
  readonly onPointerDown?: () => void
  readonly onPointerUp?: () => void
  readonly unstyled?: boolean
  readonly className?: string
}

export function SliderAdapter({
  id,
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  invalid = false,
  ariaLabel,
  ariaLabelledBy,
  ariaValueText,
  ariaDescribedBy,
  onValueChange,
  onValueCommitted,
  onFocus,
  onBlur,
  onPointerDown,
  onPointerUp,
  unstyled = false,
  className
}: SliderAdapterProps): ReactNode {
  return (
    <Slider.Root
      value={value}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onValueChange={(nextValue) => {
        if (typeof nextValue === 'number' && Number.isFinite(nextValue)) {
          onValueChange(nextValue)
        }
      }}
      onValueCommitted={(nextValue) => {
        if (onValueCommitted && typeof nextValue === 'number' && Number.isFinite(nextValue)) {
          onValueCommitted(nextValue)
        }
      }}
      className={cx(!unstyled && 'kumi-slider-root', className) || undefined}
    >
      <Slider.Control
        className={cx(!unstyled && 'kumi-slider-control') || undefined}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <Slider.Track className={cx(!unstyled && 'kumi-slider-track') || undefined}>
          <Slider.Indicator className={cx(!unstyled && 'kumi-slider-indicator') || undefined} />
          <Slider.Thumb
            id={id}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-valuetext={ariaValueText}
            aria-describedby={ariaDescribedBy}
            aria-invalid={invalid || undefined}
            onFocus={onFocus}
            onBlur={onBlur}
            className={cx(!unstyled && 'kumi-slider-thumb') || undefined}
          />
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  )
}
