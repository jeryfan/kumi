// Internal-only context menu adapter wrapping @base-ui/react/context-menu (L1 private — never export publicly).
import { ContextMenu } from '@base-ui/react/context-menu'
import { useState, type ReactElement, type ReactNode } from 'react'
import { cx } from '../utils/index.js'
import { useAdapterDirection } from './Direction.js'
import { renderAdapterMenuItems } from './MenuItems.js'
import type { AdapterFocusTarget, AdapterMenuItem } from './menuTypes.js'
import {
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer
} from './PortalContext.js'

export interface AdapterVirtualAnchor {
  readonly getBoundingClientRect: () => DOMRect
}

export interface ContextMenuAdapterProps {
  readonly children: ReactElement
  readonly items?: readonly AdapterMenuItem[]
  readonly getItems?: () => readonly AdapterMenuItem[]
  readonly disabled?: boolean
  readonly open?: boolean
  readonly defaultOpen?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly anchor?: HTMLElement | AdapterVirtualAnchor | null
  readonly finalFocus?: AdapterFocusTarget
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
  finalFocus,
  container,
  unstyled = false,
  popupClassName,
  positionerClassName,
  ariaLabel
}: ContextMenuAdapterProps): ReactNode {
  const adapterDir = useAdapterDirection()
  const portalDir = adapterDir === 'rtl' ? 'rtl' : undefined
  const contextContainer = useAdapterPortalContainer()
  const portalTarget = resolveAdapterPortalTarget(container, contextContainer)
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen ?? false)
  const [dynamicItems, setDynamicItems] = useState<readonly AdapterMenuItem[] | null>(null)

  const hasStaticEmptyItems = items !== undefined && items.length === 0
  const hasNoSource = items === undefined && getItems === undefined
  const effectiveDisabled = disabled || hasStaticEmptyItems || hasNoSource

  const isOpen = open !== undefined ? open : uncontrolledOpen
  const resolvedItems =
    items ??
    (isOpen
      ? open === undefined && dynamicItems !== null
        ? dynamicItems
        : getItems
          ? getItems()
          : []
      : [])

  return (
    <ContextMenu.Root
      disabled={effectiveDisabled}
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={(nextOpen, eventDetails) => {
        if (nextOpen) {
          const candidateItems = items ?? (getItems ? getItems() : [])
          if (candidateItems.length === 0) {
            eventDetails.cancel()
            return
          }
          if (open === undefined && items === undefined) {
            setDynamicItems(candidateItems)
          }
        } else if (open === undefined) {
          setDynamicItems(null)
        }
        if (open === undefined) {
          setUncontrolledOpen(nextOpen)
        }
        onOpenChange?.(nextOpen)
      }}
    >
      <ContextMenu.Trigger
        render={children}
        style={effectiveDisabled ? { WebkitTouchCallout: undefined } : undefined}
      />
      {!effectiveDisabled && resolvedItems.length > 0 ? (
        <ContextMenu.Portal container={portalTarget}>
          <ContextMenu.Positioner
            positionMethod="fixed"
            anchor={anchor ?? undefined}
            dir={portalDir}
            data-kumi-scope={unstyled ? undefined : ''}
            className={cx(!unstyled && 'kumi-menu-positioner', positionerClassName) || undefined}
          >
            <ContextMenu.Popup
              finalFocus={finalFocus}
              aria-label={ariaLabel}
              className={cx(!unstyled && 'kumi-menu-popup', popupClassName) || undefined}
            >
              {renderAdapterMenuItems({ items: resolvedItems, portalTarget, unstyled, portalDir })}
            </ContextMenu.Popup>
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      ) : null}
    </ContextMenu.Root>
  )
}
