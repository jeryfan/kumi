// Shared Vite 8 (Rolldown) library build & Vitest configuration factory for kumi.
// Preserves module structure, externalizes deps/peers, and enforces RSC 'use client' boundaries.
import { readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { resolve } from 'node:path'

const USE_CLIENT_DIRECTIVE_RE = /^(?:\uFEFF)?\s*['"]use client['"]\s*;?/
const HOOK_EXPORT_RE = /^use[A-Z]/
const CLIENT_RUNTIME_EXACT = new Set([
  'react',
  'react-dom',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  '@base-ui/react',
  'lucide-react'
])
const CLIENT_RUNTIME_PREFIXES = ['react/', 'react-dom/', '@base-ui/', 'lucide-react/']

/**
 * Creates a Vite 8 + Vitest config for the single-package `kumi` library.
 *
 * @param {{
 *   packageDir: string
 *   entries: Record<string, string>
 *   serverSafeModules?: readonly string[]
 *   reactPlugin: (() => unknown) | unknown
 * }} options
 */
export function createViteConfig(options) {
  const { packageDir, entries, serverSafeModules = [], reactPlugin } = options
  const externalPackages = readExternalPackageNames(packageDir)
  const resolvedEntries = resolveEntryMap(packageDir, entries)
  const serverSafeSet = new Set(serverSafeModules)

  /** @param {string} id */
  const isExternal = (id) => {
    if (id.startsWith('node:') || isBuiltin(id)) return true
    return externalPackages.some((pkg) => id === pkg || id.startsWith(`${pkg}/`))
  }

  /** @param {{ name: string; isEntry?: boolean; imports?: readonly string[] }} chunk */
  const resolveBanner = (chunk) => {
    if (serverSafeSet.has(chunk.name)) return ''
    if (chunk.isEntry || importsClientRuntime(chunk.imports ?? [])) {
      return "'use client';\n"
    }
    return ''
  }

  return {
    plugins: [
      typeof reactPlugin === 'function' ? reactPlugin() : reactPlugin,
      createUseClientPropagationPlugin(serverSafeSet)
    ],
    build: {
      target: 'es2023',
      outDir: 'dist',
      minify: false,
      // Preserve `.d.ts` declarations emitted by `tsc -b`; `pnpm build` cleans `dist/` first.
      emptyOutDir: false,
      copyPublicDir: false,
      sourcemap: /** @type {'hidden'} */ ('hidden'),
      lib: {
        entry: resolvedEntries,
        formats: /** @type {Array<'es'>} */ (['es']),
        fileName: (/** @type {string} */ _format, /** @type {string} */ entryName) =>
          `${entryName}.js`
      },
      rolldownOptions: {
        external: isExternal,
        output: {
          preserveModules: true,
          preserveModulesRoot: 'src',
          entryFileNames: '[name].js',
          banner: resolveBanner
        }
      }
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.{test,spec}.{ts,tsx}']
    }
  }
}

function readExternalPackageNames(packageDir) {
  const raw = readFileSync(resolve(packageDir, 'package.json'), 'utf8')
  const manifest = JSON.parse(raw)
  const names = new Set(['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'])
  for (const name of Object.keys(manifest.dependencies ?? {})) {
    names.add(name)
  }
  for (const name of Object.keys(manifest.peerDependencies ?? {})) {
    names.add(name)
  }
  return Array.from(names)
}

function resolveEntryMap(packageDir, entries) {
  /** @type {Record<string, string>} */
  const resolved = {}
  for (const [name, relPath] of Object.entries(entries)) {
    resolved[name] = resolve(packageDir, relPath)
  }
  return resolved
}

function importsClientRuntime(imports) {
  return imports.some((specifier) => {
    if (CLIENT_RUNTIME_EXACT.has(specifier)) return true
    return CLIENT_RUNTIME_PREFIXES.some((prefix) => specifier.startsWith(prefix))
  })
}

function createUseClientPropagationPlugin(serverSafeSet) {
  return {
    name: 'kumi-propagate-use-client',
    generateBundle(_outputOptions, bundle) {
      /** @type {Map<string, { name: string; code: string; imports: readonly string[]; exports: readonly string[] }>} */
      const chunks = new Map()
      for (const [fileName, item] of Object.entries(bundle)) {
        if (item && item.type === 'chunk') {
          chunks.set(fileName, item)
        }
      }

      // Compute transitive closure of declared server-safe modules.
      const serverSafeClosure = new Set()
      const queue = []
      for (const [fileName, chunk] of chunks) {
        if (serverSafeSet.has(chunk.name)) {
          serverSafeClosure.add(fileName)
          queue.push(fileName)
        }
      }
      while (queue.length > 0) {
        const current = queue.shift()
        const chunk = chunks.get(current)
        if (!chunk) continue
        for (const imported of chunk.imports) {
          if (chunks.has(imported) && !serverSafeClosure.has(imported)) {
            serverSafeClosure.add(imported)
            queue.push(imported)
          }
        }
      }

      // Fail loudly if any server-safe chunk pulls in client runtimes, 'use client', or React hooks.
      for (const fileName of serverSafeClosure) {
        const chunk = chunks.get(fileName)
        if (!chunk) continue
        if (USE_CLIENT_DIRECTIVE_RE.test(chunk.code)) {
          throw new Error(
            `createViteConfig: server-safe chunk "${fileName}" contains a 'use client' directive`
          )
        }
        const badRuntime = chunk.imports.find((specifier) => importsClientRuntime([specifier]))
        if (badRuntime) {
          throw new Error(
            `createViteConfig: server-safe chunk "${fileName}" statically imports client runtime "${badRuntime}"`
          )
        }
        const badHook = chunk.exports.find((exportedName) => HOOK_EXPORT_RE.test(exportedName))
        if (badHook) {
          throw new Error(
            `createViteConfig: server-safe chunk "${fileName}" exports React hook "${badHook}"`
          )
        }
      }

      // Seed client chunks and fixpoint-propagate 'use client' upward across non-server-safe imports.
      const clientChunks = new Set()
      for (const [fileName, chunk] of chunks) {
        if (serverSafeClosure.has(fileName)) continue
        if (
          USE_CLIENT_DIRECTIVE_RE.test(chunk.code) ||
          chunk.exports.some((exportedName) => HOOK_EXPORT_RE.test(exportedName)) ||
          importsClientRuntime(chunk.imports)
        ) {
          clientChunks.add(fileName)
        }
      }

      let changed = true
      while (changed) {
        changed = false
        for (const [fileName, chunk] of chunks) {
          if (serverSafeClosure.has(fileName) || clientChunks.has(fileName)) continue
          if (chunk.imports.some((imported) => clientChunks.has(imported))) {
            clientChunks.add(fileName)
            changed = true
          }
        }
      }

      for (const fileName of clientChunks) {
        const chunk = chunks.get(fileName)
        if (chunk && !USE_CLIENT_DIRECTIVE_RE.test(chunk.code)) {
          chunk.code = `'use client';\n${chunk.code}`
        }
      }
    }
  }
}
