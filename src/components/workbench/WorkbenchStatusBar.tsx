// Slim optional bottom status strip for workbench shells with leading, center, and trailing slots.
import type { ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import { useWorkbenchContext } from './context.js'
import type { WorkbenchStatusBarProps } from './types.js'

export function WorkbenchStatusBar({
  leading,
  center,
  trailing,
  ariaLabel = 'Status bar',
  unstyled: propUnstyled,
  className,
  classNames,
  ref,
  ...rest
}: WorkbenchStatusBarProps): ReactNode {
  const shellContext = useWorkbenchContext()
  const unstyled = propUnstyled ?? shellContext.unstyled

  return (
    <footer
      {...rest}
      ref={ref}
      aria-label={ariaLabel}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="status-bar"
      className={
        cx(!unstyled && 'kumi-workbench-statusbar', className, classNames?.root) || undefined
      }
    >
      <div
        data-slot="status-bar-leading"
        className={
          cx(!unstyled && 'kumi-workbench-statusbar-leading', classNames?.leading) || undefined
        }
      >
        {leading}
      </div>

      {center !== undefined && center !== null ? (
        <div
          data-slot="status-bar-center"
          className={
            cx(!unstyled && 'kumi-workbench-statusbar-center', classNames?.center) || undefined
          }
        >
          {center}
        </div>
      ) : null}

      <div
        data-slot="status-bar-trailing"
        className={
          cx(!unstyled && 'kumi-workbench-statusbar-trailing', classNames?.trailing) || undefined
        }
      >
        {trailing}
      </div>
    </footer>
  )
}
