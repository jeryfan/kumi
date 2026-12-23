// Turnkey stick-to-bottom Agent conversation thread orchestrating messages, ReasoningBlock, ToolCallCard, artifacts, and PromptComposer.
import {
  AlertCircle,
  ArrowDown,
  ArrowUpRight,
  Check,
  Copy,
  FileCode2,
  FileText,
  RefreshCw,
  RotateCcw,
  Sparkles
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { IconButtonAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { ReasoningBlock } from './ReasoningBlock.js'
import { ToolCallCard } from './ToolCallCard.js'
import {
  DEFAULT_AI_LABELS,
  type AgentMessage,
  type AgentMessagePart,
  type AgentMessageStatus,
  type AgentThreadProps
} from './types.js'

const STICKY_BOTTOM_THRESHOLD = 48
const PROGRAMMATIC_SCROLL_FALLBACK_MS = 900
const UNORDERED_LIST_RE = /^\s*(?:[-*•])\s+(.+)$/
const ORDERED_LIST_RE = /^\s*\d+\.\s+(.+)$/

export function AgentThread({
  messages,
  renderMarkdown,
  renderMessageActions,
  onCopyMessage,
  onRegenerateMessage,
  onRetryMessage,
  onOpenArtifact,
  activeArtifactId,
  starterPrompts,
  onSelectStarterPrompt,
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
  const labels = useMemo(() => ({ ...DEFAULT_AI_LABELS, ...customLabels }), [customLabels])

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const stickyBottomRef = useRef(true)
  const programmaticScrollRef = useRef(false)
  const programmaticTimerRef = useRef<number | null>(null)
  const [showJumpButton, setShowJumpButton] = useState(false)
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null)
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
    viewportEl.addEventListener('touchstart', handleTouchStart, { passive: true })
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
    prevAssistantRef.current = { id: latestAssistantId, status: latestAssistantStatus }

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

  return (
    <div
      {...rest}
      ref={ref}
      role="region"
      dir={rest.dir ?? dir}
      aria-label={
        rest['aria-labelledby'] ? rest['aria-label'] : (rest['aria-label'] ?? labels.threadRegion)
      }
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density}
      data-slot="thread-root"
      className={cx(!unstyled && 'kumi-ai-thread', classNames?.root, className) || undefined}
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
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
            messages.map((message) => {
              const parts = resolveMessageParts(message)
              const isStreaming = message.status === 'streaming'
              const isCopied = copiedMessageId === message.id
              const plainText = extractMessagePlainText(message)
              const author =
                message.authorLabel ??
                (message.role === 'user'
                  ? labels.userDefaultName
                  : message.role === 'assistant'
                    ? labels.assistantDefaultName
                    : labels.systemDefaultName)

              return (
                <article
                  key={message.id}
                  data-slot="thread-message"
                  data-role={message.role}
                  data-status={message.status ?? 'complete'}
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
                        {message.attachments.map((att) => (
                          <span
                            key={att.id}
                            className={cx(!unstyled && 'kumi-ai-attachment-chip') || undefined}
                          >
                            <FileText size={12} aria-hidden="true" />
                            <span
                              className={cx(!unstyled && 'kumi-ai-attachment-name') || undefined}
                            >
                              {att.name}
                            </span>
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {parts.map((part, idx) => {
                      const isLastPart = idx === parts.length - 1
                      const partKey = part.id ?? `${message.id}-part-${idx}`

                      if (part.type === 'reasoning') {
                        return (
                          <ReasoningBlock
                            key={partKey}
                            title={part.title}
                            content={part.content}
                            status={
                              part.status ?? (isStreaming && isLastPart ? 'streaming' : 'complete')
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
                            <span className={cx(!unstyled && 'kumi-ai-artifact-info') || undefined}>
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
                              cx(!unstyled && 'kumi-ai-artifact-card', classNames?.artifactCard) ||
                              undefined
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
                              copyLabel={labels.copy}
                              copiedLabel={labels.copied}
                              streaming={showInlineCaret}
                              unstyled={unstyled}
                            />
                          )}
                        </div>
                      )
                    })}

                    {isStreaming && parts.length === 0 ? (
                      <span
                        role="status"
                        className={cx(!unstyled && 'kumi-ai-streaming-dots') || undefined}
                        aria-label={labels.thinking}
                      >
                        <span aria-hidden="true" />
                        <span aria-hidden="true" />
                        <span aria-hidden="true" />
                      </span>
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

                  {!isStreaming && message.role !== 'system' ? (
                    <div
                      data-slot="thread-actions"
                      className={
                        cx(!unstyled && 'kumi-ai-actions', classNames?.actions) || undefined
                      }
                    >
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
                    </div>
                  ) : null}
                </article>
              )
            })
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
      flushList()
      continue
    }

    const ulMatch = UNORDERED_LIST_RE.exec(line)
    if (ulMatch) {
      flushParagraph()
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
      if (listKind !== 'ol') {
        flushList()
        listKind = 'ol'
      }
      listItems.push(olMatch[1] ?? '')
      continue
    }

    flushList()
    paragraphLines.push(line)
  }

  flushParagraph()
  flushList()
  return blocks
}

function FallbackFormattedText({
  text,
  copyLabel,
  copiedLabel,
  streaming,
  unstyled
}: {
  readonly text: string
  readonly copyLabel: string
  readonly copiedLabel: string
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
          return (
            <div
              key={`code-${segIdx}`}
              className={cx(!unstyled && 'kumi-ai-fenced-code') || undefined}
            >
              <div className={cx(!unstyled && 'kumi-ai-fenced-head') || undefined}>
                <span>{segment.lang ?? 'code'}</span>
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
              <pre className={cx(!unstyled && 'kumi-ai-code-block') || undefined}>
                <code>
                  {segment.text}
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
              if (block.kind === 'paragraph') {
                return (
                  <p
                    key={`p-${bIdx}`}
                    className={cx(!unstyled && 'kumi-ai-paragraph') || undefined}
                  >
                    {renderInlineFormatting(block.text, unstyled)}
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
                        {renderInlineFormatting(item, unstyled)}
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

function renderInlineCodeSpans(text: string, unstyled: boolean, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let pos = 0
  let keyIdx = 0

  while (pos < text.length) {
    const tickStart = text.indexOf('`', pos)
    if (tickStart === -1) {
      nodes.push(text.slice(pos))
      break
    }
    const tickEnd = text.indexOf('`', tickStart + 1)
    const nl = text.indexOf('\n', tickStart + 1)
    if (tickEnd === -1 || (nl !== -1 && nl < tickEnd)) {
      nodes.push(text.slice(pos, tickStart + 1))
      pos = tickStart + 1
      continue
    }
    if (tickStart > pos) {
      nodes.push(text.slice(pos, tickStart))
    }
    const codeText = text.slice(tickStart + 1, tickEnd)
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
  }

  return nodes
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
      return pos
    }
    pos += 1
  }
  return -1
}

function renderInlineFormatting(text: string, unstyled: boolean): ReactNode {
  const nodes: ReactNode[] = []
  let pos = 0
  let keyIdx = 0

  while (pos < text.length) {
    const nextTick = text.indexOf('`', pos)
    const nextBold = text.indexOf('**', pos)

    if (nextTick === -1 && nextBold === -1) {
      nodes.push(text.slice(pos))
      break
    }

    const useTick = nextTick !== -1 && (nextBold === -1 || nextTick < nextBold)
    if (useTick) {
      const tickEnd = text.indexOf('`', nextTick + 1)
      const nl = text.indexOf('\n', nextTick + 1)
      if (tickEnd === -1 || (nl !== -1 && nl < tickEnd)) {
        nodes.push(text.slice(pos, nextTick + 1))
        pos = nextTick + 1
        continue
      }
      if (nextTick > pos) {
        nodes.push(text.slice(pos, nextTick))
      }
      const codeText = text.slice(nextTick + 1, tickEnd)
      if (codeText.length === 0) {
        nodes.push('``')
      } else {
        nodes.push(
          <code
            key={`ic-${keyIdx}`}
            className={cx(!unstyled && 'kumi-ai-inline-code') || undefined}
          >
            {codeText}
          </code>
        )
        keyIdx += 1
      }
      pos = tickEnd + 1
    } else {
      const boldEnd = findBoldClose(text, nextBold + 2)
      if (boldEnd === -1 || boldEnd === nextBold + 2) {
        nodes.push(text.slice(pos, nextBold + 2))
        pos = nextBold + 2
        continue
      }
      if (nextBold > pos) {
        nodes.push(text.slice(pos, nextBold))
      }
      const inner = text.slice(nextBold + 2, boldEnd)
      nodes.push(
        <strong key={`b-${keyIdx}`}>{renderInlineCodeSpans(inner, unstyled, `b-${keyIdx}`)}</strong>
      )
      keyIdx += 1
      pos = boldEnd + 2
    }
  }

  return nodes
}
