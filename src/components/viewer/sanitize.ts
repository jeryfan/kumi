// Server-Safe URL allowlist, mXSS-resistant HTML sanitizer, and static link rewriter (zero React/DOM globals).

const SAFE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|webp|gif)(?:;charset=[a-z0-9._-]+)?(?:;base64)?,/i
const SAFE_DATA_ATTR_RE = /^data-[a-z0-9-]+$/
const SAFE_ARIA_ATTRS = new Set([
  'aria-label',
  'aria-labelledby',
  'aria-describedby',
  'aria-hidden',
  'aria-current'
])

const ALLOWED_URL_SCHEMES = new Set(['http', 'https', 'mailto', 'tel'])

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
  colon: ':',
  tab: '\t',
  newline: '\n',
  sol: '/',
  bsol: '\\',
  num: '#',
  semi: ';',
  lpar: '(',
  rpar: ')',
  copy: '\u00A9',
  reg: '\u00AE',
  trade: '\u2122',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201C',
  rdquo: '\u201D',
  laquo: '\u00AB',
  raquo: '\u00BB',
  bull: '\u2022',
  middot: '\u00B7',
  times: '\u00D7',
  divide: '\u00F7',
  plusmn: '\u00B1',
  deg: '\u00B0',
  rarr: '\u2192',
  larr: '\u2190',
  uarr: '\u2191',
  darr: '\u2193',
  harr: '\u2194',
  le: '\u2264',
  ge: '\u2265',
  ne: '\u2260',
  asymp: '\u2248',
  infin: '\u221E',
  sect: '\u00A7',
  para: '\u00B6',
  euro: '\u20AC',
  pound: '\u00A3',
  yen: '\u00A5',
  cent: '\u00A2',
  frac12: '\u00BD',
  frac14: '\u00BC',
  frac34: '\u00BE',
  micro: '\u00B5',
  sup1: '\u00B9',
  sup2: '\u00B2',
  sup3: '\u00B3',
  alpha: '\u03B1',
  beta: '\u03B2',
  gamma: '\u03B3',
  delta: '\u03B4',
  pi: '\u03C0',
  sigma: '\u03C3',
  omega: '\u03C9'
}

const ENTITY_RE = /&(?:#x([0-9a-f]+);?|#([0-9]+);?|([a-z][a-z0-9]+);)/gi

const VOID_DROP_TAGS = new Set(['base', 'meta', 'link', 'embed', 'frame'])

const DROP_BODY_TAGS = new Set([
  'script',
  'style',
  'svg',
  'math',
  'noscript',
  'template',
  'xmp',
  'iframe',
  'object',
  'form',
  'textarea',
  'title',
  'noembed',
  'noframes',
  'plaintext',
  'applet',
  'frameset',
  'head'
])

const RAW_TEXT_TAGS = new Set([
  'script',
  'style',
  'xmp',
  'noscript',
  'iframe',
  'noembed',
  'noframes',
  'textarea',
  'title'
])

const VOID_TAGS = new Set(['br', 'hr', 'img', 'wbr', 'col', 'input'])

const ALLOWED_HTML_TAGS = new Set([
  'div',
  'p',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'section',
  'article',
  'aside',
  'header',
  'footer',
  'main',
  'nav',
  'figure',
  'figcaption',
  'details',
  'summary',
  'address',
  'span',
  'a',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'small',
  'sub',
  'sup',
  'kbd',
  'samp',
  'var',
  'abbr',
  'cite',
  'q',
  'time',
  'wbr',
  'ruby',
  'rt',
  'rp',
  'bdi',
  'bdo',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'img'
])

const GLOBAL_ALLOWED_ATTRS = new Set(['id', 'class', 'title', 'dir', 'lang', 'role'])

const TAG_ALLOWED_ATTRS: Readonly<Record<string, ReadonlySet<string>>> = {
  a: new Set(['href', 'rel', 'target']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading', 'decoding']),
  th: new Set(['colspan', 'rowspan', 'align', 'scope', 'headers']),
  td: new Set(['colspan', 'rowspan', 'align', 'headers']),
  col: new Set(['span']),
  colgroup: new Set(['span']),
  ol: new Set(['start', 'reversed', 'type']),
  li: new Set(['value']),
  details: new Set(['open']),
  time: new Set(['datetime']),
  blockquote: new Set(['cite']),
  q: new Set(['cite'])
}

interface ParsedAttr {
  readonly name: string
  readonly value: string
  readonly hasValue: boolean
}

interface SanitizeOptions {
  readonly allowTaskCheckboxes: boolean
}

/**
 * Decodes HTML entities (up to 4 passes), strips ASCII control characters, and trims whitespace
 * so URL scheme checks cannot be bypassed via control characters or entity obfuscation.
 */
export function normalizeViewerUrl(url: string): string {
  return stripAsciiControlChars(decodeHtmlEntitiesRepeated(url)).trim()
}

/**
 * Validates whether a URL is safe for untrusted viewer content (Markdown, HTML, Notebooks).
 * Decodes HTML entities, strips ASCII control characters, blocks protocol-relative URLs and
 * dangerous schemes (javascript:, vbscript:, data:text/html, data:image/svg+xml), and permits
 * RFC 3986 relative paths, http/https/mailto/tel, and bitmap data:image/{png,jpeg,webp,gif}.
 */
export function isSafeViewerUrl(url: string): boolean {
  if (typeof url !== 'string') {
    return false
  }
  const cleaned = normalizeViewerUrl(url)
  if (cleaned.length === 0) {
    return false
  }

  // Reject protocol-relative and backslash authority bypasses (//, \\, /\, \/).
  if (cleaned.startsWith('//') || cleaned.startsWith('\\') || cleaned.startsWith('/\\')) {
    return false
  }

  // RFC 3986 relative-ref check: a colon only introduces a scheme when it appears before /, ?, or #.
  const colonIdx = cleaned.indexOf(':')
  if (colonIdx === -1) {
    return true
  }

  const slashIdx = cleaned.indexOf('/')
  const queryIdx = cleaned.indexOf('?')
  const hashIdx = cleaned.indexOf('#')
  const firstDelimiter = minPositiveIndex(slashIdx, queryIdx, hashIdx)
  if (firstDelimiter !== -1 && firstDelimiter < colonIdx) {
    return true
  }

  const scheme = cleaned.slice(0, colonIdx).toLowerCase()
  if (ALLOWED_URL_SCHEMES.has(scheme)) {
    return true
  }

  if (scheme === 'data') {
    return SAFE_DATA_IMAGE_RE.test(cleaned)
  }

  return false
}

/**
 * Sanitizes untrusted HTML using a flat allowlist tokenizer and balanced re-serializer.
 * Drops comments and foreign/executable elements with their bodies and escapes all text and attributes.
 */
export function sanitizeHtml(html: string): string {
  return runSanitizer(html, { allowTaskCheckboxes: false })
}

/**
 * Sanitizes HTML rendered from Markdown (allows read-only GFM task-list checkboxes in addition to safe HTML).
 */
export function sanitizeMarkdownHtml(html: string): string {
  return runSanitizer(html, { allowTaskCheckboxes: true })
}

const STATIC_DOCUMENT_RAW_TEXT_TAGS = new Set([
  'script',
  'style',
  'xmp',
  'iframe',
  'noembed',
  'noframes',
  'textarea',
  'title'
])
const INTERACTIVE_DOCUMENT_RAW_TEXT_TAGS = new Set([...STATIC_DOCUMENT_RAW_TEXT_TAGS, 'noscript'])
const FOREIGN_CONTAINER_TAGS = new Set(['svg', 'math'])
const SVG_HTML_INTEGRATION_POINT_TAGS = new Set(['foreignobject', 'desc', 'title'])
const MATHML_TEXT_INTEGRATION_POINT_TAGS = new Set(['mi', 'mo', 'mn', 'ms', 'mtext'])
const MATHML_STAY_FOREIGN_TAGS = new Set(['mglyph', 'malignmark'])
const FONT_BREAKOUT_ATTRS = new Set(['color', 'face', 'size'])
// HTML5 §13.2.6.5 start tags that break out of foreign content (SVG/MathML) back into HTML namespace.
const FOREIGN_BREAKOUT_TAGS = new Set([
  'b',
  'big',
  'blockquote',
  'body',
  'br',
  'center',
  'code',
  'dd',
  'div',
  'dl',
  'dt',
  'em',
  'embed',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'head',
  'hr',
  'i',
  'img',
  'li',
  'listing',
  'menu',
  'meta',
  'nobr',
  'ol',
  'p',
  'pre',
  'ruby',
  's',
  'small',
  'span',
  'strong',
  'strike',
  'sub',
  'sup',
  'table',
  'tt',
  'u',
  'ul',
  'var'
])

export interface HtmlDocumentProcessOptions {
  /** Whether the target iframe runs with scripting enabled (determines whether `<noscript>` is rawtext). */
  readonly scriptingEnabled?: boolean
}

function getDocumentRawTextTags(scriptingEnabled: boolean): ReadonlySet<string> {
  return scriptingEnabled ? INTERACTIVE_DOCUMENT_RAW_TEXT_TAGS : STATIC_DOCUMENT_RAW_TEXT_TAGS
}

function isForeignNamespace(stack: readonly string[]): boolean {
  const top = stack[stack.length - 1]
  return top === 'svg' || top === 'math' || top === 'mglyph' || top === 'malignmark'
}

function isHtmlIntegrationPoint(
  foreignContainer: string | undefined,
  tagName: string,
  attrs: readonly ParsedAttr[]
): boolean {
  if (foreignContainer === 'svg') {
    return SVG_HTML_INTEGRATION_POINT_TAGS.has(tagName)
  }
  if (
    foreignContainer === 'math' ||
    foreignContainer === 'mglyph' ||
    foreignContainer === 'malignmark'
  ) {
    if (tagName === 'annotation-xml') {
      const encoding = attrs
        .find((attr) => attr.name === 'encoding')
        ?.value.trim()
        .toLowerCase()
      return encoding === 'text/html' || encoding === 'application/xhtml+xml'
    }
    return MATHML_TEXT_INTEGRATION_POINT_TAGS.has(tagName)
  }
  return false
}

function isForeignBreakoutTag(
  tagName: string,
  isClosing: boolean,
  attrs: readonly ParsedAttr[]
): boolean {
  if (isClosing) {
    return tagName === 'br' || tagName === 'p'
  }
  if (FOREIGN_BREAKOUT_TAGS.has(tagName)) {
    return true
  }
  // HTML5 §13.2.6.5: `<font>` breaks out of foreign content only when carrying color/face/size attributes.
  if (tagName === 'font') {
    return attrs.some((attr) => FONT_BREAKOUT_ATTRS.has(attr.name))
  }
  return false
}

function updateForeignStack(
  stack: string[],
  tagName: string,
  isClosing: boolean,
  selfClosing: boolean,
  attrs: readonly ParsedAttr[],
  trackTemplate = false
): void {
  const top = stack[stack.length - 1]
  const inForeign = isForeignNamespace(stack)

  // HTML5 §13.2.6.5: Breakout tags pop all foreign elements until an integration point or HTML namespace.
  if (inForeign && isForeignBreakoutTag(tagName, isClosing, attrs)) {
    while (isForeignNamespace(stack)) {
      stack.pop()
    }
    return
  }

  if (isClosing) {
    const idx = stack.lastIndexOf(tagName)
    if (idx !== -1) {
      stack.length = idx
    }
    return
  }
  if (selfClosing) {
    return
  }
  if (FOREIGN_CONTAINER_TAGS.has(tagName)) {
    stack.push(tagName)
  } else if (trackTemplate && !inForeign && tagName === 'template') {
    stack.push('template')
  } else if (inForeign && isHtmlIntegrationPoint(top, tagName, attrs)) {
    stack.push(tagName)
  } else if (
    top !== undefined &&
    MATHML_TEXT_INTEGRATION_POINT_TAGS.has(top) &&
    MATHML_STAY_FOREIGN_TAGS.has(tagName)
  ) {
    stack.push(tagName)
  }
}

const STANDARD_HTML_DOCTYPE_RE = /^<!doctype\s+html\s*>$/i

/**
 * Rewrites `<a href>` / `<area href>` and strips `<base>` / `<meta http-equiv="refresh">` for static
 * `sandbox=""` HTML preview so in-page `#` anchors keep working while silent external navigation is blocked.
 */
export function rewriteStaticHtmlLinks(html: string): string {
  if (typeof html !== 'string' || html.length === 0) {
    return ''
  }

  const rawTextTags = getDocumentRawTextTags(false)
  const foreignStack: string[] = []
  const out: string[] = []
  const len = html.length
  let pos = 0

  while (pos < len) {
    const lt = html.indexOf('<', pos)
    if (lt === -1) {
      out.push(html.slice(pos))
      break
    }
    if (lt > pos) {
      out.push(html.slice(pos, lt))
    }

    // Preserve closed HTML comments verbatim; drop unterminated EOF comments to avoid swallowing injected content.
    if (html.startsWith('<!--', lt)) {
      const end = findCommentEnd(html, lt + 4)
      if (end === -1) {
        break
      }
      out.push(html.slice(lt, end))
      pos = end
      continue
    }

    // Preserve only standard `<!DOCTYPE html>` verbatim; strip malformed bogus `<!` / `<?` sequences and foreign CDATA.
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      if (isForeignNamespace(foreignStack) && html.startsWith('<![CDATA[', lt)) {
        const cdataEnd = html.indexOf(']]>', lt + 9)
        if (cdataEnd === -1) {
          break
        }
        pos = cdataEnd + 3
        continue
      }
      const gt = html.indexOf('>', lt + 2)
      if (gt === -1) {
        break
      }
      const declaration = html.slice(lt, gt + 1)
      if (STANDARD_HTML_DOCTYPE_RE.test(declaration)) {
        out.push(declaration)
      }
      pos = gt + 1
      continue
    }

    // HTML5 §13.2.5.7: `</` followed by a non-ASCII-alpha enters bogus comment state until the next `>` or EOF.
    if (html[lt + 1] === '/' && lt + 2 < len && !isAsciiAlpha(html.charCodeAt(lt + 2))) {
      const gt = html.indexOf('>', lt + 2)
      if (gt === -1) {
        break
      }
      pos = gt + 1
      continue
    }

    const parsed = scanTagToken(html, lt)
    if (parsed.kind === 'not-tag') {
      out.push('<')
      pos = lt + 1
      continue
    }
    if (parsed.kind === 'eof-in-tag') {
      break
    }

    const { tagName, isClosing, selfClosing, attrs, endIndex } = parsed
    const inForeign = isForeignNamespace(foreignStack)

    // HTML5 <plaintext> switches the tokenizer to PLAINTEXT until EOF with no closing tag.
    if (!isClosing && !inForeign && tagName === 'plaintext') {
      out.push(html.slice(lt))
      break
    }

    // Keep HTML-namespace raw text elements (<style>, <script>, <iframe>, <textarea>, <title>, etc.)
    // untouched until their closing tag. Inside foreign content (<svg>/<math>), HTML5 stays in Data state
    // and never switches to raw-text/RCDATA scanning.
    // Note: <noscript> is NOT treated as rawtext here because scripts are disabled in static sandbox="" mode.
    if (!isClosing && !inForeign && rawTextTags.has(tagName)) {
      const closeEnd = findRawCloseTagEnd(html, endIndex, tagName)
      if (closeEnd === -1) {
        out.push(html.slice(lt))
        break
      }
      out.push(html.slice(lt, closeEnd))
      pos = closeEnd
      continue
    }

    updateForeignStack(foreignStack, tagName, isClosing, selfClosing, attrs)

    // Strip <base> and <meta http-equiv="refresh"> to prevent anchor hijacking or redirects.
    if (!isClosing && tagName === 'base') {
      pos = endIndex
      continue
    }
    if (!isClosing && tagName === 'meta' && isMetaRefresh(attrs)) {
      pos = endIndex
      continue
    }

    if (!isClosing && (tagName === 'a' || tagName === 'area')) {
      out.push(serializeStaticRewrittenLinkTag(tagName, attrs, selfClosing))
      pos = endIndex
      continue
    }

    out.push(html.slice(lt, endIndex))
    pos = endIndex
  }

  return out.join('')
}

/**
 * Strips `<base>` and `<meta http-equiv="refresh">` while skipping HTML comments and rawtext tags.
 * Used by interactive HtmlViewer mode before injecting CSP and the postMessage link bridge.
 */
export function stripUnsafeDocumentTags(
  html: string,
  options: HtmlDocumentProcessOptions = {}
): string {
  if (typeof html !== 'string' || html.length === 0) {
    return ''
  }

  const rawTextTags = getDocumentRawTextTags(options.scriptingEnabled ?? true)
  const foreignStack: string[] = []
  const out: string[] = []
  const len = html.length
  let pos = 0

  while (pos < len) {
    const lt = html.indexOf('<', pos)
    if (lt === -1) {
      out.push(html.slice(pos))
      break
    }
    if (lt > pos) {
      out.push(html.slice(pos, lt))
    }

    if (html.startsWith('<!--', lt)) {
      const end = findCommentEnd(html, lt + 4)
      if (end === -1) {
        break
      }
      out.push(html.slice(lt, end))
      pos = end
      continue
    }

    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      if (isForeignNamespace(foreignStack) && html.startsWith('<![CDATA[', lt)) {
        const cdataEnd = html.indexOf(']]>', lt + 9)
        if (cdataEnd === -1) {
          break
        }
        pos = cdataEnd + 3
        continue
      }
      const gt = html.indexOf('>', lt + 2)
      if (gt === -1) {
        break
      }
      const declaration = html.slice(lt, gt + 1)
      if (STANDARD_HTML_DOCTYPE_RE.test(declaration)) {
        out.push(declaration)
      }
      pos = gt + 1
      continue
    }

    if (html[lt + 1] === '/' && lt + 2 < len && !isAsciiAlpha(html.charCodeAt(lt + 2))) {
      const gt = html.indexOf('>', lt + 2)
      if (gt === -1) {
        break
      }
      pos = gt + 1
      continue
    }

    const parsed = scanTagToken(html, lt)
    if (parsed.kind === 'not-tag') {
      out.push('<')
      pos = lt + 1
      continue
    }
    if (parsed.kind === 'eof-in-tag') {
      break
    }

    const { tagName, isClosing, selfClosing, attrs, endIndex } = parsed
    const inForeign = isForeignNamespace(foreignStack)

    if (!isClosing && !inForeign && tagName === 'plaintext') {
      out.push(html.slice(lt))
      break
    }

    if (!isClosing && !inForeign && rawTextTags.has(tagName)) {
      const closeEnd = findRawCloseTagEnd(html, endIndex, tagName)
      if (closeEnd === -1) {
        out.push(html.slice(lt))
        break
      }
      out.push(html.slice(lt, closeEnd))
      pos = closeEnd
      continue
    }

    updateForeignStack(foreignStack, tagName, isClosing, selfClosing, attrs)

    if (!isClosing && (tagName === 'base' || (tagName === 'meta' && isMetaRefresh(attrs)))) {
      pos = endIndex
      continue
    }

    out.push(html.slice(lt, endIndex))
    pos = endIndex
  }

  return out.join('')
}

/**
 * Token-aware `<head>` injector that enforces HTML5 "before head" ordering so comments, rawtext elements
 * (`<iframe>`, `<title>`, etc.), foreign/inert subtrees (`<svg>`, `<math>`, `<template>`), or body elements
 * before `<head>` can never cause CSP meta tags to be injected outside the real document `<head>`.
 */
export function injectIntoDocumentHead(
  html: string,
  snippet: string,
  _options: HtmlDocumentProcessOptions = {}
): string {
  const len = html.length
  let pos = 0
  let htmlOpenEnd: number | null = null
  let doctypeEnd: number | null = null

  while (pos < len) {
    const lt = html.indexOf('<', pos)
    const textChunk = lt === -1 ? html.slice(pos) : html.slice(pos, lt)
    if (textChunk.trim().length > 0) {
      // Non-whitespace text before <head> implicitly opens <body> in HTML5.
      break
    }
    if (lt === -1) {
      break
    }

    if (html.startsWith('<!--', lt)) {
      const end = findCommentEnd(html, lt + 4)
      if (end === -1) break
      pos = end
      continue
    }

    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const gt = html.indexOf('>', lt + 2)
      if (gt === -1) break
      if (
        doctypeEnd === null &&
        htmlOpenEnd === null &&
        html.slice(lt, lt + 9).toLowerCase() === '<!doctype'
      ) {
        doctypeEnd = gt + 1
      }
      pos = gt + 1
      continue
    }

    const parsed = scanTagToken(html, lt)
    if (parsed.kind !== 'tag') {
      break
    }

    const { tagName, isClosing, endIndex } = parsed
    if (!isClosing && tagName === 'html' && htmlOpenEnd === null) {
      htmlOpenEnd = endIndex
      pos = endIndex
      continue
    }
    if (!isClosing && tagName === 'head') {
      return `${html.slice(0, endIndex)}${snippet}${html.slice(endIndex)}`
    }

    // Any other tag (<iframe>, <svg>, <math>, <template>, <body>, <div>, etc.) before <head> means
    // no valid top-level <head> exists ahead of body/foreign content; synthesize <head> before it.
    break
  }

  if (htmlOpenEnd !== null) {
    return `${html.slice(0, htmlOpenEnd)}<head>${snippet}</head>${html.slice(htmlOpenEnd)}`
  }
  if (doctypeEnd !== null) {
    return `${html.slice(0, doctypeEnd)}<html><head>${snippet}</head>${html.slice(doctypeEnd)}</html>`
  }
  return `<!DOCTYPE html><html><head>${snippet}</head><body>${html}</body></html>`
}

/**
 * Token-aware `</body>` injector that skips comments, declarations, rawtext elements, and foreign/inert
 * subtrees (`<svg>`, `<math>`, `<template>`) so bridge script placement cannot be hijacked.
 */
export function injectBeforeDocumentBodyClose(
  html: string,
  snippet: string,
  options: HtmlDocumentProcessOptions = {}
): string {
  const rawTextTags = getDocumentRawTextTags(options.scriptingEnabled ?? true)
  const contextStack: string[] = []
  const len = html.length
  let pos = 0
  let lastBodyCloseStart: number | null = null

  while (pos < len) {
    const lt = html.indexOf('<', pos)
    if (lt === -1) {
      break
    }

    if (html.startsWith('<!--', lt)) {
      const end = findCommentEnd(html, lt + 4)
      if (end === -1) break
      pos = end
      continue
    }

    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      if (isForeignNamespace(contextStack) && html.startsWith('<![CDATA[', lt)) {
        const cdataEnd = html.indexOf(']]>', lt + 9)
        if (cdataEnd === -1) break
        pos = cdataEnd + 3
        continue
      }
      const gt = html.indexOf('>', lt + 2)
      if (gt === -1) break
      pos = gt + 1
      continue
    }

    if (html[lt + 1] === '/' && lt + 2 < len && !isAsciiAlpha(html.charCodeAt(lt + 2))) {
      const gt = html.indexOf('>', lt + 2)
      if (gt === -1) break
      pos = gt + 1
      continue
    }

    const parsed = scanTagToken(html, lt)
    if (parsed.kind === 'not-tag') {
      pos = lt + 1
      continue
    }
    if (parsed.kind === 'eof-in-tag') {
      break
    }

    const { tagName, isClosing, selfClosing, attrs, endIndex } = parsed
    const inForeign = isForeignNamespace(contextStack)

    if (!isClosing && !inForeign && tagName === 'plaintext') {
      break
    }

    if (!isClosing && !inForeign && rawTextTags.has(tagName)) {
      const closeEnd = findRawCloseTagEnd(html, endIndex, tagName)
      if (closeEnd === -1) break
      pos = closeEnd
      continue
    }

    updateForeignStack(contextStack, tagName, isClosing, selfClosing, attrs, true)

    if (isClosing && tagName === 'body' && contextStack.length === 0) {
      lastBodyCloseStart = lt
    }

    pos = endIndex
  }

  if (lastBodyCloseStart !== null) {
    return `${html.slice(0, lastBodyCloseStart)}${snippet}${html.slice(lastBodyCloseStart)}`
  }
  return `${html}${snippet}`
}

function runSanitizer(html: string, options: SanitizeOptions): string {
  if (typeof html !== 'string' || html.length === 0) {
    return ''
  }

  const out: string[] = []
  const openTags: string[] = []
  const dropStack: string[] = []
  const len = html.length
  let pos = 0

  while (pos < len) {
    const lt = html.indexOf('<', pos)
    if (lt === -1) {
      if (dropStack.length === 0) {
        out.push(escapeHtmlText(decodeHtmlEntitiesOnce(html.slice(pos))))
      }
      break
    }

    if (lt > pos && dropStack.length === 0) {
      out.push(escapeHtmlText(decodeHtmlEntitiesOnce(html.slice(pos, lt))))
    }

    // Drop comments completely (<!-- ... -->, <!-- ... --!>, <!-->, <!--->).
    if (html.startsWith('<!--', lt)) {
      const end = findCommentEnd(html, lt + 4)
      if (end === -1) {
        break
      }
      pos = end
      continue
    }

    // Drop declarations, foreign CDATA, bogus comments, and processing instructions (<!...>, <?...>).
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      if (
        dropStack.length > 0 &&
        isForeignNamespace(dropStack) &&
        html.startsWith('<![CDATA[', lt)
      ) {
        const cdataEnd = html.indexOf(']]>', lt + 9)
        if (cdataEnd === -1) {
          break
        }
        pos = cdataEnd + 3
        continue
      }
      const gt = html.indexOf('>', lt + 2)
      if (gt === -1) {
        break
      }
      pos = gt + 1
      continue
    }

    // HTML5 §13.2.5.7: `</` followed by a non-ASCII-alpha is a bogus comment closing at the next `>` or EOF.
    if (html[lt + 1] === '/' && lt + 2 < len && !isAsciiAlpha(html.charCodeAt(lt + 2))) {
      const gt = html.indexOf('>', lt + 2)
      if (gt === -1) {
        break
      }
      pos = gt + 1
      continue
    }

    const parsed = scanTagToken(html, lt)
    if (parsed.kind === 'not-tag') {
      if (dropStack.length === 0) {
        out.push('&lt;')
      }
      pos = lt + 1
      continue
    }
    if (parsed.kind === 'eof-in-tag') {
      break
    }

    const { tagName, isClosing, selfClosing, attrs, endIndex } = parsed
    pos = endIndex

    // HTML5 void dangerous tags (<meta>, <link>, <base>, <embed>, <frame>) have no closing tag; drop without pushing dropStack.
    if (VOID_DROP_TAGS.has(tagName)) {
      continue
    }

    // Handle active drop-body nesting (e.g. <svg>, <math>, <template>, <form>).
    if (dropStack.length > 0) {
      const top = dropStack[dropStack.length - 1]
      const inForeign = isForeignNamespace(dropStack)
      if (!isClosing) {
        if (!inForeign && tagName === 'plaintext') {
          break
        }
        if (inForeign) {
          if (!selfClosing && FOREIGN_CONTAINER_TAGS.has(tagName)) {
            dropStack.push(tagName)
          } else if (!selfClosing && isHtmlIntegrationPoint(top, tagName, attrs)) {
            dropStack.push(tagName)
          }
        } else if (DROP_BODY_TAGS.has(tagName)) {
          if (RAW_TEXT_TAGS.has(tagName)) {
            const afterRaw = skipRawElementBody(html, pos, tagName)
            if (afterRaw === -1) break
            pos = afterRaw
          } else if (!selfClosing) {
            dropStack.push(tagName)
          }
        } else if (
          !selfClosing &&
          top !== undefined &&
          MATHML_TEXT_INTEGRATION_POINT_TAGS.has(top) &&
          MATHML_STAY_FOREIGN_TAGS.has(tagName)
        ) {
          dropStack.push(tagName)
        }
      } else {
        const idx = dropStack.lastIndexOf(tagName)
        if (idx !== -1) {
          dropStack.length = idx
        }
      }
      continue
    }

    // Enter drop-body mode for dangerous/foreign elements (HTML namespace: raw-text tags are never self-closing).
    if (!isClosing && DROP_BODY_TAGS.has(tagName)) {
      if (tagName === 'plaintext') {
        break
      }
      if (RAW_TEXT_TAGS.has(tagName)) {
        const afterRaw = skipRawElementBody(html, pos, tagName)
        if (afterRaw === -1) break
        pos = afterRaw
      } else if (!selfClosing) {
        dropStack.push(tagName)
      }
      continue
    }

    // Drop stray closing tags of non-allowed or drop-body tags.
    if (isClosing) {
      if (!isTagAllowed(tagName, options) || VOID_TAGS.has(tagName)) {
        continue
      }
      const stackIdx = openTags.lastIndexOf(tagName)
      if (stackIdx === -1) {
        continue
      }
      while (openTags.length > stackIdx) {
        const closing = openTags.pop()
        if (closing) {
          out.push(`</${closing}>`)
        }
      }
      continue
    }

    if (!isTagAllowed(tagName, options)) {
      continue
    }

    const serialized = serializeAllowedOpenTag(tagName, attrs, options)
    if (serialized === null) {
      continue
    }

    out.push(serialized)
    if (!VOID_TAGS.has(tagName) && !selfClosing) {
      openTags.push(tagName)
    } else if (!VOID_TAGS.has(tagName) && selfClosing) {
      out.push(`</${tagName}>`)
    }
  }

  while (openTags.length > 0) {
    const closing = openTags.pop()
    if (closing) {
      out.push(`</${closing}>`)
    }
  }

  return out.join('')
}

function isTagAllowed(tagName: string, options: SanitizeOptions): boolean {
  if (ALLOWED_HTML_TAGS.has(tagName)) {
    return true
  }
  return options.allowTaskCheckboxes && tagName === 'input'
}

function serializeAllowedOpenTag(
  tagName: string,
  attrs: readonly ParsedAttr[],
  options: SanitizeOptions
): string | null {
  if (tagName === 'input') {
    if (!options.allowTaskCheckboxes) {
      return null
    }
    const typeAttr = attrs.find((attr) => attr.name === 'type')
    if (!typeAttr || typeAttr.value.trim().toLowerCase() !== 'checkbox') {
      return null
    }
    const isChecked = attrs.some((attr) => attr.name === 'checked')
    const classAttr = attrs.find((attr) => attr.name === 'class')
    const parts = ['<input', 'type="checkbox"', 'disabled=""']
    if (isChecked) {
      parts.push('checked=""')
    }
    if (classAttr && classAttr.value.length > 0) {
      parts.push(`class="${escapeHtmlAttr(classAttr.value)}"`)
    }
    return `${parts.join(' ')}>`
  }

  const tagSpecific = TAG_ALLOWED_ATTRS[tagName]
  const safeAttrs: Array<[string, string]> = []
  const seen = new Set<string>()
  let hasBlankTarget = false
  let relIndex = -1

  for (const attr of attrs) {
    const name = attr.name
    if (seen.has(name)) {
      continue
    }
    if (name.startsWith('on') || name === 'style' || name === 'srcdoc' || name === 'formaction') {
      continue
    }
    const isAllowedName =
      GLOBAL_ALLOWED_ATTRS.has(name) ||
      SAFE_ARIA_ATTRS.has(name) ||
      SAFE_DATA_ATTR_RE.test(name) ||
      Boolean(tagSpecific?.has(name))

    if (!isAllowedName) {
      continue
    }

    const value = attr.value
    if (name === 'href' || name === 'src' || name === 'cite') {
      const normalizedUrl = normalizeViewerUrl(value)
      if (!isSafeViewerUrl(normalizedUrl)) {
        continue
      }
      if (/^data:/i.test(normalizedUrl) && !(tagName === 'img' && name === 'src')) {
        continue
      }
      seen.add(name)
      safeAttrs.push([name, stripAsciiControlChars(value).trim()])
      continue
    }

    if (name === 'target') {
      const normalized = value.trim().toLowerCase()
      if (normalized !== '_blank' && normalized !== '_self') {
        continue
      }
      if (normalized === '_blank') {
        hasBlankTarget = true
      }
      seen.add(name)
      safeAttrs.push([name, normalized])
      continue
    }

    if (name === 'rel') {
      seen.add(name)
      relIndex = safeAttrs.length
      safeAttrs.push([name, value])
      continue
    }

    if (name === 'loading') {
      const normalized = value.trim().toLowerCase()
      if (normalized !== 'lazy' && normalized !== 'eager') {
        continue
      }
      seen.add(name)
      safeAttrs.push([name, normalized])
      continue
    }

    if (name === 'dir') {
      const normalized = value.trim().toLowerCase()
      if (normalized !== 'ltr' && normalized !== 'rtl' && normalized !== 'auto') {
        continue
      }
      seen.add(name)
      safeAttrs.push([name, normalized])
      continue
    }

    seen.add(name)
    safeAttrs.push([name, value])
  }

  if (tagName === 'a' && hasBlankTarget) {
    if (relIndex >= 0) {
      const existing = safeAttrs[relIndex]?.[1] ?? ''
      const tokens = new Set(existing.split(/\s+/).filter(Boolean))
      tokens.add('noopener')
      tokens.add('noreferrer')
      safeAttrs[relIndex] = ['rel', Array.from(tokens).join(' ')]
    } else {
      safeAttrs.push(['rel', 'noopener noreferrer'])
    }
  }

  if (safeAttrs.length === 0) {
    return `<${tagName}>`
  }

  const serializedAttrs = safeAttrs
    .map(([name, value]) => `${name}="${escapeHtmlAttr(value)}"`)
    .join(' ')
  return `<${tagName} ${serializedAttrs}>`
}

function serializeStaticRewrittenLinkTag(
  tagName: string,
  attrs: readonly ParsedAttr[],
  selfClosing: boolean
): string {
  const parts: string[] = [`<${tagName}`]
  let blockedHref: string | null = null

  for (const attr of attrs) {
    if (attr.name === 'href' || attr.name === 'xlink:href' || attr.name.endsWith(':href')) {
      const cleaned = normalizeViewerUrl(attr.value)
      if (cleaned.startsWith('#')) {
        parts.push(`${attr.name}="${escapeHtmlAttr(cleaned)}"`)
      } else {
        blockedHref = attr.value
      }
      continue
    }
    if (attr.name === 'target' || attr.name === 'ping') {
      continue
    }
    if (attr.hasValue) {
      parts.push(`${attr.name}="${escapeHtmlAttr(attr.value)}"`)
    } else {
      parts.push(attr.name)
    }
  }

  if (blockedHref !== null) {
    parts.push(`data-kumi-blocked-href="${escapeHtmlAttr(blockedHref)}"`)
    parts.push('aria-disabled="true"')
  }

  return selfClosing ? `${parts.join(' ')} />` : `${parts.join(' ')}>`
}

function isMetaRefresh(attrs: readonly ParsedAttr[]): boolean {
  return attrs.some(
    (attr) =>
      attr.name === 'http-equiv' &&
      stripAsciiControlChars(decodeHtmlEntitiesRepeated(attr.value)).trim().toLowerCase() ===
        'refresh'
  )
}

type ScanTagResult =
  | { readonly kind: 'not-tag' }
  | { readonly kind: 'eof-in-tag' }
  | {
      readonly kind: 'tag'
      readonly tagName: string
      readonly isClosing: boolean
      readonly selfClosing: boolean
      readonly attrs: readonly ParsedAttr[]
      readonly endIndex: number
    }

function scanTagToken(html: string, start: number): ScanTagResult {
  const len = html.length
  let pos = start + 1
  let isClosing = false

  if (pos < len && html[pos] === '/') {
    isClosing = true
    pos += 1
  }

  const nameStart = pos
  if (pos >= len || !isAsciiAlpha(html.charCodeAt(pos))) {
    return { kind: 'not-tag' }
  }
  pos += 1
  while (pos < len && isTagNameChar(html.charCodeAt(pos))) {
    pos += 1
  }

  const tagName = html.slice(nameStart, pos).toLowerCase()
  const attrs: ParsedAttr[] = []

  while (pos < len) {
    pos = skipWhitespace(html, pos)
    if (pos >= len) {
      return { kind: 'eof-in-tag' }
    }
    const ch = html[pos]
    if (ch === '>') {
      return { kind: 'tag', tagName, isClosing, selfClosing: false, attrs, endIndex: pos + 1 }
    }
    if (ch === '/') {
      if (pos + 1 < len && html[pos + 1] === '>') {
        return { kind: 'tag', tagName, isClosing, selfClosing: true, attrs, endIndex: pos + 2 }
      }
      pos += 1
      continue
    }

    const attrNameStart = pos
    // HTML5 §13.2.5.32–33: an initial `=` starts the attribute name instead of acting as a value delimiter.
    if (ch === '=') {
      pos += 1
    }
    while (pos < len && isAttrNameChar(html.charCodeAt(pos))) {
      pos += 1
    }
    const attrName = html.slice(attrNameStart, pos).toLowerCase()
    pos = skipWhitespace(html, pos)

    let attrValue = ''
    let hasValue = false
    if (pos < len && html[pos] === '=') {
      hasValue = true
      pos += 1
      pos = skipWhitespace(html, pos)
      if (pos >= len) {
        return { kind: 'eof-in-tag' }
      }
      if (html[pos] === '"' || html[pos] === "'") {
        const quote = html[pos]
        pos += 1
        const valStart = pos
        while (pos < len && html[pos] !== quote) {
          pos += 1
        }
        if (pos >= len) {
          return { kind: 'eof-in-tag' }
        }
        attrValue = decodeHtmlEntitiesOnce(html.slice(valStart, pos))
        pos += 1
      } else if (html[pos] !== '>') {
        const valStart = pos
        while (pos < len && !isWhitespaceCode(html.charCodeAt(pos)) && html[pos] !== '>') {
          pos += 1
        }
        if (pos >= len) {
          return { kind: 'eof-in-tag' }
        }
        attrValue = decodeHtmlEntitiesOnce(html.slice(valStart, pos))
      }
    }

    if (!isClosing) {
      attrs.push({ name: attrName, value: attrValue, hasValue })
    }
  }

  return { kind: 'eof-in-tag' }
}

function skipRawElementBody(html: string, start: number, tagName: string): number {
  return findRawCloseTagEnd(html, start, tagName)
}

function findRawCloseTagEnd(html: string, start: number, tagName: string): number {
  const closeStart = findRawCloseTagStart(html, start, tagName)
  if (closeStart === -1) {
    return -1
  }
  const parsedClose = scanTagToken(html, closeStart)
  return parsedClose.kind === 'tag' ? parsedClose.endIndex : -1
}

function findRawCloseTagStart(html: string, start: number, tagName: string): number {
  const len = html.length
  const tagLen = tagName.length
  let searchFrom = start
  while (searchFrom < len) {
    const idx = html.indexOf('</', searchFrom)
    if (idx === -1) {
      return -1
    }
    const nameStart = idx + 2
    const afterIdx = nameStart + tagLen
    if (afterIdx <= len && matchesAsciiTagLower(html, nameStart, tagName)) {
      if (afterIdx === len) {
        return idx
      }
      const nextCode = html.charCodeAt(afterIdx)
      if (
        nextCode === 0x3e || // >
        nextCode === 0x2f || // /
        isWhitespaceCode(nextCode)
      ) {
        return idx
      }
    }
    searchFrom = nameStart
  }
  return -1
}

function matchesAsciiTagLower(source: string, start: number, lowerTag: string): boolean {
  for (let i = 0; i < lowerTag.length; i += 1) {
    let code = source.charCodeAt(start + i)
    if (code >= 0x41 && code <= 0x5a) {
      code += 0x20
    }
    if (code !== lowerTag.charCodeAt(i)) {
      return false
    }
  }
  return true
}

function findCommentEnd(html: string, start: number): number {
  // HTML5 §13.2.5.43–44: abrupt closing of empty comments (`<!-->` and `<!--->`).
  if (html[start] === '>') {
    return start + 1
  }
  if (html[start] === '-' && html[start + 1] === '>') {
    return start + 2
  }
  const len = html.length
  let pos = start
  while (pos < len) {
    const idx = html.indexOf('--', pos)
    if (idx === -1) {
      return -1
    }
    if (html[idx + 2] === '>') {
      return idx + 3
    }
    if (html[idx + 2] === '!' && html[idx + 3] === '>') {
      return idx + 4
    }
    pos = idx + 1
  }
  return -1
}

function decodeHtmlEntitiesOnce(input: string): string {
  if (!input.includes('&')) {
    return input
  }
  ENTITY_RE.lastIndex = 0
  return input.replace(
    ENTITY_RE,
    (full, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
      if (hex !== undefined) {
        return safeFromCodePoint(Number.parseInt(hex, 16), full)
      }
      if (dec !== undefined) {
        return safeFromCodePoint(Number.parseInt(dec, 10), full)
      }
      if (named !== undefined) {
        const mapped = NAMED_ENTITIES[named.toLowerCase()]
        if (mapped !== undefined) {
          return mapped
        }
      }
      return full
    }
  )
}

function decodeHtmlEntitiesRepeated(input: string): string {
  let current = input
  for (let pass = 0; pass < 4; pass += 1) {
    const next = decodeHtmlEntitiesOnce(current)
    if (next === current) {
      return current
    }
    current = next
  }
  return current
}

function safeFromCodePoint(codePoint: number, fallback: string): string {
  if (
    !Number.isFinite(codePoint) ||
    codePoint < 0 ||
    codePoint > 0x10ffff ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return fallback
  }
  return String.fromCodePoint(codePoint)
}

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function minPositiveIndex(...indices: readonly number[]): number {
  let min = -1
  for (const idx of indices) {
    if (idx !== -1 && (min === -1 || idx < min)) {
      min = idx
    }
  }
  return min
}

function skipWhitespace(str: string, pos: number): number {
  let idx = pos
  while (idx < str.length && isWhitespaceCode(str.charCodeAt(idx))) {
    idx += 1
  }
  return idx
}

function isWhitespaceCode(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0c
}

function isAsciiAlpha(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)
}

function isTagNameChar(code: number): boolean {
  // HTML5 §13.2.5.8: tag names terminate only on ASCII whitespace, `/`, or `>`.
  return !isWhitespaceCode(code) && code !== 0x2f && code !== 0x3e
}

function isAttrNameChar(code: number): boolean {
  // HTML5 §13.2.5.33: attribute names terminate only on ASCII whitespace, `/`, `=`, or `>`.
  return (
    !isWhitespaceCode(code) &&
    code !== 0x3d && // =
    code !== 0x3e && // >
    code !== 0x2f // /
  )
}

function stripAsciiControlChars(input: string): string {
  let result = ''
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      continue
    }
    result += input[i] ?? ''
  }
  return result
}
