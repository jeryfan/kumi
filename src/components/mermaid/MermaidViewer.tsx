// Mermaid diagram viewer with strict securityLevel, module-level serial render queue, React 19 useId sanitization, Kumi theme bridging, and SVG XSS sanitizer.
import { Code, Eye } from 'lucide-react'
import { initialize as initializeMermaid, render as renderMermaid } from 'mermaid'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { cx, sanitizeDomId } from '../../utils/index.js'
import {
  createViewerRegistry,
  FileViewer,
  isAbortError,
  LightboxOverlay,
  readSourceAsText,
  useViewerStageControls,
  useViewerStatus,
  useViewerToolbarActions,
  ViewerStateView,
  ZoomableStage,
  type FileViewerLabels,
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource,
  type ViewerToolbarAction
} from '../viewer/index.js'
import { useStableViewerSource } from '../viewer/useStableViewerSource.js'

export type MermaidThemeOption = 'auto' | 'default' | 'dark' | 'forest' | 'neutral'

export type MermaidViewMode = 'rendered' | 'source'

export interface MermaidViewerLabels {
  /** Toolbar action label when in rendered mode to switch to Mermaid source view. */
  readonly showSource: string
  /** Toolbar action label when in source mode to switch back to rendered diagram view. */
  readonly showRendered: string
  /** Accessible region label for the rendered Mermaid diagram container. */
  readonly diagram: string
  /** Accessible region label for the raw Mermaid source code container. */
  readonly source: string
  /** Error message shown when Mermaid diagram source text is empty. */
  readonly emptySource: string
}

export const DEFAULT_MERMAID_VIEWER_LABELS: MermaidViewerLabels = {
  showSource: 'Show Mermaid source',
  showRendered: 'Show rendered diagram',
  diagram: 'Mermaid diagram',
  source: 'Mermaid source',
  emptySource: 'Mermaid diagram source is empty.'
}

export interface MermaidViewerOptions {
  /** Diagram color theme; `'auto'` detects enclosing `[data-theme="dark"]` or `.dark` scope and bridges Kumi CSS tokens (defaults to `'auto'`). */
  readonly theme?: MermaidThemeOption
  /** Controlled display mode: rendered diagram or raw Mermaid source. */
  readonly viewMode?: MermaidViewMode
  /** Default display mode when uncontrolled: rendered diagram or source code (defaults to `'rendered'`). */
  readonly defaultViewMode?: MermaidViewMode
  /** Callback invoked whenever the viewer switches between rendered and source views. */
  readonly onViewModeChange?: (mode: MermaidViewMode) => void
  /** Optional label overrides for Mermaid-specific controls, regions, and empty-source state. */
  readonly labels?: Partial<MermaidViewerLabels>
}

export interface MermaidViewerProps
  extends Omit<StandaloneViewerProps, 'labels'>, Omit<MermaidViewerOptions, 'labels'> {
  readonly labels?: Partial<FileViewerLabels & MermaidViewerLabels>
}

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
  return sanitizeDomId('kumi-mermaid', rawId)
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
const DANGEROUS_CSS_AT_RULES = new Set([
  'import',
  'charset',
  'namespace',
  'font-face',
  'page',
  'layer',
  'property',
  'counter-style'
])
const DANGEROUS_CSS_RULES_RE =
  /@(?:import|charset|namespace|font-face|page|layer|property|counter-style)\b[^;{]*(?:;|\{[^{}]*\})?|expression\s*\([^)]*\)|-moz-binding\s*:[^;"]*|behavior\s*:[^;"]*/gi

export interface SanitizeMermaidSvgOptions {
  /** Optional CSS scope selector prefixed onto every `<style>` rule to prevent Light DOM style leakage. */
  readonly scopeSelector?: string
}

interface OpenTagEntry {
  readonly tagName: string
  readonly rawName: string
}

/**
 * Sanitizes rendered Mermaid SVG markup before DOM insertion.
 * Enforces strict tag and attribute allowlists for both SVG and `<foreignObject>` scopes,
 * tracks separate SVG and `<foreignObject>` tag stacks to drop unmatched closing tags (`</svg>`, `</foreignObject>`),
 * and strips executable/network/scripting tags, attributes, and dangerous CSS in `<style>`/`style`.
 */
export function sanitizeMermaidSvg(svg: string, options?: SanitizeMermaidSvgOptions): string {
  if (typeof svg !== 'string' || svg.length === 0) {
    return ''
  }

  const out: string[] = []
  const dropStack: string[] = []
  const svgStack: OpenTagEntry[] = []
  const foreignObjectStack: OpenTagEntry[] = []
  let svgDepth = 0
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
      if (
        !isClosing &&
        !selfClosing &&
        (SVG_DROP_BODY_TAGS.has(tagName) ||
          (foreignObjectDepth > 0 && (tagName === 'svg' || tagName === 'math')))
      ) {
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

    // Handle <style> elements: drop if inside foreignObject or outside <svg>, sanitize CSS in SVG scope.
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
      if (foreignObjectDepth === 0 && svgDepth > 0) {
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

    if (foreignObjectDepth > 0) {
      if (isClosing) {
        if (tagName === 'foreignobject') {
          flushOpenTags(foreignObjectStack, out)
          const foIdx = findLastOpenTagIndex(svgStack, 'foreignobject')
          if (foIdx !== -1) {
            closeOpenTagsDownTo(svgStack, foIdx, rawName, out)
            foreignObjectDepth -= 1
          }
        } else if (FOREIGN_OBJECT_ALLOWED_TAGS.has(tagName) && !VOID_HTML_TAGS.has(tagName)) {
          const matchIdx = findLastOpenTagIndex(foreignObjectStack, tagName)
          if (matchIdx !== -1) {
            closeOpenTagsDownTo(foreignObjectStack, matchIdx, rawName, out)
          }
        }
        continue
      }

      if (!FOREIGN_OBJECT_ALLOWED_TAGS.has(tagName)) {
        continue
      }

      const cleanAttrs = filterSvgAttributes(attrs, true)
      const attrPart = cleanAttrs.length > 0 ? ` ${cleanAttrs.join(' ')}` : ''
      if (VOID_HTML_TAGS.has(tagName)) {
        out.push(`<${rawName}${attrPart}>`)
      } else if (selfClosing) {
        // HTML5 ignores self-closing syntax on non-void tags inside <foreignObject>; emit an explicit close tag.
        out.push(`<${rawName}${attrPart}></${rawName}>`)
      } else {
        foreignObjectStack.push({ tagName, rawName })
        out.push(`<${rawName}${attrPart}>`)
      }
      continue
    }

    if (!SVG_ALLOWED_TAGS.has(tagName)) {
      continue
    }

    if (isClosing) {
      if (tagName === 'svg') {
        if (svgDepth === 0) {
          continue
        }
        const matchIdx = findLastOpenTagIndex(svgStack, 'svg')
        if (matchIdx !== -1) {
          closeOpenTagsDownTo(svgStack, matchIdx, rawName, out)
          svgDepth -= 1
        }
      } else {
        const matchIdx = findLastOpenTagIndexWithinSvgScope(svgStack, tagName)
        if (matchIdx !== -1) {
          closeOpenTagsDownTo(svgStack, matchIdx, rawName, out)
        }
      }
      continue
    }

    if (tagName === 'foreignobject' && svgDepth === 0) {
      continue
    }

    const cleanAttrs = filterSvgAttributes(attrs, false)
    const attrPart = cleanAttrs.length > 0 ? ` ${cleanAttrs.join(' ')}` : ''
    if (selfClosing) {
      out.push(`<${rawName}${attrPart} />`)
    } else {
      svgStack.push({ tagName, rawName })
      if (tagName === 'svg') {
        svgDepth += 1
      } else if (tagName === 'foreignobject') {
        foreignObjectDepth += 1
      }
      out.push(`<${rawName}${attrPart}>`)
    }
  }

  flushOpenTags(foreignObjectStack, out)
  flushOpenTags(svgStack, out)

  return out.join('')
}

const MermaidStandaloneOptionsContext = createContext<MermaidViewerOptions | null>(null)

function MermaidStandaloneDiagram({
  context
}: {
  readonly context: ViewerRenderContext
}): ReactNode {
  const options = useContext(MermaidStandaloneOptionsContext)
  return <MermaidDiagram context={context} options={options ?? undefined} />
}

/**
 * Standalone Mermaid diagram viewer sharing FileViewer chrome, ZoomableStage, LightboxOverlay, and two-stage loading.
 */
export function MermaidViewer({
  source,
  name = 'diagram.mmd',
  size,
  theme = 'auto',
  viewMode,
  defaultViewMode = 'rendered',
  onViewModeChange,
  labels,
  unstyled = false,
  className,
  ...viewerProps
}: MermaidViewerProps): ReactNode {
  const stableSource = useStableViewerSource(source)
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'text/vnd.mermaid',
      extension: 'mmd',
      size,
      source: stableSource
    }),
    [name, size, stableSource]
  )

  const mermaidLabels = useMemo<Partial<MermaidViewerLabels> | undefined>(() => {
    if (!labels) return undefined
    const extracted: Partial<MermaidViewerLabels> = {
      ...(labels.showSource !== undefined ? { showSource: labels.showSource } : {}),
      ...(labels.showRendered !== undefined ? { showRendered: labels.showRendered } : {}),
      ...(labels.diagram !== undefined ? { diagram: labels.diagram } : {}),
      ...(labels.source !== undefined ? { source: labels.source } : {}),
      ...(labels.emptySource !== undefined ? { emptySource: labels.emptySource } : {})
    }
    return Object.keys(extracted).length > 0 ? extracted : undefined
  }, [
    labels?.diagram,
    labels?.emptySource,
    labels?.showRendered,
    labels?.showSource,
    labels?.source
  ])

  const options = useMemo<MermaidViewerOptions>(
    () => ({
      theme,
      viewMode,
      defaultViewMode,
      onViewModeChange,
      labels: mermaidLabels
    }),
    [defaultViewMode, mermaidLabels, onViewModeChange, theme, viewMode]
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
      render: (ctx) => <MermaidStandaloneDiagram context={ctx} />
    }
    return createViewerRegistry().use(plugin)
  }, [])

  return (
    <MermaidStandaloneOptionsContext.Provider value={options}>
      <FileViewer
        {...viewerProps}
        labels={labels}
        unstyled={unstyled}
        className={cx(!unstyled && 'kumi-mermaid-root', className) || undefined}
        resource={resource}
        registry={registry}
      />
    </MermaidStandaloneOptionsContext.Provider>
  )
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
  const mermaidLabels = useMemo<MermaidViewerLabels>(
    () => mergeMermaidViewerLabels(options?.labels),
    [options?.labels]
  )
  const controlledViewMode = options?.viewMode
  const onViewModeChange = options?.onViewModeChange
  const [uncontrolledViewMode, setUncontrolledViewMode] = useState<MermaidViewMode>(
    options?.defaultViewMode ?? 'rendered'
  )
  const isControlledViewMode = controlledViewMode !== undefined
  const viewMode: MermaidViewMode = isControlledViewMode ? controlledViewMode : uncontrolledViewMode

  const setViewMode = useCallback(
    (next: MermaidViewMode) => {
      if (next === viewMode) return
      if (!isControlledViewMode) {
        setUncontrolledViewMode(next)
      }
      onViewModeChange?.(next)
    },
    [isControlledViewMode, onViewModeChange, viewMode]
  )

  const containerRef = useRef<HTMLDivElement | null>(null)
  const [themeRevision, setThemeRevision] = useState(0)
  const [retryNonce, setRetryNonce] = useState(0)
  const handleRetry = useCallback(() => {
    setRetryNonce((n) => n + 1)
  }, [])
  const [state, setState] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly sourceVersion: number
    readonly theme: MermaidThemeOption
    readonly status: 'loading' | 'ready' | 'error'
    readonly code: string
    readonly codeLoaded: boolean
    readonly svg: string
    readonly error?: Error
  }>({
    source: resolvedSource,
    sourceVersion: 0,
    theme: themeOption,
    status: 'loading',
    code: resolvedSource.kind === 'text' ? resolvedSource.text : '',
    codeLoaded: resolvedSource.kind === 'text',
    svg: ''
  })

  useEffect(() => {
    if (themeOption !== 'auto' || typeof MutationObserver === 'undefined') {
      return
    }
    const el = containerRef.current
    if (!el) return
    let lastSignature = resolveMermaidRenderConfig(themeOption, el).signature
    const observer = new MutationObserver(() => {
      const nextSignature = resolveMermaidRenderConfig(themeOption, el).signature
      if (nextSignature !== lastSignature) {
        lastSignature = nextSignature
        setThemeRevision((rev) => rev + 1)
      }
    })
    let node: Element | null = el
    while (node) {
      observer.observe(node, {
        attributes: true,
        attributeFilter: ['data-theme', 'class', 'style']
      })
      node = node.parentElement
    }
    return () => {
      observer.disconnect()
    }
  }, [themeOption])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    let loadedCode = resolvedSource.kind === 'text' ? resolvedSource.text : ''
    let hasLoadedCode = resolvedSource.kind === 'text'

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
        code: resolvedSource.kind === 'text' ? resolvedSource.text : sameSource ? prev.code : '',
        codeLoaded: resolvedSource.kind === 'text' ? true : sameSource ? prev.codeLoaded : false,
        svg: ''
      }
    })

    const run = async () => {
      const code = await readSourceAsText(resolvedSource, { signal: controller.signal })
      if (!active || controller.signal.aborted) return
      loadedCode = code
      hasLoadedCode = true

      const trimmed = code.trim()
      if (trimmed.length === 0) {
        throw new Error(mermaidLabels.emptySource)
      }

      const resolvedConfig = resolveMermaidRenderConfig(themeOption, containerRef.current)
      const sanitizedSvg = await enqueueMermaidRender(async () => {
        if (!active || controller.signal.aborted) {
          return ''
        }
        try {
          initializeMermaid({
            startOnLoad: false,
            securityLevel: 'strict',
            theme: resolvedConfig.theme,
            ...(resolvedConfig.themeVariables
              ? { themeVariables: resolvedConfig.themeVariables }
              : {})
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
        codeLoaded: true,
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
        code: loadedCode,
        codeLoaded: hasLoadedCode,
        svg: '',
        error
      }))
    })

    return () => {
      active = false
      controller.abort()
    }
  }, [mermaidLabels.emptySource, renderId, resolvedSource, retryNonce, themeOption, themeRevision])

  const isCurrent = state.source === resolvedSource && state.theme === themeOption
  const status = isCurrent ? state.status : 'loading'
  const error = isCurrent ? state.error : undefined
  const codeLoaded = isCurrent ? state.codeLoaded : resolvedSource.kind === 'text'
  const sourceVersion = state.sourceVersion

  // When raw diagram text loaded successfully (even if Mermaid syntax rendering failed), keep FileViewer in 'ready'
  // so the Source toggle toolbar button remains accessible for inspecting broken diagram syntax.
  const reportedStatus: 'loading' | 'ready' | 'error' =
    status === 'error' && codeLoaded ? 'ready' : status
  useViewerStatus(reportedStatus, reportedStatus === 'error' ? error : undefined)

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'mermaid-toggle-source',
        label: viewMode === 'source' ? mermaidLabels.showRendered : mermaidLabels.showSource,
        icon: viewMode === 'source' ? <Eye size={15} /> : <Code size={15} />,
        active: viewMode === 'source',
        onSelect: () => {
          setViewMode(viewMode === 'rendered' ? 'source' : 'rendered')
        }
      }
    ],
    [mermaidLabels.showRendered, mermaidLabels.showSource, setViewMode, viewMode]
  )
  useViewerToolbarActions(toolbarActions)

  const diagramMarkup = (
    <div
      role="region"
      aria-label={mermaidLabels.diagram}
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
          role="region"
          aria-label={mermaidLabels.source}
          data-slot="mermaid-source"
          className={cx(!unstyled && 'kumi-mermaid-source') || undefined}
        >
          <pre className={cx(!unstyled && 'kumi-mermaid-source-pre') || undefined}>
            <code>{isCurrent ? state.code : ''}</code>
          </pre>
        </div>
      ) : status === 'error' && codeLoaded ? (
        <ViewerStateView
          kind="error"
          resource={resource}
          error={error}
          onRetry={handleRetry}
          labels={labels}
          unstyled={unstyled}
        />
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

function mergeMermaidViewerLabels(overrides?: Partial<MermaidViewerLabels>): MermaidViewerLabels {
  if (!overrides) {
    return DEFAULT_MERMAID_VIEWER_LABELS
  }
  return {
    ...DEFAULT_MERMAID_VIEWER_LABELS,
    ...overrides
  }
}

interface ResolvedMermaidThemeConfig {
  readonly theme: 'default' | 'base' | 'dark' | 'forest' | 'neutral'
  readonly themeVariables?: Readonly<Record<string, string | boolean>>
  readonly signature: string
}

const KUMI_MERMAID_FALLBACK_LIGHT = {
  surface: '#ffffff',
  surfaceSubtle: '#f4f4f5',
  borderStrong: 'rgba(17, 24, 39, 0.165)',
  fg: '#141518',
  fgMuted: '#656b76',
  ring: '#4b718a'
} as const

const KUMI_MERMAID_FALLBACK_DARK = {
  surface: '#15171b',
  surfaceSubtle: '#1b1d22',
  borderStrong: 'rgba(255, 255, 255, 0.17)',
  fg: '#ededef',
  fgMuted: '#8b919c',
  ring: '#7ba3be'
} as const

function resolveMermaidRenderConfig(
  option: MermaidThemeOption,
  element: HTMLElement | null
): ResolvedMermaidThemeConfig {
  if (option !== 'auto') {
    return { theme: option, signature: `explicit:${option}` }
  }

  const isDark = resolveAutoDarkMode(element)
  const fallbackTheme = isDark ? 'dark' : 'default'

  if (!element || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return { theme: fallbackTheme, signature: `auto-fallback:${fallbackTheme}` }
  }

  const computed = window.getComputedStyle(element)
  const surface = readCssVar(computed, '--kumi-surface')
  const surfaceSubtle = readCssVar(computed, '--kumi-surface-subtle')
  const borderStrong = readCssVar(computed, '--kumi-border-strong')
  const fg = readCssVar(computed, '--kumi-fg')
  const fgMuted = readCssVar(computed, '--kumi-fg-muted')
  const ring = readCssVar(computed, '--kumi-ring')
  const fontSans = readCssVar(computed, '--kumi-font-sans')

  const hasKumiTokens = Boolean(surface || surfaceSubtle || borderStrong || fg || fgMuted || ring)
  if (!hasKumiTokens) {
    return { theme: fallbackTheme, signature: `auto-fallback:${fallbackTheme}` }
  }

  const defaults = isDark ? KUMI_MERMAID_FALLBACK_DARK : KUMI_MERMAID_FALLBACK_LIGHT
  const resolvedSurface = surface || defaults.surface
  const resolvedSurfaceSubtle = surfaceSubtle || defaults.surfaceSubtle
  const resolvedBorderStrong = borderStrong || defaults.borderStrong
  const resolvedFg = fg || defaults.fg
  const resolvedFgMuted = fgMuted || defaults.fgMuted
  const resolvedRing = ring || defaults.ring

  const themeVariables: Record<string, string | boolean> = {
    darkMode: isDark,
    background: resolvedSurface,
    mainBkg: resolvedSurfaceSubtle,
    primaryColor: resolvedSurfaceSubtle,
    primaryTextColor: resolvedFg,
    primaryBorderColor: resolvedBorderStrong,
    secondaryColor: resolvedSurface,
    secondaryTextColor: resolvedFg,
    secondaryBorderColor: resolvedRing,
    tertiaryColor: resolvedSurface,
    tertiaryTextColor: resolvedFg,
    tertiaryBorderColor: resolvedBorderStrong,
    lineColor: resolvedFgMuted,
    arrowheadColor: resolvedFgMuted,
    textColor: resolvedFg,
    titleColor: resolvedFg,
    nodeBorder: resolvedBorderStrong,
    nodeTextColor: resolvedFg,
    clusterBkg: resolvedSurface,
    clusterBorder: resolvedBorderStrong,
    edgeLabelBackground: resolvedSurface,
    defaultLinkColor: resolvedRing,
    actorBkg: resolvedSurfaceSubtle,
    actorBorder: resolvedBorderStrong,
    noteBkgColor: resolvedSurfaceSubtle,
    noteTextColor: resolvedFg,
    noteBorderColor: resolvedRing,
    ...(fontSans ? { fontFamily: fontSans } : {})
  }

  const signature = [
    'auto-base',
    isDark ? 'dark' : 'light',
    resolvedSurface,
    resolvedSurfaceSubtle,
    resolvedBorderStrong,
    resolvedFg,
    resolvedFgMuted,
    resolvedRing,
    fontSans
  ].join('|')

  return { theme: 'base', themeVariables, signature }
}

function resolveAutoDarkMode(element: HTMLElement | null): boolean {
  if (!element) {
    return false
  }
  const scoped = element.closest('[data-theme], .dark')
  if (!scoped) {
    return false
  }
  const dataTheme = scoped.getAttribute('data-theme')
  if (dataTheme === 'dark') {
    return true
  }
  if (dataTheme !== null && dataTheme !== '') {
    return false
  }
  return scoped.classList.contains('dark')
}

function readCssVar(computed: CSSStyleDeclaration, propertyName: string): string {
  const value = computed.getPropertyValue(propertyName).trim()
  if (value.length === 0 || value.includes('var(')) {
    return ''
  }
  return value
}

function findLastOpenTagIndex(stack: readonly OpenTagEntry[], tagName: string): number {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i]?.tagName === tagName) {
      return i
    }
  }
  return -1
}

function findLastOpenTagIndexWithinSvgScope(
  stack: readonly OpenTagEntry[],
  tagName: string
): number {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const entry = stack[i]
    if (!entry) continue
    if (entry.tagName === tagName) {
      return i
    }
    if (entry.tagName === 'svg') {
      return -1
    }
  }
  return -1
}

function closeOpenTagsDownTo(
  stack: OpenTagEntry[],
  matchIdx: number,
  closingRawName: string,
  out: string[]
): void {
  for (let i = stack.length - 1; i > matchIdx; i -= 1) {
    const unclosed = stack[i]
    if (unclosed) {
      out.push(`</${unclosed.rawName}>`)
    }
  }
  stack.length = matchIdx
  out.push(`</${closingRawName}>`)
}

function flushOpenTags(stack: OpenTagEntry[], out: string[]): void {
  while (stack.length > 0) {
    const unclosed = stack.pop()
    if (unclosed) {
      out.push(`</${unclosed.rawName}>`)
    }
  }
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

const SAFE_ARIA_ATTR_RE = /^aria-[a-z0-9-]+$/
const SAFE_DATA_ATTR_RE = /^data-[a-z0-9_.-]+$/
const SAFE_SVG_XMLNS_VALUES = new Set([
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xhtml'
])
const SAFE_FOREIGN_OBJECT_XMLNS_VALUES = new Set(['http://www.w3.org/1999/xhtml'])

// Strict allowlist of safe SVG layout, geometry, typography, presentation, marker, gradient, filter, and a11y attributes.
const SVG_ALLOWED_ATTRS = new Set([
  'id',
  'class',
  'style',
  'role',
  'lang',
  'dir',
  'xml:space',
  'xml:lang',
  'xmlns',
  'viewbox',
  'preserveaspectratio',
  'width',
  'height',
  'x',
  'y',
  'transform',
  'transform-origin',
  'version',
  'baseprofile',
  'd',
  'points',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x1',
  'y1',
  'x2',
  'y2',
  'pathlength',
  'dx',
  'dy',
  'rotate',
  'textlength',
  'lengthadjust',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'baseline-shift',
  'writing-mode',
  'direction',
  'unicode-bidi',
  'letter-spacing',
  'word-spacing',
  'text-decoration',
  'font-family',
  'font-size',
  'font-size-adjust',
  'font-stretch',
  'font-style',
  'font-variant',
  'font-weight',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-opacity',
  'stroke-width',
  'paint-order',
  'vector-effect',
  'color',
  'opacity',
  'visibility',
  'display',
  'overflow',
  'clip-path',
  'clip-rule',
  'mask',
  'filter',
  'shape-rendering',
  'text-rendering',
  'image-rendering',
  'color-interpolation',
  'color-interpolation-filters',
  'pointer-events',
  'cursor',
  'isolation',
  'mix-blend-mode',
  'marker',
  'marker-start',
  'marker-mid',
  'marker-end',
  'markerwidth',
  'markerheight',
  'markerunits',
  'refx',
  'refy',
  'orient',
  'gradientunits',
  'gradienttransform',
  'spreadmethod',
  'fx',
  'fy',
  'fr',
  'offset',
  'stop-color',
  'stop-opacity',
  'patternunits',
  'patterncontentunits',
  'patterntransform',
  'clippathunits',
  'maskunits',
  'maskcontentunits',
  'filterunits',
  'primitiveunits',
  'in',
  'in2',
  'result',
  'mode',
  'stddeviation',
  'edgemode',
  'type',
  'values',
  'flood-color',
  'flood-opacity'
])

// Strict allowlist of safe HTML presentation/table/a11y attributes permitted inside <foreignObject>.
const FOREIGN_OBJECT_ALLOWED_ATTRS = new Set([
  'id',
  'class',
  'style',
  'dir',
  'lang',
  'title',
  'role',
  'xmlns',
  'width',
  'height',
  'colspan',
  'rowspan',
  'align',
  'valign',
  'scope',
  'headers',
  'abbr',
  'start',
  'reversed'
])

function filterSvgAttributes(attrs: readonly ScannedSvgAttr[], inForeignObject: boolean): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  const allowlist = inForeignObject ? FOREIGN_OBJECT_ALLOWED_ATTRS : SVG_ALLOWED_ATTRS

  for (const attr of attrs) {
    if (!VALID_SVG_ATTR_NAME_RE.test(attr.rawName)) continue
    const lower = attr.lowerName
    if (seen.has(lower)) continue
    if (!allowlist.has(lower) && !SAFE_ARIA_ATTR_RE.test(lower) && !SAFE_DATA_ATTR_RE.test(lower)) {
      continue
    }

    const decodedValue = decodeSvgEntitiesRepeated(attr.value)
    if (lower === 'xmlns') {
      const normalizedXmlns = decodedValue.trim()
      const allowedNamespaces = inForeignObject
        ? SAFE_FOREIGN_OBJECT_XMLNS_VALUES
        : SAFE_SVG_XMLNS_VALUES
      if (!allowedNamespaces.has(normalizedXmlns)) {
        continue
      }
      seen.add(lower)
      result.push(`${attr.rawName}="${escapeSvgAttr(normalizedXmlns)}"`)
      continue
    }

    seen.add(lower)
    const sanitizedValue =
      lower === 'style' || (!inForeignObject && SVG_FUNCIRI_ATTRS.has(lower))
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
      stripDangerousCssAtRules(cleaned.replace(/<[^>]*>/g, '').replace(/</g, ' ')).replace(
        DANGEROUS_CSS_RULES_RE,
        ''
      )
    )
    if (cleaned === prev) {
      break
    }
  }
  return cleaned.replace(/</g, ' ')
}

function stripDangerousCssAtRules(css: string): string {
  const out: string[] = []
  const len = css.length
  let pos = 0
  let quote: '"' | "'" | null = null

  while (pos < len) {
    const ch = css[pos]
    if (quote) {
      if (ch === '\\' && pos + 1 < len) {
        out.push(css.slice(pos, pos + 2))
        pos += 2
        continue
      }
      if (ch === quote) {
        quote = null
      }
      out.push(ch ?? '')
      pos += 1
      continue
    }

    if (ch === '"' || ch === "'") {
      quote = ch
      out.push(ch)
      pos += 1
      continue
    }

    if (ch === '@') {
      let nameEnd = pos + 1
      while (nameEnd < len && isCssIdentChar(css.charCodeAt(nameEnd))) {
        nameEnd += 1
      }
      const atName = css.slice(pos + 1, nameEnd).toLowerCase()
      if (DANGEROUS_CSS_AT_RULES.has(atName)) {
        pos = findDangerousAtRuleEnd(css, nameEnd)
        continue
      }
    }

    out.push(ch ?? '')
    pos += 1
  }

  return out.join('')
}

function findDangerousAtRuleEnd(css: string, from: number): number {
  let quote: '"' | "'" | null = null
  let parenDepth = 0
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
    if (ch === '(') {
      parenDepth += 1
    } else if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1
    } else if (parenDepth === 0) {
      if (ch === ';') {
        return i + 1
      }
      if (ch === '{') {
        const closeIdx = findMatchingBraceEnd(css, i)
        return closeIdx === -1 ? css.length : closeIdx + 1
      }
      if (ch === '}') {
        return i
      }
    }
  }
  return css.length
}

const UNSAFE_CSS_FUNCTION_NAMES = ['url', 'image-set', '-webkit-image-set'] as const

interface CssFunctionMatch {
  readonly start: number
  readonly name: string
  readonly openParen: number
}

function stripUnsafeCssFunctions(css: string): string {
  const lower = css.toLowerCase()
  const out: string[] = []
  const cached: Array<CssFunctionMatch | null | undefined> = UNSAFE_CSS_FUNCTION_NAMES.map(
    () => undefined
  )
  let pos = 0

  while (pos < css.length) {
    let best: CssFunctionMatch | null = null
    for (let i = 0; i < UNSAFE_CSS_FUNCTION_NAMES.length; i += 1) {
      const name = UNSAFE_CSS_FUNCTION_NAMES[i]
      if (!name) continue
      let entry = cached[i]
      if (entry === undefined || (entry !== null && entry.start < pos)) {
        entry = findNextNamedCssFunction(lower, pos, name)
        cached[i] = entry
      }
      if (entry !== null && (best === null || entry.start < best.start)) {
        best = entry
      }
    }

    if (best === null) {
      out.push(css.slice(pos))
      break
    }

    if (best.start > pos) {
      out.push(css.slice(pos, best.start))
    }

    const closeIdx = findBalancedParenEnd(css, best.openParen)
    if (closeIdx === -1) {
      out.push('none')
      break
    }

    if (best.name === 'url') {
      const inner = stripMatchingCssQuotes(css.slice(best.openParen + 1, closeIdx).trim())
      if (SAFE_SVG_FRAGMENT_URL_RE.test(inner)) {
        out.push(css.slice(best.start, closeIdx + 1))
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

function findNextNamedCssFunction(
  lower: string,
  from: number,
  name: string
): CssFunctionMatch | null {
  let cursor = from
  while (cursor < lower.length) {
    const idx = lower.indexOf(name, cursor)
    if (idx === -1) return null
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
        return { start: idx, name, openParen: parenPos }
      }
    }
    cursor = idx + name.length
  }
  return null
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

function stripLeadingTopLevelStatements(rawPrelude: string): string {
  let quote: '"' | "'" | null = null
  let parenDepth = 0
  let bracketDepth = 0
  let lastBoundary = -1

  for (let i = 0; i < rawPrelude.length; i += 1) {
    const ch = rawPrelude[i]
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
    } else if (parenDepth === 0 && bracketDepth === 0 && (ch === ';' || ch === '}')) {
      lastBoundary = i
    }
  }

  return lastBoundary === -1 ? rawPrelude : rawPrelude.slice(lastBoundary + 1)
}

function collectKeyframeNames(css: string, prefix: string, map: Map<string, string>): void {
  let pos = 0
  while (pos < css.length) {
    const openIdx = findNextTopLevelBrace(css, pos)
    if (openIdx === -1) break
    const closeIdx = findMatchingBraceEnd(css, openIdx)
    if (closeIdx === -1) break

    const prelude = stripLeadingTopLevelStatements(css.slice(pos, openIdx)).trim()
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
      // Never emit unscoped brace-less trailing CSS fragments into Light DOM.
      break
    }

    const closeIdx = findMatchingBraceEnd(css, openIdx)
    if (closeIdx === -1) {
      break
    }

    const prelude = stripLeadingTopLevelStatements(css.slice(pos, openIdx)).trim()
    const body = css.slice(openIdx + 1, closeIdx)
    pos = closeIdx + 1

    if (prelude.length === 0) {
      continue
    }

    const lowerPrelude = prelude.toLowerCase()
    if (lowerPrelude.startsWith('@media') || lowerPrelude.startsWith('@supports')) {
      const scopedBody = scopeSvgCssRulesWithKeyframes(body, scopeSelector, keyframeMap)
      if (scopedBody.length > 0) {
        out.push(`${prelude} { ${scopedBody} }`)
      }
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
  const len = input.length
  const tagLen = tagName.length
  let pos = from
  while (pos < len) {
    const idx = input.indexOf('</', pos)
    if (idx === -1) return -1
    const nameStart = idx + 2
    const nameEnd = nameStart + tagLen
    if (nameEnd <= len && matchesAsciiLower(input, nameStart, tagName)) {
      if (
        nameEnd === len ||
        input[nameEnd] === '>' ||
        input[nameEnd] === '/' ||
        isWs(input.charCodeAt(nameEnd))
      ) {
        return idx
      }
    }
    pos = idx + 2
  }
  return -1
}

function matchesAsciiLower(input: string, offset: number, lowerExpected: string): boolean {
  for (let i = 0; i < lowerExpected.length; i += 1) {
    let code = input.charCodeAt(offset + i)
    if (code >= 0x41 && code <= 0x5a) {
      code += 0x20
    }
    if (code !== lowerExpected.charCodeAt(i)) {
      return false
    }
  }
  return true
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
