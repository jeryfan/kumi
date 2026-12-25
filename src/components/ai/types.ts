// Public types, message part union, slots, and i18n labels for @jeryfan/kumi/ai (L2 ai domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type AgentRole = 'user' | 'assistant' | 'system'
export type AgentMessageStatus = 'complete' | 'streaming' | 'error' | 'aborted'
export type ReasoningStatus = 'streaming' | 'complete'
export type ToolCallStatus = 'pending' | 'awaiting-approval' | 'running' | 'success' | 'error'

export interface AgentAttachment {
  readonly id: string
  readonly name: string
  readonly mimeType?: string
  readonly size?: number
  readonly previewUrl?: string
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

export type AgentMessagePart =
  | AgentTextPart
  | AgentReasoningPart
  | AgentToolCallPart
  | AgentArtifactPart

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
  | 'attachments'
  | 'textarea'
  | 'footer'
  | 'modelSelector'
  | 'submitButton'
  | 'dropOverlay'
export type AgentThreadSlot =
  | 'root'
  | 'viewport'
  | 'list'
  | 'message'
  | 'bubble'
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
  streamingStopped: 'Generation stopped'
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
    >
  >
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<PromptComposerSlot, string>>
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
  readonly onSwitchBranch?: (message: AgentMessage, nextIndex: number) => void
  readonly onRegenerateMessage?: (message: AgentMessage) => void
  readonly onRetryMessage?: (message: AgentMessage) => void
  readonly onApproveToolCall?: (toolCall: AgentToolCallPart, message: AgentMessage) => void
  readonly onRejectToolCall?: (toolCall: AgentToolCallPart, message: AgentMessage) => void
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
