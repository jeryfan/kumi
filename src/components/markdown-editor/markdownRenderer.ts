// Pure zero-peer GFM Markdown parser, heading extractor, CJK-aware stats, URL sanitizer, and XSS-safe React renderer.
import {
  AlertTriangle,
  Check,
  Copy,
  Flame,
  Info,
  Lightbulb,
  MessageSquareWarning
} from 'lucide-react'
import {
  createElement,
  Fragment,
  useEffect,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type CSSProperties,
  type MouseEvent,
  type ReactNode
} from 'react'
import { cx } from '../../utils/index.js'
import {
  DEFAULT_MARKDOWN_EDITOR_LABELS,
  type MarkdownHeadingItem,
  type MarkdownRendererLabels,
  type MarkdownRenderOptions,
  type MarkdownStats
} from './types.js'

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/
const ATX_HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/
const HR_RE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const BLOCKQUOTE_RE = /^ {0,3}> ?(.*)$/
const CALLOUT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+(.*))?$/i
const TASK_LIST_ITEM_RE = /^([ \t]*)([-*+])[ \t]+\[([ xX])\](?:[ \t]+(.*)|[ \t]*)$/
const UNORDERED_LIST_ITEM_RE = /^([ \t]*)([-*+])[ \t]+(.*)$/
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
  'template'
])

const ALLOWED_HIGHLIGHT_TAGS = new Set(['span', 'mark'])

const ALLOWED_HIGHLIGHT_STYLE_PROPS: Readonly<Record<string, keyof CSSProperties>> = {
  color: 'color',
  'background-color': 'backgroundColor',
  'font-weight': 'fontWeight',
  'font-style': 'fontStyle',
  'text-decoration': 'textDecoration'
}

type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution'
type TableAlignment = 'left' | 'center' | 'right' | undefined

interface SourceLine {
  readonly text: string
  readonly lineIndex: number
}

interface FenceState {
  readonly char: string
  readonly length: number
}

interface ParsedListItem {
  readonly indent: number
  readonly ordered: boolean
  readonly startNumber: number
  readonly lineIndex: number
  readonly text: string
  readonly isTask: boolean
  readonly checked: boolean
  readonly children: ParsedListBlock[]
}

interface ParsedListBlock {
  readonly ordered: boolean
  readonly start: number
  readonly hasTask: boolean
  readonly items: ParsedListItem[]
}

interface RenderContext {
  readonly nextHeadingId: (text: string) => string
  readonly options: MarkdownRenderOptions
  readonly labels: MarkdownRendererLabels
  readonly unstyled: boolean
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
 * Blocks `javascript:`, `vbscript:`, `data:text/html`, `data:image/svg+xml`, protocol-relative `//`, and control characters.
 */
export function sanitizeMarkdownUrl(
  rawUrl: string | undefined,
  kind: 'link' | 'image' = 'link'
): string | undefined {
  if (!rawUrl || hasControlChar(rawUrl)) return undefined
  const trimmed = rawUrl.trim()
  if (trimmed.length === 0 || trimmed.includes('\\')) return undefined

  const decodedProbe = stripWhitespaceAndControls(decodeHtmlEntities(trimmed))
  if (decodedProbe.length === 0) return undefined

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

/** Renders GFM Markdown into XSS-safe React nodes with deterministic heading IDs and interactive checklists. */
export function renderMarkdownBlocks(
  markdown: string,
  options: MarkdownRenderOptions = {}
): ReactNode {
  const unstyled = Boolean(options.unstyled)
  const labels: MarkdownRendererLabels = {
    toggleTask: options.labels?.toggleTask ?? DEFAULT_MARKDOWN_EDITOR_LABELS.toggleTask,
    calloutNote: options.labels?.calloutNote ?? DEFAULT_MARKDOWN_EDITOR_LABELS.calloutNote,
    calloutTip: options.labels?.calloutTip ?? DEFAULT_MARKDOWN_EDITOR_LABELS.calloutTip,
    calloutImportant:
      options.labels?.calloutImportant ?? DEFAULT_MARKDOWN_EDITOR_LABELS.calloutImportant,
    calloutWarning: options.labels?.calloutWarning ?? DEFAULT_MARKDOWN_EDITOR_LABELS.calloutWarning,
    calloutCaution: options.labels?.calloutCaution ?? DEFAULT_MARKDOWN_EDITOR_LABELS.calloutCaution,
    emptyPreview: options.labels?.emptyPreview ?? DEFAULT_MARKDOWN_EDITOR_LABELS.emptyPreview,
    copyCode: options.labels?.copyCode ?? DEFAULT_MARKDOWN_EDITOR_LABELS.copyCode,
    copiedCode: options.labels?.copiedCode ?? DEFAULT_MARKDOWN_EDITOR_LABELS.copiedCode
  }

  if (markdown.trim().length === 0) {
    return createElement(
      'p',
      { className: cx(!unstyled && 'kumi-md-empty-preview') || undefined },
      labels.emptyPreview
    )
  }

  const sourceLines: SourceLine[] = normalizeLines(markdown).map((text, lineIndex) => ({
    text,
    lineIndex
  }))

  const ctx: RenderContext = {
    nextHeadingId: createHeadingSlugger(),
    options,
    labels,
    unstyled
  }

  return renderSourceLines(sourceLines, ctx, 'root')
}

function renderSourceLines(
  lines: readonly SourceLine[],
  ctx: RenderContext,
  keyPrefix: string
): ReactNode[] {
  const nodes: ReactNode[] = []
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
      nodes.push(
        renderCodeBlock(codeLines.join('\n'), fenceOpen.lang, `${keyPrefix}-code-${startLine}`, ctx)
      )
      continue
    }

    // 2. ATX Heading
    const heading = parseAtxHeading(current.text)
    if (heading) {
      const plainText = stripInlineMarkdown(heading.rawText)
      const slug = ctx.nextHeadingId(plainText)
      const tagName = `h${heading.level}` as const
      nodes.push(
        createElement(
          tagName,
          {
            key: `${keyPrefix}-h-${current.lineIndex}`,
            id: slug,
            'data-line': current.lineIndex + 1
          },
          parseInlineMarkdown(heading.rawText, `${keyPrefix}-hi-${current.lineIndex}`, ctx)
        )
      )
      i += 1
      continue
    }

    // 3. Horizontal rule
    if (HR_RE.test(current.text)) {
      nodes.push(createElement('hr', { key: `${keyPrefix}-hr-${current.lineIndex}` }))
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
      nodes.push(renderBlockquoteOrCallout(quotedLines, `${keyPrefix}-bq-${startLine}`, ctx))
      continue
    }

    // 5. GFM Table
    const nextLine = lines[i + 1]
    if (nextLine && isTableHeaderPair(current.text, nextLine.text)) {
      const startLine = current.lineIndex
      const headers = splitTableRow(current.text)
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
      nodes.push(renderTable(headers, alignments, bodyRows, `${keyPrefix}-tbl-${startLine}`, ctx))
      continue
    }

    // 6. Unordered / Ordered / Task Lists
    if (isListLine(current.text)) {
      const startLine = current.lineIndex
      const listLines: SourceLine[] = []
      while (i < lines.length) {
        const line = lines[i]
        if (!line) break
        if (line.text.trim().length === 0) {
          // Peek ahead: keep loose list together if next non-empty line continues list
          const peek = lines[i + 1]
          if (peek && isListLine(peek.text)) {
            i += 1
            continue
          }
          break
        }
        if (!isListLine(line.text)) break
        listLines.push(line)
        i += 1
      }
      const blocks = buildListTree(listLines)
      blocks.forEach((block, idx) => {
        nodes.push(renderListBlock(block, `${keyPrefix}-list-${startLine}-${idx}`, ctx))
      })
      continue
    }

    // 7. Paragraph
    const startLine = current.lineIndex
    const paragraphLines: string[] = [current.text]
    i += 1
    while (i < lines.length) {
      const line = lines[i]
      if (!line || line.text.trim().length === 0) break
      if (
        matchFenceOpen(line.text) ||
        parseAtxHeading(line.text) ||
        HR_RE.test(line.text) ||
        BLOCKQUOTE_RE.test(line.text) ||
        isListLine(line.text)
      ) {
        break
      }
      const upcoming = lines[i + 1]
      if (upcoming && isTableHeaderPair(line.text, upcoming.text)) {
        break
      }
      paragraphLines.push(line.text)
      i += 1
    }
    nodes.push(
      createElement(
        'p',
        { key: `${keyPrefix}-p-${startLine}` },
        parseParagraphLines(paragraphLines, `${keyPrefix}-pi-${startLine}`, ctx)
      )
    )
  }

  return nodes
}

interface CodeBlockCopyButtonProps {
  readonly code: string
  readonly copyLabel: string
  readonly copiedLabel: string
  readonly unstyled: boolean
}

function CodeBlockCopyButton({
  code,
  copyLabel,
  copiedLabel,
  unstyled
}: CodeBlockCopyButtonProps): ReactNode {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
      }
    }
  }, [])

  const finishCopied = (): void => {
    if (!mountedRef.current) return
    setCopied(true)
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
    }
    timerRef.current = setTimeout(() => {
      if (mountedRef.current) {
        setCopied(false)
      }
    }, 1800)
  }

  const handleCopy = (): void => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(code)
        .then(finishCopied)
        .catch(() => {
          // Why: Clipboard API may reject in sandboxed/headless environments without permissions; avoid unhandled rejections.
        })
      return
    }
    finishCopied()
  }

  return createElement(
    'button',
    {
      type: 'button',
      'aria-label': copied ? copiedLabel : copyLabel,
      'data-copied': copied ? 'true' : undefined,
      className: cx(!unstyled && 'kumi-md-codeblock-copy') || undefined,
      onClick: handleCopy
    },
    createElement(copied ? Check : Copy, { size: 12, 'aria-hidden': true }),
    createElement('span', null, copied ? copiedLabel : copyLabel)
  )
}

function renderCodeBlock(code: string, lang: string, key: string, ctx: RenderContext): ReactNode {
  const cleanLang = lang.trim().split(/\s+/)[0] ?? ''

  if (ctx.options.renderCodeBlock) {
    const customNode = ctx.options.renderCodeBlock({ code, language: cleanLang })
    if (customNode !== null && customNode !== undefined && customNode !== false) {
      return createElement(
        'div',
        {
          key,
          className: cx(!ctx.unstyled && 'kumi-md-custom-codeblock') || undefined,
          'data-lang': cleanLang || undefined
        },
        customNode
      )
    }
  }

  let codeContent: ReactNode = code

  if (ctx.options.highlightCode) {
    try {
      const highlightedHtml = ctx.options.highlightCode(code, cleanLang)
      if (typeof highlightedHtml === 'string' && highlightedHtml.length > 0) {
        codeContent = parseHighlightedHtmlToNodes(highlightedHtml, `${key}-hl`)
      }
    } catch {
      // Why: A host-supplied syntax highlighter error must degrade cleanly to plain escaped code text.
      codeContent = code
    }
  }

  return createElement(
    'div',
    {
      key,
      className: cx(!ctx.unstyled && 'kumi-md-codeblock') || undefined,
      'data-lang': cleanLang || undefined
    },
    createElement(
      'div',
      { className: cx(!ctx.unstyled && 'kumi-md-codeblock-header') || undefined },
      cleanLang
        ? createElement(
            'span',
            { className: cx(!ctx.unstyled && 'kumi-md-codeblock-lang') || undefined },
            cleanLang
          )
        : null,
      createElement(CodeBlockCopyButton, {
        code,
        copyLabel: ctx.labels.copyCode,
        copiedLabel: ctx.labels.copiedCode,
        unstyled: ctx.unstyled
      })
    ),
    createElement(
      'pre',
      { className: cx(!ctx.unstyled && 'kumi-md-pre') || undefined },
      createElement(
        'code',
        {
          className: cleanLang ? `language-${cleanLang}` : undefined
        },
        codeContent
      )
    )
  )
}

function renderBlockquoteOrCallout(
  quotedLines: readonly SourceLine[],
  key: string,
  ctx: RenderContext
): ReactNode {
  const firstLine = quotedLines[0]
  const calloutMatch = firstLine?.text.trim().match(CALLOUT_RE)

  if (calloutMatch) {
    const rawKind = (calloutMatch[1] ?? 'note').toLowerCase()
    const kind = normalizeCalloutKind(rawKind)
    const customTitle = calloutMatch[2]?.trim()
    const title =
      customTitle && customTitle.length > 0 ? customTitle : getCalloutLabel(kind, ctx.labels)
    const bodyLines = quotedLines.slice(1)

    return createElement(
      'div',
      {
        key,
        role: 'note',
        'data-callout': kind,
        className: cx(!ctx.unstyled && 'kumi-md-callout') || undefined
      },
      createElement(
        'div',
        { className: cx(!ctx.unstyled && 'kumi-md-callout-title') || undefined },
        getCalloutIcon(kind),
        createElement('span', null, title)
      ),
      bodyLines.length > 0
        ? createElement(
            'div',
            { className: cx(!ctx.unstyled && 'kumi-md-callout-body') || undefined },
            renderSourceLines(bodyLines, ctx, `${key}-body`)
          )
        : null
    )
  }

  return createElement('blockquote', { key }, renderSourceLines(quotedLines, ctx, `${key}-inner`))
}

function renderTable(
  headers: readonly string[],
  alignments: readonly TableAlignment[],
  rows: readonly (readonly string[])[],
  key: string,
  ctx: RenderContext
): ReactNode {
  const colCount = Math.max(headers.length, alignments.length)
  const headerCells: ReactNode[] = []
  for (let c = 0; c < colCount; c += 1) {
    const align = alignments[c]
    headerCells.push(
      createElement(
        'th',
        {
          key: `${key}-th-${c}`,
          style: align ? { textAlign: align } : undefined
        },
        parseInlineMarkdown(headers[c] ?? '', `${key}-thi-${c}`, ctx)
      )
    )
  }

  const bodyRowNodes = rows.map((row, rIdx) => {
    const cells: ReactNode[] = []
    for (let c = 0; c < colCount; c += 1) {
      const align = alignments[c]
      cells.push(
        createElement(
          'td',
          {
            key: `${key}-td-${rIdx}-${c}`,
            style: align ? { textAlign: align } : undefined
          },
          parseInlineMarkdown(row[c] ?? '', `${key}-tdi-${rIdx}-${c}`, ctx)
        )
      )
    }
    return createElement('tr', { key: `${key}-tr-${rIdx}` }, cells)
  })

  return createElement(
    'div',
    {
      key,
      className: cx(!ctx.unstyled && 'kumi-md-table-wrap') || undefined
    },
    createElement(
      'table',
      null,
      createElement('thead', null, createElement('tr', null, headerCells)),
      bodyRowNodes.length > 0 ? createElement('tbody', null, bodyRowNodes) : null
    )
  )
}

function renderListBlock(block: ParsedListBlock, key: string, ctx: RenderContext): ReactNode {
  const tag = block.ordered ? 'ol' : 'ul'
  const props: Record<string, unknown> = {
    key,
    start: block.ordered && block.start !== 1 ? block.start : undefined,
    'data-task-list': block.hasTask ? '' : undefined,
    className: cx(!ctx.unstyled && block.hasTask && 'kumi-md-task-list') || undefined
  }

  const items = block.items.map((item, idx) => {
    const itemKey = `${key}-li-${item.lineIndex}-${idx}`
    const nested = item.children.map((child, childIdx) =>
      renderListBlock(child, `${itemKey}-sub-${childIdx}`, ctx)
    )

    if (item.isTask) {
      const interactive = !ctx.options.readOnly && Boolean(ctx.options.onToggleTask)
      const plainTaskText = stripInlineMarkdown(item.text)
      return createElement(
        'li',
        {
          key: itemKey,
          'data-task-item': '',
          'data-checked': item.checked ? 'true' : 'false',
          className: cx(!ctx.unstyled && 'kumi-md-task-item') || undefined
        },
        createElement(
          'div',
          { className: cx(!ctx.unstyled && 'kumi-md-task-row') || undefined },
          createElement(
            'button',
            {
              type: 'button',
              role: 'checkbox',
              'aria-checked': item.checked,
              'aria-label': ctx.labels.toggleTask(plainTaskText, item.checked),
              disabled: !interactive,
              'data-checked': item.checked ? 'true' : 'false',
              className: cx(!ctx.unstyled && 'kumi-md-task-checkbox') || undefined,
              onClick: () => {
                if (interactive) {
                  ctx.options.onToggleTask?.(item.lineIndex, !item.checked)
                }
              }
            },
            item.checked
              ? createElement(Check, { size: 11, strokeWidth: 2.75, 'aria-hidden': true })
              : null
          ),
          createElement(
            'span',
            { className: cx(!ctx.unstyled && 'kumi-md-task-label') || undefined },
            parseInlineMarkdown(item.text, `${itemKey}-txt`, ctx)
          )
        ),
        nested.length > 0 ? nested : null
      )
    }

    return createElement(
      'li',
      { key: itemKey },
      parseInlineMarkdown(item.text, `${itemKey}-txt`, ctx),
      nested.length > 0 ? nested : null
    )
  })

  return createElement(tag, props, items)
}

function parseParagraphLines(
  paragraphLines: readonly string[],
  keyPrefix: string,
  ctx: RenderContext
): ReactNode[] {
  const result: ReactNode[] = []
  for (let i = 0; i < paragraphLines.length; i += 1) {
    const raw = paragraphLines[i] ?? ''
    const hasTrailingSpacesBreak = / {2,}$/.test(raw)
    const hasBackslashBreak = raw.endsWith('\\') && !raw.endsWith('\\\\')
    const cleaned = hasTrailingSpacesBreak
      ? raw.replace(/ {2,}$/, '')
      : hasBackslashBreak
        ? raw.slice(0, -1)
        : raw

    result.push(
      createElement(
        Fragment,
        { key: `${keyPrefix}-ln-${i}` },
        parseInlineMarkdown(cleaned, `${keyPrefix}-l-${i}`, ctx)
      )
    )

    if (i < paragraphLines.length - 1) {
      if (hasTrailingSpacesBreak || hasBackslashBreak) {
        result.push(createElement('br', { key: `${keyPrefix}-br-${i}` }))
      } else {
        result.push(' ')
      }
    }
  }
  return result
}

function parseInlineMarkdown(
  input: string,
  keyPrefix: string,
  ctx: RenderContext,
  depth = 0
): ReactNode[] {
  if (depth > 8) return [input]

  const nodes: ReactNode[] = []
  let textBuffer = ''
  let i = 0
  let tokenCounter = 0

  const flushText = (): void => {
    if (textBuffer.length > 0) {
      nodes.push(textBuffer)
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
        tokenCounter += 1
        nodes.push(
          createElement('code', { key: `${keyPrefix}-c-${tokenCounter}` }, codeSpan.content)
        )
        i = codeSpan.nextIndex
        continue
      }
    }

    // 3. Image: ![alt](url "title")
    if (ch === '!' && input[i + 1] === '[') {
      const imgMatch = matchBracketedTarget(input, i + 1)
      if (imgMatch) {
        flushText()
        tokenCounter += 1
        const safeSrc = sanitizeMarkdownUrl(imgMatch.url, 'image')
        if (safeSrc) {
          nodes.push(
            createElement('img', {
              key: `${keyPrefix}-img-${tokenCounter}`,
              src: safeSrc,
              alt: imgMatch.label,
              title: imgMatch.title,
              loading: 'lazy'
            })
          )
        } else {
          nodes.push(
            createElement(
              'span',
              {
                key: `${keyPrefix}-img-blocked-${tokenCounter}`,
                className: cx(!ctx.unstyled && 'kumi-md-blocked-media') || undefined
              },
              imgMatch.label
            )
          )
        }
        i = imgMatch.nextIndex
        continue
      }
    }

    // 4. Link: [label](url "title")
    if (ch === '[') {
      const linkMatch = matchBracketedTarget(input, i)
      if (linkMatch) {
        flushText()
        tokenCounter += 1
        const labelNodes = parseInlineMarkdown(
          linkMatch.label,
          `${keyPrefix}-lk-${tokenCounter}`,
          ctx,
          depth + 1
        )
        const safeHref = sanitizeMarkdownUrl(linkMatch.url, 'link')
        if (safeHref) {
          const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://')
          const anchorProps: AnchorHTMLAttributes<HTMLAnchorElement> & { readonly key: string } = {
            key: `${keyPrefix}-a-${tokenCounter}`,
            href: safeHref,
            title: linkMatch.title,
            target: isExternal ? '_blank' : undefined,
            rel: isExternal ? 'noopener noreferrer' : undefined,
            onClick: ctx.options.onLinkClick
              ? (event: MouseEvent<HTMLAnchorElement>) => ctx.options.onLinkClick?.(safeHref, event)
              : undefined
          }
          nodes.push(createElement('a', anchorProps, labelNodes))
        } else {
          nodes.push(
            createElement(
              'span',
              {
                key: `${keyPrefix}-a-blocked-${tokenCounter}`,
                className: cx(!ctx.unstyled && 'kumi-md-blocked-link') || undefined
              },
              labelNodes
            )
          )
        }
        i = linkMatch.nextIndex
        continue
      }
    }

    // 5. Autolink: <https://...> / <mailto:...>
    if (ch === '<') {
      const closeAngle = input.indexOf('>', i + 1)
      if (closeAngle > i + 1) {
        const candidate = input.slice(i + 1, closeAngle)
        if (!/\s/.test(candidate)) {
          const safeHref = sanitizeMarkdownUrl(candidate, 'link')
          if (
            safeHref &&
            (safeHref.startsWith('http://') ||
              safeHref.startsWith('https://') ||
              safeHref.startsWith('mailto:'))
          ) {
            flushText()
            tokenCounter += 1
            const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://')
            const anchorProps: AnchorHTMLAttributes<HTMLAnchorElement> & { readonly key: string } =
              {
                key: `${keyPrefix}-auto-${tokenCounter}`,
                href: safeHref,
                target: isExternal ? '_blank' : undefined,
                rel: isExternal ? 'noopener noreferrer' : undefined,
                onClick: ctx.options.onLinkClick
                  ? (event: MouseEvent<HTMLAnchorElement>) =>
                      ctx.options.onLinkClick?.(safeHref, event)
                  : undefined
              }
            nodes.push(
              createElement(
                'a',
                anchorProps,
                candidate.startsWith('mailto:') ? candidate.slice(7) : candidate
              )
            )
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
        tokenCounter += 1
        nodes.push(
          createElement(
            'strong',
            { key: `${keyPrefix}-bi-${tokenCounter}` },
            createElement(
              'em',
              null,
              parseInlineMarkdown(
                input.slice(i + 3, closeIdx),
                `${keyPrefix}-bi-i-${tokenCounter}`,
                ctx,
                depth + 1
              )
            )
          )
        )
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
        tokenCounter += 1
        nodes.push(
          createElement(
            'strong',
            { key: `${keyPrefix}-b-${tokenCounter}` },
            parseInlineMarkdown(
              input.slice(i + 2, closeIdx),
              `${keyPrefix}-b-i-${tokenCounter}`,
              ctx,
              depth + 1
            )
          )
        )
        i = closeIdx + 2
        continue
      }
    }

    // 8. Strikethrough: ~~text~~
    if (input.startsWith('~~', i) && i + 2 < input.length) {
      const closeIdx = findClosingDelimiter(input, i + 2, '~~', false)
      if (closeIdx > i + 2) {
        flushText()
        tokenCounter += 1
        nodes.push(
          createElement(
            'del',
            { key: `${keyPrefix}-s-${tokenCounter}` },
            parseInlineMarkdown(
              input.slice(i + 2, closeIdx),
              `${keyPrefix}-s-i-${tokenCounter}`,
              ctx,
              depth + 1
            )
          )
        )
        i = closeIdx + 2
        continue
      }
    }

    // 9. Italic: *text* or _text_
    if ((ch === '*' || (ch === '_' && canOpenUnderscore(input, i))) && i + 1 < input.length) {
      const closeIdx = findClosingDelimiter(input, i + 1, ch, ch === '_')
      if (closeIdx > i + 1) {
        flushText()
        tokenCounter += 1
        nodes.push(
          createElement(
            'em',
            { key: `${keyPrefix}-e-${tokenCounter}` },
            parseInlineMarkdown(
              input.slice(i + 1, closeIdx),
              `${keyPrefix}-e-i-${tokenCounter}`,
              ctx,
              depth + 1
            )
          )
        )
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

/**
 * Safely parses syntax-highlighted HTML strings into React nodes without `dangerouslySetInnerHTML`.
 * Only allows `<span>` and `<mark>` with validated `class`, `data-*`, and safe color/font inline styles.
 */
function parseHighlightedHtmlToNodes(html: string, keyPrefix: string): ReactNode[] {
  interface Frame {
    readonly tag: string | null
    readonly props: Record<string, unknown>
    readonly children: ReactNode[]
  }

  const root: Frame = { tag: null, props: {}, children: [] }
  const stack: Frame[] = [root]
  let dropDepth = 0
  let droppedTagName = ''
  let nodeSeq = 0
  let cursor = 0

  while (cursor < html.length) {
    const lt = html.indexOf('<', cursor)
    if (lt === -1) {
      if (dropDepth === 0) {
        const tail = decodeHtmlEntities(html.slice(cursor))
        if (tail.length > 0) {
          stack[stack.length - 1]?.children.push(tail)
        }
      }
      break
    }

    if (lt > cursor && dropDepth === 0) {
      const text = decodeHtmlEntities(html.slice(cursor, lt))
      if (text.length > 0) {
        stack[stack.length - 1]?.children.push(text)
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
        stack[stack.length - 1]?.children.push(decodeHtmlEntities(html.slice(lt)))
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

    if (!ALLOWED_HIGHLIGHT_TAGS.has(tagName)) {
      continue
    }

    if (isClosing) {
      // Pop matching frame if present
      for (let s = stack.length - 1; s >= 1; s -= 1) {
        if (stack[s]?.tag === tagName) {
          while (stack.length - 1 >= s) {
            const finished = stack.pop()
            if (finished && finished.tag) {
              nodeSeq += 1
              const element = createElement(
                finished.tag,
                { ...finished.props, key: `${keyPrefix}-n-${nodeSeq}` },
                finished.children
              )
              stack[stack.length - 1]?.children.push(element)
            }
          }
          break
        }
      }
      continue
    }

    const safeProps = parseSafeHighlightAttributes(attrSlice)
    if (isSelfClosing) {
      nodeSeq += 1
      stack[stack.length - 1]?.children.push(
        createElement(tagName, { ...safeProps, key: `${keyPrefix}-n-${nodeSeq}` })
      )
    } else {
      stack.push({ tag: tagName, props: safeProps, children: [] })
    }
  }

  // Close any unclosed frames gracefully
  while (stack.length > 1) {
    const finished = stack.pop()
    if (finished && finished.tag) {
      nodeSeq += 1
      const element = createElement(
        finished.tag,
        { ...finished.props, key: `${keyPrefix}-n-${nodeSeq}` },
        finished.children
      )
      stack[stack.length - 1]?.children.push(element)
    }
  }

  return root.children
}

function parseSafeHighlightAttributes(attrString: string): Record<string, unknown> {
  const props: Record<string, unknown> = {}
  const attrRe = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match: RegExpExecArray | null

  while ((match = attrRe.exec(attrString)) !== null) {
    const name = (match[1] ?? '').toLowerCase()
    const rawValue = match[2] ?? match[3] ?? match[4] ?? ''
    const value = decodeHtmlEntities(rawValue).trim()

    if (name === 'class') {
      if (SAFE_CLASS_RE.test(value)) {
        props.className = value
      }
    } else if (SAFE_DATA_ATTR_RE.test(name) && !hasControlChar(value)) {
      props[name] = value
    } else if (name === 'style') {
      const safeStyle = parseSafeHighlightStyle(value)
      if (safeStyle) {
        props.style = safeStyle
      }
    }
  }

  return props
}

function parseSafeHighlightStyle(styleText: string): CSSProperties | undefined {
  const result: Record<string, string> = {}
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

  if (!hasAny) return undefined
  // Why: Keys are strictly whitelisted against ALLOWED_HIGHLIGHT_STYLE_PROPS (subset of keyof CSSProperties).
  return result as CSSProperties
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

function createHeadingSlugger(): (text: string) => string {
  const counts = new Map<string, number>()
  return (text: string): string => {
    const base = slugifyHeading(text)
    const seen = counts.get(base) ?? 0
    counts.set(base, seen + 1)
    return seen === 0 ? base : `${base}-${seen}`
  }
}

function slugifyHeading(text: string): string {
  const slug = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return slug.length > 0 ? slug : 'section'
}

function normalizeLines(markdown: string): string[] {
  return markdown.replace(/\r\n?/g, '\n').split('\n')
}

function matchFenceOpen(
  line: string
): { readonly fence: FenceState; readonly lang: string } | null {
  const match = line.match(FENCE_OPEN_RE)
  if (!match) return null
  const marker = match[1] ?? ''
  const info = (match[2] ?? '').trim()
  const char = marker[0] ?? '`'
  // CommonMark: backtick fence info strings cannot contain backtick characters.
  if (char === '`' && info.includes('`')) return null
  return {
    fence: { char, length: marker.length },
    lang: info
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

function stripInlineMarkdown(text: string): string {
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

function parseTableAlignments(delimiterLine: string): TableAlignment[] {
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

function isListLine(line: string): boolean {
  return (
    TASK_LIST_ITEM_RE.test(line) ||
    UNORDERED_LIST_ITEM_RE.test(line) ||
    ORDERED_LIST_ITEM_RE.test(line)
  )
}

function parseListLine(line: SourceLine): ParsedListItem | null {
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

  const unorderedMatch = line.text.match(UNORDERED_LIST_ITEM_RE)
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

function buildListTree(lines: readonly SourceLine[]): ParsedListBlock[] {
  const parsed: ParsedListItem[] = []
  for (const line of lines) {
    const item = parseListLine(line)
    if (item) parsed.push(item)
  }
  if (parsed.length === 0) return []

  const rootBlocks: ParsedListBlock[] = []
  const stack: Array<{ readonly indent: number; readonly block: ParsedListBlock }> = []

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
    if (item.isTask && !top.block.hasTask) {
      const updated: ParsedListBlock = { ...top.block, hasTask: true }
      replaceBlockReference(rootBlocks, stack, top.block, updated)
    }
  }

  return rootBlocks
}

function createListBlock(firstItem: ParsedListItem): ParsedListBlock {
  return {
    ordered: firstItem.ordered,
    start: firstItem.ordered ? firstItem.startNumber : 1,
    hasTask: firstItem.isTask,
    items: [firstItem]
  }
}

function replaceBlockReference(
  rootBlocks: ParsedListBlock[],
  stack: Array<{ readonly indent: number; readonly block: ParsedListBlock }>,
  previous: ParsedListBlock,
  next: ParsedListBlock
): void {
  const rootIdx = rootBlocks.indexOf(previous)
  if (rootIdx >= 0) {
    rootBlocks[rootIdx] = next
  }
  for (let s = 0; s < stack.length; s += 1) {
    const entry = stack[s]
    if (entry?.block === previous) {
      stack[s] = { indent: entry.indent, block: next }
    }
    if (entry) {
      for (const item of entry.block.items) {
        const childIdx = item.children.indexOf(previous)
        if (childIdx >= 0) {
          item.children[childIdx] = next
        }
      }
    }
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
  let search = fromIndex
  while (search < input.length) {
    const idx = input.indexOf(delimiter, search)
    if (idx === -1) return -1
    if (idx > 0 && input[idx - 1] === '\\') {
      search = idx + 1
      continue
    }
    const content = input.slice(fromIndex, idx)
    if (content.length === 0 || content.startsWith(' ') || content.endsWith(' ')) {
      search = idx + 1
      continue
    }
    if (requireWordBoundaryAfter) {
      const nextChar = input[idx + delimiter.length]
      if (nextChar !== undefined && /[\p{L}\p{N}]/u.test(nextChar)) {
        search = idx + 1
        continue
      }
    }
    return idx
  }
  return -1
}

function normalizeCalloutKind(raw: string): CalloutKind {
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

function getCalloutLabel(kind: CalloutKind, labels: MarkdownRendererLabels): string {
  switch (kind) {
    case 'tip':
      return labels.calloutTip
    case 'important':
      return labels.calloutImportant
    case 'warning':
      return labels.calloutWarning
    case 'caution':
      return labels.calloutCaution
    case 'note':
      return labels.calloutNote
  }
}

function getCalloutIcon(kind: CalloutKind): ReactNode {
  switch (kind) {
    case 'tip':
      return createElement(Lightbulb, { size: 14, 'aria-hidden': true })
    case 'important':
      return createElement(MessageSquareWarning, { size: 14, 'aria-hidden': true })
    case 'warning':
      return createElement(AlertTriangle, { size: 14, 'aria-hidden': true })
    case 'caution':
      return createElement(Flame, { size: 14, 'aria-hidden': true })
    case 'note':
      return createElement(Info, { size: 14, 'aria-hidden': true })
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

function decodeHtmlEntities(input: string): string {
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
