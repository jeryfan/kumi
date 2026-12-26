'use client'
// Internal-only shared quote card, image gallery, file attachment cards, and lossless inline editor blocks for MessageBubble and AgentThread (not publicly exported).
import {
  ArrowUp,
  File,
  FileArchive,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Plus,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { cx, mergeRefs } from '../../utils/index.js'
import {
  classifyFileAttachment,
  formatAttachmentBytes,
  partitionAttachments,
  resolveAttachmentExtension,
  resolveAttachmentThumbnailUrl
} from './attachmentUtils.js'
import type { AgentAttachment, AiLabels, MessageQuoteRef } from './types.js'
import { sanitizeExternalUrl, sanitizePreviewUrl } from './urlSafety.js'

const EDIT_TEXTAREA_MAX_HEIGHT = 320

export interface MessageQuoteBlockProps {
  readonly quote: MessageQuoteRef
  readonly labels: Pick<AiLabels, 'quoteDeleted' | 'jumpToQuotedMessage' | 'attachmentsLabel'>
  readonly onQuoteClick?: (messageId: string) => void
  readonly unstyled: boolean
  readonly className?: string
  readonly slotName?: string
}

export interface MessageAttachmentsGridProps {
  readonly attachments: readonly AgentAttachment[]
  readonly labels: Pick<AiLabels, 'previewImage' | 'openFile'>
  readonly onPreviewAttachment?: (attachment: AgentAttachment) => void
  readonly unstyled: boolean
  readonly imagesClassName?: string
  readonly filesClassName?: string
}

export interface MessageInlineEditorProps {
  readonly text: string
  readonly attachments: readonly AgentAttachment[]
  readonly quote: MessageQuoteRef | null
  readonly labels: Pick<
    AiLabels,
    | 'edit'
    | 'cancel'
    | 'saveAndResend'
    | 'removeAttachment'
    | 'removeQuote'
    | 'quoteDeleted'
    | 'attachFiles'
    | 'attachmentsLabel'
    | 'escapeKey'
    | 'submitShortcutKey'
  >
  readonly textareaRef: RefObject<HTMLTextAreaElement | null>
  readonly allowAttachmentOnlySave?: boolean
  readonly onTextChange: (next: string) => void
  readonly onRemoveAttachment: (attachmentId: string) => void
  readonly onRemoveQuote: () => void
  readonly onAttachFiles?: (files: readonly File[]) => void
  readonly onCancel: () => void
  readonly onSave: () => void
  readonly unstyled: boolean
  readonly className?: string
}

export function MessageQuoteBlock({
  quote,
  labels,
  onQuoteClick,
  unstyled,
  className,
  slotName = 'bubble-quote'
}: MessageQuoteBlockProps): ReactNode {
  const safeThumb = quote.deleted ? undefined : sanitizePreviewUrl(quote.thumbnailUrl)
  const previewText = quote.deleted
    ? labels.quoteDeleted
    : quote.previewText && quote.previewText.trim().length > 0
      ? quote.previewText
      : quote.attachmentCount && quote.attachmentCount > 0
        ? labels.attachmentsLabel(quote.attachmentCount)
        : ''

  const inner = (
    <>
      <span className={cx(!unstyled && 'kumi-ai-quote-bar') || undefined} aria-hidden="true" />
      <span className={cx(!unstyled && 'kumi-ai-quote-content') || undefined}>
        <span className={cx(!unstyled && 'kumi-ai-quote-author') || undefined}>
          {quote.authorName}
        </span>
        {previewText ? (
          <span
            data-deleted={quote.deleted ? '' : undefined}
            className={cx(!unstyled && 'kumi-ai-quote-text') || undefined}
          >
            {previewText}
          </span>
        ) : null}
      </span>
      {safeThumb ? (
        <img
          src={safeThumb}
          alt=""
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-ai-quote-thumb') || undefined}
        />
      ) : null}
    </>
  )

  if (!quote.deleted && onQuoteClick) {
    return (
      <button
        type="button"
        data-slot={slotName}
        aria-label={`${labels.jumpToQuotedMessage}: ${quote.authorName}`}
        className={cx(!unstyled && 'kumi-ai-quote-block', className) || undefined}
        onClick={() => onQuoteClick(quote.messageId)}
      >
        {inner}
      </button>
    )
  }

  return (
    <div
      data-slot={slotName}
      data-deleted={quote.deleted ? '' : undefined}
      data-interactive="false"
      className={cx(!unstyled && 'kumi-ai-quote-block', className) || undefined}
    >
      {inner}
    </div>
  )
}

export function MessageAttachmentsGrid({
  attachments,
  labels,
  onPreviewAttachment,
  unstyled,
  imagesClassName,
  filesClassName
}: MessageAttachmentsGridProps): ReactNode {
  if (attachments.length === 0) return null
  const { images, files } = partitionAttachments(attachments)
  const imageLayout = images.length <= 1 ? 'single' : images.length <= 4 ? 'grid-2' : 'grid-3'

  return (
    <>
      {images.length > 0 ? (
        <div
          data-slot="bubble-images"
          data-layout={imageLayout}
          data-count={images.length}
          className={cx(!unstyled && 'kumi-ai-image-grid', imagesClassName) || undefined}
        >
          {images.map(({ attachment, src }) => {
            const tileStyle: CSSProperties | undefined =
              imageLayout === 'single' &&
              typeof attachment.width === 'number' &&
              typeof attachment.height === 'number' &&
              attachment.width > 0 &&
              attachment.height > 0
                ? { aspectRatio: `${attachment.width} / ${attachment.height}` }
                : undefined
            const imgNode = (
              <img
                src={src}
                alt={attachment.name}
                loading="lazy"
                className={cx(!unstyled && 'kumi-ai-image-img') || undefined}
              />
            )

            if (onPreviewAttachment) {
              return (
                <button
                  key={attachment.id}
                  type="button"
                  aria-label={labels.previewImage(attachment.name)}
                  style={tileStyle}
                  className={cx(!unstyled && 'kumi-ai-image-tile') || undefined}
                  onClick={() => onPreviewAttachment(attachment)}
                >
                  {imgNode}
                </button>
              )
            }

            return (
              <div
                key={attachment.id}
                data-interactive="false"
                style={tileStyle}
                className={cx(!unstyled && 'kumi-ai-image-tile') || undefined}
              >
                {imgNode}
              </div>
            )
          })}
        </div>
      ) : null}

      {files.length > 0 ? (
        <div
          data-slot="bubble-files"
          className={cx(!unstyled && 'kumi-ai-file-list', filesClassName) || undefined}
        >
          {files.map((attachment) => {
            const ext = resolveAttachmentExtension(attachment)
            const safeUrl = sanitizeExternalUrl(attachment.url)
            const cardInner = (
              <>
                <span
                  className={cx(!unstyled && 'kumi-ai-file-icon') || undefined}
                  aria-hidden="true"
                >
                  {renderFileCategoryIcon(attachment)}
                </span>
                <span className={cx(!unstyled && 'kumi-ai-file-info') || undefined}>
                  <span className={cx(!unstyled && 'kumi-ai-file-name') || undefined}>
                    {attachment.name}
                  </span>
                  {attachment.size !== undefined || ext ? (
                    <span className={cx(!unstyled && 'kumi-ai-file-meta') || undefined}>
                      {ext ? ext.toUpperCase() : null}
                      {ext && attachment.size !== undefined ? ' · ' : null}
                      {attachment.size !== undefined
                        ? formatAttachmentBytes(attachment.size)
                        : null}
                    </span>
                  ) : null}
                </span>
              </>
            )

            if (onPreviewAttachment) {
              return (
                <button
                  key={attachment.id}
                  type="button"
                  aria-label={labels.openFile(attachment.name)}
                  className={cx(!unstyled && 'kumi-ai-file-card') || undefined}
                  onClick={() => onPreviewAttachment(attachment)}
                >
                  {cardInner}
                </button>
              )
            }

            if (safeUrl) {
              return (
                <a
                  key={attachment.id}
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={labels.openFile(attachment.name)}
                  className={cx(!unstyled && 'kumi-ai-file-card') || undefined}
                >
                  {cardInner}
                </a>
              )
            }

            return (
              <div
                key={attachment.id}
                data-interactive="false"
                className={cx(!unstyled && 'kumi-ai-file-card') || undefined}
              >
                {cardInner}
              </div>
            )
          })}
        </div>
      ) : null}
    </>
  )
}

export function MessageInlineEditor({
  text,
  attachments,
  quote,
  labels,
  textareaRef,
  allowAttachmentOnlySave = true,
  onTextChange,
  onRemoveAttachment,
  onRemoveQuote,
  onAttachFiles,
  onCancel,
  onSave,
  unstyled,
  className
}: MessageInlineEditorProps): ReactNode {
  const isComposingRef = useRef(false)
  const localTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const mergedTextareaRef = useMemo(() => mergeRefs(textareaRef, localTextareaRef), [textareaRef])
  const canSave = text.trim().length > 0 || (allowAttachmentOnlySave && attachments.length > 0)

  // Auto-resize borderless textarea smoothly to content height so text never jumps on edit entry.
  const syncTextareaHeight = useCallback(() => {
    const el = localTextareaRef.current
    if (!el) return
    const prevScrollTop = el.scrollTop
    el.style.height = 'auto'
    const scrollH = el.scrollHeight
    const nextHeight = Math.min(scrollH, EDIT_TEXTAREA_MAX_HEIGHT)
    el.style.height = `${Math.max(24, nextHeight)}px`
    const exceedsMax = scrollH > EDIT_TEXTAREA_MAX_HEIGHT
    el.style.overflowY = exceedsMax ? 'auto' : 'hidden'
    if (exceedsMax) {
      el.scrollTop = prevScrollTop
    }
  }, [])

  useIsomorphicLayoutEffect(() => {
    syncTextareaHeight()
  }, [text, syncTextareaHeight])

  useEffect(() => {
    const el = localTextareaRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastWidth = el.clientWidth
    const observer = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? el.clientWidth
      if (Math.abs(nextWidth - lastWidth) >= 0.5) {
        lastWidth = nextWidth
        syncTextareaHeight()
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [syncTextareaHeight])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing || isComposingRef.current || event.keyCode === 229) {
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      if (canSave) {
        onSave()
      }
    }
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = event.target.files ? Array.from(event.target.files) : []
    event.target.value = ''
    if (files.length > 0) {
      onAttachFiles?.(files)
    }
  }

  return (
    <div
      data-slot="bubble-editor"
      className={cx(!unstyled && 'kumi-ai-edit-wrap', className) || undefined}
    >
      {quote ? (
        <div className={cx(!unstyled && 'kumi-ai-edit-quote') || undefined}>
          <span className={cx(!unstyled && 'kumi-ai-quote-bar') || undefined} aria-hidden="true" />
          <span className={cx(!unstyled && 'kumi-ai-quote-content') || undefined}>
            <span className={cx(!unstyled && 'kumi-ai-quote-author') || undefined}>
              {quote.authorName}
            </span>
            <span className={cx(!unstyled && 'kumi-ai-quote-text') || undefined}>
              {quote.deleted
                ? labels.quoteDeleted
                : quote.previewText ||
                  (quote.attachmentCount ? labels.attachmentsLabel(quote.attachmentCount) : '')}
            </span>
          </span>
          <button
            type="button"
            aria-label={labels.removeQuote}
            className={cx(!unstyled && 'kumi-ai-composer-quote-dismiss') || undefined}
            onClick={onRemoveQuote}
          >
            <X size={12.5} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {attachments.length > 0 ? (
        <div className={cx(!unstyled && 'kumi-ai-edit-attachments') || undefined}>
          {attachments.map((att) => {
            const safeThumb = resolveAttachmentThumbnailUrl(att)
            return (
              <span
                key={att.id}
                data-has-preview={safeThumb ? '' : undefined}
                className={cx(!unstyled && 'kumi-ai-attachment-chip') || undefined}
              >
                {safeThumb ? (
                  <img
                    src={safeThumb}
                    alt=""
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-ai-attachment-thumb') || undefined}
                  />
                ) : (
                  renderFileCategoryIcon(att, 13)
                )}
                <span className={cx(!unstyled && 'kumi-ai-attachment-name') || undefined}>
                  {att.name}
                </span>
                {att.size !== undefined ? (
                  <span className={cx(!unstyled && 'kumi-ai-attachment-size') || undefined}>
                    {formatAttachmentBytes(att.size)}
                  </span>
                ) : null}
                <button
                  type="button"
                  aria-label={labels.removeAttachment(att.name)}
                  className={cx(!unstyled && 'kumi-ai-attachment-remove') || undefined}
                  onClick={() => onRemoveAttachment(att.id)}
                >
                  <X size={11.5} aria-hidden="true" />
                </button>
              </span>
            )
          })}
        </div>
      ) : null}

      <textarea
        ref={mergedTextareaRef}
        rows={1}
        value={text}
        aria-label={labels.edit}
        style={{ maxHeight: EDIT_TEXTAREA_MAX_HEIGHT }}
        className={cx(!unstyled && 'kumi-ai-edit-textarea') || undefined}
        onChange={(event) => onTextChange(event.target.value)}
        onCompositionStart={() => {
          isComposingRef.current = true
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false
        }}
        onKeyDown={handleKeyDown}
      />

      <div className={cx(!unstyled && 'kumi-ai-edit-footer') || undefined}>
        <div className={cx(!unstyled && 'kumi-ai-edit-footer-left') || undefined}>
          {onAttachFiles ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                hidden
                multiple
                tabIndex={-1}
                aria-hidden="true"
                onChange={handleFileChange}
              />
              <button
                type="button"
                aria-label={labels.attachFiles}
                className={cx(!unstyled && 'kumi-ai-edit-add-file') || undefined}
                onClick={() => fileInputRef.current?.click()}
              >
                <Plus size={15} strokeWidth={1.9} aria-hidden="true" />
              </button>
            </>
          ) : null}
          <span className={cx(!unstyled && 'kumi-ai-edit-hint') || undefined} aria-hidden="true">
            <span>{labels.escapeKey}</span>
            <span className={cx(!unstyled && 'kumi-ai-edit-hint-dot') || undefined}>·</span>
            <span>{labels.submitShortcutKey ?? 'Ctrl/⌘↵'}</span>
          </span>
        </div>

        <div className={cx(!unstyled && 'kumi-ai-edit-actions') || undefined}>
          <button
            type="button"
            className={cx(!unstyled && 'kumi-ai-edit-cancel-btn') || undefined}
            onClick={onCancel}
          >
            {labels.cancel}
          </button>
          <button
            type="button"
            disabled={!canSave}
            className={cx(!unstyled && 'kumi-ai-edit-save-btn') || undefined}
            onClick={() => {
              if (canSave) onSave()
            }}
          >
            <span>{labels.saveAndResend}</span>
            <ArrowUp size={13.5} strokeWidth={2.3} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )
}

export function renderFileCategoryIcon(attachment: AgentAttachment, size = 15): ReactNode {
  switch (classifyFileAttachment(attachment)) {
    case 'code':
      return <FileCode2 size={size} aria-hidden="true" />
    case 'spreadsheet':
      return <FileSpreadsheet size={size} aria-hidden="true" />
    case 'archive':
      return <FileArchive size={size} aria-hidden="true" />
    case 'document':
      return <FileText size={size} aria-hidden="true" />
    default:
      return <File size={size} aria-hidden="true" />
  }
}
