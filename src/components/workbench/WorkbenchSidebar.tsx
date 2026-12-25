// Collapsible and pointer/keyboard-resizable workbench sidebar panel supporting LTR and RTL layouts.
import type { CSSProperties, ReactNode } from 'react'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { useWorkbenchContext } from './context.js'
import type { WorkbenchSidebarLabels, WorkbenchSidebarProps } from './types.js'
import { useResizablePane } from './useResizablePane.js'

const DEFAULT_SIDEBAR_WIDTH = 240
const DEFAULT_MIN_WIDTH = 180
const DEFAULT_MAX_WIDTH = 420

export const DEFAULT_WORKBENCH_SIDEBAR_LABELS: WorkbenchSidebarLabels = {
  sidebar: 'Sidebar',
  resizeHandle: 'Resize sidebar'
}

export function WorkbenchSidebar({
  open = true,
  width: controlledWidth,
  defaultWidth = DEFAULT_SIDEBAR_WIDTH,
  onWidthChange,
  minWidth = DEFAULT_MIN_WIDTH,
  maxWidth = DEFAULT_MAX_WIDTH,
  resizable = true,
  header,
  footer,
  children,
  ariaLabel,
  resizeLabel,
  labels,
  unstyled: propUnstyled,
  className,
  classNames,
  style,
  ref,
  ...rest
}: WorkbenchSidebarProps): ReactNode {
  const shellContext = useWorkbenchContext()
  const unstyled = propUnstyled ?? shellContext.unstyled

  const resolvedAriaLabel =
    rest['aria-label'] ?? ariaLabel ?? labels?.sidebar ?? DEFAULT_WORKBENCH_SIDEBAR_LABELS.sidebar
  const resolvedResizeLabel =
    resizeLabel ?? labels?.resizeHandle ?? DEFAULT_WORKBENCH_SIDEBAR_LABELS.resizeHandle

  const isOpen = open
  const hasHeader = hasRenderableNode(header)
  const hasFooter = hasRenderableNode(footer)

  const {
    currentWidth,
    minWidth: resolvedMinWidth,
    maxWidth: resolvedMaxWidth,
    resizing,
    handleRef,
    handleProps
  } = useResizablePane({
    active: isOpen && resizable,
    edge: 'end',
    width: controlledWidth,
    defaultWidth,
    minWidth,
    maxWidth,
    onWidthChange
  })

  const mergedStyle: CSSProperties = {
    ...style,
    width: isOpen ? `${currentWidth}px` : undefined
  }

  return (
    <aside
      {...rest}
      ref={ref}
      hidden={!isOpen}
      inert={!isOpen || undefined}
      aria-label={resolvedAriaLabel}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="sidebar"
      data-state={isOpen ? 'open' : 'closed'}
      data-resizing={resizing ? '' : undefined}
      style={mergedStyle}
      className={
        cx(!unstyled && 'kumi-workbench-sidebar', classNames?.root, className) || undefined
      }
    >
      {hasHeader ? (
        <div
          data-slot="sidebar-header"
          className={
            cx(!unstyled && 'kumi-workbench-sidebar-header', classNames?.header) || undefined
          }
        >
          {header}
        </div>
      ) : null}

      <div
        data-slot="sidebar-body"
        className={cx(!unstyled && 'kumi-workbench-sidebar-body', classNames?.body) || undefined}
      >
        {children}
      </div>

      {hasFooter ? (
        <div
          data-slot="sidebar-footer"
          className={
            cx(!unstyled && 'kumi-workbench-sidebar-footer', classNames?.footer) || undefined
          }
        >
          {footer}
        </div>
      ) : null}

      {resizable && isOpen ? (
        <div
          ref={handleRef}
          role="separator"
          aria-orientation="vertical"
          aria-label={resolvedResizeLabel}
          aria-valuemin={resolvedMinWidth}
          aria-valuemax={resolvedMaxWidth}
          aria-valuenow={currentWidth}
          tabIndex={0}
          data-slot="sidebar-resize-handle"
          data-resizing={resizing ? '' : undefined}
          className={
            cx(!unstyled && 'kumi-workbench-sidebar-resize', classNames?.resizeHandle) || undefined
          }
          {...handleProps}
        />
      ) : null}
    </aside>
  )
}
