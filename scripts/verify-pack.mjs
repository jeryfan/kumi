#!/usr/bin/env node
// Real `pnpm pack` isolated sandbox verification for @jeryfan/kumi.
// Verifies:
// 1. Tarball hygiene (required files, zero leaks/maps/sourceMappingURL/!important/private adapters & utils, clean .d.ts)
// 2. RSC boundaries (server-safe chunks omit 'use client'; client entries emit 'use client')
// 3. Pure Node ESM smoke for @jeryfan/kumi/themes
// 4. Zero-optional-peer strict tsc matrix (Node16, NodeNext, Bundler, skipLibCheck: false)
// 5. Tree-shaking gzip size budget (<= 2048 bytes) for @jeryfan/kumi/themes
// 6. Tailwind v4 CSS bridge smoke (tokens, .kumi-shadcn-bridge, @layer, zero !important)
import { spawnSync } from 'node:child_process'
import {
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
  }
]

function main() {
  const sandbox = mkdtempSync(join(tmpdir(), 'kumi-verify-pack-'))
  try {
    console.log('[verify-pack] Packing @jeryfan/kumi into isolated sandbox...')
    runCommand('pnpm', ['pack', '--pack-destination', sandbox], REPO_ROOT)
    const tarball = readdirSync(sandbox).find((name) => name.endsWith('.tgz'))
    if (!tarball) {
      throw new Error('pnpm pack did not emit a .tgz tarball')
    }

    const pkgDir = join(sandbox, 'node_modules', '@jeryfan', 'kumi')
    mkdirSync(pkgDir, { recursive: true })
    runCommand(
      'tar',
      ['-xzf', join(sandbox, tarball), '-C', pkgDir, '--strip-components=1'],
      sandbox
    )

    linkRequiredDeps(sandbox)
    writeFileSync(
      join(sandbox, 'package.json'),
      JSON.stringify({ name: 'kumi-pack-smoke', private: true, type: 'module' }, null, 2)
    )

    const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
    const { publicJsSubpaths, clientEntryJsFiles, nonClientEntryJsFiles } =
      deriveExportTargets(manifest)

    verifyTarballHygiene(pkgDir)
    verifyRscBoundaries(pkgDir, clientEntryJsFiles, nonClientEntryJsFiles)
    verifyNodeEsmSmoke(sandbox)
    verifyTypeScriptMatrix(sandbox, publicJsSubpaths)
    verifyTreeShakeBudgets(sandbox)
    verifyTailwindBridgeSmoke(sandbox)

    console.log('[verify-pack] ALL 6 CHECKS PASSED.')
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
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
  console.log(`[verify-pack] 1/6 Tarball hygiene OK (${files.length} files)`)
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
  console.log('[verify-pack] 2/6 RSC boundaries OK')
}

function verifyNodeEsmSmoke(sandbox) {
  const code = `
    import assert from 'node:assert/strict'
    import { KUMI_THEME_TOKEN_KEYS, createThemeVariables } from '@jeryfan/kumi/themes'
    assert.equal(KUMI_THEME_TOKEN_KEYS.accent, '--kumi-accent')
    assert.deepEqual(createThemeVariables({ accent: '#000', border: '' }), { '--kumi-accent': '#000' })
  `
  runCommand('node', ['--input-type=module', '-e', code], sandbox)
  console.log('[verify-pack] 3/6 Pure Node ESM smoke OK')
}

function verifyTypeScriptMatrix(sandbox, publicJsSubpaths) {
  const checkFile = join(sandbox, 'consumer.ts')
  const imports = publicJsSubpaths
    .map((spec, idx) => `import * as m${idx} from '${spec}'\nvoid m${idx}`)
    .join('\n')
  writeFileSync(checkFile, `${imports}\n`)

  const tscBin = join(REPO_ROOT, 'node_modules', '.bin', 'tsc')
  for (const mode of TS_MODES) {
    const tsconfigPath = join(sandbox, `tsconfig.${mode.label}.json`)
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
          include: ['consumer.ts']
        },
        null,
        2
      )
    )
    runCommand(tscBin, ['-p', tsconfigPath], sandbox)
  }
  console.log('[verify-pack] 4/6 Zero-optional-peer TypeScript matrix OK (Node16/NodeNext/Bundler)')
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
  console.log('[verify-pack] 5/6 Tree-shaking budgets OK')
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
    // Tailwind CSS v4 Preflight emits one [hidden] rule with !important; Kumi's own CSS is strictly 0 !important (also checked in 1/6).
    .replace(
      /\[hidden\]:where\(:not\(\[hidden=until-found\]\)\)\s*\{\s*display\s*:\s*none\s*!\s*important\s*;?\s*\}/gi,
      ''
    )
  if (CSS_IMPORTANT_RE.test(stripped)) {
    throw new Error('Tailwind v4 smoke CSS contains unexpected !important')
  }
  for (const token of ['--kumi-bg', '.kumi-shadcn-bridge', '@layer', '.bg-kumi-surface']) {
    if (!builtCss.includes(token)) {
      throw new Error(`Tailwind v4 smoke CSS missing expected token "${token}"`)
    }
  }
  console.log('[verify-pack] 6/6 Tailwind v4 CSS bridge smoke OK')
}

function linkRequiredDeps(sandbox) {
  for (const dep of REQUIRED_RUNTIME_LINKS) {
    const src = join(REPO_ROOT, 'node_modules', dep)
    if (!existsSync(src)) {
      throw new Error(`verify-pack: required link source missing "${src}"`)
    }
    const dest = join(sandbox, 'node_modules', dep)
    mkdirSync(dirname(dest), { recursive: true })
    if (!existsSync(dest)) {
      symlinkSync(src, dest, 'dir')
    }
  }
  // Link transitive runtime/type deps that pnpm isolates inside node_modules/.pnpm.
  const twSrc = join(REPO_ROOT, 'node_modules', 'tailwindcss')
  const twDest = join(sandbox, 'node_modules', 'tailwindcss')
  if (existsSync(twSrc) && !existsSync(twDest)) {
    symlinkSync(twSrc, twDest, 'dir')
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
