// Markdown viewer with GFM tables/task lists/footnotes, heading outline rail, math/code-highlight/custom-block callbacks, and strict sanitization.
import { Check, Code, Copy, Eye } from 'lucide-react'
import { Marked, type Token, type Tokens, type TokensList } from 'marked'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode
} from 'react'
import { copyTextToClipboard, prefersReducedMotion } from '../../adapters/index.js'
import { cx, sanitizeDomId } from '../../utils/index.js'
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
  type ViewerSource,
  type ViewerToolbarAction
} from '../viewer/index.js'

export type MarkdownViewMode = 'rendered' | 'source'

export interface MarkdownCodeBlockContext {
  readonly code: string
  readonly lang: string
}

export interface MarkdownViewerLabels {
  readonly showSource: string
  readonly showRendered: string
  readonly outline: string
  readonly copyCode: string
  readonly copiedCode: string
  readonly copyFailed: string
  readonly footnotes: string
  readonly backToReference: string
  readonly section: (index: number) => string
}

export const DEFAULT_MARKDOWN_VIEWER_LABELS: MarkdownViewerLabels = {
  showSource: 'Show source',
  showRendered: 'Show rendered',
  outline: 'Outline',
  copyCode: 'Copy code',
  copiedCode: 'Copied',
  copyFailed: 'Copy failed',
  footnotes: 'Footnotes',
  backToReference: 'Back to reference',
  section: (index) => `Section ${index}`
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
  /** Controlled display mode: rendered Markdown or raw source. */
  readonly viewMode?: MarkdownViewMode
  /** Default display mode when uncontrolled: rendered Markdown or raw source (defaults to 'rendered'). */
  readonly defaultViewMode?: MarkdownViewMode
  /** Callback invoked whenever the viewer toggles or switches display mode. */
  readonly onViewModeChange?: (mode: MarkdownViewMode) => void
  /** Optional label overrides for Markdown-specific controls and assistive landmarks. */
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
  | {
      readonly kind: 'code'
      readonly key: string
      readonly code: string
      readonly lang: string
      readonly highlightedHtml: string | null
    }
  | { readonly kind: 'custom'; readonly key: string; readonly node: ReactNode }

interface ParsedMarkdownOutput {
  readonly segments: readonly RenderedSegment[]
  readonly outline: readonly ViewerOutlineItem[]
}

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
  viewMode,
  defaultViewMode = 'rendered',
  onViewModeChange,
  labels,
  ...viewerProps
}: MarkdownViewerProps): ReactNode {
  const textSourceValue = source.kind === 'text' ? source.text : null
  const nonTextSource = source.kind === 'text' ? undefined : source
  const stableSource = useMemo<ViewerSource>(
    () =>
      nonTextSource !== undefined ? nonTextSource : { kind: 'text', text: textSourceValue ?? '' },
    [nonTextSource, textSourceValue]
  )

  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'text/markdown',
      extension: 'md',
      size,
      source: stableSource
    }),
    [name, size, stableSource]
  )

  const markdownLabels = useMemo<Partial<MarkdownViewerLabels> | undefined>(() => {
    if (!labels) return undefined
    const extracted: Partial<MarkdownViewerLabels> = {
      ...(labels.showSource !== undefined ? { showSource: labels.showSource } : {}),
      ...(labels.showRendered !== undefined ? { showRendered: labels.showRendered } : {}),
      ...(labels.outline !== undefined ? { outline: labels.outline } : {}),
      ...(labels.copyCode !== undefined ? { copyCode: labels.copyCode } : {}),
      ...(labels.copiedCode !== undefined ? { copiedCode: labels.copiedCode } : {}),
      ...(labels.copyFailed !== undefined ? { copyFailed: labels.copyFailed } : {}),
      ...(labels.footnotes !== undefined ? { footnotes: labels.footnotes } : {}),
      ...(labels.backToReference !== undefined ? { backToReference: labels.backToReference } : {}),
      ...(labels.section !== undefined ? { section: labels.section } : {})
    }
    return Object.keys(extracted).length > 0 ? extracted : undefined
  }, [
    labels?.backToReference,
    labels?.copiedCode,
    labels?.copyCode,
    labels?.copyFailed,
    labels?.footnotes,
    labels?.outline,
    labels?.section,
    labels?.showRendered,
    labels?.showSource
  ])

  const options = useMemo<MarkdownViewerOptions>(
    () => ({
      highlightCode,
      renderMath,
      renderCodeBlock,
      showOutline,
      viewMode,
      defaultViewMode,
      onViewModeChange,
      labels: markdownLabels
    }),
    [
      defaultViewMode,
      highlightCode,
      markdownLabels,
      onViewModeChange,
      renderCodeBlock,
      renderMath,
      showOutline,
      viewMode
    ]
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
  const rawInstanceId = useId()
  const scopeId = useMemo(() => sanitizeDomId('kumi-md', rawInstanceId), [rawInstanceId])
  const showOutline = options?.showOutline ?? false
  const resolvedLabels = useMemo<MarkdownViewerLabels>(
    () => mergeMarkdownViewerLabels(options?.labels),
    [options?.labels]
  )

  const controlledViewMode = options?.viewMode
  const onViewModeChange = options?.onViewModeChange
  const [uncontrolledViewMode, setUncontrolledViewMode] = useState<MarkdownViewMode>(
    options?.defaultViewMode ?? 'rendered'
  )
  const isControlledViewMode = controlledViewMode !== undefined
  const viewMode: MarkdownViewMode = isControlledViewMode
    ? controlledViewMode
    : uncontrolledViewMode

  const setViewMode = useCallback(
    (next: MarkdownViewMode) => {
      if (next === viewMode) return
      if (!isControlledViewMode) {
        setUncontrolledViewMode(next)
      }
      onViewModeChange?.(next)
    },
    [isControlledViewMode, onViewModeChange, viewMode]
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
        label: viewMode === 'source' ? resolvedLabels.showRendered : resolvedLabels.showSource,
        icon: viewMode === 'source' ? <Eye size={15} /> : <Code size={15} />,
        active: viewMode === 'source',
        onSelect: () => {
          setViewMode(viewMode === 'rendered' ? 'source' : 'rendered')
        }
      }
    ],
    [resolvedLabels.showRendered, resolvedLabels.showSource, setViewMode, viewMode]
  )
  useViewerToolbarActions(toolbarActions)

  const parsed = useMemo<ParsedMarkdownOutput>(
    () =>
      compileMarkdownDocument(markdownText, {
        scopeId,
        highlightCode: options?.highlightCode,
        renderMath: options?.renderMath,
        renderCodeBlock: options?.renderCodeBlock,
        footnotesLabel: resolvedLabels.footnotes,
        backToReferenceLabel: resolvedLabels.backToReference,
        sectionLabel: resolvedLabels.section,
        unstyled
      }),
    [
      markdownText,
      options?.highlightCode,
      options?.renderCodeBlock,
      options?.renderMath,
      resolvedLabels.backToReference,
      resolvedLabels.footnotes,
      resolvedLabels.section,
      scopeId,
      unstyled
    ]
  )

  const flatOutlineIds = useMemo(() => collectFlatOutlineIds(parsed.outline), [parsed.outline])
  const flatOutlineIdSet = useMemo(() => new Set(flatOutlineIds), [flatOutlineIds])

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
    [resolvedSource, setViewMode, viewMode]
  )

  const handleArticleClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const anchor = target.closest('a[href^="#"]')
      if (!anchor) return
      const href = anchor.getAttribute('href')
      if (!href || href.length <= 1) return
      const root = articleRef.current
      if (!root) return
      const rawTargetId = decodeAnchorFragment(href.slice(1))
      const matchedEl = findScopedTargetElement(root, rawTargetId, scopeId)
      if (!matchedEl) return
      event.preventDefault()
      scrollElementIntoView(matchedEl)
      if (flatOutlineIdSet.has(matchedEl.id)) {
        setActiveHeadingState({ source: resolvedSource, id: matchedEl.id })
      }
    },
    [flatOutlineIdSet, resolvedSource, scopeId]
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

  // Track active scoped heading while the user scrolls through the rendered document.
  useEffect(() => {
    if (!showOutline || viewMode !== 'rendered' || flatOutlineIds.length === 0) return
    const root = articleRef.current
    if (!root) return

    const handleScroll = () => {
      if (root.clientHeight <= 0) return
      const rootRect = root.getBoundingClientRect()
      const threshold = rootRect.top + 32
      let nextActiveId: string | null = null
      const elements = root.querySelectorAll<HTMLElement>('[id]')
      for (const el of elements) {
        if (!flatOutlineIdSet.has(el.id)) continue
        const rect = el.getBoundingClientRect()
        if (rect.top <= threshold) {
          nextActiveId = el.id
        } else {
          break
        }
      }
      if (nextActiveId !== null) {
        setActiveHeadingState((prev) =>
          prev.source === resolvedSource && prev.id === nextActiveId
            ? prev
            : { source: resolvedSource, id: nextActiveId }
        )
      }
    }

    root.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      root.removeEventListener('scroll', handleScroll)
    }
  }, [flatOutlineIdSet, flatOutlineIds.length, resolvedSource, showOutline, viewMode])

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
        title={resolvedLabels.outline}
        countLabel={flatOutlineIds.length > 0 ? String(flatOutlineIds.length) : undefined}
      >
        <ViewerOutlineRail
          items={parsed.outline}
          activeId={activeHeadingId}
          onSelect={handleSelectOutline}
          title={resolvedLabels.outline}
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
          <article
            className={cx(!unstyled && 'kumi-markdown-prose') || undefined}
            onClick={handleArticleClick}
          >
            {parsed.segments.map((segment) => {
              if (segment.kind === 'custom') {
                return (
                  <div
                    key={segment.key}
                    data-slot="markdown-custom-block"
                    className={cx(!unstyled && 'kumi-markdown-custom-block') || undefined}
                  >
                    {segment.node}
                  </div>
                )
              }
              if (segment.kind === 'code') {
                const sanitizedLang = segment.lang.replace(/[^a-zA-Z0-9_-]/g, '')
                const langClassName = sanitizedLang ? `language-${sanitizedLang}` : undefined
                return (
                  <div
                    key={segment.key}
                    data-slot="markdown-code-block"
                    data-lang={segment.lang || undefined}
                    className={cx(!unstyled && 'kumi-markdown-codeblock') || undefined}
                  >
                    <div className={cx(!unstyled && 'kumi-markdown-codeblock-header') || undefined}>
                      {segment.lang ? (
                        <span
                          className={cx(!unstyled && 'kumi-markdown-codeblock-lang') || undefined}
                        >
                          {segment.lang}
                        </span>
                      ) : null}
                      <CodeBlockCopyButton
                        code={segment.code}
                        copyLabel={resolvedLabels.copyCode}
                        copiedLabel={resolvedLabels.copiedCode}
                        copyFailedLabel={resolvedLabels.copyFailed}
                        unstyled={unstyled}
                      />
                    </div>
                    <pre className={cx(!unstyled && 'kumi-markdown-pre') || undefined}>
                      {segment.highlightedHtml !== null ? (
                        <code
                          data-kumi-raw-html=""
                          className={langClassName}
                          dangerouslySetInnerHTML={{ __html: segment.highlightedHtml }}
                        />
                      ) : (
                        <code className={langClassName}>
                          {renderDeclarativeFindText(
                            segment.code,
                            findQuery,
                            findCaseSensitive,
                            unstyled
                          )}
                        </code>
                      )}
                    </pre>
                  </div>
                )
              }
              return (
                <div
                  key={segment.key}
                  data-kumi-raw-html=""
                  dangerouslySetInnerHTML={{ __html: segment.html }}
                />
              )
            })}
          </article>
        </div>
      )}
    </>
  )
}

interface CodeBlockCopyButtonProps {
  readonly code: string
  readonly copyLabel: string
  readonly copiedLabel: string
  readonly copyFailedLabel: string
  readonly unstyled: boolean
}

type CopyFeedbackState = 'idle' | 'copied' | 'failed'

function CodeBlockCopyButton({
  code,
  copyLabel,
  copiedLabel,
  copyFailedLabel,
  unstyled
}: CodeBlockCopyButtonProps): ReactNode {
  const [copyState, setCopyState] = useState<CopyFeedbackState>('idle')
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

  useEffect(() => {
    setCopyState('idle')
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [code])

  const handleCopy = useCallback(() => {
    void copyTextToClipboard(code).then((copied) => {
      if (!mountedRef.current) return
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
      }
      setCopyState(copied ? 'copied' : 'failed')
      timerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          setCopyState('idle')
        }
      }, 1800)
    })
  }, [code])

  const label =
    copyState === 'copied' ? copiedLabel : copyState === 'failed' ? copyFailedLabel : copyLabel

  return (
    <button
      type="button"
      aria-label={label}
      data-slot="markdown-code-copy"
      data-copied={copyState === 'copied' ? 'true' : undefined}
      data-copy-failed={copyState === 'failed' ? 'true' : undefined}
      className={cx(!unstyled && 'kumi-markdown-codeblock-copy') || undefined}
      onClick={handleCopy}
    >
      {copyState === 'copied' ? (
        <Check size={12} aria-hidden="true" />
      ) : (
        <Copy size={12} aria-hidden="true" />
      )}
      <span>{label}</span>
    </button>
  )
}

function mergeMarkdownViewerLabels(
  overrides?: Partial<MarkdownViewerLabels>
): MarkdownViewerLabels {
  if (!overrides) {
    return DEFAULT_MARKDOWN_VIEWER_LABELS
  }
  return {
    ...DEFAULT_MARKDOWN_VIEWER_LABELS,
    ...overrides
  }
}

function scrollElementIntoView(el: Element): void {
  if (typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start'
    })
  }
}

function scrollToHeadingElement(root: HTMLElement, headingId: string): void {
  const headings = root.querySelectorAll('[id]')
  for (const el of headings) {
    if (el.id === headingId) {
      scrollElementIntoView(el)
      break
    }
  }
}

function findScopedTargetElement(
  root: HTMLElement,
  rawTargetId: string,
  scopeId: string
): HTMLElement | null {
  if (rawTargetId.length === 0) return null
  const scopePrefix = `${scopeId}-`
  const candidates = rawTargetId.startsWith(scopePrefix)
    ? [rawTargetId]
    : [
        rawTargetId,
        `${scopePrefix}h-${rawTargetId}`,
        `${scopePrefix}h-${rawTargetId.toLowerCase()}`,
        `${scopePrefix}id-${rawTargetId}`
      ]
  const elements = root.querySelectorAll<HTMLElement>('[id]')
  for (const candidate of candidates) {
    for (const el of elements) {
      if (el.id === candidate) {
        return el
      }
    }
  }
  return null
}

function decodeAnchorFragment(fragment: string): string {
  if (!fragment.includes('%')) return fragment
  try {
    return decodeURIComponent(fragment)
  } catch {
    // Why: Malformed percent-encoding in untrusted Markdown anchor fragments must degrade to the raw fragment instead of throwing URIError.
    return fragment
  }
}

function compileMarkdownDocument(
  rawMarkdown: string,
  options: {
    readonly scopeId: string
    readonly highlightCode?: (code: string, lang: string) => string
    readonly renderMath?: (expression: string, displayMode: boolean) => string
    readonly renderCodeBlock?: (ctx: MarkdownCodeBlockContext) => ReactNode
    readonly footnotesLabel: string
    readonly backToReferenceLabel: string
    readonly sectionLabel: (index: number) => string
    readonly unstyled: boolean
  }
): ParsedMarkdownOutput {
  if (rawMarkdown.length === 0) {
    return { segments: [], outline: [] }
  }

  const { scopeId, unstyled } = options
  const scopePrefix = `${scopeId}-`
  const { body, footnotes } = extractFootnotes(rawMarkdown)
  const slugCounts = new Map<string, number>()
  const slugToScopedId = new Map<string, string>()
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
            return `<div${blockClassAttr}>${safeRenderMath(mathRenderer, expr, true)}</div>`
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
            return `<span${inlineClassAttr}>${safeRenderMath(mathRenderer, expr, false)}</span>`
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
        const slug = createUniqueSlug(plainLabel, slugCounts)
        const scopedId = `${scopePrefix}h-${slug}`
        slugToScopedId.set(slug, scopedId)
        flatHeadings.push({
          id: scopedId,
          label: plainLabel || options.sectionLabel(flatHeadings.length + 1),
          level: depth
        })
        return `<h${depth} id="${escapeAttr(scopedId)}" data-heading-slug="${escapeAttr(slug)}">${innerHtml}</h${depth}>\n`
      },
      code({ text, lang }: Tokens.Code) {
        const cleanLang = (lang ?? '').trim().split(/\s+/)[0] ?? ''
        const sanitizedLang = cleanLang.replace(/[^a-zA-Z0-9_-]/g, '')
        const langClass = sanitizedLang ? ` class="language-${escapeAttr(sanitizedLang)}"` : ''
        const highlighted = safeHighlightCode(text, cleanLang, options.highlightCode)
        if (highlighted !== null) {
          return `<pre${preClassAttr}><code${langClass}>${highlighted}</code></pre>\n`
        }
        return `<pre${preClassAttr}><code${langClass}>${escapeText(text)}</code></pre>\n`
      }
    }
  })

  const tokensList = instance.lexer(body)
  const rawSegments: RenderedSegment[] = []
  let buffer: Token[] = []

  const flushBuffer = (segmentIndex: number) => {
    if (buffer.length === 0) return
    const slice = attachLinks(buffer, tokensList.links)
    const rendered = instance.parser(slice)
    const withFootnotes = replaceFootnoteRefs(
      rendered,
      footnotes,
      footnoteRefCounts,
      scopePrefix,
      unstyled
    )
    const safeHtml = sanitizeMarkdownHtml(withFootnotes)
    if (safeHtml.length > 0) {
      rawSegments.push({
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
    if (token.type === 'code') {
      const codeToken = token as Tokens.Code // Why: Narrowed by token.type === 'code' discriminator from marked lexer.
      const lang = (codeToken.lang ?? '').trim().split(/\s+/)[0] ?? ''
      if (options.renderCodeBlock) {
        let customNode: ReactNode = null
        try {
          customNode = options.renderCodeBlock({
            code: codeToken.text,
            lang
          })
        } catch {
          // Why: A host-supplied custom code-block renderer error must degrade cleanly to standard code block rendering instead of crashing MarkdownViewer.
          customNode = null
        }
        if (customNode !== null && customNode !== undefined && customNode !== false) {
          flushBuffer(i)
          rawSegments.push({
            kind: 'custom',
            key: `md-custom-${i}`,
            node: customNode
          })
          continue
        }
      }
      flushBuffer(i)
      const highlightedHtml = safeHighlightCode(codeToken.text, lang, options.highlightCode)
      rawSegments.push({
        kind: 'code',
        key: `md-code-${i}`,
        code: codeToken.text,
        lang,
        highlightedHtml
      })
      continue
    }
    buffer.push(token)
  }
  flushBuffer(tokensList.length)

  if (footnotes.size > 0) {
    const fnHtml = renderFootnotesSection(
      instance,
      footnotes,
      scopePrefix,
      options.footnotesLabel,
      options.backToReferenceLabel,
      unstyled
    )
    const safeFnHtml = sanitizeMarkdownHtml(fnHtml)
    if (safeFnHtml.length > 0) {
      rawSegments.push({ kind: 'html', key: 'md-footnotes', html: safeFnHtml })
    }
  }

  const rawIdToScopedId = new Map<string, string>()
  for (const segment of rawSegments) {
    if (segment.kind === 'html') {
      collectRawHtmlIds(segment.html, scopePrefix, rawIdToScopedId)
    } else if (segment.kind === 'code' && segment.highlightedHtml !== null) {
      collectRawHtmlIds(segment.highlightedHtml, scopePrefix, rawIdToScopedId)
    }
  }

  const usedRawIdCounts = new Map<string, number>()
  const segments: RenderedSegment[] = rawSegments.map((segment) => {
    if (segment.kind === 'html') {
      return {
        ...segment,
        html: rewriteSanitizedHtml(segment.html, {
          scopePrefix,
          slugToScopedId,
          rawIdToScopedId,
          usedRawIdCounts,
          wrapTables: true,
          unstyled
        })
      }
    }
    if (segment.kind === 'code' && segment.highlightedHtml !== null) {
      return {
        ...segment,
        highlightedHtml: rewriteSanitizedHtml(segment.highlightedHtml, {
          scopePrefix,
          slugToScopedId,
          rawIdToScopedId,
          usedRawIdCounts,
          wrapTables: false,
          unstyled
        })
      }
    }
    return segment
  })

  const outline = buildOutlineTree(flatHeadings)

  return { segments, outline }
}

function safeRenderMath(
  renderMath: (expression: string, displayMode: boolean) => string,
  expression: string,
  displayMode: boolean
): string {
  try {
    const output = renderMath(expression, displayMode)
    if (typeof output === 'string') {
      return sanitizeMarkdownHtml(output)
    }
    return `<code>${escapeText(expression)}</code>`
  } catch {
    // Why: A host-supplied math renderer error must degrade cleanly to escaped raw expression text instead of crashing MarkdownViewer.
    return `<code>${escapeText(expression)}</code>`
  }
}

function safeHighlightCode(
  code: string,
  lang: string,
  highlightCode?: (code: string, lang: string) => string
): string | null {
  if (!highlightCode) return null
  try {
    const output = highlightCode(code, lang)
    return typeof output === 'string' ? sanitizeMarkdownHtml(output) : null
  } catch {
    // Why: A host-supplied syntax highlighter error must degrade cleanly to plain escaped code text instead of crashing MarkdownViewer.
    return null
  }
}

function collectRawHtmlIds(
  html: string,
  scopePrefix: string,
  rawIdToScopedId: Map<string, string>
): void {
  let pos = 0
  while (pos < html.length) {
    const lt = html.indexOf('<', pos)
    if (lt === -1) break
    const gt = html.indexOf('>', lt + 1)
    if (gt === -1) break
    if (html[lt + 1] !== '/') {
      const tag = html.slice(lt, gt + 1)
      const idMatch = /\sid="([^"]*)"/.exec(tag)
      if (idMatch && idMatch[1] !== undefined) {
        const rawId = decodeHeadingEntities(idMatch[1])
        if (rawId.length > 0 && !rawId.startsWith(scopePrefix) && !rawIdToScopedId.has(rawId)) {
          rawIdToScopedId.set(rawId, `${scopePrefix}id-${rawId}`)
        }
      }
    }
    pos = gt + 1
  }
}

function rewriteSanitizedHtml(
  html: string,
  options: {
    readonly scopePrefix: string
    readonly slugToScopedId: ReadonlyMap<string, string>
    readonly rawIdToScopedId: ReadonlyMap<string, string>
    readonly usedRawIdCounts: Map<string, number>
    readonly wrapTables: boolean
    readonly unstyled: boolean
  }
): string {
  const { scopePrefix, slugToScopedId, rawIdToScopedId, usedRawIdCounts, wrapTables, unstyled } =
    options
  const tableWrapOpen = unstyled
    ? '<div data-slot="markdown-table-wrap">'
    : '<div class="kumi-markdown-table-wrap" data-slot="markdown-table-wrap">'
  const out: string[] = []
  let tableDepth = 0
  let pos = 0

  while (pos < html.length) {
    const lt = html.indexOf('<', pos)
    if (lt === -1) {
      out.push(html.slice(pos))
      break
    }
    if (lt > pos) {
      out.push(html.slice(pos, lt))
    }
    const gt = html.indexOf('>', lt + 1)
    if (gt === -1) {
      out.push(html.slice(lt))
      break
    }

    let tag = html.slice(lt, gt + 1)
    const isClosing = tag[1] === '/'

    if (!isClosing) {
      tag = tag.replace(/\sid="([^"]*)"/, (full, encodedId: string) => {
        const rawId = decodeHeadingEntities(encodedId)
        if (rawId.length === 0 || rawId.startsWith(scopePrefix)) {
          return full
        }
        const count = usedRawIdCounts.get(rawId) ?? 0
        usedRawIdCounts.set(rawId, count + 1)
        const baseScoped = rawIdToScopedId.get(rawId) ?? `${scopePrefix}id-${rawId}`
        const scopedId = count === 0 ? baseScoped : `${baseScoped}-${count + 1}`
        return ` id="${escapeAttr(scopedId)}"`
      })

      if (/^<a(?=[\s>])/.test(tag)) {
        tag = tag.replace(/\shref="(#[^"]*)"/, (full, encodedHref: string) => {
          const href = decodeHeadingEntities(encodedHref)
          const rawFrag = href.slice(1)
          if (rawFrag.length === 0 || rawFrag.startsWith(scopePrefix)) {
            return full
          }
          const decodedFrag = decodeAnchorFragment(rawFrag)
          const targetScopedId =
            slugToScopedId.get(decodedFrag) ??
            slugToScopedId.get(decodedFrag.toLowerCase()) ??
            rawIdToScopedId.get(decodedFrag) ??
            rawIdToScopedId.get(rawFrag)
          if (!targetScopedId) {
            return full
          }
          return ` href="#${escapeAttr(targetScopedId)}"`
        })
      }

      if (wrapTables && /^<table(?=[\s>])/.test(tag)) {
        if (tableDepth === 0) {
          out.push(tableWrapOpen)
        }
        tableDepth += 1
      }
      out.push(tag)
    } else {
      out.push(tag)
      if (wrapTables && tag === '</table>' && tableDepth > 0) {
        tableDepth -= 1
        if (tableDepth === 0) {
          out.push('</div>')
        }
      }
    }

    pos = gt + 1
  }

  return out.join('')
}

function attachLinks(tokens: Token[], links: TokensList['links']): TokensList {
  return Object.assign([...tokens], { links })
}

const FOOTNOTE_DEF_RE = /^\[\^([a-zA-Z0-9_-]+)\]:\s*(.+)$/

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
  scopePrefix: string,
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
      out.push(
        codeDepth === 0
          ? replaceFootnotesInText(text, order, refCounts, scopePrefix, unstyled)
          : text
      )
      break
    }
    if (lt > pos) {
      const text = html.slice(pos, lt)
      out.push(
        codeDepth === 0
          ? replaceFootnotesInText(text, order, refCounts, scopePrefix, unstyled)
          : text
      )
    }

    const gt = html.indexOf('>', lt + 1)
    if (gt === -1) {
      const rest = html.slice(lt)
      out.push(
        codeDepth === 0
          ? replaceFootnotesInText(rest, order, refCounts, scopePrefix, unstyled)
          : rest
      )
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

const FOOTNOTE_REF_RE = /\[\^([a-zA-Z0-9_-]+)\]/g

function replaceFootnotesInText(
  text: string,
  order: readonly string[],
  refCounts: Map<string, number>,
  scopePrefix: string,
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
    const refId =
      count === 0 ? `${scopePrefix}fnref-${safeId}` : `${scopePrefix}fnref-${safeId}-${count + 1}`
    return `<sup${supClassAttr}><a href="#${scopePrefix}fn-${safeId}" id="${refId}" data-footnote-ref="${safeId}">[${num}]</a></sup>`
  })
}

function renderFootnotesSection(
  instance: Marked,
  footnotes: ReadonlyMap<string, string>,
  scopePrefix: string,
  footnotesLabel: string,
  backToReferenceLabel: string,
  unstyled: boolean
): string {
  const items: string[] = []
  const escapedBackrefLabel = escapeAttr(backToReferenceLabel)
  for (const [id, content] of footnotes.entries()) {
    const safeId = escapeAttr(id)
    const inlineParsed = instance.parseInline(content, { async: false })
    items.push(
      `<li id="${scopePrefix}fn-${safeId}">${inlineParsed} <a href="#${scopePrefix}fnref-${safeId}" data-footnote-backref="${safeId}" aria-label="${escapedBackrefLabel}">↩</a></li>`
    )
  }
  const sectionClassAttr = unstyled ? '' : ' class="kumi-markdown-footnotes"'
  return `<section${sectionClassAttr} aria-label="${escapeAttr(footnotesLabel)}"><hr><ol>${items.join('')}</ol></section>`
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
