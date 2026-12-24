// Route #/im: Team Chat — WeChat/WeCom-style desktop messenger with independent floating multi-tab file sub-window and resizable floating group note card (playground-only).
import { Content, type ContentMenuItem } from '@jeryfan/kumi/content'
import {
  SidebarWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  type WorkbenchRailItem
} from '@jeryfan/kumi/workbench'
import {
  Check,
  Copy,
  ExternalLink,
  FolderOpen,
  MessageSquare,
  PanelLeft,
  Paperclip,
  PictureInPicture2,
  Pin,
  RotateCcw,
  Search,
  Send,
  StickyNote,
  Users,
  X
} from 'lucide-react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode
} from 'react'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { subscribeOwnedCollection, writeOwnedDocument } from '../firebase.js'
import { useStudioSettings } from '../studioSettings.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import { usePlaygroundWorkspace } from '../workspaceContext.js'
import { renderWorkspaceFileIcon, type WorkspaceFile } from '../workspaceFiles.js'

type ChatRailSection = 'messages' | 'files'

interface ChatMessage {
  readonly id: string
  readonly sender: string
  readonly initials: string
  readonly role: string
  readonly time: string
  readonly text: string
  readonly isMe?: boolean
  readonly attachmentFileId?: string
  readonly attachmentMeta?: string
}

interface ChatChannel {
  readonly id: string
  readonly name: string
  readonly subtitle: string
  readonly members: number
  readonly unread: number
  readonly avatarTint: string
  readonly pinnedNoteTitle: string
  readonly pinnedNoteLines: readonly string[]
  readonly messages: readonly ChatMessage[]
}

const INITIAL_CHANNELS: readonly ChatChannel[] = [
  {
    id: 'release-room',
    name: 'Core Release Room',
    subtitle: 'Product & Engineering · 8',
    members: 8,
    unread: 2,
    avatarTint: 'bg-kumi-ring/18 text-kumi-ring',
    pinnedNoteTitle: 'Release Checklist',
    pinnedNoteLines: [
      'Review kumi-deck.pptx before 16:00 sync.',
      'Verify Q2 gzip budgets in bundle-budgets.xlsx.',
      'Sign off on kumi-spec.pdf.'
    ],
    messages: [
      {
        id: 'm-1',
        sender: 'Lin Chen',
        initials: 'LC',
        role: 'Product Lead',
        time: '10:12',
        text: 'Uploaded the updated deck for this afternoon.'
      },
      {
        id: 'm-2',
        sender: 'Lin Chen',
        initials: 'LC',
        role: 'Product Lead',
        time: '10:12',
        text: 'Latest slides:',
        attachmentFileId: 'file-kumi-deck',
        attachmentMeta: 'PPTX · 4 slides'
      },
      {
        id: 'm-3',
        sender: 'Maya Zhou',
        initials: 'MZ',
        role: 'Engineering',
        time: '10:18',
        text: 'Budget numbers for Q2:',
        attachmentFileId: 'file-bundle-budgets',
        attachmentMeta: 'XLSX · 2 sheets'
      },
      {
        id: 'm-4',
        sender: 'Maya Zhou',
        initials: 'MZ',
        role: 'Engineering',
        time: '10:19',
        text: 'Spec PDF:',
        attachmentFileId: 'file-kumi-spec',
        attachmentMeta: 'PDF'
      }
    ]
  },
  {
    id: 'design-review',
    name: 'Design & Experience',
    subtitle: 'Design Systems · 5',
    members: 5,
    unread: 1,
    avatarTint: 'bg-kumi-info/18 text-kumi-info',
    pinnedNoteTitle: 'Review Notes',
    pinnedNoteLines: [
      'Check surface contrast in dark mode.',
      'Confirm focus ring balance across panels.'
    ],
    messages: [
      {
        id: 'd-1',
        sender: 'Sora Takahashi',
        initials: 'ST',
        role: 'Staff Designer',
        time: '09:40',
        text: 'Updated topology diagram:',
        attachmentFileId: 'file-layout-diagram',
        attachmentMeta: 'SVG'
      },
      {
        id: 'd-2',
        sender: 'Sora Takahashi',
        initials: 'ST',
        role: 'Staff Designer',
        time: '09:42',
        text: 'Design spec:',
        attachmentFileId: 'file-design-spec',
        attachmentMeta: 'Markdown'
      }
    ]
  },
  {
    id: 'legal-partner',
    name: 'Partner & Delivery',
    subtitle: 'Legal & Ops · 4',
    members: 4,
    unread: 0,
    avatarTint: 'bg-kumi-warning/18 text-kumi-warning',
    pinnedNoteTitle: 'Sign-off',
    pinnedNoteLines: [
      'Finalize memo formatting before handoff.',
      'Confirm release-bundle.zip contents.'
    ],
    messages: [
      {
        id: 'l-1',
        sender: 'Alex Rivera',
        initials: 'AR',
        role: 'Operations',
        time: 'Yesterday',
        text: 'Memo draft for review:',
        attachmentFileId: 'file-design-memo',
        attachmentMeta: 'DOCX'
      },
      {
        id: 'l-2',
        sender: 'Alex Rivera',
        initials: 'AR',
        role: 'Operations',
        time: 'Yesterday',
        text: 'Release archive:',
        attachmentFileId: 'file-release-bundle',
        attachmentMeta: 'ZIP · 3 files'
      }
    ]
  },
  {
    id: 'file-transfer',
    name: 'File Transfer',
    subtitle: 'Personal sync',
    members: 1,
    unread: 0,
    avatarTint: 'bg-kumi-success/18 text-kumi-success',
    pinnedNoteTitle: 'Scratchpad',
    pinnedNoteLines: ['Drop local files with the paperclip button.'],
    messages: [
      {
        id: 'f-1',
        sender: 'You',
        initials: 'ME',
        role: 'Personal',
        time: '08:55',
        isMe: true,
        text: 'Q1–Q2 roadmap backup.',
        attachmentFileId: 'file-product-roadmap',
        attachmentMeta: 'Markdown'
      }
    ]
  }
]

interface StoredChatMessage {
  readonly id: string
  readonly ownerId: string
  readonly channelId: string
  readonly authorName: string
  readonly authorInitials?: string
  readonly body: string
  readonly attachmentId?: string
  readonly createdAt: string
}

export function TeamChatApp(): ReactNode {
  const { user } = useWorkspaceAuth()
  const { settings } = useStudioSettings()
  const { files, filesById, popoutTabCount, onImportFiles, onPopoutFile, onOpenPopoutWindow } =
    usePlaygroundWorkspace()
  const search = useSearch({ from: '/im' })
  const navigate = useNavigate({ from: '/im' })
  const railSection: ChatRailSection = search.view ?? 'messages'
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [channels, setChannels] = useState<readonly ChatChannel[]>(INITIAL_CHANNELS)
  const activeChannelId =
    search.channel && channels.some((c) => c.id === search.channel)
      ? search.channel
      : 'release-room'
  const [channelFilter, setChannelFilter] = useState('')
  const [draftText, setDraftText] = useState('')
  const [showGroupNote, setShowGroupNote] = useState(true)
  const [noteCardWidth, setNoteCardWidth] = useState(280)
  const [copiedNote, setCopiedNote] = useState(false)
  const attachInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!user) return
    return subscribeOwnedCollection<StoredChatMessage>(
      'chat_messages',
      user.uid,
      (docs) => {
        if (docs.length === 0) return
        const sorted = docs.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
        setChannels((prev) =>
          prev.map((ch) => {
            const incoming = sorted.filter((d) => d.channelId === ch.id)
            if (incoming.length === 0) return ch
            const existingIds = new Set(ch.messages.map((m) => m.id))
            const appended: ChatMessage[] = []
            for (const doc of incoming) {
              if (existingIds.has(doc.id)) continue
              const dt = new Date(doc.createdAt)
              const time = Number.isNaN(dt.getTime())
                ? 'Now'
                : `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
              appended.push({
                id: doc.id,
                sender: doc.authorName || 'You',
                initials: (doc.authorInitials || 'ME').slice(0, 2).toUpperCase(),
                role: 'Member',
                time,
                text: doc.body,
                isMe: true,
                attachmentFileId: doc.attachmentId
              })
            }
            return appended.length > 0 ? { ...ch, messages: [...ch.messages, ...appended] } : ch
          })
        )
      },
      () => {
        // Why: subscribeOwnedCollection logs structured errors; keep local chat usable.
      }
    )
  }, [user])

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) ?? channels[0],
    [activeChannelId, channels]
  )

  const totalUnread = useMemo(() => channels.reduce((sum, ch) => sum + ch.unread, 0), [channels])

  const filteredChannels = useMemo(() => {
    const q = channelFilter.trim().toLowerCase()
    if (!q) return channels
    return channels.filter(
      (ch) => ch.name.toLowerCase().includes(q) || ch.subtitle.toLowerCase().includes(q)
    )
  }, [channelFilter, channels])

  const sharedChatFiles = useMemo(() => {
    const seen = new Set<string>()
    const result: Array<{ readonly file: WorkspaceFile; readonly channelName: string }> = []
    for (const ch of channels) {
      for (const msg of ch.messages) {
        if (!msg.attachmentFileId || seen.has(msg.attachmentFileId)) continue
        const file = filesById.get(msg.attachmentFileId)
        if (file) {
          seen.add(file.id)
          result.push({ file, channelName: ch.name })
        }
      }
    }
    for (const f of files) {
      if (f.folder === 'imported' && !seen.has(f.id)) {
        seen.add(f.id)
        result.push({ file: f, channelName: 'Imported' })
      }
    }
    return result
  }, [channels, files, filesById])

  const selectChannel = useCallback(
    (channelId: string) => {
      void navigate({
        search: {
          channel: channelId === 'release-room' ? undefined : channelId,
          view: undefined
        },
        replace: true
      })
      setChannels((prev) =>
        prev.map((ch) => (ch.id === channelId && ch.unread > 0 ? { ...ch, unread: 0 } : ch))
      )
    },
    [navigate]
  )

  const handleSendMessage = useCallback(
    (event: FormEvent) => {
      event.preventDefault()
      const text = draftText.trim()
      if (!text || !activeChannel) return
      const now = new Date()
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      const authorName = user?.displayName || 'You'
      const authorInitials =
        authorName
          .split(/\s+/)
          .map((p) => p[0] ?? '')
          .join('')
          .slice(0, 2)
          .toUpperCase() || 'ME'
      const nextMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        sender: authorName,
        initials: authorInitials,
        role: 'Member',
        time,
        text,
        isMe: true
      }
      setChannels((prev) =>
        prev.map((ch) =>
          ch.id === activeChannel.id ? { ...ch, messages: [...ch.messages, nextMsg] } : ch
        )
      )
      setDraftText('')
      if (user) {
        void writeOwnedDocument('chat_messages', nextMsg.id, user.uid, {
          channelId: activeChannel.id,
          authorName,
          authorInitials,
          body: text,
          replies: [],
          reactions: [],
          createdAt: now.toISOString()
        }).catch(() => {
          // Why: writeOwnedDocument logs structured Firestore errors.
        })
      }
    },
    [activeChannel, draftText, user]
  )

  const handleAttachFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const list = event.target.files
      if (!list || list.length === 0 || !activeChannel) return
      const added = await onImportFiles(Array.from(list))
      event.target.value = ''
      if (added.length === 0) return

      const now = new Date()
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      const authorName = user?.displayName || 'You'
      const authorInitials = authorName.slice(0, 2).toUpperCase() || 'ME'
      const newMessages: ChatMessage[] = added.map((file, idx) => ({
        id: `attach-${Date.now()}-${idx}`,
        sender: authorName,
        initials: authorInitials,
        role: 'Member',
        time,
        isMe: true,
        text: `Shared ${file.name}.`,
        attachmentFileId: file.id,
        attachmentMeta: file.extension.toUpperCase() || 'FILE'
      }))

      setChannels((prev) =>
        prev.map((ch) =>
          ch.id === activeChannel.id ? { ...ch, messages: [...ch.messages, ...newMessages] } : ch
        )
      )
      if (user) {
        for (const msg of newMessages) {
          void writeOwnedDocument('chat_messages', msg.id, user.uid, {
            channelId: activeChannel.id,
            authorName,
            authorInitials,
            body: msg.text,
            ...(msg.attachmentFileId ? { attachmentId: msg.attachmentFileId } : {}),
            replies: [],
            reactions: [],
            createdAt: now.toISOString()
          }).catch(() => {
            // Why: writeOwnedDocument logs structured Firestore errors.
          })
        }
      }
    },
    [activeChannel, onImportFiles, user]
  )

  const handleCopyGroupNote = useCallback(() => {
    if (!activeChannel) return
    const summary = `${activeChannel.pinnedNoteTitle}\n${activeChannel.pinnedNoteLines.map((l) => `- ${l}`).join('\n')}`
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(summary).catch(() => {
        // Why: clipboard API may be restricted in non-secure or background contexts.
      })
    }
    setCopiedNote(true)
    window.setTimeout(() => setCopiedNote(false), 1600)
  }, [activeChannel])

  const groupNoteContextMenu = useMemo<readonly ContentMenuItem[]>(
    () => [
      {
        id: 'copy-summary',
        label: 'Copy Group Note',
        icon: <Copy size={13} />,
        onSelect: handleCopyGroupNote
      },
      {
        id: 'open-subwindow',
        label: 'Open Multi-Tab Sub-Window',
        icon: <PictureInPicture2 size={13} />,
        onSelect: onOpenPopoutWindow
      },
      { type: 'separator', id: 'sep-note' },
      {
        id: 'reset-width',
        label: 'Reset Card Width',
        icon: <RotateCcw size={13} />,
        onSelect: () => setNoteCardWidth(280)
      },
      {
        id: 'hide-note',
        label: 'Hide Floating Note',
        icon: <X size={13} />,
        onSelect: () => setShowGroupNote(false)
      }
    ],
    [handleCopyGroupNote, onOpenPopoutWindow]
  )

  const railItems = useMemo<readonly WorkbenchRailItem[]>(
    () => [
      {
        id: 'messages',
        label: 'Messages',
        icon: <MessageSquare size={16} />,
        badge: totalUnread > 0 ? totalUnread : undefined
      },
      {
        id: 'files',
        label: 'Shared Files',
        icon: <FolderOpen size={16} />
      }
    ],
    [totalUnread]
  )

  return (
    <div className="h-full w-full overflow-hidden">
      <input
        ref={attachInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          void handleAttachFile(event)
        }}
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
            defaultWidth={260}
            minWidth={210}
            maxWidth={340}
            ariaLabel="Conversations"
            header={
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-kumi-fg">
                    {railSection === 'messages' ? 'Messages' : 'Shared Files'}
                  </span>
                  <span className="text-[10.5px] font-medium text-kumi-fg-muted">
                    {railSection === 'messages'
                      ? `${channels.length} chats`
                      : `${sharedChatFiles.length} files`}
                  </span>
                </div>
                <div className="relative">
                  <Search
                    size={12}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 start-2.5 -translate-y-1/2 text-kumi-fg-muted"
                  />
                  <input
                    type="text"
                    value={channelFilter}
                    onChange={(event) => setChannelFilter(event.target.value)}
                    placeholder="Search chats…"
                    aria-label="Search conversations"
                    className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-2 text-xs text-kumi-fg outline-none transition-[border-color,box-shadow] placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
                  />
                </div>
              </div>
            }
          >
            <div className="flex flex-col gap-1">
              {filteredChannels.map((ch) => {
                const selected = railSection === 'messages' && ch.id === activeChannel?.id
                const lastMsg = ch.messages[ch.messages.length - 1]
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => selectChannel(ch.id)}
                    className={`flex items-start gap-2.5 rounded-kumi-md px-2.5 py-2 text-start transition-colors ${
                      selected
                        ? 'bg-kumi-ring/12 text-kumi-fg'
                        : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                    }`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${ch.avatarTint}`}
                    >
                      {ch.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold text-kumi-fg">
                          {ch.name}
                        </span>
                        <span className="flex-shrink-0 text-[10px] text-kumi-fg-muted">
                          {lastMsg?.time ?? ''}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] text-kumi-fg-muted">
                          {lastMsg?.text ?? ch.subtitle}
                        </span>
                        {ch.unread > 0 ? (
                          <span className="inline-flex h-4 min-w-4 flex-shrink-0 items-center justify-center rounded-full bg-kumi-ring px-1 text-[10px] font-semibold text-kumi-accent-fg">
                            {ch.unread}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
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
                aria-label={sidebarOpen ? 'Hide chat list' : 'Show chat list'}
                title={sidebarOpen ? 'Hide chat list' : 'Show chat list'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <PanelLeft size={14} />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-xs font-semibold text-kumi-fg">
                    {railSection === 'files'
                      ? 'Shared Files across Chats'
                      : (activeChannel?.name ?? 'Team Chat')}
                  </span>
                  {railSection === 'messages' && activeChannel ? (
                    <span className="hidden items-center gap-1 text-[11px] text-kumi-fg-muted sm:inline-flex">
                      <Users size={11} />
                      {activeChannel.members}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {railSection === 'messages' ? (
                <button
                  type="button"
                  onClick={() => setShowGroupNote((prev) => !prev)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2.5 text-[11.5px] font-medium transition-colors ${
                    showGroupNote
                      ? 'border-kumi-ring/45 bg-kumi-ring/10 text-kumi-fg'
                      : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  <StickyNote size={12} className="text-kumi-ring" />
                  <span className="hidden sm:inline">Group Note</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={onOpenPopoutWindow}
                className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/45 hover:bg-kumi-surface-hover"
              >
                <PictureInPicture2 size={12} className="text-kumi-ring" />
                <span>Sub-Window</span>
                {popoutTabCount > 0 ? (
                  <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-kumi-ring/15 px-1 text-[10px] font-semibold text-kumi-ring">
                    {popoutTabCount}
                  </span>
                ) : null}
              </button>
              <AccountStatusButton />
            </div>
          </header>

          {railSection === 'files' ? (
            /* Shared Files Gallery */
            <div className="min-h-0 flex-1 overflow-y-auto bg-kumi-surface-subtle/40 p-6">
              <div className="mx-auto max-w-4xl">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-kumi-fg">All Shared Files</h2>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {sharedChatFiles.map(({ file, channelName }) => (
                    <Content
                      key={file.id}
                      surface="default"
                      shadow="md"
                      radius="lg"
                      padding="none"
                      scrollable={false}
                      className="border border-kumi-border/80 transition-all hover:-translate-y-0.5 hover:border-kumi-ring/50"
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
                            {channelName} · {file.extension.toUpperCase()}
                          </span>
                        </span>
                        <ExternalLink size={12} className="mt-1 flex-shrink-0 text-kumi-fg-muted" />
                      </button>
                    </Content>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* Active Conversation + Optional Floating Resizable Group Note Card */
            <div className="relative flex min-h-0 flex-1 overflow-hidden bg-kumi-surface-subtle/35">
              {/* Message Thread & Composer */}
              <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
                  {activeChannel?.messages.map((msg) => {
                    const attachedFile = msg.attachmentFileId
                      ? filesById.get(msg.attachmentFileId)
                      : undefined
                    return (
                      <div
                        key={msg.id}
                        className={`flex items-start gap-3 ${msg.isMe ? 'flex-row-reverse' : ''}`}
                      >
                        <span
                          className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                            msg.isMe
                              ? 'bg-kumi-ring text-kumi-accent-fg'
                              : 'border border-kumi-border bg-kumi-surface text-kumi-fg'
                          }`}
                        >
                          {msg.initials}
                        </span>
                        <div
                          className={`flex max-w-[76%] flex-col gap-1.5 ${
                            msg.isMe ? 'items-end' : 'items-start'
                          }`}
                        >
                          <div className="flex items-center gap-2 text-[11px] text-kumi-fg-muted">
                            <span className="font-medium text-kumi-fg">{msg.sender}</span>
                            <span>{msg.time}</span>
                          </div>
                          <div
                            className={`rounded-[12px] px-3.5 py-2.5 text-xs leading-relaxed ${
                              msg.isMe
                                ? 'bg-kumi-accent text-kumi-accent-fg'
                                : 'border border-kumi-border bg-kumi-surface text-kumi-fg shadow-2xs'
                            }`}
                          >
                            {msg.text}
                          </div>

                          {attachedFile ? (
                            <button
                              type="button"
                              onClick={() => onPopoutFile(attachedFile.id)}
                              className="group flex w-72 max-w-full items-center gap-3 rounded-[10px] border border-kumi-border bg-kumi-surface px-3 py-2.5 text-start shadow-kumi-sm transition-all hover:border-kumi-ring/55 hover:shadow-kumi-md"
                            >
                              <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-kumi-md bg-kumi-surface-subtle">
                                {renderWorkspaceFileIcon(
                                  attachedFile.extension,
                                  attachedFile.editable,
                                  17
                                )}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-xs font-semibold text-kumi-fg">
                                  {attachedFile.name}
                                </span>
                                <span className="mt-0.5 block truncate text-[10.5px] text-kumi-fg-muted">
                                  {msg.attachmentMeta ??
                                    `${attachedFile.extension.toUpperCase()} · Open in Sub-Window`}
                                </span>
                              </span>
                              <PictureInPicture2
                                size={13}
                                className="flex-shrink-0 text-kumi-fg-muted transition-colors group-hover:text-kumi-ring"
                              />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* Live Message Composer */}
                <form
                  onSubmit={handleSendMessage}
                  className="flex flex-shrink-0 items-center gap-2 border-t border-kumi-border bg-kumi-surface px-4 py-3"
                >
                  <button
                    type="button"
                    onClick={() => attachInputRef.current?.click()}
                    title="Attach a local file to this chat"
                    aria-label="Attach local file"
                    className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted transition-colors hover:border-kumi-ring/45 hover:text-kumi-fg"
                  >
                    <Paperclip size={14} />
                  </button>
                  <input
                    type="text"
                    value={draftText}
                    onChange={(event) => setDraftText(event.target.value)}
                    placeholder={`Message ${activeChannel?.name ?? 'channel'}…`}
                    aria-label="Write a message"
                    className="h-8 min-w-0 flex-1 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/55 px-3 text-xs text-kumi-fg outline-none transition-[border-color,box-shadow,background-color] placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:bg-kumi-surface focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
                  />
                  <button
                    type="submit"
                    disabled={draftText.trim() === ''}
                    className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 text-xs font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    <Send size={12} />
                    <span>Send</span>
                  </button>
                </form>
              </div>

              {/* Headerless Floating Resizable Group Note Card (<Content shadow="lg" resizable contextMenuItems>) */}
              {showGroupNote && activeChannel ? (
                <div className="hidden h-full flex-shrink-0 p-3.5 lg:flex">
                  <Content
                    surface="default"
                    shadow="lg"
                    radius="lg"
                    bordered
                    padding="md"
                    resizable={['left']}
                    width={noteCardWidth}
                    minWidth={230}
                    maxResizeWidth={400}
                    onWidthChange={setNoteCardWidth}
                    contextMenuItems={groupNoteContextMenu}
                    className="h-full"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-kumi-fg">
                        <Pin size={12} className="text-kumi-ring" />
                        <span>{activeChannel.pinnedNoteTitle}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowGroupNote(false)}
                        aria-label="Hide group note"
                        className="inline-flex h-5 w-5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                      >
                        <X size={12} />
                      </button>
                    </div>

                    <ul className="mt-3 space-y-2.5 text-[11.5px] leading-relaxed text-kumi-fg-muted">
                      {activeChannel.pinnedNoteLines.map((line) => (
                        <li key={line} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-kumi-ring/70" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="mt-4 flex items-center justify-end border-t border-kumi-border/70 pt-3">
                      <button
                        type="button"
                        onClick={handleCopyGroupNote}
                        className="inline-flex items-center gap-1 rounded-kumi-sm px-1.5 py-0.5 text-[11px] font-medium text-kumi-ring hover:bg-kumi-ring/10"
                      >
                        {copiedNote ? <Check size={11} /> : <Copy size={11} />}
                        <span>{copiedNote ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </Content>
                </div>
              ) : null}
            </div>
          )}
        </WorkbenchCanvas>
      </SidebarWorkbench>
    </div>
  )
}
