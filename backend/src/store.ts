// WorkspaceStore abstraction with Firestore Enterprise (kumi-studio-db) and InMemoryStore backends.

import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { ensureFirebaseApp } from './auth.js'
import type { BackendConfig } from './config.js'
import type { OsCollectionName, ScheduleJob } from './types.js'

export interface OwnedScheduleEntry {
  ownerId: string
  schedule: ScheduleJob
}

export interface WorkspaceStore {
  readonly mode: 'firestore' | 'memory'
  list<T extends { id: string }>(
    collection: OsCollectionName,
    ownerId: string,
    opts?: { limit?: number }
  ): Promise<T[]>
  get<T extends { id: string }>(
    collection: OsCollectionName,
    ownerId: string,
    id: string
  ): Promise<T | null>
  put<T extends { id: string }>(collection: OsCollectionName, ownerId: string, doc: T): Promise<T>
  delete(collection: OsCollectionName, ownerId: string, id: string): Promise<void>
  listEnabledSchedules(): Promise<OwnedScheduleEntry[]>
}

function scopedDocId(ownerId: string, id: string): string {
  const sanitized = id.replaceAll('/', '_')
  const prefix = `${ownerId}__`
  return sanitized.startsWith(prefix) ? sanitized : `${prefix}${sanitized}`
}

function unscopeDocId(ownerId: string, rawId: string): string {
  const prefix = `${ownerId}__`
  return rawId.startsWith(prefix) ? rawId.slice(prefix.length) : rawId
}

function stripUndefined(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item))
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) {
        out[key] = stripUndefined(entry)
      }
    }
    return out
  }
  return value
}

function extractRecord(
  raw: Record<string, unknown>,
  ownerId: string,
  docId: string
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...raw }
  delete copy.ownerId
  copy.id = unscopeDocId(ownerId, docId)
  return copy
}

export class FirestoreWorkspaceStore implements WorkspaceStore {
  readonly mode = 'firestore' as const
  private readonly db: Firestore

  constructor(config: BackendConfig) {
    const app = ensureFirebaseApp(config.projectId)
    this.db = getFirestore(app, config.firestoreDatabaseId)
  }

  async list<T extends { id: string }>(
    collection: OsCollectionName,
    ownerId: string,
    opts?: { limit?: number }
  ): Promise<T[]> {
    let query = this.db.collection(collection).where('ownerId', '==', ownerId)
    if (opts?.limit && opts.limit > 0) {
      query = query.limit(opts.limit)
    }
    const snap = await query.get()
    const results: T[] = []
    for (const doc of snap.docs) {
      const data = doc.data()
      if (data.ownerId !== ownerId) {
        continue
      }
      const record = extractRecord(data, ownerId, doc.id)
      results.push(record as T) // Why: Firestore document data is untyped Record<string, unknown>; callers pass the matching collection type T.
    }
    return results
  }

  async get<T extends { id: string }>(
    collection: OsCollectionName,
    ownerId: string,
    id: string
  ): Promise<T | null> {
    const ref = this.db.collection(collection).doc(scopedDocId(ownerId, id))
    const snap = await ref.get()
    if (!snap.exists) {
      return null
    }
    const data = snap.data()
    if (!data || data.ownerId !== ownerId) {
      return null
    }
    const record = extractRecord(data, ownerId, snap.id)
    return record as T // Why: Firestore document data is untyped Record<string, unknown>; callers pass the matching collection type T.
  }

  async put<T extends { id: string }>(
    collection: OsCollectionName,
    ownerId: string,
    doc: T
  ): Promise<T> {
    const key = scopedDocId(ownerId, doc.id)
    const ref = this.db.collection(collection).doc(key)
    const cleaned = stripUndefined({ ...doc, ownerId }) as Record<string, unknown> // Why: stripUndefined preserves top-level object shape for Firestore set().
    delete cleaned.id
    await ref.set(cleaned)
    return structuredClone(doc)
  }

  async delete(collection: OsCollectionName, ownerId: string, id: string): Promise<void> {
    const ref = this.db.collection(collection).doc(scopedDocId(ownerId, id))
    const snap = await ref.get()
    if (!snap.exists) {
      return
    }
    const data = snap.data()
    if (data && data.ownerId !== ownerId) {
      throw new Error('Access denied: document belongs to another owner.')
    }
    await ref.delete()
  }

  async listEnabledSchedules(): Promise<OwnedScheduleEntry[]> {
    const snap = await this.db.collection('os_schedules').where('enabled', '==', true).get()
    const entries: OwnedScheduleEntry[] = []
    for (const doc of snap.docs) {
      const data = doc.data()
      if (typeof data.ownerId !== 'string' || !data.ownerId) {
        continue
      }
      const ownerId = data.ownerId
      const record = extractRecord(data, ownerId, doc.id)
      entries.push({
        ownerId,
        schedule: record as unknown as ScheduleJob // Why: Firestore snapshot data is a plain map matching ScheduleJob schema.
      })
    }
    return entries
  }
}

export class InMemoryWorkspaceStore implements WorkspaceStore {
  readonly mode = 'memory' as const
  private readonly tables = new Map<OsCollectionName, Map<string, Record<string, unknown>>>()

  private table(collection: OsCollectionName): Map<string, Record<string, unknown>> {
    let map = this.tables.get(collection)
    if (!map) {
      map = new Map()
      this.tables.set(collection, map)
    }
    return map
  }

  async list<T extends { id: string }>(
    collection: OsCollectionName,
    ownerId: string,
    opts?: { limit?: number }
  ): Promise<T[]> {
    const map = this.table(collection)
    const items: T[] = []
    for (const [key, raw] of map.entries()) {
      if (raw.ownerId !== ownerId) {
        continue
      }
      const record = extractRecord(raw, ownerId, key)
      items.push(structuredClone(record) as T) // Why: InMemoryStore stores plain records matching the caller's entity type T.
      if (opts?.limit && opts.limit > 0 && items.length >= opts.limit) {
        break
      }
    }
    return items
  }

  async get<T extends { id: string }>(
    collection: OsCollectionName,
    ownerId: string,
    id: string
  ): Promise<T | null> {
    const key = scopedDocId(ownerId, id)
    const raw = this.table(collection).get(key)
    if (!raw || raw.ownerId !== ownerId) {
      return null
    }
    const record = extractRecord(raw, ownerId, key)
    return structuredClone(record) as T // Why: InMemoryStore stores plain records matching the caller's entity type T.
  }

  async put<T extends { id: string }>(
    collection: OsCollectionName,
    ownerId: string,
    doc: T
  ): Promise<T> {
    const key = scopedDocId(ownerId, doc.id)
    const stored = stripUndefined({ ...doc, ownerId }) as Record<string, unknown> // Why: stripUndefined preserves top-level object shape for storage.
    delete stored.id
    this.table(collection).set(key, structuredClone(stored))
    return structuredClone(doc)
  }

  async delete(collection: OsCollectionName, ownerId: string, id: string): Promise<void> {
    const key = scopedDocId(ownerId, id)
    const map = this.table(collection)
    const raw = map.get(key)
    if (!raw) {
      return
    }
    if (raw.ownerId !== ownerId) {
      throw new Error('Access denied: document belongs to another owner.')
    }
    map.delete(key)
  }

  async listEnabledSchedules(): Promise<OwnedScheduleEntry[]> {
    const map = this.table('os_schedules')
    const entries: OwnedScheduleEntry[] = []
    for (const [key, raw] of map.entries()) {
      if (raw.enabled !== true || typeof raw.ownerId !== 'string') {
        continue
      }
      const ownerId = raw.ownerId
      const record = extractRecord(raw, ownerId, key)
      entries.push({
        ownerId,
        schedule: structuredClone(record) as unknown as ScheduleJob // Why: Stored schedule record matches ScheduleJob fields.
      })
    }
    return entries
  }
}

export function createStore(config: BackendConfig): WorkspaceStore {
  if (config.storeMode === 'memory') {
    return new InMemoryWorkspaceStore()
  }
  return new FirestoreWorkspaceStore(config)
}
