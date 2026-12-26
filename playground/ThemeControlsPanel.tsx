// Right-panel live theme, built-in & saved named custom presets, visual color pickers, corner radius, code export, density, RTL, and shadcn-bridge controls for Kumi Playground (playground-only).
import {
  KUMI_THEME_PRESETS,
  KUMI_THEME_PRESET_IDS,
  type KumiRadiusPreset,
  type KumiThemePresetId
} from '@jeryfan/kumi/themes'
import {
  Check,
  ChevronDown,
  Code2,
  Copy,
  CopyPlus,
  Languages,
  Monitor,
  Moon,
  Pencil,
  Pipette,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Sun,
  Trash2,
  X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  EMPTY_CUSTOM_MODE_PALETTE,
  createSavedCustomThemeId,
  findActiveCustomTheme,
  generateThemeCodeSnippet,
  getContrastAccentFg,
  hasCustomThemeOverrides,
  isValidHexColor,
  resolveSavedCustomThemePreset,
  useStudioSettings,
  type PlaygroundThemeMode,
  type SavedCustomTheme,
  type SavedCustomThemeModePalette
} from './studioSettings.js'

const ACCENT_SWATCHES: readonly {
  readonly hex: string
  readonly labelZh: string
  readonly labelEn: string
}[] = [
  { hex: '#262522', labelZh: '暖炭墨', labelEn: 'Charcoal Ink' },
  { hex: '#2563eb', labelZh: '蔚蓝', labelEn: 'Azure' },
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

const RADIUS_OPTIONS: readonly {
  readonly id: KumiRadiusPreset
  readonly labelZh: string
  readonly labelEn: string
  readonly cornerClass: string
}[] = [
  { id: 'sharp', labelZh: '直角', labelEn: 'Sharp', cornerClass: 'rounded-tl-[1px]' },
  { id: 'default', labelZh: '默认', labelEn: 'Default', cornerClass: 'rounded-tl-[4px]' },
  { id: 'round', labelZh: '圆润', labelEn: 'Rounded', cornerClass: 'rounded-tl-[7px]' }
]

const SHORT_HEX_RE = /^#[0-9a-fA-F]{3}$/

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/25'

const PICKER_FOCUS_RING = 'focus-within:ring-2 focus-within:ring-kumi-ring/25'

function expandShortHex(value: string): string | null {
  if (!SHORT_HEX_RE.test(value)) return null
  const r = value[1] ?? '0'
  const g = value[2] ?? '0'
  const b = value[3] ?? '0'
  return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
}

interface ColorPickerRowProps {
  readonly label?: string
  readonly value: string | null
  readonly effectiveColor: string
  readonly onChange: (next: string | null) => void
  readonly pickerAriaLabel: string
  readonly hexAriaLabel: string
  readonly resetAriaLabel: string
}

function ColorPickerRow({
  label,
  value,
  effectiveColor,
  onChange,
  pickerAriaLabel,
  hexAriaLabel,
  resetAriaLabel
}: ColorPickerRowProps): ReactNode {
  const [draft, setDraft] = useState(value ?? '')

  useEffect(() => {
    setDraft(value ?? '')
  }, [value])

  const handleTextChange = (raw: string) => {
    setDraft(raw)
    const trimmed = raw.trim()
    if (!trimmed) {
      onChange(null)
      return
    }
    const normalized = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
    if (isValidHexColor(normalized)) {
      onChange(normalized.toLowerCase())
    }
  }

  const handleTextBlur = () => {
    const trimmed = draft.trim()
    if (!trimmed) {
      setDraft('')
      if (value !== null) onChange(null)
      return
    }
    const normalized = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
    if (isValidHexColor(normalized)) {
      const lowered = normalized.toLowerCase()
      setDraft(lowered)
      if (lowered !== value) onChange(lowered)
      return
    }
    const expanded = expandShortHex(normalized)
    if (expanded) {
      setDraft(expanded)
      onChange(expanded)
      return
    }
    setDraft(value ?? '')
  }

  return (
    <div className="space-y-1">
      {label ? (
        <div className="flex items-center justify-between text-[11px] text-kumi-fg-muted">
          <span>{label}</span>
          <span className="font-mono text-[10px] opacity-75">{value ?? effectiveColor}</span>
        </div>
      ) : null}
      <div className="flex items-center gap-1.5">
        <label
          title={pickerAriaLabel}
          className={`relative inline-flex h-7 w-9 flex-shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border transition-colors ${PICKER_FOCUS_RING} ${
            value
              ? 'border-kumi-ring/80 shadow-xs'
              : 'border-kumi-border/80 hover:border-kumi-border-strong'
          }`}
          style={{ backgroundColor: effectiveColor }}
        >
          <input
            type="color"
            value={effectiveColor}
            aria-label={pickerAriaLabel}
            onChange={(ev) => onChange(ev.target.value.toLowerCase())}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
          <Pipette
            size={11}
            aria-hidden="true"
            className="pointer-events-none opacity-80"
            style={{ color: getContrastAccentFg(effectiveColor) }}
          />
        </label>

        <input
          type="text"
          value={draft}
          onChange={(ev) => handleTextChange(ev.target.value)}
          onBlur={handleTextBlur}
          placeholder={effectiveColor}
          aria-label={hexAriaLabel}
          spellCheck={false}
          autoComplete="off"
          className={`h-7 min-w-0 flex-1 rounded-lg border border-kumi-border/75 bg-kumi-surface px-2.5 font-mono text-[11.5px] text-kumi-fg placeholder:text-kumi-fg-muted/60 transition-colors focus:border-kumi-ring/60 focus:outline-none focus:ring-2 focus:ring-kumi-ring/15`}
        />

        {value ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            title={resetAriaLabel}
            aria-label={resetAriaLabel}
            className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
          >
            <X size={12} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  )
}

export interface ThemeControlsPanelProps {
  readonly onClose: () => void
}

export function ThemeControlsPanel({ onClose }: ThemeControlsPanelProps): ReactNode {
  const { settings, resolvedTheme, updateSettings, resetSettings } = useStudioSettings()
  const isZh = settings.language === 'zh-CN'

  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const [showSnippet, setShowSnippet] = useState(false)
  const [creatorOpen, setCreatorOpen] = useState(false)
  const [creatorSource, setCreatorSource] = useState<'current' | 'scratch'>('current')
  const [creatorName, setCreatorName] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState('')
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const activeCustomTheme = findActiveCustomTheme(settings)

  useEffect(() => {
    setRenaming(false)
    setRenameDraft(activeCustomTheme?.name ?? '')
  }, [activeCustomTheme?.id, activeCustomTheme?.name])

  const basePresetId = activeCustomTheme ? activeCustomTheme.basePreset : settings.themePreset
  const basePreset = KUMI_THEME_PRESETS[basePresetId]
  const basePalette = resolvedTheme === 'dark' ? basePreset.dark : basePreset.light

  const currentAccent = activeCustomTheme
    ? activeCustomTheme[resolvedTheme].accentColor
    : settings.customAccentColor
  const currentBg = activeCustomTheme
    ? activeCustomTheme[resolvedTheme].bgColor
    : settings.customBgColor
  const currentSurface = activeCustomTheme
    ? activeCustomTheme[resolvedTheme].surfaceColor
    : settings.customSurfaceColor
  const currentRadius = activeCustomTheme ? activeCustomTheme.radius : settings.customRadius

  const effectiveAccent =
    currentAccent ?? basePalette.accent ?? (resolvedTheme === 'dark' ? '#f4f4f5' : '#18181b')
  const effectiveBg =
    currentBg ?? basePalette.bg ?? (resolvedTheme === 'dark' ? '#0e0f12' : '#fafafa')
  const effectiveSurface =
    currentSurface ?? basePalette.surface ?? (resolvedTheme === 'dark' ? '#15171b' : '#ffffff')

  const isCustomActive = hasCustomThemeOverrides(settings)
  const isAdHocCustomized = !activeCustomTheme && isCustomActive
  const isAccentSwatchPreset = ACCENT_SWATCHES.some(
    (swatch) => swatch.hex === currentAccent?.toLowerCase()
  )
  const hasSurfaceCustomization = Boolean(currentBg || currentSurface)

  const themeCodeSnippet = useMemo(
    () => generateThemeCodeSnippet(settings, resolvedTheme),
    [resolvedTheme, settings]
  )

  const mutateActiveCustomTheme = (updater: (theme: SavedCustomTheme) => SavedCustomTheme) => {
    if (!activeCustomTheme) return
    const updated = updater(activeCustomTheme)
    const nextList = settings.savedCustomThemes.map((item) =>
      item.id === updated.id ? updated : item
    )
    const activeModePalette = updated[resolvedTheme]
    updateSettings({
      themePreset: updated.basePreset,
      savedCustomThemes: nextList,
      customAccentColor: activeModePalette.accentColor,
      customBgColor: activeModePalette.bgColor,
      customSurfaceColor: activeModePalette.surfaceColor,
      customRadius: updated.radius
    })
  }

  const updateCurrentModePalette = (patch: Partial<SavedCustomThemeModePalette>) => {
    if (activeCustomTheme) {
      mutateActiveCustomTheme((theme) => ({
        ...theme,
        [resolvedTheme]: {
          ...theme[resolvedTheme],
          ...patch
        }
      }))
      return
    }
    updateSettings({
      ...('accentColor' in patch ? { customAccentColor: patch.accentColor ?? null } : {}),
      ...('bgColor' in patch ? { customBgColor: patch.bgColor ?? null } : {}),
      ...('surfaceColor' in patch ? { customSurfaceColor: patch.surfaceColor ?? null } : {})
    })
  }

  const handleSelectBuiltInPreset = (presetId: KumiThemePresetId) => {
    if (activeCustomTheme) {
      updateSettings({
        themePreset: presetId,
        activeCustomThemeId: null,
        customAccentColor: null,
        customBgColor: null,
        customSurfaceColor: null,
        customRadius: 'default'
      })
      return
    }
    updateSettings({ themePreset: presetId, activeCustomThemeId: null })
  }

  const handleSelectSavedTheme = (theme: SavedCustomTheme) => {
    const modePalette = theme[resolvedTheme]
    updateSettings({
      themePreset: theme.basePreset,
      activeCustomThemeId: theme.id,
      customAccentColor: modePalette.accentColor,
      customBgColor: modePalette.bgColor,
      customSurfaceColor: modePalette.surfaceColor,
      customRadius: theme.radius
    })
  }

  const openCreator = (source: 'current' | 'scratch') => {
    const nextNum = settings.savedCustomThemes.length + 1
    setCreatorSource(source)
    setCreatorName(isZh ? `自定义主题 ${nextNum}` : `Custom Theme ${nextNum}`)
    setCreatorOpen(true)
  }

  const handleCreateCustomTheme = () => {
    const nextNum = settings.savedCustomThemes.length + 1
    const fallbackName = isZh ? `自定义主题 ${nextNum}` : `Custom Theme ${nextNum}`
    const finalName = creatorName.trim() || fallbackName
    const id = createSavedCustomThemeId(finalName, settings.savedCustomThemes)

    let created: SavedCustomTheme
    if (creatorSource === 'scratch') {
      created = {
        id,
        name: finalName,
        basePreset: 'neutral',
        radius: 'default',
        light: EMPTY_CUSTOM_MODE_PALETTE,
        dark: EMPTY_CUSTOM_MODE_PALETTE
      }
    } else if (activeCustomTheme) {
      created = {
        ...activeCustomTheme,
        id,
        name: finalName
      }
    } else {
      const currentModePalette: SavedCustomThemeModePalette = {
        accentColor: settings.customAccentColor,
        bgColor: settings.customBgColor,
        surfaceColor: settings.customSurfaceColor
      }
      const otherModePalette: SavedCustomThemeModePalette = {
        accentColor: settings.customAccentColor,
        bgColor: null,
        surfaceColor: null
      }
      created = {
        id,
        name: finalName,
        basePreset: settings.themePreset,
        radius: settings.customRadius,
        light: resolvedTheme === 'light' ? currentModePalette : otherModePalette,
        dark: resolvedTheme === 'dark' ? currentModePalette : otherModePalette
      }
    }

    const activeModePalette = created[resolvedTheme]
    updateSettings({
      themePreset: created.basePreset,
      activeCustomThemeId: created.id,
      savedCustomThemes: [...settings.savedCustomThemes, created],
      customAccentColor: activeModePalette.accentColor,
      customBgColor: activeModePalette.bgColor,
      customSurfaceColor: activeModePalette.surfaceColor,
      customRadius: created.radius
    })
    setCreatorOpen(false)
    setCreatorName('')
  }

  const handleCommitRename = () => {
    if (!activeCustomTheme) {
      setRenaming(false)
      return
    }
    const trimmed = renameDraft.trim()
    if (trimmed.length > 0 && trimmed !== activeCustomTheme.name) {
      mutateActiveCustomTheme((theme) => ({ ...theme, name: trimmed }))
    }
    setRenaming(false)
  }

  const handleDuplicateActiveTheme = () => {
    if (!activeCustomTheme) return
    const copyName = isZh ? `${activeCustomTheme.name} 副本` : `${activeCustomTheme.name} Copy`
    const id = createSavedCustomThemeId(copyName, settings.savedCustomThemes)
    const duplicated: SavedCustomTheme = {
      ...activeCustomTheme,
      id,
      name: copyName
    }
    updateSettings({
      savedCustomThemes: [...settings.savedCustomThemes, duplicated],
      activeCustomThemeId: duplicated.id
    })
  }

  const handleDeleteSavedTheme = (themeId: string) => {
    const target = settings.savedCustomThemes.find((item) => item.id === themeId)
    const remaining = settings.savedCustomThemes.filter((item) => item.id !== themeId)
    if (settings.activeCustomThemeId === themeId) {
      updateSettings({
        savedCustomThemes: remaining,
        activeCustomThemeId: null,
        themePreset: target?.basePreset ?? 'warm-paper',
        customAccentColor: null,
        customBgColor: null,
        customSurfaceColor: null,
        customRadius: 'default'
      })
      return
    }
    updateSettings({ savedCustomThemes: remaining })
  }

  const handleCopyThemeCode = () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setCopyStatus('error')
      setShowSnippet(true)
      return
    }
    void navigator.clipboard
      .writeText(themeCodeSnippet)
      .then(() => {
        setCopyStatus('copied')
        copyTimerRef.current = window.setTimeout(() => {
          setCopyStatus('idle')
          copyTimerRef.current = null
        }, 1800)
      })
      .catch(() => {
        // Why: surface clipboard denial explicitly and reveal the snippet for manual copy.
        setCopyStatus('error')
        setShowSnippet(true)
      })
  }

  return (
    <aside
      aria-label={isZh ? '主题与调试面板' : 'Theme & token controls'}
      className="flex h-full min-h-0 flex-col bg-kumi-bg text-kumi-fg"
    >
      <header className="flex h-12 flex-shrink-0 items-center justify-between border-b border-kumi-border/75 px-3.5">
        <span className="flex items-center gap-1.5 text-[12.5px] font-semibold tracking-tight text-kumi-fg">
          <span>{isZh ? '主题工作室' : 'Theme Studio'}</span>
          {isCustomActive ? (
            <span className="rounded-md bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-kumi-ring">
              {isZh ? '自定义' : 'Custom'}
            </span>
          ) : null}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={resetSettings}
            title={isZh ? '恢复默认设置' : 'Reset defaults'}
            aria-label={isZh ? '恢复默认设置' : 'Reset defaults'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
          >
            <RotateCcw size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title={isZh ? '收起调试面板' : 'Close panel'}
            aria-label={isZh ? '收起调试面板' : 'Close panel'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 text-xs">
        {/* Appearance Mode */}
        <section>
          <div className="mb-2 text-[11px] font-medium text-kumi-fg-muted">
            {isZh ? '明暗模式' : 'Color Mode'}
          </div>
          <div className="grid grid-cols-3 gap-0.5 rounded-lg border border-kumi-border/55 bg-kumi-surface-subtle/80 p-0.5">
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
                  className={`inline-flex h-6.5 items-center justify-center gap-1 rounded-[6px] text-[11.5px] font-medium transition-all ${FOCUS_RING} ${
                    active
                      ? 'bg-kumi-surface text-kumi-fg shadow-xs'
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

        {/* Built-in Presets (9) + Saved Custom Themes */}
        <section>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-kumi-fg-muted">
              {settings.savedCustomThemes.length > 0
                ? isZh
                  ? `主题预设 (${9 + settings.savedCustomThemes.length})`
                  : `Presets (${9 + settings.savedCustomThemes.length})`
                : isZh
                  ? '调色板预设'
                  : 'Presets'}
            </span>
            <span className="truncate font-mono text-[10.5px] text-kumi-fg-muted/80">
              {activeCustomTheme ? activeCustomTheme.id : settings.themePreset}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {Object.values(KUMI_THEME_PRESETS).map((preset) => {
              const active = !activeCustomTheme && settings.themePreset === preset.id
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
                  onClick={() => handleSelectBuiltInPreset(preset.id)}
                  className={`flex flex-col gap-1.5 rounded-lg border p-2 text-start transition-all ${FOCUS_RING} ${
                    active
                      ? 'border-kumi-ring/80 bg-kumi-surface text-kumi-fg shadow-xs'
                      : 'border-kumi-border/65 bg-kumi-surface/65 text-kumi-fg-muted hover:border-kumi-border-strong/75 hover:bg-kumi-surface hover:text-kumi-fg'
                  }`}
                >
                  <span className="flex items-center gap-1" aria-hidden="true">
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-kumi-fg/15"
                      style={{ backgroundColor: bgSwatch }}
                    />
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-kumi-fg/15"
                      style={{ backgroundColor: surfaceSwatch }}
                    />
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-kumi-fg/20"
                      style={{ backgroundColor: ringSwatch }}
                    />
                  </span>
                  <span className="truncate text-[11px] font-medium">
                    {isZh ? PRESET_LABEL_ZH[preset.id] : preset.name}
                  </span>
                </button>
              )
            })}

            {/* User-saved named custom themes alongside built-in presets */}
            {settings.savedCustomThemes.map((saved) => {
              const active = activeCustomTheme?.id === saved.id
              const resolvedPreset = resolveSavedCustomThemePreset(saved)
              const palette = resolvedTheme === 'dark' ? resolvedPreset.dark : resolvedPreset.light
              const bgSwatch = palette.bg ?? (resolvedTheme === 'dark' ? '#0e0f12' : '#fafafa')
              const surfaceSwatch =
                palette.surface ?? (resolvedTheme === 'dark' ? '#15171b' : '#ffffff')
              const ringSwatch =
                palette.accent ?? palette.ring ?? (resolvedTheme === 'dark' ? '#7ba3be' : '#4b718a')
              return (
                <div
                  key={saved.id}
                  className={`group relative flex flex-col rounded-lg border transition-all ${
                    active
                      ? 'border-kumi-ring/80 bg-kumi-surface text-kumi-fg shadow-xs'
                      : 'border-kumi-border/65 bg-kumi-surface/65 text-kumi-fg-muted hover:border-kumi-border-strong/75 hover:bg-kumi-surface hover:text-kumi-fg'
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectSavedTheme(saved)}
                    className={`flex w-full flex-col gap-1.5 rounded-lg p-2 text-start ${FOCUS_RING}`}
                  >
                    <span className="flex items-center gap-1" aria-hidden="true">
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-kumi-fg/15"
                        style={{ backgroundColor: bgSwatch }}
                      />
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-kumi-fg/15"
                        style={{ backgroundColor: surfaceSwatch }}
                      />
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-kumi-fg/20"
                        style={{ backgroundColor: ringSwatch }}
                      />
                    </span>
                    <span className="flex w-full items-center gap-1 truncate text-[11px] font-medium">
                      <Sparkles
                        size={10}
                        className="flex-shrink-0 text-kumi-ring"
                        aria-hidden="true"
                      />
                      <span className="truncate">{saved.name}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSavedTheme(saved.id)}
                    title={isZh ? `删除「${saved.name}」` : `Delete "${saved.name}"`}
                    aria-label={isZh ? `删除「${saved.name}」` : `Delete "${saved.name}"`}
                    className={`absolute top-1 right-1 inline-flex h-4 w-4 items-center justify-center rounded text-kumi-fg-muted opacity-0 transition-opacity group-hover:opacity-100 hover:bg-kumi-surface-hover hover:text-kumi-danger focus-visible:opacity-100 ${FOCUS_RING}`}
                  >
                    <X size={10} aria-hidden="true" />
                  </button>
                </div>
              )
            })}

            {/* Create new custom theme card */}
            <button
              type="button"
              onClick={() => openCreator(isAdHocCustomized ? 'current' : 'scratch')}
              aria-expanded={creatorOpen}
              className={`flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-kumi-border-strong/70 bg-kumi-surface/35 p-2 text-kumi-fg-muted transition-colors hover:border-kumi-ring/70 hover:bg-kumi-surface hover:text-kumi-fg ${FOCUS_RING}`}
            >
              <Plus size={13.5} aria-hidden="true" />
              <span className="text-[11px] font-medium">{isZh ? '新建' : 'New'}</span>
            </button>
          </div>

          {/* Inline creator drawer */}
          {creatorOpen ? (
            <div className="mt-2.5 space-y-2 rounded-lg border border-kumi-border/80 bg-kumi-surface p-2.5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-kumi-fg">
                  {isZh ? '新建自定义主题' : 'Create Custom Theme'}
                </span>
                <button
                  type="button"
                  onClick={() => setCreatorOpen(false)}
                  aria-label={isZh ? '取消创建' : 'Cancel'}
                  className={`inline-flex h-5 w-5 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-0.5 rounded-lg border border-kumi-border/55 bg-kumi-surface-subtle/80 p-0.5">
                {(
                  [
                    ['current', isZh ? '基于当前' : 'From Current'],
                    ['scratch', isZh ? '从空白创建' : 'From Scratch']
                  ] as const
                ).map(([src, label]) => (
                  <button
                    key={src}
                    type="button"
                    aria-pressed={creatorSource === src}
                    onClick={() => setCreatorSource(src)}
                    className={`h-6 rounded-[5px] text-[10.5px] font-medium transition-all ${FOCUS_RING} ${
                      creatorSource === src
                        ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                        : 'text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={creatorName}
                  onChange={(ev) => setCreatorName(ev.target.value)}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter') handleCreateCustomTheme()
                    if (ev.key === 'Escape') setCreatorOpen(false)
                  }}
                  maxLength={40}
                  placeholder={isZh ? '输入主题名称…' : 'Theme name…'}
                  aria-label={isZh ? '自定义主题名称' : 'Custom theme name'}
                  className="h-7 min-w-0 flex-1 rounded-lg border border-kumi-border/75 bg-kumi-bg px-2.5 text-[11.5px] text-kumi-fg transition-colors focus:border-kumi-ring/60 focus:outline-none focus:ring-2 focus:ring-kumi-ring/15"
                />
                <button
                  type="button"
                  onClick={handleCreateCustomTheme}
                  className={`inline-flex h-7 flex-shrink-0 items-center justify-center gap-1 rounded-lg bg-kumi-accent px-2.5 text-[11px] font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 ${FOCUS_RING}`}
                >
                  <Check size={11} aria-hidden="true" />
                  <span>{isZh ? '保存' : 'Save'}</span>
                </button>
              </div>
            </div>
          ) : null}

          {/* Active saved custom theme editor bar */}
          {activeCustomTheme ? (
            <div className="mt-2.5 space-y-2 rounded-lg border border-kumi-border/75 bg-kumi-surface p-2.5">
              <div className="flex items-center justify-between gap-1.5">
                {renaming ? (
                  <div className="flex min-w-0 flex-1 items-center gap-1">
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(ev) => setRenameDraft(ev.target.value)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter') handleCommitRename()
                        if (ev.key === 'Escape') {
                          setRenameDraft(activeCustomTheme.name)
                          setRenaming(false)
                        }
                      }}
                      onBlur={handleCommitRename}
                      maxLength={40}
                      aria-label={isZh ? '重命名主题' : 'Rename theme'}
                      className={`h-6 min-w-0 flex-1 rounded-kumi-sm border border-kumi-ring bg-kumi-bg px-1.5 text-[11px] text-kumi-fg ${FOCUS_RING}`}
                    />
                    <button
                      type="button"
                      onClick={handleCommitRename}
                      aria-label={isZh ? '确认重命名' : 'Confirm rename'}
                      className={`inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm bg-kumi-surface-subtle text-kumi-fg ${FOCUS_RING}`}
                    >
                      <Check size={11} aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Sparkles
                      size={12}
                      className="flex-shrink-0 text-kumi-ring"
                      aria-hidden="true"
                    />
                    <span className="truncate text-[11.5px] font-semibold text-kumi-fg">
                      {activeCustomTheme.name}
                    </span>
                  </div>
                )}

                {!renaming ? (
                  <div className="flex flex-shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setRenameDraft(activeCustomTheme.name)
                        setRenaming(true)
                      }}
                      title={isZh ? '重命名主题' : 'Rename theme'}
                      aria-label={isZh ? '重命名主题' : 'Rename theme'}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
                    >
                      <Pencil size={11} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={handleDuplicateActiveTheme}
                      title={isZh ? '复制此主题' : 'Duplicate theme'}
                      aria-label={isZh ? '复制此主题' : 'Duplicate theme'}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${FOCUS_RING}`}
                    >
                      <CopyPlus size={11} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSavedTheme(activeCustomTheme.id)}
                      title={isZh ? '删除此主题' : 'Delete theme'}
                      aria-label={isZh ? '删除此主题' : 'Delete theme'}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-danger ${FOCUS_RING}`}
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 text-kumi-fg-muted">
                  <span className="flex-shrink-0">{isZh ? '继承底色' : 'Extends'}</span>
                  <BasePresetDropdown
                    value={activeCustomTheme.basePreset}
                    resolvedTheme={resolvedTheme}
                    isZh={isZh}
                    onChange={(nextBase) => {
                      mutateActiveCustomTheme((theme) => ({ ...theme, basePreset: nextBase }))
                    }}
                  />
                </div>
                <span className="flex-shrink-0 rounded-kumi-sm bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-kumi-fg-muted">
                  {resolvedTheme === 'dark'
                    ? isZh
                      ? '深色配色'
                      : 'Dark mode'
                    : isZh
                      ? '浅色配色'
                      : 'Light mode'}
                </span>
              </div>
            </div>
          ) : null}
        </section>

        {/* Custom Accent / Brand Color */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '品牌强调色' : 'Accent / Brand Color'}
            </span>
            {currentAccent ? (
              <button
                type="button"
                onClick={() => updateCurrentModePalette({ accentColor: null })}
                className="text-[11px] text-kumi-ring hover:underline"
              >
                {isZh ? '恢复预设' : 'Reset'}
              </button>
            ) : null}
          </div>

          <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
            {ACCENT_SWATCHES.map((swatch) => {
              const active = currentAccent?.toLowerCase() === swatch.hex
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={isZh ? swatch.labelZh : swatch.labelEn}
                  aria-label={isZh ? swatch.labelZh : swatch.labelEn}
                  aria-pressed={active}
                  onClick={() => updateCurrentModePalette({ accentColor: swatch.hex })}
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full border-2 transition-transform ${FOCUS_RING} ${
                    active
                      ? 'scale-105 border-kumi-fg ring-2 ring-kumi-ring/35'
                      : 'border-kumi-fg/20 hover:scale-105 hover:border-kumi-fg/55'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                >
                  {active ? (
                    <Check
                      size={11}
                      style={{ color: getContrastAccentFg(swatch.hex) }}
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              )
            })}

            {/* Native visual spectrum wheel swatch */}
            <label
              title={isZh ? '自由取色器' : 'Pick any custom color'}
              className={`relative inline-flex h-6 w-6 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 transition-transform hover:scale-105 ${PICKER_FOCUS_RING} ${
                currentAccent && !isAccentSwatchPreset
                  ? 'scale-105 border-kumi-fg ring-2 ring-kumi-ring/35'
                  : 'border-kumi-border-strong'
              }`}
              style={{
                background:
                  currentAccent && !isAccentSwatchPreset
                    ? currentAccent
                    : 'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ec4899, #ef4444)'
              }}
            >
              <input
                type="color"
                value={effectiveAccent}
                aria-label={isZh ? '打开强调色取色器' : 'Open accent color picker'}
                onChange={(ev) =>
                  updateCurrentModePalette({ accentColor: ev.target.value.toLowerCase() })
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
              <Pipette
                size={11}
                aria-hidden="true"
                className="pointer-events-none drop-shadow-xs"
                style={{
                  color:
                    currentAccent && !isAccentSwatchPreset
                      ? getContrastAccentFg(currentAccent)
                      : '#ffffff'
                }}
              />
            </label>
          </div>

          <ColorPickerRow
            value={currentAccent}
            effectiveColor={effectiveAccent}
            onChange={(next) => updateCurrentModePalette({ accentColor: next })}
            pickerAriaLabel={isZh ? '选择自定义强调色' : 'Pick custom accent color'}
            hexAriaLabel={isZh ? '自定义 Hex 强调色' : 'Custom Hex accent color'}
            resetAriaLabel={isZh ? '清除自定义强调色' : 'Clear custom accent color'}
          />
        </section>

        {/* Canvas Background & Card Surface */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '画布与卡片底色' : 'Canvas & Surface'}
            </span>
            {hasSurfaceCustomization ? (
              <button
                type="button"
                onClick={() => updateCurrentModePalette({ bgColor: null, surfaceColor: null })}
                className="text-[11px] text-kumi-ring hover:underline"
              >
                {isZh ? '恢复预设' : 'Reset'}
              </button>
            ) : null}
          </div>

          <div className="space-y-2.5">
            <ColorPickerRow
              label={isZh ? '画布背景 (--kumi-bg)' : 'Canvas (--kumi-bg)'}
              value={currentBg}
              effectiveColor={effectiveBg}
              onChange={(next) => updateCurrentModePalette({ bgColor: next })}
              pickerAriaLabel={isZh ? '选择画布背景色' : 'Pick canvas background color'}
              hexAriaLabel={isZh ? '画布背景 Hex 颜色' : 'Canvas background Hex color'}
              resetAriaLabel={isZh ? '重置画布背景色' : 'Reset canvas background color'}
            />
            <ColorPickerRow
              label={isZh ? '卡片表面 (--kumi-surface)' : 'Surface (--kumi-surface)'}
              value={currentSurface}
              effectiveColor={effectiveSurface}
              onChange={(next) => updateCurrentModePalette({ surfaceColor: next })}
              pickerAriaLabel={isZh ? '选择卡片表面色' : 'Pick card surface color'}
              hexAriaLabel={isZh ? '卡片表面 Hex 颜色' : 'Card surface Hex color'}
              resetAriaLabel={isZh ? '重置卡片表面色' : 'Reset card surface color'}
            />
          </div>
          {hasSurfaceCustomization ? (
            <p className="mt-1.5 text-[10.5px] leading-snug text-kumi-fg-muted">
              {isZh
                ? '已自动推导次级表面、悬停、边框与高对比度文本色。'
                : 'Auto-derived subtle surface, hover tint, borders & accessible ink.'}
            </p>
          ) : null}
        </section>

        {/* Corner Radius */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '圆角风格' : 'Corner Radius'}
            </span>
            {currentRadius !== 'default' ? (
              <button
                type="button"
                onClick={() =>
                  activeCustomTheme
                    ? mutateActiveCustomTheme((theme) => ({ ...theme, radius: 'default' }))
                    : updateSettings({ customRadius: 'default' })
                }
                className="text-[11px] text-kumi-ring hover:underline"
              >
                {isZh ? '恢复默认' : 'Reset'}
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-3 gap-0.5 rounded-lg border border-kumi-border/55 bg-kumi-surface-subtle/80 p-0.5">
            {RADIUS_OPTIONS.map((option) => {
              const active = currentRadius === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    activeCustomTheme
                      ? mutateActiveCustomTheme((theme) => ({ ...theme, radius: option.id }))
                      : updateSettings({ customRadius: option.id })
                  }
                  className={`inline-flex h-6.5 items-center justify-center gap-1.5 rounded-[6px] text-[11.5px] font-medium transition-all ${FOCUS_RING} ${
                    active
                      ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-block h-2.5 w-2.5 border-t-[1.5px] border-l-[1.5px] border-current ${option.cornerClass}`}
                  />
                  <span>{isZh ? option.labelZh : option.labelEn}</span>
                </button>
              )
            })}
          </div>
        </section>

        {/* Save as Custom Theme + One-Click Copy Theme Code */}
        <section className="space-y-2">
          {isAdHocCustomized ? (
            <button
              type="button"
              onClick={() => openCreator('current')}
              className={`inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-kumi-border/80 bg-kumi-surface px-3 text-[11.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/60 hover:bg-kumi-surface-hover ${FOCUS_RING}`}
            >
              <Save size={12.5} className="text-kumi-ring" aria-hidden="true" />
              <span>{isZh ? '保存当前配色为自定义主题' : 'Save Current as Custom Theme'}</span>
            </button>
          ) : null}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyThemeCode}
              className={`inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-kumi-accent px-3 text-[11.5px] font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 ${FOCUS_RING}`}
            >
              {copyStatus === 'copied' ? (
                <>
                  <Check size={13} aria-hidden="true" />
                  <span>{isZh ? '已复制主题代码' : 'Copied Theme Code'}</span>
                </>
              ) : (
                <>
                  <Copy size={13} aria-hidden="true" />
                  <span>{isZh ? '复制主题代码' : 'Copy Theme Code'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              aria-expanded={showSnippet}
              onClick={() => setShowSnippet((prev) => !prev)}
              title={isZh ? '预览主题代码' : 'Preview theme code'}
              aria-label={isZh ? '预览主题代码' : 'Preview theme code'}
              className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border transition-colors ${FOCUS_RING} ${
                showSnippet
                  ? 'border-kumi-ring/70 bg-kumi-surface-subtle text-kumi-fg'
                  : 'border-kumi-border/75 bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <Code2 size={13} aria-hidden="true" />
            </button>
          </div>
          {copyStatus === 'error' ? (
            <p className="text-[10.5px] text-kumi-warning">
              {isZh
                ? '当前环境无法访问剪贴板，请直接复制下方代码。'
                : 'Clipboard unavailable in this context — copy the snippet below.'}
            </p>
          ) : null}
          {showSnippet ? (
            <pre className="max-h-52 overflow-auto rounded-lg border border-kumi-border/75 bg-kumi-surface p-2.5 font-mono text-[10.5px] leading-relaxed text-kumi-fg">
              <code>{themeCodeSnippet}</code>
            </pre>
          ) : null}
        </section>

        {/* Density & Direction */}
        <section className="grid grid-cols-2 gap-2.5 border-t border-kumi-border/60 pt-4">
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-kumi-fg-muted">
              {isZh ? '密度' : 'Density'}
            </div>
            <div className="grid grid-cols-2 gap-0.5 rounded-lg border border-kumi-border/55 bg-kumi-surface-subtle/80 p-0.5">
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
                  className={`h-6 rounded-[5px] text-[11px] font-medium transition-all ${FOCUS_RING} ${
                    settings.density === density
                      ? 'bg-kumi-surface text-kumi-fg shadow-xs'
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
            <div className="grid grid-cols-2 gap-0.5 rounded-lg border border-kumi-border/55 bg-kumi-surface-subtle/80 p-0.5">
              {(['ltr', 'rtl'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  aria-pressed={settings.dir === dir}
                  onClick={() => updateSettings({ dir })}
                  className={`h-6 rounded-[5px] font-mono text-[11px] font-medium uppercase transition-all ${FOCUS_RING} ${
                    settings.dir === dir
                      ? 'bg-kumi-surface text-kumi-fg shadow-xs'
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
        <section className="space-y-3 border-t border-kumi-border/60 pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-kumi-fg">
              <Languages size={13} className="text-kumi-fg-muted" aria-hidden="true" />
              <span>{isZh ? '界面语言' : 'Language'}</span>
            </span>
            <div className="inline-flex gap-0.5 rounded-lg border border-kumi-border/55 bg-kumi-surface-subtle/80 p-0.5">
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
                  className={`h-6 rounded-[5px] px-2 text-[11px] font-medium transition-all ${FOCUS_RING} ${
                    settings.language === lang
                      ? 'bg-kumi-surface text-kumi-fg shadow-xs'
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
                  : 'border-kumi-border-strong/75 bg-kumi-surface-subtle'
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

function BasePresetDropdown({
  value,
  resolvedTheme,
  isZh,
  onChange
}: {
  readonly value: KumiThemePresetId
  readonly resolvedTheme: 'light' | 'dark'
  readonly isZh: boolean
  readonly onChange: (next: KumiThemePresetId) => void
}): ReactNode {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (ev: PointerEvent) => {
      if (rootRef.current && ev.target instanceof Node && !rootRef.current.contains(ev.target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const getLabel = (id: KumiThemePresetId) =>
    id === 'neutral'
      ? isZh
        ? '空白中性 (从零)'
        : 'Neutral (Scratch)'
      : isZh
        ? PRESET_LABEL_ZH[id]
        : KUMI_THEME_PRESETS[id].name

  const currentPalette = KUMI_THEME_PRESETS[value][resolvedTheme]
  const currentSwatch = currentPalette.ring ?? currentPalette.accent ?? '#5b6b82'

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={isZh ? '选择继承的基础预设' : 'Base preset to extend'}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex h-6 w-full items-center justify-between gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-bg px-2 text-[10.5px] text-kumi-fg transition-colors hover:border-kumi-border-strong ${FOCUS_RING}`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 flex-shrink-0 rounded-full border border-kumi-fg/20"
            style={{ backgroundColor: currentSwatch }}
          />
          <span className="truncate">{getLabel(value)}</span>
        </span>
        <ChevronDown
          size={11}
          aria-hidden="true"
          className={`flex-shrink-0 text-kumi-fg-muted transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label={isZh ? '基础预设列表' : 'Base presets'}
          className="absolute start-0 top-full z-50 mt-1 max-h-52 w-full min-w-[152px] overflow-y-auto rounded-kumi-md border border-kumi-border bg-kumi-surface p-1 shadow-lg"
        >
          {KUMI_THEME_PRESET_IDS.map((id) => {
            const selected = id === value
            const pal = KUMI_THEME_PRESETS[id][resolvedTheme]
            const swatch = pal.ring ?? pal.accent ?? '#5b6b82'
            return (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(id)
                  setOpen(false)
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-kumi-sm px-2 py-1.5 text-start text-[11px] transition-colors ${
                  selected
                    ? 'bg-kumi-surface-subtle font-medium text-kumi-fg'
                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 flex-shrink-0 rounded-full border border-kumi-fg/20"
                    style={{ backgroundColor: swatch }}
                  />
                  <span className="truncate">{getLabel(id)}</span>
                </span>
                {selected ? <Check size={11} className="flex-shrink-0 text-kumi-ring" /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
