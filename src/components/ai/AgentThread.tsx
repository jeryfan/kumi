// Turnkey stick-to-bottom Agent conversation thread orchestrating messages, ReasoningBlock, collapsible ToolCallGroup timelines, HITL approvals, inline editing, branching, citations, follow-ups, and PromptComposer.
import {
  AlertCircle,
  ArrowDown,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileCode2,
  FileText,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  WrapText
} from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react'
import { IconButtonAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { ReasoningBlock } from './ReasoningBlock.js'
import { ToolCallCard } from './ToolCallCard.js'
import {
  DEFAULT_AI_LABELS,
  type AgentArtifactRef,
  type AgentMessage,
  type AgentMessagePart,
  type AgentMessageStatus,
  type AgentThreadProps,
  type AgentToolCallPart,
  type AiLabels,
  type ToolCallStatus
} from './types.js'
import {
  formatDurationMs,
  parseHighlightedCodeHtml,
  sanitizeExternalUrl,
  sanitizePreviewUrl,
  type SafeHighlightNode
} from './urlSafety.js'

const STICKY_BOTTOM_THRESHOLD = 48
const PROGRAMMATIC_SCROLL_FALLBACK_MS = 900
const HEADING_RE = /^\s{0,3}(#{1,4})\s+(.+?)(?:\s+#+\s*)?$/
const BLOCKQUOTE_RE = /^\s{0,3}>\s?(.*)$/
const UNORDERED_LIST_RE = /^\s*(?:[-*•])\s+(.+)$/
const ORDERED_LIST_RE = /^\s*\d+\.\s+(.+)$/
const HEADING_TAGS = { 1: 'h1', 2: 'h2', 3: 'h3', 4: 'h4' } as const
const SR_ONLY_STYLE: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
  border: 0
}

type GroupedPartItem =
  | {
      readonly kind: 'single'
      readonly part: AgentMessagePart
      readonly index: number
    }
  | {
      readonly kind: 'tool-group'
      readonly tools: readonly AgentToolCallPart[]
      readonly startIndex: number
    }

export function AgentThread({
  messages,
  groupToolCalls = true,
  renderMarkdown,
  highlightCode,
  renderToolPayload,
  renderMessageActions,
  onCopyMessage,
  onEditMessage,
  onSwitchBranch,
  onRegenerateMessage,
  onRetryMessage,
  onApproveToolCall,
  onRejectToolCall,
  onOpenArtifact,
  onClickCitation,
  activeArtifactId,
  starterPrompts,
  onSelectStarterPrompt,
  followUpPrompts,
  onSelectFollowUp,
  composer,
  emptyState,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  ref,
  ...rest
}: AgentThreadProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(() => ({ ...DEFAULT_AI_LABELS, ...customLabels }), [customLabels])

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const stickyBottomRef = useRef(true)
  const programmaticScrollRef = useRef(false)
  const programmaticTimerRef = useRef<number | null>(null)
  const [showJumpButton, setShowJumpButton] = useState(false)
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null)
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [editingBranchIndex, setEditingBranchIndex] = useState<number | undefined>(undefined)
  const [editDraft, setEditDraft] = useState('')
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  const clearProgrammaticScroll = useCallback(() => {
    programmaticScrollRef.current = false
    if (programmaticTimerRef.current !== null) {
      window.clearTimeout(programmaticTimerRef.current)
      programmaticTimerRef.current = null
    }
  }, [])

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      clearProgrammaticScroll()
    },
    [clearProgrammaticScroll]
  )

  const exitEditMode = useCallback((messageId: string | null, restoreFocus: boolean) => {
    setEditingMessageId(null)
    setEditingBranchIndex(undefined)
    setEditDraft('')
    if (restoreFocus && messageId) {
      window.requestAnimationFrame(() => {
        const container = contentRef.current
        if (!container) return
        const triggers = container.querySelectorAll<HTMLElement>('[data-edit-message-id]')
        for (const el of Array.from(triggers)) {
          if (el.dataset.editMessageId === messageId) {
            el.focus()
            break
          }
        }
      })
    }
  }, [])

  // Focus inline edit textarea only when entering edit mode (never steal focus on subsequent messages updates).
  useEffect(() => {
    if (!editingMessageId) return
    const frame = window.requestAnimationFrame(() => {
      const el = editTextareaRef.current
      if (el) {
        el.focus()
        const len = el.value.length
        el.setSelectionRange(len, len)
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [editingMessageId])

  // Cancel inline edit if the message disappears, starts streaming, loses onEditMessage, or switches branches.
  useEffect(() => {
    if (!editingMessageId) return
    const target = messages.find((m) => m.id === editingMessageId)
    if (
      !onEditMessage ||
      !target ||
      target.status === 'streaming' ||
      target.branchIndex !== editingBranchIndex
    ) {
      setEditingMessageId(null)
      setEditingBranchIndex(undefined)
      setEditDraft('')
    }
  }, [editingMessageId, editingBranchIndex, messages, onEditMessage])

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'auto') => {
      const el = viewportRef.current
      if (!el) return
      stickyBottomRef.current = true
      setShowJumpButton(false)
      const resolvedBehavior: ScrollBehavior =
        behavior === 'smooth' && prefersReducedMotion() ? 'auto' : behavior
      if (resolvedBehavior === 'smooth') {
        clearProgrammaticScroll()
        programmaticScrollRef.current = true
        programmaticTimerRef.current = window.setTimeout(() => {
          programmaticScrollRef.current = false
          programmaticTimerRef.current = null
        }, PROGRAMMATIC_SCROLL_FALLBACK_MS)
      } else {
        clearProgrammaticScroll()
      }
      if (typeof el.scrollTo === 'function') {
        el.scrollTo({ top: el.scrollHeight, behavior: resolvedBehavior })
      } else {
        el.scrollTop = el.scrollHeight
      }
    },
    [clearProgrammaticScroll]
  )

  const handleScroll = useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const atBottom = distanceFromBottom <= STICKY_BOTTOM_THRESHOLD
    if (programmaticScrollRef.current) {
      if (atBottom) {
        clearProgrammaticScroll()
      }
      return
    }
    stickyBottomRef.current = atBottom
    setShowJumpButton(!atBottom && el.scrollHeight > el.clientHeight + STICKY_BOTTOM_THRESHOLD)
  }, [clearProgrammaticScroll])

  // Ensure user upward wheel/touch always interrupts programmatic smooth scroll and scrollend clears the guard.
  useEffect(() => {
    const viewportEl = viewportRef.current
    if (!viewportEl) return
    const handleWheel = (event: WheelEvent): void => {
      if (event.deltaY < 0) {
        clearProgrammaticScroll()
      }
    }
    const handleTouchStart = (): void => {
      clearProgrammaticScroll()
    }
    const handleScrollEnd = (): void => {
      clearProgrammaticScroll()
    }
    viewportEl.addEventListener('wheel', handleWheel, { passive: true })
    viewportEl.addEventListener('touchstart', handleTouchStart, {
      passive: true
    })
    viewportEl.addEventListener('scrollend', handleScrollEnd)
    return () => {
      viewportEl.removeEventListener('wheel', handleWheel)
      viewportEl.removeEventListener('touchstart', handleTouchStart)
      viewportEl.removeEventListener('scrollend', handleScrollEnd)
      clearProgrammaticScroll()
    }
  }, [clearProgrammaticScroll])

  // Keep pinned to bottom when content or viewport resizes (e.g., streaming growth or composer expansion),
  // and re-pin when content collapses to fit within the viewport.
  useEffect(() => {
    const contentEl = contentRef.current
    const viewportEl = viewportRef.current
    if ((!contentEl && !viewportEl) || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const viewport = viewportRef.current
      if (!viewport) return
      if (stickyBottomRef.current) {
        scrollToBottom('auto')
      } else if (viewport.scrollHeight <= viewport.clientHeight + STICKY_BOTTOM_THRESHOLD) {
        stickyBottomRef.current = true
        setShowJumpButton(false)
      }
    })
    if (contentEl) observer.observe(contentEl)
    if (viewportEl) observer.observe(viewportEl)
    return () => observer.disconnect()
  }, [scrollToBottom])

  const lastMessage = messages[messages.length - 1]
  const lastPartsSignature = lastMessage?.parts
    ? lastMessage.parts
        .map((part) => {
          if (part.type === 'text') return `t${part.text.length}`
          if (part.type === 'reasoning') return `r${part.content.length}:${part.status ?? ''}`
          if (part.type === 'tool-call') return `c${part.status}:${part.error?.length ?? 0}`
          return `a${part.artifact.id}`
        })
        .join(',')
    : ''
  const scrollSignal = `${messages.length}:${lastMessage?.id ?? ''}:${lastMessage?.status ?? ''}:${lastMessage?.content?.length ?? 0}:${lastPartsSignature}`

  const lastUserMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i]
      if (msg?.role === 'user') return msg.id
    }
    return null
  }, [messages])
  const prevLastUserMessageIdRef = useRef<string | null>(lastUserMessageId)

  useEffect(() => {
    if (messages.length === 0) {
      prevLastUserMessageIdRef.current = null
      clearProgrammaticScroll()
      stickyBottomRef.current = true
      setShowJumpButton(false)
      return
    }

    const userMessageAppended =
      lastUserMessageId !== null && lastUserMessageId !== prevLastUserMessageIdRef.current
    prevLastUserMessageIdRef.current = lastUserMessageId

    if (userMessageAppended || stickyBottomRef.current) {
      scrollToBottom('auto')
    }
  }, [messages.length, lastUserMessageId, scrollSignal, scrollToBottom, clearProgrammaticScroll])

  const hasStreamingMessage = messages.some((m) => m.status === 'streaming')

  // Emit only discrete assistant lifecycle transitions to assistive technology (never per-token updates).
  const latestAssistant = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i]
      if (msg?.role === 'assistant') return msg
    }
    return undefined
  }, [messages])

  const latestAssistantId = latestAssistant?.id ?? null
  const latestAssistantStatus = latestAssistant?.status
  const latestAssistantAuthor = latestAssistant?.authorLabel ?? labels.assistantDefaultName
  const latestAssistantError = latestAssistant?.errorMessage

  const [liveAnnouncement, setLiveAnnouncement] = useState('')
  const prevAssistantRef = useRef<{
    readonly id: string | null
    readonly status: AgentMessageStatus | undefined
  }>({
    id: latestAssistantId,
    status: latestAssistantStatus
  })

  useEffect(() => {
    const prev = prevAssistantRef.current
    prevAssistantRef.current = {
      id: latestAssistantId,
      status: latestAssistantStatus
    }

    if (latestAssistantId === null) {
      setLiveAnnouncement('')
      return
    }

    if (latestAssistantId === prev.id && latestAssistantStatus === prev.status) {
      return
    }

    if (latestAssistantStatus === 'streaming') {
      setLiveAnnouncement(`${latestAssistantAuthor}: ${labels.thinking}`)
    } else if (latestAssistantStatus === 'aborted') {
      setLiveAnnouncement(`${latestAssistantAuthor}: ${labels.streamingStopped}`)
    } else if (latestAssistantStatus === 'error') {
      setLiveAnnouncement(`${latestAssistantAuthor}: ${latestAssistantError ?? labels.toolError}`)
    } else {
      setLiveAnnouncement(`${latestAssistantAuthor}: ${labels.toolSuccess}`)
    }
  }, [
    latestAssistantId,
    latestAssistantStatus,
    latestAssistantAuthor,
    latestAssistantError,
    labels.thinking,
    labels.streamingStopped,
    labels.toolError,
    labels.toolSuccess
  ])

  const handleCopy = useCallback(
    (message: AgentMessage) => {
      const plain = extractMessagePlainText(message)
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(plain).catch(() => {
          // Why: Clipboard write may fail in non-secure origins or headless jsdom environments.
        })
      }
      onCopyMessage?.(message, plain)
      setCopiedMessageId(message.id)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        setCopiedMessageId(null)
      }, 1600)
    },
    [onCopyMessage]
  )

  const showFollowUps =
    !hasStreamingMessage &&
    messages.length > 0 &&
    Boolean(followUpPrompts && followUpPrompts.length > 0)

  return (
    <div
      {...rest}
      ref={ref}
      role={rest.role ?? 'region'}
      dir={resolvedDir}
      aria-label={
        rest['aria-labelledby'] ? rest['aria-label'] : (rest['aria-label'] ?? labels.threadRegion)
      }
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="thread-root"
      className={cx(!unstyled && 'kumi-ai-thread', classNames?.root, className) || undefined}
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        style={unstyled ? SR_ONLY_STYLE : undefined}
        className={cx(!unstyled && 'kumi-sr-only') || undefined}
      >
        {liveAnnouncement}
      </div>

      <div
        ref={viewportRef}
        data-slot="thread-viewport"
        className={cx(!unstyled && 'kumi-ai-thread-viewport', classNames?.viewport) || undefined}
        onScroll={handleScroll}
      >
        <div
          ref={contentRef}
          role="log"
          aria-live="off"
          aria-busy={hasStreamingMessage || undefined}
          data-slot="thread-list"
          data-empty={messages.length === 0 ? '' : undefined}
          className={cx(!unstyled && 'kumi-ai-thread-list', classNames?.list) || undefined}
        >
          {messages.length === 0 ? (
            <div
              data-slot="thread-empty"
              className={cx(!unstyled && 'kumi-ai-empty', classNames?.emptyState) || undefined}
            >
              {emptyState ?? (
                <div className={cx(!unstyled && 'kumi-ai-empty-inner') || undefined}>
                  <span
                    className={cx(!unstyled && 'kumi-ai-empty-badge') || undefined}
                    aria-hidden="true"
                  >
                    <Sparkles size={18} aria-hidden="true" />
                  </span>
                  <h2 className={cx(!unstyled && 'kumi-ai-empty-title') || undefined}>
                    {labels.emptyTitle}
                  </h2>
                  <p className={cx(!unstyled && 'kumi-ai-empty-desc') || undefined}>
                    {labels.emptyDescription}
                  </p>
                  {starterPrompts && starterPrompts.length > 0 ? (
                    <div className={cx(!unstyled && 'kumi-ai-starter-grid') || undefined}>
                      {starterPrompts.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className={cx(!unstyled && 'kumi-ai-starter-card') || undefined}
                          onClick={() => onSelectStarterPrompt?.(item)}
                        >
                          <div className={cx(!unstyled && 'kumi-ai-starter-head') || undefined}>
                            {item.icon ? (
                              <span
                                className={cx(!unstyled && 'kumi-ai-starter-icon') || undefined}
                                aria-hidden="true"
                              >
                                {item.icon}
                              </span>
                            ) : null}
                            <span className={cx(!unstyled && 'kumi-ai-starter-title') || undefined}>
                              {item.title}
                            </span>
                          </div>
                          {item.subtitle ? (
                            <span className={cx(!unstyled && 'kumi-ai-starter-sub') || undefined}>
                              {item.subtitle}
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          ) : (
            <>
              {messages.map((message) => {
                const parts = resolveMessageParts(message)
                const groupedParts = groupConsecutiveToolParts(parts, groupToolCalls)
                const isStreaming = message.status === 'streaming'
                const isCopied = copiedMessageId === message.id
                const isEditing = editingMessageId === message.id
                const plainText = extractMessagePlainText(message)
                const author =
                  message.authorLabel ??
                  (message.role === 'user'
                    ? labels.userDefaultName
                    : message.role === 'assistant'
                      ? labels.assistantDefaultName
                      : labels.systemDefaultName)

                const branchCount = message.branchCount ?? 0
                const showBranchSwitcher = branchCount > 1 && Boolean(onSwitchBranch)
                const safeBranchIdx =
                  branchCount > 1
                    ? Math.max(0, Math.min(branchCount - 1, message.branchIndex ?? 0))
                    : 0

                const metaItems = formatMessageMeta(message.meta)

                return (
                  <article
                    key={message.id}
                    data-slot="thread-message"
                    data-role={message.role}
                    data-status={message.status ?? 'complete'}
                    data-editing={isEditing ? '' : undefined}
                    aria-label={author}
                    className={cx(!unstyled && 'kumi-ai-message', classNames?.message) || undefined}
                  >
                    {message.role === 'assistant' ? (
                      <div className={cx(!unstyled && 'kumi-ai-message-head') || undefined}>
                        <span
                          className={cx(!unstyled && 'kumi-ai-avatar') || undefined}
                          aria-hidden="true"
                        >
                          {message.avatar ?? <Sparkles size={12.5} aria-hidden="true" />}
                        </span>
                        <span className={cx(!unstyled && 'kumi-ai-author') || undefined}>
                          {author}
                        </span>
                        {message.timestamp ? (
                          <span className={cx(!unstyled && 'kumi-ai-timestamp') || undefined}>
                            {message.timestamp}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <div
                      data-slot="thread-bubble"
                      className={cx(!unstyled && 'kumi-ai-bubble', classNames?.bubble) || undefined}
                    >
                      {message.attachments && message.attachments.length > 0 ? (
                        <div className={cx(!unstyled && 'kumi-ai-msg-attachments') || undefined}>
                          {message.attachments.map((att) => {
                            const safeThumb = sanitizePreviewUrl(att.previewUrl)
                            return (
                              <span
                                key={att.id}
                                data-has-preview={safeThumb ? '' : undefined}
                                className={cx(!unstyled && 'kumi-ai-attachment-chip') || undefined}
                              >
                                {safeThumb ? (
                                  <img
                                    src={safeThumb}
                                    alt=""
                                    aria-hidden="true"
                                    className={
                                      cx(!unstyled && 'kumi-ai-attachment-thumb') || undefined
                                    }
                                  />
                                ) : (
                                  <FileText size={12} aria-hidden="true" />
                                )}
                                <span
                                  className={
                                    cx(!unstyled && 'kumi-ai-attachment-name') || undefined
                                  }
                                >
                                  {att.name}
                                </span>
                              </span>
                            )
                          })}
                        </div>
                      ) : null}

                      {isEditing ? (
                        <div className={cx(!unstyled && 'kumi-ai-edit-wrap') || undefined}>
                          <textarea
                            ref={editTextareaRef}
                            rows={Math.max(2, Math.min(8, editDraft.split('\n').length + 1))}
                            value={editDraft}
                            aria-label={labels.edit}
                            className={cx(!unstyled && 'kumi-ai-edit-textarea') || undefined}
                            onChange={(event) => setEditDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.nativeEvent.isComposing || event.keyCode === 229) {
                                return
                              }
                              if (event.key === 'Escape') {
                                event.preventDefault()
                                event.stopPropagation()
                                exitEditMode(message.id, true)
                              } else if (
                                (event.metaKey || event.ctrlKey) &&
                                event.key === 'Enter'
                              ) {
                                event.preventDefault()
                                const trimmed = editDraft.trim()
                                if (trimmed) {
                                  onEditMessage?.(message, trimmed)
                                  exitEditMode(message.id, true)
                                }
                              }
                            }}
                          />
                          <div className={cx(!unstyled && 'kumi-ai-edit-actions') || undefined}>
                            <button
                              type="button"
                              className={cx(!unstyled && 'kumi-ai-edit-cancel-btn') || undefined}
                              onClick={() => exitEditMode(message.id, true)}
                            >
                              {labels.cancel}
                            </button>
                            <button
                              type="button"
                              disabled={editDraft.trim().length === 0}
                              className={cx(!unstyled && 'kumi-ai-edit-save-btn') || undefined}
                              onClick={() => {
                                const trimmed = editDraft.trim()
                                if (!trimmed) return
                                onEditMessage?.(message, trimmed)
                                exitEditMode(message.id, true)
                              }}
                            >
                              {labels.saveAndResend}
                            </button>
                          </div>
                        </div>
                      ) : (
                        groupedParts.map((entry, gIdx) => {
                          const isLastGroupEntry = gIdx === groupedParts.length - 1

                          if (entry.kind === 'tool-group') {
                            const groupKey = `${message.id}-b${message.branchIndex ?? 0}-tg-${entry.startIndex}-${entry.tools[0]?.id ?? gIdx}`
                            return (
                              <ToolCallGroup
                                key={groupKey}
                                tools={entry.tools}
                                message={message}
                                labels={labels}
                                unstyled={unstyled}
                                groupClassName={classNames?.toolGroup}
                                onOpenArtifact={onOpenArtifact}
                                onApproveToolCall={onApproveToolCall}
                                onRejectToolCall={onRejectToolCall}
                                renderToolPayload={renderToolPayload}
                              />
                            )
                          }

                          const part = entry.part
                          const isLastPart = entry.index === parts.length - 1 && isLastGroupEntry
                          const partKey =
                            part.id ??
                            `${message.id}-b${message.branchIndex ?? 0}-part-${entry.index}`

                          if (part.type === 'reasoning') {
                            return (
                              <ReasoningBlock
                                key={partKey}
                                title={part.title}
                                content={part.content}
                                status={
                                  part.status ??
                                  (isStreaming && isLastPart ? 'streaming' : 'complete')
                                }
                                durationMs={part.durationMs}
                                labels={labels}
                                unstyled={unstyled}
                              />
                            )
                          }

                          if (part.type === 'tool-call') {
                            return (
                              <ToolCallCard
                                key={partKey}
                                name={part.name}
                                summary={part.summary}
                                status={part.status}
                                durationMs={part.durationMs}
                                input={part.input}
                                output={part.output}
                                error={part.error}
                                approvalNote={part.approvalNote}
                                onApprove={
                                  onApproveToolCall
                                    ? () => onApproveToolCall(part, message)
                                    : undefined
                                }
                                onReject={
                                  onRejectToolCall
                                    ? () => onRejectToolCall(part, message)
                                    : undefined
                                }
                                renderPayload={
                                  renderToolPayload
                                    ? (payload, section) =>
                                        renderToolPayload(payload, section, part)
                                    : undefined
                                }
                                icon={part.icon}
                                artifact={part.artifact}
                                onOpenArtifact={onOpenArtifact}
                                labels={labels}
                                unstyled={unstyled}
                              />
                            )
                          }

                          if (part.type === 'artifact') {
                            const isActiveArtifact = activeArtifactId === part.artifact.id
                            const artifactCardBody = (
                              <>
                                <span
                                  className={cx(!unstyled && 'kumi-ai-artifact-icon') || undefined}
                                  aria-hidden="true"
                                >
                                  {part.artifact.icon ?? <FileCode2 size={15} aria-hidden="true" />}
                                </span>
                                <span
                                  className={cx(!unstyled && 'kumi-ai-artifact-info') || undefined}
                                >
                                  <span
                                    className={
                                      cx(!unstyled && 'kumi-ai-artifact-title') || undefined
                                    }
                                  >
                                    {part.artifact.title}
                                  </span>
                                  {part.artifact.subtitle || part.artifact.kind ? (
                                    <span
                                      className={
                                        cx(!unstyled && 'kumi-ai-artifact-sub') || undefined
                                      }
                                    >
                                      {part.artifact.subtitle ?? part.artifact.kind}
                                    </span>
                                  ) : null}
                                </span>
                                {onOpenArtifact ? (
                                  <ArrowUpRight
                                    size={14}
                                    className={
                                      cx(!unstyled && 'kumi-ai-artifact-arrow') || undefined
                                    }
                                    aria-hidden="true"
                                  />
                                ) : null}
                              </>
                            )

                            if (!onOpenArtifact) {
                              return (
                                <div
                                  key={partKey}
                                  data-slot="artifact-card"
                                  data-active={isActiveArtifact ? '' : undefined}
                                  data-interactive="false"
                                  className={
                                    cx(
                                      !unstyled && 'kumi-ai-artifact-card',
                                      classNames?.artifactCard
                                    ) || undefined
                                  }
                                >
                                  {artifactCardBody}
                                </div>
                              )
                            }

                            return (
                              <button
                                key={partKey}
                                type="button"
                                data-slot="artifact-card"
                                data-active={isActiveArtifact ? '' : undefined}
                                aria-label={`${labels.openArtifact}: ${part.artifact.title}`}
                                className={
                                  cx(
                                    !unstyled && 'kumi-ai-artifact-card',
                                    classNames?.artifactCard
                                  ) || undefined
                                }
                                onClick={() => onOpenArtifact(part.artifact)}
                              >
                                {artifactCardBody}
                              </button>
                            )
                          }

                          const showInlineCaret = isStreaming && isLastPart
                          return (
                            <div
                              key={partKey}
                              className={cx(!unstyled && 'kumi-ai-text-part') || undefined}
                            >
                              {renderMarkdown ? (
                                <>
                                  {renderMarkdown(part.text, message)}
                                  {showInlineCaret ? (
                                    <span
                                      className={cx(!unstyled && 'kumi-ai-caret') || undefined}
                                      aria-hidden="true"
                                    />
                                  ) : null}
                                </>
                              ) : (
                                <FallbackFormattedText
                                  text={part.text}
                                  highlightCode={highlightCode}
                                  copyLabel={labels.copy}
                                  copiedLabel={labels.copied}
                                  wrapLabel={labels.wrapLines}
                                  unwrapLabel={labels.unwrapLines}
                                  streaming={showInlineCaret}
                                  unstyled={unstyled}
                                />
                              )}
                            </div>
                          )
                        })
                      )}

                      {isStreaming && parts.length === 0 ? (
                        <span
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-ai-streaming-dots') || undefined}
                        >
                          <span />
                          <span />
                          <span />
                        </span>
                      ) : null}

                      {/* Inline Citation Chips */}
                      {!isEditing && message.citations && message.citations.length > 0 ? (
                        <div
                          role="group"
                          data-slot="thread-citations"
                          aria-label={labels.citations}
                          className={
                            cx(!unstyled && 'kumi-ai-citations', classNames?.citations) || undefined
                          }
                        >
                          {message.citations.map((citation, cIdx) => {
                            const handleCitationActivate = (): void => {
                              if (onClickCitation) {
                                onClickCitation(citation, message)
                              } else if (citation.artifact && onOpenArtifact) {
                                onOpenArtifact(citation.artifact)
                              }
                            }
                            const isClickable = Boolean(
                              onClickCitation || (citation.artifact && onOpenArtifact)
                            )
                            const safeHref = sanitizeExternalUrl(citation.href)
                            const chipInner = (
                              <>
                                <span
                                  className={cx(!unstyled && 'kumi-ai-citation-index') || undefined}
                                >
                                  {cIdx + 1}
                                </span>
                                <span
                                  className={cx(!unstyled && 'kumi-ai-citation-label') || undefined}
                                >
                                  {citation.label}
                                </span>
                                {isClickable || safeHref ? (
                                  <ArrowUpRight
                                    size={11}
                                    aria-hidden="true"
                                    className={
                                      cx(!unstyled && 'kumi-ai-citation-arrow') || undefined
                                    }
                                  />
                                ) : null}
                              </>
                            )

                            if (isClickable) {
                              return (
                                <button
                                  key={citation.id}
                                  type="button"
                                  title={citation.excerpt ?? citation.title ?? citation.label}
                                  className={cx(!unstyled && 'kumi-ai-citation-chip') || undefined}
                                  onClick={handleCitationActivate}
                                >
                                  {chipInner}
                                </button>
                              )
                            }
                            if (safeHref) {
                              return (
                                <a
                                  key={citation.id}
                                  href={safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={citation.excerpt ?? citation.title ?? citation.label}
                                  className={cx(!unstyled && 'kumi-ai-citation-chip') || undefined}
                                >
                                  {chipInner}
                                </a>
                              )
                            }
                            return (
                              <span
                                key={citation.id}
                                data-interactive="false"
                                title={citation.excerpt ?? citation.title ?? citation.label}
                                className={cx(!unstyled && 'kumi-ai-citation-chip') || undefined}
                              >
                                {chipInner}
                              </span>
                            )
                          })}
                        </div>
                      ) : null}

                      {message.status === 'aborted' ? (
                        <div className={cx(!unstyled && 'kumi-ai-aborted-note') || undefined}>
                          {labels.streamingStopped}
                        </div>
                      ) : null}

                      {message.status === 'error' ? (
                        <div
                          role="alert"
                          className={cx(!unstyled && 'kumi-ai-error-banner') || undefined}
                        >
                          <AlertCircle size={14} aria-hidden="true" />
                          <span>{message.errorMessage ?? labels.toolError}</span>
                          {onRetryMessage ? (
                            <button
                              type="button"
                              className={cx(!unstyled && 'kumi-ai-retry-btn') || undefined}
                              onClick={() => onRetryMessage(message)}
                            >
                              <RotateCcw size={12} aria-hidden="true" />
                              <span>{labels.retry}</span>
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    {!isStreaming && !isEditing && message.role !== 'system' ? (
                      <div
                        data-slot="thread-actions"
                        className={
                          cx(!unstyled && 'kumi-ai-actions', classNames?.actions) || undefined
                        }
                      >
                        {showBranchSwitcher ? (
                          <div
                            data-slot="branch-switcher"
                            className={
                              cx(
                                !unstyled && 'kumi-ai-branch-switcher',
                                classNames?.branchSwitcher
                              ) || undefined
                            }
                          >
                            <button
                              type="button"
                              aria-label={labels.previousVersion}
                              disabled={safeBranchIdx <= 0}
                              className={cx(!unstyled && 'kumi-ai-branch-btn') || undefined}
                              onClick={() => onSwitchBranch?.(message, safeBranchIdx - 1)}
                            >
                              <ChevronLeft
                                size={12}
                                aria-hidden="true"
                                className={cx(!unstyled && 'kumi-ai-branch-chevron') || undefined}
                              />
                            </button>
                            <span className={cx(!unstyled && 'kumi-ai-branch-count') || undefined}>
                              {`${safeBranchIdx + 1} / ${branchCount}`}
                            </span>
                            <button
                              type="button"
                              aria-label={labels.nextVersion}
                              disabled={safeBranchIdx >= branchCount - 1}
                              className={cx(!unstyled && 'kumi-ai-branch-btn') || undefined}
                              onClick={() => onSwitchBranch?.(message, safeBranchIdx + 1)}
                            >
                              <ChevronRight
                                size={12}
                                aria-hidden="true"
                                className={cx(!unstyled && 'kumi-ai-branch-chevron') || undefined}
                              />
                            </button>
                          </div>
                        ) : null}

                        {message.role === 'user' && message.timestamp ? (
                          <span className={cx(!unstyled && 'kumi-ai-timestamp') || undefined}>
                            {message.timestamp}
                          </span>
                        ) : null}

                        {plainText.length > 0 ? (
                          <IconButtonAdapter
                            label={isCopied ? labels.copied : labels.copy}
                            icon={
                              isCopied ? (
                                <Check size={13} aria-hidden="true" />
                              ) : (
                                <Copy size={13} aria-hidden="true" />
                              )
                            }
                            unstyled={unstyled}
                            className={cx(!unstyled && 'kumi-ai-action-btn') || undefined}
                            onClick={() => handleCopy(message)}
                          />
                        ) : null}

                        {message.role === 'user' && onEditMessage ? (
                          <IconButtonAdapter
                            label={labels.edit}
                            icon={<Pencil size={12.5} aria-hidden="true" />}
                            data-edit-message-id={message.id}
                            unstyled={unstyled}
                            className={cx(!unstyled && 'kumi-ai-action-btn') || undefined}
                            onClick={() => {
                              setEditingMessageId(message.id)
                              setEditingBranchIndex(message.branchIndex)
                              setEditDraft(plainText)
                            }}
                          />
                        ) : null}

                        {message.role === 'assistant' && onRegenerateMessage ? (
                          <IconButtonAdapter
                            label={labels.regenerate}
                            icon={<RefreshCw size={13} aria-hidden="true" />}
                            unstyled={unstyled}
                            className={cx(!unstyled && 'kumi-ai-action-btn') || undefined}
                            onClick={() => onRegenerateMessage(message)}
                          />
                        ) : null}

                        {renderMessageActions ? renderMessageActions(message) : null}

                        {metaItems.length > 0 ? (
                          <div
                            data-slot="thread-meta"
                            className={
                              cx(!unstyled && 'kumi-ai-meta', classNames?.meta) || undefined
                            }
                          >
                            {metaItems.map((item, mIdx) => (
                              <Fragment key={`${item}-${mIdx}`}>
                                {mIdx > 0 ? (
                                  <span
                                    className={cx(!unstyled && 'kumi-ai-meta-sep') || undefined}
                                    aria-hidden="true"
                                  >
                                    ·
                                  </span>
                                ) : null}
                                <span>{item}</span>
                              </Fragment>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                )
              })}

              {/* Follow-up Suggestion Chips */}
              {showFollowUps && followUpPrompts ? (
                <div
                  role="group"
                  aria-label={labels.followUps}
                  data-slot="thread-followups"
                  className={
                    cx(!unstyled && 'kumi-ai-followups', classNames?.followUps) || undefined
                  }
                >
                  {followUpPrompts.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={cx(!unstyled && 'kumi-ai-followup-chip') || undefined}
                      onClick={() => onSelectFollowUp?.(item)}
                    >
                      {item.icon ? (
                        <span
                          className={cx(!unstyled && 'kumi-ai-followup-icon') || undefined}
                          aria-hidden="true"
                        >
                          {item.icon}
                        </span>
                      ) : (
                        <Sparkles
                          size={11.5}
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-ai-followup-icon') || undefined}
                        />
                      )}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Floating "Jump to latest" pill when user scrolled up */}
      {showJumpButton ? (
        <div className={cx(!unstyled && 'kumi-ai-jump-wrap') || undefined}>
          <button
            type="button"
            data-slot="scroll-to-bottom"
            className={cx(!unstyled && 'kumi-ai-jump-btn', classNames?.scrollToBottom) || undefined}
            onClick={() => scrollToBottom('smooth')}
          >
            <ArrowDown size={13} aria-hidden="true" />
            <span>{labels.jumpToLatest}</span>
          </button>
        </div>
      ) : null}

      {/* Optional Sticky Composer Dock */}
      {composer ? (
        <div
          data-slot="composer-dock"
          className={
            cx(!unstyled && 'kumi-ai-composer-dock', classNames?.composerDock) || undefined
          }
        >
          <div className={cx(!unstyled && 'kumi-ai-composer-dock-inner') || undefined}>
            {composer}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function ToolCallGroup({
  tools,
  message,
  labels,
  unstyled,
  groupClassName,
  onOpenArtifact,
  onApproveToolCall,
  onRejectToolCall,
  renderToolPayload
}: {
  readonly tools: readonly AgentToolCallPart[]
  readonly message: AgentMessage
  readonly labels: AiLabels
  readonly unstyled: boolean
  readonly groupClassName?: string
  readonly onOpenArtifact?: (artifact: AgentArtifactRef) => void
  readonly onApproveToolCall?: (toolCall: AgentToolCallPart, message: AgentMessage) => void
  readonly onRejectToolCall?: (toolCall: AgentToolCallPart, message: AgentMessage) => void
  readonly renderToolPayload?: (
    payload: unknown,
    section: 'input' | 'output',
    toolCall: AgentToolCallPart
  ) => ReactNode
}): ReactNode {
  const bodyId = useId()
  const awaitingIds = useMemo(
    () => tools.filter((t) => t.status === 'awaiting-approval').map((t) => t.id),
    [tools]
  )
  const awaitingCount = awaitingIds.length
  const runningCount = tools.filter((t) => t.status === 'running').length
  const errorCount = tools.filter((t) => t.status === 'error').length
  const aggregateStatus: ToolCallStatus =
    awaitingCount > 0
      ? 'awaiting-approval'
      : runningCount > 0
        ? 'running'
        : errorCount > 0
          ? 'error'
          : tools.every((t) => t.status === 'success')
            ? 'success'
            : 'pending'

  const needsAttention =
    aggregateStatus === 'awaiting-approval' ||
    aggregateStatus === 'running' ||
    aggregateStatus === 'error'
  const [userChoice, setUserChoice] = useState<boolean | null>(null)
  const prevAwaitingSetRef = useRef<ReadonlySet<string>>(new Set(awaitingIds))

  // Always expose newly triggered human-in-the-loop approval gates even if the user collapsed the group earlier.
  useEffect(() => {
    const prevSet = prevAwaitingSetRef.current
    const hasNewAwaiting = awaitingIds.some((id) => !prevSet.has(id))
    prevAwaitingSetRef.current = new Set(awaitingIds)
    if (hasNewAwaiting) {
      setUserChoice(null)
    }
  }, [awaitingIds])

  const isOpen = userChoice !== null ? userChoice : needsAttention

  const totalDurationMs = tools.reduce((acc, t) => acc + (t.durationMs ?? 0), 0)
  const hasDuration = tools.some((t) => t.durationMs !== undefined)
  const heading =
    awaitingCount > 0
      ? labels.toolGroupAwaiting(awaitingCount)
      : runningCount > 0
        ? labels.toolGroupRunning(runningCount)
        : labels.toolGroupSummary(tools.length)

  return (
    <div
      data-slot="tool-group"
      data-status={aggregateStatus}
      data-open={isOpen ? '' : undefined}
      className={cx(!unstyled && 'kumi-ai-tool-group', groupClassName) || undefined}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? bodyId : undefined}
        className={cx(!unstyled && 'kumi-ai-tool-group-trigger') || undefined}
        onClick={() => setUserChoice(!isOpen)}
      >
        <span
          data-status={aggregateStatus}
          className={cx(!unstyled && 'kumi-ai-tool-status-icon') || undefined}
          role={aggregateStatus === 'error' ? 'img' : undefined}
          aria-label={aggregateStatus === 'error' ? labels.toolError : undefined}
          aria-hidden={aggregateStatus === 'error' ? undefined : 'true'}
        >
          {aggregateStatus === 'running' ? (
            <Loader2
              size={13}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-ai-spin') || undefined}
            />
          ) : aggregateStatus === 'awaiting-approval' ? (
            <ShieldAlert size={13} aria-hidden="true" />
          ) : aggregateStatus === 'error' ? (
            <AlertCircle size={13} aria-hidden="true" />
          ) : aggregateStatus === 'success' ? (
            <CheckCircle2 size={13} aria-hidden="true" />
          ) : (
            <Clock size={13} aria-hidden="true" />
          )}
        </span>

        <span className={cx(!unstyled && 'kumi-ai-tool-group-title') || undefined}>{heading}</span>

        <span className={cx(!unstyled && 'kumi-ai-tool-group-preview') || undefined}>
          {tools.map((t) => t.name).join(' · ')}
        </span>

        <span className={cx(!unstyled && 'kumi-ai-tool-meta') || undefined}>
          {hasDuration ? (
            <span className={cx(!unstyled && 'kumi-ai-tool-duration') || undefined}>
              {formatDurationMs(totalDurationMs)}
            </span>
          ) : null}
          <span
            className={cx(!unstyled && 'kumi-ai-disclosure-chevron') || undefined}
            aria-hidden="true"
          >
            {isOpen ? (
              <ChevronDown size={13} aria-hidden="true" />
            ) : (
              <ChevronRight size={13} aria-hidden="true" />
            )}
          </span>
        </span>
      </button>

      {isOpen ? (
        <div id={bodyId} className={cx(!unstyled && 'kumi-ai-tool-group-timeline') || undefined}>
          {tools.map((part) => (
            <div key={part.id} className={cx(!unstyled && 'kumi-ai-tool-group-node') || undefined}>
              <ToolCallCard
                name={part.name}
                summary={part.summary}
                status={part.status}
                durationMs={part.durationMs}
                input={part.input}
                output={part.output}
                error={part.error}
                approvalNote={part.approvalNote}
                onApprove={onApproveToolCall ? () => onApproveToolCall(part, message) : undefined}
                onReject={onRejectToolCall ? () => onRejectToolCall(part, message) : undefined}
                renderPayload={
                  renderToolPayload
                    ? (payload, section) => renderToolPayload(payload, section, part)
                    : undefined
                }
                icon={part.icon}
                artifact={part.artifact}
                onOpenArtifact={onOpenArtifact}
                labels={labels}
                unstyled={unstyled}
              />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function groupConsecutiveToolParts(
  parts: readonly AgentMessagePart[],
  enabled: boolean
): readonly GroupedPartItem[] {
  if (!enabled) {
    return parts.map((part, index) => ({ kind: 'single', part, index }))
  }
  const result: GroupedPartItem[] = []
  let idx = 0
  while (idx < parts.length) {
    const current = parts[idx]
    if (!current) break
    if (current.type === 'tool-call') {
      const batch: AgentToolCallPart[] = [current]
      const startIndex = idx
      idx += 1
      while (idx < parts.length) {
        const next = parts[idx]
        if (next && next.type === 'tool-call') {
          batch.push(next)
          idx += 1
        } else {
          break
        }
      }
      if (batch.length >= 2) {
        result.push({ kind: 'tool-group', tools: batch, startIndex })
      } else {
        result.push({ kind: 'single', part: current, index: startIndex })
      }
    } else {
      result.push({ kind: 'single', part: current, index: idx })
      idx += 1
    }
  }
  return result
}

function formatMessageMeta(meta: AgentMessage['meta']): readonly string[] {
  if (!meta) return []
  const items: string[] = []
  if (meta.model) items.push(meta.model)
  if (meta.tokens !== undefined) items.push(`${meta.tokens.toLocaleString('en-US')} tok`)
  if (meta.durationMs !== undefined) items.push(formatDurationMs(meta.durationMs))
  if (meta.cost) items.push(meta.cost)
  return items
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function resolveMessageParts(message: AgentMessage): readonly AgentMessagePart[] {
  if (message.parts && message.parts.length > 0) {
    return message.parts
  }
  if (message.content && message.content.length > 0) {
    return [{ type: 'text', text: message.content }]
  }
  return []
}

function extractMessagePlainText(message: AgentMessage): string {
  if (message.parts && message.parts.length > 0) {
    return message.parts
      .filter(
        (part): part is Extract<AgentMessagePart, { readonly type: 'text' }> => part.type === 'text'
      )
      .map((part) => part.text)
      .join('\n\n')
      .trim()
  }
  return (message.content ?? '').trim()
}

interface TextSegment {
  readonly kind: 'prose' | 'code'
  readonly text: string
  readonly lang?: string
}

type ProseBlock =
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3 | 4; readonly text: string }
  | { readonly kind: 'blockquote'; readonly paragraphs: readonly string[] }
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'ul'; readonly items: readonly string[] }
  | { readonly kind: 'ol'; readonly items: readonly string[] }

type RenderedSegment =
  | { readonly kind: 'code'; readonly text: string; readonly lang?: string }
  | { readonly kind: 'prose'; readonly blocks: readonly ProseBlock[] }

function parseCodeFences(input: string): readonly TextSegment[] {
  const lines = input.split(/\r?\n/)
  const segments: TextSegment[] = []
  let proseLines: string[] = []
  let inFence = false
  let fenceMarkerLen = 0
  let fenceLang: string | undefined
  let codeLines: string[] = []

  const flushProse = (): void => {
    if (proseLines.length > 0) {
      segments.push({ kind: 'prose', text: proseLines.join('\n') })
      proseLines = []
    }
  }

  const flushCode = (): void => {
    segments.push({
      kind: 'code',
      lang: fenceLang,
      text: codeLines.join('\n')
    })
    codeLines = []
    fenceLang = undefined
    fenceMarkerLen = 0
  }

  for (const line of lines) {
    if (!inFence) {
      const openMatch = /^\s{0,3}(`{3,})([^\n`]*)$/.exec(line)
      if (openMatch) {
        flushProse()
        inFence = true
        fenceMarkerLen = (openMatch[1] ?? '```').length
        const infoString = (openMatch[2] ?? '').trim()
        const firstToken = infoString.split(/\s+/)[0]
        fenceLang = firstToken && firstToken.length > 0 ? firstToken : undefined
        continue
      }
      proseLines.push(line)
    } else {
      const closeMatch = /^\s{0,3}(`{3,})\s*$/.exec(line)
      if (closeMatch && (closeMatch[1] ?? '').length >= fenceMarkerLen) {
        inFence = false
        flushCode()
        continue
      }
      codeLines.push(line)
    }
  }

  if (inFence) {
    flushCode()
  } else {
    flushProse()
  }

  return segments
}

function parseProseBlocks(prose: string): readonly ProseBlock[] {
  const lines = prose.split('\n')
  const blocks: ProseBlock[] = []
  let paragraphLines: string[] = []
  let blockquoteLines: string[] = []
  let listKind: 'ul' | 'ol' | null = null
  let listItems: string[] = []

  const flushParagraph = (): void => {
    if (paragraphLines.length > 0) {
      const text = paragraphLines.join('\n').trim()
      if (text.length > 0) {
        blocks.push({ kind: 'paragraph', text })
      }
      paragraphLines = []
    }
  }

  const flushBlockquote = (): void => {
    if (blockquoteLines.length === 0) return
    const paragraphs: string[] = []
    let current: string[] = []
    for (const qLine of blockquoteLines) {
      if (qLine.trim().length === 0) {
        if (current.length > 0) {
          paragraphs.push(current.join('\n').trim())
          current = []
        }
      } else {
        current.push(qLine)
      }
    }
    if (current.length > 0) {
      paragraphs.push(current.join('\n').trim())
    }
    if (paragraphs.length > 0) {
      blocks.push({ kind: 'blockquote', paragraphs })
    }
    blockquoteLines = []
  }

  const flushList = (): void => {
    if (listKind && listItems.length > 0) {
      blocks.push({ kind: listKind, items: listItems })
    }
    listKind = null
    listItems = []
  }

  for (const line of lines) {
    if (line.trim().length === 0) {
      flushParagraph()
      flushBlockquote()
      flushList()
      continue
    }

    const headingMatch = HEADING_RE.exec(line)
    if (headingMatch) {
      flushParagraph()
      flushBlockquote()
      flushList()
      const hashes = headingMatch[1]?.length ?? 1
      const level = hashes === 1 ? 1 : hashes === 2 ? 2 : hashes === 3 ? 3 : 4
      const text = (headingMatch[2] ?? '').trim()
      if (text.length > 0) {
        blocks.push({ kind: 'heading', level, text })
      }
      continue
    }

    const quoteMatch = BLOCKQUOTE_RE.exec(line)
    if (quoteMatch) {
      flushParagraph()
      flushList()
      blockquoteLines.push(quoteMatch[1] ?? '')
      continue
    }

    const ulMatch = UNORDERED_LIST_RE.exec(line)
    if (ulMatch) {
      flushParagraph()
      flushBlockquote()
      if (listKind !== 'ul') {
        flushList()
        listKind = 'ul'
      }
      listItems.push(ulMatch[1] ?? '')
      continue
    }

    const olMatch = ORDERED_LIST_RE.exec(line)
    if (olMatch) {
      flushParagraph()
      flushBlockquote()
      if (listKind !== 'ol') {
        flushList()
        listKind = 'ol'
      }
      listItems.push(olMatch[1] ?? '')
      continue
    }

    flushBlockquote()
    flushList()
    paragraphLines.push(line)
  }

  flushParagraph()
  flushBlockquote()
  flushList()
  return blocks
}

function renderSafeHighlightNodes(
  nodes: readonly SafeHighlightNode[],
  keyPrefix: string
): ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`
    if (node.type === 'text') {
      return <Fragment key={key}>{node.text}</Fragment>
    }
    if (node.tag === 'br') {
      return <br key={key} />
    }
    const Tag = node.tag
    return (
      <Tag key={key} className={node.className} {...node.dataAttrs}>
        {renderSafeHighlightNodes(node.children, key)}
      </Tag>
    )
  })
}

function buildHighlightedNodes(
  code: string,
  lang: string | undefined,
  highlightCode: ((code: string, lang: string) => string) | undefined
): readonly SafeHighlightNode[] | null {
  if (!highlightCode) return null
  try {
    const html = highlightCode(code, lang ?? '')
    if (typeof html !== 'string' || html.length === 0) return null
    return parseHighlightedCodeHtml(html)
  } catch {
    // Why: Faulty host highlighters must never break thread rendering; fall back to plain escaped text.
    return null
  }
}

function FallbackFormattedText({
  text,
  highlightCode,
  copyLabel,
  copiedLabel,
  wrapLabel,
  unwrapLabel,
  streaming,
  unstyled
}: {
  readonly text: string
  readonly highlightCode?: (code: string, lang: string) => string
  readonly copyLabel: string
  readonly copiedLabel: string
  readonly wrapLabel: string
  readonly unwrapLabel: string
  readonly streaming: boolean
  readonly unstyled: boolean
}): ReactNode {
  const renderedSegments = useMemo<readonly RenderedSegment[]>(() => {
    const out: RenderedSegment[] = []
    for (const seg of parseCodeFences(text)) {
      if (seg.kind === 'code') {
        out.push({ kind: 'code', lang: seg.lang, text: seg.text })
      } else {
        const blocks = parseProseBlocks(seg.text)
        if (blocks.length > 0) {
          out.push({ kind: 'prose', blocks })
        }
      }
    }
    return out
  }, [text])

  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)
  const [wrappedMap, setWrappedMap] = useState<Readonly<Record<number, boolean>>>({})
  const copyTimerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    },
    []
  )

  const handleCopyCode = (segIdx: number, codeText: string): void => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(codeText).catch(() => {
        // Why: Clipboard permission may be restricted in sandboxed frames.
      })
    }
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    setCopiedIdx(segIdx)
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null
      setCopiedIdx(null)
    }, 1500)
  }

  const caretNode = streaming ? (
    <span className={cx(!unstyled && 'kumi-ai-caret') || undefined} aria-hidden="true" />
  ) : null

  return (
    <div className={cx(!unstyled && 'kumi-ai-prose') || undefined}>
      {renderedSegments.length === 0 && caretNode ? (
        <p className={cx(!unstyled && 'kumi-ai-paragraph') || undefined}>{caretNode}</p>
      ) : null}

      {renderedSegments.map((segment, segIdx) => {
        const isLastSegment = segIdx === renderedSegments.length - 1

        if (segment.kind === 'code') {
          const isCopied = copiedIdx === segIdx
          const isWrapped = Boolean(wrappedMap[segIdx])
          const highlighted = buildHighlightedNodes(segment.text, segment.lang, highlightCode)
          return (
            <div
              key={`code-${segIdx}`}
              className={cx(!unstyled && 'kumi-ai-fenced-code') || undefined}
            >
              <div className={cx(!unstyled && 'kumi-ai-fenced-head') || undefined}>
                <span className={cx(!unstyled && 'kumi-ai-fenced-lang') || undefined}>
                  {segment.lang ?? 'code'}
                </span>
                <div className={cx(!unstyled && 'kumi-ai-fenced-actions') || undefined}>
                  <button
                    type="button"
                    aria-pressed={isWrapped}
                    aria-label={wrapLabel}
                    title={isWrapped ? unwrapLabel : wrapLabel}
                    data-active={isWrapped ? '' : undefined}
                    className={cx(!unstyled && 'kumi-ai-inline-copy') || undefined}
                    onClick={() =>
                      setWrappedMap((prev) => ({
                        ...prev,
                        [segIdx]: !prev[segIdx]
                      }))
                    }
                  >
                    <WrapText size={11.5} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={isCopied ? copiedLabel : copyLabel}
                    className={cx(!unstyled && 'kumi-ai-inline-copy') || undefined}
                    onClick={() => handleCopyCode(segIdx, segment.text)}
                  >
                    {isCopied ? (
                      <Check size={11.5} aria-hidden="true" />
                    ) : (
                      <Copy size={11.5} aria-hidden="true" />
                    )}
                    <span>{isCopied ? copiedLabel : copyLabel}</span>
                  </button>
                </div>
              </div>
              <pre
                data-wrap={isWrapped ? '' : undefined}
                className={cx(!unstyled && 'kumi-ai-code-block') || undefined}
              >
                <code data-highlighted={highlighted ? '' : undefined}>
                  {highlighted
                    ? renderSafeHighlightNodes(highlighted, `hl-${segIdx}`)
                    : segment.text}
                  {isLastSegment ? caretNode : null}
                </code>
              </pre>
            </div>
          )
        }

        return (
          <Fragment key={`prose-${segIdx}`}>
            {segment.blocks.map((block, bIdx) => {
              const isLastBlock = isLastSegment && bIdx === segment.blocks.length - 1
              if (block.kind === 'heading') {
                const HeadingTag = HEADING_TAGS[block.level]
                return (
                  <HeadingTag
                    key={`h-${bIdx}`}
                    data-level={block.level}
                    className={cx(!unstyled && 'kumi-ai-heading') || undefined}
                  >
                    {renderInlineFormatting(block.text, unstyled, `h-${segIdx}-${bIdx}`)}
                    {isLastBlock ? caretNode : null}
                  </HeadingTag>
                )
              }

              if (block.kind === 'blockquote') {
                return (
                  <blockquote
                    key={`bq-${bIdx}`}
                    className={cx(!unstyled && 'kumi-ai-blockquote') || undefined}
                  >
                    {block.paragraphs.map((para, pIdx) => {
                      const isLastPara = isLastBlock && pIdx === block.paragraphs.length - 1
                      return (
                        <p
                          key={`bqp-${pIdx}`}
                          className={cx(!unstyled && 'kumi-ai-paragraph') || undefined}
                        >
                          {renderInlineFormatting(para, unstyled, `bq-${segIdx}-${bIdx}-${pIdx}`)}
                          {isLastPara ? caretNode : null}
                        </p>
                      )
                    })}
                  </blockquote>
                )
              }

              if (block.kind === 'paragraph') {
                return (
                  <p
                    key={`p-${bIdx}`}
                    className={cx(!unstyled && 'kumi-ai-paragraph') || undefined}
                  >
                    {renderInlineFormatting(block.text, unstyled, `p-${segIdx}-${bIdx}`)}
                    {isLastBlock ? caretNode : null}
                  </p>
                )
              }

              const ListTag = block.kind
              return (
                <ListTag key={`${block.kind}-${bIdx}`}>
                  {block.items.map((item, iIdx) => {
                    const isLastItem = isLastBlock && iIdx === block.items.length - 1
                    return (
                      <li key={`li-${iIdx}`}>
                        {renderInlineFormatting(item, unstyled, `li-${segIdx}-${bIdx}-${iIdx}`)}
                        {isLastItem ? caretNode : null}
                      </li>
                    )
                  })}
                </ListTag>
              )
            })}
          </Fragment>
        )
      })}
    </div>
  )
}

interface InlineFormatOptions {
  readonly allowBold: boolean
  readonly allowItalic: boolean
  readonly allowLinks: boolean
}

const DEFAULT_INLINE_OPTIONS: InlineFormatOptions = {
  allowBold: true,
  allowItalic: true,
  allowLinks: true
}

function findBoldClose(text: string, from: number): number {
  let pos = from
  while (pos < text.length) {
    const ch = text[pos]
    if (ch === '\n') return -1
    if (ch === '`') {
      const tickEnd = text.indexOf('`', pos + 1)
      const nl = text.indexOf('\n', pos + 1)
      if (tickEnd !== -1 && (nl === -1 || tickEnd < nl)) {
        pos = tickEnd + 1
        continue
      }
    }
    if (ch === '*' && text[pos + 1] === '*') {
      if (text[pos + 2] === '*') {
        return pos + 1
      }
      return pos
    }
    pos += 1
  }
  return -1
}

function findItalicClose(text: string, from: number): number {
  if (from >= text.length) return -1
  const first = text[from] ?? ''
  if (first === '*' || first === '\n' || /\s/.test(first)) return -1

  let pos = from
  while (pos < text.length) {
    const ch = text[pos]
    if (ch === '\n') return -1
    if (ch === '`') {
      const tickEnd = text.indexOf('`', pos + 1)
      const nl = text.indexOf('\n', pos + 1)
      if (tickEnd !== -1 && (nl === -1 || tickEnd < nl)) {
        pos = tickEnd + 1
        continue
      }
    }
    if (ch === '*') {
      if (text[pos + 1] === '*') {
        const boldClose = findBoldClose(text, pos + 2)
        if (boldClose !== -1) {
          pos = boldClose + 2
          continue
        }
        pos += 2
        continue
      }
      const prev = text[pos - 1] ?? ''
      if (pos > from && !/\s/.test(prev)) {
        return pos
      }
    }
    pos += 1
  }
  return -1
}

function findLinkToken(
  text: string,
  from: number
): { readonly label: string; readonly rawUrl: string; readonly endIndex: number } | null {
  if (text[from] !== '[') return null
  let pos = from + 1
  let closeBracket = -1
  while (pos < text.length) {
    const ch = text[pos]
    if (ch === '\n' || ch === '[') return null
    if (ch === '`') {
      const tickEnd = text.indexOf('`', pos + 1)
      const nl = text.indexOf('\n', pos + 1)
      if (tickEnd !== -1 && (nl === -1 || tickEnd < nl)) {
        pos = tickEnd + 1
        continue
      }
    }
    if (ch === ']') {
      closeBracket = pos
      break
    }
    pos += 1
  }
  if (closeBracket <= from + 1 || text[closeBracket + 1] !== '(') return null

  const urlStart = closeBracket + 2
  let urlPos = urlStart
  let parenDepth = 0
  while (urlPos < text.length) {
    const ch = text[urlPos] ?? ''
    if (ch === '\n' || /\s/.test(ch)) return null
    if (ch === '(') {
      parenDepth += 1
    } else if (ch === ')') {
      if (parenDepth === 0) {
        const rawUrl = text.slice(urlStart, urlPos)
        if (rawUrl.length === 0) return null
        return {
          label: text.slice(from + 1, closeBracket),
          rawUrl,
          endIndex: urlPos + 1
        }
      }
      parenDepth -= 1
    }
    urlPos += 1
  }
  return null
}

function renderInlineFormatting(
  text: string,
  unstyled: boolean,
  keyPrefix = 'in',
  options: InlineFormatOptions = DEFAULT_INLINE_OPTIONS
): ReactNode {
  const nodes: ReactNode[] = []
  let pos = 0
  let keyIdx = 0

  while (pos < text.length) {
    const nextTick = text.indexOf('`', pos)
    const nextLink = options.allowLinks ? text.indexOf('[', pos) : -1
    const nextStar = options.allowBold || options.allowItalic ? text.indexOf('*', pos) : -1

    let nextIdx = -1
    let kind: 'tick' | 'link' | 'star' | null = null
    if (nextTick !== -1) {
      nextIdx = nextTick
      kind = 'tick'
    }
    if (nextLink !== -1 && (nextIdx === -1 || nextLink < nextIdx)) {
      nextIdx = nextLink
      kind = 'link'
    }
    if (nextStar !== -1 && (nextIdx === -1 || nextStar < nextIdx)) {
      nextIdx = nextStar
      kind = 'star'
    }

    if (kind === null || nextIdx === -1) {
      nodes.push(text.slice(pos))
      break
    }

    if (kind === 'tick') {
      const tickEnd = text.indexOf('`', nextIdx + 1)
      const nl = text.indexOf('\n', nextIdx + 1)
      if (tickEnd === -1 || (nl !== -1 && nl < tickEnd)) {
        nodes.push(text.slice(pos, nextIdx + 1))
        pos = nextIdx + 1
        continue
      }
      if (nextIdx > pos) {
        nodes.push(text.slice(pos, nextIdx))
      }
      const codeText = text.slice(nextIdx + 1, tickEnd)
      if (codeText.length === 0) {
        nodes.push('``')
      } else {
        nodes.push(
          <code
            key={`${keyPrefix}-ic-${keyIdx}`}
            className={cx(!unstyled && 'kumi-ai-inline-code') || undefined}
          >
            {codeText}
          </code>
        )
        keyIdx += 1
      }
      pos = tickEnd + 1
      continue
    }

    if (kind === 'link') {
      const link = findLinkToken(text, nextIdx)
      if (!link) {
        nodes.push(text.slice(pos, nextIdx + 1))
        pos = nextIdx + 1
        continue
      }
      if (nextIdx > pos) {
        nodes.push(text.slice(pos, nextIdx))
      }
      const safeHref = sanitizeExternalUrl(link.rawUrl)
      const childKey = `${keyPrefix}-lk-${keyIdx}`
      const labelNodes = renderInlineFormatting(link.label, unstyled, childKey, {
        ...options,
        allowLinks: false
      })
      if (safeHref) {
        nodes.push(
          <a
            key={childKey}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className={cx(!unstyled && 'kumi-ai-link') || undefined}
          >
            {labelNodes}
          </a>
        )
      } else {
        nodes.push(<Fragment key={childKey}>{labelNodes}</Fragment>)
      }
      keyIdx += 1
      pos = link.endIndex
      continue
    }

    // Star token: **bold** or *italic*
    const isDoubleStar = text[nextIdx + 1] === '*'
    if (isDoubleStar) {
      if (!options.allowBold) {
        nodes.push(text.slice(pos, nextIdx + 2))
        pos = nextIdx + 2
        continue
      }
      const boldEnd = findBoldClose(text, nextIdx + 2)
      if (boldEnd === -1 || boldEnd === nextIdx + 2) {
        nodes.push(text.slice(pos, nextIdx + 2))
        pos = nextIdx + 2
        continue
      }
      if (nextIdx > pos) {
        nodes.push(text.slice(pos, nextIdx))
      }
      const inner = text.slice(nextIdx + 2, boldEnd)
      const childKey = `${keyPrefix}-b-${keyIdx}`
      nodes.push(
        <strong key={childKey}>
          {renderInlineFormatting(inner, unstyled, childKey, {
            ...options,
            allowBold: false
          })}
        </strong>
      )
      keyIdx += 1
      pos = boldEnd + 2
      continue
    }

    if (!options.allowItalic) {
      nodes.push(text.slice(pos, nextIdx + 1))
      pos = nextIdx + 1
      continue
    }
    const italicEnd = findItalicClose(text, nextIdx + 1)
    if (italicEnd === -1 || italicEnd === nextIdx + 1) {
      nodes.push(text.slice(pos, nextIdx + 1))
      pos = nextIdx + 1
      continue
    }
    if (nextIdx > pos) {
      nodes.push(text.slice(pos, nextIdx))
    }
    const inner = text.slice(nextIdx + 1, italicEnd)
    const childKey = `${keyPrefix}-em-${keyIdx}`
    nodes.push(
      <em key={childKey}>
        {renderInlineFormatting(inner, unstyled, childKey, {
          ...options,
          allowItalic: false
        })}
      </em>
    )
    keyIdx += 1
    pos = italicEnd + 1
  }

  return nodes
}
