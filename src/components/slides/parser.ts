// Pure runtime-agnostic PPTX OOXML parser using @zip.js/zip.js and pure TS streaming XML (zero DOMParser, zero React).
import { Uint8ArrayReader, ZipReader, type Entry, type FileEntry } from '@zip.js/zip.js'
import {
  findChild,
  findChildren,
  findDescendants,
  getAttr,
  getTextContent,
  parseXml,
  type XmlElement
} from '../viewer/xml.js'

export type SlidesParseErrorCode =
  | 'INVALID_ARCHIVE'
  | 'ZIP_SLIP'
  | 'MAX_ENTRIES_EXCEEDED'
  | 'MAX_SLIDES_EXCEEDED'
  | 'MAX_BYTES_EXCEEDED'
  | 'MAX_RATIO_EXCEEDED'
  | 'ABORTED'

export class SlidesParseError extends Error {
  readonly code: SlidesParseErrorCode

  constructor(code: SlidesParseErrorCode, message: string) {
    super(message)
    this.name = 'SlidesParseError'
    this.code = code
  }
}

export interface SlidesParseOptions {
  readonly maxUncompressedBytes?: number
  readonly maxCompressionRatio?: number
  readonly maxEntryCount?: number
  readonly maxSlideCount?: number
  readonly signal?: AbortSignal
}

export interface SlideBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface SlideDecoration {
  readonly id: string
  readonly bounds: SlideBounds
  readonly fill?: string
  readonly stroke?: string
  readonly radiusPx?: number
}

export interface SlideTextRun {
  readonly text: string
  readonly bold?: boolean
  readonly italic?: boolean
  readonly underline?: boolean
  readonly color?: string
  readonly fontSizePx?: number
}

export interface SlideParagraph {
  readonly runs: readonly SlideTextRun[]
  readonly text: string
  readonly level?: number
  readonly bullet?: boolean
  readonly align?: 'left' | 'center' | 'right'
}

export interface SlideTextBox {
  readonly id: string
  readonly kind: 'title' | 'subtitle' | 'body'
  readonly paragraphs: readonly SlideParagraph[]
  readonly bounds?: SlideBounds
  readonly fill?: string
  readonly stroke?: string
  readonly radiusPx?: number
}

export interface SlideTableCell {
  readonly text: string
}

export interface SlideTable {
  readonly id: string
  readonly rows: readonly (readonly SlideTableCell[])[]
  readonly bounds?: SlideBounds
}

export interface SlideImage {
  readonly id: string
  readonly name: string
  readonly mimeType: string
  readonly bytes: Uint8Array
  readonly alt?: string
  readonly bounds?: SlideBounds
}

export interface ParsedSlide {
  readonly index: number
  readonly title: string
  readonly backgroundColor?: string
  readonly decorations?: readonly SlideDecoration[]
  readonly textBoxes: readonly SlideTextBox[]
  readonly tables: readonly SlideTable[]
  readonly images: readonly SlideImage[]
  readonly notes: string
  readonly unsupportedElements: readonly string[]
  readonly plainText: string
}

export interface ParsedPresentation {
  readonly slideWidthPx: number
  readonly slideHeightPx: number
  readonly aspectRatio: number
  readonly slides: readonly ParsedSlide[]
}

interface ZipSecurityBudget {
  readonly archiveByteLength: number
  readonly maxUncompressedBytes: number
  readonly maxCompressionRatio: number
  totalBytes: number
}

interface OoxmlRelationship {
  readonly id: string
  readonly type: string
  readonly target: string
}

const DEFAULT_MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
const DEFAULT_MAX_COMPRESSION_RATIO = 100
const DEFAULT_MAX_ENTRY_COUNT = 2_000
const DEFAULT_MAX_SLIDE_COUNT = 500
const DEFAULT_RATIO_CHECK_MIN_BYTES = 32 * 1024
const DEFAULT_SLIDE_WIDTH_PX = 960
const DEFAULT_SLIDE_HEIGHT_PX = 540
const EMU_PER_PIXEL = 9525
const DRIVE_LETTER_RE = /^[a-zA-Z]:/
const SLIDE_FILE_RE = /^ppt\/slides\/slide(\d+)\.xml$/i

/**
 * Parses a PPTX binary archive into a structured preview model (text boxes, tables, embedded images, and speaker notes).
 * Enforces streaming ZIP decompression byte/ratio/entry limits, Zip-Slip rejection, and DOCTYPE/ENTITY XML rejection.
 */
export async function parsePptx(
  input: Uint8Array | ArrayBuffer,
  options: SlidesParseOptions = {}
): Promise<ParsedPresentation> {
  const signal = options.signal
  throwIfAborted(signal)

  const bytes = toUint8Array(input)
  if (bytes.byteLength === 0) {
    throw new SlidesParseError('INVALID_ARCHIVE', 'PPTX archive is empty.')
  }

  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES
  const maxCompressionRatio = options.maxCompressionRatio ?? DEFAULT_MAX_COMPRESSION_RATIO
  const maxEntryCount = options.maxEntryCount ?? DEFAULT_MAX_ENTRY_COUNT
  const maxSlideCount = options.maxSlideCount ?? DEFAULT_MAX_SLIDE_COUNT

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
          throw new SlidesParseError(
            'MAX_ENTRIES_EXCEEDED',
            `Archive exceeds maximum allowed entry count (${maxEntryCount}).`
          )
        }

        assertSafeZipEntry(entry)
        if (entry.encrypted) {
          throw new SlidesParseError(
            'INVALID_ARCHIVE',
            `Encrypted PPTX entry "${entry.filename}" is not supported.`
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
        throw new SlidesParseError(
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

    const presentationXmlStr = await readTextEntry('ppt/presentation.xml')
    let slideWidthPx = DEFAULT_SLIDE_WIDTH_PX
    let slideHeightPx = DEFAULT_SLIDE_HEIGHT_PX
    const slidePaths: string[] = []

    if (presentationXmlStr !== null) {
      const presentationDoc = parseXml(presentationXmlStr)
      const sldSz = findChild(presentationDoc, 'sldSz')
      if (sldSz) {
        const cxAttr = Number.parseInt(getAttr(sldSz, 'cx') ?? '', 10)
        const cyAttr = Number.parseInt(getAttr(sldSz, 'cy') ?? '', 10)
        if (Number.isFinite(cxAttr) && cxAttr > 0 && Number.isFinite(cyAttr) && cyAttr > 0) {
          slideWidthPx = Math.max(320, Math.round(cxAttr / EMU_PER_PIXEL))
          slideHeightPx = Math.max(180, Math.round(cyAttr / EMU_PER_PIXEL))
        }
      }

      const relsXmlStr = await readTextEntry('ppt/_rels/presentation.xml.rels')
      const relsMap = relsXmlStr ? parseRelationships(relsXmlStr, 'ppt/') : new Map()

      const sldIdLst = findChild(presentationDoc, 'sldIdLst')
      if (sldIdLst) {
        for (const sldId of findChildren(sldIdLst, 'sldId')) {
          const rId = getAttr(sldId, 'r:id') ?? getAttr(sldId, 'id')
          if (!rId) continue
          const rel = relsMap.get(rId)
          if (rel && rel.target) {
            slidePaths.push(rel.target)
          }
        }
      }
    }

    if (slidePaths.length === 0) {
      const discovered = collectFallbackSlidePaths(fileEntries)
      for (const p of discovered) {
        slidePaths.push(p)
      }
    }

    if (presentationXmlStr === null && slidePaths.length === 0) {
      throw new SlidesParseError(
        'INVALID_ARCHIVE',
        'Archive does not contain a valid PPTX presentation.'
      )
    }

    if (slidePaths.length > maxSlideCount) {
      throw new SlidesParseError(
        'MAX_SLIDES_EXCEEDED',
        `Presentation exceeds maximum allowed slide count (${maxSlideCount}).`
      )
    }

    const slides: ParsedSlide[] = []
    for (let i = 0; i < slidePaths.length; i += 1) {
      throwIfAborted(signal)
      const slidePath = slidePaths[i]
      if (!slidePath) continue
      const slideXmlStr = await readTextEntry(slidePath)
      if (slideXmlStr === null) continue

      const slideDoc = parseXml(slideXmlStr)
      const relsPath = deriveRelsPath(slidePath)
      const slideRelsXmlStr = await readTextEntry(relsPath)
      const slideDir = getDirectoryPrefix(slidePath)
      const slideRels = slideRelsXmlStr
        ? parseRelationships(slideRelsXmlStr, slideDir)
        : new Map<string, OoxmlRelationship>()

      const parsedSlide = await parseSlideDocument({
        slideIndex: slides.length + 1,
        slideDoc,
        slideRels,
        findEntry,
        readTextEntry,
        budget,
        signal
      })
      slides.push(parsedSlide)
    }

    return {
      slideWidthPx,
      slideHeightPx,
      aspectRatio: slideWidthPx / slideHeightPx,
      slides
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
 * Validates a ZIP entry path against Zip-Slip traversal, absolute/UNC paths, drive letters, and NUL bytes.
 */
export function validateZipEntryPath(rawPath: string): string {
  if (rawPath.includes('\0')) {
    throw new SlidesParseError('ZIP_SLIP', `Rejected ZIP entry containing NUL byte: "${rawPath}"`)
  }
  if (rawPath.startsWith('/') || rawPath.startsWith('\\')) {
    throw new SlidesParseError('ZIP_SLIP', `Rejected absolute or UNC ZIP entry path: "${rawPath}"`)
  }
  if (DRIVE_LETTER_RE.test(rawPath)) {
    throw new SlidesParseError('ZIP_SLIP', `Rejected drive-qualified ZIP entry path: "${rawPath}"`)
  }

  const normalized = rawPath.replaceAll('\\', '/')
  const parts = normalized.split('/')
  const cleaned: string[] = []
  for (const part of parts) {
    if (part === '..') {
      throw new SlidesParseError(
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
        throw new SlidesParseError(
          'ZIP_SLIP',
          'Rejected ZIP entry containing a NUL byte in its raw filename.'
        )
      }
    }
  }
  if (entry.symlink) {
    throw new SlidesParseError(
      'ZIP_SLIP',
      `Rejected symlink ZIP entry "${entry.filename}" inside PPTX archive.`
    )
  }
}

interface ParseSlideParams {
  readonly slideIndex: number
  readonly slideDoc: XmlElement
  readonly slideRels: ReadonlyMap<string, OoxmlRelationship>
  readonly findEntry: (path: string) => FileEntry | undefined
  readonly readTextEntry: (path: string) => Promise<string | null>
  readonly budget: ZipSecurityBudget
  readonly signal?: AbortSignal
}

async function parseSlideDocument({
  slideIndex,
  slideDoc,
  slideRels,
  findEntry,
  readTextEntry,
  budget,
  signal
}: ParseSlideParams): Promise<ParsedSlide> {
  const decorations: SlideDecoration[] = []
  const textBoxes: SlideTextBox[] = []
  const tables: SlideTable[] = []
  const images: SlideImage[] = []
  const unsupportedSet = new Set<string>()
  const pendingImages: Array<{
    readonly rId: string
    readonly alt?: string
    readonly bounds?: SlideBounds
  }> = []

  const cSld = findChild(slideDoc, 'cSld')
  const backgroundColor = cSld ? extractSlideBackgroundColor(cSld) : undefined
  const spTree = cSld ? findChild(cSld, 'spTree') : undefined

  if (spTree) {
    walkShapeTree(spTree, decorations, textBoxes, tables, pendingImages, unsupportedSet)
  }

  if (findChild(slideDoc, 'timing')) {
    unsupportedSet.add('Animations')
  }

  for (let idx = 0; idx < pendingImages.length; idx += 1) {
    const imgRef = pendingImages[idx]
    if (!imgRef) continue
    const rel = slideRels.get(imgRef.rId)
    if (!rel) continue
    const entry = findEntry(rel.target)
    if (!entry) continue
    const imageBytes = await readEntryBytesMetered(entry, budget, signal)
    const fileName = rel.target.split('/').pop() ?? `image-${idx + 1}`
    images.push({
      id: `slide-${slideIndex}-img-${idx + 1}`,
      name: fileName,
      mimeType: inferImageMimeType(fileName),
      bytes: imageBytes,
      alt: imgRef.alt || fileName,
      bounds: imgRef.bounds
    })
  }

  let notes = ''
  for (const rel of slideRels.values()) {
    if (rel.type.toLowerCase().endsWith('/notesslide') || /notesslide/i.test(rel.target)) {
      const notesXmlStr = await readTextEntry(rel.target)
      if (notesXmlStr !== null) {
        notes = extractSpeakerNotes(parseXml(notesXmlStr))
      }
      break
    }
  }

  const titleBox = textBoxes.find((box) => box.kind === 'title')
  const firstParagraph = titleBox?.paragraphs[0]?.text ?? textBoxes[0]?.paragraphs[0]?.text ?? ''
  const title = firstParagraph.trim() || `Slide ${slideIndex}`

  const plainParts: string[] = []
  for (const box of textBoxes) {
    for (const para of box.paragraphs) {
      if (para.text.length > 0) {
        plainParts.push(para.text)
      }
    }
  }
  for (const table of tables) {
    for (const row of table.rows) {
      const rowText = row
        .map((cell) => cell.text)
        .filter((text) => text.length > 0)
        .join('\t')
      if (rowText.length > 0) {
        plainParts.push(rowText)
      }
    }
  }
  if (notes.length > 0) {
    plainParts.push(notes)
  }

  return {
    index: slideIndex,
    title,
    backgroundColor,
    decorations: decorations.length > 0 ? decorations : undefined,
    textBoxes,
    tables,
    images,
    notes,
    unsupportedElements: Array.from(unsupportedSet),
    plainText: plainParts.join('\n')
  }
}

function walkShapeTree(
  container: XmlElement,
  decorations: SlideDecoration[],
  textBoxes: SlideTextBox[],
  tables: SlideTable[],
  pendingImages: Array<{
    readonly rId: string
    readonly alt?: string
    readonly bounds?: SlideBounds
  }>,
  unsupportedSet: Set<string>
): void {
  for (const child of findChildren(container)) {
    switch (child.localName) {
      case 'sp': {
        const extracted = extractShapeOrTextBox(child, textBoxes.length + 1, decorations.length + 1)
        if (extracted?.kind === 'textBox') {
          textBoxes.push(extracted.box)
        } else if (extracted?.kind === 'decoration') {
          decorations.push(extracted.decoration)
        }
        break
      }
      case 'grpSp': {
        walkShapeTree(child, decorations, textBoxes, tables, pendingImages, unsupportedSet)
        break
      }
      case 'pic': {
        const picInfo = extractPictureRef(child)
        if (picInfo) {
          pendingImages.push(picInfo)
        }
        break
      }
      case 'graphicFrame': {
        extractGraphicFrame(child, tables, unsupportedSet)
        break
      }
      default:
        break
    }
  }
}

const HEX_RGB_6_RE = /^[0-9a-fA-F]{6}$/

function parseSrgbColor(container: XmlElement | undefined): string | undefined {
  if (!container) return undefined
  const solidFill = findChild(container, 'solidFill')
  if (!solidFill) return undefined
  const srgbClr = findChild(solidFill, 'srgbClr')
  const val = srgbClr ? getAttr(srgbClr, 'val')?.trim() : undefined
  return val && HEX_RGB_6_RE.test(val) ? `#${val.toUpperCase()}` : undefined
}

function extractSlideBackgroundColor(cSld: XmlElement): string | undefined {
  const bg = findChild(cSld, 'bg')
  const bgPr = bg ? findChild(bg, 'bgPr') : undefined
  return parseSrgbColor(bgPr)
}

function extractXfrmBounds(xfrm: XmlElement | undefined): SlideBounds | undefined {
  if (!xfrm) return undefined
  const off = findChild(xfrm, 'off')
  const ext = findChild(xfrm, 'ext')
  const xEmu = off ? Number.parseInt(getAttr(off, 'x') ?? '', 10) : Number.NaN
  const yEmu = off ? Number.parseInt(getAttr(off, 'y') ?? '', 10) : Number.NaN
  const cxEmu = ext ? Number.parseInt(getAttr(ext, 'cx') ?? '', 10) : Number.NaN
  const cyEmu = ext ? Number.parseInt(getAttr(ext, 'cy') ?? '', 10) : Number.NaN
  if (
    !Number.isFinite(xEmu) ||
    !Number.isFinite(yEmu) ||
    !Number.isFinite(cxEmu) ||
    !Number.isFinite(cyEmu) ||
    cxEmu <= 0 ||
    cyEmu <= 0
  ) {
    return undefined
  }
  return {
    x: Math.round(xEmu / EMU_PER_PIXEL),
    y: Math.round(yEmu / EMU_PER_PIXEL),
    width: Math.max(1, Math.round(cxEmu / EMU_PER_PIXEL)),
    height: Math.max(1, Math.round(cyEmu / EMU_PER_PIXEL))
  }
}

function extractShapeGeometry(sp: XmlElement): {
  readonly bounds?: SlideBounds
  readonly fill?: string
  readonly stroke?: string
  readonly radiusPx?: number
} {
  const spPr = findChild(sp, 'spPr')
  if (!spPr) return {}

  const bounds = extractXfrmBounds(findChild(spPr, 'xfrm'))
  const fill = parseSrgbColor(spPr)
  const ln = findChild(spPr, 'ln')
  const stroke = parseSrgbColor(ln)

  const prstGeom = findChild(spPr, 'prstGeom')
  const prst = prstGeom ? getAttr(prstGeom, 'prst') : undefined
  const radiusPx =
    prst === 'roundRect' ? 10 : prst === 'ellipse' ? 999 : prst === 'rect' ? 0 : undefined

  return { bounds, fill, stroke, radiusPx }
}

function extractShapeOrTextBox(
  sp: XmlElement,
  textOrder: number,
  decorOrder: number
):
  | { readonly kind: 'textBox'; readonly box: SlideTextBox }
  | { readonly kind: 'decoration'; readonly decoration: SlideDecoration }
  | null {
  const nvSpPr = findChild(sp, 'nvSpPr')
  const nvPr = nvSpPr ? findChild(nvSpPr, 'nvPr') : undefined
  const ph = nvPr ? findChild(nvPr, 'ph') : undefined
  const phType = (ph ? getAttr(ph, 'type') : undefined)?.toLowerCase() ?? ''

  // Skip slide number / footer / date placeholders unless they contain meaningful user copy.
  if (phType === 'sldnum') {
    return null
  }

  const geom = extractShapeGeometry(sp)
  const cNvPr = nvSpPr ? findChild(nvSpPr, 'cNvPr') : undefined
  const rawId = cNvPr ? getAttr(cNvPr, 'id') : undefined

  const txBody = findChild(sp, 'txBody')
  if (!txBody) {
    if (geom.bounds && (geom.fill || geom.stroke)) {
      return {
        kind: 'decoration',
        decoration: {
          id: rawId ? `dec-${rawId}-${decorOrder}` : `dec-${decorOrder}`,
          bounds: geom.bounds,
          fill: geom.fill,
          stroke: geom.stroke,
          radiusPx: geom.radiusPx
        }
      }
    }
    return null
  }

  let kind: SlideTextBox['kind'] = 'body'
  if (phType === 'title' || phType === 'ctrtitle') {
    kind = 'title'
  } else if (phType === 'subtitle') {
    kind = 'subtitle'
  }

  const paragraphs: SlideParagraph[] = []
  for (const pEl of findChildren(txBody, 'p')) {
    const pPr = findChild(pEl, 'pPr')
    const levelRaw = pPr ? getAttr(pPr, 'lvl') : undefined
    const level = levelRaw !== undefined ? Number.parseInt(levelRaw, 10) : undefined
    const algnRaw = pPr ? getAttr(pPr, 'algn') : undefined
    const align: SlideParagraph['align'] =
      algnRaw === 'ctr'
        ? 'center'
        : algnRaw === 'r'
          ? 'right'
          : algnRaw === 'l'
            ? 'left'
            : undefined
    const hasBuNone = pPr ? Boolean(findChild(pPr, 'buNone')) : false
    const hasExplicitBullet = pPr
      ? Boolean(findChild(pPr, 'buChar') || findChild(pPr, 'buAutoNum'))
      : false
    const bullet = !hasBuNone && (hasExplicitBullet || (level !== undefined && level > 0))

    const runs: SlideTextRun[] = []
    for (const node of findChildren(pEl)) {
      if (node.localName === 'r' || node.localName === 'fld') {
        const tEl = findChild(node, 't')
        const text = tEl ? getTextContent(tEl) : ''
        if (text.length === 0) continue
        const rPr = findChild(node, 'rPr')
        const bold = rPr ? isTruthyOoxmlBool(getAttr(rPr, 'b')) : false
        const italic = rPr ? isTruthyOoxmlBool(getAttr(rPr, 'i')) : false
        const uAttr = rPr ? getAttr(rPr, 'u') : undefined
        const underline = Boolean(uAttr && uAttr !== 'none')
        const szRaw = rPr ? Number.parseInt(getAttr(rPr, 'sz') ?? '', 10) : Number.NaN
        const fontSizePx =
          Number.isFinite(szRaw) && szRaw > 0 ? Math.round((szRaw / 100) * (96 / 72)) : undefined
        const color = parseSrgbColor(rPr)
        runs.push({
          text,
          bold: bold || undefined,
          italic: italic || undefined,
          underline: underline || undefined,
          color,
          fontSizePx
        })
      } else if (node.localName === 'br') {
        runs.push({ text: '\n' })
      }
    }

    const joined = runs.map((run) => run.text).join('')
    if (joined.trim().length > 0) {
      paragraphs.push({
        runs,
        text: joined,
        level: Number.isFinite(level) ? level : undefined,
        bullet: bullet || undefined,
        align
      })
    }
  }

  if (paragraphs.length === 0) {
    if (geom.bounds && (geom.fill || geom.stroke)) {
      return {
        kind: 'decoration',
        decoration: {
          id: rawId ? `dec-${rawId}-${decorOrder}` : `dec-${decorOrder}`,
          bounds: geom.bounds,
          fill: geom.fill,
          stroke: geom.stroke,
          radiusPx: geom.radiusPx
        }
      }
    }
    return null
  }

  return {
    kind: 'textBox',
    box: {
      id: rawId ? `tx-${rawId}-${textOrder}` : `tx-${textOrder}`,
      kind,
      paragraphs,
      bounds: geom.bounds,
      fill: geom.fill,
      stroke: geom.stroke,
      radiusPx: geom.radiusPx
    }
  }
}

function extractPictureRef(
  pic: XmlElement
): { readonly rId: string; readonly alt?: string; readonly bounds?: SlideBounds } | null {
  const blipFill = findChild(pic, 'blipFill')
  const blip = blipFill ? findChild(blipFill, 'blip') : findDescendants(pic, 'blip')[0]
  if (!blip) {
    return null
  }
  const rId = getAttr(blip, 'r:embed') ?? getAttr(blip, 'embed')
  if (!rId) {
    return null
  }

  const nvPicPr = findChild(pic, 'nvPicPr')
  const cNvPr = nvPicPr ? findChild(nvPicPr, 'cNvPr') : undefined
  const descr = cNvPr ? getAttr(cNvPr, 'descr') : undefined
  const name = cNvPr ? getAttr(cNvPr, 'name') : undefined
  const spPr = findChild(pic, 'spPr')
  const bounds = spPr ? extractXfrmBounds(findChild(spPr, 'xfrm')) : undefined

  return {
    rId,
    alt: descr?.trim() || name?.trim() || undefined,
    bounds
  }
}

function extractGraphicFrame(
  frame: XmlElement,
  tables: SlideTable[],
  unsupportedSet: Set<string>
): void {
  const graphic = findChild(frame, 'graphic')
  const graphicData = graphic ? findChild(graphic, 'graphicData') : undefined
  const uri = graphicData ? (getAttr(graphicData, 'uri') ?? '') : ''

  if (/diagram/i.test(uri) || findDescendants(frame, 'relIds').length > 0) {
    unsupportedSet.add('SmartArt')
  }
  if (/chart/i.test(uri) || findDescendants(frame, 'chart').length > 0) {
    unsupportedSet.add('Charts')
  }

  const frameBounds = extractXfrmBounds(findChild(frame, 'xfrm'))
  const tblElements = findDescendants(frame, 'tbl')
  for (const tbl of tblElements) {
    const rows: SlideTableCell[][] = []
    for (const tr of findChildren(tbl, 'tr')) {
      const cells: SlideTableCell[] = []
      for (const tc of findChildren(tr, 'tc')) {
        const paragraphs = findDescendants(tc, 'p')
        const cellLines: string[] = []
        for (const p of paragraphs) {
          const text = findDescendants(p, 't')
            .map((tEl) => getTextContent(tEl))
            .join('')
          if (text.length > 0) {
            cellLines.push(text)
          }
        }
        cells.push({ text: cellLines.join('\n').trim() })
      }
      if (cells.length > 0) {
        rows.push(cells)
      }
    }

    if (rows.length > 0) {
      tables.push({
        id: `tbl-${tables.length + 1}`,
        rows,
        bounds: frameBounds
      })
    }
  }
}

function extractSpeakerNotes(notesDoc: XmlElement): string {
  const cSld = findChild(notesDoc, 'cSld')
  const spTree = cSld ? findChild(cSld, 'spTree') : undefined
  if (!spTree) {
    return ''
  }

  const lines: string[] = []
  for (const sp of findChildren(spTree, 'sp')) {
    const nvSpPr = findChild(sp, 'nvSpPr')
    const nvPr = nvSpPr ? findChild(nvSpPr, 'nvPr') : undefined
    const ph = nvPr ? findChild(nvPr, 'ph') : undefined
    const phType = (ph ? getAttr(ph, 'type') : undefined)?.toLowerCase() ?? ''
    if (phType === 'sldnum' || phType === 'sldimg') {
      continue
    }

    const txBody = findChild(sp, 'txBody')
    if (!txBody) continue

    for (const p of findChildren(txBody, 'p')) {
      const text = findDescendants(p, 't')
        .map((tEl) => getTextContent(tEl))
        .join('')
      if (text.trim().length > 0) {
        lines.push(text.trim())
      }
    }
  }

  return lines.join('\n')
}

function parseRelationships(relsXml: string, baseDir: string): Map<string, OoxmlRelationship> {
  const doc = parseXml(relsXml)
  const map = new Map<string, OoxmlRelationship>()
  for (const rel of findChildren(doc, 'Relationship')) {
    const id = getAttr(rel, 'Id')
    const target = getAttr(rel, 'Target')
    const type = getAttr(rel, 'Type') ?? ''
    const targetMode = (getAttr(rel, 'TargetMode') ?? '').toLowerCase()
    if (!id || !target || targetMode === 'external') {
      continue
    }
    const resolved = resolveArchiveRelativePath(baseDir, target)
    if (resolved) {
      map.set(id, { id, type, target: resolved })
    }
  }
  return map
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
        throw new SlidesParseError(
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

function deriveRelsPath(partPath: string): string {
  const lastSlash = partPath.lastIndexOf('/')
  if (lastSlash === -1) {
    return `_rels/${partPath}.rels`
  }
  return `${partPath.slice(0, lastSlash)}/_rels/${partPath.slice(lastSlash + 1)}.rels`
}

function getDirectoryPrefix(partPath: string): string {
  const lastSlash = partPath.lastIndexOf('/')
  return lastSlash === -1 ? '' : partPath.slice(0, lastSlash + 1)
}

function collectFallbackSlidePaths(entries: ReadonlyMap<string, FileEntry>): string[] {
  const matched: Array<{ readonly path: string; readonly num: number }> = []
  for (const path of entries.keys()) {
    const m = SLIDE_FILE_RE.exec(path)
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
    throw new SlidesParseError(
      'MAX_BYTES_EXCEEDED',
      `Archive exceeds maximum allowed uncompressed size (${budget.maxUncompressedBytes} bytes).`
    )
  }
  if (entry.uncompressedSize >= DEFAULT_RATIO_CHECK_MIN_BYTES) {
    const effectiveCompressed = getEffectiveCompressedSize(entry, budget.archiveByteLength)
    if (entry.uncompressedSize / effectiveCompressed > budget.maxCompressionRatio) {
      throw new SlidesParseError(
        'MAX_RATIO_EXCEEDED',
        `Archive entry "${entry.filename}" exceeds maximum compression ratio (${budget.maxCompressionRatio}x).`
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
        throw new SlidesParseError(
          'MAX_BYTES_EXCEEDED',
          `Decompressed archive size exceeds limit (${budget.maxUncompressedBytes} bytes).`
        )
      }

      if (
        entryBytes >= DEFAULT_RATIO_CHECK_MIN_BYTES &&
        entryBytes / effectiveCompressed > budget.maxCompressionRatio
      ) {
        throw new SlidesParseError(
          'MAX_RATIO_EXCEEDED',
          `Archive entry "${entry.filename}" exceeds compression ratio limit (${budget.maxCompressionRatio}x).`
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

function inferImageMimeType(filename: string): string {
  const ext = (filename.split('.').pop() ?? '').toLowerCase()
  switch (ext) {
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'gif':
      return 'image/gif'
    case 'webp':
      return 'image/webp'
    case 'bmp':
      return 'image/bmp'
    case 'svg':
      return 'image/svg+xml'
    default:
      return 'application/octet-stream'
  }
}

function isTruthyOoxmlBool(value: string | undefined): boolean {
  return value === '1' || value === 'true'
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
    const error = new Error('PPTX parsing was aborted.')
    error.name = 'AbortError'
    throw error
  }
}
