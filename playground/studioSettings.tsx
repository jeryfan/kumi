// Shared Kumi Playground appearance and locale preferences persisted in localStorage with Zod validation (playground-only).
import type { KumiDensity, KumiDirection } from '@jeryfan/kumi'
import {
  KUMI_THEME_PRESET_IDS,
  type KumiThemeMode,
  type KumiThemePresetId
} from '@jeryfan/kumi/themes'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { z } from 'zod'

export type PlaygroundThemeMode = KumiThemeMode | 'system'
export type PlaygroundLanguage = 'zh-CN' | 'en-US'

export interface StudioSettings {
  readonly themeMode: PlaygroundThemeMode
  readonly themePreset: KumiThemePresetId
  readonly customAccentColor: string | null
  readonly shadcnBridge: boolean
  readonly density: KumiDensity
  readonly dir: KumiDirection
  readonly language: PlaygroundLanguage
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  themeMode: 'light',
  themePreset: 'warm-paper',
  customAccentColor: null,
  shadcnBridge: false,
  density: 'comfortable',
  dir: 'ltr',
  language: 'zh-CN'
}

const STORAGE_KEY = 'kumi-playground:settings:v2'
const VALID_PRESET_IDS = new Set<string>(KUMI_THEME_PRESET_IDS)
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value)
}

export function getContrastAccentFg(hex: string): string {
  if (!HEX_COLOR_RE.test(hex)) return '#ffffff'
  const r = Number.parseInt(hex.slice(1, 3), 16)
  const g = Number.parseInt(hex.slice(3, 5), 16)
  const b = Number.parseInt(hex.slice(5, 7), 16)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.62 ? '#161615' : '#ffffff'
}

const themePresetSchema = z
  .custom<KumiThemePresetId>((val) => typeof val === 'string' && VALID_PRESET_IDS.has(val))
  .catch(DEFAULT_STUDIO_SETTINGS.themePreset)

const studioSettingsSchema: z.ZodType<StudioSettings> = z.object({
  themeMode: z.enum(['light', 'dark', 'system']).catch(DEFAULT_STUDIO_SETTINGS.themeMode),
  themePreset: themePresetSchema,
  customAccentColor: z
    .string()
    .regex(HEX_COLOR_RE)
    .transform((val) => val.toLowerCase())
    .nullable()
    .catch(DEFAULT_STUDIO_SETTINGS.customAccentColor),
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

export function StudioSettingsProvider({
  value,
  children
}: {
  readonly value: StudioSettingsContextValue
  readonly children: ReactNode
}): ReactNode {
  return <StudioSettingsContext value={value}>{children}</StudioSettingsContext>
}

export function useStudioSettings(): StudioSettingsContextValue {
  return useContext(StudioSettingsContext)
}
