// Single-app TanStack Router + KumiProvider + Firebase Auth shell for Kumi OS (playground-only).
import { KumiProvider } from '@jeryfan/kumi'
import { createThemeVariables, getThemePreset } from '@jeryfan/kumi/themes'
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet
} from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { WorkspaceAuthProvider } from './AuthProvider.js'
import { KumiOSApp } from './os/KumiOSApp.js'
import {
  DEFAULT_STUDIO_SETTINGS,
  getContrastAccentFg,
  isValidHexColor,
  loadPersistedSettings,
  persistSettings,
  StudioSettingsProvider,
  useSystemDarkMode,
  type StudioSettings
} from './studioSettings.js'

function KumiOSRootShell({ children }: { readonly children: ReactNode }): ReactNode {
  const [settings, setSettings] = useState<StudioSettings>(loadPersistedSettings)
  const systemDark = useSystemDarkMode()
  const resolvedTheme =
    settings.themeMode === 'system' ? (systemDark ? 'dark' : 'light') : settings.themeMode

  const updateSettings = useCallback((patch: Partial<StudioSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      persistSettings(next)
      return next
    })
  }, [])

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_STUDIO_SETTINGS)
    persistSettings(DEFAULT_STUDIO_SETTINGS)
  }, [])

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.documentElement.dataset.theme = resolvedTheme
    document.documentElement.classList.toggle('dark', resolvedTheme === 'dark')
    document.documentElement.dir = settings.dir
    document.documentElement.lang = settings.language
  }, [resolvedTheme, settings.dir, settings.language])

  const themeStyle = useMemo(() => {
    const preset = getThemePreset(settings.themePreset)
    const palette = resolvedTheme === 'dark' ? preset.dark : preset.light
    const customAccent = isValidHexColor(settings.customAccentColor)
      ? settings.customAccentColor
      : null
    const overrides = customAccent
      ? {
          ...palette,
          ring: customAccent,
          accent: customAccent,
          accentFg: getContrastAccentFg(customAccent)
        }
      : palette
    return createThemeVariables(overrides)
  }, [resolvedTheme, settings.customAccentColor, settings.themePreset])

  const settingsCtx = useMemo(
    () => ({
      settings,
      resolvedTheme,
      updateSettings,
      resetSettings
    }),
    [resetSettings, resolvedTheme, settings, updateSettings]
  )

  return (
    <WorkspaceAuthProvider>
      <StudioSettingsProvider value={settingsCtx}>
        <KumiProvider
          data-theme={resolvedTheme}
          density={settings.density}
          dir={settings.dir}
          style={themeStyle}
          className={`h-full w-full overflow-hidden${resolvedTheme === 'dark' ? ' dark' : ''}${settings.shadcnBridge ? ' kumi-shadcn-bridge' : ''}`}
        >
          {children}
        </KumiProvider>
      </StudioSettingsProvider>
    </WorkspaceAuthProvider>
  )
}

const rootRoute = createRootRoute({
  component: () => (
    <KumiOSRootShell>
      <Outlet />
    </KumiOSRootShell>
  ),
  notFoundComponent: () => <Navigate to="/" replace />
})

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => <KumiOSApp initialMainView="topic" />
})

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: () => <KumiOSApp initialMainView="settings" />
})

const driveRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/drive',
  component: () => <KumiOSApp initialMainView="drive" />
})

const memoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/memory',
  component: () => <KumiOSApp initialMainView="memory" />
})

const providersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/providers',
  component: () => <KumiOSApp initialMainView="providers" />
})

const routeTree = rootRoute.addChildren([
  homeRoute,
  settingsRoute,
  driveRoute,
  memoryRoute,
  providersRoute
])

const hashHistory = createHashHistory()

export const playgroundRouter = createRouter({
  routeTree,
  history: hashHistory,
  defaultPreload: 'intent'
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof playgroundRouter
  }
}
