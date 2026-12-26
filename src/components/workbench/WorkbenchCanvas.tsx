// Primary workbench content canvas supporting elevated framed sheet or flush flat surface plus optional header slot.
import type { ReactNode } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { useWorkbench } from './context.js'
import type { WorkbenchCanvasProps } from './types.js'

export function WorkbenchCanvas({
  surface: propSurface,
  header,
  unstyled: propUnstyled,
  className,
  classNames,
  ref,
  children,
  ...rest
}: WorkbenchCanvasProps): ReactNode {
  const { density } = useKumi()
  const shellContext = useWorkbench()
  const surface = propSurface ?? shellContext.surface
  const unstyled = propUnstyled ?? shellContext.unstyled
  const hasHeader = hasRenderableNode(header)

  return (
    <main
      {...rest}
      ref={ref}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density === 'compact' ? 'compact' : undefined}
      data-slot="canvas"
      data-surface={surface}
      className={cx(!unstyled && 'kumi-workbench-canvas', classNames?.root, className) || undefined}
    >
      <div
        data-slot="canvas-frame"
        data-surface={surface}
        className={cx(!unstyled && 'kumi-workbench-canvas-frame', classNames?.frame) || undefined}
      >
        {hasHeader ? (
          <div
            data-slot="canvas-header"
            className={
              cx(!unstyled && 'kumi-workbench-canvas-header', classNames?.header) || undefined
            }
          >
            {header}
          </div>
        ) : null}

        <div
          data-slot="canvas-body"
          className={cx(!unstyled && 'kumi-workbench-canvas-body', classNames?.body) || undefined}
        >
          {children}
        </div>
      </div>
    </main>
  )
}
