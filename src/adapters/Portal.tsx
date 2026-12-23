// Internal-only scoped portal adapter wrapping react-dom createPortal (L1 private — never export publicly).
import {
  useEffect,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject
} from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../utils/index.js'
import { useAdapterDirection } from './Direction.js'
import { useAdapterPortalContainer, type AdapterPortalContainer } from './PortalContext.js'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export interface PortalAdapterProps {
  readonly children: ReactNode
  readonly container?: AdapterPortalContainer
  readonly unstyled?: boolean
  readonly className?: string
  readonly style?: CSSProperties
}

interface RefResolutionState {
  readonly refObj: RefObject<HTMLElement | ShadowRoot | null>
  readonly target: HTMLElement | ShadowRoot | null
}

function isPortalRefObject(
  value: AdapterPortalContainer
): value is RefObject<HTMLElement | ShadowRoot | null> {
  return value !== null && typeof value === 'object' && 'current' in value
}

export function PortalAdapter({
  children,
  container,
  unstyled = false,
  className,
  style
}: PortalAdapterProps): ReactNode {
  const adapterDir = useAdapterDirection()
  const portalDir = adapterDir === 'rtl' ? 'rtl' : undefined
  const contextContainer = useAdapterPortalContainer()
  const effective = container !== undefined ? container : contextContainer
  const isRef = isPortalRefObject(effective)
  const [refResolution, setRefResolution] = useState<RefResolutionState | null>(null)

  useIsomorphicLayoutEffect(() => {
    if (!isRef) {
      return
    }
    const current = effective.current
    const nextTarget =
      current !== null && current.isConnected
        ? current
        : typeof document !== 'undefined'
          ? document.body
          : null
    setRefResolution((prev) =>
      prev && prev.refObj === effective && prev.target === nextTarget
        ? prev
        : { refObj: effective, target: nextTarget }
    )
  }, [effective, isRef])

  if (typeof document === 'undefined') {
    return null
  }

  let target: HTMLElement | ShadowRoot | null
  if (effective === null) {
    target = document.body
  } else if (isRef) {
    // Never fall back to document.body on the first frame when a RefObject is still uncommitted;
    // wait for useLayoutEffect so overlays stay inside scoped dark/theme hosts, and guard isConnected
    // so detached ref hosts never stay stale.
    if (effective.current !== null && effective.current.isConnected) {
      target = effective.current
    } else if (refResolution !== null && refResolution.refObj === effective) {
      target = refResolution.target?.isConnected ? refResolution.target : document.body
    } else {
      return null
    }
  } else {
    target = effective.isConnected ? effective : document.body
  }

  if (target === null) {
    return null
  }

  const content =
    unstyled && !className && !style && portalDir === undefined ? (
      children
    ) : (
      <div
        dir={portalDir}
        data-kumi-scope={unstyled ? undefined : ''}
        className={cx(!unstyled && 'kumi-portal-root', className) || undefined}
        style={style}
      >
        {children}
      </div>
    )

  return createPortal(content, target)
}
