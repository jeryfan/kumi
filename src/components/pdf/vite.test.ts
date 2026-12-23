// Unit tests for Node-only kumiPdfAssetsPlugin Vite helper (asset resolution, dev middleware, build output copy).
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Connect, ResolvedConfig, ViteDevServer } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getKumiPdfAssetUrls, kumiPdfAssetsPlugin, resolvePdfjsAssets } from './vite.js'

const tempDirs: string[] = []

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('kumiPdfAssetsPlugin', () => {
  it('computes normalized offline asset URLs and rejects invalid basePath values', () => {
    expect(getKumiPdfAssetUrls()).toEqual({
      workerSrc: '/assets/kumi-pdf/pdf.worker.min.mjs',
      cMapUrl: '/assets/kumi-pdf/cmaps/',
      standardFontDataUrl: '/assets/kumi-pdf/standard_fonts/'
    })

    expect(getKumiPdfAssetUrls('vendor/pdf/')).toEqual({
      workerSrc: '/vendor/pdf/pdf.worker.min.mjs',
      cMapUrl: '/vendor/pdf/cmaps/',
      standardFontDataUrl: '/vendor/pdf/standard_fonts/'
    })

    expect(() => getKumiPdfAssetUrls('')).toThrow(/non-empty/)
    expect(() => getKumiPdfAssetUrls('/assets/../escape')).toThrow(/path traversal/)
  })

  it('resolves installed pdfjs-dist assets and throws explicitly when pdfjs-dist cannot be resolved', () => {
    const resolved = resolvePdfjsAssets()
    expect(existsSync(resolved.workerFile)).toBe(true)
    expect(existsSync(resolved.cmapsDir)).toBe(true)
    expect(existsSync(resolved.standardFontsDir)).toBe(true)
    expect(resolved.workerFile.endsWith('pdf.worker.min.mjs')).toBe(true)

    const emptyDir = createTempDir('kumi-no-pdfjs-')
    expect(() => resolvePdfjsAssets(join(emptyDir, 'index.js'))).toThrow(
      /requires "pdfjs-dist" to be installed/
    )
  })

  it('serves pdf.worker.min.mjs, cmaps, and standard_fonts via dev middleware while blocking traversal', () => {
    const plugin = kumiPdfAssetsPlugin({ basePath: '/static/pdf' })
    const middlewares: Connect.NextHandleFunction[] = []

    const fakeServer = {
      middlewares: {
        use: (fn: Connect.NextHandleFunction) => {
          middlewares.push(fn)
        }
      }
    }

    const configureServer =
      typeof plugin.configureServer === 'function'
        ? plugin.configureServer
        : plugin.configureServer?.handler
    expect(typeof configureServer).toBe('function')
    // Why: Invoking Vite plugin hook directly in unit test with minimal dev server middleware stub.
    configureServer?.call({} as never, fakeServer as unknown as ViteDevServer)
    expect(middlewares).toHaveLength(1)

    const middleware = middlewares[0]
    expect(middleware).toBeDefined()

    const invoke = (url: string, method = 'GET') => {
      const headers = new Map<string, string>()
      let body: Buffer | string | undefined
      let ended = false
      const res = {
        statusCode: 200,
        setHeader: (name: string, value: string) => {
          headers.set(name.toLowerCase(), value)
        },
        end: (chunk?: Buffer | string) => {
          body = chunk
          ended = true
        }
      }
      const next = vi.fn()
      // Why: Constructing minimal IncomingMessage / ServerResponse test doubles for Connect middleware invocation.
      middleware?.(
        { url, method } as unknown as IncomingMessage,
        res as unknown as ServerResponse,
        next
      )
      return { statusCode: res.statusCode, headers, body, ended, next }
    }

    // Unrelated route passes through to next().
    const passthrough = invoke('/api/health')
    expect(passthrough.next).toHaveBeenCalledTimes(1)
    expect(passthrough.ended).toBe(false)

    // Worker script served with JS content type.
    const workerRes = invoke('/static/pdf/pdf.worker.min.mjs?v=1')
    expect(workerRes.statusCode).toBe(200)
    expect(workerRes.headers.get('content-type')).toBe('application/javascript; charset=utf-8')
    expect(Buffer.isBuffer(workerRes.body) && workerRes.body.byteLength > 1000).toBe(true)

    // Real CMap file served.
    const assets = resolvePdfjsAssets()
    const firstCmap = readdirSync(assets.cmapsDir)[0]
    expect(firstCmap).toBeDefined()
    const cmapRes = invoke(`/static/pdf/cmaps/${firstCmap}`)
    expect(cmapRes.statusCode).toBe(200)
    expect(cmapRes.headers.get('content-type')).toBe('application/octet-stream')

    // Path traversal blocked with 404.
    const traversalRes = invoke('/static/pdf/cmaps/..%2Fpackage.json')
    expect(traversalRes.statusCode).toBe(404)

    // Malformed URI encoding blocked with 400.
    const malformedRes = invoke('/static/pdf/cmaps/%E0%A4%A')
    expect(malformedRes.statusCode).toBe(400)
  })

  it('copies worker, cmaps, and standard_fonts into Vite outDir during build closeBundle', () => {
    const outDir = createTempDir('kumi-pdf-out-')
    const plugin = kumiPdfAssetsPlugin({ basePath: '/assets/kumi-pdf' })

    const configResolved =
      typeof plugin.configResolved === 'function'
        ? plugin.configResolved
        : plugin.configResolved?.handler
    const closeBundle =
      typeof plugin.closeBundle === 'function' ? plugin.closeBundle : plugin.closeBundle?.handler

    // Why: Supplying minimal ResolvedConfig fields read by kumiPdfAssetsPlugin.
    configResolved?.call(
      {} as never,
      {
        command: 'build',
        root: outDir,
        base: '/',
        build: { outDir }
      } as unknown as ResolvedConfig
    )
    closeBundle?.call({} as never)

    const targetDir = join(outDir, 'assets', 'kumi-pdf')
    expect(existsSync(join(targetDir, 'pdf.worker.min.mjs'))).toBe(true)
    expect(existsSync(join(targetDir, 'cmaps'))).toBe(true)
    expect(readdirSync(join(targetDir, 'cmaps')).length).toBeGreaterThan(0)
    expect(existsSync(join(targetDir, 'standard_fonts'))).toBe(true)
    expect(readdirSync(join(targetDir, 'standard_fonts')).length).toBeGreaterThan(0)
  })

  it('skips build copy during dev serve and honors copyCmaps=false / copyStandardFonts=false', () => {
    const outDir = createTempDir('kumi-pdf-partial-')
    const plugin = kumiPdfAssetsPlugin({
      basePath: '/pdf-assets',
      copyCmaps: false,
      copyStandardFonts: false
    })

    const configResolved =
      typeof plugin.configResolved === 'function'
        ? plugin.configResolved
        : plugin.configResolved?.handler
    const closeBundle =
      typeof plugin.closeBundle === 'function' ? plugin.closeBundle : plugin.closeBundle?.handler

    // First verify serve mode skips copying.
    // Why: Minimal ResolvedConfig double verifying dev serve no-op behavior.
    configResolved?.call(
      {} as never,
      {
        command: 'serve',
        root: outDir,
        base: '/',
        build: { outDir }
      } as unknown as ResolvedConfig
    )
    closeBundle?.call({} as never)
    expect(existsSync(join(outDir, 'pdf-assets'))).toBe(false)

    // Now verify build mode copies only the worker file when cmaps and fonts are disabled.
    // Why: Minimal ResolvedConfig double verifying build output with optional directories disabled.
    configResolved?.call(
      {} as never,
      {
        command: 'build',
        root: outDir,
        base: '/',
        build: { outDir }
      } as unknown as ResolvedConfig
    )
    closeBundle?.call({} as never)

    const targetDir = join(outDir, 'pdf-assets')
    expect(existsSync(join(targetDir, 'pdf.worker.min.mjs'))).toBe(true)
    expect(existsSync(join(targetDir, 'cmaps'))).toBe(false)
    expect(existsSync(join(targetDir, 'standard_fonts'))).toBe(false)
  })

  it('handles absolute URL vite base without prepending a slash and registers configurePreviewServer', () => {
    const plugin = kumiPdfAssetsPlugin({ basePath: '/static/pdf' })
    const configResolved =
      typeof plugin.configResolved === 'function'
        ? plugin.configResolved
        : plugin.configResolved?.handler
    // Why: Supplying minimal ResolvedConfig with an absolute CDN base URL.
    configResolved?.call(
      {} as never,
      {
        command: 'serve',
        root: process.cwd(),
        base: 'https://cdn.example.com/app/',
        build: { outDir: 'dist' }
      } as unknown as ResolvedConfig
    )

    const previewMiddlewares: Connect.NextHandleFunction[] = []
    const fakePreviewServer = {
      middlewares: {
        use: (fn: Connect.NextHandleFunction) => {
          previewMiddlewares.push(fn)
        }
      }
    }

    const configurePreviewServer =
      typeof plugin.configurePreviewServer === 'function'
        ? plugin.configurePreviewServer
        : plugin.configurePreviewServer?.handler
    expect(typeof configurePreviewServer).toBe('function')
    // Why: Invoking Vite preview server hook with minimal Connect middleware container double.
    configurePreviewServer?.call({} as never, fakePreviewServer as unknown as never)
    expect(previewMiddlewares).toHaveLength(1)

    const headers = new Map<string, string>()
    let body: Buffer | string | undefined
    const res = {
      statusCode: 200,
      setHeader: (name: string, value: string) => {
        headers.set(name.toLowerCase(), value)
      },
      end: (chunk?: Buffer | string) => {
        body = chunk
      }
    }
    const next = vi.fn()
    // Why: Minimal IncomingMessage / ServerResponse test doubles for preview middleware check.
    previewMiddlewares[0]?.(
      { url: '/app/static/pdf/pdf.worker.min.mjs', method: 'GET' } as unknown as IncomingMessage,
      res as unknown as ServerResponse,
      next
    )
    expect(next).not.toHaveBeenCalled()
    expect(res.statusCode).toBe(200)
    expect(headers.get('content-type')).toBe('application/javascript; charset=utf-8')
    expect(Buffer.isBuffer(body) && body.byteLength > 1000).toBe(true)
  })
})
