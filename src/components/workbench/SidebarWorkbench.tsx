// Vertical-first SidebarWorkbench application shell: full-height [Rail | Sidebar] beside [Header / Content | Aside] and optional resizable [RightPanel].
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { WorkbenchContext, type WorkbenchContextValue } from './context.js'
import type { SidebarWorkbenchProps } from './types.js'
import { useResizablePane } from './useResizablePane.js'

const DEFAULT_RIGHT_PANEL_WIDTH = 340
const DEFAULT_RIGHT_PANEL_MIN_WIDTH = 260
const DEFAULT_RIGHT_PANEL_MAX_WIDTH = 560
const DEFAULT_RIGHT_PANEL_RESIZE_LABEL = 'Resize right panel'
const DEFAULT_RIGHT_PANEL_LABEL = 'Right panel'

export function SidebarWorkbench({
  rail,
  sidebar,
  header,
  aside,
  rightPanel,
  rightPanelOpen: controlledRightPanelOpen,
  defaultRightPanelOpen = true,
  onRightPanelOpenChange,
  rightPanelWidth: controlledRightPanelWidth,
  defaultRightPanelWidth = DEFAULT_RIGHT_PANEL_WIDTH,
  onRightPanelWidthChange,
  rightPanelMinWidth = DEFAULT_RIGHT_PANEL_MIN_WIDTH,
  rightPanelMaxWidth = DEFAULT_RIGHT_PANEL_MAX_WIDTH,
  rightPanelResizable = true,
  rightPanelResizeLabel = DEFAULT_RIGHT_PANEL_RESIZE_LABEL,
  rightPanelLabel = DEFAULT_RIGHT_PANEL_LABEL,
  surface = 'framed',
  unstyled = false,
  className,
  classNames,
  ref,
  children,
  ...rest
}: SidebarWorkbenchProps): ReactNode {
  const { density } = useKumi()

  const hasRail = hasRenderableNode(rail)
  const hasSidebar = hasRenderableNode(sidebar)
  const hasHeader = hasRenderableNode(header)
  const hasAside = hasRenderableNode(aside)
  const hasRightPanel = hasRenderableNode(rightPanel)
  const hasLeadingChrome = hasRail || hasSidebar

  const [uncontrolledRightPanelOpen, setUncontrolledRightPanelOpen] =
    useState<boolean>(defaultRightPanelOpen)
  const isRightPanelOpen =
    controlledRightPanelOpen !== undefined ? controlledRightPanelOpen : uncontrolledRightPanelOpen
  const showRightPanel = hasRightPanel && isRightPanelOpen

  const setRightPanelOpen = useCallback(
    (next: boolean) => {
      if (controlledRightPanelOpen === undefined) {
        setUncontrolledRightPanelOpen(next)
      }
      onRightPanelOpenChange?.(next)
    },
    [controlledRightPanelOpen, onRightPanelOpenChange]
  )

  const {
    currentWidth: currentRightPanelWidth,
    minWidth: resolvedRightMinWidth,
    maxWidth: resolvedRightMaxWidth,
    resizing: rightPanelResizing,
    handleRef: rightResizeHandleRef,
    handleProps: rightResizeHandleProps
  } = useResizablePane({
    active: showRightPanel && rightPanelResizable,
    edge: 'start',
    width: controlledRightPanelWidth,
    defaultWidth: defaultRightPanelWidth,
    minWidth: rightPanelMinWidth,
    maxWidth: rightPanelMaxWidth,
    onWidthChange: onRightPanelWidthChange
  })

  const contextValue = useMemo<WorkbenchContextValue>(
    () => ({
      surface,
      unstyled,
      rightPanelOpen: showRightPanel,
      setRightPanelOpen
    }),
    [setRightPanelOpen, showRightPanel, surface, unstyled]
  )

  return (
    <WorkbenchContext value={contextValue}>
      <div
        {...rest}
        ref={ref}
        data-kumi-scope={unstyled ? undefined : ''}
        data-kumi-density={density === 'compact' ? 'compact' : undefined}
        data-slot="root"
        data-workbench="sidebar"
        data-surface={surface}
        data-has-leading={hasLeadingChrome ? '' : undefined}
        data-has-right-panel={showRightPanel ? '' : undefined}
        className={
          cx(
            !unstyled && 'kumi-workbench kumi-workbench-sidebar-shell',
            classNames?.root,
            className
          ) || undefined
        }
      >
        <div
          data-slot="body"
          className={cx(!unstyled && 'kumi-workbench-body', classNames?.body) || undefined}
        >
          {hasRail ? (
            <div
              data-slot="rail-slot"
              className={cx(!unstyled && 'kumi-workbench-rail-slot', classNames?.rail) || undefined}
            >
              {rail}
            </div>
          ) : null}

          {hasSidebar ? (
            <div
              data-slot="sidebar-slot"
              className={
                cx(!unstyled && 'kumi-workbench-sidebar-slot', classNames?.sidebar) || undefined
              }
            >
              {sidebar}
            </div>
          ) : null}

          <div
            data-slot="main"
            className={
              cx(!unstyled && 'kumi-workbench-main kumi-workbench-main-column', classNames?.main) ||
              undefined
            }
          >
            {hasHeader ? (
              <div
                data-slot="header-slot"
                className={
                  cx(!unstyled && 'kumi-workbench-header-slot', classNames?.header) || undefined
                }
              >
                {header}
              </div>
            ) : null}

            <div
              data-slot="content-row"
              className={
                cx(!unstyled && 'kumi-workbench-content-row', classNames?.content) || undefined
              }
            >
              <div className={cx(!unstyled && 'kumi-workbench-content-stage') || undefined}>
                {children}
              </div>

              {hasAside ? (
                <div
                  data-slot="aside-slot"
                  className={
                    cx(!unstyled && 'kumi-workbench-aside-slot', classNames?.aside) || undefined
                  }
                >
                  {aside}
                </div>
              ) : null}
            </div>
          </div>

          {showRightPanel ? (
            <aside
              aria-label={rightPanelLabel}
              data-slot="workbench-right-panel"
              data-state="open"
              data-resizing={rightPanelResizing ? '' : undefined}
              style={{ width: `${currentRightPanelWidth}px` }}
              className={
                cx(!unstyled && 'kumi-workbench-right-panel', classNames?.rightPanel) || undefined
              }
            >
              {rightPanelResizable ? (
                <div
                  ref={rightResizeHandleRef}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={rightPanelResizeLabel}
                  aria-valuemin={resolvedRightMinWidth}
                  aria-valuemax={resolvedRightMaxWidth}
                  aria-valuenow={currentRightPanelWidth}
                  tabIndex={0}
                  data-slot="workbench-right-resize-handle"
                  data-resizing={rightPanelResizing ? '' : undefined}
                  className={
                    cx(!unstyled && 'kumi-workbench-right-resize', classNames?.rightResizeHandle) ||
                    undefined
                  }
                  {...rightResizeHandleProps}
                />
              ) : null}
              <div className={cx(!unstyled && 'kumi-workbench-right-panel-body') || undefined}>
                {rightPanel}
              </div>
            </aside>
          ) : null}
        </div>
      </div>
    </WorkbenchContext>
  )
}
