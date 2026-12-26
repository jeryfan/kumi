// Built-in zero-dependency ImageViewer isolating SVG and bitmap images inside <img> with zoom, rotate, checkerboard, and lightbox.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../../utils/index.js'
import { useViewerStageControls, useViewerStatus } from '../context.js'
import { LightboxOverlay } from '../LightboxOverlay.js'
import { isAbortError, readSourceAsText } from '../source.js'
import { sanitizeSvgMarkup } from '../svgSanitize.js'
import type { ViewerRenderContext, ViewerResolvedSource } from '../types.js'
import { useManagedObjectUrl } from '../useObjectUrl.js'
import { ZoomableStage } from '../ZoomableStage.js'

export { sanitizeSvgMarkup }

export interface ImageViewerProps {
  readonly context: ViewerRenderContext
}

interface SanitizedSvgState {
  readonly source: ViewerResolvedSource
  readonly sanitizedSource: ViewerResolvedSource | null
  readonly error?: Error
}

const SAFE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml'
])

export function ImageViewer({ context }: ImageViewerProps): ReactNode {
  const { resource, resolvedSource, zoom, setZoom, labels, unstyled } = context
  const stageControls = useViewerStageControls()
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [imageError, setImageError] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly error: Error
  } | null>(null)
  const [asyncSvgState, setAsyncSvgState] = useState<SanitizedSvgState | null>(null)

  const blobType = resolvedSource.kind === 'blob' ? resolvedSource.blob.type : undefined
  const inferredMime = inferImageMimeType(
    resource.name,
    resource.mimeType,
    resource.extension,
    blobType
  )
  const isSvg = inferredMime === 'image/svg+xml'

  const syncSvgState = useMemo<SanitizedSvgState | null>(() => {
    if (!isSvg || resolvedSource.kind === 'url' || resolvedSource.kind === 'blob') {
      return null
    }
    const rawSvg =
      resolvedSource.kind === 'text'
        ? resolvedSource.text
        : new TextDecoder('utf-8').decode(
            ArrayBuffer.isView(resolvedSource.bytes)
              ? resolvedSource.bytes
              : new Uint8Array(resolvedSource.bytes)
          )
    const cleaned = sanitizeSvgMarkup(rawSvg)
    if (cleaned === null) {
      return {
        source: resolvedSource,
        sanitizedSource: null,
        error: new Error(`Failed to sanitize SVG image "${resource.name}".`)
      }
    }
    return {
      source: resolvedSource,
      sanitizedSource: { kind: 'text', text: cleaned }
    }
  }, [isSvg, resolvedSource, resource.name])

  useEffect(() => {
    if (!isSvg || resolvedSource.kind !== 'blob') {
      return
    }
    const controller = new AbortController()
    let active = true

    readSourceAsText(resolvedSource, { signal: controller.signal }).then(
      (rawSvg) => {
        if (!active || controller.signal.aborted) return
        const cleaned = sanitizeSvgMarkup(rawSvg)
        if (cleaned === null) {
          setAsyncSvgState({
            source: resolvedSource,
            sanitizedSource: null,
            error: new Error(`Failed to sanitize SVG image "${resource.name}".`)
          })
          return
        }
        setAsyncSvgState({
          source: resolvedSource,
          sanitizedSource: { kind: 'text', text: cleaned }
        })
      },
      (err: unknown) => {
        if (!active || controller.signal.aborted || isAbortError(err)) return
        setAsyncSvgState({
          source: resolvedSource,
          sanitizedSource: null,
          error: err instanceof Error ? err : new Error(String(err))
        })
      }
    )

    return () => {
      active = false
      controller.abort()
    }
  }, [isSvg, resolvedSource, resource.name])

  const mimeError = useMemo(
    () =>
      inferredMime === null
        ? new Error(`Unsupported or untrusted image MIME type for "${resource.name}".`)
        : undefined,
    [inferredMime, resource.name]
  )

  const currentSvgState =
    isSvg && resolvedSource.kind === 'blob'
      ? asyncSvgState?.source === resolvedSource
        ? asyncSvgState
        : null
      : syncSvgState

  const effectiveSource: ViewerResolvedSource | null =
    inferredMime === null
      ? null
      : isSvg && resolvedSource.kind !== 'url'
        ? (currentSvgState?.sanitizedSource ?? null)
        : resolvedSource

  const imageUrl = useManagedObjectUrl(effectiveSource, inferredMime ?? undefined)

  const currentError =
    mimeError ??
    currentSvgState?.error ??
    (imageError?.source === resolvedSource ? imageError.error : undefined)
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
        autoFitMaxZoom={isSvg ? 1.6 : 1}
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

function normalizeMime(mimeType?: string): string {
  if (!mimeType) return ''
  return mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
}

function extractExtension(name: string, extension?: string): string {
  if (extension && extension.trim().length > 0) {
    return extension.trim().replace(/^\./, '').toLowerCase()
  }
  const dotIdx = name.lastIndexOf('.')
  if (dotIdx <= 0 || dotIdx === name.length - 1) {
    return ''
  }
  return name.slice(dotIdx + 1).toLowerCase()
}

export function inferImageMimeType(
  name: string,
  mimeType?: string,
  extension?: string,
  blobType?: string
): string | null {
  const normalizedMime = normalizeMime(mimeType)
  if (normalizedMime.length > 0 && SAFE_IMAGE_MIMES.has(normalizedMime)) {
    return normalizedMime
  }

  const ext = extractExtension(name, extension)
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
    default: {
      const normalizedBlob = normalizeMime(blobType)
      if (normalizedBlob.length > 0 && SAFE_IMAGE_MIMES.has(normalizedBlob)) {
        return normalizedBlob
      }
      return null
    }
  }
}
