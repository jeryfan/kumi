// Static hash-history TanStack Router + KumiProvider shell for @jeryfan/kumi Component Playground (playground-only).
import { KumiProvider } from '@jeryfan/kumi'
import { createThemeVariables, getThemePreset } from '@jeryfan/kumi/themes'
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet,
  useNavigate,
  useParams
} from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { ComponentDemoId } from './catalog.js'
import { PlaygroundShell } from './PlaygroundShell.js'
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

function PlaygroundRootShell({ children }: { readonly children: ReactNode }): ReactNode {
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
  )
}

function HomeRoutePage(): ReactNode {
  const navigate = useNavigate()

  const handleGoHome = useCallback(() => {
    void navigate({ to: '/' })
  }, [navigate])

  const handleSelect = useCallback(
    (nextId: ComponentDemoId) => {
      void navigate({ to: '/c/$componentId', params: { componentId: nextId } })
    },
    [navigate]
  )

  return <PlaygroundShell onGoHome={handleGoHome} onSelectComponent={handleSelect} />
}

function ComponentRoutePage(): ReactNode {
  const { componentId } = useParams({ from: '/c/$componentId' })
  const navigate = useNavigate()

  const handleGoHome = useCallback(() => {
    void navigate({ to: '/' })
  }, [navigate])

  const handleSelect = useCallback(
    (nextId: ComponentDemoId) => {
      void navigate({ to: '/c/$componentId', params: { componentId: nextId } })
    },
    [navigate]
  )

  return (
    <PlaygroundShell
      componentId={componentId}
      onGoHome={handleGoHome}
      onSelectComponent={handleSelect}
    />
  )
}

const rootRoute = createRootRoute({
  component: () => (
    <PlaygroundRootShell>
      <Outlet />
    </PlaygroundRootShell>
  )
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomeRoutePage
})

const componentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/c/$componentId',
  component: ComponentRoutePage
})

const fallbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '$',
  component: () => <Navigate to="/" replace />
})

const routeTree = rootRoute.addChildren([indexRoute, componentRoute, fallbackRoute])
const hashHistory = createHashHistory()

export const playgroundRouter = createRouter({
  routeTree,
  history: hashHistory
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof playgroundRouter
  }
}
