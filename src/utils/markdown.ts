// Pure zero-DOM L0 GFM Markdown block/inline parser, URL sanitizer, heading extractor, CJK-aware stats, and quote-aware HTML highlight tokenizer (internal L0, never exported publicly).

export type MarkdownCalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution'
export type MarkdownTableAlignment = 'left' | 'center' | 'right' | undefined
export type SafeHighlightTag = 'span' | 'mark' | 'em' | 'strong' | 'b' | 'i' | 'br'

export interface MarkdownHeadingItem {
  /** Deterministic slug matching the rendered heading element's `id`. */
  readonly id: string
  readonly level: 1 | 2 | 3 | 4 | 5 | 6
  readonly text: string
  /** 1-based source line number where the heading appears. */
  readonly line: number
}

export interface MarkdownStats {
  readonly words: number
  readonly chars: number
  readonly lines: number
  readonly readingTimeMinutes: number
}

export type MarkdownInlineNode =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'code'; readonly code: string }
  | {
      readonly type: 'image'
      readonly alt: string
      readonly rawUrl: string
      readonly safeUrl?: string
      readonly title?: string
    }
  | {
      readonly type: 'link'
      readonly rawUrl: string
      readonly safeUrl?: string
      readonly title?: string
      readonly isExternal: boolean
      readonly isAutolink?: boolean
      readonly children: readonly MarkdownInlineNode[]
    }
  | { readonly type: 'strong'; readonly children: readonly MarkdownInlineNode[] }
  | { readonly type: 'em'; readonly children: readonly MarkdownInlineNode[] }
  | { readonly type: 'del'; readonly children: readonly MarkdownInlineNode[] }

export interface MarkdownParagraphLine {
  readonly inlines: readonly MarkdownInlineNode[]
  readonly hardBreak: boolean
}

export interface MarkdownListItemNode {
  readonly indent: number
  readonly ordered: boolean
  readonly startNumber: number
  readonly lineIndex: number
  readonly text: string
  readonly plainText: string
  readonly inlines: readonly MarkdownInlineNode[]
  readonly isTask: boolean
  readonly checked: boolean
  readonly children: readonly MarkdownListBlockNode[]
}

export interface MarkdownListBlockNode {
  readonly type: 'list'
  readonly ordered: boolean
  readonly start: number
  readonly hasTask: boolean
  readonly lineIndex: number
  readonly items: readonly MarkdownListItemNode[]
}

export type MarkdownBlockNode =
  | {
      readonly type: 'heading'
      readonly level: 1 | 2 | 3 | 4 | 5 | 6
      readonly id: string
      readonly rawText: string
      readonly plainText: string
      readonly inlines: readonly MarkdownInlineNode[]
      readonly lineIndex: number
    }
  | {
      readonly type: 'code'
      readonly code: string
      readonly lang: string
      readonly info: string
      readonly lineIndex: number
    }
  | {
      readonly type: 'hr'
      readonly lineIndex: number
    }
  | {
      readonly type: 'blockquote'
      readonly children: readonly MarkdownBlockNode[]
      readonly lineIndex: number
    }
  | {
      readonly type: 'callout'
      readonly kind: MarkdownCalloutKind
      readonly title?: string
      readonly children: readonly MarkdownBlockNode[]
      readonly lineIndex: number
    }
  | {
      readonly type: 'table'
      readonly headers: readonly (readonly MarkdownInlineNode[])[]
      readonly alignments: readonly MarkdownTableAlignment[]
      readonly rows: readonly (readonly (readonly MarkdownInlineNode[])[])[]
      readonly lineIndex: number
    }
  | MarkdownListBlockNode
  | {
      readonly type: 'paragraph'
      readonly lines: readonly MarkdownParagraphLine[]
      readonly lineIndex: number
    }

export interface MarkdownParseOptions {
  /** Recognize GitHub `> [!NOTE]` style callouts as `callout` blocks. Defaults to `true`. */
  readonly parseCallouts?: boolean
  /** Recognize `•` (U+2022) as an unordered bullet marker in addition to `-`, `*`, `+`. Defaults to `false`. */
  readonly allowUnicodeBullets?: boolean
}

export type SafeHighlightStyle = Partial<
  Record<'color' | 'backgroundColor' | 'fontWeight' | 'fontStyle' | 'textDecoration', string>
>

export type SafeHighlightNode =
  | { readonly type: 'text'; readonly text: string }
  | {
      readonly type: 'element'
      readonly tag: SafeHighlightTag
      readonly className?: string
      readonly dataAttrs?: Readonly<Record<string, string>>
      readonly style?: SafeHighlightStyle
      readonly children: readonly SafeHighlightNode[]
    }

export interface TokenizeHtmlOptions {
  /** Override allowed inline highlight tags (subset of `SafeHighlightTag`). */
  readonly allowedTags?: ReadonlySet<string>
  /** Whether to parse and allow safe color/font inline styles. Defaults to `true`. */
  readonly allowStyles?: boolean
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/
const INDENTED_CODE_RE = /^(?: {4}|\t)/
const ATX_HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/
const HR_RE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const BLOCKQUOTE_RE = /^ {0,3}> ?(.*)$/
const CALLOUT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+(.*))?$/i
const TASK_LIST_ITEM_RE = /^([ \t]*)([-*+])[ \t]+\[([ xX])\](?:[ \t]+(.*)|[ \t]*)$/
const UNORDERED_LIST_ITEM_RE = /^([ \t]*)([-*+])[ \t]+(.*)$/
const UNICODE_UNORDERED_LIST_ITEM_RE = /^([ \t]*)([-*+•])[ \t]+(.*)$/
const ORDERED_LIST_ITEM_RE = /^([ \t]*)(\d{1,9})\.[ \t]+(.*)$/
const TABLE_DELIMITER_CELL_RE = /^:?-+:?$/
const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const NON_CJK_WORD_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu
const SAFE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|avif)(?:;charset=[a-z0-9._-]+)?;base64,[a-z0-9+/=\s]+$/i
const SAFE_CLASS_RE = /^[a-zA-Z0-9_\s-]+$/
const SAFE_DATA_ATTR_RE = /^data-[a-z0-9-]+$/
const SAFE_CSS_VALUE_RE = /^[#a-zA-Z0-9(),.\s%/_-]+$/
const DANGEROUS_CSS_RE = /url\s*\(|expression\s*\(|javascript:|@import/i
const HTML_ENTITY_RE = /&(?:#x([0-9a-f]+);?|#([0-9]+);?|([a-z]+);)/gi
const ASCII_PUNCTUATION = new Set('\\`*_[]{}()#+-.!~|<>')

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
  colon: ':',
  tab: '\t',
  newline: '\n',
  sol: '/'
}

const DROP_HIGHLIGHT_BODY_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'svg',
  'math',
  'object',
  'embed',
  'noscript',
  'template',
  'textarea',
  'title'
])

const DEFAULT_ALLOWED_HIGHLIGHT_TAGS: ReadonlySet<string> = new Set([
  'span',
  'mark',
  'em',
  'strong',
  'b',
  'i',
  'br'
])

const ALLOWED_HIGHLIGHT_STYLE_PROPS: Readonly<Record<string, keyof SafeHighlightStyle>> = {
  color: 'color',
  'background-color': 'backgroundColor',
  'font-weight': 'fontWeight',
  'font-style': 'fontStyle',
  'text-decoration': 'textDecoration'
}

interface SourceLine {
  readonly text: string
  readonly lineIndex: number
}

interface FenceState {
  readonly char: string
  readonly length: number
}

interface MutableListItem {
  readonly indent: number
  readonly ordered: boolean
  readonly startNumber: number
  readonly lineIndex: number
  readonly text: string
  readonly isTask: boolean
  readonly checked: boolean
  readonly children: MutableListBlock[]
}

interface MutableListBlock {
  readonly ordered: boolean
  readonly start: number
  readonly lineIndex: number
  hasTask: boolean
  readonly items: MutableListItem[]
}

interface ParseContext {
  readonly nextHeadingId: (text: string) => string
  readonly parseCallouts: boolean
  readonly allowUnicodeBullets: boolean
}

/** Parses GFM Markdown into a pure zero-DOM block & inline AST. */
export function parseMarkdownBlocks(
  markdown: string,
  options: MarkdownParseOptions = {}
): readonly MarkdownBlockNode[] {
  if (markdown.trim().length === 0) return []
  const sourceLines: SourceLine[] = normalizeLines(markdown).map((text, lineIndex) => ({
    text,
    lineIndex
  }))
  const ctx: ParseContext = {
    nextHeadingId: createHeadingSlugger(),
    parseCallouts: options.parseCallouts ?? true,
    allowUnicodeBullets: options.allowUnicodeBullets ?? false
  }
  return parseSourceLines(sourceLines, ctx)
}

/** Tokenizes inline GFM Markdown (escapes, code spans, images, links, autolinks, emphasis, strikethrough). */
export function parseInlineMarkdown(
  input: string,
  depth = 0,
  allowLinks = true
): readonly MarkdownInlineNode[] {
  if (depth > 8) return input.length > 0 ? [{ type: 'text', text: input }] : []

  const nodes: MarkdownInlineNode[] = []
  let textBuffer = ''
  let i = 0

  const flushText = (): void => {
    if (textBuffer.length > 0) {
      nodes.push({ type: 'text', text: textBuffer })
      textBuffer = ''
    }
  }

  while (i < input.length) {
    const ch = input[i] ?? ''

    // 1. Backslash escape
    if (ch === '\\' && i + 1 < input.length && ASCII_PUNCTUATION.has(input[i + 1] ?? '')) {
      textBuffer += input[i + 1] ?? ''
      i += 2
      continue
    }

    // 2. Inline code span
    if (ch === '`') {
      const codeSpan = matchCodeSpan(input, i)
      if (codeSpan) {
        flushText()
        nodes.push({ type: 'code', code: codeSpan.content })
        i = codeSpan.nextIndex
        continue
      }
    }

    // 3. Image: ![alt](url "title")
    if (ch === '!' && input[i + 1] === '[') {
      const imgMatch = matchBracketedTarget(input, i + 1)
      if (imgMatch) {
        flushText()
        const safeUrl = sanitizeMarkdownUrl(imgMatch.url, 'image')
        nodes.push({
          type: 'image',
          alt: imgMatch.label,
          rawUrl: imgMatch.url,
          safeUrl,
          title: imgMatch.title
        })
        i = imgMatch.nextIndex
        continue
      }
    }

    // 4. Link: [label](url "title")
    if (allowLinks && ch === '[') {
      const linkMatch = matchBracketedTarget(input, i)
      if (linkMatch) {
        flushText()
        const children = parseInlineMarkdown(linkMatch.label, depth + 1, false)
        const safeUrl = sanitizeMarkdownUrl(linkMatch.url, 'link')
        const lowerHref = safeUrl?.toLowerCase() ?? ''
        const isExternal = lowerHref.startsWith('http://') || lowerHref.startsWith('https://')
        nodes.push({
          type: 'link',
          rawUrl: linkMatch.url,
          safeUrl,
          title: linkMatch.title,
          isExternal,
          children
        })
        i = linkMatch.nextIndex
        continue
      }
    }

    // 5. Autolink: <https://...> / <http://...> / <mailto:...>
    if (allowLinks && ch === '<') {
      const closeAngle = input.indexOf('>', i + 1)
      if (closeAngle > i + 1) {
        const candidate = input.slice(i + 1, closeAngle)
        if (!/\s/.test(candidate)) {
          const safeUrl = sanitizeMarkdownUrl(candidate, 'link')
          const lowerHref = safeUrl?.toLowerCase()
          if (
            safeUrl &&
            lowerHref &&
            (lowerHref.startsWith('http://') ||
              lowerHref.startsWith('https://') ||
              lowerHref.startsWith('mailto:'))
          ) {
            flushText()
            const isExternal = lowerHref.startsWith('http://') || lowerHref.startsWith('https://')
            const label = candidate.toLowerCase().startsWith('mailto:')
              ? candidate.slice(7)
              : candidate
            nodes.push({
              type: 'link',
              rawUrl: candidate,
              safeUrl,
              isExternal,
              isAutolink: true,
              children: [{ type: 'text', text: label }]
            })
            i = closeAngle + 1
            continue
          }
        }
      }
    }

    // 6. Bold + Italic: ***text*** or ___text___
    if (
      (input.startsWith('***', i) || (input.startsWith('___', i) && canOpenUnderscore(input, i))) &&
      i + 3 < input.length
    ) {
      const marker = input.slice(i, i + 3)
      const closeIdx = findClosingDelimiter(input, i + 3, marker, marker === '___')
      if (closeIdx > i + 3) {
        flushText()
        nodes.push({
          type: 'strong',
          children: [
            {
              type: 'em',
              children: parseInlineMarkdown(input.slice(i + 3, closeIdx), depth + 1, allowLinks)
            }
          ]
        })
        i = closeIdx + 3
        continue
      }
    }

    // 7. Bold: **text** or __text__
    if (
      (input.startsWith('**', i) || (input.startsWith('__', i) && canOpenUnderscore(input, i))) &&
      i + 2 < input.length
    ) {
      const marker = input.slice(i, i + 2)
      const closeIdx = findClosingDelimiter(input, i + 2, marker, marker === '__')
      if (closeIdx > i + 2) {
        flushText()
        nodes.push({
          type: 'strong',
          children: parseInlineMarkdown(input.slice(i + 2, closeIdx), depth + 1, allowLinks)
        })
        i = closeIdx + 2
        continue
      }
    }

    // 8. Strikethrough: ~~text~~
    if (input.startsWith('~~', i) && i + 2 < input.length) {
      const closeIdx = findClosingDelimiter(input, i + 2, '~~', false)
      if (closeIdx > i + 2) {
        flushText()
        nodes.push({
          type: 'del',
          children: parseInlineMarkdown(input.slice(i + 2, closeIdx), depth + 1, allowLinks)
        })
        i = closeIdx + 2
        continue
      }
    }

    // 9. Italic: *text* or _text_
    if ((ch === '*' || (ch === '_' && canOpenUnderscore(input, i))) && i + 1 < input.length) {
      const closeIdx = findClosingDelimiter(input, i + 1, ch, ch === '_')
      if (closeIdx > i + 1) {
        flushText()
        nodes.push({
          type: 'em',
          children: parseInlineMarkdown(input.slice(i + 1, closeIdx), depth + 1, allowLinks)
        })
        i = closeIdx + 1
        continue
      }
    }

    textBuffer += ch
    i += 1
  }

  flushText()
  return nodes
}

/** Extracts ATX headings (H1–H6) with deterministic slug IDs while ignoring fenced code blocks. */
export function extractMarkdownHeadings(markdown: string): readonly MarkdownHeadingItem[] {
  const lines = normalizeLines(markdown)
  const nextSlug = createHeadingSlugger()
  const headings: MarkdownHeadingItem[] = []
  let fence: FenceState | null = null

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (fence) {
      if (isFenceClose(line, fence)) {
        fence = null
      }
      continue
    }

    const opened = matchFenceOpen(line)
    if (opened) {
      fence = opened.fence
      continue
    }

    const heading = parseAtxHeading(line)
    if (heading) {
      const plainText = stripInlineMarkdown(heading.rawText)
      headings.push({
        id: nextSlug(plainText),
        level: heading.level,
        text: plainText,
        line: i + 1
      })
    }
  }

  return headings
}

/** Computes CJK-aware word count, character count, line count, and estimated reading time. */
export function computeMarkdownStats(markdown: string): MarkdownStats {
  const chars = markdown.length
  if (chars === 0) {
    return { words: 0, chars: 0, lines: 0, readingTimeMinutes: 0 }
  }

  const lines = normalizeLines(markdown).length
  const cjkMatches = markdown.match(CJK_CHAR_RE)
  const cjkCount = cjkMatches ? cjkMatches.length : 0
  const withoutCjk = markdown.replace(CJK_CHAR_RE, ' ')
  const latinMatches = withoutCjk.match(NON_CJK_WORD_RE)
  const latinCount = latinMatches ? latinMatches.length : 0
  const words = cjkCount + latinCount
  const readingTimeMinutes =
    words === 0 ? 0 : Math.max(1, Math.ceil(latinCount / 200 + cjkCount / 350))

  return { words, chars, lines, readingTimeMinutes }
}

/** Toggles a GFM task-list checkbox (`- [ ]` / `- [x]`) at a 0-based source line index. */
export function toggleMarkdownTaskAtLine(
  markdown: string,
  lineIndex: number,
  checked?: boolean
): string {
  if (lineIndex < 0) return markdown
  const lineEnding = markdown.includes('\r\n') ? '\r\n' : '\n'
  const rawLines = markdown.split(/\r\n|\n|\r/)
  if (lineIndex >= rawLines.length) return markdown

  const targetLine = rawLines[lineIndex] ?? ''
  const match = targetLine.match(/^([ \t]*[-*+][ \t]+\[)([ xX])(\](?:[ \t].*|[ \t]*))$/)
  if (!match) return markdown

  const currentChecked = (match[2] ?? ' ').toLowerCase() === 'x'
  const nextChecked = checked !== undefined ? checked : !currentChecked
  if (nextChecked === currentChecked) return markdown

  rawLines[lineIndex] = `${match[1] ?? ''}${nextChecked ? 'x' : ' '}${match[3] ?? ''}`
  return rawLines.join(lineEnding)
}

/**
 * Validates Markdown link and image URLs against a strict allowlist.
 * Allows case-insensitive `http://`, `https://`, `mailto:` (links), safe relative paths, and raster base64 data images.
 * Blocks `javascript:`, `vbscript:`, `data:text/html`, `data:image/svg+xml`, `file:`, protocol-relative `//`, backslashes (`/\`), and control characters.
 */
export function sanitizeMarkdownUrl(
  rawUrl: string | undefined,
  kind: 'link' | 'image' = 'link'
): string | undefined {
  if (!rawUrl || hasControlChar(rawUrl)) return undefined
  const trimmed = rawUrl.trim()
  if (trimmed.length === 0 || trimmed.includes('\\')) return undefined

  const decodedProbe = stripWhitespaceAndControls(decodeHtmlEntities(trimmed))
  if (decodedProbe.length === 0 || decodedProbe.includes('\\')) return undefined

  if (trimmed.startsWith('#')) {
    return kind === 'link' ? trimmed : undefined
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || decodedProbe.startsWith('//')) return undefined
    return trimmed
  }
  if (trimmed.startsWith('./') || trimmed.startsWith('../')) {
    return trimmed
  }

  const lowerProbe = decodedProbe.toLowerCase()
  if (lowerProbe.startsWith('data:')) {
    if (kind === 'image' && SAFE_DATA_IMAGE_RE.test(trimmed)) {
      return trimmed
    }
    return undefined
  }

  if (
    lowerProbe.startsWith('javascript:') ||
    lowerProbe.startsWith('vbscript:') ||
    lowerProbe.startsWith('file:')
  ) {
    return undefined
  }

  try {
    const parsed = new URL(trimmed)
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname.length > 0
    ) {
      return trimmed
    }
    if (kind === 'link' && parsed.protocol === 'mailto:' && parsed.pathname.length > 0) {
      return trimmed
    }
    return undefined
  } catch {
    // Why: Malformed or unsupported URI schemes must fail closed instead of rendering clickable/loadable URLs.
    return undefined
  }
}

/**
 * Quote-aware HTML syntax highlighter sanitizer returning a safe allowlisted node tree (zero DOM / no dangerouslySetInnerHTML).
 * Permits allowlisted inline tags (`span`, `mark`, `em`, `strong`, `b`, `i`, `br` by default) with validated `class`, `data-*`,
 * and safe color/font inline styles; drops dangerous elements (`script`, `style`, `svg`, `iframe`, etc.) and their bodies completely.
 */
export function tokenizeHtml(
  html: string,
  options: TokenizeHtmlOptions = {}
): readonly SafeHighlightNode[] {
  if (typeof html !== 'string' || html.length === 0) return []

  const allowedTags = options.allowedTags ?? DEFAULT_ALLOWED_HIGHLIGHT_TAGS
  const allowStyles = options.allowStyles ?? true

  interface Frame {
    readonly tag: SafeHighlightTag | null
    readonly className?: string
    readonly dataAttrs?: Readonly<Record<string, string>>
    readonly style?: SafeHighlightStyle
    readonly children: SafeHighlightNode[]
  }

  const root: Frame = { tag: null, children: [] }
  const stack: Frame[] = [root]
  let dropDepth = 0
  let droppedTagName = ''
  let cursor = 0

  const flushFrame = (finished: Frame): void => {
    if (!finished.tag) return
    stack[stack.length - 1]?.children.push({
      type: 'element',
      tag: finished.tag,
      className: finished.className,
      dataAttrs: finished.dataAttrs,
      style: finished.style,
      children: finished.children
    })
  }

  while (cursor < html.length) {
    const lt = html.indexOf('<', cursor)
    if (lt === -1) {
      if (dropDepth === 0) {
        const tail = decodeHtmlEntities(html.slice(cursor))
        if (tail.length > 0) {
          stack[stack.length - 1]?.children.push({ type: 'text', text: tail })
        }
      }
      break
    }

    if (lt > cursor && dropDepth === 0) {
      const text = decodeHtmlEntities(html.slice(cursor, lt))
      if (text.length > 0) {
        stack[stack.length - 1]?.children.push({ type: 'text', text })
      }
    }

    // HTML comment
    if (html.startsWith('<!--', lt)) {
      const commentEnd = html.indexOf('-->', lt + 4)
      cursor = commentEnd === -1 ? html.length : commentEnd + 3
      continue
    }

    const gt = findTagEnd(html, lt + 1)
    if (gt === -1) {
      if (dropDepth === 0) {
        const text = decodeHtmlEntities(html.slice(lt))
        if (text.length > 0) {
          stack[stack.length - 1]?.children.push({ type: 'text', text })
        }
      }
      break
    }

    const rawTag = html.slice(lt + 1, gt).trim()
    cursor = gt + 1

    if (rawTag.length === 0) continue

    const isClosing = rawTag.startsWith('/')
    const isSelfClosing = !isClosing && rawTag.endsWith('/')
    const tagBody = (
      isClosing ? rawTag.slice(1) : isSelfClosing ? rawTag.slice(0, -1) : rawTag
    ).trim()
    const spaceIdx = tagBody.search(/\s/)
    const tagName = (spaceIdx === -1 ? tagBody : tagBody.slice(0, spaceIdx)).toLowerCase()
    const attrSlice = spaceIdx === -1 ? '' : tagBody.slice(spaceIdx + 1)

    if (dropDepth > 0) {
      if (isClosing && tagName === droppedTagName) {
        dropDepth -= 1
      } else if (!isClosing && !isSelfClosing && tagName === droppedTagName) {
        dropDepth += 1
      }
      continue
    }

    if (!isClosing && DROP_HIGHLIGHT_BODY_TAGS.has(tagName)) {
      if (!isSelfClosing) {
        dropDepth = 1
        droppedTagName = tagName
      }
      continue
    }

    const safeTag = toSafeHighlightTag(tagName, allowedTags)
    if (!safeTag) {
      continue
    }

    if (isClosing) {
      for (let s = stack.length - 1; s >= 1; s -= 1) {
        if (stack[s]?.tag === safeTag) {
          while (stack.length - 1 >= s) {
            const finished = stack.pop()
            if (finished) flushFrame(finished)
          }
          break
        }
      }
      continue
    }

    const attrs = parseSafeHighlightAttributes(attrSlice, allowStyles)
    if (isSelfClosing || safeTag === 'br') {
      stack[stack.length - 1]?.children.push({
        type: 'element',
        tag: safeTag,
        className: attrs.className,
        dataAttrs: attrs.dataAttrs,
        style: attrs.style,
        children: []
      })
    } else {
      stack.push({
        tag: safeTag,
        className: attrs.className,
        dataAttrs: attrs.dataAttrs,
        style: attrs.style,
        children: []
      })
    }
  }

  while (stack.length > 1) {
    const finished = stack.pop()
    if (finished) flushFrame(finished)
  }

  return root.children
}

/** Strips inline Markdown formatting tokens to produce plain heading/task text. */
export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`+([^`]+)`+/g, '$1')
    .replace(/(\*\*\*|___)(.*?)\1/g, '$2')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/(^|[^\w])\*([^*]+)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w])_([^_]+)_(?!\w)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!~|<>])/g, '$1')
    .trim()
}

/** Creates a stateful deterministic heading slug generator that appends `-1`, `-2`, … on collisions. */
export function createHeadingSlugger(): (text: string) => string {
  const counts = new Map<string, number>()
  return (text: string): string => {
    const base = slugifyHeading(text)
    const seen = counts.get(base) ?? 0
    counts.set(base, seen + 1)
    return seen === 0 ? base : `${base}-${seen}`
  }
}

/** Produces a deterministic URL-safe heading slug matching `@jeryfan/kumi/markdown` and `markdown-editor`. */
export function slugifyHeading(text: string): string {
  const slug = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return slug.length > 0 ? slug : 'section'
}

/** Returns true if a string contains ASCII control characters (U+0000–U+001F or U+007F). */
export function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      return true
    }
  }
  return false
}

/** Decodes numeric and common named HTML entities without touching the DOM. */
export function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input
  return input.replace(HTML_ENTITY_RE, (full, hex?: string, dec?: string, named?: string) => {
    if (hex) {
      const codePoint = Number.parseInt(hex, 16)
      return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : full
    }
    if (dec) {
      const codePoint = Number.parseInt(dec, 10)
      return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : full
    }
    if (named) {
      return NAMED_HTML_ENTITIES[named.toLowerCase()] ?? full
    }
    return full
  })
}

function parseSourceLines(lines: readonly SourceLine[], ctx: ParseContext): MarkdownBlockNode[] {
  const blocks: MarkdownBlockNode[] = []
  let i = 0

  while (i < lines.length) {
    const current = lines[i]
    if (!current || current.text.trim().length === 0) {
      i += 1
      continue
    }

    // 1. Fenced code block
    const fenceOpen = matchFenceOpen(current.text)
    if (fenceOpen) {
      const codeLines: string[] = []
      const startLine = current.lineIndex
      i += 1
      while (i < lines.length) {
        const nextLine = lines[i]
        if (!nextLine) break
        if (isFenceClose(nextLine.text, fenceOpen.fence)) {
          i += 1
          break
        }
        codeLines.push(nextLine.text)
        i += 1
      }
      const cleanLang = fenceOpen.info.trim().split(/\s+/)[0] ?? ''
      blocks.push({
        type: 'code',
        code: codeLines.join('\n'),
        lang: cleanLang,
        info: fenceOpen.info,
        lineIndex: startLine
      })
      continue
    }

    // 2. ATX Heading
    const heading = parseAtxHeading(current.text)
    if (heading) {
      const plainText = stripInlineMarkdown(heading.rawText)
      blocks.push({
        type: 'heading',
        level: heading.level,
        id: ctx.nextHeadingId(plainText),
        rawText: heading.rawText,
        plainText,
        inlines: parseInlineMarkdown(heading.rawText),
        lineIndex: current.lineIndex
      })
      i += 1
      continue
    }

    // 3. Horizontal rule
    if (HR_RE.test(current.text)) {
      blocks.push({ type: 'hr', lineIndex: current.lineIndex })
      i += 1
      continue
    }

    // 4. Blockquote / GitHub Callout
    if (BLOCKQUOTE_RE.test(current.text)) {
      const startLine = current.lineIndex
      const quotedLines: SourceLine[] = []
      while (i < lines.length) {
        const line = lines[i]
        if (!line) break
        const bqMatch = line.text.match(BLOCKQUOTE_RE)
        if (!bqMatch) break
        quotedLines.push({ text: bqMatch[1] ?? '', lineIndex: line.lineIndex })
        i += 1
      }
      blocks.push(parseBlockquoteOrCallout(quotedLines, startLine, ctx))
      continue
    }

    // 5. GFM Table
    const nextLine = lines[i + 1]
    if (nextLine && isTableHeaderPair(current.text, nextLine.text)) {
      const startLine = current.lineIndex
      const headerCells = splitTableRow(current.text)
      const alignments = parseTableAlignments(nextLine.text)
      const bodyRows: string[][] = []
      i += 2
      while (i < lines.length) {
        const rowLine = lines[i]
        if (!rowLine || rowLine.text.trim().length === 0 || !rowLine.text.includes('|')) {
          break
        }
        if (
          matchFenceOpen(rowLine.text) ||
          parseAtxHeading(rowLine.text) ||
          BLOCKQUOTE_RE.test(rowLine.text) ||
          HR_RE.test(rowLine.text)
        ) {
          break
        }
        bodyRows.push(splitTableRow(rowLine.text))
        i += 1
      }
      const colCount = Math.max(headerCells.length, alignments.length)
      const headers = Array.from({ length: colCount }, (_, c) =>
        parseInlineMarkdown(headerCells[c] ?? '')
      )
      const rows = bodyRows.map((row) =>
        Array.from({ length: colCount }, (_, c) => parseInlineMarkdown(row[c] ?? ''))
      )
      blocks.push({
        type: 'table',
        headers,
        alignments,
        rows,
        lineIndex: startLine
      })
      continue
    }

    // 6. Unordered / Ordered / Task Lists (top-level starts with 0–3 spaces)
    if (isTopLevelListLine(current.text, ctx.allowUnicodeBullets)) {
      const listLines: SourceLine[] = []
      while (i < lines.length) {
        const line = lines[i]
        if (!line) break
        if (line.text.trim().length === 0) {
          const peek = lines[i + 1]
          if (peek && isListLine(peek.text, ctx.allowUnicodeBullets)) {
            i += 1
            continue
          }
          break
        }
        if (!isListLine(line.text, ctx.allowUnicodeBullets)) break
        listLines.push(line)
        i += 1
      }
      blocks.push(...buildListTree(listLines, ctx.allowUnicodeBullets))
      continue
    }

    // 7. Indented code block (4 spaces or leading tab at block start)
    if (INDENTED_CODE_RE.test(current.text)) {
      const startLine = current.lineIndex
      const codeLines: string[] = []
      while (i < lines.length) {
        const line = lines[i]
        if (!line) break
        if (line.text.trim().length === 0) {
          // Include blank lines only if followed by another indented code line
          let lookahead = i + 1
          while (lookahead < lines.length && (lines[lookahead]?.text.trim().length ?? 0) === 0) {
            lookahead += 1
          }
          const nextNonBlank = lines[lookahead]
          if (nextNonBlank && INDENTED_CODE_RE.test(nextNonBlank.text)) {
            codeLines.push('')
            i += 1
            continue
          }
          break
        }
        if (!INDENTED_CODE_RE.test(line.text)) break
        codeLines.push(stripSingleCodeIndent(line.text))
        i += 1
      }
      blocks.push({
        type: 'code',
        code: codeLines.join('\n'),
        lang: '',
        info: '',
        lineIndex: startLine
      })
      continue
    }

    // 8. Paragraph
    const startLine = current.lineIndex
    const paragraphRawLines: string[] = [current.text]
    i += 1
    while (i < lines.length) {
      const line = lines[i]
      if (!line || line.text.trim().length === 0) break
      if (
        matchFenceOpen(line.text) ||
        parseAtxHeading(line.text) ||
        HR_RE.test(line.text) ||
        BLOCKQUOTE_RE.test(line.text) ||
        isTopLevelListLine(line.text, ctx.allowUnicodeBullets)
      ) {
        break
      }
      const upcoming = lines[i + 1]
      if (upcoming && isTableHeaderPair(line.text, upcoming.text)) {
        break
      }
      paragraphRawLines.push(line.text)
      i += 1
    }
    blocks.push({
      type: 'paragraph',
      lines: parseParagraphLines(paragraphRawLines),
      lineIndex: startLine
    })
  }

  return blocks
}

function parseBlockquoteOrCallout(
  quotedLines: readonly SourceLine[],
  startLine: number,
  ctx: ParseContext
): MarkdownBlockNode {
  if (ctx.parseCallouts) {
    const firstLine = quotedLines[0]
    const calloutMatch = firstLine?.text.trim().match(CALLOUT_RE)
    if (calloutMatch) {
      const kind = normalizeCalloutKind((calloutMatch[1] ?? 'note').toLowerCase())
      const customTitle = calloutMatch[2]?.trim()
      const bodyLines = quotedLines.slice(1)
      return {
        type: 'callout',
        kind,
        title: customTitle && customTitle.length > 0 ? customTitle : undefined,
        children: bodyLines.length > 0 ? parseSourceLines(bodyLines, ctx) : [],
        lineIndex: startLine
      }
    }
  }

  return {
    type: 'blockquote',
    children: parseSourceLines(quotedLines, ctx),
    lineIndex: startLine
  }
}

function parseParagraphLines(rawLines: readonly string[]): MarkdownParagraphLine[] {
  return rawLines.map((raw) => {
    const hasTrailingSpacesBreak = / {2,}$/.test(raw)
    const hasBackslashBreak = raw.endsWith('\\') && !raw.endsWith('\\\\')
    const cleaned = hasTrailingSpacesBreak
      ? raw.replace(/ {2,}$/, '')
      : hasBackslashBreak
        ? raw.slice(0, -1)
        : raw
    return {
      inlines: parseInlineMarkdown(cleaned),
      hardBreak: hasTrailingSpacesBreak || hasBackslashBreak
    }
  })
}

function normalizeLines(markdown: string): string[] {
  return markdown.replace(/\r\n?/g, '\n').split('\n')
}

function stripSingleCodeIndent(line: string): string {
  if (line.startsWith('\t')) return line.slice(1)
  if (line.startsWith('    ')) return line.slice(4)
  return line
}

function matchFenceOpen(
  line: string
): { readonly fence: FenceState; readonly info: string } | null {
  const match = line.match(FENCE_OPEN_RE)
  if (!match) return null
  const marker = match[1] ?? ''
  const info = (match[2] ?? '').trim()
  const char = marker[0] ?? '`'
  // CommonMark: backtick fence info strings cannot contain backtick characters.
  if (char === '`' && info.includes('`')) return null
  return {
    fence: { char, length: marker.length },
    info
  }
}

function isFenceClose(line: string, fence: FenceState): boolean {
  const trimmed = line.trimStart()
  const leadingSpaces = line.length - trimmed.length
  if (leadingSpaces > 3) return false
  let count = 0
  while (count < trimmed.length && trimmed[count] === fence.char) {
    count += 1
  }
  if (count < fence.length) return false
  return trimmed.slice(count).trim().length === 0
}

function parseAtxHeading(
  line: string
): { readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly rawText: string } | null {
  const match = line.match(ATX_HEADING_RE)
  if (!match) return null
  const hashes = match[1] ?? ''
  const rawAfter = match[2] ?? ''
  // Require either whitespace after `#`s or end-of-line (reject `#hashtag`)
  const afterHashChar = line.trimStart()[hashes.length]
  if (afterHashChar !== undefined && afterHashChar !== ' ' && afterHashChar !== '\t') {
    return null
  }
  const cleaned = rawAfter
    .replace(/[ \t]+#+[ \t]*$/, '')
    .replace(/^#+[ \t]*$/, '')
    .trim()
  const level = toHeadingLevel(hashes.length)
  if (!level) return null
  return { level, rawText: cleaned }
}

function toHeadingLevel(length: number): 1 | 2 | 3 | 4 | 5 | 6 | null {
  switch (length) {
    case 1:
      return 1
    case 2:
      return 2
    case 3:
      return 3
    case 4:
      return 4
    case 5:
      return 5
    case 6:
      return 6
    default:
      return null
  }
}

function isTableHeaderPair(headerLine: string, delimiterLine: string): boolean {
  if (!headerLine.includes('|') || !delimiterLine.includes('|')) return false
  const delimiterCells = splitTableRow(delimiterLine)
  if (delimiterCells.length === 0) return false
  return delimiterCells.every((cell) => TABLE_DELIMITER_CELL_RE.test(cell.trim()))
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1)

  const cells: string[] = []
  let current = ''
  let inCode = false

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i] ?? ''
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|'
      i += 1
      continue
    }
    if (ch === '`') {
      inCode = !inCode
      current += ch
      continue
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  cells.push(current.trim())
  return cells
}

function parseTableAlignments(delimiterLine: string): MarkdownTableAlignment[] {
  return splitTableRow(delimiterLine).map((cell) => {
    const trimmed = cell.trim()
    const left = trimmed.startsWith(':')
    const right = trimmed.endsWith(':')
    if (left && right) return 'center'
    if (right) return 'right'
    if (left) return 'left'
    return undefined
  })
}

function isTopLevelListLine(line: string, allowUnicodeBullets: boolean): boolean {
  if (INDENTED_CODE_RE.test(line)) return false
  return isListLine(line, allowUnicodeBullets)
}

function isListLine(line: string, allowUnicodeBullets: boolean): boolean {
  const unorderedRe = allowUnicodeBullets ? UNICODE_UNORDERED_LIST_ITEM_RE : UNORDERED_LIST_ITEM_RE
  return TASK_LIST_ITEM_RE.test(line) || unorderedRe.test(line) || ORDERED_LIST_ITEM_RE.test(line)
}

function parseListLine(line: SourceLine, allowUnicodeBullets: boolean): MutableListItem | null {
  const taskMatch = line.text.match(TASK_LIST_ITEM_RE)
  if (taskMatch) {
    return {
      indent: measureIndent(taskMatch[1] ?? ''),
      ordered: false,
      startNumber: 1,
      lineIndex: line.lineIndex,
      text: taskMatch[4] ?? '',
      isTask: true,
      checked: (taskMatch[3] ?? ' ').toLowerCase() === 'x',
      children: []
    }
  }

  const unorderedRe = allowUnicodeBullets ? UNICODE_UNORDERED_LIST_ITEM_RE : UNORDERED_LIST_ITEM_RE
  const unorderedMatch = line.text.match(unorderedRe)
  if (unorderedMatch) {
    return {
      indent: measureIndent(unorderedMatch[1] ?? ''),
      ordered: false,
      startNumber: 1,
      lineIndex: line.lineIndex,
      text: unorderedMatch[3] ?? '',
      isTask: false,
      checked: false,
      children: []
    }
  }

  const orderedMatch = line.text.match(ORDERED_LIST_ITEM_RE)
  if (orderedMatch) {
    return {
      indent: measureIndent(orderedMatch[1] ?? ''),
      ordered: true,
      startNumber: Number.parseInt(orderedMatch[2] ?? '1', 10) || 1,
      lineIndex: line.lineIndex,
      text: orderedMatch[3] ?? '',
      isTask: false,
      checked: false,
      children: []
    }
  }

  return null
}

function measureIndent(whitespace: string): number {
  let count = 0
  for (let i = 0; i < whitespace.length; i += 1) {
    count += whitespace[i] === '\t' ? 2 : 1
  }
  return count
}

function buildListTree(
  lines: readonly SourceLine[],
  allowUnicodeBullets: boolean
): MarkdownListBlockNode[] {
  const parsed: MutableListItem[] = []
  for (const line of lines) {
    const item = parseListLine(line, allowUnicodeBullets)
    if (item) parsed.push(item)
  }
  if (parsed.length === 0) return []

  const rootBlocks: MutableListBlock[] = []
  const stack: Array<{ readonly indent: number; readonly block: MutableListBlock }> = []

  for (const item of parsed) {
    while (stack.length > 0 && item.indent < (stack[stack.length - 1]?.indent ?? 0)) {
      stack.pop()
    }

    const top = stack[stack.length - 1]
    if (!top) {
      const block = createListBlock(item)
      rootBlocks.push(block)
      stack.push({ indent: item.indent, block })
      continue
    }

    if (item.indent > top.indent) {
      const parentItem = top.block.items[top.block.items.length - 1]
      const childBlock = createListBlock(item)
      if (parentItem) {
        parentItem.children.push(childBlock)
      } else {
        rootBlocks.push(childBlock)
      }
      stack.push({ indent: item.indent, block: childBlock })
      continue
    }

    // Same indentation level
    if (top.block.ordered !== item.ordered) {
      stack.pop()
      const parentEntry = stack[stack.length - 1]
      const nextBlock = createListBlock(item)
      if (parentEntry) {
        const parentItem = parentEntry.block.items[parentEntry.block.items.length - 1]
        if (parentItem) {
          parentItem.children.push(nextBlock)
        } else {
          rootBlocks.push(nextBlock)
        }
      } else {
        rootBlocks.push(nextBlock)
      }
      stack.push({ indent: item.indent, block: nextBlock })
      continue
    }

    top.block.items.push(item)
    if (item.isTask) {
      top.block.hasTask = true
    }
  }

  return rootBlocks.map(finalizeListBlock)
}

function createListBlock(firstItem: MutableListItem): MutableListBlock {
  return {
    ordered: firstItem.ordered,
    start: firstItem.ordered ? firstItem.startNumber : 1,
    lineIndex: firstItem.lineIndex,
    hasTask: firstItem.isTask,
    items: [firstItem]
  }
}

function finalizeListBlock(block: MutableListBlock): MarkdownListBlockNode {
  return {
    type: 'list',
    ordered: block.ordered,
    start: block.start,
    hasTask: block.hasTask,
    lineIndex: block.lineIndex,
    items: block.items.map((item) => ({
      indent: item.indent,
      ordered: item.ordered,
      startNumber: item.startNumber,
      lineIndex: item.lineIndex,
      text: item.text,
      plainText: stripInlineMarkdown(item.text),
      inlines: parseInlineMarkdown(item.text),
      isTask: item.isTask,
      checked: item.checked,
      children: item.children.map(finalizeListBlock)
    }))
  }
}

function matchCodeSpan(
  input: string,
  start: number
): { readonly content: string; readonly nextIndex: number } | null {
  let tickLen = 0
  while (start + tickLen < input.length && input[start + tickLen] === '`') {
    tickLen += 1
  }
  const delimiter = '`'.repeat(tickLen)
  let searchFrom = start + tickLen

  while (searchFrom < input.length) {
    const found = input.indexOf(delimiter, searchFrom)
    if (found === -1) return null
    const beforeTick = found > 0 && input[found - 1] === '`'
    const afterTick = found + tickLen < input.length && input[found + tickLen] === '`'
    if (!beforeTick && !afterTick) {
      let content = input.slice(start + tickLen, found)
      if (
        content.length >= 2 &&
        content.startsWith(' ') &&
        content.endsWith(' ') &&
        content.trim().length > 0
      ) {
        content = content.slice(1, -1)
      }
      return { content, nextIndex: found + tickLen }
    }
    searchFrom = found + 1
  }
  return null
}

function matchBracketedTarget(
  input: string,
  openBracketIndex: number
): {
  readonly label: string
  readonly url: string
  readonly title?: string
  readonly nextIndex: number
} | null {
  let bracketDepth = 0
  let closeBracket = -1

  for (let i = openBracketIndex; i < input.length; i += 1) {
    const ch = input[i] ?? ''
    if (ch === '\\') {
      i += 1
      continue
    }
    if (ch === '`') {
      const codeSpan = matchCodeSpan(input, i)
      if (codeSpan) {
        i = codeSpan.nextIndex - 1
        continue
      }
    }
    if (ch === '[') {
      bracketDepth += 1
    } else if (ch === ']') {
      bracketDepth -= 1
      if (bracketDepth === 0) {
        closeBracket = i
        break
      }
    }
  }

  if (closeBracket === -1 || input[closeBracket + 1] !== '(') return null

  let parenDepth = 0
  let closeParen = -1
  let inQuote: string | null = null

  for (let i = closeBracket + 1; i < input.length; i += 1) {
    const ch = input[i] ?? ''
    if (ch === '\\') {
      i += 1
      continue
    }
    if (inQuote) {
      if (ch === inQuote) inQuote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch
      continue
    }
    if (ch === '(') {
      parenDepth += 1
    } else if (ch === ')') {
      parenDepth -= 1
      if (parenDepth === 0) {
        closeParen = i
        break
      }
    }
  }

  if (closeParen === -1) return null

  const label = input.slice(openBracketIndex + 1, closeBracket)
  const rawDest = input.slice(closeBracket + 2, closeParen).trim()
  const { url, title } = splitLinkDestination(rawDest)

  return {
    label,
    url,
    title,
    nextIndex: closeParen + 1
  }
}

function splitLinkDestination(raw: string): { readonly url: string; readonly title?: string } {
  if (raw.length === 0) return { url: '' }

  // Angle-bracketed destination: <url> "title"
  if (raw.startsWith('<')) {
    const closeAngle = raw.indexOf('>')
    if (closeAngle > 0) {
      const url = raw.slice(1, closeAngle).trim()
      const rest = raw.slice(closeAngle + 1).trim()
      const title = extractQuotedTitle(rest)
      return { url, title }
    }
  }

  const titleMatch = raw.match(/^(.*?)\s+(?:"([^"]*)"|'([^']*)')$/)
  if (titleMatch) {
    return {
      url: (titleMatch[1] ?? '').trim(),
      title: titleMatch[2] ?? titleMatch[3]
    }
  }

  return { url: raw }
}

function extractQuotedTitle(rest: string): string | undefined {
  if (
    (rest.startsWith('"') && rest.endsWith('"')) ||
    (rest.startsWith("'") && rest.endsWith("'"))
  ) {
    return rest.slice(1, -1)
  }
  return undefined
}

function canOpenUnderscore(input: string, index: number): boolean {
  if (index === 0) return true
  const prev = input[index - 1] ?? ''
  return !/[\p{L}\p{N}]/u.test(prev)
}

function findClosingDelimiter(
  input: string,
  fromIndex: number,
  delimiter: string,
  requireWordBoundaryAfter: boolean
): number {
  let pos = fromIndex
  while (pos < input.length) {
    const ch = input[pos] ?? ''
    if (ch === '\\') {
      pos += 2
      continue
    }
    if (ch === '`') {
      const codeSpan = matchCodeSpan(input, pos)
      if (codeSpan) {
        pos = codeSpan.nextIndex
        continue
      }
    }
    if (input.startsWith(delimiter, pos)) {
      const candidateIdx =
        delimiter === '**' && input[pos + 2] === '*' && pos > fromIndex ? pos + 1 : pos
      const content = input.slice(fromIndex, candidateIdx)
      if (content.length > 0 && !content.startsWith(' ') && !content.endsWith(' ')) {
        if (requireWordBoundaryAfter) {
          const nextChar = input[candidateIdx + delimiter.length]
          if (nextChar !== undefined && /[\p{L}\p{N}]/u.test(nextChar)) {
            pos += 1
            continue
          }
        }
        return candidateIdx
      }
    }
    pos += 1
  }
  return -1
}

function normalizeCalloutKind(raw: string): MarkdownCalloutKind {
  switch (raw) {
    case 'tip':
    case 'important':
    case 'warning':
    case 'caution':
      return raw
    default:
      return 'note'
  }
}

function toSafeHighlightTag(
  tagName: string,
  allowedTags: ReadonlySet<string>
): SafeHighlightTag | null {
  if (!allowedTags.has(tagName)) return null
  switch (tagName) {
    case 'span':
    case 'mark':
    case 'em':
    case 'strong':
    case 'b':
    case 'i':
    case 'br':
      return tagName
    default:
      return null
  }
}

function findTagEnd(html: string, start: number): number {
  let quote: string | null = null
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i] ?? ''
    if (quote) {
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      return i
    }
  }
  return -1
}

function parseSafeHighlightAttributes(
  attrString: string,
  allowStyles: boolean
): {
  readonly className?: string
  readonly dataAttrs?: Readonly<Record<string, string>>
  readonly style?: SafeHighlightStyle
} {
  let className: string | undefined
  let dataAttrs: Record<string, string> | undefined
  let style: SafeHighlightStyle | undefined
  const attrRe = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match: RegExpExecArray | null

  while ((match = attrRe.exec(attrString)) !== null) {
    const name = (match[1] ?? '').toLowerCase()
    const rawValue = match[2] ?? match[3] ?? match[4] ?? ''
    const value = decodeHtmlEntities(rawValue).trim()

    if (name === 'class') {
      if (value.length > 0 && SAFE_CLASS_RE.test(value)) {
        className = value
      }
    } else if (SAFE_DATA_ATTR_RE.test(name) && !hasControlChar(value)) {
      dataAttrs = dataAttrs ?? {}
      dataAttrs[name] = value
    } else if (allowStyles && name === 'style') {
      style = parseSafeHighlightStyle(value)
    }
  }

  return { className, dataAttrs, style }
}

function parseSafeHighlightStyle(styleText: string): SafeHighlightStyle | undefined {
  const result: SafeHighlightStyle = {}
  let hasAny = false

  for (const decl of styleText.split(';')) {
    const colon = decl.indexOf(':')
    if (colon <= 0) continue
    const prop = decl.slice(0, colon).trim().toLowerCase()
    const val = decl.slice(colon + 1).trim()
    const reactProp = ALLOWED_HIGHLIGHT_STYLE_PROPS[prop]
    if (!reactProp || val.length === 0) continue
    if (DANGEROUS_CSS_RE.test(val) || !SAFE_CSS_VALUE_RE.test(val)) continue
    result[reactProp] = val
    hasAny = true
  }

  return hasAny ? result : undefined
}

function stripWhitespaceAndControls(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i] ?? ''
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f || /\s/.test(ch)) {
      continue
    }
    out += ch
  }
  return out
}
