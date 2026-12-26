// Internal zero-dependency selection content capture engine (native img/canvas/video/svg cropping + DOM region text/HTML extraction) for @jeryfan/kumi/annotator (package-private).
import { clamp } from '../../utils/index.js'
import {
  getElementBoundingBox,
  getIframeContentDocument,
  isHardIgnoredElement
} from './domUtils.js'
import type {
  AnnotatorCapture,
  AnnotatorCaptureContext,
  AnnotatorItem,
  AnnotatorRect
} from './types.js'

const MAX_CAPTURE_DIM_PX = 1600
const MAX_CAPTURE_TEXT_LENGTH = 4000
const MAX_CAPTURE_HTML_LENGTH = 8000
const PIN_CONTEXT_CROP_PX = 96
const MAX_MEDIA_DEPTH = 12
const MAX_TEXT_NODES = 1500

const SKIP_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template', 'title', 'head'])

type VisualMediaElement = HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | SVGSVGElement

export interface CaptureExecution {
  readonly sync: AnnotatorCapture | null
  readonly async?: Promise<AnnotatorCapture | null>
}

interface ImageCropResult {
  readonly dataUrl: string
  readonly blob?: Blob
  readonly mimeType: 'image/png'
  readonly width: number
  readonly height: number
}

interface TextHtmlResult {
  readonly text?: string
  readonly html?: string
}

/**
 * Runs zero-dependency built-in capture for an AnnotatorItem.
 * Performs fast synchronous extraction for DOM text/HTML and `<img>`/`<canvas>`/`<video>` cropping,
 * returning an optional async Promise only when inline `<svg>` rasterization is needed.
 */
export function runBuiltinCapture(
  item: AnnotatorItem,
  context: AnnotatorCaptureContext
): CaptureExecution {
  if (typeof document === 'undefined' || context.signal.aborted) {
    return { sync: null }
  }

  const textHtml = extractDomContent(item, context)
  const targetRect = resolveEffectiveCaptureRect(item, context.container)
  const media = targetRect !== null ? findBestOverlappingMedia(item, targetRect, context) : null

  if (media !== null && targetRect !== null) {
    if (isSvgElement(media)) {
      const syncBase = normalizeCapture(textHtml)
      return {
        sync: syncBase,
        async: cropSvgElementAsync(media, targetRect, context.signal).then((svgCrop) => {
          if (context.signal.aborted) {
            return null
          }
          return normalizeCapture({ ...textHtml, ...svgCrop })
        })
      }
    }

    const syncCrop = cropBitmapMediaSync(media, targetRect)
    return {
      sync: normalizeCapture({ ...textHtml, ...syncCrop })
    }
  }

  return {
    sync: normalizeCapture(textHtml)
  }
}

function resolveEffectiveCaptureRect(
  item: AnnotatorItem,
  container: HTMLElement | null
): AnnotatorRect | null {
  if (item.rect.width >= 2 && item.rect.height >= 2) {
    return item.rect
  }
  if (item.kind !== 'pin') {
    return null
  }
  const half = PIN_CONTEXT_CROP_PX / 2
  let left = item.rect.left - half
  let top = item.rect.top - half
  let right = item.rect.left + half
  let bottom = item.rect.top + half

  if (container !== null) {
    const bounds = getElementBoundingBox(container)
    if (bounds.width > 0 && bounds.height > 0) {
      left = clamp(left, bounds.left, bounds.left + bounds.width)
      top = clamp(top, bounds.top, bounds.top + bounds.height)
      right = clamp(right, bounds.left, bounds.left + bounds.width)
      bottom = clamp(bottom, bounds.top, bounds.top + bounds.height)
    }
  }

  const width = right - left
  const height = bottom - top
  if (width < 2 || height < 2) {
    return null
  }
  return { left, top, width, height }
}

function findBestOverlappingMedia(
  item: AnnotatorItem,
  captureRect: AnnotatorRect,
  context: AnnotatorCaptureContext
): VisualMediaElement | null {
  if (item.element !== undefined && isVisualMediaElement(item.element)) {
    const box = getElementBoundingBox(item.element)
    if (computeIntersectionArea(captureRect, box) > 0) {
      return item.element
    }
  }

  const root: Element | null = context.container ?? document.body
  if (root === null) {
    return null
  }

  const candidates = collectVisualMedia(root, context.pierceShadowDom, context.ignoreSelector, 0)
  let best: VisualMediaElement | null = null
  let bestArea = 0

  for (const el of candidates) {
    const box = getElementBoundingBox(el)
    const area = computeIntersectionArea(captureRect, box)
    if (area > bestArea) {
      bestArea = area
      best = el
    }
  }

  return best
}

function collectVisualMedia(
  root: Element | ShadowRoot | Document,
  pierceShadowDom: boolean,
  ignoreSelector: string | undefined,
  depth: number
): VisualMediaElement[] {
  if (depth > MAX_MEDIA_DEPTH) {
    return []
  }
  const results: VisualMediaElement[] = []

  if (isElementNode(root) && isVisualMediaElement(root)) {
    if (!isHardIgnoredElement(root, ignoreSelector)) {
      results.push(root)
    }
  }

  const directMedia = root.querySelectorAll('img, canvas, video, svg')
  for (const node of directMedia) {
    if (isVisualMediaElement(node) && !isHardIgnoredElement(node, ignoreSelector)) {
      // Skip tiny UI icons (<= 24px) inside buttons so DOM cards don't accidentally crop a 14px Lucide icon.
      if (isSvgElement(node)) {
        const rect = getElementBoundingBox(node)
        if (rect.width <= 32 && rect.height <= 32) {
          continue
        }
      }
      results.push(node)
    }
  }

  if (!pierceShadowDom) {
    return results
  }

  const descendants = root.querySelectorAll('*')
  for (const el of descendants) {
    if (isHardIgnoredElement(el, ignoreSelector)) {
      continue
    }
    if (el.shadowRoot !== null) {
      results.push(...collectVisualMedia(el.shadowRoot, true, ignoreSelector, depth + 1))
    }
    if (el.tagName.toLowerCase() === 'iframe') {
      const iframeDoc = getIframeContentDocument(el)
      if (iframeDoc !== null) {
        results.push(...collectVisualMedia(iframeDoc, true, ignoreSelector, depth + 1))
      }
    }
  }

  return results
}

function cropBitmapMediaSync(
  media: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  captureRect: AnnotatorRect
): ImageCropResult | null {
  const mediaBox = getElementBoundingBox(media)
  const renderedRect = resolveRenderedContentRect(media, mediaBox)
  if (renderedRect === null) {
    return null
  }

  const visibleBox = intersectRects(captureRect, mediaBox)
  const intersection = visibleBox !== null ? intersectRects(visibleBox, renderedRect.box) : null
  if (intersection === null || intersection.width < 1 || intersection.height < 1) {
    return null
  }

  const scaleX = renderedRect.naturalWidth / renderedRect.box.width
  const scaleY = renderedRect.naturalHeight / renderedRect.box.height

  const sx = clamp(
    (intersection.left - renderedRect.box.left) * scaleX,
    0,
    renderedRect.naturalWidth
  )
  const sy = clamp(
    (intersection.top - renderedRect.box.top) * scaleY,
    0,
    renderedRect.naturalHeight
  )
  const sw = clamp(intersection.width * scaleX, 1, Math.max(1, renderedRect.naturalWidth - sx))
  const sh = clamp(intersection.height * scaleY, 1, Math.max(1, renderedRect.naturalHeight - sy))

  const dpr = typeof window !== 'undefined' ? clamp(window.devicePixelRatio || 1, 1, 2) : 1
  let outW = Math.max(1, Math.round(intersection.width * dpr))
  let outH = Math.max(1, Math.round(intersection.height * dpr))

  if (outW > MAX_CAPTURE_DIM_PX || outH > MAX_CAPTURE_DIM_PX) {
    const ratio = Math.min(MAX_CAPTURE_DIM_PX / outW, MAX_CAPTURE_DIM_PX / outH)
    outW = Math.max(1, Math.round(outW * ratio))
    outH = Math.max(1, Math.round(outH * ratio))
  }

  return drawCropToPng(media, sx, sy, sw, sh, outW, outH)
}

async function cropSvgElementAsync(
  svg: SVGSVGElement,
  captureRect: AnnotatorRect,
  signal: AbortSignal
): Promise<ImageCropResult | null> {
  if (signal.aborted || typeof XMLSerializer === 'undefined' || typeof Image === 'undefined') {
    return null
  }
  const svgBox = getElementBoundingBox(svg)
  const intersection = intersectRects(captureRect, svgBox)
  if (
    intersection === null ||
    svgBox.width <= 0 ||
    svgBox.height <= 0 ||
    intersection.width < 1 ||
    intersection.height < 1
  ) {
    return null
  }

  // Why: cloneNode(true) on an SVGSVGElement always returns an SVGSVGElement.
  const cloned = svg.cloneNode(true) as SVGSVGElement
  if (!cloned.getAttribute('xmlns')) {
    cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  }
  cloned.setAttribute('width', String(Math.round(svgBox.width)))
  cloned.setAttribute('height', String(Math.round(svgBox.height)))

  let serialized: string
  try {
    serialized = new XMLSerializer().serializeToString(cloned)
  } catch {
    // Why: Exotic SVG subtrees may fail serialization in constrained environments.
    return null
  }

  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`
  const loadedImage = await loadImageAsync(svgDataUrl, signal)
  if (loadedImage === null || signal.aborted) {
    return null
  }

  const dpr = typeof window !== 'undefined' ? clamp(window.devicePixelRatio || 1, 1, 2) : 1
  const naturalW = loadedImage.naturalWidth || Math.round(svgBox.width)
  const naturalH = loadedImage.naturalHeight || Math.round(svgBox.height)
  if (naturalW <= 0 || naturalH <= 0) {
    return null
  }

  const scaleX = naturalW / svgBox.width
  const scaleY = naturalH / svgBox.height
  const sx = clamp((intersection.left - svgBox.left) * scaleX, 0, naturalW)
  const sy = clamp((intersection.top - svgBox.top) * scaleY, 0, naturalH)
  const sw = clamp(intersection.width * scaleX, 1, Math.max(1, naturalW - sx))
  const sh = clamp(intersection.height * scaleY, 1, Math.max(1, naturalH - sy))

  let outW = Math.max(1, Math.round(intersection.width * dpr))
  let outH = Math.max(1, Math.round(intersection.height * dpr))
  if (outW > MAX_CAPTURE_DIM_PX || outH > MAX_CAPTURE_DIM_PX) {
    const ratio = Math.min(MAX_CAPTURE_DIM_PX / outW, MAX_CAPTURE_DIM_PX / outH)
    outW = Math.max(1, Math.round(outW * ratio))
    outH = Math.max(1, Math.round(outH * ratio))
  }

  return drawCropToPng(loadedImage, sx, sy, sw, sh, outW, outH)
}

function loadImageAsync(src: string, signal: AbortSignal): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(null)
      return
    }
    const img = new Image()
    const onLoad = () => {
      cleanup()
      resolve(img)
    }
    const onError = () => {
      cleanup()
      resolve(null)
    }
    const onAbort = () => {
      cleanup()
      resolve(null)
    }
    const cleanup = () => {
      img.removeEventListener('load', onLoad)
      img.removeEventListener('error', onError)
      signal.removeEventListener('abort', onAbort)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    img.addEventListener('load', onLoad, { once: true })
    img.addEventListener('error', onError, { once: true })
    img.src = src
  })
}

function drawCropToPng(
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  outW: number,
  outH: number
): ImageCropResult | null {
  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH

  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    // Why: Minimal DOM environments (e.g. jsdom without canvas) may throw or return null on getContext('2d').
    return null
  }
  if (ctx === null) {
    return null
  }

  try {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH)
    const dataUrl = canvas.toDataURL('image/png')
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      return null
    }
    const blob = dataUrlToBlob(dataUrl)
    return {
      dataUrl,
      ...(blob !== undefined ? { blob } : {}),
      mimeType: 'image/png',
      width: outW,
      height: outH
    }
  } catch {
    // Why: Cross-origin media without CORS taints the offscreen canvas and throws SecurityError on readback.
    return null
  }
}

function resolveRenderedContentRect(
  media: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  box: AnnotatorRect
): {
  readonly box: AnnotatorRect
  readonly naturalWidth: number
  readonly naturalHeight: number
} | null {
  if (box.width <= 0 || box.height <= 0) {
    return null
  }

  let naturalWidth = 0
  let naturalHeight = 0

  if (isImageElement(media)) {
    if (!media.complete || media.naturalWidth <= 0 || media.naturalHeight <= 0) {
      return null
    }
    naturalWidth = media.naturalWidth
    naturalHeight = media.naturalHeight
  } else if (isCanvasElement(media)) {
    if (media.width <= 0 || media.height <= 0) {
      return null
    }
    naturalWidth = media.width
    naturalHeight = media.height
  } else {
    if (media.readyState < 2 || media.videoWidth <= 0 || media.videoHeight <= 0) {
      return null
    }
    naturalWidth = media.videoWidth
    naturalHeight = media.videoHeight
  }

  let objectFit = 'fill'
  if (typeof getComputedStyle === 'function') {
    try {
      objectFit = getComputedStyle(media).objectFit || 'fill'
    } catch {
      // Why: Detached elements or non-standard hosts may throw in getComputedStyle.
    }
  }

  if (objectFit === 'contain' || objectFit === 'scale-down') {
    const scale = Math.min(box.width / naturalWidth, box.height / naturalHeight)
    const finalScale = objectFit === 'scale-down' ? Math.min(1, scale) : scale
    const contentW = naturalWidth * finalScale
    const contentH = naturalHeight * finalScale
    return {
      box: {
        left: box.left + (box.width - contentW) / 2,
        top: box.top + (box.height - contentH) / 2,
        width: contentW,
        height: contentH
      },
      naturalWidth,
      naturalHeight
    }
  }

  if (objectFit === 'cover') {
    const scale = Math.max(box.width / naturalWidth, box.height / naturalHeight)
    const contentW = naturalWidth * scale
    const contentH = naturalHeight * scale
    return {
      box: {
        left: box.left + (box.width - contentW) / 2,
        top: box.top + (box.height - contentH) / 2,
        width: contentW,
        height: contentH
      },
      naturalWidth,
      naturalHeight
    }
  }

  return { box, naturalWidth, naturalHeight }
}

function extractDomContent(item: AnnotatorItem, context: AnnotatorCaptureContext): TextHtmlResult {
  // 1. Direct DOM element pick
  if (item.element !== undefined && item.element.isConnected) {
    const rawText = extractVisibleElementText(item.element)
    const text = truncateText(rawText, MAX_CAPTURE_TEXT_LENGTH)
    const html = truncateHtml(item.element.outerHTML, MAX_CAPTURE_HTML_LENGTH)
    return {
      ...(text ? { text } : {}),
      ...(html ? { html } : {})
    }
  }

  // 2. Marquee region or virtual hit (PDF/OCR) intersecting DOM text
  if (item.rect.width >= 2 && item.rect.height >= 2) {
    const root: Element | null = context.container ?? document.body
    const regionText =
      root !== null
        ? extractIntersectingRegionText(
            root,
            item.rect,
            context.pierceShadowDom,
            context.ignoreSelector
          )
        : ''
    const fallbackText = regionText || item.textPreview?.trim() || ''
    const text = truncateText(fallbackText, MAX_CAPTURE_TEXT_LENGTH)
    return text ? { text } : {}
  }

  if (item.textPreview && item.textPreview.trim().length > 0) {
    return { text: truncateText(item.textPreview.trim(), MAX_CAPTURE_TEXT_LENGTH) }
  }

  return {}
}

function extractVisibleElementText(el: Element): string {
  const tag = el.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea') {
    // Why: tag check guarantees HTMLInputElement or HTMLTextAreaElement with a string value property.
    const val = (el as HTMLInputElement | HTMLTextAreaElement).value
    return normalizeMultilineText(val)
  }
  return normalizeMultilineText(el.textContent ?? '')
}

function extractIntersectingRegionText(
  root: Element,
  regionRect: AnnotatorRect,
  pierceShadowDom: boolean,
  ignoreSelector: string | undefined
): string {
  const segments: string[] = []
  const state = { visited: 0 }
  collectIntersectingTextNodes(
    root,
    regionRect,
    pierceShadowDom,
    ignoreSelector,
    segments,
    state,
    0
  )
  return normalizeMultilineText(segments.join('\n'))
}

function collectIntersectingTextNodes(
  root: Element | ShadowRoot | Document,
  regionRect: AnnotatorRect,
  pierceShadowDom: boolean,
  ignoreSelector: string | undefined,
  out: string[],
  state: { visited: number },
  depth: number
): void {
  if (depth > MAX_MEDIA_DEPTH || state.visited >= MAX_TEXT_NODES) {
    return
  }

  // Why: nodeType === 9 guarantees root is a Document when ownerDocument is null.
  const ownerDoc = root.ownerDocument ?? (root.nodeType === 9 ? (root as Document) : document)
  if (typeof ownerDoc.createTreeWalker !== 'function') {
    return
  }

  const walker = ownerDoc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */)
  let current = walker.nextNode()
  while (current !== null && state.visited < MAX_TEXT_NODES) {
    state.visited += 1
    const raw = current.nodeValue?.trim() ?? ''
    if (raw.length > 0) {
      const parentEl = current.parentElement
      if (
        parentEl !== null &&
        !SKIP_TEXT_TAGS.has(parentEl.tagName.toLowerCase()) &&
        !isHardIgnoredElement(parentEl, ignoreSelector)
      ) {
        const nodeBox = getTextNodeBoundingBox(current, parentEl, ownerDoc)
        if (nodeBox !== null && computeIntersectionArea(regionRect, nodeBox) > 0) {
          out.push(raw)
        }
      }
    }
    current = walker.nextNode()
  }

  if (!pierceShadowDom) {
    return
  }

  const elements = root.querySelectorAll('*')
  for (const el of elements) {
    if (state.visited >= MAX_TEXT_NODES) {
      break
    }
    if (isHardIgnoredElement(el, ignoreSelector)) {
      continue
    }
    if (el.shadowRoot !== null) {
      collectIntersectingTextNodes(
        el.shadowRoot,
        regionRect,
        true,
        ignoreSelector,
        out,
        state,
        depth + 1
      )
    }
    if (el.tagName.toLowerCase() === 'iframe') {
      const iframeDoc = getIframeContentDocument(el)
      if (iframeDoc !== null) {
        collectIntersectingTextNodes(
          iframeDoc,
          regionRect,
          true,
          ignoreSelector,
          out,
          state,
          depth + 1
        )
      }
    }
  }
}

function getTextNodeBoundingBox(
  textNode: Node,
  parentEl: Element,
  ownerDoc: Document
): AnnotatorRect | null {
  if (typeof ownerDoc.createRange === 'function') {
    try {
      const range = ownerDoc.createRange()
      range.selectNodeContents(textNode)
      const rect = range.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        // Translate if inside a same-origin iframe by comparing parent's translated box against its local box.
        const localParent = parentEl.getBoundingClientRect()
        const translatedParent = getElementBoundingBox(parentEl)
        const dx = translatedParent.left - localParent.left
        const dy = translatedParent.top - localParent.top
        return {
          left: rect.left + dx,
          top: rect.top + dy,
          width: rect.width,
          height: rect.height
        }
      }
    } catch {
      // Why: Range geometry is unsupported or unmeasured in minimal DOM environments; fall back to parent element box.
    }
  }
  const fallback = getElementBoundingBox(parentEl)
  return fallback.width > 0 && fallback.height > 0 ? fallback : null
}

function dataUrlToBlob(dataUrl: string): Blob | undefined {
  if (typeof Blob === 'undefined' || typeof atob !== 'function') {
    return undefined
  }
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx < 0) {
    return undefined
  }
  const header = dataUrl.slice(0, commaIdx)
  const payload = dataUrl.slice(commaIdx + 1)
  const mimeMatch = /^data:([^;,]+)/i.exec(header)
  const mimeType = mimeMatch?.[1] ?? 'image/png'
  try {
    const binary = header.includes(';base64') ? atob(payload) : decodeURIComponent(payload)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new Blob([bytes], { type: mimeType })
  } catch {
    // Why: Malformed data URLs or unavailable decoders should not block returning the dataUrl string.
    return undefined
  }
}

function normalizeCapture(
  input: Partial<AnnotatorCapture> | null | undefined
): AnnotatorCapture | null {
  if (!input) {
    return null
  }
  const hasAny =
    Boolean(input.dataUrl) || input.blob !== undefined || Boolean(input.text) || Boolean(input.html)
  if (!hasAny) {
    return null
  }
  return {
    ...(input.dataUrl ? { dataUrl: input.dataUrl } : {}),
    ...(input.blob !== undefined ? { blob: input.blob } : {}),
    ...(input.mimeType ? { mimeType: input.mimeType } : {}),
    ...(typeof input.width === 'number' && input.width > 0 ? { width: input.width } : {}),
    ...(typeof input.height === 'number' && input.height > 0 ? { height: input.height } : {}),
    ...(input.text ? { text: input.text } : {}),
    ...(input.html ? { html: input.html } : {})
  }
}

function intersectRects(a: AnnotatorRect, b: AnnotatorRect): AnnotatorRect | null {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(a.left + a.width, b.left + b.width)
  const bottom = Math.min(a.top + a.height, b.top + b.height)
  const width = right - left
  const height = bottom - top
  if (width <= 0 || height <= 0) {
    return null
  }
  return { left, top, width, height }
}

function computeIntersectionArea(a: AnnotatorRect, b: AnnotatorRect): number {
  const inter = intersectRects(a, b)
  return inter === null ? 0 : inter.width * inter.height
}

function normalizeMultilineText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n')
}

function truncateText(value: string, maxLen: number): string {
  if (value.length <= maxLen) {
    return value
  }
  return `${value.slice(0, maxLen - 1)}…`
}

function truncateHtml(value: string, maxLen: number): string {
  const trimmed = value.trim()
  if (trimmed.length <= maxLen) {
    return trimmed
  }
  return `${trimmed.slice(0, maxLen - 1)}…`
}

function isElementNode(node: Node): node is Element {
  return node.nodeType === 1
}

function isImageElement(el: Element): el is HTMLImageElement {
  return el.tagName.toLowerCase() === 'img'
}

function isCanvasElement(el: Element): el is HTMLCanvasElement {
  return el.tagName.toLowerCase() === 'canvas'
}

function isVideoElement(el: Element): el is HTMLVideoElement {
  return el.tagName.toLowerCase() === 'video'
}

function isSvgElement(el: Element): el is SVGSVGElement {
  return el.tagName.toLowerCase() === 'svg'
}

function isVisualMediaElement(el: Element): el is VisualMediaElement {
  return isImageElement(el) || isCanvasElement(el) || isVideoElement(el) || isSvgElement(el)
}
