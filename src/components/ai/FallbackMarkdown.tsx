'use client'
// Internal-only fallback GFM Markdown and fenced code block renderer for @jeryfan/kumi/ai consuming the shared L0 Markdown AST (not publicly exported).
import { Check, Copy, WrapText } from 'lucide-react'
import {
  Fragment,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react'
import { copyTextToClipboard } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import {
  parseMarkdownBlocks,
  tokenizeHtml,
  type MarkdownBlockNode,
  type MarkdownInlineNode,
  type MarkdownListBlockNode,
  type MarkdownParagraphLine,
  type SafeHighlightNode
} from '../../utils/markdown.js'

export interface FallbackMarkdownProps {
  readonly text: string
  readonly highlightCode?: (code: string, lang: string) => string
  readonly copyLabel: string
  readonly copiedLabel: string
  readonly wrapLabel: string
  readonly unwrapLabel: string
  readonly codeDefaultLanguage: string
  readonly streaming: boolean
  readonly unstyled: boolean
}

const HEADING_TAGS = { 1: 'h1', 2: 'h2', 3: 'h3', 4: 'h4', 5: 'h5', 6: 'h6' } as const

export function FallbackMarkdown({
  text,
  highlightCode,
  copyLabel,
  copiedLabel,
  wrapLabel,
  unwrapLabel,
  codeDefaultLanguage,
  streaming,
  unstyled
}: FallbackMarkdownProps): ReactNode {
  const blocks = useMemo(() => parseMarkdownBlocks(text, { allowUnicodeBullets: true }), [text])

  const caretNode = streaming ? (
    <span className={cx(!unstyled && 'kumi-ai-caret') || undefined} aria-hidden="true" />
  ) : null

  return (
    <div className={cx(!unstyled && 'kumi-ai-prose') || undefined}>
      {blocks.length === 0 && caretNode ? (
        <p className={cx(!unstyled && 'kumi-ai-paragraph') || undefined}>{caretNode}</p>
      ) : null}

      {blocks.map((block, idx) => {
        const isLastBlock = idx === blocks.length - 1
        if (block.type === 'code') {
          return (
            <FencedCodeBlock
              key={`code-${block.lineIndex}`}
              segmentIndex={idx}
              code={block.code}
              lang={block.lang || undefined}
              highlightCode={highlightCode}
              copyLabel={copyLabel}
              copiedLabel={copiedLabel}
              wrapLabel={wrapLabel}
              unwrapLabel={unwrapLabel}
              codeDefaultLanguage={codeDefaultLanguage}
              showCaret={isLastBlock && streaming}
              unstyled={unstyled}
            />
          )
        }
        return renderProseBlock(block, `b-${idx}`, unstyled, isLastBlock ? caretNode : null)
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

function renderProseBlock(
  block: MarkdownBlockNode,
  key: string,
  unstyled: boolean,
  trailingCaret: ReactNode
): ReactNode {
  switch (block.type) {
    case 'code':
      return (
        <pre key={key} className={cx(!unstyled && 'kumi-ai-code-block') || undefined}>
          <code>
            {block.code}
            {trailingCaret}
          </code>
        </pre>
      )

    case 'heading': {
      const HeadingTag = HEADING_TAGS[block.level]
      return (
        <HeadingTag
          key={key}
          data-level={block.level}
          className={cx(!unstyled && 'kumi-ai-heading') || undefined}
        >
          {renderInlineNodes(block.inlines, unstyled, `${key}-h`)}
          {trailingCaret}
        </HeadingTag>
      )
    }

    case 'hr':
      return (
        <Fragment key={key}>
          <hr className={cx(!unstyled && 'kumi-ai-hr') || undefined} />
          {trailingCaret}
        </Fragment>
      )

    case 'blockquote':
      return (
        <blockquote key={key} className={cx(!unstyled && 'kumi-ai-blockquote') || undefined}>
          {block.children.map((child, idx) =>
            renderProseBlock(
              child,
              `${key}-bq-${idx}`,
              unstyled,
              idx === block.children.length - 1 ? trailingCaret : null
            )
          )}
        </blockquote>
      )

    case 'callout': {
      const title = block.title ?? block.kind.toUpperCase()
      return (
        <blockquote
          key={key}
          data-callout={block.kind}
          className={cx(!unstyled && 'kumi-ai-blockquote') || undefined}
        >
          <p className={cx(!unstyled && 'kumi-ai-paragraph') || undefined}>
            <strong>{title}</strong>
            {block.children.length === 0 ? trailingCaret : null}
          </p>
          {block.children.map((child, idx) =>
            renderProseBlock(
              child,
              `${key}-co-${idx}`,
              unstyled,
              idx === block.children.length - 1 ? trailingCaret : null
            )
          )}
        </blockquote>
      )
    }

    case 'table':
      return (
        <Fragment key={key}>
          <div className={cx(!unstyled && 'kumi-ai-table-wrap') || undefined}>
            <table className={cx(!unstyled && 'kumi-ai-table') || undefined}>
              <thead>
                <tr>
                  {block.headers.map((cell, cIdx) => {
                    const align = block.alignments[cIdx]
                    return (
                      <th
                        key={`${key}-th-${cIdx}`}
                        style={align ? { textAlign: align } : undefined}
                      >
                        {renderInlineNodes(cell, unstyled, `${key}-thi-${cIdx}`)}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              {block.rows.length > 0 ? (
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr key={`${key}-tr-${rIdx}`}>
                      {row.map((cell, cIdx) => {
                        const align = block.alignments[cIdx]
                        return (
                          <td
                            key={`${key}-td-${rIdx}-${cIdx}`}
                            style={align ? { textAlign: align } : undefined}
                          >
                            {renderInlineNodes(cell, unstyled, `${key}-tdi-${rIdx}-${cIdx}`)}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              ) : null}
            </table>
          </div>
          {trailingCaret}
        </Fragment>
      )

    case 'list':
      return renderListBlock(block, key, unstyled, trailingCaret)

    case 'paragraph':
      return (
        <p key={key} className={cx(!unstyled && 'kumi-ai-paragraph') || undefined}>
          {renderParagraphLines(block.lines, unstyled, `${key}-p`)}
          {trailingCaret}
        </p>
      )
  }
}

function renderListBlock(
  block: MarkdownListBlockNode,
  key: string,
  unstyled: boolean,
  trailingCaret: ReactNode
): ReactNode {
  const ListTag = block.ordered ? 'ol' : 'ul'
  return (
    <ListTag
      key={key}
      start={block.ordered && block.start !== 1 ? block.start : undefined}
      data-task-list={block.hasTask ? '' : undefined}
      className={cx(!unstyled && block.hasTask && 'kumi-ai-task-list') || undefined}
    >
      {block.items.map((item, idx) => {
        const isLastItem = idx === block.items.length - 1
        const itemCaret = isLastItem ? trailingCaret : null
        const hasNested = item.children.length > 0
        const itemKey = `${key}-li-${idx}`
        return (
          <li
            key={itemKey}
            data-task-item={item.isTask ? '' : undefined}
            data-checked={item.isTask ? (item.checked ? 'true' : 'false') : undefined}
            className={cx(!unstyled && item.isTask && 'kumi-ai-task-item') || undefined}
          >
            {item.isTask ? (
              <span
                aria-hidden="true"
                data-checked={item.checked ? 'true' : 'false'}
                className={cx(!unstyled && 'kumi-ai-task-check') || undefined}
              >
                {item.checked ? <Check size={10} strokeWidth={2.75} aria-hidden="true" /> : null}
              </span>
            ) : null}
            {renderInlineNodes(item.inlines, unstyled, `${itemKey}-in`)}
            {!hasNested ? itemCaret : null}
            {item.children.map((child, childIdx) =>
              renderListBlock(
                child,
                `${itemKey}-sub-${childIdx}`,
                unstyled,
                childIdx === item.children.length - 1 ? itemCaret : null
              )
            )}
          </li>
        )
      })}
    </ListTag>
  )
}

function renderParagraphLines(
  lines: readonly MarkdownParagraphLine[],
  unstyled: boolean,
  keyPrefix: string
): ReactNode {
  return lines.map((line, idx) => (
    <Fragment key={`${keyPrefix}-ln-${idx}`}>
      {renderInlineNodes(line.inlines, unstyled, `${keyPrefix}-l-${idx}`)}
      {idx < lines.length - 1 ? line.hardBreak ? <br /> : '\n' : null}
    </Fragment>
  ))
}

function renderInlineNodes(
  nodes: readonly MarkdownInlineNode[],
  unstyled: boolean,
  keyPrefix: string
): ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.text}</Fragment>

      case 'code':
        return (
          <code key={key} className={cx(!unstyled && 'kumi-ai-inline-code') || undefined}>
            {node.code}
          </code>
        )

      case 'image':
        if (node.safeUrl) {
          return (
            <img
              key={key}
              src={node.safeUrl}
              alt={node.alt}
              title={node.title}
              loading="lazy"
              className={cx(!unstyled && 'kumi-ai-image') || undefined}
            />
          )
        }
        return <span key={key}>{node.alt}</span>

      case 'link': {
        const labelNodes = renderInlineNodes(node.children, unstyled, `${key}-lk`)
        if (node.safeUrl) {
          return (
            <a
              key={key}
              href={node.safeUrl}
              title={node.title}
              target={node.isExternal ? '_blank' : undefined}
              rel={node.isExternal ? 'noopener noreferrer' : undefined}
              className={cx(!unstyled && 'kumi-ai-link') || undefined}
            >
              {labelNodes}
            </a>
          )
        }
        return <Fragment key={key}>{labelNodes}</Fragment>
      }

      case 'strong':
        return <strong key={key}>{renderInlineNodes(node.children, unstyled, `${key}-b`)}</strong>

      case 'em':
        return <em key={key}>{renderInlineNodes(node.children, unstyled, `${key}-em`)}</em>

      case 'del':
        return <del key={key}>{renderInlineNodes(node.children, unstyled, `${key}-del`)}</del>
    }
  })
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
    return tokenizeHtml(html)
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
    const style: CSSProperties | undefined = node.style
    return (
      <Tag key={key} className={node.className} style={style} {...node.dataAttrs}>
        {renderSafeHighlightNodes(node.children, key)}
      </Tag>
    )
  })
}
