// Shared workspace preferences state, localStorage persistence, and theme presets (playground-only).
import type { KumiDensity, KumiDirection } from '@jeryfan/kumi'
import type { TabCloseButtonVisibility } from '@jeryfan/kumi/tab-group'
import type { WorkbenchSurface } from '@jeryfan/kumi/workbench'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type StudioThemeMode = 'light' | 'dark' | 'system'
export type StudioAccentId = 'default' | 'indigo' | 'emerald' | 'amber'
export type StudioWorkbenchLayout = 'tabbed' | 'sidebar'
export type SettingsCategoryId = 'appearance' | 'workspace' | 'tabs' | 'advanced'

export interface AccentPreset {
  readonly id: StudioAccentId
  readonly label: string
  readonly swatch: string
  readonly accent: string
  readonly accentFg: string
}

export const STUDIO_ACCENT_PRESETS: readonly AccentPreset[] = [
  { id: 'default', label: 'Graphite', swatch: 'var(--kumi-fg)', accent: '', accentFg: '' },
  { id: 'indigo', label: 'Indigo', swatch: '#4f46e5', accent: '#4f46e5', accentFg: '#ffffff' },
  { id: 'emerald', label: 'Emerald', swatch: '#059669', accent: '#059669', accentFg: '#ffffff' },
  { id: 'amber', label: 'Amber', swatch: '#d97706', accent: '#d97706', accentFg: '#ffffff' }
]

export interface StudioSettings {
  readonly themeMode: StudioThemeMode
  readonly accentId: StudioAccentId
  readonly shadcnBridge: boolean
  readonly workbenchLayout: StudioWorkbenchLayout
  readonly workbenchSurface: WorkbenchSurface
  readonly density: KumiDensity
  readonly dir: KumiDirection
  readonly tabCloseButtonVisibility: TabCloseButtonVisibility
  readonly tabAllowCloseLast: boolean
  readonly tabContextMenu: boolean
  readonly tabEnableDnd: boolean
  readonly viewerDefaultRailDocked: boolean
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  themeMode: 'light',
  accentId: 'default',
  shadcnBridge: false,
  workbenchLayout: 'tabbed',
  workbenchSurface: 'framed',
  density: 'comfortable',
  dir: 'ltr',
  tabCloseButtonVisibility: 'auto',
  tabAllowCloseLast: true,
  tabContextMenu: true,
  tabEnableDnd: true,
  viewerDefaultRailDocked: false
}

const STORAGE_KEY = 'kumi-workspace:settings:v1'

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
    const candidate = parsed as Partial<Record<keyof StudioSettings, unknown>> // Why: validating untrusted localStorage JSON field-by-field before merging.
    return {
      themeMode:
        candidate.themeMode === 'light' ||
        candidate.themeMode === 'dark' ||
        candidate.themeMode === 'system'
          ? candidate.themeMode
          : DEFAULT_STUDIO_SETTINGS.themeMode,
      accentId:
        candidate.accentId === 'default' ||
        candidate.accentId === 'indigo' ||
        candidate.accentId === 'emerald' ||
        candidate.accentId === 'amber'
          ? candidate.accentId
          : DEFAULT_STUDIO_SETTINGS.accentId,
      shadcnBridge:
        typeof candidate.shadcnBridge === 'boolean'
          ? candidate.shadcnBridge
          : DEFAULT_STUDIO_SETTINGS.shadcnBridge,
      workbenchLayout:
        candidate.workbenchLayout === 'tabbed' || candidate.workbenchLayout === 'sidebar'
          ? candidate.workbenchLayout
          : DEFAULT_STUDIO_SETTINGS.workbenchLayout,
      workbenchSurface:
        candidate.workbenchSurface === 'framed' || candidate.workbenchSurface === 'flat'
          ? candidate.workbenchSurface
          : DEFAULT_STUDIO_SETTINGS.workbenchSurface,
      density:
        candidate.density === 'comfortable' || candidate.density === 'compact'
          ? candidate.density
          : DEFAULT_STUDIO_SETTINGS.density,
      dir:
        candidate.dir === 'ltr' || candidate.dir === 'rtl'
          ? candidate.dir
          : DEFAULT_STUDIO_SETTINGS.dir,
      tabCloseButtonVisibility:
        candidate.tabCloseButtonVisibility === 'auto' ||
        candidate.tabCloseButtonVisibility === 'always' ||
        candidate.tabCloseButtonVisibility === 'active' ||
        candidate.tabCloseButtonVisibility === 'hover'
          ? candidate.tabCloseButtonVisibility
          : DEFAULT_STUDIO_SETTINGS.tabCloseButtonVisibility,
      tabAllowCloseLast:
        typeof candidate.tabAllowCloseLast === 'boolean'
          ? candidate.tabAllowCloseLast
          : DEFAULT_STUDIO_SETTINGS.tabAllowCloseLast,
      tabContextMenu:
        typeof candidate.tabContextMenu === 'boolean'
          ? candidate.tabContextMenu
          : DEFAULT_STUDIO_SETTINGS.tabContextMenu,
      tabEnableDnd:
        typeof candidate.tabEnableDnd === 'boolean'
          ? candidate.tabEnableDnd
          : DEFAULT_STUDIO_SETTINGS.tabEnableDnd,
      viewerDefaultRailDocked:
        typeof candidate.viewerDefaultRailDocked === 'boolean'
          ? candidate.viewerDefaultRailDocked
          : DEFAULT_STUDIO_SETTINGS.viewerDefaultRailDocked
    }
  } catch {
    // Why: localStorage may be unavailable or contain corrupted JSON in private/restricted browser modes.
    return DEFAULT_STUDIO_SETTINGS
  }
}

export function persistSettings(settings: StudioSettings): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Why: ignore storage quota or private-mode write failures without disrupting workspace interactivity.
  }
}

export interface StudioSettingsContextValue {
  readonly settings: StudioSettings
  readonly resolvedTheme: 'light' | 'dark'
  readonly activeSettingsCategory: SettingsCategoryId
  readonly setActiveSettingsCategory: (category: SettingsCategoryId) => void
  readonly updateSettings: (patch: Partial<StudioSettings>) => void
  readonly resetSettings: () => void
  readonly openSettings: (category?: SettingsCategoryId) => void
}

const StudioSettingsContext = createContext<StudioSettingsContextValue>({
  settings: DEFAULT_STUDIO_SETTINGS,
  resolvedTheme: 'light',
  activeSettingsCategory: 'appearance',
  setActiveSettingsCategory: () => {},
  updateSettings: () => {},
  resetSettings: () => {},
  openSettings: () => {}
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
