'use client'
// Collapsible Table-of-Contents Outline sidebar for @jeryfan/kumi/markdown-editor (H1-H3 headings with active highlight and jump).
import { useMemo, type HTMLAttributes, type ReactNode, type Ref } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import {
  DEFAULT_MARKDOWN_EDITOR_LABELS,
  type MarkdownEditorLabels,
  type MarkdownHeadingItem
} from './types.js'

export type OutlinePanelSlot =
  | 'root'
  | 'header'
  | 'title'
  | 'count'
  | 'empty'
  | 'list'
  | 'row'
  | 'item'
  | 'itemText'

export interface OutlinePanelProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  readonly headings: readonly MarkdownHeadingItem[]
  readonly activeHeadingId?: string | null
  readonly onSelectHeading: (heading: MarkdownHeadingItem) => void
  readonly labels?: Partial<Pick<MarkdownEditorLabels, 'outlineTitle' | 'outlineEmpty'>>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<OutlinePanelSlot, string>>
  readonly ref?: Ref<HTMLElement>
}

export function OutlinePanel({
  headings,
  activeHeadingId,
  onSelectHeading,
  labels,
  unstyled = false,
  classNames,
  className,
  ref,
  ...rest
}: OutlinePanelProps): ReactNode {
  const { dir } = useKumi()
  const resolvedDir = rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)
  const outlineTitle = labels?.outlineTitle ?? DEFAULT_MARKDOWN_EDITOR_LABELS.outlineTitle
  const outlineEmpty = labels?.outlineEmpty ?? DEFAULT_MARKDOWN_EDITOR_LABELS.outlineEmpty
  const tocHeadings = useMemo(() => headings.filter((heading) => heading.level <= 3), [headings])

  return (
    <aside
      data-slot="outline"
      {...rest}
      ref={ref}
      dir={resolvedDir}
      aria-label={
        rest['aria-labelledby'] ? rest['aria-label'] : (rest['aria-label'] ?? outlineTitle)
      }
      data-kumi-scope={!unstyled ? '' : undefined}
      className={cx(!unstyled && 'kumi-md-outline', classNames?.root, className) || undefined}
    >
      <div
        data-slot="header"
        className={cx(!unstyled && 'kumi-md-outline-header', classNames?.header) || undefined}
      >
        <span
          data-slot="title"
          className={cx(!unstyled && 'kumi-md-outline-title', classNames?.title) || undefined}
        >
          {outlineTitle}
        </span>
        {tocHeadings.length > 0 ? (
          <span
            data-slot="count"
            className={cx(!unstyled && 'kumi-md-outline-count', classNames?.count) || undefined}
          >
            {tocHeadings.length}
          </span>
        ) : null}
      </div>

      {tocHeadings.length === 0 ? (
        <p
          data-slot="empty"
          className={cx(!unstyled && 'kumi-md-outline-empty', classNames?.empty) || undefined}
        >
          {outlineEmpty}
        </p>
      ) : (
        <ul
          data-slot="list"
          className={cx(!unstyled && 'kumi-md-outline-list', classNames?.list) || undefined}
        >
          {tocHeadings.map((heading) => {
            const isActive = heading.id === activeHeadingId
            return (
              <li
                key={heading.id}
                data-slot="row"
                data-level={heading.level}
                className={cx(!unstyled && 'kumi-md-outline-row', classNames?.row) || undefined}
              >
                <button
                  type="button"
                  data-slot="item"
                  data-level={heading.level}
                  data-active={isActive ? '' : undefined}
                  aria-current={isActive ? 'location' : undefined}
                  title={heading.text}
                  onClick={() => onSelectHeading(heading)}
                  className={cx(!unstyled && 'kumi-md-outline-item', classNames?.item) || undefined}
                >
                  <span
                    data-slot="item-text"
                    className={
                      cx(!unstyled && 'kumi-md-outline-item-text', classNames?.itemText) ||
                      undefined
                    }
                  >
                    {heading.text}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </aside>
  )
}
