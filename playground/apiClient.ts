// FastAPI backend client and hybrid WebSocket + BroadcastChannel collaboration transport (playground-only).
import type { CanvasSyncMessage, CanvasSyncTransport } from '@jeryfan/kumi/canvas'
import { auth } from './firebase.js'

export async function apiRequest<T>(
  path: string,
  options: {
    readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    readonly body?: unknown
    readonly requireAuth?: boolean
    readonly signal?: AbortSignal
  } = {}
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const currentUser = auth.currentUser
  if (currentUser) {
    const token = await currentUser.getIdToken()
    headers.Authorization = `Bearer ${token}`
  } else if (options.requireAuth) {
    throw new Error('Authentication required')
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(text || `Request failed (${res.status})`)
  }
  // Why: Callers specify the FastAPI response payload type matching the endpoint contract.
  return (await res.json()) as T
}

export async function streamSsePost(
  path: string,
  body: unknown,
  onEvent: (eventName: string, data: unknown) => void,
  options: {
    readonly requireAuth?: boolean
    readonly signal?: AbortSignal
  } = {}
): Promise<void> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream'
  }
  const currentUser = auth.currentUser
  if (currentUser) {
    const token = await currentUser.getIdToken()
    headers.Authorization = `Bearer ${token}`
  } else if (options.requireAuth) {
    throw new Error('Authentication required')
  }

  const res = await fetch(path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: options.signal
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(text || `Stream failed (${res.status})`)
  }
  if (!res.body) {
    throw new Error('ReadableStream body unavailable')
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const flushBlock = (block: string) => {
    const lines = block.split(/\r?\n/)
    let eventName = 'message'
    const dataLines: string[] = []
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim()
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).trimStart())
      }
    }
    if (dataLines.length === 0) return
    const raw = dataLines.join('\n')
    try {
      onEvent(eventName, JSON.parse(raw))
    } catch {
      // Why: Forward plain-text SSE payloads when a server event is not JSON-encoded.
      onEvent(eventName, raw)
    }
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() ?? ''
      for (const block of blocks) {
        if (block.trim()) flushBlock(block)
      }
    }
    const tail = (buffer + decoder.decode()).trim()
    if (tail) flushBlock(tail)
  } finally {
    reader.releaseLock()
  }
}

export interface ChatRealtimeEvent {
  readonly kind:
    | 'message'
    | 'reply'
    | 'reaction'
    | 'delete'
    | 'typing'
    | 'presence'
    | 'channel_update'
    | 'channel_delete'
  readonly [key: string]: unknown
}

export interface ChatRealtimeTransport {
  readonly send: (event: ChatRealtimeEvent) => void
  readonly subscribe: (listener: (event: ChatRealtimeEvent) => void) => () => void
  readonly close: () => void
}

export function createHybridChatTransport(roomId: string): ChatRealtimeTransport {
  const listeners = new Set<(event: ChatRealtimeEvent) => void>()
  let closed = false
  let socket: WebSocket | null = null
  let reconnectTimer: number | null = null
  const channel: BroadcastChannel | null =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`beacon-chat:${roomId}`) : null
  const postToChannel = channel ? channel.postMessage.bind(channel) : null

  const dispatch = (msg: ChatRealtimeEvent) => {
    for (const listener of listeners) {
      listener(msg)
    }
  }

  const handleChannelMessage = (event: MessageEvent) => {
    if (event.data && typeof event.data === 'object' && 'kind' in event.data) {
      // Why: BroadcastChannel carries serialized ChatRealtimeEvent objects published by sibling tabs.
      dispatch(event.data as ChatRealtimeEvent)
    }
  }

  if (channel) {
    channel.addEventListener('message', handleChannelMessage)
  }

  const connectSocket = () => {
    if (closed || typeof window === 'undefined' || typeof WebSocket === 'undefined') return
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = `${protocol}//${window.location.host}/api/ws/chat/${encodeURIComponent(roomId)}`
    try {
      const ws = new WebSocket(wsUrl)
      socket = ws
      ws.addEventListener('message', (event) => {
        try {
          const parsed: unknown = JSON.parse(String(event.data))
          if (parsed && typeof parsed === 'object' && 'kind' in parsed) {
            // Why: FastAPI chat_hub relays validated ChatRealtimeEvent JSON frames across clients.
            dispatch(parsed as ChatRealtimeEvent)
          }
        } catch {
          // Why: Ignore malformed non-JSON WebSocket frames gracefully without dropping the room.
        }
      })
      ws.addEventListener('close', () => {
        if (socket === ws) socket = null
        if (!closed) {
          reconnectTimer = window.setTimeout(connectSocket, 3500)
        }
      })
      ws.addEventListener('error', () => {
        ws.close()
      })
    } catch {
      // Why: Static hosts without a WebSocket backend continue syncing sibling tabs via BroadcastChannel.
    }
  }

  connectSocket()

  return {
    send(event) {
      if (closed) return
      if (postToChannel) {
        try {
          postToChannel(event)
        } catch {
          // Why: Ignore closed-channel races during unmount.
        }
      }
      if (socket && socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify(event))
        } catch {
          // Why: Ignore transient socket send failures while reconnecting.
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close() {
      closed = true
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      if (socket) {
        socket.close()
        socket = null
      }
      if (channel) {
        channel.removeEventListener('message', handleChannelMessage)
        channel.close()
      }
      listeners.clear()
    }
  }
}

export function createHybridCollabTransport(roomId: string): CanvasSyncTransport {
  const listeners = new Set<(message: CanvasSyncMessage) => void>()
  let closed = false
  let socket: WebSocket | null = null
  let reconnectTimer: number | null = null
  const channel: BroadcastChannel | null =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`kumi-wf:${roomId}`) : null
  const postToChannel = channel ? channel.postMessage.bind(channel) : null

  const dispatch = (msg: CanvasSyncMessage) => {
    for (const listener of listeners) {
      listener(msg)
    }
  }

  const handleChannelMessage = (event: MessageEvent) => {
    if (event.data && typeof event.data === 'object' && 'kind' in event.data) {
      // Why: BroadcastChannel carries serialized CanvasSyncMessage objects published by sibling tabs.
      dispatch(event.data as CanvasSyncMessage)
    }
  }

  if (channel) {
    channel.addEventListener('message', handleChannelMessage)
  }

  const connectSocket = () => {
    if (closed || typeof window === 'undefined' || typeof WebSocket === 'undefined') return
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = `${protocol}//${window.location.host}/api/ws/workflows/${encodeURIComponent(roomId)}`
    try {
      const ws = new WebSocket(wsUrl)
      socket = ws
      ws.addEventListener('message', (event) => {
        try {
          const parsed: unknown = JSON.parse(String(event.data))
          if (parsed && typeof parsed === 'object' && 'kind' in parsed) {
            // Why: FastAPI collab_hub relays validated CanvasSyncMessage JSON frames across devices.
            dispatch(parsed as CanvasSyncMessage)
          }
        } catch {
          // Why: Ignore malformed non-JSON WebSocket frames gracefully without dropping the session.
        }
      })
      ws.addEventListener('close', () => {
        if (socket === ws) socket = null
        if (!closed) {
          reconnectTimer = window.setTimeout(connectSocket, 3500)
        }
      })
      ws.addEventListener('error', () => {
        ws.close()
      })
    } catch {
      // Why: Static preview hosts without WebSocket backend still operate via BroadcastChannel.
    }
  }

  connectSocket()

  return {
    send(message) {
      if (closed) return
      if (postToChannel) {
        try {
          postToChannel(message)
        } catch {
          // Why: Ignore closed-channel races during unmount.
        }
      }
      if (socket && socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify(message))
        } catch {
          // Why: Ignore transient socket send failures while reconnecting.
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close() {
      closed = true
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      if (socket) {
        socket.close()
        socket = null
      }
      if (channel) {
        channel.removeEventListener('message', handleChannelMessage)
        channel.close()
      }
      listeners.clear()
    }
  }
}
