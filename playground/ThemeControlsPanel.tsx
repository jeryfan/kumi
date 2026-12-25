// Right-panel live theme, preset, accent, density, RTL, and shadcn-bridge controls for Kumi Playground (playground-only).
import { KUMI_THEME_PRESETS, type KumiThemePresetId } from '@jeryfan/kumi/themes'
import { Check, Languages, Monitor, Moon, RotateCcw, Sun, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { isValidHexColor, useStudioSettings, type PlaygroundThemeMode } from './studioSettings.js'

const ACCENT_SWATCHES: readonly {
  readonly hex: string
  readonly labelZh: string
  readonly labelEn: string
}[] = [
  { hex: '#262522', labelZh: '暖炭墨', labelEn: 'Charcoal Ink' },
  { hex: '#3b82f6', labelZh: '蔚蓝', labelEn: 'Azure' },
  { hex: '#4f46e5', labelZh: '靛青', labelEn: 'Indigo' },
  { hex: '#0d9488', labelZh: '青瓷', labelEn: 'Teal' },
  { hex: '#059669', labelZh: '翠绿', labelEn: 'Emerald' },
  { hex: '#d97706', labelZh: '琥珀', labelEn: 'Amber' },
  { hex: '#e11d48', labelZh: '朱红', labelEn: 'Rose' },
  { hex: '#7c3aed', labelZh: '绛紫', labelEn: 'Violet' }
]

const PRESET_LABEL_ZH: Readonly<Record<KumiThemePresetId, string>> = {
  neutral: '中性默认',
  'warm-paper': '暖纸白',
  celadon: '天青',
  matcha: '抹茶',
  lavender: '丁香',
  amber: '暖杏',
  champagne: '香槟',
  glacier: '冰川',
  pearl: '珠灰'
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/45 focus-visible:ring-offset-1 focus-visible:ring-offset-kumi-surface'

export interface ThemeControlsPanelProps {
  readonly onClose: () => void
}

export function ThemeControlsPanel({ onClose }: ThemeControlsPanelProps): ReactNode {
  const { settings, resolvedTheme, updateSettings, resetSettings } = useStudioSettings()
  const isZh = settings.language === 'zh-CN'
  const [hexDraft, setHexDraft] = useState(settings.customAccentColor ?? '')

  useEffect(() => {
    setHexDraft(settings.customAccentColor ?? '')
  }, [settings.customAccentColor])

  const handleHexInput = (raw: string) => {
    setHexDraft(raw)
    const trimmed = raw.trim()
    if (!trimmed) {
      updateSettings({ customAccentColor: null })
      return
    }
    const normalized = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
    if (isValidHexColor(normalized)) {
      updateSettings({ customAccentColor: normalized.toLowerCase() })
    }
  }

  return (
    <aside
      aria-label={isZh ? '主题与调试面板' : 'Theme & token controls'}
      className="flex h-full min-h-0 flex-col bg-kumi-bg text-kumi-fg"
    >
      <header className="flex h-11 flex-shrink-0 items-center justify-between border-b border-kumi-border px-3">
        <span className="text-xs font-semibold tracking-tight text-kumi-fg">
          {isZh ? '主题与环境调试' : 'Theme & Environment'}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={resetSettings}
            title={isZh ? '恢复默认设置' : 'Reset defaults'}
            aria-label={isZh ? '恢复默认设置' : 'Reset defaults'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
          >
            <RotateCcw size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title={isZh ? '收起调试面板' : 'Close panel'}
            aria-label={isZh ? '收起调试面板' : 'Close panel'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3.5 py-4 text-xs">
        {/* Appearance Mode */}
        <section>
          <div className="mb-2 text-[11px] font-medium text-kumi-fg-muted">
            {isZh ? '明暗模式' : 'Color Mode'}
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface p-0.5">
            {(
              [
                ['light', isZh ? '浅色' : 'Light', Sun],
                ['dark', isZh ? '深色' : 'Dark', Moon],
                ['system', isZh ? '跟随' : 'System', Monitor]
              ] as const satisfies readonly (readonly [PlaygroundThemeMode, string, typeof Sun])[]
            ).map(([mode, label, Icon]) => {
              const active = settings.themeMode === mode
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateSettings({ themeMode: mode })}
                  className={`inline-flex h-7 items-center justify-center gap-1 rounded-kumi-sm text-[11.5px] font-medium transition-colors ${FOCUS_RING} ${
                    active
                      ? 'bg-kumi-surface-subtle text-kumi-fg shadow-xs'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  <Icon size={12} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              )
            })}
          </div>
        </section>

        {/* 9 Theme Presets */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '调色板预设（9 套）' : 'Theme Presets (9)'}
            </span>
            <span className="font-mono text-[10.5px] text-kumi-fg-muted">
              {settings.themePreset}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {Object.values(KUMI_THEME_PRESETS).map((preset) => {
              const active = settings.themePreset === preset.id
              const palette = resolvedTheme === 'dark' ? preset.dark : preset.light
              const bgSwatch = palette.bg ?? (resolvedTheme === 'dark' ? '#0e0f12' : '#fafafa')
              const surfaceSwatch =
                palette.surface ?? (resolvedTheme === 'dark' ? '#15171b' : '#ffffff')
              const ringSwatch = palette.ring ?? (resolvedTheme === 'dark' ? '#7ba3be' : '#4b718a')
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateSettings({ themePreset: preset.id })}
                  className={`flex flex-col gap-1.5 rounded-kumi-md border p-2 text-start transition-colors ${FOCUS_RING} ${
                    active
                      ? 'border-kumi-ring bg-kumi-surface text-kumi-fg'
                      : 'border-kumi-border bg-kumi-surface/65 text-kumi-fg-muted hover:border-kumi-border-strong hover:text-kumi-fg'
                  }`}
                >
                  <span className="flex items-center gap-1" aria-hidden="true">
                    <span
                      className="h-3 w-3 rounded-full border border-kumi-fg/15"
                      style={{ backgroundColor: bgSwatch }}
                    />
                    <span
                      className="h-3 w-3 rounded-full border border-kumi-fg/15"
                      style={{ backgroundColor: surfaceSwatch }}
                    />
                    <span
                      className="h-3 w-3 rounded-full border border-kumi-fg/20"
                      style={{ backgroundColor: ringSwatch }}
                    />
                  </span>
                  <span className="truncate text-[11px] font-medium">
                    {isZh ? PRESET_LABEL_ZH[preset.id] : preset.name}
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        {/* Custom Accent */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '强调色覆写' : 'Custom Accent'}
            </span>
            {settings.customAccentColor ? (
              <button
                type="button"
                onClick={() => updateSettings({ customAccentColor: null })}
                className="text-[11px] text-kumi-ring hover:underline"
              >
                {isZh ? '恢复预设' : 'Reset'}
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {ACCENT_SWATCHES.map((swatch) => {
              const active = settings.customAccentColor?.toLowerCase() === swatch.hex
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={isZh ? swatch.labelZh : swatch.labelEn}
                  aria-label={isZh ? swatch.labelZh : swatch.labelEn}
                  onClick={() => updateSettings({ customAccentColor: swatch.hex })}
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full border-2 transition-transform ${FOCUS_RING} ${
                    active
                      ? 'scale-105 border-kumi-fg ring-2 ring-kumi-ring/35'
                      : 'border-kumi-fg/25 hover:scale-105 hover:border-kumi-fg/55'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                >
                  {active ? <Check size={11} className="text-white" aria-hidden="true" /> : null}
                </button>
              )
            })}
          </div>
          <input
            type="text"
            value={hexDraft}
            onChange={(ev) => handleHexInput(ev.target.value)}
            placeholder="#4b718a"
            aria-label={isZh ? '自定义 Hex 强调色' : 'Custom Hex accent color'}
            className={`mt-2 h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-[11.5px] text-kumi-fg ${FOCUS_RING}`}
          />
        </section>

        {/* Density & Direction */}
        <section className="grid grid-cols-2 gap-2.5">
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '密度' : 'Density'}
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface p-0.5">
              {(
                [
                  ['comfortable', isZh ? '舒适' : 'Comf'],
                  ['compact', isZh ? '紧凑' : 'Comp']
                ] as const
              ).map(([density, label]) => (
                <button
                  key={density}
                  type="button"
                  aria-pressed={settings.density === density}
                  onClick={() => updateSettings({ density })}
                  className={`h-6 rounded-kumi-sm text-[11px] font-medium transition-colors ${FOCUS_RING} ${
                    settings.density === density
                      ? 'bg-kumi-surface-subtle text-kumi-fg shadow-xs'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '方向' : 'Direction'}
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface p-0.5">
              {(['ltr', 'rtl'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  aria-pressed={settings.dir === dir}
                  onClick={() => updateSettings({ dir })}
                  className={`h-6 rounded-kumi-sm font-mono text-[11px] font-medium uppercase transition-colors ${FOCUS_RING} ${
                    settings.dir === dir
                      ? 'bg-kumi-surface-subtle text-kumi-fg shadow-xs'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  {dir}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Language & shadcn bridge */}
        <section className="space-y-2.5 border-t border-kumi-border/80 pt-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-kumi-fg">
              <Languages size={13} className="text-kumi-fg-muted" aria-hidden="true" />
              <span>{isZh ? '界面语言' : 'Language'}</span>
            </span>
            <div className="inline-flex rounded-kumi-md border border-kumi-border bg-kumi-surface p-0.5">
              {(
                [
                  ['zh-CN', '中文'],
                  ['en-US', 'EN']
                ] as const
              ).map(([lang, label]) => (
                <button
                  key={lang}
                  type="button"
                  aria-pressed={settings.language === lang}
                  onClick={() => updateSettings({ language: lang })}
                  className={`h-6 rounded-kumi-sm px-2 text-[11px] font-medium transition-colors ${FOCUS_RING} ${
                    settings.language === lang
                      ? 'bg-kumi-surface-subtle text-kumi-fg shadow-xs'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11.5px] font-medium text-kumi-fg">.kumi-shadcn-bridge</div>
              <div className="text-[10.5px] text-kumi-fg-muted">
                {isZh ? '映射 Tailwind v4 / shadcn 变量' : 'Map shadcn CSS variables'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.shadcnBridge}
              onClick={() => updateSettings({ shadcnBridge: !settings.shadcnBridge })}
              className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full border transition-colors ${FOCUS_RING} ${
                settings.shadcnBridge
                  ? 'border-kumi-ring bg-kumi-ring'
                  : 'border-kumi-border-strong bg-kumi-surface-subtle'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                  settings.shadcnBridge ? 'translate-x-4.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
        </section>
      </div>
    </aside>
  )
}
