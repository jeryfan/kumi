// Unified workbench top chrome header with leading, center (e.g. detached TabGroup.Bar), and trailing slots plus optional desktop drag region.
import type { ReactNode } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { useWorkbench } from './context.js'
import type { WorkbenchTopBarProps } from './types.js'

export function WorkbenchTopBar({
  leading,
  center,
  trailing,
  windowDragRegion = false,
  unstyled: propUnstyled,
  className,
  classNames,
  ref,
  ...rest
}: WorkbenchTopBarProps): ReactNode {
  const { density } = useKumi()
  const shellContext = useWorkbench()
  const unstyled = propUnstyled ?? shellContext.unstyled
  const hasLeading = hasRenderableNode(leading)
  const hasTrailing = hasRenderableNode(trailing)

  return (
    <header
      {...rest}
      ref={ref}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density === 'compact' ? 'compact' : undefined}
      data-slot="top-bar"
      data-drag-region={windowDragRegion ? '' : undefined}
      className={cx(!unstyled && 'kumi-workbench-topbar', classNames?.root, className) || undefined}
    >
      {hasLeading ? (
        <div
          data-slot="top-bar-leading"
          className={
            cx(!unstyled && 'kumi-workbench-topbar-leading', classNames?.leading) || undefined
          }
        >
          {leading}
        </div>
      ) : null}

      <div
        data-slot="top-bar-center"
        className={cx(!unstyled && 'kumi-workbench-topbar-center', classNames?.center) || undefined}
      >
        {center}
      </div>

      {hasTrailing ? (
        <div
          data-slot="top-bar-trailing"
          className={
            cx(!unstyled && 'kumi-workbench-topbar-trailing', classNames?.trailing) || undefined
          }
        >
          {trailing}
        </div>
      ) : null}
    </header>
  )
}
