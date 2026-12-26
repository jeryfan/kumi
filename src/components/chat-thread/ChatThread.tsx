'use client'
// Dual-purpose human team messaging and issue comments thread with grouping, reactions, hover actions, inline editing, attachments, typing indicator, stick-to-bottom scroll, and integrated ChatComposer for @jeryfan/kumi/chat-thread (L2 shell domain).
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileArchive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  Trash2
} from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import {
  copyTextToClipboard,
  DirectionAdapter,
  DropdownMenuAdapter,
  prefersReducedMotion,
  TooltipAdapter,
  useIsomorphicLayoutEffect,
  type AdapterMenuItem
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { ChatComposer } from './ChatComposer.js'
import {
  DEFAULT_CHAT_THREAD_LABELS,
  DEFAULT_QUICK_REACTIONS,
  type ChatMessageAttachment,
  type ChatMessageAuthor,
  type ChatMessageItem,
  type ChatThreadLabels,
  type ChatThreadProps,
  type ChatTypingUser
} from './types.js'
import { sanitizeExternalUrl, sanitizeImageUrl } from './urlSafety.js'

const EMPTY_TYPING_USERS: readonly ChatTypingUser[] = []
const DEFAULT_GROUP_WINDOW_MS = 5 * 60 * 1000
const STICKY_BOTTOM_THRESHOLD = 48
const PROGRAMMATIC_SCROLL_FALLBACK_MS = 900
const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}/
const ISO_DATETIME_NO_TZ_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/
const SHORT_TIME_RE = /^(\d{1,2}):(\d{2})(?:\s*([AaPp][Mm]))?$/
const INLINE_TOKEN_RE =
  /(^|[\s([{（【「『,，。、;；:：!！?？\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])(@[\p{L}\p{M}\p{N}_.-]+|#[\p{L}\p{M}\p{N}_.-]+)/gu

export function ChatThread({
  messages,
  variant = 'channel',
  density: propDensity,
  currentUserId,
  unreadBeforeId,
  groupConsecutive,
  groupWindowMs = DEFAULT_GROUP_WINDOW_MS,
  quickReactions = DEFAULT_QUICK_REACTIONS,
  typingUsers = EMPTY_TYPING_USERS,
  onToggleReaction,
  onOpenThread,
  onTogglePin,
  onCopyMessage,
  onEditMessage,
  onDeleteMessage,
  canEditMessage,
  canDeleteMessage,
  onOpenAttachment,
  renderMessageBody,
  renderMessageActions,
  formatDateGroup,
  formatTimestamp,
  composer,
  onSendMessage,
  emptyState,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  ref,
  ...rest
}: ChatThreadProps): ReactNode {
  const { dir, density: providerDensity } = useKumi()
  const effectiveDensity = propDensity ?? providerDensity
  const explicitDir = rest.dir === 'ltr' || rest.dir === 'rtl' ? rest.dir : undefined
  const resolvedDir = rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)
  const isRtl = resolvedDir === 'rtl'
  const resolvedGroupConsecutive = groupConsecutive ?? variant !== 'comments'
  const labels = useMemo<ChatThreadLabels>(
    () => ({ ...DEFAULT_CHAT_THREAD_LABELS, ...customLabels }),
    [customLabels]
  )

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const stickyBottomRef = useRef(true)
  const programmaticScrollRef = useRef(false)
  const programmaticTimerRef = useRef<number | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const editComposingRef = useRef(false)
  const messageElementsRef = useRef<Map<string, HTMLElement>>(new Map())
  const messageRefCallbacksRef = useRef<Map<string, (el: HTMLElement | null) => void>>(new Map())
  const pendingEditFocusReturnIdRef = useRef<string | null>(null)

  const [showJumpButton, setShowJumpButton] = useState(false)
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null)
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [openMenuMessageId, setOpenMenuMessageId] = useState<string | null>(null)

  const getMessageRef = useCallback((messageId: string) => {
    let cb = messageRefCallbacksRef.current.get(messageId)
    if (!cb) {
      cb = (el: HTMLElement | null) => {
        if (el) {
          messageElementsRef.current.set(messageId, el)
        } else {
          messageElementsRef.current.delete(messageId)
        }
      }
      messageRefCallbacksRef.current.set(messageId, cb)
    }
    return cb
  }, [])

  useEffect(() => {
    if (messageRefCallbacksRef.current.size > Math.max(64, messages.length * 2)) {
      const liveIds = new Set(messages.map((m) => m.id))
      for (const id of messageRefCallbacksRef.current.keys()) {
        if (!liveIds.has(id)) {
          messageRefCallbacksRef.current.delete(id)
        }
      }
    }
  }, [messages])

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
      clearProgrammaticScroll()
    }
  }, [clearProgrammaticScroll])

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

  useIsomorphicLayoutEffect(() => {
    if (editingMessageId !== null) return
    const targetId = pendingEditFocusReturnIdRef.current
    if (!targetId) return
    pendingEditFocusReturnIdRef.current = null
    const articleEl = messageElementsRef.current.get(targetId)
    if (!articleEl) return
    const moreBtn = articleEl.querySelector<HTMLElement>(
      '[data-slot="chat-thread-actions"] [data-action="more"]:not(:disabled)'
    )
    const fallbackAction = articleEl.querySelector<HTMLElement>(
      '[data-slot="chat-thread-actions"] button:not(:disabled)'
    )
    if (moreBtn) {
      moreBtn.focus()
    } else if (fallbackAction) {
      fallbackAction.focus()
    } else {
      articleEl.focus()
    }
  }, [editingMessageId])

  useEffect(() => {
    if (!editingMessageId) return
    const exists = messages.some((m) => m.id === editingMessageId)
    if (!exists || !onEditMessage) {
      pendingEditFocusReturnIdRef.current = null
      setEditingMessageId(null)
      setEditDraft('')
    }
  }, [editingMessageId, messages, onEditMessage])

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
  const lastMessageId = lastMessage?.id ?? null
  const prevLastMessageIdRef = useRef<string | null>(lastMessageId)

  useEffect(() => {
    if (messages.length === 0) {
      prevLastMessageIdRef.current = null
      clearProgrammaticScroll()
      stickyBottomRef.current = true
      setShowJumpButton(false)
      return
    }

    const appended = lastMessageId !== null && lastMessageId !== prevLastMessageIdRef.current
    prevLastMessageIdRef.current = lastMessageId

    const isLastOwn =
      lastMessage !== undefined &&
      (lastMessage.isOwn === true ||
        (currentUserId !== undefined && lastMessage.author.id === currentUserId))

    if (appended && isLastOwn) {
      scrollToBottom('smooth')
      return
    }
    if (stickyBottomRef.current) {
      scrollToBottom('auto')
    }
  }, [
    messages.length,
    lastMessageId,
    lastMessage,
    currentUserId,
    scrollToBottom,
    clearProgrammaticScroll
  ])

  const handleCopyMessage = useCallback(
    (message: ChatMessageItem) => {
      onCopyMessage?.(message)
      void copyTextToClipboard(message.body).then((ok) => {
        if (!ok || !mountedRef.current) return
        setCopiedMessageId(message.id)
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current)
        }
        copyTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) {
            setCopiedMessageId(null)
          }
          copyTimerRef.current = null
        }, 1500)
      })
    },
    [onCopyMessage]
  )

  const beginInlineEdit = useCallback((message: ChatMessageItem) => {
    setEditingMessageId(message.id)
    setEditDraft(message.body)
    setOpenMenuMessageId(null)
  }, [])

  const cancelInlineEdit = useCallback(() => {
    if (editingMessageId) {
      pendingEditFocusReturnIdRef.current = editingMessageId
    }
    setEditingMessageId(null)
    setEditDraft('')
  }, [editingMessageId])

  const submitInlineEdit = useCallback(
    (message: ChatMessageItem) => {
      const trimmed = editDraft.trim()
      if (!trimmed) return
      pendingEditFocusReturnIdRef.current = message.id
      onEditMessage?.(message.id, trimmed)
      setEditingMessageId(null)
      setEditDraft('')
    },
    [editDraft, onEditMessage]
  )

  const handleEditKeyDown = (
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
    message: ChatMessageItem
  ): void => {
    if (event.nativeEvent.isComposing || editComposingRef.current || event.keyCode === 229) {
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      cancelInlineEdit()
      return
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      submitInlineEdit(message)
    }
  }

  const preparedRows = useMemo(() => {
    let prevDateGroup: string | undefined
    return messages.map((message, index) => {
      const dateGroup = message.dateGroupLabel ?? formatDateGroup?.(message.createdAt)
      const showDateDivider = Boolean(dateGroup && dateGroup !== prevDateGroup)
      if (dateGroup) {
        prevDateGroup = dateGroup
      }
      const showUnreadDivider = Boolean(unreadBeforeId && message.id === unreadBeforeId)
      const prev = index > 0 ? messages[index - 1] : undefined
      const isGrouped =
        resolvedGroupConsecutive &&
        !showDateDivider &&
        !showUnreadDivider &&
        !message.pinned &&
        prev !== undefined &&
        prev.author.id === message.author.id &&
        areWithinGroupWindow(prev.createdAt, message.createdAt, groupWindowMs)

      return {
        message,
        dateGroup,
        showDateDivider,
        showUnreadDivider,
        isGrouped
      }
    })
  }, [messages, formatDateGroup, unreadBeforeId, resolvedGroupConsecutive, groupWindowMs])

  const typingText = typingUsers.length > 0 ? labels.typing(typingUsers) : ''
  const showBuiltInComposer = composer === undefined && onSendMessage !== undefined
  const showCustomComposer = composer !== undefined && composer !== false

  const threadNode = (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : effectiveDensity}
      data-variant={variant}
      data-slot="chat-thread"
      className={cx(!unstyled && 'kumi-chat-thread', classNames?.root, className) || undefined}
    >
      <div className={cx(!unstyled && 'kumi-chat-body-shell') || undefined}>
        <div
          ref={viewportRef}
          data-slot="chat-thread-viewport"
          className={cx(!unstyled && 'kumi-chat-viewport', classNames?.viewport) || undefined}
          onScroll={handleScroll}
        >
          <div
            ref={contentRef}
            role="log"
            aria-live="off"
            aria-label={variant === 'comments' ? labels.commentsFeedLabel : labels.feedLabel}
            data-slot="chat-thread-list"
            className={cx(!unstyled && 'kumi-chat-list', classNames?.list) || undefined}
          >
            {messages.length === 0 ? (
              <div
                data-slot="chat-thread-empty"
                className={cx(!unstyled && 'kumi-chat-empty', classNames?.emptyState) || undefined}
              >
                {emptyState ?? (
                  <>
                    <div className={cx(!unstyled && 'kumi-chat-empty-title') || undefined}>
                      {variant === 'comments' ? labels.emptyCommentsTitle : labels.emptyTitle}
                    </div>
                    <div className={cx(!unstyled && 'kumi-chat-empty-desc') || undefined}>
                      {variant === 'comments'
                        ? labels.emptyCommentsDescription
                        : labels.emptyDescription}
                    </div>
                  </>
                )}
              </div>
            ) : (
              preparedRows.map(
                ({ message, dateGroup, showDateDivider, showUnreadDivider, isGrouped }) => {
                  const isOwnResolved =
                    message.isOwn ??
                    (currentUserId !== undefined ? message.author.id === currentUserId : undefined)
                  const canEdit = Boolean(
                    onEditMessage &&
                    (canEditMessage ? canEditMessage(message) : isOwnResolved !== false)
                  )
                  const canDelete = Boolean(
                    onDeleteMessage &&
                    (canDeleteMessage ? canDeleteMessage(message) : isOwnResolved !== false)
                  )
                  const isEditing = editingMessageId === message.id
                  const isActionsOpen = openMenuMessageId === message.id
                  const timestampText =
                    message.timestampLabel ??
                    (formatTimestamp
                      ? formatTimestamp(message.createdAt)
                      : formatDefaultTimestamp(message.createdAt))

                  const menuItems = buildMessageMenuItems({
                    message,
                    labels,
                    copied: copiedMessageId === message.id,
                    canEdit,
                    canDelete,
                    onCopy: () => handleCopyMessage(message),
                    onOpenThread: onOpenThread ? () => onOpenThread(message) : undefined,
                    onTogglePin: onTogglePin ? () => onTogglePin(message) : undefined,
                    onEdit: canEdit ? () => beginInlineEdit(message) : undefined,
                    onDelete: canDelete ? () => onDeleteMessage?.(message.id) : undefined
                  })

                  const replyAvatarsNode =
                    message.replyAuthors && message.replyAuthors.length > 0 ? (
                      <span
                        className={cx(!unstyled && 'kumi-chat-thread-avatars') || undefined}
                        aria-hidden="true"
                      >
                        {message.replyAuthors.slice(0, 3).map((replyAuthor) => {
                          const safeReplyAvatarUrl = sanitizeImageUrl(replyAuthor.avatarUrl)
                          const hasCustomColor =
                            !safeReplyAvatarUrl && Boolean(replyAuthor.avatarColor)
                          return (
                            <span
                              key={replyAuthor.id}
                              data-custom-color={hasCustomColor ? '' : undefined}
                              className={cx(!unstyled && 'kumi-chat-mini-avatar') || undefined}
                              style={
                                hasCustomColor
                                  ? buildAvatarStyle(replyAuthor.avatarColor)
                                  : undefined
                              }
                            >
                              {safeReplyAvatarUrl ? (
                                <img
                                  src={safeReplyAvatarUrl}
                                  alt={replyAuthor.name}
                                  className={cx(!unstyled && 'kumi-chat-avatar-img') || undefined}
                                />
                              ) : (
                                resolveInitials(replyAuthor)
                              )}
                            </span>
                          )
                        })}
                      </span>
                    ) : null

                  return (
                    <Fragment key={message.id}>
                      {showDateDivider && dateGroup ? (
                        <div
                          role="separator"
                          aria-label={dateGroup}
                          data-slot="chat-thread-date-divider"
                          className={
                            cx(!unstyled && 'kumi-chat-date-divider', classNames?.dateDivider) ||
                            undefined
                          }
                        >
                          <span className={cx(!unstyled && 'kumi-chat-date-pill') || undefined}>
                            {dateGroup}
                          </span>
                        </div>
                      ) : null}

                      {showUnreadDivider ? (
                        <div
                          role="separator"
                          aria-label={labels.unreadDivider}
                          data-slot="chat-thread-unread-divider"
                          className={
                            cx(
                              !unstyled && 'kumi-chat-unread-divider',
                              classNames?.unreadDivider
                            ) || undefined
                          }
                        >
                          <span className={cx(!unstyled && 'kumi-chat-unread-pill') || undefined}>
                            {labels.unreadDivider}
                          </span>
                        </div>
                      ) : null}

                      <article
                        ref={getMessageRef(message.id)}
                        tabIndex={-1}
                        data-slot="chat-thread-message"
                        data-message-id={message.id}
                        data-grouped={isGrouped ? '' : undefined}
                        data-own={isOwnResolved ? '' : undefined}
                        data-pinned={message.pinned ? '' : undefined}
                        data-highlighted={message.isHighlighted ? '' : undefined}
                        data-actions-open={isActionsOpen ? '' : undefined}
                        className={
                          cx(!unstyled && 'kumi-chat-message', classNames?.message) || undefined
                        }
                      >
                        {/* Hover quick-action toolbar with roving tabIndex (1 Tab stop per message) */}
                        {!isEditing ? (
                          <MessageActionToolbar
                            message={message}
                            labels={labels}
                            quickReactions={quickReactions}
                            menuItems={menuItems}
                            isMenuOpen={openMenuMessageId === message.id}
                            onMenuOpenChange={(nextOpen) =>
                              setOpenMenuMessageId(nextOpen ? message.id : null)
                            }
                            onToggleReaction={onToggleReaction}
                            onOpenThread={onOpenThread}
                            renderMessageActions={renderMessageActions}
                            isRtl={isRtl}
                            unstyled={unstyled}
                            className={classNames?.actions}
                          />
                        ) : null}

                        {/* Left Gutter: Avatar or Grouped Hover Timestamp */}
                        <div className={cx(!unstyled && 'kumi-chat-gutter') || undefined}>
                          {isGrouped ? (
                            <span
                              title={timestampText || undefined}
                              className={cx(!unstyled && 'kumi-chat-grouped-time') || undefined}
                            >
                              {timestampText}
                            </span>
                          ) : (
                            <AuthorAvatar
                              author={message.author}
                              unstyled={unstyled}
                              className={classNames?.avatar}
                            />
                          )}
                        </div>

                        {/* Message Content Column */}
                        <div className={cx(!unstyled && 'kumi-chat-main') || undefined}>
                          {message.pinned ? (
                            <div
                              data-slot="chat-thread-pinned-badge"
                              className={
                                cx(
                                  !unstyled && 'kumi-chat-pinned-badge',
                                  classNames?.pinnedBadge
                                ) || undefined
                              }
                            >
                              <Pin size={11} aria-hidden="true" />
                              <span>{labels.pinned}</span>
                            </div>
                          ) : null}

                          {!isGrouped ? (
                            <header
                              data-slot="chat-thread-header"
                              className={
                                cx(!unstyled && 'kumi-chat-header', classNames?.header) || undefined
                              }
                            >
                              <span
                                className={cx(!unstyled && 'kumi-chat-author-name') || undefined}
                              >
                                {message.author.name}
                              </span>
                              {message.author.role ? (
                                <span
                                  className={cx(!unstyled && 'kumi-chat-author-role') || undefined}
                                >
                                  {message.author.role}
                                </span>
                              ) : null}
                              {message.author.badge ? (
                                <span
                                  className={cx(!unstyled && 'kumi-chat-author-badge') || undefined}
                                >
                                  {message.author.badge}
                                </span>
                              ) : null}
                              {timestampText ? (
                                <time
                                  className={cx(!unstyled && 'kumi-chat-timestamp') || undefined}
                                >
                                  {timestampText}
                                </time>
                              ) : null}
                              {message.editedAt ? (
                                <span className={cx(!unstyled && 'kumi-chat-edited') || undefined}>
                                  {labels.edited}
                                </span>
                              ) : null}
                            </header>
                          ) : null}

                          {isEditing ? (
                            <div
                              data-slot="chat-thread-edit-form"
                              className={
                                cx(!unstyled && 'kumi-chat-edit-form', classNames?.editForm) ||
                                undefined
                              }
                            >
                              <textarea
                                ref={editTextareaRef}
                                rows={2}
                                value={editDraft}
                                placeholder={labels.editPlaceholder}
                                aria-label={labels.edit}
                                className={cx(!unstyled && 'kumi-chat-edit-textarea') || undefined}
                                onChange={(event) => setEditDraft(event.target.value)}
                                onKeyDown={(event) => handleEditKeyDown(event, message)}
                                onCompositionStart={() => {
                                  editComposingRef.current = true
                                }}
                                onCompositionEnd={() => {
                                  editComposingRef.current = false
                                }}
                              />
                              <div
                                className={cx(!unstyled && 'kumi-chat-edit-actions') || undefined}
                              >
                                <button
                                  type="button"
                                  className={cx(!unstyled && 'kumi-chat-edit-cancel') || undefined}
                                  onClick={cancelInlineEdit}
                                >
                                  {labels.cancelEdit}
                                </button>
                                <button
                                  type="button"
                                  disabled={editDraft.trim().length === 0}
                                  className={cx(!unstyled && 'kumi-chat-edit-save') || undefined}
                                  onClick={() => submitInlineEdit(message)}
                                >
                                  {labels.saveEdit}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div
                              data-slot="chat-thread-body"
                              className={
                                cx(!unstyled && 'kumi-chat-body', classNames?.body) || undefined
                              }
                            >
                              {renderMessageBody
                                ? renderMessageBody(message)
                                : renderFormattedBody(message.body, unstyled)}
                              {isGrouped && message.editedAt ? (
                                <span
                                  className={
                                    cx(!unstyled && 'kumi-chat-edited-inline') || undefined
                                  }
                                >
                                  {' '}
                                  {labels.edited}
                                </span>
                              ) : null}
                            </div>
                          )}

                          {message.attachments && message.attachments.length > 0 ? (
                            <div
                              data-slot="chat-thread-attachments"
                              className={
                                cx(!unstyled && 'kumi-chat-attachments', classNames?.attachments) ||
                                undefined
                              }
                            >
                              {message.attachments.map((attachment) => (
                                <AttachmentCard
                                  key={attachment.id}
                                  attachment={attachment}
                                  message={message}
                                  labels={labels}
                                  unstyled={unstyled}
                                  className={classNames?.attachmentCard}
                                  onOpen={onOpenAttachment}
                                />
                              ))}
                            </div>
                          ) : null}

                          {message.reactions && message.reactions.length > 0 ? (
                            <div
                              data-slot="chat-thread-reactions"
                              className={
                                cx(!unstyled && 'kumi-chat-reactions', classNames?.reactions) ||
                                undefined
                              }
                            >
                              {message.reactions.map((reaction) => {
                                const pillContent = (
                                  <>
                                    <span aria-hidden="true">{reaction.emoji}</span>
                                    <span
                                      className={
                                        cx(!unstyled && 'kumi-chat-reaction-count') || undefined
                                      }
                                    >
                                      {reaction.count}
                                    </span>
                                  </>
                                )
                                const pill = onToggleReaction ? (
                                  <button
                                    type="button"
                                    aria-pressed={reaction.reactedByMe}
                                    aria-label={`${reaction.emoji} ${reaction.count}`}
                                    data-slot="chat-thread-reaction-pill"
                                    data-reacted={reaction.reactedByMe ? '' : undefined}
                                    className={
                                      cx(
                                        !unstyled && 'kumi-chat-reaction-pill',
                                        classNames?.reactionPill
                                      ) || undefined
                                    }
                                    onClick={() => onToggleReaction(message.id, reaction.emoji)}
                                  >
                                    {pillContent}
                                  </button>
                                ) : (
                                  <span
                                    data-slot="chat-thread-reaction-pill"
                                    data-reacted={reaction.reactedByMe ? '' : undefined}
                                    data-readonly=""
                                    className={
                                      cx(
                                        !unstyled && 'kumi-chat-reaction-pill',
                                        classNames?.reactionPill
                                      ) || undefined
                                    }
                                  >
                                    {pillContent}
                                  </span>
                                )

                                if (reaction.users && reaction.users.length > 0) {
                                  return (
                                    <TooltipAdapter
                                      key={reaction.emoji}
                                      label={reaction.users.join(', ')}
                                      unstyled={unstyled}
                                    >
                                      {pill}
                                    </TooltipAdapter>
                                  )
                                }
                                return <Fragment key={reaction.emoji}>{pill}</Fragment>
                              })}
                            </div>
                          ) : null}

                          {(message.replyCount ?? 0) > 0 ? (
                            onOpenThread ? (
                              <button
                                type="button"
                                data-slot="chat-thread-reply-pill"
                                className={
                                  cx(
                                    !unstyled && 'kumi-chat-thread-pill',
                                    classNames?.threadPill
                                  ) || undefined
                                }
                                onClick={() => onOpenThread(message)}
                              >
                                {replyAvatarsNode}
                                <span
                                  className={cx(!unstyled && 'kumi-chat-thread-count') || undefined}
                                >
                                  {labels.replyCount(message.replyCount ?? 0)}
                                </span>
                                <span
                                  className={cx(!unstyled && 'kumi-chat-thread-sep') || undefined}
                                >
                                  ·
                                </span>
                                <span
                                  className={cx(!unstyled && 'kumi-chat-thread-cta') || undefined}
                                >
                                  {labels.viewThread}
                                </span>
                                {isRtl ? (
                                  <ChevronLeft
                                    size={12.5}
                                    aria-hidden="true"
                                    data-rtl-mirrored=""
                                    className={
                                      cx(!unstyled && 'kumi-chat-thread-chevron') || undefined
                                    }
                                  />
                                ) : (
                                  <ChevronRight
                                    size={12.5}
                                    aria-hidden="true"
                                    data-icon="chevron-right"
                                    className={
                                      cx(!unstyled && 'kumi-chat-thread-chevron') || undefined
                                    }
                                  />
                                )}
                              </button>
                            ) : (
                              <span
                                data-slot="chat-thread-reply-pill"
                                data-readonly=""
                                className={
                                  cx(
                                    !unstyled && 'kumi-chat-thread-pill',
                                    classNames?.threadPill
                                  ) || undefined
                                }
                              >
                                {replyAvatarsNode}
                                <span
                                  className={cx(!unstyled && 'kumi-chat-thread-count') || undefined}
                                >
                                  {labels.replyCount(message.replyCount ?? 0)}
                                </span>
                              </span>
                            )
                          ) : null}
                        </div>
                      </article>
                    </Fragment>
                  )
                }
              )
            )}
          </div>
        </div>

        {showJumpButton ? (
          <button
            type="button"
            data-slot="chat-thread-jump"
            className={cx(!unstyled && 'kumi-chat-jump-btn', classNames?.jumpButton) || undefined}
            onClick={() => scrollToBottom('smooth')}
          >
            <ArrowDown size={13} aria-hidden="true" />
            <span>{labels.jumpToLatest}</span>
          </button>
        ) : null}
      </div>

      {typingText ? (
        <div
          role="status"
          aria-live="polite"
          data-slot="chat-thread-typing"
          className={cx(!unstyled && 'kumi-chat-typing-bar', classNames?.typingBar) || undefined}
        >
          <span
            className={cx(!unstyled && 'kumi-chat-typing-dots') || undefined}
            aria-hidden="true"
          >
            <span className={cx(!unstyled && 'kumi-chat-typing-dot') || undefined} />
            <span className={cx(!unstyled && 'kumi-chat-typing-dot') || undefined} />
            <span className={cx(!unstyled && 'kumi-chat-typing-dot') || undefined} />
          </span>
          <span>{typingText}</span>
        </div>
      ) : null}

      {showCustomComposer ? (
        <div
          data-slot="chat-thread-composer-wrap"
          className={
            cx(!unstyled && 'kumi-chat-composer-wrap', classNames?.composerWrap) || undefined
          }
        >
          {composer}
        </div>
      ) : showBuiltInComposer ? (
        <div
          data-slot="chat-thread-composer-wrap"
          className={
            cx(!unstyled && 'kumi-chat-composer-wrap', classNames?.composerWrap) || undefined
          }
        >
          <ChatComposer
            dir={rest.dir}
            variant={variant}
            density={propDensity}
            onSubmit={onSendMessage}
            labels={customLabels}
            unstyled={unstyled}
          />
        </div>
      ) : null}
    </div>
  )

  return explicitDir ? (
    <DirectionAdapter direction={explicitDir}>{threadNode}</DirectionAdapter>
  ) : (
    threadNode
  )
}

interface MessageActionToolbarProps {
  readonly message: ChatMessageItem
  readonly labels: ChatThreadLabels
  readonly quickReactions: readonly string[]
  readonly menuItems: readonly AdapterMenuItem[]
  readonly isMenuOpen: boolean
  readonly onMenuOpenChange: (open: boolean) => void
  readonly onToggleReaction?: (messageId: string, emoji: string) => void
  readonly onOpenThread?: (message: ChatMessageItem) => void
  readonly renderMessageActions?: (message: ChatMessageItem) => ReactNode
  readonly isRtl: boolean
  readonly unstyled: boolean
  readonly className?: string
}

const TOOLBAR_CONTROL_SELECTOR = 'button:not(:disabled), a[href]'

function queryToolbarControls(toolbar: HTMLDivElement | null): HTMLElement[] {
  if (!toolbar) return []
  return Array.from(toolbar.querySelectorAll<HTMLElement>(TOOLBAR_CONTROL_SELECTOR))
}

function syncToolbarTabIndexes(controls: readonly HTMLElement[], activeIndex: number): void {
  if (controls.length === 0) return
  const clamped = Math.max(0, Math.min(activeIndex, controls.length - 1))
  for (let i = 0; i < controls.length; i += 1) {
    const control = controls[i]
    if (!control) continue
    const nextTabIndex = i === clamped ? 0 : -1
    if (control.tabIndex !== nextTabIndex) {
      control.tabIndex = nextTabIndex
    }
  }
}

function MessageActionToolbar({
  message,
  labels,
  quickReactions,
  menuItems,
  isMenuOpen,
  onMenuOpenChange,
  onToggleReaction,
  onOpenThread,
  renderMessageActions,
  isRtl,
  unstyled,
  className
}: MessageActionToolbarProps): ReactNode {
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)

  const customActionsNode = renderMessageActions ? renderMessageActions(message) : null
  const reactionCount = onToggleReaction ? quickReactions.length : 0
  const replyIndex = reactionCount
  const builtInCountBeforeMore = reactionCount + (onOpenThread ? 1 : 0)
  // Without custom actions, we know the exact slot indices at SSR/initial render time.
  const moreIndex = builtInCountBeforeMore
  const resolvedBuiltInActive =
    customActionsNode === null ? Math.min(activeIndex, builtInCountBeforeMore) : activeIndex

  useIsomorphicLayoutEffect(() => {
    const controls = queryToolbarControls(toolbarRef.current)
    syncToolbarTabIndexes(controls, activeIndex)
  }, [activeIndex, reactionCount, onOpenThread, customActionsNode])

  const handleFocus = (event: ReactFocusEvent<HTMLDivElement>): void => {
    const controls = queryToolbarControls(toolbarRef.current)
    const target = event.target instanceof HTMLElement ? event.target : null
    if (!target) return
    const idx = controls.indexOf(target)
    if (idx < 0) return
    syncToolbarTabIndexes(controls, idx)
    setActiveIndex(idx)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    ) {
      return
    }

    const controls = queryToolbarControls(toolbarRef.current)
    if (controls.length <= 1) return

    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const currentIdx = activeEl ? controls.indexOf(activeEl) : -1
    const baseIdx = currentIdx >= 0 ? currentIdx : Math.min(activeIndex, controls.length - 1)

    const nextKey = isRtl ? 'ArrowLeft' : 'ArrowRight'
    const prevKey = isRtl ? 'ArrowRight' : 'ArrowLeft'
    let nextIdx: number | null = null

    if (event.key === nextKey) {
      nextIdx = (baseIdx + 1) % controls.length
    } else if (event.key === prevKey) {
      nextIdx = (baseIdx - 1 + controls.length) % controls.length
    } else if (event.key === 'Home') {
      nextIdx = 0
    } else if (event.key === 'End') {
      nextIdx = controls.length - 1
    }

    if (nextIdx === null) return
    const targetControl = controls[nextIdx]
    if (!targetControl) return
    event.preventDefault()
    syncToolbarTabIndexes(controls, nextIdx)
    setActiveIndex(nextIdx)
    targetControl.focus()
  }

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label={labels.messageActions}
      data-slot="chat-thread-actions"
      className={cx(!unstyled && 'kumi-chat-actions', className) || undefined}
      onFocus={handleFocus}
      onKeyDown={handleKeyDown}
    >
      {onToggleReaction
        ? quickReactions.map((emoji, idx) => (
            <button
              key={emoji}
              type="button"
              tabIndex={idx === resolvedBuiltInActive ? 0 : -1}
              aria-label={labels.quickReact(emoji)}
              className={cx(!unstyled && 'kumi-chat-action-emoji') || undefined}
              onClick={() => onToggleReaction(message.id, emoji)}
            >
              {emoji}
            </button>
          ))
        : null}

      {onOpenThread ? (
        <TooltipAdapter label={labels.replyInThread} unstyled={unstyled}>
          <button
            type="button"
            tabIndex={replyIndex === resolvedBuiltInActive ? 0 : -1}
            aria-label={labels.replyInThread}
            className={cx(!unstyled && 'kumi-chat-action-btn') || undefined}
            onClick={() => onOpenThread(message)}
          >
            <MessageSquare size={13.5} aria-hidden="true" />
          </button>
        </TooltipAdapter>
      ) : null}

      {customActionsNode}

      <DropdownMenuAdapter
        open={isMenuOpen}
        onOpenChange={onMenuOpenChange}
        items={menuItems}
        align="end"
        unstyled={unstyled}
        ariaLabel={labels.moreActions}
        trigger={
          <button
            type="button"
            data-action="more"
            tabIndex={customActionsNode === null && moreIndex === resolvedBuiltInActive ? 0 : -1}
            aria-label={labels.moreActions}
            className={cx(!unstyled && 'kumi-chat-action-btn') || undefined}
          >
            <MoreHorizontal size={14} aria-hidden="true" />
          </button>
        }
      />
    </div>
  )
}

interface AuthorAvatarProps {
  readonly author: ChatMessageAuthor
  readonly unstyled: boolean
  readonly className?: string
}

function AuthorAvatar({ author, unstyled, className }: AuthorAvatarProps): ReactNode {
  const safeAvatarUrl = sanitizeImageUrl(author.avatarUrl)
  const hasCustomColor = !safeAvatarUrl && Boolean(author.avatarColor)
  return (
    <span
      data-slot="chat-thread-avatar"
      data-custom-color={hasCustomColor ? '' : undefined}
      aria-hidden="true"
      className={cx(!unstyled && 'kumi-chat-avatar', className) || undefined}
      style={hasCustomColor ? buildAvatarStyle(author.avatarColor) : undefined}
    >
      {safeAvatarUrl ? (
        <img
          src={safeAvatarUrl}
          alt={author.name}
          className={cx(!unstyled && 'kumi-chat-avatar-img') || undefined}
        />
      ) : (
        resolveInitials(author)
      )}
    </span>
  )
}

function buildAvatarStyle(color: string | undefined): CSSProperties | undefined {
  if (!color) return undefined
  // Why: CSS custom properties require casting to CSSProperties under React's strict style type.
  return { '--_kumi-avatar-color': color } as CSSProperties
}

interface AttachmentCardProps {
  readonly attachment: ChatMessageAttachment
  readonly message: ChatMessageItem
  readonly labels: ChatThreadLabels
  readonly unstyled: boolean
  readonly className?: string
  readonly onOpen?: (attachment: ChatMessageAttachment, message: ChatMessageItem) => void
}

function AttachmentCard({
  attachment,
  message,
  labels,
  unstyled,
  className,
  onOpen
}: AttachmentCardProps): ReactNode {
  const safeUrl = sanitizeExternalUrl(attachment.url)
  const icon = attachment.icon ?? resolveAttachmentIcon(attachment)
  const isInteractive = Boolean(onOpen || safeUrl)

  const content = (
    <>
      <span
        className={cx(!unstyled && 'kumi-chat-attachment-icon') || undefined}
        aria-hidden="true"
      >
        {icon}
      </span>
      <span className={cx(!unstyled && 'kumi-chat-attachment-main') || undefined}>
        <span className={cx(!unstyled && 'kumi-chat-attachment-name') || undefined}>
          {attachment.name}
        </span>
        {attachment.meta ? (
          <span className={cx(!unstyled && 'kumi-chat-attachment-meta') || undefined}>
            {attachment.meta}
          </span>
        ) : null}
        {attachment.previewText ? (
          <span className={cx(!unstyled && 'kumi-chat-attachment-preview') || undefined}>
            {attachment.previewText}
          </span>
        ) : null}
      </span>
      {isInteractive ? (
        <ArrowUpRight
          size={13}
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-chat-attachment-open') || undefined}
        />
      ) : null}
    </>
  )

  if (onOpen) {
    return (
      <button
        type="button"
        aria-label={labels.openAttachment(attachment.name)}
        data-slot="chat-thread-attachment-card"
        className={cx(!unstyled && 'kumi-chat-attachment-card', className) || undefined}
        onClick={() => onOpen(attachment, message)}
      >
        {content}
      </button>
    )
  }

  if (safeUrl) {
    return (
      <a
        href={safeUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={labels.openAttachment(attachment.name)}
        data-slot="chat-thread-attachment-card"
        className={cx(!unstyled && 'kumi-chat-attachment-card', className) || undefined}
      >
        {content}
      </a>
    )
  }

  return (
    <span
      data-slot="chat-thread-attachment-card"
      data-readonly=""
      className={cx(!unstyled && 'kumi-chat-attachment-card', className) || undefined}
    >
      {content}
    </span>
  )
}

function buildMessageMenuItems({
  message,
  labels,
  copied,
  canEdit,
  canDelete,
  onCopy,
  onOpenThread,
  onTogglePin,
  onEdit,
  onDelete
}: {
  readonly message: ChatMessageItem
  readonly labels: ChatThreadLabels
  readonly copied: boolean
  readonly canEdit: boolean
  readonly canDelete: boolean
  readonly onCopy: () => void
  readonly onOpenThread?: () => void
  readonly onTogglePin?: () => void
  readonly onEdit?: () => void
  readonly onDelete?: () => void
}): readonly AdapterMenuItem[] {
  const items: AdapterMenuItem[] = [
    {
      type: 'item',
      id: 'copy',
      label: copied ? labels.copied : labels.copy,
      icon: copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />,
      onSelect: onCopy
    }
  ]

  if (onOpenThread) {
    items.push({
      type: 'item',
      id: 'reply',
      label: labels.replyInThread,
      icon: <MessageSquare size={13} aria-hidden="true" />,
      onSelect: onOpenThread
    })
  }

  if (onTogglePin) {
    items.push({
      type: 'item',
      id: 'pin',
      label: message.pinned ? labels.unpin : labels.pin,
      icon: <Pin size={13} aria-hidden="true" />,
      onSelect: onTogglePin
    })
  }

  if (canEdit && onEdit) {
    items.push({
      type: 'item',
      id: 'edit',
      label: labels.edit,
      icon: <Pencil size={13} aria-hidden="true" />,
      onSelect: onEdit
    })
  }

  if (canDelete && onDelete) {
    items.push({ type: 'separator', id: 'sep-danger' })
    items.push({
      type: 'item',
      id: 'delete',
      label: labels.delete,
      icon: <Trash2 size={13} aria-hidden="true" />,
      danger: true,
      onSelect: onDelete
    })
  }

  return items
}

function renderFormattedBody(body: string, unstyled: boolean): ReactNode {
  const nodes: ReactNode[] = []
  let cursor = 0
  let keyIdx = 0

  for (const match of body.matchAll(INLINE_TOKEN_RE)) {
    const matchIndex = match.index ?? 0
    const leading = match[1] ?? ''
    const token = match[2] ?? ''
    const tokenStart = matchIndex + leading.length

    if (tokenStart > cursor) {
      nodes.push(<Fragment key={`t-${keyIdx}`}>{body.slice(cursor, tokenStart)}</Fragment>)
      keyIdx += 1
    }

    if (token.startsWith('@') && token.length > 1) {
      nodes.push(
        <span
          key={`m-${keyIdx}`}
          data-token="mention"
          className={cx(!unstyled && 'kumi-chat-token-mention') || undefined}
        >
          {token}
        </span>
      )
    } else if (token.startsWith('#') && token.length > 1) {
      nodes.push(
        <span
          key={`c-${keyIdx}`}
          data-token="channel"
          className={cx(!unstyled && 'kumi-chat-token-channel') || undefined}
        >
          {token}
        </span>
      )
    }
    keyIdx += 1
    cursor = tokenStart + token.length
  }

  if (nodes.length === 0) {
    return body
  }
  if (cursor < body.length) {
    nodes.push(<Fragment key={`t-${keyIdx}`}>{body.slice(cursor)}</Fragment>)
  }
  return nodes
}

function resolveInitials(author: ChatMessageAuthor): string {
  if (author.initials && author.initials.trim().length > 0) {
    return author.initials.trim().slice(0, 2).toUpperCase()
  }
  const words = author.name.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    return `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`.toUpperCase()
  }
  return author.name.trim().slice(0, 2).toUpperCase() || '?'
}

function resolveAttachmentIcon(attachment: ChatMessageAttachment): ReactNode {
  const probe = `${attachment.kind ?? ''} ${attachment.name}`.toLowerCase()
  if (/\b(png|jpg|jpeg|gif|svg|webp|image)\b|\.(png|jpg|jpeg|gif|svg|webp)$/.test(probe)) {
    return <FileImage size={15} />
  }
  if (/\b(xlsx|xls|csv|sheet|spreadsheet)\b|\.(xlsx|xls|csv)$/.test(probe)) {
    return <FileSpreadsheet size={15} />
  }
  if (/\b(zip|tar|gz|archive)\b|\.(zip|tar|gz)$/.test(probe)) {
    return <FileArchive size={15} />
  }
  if (/\b(ts|tsx|js|jsx|py|json|code|html|css|sql)\b|\.(ts|tsx|js|jsx|py|json|css)$/.test(probe)) {
    return <FileCode2 size={15} />
  }
  return <FileText size={15} />
}

function formatDefaultTimestamp(createdAt: string | Date): string {
  if (createdAt instanceof Date) {
    if (Number.isNaN(createdAt.getTime())) return ''
    return formatUtcHoursMinutes(createdAt)
  }
  const trimmed = createdAt.trim()
  if (!trimmed) return ''
  if (ISO_DATE_PREFIX_RE.test(trimmed)) {
    const parsed = parseIsoDate(trimmed)
    if (parsed) {
      return formatUtcHoursMinutes(parsed)
    }
  }
  return trimmed
}

function parseIsoDate(trimmed: string): Date | null {
  const normalized = ISO_DATETIME_NO_TZ_RE.test(trimmed) ? `${trimmed.replace(' ', 'T')}Z` : trimmed
  const parsed = new Date(normalized)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function formatUtcHoursMinutes(date: Date): string {
  return `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}`
}

function parseTimestampMs(value: string | Date): number | null {
  if (value instanceof Date) {
    const ms = value.getTime()
    return Number.isNaN(ms) ? null : ms
  }
  const trimmed = value.trim()
  if (!ISO_DATE_PREFIX_RE.test(trimmed)) return null
  const parsed = parseIsoDate(trimmed)
  return parsed ? parsed.getTime() : null
}

function parseShortTimeMinutes(value: string | Date): number | null {
  if (typeof value !== 'string') return null
  const match = value.trim().match(SHORT_TIME_RE)
  if (!match) return null
  let hours = Number(match[1])
  const minutes = Number(match[2])
  const meridiem = match[3]?.toLowerCase()
  if (Number.isNaN(hours) || Number.isNaN(minutes) || minutes > 59) return null
  if (meridiem) {
    if (hours < 1 || hours > 12) return null
    if (meridiem === 'am') {
      hours = hours === 12 ? 0 : hours
    } else {
      hours = hours === 12 ? 12 : hours + 12
    }
  } else if (hours > 23) {
    return null
  }
  return hours * 60 + minutes
}

function areWithinGroupWindow(
  prevCreatedAt: string | Date,
  nextCreatedAt: string | Date,
  windowMs: number
): boolean {
  const prevMs = parseTimestampMs(prevCreatedAt)
  const nextMs = parseTimestampMs(nextCreatedAt)
  if (prevMs !== null && nextMs !== null) {
    return Math.abs(nextMs - prevMs) <= windowMs
  }
  const prevMin = parseShortTimeMinutes(prevCreatedAt)
  const nextMin = parseShortTimeMinutes(nextCreatedAt)
  if (prevMin !== null && nextMin !== null) {
    return Math.abs(nextMin - prevMin) * 60_000 <= windowMs
  }
  if (typeof prevCreatedAt === 'string' && typeof nextCreatedAt === 'string') {
    return prevCreatedAt.trim().length > 0 && prevCreatedAt.trim() === nextCreatedAt.trim()
  }
  return false
}
