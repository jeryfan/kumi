// Shared playground appearance & interaction preferences validated via Zod with localStorage persistence (playground-only).
import type { KumiDensity, KumiDirection } from '@jeryfan/kumi'
import type { TabCloseButtonVisibility } from '@jeryfan/kumi/tab-group'
import {
  KUMI_THEME_PRESET_IDS,
  type KumiThemeMode,
  type KumiThemePresetId
} from '@jeryfan/kumi/themes'
import type { WorkbenchSurface } from '@jeryfan/kumi/workbench'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { z } from 'zod'

export type PlaygroundThemeMode = KumiThemeMode | 'system'

export interface StudioSettings {
  readonly themeMode: PlaygroundThemeMode
  readonly themePreset: KumiThemePresetId
  readonly customAccentColor: string | null
  readonly silkBackdrop: boolean
  readonly shadcnBridge: boolean
  readonly workbenchSurface: WorkbenchSurface
  readonly density: KumiDensity
  readonly dir: KumiDirection
  readonly tabCloseButtonVisibility: TabCloseButtonVisibility
  readonly tabContextMenu: boolean
  readonly tabEnableDnd: boolean
  readonly viewerDefaultRailDocked: boolean
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  themeMode: 'light',
  themePreset: 'neutral',
  customAccentColor: null,
  silkBackdrop: true,
  shadcnBridge: false,
  workbenchSurface: 'framed',
  density: 'comfortable',
  dir: 'ltr',
  tabCloseButtonVisibility: 'auto',
  tabContextMenu: true,
  tabEnableDnd: true,
  viewerDefaultRailDocked: false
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
  return luminance > 0.62 ? '#111215' : '#ffffff'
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
  silkBackdrop: z.boolean().catch(DEFAULT_STUDIO_SETTINGS.silkBackdrop),
  shadcnBridge: z.boolean().catch(DEFAULT_STUDIO_SETTINGS.shadcnBridge),
  workbenchSurface: z.enum(['framed', 'flat']).catch(DEFAULT_STUDIO_SETTINGS.workbenchSurface),
  density: z.enum(['comfortable', 'compact']).catch(DEFAULT_STUDIO_SETTINGS.density),
  dir: z.enum(['ltr', 'rtl']).catch(DEFAULT_STUDIO_SETTINGS.dir),
  tabCloseButtonVisibility: z
    .enum(['auto', 'always', 'active', 'hover'])
    .catch(DEFAULT_STUDIO_SETTINGS.tabCloseButtonVisibility),
  tabContextMenu: z.boolean().catch(DEFAULT_STUDIO_SETTINGS.tabContextMenu),
  tabEnableDnd: z.boolean().catch(DEFAULT_STUDIO_SETTINGS.tabEnableDnd),
  viewerDefaultRailDocked: z.boolean().catch(DEFAULT_STUDIO_SETTINGS.viewerDefaultRailDocked)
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
  readonly openThemeStudio: () => void
}

const StudioSettingsContext = createContext<StudioSettingsContextValue>({
  settings: DEFAULT_STUDIO_SETTINGS,
  resolvedTheme: 'light',
  updateSettings: () => {},
  resetSettings: () => {},
  openThemeStudio: () => {}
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
