// DOCX viewer running streaming ZIP preflight/sanitization, Shadow DOM docx-preview style isolation, zoom, and in-shadow find.
import { renderAsync } from 'docx-preview'
import { X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  IconButtonAdapter,
  ModalOverlayAdapter,
  useIsomorphicLayoutEffect
} from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import {
  copyToArrayBuffer,
  createViewerRegistry,
  FileViewer,
  isAbortError,
  isSafeViewerUrl,
  readSourceAsBytes,
  useViewerFindMatch,
  useViewerStageControls,
  useViewerStatus,
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource
} from '../viewer/index.js'
import { useStableViewerSource } from '../viewer/useStableViewerSource.js'
import { preflightAndSanitizeDocxZip } from './zipPreflight.js'

export interface DocxViewerOptions {
  /** Maximum total real decompressed bytes allowed across the DOCX ZIP archive (defaults to 50 MiB). */
  readonly maxUncompressedBytes?: number
  /** Maximum allowed decompressed-to-compressed ratio per entry (defaults to 100). */
  readonly maxCompressionRatio?: number
  /** Maximum allowed number of entries inside the DOCX ZIP archive (defaults to 2000). */
  readonly maxEntryCount?: number
  /** Whether docx-preview wraps pages inside its `.docx-wrapper` container (defaults to true). */
  readonly inWrapper?: boolean
  /** Whether docx-preview splits sections into distinct pages (defaults to true). */
  readonly breakPages?: boolean
}

export interface DocxViewerProps extends StandaloneViewerProps, DocxViewerOptions {}

export interface DocxDocumentProps {
  readonly context: ViewerRenderContext
  readonly options?: DocxViewerOptions
}

interface DocxRenderState {
  readonly source: ViewerRenderContext['resolvedSource']
  readonly status: 'loading' | 'ready' | 'error'
  readonly renderVersion: number
  readonly styleHtml: string
  readonly bodyHtml: string
  readonly error?: Error
}

interface ShadowContainers {
  readonly shadowRoot: ShadowRoot
  readonly styleContainer: HTMLDivElement
  readonly bodyContainer: HTMLDivElement
}

const WHEEL_ZOOM_STEP = 0.12

const SHADOW_THEME_STYLES = `
:host {
  display: block;
  box-sizing: border-box;
  color: var(--kumi-fg, #181a1f);
  font-family: var(--kumi-font-sans, ui-sans-serif, system-ui, sans-serif);
}

.kumi-docx-body {
  display: block;
  box-sizing: border-box;
}

.kumi-docx-body .docx-wrapper {
  background: transparent;
  padding: 16px;
}

.kumi-docx-body section.docx,
.kumi-docx-body .docx,
.kumi-docx-body > section.docx {
  background-color: #ffffff;
  color: #181a1f;
}

.kumi-docx-body section.docx {
  box-shadow: var(--kumi-shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.06));
  border: 1px solid var(--kumi-border, #e2e5ea);
  border-radius: var(--kumi-radius-sm, 6px);
}

mark[data-kumi-find-mark] {
  border-radius: 2px;
  background-color: color-mix(in srgb, var(--kumi-warning, #d97706) 35%, transparent);
  color: inherit;
}

mark[data-kumi-find-mark][data-active] {
  background-color: var(--kumi-warning, #9a5b00);
  color: var(--kumi-accent-fg, #ffffff);
}
`

const SAFE_DOCX_DATA_IMAGE_SRC_RE =
  /^\s*data:image\/(?:png|jpeg|jpg|gif|webp|avif|bmp|x-icon);base64,[a-z0-9+/=\s]+\s*$/i
const SAFE_DOCX_IMAGE_SRC_RE =
  /^\s*(?:blob:[^\s"'\\()]+|data:image\/(?:png|jpeg|jpg|gif|webp|avif|bmp|x-icon);base64,[a-z0-9+/=\s]+)\s*$/i
const SAFE_DOCX_CSS_FRAGMENT_RE = /^#[a-zA-Z0-9_.:-]+$/

export interface HardenDocxDomOptions {
  /** When true (matching docx-preview `useBase64URL: true`), blocks `blob:` image URLs and allows only bitmap base64 data URIs. */
  readonly useBase64URL?: boolean
}
const FORBIDDEN_DOCX_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'link',
  'base',
  'meta',
  'form',
  'template',
  'audio',
  'video',
  'source',
  'math',
  'use',
  'feimage',
  'animate',
  'animatetransform',
  'animatemotion',
  'set',
  'foreignobject'
])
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
const CSS_HEX_DIGIT_RE = /[0-9a-fA-F]/
const CSS_AT_RULE_RE = /@(?:import|charset|namespace|font-face)\b[^;{]*(?:;|\{[^{}]*\})?/gi

/**
 * Standalone DOCX viewer sharing FileViewer chrome, streaming ZIP security preflight,
 * Shadow DOM style isolation, ZoomableStage, and in-document find.
 */
export function DocxViewer({
  source,
  name = 'document.docx',
  size,
  maxUncompressedBytes,
  maxCompressionRatio,
  maxEntryCount,
  inWrapper = true,
  breakPages = true,
  ...viewerProps
}: DocxViewerProps): ReactNode {
  const stableSource = useStableViewerSource(source)
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx',
      size,
      source: stableSource
    }),
    [name, size, stableSource]
  )

  const options = useMemo<DocxViewerOptions>(
    () => ({
      maxUncompressedBytes,
      maxCompressionRatio,
      maxEntryCount,
      inWrapper,
      breakPages
    }),
    [breakPages, inWrapper, maxCompressionRatio, maxEntryCount, maxUncompressedBytes]
  )

  const registry = useMemo(() => {
    const plugin: ViewerPlugin = {
      id: 'kumi:docx-standalone',
      priority: 20,
      initialStatus: 'loading',
      capabilities: {
        zoom: true,
        find: true,
        fullscreen: true
      },
      canHandle: () => true,
      render: (ctx) => <DocxDocument context={ctx} options={options} />
    }
    return createViewerRegistry().use(plugin)
  }, [options])

  return <FileViewer {...viewerProps} resource={resource} registry={registry} />
}

/**
 * Internal DOCX document body rendered inside FileViewer (used by both DocxViewer and docxViewerPlugin).
 */
export function DocxDocument({ context, options }: DocxDocumentProps): ReactNode {
  const {
    resource,
    resolvedSource,
    zoom,
    setZoom,
    findQuery,
    findCaseSensitive,
    labels,
    unstyled
  } = context
  const stageControls = useViewerStageControls()

  const shadowHostRef = useRef<HTMLDivElement | null>(null)
  const scrollViewportRef = useRef<HTMLDivElement | null>(null)
  const containersRef = useRef<ShadowContainers | null>(null)
  const marksRef = useRef<HTMLElement[]>([])
  const zoomRef = useRef(zoom)

  const [state, setState] = useState<DocxRenderState>({
    source: resolvedSource,
    status: 'loading',
    renderVersion: 0,
    styleHtml: '',
    bodyHtml: ''
  })
  const [naturalSize, setNaturalSize] = useState<{
    readonly width: number
    readonly height: number
  }>({ width: 0, height: 0 })
  const [matchCount, setMatchCount] = useState(0)
  const [activeMatchIdx, setActiveMatchIdx] = useState(0)

  const maxUncompressedBytes = options?.maxUncompressedBytes
  const maxCompressionRatio = options?.maxCompressionRatio
  const maxEntryCount = options?.maxEntryCount
  const inWrapper = options?.inWrapper ?? true
  const breakPages = options?.breakPages ?? true

  const unstyledRef = useRef(unstyled)
  useIsomorphicLayoutEffect(() => {
    zoomRef.current = zoom
    unstyledRef.current = unstyled
  }, [unstyled, zoom])

  useEffect(() => {
    const host = shadowHostRef.current
    if (!host || !host.shadowRoot) return
    ensureShadowContainers(host, unstyled)
  }, [unstyled])

  // Preflight, sanitize, render into inert detached DOM, harden, and atomically mount into ShadowRoot.
  useEffect(() => {
    const host = shadowHostRef.current
    if (!host) return

    const containers = ensureShadowContainers(host, unstyledRef.current)
    containersRef.current = containers

    // Clear stale Shadow DOM content and reset scroll position immediately when switching sources.
    containers.styleContainer.replaceChildren()
    containers.bodyContainer.replaceChildren()
    if (scrollViewportRef.current) {
      scrollViewportRef.current.scrollTop = 0
      scrollViewportRef.current.scrollLeft = 0
    }
    setNaturalSize({ width: 0, height: 0 })

    const controller = new AbortController()
    let active = true

    setState((prev) => ({
      source: resolvedSource,
      status: 'loading',
      renderVersion: prev.renderVersion,
      styleHtml: '',
      bodyHtml: ''
    }))

    const run = async () => {
      const rawBytes = await readSourceAsBytes(resolvedSource, { signal: controller.signal })
      if (!active || controller.signal.aborted) return

      const isolatedBytes = new Uint8Array(copyToArrayBuffer(rawBytes))
      const preflight = await preflightAndSanitizeDocxZip(isolatedBytes, {
        maxUncompressedBytes,
        maxCompressionRatio,
        maxEntryCount,
        signal: controller.signal
      })
      if (!active || controller.signal.aborted) return

      const inertDoc = document.implementation.createHTMLDocument('')
      const stagingStyle = inertDoc.createElement('div')
      const stagingBody = inertDoc.createElement('div')
      const sanitizedBuffer = copyToArrayBuffer(preflight.sanitizedBytes)
      const useBase64URL = true
      await renderAsync(sanitizedBuffer, stagingBody, stagingStyle, {
        inWrapper,
        breakPages,
        useBase64URL,
        ignoreLastRenderedPageBreak: true,
        renderAltChunks: false
      })

      if (!active || controller.signal.aborted) return

      hardenShadowStyles(stagingStyle, { useBase64URL })
      hardenRenderedShadowDom(stagingBody, { useBase64URL })

      const hardenedStyleHtml = stagingStyle.innerHTML
      const hardenedBodyHtml = stagingBody.innerHTML

      const targetDoc = containers.bodyContainer.ownerDocument
      containers.styleContainer.replaceChildren(
        ...Array.from(stagingStyle.childNodes).map((node) => targetDoc.adoptNode(node))
      )
      containers.bodyContainer.replaceChildren(
        ...Array.from(stagingBody.childNodes).map((node) => targetDoc.adoptNode(node))
      )

      const measuredW = host.offsetWidth
      const measuredH = host.offsetHeight
      if (measuredW > 0 && measuredH > 0) {
        setNaturalSize((prev) =>
          prev.width === measuredW && prev.height === measuredH
            ? prev
            : { width: measuredW, height: measuredH }
        )
      }

      setState((prev) => ({
        source: resolvedSource,
        status: 'ready',
        renderVersion: prev.renderVersion + 1,
        styleHtml: hardenedStyleHtml,
        bodyHtml: hardenedBodyHtml
      }))
    }

    run().catch((err: unknown) => {
      if (!active || controller.signal.aborted || isAbortError(err)) return
      containers.styleContainer.replaceChildren()
      containers.bodyContainer.replaceChildren()
      const normalized = err instanceof Error ? err : new Error(String(err))
      setState((prev) => ({
        source: resolvedSource,
        status: 'error',
        renderVersion: prev.renderVersion,
        styleHtml: '',
        bodyHtml: '',
        error: normalized
      }))
    })

    return () => {
      active = false
      controller.abort()
    }
  }, [
    breakPages,
    inWrapper,
    maxCompressionRatio,
    maxEntryCount,
    maxUncompressedBytes,
    resolvedSource
  ])

  const isCurrent = state.source === resolvedSource
  const status = isCurrent ? state.status : 'loading'
  const loadError = isCurrent ? state.error : undefined

  useViewerStatus(status, loadError)

  // Observe natural (unscaled) Shadow host dimensions so outer zoom sizer stays accurate without dead scroll space.
  useEffect(() => {
    const host = shadowHostRef.current
    if (!host) return
    const syncNaturalSize = () => {
      const w = host.offsetWidth
      const h = host.offsetHeight
      if (w > 0 && h > 0) {
        setNaturalSize((prev) =>
          prev.width === w && prev.height === h ? prev : { width: w, height: h }
        )
      }
    }
    syncNaturalSize()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncNaturalSize)
    observer.observe(host)
    return () => {
      observer.disconnect()
    }
  }, [state.renderVersion])

  // Support Ctrl/Cmd + wheel zoom directly inside the DOCX scroll viewport.
  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      stageControls.setFitMode('none')
      const factor = event.deltaY < 0 ? 1 + WHEEL_ZOOM_STEP : 1 / (1 + WHEEL_ZOOM_STEP)
      setZoom(zoomRef.current * factor)
    }
    viewport.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      viewport.removeEventListener('wheel', handleWheel)
    }
  }, [setZoom, stageControls.setFitMode])

  // Measure Fit width / Fit page against the scrollable viewport and first page section (for Fit page) or host dimensions.
  useEffect(() => {
    if (stageControls.fitRequestKey <= 0 || stageControls.fitMode === 'none') {
      return
    }
    const viewport = scrollViewportRef.current
    const host = shadowHostRef.current
    if (!viewport || !host) return
    const availW = viewport.clientWidth - 32
    const availH = viewport.clientHeight - 32
    const firstPage =
      containersRef.current?.bodyContainer.querySelector<HTMLElement>(
        'section.docx, .docx-wrapper > section'
      ) ?? null
    const naturalW = host.offsetWidth > 0 ? host.offsetWidth : (firstPage?.offsetWidth ?? 0)
    const naturalH =
      stageControls.fitMode === 'page' && firstPage && firstPage.offsetHeight > 0
        ? firstPage.offsetHeight
        : host.offsetHeight
    if (availW <= 0 || availH <= 0 || naturalW <= 0 || naturalH <= 0) return
    const ratioW = availW / naturalW
    const ratioH = availH / naturalH
    const targetZoom = stageControls.fitMode === 'width' ? ratioW : Math.min(ratioW, ratioH)
    setZoom(targetZoom)
  }, [setZoom, stageControls.fitMode, stageControls.fitRequestKey, state.renderVersion])

  // Highlight matching substrings inside the ShadowRoot body container when findQuery changes.
  useEffect(() => {
    const containers = containersRef.current
    if (!containers) return

    clearShadowFindMarks(containers.bodyContainer)
    marksRef.current = []

    if (status !== 'ready' || findQuery.length === 0) {
      setMatchCount(0)
      setActiveMatchIdx(0)
      return
    }

    const createdMarks = applyShadowFindMarks(
      containers.bodyContainer,
      findQuery,
      findCaseSensitive
    )
    marksRef.current = createdMarks
    setMatchCount(createdMarks.length)
    setActiveMatchIdx(0)

    return () => {
      clearShadowFindMarks(containers.bodyContainer)
      marksRef.current = []
    }
  }, [findCaseSensitive, findQuery, state.renderVersion, status])

  const clampedMatchIdx =
    matchCount > 0 ? ((activeMatchIdx % matchCount) + matchCount) % matchCount : 0

  // Sync active match highlight attribute and scroll the active match into view.
  useEffect(() => {
    const marks = marksRef.current
    for (let i = 0; i < marks.length; i += 1) {
      const mark = marks[i]
      if (!mark) continue
      if (i === clampedMatchIdx) {
        mark.setAttribute('data-active', '')
        if (typeof mark.scrollIntoView === 'function') {
          mark.scrollIntoView({ block: 'nearest' })
        }
      } else {
        mark.removeAttribute('data-active')
      }
    }
  }, [clampedMatchIdx, findCaseSensitive, findQuery, matchCount, state.renderVersion, status])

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

  const hasMeasuredSize = naturalSize.width > 0 && naturalSize.height > 0

  return (
    <div data-slot="docx-viewer" className={cx(!unstyled && 'kumi-docx-viewer') || undefined}>
      <div
        ref={scrollViewportRef}
        data-slot="docx-scroll-viewport"
        className={cx(!unstyled && 'kumi-docx-scroll-viewport') || undefined}
      >
        <div
          data-slot="docx-zoom-sizer"
          data-sized={hasMeasuredSize ? '' : undefined}
          className={cx(!unstyled && 'kumi-docx-zoom-sizer') || undefined}
          style={
            hasMeasuredSize
              ? {
                  width: `${Math.ceil(naturalSize.width * zoom)}px`,
                  height: `${Math.ceil(naturalSize.height * zoom)}px`
                }
              : undefined
          }
        >
          <div
            data-slot="docx-zoom-scale"
            className={cx(!unstyled && 'kumi-docx-zoom-scale') || undefined}
            style={zoom === 1 ? undefined : { transform: `scale(${zoom})` }}
          >
            <div
              ref={shadowHostRef}
              data-slot="docx-shadow-host"
              className={cx(!unstyled && 'kumi-docx-shadow-host') || undefined}
            />
          </div>
        </div>
      </div>

      <ModalOverlayAdapter
        open={stageControls.fullscreenOpen}
        onOpenChange={stageControls.setFullscreenOpen}
        title={resource.name}
        unstyled={unstyled}
        popupClassName={cx(!unstyled && 'kumi-docx-modal-popup') || undefined}
        viewportClassName={cx(!unstyled && 'kumi-lightbox-viewport') || undefined}
      >
        <div
          data-slot="docx-fullscreen-header"
          className={cx(!unstyled && 'kumi-lightbox-header') || undefined}
        >
          <span className={cx(!unstyled && 'kumi-lightbox-title') || undefined}>
            {resource.name}
          </span>
          <IconButtonAdapter
            label={labels.exitFullscreen}
            icon={<X size={15} />}
            unstyled={unstyled}
            onClick={() => {
              stageControls.setFullscreenOpen(false)
            }}
          />
        </div>
        <div className={cx(!unstyled && 'kumi-docx-fullscreen-body') || undefined}>
          <div className={cx(!unstyled && 'kumi-docx-scroll-viewport') || undefined}>
            {stageControls.fullscreenOpen && isCurrent && status === 'ready' ? (
              <DocxShadowMirror
                styleHtml={state.styleHtml}
                bodyHtml={state.bodyHtml}
                unstyled={unstyled}
              />
            ) : null}
          </div>
        </div>
      </ModalOverlayAdapter>
    </div>
  )
}

interface DocxShadowMirrorProps {
  readonly styleHtml: string
  readonly bodyHtml: string
  readonly unstyled: boolean
}

function DocxShadowMirror({ styleHtml, bodyHtml, unstyled }: DocxShadowMirrorProps): ReactNode {
  const hostRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const containers = ensureShadowContainers(host, unstyled)
    const inertDoc = document.implementation.createHTMLDocument('')
    const stagingStyle = inertDoc.createElement('div')
    const stagingBody = inertDoc.createElement('div')
    stagingStyle.innerHTML = styleHtml
    stagingBody.innerHTML = bodyHtml
    hardenShadowStyles(stagingStyle)
    hardenRenderedShadowDom(stagingBody)
    const targetDoc = containers.bodyContainer.ownerDocument
    containers.styleContainer.replaceChildren(
      ...Array.from(stagingStyle.childNodes).map((node) => targetDoc.adoptNode(node))
    )
    containers.bodyContainer.replaceChildren(
      ...Array.from(stagingBody.childNodes).map((node) => targetDoc.adoptNode(node))
    )
  }, [bodyHtml, styleHtml, unstyled])

  return (
    <div
      ref={hostRef}
      data-slot="docx-shadow-mirror"
      className={cx(!unstyled && 'kumi-docx-shadow-host') || undefined}
    />
  )
}

function ensureShadowContainers(host: HTMLDivElement, unstyled: boolean): ShadowContainers {
  const shadowRoot = host.shadowRoot ?? host.attachShadow({ mode: 'open' })

  const existingStyle = shadowRoot.querySelector('div[data-kumi-docx-styles]')
  let styleContainer: HTMLDivElement
  if (existingStyle instanceof HTMLDivElement) {
    styleContainer = existingStyle
  } else {
    styleContainer = document.createElement('div')
    styleContainer.setAttribute('data-kumi-docx-styles', '')
    shadowRoot.appendChild(styleContainer)
  }

  let themeStyle = shadowRoot.querySelector('style[data-kumi-docx-theme]')
  if (unstyled) {
    themeStyle?.remove()
  } else if (!themeStyle) {
    themeStyle = document.createElement('style')
    themeStyle.setAttribute('data-kumi-docx-theme', '')
    themeStyle.textContent = SHADOW_THEME_STYLES
    shadowRoot.insertBefore(themeStyle, styleContainer.nextSibling)
  }

  const existingBody = shadowRoot.querySelector('div[data-kumi-docx-body]')
  let bodyContainer: HTMLDivElement
  if (existingBody instanceof HTMLDivElement) {
    bodyContainer = existingBody
  } else {
    bodyContainer = document.createElement('div')
    bodyContainer.setAttribute('data-kumi-docx-body', '')
    shadowRoot.appendChild(bodyContainer)
  }

  if (unstyled) {
    bodyContainer.removeAttribute('class')
  } else {
    bodyContainer.className = 'kumi-docx-body'
  }

  return {
    shadowRoot,
    styleContainer,
    bodyContainer
  }
}

function hardenShadowStyles(container: HTMLElement, options: HardenDocxDomOptions = {}): void {
  for (const link of container.querySelectorAll('link')) {
    link.remove()
  }
  for (const styleEl of container.querySelectorAll('style')) {
    const rawCss = styleEl.textContent ?? ''
    if (rawCss.length > 0) {
      styleEl.textContent = sanitizeDocxCss(rawCss, options)
    }
  }
}

function normalizeDocxCssEscapes(rawCss: string): string {
  let css = rawCss
  for (let pass = 0; pass < 4; pass += 1) {
    const next = normalizeDocxCssPass(css)
    if (next === css) {
      break
    }
    css = next
  }
  return css
}

function normalizeDocxCssPass(css: string): string {
  let out = ''
  let i = 0
  const len = css.length

  while (i < len) {
    const ch = css[i]

    // Preserve CSS string literals and their escape sequences (e.g. content: "\"" or "\\").
    if (ch === '"' || ch === "'") {
      const quote = ch
      out += quote
      i += 1
      while (i < len) {
        const sc = css[i]
        if (sc === '\\') {
          if (i + 1 >= len) {
            i += 1
            break
          }
          const escaped = css[i + 1]
          if (escaped === '\r' && css[i + 2] === '\n') {
            i += 3
            continue
          }
          if (escaped === '\n' || escaped === '\r' || escaped === '\f') {
            i += 2
            continue
          }
          out += '\\' + (escaped ?? '')
          i += 2
          continue
        }
        if (sc === quote) {
          out += quote
          i += 1
          break
        }
        // Unescaped newline terminates a malformed CSS string (CSS Syntax Level 3 bad-string-token).
        if (sc === '\n' || sc === '\r' || sc === '\f') {
          out += sc
          i += 1
          break
        }
        out += sc ?? ''
        i += 1
      }
      continue
    }

    // Strip CSS comments outside string literals so u/**/rl(...) and @im/**/port cannot bypass sanitization.
    if (ch === '/' && css[i + 1] === '*') {
      const closeIdx = css.indexOf('*/', i + 2)
      if (closeIdx === -1) {
        break
      }
      i = closeIdx + 2
      continue
    }

    // Decode CSS escapes outside string literals to defeat @\69mport and u\2f *x*\2f rl(...) smuggling.
    if (ch === '\\' && i + 1 < len) {
      const nextChar = css[i + 1] ?? ''
      if (nextChar === '\r' || nextChar === '\n' || nextChar === '\f') {
        out += ch
        i += 1
        continue
      }
      if (CSS_HEX_DIGIT_RE.test(nextChar)) {
        let hexEnd = i + 1
        while (hexEnd < len && hexEnd < i + 7 && CSS_HEX_DIGIT_RE.test(css[hexEnd] ?? '')) {
          hexEnd += 1
        }
        const hex = css.slice(i + 1, hexEnd)
        let advance = hexEnd
        // CSS Syntax Level 3: a single trailing whitespace character after a hex escape is consumed.
        if (advance < len) {
          const ws = css[advance]
          if (ws === '\r' && css[advance + 1] === '\n') {
            advance += 2
          } else if (ws === ' ' || ws === '\t' || ws === '\n' || ws === '\r' || ws === '\f') {
            advance += 1
          }
        }
        const codePoint = Number.parseInt(hex, 16)
        if (Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
          const decoded = String.fromCodePoint(codePoint)
          // Keep decoded quotes/backslashes/newlines escaped so an identifier escape cannot forge a string boundary.
          if (
            decoded === '"' ||
            decoded === "'" ||
            decoded === '\\' ||
            decoded === '\n' ||
            decoded === '\r' ||
            decoded === '\f'
          ) {
            out += css.slice(i, advance)
          } else {
            out += decoded
          }
        }
        i = advance
        continue
      }
      if (nextChar === '"' || nextChar === "'" || nextChar === '\\') {
        out += '\\' + nextChar
      } else {
        out += nextChar
      }
      i += 2
      continue
    }

    out += ch ?? ''
    i += 1
  }

  return out
}

/**
 * Sanitizes DOCX stylesheet and inline style text against comment/escape smuggling, dangerous at-rules,
 * and external network functions (`url()`, `image-set()`, `-webkit-image-set()`).
 */
export function sanitizeDocxCss(rawCss: string, options: HardenDocxDomOptions = {}): string {
  let css = normalizeDocxCssEscapes(rawCss)

  for (let i = 0; i < 4; i += 1) {
    const stripped = css.replace(CSS_AT_RULE_RE, '')
    if (stripped === css) {
      break
    }
    css = normalizeDocxCssEscapes(stripped)
  }

  return stripUnsafeDocxCssFunctions(css, { useBase64URL: options.useBase64URL })
}

function isSafeDocxImageUrl(url: string, useBase64URL = false): boolean {
  return useBase64URL ? SAFE_DOCX_DATA_IMAGE_SRC_RE.test(url) : SAFE_DOCX_IMAGE_SRC_RE.test(url)
}

function stripUnsafeDocxCssFunctions(
  css: string,
  options: { readonly allowImageUrls?: boolean; readonly useBase64URL?: boolean } = {}
): string {
  const allowImageUrls = options.allowImageUrls ?? true
  const useBase64URL = options.useBase64URL ?? false
  const lower = css.toLowerCase()
  const out: string[] = []
  let pos = 0

  while (pos < css.length) {
    const nextIdx = findNextCssFunction(lower, pos, ['url', 'image-set', '-webkit-image-set'])
    if (nextIdx === null) {
      out.push(css.slice(pos))
      break
    }

    if (nextIdx.start > pos) {
      out.push(css.slice(pos, nextIdx.start))
    }

    const closeIdx = findBalancedParenEnd(css, nextIdx.openParen)
    if (closeIdx === -1) {
      out.push('none')
      break
    }

    if (nextIdx.name === 'url') {
      const inner = stripMatchingCssQuotes(css.slice(nextIdx.openParen + 1, closeIdx).trim())
      if (
        inner.length === 0 ||
        SAFE_DOCX_CSS_FRAGMENT_RE.test(inner) ||
        (allowImageUrls && isSafeDocxImageUrl(inner, useBase64URL))
      ) {
        out.push(css.slice(nextIdx.start, closeIdx + 1))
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
        while (parenPos < lower.length && /\s/.test(lower[parenPos] ?? '')) {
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

/**
 * Hardens a detached docx-preview DOM tree prior to mounting into the ShadowRoot:
 * strips executable/foreign tags, event handlers, xlink:href, unsafe CSS/SVG funciri attributes, and untrusted URLs.
 */
export function hardenRenderedShadowDom(
  root: HTMLElement,
  options: HardenDocxDomOptions = {}
): void {
  const useBase64URL = options.useBase64URL ?? false

  // Remove any executable, document-control, media, form, template, MathML, or active SVG elements.
  for (const el of Array.from(root.querySelectorAll('*'))) {
    if (FORBIDDEN_DOCX_TAGS.has(el.localName.toLowerCase())) {
      el.remove()
    }
  }

  hardenShadowStyles(root, options)

  for (const el of root.querySelectorAll('*')) {
    const tag = el.localName.toLowerCase()
    for (const attr of Array.from(el.attributes)) {
      const lowerAttr = attr.name.toLowerCase()
      if (
        lowerAttr.startsWith('on') ||
        lowerAttr === 'xlink:href' ||
        lowerAttr.endsWith(':href') ||
        lowerAttr === 'background' ||
        lowerAttr === 'poster' ||
        lowerAttr === 'srcset' ||
        lowerAttr === 'formaction' ||
        lowerAttr === 'action' ||
        lowerAttr === 'srcdoc' ||
        lowerAttr === 'ping' ||
        (lowerAttr === 'src' && tag !== 'img')
      ) {
        el.removeAttribute(attr.name)
        continue
      }
      if (SVG_FUNCIRI_ATTRS.has(lowerAttr)) {
        const sanitizedAttr = stripUnsafeDocxCssFunctions(normalizeDocxCssEscapes(attr.value), {
          allowImageUrls: false
        })
        if (sanitizedAttr !== attr.value) {
          el.setAttribute(attr.name, sanitizedAttr)
        }
      }
    }

    const inlineStyle = el.getAttribute('style')
    if (inlineStyle) {
      const sanitizedStyle = sanitizeDocxCss(inlineStyle, options)
      if (sanitizedStyle !== inlineStyle) {
        el.setAttribute('style', sanitizedStyle)
      }
    }

    if (tag === 'a' || tag === 'area') {
      const href = el.getAttribute('href')
      if (href !== null) {
        const cleanedHref = stripControlChars(href).trim()
        if (!isSafeViewerUrl(href) || /^data:/i.test(cleanedHref)) {
          el.removeAttribute('href')
        } else if (!cleanedHref.startsWith('#')) {
          el.setAttribute('rel', 'noopener noreferrer')
          el.setAttribute('target', '_blank')
        }
      }
    }

    if (tag === 'img') {
      const src = el.getAttribute('src')
      if (src !== null && !isSafeDocxImageUrl(src, useBase64URL)) {
        el.removeAttribute('src')
      }
    }

    if (tag === 'image') {
      const href = el.getAttribute('href')
      if (href !== null && !isSafeDocxImageUrl(href, useBase64URL)) {
        el.removeAttribute('href')
      }
    }
  }
}

function stripControlChars(input: string): string {
  let result = ''
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      continue
    }
    result += input[i] ?? ''
  }
  return result
}

function clearShadowFindMarks(root: HTMLElement): void {
  const existing = root.querySelectorAll('mark[data-kumi-find-mark]')
  for (const mark of existing) {
    const parent = mark.parentNode
    if (!parent) continue
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark)
    }
    parent.removeChild(mark)
  }
  root.normalize()
}

const FIND_EXCLUDED_TAGS = new Set(['style', 'script', 'noscript', 'template'])

function hasExcludedFindAncestor(node: Node, root: HTMLElement): boolean {
  let parent = node.parentNode
  while (parent && parent !== root) {
    if (
      parent.nodeType === Node.ELEMENT_NODE &&
      FIND_EXCLUDED_TAGS.has(parent.nodeName.toLowerCase())
    ) {
      return true
    }
    parent = parent.parentNode
  }
  return false
}

export function applyShadowFindMarks(
  root: HTMLElement,
  query: string,
  caseSensitive: boolean
): HTMLElement[] {
  const needle = caseSensitive ? query : query.toLowerCase()
  if (needle.length === 0) {
    return []
  }
  const ownerDoc = root.ownerDocument
  const walker = ownerDoc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []

  let current = walker.nextNode()
  while (current) {
    if (
      current.nodeType === Node.TEXT_NODE &&
      current.nodeValue &&
      current.nodeValue.length > 0 &&
      !hasExcludedFindAncestor(current, root)
    ) {
      // Why: NodeFilter.SHOW_TEXT + nodeType === Node.TEXT_NODE guarantees a Text node instance.
      textNodes.push(current as Text)
    }
    current = walker.nextNode()
  }

  const createdMarks: HTMLElement[] = []

  for (const textNode of textNodes) {
    const original = textNode.nodeValue ?? ''
    const haystack = caseSensitive ? original : original.toLowerCase()
    if (!haystack.includes(needle)) {
      continue
    }

    const fragment = ownerDoc.createDocumentFragment()
    let cursor = 0
    while (cursor <= haystack.length - needle.length) {
      const idx = haystack.indexOf(needle, cursor)
      if (idx === -1) break
      if (idx > cursor) {
        fragment.appendChild(ownerDoc.createTextNode(original.slice(cursor, idx)))
      }
      const mark = ownerDoc.createElement('mark')
      mark.setAttribute('data-kumi-find-mark', '')
      mark.textContent = original.slice(idx, idx + needle.length)
      fragment.appendChild(mark)
      createdMarks.push(mark)
      cursor = idx + needle.length
    }
    if (cursor < original.length) {
      fragment.appendChild(ownerDoc.createTextNode(original.slice(cursor)))
    }
    textNode.parentNode?.replaceChild(fragment, textNode)
  }

  return createdMarks
}
