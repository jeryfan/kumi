// Horizontal-first TabbedWorkbench application shell: full-width TopBar over [Rail | Sidebar | Main | Aside].
import { useMemo, type ReactNode } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { WorkbenchContext, type WorkbenchContextValue } from './context.js'
import type { TabbedWorkbenchProps } from './types.js'

export function TabbedWorkbench({
  topBar,
  rail,
  sidebar,
  aside,
  surface = 'framed',
  unstyled = false,
  className,
  classNames,
  ref,
  children,
  ...rest
}: TabbedWorkbenchProps): ReactNode {
  const { density } = useKumi()
  const contextValue = useMemo<WorkbenchContextValue>(
    () => ({ surface, unstyled }),
    [surface, unstyled]
  )

  const hasTopBar = hasRenderableNode(topBar)
  const hasRail = hasRenderableNode(rail)
  const hasSidebar = hasRenderableNode(sidebar)
  const hasAside = hasRenderableNode(aside)
  const hasLeadingChrome = hasRail || hasSidebar

  return (
    <WorkbenchContext value={contextValue}>
      <div
        {...rest}
        ref={ref}
        data-kumi-scope={unstyled ? undefined : ''}
        data-kumi-density={density === 'compact' ? 'compact' : undefined}
        data-slot="root"
        data-workbench="tabbed"
        data-surface={surface}
        data-has-leading={hasLeadingChrome ? '' : undefined}
        data-has-top-bar={hasTopBar ? '' : undefined}
        className={
          cx(!unstyled && 'kumi-workbench kumi-workbench-tabbed', classNames?.root, className) ||
          undefined
        }
      >
        {hasTopBar ? (
          <div
            data-slot="top-bar-slot"
            className={
              cx(!unstyled && 'kumi-workbench-topbar-slot', classNames?.topBar) || undefined
            }
          >
            {topBar}
          </div>
        ) : null}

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
            className={cx(!unstyled && 'kumi-workbench-main', classNames?.main) || undefined}
          >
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
    </WorkbenchContext>
  )
}
