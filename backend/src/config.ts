// Runtime configuration loader reading env vars and firebase-applet-config.json.

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export interface BackendConfig {
  port: number
  projectId: string
  firestoreDatabaseId: string
  staticDir: string
  isCloudRun: boolean
  storeMode: 'firestore' | 'memory'
  encryptionSecret: string
  schedulerEnabled: boolean
}

interface FirebaseAppletConfig {
  projectId?: string
  firestoreDatabaseId?: string
}

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const backendRoot = path.resolve(currentDir, '..')

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  const candidates = [
    path.join(backendRoot, 'firebase-applet-config.json'),
    path.join(backendRoot, '..', 'firebase-applet-config.json')
  ]
  for (const candidate of candidates) {
    if (!existsSync(candidate)) {
      continue
    }
    const raw = readFileSync(candidate, 'utf-8')
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed === 'object' && parsed !== null) {
      const record = parsed as Record<string, unknown> // Why: JSON.parse returns unknown; narrow checked object to read optional string fields safely.
      return {
        projectId: typeof record.projectId === 'string' ? record.projectId : undefined,
        firestoreDatabaseId:
          typeof record.firestoreDatabaseId === 'string' ? record.firestoreDatabaseId : undefined
      }
    }
  }
  return {}
}

function resolveStaticDir(): string {
  const envDir = process.env.STATIC_DIR
  if (envDir && envDir.trim().length > 0) {
    return path.resolve(backendRoot, envDir)
  }
  const primary = path.join(backendRoot, 'static')
  if (existsSync(primary)) {
    return primary
  }
  const fallback = path.join(backendRoot, '..', 'dist-playground')
  if (existsSync(fallback)) {
    return fallback
  }
  return primary
}

export function loadConfig(): BackendConfig {
  const applet = loadFirebaseAppletConfig()
  const isCloudRun = Boolean(process.env.K_SERVICE)
  const rawPort = Number.parseInt(process.env.PORT ?? '8080', 10)
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 8080

  const projectId = process.env.GOOGLE_CLOUD_PROJECT || applet.projectId || ''
  const firestoreDatabaseId =
    process.env.FIRESTORE_DATABASE_ID || applet.firestoreDatabaseId || 'kumi-studio-db'

  const requestedStoreMode = process.env.KUMI_STORE_MODE
  const storeMode: 'firestore' | 'memory' =
    !isCloudRun && requestedStoreMode === 'memory' ? 'memory' : 'firestore'

  const encryptionSecret =
    process.env.KUMI_ENCRYPTION_KEY ||
    `kumi-os-key-v1:${projectId || 'local'}:${firestoreDatabaseId}`

  const schedulerEnabled = process.env.KUMI_DISABLE_SCHEDULER !== '1'

  return {
    port,
    projectId,
    firestoreDatabaseId,
    staticDir: resolveStaticDir(),
    isCloudRun,
    storeMode,
    encryptionSecret,
    schedulerEnabled
  }
}
