// Unit tests for L0 theme variable generator and CSS/TS token parity.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  KUMI_THEME_PRESETS,
  KUMI_THEME_PRESET_IDS,
  KUMI_THEME_TOKEN_KEYS,
  createThemeVariables,
  getThemePreset,
  getThemePresetVariables,
  warmPaperTheme
} from './index.js'

describe('createThemeVariables', () => {
  it('maps typed token overrides including ring and status colors to --kumi-* CSS custom properties', () => {
    const vars = createThemeVariables({
      accent: '#2563eb',
      accentFg: '#ffffff',
      ring: '#4b718a',
      success: '#16a34a',
      warning: '#d97706',
      info: '#2563eb',
      radiusMd: '10px',
      border: ''
    })

    expect(vars).toEqual({
      [KUMI_THEME_TOKEN_KEYS.accent]: '#2563eb',
      [KUMI_THEME_TOKEN_KEYS.accentFg]: '#ffffff',
      [KUMI_THEME_TOKEN_KEYS.ring]: '#4b718a',
      [KUMI_THEME_TOKEN_KEYS.success]: '#16a34a',
      [KUMI_THEME_TOKEN_KEYS.warning]: '#d97706',
      [KUMI_THEME_TOKEN_KEYS.info]: '#2563eb',
      [KUMI_THEME_TOKEN_KEYS.radiusMd]: '10px'
    })
    expect(KUMI_THEME_TOKEN_KEYS.border in vars).toBe(false)
  })

  it('stays 1:1 synchronized with --kumi-* declarations in src/tokens.css', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../tokens.css'), 'utf8')
    const rootBlockMatch = css.match(/:root,\s*:host\s*\{([\s\S]*?)\}/)
    expect(rootBlockMatch).not.toBeNull()
    const cssVars = new Set(
      Array.from(rootBlockMatch?.[1]?.matchAll(/(--kumi-[a-z0-9-]+)\s*:/g) ?? [], (m) => m[1])
    )
    const tsVars = new Set<string>(Object.values(KUMI_THEME_TOKEN_KEYS))
    expect(Array.from(cssVars).toSorted()).toEqual(Array.from(tsVars).toSorted())

    const lightBlockMatch = css.match(/\[data-theme='light'\]\s*\{([\s\S]*?)\}/)
    expect(lightBlockMatch).not.toBeNull()
    expect(rootBlockMatch?.[1]).toContain('--kumi-warning: #9a5b00;')
    expect(rootBlockMatch?.[1]).toContain('--kumi-danger: #c81e1e;')
    expect(lightBlockMatch?.[1]).toContain('--kumi-warning: #9a5b00;')
    expect(lightBlockMatch?.[1]).toContain('--kumi-danger: #c81e1e;')
  })
})

describe('KUMI_THEME_PRESETS', () => {
  it('provides light and dark variable sets for every preset and merges caller overrides last', () => {
    expect(KUMI_THEME_PRESET_IDS.length).toBe(Object.keys(KUMI_THEME_PRESETS).length)
    expect(getThemePresetVariables('neutral', 'light')).toEqual({})
    expect(getThemePresetVariables('neutral', 'dark')).toEqual({})

    for (const id of KUMI_THEME_PRESET_IDS) {
      const preset = getThemePreset(id)
      expect(preset.swatches).toHaveLength(4)
      if (id === 'neutral') continue
      const lightVars = getThemePresetVariables(id, 'light')
      const darkVars = getThemePresetVariables(id, 'dark')
      expect(lightVars['--kumi-accent']).toBeTruthy()
      expect(lightVars['--kumi-ring']).toBeTruthy()
      expect(darkVars['--kumi-accent']).toBeTruthy()
      expect(darkVars['--kumi-ring']).toBeTruthy()
      expect(lightVars['--kumi-bg']).not.toBe(darkVars['--kumi-bg'])
    }

    const overridden = getThemePresetVariables('celadon', 'light', { ring: '#336699' })
    expect(overridden['--kumi-ring']).toBe('#336699')
    expect(overridden['--kumi-accent']).toBe('#4b718a')
  })

  it('exports warmPaperTheme with warm alabaster light and warm charcoal dark WCAG AA palettes', () => {
    expect(warmPaperTheme.id).toBe('warm-paper')
    expect(warmPaperTheme.name).toBe('Warm Paper')
    expect(getThemePreset('warm-paper')).toBe(warmPaperTheme)
    expect(KUMI_THEME_PRESETS['warm-paper']).toBe(warmPaperTheme)
    expect(KUMI_THEME_PRESET_IDS).toContain('warm-paper')

    const lightVars = getThemePresetVariables('warm-paper', 'light')
    expect(lightVars['--kumi-bg']).toBe('#faf9f7')
    expect(lightVars['--kumi-surface']).toBe('#ffffff')
    expect(lightVars['--kumi-surface-subtle']).toBe('#f2f1ed')
    expect(lightVars['--kumi-border']).toBe('#e7e5df')
    expect(lightVars['--kumi-border-strong']).toBe('#d6d3cb')
    expect(lightVars['--kumi-fg']).toBe('#1f1f1d')
    expect(lightVars['--kumi-fg-muted']).toBe('#6b6a65')
    expect(lightVars['--kumi-ring']).toBe('#5b6b82')
    expect(lightVars['--kumi-accent']).toBe('#262522')
    expect(lightVars['--kumi-accent-fg']).toBe('#ffffff')

    const darkVars = getThemePresetVariables('warm-paper', 'dark')
    expect(darkVars['--kumi-bg']).toBe('#161615')
    expect(darkVars['--kumi-surface']).toBe('#1d1c1a')
    expect(darkVars['--kumi-surface-subtle']).toBe('#262522')
    expect(darkVars['--kumi-surface-hover']).toBe('#2d2c29')
    expect(darkVars['--kumi-border']).toBe('#302f2b')
    expect(darkVars['--kumi-border-strong']).toBe('#44423d')
    expect(darkVars['--kumi-fg']).toBe('#ededeb')
    expect(darkVars['--kumi-fg-muted']).toBe('#9e9c95')
    expect(darkVars['--kumi-ring']).toBe('#8fa7c4')
    expect(darkVars['--kumi-accent']).toBe('#e8e6e0')
    expect(darkVars['--kumi-accent-fg']).toBe('#161615')

    const overridden = getThemePresetVariables('warm-paper', 'light', { accent: '#3a4a5e' })
    expect(overridden['--kumi-accent']).toBe('#3a4a5e')
    expect(overridden['--kumi-bg']).toBe('#faf9f7')

    for (const mode of ['light', 'dark'] as const) {
      const palette = warmPaperTheme[mode]
      const backgrounds = [palette.bg, palette.surface, palette.surfaceSubtle]
      const foregrounds = [
        palette.fg,
        palette.fgMuted,
        palette.ring,
        palette.info,
        palette.success,
        palette.warning,
        palette.danger
      ]
      for (const bg of backgrounds) {
        expect(bg).toBeTruthy()
        for (const fg of foregrounds) {
          expect(fg).toBeTruthy()
          if (bg && fg) {
            expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5)
          }
        }
      }
      if (palette.accent && palette.accentFg) {
        expect(contrastRatio(palette.accentFg, palette.accent)).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA)
  const lumB = relativeLuminance(hexB)
  const lighter = Math.max(lumA, lumB)
  const darker = Math.min(lumA, lumB)
  return (lighter + 0.05) / (darker + 0.05)
}

function relativeLuminance(hex: string): number {
  const parsed = Number.parseInt(hex.slice(1), 16)
  const channels = [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255].map((value) => {
    const normalized = value / 255
    return normalized <= 0.03928 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0)
}
