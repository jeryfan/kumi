// Public types, message part union, slots, and i18n labels for @jeryfan/kumi/ai (L2 ai domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type AgentRole = 'user' | 'assistant' | 'system'
export type AgentMessageStatus = 'complete' | 'streaming' | 'error' | 'aborted'
export type ReasoningStatus = 'streaming' | 'complete'
export type ToolCallStatus = 'pending' | 'awaiting-approval' | 'running' | 'success' | 'error'

export interface AgentAttachment {
  readonly id: string
  readonly name: string
  readonly kind?: 'image' | 'file'
  readonly mimeType?: string
  readonly size?: number
  readonly previewUrl?: string
  readonly url?: string
  readonly thumbnailUrl?: string
  readonly width?: number
  readonly height?: number
  readonly extension?: string
}

export interface MessageQuoteRef {
  readonly id?: string
  readonly messageId: string
  readonly authorName: string
  readonly previewText?: string
  readonly thumbnailUrl?: string
  readonly attachmentCount?: number
  readonly deleted?: boolean
}

export interface EditableMessageDraft {
  readonly text: string
  readonly attachments: readonly AgentAttachment[]
  readonly quote: MessageQuoteRef | null
}

export type MessageGroupPosition = 'single' | 'first' | 'middle' | 'last'
export type PromptComposerLayout = 'expanded' | 'compact' | 'auto'
export type PromptVoiceState = 'idle' | 'recording' | 'transcribing'

export interface PromptPlusMenuItem {
  readonly id: string
  readonly label: string
  readonly description?: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly onSelect: () => void
}

export type AgentStepKind = 'thinking' | 'tool' | 'mcp' | 'subagent' | 'status'
export type AgentStepStatus =
  | 'pending'
  | 'running'
  | 'awaiting-approval'
  | 'success'
  | 'error'
  | 'cancelled'

export interface AgentMcpServerInfo {
  readonly name: string
  readonly icon?: ReactNode
  readonly transport?: 'stdio' | 'sse' | 'http'
}

export interface AgentStepApproval {
  readonly reason?: string
  readonly approveLabel?: string
  readonly rejectLabel?: string
}

export interface AgentProcessStep {
  readonly id: string
  readonly kind: AgentStepKind
  readonly title: string
  readonly subtitle?: string
  readonly status: AgentStepStatus
  readonly startedAt?: number
  readonly durationMs?: number
  readonly content?: string
  readonly toolName?: string
  readonly input?: unknown
  readonly output?: unknown
  readonly error?: string
  readonly mcpServer?: AgentMcpServerInfo
  readonly approval?: AgentStepApproval
  readonly subagent?: {
    readonly id: string
    readonly name: string
    readonly steps?: readonly AgentProcessStep[]
  }
  readonly icon?: ReactNode
  readonly artifact?: AgentArtifactRef
}

export interface AgentArtifactRef {
  readonly id: string
  readonly title: string
  readonly kind?: string
  readonly subtitle?: string
  readonly icon?: ReactNode
  readonly meta?: Readonly<Record<string, unknown>>
}

export interface AgentCitation {
  readonly id: string
  readonly label: string
  readonly title?: string
  readonly excerpt?: string
  readonly artifact?: AgentArtifactRef
  readonly href?: string
}

export interface AgentMessageMeta {
  readonly model?: string
  readonly tokens?: number
  readonly durationMs?: number
  readonly cost?: string
}

export interface AgentTextPart {
  readonly type: 'text'
  readonly id?: string
  readonly text: string
}

export interface AgentReasoningPart {
  readonly type: 'reasoning'
  readonly id?: string
  readonly title?: string
  readonly content: string
  readonly status?: ReasoningStatus
  readonly durationMs?: number
}

export interface AgentToolCallPart {
  readonly type: 'tool-call'
  readonly id: string
  readonly name: string
  readonly summary?: string
  readonly status: ToolCallStatus
  readonly durationMs?: number
  readonly input?: unknown
  readonly output?: unknown
  readonly error?: string
  readonly approvalNote?: string
  readonly icon?: ReactNode
  readonly artifact?: AgentArtifactRef
}

export interface AgentArtifactPart {
  readonly type: 'artifact'
  readonly id?: string
  readonly artifact: AgentArtifactRef
}

export interface AgentProcessPart {
  readonly type: 'process'
  readonly id?: string
  readonly steps: readonly AgentProcessStep[]
  readonly title?: string
}

export type AgentMessagePart =
  | AgentTextPart
  | AgentReasoningPart
  | AgentToolCallPart
  | AgentArtifactPart
  | AgentProcessPart

export type AgentInlineEntityKind = 'topic' | 'doc' | 'agent' | 'task' | 'project'

export interface AgentInlineEntity {
  readonly kind: AgentInlineEntityKind
  readonly id: string
  readonly label: string
  readonly avatar?: string
}

export interface AgentCollapseLongMessagesOptions {
  readonly maxHeight?: number
  readonly minChars?: number
}

export interface AgentMessage {
  readonly id: string
  readonly role: AgentRole
  readonly content?: string
  readonly parts?: readonly AgentMessagePart[]
  readonly status?: AgentMessageStatus
  readonly errorMessage?: string
  readonly authorLabel?: string
  readonly timestamp?: string
  readonly durationMs?: number
  readonly attachments?: readonly AgentAttachment[]
  readonly citations?: readonly AgentCitation[]
  readonly meta?: AgentMessageMeta
  readonly branchIndex?: number
  readonly branchCount?: number
  readonly avatar?: ReactNode
  readonly quote?: MessageQuoteRef
  readonly groupPosition?: MessageGroupPosition
}

export interface AgentStarterPrompt {
  readonly id: string
  readonly title: string
  readonly prompt: string
  readonly subtitle?: string
  readonly icon?: ReactNode
}

export interface AgentFollowUpPrompt {
  readonly id: string
  readonly label: string
  readonly prompt: string
  readonly icon?: ReactNode
}

export interface PromptSlashCommand {
  readonly id: string
  readonly command: string
  readonly label: string
  readonly description?: string
  readonly icon?: ReactNode
  readonly insertText?: string
}

export interface PromptMentionItem {
  readonly id: string
  readonly label: string
  readonly subtitle?: string
  readonly kind?: string
  readonly icon?: ReactNode
  readonly insertText?: string
}

export interface PromptModelOption {
  readonly value: string
  readonly label: string
  readonly description?: string
  readonly badge?: string
  readonly icon?: ReactNode
  readonly group?: string
  readonly disabled?: boolean
}

export type ReasoningBlockSlot = 'root' | 'trigger' | 'title' | 'body'
export type ToolCallCardSlot =
  | 'root'
  | 'header'
  | 'title'
  | 'status'
  | 'approval'
  | 'body'
  | 'section'
export type PromptComposerSlot =
  | 'root'
  | 'suggestions'
  | 'quoteBar'
  | 'attachments'
  | 'textarea'
  | 'voiceBar'
  | 'footer'
  | 'plusButton'
  | 'voiceButton'
  | 'modelSelector'
  | 'submitButton'
  | 'dropOverlay'
export type MessageBubbleSlot =
  | 'root'
  | 'header'
  | 'avatar'
  | 'author'
  | 'timestamp'
  | 'bubble'
  | 'quote'
  | 'images'
  | 'files'
  | 'body'
  | 'editor'
  | 'actions'
export type AgentProcessTimelineSlot =
  | 'root'
  | 'summary'
  | 'list'
  | 'step'
  | 'stepHeader'
  | 'stepBody'
  | 'approval'
  | 'subagent'
export type AgentThreadSlot =
  | 'root'
  | 'viewport'
  | 'list'
  | 'message'
  | 'bubble'
  | 'quote'
  | 'processTimeline'
  | 'toolGroup'
  | 'citations'
  | 'meta'
  | 'actions'
  | 'branchSwitcher'
  | 'followUps'
  | 'artifactCard'
  | 'entityChip'
  | 'collapseToggle'
  | 'duration'
  | 'scrollToBottom'
  | 'composerDock'
  | 'emptyState'

export interface AiLabels {
  readonly threadRegion: string
  readonly thinking: string
  readonly thoughtFor: (duration: string) => string
  readonly thoughtComplete: string
  readonly toolPending: string
  readonly toolAwaitingApproval: string
  readonly toolRunning: string
  readonly toolSuccess: string
  readonly toolError: string
  readonly toolInput: string
  readonly toolOutput: string
  readonly approve: string
  readonly reject: string
  readonly toolGroupSummary: (count: number) => string
  readonly toolGroupRunning: (count: number) => string
  readonly toolGroupAwaiting: (count: number) => string
  readonly copy: string
  readonly copied: string
  readonly wrapLines: string
  readonly unwrapLines: string
  readonly codeDefaultLanguage: string
  readonly tokenCount: (count: number) => string
  readonly escapeKey: string
  readonly edit: string
  readonly saveAndResend: string
  readonly cancel: string
  readonly previousVersion: string
  readonly nextVersion: string
  readonly regenerate: string
  readonly retry: string
  readonly openArtifact: string
  readonly citations: string
  readonly followUps: string
  readonly jumpToLatest: string
  readonly expandMessage: string
  readonly collapseMessage: string
  readonly duration: string | ((duration: string) => string)
  readonly composerLabel: string
  readonly composerPlaceholder: string
  readonly attachFiles: string
  readonly slashCommands: string
  readonly mentions: string
  readonly noSuggestions: string
  readonly removeAttachment: (name: string) => string
  readonly dropFilesHint: string
  readonly modelSelector: string
  readonly send: string
  readonly stop: string
  readonly emptyTitle: string
  readonly emptyDescription: string
  readonly assistantDefaultName: string
  readonly userDefaultName: string
  readonly systemDefaultName: string
  readonly streamingStopped: string
  readonly reply: string
  readonly replyingTo: (author: string) => string
  readonly cancelReply: string
  readonly removeQuote: string
  readonly quoteDeleted: string
  readonly jumpToQuotedMessage: string
  readonly moreActions: string
  readonly voiceInput: string
  readonly voiceStop: string
  readonly voiceCancel: string
  readonly voiceRecording: string
  readonly voiceTranscribing: string
  readonly attachmentsLabel: (count: number) => string
  readonly previewImage: (name: string) => string
  readonly openFile: (name: string) => string
  readonly stepCancelled: string
  readonly mcpBadge: string
  readonly openSubagent: string
  readonly subagentSteps: (count: number) => string
  readonly processSummaryCompleted: (count: number, duration?: string) => string
  readonly processSummaryRunning: (count: number) => string
  readonly processSummaryAwaiting: (count: number) => string
  readonly processSummaryError: (count: number) => string
}

export type AgentThreadLabels = AiLabels

export const DEFAULT_AI_LABELS: AiLabels = {
  threadRegion: 'Agent conversation',
  thinking: 'Thinking',
  thoughtFor: (duration) => `Thought for ${duration}`,
  thoughtComplete: 'Reasoning',
  toolPending: 'Pending',
  toolAwaitingApproval: 'Awaiting approval',
  toolRunning: 'Running',
  toolSuccess: 'Completed',
  toolError: 'Failed',
  toolInput: 'Input',
  toolOutput: 'Output',
  approve: 'Approve',
  reject: 'Reject',
  toolGroupSummary: (count) => `Used ${count} tools`,
  toolGroupRunning: (count) => `Running ${count} tools`,
  toolGroupAwaiting: (count) => `${count} awaiting approval`,
  copy: 'Copy',
  copied: 'Copied',
  wrapLines: 'Wrap lines',
  unwrapLines: 'No wrap',
  codeDefaultLanguage: 'code',
  tokenCount: (count) => `${count.toLocaleString('en-US')} tok`,
  escapeKey: 'Esc',
  edit: 'Edit',
  saveAndResend: 'Save & Resend',
  cancel: 'Cancel',
  previousVersion: 'Previous version',
  nextVersion: 'Next version',
  regenerate: 'Regenerate',
  retry: 'Retry',
  openArtifact: 'Open artifact',
  citations: 'Sources',
  followUps: 'Suggested follow-ups',
  jumpToLatest: 'Jump to latest',
  expandMessage: 'Expand message',
  collapseMessage: 'Collapse message',
  duration: 'Duration',
  composerLabel: 'Message input',
  composerPlaceholder: 'Ask anything…',
  attachFiles: 'Attach files',
  slashCommands: 'Slash commands',
  mentions: 'Mention context',
  noSuggestions: 'No matching suggestions',
  removeAttachment: (name) => `Remove ${name}`,
  dropFilesHint: 'Drop files to attach',
  modelSelector: 'Select model',
  send: 'Send message',
  stop: 'Stop generating',
  emptyTitle: 'Start a conversation',
  emptyDescription: 'Choose a prompt below or type a message to begin.',
  assistantDefaultName: 'Assistant',
  userDefaultName: 'You',
  systemDefaultName: 'System',
  streamingStopped: 'Generation stopped',
  reply: 'Reply',
  replyingTo: (author) => `Replying to ${author}`,
  cancelReply: 'Cancel reply',
  removeQuote: 'Remove quote',
  quoteDeleted: 'Original message unavailable',
  jumpToQuotedMessage: 'Jump to quoted message',
  moreActions: 'More actions',
  voiceInput: 'Voice input',
  voiceStop: 'Finish recording',
  voiceCancel: 'Cancel recording',
  voiceRecording: 'Recording',
  voiceTranscribing: 'Transcribing audio',
  attachmentsLabel: (count) => (count === 1 ? '1 attachment' : `${count} attachments`),
  previewImage: (name) => `Preview ${name}`,
  openFile: (name) => `Open ${name}`,
  stepCancelled: 'Cancelled',
  mcpBadge: 'MCP',
  openSubagent: 'Open subagent',
  subagentSteps: (count) => (count === 1 ? '1 step' : `${count} steps`),
  processSummaryCompleted: (count, duration) => {
    const noun = count === 1 ? 'step' : 'steps'
    return duration ? `Completed ${count} ${noun} · ${duration}` : `Completed ${count} ${noun}`
  },
  processSummaryRunning: (count) => `Working · ${count} ${count === 1 ? 'step' : 'steps'}`,
  processSummaryAwaiting: (count) => `${count} awaiting approval`,
  processSummaryError: (count) => `Completed ${count} ${count === 1 ? 'step' : 'steps'} with errors`
}

export interface ReasoningBlockProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly content: string
  readonly title?: string
  readonly status?: ReasoningStatus
  readonly durationMs?: number
  readonly open?: boolean
  readonly defaultOpen?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly labels?: Partial<Pick<AiLabels, 'thinking' | 'thoughtFor' | 'thoughtComplete'>>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<ReasoningBlockSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export interface ToolCallCardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly name: string
  readonly summary?: string
  readonly status: ToolCallStatus
  readonly durationMs?: number
  readonly input?: unknown
  readonly output?: unknown
  readonly error?: string
  readonly approvalNote?: string
  readonly onApprove?: () => void
  readonly onReject?: () => void
  readonly renderPayload?: (payload: unknown, section: 'input' | 'output') => ReactNode
  readonly icon?: ReactNode
  readonly artifact?: AgentArtifactRef
  readonly onOpenArtifact?: (artifact: AgentArtifactRef) => void
  readonly open?: boolean
  readonly defaultOpen?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly labels?: Partial<
    Pick<
      AiLabels,
      | 'toolPending'
      | 'toolAwaitingApproval'
      | 'toolRunning'
      | 'toolSuccess'
      | 'toolError'
      | 'toolInput'
      | 'toolOutput'
      | 'approve'
      | 'reject'
      | 'copy'
      | 'copied'
      | 'openArtifact'
    >
  >
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<ToolCallCardSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export interface PromptComposerProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onSubmit' | 'onChange'
> {
  readonly value?: string
  readonly defaultValue?: string
  readonly onValueChange?: (value: string) => void
  readonly onSubmit?: (value: string, attachments: readonly AgentAttachment[]) => void
  readonly streaming?: boolean
  readonly onStop?: () => void
  readonly disabled?: boolean
  readonly placeholder?: string
  readonly maxHeight?: number
  readonly layout?: PromptComposerLayout
  readonly compactBreakpoint?: number
  readonly expanded?: boolean
  readonly defaultExpanded?: boolean
  readonly onExpandedChange?: (expanded: boolean) => void
  readonly replyingTo?: MessageQuoteRef | null
  readonly onCancelReply?: () => void
  readonly plusMenuItems?: readonly PromptPlusMenuItem[]
  readonly voiceState?: PromptVoiceState
  readonly voiceDuration?: string
  readonly onVoiceToggle?: () => void
  readonly onVoiceCancel?: () => void
  readonly attachments?: readonly AgentAttachment[]
  readonly onAttachFiles?: (files: readonly File[]) => void
  readonly onRemoveAttachment?: (attachmentId: string) => void
  readonly slashCommands?: readonly PromptSlashCommand[]
  readonly onSelectSlashCommand?: (command: PromptSlashCommand) => void
  readonly mentions?: readonly PromptMentionItem[]
  readonly onSelectMention?: (mention: PromptMentionItem) => void
  readonly modelOptions?: readonly PromptModelOption[]
  readonly modelValue?: string
  readonly defaultModelValue?: string
  readonly onModelChange?: (value: string) => void
  readonly modelLabel?: string
  readonly accept?: string
  readonly multiple?: boolean
  readonly leadingSlot?: ReactNode
  readonly trailingSlot?: ReactNode
  readonly toolbarStart?: ReactNode
  readonly toolbarEnd?: ReactNode
  readonly labels?: Partial<
    Pick<
      AiLabels,
      | 'composerLabel'
      | 'composerPlaceholder'
      | 'attachFiles'
      | 'slashCommands'
      | 'mentions'
      | 'noSuggestions'
      | 'escapeKey'
      | 'removeAttachment'
      | 'dropFilesHint'
      | 'modelSelector'
      | 'send'
      | 'stop'
      | 'replyingTo'
      | 'cancelReply'
      | 'quoteDeleted'
      | 'moreActions'
      | 'voiceInput'
      | 'voiceStop'
      | 'voiceCancel'
      | 'voiceRecording'
      | 'voiceTranscribing'
      | 'attachmentsLabel'
    >
  >
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<PromptComposerSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export interface MessageBubbleProps extends Omit<
  HTMLAttributes<HTMLElement>,
  'content' | 'onCopy'
> {
  readonly role: AgentRole
  readonly content?: string
  readonly children?: ReactNode
  readonly authorLabel?: string
  readonly avatar?: ReactNode
  readonly timestamp?: string
  readonly status?: AgentMessageStatus
  readonly assistantStyle?: 'flat' | 'bubble'
  readonly groupPosition?: MessageGroupPosition
  readonly highlighted?: boolean
  readonly quote?: MessageQuoteRef
  readonly attachments?: readonly AgentAttachment[]
  readonly renderMarkdown?: (markdown: string) => ReactNode
  readonly highlightCode?: (code: string, lang: string) => string
  readonly onQuoteClick?: (messageId: string) => void
  readonly onPreviewAttachment?: (attachment: AgentAttachment) => void
  readonly editing?: boolean
  readonly defaultEditing?: boolean
  readonly onEditingChange?: (editing: boolean) => void
  readonly onEditSubmit?: (draft: EditableMessageDraft) => void
  readonly onAttachEditFiles?: (
    files: readonly File[]
  ) => readonly AgentAttachment[] | Promise<readonly AgentAttachment[]> | void
  readonly onCopy?: (plainText: string) => void
  readonly onQuote?: () => void
  readonly onRegenerate?: () => void
  readonly actions?: ReactNode
  readonly hideActions?: boolean
  readonly hideHeader?: boolean
  readonly labels?: Partial<AiLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<MessageBubbleSlot, string>>
  readonly ref?: Ref<HTMLElement>
}

export interface AgentProcessTimelineProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children'
> {
  readonly steps: readonly AgentProcessStep[]
  readonly title?: string
  readonly variant?: 'timeline' | 'cards'
  readonly turnActive?: boolean
  readonly autoCollapseOnComplete?: boolean
  readonly open?: boolean
  readonly defaultOpen?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly onApproveStep?: (step: AgentProcessStep) => void
  readonly onRejectStep?: (step: AgentProcessStep) => void
  readonly onOpenSubagent?: (subagentId: string, step: AgentProcessStep) => void
  readonly onOpenArtifact?: (artifact: AgentArtifactRef) => void
  readonly renderStepOutput?: (
    payload: unknown,
    section: 'input' | 'output',
    step: AgentProcessStep
  ) => ReactNode
  readonly labels?: Partial<AiLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<AgentProcessTimelineSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export interface AgentThreadProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly messages: readonly AgentMessage[]
  readonly groupToolCalls?: boolean
  readonly renderMarkdown?: (markdown: string, message: AgentMessage) => ReactNode
  readonly highlightCode?: (code: string, lang: string) => string
  readonly renderToolPayload?: (
    payload: unknown,
    section: 'input' | 'output',
    toolCall: AgentToolCallPart
  ) => ReactNode
  readonly renderMessageActions?: (message: AgentMessage) => ReactNode
  readonly onEntityClick?: (entity: AgentInlineEntity, message: AgentMessage) => void
  readonly renderEntityChip?: (entity: AgentInlineEntity, message: AgentMessage) => ReactNode
  readonly collapseLongMessages?: boolean | AgentCollapseLongMessagesOptions
  readonly onCopyMessage?: (message: AgentMessage, plainText: string) => void
  readonly onEditMessage?: (message: AgentMessage, nextContent: string) => void
  readonly onEditDraft?: (message: AgentMessage, draft: EditableMessageDraft) => void
  readonly onQuoteMessage?: (message: AgentMessage) => void
  readonly onJumpToQuote?: (messageId: string, sourceMessage: AgentMessage) => void
  readonly onPreviewAttachment?: (attachment: AgentAttachment, message: AgentMessage) => void
  readonly onSwitchBranch?: (message: AgentMessage, nextIndex: number) => void
  readonly onRegenerateMessage?: (message: AgentMessage) => void
  readonly onRetryMessage?: (message: AgentMessage) => void
  readonly onApproveToolCall?: (toolCall: AgentToolCallPart, message: AgentMessage) => void
  readonly onRejectToolCall?: (toolCall: AgentToolCallPart, message: AgentMessage) => void
  readonly onApproveStep?: (step: AgentProcessStep, message: AgentMessage) => void
  readonly onRejectStep?: (step: AgentProcessStep, message: AgentMessage) => void
  readonly onOpenSubagent?: (
    subagentId: string,
    step: AgentProcessStep,
    message: AgentMessage
  ) => void
  readonly onOpenArtifact?: (artifact: AgentArtifactRef) => void
  readonly onClickCitation?: (citation: AgentCitation, message: AgentMessage) => void
  readonly activeArtifactId?: string
  readonly starterPrompts?: readonly AgentStarterPrompt[]
  readonly onSelectStarterPrompt?: (prompt: AgentStarterPrompt) => void
  readonly followUpPrompts?: readonly AgentFollowUpPrompt[]
  readonly onSelectFollowUp?: (prompt: AgentFollowUpPrompt) => void
  readonly composer?: ReactNode
  readonly emptyState?: ReactNode
  readonly labels?: Partial<AgentThreadLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<AgentThreadSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
