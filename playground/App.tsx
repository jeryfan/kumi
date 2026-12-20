// Minimal framework verification playground: tests KumiProvider inheritance, scoped portal host, tokens, and shadcn bridge.
import { KumiProvider, useKumi, type KumiDensity, type KumiDirection } from '@jeryfan/kumi'
import { createThemeVariables } from '@jeryfan/kumi/themes'
import { ArrowLeftRight, Moon, Palette, SlidersHorizontal, Sun } from 'lucide-react'
import { useState, type ReactNode } from 'react'

const ACCENT_PRESETS = [
  { id: 'default', label: 'Neutral', accent: '', accentFg: '' },
  { id: 'indigo', label: 'Indigo', accent: '#4f46e5', accentFg: '#ffffff' },
  { id: 'emerald', label: 'Emerald', accent: '#059669', accentFg: '#ffffff' },
  { id: 'amber', label: 'Amber', accent: '#d97706', accentFg: '#ffffff' }
] as const

function RuntimeSummary({ title }: { readonly title: string }): ReactNode {
  const ctx = useKumi()
  const portalStatus = ctx.portalContainer === null ? 'none' : 'scoped inside provider'
  return (
    <div className="space-y-2">
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
        {title}
      </h2>
      <dl className="grid gap-3 text-xs sm:grid-cols-2">
        <div className="rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-3">
          <dt className="text-kumi-fg-muted">Direction</dt>
          <dd className="mt-1 font-mono font-medium text-kumi-fg">{ctx.dir}</dd>
        </div>
        <div className="rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-3">
          <dt className="text-kumi-fg-muted">Density</dt>
          <dd className="mt-1 font-mono font-medium text-kumi-fg">{ctx.density}</dd>
        </div>
        <div className="rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-3 sm:col-span-2">
          <dt className="text-kumi-fg-muted">Portal container</dt>
          <dd className="mt-1 font-mono font-medium text-kumi-fg">{portalStatus}</dd>
        </div>
      </dl>
    </div>
  )
}

export function App(): ReactNode {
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
      className={`flex min-h-full items-center justify-center bg-kumi-bg p-6 ${
        shadcnBridge ? 'host-shadcn-demo kumi-shadcn-bridge' : ''
      }`}
    >
      <main className="w-full max-w-2xl rounded-kumi-lg border border-kumi-border bg-kumi-surface p-6 shadow-kumi-sm">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-kumi-border pb-4">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-kumi-fg">
              @jeryfan/kumi Framework
            </h1>
            <p className="mt-0.5 text-xs text-kumi-fg-muted">
              Optional nested provider · Scoped portal host · CSS @layer · Zero-cast theme vars
            </p>
          </div>
          <span className="inline-flex items-center rounded-kumi-sm bg-kumi-accent px-2.5 py-1 text-xs font-medium text-kumi-accent-fg">
            v0.1.0
          </span>
        </header>

        <section className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
            className="inline-flex h-8 items-center gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-3 text-xs text-kumi-fg hover:bg-kumi-surface-hover"
          >
            {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            {theme === 'light' ? 'Dark' : 'Light'}
          </button>

          <button
            type="button"
            onClick={() => setDir((prev) => (prev === 'ltr' ? 'rtl' : 'ltr'))}
            className="inline-flex h-8 items-center gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-3 text-xs text-kumi-fg hover:bg-kumi-surface-hover"
          >
            <ArrowLeftRight size={14} />
            dir: {dir}
          </button>

          <button
            type="button"
            onClick={() =>
              setDensity((prev) => (prev === 'comfortable' ? 'compact' : 'comfortable'))
            }
            className="inline-flex h-8 items-center gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-3 text-xs text-kumi-fg hover:bg-kumi-surface-hover"
          >
            <SlidersHorizontal size={14} />
            {density}
          </button>

          <button
            type="button"
            onClick={() => setShadcnBridge((prev) => !prev)}
            className="inline-flex h-8 items-center gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-3 text-xs text-kumi-fg hover:bg-kumi-surface-hover"
          >
            <Palette size={14} />
            shadcn bridge: {shadcnBridge ? 'ON' : 'OFF'}
          </button>
        </section>

        <section className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs text-kumi-fg-muted">Accent preset:</span>
          {ACCENT_PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setAccentId(item.id)}
              className={`h-7 rounded-kumi-sm border px-2.5 text-xs transition-colors ${
                item.id === accentId
                  ? 'border-kumi-accent bg-kumi-accent text-kumi-accent-fg'
                  : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover'
              }`}
            >
              {item.label}
            </button>
          ))}
        </section>

        <section className="mt-4 flex flex-wrap gap-2 text-[11px] font-medium">
          <span className="rounded-kumi-sm bg-kumi-surface-subtle px-2 py-1 text-kumi-success">
            success
          </span>
          <span className="rounded-kumi-sm bg-kumi-surface-subtle px-2 py-1 text-kumi-warning">
            warning
          </span>
          <span className="rounded-kumi-sm bg-kumi-surface-subtle px-2 py-1 text-kumi-info">
            info
          </span>
          <span className="rounded-kumi-sm bg-kumi-surface-subtle px-2 py-1 text-kumi-danger">
            danger
          </span>
        </section>

        <section className="mt-5 space-y-4">
          <RuntimeSummary title="Root provider" />
          <KumiProvider
            data-theme="dark"
            density="compact"
            className="rounded-kumi-md border border-kumi-border bg-kumi-surface p-3"
          >
            <RuntimeSummary title="Nested dark provider (inherits dir, owns isolated portal host)" />
          </KumiProvider>
        </section>
      </main>
    </KumiProvider>
  )
}
