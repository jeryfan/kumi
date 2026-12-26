// Vite 8 / Vitest configuration for @jeryfan/kumi.
// Derives library entry points and playground aliases directly from package.json#exports (single source of truth).
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { createViteConfig } from './scripts/create-vite-config.mjs'
import { NON_CLIENT_MODULES } from './scripts/non-client-modules.mjs'
import { kumiPdfAssetsPlugin } from './src/components/pdf/vite.js'

export { NON_CLIENT_MODULES }
export const SERVER_SAFE_MODULES = NON_CLIENT_MODULES

const SOURCE_EXTS = ['.ts', '.tsx', '.mts', '.js', '.jsx']

function readManifest(pkgDir: string): {
  readonly name: string
  readonly exports?: Record<string, string | { readonly import?: string }>
} {
  // Why: Local package.json always defines string `name` and an `exports` map object.
  return JSON.parse(readFileSync(resolve(pkgDir, 'package.json'), 'utf8')) as {
    readonly name: string
    readonly exports?: Record<string, string | { readonly import?: string }>
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function resolveDistStemToRelativeSrc(pkgDir: string, distImport: string): string | null {
  const stem = distImport.replace(/^\.\/dist\//, '').replace(/\.js$/, '')
  for (const ext of SOURCE_EXTS) {
    const rel = `src/${stem}${ext}`
    if (existsSync(resolve(pkgDir, rel))) return rel
  }
  return null
}

function deriveLibraryEntries(pkgDir: string): Record<string, string> {
  const manifest = readManifest(pkgDir)
  const entries: Record<string, string> = {}
  for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
    if (subpath === './package.json' || typeof target === 'string') continue
    if (typeof target.import !== 'string' || !target.import.startsWith('./dist/')) continue
    const stem = target.import.slice('./dist/'.length).replace(/\.js$/, '')
    const relSrc = resolveDistStemToRelativeSrc(pkgDir, target.import)
    if (relSrc) {
      entries[stem] = relSrc
    }
  }
  return entries
}

function buildPlaygroundAliases(
  pkgDir: string
): Array<{ readonly find: RegExp; readonly replacement: string }> {
  const manifest = readManifest(pkgDir)
  const aliases: Array<{ readonly find: RegExp; readonly replacement: string }> = []
  for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
    if (subpath === './package.json') continue
    const specifier = subpath === '.' ? manifest.name : `${manifest.name}/${subpath.slice(2)}`
    if (typeof target === 'string') {
      aliases.push({
        find: new RegExp(`^${escapeRegExp(specifier)}$`),
        replacement: resolve(pkgDir, target)
      })
    } else if (typeof target.import === 'string') {
      const relSrc = resolveDistStemToRelativeSrc(pkgDir, target.import)
      if (relSrc) {
        aliases.push({
          find: new RegExp(`^${escapeRegExp(specifier)}$`),
          replacement: resolve(pkgDir, relSrc)
        })
      }
    }
  }
  return aliases
}

export default defineConfig(({ command, mode }) => {
  const pkgDir = import.meta.dirname
  const isPlaygroundDev = command === 'serve' && mode !== 'test'
  const isPlaygroundBuild = command === 'build' && mode === 'playground'

  if (isPlaygroundDev || isPlaygroundBuild) {
    return {
      plugins: [react(), tailwindcss(), kumiPdfAssetsPlugin()],
      resolve: {
        alias: buildPlaygroundAliases(pkgDir)
      },
      build: {
        target: 'es2023',
        outDir: 'dist-playground',
        emptyOutDir: true,
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: 'vendor-react',
                  test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/
                },
                { name: 'vendor-base-ui', test: /node_modules[\\/]@base-ui[\\/]/ },
                { name: 'vendor-router', test: /node_modules[\\/](?:@tanstack|zod)[\\/]/ },
                { name: 'vendor-icons', test: /node_modules[\\/]lucide-react[\\/]/ },
                { name: 'vendor-dnd', test: /node_modules[\\/]@dnd-kit[\\/]/ },
                { name: 'vendor-pdf', test: /node_modules[\\/]pdfjs-dist[\\/]/ },
                { name: 'vendor-docx', test: /node_modules[\\/](?:docx-preview|jszip)[\\/]/ },
                { name: 'vendor-mermaid', test: /node_modules[\\/]mermaid[\\/]/ },
                {
                  name: 'vendor-mermaid-core',
                  test: /node_modules[\\/]@mermaid-js[\\/]core[\\/]/
                },
                {
                  name: 'vendor-mermaid-shared',
                  test: /node_modules[\\/]@mermaid-js[\\/](?:shared|mermaid-base)[\\/]/
                },
                {
                  name: 'vendor-mermaid-flowchart',
                  test: /node_modules[\\/]@mermaid-js[\\/]diagram-flowchart[\\/]/
                },
                { name: 'vendor-viewers', test: /node_modules[\\/](?:marked|@zip\.js)[\\/]/ },
                {
                  name: 'kumi-shell',
                  test: /[\\/]src[\\/]components[\\/](?:tab-group|panel-group|workbench|content|tree-view|command-palette|chat-thread|element-picker)[\\/]/
                },
                {
                  name: 'kumi-viewers',
                  test: /[\\/]src[\\/]components[\\/](?:viewer|pdf|docx|slides|spreadsheet|markdown|mermaid|notebook|archive|log-viewer|json-viewer|trace-viewer|image-annotator)[\\/]/
                },
                {
                  name: 'kumi-editors',
                  test: /[\\/]src[\\/]components[\\/](?:canvas|workflow|code-editor|markdown-editor|inspector)[\\/]/
                },
                {
                  name: 'kumi-ai',
                  test: /[\\/]src[\\/]components[\\/]ai[\\/]/
                }
              ]
            }
          }
        }
      }
    }
  }

  return createViteConfig({
    packageDir: pkgDir,
    entries: deriveLibraryEntries(pkgDir),
    serverSafeModules: SERVER_SAFE_MODULES,
    reactPlugin: react
  })
})
