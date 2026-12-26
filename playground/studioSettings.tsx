// Shared Kumi Playground appearance, saved named custom themes, token overrides, and locale preferences persisted in localStorage with Zod validation (playground-only).
import type { KumiDensity, KumiDirection } from '@jeryfan/kumi'
import {
  KUMI_THEME_PRESET_IDS,
  KUMI_THEME_TOKEN_KEYS,
  createCustomThemeOverrides,
  createThemePreset,
  getThemePresetVariables,
  type KumiCustomThemePreset,
  type KumiRadiusPreset,
  type KumiThemeMode,
  type KumiThemeOverrides,
  type KumiThemePresetId,
  type KumiThemeVariableName,
  type KumiThemeVariables
} from '@jeryfan/kumi/themes'
import {
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react'
import { z } from 'zod'

export type PlaygroundThemeMode = KumiThemeMode | 'system'
export type PlaygroundLanguage = 'zh-CN' | 'en-US'

export interface SavedCustomThemeModePalette {
  readonly accentColor: string | null
  readonly bgColor: string | null
  readonly surfaceColor: string | null
}

export interface SavedCustomTheme {
  readonly id: string
  readonly name: string
  /** Base built-in preset to inherit untouched tokens from (`'neutral'` when created from scratch). */
  readonly basePreset: KumiThemePresetId
  readonly radius: KumiRadiusPreset
  readonly light: SavedCustomThemeModePalette
  readonly dark: SavedCustomThemeModePalette
}

export interface StudioSettings {
  readonly themeMode: PlaygroundThemeMode
  readonly themePreset: KumiThemePresetId
  readonly activeCustomThemeId: string | null
  readonly savedCustomThemes: readonly SavedCustomTheme[]
  readonly customAccentColor: string | null
  readonly customBgColor: string | null
  readonly customSurfaceColor: string | null
  readonly customRadius: KumiRadiusPreset
  readonly shadcnBridge: boolean
  readonly density: KumiDensity
  readonly dir: KumiDirection
  readonly language: PlaygroundLanguage
}

export const EMPTY_CUSTOM_MODE_PALETTE: SavedCustomThemeModePalette = {
  accentColor: null,
  bgColor: null,
  surfaceColor: null
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  themeMode: 'light',
  themePreset: 'warm-paper',
  activeCustomThemeId: null,
  savedCustomThemes: [],
  customAccentColor: null,
  customBgColor: null,
  customSurfaceColor: null,
  customRadius: 'default',
  shadcnBridge: false,
  density: 'comfortable',
  dir: 'ltr',
  language: 'zh-CN'
}

const STORAGE_KEY = 'kumi-playground:settings:v2'
const VALID_PRESET_IDS = new Set<string>(KUMI_THEME_PRESET_IDS)
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/
const ALL_THEME_VARIABLE_NAMES: readonly KumiThemeVariableName[] =
  Object.values(KUMI_THEME_TOKEN_KEYS)

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value)
}

export function getContrastAccentFg(hex: string): string {
  if (!isValidHexColor(hex)) return '#ffffff'
  return createCustomThemeOverrides({ accent: hex }).accentFg ?? '#ffffff'
}

export function findActiveCustomTheme(settings: StudioSettings): SavedCustomTheme | null {
  if (!settings.activeCustomThemeId) return null
  return settings.savedCustomThemes.find((item) => item.id === settings.activeCustomThemeId) ?? null
}

export function createSavedCustomThemeId(
  name: string,
  existing: readonly SavedCustomTheme[]
): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const base = slug.length > 0 ? slug : 'custom-theme'
  const taken = new Set(existing.map((item) => item.id))
  if (!taken.has(base)) return base
  let index = 2
  while (taken.has(`${base}-${index}`)) {
    index += 1
  }
  return `${base}-${index}`
}

export function resolveSavedCustomThemePreset(theme: SavedCustomTheme): KumiCustomThemePreset {
  return createThemePreset({
    id: theme.id,
    name: theme.name,
    extends: theme.basePreset === 'neutral' ? undefined : theme.basePreset,
    radius: theme.radius,
    light: {
      accent: isValidHexColor(theme.light.accentColor) ? theme.light.accentColor : undefined,
      bg: isValidHexColor(theme.light.bgColor) ? theme.light.bgColor : undefined,
      surface: isValidHexColor(theme.light.surfaceColor) ? theme.light.surfaceColor : undefined
    },
    dark: {
      accent: isValidHexColor(theme.dark.accentColor) ? theme.dark.accentColor : undefined,
      bg: isValidHexColor(theme.dark.bgColor) ? theme.dark.bgColor : undefined,
      surface: isValidHexColor(theme.dark.surfaceColor) ? theme.dark.surfaceColor : undefined
    }
  })
}

export function buildStudioCustomOverrides(
  settings: StudioSettings,
  resolvedTheme: KumiThemeMode
): KumiThemeOverrides {
  return createCustomThemeOverrides({
    mode: resolvedTheme,
    accent: isValidHexColor(settings.customAccentColor) ? settings.customAccentColor : undefined,
    bg: isValidHexColor(settings.customBgColor) ? settings.customBgColor : undefined,
    surface: isValidHexColor(settings.customSurfaceColor) ? settings.customSurfaceColor : undefined,
    radius: settings.customRadius
  })
}

export function buildStudioThemeVariables(
  settings: StudioSettings,
  resolvedTheme: KumiThemeMode
): KumiThemeVariables {
  const activeCustom = findActiveCustomTheme(settings)
  if (activeCustom) {
    return getThemePresetVariables(resolveSavedCustomThemePreset(activeCustom), resolvedTheme)
  }
  const customOverrides = buildStudioCustomOverrides(settings, resolvedTheme)
  return getThemePresetVariables(settings.themePreset, resolvedTheme, customOverrides)
}

export function applyStudioTheme(
  target: HTMLElement,
  settings: StudioSettings,
  resolvedTheme: KumiThemeMode
): KumiThemeVariables {
  const vars = buildStudioThemeVariables(settings, resolvedTheme)
  for (const varName of ALL_THEME_VARIABLE_NAMES) {
    const value = vars[varName]
    if (typeof value === 'string' && value.length > 0) {
      target.style.setProperty(varName, value)
    } else {
      target.style.removeProperty(varName)
    }
  }
  return vars
}

export function hasCustomThemeOverrides(settings: StudioSettings): boolean {
  if (findActiveCustomTheme(settings)) return true
  return Boolean(
    settings.customAccentColor ||
    settings.customBgColor ||
    settings.customSurfaceColor ||
    settings.customRadius !== 'default'
  )
}

function formatModeBlockLines(palette: SavedCustomThemeModePalette): string[] {
  const lines: string[] = []
  if (isValidHexColor(palette.accentColor)) {
    lines.push(`    accent: '${palette.accentColor}'`)
  }
  if (isValidHexColor(palette.bgColor)) {
    lines.push(`    bg: '${palette.bgColor}'`)
  }
  if (isValidHexColor(palette.surfaceColor)) {
    lines.push(`    surface: '${palette.surfaceColor}'`)
  }
  return lines
}

function escapeSingleQuoted(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")
}

export function generateThemeCodeSnippet(
  settings: StudioSettings,
  resolvedTheme: KumiThemeMode
): string {
  const activeCustom = findActiveCustomTheme(settings)
  if (activeCustom) {
    const presetFields: string[] = [
      `  id: '${escapeSingleQuoted(activeCustom.id)}'`,
      `  name: '${escapeSingleQuoted(activeCustom.name)}'`
    ]
    if (activeCustom.basePreset !== 'neutral') {
      presetFields.push(`  extends: '${activeCustom.basePreset}'`)
    }
    if (activeCustom.radius !== 'default') {
      presetFields.push(`  radius: '${activeCustom.radius}'`)
    }
    const lightLines = formatModeBlockLines(activeCustom.light)
    if (lightLines.length > 0) {
      presetFields.push(`  light: {\n${lightLines.join(',\n')}\n  }`)
    }
    const darkLines = formatModeBlockLines(activeCustom.dark)
    if (darkLines.length > 0) {
      presetFields.push(`  dark: {\n${darkLines.join(',\n')}\n  }`)
    }

    return `import type { ReactNode } from 'react'
import { KumiProvider } from '@jeryfan/kumi'
import { createThemePreset, getThemePresetVariables } from '@jeryfan/kumi/themes'

const customTheme = createThemePreset({
${presetFields.join(',\n')}
})

export function AppTheme({
  mode = '${resolvedTheme}',
  children
}: {
  readonly mode?: 'light' | 'dark'
  readonly children: ReactNode
}) {
  const themeVars = getThemePresetVariables(customTheme, mode)
  return (
    <KumiProvider data-theme={mode} style={themeVars}>
      {children}
    </KumiProvider>
  )
}`
  }

  const customEntries: string[] = []
  const hasColorOverride = Boolean(
    isValidHexColor(settings.customAccentColor) ||
    isValidHexColor(settings.customBgColor) ||
    isValidHexColor(settings.customSurfaceColor)
  )
  const hasRadiusOverride = settings.customRadius !== 'default'
  const hasCustom = hasColorOverride || hasRadiusOverride

  if (hasColorOverride) {
    customEntries.push(`  mode: '${resolvedTheme}'`)
  }
  if (isValidHexColor(settings.customAccentColor)) {
    customEntries.push(`  accent: '${settings.customAccentColor}'`)
  }
  if (isValidHexColor(settings.customBgColor)) {
    customEntries.push(`  bg: '${settings.customBgColor}'`)
  }
  if (isValidHexColor(settings.customSurfaceColor)) {
    customEntries.push(`  surface: '${settings.customSurfaceColor}'`)
  }
  if (hasRadiusOverride) {
    customEntries.push(`  radius: '${settings.customRadius}'`)
  }

  const usePreset = settings.themePreset !== 'neutral'
  const themeImports = ['createThemeVariables']
  if (hasCustom) themeImports.unshift('createCustomThemeOverrides')
  if (usePreset) themeImports.push('getThemePreset')

  const importBlock = `import type { ReactNode } from 'react'
import { KumiProvider } from '@jeryfan/kumi'
import { ${themeImports.join(', ')} } from '@jeryfan/kumi/themes'`

  let varsBlock: string
  if (usePreset && hasCustom) {
    const indentedEntries = customEntries.map((line) => `  ${line}`).join(',\n')
    varsBlock = `const themeVars = createThemeVariables({
  ...getThemePreset('${settings.themePreset}').${resolvedTheme},
  ...createCustomThemeOverrides({
${indentedEntries}
  })
})`
  } else if (hasCustom) {
    varsBlock = `const themeVars = createThemeVariables(
  createCustomThemeOverrides({
${customEntries.map((line) => `  ${line}`).join(',\n')}
  })
)`
  } else if (usePreset) {
    varsBlock = `const themeVars = createThemeVariables(getThemePreset('${settings.themePreset}').${resolvedTheme})`
  } else {
    varsBlock = `const themeVars = createThemeVariables({})`
  }

  return `${importBlock}

${varsBlock}

export function AppTheme({ children }: { readonly children: ReactNode }) {
  return (
    <KumiProvider data-theme="${resolvedTheme}" style={themeVars}>
      {children}
    </KumiProvider>
  )
}`
}

const themePresetSchema = z
  .custom<KumiThemePresetId>((val) => typeof val === 'string' && VALID_PRESET_IDS.has(val))
  .catch(DEFAULT_STUDIO_SETTINGS.themePreset)

const optionalHexColorSchema = z
  .string()
  .regex(HEX_COLOR_RE)
  .transform((val) => val.toLowerCase())
  .nullable()
  .catch(null)

const radiusPresetSchema = z
  .enum(['sharp', 'default', 'round'])
  .catch(DEFAULT_STUDIO_SETTINGS.customRadius)

const savedCustomThemeModePaletteSchema: z.ZodType<SavedCustomThemeModePalette> = z
  .object({
    accentColor: optionalHexColorSchema,
    bgColor: optionalHexColorSchema,
    surfaceColor: optionalHexColorSchema
  })
  .catch(EMPTY_CUSTOM_MODE_PALETTE)

const savedCustomThemeSchema: z.ZodType<SavedCustomTheme> = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(40),
  basePreset: z
    .custom<KumiThemePresetId>((val) => typeof val === 'string' && VALID_PRESET_IDS.has(val))
    .catch('neutral'),
  radius: radiusPresetSchema,
  light: savedCustomThemeModePaletteSchema,
  dark: savedCustomThemeModePaletteSchema
})

const savedCustomThemesSchema: z.ZodType<readonly SavedCustomTheme[]> = z
  .array(z.unknown())
  .transform((items) => {
    const valid: SavedCustomTheme[] = []
    const seen = new Set<string>()
    for (const item of items) {
      const parsed = savedCustomThemeSchema.safeParse(item)
      if (parsed.success && !seen.has(parsed.data.id)) {
        seen.add(parsed.data.id)
        valid.push(parsed.data)
      }
    }
    return valid
  })
  .catch([])

const studioSettingsSchema: z.ZodType<StudioSettings> = z.object({
  themeMode: z.enum(['light', 'dark', 'system']).catch(DEFAULT_STUDIO_SETTINGS.themeMode),
  themePreset: themePresetSchema,
  activeCustomThemeId: z.string().min(1).nullable().catch(null),
  savedCustomThemes: savedCustomThemesSchema,
  customAccentColor: optionalHexColorSchema,
  customBgColor: optionalHexColorSchema,
  customSurfaceColor: optionalHexColorSchema,
  customRadius: radiusPresetSchema,
  shadcnBridge: z.boolean().catch(DEFAULT_STUDIO_SETTINGS.shadcnBridge),
  density: z.enum(['comfortable', 'compact']).catch(DEFAULT_STUDIO_SETTINGS.density),
  dir: z.enum(['ltr', 'rtl']).catch(DEFAULT_STUDIO_SETTINGS.dir),
  language: z.enum(['zh-CN', 'en-US']).catch(DEFAULT_STUDIO_SETTINGS.language)
})

export function loadPersistedSettings(): StudioSettings {
  if (typeof window === 'undefined') {
    return DEFAULT_STUDIO_SETTINGS
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_STUDIO_SETTINGS
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) {
      return DEFAULT_STUDIO_SETTINGS
    }
    const result = studioSettingsSchema.safeParse(parsed)
    return result.success ? result.data : DEFAULT_STUDIO_SETTINGS
  } catch {
    // Why: localStorage may be unavailable or contain corrupted JSON in restricted browser modes.
    return DEFAULT_STUDIO_SETTINGS
  }
}

export function persistSettings(settings: StudioSettings): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Why: ignore storage quota or private-mode write failures without disrupting interactivity.
  }
}

export interface StudioSettingsContextValue {
  readonly settings: StudioSettings
  readonly resolvedTheme: KumiThemeMode
  readonly updateSettings: (patch: Partial<StudioSettings>) => void
  readonly resetSettings: () => void
}

const StudioSettingsContext = createContext<StudioSettingsContextValue>({
  settings: DEFAULT_STUDIO_SETTINGS,
  resolvedTheme: 'light',
  updateSettings: () => {},
  resetSettings: () => {}
})

export function useSystemDarkMode(): boolean {
  const [prefersDark, setPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  })

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => {
      setPrefersDark(event.matches)
    }
    query.addEventListener('change', onChange)
    return () => {
      query.removeEventListener('change', onChange)
    }
  }, [])

  return prefersDark
}

function mergeThemeIntoChild(children: ReactNode, themeVars: KumiThemeVariables): ReactNode {
  if (!isValidElement<{ readonly style?: CSSProperties & KumiThemeVariables }>(children)) {
    return children
  }
  const existingStyle = children.props.style
  if (!existingStyle || typeof existingStyle !== 'object') {
    return children
  }
  const nextStyle: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(existingStyle)) {
    if (!key.startsWith('--kumi-')) {
      nextStyle[key] = val
    }
  }
  Object.assign(nextStyle, themeVars)
  return cloneElement(children, {
    // Why: Preserves non-token CSSProperties while replacing --kumi-* vars with the single resolved studio theme map.
    style: nextStyle as CSSProperties & KumiThemeVariables
  })
}

export function StudioSettingsProvider({
  value,
  children
}: {
  readonly value: StudioSettingsContextValue
  readonly children: ReactNode
}): ReactNode {
  const themeVars = useMemo(
    () => buildStudioThemeVariables(value.settings, value.resolvedTheme),
    [value.resolvedTheme, value.settings]
  )

  useEffect(() => {
    if (typeof document === 'undefined') return
    applyStudioTheme(document.documentElement, value.settings, value.resolvedTheme)
  }, [value.resolvedTheme, value.settings])

  const styledChildren = useMemo(
    () => mergeThemeIntoChild(children, themeVars),
    [children, themeVars]
  )

  return <StudioSettingsContext value={value}>{styledChildren}</StudioSettingsContext>
}

export function useStudioSettings(): StudioSettingsContextValue {
  return useContext(StudioSettingsContext)
}
