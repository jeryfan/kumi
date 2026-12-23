// Collapsible hierarchical outline sidebar rail shared by MarkdownViewer and PdfViewer.
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import type { ViewerOutlineItem } from './types.js'

export interface ViewerOutlineRailProps {
  readonly items: readonly ViewerOutlineItem[]
  readonly activeId?: string | null
  readonly onSelect: (item: ViewerOutlineItem) => void
  readonly title?: string
  readonly emptyMessage?: string
  /** Hide the inner header when rendered inside FileViewer's floating/docked rail chrome. */
  readonly hideHeader?: boolean
  readonly unstyled?: boolean
  readonly className?: string
}

interface OutlineListProps {
  readonly items: readonly ViewerOutlineItem[]
  readonly activeId?: string | null
  readonly collapsedIds: ReadonlySet<string>
  readonly onToggleCollapse: (id: string) => void
  readonly onSelect: (item: ViewerOutlineItem) => void
  readonly unstyled: boolean
}

function OutlineList({
  items,
  activeId,
  collapsedIds,
  onToggleCollapse,
  onSelect,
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
                  aria-label={isCollapsed ? `Expand ${item.label}` : `Collapse ${item.label}`}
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
                unstyled={unstyled}
              />
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

export function ViewerOutlineRail({
  items,
  activeId,
  onSelect,
  title = 'Outline',
  emptyMessage = 'No headings',
  hideHeader = false,
  unstyled = false,
  className
}: ViewerOutlineRailProps): ReactNode {
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(() => new Set())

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
      aria-label={title}
      data-slot="outline-rail"
      className={cx(!unstyled && 'kumi-outline-rail', className) || undefined}
    >
      {!hideHeader ? (
        <div className={cx(!unstyled && 'kumi-rail-header') || undefined}>{title}</div>
      ) : null}
      {items.length === 0 ? (
        <p className={cx(!unstyled && 'kumi-rail-empty') || undefined}>{emptyMessage}</p>
      ) : (
        <OutlineList
          items={items}
          activeId={activeId}
          collapsedIds={collapsedIds}
          onToggleCollapse={handleToggleCollapse}
          onSelect={onSelect}
          unstyled={unstyled}
        />
      )}
    </nav>
  )
}
