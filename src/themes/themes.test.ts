// Unit tests for L0 custom theme derivation, WCAG contrast guarantees, radius presets, and variable composition.
import { describe, expect, it } from 'vitest'
import {
  KUMI_RADIUS_PRESETS,
  KUMI_THEME_TOKEN_KEYS,
  createCustomThemeOverrides,
  createThemePreset,
  createThemeVariables,
  getThemePresetVariables
} from './index.js'

describe('createCustomThemeOverrides', () => {
  it('returns an empty override map when called with no custom options or default radius', () => {
    expect(createCustomThemeOverrides()).toEqual({})
    expect(createCustomThemeOverrides({})).toEqual({})
    expect(createCustomThemeOverrides({ mode: 'dark', radius: 'default' })).toEqual({})
    expect(createCustomThemeOverrides({ accent: '   ', bg: '', surface: '' })).toEqual({})
  })

  it('derives WCAG AA >= 4.5:1 accentFg, harmonious ring, and accent-tinted surfaceHover across all luminance ranges', () => {
    const sweep = [
      '#000000',
      '#1e293b',
      '#262522',
      '#4f46e5',
      '#7c3aed',
      '#2563eb',
      '#3b82f6',
      '#0d9488',
      '#059669',
      '#d97706',
      '#e11d48',
      '#84cc16',
      '#facc15',
      '#f4f4f5',
      '#ffffff'
    ]

    for (const hex of sweep) {
      const overrides = createCustomThemeOverrides({ mode: 'light', accent: hex })
      expect(overrides.accent).toBe(hex)
      expect(overrides.ring).toBe(hex)
      expect(overrides.accentFg).toMatch(/^#[0-9a-f]{6}$/)
      expect(overrides.surfaceHover).toMatch(/^rgba\(\d+, \d+, \d+, 0\.07\)$/)
      if (overrides.accentFg) {
        expect(contrastRatio(overrides.accentFg, hex)).toBeGreaterThanOrEqual(4.5)
      }
    }

    // Dark accents use crisp white ink; bright accents use deep obsidian ink.
    expect(createCustomThemeOverrides({ accent: '#4f46e5' }).accentFg).toBe('#ffffff')
    expect(createCustomThemeOverrides({ accent: '#facc15' }).accentFg).toBe('#050607')
  })

  it('expands 3-digit shorthand hex colors and normalizes casing', () => {
    const overrides = createCustomThemeOverrides({
      mode: 'light',
      accent: ' #38F ',
      ring: '#0A9'
    })

    expect(overrides.accent).toBe('#3388ff')
    expect(overrides.ring).toBe('#00aa99')
  })

  it('respects explicit ring override even when accent is provided or omitted', () => {
    const withAccent = createCustomThemeOverrides({
      accent: '#262522',
      ring: '#5b6b82'
    })
    expect(withAccent.accent).toBe('#262522')
    expect(withAccent.ring).toBe('#5b6b82')

    const ringOnly = createCustomThemeOverrides({ ring: '#4f46e5' })
    expect(ringOnly).toEqual({ ring: '#4f46e5' })
  })

  it('derives harmonious surface, surfaceSubtle, surfaceHover, border, and borderStrong from bg and surface', () => {
    const lightFromBg = createCustomThemeOverrides({ mode: 'light', bg: '#f0f5ff' })
    expect(lightFromBg.bg).toBe('#f0f5ff')
    expect(lightFromBg.surface).toMatch(/^#[0-9a-f]{6}$/)
    expect(lightFromBg.surfaceSubtle).toMatch(/^#[0-9a-f]{6}$/)
    expect(lightFromBg.border).toMatch(/^rgba\(/)
    expect(lightFromBg.borderStrong).toMatch(/^rgba\(/)
    expect(lightFromBg.surfaceHover).toMatch(/^rgba\(/)
    expect(lightFromBg.fg).toBeUndefined()

    const darkFromBg = createCustomThemeOverrides({ mode: 'dark', bg: '#0c1424' })
    expect(darkFromBg.bg).toBe('#0c1424')
    expect(darkFromBg.surface).toMatch(/^#[0-9a-f]{6}$/)
    expect(darkFromBg.surface).not.toBe('#0c1424')
    expect(darkFromBg.surfaceSubtle).toMatch(/^#[0-9a-f]{6}$/)
    expect(darkFromBg.surfaceSubtle).not.toBe(darkFromBg.surface)
    expect(darkFromBg.border).toMatch(/^rgba\(/)
    expect(darkFromBg.fg).toBeUndefined()

    const explicitSurface = createCustomThemeOverrides({
      mode: 'light',
      bg: '#eef2ff',
      surface: '#ffffff'
    })
    expect(explicitSurface.bg).toBe('#eef2ff')
    expect(explicitSurface.surface).toBe('#ffffff')
    expect(explicitSurface.surfaceSubtle).toBe('#f3f3f3')

    const surfaceOnly = createCustomThemeOverrides({
      mode: 'dark',
      surface: '#1c2433'
    })
    expect(surfaceOnly.bg).toBeUndefined()
    expect(surfaceOnly.surface).toBe('#1c2433')
    expect(surfaceOnly.surfaceSubtle).toMatch(/^#[0-9a-f]{6}$/)
    expect(surfaceOnly.surfaceSubtle).not.toBe('#1c2433')
    expect(surfaceOnly.border).toMatch(/^rgba\(/)
    expect(surfaceOnly.surfaceHover).toMatch(/^rgba\(/)
  })

  it('guarantees WCAG AA >= 4.5:1 accentFg contrast across the entire 216-color RGB cube', () => {
    const steps = [0x00, 0x33, 0x66, 0x99, 0xcc, 0xff]
    for (const r of steps) {
      for (const g of steps) {
        for (const b of steps) {
          const hex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
          const { accentFg } = createCustomThemeOverrides({ accent: hex })
          expect(accentFg).toMatch(/^#[0-9a-f]{6}$/)
          if (accentFg) {
            expect(contrastRatio(accentFg, hex)).toBeGreaterThanOrEqual(4.5)
          }
        }
      }
    }
  })

  it('automatically safeguards foreground ink when custom canvas polarity opposes the declared mode', () => {
    const darkCanvasInLightMode = createCustomThemeOverrides({ mode: 'light', bg: '#0f172a' })
    expect(darkCanvasInLightMode.fg).toBe('#f1f3f5')
    expect(darkCanvasInLightMode.fgMuted).toBe('#a1a8b3')
    if (darkCanvasInLightMode.fg) {
      expect(contrastRatio(darkCanvasInLightMode.fg, '#0f172a')).toBeGreaterThanOrEqual(7)
    }

    const lightCanvasInDarkMode = createCustomThemeOverrides({ mode: 'dark', bg: '#fffbeb' })
    expect(lightCanvasInDarkMode.fg).toBe('#141518')
    expect(lightCanvasInDarkMode.fgMuted).toBe('#5b626e')
    if (lightCanvasInDarkMode.fg) {
      expect(contrastRatio(lightCanvasInDarkMode.fg, '#fffbeb')).toBeGreaterThanOrEqual(7)
    }
  })

  it('keeps dark-mode accent hover tint visible even when accent itself is very dark', () => {
    const darkVeryDarkAccent = createCustomThemeOverrides({ mode: 'dark', accent: '#111111' })
    expect(darkVeryDarkAccent.surfaceHover).toMatch(/^rgba\(\d+, \d+, \d+, 0\.1\)$/)
    expect(darkVeryDarkAccent.surfaceHover).not.toBe('rgba(17, 17, 17, 0.1)')
  })

  it('maps sharp, default, and round radius presets cleanly', () => {
    const sharp = createCustomThemeOverrides({ radius: 'sharp' })
    expect(sharp).toEqual(KUMI_RADIUS_PRESETS.sharp)
    expect(sharp.radiusSm).toBe('2px')
    expect(sharp.radiusMd).toBe('3px')
    expect(sharp.radiusLg).toBe('4px')

    const round = createCustomThemeOverrides({ radius: 'round' })
    expect(round).toEqual(KUMI_RADIUS_PRESETS.round)
    expect(round.radiusSm).toBe('8px')
    expect(round.radiusMd).toBe('12px')
    expect(round.radiusLg).toBe('16px')

    const def = createCustomThemeOverrides({ radius: 'default' })
    expect(def.radiusSm).toBeUndefined()
    expect(def.radiusMd).toBeUndefined()
    expect(def.radiusLg).toBeUndefined()
  })

  it('composes cleanly with createThemeVariables and getThemePresetVariables', () => {
    const custom = createCustomThemeOverrides({
      mode: 'light',
      accent: '#7c3aed',
      bg: '#faf5ff',
      radius: 'round'
    })
    const standaloneVars = createThemeVariables(custom)
    expect(standaloneVars[KUMI_THEME_TOKEN_KEYS.accent]).toBe('#7c3aed')
    expect(standaloneVars[KUMI_THEME_TOKEN_KEYS.accentFg]).toBe('#ffffff')
    expect(standaloneVars[KUMI_THEME_TOKEN_KEYS.ring]).toBe('#7c3aed')
    expect(standaloneVars[KUMI_THEME_TOKEN_KEYS.bg]).toBe('#faf5ff')
    expect(standaloneVars[KUMI_THEME_TOKEN_KEYS.radiusMd]).toBe('12px')

    const layeredVars = getThemePresetVariables('warm-paper', 'light', custom)
    expect(layeredVars['--kumi-accent']).toBe('#7c3aed')
    expect(layeredVars['--kumi-bg']).toBe('#faf5ff')
    expect(layeredVars['--kumi-radius-lg']).toBe('16px')
    // Preset status tokens untouched by custom accent/bg overrides remain intact.
    expect(layeredVars['--kumi-success']).toBe('#266b46')
  })

  it('throws a RangeError on malformed hex colors instead of silently degrading', () => {
    expect(() => createCustomThemeOverrides({ accent: 'blue' })).toThrow(RangeError)
    expect(() => createCustomThemeOverrides({ bg: '#12345' })).toThrow(RangeError)
    expect(() => createCustomThemeOverrides({ surface: '#gggggg' })).toThrow(RangeError)
    expect(() => createCustomThemeOverrides({ ring: 'rgb(0, 0, 0)' })).toThrow(RangeError)
  })
})

describe('createThemePreset', () => {
  it('builds a complete dual-mode custom preset from scratch and plugs directly into getThemePresetVariables', () => {
    const ocean = createThemePreset({
      id: 'ocean-studio',
      name: 'Ocean Studio',
      tagline: 'Coastal sky light and midnight cobalt dark.',
      accent: '#2563eb',
      radius: 'round',
      light: { bg: '#f3f8fd', surface: '#ffffff' },
      dark: { accent: '#60a5fa', bg: '#0b1220', surface: '#131d31' }
    })

    expect(ocean.id).toBe('ocean-studio')
    expect(ocean.name).toBe('Ocean Studio')
    expect(ocean.tagline).toBe('Coastal sky light and midnight cobalt dark.')
    expect(ocean.swatches).toHaveLength(4)
    expect(ocean.swatches[0]).toBe('#f3f8fd')
    expect(ocean.swatches[3]).toBe('#2563eb')
    expect(ocean.backdrop.light).toContain('#f3f8fd')
    expect(ocean.backdrop.dark).toContain('#0b1220')

    const lightVars = getThemePresetVariables(ocean, 'light')
    expect(lightVars['--kumi-bg']).toBe('#f3f8fd')
    expect(lightVars['--kumi-surface']).toBe('#ffffff')
    expect(lightVars['--kumi-accent']).toBe('#2563eb')
    expect(lightVars['--kumi-accent-fg']).toBe('#ffffff')
    expect(lightVars['--kumi-radius-md']).toBe('12px')

    const darkVars = getThemePresetVariables(ocean, 'dark', { ring: '#93c5fd' })
    expect(darkVars['--kumi-bg']).toBe('#0b1220')
    expect(darkVars['--kumi-surface']).toBe('#131d31')
    expect(darkVars['--kumi-accent']).toBe('#60a5fa')
    expect(darkVars['--kumi-accent-fg']).toBe('#050607')
    expect(darkVars['--kumi-ring']).toBe('#93c5fd')
    expect(darkVars['--kumi-radius-lg']).toBe('16px')
  })

  it('extends built-in presets by ID and supports chaining onto other custom presets with raw token overrides', () => {
    const acme = createThemePreset({
      id: 'acme-paper',
      name: 'Acme Paper',
      extends: 'warm-paper',
      accent: '#4f46e5',
      light: {
        tokens: { fontSans: '"Inter", sans-serif' }
      }
    })

    expect(acme.light.bg).toBe('#faf9f7')
    expect(acme.light.success).toBe('#266b46')
    expect(acme.light.accent).toBe('#4f46e5')
    expect(acme.light.fontSans).toBe('"Inter", sans-serif')
    expect(acme.dark.bg).toBe('#161615')
    expect(acme.dark.accent).toBe('#4f46e5')

    const acmeSharp = createThemePreset({
      id: 'acme-sharp',
      name: 'Acme Sharp',
      extends: acme,
      radius: 'sharp',
      dark: { accent: '#818cf8' }
    })

    expect(acmeSharp.light.bg).toBe('#faf9f7')
    expect(acmeSharp.light.accent).toBe('#4f46e5')
    expect(acmeSharp.light.radiusSm).toBe('2px')
    expect(acmeSharp.dark.accent).toBe('#818cf8')
    expect(acmeSharp.dark.radiusLg).toBe('4px')
  })

  it('throws a RangeError for empty id, empty name, or unknown base preset ID', () => {
    expect(() => createThemePreset({ id: '   ', name: 'Valid' })).toThrow(RangeError)
    expect(() => createThemePreset({ id: 'valid', name: '  ' })).toThrow(RangeError)
    expect(() =>
      createThemePreset({
        id: 'bad-base',
        name: 'Bad Base',
        // Why: Verify runtime rejection when untyped host config supplies an unknown built-in preset ID.
        extends: 'nonexistent-preset' as 'warm-paper'
      })
    ).toThrow(RangeError)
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
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0)
}
