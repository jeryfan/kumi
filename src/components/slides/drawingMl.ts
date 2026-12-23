// Internal DrawingML theme, color map, fill, stroke, and custom geometry resolver (Worker-safe, zero React/DOM).
import {
  findChild,
  findChildren,
  findDescendants,
  getAttr,
  type XmlElement
} from '../viewer/xml.js'

export type ThemeColorKey =
  | 'dk1'
  | 'lt1'
  | 'dk2'
  | 'lt2'
  | 'accent1'
  | 'accent2'
  | 'accent3'
  | 'accent4'
  | 'accent5'
  | 'accent6'
  | 'hlink'
  | 'folHlink'

export type ThemeColorSlots = Readonly<Record<ThemeColorKey, string>>

export interface ParsedTheme {
  readonly colors: ThemeColorSlots
  readonly fillStyles: readonly XmlElement[]
  readonly bgFillStyles: readonly XmlElement[]
  readonly lnStyles: readonly XmlElement[]
}

export interface RgbaColor {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

export interface ResolveColorOptions {
  readonly themeColors?: ThemeColorSlots
  readonly colorMap?: Readonly<Record<string, string>>
  readonly placeholderColor?: string | null
}

export type ResolvedFill =
  | { readonly kind: 'none' }
  | { readonly kind: 'solid'; readonly color: string }
  | { readonly kind: 'gradient'; readonly css: string; readonly fallbackColor?: string }
  | { readonly kind: 'blip'; readonly rId: string; readonly mode: 'stretch' | 'tile' }

export interface ResolvedStroke {
  readonly color: string
  readonly widthPx: number
  readonly dash: 'solid' | 'dash' | 'dot'
}

export type SlideCustomPathFillMode =
  | 'norm'
  | 'none'
  | 'darken'
  | 'darkenLess'
  | 'lighten'
  | 'lightenLess'

export interface SlideCustomPath {
  readonly d: string
  readonly width: number
  readonly height: number
  readonly fillMode?: SlideCustomPathFillMode
  readonly stroke?: boolean
}

export interface CustomPathBudget {
  remainingCommands: number
}

const EMU_PER_PIXEL = 9525
const MAX_CUST_GEOM_PATHS = 64
const MAX_CUST_GEOM_COMMANDS_PER_PATH = 4_000
const HEX_6_RE = /^#?([0-9a-f]{6})$/i
const HEX_3_RE = /^#?([0-9a-f]{3})$/i

const THEME_COLOR_KEYS: readonly ThemeColorKey[] = [
  'dk1',
  'lt1',
  'dk2',
  'lt2',
  'accent1',
  'accent2',
  'accent3',
  'accent4',
  'accent5',
  'accent6',
  'hlink',
  'folHlink'
]

export const DEFAULT_THEME_COLORS: ThemeColorSlots = {
  dk1: '#000000',
  lt1: '#FFFFFF',
  dk2: '#44546A',
  lt2: '#E7E6E6',
  accent1: '#4472C4',
  accent2: '#ED7D31',
  accent3: '#A5A5A5',
  accent4: '#FFC000',
  accent5: '#5B9BD5',
  accent6: '#70AD47',
  hlink: '#0563C1',
  folHlink: '#954F72'
}

export const DEFAULT_SCHEME_COLOR_MAP: Readonly<Record<string, ThemeColorKey>> = {
  bg1: 'lt1',
  tx1: 'dk1',
  bg2: 'lt2',
  tx2: 'dk2',
  lt1: 'lt1',
  dk1: 'dk1',
  lt2: 'lt2',
  dk2: 'dk2',
  accent1: 'accent1',
  accent2: 'accent2',
  accent3: 'accent3',
  accent4: 'accent4',
  accent5: 'accent5',
  accent6: 'accent6',
  hlink: 'hlink',
  folHlink: 'folHlink'
}

export const DEFAULT_PARSED_THEME: ParsedTheme = {
  colors: DEFAULT_THEME_COLORS,
  fillStyles: [],
  bgFillStyles: [],
  lnStyles: []
}

const SCHEME_COLOR_LOWER_MAP: ReadonlyMap<string, ThemeColorKey> = new Map(
  Object.entries(DEFAULT_SCHEME_COLOR_MAP).map(([key, slot]) => [key.toLowerCase(), slot])
)

const COLOR_NODE_NAMES = new Set(['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr'])

const SYSTEM_COLOR_FALLBACKS: ReadonlyMap<string, string> = new Map([
  ['windowtext', '#000000'],
  ['window', '#FFFFFF'],
  ['btnface', '#F0F0F0'],
  ['btntext', '#000000'],
  ['highlight', '#0078D7'],
  ['highlighttext', '#FFFFFF'],
  ['graytext', '#6D6D6D'],
  ['windowframe', '#646464'],
  ['captiontext', '#000000'],
  ['menutext', '#000000'],
  ['infobk', '#FFFFE1'],
  ['infotext', '#000000']
])

const PRESET_COLORS: ReadonlyMap<string, string> = new Map([
  ['black', '#000000'],
  ['white', '#FFFFFF'],
  ['red', '#FF0000'],
  ['green', '#008000'],
  ['blue', '#0000FF'],
  ['yellow', '#FFFF00'],
  ['cyan', '#00FFFF'],
  ['magenta', '#FF00FF'],
  ['gray', '#808080'],
  ['grey', '#808080'],
  ['ltgray', '#D3D3D3'],
  ['dkgray', '#A9A9A9'],
  ['silver', '#C0C0C0'],
  ['orange', '#FFA500'],
  ['purple', '#800080'],
  ['navy', '#000080'],
  ['teal', '#008080'],
  ['maroon', '#800000'],
  ['olive', '#808000'],
  ['lime', '#00FF00'],
  ['aqua', '#00FFFF'],
  ['fuchsia', '#FF00FF'],
  ['dkblue', '#00008B'],
  ['dkgreen', '#006400'],
  ['dkred', '#8B0000'],
  ['ltblue', '#ADD8E6'],
  ['ltgreen', '#90EE90'],
  ['gold', '#FFD700'],
  ['coral', '#FF7F50'],
  ['crimson', '#DC143C'],
  ['indigo', '#4B0082'],
  ['ivory', '#FFFFF0'],
  ['khaki', '#F0E68C'],
  ['lavender', '#E6E6FA'],
  ['pink', '#FFC0CB'],
  ['plum', '#DDA0DD'],
  ['salmon', '#FA8072'],
  ['sienna', '#A0522D'],
  ['tan', '#D2B48C'],
  ['turquoise', '#40E0D0'],
  ['violet', '#EE82EE'],
  ['wheat', '#F5DEB3'],
  ['medblue', '#0000CD'],
  ['steelblue', '#4682B4'],
  ['slategray', '#708090']
])

const VALID_PATH_FILL_MODES = new Set<SlideCustomPathFillMode>([
  'norm',
  'none',
  'darken',
  'darkenLess',
  'lighten',
  'lightenLess'
])

/**
 * Parses `ppt/theme/theme*.xml` into its 12 color slots and `fmtScheme` fill/background/line style lists.
 */
export function parseThemeDocument(root: XmlElement | null): ParsedTheme {
  if (!root) {
    return DEFAULT_PARSED_THEME
  }
  const themeElements = findChild(root, 'themeElements') ?? root
  const clrScheme =
    findChild(themeElements, 'clrScheme') ?? findDescendants(themeElements, 'clrScheme')[0]

  const colors: Record<ThemeColorKey, string> = { ...DEFAULT_THEME_COLORS }
  if (clrScheme) {
    for (const key of THEME_COLOR_KEYS) {
      const slotEl = findChild(clrScheme, key)
      if (!slotEl) continue
      const colorChild = findDrawingMlColorChild(slotEl)
      const rgba = resolveDrawingMlColorRgba(colorChild, { themeColors: DEFAULT_THEME_COLORS })
      if (rgba && rgba.a > 0.001) {
        colors[key] = formatRgbHex(rgba.r, rgba.g, rgba.b)
      }
    }
  }

  const fmtScheme = findChild(themeElements, 'fmtScheme')
  const fillStyleLst = fmtScheme ? findChild(fmtScheme, 'fillStyleLst') : undefined
  const bgFillStyleLst = fmtScheme ? findChild(fmtScheme, 'bgFillStyleLst') : undefined
  const lnStyleLst = fmtScheme ? findChild(fmtScheme, 'lnStyleLst') : undefined

  return {
    colors,
    fillStyles: fillStyleLst ? findChildren(fillStyleLst) : [],
    bgFillStyles: bgFillStyleLst ? findChildren(bgFillStyleLst) : [],
    lnStyles: lnStyleLst ? findChildren(lnStyleLst) : []
  }
}

/**
 * Parses `p:clrMap` or `a:overrideClrMapping` into a null-prototype scheme-color lookup table.
 */
export function parseColorMap(
  element: XmlElement | undefined,
  fallback?: Readonly<Record<string, string>>
): Readonly<Record<string, string>> {
  // Why: Null-prototype map prevents prototype-key collisions when remapping untrusted XML scheme color names.
  const emptyMap = Object.create(null) as Record<string, string>
  const map = Object.assign(emptyMap, fallback ?? DEFAULT_SCHEME_COLOR_MAP)
  if (!element) {
    return map
  }
  for (const [key, value] of Object.entries(element.attributes)) {
    const colonIdx = key.indexOf(':')
    const localKey = colonIdx === -1 ? key : key.slice(colonIdx + 1)
    if (localKey.length > 0 && value.length > 0) {
      map[localKey] = value
    }
  }
  return map
}

/**
 * Finds the first DrawingML color child (`srgbClr`, `schemeClr`, `sysClr`, `prstClr`, `scrgbClr`) under `parent`.
 */
export function findDrawingMlColorChild(parent: XmlElement | undefined): XmlElement | undefined {
  if (!parent) return undefined
  for (const child of parent.children) {
    if (child.type === 'element' && COLOR_NODE_NAMES.has(child.localName)) {
      return child
    }
  }
  return undefined
}

/**
 * Resolves a DrawingML color node and its child transforms into a CSS `#RRGGBB` or `rgba(...)` string.
 */
export function resolveDrawingMlColor(
  node: XmlElement | undefined,
  options: ResolveColorOptions = {}
): string | undefined {
  const rgba = resolveDrawingMlColorRgba(node, options)
  return rgba ? formatRgbaCss(rgba) : undefined
}

/**
 * Resolves a DrawingML color node and its child transforms (`alpha`, `tint`, `shade`, `lumMod`, `lumOff`, etc.) into RGBA.
 */
export function resolveDrawingMlColorRgba(
  node: XmlElement | undefined,
  options: ResolveColorOptions = {}
): RgbaColor | undefined {
  if (!node) return undefined
  const themeColors = options.themeColors ?? DEFAULT_THEME_COLORS
  const base = resolveBaseRgba(node, themeColors, options.colorMap, options.placeholderColor)
  if (!base) return undefined
  return applyColorTransforms(base, findChildren(node))
}

/**
 * Resolves a scheme color key (e.g. `tx1`, `bg1`, `accent1`) through the active color map and theme palette.
 */
export function resolveSchemeColorKey(
  key: string,
  theme: ParsedTheme,
  colorMap?: Readonly<Record<string, string>>
): string | undefined {
  const slot = lookupSchemeColorSlot(key, colorMap)
  return slot ? theme.colors[slot] : undefined
}

/**
 * Resolves `noFill`, `blipFill`, `solidFill`, or `gradFill` from a DrawingML properties container (`bgPr`, `spPr`, `ln`, `rPr`).
 */
export function resolveContainerFill(
  container: XmlElement | undefined,
  theme: ParsedTheme,
  colorMap?: Readonly<Record<string, string>>,
  placeholderColor?: string | null
): ResolvedFill | null {
  if (!container) return null
  if (findChild(container, 'noFill')) {
    return { kind: 'none' }
  }

  const blipFill = findChild(container, 'blipFill')
  if (blipFill) {
    const resolvedBlip = resolveBlipFillElement(blipFill)
    if (resolvedBlip) return resolvedBlip
  }

  const solidFill = findChild(container, 'solidFill')
  if (solidFill) {
    const color = resolveDrawingMlColor(findDrawingMlColorChild(solidFill), {
      themeColors: theme.colors,
      colorMap,
      placeholderColor
    })
    if (color) {
      return { kind: 'solid', color }
    }
  }

  const gradFill = findChild(container, 'gradFill')
  if (gradFill) {
    return resolveGradientFillElement(gradFill, theme, colorMap, placeholderColor)
  }

  return null
}

/**
 * Resolves `<p:bgRef idx="...">` against the theme's `bgFillStyleLst` / `fillStyleLst` and color child.
 */
export function resolveBgRefFill(
  bgRef: XmlElement,
  theme: ParsedTheme,
  colorMap?: Readonly<Record<string, string>>
): ResolvedFill | null {
  const idx = Number.parseInt(getAttr(bgRef, 'idx') ?? '0', 10)
  const phColor = resolveDrawingMlColor(findDrawingMlColorChild(bgRef), {
    themeColors: theme.colors,
    colorMap
  })

  const styleEl = lookupThemeFillStyle(idx, theme)
  if (styleEl) {
    const resolved = resolveFillElement(styleEl, theme, colorMap, phColor ?? null)
    if (resolved) return resolved
  }

  return phColor ? { kind: 'solid', color: phColor } : null
}

/**
 * Resolves `<p:style><a:fillRef idx="...">` fallback fill when `spPr` specifies neither a fill nor `<a:noFill/>`.
 */
export function resolveStyleFillRef(
  sp: XmlElement,
  theme: ParsedTheme,
  colorMap?: Readonly<Record<string, string>>
): ResolvedFill | null {
  const style = findChild(sp, 'style')
  const fillRef = style ? findChild(style, 'fillRef') : undefined
  if (!fillRef) return null

  const idx = Number.parseInt(getAttr(fillRef, 'idx') ?? '0', 10)
  if (!Number.isFinite(idx) || idx <= 0) {
    return null
  }

  const phColor = resolveDrawingMlColor(findDrawingMlColorChild(fillRef), {
    themeColors: theme.colors,
    colorMap
  })

  const styleEl = lookupThemeFillStyle(idx, theme)
  if (styleEl) {
    const resolved = resolveFillElement(styleEl, theme, colorMap, phColor ?? null)
    if (resolved) return resolved
  }

  return phColor ? { kind: 'solid', color: phColor } : null
}

/**
 * Resolves shape stroke from `spPr/a:ln` (respecting explicit `<a:noFill/>`) with `p:style/a:lnRef` fallback.
 */
export function resolveShapeStroke(
  spPr: XmlElement | undefined,
  sp: XmlElement,
  theme: ParsedTheme,
  colorMap: Readonly<Record<string, string>> | undefined,
  isConnector: boolean
): ResolvedStroke | null {
  const ln = spPr ? findChild(spPr, 'ln') : undefined
  if (ln) {
    if (findChild(ln, 'noFill')) {
      return null
    }
    const lnFill = resolveContainerFill(ln, theme, colorMap)
    if (lnFill && lnFill.kind !== 'none') {
      const color =
        lnFill.kind === 'solid'
          ? lnFill.color
          : lnFill.kind === 'gradient'
            ? (lnFill.fallbackColor ?? theme.colors.dk1)
            : theme.colors.dk1
      return buildStrokeFromLn(ln, color, isConnector ? 1.5 : 1)
    }
  }

  const style = findChild(sp, 'style')
  const lnRef = style ? findChild(style, 'lnRef') : undefined
  if (lnRef) {
    const idx = Number.parseInt(getAttr(lnRef, 'idx') ?? '0', 10)
    if (Number.isFinite(idx) && idx > 0) {
      const phColor = resolveDrawingMlColor(findDrawingMlColorChild(lnRef), {
        themeColors: theme.colors,
        colorMap
      })
      const themeLn = theme.lnStyles[idx - 1]
      if (themeLn && !findChild(themeLn, 'noFill')) {
        const themeFill = resolveContainerFill(themeLn, theme, colorMap, phColor ?? null)
        const resolvedColor =
          themeFill?.kind === 'solid'
            ? themeFill.color
            : themeFill?.kind === 'gradient'
              ? (themeFill.fallbackColor ?? phColor)
              : phColor
        if (resolvedColor) {
          return buildStrokeFromLn(themeLn, resolvedColor, isConnector ? 1.5 : 1)
        }
      }
      if (phColor) {
        return { color: phColor, widthPx: isConnector ? 1.5 : 1, dash: 'solid' }
      }
    }
  }

  if (isConnector) {
    const fallback = resolveSchemeColorKey('tx1', theme, colorMap) ?? theme.colors.dk1
    return { color: fallback, widthPx: 1.5, dash: 'solid' }
  }

  return null
}

/**
 * Parses `<a:custGeom><a:pathLst>` into bounded SVG paths with exact path coordinate dimensions.
 */
export function parseCustomGeometry(
  custGeom: XmlElement,
  fallbackWidthEmu: number,
  fallbackHeightEmu: number,
  budget: CustomPathBudget
): readonly SlideCustomPath[] {
  const pathLst = findChild(custGeom, 'pathLst')
  if (!pathLst || budget.remainingCommands <= 0) {
    return []
  }

  const pathElements = findChildren(pathLst, 'path')
  const results: SlideCustomPath[] = []

  for (let pIdx = 0; pIdx < pathElements.length && pIdx < MAX_CUST_GEOM_PATHS; pIdx += 1) {
    if (budget.remainingCommands <= 0) break
    const pathEl = pathElements[pIdx]
    if (!pathEl) continue

    const parsed = parseSingleCustomPath(pathEl, fallbackWidthEmu, fallbackHeightEmu, budget)
    if (parsed) {
      results.push(parsed)
    }
  }

  return results
}

function parseSingleCustomPath(
  pathEl: XmlElement,
  fallbackWidthEmu: number,
  fallbackHeightEmu: number,
  budget: CustomPathBudget
): SlideCustomPath | null {
  const rawW = Number.parseFloat(getAttr(pathEl, 'w') ?? '')
  const rawH = Number.parseFloat(getAttr(pathEl, 'h') ?? '')
  const hasExplicitW = Number.isFinite(rawW) && rawW > 0
  const hasExplicitH = Number.isFinite(rawH) && rawH > 0
  const coordW = hasExplicitW ? rawW : fallbackWidthEmu > 0 ? fallbackWidthEmu : 1
  const coordH = hasExplicitH ? rawH : fallbackHeightEmu > 0 ? fallbackHeightEmu : 1

  const commands = findChildren(pathEl)
  const segments: string[] = []
  let curX = 0
  let curY = 0
  let startX = 0
  let startY = 0
  let maxCoordX = 0
  let maxCoordY = 0
  let pathCmdCount = 0

  const trackPoint = (x: number, y: number) => {
    if (x > maxCoordX) maxCoordX = x
    if (y > maxCoordY) maxCoordY = y
  }

  for (const cmd of commands) {
    if (pathCmdCount >= MAX_CUST_GEOM_COMMANDS_PER_PATH || budget.remainingCommands <= 0) {
      break
    }

    switch (cmd.localName) {
      case 'moveTo': {
        const pt = findChild(cmd, 'pt')
        const x = parsePathCoord(pt ? getAttr(pt, 'x') : undefined, coordW, coordH)
        const y = parsePathCoord(pt ? getAttr(pt, 'y') : undefined, coordW, coordH)
        if (x === undefined || y === undefined) continue
        segments.push(`M${formatSvgNum(x)} ${formatSvgNum(y)}`)
        curX = x
        curY = y
        startX = x
        startY = y
        trackPoint(x, y)
        pathCmdCount += 1
        budget.remainingCommands -= 1
        break
      }
      case 'lnTo': {
        const pt = findChild(cmd, 'pt')
        const x = parsePathCoord(pt ? getAttr(pt, 'x') : undefined, coordW, coordH)
        const y = parsePathCoord(pt ? getAttr(pt, 'y') : undefined, coordW, coordH)
        if (x === undefined || y === undefined) continue
        segments.push(`L${formatSvgNum(x)} ${formatSvgNum(y)}`)
        curX = x
        curY = y
        trackPoint(x, y)
        pathCmdCount += 1
        budget.remainingCommands -= 1
        break
      }
      case 'cubicBezTo': {
        const pts = findChildren(cmd, 'pt')
        if (pts.length < 3) continue
        const x1 = parsePathCoord(pts[0] ? getAttr(pts[0], 'x') : undefined, coordW, coordH)
        const y1 = parsePathCoord(pts[0] ? getAttr(pts[0], 'y') : undefined, coordW, coordH)
        const x2 = parsePathCoord(pts[1] ? getAttr(pts[1], 'x') : undefined, coordW, coordH)
        const y2 = parsePathCoord(pts[1] ? getAttr(pts[1], 'y') : undefined, coordW, coordH)
        const x3 = parsePathCoord(pts[2] ? getAttr(pts[2], 'x') : undefined, coordW, coordH)
        const y3 = parsePathCoord(pts[2] ? getAttr(pts[2], 'y') : undefined, coordW, coordH)
        if (
          x1 === undefined ||
          y1 === undefined ||
          x2 === undefined ||
          y2 === undefined ||
          x3 === undefined ||
          y3 === undefined
        ) {
          continue
        }
        segments.push(
          `C${formatSvgNum(x1)} ${formatSvgNum(y1)} ${formatSvgNum(x2)} ${formatSvgNum(y2)} ${formatSvgNum(x3)} ${formatSvgNum(y3)}`
        )
        curX = x3
        curY = y3
        trackPoint(x1, y1)
        trackPoint(x2, y2)
        trackPoint(x3, y3)
        pathCmdCount += 1
        budget.remainingCommands -= 1
        break
      }
      case 'quadBezTo': {
        const pts = findChildren(cmd, 'pt')
        if (pts.length < 2) continue
        const x1 = parsePathCoord(pts[0] ? getAttr(pts[0], 'x') : undefined, coordW, coordH)
        const y1 = parsePathCoord(pts[0] ? getAttr(pts[0], 'y') : undefined, coordW, coordH)
        const x2 = parsePathCoord(pts[1] ? getAttr(pts[1], 'x') : undefined, coordW, coordH)
        const y2 = parsePathCoord(pts[1] ? getAttr(pts[1], 'y') : undefined, coordW, coordH)
        if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) {
          continue
        }
        segments.push(
          `Q${formatSvgNum(x1)} ${formatSvgNum(y1)} ${formatSvgNum(x2)} ${formatSvgNum(y2)}`
        )
        curX = x2
        curY = y2
        trackPoint(x1, y1)
        trackPoint(x2, y2)
        pathCmdCount += 1
        budget.remainingCommands -= 1
        break
      }
      case 'arcTo': {
        const wR = parsePathCoord(getAttr(cmd, 'wR'), coordW, coordH)
        const hR = parsePathCoord(getAttr(cmd, 'hR'), coordW, coordH)
        const stAngRaw = Number.parseFloat(getAttr(cmd, 'stAng') ?? '')
        const swAngRaw = Number.parseFloat(getAttr(cmd, 'swAng') ?? '')
        if (
          wR === undefined ||
          hR === undefined ||
          wR <= 0 ||
          hR <= 0 ||
          !Number.isFinite(stAngRaw) ||
          !Number.isFinite(swAngRaw)
        ) {
          continue
        }
        const arc = convertOoxmlArcToSvg(curX, curY, wR, hR, stAngRaw, swAngRaw)
        if (arc) {
          segments.push(arc.command)
          curX = arc.endX
          curY = arc.endY
          trackPoint(curX, curY)
          pathCmdCount += 1
          budget.remainingCommands -= 1
        }
        break
      }
      case 'close': {
        segments.push('Z')
        curX = startX
        curY = startY
        pathCmdCount += 1
        budget.remainingCommands -= 1
        break
      }
      default:
        break
    }
  }

  if (segments.length === 0) {
    return null
  }

  const finalW = hasExplicitW
    ? rawW
    : fallbackWidthEmu > 0
      ? fallbackWidthEmu
      : Math.max(1, maxCoordX)
  const finalH = hasExplicitH
    ? rawH
    : fallbackHeightEmu > 0
      ? fallbackHeightEmu
      : Math.max(1, maxCoordY)

  const rawFillMode = getAttr(pathEl, 'fill')
  const fillMode =
    rawFillMode && isValidPathFillMode(rawFillMode) && rawFillMode !== 'norm'
      ? rawFillMode
      : undefined
  const strokeAttr = getAttr(pathEl, 'stroke')
  const strokeDisabled = strokeAttr === '0' || strokeAttr === 'false'

  return {
    d: segments.join(' '),
    width: finalW,
    height: finalH,
    ...(fillMode ? { fillMode } : {}),
    ...(strokeDisabled ? { stroke: false } : {})
  }
}

function convertOoxmlArcToSvg(
  curX: number,
  curY: number,
  rx: number,
  ry: number,
  stAng60k: number,
  swAng60k: number
): { readonly command: string; readonly endX: number; readonly endY: number } | null {
  if (swAng60k === 0) return null
  const stRad = (stAng60k / 60_000) * (Math.PI / 180)
  const swRad = (swAng60k / 60_000) * (Math.PI / 180)
  const t1 = Math.atan2(rx * Math.sin(stRad), ry * Math.cos(stRad))
  const cx = curX - rx * Math.cos(t1)
  const cy = curY - ry * Math.sin(t1)
  const sweep = swRad >= 0 ? 1 : 0

  if (Math.abs(swRad) >= Math.PI * 2 - 1e-4) {
    const midRad = stRad + (swRad >= 0 ? Math.PI : -Math.PI)
    const tMid = Math.atan2(rx * Math.sin(midRad), ry * Math.cos(midRad))
    const midX = cx + rx * Math.cos(tMid)
    const midY = cy + ry * Math.sin(tMid)
    const rxStr = formatSvgNum(rx)
    const ryStr = formatSvgNum(ry)
    return {
      command: `A${rxStr} ${ryStr} 0 0 ${sweep} ${formatSvgNum(midX)} ${formatSvgNum(midY)} A${rxStr} ${ryStr} 0 0 ${sweep} ${formatSvgNum(curX)} ${formatSvgNum(curY)}`,
      endX: curX,
      endY: curY
    }
  }

  const endRad = stRad + swRad
  const t2 = Math.atan2(rx * Math.sin(endRad), ry * Math.cos(endRad))
  const endX = cx + rx * Math.cos(t2)
  const endY = cy + ry * Math.sin(t2)
  const largeArc = Math.abs(swRad) > Math.PI ? 1 : 0

  return {
    command: `A${formatSvgNum(rx)} ${formatSvgNum(ry)} 0 ${largeArc} ${sweep} ${formatSvgNum(endX)} ${formatSvgNum(endY)}`,
    endX,
    endY
  }
}

function parsePathCoord(raw: string | undefined, w: number, h: number): number | undefined {
  if (raw === undefined) return undefined
  const trimmed = raw.trim()
  if (trimmed.length === 0) return undefined
  const num = Number(trimmed)
  if (Number.isFinite(num)) return num
  switch (trimmed) {
    case 'l':
    case 't':
      return 0
    case 'r':
    case 'w':
      return w
    case 'b':
    case 'h':
      return h
    case 'wd2':
    case 'hc':
      return w / 2
    case 'hd2':
    case 'vc':
      return h / 2
    default:
      return undefined
  }
}

function formatSvgNum(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

function isValidPathFillMode(val: string): val is SlideCustomPathFillMode {
  // Why: Set.has requires narrowing string to SlideCustomPathFillMode to satisfy strict TypeScript.
  return VALID_PATH_FILL_MODES.has(val as SlideCustomPathFillMode)
}

function lookupThemeFillStyle(idx: number, theme: ParsedTheme): XmlElement | undefined {
  if (!Number.isFinite(idx) || idx <= 0) return undefined
  if (idx >= 1001) {
    return theme.bgFillStyles[idx - 1001]
  }
  return theme.fillStyles[idx - 1]
}

function resolveFillElement(
  el: XmlElement,
  theme: ParsedTheme,
  colorMap: Readonly<Record<string, string>> | undefined,
  placeholderColor: string | null
): ResolvedFill | null {
  switch (el.localName) {
    case 'noFill':
      return { kind: 'none' }
    case 'blipFill':
      return resolveBlipFillElement(el)
    case 'solidFill': {
      const color = resolveDrawingMlColor(findDrawingMlColorChild(el), {
        themeColors: theme.colors,
        colorMap,
        placeholderColor
      })
      return color ? { kind: 'solid', color } : null
    }
    case 'gradFill':
      return resolveGradientFillElement(el, theme, colorMap, placeholderColor)
    default:
      return null
  }
}

function resolveBlipFillElement(blipFill: XmlElement): ResolvedFill | null {
  const blip = findChild(blipFill, 'blip')
  const rId = blip ? (getAttr(blip, 'r:embed') ?? getAttr(blip, 'embed')) : undefined
  if (!rId) return null
  return {
    kind: 'blip',
    rId,
    mode: findChild(blipFill, 'tile') ? 'tile' : 'stretch'
  }
}

function resolveGradientFillElement(
  gradFill: XmlElement,
  theme: ParsedTheme,
  colorMap: Readonly<Record<string, string>> | undefined,
  placeholderColor?: string | null
): ResolvedFill | null {
  const gsLst = findChild(gradFill, 'gsLst')
  if (!gsLst) return null
  const gsNodes = findChildren(gsLst, 'gs')
  if (gsNodes.length === 0) return null

  const stops: Array<{ readonly offset: number; readonly color: string }> = []
  for (const gs of gsNodes) {
    const posRaw = Number.parseInt(getAttr(gs, 'pos') ?? '0', 10)
    const offset = Number.isFinite(posRaw) ? clamp01(posRaw / 100_000) : 0
    const color = resolveDrawingMlColor(findDrawingMlColorChild(gs), {
      themeColors: theme.colors,
      colorMap,
      placeholderColor
    })
    if (color) {
      stops.push({ offset, color })
    }
  }
  if (stops.length === 0) return null
  stops.sort((a, b) => a.offset - b.offset)

  const stopListCss = stops
    .map((stop) => `${stop.color} ${Math.round(stop.offset * 1000) / 10}%`)
    .join(', ')
  const fallbackColor = stops[0]?.color

  const linNode = findChild(gradFill, 'lin')
  const pathNode = findChild(gradFill, 'path')
  if (pathNode && !linNode) {
    return {
      kind: 'gradient',
      css: `radial-gradient(circle, ${stopListCss})`,
      fallbackColor
    }
  }

  const angRaw = Number.parseInt((linNode ? getAttr(linNode, 'ang') : undefined) ?? '0', 10)
  const ooxmlDeg = Number.isFinite(angRaw) ? angRaw / 60_000 : 0
  const cssAngle = Math.round(((((ooxmlDeg + 90) % 360) + 360) % 360) * 100) / 100

  return {
    kind: 'gradient',
    css: `linear-gradient(${cssAngle}deg, ${stopListCss})`,
    fallbackColor
  }
}

function buildStrokeFromLn(ln: XmlElement, color: string, defaultWidthPx: number): ResolvedStroke {
  const wRaw = Number.parseInt(getAttr(ln, 'w') ?? '', 10)
  const widthPx =
    Number.isFinite(wRaw) && wRaw > 0
      ? Math.max(0.75, Math.round((wRaw / EMU_PER_PIXEL) * 100) / 100)
      : defaultWidthPx
  const prstDash = findChild(ln, 'prstDash')
  const dashVal = (prstDash ? getAttr(prstDash, 'val') : undefined) ?? 'solid'
  const dash: ResolvedStroke['dash'] = dashVal.includes('dot')
    ? 'dot'
    : dashVal.includes('dash')
      ? 'dash'
      : 'solid'

  return { color, widthPx, dash }
}

const RGBA_FUNC_RE =
  /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([0-9]*\.?[0-9]+))?\s*\)$/i

function resolveBaseRgba(
  node: XmlElement,
  themeColors: ThemeColorSlots,
  colorMap?: Readonly<Record<string, string>>,
  placeholderColor?: string | null
): RgbaColor | null {
  switch (node.localName) {
    case 'srgbClr':
      return parseHexToRgba(getAttr(node, 'val') ?? '')
    case 'sysClr': {
      const lastClr = parseHexToRgba(getAttr(node, 'lastClr') ?? '')
      if (lastClr) return lastClr
      const sysVal = (getAttr(node, 'val') ?? '').trim().toLowerCase()
      return parseHexToRgba(SYSTEM_COLOR_FALLBACKS.get(sysVal) ?? '#000000')
    }
    case 'schemeClr': {
      const val = (getAttr(node, 'val') ?? '').trim()
      if (val.length === 0) return null
      if (val === 'phClr') {
        return parseCssColorToRgba(placeholderColor) ?? parseHexToRgba(themeColors.accent1)
      }
      const mapped = lookupSchemeColorSlot(val, colorMap)
      return mapped ? parseHexToRgba(themeColors[mapped]) : null
    }
    case 'prstClr': {
      const val = (getAttr(node, 'val') ?? '').trim().toLowerCase()
      const hex = val.length > 0 ? PRESET_COLORS.get(val) : undefined
      return hex ? parseHexToRgba(hex) : null
    }
    case 'scrgbClr': {
      const rPct = Number.parseFloat(getAttr(node, 'r') ?? '0') / 100_000
      const gPct = Number.parseFloat(getAttr(node, 'g') ?? '0') / 100_000
      const bPct = Number.parseFloat(getAttr(node, 'b') ?? '0') / 100_000
      if (!Number.isFinite(rPct) || !Number.isFinite(gPct) || !Number.isFinite(bPct)) {
        return null
      }
      return {
        r: clampByte(clamp01(rPct) * 255),
        g: clampByte(clamp01(gPct) * 255),
        b: clampByte(clamp01(bPct) * 255),
        a: 1
      }
    }
    default:
      return null
  }
}

function parseCssColorToRgba(raw: string | null | undefined): RgbaColor | null {
  if (!raw) return null
  const hex = parseHexToRgba(raw)
  if (hex) return hex
  const match = RGBA_FUNC_RE.exec(raw.trim())
  if (!match) return null
  const r = Number.parseInt(match[1] ?? '0', 10)
  const g = Number.parseInt(match[2] ?? '0', 10)
  const b = Number.parseInt(match[3] ?? '0', 10)
  const a = match[4] !== undefined ? Number.parseFloat(match[4]) : 1
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a)) {
    return null
  }
  return { r: clampByte(r), g: clampByte(g), b: clampByte(b), a: clamp01(a) }
}

function applyColorTransforms(base: RgbaColor, transforms: readonly XmlElement[]): RgbaColor {
  let r = base.r
  let g = base.g
  let b = base.b
  let a = base.a

  for (const tf of transforms) {
    const rawVal = Number.parseFloat(getAttr(tf, 'val') ?? '')
    if (!Number.isFinite(rawVal)) continue
    const factor = rawVal / 100_000

    switch (tf.localName) {
      case 'lumMod': {
        const hsl = rgbToHsl(r, g, b)
        const next = hslToRgb(hsl.h, hsl.s, clamp01(hsl.l * factor))
        r = next.r
        g = next.g
        b = next.b
        break
      }
      case 'lumOff': {
        const hsl = rgbToHsl(r, g, b)
        const next = hslToRgb(hsl.h, hsl.s, clamp01(hsl.l + factor))
        r = next.r
        g = next.g
        b = next.b
        break
      }
      case 'satMod': {
        const hsl = rgbToHsl(r, g, b)
        const next = hslToRgb(hsl.h, clamp01(hsl.s * factor), hsl.l)
        r = next.r
        g = next.g
        b = next.b
        break
      }
      case 'satOff': {
        const hsl = rgbToHsl(r, g, b)
        const next = hslToRgb(hsl.h, clamp01(hsl.s + factor), hsl.l)
        r = next.r
        g = next.g
        b = next.b
        break
      }
      case 'tint': {
        const t = clamp01(factor)
        r = clampByte(r * t + 255 * (1 - t))
        g = clampByte(g * t + 255 * (1 - t))
        b = clampByte(b * t + 255 * (1 - t))
        break
      }
      case 'shade': {
        const s = clamp01(factor)
        r = clampByte(r * s)
        g = clampByte(g * s)
        b = clampByte(b * s)
        break
      }
      case 'alpha': {
        a = clamp01(factor)
        break
      }
      case 'alphaMod': {
        a = clamp01(a * factor)
        break
      }
      case 'alphaOff': {
        a = clamp01(a + factor)
        break
      }
      default:
        break
    }
  }

  return { r, g, b, a }
}

function isThemeColorKey(key: string): key is ThemeColorKey {
  return Object.hasOwn(DEFAULT_THEME_COLORS, key)
}

function lookupSchemeColorSlot(
  val: string,
  colorMap?: Readonly<Record<string, string>>
): ThemeColorKey | null {
  if (colorMap && Object.hasOwn(colorMap, val)) {
    const mapped = colorMap[val]
    if (mapped && isThemeColorKey(mapped)) return mapped
  }
  if (isThemeColorKey(val)) return val
  return SCHEME_COLOR_LOWER_MAP.get(val.toLowerCase()) ?? null
}

function normalizeHexColor(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null
  const trimmed = raw.trim()
  const match6 = HEX_6_RE.exec(trimmed)
  if (match6?.[1]) return `#${match6[1].toUpperCase()}`
  const match3 = HEX_3_RE.exec(trimmed)
  if (match3?.[1]) {
    const chars = match3[1].toUpperCase()
    const r = chars[0] ?? '0'
    const g = chars[1] ?? '0'
    const b = chars[2] ?? '0'
    return `#${r}${r}${g}${g}${b}${b}`
  }
  return null
}

function parseHexToRgba(hex: string): RgbaColor | null {
  const normalized = normalizeHexColor(hex)
  if (!normalized) return null
  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
    a: 1
  }
}

function byteToHex(value: number): string {
  return clampByte(value).toString(16).padStart(2, '0').toUpperCase()
}

function formatRgbHex(r: number, g: number, b: number): string {
  return `#${byteToHex(r)}${byteToHex(g)}${byteToHex(b)}`
}

function formatRgbaCss(rgba: RgbaColor): string {
  const r = clampByte(rgba.r)
  const g = clampByte(rgba.g)
  const b = clampByte(rgba.b)
  if (rgba.a >= 0.999) return formatRgbHex(r, g, b)
  const alpha = Math.round(clamp01(rgba.a) * 1000) / 1000
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function rgbToHsl(
  r255: number,
  g255: number,
  b255: number
): { readonly h: number; readonly s: number; readonly l: number } {
  const r = clamp01(r255 / 255)
  const g = clamp01(g255 / 255)
  const b = clamp01(b255 / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const delta = max - min
  if (delta === 0) return { h: 0, s: 0, l }

  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min)
  let h = 0
  if (max === r) {
    h = (g - b) / delta + (g < b ? 6 : 0)
  } else if (max === g) {
    h = (b - r) / delta + 2
  } else {
    h = (r - g) / delta + 4
  }
  return { h: h / 6, s, l }
}

function hslToRgb(
  h: number,
  s: number,
  l: number
): { readonly r: number; readonly g: number; readonly b: number } {
  if (s === 0) {
    const gray = clampByte(l * 255)
    return { r: gray, g: gray, b: gray }
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return {
    r: clampByte(hueToChannel(p, q, h + 1 / 3) * 255),
    g: clampByte(hueToChannel(p, q, h) * 255),
    b: clampByte(hueToChannel(p, q, h - 1 / 3) * 255)
  }
}

function hueToChannel(p: number, q: number, tRaw: number): number {
  let t = tRaw
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(255, Math.max(0, Math.round(value)))
}
