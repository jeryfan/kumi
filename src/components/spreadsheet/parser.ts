// Pure runtime-agnostic XLSX (OOXML via @zip.js/zip.js + xml.ts) and RFC 4180 CSV/TSV parser (zero npm xlsx, zero DOMParser).
import { Uint8ArrayReader, ZipReader, type Entry, type FileEntry } from '@zip.js/zip.js'
import {
  findChild,
  findChildren,
  getAttr,
  getTextContent,
  parseXml,
  XmlParseError,
  type XmlElement
} from '../viewer/xml.js'

export type SpreadsheetFormat = 'xlsx' | 'csv' | 'tsv'

export type SpreadsheetParseErrorCode =
  | 'INVALID_ARCHIVE'
  | 'ZIP_SLIP'
  | 'MAX_ENTRIES_EXCEEDED'
  | 'MAX_SHEETS_EXCEEDED'
  | 'MAX_BYTES_EXCEEDED'
  | 'MAX_RATIO_EXCEEDED'
  | 'ABORTED'

export class SpreadsheetParseError extends Error {
  readonly code: SpreadsheetParseErrorCode

  constructor(code: SpreadsheetParseErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'SpreadsheetParseError'
    this.code = code
  }
}

export interface SpreadsheetParseOptions {
  readonly format?: SpreadsheetFormat
  readonly sheetName?: string
  readonly maxUncompressedBytes?: number
  readonly maxCompressionRatio?: number
  readonly maxEntryCount?: number
  readonly maxSheetCount?: number
  readonly signal?: AbortSignal
}

export type ParsedCellTuple = readonly [colIndex: number, value: string]

export type ParsedFormulaTuple = readonly [rowIndex: number, colIndex: number, formula: string]

export type ParsedNumericTuple = readonly [rowIndex: number, colIndex: number, value: number]

export interface ParsedMergeRange {
  readonly startRow: number
  readonly startCol: number
  readonly endRow: number
  readonly endCol: number
}

export interface ParsedSheetRow {
  readonly rowIndex: number
  readonly cells: readonly ParsedCellTuple[]
}

export interface ParsedSheet {
  readonly name: string
  readonly rowCount: number
  readonly colCount: number
  readonly columnWidths: readonly number[]
  readonly rows: readonly ParsedSheetRow[]
  readonly formulas?: readonly ParsedFormulaTuple[]
  readonly merges?: readonly ParsedMergeRange[]
  readonly numericValues?: readonly ParsedNumericTuple[]
}

export interface ParsedWorkbook {
  readonly format: SpreadsheetFormat
  readonly sheets: readonly ParsedSheet[]
}

interface ZipSecurityBudget {
  readonly archiveByteLength: number
  readonly maxUncompressedBytes: number
  readonly maxCompressionRatio: number
  totalBytes: number
}

const DEFAULT_MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
const DEFAULT_MAX_COMPRESSION_RATIO = 100
const DEFAULT_MAX_ENTRY_COUNT = 2_000
const DEFAULT_MAX_SHEET_COUNT = 200
const DEFAULT_RATIO_CHECK_MIN_BYTES = 32 * 1024
const MIN_XML_NODES = 250_000
const MAX_XML_NODES = 4_000_000
const MAX_EXCEL_ROWS = 1_048_576
const MAX_EXCEL_COLS = 16_384
const MAX_MERGES_PER_SHEET = 50_000
const MAX_WIDTH_SAMPLE_ROWS = 250
const MIN_COLUMN_WIDTH_PX = 76
const MAX_COLUMN_WIDTH_PX = 340
const CHAR_WIDTH_PX = 8.2
const CELL_HORIZONTAL_PADDING_PX = 26
const DRIVE_LETTER_RE = /^[a-zA-Z]:/
const CELL_REF_RE = /^([A-Za-z]+)([0-9]+)$/
const WORKSHEET_FALLBACK_RE = /^xl\/worksheets\/sheet(\d+)\.xml$/i

/**
 * Parses XLSX, CSV, or TSV binary/string data into a structured workbook without npm `xlsx` or DOMParser.
 */
export async function parseSpreadsheet(
  input: Uint8Array | ArrayBuffer | string,
  options: SpreadsheetParseOptions = {}
): Promise<ParsedWorkbook> {
  const signal = options.signal
  throwIfAborted(signal)

  const format = options.format ?? (typeof input === 'string' ? 'csv' : 'xlsx')
  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES

  if (format === 'csv' || format === 'tsv') {
    let text: string
    if (typeof input === 'string') {
      assertStringWithinByteLimit(input, maxUncompressedBytes)
      text = input
    } else {
      const bytes = toUint8Array(input)
      if (bytes.byteLength > maxUncompressedBytes) {
        throw new SpreadsheetParseError(
          'MAX_BYTES_EXCEEDED',
          `Spreadsheet input exceeds maximum allowed size (${maxUncompressedBytes} bytes).`
        )
      }
      text = new TextDecoder('utf-8').decode(bytes)
    }
    throwIfAborted(signal)
    const sheetName = options.sheetName || (format === 'tsv' ? 'TSV' : 'CSV')
    return parseDelimitedSpreadsheet(text, format === 'tsv' ? '\t' : ',', sheetName, format, {
      maxUncompressedBytes,
      signal
    })
  }

  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : toUint8Array(input)

  return parseXlsx(bytes, options)
}

/**
 * Parses an XLSX OOXML archive with streaming ZIP bomb enforcement, Zip-Slip rejection, XML DOCTYPE/ENTITY rejection,
 * and prototype-pollution-safe Map / Object.create(null) lookups.
 */
export async function parseXlsx(
  input: Uint8Array | ArrayBuffer,
  options: SpreadsheetParseOptions = {}
): Promise<ParsedWorkbook> {
  const signal = options.signal
  throwIfAborted(signal)

  const bytes = toUint8Array(input)
  if (bytes.byteLength === 0) {
    throw new SpreadsheetParseError('INVALID_ARCHIVE', 'XLSX archive is empty.')
  }

  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES
  const maxCompressionRatio = options.maxCompressionRatio ?? DEFAULT_MAX_COMPRESSION_RATIO
  const maxEntryCount = options.maxEntryCount ?? DEFAULT_MAX_ENTRY_COUNT
  const maxSheetCount = options.maxSheetCount ?? DEFAULT_MAX_SHEET_COUNT
  const maxXmlNodes = Math.max(
    MIN_XML_NODES,
    Math.min(MAX_XML_NODES, Math.ceil(maxUncompressedBytes / 16))
  )

  const budget: ZipSecurityBudget = {
    archiveByteLength: bytes.byteLength,
    maxUncompressedBytes,
    maxCompressionRatio,
    totalBytes: 0
  }

  const reader = new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false })

  try {
    const fileEntries = new Map<string, FileEntry>()
    const lowerFileEntries = new Map<string, FileEntry>()
    let entryCount = 0
    let declaredTotalBytes = 0

    try {
      for await (const entry of reader.getEntriesGenerator({ signal })) {
        throwIfAborted(signal)
        entryCount += 1
        if (entryCount > maxEntryCount) {
          throw new SpreadsheetParseError(
            'MAX_ENTRIES_EXCEEDED',
            `Spreadsheet archive exceeds maximum allowed entry count (${maxEntryCount}).`
          )
        }

        assertSafeZipEntry(entry)
        if (entry.encrypted) {
          throw new SpreadsheetParseError(
            'INVALID_ARCHIVE',
            `Encrypted XLSX entry "${entry.filename}" is not supported.`
          )
        }
        const normalizedPath = validateZipEntryPath(entry.filename)
        if (!entry.directory) {
          checkDeclaredEntryBounds(entry, declaredTotalBytes, budget)
          declaredTotalBytes += entry.uncompressedSize
          fileEntries.set(normalizedPath, entry)
          lowerFileEntries.set(normalizedPath.toLowerCase(), entry)
        }
      }
    } catch (err: unknown) {
      if (err instanceof SpreadsheetParseError || isAbortLikeError(err)) {
        throw err
      }
      if (signal?.aborted) {
        throwIfAborted(signal)
      }
      if (isZipJsUnsafeFilenameError(err)) {
        throw new SpreadsheetParseError(
          'ZIP_SLIP',
          'Rejected unsafe ZIP entry path (path traversal or invalid filename).',
          { cause: err }
        )
      }
      throw new SpreadsheetParseError(
        'INVALID_ARCHIVE',
        `Invalid or corrupted XLSX archive: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      )
    }

    const findEntry = (path: string): FileEntry | undefined =>
      fileEntries.get(path) ?? lowerFileEntries.get(path.toLowerCase())

    const readTextEntry = async (path: string): Promise<string | null> => {
      const entry = findEntry(path)
      if (!entry) {
        return null
      }
      const data = await readEntryBytesMetered(entry, budget, signal)
      return new TextDecoder('utf-8').decode(data)
    }

    const sharedStringsXml = await readTextEntry('xl/sharedStrings.xml')
    const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml, maxXmlNodes) : []
    const stylesXml = await readTextEntry('xl/styles.xml')
    const numberFormatByStyle = stylesXml ? parseStylesNumberFormats(stylesXml) : null

    const workbookXml = await readTextEntry('xl/workbook.xml')
    const relsXml = await readTextEntry('xl/_rels/workbook.xml.rels')
    const relsLookup = relsXml
      ? parseWorkbookRelationships(relsXml)
      : createNullProtoRecord<string>()

    const sheetSpecs: Array<{ readonly name: string; readonly path: string }> = []
    if (workbookXml !== null) {
      const workbookDoc = parseXml(workbookXml)
      const sheetsEl = findChild(workbookDoc, 'sheets')
      if (sheetsEl) {
        for (const sheetEl of findChildren(sheetsEl, 'sheet')) {
          const sheetName = getAttr(sheetEl, 'name') ?? `Sheet${sheetSpecs.length + 1}`
          const rId = getAttr(sheetEl, 'r:id') ?? getAttr(sheetEl, 'id')
          const target = rId && Object.hasOwn(relsLookup, rId) ? relsLookup[rId] : undefined
          if (target) {
            sheetSpecs.push({ name: sheetName, path: target })
          }
        }
      }
    }

    if (sheetSpecs.length === 0) {
      const fallbackPaths = collectFallbackWorksheetPaths(fileEntries)
      for (let i = 0; i < fallbackPaths.length; i += 1) {
        const path = fallbackPaths[i]
        if (path) {
          sheetSpecs.push({ name: `Sheet${i + 1}`, path })
        }
      }
    }

    if (workbookXml === null && sheetSpecs.length === 0) {
      throw new SpreadsheetParseError(
        'INVALID_ARCHIVE',
        'Archive does not contain a valid XLSX workbook.'
      )
    }

    if (sheetSpecs.length > maxSheetCount) {
      throw new SpreadsheetParseError(
        'MAX_SHEETS_EXCEEDED',
        `Spreadsheet workbook exceeds maximum allowed sheet count (${maxSheetCount}).`
      )
    }

    const sheets: ParsedSheet[] = []
    for (const spec of sheetSpecs) {
      throwIfAborted(signal)
      const sheetXml = await readTextEntry(spec.path)
      if (sheetXml === null) continue
      const parsedSheet = parseWorksheetXml(
        spec.name,
        sheetXml,
        sharedStrings,
        numberFormatByStyle,
        maxXmlNodes
      )
      sheets.push(parsedSheet)
    }

    return {
      format: 'xlsx',
      sheets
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
 * Parses RFC 4180 CSV or TSV text (supporting quoted fields, escaped quotes, and embedded newlines) into a single-sheet workbook.
 */
export function parseDelimitedSpreadsheet(
  rawText: string,
  delimiter: ',' | '\t',
  sheetName = 'Sheet1',
  format: 'csv' | 'tsv' = delimiter === '\t' ? 'tsv' : 'csv',
  options: { readonly maxUncompressedBytes?: number; readonly signal?: AbortSignal } = {}
): ParsedWorkbook {
  const signal = options.signal
  throwIfAborted(signal)
  if (options.maxUncompressedBytes !== undefined) {
    assertStringWithinByteLimit(rawText, options.maxUncompressedBytes)
  }

  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText
  if (text.length === 0) {
    return {
      format,
      sheets: [{ name: sheetName, rowCount: 0, colCount: 0, columnWidths: [], rows: [] }]
    }
  }

  const parsedRows: ParsedSheetRow[] = []
  const numericValues: ParsedNumericTuple[] = []
  let currentCells: ParsedCellTuple[] = []
  let field = ''
  let colIdx = 0
  let rowIdx = 0
  let maxCol = 0
  let inQuotes = false
  let fieldStarted = false

  const flushField = () => {
    if (field.length > 0 && rowIdx < MAX_EXCEL_ROWS && colIdx < MAX_EXCEL_COLS) {
      currentCells.push([colIdx, field])
      const parsedNum = parsePlainNumericString(field)
      if (parsedNum !== null) {
        numericValues.push([rowIdx, colIdx, parsedNum])
      }
    }
    colIdx += 1
    if (rowIdx < MAX_EXCEL_ROWS && colIdx > maxCol) {
      maxCol = Math.min(colIdx, MAX_EXCEL_COLS)
    }
    field = ''
    fieldStarted = false
  }

  const flushRow = () => {
    if (rowIdx < MAX_EXCEL_ROWS && currentCells.length > 0) {
      parsedRows.push({ rowIndex: rowIdx, cells: currentCells })
    }
    currentCells = []
    colIdx = 0
    rowIdx += 1
  }

  for (let i = 0; i < text.length; i += 1) {
    if (signal && (i & 4095) === 0) {
      throwIfAborted(signal)
    }
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"' && !fieldStarted) {
      inQuotes = true
      fieldStarted = true
      continue
    }

    if (ch === delimiter) {
      flushField()
      continue
    }

    if (ch === '\r') {
      flushField()
      flushRow()
      if (text[i + 1] === '\n') {
        i += 1
      }
      continue
    }

    if (ch === '\n') {
      flushField()
      flushRow()
      continue
    }

    field += ch
    fieldStarted = true
  }

  throwIfAborted(signal)

  // Flush final row if there is any pending field or cell on the last line without a trailing newline.
  if (field.length > 0 || fieldStarted || currentCells.length > 0) {
    flushField()
    flushRow()
  }

  const rowCount =
    parsedRows.length > 0 ? (parsedRows[parsedRows.length - 1]?.rowIndex ?? 0) + 1 : 0
  const colCount = rowCount > 0 ? maxCol : 0
  const columnWidths = computeColumnWidths(parsedRows, colCount)

  return {
    format,
    sheets: [
      {
        name: sheetName,
        rowCount,
        colCount,
        columnWidths,
        rows: parsedRows,
        numericValues: numericValues.length > 0 ? numericValues : undefined
      }
    ]
  }
}

/**
 * Builds a null-prototype lookup dictionary mapping sheet names to ParsedSheet objects,
 * immune to `__proto__`, `constructor`, and `prototype` key pollution.
 */
export function createSheetLookup(
  sheets: readonly ParsedSheet[]
): Readonly<Record<string, ParsedSheet>> {
  const lookup = createNullProtoRecord<ParsedSheet>()
  for (const sheet of sheets) {
    lookup[sheet.name] = sheet
  }
  return lookup
}

/**
 * Converts a 0-based column index to Excel-style column lettering (0 -> "A", 25 -> "Z", 26 -> "AA").
 */
export function columnIndexToLabel(index: number): string {
  if (!Number.isFinite(index) || index < 0) {
    return ''
  }
  let n = Math.floor(index) + 1
  let label = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    label = String.fromCharCode(65 + rem) + label
    n = Math.floor((n - 1) / 26)
  }
  return label
}

/**
 * Parses an A1-style Excel cell reference (e.g. "AA12") into 0-based `{ row, col }` coordinates.
 */
export function parseCellReference(
  ref: string
): { readonly row: number; readonly col: number } | null {
  const match = CELL_REF_RE.exec(ref.trim())
  if (!match || !match[1] || !match[2]) {
    return null
  }
  const letters = match[1].toUpperCase()
  if (letters.length > 4) {
    return null
  }
  let col = 0
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64)
    if (col > MAX_EXCEL_COLS) {
      return null
    }
  }
  const row = Number.parseInt(match[2], 10) - 1
  if (!Number.isFinite(row) || row < 0 || row >= MAX_EXCEL_ROWS || col <= 0) {
    return null
  }
  return { row, col: col - 1 }
}

/**
 * Validates a ZIP entry path against Zip-Slip traversal, absolute/UNC paths, drive letters, and NUL bytes.
 */
export function validateZipEntryPath(rawPath: string): string {
  if (rawPath.includes('\0')) {
    throw new SpreadsheetParseError(
      'ZIP_SLIP',
      `Rejected ZIP entry containing NUL byte: "${rawPath}"`
    )
  }
  if (rawPath.startsWith('/') || rawPath.startsWith('\\')) {
    throw new SpreadsheetParseError(
      'ZIP_SLIP',
      `Rejected absolute or UNC ZIP entry path: "${rawPath}"`
    )
  }
  if (DRIVE_LETTER_RE.test(rawPath)) {
    throw new SpreadsheetParseError(
      'ZIP_SLIP',
      `Rejected drive-qualified ZIP entry path: "${rawPath}"`
    )
  }

  const normalized = rawPath.replaceAll('\\', '/')
  const cleaned: string[] = []
  for (const part of normalized.split('/')) {
    if (part === '..') {
      throw new SpreadsheetParseError(
        'ZIP_SLIP',
        `Rejected path traversal segment ".." in ZIP entry: "${rawPath}"`
      )
    }
    if (part.length === 0 || part === '.') {
      continue
    }
    cleaned.push(part)
  }
  return cleaned.join('/')
}

function assertSafeZipEntry(entry: Entry): void {
  const rawFilename = entry.rawFilename
  if (rawFilename) {
    for (let i = 0; i < rawFilename.byteLength; i += 1) {
      if (rawFilename[i] === 0) {
        throw new SpreadsheetParseError(
          'ZIP_SLIP',
          'Rejected ZIP entry containing a NUL byte in its raw filename.'
        )
      }
    }
  }
  if (entry.symlink) {
    throw new SpreadsheetParseError(
      'ZIP_SLIP',
      `Rejected symlink ZIP entry "${entry.filename}" inside XLSX archive.`
    )
  }
}

function parseSharedStrings(xml: string, maxNodes?: number): readonly string[] {
  const doc = parseXml(xml, maxNodes !== undefined ? { maxNodes } : undefined)
  const strings: string[] = []
  for (const si of findChildren(doc, 'si')) {
    strings.push(extractRichTextElement(si))
  }
  return strings
}

function parseWorkbookRelationships(relsXml: string): Record<string, string> {
  const doc = parseXml(relsXml)
  const lookup = createNullProtoRecord<string>()
  for (const rel of findChildren(doc, 'Relationship')) {
    const id = getAttr(rel, 'Id')
    const target = getAttr(rel, 'Target')
    const targetMode = (getAttr(rel, 'TargetMode') ?? '').toLowerCase()
    if (!id || !target || targetMode === 'external') {
      continue
    }
    const resolved = resolveArchiveRelativePath('xl/', target)
    if (resolved) {
      lookup[id] = resolved
    }
  }
  return lookup
}

function parseWorksheetXml(
  sheetName: string,
  xml: string,
  sharedStrings: readonly string[],
  numberFormatByStyle: readonly (string | null)[] | null = null,
  maxNodes?: number
): ParsedSheet {
  const doc = parseXml(xml, maxNodes !== undefined ? { maxNodes } : undefined)
  const sheetData = findChild(doc, 'sheetData')
  if (!sheetData) {
    return { name: sheetName, rowCount: 0, colCount: 0, columnWidths: [], rows: [] }
  }

  const explicitWidths = parseWorksheetColumnWidths(doc)
  const merges = parseWorksheetMerges(doc)
  const rowMap = new Map<number, Map<number, string>>()
  const formulas: ParsedFormulaTuple[] = []
  const numericValues: ParsedNumericTuple[] = []
  let lastRowIndex = -1
  let maxRowIndex = -1
  let maxColIndex = -1

  for (const rowEl of findChildren(sheetData, 'row')) {
    const rAttr = getAttr(rowEl, 'r')
    const parsedRowNum = rAttr ? Number.parseInt(rAttr, 10) - 1 : lastRowIndex + 1
    const rowIndex =
      Number.isFinite(parsedRowNum) && parsedRowNum >= 0 ? parsedRowNum : lastRowIndex + 1
    if (rowIndex < 0 || rowIndex >= MAX_EXCEL_ROWS) {
      continue
    }
    lastRowIndex = rowIndex

    let lastColIndex = -1
    let cellMap = rowMap.get(rowIndex)

    for (const cellEl of findChildren(rowEl, 'c')) {
      const refAttr = getAttr(cellEl, 'r')
      const refCoords = refAttr ? parseCellReference(refAttr) : null
      if (refAttr && !refCoords) {
        continue
      }
      const colIndex = refCoords ? refCoords.col : lastColIndex + 1
      lastColIndex = colIndex

      if (colIndex < 0 || colIndex >= MAX_EXCEL_COLS) {
        continue
      }

      const fEl = findChild(cellEl, 'f')
      const rawFormula = fEl ? getTextContent(fEl).trim() : ''
      if (rawFormula.length > 0) {
        formulas.push([
          rowIndex,
          colIndex,
          rawFormula.startsWith('=') ? rawFormula : `=${rawFormula}`
        ])
      }

      const extracted = extractCellValue(cellEl, sharedStrings, numberFormatByStyle)
      if (extracted.display.length === 0) {
        continue
      }

      if (extracted.numericValue !== null) {
        numericValues.push([rowIndex, colIndex, extracted.numericValue])
      }

      if (!cellMap) {
        cellMap = new Map<number, string>()
        rowMap.set(rowIndex, cellMap)
      }
      cellMap.set(colIndex, extracted.display)
      if (rowIndex > maxRowIndex) {
        maxRowIndex = rowIndex
      }
      if (colIndex > maxColIndex) {
        maxColIndex = colIndex
      }
    }
  }

  for (const merge of merges) {
    if (merge.endRow > maxRowIndex) {
      maxRowIndex = merge.endRow
    }
    if (merge.endCol > maxColIndex) {
      maxColIndex = merge.endCol
    }
  }

  const sortedRowIndices = Array.from(rowMap.keys()).toSorted((a, b) => a - b)
  const rows: ParsedSheetRow[] = []
  for (const rowIndex of sortedRowIndices) {
    const cellsMap = rowMap.get(rowIndex)
    if (!cellsMap || cellsMap.size === 0) continue
    const cells: ParsedCellTuple[] = Array.from(cellsMap.entries()).toSorted((a, b) => a[0] - b[0])
    rows.push({ rowIndex, cells })
  }

  const rowCount = maxRowIndex >= 0 ? Math.min(MAX_EXCEL_ROWS, maxRowIndex + 1) : 0
  const colCount = maxColIndex >= 0 ? Math.min(MAX_EXCEL_COLS, maxColIndex + 1) : 0
  const columnWidths = computeColumnWidths(rows, colCount, explicitWidths)

  return {
    name: sheetName,
    rowCount,
    colCount,
    columnWidths,
    rows,
    formulas: formulas.length > 0 ? formulas : undefined,
    merges: merges.length > 0 ? merges : undefined,
    numericValues: numericValues.length > 0 ? numericValues : undefined
  }
}

function parseWorksheetColumnWidths(doc: XmlElement): ReadonlyMap<number, number> {
  const widths = new Map<number, number>()
  const colsEl = findChild(doc, 'cols')
  if (!colsEl) return widths

  for (const colEl of findChildren(colsEl, 'col')) {
    const min = Number.parseInt(getAttr(colEl, 'min') ?? '', 10)
    const max = Number.parseInt(getAttr(colEl, 'max') ?? '', 10)
    const rawWidth = Number.parseFloat(getAttr(colEl, 'width') ?? '')
    if (
      !Number.isFinite(min) ||
      !Number.isFinite(max) ||
      !Number.isFinite(rawWidth) ||
      rawWidth <= 0
    ) {
      continue
    }
    const startCol = Math.max(0, min - 1)
    const endCol = Math.min(MAX_EXCEL_COLS - 1, Math.min(max - 1, startCol + 256))
    const px = Math.min(
      MAX_COLUMN_WIDTH_PX,
      Math.max(MIN_COLUMN_WIDTH_PX, Math.round(rawWidth * 7.5 + 14))
    )
    for (let col = startCol; col <= endCol; col += 1) {
      widths.set(col, px)
    }
  }
  return widths
}

function parseWorksheetMerges(doc: XmlElement): readonly ParsedMergeRange[] {
  const mergeCellsEl = findChild(doc, 'mergeCells')
  if (!mergeCellsEl) return []

  const merges: ParsedMergeRange[] = []
  for (const mergeEl of findChildren(mergeCellsEl, 'mergeCell')) {
    if (merges.length >= MAX_MERGES_PER_SHEET) {
      break
    }
    const ref = getAttr(mergeEl, 'ref')
    if (!ref) continue
    const parts = ref.split(':')
    if (parts.length !== 2) continue
    const [startRaw, endRaw] = parts
    if (!startRaw || !endRaw) continue
    const start = parseCellReference(startRaw)
    const end = parseCellReference(endRaw)
    if (!start || !end) continue
    const startRow = Math.min(start.row, end.row)
    const endRow = Math.max(start.row, end.row)
    const startCol = Math.min(start.col, end.col)
    const endCol = Math.max(start.col, end.col)
    if (startRow === endRow && startCol === endCol) continue
    if (startRow < 0 || startCol < 0 || endRow >= MAX_EXCEL_ROWS || endCol >= MAX_EXCEL_COLS) {
      continue
    }
    merges.push({ startRow, startCol, endRow, endCol })
  }
  return merges
}

const BUILTIN_NUM_FMTS: Readonly<Record<number, string>> = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  14: 'yyyy-mm-dd',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'yyyy-mm-dd h:mm',
  37: '#,##0;(#,##0)',
  38: '#,##0;(#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;(#,##0.00)',
  44: '"$"#,##0.00'
}

const CURRENCY_CHAR_RE = /[$€£¥]/g
const PLAIN_NUMERIC_RE = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/

function parsePlainNumericString(value: string): number | null {
  const trimmed = value.trim()
  if (trimmed.length === 0 || !PLAIN_NUMERIC_RE.test(trimmed)) {
    return null
  }
  const num = Number(trimmed.replaceAll(',', ''))
  return Number.isFinite(num) ? num : null
}

function parseStylesNumberFormats(stylesXml: string): readonly (string | null)[] | null {
  try {
    const doc = parseXml(stylesXml)
    const customFormats = new Map<number, string>()
    const numFmts = findChild(doc, 'numFmts')
    if (numFmts) {
      for (const fmt of findChildren(numFmts, 'numFmt')) {
        const id = Number.parseInt(getAttr(fmt, 'numFmtId') ?? '', 10)
        const code = getAttr(fmt, 'formatCode')
        if (Number.isFinite(id) && code) {
          customFormats.set(id, code)
        }
      }
    }
    const cellXfs = findChild(doc, 'cellXfs')
    if (!cellXfs) return null
    const result: Array<string | null> = []
    for (const xf of findChildren(cellXfs, 'xf')) {
      const fmtId = Number.parseInt(getAttr(xf, 'numFmtId') ?? '', 10)
      if (!Number.isFinite(fmtId) || fmtId === 0) {
        result.push(null)
        continue
      }
      result.push(customFormats.get(fmtId) ?? BUILTIN_NUM_FMTS[fmtId] ?? null)
    }
    return result
  } catch (err: unknown) {
    if (
      err instanceof XmlParseError &&
      (err.code === 'FORBIDDEN_DOCTYPE' || err.code === 'FORBIDDEN_ENTITY')
    ) {
      throw err
    }
    // Why: Malformed optional styles.xml must not fail worksheet parsing; gracefully fall back to raw cell values while rejecting XXE/DOCTYPE payloads.
    return null
  }
}

function splitPrimaryFormatSection(formatCode: string): string {
  let inQuotes = false
  for (let i = 0; i < formatCode.length; i += 1) {
    const ch = formatCode[i]
    if (ch === '\\') {
      i += 1
      continue
    }
    if (ch === '"') {
      inQuotes = !inQuotes
      continue
    }
    if (ch === ';' && !inQuotes) {
      return formatCode.slice(0, i)
    }
  }
  return formatCode
}

function stripQuotedAndBrackets(section: string): string {
  return section
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '')
}

function isDateFormatCode(formatCode: string): boolean {
  const cleaned = stripQuotedAndBrackets(splitPrimaryFormatSection(formatCode))
  if (/[0#?]/.test(cleaned)) {
    return false
  }
  return /[ydhs]/i.test(cleaned)
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function formatExcelDateSerial(serial: number, formatCode: string): string {
  const cleaned = stripQuotedAndBrackets(splitPrimaryFormatSection(formatCode)).toLowerCase()
  const hasDate = /[yd]/.test(cleaned)
  const hasTime = /[hs]/.test(cleaned)

  const wholeDays = Math.floor(serial)
  const fracDay = Math.max(0, serial - wholeDays)
  const totalSeconds = Math.round(fracDay * 86_400)
  const carryDays = totalSeconds >= 86_400 ? 1 : 0
  const secOfDay = totalSeconds % 86_400

  const hours = Math.floor(secOfDay / 3600)
  const minutes = Math.floor((secOfDay % 3600) / 60)
  const seconds = secOfDay % 60

  const timeText = cleaned.includes('s')
    ? `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
    : `${pad2(hours)}:${pad2(minutes)}`

  if (!hasDate && hasTime) {
    return timeText
  }

  // Excel 1900 date system includes the historical Lotus 1-2-3 leap day (Feb 29, 1900 = serial 60).
  const adjustedDays = wholeDays + carryDays
  const epochMs = adjustedDays >= 61 ? Date.UTC(1899, 11, 30) : Date.UTC(1899, 11, 31)
  const date = new Date(epochMs + adjustedDays * 86_400_000)
  const dateText = `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
  return hasTime ? `${dateText} ${timeText}` : dateText
}

function extractAffixLiteral(segment: string): string {
  let out = ''
  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i]
    if (ch === '"') {
      const end = segment.indexOf('"', i + 1)
      if (end >= 0) {
        out += segment.slice(i + 1, end)
        i = end
      }
      continue
    }
    if (ch === '[') {
      const end = segment.indexOf(']', i + 1)
      if (end >= 0) {
        const inner = segment.slice(i + 1, end)
        if (inner.startsWith('$')) {
          const dash = inner.indexOf('-')
          out += dash >= 0 ? inner.slice(1, dash) : inner.slice(1)
        }
        i = end
      }
      continue
    }
    if (ch === '_' || ch === '*') {
      i += 1
      continue
    }
    if (ch === '\\' && i + 1 < segment.length) {
      out += segment[i + 1] ?? ''
      i += 1
      continue
    }
    if (ch && CURRENCY_CHAR_RE.test(ch)) {
      CURRENCY_CHAR_RE.lastIndex = 0
      out += ch
    }
  }
  return out
}

function formatStyledNumber(rawValue: string, formatCode: string): string {
  const num = Number(rawValue)
  if (!Number.isFinite(num)) return rawValue
  if (isDateFormatCode(formatCode)) {
    return formatExcelDateSerial(num, formatCode)
  }

  const primarySection = splitPrimaryFormatSection(formatCode)

  // Locate the span of numeric placeholders outside quoted strings and bracket modifiers.
  let firstPlaceholder = -1
  let lastPlaceholder = -1
  let inQuotes = false
  let inBrackets = false
  for (let i = 0; i < primarySection.length; i += 1) {
    const ch = primarySection[i]
    if (ch === '\\') {
      i += 1
      continue
    }
    if (ch === '"') {
      inQuotes = !inQuotes
      continue
    }
    if (!inQuotes && ch === '[') {
      inBrackets = true
      continue
    }
    if (!inQuotes && ch === ']') {
      inBrackets = false
      continue
    }
    if (!inQuotes && !inBrackets && (ch === '0' || ch === '#' || ch === '?')) {
      if (firstPlaceholder === -1) firstPlaceholder = i
      lastPlaceholder = i
    }
  }

  const prefix =
    firstPlaceholder > 0 ? extractAffixLiteral(primarySection.slice(0, firstPlaceholder)) : ''
  const suffix =
    lastPlaceholder >= 0 ? extractAffixLiteral(primarySection.slice(lastPlaceholder + 1)) : ''
  const cleaned = stripQuotedAndBrackets(primarySection).trim()

  const isPercent = cleaned.includes('%')
  const scaled = isPercent ? num * 100 : num
  const useGrouping = cleaned.includes(',')
  const dotIdx = cleaned.indexOf('.')
  let decimals = 0
  if (dotIdx >= 0) {
    const afterDot = cleaned.slice(dotIdx + 1)
    for (let i = 0; i < afterDot.length; i += 1) {
      const ch = afterDot[i]
      if (ch === '0' || ch === '#') {
        decimals += 1
      } else {
        break
      }
    }
  }

  const clampedDecimals = Math.min(20, Math.max(0, decimals))
  const sign = scaled < 0 ? '-' : ''
  const formatted = Math.abs(scaled).toLocaleString('en-US', {
    useGrouping,
    minimumFractionDigits: clampedDecimals,
    maximumFractionDigits: clampedDecimals
  })
  return `${sign}${prefix}${formatted}${isPercent ? '%' : ''}${suffix}`
}

interface ExtractedCellValue {
  readonly display: string
  readonly numericValue: number | null
}

function extractCellValue(
  cellEl: XmlElement,
  sharedStrings: readonly string[],
  numberFormatByStyle: readonly (string | null)[] | null
): ExtractedCellValue {
  const cellType = getAttr(cellEl, 't') ?? ''

  if (cellType === 'inlineStr') {
    const isEl = findChild(cellEl, 'is')
    return { display: isEl ? extractRichTextElement(isEl) : '', numericValue: null }
  }

  const vEl = findChild(cellEl, 'v')
  const rawValue = vEl ? getTextContent(vEl) : ''

  if (cellType === 's') {
    const idx = Number.parseInt(rawValue, 10)
    const text =
      Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length
        ? (sharedStrings[idx] ?? '')
        : ''
    return { display: text, numericValue: null }
  }

  if (cellType === 'b') {
    return {
      display: rawValue === '1' || rawValue.toLowerCase() === 'true' ? 'TRUE' : 'FALSE',
      numericValue: null
    }
  }

  if (rawValue.length > 0) {
    if (cellType === '' || cellType === 'n') {
      const parsedNum = Number(rawValue)
      const numericCandidate = Number.isFinite(parsedNum) ? parsedNum : null
      if (numberFormatByStyle) {
        const styleIdx = Number.parseInt(getAttr(cellEl, 's') ?? '', 10)
        const fmtCode =
          Number.isFinite(styleIdx) && styleIdx >= 0
            ? (numberFormatByStyle[styleIdx] ?? null)
            : null
        if (fmtCode) {
          const isDate = isDateFormatCode(fmtCode)
          return {
            display: formatStyledNumber(rawValue, fmtCode),
            numericValue: isDate ? null : numericCandidate
          }
        }
      }
      return { display: rawValue, numericValue: numericCandidate }
    }
    return { display: rawValue, numericValue: null }
  }

  const fEl = findChild(cellEl, 'f')
  if (fEl) {
    const formula = getTextContent(fEl).trim()
    return { display: formula.length > 0 ? `=${formula}` : '', numericValue: null }
  }

  return { display: '', numericValue: null }
}

function extractRichTextElement(container: XmlElement): string {
  const parts: string[] = []
  for (const child of findChildren(container)) {
    if (child.localName === 't') {
      parts.push(getTextContent(child))
    } else if (child.localName === 'r') {
      const tEl = findChild(child, 't')
      if (tEl) {
        parts.push(getTextContent(tEl))
      }
    }
  }
  return parts.join('')
}

function computeColumnWidths(
  rows: readonly ParsedSheetRow[],
  colCount: number,
  explicitWidths?: ReadonlyMap<number, number>
): readonly number[] {
  if (colCount <= 0) {
    return []
  }

  const maxChars = Array.from({ length: colCount }, () => 3)
  const sampleLimit = Math.min(rows.length, MAX_WIDTH_SAMPLE_ROWS)

  for (let i = 0; i < sampleLimit; i += 1) {
    const row = rows[i]
    if (!row) continue
    for (const [colIdx, value] of row.cells) {
      if (colIdx < 0 || colIdx >= colCount) continue
      const lineLen = measureDisplayLineLength(value)
      if (lineLen > (maxChars[colIdx] ?? 0)) {
        maxChars[colIdx] = Math.min(lineLen, 44)
      }
    }
  }

  const widths: number[] = []
  for (let col = 0; col < colCount; col += 1) {
    const headerLen = columnIndexToLabel(col).length
    const chars = Math.max(headerLen, maxChars[col] ?? 3)
    const rawPx = Math.ceil(chars * CHAR_WIDTH_PX + CELL_HORIZONTAL_PADDING_PX)
    const sampledPx = Math.min(MAX_COLUMN_WIDTH_PX, Math.max(MIN_COLUMN_WIDTH_PX, rawPx))
    const explicitPx = explicitWidths?.get(col)
    widths.push(explicitPx !== undefined ? Math.max(explicitPx, sampledPx) : sampledPx)
  }
  return widths
}

function measureDisplayLineLength(value: string): number {
  let longest = 0
  let current = 0
  for (let i = 0; i < value.length; i += 1) {
    const code = value.codePointAt(i)
    if (code === undefined) break
    if (code > 0xffff) {
      i += 1
    }
    if (code === 0x0a) {
      if (current > longest) {
        longest = current
      }
      current = 0
      continue
    }
    if (code === 0x0d) {
      continue
    }
    current += isWideDisplayCodePoint(code) ? 2 : 1
  }
  return current > longest ? current : longest
}

function isWideDisplayCodePoint(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3040 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1faff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  )
}

function resolveArchiveRelativePath(baseDir: string, target: string): string | null {
  if (
    target.includes('\0') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target) ||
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
        throw new SpreadsheetParseError(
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

function collectFallbackWorksheetPaths(entries: ReadonlyMap<string, FileEntry>): string[] {
  const matched: Array<{ readonly path: string; readonly num: number }> = []
  for (const path of entries.keys()) {
    const m = WORKSHEET_FALLBACK_RE.exec(path)
    if (m && m[1]) {
      matched.push({ path, num: Number.parseInt(m[1], 10) })
    }
  }
  return matched.toSorted((a, b) => a.num - b.num).map((item) => item.path)
}

function checkDeclaredEntryBounds(
  entry: FileEntry,
  declaredTotalSoFar: number,
  budget: ZipSecurityBudget
): void {
  if (declaredTotalSoFar + entry.uncompressedSize > budget.maxUncompressedBytes) {
    throw new SpreadsheetParseError(
      'MAX_BYTES_EXCEEDED',
      `Spreadsheet archive exceeds maximum allowed uncompressed size (${budget.maxUncompressedBytes} bytes).`
    )
  }
  if (entry.uncompressedSize >= DEFAULT_RATIO_CHECK_MIN_BYTES) {
    const effectiveCompressed = getEffectiveCompressedSize(entry, budget.archiveByteLength)
    if (entry.uncompressedSize / effectiveCompressed > budget.maxCompressionRatio) {
      throw new SpreadsheetParseError(
        'MAX_RATIO_EXCEEDED',
        `Spreadsheet archive entry "${entry.filename}" exceeds compression ratio limit (${budget.maxCompressionRatio}x).`
      )
    }
  }
}

async function readEntryBytesMetered(
  entry: FileEntry,
  budget: ZipSecurityBudget,
  signal?: AbortSignal
): Promise<Uint8Array<ArrayBuffer>> {
  throwIfAborted(signal)

  const chunks: Uint8Array[] = []
  let entryBytes = 0
  const effectiveCompressed = getEffectiveCompressedSize(entry, budget.archiveByteLength)

  const writer = new WritableStream<Uint8Array>({
    write(chunk) {
      throwIfAborted(signal)
      if (chunk.byteLength === 0) {
        return
      }
      entryBytes += chunk.byteLength
      budget.totalBytes += chunk.byteLength

      if (budget.totalBytes > budget.maxUncompressedBytes) {
        throw new SpreadsheetParseError(
          'MAX_BYTES_EXCEEDED',
          `Decompressed spreadsheet size exceeds limit (${budget.maxUncompressedBytes} bytes).`
        )
      }

      if (
        entryBytes >= DEFAULT_RATIO_CHECK_MIN_BYTES &&
        entryBytes / effectiveCompressed > budget.maxCompressionRatio
      ) {
        throw new SpreadsheetParseError(
          'MAX_RATIO_EXCEEDED',
          `Spreadsheet entry "${entry.filename}" exceeds compression ratio limit (${budget.maxCompressionRatio}x).`
        )
      }

      const copy = new Uint8Array(chunk.byteLength)
      copy.set(chunk)
      chunks.push(copy)
    }
  })

  try {
    await entry.getData(writer, { useWebWorkers: false, signal })
  } catch (err: unknown) {
    if (err instanceof SpreadsheetParseError || isAbortLikeError(err)) {
      throw err
    }
    if (signal?.aborted) {
      throwIfAborted(signal)
    }
    throw new SpreadsheetParseError(
      'INVALID_ARCHIVE',
      `Failed to decompress XLSX entry "${entry.filename}": ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    )
  }
  throwIfAborted(signal)
  return concatChunks(chunks, entryBytes)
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

function createNullProtoRecord<T>(): Record<string, T> {
  // Why: Null-prototype dictionary prevents __proto__/constructor/prototype sheet or relationship names from polluting Object.prototype.
  return Object.create(null) as Record<string, T>
}

function toUint8Array(input: Uint8Array | ArrayBuffer): Uint8Array {
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
  }
  return new Uint8Array(input)
}

function isZipJsUnsafeFilenameError(err: unknown): boolean {
  return err instanceof Error && /unsafe filename/i.test(err.message)
}

function assertStringWithinByteLimit(text: string, maxBytes: number): void {
  if (text.length > maxBytes) {
    throw new SpreadsheetParseError(
      'MAX_BYTES_EXCEEDED',
      `Spreadsheet input exceeds maximum allowed size (${maxBytes} bytes).`
    )
  }
  let utf8Bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code < 0x80) {
      utf8Bytes += 1
    } else if (code < 0x800) {
      utf8Bytes += 2
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      utf8Bytes += 4
      i += 1
    } else {
      utf8Bytes += 3
    }
    if (utf8Bytes > maxBytes) {
      throw new SpreadsheetParseError(
        'MAX_BYTES_EXCEEDED',
        `Spreadsheet input exceeds maximum allowed size (${maxBytes} bytes).`
      )
    }
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error('Spreadsheet parsing was aborted.')
    error.name = 'AbortError'
    throw error
  }
}

function isAbortLikeError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true
  }
  return error instanceof Error && error.name === 'AbortError'
}
