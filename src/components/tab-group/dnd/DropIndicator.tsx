// Visual insertion indicator line rendered during TabGroup drag-and-drop reordering and external drops.
import type { ReactNode } from 'react'
import { cx } from '../../../utils/index.js'
import type { TabGroupOrientation } from '../types.js'

export interface DropIndicatorProps {
  readonly orientation?: TabGroupOrientation
  readonly position?: 'before' | 'after'
  readonly unstyled?: boolean
  readonly className?: string
}

export function DropIndicator({
  orientation = 'horizontal',
  position = 'before',
  unstyled = false,
  className
}: DropIndicatorProps): ReactNode {
  return (
    <span
      aria-hidden="true"
      data-slot="drop-indicator"
      data-orientation={orientation}
      data-position={position}
      className={cx(!unstyled && 'kumi-tab-drop-indicator', className) || undefined}
    />
  )
}
