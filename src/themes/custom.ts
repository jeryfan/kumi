// Pure, server-safe custom theme token derivation and custom preset builder with WCAG luminance contrast for @jeryfan/kumi/themes (L0).
import { KUMI_THEME_PRESETS, type KumiThemeMode, type KumiThemePresetId } from './presets.js'
import type { KumiThemeOverrides } from './tokens.js'

export type KumiRadiusPreset = 'sharp' | 'default' | 'round'

export interface KumiCustomThemeOptions {
  /** Target color mode used for hover alpha, elevation direction, and ink polarity safeguards. Defaults to `'light'`. */
  readonly mode?: KumiThemeMode
  /** Brand / interactive accent hex color (`#rgb` or `#rrggbb`). Derives `accent`, WCAG AA `accentFg`, `ring`, and `surfaceHover`. */
  readonly accent?: string
  /** Canvas background hex color (`#rgb` or `#rrggbb`). Derives `bg`, elevated `surface`, `surfaceSubtle`, and `border` tokens. */
  readonly bg?: string
  /** Elevated card / panel surface hex color (`#rgb` or `#rrggbb`). Derives `surface`, `surfaceSubtle`, and `border` tokens. */
  readonly surface?: string
  /** Focus / docking indicator hex color (`#rgb` or `#rrggbb`). Overrides the default accent-derived `ring`. */
  readonly ring?: string
  /** Corner radius profile mapped to `--kumi-radius-sm/md/lg`. `'default'` omits radius overrides. */
  readonly radius?: KumiRadiusPreset
}

export interface KumiThemePresetModeOptions {
  readonly accent?: string
  readonly bg?: string
  readonly surface?: string
  readonly ring?: string
  readonly radius?: KumiRadiusPreset
  /** Optional low-level `--kumi-*` token overrides applied on top of derived tokens for this mode. */
  readonly tokens?: KumiThemeOverrides
}

export interface KumiCustomThemePreset<TId extends string = string> {
  readonly id: TId
  readonly name: string
  readonly tagline: string
  /** Four signature palette colors (canvas -> subtle/surface -> ring -> accent) for swatch UIs. */
  readonly swatches: readonly [string, string, string, string]
  /** Soft ambient CSS gradients for hero/shell surfaces without affecting reading contrast. */
  readonly backdrop: {
    readonly light: string
    readonly dark: string
  }
  readonly light: KumiThemeOverrides
  readonly dark: KumiThemeOverrides
}

export interface KumiCreateThemePresetOptions<TId extends string = string> {
  /** Unique identifier for this custom theme preset (e.g. `'acme-brand'`). */
  readonly id: TId
  /** Human-readable display name shown in theme switchers. */
  readonly name: string
  /** Optional short description for swatch cards or docs. */
  readonly tagline?: string
  /** Optional built-in preset ID or existing custom preset object to inherit light/dark palettes from. */
  readonly extends?: KumiThemePresetId | KumiCustomThemePreset<string>
  /** Shared brand accent hex applied to both modes unless overridden inside `light` or `dark`. */
  readonly accent?: string
  /** Shared focus ring hex applied to both modes unless overridden inside `light` or `dark`. */
  readonly ring?: string
  /** Shared corner radius profile applied to both modes unless overridden inside `light` or `dark`. */
  readonly radius?: KumiRadiusPreset
  /** Light-mode color/radius overrides and optional raw token overrides. */
  readonly light?: KumiThemePresetModeOptions
  /** Dark-mode color/radius overrides and optional raw token overrides. */
  readonly dark?: KumiThemePresetModeOptions
  /** Optional explicit 4-color swatch tuple; auto-derived from the resolved light palette when omitted. */
  readonly swatches?: readonly [string, string, string, string]
  /** Optional light/dark ambient shell backdrops; inherited or auto-derived when omitted. */
  readonly backdrop?: {
    readonly light?: string
    readonly dark?: string
  }
}

export const KUMI_RADIUS_PRESETS: Readonly<
  Record<KumiRadiusPreset, Pick<KumiThemeOverrides, 'radiusSm' | 'radiusMd' | 'radiusLg'>>
> = {
  sharp: {
    radiusSm: '2px',
    radiusMd: '3px',
    radiusLg: '4px'
  },
  default: {},
  round: {
    radiusSm: '8px',
    radiusMd: '12px',
    radiusLg: '16px'
  }
} as const

type Rgb = readonly [number, number, number]

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/
const LIGHT_INK = '#ffffff'
// Deep obsidian ink whose relative luminance (~0.00178) pairs with #ffffff to guarantee >= 4.5:1 WCAG AA across all sRGB hues.
const DARK_INK = '#050607'
const DARK_INK_RGB: Rgb = [5, 6, 7]
const DARK_MIX_TARGET: Rgb = [20, 21, 24]
const LIGHT_MIX_TARGET: Rgb = [255, 255, 255]
const DARK_SURFACE_LUMINANCE_THRESHOLD = 0.22
const DEFAULT_LIGHT_BACKDROP = 'linear-gradient(135deg, #fafafa 0%, #f4f4f5 100%)'
const DEFAULT_DARK_BACKDROP = 'linear-gradient(135deg, #0e0f12 0%, #17191f 100%)'

/**
 * Derives a cohesive, accessible `KumiThemeOverrides` object from high-level custom colors and radius choice.
 * Pass directly into `createThemeVariables(...)` or as the third argument to `getThemePresetVariables(...)`.
 */
export function createCustomThemeOverrides(
  options: KumiCustomThemeOptions = {}
): KumiThemeOverrides {
  const mode: KumiThemeMode = options.mode ?? 'light'
  const accent = normalizeHexColor(options.accent, 'accent')
  const bg = normalizeHexColor(options.bg, 'bg')
  const surface = normalizeHexColor(options.surface, 'surface')
  const ring = normalizeHexColor(options.ring, 'ring')

  const overrides: KumiThemeOverrides = {}
  const bgRgb = bg ? parseHexRgb(bg) : null
  let surfaceRgb = surface ? parseHexRgb(surface) : null

  if (bg && bgRgb) {
    overrides.bg = bg
    if (!surfaceRgb) {
      const isDarkBg = relativeLuminance(bgRgb) < DARK_SURFACE_LUMINANCE_THRESHOLD
      surfaceRgb = isDarkBg
        ? mixRgb(bgRgb, LIGHT_MIX_TARGET, 0.045)
        : mixRgb(bgRgb, LIGHT_MIX_TARGET, 0.62)
      overrides.surface = formatHexRgb(surfaceRgb)
    }
  }

  if (surface) {
    overrides.surface = surface
  }

  if (surfaceRgb) {
    const isDarkSurface = relativeLuminance(surfaceRgb) < DARK_SURFACE_LUMINANCE_THRESHOLD
    overrides.surfaceSubtle = formatHexRgb(
      isDarkSurface
        ? mixRgb(surfaceRgb, LIGHT_MIX_TARGET, 0.055)
        : mixRgb(surfaceRgb, DARK_MIX_TARGET, 0.05)
    )
    const borderTint = isDarkSurface
      ? mixRgb(surfaceRgb, LIGHT_MIX_TARGET, 0.78)
      : mixRgb(surfaceRgb, DARK_MIX_TARGET, 0.72)
    overrides.border = formatRgba(borderTint, isDarkSurface ? 0.12 : 0.11)
    overrides.borderStrong = formatRgba(borderTint, isDarkSurface ? 0.22 : 0.2)

    if (!accent) {
      overrides.surfaceHover = formatRgba(borderTint, isDarkSurface ? 0.08 : 0.06)
    }

    const anchorLum = bgRgb ? relativeLuminance(bgRgb) : relativeLuminance(surfaceRgb)
    if (mode === 'light' && anchorLum < 0.18) {
      overrides.fg = '#f1f3f5'
      overrides.fgMuted = '#a1a8b3'
    } else if (mode === 'dark' && anchorLum > 0.45) {
      overrides.fg = '#141518'
      overrides.fgMuted = '#5b626e'
    }
  }

  if (accent) {
    const accentRgb = parseHexRgb(accent)
    overrides.accent = accent
    overrides.accentFg = pickAccessibleInk(accentRgb)
    overrides.ring = ring ?? accent

    const darkHover = surfaceRgb
      ? relativeLuminance(surfaceRgb) < DARK_SURFACE_LUMINANCE_THRESHOLD
      : mode === 'dark'
    const accentLum = relativeLuminance(accentRgb)
    const hoverRgb =
      darkHover && accentLum < 0.08
        ? mixRgb(accentRgb, LIGHT_MIX_TARGET, 0.45)
        : !darkHover && accentLum > 0.65
          ? mixRgb(accentRgb, DARK_MIX_TARGET, 0.45)
          : accentRgb
    overrides.surfaceHover = formatRgba(hoverRgb, darkHover ? 0.1 : 0.07)
  } else if (ring) {
    overrides.ring = ring
  }

  if (options.radius && options.radius !== 'default') {
    if (!Object.hasOwn(KUMI_RADIUS_PRESETS, options.radius)) {
      throw new RangeError(
        `createCustomThemeOverrides: unsupported radius preset "${String(options.radius)}"`
      )
    }
    const radiusPreset = KUMI_RADIUS_PRESETS[options.radius]
    if (radiusPreset.radiusSm) overrides.radiusSm = radiusPreset.radiusSm
    if (radiusPreset.radiusMd) overrides.radiusMd = radiusPreset.radiusMd
    if (radiusPreset.radiusLg) overrides.radiusLg = radiusPreset.radiusLg
  }

  return overrides
}

/**
 * Defines a reusable dual-mode (light + dark) custom theme preset from scratch or by extending any
 * built-in or previously created preset. Compatible with `getThemePresetVariables(preset, mode)` and `createThemeVariables(...)`.
 */
export function createThemePreset<TId extends string = string>(
  options: KumiCreateThemePresetOptions<TId>
): KumiCustomThemePreset<TId> {
  if (options.id.trim().length === 0) {
    throw new RangeError('createThemePreset: "id" must be a non-empty string')
  }
  const trimmedName = options.name.trim()
  if (trimmedName.length === 0) {
    throw new RangeError('createThemePreset: "name" must be a non-empty string')
  }

  const basePreset = resolveBasePreset(options.extends)

  const lightDerived = createCustomThemeOverrides({
    mode: 'light',
    accent: options.light?.accent ?? options.accent,
    bg: options.light?.bg,
    surface: options.light?.surface,
    ring: options.light?.ring ?? options.ring,
    radius: options.light?.radius ?? options.radius
  })
  const darkDerived = createCustomThemeOverrides({
    mode: 'dark',
    accent: options.dark?.accent ?? options.accent,
    bg: options.dark?.bg,
    surface: options.dark?.surface,
    ring: options.dark?.ring ?? options.ring,
    radius: options.dark?.radius ?? options.radius
  })

  const light: KumiThemeOverrides = {
    ...basePreset?.light,
    ...lightDerived,
    ...options.light?.tokens
  }
  const dark: KumiThemeOverrides = {
    ...basePreset?.dark,
    ...darkDerived,
    ...options.dark?.tokens
  }

  const swatches: readonly [string, string, string, string] = options.swatches ?? [
    light.bg ?? '#fafafa',
    light.surfaceSubtle ?? light.surface ?? '#f4f4f5',
    light.ring ?? '#4b718a',
    light.accent ?? '#18181b'
  ]

  const lightBackdrop =
    options.backdrop?.light ??
    (options.light?.bg || options.light?.tokens?.bg
      ? `linear-gradient(135deg, ${light.bg ?? '#fafafa'} 0%, ${light.surfaceSubtle ?? light.surface ?? '#f4f4f5'} 100%)`
      : (basePreset?.backdrop.light ?? DEFAULT_LIGHT_BACKDROP))

  const darkBackdrop =
    options.backdrop?.dark ??
    (options.dark?.bg || options.dark?.tokens?.bg
      ? `linear-gradient(135deg, ${dark.bg ?? '#0e0f12'} 0%, ${dark.surfaceSubtle ?? dark.surface ?? '#17191f'} 100%)`
      : (basePreset?.backdrop.dark ?? DEFAULT_DARK_BACKDROP))

  return {
    id: options.id,
    name: trimmedName,
    tagline:
      options.tagline?.trim() || basePreset?.tagline || `Custom theme preset "${trimmedName}".`,
    swatches,
    backdrop: {
      light: lightBackdrop,
      dark: darkBackdrop
    },
    light,
    dark
  }
}

function resolveBasePreset(
  base: KumiThemePresetId | KumiCustomThemePreset<string> | undefined
): KumiCustomThemePreset<string> | null {
  if (!base) return null
  if (typeof base === 'string') {
    if (!Object.hasOwn(KUMI_THEME_PRESETS, base)) {
      throw new RangeError(`createThemePreset: unknown base preset "${base}"`)
    }
    return KUMI_THEME_PRESETS[base]
  }
  return base
}

function normalizeHexColor(value: string | undefined, field: string): string | null {
  if (value === undefined) return null
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  const match = HEX_COLOR_RE.exec(trimmed)
  if (!match) {
    throw new RangeError(
      `createCustomThemeOverrides: invalid hex color for "${field}" ("${value}"); expected #rgb or #rrggbb`
    )
  }
  const digits = match[1]?.toLowerCase() ?? ''
  if (digits.length === 3) {
    return `#${digits[0]}${digits[0]}${digits[1]}${digits[1]}${digits[2]}${digits[2]}`
  }
  return `#${digits}`
}

function parseHexRgb(hex: string): Rgb {
  const parsed = Number.parseInt(hex.slice(1), 16)
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255]
}

function toHexByte(channel: number): string {
  return Math.min(255, Math.max(0, Math.round(channel)))
    .toString(16)
    .padStart(2, '0')
}

function formatHexRgb([r, g, b]: Rgb): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`
}

function mixRgb(base: Rgb, target: Rgb, ratio: number): Rgb {
  const weight = Math.min(1, Math.max(0, ratio))
  const inv = 1 - weight
  return [
    Math.round(base[0] * inv + target[0] * weight),
    Math.round(base[1] * inv + target[1] * weight),
    Math.round(base[2] * inv + target[2] * weight)
  ]
}

function formatRgba([r, g, b]: Rgb, alpha: number): string {
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function linearizeChannel(channel: number): number {
  const s = channel / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

function relativeLuminance([r, g, b]: Rgb): number {
  return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b)
}

function pickAccessibleInk(rgb: Rgb): string {
  const lum = relativeLuminance(rgb)
  const darkInkLum = relativeLuminance(DARK_INK_RGB)
  const whiteContrast = 1.05 / (lum + 0.05)
  const darkContrast = (lum + 0.05) / (darkInkLum + 0.05)
  return whiteContrast >= darkContrast ? LIGHT_INK : DARK_INK
}
