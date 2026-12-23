// Runtime-agnostic Web Worker message handler for @jeryfan/kumi/slides (zero DOM/Worker globals; unit-testable directly).
import { parsePptx, type ParsedPresentation, type SlidesParseOptions } from './parser.js'

export interface SlidesWorkerParseOptions {
  readonly maxUncompressedBytes?: number
  readonly maxCompressionRatio?: number
  readonly maxEntryCount?: number
}

export interface SlidesWorkerRequest {
  readonly id: number
  readonly type: 'parse'
  readonly buffer: ArrayBuffer
  readonly options?: SlidesWorkerParseOptions
}

export type SlidesWorkerResponse =
  | {
      readonly id: number
      readonly type: 'result'
      readonly deck: ParsedPresentation
    }
  | {
      readonly id: number
      readonly type: 'error'
      readonly message: string
    }

export type SlidesWorkerPostMessage = (
  message: SlidesWorkerResponse,
  transfer?: ArrayBuffer[]
) => void

/**
 * Creates a runtime-agnostic message handler processing PPTX parse requests and posting structured results or errors.
 */
export function createSlidesWorkerHandler(
  postMessage: SlidesWorkerPostMessage
): (request: SlidesWorkerRequest) => Promise<void> {
  return async (request: SlidesWorkerRequest) => {
    if (!request || typeof request !== 'object' || typeof request.id !== 'number') {
      postMessage({
        id: -1,
        type: 'error',
        message: 'Invalid slides worker request payload.'
      })
      return
    }

    if (request.type !== 'parse' || !isArrayBuffer(request.buffer)) {
      postMessage({
        id: request.id,
        type: 'error',
        message: 'Unsupported slides worker message or missing ArrayBuffer payload.'
      })
      return
    }

    const parseOptions: SlidesParseOptions = {
      maxUncompressedBytes: request.options?.maxUncompressedBytes,
      maxCompressionRatio: request.options?.maxCompressionRatio,
      maxEntryCount: request.options?.maxEntryCount
    }

    try {
      const deck = await parsePptx(request.buffer, parseOptions)
      const transfer = collectTransferableImageBuffers(deck)
      postMessage({ id: request.id, type: 'result', deck }, transfer)
    } catch (err: unknown) {
      // Why: Worker protocol converts parser exceptions into structured error responses instead of uncaught worker crashes.
      const message = err instanceof Error ? err.message : String(err)
      postMessage({ id: request.id, type: 'error', message })
    }
  }
}

function isArrayBuffer(value: unknown): value is ArrayBuffer {
  return (
    value instanceof ArrayBuffer || Object.prototype.toString.call(value) === '[object ArrayBuffer]'
  )
}

function addTransferableBytes(unique: Set<ArrayBuffer>, bytes: Uint8Array | undefined): void {
  if (
    bytes &&
    isArrayBuffer(bytes.buffer) &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    unique.add(bytes.buffer)
  }
}

function collectTransferableImageBuffers(deck: ParsedPresentation): ArrayBuffer[] {
  const unique = new Set<ArrayBuffer>()
  for (const slide of deck.slides) {
    addTransferableBytes(unique, slide.backgroundImage?.bytes)
    for (const dec of slide.decorations ?? []) {
      addTransferableBytes(unique, dec.imageBytes)
    }
    for (const img of slide.images) {
      addTransferableBytes(unique, img.bytes)
    }
  }
  return Array.from(unique)
}
