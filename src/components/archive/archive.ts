// Pure ZIP directory indexer, hierarchical tree builder, Zip-Slip guard, and streaming metered single-entry extractor.
import { Uint8ArrayReader, ZipReader, type Entry, type FileEntry } from '@zip.js/zip.js'

export type ArchiveErrorCode =
  | 'INVALID_ARCHIVE'
  | 'ZIP_SLIP'
  | 'MAX_ENTRIES_EXCEEDED'
  | 'MAX_BYTES_EXCEEDED'
  | 'MAX_ENTRY_EXTRACT_BYTES_EXCEEDED'
  | 'MAX_RATIO_EXCEEDED'
  | 'ENTRY_NOT_FOUND'
  | 'ENCRYPTED_ENTRY'
  | 'ABORTED'

export class ArchiveError extends Error {
  readonly code: ArchiveErrorCode

  constructor(code: ArchiveErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ArchiveError'
    this.code = code
  }
}

export interface ArchiveSecurityOptions {
  readonly maxUncompressedBytes?: number
  readonly maxCompressionRatio?: number
  readonly maxEntryCount?: number
  readonly maxEntryExtractBytes?: number
  readonly signal?: AbortSignal
}

export interface ArchiveEntrySummary {
  readonly path: string
  readonly name: string
  readonly directory: boolean
  readonly uncompressedSize: number
  readonly compressedSize: number
  readonly encrypted: boolean
  readonly lastModified: Date | null
}

export interface ArchiveTreeNode {
  readonly path: string
  readonly name: string
  readonly kind: 'folder' | 'file'
  readonly uncompressedSize: number
  readonly compressedSize: number
  readonly encrypted: boolean
  readonly lastModified: Date | null
  readonly children: readonly ArchiveTreeNode[]
}

export interface ArchiveDirectoryIndex {
  readonly entries: readonly ArchiveEntrySummary[]
  readonly tree: readonly ArchiveTreeNode[]
  readonly totalFiles: number
  readonly totalFolders: number
  readonly totalUncompressedBytes: number
  readonly totalCompressedBytes: number
}

export interface ExtractedArchiveEntry {
  readonly path: string
  readonly name: string
  readonly extension: string
  readonly mimeType: string
  readonly bytes: Uint8Array<ArrayBuffer>
}

interface MutableFolderNode {
  readonly path: string
  readonly name: string
  readonly childrenMap: Map<string, MutableTreeNode>
  lastModified: Date | null
}

interface MutableFileNode {
  readonly path: string
  readonly name: string
  readonly uncompressedSize: number
  readonly compressedSize: number
  readonly encrypted: boolean
  readonly lastModified: Date | null
}

type MutableTreeNode =
  | { readonly kind: 'folder'; readonly data: MutableFolderNode }
  | { readonly kind: 'file'; readonly data: MutableFileNode }

const DEFAULT_MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
const DEFAULT_MAX_COMPRESSION_RATIO = 100
const DEFAULT_MAX_ENTRY_COUNT = 10_000
const DEFAULT_MAX_ENTRY_EXTRACT_BYTES = 25 * 1024 * 1024
const DEFAULT_RATIO_CHECK_MIN_BYTES = 32 * 1024
const DRIVE_LETTER_RE = /^[a-zA-Z]:/

/**
 * Reads a ZIP archive central directory without decompressing entries, validating Zip-Slip, entry count,
 * and declared size/ratio bounds, and builds a sorted hierarchical directory tree.
 */
export async function readArchiveIndex(
  input: Uint8Array | ArrayBuffer,
  options: ArchiveSecurityOptions = {}
): Promise<ArchiveDirectoryIndex> {
  const signal = options.signal
  throwIfAborted(signal)

  const bytes = toUint8Array(input)
  if (bytes.byteLength === 0) {
    throw new ArchiveError('INVALID_ARCHIVE', 'ZIP archive is empty.')
  }

  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES
  const maxCompressionRatio = options.maxCompressionRatio ?? DEFAULT_MAX_COMPRESSION_RATIO
  const maxEntryCount = options.maxEntryCount ?? DEFAULT_MAX_ENTRY_COUNT

  const reader = new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false })

  try {
    const entries: ArchiveEntrySummary[] = []
    let entryCount = 0
    let declaredUncompressedBytes = 0

    try {
      for await (const entry of reader.getEntriesGenerator({ signal })) {
        throwIfAborted(signal)
        entryCount += 1
        if (entryCount > maxEntryCount) {
          throw new ArchiveError(
            'MAX_ENTRIES_EXCEEDED',
            `Archive exceeds maximum allowed entry count (${maxEntryCount}).`
          )
        }

        assertSafeArchiveEntry(entry)
        const normalizedPath = validateArchiveEntryPath(entry.filename)
        if (normalizedPath.length === 0) {
          continue
        }

        if (!entry.directory) {
          declaredUncompressedBytes += entry.uncompressedSize

          if (declaredUncompressedBytes > maxUncompressedBytes) {
            throw new ArchiveError(
              'MAX_BYTES_EXCEEDED',
              `Archive exceeds maximum allowed uncompressed size (${maxUncompressedBytes} bytes).`
            )
          }

          if (entry.uncompressedSize >= DEFAULT_RATIO_CHECK_MIN_BYTES) {
            const effectiveCompressed = getEffectiveCompressedSize(entry, bytes.byteLength)
            if (entry.uncompressedSize / effectiveCompressed > maxCompressionRatio) {
              throw new ArchiveError(
                'MAX_RATIO_EXCEEDED',
                `Archive entry "${entry.filename}" exceeds compression ratio limit (${maxCompressionRatio}x).`
              )
            }
          }
        }

        const baseName = normalizedPath.split('/').pop() ?? normalizedPath
        entries.push({
          path: normalizedPath,
          name: baseName,
          directory: entry.directory,
          uncompressedSize: entry.directory ? 0 : entry.uncompressedSize,
          compressedSize: entry.directory ? 0 : entry.compressedSize,
          encrypted: entry.encrypted,
          lastModified: entry.lastModDate instanceof Date ? entry.lastModDate : null
        })
      }
    } catch (err: unknown) {
      throw toArchiveReadError(err, 'Invalid or corrupted ZIP archive.')
    }

    const { tree, totalFiles, totalFolders } = buildArchiveTree(entries)
    let totalUncompressedBytes = 0
    let totalCompressedBytes = 0
    for (const node of tree) {
      totalUncompressedBytes += node.uncompressedSize
      totalCompressedBytes += node.compressedSize
    }

    return {
      entries,
      tree,
      totalFiles,
      totalFolders,
      totalUncompressedBytes,
      totalCompressedBytes
    }
  } finally {
    try {
      await reader.close()
    } catch {
      // Why: Preserve primary parse/abort error when closing an aborted ZipReader.
    }
  }
}

/**
 * Lazily extracts a single file entry from a ZIP archive via real-time streaming byte metering,
 * enforcing maxEntryExtractBytes, maxUncompressedBytes, and maxCompressionRatio on actual decompressed bytes.
 */
export async function extractArchiveEntry(
  input: Uint8Array | ArrayBuffer,
  targetPath: string,
  options: ArchiveSecurityOptions = {}
): Promise<ExtractedArchiveEntry> {
  const signal = options.signal
  throwIfAborted(signal)

  const normalizedTarget = validateArchiveEntryPath(targetPath)
  const bytes = toUint8Array(input)
  if (bytes.byteLength === 0) {
    throw new ArchiveError('INVALID_ARCHIVE', 'ZIP archive is empty.')
  }

  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES
  const maxEntryExtractBytes = options.maxEntryExtractBytes ?? DEFAULT_MAX_ENTRY_EXTRACT_BYTES
  const maxCompressionRatio = options.maxCompressionRatio ?? DEFAULT_MAX_COMPRESSION_RATIO
  const maxEntryCount = options.maxEntryCount ?? DEFAULT_MAX_ENTRY_COUNT
  const effectiveByteLimit = Math.min(maxEntryExtractBytes, maxUncompressedBytes)

  const reader = new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false })

  try {
    let matchedEntry: FileEntry | null = null
    let entryCount = 0

    try {
      for await (const entry of reader.getEntriesGenerator({ signal })) {
        throwIfAborted(signal)
        entryCount += 1
        if (entryCount > maxEntryCount) {
          throw new ArchiveError(
            'MAX_ENTRIES_EXCEEDED',
            `Archive exceeds maximum allowed entry count (${maxEntryCount}).`
          )
        }

        assertSafeArchiveEntry(entry)
        const normalizedPath = validateArchiveEntryPath(entry.filename)
        if (!entry.directory && normalizedPath === normalizedTarget) {
          matchedEntry = entry
        }
      }
    } catch (err: unknown) {
      throw toArchiveReadError(err, 'Invalid or corrupted ZIP archive.')
    }

    if (!matchedEntry) {
      throw new ArchiveError('ENTRY_NOT_FOUND', `Archive entry not found: "${normalizedTarget}".`)
    }

    if (matchedEntry.encrypted) {
      throw new ArchiveError(
        'ENCRYPTED_ENTRY',
        `Archive entry "${normalizedTarget}" is password-protected and cannot be extracted.`
      )
    }

    const effectiveCompressed = getEffectiveCompressedSize(matchedEntry, bytes.byteLength)
    const chunks: Uint8Array[] = []
    let actualBytes = 0

    const writer = new WritableStream<Uint8Array>({
      write(chunk) {
        throwIfAborted(signal)
        if (chunk.byteLength === 0) {
          return
        }
        actualBytes += chunk.byteLength

        if (actualBytes > maxEntryExtractBytes) {
          throw new ArchiveError(
            'MAX_ENTRY_EXTRACT_BYTES_EXCEEDED',
            `Entry "${normalizedTarget}" exceeds single-file extraction limit (${maxEntryExtractBytes} bytes).`
          )
        }

        if (actualBytes > effectiveByteLimit) {
          throw new ArchiveError(
            'MAX_BYTES_EXCEEDED',
            `Entry "${normalizedTarget}" exceeds maximum uncompressed size (${effectiveByteLimit} bytes).`
          )
        }

        if (
          actualBytes >= DEFAULT_RATIO_CHECK_MIN_BYTES &&
          actualBytes / effectiveCompressed > maxCompressionRatio
        ) {
          throw new ArchiveError(
            'MAX_RATIO_EXCEEDED',
            `Entry "${normalizedTarget}" exceeds compression ratio limit (${maxCompressionRatio}x).`
          )
        }

        const copy = new Uint8Array(chunk.byteLength)
        copy.set(chunk)
        chunks.push(copy)
      }
    })

    try {
      await matchedEntry.getData(writer, { useWebWorkers: false, signal })
    } catch (err: unknown) {
      throw toArchiveReadError(
        err,
        `Failed to read archive entry "${normalizedTarget}" from ZIP archive.`
      )
    }
    throwIfAborted(signal)

    const merged = concatChunks(chunks, actualBytes)
    const name = normalizedTarget.split('/').pop() ?? normalizedTarget
    const extension = getFileExtension(name)
    const mimeType = inferMimeTypeFromFilename(name)

    return {
      path: normalizedTarget,
      name,
      extension,
      mimeType,
      bytes: merged
    }
  } finally {
    try {
      await reader.close()
    } catch {
      // Why: Preserve primary parse/abort error when closing an aborted ZipReader.
    }
  }
}

function assertSafeArchiveEntry(entry: Entry): void {
  const rawFilename = entry.rawFilename
  if (rawFilename) {
    for (let i = 0; i < rawFilename.byteLength; i += 1) {
      if (rawFilename[i] === 0) {
        throw new ArchiveError(
          'ZIP_SLIP',
          'Rejected archive entry containing a NUL byte in its raw filename.'
        )
      }
    }
  }
  if (entry.symlink) {
    throw new ArchiveError('ZIP_SLIP', `Rejected symlink entry "${entry.filename}" inside archive.`)
  }
}

/**
 * Validates a ZIP entry path against Zip-Slip traversal, absolute/UNC paths, drive letters, and NUL bytes.
 */
export function validateArchiveEntryPath(rawPath: string): string {
  if (rawPath.includes('\0')) {
    throw new ArchiveError('ZIP_SLIP', `Rejected archive entry containing NUL byte: "${rawPath}"`)
  }
  if (rawPath.startsWith('/') || rawPath.startsWith('\\')) {
    throw new ArchiveError('ZIP_SLIP', `Rejected absolute or UNC archive entry path: "${rawPath}"`)
  }
  if (DRIVE_LETTER_RE.test(rawPath)) {
    throw new ArchiveError('ZIP_SLIP', `Rejected drive-qualified archive entry path: "${rawPath}"`)
  }

  const normalized = rawPath.replaceAll('\\', '/')
  const cleaned: string[] = []
  for (const segment of normalized.split('/')) {
    if (segment === '..') {
      throw new ArchiveError(
        'ZIP_SLIP',
        `Rejected path traversal segment ".." in archive entry: "${rawPath}"`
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
 * Builds a sorted hierarchical folder/file tree from flat validated archive entries.
 */
export function buildArchiveTree(entries: readonly ArchiveEntrySummary[]): {
  readonly tree: readonly ArchiveTreeNode[]
  readonly totalFiles: number
  readonly totalFolders: number
} {
  const rootChildren = new Map<string, MutableTreeNode>()

  const ensureFolder = (
    parentMap: Map<string, MutableTreeNode>,
    folderPath: string,
    folderName: string,
    lastModified: Date | null
  ): MutableFolderNode => {
    const existing = parentMap.get(folderName)
    if (existing && existing.kind === 'folder') {
      if (!existing.data.lastModified && lastModified) {
        existing.data.lastModified = lastModified
      }
      return existing.data
    }
    const created: MutableFolderNode = {
      path: folderPath,
      name: folderName,
      childrenMap: new Map(),
      lastModified
    }
    parentMap.set(folderName, { kind: 'folder', data: created })
    return created
  }

  for (const entry of entries) {
    const segments = entry.path.split('/').filter((s) => s.length > 0)
    if (segments.length === 0) continue

    let currentMap = rootChildren
    let prefix = ''

    const folderDepth = entry.directory ? segments.length : segments.length - 1
    for (let i = 0; i < folderDepth; i += 1) {
      const seg = segments[i]
      if (!seg) continue
      prefix = prefix.length > 0 ? `${prefix}/${seg}` : seg
      const folder = ensureFolder(
        currentMap,
        prefix,
        seg,
        entry.directory && i === folderDepth - 1 ? entry.lastModified : null
      )
      currentMap = folder.childrenMap
    }

    if (!entry.directory) {
      const fileName = segments[segments.length - 1]
      if (!fileName) continue
      currentMap.set(fileName, {
        kind: 'file',
        data: {
          path: entry.path,
          name: fileName,
          uncompressedSize: entry.uncompressedSize,
          compressedSize: entry.compressedSize,
          encrypted: entry.encrypted,
          lastModified: entry.lastModified
        }
      })
    }
  }

  let totalFiles = 0
  let totalFolders = 0
  const freeze = (map: Map<string, MutableTreeNode>): readonly ArchiveTreeNode[] => {
    const nodes: ArchiveTreeNode[] = []
    for (const item of map.values()) {
      if (item.kind === 'folder') {
        totalFolders += 1
        const children = freeze(item.data.childrenMap)
        let folderSize = 0
        let folderCompressed = 0
        for (const child of children) {
          folderSize += child.uncompressedSize
          folderCompressed += child.compressedSize
        }
        nodes.push({
          path: item.data.path,
          name: item.data.name,
          kind: 'folder',
          uncompressedSize: folderSize,
          compressedSize: folderCompressed,
          encrypted: false,
          lastModified: item.data.lastModified,
          children
        })
      } else {
        totalFiles += 1
        nodes.push({
          path: item.data.path,
          name: item.data.name,
          kind: 'file',
          uncompressedSize: item.data.uncompressedSize,
          compressedSize: item.data.compressedSize,
          encrypted: item.data.encrypted,
          lastModified: item.data.lastModified,
          children: EMPTY_TREE_NODES
        })
      }
    }
    return nodes.toSorted((a, b) => {
      if (a.kind !== b.kind) {
        return a.kind === 'folder' ? -1 : 1
      }
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    })
  }

  const tree = freeze(rootChildren)
  return { tree, totalFiles, totalFolders }
}

/**
 * Infers a standard MIME type from a filename extension for extracted archive entries.
 */
export function inferMimeTypeFromFilename(filename: string): string {
  const ext = getFileExtension(filename)
  switch (ext) {
    case 'txt':
    case 'log':
    case 'ini':
    case 'cfg':
    case 'conf':
    case 'env':
      return 'text/plain'
    case 'md':
    case 'markdown':
      return 'text/markdown'
    case 'html':
    case 'htm':
      return 'text/html'
    case 'css':
      return 'text/css'
    case 'csv':
      return 'text/csv'
    case 'tsv':
      return 'text/tab-separated-values'
    case 'json':
      return 'application/json'
    case 'xml':
      return 'application/xml'
    case 'yaml':
    case 'yml':
      return 'application/yaml'
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'application/javascript'
    case 'ts':
    case 'tsx':
      return 'application/typescript'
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
    case 'mp3':
      return 'audio/mpeg'
    case 'wav':
      return 'audio/wav'
    case 'mp4':
      return 'video/mp4'
    case 'webm':
      return 'video/webm'
    case 'pdf':
      return 'application/pdf'
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    case 'zip':
      return 'application/zip'
    case 'ipynb':
      return 'application/x-ipynb+json'
    case 'mmd':
    case 'mermaid':
      return 'text/vnd.mermaid'
    default:
      return 'application/octet-stream'
  }
}

const EMPTY_TREE_NODES: readonly ArchiveTreeNode[] = []

function getFileExtension(filename: string): string {
  const base = filename.split('/').pop() ?? filename
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) {
    return ''
  }
  return base.slice(dot + 1).toLowerCase()
}

function getEffectiveCompressedSize(entry: FileEntry, archiveByteLength: number): number {
  const reported = entry.compressedSize > 0 ? entry.compressedSize : 1
  return Math.max(1, Math.min(reported, Math.max(1, archiveByteLength)))
}

function concatChunks(chunks: readonly Uint8Array[], totalBytes: number): Uint8Array<ArrayBuffer> {
  const merged = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

function toUint8Array(input: Uint8Array | ArrayBuffer): Uint8Array {
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
  }
  return new Uint8Array(input)
}

function toArchiveReadError(err: unknown, fallbackMessage: string): unknown {
  if (err instanceof ArchiveError || isArchiveAbortError(err)) {
    return err
  }
  if (isZipJsUnsafeFilenameError(err)) {
    return new ArchiveError(
      'ZIP_SLIP',
      'Rejected unsafe archive entry path (path traversal or invalid filename).',
      { cause: err }
    )
  }
  const detail = err instanceof Error && err.message.trim().length > 0 ? ` (${err.message})` : ''
  return new ArchiveError('INVALID_ARCHIVE', `${fallbackMessage}${detail}`, { cause: err })
}

function isArchiveAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return true
  }
  return err instanceof Error && err.name === 'AbortError'
}

function isZipJsUnsafeFilenameError(err: unknown): boolean {
  return err instanceof Error && /unsafe filename/i.test(err.message)
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error('Archive operation was aborted.')
    error.name = 'AbortError'
    throw error
  }
}
