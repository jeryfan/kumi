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
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode
} from 'react'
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
    subtitle: 'Product & Engineering · 8 members',
    members: 8,
    unread: 2,
    avatarTint: 'bg-kumi-ring/18 text-kumi-ring',
    pinnedNoteTitle: 'Release Readiness Checklist',
    pinnedNoteLines: [
      'Review final Series A slide deck (kumi-deck.pptx) before 16:00 sync.',
      'Cross-check Q2 gzip budgets in bundle-budgets.xlsx against PDF spec.',
      'Click any attached file in chat to open multiple tabs in the floating Sub-Window.'
    ],
    messages: [
      {
        id: 'm-1',
        sender: 'Lin Chen',
        initials: 'LC',
        role: 'Product Lead',
        time: '10:12',
        text: 'Morning team — I uploaded the refreshed 4-slide deck with updated speaker notes for this afternoon review.'
      },
      {
        id: 'm-2',
        sender: 'Lin Chen',
        initials: 'LC',
        role: 'Product Lead',
        time: '10:12',
        text: 'Open it directly in the floating multi-tab reader so we can keep chatting while flipping slides:',
        attachmentFileId: 'file-kumi-deck',
        attachmentMeta: 'PPTX · 4 slides · Speaker notes'
      },
      {
        id: 'm-3',
        sender: 'Maya Zhou',
        initials: 'MZ',
        role: 'Engineering',
        time: '10:18',
        text: 'Also attaching the latest multi-sheet budget workbook and PDF architecture spec — click both to compare them side by side as tabs in the same sub-window.',
        attachmentFileId: 'file-bundle-budgets',
        attachmentMeta: 'XLSX · 2 sheets · Budgets & Milestones'
      },
      {
        id: 'm-4',
        sender: 'Maya Zhou',
        initials: 'MZ',
        role: 'Engineering',
        time: '10:19',
        text: 'Architecture contract PDF for reference:',
        attachmentFileId: 'file-kumi-spec',
        attachmentMeta: 'PDF · Multi-page · Hover thumbnail rail'
      }
    ]
  },
  {
    id: 'design-review',
    name: 'Design & Experience',
    subtitle: 'Design Systems · 5 members',
    members: 5,
    unread: 1,
    avatarTint: 'bg-kumi-info/18 text-kumi-info',
    pinnedNoteTitle: 'Visual Polish Priorities',
    pinnedNoteLines: [
      'Tender Silk presets harmonize Light & Dark surface ramps.',
      'Soft focus rings use --kumi-ring without harsh black outlines.',
      'Floating cards rely on layered ambient elevation without forced headers.'
    ],
    messages: [
      {
        id: 'd-1',
        sender: 'Sora Takahashi',
        initials: 'ST',
        role: 'Staff Designer',
        time: '09:40',
        text: 'Updated the shell topology diagram and visual language spec. Let me know how the elevation shadows feel in dark mode.',
        attachmentFileId: 'file-layout-diagram',
        attachmentMeta: 'SVG · Vector diagram · Zoom & Fit'
      },
      {
        id: 'd-2',
        sender: 'Sora Takahashi',
        initials: 'ST',
        role: 'Staff Designer',
        time: '09:42',
        text: 'Full living Markdown specification here:',
        attachmentFileId: 'file-design-spec',
        attachmentMeta: 'Markdown · Editable living spec'
      }
    ]
  },
  {
    id: 'legal-partner',
    name: 'Partner & Delivery',
    subtitle: 'Legal & Ops · 4 members',
    members: 4,
    unread: 0,
    avatarTint: 'bg-kumi-warning/18 text-kumi-warning',
    pinnedNoteTitle: 'Delivery Sign-off',
    pinnedNoteLines: [
      'Confirm Word memo formatting inside Shadow DOM viewer.',
      'Inspect release-bundle.zip contents lazily before external handoff.'
    ],
    messages: [
      {
        id: 'l-1',
        sender: 'Alex Rivera',
        initials: 'AR',
        role: 'Operations',
        time: 'Yesterday',
        text: 'Please review the design & architecture memo before we package the final partner bundle.',
        attachmentFileId: 'file-design-memo',
        attachmentMeta: 'DOCX · Word document'
      },
      {
        id: 'l-2',
        sender: 'Alex Rivera',
        initials: 'AR',
        role: 'Operations',
        time: 'Yesterday',
        text: 'Here is the portable archive — you can inspect nested files directly inside the sub-window:',
        attachmentFileId: 'file-release-bundle',
        attachmentMeta: 'ZIP · 3 bundled files'
      }
    ]
  },
  {
    id: 'file-transfer',
    name: 'File Transfer',
    subtitle: 'Personal sync & local dropbox',
    members: 1,
    unread: 0,
    avatarTint: 'bg-kumi-success/18 text-kumi-success',
    pinnedNoteTitle: 'Personal Scratchpad',
    pinnedNoteLines: [
      'Attach any local PDF, PPTX, XLSX, DOCX, or ZIP via the paperclip button below.',
      'Right-click this floating note card for quick actions or drag its left edge to resize.'
    ],
    messages: [
      {
        id: 'f-1',
        sender: 'You',
        initials: 'ME',
        role: 'Personal',
        time: '08:55',
        isMe: true,
        text: 'Saved the Q1–Q2 roadmap note here for quick access across devices.',
        attachmentFileId: 'file-product-roadmap',
        attachmentMeta: 'Markdown · Live note'
      }
    ]
  }
]

export function TeamChatApp(): ReactNode {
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
      const nextMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        sender: 'You',
        initials: 'ME',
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
    },
    [activeChannel, draftText]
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
      const newMessages: ChatMessage[] = added.map((file, idx) => ({
        id: `attach-${Date.now()}-${idx}`,
        sender: 'You',
        initials: 'ME',
        role: 'Member',
        time,
        isMe: true,
        text: `Shared ${file.name} — click to inspect in the floating multi-tab sub-window.`,
        attachmentFileId: file.id,
        attachmentMeta: `${file.extension.toUpperCase() || 'FILE'} · Local attachment`
      }))

      setChannels((prev) =>
        prev.map((ch) =>
          ch.id === activeChannel.id ? { ...ch, messages: [...ch.messages, ...newMessages] } : ch
        )
      )
    },
    [activeChannel, onImportFiles]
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
    <div
      className={`h-full w-full overflow-hidden ${settings.silkBackdrop ? 'kumi-silk-workbench' : ''}`}
    >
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
        className="h-full"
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
            footer={
              <div className="flex flex-col items-center gap-1.5">
                <QuickThemeControls showAppearanceLink />
              </div>
            }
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
        <WorkbenchCanvas className="flex flex-col overflow-hidden bg-kumi-surface">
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
            </div>
          </header>

          {railSection === 'files' ? (
            /* Shared Files Gallery */
            <div className="min-h-0 flex-1 overflow-y-auto bg-kumi-surface-subtle/40 p-6">
              <div className="mx-auto max-w-4xl">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-kumi-fg">All Shared Files</h2>
                    <p className="mt-0.5 text-xs text-kumi-fg-muted">
                      Click any document to open it inside the floating multi-tab reader without
                      leaving Team Chat.
                    </p>
                  </div>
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

                    <div className="mt-4 flex items-center justify-between border-t border-kumi-border/70 pt-3">
                      <span className="text-[10.5px] text-kumi-fg-muted">
                        Drag left edge · Right-click card
                      </span>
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
