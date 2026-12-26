// Internal pure SVG markup sanitizer shared by ImageViewer, NotebookViewer, and SlidesViewer (zero React/DOM globals).
import { isSafeViewerUrl, normalizeViewerUrl } from './sanitize.js'
import { parseXml, type XmlElement } from './xml.js'

const SAFE_BITMAP_DATA_URI_RE =
  /^data:image\/(?:png|jpeg|webp|gif)(?:;charset=[a-z0-9._-]+)?(?:;base64)?,/i

const BLOCKED_SVG_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'applet',
  'frame',
  'frameset',
  'handler',
  'listener',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
  'mpath',
  'meta',
  'link',
  'base',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'audio',
  'video',
  'source',
  'track',
  'portal',
  'template'
])

const BLOCKED_SVG_URL_ATTRS = new Set([
  'src',
  'srcdoc',
  'action',
  'formaction',
  'poster',
  'data',
  'codebase',
  'background',
  'ping',
  'dynsrc',
  'lowsrc'
])

const SVG_CSS_ATTRS = new Set([
  'style',
  'fill',
  'stroke',
  'filter',
  'clip-path',
  'mask',
  'marker',
  'marker-start',
  'marker-mid',
  'marker-end',
  'cursor'
])

const CSS_COMMENT_RE = /\/\*[\s\S]*?\*\//g
const CSS_HEX_ESCAPE_RE = /\\([0-9a-f]{1,6})\s?/gi
const CSS_DANGEROUS_PROTO_RE =
  /(?:javascript|vbscript)\s*:|expression\s*\(|-moz-binding\s*:|behavior\s*:/gi
const CSS_AT_IMPORT_RE = /@import\b[^;]*(?:;|$)/gi
const CSS_URL_FN_RE = /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi
const SVG_ROOT_PREFIX_RE = /^<(?:svg:)?svg(?:\s|\/|>|$)/

/**
 * Parses and re-serializes untrusted SVG XML, stripping active tags, event handlers,
 * unsafe namespaces/URLs, and external CSS/resource references before creating Blob URLs.
 * Returns `null` when XML is malformed, contains forbidden DOCTYPE/ENTITY, or is not an `<svg>` root.
 */
export function sanitizeSvgMarkup(rawSvg: string): string | null {
  let root: XmlElement
  try {
    root = parseXml(rawSvg)
  } catch {
    // Why: Malformed XML or forbidden DOCTYPE/ENTITY declarations must be rejected instead of creating an executable SVG blob URL.
    return null
  }

  if (root.localName.toLowerCase() !== 'svg' || (root.prefix !== null && root.prefix !== 'svg')) {
    return null
  }

  return serializeSafeSvgElement(root, true)
}

/**
 * Sniffs the leading bytes of a binary image payload to detect SVG or XML markup
 * even when the container MIME type is missing or spoofed.
 */
export function looksLikeSvgBytes(bytes: Uint8Array): boolean {
  const sample = new TextDecoder('utf-8').decode(
    bytes.subarray(0, Math.min(bytes.byteLength, 1024))
  )
  const trimmed = (sample.charCodeAt(0) === 0xfeff ? sample.slice(1) : sample).trimStart()
  if (!trimmed.startsWith('<')) {
    return false
  }
  const lower = trimmed.toLowerCase()
  return (
    SVG_ROOT_PREFIX_RE.test(lower) ||
    lower.startsWith('<?xml') ||
    lower.startsWith('<!doctype') ||
    lower.startsWith('<!--')
  )
}

function serializeSafeSvgElement(element: XmlElement, isRoot: boolean): string {
  const local = element.localName.toLowerCase()
  if (element.prefix !== null && element.prefix !== 'svg') {
    return ''
  }
  if (!isRoot && BLOCKED_SVG_TAGS.has(local)) {
    return ''
  }

  const safeAttrs: Array<[string, string]> = []
  let hasSvgXmlns = false

  for (const [attrName, attrValue] of Object.entries(element.attributes)) {
    const lower = attrName.toLowerCase()
    const colonIdx = lower.indexOf(':')
    const attrLocal = colonIdx === -1 ? lower : lower.slice(colonIdx + 1)

    if (lower.startsWith('on') || attrLocal.startsWith('on')) {
      continue
    }

    if (lower === 'xmlns' || lower.startsWith('xmlns:')) {
      const trimmed = attrValue.trim()
      if (
        (lower === 'xmlns' || lower === 'xmlns:svg') &&
        trimmed === 'http://www.w3.org/2000/svg'
      ) {
        if (lower === 'xmlns') hasSvgXmlns = true
        safeAttrs.push([attrName, trimmed])
      } else if (lower === 'xmlns:xlink' && trimmed === 'http://www.w3.org/1999/xlink') {
        safeAttrs.push([attrName, trimmed])
      }
      continue
    }

    if (BLOCKED_SVG_URL_ATTRS.has(attrLocal)) {
      continue
    }

    if (attrLocal === 'href') {
      const normalized = normalizeViewerUrl(attrValue)
      if (local === 'a') {
        if (!isSafeViewerUrl(normalized) || /^data:/i.test(normalized)) {
          continue
        }
        safeAttrs.push([attrName, normalized])
      } else if (local === 'image' || local === 'feimage') {
        if (!normalized.startsWith('#') && !SAFE_BITMAP_DATA_URI_RE.test(normalized)) {
          continue
        }
        safeAttrs.push([attrName, normalized])
      } else if (normalized.startsWith('#')) {
        safeAttrs.push([attrName, normalized])
      }
      continue
    }

    if (SVG_CSS_ATTRS.has(lower)) {
      safeAttrs.push([attrName, sanitizeSvgCssValue(attrValue)])
      continue
    }

    safeAttrs.push([attrName, attrValue])
  }

  if (isRoot && !hasSvgXmlns) {
    safeAttrs.unshift(['xmlns', 'http://www.w3.org/2000/svg'])
  }

  const attrString = safeAttrs.map(([name, val]) => ` ${name}="${escapeXmlAttr(val)}"`).join('')

  if (local === 'style') {
    const rawCss = element.children
      .map((child) => (child.type === 'text' ? child.value : ''))
      .join('')
    const cleanCss = sanitizeSvgCssValue(rawCss)
    return `<${element.name}${attrString}>${escapeXmlText(cleanCss)}</${element.name}>`
  }

  if (element.children.length === 0) {
    return `<${element.name}${attrString}/>`
  }

  const serializedChildren = element.children
    .map((child) =>
      child.type === 'text' ? escapeXmlText(child.value) : serializeSafeSvgElement(child, false)
    )
    .join('')

  return `<${element.name}${attrString}>${serializedChildren}</${element.name}>`
}

function sanitizeSvgCssValue(css: string): string {
  let cleaned = css
  for (let pass = 0; pass < 4; pass += 1) {
    const prev = cleaned
    cleaned = cleaned
      .replace(CSS_COMMENT_RE, '')
      .replace(CSS_HEX_ESCAPE_RE, (_full, hex: string) => {
        const cp = Number.parseInt(hex, 16)
        if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
          return ''
        }
        return String.fromCodePoint(cp)
      })
      .replace(/\\/g, '')
      .replace(CSS_AT_IMPORT_RE, '')
      .replace(CSS_DANGEROUS_PROTO_RE, '')
      .replace(CSS_URL_FN_RE, (_full, dQuoted?: string, sQuoted?: string, bare?: string) => {
        const target = normalizeViewerUrl(dQuoted ?? sQuoted ?? bare ?? '')
        if (target.startsWith('#') && /^#[a-zA-Z0-9._:-]+$/.test(target)) {
          return `url(${target})`
        }
        return 'none'
      })
    if (cleaned === prev) {
      break
    }
  }
  return cleaned
}

function escapeXmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}
