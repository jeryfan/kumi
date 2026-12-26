// Zero-optional-peer Jupyter Notebook (.ipynb) viewer with sanitized text/html outputs and <img>-isolated image/svg+xml outputs.
import { Code, Eye } from 'lucide-react'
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
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import {
  createViewerRegistry,
  FileViewer,
  isAbortError,
  isSafeViewerUrl,
  readSourceAsText,
  sanitizeHtml,
  sanitizeMarkdownHtml,
  useManagedObjectUrl,
  useViewerFindMatch,
  useViewerStatus,
  useViewerToolbarActions,
  type FileViewerLabels,
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResolvedSource,
  type ViewerResource,
  type ViewerToolbarAction
} from '../viewer/index.js'
import { sanitizeSvgMarkup } from '../viewer/svgSanitize.js'
import { useStableViewerSource } from '../viewer/useStableViewerSource.js'

export type NotebookViewMode = 'rendered' | 'source'

export interface NotebookViewerLabels {
  readonly showSource: string
  readonly showRendered: string
  readonly errorOutput: string
  readonly emptyNotebook: string
  readonly svgOutputAlt: string
  readonly imageOutputAlt: (mimeType: string) => string
  readonly inputPrompt: (executionCount: number | null) => string
  readonly outputPrompt: (executionCount: number) => string
}

export const DEFAULT_NOTEBOOK_VIEWER_LABELS: NotebookViewerLabels = {
  showSource: 'Show notebook JSON',
  showRendered: 'Show rendered notebook',
  errorOutput: 'Error output',
  emptyNotebook: 'Empty notebook',
  svgOutputAlt: 'Notebook SVG output',
  imageOutputAlt: (mimeType) => `Notebook ${mimeType} output`,
  inputPrompt: (executionCount) =>
    executionCount !== null ? `In [${executionCount}]:` : 'In [ ]:',
  outputPrompt: (executionCount) => `Out[${executionCount}]:`
}

export interface NotebookViewerOptions {
  /** Optional Markdown-to-HTML renderer for Markdown cells (output is always sanitized with sanitizeMarkdownHtml). */
  readonly renderMarkdown?: (markdown: string) => string
  /** Optional math renderer for inline `$...$` and display `$$...$$` expressions inside Markdown cells. */
  readonly renderMath?: (expression: string, displayMode: boolean) => string
  /** Optional code highlighter returning HTML for code cells (output is always sanitized with sanitizeHtml). */
  readonly highlightCode?: (code: string, lang: string) => string
  /** Controlled display mode: rendered notebook or raw `.ipynb` JSON source. */
  readonly viewMode?: NotebookViewMode
  /** Default display mode when uncontrolled (defaults to `'rendered'`). */
  readonly defaultViewMode?: NotebookViewMode
  /** Called when the user toggles between rendered notebook and raw `.ipynb` JSON source. */
  readonly onViewModeChange?: (mode: NotebookViewMode) => void
  /** Optional label overrides for Notebook-specific toolbar actions, prompts, and ARIA labels. */
  readonly labels?: Partial<NotebookViewerLabels>
}

export interface NotebookViewerProps
  extends Omit<StandaloneViewerProps, 'labels'>, Omit<NotebookViewerOptions, 'labels'> {
  readonly labels?: Partial<FileViewerLabels & NotebookViewerLabels>
}

export interface NotebookDocumentProps {
  readonly context: ViewerRenderContext
  readonly options?: NotebookViewerOptions
}

interface ParsedNotebook {
  readonly language: string
  readonly nbformat?: number
  readonly cells: readonly ParsedNotebookCell[]
}

interface ParsedNotebookCell {
  readonly id: string
  readonly cellType: 'markdown' | 'code' | 'raw'
  readonly source: string
  readonly executionCount: number | null
  readonly outputs: readonly ParsedNotebookOutput[]
}

type ParsedNotebookOutput =
  | { readonly outputType: 'stream'; readonly name: string; readonly text: string }
  | {
      readonly outputType: 'error'
      readonly ename: string
      readonly evalue: string
      readonly traceback: readonly string[]
    }
  | {
      readonly outputType: 'rich'
      readonly executionCount: number | null
      readonly data: Readonly<Record<string, unknown>>
    }

type RenderedMimePayload =
  | { readonly kind: 'svg'; readonly svg: string }
  | { readonly kind: 'bitmap'; readonly mime: string; readonly dataUri: string }
  | { readonly kind: 'html'; readonly safeHtml: string }
  | { readonly kind: 'markdown'; readonly html: string | null; readonly rawMd: string }
  | { readonly kind: 'json'; readonly formatted: string }
  | { readonly kind: 'text'; readonly cleanText: string }
  | { readonly kind: 'empty' }

type RenderedNotebookOutput =
  | { readonly outputType: 'stream'; readonly name: string; readonly cleanText: string }
  | { readonly outputType: 'error'; readonly header: string; readonly trace: string }
  | {
      readonly outputType: 'rich'
      readonly executionCount: number | null
      readonly payload: RenderedMimePayload
    }

type RenderedNotebookCell =
  | {
      readonly id: string
      readonly cellType: 'markdown'
      readonly source: string
      readonly renderedHtml: string | null
    }
  | {
      readonly id: string
      readonly cellType: 'raw'
      readonly source: string
    }
  | {
      readonly id: string
      readonly cellType: 'code'
      readonly source: string
      readonly executionCount: number | null
      readonly highlightedCode: string | null
      readonly outputs: readonly RenderedNotebookOutput[]
    }

interface RenderedNotebook {
  readonly cells: readonly RenderedNotebookCell[]
}

interface MathPlaceholderEntry {
  readonly token: string
  readonly html: string
  readonly displayMode: boolean
}

const BITMAP_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const

const NotebookStandaloneOptionsContext = createContext<NotebookViewerOptions | null>(null)

function NotebookStandaloneDocument({
  context
}: {
  readonly context: ViewerRenderContext
}): ReactNode {
  const options = useContext(NotebookStandaloneOptionsContext)
  return <NotebookDocument context={context} options={options ?? undefined} />
}

/**
 * Standalone Jupyter Notebook viewer sharing FileViewer chrome, two-stage loading, and find bar.
 */
export function NotebookViewer({
  source,
  name = 'notebook.ipynb',
  size,
  renderMarkdown,
  renderMath,
  highlightCode,
  viewMode,
  defaultViewMode = 'rendered',
  onViewModeChange,
  labels,
  ...viewerProps
}: NotebookViewerProps): ReactNode {
  const stableSource = useStableViewerSource(source)
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'application/x-ipynb+json',
      extension: 'ipynb',
      size,
      source: stableSource
    }),
    [name, size, stableSource]
  )

  const notebookLabels = useMemo<Partial<NotebookViewerLabels> | undefined>(() => {
    if (!labels) {
      return undefined
    }
    const extracted: {
      showSource?: string
      showRendered?: string
      errorOutput?: string
      emptyNotebook?: string
      svgOutputAlt?: string
      imageOutputAlt?: (mimeType: string) => string
      inputPrompt?: (executionCount: number | null) => string
      outputPrompt?: (executionCount: number) => string
    } = {}
    let hasAny = false
    if (labels.showSource !== undefined) {
      extracted.showSource = labels.showSource
      hasAny = true
    }
    if (labels.showRendered !== undefined) {
      extracted.showRendered = labels.showRendered
      hasAny = true
    }
    if (labels.errorOutput !== undefined) {
      extracted.errorOutput = labels.errorOutput
      hasAny = true
    }
    if (labels.emptyNotebook !== undefined) {
      extracted.emptyNotebook = labels.emptyNotebook
      hasAny = true
    }
    if (labels.svgOutputAlt !== undefined) {
      extracted.svgOutputAlt = labels.svgOutputAlt
      hasAny = true
    }
    if (labels.imageOutputAlt !== undefined) {
      extracted.imageOutputAlt = labels.imageOutputAlt
      hasAny = true
    }
    if (labels.inputPrompt !== undefined) {
      extracted.inputPrompt = labels.inputPrompt
      hasAny = true
    }
    if (labels.outputPrompt !== undefined) {
      extracted.outputPrompt = labels.outputPrompt
      hasAny = true
    }
    return hasAny ? extracted : undefined
  }, [
    labels?.emptyNotebook,
    labels?.errorOutput,
    labels?.imageOutputAlt,
    labels?.inputPrompt,
    labels?.outputPrompt,
    labels?.showRendered,
    labels?.showSource,
    labels?.svgOutputAlt
  ])

  const options = useMemo<NotebookViewerOptions>(
    () => ({
      renderMarkdown,
      renderMath,
      highlightCode,
      viewMode,
      defaultViewMode,
      onViewModeChange,
      labels: notebookLabels
    }),
    [
      defaultViewMode,
      highlightCode,
      notebookLabels,
      onViewModeChange,
      renderMarkdown,
      renderMath,
      viewMode
    ]
  )

  const registry = useMemo(() => {
    const plugin: ViewerPlugin = {
      id: 'kumi:notebook-standalone',
      priority: 20,
      capabilities: {
        find: true,
        sourceToggle: true
      },
      canHandle: () => true,
      render: (ctx) => <NotebookStandaloneDocument context={ctx} />
    }
    return createViewerRegistry().use(plugin)
  }, [])

  return (
    <NotebookStandaloneOptionsContext.Provider value={options}>
      <FileViewer {...viewerProps} labels={labels} resource={resource} registry={registry} />
    </NotebookStandaloneOptionsContext.Provider>
  )
}

/**
 * Internal Notebook document body rendered inside FileViewer (used by both NotebookViewer and notebookViewerPlugin).
 */
export function NotebookDocument({ context, options }: NotebookDocumentProps): ReactNode {
  const { resolvedSource, findQuery, findCaseSensitive, unstyled } = context
  const labels = useMemo(() => mergeNotebookViewerLabels(options?.labels), [options?.labels])

  const [uncontrolledViewMode, setUncontrolledViewMode] = useState<NotebookViewMode>(
    options?.defaultViewMode ?? 'rendered'
  )
  const isControlledViewMode = options?.viewMode !== undefined
  const viewMode: NotebookViewMode = isControlledViewMode ? options.viewMode : uncontrolledViewMode

  const onViewModeChange = options?.onViewModeChange
  const onViewModeChangeRef = useRef(onViewModeChange)
  useIsomorphicLayoutEffect(() => {
    onViewModeChangeRef.current = onViewModeChange
  }, [onViewModeChange])

  const toggleViewMode = useCallback(() => {
    const next: NotebookViewMode = viewMode === 'rendered' ? 'source' : 'rendered'
    if (!isControlledViewMode) {
      setUncontrolledViewMode(next)
    }
    onViewModeChangeRef.current?.(next)
  }, [isControlledViewMode, viewMode])

  const [activeMatchIdx, setActiveMatchIdx] = useState(0)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const [loaded, setLoaded] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly rawText: string
    readonly error?: Error
  } | null>(() =>
    resolvedSource.kind === 'text' ? { source: resolvedSource, rawText: resolvedSource.text } : null
  )

  useEffect(() => {
    if (resolvedSource.kind === 'text') {
      return
    }
    const controller = new AbortController()
    readSourceAsText(resolvedSource, { signal: controller.signal }).then(
      (rawText) => {
        if (!controller.signal.aborted) {
          setLoaded({ source: resolvedSource, rawText })
        }
      },
      (err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return
        const error = err instanceof Error ? err : new Error(String(err))
        setLoaded({ source: resolvedSource, rawText: '', error })
      }
    )
    return () => {
      controller.abort()
    }
  }, [resolvedSource])

  const isSyncText = resolvedSource.kind === 'text'
  const isCurrent = isSyncText || (loaded !== null && loaded.source === resolvedSource)
  const loadError =
    !isSyncText && loaded !== null && loaded.source === resolvedSource ? loaded.error : undefined
  const rawText = isSyncText
    ? resolvedSource.text
    : loaded !== null && loaded.source === resolvedSource
      ? loaded.rawText
      : ''

  const parsedResult = useMemo<{
    readonly notebook?: ParsedNotebook
    readonly error?: Error
  }>(() => {
    if (!isCurrent || loadError) {
      return {}
    }
    try {
      return { notebook: parseNotebookJson(rawText) }
    } catch (err: unknown) {
      // Why: Surface invalid .ipynb JSON via ViewerStatus 'error' instead of throwing out of React render.
      return { error: err instanceof Error ? err : new Error(String(err)) }
    }
  }, [isCurrent, loadError, rawText])

  const effectiveError = loadError ?? parsedResult.error
  useViewerStatus(effectiveError ? 'error' : isCurrent ? 'ready' : 'loading', effectiveError)

  const renderMarkdown = options?.renderMarkdown
  const renderMath = options?.renderMath
  const highlightCode = options?.highlightCode

  // Memoize rendered markdown, highlighted code, and sanitized outputs independently of Find query state.
  const renderedNotebook = useMemo<RenderedNotebook | null>(() => {
    if (!parsedResult.notebook) {
      return null
    }
    return renderNotebookDocument(parsedResult.notebook, {
      renderMarkdown,
      renderMath,
      highlightCode,
      unstyled
    })
  }, [highlightCode, parsedResult.notebook, renderMarkdown, renderMath, unstyled])

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'notebook-toggle-source',
        label: viewMode === 'source' ? labels.showRendered : labels.showSource,
        icon: viewMode === 'source' ? <Eye size={15} /> : <Code size={15} />,
        active: viewMode === 'source',
        onSelect: toggleViewMode
      }
    ],
    [labels.showRendered, labels.showSource, toggleViewMode, viewMode]
  )
  useViewerToolbarActions(toolbarActions)

  const [matchCount, setMatchCount] = useState(0)

  const clampedMatchIdx =
    matchCount > 0 ? ((activeMatchIdx % matchCount) + matchCount) % matchCount : 0

  const handleNext = useCallback(() => {
    if (matchCount === 0) return
    setActiveMatchIdx((prev) => (prev + 1) % matchCount)
  }, [matchCount])

  const handlePrevious = useCallback(() => {
    if (matchCount === 0) return
    setActiveMatchIdx((prev) => (prev - 1 + matchCount) % matchCount)
  }, [matchCount])

  useViewerFindMatch(
    findQuery.length > 0
      ? {
          currentIndex: matchCount > 0 ? clampedMatchIdx + 1 : 0,
          totalMatches: matchCount,
          onNext: handleNext,
          onPrevious: handlePrevious
        }
      : null
  )

  // Highlight matching text nodes ONLY inside dangerouslySetInnerHTML subtrees and derive matchCount from all DOM marks.
  useEffect(() => {
    if (!isCurrent || effectiveError || findQuery.length === 0) {
      setMatchCount(0)
      setActiveMatchIdx(0)
      return
    }
    const container = containerRef.current
    if (!container) {
      setMatchCount(0)
      setActiveMatchIdx(0)
      return
    }
    const createdMarks: HTMLElement[] = []
    if (viewMode === 'rendered') {
      const rawRoots = container.querySelectorAll<HTMLElement>('[data-kumi-raw-html]')
      for (const rawRoot of rawRoots) {
        createdMarks.push(
          ...highlightNotebookTextNodes(rawRoot, findQuery, findCaseSensitive, unstyled)
        )
      }
    }
    const totalMarks = container.querySelectorAll<HTMLElement>('mark[data-kumi-find]').length
    setMatchCount(totalMarks)
    setActiveMatchIdx(0)
    return () => {
      clearNotebookHighlightMarks(createdMarks)
    }
  }, [
    effectiveError,
    findCaseSensitive,
    findQuery,
    isCurrent,
    rawText,
    renderedNotebook,
    unstyled,
    viewMode
  ])

  useEffect(() => {
    if (!isCurrent || effectiveError || findQuery.length === 0) return
    const container = containerRef.current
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
    effectiveError,
    findCaseSensitive,
    findQuery,
    isCurrent,
    matchCount,
    rawText,
    renderedNotebook,
    unstyled,
    viewMode
  ])

  if (!isCurrent || effectiveError || !renderedNotebook) {
    return null
  }

  if (viewMode === 'source') {
    return (
      <div
        ref={containerRef}
        data-slot="notebook-source"
        className={cx(!unstyled && 'kumi-notebook-source') || undefined}
      >
        <pre className={cx(!unstyled && 'kumi-notebook-source-pre') || undefined}>
          <code>{renderNotebookFindText(rawText, findQuery, findCaseSensitive, unstyled)}</code>
        </pre>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      data-slot="notebook-viewer"
      className={cx(!unstyled && 'kumi-notebook-viewer') || undefined}
    >
      <div className={cx(!unstyled && 'kumi-notebook-cells') || undefined}>
        {renderedNotebook.cells.length === 0 ? (
          <div
            data-slot="notebook-empty"
            className={cx(!unstyled && 'kumi-notebook-empty') || undefined}
          >
            {labels.emptyNotebook}
          </div>
        ) : (
          renderedNotebook.cells.map((cell, index) => (
            <NotebookCellView
              key={`${cell.id}-${index}`}
              cell={cell}
              labels={labels}
              findQuery={findQuery}
              findCaseSensitive={findCaseSensitive}
              unstyled={unstyled}
            />
          ))
        )}
      </div>
    </div>
  )
}

interface NotebookCellViewProps {
  readonly cell: RenderedNotebookCell
  readonly labels: NotebookViewerLabels
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly unstyled: boolean
}

function NotebookCellView({
  cell,
  labels,
  findQuery,
  findCaseSensitive,
  unstyled
}: NotebookCellViewProps): ReactNode {
  if (cell.cellType === 'markdown') {
    return (
      <section
        data-cell-type="markdown"
        className={
          cx(!unstyled && 'kumi-notebook-cell', !unstyled && 'kumi-notebook-cell-markdown') ||
          undefined
        }
      >
        {cell.renderedHtml !== null ? (
          <div
            data-kumi-raw-html=""
            className={cx(!unstyled && 'kumi-notebook-markdown') || undefined}
            dangerouslySetInnerHTML={{ __html: cell.renderedHtml }}
          />
        ) : (
          <div className={cx(!unstyled && 'kumi-notebook-markdown-plain') || undefined}>
            {renderNotebookFindText(cell.source, findQuery, findCaseSensitive, unstyled)}
          </div>
        )}
      </section>
    )
  }

  if (cell.cellType === 'raw') {
    return (
      <section
        data-cell-type="raw"
        className={
          cx(!unstyled && 'kumi-notebook-cell', !unstyled && 'kumi-notebook-cell-raw') || undefined
        }
      >
        <pre className={cx(!unstyled && 'kumi-notebook-code-pre') || undefined}>
          <code>{renderNotebookFindText(cell.source, findQuery, findCaseSensitive, unstyled)}</code>
        </pre>
      </section>
    )
  }

  const promptText = labels.inputPrompt(cell.executionCount)

  return (
    <section
      data-cell-type="code"
      className={
        cx(!unstyled && 'kumi-notebook-cell', !unstyled && 'kumi-notebook-cell-code') || undefined
      }
    >
      <div className={cx(!unstyled && 'kumi-notebook-input-row') || undefined}>
        <span className={cx(!unstyled && 'kumi-notebook-prompt') || undefined}>{promptText}</span>
        <pre className={cx(!unstyled && 'kumi-notebook-code-pre') || undefined}>
          {cell.highlightedCode !== null ? (
            <code
              data-kumi-raw-html=""
              dangerouslySetInnerHTML={{ __html: cell.highlightedCode }}
            />
          ) : (
            <code>
              {renderNotebookFindText(cell.source, findQuery, findCaseSensitive, unstyled)}
            </code>
          )}
        </pre>
      </div>

      {cell.outputs.length > 0 ? (
        <div className={cx(!unstyled && 'kumi-notebook-outputs') || undefined}>
          {cell.outputs.map((output, idx) => (
            <NotebookOutputView
              key={idx}
              output={output}
              labels={labels}
              findQuery={findQuery}
              findCaseSensitive={findCaseSensitive}
              unstyled={unstyled}
            />
          ))}
        </div>
      ) : null}
    </section>
  )
}

interface NotebookOutputViewProps {
  readonly output: RenderedNotebookOutput
  readonly labels: NotebookViewerLabels
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly unstyled: boolean
}

function NotebookOutputView({
  output,
  labels,
  findQuery,
  findCaseSensitive,
  unstyled
}: NotebookOutputViewProps): ReactNode {
  if (output.outputType === 'stream') {
    return (
      <div
        data-output-type="stream"
        data-stream-name={output.name}
        className={
          cx(
            !unstyled && 'kumi-notebook-output',
            !unstyled && output.name === 'stderr' && 'kumi-notebook-output-stderr'
          ) || undefined
        }
      >
        <pre className={cx(!unstyled && 'kumi-notebook-output-pre') || undefined}>
          {renderNotebookFindText(output.cleanText, findQuery, findCaseSensitive, unstyled)}
        </pre>
      </div>
    )
  }

  if (output.outputType === 'error') {
    return (
      <div
        role="region"
        aria-label={labels.errorOutput}
        data-output-type="error"
        className={
          cx(!unstyled && 'kumi-notebook-output', !unstyled && 'kumi-notebook-output-error') ||
          undefined
        }
      >
        <div className={cx(!unstyled && 'kumi-notebook-error-header') || undefined}>
          {renderNotebookFindText(output.header, findQuery, findCaseSensitive, unstyled)}
        </div>
        {output.trace.length > 0 ? (
          <pre className={cx(!unstyled && 'kumi-notebook-output-pre') || undefined}>
            {renderNotebookFindText(output.trace, findQuery, findCaseSensitive, unstyled)}
          </pre>
        ) : null}
      </div>
    )
  }

  const outPrompt = output.executionCount !== null ? labels.outputPrompt(output.executionCount) : ''

  return (
    <div data-output-type="rich" className={cx(!unstyled && 'kumi-notebook-output') || undefined}>
      {outPrompt ? (
        <span className={cx(!unstyled && 'kumi-notebook-prompt') || undefined}>{outPrompt}</span>
      ) : null}
      <div className={cx(!unstyled && 'kumi-notebook-output-body') || undefined}>
        <NotebookMimeBundle
          payload={output.payload}
          labels={labels}
          findQuery={findQuery}
          findCaseSensitive={findCaseSensitive}
          unstyled={unstyled}
        />
      </div>
    </div>
  )
}

interface NotebookMimeBundleProps {
  readonly payload: RenderedMimePayload
  readonly labels: NotebookViewerLabels
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly unstyled: boolean
}

function NotebookMimeBundle({
  payload,
  labels,
  findQuery,
  findCaseSensitive,
  unstyled
}: NotebookMimeBundleProps): ReactNode {
  if (payload.kind === 'svg') {
    return <IsolatedSvgOutput svg={payload.svg} alt={labels.svgOutputAlt} unstyled={unstyled} />
  }

  if (payload.kind === 'bitmap') {
    return (
      <img
        src={payload.dataUri}
        alt={labels.imageOutputAlt(payload.mime)}
        className={cx(!unstyled && 'kumi-notebook-output-img') || undefined}
      />
    )
  }

  if (payload.kind === 'html') {
    return (
      <div
        data-output-mime="text/html"
        data-kumi-raw-html=""
        className={cx(!unstyled && 'kumi-notebook-output-html') || undefined}
        dangerouslySetInnerHTML={{ __html: payload.safeHtml }}
      />
    )
  }

  if (payload.kind === 'markdown') {
    if (payload.html !== null) {
      return (
        <div
          data-output-mime="text/markdown"
          data-kumi-raw-html=""
          className={cx(!unstyled && 'kumi-notebook-markdown') || undefined}
          dangerouslySetInnerHTML={{ __html: payload.html }}
        />
      )
    }
    return (
      <pre className={cx(!unstyled && 'kumi-notebook-output-pre') || undefined}>
        {renderNotebookFindText(payload.rawMd, findQuery, findCaseSensitive, unstyled)}
      </pre>
    )
  }

  if (payload.kind === 'json') {
    return (
      <pre className={cx(!unstyled && 'kumi-notebook-output-pre') || undefined}>
        {renderNotebookFindText(payload.formatted, findQuery, findCaseSensitive, unstyled)}
      </pre>
    )
  }

  if (payload.kind === 'text') {
    return (
      <pre className={cx(!unstyled && 'kumi-notebook-output-pre') || undefined}>
        {renderNotebookFindText(payload.cleanText, findQuery, findCaseSensitive, unstyled)}
      </pre>
    )
  }

  return null
}

function IsolatedSvgOutput({
  svg,
  alt,
  unstyled
}: {
  readonly svg: string
  readonly alt: string
  readonly unstyled: boolean
}): ReactNode {
  const sanitizedSvg = useMemo(() => sanitizeSvgMarkup(svg), [svg])
  const svgSource = useMemo<ViewerResolvedSource | null>(
    () =>
      sanitizedSvg !== null && sanitizedSvg.trim().length > 0
        ? { kind: 'text', text: sanitizedSvg }
        : null,
    [sanitizedSvg]
  )
  const svgUrl = useManagedObjectUrl(svgSource, 'image/svg+xml')
  if (!svgUrl) {
    return null
  }
  return (
    <img
      src={svgUrl}
      alt={alt}
      data-output-mime="image/svg+xml"
      className={cx(!unstyled && 'kumi-notebook-output-img') || undefined}
    />
  )
}

interface RenderNotebookOptions {
  readonly renderMarkdown?: (markdown: string) => string
  readonly renderMath?: (expression: string, displayMode: boolean) => string
  readonly highlightCode?: (code: string, lang: string) => string
  readonly unstyled: boolean
}

function renderNotebookDocument(
  notebook: ParsedNotebook,
  options: RenderNotebookOptions
): RenderedNotebook {
  const cells: RenderedNotebookCell[] = notebook.cells.map((cell) => {
    if (cell.cellType === 'markdown') {
      return {
        id: cell.id,
        cellType: 'markdown',
        source: cell.source,
        renderedHtml: renderNotebookMarkdown(cell.source, options)
      }
    }
    if (cell.cellType === 'raw') {
      return {
        id: cell.id,
        cellType: 'raw',
        source: cell.source
      }
    }
    return {
      id: cell.id,
      cellType: 'code',
      source: cell.source,
      executionCount: cell.executionCount,
      highlightedCode: highlightNotebookCode(cell.source, notebook.language, options.highlightCode),
      outputs: cell.outputs.map((output) => renderNotebookOutput(output, options))
    }
  })

  return { cells }
}

function renderNotebookOutput(
  output: ParsedNotebookOutput,
  options: RenderNotebookOptions
): RenderedNotebookOutput {
  if (output.outputType === 'stream') {
    return {
      outputType: 'stream',
      name: output.name,
      cleanText: stripAnsi(output.text)
    }
  }
  if (output.outputType === 'error') {
    return {
      outputType: 'error',
      header: `${output.ename}: ${output.evalue}`,
      trace: output.traceback.map(stripAnsi).join('\n')
    }
  }
  return {
    outputType: 'rich',
    executionCount: output.executionCount,
    payload: resolveMimePayload(output.data, options)
  }
}

function resolveMimePayload(
  data: Readonly<Record<string, unknown>>,
  options: RenderNotebookOptions
): RenderedMimePayload {
  // 1. SVG output MUST be isolated inside <img> via managed ObjectURL (never inline DOM).
  if (Object.hasOwn(data, 'image/svg+xml')) {
    const svgText = normalizeNbString(data['image/svg+xml'])
    if (svgText.length > 0) {
      return { kind: 'svg', svg: svgText }
    }
  }

  // 2. Bitmap image outputs validated via isSafeViewerUrl.
  for (const mime of BITMAP_MIMES) {
    if (Object.hasOwn(data, mime)) {
      const rawB64 = normalizeNbString(data[mime]).replace(/\s+/g, '')
      if (rawB64.length > 0) {
        const dataUri = `data:${mime};base64,${rawB64}`
        if (isSafeViewerUrl(dataUri)) {
          return { kind: 'bitmap', mime, dataUri }
        }
      }
    }
  }

  // 3. Untrusted text/html output MUST be sanitized via sanitizeHtml before insertion.
  if (Object.hasOwn(data, 'text/html')) {
    const rawHtml = normalizeNbString(data['text/html'])
    const safeHtml = wrapHtmlTables(sanitizeHtml(rawHtml), options.unstyled)
    return { kind: 'html', safeHtml }
  }

  // 4. Markdown output (optional callback + sanitizeMarkdownHtml).
  if (Object.hasOwn(data, 'text/markdown')) {
    const rawMd = normalizeNbString(data['text/markdown'])
    return {
      kind: 'markdown',
      html: renderNotebookMarkdown(rawMd, options),
      rawMd
    }
  }

  // 5. JSON output.
  if (Object.hasOwn(data, 'application/json')) {
    const formatted = safeFormatJson(data['application/json'])
    if (formatted !== null) {
      return { kind: 'json', formatted }
    }
  }

  // 6. Plain text fallback.
  if (Object.hasOwn(data, 'text/plain')) {
    const plain = normalizeNbString(data['text/plain'])
    return { kind: 'text', cleanText: stripAnsi(plain) }
  }

  return { kind: 'empty' }
}

function highlightNotebookCode(
  code: string,
  language: string,
  highlightCode?: (code: string, lang: string) => string
): string | null {
  if (!highlightCode) {
    return null
  }
  try {
    const highlighted = highlightCode(code, language)
    if (typeof highlighted !== 'string') {
      return null
    }
    return sanitizeHtml(highlighted)
  } catch {
    // Why: Degrade gracefully to escaped plain code when a host highlightCode callback throws.
    return null
  }
}

function renderNotebookMarkdown(source: string, options: RenderNotebookOptions): string | null {
  if (!options.renderMarkdown && !options.renderMath) {
    return null
  }
  if (!options.renderMath) {
    try {
      const html = options.renderMarkdown ? options.renderMarkdown(source) : source
      if (typeof html !== 'string') {
        return null
      }
      return wrapHtmlTables(sanitizeMarkdownHtml(html), options.unstyled)
    } catch {
      // Why: Fall back to plain escaped markdown rendering when a host renderMarkdown callback throws.
      return null
    }
  }

  const { text: protectedText, placeholders } = extractMathPlaceholders(source, options.renderMath)
  let rendered: string
  if (options.renderMarkdown) {
    try {
      const output = options.renderMarkdown(protectedText)
      if (typeof output !== 'string') {
        return null
      }
      rendered = output
    } catch {
      // Why: Fall back to plain escaped markdown rendering when a host renderMarkdown callback throws.
      return null
    }
  } else {
    rendered = protectedText
  }

  for (const entry of placeholders) {
    if (entry.displayMode) {
      const wrapped = `<p>${entry.token}</p>`
      if (rendered.includes(wrapped)) {
        rendered = rendered.replace(wrapped, () => entry.html)
        continue
      }
    }
    rendered = rendered.replace(entry.token, () => entry.html)
  }
  return wrapHtmlTables(sanitizeMarkdownHtml(rendered), options.unstyled)
}

function extractMathPlaceholders(
  text: string,
  renderMath: (expression: string, displayMode: boolean) => string
): { readonly text: string; readonly placeholders: readonly MathPlaceholderEntry[] } {
  let prefix = 'KUMIMATHTOKEN'
  while (text.includes(prefix)) {
    prefix += 'X'
  }
  const placeholders: MathPlaceholderEntry[] = []

  const registerPlaceholder = (
    rawMatch: string,
    expression: string,
    displayMode: boolean
  ): string => {
    let mathHtml: string
    let effectiveDisplayMode = displayMode
    try {
      const rendered = renderMath(expression.trim(), displayMode)
      if (typeof rendered === 'string') {
        mathHtml = sanitizeMarkdownHtml(rendered)
      } else {
        mathHtml = escapeHtml(rawMatch)
        effectiveDisplayMode = false
      }
    } catch {
      // Why: Preserve escaped math source safely when a host renderMath callback throws on invalid syntax.
      mathHtml = escapeHtml(rawMatch)
      effectiveDisplayMode = false
    }
    const token = `${prefix}${placeholders.length}END`
    placeholders.push({
      token,
      html: mathHtml,
      displayMode: effectiveDisplayMode
    })
    return token
  }

  const replaceMathInProse = (prose: string): string => {
    if (!prose.includes('$')) return prose
    const afterBlock = prose.replace(/\$\$([\s\S]+?)\$\$/g, (full, expr: string) =>
      registerPlaceholder(full, expr, true)
    )
    return afterBlock.replace(/\$(?!\$)([^\n$]+?)\$(?!\$)/g, (full, expr: string) =>
      registerPlaceholder(full, expr, false)
    )
  }

  const out: string[] = []
  let proseStart = 0
  let i = 0
  let atLineStart = true
  const len = text.length

  const flushProse = (end: number) => {
    if (end > proseStart) {
      out.push(replaceMathInProse(text.slice(proseStart, end)))
    }
  }

  while (i < len) {
    // Check for fenced code blocks starting at the beginning of a line (up to 3 leading spaces).
    if (atLineStart) {
      const lineEnd = text.indexOf('\n', i)
      const nextLineStart = lineEnd === -1 ? len : lineEnd + 1
      const line = text.slice(i, lineEnd === -1 ? len : lineEnd)
      const openMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
      if (openMatch && openMatch[1]) {
        const marker = openMatch[1]
        const fenceChar = marker[0] === '~' ? '~' : '`'
        const fenceLen = marker.length
        const info = line.slice(openMatch[0].length)
        if (fenceChar !== '`' || !info.includes('`')) {
          flushProse(i)
          let cursor = nextLineStart
          while (cursor < len) {
            const closeLineEnd = text.indexOf('\n', cursor)
            const closeNextStart = closeLineEnd === -1 ? len : closeLineEnd + 1
            const closeLine = text.slice(cursor, closeLineEnd === -1 ? len : closeLineEnd)
            const closeMatch = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(closeLine)
            cursor = closeNextStart
            if (
              closeMatch &&
              closeMatch[1] &&
              closeMatch[1][0] === fenceChar &&
              closeMatch[1].length >= fenceLen
            ) {
              break
            }
          }
          out.push(text.slice(i, cursor))
          i = cursor
          proseStart = cursor
          atLineStart = true
          continue
        }
      }
    }

    const ch = text[i]
    if (ch === '`') {
      let tickCount = 1
      while (i + tickCount < len && text[i + tickCount] === '`') {
        tickCount += 1
      }
      const closeEnd = findMatchingBackticks(text, i + tickCount, tickCount)
      if (closeEnd !== -1) {
        flushProse(i)
        out.push(text.slice(i, closeEnd))
        atLineStart = text[closeEnd - 1] === '\n'
        i = closeEnd
        proseStart = closeEnd
        continue
      }
      i += tickCount
      atLineStart = false
      continue
    }

    atLineStart = ch === '\n'
    i += 1
  }

  flushProse(len)
  return { text: out.join(''), placeholders }
}

function findMatchingBackticks(text: string, searchFrom: number, count: number): number {
  let pos = searchFrom
  const len = text.length
  while (pos < len) {
    if (text[pos] === '`') {
      let run = 1
      while (pos + run < len && text[pos + run] === '`') {
        run += 1
      }
      if (run === count) {
        return pos + run
      }
      pos += run
      continue
    }
    pos += 1
  }
  return -1
}

function wrapHtmlTables(safeHtml: string, unstyled: boolean): string {
  if (!safeHtml.includes('<table')) {
    return safeHtml
  }
  const openWrap = unstyled
    ? '<div data-slot="notebook-table-wrap">'
    : '<div data-slot="notebook-table-wrap" class="kumi-notebook-table-wrap">'
  const out: string[] = []
  let tableDepth = 0
  let pos = 0
  const len = safeHtml.length

  while (pos < len) {
    const lt = safeHtml.indexOf('<', pos)
    if (lt === -1) {
      out.push(safeHtml.slice(pos))
      break
    }
    if (lt > pos) {
      out.push(safeHtml.slice(pos, lt))
    }
    const gt = safeHtml.indexOf('>', lt + 1)
    if (gt === -1) {
      out.push(safeHtml.slice(lt))
      break
    }
    const tag = safeHtml.slice(lt, gt + 1)
    if (/^<table(?=[\s>])/.test(tag)) {
      if (tableDepth === 0) {
        out.push(openWrap)
      }
      tableDepth += 1
      out.push(tag)
    } else if (/^<\/table\s*>$/.test(tag)) {
      out.push(tag)
      if (tableDepth > 0) {
        tableDepth -= 1
        if (tableDepth === 0) {
          out.push('</div>')
        }
      }
    } else {
      out.push(tag)
    }
    pos = gt + 1
  }

  if (tableDepth > 0) {
    out.push('</div>')
  }

  return out.join('')
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeFormatJson(value: unknown): string | null {
  try {
    const formatted = JSON.stringify(value, null, 2)
    return typeof formatted === 'string' ? formatted : null
  } catch {
    // Why: Avoid crashing rich output rendering if a host-provided JSON value cannot be serialized.
    return null
  }
}

function mergeNotebookViewerLabels(
  overrides?: Partial<NotebookViewerLabels>
): NotebookViewerLabels {
  if (!overrides) {
    return DEFAULT_NOTEBOOK_VIEWER_LABELS
  }
  return {
    showSource: overrides.showSource ?? DEFAULT_NOTEBOOK_VIEWER_LABELS.showSource,
    showRendered: overrides.showRendered ?? DEFAULT_NOTEBOOK_VIEWER_LABELS.showRendered,
    errorOutput: overrides.errorOutput ?? DEFAULT_NOTEBOOK_VIEWER_LABELS.errorOutput,
    emptyNotebook: overrides.emptyNotebook ?? DEFAULT_NOTEBOOK_VIEWER_LABELS.emptyNotebook,
    svgOutputAlt: overrides.svgOutputAlt ?? DEFAULT_NOTEBOOK_VIEWER_LABELS.svgOutputAlt,
    imageOutputAlt: overrides.imageOutputAlt ?? DEFAULT_NOTEBOOK_VIEWER_LABELS.imageOutputAlt,
    inputPrompt: overrides.inputPrompt ?? DEFAULT_NOTEBOOK_VIEWER_LABELS.inputPrompt,
    outputPrompt: overrides.outputPrompt ?? DEFAULT_NOTEBOOK_VIEWER_LABELS.outputPrompt
  }
}

function parseNotebookJson(rawText: string): ParsedNotebook {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err)
    throw new Error(`Invalid Jupyter notebook JSON: ${detail}`, { cause: err })
  }

  if (!isPlainRecord(parsed)) {
    throw new Error('Invalid Jupyter notebook: root value must be a JSON object.')
  }

  if (
    parsed.nbformat !== undefined &&
    (typeof parsed.nbformat !== 'number' ||
      !Number.isInteger(parsed.nbformat) ||
      parsed.nbformat < 1)
  ) {
    throw new Error('Invalid Jupyter notebook: "nbformat" must be a positive integer.')
  }

  if (!Array.isArray(parsed.cells)) {
    throw new Error('Invalid Jupyter notebook: missing "cells" array.')
  }

  const language = extractNotebookLanguage(parsed.metadata)
  const nbformat = typeof parsed.nbformat === 'number' ? parsed.nbformat : undefined

  const cells: ParsedNotebookCell[] = []
  for (let i = 0; i < parsed.cells.length; i += 1) {
    const rawCell = parsed.cells[i]
    if (!isPlainRecord(rawCell)) {
      continue
    }
    const rawType = rawCell.cell_type
    const cellType: 'markdown' | 'code' | 'raw' =
      rawType === 'markdown' || rawType === 'code' || rawType === 'raw' ? rawType : 'raw'
    const id = typeof rawCell.id === 'string' && rawCell.id.length > 0 ? rawCell.id : `cell-${i}`
    const source = normalizeNbString(rawCell.source)
    const executionCount =
      typeof rawCell.execution_count === 'number' ? rawCell.execution_count : null
    const outputs = parseCellOutputs(rawCell.outputs)
    cells.push({ id, cellType, source, executionCount, outputs })
  }

  return { language, nbformat, cells }
}

function parseCellOutputs(rawOutputs: unknown): readonly ParsedNotebookOutput[] {
  if (!Array.isArray(rawOutputs)) {
    return []
  }
  const outputs: ParsedNotebookOutput[] = []
  for (const item of rawOutputs) {
    if (!isPlainRecord(item)) continue
    const type = item.output_type
    if (type === 'stream') {
      outputs.push({
        outputType: 'stream',
        name: typeof item.name === 'string' ? item.name : 'stdout',
        text: normalizeNbString(item.text)
      })
    } else if (type === 'error') {
      const traceback = Array.isArray(item.traceback)
        ? item.traceback.filter((line): line is string => typeof line === 'string')
        : []
      outputs.push({
        outputType: 'error',
        ename: typeof item.ename === 'string' ? item.ename : 'Error',
        evalue: typeof item.evalue === 'string' ? item.evalue : '',
        traceback
      })
    } else if ((type === 'execute_result' || type === 'display_data') && isPlainRecord(item.data)) {
      outputs.push({
        outputType: 'rich',
        executionCount: typeof item.execution_count === 'number' ? item.execution_count : null,
        data: item.data
      })
    }
  }
  return outputs
}

function extractNotebookLanguage(metadata: unknown): string {
  if (!isPlainRecord(metadata)) {
    return 'python'
  }
  if (isPlainRecord(metadata.language_info) && typeof metadata.language_info.name === 'string') {
    return metadata.language_info.name
  }
  if (isPlainRecord(metadata.kernelspec) && typeof metadata.kernelspec.language === 'string') {
    return metadata.kernelspec.language
  }
  return 'python'
}

function normalizeNbString(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string').join('')
  }
  return ''
}

function stripAnsi(input: string): string {
  if (!input.includes('\u001b') && !input.includes('\u009b') && !input.includes('\u009d')) {
    return input
  }
  let result = ''
  let i = 0
  const len = input.length
  while (i < len) {
    const ch = input.charCodeAt(i)
    // 7-bit ESC sequence: CSI (`ESC [`), OSC (`ESC ]`), or 2-byte ESC sequence.
    if (ch === 0x1b) {
      const next = i + 1 < len ? input.charCodeAt(i + 1) : -1
      if (next === 0x5b) {
        // CSI: ESC [ <parameter bytes 0x30-0x3F>* <intermediate bytes 0x20-0x2F>* <final byte 0x40-0x7E>
        i = skipCsiSequence(input, i + 2)
        continue
      }
      if (next === 0x5d) {
        // OSC: ESC ] ... terminated by BEL (0x07) or ST (ESC \)
        i = skipOscSequence(input, i + 2)
        continue
      }
      if (next >= 0x20 && next <= 0x2f) {
        let j = i + 2
        while (j < len && input.charCodeAt(j) >= 0x20 && input.charCodeAt(j) <= 0x2f) {
          j += 1
        }
        if (j < len && input.charCodeAt(j) >= 0x30 && input.charCodeAt(j) <= 0x7e) {
          j += 1
        }
        i = j
        continue
      }
      if (next >= 0x40 && next <= 0x5f) {
        i += 2
        continue
      }
      i += 1
      continue
    }
    // 8-bit C1 CSI (0x9B) and OSC (0x9D).
    if (ch === 0x9b) {
      i = skipCsiSequence(input, i + 1)
      continue
    }
    if (ch === 0x9d) {
      i = skipOscSequence(input, i + 1)
      continue
    }
    result += input[i] ?? ''
    i += 1
  }
  return result
}

function skipCsiSequence(input: string, start: number): number {
  let j = start
  const len = input.length
  while (j < len) {
    const code = input.charCodeAt(j)
    if (code >= 0x30 && code <= 0x3f) {
      j += 1
      continue
    }
    break
  }
  while (j < len) {
    const code = input.charCodeAt(j)
    if (code >= 0x20 && code <= 0x2f) {
      j += 1
      continue
    }
    break
  }
  if (j < len) {
    const finalCode = input.charCodeAt(j)
    if (finalCode >= 0x40 && finalCode <= 0x7e) {
      j += 1
    }
  }
  return j
}

function skipOscSequence(input: string, start: number): number {
  let j = start
  const len = input.length
  while (j < len) {
    const code = input.charCodeAt(j)
    if (code === 0x07 || code === 0x9c) {
      return j + 1
    }
    if (code === 0x1b && j + 1 < len && input.charCodeAt(j + 1) === 0x5c) {
      return j + 2
    }
    j += 1
  }
  return len
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function highlightNotebookTextNodes(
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

function clearNotebookHighlightMarks(marks: readonly HTMLElement[]): void {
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

function renderNotebookFindText(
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
        key={`nf-${hit}-${idx}`}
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
