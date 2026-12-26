// Streaming ZIP security preflight & sanitization for DOCX archives using viewer/zipPreflight.ts and viewer/xml.ts.
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'
import { isSafeViewerUrl } from '../viewer/sanitize.js'
import { getAttr, parseXml, XmlParseError, type XmlElement, type XmlNode } from '../viewer/xml.js'
import {
  DEFAULT_ZIP_MAX_COMPRESSION_RATIO,
  DEFAULT_ZIP_MAX_ENTRY_COUNT,
  DEFAULT_ZIP_MAX_UNCOMPRESSED_BYTES,
  readZipEntryMetered,
  scanZipEntries,
  throwIfZipAborted,
  validateSafeZipEntryPath,
  withZipReader,
  ZipPreflightError,
  type ZipSecurityBudget
} from '../viewer/zipPreflight.js'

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

const DEFAULT_DOCX_RATIO_CHECK_MIN_BYTES = 64 * 1024
const DOCX_ABORT_MESSAGE = 'The DOCX preflight operation was aborted.'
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
  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_ZIP_MAX_UNCOMPRESSED_BYTES
  const maxCompressionRatio = options.maxCompressionRatio ?? DEFAULT_ZIP_MAX_COMPRESSION_RATIO
  const maxEntryCount = options.maxEntryCount ?? DEFAULT_ZIP_MAX_ENTRY_COUNT
  const ratioCheckMinBytes = options.ratioCheckMinBytes ?? DEFAULT_DOCX_RATIO_CHECK_MIN_BYTES
  const signal = options.signal

  throwIfZipAborted(signal, DOCX_ABORT_MESSAGE)

  if (rawBytes.byteLength === 0) {
    throw new DocxPreflightError('INVALID_ARCHIVE', 'DOCX archive is empty.')
  }

  const budget: ZipSecurityBudget = {
    archiveByteLength: rawBytes.byteLength,
    maxUncompressedBytes,
    maxCompressionRatio,
    ratioCheckMinBytes,
    totalBytes: 0
  }

  const sanitizedEntries: SanitizedZipEntry[] = []
  const seenEntryNames = new Set<string>()
  let strippedExternalRelationships = 0
  let entryCount = 0

  try {
    entryCount = await withZipReader(rawBytes, (reader) =>
      scanZipEntries(reader, {
        maxEntryCount,
        rejectEncrypted: true,
        rejectEmptyPath: true,
        signal,
        abortMessage: DOCX_ABORT_MESSAGE,
        onEntry: async (entry, normalizedPath) => {
          const normalizedEntryKey = normalizedPath.toLowerCase()
          if (seenEntryNames.has(normalizedEntryKey)) {
            throw new DocxPreflightError(
              'INVALID_ARCHIVE',
              `Duplicate ZIP entry "${entry.filename}" is not allowed in DOCX archives.`
            )
          }
          seenEntryNames.add(normalizedEntryKey)

          if (entry.directory) {
            sanitizedEntries.push({ filename: entry.filename, directory: true, data: null })
            return
          }

          const decompressed = await readZipEntryMetered(entry, budget, {
            signal,
            abortMessage: DOCX_ABORT_MESSAGE
          })

          let finalBytes: Uint8Array = decompressed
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
      })
    )
  } catch (err: unknown) {
    throw toDocxPreflightError(err)
  }

  throwIfZipAborted(signal, DOCX_ABORT_MESSAGE)

  const sanitizedBytes = await repackageCleanZip(sanitizedEntries, signal)
  return {
    sanitizedBytes,
    entryCount,
    totalUncompressedBytes: budget.totalBytes,
    strippedExternalRelationships
  }
}

/**
 * Validates that a ZIP entry path cannot perform Zip-Slip traversal, NUL injection, UNC/drive escapes, or symlink attacks.
 */
export function assertSafeZipEntryPath(filename: string, rawFilename?: Uint8Array): void {
  try {
    validateSafeZipEntryPath(filename, { rawFilename, rejectEmpty: true })
  } catch (err: unknown) {
    throw toDocxPreflightError(err)
  }
}

function toDocxPreflightError(err: unknown): unknown {
  if (!(err instanceof ZipPreflightError)) {
    return err
  }
  const codeMap: Readonly<Record<ZipPreflightError['code'], DocxPreflightErrorCode>> = {
    INVALID_ARCHIVE: 'INVALID_ARCHIVE',
    ENCRYPTED_ARCHIVE: 'ENCRYPTED_ARCHIVE',
    ZIP_SLIP: 'ZIP_SLIP',
    MAX_ENTRIES_EXCEEDED: 'TOO_MANY_ENTRIES',
    MAX_BYTES_EXCEEDED: 'UNCOMPRESSED_SIZE_EXCEEDED',
    MAX_ENTRY_BYTES_EXCEEDED: 'UNCOMPRESSED_SIZE_EXCEEDED',
    MAX_RATIO_EXCEEDED: 'COMPRESSION_RATIO_EXCEEDED'
  }
  return new DocxPreflightError(codeMap[err.code], err.message, { cause: err.cause ?? err })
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
    throwIfZipAborted(signal, DOCX_ABORT_MESSAGE)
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
