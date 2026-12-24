// Internal-only URL sanitization and duration formatting helpers for @jeryfan/kumi/ai (not publicly exported).

const SAFE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|avif)(?:;charset=[a-z0-9._-]+)?(?:;base64)?,/i

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      return true
    }
  }
  return false
}

/**
 * Validates and trims an image thumbnail preview URL.
 * Rejects control characters, protocol-relative URLs (`//...`), backslashes, `javascript:`, and `data:image/svg+xml`.
 */
export function sanitizePreviewUrl(url: string | undefined): string | undefined {
  if (!url || hasControlChar(url)) return undefined
  const trimmed = url.trim()
  if (trimmed.length === 0 || trimmed.includes('\\')) return undefined

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return undefined
    return trimmed
  }
  if (trimmed.startsWith('./') || trimmed.startsWith('../')) {
    return trimmed
  }

  const lower = trimmed.toLowerCase()
  if (lower.startsWith('data:')) {
    return SAFE_DATA_IMAGE_RE.test(trimmed) ? trimmed : undefined
  }

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'blob:') {
      return trimmed
    }
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname.length > 0
    ) {
      return trimmed
    }
    return undefined
  } catch {
    // Why: Malformed preview URLs must be rejected instead of rendered into <img src>.
    return undefined
  }
}

/**
 * Validates and trims an external http(s) citation URL.
 * Rejects control characters, non-http(s) schemes, and hostless URLs such as `"https://"`.
 */
export function sanitizeExternalUrl(href: string | undefined): string | undefined {
  if (!href || hasControlChar(href)) return undefined
  const trimmed = href.trim()
  if (trimmed.length === 0) return undefined

  try {
    const parsed = new URL(trimmed)
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname.length > 0
    ) {
      return trimmed
    }
    return undefined
  } catch {
    // Why: Invalid external citation URLs degrade cleanly to non-link badges.
    return undefined
  }
}

/** Formats milliseconds into a compact human-readable duration label. */
export function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(1)}s`
}
