// Internal hook stabilizing inline ViewerSource object literals by value/reference fields (private to viewers domain — never export publicly).
import { useMemo } from 'react'
import type { ViewerSource } from './types.js'

/**
 * Memoizes a `ViewerSource` by its discriminant (`kind`) and payload field (`url`, `text`, `bytes`, `blob`, `load`)
 * so passing inline `source={{ kind: 'url', url }}` props to standalone viewers never restarts workers or re-fetches on parent re-renders.
 */
export function useStableViewerSource(source: ViewerSource): ViewerSource {
  const kind = source.kind
  const url = source.kind === 'url' ? source.url : undefined
  const text = source.kind === 'text' ? source.text : undefined
  const bytes = source.kind === 'bytes' ? source.bytes : undefined
  const blob = source.kind === 'blob' ? source.blob : undefined
  const load = source.kind === 'loader' ? source.load : undefined

  return useMemo<ViewerSource>(() => {
    switch (kind) {
      case 'url':
        return { kind: 'url', url: url ?? '' }
      case 'text':
        return { kind: 'text', text: text ?? '' }
      case 'bytes':
        return { kind: 'bytes', bytes: bytes ?? new Uint8Array(0) }
      case 'blob':
        return { kind: 'blob', blob: blob ?? new Blob() }
      case 'loader':
        return {
          kind: 'loader',
          load: load ?? (() => Promise.reject(new Error('Missing viewer source loader')))
        }
    }
  }, [blob, bytes, kind, load, text, url])
}
