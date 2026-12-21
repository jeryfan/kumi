// Public barrel for @jeryfan/kumi/archive (optional peer: @zip.js/zip.js; explicit named exports only).
export {
  ArchiveError,
  buildArchiveTree,
  extractArchiveEntry,
  inferMimeTypeFromFilename,
  readArchiveIndex,
  validateArchiveEntryPath,
  type ArchiveDirectoryIndex,
  type ArchiveEntrySummary,
  type ArchiveErrorCode,
  type ArchiveSecurityOptions,
  type ArchiveTreeNode,
  type ExtractedArchiveEntry
} from './archive.js'
export {
  ArchiveViewer,
  type ArchiveViewerOptions,
  type ArchiveViewerProps
} from './ArchiveViewer.js'
export { archiveViewerPlugin, type ArchiveViewerPluginOptions } from './plugin.js'
