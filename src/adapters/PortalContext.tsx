// Internal-only portal container context consumed by floating adapters (L1 private — never export publicly).
import { createContext, useContext, type ReactNode, type RefObject } from 'react'

export type AdapterPortalContainer =
  | HTMLElement
  | ShadowRoot
  | RefObject<HTMLElement | ShadowRoot | null>
  | null

const AdapterPortalContext = createContext<AdapterPortalContainer>(null)

export interface PortalContainerProviderProps {
  readonly value: AdapterPortalContainer
  readonly children: ReactNode
}

export function PortalContainerProvider({
  value,
  children
}: PortalContainerProviderProps): ReactNode {
  return <AdapterPortalContext.Provider value={value}>{children}</AdapterPortalContext.Provider>
}

export function useAdapterPortalContainer(): AdapterPortalContainer {
  return useContext(AdapterPortalContext)
}

/**
 * Normalizes `null` to `undefined` because Base UI suppresses portal mounting when passed `container={null}`.
 */
export function resolveAdapterPortalTarget(
  container: AdapterPortalContainer | undefined,
  contextContainer: AdapterPortalContainer
): Exclude<AdapterPortalContainer, null> | undefined {
  const resolved = container !== undefined ? container : contextContainer
  return resolved ?? undefined
}
