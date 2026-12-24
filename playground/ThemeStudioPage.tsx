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
  { label: 'Steel Slate', hex: '#4b718a', darkHex: '#7ba3be' },
  { label: 'Indigo', hex: '#4f46e5', darkHex: '#818cf8' },
  { label: 'Emerald', hex: '#0d9488', darkHex: '#2dd4bf' },
  { label: 'Sage', hex: '#4f6d58', darkHex: '#86b595' },
  { label: 'Plum', hex: '#7c5295', darkHex: '#c09cd6' },
  { label: 'Terracotta', hex: '#b45309', darkHex: '#f59e0b' },
  { label: 'Rosewood', hex: '#be123c', darkHex: '#fb7185' },
  { label: 'Ocean', hex: '#0284c7', darkHex: '#38bdf8' }
] as const

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/55 focus-visible:ring-offset-1 focus-visible:ring-offset-kumi-surface'

function SettingToggleRow({
  title,
  checked,
  compact,
  onChange
}: {
  readonly title: string
  readonly checked: boolean
  readonly compact: boolean
  readonly onChange: (next: boolean) => void
}): ReactNode {
  return (
    <div
      className={`flex items-center justify-between gap-4 rounded-kumi-lg border border-kumi-border bg-kumi-surface ${
        compact ? 'px-3 py-2' : 'px-4 py-3'
      }`}
    >
      <div className="min-w-0 text-xs font-semibold text-kumi-fg">{title}</div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full border transition-colors ${FOCUS_RING} ${
          checked
            ? 'border-kumi-ring bg-kumi-ring'
            : 'border-kumi-border-strong bg-kumi-surface-subtle'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full shadow-sm transition-transform ${
            checked
              ? 'bg-kumi-accent-fg translate-x-4 rtl:-translate-x-4'
              : 'bg-white translate-x-0.5 rtl:-translate-x-0.5'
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
  compact,
  onSelect
}: {
  readonly preset: KumiThemePreset
  readonly resolvedTheme: 'light' | 'dark'
  readonly selected: boolean
  readonly compact: boolean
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
      className={`group flex flex-col overflow-hidden rounded-kumi-lg border text-start transition-all ${FOCUS_RING} ${
        selected
          ? 'border-kumi-ring/70 bg-kumi-ring/[0.08] shadow-kumi-sm'
          : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong hover:shadow-kumi-sm'
      }`}
    >
      {/* Atmospheric Tender Silk Gradient Banner + Mini Window Preview */}
      <div
        className={`relative flex w-full flex-col justify-between p-2.5 ${compact ? 'h-20' : 'h-24'}`}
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
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-kumi-ring text-kumi-accent-fg shadow-xs">
              <Check size={11} strokeWidth={2.5} />
            </span>
          ) : null}
        </div>

        {/* Mini floating desktop canvas preview */}
        <div
          className="flex h-10 w-full flex-col justify-center gap-1.5 rounded-[7px] px-2.5 py-1.5 shadow-xs"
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
      <div
        className={`flex items-center justify-between gap-2 px-3 ${compact ? 'py-1.5' : 'py-2.5'}`}
      >
        <span className="text-xs font-semibold tracking-[-0.01em] text-kumi-fg">{preset.name}</span>
        {selected ? <span className="text-[10px] font-semibold text-kumi-ring">Active</span> : null}
      </div>
    </button>
  )
}

export function ThemeStudioPage(): ReactNode {
  const { settings, resolvedTheme, updateSettings } = useStudioSettings()
  const [hexDraft, setHexDraft] = useState<string | null>(null)
  const isCompact = settings.density === 'compact'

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

  const segmentBtnClass = (active: boolean): string =>
    `h-6 rounded-kumi-sm px-2.5 text-[11.5px] font-medium transition-colors ${FOCUS_RING} ${
      active
        ? 'border border-kumi-ring/65 bg-kumi-surface text-kumi-fg shadow-kumi-sm dark:bg-kumi-ring/18 dark:text-kumi-fg'
        : 'border border-transparent text-kumi-fg-muted hover:text-kumi-fg'
    }`

  return (
    <div className="h-full overflow-y-auto bg-kumi-surface text-kumi-fg">
      <div className={`mx-auto max-w-5xl px-6 ${isCompact ? 'space-y-4 py-4' : 'space-y-7 py-7'}`}>
        {/* Section 1: Polarity */}
        <section className={isCompact ? 'space-y-2' : 'space-y-3'}>
          <h2 className="text-sm font-semibold text-kumi-fg">Polarity</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {polarityOptions.map((opt) => {
              const active = settings.themeMode === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateSettings({ themeMode: opt.id })}
                  className={`flex items-center justify-between gap-3 rounded-kumi-lg border text-start transition-all ${FOCUS_RING} ${
                    isCompact ? 'p-2.5' : 'p-3.5'
                  } ${
                    active
                      ? 'border-kumi-ring/65 bg-kumi-ring/[0.08] shadow-kumi-sm'
                      : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong hover:bg-kumi-surface-hover/50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-kumi-md ${
                        active
                          ? 'bg-kumi-ring/18 text-kumi-ring'
                          : 'bg-kumi-surface-subtle text-kumi-fg-muted'
                      }`}
                    >
                      {opt.icon}
                    </span>
                    <span className="text-xs font-semibold text-kumi-fg">{opt.label}</span>
                  </div>
                  {active ? (
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-kumi-ring text-kumi-accent-fg">
                      <Check size={11} strokeWidth={2.5} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </section>

        {/* Section 2: All 8 Curated Palettes */}
        <section className={isCompact ? 'space-y-2' : 'space-y-3'}>
          <h2 className="text-sm font-semibold text-kumi-fg">
            Palettes ({KUMI_THEME_PRESET_IDS.length})
          </h2>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 ${isCompact ? 'gap-2.5' : 'gap-3.5'}`}
          >
            {KUMI_THEME_PRESET_IDS.map((presetId) => (
              <PresetCard
                key={presetId}
                preset={KUMI_THEME_PRESETS[presetId]}
                resolvedTheme={resolvedTheme}
                selected={settings.themePreset === presetId}
                compact={isCompact}
                onSelect={() => {
                  setHexDraft(null)
                  updateSettings({ themePreset: presetId, customAccentColor: null })
                }}
              />
            ))}
          </div>

          {/* Custom Accent & Focus Color Picker */}
          <div
            className={`rounded-kumi-lg border border-kumi-border bg-kumi-surface ${isCompact ? 'p-3' : 'p-4'}`}
          >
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
                  className="h-8 w-[92px] rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-xs text-kumi-fg outline-none transition-colors focus:border-kumi-ring focus:ring-2 focus:ring-kumi-ring/20"
                />

                {settings.customAccentColor ? (
                  <button
                    type="button"
                    onClick={() => {
                      setHexDraft(null)
                      updateSettings({ customAccentColor: null })
                    }}
                    className={`inline-flex h-8 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:text-kumi-fg ${FOCUS_RING}`}
                  >
                    <RotateCcw size={12} />
                    <span>Use Preset</span>
                  </button>
                ) : null}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-kumi-border/70 pt-3">
              {CUSTOM_COLOR_SWATCHES.map((swatch) => {
                const normalizedCurrent = effectivePickerHex.toLowerCase()
                const isSelected =
                  normalizedCurrent === swatch.hex.toLowerCase() ||
                  normalizedCurrent === swatch.darkHex.toLowerCase()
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
                    className={`inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[11px] font-medium transition-colors ${FOCUS_RING} ${
                      isSelected
                        ? 'border-kumi-ring/75 bg-kumi-ring/14 text-kumi-fg shadow-2xs'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:border-kumi-border-strong hover:text-kumi-fg'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-black/15"
                      style={{ backgroundColor: swatch.hex }}
                    />
                    <span>{swatch.label}</span>
                    {isSelected ? <Check size={10.5} className="text-kumi-ring" /> : null}
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        {/* Section 3: Chrome Surface */}
        <section className={isCompact ? 'space-y-2' : 'space-y-3'}>
          <h2 className="text-sm font-semibold text-kumi-fg">Chrome &amp; Surface</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <SettingToggleRow
              title="Silk Backdrop"
              checked={settings.silkBackdrop}
              compact={isCompact}
              onChange={(silkBackdrop) => updateSettings({ silkBackdrop })}
            />

            <div
              className={`flex items-center justify-between gap-4 rounded-kumi-lg border border-kumi-border bg-kumi-surface ${
                isCompact ? 'px-3 py-2' : 'px-4 py-3'
              }`}
            >
              <div className="text-xs font-semibold text-kumi-fg">Shell Surface</div>
              <div className="inline-flex flex-shrink-0 items-center rounded-kumi-md bg-kumi-surface-subtle p-1">
                {(['framed', 'flat'] as readonly WorkbenchSurface[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={settings.workbenchSurface === mode}
                    onClick={() => updateSettings({ workbenchSurface: mode })}
                    className={`capitalize ${segmentBtnClass(settings.workbenchSurface === mode)}`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Density, Direction & Tab Ergonomics */}
        <section className={isCompact ? 'space-y-2' : 'space-y-3'}>
          <h2 className="text-sm font-semibold text-kumi-fg">Layout &amp; Interaction</h2>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div
              className={`flex items-center justify-between gap-4 rounded-kumi-lg border border-kumi-border bg-kumi-surface ${
                isCompact ? 'px-3 py-2' : 'px-4 py-3'
              }`}
            >
              <div className="text-xs font-semibold text-kumi-fg">Density</div>
              <div className="inline-flex flex-shrink-0 items-center rounded-kumi-md bg-kumi-surface-subtle p-1">
                {(['comfortable', 'compact'] as readonly KumiDensity[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={settings.density === mode}
                    onClick={() => updateSettings({ density: mode })}
                    className={`capitalize ${segmentBtnClass(settings.density === mode)}`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`flex items-center justify-between gap-4 rounded-kumi-lg border border-kumi-border bg-kumi-surface ${
                isCompact ? 'px-3 py-2' : 'px-4 py-3'
              }`}
            >
              <div className="text-xs font-semibold text-kumi-fg">Direction</div>
              <div className="inline-flex flex-shrink-0 items-center rounded-kumi-md bg-kumi-surface-subtle p-1">
                {(['ltr', 'rtl'] as readonly KumiDirection[]).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    aria-pressed={settings.dir === dir}
                    onClick={() => updateSettings({ dir })}
                    className={`font-mono uppercase ${segmentBtnClass(settings.dir === dir)}`}
                  >
                    {dir}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-kumi-lg border border-kumi-border bg-kumi-surface ${
              isCompact ? 'px-3 py-2' : 'px-4 py-3'
            }`}
          >
            <div className="text-xs font-semibold text-kumi-fg">Tab Close Button</div>
            <div className="inline-flex flex-wrap items-center rounded-kumi-md bg-kumi-surface-subtle p-1">
              {closePolicyOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={settings.tabCloseButtonVisibility === opt.id}
                  onClick={() => updateSettings({ tabCloseButtonVisibility: opt.id })}
                  className={segmentBtnClass(settings.tabCloseButtonVisibility === opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <SettingToggleRow
              title="Tab Drag Reorder"
              checked={settings.tabEnableDnd}
              compact={isCompact}
              onChange={(tabEnableDnd) => updateSettings({ tabEnableDnd })}
            />
            <SettingToggleRow
              title="shadcn/ui CSS Bridge"
              checked={settings.shadcnBridge}
              compact={isCompact}
              onChange={(shadcnBridge) => updateSettings({ shadcnBridge })}
            />
          </div>
        </section>
      </div>
    </div>
  )
}
