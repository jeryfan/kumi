// Collapsible Table-of-Contents Outline sidebar for @jeryfan/kumi/markdown-editor (H1-H3 headings with active highlight and jump).
import { useMemo, type ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import type { MarkdownEditorLabels, MarkdownHeadingItem } from './types.js'

export interface OutlinePanelProps {
  readonly headings: readonly MarkdownHeadingItem[]
  readonly activeHeadingId?: string | null
  readonly onSelectHeading: (heading: MarkdownHeadingItem) => void
  readonly labels: Pick<MarkdownEditorLabels, 'outlineTitle' | 'outlineEmpty'>
  readonly unstyled?: boolean
  readonly className?: string
}

export function OutlinePanel({
  headings,
  activeHeadingId,
  onSelectHeading,
  labels,
  unstyled = false,
  className
}: OutlinePanelProps): ReactNode {
  const tocHeadings = useMemo(() => headings.filter((heading) => heading.level <= 3), [headings])

  return (
    <aside
      aria-label={labels.outlineTitle}
      className={cx(!unstyled && 'kumi-md-outline', className) || undefined}
    >
      <div className={cx(!unstyled && 'kumi-md-outline-header') || undefined}>
        <span className={cx(!unstyled && 'kumi-md-outline-title') || undefined}>
          {labels.outlineTitle}
        </span>
        {tocHeadings.length > 0 ? (
          <span className={cx(!unstyled && 'kumi-md-outline-count') || undefined}>
            {tocHeadings.length}
          </span>
        ) : null}
      </div>

      {tocHeadings.length === 0 ? (
        <p className={cx(!unstyled && 'kumi-md-outline-empty') || undefined}>
          {labels.outlineEmpty}
        </p>
      ) : (
        <nav aria-label={labels.outlineTitle}>
          <ul className={cx(!unstyled && 'kumi-md-outline-list') || undefined}>
            {tocHeadings.map((heading) => {
              const isActive = heading.id === activeHeadingId
              return (
                <li
                  key={heading.id}
                  data-level={heading.level}
                  className={cx(!unstyled && 'kumi-md-outline-row') || undefined}
                >
                  <button
                    type="button"
                    data-level={heading.level}
                    data-active={isActive ? '' : undefined}
                    aria-current={isActive ? 'location' : undefined}
                    title={heading.text}
                    onClick={() => onSelectHeading(heading)}
                    className={cx(!unstyled && 'kumi-md-outline-item') || undefined}
                  >
                    <span className={cx(!unstyled && 'kumi-md-outline-item-text') || undefined}>
                      {heading.text}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>
      )}
    </aside>
  )
}
