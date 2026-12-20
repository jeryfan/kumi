// Unit tests for L0 theme variable generator.
import { describe, expect, it } from 'vitest'
import { KUMI_THEME_TOKEN_KEYS, createThemeVariables } from './index.js'

describe('createThemeVariables', () => {
  it('maps typed token overrides including status colors to --kumi-* CSS custom properties', () => {
    const vars = createThemeVariables({
      accent: '#2563eb',
      accentFg: '#ffffff',
      success: '#16a34a',
      warning: '#d97706',
      info: '#2563eb',
      radiusMd: '10px',
      border: ''
    })

    expect(vars).toEqual({
      [KUMI_THEME_TOKEN_KEYS.accent]: '#2563eb',
      [KUMI_THEME_TOKEN_KEYS.accentFg]: '#ffffff',
      [KUMI_THEME_TOKEN_KEYS.success]: '#16a34a',
      [KUMI_THEME_TOKEN_KEYS.warning]: '#d97706',
      [KUMI_THEME_TOKEN_KEYS.info]: '#2563eb',
      [KUMI_THEME_TOKEN_KEYS.radiusMd]: '10px'
    })
    expect(KUMI_THEME_TOKEN_KEYS.border in vars).toBe(false)
  })
})
