// Pure, server-safe CSS variable generator synced with src/tokens.css (L0).

export const KUMI_THEME_TOKEN_KEYS = {
  bg: '--kumi-bg',
  surface: '--kumi-surface',
  surfaceSubtle: '--kumi-surface-subtle',
  surfaceHover: '--kumi-surface-hover',
  border: '--kumi-border',
  borderStrong: '--kumi-border-strong',
  fg: '--kumi-fg',
  fgMuted: '--kumi-fg-muted',
  accent: '--kumi-accent',
  accentFg: '--kumi-accent-fg',
  ring: '--kumi-ring',
  danger: '--kumi-danger',
  success: '--kumi-success',
  warning: '--kumi-warning',
  info: '--kumi-info',
  radiusSm: '--kumi-radius-sm',
  radiusMd: '--kumi-radius-md',
  radiusLg: '--kumi-radius-lg',
  shadowSm: '--kumi-shadow-sm',
  shadowMd: '--kumi-shadow-md',
  fontSans: '--kumi-font-sans',
  fontMono: '--kumi-font-mono',
  zPanel: '--kumi-z-panel',
  zModal: '--kumi-z-modal',
  zPopover: '--kumi-z-popover',
  zTooltip: '--kumi-z-tooltip'
} as const

export type KumiThemeTokenName = keyof typeof KUMI_THEME_TOKEN_KEYS
export type KumiThemeVariableName = (typeof KUMI_THEME_TOKEN_KEYS)[KumiThemeTokenName]
export type KumiThemeOverrides = Partial<Record<KumiThemeTokenName, string>>
export type KumiThemeVariables = Partial<Record<KumiThemeVariableName, string>>

export function createThemeVariables(overrides: KumiThemeOverrides): KumiThemeVariables {
  const vars: KumiThemeVariables = {}
  // Why: KUMI_THEME_TOKEN_KEYS is a closed const map whose keys match KumiThemeTokenName.
  const keys = Object.keys(KUMI_THEME_TOKEN_KEYS) as KumiThemeTokenName[]
  for (const key of keys) {
    const value = overrides[key]
    if (typeof value === 'string' && value.length > 0) {
      vars[KUMI_THEME_TOKEN_KEYS[key]] = value
    }
  }
  return vars
}
