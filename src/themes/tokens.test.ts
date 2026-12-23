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
  getThemePresetVariables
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
})
