// Markdown viewer with GFM tables/task lists/footnotes, heading outline rail, math/code-highlight/custom-block callbacks, and strict sanitization.
import { Code, Eye } from 'lucide-react'
import { Marked, type Token, type Tokens, type TokensList } from 'marked'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import {
  createViewerRegistry,
  FileViewer,
  isAbortError,
  readSourceAsText,
  sanitizeMarkdownHtml,
  useViewerFindMatch,
  useViewerStatus,
  useViewerToolbarActions,
  ViewerOutlineRail,
  ViewerRailPortal,
  type StandaloneViewerProps,
  type ViewerOutlineItem,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource,
  type ViewerToolbarAction
} from '../viewer/index.js'

export interface MarkdownCodeBlockContext {
  readonly code: string
  readonly lang: string
}

export interface MarkdownViewerOptions {
  /** Optional syntax highlighter returning HTML for fenced code blocks (always sanitized before mount). */
  readonly highlightCode?: (code: string, lang: string) => string
  /** Optional math renderer for inline `$...$` and display `$$...$$` expressions (always sanitized before mount). */
  readonly renderMath?: (expression: string, displayMode: boolean) => string
  /** Optional React renderer for custom fenced code blocks (e.g. delegating `mermaid` blocks to MermaidViewer). */
  readonly renderCodeBlock?: (ctx: MarkdownCodeBlockContext) => ReactNode
  /** Whether to show the heading outline rail when headings exist (defaults to false). */
  readonly showOutline?: boolean
  /** Default display mode: rendered Markdown or raw source (defaults to 'rendered'). */
  readonly defaultViewMode?: 'rendered' | 'source'
}

export interface MarkdownViewerProps extends StandaloneViewerProps, MarkdownViewerOptions {}

export interface MarkdownDocumentProps {
  readonly context: ViewerRenderContext
  readonly options?: MarkdownViewerOptions
}

type RenderedSegment =
  | { readonly kind: 'html'; readonly key: string; readonly html: string }
  | { readonly kind: 'custom'; readonly key: string; readonly node: ReactNode }

interface ParsedMarkdownOutput {
  readonly segments: readonly RenderedSegment[]
  readonly outline: readonly ViewerOutlineItem[]
  readonly plainText: string
}

const FOOTNOTE_DEF_RE = /^\[\^([a-zA-Z0-9_-]+)\]:\s*(.+)$/
const FOOTNOTE_REF_RE = /\[\^([a-zA-Z0-9_-]+)\]/g

/**
 * Standalone Markdown viewer component sharing the full FileViewer chrome, two-stage loading, find bar, and outline rail.
 */
export function MarkdownViewer({
  source,
  name = 'document.md',
  size,
  highlightCode,
  renderMath,
  renderCodeBlock,
  showOutline = false,
  defaultViewMode = 'rendered',
  ...viewerProps
}: MarkdownViewerProps): ReactNode {
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'text/markdown',
      extension: 'md',
      size,
      source
    }),
    [name, size, source]
  )

  const options = useMemo<MarkdownViewerOptions>(
    () => ({
      highlightCode,
      renderMath,
      renderCodeBlock,
      showOutline,
      defaultViewMode
    }),
    [defaultViewMode, highlightCode, renderCodeBlock, renderMath, showOutline]
  )

  const registry = useMemo(() => {
    const plugin: ViewerPlugin = {
      id: 'kumi:markdown-standalone',
      priority: 20,
      capabilities: {
        find: true,
        outline: showOutline,
        sourceToggle: true
      },
      canHandle: () => true,
      render: (ctx) => <MarkdownDocument context={ctx} options={options} />
    }
    return createViewerRegistry().use(plugin)
  }, [options, showOutline])

  return <FileViewer {...viewerProps} resource={resource} registry={registry} />
}

/**
 * Internal Markdown document body rendered inside FileViewer (used by both MarkdownViewer and markdownViewerPlugin).
 */
export function MarkdownDocument({ context, options }: MarkdownDocumentProps): ReactNode {
  const { resolvedSource, findQuery, findCaseSensitive, unstyled } = context
  const showOutline = options?.showOutline ?? false

  const [viewMode, setViewMode] = useState<'rendered' | 'source'>(
    options?.defaultViewMode ?? 'rendered'
  )
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null)
  const [activeMatchIdx, setActiveMatchIdx] = useState(0)

  const [loaded, setLoaded] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly text: string
    readonly error?: Error
  } | null>(() =>
    resolvedSource.kind === 'text' ? { source: resolvedSource, text: resolvedSource.text } : null
  )

  const articleRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (resolvedSource.kind === 'text') {
      setLoaded({ source: resolvedSource, text: resolvedSource.text })
      return
    }
    const controller = new AbortController()
    readSourceAsText(resolvedSource, { signal: controller.signal }).then(
      (text) => {
        if (!controller.signal.aborted) {
          setLoaded({ source: resolvedSource, text })
        }
      },
      (err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return
        const error = err instanceof Error ? err : new Error(String(err))
        setLoaded({ source: resolvedSource, text: '', error })
      }
    )
    return () => {
      controller.abort()
    }
  }, [resolvedSource])

  const isCurrent = loaded !== null && loaded.source === resolvedSource
  const loadError = isCurrent ? loaded.error : undefined
  const markdownText = isCurrent ? loaded.text : ''

  useViewerStatus(loadError ? 'error' : isCurrent ? 'ready' : 'loading', loadError)

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'markdown-toggle-source',
        label: viewMode === 'source' ? 'Show rendered Markdown' : 'Show Markdown source',
        icon: viewMode === 'source' ? <Eye size={15} /> : <Code size={15} />,
        active: viewMode === 'source',
        onSelect: () => {
          setViewMode((prev) => (prev === 'rendered' ? 'source' : 'rendered'))
        }
      }
    ],
    [viewMode]
  )
  useViewerToolbarActions(toolbarActions)

  const parsed = useMemo<ParsedMarkdownOutput>(
    () =>
      compileMarkdownDocument(markdownText, {
        highlightCode: options?.highlightCode,
        renderMath: options?.renderMath,
        renderCodeBlock: options?.renderCodeBlock
      }),
    [markdownText, options?.highlightCode, options?.renderCodeBlock, options?.renderMath]
  )

  const searchTarget = viewMode === 'source' ? markdownText : parsed.plainText
  const matchCount = useMemo(
    () => countSubstringMatches(searchTarget, findQuery, findCaseSensitive),
    [findCaseSensitive, findQuery, searchTarget]
  )

  useEffect(() => {
    setActiveMatchIdx(0)
  }, [findQuery, findCaseSensitive, searchTarget])

  const clampedMatchIdx =
    matchCount > 0 ? ((activeMatchIdx % matchCount) + matchCount) % matchCount : 0

  const handleNextMatch = useCallback(() => {
    if (matchCount === 0) return
    setActiveMatchIdx((prev) => (prev + 1) % matchCount)
  }, [matchCount])

  const handlePreviousMatch = useCallback(() => {
    if (matchCount === 0) return
    setActiveMatchIdx((prev) => (prev - 1 + matchCount) % matchCount)
  }, [matchCount])

  useViewerFindMatch(
    findQuery.length > 0
      ? {
          currentIndex: matchCount > 0 ? clampedMatchIdx + 1 : 0,
          totalMatches: matchCount,
          onNext: handleNextMatch,
          onPrevious: handlePreviousMatch
        }
      : null
  )

  const handleSelectOutline = useCallback((item: ViewerOutlineItem) => {
    setActiveHeadingId(item.id)
    setViewMode('rendered')
    const root = articleRef.current
    if (!root) return
    const headings = root.querySelectorAll('[id]')
    for (const el of headings) {
      if (el.id === item.id) {
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
        break
      }
    }
  }, [])

  const flatOutlineIds = useMemo(() => collectFlatOutlineIds(parsed.outline), [parsed.outline])
  const activeOutlineIndex = useMemo(() => {
    if (!activeHeadingId) return 1
    const idx = flatOutlineIds.indexOf(activeHeadingId)
    return idx >= 0 ? idx + 1 : 1
  }, [activeHeadingId, flatOutlineIds])

  if (!isCurrent || loadError) {
    return null
  }

  return (
    <>
      <ViewerRailPortal
        active={showOutline && parsed.outline.length > 0}
        totalItems={flatOutlineIds.length}
        activeItem={activeOutlineIndex}
        title="Outline"
        countLabel={flatOutlineIds.length > 0 ? String(flatOutlineIds.length) : undefined}
      >
        <ViewerOutlineRail
          items={parsed.outline}
          activeId={activeHeadingId}
          onSelect={handleSelectOutline}
          hideHeader
          unstyled={unstyled}
        />
      </ViewerRailPortal>

      {viewMode === 'source' ? (
        <div
          data-slot="markdown-source"
          className={cx(!unstyled && 'kumi-markdown-source') || undefined}
        >
          <pre className={cx(!unstyled && 'kumi-markdown-source-pre') || undefined}>
            <code>{markdownText}</code>
          </pre>
        </div>
      ) : (
        <div
          ref={articleRef}
          data-slot="markdown-viewer"
          className={cx(!unstyled && 'kumi-markdown-viewer') || undefined}
        >
          <article className={cx(!unstyled && 'kumi-markdown-prose') || undefined}>
            {parsed.segments.map((segment) =>
              segment.kind === 'custom' ? (
                <div
                  key={segment.key}
                  data-slot="markdown-custom-block"
                  className={cx(!unstyled && 'kumi-markdown-custom-block') || undefined}
                >
                  {segment.node}
                </div>
              ) : (
                <div key={segment.key} dangerouslySetInnerHTML={{ __html: segment.html }} />
              )
            )}
          </article>
        </div>
      )}
    </>
  )
}

function compileMarkdownDocument(
  rawMarkdown: string,
  options: {
    readonly highlightCode?: (code: string, lang: string) => string
    readonly renderMath?: (expression: string, displayMode: boolean) => string
    readonly renderCodeBlock?: (ctx: MarkdownCodeBlockContext) => ReactNode
  }
): ParsedMarkdownOutput {
  if (rawMarkdown.length === 0) {
    return { segments: [], outline: [], plainText: '' }
  }

  const { body, footnotes } = extractFootnotes(rawMarkdown)
  const slugCounts = new Map<string, number>()
  const flatHeadings: Array<{
    readonly id: string
    readonly label: string
    readonly level: number
  }> = []

  const instance = new Marked({ gfm: true, breaks: false })

  if (options.renderMath) {
    const mathRenderer = options.renderMath
    instance.use({
      extensions: [
        {
          name: 'kumiBlockMath',
          level: 'block',
          start(src) {
            return src.indexOf('$$')
          },
          tokenizer(src) {
            const match = /^\$\$([\s\S]+?)\$\$(?:\n+|$)/.exec(src)
            if (!match || !match[1]) return undefined
            return {
              type: 'kumiBlockMath',
              raw: match[0],
              text: match[1].trim()
            }
          },
          renderer(token) {
            const expr = typeof token.text === 'string' ? token.text : ''
            return `<div class="kumi-markdown-math-block">${sanitizeMarkdownHtml(
              mathRenderer(expr, true)
            )}</div>`
          }
        },
        {
          name: 'kumiInlineMath',
          level: 'inline',
          start(src) {
            return src.indexOf('$')
          },
          tokenizer(src) {
            const match = /^\$(?!\$)([^\n$]+?)\$(?!\$)/.exec(src)
            if (!match || !match[1]) return undefined
            return {
              type: 'kumiInlineMath',
              raw: match[0],
              text: match[1].trim()
            }
          },
          renderer(token) {
            const expr = typeof token.text === 'string' ? token.text : ''
            return `<span class="kumi-markdown-math-inline">${sanitizeMarkdownHtml(
              mathRenderer(expr, false)
            )}</span>`
          }
        }
      ]
    })
  }

  instance.use({
    renderer: {
      heading({ tokens, depth }: Tokens.Heading) {
        const innerHtml = this.parser.parseInline(tokens)
        const plainLabel = stripHtmlTags(innerHtml).trim()
        const id = createUniqueSlug(plainLabel, slugCounts)
        flatHeadings.push({
          id,
          label: plainLabel || `Section ${flatHeadings.length + 1}`,
          level: depth
        })
        return `<h${depth} id="${escapeAttr(id)}">${innerHtml}</h${depth}>\n`
      },
      code({ text, lang }: Tokens.Code) {
        const cleanLang = (lang ?? '').trim().split(/\s+/)[0] ?? ''
        const langClass = cleanLang
          ? ` class="language-${escapeAttr(cleanLang.replace(/[^a-zA-Z0-9_-]/g, ''))}"`
          : ''
        if (options.highlightCode) {
          const highlighted = sanitizeMarkdownHtml(options.highlightCode(text, cleanLang))
          return `<pre class="kumi-markdown-pre"><code${langClass}>${highlighted}</code></pre>\n`
        }
        return `<pre class="kumi-markdown-pre"><code${langClass}>${escapeText(text)}</code></pre>\n`
      }
    }
  })

  const tokensList = instance.lexer(body)
  const segments: RenderedSegment[] = []
  let buffer: Token[] = []

  const flushBuffer = (segmentIndex: number) => {
    if (buffer.length === 0) return
    const slice = attachLinks(buffer, tokensList.links)
    const rendered = instance.parser(slice)
    const withFootnotes = replaceFootnoteRefs(rendered, footnotes)
    const safeHtml = sanitizeMarkdownHtml(withFootnotes)
    if (safeHtml.length > 0) {
      segments.push({ kind: 'html', key: `md-html-${segmentIndex}`, html: safeHtml })
    }
    buffer = []
  }

  for (let i = 0; i < tokensList.length; i += 1) {
    const token = tokensList[i]
    if (!token) continue
    if (token.type === 'code' && options.renderCodeBlock) {
      const codeToken = token as Tokens.Code // Why: Narrowed by token.type === 'code' discriminator from marked lexer.
      const lang = (codeToken.lang ?? '').trim().split(/\s+/)[0] ?? ''
      const customNode = options.renderCodeBlock({ code: codeToken.text, lang })
      if (customNode !== null && customNode !== undefined) {
        flushBuffer(i)
        segments.push({ kind: 'custom', key: `md-custom-${i}`, node: customNode })
        continue
      }
    }
    buffer.push(token)
  }
  flushBuffer(tokensList.length)

  if (footnotes.size > 0) {
    const fnHtml = renderFootnotesSection(instance, footnotes)
    const safeFnHtml = sanitizeMarkdownHtml(fnHtml)
    if (safeFnHtml.length > 0) {
      segments.push({ kind: 'html', key: 'md-footnotes', html: safeFnHtml })
    }
  }

  const outline = buildOutlineTree(flatHeadings)
  const plainText = segments
    .map((seg) => (seg.kind === 'html' ? stripHtmlTags(seg.html) : ''))
    .join('\n')

  return { segments, outline, plainText }
}

function attachLinks(tokens: Token[], links: TokensList['links']): TokensList {
  return Object.assign([...tokens], { links })
}

function extractFootnotes(markdown: string): {
  readonly body: string
  readonly footnotes: ReadonlyMap<string, string>
} {
  const lines = markdown.split('\n')
  const footnotes = new Map<string, string>()
  const keptLines: string[] = []
  let inFence = false

  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence
      keptLines.push(line)
      continue
    }
    if (!inFence) {
      const match = FOOTNOTE_DEF_RE.exec(line)
      if (match && match[1] && match[2]) {
        footnotes.set(match[1], match[2].trim())
        continue
      }
    }
    keptLines.push(line)
  }

  return { body: keptLines.join('\n'), footnotes }
}

function replaceFootnoteRefs(html: string, footnotes: ReadonlyMap<string, string>): string {
  if (footnotes.size === 0 || !html.includes('[^')) {
    return html
  }
  const order = Array.from(footnotes.keys())
  const out: string[] = []
  let codeDepth = 0
  let pos = 0

  while (pos < html.length) {
    const lt = html.indexOf('<', pos)
    if (lt === -1) {
      const text = html.slice(pos)
      out.push(codeDepth === 0 ? replaceFootnotesInText(text, order) : text)
      break
    }
    if (lt > pos) {
      const text = html.slice(pos, lt)
      out.push(codeDepth === 0 ? replaceFootnotesInText(text, order) : text)
    }

    const gt = html.indexOf('>', lt + 1)
    if (gt === -1) {
      const rest = html.slice(lt)
      out.push(codeDepth === 0 ? replaceFootnotesInText(rest, order) : rest)
      break
    }

    const tag = html.slice(lt, gt + 1)
    const match = /^<(\/?)(pre|code)(?=[\s/>])/i.exec(tag)
    if (match && match[2]) {
      const isClosing = match[1] === '/'
      const isSelfClosing = tag.endsWith('/>')
      if (isClosing) {
        codeDepth = Math.max(0, codeDepth - 1)
      } else if (!isSelfClosing) {
        codeDepth += 1
      }
    }

    out.push(tag)
    pos = gt + 1
  }

  return out.join('')
}

function replaceFootnotesInText(text: string, order: readonly string[]): string {
  if (!text.includes('[^')) {
    return text
  }
  FOOTNOTE_REF_RE.lastIndex = 0
  return text.replace(FOOTNOTE_REF_RE, (full, id: string) => {
    const idx = order.indexOf(id)
    if (idx === -1) return full
    const num = idx + 1
    const safeId = escapeAttr(id)
    return `<sup class="kumi-markdown-fn-ref"><a href="#kumi-fn-${safeId}" id="kumi-fnref-${safeId}" data-footnote-ref="${safeId}">[${num}]</a></sup>`
  })
}

function renderFootnotesSection(instance: Marked, footnotes: ReadonlyMap<string, string>): string {
  const items: string[] = []
  for (const [id, content] of footnotes.entries()) {
    const safeId = escapeAttr(id)
    const inlineParsed = instance.parseInline(content, { async: false })
    items.push(
      `<li id="kumi-fn-${safeId}">${inlineParsed} <a href="#kumi-fnref-${safeId}" data-footnote-backref="${safeId}" aria-label="Back to reference">↩</a></li>`
    )
  }
  return `<section class="kumi-markdown-footnotes" aria-label="Footnotes"><hr><ol>${items.join('')}</ol></section>`
}

function buildOutlineTree(
  headings: ReadonlyArray<{ readonly id: string; readonly label: string; readonly level: number }>
): readonly ViewerOutlineItem[] {
  interface MutableOutlineNode {
    readonly id: string
    readonly label: string
    readonly level: number
    readonly children: MutableOutlineNode[]
  }

  const roots: MutableOutlineNode[] = []
  const stack: MutableOutlineNode[] = []

  for (const heading of headings) {
    const node: MutableOutlineNode = {
      id: heading.id,
      label: heading.label,
      level: heading.level,
      children: []
    }
    while (stack.length > 0 && (stack[stack.length - 1]?.level ?? 0) >= heading.level) {
      stack.pop()
    }
    const parent = stack[stack.length - 1]
    if (parent) {
      parent.children.push(node)
    } else {
      roots.push(node)
    }
    stack.push(node)
  }

  return roots
}

function createUniqueSlug(text: string, counts: Map<string, number>): string {
  const base =
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'section'
  const count = counts.get(base) ?? 0
  counts.set(base, count + 1)
  return count === 0 ? base : `${base}-${count}`
}

function stripHtmlTags(html: string): string {
  return html.replace(/<[^>]*>/g, '')
}

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function countSubstringMatches(text: string, query: string, caseSensitive: boolean): number {
  if (query.length === 0 || text.length === 0) return 0
  const haystack = caseSensitive ? text : text.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  let count = 0
  let pos = 0
  while (pos <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, pos)
    if (idx === -1) break
    count += 1
    pos = idx + needle.length
  }
  return count
}

function collectFlatOutlineIds(items: readonly ViewerOutlineItem[]): readonly string[] {
  const ids: string[] = []
  const visit = (nodes: readonly ViewerOutlineItem[]) => {
    for (const node of nodes) {
      ids.push(node.id)
      if (node.children && node.children.length > 0) {
        visit(node.children)
      }
    }
  }
  visit(items)
  return ids
}
