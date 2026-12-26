// Internal-only attachment classification, extension extraction, and size formatting helpers for @jeryfan/kumi/ai (not publicly exported).
import type { AgentAttachment } from './types.js'
import { sanitizePreviewUrl } from './urlSafety.js'

export type AttachmentFileCategory = 'code' | 'spreadsheet' | 'archive' | 'document' | 'generic'

const CODE_EXTENSIONS = new Set<string>([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'rb',
  'rs',
  'go',
  'java',
  'kt',
  'swift',
  'c',
  'cc',
  'cpp',
  'h',
  'hpp',
  'cs',
  'php',
  'sh',
  'bash',
  'zsh',
  'sql',
  'json',
  'yaml',
  'yml',
  'toml',
  'xml',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'vue',
  'svelte'
])

const SPREADSHEET_EXTENSIONS = new Set<string>(['csv', 'tsv', 'xls', 'xlsx', 'ods', 'numbers'])

const ARCHIVE_EXTENSIONS = new Set<string>(['zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'bz2', 'xz'])

const DOCUMENT_EXTENSIONS = new Set<string>([
  'md',
  'markdown',
  'txt',
  'pdf',
  'doc',
  'docx',
  'rtf',
  'odt',
  'log',
  'pages'
])

/** Returns true when an attachment should be treated as an image attachment. */
export function isImageAttachment(attachment: AgentAttachment): boolean {
  if (attachment.kind === 'image') return true
  if (attachment.kind === 'file') return false
  return Boolean(attachment.mimeType?.toLowerCase().startsWith('image/'))
}

/** Resolves a sanitized thumbnail URL for compact previews (chips and gallery tiles). */
export function resolveAttachmentThumbnailUrl(attachment: AgentAttachment): string | undefined {
  const directThumb = sanitizePreviewUrl(attachment.thumbnailUrl ?? attachment.previewUrl)
  if (directThumb) return directThumb
  if (isImageAttachment(attachment)) {
    return sanitizePreviewUrl(attachment.url)
  }
  return undefined
}

/** Resolves a sanitized full image URL for gallery rendering and previews. */
export function resolveAttachmentImageUrl(attachment: AgentAttachment): string | undefined {
  return sanitizePreviewUrl(attachment.url ?? attachment.previewUrl ?? attachment.thumbnailUrl)
}

/** Extracts a lowercase file extension (without leading dot) from explicit metadata or filename. */
export function resolveAttachmentExtension(attachment: AgentAttachment): string | undefined {
  if (attachment.extension) {
    const cleaned = attachment.extension.trim().replace(/^\./, '').toLowerCase()
    if (cleaned.length > 0) return cleaned
  }
  const dotIdx = attachment.name.lastIndexOf('.')
  if (dotIdx <= 0 || dotIdx === attachment.name.length - 1) return undefined
  const ext = attachment.name
    .slice(dotIdx + 1)
    .trim()
    .toLowerCase()
  return ext.length > 0 && ext.length <= 12 ? ext : undefined
}

/** Classifies a file attachment into a semantic icon category based on extension or MIME type. */
export function classifyFileAttachment(attachment: AgentAttachment): AttachmentFileCategory {
  const ext = resolveAttachmentExtension(attachment)
  if (ext) {
    if (CODE_EXTENSIONS.has(ext)) return 'code'
    if (SPREADSHEET_EXTENSIONS.has(ext)) return 'spreadsheet'
    if (ARCHIVE_EXTENSIONS.has(ext)) return 'archive'
    if (DOCUMENT_EXTENSIONS.has(ext)) return 'document'
  }
  const mime = attachment.mimeType?.toLowerCase()
  if (mime) {
    if (mime.includes('spreadsheet') || mime.includes('csv') || mime.includes('excel')) {
      return 'spreadsheet'
    }
    if (mime.includes('zip') || mime.includes('tar') || mime.includes('compressed')) {
      return 'archive'
    }
    if (mime.includes('json') || mime.includes('javascript') || mime.includes('typescript')) {
      return 'code'
    }
    if (mime.startsWith('text/') || mime.includes('pdf') || mime.includes('word')) {
      return 'document'
    }
  }
  return 'generic'
}

/** Formats a byte count into a concise human-readable size label. */
export function formatAttachmentBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Splits attachments into renderable images (with safe URLs) and file cards. */
export function partitionAttachments(attachments: readonly AgentAttachment[]): {
  readonly images: readonly { readonly attachment: AgentAttachment; readonly src: string }[]
  readonly files: readonly AgentAttachment[]
} {
  const images: { readonly attachment: AgentAttachment; readonly src: string }[] = []
  const files: AgentAttachment[] = []
  for (const attachment of attachments) {
    if (isImageAttachment(attachment)) {
      const src = resolveAttachmentThumbnailUrl(attachment) ?? resolveAttachmentImageUrl(attachment)
      if (src) {
        images.push({ attachment, src })
        continue
      }
    }
    files.push(attachment)
  }
  return { images, files }
}
