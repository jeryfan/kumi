// Streaming ZIP security preflight & sanitization for DOCX archives using @zip.js/zip.js and viewer/xml.ts.
import {
  ERR_ENCRYPTED_CENTRAL_DIRECTORY,
  ERR_UNSAFE_FILENAME,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
  type Entry
} from '@zip.js/zip.js'
import { isSafeViewerUrl } from '../viewer/sanitize.js'
import { getAttr, parseXml, XmlParseError, type XmlElement, type XmlNode } from '../viewer/xml.js'

export type DocxPreflightErrorCode =
  | 'INVALID_ARCHIVE'
  | 'ENCRYPTED_ARCHIVE'
  | 'TOO_MANY_ENTRIES'
  | 'UNCOMPRESSED_SIZE_EXCEEDED'
  | 'COMPRESSION_RATIO_EXCEEDED'
  | 'ZIP_SLIP'
  | 'FORBIDDEN_XML'
  | 'INVALID_XML'

export class DocxPreflightError extends Error {
  readonly code: DocxPreflightErrorCode

  constructor(code: DocxPreflightErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'DocxPreflightError'
    this.code = code
  }
}

export interface DocxZipPreflightOptions {
  /** Maximum total real decompressed bytes allowed across the archive (defaults to 50 MiB). */
  readonly maxUncompressedBytes?: number
  /** Maximum allowed decompressed-to-compressed ratio per entry once above minimum floor (defaults to 100). */
  readonly maxCompressionRatio?: number
  /** Maximum allowed number of ZIP entries (defaults to 2000). */
  readonly maxEntryCount?: number
  /** Minimum decompressed bytes for an entry before enforcing compression ratio (defaults to 64 KiB). */
  readonly ratioCheckMinBytes?: number
  /** Optional AbortSignal to cancel streaming inspection immediately. */
  readonly signal?: AbortSignal
}

export interface DocxPreflightResult {
  readonly sanitizedBytes: Uint8Array
  readonly entryCount: number
  readonly totalUncompressedBytes: number
  readonly strippedExternalRelationships: number
}

interface SanitizedZipEntry {
  readonly filename: string
  readonly directory: boolean
  readonly data: Uint8Array | null
}

const DEFAULT_MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
const DEFAULT_MAX_COMPRESSION_RATIO = 100
const DEFAULT_MAX_ENTRY_COUNT = 2000
const DEFAULT_RATIO_CHECK_MIN_BYTES = 64 * 1024
const DRIVE_LETTER_RE = /^[a-zA-Z]:/
const REMOTE_URL_PREFIX_RE =
  /^\s*(?:https?:|\/\/|\/\\|\\\\|\\\/|ftp:|file:|javascript:|vbscript:|data:)/i

/**
 * Validates an untrusted DOCX ZIP archive with real streaming byte metering (never trusting central-directory
 * uncompressed sizes), blocks Zip-Slip and XML DOCTYPE/ENTITY payloads, strips external tracking-pixel
 * relationships from `.rels` files, and repackages a clean sanitized ZIP buffer before DOM mount.
 */
export async function preflightAndSanitizeDocxZip(
  rawBytes: Uint8Array,
  options: DocxZipPreflightOptions = {}
): Promise<DocxPreflightResult> {
  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES
  const maxCompressionRatio = options.maxCompressionRatio ?? DEFAULT_MAX_COMPRESSION_RATIO
  const maxEntryCount = options.maxEntryCount ?? DEFAULT_MAX_ENTRY_COUNT
  const ratioCheckMinBytes = options.ratioCheckMinBytes ?? DEFAULT_RATIO_CHECK_MIN_BYTES
  const signal = options.signal

  throwIfAborted(signal)

  if (rawBytes.byteLength === 0) {
    throw new DocxPreflightError('INVALID_ARCHIVE', 'DOCX archive is empty.')
  }

  const reader = new ZipReader(new Uint8ArrayReader(rawBytes), {
    useWebWorkers: false
  })

  const sanitizedEntries: SanitizedZipEntry[] = []
  const seenEntryNames = new Set<string>()
  let entryCount = 0
  let totalUncompressedBytes = 0
  let strippedExternalRelationships = 0

  try {
    const entriesIterator = reader.getEntriesGenerator({ signal })

    while (true) {
      throwIfAborted(signal)
      let nextResult: IteratorResult<Entry, boolean>
      try {
        nextResult = await entriesIterator.next()
      } catch (err: unknown) {
        if (err instanceof DocxPreflightError || isAbortLikeError(err)) {
          throw err
        }
        if (err instanceof Error && err.message === ERR_UNSAFE_FILENAME) {
          throw new DocxPreflightError(
            'ZIP_SLIP',
            `Rejected unsafe ZIP entry path: ${err.message}`,
            { cause: err }
          )
        }
        if (err instanceof Error && err.message === ERR_ENCRYPTED_CENTRAL_DIRECTORY) {
          throw new DocxPreflightError(
            'ENCRYPTED_ARCHIVE',
            'Encrypted DOCX archives are not supported.',
            { cause: err }
          )
        }
        throw new DocxPreflightError(
          'INVALID_ARCHIVE',
          `Invalid or corrupted DOCX ZIP archive: ${err instanceof Error ? err.message : String(err)}`,
          { cause: err }
        )
      }

      if (nextResult.done) {
        break
      }

      const entry = nextResult.value
      entryCount += 1
      if (entryCount > maxEntryCount) {
        throw new DocxPreflightError(
          'TOO_MANY_ENTRIES',
          `DOCX archive exceeds maximum allowed entry count (${maxEntryCount}).`
        )
      }

      assertSafeZipEntry(entry)

      if (entry.encrypted) {
        throw new DocxPreflightError(
          'ENCRYPTED_ARCHIVE',
          `Encrypted DOCX entry "${entry.filename}" is not supported.`
        )
      }

      const normalizedEntryKey = normalizeZipEntryKey(entry.filename)
      if (seenEntryNames.has(normalizedEntryKey)) {
        throw new DocxPreflightError(
          'INVALID_ARCHIVE',
          `Duplicate ZIP entry "${entry.filename}" is not allowed in DOCX archives.`
        )
      }
      seenEntryNames.add(normalizedEntryKey)

      if (entry.directory) {
        sanitizedEntries.push({ filename: entry.filename, directory: true, data: null })
        continue
      }

      const decompressed = await decompressEntryWithMetering(entry, {
        archiveTotalCompressedBytes: rawBytes.byteLength,
        remainingUncompressedBudget: maxUncompressedBytes - totalUncompressedBytes,
        maxUncompressedBytes,
        maxCompressionRatio,
        ratioCheckMinBytes,
        signal
      })
      totalUncompressedBytes += decompressed.byteLength

      let finalBytes = decompressed
      if (isXmlOrRelsPath(entry.filename)) {
        const xmlText = new TextDecoder('utf-8').decode(decompressed)
        let parsedRoot: XmlElement
        try {
          parsedRoot = parseXml(xmlText)
        } catch (err: unknown) {
          if (err instanceof XmlParseError) {
            const code =
              err.code === 'FORBIDDEN_DOCTYPE' || err.code === 'FORBIDDEN_ENTITY'
                ? 'FORBIDDEN_XML'
                : 'INVALID_XML'
            throw new DocxPreflightError(
              code,
              `Blocked unsafe or malformed XML in "${entry.filename}": ${err.message}`,
              { cause: err }
            )
          }
          throw err
        }

        if (isRelsPath(entry.filename)) {
          const sanitizedRels = sanitizeRelationshipsXml(parsedRoot)
          if (sanitizedRels.strippedCount > 0) {
            strippedExternalRelationships += sanitizedRels.strippedCount
            finalBytes = new TextEncoder().encode(sanitizedRels.xml)
          }
        }
      }

      sanitizedEntries.push({
        filename: entry.filename,
        directory: false,
        data: finalBytes
      })
    }
  } finally {
    try {
      await reader.close()
    } catch {
      // Why: Closing an aborted or failed ZipReader should not overwrite the primary preflight error.
    }
  }

  throwIfAborted(signal)

  const sanitizedBytes = await repackageCleanZip(sanitizedEntries, signal)
  return {
    sanitizedBytes,
    entryCount,
    totalUncompressedBytes,
    strippedExternalRelationships
  }
}

/**
 * Validates that a ZIP entry path cannot perform Zip-Slip traversal, NUL injection, UNC/drive escapes, or symlink attacks.
 */
export function assertSafeZipEntryPath(filename: string, rawFilename?: Uint8Array): void {
  if (rawFilename) {
    for (let i = 0; i < rawFilename.byteLength; i += 1) {
      if (rawFilename[i] === 0) {
        throw new DocxPreflightError(
          'ZIP_SLIP',
          'Rejected ZIP entry containing a NUL byte in its filename.'
        )
      }
    }
  }

  if (typeof filename !== 'string' || filename.length === 0) {
    throw new DocxPreflightError('ZIP_SLIP', 'Rejected ZIP entry with an empty filename.')
  }

  if (filename.includes('\0')) {
    throw new DocxPreflightError(
      'ZIP_SLIP',
      `Rejected ZIP entry "${filename}" containing a NUL byte.`
    )
  }

  if (filename.startsWith('/') || filename.startsWith('\\')) {
    throw new DocxPreflightError(
      'ZIP_SLIP',
      `Rejected absolute or UNC ZIP entry path "${filename}".`
    )
  }

  if (DRIVE_LETTER_RE.test(filename)) {
    throw new DocxPreflightError(
      'ZIP_SLIP',
      `Rejected drive-qualified ZIP entry path "${filename}".`
    )
  }

  const segments = filename.split(/[/\\]/)
  for (const segment of segments) {
    if (segment === '..') {
      throw new DocxPreflightError('ZIP_SLIP', `Rejected Zip-Slip traversal path "${filename}".`)
    }
  }
}

function assertSafeZipEntry(entry: Entry): void {
  assertSafeZipEntryPath(entry.filename, entry.rawFilename)
  if (entry.symlink) {
    throw new DocxPreflightError(
      'ZIP_SLIP',
      `Rejected symlink ZIP entry "${entry.filename}" inside DOCX archive.`
    )
  }
}

function normalizeZipEntryKey(filename: string): string {
  const parts = filename.replaceAll('\\', '/').split('/')
  const cleaned: string[] = []
  for (const part of parts) {
    if (part.length === 0 || part === '.') {
      continue
    }
    cleaned.push(part)
  }
  return cleaned.join('/').toLowerCase()
}

interface MeteringContext {
  readonly archiveTotalCompressedBytes: number
  readonly remainingUncompressedBudget: number
  readonly maxUncompressedBytes: number
  readonly maxCompressionRatio: number
  readonly ratioCheckMinBytes: number
  readonly signal?: AbortSignal
}

async function decompressEntryWithMetering(
  entry: Extract<Entry, { directory: false }>,
  ctx: MeteringContext
): Promise<Uint8Array> {
  const entryController = new AbortController()
  const onParentAbort = () => {
    entryController.abort(ctx.signal?.reason)
  }
  ctx.signal?.addEventListener('abort', onParentAbort, { once: true })

  const chunks: Uint8Array[] = []
  let entryBytes = 0
  let meteringError: DocxPreflightError | null = null

  // Bound compressed basis by the actual input archive length so spoofed central-directory compressedSize cannot hide bombs.
  const declaredCompressed =
    Number.isFinite(entry.compressedSize) && entry.compressedSize > 0
      ? entry.compressedSize
      : ctx.archiveTotalCompressedBytes
  const effectiveCompressedBytes = Math.max(
    1,
    Math.min(declaredCompressed, ctx.archiveTotalCompressedBytes)
  )

  const meteredStream = new WritableStream<Uint8Array>({
    write(chunk) {
      if (ctx.signal?.aborted) {
        entryController.abort(ctx.signal.reason)
        throw createAbortError()
      }
      if (!chunk || chunk.byteLength === 0) {
        return
      }

      entryBytes += chunk.byteLength

      if (entryBytes > ctx.remainingUncompressedBudget) {
        const err = new DocxPreflightError(
          'UNCOMPRESSED_SIZE_EXCEEDED',
          `DOCX decompressed size exceeds maximum limit (${ctx.maxUncompressedBytes} bytes) while reading "${entry.filename}".`
        )
        meteringError = err
        entryController.abort(err)
        throw err
      }

      if (entryBytes >= ctx.ratioCheckMinBytes) {
        const ratio = entryBytes / effectiveCompressedBytes
        if (ratio > ctx.maxCompressionRatio) {
          const err = new DocxPreflightError(
            'COMPRESSION_RATIO_EXCEEDED',
            `DOCX entry "${entry.filename}" exceeded maximum compression ratio (${ctx.maxCompressionRatio}:1, observed ${Math.round(ratio)}:1).`
          )
          meteringError = err
          entryController.abort(err)
          throw err
        }
      }

      // Copy chunk defensively in case the decompressor reuses scratch buffers across writes.
      chunks.push(chunk.slice())
    }
  })

  try {
    await entry.getData(meteredStream, {
      signal: entryController.signal,
      useWebWorkers: false
    })
  } catch (err: unknown) {
    if (meteringError) {
      throw meteringError
    }
    if (err instanceof DocxPreflightError || isAbortLikeError(err)) {
      throw err
    }
    if (ctx.signal?.aborted) {
      throw createAbortError()
    }
    throw new DocxPreflightError(
      'INVALID_ARCHIVE',
      `Failed to decompress DOCX entry "${entry.filename}": ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    )
  } finally {
    ctx.signal?.removeEventListener('abort', onParentAbort)
  }

  return concatUint8Arrays(chunks, entryBytes)
}

function sanitizeRelationshipsXml(root: XmlElement): {
  readonly xml: string
  readonly strippedCount: number
} {
  let strippedCount = 0
  const keptChildren: XmlNode[] = []

  for (const child of root.children) {
    if (child.type === 'element' && child.localName === 'Relationship') {
      if (shouldStripRelationship(child)) {
        strippedCount += 1
        continue
      }
    }
    keptChildren.push(child)
  }

  if (strippedCount === 0) {
    return { xml: '', strippedCount: 0 }
  }

  const sanitizedRoot: XmlElement = {
    ...root,
    children: keptChildren
  }
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${serializeXmlElement(sanitizedRoot)}`
  return { xml, strippedCount }
}

function shouldStripRelationship(relElement: XmlElement): boolean {
  const targetMode = (getAttr(relElement, 'TargetMode') ?? '').trim().toLowerCase()
  const relType = (getAttr(relElement, 'Type') ?? '').trim().toLowerCase()
  const target = (getAttr(relElement, 'Target') ?? '').trim()
  const cleanedTarget = stripAsciiControlChars(target).trim()

  // Unconditionally strip OOXML altChunk relationships (embedded HTML/MHTML/RTF parts).
  const isAltChunk = relType.endsWith('/afchunk') || relType.includes('/relationships/afchunk')
  if (isAltChunk) {
    return true
  }

  const isHyperlink = relType.endsWith('/hyperlink') || relType.endsWith('/relationships/hyperlink')

  if (targetMode === 'external') {
    // Only safe non-data hyperlinks are allowed to remain external; external images (tracking pixels), templates, frames, and OLE objects are stripped.
    if (
      isHyperlink &&
      cleanedTarget.length > 0 &&
      isSafeViewerUrl(target) &&
      !/^data:/i.test(cleanedTarget)
    ) {
      return false
    }
    return true
  }

  if (isHyperlink) {
    if (cleanedTarget.length > 0 && (!isSafeViewerUrl(target) || /^data:/i.test(cleanedTarget))) {
      return true
    }
    return false
  }

  // Belt-and-suspenders: strip ALL non-hyperlink relationships (image, oleObject, attachedTemplate, audio, video, etc.)
  // pointing to a remote or active URL even if TargetMode="External" was omitted.
  if (REMOTE_URL_PREFIX_RE.test(cleanedTarget)) {
    return true
  }

  return false
}

function stripAsciiControlChars(input: string): string {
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

function serializeXmlElement(element: XmlElement): string {
  const attrParts: string[] = []
  for (const [key, value] of Object.entries(element.attributes)) {
    attrParts.push(`${key}="${escapeXmlAttr(value)}"`)
  }
  const attrs = attrParts.length > 0 ? ` ${attrParts.join(' ')}` : ''
  if (element.children.length === 0) {
    return `<${element.name}${attrs}/>`
  }

  const innerParts: string[] = []
  for (const child of element.children) {
    if (child.type === 'text') {
      innerParts.push(escapeXmlText(child.value))
    } else {
      innerParts.push(serializeXmlElement(child))
    }
  }
  return `<${element.name}${attrs}>${innerParts.join('')}</${element.name}>`
}

async function repackageCleanZip(
  entries: readonly SanitizedZipEntry[],
  signal?: AbortSignal
): Promise<Uint8Array> {
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
    level: 0
  })

  for (const entry of entries) {
    throwIfAborted(signal)
    if (entry.directory) {
      await writer.add(entry.filename, null, { directory: true, signal })
    } else {
      await writer.add(entry.filename, new Uint8ArrayReader(entry.data ?? new Uint8Array(0)), {
        level: 0,
        signal
      })
    }
  }

  return await writer.close()
}

function isXmlOrRelsPath(path: string): boolean {
  const lower = path.toLowerCase()
  return lower.endsWith('.xml') || lower.endsWith('.rels')
}

function isRelsPath(path: string): boolean {
  return path.toLowerCase().endsWith('.rels')
}

function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeXmlAttr(value: string): string {
  return escapeXmlText(value).replace(/"/g, '&quot;').replace(/'/g, '&apos;')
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

function createAbortError(): Error {
  const error = new Error('The DOCX preflight operation was aborted.')
  error.name = 'AbortError'
  return error
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError()
  }
}

function isAbortLikeError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true
  }
  return error instanceof Error && error.name === 'AbortError'
}
