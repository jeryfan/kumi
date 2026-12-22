// FileViewer plugin factory for spreadsheets (.xlsx, .csv, .tsv).
import { createElement } from 'react'
import { matchesResource, type ViewerPlugin } from '../viewer/index.js'
import { SpreadsheetDocument, type SpreadsheetViewerOptions } from './SpreadsheetViewer.js'

const SPREADSHEET_EXTENSIONS = ['xlsx', 'csv', 'tsv'] as const
const SPREADSHEET_MIMES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
  'text/tab-separated-values',
  'text/tsv'
] as const

export interface SpreadsheetViewerPluginOptions extends SpreadsheetViewerOptions {
  readonly priority?: number
  readonly maxBytes?: number
}

/**
 * Creates a FileViewer plugin that renders XLSX, CSV, and TSV spreadsheets in a 2D virtualized grid.
 */
export function spreadsheetViewerPlugin(
  options: SpreadsheetViewerPluginOptions = {}
): ViewerPlugin {
  return {
    id: 'kumi:spreadsheet',
    priority: options.priority ?? 20,
    maxBytes: options.maxBytes,
    initialStatus: 'loading',
    capabilities: {
      zoom: true,
      find: true,
      fullscreen: true
    },
    canHandle: (resource) =>
      matchesResource(resource, {
        extensions: SPREADSHEET_EXTENSIONS,
        mimeTypes: SPREADSHEET_MIMES
      }),
    render: (ctx) => createElement(SpreadsheetDocument, { context: ctx, options })
  }
}
