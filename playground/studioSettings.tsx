// Shared Playground settings context and presets powering Kumi Studio (strictly playground-only, never exported from library).
import type { KumiDensity, KumiDirection } from '@jeryfan/kumi'
import type { TabActionsButtonMode, TabCloseButtonVisibility } from '@jeryfan/kumi/tab-group'
import type { WorkbenchSurface } from '@jeryfan/kumi/workbench'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type StudioThemeMode = 'light' | 'dark' | 'system'
export type StudioAccentId = 'default' | 'indigo' | 'emerald' | 'amber'
export type StudioWorkbenchLayout = 'tabbed' | 'sidebar'
export type SettingsCategoryId = 'appearance' | 'workbench' | 'tabs' | 'viewer'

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
  readonly showStatusBar: boolean
  readonly density: KumiDensity
  readonly dir: KumiDirection
  readonly tabCloseButtonVisibility: TabCloseButtonVisibility
  readonly tabContextMenu: boolean
  readonly tabActionsButton: TabActionsButtonMode
  readonly tabEnableDnd: boolean
  readonly tabLoadingOverlay: boolean
  readonly viewerDefaultRailDocked: boolean
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  themeMode: 'light',
  accentId: 'default',
  shadcnBridge: false,
  workbenchLayout: 'tabbed',
  workbenchSurface: 'framed',
  showStatusBar: false,
  density: 'comfortable',
  dir: 'ltr',
  tabCloseButtonVisibility: 'auto',
  tabContextMenu: true,
  tabActionsButton: 'auto',
  tabEnableDnd: true,
  tabLoadingOverlay: false,
  viewerDefaultRailDocked: false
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
