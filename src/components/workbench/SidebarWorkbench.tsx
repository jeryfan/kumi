// Vertical-first SidebarWorkbench application shell: full-height [Rail | Sidebar] beside [Header / Content | Aside].
import { useMemo, type ReactNode } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { WorkbenchContext, type WorkbenchContextValue } from './context.js'
import type { SidebarWorkbenchProps } from './types.js'

export function SidebarWorkbench({
  rail,
  sidebar,
  header,
  aside,
  surface = 'framed',
  unstyled = false,
  className,
  classNames,
  ref,
  children,
  ...rest
}: SidebarWorkbenchProps): ReactNode {
  const { density } = useKumi()
  const contextValue = useMemo<WorkbenchContextValue>(
    () => ({ surface, unstyled }),
    [surface, unstyled]
  )

  const hasRail = hasRenderableNode(rail)
  const hasSidebar = hasRenderableNode(sidebar)
  const hasHeader = hasRenderableNode(header)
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
        data-workbench="sidebar"
        data-surface={surface}
        data-has-leading={hasLeadingChrome ? '' : undefined}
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
        </div>
      </div>
    </WorkbenchContext>
  )
}
