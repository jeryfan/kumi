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
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResolvedSource,
  type ViewerResource,
  type ViewerToolbarAction
} from '../viewer/index.js'

export interface NotebookViewerOptions {
  /** Optional Markdown-to-HTML renderer for Markdown cells (output is always sanitized with sanitizeMarkdownHtml). */
  readonly renderMarkdown?: (markdown: string) => string
  /** Optional math renderer for inline `$...$` and display `$$...$$` expressions inside Markdown cells. */
  readonly renderMath?: (expression: string, displayMode: boolean) => string
  /** Optional code highlighter returning HTML for code cells (output is always sanitized with sanitizeHtml). */
  readonly highlightCode?: (code: string, lang: string) => string
  /** Default display mode: rendered notebook or raw `.ipynb` JSON source (defaults to `'rendered'`). */
  readonly defaultViewMode?: 'rendered' | 'source'
}

export interface NotebookViewerProps extends StandaloneViewerProps, NotebookViewerOptions {}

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
  defaultViewMode = 'rendered',
  ...viewerProps
}: NotebookViewerProps): ReactNode {
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'application/x-ipynb+json',
      extension: 'ipynb',
      size,
      source
    }),
    [name, size, source]
  )

  const options = useMemo<NotebookViewerOptions>(
    () => ({
      renderMarkdown,
      renderMath,
      highlightCode,
      defaultViewMode
    }),
    [defaultViewMode, highlightCode, renderMarkdown, renderMath]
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
      <FileViewer {...viewerProps} resource={resource} registry={registry} />
    </NotebookStandaloneOptionsContext.Provider>
  )
}

/**
 * Internal Notebook document body rendered inside FileViewer (used by both NotebookViewer and notebookViewerPlugin).
 */
export function NotebookDocument({ context, options }: NotebookDocumentProps): ReactNode {
  const { resolvedSource, findQuery, findCaseSensitive, unstyled } = context
  const [viewMode, setViewMode] = useState<'rendered' | 'source'>(
    options?.defaultViewMode ?? 'rendered'
  )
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
      setLoaded({ source: resolvedSource, rawText: resolvedSource.text })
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

  const isCurrent = loaded !== null && loaded.source === resolvedSource
  const loadError = isCurrent ? loaded.error : undefined
  const rawText = isCurrent ? loaded.rawText : ''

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

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'notebook-toggle-source',
        label: viewMode === 'source' ? 'Show rendered notebook' : 'Show notebook JSON',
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

  const searchCorpus = useMemo(() => {
    if (viewMode === 'source' || !parsedResult.notebook) {
      return rawText
    }
    return parsedResult.notebook.cells.map((cell) => cell.source).join('\n')
  }, [parsedResult.notebook, rawText, viewMode])

  const matchCount = useMemo(
    () => countMatches(searchCorpus, findQuery, findCaseSensitive),
    [findCaseSensitive, findQuery, searchCorpus]
  )

  useEffect(() => {
    setActiveMatchIdx(0)
  }, [findCaseSensitive, findQuery, searchCorpus])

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

  // Highlight matching text nodes across rendered cells or raw JSON source using TreeWalker.
  useEffect(() => {
    if (!isCurrent || effectiveError || findQuery.length === 0) return
    const container = containerRef.current
    if (!container) return
    const marks = highlightNotebookTextNodes(container, findQuery, findCaseSensitive, unstyled)
    return () => {
      clearNotebookHighlightMarks(marks)
    }
  }, [
    effectiveError,
    findCaseSensitive,
    findQuery,
    isCurrent,
    parsedResult.notebook,
    rawText,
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
    parsedResult.notebook,
    rawText,
    viewMode
  ])

  if (!isCurrent || effectiveError || !parsedResult.notebook) {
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
          <code>{rawText}</code>
        </pre>
      </div>
    )
  }

  const { notebook } = parsedResult

  return (
    <div
      ref={containerRef}
      data-slot="notebook-viewer"
      className={cx(!unstyled && 'kumi-notebook-viewer') || undefined}
    >
      <div className={cx(!unstyled && 'kumi-notebook-cells') || undefined}>
        {notebook.cells.map((cell, index) => (
          <NotebookCellView
            key={cell.id || `cell-${index}`}
            cell={cell}
            language={notebook.language}
            options={options}
            unstyled={unstyled}
          />
        ))}
      </div>
    </div>
  )
}

interface NotebookCellViewProps {
  readonly cell: ParsedNotebookCell
  readonly language: string
  readonly options?: NotebookViewerOptions
  readonly unstyled: boolean
}

function NotebookCellView({ cell, language, options, unstyled }: NotebookCellViewProps): ReactNode {
  if (cell.cellType === 'markdown') {
    const renderedHtml = renderNotebookMarkdown(cell.source, options)
    return (
      <section
        data-cell-type="markdown"
        className={
          cx(!unstyled && 'kumi-notebook-cell', !unstyled && 'kumi-notebook-cell-markdown') ||
          undefined
        }
      >
        {renderedHtml !== null ? (
          <div
            className={cx(!unstyled && 'kumi-notebook-markdown') || undefined}
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        ) : (
          <div className={cx(!unstyled && 'kumi-notebook-markdown-plain') || undefined}>
            {cell.source}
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
          <code>{cell.source}</code>
        </pre>
      </section>
    )
  }

  const highlightedCode = options?.highlightCode
    ? sanitizeHtml(options.highlightCode(cell.source, language))
    : null
  const promptText = cell.executionCount !== null ? `In [${cell.executionCount}]:` : 'In [ ]:'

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
          {highlightedCode !== null ? (
            <code dangerouslySetInnerHTML={{ __html: highlightedCode }} />
          ) : (
            <code>{cell.source}</code>
          )}
        </pre>
      </div>

      {cell.outputs.length > 0 ? (
        <div className={cx(!unstyled && 'kumi-notebook-outputs') || undefined}>
          {cell.outputs.map((output, idx) => (
            <NotebookOutputView key={idx} output={output} options={options} unstyled={unstyled} />
          ))}
        </div>
      ) : null}
    </section>
  )
}

interface NotebookOutputViewProps {
  readonly output: ParsedNotebookOutput
  readonly options?: NotebookViewerOptions
  readonly unstyled: boolean
}

function NotebookOutputView({ output, options, unstyled }: NotebookOutputViewProps): ReactNode {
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
          {stripAnsi(output.text)}
        </pre>
      </div>
    )
  }

  if (output.outputType === 'error') {
    const trace = output.traceback.map(stripAnsi).join('\n')
    return (
      <div
        role="alert"
        data-output-type="error"
        className={
          cx(!unstyled && 'kumi-notebook-output', !unstyled && 'kumi-notebook-output-error') ||
          undefined
        }
      >
        <div className={cx(!unstyled && 'kumi-notebook-error-header') || undefined}>
          {`${output.ename}: ${output.evalue}`}
        </div>
        {trace.length > 0 ? (
          <pre className={cx(!unstyled && 'kumi-notebook-output-pre') || undefined}>{trace}</pre>
        ) : null}
      </div>
    )
  }

  const { data, executionCount } = output
  const outPrompt = executionCount !== null ? `Out[${executionCount}]:` : ''

  return (
    <div data-output-type="rich" className={cx(!unstyled && 'kumi-notebook-output') || undefined}>
      {outPrompt ? (
        <span className={cx(!unstyled && 'kumi-notebook-prompt') || undefined}>{outPrompt}</span>
      ) : null}
      <div className={cx(!unstyled && 'kumi-notebook-output-body') || undefined}>
        <NotebookMimeBundle data={data} options={options} unstyled={unstyled} />
      </div>
    </div>
  )
}

interface NotebookMimeBundleProps {
  readonly data: Readonly<Record<string, unknown>>
  readonly options?: NotebookViewerOptions
  readonly unstyled: boolean
}

function NotebookMimeBundle({ data, options, unstyled }: NotebookMimeBundleProps): ReactNode {
  // 1. SVG output MUST be isolated inside <img> via managed ObjectURL (never inline DOM).
  if (Object.hasOwn(data, 'image/svg+xml')) {
    const svgText = normalizeNbString(data['image/svg+xml'])
    if (svgText.length > 0) {
      return <IsolatedSvgOutput svg={svgText} unstyled={unstyled} />
    }
  }

  // 2. Bitmap image outputs validated via isSafeViewerUrl.
  const bitmapMimes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
  for (const mime of bitmapMimes) {
    if (Object.hasOwn(data, mime)) {
      const rawB64 = normalizeNbString(data[mime]).replace(/\s+/g, '')
      if (rawB64.length > 0) {
        const dataUri = `data:${mime};base64,${rawB64}`
        if (isSafeViewerUrl(dataUri)) {
          return (
            <img
              src={dataUri}
              alt={`Notebook ${mime} output`}
              className={cx(!unstyled && 'kumi-notebook-output-img') || undefined}
            />
          )
        }
      }
    }
  }

  // 3. Untrusted text/html output MUST be sanitized via sanitizeHtml before insertion.
  if (Object.hasOwn(data, 'text/html')) {
    const rawHtml = normalizeNbString(data['text/html'])
    const safeHtml = sanitizeHtml(rawHtml)
    return (
      <div
        data-output-mime="text/html"
        className={cx(!unstyled && 'kumi-notebook-output-html') || undefined}
        dangerouslySetInnerHTML={{ __html: safeHtml }}
      />
    )
  }

  // 4. Markdown output (optional callback + sanitizeMarkdownHtml).
  if (Object.hasOwn(data, 'text/markdown')) {
    const rawMd = normalizeNbString(data['text/markdown'])
    const html = renderNotebookMarkdown(rawMd, options)
    if (html !== null) {
      return (
        <div
          data-output-mime="text/markdown"
          className={cx(!unstyled && 'kumi-notebook-markdown') || undefined}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )
    }
    return <pre className={cx(!unstyled && 'kumi-notebook-output-pre') || undefined}>{rawMd}</pre>
  }

  // 5. JSON output.
  if (Object.hasOwn(data, 'application/json')) {
    const formatted = JSON.stringify(data['application/json'], null, 2)
    return (
      <pre className={cx(!unstyled && 'kumi-notebook-output-pre') || undefined}>{formatted}</pre>
    )
  }

  // 6. Plain text fallback.
  if (Object.hasOwn(data, 'text/plain')) {
    const plain = normalizeNbString(data['text/plain'])
    return (
      <pre className={cx(!unstyled && 'kumi-notebook-output-pre') || undefined}>
        {stripAnsi(plain)}
      </pre>
    )
  }

  return null
}

function IsolatedSvgOutput({
  svg,
  unstyled
}: {
  readonly svg: string
  readonly unstyled: boolean
}): ReactNode {
  const svgSource = useMemo<ViewerResolvedSource>(() => ({ kind: 'text', text: svg }), [svg])
  const svgUrl = useManagedObjectUrl(svgSource, 'image/svg+xml')
  if (!svgUrl) {
    return null
  }
  return (
    <img
      src={svgUrl}
      alt="Notebook SVG output"
      data-output-mime="image/svg+xml"
      className={cx(!unstyled && 'kumi-notebook-output-img') || undefined}
    />
  )
}

function renderNotebookMarkdown(source: string, options?: NotebookViewerOptions): string | null {
  if (!options?.renderMarkdown && !options?.renderMath) {
    return null
  }
  const withMath = options.renderMath ? applyMathCallback(source, options.renderMath) : source
  const html = options.renderMarkdown ? options.renderMarkdown(withMath) : withMath
  return sanitizeMarkdownHtml(html)
}

function applyMathCallback(
  text: string,
  renderMath: (expression: string, displayMode: boolean) => string
): string {
  const replaceMathInProse = (prose: string): string => {
    if (!prose.includes('$')) return prose
    const afterBlock = prose.replace(/\$\$([\s\S]+?)\$\$/g, (_full, expr: string) =>
      sanitizeMarkdownHtml(renderMath(expr.trim(), true))
    )
    return afterBlock.replace(/\$(?!\$)([^\n$]+?)\$(?!\$)/g, (_full, expr: string) =>
      sanitizeMarkdownHtml(renderMath(expr.trim(), false))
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
  return out.join('')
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
  let result = ''
  let i = 0
  while (i < input.length) {
    if (input.charCodeAt(i) === 0x1b && input[i + 1] === '[') {
      let j = i + 2
      while (j < input.length) {
        const code = input.charCodeAt(j)
        if ((code >= 0x30 && code <= 0x39) || code === 0x3b) {
          j += 1
          continue
        }
        if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
          j += 1
        }
        break
      }
      i = j
      continue
    }
    result += input[i] ?? ''
    i += 1
  }
  return result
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

function countMatches(text: string, query: string, caseSensitive: boolean): number {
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
