// Built-in zero-dependency text/JSON/code viewer with line numbers, wrap toggle, find highlights, and large-text truncation.
import { ListOrdered, WrapText } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../../utils/index.js'
import { useViewerFindMatch, useViewerStatus, useViewerToolbarActions } from '../context.js'
import { sanitizeHtml } from '../sanitize.js'
import { isAbortError, readSourceAsText } from '../source.js'
import {
  DEFAULT_FILE_VIEWER_LABELS,
  type ViewerRenderContext,
  type ViewerToolbarAction
} from '../types.js'

export interface TextViewerPluginOptions {
  readonly highlightCode?: (code: string, lang: string) => string
  readonly maxCharacters?: number
  readonly defaultLineNumbers?: boolean
  readonly defaultWordWrap?: boolean
}

export interface TextViewerProps {
  readonly context: ViewerRenderContext
  readonly options?: TextViewerPluginOptions
}

interface TextMatchRange {
  readonly start: number
  readonly end: number
}

const DEFAULT_MAX_CHARACTERS = 500_000

export function TextViewer({ context, options }: TextViewerProps): ReactNode {
  const { resource, resolvedSource, findQuery, findCaseSensitive, labels, unstyled } = context
  const maxCharacters = options?.maxCharacters ?? DEFAULT_MAX_CHARACTERS
  const highlightCode = options?.highlightCode

  const [showLineNumbers, setShowLineNumbers] = useState(options?.defaultLineNumbers ?? true)
  const [wordWrap, setWordWrap] = useState(options?.defaultWordWrap ?? false)
  const [expanded, setExpanded] = useState(false)
  const [activeMatchIndex, setActiveMatchIndex] = useState(0)

  const [loaded, setLoaded] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly text: string
    readonly error?: Error
  } | null>(() =>
    resolvedSource.kind === 'text' ? { source: resolvedSource, text: resolvedSource.text } : null
  )

  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setExpanded(false)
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
  const fullText = isCurrent ? loaded.text : ''

  useViewerStatus(loadError ? 'error' : isCurrent ? 'ready' : 'loading', loadError)

  const hideLineNumbersLabel = labels.hideLineNumbers ?? DEFAULT_FILE_VIEWER_LABELS.hideLineNumbers
  const showLineNumbersLabel = labels.showLineNumbers ?? DEFAULT_FILE_VIEWER_LABELS.showLineNumbers
  const disableWordWrapLabel = labels.disableWordWrap ?? DEFAULT_FILE_VIEWER_LABELS.disableWordWrap
  const enableWordWrapLabel = labels.enableWordWrap ?? DEFAULT_FILE_VIEWER_LABELS.enableWordWrap
  const formatTruncatedNotice =
    labels.truncatedTextNotice ?? DEFAULT_FILE_VIEWER_LABELS.truncatedTextNotice
  const showFullTextLabel = labels.showFullText ?? DEFAULT_FILE_VIEWER_LABELS.showFullText

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'text-line-numbers',
        label: showLineNumbers ? hideLineNumbersLabel : showLineNumbersLabel,
        icon: <ListOrdered size={15} />,
        active: showLineNumbers,
        onSelect: () => {
          setShowLineNumbers((prev) => !prev)
        }
      },
      {
        id: 'text-word-wrap',
        label: wordWrap ? disableWordWrapLabel : enableWordWrapLabel,
        icon: <WrapText size={15} />,
        active: wordWrap,
        onSelect: () => {
          setWordWrap((prev) => !prev)
        }
      }
    ],
    [
      disableWordWrapLabel,
      enableWordWrapLabel,
      hideLineNumbersLabel,
      showLineNumbers,
      showLineNumbersLabel,
      wordWrap
    ]
  )

  useViewerToolbarActions(toolbarActions)

  const isTruncated = !expanded && fullText.length > maxCharacters
  const visibleText = isTruncated ? fullText.slice(0, maxCharacters) : fullText

  const matches = useMemo(
    () => findAllMatches(visibleText, findQuery, findCaseSensitive),
    [findCaseSensitive, findQuery, visibleText]
  )

  useEffect(() => {
    setActiveMatchIndex(0)
  }, [findQuery, findCaseSensitive, visibleText])

  const clampedMatchIndex =
    matches.length > 0 ? ((activeMatchIndex % matches.length) + matches.length) % matches.length : 0

  const handleNextMatch = useCallback(() => {
    if (matches.length === 0) return
    setActiveMatchIndex((prev) => (prev + 1) % matches.length)
  }, [matches.length])

  const handlePreviousMatch = useCallback(() => {
    if (matches.length === 0) return
    setActiveMatchIndex((prev) => (prev - 1 + matches.length) % matches.length)
  }, [matches.length])

  useViewerFindMatch(
    findQuery.length > 0
      ? {
          currentIndex: matches.length > 0 ? clampedMatchIndex + 1 : 0,
          totalMatches: matches.length,
          onNext: handleNextMatch,
          onPrevious: handlePreviousMatch
        }
      : null
  )

  useEffect(() => {
    if (matches.length === 0) return
    const activeMark = containerRef.current?.querySelector('mark[data-active]')
    if (activeMark && typeof activeMark.scrollIntoView === 'function') {
      activeMark.scrollIntoView({ block: 'nearest' })
    }
  }, [clampedMatchIndex, matches])

  const language = inferCodeLanguage(resource.name, resource.extension)
  const highlightedLines = useMemo(() => {
    if (!highlightCode || findQuery.length > 0) {
      return null
    }
    try {
      const rawHtml = highlightCode(visibleText, language)
      return splitHighlightedHtmlLines(sanitizeHtml(rawHtml))
    } catch {
      // Why: Host-provided syntax highlighters may throw on unsupported grammars or malformed input; degrade gracefully to plain text lines.
      return null
    }
  }, [findQuery.length, highlightCode, language, visibleText])

  const plainLines = useMemo(() => splitLinesWithOffsets(visibleText), [visibleText])
  const matchesByLine = useMemo(
    () => groupMatchesByLine(plainLines, matches),
    [matches, plainLines]
  )

  if (!isCurrent || loadError) {
    return null
  }

  return (
    <div
      ref={containerRef}
      data-slot="text-viewer"
      data-wrap={wordWrap ? '' : undefined}
      className={
        cx(!unstyled && 'kumi-text-viewer', !unstyled && wordWrap && 'kumi-text-viewer-wrap') ||
        undefined
      }
    >
      {isTruncated ? (
        <div
          role="note"
          data-slot="truncation-notice"
          className={cx(!unstyled && 'kumi-text-truncation') || undefined}
        >
          <span>
            {formatTruncatedNotice(
              maxCharacters.toLocaleString(),
              fullText.length.toLocaleString()
            )}
          </span>
          <button
            type="button"
            className={cx(!unstyled && 'kumi-viewer-action-btn') || undefined}
            onClick={() => {
              setExpanded(true)
            }}
          >
            {showFullTextLabel}
          </button>
        </div>
      ) : null}

      <div className={cx(!unstyled && 'kumi-text-code-surface') || undefined}>
        {highlightedLines
          ? highlightedLines.map((lineHtml, idx) => (
              <div key={idx} className={cx(!unstyled && 'kumi-text-line') || undefined}>
                {showLineNumbers ? (
                  <span
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-text-gutter') || undefined}
                  >
                    {idx + 1}
                  </span>
                ) : null}
                <span
                  className={cx(!unstyled && 'kumi-text-content') || undefined}
                  dangerouslySetInnerHTML={{ __html: lineHtml.length > 0 ? lineHtml : ' ' }}
                />
              </div>
            ))
          : plainLines.map((line, idx) => (
              <div key={idx} className={cx(!unstyled && 'kumi-text-line') || undefined}>
                {showLineNumbers ? (
                  <span
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-text-gutter') || undefined}
                  >
                    {idx + 1}
                  </span>
                ) : null}
                <span className={cx(!unstyled && 'kumi-text-content') || undefined}>
                  {renderHighlightedLine(
                    line.text,
                    line.startOffset,
                    matchesByLine.get(idx),
                    clampedMatchIndex,
                    unstyled
                  )}
                </span>
              </div>
            ))}
      </div>
    </div>
  )
}

interface IndexedTextMatch {
  readonly index: number
  readonly start: number
  readonly end: number
}

function findAllMatches(
  text: string,
  query: string,
  caseSensitive: boolean
): readonly TextMatchRange[] {
  if (query.length === 0 || text.length === 0) {
    return []
  }
  const haystack = caseSensitive ? text : text.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  const ranges: TextMatchRange[] = []
  let pos = 0
  while (pos <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, pos)
    if (idx === -1) break
    ranges.push({ start: idx, end: idx + needle.length })
    pos = idx + needle.length
  }
  return ranges
}

function splitLinesWithOffsets(
  text: string
): ReadonlyArray<{ readonly text: string; readonly startOffset: number }> {
  const rawLines = text.split('\n')
  const result: Array<{ readonly text: string; readonly startOffset: number }> = []
  let offset = 0
  for (const line of rawLines) {
    result.push({ text: line, startOffset: offset })
    offset += line.length + 1
  }
  return result
}

function groupMatchesByLine(
  lines: ReadonlyArray<{ readonly text: string; readonly startOffset: number }>,
  matches: readonly TextMatchRange[]
): ReadonlyMap<number, readonly IndexedTextMatch[]> {
  const grouped = new Map<number, IndexedTextMatch[]>()
  if (matches.length === 0 || lines.length === 0) {
    return grouped
  }
  let matchCursor = 0

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx]
    if (!line) continue
    const lineStart = line.startOffset
    const lineEnd = lineStart + line.text.length

    while (matchCursor < matches.length) {
      const m = matches[matchCursor]
      if (m && m.end <= lineStart) {
        matchCursor += 1
      } else {
        break
      }
    }

    let scan = matchCursor
    let lineMatches: IndexedTextMatch[] | undefined
    while (scan < matches.length) {
      const m = matches[scan]
      if (!m || m.start >= lineEnd) {
        break
      }
      if (!lineMatches) {
        lineMatches = []
      }
      lineMatches.push({ index: scan, start: m.start, end: m.end })
      if (m.end <= lineEnd) {
        matchCursor = scan + 1
      }
      scan += 1
    }

    if (lineMatches) {
      grouped.set(lineIdx, lineMatches)
    }
  }

  return grouped
}

function renderHighlightedLine(
  lineText: string,
  lineStart: number,
  lineMatches: readonly IndexedTextMatch[] | undefined,
  activeMatchIndex: number,
  unstyled: boolean
): ReactNode {
  if (!lineMatches || lineMatches.length === 0) {
    return lineText.length > 0 ? lineText : '\u00A0'
  }
  const lineEnd = lineStart + lineText.length
  const nodes: ReactNode[] = []
  let cursor = lineStart

  for (const match of lineMatches) {
    const segStart = Math.max(match.start, lineStart)
    const segEnd = Math.min(match.end, lineEnd)
    if (segStart > cursor) {
      nodes.push(lineText.slice(cursor - lineStart, segStart - lineStart))
    }
    const isActive = match.index === activeMatchIndex
    nodes.push(
      <mark
        key={`${match.index}-${segStart}`}
        data-active={isActive ? '' : undefined}
        className={cx(!unstyled && 'kumi-find-mark') || undefined}
      >
        {lineText.slice(segStart - lineStart, segEnd - lineStart)}
      </mark>
    )
    cursor = segEnd
  }

  if (nodes.length === 0) {
    return lineText.length > 0 ? lineText : '\u00A0'
  }
  if (cursor < lineEnd) {
    nodes.push(lineText.slice(cursor - lineStart))
  }
  return nodes
}

function inferCodeLanguage(name: string, extension?: string): string {
  const rawExt = (extension ?? name.split('.').pop() ?? '').replace(/^\./, '').toLowerCase()
  return rawExt || 'text'
}

const HIGHLIGHT_VOID_TAGS = new Set(['br', 'hr', 'img', 'wbr', 'col', 'input'])

function splitHighlightedHtmlLines(html: string): readonly string[] {
  if (!html.includes('\n')) {
    return [html]
  }
  const lines: string[] = []
  const openTags: Array<{ readonly name: string; readonly openTag: string }> = []
  let current: string[] = []
  let pos = 0

  while (pos < html.length) {
    const ch = html[pos]
    if (ch === '<') {
      const tagEnd = findHtmlTagEnd(html, pos)
      if (tagEnd === -1) {
        current.push(html.slice(pos))
        break
      }
      const rawTag = html.slice(pos, tagEnd + 1)
      pos = tagEnd + 1
      const parsed = parseSimpleTagHeader(rawTag)
      if (parsed) {
        if (parsed.isClosing) {
          const idx = findLastOpenTagIndex(openTags, parsed.name)
          if (idx !== -1) {
            openTags.length = idx
          }
        } else if (!parsed.selfClosing && !HIGHLIGHT_VOID_TAGS.has(parsed.name)) {
          openTags.push({ name: parsed.name, openTag: rawTag })
        }
      }
      current.push(rawTag)
      continue
    }

    if (ch === '\n') {
      for (let i = openTags.length - 1; i >= 0; i -= 1) {
        const tag = openTags[i]
        if (tag) {
          current.push(`</${tag.name}>`)
        }
      }
      lines.push(current.join(''))
      current = openTags.map((tag) => tag.openTag)
      pos += 1
      continue
    }

    let next = pos + 1
    while (next < html.length && html[next] !== '<' && html[next] !== '\n') {
      next += 1
    }
    current.push(html.slice(pos, next))
    pos = next
  }

  lines.push(current.join(''))
  return lines
}

function findHtmlTagEnd(html: string, start: number): number {
  let quote: '"' | "'" | null = null
  for (let i = start + 1; i < html.length; i += 1) {
    const ch = html[i]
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

function parseSimpleTagHeader(
  rawTag: string
): { readonly name: string; readonly isClosing: boolean; readonly selfClosing: boolean } | null {
  const match = /^<(\/)?\s*([a-zA-Z][a-zA-Z0-9:-]*)/.exec(rawTag)
  if (!match?.[2]) {
    return null
  }
  return {
    name: match[2].toLowerCase(),
    isClosing: Boolean(match[1]),
    selfClosing: rawTag.endsWith('/>')
  }
}

function findLastOpenTagIndex(
  stack: ReadonlyArray<{ readonly name: string }>,
  name: string
): number {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i]?.name === name) {
      return i
    }
  }
  return -1
}
