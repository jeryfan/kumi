// Internal-only modal overlay adapter wrapping @base-ui/react/dialog (L1 private — never export publicly).
import { Dialog } from '@base-ui/react/dialog'
import type { ReactNode } from 'react'
import { cx } from '../utils/index.js'
import { useAdapterDirection } from './Direction.js'
import {
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer
} from './PortalContext.js'

export interface ModalOverlayAdapterProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: string
  readonly description?: string
  readonly container?: AdapterPortalContainer
  readonly unstyled?: boolean
  readonly backdropClassName?: string
  readonly viewportClassName?: string
  readonly popupClassName?: string
  readonly children: ReactNode
}

export function ModalOverlayAdapter({
  open,
  onOpenChange,
  title,
  description,
  container,
  unstyled = false,
  backdropClassName,
  viewportClassName,
  popupClassName,
  children
}: ModalOverlayAdapterProps): ReactNode {
  const adapterDir = useAdapterDirection()
  const portalDir = adapterDir === 'rtl' ? 'rtl' : undefined
  const contextContainer = useAdapterPortalContainer()
  const portalTarget = resolveAdapterPortalTarget(container, contextContainer)

  return (
    <Dialog.Root
      open={open}
      modal
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen)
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
            className={cx(!unstyled && 'kumi-modal-popup', popupClassName) || undefined}
          >
            <Dialog.Title className={cx(!unstyled && 'kumi-sr-only') || undefined}>
              {title}
            </Dialog.Title>
            {description ? (
              <Dialog.Description className={cx(!unstyled && 'kumi-sr-only') || undefined}>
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
