// Server-safe curated atmospheric color presets ("Tender Silk" + Studio Neutral) for @jeryfan/kumi/themes (L0).
import { createThemeVariables, type KumiThemeOverrides, type KumiThemeVariables } from './tokens.js'

export type KumiThemeMode = 'light' | 'dark'

export type KumiThemePresetId =
  | 'neutral'
  | 'warm-paper'
  | 'celadon'
  | 'matcha'
  | 'lavender'
  | 'amber'
  | 'champagne'
  | 'glacier'
  | 'pearl'

export interface KumiThemePreset {
  readonly id: KumiThemePresetId
  readonly name: string
  readonly tagline: string
  /** Four signature palette hex colors (lightest mist -> deepest accent) for swatch UIs. */
  readonly swatches: readonly [string, string, string, string]
  /** Optional soft ambient CSS gradients for hero/shell surfaces without affecting reading contrast. */
  readonly backdrop: {
    readonly light: string
    readonly dark: string
  }
  readonly light: KumiThemeOverrides
  readonly dark: KumiThemeOverrides
}

export const warmPaperTheme: KumiThemePreset = {
  id: 'warm-paper',
  name: 'Warm Paper',
  tagline: 'Serene warm alabaster paper and crisp elevated surfaces anchored in deep charcoal ink.',
  swatches: ['#faf9f7', '#e7e5df', '#5b6b82', '#262522'],
  backdrop: {
    light: 'linear-gradient(135deg, #faf9f7 0%, #f5f4f0 55%, #efede7 100%)',
    dark: 'linear-gradient(135deg, #161615 0%, #1d1c1a 55%, #262522 100%)'
  },
  light: {
    bg: '#faf9f7',
    surface: '#ffffff',
    surfaceSubtle: '#f2f1ed',
    surfaceHover: 'rgba(38, 37, 34, 0.058)',
    border: '#e7e5df',
    borderStrong: '#d6d3cb',
    fg: '#1f1f1d',
    fgMuted: '#6b6a65',
    accent: '#262522',
    accentFg: '#ffffff',
    ring: '#5b6b82',
    info: '#2e5d9f',
    success: '#266b46',
    warning: '#945611',
    danger: '#b8322a'
  },
  dark: {
    bg: '#161615',
    surface: '#1d1c1a',
    surfaceSubtle: '#262522',
    surfaceHover: '#2d2c29',
    border: '#302f2b',
    borderStrong: '#44423d',
    fg: '#ededeb',
    fgMuted: '#9e9c95',
    accent: '#e8e6e0',
    accentFg: '#161615',
    ring: '#8fa7c4',
    info: '#7daee8',
    success: '#68c78d',
    warning: '#e5b057',
    danger: '#ee7b74'
  }
}

export const KUMI_THEME_PRESETS: Readonly<Record<KumiThemePresetId, KumiThemePreset>> = {
  neutral: {
    id: 'neutral',
    name: 'Studio Neutral',
    tagline: 'Calm paper light and deep obsidian dark with steel-blue interactive focus.',
    swatches: ['#fafafa', '#f4f4f5', '#cbd5e1', '#4b718a'],
    backdrop: {
      light: 'linear-gradient(135deg, #fafafa 0%, #f4f4f5 100%)',
      dark: 'linear-gradient(135deg, #0e0f12 0%, #17191f 100%)'
    },
    light: {},
    dark: {}
  },
  'warm-paper': warmPaperTheme,
  celadon: {
    id: 'celadon',
    name: 'Celadon Breeze',
    tagline: 'Ivory morning mist softening into calm sea-glass turquoise.',
    swatches: ['#f9fbf7', '#c9e6d8', '#8bbcc4', '#4b718a'],
    backdrop: {
      light: 'linear-gradient(135deg, #f9fbf7 0%, #e4f1ec 52%, #d5e5ea 100%)',
      dark: 'linear-gradient(135deg, #0d1316 0%, #142026 55%, #192a31 100%)'
    },
    light: {
      bg: '#f5f9f6',
      surface: '#fdfefd',
      surfaceSubtle: '#eaf2ee',
      surfaceHover: 'rgba(75, 113, 138, 0.068)',
      border: 'rgba(52, 85, 106, 0.1)',
      borderStrong: 'rgba(52, 85, 106, 0.19)',
      fg: '#17232b',
      fgMuted: '#586d78',
      accent: '#4b718a',
      accentFg: '#ffffff',
      ring: '#4b718a'
    },
    dark: {
      bg: '#0d1316',
      surface: '#131b1f',
      surfaceSubtle: '#1a242a',
      surfaceHover: 'rgba(139, 188, 196, 0.09)',
      border: 'rgba(167, 212, 219, 0.1)',
      borderStrong: 'rgba(167, 212, 219, 0.2)',
      fg: '#eaf2f4',
      fgMuted: '#8ca5b2',
      accent: '#8bbcc4',
      accentFg: '#0e171c',
      ring: '#8bbcc4'
    }
  },
  matcha: {
    id: 'matcha',
    name: 'Matcha Dew',
    tagline: 'Warm rice-paper daylight softened by quiet botanical sage moss.',
    swatches: ['#fafbf5', '#dce4c6', '#a7b892', '#5f7154'],
    backdrop: {
      light: 'linear-gradient(135deg, #fafbf5 0%, #edf2e1 55%, #dde6cf 100%)',
      dark: 'linear-gradient(135deg, #0f130e 0%, #171f15 55%, #1e281b 100%)'
    },
    light: {
      bg: '#f6f8f1',
      surface: '#fdfef9',
      surfaceSubtle: '#eef2e4',
      surfaceHover: 'rgba(95, 113, 84, 0.068)',
      border: 'rgba(72, 88, 63, 0.1)',
      borderStrong: 'rgba(72, 88, 63, 0.19)',
      fg: '#1d2419',
      fgMuted: '#5e6b56',
      accent: '#5f7154',
      accentFg: '#ffffff',
      ring: '#5f7154'
    },
    dark: {
      bg: '#0f130e',
      surface: '#161b14',
      surfaceSubtle: '#1d241a',
      surfaceHover: 'rgba(167, 184, 146, 0.09)',
      border: 'rgba(186, 202, 168, 0.1)',
      borderStrong: 'rgba(186, 202, 168, 0.2)',
      fg: '#eef2e8',
      fgMuted: '#96a58b',
      accent: '#a7b892',
      accentFg: '#131911',
      ring: '#a7b892'
    }
  },
  lavender: {
    id: 'lavender',
    name: 'Lavender Cloud',
    tagline: 'Frosted lilac mist meeting quiet glacier periwinkle.',
    swatches: ['#faf8ff', '#dfd3f8', '#aec4f0', '#526699'],
    backdrop: {
      light: 'linear-gradient(135deg, #faf8ff 0%, #ede8fb 52%, #e0e8f8 100%)',
      dark: 'linear-gradient(135deg, #0f1018 0%, #171928 55%, #1e2235 100%)'
    },
    light: {
      bg: '#f6f5fc',
      surface: '#fefdff',
      surfaceSubtle: '#eeecf8',
      surfaceHover: 'rgba(82, 102, 153, 0.068)',
      border: 'rgba(72, 88, 134, 0.1)',
      borderStrong: 'rgba(72, 88, 134, 0.19)',
      fg: '#1a1d2b',
      fgMuted: '#5f6780',
      accent: '#526699',
      accentFg: '#ffffff',
      ring: '#526699'
    },
    dark: {
      bg: '#0f1018',
      surface: '#161822',
      surfaceSubtle: '#1e2130',
      surfaceHover: 'rgba(174, 196, 240, 0.09)',
      border: 'rgba(186, 200, 240, 0.1)',
      borderStrong: 'rgba(186, 200, 240, 0.2)',
      fg: '#eef0fa',
      fgMuted: '#929bb8',
      accent: '#aec4f0',
      accentFg: '#121521',
      ring: '#aec4f0'
    }
  },
  amber: {
    id: 'amber',
    name: 'Amber Cream',
    tagline: 'Warm oat silk poured softly over toasted almond.',
    swatches: ['#fffbf2', '#f3dcba', '#d4b08b', '#82644c'],
    backdrop: {
      light: 'linear-gradient(135deg, #fffbf2 0%, #f7ebda 55%, #ebd9c3 100%)',
      dark: 'linear-gradient(135deg, #14110e 0%, #1f1914 55%, #292119 100%)'
    },
    light: {
      bg: '#faf6ef',
      surface: '#fffdfa',
      surfaceSubtle: '#f3ebdf',
      surfaceHover: 'rgba(130, 100, 76, 0.068)',
      border: 'rgba(105, 79, 58, 0.1)',
      borderStrong: 'rgba(105, 79, 58, 0.19)',
      fg: '#251d16',
      fgMuted: '#756354',
      accent: '#82644c',
      accentFg: '#ffffff',
      ring: '#82644c'
    },
    dark: {
      bg: '#14110e',
      surface: '#1c1814',
      surfaceSubtle: '#241f1a',
      surfaceHover: 'rgba(212, 176, 139, 0.09)',
      border: 'rgba(222, 196, 166, 0.1)',
      borderStrong: 'rgba(222, 196, 166, 0.2)',
      fg: '#f5efe6',
      fgMuted: '#a99785',
      accent: '#d4b08b',
      accentFg: '#1b1510',
      ring: '#d4b08b'
    }
  },
  champagne: {
    id: 'champagne',
    name: 'Champagne Fig',
    tagline: 'Brushed champagne warmth dissolving into muted autumn fig.',
    swatches: ['#fcf8f1', '#eed8bf', '#c9a4a8', '#785a6c'],
    backdrop: {
      light: 'linear-gradient(135deg, #fcf8f1 0%, #f5e9e4 52%, #e8d8dc 100%)',
      dark: 'linear-gradient(135deg, #141013 0%, #20181d 55%, #291f25 100%)'
    },
    light: {
      bg: '#faf5f4',
      surface: '#fffdfd',
      surfaceSubtle: '#f3eae9',
      surfaceHover: 'rgba(120, 90, 108, 0.068)',
      border: 'rgba(100, 72, 88, 0.1)',
      borderStrong: 'rgba(100, 72, 88, 0.19)',
      fg: '#241a20',
      fgMuted: '#735f6a',
      accent: '#785a6c',
      accentFg: '#ffffff',
      ring: '#785a6c'
    },
    dark: {
      bg: '#141013',
      surface: '#1c171a',
      surfaceSubtle: '#251f23',
      surfaceHover: 'rgba(201, 164, 168, 0.09)',
      border: 'rgba(216, 185, 190, 0.1)',
      borderStrong: 'rgba(216, 185, 190, 0.2)',
      fg: '#f4eef1',
      fgMuted: '#a8949e',
      accent: '#c9a4a8',
      accentFg: '#1b1318',
      ring: '#c9a4a8'
    }
  },
  glacier: {
    id: 'glacier',
    name: 'Glacier Rose',
    tagline: 'First alpine pink glancing across pale blue snow.',
    swatches: ['#fbf9fc', '#f3d2db', '#b8cfe8', '#536d94'],
    backdrop: {
      light: 'linear-gradient(135deg, #fbf9fc 0%, #f5eaef 50%, #e1ebf6 100%)',
      dark: 'linear-gradient(135deg, #0e1117 0%, #171c27 55%, #1e2534 100%)'
    },
    light: {
      bg: '#f7f7fb',
      surface: '#fefeff',
      surfaceSubtle: '#eef0f7',
      surfaceHover: 'rgba(83, 109, 148, 0.068)',
      border: 'rgba(78, 100, 134, 0.1)',
      borderStrong: 'rgba(78, 100, 134, 0.19)',
      fg: '#19202b',
      fgMuted: '#606d80',
      accent: '#536d94',
      accentFg: '#ffffff',
      ring: '#536d94'
    },
    dark: {
      bg: '#0e1117',
      surface: '#151922',
      surfaceSubtle: '#1d222e',
      surfaceHover: 'rgba(184, 207, 232, 0.09)',
      border: 'rgba(196, 212, 234, 0.1)',
      borderStrong: 'rgba(196, 212, 234, 0.2)',
      fg: '#eef2f9',
      fgMuted: '#8f9eb5',
      accent: '#b8cfe8',
      accentFg: '#101621',
      ring: '#b8cfe8'
    }
  },
  pearl: {
    id: 'pearl',
    name: 'Pearl Horizon',
    tagline: 'Oyster silk gliding into cool dove slate.',
    swatches: ['#fcfbf8', '#e9dfd3', '#c5bfb9', '#5c6370'],
    backdrop: {
      light: 'linear-gradient(135deg, #fcfbf8 0%, #f1ece5 55%, #e4e2df 100%)',
      dark: 'linear-gradient(135deg, #121214 0%, #1b1b1e 55%, #232327 100%)'
    },
    light: {
      bg: '#f8f7f4',
      surface: '#fefefd',
      surfaceSubtle: '#efede8',
      surfaceHover: 'rgba(119, 124, 135, 0.065)',
      border: 'rgba(92, 95, 102, 0.1)',
      borderStrong: 'rgba(92, 95, 102, 0.19)',
      fg: '#1c1d20',
      fgMuted: '#63666e',
      accent: '#5c616c',
      accentFg: '#ffffff',
      ring: '#5c6370'
    },
    dark: {
      bg: '#121214',
      surface: '#19191c',
      surfaceSubtle: '#222226',
      surfaceHover: 'rgba(197, 191, 185, 0.085)',
      border: 'rgba(210, 205, 199, 0.1)',
      borderStrong: 'rgba(210, 205, 199, 0.2)',
      fg: '#f1efec',
      fgMuted: '#9b9a9d',
      accent: '#c5bfb9',
      accentFg: '#161618',
      ring: '#b2b6c0'
    }
  }
} as const

export const KUMI_THEME_PRESET_IDS: readonly KumiThemePresetId[] = [
  'neutral',
  'warm-paper',
  'celadon',
  'matcha',
  'lavender',
  'amber',
  'champagne',
  'glacier',
  'pearl'
] as const

export function getThemePreset(id: KumiThemePresetId): KumiThemePreset {
  return KUMI_THEME_PRESETS[id]
}

export interface KumiThemePresetPalettes {
  readonly light: KumiThemeOverrides
  readonly dark: KumiThemeOverrides
}

/**
 * Generates typed `--kumi-*` CSS custom property overrides for a built-in preset ID or custom preset object
 * in light/dark mode, with optional caller overrides applied last. Pass directly into `<KumiProvider style={...}>`.
 */
export function getThemePresetVariables(
  idOrPreset: KumiThemePresetId | KumiThemePresetPalettes,
  mode: KumiThemeMode = 'light',
  overrides?: KumiThemeOverrides
): KumiThemeVariables {
  const preset = typeof idOrPreset === 'string' ? KUMI_THEME_PRESETS[idOrPreset] : idOrPreset
  const baseOverrides = mode === 'dark' ? preset.dark : preset.light
  if (!overrides) {
    return createThemeVariables(baseOverrides)
  }
  return createThemeVariables({ ...baseOverrides, ...overrides })
}
