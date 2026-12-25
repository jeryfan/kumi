// Internal-only URL sanitization, duration formatting, and safe highlight HTML parsing helpers for @jeryfan/kumi/ai (not publicly exported).

export type SafeHighlightTag = 'span' | 'mark' | 'em' | 'strong' | 'b' | 'i' | 'br'

export type SafeHighlightNode =
  | { readonly type: 'text'; readonly text: string }
  | {
      readonly type: 'element'
      readonly tag: SafeHighlightTag
      readonly className?: string
      readonly dataAttrs?: Readonly<Record<string, string>>
      readonly children: readonly SafeHighlightNode[]
    }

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

const ALLOWED_HIGHLIGHT_TAGS = new Set<string>(['span', 'mark', 'em', 'strong', 'b', 'i', 'br'])
const DROP_HIGHLIGHT_BODY_TAGS = new Set<string>([
  'script',
  'style',
  'svg',
  'math',
  'iframe',
  'object',
  'embed',
  'template',
  'noscript',
  'textarea',
  'title'
])

/**
 * Parses HTML emitted by a syntax highlighter into a safe allowlisted node tree (no dangerouslySetInnerHTML).
 * Permits only inline highlight tags (`span`, `mark`, `em`, `strong`, `b`, `i`, `br`) with sanitized
 * `class` and `data-*` attributes; drops dangerous elements and their bodies completely.
 */
export function parseHighlightedCodeHtml(html: string): readonly SafeHighlightNode[] {
  if (typeof html !== 'string' || html.length === 0) return []

  const rootChildren: SafeHighlightNode[] = []
  const stack: {
    readonly tag: SafeHighlightTag
    readonly children: SafeHighlightNode[]
  }[] = []
  const currentChildren = (): SafeHighlightNode[] =>
    stack.length > 0 ? (stack[stack.length - 1]?.children ?? rootChildren) : rootChildren

  let pos = 0
  const len = html.length
  while (pos < len) {
    const lt = html.indexOf('<', pos)
    if (lt === -1) {
      const text = decodeHighlightEntities(html.slice(pos))
      if (text.length > 0) currentChildren().push({ type: 'text', text })
      break
    }
    if (lt > pos) {
      const text = decodeHighlightEntities(html.slice(pos, lt))
      if (text.length > 0) currentChildren().push({ type: 'text', text })
    }

    // Skip HTML comments
    if (html.startsWith('<!--', lt)) {
      const commentEnd = html.indexOf('-->', lt + 4)
      if (commentEnd === -1) break
      pos = commentEnd + 3
      continue
    }

    const gt = html.indexOf('>', lt + 1)
    if (gt === -1) {
      currentChildren().push({
        type: 'text',
        text: decodeHighlightEntities(html.slice(lt))
      })
      break
    }

    const rawTag = html.slice(lt + 1, gt).trim()
    pos = gt + 1

    const tagMatch = /^(\/)?\s*([a-zA-Z][a-zA-Z0-9-]*)\b([\s\S]*?)(\/)?$/.exec(rawTag)
    if (!tagMatch) continue

    const isClosing = Boolean(tagMatch[1])
    const tagName = (tagMatch[2] ?? '').toLowerCase()
    const rawAttrs = tagMatch[3] ?? ''
    const isSelfClosing = Boolean(tagMatch[4]) || tagName === 'br'

    // Drop dangerous tags along with their entire body
    if (!isClosing && DROP_HIGHLIGHT_BODY_TAGS.has(tagName)) {
      if (!isSelfClosing) {
        const closeRe = new RegExp(`</\\s*${tagName}\\s*>`, 'i')
        const closeMatch = closeRe.exec(html.slice(pos))
        if (closeMatch) {
          pos += closeMatch.index + closeMatch[0].length
        } else {
          break
        }
      }
      continue
    }

    if (!ALLOWED_HIGHLIGHT_TAGS.has(tagName)) {
      continue
    }

    // Why: Narrowed by ALLOWED_HIGHLIGHT_TAGS.has(tagName) immediately above.
    const safeTag = tagName as SafeHighlightTag
    if (isClosing) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i]?.tag === safeTag) {
          stack.length = i
          break
        }
      }
      continue
    }

    const { className, dataAttrs } = parseTagAttributes(rawAttrs)
    const children: SafeHighlightNode[] = []
    const node: SafeHighlightNode = {
      type: 'element',
      tag: safeTag,
      className,
      dataAttrs,
      children
    }
    currentChildren().push(node)
    if (!isSelfClosing) {
      stack.push({ tag: safeTag, children })
    }
  }

  return rootChildren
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

const HIGHLIGHT_ENTITY_RE = /&(?:#x([0-9a-f]+);|#([0-9]+);|(amp|lt|gt|quot|apos|nbsp);)/gi

function decodeHighlightEntities(value: string): string {
  return value.replace(
    HIGHLIGHT_ENTITY_RE,
    (match, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
      if (hex) {
        const cp = Number.parseInt(hex, 16)
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match
      }
      if (dec) {
        const cp = Number.parseInt(dec, 10)
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match
      }
      switch (named?.toLowerCase()) {
        case 'amp':
          return '&'
        case 'lt':
          return '<'
        case 'gt':
          return '>'
        case 'quot':
          return '"'
        case 'apos':
          return "'"
        case 'nbsp':
          return '\u00a0'
        default:
          return match
      }
    }
  )
}

const SAFE_CLASS_NAME_RE = /^[a-zA-Z0-9_\s-]+$/
const SAFE_DATA_ATTR_RE = /^data-[a-z0-9-]+$/

function parseTagAttributes(rawAttrs: string): {
  readonly className?: string
  readonly dataAttrs?: Readonly<Record<string, string>>
} {
  let className: string | undefined
  let dataAttrs: Record<string, string> | undefined
  const attrRe = /([a-zA-Z0-9_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let match: RegExpExecArray | null = attrRe.exec(rawAttrs)
  while (match !== null) {
    const name = (match[1] ?? '').toLowerCase()
    const rawVal = match[2] ?? match[3] ?? match[4] ?? ''
    const val = decodeHighlightEntities(rawVal).trim()
    if (name === 'class' && val.length > 0 && SAFE_CLASS_NAME_RE.test(val)) {
      className = val
    } else if (SAFE_DATA_ATTR_RE.test(name) && !hasControlChar(val)) {
      dataAttrs = dataAttrs ?? {}
      dataAttrs[name] = val
    }
    match = attrRe.exec(rawAttrs)
  }
  return { className, dataAttrs }
}
