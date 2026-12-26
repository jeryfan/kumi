// Shared single source of truth for non-client (Server-Safe / Node / Web Worker) module stems.
// Consumed by vite.config.ts (to omit 'use client' banner) and scripts/verify-pack.mjs (RSC boundary checks).

/**
 * Module stems (relative to src/, without extension) that must never receive `'use client';`
 * and must never import React / DOM client runtime packages.
 */
export const NON_CLIENT_MODULES = [
  'utils/index',
  'utils/markdown',
  'utils/utils',
  'themes/custom',
  'themes/index',
  'themes/presets',
  'themes/tokens',
  'components/viewer/sanitize',
  'components/viewer/svgSanitize',
  'components/viewer/zipPreflight',
  'components/code-editor/tokenizer',
  'components/pdf/vite',
  'components/slides/drawingMl',
  'components/slides/worker',
  'components/spreadsheet/worker'
]
