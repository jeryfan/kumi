// Firebase ID token verification with validated guest session fallback for Cloud Run workspaces.

import { getApps, initializeApp, type App } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import type { Context } from 'hono'
import type { BackendConfig } from './config.js'
import type { AuthPrincipal } from './types.js'

const SESSION_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/

export class AuthError extends Error {
  readonly status: 401 | 403

  constructor(message: string, status: 401 | 403 = 401) {
    super(message)
    this.name = 'AuthError'
    this.status = status
  }
}

export function ensureFirebaseApp(projectId: string): App {
  const existing = getApps()
  if (existing.length > 0 && existing[0]) {
    return existing[0]
  }
  return projectId ? initializeApp({ projectId }) : initializeApp()
}

export interface TokenVerifier {
  verifyIdToken(token: string): Promise<{
    uid: string
    email?: string
    name?: string
  }>
}

export function createFirebaseTokenVerifier(projectId: string): TokenVerifier {
  return {
    async verifyIdToken(token: string) {
      const app = ensureFirebaseApp(projectId)
      const decoded = await getAuth(app).verifyIdToken(token)
      return {
        uid: decoded.uid,
        email: typeof decoded.email === 'string' ? decoded.email : undefined,
        name: typeof decoded.name === 'string' ? decoded.name : undefined
      }
    }
  }
}

function extractBearerToken(
  headerValue: string | undefined,
  queryToken: string | undefined
): string | null {
  if (headerValue) {
    const trimmed = headerValue.trim()
    if (trimmed.toLowerCase().startsWith('bearer ')) {
      const token = trimmed.slice(7).trim()
      if (token.length > 0) {
        return token
      }
    }
  }
  if (queryToken && queryToken.trim().length > 0) {
    return queryToken.trim()
  }
  return null
}

export async function resolvePrincipal(
  c: Context,
  config: BackendConfig,
  verifier?: TokenVerifier
): Promise<AuthPrincipal> {
  const authHeader = c.req.header('authorization')
  const queryToken = c.req.query('token')
  const bearer = extractBearerToken(authHeader, queryToken)

  if (bearer) {
    const activeVerifier = verifier ?? createFirebaseTokenVerifier(config.projectId)
    try {
      const decoded = await activeVerifier.verifyIdToken(bearer)
      return {
        ownerId: decoded.uid,
        mode: 'firebase',
        email: decoded.email,
        displayName: decoded.name
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Invalid Firebase ID token'
      throw new AuthError(`Authentication failed: ${detail}`, 401)
    }
  }

  const rawSession = c.req.header('x-kumi-session-id') ?? c.req.query('sessionId')
  if (rawSession) {
    const trimmed = rawSession.trim()
    if (!SESSION_ID_PATTERN.test(trimmed)) {
      throw new AuthError(
        'Invalid X-Kumi-Session-Id format (expected 8-64 alphanumeric, dash, or underscore characters).',
        401
      )
    }
    return {
      ownerId: `guest_${trimmed}`,
      mode: 'guest'
    }
  }

  throw new AuthError(
    'Missing credentials: supply Authorization: Bearer <firebaseIdToken> or X-Kumi-Session-Id header.',
    401
  )
}
