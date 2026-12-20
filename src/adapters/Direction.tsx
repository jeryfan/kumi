// Internal-only direction adapter wrapping @base-ui/react/direction-provider (L1 private — never export publicly).
import { DirectionProvider } from '@base-ui/react/direction-provider'
import type { ReactNode } from 'react'

export type AdapterDirection = 'ltr' | 'rtl'

export interface DirectionAdapterProps {
  readonly direction: AdapterDirection
  readonly children: ReactNode
}

export function DirectionAdapter({ direction, children }: DirectionAdapterProps): ReactNode {
  return <DirectionProvider direction={direction}>{children}</DirectionProvider>
}
