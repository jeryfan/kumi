#!/usr/bin/env node
// Real `pnpm pack` multi-sandbox isolated verification for @jeryfan/kumi.
// Verifies:
// 1. Tarball hygiene (required files, zero leaks/maps/sourceMappingURL/!important/private adapters & utils, clean .d.ts)
// 2. RSC boundaries (non-client chunks omit 'use client'; client entries emit 'use client')
// 3. Pure Node ESM smoke for @jeryfan/kumi/themes & @jeryfan/kumi/viewer/sanitize
// 4. Zero-optional-peer strict tsc matrix (Node16, NodeNext, Bundler, skipLibCheck: false)
// 5. Optional-peer, Node (pdf/vite), and Web Worker (slides/worker, spreadsheet/worker) independent sandboxes
// 6. Tree-shaking gzip size budgets (@jeryfan/kumi/themes & @jeryfan/kumi/viewer/sanitize)
// 7. Tailwind v4 CSS bridge smoke (tokens, full component styles, .kumi-shadcn-bridge, @layer, zero !important)
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { NON_CLIENT_MODULES } from './non-client-modules.mjs'

const SCRIPT_PATH = fileURLToPath(import.meta.url)
const REPO_ROOT = resolve(dirname(SCRIPT_PATH), '..')

const USE_CLIENT_RE = /^(?:\uFEFF)?\s*['"]use client['"]\s*;?/
const SOURCE_MAP_URL_RE = /^[ \t]*(?:\/\/|\/\*)[#@]\s*sourceMappingURL=/m
const CSS_COMMENT_RE = /\/\*[\s\S]*?\*\//g
const CSS_IMPORTANT_RE = /!\s*important\b/i
const DTS_FILE_RE = /\.d\.[cm]?ts$/
const PRESERVED_DTS_EXT_RE = /\.(?:[cm]?js|jsx|css|json|d\.[cm]?ts)$/i
const RELATIVE_SPEC_RE = /^\.\.?(?:\/|$)/
const IMPORT_EXPORT_FROM_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g
const ABS_PATH_LEAK_RE = /(?:\/Users\/|\/home\/|[A-Z]:\\\\)/
const JSX_ANY_CONSTRUCTOR_RE = /\bJSXElementConstructor\s*<\s*any\s*>/
const GLOBAL_JSX_ELEMENT_RE = /\bReact\.JSX\.Element\b|(?:^|[^.\w])JSX\.Element\b/
const DECLARE_GLOBAL_RE = /\bdeclare\s+global\b/
const NODE_REFERENCE_RE = /\/\/\/\s*<reference\s+types=["']node["']/
const WORKER_GLOBAL_RE = /\bDedicatedWorkerGlobalScope\b/

const REQUIRED_RUNTIME_LINKS = [
  'react',
  'react-dom',
  '@types/react',
  '@types/react-dom',
  '@base-ui/react',
  'lucide-react'
]

const NON_CLIENT_JS_FILES = NON_CLIENT_MODULES.map((stem) => `dist/${stem}.js`)
const NON_CLIENT_SET = new Set(NON_CLIENT_JS_FILES)

const ZERO_PEER_SUBPATHS = [
  '@jeryfan/kumi',
  '@jeryfan/kumi/provider',
  '@jeryfan/kumi/themes',
  '@jeryfan/kumi/tab-group',
  '@jeryfan/kumi/panel-group',
  '@jeryfan/kumi/workbench',
  '@jeryfan/kumi/content',
  '@jeryfan/kumi/tree-view',
  '@jeryfan/kumi/command-palette',
  '@jeryfan/kumi/chat-thread',
  '@jeryfan/kumi/element-picker',
  '@jeryfan/kumi/viewer',
  '@jeryfan/kumi/viewer/sanitize',
  '@jeryfan/kumi/notebook',
  '@jeryfan/kumi/log-viewer',
  '@jeryfan/kumi/json-viewer',
  '@jeryfan/kumi/trace-viewer',
  '@jeryfan/kumi/image-annotator',
  '@jeryfan/kumi/canvas',
  '@jeryfan/kumi/workflow',
  '@jeryfan/kumi/code-editor',
  '@jeryfan/kumi/markdown-editor',
  '@jeryfan/kumi/inspector',
  '@jeryfan/kumi/ai'
]

const OPTIONAL_SANDBOXES = [
  {
    specifier: '@jeryfan/kumi/tab-group/dnd',
    kind: 'client',
    peers: ['@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities']
  },
  {
    specifier: '@jeryfan/kumi/markdown',
    kind: 'client',
    peers: ['marked']
  },
  {
    specifier: '@jeryfan/kumi/mermaid',
    kind: 'client',
    peers: ['mermaid']
  },
  {
    specifier: '@jeryfan/kumi/pdf',
    kind: 'client',
    peers: ['pdfjs-dist']
  },
  {
    specifier: '@jeryfan/kumi/pdf/vite',
    kind: 'node',
    peers: ['vite', '@types/node']
  },
  {
    specifier: '@jeryfan/kumi/docx',
    kind: 'client',
    peers: ['docx-preview', '@zip.js/zip.js']
  },
  {
    specifier: '@jeryfan/kumi/slides',
    kind: 'client',
    peers: ['@zip.js/zip.js']
  },
  {
    specifier: '@jeryfan/kumi/slides/worker',
    kind: 'worker',
    peers: ['@zip.js/zip.js']
  },
  {
    specifier: '@jeryfan/kumi/spreadsheet',
    kind: 'client',
    peers: ['@zip.js/zip.js']
  },
  {
    specifier: '@jeryfan/kumi/spreadsheet/worker',
    kind: 'worker',
    peers: ['@zip.js/zip.js']
  },
  {
    specifier: '@jeryfan/kumi/archive',
    kind: 'client',
    peers: ['@zip.js/zip.js']
  }
]

const TS_MODES = [
  { label: 'Node16', module: 'Node16', moduleResolution: 'Node16' },
  { label: 'NodeNext', module: 'NodeNext', moduleResolution: 'NodeNext' },
  { label: 'Bundler', module: 'ESNext', moduleResolution: 'Bundler' }
]

const TREE_SHAKE_BUDGETS = [
  {
    label: 'createThemeVariables (@jeryfan/kumi/themes)',
    code: "import { createThemeVariables } from '@jeryfan/kumi/themes'; console.log(createThemeVariables({ accent: '#123456' }));",
    maxGzipBytes: 2048,
    forbidden: ['KumiProvider', '@base-ui', 'DirectionProvider', 'createContext']
  },
  {
    label: 'isSafeViewerUrl (@jeryfan/kumi/viewer/sanitize)',
    code: "import { isSafeViewerUrl } from '@jeryfan/kumi/viewer/sanitize'; console.log(isSafeViewerUrl('https://example.com'));",
    maxGzipBytes: 2048,
    forbidden: ['KumiProvider', '@base-ui', 'createContext', 'FileViewer']
  }
]

function main() {
  const tempRoot = mkdtempSync(join(tmpdir(), 'kumi-verify-pack-'))
  try {
    console.log('[verify-pack] Packing @jeryfan/kumi into isolated sandbox...')
    runCommand('pnpm', ['pack', '--pack-destination', tempRoot], REPO_ROOT)
    const tarball = readdirSync(tempRoot).find((name) => name.endsWith('.tgz'))
    if (!tarball) {
      throw new Error('pnpm pack did not emit a .tgz tarball')
    }

    const coreSandbox = join(tempRoot, 'core')
    const pkgDir = join(coreSandbox, 'node_modules', '@jeryfan', 'kumi')
    mkdirSync(pkgDir, { recursive: true })
    runCommand(
      'tar',
      ['-xzf', join(tempRoot, tarball), '-C', pkgDir, '--strip-components=1'],
      coreSandbox
    )

    linkRequiredDeps(coreSandbox)
    writeFileSync(
      join(coreSandbox, 'package.json'),
      JSON.stringify({ name: 'kumi-pack-smoke', private: true, type: 'module' }, null, 2)
    )

    const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
    const { publicJsSubpaths, clientEntryJsFiles, nonClientEntryJsFiles } =
      deriveExportTargets(manifest)

    verifyTarballHygiene(pkgDir)
    verifyRscBoundaries(pkgDir, clientEntryJsFiles, nonClientEntryJsFiles)
    verifyNodeEsmSmoke(coreSandbox)
    verifyZeroPeerTypeScriptMatrix(coreSandbox, publicJsSubpaths)
    verifyOptionalPeerSandboxes(tempRoot, pkgDir, publicJsSubpaths)
    verifyTreeShakeBudgets(coreSandbox)
    verifyTailwindBridgeSmoke(coreSandbox)

    console.log('[verify-pack] ALL 7 CHECKS PASSED.')
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
}

function verifyTarballHygiene(pkgDir) {
  const files = collectFiles(pkgDir, pkgDir)
  for (const required of ['LICENSE', 'README.md', 'package.json']) {
    if (!files.includes(required)) {
      throw new Error(`Tarball hygiene: missing required file "${required}"`)
    }
  }

  for (const rel of files) {
    if (rel.endsWith('.map')) {
      throw new Error(`Tarball hygiene: source map leaked "${rel}"`)
    }
    if (/^(?:playground|scripts|docs)\//.test(rel)) {
      throw new Error(`Tarball hygiene: non-shippable path leaked "${rel}"`)
    }
    if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rel)) {
      throw new Error(`Tarball hygiene: test file leaked "${rel}"`)
    }

    const fullPath = join(pkgDir, rel)
    if (/\.(?:[cm]?js|css|d\.[cm]?ts)$/.test(rel)) {
      const content = readFileSync(fullPath, 'utf8')
      if (SOURCE_MAP_URL_RE.test(content)) {
        throw new Error(`Tarball hygiene: sourceMappingURL found in "${rel}"`)
      }
      if (rel.endsWith('.css')) {
        const stripped = content.replace(CSS_COMMENT_RE, '')
        if (CSS_IMPORTANT_RE.test(stripped)) {
          throw new Error(`Tarball hygiene: !important found in shipped CSS "${rel}"`)
        }
      }
      if (DTS_FILE_RE.test(rel)) {
        auditDtsFile(rel, content)
      }
    }
  }

  const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
  for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
    const serialized = JSON.stringify(target)
    if (
      subpath.includes('adapters') ||
      subpath.includes('utils') ||
      serialized.includes('/adapters/') ||
      serialized.includes('/utils/')
    ) {
      throw new Error(`Tarball hygiene: private module exposed via exports["${subpath}"]`)
    }
  }
  console.log(`[verify-pack] 1/7 Tarball hygiene OK (${files.length} files)`)
}

function auditDtsFile(rel, content) {
  if (ABS_PATH_LEAK_RE.test(content)) {
    throw new Error(`Tarball hygiene: absolute host path leaked in "${rel}"`)
  }
  if (JSX_ANY_CONSTRUCTOR_RE.test(content)) {
    throw new Error(`Tarball hygiene: JSXElementConstructor<any> leaked in "${rel}"`)
  }
  if (GLOBAL_JSX_ELEMENT_RE.test(content)) {
    throw new Error(`Tarball hygiene: global JSX.Element leaked in "${rel}"`)
  }
  if (DECLARE_GLOBAL_RE.test(content)) {
    throw new Error(`Tarball hygiene: declare global leaked in "${rel}"`)
  }
  const isNodeHelperDts = /^dist\/components\/[^/]+\/(?:vite|assets)\.d\.ts$/.test(rel)
  const isWorkerDts = /^dist\/components\/[^/]+\/worker\.d\.ts$/.test(rel)
  if (!isNodeHelperDts && NODE_REFERENCE_RE.test(content)) {
    throw new Error(`Tarball hygiene: Node type reference leaked in browser "${rel}"`)
  }
  if (!isWorkerDts && WORKER_GLOBAL_RE.test(content)) {
    throw new Error(`Tarball hygiene: WebWorker global leaked in non-worker "${rel}"`)
  }
  const isPublicDts = !rel.startsWith('dist/adapters/') && !rel.startsWith('dist/utils/')
  IMPORT_EXPORT_FROM_RE.lastIndex = 0
  let match
  while ((match = IMPORT_EXPORT_FROM_RE.exec(content)) !== null) {
    const spec = match[1]
    if (RELATIVE_SPEC_RE.test(spec) && !PRESERVED_DTS_EXT_RE.test(spec)) {
      throw new Error(`Tarball hygiene: extensionless relative import "${spec}" in "${rel}"`)
    }
    if (
      isPublicDts &&
      RELATIVE_SPEC_RE.test(spec) &&
      (spec.includes('/adapters/') || spec.includes('/utils/'))
    ) {
      throw new Error(`Tarball hygiene: public .d.ts "${rel}" imports private module "${spec}"`)
    }
  }
}

function deriveExportTargets(manifest) {
  const publicJsSubpaths = []
  const clientEntryJsFiles = []
  const nonClientEntryJsFiles = []
  const pkgName = manifest.name
  for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
    if (subpath === './package.json' || typeof target === 'string') continue
    if (typeof target.import !== 'string' || !target.import.endsWith('.js')) continue
    const specifier = subpath === '.' ? pkgName : `${pkgName}/${subpath.slice(2)}`
    const distRel = target.import.replace(/^\.\//, '')
    publicJsSubpaths.push(specifier)
    if (NON_CLIENT_SET.has(distRel)) {
      nonClientEntryJsFiles.push(distRel)
    } else {
      clientEntryJsFiles.push(distRel)
    }
  }
  return { publicJsSubpaths, clientEntryJsFiles, nonClientEntryJsFiles }
}

function verifyRscBoundaries(pkgDir, clientEntryJsFiles, nonClientEntryJsFiles) {
  const nonClientToCheck = new Set(nonClientEntryJsFiles)
  for (const rel of NON_CLIENT_JS_FILES) {
    if (existsSync(join(pkgDir, rel))) {
      nonClientToCheck.add(rel)
    }
  }
  for (const rel of nonClientToCheck) {
    const content = readFileSync(join(pkgDir, rel), 'utf8')
    if (USE_CLIENT_RE.test(content)) {
      throw new Error(`RSC boundary: non-client module "${rel}" contains 'use client'`)
    }
  }
  for (const rel of clientEntryJsFiles) {
    const content = readFileSync(join(pkgDir, rel), 'utf8')
    if (!USE_CLIENT_RE.test(content)) {
      throw new Error(`RSC boundary: client entry "${rel}" is missing top-level 'use client'`)
    }
  }
  console.log(
    `[verify-pack] 2/7 RSC boundaries OK (${clientEntryJsFiles.length} client, ${nonClientToCheck.size} non-client)`
  )
}

function verifyNodeEsmSmoke(sandbox) {
  const code = `
    import assert from 'node:assert/strict'
    import {
      KUMI_THEME_PRESETS,
      KUMI_THEME_PRESET_IDS,
      KUMI_THEME_TOKEN_KEYS,
      createCustomThemeOverrides,
      createThemePreset,
      createThemeVariables,
      getThemePresetVariables
    } from '@jeryfan/kumi/themes'
    import { isSafeViewerUrl, sanitizeHtml, sanitizeMarkdownHtml } from '@jeryfan/kumi/viewer/sanitize'

    assert.equal(KUMI_THEME_TOKEN_KEYS.accent, '--kumi-accent')
    assert.equal(KUMI_THEME_TOKEN_KEYS.ring, '--kumi-ring')
    assert.equal(KUMI_THEME_TOKEN_KEYS.zModal, '--kumi-z-modal')
    assert.deepEqual(createThemeVariables({ accent: '#000', border: '' }), { '--kumi-accent': '#000' })
    assert.ok(KUMI_THEME_PRESET_IDS.length >= 8)
    assert.equal(KUMI_THEME_PRESETS.celadon.id, 'celadon')
    const celadonVars = getThemePresetVariables('celadon', 'light')
    assert.ok(typeof celadonVars['--kumi-ring'] === 'string' && celadonVars['--kumi-ring'].length > 0)
    const customOverrides = createCustomThemeOverrides({ mode: 'light', accent: '#2563eb', radius: 'round' })
    assert.equal(customOverrides.accent, '#2563eb')
    assert.ok(typeof customOverrides.accentFg === 'string' && customOverrides.accentFg.length > 0)
    const customPreset = createThemePreset({ id: 'studio-blue', name: 'Studio Blue', extends: 'celadon', accent: '#2563eb' })
    const customVars = getThemePresetVariables(customPreset, 'dark')
    assert.ok(typeof customVars['--kumi-accent'] === 'string' && customVars['--kumi-accent'].length > 0)

    assert.equal(isSafeViewerUrl('https://example.com/a.pdf'), true)
    assert.equal(isSafeViewerUrl('../docs/guide.md'), true)
    assert.equal(isSafeViewerUrl('images/photo.png'), true)
    assert.equal(isSafeViewerUrl('/docs/intro'), true)
    assert.equal(isSafeViewerUrl('mailto:team@example.com'), true)
    assert.equal(isSafeViewerUrl('data:image/png;base64,AAAA'), true)
    assert.equal(isSafeViewerUrl('javascript:alert(1)'), false)
    assert.equal(isSafeViewerUrl('java&#x09;script:alert(1)'), false)
    assert.equal(isSafeViewerUrl('//evil.example/x'), false)
    assert.equal(isSafeViewerUrl('data:image/svg+xml,<svg/>'), false)
    assert.equal(isSafeViewerUrl('data:text/html,<script>alert(1)</script>'), false)

    const cleanHtml = sanitizeHtml('<p>Hello</p><script>alert(1)</script><a href="javascript:alert(1)" onclick="evil()">link</a>')
    assert.ok(cleanHtml.includes('<p>Hello</p>'))
    assert.ok(!cleanHtml.includes('<script'))
    assert.ok(!cleanHtml.includes('javascript:'))
    assert.ok(!cleanHtml.includes('onclick'))

    const cleanMd = sanitizeMarkdownHtml('<h2 id="intro">Intro</h2><iframe src="https://evil.example"></iframe><img src="data:image/png;base64,AAAA" alt="ok">')
    assert.ok(cleanMd.includes('Intro'))
    assert.ok(!cleanMd.includes('<iframe'))
    assert.ok(cleanMd.includes('data:image/png;base64,AAAA'))
  `
  runCommand('node', ['--input-type=module', '-e', code], sandbox)
  console.log('[verify-pack] 3/7 Pure Node ESM smoke OK (themes + viewer/sanitize)')
}

function verifyZeroPeerTypeScriptMatrix(sandbox, publicJsSubpaths) {
  const exportedSet = new Set(publicJsSubpaths)
  for (const spec of ZERO_PEER_SUBPATHS) {
    if (!exportedSet.has(spec)) {
      throw new Error(`Zero-peer TS matrix: expected subpath "${spec}" is missing from exports`)
    }
  }

  const checkFile = join(sandbox, 'consumer-zero-peer.ts')
  const imports = ZERO_PEER_SUBPATHS.map(
    (spec, idx) => `import * as m${idx} from '${spec}'\nvoid m${idx}`
  ).join('\n')
  writeFileSync(checkFile, `${imports}\n`)

  const tscBin = join(REPO_ROOT, 'node_modules', '.bin', 'tsc')
  for (const mode of TS_MODES) {
    const tsconfigPath = join(sandbox, `tsconfig.zero-peer.${mode.label}.json`)
    writeFileSync(
      tsconfigPath,
      JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2023',
            lib: ['ES2023', 'DOM', 'DOM.Iterable'],
            module: mode.module,
            moduleResolution: mode.moduleResolution,
            strict: true,
            noEmit: true,
            skipLibCheck: false,
            jsx: 'react-jsx'
          },
          include: ['consumer-zero-peer.ts']
        },
        null,
        2
      )
    )
    runCommand(tscBin, ['-p', tsconfigPath], sandbox)
  }
  console.log(
    `[verify-pack] 4/7 Zero-optional-peer TypeScript matrix OK (${ZERO_PEER_SUBPATHS.length} subpaths x Node16/NodeNext/Bundler, skipLibCheck: false)`
  )
}

function verifyOptionalPeerSandboxes(sandbox, pkgDir, publicJsSubpaths) {
  const covered = new Set([
    ...ZERO_PEER_SUBPATHS,
    ...OPTIONAL_SANDBOXES.map((entry) => entry.specifier)
  ])
  for (const spec of publicJsSubpaths) {
    if (!covered.has(spec)) {
      throw new Error(
        `Optional sandbox coverage gap: exported subpath "${spec}" is not covered by ZERO_PEER_SUBPATHS or OPTIONAL_SANDBOXES`
      )
    }
  }

  const tscBin = join(REPO_ROOT, 'node_modules', '.bin', 'tsc')

  for (const [idx, entry] of OPTIONAL_SANDBOXES.entries()) {
    const subDir = join(sandbox, `opt-${idx}`)
    const subPkgDir = join(subDir, 'node_modules', '@jeryfan', 'kumi')
    mkdirSync(dirname(subPkgDir), { recursive: true })
    cpSync(pkgDir, subPkgDir, { recursive: true })
    writeFileSync(
      join(subDir, 'package.json'),
      JSON.stringify({ name: `kumi-opt-${idx}`, private: true, type: 'module' }, null, 2)
    )

    if (entry.kind === 'client') {
      linkDeps(subDir, [...REQUIRED_RUNTIME_LINKS, ...entry.peers])
    } else {
      linkDeps(subDir, entry.peers)
    }

    const consumerFile = join(subDir, 'consumer.ts')
    writeFileSync(consumerFile, `import * as mod from '${entry.specifier}'\nvoid mod\n`)

    const compilerBase =
      entry.kind === 'node'
        ? { lib: ['ES2023'], types: ['node'] }
        : entry.kind === 'worker'
          ? { lib: ['ES2023', 'WebWorker'], types: [] }
          : { lib: ['ES2023', 'DOM', 'DOM.Iterable'], jsx: 'react-jsx' }

    const skipLibCheck = false

    for (const mode of TS_MODES) {
      const tsconfigPath = join(subDir, `tsconfig.${mode.label}.json`)
      writeFileSync(
        tsconfigPath,
        JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2023',
              ...compilerBase,
              module: mode.module,
              moduleResolution: mode.moduleResolution,
              strict: true,
              noEmit: true,
              skipLibCheck
            },
            include: ['consumer.ts']
          },
          null,
          2
        )
      )
      runCommand(tscBin, ['-p', tsconfigPath], subDir)
    }

    if (entry.kind === 'node') {
      runCommand(
        'node',
        [
          '--input-type=module',
          '-e',
          `import assert from 'node:assert/strict'; import { kumiPdfAssetsPlugin } from '${entry.specifier}'; const plugin = kumiPdfAssetsPlugin(); assert.equal(typeof plugin.name, 'string');`
        ],
        subDir
      )
    }
  }

  console.log(
    `[verify-pack] 5/7 Optional-peer / Node / Worker sandboxes OK (${OPTIONAL_SANDBOXES.length} isolated sandboxes x Node16/NodeNext/Bundler)`
  )
}

function verifyTreeShakeBudgets(sandbox) {
  const viteBin = join(REPO_ROOT, 'node_modules', '.bin', 'vite')
  for (const [idx, budget] of TREE_SHAKE_BUDGETS.entries()) {
    const entryDir = join(sandbox, `shake-${idx}`)
    mkdirSync(entryDir, { recursive: true })
    const entryFile = join(entryDir, 'entry.js')
    const outDir = join(entryDir, 'out')
    writeFileSync(entryFile, budget.code)
    writeFileSync(
      join(entryDir, 'vite.config.mjs'),
      `export default { build: { target: 'es2023', outDir: ${JSON.stringify(outDir)}, lib: { entry: ${JSON.stringify(entryFile)}, formats: ['es'], fileName: () => 'bundle.js' }, minify: true } }\n`
    )
    runCommand(viteBin, ['build', '--config', join(entryDir, 'vite.config.mjs')], sandbox)
    const bundleText = readFileSync(join(outDir, 'bundle.js'), 'utf8')
    const gzipBytes = gzipSync(bundleText).length
    if (gzipBytes > budget.maxGzipBytes) {
      throw new Error(
        `Tree-shake budget exceeded for ${budget.label}: ${gzipBytes}B gzip > ${budget.maxGzipBytes}B`
      )
    }
    for (const symbol of budget.forbidden) {
      if (bundleText.includes(symbol)) {
        throw new Error(`Tree-shake leak for ${budget.label}: found forbidden symbol "${symbol}"`)
      }
    }
    console.log(
      `[verify-pack]   - ${budget.label}: ${gzipBytes} B gzip (limit ${budget.maxGzipBytes} B)`
    )
  }
  console.log('[verify-pack] 6/7 Tree-shaking budgets OK')
}

function verifyTailwindBridgeSmoke(sandbox) {
  const cssDir = join(sandbox, 'tw-smoke')
  mkdirSync(cssDir, { recursive: true })
  const entryCss = join(cssDir, 'app.css')
  const htmlFile = join(cssDir, 'index.html')
  const outDir = join(cssDir, 'out')
  writeFileSync(
    entryCss,
    "@import 'tailwindcss';\n@import '@jeryfan/kumi/styles.css';\n@import '@jeryfan/kumi/tailwind.css';\n"
  )
  writeFileSync(
    htmlFile,
    `<!doctype html><html><head><link rel="stylesheet" href="./app.css" /></head><body class="kumi-shadcn-bridge bg-kumi-surface text-kumi-fg border-kumi-border"></body></html>\n`
  )
  const twPluginUrl = new URL(
    `file://${join(REPO_ROOT, 'node_modules', '@tailwindcss', 'vite', 'dist', 'index.mjs')}`
  ).href
  writeFileSync(
    join(cssDir, 'vite.config.mjs'),
    `import tailwindcss from ${JSON.stringify(twPluginUrl)}\nexport default { root: ${JSON.stringify(cssDir)}, plugins: [tailwindcss()], build: { outDir: ${JSON.stringify(outDir)}, emptyOutDir: true } }\n`
  )
  const viteBin = join(REPO_ROOT, 'node_modules', '.bin', 'vite')
  runCommand(viteBin, ['build', '--config', join(cssDir, 'vite.config.mjs')], sandbox)
  const assetsDir = join(outDir, 'assets')
  const cssAsset = readdirSync(assetsDir).find((name) => name.endsWith('.css'))
  if (!cssAsset) {
    throw new Error('Tailwind v4 smoke build did not emit a CSS bundle')
  }
  const builtCss = readFileSync(join(assetsDir, cssAsset), 'utf8')
  const stripped = builtCss
    .replace(CSS_COMMENT_RE, '')
    // Tailwind CSS v4 Preflight emits one [hidden] rule with !important; Kumi's own CSS is strictly 0 !important (also checked in 1/7).
    .replace(
      /\[hidden\]:where\(:not\(\[hidden=until-found\]\)\)\s*\{\s*display\s*:\s*none\s*!\s*important\s*;?\s*\}/gi,
      ''
    )
  if (CSS_IMPORTANT_RE.test(stripped)) {
    throw new Error('Tailwind v4 smoke CSS contains unexpected !important')
  }
  for (const token of [
    '--kumi-bg',
    '--kumi-z-modal',
    '.kumi-shadcn-bridge',
    '@layer',
    '.bg-kumi-surface'
  ]) {
    if (!builtCss.includes(token)) {
      throw new Error(`Tailwind v4 smoke CSS missing expected token "${token}"`)
    }
  }
  console.log('[verify-pack] 7/7 Tailwind v4 CSS bridge smoke OK')
}

function linkRequiredDeps(sandbox) {
  linkDeps(sandbox, REQUIRED_RUNTIME_LINKS)
  // Link transitive runtime/type deps that pnpm isolates inside node_modules/.pnpm.
  const twSrc = join(REPO_ROOT, 'node_modules', 'tailwindcss')
  const twDest = join(sandbox, 'node_modules', 'tailwindcss')
  if (existsSync(twSrc) && !existsSync(twDest)) {
    symlinkSync(twSrc, twDest, 'dir')
  }
}

function linkDeps(targetDir, deps) {
  for (const dep of deps) {
    const src = join(REPO_ROOT, 'node_modules', dep)
    if (!existsSync(src)) {
      throw new Error(`verify-pack: required link source missing "${src}"`)
    }
    const dest = join(targetDir, 'node_modules', dep)
    mkdirSync(dirname(dest), { recursive: true })
    if (!existsSync(dest)) {
      symlinkSync(src, dest, 'dir')
    }
  }
}

function collectFiles(dir, root) {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectFiles(full, root))
    } else if (entry.isFile()) {
      files.push(relative(root, full).replaceAll('\\', '/'))
    }
  }
  return files
}

function runCommand(cmd, args, cwd) {
  const res = spawnSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (res.status !== 0) {
    const output = [res.stdout, res.stderr].filter(Boolean).join('\n').trim()
    throw new Error(`Command failed: ${cmd} ${args.join(' ')}\n${output}`)
  }
}

main()
