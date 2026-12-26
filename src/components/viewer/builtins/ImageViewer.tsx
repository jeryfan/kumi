// Built-in zero-dependency ImageViewer isolating SVG and bitmap images inside <img> with zoom, rotate, checkerboard, and lightbox.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../../utils/index.js'
import { useViewerStageControls, useViewerStatus } from '../context.js'
import { LightboxOverlay } from '../LightboxOverlay.js'
import { isSafeViewerUrl, normalizeViewerUrl } from '../sanitize.js'
import { isAbortError, readSourceAsText } from '../source.js'
import type { ViewerRenderContext, ViewerResolvedSource } from '../types.js'
import { useManagedObjectUrl } from '../useObjectUrl.js'
import { parseXml, type XmlElement } from '../xml.js'
import { ZoomableStage } from '../ZoomableStage.js'

export interface ImageViewerProps {
  readonly context: ViewerRenderContext
}

interface SanitizedSvgState {
  readonly source: ViewerResolvedSource
  readonly sanitizedSource: ViewerResolvedSource | null
  readonly error?: Error
}

const SAFE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml'
])

const SAFE_BITMAP_DATA_URI_RE =
  /^data:image\/(?:png|jpeg|webp|gif)(?:;charset=[a-z0-9._-]+)?(?:;base64)?,/i

const BLOCKED_SVG_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'applet',
  'frame',
  'frameset',
  'handler',
  'listener',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
  'mpath',
  'meta',
  'link',
  'base',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'audio',
  'video',
  'source',
  'track',
  'portal',
  'template'
])

const BLOCKED_SVG_URL_ATTRS = new Set([
  'src',
  'srcdoc',
  'action',
  'formaction',
  'poster',
  'data',
  'codebase',
  'background',
  'ping',
  'dynsrc',
  'lowsrc'
])

const SVG_CSS_ATTRS = new Set([
  'style',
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

const CSS_COMMENT_RE = /\/\*[\s\S]*?\*\//g
const CSS_HEX_ESCAPE_RE = /\\([0-9a-f]{1,6})\s?/gi
const CSS_DANGEROUS_PROTO_RE =
  /(?:javascript|vbscript)\s*:|expression\s*\(|-moz-binding\s*:|behavior\s*:/gi
const CSS_AT_IMPORT_RE = /@import\b[^;]*(?:;|$)/gi
const CSS_URL_FN_RE = /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi

export function ImageViewer({ context }: ImageViewerProps): ReactNode {
  const { resource, resolvedSource, zoom, setZoom, labels, unstyled } = context
  const stageControls = useViewerStageControls()
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [imageError, setImageError] = useState<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly error: Error
  } | null>(null)
  const [asyncSvgState, setAsyncSvgState] = useState<SanitizedSvgState | null>(null)

  const blobType = resolvedSource.kind === 'blob' ? resolvedSource.blob.type : undefined
  const inferredMime = inferImageMimeType(
    resource.name,
    resource.mimeType,
    resource.extension,
    blobType
  )
  const isSvg = inferredMime === 'image/svg+xml'

  const syncSvgState = useMemo<SanitizedSvgState | null>(() => {
    if (!isSvg || resolvedSource.kind === 'url' || resolvedSource.kind === 'blob') {
      return null
    }
    const rawSvg =
      resolvedSource.kind === 'text'
        ? resolvedSource.text
        : new TextDecoder('utf-8').decode(
            ArrayBuffer.isView(resolvedSource.bytes)
              ? resolvedSource.bytes
              : new Uint8Array(resolvedSource.bytes)
          )
    const cleaned = sanitizeSvgMarkup(rawSvg)
    if (cleaned === null) {
      return {
        source: resolvedSource,
        sanitizedSource: null,
        error: new Error(`Failed to sanitize SVG image "${resource.name}".`)
      }
    }
    return {
      source: resolvedSource,
      sanitizedSource: { kind: 'text', text: cleaned }
    }
  }, [isSvg, resolvedSource, resource.name])

  useEffect(() => {
    if (!isSvg || resolvedSource.kind !== 'blob') {
      return
    }
    const controller = new AbortController()
    let active = true

    readSourceAsText(resolvedSource, { signal: controller.signal }).then(
      (rawSvg) => {
        if (!active || controller.signal.aborted) return
        const cleaned = sanitizeSvgMarkup(rawSvg)
        if (cleaned === null) {
          setAsyncSvgState({
            source: resolvedSource,
            sanitizedSource: null,
            error: new Error(`Failed to sanitize SVG image "${resource.name}".`)
          })
          return
        }
        setAsyncSvgState({
          source: resolvedSource,
          sanitizedSource: { kind: 'text', text: cleaned }
        })
      },
      (err: unknown) => {
        if (!active || controller.signal.aborted || isAbortError(err)) return
        setAsyncSvgState({
          source: resolvedSource,
          sanitizedSource: null,
          error: err instanceof Error ? err : new Error(String(err))
        })
      }
    )

    return () => {
      active = false
      controller.abort()
    }
  }, [isSvg, resolvedSource, resource.name])

  const mimeError = useMemo(
    () =>
      inferredMime === null
        ? new Error(`Unsupported or untrusted image MIME type for "${resource.name}".`)
        : undefined,
    [inferredMime, resource.name]
  )

  const currentSvgState =
    isSvg && resolvedSource.kind === 'blob'
      ? asyncSvgState?.source === resolvedSource
        ? asyncSvgState
        : null
      : syncSvgState

  const effectiveSource: ViewerResolvedSource | null =
    inferredMime === null
      ? null
      : isSvg && resolvedSource.kind !== 'url'
        ? (currentSvgState?.sanitizedSource ?? null)
        : resolvedSource

  const imageUrl = useManagedObjectUrl(effectiveSource, inferredMime ?? undefined)

  const currentError =
    mimeError ??
    currentSvgState?.error ??
    (imageError?.source === resolvedSource ? imageError.error : undefined)
  useViewerStatus(currentError ? 'error' : imageUrl ? 'ready' : 'loading', currentError)

  useEffect(() => {
    const img = imgRef.current
    if (imageUrl && img && img.complete && img.naturalWidth > 0) {
      setLoadedUrl(imageUrl)
    }
  }, [imageUrl])

  if (!imageUrl || currentError) {
    return null
  }

  const renderImage = (attachStageRef: boolean) => (
    <img
      ref={attachStageRef ? imgRef : undefined}
      src={imageUrl}
      alt={resource.name}
      draggable={false}
      className={cx(!unstyled && 'kumi-image-viewer-img') || undefined}
      onLoad={() => {
        setLoadedUrl(imageUrl)
      }}
      onError={() => {
        setImageError({
          source: resolvedSource,
          error: new Error(`Failed to decode image "${resource.name}".`)
        })
      }}
    />
  )

  return (
    <div data-slot="image-viewer" className={cx(!unstyled && 'kumi-image-viewer') || undefined}>
      <ZoomableStage
        zoom={zoom}
        onZoomChange={setZoom}
        rotation={stageControls.rotation}
        fitMode={stageControls.fitMode}
        fitRequestKey={stageControls.fitRequestKey}
        autoFit="contain"
        autoFitMaxZoom={isSvg ? 1.6 : 1}
        autoFitKey={loadedUrl === imageUrl ? imageUrl : undefined}
        checkerboard
        unstyled={unstyled}
      >
        {renderImage(true)}
      </ZoomableStage>

      <LightboxOverlay
        open={stageControls.fullscreenOpen}
        onOpenChange={stageControls.setFullscreenOpen}
        title={resource.name}
        zoom={zoom}
        onZoomChange={setZoom}
        rotation={stageControls.rotation}
        onRotationChange={stageControls.setRotation}
        checkerboard
        labels={labels}
        unstyled={unstyled}
      >
        {renderImage(false)}
      </LightboxOverlay>
    </div>
  )
}

function normalizeMime(mimeType?: string): string {
  if (!mimeType) return ''
  return mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
}

function extractExtension(name: string, extension?: string): string {
  if (extension && extension.trim().length > 0) {
    return extension.trim().replace(/^\./, '').toLowerCase()
  }
  const dotIdx = name.lastIndexOf('.')
  if (dotIdx <= 0 || dotIdx === name.length - 1) {
    return ''
  }
  return name.slice(dotIdx + 1).toLowerCase()
}

export function inferImageMimeType(
  name: string,
  mimeType?: string,
  extension?: string,
  blobType?: string
): string | null {
  const normalizedMime = normalizeMime(mimeType)
  if (normalizedMime.length > 0 && SAFE_IMAGE_MIMES.has(normalizedMime)) {
    return normalizedMime
  }

  const ext = extractExtension(name, extension)
  switch (ext) {
    case 'svg':
      return 'image/svg+xml'
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'gif':
      return 'image/gif'
    case 'webp':
      return 'image/webp'
    case 'avif':
      return 'image/avif'
    case 'bmp':
      return 'image/bmp'
    case 'ico':
      return 'image/x-icon'
    default: {
      const normalizedBlob = normalizeMime(blobType)
      if (normalizedBlob.length > 0 && SAFE_IMAGE_MIMES.has(normalizedBlob)) {
        return normalizedBlob
      }
      return null
    }
  }
}

export function sanitizeSvgMarkup(rawSvg: string): string | null {
  let root: XmlElement
  try {
    root = parseXml(rawSvg)
  } catch {
    // Why: Malformed XML or forbidden DOCTYPE/ENTITY declarations must be rejected instead of creating an executable SVG blob URL.
    return null
  }

  if (root.localName.toLowerCase() !== 'svg' || (root.prefix !== null && root.prefix !== 'svg')) {
    return null
  }

  return serializeSafeSvgElement(root, true)
}

function serializeSafeSvgElement(element: XmlElement, isRoot: boolean): string {
  const local = element.localName.toLowerCase()
  if (element.prefix !== null && element.prefix !== 'svg') {
    return ''
  }
  if (!isRoot && BLOCKED_SVG_TAGS.has(local)) {
    return ''
  }

  const safeAttrs: Array<[string, string]> = []
  let hasSvgXmlns = false

  for (const [attrName, attrValue] of Object.entries(element.attributes)) {
    const lower = attrName.toLowerCase()
    const colonIdx = lower.indexOf(':')
    const attrLocal = colonIdx === -1 ? lower : lower.slice(colonIdx + 1)

    if (lower.startsWith('on') || attrLocal.startsWith('on')) {
      continue
    }

    if (lower === 'xmlns' || lower.startsWith('xmlns:')) {
      const trimmed = attrValue.trim()
      if (
        (lower === 'xmlns' || lower === 'xmlns:svg') &&
        trimmed === 'http://www.w3.org/2000/svg'
      ) {
        if (lower === 'xmlns') hasSvgXmlns = true
        safeAttrs.push([attrName, trimmed])
      } else if (lower === 'xmlns:xlink' && trimmed === 'http://www.w3.org/1999/xlink') {
        safeAttrs.push([attrName, trimmed])
      }
      continue
    }

    if (BLOCKED_SVG_URL_ATTRS.has(attrLocal)) {
      continue
    }

    if (attrLocal === 'href') {
      const normalized = normalizeViewerUrl(attrValue)
      if (local === 'a') {
        if (!isSafeViewerUrl(normalized) || /^data:/i.test(normalized)) {
          continue
        }
        safeAttrs.push([attrName, normalized])
      } else if (local === 'image' || local === 'feimage') {
        if (!normalized.startsWith('#') && !SAFE_BITMAP_DATA_URI_RE.test(normalized)) {
          continue
        }
        safeAttrs.push([attrName, normalized])
      } else if (normalized.startsWith('#')) {
        safeAttrs.push([attrName, normalized])
      }
      continue
    }

    if (SVG_CSS_ATTRS.has(lower)) {
      safeAttrs.push([attrName, sanitizeSvgCssValue(attrValue)])
      continue
    }

    safeAttrs.push([attrName, attrValue])
  }

  if (isRoot && !hasSvgXmlns) {
    safeAttrs.unshift(['xmlns', 'http://www.w3.org/2000/svg'])
  }

  const attrString = safeAttrs.map(([name, val]) => ` ${name}="${escapeXmlAttr(val)}"`).join('')

  if (local === 'style') {
    const rawCss = element.children
      .map((child) => (child.type === 'text' ? child.value : ''))
      .join('')
    const cleanCss = sanitizeSvgCssValue(rawCss)
    return `<${element.name}${attrString}>${escapeXmlText(cleanCss)}</${element.name}>`
  }

  if (element.children.length === 0) {
    return `<${element.name}${attrString}/>`
  }

  const serializedChildren = element.children
    .map((child) =>
      child.type === 'text' ? escapeXmlText(child.value) : serializeSafeSvgElement(child, false)
    )
    .join('')

  return `<${element.name}${attrString}>${serializedChildren}</${element.name}>`
}

function sanitizeSvgCssValue(css: string): string {
  let cleaned = css
  for (let pass = 0; pass < 4; pass += 1) {
    const prev = cleaned
    cleaned = cleaned
      .replace(CSS_COMMENT_RE, '')
      .replace(CSS_HEX_ESCAPE_RE, (_full, hex: string) => {
        const cp = Number.parseInt(hex, 16)
        if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
          return ''
        }
        return String.fromCodePoint(cp)
      })
      .replace(/\\/g, '')
      .replace(CSS_AT_IMPORT_RE, '')
      .replace(CSS_DANGEROUS_PROTO_RE, '')
      .replace(CSS_URL_FN_RE, (_full, dQuoted?: string, sQuoted?: string, bare?: string) => {
        const target = normalizeViewerUrl(dQuoted ?? sQuoted ?? bare ?? '')
        if (target.startsWith('#') && /^#[a-zA-Z0-9._:-]+$/.test(target)) {
          return `url(${target})`
        }
        return 'none'
      })
    if (cleaned === prev) {
      break
    }
  }
  return cleaned
}

function escapeXmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}
