// Collapsible streaming-aware thinking / reasoning trace disclosure block for @jeryfan/kumi/ai.
import { ChevronDown, ChevronRight, Sparkles } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx, sanitizeDomId } from '../../utils/index.js'
import { DEFAULT_AI_LABELS, type ReasoningBlockProps } from './types.js'

export function ReasoningBlock({
  content,
  title,
  status = 'complete',
  durationMs,
  open: controlledOpen,
  defaultOpen,
  onOpenChange,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  ref,
  ...rest
}: ReasoningBlockProps): ReactNode {
  const { dir, density } = useKumi()
  const rawContentId = useId()
  const contentId = sanitizeDomId('kumi-ai-reasoning', rawContentId)
  const labels = useMemo(() => ({ ...DEFAULT_AI_LABELS, ...customLabels }), [customLabels])
  const isStreaming = status === 'streaming'

  const [uncontrolledOpen, setUncontrolledOpen] = useState<boolean>(defaultOpen ?? isStreaming)
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(durationMs ?? 0)
  const userToggledRef = useRef(false)
  const prevStatusRef = useRef(status)

  // Live elapsed timer when streaming without an explicit host-driven durationMs.
  // Snapshots final elapsed time on streaming exit so completed state retains "Thought for X.Xs".
  useEffect(() => {
    if (!isStreaming || durationMs !== undefined) {
      return
    }
    const startedAt = Date.now()
    setLiveElapsedMs(0)
    const timer = window.setInterval(() => {
      setLiveElapsedMs(Date.now() - startedAt)
    }, 100)
    return () => {
      window.clearInterval(timer)
      const finalElapsed = Date.now() - startedAt
      if (finalElapsed > 0) {
        setLiveElapsedMs(finalElapsed)
      }
    }
  }, [isStreaming, durationMs])

  // Auto-collapse once streaming finishes if uncontrolled and user hasn't manually toggled.
  useEffect(() => {
    const prevStatus = prevStatusRef.current
    prevStatusRef.current = status
    if (
      prevStatus === 'streaming' &&
      status === 'complete' &&
      controlledOpen === undefined &&
      defaultOpen === undefined &&
      !userToggledRef.current
    ) {
      setUncontrolledOpen(false)
      onOpenChange?.(false)
    }
  }, [status, controlledOpen, defaultOpen, onOpenChange])

  const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen
  const displayMs = durationMs ?? (liveElapsedMs > 0 ? liveElapsedMs : undefined)

  const headerTitle = useMemo(() => {
    if (title) return title
    if (isStreaming) {
      return displayMs && displayMs >= 200
        ? `${labels.thinking} · ${formatSeconds(displayMs)}`
        : labels.thinking
    }
    if (displayMs !== undefined && displayMs > 0) {
      return labels.thoughtFor(formatSeconds(displayMs))
    }
    return labels.thoughtComplete
  }, [title, isStreaming, displayMs, labels])

  const toggleOpen = (): void => {
    userToggledRef.current = true
    const next = !isOpen
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next)
    }
    onOpenChange?.(next)
  }

  return (
    <div
      {...rest}
      ref={ref}
      dir={rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="reasoning-root"
      data-status={status}
      data-open={isOpen ? '' : undefined}
      className={cx(!unstyled && 'kumi-ai-reasoning', classNames?.root, className) || undefined}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? contentId : undefined}
        data-slot="reasoning-trigger"
        className={cx(!unstyled && 'kumi-ai-reasoning-trigger', classNames?.trigger) || undefined}
        onClick={toggleOpen}
      >
        <span
          className={cx(!unstyled && 'kumi-ai-reasoning-icon') || undefined}
          data-streaming={isStreaming ? '' : undefined}
          aria-hidden="true"
        >
          <Sparkles size={13} aria-hidden="true" />
        </span>
        <span
          data-slot="reasoning-title"
          className={cx(!unstyled && 'kumi-ai-reasoning-title', classNames?.title) || undefined}
        >
          {headerTitle}
        </span>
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
      </button>

      {isOpen ? (
        <div
          id={contentId}
          data-slot="reasoning-body"
          className={cx(!unstyled && 'kumi-ai-reasoning-body', classNames?.body) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-ai-reasoning-text') || undefined}>
            {content}
            {isStreaming ? (
              <span className={cx(!unstyled && 'kumi-ai-caret') || undefined} aria-hidden="true" />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function formatSeconds(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`
  if (ms >= 60_000) {
    const totalSecs = Math.round(ms / 1000)
    const mins = Math.floor(totalSecs / 60)
    const secs = totalSecs % 60
    return `${mins}m ${secs}s`
  }
  return `${(ms / 1000).toFixed(1)}s`
}
