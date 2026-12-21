// Built-in zero-dependency text/JSON/code viewer with line numbers, wrap toggle, find highlights, and large-text truncation.
import { ListOrdered, WrapText } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../../utils/index.js'
import { useViewerFindMatch, useViewerStatus, useViewerToolbarActions } from '../context.js'
import { sanitizeHtml } from '../sanitize.js'
import { isAbortError, readSourceAsText } from '../source.js'
import type { ViewerRenderContext, ViewerToolbarAction } from '../types.js'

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
  const { resource, resolvedSource, findQuery, findCaseSensitive, unstyled } = context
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

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'text-line-numbers',
        label: showLineNumbers ? 'Hide line numbers' : 'Show line numbers',
        icon: <ListOrdered size={15} />,
        active: showLineNumbers,
        onSelect: () => {
          setShowLineNumbers((prev) => !prev)
        }
      },
      {
        id: 'text-word-wrap',
        label: wordWrap ? 'Disable word wrap' : 'Enable word wrap',
        icon: <WrapText size={15} />,
        active: wordWrap,
        onSelect: () => {
          setWordWrap((prev) => !prev)
        }
      }
    ],
    [showLineNumbers, wordWrap]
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
  }, [clampedMatchIndex, matches.length])

  const language = inferCodeLanguage(resource.name, resource.extension)
  const highlightedLines = useMemo(() => {
    if (!highlightCode || findQuery.length > 0) {
      return null
    }
    const rawHtml = highlightCode(visibleText, language)
    return sanitizeHtml(rawHtml).split('\n')
  }, [findQuery.length, highlightCode, language, visibleText])

  const plainLines = useMemo(() => splitLinesWithOffsets(visibleText), [visibleText])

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
            {`Showing first ${maxCharacters.toLocaleString()} of ${fullText.length.toLocaleString()} characters.`}
          </span>
          <button
            type="button"
            className={cx(!unstyled && 'kumi-viewer-action-btn') || undefined}
            onClick={() => {
              setExpanded(true)
            }}
          >
            Show full text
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
                    matches,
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

function renderHighlightedLine(
  lineText: string,
  lineStart: number,
  matches: readonly TextMatchRange[],
  activeMatchIndex: number,
  unstyled: boolean
): ReactNode {
  if (matches.length === 0) {
    return lineText.length > 0 ? lineText : '\u00A0'
  }
  const lineEnd = lineStart + lineText.length
  const nodes: ReactNode[] = []
  let cursor = lineStart

  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i]
    if (!match || match.end <= lineStart) continue
    if (match.start >= lineEnd) break

    const segStart = Math.max(match.start, lineStart)
    const segEnd = Math.min(match.end, lineEnd)
    if (segStart > cursor) {
      nodes.push(lineText.slice(cursor - lineStart, segStart - lineStart))
    }
    const isActive = i === activeMatchIndex
    nodes.push(
      <mark
        key={`${i}-${segStart}`}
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
