// Internal-only URL sanitization helpers for @jeryfan/kumi/chat-thread (not publicly exported).

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,/i

/**
 * Validates and normalizes an external attachment URL.
 * Allows root-relative paths (not protocol-relative `//`) and `http:` / `https:` URLs only.
 */
export function sanitizeExternalUrl(url: string | undefined): string | null {
  if (!url || hasControlChar(url)) return null
  const trimmed = url.trim()
  if (!trimmed || trimmed.includes('\\')) return null
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed
  }
  try {
    const parsed = new URL(trimmed)
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname.length > 0
    ) {
      return parsed.href
    }
    return null
  } catch {
    // Why: Malformed URLs must be rejected safely rather than crashing render or becoming clickable links.
    return null
  }
}

/**
 * Validates and normalizes an avatar image URL.
 * Allows root-relative paths (not `//`), raster `data:image/*;base64,`, `http:`, `https:`, and `blob:` URLs only.
 */
export function sanitizeImageUrl(url: string | undefined): string | null {
  if (!url || hasControlChar(url)) return null
  const trimmed = url.trim()
  if (!trimmed || trimmed.includes('\\')) return null
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed
  }
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'blob:') {
      return parsed.href
    }
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname.length > 0
    ) {
      return parsed.href
    }
    return null
  } catch {
    // Why: Malformed avatar URLs fall back cleanly to initials rendering.
    return null
  }
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      return true
    }
  }
  return false
}
