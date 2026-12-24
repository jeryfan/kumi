// Built-in zero-dependency ImageViewer isolating SVG and bitmap images inside <img> with zoom, rotate, checkerboard, and lightbox.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../../utils/index.js'
import { useViewerStageControls, useViewerStatus } from '../context.js'
import { LightboxOverlay } from '../LightboxOverlay.js'
import type { ViewerRenderContext } from '../types.js'
import { useManagedObjectUrl } from '../useObjectUrl.js'
import { ZoomableStage } from '../ZoomableStage.js'

export interface ImageViewerProps {
  readonly context: ViewerRenderContext
}

export function ImageViewer({ context }: ImageViewerProps): ReactNode {
  const { resource, resolvedSource, zoom, setZoom, labels, unstyled } = context
  const stageControls = useViewerStageControls()
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [imageError, setImageError] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly error: Error
  } | null>(null)

  const inferredMime = inferImageMimeType(resource.name, resource.mimeType, resource.extension)
  const imageUrl = useManagedObjectUrl(resolvedSource, inferredMime)

  const currentError = imageError?.source === resolvedSource ? imageError.error : undefined
  useViewerStatus(currentError ? 'error' : imageUrl ? 'ready' : 'loading', currentError)

  useEffect(() => {
    const img = imgRef.current
    if (imageUrl && img && img.complete && img.naturalWidth > 0) {
      setLoadedUrl(imageUrl)
    }
  }, [imageUrl])

  if (!imageUrl || currentError) {
    return null
  }

  const renderImage = (attachStageRef: boolean) => (
    <img
      ref={attachStageRef ? imgRef : undefined}
      src={imageUrl}
      alt={resource.name}
      draggable={false}
      className={cx(!unstyled && 'kumi-image-viewer-img') || undefined}
      onLoad={() => {
        setLoadedUrl(imageUrl)
      }}
      onError={() => {
        setImageError({
          source: resolvedSource,
          error: new Error(`Failed to decode image "${resource.name}".`)
        })
      }}
    />
  )

  return (
    <div data-slot="image-viewer" className={cx(!unstyled && 'kumi-image-viewer') || undefined}>
      <ZoomableStage
        zoom={zoom}
        onZoomChange={setZoom}
        rotation={stageControls.rotation}
        fitMode={stageControls.fitMode}
        fitRequestKey={stageControls.fitRequestKey}
        autoFit="contain"
        autoFitMaxZoom={inferredMime === 'image/svg+xml' ? 1.6 : 1}
        autoFitKey={loadedUrl === imageUrl ? imageUrl : undefined}
        checkerboard
        unstyled={unstyled}
      >
        {renderImage(true)}
      </ZoomableStage>

      <LightboxOverlay
        open={stageControls.fullscreenOpen}
        onOpenChange={stageControls.setFullscreenOpen}
        title={resource.name}
        zoom={zoom}
        onZoomChange={setZoom}
        rotation={stageControls.rotation}
        onRotationChange={stageControls.setRotation}
        checkerboard
        labels={labels}
        unstyled={unstyled}
      >
        {renderImage(false)}
      </LightboxOverlay>
    </div>
  )
}

function inferImageMimeType(name: string, mimeType?: string, extension?: string): string {
  if (mimeType && mimeType.trim().length > 0) {
    return mimeType
  }
  const ext = (extension ?? name.split('.').pop() ?? '').replace(/^\./, '').toLowerCase()
  switch (ext) {
    case 'svg':
      return 'image/svg+xml'
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'gif':
      return 'image/gif'
    case 'webp':
      return 'image/webp'
    case 'avif':
      return 'image/avif'
    case 'bmp':
      return 'image/bmp'
    case 'ico':
      return 'image/x-icon'
    default:
      return 'image/*'
  }
}
