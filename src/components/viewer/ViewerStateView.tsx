// Unified state cards for FileViewer: loading, error with retry, too-large notice, unsupported fallback, and empty state.
import { AlertCircle, Download, FileQuestion, FileText, FileWarning, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import { formatBytes } from './source.js'
import type { FileViewerLabels, ViewerResource } from './types.js'

export type ViewerStateKind = 'loading' | 'error' | 'too-large' | 'unsupported' | 'empty'

export interface ViewerStateViewProps {
  readonly kind: ViewerStateKind
  readonly resource?: ViewerResource | null
  readonly error?: Error
  readonly actualBytes?: number
  readonly maxBytes?: number
  readonly onRetry?: () => void
  readonly onDownload?: (resource: ViewerResource) => void
  readonly labels: FileViewerLabels
  readonly unstyled?: boolean
  readonly className?: string
}

export function ViewerStateView({
  kind,
  resource,
  error,
  actualBytes,
  maxBytes,
  onRetry,
  onDownload,
  labels,
  unstyled = false,
  className
}: ViewerStateViewProps): ReactNode {
  if (kind === 'loading') {
    return (
      <div
        data-slot="state"
        data-state="loading"
        className={cx(!unstyled && 'kumi-viewer-state', className) || undefined}
      >
        <span aria-hidden="true" className={cx(!unstyled && 'kumi-viewer-spinner') || undefined} />
        <p className={cx(!unstyled && 'kumi-viewer-state-description') || undefined}>
          {labels.loading}
        </p>
      </div>
    )
  }

  if (kind === 'empty') {
    return (
      <div
        data-slot="empty"
        data-state="empty"
        className={cx(!unstyled && 'kumi-viewer-state', className) || undefined}
      >
        <FileText
          size={28}
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-viewer-state-icon') || undefined}
        />
        <p className={cx(!unstyled && 'kumi-viewer-state-description') || undefined}>
          No file selected
        </p>
      </div>
    )
  }

  if (kind === 'error') {
    return (
      <div
        role="alert"
        data-slot="state"
        data-state="error"
        className={cx(!unstyled && 'kumi-viewer-state', className) || undefined}
      >
        <AlertCircle
          size={28}
          aria-hidden="true"
          className={
            cx(!unstyled && 'kumi-viewer-state-icon', !unstyled && 'kumi-viewer-state-danger') ||
            undefined
          }
        />
        <h3 className={cx(!unstyled && 'kumi-viewer-state-title') || undefined}>
          {labels.errorTitle}
        </h3>
        {error?.message ? (
          <p className={cx(!unstyled && 'kumi-viewer-state-description') || undefined}>
            {error.message}
          </p>
        ) : null}
        {onRetry ? (
          <button
            type="button"
            className={cx(!unstyled && 'kumi-viewer-action-btn') || undefined}
            onClick={onRetry}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>{labels.retry}</span>
          </button>
        ) : null}
      </div>
    )
  }

  if (kind === 'too-large') {
    const sizeText = formatBytes(actualBytes ?? resource?.size ?? 0)
    const limitText = formatBytes(maxBytes ?? 0)
    return (
      <div
        data-slot="state"
        data-state="too-large"
        className={cx(!unstyled && 'kumi-viewer-state', className) || undefined}
      >
        <FileWarning
          size={28}
          aria-hidden="true"
          className={
            cx(!unstyled && 'kumi-viewer-state-icon', !unstyled && 'kumi-viewer-state-warning') ||
            undefined
          }
        />
        <h3 className={cx(!unstyled && 'kumi-viewer-state-title') || undefined}>
          {labels.tooLargeTitle}
        </h3>
        <p className={cx(!unstyled && 'kumi-viewer-state-description') || undefined}>
          {labels.tooLargeDescription(sizeText, limitText)}
        </p>
        {resource && onDownload ? (
          <button
            type="button"
            className={cx(!unstyled && 'kumi-viewer-action-btn') || undefined}
            onClick={() => {
              onDownload(resource)
            }}
          >
            <Download size={14} aria-hidden="true" />
            <span>{labels.download}</span>
          </button>
        ) : null}
      </div>
    )
  }

  return (
    <div
      data-slot="state"
      data-state="unsupported"
      className={cx(!unstyled && 'kumi-viewer-state', className) || undefined}
    >
      <FileQuestion
        size={28}
        aria-hidden="true"
        className={cx(!unstyled && 'kumi-viewer-state-icon') || undefined}
      />
      <h3 className={cx(!unstyled && 'kumi-viewer-state-title') || undefined}>
        {labels.unsupportedTitle}
      </h3>
      <p className={cx(!unstyled && 'kumi-viewer-state-description') || undefined}>
        {labels.unsupportedDescription}
      </p>
      {resource ? (
        <p className={cx(!unstyled && 'kumi-viewer-state-meta') || undefined}>
          {resource.name}
          {resource.mimeType ? ` · ${resource.mimeType}` : ''}
          {typeof resource.size === 'number' ? ` · ${formatBytes(resource.size)}` : ''}
        </p>
      ) : null}
      {resource && onDownload ? (
        <button
          type="button"
          className={cx(!unstyled && 'kumi-viewer-action-btn') || undefined}
          onClick={() => {
            onDownload(resource)
          }}
        >
          <Download size={14} aria-hidden="true" />
          <span>{labels.download}</span>
        </button>
      ) : null}
    </div>
  )
}
