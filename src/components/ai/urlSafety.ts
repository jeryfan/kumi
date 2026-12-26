// Internal-only URL sanitization and duration formatting helpers for @jeryfan/kumi/ai (not publicly exported).
import { hasControlChar } from '../../utils/markdown.js'

const SAFE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|avif)(?:;charset=[a-z0-9._-]+)?(?:;base64)?,/i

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

/** Formats assistant message generation duration into a concise label (e.g. 420ms, 1.4s, 39s, 2m 5s). */
export function formatMessageDurationMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 10_000) {
    const tenths = Math.round(ms / 100) / 10
    if (tenths >= 10) return '10s'
    return Number.isInteger(tenths) ? `${tenths}s` : `${tenths.toFixed(1)}s`
  }
  const totalSecs = Math.round(ms / 1000)
  if (totalSecs < 60) {
    return `${totalSecs}s`
  }
  const mins = Math.floor(totalSecs / 60)
  const secs = totalSecs % 60
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`
}
