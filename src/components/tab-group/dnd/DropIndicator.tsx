// Visual insertion indicator line rendered during TabGroup drag-and-drop reordering and external drops.
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import { cx } from '../../../utils/index.js'
import type { TabGroupOrientation } from '../types.js'

export interface DropIndicatorProps extends HTMLAttributes<HTMLDivElement> {
  readonly orientation?: TabGroupOrientation
  readonly position?: 'before' | 'after'
  readonly unstyled?: boolean
  readonly ref?: Ref<HTMLDivElement>
}

export function DropIndicator({
  orientation = 'horizontal',
  position = 'before',
  unstyled = false,
  className,
  ref,
  ...rest
}: DropIndicatorProps): ReactNode {
  return (
    <div
      {...rest}
      ref={ref}
      aria-hidden="true"
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="drop-indicator"
      data-orientation={orientation}
      data-position={position}
      className={cx(!unstyled && 'kumi-tab-drop-indicator', className) || undefined}
    />
  )
}
