'use client'
// Internal-only fallback Markdown and fenced code block renderer for @jeryfan/kumi/ai (not publicly exported).
import { Check, Copy, WrapText } from 'lucide-react'
import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { copyTextToClipboard } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import { findEntityToken, InlineEntityChip } from './inlineEntities.js'
import type { AgentInlineEntity, AgentMessage } from './types.js'
import {
  parseHighlightedCodeHtml,
  sanitizeExternalUrl,
  type SafeHighlightNode
} from './urlSafety.js'

export interface FallbackMarkdownProps {
  readonly text: string
  readonly message: AgentMessage
  readonly highlightCode?: (code: string, lang: string) => string
  readonly onEntityClick?: (entity: AgentInlineEntity, message: AgentMessage) => void
  readonly renderEntityChip?: (entity: AgentInlineEntity, message: AgentMessage) => ReactNode
  readonly entityChipClassName?: string
  readonly copyLabel: string
  readonly copiedLabel: string
  readonly wrapLabel: string
  readonly unwrapLabel: string
  readonly codeDefaultLanguage: string
  readonly streaming: boolean
  readonly unstyled: boolean
}

interface InlineEntityRenderContext {
  readonly message: AgentMessage
  readonly onEntityClick?: (entity: AgentInlineEntity, message: AgentMessage) => void
  readonly renderEntityChip?: (entity: AgentInlineEntity, message: AgentMessage) => ReactNode
  readonly entityChipClassName?: string
}

interface TextSegment {
  readonly kind: 'prose' | 'code'
  readonly text: string
  readonly lang?: string
}

type ProseBlock =
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3 | 4; readonly text: string }
  | { readonly kind: 'blockquote'; readonly paragraphs: readonly string[] }
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'ul'; readonly items: readonly string[] }
  | { readonly kind: 'ol'; readonly items: readonly string[] }

type RenderedSegment =
  | { readonly kind: 'code'; readonly text: string; readonly lang?: string }
  | { readonly kind: 'prose'; readonly blocks: readonly ProseBlock[] }

const HEADING_TAGS = { 1: 'h1', 2: 'h2', 3: 'h3', 4: 'h4' } as const

export function FallbackMarkdown({
  text,
  message,
  highlightCode,
  onEntityClick,
  renderEntityChip,
  entityChipClassName,
  copyLabel,
  copiedLabel,
  wrapLabel,
  unwrapLabel,
  codeDefaultLanguage,
  streaming,
  unstyled
}: FallbackMarkdownProps): ReactNode {
  const renderedSegments = useMemo<readonly RenderedSegment[]>(() => {
    const out: RenderedSegment[] = []
    for (const seg of parseCodeFences(text)) {
      if (seg.kind === 'code') {
        out.push({ kind: 'code', lang: seg.lang, text: seg.text })
      } else {
        const blocks = parseProseBlocks(seg.text)
        if (blocks.length > 0) {
          out.push({ kind: 'prose', blocks })
        }
      }
    }
    return out
  }, [text])

  const entityContext: InlineEntityRenderContext = {
    message,
    onEntityClick,
    renderEntityChip,
    entityChipClassName
  }

  const caretNode = streaming ? (
    <span className={cx(!unstyled && 'kumi-ai-caret') || undefined} aria-hidden="true" />
  ) : null

  return (
    <div className={cx(!unstyled && 'kumi-ai-prose') || undefined}>
      {renderedSegments.length === 0 && caretNode ? (
        <p className={cx(!unstyled && 'kumi-ai-paragraph') || undefined}>{caretNode}</p>
      ) : null}

      {renderedSegments.map((segment, segIdx) => {
        const isLastSegment = segIdx === renderedSegments.length - 1

        if (segment.kind === 'code') {
          return (
            <FencedCodeBlock
              key={`code-${segIdx}`}
              segmentIndex={segIdx}
              code={segment.text}
              lang={segment.lang}
              highlightCode={highlightCode}
              copyLabel={copyLabel}
              copiedLabel={copiedLabel}
              wrapLabel={wrapLabel}
              unwrapLabel={unwrapLabel}
              codeDefaultLanguage={codeDefaultLanguage}
              showCaret={isLastSegment && streaming}
              unstyled={unstyled}
            />
          )
        }

        return (
          <Fragment key={`prose-${segIdx}`}>
            {segment.blocks.map((block, bIdx) => {
              const isLastBlock = isLastSegment && bIdx === segment.blocks.length - 1
              if (block.kind === 'heading') {
                const HeadingTag = HEADING_TAGS[block.level]
                return (
                  <HeadingTag
                    key={`h-${bIdx}`}
                    data-level={block.level}
                    className={cx(!unstyled && 'kumi-ai-heading') || undefined}
                  >
                    {renderInlineFormatting(
                      block.text,
                      unstyled,
                      entityContext,
                      `h-${segIdx}-${bIdx}`
                    )}
                    {isLastBlock ? caretNode : null}
                  </HeadingTag>
                )
              }

              if (block.kind === 'blockquote') {
                return (
                  <blockquote
                    key={`bq-${bIdx}`}
                    className={cx(!unstyled && 'kumi-ai-blockquote') || undefined}
                  >
                    {block.paragraphs.map((para, pIdx) => {
                      const isLastPara = isLastBlock && pIdx === block.paragraphs.length - 1
                      return (
                        <p
                          key={`bqp-${pIdx}`}
                          className={cx(!unstyled && 'kumi-ai-paragraph') || undefined}
                        >
                          {renderInlineFormatting(
                            para,
                            unstyled,
                            entityContext,
                            `bq-${segIdx}-${bIdx}-${pIdx}`
                          )}
                          {isLastPara ? caretNode : null}
                        </p>
                      )
                    })}
                  </blockquote>
                )
              }

              if (block.kind === 'paragraph') {
                return (
                  <p
                    key={`p-${bIdx}`}
                    className={cx(!unstyled && 'kumi-ai-paragraph') || undefined}
                  >
                    {renderInlineFormatting(
                      block.text,
                      unstyled,
                      entityContext,
                      `p-${segIdx}-${bIdx}`
                    )}
                    {isLastBlock ? caretNode : null}
                  </p>
                )
              }

              const ListTag = block.kind
              return (
                <ListTag key={`${block.kind}-${bIdx}`}>
                  {block.items.map((item, iIdx) => {
                    const isLastItem = isLastBlock && iIdx === block.items.length - 1
                    return (
                      <li key={`li-${iIdx}`}>
                        {renderInlineFormatting(
                          item,
                          unstyled,
                          entityContext,
                          `li-${segIdx}-${bIdx}-${iIdx}`
                        )}
                        {isLastItem ? caretNode : null}
                      </li>
                    )
                  })}
                </ListTag>
              )
            })}
          </Fragment>
        )
      })}
    </div>
  )
}

interface FencedCodeBlockProps {
  readonly segmentIndex: number
  readonly code: string
  readonly lang?: string
  readonly highlightCode?: (code: string, lang: string) => string
  readonly copyLabel: string
  readonly copiedLabel: string
  readonly wrapLabel: string
  readonly unwrapLabel: string
  readonly codeDefaultLanguage: string
  readonly showCaret: boolean
  readonly unstyled: boolean
}

const FencedCodeBlock = memo(function FencedCodeBlock({
  segmentIndex,
  code,
  lang,
  highlightCode,
  copyLabel,
  copiedLabel,
  wrapLabel,
  unwrapLabel,
  codeDefaultLanguage,
  showCaret,
  unstyled
}: FencedCodeBlockProps): ReactNode {
  const [copied, setCopied] = useState(false)
  const [wrapped, setWrapped] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const copyRequestIdRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    }
  }, [])

  const highlighted = useMemo(
    () => buildHighlightedNodes(code, lang, highlightCode),
    [code, lang, highlightCode]
  )

  const handleCopyCode = (): void => {
    const requestId = copyRequestIdRef.current + 1
    copyRequestIdRef.current = requestId
    void copyTextToClipboard(code).then((ok) => {
      if (!ok || !mountedRef.current || copyRequestIdRef.current !== requestId) {
        return
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      setCopied(true)
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        setCopied(false)
      }, 1500)
    })
  }

  return (
    <div className={cx(!unstyled && 'kumi-ai-fenced-code') || undefined}>
      <div className={cx(!unstyled && 'kumi-ai-fenced-head') || undefined}>
        <span className={cx(!unstyled && 'kumi-ai-fenced-lang') || undefined}>
          {lang ?? codeDefaultLanguage}
        </span>
        <div className={cx(!unstyled && 'kumi-ai-fenced-actions') || undefined}>
          <button
            type="button"
            aria-pressed={wrapped}
            aria-label={wrapLabel}
            title={wrapped ? unwrapLabel : wrapLabel}
            data-active={wrapped ? '' : undefined}
            className={cx(!unstyled && 'kumi-ai-inline-copy') || undefined}
            onClick={() => setWrapped((prev) => !prev)}
          >
            <WrapText size={11.5} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={copied ? copiedLabel : copyLabel}
            className={cx(!unstyled && 'kumi-ai-inline-copy') || undefined}
            onClick={handleCopyCode}
          >
            {copied ? (
              <Check size={11.5} aria-hidden="true" />
            ) : (
              <Copy size={11.5} aria-hidden="true" />
            )}
            <span>{copied ? copiedLabel : copyLabel}</span>
          </button>
        </div>
      </div>
      <pre
        data-wrap={wrapped ? '' : undefined}
        className={cx(!unstyled && 'kumi-ai-code-block') || undefined}
      >
        <code data-highlighted={highlighted ? '' : undefined}>
          {highlighted ? renderSafeHighlightNodes(highlighted, `hl-${segmentIndex}`) : code}
          {showCaret ? (
            <span className={cx(!unstyled && 'kumi-ai-caret') || undefined} aria-hidden="true" />
          ) : null}
        </code>
      </pre>
    </div>
  )
})

function parseCodeFences(input: string): readonly TextSegment[] {
  const lines = input.split(/\r?\n/)
  const segments: TextSegment[] = []
  let proseLines: string[] = []
  let inFence = false
  let fenceMarkerLen = 0
  let fenceLang: string | undefined
  let codeLines: string[] = []

  const flushProse = (): void => {
    if (proseLines.length > 0) {
      segments.push({ kind: 'prose', text: proseLines.join('\n') })
      proseLines = []
    }
  }

  const flushCode = (): void => {
    segments.push({
      kind: 'code',
      lang: fenceLang,
      text: codeLines.join('\n')
    })
    codeLines = []
    fenceLang = undefined
    fenceMarkerLen = 0
  }

  for (const line of lines) {
    if (!inFence) {
      const openMatch = /^\s{0,3}(`{3,})([^\n`]*)$/.exec(line)
      if (openMatch) {
        flushProse()
        inFence = true
        fenceMarkerLen = (openMatch[1] ?? '```').length
        const infoString = (openMatch[2] ?? '').trim()
        const firstToken = infoString.split(/\s+/)[0]
        fenceLang = firstToken && firstToken.length > 0 ? firstToken : undefined
        continue
      }
      proseLines.push(line)
    } else {
      const closeMatch = /^\s{0,3}(`{3,})\s*$/.exec(line)
      if (closeMatch && (closeMatch[1] ?? '').length >= fenceMarkerLen) {
        inFence = false
        flushCode()
        continue
      }
      codeLines.push(line)
    }
  }

  if (inFence) {
    flushCode()
  } else {
    flushProse()
  }

  return segments
}

const HEADING_RE = /^\s{0,3}(#{1,4})\s+(.+?)(?:\s+#+\s*)?$/
const BLOCKQUOTE_RE = /^\s{0,3}>\s?(.*)$/
const UNORDERED_LIST_RE = /^\s*(?:[-*•])\s+(.+)$/
const ORDERED_LIST_RE = /^\s*\d+\.\s+(.+)$/

function parseProseBlocks(prose: string): readonly ProseBlock[] {
  const lines = prose.split('\n')
  const blocks: ProseBlock[] = []
  let paragraphLines: string[] = []
  let blockquoteLines: string[] = []
  let listKind: 'ul' | 'ol' | null = null
  let listItems: string[] = []

  const flushParagraph = (): void => {
    if (paragraphLines.length > 0) {
      const text = paragraphLines.join('\n').trim()
      if (text.length > 0) {
        blocks.push({ kind: 'paragraph', text })
      }
      paragraphLines = []
    }
  }

  const flushBlockquote = (): void => {
    if (blockquoteLines.length === 0) return
    const paragraphs: string[] = []
    let current: string[] = []
    for (const qLine of blockquoteLines) {
      if (qLine.trim().length === 0) {
        if (current.length > 0) {
          paragraphs.push(current.join('\n').trim())
          current = []
        }
      } else {
        current.push(qLine)
      }
    }
    if (current.length > 0) {
      paragraphs.push(current.join('\n').trim())
    }
    if (paragraphs.length > 0) {
      blocks.push({ kind: 'blockquote', paragraphs })
    }
    blockquoteLines = []
  }

  const flushList = (): void => {
    if (listKind && listItems.length > 0) {
      blocks.push({ kind: listKind, items: listItems })
    }
    listKind = null
    listItems = []
  }

  for (const line of lines) {
    if (line.trim().length === 0) {
      flushParagraph()
      flushBlockquote()
      flushList()
      continue
    }

    const headingMatch = HEADING_RE.exec(line)
    if (headingMatch) {
      flushParagraph()
      flushBlockquote()
      flushList()
      const hashes = headingMatch[1]?.length ?? 1
      const level = hashes === 1 ? 1 : hashes === 2 ? 2 : hashes === 3 ? 3 : 4
      const text = (headingMatch[2] ?? '').trim()
      if (text.length > 0) {
        blocks.push({ kind: 'heading', level, text })
      }
      continue
    }

    const quoteMatch = BLOCKQUOTE_RE.exec(line)
    if (quoteMatch) {
      flushParagraph()
      flushList()
      blockquoteLines.push(quoteMatch[1] ?? '')
      continue
    }

    const ulMatch = UNORDERED_LIST_RE.exec(line)
    if (ulMatch) {
      flushParagraph()
      flushBlockquote()
      if (listKind !== 'ul') {
        flushList()
        listKind = 'ul'
      }
      listItems.push(ulMatch[1] ?? '')
      continue
    }

    const olMatch = ORDERED_LIST_RE.exec(line)
    if (olMatch) {
      flushParagraph()
      flushBlockquote()
      if (listKind !== 'ol') {
        flushList()
        listKind = 'ol'
      }
      listItems.push(olMatch[1] ?? '')
      continue
    }

    flushBlockquote()
    flushList()
    paragraphLines.push(line)
  }

  flushParagraph()
  flushBlockquote()
  flushList()
  return blocks
}

function buildHighlightedNodes(
  code: string,
  lang: string | undefined,
  highlightCode: ((code: string, lang: string) => string) | undefined
): readonly SafeHighlightNode[] | null {
  if (!highlightCode) return null
  try {
    const html = highlightCode(code, lang ?? '')
    if (typeof html !== 'string' || html.length === 0) return null
    return parseHighlightedCodeHtml(html)
  } catch {
    // Why: Faulty host highlighters must never break thread rendering; fall back to plain escaped text.
    return null
  }
}

function renderSafeHighlightNodes(
  nodes: readonly SafeHighlightNode[],
  keyPrefix: string
): ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`
    if (node.type === 'text') {
      return <Fragment key={key}>{node.text}</Fragment>
    }
    if (node.tag === 'br') {
      return <br key={key} />
    }
    const Tag = node.tag
    return (
      <Tag key={key} className={node.className} {...node.dataAttrs}>
        {renderSafeHighlightNodes(node.children, key)}
      </Tag>
    )
  })
}

interface InlineFormatOptions {
  readonly allowBold: boolean
  readonly allowItalic: boolean
  readonly allowLinks: boolean
  readonly allowEntities: boolean
}

const DEFAULT_INLINE_OPTIONS: InlineFormatOptions = {
  allowBold: true,
  allowItalic: true,
  allowLinks: true,
  allowEntities: true
}

function renderInlineFormatting(
  text: string,
  unstyled: boolean,
  entityContext: InlineEntityRenderContext,
  keyPrefix = 'in',
  options: InlineFormatOptions = DEFAULT_INLINE_OPTIONS
): ReactNode {
  const nodes: ReactNode[] = []
  let pos = 0
  let keyIdx = 0

  while (pos < text.length) {
    const nextTick = text.indexOf('`', pos)
    const nextBracket = options.allowLinks || options.allowEntities ? text.indexOf('[', pos) : -1
    const nextStar = options.allowBold || options.allowItalic ? text.indexOf('*', pos) : -1

    let nextIdx = -1
    let kind: 'tick' | 'bracket' | 'star' | null = null
    if (nextTick !== -1) {
      nextIdx = nextTick
      kind = 'tick'
    }
    if (nextBracket !== -1 && (nextIdx === -1 || nextBracket < nextIdx)) {
      nextIdx = nextBracket
      kind = 'bracket'
    }
    if (nextStar !== -1 && (nextIdx === -1 || nextStar < nextIdx)) {
      nextIdx = nextStar
      kind = 'star'
    }

    if (kind === null || nextIdx === -1) {
      nodes.push(text.slice(pos))
      break
    }

    if (kind === 'tick') {
      const tickEnd = text.indexOf('`', nextIdx + 1)
      const nl = text.indexOf('\n', nextIdx + 1)
      if (tickEnd === -1 || (nl !== -1 && nl < tickEnd)) {
        nodes.push(text.slice(pos, nextIdx + 1))
        pos = nextIdx + 1
        continue
      }
      if (nextIdx > pos) {
        nodes.push(text.slice(pos, nextIdx))
      }
      const codeText = text.slice(nextIdx + 1, tickEnd)
      if (codeText.length === 0) {
        nodes.push('``')
      } else {
        nodes.push(
          <code
            key={`${keyPrefix}-ic-${keyIdx}`}
            className={cx(!unstyled && 'kumi-ai-inline-code') || undefined}
          >
            {codeText}
          </code>
        )
        keyIdx += 1
      }
      pos = tickEnd + 1
      continue
    }

    if (kind === 'bracket') {
      if (options.allowEntities && text[nextIdx + 1] === '[') {
        const entityMatch = findEntityToken(text, nextIdx)
        if (entityMatch) {
          if (nextIdx > pos) {
            nodes.push(text.slice(pos, nextIdx))
          }
          const childKey = `${keyPrefix}-ent-${keyIdx}`
          nodes.push(
            <InlineEntityChip
              key={childKey}
              entity={entityMatch.entity}
              message={entityContext.message}
              onEntityClick={entityContext.onEntityClick}
              renderEntityChip={entityContext.renderEntityChip}
              className={entityContext.entityChipClassName}
              unstyled={unstyled}
            />
          )
          keyIdx += 1
          pos = entityMatch.endIndex
          continue
        }
      }

      if (!options.allowLinks) {
        nodes.push(text.slice(pos, nextIdx + 1))
        pos = nextIdx + 1
        continue
      }

      const link = findLinkToken(text, nextIdx)
      if (!link) {
        nodes.push(text.slice(pos, nextIdx + 1))
        pos = nextIdx + 1
        continue
      }
      if (nextIdx > pos) {
        nodes.push(text.slice(pos, nextIdx))
      }
      const safeHref = sanitizeExternalUrl(link.rawUrl)
      const childKey = `${keyPrefix}-lk-${keyIdx}`
      const labelNodes = renderInlineFormatting(link.label, unstyled, entityContext, childKey, {
        ...options,
        allowLinks: false,
        allowEntities: false
      })
      if (safeHref) {
        nodes.push(
          <a
            key={childKey}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className={cx(!unstyled && 'kumi-ai-link') || undefined}
          >
            {labelNodes}
          </a>
        )
      } else {
        nodes.push(<Fragment key={childKey}>{labelNodes}</Fragment>)
      }
      keyIdx += 1
      pos = link.endIndex
      continue
    }

    // Star token: **bold** or *italic*
    const isDoubleStar = text[nextIdx + 1] === '*'
    if (isDoubleStar) {
      if (!options.allowBold) {
        nodes.push(text.slice(pos, nextIdx + 2))
        pos = nextIdx + 2
        continue
      }
      const boldEnd = findBoldClose(text, nextIdx + 2)
      if (boldEnd === -1 || boldEnd === nextIdx + 2) {
        nodes.push(text.slice(pos, nextIdx + 2))
        pos = nextIdx + 2
        continue
      }
      if (nextIdx > pos) {
        nodes.push(text.slice(pos, nextIdx))
      }
      const inner = text.slice(nextIdx + 2, boldEnd)
      const childKey = `${keyPrefix}-b-${keyIdx}`
      nodes.push(
        <strong key={childKey}>
          {renderInlineFormatting(inner, unstyled, entityContext, childKey, {
            ...options,
            allowBold: false
          })}
        </strong>
      )
      keyIdx += 1
      pos = boldEnd + 2
      continue
    }

    if (!options.allowItalic) {
      nodes.push(text.slice(pos, nextIdx + 1))
      pos = nextIdx + 1
      continue
    }
    const italicEnd = findItalicClose(text, nextIdx + 1)
    if (italicEnd === -1 || italicEnd === nextIdx + 1) {
      nodes.push(text.slice(pos, nextIdx + 1))
      pos = nextIdx + 1
      continue
    }
    if (nextIdx > pos) {
      nodes.push(text.slice(pos, nextIdx))
    }
    const inner = text.slice(nextIdx + 1, italicEnd)
    const childKey = `${keyPrefix}-em-${keyIdx}`
    nodes.push(
      <em key={childKey}>
        {renderInlineFormatting(inner, unstyled, entityContext, childKey, {
          ...options,
          allowItalic: false
        })}
      </em>
    )
    keyIdx += 1
    pos = italicEnd + 1
  }

  return nodes
}

function findLinkToken(
  text: string,
  from: number
): { readonly label: string; readonly rawUrl: string; readonly endIndex: number } | null {
  if (text[from] !== '[') return null
  let pos = from + 1
  let closeBracket = -1
  while (pos < text.length) {
    const ch = text[pos]
    if (ch === '\n' || ch === '[') return null
    if (ch === '`') {
      const tickEnd = text.indexOf('`', pos + 1)
      const nl = text.indexOf('\n', pos + 1)
      if (tickEnd !== -1 && (nl === -1 || tickEnd < nl)) {
        pos = tickEnd + 1
        continue
      }
    }
    if (ch === ']') {
      closeBracket = pos
      break
    }
    pos += 1
  }
  if (closeBracket <= from + 1 || text[closeBracket + 1] !== '(') return null

  const urlStart = closeBracket + 2
  let urlPos = urlStart
  let parenDepth = 0
  while (urlPos < text.length) {
    const ch = text[urlPos] ?? ''
    if (ch === '\n' || /\s/.test(ch)) return null
    if (ch === '(') {
      parenDepth += 1
    } else if (ch === ')') {
      if (parenDepth === 0) {
        const rawUrl = text.slice(urlStart, urlPos)
        if (rawUrl.length === 0) return null
        return {
          label: text.slice(from + 1, closeBracket),
          rawUrl,
          endIndex: urlPos + 1
        }
      }
      parenDepth -= 1
    }
    urlPos += 1
  }
  return null
}

function findBoldClose(text: string, from: number): number {
  let pos = from
  while (pos < text.length) {
    const ch = text[pos]
    if (ch === '\n') return -1
    if (ch === '`') {
      const tickEnd = text.indexOf('`', pos + 1)
      const nl = text.indexOf('\n', pos + 1)
      if (tickEnd !== -1 && (nl === -1 || tickEnd < nl)) {
        pos = tickEnd + 1
        continue
      }
    }
    if (ch === '[' && text[pos + 1] === '[') {
      const entityMatch = findEntityToken(text, pos)
      if (entityMatch) {
        pos = entityMatch.endIndex
        continue
      }
    }
    if (ch === '*' && text[pos + 1] === '*') {
      if (text[pos + 2] === '*') {
        return pos + 1
      }
      return pos
    }
    pos += 1
  }
  return -1
}

function findItalicClose(text: string, from: number): number {
  if (from >= text.length) return -1
  const first = text[from] ?? ''
  if (first === '*' || first === '\n' || /\s/.test(first)) return -1

  let pos = from
  while (pos < text.length) {
    const ch = text[pos]
    if (ch === '\n') return -1
    if (ch === '`') {
      const tickEnd = text.indexOf('`', pos + 1)
      const nl = text.indexOf('\n', pos + 1)
      if (tickEnd !== -1 && (nl === -1 || tickEnd < nl)) {
        pos = tickEnd + 1
        continue
      }
    }
    if (ch === '[' && text[pos + 1] === '[') {
      const entityMatch = findEntityToken(text, pos)
      if (entityMatch) {
        pos = entityMatch.endIndex
        continue
      }
    }
    if (ch === '*') {
      if (text[pos + 1] === '*') {
        const boldClose = findBoldClose(text, pos + 2)
        if (boldClose !== -1) {
          pos = boldClose + 2
          continue
        }
        pos += 2
        continue
      }
      const prev = text[pos - 1] ?? ''
      if (pos > from && !/\s/.test(prev)) {
        return pos
      }
    }
    pos += 1
  }
  return -1
}
