// Pure ZIP directory indexer, hierarchical tree builder, Zip-Slip guard, and streaming metered single-entry extractor.
import type { FileEntry } from '@zip.js/zip.js'
import {
  DEFAULT_ZIP_MAX_COMPRESSION_RATIO,
  DEFAULT_ZIP_MAX_UNCOMPRESSED_BYTES,
  DEFAULT_ZIP_RATIO_CHECK_MIN_BYTES,
  readZipEntryMetered,
  scanZipEntries,
  throwIfZipAborted,
  toUint8Array,
  validateSafeZipEntryPath,
  withZipReader,
  ZipPreflightError,
  type ZipSecurityBudget
} from '../viewer/zipPreflight.js'

export type ArchiveErrorCode =
  | 'INVALID_ARCHIVE'
  | 'ZIP_SLIP'
  | 'MAX_ENTRIES_EXCEEDED'
  | 'MAX_BYTES_EXCEEDED'
  | 'MAX_ENTRY_EXTRACT_BYTES_EXCEEDED'
  | 'MAX_RATIO_EXCEEDED'
  | 'ENTRY_NOT_FOUND'
  | 'ENCRYPTED_ENTRY'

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

const DEFAULT_MAX_ENTRY_COUNT = 10_000
const DEFAULT_MAX_ENTRY_EXTRACT_BYTES = 25 * 1024 * 1024
const ARCHIVE_ABORT_MESSAGE = 'Archive operation was aborted.'

/**
 * Reads a ZIP archive central directory without decompressing entries, validating Zip-Slip, entry count,
 * and declared size/ratio bounds, and builds a sorted hierarchical directory tree.
 */
export async function readArchiveIndex(
  input: Uint8Array | ArrayBuffer,
  options: ArchiveSecurityOptions = {}
): Promise<ArchiveDirectoryIndex> {
  const signal = options.signal
  throwIfZipAborted(signal, ARCHIVE_ABORT_MESSAGE)

  const bytes = toUint8Array(input)
  if (bytes.byteLength === 0) {
    throw new ArchiveError('INVALID_ARCHIVE', 'ZIP archive is empty.')
  }

  const budget: ZipSecurityBudget = {
    archiveByteLength: bytes.byteLength,
    maxUncompressedBytes: options.maxUncompressedBytes ?? DEFAULT_ZIP_MAX_UNCOMPRESSED_BYTES,
    maxCompressionRatio: options.maxCompressionRatio ?? DEFAULT_ZIP_MAX_COMPRESSION_RATIO,
    ratioCheckMinBytes: DEFAULT_ZIP_RATIO_CHECK_MIN_BYTES,
    totalBytes: 0
  }
  const maxEntryCount = options.maxEntryCount ?? DEFAULT_MAX_ENTRY_COUNT

  const entries: ArchiveEntrySummary[] = []
  try {
    await withZipReader(bytes, (reader) =>
      scanZipEntries(reader, {
        maxEntryCount,
        checkDeclaredBounds: budget,
        signal,
        abortMessage: ARCHIVE_ABORT_MESSAGE,
        onEntry: (entry, normalizedPath) => {
          if (normalizedPath.length === 0) {
            return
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
      })
    )
  } catch (err: unknown) {
    throw toArchiveError(err)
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
  throwIfZipAborted(signal, ARCHIVE_ABORT_MESSAGE)

  const normalizedTarget = validateArchiveEntryPath(targetPath)
  const bytes = toUint8Array(input)
  if (bytes.byteLength === 0) {
    throw new ArchiveError('INVALID_ARCHIVE', 'ZIP archive is empty.')
  }

  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_ZIP_MAX_UNCOMPRESSED_BYTES
  const maxEntryExtractBytes = options.maxEntryExtractBytes ?? DEFAULT_MAX_ENTRY_EXTRACT_BYTES
  const maxCompressionRatio = options.maxCompressionRatio ?? DEFAULT_ZIP_MAX_COMPRESSION_RATIO
  const maxEntryCount = options.maxEntryCount ?? DEFAULT_MAX_ENTRY_COUNT

  const budget: ZipSecurityBudget = {
    archiveByteLength: bytes.byteLength,
    maxUncompressedBytes,
    maxCompressionRatio,
    ratioCheckMinBytes: DEFAULT_ZIP_RATIO_CHECK_MIN_BYTES,
    totalBytes: 0
  }

  let extractedBytes: Uint8Array<ArrayBuffer>
  try {
    extractedBytes = await withZipReader(bytes, async (reader) => {
      let matchedEntry: FileEntry | null = null
      await scanZipEntries(reader, {
        maxEntryCount,
        signal,
        abortMessage: ARCHIVE_ABORT_MESSAGE,
        onEntry: (entry, normalizedPath) => {
          if (!entry.directory && normalizedPath === normalizedTarget) {
            matchedEntry = entry
          }
        }
      })

      if (!matchedEntry) {
        throw new ArchiveError('ENTRY_NOT_FOUND', `Archive entry not found: "${normalizedTarget}".`)
      }

      const fileEntry: FileEntry = matchedEntry
      if (fileEntry.encrypted) {
        throw new ArchiveError(
          'ENCRYPTED_ENTRY',
          `Archive entry "${normalizedTarget}" is password-protected and cannot be extracted.`
        )
      }

      return await readZipEntryMetered(fileEntry, budget, {
        maxEntryBytes: maxEntryExtractBytes,
        signal,
        abortMessage: ARCHIVE_ABORT_MESSAGE
      })
    })
  } catch (err: unknown) {
    throw toArchiveError(err)
  }

  const name = normalizedTarget.split('/').pop() ?? normalizedTarget
  const extension = getFileExtension(name)
  const mimeType = inferMimeTypeFromFilename(name)

  return {
    path: normalizedTarget,
    name,
    extension,
    mimeType,
    bytes: extractedBytes
  }
}

/**
 * Validates a ZIP entry path against Zip-Slip traversal, absolute/UNC paths, drive letters, and NUL bytes.
 */
export function validateArchiveEntryPath(rawPath: string): string {
  try {
    return validateSafeZipEntryPath(rawPath)
  } catch (err: unknown) {
    throw toArchiveError(err)
  }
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

function toArchiveError(err: unknown): unknown {
  if (!(err instanceof ZipPreflightError)) {
    return err
  }
  const codeMap: Readonly<Record<ZipPreflightError['code'], ArchiveErrorCode>> = {
    INVALID_ARCHIVE: 'INVALID_ARCHIVE',
    ENCRYPTED_ARCHIVE: 'INVALID_ARCHIVE',
    ZIP_SLIP: 'ZIP_SLIP',
    MAX_ENTRIES_EXCEEDED: 'MAX_ENTRIES_EXCEEDED',
    MAX_BYTES_EXCEEDED: 'MAX_BYTES_EXCEEDED',
    MAX_ENTRY_BYTES_EXCEEDED: 'MAX_ENTRY_EXTRACT_BYTES_EXCEEDED',
    MAX_RATIO_EXCEEDED: 'MAX_RATIO_EXCEEDED'
  }
  return new ArchiveError(codeMap[err.code], err.message, { cause: err.cause ?? err })
}
