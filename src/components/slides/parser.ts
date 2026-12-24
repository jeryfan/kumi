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
import {
  DEFAULT_PARSED_THEME,
  DEFAULT_SCHEME_COLOR_MAP,
  parseColorMap,
  parseCustomGeometry,
  parseThemeDocument,
  resolveBgRefFill,
  resolveContainerFill,
  resolveShapeStroke,
  resolveStyleFillRef,
  type CustomPathBudget,
  type ParsedTheme,
  type SlideCustomPath,
  type SlideCustomPathFillMode
} from './drawingMl.js'

export type { SlideCustomPath, SlideCustomPathFillMode }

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

  constructor(code: SlidesParseErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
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

export interface SlideBackgroundImage {
  readonly id: string
  readonly name: string
  readonly mimeType: string
  readonly bytes: Uint8Array
  readonly mode: 'stretch' | 'tile'
}

export interface SlideDecoration {
  readonly id: string
  readonly bounds: SlideBounds
  readonly fill?: string
  readonly fillGradient?: string
  readonly imageId?: string
  readonly imageMimeType?: string
  readonly imageBytes?: Uint8Array
  readonly imageMode?: 'stretch' | 'tile'
  readonly stroke?: string
  readonly strokeWidthPx?: number
  readonly strokeDash?: 'solid' | 'dash' | 'dot'
  readonly radiusPx?: number
  readonly presetGeometry?: string
  readonly customPaths?: readonly SlideCustomPath[]
  readonly rotationDeg?: number
  readonly flipH?: boolean
  readonly flipV?: boolean
  readonly zOrder?: number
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
  readonly fillGradient?: string
  readonly stroke?: string
  readonly strokeWidthPx?: number
  readonly strokeDash?: 'solid' | 'dash' | 'dot'
  readonly radiusPx?: number
  readonly presetGeometry?: string
  readonly customPaths?: readonly SlideCustomPath[]
  readonly rotationDeg?: number
  readonly flipH?: boolean
  readonly flipV?: boolean
  readonly verticalAlign?: 'top' | 'middle' | 'bottom'
  readonly zOrder?: number
}

export interface SlideTableCell {
  readonly text: string
}

export interface SlideTable {
  readonly id: string
  readonly rows: readonly (readonly SlideTableCell[])[]
  readonly bounds?: SlideBounds
  readonly zOrder?: number
}

export interface SlideImage {
  readonly id: string
  readonly name: string
  readonly mimeType: string
  readonly bytes: Uint8Array
  readonly alt?: string
  readonly bounds?: SlideBounds
  readonly rotationDeg?: number
  readonly flipH?: boolean
  readonly flipV?: boolean
  readonly zOrder?: number
}

export interface ParsedSlide {
  readonly index: number
  readonly title: string
  readonly backgroundColor?: string
  readonly backgroundGradient?: string
  readonly backgroundImage?: SlideBackgroundImage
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

interface RawEmuTransform {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly rotationDeg: number
  readonly flipH: boolean
  readonly flipV: boolean
}

interface GroupCoordinateFrame {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly chX: number
  readonly chY: number
  readonly chWidth: number
  readonly chHeight: number
  readonly rotationDeg: number
  readonly flipH: boolean
  readonly flipV: boolean
}

interface PlaceholderDefaults {
  readonly transform?: RawEmuTransform
  readonly defaultFontSizePx?: number
  readonly defaultColor?: string
  readonly defaultAlign?: SlideParagraph['align']
  readonly defaultBold?: boolean
}

type ResolvedBackground =
  | { readonly kind: 'none' }
  | { readonly kind: 'solid'; readonly color: string }
  | { readonly kind: 'gradient'; readonly css: string }
  | {
      readonly kind: 'image'
      readonly name: string
      readonly mimeType: string
      readonly bytes: Uint8Array<ArrayBuffer>
      readonly mode: 'stretch' | 'tile'
    }

interface PendingDecoration {
  readonly decoration: SlideDecoration
  readonly blipFill?: { readonly rId: string; readonly mode: 'stretch' | 'tile' }
}

interface PendingImageRef {
  readonly rId: string
  readonly alt?: string
  readonly bounds?: SlideBounds
  readonly rotationDeg?: number
  readonly flipH?: boolean
  readonly flipV?: boolean
  readonly zOrder: number
}

interface ParsedPartElements {
  readonly decorations: readonly SlideDecoration[]
  readonly textBoxes: readonly SlideTextBox[]
  readonly tables: readonly SlideTable[]
  readonly images: readonly SlideImage[]
}

interface ParsedSlideMaster {
  readonly theme: ParsedTheme
  readonly colorMap: Readonly<Record<string, string>>
  readonly background: ResolvedBackground | null
  readonly placeholders: ReadonlyMap<string, PlaceholderDefaults>
  readonly decorative: ParsedPartElements
}

interface ParsedSlideLayout {
  readonly master: ParsedSlideMaster
  readonly colorMap: Readonly<Record<string, string>>
  readonly background: ResolvedBackground | null
  readonly placeholders: ReadonlyMap<string, PlaceholderDefaults>
  readonly decorative: ParsedPartElements
  readonly showMasterSp: boolean
}

interface ArchiveContext {
  readonly findEntry: (path: string) => FileEntry | undefined
  readonly readTextEntry: (path: string) => Promise<string | null>
  readonly readMediaBytes: (path: string) => Promise<Uint8Array<ArrayBuffer> | null>
  readonly readRels: (partPath: string) => Promise<ReadonlyMap<string, OoxmlRelationship>>
  readonly themeCache: Map<string, ParsedTheme>
  readonly masterCache: Map<string, ParsedSlideMaster>
  readonly layoutCache: Map<string, ParsedSlideLayout | null>
  readonly notesCache: Map<string, string>
  readonly signal?: AbortSignal
}

interface WalkShapeTreeContext {
  readonly theme: ParsedTheme
  readonly colorMap: Readonly<Record<string, string>>
  readonly skipPlaceholders: boolean
  readonly placeholders?: ReadonlyMap<string, PlaceholderDefaults>
  readonly fallbackPlaceholders?: ReadonlyMap<string, PlaceholderDefaults>
  readonly customPathBudget: CustomPathBudget
  readonly zCounter: { next: number }
  readonly decorations: PendingDecoration[]
  readonly textBoxes: SlideTextBox[]
  readonly tables: SlideTable[]
  readonly pendingImages: PendingImageRef[]
  readonly unsupportedSet: Set<string>
}

const DEFAULT_MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
const DEFAULT_MAX_COMPRESSION_RATIO = 100
const DEFAULT_MAX_ENTRY_COUNT = 2_000
const DEFAULT_MAX_SLIDE_COUNT = 500
const DEFAULT_RATIO_CHECK_MIN_BYTES = 32 * 1024
const DEFAULT_SLIDE_WIDTH_PX = 960
const DEFAULT_SLIDE_HEIGHT_PX = 540
const EMU_PER_PIXEL = 9525
const MAX_GROUP_DEPTH = 32
const MAX_CUSTOM_PATH_COMMANDS_PER_SLIDE = 20_000
const DRIVE_LETTER_RE = /^[a-zA-Z]:/
const SLIDE_FILE_RE = /^ppt\/slides\/slide(\d+)\.xml$/i
const SUPPORTED_MC_REQUIRES = new Set(['a', 'p', 'r', 'v'])
const RECOGNIZED_TREE_TAGS = new Set([
  'sp',
  'cxnSp',
  'pic',
  'grpSp',
  'graphicFrame',
  'AlternateContent'
])
const EMPTY_RELS: ReadonlyMap<string, OoxmlRelationship> = new Map()
const EMPTY_PLACEHOLDERS: ReadonlyMap<string, PlaceholderDefaults> = new Map()
const EMPTY_PART_ELEMENTS: ParsedPartElements = {
  decorations: [],
  textBoxes: [],
  tables: [],
  images: []
}

/**
 * Parses a PPTX binary archive into a structured preview model (backgrounds, layout/master inheritance, custom vector paths, groups, text boxes, tables, embedded images, and speaker notes).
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
      if (err instanceof SlidesParseError || isAbortLikeError(err, signal)) {
        throw err
      }
      if (isZipJsUnsafeFilenameError(err)) {
        throw new SlidesParseError(
          'ZIP_SLIP',
          'Rejected unsafe ZIP entry path (path traversal or invalid filename).',
          { cause: err }
        )
      }
      throw new SlidesParseError(
        'INVALID_ARCHIVE',
        `Invalid or corrupted PPTX archive: ${err instanceof Error ? err.message : String(err)}`,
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

    const mediaCache = new Map<string, Uint8Array<ArrayBuffer> | null>()
    const readMediaBytes = async (path: string): Promise<Uint8Array<ArrayBuffer> | null> => {
      const cacheKey = path.toLowerCase()
      if (mediaCache.has(cacheKey)) {
        return mediaCache.get(cacheKey) ?? null
      }
      const entry = findEntry(path)
      if (!entry) {
        mediaCache.set(cacheKey, null)
        return null
      }
      const data = await readEntryBytesMetered(entry, budget, signal)
      mediaCache.set(cacheKey, data)
      return data
    }

    const relsCache = new Map<string, ReadonlyMap<string, OoxmlRelationship>>()
    const readRels = async (partPath: string): Promise<ReadonlyMap<string, OoxmlRelationship>> => {
      const cacheKey = partPath.toLowerCase()
      const cached = relsCache.get(cacheKey)
      if (cached) return cached
      const relsPath = deriveRelsPath(partPath)
      const relsXml = await readTextEntry(relsPath)
      const parsed = relsXml
        ? parseRelationships(relsXml, getDirectoryPrefix(partPath))
        : EMPTY_RELS
      relsCache.set(cacheKey, parsed)
      return parsed
    }

    const archiveCtx: ArchiveContext = {
      findEntry,
      readTextEntry,
      readMediaBytes,
      readRels,
      themeCache: new Map(),
      masterCache: new Map(),
      layoutCache: new Map(),
      notesCache: new Map(),
      signal
    }

    const presentationXmlStr = await readTextEntry('ppt/presentation.xml')
    let slideWidthPx = DEFAULT_SLIDE_WIDTH_PX
    let slideHeightPx = DEFAULT_SLIDE_HEIGHT_PX
    const slidePaths: string[] = []
    let presentationRels: ReadonlyMap<string, OoxmlRelationship> = EMPTY_RELS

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

      presentationRels = await readRels('ppt/presentation.xml')
      const sldIdLst = findChild(presentationDoc, 'sldIdLst')
      if (sldIdLst) {
        for (const sldId of findChildren(sldIdLst, 'sldId')) {
          const rId = getAttr(sldId, 'r:id') ?? getAttr(sldId, 'id')
          if (!rId) continue
          const rel = presentationRels.get(rId)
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

    const presentationTheme = await loadThemeForPart(
      presentationRels,
      archiveCtx,
      DEFAULT_PARSED_THEME
    )

    const slides: ParsedSlide[] = []
    for (let i = 0; i < slidePaths.length; i += 1) {
      throwIfAborted(signal)
      const slidePath = slidePaths[i]
      if (!slidePath) continue
      const slideXmlStr = await readTextEntry(slidePath)
      if (slideXmlStr === null) continue

      const slideDoc = parseXml(slideXmlStr)
      const slideRels = await readRels(slidePath)
      const parsedSlide = await parseSlideDocument({
        slideIndex: slides.length + 1,
        slideDoc,
        slideRels,
        presentationTheme,
        archiveCtx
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
  readonly presentationTheme: ParsedTheme
  readonly archiveCtx: ArchiveContext
}

async function parseSlideDocument({
  slideIndex,
  slideDoc,
  slideRels,
  presentationTheme,
  archiveCtx
}: ParseSlideParams): Promise<ParsedSlide> {
  const layout = await loadSlideLayout(slideRels, presentationTheme, archiveCtx)
  const effectiveTheme = layout?.master.theme ?? presentationTheme
  const baseColorMap = layout?.colorMap ?? DEFAULT_SCHEME_COLOR_MAP
  const clrMapOvr = findChild(slideDoc, 'clrMapOvr')
  const overrideMapping = clrMapOvr ? findChild(clrMapOvr, 'overrideClrMapping') : undefined
  const effectiveColorMap = overrideMapping
    ? parseColorMap(overrideMapping, baseColorMap)
    : baseColorMap

  const cSld = findChild(slideDoc, 'cSld')
  const slideBg = cSld
    ? await resolveBackground(cSld, slideRels, effectiveTheme, effectiveColorMap, archiveCtx)
    : null
  const effectiveBg = slideBg ?? layout?.background ?? layout?.master.background ?? null

  const backgroundColor = effectiveBg?.kind === 'solid' ? effectiveBg.color : undefined
  const backgroundGradient = effectiveBg?.kind === 'gradient' ? effectiveBg.css : undefined
  const backgroundImage: SlideBackgroundImage | undefined =
    effectiveBg?.kind === 'image'
      ? {
          id: `slide-${slideIndex}-bg-img`,
          name: effectiveBg.name,
          mimeType: effectiveBg.mimeType,
          bytes: effectiveBg.bytes,
          mode: effectiveBg.mode
        }
      : undefined

  const decorations: SlideDecoration[] = []
  const textBoxes: SlideTextBox[] = []
  const tables: SlideTable[] = []
  const images: SlideImage[] = []
  const unsupportedSet = new Set<string>()
  const zCounter = { next: 0 }

  const showMasterShapes = isOoxmlEnabled(getAttr(slideDoc, 'showMasterSp'))
  if (showMasterShapes && layout) {
    if (layout.showMasterSp) {
      appendInheritedElements(
        layout.master.decorative,
        `s${slideIndex}-m`,
        zCounter,
        decorations,
        textBoxes,
        tables,
        images
      )
    }
    appendInheritedElements(
      layout.decorative,
      `s${slideIndex}-l`,
      zCounter,
      decorations,
      textBoxes,
      tables,
      images
    )
  }

  const slideOwnTextBoxStart = textBoxes.length
  const spTree = cSld ? findChild(cSld, 'spTree') : undefined
  if (spTree) {
    const parsedSlideParts = await parseShapeTreeElements({
      spTree,
      rels: slideRels,
      theme: effectiveTheme,
      colorMap: effectiveColorMap,
      skipPlaceholders: false,
      placeholders: layout?.placeholders,
      fallbackPlaceholders: layout?.master.placeholders,
      idPrefix: `slide-${slideIndex}`,
      zCounter,
      unsupportedSet,
      archiveCtx
    })
    for (const dec of parsedSlideParts.decorations) decorations.push(dec)
    for (const box of parsedSlideParts.textBoxes) textBoxes.push(box)
    for (const tbl of parsedSlideParts.tables) tables.push(tbl)
    for (const img of parsedSlideParts.images) images.push(img)
  }

  if (findChild(slideDoc, 'timing')) {
    unsupportedSet.add('Animations')
  }

  let notes = ''
  for (const rel of slideRels.values()) {
    if (rel.type.toLowerCase().endsWith('/notesslide') || /notesslide/i.test(rel.target)) {
      notes = await loadSpeakerNotes(rel.target, archiveCtx)
      break
    }
  }

  const slideOwnTextBoxes = textBoxes.slice(slideOwnTextBoxStart)
  const titleBox = slideOwnTextBoxes.find((box) => box.kind === 'title')
  const firstParagraph =
    titleBox?.paragraphs[0]?.text ?? slideOwnTextBoxes[0]?.paragraphs[0]?.text ?? ''
  const title = firstParagraph.trim() || `Slide ${slideIndex}`

  const plainParts: string[] = []
  for (const box of slideOwnTextBoxes) {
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
    ...(backgroundColor ? { backgroundColor } : {}),
    ...(backgroundGradient ? { backgroundGradient } : {}),
    ...(backgroundImage ? { backgroundImage } : {}),
    decorations: decorations.length > 0 ? decorations : undefined,
    textBoxes,
    tables,
    images,
    notes,
    unsupportedElements: Array.from(unsupportedSet),
    plainText: plainParts.join('\n')
  }
}

async function loadThemeForPart(
  rels: ReadonlyMap<string, OoxmlRelationship>,
  archiveCtx: ArchiveContext,
  fallback: ParsedTheme
): Promise<ParsedTheme> {
  const themeRel = findRelByTypeSuffix(rels, '/theme')
  const targetPath = themeRel?.target ?? 'ppt/theme/theme1.xml'
  const cacheKey = targetPath.toLowerCase()
  const cached = archiveCtx.themeCache.get(cacheKey)
  if (cached) return cached

  const xmlStr = await archiveCtx.readTextEntry(targetPath)
  if (xmlStr === null) {
    archiveCtx.themeCache.set(cacheKey, fallback)
    return fallback
  }
  const parsed = parseThemeDocument(parseXml(xmlStr))
  archiveCtx.themeCache.set(cacheKey, parsed)
  return parsed
}

async function loadSlideLayout(
  slideRels: ReadonlyMap<string, OoxmlRelationship>,
  presentationTheme: ParsedTheme,
  archiveCtx: ArchiveContext
): Promise<ParsedSlideLayout | null> {
  const layoutRel = findRelByTypeSuffix(slideRels, '/slidelayout')
  if (!layoutRel) return null
  const cacheKey = layoutRel.target.toLowerCase()
  if (archiveCtx.layoutCache.has(cacheKey)) {
    return archiveCtx.layoutCache.get(cacheKey) ?? null
  }

  const layoutXmlStr = await archiveCtx.readTextEntry(layoutRel.target)
  if (layoutXmlStr === null) {
    archiveCtx.layoutCache.set(cacheKey, null)
    return null
  }

  const layoutDoc = parseXml(layoutXmlStr)
  const layoutRels = await archiveCtx.readRels(layoutRel.target)
  const master = await loadSlideMaster(layoutRels, presentationTheme, archiveCtx)

  const clrMapOvr = findChild(layoutDoc, 'clrMapOvr')
  const overrideMapping = clrMapOvr ? findChild(clrMapOvr, 'overrideClrMapping') : undefined
  const colorMap = overrideMapping
    ? parseColorMap(overrideMapping, master.colorMap)
    : master.colorMap

  const cSld = findChild(layoutDoc, 'cSld')
  const background = cSld
    ? await resolveBackground(cSld, layoutRels, master.theme, colorMap, archiveCtx)
    : null

  const spTree = cSld ? findChild(cSld, 'spTree') : undefined
  const placeholders = spTree
    ? extractPlaceholders(spTree, master.theme, colorMap)
    : EMPTY_PLACEHOLDERS
  const decorative = spTree
    ? await parseShapeTreeElements({
        spTree,
        rels: layoutRels,
        theme: master.theme,
        colorMap,
        skipPlaceholders: true,
        placeholders: master.placeholders,
        idPrefix: 'layout',
        zCounter: { next: 0 },
        unsupportedSet: new Set(),
        archiveCtx
      })
    : EMPTY_PART_ELEMENTS

  const parsedLayout: ParsedSlideLayout = {
    master,
    colorMap,
    background,
    placeholders,
    decorative,
    showMasterSp: isOoxmlEnabled(getAttr(layoutDoc, 'showMasterSp'))
  }
  archiveCtx.layoutCache.set(cacheKey, parsedLayout)
  return parsedLayout
}

async function loadSlideMaster(
  layoutRels: ReadonlyMap<string, OoxmlRelationship>,
  presentationTheme: ParsedTheme,
  archiveCtx: ArchiveContext
): Promise<ParsedSlideMaster> {
  const masterRel = findRelByTypeSuffix(layoutRels, '/slidemaster')
  if (!masterRel) {
    return buildFallbackMaster(presentationTheme)
  }
  const cacheKey = masterRel.target.toLowerCase()
  const cached = archiveCtx.masterCache.get(cacheKey)
  if (cached) return cached

  const masterXmlStr = await archiveCtx.readTextEntry(masterRel.target)
  if (masterXmlStr === null) {
    const fallback = buildFallbackMaster(presentationTheme)
    archiveCtx.masterCache.set(cacheKey, fallback)
    return fallback
  }

  const masterDoc = parseXml(masterXmlStr)
  const masterRels = await archiveCtx.readRels(masterRel.target)
  const theme = await loadThemeForPart(masterRels, archiveCtx, presentationTheme)
  const colorMap = parseColorMap(findChild(masterDoc, 'clrMap'))

  const cSld = findChild(masterDoc, 'cSld')
  const background = cSld
    ? await resolveBackground(cSld, masterRels, theme, colorMap, archiveCtx)
    : null

  const spTree = cSld ? findChild(cSld, 'spTree') : undefined
  const placeholders = spTree ? extractPlaceholders(spTree, theme, colorMap) : EMPTY_PLACEHOLDERS
  const decorative = spTree
    ? await parseShapeTreeElements({
        spTree,
        rels: masterRels,
        theme,
        colorMap,
        skipPlaceholders: true,
        idPrefix: 'master',
        zCounter: { next: 0 },
        unsupportedSet: new Set(),
        archiveCtx
      })
    : EMPTY_PART_ELEMENTS

  const parsedMaster: ParsedSlideMaster = {
    theme,
    colorMap,
    background,
    placeholders,
    decorative
  }
  archiveCtx.masterCache.set(cacheKey, parsedMaster)
  return parsedMaster
}

function buildFallbackMaster(theme: ParsedTheme): ParsedSlideMaster {
  return {
    theme,
    colorMap: DEFAULT_SCHEME_COLOR_MAP,
    background: null,
    placeholders: EMPTY_PLACEHOLDERS,
    decorative: EMPTY_PART_ELEMENTS
  }
}

async function resolveBackground(
  cSld: XmlElement,
  rels: ReadonlyMap<string, OoxmlRelationship>,
  theme: ParsedTheme,
  colorMap: Readonly<Record<string, string>>,
  archiveCtx: ArchiveContext
): Promise<ResolvedBackground | null> {
  const bg = findChild(cSld, 'bg')
  if (!bg) return null

  const bgPr = findChild(bg, 'bgPr')
  if (bgPr) {
    const fill = resolveContainerFill(bgPr, theme, colorMap)
    if (fill) {
      if (fill.kind === 'blip') {
        const rel = rels.get(fill.rId)
        if (rel) {
          const mediaBytes = await archiveCtx.readMediaBytes(rel.target)
          if (mediaBytes && mediaBytes.byteLength > 0) {
            const fileName = rel.target.split('/').pop() ?? 'background'
            return {
              kind: 'image',
              name: fileName,
              mimeType: inferImageMimeType(fileName),
              bytes: mediaBytes,
              mode: fill.mode
            }
          }
        }
        return null
      }
      if (fill.kind === 'solid') return { kind: 'solid', color: fill.color }
      if (fill.kind === 'gradient') return { kind: 'gradient', css: fill.css }
      return { kind: 'none' }
    }
  }

  const bgRef = findChild(bg, 'bgRef')
  if (bgRef) {
    const fill = resolveBgRefFill(bgRef, theme, colorMap)
    if (fill?.kind === 'solid') return { kind: 'solid', color: fill.color }
    if (fill?.kind === 'gradient') return { kind: 'gradient', css: fill.css }
    if (fill?.kind === 'none') return { kind: 'none' }
  }

  return null
}

function appendInheritedElements(
  source: ParsedPartElements,
  prefix: string,
  zCounter: { next: number },
  decorations: SlideDecoration[],
  textBoxes: SlideTextBox[],
  tables: SlideTable[],
  images: SlideImage[]
): void {
  type Tagged =
    | { readonly kind: 'dec'; readonly z: number; readonly item: SlideDecoration }
    | { readonly kind: 'box'; readonly z: number; readonly item: SlideTextBox }
    | { readonly kind: 'tbl'; readonly z: number; readonly item: SlideTable }
    | { readonly kind: 'img'; readonly z: number; readonly item: SlideImage }

  const merged: Tagged[] = []
  for (const item of source.decorations) merged.push({ kind: 'dec', z: item.zOrder ?? 0, item })
  for (const item of source.textBoxes) merged.push({ kind: 'box', z: item.zOrder ?? 0, item })
  for (const item of source.tables) merged.push({ kind: 'tbl', z: item.zOrder ?? 0, item })
  for (const item of source.images) merged.push({ kind: 'img', z: item.zOrder ?? 0, item })
  merged.sort((a, b) => a.z - b.z)

  for (let i = 0; i < merged.length; i += 1) {
    const entry = merged[i]
    if (!entry) continue
    const nextZ = zCounter.next
    zCounter.next += 1
    switch (entry.kind) {
      case 'dec':
        decorations.push({
          ...entry.item,
          id: `${prefix}-${entry.item.id}-${i}`,
          ...(entry.item.imageId ? { imageId: `${prefix}-${entry.item.imageId}-${i}` } : {}),
          zOrder: nextZ
        })
        break
      case 'box':
        textBoxes.push({
          ...entry.item,
          id: `${prefix}-${entry.item.id}-${i}`,
          zOrder: nextZ
        })
        break
      case 'tbl':
        tables.push({
          ...entry.item,
          id: `${prefix}-${entry.item.id}-${i}`,
          zOrder: nextZ
        })
        break
      case 'img':
        images.push({
          ...entry.item,
          id: `${prefix}-${entry.item.id}-${i}`,
          zOrder: nextZ
        })
        break
    }
  }
}

async function parseShapeTreeElements({
  spTree,
  rels,
  theme,
  colorMap,
  skipPlaceholders,
  placeholders,
  fallbackPlaceholders,
  idPrefix,
  zCounter,
  unsupportedSet,
  archiveCtx
}: {
  readonly spTree: XmlElement
  readonly rels: ReadonlyMap<string, OoxmlRelationship>
  readonly theme: ParsedTheme
  readonly colorMap: Readonly<Record<string, string>>
  readonly skipPlaceholders: boolean
  readonly placeholders?: ReadonlyMap<string, PlaceholderDefaults>
  readonly fallbackPlaceholders?: ReadonlyMap<string, PlaceholderDefaults>
  readonly idPrefix: string
  readonly zCounter: { next: number }
  readonly unsupportedSet: Set<string>
  readonly archiveCtx: ArchiveContext
}): Promise<ParsedPartElements> {
  const pendingDecorations: PendingDecoration[] = []
  const textBoxes: SlideTextBox[] = []
  const tables: SlideTable[] = []
  const pendingImages: PendingImageRef[] = []

  const ctx: WalkShapeTreeContext = {
    theme,
    colorMap,
    skipPlaceholders,
    placeholders,
    fallbackPlaceholders,
    customPathBudget: { remainingCommands: MAX_CUSTOM_PATH_COMMANDS_PER_SLIDE },
    zCounter,
    decorations: pendingDecorations,
    textBoxes,
    tables,
    pendingImages,
    unsupportedSet
  }

  walkShapeTree(spTree, ctx, [])

  const decorations: SlideDecoration[] = []
  for (let idx = 0; idx < pendingDecorations.length; idx += 1) {
    const pending = pendingDecorations[idx]
    if (!pending) continue
    if (pending.blipFill) {
      const rel = rels.get(pending.blipFill.rId)
      const mediaBytes = rel ? await archiveCtx.readMediaBytes(rel.target) : null
      if (rel && mediaBytes && mediaBytes.byteLength > 0) {
        const fileName = rel.target.split('/').pop() ?? `shape-img-${idx + 1}`
        decorations.push({
          ...pending.decoration,
          imageId: `${idPrefix}-decimg-${idx + 1}`,
          imageMimeType: inferImageMimeType(fileName),
          imageBytes: mediaBytes,
          imageMode: pending.blipFill.mode
        })
        continue
      }
      if (
        !pending.decoration.fill &&
        !pending.decoration.fillGradient &&
        !pending.decoration.stroke
      ) {
        continue
      }
    }
    decorations.push(pending.decoration)
  }

  const images: SlideImage[] = []
  for (let idx = 0; idx < pendingImages.length; idx += 1) {
    const imgRef = pendingImages[idx]
    if (!imgRef) continue
    const rel = rels.get(imgRef.rId)
    if (!rel) continue
    const imageBytes = await archiveCtx.readMediaBytes(rel.target)
    if (!imageBytes) continue
    const fileName = rel.target.split('/').pop() ?? `image-${idx + 1}`
    images.push({
      id: `${idPrefix}-img-${idx + 1}`,
      name: fileName,
      mimeType: inferImageMimeType(fileName),
      bytes: imageBytes,
      alt: imgRef.alt || fileName,
      bounds: imgRef.bounds,
      ...(imgRef.rotationDeg ? { rotationDeg: imgRef.rotationDeg } : {}),
      ...(imgRef.flipH ? { flipH: true } : {}),
      ...(imgRef.flipV ? { flipV: true } : {}),
      zOrder: imgRef.zOrder
    })
  }

  return { decorations, textBoxes, tables, images }
}

function walkShapeTree(
  container: XmlElement,
  ctx: WalkShapeTreeContext,
  groupFrames: readonly GroupCoordinateFrame[]
): void {
  if (groupFrames.length > MAX_GROUP_DEPTH) {
    return
  }

  for (const child of findChildren(container)) {
    if (child.localName === 'AlternateContent') {
      for (const unwrapped of unwrapAlternateContent(child)) {
        processTreeElement(unwrapped, ctx, groupFrames)
      }
      continue
    }
    processTreeElement(child, ctx, groupFrames)
  }
}

function processTreeElement(
  child: XmlElement,
  ctx: WalkShapeTreeContext,
  groupFrames: readonly GroupCoordinateFrame[]
): void {
  switch (child.localName) {
    case 'sp':
    case 'cxnSp': {
      const isConnector = child.localName === 'cxnSp'
      const extracted = extractShapeOrTextBox(child, isConnector, ctx, groupFrames)
      if (extracted?.kind === 'textBox') {
        ctx.textBoxes.push(extracted.box)
      } else if (extracted?.kind === 'decoration') {
        ctx.decorations.push({
          decoration: extracted.decoration,
          blipFill: extracted.blipFill
        })
      }
      break
    }
    case 'grpSp': {
      const frame = extractGroupFrame(child)
      const nextFrames = frame ? [...groupFrames, frame] : groupFrames
      walkShapeTree(child, ctx, nextFrames)
      break
    }
    case 'pic': {
      const picInfo = extractPictureRef(child, ctx, groupFrames)
      if (picInfo) {
        ctx.pendingImages.push(picInfo)
      }
      break
    }
    case 'graphicFrame': {
      extractGraphicFrame(child, ctx, groupFrames)
      break
    }
    default:
      break
  }
}

function unwrapAlternateContent(node: XmlElement): readonly XmlElement[] {
  const choices = findChildren(node, 'Choice')
  const fallback = findChild(node, 'Fallback')

  for (const choice of choices) {
    const choiceChildren = findChildren(choice)
    if (choiceChildren.length === 0) continue
    const requires = (getAttr(choice, 'Requires') ?? '').trim()
    const tokens = requires.length > 0 ? requires.split(/\s+/) : []
    if (
      tokens.length > 0 &&
      tokens.every((prefix) => SUPPORTED_MC_REQUIRES.has(prefix.toLowerCase()))
    ) {
      return flattenAlternateChildren(choiceChildren)
    }
  }

  if (fallback) {
    const fbChildren = findChildren(fallback)
    if (fbChildren.length > 0) {
      return flattenAlternateChildren(fbChildren)
    }
  }

  for (const choice of choices) {
    const recognized = flattenAlternateChildren(findChildren(choice)).filter((el) =>
      RECOGNIZED_TREE_TAGS.has(el.localName)
    )
    if (recognized.length > 0) return recognized
  }

  return []
}

function flattenAlternateChildren(children: readonly XmlElement[]): readonly XmlElement[] {
  const out: XmlElement[] = []
  for (const child of children) {
    if (child.localName === 'AlternateContent') {
      for (const nested of unwrapAlternateContent(child)) {
        out.push(nested)
      }
    } else {
      out.push(child)
    }
  }
  return out
}

function extractGroupFrame(grpSp: XmlElement): GroupCoordinateFrame | null {
  const grpSpPr = findChild(grpSp, 'grpSpPr')
  const xfrm = grpSpPr ? findChild(grpSpPr, 'xfrm') : undefined
  if (!xfrm) return null

  const raw = parseRawEmuTransform(xfrm)
  if (!raw || (raw.width <= 0 && raw.height <= 0)) {
    return null
  }

  const chOff = findChild(xfrm, 'chOff')
  const chExt = findChild(xfrm, 'chExt')
  const chXRaw = chOff ? Number.parseInt(getAttr(chOff, 'x') ?? '', 10) : Number.NaN
  const chYRaw = chOff ? Number.parseInt(getAttr(chOff, 'y') ?? '', 10) : Number.NaN
  const chWRaw = chExt ? Number.parseInt(getAttr(chExt, 'cx') ?? '', 10) : Number.NaN
  const chHRaw = chExt ? Number.parseInt(getAttr(chExt, 'cy') ?? '', 10) : Number.NaN

  return {
    x: raw.x,
    y: raw.y,
    width: raw.width,
    height: raw.height,
    chX: Number.isFinite(chXRaw) ? chXRaw : 0,
    chY: Number.isFinite(chYRaw) ? chYRaw : 0,
    chWidth: Number.isFinite(chWRaw) && chWRaw > 0 ? chWRaw : raw.width,
    chHeight: Number.isFinite(chHRaw) && chHRaw > 0 ? chHRaw : raw.height,
    rotationDeg: raw.rotationDeg,
    flipH: raw.flipH,
    flipV: raw.flipV
  }
}

function parseRawEmuTransform(xfrm: XmlElement | undefined): RawEmuTransform | undefined {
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
    cxEmu < 0 ||
    cyEmu < 0 ||
    (cxEmu === 0 && cyEmu === 0)
  ) {
    return undefined
  }
  const rotRaw = Number.parseInt(getAttr(xfrm, 'rot') ?? '0', 10)
  const rotationDeg = Number.isFinite(rotRaw) ? Math.round((rotRaw / 60_000) * 100) / 100 : 0
  const flipH = isTruthyOoxmlBool(getAttr(xfrm, 'flipH'))
  const flipV = isTruthyOoxmlBool(getAttr(xfrm, 'flipV'))

  return {
    x: xEmu,
    y: yEmu,
    width: cxEmu,
    height: cyEmu,
    rotationDeg,
    flipH,
    flipV
  }
}

function applyGroupFrames(
  raw: RawEmuTransform | undefined,
  groupFrames: readonly GroupCoordinateFrame[]
): RawEmuTransform | undefined {
  if (!raw) return undefined
  if (groupFrames.length === 0) return raw

  let x = raw.x
  let y = raw.y
  let width = raw.width
  let height = raw.height
  let rotationDeg = raw.rotationDeg
  let flipH = raw.flipH
  let flipV = raw.flipV

  for (let i = groupFrames.length - 1; i >= 0; i -= 1) {
    const frame = groupFrames[i]
    if (!frame || frame.width <= 0 || frame.height <= 0) continue
    const sx = frame.chWidth > 0 ? frame.width / frame.chWidth : 1
    const sy = frame.chHeight > 0 ? frame.height / frame.chHeight : 1

    x = frame.x + (x - frame.chX) * sx
    y = frame.y + (y - frame.chY) * sy
    width *= sx
    height *= sy

    if (frame.flipH) {
      x = frame.x + frame.width - (x - frame.x + width)
      flipH = !flipH
    }
    if (frame.flipV) {
      y = frame.y + frame.height - (y - frame.y + height)
      flipV = !flipV
    }
    if (frame.rotationDeg !== 0) {
      const gcx = frame.x + frame.width / 2
      const gcy = frame.y + frame.height / 2
      const ccx = x + width / 2
      const ccy = y + height / 2
      const rad = (frame.rotationDeg * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      const dx = ccx - gcx
      const dy = ccy - gcy
      const rcx = gcx + dx * cos - dy * sin
      const rcy = gcy + dx * sin + dy * cos
      x = rcx - width / 2
      y = rcy - height / 2
      rotationDeg = Math.round(((rotationDeg + frame.rotationDeg) % 360) * 100) / 100
    }
  }

  return { x, y, width, height, rotationDeg, flipH, flipV }
}

function toSlideBounds(
  raw: RawEmuTransform | undefined,
  allowZeroAxis: boolean
): SlideBounds | undefined {
  if (!raw) return undefined
  if (!allowZeroAxis && (raw.width <= 0 || raw.height <= 0)) {
    return undefined
  }
  const width = allowZeroAxis
    ? Math.max(0, Math.round(raw.width / EMU_PER_PIXEL))
    : Math.max(1, Math.round(raw.width / EMU_PER_PIXEL))
  const height = allowZeroAxis
    ? Math.max(0, Math.round(raw.height / EMU_PER_PIXEL))
    : Math.max(1, Math.round(raw.height / EMU_PER_PIXEL))
  if (width === 0 && height === 0) {
    return undefined
  }
  return {
    x: Math.round(raw.x / EMU_PER_PIXEL),
    y: Math.round(raw.y / EMU_PER_PIXEL),
    width,
    height
  }
}

function extractPlaceholders(
  spTree: XmlElement,
  theme: ParsedTheme,
  colorMap: Readonly<Record<string, string>>
): ReadonlyMap<string, PlaceholderDefaults> {
  const map = new Map<string, PlaceholderDefaults>()
  for (const sp of findChildren(spTree, 'sp')) {
    const nvSpPr = findChild(sp, 'nvSpPr')
    const nvPr = nvSpPr ? findChild(nvSpPr, 'nvPr') : undefined
    const ph = nvPr ? findChild(nvPr, 'ph') : undefined
    if (!ph) continue

    const spPr = findChild(sp, 'spPr')
    const transform = parseRawEmuTransform(spPr ? findChild(spPr, 'xfrm') : undefined)
    const txBody = findChild(sp, 'txBody')
    const lstStyle = txBody ? findChild(txBody, 'lstStyle') : undefined
    const lvl1 = lstStyle ? findChild(lstStyle, 'lvl1pPr') : undefined
    const defRPr = lvl1 ? findChild(lvl1, 'defRPr') : undefined

    const szRaw = defRPr ? Number.parseInt(getAttr(defRPr, 'sz') ?? '', 10) : Number.NaN
    const defaultFontSizePx =
      Number.isFinite(szRaw) && szRaw > 0 ? Math.round((szRaw / 100) * (96 / 72)) : undefined
    const fill = resolveContainerFill(defRPr, theme, colorMap)
    const defaultColor = fill?.kind === 'solid' ? fill.color : undefined
    const defaultAlign = parseParagraphAlign(lvl1 ? getAttr(lvl1, 'algn') : undefined)
    const defaultBold = parseOptionalOoxmlBool(defRPr, 'b')

    const entry: PlaceholderDefaults = {
      ...(transform ? { transform } : {}),
      ...(defaultFontSizePx !== undefined ? { defaultFontSizePx } : {}),
      ...(defaultColor !== undefined ? { defaultColor } : {}),
      ...(defaultAlign !== undefined ? { defaultAlign } : {}),
      ...(defaultBold !== undefined ? { defaultBold } : {})
    }

    for (const key of buildPlaceholderKeys(ph)) {
      if (!map.has(key)) {
        map.set(key, entry)
      }
    }
  }
  return map
}

function buildPlaceholderKeys(ph: XmlElement): readonly string[] {
  const type = (getAttr(ph, 'type') ?? '').trim().toLowerCase()
  const idx = (getAttr(ph, 'idx') ?? '').trim().toLowerCase()
  const keys: string[] = []
  if (type.length > 0 && idx.length > 0) keys.push(`${type}:${idx}`)
  if (idx.length > 0) keys.push(`idx:${idx}`)
  if (type.length > 0) keys.push(`type:${type}`)
  return keys
}

function lookupPlaceholderDefaults(
  ph: XmlElement | undefined,
  primary?: ReadonlyMap<string, PlaceholderDefaults>,
  fallback?: ReadonlyMap<string, PlaceholderDefaults>
): PlaceholderDefaults | undefined {
  if (!ph) return undefined
  const keys = buildPlaceholderKeys(ph)
  if (keys.length === 0) return undefined
  for (const key of keys) {
    const hit = primary?.get(key)
    if (hit?.transform) return hit
  }
  for (const key of keys) {
    const hit = fallback?.get(key)
    if (hit?.transform) return hit
  }
  for (const key of keys) {
    const hit = primary?.get(key) ?? fallback?.get(key)
    if (hit) return hit
  }
  return undefined
}

function extractShapeOrTextBox(
  sp: XmlElement,
  isConnector: boolean,
  ctx: WalkShapeTreeContext,
  groupFrames: readonly GroupCoordinateFrame[]
):
  | { readonly kind: 'textBox'; readonly box: SlideTextBox }
  | {
      readonly kind: 'decoration'
      readonly decoration: SlideDecoration
      readonly blipFill?: { readonly rId: string; readonly mode: 'stretch' | 'tile' }
    }
  | null {
  const nvContainer = findChild(sp, isConnector ? 'nvCxnSpPr' : 'nvSpPr')
  const nvPr = nvContainer ? findChild(nvContainer, 'nvPr') : undefined
  const ph = nvPr ? findChild(nvPr, 'ph') : undefined
  if (ctx.skipPlaceholders && ph) {
    return null
  }

  const phType = (ph ? getAttr(ph, 'type') : undefined)?.toLowerCase() ?? ''
  if (phType === 'sldnum') {
    return null
  }

  const phDefaults = lookupPlaceholderDefaults(ph, ctx.placeholders, ctx.fallbackPlaceholders)
  const spPr = findChild(sp, 'spPr')
  const rawLocal = parseRawEmuTransform(spPr ? findChild(spPr, 'xfrm') : undefined)
  const rawTransform = applyGroupFrames(rawLocal ?? phDefaults?.transform, groupFrames)

  const prstGeom = spPr ? findChild(spPr, 'prstGeom') : undefined
  const prst = prstGeom ? getAttr(prstGeom, 'prst') : undefined
  const presetGeometry = prst ?? (isConnector ? 'line' : undefined)
  const isLine = isConnector || presetGeometry === 'line' || presetGeometry === 'straightConnector1'
  const bounds = toSlideBounds(rawTransform, isLine)

  const custGeom = spPr ? findChild(spPr, 'custGeom') : undefined
  const customPaths = custGeom
    ? parseCustomGeometry(
        custGeom,
        rawLocal?.width ?? rawTransform?.width ?? 0,
        rawLocal?.height ?? rawTransform?.height ?? 0,
        ctx.customPathBudget
      )
    : undefined
  const hasCustomPaths = Boolean(customPaths && customPaths.length > 0)

  let resolvedFill = resolveContainerFill(spPr, ctx.theme, ctx.colorMap)
  if (!resolvedFill && !isConnector) {
    resolvedFill = resolveStyleFillRef(sp, ctx.theme, ctx.colorMap)
  }
  const fill = resolvedFill?.kind === 'solid' ? resolvedFill.color : undefined
  const fillGradient = resolvedFill?.kind === 'gradient' ? resolvedFill.css : undefined
  const blipFill =
    resolvedFill?.kind === 'blip' ? { rId: resolvedFill.rId, mode: resolvedFill.mode } : undefined

  const resolvedStroke = resolveShapeStroke(spPr, sp, ctx.theme, ctx.colorMap, isConnector)
  const stroke = resolvedStroke?.color
  const strokeWidthPx =
    resolvedStroke && resolvedStroke.widthPx !== 1 ? resolvedStroke.widthPx : undefined
  const strokeDash =
    resolvedStroke && resolvedStroke.dash !== 'solid' ? resolvedStroke.dash : undefined

  const radiusPx = deriveRadiusPx(presetGeometry)
  const rotationDeg =
    rawTransform && rawTransform.rotationDeg !== 0 ? rawTransform.rotationDeg : undefined
  const flipH = rawTransform?.flipH ? true : undefined
  const flipV = rawTransform?.flipV ? true : undefined

  const cNvPr = nvContainer ? findChild(nvContainer, 'cNvPr') : undefined
  const rawId = cNvPr ? getAttr(cNvPr, 'id') : undefined

  const txBody = findChild(sp, 'txBody')
  const paragraphs = txBody ? extractParagraphs(txBody, ctx.theme, ctx.colorMap, phDefaults) : []

  if (paragraphs.length === 0) {
    const hasVisual = Boolean(fill || fillGradient || blipFill || stroke)
    if (bounds && hasVisual) {
      const zOrder = ctx.zCounter.next
      ctx.zCounter.next += 1
      const decorOrder = ctx.decorations.length + 1
      return {
        kind: 'decoration',
        decoration: {
          id: rawId ? `dec-${rawId}-${decorOrder}` : `dec-${decorOrder}`,
          bounds,
          ...(fill ? { fill } : {}),
          ...(fillGradient ? { fillGradient } : {}),
          ...(stroke ? { stroke } : {}),
          ...(strokeWidthPx !== undefined ? { strokeWidthPx } : {}),
          ...(strokeDash ? { strokeDash } : {}),
          ...(radiusPx !== undefined ? { radiusPx } : {}),
          ...(presetGeometry ? { presetGeometry } : {}),
          ...(hasCustomPaths ? { customPaths } : {}),
          ...(rotationDeg !== undefined ? { rotationDeg } : {}),
          ...(flipH ? { flipH } : {}),
          ...(flipV ? { flipV } : {}),
          zOrder
        },
        ...(blipFill ? { blipFill } : {})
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

  const bodyPr = txBody ? findChild(txBody, 'bodyPr') : undefined
  const verticalAlign = parseVerticalAlign(bodyPr ? getAttr(bodyPr, 'anchor') : undefined)
  const zOrder = ctx.zCounter.next
  ctx.zCounter.next += 1
  const textOrder = ctx.textBoxes.length + 1

  return {
    kind: 'textBox',
    box: {
      id: rawId ? `tx-${rawId}-${textOrder}` : `tx-${textOrder}`,
      kind,
      paragraphs,
      ...(bounds ? { bounds } : {}),
      ...(fill ? { fill } : {}),
      ...(fillGradient ? { fillGradient } : {}),
      ...(stroke ? { stroke } : {}),
      ...(strokeWidthPx !== undefined ? { strokeWidthPx } : {}),
      ...(strokeDash ? { strokeDash } : {}),
      ...(radiusPx !== undefined ? { radiusPx } : {}),
      ...(presetGeometry ? { presetGeometry } : {}),
      ...(hasCustomPaths ? { customPaths } : {}),
      ...(rotationDeg !== undefined ? { rotationDeg } : {}),
      ...(flipH ? { flipH } : {}),
      ...(flipV ? { flipV } : {}),
      ...(verticalAlign ? { verticalAlign } : {}),
      zOrder
    }
  }
}

function extractParagraphs(
  txBody: XmlElement,
  theme: ParsedTheme,
  colorMap: Readonly<Record<string, string>>,
  phDefaults?: PlaceholderDefaults
): SlideParagraph[] {
  const lstStyle = findChild(txBody, 'lstStyle')
  const paragraphs: SlideParagraph[] = []

  for (const pEl of findChildren(txBody, 'p')) {
    const pPr = findChild(pEl, 'pPr')
    const levelRaw = pPr ? getAttr(pPr, 'lvl') : undefined
    const parsedLevel = levelRaw !== undefined ? Number.parseInt(levelRaw, 10) : Number.NaN
    const level = Number.isFinite(parsedLevel) ? parsedLevel : undefined
    const lvlIndex = level !== undefined && level >= 0 && level <= 8 ? level + 1 : 1
    const lvlStyle = lstStyle ? findChild(lstStyle, `lvl${lvlIndex}pPr`) : undefined
    const defRPr =
      (pPr ? findChild(pPr, 'defRPr') : undefined) ??
      (lvlStyle ? findChild(lvlStyle, 'defRPr') : undefined)

    const align =
      parseParagraphAlign(pPr ? getAttr(pPr, 'algn') : undefined) ??
      parseParagraphAlign(lvlStyle ? getAttr(lvlStyle, 'algn') : undefined) ??
      phDefaults?.defaultAlign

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
        const bold =
          parseOptionalOoxmlBool(rPr, 'b') ??
          parseOptionalOoxmlBool(defRPr, 'b') ??
          phDefaults?.defaultBold ??
          false
        const italic =
          parseOptionalOoxmlBool(rPr, 'i') ?? parseOptionalOoxmlBool(defRPr, 'i') ?? false
        const uAttr =
          (rPr ? getAttr(rPr, 'u') : undefined) ?? (defRPr ? getAttr(defRPr, 'u') : undefined)
        const underline = Boolean(uAttr && uAttr !== 'none')

        const szStr =
          (rPr ? getAttr(rPr, 'sz') : undefined) ?? (defRPr ? getAttr(defRPr, 'sz') : undefined)
        const szRaw = szStr !== undefined ? Number.parseInt(szStr, 10) : Number.NaN
        const fontSizePx =
          Number.isFinite(szRaw) && szRaw > 0
            ? Math.round((szRaw / 100) * (96 / 72))
            : phDefaults?.defaultFontSizePx

        const runFill =
          resolveContainerFill(rPr, theme, colorMap) ??
          resolveContainerFill(defRPr, theme, colorMap)
        const color = runFill?.kind === 'solid' ? runFill.color : phDefaults?.defaultColor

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
        level,
        bullet: bullet || undefined,
        align
      })
    }
  }

  return paragraphs
}

function extractPictureRef(
  pic: XmlElement,
  ctx: WalkShapeTreeContext,
  groupFrames: readonly GroupCoordinateFrame[]
): PendingImageRef | null {
  const nvPicPr = findChild(pic, 'nvPicPr')
  const nvPr = nvPicPr ? findChild(nvPicPr, 'nvPr') : undefined
  const ph = nvPr ? findChild(nvPr, 'ph') : undefined
  if (ctx.skipPlaceholders && ph) {
    return null
  }

  const blipFill = findChild(pic, 'blipFill')
  const blip = blipFill ? findChild(blipFill, 'blip') : findDescendants(pic, 'blip')[0]
  if (!blip) {
    return null
  }
  const rId = getAttr(blip, 'r:embed') ?? getAttr(blip, 'embed')
  if (!rId) {
    return null
  }

  const cNvPr = nvPicPr ? findChild(nvPicPr, 'cNvPr') : undefined
  const descr = cNvPr ? getAttr(cNvPr, 'descr') : undefined
  const name = cNvPr ? getAttr(cNvPr, 'name') : undefined

  const phDefaults = lookupPlaceholderDefaults(ph, ctx.placeholders, ctx.fallbackPlaceholders)
  const spPr = findChild(pic, 'spPr')
  const rawLocal = parseRawEmuTransform(spPr ? findChild(spPr, 'xfrm') : undefined)
  const rawTransform = applyGroupFrames(rawLocal ?? phDefaults?.transform, groupFrames)
  const bounds = toSlideBounds(rawTransform, false)

  const zOrder = ctx.zCounter.next
  ctx.zCounter.next += 1

  return {
    rId,
    alt: descr?.trim() || name?.trim() || undefined,
    bounds,
    rotationDeg:
      rawTransform && rawTransform.rotationDeg !== 0 ? rawTransform.rotationDeg : undefined,
    flipH: rawTransform?.flipH ? true : undefined,
    flipV: rawTransform?.flipV ? true : undefined,
    zOrder
  }
}

function extractGraphicFrame(
  frame: XmlElement,
  ctx: WalkShapeTreeContext,
  groupFrames: readonly GroupCoordinateFrame[]
): void {
  const nvGraphicFramePr = findChild(frame, 'nvGraphicFramePr')
  const nvPr = nvGraphicFramePr ? findChild(nvGraphicFramePr, 'nvPr') : undefined
  const ph = nvPr ? findChild(nvPr, 'ph') : undefined
  if (ctx.skipPlaceholders && ph) {
    return
  }

  const graphic = findChild(frame, 'graphic')
  const graphicData = graphic ? findChild(graphic, 'graphicData') : undefined
  const uri = graphicData ? (getAttr(graphicData, 'uri') ?? '') : ''

  if (/diagram/i.test(uri) || findDescendants(frame, 'relIds').length > 0) {
    ctx.unsupportedSet.add('SmartArt')
  }
  if (/chart/i.test(uri) || findDescendants(frame, 'chart').length > 0) {
    ctx.unsupportedSet.add('Charts')
  }

  const phDefaults = lookupPlaceholderDefaults(ph, ctx.placeholders, ctx.fallbackPlaceholders)
  const rawLocal = parseRawEmuTransform(findChild(frame, 'xfrm'))
  const rawTransform = applyGroupFrames(rawLocal ?? phDefaults?.transform, groupFrames)
  const frameBounds = toSlideBounds(rawTransform, false)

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
      const zOrder = ctx.zCounter.next
      ctx.zCounter.next += 1
      ctx.tables.push({
        id: `tbl-${ctx.tables.length + 1}`,
        rows,
        bounds: frameBounds,
        zOrder
      })
    }
  }
}

async function loadSpeakerNotes(notesPath: string, archiveCtx: ArchiveContext): Promise<string> {
  const cacheKey = notesPath.toLowerCase()
  const cached = archiveCtx.notesCache.get(cacheKey)
  if (cached !== undefined) return cached

  const notesXmlStr = await archiveCtx.readTextEntry(notesPath)
  const notes = notesXmlStr !== null ? extractSpeakerNotes(parseXml(notesXmlStr)) : ''
  archiveCtx.notesCache.set(cacheKey, notes)
  return notes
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

function deriveRadiusPx(prst: string | undefined): number | undefined {
  switch (prst) {
    case 'roundRect':
    case 'round1Rect':
    case 'round2SameRect':
    case 'snip1Rect':
    case 'snip2SameRect':
      return 10
    case 'ellipse':
      return 999
    case 'rect':
      return 0
    default:
      return undefined
  }
}

function parseParagraphAlign(raw: string | undefined): SlideParagraph['align'] {
  switch (raw) {
    case 'ctr':
      return 'center'
    case 'r':
      return 'right'
    case 'l':
      return 'left'
    default:
      return undefined
  }
}

function parseVerticalAlign(raw: string | undefined): SlideTextBox['verticalAlign'] {
  switch (raw) {
    case 'ctr':
      return 'middle'
    case 'b':
      return 'bottom'
    case 't':
      return 'top'
    default:
      return undefined
  }
}

function findRelByTypeSuffix(
  rels: ReadonlyMap<string, OoxmlRelationship>,
  suffixLower: string
): OoxmlRelationship | undefined {
  for (const rel of rels.values()) {
    if (rel.type.toLowerCase().endsWith(suffixLower)) {
      return rel
    }
  }
  return undefined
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

  try {
    await entry.getData(writer, { useWebWorkers: false, signal })
  } catch (err: unknown) {
    if (err instanceof SlidesParseError || isAbortLikeError(err, signal)) {
      throw err
    }
    throw new SlidesParseError(
      'INVALID_ARCHIVE',
      `Failed to decompress PPTX entry "${entry.filename}": ${err instanceof Error ? err.message : String(err)}`,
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

function parseOptionalOoxmlBool(
  element: XmlElement | undefined,
  attr: string
): boolean | undefined {
  if (!element) return undefined
  const val = getAttr(element, attr)
  if (val === undefined) return undefined
  return val === '1' || val === 'true'
}

function isOoxmlEnabled(value: string | undefined): boolean {
  return value !== '0' && value !== 'false'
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

function isAbortLikeError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true
  }
  if (err instanceof Error && err.name === 'AbortError') {
    return true
  }
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    // Why: Narrowing unknown thrown DOMException-like objects across worker/node runtimes without DOM lib assumptions.
    (err as { readonly name?: unknown }).name === 'AbortError'
  )
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error('PPTX parsing was aborted.')
    error.name = 'AbortError'
    throw error
  }
}
