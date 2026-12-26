// Thin XSS-safe React rendering layer for @jeryfan/kumi/markdown-editor consuming the shared L0 Markdown AST parser.
import { AlertTriangle, Check, Flame, Info, Lightbulb, MessageSquareWarning } from 'lucide-react'
import {
  createElement,
  Fragment,
  type AnchorHTMLAttributes,
  type CSSProperties,
  type MouseEvent,
  type ReactNode
} from 'react'
import { cx } from '../../utils/index.js'
import {
  computeMarkdownStats as computeMarkdownStatsCore,
  extractMarkdownHeadings as extractMarkdownHeadingsCore,
  parseMarkdownBlocks,
  sanitizeMarkdownUrl as sanitizeMarkdownUrlCore,
  toggleMarkdownTaskAtLine as toggleMarkdownTaskAtLineCore,
  tokenizeHtml,
  type MarkdownBlockNode,
  type MarkdownCalloutKind,
  type MarkdownInlineNode,
  type MarkdownListBlockNode,
  type MarkdownParagraphLine,
  type SafeHighlightNode
} from '../../utils/markdown.js'
import { CodeBlockCopyButton } from './CodeBlockCopyButton.js'
import {
  DEFAULT_MARKDOWN_EDITOR_LABELS,
  type MarkdownHeadingItem,
  type MarkdownRendererLabels,
  type MarkdownRenderOptions,
  type MarkdownStats
} from './types.js'

export function extractMarkdownHeadings(markdown: string): readonly MarkdownHeadingItem[] {
  return extractMarkdownHeadingsCore(markdown)
}

export function computeMarkdownStats(markdown: string): MarkdownStats {
  return computeMarkdownStatsCore(markdown)
}

export function toggleMarkdownTaskAtLine(
  markdown: string,
  lineIndex: number,
  checked?: boolean
): string {
  return toggleMarkdownTaskAtLineCore(markdown, lineIndex, checked)
}

export function sanitizeMarkdownUrl(
  rawUrl: string | undefined,
  kind: 'link' | 'image' = 'link'
): string | undefined {
  return sanitizeMarkdownUrlCore(rawUrl, kind)
}

interface RenderContext {
  readonly options: MarkdownRenderOptions
  readonly labels: MarkdownRendererLabels
  readonly unstyled: boolean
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

  const blocks = parseMarkdownBlocks(markdown)
  const ctx: RenderContext = { options, labels, unstyled }
  return renderBlockList(blocks, ctx, 'root')
}

function renderBlockList(
  blocks: readonly MarkdownBlockNode[],
  ctx: RenderContext,
  keyPrefix: string
): ReactNode[] {
  return blocks.map((block, idx) => renderBlock(block, `${keyPrefix}-${idx}`, ctx))
}

function renderBlock(block: MarkdownBlockNode, key: string, ctx: RenderContext): ReactNode {
  switch (block.type) {
    case 'code':
      return renderCodeBlock(block.code, block.lang, `${key}-code-${block.lineIndex}`, ctx)

    case 'heading': {
      const tagName = `h${block.level}` as const
      return createElement(
        tagName,
        {
          key: `${key}-h-${block.lineIndex}`,
          id: block.id,
          'data-line': block.lineIndex + 1
        },
        renderInlines(block.inlines, `${key}-hi-${block.lineIndex}`, ctx)
      )
    }

    case 'hr':
      return createElement('hr', { key: `${key}-hr-${block.lineIndex}` })

    case 'callout': {
      const title = block.title ?? getCalloutLabel(block.kind, ctx.labels)
      return createElement(
        'div',
        {
          key: `${key}-bq-${block.lineIndex}`,
          role: 'note',
          'data-callout': block.kind,
          className: cx(!ctx.unstyled && 'kumi-md-callout') || undefined
        },
        createElement(
          'div',
          { className: cx(!ctx.unstyled && 'kumi-md-callout-title') || undefined },
          getCalloutIcon(block.kind),
          createElement('span', null, title)
        ),
        block.children.length > 0
          ? createElement(
              'div',
              { className: cx(!ctx.unstyled && 'kumi-md-callout-body') || undefined },
              renderBlockList(block.children, ctx, `${key}-body`)
            )
          : null
      )
    }

    case 'blockquote':
      return createElement(
        'blockquote',
        { key: `${key}-bq-${block.lineIndex}` },
        renderBlockList(block.children, ctx, `${key}-inner`)
      )

    case 'table':
      return renderTable(block, `${key}-tbl-${block.lineIndex}`, ctx)

    case 'list':
      return renderListBlock(block, `${key}-list-${block.lineIndex}`, ctx)

    case 'paragraph':
      return createElement(
        'p',
        { key: `${key}-p-${block.lineIndex}` },
        renderParagraphLines(block.lines, `${key}-pi-${block.lineIndex}`, ctx)
      )
  }
}

function renderCodeBlock(code: string, lang: string, key: string, ctx: RenderContext): ReactNode {
  if (ctx.options.renderCodeBlock) {
    const customNode = ctx.options.renderCodeBlock({ code, language: lang })
    if (customNode !== null && customNode !== undefined && customNode !== false) {
      return createElement(
        'div',
        {
          key,
          className: cx(!ctx.unstyled && 'kumi-md-custom-codeblock') || undefined,
          'data-lang': lang || undefined
        },
        customNode
      )
    }
  }

  let codeContent: ReactNode = code
  if (ctx.options.highlightCode) {
    try {
      const highlightedHtml = ctx.options.highlightCode(code, lang)
      if (typeof highlightedHtml === 'string' && highlightedHtml.length > 0) {
        codeContent = renderSafeHighlightNodes(tokenizeHtml(highlightedHtml), `${key}-hl`)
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
      'data-lang': lang || undefined
    },
    createElement(
      'div',
      { className: cx(!ctx.unstyled && 'kumi-md-codeblock-header') || undefined },
      lang
        ? createElement(
            'span',
            { className: cx(!ctx.unstyled && 'kumi-md-codeblock-lang') || undefined },
            lang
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
      createElement('code', { className: lang ? `language-${lang}` : undefined }, codeContent)
    )
  )
}

function renderTable(
  block: Extract<MarkdownBlockNode, { readonly type: 'table' }>,
  key: string,
  ctx: RenderContext
): ReactNode {
  const headerCells = block.headers.map((cell, c) => {
    const align = block.alignments[c]
    return createElement(
      'th',
      {
        key: `${key}-th-${c}`,
        style: align ? { textAlign: align } : undefined
      },
      renderInlines(cell, `${key}-thi-${c}`, ctx)
    )
  })

  const bodyRowNodes = block.rows.map((row, rIdx) =>
    createElement(
      'tr',
      { key: `${key}-tr-${rIdx}` },
      row.map((cell, c) => {
        const align = block.alignments[c]
        return createElement(
          'td',
          {
            key: `${key}-td-${rIdx}-${c}`,
            style: align ? { textAlign: align } : undefined
          },
          renderInlines(cell, `${key}-tdi-${rIdx}-${c}`, ctx)
        )
      })
    )
  )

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

function renderListBlock(block: MarkdownListBlockNode, key: string, ctx: RenderContext): ReactNode {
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
              'aria-label': ctx.labels.toggleTask(item.plainText, item.checked),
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
            renderInlines(item.inlines, `${itemKey}-txt`, ctx)
          )
        ),
        nested.length > 0 ? nested : null
      )
    }

    return createElement(
      'li',
      { key: itemKey },
      renderInlines(item.inlines, `${itemKey}-txt`, ctx),
      nested.length > 0 ? nested : null
    )
  })

  return createElement(tag, props, items)
}

function renderParagraphLines(
  lines: readonly MarkdownParagraphLine[],
  keyPrefix: string,
  ctx: RenderContext
): ReactNode[] {
  const result: ReactNode[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!line) continue
    result.push(
      createElement(
        Fragment,
        { key: `${keyPrefix}-ln-${i}` },
        renderInlines(line.inlines, `${keyPrefix}-l-${i}`, ctx)
      )
    )
    if (i < lines.length - 1) {
      result.push(line.hardBreak ? createElement('br', { key: `${keyPrefix}-br-${i}` }) : ' ')
    }
  }
  return result
}

function renderInlines(
  nodes: readonly MarkdownInlineNode[],
  keyPrefix: string,
  ctx: RenderContext
): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`
    switch (node.type) {
      case 'text':
        return node.text

      case 'code':
        return createElement('code', { key }, node.code)

      case 'image':
        if (node.safeUrl) {
          return createElement('img', {
            key,
            src: node.safeUrl,
            alt: node.alt,
            title: node.title,
            loading: 'lazy'
          })
        }
        return createElement(
          'span',
          {
            key,
            className: cx(!ctx.unstyled && 'kumi-md-blocked-media') || undefined
          },
          node.alt
        )

      case 'link': {
        const labelNodes = renderInlines(node.children, `${key}-lk`, ctx)
        if (node.safeUrl) {
          const safeHref = node.safeUrl
          const anchorProps: AnchorHTMLAttributes<HTMLAnchorElement> & { readonly key: string } = {
            key,
            href: safeHref,
            title: node.title,
            target: node.isExternal ? '_blank' : undefined,
            rel: node.isExternal ? 'noopener noreferrer' : undefined,
            onClick: ctx.options.onLinkClick
              ? (event: MouseEvent<HTMLAnchorElement>) => ctx.options.onLinkClick?.(safeHref, event)
              : undefined
          }
          return createElement('a', anchorProps, labelNodes)
        }
        return createElement(
          'span',
          {
            key,
            className: cx(!ctx.unstyled && 'kumi-md-blocked-link') || undefined
          },
          labelNodes
        )
      }

      case 'strong':
        return createElement('strong', { key }, renderInlines(node.children, `${key}-b`, ctx))

      case 'em':
        return createElement('em', { key }, renderInlines(node.children, `${key}-e`, ctx))

      case 'del':
        return createElement('del', { key }, renderInlines(node.children, `${key}-s`, ctx))
    }
  })
}

function renderSafeHighlightNodes(
  nodes: readonly SafeHighlightNode[],
  keyPrefix: string
): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`
    if (node.type === 'text') {
      return node.text
    }
    if (node.tag === 'br') {
      return createElement('br', { key })
    }
    const style: CSSProperties | undefined = node.style
    return createElement(
      node.tag,
      {
        key,
        className: node.className,
        style,
        ...node.dataAttrs
      },
      renderSafeHighlightNodes(node.children, key)
    )
  })
}

function getCalloutLabel(kind: MarkdownCalloutKind, labels: MarkdownRendererLabels): string {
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

function getCalloutIcon(kind: MarkdownCalloutKind): ReactNode {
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
