// Full-page Tab 5: Centered editorial Theme & Appearance Studio showcasing all 8 @jeryfan/kumi/themes presets, polarity, Silk backdrop, layout tokens, and copyable code (playground-only).
import type { KumiDensity, KumiDirection } from '@jeryfan/kumi'
import type { TabCloseButtonVisibility } from '@jeryfan/kumi/tab-group'
import {
  getThemePreset,
  KUMI_THEME_PRESET_IDS,
  KUMI_THEME_PRESETS,
  type KumiThemePreset
} from '@jeryfan/kumi/themes'
import type { WorkbenchSurface } from '@jeryfan/kumi/workbench'
import { Check, Monitor, Moon, Pipette, RotateCcw, Sun } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { isValidHexColor, useStudioSettings, type PlaygroundThemeMode } from './studioSettings.js'

const CUSTOM_COLOR_SWATCHES = [
  { label: 'Steel Slate', hex: '#4b718a' },
  { label: 'Indigo', hex: '#4f46e5' },
  { label: 'Emerald', hex: '#0d9488' },
  { label: 'Sage', hex: '#4f6d58' },
  { label: 'Plum', hex: '#7c5295' },
  { label: 'Terracotta', hex: '#b45309' },
  { label: 'Rosewood', hex: '#be123c' },
  { label: 'Ocean', hex: '#0284c7' }
] as const

function SettingToggleRow({
  title,
  checked,
  onChange
}: {
  readonly title: string
  readonly checked: boolean
  readonly onChange: (next: boolean) => void
}): ReactNode {
  return (
    <div className="flex items-center justify-between gap-4 rounded-kumi-lg border border-kumi-border bg-kumi-surface px-4 py-3">
      <div className="min-w-0 text-xs font-semibold text-kumi-fg">{title}</div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? 'border-kumi-ring bg-kumi-ring'
            : 'border-kumi-border-strong bg-kumi-surface-subtle'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
            checked ? 'translate-x-4 rtl:-translate-x-4' : 'translate-x-0.5 rtl:-translate-x-0.5'
          }`}
        />
      </button>
    </div>
  )
}

function PresetCard({
  preset,
  resolvedTheme,
  selected,
  onSelect
}: {
  readonly preset: KumiThemePreset
  readonly resolvedTheme: 'light' | 'dark'
  readonly selected: boolean
  readonly onSelect: () => void
}): ReactNode {
  const modeTokens = resolvedTheme === 'dark' ? preset.dark : preset.light
  const previewSurface = modeTokens.surface ?? (resolvedTheme === 'dark' ? '#15171b' : '#ffffff')
  const previewBorder =
    modeTokens.border ?? (resolvedTheme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(17,24,39,0.1)')
  const previewRing = modeTokens.ring ?? (resolvedTheme === 'dark' ? '#7ba3be' : '#4b718a')
  const previewMuted = modeTokens.fgMuted ?? (resolvedTheme === 'dark' ? '#8b919c' : '#656b76')

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`group flex flex-col overflow-hidden rounded-kumi-lg border text-start transition-all ${
        selected
          ? 'border-kumi-ring/60 bg-kumi-ring/[0.06] shadow-kumi-sm'
          : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong hover:shadow-kumi-sm'
      }`}
    >
      {/* Atmospheric Tender Silk Gradient Banner + Mini Window Preview */}
      <div
        className="relative flex h-24 w-full flex-col justify-between p-2.5"
        style={{ backgroundImage: preset.backdrop[resolvedTheme] }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            {preset.swatches.map((hex) => (
              <span
                key={hex}
                className="h-3 w-3 rounded-full border border-black/10 shadow-xs"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          {selected ? (
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-kumi-ring text-white shadow-xs">
              <Check size={11} strokeWidth={2.5} />
            </span>
          ) : null}
        </div>

        {/* Mini floating desktop canvas preview */}
        <div
          className="flex h-11 w-full flex-col justify-center gap-1.5 rounded-[7px] px-2.5 py-2 shadow-xs"
          style={{
            backgroundColor: previewSurface,
            border: `1px solid ${previewBorder}`
          }}
        >
          <div className="flex items-center gap-1.5">
            <span className="h-1.5 w-8 rounded-full" style={{ backgroundColor: previewRing }} />
            <span
              className="h-1.5 w-12 rounded-full opacity-35"
              style={{ backgroundColor: previewMuted }}
            />
          </div>
          <div
            className="h-1.5 w-20 rounded-full opacity-25"
            style={{ backgroundColor: previewMuted }}
          />
        </div>
      </div>

      {/* Preset Title */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        <span className="text-xs font-semibold tracking-[-0.01em] text-kumi-fg">{preset.name}</span>
        {selected ? <span className="text-[10px] font-semibold text-kumi-ring">Active</span> : null}
      </div>
    </button>
  )
}

export function ThemeStudioPage(): ReactNode {
  const { settings, resolvedTheme, updateSettings } = useStudioSettings()
  const [hexDraft, setHexDraft] = useState<string | null>(null)

  const activePreset = getThemePreset(settings.themePreset)
  const activePresetRing =
    (resolvedTheme === 'dark' ? activePreset.dark.ring : activePreset.light.ring) ??
    (resolvedTheme === 'dark' ? '#7ba3be' : '#4b718a')
  const effectivePickerHex = settings.customAccentColor ?? activePresetRing
  const hexInputValue = hexDraft ?? effectivePickerHex

  const polarityOptions: readonly {
    readonly id: PlaygroundThemeMode
    readonly label: string
    readonly icon: ReactNode
  }[] = [
    { id: 'light', label: 'Light', icon: <Sun size={15} /> },
    { id: 'dark', label: 'Dark', icon: <Moon size={15} /> },
    { id: 'system', label: 'System', icon: <Monitor size={15} /> }
  ]

  const closePolicyOptions: readonly {
    readonly id: TabCloseButtonVisibility
    readonly label: string
  }[] = [
    { id: 'auto', label: 'Auto' },
    { id: 'always', label: 'Always' },
    { id: 'active', label: 'Active Only' },
    { id: 'hover', label: 'Hover Only' }
  ]

  return (
    <div className="h-full overflow-y-auto bg-kumi-surface text-kumi-fg">
      <div className="mx-auto max-w-5xl space-y-7 px-6 py-7">
        {/* Section 1: Polarity */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-kumi-fg">Polarity</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {polarityOptions.map((opt) => {
              const active = settings.themeMode === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateSettings({ themeMode: opt.id })}
                  className={`flex items-center justify-between gap-3 rounded-kumi-lg border p-3.5 text-start transition-all ${
                    active
                      ? 'border-kumi-ring/55 bg-kumi-ring/[0.06] shadow-kumi-sm'
                      : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong hover:bg-kumi-surface-hover/50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-kumi-md ${
                        active
                          ? 'bg-kumi-ring/15 text-kumi-ring'
                          : 'bg-kumi-surface-subtle text-kumi-fg-muted'
                      }`}
                    >
                      {opt.icon}
                    </span>
                    <span className="text-xs font-semibold text-kumi-fg">{opt.label}</span>
                  </div>
                  {active ? (
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-kumi-ring text-white">
                      <Check size={11} strokeWidth={2.5} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </section>

        {/* Section 2: All 8 Curated Palettes */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-kumi-fg">
            Palettes ({KUMI_THEME_PRESET_IDS.length})
          </h2>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {KUMI_THEME_PRESET_IDS.map((presetId) => (
              <PresetCard
                key={presetId}
                preset={KUMI_THEME_PRESETS[presetId]}
                resolvedTheme={resolvedTheme}
                selected={settings.themePreset === presetId}
                onSelect={() => {
                  setHexDraft(null)
                  updateSettings({ themePreset: presetId, customAccentColor: null })
                }}
              />
            ))}
          </div>

          {/* Custom Accent & Focus Color Picker */}
          <div className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-kumi-md bg-kumi-ring/12 text-kumi-ring">
                  <Pipette size={15} />
                </span>
                <div className="text-xs font-semibold text-kumi-fg">Custom Accent Color</div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/60 px-2 text-xs text-kumi-fg transition-colors hover:border-kumi-border-strong">
                  <input
                    type="color"
                    aria-label="Pick custom accent and focus color"
                    value={effectivePickerHex}
                    onChange={(event) => {
                      const nextHex = event.target.value.toLowerCase()
                      setHexDraft(null)
                      updateSettings({ customAccentColor: nextHex })
                    }}
                    className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="text-[11px] font-medium text-kumi-fg-muted">Picker</span>
                </label>

                <input
                  type="text"
                  aria-label="Custom accent hex color"
                  value={hexInputValue}
                  maxLength={7}
                  onChange={(event) => {
                    const next = event.target.value.trim()
                    setHexDraft(next)
                    if (isValidHexColor(next)) {
                      updateSettings({ customAccentColor: next.toLowerCase() })
                    }
                  }}
                  onBlur={() => setHexDraft(null)}
                  placeholder="#4b718a"
                  className="h-8 w-[92px] rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-xs text-kumi-fg outline-none transition-colors focus:border-kumi-ring"
                />

                {settings.customAccentColor ? (
                  <button
                    type="button"
                    onClick={() => {
                      setHexDraft(null)
                      updateSettings({ customAccentColor: null })
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:text-kumi-fg"
                  >
                    <RotateCcw size={12} />
                    <span>Use Preset</span>
                  </button>
                ) : null}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-kumi-border/70 pt-3">
              {CUSTOM_COLOR_SWATCHES.map((swatch) => {
                const isSelected = settings.customAccentColor === swatch.hex
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    title={`${swatch.label} (${swatch.hex})`}
                    aria-label={`Apply ${swatch.label} (${swatch.hex})`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setHexDraft(null)
                      updateSettings({ customAccentColor: swatch.hex })
                    }}
                    className={`inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[11px] font-medium transition-colors ${
                      isSelected
                        ? 'border-kumi-ring/65 bg-kumi-ring/10 text-kumi-fg'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:border-kumi-border-strong hover:text-kumi-fg'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-black/15"
                      style={{ backgroundColor: swatch.hex }}
                    />
                    <span>{swatch.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        {/* Section 3: Chrome Surface */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-kumi-fg">Chrome &amp; Surface</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <SettingToggleRow
              title="Silk Backdrop"
              checked={settings.silkBackdrop}
              onChange={(silkBackdrop) => updateSettings({ silkBackdrop })}
            />

            <div className="flex items-center justify-between gap-4 rounded-kumi-lg border border-kumi-border bg-kumi-surface px-4 py-3">
              <div className="text-xs font-semibold text-kumi-fg">Shell Surface</div>
              <div className="inline-flex flex-shrink-0 items-center rounded-kumi-md bg-kumi-surface-subtle p-1">
                {(['framed', 'flat'] as readonly WorkbenchSurface[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => updateSettings({ workbenchSurface: mode })}
                    className={`h-6 rounded-[5px] px-2.5 text-[11.5px] font-medium capitalize transition-colors ${
                      settings.workbenchSurface === mode
                        ? 'border border-kumi-ring/45 bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                        : 'border border-transparent text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Density, Direction & Tab Ergonomics */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-kumi-fg">Layout &amp; Interaction</h2>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="flex items-center justify-between gap-4 rounded-kumi-lg border border-kumi-border bg-kumi-surface px-4 py-3">
              <div className="text-xs font-semibold text-kumi-fg">Density</div>
              <div className="inline-flex flex-shrink-0 items-center rounded-kumi-md bg-kumi-surface-subtle p-1">
                {(['comfortable', 'compact'] as readonly KumiDensity[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => updateSettings({ density: mode })}
                    className={`h-6 rounded-[5px] px-2.5 text-[11.5px] font-medium capitalize transition-colors ${
                      settings.density === mode
                        ? 'border border-kumi-ring/45 bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                        : 'border border-transparent text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-kumi-lg border border-kumi-border bg-kumi-surface px-4 py-3">
              <div className="text-xs font-semibold text-kumi-fg">Direction</div>
              <div className="inline-flex flex-shrink-0 items-center rounded-kumi-md bg-kumi-surface-subtle p-1">
                {(['ltr', 'rtl'] as readonly KumiDirection[]).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => updateSettings({ dir })}
                    className={`h-6 rounded-[5px] px-3 font-mono text-[11px] font-medium uppercase transition-colors ${
                      settings.dir === dir
                        ? 'border border-kumi-ring/45 bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                        : 'border border-transparent text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    {dir}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4">
            <div className="text-xs font-semibold text-kumi-fg">Tab Close Button</div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {closePolicyOptions.map((opt) => {
                const active = settings.tabCloseButtonVisibility === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateSettings({ tabCloseButtonVisibility: opt.id })}
                    className={`flex items-center justify-between rounded-kumi-md border px-3 py-2 text-start transition-colors ${
                      active
                        ? 'border-kumi-ring/55 bg-kumi-ring/[0.06] shadow-kumi-sm'
                        : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong'
                    }`}
                  >
                    <span className="text-xs font-semibold text-kumi-fg">{opt.label}</span>
                    {active ? <Check size={12} className="text-kumi-ring" /> : null}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <SettingToggleRow
              title="Tab Drag Reorder"
              checked={settings.tabEnableDnd}
              onChange={(tabEnableDnd) => updateSettings({ tabEnableDnd })}
            />
            <SettingToggleRow
              title="shadcn/ui CSS Bridge"
              checked={settings.shadcnBridge}
              onChange={(shadcnBridge) => updateSettings({ shadcnBridge })}
            />
          </div>
        </section>
      </div>
    </div>
  )
}
