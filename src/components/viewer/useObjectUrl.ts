// React 19 StrictMode-safe hook managing ObjectURLs for Blob/bytes/text viewer sources without revoking caller URLs.
import { useEffect, useState } from 'react'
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
 * and creates/revokes kumi-owned ObjectURLs inside `useEffect` for React 19 StrictMode safety.
 */
export function useManagedObjectUrl(
  source: ViewerResolvedSource | null,
  mimeType?: string
): string | null {
  const [managed, setManaged] = useState<ManagedUrlState | null>(null)

  useEffect(() => {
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
