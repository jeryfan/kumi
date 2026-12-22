// Horizontal-first TabbedWorkbench application shell: full-width TopBar over [Rail | Sidebar | Main | Aside] and optional StatusBar.
import { useMemo, type ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import { WorkbenchContext, type WorkbenchContextValue } from './context.js'
import type { TabbedWorkbenchProps } from './types.js'

export function TabbedWorkbench({
  topBar,
  rail,
  sidebar,
  aside,
  statusBar,
  surface = 'framed',
  unstyled = false,
  className,
  classNames,
  ref,
  children,
  ...rest
}: TabbedWorkbenchProps): ReactNode {
  const contextValue = useMemo<WorkbenchContextValue>(
    () => ({ surface, unstyled }),
    [surface, unstyled]
  )

  const hasLeadingChrome = Boolean(rail || sidebar)
  const hasTopBar = topBar !== undefined && topBar !== null

  return (
    <WorkbenchContext value={contextValue}>
      <div
        {...rest}
        ref={ref}
        data-kumi-scope={unstyled ? undefined : ''}
        data-slot="root"
        data-workbench="tabbed"
        data-surface={surface}
        data-has-leading={hasLeadingChrome ? '' : undefined}
        data-has-top-bar={hasTopBar ? '' : undefined}
        className={
          cx(!unstyled && 'kumi-workbench kumi-workbench-tabbed', className, classNames?.root) ||
          undefined
        }
      >
        {topBar !== undefined && topBar !== null ? (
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
          {rail !== undefined && rail !== null ? (
            <div
              data-slot="rail-slot"
              className={cx(!unstyled && 'kumi-workbench-rail-slot', classNames?.rail) || undefined}
            >
              {rail}
            </div>
          ) : null}

          {sidebar !== undefined && sidebar !== null ? (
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

          {aside !== undefined && aside !== null ? (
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

        {statusBar !== undefined && statusBar !== null ? (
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
