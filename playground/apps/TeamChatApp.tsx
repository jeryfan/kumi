// Route #/im: Team Chat — real-time Beacon team messaging powered by @jeryfan/kumi/chat-thread, hybrid WebSocket + BroadcastChannel sync, threaded replies, and channel notes (playground-only).
import {
  ChatComposer,
  ChatThread,
  type ChatMentionCandidate,
  type ChatMessageAttachment,
  type ChatMessageAuthor,
  type ChatMessageItem,
  type ChatMessageReaction,
  type ChatTypingUser
} from '@jeryfan/kumi/chat-thread'
import { Content } from '@jeryfan/kumi/content'
import type { ViewerResource } from '@jeryfan/kumi/viewer'
import {
  SidebarWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  type WorkbenchRailItem
} from '@jeryfan/kumi/workbench'
import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  FolderOpen,
  Hash,
  Info,
  MessageSquare,
  PanelLeft,
  Paperclip,
  Pin,
  PinOff,
  Plus,
  Search,
  Users,
  X
} from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type ReactNode
} from 'react'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import {
  apiRequest,
  createHybridChatTransport,
  type ChatRealtimeEvent,
  type ChatRealtimeTransport
} from '../apiClient.js'
import { subscribeOwnedCollection } from '../firebase.js'
import { useStudioSettings } from '../studioSettings.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import { usePlaygroundWorkspace } from '../workspaceContext.js'
import { renderWorkspaceFileIcon, type WorkspaceFile } from '../workspaceFiles.js'

type ChatRailSection = 'messages' | 'files'
type SharedFileFilter = 'all' | 'channels' | 'docs' | 'code' | 'data'

interface StoredPinnedNote {
  readonly title: string
  readonly lines: readonly string[]
}

interface StoredChannel {
  readonly id: string
  readonly ownerId?: string
  readonly name: string
  readonly kind: 'channel' | 'dm'
  readonly description: string
  readonly topic: string
  readonly members: readonly string[]
  readonly pinnedNote?: StoredPinnedNote
  readonly createdAt?: string
  readonly updatedAt?: string
}

interface StoredReply {
  readonly id: string
  readonly authorId?: string
  readonly authorName: string
  readonly authorInitials?: string
  readonly body: string
  readonly createdAt: string
}

interface StoredReaction {
  readonly emoji: string
  readonly count: number
  readonly users?: readonly string[]
}

interface StoredAttachment {
  readonly id: string
  readonly name: string
  readonly kind?: string
  readonly mimeType?: string
  readonly previewText?: string
  readonly targetApp?: string
  readonly targetId?: string
}

interface StoredMessage {
  readonly id: string
  readonly ownerId?: string
  readonly channelId: string
  readonly authorId?: string
  readonly authorName: string
  readonly authorInitials?: string
  readonly body: string
  readonly attachmentId?: string
  readonly attachment?: StoredAttachment
  readonly attachments?: readonly StoredAttachment[]
  readonly pinned?: boolean
  readonly editedAt?: string
  readonly replies?: readonly StoredReply[]
  readonly reactions?: readonly StoredReaction[]
  readonly createdAt: string
}

interface PresenceMember {
  readonly id: string
  readonly clientId?: string
  readonly name: string
  readonly initials: string
  readonly status?: 'online' | 'away'
}

interface TypingEntry {
  readonly user: ChatTypingUser
  readonly expiresAt: number
}

interface BootstrapResponse {
  readonly bootstrapped: boolean
  readonly channels: readonly StoredChannel[]
  readonly messages: readonly StoredMessage[]
}

type RightDrawerState =
  | { readonly kind: 'closed' }
  | { readonly kind: 'info' }
  | { readonly kind: 'thread'; readonly messageId: string }

interface CreateDialogState {
  readonly kind: 'channel' | 'dm'
  readonly name: string
  readonly description: string
  readonly topic: string
}

const BEACON_TEAM_MEMBERS: ReadonlyArray<{
  readonly id: string
  readonly name: string
  readonly initials: string
  readonly role: string
  readonly color: string
}> = [
  {
    id: 'member-maya',
    name: 'Maya Lin',
    initials: 'ML',
    role: 'Design',
    color: '#7c3aed'
  },
  {
    id: 'member-kenji',
    name: 'Kenji Sato',
    initials: 'KS',
    role: 'Backend',
    color: '#0284c7'
  },
  {
    id: 'member-priya',
    name: 'Priya Nair',
    initials: 'PN',
    role: 'Infrastructure',
    color: '#059669'
  },
  {
    id: 'member-alex',
    name: 'Alex Rivera',
    initials: 'AR',
    role: 'Operations',
    color: '#d97706'
  }
]

const MEMBER_COLOR_BY_NAME = new Map(
  BEACON_TEAM_MEMBERS.map((m) => [m.name.toLowerCase(), m.color])
)
const MEMBER_NAME_BY_ID = new Map(BEACON_TEAM_MEMBERS.map((m) => [m.id, m.name]))
const MEMBER_ROLE_BY_ID = new Map(BEACON_TEAM_MEMBERS.map((m) => [m.id, m.role]))

function createStarterChannels(nowIso: string): readonly StoredChannel[] {
  return [
    {
      id: 'general',
      name: 'general',
      kind: 'channel',
      description: 'Company-wide announcements, milestones, and weekly product demos.',
      topic: 'Cycle 18 ships Friday — add your demo links below',
      members: ['Alex Rivera', 'Maya Lin', 'Kenji Sato', 'Priya Nair'],
      pinnedNote: {
        title: 'Weekly Demo Checklist',
        lines: [
          'Record 2-minute walkthrough for Stripe DLQ replay',
          'Share Q4 enterprise usage growth snapshot',
          'Confirm holiday on-call rotation handoff'
        ]
      },
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'engineering',
      name: 'engineering',
      kind: 'channel',
      description: 'Architecture decisions, PR reviews, and backend metering discussions.',
      topic: 'Rollup timezone fix (ENG-205) & streaming CSV export review',
      members: ['Kenji Sato', 'Priya Nair', 'Alex Rivera'],
      pinnedNote: {
        title: 'Active Engineering Priorities',
        lines: [
          'ENG-201: Stripe webhook idempotency & retry DLQ',
          'ENG-202: Streaming CSV export memory benchmark',
          'ENG-205: UTC day-boundary rollup patch'
        ]
      },
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'product',
      name: 'product',
      kind: 'channel',
      description: 'Cycle 18 launch checklist, pricing feedback, and customer insights.',
      topic: 'Hybrid seat + metered billing pricing feedback',
      members: ['Maya Lin', 'Alex Rivera', 'Priya Nair'],
      pinnedNote: {
        title: 'Cycle 18 Launch Readiness',
        lines: [
          'Review Usage Pricing Calculator copy with Sales',
          'Sign off on alert threshold email templates'
        ]
      },
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'incidents',
      name: 'incidents',
      kind: 'channel',
      description: 'Production alerting, triage threads, and postmortem action items.',
      topic: 'All systems operational · P99 ingest latency 38ms',
      members: ['Kenji Sato', 'Priya Nair', 'Alex Rivera'],
      pinnedNote: {
        title: 'Incident Response Quick Links',
        lines: [
          'SEV-1 page escalation: <= 10 min acknowledgement',
          'Always link postmortem page in Team Wiki within 48h'
        ]
      },
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'dm-maya',
      name: 'Maya Lin (Design)',
      kind: 'dm',
      description: 'Direct messages with Maya Lin',
      topic: 'Design reviews & billing widget polish',
      members: ['Maya Lin', 'You'],
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'dm-kenji',
      name: 'Kenji Sato (Backend)',
      kind: 'dm',
      description: 'Direct messages with Kenji Sato',
      topic: 'Stripe webhooks & SAML SSO',
      members: ['Kenji Sato', 'You'],
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'dm-notes',
      name: 'Saved Notes (You)',
      kind: 'dm',
      description: 'Private scratchpad for snippets, links, and reminders.',
      topic: 'Personal reminders',
      members: ['You'],
      createdAt: nowIso,
      updatedAt: nowIso
    }
  ]
}

function createStarterMessages(nowMs: number): readonly StoredMessage[] {
  const isoOffset = (minutesAgo: number) => new Date(nowMs - minutesAgo * 60_000).toISOString()
  return [
    {
      id: 'msg-gen-0',
      channelId: 'general',
      authorId: 'member-alex',
      authorName: 'Alex Rivera',
      authorInitials: 'AR',
      body: 'Weekly demo slots are open for Friday! Add your 2-minute walkthrough links in #general or pin them to channel notes before Thursday EOD.',
      pinned: false,
      replies: [],
      reactions: [{ emoji: '👀', count: 2, users: ['member-maya', 'member-kenji'] }],
      createdAt: isoOffset(26 * 60)
    },
    {
      id: 'msg-gen-1',
      channelId: 'general',
      authorId: 'member-maya',
      authorName: 'Maya Lin',
      authorInitials: 'ML',
      body: "Morning team! Cycle 18 metering & billing docs are updated in Team Wiki. Drop any customer questions before Friday's demo.",
      pinned: true,
      replies: [
        {
          id: 'rep-gen-1',
          authorId: 'member-kenji',
          authorName: 'Kenji Sato',
          authorInitials: 'KS',
          body: 'Added the webhook idempotency sequence diagram to the Architecture page too — @Maya feel free to tweak the caption.',
          createdAt: isoOffset(38)
        },
        {
          id: 'rep-gen-2',
          authorId: 'member-maya',
          authorName: 'Maya Lin',
          authorInitials: 'ML',
          body: 'Looks super crisp! Linked it straight from the Cycle 18 PRD.',
          createdAt: isoOffset(31)
        }
      ],
      reactions: [
        {
          emoji: '🚀',
          count: 3,
          users: ['member-kenji', 'member-priya', 'member-alex']
        }
      ],
      createdAt: isoOffset(45)
    },
    {
      id: 'msg-gen-2',
      channelId: 'general',
      authorId: 'member-priya',
      authorName: 'Priya Nair',
      authorInitials: 'PN',
      body: 'Staging load test finished green — ingest P99 held at 38ms at 4x peak traffic. Full notes posted in #engineering.',
      pinned: false,
      replies: [],
      reactions: [{ emoji: '🎉', count: 2, users: ['member-maya', 'member-alex'] }],
      createdAt: isoOffset(14)
    },
    {
      id: 'msg-eng-1',
      channelId: 'engineering',
      authorId: 'member-kenji',
      authorName: 'Kenji Sato',
      authorInitials: 'KS',
      body: 'Heads up on ENG-201: Stripe retry bursts are now deduplicated by event ID before hitting the invoice ledger. Ready for final review.',
      pinned: false,
      replies: [
        {
          id: 'rep-eng-1',
          authorId: 'member-priya',
          authorName: 'Priya Nair',
          authorInitials: 'PN',
          body: "Nice! I'll verify the DLQ metric counter right after lunch.",
          createdAt: isoOffset(26)
        }
      ],
      reactions: [{ emoji: '👍', count: 2, users: ['member-priya', 'member-alex'] }],
      createdAt: isoOffset(25 * 60)
    },
    {
      id: 'msg-eng-2',
      channelId: 'engineering',
      authorId: 'member-priya',
      authorName: 'Priya Nair',
      authorInitials: 'PN',
      body: 'Benchmarked the streaming CSV exporter (ENG-202) at 250k usage rows — peak RSS stayed at 41 MB vs 1.4 GB before.',
      pinned: true,
      replies: [],
      reactions: [
        {
          emoji: '🔥',
          count: 3,
          users: ['member-kenji', 'member-maya', 'member-alex']
        }
      ],
      createdAt: isoOffset(42)
    },
    {
      id: 'msg-eng-3',
      channelId: 'engineering',
      authorId: 'member-kenji',
      authorName: 'Kenji Sato',
      authorInitials: 'KS',
      body: '@Priya awesome memory drop! Next up is ENG-205 (UTC midnight boundary rollup drift) — patch + regression suite going up shortly.',
      pinned: false,
      replies: [],
      reactions: [{ emoji: '🚀', count: 1, users: ['member-priya'] }],
      createdAt: isoOffset(16)
    },
    {
      id: 'msg-prod-1',
      channelId: 'product',
      authorId: 'member-maya',
      authorName: 'Maya Lin',
      authorInitials: 'ML',
      body: 'Enterprise prospects asked for transparent per-seat + metered overage line items on monthly invoices (tracked in ENG-208).',
      pinned: false,
      replies: [],
      reactions: [{ emoji: '👀', count: 1, users: ['member-alex'] }],
      createdAt: isoOffset(24)
    },
    {
      id: 'msg-inc-1',
      channelId: 'incidents',
      authorId: 'member-kenji',
      authorName: 'Kenji Sato',
      authorInitials: 'KS',
      body: 'No active incidents. Synthetic ingest checks across us-central1 and europe-west1 are green at 99.98% 30-day availability.',
      pinned: false,
      replies: [],
      reactions: [],
      createdAt: isoOffset(12)
    }
  ]
}

function deriveInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'YO'
  if (parts.length === 1) return (parts[0] ?? 'YO').slice(0, 2).toUpperCase()
  return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase()
}

function resolveMemberColor(nameOrLabel: string): string | undefined {
  const clean = nameOrLabel.split('(')[0]?.trim().toLowerCase() ?? ''
  if (!clean) return undefined
  return MEMBER_COLOR_BY_NAME.get(clean)
}

function getTintedAvatarStyle(color?: string): CSSProperties {
  const tone = color || 'var(--kumi-ring)'
  return {
    borderColor: `color-mix(in srgb, ${tone} 26%, transparent)`,
    backgroundColor: `color-mix(in srgb, ${tone} 16%, var(--kumi-surface-subtle))`,
    color: `color-mix(in srgb, ${tone} 62%, var(--kumi-fg))`
  }
}

function sortChannels(list: readonly StoredChannel[]): readonly StoredChannel[] {
  return list.toSorted((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'channel' ? -1 : 1
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  })
}

function sortMessages(list: readonly StoredMessage[]): readonly StoredMessage[] {
  return list.toSorted((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
}

function formatChatTimestamp(value: string | Date): string {
  const dt = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(dt.getTime())) return ''
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
}

function formatChatDateGroup(value: string | Date): string | undefined {
  const dt = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(dt.getTime())) return undefined
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfTarget = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime()
  const dayDiff = Math.round((startOfToday - startOfTarget) / 86_400_000)
  if (dayDiff === 0) return 'Today'
  if (dayDiff === 1) return 'Yesterday'
  return dt.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

const CHAT_INLINE_TOKEN_RE = /(^|[\s([{"'])(@[\w.-]+|#[\w.-]+)/g

function renderInlineChatTokens(body: string): ReactNode {
  const nodes: ReactNode[] = []
  let lastIndex = 0
  let keyIdx = 0
  CHAT_INLINE_TOKEN_RE.lastIndex = 0
  let match: RegExpExecArray | null = CHAT_INLINE_TOKEN_RE.exec(body)
  while (match !== null) {
    const leading = match[1] ?? ''
    const token = match[2] ?? ''
    const tokenStart = match.index + leading.length
    if (tokenStart > lastIndex) {
      nodes.push(<Fragment key={`t-${keyIdx}`}>{body.slice(lastIndex, tokenStart)}</Fragment>)
      keyIdx += 1
    }
    const isMention = token.startsWith('@')
    nodes.push(
      <span
        key={`tok-${keyIdx}`}
        className={
          isMention
            ? 'rounded bg-kumi-info/14 px-1 py-px font-medium text-kumi-info'
            : 'rounded bg-kumi-ring/12 px-1 py-px font-medium text-kumi-ring'
        }
      >
        {token}
      </span>
    )
    keyIdx += 1
    lastIndex = tokenStart + token.length
    match = CHAT_INLINE_TOKEN_RE.exec(body)
  }
  if (nodes.length === 0) return body
  if (lastIndex < body.length) {
    nodes.push(<Fragment key={`t-${keyIdx}`}>{body.slice(lastIndex)}</Fragment>)
  }
  return nodes
}

function isStoredChannel(value: unknown): value is StoredChannel {
  return (
    value !== null &&
    typeof value === 'object' &&
    'id' in value &&
    typeof value.id === 'string' &&
    'name' in value &&
    typeof value.name === 'string'
  )
}

function isStoredMessage(value: unknown): value is StoredMessage {
  return (
    value !== null &&
    typeof value === 'object' &&
    'id' in value &&
    typeof value.id === 'string' &&
    'channelId' in value &&
    typeof value.channelId === 'string' &&
    'body' in value &&
    typeof value.body === 'string'
  )
}

export function TeamChatApp(): ReactNode {
  const { user } = useWorkspaceAuth()
  const { settings } = useStudioSettings()
  const {
    files,
    filesById,
    popoutTabCount,
    onImportFiles,
    onPopoutFile,
    onPopoutResource,
    onOpenPopoutWindow
  } = usePlaygroundWorkspace()

  const search = useSearch({ from: '/im' })
  const navigate = useNavigate({ from: '/im' })
  const railSection: ChatRailSection = search.view ?? 'messages'

  const currentUserId = user?.uid ?? 'local-you'
  const currentUserName = useMemo(() => {
    const raw = user?.displayName || (user?.email ? user.email.split('@')[0] : null) || 'You'
    return raw.trim() || 'You'
  }, [user])
  const currentUserInitials = useMemo(() => deriveInitials(currentUserName), [currentUserName])

  const clientIdRef = useRef<string>(
    `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  )
  const transportRef = useRef<ChatRealtimeTransport | null>(null)
  const threadContainerRef = useRef<HTMLDivElement | null>(null)
  const attachInputRef = useRef<HTMLInputElement | null>(null)
  const lastTypingSentRef = useRef<number>(0)
  const typingStopTimerRef = useRef<number | null>(null)
  const highlightTimerRef = useRef<number | null>(null)
  const channelInfoSavedTimerRef = useRef<number | null>(null)

  const initialSeed = useMemo(() => {
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    return {
      channels: createStarterChannels(nowIso),
      messages: createStarterMessages(nowMs)
    }
  }, [])

  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [channels, setChannels] = useState<readonly StoredChannel[]>(initialSeed.channels)
  const [allMessages, setAllMessages] = useState<readonly StoredMessage[]>(initialSeed.messages)
  const [unreadByChannel, setUnreadByChannel] = useState<Readonly<Record<string, number>>>({
    engineering: 1,
    product: 1
  })
  const [unreadBeforeByChannel, setUnreadBeforeByChannel] = useState<
    Readonly<Record<string, string | null>>
  >({
    engineering: 'msg-eng-3',
    product: 'msg-prod-1'
  })
  const [sharedFileFilter, setSharedFileFilter] = useState<SharedFileFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [remoteSearchHits, setRemoteSearchHits] = useState<readonly StoredMessage[] | null>(null)
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null)

  const [composerValue, setComposerValue] = useState('')
  const [pendingAttachments, setPendingAttachments] = useState<readonly ChatMessageAttachment[]>([])
  const [pendingStoredAttachments, setPendingStoredAttachments] = useState<
    Readonly<Record<string, StoredAttachment>>
  >({})
  const [showWorkspacePicker, setShowWorkspacePicker] = useState(false)

  const [rightDrawer, setRightDrawer] = useState<RightDrawerState>({
    kind: 'closed'
  })
  const [replyDraft, setReplyDraft] = useState('')
  const [createDialog, setCreateDialog] = useState<CreateDialogState | null>(null)
  const [createDialogError, setCreateDialogError] = useState<string | null>(null)

  // Editable Channel Info form state
  const [topicDraft, setTopicDraft] = useState('')
  const [noteTitleDraft, setNoteTitleDraft] = useState('')
  const [noteBodyDraft, setNoteBodyDraft] = useState('')
  const [savingChannelInfo, setSavingChannelInfo] = useState(false)
  const [channelInfoSaved, setChannelInfoSaved] = useState(false)
  const [copiedNote, setCopiedNote] = useState(false)

  // Realtime presence & typing indicators
  const [onlineMembers, setOnlineMembers] = useState<readonly PresenceMember[]>([])
  const [typingByChannel, setTypingByChannel] = useState<
    Readonly<Record<string, readonly TypingEntry[]>>
  >({})

  const activeChannelId = useMemo(() => {
    if (search.channel && channels.some((c) => c.id === search.channel)) {
      return search.channel
    }
    return channels.find((c) => c.id === 'general')?.id ?? channels[0]?.id ?? 'general'
  }, [channels, search.channel])

  const activeChannelIdRef = useRef(activeChannelId)
  useEffect(() => {
    activeChannelIdRef.current = activeChannelId
  }, [activeChannelId])

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) ?? channels[0] ?? null,
    [activeChannelId, channels]
  )

  // Sync editable topic/note drafts whenever active channel changes
  useEffect(() => {
    if (!activeChannel) return
    setTopicDraft(activeChannel.topic ?? '')
    setNoteTitleDraft(activeChannel.pinnedNote?.title ?? 'Shared Channel Notes')
    setNoteBodyDraft((activeChannel.pinnedNote?.lines ?? []).join('\n'))
    setChannelInfoSaved(false)
  }, [activeChannel])

  // Dismiss Create Channel / DM modal on document Escape key
  useEffect(() => {
    if (!createDialog) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setCreateDialog(null)
        setCreateDialogError(null)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [createDialog])

  // Bootstrap + subscribe to Firestore collections when signed in
  useEffect(() => {
    if (!user) return
    let cancelled = false

    void apiRequest<BootstrapResponse>('/api/chat/bootstrap', {
      method: 'POST',
      requireAuth: true
    })
      .then((res) => {
        if (cancelled) return
        if (Array.isArray(res.channels) && res.channels.length > 0) {
          setChannels(sortChannels(res.channels))
        }
        if (Array.isArray(res.messages)) {
          setAllMessages(sortMessages(res.messages))
        }
      })
      .catch(() => {
        // Why: Firestore subscriptions below still sync owned records; keep local starter chat usable.
      })

    const unsubChannels = subscribeOwnedCollection<StoredChannel>(
      'chat_channels',
      user.uid,
      (docs) => {
        if (docs.length > 0) {
          setChannels(sortChannels(docs))
        }
      },
      () => {
        // Why: subscribeOwnedCollection logs structured errors; keep local state usable.
      }
    )

    const unsubMessages = subscribeOwnedCollection<StoredMessage>(
      'chat_messages',
      user.uid,
      (docs) => {
        if (docs.length > 0) {
          setAllMessages(sortMessages(docs))
        }
      },
      () => {
        // Why: subscribeOwnedCollection logs structured errors; keep local state usable.
      }
    )

    return () => {
      cancelled = true
      unsubChannels()
      unsubMessages()
    }
  }, [user])

  // Hybrid WebSocket + BroadcastChannel realtime transport
  useEffect(() => {
    const roomId = user?.uid ?? 'beacon-team'
    const transport = createHybridChatTransport(roomId)
    transportRef.current = transport

    const announcePresence = () => {
      transport.send({
        kind: 'presence',
        clientId: clientIdRef.current,
        member: {
          id: currentUserId,
          clientId: clientIdRef.current,
          name: currentUserName,
          initials: currentUserInitials,
          status: 'online'
        }
      })
    }

    const unsub = transport.subscribe((event: ChatRealtimeEvent) => {
      const senderClientId = typeof event.clientId === 'string' ? event.clientId : null
      if (senderClientId && senderClientId === clientIdRef.current) return

      if (event.kind === 'message' && isStoredMessage(event.message)) {
        const incoming = event.message
        setAllMessages((prev) => {
          const exists = prev.some((m) => m.id === incoming.id)
          return exists
            ? prev.map((m) => (m.id === incoming.id ? incoming : m))
            : sortMessages([...prev, incoming])
        })
        if (incoming.channelId !== activeChannelIdRef.current) {
          setUnreadByChannel((prev) => ({
            ...prev,
            [incoming.channelId]: (prev[incoming.channelId] ?? 0) + 1
          }))
          setUnreadBeforeByChannel((prev) =>
            prev[incoming.channelId] ? prev : { ...prev, [incoming.channelId]: incoming.id }
          )
        }
        return
      }

      if (event.kind === 'reply') {
        if (isStoredMessage(event.message)) {
          const updatedMsg = event.message
          setAllMessages((prev) => prev.map((m) => (m.id === updatedMsg.id ? updatedMsg : m)))
        } else if (
          typeof event.messageId === 'string' &&
          event.reply &&
          typeof event.reply === 'object'
        ) {
          // Why: Realtime reply events carry validated StoredReply payloads.
          const rep = event.reply as StoredReply
          setAllMessages((prev) =>
            prev.map((m) => {
              if (m.id !== event.messageId) return m
              const existingReplies = m.replies ?? []
              if (existingReplies.some((r) => r.id === rep.id)) return m
              return { ...m, replies: [...existingReplies, rep] }
            })
          )
        }
        return
      }

      if (
        event.kind === 'reaction' &&
        typeof event.messageId === 'string' &&
        Array.isArray(event.reactions)
      ) {
        // Why: Realtime reaction events carry normalized StoredReaction arrays.
        const reactions = event.reactions as readonly StoredReaction[]
        setAllMessages((prev) =>
          prev.map((m) => (m.id === event.messageId ? { ...m, reactions } : m))
        )
        return
      }

      if (event.kind === 'delete' && typeof event.messageId === 'string') {
        const deletedId = event.messageId
        setAllMessages((prev) => prev.filter((m) => m.id !== deletedId))
        setRightDrawer((prev) =>
          prev.kind === 'thread' && prev.messageId === deletedId ? { kind: 'closed' } : prev
        )
        return
      }

      if (event.kind === 'channel_update' && isStoredChannel(event.channel)) {
        const ch = event.channel
        setChannels((prev) => {
          const exists = prev.some((item) => item.id === ch.id)
          return exists
            ? sortChannels(prev.map((item) => (item.id === ch.id ? ch : item)))
            : sortChannels([...prev, ch])
        })
        return
      }

      if (event.kind === 'channel_delete' && typeof event.channelId === 'string') {
        const removedId = event.channelId
        setChannels((prev) => prev.filter((c) => c.id !== removedId))
        return
      }

      if (event.kind === 'typing' && typeof event.channelId === 'string') {
        const channelId = event.channelId
        const rawUser = event.user
        const isTyping = event.isTyping !== false
        if (!rawUser || typeof rawUser !== 'object') return
        // Why: Typing events carry ChatTypingUser descriptors published by peers.
        const typingUser = rawUser as ChatTypingUser
        const keyId = typingUser.id || senderClientId || 'peer'
        setTypingByChannel((prev) => {
          const current = (prev[channelId] ?? []).filter(
            (entry) => entry.user.id !== keyId && entry.expiresAt > Date.now()
          )
          if (!isTyping) {
            return { ...prev, [channelId]: current }
          }
          return {
            ...prev,
            [channelId]: [
              ...current,
              {
                user: {
                  id: keyId,
                  name: typingUser.name || 'Someone',
                  initials: typingUser.initials
                },
                expiresAt: Date.now() + 3600
              }
            ]
          }
        })
        return
      }

      if (event.kind === 'presence') {
        if (Array.isArray(event.members)) {
          // Why: Backend chat_hub broadcasts the current room's connected PresenceMember array.
          setOnlineMembers(event.members as readonly PresenceMember[])
        } else if (event.member && typeof event.member === 'object') {
          // Why: BroadcastChannel sibling tabs announce individual PresenceMember payloads.
          const member = event.member as PresenceMember
          setOnlineMembers((prev) => {
            const filtered = prev.filter((m) =>
              m.clientId ? m.clientId !== member.clientId : m.id !== member.id
            )
            return [...filtered, member]
          })
        }
      }
    })

    const initialAnnounceTimer = window.setTimeout(announcePresence, 250)
    const heartbeatTimer = window.setInterval(announcePresence, 15_000)

    return () => {
      window.clearTimeout(initialAnnounceTimer)
      window.clearInterval(heartbeatTimer)
      unsub()
      transport.close()
      if (transportRef.current === transport) {
        transportRef.current = null
      }
    }
  }, [currentUserId, currentUserInitials, currentUserName, user?.uid])

  // Expire stale typing indicators every second
  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = Date.now()
      setTypingByChannel((prev) => {
        let changed = false
        const next: Record<string, readonly TypingEntry[]> = {}
        for (const [chId, list] of Object.entries(prev)) {
          const alive = list.filter((entry) => entry.expiresAt > now)
          if (alive.length !== list.length) changed = true
          if (alive.length > 0) next[chId] = alive
        }
        return changed ? next : prev
      })
    }, 1000)
    return () => window.clearInterval(interval)
  }, [])

  // Cleanup timers on unmount
  useEffect(
    () => () => {
      if (typingStopTimerRef.current !== null) window.clearTimeout(typingStopTimerRef.current)
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current)
      if (channelInfoSavedTimerRef.current !== null) {
        window.clearTimeout(channelInfoSavedTimerRef.current)
      }
    },
    []
  )

  // Global message search (GET /api/chat/messages?q=... when signed in, plus instant local fallback)
  useEffect(() => {
    const q = searchQuery.trim()
    if (q.length < 2 || !user) {
      setRemoteSearchHits(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void apiRequest<readonly StoredMessage[]>(`/api/chat/messages?q=${encodeURIComponent(q)}`, {
        requireAuth: true
      })
        .then((hits) => {
          if (!cancelled && Array.isArray(hits)) {
            setRemoteSearchHits(hits)
          }
        })
        .catch(() => {
          if (!cancelled) setRemoteSearchHits(null)
        })
    }, 220)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [searchQuery, user])

  const messageSearchHits = useMemo<readonly StoredMessage[]>(() => {
    const q = searchQuery.trim().toLowerCase()
    if (q.length < 2) return []
    if (remoteSearchHits !== null) return remoteSearchHits.slice(0, 20)
    return allMessages
      .filter((m) => {
        const hay = [
          m.body,
          m.authorName,
          m.attachment?.name ?? '',
          ...(m.replies ?? []).map((r) => r.body)
        ]
          .join(' ')
          .toLowerCase()
        return hay.includes(q)
      })
      .slice(0, 20)
  }, [allMessages, remoteSearchHits, searchQuery])

  // Scroll highlighted message into view cleanly
  useEffect(() => {
    if (!highlightedMessageId) return
    const frame = window.requestAnimationFrame(() => {
      const container = threadContainerRef.current
      if (!container) return
      const target = container.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(highlightedMessageId)}"]`
      )
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeChannelId, highlightedMessageId])

  const jumpToMessage = useCallback(
    (channelId: string, messageId: string, options?: { readonly openThread?: boolean }) => {
      const prevChannelId = activeChannelIdRef.current
      if (prevChannelId && prevChannelId !== channelId) {
        setUnreadBeforeByChannel((prev) =>
          prev[prevChannelId] ? { ...prev, [prevChannelId]: null } : prev
        )
      }
      void navigate({
        search: {
          channel: channelId === 'general' ? undefined : channelId,
          view: undefined
        },
        replace: true
      })
      setUnreadByChannel((prev) => ({ ...prev, [channelId]: 0 }))
      setSearchQuery('')
      setRemoteSearchHits(null)
      setHighlightedMessageId(messageId)
      if (options?.openThread) {
        setRightDrawer({ kind: 'thread', messageId })
      }
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
      }
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedMessageId(null)
      }, 4000)
    },
    [navigate]
  )

  const selectChannel = useCallback(
    (channelId: string) => {
      const prevChannelId = activeChannelIdRef.current
      if (prevChannelId && prevChannelId !== channelId) {
        setUnreadBeforeByChannel((prev) =>
          prev[prevChannelId] ? { ...prev, [prevChannelId]: null } : prev
        )
      }
      void navigate({
        search: {
          channel: channelId === 'general' ? undefined : channelId,
          view: undefined
        },
        replace: true
      })
      setUnreadByChannel((prev) => ({ ...prev, [channelId]: 0 }))
      setRightDrawer((prev) => (prev.kind === 'thread' ? { kind: 'closed' } : prev))
    },
    [navigate]
  )

  const activeChannelMessages = useMemo(
    () => allMessages.filter((m) => m.channelId === activeChannelId),
    [activeChannelId, allMessages]
  )

  const pinnedChannelMessages = useMemo(
    () => activeChannelMessages.filter((m) => Boolean(m.pinned)),
    [activeChannelMessages]
  )

  const threadParentMessage = useMemo(() => {
    if (rightDrawer.kind !== 'thread') return null
    return allMessages.find((m) => m.id === rightDrawer.messageId) ?? null
  }, [allMessages, rightDrawer])

  const resolveReactionUserName = useCallback(
    (rawId: string): string => {
      if (rawId === currentUserId || rawId === 'local-you') return currentUserName
      const known = MEMBER_NAME_BY_ID.get(rawId)
      if (known) return known
      const onlineMatch = onlineMembers.find((m) => m.id === rawId)
      if (onlineMatch?.name) return onlineMatch.name
      if (rawId.startsWith('member-')) {
        return rawId
          .slice('member-'.length)
          .split('-')
          .filter(Boolean)
          .map((part) => `${part[0]?.toUpperCase() ?? ''}${part.slice(1)}`)
          .join(' ')
      }
      return rawId
    },
    [currentUserId, currentUserName, onlineMembers]
  )

  // Map StoredMessage[] -> ChatMessageItem[] for @jeryfan/kumi/chat-thread
  const threadItems = useMemo<readonly ChatMessageItem[]>(() => {
    return activeChannelMessages.map((msg) => {
      const authorId = msg.authorId || `member-${msg.authorName.toLowerCase().replace(/\s+/g, '-')}`
      const isOwn = authorId === currentUserId
      const author: ChatMessageAuthor = {
        id: authorId,
        name: msg.authorName,
        initials: (msg.authorInitials || deriveInitials(msg.authorName)).slice(0, 2).toUpperCase(),
        avatarColor: resolveMemberColor(msg.authorName),
        role: isOwn ? undefined : MEMBER_ROLE_BY_ID.get(authorId)
      }

      const reactions: ChatMessageReaction[] = (msg.reactions ?? []).map((r) => {
        const rawUsers = r.users ?? []
        return {
          emoji: r.emoji,
          count: rawUsers.length > 0 ? rawUsers.length : r.count,
          reactedByMe: rawUsers.includes(currentUserId),
          users: rawUsers.map(resolveReactionUserName)
        }
      })

      const attachments: ChatMessageAttachment[] = []
      const seenAttIds = new Set<string>()
      const rawAtts: readonly StoredAttachment[] =
        msg.attachments && msg.attachments.length > 0
          ? msg.attachments
          : msg.attachment
            ? [msg.attachment]
            : []
      for (const att of rawAtts) {
        if (seenAttIds.has(att.id)) continue
        seenAttIds.add(att.id)
        const ext = att.name.includes('.')
          ? (att.name.split('.').pop()?.toLowerCase() ?? 'file')
          : (att.kind ?? 'file')
        attachments.push({
          id: att.id,
          name: att.name,
          kind: ext,
          meta: att.mimeType || ext.toUpperCase(),
          previewText: att.previewText,
          icon: renderWorkspaceFileIcon(ext, ext === 'md', 16)
        })
      }
      if (msg.attachmentId && !seenAttIds.has(msg.attachmentId)) {
        const wf = filesById.get(msg.attachmentId)
        if (wf) {
          seenAttIds.add(wf.id)
          attachments.push({
            id: wf.id,
            name: wf.name,
            kind: wf.extension,
            meta: wf.extension.toUpperCase(),
            icon: renderWorkspaceFileIcon(wf.extension, wf.editable, 16)
          })
        }
      }

      const replies = msg.replies ?? []
      const replyAuthorsMap = new Map<string, ChatMessageAuthor>()
      for (const rep of replies) {
        const key = rep.authorId ?? rep.authorName
        if (!replyAuthorsMap.has(key)) {
          replyAuthorsMap.set(key, {
            id: key,
            name: rep.authorName,
            initials: (rep.authorInitials || deriveInitials(rep.authorName))
              .slice(0, 2)
              .toUpperCase(),
            avatarColor: resolveMemberColor(rep.authorName)
          })
        }
      }

      return {
        id: msg.id,
        author,
        body: msg.body,
        createdAt: msg.createdAt,
        editedAt: msg.editedAt,
        isOwn,
        pinned: Boolean(msg.pinned),
        replyCount: replies.length,
        replyAuthors: Array.from(replyAuthorsMap.values()).slice(0, 4),
        lastReplyAt: replies[replies.length - 1]?.createdAt,
        reactions: reactions.length > 0 ? reactions : undefined,
        attachments: attachments.length > 0 ? attachments : undefined,
        isHighlighted: msg.id === highlightedMessageId
      }
    })
  }, [
    activeChannelMessages,
    currentUserId,
    filesById,
    highlightedMessageId,
    resolveReactionUserName
  ])

  const threadReplyItems = useMemo<readonly ChatMessageItem[]>(() => {
    if (!threadParentMessage) return []
    return (threadParentMessage.replies ?? []).map((rep) => {
      const authorId = rep.authorId || `member-${rep.authorName.toLowerCase().replace(/\s+/g, '-')}`
      const isOwn = authorId === currentUserId
      return {
        id: rep.id,
        author: {
          id: authorId,
          name: rep.authorName,
          initials: (rep.authorInitials || deriveInitials(rep.authorName))
            .slice(0, 2)
            .toUpperCase(),
          avatarColor: resolveMemberColor(rep.authorName),
          role: isOwn ? undefined : MEMBER_ROLE_BY_ID.get(authorId)
        },
        body: rep.body,
        createdAt: rep.createdAt,
        isOwn
      }
    })
  }, [currentUserId, threadParentMessage])

  const activeTypingUsers = useMemo<readonly ChatTypingUser[]>(() => {
    const entries = typingByChannel[activeChannelId] ?? []
    return entries.map((e) => e.user)
  }, [activeChannelId, typingByChannel])

  const handleComposerChange = useCallback(
    (nextVal: string) => {
      setComposerValue(nextVal)
      const transport = transportRef.current
      if (!transport) return
      const now = Date.now()
      const hasText = nextVal.trim().length > 0
      if (hasText && now - lastTypingSentRef.current > 1400) {
        lastTypingSentRef.current = now
        transport.send({
          kind: 'typing',
          channelId: activeChannelId,
          clientId: clientIdRef.current,
          isTyping: true,
          user: {
            id: currentUserId,
            name: currentUserName,
            initials: currentUserInitials
          }
        })
      }
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current)
      }
      typingStopTimerRef.current = window.setTimeout(() => {
        transportRef.current?.send({
          kind: 'typing',
          channelId: activeChannelId,
          clientId: clientIdRef.current,
          isTyping: false,
          user: {
            id: currentUserId,
            name: currentUserName,
            initials: currentUserInitials
          }
        })
      }, 2400)
    },
    [activeChannelId, currentUserId, currentUserInitials, currentUserName]
  )

  const handleRemovePendingAttachment = useCallback((attId: string) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== attId))
    setPendingStoredAttachments((prev) => {
      if (!(attId in prev)) return prev
      const next = { ...prev }
      delete next[attId]
      return next
    })
  }, [])

  const handleSendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim()
      if (!trimmed && pendingAttachments.length === 0) return
      if (!activeChannel) return

      const baseMs = Date.now()
      const outboundMessages: StoredMessage[] = []

      if (pendingAttachments.length === 0) {
        outboundMessages.push({
          id: `msg-${baseMs}-${Math.random().toString(36).slice(2, 6)}`,
          channelId: activeChannel.id,
          authorId: currentUserId,
          authorName: currentUserName,
          authorInitials: currentUserInitials,
          body: trimmed,
          pinned: false,
          replies: [],
          reactions: [],
          createdAt: new Date(baseMs).toISOString()
        })
      } else {
        // Persist every attached file as a real message so attachments 2..N are never silently dropped on reload.
        pendingAttachments.forEach((att, idx) => {
          const storedAtt: StoredAttachment = pendingStoredAttachments[att.id] ?? {
            id: att.id,
            name: att.name,
            kind: att.kind || 'file',
            previewText: att.previewText
          }
          const msgBody = idx === 0 && trimmed ? trimmed : `Shared ${att.name}`
          outboundMessages.push({
            id: `msg-${baseMs + idx}-${Math.random().toString(36).slice(2, 6)}`,
            channelId: activeChannel.id,
            authorId: currentUserId,
            authorName: currentUserName,
            authorInitials: currentUserInitials,
            body: msgBody,
            attachmentId: filesById.has(att.id) ? att.id : undefined,
            attachment: storedAtt,
            attachments: [storedAtt],
            pinned: false,
            replies: [],
            reactions: [],
            createdAt: new Date(baseMs + idx).toISOString()
          })
        })
      }

      setAllMessages((prev) => sortMessages([...prev, ...outboundMessages]))
      setUnreadBeforeByChannel((prev) =>
        prev[activeChannel.id] ? { ...prev, [activeChannel.id]: null } : prev
      )
      setComposerValue('')
      setPendingAttachments([])
      setPendingStoredAttachments({})
      setShowWorkspacePicker(false)

      transportRef.current?.send({
        kind: 'typing',
        channelId: activeChannel.id,
        clientId: clientIdRef.current,
        isTyping: false,
        user: {
          id: currentUserId,
          name: currentUserName,
          initials: currentUserInitials
        }
      })

      for (const nextMsg of outboundMessages) {
        transportRef.current?.send({
          kind: 'message',
          clientId: clientIdRef.current,
          message: nextMsg
        })

        if (user) {
          void apiRequest<StoredMessage>(`/api/chat/messages/${encodeURIComponent(nextMsg.id)}`, {
            method: 'PUT',
            requireAuth: true,
            body: {
              id: nextMsg.id,
              channelId: nextMsg.channelId,
              authorId: nextMsg.authorId,
              authorName: nextMsg.authorName,
              authorInitials: nextMsg.authorInitials,
              body: nextMsg.body,
              attachmentId: nextMsg.attachmentId,
              attachment: nextMsg.attachment,
              pinned: false,
              replies: [],
              reactions: []
            }
          }).catch(() => {
            // Why: Optimistic local message stays visible; cloud sync error is non-fatal in offline mode.
          })
        }
      }
    },
    [
      activeChannel,
      currentUserId,
      currentUserInitials,
      currentUserName,
      filesById,
      pendingAttachments,
      pendingStoredAttachments,
      user
    ]
  )

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      let nextReactionsSnapshot: readonly StoredReaction[] = []
      setAllMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m
          const current = m.reactions ?? []
          let found = false
          const updated: StoredReaction[] = []
          for (const entry of current) {
            if (entry.emoji === emoji) {
              found = true
              const users = entry.users ?? []
              const nextUsers = users.includes(currentUserId)
                ? users.filter((u) => u !== currentUserId)
                : [...users, currentUserId]
              if (nextUsers.length > 0) {
                updated.push({
                  emoji,
                  count: nextUsers.length,
                  users: nextUsers
                })
              }
            } else {
              updated.push(entry)
            }
          }
          if (!found) {
            updated.push({ emoji, count: 1, users: [currentUserId] })
          }
          nextReactionsSnapshot = updated
          return { ...m, reactions: updated }
        })
      )

      transportRef.current?.send({
        kind: 'reaction',
        clientId: clientIdRef.current,
        channelId: activeChannelId,
        messageId,
        reactions: nextReactionsSnapshot
      })

      if (user) {
        void apiRequest<StoredMessage>(
          `/api/chat/messages/${encodeURIComponent(messageId)}/reactions`,
          {
            method: 'POST',
            requireAuth: true,
            body: {
              emoji,
              userId: currentUserId,
              userName: currentUserName
            }
          }
        ).catch(() => {
          // Why: Local optimistic reaction toggle already applied; avoid unhandled promise rejection.
        })
      }
    },
    [activeChannelId, currentUserId, currentUserName, user]
  )

  const handleEditMessage = useCallback(
    (messageId: string, nextBody: string) => {
      const clean = nextBody.trim()
      if (!clean) return
      const target = allMessages.find((m) => m.id === messageId)
      if (!target) return
      const updated: StoredMessage = {
        ...target,
        body: clean,
        editedAt: new Date().toISOString()
      }
      setAllMessages((prev) => prev.map((m) => (m.id === messageId ? updated : m)))
      transportRef.current?.send({
        kind: 'message',
        clientId: clientIdRef.current,
        message: updated
      })

      if (user) {
        void apiRequest<StoredMessage>(`/api/chat/messages/${encodeURIComponent(messageId)}`, {
          method: 'PUT',
          requireAuth: true,
          body: {
            id: updated.id,
            channelId: updated.channelId,
            authorId: updated.authorId,
            authorName: updated.authorName,
            authorInitials: updated.authorInitials || deriveInitials(updated.authorName),
            body: updated.body,
            attachmentId: updated.attachmentId,
            attachment: updated.attachment,
            pinned: Boolean(updated.pinned),
            editedAt: updated.editedAt,
            replies: updated.replies ?? [],
            reactions: updated.reactions ?? []
          }
        }).catch(() => {
          // Why: Optimistic edit applied locally; avoid unhandled rejection if offline.
        })
      }
    },
    [allMessages, user]
  )

  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      setAllMessages((prev) => prev.filter((m) => m.id !== messageId))
      setRightDrawer((prev) =>
        prev.kind === 'thread' && prev.messageId === messageId ? { kind: 'closed' } : prev
      )
      transportRef.current?.send({
        kind: 'delete',
        clientId: clientIdRef.current,
        channelId: activeChannelId,
        messageId
      })
      if (user) {
        void apiRequest(`/api/chat/messages/${encodeURIComponent(messageId)}`, {
          method: 'DELETE',
          requireAuth: true
        }).catch(() => {
          // Why: Optimistic delete applied locally; ignore transient network error.
        })
      }
    },
    [activeChannelId, user]
  )

  const handleTogglePin = useCallback(
    (messageId: string) => {
      const target = allMessages.find((m) => m.id === messageId)
      if (!target) return
      const updated: StoredMessage = { ...target, pinned: !target.pinned }
      setAllMessages((prev) => prev.map((m) => (m.id === messageId ? updated : m)))
      transportRef.current?.send({
        kind: 'message',
        clientId: clientIdRef.current,
        message: updated
      })
      if (user) {
        void apiRequest<StoredMessage>(`/api/chat/messages/${encodeURIComponent(messageId)}`, {
          method: 'PUT',
          requireAuth: true,
          body: {
            id: updated.id,
            channelId: updated.channelId,
            authorId: updated.authorId,
            authorName: updated.authorName,
            authorInitials: updated.authorInitials || deriveInitials(updated.authorName),
            body: updated.body,
            attachmentId: updated.attachmentId,
            attachment: updated.attachment,
            pinned: Boolean(updated.pinned),
            editedAt: updated.editedAt,
            replies: updated.replies ?? [],
            reactions: updated.reactions ?? []
          }
        }).catch(() => {
          // Why: Local pin state updated optimistically; avoid unhandled rejection.
        })
      }
    },
    [allMessages, user]
  )

  const handleSendReply = useCallback(
    (bodyText: string) => {
      const clean = bodyText.trim()
      if (!clean || !threadParentMessage) return
      const reply: StoredReply = {
        id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        authorId: currentUserId,
        authorName: currentUserName,
        authorInitials: currentUserInitials,
        body: clean,
        createdAt: new Date().toISOString()
      }
      const updatedMsg: StoredMessage = {
        ...threadParentMessage,
        replies: [...(threadParentMessage.replies ?? []), reply]
      }
      setAllMessages((prev) => prev.map((m) => (m.id === updatedMsg.id ? updatedMsg : m)))
      setReplyDraft('')

      transportRef.current?.send({
        kind: 'reply',
        clientId: clientIdRef.current,
        channelId: updatedMsg.channelId,
        messageId: updatedMsg.id,
        reply,
        message: updatedMsg
      })

      if (user) {
        void apiRequest<StoredMessage>(
          `/api/chat/messages/${encodeURIComponent(updatedMsg.id)}/replies`,
          {
            method: 'POST',
            requireAuth: true,
            body: {
              authorName: currentUserName,
              authorInitials: currentUserInitials,
              body: clean
            }
          }
        ).catch(() => {
          // Why: Optimistic reply appended locally; ignore offline persistence error.
        })
      }
    },
    [currentUserId, currentUserInitials, currentUserName, threadParentMessage, user]
  )

  const handleAttachLocalFiles = useCallback(
    async (incoming: readonly File[]) => {
      if (incoming.length === 0) return
      const added = await onImportFiles(incoming)
      if (added.length === 0) return
      const nextAtts: ChatMessageAttachment[] = []
      const nextStored: Record<string, StoredAttachment> = {}
      for (const wf of added) {
        const previewText =
          wf.resource.source.kind === 'text' ? wf.resource.source.text.slice(0, 6000) : undefined
        nextAtts.push({
          id: wf.id,
          name: wf.name,
          kind: wf.extension,
          meta: wf.extension.toUpperCase(),
          previewText,
          icon: renderWorkspaceFileIcon(wf.extension, wf.editable, 16)
        })
        nextStored[wf.id] = {
          id: wf.id,
          name: wf.name,
          kind: wf.extension || 'file',
          mimeType: wf.mimeType,
          previewText
        }
      }
      setPendingAttachments((prev) => [...prev, ...nextAtts])
      setPendingStoredAttachments((prev) => ({ ...prev, ...nextStored }))
    },
    [onImportFiles]
  )

  const handleAttachWorkspaceFile = useCallback((wf: WorkspaceFile) => {
    const previewText =
      wf.resource.source.kind === 'text' ? wf.resource.source.text.slice(0, 6000) : undefined
    const att: ChatMessageAttachment = {
      id: wf.id,
      name: wf.name,
      kind: wf.extension,
      meta: `${wf.folder} · ${wf.extension.toUpperCase()}`,
      previewText,
      icon: renderWorkspaceFileIcon(wf.extension, wf.editable, 16)
    }
    setPendingAttachments((prev) => (prev.some((p) => p.id === wf.id) ? prev : [...prev, att]))
    setPendingStoredAttachments((prev) => ({
      ...prev,
      [wf.id]: {
        id: wf.id,
        name: wf.name,
        kind: wf.extension || 'file',
        mimeType: wf.mimeType,
        previewText
      }
    }))
    setShowWorkspacePicker(false)
  }, [])

  const handleOpenAttachment = useCallback(
    (attachment: ChatMessageAttachment) => {
      const wf = filesById.get(attachment.id)
      if (wf) {
        onPopoutResource(wf.resource)
        return
      }
      const ext = attachment.name.includes('.')
        ? (attachment.name.split('.').pop()?.toLowerCase() ?? 'txt')
        : (attachment.kind ?? 'txt')
      const resource: ViewerResource = {
        id: attachment.id,
        name: attachment.name,
        extension: ext,
        source: {
          kind: 'text',
          text:
            attachment.previewText ??
            `# ${attachment.name}\n\nAttached in Beacon Team Chat (${attachment.meta ?? ext.toUpperCase()}).`
        }
      }
      onPopoutResource(resource)
    },
    [filesById, onPopoutResource]
  )

  const channelInfoDirty = useMemo(() => {
    if (!activeChannel) return false
    const origTopic = (activeChannel.topic ?? '').trim()
    const origTitle = (activeChannel.pinnedNote?.title ?? 'Shared Channel Notes').trim()
    const origBody = (activeChannel.pinnedNote?.lines ?? []).join('\n').trim()
    return (
      topicDraft.trim() !== origTopic ||
      noteTitleDraft.trim() !== origTitle ||
      noteBodyDraft.trim() !== origBody
    )
  }, [activeChannel, noteBodyDraft, noteTitleDraft, topicDraft])

  const handleSaveChannelInfo = useCallback(async () => {
    if (!activeChannel || savingChannelInfo) return
    setSavingChannelInfo(true)
    setChannelInfoSaved(false)
    const lines = noteBodyDraft
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    const updated: StoredChannel = {
      ...activeChannel,
      topic: topicDraft.trim().slice(0, 240),
      pinnedNote: {
        title: noteTitleDraft.trim().slice(0, 120) || 'Channel Notes',
        lines
      },
      updatedAt: new Date().toISOString()
    }

    setChannels((prev) => sortChannels(prev.map((c) => (c.id === updated.id ? updated : c))))
    transportRef.current?.send({
      kind: 'channel_update',
      clientId: clientIdRef.current,
      channel: updated
    })

    try {
      if (user) {
        await apiRequest<StoredChannel>(`/api/chat/channels/${encodeURIComponent(updated.id)}`, {
          method: 'PUT',
          requireAuth: true,
          body: {
            id: updated.id,
            name: updated.name,
            kind: updated.kind,
            description: updated.description,
            topic: updated.topic,
            members: updated.members,
            pinnedNote: updated.pinnedNote
          }
        })
      }
      setChannelInfoSaved(true)
      if (channelInfoSavedTimerRef.current !== null) {
        window.clearTimeout(channelInfoSavedTimerRef.current)
      }
      channelInfoSavedTimerRef.current = window.setTimeout(() => {
        setChannelInfoSaved(false)
      }, 2200)
    } catch {
      // Why: Channel info is already updated locally; still confirm local save cleanly.
      setChannelInfoSaved(true)
      if (channelInfoSavedTimerRef.current !== null) {
        window.clearTimeout(channelInfoSavedTimerRef.current)
      }
      channelInfoSavedTimerRef.current = window.setTimeout(() => {
        setChannelInfoSaved(false)
      }, 2200)
    } finally {
      setSavingChannelInfo(false)
    }
  }, [activeChannel, noteBodyDraft, noteTitleDraft, savingChannelInfo, topicDraft, user])

  const handleCreateChannelOrDm = useCallback(async () => {
    if (!createDialog) return
    const rawName = createDialog.name.trim()
    if (!rawName) return
    const isDm = createDialog.kind === 'dm'
    const slug =
      rawName
        .toLowerCase()
        .replace(/^#+/, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'room'

    // Guard against silently overwriting existing channels like #general
    if (!isDm && channels.some((c) => c.kind === 'channel' && c.id === slug)) {
      setCreateDialogError(`Channel #${slug} already exists. Choose a different name.`)
      return
    }

    setCreateDialogError(null)
    const id = isDm ? `dm-${slug}-${Date.now() % 1000}` : slug
    const nowIso = new Date().toISOString()
    const created: StoredChannel = {
      id,
      name: isDm ? rawName.slice(0, 80) : slug,
      kind: createDialog.kind,
      description:
        createDialog.description.trim().slice(0, 300) ||
        (isDm ? `Direct messages with ${rawName}` : `Team discussions in #${slug}`),
      topic: createDialog.topic.trim().slice(0, 240) || (isDm ? 'Direct message' : ''),
      members: isDm ? [rawName, currentUserName] : [currentUserName, 'Maya Lin', 'Kenji Sato'],
      pinnedNote: {
        title: isDm ? 'Shared Scratchpad' : `#${slug} Notes`,
        lines: []
      },
      createdAt: nowIso,
      updatedAt: nowIso
    }

    setChannels((prev) => sortChannels([...prev.filter((c) => c.id !== created.id), created]))
    setCreateDialog(null)
    selectChannel(created.id)

    transportRef.current?.send({
      kind: 'channel_update',
      clientId: clientIdRef.current,
      channel: created
    })

    if (user) {
      try {
        await apiRequest<StoredChannel>(`/api/chat/channels/${encodeURIComponent(created.id)}`, {
          method: 'PUT',
          requireAuth: true,
          body: {
            id: created.id,
            name: created.name,
            kind: created.kind,
            description: created.description,
            topic: created.topic,
            members: created.members,
            pinnedNote: created.pinnedNote
          }
        })
      } catch {
        // Why: Created channel is live locally; ignore offline failure gracefully.
      }
    }
  }, [channels, createDialog, currentUserName, selectChannel, user])

  const handleCopyChannelNote = useCallback(() => {
    const summary = `${noteTitleDraft}\n${noteBodyDraft}`
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(summary).catch(() => {
        // Why: Clipboard permission may be restricted inside sandboxed frames.
      })
    }
    setCopiedNote(true)
    window.setTimeout(() => setCopiedNote(false), 1600)
  }, [noteBodyDraft, noteTitleDraft])

  const handleFileInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const list = event.target.files
      if (!list || list.length === 0) return
      void handleAttachLocalFiles(Array.from(list))
      event.target.value = ''
    },
    [handleAttachLocalFiles]
  )

  const totalUnread = useMemo(
    () => Object.values(unreadByChannel).reduce((sum, n) => sum + n, 0),
    [unreadByChannel]
  )

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const base = channels.filter((c) => c.kind === 'channel')
    if (!q) return base
    return base.filter(
      (c) => c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)
    )
  }, [channels, searchQuery])

  const filteredDms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const base = channels.filter((c) => c.kind === 'dm')
    if (!q) return base
    return base.filter(
      (c) => c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)
    )
  }, [channels, searchQuery])

  const onlineNamesSet = useMemo(() => {
    const set = new Set<string>([currentUserName.toLowerCase(), 'you'])
    for (const m of onlineMembers) {
      if (m.name) set.add(m.name.toLowerCase())
    }
    return set
  }, [currentUserName, onlineMembers])

  const isDmOnline = useCallback(
    (ch: StoredChannel): boolean => {
      if (ch.id === 'dm-notes') return true
      const baseName = ch.name.split('(')[0]?.trim().toLowerCase() ?? ''
      if (!baseName) return false
      return onlineNamesSet.has(baseName)
    },
    [onlineNamesSet]
  )

  const mentionCandidates = useMemo<readonly ChatMentionCandidate[]>(() => {
    const toMentionToken = (fullName: string) =>
      `@${(fullName.trim().split(/\s+/)[0] ?? fullName.trim()).replace(/[^\w.-]/g, '')} `
    const list: ChatMentionCandidate[] = BEACON_TEAM_MEMBERS.map((m) => ({
      id: m.id,
      label: m.name,
      subtitle: m.role,
      kind: 'user',
      initials: m.initials,
      insertText: toMentionToken(m.name)
    }))
    if (!list.some((m) => m.label.toLowerCase() === currentUserName.toLowerCase())) {
      list.unshift({
        id: currentUserId,
        label: currentUserName,
        subtitle: 'You',
        kind: 'user',
        initials: currentUserInitials,
        insertText: toMentionToken(currentUserName)
      })
    }
    return list
  }, [currentUserId, currentUserInitials, currentUserName])

  const channelCandidates = useMemo<readonly ChatMentionCandidate[]>(
    () =>
      channels
        .filter((c) => c.kind === 'channel')
        .map((c) => ({
          id: c.id,
          label: c.name,
          subtitle: c.topic || c.description,
          kind: 'channel',
          icon: <Hash size={12} aria-hidden="true" />
        })),
    [channels]
  )

  const sharedChannelFiles = useMemo(() => {
    const list: Array<{
      readonly attachment: ChatMessageAttachment
      readonly channelName: string
    }> = []
    const seen = new Set<string>()
    for (const msg of activeChannelMessages) {
      const rawAtts: readonly StoredAttachment[] =
        msg.attachments && msg.attachments.length > 0
          ? msg.attachments
          : msg.attachment
            ? [msg.attachment]
            : []
      for (const att of rawAtts) {
        if (seen.has(att.id)) continue
        seen.add(att.id)
        const ext = att.name.split('.').pop()?.toLowerCase() ?? 'file'
        list.push({
          attachment: {
            id: att.id,
            name: att.name,
            kind: ext,
            meta: ext.toUpperCase(),
            previewText: att.previewText,
            icon: renderWorkspaceFileIcon(ext, ext === 'md', 15)
          },
          channelName: activeChannel?.name ?? msg.channelId
        })
      }
      if (msg.attachmentId && !seen.has(msg.attachmentId)) {
        const wf = filesById.get(msg.attachmentId)
        if (wf) {
          seen.add(wf.id)
          list.push({
            attachment: {
              id: wf.id,
              name: wf.name,
              kind: wf.extension,
              meta: wf.extension.toUpperCase(),
              icon: renderWorkspaceFileIcon(wf.extension, wf.editable, 15)
            },
            channelName: activeChannel?.name ?? msg.channelId
          })
        }
      }
    }
    return list
  }, [activeChannel?.name, activeChannelMessages, filesById])

  const allSharedFiles = useMemo(() => {
    const seen = new Set<string>()
    const result: Array<{
      readonly file: WorkspaceFile
      readonly sourceLabel: string
      readonly sharedInChannel: boolean
    }> = []
    for (const msg of allMessages) {
      const candidateIds: string[] = []
      if (msg.attachmentId) candidateIds.push(msg.attachmentId)
      if (msg.attachment) candidateIds.push(msg.attachment.id)
      for (const att of msg.attachments ?? []) candidateIds.push(att.id)
      for (const cid of candidateIds) {
        if (seen.has(cid)) continue
        const wf = filesById.get(cid)
        if (wf) {
          seen.add(wf.id)
          const chName = channels.find((c) => c.id === msg.channelId)?.name ?? msg.channelId
          result.push({
            file: wf,
            sourceLabel: `#${chName}`,
            sharedInChannel: true
          })
        }
      }
    }
    for (const wf of files) {
      if (!seen.has(wf.id)) {
        seen.add(wf.id)
        result.push({
          file: wf,
          sourceLabel: wf.folder,
          sharedInChannel: false
        })
      }
    }
    return result
  }, [allMessages, channels, files, filesById])

  const filteredSharedFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const isDocExt = (ext: string) => ['md', 'mdx', 'txt', 'pdf', 'docx', 'pptx'].includes(ext)
    const isCodeExt = (ext: string) =>
      ['ts', 'tsx', 'js', 'jsx', 'py', 'css', 'html', 'sql', 'mmd', 'sh'].includes(ext)
    const isDataExt = (ext: string) => ['csv', 'xlsx', 'xls', 'json', 'yaml', 'yml'].includes(ext)
    return allSharedFiles.filter(({ file, sourceLabel, sharedInChannel }) => {
      const ext = file.extension.toLowerCase()
      if (sharedFileFilter === 'channels' && !sharedInChannel) return false
      if (sharedFileFilter === 'docs' && !isDocExt(ext)) return false
      if (sharedFileFilter === 'code' && !isCodeExt(ext)) return false
      if (sharedFileFilter === 'data' && !isDataExt(ext)) return false
      if (q && !`${file.name} ${sourceLabel} ${ext}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [allSharedFiles, searchQuery, sharedFileFilter])

  const railItems = useMemo<readonly WorkbenchRailItem[]>(
    () => [
      {
        id: 'messages',
        label: 'Messages',
        icon: <MessageSquare size={16} aria-hidden="true" />,
        badge: totalUnread > 0 ? totalUnread : undefined
      },
      {
        id: 'files',
        label: 'Shared Files',
        icon: <FolderOpen size={16} aria-hidden="true" />
      }
    ],
    [totalUnread]
  )

  return (
    <div className="relative h-full w-full overflow-hidden">
      <input
        ref={attachInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />

      <SidebarWorkbench
        surface={settings.workbenchSurface}
        className={`h-full ${settings.silkBackdrop ? 'kumi-silk-workbench' : ''}`}
        rail={
          <WorkbenchRail
            items={railItems}
            activeId={railSection}
            onActiveIdChange={(next) => {
              if (next === 'messages' || next === 'files') {
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    view: next === 'messages' ? undefined : next
                  }),
                  replace: true
                })
                setSidebarOpen(true)
              }
            }}
            header={<TaskViewBackButton compact />}
            footer={<QuickThemeControls showAppearanceLink vertical />}
            ariaLabel="Team Chat navigation"
          />
        }
        sidebar={
          <WorkbenchSidebar
            open={sidebarOpen}
            defaultWidth={268}
            minWidth={220}
            maxWidth={360}
            ariaLabel={
              railSection === 'messages' ? 'Channels and direct messages' : 'Shared file filters'
            }
            header={
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-kumi-fg">
                    {railSection === 'messages' ? 'Beacon Chat' : 'Shared Files'}
                  </span>
                  {railSection === 'files' ? (
                    <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-kumi-fg-muted">
                      {filteredSharedFiles.length}
                    </span>
                  ) : null}
                </div>

                {/* Global Message / File Search */}
                <div className="relative">
                  <Search
                    size={12}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 start-2.5 -translate-y-1/2 text-kumi-fg-muted"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder={
                      railSection === 'messages'
                        ? 'Search channels & messages…'
                        : 'Filter shared files…'
                    }
                    aria-label={
                      railSection === 'messages'
                        ? 'Global message and channel search'
                        : 'Filter shared files'
                    }
                    className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-6 text-xs text-kumi-fg outline-none transition-[border-color,box-shadow] placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute top-1/2 end-1.5 inline-flex h-4.5 w-4.5 -translate-y-1/2 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-fg"
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            }
            footer={
              <div className="flex items-center justify-between text-[11px] text-kumi-fg-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-kumi-success" aria-hidden="true" />
                  <span className="truncate font-medium text-kumi-fg">{currentUserName}</span>
                </span>
                <span>{Math.max(1, onlineMembers.length)} online</span>
              </div>
            }
          >
            {railSection === 'files' ? (
              <div className="flex flex-col gap-3">
                <section aria-label="File categories">
                  <div className="mb-1 px-1 text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                    Categories
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {(
                      [
                        { id: 'all', label: 'All Workspace Files' },
                        { id: 'channels', label: 'Shared in Channels' },
                        { id: 'docs', label: 'Documents & Specs' },
                        { id: 'code', label: 'Code & Diagrams' },
                        { id: 'data', label: 'Data & Spreadsheets' }
                      ] as const
                    ).map((cat) => {
                      const active = sharedFileFilter === cat.id
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSharedFileFilter(cat.id)}
                          aria-pressed={active}
                          className={`flex items-center justify-between gap-2 rounded-kumi-md px-2.5 py-1.5 text-start text-xs transition-colors ${
                            active
                              ? 'bg-kumi-ring/12 font-semibold text-kumi-fg'
                              : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                          }`}
                        >
                          <span className="truncate">{cat.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </section>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {/* Global Message Search Hits */}
                {searchQuery.trim().length >= 2 ? (
                  <section aria-label="Message search results" className="space-y-1">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                        Message Matches
                      </span>
                      <span className="text-[10px] text-kumi-fg-muted">
                        {messageSearchHits.length}
                      </span>
                    </div>
                    {messageSearchHits.length === 0 ? (
                      <p className="px-2 py-1.5 text-[11px] text-kumi-fg-muted">
                        No messages match &ldquo;{searchQuery.trim()}&rdquo;.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {messageSearchHits.map((hit) => {
                          const ch = channels.find((c) => c.id === hit.channelId)
                          const qLower = searchQuery.trim().toLowerCase()
                          const matchedReply = (hit.replies ?? []).find((r) =>
                            r.body.toLowerCase().includes(qLower)
                          )
                          return (
                            <button
                              key={hit.id}
                              type="button"
                              onClick={() =>
                                jumpToMessage(hit.channelId, hit.id, {
                                  openThread: Boolean(matchedReply)
                                })
                              }
                              className="rounded-kumi-md border border-kumi-border/70 bg-kumi-surface px-2.5 py-1.5 text-start transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover"
                            >
                              <div className="flex items-center justify-between gap-1 text-[10.5px]">
                                <span className="truncate font-semibold text-kumi-ring">
                                  {ch?.kind === 'dm' ? ch.name : `#${ch?.name ?? hit.channelId}`}
                                </span>
                                <span className="flex-shrink-0 text-kumi-fg-muted">
                                  {formatChatTimestamp(hit.createdAt)}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-kumi-fg">
                                <span className="truncate">
                                  {matchedReply ? matchedReply.authorName : hit.authorName}
                                </span>
                                {matchedReply ? (
                                  <span className="flex-shrink-0 rounded bg-kumi-ring/12 px-1 py-px text-[9.5px] font-medium text-kumi-ring">
                                    Thread reply
                                  </span>
                                ) : null}
                              </div>
                              <div className="line-clamp-2 text-[11px] text-kumi-fg-muted">
                                {matchedReply ? matchedReply.body : hit.body}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </section>
                ) : null}

                {/* Channels List */}
                <section aria-label="Channels">
                  <div className="mb-1 flex items-center justify-between px-1">
                    <span className="text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                      Channels
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCreateDialogError(null)
                        setCreateDialog({
                          kind: 'channel',
                          name: '',
                          description: '',
                          topic: ''
                        })
                      }}
                      title="Create channel"
                      aria-label="Create channel"
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                    >
                      <Plus size={12} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {filteredChannels.map((ch) => {
                      const selected = ch.id === activeChannel?.id
                      const unread = unreadByChannel[ch.id] ?? 0
                      const typingCount = (typingByChannel[ch.id] ?? []).length
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => selectChannel(ch.id)}
                          className={`flex items-center justify-between gap-2 rounded-kumi-md px-2.5 py-1.5 text-start transition-colors ${
                            selected
                              ? 'bg-kumi-ring/12 font-semibold text-kumi-fg'
                              : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Hash
                              size={13}
                              aria-hidden="true"
                              className={selected ? 'text-kumi-ring' : 'text-kumi-fg-muted'}
                            />
                            <span className="truncate text-xs">{ch.name}</span>
                          </span>
                          <span className="flex flex-shrink-0 items-center gap-1">
                            {typingCount > 0 ? (
                              <span className="text-[10px] font-medium text-kumi-ring">
                                typing…
                              </span>
                            ) : null}
                            {unread > 0 ? (
                              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-kumi-ring px-1 text-[10px] font-semibold text-kumi-accent-fg">
                                {unread}
                              </span>
                            ) : null}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </section>

                {/* Direct Messages List */}
                <section aria-label="Direct messages">
                  <div className="mb-1 flex items-center justify-between px-1">
                    <span className="text-[10.5px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                      Direct Messages
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCreateDialogError(null)
                        setCreateDialog({
                          kind: 'dm',
                          name: '',
                          description: '',
                          topic: ''
                        })
                      }}
                      title="New direct message"
                      aria-label="New direct message"
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                    >
                      <Plus size={12} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {filteredDms.map((dm) => {
                      const selected = dm.id === activeChannel?.id
                      const unread = unreadByChannel[dm.id] ?? 0
                      const online = isDmOnline(dm)
                      const dmColor = resolveMemberColor(dm.name)
                      return (
                        <button
                          key={dm.id}
                          type="button"
                          onClick={() => selectChannel(dm.id)}
                          className={`flex items-center justify-between gap-2 rounded-kumi-md px-2 py-1.5 text-start transition-colors ${
                            selected
                              ? 'bg-kumi-ring/12 font-semibold text-kumi-fg'
                              : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              style={getTintedAvatarStyle(dmColor)}
                              className="relative inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-md border text-[10px] font-semibold"
                            >
                              {deriveInitials(dm.name)}
                              <span
                                title={online ? 'Online' : 'Offline'}
                                className={`absolute -end-0.5 -bottom-0.5 h-2 w-2 rounded-full ring-2 ring-kumi-surface ${
                                  online ? 'bg-kumi-success' : 'bg-kumi-fg-muted/45'
                                }`}
                              />
                            </span>
                            <span className="truncate text-xs">{dm.name}</span>
                          </span>
                          {unread > 0 ? (
                            <span className="inline-flex h-4 min-w-4 flex-shrink-0 items-center justify-center rounded-full bg-kumi-ring px-1 text-[10px] font-semibold text-kumi-accent-fg">
                              {unread}
                            </span>
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                </section>
              </div>
            )}
          </WorkbenchSidebar>
        }
      >
        <WorkbenchCanvas className="flex flex-col overflow-hidden">
          {/* Chat Top Header */}
          <header className="flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSidebarOpen((prev) => !prev)}
                aria-label={sidebarOpen ? 'Hide channel list' : 'Show channel list'}
                title={sidebarOpen ? 'Hide channel list' : 'Show channel list'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <PanelLeft size={14} aria-hidden="true" />
              </button>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {railSection === 'files' ? (
                    <span className="truncate text-xs font-semibold text-kumi-fg">
                      Shared Workspace Files
                    </span>
                  ) : activeChannel ? (
                    <>
                      <span className="inline-flex items-center gap-1 truncate text-xs font-semibold text-kumi-fg">
                        {activeChannel.kind === 'channel' ? (
                          <Hash size={13} aria-hidden="true" className="text-kumi-ring" />
                        ) : null}
                        <span>{activeChannel.name}</span>
                      </span>
                      <span className="hidden items-center gap-1 text-[11px] text-kumi-fg-muted sm:inline-flex">
                        <Users size={11} aria-hidden="true" />
                        <span>{activeChannel.members.length}</span>
                      </span>
                      {activeChannel.topic ? (
                        <span className="hidden max-w-[300px] truncate border-s border-kumi-border ps-2 text-[11px] text-kumi-fg-muted lg:inline">
                          {activeChannel.topic}
                        </span>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex flex-shrink-0 items-center gap-1.5">
              {railSection === 'messages' && activeChannel ? (
                <button
                  type="button"
                  onClick={() =>
                    setRightDrawer((prev) =>
                      prev.kind === 'info' ? { kind: 'closed' } : { kind: 'info' }
                    )
                  }
                  aria-pressed={rightDrawer.kind === 'info'}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2.5 text-[11.5px] font-medium transition-colors ${
                    rightDrawer.kind === 'info'
                      ? 'border-kumi-ring/45 bg-kumi-ring/10 text-kumi-fg'
                      : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  <Info size={12.5} aria-hidden="true" className="text-kumi-ring" />
                  <span className="hidden sm:inline">Channel Info</span>
                  {pinnedChannelMessages.length > 0 ? (
                    <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-kumi-ring/15 px-1 text-[10px] font-semibold text-kumi-ring">
                      {pinnedChannelMessages.length}
                    </span>
                  ) : null}
                </button>
              ) : null}

              <button
                type="button"
                onClick={onOpenPopoutWindow}
                className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/45 hover:bg-kumi-surface-hover"
              >
                <FolderOpen size={12.5} aria-hidden="true" className="text-kumi-ring" />
                <span className="hidden sm:inline">Pinned Files</span>
                {popoutTabCount > 0 ? (
                  <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-kumi-ring/15 px-1 text-[10px] font-semibold text-kumi-ring">
                    {popoutTabCount}
                  </span>
                ) : null}
              </button>

              <AccountStatusButton compact />
            </div>
          </header>

          {railSection === 'files' ? (
            /* Shared Files Gallery */
            <div className="min-h-0 flex-1 overflow-y-auto bg-kumi-surface-subtle/35 p-6">
              <div className="mx-auto max-w-4xl">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-kumi-fg">Workspace & Shared Files</h2>
                    <p className="text-xs text-kumi-fg-muted">
                      Click any document to inspect in Pinned Files without leaving Team Chat.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => attachInputRef.current?.click()}
                    className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs font-medium text-kumi-fg hover:border-kumi-ring/50"
                  >
                    <Paperclip size={12} aria-hidden="true" />
                    <span>Import File</span>
                  </button>
                </div>
                {filteredSharedFiles.length === 0 ? (
                  <div className="rounded-kumi-lg border border-dashed border-kumi-border bg-kumi-surface px-6 py-10 text-center text-xs text-kumi-fg-muted">
                    No files match this filter.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredSharedFiles.map(({ file, sourceLabel }) => (
                      <Content
                        key={file.id}
                        surface="default"
                        shadow="sm"
                        radius="lg"
                        padding="none"
                        scrollable={false}
                        bordered
                        className="transition-all hover:-translate-y-0.5 hover:border-kumi-ring/50"
                      >
                        <button
                          type="button"
                          onClick={() => onPopoutFile(file.id)}
                          className="flex w-full items-start gap-3 p-3.5 text-start"
                        >
                          <span className="mt-0.5 inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-kumi-md bg-kumi-surface-subtle">
                            {renderWorkspaceFileIcon(file.extension, file.editable, 16)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-semibold text-kumi-fg">
                              {file.name}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-kumi-fg-muted">
                              {sourceLabel} · {file.extension.toUpperCase()}
                            </span>
                          </span>
                          <ExternalLink
                            size={12}
                            aria-hidden="true"
                            className="mt-1 flex-shrink-0 text-kumi-fg-muted"
                          />
                        </button>
                      </Content>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Main ChatThread + Optional Slide-In Right Drawer (Thread or Channel Info) */
            <div className="relative flex min-h-0 flex-1 overflow-hidden">
              <div
                ref={threadContainerRef}
                className="relative flex min-w-0 flex-1 flex-col overflow-hidden"
              >
                <ChatThread
                  variant="channel"
                  messages={threadItems}
                  currentUserId={currentUserId}
                  unreadBeforeId={unreadBeforeByChannel[activeChannelId] ?? null}
                  formatDateGroup={formatChatDateGroup}
                  formatTimestamp={formatChatTimestamp}
                  typingUsers={activeTypingUsers}
                  onToggleReaction={handleToggleReaction}
                  onOpenThread={(msg) => setRightDrawer({ kind: 'thread', messageId: msg.id })}
                  onTogglePin={(msg) => handleTogglePin(msg.id)}
                  onEditMessage={handleEditMessage}
                  onDeleteMessage={handleDeleteMessage}
                  canEditMessage={(msg) => msg.isOwn === true}
                  canDeleteMessage={(msg) => msg.isOwn === true}
                  onOpenAttachment={(att) => handleOpenAttachment(att)}
                  composer={
                    <div className="space-y-2">
                      {showWorkspacePicker ? (
                        <div className="rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/90 px-3 py-2 shadow-kumi-sm">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-kumi-fg">
                              Attach Beacon Workspace File
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowWorkspacePicker(false)}
                              aria-label="Close workspace file picker"
                              className="inline-flex h-5 w-5 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-fg"
                            >
                              <X size={11.5} aria-hidden="true" />
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {files.slice(0, 12).map((wf) => (
                              <button
                                key={wf.id}
                                type="button"
                                onClick={() => handleAttachWorkspaceFile(wf)}
                                className="inline-flex items-center gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 py-1 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover"
                              >
                                {renderWorkspaceFileIcon(wf.extension, wf.editable, 12)}
                                <span className="max-w-[160px] truncate">{wf.name}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      <ChatComposer
                        variant="channel"
                        value={composerValue}
                        onValueChange={handleComposerChange}
                        onSubmit={handleSendMessage}
                        placeholder={
                          activeChannel
                            ? activeChannel.kind === 'channel'
                              ? `Message #${activeChannel.name}… Type @ to mention or # for channels`
                              : `Message ${activeChannel.name}…`
                            : 'Message…'
                        }
                        mentions={mentionCandidates}
                        channels={channelCandidates}
                        onAttachFiles={(incoming) => {
                          void handleAttachLocalFiles(incoming)
                        }}
                        pendingAttachments={pendingAttachments}
                        onRemovePendingAttachment={handleRemovePendingAttachment}
                        leadingSlot={
                          <button
                            type="button"
                            onClick={() => setShowWorkspacePicker((prev) => !prev)}
                            title="Attach a Beacon workspace document"
                            aria-label="Attach workspace document"
                            aria-pressed={showWorkspacePicker}
                            className={`inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors ${
                              showWorkspacePicker
                                ? 'bg-kumi-ring/12 text-kumi-ring'
                                : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                            }`}
                          >
                            <FileText size={12.5} aria-hidden="true" />
                            <span className="hidden sm:inline">Workspace Doc</span>
                          </button>
                        }
                      />
                    </div>
                  }
                  labels={{
                    emptyTitle: activeChannel
                      ? activeChannel.kind === 'channel'
                        ? `Welcome to #${activeChannel.name}`
                        : `Conversation with ${activeChannel.name}`
                      : 'No messages yet',
                    emptyDescription: activeChannel?.description || 'Start the conversation below.'
                  }}
                  className="h-full"
                />
              </div>

              {/* Right Drawer: Threaded Replies OR Editable Channel Info */}
              {rightDrawer.kind === 'thread' && threadParentMessage ? (
                <Content
                  surface="default"
                  bordered={false}
                  scrollable={false}
                  classNames={{ header: 'h-12 py-0 px-3.5' }}
                  className="flex h-full w-80 flex-shrink-0 flex-col border-s border-kumi-border sm:w-96 max-lg:absolute max-lg:inset-y-0 max-lg:end-0 max-lg:z-20 max-lg:shadow-kumi-lg"
                  header={
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-kumi-fg">Thread</span>
                          <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-kumi-fg-muted">
                            {(threadParentMessage.replies ?? []).length}{' '}
                            {(threadParentMessage.replies ?? []).length === 1 ? 'reply' : 'replies'}
                          </span>
                        </div>
                        <div className="truncate text-[10.5px] text-kumi-fg-muted">
                          {activeChannel?.kind === 'channel'
                            ? `#${activeChannel.name}`
                            : (activeChannel?.name ?? '')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRightDrawer({ kind: 'closed' })}
                        aria-label="Close thread drawer"
                        className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                      >
                        <X size={13.5} aria-hidden="true" />
                      </button>
                    </div>
                  }
                >
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    {/* Parent Message Header Card */}
                    <div className="flex-shrink-0 border-b border-kumi-border/80 bg-kumi-surface-subtle/35 p-3.5">
                      <div className="flex items-center gap-2">
                        <span
                          style={getTintedAvatarStyle(
                            resolveMemberColor(threadParentMessage.authorName)
                          )}
                          className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-md border text-[10px] font-semibold"
                        >
                          {(
                            threadParentMessage.authorInitials ||
                            deriveInitials(threadParentMessage.authorName)
                          ).slice(0, 2)}
                        </span>
                        <span className="truncate text-xs font-semibold text-kumi-fg">
                          {threadParentMessage.authorName}
                        </span>
                        <span className="ms-auto text-[10.5px] tabular-nums text-kumi-fg-muted">
                          {formatChatTimestamp(threadParentMessage.createdAt)}
                        </span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-kumi-fg">
                        {renderInlineChatTokens(threadParentMessage.body)}
                      </p>
                    </div>

                    {/* Unified Replies Feed with @mention/#channel tokens, tinted avatars, and auto-scroll */}
                    <div className="min-h-0 flex-1 overflow-hidden">
                      <ChatThread
                        variant="comments"
                        composer={false}
                        messages={threadReplyItems}
                        currentUserId={currentUserId}
                        formatTimestamp={formatChatTimestamp}
                        groupConsecutive={false}
                        labels={{
                          commentsFeedLabel: 'Thread replies',
                          emptyCommentsTitle: 'No replies yet',
                          emptyCommentsDescription:
                            'Start a focused side discussion on this message below.'
                        }}
                        className="h-full"
                      />
                    </div>

                    {/* Live Reply Composer */}
                    <div className="flex-shrink-0 border-t border-kumi-border p-3">
                      <ChatComposer
                        variant="comments"
                        value={replyDraft}
                        onValueChange={setReplyDraft}
                        onSubmit={handleSendReply}
                        placeholder="Reply in thread… Type @ or #"
                        mentions={mentionCandidates}
                        channels={channelCandidates}
                      />
                    </div>
                  </div>
                </Content>
              ) : rightDrawer.kind === 'info' && activeChannel ? (
                <Content
                  surface="default"
                  bordered={false}
                  scrollable
                  classNames={{ header: 'h-12 py-0 px-3.5' }}
                  className="h-full w-80 flex-shrink-0 border-s border-kumi-border sm:w-96 max-lg:absolute max-lg:inset-y-0 max-lg:end-0 max-lg:z-20 max-lg:shadow-kumi-lg"
                  header={
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-kumi-fg">
                          {activeChannel.kind === 'channel' ? 'Channel Info' : 'Conversation Info'}
                        </div>
                        <div className="truncate text-[10.5px] text-kumi-fg-muted">
                          {activeChannel.kind === 'channel'
                            ? `#${activeChannel.name}`
                            : activeChannel.name}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRightDrawer({ kind: 'closed' })}
                        aria-label="Close channel info"
                        className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                      >
                        <X size={13.5} aria-hidden="true" />
                      </button>
                    </div>
                  }
                >
                  <div className="space-y-5 p-3.5 text-xs">
                    {/* Editable Channel Topic */}
                    <section className="space-y-1.5">
                      <label htmlFor="ch-topic-input" className="block font-semibold text-kumi-fg">
                        Channel Topic
                      </label>
                      <input
                        id="ch-topic-input"
                        type="text"
                        value={topicDraft}
                        onChange={(event) => {
                          setTopicDraft(event.target.value)
                          setChannelInfoSaved(false)
                        }}
                        placeholder="Add a topic for this channel…"
                        className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg outline-none focus:border-kumi-ring"
                      />
                      {activeChannel.description ? (
                        <p className="text-[11px] leading-relaxed text-kumi-fg-muted">
                          {activeChannel.description}
                        </p>
                      ) : null}
                    </section>

                    {/* Editable Shared Channel Notes */}
                    <section className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-kumi-fg">Shared Channel Notes</span>
                        <button
                          type="button"
                          onClick={handleCopyChannelNote}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                        >
                          {copiedNote ? (
                            <>
                              <Check size={11} aria-hidden="true" className="text-kumi-success" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy size={11} aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      <input
                        type="text"
                        value={noteTitleDraft}
                        onChange={(event) => {
                          setNoteTitleDraft(event.target.value)
                          setChannelInfoSaved(false)
                        }}
                        aria-label="Channel notes title"
                        placeholder="Note title…"
                        className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-xs font-medium text-kumi-fg outline-none focus:border-kumi-ring"
                      />
                      <textarea
                        rows={4}
                        value={noteBodyDraft}
                        onChange={(event) => {
                          setNoteBodyDraft(event.target.value)
                          setChannelInfoSaved(false)
                        }}
                        aria-label="Shared channel notes"
                        placeholder="Add shared bullet points, links, or checklists (one item per line)…"
                        className="w-full resize-y rounded-kumi-md border border-kumi-border bg-kumi-surface p-2 text-xs leading-relaxed text-kumi-fg outline-none focus:border-kumi-ring"
                      />
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          disabled={savingChannelInfo || !channelInfoDirty}
                          onClick={() => {
                            void handleSaveChannelInfo()
                          }}
                          className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 text-[11.5px] font-medium text-kumi-accent-fg transition-opacity hover:opacity-92 disabled:cursor-not-allowed disabled:border disabled:border-kumi-border disabled:bg-kumi-surface-subtle disabled:text-kumi-fg-muted"
                        >
                          <Check size={12} aria-hidden="true" />
                          <span>{savingChannelInfo ? 'Saving…' : 'Save Topic & Notes'}</span>
                        </button>
                        {channelInfoSaved ? (
                          <span
                            role="status"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-kumi-success"
                          >
                            <Check size={11.5} aria-hidden="true" />
                            <span>Saved</span>
                          </span>
                        ) : null}
                      </div>
                    </section>

                    {/* Pinned Messages */}
                    <section className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-kumi-fg">Pinned Messages</span>
                        <span className="text-[10.5px] text-kumi-fg-muted">
                          {pinnedChannelMessages.length}
                        </span>
                      </div>
                      {pinnedChannelMessages.length === 0 ? (
                        <p className="rounded-kumi-md border border-dashed border-kumi-border px-3 py-2.5 text-[11px] text-kumi-fg-muted">
                          No pinned messages yet. Use a message&apos;s menu to pin key decisions.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {pinnedChannelMessages.map((msg) => (
                            <div
                              key={msg.id}
                              className="group rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/40 p-2.5"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <button
                                  type="button"
                                  onClick={() => jumpToMessage(msg.channelId, msg.id)}
                                  className="min-w-0 flex-1 text-start"
                                >
                                  <div className="flex items-center gap-1.5 text-[10.5px]">
                                    <Pin
                                      size={10.5}
                                      aria-hidden="true"
                                      className="text-kumi-ring"
                                    />
                                    <span className="font-semibold text-kumi-fg">
                                      {msg.authorName}
                                    </span>
                                    <span className="tabular-nums text-kumi-fg-muted">
                                      {formatChatTimestamp(msg.createdAt)}
                                    </span>
                                  </div>
                                  <p className="mt-1 line-clamp-2 text-[11.5px] text-kumi-fg-muted group-hover:text-kumi-fg">
                                    {msg.body}
                                  </p>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleTogglePin(msg.id)}
                                  aria-label="Unpin message"
                                  title="Unpin"
                                  className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface hover:text-kumi-fg"
                                >
                                  <PinOff size={11.5} aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Shared Files in this Channel */}
                    <section className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-kumi-fg">Shared Files</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => attachInputRef.current?.click()}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-kumi-ring hover:bg-kumi-ring/10"
                          >
                            <Paperclip size={11} aria-hidden="true" />
                            <span>Local</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowWorkspacePicker(true)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-kumi-ring hover:bg-kumi-ring/10"
                          >
                            <FileText size={11} aria-hidden="true" />
                            <span>Docs</span>
                          </button>
                        </div>
                      </div>
                      {sharedChannelFiles.length === 0 ? (
                        <p className="rounded-kumi-md border border-dashed border-kumi-border px-3 py-2.5 text-[11px] text-kumi-fg-muted">
                          Attach a local file or workspace doc to share it in this channel.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {sharedChannelFiles.map(({ attachment }) => (
                            <button
                              key={attachment.id}
                              type="button"
                              onClick={() => handleOpenAttachment(attachment)}
                              className="flex w-full items-center gap-2.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-2 text-start transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover"
                            >
                              <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded bg-kumi-surface-subtle">
                                {attachment.icon ?? <FileText size={14} aria-hidden="true" />}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[11.5px] font-medium text-kumi-fg">
                                  {attachment.name}
                                </span>
                                <span className="block text-[10px] text-kumi-fg-muted">
                                  {attachment.meta ?? 'Open in Pinned Files'}
                                </span>
                              </span>
                              <ExternalLink
                                size={11.5}
                                aria-hidden="true"
                                className="flex-shrink-0 text-kumi-fg-muted"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Channel Members */}
                    <section className="space-y-1.5">
                      <span className="block font-semibold text-kumi-fg">
                        Members ({activeChannel.members.length})
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {activeChannel.members.map((memberName) => {
                          const online = onlineNamesSet.has(memberName.toLowerCase())
                          return (
                            <span
                              key={memberName}
                              className="inline-flex items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface-subtle/60 px-2.5 py-0.5 text-[11px] text-kumi-fg"
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  online ? 'bg-kumi-success' : 'bg-kumi-fg-muted/40'
                                }`}
                                aria-hidden="true"
                              />
                              <span>{memberName}</span>
                            </span>
                          )
                        })}
                      </div>
                    </section>
                  </div>
                </Content>
              ) : null}
            </div>
          )}
        </WorkbenchCanvas>
      </SidebarWorkbench>

      {/* Create Channel / New DM Modal */}
      {createDialog ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="chat-create-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setCreateDialog(null)
              setCreateDialogError(null)
            }
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void handleCreateChannelOrDm()
            }}
            className="w-full max-w-md overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface shadow-kumi-lg"
          >
            <div className="flex items-center justify-between border-b border-kumi-border px-4 py-3">
              <h2 id="chat-create-dialog-title" className="text-sm font-semibold text-kumi-fg">
                {createDialog.kind === 'channel' ? 'Create Channel' : 'New Direct Message'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setCreateDialog(null)
                  setCreateDialogError(null)
                }}
                aria-label="Close modal"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3.5 p-4 text-xs">
              {createDialogError ? (
                <div
                  role="alert"
                  className="rounded-kumi-md border border-kumi-danger/35 bg-kumi-danger/10 px-3 py-2 text-[11.5px] font-medium text-kumi-danger"
                >
                  {createDialogError}
                </div>
              ) : null}

              <div className="space-y-1">
                <label htmlFor="chat-new-name" className="block font-medium text-kumi-fg">
                  {createDialog.kind === 'channel' ? 'Channel Name' : 'Teammate Name'}
                </label>
                {createDialog.kind === 'channel' ? (
                  <div className="relative flex items-center">
                    <Hash
                      size={12.5}
                      aria-hidden="true"
                      className="pointer-events-none absolute start-2.5 text-kumi-fg-muted"
                    />
                    <input
                      id="chat-new-name"
                      type="text"
                      autoFocus
                      value={createDialog.name}
                      onChange={(event) => {
                        if (createDialogError) setCreateDialogError(null)
                        setCreateDialog((prev) =>
                          prev ? { ...prev, name: event.target.value } : null
                        )
                      }}
                      placeholder="e.g. billing-ops"
                      className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-2.5 text-xs text-kumi-fg outline-none focus:border-kumi-ring"
                    />
                  </div>
                ) : (
                  <input
                    id="chat-new-name"
                    type="text"
                    autoFocus
                    value={createDialog.name}
                    onChange={(event) => {
                      if (createDialogError) setCreateDialogError(null)
                      setCreateDialog((prev) =>
                        prev ? { ...prev, name: event.target.value } : null
                      )
                    }}
                    placeholder="e.g. Priya Nair (Infra)"
                    className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg outline-none focus:border-kumi-ring"
                  />
                )}
              </div>

              {createDialog.kind === 'channel' ? (
                <>
                  <div className="space-y-1">
                    <label htmlFor="chat-new-desc" className="block font-medium text-kumi-fg">
                      Description
                    </label>
                    <input
                      id="chat-new-desc"
                      type="text"
                      value={createDialog.description}
                      onChange={(event) =>
                        setCreateDialog((prev) =>
                          prev ? { ...prev, description: event.target.value } : null
                        )
                      }
                      placeholder="What is this channel used for?"
                      className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg outline-none focus:border-kumi-ring"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="chat-new-topic" className="block font-medium text-kumi-fg">
                      Topic (optional)
                    </label>
                    <input
                      id="chat-new-topic"
                      type="text"
                      value={createDialog.topic}
                      onChange={(event) =>
                        setCreateDialog((prev) =>
                          prev ? { ...prev, topic: event.target.value } : null
                        )
                      }
                      placeholder="Current milestone or status…"
                      className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg outline-none focus:border-kumi-ring"
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-kumi-fg-muted">
                    Quick select teammate
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {BEACON_TEAM_MEMBERS.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => {
                          if (createDialogError) setCreateDialogError(null)
                          setCreateDialog((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  name: `${member.name} (${member.role})`,
                                  topic: `${member.role} sync`
                                }
                              : null
                          )
                        }}
                        className="inline-flex items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 py-1 text-[11px] font-medium text-kumi-fg hover:border-kumi-ring/50"
                      >
                        <span
                          style={getTintedAvatarStyle(member.color)}
                          className="inline-flex h-4.5 w-4.5 items-center justify-center rounded border text-[9px] font-semibold"
                        >
                          {member.initials}
                        </span>
                        <span>{member.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-kumi-border bg-kumi-surface-subtle/40 px-4 py-2.5">
              <button
                type="button"
                onClick={() => {
                  setCreateDialog(null)
                  setCreateDialogError(null)
                }}
                className="inline-flex h-7 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg-muted hover:text-kumi-fg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!createDialog.name.trim()}
                className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 text-xs font-medium text-kumi-accent-fg transition-opacity hover:opacity-92 disabled:cursor-not-allowed disabled:border disabled:border-kumi-border disabled:bg-kumi-surface-subtle disabled:text-kumi-fg-muted"
              >
                <Plus size={12} aria-hidden="true" />
                <span>{createDialog.kind === 'channel' ? 'Create Channel' : 'Start Chat'}</span>
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  )
}
