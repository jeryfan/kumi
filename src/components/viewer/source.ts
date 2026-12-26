// Source resolution, AbortController cancellation, maxBytes preflight + streaming enforcement, and ObjectURL utilities.
import type { ViewerResolvedSource, ViewerResource } from './types.js'

export class ViewerTooLargeError extends Error {
  readonly actualBytes: number
  readonly maxBytes: number

  constructor(actualBytes: number, maxBytes: number) {
    super(
      `File size (${formatBytes(actualBytes)}) exceeds preview limit (${formatBytes(maxBytes)})`
    )
    this.name = 'ViewerTooLargeError'
    this.actualBytes = actualBytes
    this.maxBytes = maxBytes
  }
}

export class ViewerSourceError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ViewerSourceError'
  }
}

export interface ResolveViewerSourceOptions {
  readonly maxBytes?: number
  readonly signal: AbortSignal
}

export interface ManagedObjectUrl {
  readonly url: string
  readonly owned: boolean
  readonly revoke: () => void
}

/**
 * Formats a byte count into a concise human-readable string (e.g. "1.5 MB").
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B'
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`
  }
  const units = ['KB', 'MB', 'GB', 'TB'] as const
  let value = bytes / 1024
  let unitIdx = 0
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024
    unitIdx += 1
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIdx] ?? 'TB'}`
}

/**
 * Returns a fresh ArrayBuffer copy so transferring to a Web Worker never neuters a caller's buffer.
 * Uses `ArrayBuffer.isView` for cross-realm `ArrayBuffer` / `Uint8Array` safety.
 */
export function copyToArrayBuffer(bytes: Uint8Array | ArrayBuffer): ArrayBuffer {
  if (ArrayBuffer.isView(bytes)) {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    return copy.buffer
  }
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(new Uint8Array(bytes))
  return copy.buffer
}

/**
 * Returns whether an unknown error represents an aborted operation.
 */
export function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true
  }
  return error instanceof Error && error.name === 'AbortError'
}

/**
 * Resolves a ViewerResource source while enforcing both pre-flight `resource.size` and actual byte limits.
 * When `maxBytes` is set and the source is `kind: 'url'`, streams via `response.body.getReader()` and aborts
 * immediately upon exceeding `maxBytes` to prevent spoofed or missing `Content-Length` OOM.
 */
export async function resolveViewerSource(
  resource: ViewerResource,
  options: ResolveViewerSourceOptions
): Promise<ViewerResolvedSource> {
  const { maxBytes, signal } = options
  throwIfAborted(signal)

  if (typeof resource.size === 'number' && Number.isFinite(resource.size)) {
    assertWithinMaxBytes(resource.size, maxBytes)
  }

  let resolved: ViewerResolvedSource
  if (resource.source.kind === 'loader') {
    resolved = await resource.source.load(signal)
    throwIfAborted(signal)
  } else {
    resolved = resource.source
  }

  return enforceResolvedSourceLimit(resolved, maxBytes, signal)
}

/**
 * Reads any resolved source as UTF-8 text while respecting cancellation and optional byte limits.
 */
export async function readSourceAsText(
  source: ViewerResolvedSource,
  options: { readonly maxBytes?: number; readonly signal?: AbortSignal } = {}
): Promise<string> {
  const { maxBytes, signal } = options
  if (signal) {
    throwIfAborted(signal)
  }

  switch (source.kind) {
    case 'text': {
      assertWithinMaxBytes(getUtf8ByteLength(source.text), maxBytes)
      return source.text
    }
    case 'bytes': {
      assertWithinMaxBytes(source.bytes.byteLength, maxBytes)
      const view = ArrayBuffer.isView(source.bytes) ? source.bytes : new Uint8Array(source.bytes)
      return new TextDecoder('utf-8').decode(view)
    }
    case 'blob': {
      assertWithinMaxBytes(source.blob.size, maxBytes)
      const buffer = await source.blob.arrayBuffer()
      if (signal) throwIfAborted(signal)
      assertWithinMaxBytes(buffer.byteLength, maxBytes)
      return new TextDecoder('utf-8').decode(new Uint8Array(buffer))
    }
    case 'url': {
      const { bytes } = await fetchUrlWithByteLimit(source.url, { maxBytes, signal })
      return new TextDecoder('utf-8').decode(bytes)
    }
  }
}

/**
 * Reads any resolved source into a freshly owned Uint8Array while respecting cancellation and byte limits.
 */
export async function readSourceAsBytes(
  source: ViewerResolvedSource,
  options: { readonly maxBytes?: number; readonly signal?: AbortSignal } = {}
): Promise<Uint8Array> {
  const { maxBytes, signal } = options
  if (signal) {
    throwIfAborted(signal)
  }

  switch (source.kind) {
    case 'bytes': {
      assertWithinMaxBytes(source.bytes.byteLength, maxBytes)
      return new Uint8Array(copyToArrayBuffer(source.bytes))
    }
    case 'text': {
      const encoded = new TextEncoder().encode(source.text)
      assertWithinMaxBytes(encoded.byteLength, maxBytes)
      return encoded
    }
    case 'blob': {
      assertWithinMaxBytes(source.blob.size, maxBytes)
      const buffer = await source.blob.arrayBuffer()
      if (signal) throwIfAborted(signal)
      assertWithinMaxBytes(buffer.byteLength, maxBytes)
      return new Uint8Array(buffer)
    }
    case 'url': {
      const { bytes } = await fetchUrlWithByteLimit(source.url, { maxBytes, signal })
      return bytes
    }
  }
}

/**
 * Creates a managed ObjectURL for Blob/bytes/text sources without ever revoking caller-owned URLs.
 */
export function createManagedObjectUrl(
  source: ViewerResolvedSource,
  mimeType?: string
): ManagedObjectUrl {
  if (source.kind === 'url') {
    return {
      url: source.url,
      owned: false,
      revoke: () => {}
    }
  }

  let blob: Blob
  if (source.kind === 'blob') {
    blob =
      mimeType && source.blob.type !== mimeType
        ? source.blob.slice(0, source.blob.size, mimeType)
        : source.blob
  } else if (source.kind === 'bytes') {
    blob = new Blob([copyToArrayBuffer(source.bytes)], {
      type: mimeType ?? 'application/octet-stream'
    })
  } else {
    blob = new Blob([source.text], {
      type: mimeType ?? 'text/plain;charset=utf-8'
    })
  }

  const url = URL.createObjectURL(blob)
  let revoked = false
  return {
    url,
    owned: true,
    revoke: () => {
      if (!revoked) {
        revoked = true
        URL.revokeObjectURL(url)
      }
    }
  }
}

async function enforceResolvedSourceLimit(
  resolved: ViewerResolvedSource,
  maxBytes: number | undefined,
  signal: AbortSignal
): Promise<ViewerResolvedSource> {
  switch (resolved.kind) {
    case 'text': {
      assertWithinMaxBytes(getUtf8ByteLength(resolved.text), maxBytes)
      return resolved
    }
    case 'bytes': {
      assertWithinMaxBytes(resolved.bytes.byteLength, maxBytes)
      return resolved
    }
    case 'blob': {
      assertWithinMaxBytes(resolved.blob.size, maxBytes)
      return resolved
    }
    case 'url': {
      if (maxBytes === undefined) {
        return resolved
      }
      const { bytes, contentType } = await fetchUrlWithByteLimit(resolved.url, {
        maxBytes,
        signal
      })
      if (contentType) {
        return { kind: 'blob', blob: new Blob([copyToArrayBuffer(bytes)], { type: contentType }) }
      }
      return { kind: 'bytes', bytes }
    }
  }
}

async function fetchUrlWithByteLimit(
  url: string,
  options: { readonly maxBytes?: number; readonly signal?: AbortSignal }
): Promise<{ readonly bytes: Uint8Array; readonly contentType: string | null }> {
  const { maxBytes, signal } = options
  if (signal) {
    throwIfAborted(signal)
  }

  const fetchController = new AbortController()
  const onParentAbort = () => {
    fetchController.abort(signal?.reason)
  }
  signal?.addEventListener('abort', onParentAbort, { once: true })

  try {
    const response = await fetch(url, { signal: fetchController.signal })
    if (!response.ok) {
      throw new ViewerSourceError(
        `Failed to load resource (${response.status} ${response.statusText})`
      )
    }

    const contentType = response.headers.get('content-type')
    const rawContentLength = response.headers.get('content-length')
    if (rawContentLength !== null && maxBytes !== undefined) {
      const declared = Number.parseInt(rawContentLength, 10)
      if (Number.isFinite(declared) && declared > maxBytes) {
        fetchController.abort()
        throw new ViewerTooLargeError(declared, maxBytes)
      }
    }

    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let totalBytes = 0

      try {
        while (true) {
          if (signal) throwIfAborted(signal)
          const { done, value } = await reader.read()
          if (done) {
            break
          }
          if (value && value.byteLength > 0) {
            totalBytes += value.byteLength
            if (maxBytes !== undefined && totalBytes > maxBytes) {
              fetchController.abort()
              try {
                await reader.cancel()
              } catch {
                // Why: Canceling an already-aborted stream reader can throw; the too-large error takes precedence.
              }
              throw new ViewerTooLargeError(totalBytes, maxBytes)
            }
            chunks.push(value)
          }
        }
      } finally {
        reader.releaseLock()
      }

      return { bytes: concatUint8Arrays(chunks, totalBytes), contentType }
    }

    const buffer = await response.arrayBuffer()
    if (signal) throwIfAborted(signal)
    if (maxBytes !== undefined && buffer.byteLength > maxBytes) {
      throw new ViewerTooLargeError(buffer.byteLength, maxBytes)
    }
    return { bytes: new Uint8Array(buffer), contentType }
  } finally {
    signal?.removeEventListener('abort', onParentAbort)
  }
}

function concatUint8Arrays(chunks: readonly Uint8Array[], totalBytes: number): Uint8Array {
  if (chunks.length === 0) {
    return new Uint8Array(0)
  }
  if (chunks.length === 1 && chunks[0]) {
    return chunks[0]
  }
  const merged = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength
}

function assertWithinMaxBytes(actualBytes: number, maxBytes?: number): void {
  if (maxBytes !== undefined && Number.isFinite(maxBytes) && actualBytes > maxBytes) {
    throw new ViewerTooLargeError(actualBytes, maxBytes)
  }
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    const error = new Error('The viewer operation was aborted.')
    error.name = 'AbortError'
    throw error
  }
}
