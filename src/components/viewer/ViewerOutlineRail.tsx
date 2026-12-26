// Collapsible hierarchical outline sidebar rail shared by MarkdownViewer and PdfViewer.
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState, type HTMLAttributes, type ReactNode, type Ref } from 'react'
import { cx } from '../../utils/index.js'
import {
  DEFAULT_FILE_VIEWER_LABELS,
  type FileViewerLabels,
  type ViewerOutlineItem
} from './types.js'

export interface ViewerOutlineRailProps extends Omit<
  HTMLAttributes<HTMLElement>,
  'title' | 'onSelect' | 'children'
> {
  readonly items: readonly ViewerOutlineItem[]
  readonly activeId?: string | null
  readonly onSelect: (item: ViewerOutlineItem) => void
  readonly title?: string
  readonly emptyMessage?: string
  readonly expandItemLabel?: (label: string) => string
  readonly collapseItemLabel?: (label: string) => string
  /** Optional FileViewerLabels for localized title, empty message, and expand/collapse ARIA labels. */
  readonly labels?: Partial<FileViewerLabels>
  /** Hide the inner header when rendered inside FileViewer's floating/docked rail chrome. */
  readonly hideHeader?: boolean
  readonly unstyled?: boolean
  readonly className?: string
  readonly ref?: Ref<HTMLElement>
}

export function ViewerOutlineRail({
  items,
  activeId,
  onSelect,
  title,
  emptyMessage,
  expandItemLabel,
  collapseItemLabel,
  labels,
  hideHeader = false,
  unstyled = false,
  className,
  ref,
  ...rest
}: ViewerOutlineRailProps): ReactNode {
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(() => new Set())

  const resolvedTitle = title ?? labels?.outline ?? DEFAULT_FILE_VIEWER_LABELS.outline
  const resolvedEmpty =
    emptyMessage ?? labels?.emptyOutline ?? DEFAULT_FILE_VIEWER_LABELS.emptyOutline
  const formatExpandLabel =
    expandItemLabel ?? labels?.expandOutlineItem ?? DEFAULT_FILE_VIEWER_LABELS.expandOutlineItem
  const formatCollapseLabel =
    collapseItemLabel ??
    labels?.collapseOutlineItem ??
    DEFAULT_FILE_VIEWER_LABELS.collapseOutlineItem

  const handleToggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  return (
    <nav
      {...rest}
      ref={ref}
      aria-label={resolvedTitle}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="outline-rail"
      className={cx(!unstyled && 'kumi-outline-rail', className) || undefined}
    >
      {!hideHeader ? (
        <div className={cx(!unstyled && 'kumi-rail-header') || undefined}>{resolvedTitle}</div>
      ) : null}
      {items.length === 0 ? (
        <p className={cx(!unstyled && 'kumi-rail-empty') || undefined}>{resolvedEmpty}</p>
      ) : (
        <OutlineList
          items={items}
          activeId={activeId}
          collapsedIds={collapsedIds}
          onToggleCollapse={handleToggleCollapse}
          onSelect={onSelect}
          formatExpandLabel={formatExpandLabel}
          formatCollapseLabel={formatCollapseLabel}
          unstyled={unstyled}
        />
      )}
    </nav>
  )
}

interface OutlineListProps {
  readonly items: readonly ViewerOutlineItem[]
  readonly activeId?: string | null
  readonly collapsedIds: ReadonlySet<string>
  readonly onToggleCollapse: (id: string) => void
  readonly onSelect: (item: ViewerOutlineItem) => void
  readonly formatExpandLabel: (label: string) => string
  readonly formatCollapseLabel: (label: string) => string
  readonly unstyled: boolean
}

function OutlineList({
  items,
  activeId,
  collapsedIds,
  onToggleCollapse,
  onSelect,
  formatExpandLabel,
  formatCollapseLabel,
  unstyled
}: OutlineListProps): ReactNode {
  return (
    <ul className={cx(!unstyled && 'kumi-outline-list') || undefined}>
      {items.map((item) => {
        const hasChildren = Boolean(item.children && item.children.length > 0)
        const isCollapsed = collapsedIds.has(item.id)
        const isActive = activeId === item.id
        const indentPx = Math.max(0, item.level - 1) * 12

        return (
          <li key={item.id} className={cx(!unstyled && 'kumi-outline-item') || undefined}>
            <div
              className={cx(!unstyled && 'kumi-outline-row') || undefined}
              style={{ paddingInlineStart: `${indentPx}px` }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  aria-label={
                    isCollapsed ? formatExpandLabel(item.label) : formatCollapseLabel(item.label)
                  }
                  aria-expanded={!isCollapsed}
                  className={cx(!unstyled && 'kumi-outline-chevron') || undefined}
                  onClick={() => {
                    onToggleCollapse(item.id)
                  }}
                >
                  {isCollapsed ? (
                    <ChevronRight
                      size={13}
                      className={cx(!unstyled && 'kumi-outline-chevron-collapsed') || undefined}
                    />
                  ) : (
                    <ChevronDown size={13} />
                  )}
                </button>
              ) : (
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-outline-chevron-spacer') || undefined}
                />
              )}
              <button
                type="button"
                aria-current={isActive ? 'location' : undefined}
                data-active={isActive ? '' : undefined}
                title={item.label}
                className={cx(!unstyled && 'kumi-outline-btn') || undefined}
                onClick={() => {
                  onSelect(item)
                }}
              >
                {item.label}
              </button>
            </div>
            {hasChildren && !isCollapsed && item.children ? (
              <OutlineList
                items={item.children}
                activeId={activeId}
                collapsedIds={collapsedIds}
                onToggleCollapse={onToggleCollapse}
                onSelect={onSelect}
                formatExpandLabel={formatExpandLabel}
                formatCollapseLabel={formatCollapseLabel}
                unstyled={unstyled}
              />
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
