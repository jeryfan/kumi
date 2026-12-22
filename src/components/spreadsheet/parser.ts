// Pure runtime-agnostic XLSX (OOXML via @zip.js/zip.js + xml.ts) and RFC 4180 CSV/TSV parser (zero npm xlsx, zero DOMParser).
import { Uint8ArrayReader, ZipReader, type Entry, type FileEntry } from '@zip.js/zip.js'
import {
  findChild,
  findChildren,
  getAttr,
  getTextContent,
  parseXml,
  type XmlElement
} from '../viewer/xml.js'

export type SpreadsheetFormat = 'xlsx' | 'csv' | 'tsv'

export type SpreadsheetParseErrorCode =
  | 'INVALID_ARCHIVE'
  | 'ZIP_SLIP'
  | 'MAX_ENTRIES_EXCEEDED'
  | 'MAX_BYTES_EXCEEDED'
  | 'MAX_RATIO_EXCEEDED'
  | 'ABORTED'

export class SpreadsheetParseError extends Error {
  readonly code: SpreadsheetParseErrorCode

  constructor(code: SpreadsheetParseErrorCode, message: string) {
    super(message)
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
  readonly signal?: AbortSignal
}

export type ParsedCellTuple = readonly [colIndex: number, value: string]

export type ParsedFormulaTuple = readonly [rowIndex: number, colIndex: number, formula: string]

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
const DEFAULT_RATIO_CHECK_MIN_BYTES = 32 * 1024
const MAX_EXCEL_COLUMNS = 16_384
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

  if (format === 'csv' || format === 'tsv') {
    const text =
      typeof input === 'string' ? input : new TextDecoder('utf-8').decode(toUint8Array(input))
    const sheetName = options.sheetName || (format === 'tsv' ? 'TSV' : 'CSV')
    return parseDelimitedSpreadsheet(text, format === 'tsv' ? '\t' : ',', sheetName, format)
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
      if (isZipJsUnsafeFilenameError(err)) {
        throw new SpreadsheetParseError(
          'ZIP_SLIP',
          'Rejected unsafe ZIP entry path (path traversal or invalid filename).'
        )
      }
      throw err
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
    const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml) : []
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

    const sheets: ParsedSheet[] = []
    for (const spec of sheetSpecs) {
      throwIfAborted(signal)
      const sheetXml = await readTextEntry(spec.path)
      if (sheetXml === null) continue
      const parsedSheet = parseWorksheetXml(spec.name, sheetXml, sharedStrings, numberFormatByStyle)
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
  format: 'csv' | 'tsv' = delimiter === '\t' ? 'tsv' : 'csv'
): ParsedWorkbook {
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText
  if (text.length === 0) {
    return {
      format,
      sheets: [{ name: sheetName, rowCount: 0, colCount: 0, columnWidths: [], rows: [] }]
    }
  }

  const parsedRows: ParsedSheetRow[] = []
  let currentCells: ParsedCellTuple[] = []
  let field = ''
  let colIdx = 0
  let rowIdx = 0
  let maxCol = 0
  let inQuotes = false
  let fieldStarted = false

  const flushField = () => {
    if (field.length > 0 && colIdx < MAX_EXCEL_COLUMNS) {
      currentCells.push([colIdx, field])
    }
    colIdx += 1
    if (colIdx > maxCol) {
      maxCol = Math.min(colIdx, MAX_EXCEL_COLUMNS)
    }
    field = ''
    fieldStarted = false
  }

  const flushRow = () => {
    if (currentCells.length > 0) {
      parsedRows.push({ rowIndex: rowIdx, cells: currentCells })
    }
    currentCells = []
    colIdx = 0
    rowIdx += 1
  }

  for (let i = 0; i < text.length; i += 1) {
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
        rows: parsedRows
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
  let col = 0
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64)
  }
  const row = Number.parseInt(match[2], 10) - 1
  if (!Number.isFinite(row) || row < 0 || col <= 0) {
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

function parseSharedStrings(xml: string): readonly string[] {
  const doc = parseXml(xml)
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
  numberFormatByStyle: readonly (string | null)[] | null = null
): ParsedSheet {
  const doc = parseXml(xml)
  const sheetData = findChild(doc, 'sheetData')
  if (!sheetData) {
    return { name: sheetName, rowCount: 0, colCount: 0, columnWidths: [], rows: [] }
  }

  const rowMap = new Map<number, Map<number, string>>()
  const formulas: ParsedFormulaTuple[] = []
  let lastRowIndex = -1
  let maxRowIndex = -1
  let maxColIndex = -1

  for (const rowEl of findChildren(sheetData, 'row')) {
    const rAttr = getAttr(rowEl, 'r')
    const parsedRowNum = rAttr ? Number.parseInt(rAttr, 10) - 1 : lastRowIndex + 1
    const rowIndex =
      Number.isFinite(parsedRowNum) && parsedRowNum >= 0 ? parsedRowNum : lastRowIndex + 1
    lastRowIndex = rowIndex

    let lastColIndex = -1
    let cellMap = rowMap.get(rowIndex)

    for (const cellEl of findChildren(rowEl, 'c')) {
      const refAttr = getAttr(cellEl, 'r')
      const refCoords = refAttr ? parseCellReference(refAttr) : null
      const colIndex = refCoords ? refCoords.col : lastColIndex + 1
      lastColIndex = colIndex

      if (colIndex < 0 || colIndex >= MAX_EXCEL_COLUMNS) {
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

      const cellValue = extractCellValue(cellEl, sharedStrings, numberFormatByStyle)
      if (cellValue.length === 0) {
        continue
      }

      if (!cellMap) {
        cellMap = new Map<number, string>()
        rowMap.set(rowIndex, cellMap)
      }
      cellMap.set(colIndex, cellValue)
      if (rowIndex > maxRowIndex) {
        maxRowIndex = rowIndex
      }
      if (colIndex > maxColIndex) {
        maxColIndex = colIndex
      }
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

  const rowCount = maxRowIndex >= 0 ? maxRowIndex + 1 : 0
  const colCount = maxColIndex >= 0 ? maxColIndex + 1 : 0
  const columnWidths = computeColumnWidths(rows, colCount)

  return {
    name: sheetName,
    rowCount,
    colCount,
    columnWidths,
    rows,
    formulas: formulas.length > 0 ? formulas : undefined
  }
}

const BUILTIN_NUM_FMTS: Readonly<Record<number, string>> = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%'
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
  } catch {
    // Why: Malformed optional styles.xml must not fail worksheet parsing; gracefully fall back to raw cell values.
    return null
  }
}

function formatStyledNumber(rawValue: string, formatCode: string): string {
  const num = Number(rawValue)
  if (!Number.isFinite(num)) return rawValue
  const primarySection = formatCode.split(';')[0] ?? formatCode
  const suffixMatches = Array.from(primarySection.matchAll(/"([^"]*)"/g))
  const suffix = suffixMatches.map((m) => m[1] ?? '').join('')
  const cleaned = primarySection.replace(/"[^"]*"/g, '').trim()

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

  const formatted = scaled.toLocaleString('en-US', {
    useGrouping,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })
  return `${formatted}${isPercent ? '%' : ''}${suffix}`
}

function extractCellValue(
  cellEl: XmlElement,
  sharedStrings: readonly string[],
  numberFormatByStyle: readonly (string | null)[] | null
): string {
  const cellType = getAttr(cellEl, 't') ?? ''

  if (cellType === 'inlineStr') {
    const isEl = findChild(cellEl, 'is')
    return isEl ? extractRichTextElement(isEl) : ''
  }

  const vEl = findChild(cellEl, 'v')
  const rawValue = vEl ? getTextContent(vEl) : ''

  if (cellType === 's') {
    const idx = Number.parseInt(rawValue, 10)
    return Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length
      ? (sharedStrings[idx] ?? '')
      : ''
  }

  if (cellType === 'b') {
    return rawValue === '1' || rawValue.toLowerCase() === 'true' ? 'TRUE' : 'FALSE'
  }

  if (rawValue.length > 0) {
    if ((cellType === '' || cellType === 'n') && numberFormatByStyle) {
      const styleIdx = Number.parseInt(getAttr(cellEl, 's') ?? '', 10)
      const fmtCode =
        Number.isFinite(styleIdx) && styleIdx >= 0 ? (numberFormatByStyle[styleIdx] ?? null) : null
      if (fmtCode) {
        return formatStyledNumber(rawValue, fmtCode)
      }
    }
    return rawValue
  }

  const fEl = findChild(cellEl, 'f')
  if (fEl) {
    const formula = getTextContent(fEl).trim()
    return formula.length > 0 ? `=${formula}` : ''
  }

  return ''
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

function computeColumnWidths(rows: readonly ParsedSheetRow[], colCount: number): readonly number[] {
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
    widths.push(Math.min(MAX_COLUMN_WIDTH_PX, Math.max(MIN_COLUMN_WIDTH_PX, rawPx)))
  }
  return widths
}

function measureDisplayLineLength(value: string): number {
  if (!value.includes('\n')) {
    return value.length
  }
  let longest = 0
  for (const line of value.split('\n')) {
    if (line.length > longest) {
      longest = line.length
    }
  }
  return longest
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

  await entry.getData(writer, { useWebWorkers: false, signal })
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

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error('Spreadsheet parsing was aborted.')
    error.name = 'AbortError'
    throw error
  }
}
