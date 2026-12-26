#!/usr/bin/env node
// Architecture boundary gate for @jeryfan/kumi.
// Enforces B1 (no base primitives / private adapters & utils), B2 (L0→L2 DAG & domain isolation),
// B3 (adapter-only @base-ui, forbidden deps & host purity), B4 (CSS hygiene), and B5 (manifest/vite parity).
import { parse } from '@babel/parser'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_PATH = fileURLToPath(import.meta.url)
const REPO_ROOT = resolve(dirname(SCRIPT_PATH), '..')

export const PRIVATE_TOP_DIRS = new Set(['adapters', 'utils'])

export const FORBIDDEN_PRIMITIVE_NAMES = new Set([
  'button',
  'input',
  'textarea',
  'checkbox',
  'switch',
  'slider',
  'select',
  'radio',
  'badge',
  'tag',
  'alert',
  'dialog',
  'alert-dialog',
  'popover',
  'tooltip',
  'menu',
  'dropdown-menu',
  'context-menu',
  'toast',
  'avatar',
  'card',
  'separator',
  'skeleton',
  'spinner',
  'progress',
  'accordion',
  'tabs',
  'label',
  'form',
  'segmented-control'
])

export const FORBIDDEN_PACKAGE_PREFIXES = [
  '@radix-ui/',
  'antd',
  '@mui/material',
  '@mantine/',
  '@chakra-ui/',
  'electron'
]

export const CLIENT_RUNTIME_PREFIXES = ['react', 'react-dom', '@base-ui/', 'lucide-react']

export const VALID_DOMAINS = new Set(['shell', 'viewers', 'editors', 'ai'])

// Register each real component directory under src/components/<name> -> 'shell' | 'viewers' | 'editors' | 'ai'.
// Unregistered directories fail B2-unregistered-component instead of silently bypassing domain isolation.
export const COMPONENT_DOMAINS = new Map([
  ['tab-group', 'shell'],
  ['panel-group', 'shell'],
  ['workbench', 'shell'],
  ['content', 'shell'],
  ['command-palette', 'shell'],
  ['chat-thread', 'shell'],
  ['annotator', 'shell'],
  ['viewer', 'viewers'],
  ['markdown', 'viewers'],
  ['mermaid', 'viewers'],
  ['notebook', 'viewers'],
  ['pdf', 'viewers'],
  ['docx', 'viewers'],
  ['slides', 'viewers'],
  ['spreadsheet', 'viewers'],
  ['archive', 'viewers'],
  ['log-viewer', 'viewers'],
  ['json-viewer', 'viewers'],
  ['trace-viewer', 'viewers'],
  ['canvas', 'editors'],
  ['workflow', 'editors'],
  ['code-editor', 'editors'],
  ['markdown-editor', 'editors'],
  ['inspector', 'editors'],
  ['ai', 'ai']
])

const CODE_FILE_RE = /\.(?:[cm]?[jt]sx?)$/
const TEST_FILE_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$/
const NODE_HELPER_FILE_RE = /^src\/components\/[^/]+\/(?:vite|assets)\.ts$/
const CSS_COMMENT_RE = /\/\*[\s\S]*?\*\//g
const CSS_IMPORTANT_RE = /!\s*important\b/i
const UNSCOPED_ELEMENT_RESET_RE = /(?:^|[;{}])\s*(?:\*|html|body|button)\s*(?:,|\{)/g
const SOURCE_EXTS = ['.ts', '.tsx', '.mts', '.js', '.jsx']

function main() {
  const result = checkBoundaries(REPO_ROOT)
  if (result.hits.length > 0) {
    console.error(`\nBoundary check failed with ${result.hits.length} violation(s):`)
    for (const hit of result.hits) {
      console.error(`  x [${hit.rule}] ${hit.location}: ${hit.detail}`)
    }
    process.exit(1)
  }
  console.log(
    `[check-boundaries] OK (${result.codeFiles} code files, ${result.cssFiles} css files scanned)`
  )
}

export function checkBoundaries(repoRoot = REPO_ROOT, options = {}) {
  const componentDomains = options.componentDomains ?? COMPONENT_DOMAINS
  const hits = []
  const manifestPath = join(repoRoot, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))

  checkManifestAndPrimitives(repoRoot, manifest, componentDomains, hits)

  const srcDir = join(repoRoot, 'src')
  const allFiles = existsSync(srcDir) ? collectFiles(srcDir, repoRoot) : []
  const codeFiles = allFiles.filter((rel) => CODE_FILE_RE.test(rel) && !TEST_FILE_RE.test(rel))
  const cssFiles = allFiles.filter((rel) => rel.endsWith('.css'))

  for (const relPath of codeFiles) {
    const source = readFileSync(join(repoRoot, relPath), 'utf8')
    hits.push(...analyzeModuleBoundaries(source, relPath, { componentDomains }))
  }

  for (const relPath of cssFiles) {
    const css = readFileSync(join(repoRoot, relPath), 'utf8')
    hits.push(...analyzeCssHygiene(css, relPath))
  }

  return { hits, codeFiles: codeFiles.length, cssFiles: cssFiles.length }
}

export function analyzeModuleBoundaries(source, relPath, options = {}) {
  const componentDomains = options.componentDomains ?? COMPONENT_DOMAINS
  const hits = []
  const normalized = relPath.replaceAll('\\', '/')
  const isJsx = normalized.endsWith('.tsx') || normalized.endsWith('.jsx')
  const ast = parse(source, {
    sourceType: 'module',
    plugins: isJsx ? ['typescript', 'jsx'] : ['typescript'],
    errorRecovery: true
  })

  const specifiers = extractModuleSpecifiers(ast)
  const sourceLayer = classifyLayer(normalized)
  const sourceComponent = getComponentName(normalized)
  const allowNodeBuiltins = NODE_HELPER_FILE_RE.test(normalized)

  for (const spec of specifiers) {
    // B1: src/index.ts must never export or import private adapters/ or utils/
    if (normalized === 'src/index.ts' && isRelativePrivateTarget(spec, normalized)) {
      hits.push({
        rule: 'B1-private-module',
        location: normalized,
        detail: `src/index.ts must not expose private module "${spec}" (adapters/ and utils/ are internal)`
      })
    }

    // B3: Third-party primitive library (@base-ui/*) may only be imported inside src/adapters/
    if (!normalized.startsWith('src/adapters/') && isBaseUiSpecifier(spec)) {
      hits.push({
        rule: 'B3-adapter-only',
        location: normalized,
        detail: `third-party primitive "${spec}" may only be imported inside src/adapters/`
      })
    }

    // B3: Forbidden packages & Node built-ins
    if (isForbiddenPackage(spec)) {
      hits.push({
        rule: 'B3-forbidden-dep',
        location: normalized,
        detail: `forbidden dependency "${spec}" (use @base-ui/react + lucide-react internally)`
      })
    }
    if (!allowNodeBuiltins && isNodeBuiltinSpecifier(spec)) {
      hits.push({
        rule: 'B3-node-builtin',
        location: normalized,
        detail: `Node built-in "${spec}" is not allowed outside */vite.ts or */assets.ts`
      })
    }

    // B2: Layer DAG & L2 domain isolation
    if (sourceLayer === 'L0' && isClientRuntimeSpecifier(spec)) {
      hits.push({
        rule: 'B2-l0-client-runtime',
        location: normalized,
        detail: `L0 module must stay pure and cannot import client runtime "${spec}"`
      })
    }

    if (spec.startsWith('.')) {
      const targetRel = resolveRelativePosix(normalized, spec)
      const targetLayer = classifyLayer(targetRel)
      if (sourceLayer === 'L0' && (targetLayer === 'L1' || targetLayer === 'L2')) {
        hits.push({
          rule: 'B2-layer-dag',
          location: normalized,
          detail: `L0 module cannot import ${targetLayer} module "${targetRel}"`
        })
      } else if (sourceLayer === 'L1' && targetLayer === 'L2') {
        hits.push({
          rule: 'B2-layer-dag',
          location: normalized,
          detail: `L1 module cannot import L2 module "${targetRel}"`
        })
      } else if (normalized.startsWith('src/adapters/') && targetRel.startsWith('src/provider/')) {
        hits.push({
          rule: 'B2-adapter-no-provider',
          location: normalized,
          detail: `adapter module cannot import provider module "${targetRel}" (keep provider -> adapters one-way)`
        })
      } else if (sourceLayer === 'L2' && targetLayer === 'L2') {
        const targetComponent = getComponentName(targetRel)
        if (sourceComponent && targetComponent && sourceComponent !== targetComponent) {
          const sourceDomain = componentDomains.get(sourceComponent)
          const targetDomain = componentDomains.get(targetComponent)
          if (sourceDomain && targetDomain && sourceDomain !== targetDomain) {
            hits.push({
              rule: 'B2-domain-isolation',
              location: normalized,
              detail: `L2 domain "${sourceDomain}" (${sourceComponent}) cannot import "${targetDomain}" (${targetComponent})`
            })
          }
        }
      }
    }
  }

  return hits
}

const CSS_URL_RE = /\burl\([^)]*\)/gi
const CSS_HEX_COLOR_RE = /(?:^|[:,\s(])#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/
const CSS_RGBA_RE = /\brgba\s*\(/i

export function analyzeCssHygiene(css, relPath) {
  const hits = []
  const normalizedPath = relPath.replaceAll('\\', '/')
  const stripped = css.replace(CSS_COMMENT_RE, '')

  if (CSS_IMPORTANT_RE.test(stripped)) {
    hits.push({
      rule: 'B4-no-important',
      location: relPath,
      detail: 'CSS must not use !important'
    })
  }

  if (normalizedPath.startsWith('src/components/')) {
    const withoutUrls = stripped.replace(CSS_URL_RE, 'url()')
    const hexMatch = CSS_HEX_COLOR_RE.exec(withoutUrls)
    if (hexMatch) {
      hits.push({
        rule: 'B4-no-hardcoded-color',
        location: relPath,
        detail: `component CSS must derive colors from --kumi-* tokens instead of hardcoded hex "${hexMatch[0].trim()}"`
      })
    }
    if (CSS_RGBA_RE.test(withoutUrls)) {
      hits.push({
        rule: 'B4-no-hardcoded-color',
        location: relPath,
        detail:
          'component CSS must derive alpha colors via color-mix(in srgb, var(--kumi-*) ...) instead of raw rgba(...)'
      })
    }
  }

  const hasLayerOrTheme = /@layer\b|@theme\b/.test(stripped)
  const withoutImports = stripped.replace(/@import\s+[^;]+;/g, '').trim()
  if (!hasLayerOrTheme && withoutImports.length > 0) {
    hits.push({
      rule: 'B4-layer-required',
      location: relPath,
      detail: 'CSS must declare @layer or @theme (or contain only @import statements)'
    })
  }

  const withoutKeyframes = stripped.replace(/@keyframes\s+[^{]+\{(?:[^{}]*|\{[^{}]*\})*\}/g, '')
  UNSCOPED_ELEMENT_RESET_RE.lastIndex = 0
  let match
  while ((match = UNSCOPED_ELEMENT_RESET_RE.exec(withoutKeyframes)) !== null) {
    const token = match[0].trim()
    hits.push({
      rule: 'B4-no-global-reset',
      location: relPath,
      detail: `avoid unscoped global element reset "${token}" (scope under [data-kumi-scope] or .kumi-*)`
    })
  }

  return hits
}

function checkManifestAndPrimitives(repoRoot, manifest, componentDomains, hits) {
  const componentsDir = join(repoRoot, 'src', 'components')
  if (existsSync(componentsDir)) {
    for (const entry of readdirSync(componentsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      if (FORBIDDEN_PRIMITIVE_NAMES.has(entry.name)) {
        hits.push({
          rule: 'B1-forbidden-primitive',
          location: `src/components/${entry.name}`,
          detail: `generic L2 primitive "${entry.name}" must not live in kumi`
        })
        continue
      }
      const domain = componentDomains.get(entry.name)
      if (!domain || !VALID_DOMAINS.has(domain)) {
        hits.push({
          rule: 'B2-unregistered-component',
          location: `src/components/${entry.name}`,
          detail: `register "${entry.name}" in COMPONENT_DOMAINS (${Array.from(VALID_DOMAINS).join(' | ')}) in scripts/check-boundaries.mjs`
        })
      }
    }
  }

  const filesSet = new Set(manifest.files ?? [])
  const exportsMap = manifest.exports ?? {}

  for (const [subpath, target] of Object.entries(exportsMap)) {
    if (subpath === './package.json') continue

    const cleanSubpath = subpath.startsWith('./') ? subpath.slice(2) : subpath
    const firstSegment = cleanSubpath.split('/')[0]?.replace(/\.css$/, '') ?? ''

    if (PRIVATE_TOP_DIRS.has(firstSegment)) {
      hits.push({
        rule: 'B1-private-module',
        location: `package.json#exports["${subpath}"]`,
        detail: `private src/${firstSegment}/ must never be exposed in package.json exports`
      })
    }

    if (FORBIDDEN_PRIMITIVE_NAMES.has(firstSegment)) {
      hits.push({
        rule: 'B1-forbidden-primitive',
        location: `package.json#exports["${subpath}"]`,
        detail: `generic L2 primitive subpath "${subpath}" must not be exported by @jeryfan/kumi`
      })
    }

    if (typeof target === 'string') {
      if (targetIncludesPrivateDir(target)) {
        hits.push({
          rule: 'B1-private-module',
          location: `package.json#exports["${subpath}"]`,
          detail: `export target "${target}" exposes private adapters/ or utils/`
        })
      }
      const absTarget = join(repoRoot, target)
      if (!existsSync(absTarget)) {
        hits.push({
          rule: 'B5-export-missing',
          location: `package.json#exports["${subpath}"]`,
          detail: `export target "${target}" does not exist`
        })
      }
      const normalizedTarget = target.replace(/^\.\//, '')
      const coveredByFiles =
        filesSet.has(normalizedTarget) ||
        (normalizedTarget.startsWith('src/') &&
          normalizedTarget.endsWith('.css') &&
          filesSet.has('src/**/*.css'))
      if (!coveredByFiles) {
        hits.push({
          rule: 'B5-files-missing',
          location: `package.json#files`,
          detail: `exported asset "${normalizedTarget}" is missing from package.json files`
        })
      }
    } else if (target && typeof target === 'object' && typeof target.import === 'string') {
      const importTarget = target.import
      if (targetIncludesPrivateDir(importTarget)) {
        hits.push({
          rule: 'B1-private-module',
          location: `package.json#exports["${subpath}"]`,
          detail: `export target "${importTarget}" exposes private adapters/ or utils/`
        })
      }
      if (importTarget.startsWith('./dist/') && importTarget.endsWith('.js')) {
        const entryKey = importTarget.slice('./dist/'.length, -'.js'.length)
        const hasSrc = SOURCE_EXTS.some((ext) =>
          existsSync(join(repoRoot, 'src', `${entryKey}${ext}`))
        )
        if (!hasSrc) {
          hits.push({
            rule: 'B5-export-missing',
            location: `package.json#exports["${subpath}"]`,
            detail: `no matching source file for "${importTarget}" under src/`
          })
        }
        if (!filesSet.has('dist')) {
          hits.push({
            rule: 'B5-files-missing',
            location: 'package.json#files',
            detail: 'dist must be listed in package.json files for JS exports'
          })
        }
      }
    }
  }
}

function extractModuleSpecifiers(ast) {
  const specifiers = []
  walkAst(ast.program, (node) => {
    if (
      (node.type === 'ImportDeclaration' ||
        node.type === 'ExportNamedDeclaration' ||
        node.type === 'ExportAllDeclaration') &&
      typeof node.source?.value === 'string'
    ) {
      specifiers.push(node.source.value)
      return
    }

    if (node.type === 'ImportExpression') {
      const value = extractStaticStringLiteral(node.source)
      if (value !== null) {
        specifiers.push(value)
      }
      return
    }

    if (node.type === 'CallExpression' && node.callee?.type === 'Import') {
      const value = extractStaticStringLiteral(node.arguments?.[0])
      if (value !== null) {
        specifiers.push(value)
      }
      return
    }

    if (node.type === 'TSImportType') {
      const value = extractStaticStringLiteral(node.argument)
      if (value !== null) {
        specifiers.push(value)
      }
    }
  })
  return specifiers
}

function extractStaticStringLiteral(node) {
  if (!node || typeof node !== 'object') return null
  if (node.type === 'StringLiteral' && typeof node.value === 'string') {
    return node.value
  }
  if (
    node.type === 'TemplateLiteral' &&
    Array.isArray(node.expressions) &&
    node.expressions.length === 0 &&
    Array.isArray(node.quasis) &&
    node.quasis.length === 1
  ) {
    return node.quasis[0]?.value?.cooked ?? node.quasis[0]?.value?.raw ?? null
  }
  return null
}

function walkAst(root, visitor) {
  if (!root || typeof root !== 'object') return
  visitor(root)
  for (const key of Object.keys(root)) {
    if (
      key === 'loc' ||
      key === 'start' ||
      key === 'end' ||
      key === 'tokens' ||
      key === 'comments'
    ) {
      continue
    }
    const child = root[key]
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && typeof item.type === 'string') {
          walkAst(item, visitor)
        }
      }
    } else if (child && typeof child.type === 'string') {
      walkAst(child, visitor)
    }
  }
}

function classifyLayer(relPath) {
  if (relPath.startsWith('src/utils/') || relPath.startsWith('src/themes/')) return 'L0'
  if (relPath.startsWith('src/adapters/') || relPath.startsWith('src/provider/')) return 'L1'
  if (relPath.startsWith('src/components/')) return 'L2'
  return 'root'
}

function getComponentName(relPath) {
  const match = relPath.match(/^src\/components\/([^/]+)\//)
  return match ? match[1] : null
}

function isRelativePrivateTarget(spec, fromRel) {
  if (!spec.startsWith('.')) return false
  const resolved = resolveRelativePosix(fromRel, spec)
  return resolved.startsWith('src/adapters/') || resolved.startsWith('src/utils/')
}

function targetIncludesPrivateDir(target) {
  return target.includes('/adapters/') || target.includes('/utils/')
}

function isBaseUiSpecifier(spec) {
  return spec === '@base-ui/react' || spec.startsWith('@base-ui/')
}

function resolveRelativePosix(fromRel, spec) {
  const baseDir = dirname(fromRel)
  const joined = `${baseDir}/${spec}`.split('/')
  const parts = []
  for (const part of joined) {
    if (!part || part === '.') continue
    if (part === '..') {
      parts.pop()
    } else {
      parts.push(part)
    }
  }
  return parts.join('/')
}

function isForbiddenPackage(spec) {
  return FORBIDDEN_PACKAGE_PREFIXES.some((prefix) => {
    if (prefix.endsWith('/')) return spec.startsWith(prefix)
    return spec === prefix || spec.startsWith(`${prefix}/`)
  })
}

function isClientRuntimeSpecifier(spec) {
  return CLIENT_RUNTIME_PREFIXES.some((prefix) => {
    if (prefix.endsWith('/')) return spec.startsWith(prefix)
    return spec === prefix || spec.startsWith(`${prefix}/`)
  })
}

function isNodeBuiltinSpecifier(spec) {
  return spec.startsWith('node:') || isBuiltin(spec)
}

function collectFiles(dir, repoRoot) {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectFiles(full, repoRoot))
    } else if (entry.isFile()) {
      files.push(relative(repoRoot, full).replaceAll('\\', '/'))
    }
  }
  return files
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
  main()
}
