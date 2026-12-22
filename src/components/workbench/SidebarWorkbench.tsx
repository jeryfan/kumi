// Vertical-first SidebarWorkbench application shell: full-height [Rail | Sidebar] beside [Header / Content | Aside] and optional StatusBar.
import { useMemo, type ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import { WorkbenchContext, type WorkbenchContextValue } from './context.js'
import type { SidebarWorkbenchProps } from './types.js'

export function SidebarWorkbench({
  rail,
  sidebar,
  header,
  aside,
  statusBar,
  surface = 'framed',
  unstyled = false,
  className,
  classNames,
  ref,
  children,
  ...rest
}: SidebarWorkbenchProps): ReactNode {
  const contextValue = useMemo<WorkbenchContextValue>(
    () => ({ surface, unstyled }),
    [surface, unstyled]
  )

  const hasLeadingChrome = Boolean(rail || sidebar)

  return (
    <WorkbenchContext value={contextValue}>
      <div
        {...rest}
        ref={ref}
        data-kumi-scope={unstyled ? undefined : ''}
        data-slot="root"
        data-workbench="sidebar"
        data-surface={surface}
        data-has-leading={hasLeadingChrome ? '' : undefined}
        className={
          cx(
            !unstyled && 'kumi-workbench kumi-workbench-sidebar-shell',
            className,
            classNames?.root
          ) || undefined
        }
      >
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
            className={
              cx(!unstyled && 'kumi-workbench-main kumi-workbench-main-column', classNames?.main) ||
              undefined
            }
          >
            {header !== undefined && header !== null ? (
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
          </div>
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
