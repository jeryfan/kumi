// Internal-only direction adapter wrapping @base-ui/react/direction-provider (L1 private — never export publicly).
import { DirectionProvider } from '@base-ui/react/direction-provider'
import { createContext, useContext, type ReactNode } from 'react'

export type AdapterDirection = 'ltr' | 'rtl'

export interface DirectionAdapterProps {
  readonly direction: AdapterDirection
  readonly children: ReactNode
}

const AdapterDirectionContext = createContext<AdapterDirection>('ltr')

export function useAdapterDirection(): AdapterDirection {
  return useContext(AdapterDirectionContext)
}

export function DirectionAdapter({ direction, children }: DirectionAdapterProps): ReactNode {
  return (
    <AdapterDirectionContext.Provider value={direction}>
      <DirectionProvider direction={direction}>{children}</DirectionProvider>
    </AdapterDirectionContext.Provider>
  )
}
