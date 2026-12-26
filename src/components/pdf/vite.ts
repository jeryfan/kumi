// Node-only Vite build/dev helper serving and copying offline pdfjs-dist worker, CMap, and standard font assets.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'

export interface KumiPdfAssetsPluginOptions {
  /** Public URL prefix under which PDF.js assets are served and emitted (defaults to `"/assets/kumi-pdf"`). */
  readonly basePath?: string
  /** Whether to copy and serve `pdfjs-dist/cmaps/` files (defaults to true). */
  readonly copyCmaps?: boolean
  /** Whether to copy and serve `pdfjs-dist/standard_fonts/` files (defaults to true). */
  readonly copyStandardFonts?: boolean
  /** Optional file URL or path used to resolve `pdfjs-dist` (defaults to this module's URL). */
  readonly resolveFrom?: string
}

export interface ResolvePdfjsAssetsOptions {
  /** Whether to require `pdfjs-dist/cmaps/` to exist on disk (defaults to true). */
  readonly copyCmaps?: boolean
  /** Whether to require `pdfjs-dist/standard_fonts/` to exist on disk (defaults to true). */
  readonly copyStandardFonts?: boolean
}

export interface ResolvedPdfAssetPaths {
  readonly packageDir: string
  readonly workerFile: string
  readonly cmapsDir: string
  readonly standardFontsDir: string
}

export interface KumiPdfAssetUrls {
  readonly workerSrc: string
  readonly cMapUrl: string
  readonly standardFontDataUrl: string
}

const DEFAULT_BASE_PATH = '/assets/kumi-pdf'
const WORKER_FILENAME = 'pdf.worker.min.mjs'

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.bcmap': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pfb': 'application/octet-stream'
}

/**
 * Computes matching offline PDF.js asset URLs for `<PdfViewer>` or `pdfViewerPlugin()` given a `basePath`.
 */
export function getKumiPdfAssetUrls(basePath: string = DEFAULT_BASE_PATH): KumiPdfAssetUrls {
  const normalized = normalizeBasePath(basePath)
  return {
    workerSrc: `${normalized}/${WORKER_FILENAME}`,
    cMapUrl: `${normalized}/cmaps/`,
    standardFontDataUrl: `${normalized}/standard_fonts/`
  }
}

/**
 * Resolves installed `pdfjs-dist` worker, CMap, and standard font paths on disk.
 * Throws an explicit error when `pdfjs-dist` or required assets are missing (never falls back to a CDN).
 */
export function resolvePdfjsAssets(
  resolveFrom?: string,
  options: ResolvePdfjsAssetsOptions = {}
): ResolvedPdfAssetPaths {
  const copyCmaps = options.copyCmaps ?? true
  const copyStandardFonts = options.copyStandardFonts ?? true
  const resolverBase = resolveFrom ?? import.meta.url
  const req = createRequire(resolverBase)

  let pkgJsonPath: string
  try {
    pkgJsonPath = req.resolve('pdfjs-dist/package.json')
  } catch (err: unknown) {
    throw new Error(
      'kumiPdfAssetsPlugin requires "pdfjs-dist" to be installed. Install "pdfjs-dist" in your project dependencies.',
      { cause: err }
    )
  }

  const packageDir = dirname(pkgJsonPath)
  const workerFile = join(packageDir, 'build', WORKER_FILENAME)
  const cmapsDir = join(packageDir, 'cmaps')
  const standardFontsDir = join(packageDir, 'standard_fonts')

  if (!existsSync(workerFile)) {
    throw new Error(`Missing pdfjs-dist worker asset at "${workerFile}".`)
  }
  if (copyCmaps && !existsSync(cmapsDir)) {
    throw new Error(`Missing pdfjs-dist cmaps directory at "${cmapsDir}".`)
  }
  if (copyStandardFonts && !existsSync(standardFontsDir)) {
    throw new Error(`Missing pdfjs-dist standard_fonts directory at "${standardFontsDir}".`)
  }

  return { packageDir, workerFile, cmapsDir, standardFontsDir }
}

/**
 * Vite plugin that serves offline `pdfjs-dist` worker, CMap, and standard font files during dev
 * and copies them into Vite's build `outDir` without any public CDN dependency.
 */
export function kumiPdfAssetsPlugin(options: KumiPdfAssetsPluginOptions = {}): Plugin {
  const normalizedBasePath = normalizeBasePath(options.basePath ?? DEFAULT_BASE_PATH)
  const copyCmaps = options.copyCmaps ?? true
  const copyStandardFonts = options.copyStandardFonts ?? true
  let resolvedConfig: ResolvedConfig | null = null

  return {
    name: 'kumi:pdf-assets',

    configResolved(config) {
      resolvedConfig = config
    },

    configureServer(server) {
      const assets = resolvePdfjsAssets(options.resolveFrom, { copyCmaps, copyStandardFonts })
      const routePrefix = joinUrlBase(resolvedConfig?.base ?? '/', normalizedBasePath)
      server.middlewares.use(
        createPdfAssetsMiddleware(assets, routePrefix, { copyCmaps, copyStandardFonts })
      )
    },

    configurePreviewServer(server) {
      const assets = resolvePdfjsAssets(options.resolveFrom, { copyCmaps, copyStandardFonts })
      const routePrefix = joinUrlBase(resolvedConfig?.base ?? '/', normalizedBasePath)
      server.middlewares.use(
        createPdfAssetsMiddleware(assets, routePrefix, { copyCmaps, copyStandardFonts })
      )
    },

    closeBundle() {
      if (resolvedConfig?.command === 'serve') {
        return
      }
      const assets = resolvePdfjsAssets(options.resolveFrom, { copyCmaps, copyStandardFonts })
      const rootDir = resolvedConfig?.root ?? process.cwd()
      const configuredOutDir = resolvedConfig?.build.outDir ?? 'dist'
      const outDir = isAbsolute(configuredOutDir)
        ? configuredOutDir
        : resolve(rootDir, configuredOutDir)

      const targetRoot = join(outDir, normalizedBasePath.replace(/^\/+/, ''))
      mkdirSync(targetRoot, { recursive: true })
      copyFileSync(assets.workerFile, join(targetRoot, WORKER_FILENAME))

      if (copyCmaps) {
        cpSync(assets.cmapsDir, join(targetRoot, 'cmaps'), { recursive: true })
      }
      if (copyStandardFonts) {
        cpSync(assets.standardFontsDir, join(targetRoot, 'standard_fonts'), { recursive: true })
      }
    }
  }
}

function createPdfAssetsMiddleware(
  assets: ResolvedPdfAssetPaths,
  routePrefix: string,
  flags: { readonly copyCmaps: boolean; readonly copyStandardFonts: boolean }
): (
  req: { readonly method?: string; readonly url?: string },
  res: {
    statusCode: number
    setHeader: (name: string, value: string) => void
    end: (body?: Buffer | string) => void
  },
  next: () => void
) => void {
  const prefixWithSlash = `${routePrefix}/`
  return (req, res, next) => {
    const method = req.method ?? 'GET'
    if (method !== 'GET' && method !== 'HEAD') {
      next()
      return
    }

    const rawUrl = req.url ?? ''
    const pathname = stripQueryAndHash(rawUrl)
    if (!pathname.startsWith(prefixWithSlash)) {
      next()
      return
    }

    const relAssetPath = decodePathnameSafe(pathname.slice(prefixWithSlash.length))
    if (relAssetPath === null) {
      res.statusCode = 400
      res.end('Invalid asset path')
      return
    }

    const targetFile = resolveServedAssetFile(assets, relAssetPath, flags)
    if (!targetFile) {
      res.statusCode = 404
      res.end('PDF asset not found')
      return
    }

    res.statusCode = 200
    res.setHeader('Content-Type', getContentType(targetFile))
    res.setHeader('Cache-Control', 'public, max-age=3600')
    if (method === 'HEAD') {
      const stats = statSync(targetFile)
      res.setHeader('Content-Length', String(stats.size))
      res.end()
    } else {
      const body = readFileSync(targetFile)
      res.setHeader('Content-Length', String(body.byteLength))
      res.end(body)
    }
  }
}

function normalizeBasePath(input: string): string {
  const trimmed = input.trim().replaceAll('\\', '/')
  if (trimmed.length === 0) {
    throw new Error('kumiPdfAssetsPlugin "basePath" must be a non-empty URL path.')
  }
  const segments = trimmed.split('/').filter((seg) => seg.length > 0)
  if (segments.some((seg) => seg === '..' || seg === '.')) {
    throw new Error(`kumiPdfAssetsPlugin "basePath" must not contain path traversal: "${input}"`)
  }
  return `/${segments.join('/')}`
}

function joinUrlBase(viteBase: string, assetBasePath: string): string {
  let cleanViteBase = viteBase.trim()
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(cleanViteBase)) {
    try {
      cleanViteBase = new URL(cleanViteBase).pathname
    } catch {
      // Why: Fall back to raw configured base if URL parsing fails on a malformed base value.
    }
  } else if (cleanViteBase.startsWith('//')) {
    try {
      cleanViteBase = new URL(`https:${cleanViteBase}`).pathname
    } catch {
      // Why: Fall back to raw configured base if protocol-relative URL parsing fails.
    }
  }
  cleanViteBase = cleanViteBase.replace(/\/+$/, '')
  if (cleanViteBase.length === 0 || cleanViteBase === '/' || cleanViteBase === '.') {
    return assetBasePath
  }
  const withLeadingSlash = cleanViteBase.startsWith('/') ? cleanViteBase : `/${cleanViteBase}`
  return `${withLeadingSlash}${assetBasePath}`
}

function stripQueryAndHash(url: string): string {
  const qIdx = url.indexOf('?')
  const hIdx = url.indexOf('#')
  const cut =
    qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : qIdx >= 0 ? qIdx : hIdx >= 0 ? hIdx : -1
  return cut >= 0 ? url.slice(0, cut) : url
}

function decodePathnameSafe(encoded: string): string | null {
  try {
    const decoded = decodeURIComponent(encoded)
    if (decoded.includes('\0') || decoded.includes('\\')) {
      return null
    }
    return decoded
  } catch {
    // Why: Malformed URI percent-encoding in dev server requests should yield HTTP 400 rather than crashing middleware.
    return null
  }
}

function resolveServedAssetFile(
  assets: ResolvedPdfAssetPaths,
  relAssetPath: string,
  flags: { readonly copyCmaps: boolean; readonly copyStandardFonts: boolean }
): string | null {
  if (relAssetPath === WORKER_FILENAME) {
    return assets.workerFile
  }

  if (flags.copyCmaps && relAssetPath.startsWith('cmaps/')) {
    return resolveContainedFile(assets.cmapsDir, relAssetPath.slice('cmaps/'.length))
  }

  if (flags.copyStandardFonts && relAssetPath.startsWith('standard_fonts/')) {
    return resolveContainedFile(
      assets.standardFontsDir,
      relAssetPath.slice('standard_fonts/'.length)
    )
  }

  return null
}

function resolveContainedFile(baseDir: string, subPath: string): string | null {
  if (subPath.length === 0 || subPath.startsWith('/')) {
    return null
  }
  const resolvedBase = resolve(baseDir)
  const candidate = resolve(resolvedBase, subPath)
  const rel = relative(resolvedBase, candidate)
  if (rel.length === 0 || rel.startsWith('..') || isAbsolute(rel)) {
    return null
  }
  if (!existsSync(candidate)) {
    return null
  }
  const stats = statSync(candidate)
  return stats.isFile() ? candidate : null
}

function getContentType(filePath: string): string {
  const ext = extname(filePath).toLowerCase()
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}
