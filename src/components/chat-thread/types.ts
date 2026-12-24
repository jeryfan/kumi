// Public TypeScript contracts, slots, and labels for @jeryfan/kumi/chat-thread (L2 shell domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type ChatThreadVariant = 'channel' | 'comments'

export interface ChatMessageAuthor {
  readonly id: string
  readonly name: string
  readonly initials?: string
  readonly avatarUrl?: string
  readonly avatarColor?: string
  readonly role?: string
  readonly badge?: string
}

export interface ChatMessageReaction {
  readonly emoji: string
  readonly count: number
  readonly reactedByMe: boolean
  readonly users?: readonly string[]
}

export interface ChatMessageAttachment {
  readonly id: string
  readonly name: string
  readonly kind?: string
  readonly meta?: string
  readonly url?: string
  readonly previewText?: string
  readonly icon?: ReactNode
}

export interface ChatMessageItem {
  readonly id: string
  readonly author: ChatMessageAuthor
  readonly body: string
  readonly createdAt: string | Date
  readonly timestampLabel?: string
  readonly dateGroupLabel?: string
  readonly editedAt?: string | Date
  readonly isOwn?: boolean
  readonly pinned?: boolean
  readonly replyCount?: number
  readonly replyAuthors?: readonly ChatMessageAuthor[]
  readonly lastReplyAt?: string | Date
  readonly reactions?: readonly ChatMessageReaction[]
  readonly attachments?: readonly ChatMessageAttachment[]
  readonly isHighlighted?: boolean
}

export interface ChatMentionCandidate {
  readonly id: string
  readonly label: string
  readonly subtitle?: string
  readonly kind?: 'user' | 'channel' | 'group' | 'item'
  readonly initials?: string
  readonly avatarUrl?: string
  readonly icon?: ReactNode
  readonly insertText?: string
}

export interface ChatTypingUser {
  readonly id: string
  readonly name: string
  readonly initials?: string
}

export type ChatComposerSlot =
  | 'root'
  | 'suggestions'
  | 'attachments'
  | 'textarea'
  | 'footer'
  | 'attachButton'
  | 'submitButton'
  | 'dropOverlay'

export type ChatThreadSlot =
  | 'root'
  | 'viewport'
  | 'list'
  | 'dateDivider'
  | 'unreadDivider'
  | 'message'
  | 'avatar'
  | 'header'
  | 'body'
  | 'pinnedBadge'
  | 'actions'
  | 'emojiPopover'
  | 'reactions'
  | 'reactionPill'
  | 'threadPill'
  | 'attachments'
  | 'attachmentCard'
  | 'editForm'
  | 'typingBar'
  | 'jumpButton'
  | 'composerWrap'
  | 'emptyState'

export interface ChatThreadLabels {
  readonly feedLabel: string
  readonly commentsFeedLabel: string
  readonly composerLabel: string
  readonly composerPlaceholder: string
  readonly commentsPlaceholder: string
  readonly send: string
  readonly attachFiles: string
  readonly removeAttachment: (name: string) => string
  readonly dropFilesHint: string
  readonly mentionsHeading: string
  readonly channelsHeading: string
  readonly noSuggestions: string
  readonly escapeKey: string
  readonly mentionTrigger: string
  readonly channelTrigger: string
  readonly unreadDivider: string
  readonly pinned: string
  readonly edited: string
  readonly messageActions: string
  readonly quickReact: (emoji: string) => string
  readonly addReaction: string
  readonly emojiPickerLabel: string
  readonly emojiSearchPlaceholder: string
  readonly noMatchingEmojis: string
  readonly emojiName: (emoji: string, defaultName: string) => string
  readonly replyInThread: string
  readonly moreActions: string
  readonly pin: string
  readonly unpin: string
  readonly copy: string
  readonly copied: string
  readonly edit: string
  readonly delete: string
  readonly editPlaceholder: string
  readonly saveEdit: string
  readonly cancelEdit: string
  readonly replyCount: (count: number) => string
  readonly viewThread: string
  readonly openAttachment: (name: string) => string
  readonly jumpToLatest: string
  readonly emptyTitle: string
  readonly emptyDescription: string
  readonly emptyCommentsTitle: string
  readonly emptyCommentsDescription: string
  readonly typing: (users: readonly ChatTypingUser[]) => string
}

export const DEFAULT_QUICK_REACTIONS: readonly string[] = ['👍', '🎉', '👀', '🚀', '❤️', '🔥']

export const DEFAULT_CHAT_THREAD_LABELS: ChatThreadLabels = {
  feedLabel: 'Conversation messages',
  commentsFeedLabel: 'Comments',
  composerLabel: 'Message input',
  composerPlaceholder: 'Message…',
  commentsPlaceholder: 'Add a comment…',
  send: 'Send message',
  attachFiles: 'Attach files',
  removeAttachment: (name) => `Remove ${name}`,
  dropFilesHint: 'Drop files to attach',
  mentionsHeading: 'People',
  channelsHeading: 'Channels',
  noSuggestions: 'No matching suggestions',
  escapeKey: 'Esc',
  mentionTrigger: 'Mention someone',
  channelTrigger: 'Reference a channel',
  unreadDivider: 'New',
  pinned: 'Pinned',
  edited: '(edited)',
  messageActions: 'Message actions',
  quickReact: (emoji) => `React with ${emoji}`,
  addReaction: 'Add reaction',
  emojiPickerLabel: 'Pick an emoji',
  emojiSearchPlaceholder: 'Search emoji…',
  noMatchingEmojis: 'No matching emojis',
  emojiName: (_emoji, defaultName) => defaultName,
  replyInThread: 'Reply in thread',
  moreActions: 'More actions',
  pin: 'Pin message',
  unpin: 'Unpin message',
  copy: 'Copy text',
  copied: 'Copied',
  edit: 'Edit message',
  delete: 'Delete message',
  editPlaceholder: 'Edit message…',
  saveEdit: 'Save',
  cancelEdit: 'Cancel',
  replyCount: (count) => (count === 1 ? '1 reply' : `${count} replies`),
  viewThread: 'View thread',
  openAttachment: (name) => `Open ${name}`,
  jumpToLatest: 'Jump to latest',
  emptyTitle: 'No messages yet',
  emptyDescription: 'Start the conversation below.',
  emptyCommentsTitle: 'No comments yet',
  emptyCommentsDescription: 'Share feedback or updates below.',
  typing: (users) => {
    const first = users[0]?.name
    const second = users[1]?.name
    if (!first) return ''
    if (users.length === 1) return `${first} is typing…`
    if (users.length === 2 && second) return `${first} and ${second} are typing…`
    return `${first}, ${second ?? ''} and ${users.length - 2} others are typing…`
  }
}

export interface ChatComposerProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onSubmit' | 'defaultValue'
> {
  readonly variant?: ChatThreadVariant
  readonly value?: string
  readonly defaultValue?: string
  readonly onValueChange?: (value: string) => void
  readonly onSubmit?: (text: string) => void
  readonly disabled?: boolean
  readonly placeholder?: string
  readonly maxHeight?: number
  readonly mentions?: readonly ChatMentionCandidate[]
  readonly channels?: readonly ChatMentionCandidate[]
  readonly onSelectMention?: (candidate: ChatMentionCandidate) => void
  readonly onSelectChannel?: (candidate: ChatMentionCandidate) => void
  readonly onAttachFiles?: (files: readonly File[]) => void
  readonly pendingAttachments?: readonly ChatMessageAttachment[]
  readonly onRemovePendingAttachment?: (attachmentId: string) => void
  readonly accept?: string
  readonly multiple?: boolean
  readonly leadingSlot?: ReactNode
  readonly trailingSlot?: ReactNode
  readonly labels?: Partial<ChatThreadLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<ChatComposerSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export interface ChatThreadProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly messages: readonly ChatMessageItem[]
  readonly variant?: ChatThreadVariant
  readonly currentUserId?: string
  readonly unreadBeforeId?: string | null
  readonly groupConsecutive?: boolean
  readonly groupWindowMs?: number
  readonly quickReactions?: readonly string[]
  readonly typingUsers?: readonly ChatTypingUser[]
  readonly onToggleReaction?: (messageId: string, emoji: string) => void
  readonly onOpenThread?: (message: ChatMessageItem) => void
  readonly onTogglePin?: (message: ChatMessageItem) => void
  readonly onCopyMessage?: (message: ChatMessageItem) => void
  readonly onEditMessage?: (messageId: string, nextBody: string) => void
  readonly onDeleteMessage?: (messageId: string) => void
  readonly canEditMessage?: (message: ChatMessageItem) => boolean
  readonly canDeleteMessage?: (message: ChatMessageItem) => boolean
  readonly onOpenAttachment?: (attachment: ChatMessageAttachment, message: ChatMessageItem) => void
  readonly renderMessageBody?: (message: ChatMessageItem) => ReactNode
  readonly renderMessageActions?: (message: ChatMessageItem) => ReactNode
  readonly formatDateGroup?: (createdAt: string | Date) => string | undefined
  readonly formatTimestamp?: (createdAt: string | Date) => string
  readonly composer?: ReactNode | false
  readonly onSendMessage?: (text: string) => void
  readonly composerValue?: string
  readonly defaultComposerValue?: string
  readonly onComposerValueChange?: (value: string) => void
  readonly composerPlaceholder?: string
  readonly composerDisabled?: boolean
  readonly mentions?: readonly ChatMentionCandidate[]
  readonly channels?: readonly ChatMentionCandidate[]
  readonly onSelectMention?: (candidate: ChatMentionCandidate) => void
  readonly onSelectChannel?: (candidate: ChatMentionCandidate) => void
  readonly onAttachFiles?: (files: readonly File[]) => void
  readonly pendingAttachments?: readonly ChatMessageAttachment[]
  readonly onRemovePendingAttachment?: (attachmentId: string) => void
  readonly composerLeadingSlot?: ReactNode
  readonly composerTrailingSlot?: ReactNode
  readonly composerClassNames?: Partial<Record<ChatComposerSlot, string>>
  readonly emptyState?: ReactNode
  readonly labels?: Partial<ChatThreadLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<ChatThreadSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
