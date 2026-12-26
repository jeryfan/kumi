// Collapsible and pointer/keyboard-resizable workbench sidebar panel supporting structured/custom headers and LTR/RTL layouts.
import {
  useCallback,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { useKumi } from '../../provider/index.js'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { useWorkbench } from './context.js'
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
  open: controlledOpen,
  defaultOpen = true,
  onOpenChange,
  width: controlledWidth,
  defaultWidth = DEFAULT_SIDEBAR_WIDTH,
  onWidthChange,
  minWidth = DEFAULT_MIN_WIDTH,
  maxWidth = DEFAULT_MAX_WIDTH,
  resizable = true,
  title,
  headerActions,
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
  const { density } = useKumi()
  const shellContext = useWorkbench()
  const unstyled = propUnstyled ?? shellContext.unstyled

  const resolvedAriaLabel =
    rest['aria-label'] ?? ariaLabel ?? labels?.sidebar ?? DEFAULT_WORKBENCH_SIDEBAR_LABELS.sidebar
  const resolvedResizeLabel =
    resizeLabel ?? labels?.resizeHandle ?? DEFAULT_WORKBENCH_SIDEBAR_LABELS.resizeHandle

  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
  const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen

  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) {
        setUncontrolledOpen(next)
      }
      onOpenChange?.(next)
    },
    [controlledOpen, onOpenChange]
  )

  const hasCustomHeader = hasRenderableNode(header)
  const hasTitle = hasRenderableNode(title)
  const hasHeaderActions = hasRenderableNode(headerActions)
  const hasStructuredHeader = !hasCustomHeader && (hasTitle || hasHeaderActions)
  const hasHeader = hasCustomHeader || hasStructuredHeader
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

  const handleResizeKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        setOpen(false)
        return
      }
      handleProps.onKeyDown(event)
    },
    [handleProps, setOpen]
  )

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
      data-kumi-density={density === 'compact' ? 'compact' : undefined}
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
          data-structured={hasStructuredHeader ? '' : undefined}
          className={
            cx(!unstyled && 'kumi-workbench-sidebar-header', classNames?.header) || undefined
          }
        >
          {hasCustomHeader ? (
            header
          ) : (
            <>
              {hasTitle ? (
                <div
                  data-slot="sidebar-title"
                  className={
                    cx(!unstyled && 'kumi-workbench-sidebar-title', classNames?.title) || undefined
                  }
                >
                  {title}
                </div>
              ) : null}

              {hasHeaderActions ? (
                <div
                  data-slot="sidebar-header-actions"
                  className={
                    cx(
                      !unstyled && 'kumi-workbench-sidebar-header-actions',
                      classNames?.headerActions
                    ) || undefined
                  }
                >
                  {headerActions}
                </div>
              ) : null}
            </>
          )}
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
          onKeyDown={handleResizeKeyDown}
        />
      ) : null}
    </aside>
  )
}
