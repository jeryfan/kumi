// Unit tests for scripts/check-boundaries.mjs using Node's built-in test runner.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { analyzeCssHygiene, analyzeModuleBoundaries, checkBoundaries } from './check-boundaries.mjs'

describe('analyzeModuleBoundaries', () => {
  it('blocks exporting private adapters or utils from src/index.ts', () => {
    const adapterHits = analyzeModuleBoundaries(
      "export { TooltipAdapter } from './adapters/index.js'",
      'src/index.ts'
    )
    assert.ok(adapterHits.some((hit) => hit.rule === 'B1-private-module'))

    const utilHits = analyzeModuleBoundaries(
      "export { cx } from './utils/index.js'",
      'src/index.ts'
    )
    assert.ok(utilHits.some((hit) => hit.rule === 'B1-private-module'))
  })

  it('allows @base-ui/* only inside src/adapters/', () => {
    const allowed = analyzeModuleBoundaries(
      "import { DirectionProvider } from '@base-ui/react/direction-provider'",
      'src/adapters/Direction.tsx'
    )
    assert.equal(allowed.length, 0)

    const inProvider = analyzeModuleBoundaries(
      "import { DirectionProvider } from '@base-ui/react/direction-provider'",
      'src/provider/KumiProvider.tsx'
    )
    assert.ok(inProvider.some((hit) => hit.rule === 'B3-adapter-only'))

    const inComponent = analyzeModuleBoundaries(
      "import { Tooltip } from '@base-ui/react/tooltip'",
      'src/components/viewer/FileViewer.tsx'
    )
    assert.ok(inComponent.some((hit) => hit.rule === 'B3-adapter-only'))
  })

  it('blocks L0 imports from React, L1, or L2', () => {
    const hits = analyzeModuleBoundaries(
      "import React from 'react'\nimport { useKumi } from '../provider/index.js'",
      'src/utils/bad.ts'
    )
    assert.ok(hits.some((hit) => hit.rule === 'B2-l0-client-runtime'))
    assert.ok(hits.some((hit) => hit.rule === 'B2-layer-dag'))
  })

  it('blocks L1 imports from L2 and adapters importing provider', () => {
    const hits = analyzeModuleBoundaries(
      "import { FileViewer } from '../components/viewer/index.js'",
      'src/provider/bad.ts'
    )
    assert.ok(hits.some((hit) => hit.rule === 'B2-layer-dag'))

    const adapterHits = analyzeModuleBoundaries(
      "import { useKumi } from '../provider/index.js'",
      'src/adapters/Tooltip.tsx'
    )
    assert.ok(adapterHits.some((hit) => hit.rule === 'B2-adapter-no-provider'))
  })

  it('blocks cross-domain imports across registered L2 domains', () => {
    const hits = analyzeModuleBoundaries(
      "import { FileViewer } from '../viewer/index.js'",
      'src/components/sidebar/Sidebar.tsx',
      {
        componentDomains: new Map([
          ['sidebar', 'shell'],
          ['viewer', 'viewers']
        ])
      }
    )
    assert.ok(hits.some((hit) => hit.rule === 'B2-domain-isolation'))
  })

  it('fails loudly when a src/components/<name> directory is not registered in COMPONENT_DOMAINS', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'kumi-boundary-'))
    try {
      mkdirSync(join(tmp, 'src', 'components', 'mystery-panel'), { recursive: true })
      writeFileSync(join(tmp, 'package.json'), JSON.stringify({ files: ['dist'], exports: {} }))
      const result = checkBoundaries(tmp, { componentDomains: new Map() })
      assert.ok(result.hits.some((hit) => hit.rule === 'B2-unregistered-component'))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('blocks forbidden UI libraries and non-allowlisted Node built-ins', () => {
    const hits = analyzeModuleBoundaries(
      "import * as Dialog from '@radix-ui/react-dialog'\nimport { readFileSync } from 'node:fs'",
      'src/components/viewer/Viewer.tsx'
    )
    assert.ok(hits.some((hit) => hit.rule === 'B3-forbidden-dep'))
    assert.ok(hits.some((hit) => hit.rule === 'B3-node-builtin'))
  })

  it('allows Node built-ins inside */vite.ts helper', () => {
    const hits = analyzeModuleBoundaries(
      "import { readFileSync } from 'node:fs'\nexport const ok = Boolean(readFileSync)",
      'src/components/pdf/vite.ts'
    )
    assert.equal(hits.length, 0)
  })

  it('scans dynamic import() expressions across @base-ui, forbidden deps, Node built-ins, and domains', () => {
    const hits = analyzeModuleBoundaries(
      `export async function load() {
        await import('@base-ui/react/dialog')
        await import('electron')
        await import(\`node:fs\`)
        await import('../tab-group/index.js')
      }`,
      'src/components/viewer/FileViewer.tsx',
      {
        componentDomains: new Map([
          ['viewer', 'viewers'],
          ['tab-group', 'shell']
        ])
      }
    )
    assert.ok(hits.some((hit) => hit.rule === 'B3-adapter-only'))
    assert.ok(hits.some((hit) => hit.rule === 'B3-forbidden-dep'))
    assert.ok(hits.some((hit) => hit.rule === 'B3-node-builtin'))
    assert.ok(hits.some((hit) => hit.rule === 'B2-domain-isolation'))
  })
})

describe('analyzeCssHygiene', () => {
  it('flags !important, missing @layer, and unscoped element resets', () => {
    const hits = analyzeCssHygiene('body { margin: 0 !important; }', 'src/bad.css')
    assert.ok(hits.some((hit) => hit.rule === 'B4-no-important'))
    assert.ok(hits.some((hit) => hit.rule === 'B4-layer-required'))
    assert.ok(hits.some((hit) => hit.rule === 'B4-no-global-reset'))
  })

  it('accepts properly layered scoped CSS', () => {
    const hits = analyzeCssHygiene(
      '@layer theme.kumi { :root { --kumi-bg: #fff; } }\n@layer components.kumi { .kumi-box { color: var(--kumi-fg); } }',
      'src/themes/tokens.css'
    )
    assert.equal(hits.length, 0)
  })

  it('blocks hardcoded hex and raw rgba() colors in src/components/ CSS while allowing semantic color-mix tokens', () => {
    const hexHits = analyzeCssHygiene(
      '@layer components.kumi { .kumi-box { color: #ffffff; } }',
      'src/components/sample/sample.css'
    )
    assert.ok(hexHits.some((hit) => hit.rule === 'B4-no-hardcoded-color'))

    const rgbaHits = analyzeCssHygiene(
      '@layer components.kumi { .kumi-box { background: rgba(0, 0, 0, 0.2); } }',
      'src/components/sample/sample.css'
    )
    assert.ok(rgbaHits.some((hit) => hit.rule === 'B4-no-hardcoded-color'))

    const cleanHits = analyzeCssHygiene(
      '@layer components.kumi { .kumi-box { background: color-mix(in srgb, var(--kumi-fg) 8%, transparent); } }',
      'src/components/sample/sample.css'
    )
    assert.equal(cleanHits.length, 0)
  })
})
