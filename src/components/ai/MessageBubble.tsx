'use client'
// Standalone structured message bubble with quote reply cards, adaptive image grids, file cards, grouped corners, and lossless inline edit/resend for @jeryfan/kumi/ai.
import { Check, Copy, Pencil, RefreshCw, Reply, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  copyTextToClipboard,
  IconButtonAdapter,
  useIsomorphicLayoutEffect
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { FallbackMarkdown } from './FallbackMarkdown.js'
import {
  MessageAttachmentsGrid,
  MessageInlineEditor,
  MessageQuoteBlock
} from './MessageContentBlocks.js'
import {
  DEFAULT_AI_LABELS,
  type AgentAttachment,
  type MessageBubbleProps,
  type MessageQuoteRef
} from './types.js'

const EMPTY_ATTACHMENTS: readonly AgentAttachment[] = []

export function MessageBubble({
  role,
  content,
  children,
  authorLabel,
  avatar,
  timestamp,
  status = 'complete',
  assistantStyle = 'flat',
  groupPosition = 'single',
  highlighted = false,
  quote,
  attachments = EMPTY_ATTACHMENTS,
  renderMarkdown,
  highlightCode,
  onQuoteClick,
  onPreviewAttachment,
  editing: controlledEditing,
  defaultEditing = false,
  onEditingChange,
  onEditSubmit,
  onAttachEditFiles,
  onCopy,
  onQuote,
  onRegenerate,
  actions,
  hideActions = false,
  hideHeader,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  ref,
  ...rest
}: MessageBubbleProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(() => ({ ...DEFAULT_AI_LABELS, ...customLabels }), [customLabels])

  const [uncontrolledEditing, setUncontrolledEditing] = useState(defaultEditing)
  const isEditing = controlledEditing !== undefined ? controlledEditing : uncontrolledEditing
  const [draftText, setDraftText] = useState(() => content ?? '')
  const [draftAttachments, setDraftAttachments] = useState<readonly AgentAttachment[]>(
    () => attachments
  )
  const [draftQuote, setDraftQuote] = useState<MessageQuoteRef | null>(() => quote ?? null)
  const [copied, setCopied] = useState(false)

  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const editTriggerRef = useRef<HTMLButtonElement | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const copyRequestIdRef = useRef(0)
  const focusFrameRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const wasEditingRef = useRef(false)
  const latestEditSourceRef = useRef({ content, attachments, quote })

  useIsomorphicLayoutEffect(() => {
    latestEditSourceRef.current = { content, attachments, quote }
  })

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
      if (focusFrameRef.current !== null) {
        window.cancelAnimationFrame(focusFrameRef.current)
        focusFrameRef.current = null
      }
    }
  }, [])

  // Sync draft snapshot and focus textarea only when transitioning false -> true into edit mode.
  useEffect(() => {
    const enteringEdit = isEditing && !wasEditingRef.current
    wasEditingRef.current = isEditing
    if (!enteringEdit) return
    const {
      content: nextContent,
      attachments: nextAttachments,
      quote: nextQuote
    } = latestEditSourceRef.current
    setDraftText(nextContent ?? '')
    setDraftAttachments(nextAttachments)
    setDraftQuote(nextQuote ?? null)
    const frame = window.requestAnimationFrame(() => {
      const el = editTextareaRef.current
      if (el) {
        el.focus()
        const len = el.value.length
        el.setSelectionRange(len, len)
      }
    })
    return () => {
      window.cancelAnimationFrame(frame)
      wasEditingRef.current = false
    }
  }, [isEditing])

  const setEditingState = useCallback(
    (next: boolean, restoreFocus = false) => {
      if (controlledEditing === undefined) {
        setUncontrolledEditing(next)
      }
      onEditingChange?.(next)
      if (!next && restoreFocus) {
        if (focusFrameRef.current !== null) {
          window.cancelAnimationFrame(focusFrameRef.current)
        }
        focusFrameRef.current = window.requestAnimationFrame(() => {
          focusFrameRef.current = null
          editTriggerRef.current?.focus()
        })
      }
    },
    [controlledEditing, onEditingChange]
  )

  const handleOpenEdit = useCallback(() => {
    setDraftText(content ?? '')
    setDraftAttachments(attachments)
    setDraftQuote(quote ?? null)
    setEditingState(true)
  }, [content, attachments, quote, setEditingState])

  const handleCancelEdit = useCallback(() => {
    setEditingState(false, true)
  }, [setEditingState])

  const handleSaveEdit = useCallback(() => {
    const trimmed = draftText.trim()
    if (trimmed.length === 0 && draftAttachments.length === 0) return
    onEditSubmit?.({
      text: trimmed,
      attachments: draftAttachments,
      quote: draftQuote
    })
    setEditingState(false, true)
  }, [draftText, draftAttachments, draftQuote, onEditSubmit, setEditingState])

  const handleAttachEditFiles = useCallback(
    (files: readonly File[]) => {
      if (!onAttachEditFiles) return
      let result: ReturnType<typeof onAttachEditFiles>
      try {
        result = onAttachEditFiles(files)
      } catch {
        // Why: Host file handlers that throw synchronously must not crash the inline edit composer.
        return
      }
      if (!result) return
      if (Array.isArray(result)) {
        if (result.length > 0) {
          setDraftAttachments((prev) => mergeUniqueAttachments(prev, result))
        }
        return
      }
      void Promise.resolve(result)
        .then((resolved) => {
          if (mountedRef.current && Array.isArray(resolved) && resolved.length > 0) {
            setDraftAttachments((prev) => mergeUniqueAttachments(prev, resolved))
          }
        })
        .catch(() => {
          // Why: Rejected host file upload promises are caught here so they never leak unhandledrejection.
        })
    },
    [onAttachEditFiles]
  )

  const plainText = (content ?? '').trim()
  const handleCopy = useCallback(() => {
    onCopy?.(plainText)
    const requestId = copyRequestIdRef.current + 1
    copyRequestIdRef.current = requestId
    void copyTextToClipboard(plainText).then((ok) => {
      if (!ok || !mountedRef.current || copyRequestIdRef.current !== requestId) {
        return
      }
      setCopied(true)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        setCopied(false)
      }, 1600)
    })
  }, [onCopy, plainText])

  const author =
    authorLabel ??
    (role === 'user'
      ? labels.userDefaultName
      : role === 'assistant'
        ? labels.assistantDefaultName
        : labels.systemDefaultName)

  const isGroupedContinuation = groupPosition === 'middle' || groupPosition === 'last'
  const showHeader =
    hideHeader !== undefined ? !hideHeader : role === 'assistant' && !isGroupedContinuation
  const isStreaming = status === 'streaming'

  const showCopyAction = plainText.length > 0
  const showQuoteAction = Boolean(onQuote)
  const showEditAction = Boolean(onEditSubmit)
  const showRegenerateAction = Boolean(onRegenerate)
  const hasAnyAction =
    showCopyAction ||
    showQuoteAction ||
    showEditAction ||
    showRegenerateAction ||
    Boolean(actions) ||
    (role === 'user' && Boolean(timestamp))

  return (
    <article
      {...rest}
      ref={ref}
      dir={resolvedDir}
      aria-label={rest['aria-label'] ?? author}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="bubble-root"
      data-role={role}
      data-status={status}
      data-assistant-style={role === 'assistant' ? assistantStyle : undefined}
      data-group-position={groupPosition}
      data-highlighted={highlighted ? '' : undefined}
      data-editing={isEditing ? '' : undefined}
      className={cx(!unstyled && 'kumi-ai-message', classNames?.root, className) || undefined}
    >
      {showHeader ? (
        <div
          data-slot="bubble-header"
          className={cx(!unstyled && 'kumi-ai-message-head', classNames?.header) || undefined}
        >
          <span
            data-slot="bubble-avatar"
            className={cx(!unstyled && 'kumi-ai-avatar', classNames?.avatar) || undefined}
            aria-hidden="true"
          >
            {avatar ?? <Sparkles size={12.5} aria-hidden="true" />}
          </span>
          <span
            data-slot="bubble-author"
            className={cx(!unstyled && 'kumi-ai-author', classNames?.author) || undefined}
          >
            {author}
          </span>
          {timestamp ? (
            <span
              data-slot="bubble-timestamp"
              className={cx(!unstyled && 'kumi-ai-timestamp', classNames?.timestamp) || undefined}
            >
              {timestamp}
            </span>
          ) : null}
        </div>
      ) : null}

      <div
        data-slot="bubble-surface"
        className={cx(!unstyled && 'kumi-ai-bubble', classNames?.bubble) || undefined}
      >
        {isEditing ? (
          <MessageInlineEditor
            text={draftText}
            attachments={draftAttachments}
            quote={draftQuote}
            labels={labels}
            textareaRef={editTextareaRef}
            allowAttachmentOnlySave={true}
            onTextChange={setDraftText}
            onRemoveAttachment={(attachmentId) => {
              setDraftAttachments((prev) => prev.filter((item) => item.id !== attachmentId))
            }}
            onRemoveQuote={() => setDraftQuote(null)}
            onAttachFiles={onAttachEditFiles ? handleAttachEditFiles : undefined}
            onCancel={handleCancelEdit}
            onSave={handleSaveEdit}
            unstyled={unstyled}
            className={classNames?.editor}
          />
        ) : (
          <>
            {quote ? (
              <MessageQuoteBlock
                quote={quote}
                labels={labels}
                onQuoteClick={onQuoteClick}
                unstyled={unstyled}
                className={classNames?.quote}
              />
            ) : null}

            <MessageAttachmentsGrid
              attachments={attachments}
              labels={labels}
              onPreviewAttachment={onPreviewAttachment}
              unstyled={unstyled}
              imagesClassName={classNames?.images}
              filesClassName={classNames?.files}
            />

            {content && content.length > 0 ? (
              <div
                data-slot="bubble-body"
                className={cx(!unstyled && 'kumi-ai-text-part', classNames?.body) || undefined}
              >
                {renderMarkdown ? (
                  <>
                    {renderMarkdown(content)}
                    {isStreaming ? (
                      <span
                        className={cx(!unstyled && 'kumi-ai-caret') || undefined}
                        aria-hidden="true"
                      />
                    ) : null}
                  </>
                ) : (
                  <FallbackMarkdown
                    text={content}
                    highlightCode={highlightCode}
                    copyLabel={labels.copy}
                    copiedLabel={labels.copied}
                    wrapLabel={labels.wrapLines}
                    unwrapLabel={labels.unwrapLines}
                    codeDefaultLanguage={labels.codeDefaultLanguage}
                    streaming={isStreaming}
                    unstyled={unstyled}
                  />
                )}
              </div>
            ) : null}

            {children}
          </>
        )}
      </div>

      {!hideActions && !isStreaming && !isEditing && role !== 'system' && hasAnyAction ? (
        <div
          data-slot="bubble-actions"
          className={cx(!unstyled && 'kumi-ai-actions', classNames?.actions) || undefined}
        >
          {role === 'user' && timestamp ? (
            <span
              data-slot="bubble-timestamp"
              className={cx(!unstyled && 'kumi-ai-timestamp', classNames?.timestamp) || undefined}
            >
              {timestamp}
            </span>
          ) : null}

          {showCopyAction ? (
            <IconButtonAdapter
              label={copied ? labels.copied : labels.copy}
              icon={
                copied ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )
              }
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-ai-action-btn') || undefined}
              onClick={handleCopy}
            />
          ) : null}

          {showQuoteAction ? (
            <IconButtonAdapter
              label={labels.reply}
              icon={<Reply size={13} aria-hidden="true" />}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-ai-action-btn') || undefined}
              onClick={onQuote}
            />
          ) : null}

          {showEditAction ? (
            <IconButtonAdapter
              ref={editTriggerRef}
              label={labels.edit}
              icon={<Pencil size={12.5} aria-hidden="true" />}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-ai-action-btn') || undefined}
              onClick={handleOpenEdit}
            />
          ) : null}

          {showRegenerateAction ? (
            <IconButtonAdapter
              label={labels.regenerate}
              icon={<RefreshCw size={13} aria-hidden="true" />}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-ai-action-btn') || undefined}
              onClick={onRegenerate}
            />
          ) : null}

          {actions}
        </div>
      ) : null}
    </article>
  )
}

function mergeUniqueAttachments(
  existing: readonly AgentAttachment[],
  incoming: readonly AgentAttachment[]
): readonly AgentAttachment[] {
  const seen = new Set(existing.map((att) => att.id))
  const next = [...existing]
  for (const att of incoming) {
    if (!seen.has(att.id)) {
      seen.add(att.id)
      next.push(att)
    }
  }
  return next
}
