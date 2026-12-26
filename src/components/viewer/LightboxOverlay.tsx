// Fullscreen lightbox inspection overlay built on ModalOverlayAdapter + ZoomableStage (never nests PortalAdapter).
import { RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type Ref
} from 'react'
import { IconButtonAdapter, ModalOverlayAdapter } from '../../adapters/index.js'
import { clamp, cx } from '../../utils/index.js'
import type { FileViewerLabels } from './types.js'
import { ZoomableStage } from './ZoomableStage.js'

export interface LightboxOverlayProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'title' | 'children'
> {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: string
  readonly zoom?: number
  readonly defaultZoom?: number
  readonly onZoomChange?: (zoom: number) => void
  readonly rotation?: number
  readonly onRotationChange?: (rotation: number) => void
  readonly disableStageRotation?: boolean
  readonly checkerboard?: boolean
  readonly labels: FileViewerLabels
  readonly unstyled?: boolean
  readonly className?: string
  readonly ref?: Ref<HTMLDivElement>
  readonly children: ReactNode
}

const MIN_LIGHTBOX_ZOOM = 0.1
const MAX_LIGHTBOX_ZOOM = 5
const ZOOM_STEP = 0.25

export function LightboxOverlay({
  open,
  onOpenChange,
  title,
  zoom: controlledZoom,
  defaultZoom = 1,
  onZoomChange,
  rotation: controlledRotation,
  onRotationChange,
  disableStageRotation = false,
  checkerboard = false,
  labels,
  unstyled = false,
  className,
  ref,
  children,
  ...rest
}: LightboxOverlayProps): ReactNode {
  const [internalZoom, setInternalZoom] = useState(defaultZoom)
  const [internalRotation, setInternalRotation] = useState(0)

  useEffect(() => {
    if (!open) {
      setInternalRotation(0)
    }
  }, [open])

  const currentZoom = clamp(controlledZoom ?? internalZoom, MIN_LIGHTBOX_ZOOM, MAX_LIGHTBOX_ZOOM)
  const currentRotation = controlledRotation ?? internalRotation
  const showRotateButton = controlledRotation !== undefined || onRotationChange !== undefined

  const updateZoom = useCallback(
    (next: number) => {
      const clamped = Math.round(clamp(next, MIN_LIGHTBOX_ZOOM, MAX_LIGHTBOX_ZOOM) * 100) / 100
      if (controlledZoom === undefined) {
        setInternalZoom(clamped)
      }
      onZoomChange?.(clamped)
    },
    [controlledZoom, onZoomChange]
  )

  const rotateClockwise = useCallback(() => {
    const next = (currentRotation + 90) % 360
    if (controlledRotation === undefined) {
      setInternalRotation(next)
    }
    onRotationChange?.(next)
  }, [controlledRotation, currentRotation, onRotationChange])

  return (
    <ModalOverlayAdapter
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      unstyled={unstyled}
      popupClassName={cx(!unstyled && 'kumi-lightbox-popup') || undefined}
      viewportClassName={cx(!unstyled && 'kumi-lightbox-viewport') || undefined}
    >
      <div
        {...rest}
        ref={ref}
        data-kumi-scope={unstyled ? undefined : ''}
        data-slot="lightbox"
        className={cx(!unstyled && 'kumi-lightbox-body', className) || undefined}
      >
        <div
          data-slot="lightbox-header"
          className={cx(!unstyled && 'kumi-lightbox-header') || undefined}
        >
          <span className={cx(!unstyled && 'kumi-lightbox-title') || undefined}>{title}</span>
          <div className={cx(!unstyled && 'kumi-lightbox-actions') || undefined}>
            <div
              data-slot="lightbox-zoom-group"
              className={cx(!unstyled && 'kumi-viewer-zoom-group') || undefined}
            >
              <IconButtonAdapter
                label={labels.zoomOut}
                icon={<ZoomOut size={15} />}
                disabled={currentZoom <= MIN_LIGHTBOX_ZOOM}
                unstyled={unstyled}
                onClick={() => {
                  updateZoom(currentZoom - ZOOM_STEP)
                }}
              />
              <span
                data-slot="lightbox-zoom-level"
                className={cx(!unstyled && 'kumi-lightbox-zoom-level') || undefined}
              >
                {`${Math.round(currentZoom * 100)}%`}
              </span>
              <IconButtonAdapter
                label={labels.zoomIn}
                icon={<ZoomIn size={15} />}
                disabled={currentZoom >= MAX_LIGHTBOX_ZOOM}
                unstyled={unstyled}
                onClick={() => {
                  updateZoom(currentZoom + ZOOM_STEP)
                }}
              />
            </div>
            {showRotateButton ? (
              <IconButtonAdapter
                label={labels.rotateClockwise}
                icon={<RotateCw size={15} />}
                unstyled={unstyled}
                onClick={rotateClockwise}
              />
            ) : null}
            <IconButtonAdapter
              label={labels.exitFullscreen}
              icon={<X size={15} />}
              unstyled={unstyled}
              onClick={() => {
                onOpenChange(false)
              }}
            />
          </div>
        </div>

        <div
          data-slot="lightbox-stage"
          className={cx(!unstyled && 'kumi-lightbox-stage') || undefined}
        >
          <ZoomableStage
            zoom={currentZoom}
            onZoomChange={updateZoom}
            rotation={disableStageRotation ? 0 : currentRotation}
            checkerboard={checkerboard}
            unstyled={unstyled}
          >
            {children}
          </ZoomableStage>
        </div>
      </div>
    </ModalOverlayAdapter>
  )
}
