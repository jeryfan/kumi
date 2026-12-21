// Full multi-scenario interactive playground for @jeryfan/kumi: TabGroup, PanelGroup, FileViewer, dark mode, shadcn bridge, RTL, and density.
import { KumiProvider, type KumiDensity, type KumiDirection } from '@jeryfan/kumi'
import { createThemeVariables } from '@jeryfan/kumi/themes'
import { ArrowLeftRight, Moon, Palette, SlidersHorizontal, Sun } from 'lucide-react'
import { lazy, Suspense, useState, type ReactNode } from 'react'

const TabGroupShowcase = lazy(() =>
  import('./TabGroupShowcase.js').then((m) => ({ default: m.TabGroupShowcase }))
)
const FinderShowcase = lazy(() =>
  import('./FinderShowcase.js').then((m) => ({ default: m.FinderShowcase }))
)
const IdeCockpitShowcase = lazy(() =>
  import('./IdeCockpitShowcase.js').then((m) => ({ default: m.IdeCockpitShowcase }))
)

const ACCENT_PRESETS = [
  { id: 'default', label: 'Neutral', accent: '', accentFg: '' },
  { id: 'indigo', label: 'Indigo', accent: '#4f46e5', accentFg: '#ffffff' },
  { id: 'emerald', label: 'Emerald', accent: '#059669', accentFg: '#ffffff' },
  { id: 'amber', label: 'Amber', accent: '#d97706', accentFg: '#ffffff' }
] as const

type DemoTab = 'tabs' | 'finder' | 'ide'

export function App(): ReactNode {
  const [activeDemo, setActiveDemo] = useState<DemoTab>('finder')
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [dir, setDir] = useState<KumiDirection>('ltr')
  const [density, setDensity] = useState<KumiDensity>('comfortable')
  const [shadcnBridge, setShadcnBridge] = useState(false)
  const [accentId, setAccentId] = useState<(typeof ACCENT_PRESETS)[number]['id']>('default')

  const preset = ACCENT_PRESETS.find((item) => item.id === accentId) ?? ACCENT_PRESETS[0]
  const themeVars = createThemeVariables(
    preset.accent ? { accent: preset.accent, accentFg: preset.accentFg } : {}
  )

  return (
    <KumiProvider
      data-theme={theme}
      dir={dir}
      density={density}
      style={themeVars}
      className={`flex h-full flex-col bg-kumi-bg text-kumi-fg ${
        shadcnBridge ? 'host-shadcn-demo kumi-shadcn-bridge' : ''
      }`}
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-kumi-border bg-kumi-surface px-4 py-2.5">
        <div className="mr-2">
          <h1 className="text-sm font-semibold tracking-tight text-kumi-fg">@jeryfan/kumi</h1>
        </div>

        <nav className="flex items-center gap-1" aria-label="Playground demos">
          {(
            [
              ['tabs', 'TabGroup (3 Modes)'],
              ['finder', 'Finder (PanelGroup + FileViewer)'],
              ['ide', 'IDE Cockpit (PanelGroup + TabGroup)']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveDemo(id)}
              className={`rounded-kumi-sm border px-2.5 py-1 text-xs font-medium ${
                activeDemo === id
                  ? 'border-kumi-accent bg-kumi-accent text-kumi-accent-fg'
                  : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg hover:bg-kumi-surface-hover'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
            className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2.5 text-xs text-kumi-fg hover:bg-kumi-surface-hover"
          >
            {theme === 'light' ? <Moon size={13} /> : <Sun size={13} />}
            {theme === 'light' ? 'Dark' : 'Light'}
          </button>

          <button
            type="button"
            onClick={() => setDir((prev) => (prev === 'ltr' ? 'rtl' : 'ltr'))}
            className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2.5 text-xs text-kumi-fg hover:bg-kumi-surface-hover"
          >
            <ArrowLeftRight size={13} />
            {dir}
          </button>

          <button
            type="button"
            onClick={() =>
              setDensity((prev) => (prev === 'comfortable' ? 'compact' : 'comfortable'))
            }
            className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2.5 text-xs text-kumi-fg hover:bg-kumi-surface-hover"
          >
            <SlidersHorizontal size={13} />
            {density}
          </button>

          <button
            type="button"
            onClick={() => setShadcnBridge((prev) => !prev)}
            className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2.5 text-xs text-kumi-fg hover:bg-kumi-surface-hover"
          >
            <Palette size={13} />
            shadcn: {shadcnBridge ? 'ON' : 'OFF'}
          </button>

          {ACCENT_PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setAccentId(item.id)}
              className={`h-7 rounded-kumi-sm border px-2 text-xs ${
                item.id === accentId
                  ? 'border-kumi-accent bg-kumi-accent text-kumi-accent-fg'
                  : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="min-h-0 flex-1 p-4">
        <Suspense
          fallback={<div className="p-4 text-xs text-kumi-fg-muted">Loading showcase…</div>}
        >
          {activeDemo === 'tabs' ? <TabGroupShowcase /> : null}
          {activeDemo === 'finder' ? <FinderShowcase /> : null}
          {activeDemo === 'ide' ? <IdeCockpitShowcase /> : null}
        </Suspense>
      </main>
    </KumiProvider>
  )
}
