// Optional runtime context provider for @jeryfan/kumi: direction, density, nested inheritance, and scoped portal host (L1).
import {
  createContext,
  useContext,
  useMemo,
  useRef,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject
} from 'react'
import { DirectionAdapter } from '../adapters/Direction.js'
import { PortalContainerProvider } from '../adapters/PortalContext.js'
import { TooltipProviderAdapter } from '../adapters/Tooltip.js'
import type { KumiThemeVariables } from '../themes/tokens.js'
import { cx } from '../utils/index.js'

export type KumiDirection = 'ltr' | 'rtl'
export type KumiDensity = 'comfortable' | 'compact'
export type KumiPortalContainer =
  | HTMLElement
  | ShadowRoot
  | RefObject<HTMLElement | ShadowRoot | null>
  | null
export type KumiStyle = CSSProperties & KumiThemeVariables

export interface KumiContextValue {
  readonly dir: KumiDirection
  readonly density: KumiDensity
  readonly portalContainer: KumiPortalContainer
}

export interface KumiProviderProps extends Omit<HTMLAttributes<HTMLDivElement>, 'style' | 'dir'> {
  readonly dir?: KumiDirection
  readonly density?: KumiDensity
  readonly portalContainer?: KumiPortalContainer
  readonly unstyled?: boolean
  readonly style?: KumiStyle
  readonly ref?: Ref<HTMLDivElement>
  readonly children: ReactNode
}

interface InternalKumiContextValue {
  readonly hasProvider: boolean
  readonly explicitPortalContainer: boolean
  readonly unstyled: boolean
  readonly publicValue: KumiContextValue
}

const DEFAULT_PUBLIC_CONTEXT: KumiContextValue = {
  dir: 'ltr',
  density: 'comfortable',
  portalContainer: null
}

const DEFAULT_INTERNAL_CONTEXT: InternalKumiContextValue = {
  hasProvider: false,
  explicitPortalContainer: false,
  unstyled: false,
  publicValue: DEFAULT_PUBLIC_CONTEXT
}

const KumiContext = createContext<InternalKumiContextValue>(DEFAULT_INTERNAL_CONTEXT)

function hasVisualScopeDataAttribute(props: Record<string, unknown>): boolean {
  return Object.keys(props).some(
    (key) => (key === 'data-theme' || key.startsWith('data-kumi-')) && props[key] !== undefined
  )
}

export function useKumi(): KumiContextValue {
  return useContext(KumiContext).publicValue
}

export function KumiProvider({
  dir: propDir,
  density: propDensity,
  portalContainer: propPortalContainer,
  unstyled: propUnstyled,
  className,
  style,
  ref,
  children,
  ...rest
}: KumiProviderProps): ReactNode {
  const parent = useContext(KumiContext)
  const internalPortalHostRef = useRef<HTMLDivElement | null>(null)

  const dir = propDir ?? parent.publicValue.dir
  const density = propDensity ?? parent.publicValue.density
  const unstyled = propUnstyled ?? parent.unstyled

  const hasVisualScopeOverride = Boolean(
    className ||
    style ||
    propDir !== undefined ||
    propDensity !== undefined ||
    unstyled !== parent.unstyled ||
    hasVisualScopeDataAttribute(rest)
  )

  let portalContainer: KumiPortalContainer
  let explicitPortalContainer: boolean
  if (propPortalContainer !== undefined) {
    portalContainer = propPortalContainer
    explicitPortalContainer = true
  } else if (!parent.hasProvider) {
    portalContainer = internalPortalHostRef
    explicitPortalContainer = false
  } else if (parent.explicitPortalContainer) {
    portalContainer = parent.publicValue.portalContainer
    explicitPortalContainer = true
  } else if (hasVisualScopeOverride) {
    portalContainer = internalPortalHostRef
    explicitPortalContainer = false
  } else {
    portalContainer = parent.publicValue.portalContainer
    explicitPortalContainer = false
  }

  const usesInternalPortalHost = portalContainer === internalPortalHostRef

  const internalValue = useMemo<InternalKumiContextValue>(
    () => ({
      hasProvider: true,
      explicitPortalContainer,
      unstyled,
      publicValue: { dir, density, portalContainer }
    }),
    [explicitPortalContainer, unstyled, dir, density, portalContainer]
  )

  const content = (
    <div
      {...rest}
      ref={ref}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density}
      dir={propDir}
      className={cx(className) || undefined}
      style={style}
    >
      {children}
      {usesInternalPortalHost && <div data-kumi-portal-host="" ref={internalPortalHostRef} />}
    </div>
  )

  return (
    <KumiContext.Provider value={internalValue}>
      <DirectionAdapter direction={dir}>
        <PortalContainerProvider value={portalContainer}>
          {parent.hasProvider ? (
            content
          ) : (
            <TooltipProviderAdapter>{content}</TooltipProviderAdapter>
          )}
        </PortalContainerProvider>
      </DirectionAdapter>
    </KumiContext.Provider>
  )
}
