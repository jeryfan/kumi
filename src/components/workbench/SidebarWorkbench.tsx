// Vertical-first SidebarWorkbench application shell: full-height [Rail | Sidebar] beside [Header / Content / BottomPanel | Aside], optional [RightPanel], and full-width [StatusBar].
import { useMemo, type ReactNode } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { WorkbenchContext } from './context.js'
import type { SidebarWorkbenchProps, WorkbenchContextValue } from './types.js'
import {
  DEFAULT_BOTTOM_PANEL_HEIGHT,
  DEFAULT_BOTTOM_PANEL_MAX_HEIGHT,
  DEFAULT_BOTTOM_PANEL_MIN_HEIGHT,
  DEFAULT_RIGHT_PANEL_MAX_WIDTH,
  DEFAULT_RIGHT_PANEL_MIN_WIDTH,
  DEFAULT_RIGHT_PANEL_WIDTH,
  DEFAULT_WORKBENCH_LABELS,
  useWorkbenchAuxiliaryPanels
} from './useWorkbenchAuxiliaryPanels.js'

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
  rightPanelResizeLabel,
  rightPanelLabel,
  bottomPanel,
  bottomPanelOpen: controlledBottomPanelOpen,
  defaultBottomPanelOpen = true,
  onBottomPanelOpenChange,
  bottomPanelHeight: controlledBottomPanelHeight,
  defaultBottomPanelHeight = DEFAULT_BOTTOM_PANEL_HEIGHT,
  onBottomPanelHeightChange,
  bottomPanelMinHeight = DEFAULT_BOTTOM_PANEL_MIN_HEIGHT,
  bottomPanelMaxHeight = DEFAULT_BOTTOM_PANEL_MAX_HEIGHT,
  bottomPanelResizable = true,
  bottomPanelResizeLabel,
  bottomPanelLabel,
  labels,
  statusBar,
  surface = 'framed',
  unstyled = false,
  className,
  classNames,
  ref,
  children,
  ...rest
}: SidebarWorkbenchProps): ReactNode {
  const { density } = useKumi()

  const resolvedRightPanelLabel =
    rightPanelLabel ?? labels?.rightPanel ?? DEFAULT_WORKBENCH_LABELS.rightPanel
  const resolvedRightPanelResizeLabel =
    rightPanelResizeLabel ??
    labels?.rightPanelResizeHandle ??
    DEFAULT_WORKBENCH_LABELS.rightPanelResizeHandle
  const resolvedBottomPanelLabel =
    bottomPanelLabel ?? labels?.bottomPanel ?? DEFAULT_WORKBENCH_LABELS.bottomPanel
  const resolvedBottomPanelResizeLabel =
    bottomPanelResizeLabel ??
    labels?.bottomPanelResizeHandle ??
    DEFAULT_WORKBENCH_LABELS.bottomPanelResizeHandle

  const hasRail = hasRenderableNode(rail)
  const hasSidebar = hasRenderableNode(sidebar)
  const hasHeader = hasRenderableNode(header)
  const hasAside = hasRenderableNode(aside)
  const hasRightPanel = hasRenderableNode(rightPanel)
  const hasBottomPanel = hasRenderableNode(bottomPanel)
  const hasStatusBar = hasRenderableNode(statusBar)
  const hasLeadingChrome = hasRail || hasSidebar

  const {
    showRightPanel,
    setRightPanelOpen,
    rightPane,
    showBottomPanel,
    setBottomPanelOpen,
    bottomPane
  } = useWorkbenchAuxiliaryPanels({
    hasRightPanel,
    rightPanelOpen: controlledRightPanelOpen,
    defaultRightPanelOpen,
    onRightPanelOpenChange,
    rightPanelWidth: controlledRightPanelWidth,
    defaultRightPanelWidth,
    onRightPanelWidthChange,
    rightPanelMinWidth,
    rightPanelMaxWidth,
    rightPanelResizable,
    hasBottomPanel,
    bottomPanelOpen: controlledBottomPanelOpen,
    defaultBottomPanelOpen,
    onBottomPanelOpenChange,
    bottomPanelHeight: controlledBottomPanelHeight,
    defaultBottomPanelHeight,
    onBottomPanelHeightChange,
    bottomPanelMinHeight,
    bottomPanelMaxHeight,
    bottomPanelResizable
  })

  const contextValue = useMemo<WorkbenchContextValue>(
    () => ({
      surface,
      unstyled,
      rightPanelOpen: showRightPanel,
      setRightPanelOpen,
      bottomPanelOpen: showBottomPanel,
      setBottomPanelOpen
    }),
    [setBottomPanelOpen, setRightPanelOpen, showBottomPanel, showRightPanel, surface, unstyled]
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
        data-has-bottom-panel={showBottomPanel ? '' : undefined}
        data-has-status-bar={hasStatusBar ? '' : undefined}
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

            {showBottomPanel ? (
              <section
                aria-label={resolvedBottomPanelLabel}
                data-slot="workbench-bottom-panel"
                data-state="open"
                data-resizing={bottomPane.resizing ? '' : undefined}
                style={{ height: `${bottomPane.currentSize}px` }}
                className={
                  cx(!unstyled && 'kumi-workbench-bottom-panel', classNames?.bottomPanel) ||
                  undefined
                }
              >
                {bottomPanelResizable ? (
                  <div
                    ref={bottomPane.handleRef}
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label={resolvedBottomPanelResizeLabel}
                    aria-valuemin={bottomPane.minSize}
                    aria-valuemax={bottomPane.maxSize}
                    aria-valuenow={bottomPane.currentSize}
                    tabIndex={0}
                    data-slot="workbench-bottom-resize-handle"
                    data-resizing={bottomPane.resizing ? '' : undefined}
                    className={
                      cx(
                        !unstyled && 'kumi-workbench-bottom-resize',
                        classNames?.bottomResizeHandle
                      ) || undefined
                    }
                    {...bottomPane.handleProps}
                  />
                ) : null}
                <div className={cx(!unstyled && 'kumi-workbench-bottom-panel-body') || undefined}>
                  {bottomPanel}
                </div>
              </section>
            ) : null}
          </div>

          {showRightPanel ? (
            <aside
              aria-label={resolvedRightPanelLabel}
              data-slot="workbench-right-panel"
              data-state="open"
              data-resizing={rightPane.resizing ? '' : undefined}
              style={{ width: `${rightPane.currentWidth}px` }}
              className={
                cx(!unstyled && 'kumi-workbench-right-panel', classNames?.rightPanel) || undefined
              }
            >
              {rightPanelResizable ? (
                <div
                  ref={rightPane.handleRef}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={resolvedRightPanelResizeLabel}
                  aria-valuemin={rightPane.minWidth}
                  aria-valuemax={rightPane.maxWidth}
                  aria-valuenow={rightPane.currentWidth}
                  tabIndex={0}
                  data-slot="workbench-right-resize-handle"
                  data-resizing={rightPane.resizing ? '' : undefined}
                  className={
                    cx(!unstyled && 'kumi-workbench-right-resize', classNames?.rightResizeHandle) ||
                    undefined
                  }
                  {...rightPane.handleProps}
                />
              ) : null}
              <div className={cx(!unstyled && 'kumi-workbench-right-panel-body') || undefined}>
                {rightPanel}
              </div>
            </aside>
          ) : null}
        </div>

        {hasStatusBar ? (
          <div
            data-slot="status-bar-slot"
            className={
              cx(!unstyled && 'kumi-workbench-statusbar-slot', classNames?.statusBar) || undefined
            }
          >
            {statusBar}
          </div>
        ) : null}
      </div>
    </WorkbenchContext>
  )
}
