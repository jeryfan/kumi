// Shared route context types, Zod body validation, Drive summary projections, and HTTP error mapping.

import type { Context } from 'hono'
import type { z, ZodTypeAny } from 'zod'
import type { BackendConfig } from '../config.js'
import { NeedsApiKeyError } from '../runtime/modelResolver.js'
import type { PiRuntimeEngine } from '../runtime/piEngine.js'
import type { WorkspaceEventBus } from '../services/eventBus.js'
import type { WorkspaceScheduler } from '../services/scheduler.js'
import type { WorkspaceStore } from '../store.js'
import type { AuthPrincipal, DriveFile, DriveFileSummary } from '../types.js'

export interface RouteServices {
  config: BackendConfig
  store: WorkspaceStore
  eventBus: WorkspaceEventBus
  engine: PiRuntimeEngine
  scheduler: WorkspaceScheduler
}

export interface AppVariables {
  principal: AuthPrincipal
}

export type AppEnv = {
  Variables: AppVariables
}

export class HttpError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 500
  readonly code: string

  constructor(
    status: 400 | 401 | 403 | 404 | 409 | 422 | 500,
    message: string,
    code = 'BAD_REQUEST'
  ) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

export async function parseJsonBody<TSchema extends ZodTypeAny>(
  c: Context,
  schema: TSchema
): Promise<z.output<TSchema>> {
  let raw: unknown
  try {
    raw = await c.req.json()
  } catch {
    // Why: Translate malformed JSON request bodies into a clean 400 HttpError instead of a 500 syntax error.
    throw new HttpError(400, 'Invalid JSON request body.', 'INVALID_JSON')
  }
  const result = schema.safeParse(raw)
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
      .join('; ')
    throw new HttpError(400, `Validation failed: ${details}`, 'VALIDATION_ERROR')
  }
  return result.data
}

export function toDriveFileSummary(file: DriveFile): DriveFileSummary {
  const preview = (file.content ?? '')
    .replace(/^#+\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
  return {
    id: file.id,
    docNumber: file.docNumber,
    name: file.name,
    folderPath: file.folderPath,
    mimeType: file.mimeType,
    extension: file.extension,
    sizeBytes: file.sizeBytes,
    projectId: file.projectId,
    createdBy: file.createdBy,
    sourceTopicId: file.sourceTopicId,
    versionCount: file.versions.length,
    preview,
    createdAt: file.createdAt,
    updatedAt: file.updatedAt
  }
}

export function handleNeedsApiKeyError(c: Context, err: unknown): Response | null {
  if (err instanceof NeedsApiKeyError) {
    return c.json(
      {
        code: err.code,
        error: err.code,
        message: err.message
      },
      400
    )
  }
  return null
}
