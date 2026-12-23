// Public types, message part union, slots, and i18n labels for @jeryfan/kumi/ai (L2 ai domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type AgentRole = 'user' | 'assistant' | 'system'
export type AgentMessageStatus = 'complete' | 'streaming' | 'error' | 'aborted'
export type ReasoningStatus = 'streaming' | 'complete'
export type ToolCallStatus = 'pending' | 'running' | 'success' | 'error'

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

export interface AgentMessage {
  readonly id: string
  readonly role: AgentRole
  readonly content?: string
  readonly parts?: readonly AgentMessagePart[]
  readonly status?: AgentMessageStatus
  readonly errorMessage?: string
  readonly authorLabel?: string
  readonly timestamp?: string
  readonly attachments?: readonly AgentAttachment[]
  readonly avatar?: ReactNode
}

export interface AgentStarterPrompt {
  readonly id: string
  readonly title: string
  readonly prompt: string
  readonly subtitle?: string
  readonly icon?: ReactNode
}

export type ReasoningBlockSlot = 'root' | 'trigger' | 'title' | 'body'
export type ToolCallCardSlot = 'root' | 'header' | 'title' | 'status' | 'body' | 'section'
export type PromptComposerSlot = 'root' | 'attachments' | 'textarea' | 'footer' | 'submitButton'
export type AgentThreadSlot =
  | 'root'
  | 'viewport'
  | 'list'
  | 'message'
  | 'bubble'
  | 'actions'
  | 'artifactCard'
  | 'scrollToBottom'
  | 'composerDock'
  | 'emptyState'

export interface AiLabels {
  readonly threadRegion: string
  readonly thinking: string
  readonly thoughtFor: (duration: string) => string
  readonly thoughtComplete: string
  readonly toolPending: string
  readonly toolRunning: string
  readonly toolSuccess: string
  readonly toolError: string
  readonly toolInput: string
  readonly toolOutput: string
  readonly copy: string
  readonly copied: string
  readonly regenerate: string
  readonly retry: string
  readonly openArtifact: string
  readonly jumpToLatest: string
  readonly composerLabel: string
  readonly composerPlaceholder: string
  readonly attachFiles: string
  readonly removeAttachment: (name: string) => string
  readonly dropFilesHint: string
  readonly send: string
  readonly stop: string
  readonly emptyTitle: string
  readonly emptyDescription: string
  readonly assistantDefaultName: string
  readonly userDefaultName: string
  readonly systemDefaultName: string
  readonly streamingStopped: string
}

export const DEFAULT_AI_LABELS: AiLabels = {
  threadRegion: 'Agent conversation',
  thinking: 'Thinking',
  thoughtFor: (duration) => `Thought for ${duration}`,
  thoughtComplete: 'Reasoning',
  toolPending: 'Pending',
  toolRunning: 'Running',
  toolSuccess: 'Completed',
  toolError: 'Failed',
  toolInput: 'Input',
  toolOutput: 'Output',
  copy: 'Copy',
  copied: 'Copied',
  regenerate: 'Regenerate',
  retry: 'Retry',
  openArtifact: 'Open artifact',
  jumpToLatest: 'Jump to latest',
  composerLabel: 'Message input',
  composerPlaceholder: 'Ask anything…',
  attachFiles: 'Attach files',
  removeAttachment: (name) => `Remove ${name}`,
  dropFilesHint: 'Drop files to attach',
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
      | 'toolRunning'
      | 'toolSuccess'
      | 'toolError'
      | 'toolInput'
      | 'toolOutput'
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
      | 'removeAttachment'
      | 'dropFilesHint'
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
  readonly renderMarkdown?: (markdown: string, message: AgentMessage) => ReactNode
  readonly renderMessageActions?: (message: AgentMessage) => ReactNode
  readonly onCopyMessage?: (message: AgentMessage, plainText: string) => void
  readonly onRegenerateMessage?: (message: AgentMessage) => void
  readonly onRetryMessage?: (message: AgentMessage) => void
  readonly onOpenArtifact?: (artifact: AgentArtifactRef) => void
  readonly activeArtifactId?: string
  readonly starterPrompts?: readonly AgentStarterPrompt[]
  readonly onSelectStarterPrompt?: (prompt: AgentStarterPrompt) => void
  readonly composer?: ReactNode
  readonly emptyState?: ReactNode
  readonly labels?: Partial<AiLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<AgentThreadSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
