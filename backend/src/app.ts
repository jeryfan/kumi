// Hono application factory wiring auth middleware, REST + SSE routers, error handling, and SPA static serving.

import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { AuthError, resolvePrincipal, type TokenVerifier } from './auth.js'
import { loadConfig, type BackendConfig } from './config.js'
import { createCoreRoutes } from './routes/coreRoutes.js'
import { HttpError, type AppEnv, type RouteServices } from './routes/helpers.js'
import { createOpsRoutes } from './routes/opsRoutes.js'
import { createWorkRoutes } from './routes/workRoutes.js'
import { NeedsApiKeyError, type RuntimeModelOverride } from './runtime/modelResolver.js'
import { PiRuntimeEngine } from './runtime/piEngine.js'
import { WorkspaceEventBus } from './services/eventBus.js'
import { WorkspaceScheduler } from './services/scheduler.js'
import { createStore, type WorkspaceStore } from './store.js'

export interface CreateAppOptions {
  config?: BackendConfig
  store?: WorkspaceStore
  eventBus?: WorkspaceEventBus
  engine?: PiRuntimeEngine
  scheduler?: WorkspaceScheduler
  tokenVerifier?: TokenVerifier
  modelOverride?: RuntimeModelOverride | null
}

export interface KumiBackendApp {
  app: Hono<AppEnv>
  services: RouteServices
}

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
}

function contentTypeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

async function tryReadStaticFile(
  staticRoot: string,
  reqPath: string
): Promise<{ body: Buffer; contentType: string; isAsset: boolean } | null> {
  if (!existsSync(staticRoot)) {
    return null
  }
  const decoded = decodeURIComponent(reqPath)
  const relative = decoded.replace(/^\/+/, '')
  if (!relative) {
    return null
  }
  const resolvedRoot = path.resolve(staticRoot)
  const candidate = path.resolve(resolvedRoot, relative)
  if (candidate !== resolvedRoot && !candidate.startsWith(`${resolvedRoot}${path.sep}`)) {
    return null
  }
  try {
    const info = await stat(candidate)
    if (!info.isFile()) {
      return null
    }
    const body = await readFile(candidate)
    const isAsset = relative.startsWith('assets/') || relative.startsWith('kumi-pdf/')
    return { body, contentType: contentTypeForPath(candidate), isAsset }
  } catch {
    // Why: Missing static files fall through cleanly to SPA index.html or 404 response.
    return null
  }
}

export function createKumiApp(options: CreateAppOptions = {}): KumiBackendApp {
  const config = options.config ?? loadConfig()
  const store = options.store ?? createStore(config)
  const eventBus = options.eventBus ?? new WorkspaceEventBus()
  const engine =
    options.engine ??
    new PiRuntimeEngine({
      store,
      config,
      eventBus,
      modelOverride: options.modelOverride ?? null
    })
  const scheduler =
    options.scheduler ??
    new WorkspaceScheduler({
      store,
      engine,
      eventBus
    })

  const services: RouteServices = {
    config,
    store,
    eventBus,
    engine,
    scheduler
  }

  const app = new Hono<AppEnv>()

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'X-Kumi-Session-Id']
    })
  )

  // Public health endpoint
  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      service: 'kumi-os-backend',
      runtime: 'node22-hono-pi-agent-core',
      storeMode: store.mode,
      firestoreDatabaseId: config.firestoreDatabaseId,
      timestamp: new Date().toISOString()
    })
  )

  // Auth middleware for all other /api/* endpoints
  app.use('/api/*', async (c, next) => {
    if (c.req.method === 'OPTIONS' || c.req.path === '/api/health') {
      await next()
      return
    }
    const principal = await resolvePrincipal(c, config, options.tokenVerifier)
    c.set('principal', principal)
    await next()
  })

  app.route('/', createCoreRoutes(services))
  app.route('/', createWorkRoutes(services))
  app.route('/', createOpsRoutes(services, options.modelOverride ?? null))

  // Strict JSON 404 for unknown /api/* routes (never fall through to SPA index.html).
  app.all('/api/*', (c) =>
    c.json(
      {
        code: 'NOT_FOUND',
        error: 'API endpoint not found.',
        path: c.req.path
      },
      404
    )
  )

  // Static SPA file serving (/assets/*, /kumi-pdf/*, root files, and index.html fallback).
  app.get('*', async (c) => {
    const reqPath = c.req.path
    const direct = await tryReadStaticFile(config.staticDir, reqPath)
    if (direct) {
      return new Response(new Uint8Array(direct.body), {
        status: 200,
        headers: {
          'Content-Type': direct.contentType,
          'Cache-Control': direct.isAsset
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=300'
        }
      })
    }

    // Do not serve SPA HTML for missing asset files with extensions like .js/.css/.png/.pdf
    const hasStaticExt = /\.[a-z0-9]{2,6}$/i.test(reqPath)
    if (!hasStaticExt) {
      const indexFile = await tryReadStaticFile(config.staticDir, '/index.html')
      if (indexFile) {
        return new Response(new Uint8Array(indexFile.body), {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache'
          }
        })
      }
    }

    return c.json({ code: 'NOT_FOUND', error: 'Resource not found.' }, 404)
  })

  app.onError((err, c) => {
    if (err instanceof AuthError) {
      return c.json({ code: 'UNAUTHORIZED', error: err.message, message: err.message }, err.status)
    }
    if (err instanceof NeedsApiKeyError) {
      return c.json({ code: err.code, error: err.code, message: err.message }, 400)
    }
    if (err instanceof HttpError) {
      return c.json({ code: err.code, error: err.message, message: err.message }, err.status)
    }
    const detail = err instanceof Error ? err.message : 'Internal server error.'
    return c.json(
      {
        code: 'INTERNAL_ERROR',
        error: config.isCloudRun ? 'Internal server error.' : detail,
        message: config.isCloudRun ? 'Internal server error.' : detail
      },
      500
    )
  })

  return { app, services }
}
