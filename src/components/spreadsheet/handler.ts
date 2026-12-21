// Runtime-agnostic Web Worker message handler for @jeryfan/kumi/spreadsheet (zero DOM/Worker globals; unit-testable directly).
import {
  parseSpreadsheet,
  type ParsedWorkbook,
  type SpreadsheetFormat,
  type SpreadsheetParseOptions
} from './parser.js'

export interface SpreadsheetWorkerParseOptions {
  readonly sheetName?: string
  readonly maxUncompressedBytes?: number
  readonly maxCompressionRatio?: number
  readonly maxEntryCount?: number
}

export interface SpreadsheetWorkerRequest {
  readonly id: number
  readonly type: 'parse'
  readonly format: SpreadsheetFormat
  readonly buffer: ArrayBuffer
  readonly options?: SpreadsheetWorkerParseOptions
}

export type SpreadsheetWorkerResponse =
  | {
      readonly id: number
      readonly type: 'result'
      readonly workbook: ParsedWorkbook
    }
  | {
      readonly id: number
      readonly type: 'error'
      readonly message: string
    }

export type SpreadsheetWorkerPostMessage = (message: SpreadsheetWorkerResponse) => void

/**
 * Creates a runtime-agnostic message handler processing XLSX/CSV/TSV parse requests and posting structured workbooks or errors.
 */
export function createSpreadsheetWorkerHandler(
  postMessage: SpreadsheetWorkerPostMessage
): (request: SpreadsheetWorkerRequest) => Promise<void> {
  return async (request: SpreadsheetWorkerRequest) => {
    if (!request || typeof request !== 'object' || typeof request.id !== 'number') {
      postMessage({
        id: -1,
        type: 'error',
        message: 'Invalid spreadsheet worker request payload.'
      })
      return
    }

    if (request.type !== 'parse' || !isArrayBuffer(request.buffer)) {
      postMessage({
        id: request.id,
        type: 'error',
        message: 'Unsupported spreadsheet worker message or missing ArrayBuffer payload.'
      })
      return
    }

    const parseOptions: SpreadsheetParseOptions = {
      format: request.format,
      sheetName: request.options?.sheetName,
      maxUncompressedBytes: request.options?.maxUncompressedBytes,
      maxCompressionRatio: request.options?.maxCompressionRatio,
      maxEntryCount: request.options?.maxEntryCount
    }

    try {
      const workbook = await parseSpreadsheet(request.buffer, parseOptions)
      postMessage({ id: request.id, type: 'result', workbook })
    } catch (err: unknown) {
      // Why: Worker protocol converts parser exceptions into structured error responses instead of uncaught worker crashes.
      const message = err instanceof Error ? err.message : String(err)
      postMessage({ id: request.id, type: 'error', message })
    }
  }
}

function isArrayBuffer(value: unknown): value is ArrayBuffer {
  return (
    value instanceof ArrayBuffer || Object.prototype.toString.call(value) === '[object ArrayBuffer]'
  )
}
