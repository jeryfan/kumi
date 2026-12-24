// Public barrel for @jeryfan/kumi/spreadsheet (optional peer: @zip.js/zip.js; explicit named exports only; never exports worker.ts).
export {
  createSpreadsheetWorkerHandler,
  type SpreadsheetWorkerParseOptions,
  type SpreadsheetWorkerPostMessage,
  type SpreadsheetWorkerRequest,
  type SpreadsheetWorkerResponse
} from './handler.js'
export {
  columnIndexToLabel,
  createSheetLookup,
  parseCellReference,
  parseDelimitedSpreadsheet,
  parseSpreadsheet,
  parseXlsx,
  SpreadsheetParseError,
  validateZipEntryPath,
  type ParsedCellTuple,
  type ParsedFormulaTuple,
  type ParsedMergeRange,
  type ParsedNumericTuple,
  type ParsedSheet,
  type ParsedSheetRow,
  type ParsedWorkbook,
  type SpreadsheetFormat,
  type SpreadsheetParseErrorCode,
  type SpreadsheetParseOptions
} from './parser.js'
export { spreadsheetViewerPlugin, type SpreadsheetViewerPluginOptions } from './plugin.js'
export {
  DEFAULT_SPREADSHEET_VIEWER_LABELS,
  SpreadsheetViewer,
  type SpreadsheetViewerLabels,
  type SpreadsheetViewerOptions,
  type SpreadsheetViewerProps
} from './SpreadsheetViewer.js'
