'use client'
// Internal collapsible right sidebar listing pins and shapes with comment snippets and selection sync.
import { ArrowUpRight, Check, MessageSquare, Pencil, Square, Trash2, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButtonAdapter } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import { getPinDisplayNumber } from './geometry.js'
import type { ImageAnnotation, ImageAnnotatorLabels } from './types.js'

export interface AnnotationSidebarProps {
  readonly annotations: readonly ImageAnnotation[]
  readonly selectedId: string | null
  readonly readOnly: boolean
  readonly labels: ImageAnnotatorLabels
  readonly unstyled: boolean
  readonly className?: string
  readonly onSelect: (id: string) => void
  readonly onOpenComment: (id: string) => void
  readonly onDelete: (id: string) => void
  readonly onClose: () => void
}

export function AnnotationSidebar({
  annotations,
  selectedId,
  readOnly,
  labels,
  unstyled,
  className,
  onSelect,
  onOpenComment,
  onDelete,
  onClose
}: AnnotationSidebarProps): ReactNode {
  return (
    <aside
      aria-label={labels.sidebarTitle}
      className={cx(!unstyled && 'kumi-image-annotator-sidebar', className) || undefined}
    >
      <div className={cx(!unstyled && 'kumi-image-annotator-sidebar-header') || undefined}>
        <div className={cx(!unstyled && 'kumi-image-annotator-sidebar-heading') || undefined}>
          <span className={cx(!unstyled && 'kumi-image-annotator-sidebar-title') || undefined}>
            {labels.sidebarTitle}
          </span>
          <span className={cx(!unstyled && 'kumi-image-annotator-sidebar-count') || undefined}>
            {annotations.length}
          </span>
        </div>
        <IconButtonAdapter
          label={labels.closeSidebar}
          icon={<X size={14} />}
          unstyled={unstyled}
          onClick={onClose}
        />
      </div>

      {annotations.length === 0 ? (
        <div className={cx(!unstyled && 'kumi-image-annotator-sidebar-empty') || undefined}>
          <MessageSquare size={18} aria-hidden="true" />
          <p>{labels.sidebarEmpty}</p>
        </div>
      ) : (
        <ul className={cx(!unstyled && 'kumi-image-annotator-sidebar-list') || undefined}>
          {annotations.map((annotation) => {
            const isSelected = annotation.id === selectedId
            const isPin = annotation.type === 'pin'
            const pinNumber = isPin ? getPinDisplayNumber(annotation, annotations) : null
            const isResolved = isPin && Boolean(annotation.resolved)
            const heading = isPin
              ? labels.pinTitle(pinNumber ?? 1)
              : annotation.type !== 'freehand' && annotation.label
                ? annotation.label
                : labels.annotationTypeLabel(annotation.type)
            const snippet = annotation.comment?.trim()

            return (
              <li
                key={annotation.id}
                className={cx(!unstyled && 'kumi-image-annotator-sidebar-item') || undefined}
                data-selected={isSelected ? '' : undefined}
                data-resolved={isResolved ? '' : undefined}
              >
                <button
                  type="button"
                  className={cx(!unstyled && 'kumi-image-annotator-sidebar-item-btn') || undefined}
                  aria-pressed={isSelected}
                  onClick={() => onSelect(annotation.id)}
                >
                  <span
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-image-annotator-sidebar-badge') || undefined}
                    data-kind={annotation.type}
                    style={{
                      backgroundColor: isPin ? annotation.color : undefined,
                      color: isPin ? '#ffffff' : annotation.color,
                      borderColor: isPin ? undefined : annotation.color
                    }}
                  >
                    {isPin ? (
                      isResolved ? (
                        <Check size={11} strokeWidth={2.6} />
                      ) : (
                        pinNumber
                      )
                    ) : annotation.type === 'rect' ? (
                      <Square size={11} />
                    ) : annotation.type === 'arrow' ? (
                      <ArrowUpRight size={12} />
                    ) : (
                      <Pencil size={11} />
                    )}
                  </span>

                  <span
                    className={cx(!unstyled && 'kumi-image-annotator-sidebar-meta') || undefined}
                  >
                    <span
                      className={
                        cx(!unstyled && 'kumi-image-annotator-sidebar-row-head') || undefined
                      }
                    >
                      <span
                        className={
                          cx(!unstyled && 'kumi-image-annotator-sidebar-item-title') || undefined
                        }
                      >
                        {heading}
                      </span>
                      {isPin && annotation.author ? (
                        <span
                          className={
                            cx(!unstyled && 'kumi-image-annotator-sidebar-author') || undefined
                          }
                        >
                          {annotation.author}
                        </span>
                      ) : null}
                      {isResolved ? (
                        <span
                          className={
                            cx(!unstyled && 'kumi-image-annotator-resolved-pill') || undefined
                          }
                        >
                          {labels.resolvedBadge}
                        </span>
                      ) : null}
                    </span>
                    <span
                      className={
                        cx(!unstyled && 'kumi-image-annotator-sidebar-snippet') || undefined
                      }
                      data-empty={!snippet ? '' : undefined}
                    >
                      {snippet || labels.noComment}
                    </span>
                  </span>
                </button>

                <div
                  className={
                    cx(!unstyled && 'kumi-image-annotator-sidebar-item-actions') || undefined
                  }
                >
                  <IconButtonAdapter
                    label={`${labels.editComment}: ${heading}`}
                    icon={<MessageSquare size={12} />}
                    showTooltip={false}
                    unstyled={unstyled}
                    onClick={() => onOpenComment(annotation.id)}
                  />
                  {!readOnly ? (
                    <IconButtonAdapter
                      label={`${labels.deleteAnnotation}: ${heading}`}
                      icon={<Trash2 size={12} />}
                      showTooltip={false}
                      unstyled={unstyled}
                      onClick={() => onDelete(annotation.id)}
                    />
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </aside>
  )
}
