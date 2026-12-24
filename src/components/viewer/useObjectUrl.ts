// React 19 StrictMode-safe hook managing ObjectURLs for Blob/bytes/text viewer sources without revoking caller URLs.
import { useState } from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { createManagedObjectUrl } from './source.js'
import type { ViewerResolvedSource } from './types.js'

interface ManagedUrlState {
  readonly source: ViewerResolvedSource
  readonly mimeType: string | undefined
  readonly url: string
}

/**
 * Resolves a displayable URL for a ViewerResolvedSource.
 * Returns caller-owned `kind: 'url'` strings synchronously without ever revoking them,
 * and creates/revokes kumi-owned ObjectURLs inside `useIsomorphicLayoutEffect` so blob/bytes
 * media renders without a 1-frame blank flash while staying React 19 StrictMode safe.
 */
export function useManagedObjectUrl(
  source: ViewerResolvedSource | null,
  mimeType?: string
): string | null {
  const [managed, setManaged] = useState<ManagedUrlState | null>(null)

  useIsomorphicLayoutEffect(() => {
    if (!source || source.kind === 'url') {
      setManaged(null)
      return
    }
    const handle = createManagedObjectUrl(source, mimeType)
    setManaged({ source, mimeType, url: handle.url })
    return () => {
      handle.revoke()
    }
  }, [source, mimeType])

  if (!source) {
    return null
  }
  if (source.kind === 'url') {
    return source.url
  }
  if (managed && managed.source === source && managed.mimeType === mimeType) {
    return managed.url
  }
  return null
}
