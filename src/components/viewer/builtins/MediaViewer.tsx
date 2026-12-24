// Built-in zero-dependency native audio/video MediaViewer with metadata summary and StrictMode-safe ObjectURL management.
import { useState, type ReactNode } from 'react'
import { cx } from '../../../utils/index.js'
import { useViewerStatus } from '../context.js'
import { formatBytes } from '../source.js'
import type { ViewerRenderContext } from '../types.js'
import { useManagedObjectUrl } from '../useObjectUrl.js'

export interface MediaViewerProps {
  readonly context: ViewerRenderContext
}

interface MediaMetadata {
  readonly duration?: number
  readonly width?: number
  readonly height?: number
}

const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'opus', 'weba'])

export function MediaViewer({ context }: MediaViewerProps): ReactNode {
  const { resource, resolvedSource, unstyled } = context
  const [mediaError, setMediaError] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly error: Error
  } | null>(null)
  const [metadataState, setMetadataState] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly metadata: MediaMetadata
  } | null>(null)

  const isAudio = isAudioResource(resource.name, resource.mimeType, resource.extension)
  const inferredMime = inferMediaMimeType(resource.name, resource.mimeType, resource.extension)
  const mediaUrl = useManagedObjectUrl(resolvedSource, inferredMime)

  const currentError = mediaError?.source === resolvedSource ? mediaError.error : undefined
  const metadata: MediaMetadata =
    metadataState?.source === resolvedSource ? metadataState.metadata : {}
  useViewerStatus(currentError ? 'error' : mediaUrl ? 'ready' : 'loading', currentError)

  if (!mediaUrl || currentError) {
    return null
  }

  const metaParts: string[] = []
  const displayMime = resource.mimeType ?? inferredMime
  if (displayMime) metaParts.push(displayMime)
  if (typeof resource.size === 'number') metaParts.push(formatBytes(resource.size))
  if (metadata.width && metadata.height) metaParts.push(`${metadata.width} × ${metadata.height}`)
  if (typeof metadata.duration === 'number' && Number.isFinite(metadata.duration)) {
    metaParts.push(formatDuration(metadata.duration))
  }

  return (
    <div data-slot="media-viewer" className={cx(!unstyled && 'kumi-media-viewer') || undefined}>
      {isAudio ? (
        <audio
          controls
          src={mediaUrl}
          aria-label={resource.name}
          className={cx(!unstyled && 'kumi-media-audio') || undefined}
          onLoadedMetadata={(event) => {
            setMetadataState({
              source: resolvedSource,
              metadata: { duration: event.currentTarget.duration }
            })
          }}
          onError={() => {
            setMediaError({
              source: resolvedSource,
              error: new Error(`Failed to load audio "${resource.name}".`)
            })
          }}
        />
      ) : (
        <div className={cx(!unstyled && 'kumi-media-stage') || undefined}>
          <video
            controls
            src={mediaUrl}
            aria-label={resource.name}
            className={cx(!unstyled && 'kumi-media-video') || undefined}
            onLoadedMetadata={(event) => {
              setMetadataState({
                source: resolvedSource,
                metadata: {
                  duration: event.currentTarget.duration,
                  width: event.currentTarget.videoWidth,
                  height: event.currentTarget.videoHeight
                }
              })
            }}
            onError={() => {
              setMediaError({
                source: resolvedSource,
                error: new Error(`Failed to load video "${resource.name}".`)
              })
            }}
          />
        </div>
      )}

      <div data-slot="media-meta" className={cx(!unstyled && 'kumi-media-meta') || undefined}>
        <span className={cx(!unstyled && 'kumi-media-name') || undefined}>{resource.name}</span>
        {metaParts.length > 0 ? (
          <span className={cx(!unstyled && 'kumi-media-details') || undefined}>
            {metaParts.join(' · ')}
          </span>
        ) : null}
      </div>
    </div>
  )
}

function isAudioResource(name: string, mimeType?: string, extension?: string): boolean {
  if (mimeType) {
    const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
    if (normalized.startsWith('audio/')) return true
    if (normalized.startsWith('video/')) return false
  }
  const ext = (extension ?? name.split('.').pop() ?? '').replace(/^\./, '').toLowerCase()
  return AUDIO_EXTS.has(ext)
}

function inferMediaMimeType(
  name: string,
  mimeType?: string,
  extension?: string
): string | undefined {
  if (mimeType && mimeType.trim().length > 0) {
    return mimeType
  }
  const ext = (extension ?? name.split('.').pop() ?? '').replace(/^\./, '').toLowerCase()
  switch (ext) {
    case 'mp4':
    case 'm4v':
      return 'video/mp4'
    case 'webm':
      return 'video/webm'
    case 'ogv':
      return 'video/ogg'
    case 'mov':
      return 'video/quicktime'
    case 'mp3':
      return 'audio/mpeg'
    case 'wav':
      return 'audio/wav'
    case 'ogg':
    case 'opus':
      return 'audio/ogg'
    case 'flac':
      return 'audio/flac'
    case 'aac':
      return 'audio/aac'
    case 'm4a':
      return 'audio/mp4'
    case 'weba':
      return 'audio/webm'
    default:
      return undefined
  }
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const paddedSecs = String(secs).padStart(2, '0')
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${paddedSecs}`
  }
  return `${mins}:${paddedSecs}`
}
