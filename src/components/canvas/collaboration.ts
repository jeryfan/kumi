// Transport-agnostic real-time collaboration & presence sync for @jeryfan/kumi/canvas (BroadcastChannel built-in + custom WebSocket/CRDT transport adapter).
import type {
  CanvasCollaborator,
  CanvasController,
  CanvasEdge,
  CanvasNode,
  CanvasPoint,
  CanvasRegistryHandle,
  CanvasSerializedNode
} from './types.js'

export interface CanvasSyncGraphPayload {
  readonly rev: number
  readonly nodes: readonly CanvasSerializedNode[]
  readonly edges: readonly CanvasEdge[]
}

export interface CanvasSyncPresencePayload {
  readonly id: string
  readonly name: string
  readonly color: string
  readonly avatarUrl?: string
  readonly cursor?: CanvasPoint | null
  readonly selectedNodeIds?: readonly string[]
  readonly editingNodeId?: string | null
  readonly timestamp: number
}

export type CanvasSyncMessage =
  | {
      readonly kind: 'hello'
      readonly senderId: string
      readonly presence: CanvasSyncPresencePayload
    }
  | {
      readonly kind: 'presence'
      readonly senderId: string
      readonly presence: CanvasSyncPresencePayload
    }
  | {
      readonly kind: 'graph'
      readonly senderId: string
      readonly targetId?: string
      readonly graph: CanvasSyncGraphPayload
      readonly meta?: unknown
    }
  | {
      readonly kind: 'meta'
      readonly senderId: string
      readonly rev: number
      readonly meta: unknown
    }
  | {
      readonly kind: 'leave'
      readonly senderId: string
    }

export interface CanvasSyncTransport {
  readonly send: (message: CanvasSyncMessage) => void
  readonly subscribe: (listener: (message: CanvasSyncMessage) => void) => () => void
  readonly close: () => void
}

export interface CanvasCollaborationSnapshot {
  readonly selfId: string
  readonly connected: boolean
  readonly revision: number
  readonly collaborators: readonly CanvasCollaborator[]
  readonly lastSyncedAt: number | null
}

export interface CanvasCollaborationOptions {
  /** Channel room identifier used when auto-creating a browser BroadcastChannel transport. */
  readonly channelName?: string
  /** Optional custom transport (e.g. WebSocket, PartyKit, Supabase Realtime, Yjs awareness). */
  readonly transport?: CanvasSyncTransport
  /** Optional node registry used to rehydrate React node icons & capabilities on incoming remote nodes. */
  readonly registry?: CanvasRegistryHandle
  /** Identity of the local collaborator. */
  readonly user: {
    readonly id?: string
    readonly name: string
    readonly color?: string
    readonly avatarUrl?: string
  }
  /** Optional callback to supply host-level metadata (e.g. env vars, workflow title) on full state sync. */
  readonly getMeta?: () => unknown
  /** Optional callback invoked when a remote peer broadcasts updated host metadata. */
  readonly onRemoteMeta?: (meta: unknown, senderId: string) => void
  /** Heartbeat interval in milliseconds (default 3500). */
  readonly heartbeatMs?: number
  /** Stale peer expiry timeout in milliseconds (default 12000). */
  readonly stalePeerMs?: number
}

export interface CanvasCollaborationHandle {
  readonly getSnapshot: () => CanvasCollaborationSnapshot
  readonly subscribe: (listener: () => void) => () => void
  readonly setCursor: (point: CanvasPoint | null) => void
  readonly setEditingNode: (nodeId: string | null) => void
  readonly broadcastMeta: (meta: unknown) => void
  readonly destroy: () => void
}

const DEFAULT_COLLABORATOR_COLORS = [
  '#B54708',
  '#0E7490',
  '#047857',
  '#BE185D',
  '#1D4ED8',
  '#6D28D9',
  '#B91C1C',
  '#0F766E'
] as const

export function pickCollaboratorColor(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  }
  return DEFAULT_COLLABORATOR_COLORS[hash % DEFAULT_COLLABORATOR_COLORS.length] ?? '#1D4ED8'
}

/**
 * Built-in zero-backend BroadcastChannel transport for instant same-origin multi-tab collaboration.
 * Gracefully degrades to a no-op transport in SSR or environments without BroadcastChannel.
 */
export function createBroadcastChannelTransport(channelName: string): CanvasSyncTransport {
  if (typeof BroadcastChannel === 'undefined') {
    return {
      send: () => undefined,
      subscribe: () => () => undefined,
      close: () => undefined
    }
  }

  const channel = new BroadcastChannel(channelName)
  const postToChannel = channel.postMessage.bind(channel)
  const listeners = new Set<(message: CanvasSyncMessage) => void>()

  const onMessage = (event: MessageEvent<unknown>): void => {
    const payload = event.data
    if (!isCanvasSyncMessage(payload)) return
    for (const listener of listeners) {
      listener(payload)
    }
  }
  channel.addEventListener('message', onMessage)

  return {
    send(message) {
      try {
        postToChannel(message)
      } catch {
        // Why: Channel may be closed during teardown or payload may contain non-cloneable host data.
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close() {
      channel.removeEventListener('message', onMessage)
      listeners.clear()
      try {
        channel.close()
      } catch {
        // Why: Closing an already-closed BroadcastChannel is safe to ignore.
      }
    }
  }
}

export function createCanvasCollaboration(
  controller: CanvasController,
  options: CanvasCollaborationOptions
): CanvasCollaborationHandle {
  const selfId = options.user.id ?? generateClientId()
  const selfColor = options.user.color ?? pickCollaboratorColor(selfId)
  const heartbeatMs = Math.max(1000, options.heartbeatMs ?? 3500)
  const stalePeerMs = Math.max(heartbeatMs * 2, options.stalePeerMs ?? 12000)

  const ownsTransport = !options.transport
  const transport =
    options.transport ?? createBroadcastChannelTransport(options.channelName ?? 'kumi-canvas-sync')

  let destroyed = false
  let revision = 0
  let lastAcceptedSenderId = selfId
  let hasLocalMutation = false
  let lastSyncedAt: number | null = null
  let isApplyingRemote = false
  let lastCursor: CanvasPoint | null = null
  let editingNodeId: string | null = null
  let lastBroadcastedGraphSig = serializeGraphSignature(controller)
  let prevNodesRef = controller.getSnapshot().nodes
  let prevEdgesRef = controller.getSnapshot().edges
  let graphBroadcastTimer: ReturnType<typeof setTimeout> | null = null

  const peers = new Map<string, CanvasCollaborator>()
  const listeners = new Set<() => void>()

  let snapshot: CanvasCollaborationSnapshot = buildSnapshot()

  function buildSnapshot(): CanvasCollaborationSnapshot {
    const selfSnap = controller.getSnapshot()
    const selfPeer: CanvasCollaborator = {
      id: selfId,
      name: options.user.name,
      color: selfColor,
      avatarUrl: options.user.avatarUrl,
      cursor: lastCursor,
      selectedNodeIds: selfSnap.selectedNodeIds,
      editingNodeId,
      isSelf: true,
      lastSeenAt: Date.now()
    }
    const ordered: CanvasCollaborator[] = [selfPeer]
    for (const peer of peers.values()) {
      ordered.push(peer)
    }
    return {
      selfId,
      connected: !destroyed,
      revision,
      collaborators: ordered,
      lastSyncedAt
    }
  }

  function emit(): void {
    snapshot = buildSnapshot()
    for (const listener of listeners) {
      listener()
    }
  }

  function buildSelfPresence(): CanvasSyncPresencePayload {
    return {
      id: selfId,
      name: options.user.name,
      color: selfColor,
      avatarUrl: options.user.avatarUrl,
      cursor: lastCursor,
      selectedNodeIds: controller.getSnapshot().selectedNodeIds,
      editingNodeId,
      timestamp: Date.now()
    }
  }

  function sendPresence(): void {
    if (destroyed) return
    transport.send({
      kind: 'presence',
      senderId: selfId,
      presence: buildSelfPresence()
    })
  }

  function sendGraph(includeMeta = false, targetId?: string): void {
    if (destroyed) return
    const serialized = controller.serialize()
    const nextRev = targetId ? revision : revision + 1
    const msg: CanvasSyncMessage = {
      kind: 'graph',
      senderId: selfId,
      targetId,
      graph: {
        rev: nextRev,
        nodes: serialized.nodes,
        edges: serialized.edges
      },
      meta: includeMeta ? options.getMeta?.() : undefined
    }
    transport.send(msg)
    if (!targetId) {
      revision = nextRev
      lastAcceptedSenderId = selfId
      hasLocalMutation = true
    }
    lastSyncedAt = Date.now()
    emit()
  }

  function upsertPeer(presence: CanvasSyncPresencePayload): void {
    peers.set(presence.id, {
      id: presence.id,
      name: presence.name,
      color: presence.color,
      avatarUrl: presence.avatarUrl,
      cursor: presence.cursor ?? null,
      selectedNodeIds: presence.selectedNodeIds ?? [],
      editingNodeId: presence.editingNodeId ?? null,
      isSelf: false,
      lastSeenAt: Date.now()
    })
    emit()
  }

  function shouldAcceptRevision(
    incomingRev: number,
    senderId: string,
    isTargetedBootstrap: boolean
  ): boolean {
    if (incomingRev < revision) return false
    if (incomingRev > revision) return true
    // Same revision: accept bootstrap when unmutated & empty, or break ties deterministically by senderId.
    if (incomingRev === 0) {
      if (hasLocalMutation) return false
      const localCount = controller.getSnapshot().nodes.length
      if (localCount === 0) return true
      return isTargetedBootstrap && senderId > lastAcceptedSenderId
    }
    return senderId > lastAcceptedSenderId
  }

  function applyRemoteGraph(
    payload: CanvasSyncGraphPayload,
    senderId: string,
    isTargetedBootstrap: boolean
  ): boolean {
    if (!shouldAcceptRevision(payload.rev, senderId, isTargetedBootstrap)) {
      return false
    }

    // Cancel any queued local debounce broadcast so remote state is never echoed back as rev+1.
    if (graphBroadcastTimer !== null) {
      clearTimeout(graphBroadcastTimer)
      graphBroadcastTimer = null
    }

    revision = Math.max(revision, payload.rev)
    lastAcceptedSenderId = senderId
    lastSyncedAt = Date.now()

    const incomingSig = serializePayloadSignature(payload.nodes, payload.edges)
    if (incomingSig !== null && incomingSig === lastBroadcastedGraphSig) {
      emit()
      return true
    }

    const currentNodesById = new Map(controller.getSnapshot().nodes.map((n) => [n.id, n]))
    const rehydratedNodes: CanvasNode[] = payload.nodes.map((item) => {
      const existing = currentNodesById.get(item.id)
      const sameTypeExisting = existing && existing.type === item.type ? existing : undefined
      const def = options.registry?.get(item.type)
      const variant = item.variant ?? def?.variant ?? 'default'
      const isNote = variant === 'note'
      return {
        id: item.id,
        type: item.type,
        variant,
        noteColor: item.noteColor ?? def?.noteColor ?? (isNote ? 'amber' : undefined),
        title: item.title,
        subtitle: item.subtitle ?? def?.category,
        description: item.description,
        position: { x: item.position.x, y: item.position.y },
        width: item.width ?? def?.defaultWidth,
        height: item.height ?? def?.defaultHeight,
        resizable: sameTypeExisting?.resizable ?? def?.resizable ?? (isNote ? true : undefined),
        collapsible: sameTypeExisting?.collapsible ?? def?.collapsible ?? !isNote,
        collapsed: item.collapsed ?? false,
        locked: item.locked ?? false,
        tone: item.tone ?? def?.tone ?? 'neutral',
        accentColor: item.accentColor ?? def?.accentColor,
        icon: def?.icon ?? sameTypeExisting?.icon,
        status: item.status ?? sameTypeExisting?.status ?? 'idle',
        statusText: item.statusText ?? sameTypeExisting?.statusText,
        durationMs: item.durationMs ?? sameTypeExisting?.durationMs,
        inputs: isNote ? [] : (item.inputs ?? def?.inputs)?.map((p) => ({ ...p })),
        outputs: isNote ? [] : (item.outputs ?? def?.outputs)?.map((p) => ({ ...p })),
        outputsSchema: (item.outputsSchema ?? def?.outputsSchema)?.map((s) => ({
          ...s
        })),
        data: item.data
      }
    })

    isApplyingRemote = true
    try {
      controller.replaceGraph(rehydratedNodes, payload.edges, {
        recordHistory: false
      })
      const updatedSnap = controller.getSnapshot()
      prevNodesRef = updatedSnap.nodes
      prevEdgesRef = updatedSnap.edges
      lastBroadcastedGraphSig = serializeGraphSignature(controller)
    } finally {
      isApplyingRemote = false
    }
    emit()
    return true
  }

  const unsubTransport = transport.subscribe((message) => {
    if (destroyed || message.senderId === selfId) return
    if (message.kind === 'hello') {
      upsertPeer(message.presence)
      sendPresence()
      // Only send a targeted bootstrap graph to the joining peer when we hold state to share.
      const hasState = revision > 0 || controller.getSnapshot().nodes.length > 0
      if (hasState) {
        sendGraph(true, message.senderId)
      }
      return
    }
    if (message.kind === 'presence') {
      upsertPeer(message.presence)
      return
    }
    if (message.kind === 'graph') {
      if (message.targetId && message.targetId !== selfId && message.graph.rev <= revision) {
        return
      }
      const accepted = applyRemoteGraph(
        message.graph,
        message.senderId,
        message.targetId === selfId
      )
      if (accepted && message.meta !== undefined) {
        options.onRemoteMeta?.(message.meta, message.senderId)
      }
      return
    }
    if (message.kind === 'meta') {
      if (!shouldAcceptRevision(message.rev, message.senderId, false)) {
        return
      }
      revision = Math.max(revision, message.rev)
      lastAcceptedSenderId = message.senderId
      lastSyncedAt = Date.now()
      options.onRemoteMeta?.(message.meta, message.senderId)
      emit()
      return
    }
    if (message.kind === 'leave') {
      if (peers.delete(message.senderId)) {
        emit()
      }
    }
  })

  // Watch local controller graph & selection changes; short-circuit pan/zoom via reference equality.
  let prevSelectedSig = controller.getSnapshot().selectedNodeIds.join(',')

  const unsubController = controller.subscribe(() => {
    if (destroyed || isApplyingRemote) return
    const liveSnap = controller.getSnapshot()
    const nextSelectedSig = liveSnap.selectedNodeIds.join(',')
    if (nextSelectedSig !== prevSelectedSig) {
      prevSelectedSig = nextSelectedSig
      sendPresence()
      emit()
    }
    if (liveSnap.nodes === prevNodesRef && liveSnap.edges === prevEdgesRef) {
      return
    }
    prevNodesRef = liveSnap.nodes
    prevEdgesRef = liveSnap.edges

    const nextGraphSig = serializeGraphSignature(controller)
    if (nextGraphSig === null || nextGraphSig !== lastBroadcastedGraphSig) {
      lastBroadcastedGraphSig = nextGraphSig
      if (graphBroadcastTimer !== null) {
        clearTimeout(graphBroadcastTimer)
      }
      // Coalesce high-frequency node drags to ~32ms frames while keeping edits snappy.
      graphBroadcastTimer = setTimeout(() => {
        graphBroadcastTimer = null
        sendGraph(false)
      }, 32)
    }
  })

  // Throttle cursor broadcasts to ~40ms.
  let lastCursorSentAt = 0
  let cursorTimer: ReturnType<typeof setTimeout> | null = null

  const heartbeatInterval = setInterval(() => {
    if (destroyed) return
    const now = Date.now()
    let pruned = false
    for (const [peerId, peer] of peers) {
      if (now - (peer.lastSeenAt ?? 0) > stalePeerMs) {
        peers.delete(peerId)
        pruned = true
      }
    }
    if (pruned) emit()
    sendPresence()
  }, heartbeatMs)

  const handlePageHide = (): void => {
    if (destroyed) return
    transport.send({ kind: 'leave', senderId: selfId })
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', handlePageHide)
  }

  // Announce presence to existing tabs/peers so they sync latest graph to us.
  transport.send({
    kind: 'hello',
    senderId: selfId,
    presence: buildSelfPresence()
  })

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setCursor(point) {
      if (destroyed) return
      lastCursor = point
      const now = Date.now()
      if (point === null || now - lastCursorSentAt >= 40) {
        lastCursorSentAt = now
        if (cursorTimer !== null) {
          clearTimeout(cursorTimer)
          cursorTimer = null
        }
        sendPresence()
      } else if (cursorTimer === null) {
        cursorTimer = setTimeout(() => {
          cursorTimer = null
          lastCursorSentAt = Date.now()
          sendPresence()
        }, 40)
      }
    },
    setEditingNode(nodeId) {
      if (destroyed || editingNodeId === nodeId) return
      editingNodeId = nodeId
      sendPresence()
      emit()
    },
    broadcastMeta(meta) {
      if (destroyed) return
      revision += 1
      lastAcceptedSenderId = selfId
      hasLocalMutation = true
      lastSyncedAt = Date.now()
      transport.send({
        kind: 'meta',
        senderId: selfId,
        rev: revision,
        meta
      })
      emit()
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      if (graphBroadcastTimer !== null) {
        clearTimeout(graphBroadcastTimer)
        graphBroadcastTimer = null
      }
      if (cursorTimer !== null) {
        clearTimeout(cursorTimer)
        cursorTimer = null
      }
      clearInterval(heartbeatInterval)
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handlePageHide)
      }
      transport.send({ kind: 'leave', senderId: selfId })
      unsubController()
      unsubTransport()
      if (ownsTransport) {
        transport.close()
      }
      peers.clear()
      emit()
      listeners.clear()
    }
  }
}

function generateClientId(): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `peer-${Date.now().toString(36)}-${rand}`
}

function isPresencePayload(value: unknown): value is CanvasSyncPresencePayload {
  if (typeof value !== 'object' || value === null) return false
  // Why: Runtime check narrows non-null object to inspect required presence fields.
  const obj = value as Record<string, unknown>
  return typeof obj.id === 'string' && typeof obj.name === 'string' && typeof obj.color === 'string'
}

function isCanvasSyncMessage(value: unknown): value is CanvasSyncMessage {
  if (typeof value !== 'object' || value === null) return false
  // Why: Runtime guard narrows incoming transport message before checking kind-specific fields.
  const msg = value as Record<string, unknown>
  if (typeof msg.senderId !== 'string') return false
  switch (msg.kind) {
    case 'hello':
    case 'presence':
      return isPresencePayload(msg.presence)
    case 'graph': {
      if (typeof msg.graph !== 'object' || msg.graph === null) return false
      // Why: Verified msg.graph is a non-null object before inspecting rev/nodes/edges.
      const g = msg.graph as Record<string, unknown>
      return (
        typeof g.rev === 'number' &&
        Number.isFinite(g.rev) &&
        Array.isArray(g.nodes) &&
        Array.isArray(g.edges)
      )
    }
    case 'meta':
      return typeof msg.rev === 'number' && Number.isFinite(msg.rev)
    case 'leave':
      return true
    default:
      return false
  }
}

function serializePayloadSignature(
  nodes: readonly CanvasSerializedNode[],
  edges: readonly CanvasEdge[]
): string | null {
  try {
    return JSON.stringify({
      n: nodes.map((n) => [
        n.id,
        n.type,
        n.title,
        n.subtitle ?? '',
        n.description ?? '',
        n.position.x,
        n.position.y,
        n.width ?? 0,
        n.height ?? 0,
        n.collapsed ? 1 : 0,
        n.locked ? 1 : 0,
        n.tone ?? '',
        n.accentColor ?? '',
        n.noteColor ?? '',
        n.inputs?.map((p) => [p.id, p.label ?? '', p.side ?? '', p.inline ? 1 : 0]) ?? [],
        n.outputs?.map((p) => [p.id, p.label ?? '', p.side ?? '', p.inline ? 1 : 0]) ?? [],
        n.outputsSchema ?? [],
        n.data
      ]),
      e: edges.map((e) => [
        e.id,
        e.source,
        e.sourcePort,
        e.target,
        e.targetPort,
        e.label ?? '',
        e.animated ? 1 : 0,
        e.status ?? ''
      ])
    })
  } catch {
    // Why: Return null instead of volatile timestamp when custom node data cannot be JSON serialized.
    return null
  }
}

function serializeGraphSignature(controller: CanvasController): string | null {
  const serialized = controller.serialize()
  return serializePayloadSignature(serialized.nodes, serialized.edges)
}
