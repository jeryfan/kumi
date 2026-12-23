// Internal-only modal overlay adapter wrapping @base-ui/react/dialog (L1 private — never export publicly).
import { Dialog } from '@base-ui/react/dialog'
import type { CSSProperties, ReactNode } from 'react'
import { cx } from '../utils/index.js'
import { useAdapterDirection } from './Direction.js'
import type { AdapterFocusTarget } from './menuTypes.js'
import {
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer
} from './PortalContext.js'

export interface ModalOverlayOpenChangeDetails {
  readonly reason?: string
  readonly cancel: () => void
}

export interface ModalOverlayAdapterProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean, details: ModalOverlayOpenChangeDetails) => void
  readonly title: string
  readonly description?: string
  readonly ariaLabel?: string
  readonly ariaLabelledBy?: string
  readonly ariaDescribedBy?: string
  readonly initialFocus?: AdapterFocusTarget
  readonly finalFocus?: AdapterFocusTarget
  readonly container?: AdapterPortalContainer
  readonly unstyled?: boolean
  readonly backdropClassName?: string
  readonly viewportClassName?: string
  readonly popupClassName?: string
  readonly children: ReactNode
}

const VISUALLY_HIDDEN_STYLE: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  borderWidth: 0
}

export function ModalOverlayAdapter({
  open,
  onOpenChange,
  title,
  description,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  initialFocus,
  finalFocus,
  container,
  unstyled = false,
  backdropClassName,
  viewportClassName,
  popupClassName,
  children
}: ModalOverlayAdapterProps): ReactNode {
  const adapterDir = useAdapterDirection()
  const portalDir = adapterDir === 'rtl' ? 'rtl' : 'ltr'
  const contextContainer = useAdapterPortalContainer()
  const portalTarget = resolveAdapterPortalTarget(container, contextContainer)
  const useCustomAccessibleName = Boolean(ariaLabel || ariaLabelledBy)

  return (
    <Dialog.Root
      open={open}
      modal
      onOpenChange={(nextOpen, eventDetails) => {
        onOpenChange(nextOpen, {
          reason: eventDetails.reason,
          cancel: () => eventDetails.cancel()
        })
      }}
    >
      <Dialog.Portal
        container={portalTarget}
        dir={portalDir}
        data-kumi-scope={unstyled ? undefined : ''}
      >
        <Dialog.Backdrop
          className={cx(!unstyled && 'kumi-modal-backdrop', backdropClassName) || undefined}
        />
        <Dialog.Viewport
          className={cx(!unstyled && 'kumi-modal-viewport', viewportClassName) || undefined}
        >
          <Dialog.Popup
            initialFocus={initialFocus}
            finalFocus={finalFocus}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            className={cx(!unstyled && 'kumi-modal-popup', popupClassName) || undefined}
          >
            {!useCustomAccessibleName ? (
              <Dialog.Title
                className={cx(!unstyled && 'kumi-sr-only') || undefined}
                style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
              >
                {title}
              </Dialog.Title>
            ) : null}
            {description && !ariaDescribedBy ? (
              <Dialog.Description
                className={cx(!unstyled && 'kumi-sr-only') || undefined}
                style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
              >
                {description}
              </Dialog.Description>
            ) : null}
            {children}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
