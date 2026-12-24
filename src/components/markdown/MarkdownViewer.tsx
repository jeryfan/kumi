// Markdown viewer with GFM tables/task lists/footnotes, heading outline rail, math/code-highlight/custom-block callbacks, and strict sanitization.
import { Code, Eye } from 'lucide-react'
import { Marked, type Token, type Tokens, type TokensList } from 'marked'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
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
  type FileViewerLabels,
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

export interface MarkdownViewerLabels {
  readonly showSource: string
  readonly showRendered: string
}

export const DEFAULT_MARKDOWN_VIEWER_LABELS: MarkdownViewerLabels = {
  showSource: 'Show source',
  showRendered: 'Show rendered'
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
  /** Optional label overrides for Markdown-specific toolbar actions. */
  readonly labels?: Partial<MarkdownViewerLabels>
}

export interface MarkdownViewerProps
  extends Omit<StandaloneViewerProps, 'labels'>, Omit<MarkdownViewerOptions, 'labels'> {
  readonly labels?: Partial<FileViewerLabels & MarkdownViewerLabels>
}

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
}

const FOOTNOTE_DEF_RE = /^\[\^([a-zA-Z0-9_-]+)\]:\s*(.+)$/
const FOOTNOTE_REF_RE = /\[\^([a-zA-Z0-9_-]+)\]/g

const MarkdownStandaloneOptionsContext = createContext<MarkdownViewerOptions | null>(null)

function MarkdownStandaloneDocument({
  context
}: {
  readonly context: ViewerRenderContext
}): ReactNode {
  const options = useContext(MarkdownStandaloneOptionsContext)
  return <MarkdownDocument context={context} options={options ?? undefined} />
}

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
  labels,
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

  const markdownLabels = useMemo<Partial<MarkdownViewerLabels> | undefined>(
    () =>
      labels?.showSource !== undefined || labels?.showRendered !== undefined
        ? {
            showSource: labels.showSource,
            showRendered: labels.showRendered
          }
        : undefined,
    [labels?.showRendered, labels?.showSource]
  )

  const options = useMemo<MarkdownViewerOptions>(
    () => ({
      highlightCode,
      renderMath,
      renderCodeBlock,
      showOutline,
      defaultViewMode,
      labels: markdownLabels
    }),
    [defaultViewMode, highlightCode, markdownLabels, renderCodeBlock, renderMath, showOutline]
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
      render: (ctx) => <MarkdownStandaloneDocument context={ctx} />
    }
    return createViewerRegistry().use(plugin)
  }, [showOutline])

  return (
    <MarkdownStandaloneOptionsContext.Provider value={options}>
      <FileViewer {...viewerProps} labels={labels} resource={resource} registry={registry} />
    </MarkdownStandaloneOptionsContext.Provider>
  )
}

/**
 * Internal Markdown document body rendered inside FileViewer (used by both MarkdownViewer and markdownViewerPlugin).
 */
export function MarkdownDocument({ context, options }: MarkdownDocumentProps): ReactNode {
  const { resolvedSource, findQuery, findCaseSensitive, unstyled } = context
  const showOutline = options?.showOutline ?? false
  const showSourceLabel = options?.labels?.showSource ?? DEFAULT_MARKDOWN_VIEWER_LABELS.showSource
  const showRenderedLabel =
    options?.labels?.showRendered ?? DEFAULT_MARKDOWN_VIEWER_LABELS.showRendered

  const [viewMode, setViewMode] = useState<'rendered' | 'source'>(
    options?.defaultViewMode ?? 'rendered'
  )
  const [activeHeadingState, setActiveHeadingState] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly id: string | null
  }>({ source: resolvedSource, id: null })
  const [matchCount, setMatchCount] = useState(0)
  const [activeMatchIdx, setActiveMatchIdx] = useState(0)

  const [loaded, setLoaded] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly text: string
    readonly error?: Error
  } | null>(() =>
    resolvedSource.kind === 'text' ? { source: resolvedSource, text: resolvedSource.text } : null
  )

  const articleRef = useRef<HTMLDivElement | null>(null)
  const sourceRef = useRef<HTMLDivElement | null>(null)
  const pendingHeadingIdRef = useRef<string | null>(null)

  useEffect(() => {
    pendingHeadingIdRef.current = null
    setActiveHeadingState({ source: resolvedSource, id: null })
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
  const activeHeadingId =
    activeHeadingState.source === resolvedSource ? activeHeadingState.id : null

  useViewerStatus(loadError ? 'error' : isCurrent ? 'ready' : 'loading', loadError)

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'markdown-toggle-source',
        label: viewMode === 'source' ? showRenderedLabel : showSourceLabel,
        icon: viewMode === 'source' ? <Eye size={15} /> : <Code size={15} />,
        active: viewMode === 'source',
        onSelect: () => {
          setViewMode((prev) => (prev === 'rendered' ? 'source' : 'rendered'))
        }
      }
    ],
    [showRenderedLabel, showSourceLabel, viewMode]
  )
  useViewerToolbarActions(toolbarActions)

  const parsed = useMemo<ParsedMarkdownOutput>(
    () =>
      compileMarkdownDocument(markdownText, {
        highlightCode: options?.highlightCode,
        renderMath: options?.renderMath,
        renderCodeBlock: options?.renderCodeBlock,
        unstyled
      }),
    [markdownText, options?.highlightCode, options?.renderCodeBlock, options?.renderMath, unstyled]
  )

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

  const handleSelectOutline = useCallback(
    (item: ViewerOutlineItem) => {
      setActiveHeadingState({ source: resolvedSource, id: item.id })
      const root = articleRef.current
      if (viewMode === 'rendered' && root) {
        pendingHeadingIdRef.current = null
        scrollToHeadingElement(root, item.id)
        return
      }
      pendingHeadingIdRef.current = item.id
      setViewMode('rendered')
    },
    [resolvedSource, viewMode]
  )

  // Flush deferred outline jump once switching from Source mode mounts the rendered article DOM.
  useEffect(() => {
    if (viewMode !== 'rendered') return
    const pendingId = pendingHeadingIdRef.current
    if (!pendingId) return
    const root = articleRef.current
    if (!root) return
    pendingHeadingIdRef.current = null
    scrollToHeadingElement(root, pendingId)
  }, [parsed, viewMode])

  // Apply TreeWalker highlights ONLY inside dangerouslySetInnerHTML subtrees and derive matchCount from actual DOM marks.
  useEffect(() => {
    if (!isCurrent || loadError || findQuery.length === 0) {
      setMatchCount(0)
      setActiveMatchIdx(0)
      return
    }
    const container = viewMode === 'source' ? sourceRef.current : articleRef.current
    if (!container) {
      setMatchCount(0)
      setActiveMatchIdx(0)
      return
    }
    const createdMarks: HTMLElement[] = []
    if (viewMode === 'rendered') {
      const rawRoots = container.querySelectorAll<HTMLElement>('[data-kumi-raw-html]')
      for (const rawRoot of rawRoots) {
        createdMarks.push(...highlightTextNodes(rawRoot, findQuery, findCaseSensitive, unstyled))
      }
    }
    const totalMarks = container.querySelectorAll<HTMLElement>('mark[data-kumi-find]').length
    setMatchCount(totalMarks)
    setActiveMatchIdx(0)
    return () => {
      clearHighlightMarks(createdMarks)
    }
  }, [findCaseSensitive, findQuery, isCurrent, loadError, markdownText, parsed, unstyled, viewMode])

  useEffect(() => {
    if (!isCurrent || loadError || findQuery.length === 0) return
    const container = viewMode === 'source' ? sourceRef.current : articleRef.current
    if (!container) return
    const marks = container.querySelectorAll<HTMLElement>('mark[data-kumi-find]')
    marks.forEach((mark, idx) => {
      if (idx === clampedMatchIdx) {
        mark.setAttribute('data-active', '')
        if (typeof mark.scrollIntoView === 'function') {
          mark.scrollIntoView({ block: 'nearest' })
        }
      } else {
        mark.removeAttribute('data-active')
      }
    })
  }, [
    clampedMatchIdx,
    findCaseSensitive,
    findQuery,
    isCurrent,
    loadError,
    markdownText,
    matchCount,
    parsed,
    unstyled,
    viewMode
  ])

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
          ref={sourceRef}
          data-slot="markdown-source"
          className={cx(!unstyled && 'kumi-markdown-source') || undefined}
        >
          <pre className={cx(!unstyled && 'kumi-markdown-source-pre') || undefined}>
            <code>
              {renderDeclarativeFindText(markdownText, findQuery, findCaseSensitive, unstyled)}
            </code>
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
                <div
                  key={segment.key}
                  data-kumi-raw-html=""
                  dangerouslySetInnerHTML={{ __html: segment.html }}
                />
              )
            )}
          </article>
        </div>
      )}
    </>
  )
}

function scrollToHeadingElement(root: HTMLElement, headingId: string): void {
  const headings = root.querySelectorAll('[id]')
  for (const el of headings) {
    if (el.id === headingId) {
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
      break
    }
  }
}

function compileMarkdownDocument(
  rawMarkdown: string,
  options: {
    readonly highlightCode?: (code: string, lang: string) => string
    readonly renderMath?: (expression: string, displayMode: boolean) => string
    readonly renderCodeBlock?: (ctx: MarkdownCodeBlockContext) => ReactNode
    readonly unstyled: boolean
  }
): ParsedMarkdownOutput {
  if (rawMarkdown.length === 0) {
    return { segments: [], outline: [] }
  }

  const { unstyled } = options
  const { body, footnotes } = extractFootnotes(rawMarkdown)
  const slugCounts = new Map<string, number>()
  const footnoteRefCounts = new Map<string, number>()
  const flatHeadings: Array<{
    readonly id: string
    readonly label: string
    readonly level: number
  }> = []

  const instance = new Marked({ gfm: true, breaks: false })

  if (options.renderMath) {
    const mathRenderer = options.renderMath
    const blockClassAttr = unstyled ? '' : ' class="kumi-markdown-math-block"'
    const inlineClassAttr = unstyled ? '' : ' class="kumi-markdown-math-inline"'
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
            return `<div${blockClassAttr}>${sanitizeMarkdownHtml(mathRenderer(expr, true))}</div>`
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
            return `<span${inlineClassAttr}>${sanitizeMarkdownHtml(mathRenderer(expr, false))}</span>`
          }
        }
      ]
    })
  }

  const preClassAttr = unstyled ? '' : ' class="kumi-markdown-pre"'
  instance.use({
    renderer: {
      heading({ tokens, depth }: Tokens.Heading) {
        const innerHtml = this.parser.parseInline(tokens)
        const plainLabel = decodeHeadingEntities(stripHtmlTags(innerHtml)).trim()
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
          return `<pre${preClassAttr}><code${langClass}>${highlighted}</code></pre>\n`
        }
        return `<pre${preClassAttr}><code${langClass}>${escapeText(text)}</code></pre>\n`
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
    const withFootnotes = replaceFootnoteRefs(rendered, footnotes, footnoteRefCounts, unstyled)
    const safeHtml = sanitizeMarkdownHtml(withFootnotes)
    if (safeHtml.length > 0) {
      segments.push({
        kind: 'html',
        key: `md-html-${segmentIndex}`,
        html: safeHtml
      })
    }
    buffer = []
  }

  for (let i = 0; i < tokensList.length; i += 1) {
    const token = tokensList[i]
    if (!token) continue
    if (token.type === 'code' && options.renderCodeBlock) {
      const codeToken = token as Tokens.Code // Why: Narrowed by token.type === 'code' discriminator from marked lexer.
      const lang = (codeToken.lang ?? '').trim().split(/\s+/)[0] ?? ''
      const customNode = options.renderCodeBlock({
        code: codeToken.text,
        lang
      })
      if (customNode !== null && customNode !== undefined) {
        flushBuffer(i)
        segments.push({
          kind: 'custom',
          key: `md-custom-${i}`,
          node: customNode
        })
        continue
      }
    }
    buffer.push(token)
  }
  flushBuffer(tokensList.length)

  if (footnotes.size > 0) {
    const fnHtml = renderFootnotesSection(instance, footnotes, unstyled)
    const safeFnHtml = sanitizeMarkdownHtml(fnHtml)
    if (safeFnHtml.length > 0) {
      segments.push({ kind: 'html', key: 'md-footnotes', html: safeFnHtml })
    }
  }

  const outline = buildOutlineTree(flatHeadings)

  return { segments, outline }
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
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0

  for (const line of lines) {
    if (fenceChar === null) {
      const openMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
      if (openMatch && openMatch[1]) {
        const marker = openMatch[1]
        const ch = marker[0] === '~' ? '~' : '`'
        const info = line.slice(openMatch[0].length)
        if (ch !== '`' || !info.includes('`')) {
          fenceChar = ch
          fenceLen = marker.length
          keptLines.push(line)
          continue
        }
      }
    } else {
      const closeMatch = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line)
      if (
        closeMatch &&
        closeMatch[1] &&
        closeMatch[1][0] === fenceChar &&
        closeMatch[1].length >= fenceLen
      ) {
        fenceChar = null
        fenceLen = 0
      }
      keptLines.push(line)
      continue
    }

    const match = FOOTNOTE_DEF_RE.exec(line)
    if (match && match[1] && match[2]) {
      footnotes.set(match[1], match[2].trim())
      continue
    }
    keptLines.push(line)
  }

  return { body: keptLines.join('\n'), footnotes }
}

function replaceFootnoteRefs(
  html: string,
  footnotes: ReadonlyMap<string, string>,
  refCounts: Map<string, number>,
  unstyled: boolean
): string {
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
      out.push(codeDepth === 0 ? replaceFootnotesInText(text, order, refCounts, unstyled) : text)
      break
    }
    if (lt > pos) {
      const text = html.slice(pos, lt)
      out.push(codeDepth === 0 ? replaceFootnotesInText(text, order, refCounts, unstyled) : text)
    }

    const gt = html.indexOf('>', lt + 1)
    if (gt === -1) {
      const rest = html.slice(lt)
      out.push(codeDepth === 0 ? replaceFootnotesInText(rest, order, refCounts, unstyled) : rest)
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

function replaceFootnotesInText(
  text: string,
  order: readonly string[],
  refCounts: Map<string, number>,
  unstyled: boolean
): string {
  if (!text.includes('[^')) {
    return text
  }
  const supClassAttr = unstyled ? '' : ' class="kumi-markdown-fn-ref"'
  FOOTNOTE_REF_RE.lastIndex = 0
  return text.replace(FOOTNOTE_REF_RE, (full, id: string) => {
    const idx = order.indexOf(id)
    if (idx === -1) return full
    const num = idx + 1
    const safeId = escapeAttr(id)
    const count = refCounts.get(id) ?? 0
    refCounts.set(id, count + 1)
    const refId = count === 0 ? `kumi-fnref-${safeId}` : `kumi-fnref-${safeId}-${count + 1}`
    return `<sup${supClassAttr}><a href="#kumi-fn-${safeId}" id="${refId}" data-footnote-ref="${safeId}">[${num}]</a></sup>`
  })
}

function renderFootnotesSection(
  instance: Marked,
  footnotes: ReadonlyMap<string, string>,
  unstyled: boolean
): string {
  const items: string[] = []
  for (const [id, content] of footnotes.entries()) {
    const safeId = escapeAttr(id)
    const inlineParsed = instance.parseInline(content, { async: false })
    items.push(
      `<li id="kumi-fn-${safeId}">${inlineParsed} <a href="#kumi-fnref-${safeId}" data-footnote-backref="${safeId}" aria-label="Back to reference">↩</a></li>`
    )
  }
  const sectionClassAttr = unstyled ? '' : ' class="kumi-markdown-footnotes"'
  return `<section${sectionClassAttr} aria-label="Footnotes"><hr><ol>${items.join('')}</ol></section>`
}

function buildOutlineTree(
  headings: ReadonlyArray<{
    readonly id: string
    readonly label: string
    readonly level: number
  }>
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
      .trim()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'section'
  const count = counts.get(base) ?? 0
  counts.set(base, count + 1)
  return count === 0 ? base : `${base}-${count}`
}

function stripHtmlTags(html: string): string {
  return html.replace(/<[^>]*>/g, '')
}

const HEADING_NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
  copy: '\u00A9',
  reg: '\u00AE',
  trade: '\u2122',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201C',
  rdquo: '\u201D'
}

const HEADING_ENTITY_RE = /&(?:#x([0-9a-f]+);|#([0-9]+);|([a-z][a-z0-9]+);)/gi

function decodeHeadingEntities(text: string): string {
  if (!text.includes('&')) return text
  HEADING_ENTITY_RE.lastIndex = 0
  return text.replace(
    HEADING_ENTITY_RE,
    (full, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
      if (hex !== undefined) {
        const cp = Number.parseInt(hex, 16)
        return isValidUnicodeCodePoint(cp) ? String.fromCodePoint(cp) : full
      }
      if (dec !== undefined) {
        const cp = Number.parseInt(dec, 10)
        return isValidUnicodeCodePoint(cp) ? String.fromCodePoint(cp) : full
      }
      if (named !== undefined) {
        return HEADING_NAMED_ENTITIES[named.toLowerCase()] ?? full
      }
      return full
    }
  )
}

function isValidUnicodeCodePoint(cp: number): boolean {
  return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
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

function renderDeclarativeFindText(
  text: string,
  query: string,
  caseSensitive: boolean,
  unstyled: boolean
): ReactNode {
  if (query.length === 0 || text.length === 0) {
    return text
  }
  const haystack = caseSensitive ? text : text.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  if (!haystack.includes(needle)) {
    return text
  }
  const nodes: ReactNode[] = []
  let pos = 0
  let hit = 0
  while (pos <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, pos)
    if (idx === -1) break
    if (idx > pos) {
      nodes.push(text.slice(pos, idx))
    }
    nodes.push(
      <mark
        key={`f-${hit}-${idx}`}
        data-kumi-find=""
        className={cx(!unstyled && 'kumi-find-mark') || undefined}
      >
        {text.slice(idx, idx + needle.length)}
      </mark>
    )
    hit += 1
    pos = idx + needle.length
  }
  if (pos < text.length) {
    nodes.push(text.slice(pos))
  }
  return nodes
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

function highlightTextNodes(
  container: HTMLElement,
  query: string,
  caseSensitive: boolean,
  unstyled: boolean
): HTMLElement[] {
  if (query.length === 0 || typeof document.createTreeWalker !== 'function') {
    return []
  }
  const needle = caseSensitive ? query : query.toLowerCase()
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (!parent) return NodeFilter.FILTER_REJECT
      const tag = parent.tagName
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'MARK') {
        return NodeFilter.FILTER_REJECT
      }
      return NodeFilter.FILTER_ACCEPT
    }
  })

  const textNodes: Text[] = []
  let current = walker.nextNode()
  while (current) {
    if (current instanceof Text && current.data.length > 0) {
      textNodes.push(current)
    }
    current = walker.nextNode()
  }

  const createdMarks: HTMLElement[] = []
  for (const node of textNodes) {
    const text = node.data
    const haystack = caseSensitive ? text : text.toLowerCase()
    if (!haystack.includes(needle)) continue
    const fragment = document.createDocumentFragment()
    let pos = 0
    while (pos <= haystack.length - needle.length) {
      const idx = haystack.indexOf(needle, pos)
      if (idx === -1) break
      if (idx > pos) {
        fragment.appendChild(document.createTextNode(text.slice(pos, idx)))
      }
      const mark = document.createElement('mark')
      mark.setAttribute('data-kumi-find', '')
      if (!unstyled) {
        mark.className = 'kumi-find-mark'
      }
      mark.textContent = text.slice(idx, idx + needle.length)
      fragment.appendChild(mark)
      createdMarks.push(mark)
      pos = idx + needle.length
    }
    if (pos < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(pos)))
    }
    node.parentNode?.replaceChild(fragment, node)
  }
  return createdMarks
}

function clearHighlightMarks(marks: readonly HTMLElement[]): void {
  const parents = new Set<Node>()
  for (const mark of marks) {
    const parent = mark.parentNode
    if (!parent) continue
    parents.add(parent)
    parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark)
  }
  for (const parent of parents) {
    parent.normalize()
  }
}
