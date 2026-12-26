// Public barrel for @jeryfan/kumi/docx (optional peers: docx-preview, @zip.js/zip.js; explicit named exports only).
export {
  DEFAULT_DOCX_LABELS,
  DocxViewer,
  type DocxViewerLabels,
  type DocxViewerOptions,
  type DocxViewerProps
} from './DocxViewer.js'
export { docxViewerPlugin, type DocxViewerPluginOptions } from './plugin.js'
export {
  assertSafeZipEntryPath,
  DocxPreflightError,
  preflightAndSanitizeDocxZip,
  type DocxPreflightErrorCode,
  type DocxPreflightResult,
  type DocxZipPreflightOptions
} from './zipPreflight.js'
