'use client'
// Internal inline comment editor and read-only card rendered inside PopoverAdapter for pins and shapes.
import { CheckCircle2, RotateCcw, Trash2, X } from 'lucide-react'
import { useEffect, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { IconButtonAdapter } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import type { ImageAnnotation, ImageAnnotatorLabels } from './types.js'

export interface CommentPopoverContentProps {
  readonly annotation: ImageAnnotation
  readonly pinNumber?: number
  readonly readOnly: boolean
  readonly labels: ImageAnnotatorLabels
  readonly unstyled: boolean
  readonly textareaRef?: RefObject<HTMLTextAreaElement | null>
  readonly onSaveComment: (id: string, comment: string) => void
  readonly onToggleResolved: (id: string) => void
  readonly onDelete: (id: string) => void
  readonly onClose: () => void
}

export function CommentPopoverContent({
  annotation,
  pinNumber,
  readOnly,
  labels,
  unstyled,
  textareaRef,
  onSaveComment,
  onToggleResolved,
  onDelete,
  onClose
}: CommentPopoverContentProps): ReactNode {
  const [draft, setDraft] = useState(annotation.comment ?? '')

  useEffect(() => {
    setDraft(annotation.comment ?? '')
  }, [annotation.id, annotation.comment])

  const isPin = annotation.type === 'pin'
  const isResolved = isPin && Boolean(annotation.resolved)
  const title = isPin
    ? labels.pinTitle(pinNumber ?? 1)
    : annotation.type !== 'freehand' && annotation.label
      ? annotation.label
      : labels.annotationTypeLabel(annotation.type)

  const handleSave = () => {
    onSaveComment(annotation.id, draft.trim())
    onClose()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      handleSave()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
  }

  return (
    <div
      className={cx(!unstyled && 'kumi-image-annotator-popover-body') || undefined}
      data-kumi-annotator-popover=""
    >
      <div className={cx(!unstyled && 'kumi-image-annotator-popover-header') || undefined}>
        <div className={cx(!unstyled && 'kumi-image-annotator-popover-title-group') || undefined}>
          <span
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-image-annotator-popover-dot') || undefined}
            style={{ backgroundColor: annotation.color }}
          />
          <span className={cx(!unstyled && 'kumi-image-annotator-popover-title') || undefined}>
            {title}
          </span>
          {isPin && annotation.author ? (
            <span className={cx(!unstyled && 'kumi-image-annotator-popover-author') || undefined}>
              {annotation.author}
            </span>
          ) : null}
          {isResolved ? (
            <span className={cx(!unstyled && 'kumi-image-annotator-resolved-pill') || undefined}>
              {labels.resolvedBadge}
            </span>
          ) : null}
        </div>
        <IconButtonAdapter
          label={labels.closePopover}
          icon={<X size={13} />}
          showTooltip={false}
          unstyled={unstyled}
          className={cx(!unstyled && 'kumi-image-annotator-popover-close') || undefined}
          onClick={onClose}
        />
      </div>

      {readOnly ? (
        <p className={cx(!unstyled && 'kumi-image-annotator-popover-readonly') || undefined}>
          {annotation.comment && annotation.comment.trim().length > 0
            ? annotation.comment
            : labels.noComment}
        </p>
      ) : (
        <>
          <textarea
            ref={textareaRef}
            value={draft}
            rows={3}
            placeholder={labels.commentPlaceholder}
            aria-label={labels.commentPopoverLabel}
            className={cx(!unstyled && 'kumi-image-annotator-popover-textarea') || undefined}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          <div className={cx(!unstyled && 'kumi-image-annotator-popover-footer') || undefined}>
            <div className={cx(!unstyled && 'kumi-image-annotator-popover-actions') || undefined}>
              {isPin ? (
                <button
                  type="button"
                  className={cx(!unstyled && 'kumi-image-annotator-popover-secondary') || undefined}
                  data-resolved={isResolved ? '' : undefined}
                  onClick={() => onToggleResolved(annotation.id)}
                >
                  {isResolved ? <RotateCcw size={12} /> : <CheckCircle2 size={12} />}
                  <span>{isResolved ? labels.reopenPin : labels.resolvePin}</span>
                </button>
              ) : null}
              <button
                type="button"
                className={cx(!unstyled && 'kumi-image-annotator-popover-danger') || undefined}
                onClick={() => onDelete(annotation.id)}
              >
                <Trash2 size={12} />
                <span>{labels.deleteAnnotation}</span>
              </button>
            </div>
            <button
              type="button"
              className={cx(!unstyled && 'kumi-image-annotator-popover-save') || undefined}
              onClick={handleSave}
            >
              {labels.saveComment}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
