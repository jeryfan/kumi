// Public barrel for @jeryfan/kumi/docx (optional peers: docx-preview, @zip.js/zip.js; explicit named exports only).
export { DocxViewer, type DocxViewerOptions, type DocxViewerProps } from './DocxViewer.js'
export { docxViewerPlugin, type DocxViewerPluginOptions } from './plugin.js'
export {
  assertSafeZipEntryPath,
  DocxPreflightError,
  preflightAndSanitizeDocxZip,
  type DocxPreflightErrorCode,
  type DocxPreflightResult,
  type DocxZipPreflightOptions
} from './zipPreflight.js'
