// Internal runtime-agnostic ZIP security preflight, Zip-Slip validation, and streaming metered decompression (zero React/DOM globals).
import {
  ERR_ENCRYPTED_CENTRAL_DIRECTORY,
  ERR_UNSAFE_FILENAME,
  Uint8ArrayReader,
  ZipReader,
  type Entry,
  type FileEntry
} from '@zip.js/zip.js'

export type ZipPreflightErrorCode =
  | 'INVALID_ARCHIVE'
  | 'ENCRYPTED_ARCHIVE'
  | 'ZIP_SLIP'
  | 'MAX_ENTRIES_EXCEEDED'
  | 'MAX_BYTES_EXCEEDED'
  | 'MAX_ENTRY_BYTES_EXCEEDED'
  | 'MAX_RATIO_EXCEEDED'

export class ZipPreflightError extends Error {
  readonly code: ZipPreflightErrorCode

  constructor(code: ZipPreflightErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ZipPreflightError'
    this.code = code
  }
}

export interface ZipSecurityBudget {
  readonly archiveByteLength: number
  readonly maxUncompressedBytes: number
  readonly maxCompressionRatio: number
  readonly ratioCheckMinBytes: number
  totalBytes: number
}

export interface ValidateZipPathOptions {
  readonly rawFilename?: Uint8Array
  readonly rejectEmpty?: boolean
}

export interface ScanZipEntriesOptions {
  readonly maxEntryCount: number
  readonly rejectEncrypted?: boolean
  readonly rejectEmptyPath?: boolean
  readonly checkDeclaredBounds?: ZipSecurityBudget
  readonly signal?: AbortSignal
  readonly abortMessage?: string
  readonly onEntry?: (entry: Entry, normalizedPath: string) => void | Promise<void>
}

export interface IndexedZipFiles {
  readonly fileEntries: ReadonlyMap<string, FileEntry>
  readonly lowerFileEntries: ReadonlyMap<string, FileEntry>
  readonly entryCount: number
  readonly findEntry: (path: string) => FileEntry | undefined
}

export interface ReadZipEntryMeteredOptions {
  readonly maxEntryBytes?: number
  readonly signal?: AbortSignal
  readonly abortMessage?: string
}

export const DEFAULT_ZIP_MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
export const DEFAULT_ZIP_MAX_COMPRESSION_RATIO = 100
export const DEFAULT_ZIP_MAX_ENTRY_COUNT = 2_000
export const DEFAULT_ZIP_RATIO_CHECK_MIN_BYTES = 32 * 1024

const DRIVE_LETTER_RE = /^[a-zA-Z]:/
const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

/**
 * Opens a ZipReader with web workers disabled, runs the callback, and always closes the reader quietly.
 */
export async function withZipReader<T>(
  bytes: Uint8Array,
  run: (reader: ZipReader<Uint8Array>) => Promise<T>
): Promise<T> {
  const reader = new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false })
  try {
    return await run(reader)
  } finally {
    try {
      await reader.close()
    } catch {
      // Why: Preserve the primary preflight, parse, or abort error when closing an aborted or failed ZipReader.
    }
  }
}

/**
 * Streams central-directory entries from a ZipReader while enforcing entry count caps, Zip-Slip/symlink validation,
 * optional encryption rejection, and optional declared size/ratio bounds.
 */
export async function scanZipEntries(
  reader: ZipReader<Uint8Array>,
  options: ScanZipEntriesOptions
): Promise<number> {
  const {
    maxEntryCount,
    rejectEncrypted = false,
    rejectEmptyPath = false,
    checkDeclaredBounds,
    signal,
    abortMessage,
    onEntry
  } = options

  const iterator = reader.getEntriesGenerator({ signal })
  let entryCount = 0
  let declaredTotalBytes = 0

  while (true) {
    throwIfZipAborted(signal, abortMessage)
    let nextResult: IteratorResult<Entry, boolean>
    try {
      nextResult = await iterator.next()
    } catch (err: unknown) {
      throw classifyZipReadError(err, 'Invalid or corrupted ZIP archive.', signal, abortMessage)
    }

    if (nextResult.done) {
      break
    }

    const entry = nextResult.value
    entryCount += 1
    if (entryCount > maxEntryCount) {
      throw new ZipPreflightError(
        'MAX_ENTRIES_EXCEEDED',
        `Archive exceeds maximum allowed entry count (${maxEntryCount}).`
      )
    }

    const normalizedPath = assertSafeZipEntry(entry, { rejectEmpty: rejectEmptyPath })

    if (rejectEncrypted && entry.encrypted) {
      throw new ZipPreflightError(
        'ENCRYPTED_ARCHIVE',
        `Encrypted ZIP entry "${entry.filename}" is not supported.`
      )
    }

    if (checkDeclaredBounds && !entry.directory) {
      checkDeclaredZipEntryBounds(entry, declaredTotalBytes, checkDeclaredBounds)
      declaredTotalBytes += entry.uncompressedSize
    }

    if (onEntry) {
      await onEntry(entry, normalizedPath)
    }
  }

  return entryCount
}

/**
 * Scans and indexes all validated file entries in a ZIP archive into exact and case-insensitive lookup maps.
 */
export async function indexZipFileEntries(
  reader: ZipReader<Uint8Array>,
  budget: ZipSecurityBudget,
  options: {
    readonly maxEntryCount: number
    readonly signal?: AbortSignal
    readonly abortMessage?: string
  }
): Promise<IndexedZipFiles> {
  const fileEntries = new Map<string, FileEntry>()
  const lowerFileEntries = new Map<string, FileEntry>()

  const entryCount = await scanZipEntries(reader, {
    maxEntryCount: options.maxEntryCount,
    rejectEncrypted: true,
    checkDeclaredBounds: budget,
    signal: options.signal,
    abortMessage: options.abortMessage,
    onEntry: (entry, normalizedPath) => {
      if (!entry.directory) {
        fileEntries.set(normalizedPath, entry)
        lowerFileEntries.set(normalizedPath.toLowerCase(), entry)
      }
    }
  })

  return {
    fileEntries,
    lowerFileEntries,
    entryCount,
    findEntry: (path: string) => fileEntries.get(path) ?? lowerFileEntries.get(path.toLowerCase())
  }
}

/**
 * Validates a ZIP entry path against Zip-Slip traversal, NUL bytes, absolute/UNC paths, and drive letters.
 * Returns the slash-normalized path with redundant empty and "." segments removed.
 */
export function validateSafeZipEntryPath(
  rawPath: string,
  options: ValidateZipPathOptions = {}
): string {
  const { rawFilename, rejectEmpty = false } = options

  if (rawFilename) {
    for (let i = 0; i < rawFilename.byteLength; i += 1) {
      if (rawFilename[i] === 0) {
        throw new ZipPreflightError(
          'ZIP_SLIP',
          'Rejected ZIP entry containing a NUL byte in its raw filename.'
        )
      }
    }
  }

  if (typeof rawPath !== 'string' || (rejectEmpty && rawPath.length === 0)) {
    throw new ZipPreflightError('ZIP_SLIP', 'Rejected ZIP entry with an empty filename.')
  }

  if (rawPath.includes('\0')) {
    throw new ZipPreflightError('ZIP_SLIP', `Rejected ZIP entry containing NUL byte: "${rawPath}"`)
  }
  if (rawPath.startsWith('/') || rawPath.startsWith('\\')) {
    throw new ZipPreflightError('ZIP_SLIP', `Rejected absolute or UNC ZIP entry path: "${rawPath}"`)
  }
  if (DRIVE_LETTER_RE.test(rawPath)) {
    throw new ZipPreflightError('ZIP_SLIP', `Rejected drive-qualified ZIP entry path: "${rawPath}"`)
  }

  const normalized = rawPath.replaceAll('\\', '/')
  const cleaned: string[] = []
  for (const segment of normalized.split('/')) {
    if (segment === '..') {
      throw new ZipPreflightError(
        'ZIP_SLIP',
        `Rejected path traversal segment ".." in ZIP entry: "${rawPath}"`
      )
    }
    if (segment.length === 0 || segment === '.') {
      continue
    }
    cleaned.push(segment)
  }
  return cleaned.join('/')
}

/**
 * Validates a ZipReader entry's raw filename, normalized path, and symlink flag.
 */
export function assertSafeZipEntry(
  entry: Entry,
  options: { readonly rejectEmpty?: boolean } = {}
): string {
  const normalizedPath = validateSafeZipEntryPath(entry.filename, {
    rawFilename: entry.rawFilename,
    rejectEmpty: options.rejectEmpty
  })
  if (entry.symlink) {
    throw new ZipPreflightError(
      'ZIP_SLIP',
      `Rejected symlink ZIP entry "${entry.filename}" inside archive.`
    )
  }
  return normalizedPath
}

/**
 * Resolves an OOXML relative relationship target within an archive while rejecting external schemes and root escapes.
 */
export function resolveArchiveRelativePath(baseDir: string, target: string): string | null {
  if (
    target.includes('\0') ||
    URI_SCHEME_RE.test(target) ||
    target.startsWith('//') ||
    target.startsWith('\\\\')
  ) {
    return null
  }
  const normalizedTarget = target.replaceAll('\\', '/')
  const joined = normalizedTarget.startsWith('/')
    ? normalizedTarget.slice(1)
    : `${baseDir}${normalizedTarget}`

  const stack: string[] = []
  for (const segment of joined.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      if (stack.length === 0) {
        throw new ZipPreflightError(
          'ZIP_SLIP',
          `OOXML relationship target escapes archive root: "${target}"`
        )
      }
      stack.pop()
    } else {
      stack.push(segment)
    }
  }
  return stack.join('/')
}

/**
 * Validates central-directory declared uncompressed size and compression ratio bounds before reading an entry.
 */
export function checkDeclaredZipEntryBounds(
  entry: FileEntry,
  declaredTotalSoFar: number,
  budget: ZipSecurityBudget
): void {
  if (declaredTotalSoFar + entry.uncompressedSize > budget.maxUncompressedBytes) {
    throw new ZipPreflightError(
      'MAX_BYTES_EXCEEDED',
      `Archive exceeds maximum allowed uncompressed size (${budget.maxUncompressedBytes} bytes).`
    )
  }
  if (entry.uncompressedSize >= budget.ratioCheckMinBytes) {
    const effectiveCompressed = getEffectiveCompressedSize(entry, budget.archiveByteLength)
    if (entry.uncompressedSize / effectiveCompressed > budget.maxCompressionRatio) {
      throw new ZipPreflightError(
        'MAX_RATIO_EXCEEDED',
        `Archive entry "${entry.filename}" exceeds compression ratio limit (${budget.maxCompressionRatio}x).`
      )
    }
  }
}

/**
 * Decompresses a single ZIP FileEntry with real-time streaming byte metering, enforcing per-entry byte limits,
 * cumulative archive byte limits, and compression ratio caps against actual decompressed output.
 */
export async function readZipEntryMetered(
  entry: FileEntry,
  budget: ZipSecurityBudget,
  options: ReadZipEntryMeteredOptions = {}
): Promise<Uint8Array<ArrayBuffer>> {
  const { maxEntryBytes, signal, abortMessage } = options
  throwIfZipAborted(signal, abortMessage)

  const entryController = new AbortController()
  const onParentAbort = () => {
    entryController.abort(signal?.reason)
  }
  signal?.addEventListener('abort', onParentAbort, { once: true })

  const chunks: Uint8Array[] = []
  let entryBytes = 0
  let meteringError: ZipPreflightError | null = null
  const effectiveCompressed = getEffectiveCompressedSize(entry, budget.archiveByteLength)

  const meteredStream = new WritableStream<Uint8Array>({
    write(chunk) {
      if (signal?.aborted) {
        entryController.abort(signal.reason)
        throw createZipAbortError(abortMessage)
      }
      if (!chunk || chunk.byteLength === 0) {
        return
      }

      entryBytes += chunk.byteLength
      budget.totalBytes += chunk.byteLength

      if (maxEntryBytes !== undefined && entryBytes > maxEntryBytes) {
        const err = new ZipPreflightError(
          'MAX_ENTRY_BYTES_EXCEEDED',
          `Entry "${entry.filename}" exceeds single-file extraction limit (${maxEntryBytes} bytes).`
        )
        meteringError = err
        entryController.abort(err)
        throw err
      }

      if (budget.totalBytes > budget.maxUncompressedBytes) {
        const err = new ZipPreflightError(
          'MAX_BYTES_EXCEEDED',
          `Decompressed archive size exceeds maximum limit (${budget.maxUncompressedBytes} bytes) while reading "${entry.filename}".`
        )
        meteringError = err
        entryController.abort(err)
        throw err
      }

      if (entryBytes >= budget.ratioCheckMinBytes) {
        const ratio = entryBytes / effectiveCompressed
        if (ratio > budget.maxCompressionRatio) {
          const err = new ZipPreflightError(
            'MAX_RATIO_EXCEEDED',
            `Archive entry "${entry.filename}" exceeds compression ratio limit (${budget.maxCompressionRatio}x, observed ${Math.round(ratio)}x).`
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
    throw classifyZipReadError(
      err,
      `Failed to decompress ZIP entry "${entry.filename}"`,
      signal,
      abortMessage
    )
  } finally {
    signal?.removeEventListener('abort', onParentAbort)
  }

  throwIfZipAborted(signal, abortMessage)
  return concatUint8Arrays(chunks, entryBytes)
}

/**
 * Computes a spoof-resistant compressed size basis bounded by the actual archive byte length.
 */
export function getEffectiveCompressedSize(entry: FileEntry, archiveByteLength: number): number {
  const reported =
    Number.isFinite(entry.compressedSize) && entry.compressedSize > 0 ? entry.compressedSize : 1
  return Math.max(1, Math.min(reported, Math.max(1, archiveByteLength)))
}

/**
 * Classifies unknown @zip.js/zip.js read or decompression errors into ZipPreflightError while preserving AbortError.
 */
export function classifyZipReadError(
  err: unknown,
  fallbackMessage: string,
  signal?: AbortSignal,
  abortMessage?: string
): unknown {
  if (err instanceof ZipPreflightError) {
    return err
  }
  if (isZipAbortError(err, signal)) {
    return isZipAbortError(err) ? err : createZipAbortError(abortMessage)
  }
  if (isZipJsUnsafeFilenameError(err)) {
    return new ZipPreflightError(
      'ZIP_SLIP',
      'Rejected unsafe ZIP entry path (path traversal or invalid filename).',
      { cause: err }
    )
  }
  if (err instanceof Error && err.message === ERR_ENCRYPTED_CENTRAL_DIRECTORY) {
    return new ZipPreflightError('ENCRYPTED_ARCHIVE', 'Encrypted ZIP archives are not supported.', {
      cause: err
    })
  }
  const detail = err instanceof Error && err.message.trim().length > 0 ? `: ${err.message}` : ''
  return new ZipPreflightError('INVALID_ARCHIVE', `${fallbackMessage}${detail}`, { cause: err })
}

/**
 * Normalizes Uint8Array or ArrayBuffer input into a Uint8Array view without copying.
 */
export function toUint8Array(input: Uint8Array | ArrayBuffer): Uint8Array {
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
  }
  return new Uint8Array(input)
}

/**
 * Merges decompressed byte chunks into a contiguous Uint8Array backed by a standard ArrayBuffer.
 */
export function concatUint8Arrays(
  chunks: readonly Uint8Array[],
  totalBytes: number
): Uint8Array<ArrayBuffer> {
  const merged = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

/**
 * Creates a standard AbortError without depending on DOMException availability across runtimes.
 */
export function createZipAbortError(message = 'ZIP operation was aborted.'): Error {
  const error = new Error(message)
  error.name = 'AbortError'
  return error
}

/**
 * Throws an AbortError immediately when the supplied AbortSignal is already aborted.
 */
export function throwIfZipAborted(signal?: AbortSignal, message?: string): void {
  if (signal?.aborted) {
    throw createZipAbortError(message)
  }
}

/**
 * Checks whether an error (or active AbortSignal) represents an AbortError across Browser, Worker, and Node runtimes.
 */
export function isZipAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return true
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    // Why: Narrowing unknown thrown DOMException-like objects across worker/node runtimes without DOM lib assumptions.
    (error as { readonly name?: unknown }).name === 'AbortError'
  )
}

function isZipJsUnsafeFilenameError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.message === ERR_UNSAFE_FILENAME || /unsafe filename/i.test(err.message))
  )
}
