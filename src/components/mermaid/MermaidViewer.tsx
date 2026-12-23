// Mermaid diagram viewer with strict securityLevel, module-level serial render queue, React 19 useId sanitization, and SVG XSS sanitizer.
import { Code, Eye } from 'lucide-react'
import { initialize as initializeMermaid, render as renderMermaid } from 'mermaid'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import {
  createViewerRegistry,
  FileViewer,
  isAbortError,
  LightboxOverlay,
  readSourceAsText,
  useViewerStageControls,
  useViewerStatus,
  useViewerToolbarActions,
  ZoomableStage,
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource,
  type ViewerToolbarAction
} from '../viewer/index.js'

export type MermaidThemeOption = 'auto' | 'default' | 'dark' | 'forest' | 'neutral'

export interface MermaidViewerOptions {
  /** Diagram color theme; `'auto'` detects enclosing `[data-theme="dark"]` or `.dark` scope (defaults to `'auto'`). */
  readonly theme?: MermaidThemeOption
  /** Default display mode: rendered diagram or source code (defaults to `'rendered'`). */
  readonly defaultViewMode?: 'rendered' | 'source'
}

export interface MermaidViewerProps extends StandaloneViewerProps, MermaidViewerOptions {}

export interface MermaidDiagramProps {
  readonly context: ViewerRenderContext
  readonly options?: MermaidViewerOptions
}

// Module-level serial render queue prevents concurrent light/dark Mermaid instances from racing on global config.
let mermaidRenderQueue: Promise<void> = Promise.resolve()

function enqueueMermaidRender<T>(task: () => Promise<T>): Promise<T> {
  const next = mermaidRenderQueue.then(task, task)
  mermaidRenderQueue = next.then(
    () => undefined,
    // Why: Keep the module-level serial render queue alive for subsequent diagrams when one render throws.
    () => undefined
  )
  return next
}

/**
 * Sanitizes React 19 `useId()` output (e.g. `«r0»`, `:r1:`) into a valid CSS-selector-safe `[a-zA-Z0-9_-]` ID.
 */
export function sanitizeMermaidId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+|-+$/g, '')
  return `kumi-mermaid-${cleaned || 'diagram'}`
}

const SVG_VOID_DROP_TAGS = new Set(['base', 'meta', 'link', 'embed', 'frame'])

const SVG_DROP_BODY_TAGS = new Set([
  'script',
  'use',
  'animate',
  'animatetransform',
  'animatemotion',
  'set',
  'handler',
  'listener',
  'iframe',
  'object',
  'form',
  'applet',
  'audio',
  'video',
  'noscript',
  'template',
  'xmp',
  'textarea',
  'title'
])

const SVG_UNWRAP_TAGS = new Set(['a'])

const SVG_ALLOWED_TAGS = new Set([
  'svg',
  'g',
  'defs',
  'marker',
  'clippath',
  'mask',
  'pattern',
  'lineargradient',
  'radialgradient',
  'stop',
  'filter',
  'fegaussianblur',
  'feoffset',
  'feblend',
  'fecolormatrix',
  'fedropshadow',
  'femerge',
  'femergenode',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'desc',
  'style',
  'foreignobject',
  'switch',
  'symbol'
])

const FOREIGN_OBJECT_ALLOWED_TAGS = new Set([
  'div',
  'span',
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'code',
  'pre',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'small',
  'sub',
  'sup',
  'blockquote'
])

const VOID_HTML_TAGS = new Set(['br'])

const VALID_SVG_TAG_NAME_RE = /^[a-zA-Z][a-zA-Z0-9:-]*$/
const VALID_SVG_ATTR_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9:._-]*$/
const SVG_ENTITY_RE = /&(?:#x([0-9a-f]+);?|#([0-9]+);?|([a-z][a-z0-9]+);)/gi
const SVG_NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  colon: ':',
  commat: '@',
  semi: ';',
  sol: '/',
  bsol: '\\',
  lpar: '(',
  rpar: ')'
}
const CSS_COMMENT_RE = /\/\*[\s\S]*?\*\//g
const CSS_HEX_ESCAPE_RE = /\\([0-9a-f]{1,6})\s?/gi
const SAFE_SVG_FRAGMENT_URL_RE = /^#[a-zA-Z0-9_.:-]+$/
const SVG_FUNCIRI_ATTRS = new Set([
  'fill',
  'stroke',
  'filter',
  'clip-path',
  'mask',
  'marker',
  'marker-start',
  'marker-mid',
  'marker-end',
  'cursor'
])
const DANGEROUS_CSS_RULES_RE =
  /@(?:import|charset|namespace|font-face|page)\b[^;{]*(?:;|\{[^{}]*\})?|expression\s*\([^)]*\)|-moz-binding\s*:[^;"]*|behavior\s*:[^;"]*/gi

export interface SanitizeMermaidSvgOptions {
  /** Optional CSS scope selector prefixed onto every `<style>` rule to prevent Light DOM style leakage. */
  readonly scopeSelector?: string
}

/**
 * Sanitizes rendered Mermaid SVG markup before DOM insertion.
 * Strips `<script>`, `<use>`, `<animate*>`, `<set>`, `<a href>`/`<a xlink:href>`, bare `href`/`xlink:href`,
 * all `on*` event attributes, executable tags inside `<foreignObject>`, and dangerous CSS in `<style>`/`style`.
 */
export function sanitizeMermaidSvg(svg: string, options?: SanitizeMermaidSvgOptions): string {
  if (typeof svg !== 'string' || svg.length === 0) {
    return ''
  }

  const out: string[] = []
  const dropStack: string[] = []
  let foreignObjectDepth = 0
  const len = svg.length
  let pos = 0

  while (pos < len) {
    const lt = svg.indexOf('<', pos)
    if (lt === -1) {
      if (dropStack.length === 0) {
        out.push(escapeSvgText(svg.slice(pos)))
      }
      break
    }

    if (lt > pos && dropStack.length === 0) {
      out.push(escapeSvgText(svg.slice(pos, lt)))
    }

    // Drop comments completely (supporting -->, --!>, <!-->, and <!--->).
    if (svg.startsWith('<!--', lt)) {
      const end = findSvgCommentEnd(svg, lt + 4)
      if (end === -1) break
      pos = end
      continue
    }

    // Drop declarations, DOCTYPE, ENTITY, CDATA, and processing instructions.
    if (svg[lt + 1] === '!' || svg[lt + 1] === '?') {
      const gt = svg.indexOf('>', lt + 2)
      if (gt === -1) break
      pos = gt + 1
      continue
    }

    const parsed = scanSvgTag(svg, lt)
    if (!parsed) {
      if (dropStack.length === 0) {
        out.push('&lt;')
      }
      pos = lt + 1
      continue
    }

    const { rawName, tagName, isClosing, selfClosing, attrs, endIndex } = parsed
    pos = endIndex

    // HTML5 void dangerous tags (<meta>, <link>, <base>, <embed>, <frame>) have no closing tag; drop without pushing dropStack.
    if (SVG_VOID_DROP_TAGS.has(tagName)) {
      continue
    }

    if (dropStack.length > 0) {
      if (!isClosing && !selfClosing && SVG_DROP_BODY_TAGS.has(tagName)) {
        if (tagName === 'script') {
          const closeStart = findClosingTagStart(svg, pos, 'script')
          if (closeStart === -1) break
          const closeGt = svg.indexOf('>', closeStart)
          if (closeGt === -1) break
          pos = closeGt + 1
        } else {
          dropStack.push(tagName)
        }
      } else if (isClosing) {
        const idx = dropStack.lastIndexOf(tagName)
        if (idx !== -1) {
          dropStack.length = idx
        }
      }
      continue
    }

    // Handle <style> elements: drop if inside foreignObject, sanitize CSS if in SVG scope.
    // Guard self-closing <style/> in SVG namespace so it never swallows the rest of the SVG.
    if (!isClosing && tagName === 'style') {
      if (selfClosing && foreignObjectDepth === 0) {
        continue
      }
      const closeStart = findClosingTagStart(svg, pos, 'style')
      const rawCss = closeStart === -1 ? svg.slice(pos) : svg.slice(pos, closeStart)
      const afterStyle =
        closeStart === -1
          ? len
          : (() => {
              const closeGt = svg.indexOf('>', closeStart)
              return closeGt === -1 ? len : closeGt + 1
            })()
      pos = afterStyle
      if (foreignObjectDepth === 0) {
        const cleanCss = sanitizeSvgCss(rawCss)
        const scopedCss =
          cleanCss.trim().length > 0 && options?.scopeSelector
            ? scopeSvgCssRules(cleanCss, options.scopeSelector)
            : cleanCss
        if (scopedCss.trim().length > 0) {
          out.push(`<style>${scopedCss}</style>`)
        }
      }
      continue
    }

    // Drop dangerous tags with their bodies (also drop nested <svg>/<math> inside foreignObject).
    if (
      !isClosing &&
      (SVG_DROP_BODY_TAGS.has(tagName) ||
        (foreignObjectDepth > 0 && (tagName === 'svg' || tagName === 'math')))
    ) {
      if (!selfClosing || (foreignObjectDepth > 0 && tagName === 'script')) {
        if (tagName === 'script') {
          const closeStart = findClosingTagStart(svg, pos, 'script')
          if (closeStart === -1) break
          const closeGt = svg.indexOf('>', closeStart)
          if (closeGt === -1) break
          pos = closeGt + 1
        } else {
          dropStack.push(tagName)
        }
      }
      continue
    }

    // Unwrap <a> elements so no <a href> or <a xlink:href> survives while keeping label text.
    if (SVG_UNWRAP_TAGS.has(tagName)) {
      continue
    }

    const allowed =
      foreignObjectDepth > 0
        ? FOREIGN_OBJECT_ALLOWED_TAGS.has(tagName) || tagName === 'foreignobject'
        : SVG_ALLOWED_TAGS.has(tagName)

    if (!allowed) {
      continue
    }

    if (isClosing) {
      if (tagName === 'foreignobject' && foreignObjectDepth > 0) {
        foreignObjectDepth -= 1
      }
      if (!VOID_HTML_TAGS.has(tagName)) {
        out.push(`</${rawName}>`)
      }
      continue
    }

    if (tagName === 'foreignobject' && !selfClosing) {
      foreignObjectDepth += 1
    }

    const cleanAttrs = filterSvgAttributes(attrs)
    const attrPart = cleanAttrs.length > 0 ? ` ${cleanAttrs.join(' ')}` : ''
    if (selfClosing || VOID_HTML_TAGS.has(tagName)) {
      out.push(`<${rawName}${attrPart}${VOID_HTML_TAGS.has(tagName) ? '>' : ' />'}`)
    } else {
      out.push(`<${rawName}${attrPart}>`)
    }
  }

  return out.join('')
}

/**
 * Standalone Mermaid diagram viewer sharing FileViewer chrome, ZoomableStage, LightboxOverlay, and two-stage loading.
 */
export function MermaidViewer({
  source,
  name = 'diagram.mmd',
  size,
  theme = 'auto',
  defaultViewMode = 'rendered',
  ...viewerProps
}: MermaidViewerProps): ReactNode {
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'text/vnd.mermaid',
      extension: 'mmd',
      size,
      source
    }),
    [name, size, source]
  )

  const options = useMemo<MermaidViewerOptions>(
    () => ({ theme, defaultViewMode }),
    [defaultViewMode, theme]
  )

  const registry = useMemo(() => {
    const plugin: ViewerPlugin = {
      id: 'kumi:mermaid-standalone',
      priority: 20,
      initialStatus: 'loading',
      capabilities: {
        zoom: true,
        rotate: true,
        fullscreen: true,
        sourceToggle: true
      },
      canHandle: () => true,
      render: (ctx) => <MermaidDiagram context={ctx} options={options} />
    }
    return createViewerRegistry().use(plugin)
  }, [options])

  return <FileViewer {...viewerProps} resource={resource} registry={registry} />
}

/**
 * Internal Mermaid diagram body rendered inside FileViewer (used by both MermaidViewer and mermaidViewerPlugin).
 */
export function MermaidDiagram({ context, options }: MermaidDiagramProps): ReactNode {
  const { resource, resolvedSource, zoom, setZoom, labels, unstyled } = context
  const stageControls = useViewerStageControls()
  const rawReactId = useId()
  const renderId = useMemo(() => sanitizeMermaidId(rawReactId), [rawReactId])

  const themeOption = options?.theme ?? 'auto'
  const [viewMode, setViewMode] = useState<'rendered' | 'source'>(
    options?.defaultViewMode ?? 'rendered'
  )
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [themeRevision, setThemeRevision] = useState(0)
  const [state, setState] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly sourceVersion: number
    readonly theme: MermaidThemeOption
    readonly status: 'loading' | 'ready' | 'error'
    readonly code: string
    readonly svg: string
    readonly error?: Error
  }>({
    source: resolvedSource,
    sourceVersion: 0,
    theme: themeOption,
    status: 'loading',
    code: resolvedSource.kind === 'text' ? resolvedSource.text : '',
    svg: ''
  })

  useEffect(() => {
    if (themeOption !== 'auto' || typeof MutationObserver === 'undefined') {
      return
    }
    const el = containerRef.current
    if (!el) return
    let lastResolved = resolveMermaidTheme(themeOption, el)
    const observer = new MutationObserver(() => {
      const nextResolved = resolveMermaidTheme(themeOption, el)
      if (nextResolved !== lastResolved) {
        lastResolved = nextResolved
        setThemeRevision((rev) => rev + 1)
      }
    })
    let node: Element | null = el
    while (node) {
      observer.observe(node, { attributes: true, attributeFilter: ['data-theme', 'class'] })
      node = node.parentElement
    }
    return () => {
      observer.disconnect()
    }
  }, [themeOption])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    setState((prev) => {
      const sameSource = prev.source === resolvedSource
      const nextVersion = sameSource ? prev.sourceVersion : prev.sourceVersion + 1
      const canReuseSvg = sameSource && prev.theme === themeOption && prev.svg.length > 0
      if (canReuseSvg) {
        return prev
      }
      return {
        source: resolvedSource,
        sourceVersion: nextVersion,
        theme: themeOption,
        status: 'loading',
        code: resolvedSource.kind === 'text' ? resolvedSource.text : prev.code,
        svg: ''
      }
    })

    const run = async () => {
      const code = await readSourceAsText(resolvedSource, { signal: controller.signal })
      if (!active || controller.signal.aborted) return

      const trimmed = code.trim()
      if (trimmed.length === 0) {
        throw new Error('Mermaid diagram source is empty.')
      }

      const resolvedTheme = resolveMermaidTheme(themeOption, containerRef.current)
      const sanitizedSvg = await enqueueMermaidRender(async () => {
        if (!active || controller.signal.aborted) {
          return ''
        }
        try {
          initializeMermaid({
            startOnLoad: false,
            securityLevel: 'strict',
            theme: resolvedTheme
          })
          const result = await renderMermaid(renderId, trimmed)
          const clean = sanitizeMermaidSvg(result.svg, {
            scopeSelector: `[data-mermaid-scope="${renderId}"]`
          })
          return normalizeMermaidSvgDimensions(clean)
        } finally {
          if (typeof document !== 'undefined') {
            document.getElementById(`d${renderId}`)?.remove()
          }
        }
      })

      if (!active || controller.signal.aborted) return
      setState((prev) => ({
        source: resolvedSource,
        sourceVersion: prev.source === resolvedSource ? prev.sourceVersion : prev.sourceVersion + 1,
        theme: themeOption,
        status: 'ready',
        code,
        svg: sanitizedSvg
      }))
    }

    run().catch((err: unknown) => {
      if (!active || controller.signal.aborted || isAbortError(err)) return
      const error = err instanceof Error ? err : new Error(String(err))
      setState((prev) => ({
        source: resolvedSource,
        sourceVersion: prev.source === resolvedSource ? prev.sourceVersion : prev.sourceVersion + 1,
        theme: themeOption,
        status: 'error',
        code: resolvedSource.kind === 'text' ? resolvedSource.text : '',
        svg: '',
        error
      }))
    })

    return () => {
      active = false
      controller.abort()
    }
  }, [renderId, resolvedSource, themeOption, themeRevision])

  const isCurrent = state.source === resolvedSource && state.theme === themeOption
  const status = isCurrent ? state.status : 'loading'
  const error = isCurrent ? state.error : undefined
  const sourceVersion = state.sourceVersion

  useViewerStatus(status, error)

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'mermaid-toggle-source',
        label: viewMode === 'source' ? 'Show rendered diagram' : 'Show Mermaid source',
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

  const diagramMarkup = (
    <div
      data-slot="mermaid-svg"
      data-mermaid-scope={renderId}
      className={cx(!unstyled && 'kumi-mermaid-svg') || undefined}
      dangerouslySetInnerHTML={{ __html: isCurrent ? state.svg : '' }}
    />
  )

  return (
    <div
      ref={containerRef}
      data-slot="mermaid-viewer"
      className={cx(!unstyled && 'kumi-mermaid-viewer') || undefined}
    >
      {viewMode === 'source' ? (
        <div
          data-slot="mermaid-source"
          className={cx(!unstyled && 'kumi-mermaid-source') || undefined}
        >
          <pre className={cx(!unstyled && 'kumi-mermaid-source-pre') || undefined}>
            <code>{isCurrent ? state.code : ''}</code>
          </pre>
        </div>
      ) : status === 'ready' ? (
        <ZoomableStage
          zoom={zoom}
          onZoomChange={setZoom}
          rotation={stageControls.rotation}
          fitMode={stageControls.fitMode}
          fitRequestKey={stageControls.fitRequestKey}
          autoFit="contain"
          autoFitMaxZoom={1.25}
          autoFitKey={status === 'ready' ? `mmd-${sourceVersion}` : undefined}
          unstyled={unstyled}
        >
          {stageControls.fullscreenOpen ? null : diagramMarkup}
        </ZoomableStage>
      ) : null}

      {status === 'ready' ? (
        <LightboxOverlay
          open={stageControls.fullscreenOpen}
          onOpenChange={stageControls.setFullscreenOpen}
          title={resource.name}
          zoom={zoom}
          onZoomChange={setZoom}
          rotation={stageControls.rotation}
          onRotationChange={stageControls.setRotation}
          labels={labels}
          unstyled={unstyled}
        >
          {stageControls.fullscreenOpen ? diagramMarkup : null}
        </LightboxOverlay>
      ) : null}
    </div>
  )
}

/**
 * Replaces percentage or missing root `<svg>` width/height with intrinsic pixel values from `viewBox`
 * so diagrams do not collapse to 300px inside shrink-wrapped `inline-flex` zoom stages.
 */
function normalizeMermaidSvgDimensions(svg: string): string {
  const match = /<svg(?=[\s>])/i.exec(svg)
  if (!match) return svg
  const startIdx = match.index
  let endIdx = -1
  let quote: string | null = null
  for (let i = startIdx + 4; i < svg.length; i += 1) {
    const ch = svg[i]
    if (quote) {
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      endIdx = i
      break
    }
  }
  if (endIdx === -1) return svg

  let openTag = svg.slice(startIdx, endIdx)
  const viewBoxMatch = /\bviewBox\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(openTag)
  const rawViewBox = viewBoxMatch?.[1] ?? viewBoxMatch?.[2]
  if (!rawViewBox) return svg

  const parts = rawViewBox
    .trim()
    .split(/[\s,]+/)
    .map((token) => Number(token))
  const vbWidth = parts[2]
  const vbHeight = parts[3]
  if (
    parts.length !== 4 ||
    vbWidth === undefined ||
    vbHeight === undefined ||
    !Number.isFinite(vbWidth) ||
    !Number.isFinite(vbHeight) ||
    vbWidth <= 0 ||
    vbHeight <= 0
  ) {
    return svg
  }

  const widthPx = String(Math.max(1, Math.round(vbWidth)))
  const heightPx = String(Math.max(1, Math.round(vbHeight)))

  openTag = applySvgDimensionAttr(openTag, 'width', widthPx)
  openTag = applySvgDimensionAttr(openTag, 'height', heightPx)

  return `${svg.slice(0, startIdx)}${openTag}${svg.slice(endIdx)}`
}

function applySvgDimensionAttr(
  openTag: string,
  attrName: 'width' | 'height',
  value: string
): string {
  const attrRe = new RegExp(`(\\s${attrName}\\s*=\\s*)(?:"([^"]*)"|'([^']*)')`, 'i')
  const existing = attrRe.exec(openTag)
  if (!existing) {
    const isSelfClosing = openTag.endsWith('/')
    if (isSelfClosing) {
      return `${openTag.slice(0, -1).trimEnd()} ${attrName}="${value}" /`
    }
    return `${openTag} ${attrName}="${value}"`
  }
  const currentVal = (existing[2] ?? existing[3] ?? '').trim()
  if (currentVal.length > 0 && !currentVal.includes('%')) {
    return openTag
  }
  return openTag.replace(attrRe, `$1"${value}"`)
}

function resolveMermaidTheme(
  option: MermaidThemeOption,
  element: HTMLElement | null
): 'default' | 'dark' | 'forest' | 'neutral' {
  if (option !== 'auto') {
    return option
  }
  if (element) {
    const scoped = element.closest('[data-theme], .dark')
    if (scoped) {
      const dataTheme = scoped.getAttribute('data-theme')
      if (dataTheme === 'dark') {
        return 'dark'
      }
      if (dataTheme !== null && dataTheme !== '') {
        return 'default'
      }
      if (scoped.classList.contains('dark')) {
        return 'dark'
      }
    }
  }
  return 'default'
}

interface ScannedSvgAttr {
  readonly rawName: string
  readonly lowerName: string
  readonly value: string
}

interface ScannedSvgTag {
  readonly rawName: string
  readonly tagName: string
  readonly isClosing: boolean
  readonly selfClosing: boolean
  readonly attrs: readonly ScannedSvgAttr[]
  readonly endIndex: number
}

function filterSvgAttributes(attrs: readonly ScannedSvgAttr[]): string[] {
  const result: string[] = []
  const seen = new Set<string>()

  for (const attr of attrs) {
    if (!VALID_SVG_ATTR_NAME_RE.test(attr.rawName)) continue
    const lower = attr.lowerName
    if (seen.has(lower)) continue
    if (
      lower.startsWith('on') ||
      lower === 'href' ||
      lower === 'xlink:href' ||
      lower.endsWith(':href') ||
      lower === 'src' ||
      lower === 'srcdoc' ||
      lower === 'formaction' ||
      lower === 'action'
    ) {
      continue
    }

    seen.add(lower)
    const decodedValue = decodeSvgEntitiesRepeated(attr.value)
    const sanitizedValue =
      lower === 'style' || SVG_FUNCIRI_ATTRS.has(lower)
        ? sanitizeSvgCss(decodedValue)
        : decodedValue
    result.push(`${attr.rawName}="${escapeSvgAttr(sanitizedValue)}"`)
  }

  return result
}

function sanitizeSvgCss(css: string): string {
  // Decode HTML entities, strip comments/escapes, and remove tag-like sequences so foreign-content <style> elements cannot smuggle CSS/XSS.
  let cleaned = decodeSvgEntitiesRepeated(css)
  for (let pass = 0; pass < 4; pass += 1) {
    const prev = cleaned
    cleaned = decodeSvgEntitiesRepeated(cleaned)
      .replace(CSS_COMMENT_RE, '')
      .replace(CSS_HEX_ESCAPE_RE, (_full, hex: string) =>
        safeSvgCodePoint(Number.parseInt(hex, 16), '')
      )
      .replace(/\\/g, '')
    cleaned = stripUnsafeCssFunctions(
      cleaned
        .replace(/<[^>]*>/g, '')
        .replace(/</g, ' ')
        .replace(DANGEROUS_CSS_RULES_RE, '')
    )
    if (cleaned === prev) {
      break
    }
  }
  return cleaned.replace(/</g, ' ')
}

function stripUnsafeCssFunctions(css: string): string {
  const lower = css.toLowerCase()
  const out: string[] = []
  let pos = 0

  while (pos < css.length) {
    const next = findNextCssFunction(lower, pos, ['url', 'image-set', '-webkit-image-set'])
    if (next === null) {
      out.push(css.slice(pos))
      break
    }

    if (next.start > pos) {
      out.push(css.slice(pos, next.start))
    }

    const closeIdx = findBalancedParenEnd(css, next.openParen)
    if (closeIdx === -1) {
      out.push('none')
      break
    }

    if (next.name === 'url') {
      const inner = stripMatchingCssQuotes(css.slice(next.openParen + 1, closeIdx).trim())
      if (SAFE_SVG_FRAGMENT_URL_RE.test(inner)) {
        out.push(css.slice(next.start, closeIdx + 1))
      } else {
        out.push('none')
      }
    } else {
      out.push('none')
    }

    pos = closeIdx + 1
  }

  return out.join('')
}

function findNextCssFunction(
  lower: string,
  from: number,
  names: readonly string[]
): { readonly start: number; readonly name: string; readonly openParen: number } | null {
  let best: { readonly start: number; readonly name: string; readonly openParen: number } | null =
    null
  for (const name of names) {
    let cursor = from
    while (cursor < lower.length) {
      const idx = lower.indexOf(name, cursor)
      if (idx === -1) break
      const prevChar = idx > 0 ? lower.charCodeAt(idx - 1) : 0
      const isWordStart =
        idx === 0 ||
        !(
          (prevChar >= 0x61 && prevChar <= 0x7a) ||
          (prevChar >= 0x30 && prevChar <= 0x39) ||
          prevChar === 0x2d ||
          prevChar === 0x5f
        )
      if (isWordStart) {
        let parenPos = idx + name.length
        while (parenPos < lower.length && isWs(lower.charCodeAt(parenPos))) {
          parenPos += 1
        }
        if (lower[parenPos] === '(') {
          if (!best || idx < best.start) {
            best = { start: idx, name, openParen: parenPos }
          }
          break
        }
      }
      cursor = idx + name.length
    }
  }
  return best
}

function findBalancedParenEnd(css: string, openParenIdx: number): number {
  let depth = 0
  let quote: '"' | "'" | null = null
  for (let i = openParenIdx; i < css.length; i += 1) {
    const ch = css[i]
    if (quote) {
      if (ch === '\\') {
        i += 1
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(') {
      depth += 1
    } else if (ch === ')') {
      depth -= 1
      if (depth === 0) {
        return i
      }
    }
  }
  return -1
}

function stripMatchingCssQuotes(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1).trim()
  }
  return value
}

const CSS_KEYFRAME_PRELUDE_RE = /^(@(?:-webkit-)?keyframes)\s+(.+)$/i
const CSS_KEYFRAME_NAME_RE = /^[a-zA-Z_-][a-zA-Z0-9_-]*$/
const CSS_ANIMATION_PROPS = new Set([
  'animation',
  '-webkit-animation',
  'animation-name',
  '-webkit-animation-name'
])
const CSS_ANIMATION_RESERVED_KEYWORDS = new Set([
  'none',
  'initial',
  'inherit',
  'unset',
  'revert',
  'revert-layer',
  'normal',
  'reverse',
  'alternate',
  'alternate-reverse',
  'forwards',
  'backwards',
  'both',
  'running',
  'paused',
  'infinite',
  'linear',
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'step-start',
  'step-end'
])

function scopeSvgCssRules(css: string, scopeSelector: string): string {
  const keyframePrefix = deriveKeyframePrefix(scopeSelector)
  const keyframeMap = new Map<string, string>()
  collectKeyframeNames(css, keyframePrefix, keyframeMap)
  return scopeSvgCssRulesWithKeyframes(css, scopeSelector, keyframeMap)
}

function deriveKeyframePrefix(scopeSelector: string): string {
  const attrMatch = scopeSelector.match(/="([^"]+)"/)
  const raw = attrMatch?.[1] ?? scopeSelector
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  return `kumi-kf-${cleaned || 'scope'}-`
}

function parseKeyframesPrelude(
  prelude: string
): { readonly atRule: string; readonly name: string } | null {
  const match = prelude.match(CSS_KEYFRAME_PRELUDE_RE)
  if (!match?.[1] || !match[2]) {
    return null
  }
  const name = stripMatchingCssQuotes(match[2].trim())
  if (!CSS_KEYFRAME_NAME_RE.test(name) || CSS_ANIMATION_RESERVED_KEYWORDS.has(name.toLowerCase())) {
    return null
  }
  return { atRule: match[1].toLowerCase(), name }
}

function collectKeyframeNames(css: string, prefix: string, map: Map<string, string>): void {
  let pos = 0
  while (pos < css.length) {
    const openIdx = findNextTopLevelBrace(css, pos)
    if (openIdx === -1) break
    const closeIdx = findMatchingBraceEnd(css, openIdx)
    if (closeIdx === -1) break

    const prelude = css.slice(pos, openIdx).trim()
    const body = css.slice(openIdx + 1, closeIdx)
    pos = closeIdx + 1

    const lowerPrelude = prelude.toLowerCase()
    if (lowerPrelude.startsWith('@media') || lowerPrelude.startsWith('@supports')) {
      collectKeyframeNames(body, prefix, map)
    } else if (
      lowerPrelude.startsWith('@keyframes') ||
      lowerPrelude.startsWith('@-webkit-keyframes')
    ) {
      const parsed = parseKeyframesPrelude(prelude)
      if (parsed) {
        map.set(parsed.name, `${prefix}${parsed.name}`)
      }
    }
  }
}

function scopeSvgCssRulesWithKeyframes(
  css: string,
  scopeSelector: string,
  keyframeMap: ReadonlyMap<string, string>
): string {
  const out: string[] = []
  let pos = 0

  while (pos < css.length) {
    const openIdx = findNextTopLevelBrace(css, pos)
    if (openIdx === -1) {
      const trailing = css.slice(pos).trim()
      if (trailing.length > 0 && !trailing.includes('}')) {
        out.push(trailing)
      }
      break
    }

    const closeIdx = findMatchingBraceEnd(css, openIdx)
    if (closeIdx === -1) {
      break
    }

    const prelude = css.slice(pos, openIdx).trim()
    const body = css.slice(openIdx + 1, closeIdx)
    pos = closeIdx + 1

    if (prelude.length === 0) {
      continue
    }

    const lowerPrelude = prelude.toLowerCase()
    if (lowerPrelude.startsWith('@media') || lowerPrelude.startsWith('@supports')) {
      out.push(`${prelude} { ${scopeSvgCssRulesWithKeyframes(body, scopeSelector, keyframeMap)} }`)
    } else if (
      lowerPrelude.startsWith('@keyframes') ||
      lowerPrelude.startsWith('@-webkit-keyframes')
    ) {
      const parsed = parseKeyframesPrelude(prelude)
      const prefixedName = parsed ? keyframeMap.get(parsed.name) : undefined
      if (parsed && prefixedName) {
        out.push(`${parsed.atRule} ${prefixedName} { ${body} }`)
      }
    } else if (prelude.startsWith('@')) {
      // Drop unknown or global at-rules inside Light DOM SVG styles.
      continue
    } else {
      const selectors = splitTopLevelSelectors(prelude)
        .map((sel) => sel.trim())
        .filter((sel) => sel.length > 0)
        .map((sel) => `${scopeSelector} ${sel}`)
      if (selectors.length > 0) {
        const rewrittenBody =
          keyframeMap.size > 0 ? rewriteAnimationDeclarations(body, keyframeMap) : body
        out.push(`${selectors.join(', ')} {${rewrittenBody}}`)
      }
    }
  }

  return out.join('\n')
}

function rewriteAnimationDeclarations(
  body: string,
  keyframeMap: ReadonlyMap<string, string>
): string {
  const declarations = splitTopLevelDeclarations(body)
  return declarations
    .map((decl) => {
      const colonIdx = findTopLevelColon(decl)
      if (colonIdx === -1) {
        return decl
      }
      const propName = decl.slice(0, colonIdx).trim().toLowerCase()
      if (!CSS_ANIMATION_PROPS.has(propName)) {
        return decl
      }
      const value = decl.slice(colonIdx + 1)
      return `${decl.slice(0, colonIdx + 1)}${rewriteAnimationValue(value, keyframeMap)}`
    })
    .join(';')
}

function splitTopLevelDeclarations(body: string): string[] {
  const parts: string[] = []
  let quote: '"' | "'" | null = null
  let parenDepth = 0
  let start = 0

  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i]
    if (quote) {
      if (ch === '\\') {
        i += 1
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(') {
      parenDepth += 1
    } else if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1
    } else if (ch === ';' && parenDepth === 0) {
      parts.push(body.slice(start, i))
      start = i + 1
    }
  }
  parts.push(body.slice(start))
  return parts
}

function findTopLevelColon(decl: string): number {
  let quote: '"' | "'" | null = null
  let parenDepth = 0
  for (let i = 0; i < decl.length; i += 1) {
    const ch = decl[i]
    if (quote) {
      if (ch === '\\') {
        i += 1
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(') {
      parenDepth += 1
    } else if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1
    } else if (ch === ':' && parenDepth === 0) {
      return i
    }
  }
  return -1
}

function rewriteAnimationValue(value: string, keyframeMap: ReadonlyMap<string, string>): string {
  const out: string[] = []
  let i = 0
  while (i < value.length) {
    const ch = value[i]
    if (ch === '"' || ch === "'") {
      const quote = ch
      let end = i + 1
      while (end < value.length && value[end] !== quote) {
        if (value[end] === '\\') {
          end += 2
        } else {
          end += 1
        }
      }
      const rawInner = value.slice(i + 1, end)
      const mapped = keyframeMap.get(rawInner)
      if (mapped) {
        out.push(`${quote}${mapped}${quote}`)
      } else {
        out.push(value.slice(i, Math.min(value.length, end + 1)))
      }
      i = end + 1
      continue
    }

    const code = value.charCodeAt(i)
    const prevCode = i > 0 ? value.charCodeAt(i - 1) : 0
    if (isCssIdentStart(code) && !isCssIdentChar(prevCode)) {
      let end = i + 1
      while (end < value.length && isCssIdentChar(value.charCodeAt(end))) {
        end += 1
      }
      const token = value.slice(i, end)
      const mapped = value[end] !== '(' ? keyframeMap.get(token) : undefined
      out.push(mapped ?? token)
      i = end
      continue
    }

    out.push(ch ?? '')
    i += 1
  }
  return out.join('')
}

function isCssIdentStart(code: number): boolean {
  return isAsciiAlpha(code) || code === 0x5f || code === 0x2d
}

function isCssIdentChar(code: number): boolean {
  return isCssIdentStart(code) || (code >= 0x30 && code <= 0x39)
}

function findNextTopLevelBrace(css: string, from: number): number {
  let quote: '"' | "'" | null = null
  for (let i = from; i < css.length; i += 1) {
    const ch = css[i]
    if (quote) {
      if (ch === '\\') {
        i += 1
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '{') {
      return i
    }
  }
  return -1
}

function findMatchingBraceEnd(css: string, openBraceIdx: number): number {
  let depth = 0
  let quote: '"' | "'" | null = null
  for (let i = openBraceIdx; i < css.length; i += 1) {
    const ch = css[i]
    if (quote) {
      if (ch === '\\') {
        i += 1
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '{') {
      depth += 1
    } else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        return i
      }
    }
  }
  return -1
}

function splitTopLevelSelectors(selectorList: string): string[] {
  const parts: string[] = []
  let quote: '"' | "'" | null = null
  let parenDepth = 0
  let bracketDepth = 0
  let start = 0

  for (let i = 0; i < selectorList.length; i += 1) {
    const ch = selectorList[i]
    if (quote) {
      if (ch === '\\') {
        i += 1
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(') {
      parenDepth += 1
    } else if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1
    } else if (ch === '[') {
      bracketDepth += 1
    } else if (ch === ']' && bracketDepth > 0) {
      bracketDepth -= 1
    } else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      parts.push(selectorList.slice(start, i))
      start = i + 1
    }
  }

  parts.push(selectorList.slice(start))
  return parts
}

function decodeSvgEntitiesRepeated(input: string): string {
  let current = input
  for (let pass = 0; pass < 3; pass += 1) {
    if (!current.includes('&')) return current
    SVG_ENTITY_RE.lastIndex = 0
    const next = current.replace(
      SVG_ENTITY_RE,
      (full, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
        if (hex !== undefined) {
          return safeSvgCodePoint(Number.parseInt(hex, 16), full)
        }
        if (dec !== undefined) {
          return safeSvgCodePoint(Number.parseInt(dec, 10), full)
        }
        if (named !== undefined) {
          const mapped = SVG_NAMED_ENTITIES[named.toLowerCase()]
          if (mapped !== undefined) {
            return mapped
          }
        }
        return full
      }
    )
    if (next === current) return current
    current = next
  }
  return current
}

function safeSvgCodePoint(codePoint: number, fallback: string): string {
  if (
    !Number.isFinite(codePoint) ||
    codePoint < 0 ||
    codePoint > 0x10ffff ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return fallback
  }
  return String.fromCodePoint(codePoint)
}

function findSvgCommentEnd(svg: string, start: number): number {
  if (svg[start] === '>') return start + 1
  if (svg[start] === '-' && svg[start + 1] === '>') return start + 2
  const len = svg.length
  let pos = start
  while (pos < len) {
    const idx = svg.indexOf('--', pos)
    if (idx === -1) return -1
    if (svg[idx + 2] === '>') return idx + 3
    if (svg[idx + 2] === '!' && svg[idx + 3] === '>') return idx + 4
    pos = idx + 1
  }
  return -1
}

function scanSvgTag(input: string, start: number): ScannedSvgTag | null {
  const len = input.length
  let pos = start + 1
  let isClosing = false

  if (pos < len && input[pos] === '/') {
    isClosing = true
    pos += 1
  }

  const nameStart = pos
  if (pos >= len || !isAsciiAlpha(input.charCodeAt(pos))) {
    return null
  }
  pos += 1
  while (pos < len && isTagChar(input.charCodeAt(pos))) {
    pos += 1
  }

  const rawName = input.slice(nameStart, pos)
  if (!VALID_SVG_TAG_NAME_RE.test(rawName)) {
    return null
  }
  const tagName = rawName.toLowerCase()
  const attrs: ScannedSvgAttr[] = []

  while (pos < len) {
    pos = skipWs(input, pos)
    if (pos >= len) return null
    const ch = input[pos]
    if (ch === '>') {
      return { rawName, tagName, isClosing, selfClosing: false, attrs, endIndex: pos + 1 }
    }
    if (ch === '/') {
      if (input[pos + 1] === '>') {
        return { rawName, tagName, isClosing, selfClosing: true, attrs, endIndex: pos + 2 }
      }
      pos += 1
      continue
    }

    const attrStart = pos
    while (pos < len && isAttrChar(input.charCodeAt(pos))) {
      pos += 1
    }
    if (pos === attrStart) {
      pos += 1
      continue
    }

    const attrRawName = input.slice(attrStart, pos)
    const attrLowerName = attrRawName.toLowerCase()
    pos = skipWs(input, pos)

    let value = ''
    if (pos < len && input[pos] === '=') {
      pos = skipWs(input, pos + 1)
      if (pos < len && (input[pos] === '"' || input[pos] === "'")) {
        const quote = input[pos]
        pos += 1
        const valStart = pos
        while (pos < len && input[pos] !== quote) {
          pos += 1
        }
        value = input.slice(valStart, pos)
        if (pos < len && input[pos] === quote) {
          pos += 1
        }
      } else {
        const valStart = pos
        while (pos < len && !isWs(input.charCodeAt(pos)) && input[pos] !== '>') {
          pos += 1
        }
        value = input.slice(valStart, pos)
      }
    }

    if (!isClosing) {
      attrs.push({ rawName: attrRawName, lowerName: attrLowerName, value })
    }
  }

  return null
}

function findClosingTagStart(input: string, from: number, tagName: string): number {
  const lower = input.toLowerCase()
  const needle = `</${tagName}`
  let pos = from
  while (pos < lower.length) {
    const idx = lower.indexOf(needle, pos)
    if (idx === -1) return -1
    const after = lower[idx + needle.length]
    if (
      after === '>' ||
      after === '/' ||
      after === undefined ||
      isWs(lower.charCodeAt(idx + needle.length))
    ) {
      return idx
    }
    pos = idx + needle.length
  }
  return -1
}

function escapeSvgText(text: string): string {
  return text.replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeSvgAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function skipWs(str: string, pos: number): number {
  let idx = pos
  while (idx < str.length && isWs(str.charCodeAt(idx))) {
    idx += 1
  }
  return idx
}

function isWs(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0c
}

function isAsciiAlpha(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)
}

function isTagChar(code: number): boolean {
  return (
    isAsciiAlpha(code) ||
    (code >= 0x30 && code <= 0x39) ||
    code === 0x2d ||
    code === 0x3a ||
    code === 0x5f
  )
}

function isAttrChar(code: number): boolean {
  return (
    !isWs(code) &&
    code !== 0x3d &&
    code !== 0x3e &&
    code !== 0x2f &&
    code !== 0x22 &&
    code !== 0x27 &&
    code !== 0x3c
  )
}
