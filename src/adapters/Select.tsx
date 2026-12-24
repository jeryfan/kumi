// Internal-only select adapter wrapping @base-ui/react/select (L1 private — never export publicly).
import { Select } from '@base-ui/react/select'
import { Check, ChevronDown } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { cx } from '../utils/index.js'
import { useAdapterDirection } from './Direction.js'
import {
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer
} from './PortalContext.js'

export interface AdapterSelectOption {
  readonly value: string
  readonly label: string
  readonly description?: string
  readonly badge?: string
  readonly icon?: ReactNode
  readonly group?: string
  readonly disabled?: boolean
}

export interface SelectAdapterProps {
  readonly id?: string
  readonly value: string
  readonly options: readonly AdapterSelectOption[]
  readonly onValueChange: (value: string) => void
  readonly placeholder?: string
  readonly disabled?: boolean
  readonly readOnly?: boolean
  readonly invalid?: boolean
  readonly ariaLabel?: string
  readonly ariaDescribedBy?: string
  readonly size?: 'sm' | 'md'
  readonly align?: 'start' | 'center' | 'end'
  readonly side?: 'top' | 'bottom'
  readonly defaultOpen?: boolean
  readonly container?: AdapterPortalContainer
  readonly unstyled?: boolean
  readonly className?: string
  readonly popupClassName?: string
}

export function SelectAdapter({
  id,
  value,
  options,
  onValueChange,
  placeholder = 'Select…',
  disabled = false,
  readOnly = false,
  invalid = false,
  ariaLabel,
  ariaDescribedBy,
  size = 'md',
  align = 'start',
  side = 'bottom',
  defaultOpen = false,
  container,
  unstyled = false,
  className,
  popupClassName
}: SelectAdapterProps): ReactNode {
  const adapterDir = useAdapterDirection()
  const portalDir = adapterDir === 'rtl' ? 'rtl' : undefined
  const contextContainer = useAdapterPortalContainer()
  const portalTarget = resolveAdapterPortalTarget(container, contextContainer)

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  )

  const groupedOptions = useMemo(() => {
    const groups: { label: string | null; items: AdapterSelectOption[] }[] = []
    const indexByLabel = new Map<string, number>()
    for (const opt of options) {
      const key = opt.group ?? ''
      let idx = indexByLabel.get(key)
      if (idx === undefined) {
        idx = groups.length
        indexByLabel.set(key, idx)
        groups.push({ label: opt.group ?? null, items: [] })
      }
      groups[idx]?.items.push(opt)
    }
    return groups
  }, [options])

  const renderItem = (opt: AdapterSelectOption): ReactNode => (
    <Select.Item
      key={opt.value}
      value={opt.value}
      disabled={opt.disabled}
      className={cx(!unstyled && 'kumi-select-item') || undefined}
    >
      {opt.icon ? (
        <span className={cx(!unstyled && 'kumi-select-item-icon') || undefined} aria-hidden="true">
          {opt.icon}
        </span>
      ) : null}
      <span className={cx(!unstyled && 'kumi-select-item-content') || undefined}>
        <Select.ItemText className={cx(!unstyled && 'kumi-select-item-label') || undefined}>
          {opt.label}
        </Select.ItemText>
        {opt.description ? (
          <span className={cx(!unstyled && 'kumi-select-item-desc') || undefined}>
            {opt.description}
          </span>
        ) : null}
      </span>
      {opt.badge ? (
        <span className={cx(!unstyled && 'kumi-select-item-badge') || undefined}>{opt.badge}</span>
      ) : null}
      <Select.ItemIndicator
        className={cx(!unstyled && 'kumi-select-item-check') || undefined}
        aria-hidden="true"
      >
        <Check size={13} />
      </Select.ItemIndicator>
    </Select.Item>
  )

  return (
    <Select.Root
      value={value}
      defaultOpen={defaultOpen}
      disabled={disabled}
      readOnly={readOnly}
      modal={false}
      onValueChange={(nextValue) => {
        if (typeof nextValue === 'string') {
          onValueChange(nextValue)
        }
      }}
    >
      <Select.Trigger
        id={id}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={invalid || undefined}
        data-size={size}
        className={cx(!unstyled && 'kumi-select-trigger', className) || undefined}
      >
        <span className={cx(!unstyled && 'kumi-select-trigger-main') || undefined}>
          {selectedOption?.icon ? (
            <span
              className={cx(!unstyled && 'kumi-select-trigger-icon') || undefined}
              aria-hidden="true"
            >
              {selectedOption.icon}
            </span>
          ) : null}
          <Select.Value
            className={cx(!unstyled && 'kumi-select-trigger-value') || undefined}
            data-placeholder={selectedOption ? undefined : ''}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </Select.Value>
          {selectedOption?.badge ? (
            <span className={cx(!unstyled && 'kumi-select-trigger-badge') || undefined}>
              {selectedOption.badge}
            </span>
          ) : null}
        </span>
        <Select.Icon
          className={cx(!unstyled && 'kumi-select-trigger-chevron') || undefined}
          aria-hidden="true"
        >
          <ChevronDown size={13} />
        </Select.Icon>
      </Select.Trigger>

      <Select.Portal container={portalTarget}>
        <Select.Positioner
          positionMethod="fixed"
          alignItemWithTrigger={false}
          side={side}
          align={align}
          sideOffset={4}
          dir={portalDir}
          data-kumi-scope={unstyled ? undefined : ''}
          className={cx(!unstyled && 'kumi-select-positioner') || undefined}
        >
          <Select.Popup
            className={cx(!unstyled && 'kumi-select-popup', popupClassName) || undefined}
          >
            <Select.List className={cx(!unstyled && 'kumi-select-list') || undefined}>
              {groupedOptions.map((group) =>
                group.label ? (
                  <Select.Group
                    key={group.label}
                    className={cx(!unstyled && 'kumi-select-group') || undefined}
                  >
                    <Select.GroupLabel
                      className={cx(!unstyled && 'kumi-select-group-label') || undefined}
                    >
                      {group.label}
                    </Select.GroupLabel>
                    {group.items.map(renderItem)}
                  </Select.Group>
                ) : (
                  group.items.map(renderItem)
                )
              )}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}
