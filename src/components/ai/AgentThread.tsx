'use client'
// Turnkey stick-to-bottom Agent conversation thread orchestrating messages, quotes, structured attachments, AgentProcessTimeline, ReasoningBlock, collapsible ToolCallGroup timelines, HITL approvals, lossless inline editing, branching, citations, follow-ups, and PromptComposer.
import {
  AlertCircle,
  ArrowDown,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  FileCode2,
  Loader2,
  Pencil,
  RefreshCw,
  Reply,
  RotateCcw,
  ShieldAlert,
  Sparkles
} from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import {
  copyTextToClipboard,
  IconButtonAdapter,
  prefersReducedMotion,
  VISUALLY_HIDDEN_STYLE
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx, sanitizeDomId } from '../../utils/index.js'
import { AgentProcessTimeline } from './AgentProcessTimeline.js'
import { FallbackMarkdown } from './FallbackMarkdown.js'
import {
  MessageAttachmentsGrid,
  MessageInlineEditor,
  MessageQuoteBlock
} from './MessageContentBlocks.js'
import { ReasoningBlock } from './ReasoningBlock.js'
import { ToolCallCard } from './ToolCallCard.js'
import {
  DEFAULT_AI_LABELS,
  type AgentArtifactRef,
  type AgentAttachment,
  type AgentCollapseLongMessagesOptions,
  type AgentMessage,
  type AgentMessagePart,
  type AgentMessageStatus,
  type AgentThreadProps,
  type AgentToolCallPart,
  type AiLabels,
  type MessageQuoteRef,
  type ToolCallStatus
} from './types.js'
import { formatDurationMs, formatMessageDurationMs, sanitizeExternalUrl } from './urlSafety.js'

const STICKY_BOTTOM_THRESHOLD = 48
const PROGRAMMATIC_SCROLL_FALLBACK_MS = 900
const DEFAULT_COLLAPSE_MAX_HEIGHT = 260
const DEFAULT_COLLAPSE_MIN_CHARS = 520

interface ResolvedCollapseConfig {
  readonly maxHeight: number
  readonly minChars: number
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
  onEntityClick,
  renderEntityChip,
  collapseLongMessages = false,
  onCopyMessage,
  onEditMessage,
  onEditDraft,
  onQuoteMessage,
  onJumpToQuote,
  onPreviewAttachment,
  onSwitchBranch,
  onRegenerateMessage,
  onRetryMessage,
  onApproveToolCall,
  onRejectToolCall,
  onApproveStep,
  onRejectStep,
  onOpenSubagent,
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
  const collapseConfig = useMemo(
    () => resolveCollapseConfig(collapseLongMessages),
    [collapseLongMessages]
  )
  const rawBodyIdPrefix = useId()
  const bodyIdPrefix = sanitizeDomId('kumi-ai-msg-body', rawBodyIdPrefix)

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const stickyBottomRef = useRef(true)
  const programmaticScrollRef = useRef(false)
  const programmaticTimerRef = useRef<number | null>(null)
  const [showJumpButton, setShowJumpButton] = useState(false)
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null)
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null)
  const [expandedMessageKeys, setExpandedMessageKeys] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [editingBranchIndex, setEditingBranchIndex] = useState<number | undefined>(undefined)
  const [editDraft, setEditDraft] = useState('')
  const [editDraftAttachments, setEditDraftAttachments] = useState<readonly AgentAttachment[]>([])
  const [editDraftQuote, setEditDraftQuote] = useState<MessageQuoteRef | null>(null)
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const exitEditFocusFrameRef = useRef<number | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const highlightTimerRef = useRef<number | null>(null)
  const copyRequestIdRef = useRef(0)
  const mountedRef = useRef(true)

  const messageIdSet = useMemo(() => new Set(messages.map((m) => m.id)), [messages])

  const toggleMessageExpanded = useCallback((key: string) => {
    setExpandedMessageKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }, [])

  const clearProgrammaticScroll = useCallback(() => {
    programmaticScrollRef.current = false
    if (programmaticTimerRef.current !== null) {
      window.clearTimeout(programmaticTimerRef.current)
      programmaticTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
        highlightTimerRef.current = null
      }
      if (exitEditFocusFrameRef.current !== null) {
        window.cancelAnimationFrame(exitEditFocusFrameRef.current)
        exitEditFocusFrameRef.current = null
      }
      clearProgrammaticScroll()
    }
  }, [clearProgrammaticScroll])

  const handleJumpToQuote = useCallback(
    (targetMessageId: string, sourceMessage: AgentMessage) => {
      onJumpToQuote?.(targetMessageId, sourceMessage)
      const container = contentRef.current
      if (container) {
        const nodes = container.querySelectorAll<HTMLElement>('[data-message-id]')
        for (const node of Array.from(nodes)) {
          if (node.dataset.messageId === targetMessageId) {
            node.scrollIntoView?.({
              behavior: prefersReducedMotion() ? 'auto' : 'smooth',
              block: 'center'
            })
            break
          }
        }
      }
      if (messageIdSet.has(targetMessageId)) {
        setHighlightedMessageId(targetMessageId)
        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current)
        }
        highlightTimerRef.current = window.setTimeout(() => {
          highlightTimerRef.current = null
          if (mountedRef.current) {
            setHighlightedMessageId(null)
          }
        }, 1600)
      }
    },
    [onJumpToQuote, messageIdSet]
  )

  const exitEditMode = useCallback((messageId: string | null, restoreFocus: boolean) => {
    setEditingMessageId(null)
    setEditingBranchIndex(undefined)
    setEditDraft('')
    setEditDraftAttachments([])
    setEditDraftQuote(null)
    if (exitEditFocusFrameRef.current !== null) {
      window.cancelAnimationFrame(exitEditFocusFrameRef.current)
      exitEditFocusFrameRef.current = null
    }
    if (restoreFocus && messageId) {
      exitEditFocusFrameRef.current = window.requestAnimationFrame(() => {
        exitEditFocusFrameRef.current = null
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

  // Cancel inline edit if the message disappears, starts streaming, loses edit callbacks, or switches branches.
  useEffect(() => {
    if (!editingMessageId) return
    const target = messages.find((m) => m.id === editingMessageId)
    if (
      (!onEditMessage && !onEditDraft) ||
      !target ||
      target.status === 'streaming' ||
      target.branchIndex !== editingBranchIndex
    ) {
      setEditingMessageId(null)
      setEditingBranchIndex(undefined)
      setEditDraft('')
      setEditDraftAttachments([])
      setEditDraftQuote(null)
    }
  }, [editingMessageId, editingBranchIndex, messages, onEditMessage, onEditDraft])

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
          if (part.type === 'process') {
            const stepSig = part.steps
              .map((s) => `${s.id}:${s.status}:${s.content?.length ?? 0}`)
              .join('|')
            return `p${part.steps.length}:${stepSig}`
          }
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
      onCopyMessage?.(message, plain)
      const requestId = copyRequestIdRef.current + 1
      copyRequestIdRef.current = requestId
      void copyTextToClipboard(plain).then((ok) => {
        if (!ok || !mountedRef.current || copyRequestIdRef.current !== requestId) {
          return
        }
        setCopiedMessageId(message.id)
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current)
        }
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null
          setCopiedMessageId(null)
        }, 1600)
      })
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
        style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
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
              {messages.map((message, msgIndex) => {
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

                const collapseKey = `${message.id}:${message.branchIndex ?? 0}`
                const collapseBodyId = `${bodyIdPrefix}-${msgIndex}`
                const canCollapse =
                  collapseConfig !== null &&
                  message.role === 'assistant' &&
                  !isStreaming &&
                  plainText.length > collapseConfig.minChars
                const isCollapsed = canCollapse && !expandedMessageKeys.has(collapseKey)
                const useCollapsibleWrapper =
                  collapseConfig !== null && message.role === 'assistant'

                const validDurationMs =
                  message.role === 'assistant' &&
                  typeof message.durationMs === 'number' &&
                  Number.isFinite(message.durationMs) &&
                  message.durationMs >= 0
                    ? message.durationMs
                    : undefined
                const formattedDuration =
                  validDurationMs !== undefined
                    ? formatMessageDurationMs(validDurationMs)
                    : undefined
                const durationText =
                  formattedDuration !== undefined
                    ? typeof labels.duration === 'function'
                      ? labels.duration(formattedDuration)
                      : formattedDuration
                    : undefined
                const durationAriaLabel =
                  formattedDuration !== undefined
                    ? typeof labels.duration === 'function'
                      ? durationText
                      : `${labels.duration}: ${formattedDuration}`
                    : undefined

                const metaItems = formatMessageMeta(message.meta, labels.tokenCount)

                const canJumpToQuote = Boolean(
                  message.quote &&
                  !message.quote.deleted &&
                  (onJumpToQuote || messageIdSet.has(message.quote.messageId))
                )

                const messageBodyContent = (
                  <>
                    {!isEditing && message.quote ? (
                      <MessageQuoteBlock
                        quote={message.quote}
                        labels={labels}
                        onQuoteClick={
                          canJumpToQuote
                            ? (targetId) => handleJumpToQuote(targetId, message)
                            : undefined
                        }
                        unstyled={unstyled}
                        className={classNames?.quote}
                        slotName="thread-quote"
                      />
                    ) : null}

                    {!isEditing && message.attachments && message.attachments.length > 0 ? (
                      <MessageAttachmentsGrid
                        attachments={message.attachments}
                        labels={labels}
                        onPreviewAttachment={
                          onPreviewAttachment
                            ? (att) => onPreviewAttachment(att, message)
                            : undefined
                        }
                        unstyled={unstyled}
                      />
                    ) : null}

                    {isEditing ? (
                      <MessageInlineEditor
                        text={editDraft}
                        attachments={editDraftAttachments}
                        quote={editDraftQuote}
                        labels={labels}
                        textareaRef={editTextareaRef}
                        allowAttachmentOnlySave={Boolean(onEditDraft)}
                        onTextChange={setEditDraft}
                        onRemoveAttachment={(attachmentId) => {
                          setEditDraftAttachments((prev) =>
                            prev.filter((item) => item.id !== attachmentId)
                          )
                        }}
                        onRemoveQuote={() => setEditDraftQuote(null)}
                        onCancel={() => exitEditMode(message.id, true)}
                        onSave={() => {
                          const trimmed = editDraft.trim()
                          if (
                            trimmed.length === 0 &&
                            (!onEditDraft || editDraftAttachments.length === 0)
                          ) {
                            return
                          }
                          onEditDraft?.(message, {
                            text: trimmed,
                            attachments: editDraftAttachments,
                            quote: editDraftQuote
                          })
                          if (trimmed.length > 0) {
                            onEditMessage?.(message, trimmed)
                          }
                          exitEditMode(message.id, true)
                        }}
                        unstyled={unstyled}
                      />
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

                        if (part.type === 'process') {
                          return (
                            <AgentProcessTimeline
                              key={partKey}
                              steps={part.steps}
                              title={part.title}
                              turnActive={isStreaming}
                              onApproveStep={
                                onApproveStep ? (step) => onApproveStep(step, message) : undefined
                              }
                              onRejectStep={
                                onRejectStep ? (step) => onRejectStep(step, message) : undefined
                              }
                              onOpenSubagent={
                                onOpenSubagent
                                  ? (subagentId, step) => onOpenSubagent(subagentId, step, message)
                                  : undefined
                              }
                              onOpenArtifact={onOpenArtifact}
                              labels={labels}
                              unstyled={unstyled}
                              classNames={
                                classNames?.processTimeline
                                  ? { root: classNames.processTimeline }
                                  : undefined
                              }
                            />
                          )
                        }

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
                                onRejectToolCall ? () => onRejectToolCall(part, message) : undefined
                              }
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
                                  className={cx(!unstyled && 'kumi-ai-artifact-title') || undefined}
                                >
                                  {part.artifact.title}
                                </span>
                                {part.artifact.subtitle || part.artifact.kind ? (
                                  <span
                                    className={cx(!unstyled && 'kumi-ai-artifact-sub') || undefined}
                                  >
                                    {part.artifact.subtitle ?? part.artifact.kind}
                                  </span>
                                ) : null}
                              </span>
                              {onOpenArtifact ? (
                                <ArrowUpRight
                                  size={14}
                                  className={cx(!unstyled && 'kumi-ai-artifact-arrow') || undefined}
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
                              <FallbackMarkdown
                                text={part.text}
                                message={message}
                                highlightCode={highlightCode}
                                onEntityClick={onEntityClick}
                                renderEntityChip={renderEntityChip}
                                entityChipClassName={classNames?.entityChip}
                                copyLabel={labels.copy}
                                copiedLabel={labels.copied}
                                wrapLabel={labels.wrapLines}
                                unwrapLabel={labels.unwrapLines}
                                codeDefaultLanguage={labels.codeDefaultLanguage}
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
                                  className={cx(!unstyled && 'kumi-ai-citation-arrow') || undefined}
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
                  </>
                )

                const isGroupedContinuation =
                  message.groupPosition === 'middle' || message.groupPosition === 'last'

                return (
                  <article
                    key={message.id}
                    data-slot="thread-message"
                    data-message-id={message.id}
                    data-role={message.role}
                    data-status={message.status ?? 'complete'}
                    data-group-position={message.groupPosition ?? 'single'}
                    data-highlighted={highlightedMessageId === message.id ? '' : undefined}
                    data-editing={isEditing ? '' : undefined}
                    data-collapsed={isCollapsed ? '' : undefined}
                    aria-label={author}
                    className={cx(!unstyled && 'kumi-ai-message', classNames?.message) || undefined}
                  >
                    {message.role === 'assistant' && !isGroupedContinuation ? (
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
                      {useCollapsibleWrapper ? (
                        <div
                          id={collapseBodyId}
                          data-slot="message-body"
                          data-collapsed={isCollapsed ? '' : undefined}
                          style={
                            isCollapsed
                              ? { maxHeight: collapseConfig.maxHeight, overflow: 'hidden' }
                              : undefined
                          }
                          className={cx(!unstyled && 'kumi-ai-collapsible-body') || undefined}
                        >
                          {messageBodyContent}
                        </div>
                      ) : (
                        messageBodyContent
                      )}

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

                        {canCollapse ? (
                          <button
                            type="button"
                            data-slot="collapse-toggle"
                            aria-expanded={!isCollapsed}
                            aria-controls={collapseBodyId}
                            className={
                              cx(!unstyled && 'kumi-ai-collapse-btn', classNames?.collapseToggle) ||
                              undefined
                            }
                            onClick={() => toggleMessageExpanded(collapseKey)}
                          >
                            {isCollapsed ? (
                              <ChevronDown size={12.5} aria-hidden="true" />
                            ) : (
                              <ChevronUp size={12.5} aria-hidden="true" />
                            )}
                            <span>
                              {isCollapsed ? labels.expandMessage : labels.collapseMessage}
                            </span>
                          </button>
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

                        {onQuoteMessage ? (
                          <IconButtonAdapter
                            label={labels.reply}
                            icon={<Reply size={13} aria-hidden="true" />}
                            unstyled={unstyled}
                            className={cx(!unstyled && 'kumi-ai-action-btn') || undefined}
                            onClick={() => onQuoteMessage(message)}
                          />
                        ) : null}

                        {message.role === 'user' && (onEditMessage || onEditDraft) ? (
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
                              setEditDraftAttachments(message.attachments ?? [])
                              setEditDraftQuote(message.quote ?? null)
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

                        {durationText ? (
                          <span
                            data-slot="message-duration"
                            aria-label={durationAriaLabel}
                            title={durationAriaLabel}
                            className={
                              cx(!unstyled && 'kumi-ai-duration', classNames?.duration) || undefined
                            }
                          >
                            <Clock size={11.5} aria-hidden="true" />
                            <span>{durationText}</span>
                          </span>
                        ) : null}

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
  const rawBodyId = useId()
  const bodyId = sanitizeDomId('kumi-ai-tool-group', rawBodyId)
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

function formatMessageMeta(
  meta: AgentMessage['meta'],
  formatTokenCount: (count: number) => string
): readonly string[] {
  if (!meta) return []
  const items: string[] = []
  if (meta.model) items.push(meta.model)
  if (meta.tokens !== undefined) items.push(formatTokenCount(meta.tokens))
  if (meta.durationMs !== undefined) items.push(formatDurationMs(meta.durationMs))
  if (meta.cost) items.push(meta.cost)
  return items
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

function resolveCollapseConfig(
  option: boolean | AgentCollapseLongMessagesOptions | undefined
): ResolvedCollapseConfig | null {
  if (!option) return null
  if (option === true) {
    return {
      maxHeight: DEFAULT_COLLAPSE_MAX_HEIGHT,
      minChars: DEFAULT_COLLAPSE_MIN_CHARS
    }
  }
  const maxHeight =
    typeof option.maxHeight === 'number' &&
    Number.isFinite(option.maxHeight) &&
    option.maxHeight > 0
      ? option.maxHeight
      : DEFAULT_COLLAPSE_MAX_HEIGHT
  const minChars =
    typeof option.minChars === 'number' && Number.isFinite(option.minChars) && option.minChars >= 0
      ? option.minChars
      : DEFAULT_COLLAPSE_MIN_CHARS
  return { maxHeight, minChars }
}
