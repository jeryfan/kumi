// Structured function/tool execution card with expandable input/output inspection, custom payload slot, and artifact jump for @jeryfan/kumi/ai.
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Loader2,
  Wrench
} from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { copyTextToClipboard } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx, sanitizeDomId } from '../../utils/index.js'
import { DEFAULT_AI_LABELS, type ToolCallCardProps, type ToolCallStatus } from './types.js'
import { formatDurationMs } from './urlSafety.js'

export function ToolCallCard({
  name,
  summary,
  status,
  durationMs,
  input,
  output,
  error,
  renderPayload,
  icon,
  artifact,
  onOpenArtifact,
  open: controlledOpen,
  defaultOpen,
  onOpenChange,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  ref,
  ...rest
}: ToolCallCardProps): ReactNode {
  const { dir, density } = useKumi()
  const rawBodyId = useId()
  const bodyId = sanitizeDomId('kumi-ai-tool-body', rawBodyId)
  const labels = useMemo(() => ({ ...DEFAULT_AI_LABELS, ...customLabels }), [customLabels])
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen ?? false)
  const [copiedSection, setCopiedSection] = useState<'input' | 'output' | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const copyRequestIdRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    }
  }, [])

  const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen
  const hasInput = input !== undefined && input !== null
  const hasOutput = output !== undefined && output !== null
  const formattedInput = useMemo(() => formatPayload(input), [input])
  const formattedOutput = useMemo(() => formatPayload(output), [output])
  const showInput =
    hasInput && formattedInput !== null && (Boolean(renderPayload) || formattedInput.length > 0)
  const showOutput =
    hasOutput && formattedOutput !== null && (Boolean(renderPayload) || formattedOutput.length > 0)
  const hasDetails = Boolean(showInput || showOutput || error)

  const toggleOpen = (): void => {
    if (!hasDetails) return
    const next = !isOpen
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next)
    }
    onOpenChange?.(next)
  }

  const copyPayload = (section: 'input' | 'output', text: string): void => {
    const requestId = copyRequestIdRef.current + 1
    copyRequestIdRef.current = requestId
    void copyTextToClipboard(text).then((ok) => {
      if (!ok || !mountedRef.current || copyRequestIdRef.current !== requestId) {
        return
      }
      setCopiedSection(section)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        setCopiedSection(null)
      }, 1600)
    })
  }

  const statusText = getStatusLabel(status, labels)

  const triggerInner = (
    <>
      <span
        data-slot="tool-status"
        data-status={status}
        aria-label={statusText}
        role="img"
        className={cx(!unstyled && 'kumi-ai-tool-status-icon', classNames?.status) || undefined}
      >
        {status === 'running' ? (
          <Loader2
            size={13}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-ai-spin') || undefined}
          />
        ) : status === 'success' ? (
          <CheckCircle2 size={13} aria-hidden="true" />
        ) : status === 'error' ? (
          <AlertCircle size={13} aria-hidden="true" />
        ) : (
          <Clock size={13} aria-hidden="true" />
        )}
      </span>

      <span className={cx(!unstyled && 'kumi-ai-tool-badge-icon') || undefined} aria-hidden="true">
        {icon ?? <Wrench size={12.5} aria-hidden="true" />}
      </span>

      <span
        data-slot="tool-title"
        className={cx(!unstyled && 'kumi-ai-tool-name', classNames?.title) || undefined}
      >
        {name}
      </span>

      {summary ? (
        <span className={cx(!unstyled && 'kumi-ai-tool-summary') || undefined}>{summary}</span>
      ) : null}

      <span className={cx(!unstyled && 'kumi-ai-tool-meta') || undefined}>
        {durationMs !== undefined ? (
          <span className={cx(!unstyled && 'kumi-ai-tool-duration') || undefined}>
            {formatDurationMs(durationMs)}
          </span>
        ) : null}
        {hasDetails ? (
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
        ) : null}
      </span>
    </>
  )

  return (
    <div
      {...rest}
      ref={ref}
      dir={rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="tool-root"
      data-status={status}
      data-open={isOpen && hasDetails ? '' : undefined}
      className={cx(!unstyled && 'kumi-ai-tool', classNames?.root, className) || undefined}
    >
      <div
        data-slot="tool-header"
        className={cx(!unstyled && 'kumi-ai-tool-header', classNames?.header) || undefined}
      >
        {hasDetails ? (
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls={isOpen ? bodyId : undefined}
            className={cx(!unstyled && 'kumi-ai-tool-trigger') || undefined}
            onClick={toggleOpen}
          >
            {triggerInner}
          </button>
        ) : (
          <div data-static="" className={cx(!unstyled && 'kumi-ai-tool-trigger') || undefined}>
            {triggerInner}
          </div>
        )}

        {artifact && onOpenArtifact ? (
          <button
            type="button"
            aria-label={`${labels.openArtifact}: ${artifact.title}`}
            className={cx(!unstyled && 'kumi-ai-tool-artifact-btn') || undefined}
            onClick={() => onOpenArtifact(artifact)}
          >
            <span className={cx(!unstyled && 'kumi-ai-tool-artifact-title') || undefined}>
              {artifact.title}
            </span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {isOpen && hasDetails ? (
        <div
          id={bodyId}
          data-slot="tool-body"
          className={cx(!unstyled && 'kumi-ai-tool-body', classNames?.body) || undefined}
        >
          {showInput && formattedInput !== null ? (
            <div
              data-slot="tool-section"
              className={cx(!unstyled && 'kumi-ai-tool-section', classNames?.section) || undefined}
            >
              <div className={cx(!unstyled && 'kumi-ai-tool-section-head') || undefined}>
                <span>{labels.toolInput}</span>
                <button
                  type="button"
                  aria-label={copiedSection === 'input' ? labels.copied : labels.copy}
                  className={cx(!unstyled && 'kumi-ai-inline-copy') || undefined}
                  onClick={() => copyPayload('input', formattedInput)}
                >
                  {copiedSection === 'input' ? (
                    <Check size={11.5} aria-hidden="true" />
                  ) : (
                    <Copy size={11.5} aria-hidden="true" />
                  )}
                  <span>{copiedSection === 'input' ? labels.copied : labels.copy}</span>
                </button>
              </div>
              {renderPayload ? (
                <div className={cx(!unstyled && 'kumi-ai-tool-payload-custom') || undefined}>
                  {renderPayload(input, 'input')}
                </div>
              ) : (
                <pre className={cx(!unstyled && 'kumi-ai-code-block') || undefined}>
                  <code>{formattedInput}</code>
                </pre>
              )}
            </div>
          ) : null}

          {error ? (
            <div role="alert" className={cx(!unstyled && 'kumi-ai-tool-error') || undefined}>
              {error}
            </div>
          ) : null}

          {showOutput && formattedOutput !== null ? (
            <div
              data-slot="tool-section"
              className={cx(!unstyled && 'kumi-ai-tool-section', classNames?.section) || undefined}
            >
              <div className={cx(!unstyled && 'kumi-ai-tool-section-head') || undefined}>
                <span>{labels.toolOutput}</span>
                <button
                  type="button"
                  aria-label={copiedSection === 'output' ? labels.copied : labels.copy}
                  className={cx(!unstyled && 'kumi-ai-inline-copy') || undefined}
                  onClick={() => copyPayload('output', formattedOutput)}
                >
                  {copiedSection === 'output' ? (
                    <Check size={11.5} aria-hidden="true" />
                  ) : (
                    <Copy size={11.5} aria-hidden="true" />
                  )}
                  <span>{copiedSection === 'output' ? labels.copied : labels.copy}</span>
                </button>
              </div>
              {renderPayload ? (
                <div className={cx(!unstyled && 'kumi-ai-tool-payload-custom') || undefined}>
                  {renderPayload(output, 'output')}
                </div>
              ) : (
                <pre className={cx(!unstyled && 'kumi-ai-code-block') || undefined}>
                  <code>{formattedOutput}</code>
                </pre>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function getStatusLabel(
  status: ToolCallStatus,
  labels: Pick<
    typeof DEFAULT_AI_LABELS,
    'toolPending' | 'toolRunning' | 'toolSuccess' | 'toolError'
  >
): string {
  switch (status) {
    case 'pending':
      return labels.toolPending
    case 'running':
      return labels.toolRunning
    case 'success':
      return labels.toolSuccess
    case 'error':
      return labels.toolError
  }
}

function formatPayload(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    // Why: Circular or non-serializable tool arguments should degrade cleanly to String representation.
    return String(value)
  }
}
