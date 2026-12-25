// Per-owner in-process SSE event bus for real-time workspace synchronization.

import type { WorkspaceEvent } from '../types.js'

export type WorkspaceEventListener = (event: WorkspaceEvent) => void

export class WorkspaceEventBus {
  private readonly channels = new Map<string, Set<WorkspaceEventListener>>()

  subscribe(ownerId: string, listener: WorkspaceEventListener): () => void {
    let listeners = this.channels.get(ownerId)
    if (!listeners) {
      listeners = new Set()
      this.channels.set(ownerId, listeners)
    }
    listeners.add(listener)

    return () => {
      const current = this.channels.get(ownerId)
      if (!current) {
        return
      }
      current.delete(listener)
      if (current.size === 0) {
        this.channels.delete(ownerId)
      }
    }
  }

  emit(ownerId: string, type: string, payload: Record<string, unknown>): void {
    const listeners = this.channels.get(ownerId)
    if (!listeners || listeners.size === 0) {
      return
    }
    const event: WorkspaceEvent = {
      type,
      timestamp: new Date().toISOString(),
      payload
    }
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {
        // Why: Isolate individual SSE subscriber failures so one disconnected stream never breaks other listeners.
      }
    }
  }

  subscriberCount(ownerId: string): number {
    return this.channels.get(ownerId)?.size ?? 0
  }
}
