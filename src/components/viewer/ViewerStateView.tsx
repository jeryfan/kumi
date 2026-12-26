// Unified state cards for FileViewer: loading, error with retry, too-large notice, unsupported fallback, and empty state.
import {
  AlertCircle,
  Download,
  FileQuestion,
  FileText,
  FileWarning,
  Loader2,
  RefreshCw
} from 'lucide-react'
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import { cx } from '../../utils/index.js'
import { getResourceExtension } from './registry.js'
import { formatBytes } from './source.js'
import type { FileViewerLabels, ViewerResource } from './types.js'

export type ViewerStateKind = 'loading' | 'error' | 'too-large' | 'unsupported' | 'empty'

export interface ViewerStateViewProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'resource'
> {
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
  readonly ref?: Ref<HTMLDivElement>
}

type LoadingSkeletonVariant = 'document' | 'slide' | 'sheet'

function resolveLoadingVariant(resource?: ViewerResource | null): LoadingSkeletonVariant {
  const ext = resource ? getResourceExtension(resource) : ''
  const mime = resource?.mimeType?.toLowerCase() ?? ''
  if (
    ext === 'xlsx' ||
    ext === 'csv' ||
    ext === 'tsv' ||
    mime.includes('spreadsheet') ||
    mime === 'text/csv' ||
    mime === 'text/tab-separated-values'
  ) {
    return 'sheet'
  }
  if (ext === 'pptx' || mime.includes('presentation')) {
    return 'slide'
  }
  return 'document'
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
  className,
  ref,
  ...rest
}: ViewerStateViewProps): ReactNode {
  if (kind === 'loading') {
    const variant = resolveLoadingVariant(resource)
    return (
      <div
        {...rest}
        ref={ref}
        role="status"
        aria-label={labels.loading}
        data-kumi-scope={unstyled ? undefined : ''}
        data-slot="state"
        data-state="loading"
        data-loading-variant={variant}
        className={
          cx(!unstyled && 'kumi-viewer-state kumi-viewer-state-loading', className) || undefined
        }
      >
        <div
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-viewer-loading-bar') || undefined}
        />

        <div
          aria-hidden="true"
          data-slot="loading-skeleton"
          className={
            cx(
              !unstyled && 'kumi-viewer-skeleton',
              !unstyled && `kumi-viewer-skeleton-${variant}`
            ) || undefined
          }
        >
          {variant === 'sheet' ? (
            <>
              <div className={cx(!unstyled && 'kumi-viewer-skeleton-sheet-bar') || undefined} />
              <div className={cx(!unstyled && 'kumi-viewer-skeleton-sheet-grid') || undefined}>
                {Array.from({ length: 16 }, (_, idx) => (
                  <span
                    key={`cell-${idx}`}
                    className={
                      cx(
                        !unstyled && 'kumi-viewer-skeleton-block',
                        !unstyled && idx < 4 && 'kumi-viewer-skeleton-header-cell'
                      ) || undefined
                    }
                  />
                ))}
              </div>
            </>
          ) : variant === 'slide' ? (
            <div className={cx(!unstyled && 'kumi-viewer-skeleton-slide-frame') || undefined}>
              <span
                className={
                  cx(!unstyled && 'kumi-viewer-skeleton-block kumi-viewer-skeleton-line-lg') ||
                  undefined
                }
              />
              <span
                className={
                  cx(!unstyled && 'kumi-viewer-skeleton-block kumi-viewer-skeleton-line-sm') ||
                  undefined
                }
              />
              <div className={cx(!unstyled && 'kumi-viewer-skeleton-slide-cols') || undefined}>
                <span
                  className={
                    cx(!unstyled && 'kumi-viewer-skeleton-block kumi-viewer-skeleton-card') ||
                    undefined
                  }
                />
                <span
                  className={
                    cx(!unstyled && 'kumi-viewer-skeleton-block kumi-viewer-skeleton-card') ||
                    undefined
                  }
                />
              </div>
            </div>
          ) : (
            <div className={cx(!unstyled && 'kumi-viewer-skeleton-doc-page') || undefined}>
              <span
                className={
                  cx(!unstyled && 'kumi-viewer-skeleton-block kumi-viewer-skeleton-line-lg') ||
                  undefined
                }
              />
              <span
                className={
                  cx(!unstyled && 'kumi-viewer-skeleton-block kumi-viewer-skeleton-line-md') ||
                  undefined
                }
              />
              <span
                className={
                  cx(!unstyled && 'kumi-viewer-skeleton-block kumi-viewer-skeleton-media') ||
                  undefined
                }
              />
              <span
                className={
                  cx(!unstyled && 'kumi-viewer-skeleton-block kumi-viewer-skeleton-line-full') ||
                  undefined
                }
              />
              <span
                className={
                  cx(!unstyled && 'kumi-viewer-skeleton-block kumi-viewer-skeleton-line-md') ||
                  undefined
                }
              />
              <span
                className={
                  cx(!unstyled && 'kumi-viewer-skeleton-block kumi-viewer-skeleton-line-sm') ||
                  undefined
                }
              />
            </div>
          )}
        </div>

        <div
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-viewer-loading-pill') || undefined}
        >
          <Loader2
            size={18}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-viewer-spinner') || undefined}
          />
        </div>
      </div>
    )
  }

  if (kind === 'empty') {
    return (
      <div
        {...rest}
        ref={ref}
        data-kumi-scope={unstyled ? undefined : ''}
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
          {labels.emptyDescription ?? 'No file selected'}
        </p>
      </div>
    )
  }

  if (kind === 'error') {
    return (
      <div
        {...rest}
        ref={ref}
        role="alert"
        data-kumi-scope={unstyled ? undefined : ''}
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
        {...rest}
        ref={ref}
        data-kumi-scope={unstyled ? undefined : ''}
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
      {...rest}
      ref={ref}
      data-kumi-scope={unstyled ? undefined : ''}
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
