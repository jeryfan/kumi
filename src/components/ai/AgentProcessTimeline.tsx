'use client'
// Frameless real-time agent execution timeline for thinking, tool, MCP, subagent, and status steps with turn-active spinner guard and inline approvals for @jeryfan/kumi/ai.
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDot,
  CircleSlash,
  Clock,
  Copy,
  Loader2,
  Plug,
  ShieldAlert,
  Sparkles,
  Wrench,
  X
} from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { copyTextToClipboard } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx, sanitizeDomId } from '../../utils/index.js'
import {
  DEFAULT_AI_LABELS,
  type AgentArtifactRef,
  type AgentProcessStep,
  type AgentProcessTimelineProps,
  type AgentProcessTimelineSlot,
  type AgentStepKind,
  type AgentStepStatus,
  type AiLabels
} from './types.js'
import { formatDurationMs, formatMessageDurationMs } from './urlSafety.js'

interface AggregateStats {
  readonly awaitingIds: readonly string[]
  readonly runningCount: number
  readonly errorCount: number
  readonly totalDurationMs: number
  readonly hasDuration: boolean
}

export function AgentProcessTimeline({
  steps,
  title,
  variant = 'timeline',
  turnActive = true,
  autoCollapseOnComplete = true,
  open: controlledOpen,
  defaultOpen,
  onOpenChange,
  onApproveStep,
  onRejectStep,
  onOpenSubagent,
  onOpenArtifact,
  renderStepOutput,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  ref,
  ...rest
}: AgentProcessTimelineProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)
  const rawListId = useId()
  const listId = sanitizeDomId('kumi-ai-process', rawListId)
  const labels = useMemo(() => ({ ...DEFAULT_AI_LABELS, ...customLabels }), [customLabels])

  const stats = useMemo(() => collectAggregateStats(steps, turnActive), [steps, turnActive])
  const hasAwaiting = stats.awaitingIds.length > 0
  const hasError = stats.errorCount > 0
  const hasRunning = turnActive && stats.runningCount > 0
  const allSettledCleanly = steps.length > 0 && !hasRunning && !hasAwaiting && !hasError

  const [userOpenChoice, setUserOpenChoice] = useState<boolean | null>(
    defaultOpen !== undefined ? defaultOpen : null
  )
  const prevAwaitingRef = useRef<ReadonlySet<string>>(new Set(stats.awaitingIds))
  const prevHasRunningRef = useRef<boolean>(hasRunning)
  const prevAllSettledRef = useRef<boolean>(allSettledCleanly)

  // Always surface newly arrived awaiting-approval steps even if previously collapsed.
  useEffect(() => {
    const prevSet = prevAwaitingRef.current
    const hasNewAwaiting = stats.awaitingIds.some((id) => !prevSet.has(id))
    prevAwaitingRef.current = new Set(stats.awaitingIds)
    if (hasNewAwaiting) {
      setUserOpenChoice(null)
    }
  }, [stats.awaitingIds])

  // Notify controlled/uncontrolled listeners when auto-collapsing after active steps finish cleanly.
  useEffect(() => {
    const wasRunning = prevHasRunningRef.current
    const wasSettled = prevAllSettledRef.current
    prevHasRunningRef.current = hasRunning
    prevAllSettledRef.current = allSettledCleanly

    if (
      autoCollapseOnComplete &&
      wasRunning &&
      !wasSettled &&
      allSettledCleanly &&
      controlledOpen === undefined &&
      defaultOpen === undefined &&
      userOpenChoice === null
    ) {
      onOpenChange?.(false)
    }
  }, [
    autoCollapseOnComplete,
    hasRunning,
    allSettledCleanly,
    controlledOpen,
    defaultOpen,
    userOpenChoice,
    onOpenChange
  ])

  const defaultExpanded = autoCollapseOnComplete ? hasRunning || hasAwaiting || hasError : true
  const isOpen =
    controlledOpen !== undefined
      ? controlledOpen
      : userOpenChoice !== null
        ? userOpenChoice || hasAwaiting
        : defaultExpanded

  const aggregateStatus: AgentStepStatus = hasAwaiting
    ? 'awaiting-approval'
    : hasRunning
      ? 'running'
      : hasError
        ? 'error'
        : steps.every((s) => resolveEffectiveStatus(s.status, turnActive) === 'cancelled')
          ? 'cancelled'
          : 'success'

  const distinctKinds = useMemo(() => {
    const seen = new Set<AgentStepKind>()
    const order: AgentStepKind[] = []
    for (const step of steps) {
      if (!seen.has(step.kind)) {
        seen.add(step.kind)
        order.push(step.kind)
        if (order.length >= 4) break
      }
    }
    return order
  }, [steps])

  if (steps.length === 0) return null

  const formattedTotalDuration = stats.hasDuration
    ? formatMessageDurationMs(stats.totalDurationMs)
    : undefined

  const summaryText =
    title ??
    (hasAwaiting
      ? labels.processSummaryAwaiting(stats.awaitingIds.length)
      : hasRunning
        ? labels.processSummaryRunning(steps.length)
        : hasError
          ? labels.processSummaryError(steps.length)
          : labels.processSummaryCompleted(steps.length, formattedTotalDuration))

  const toggleTimelineOpen = (): void => {
    const next = !isOpen
    if (controlledOpen === undefined) {
      setUserOpenChoice(next)
    }
    onOpenChange?.(next)
  }

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="process-root"
      data-variant={variant}
      data-status={aggregateStatus}
      data-open={isOpen ? '' : undefined}
      data-turn-active={turnActive ? '' : undefined}
      className={cx(!unstyled && 'kumi-ai-process', classNames?.root, className) || undefined}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        data-slot="process-summary"
        className={cx(!unstyled && 'kumi-ai-process-summary', classNames?.summary) || undefined}
        onClick={toggleTimelineOpen}
      >
        <span
          data-status={aggregateStatus}
          className={cx(!unstyled && 'kumi-ai-process-summary-lead') || undefined}
          aria-hidden="true"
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
          ) : (
            <span className={cx(!unstyled && 'kumi-ai-process-icon-stack') || undefined}>
              {distinctKinds.map((kind) => (
                <span
                  key={kind}
                  data-kind={kind}
                  className={cx(!unstyled && 'kumi-ai-process-stack-dot') || undefined}
                >
                  {renderKindGlyph(kind, 11)}
                </span>
              ))}
            </span>
          )}
        </span>

        <span className={cx(!unstyled && 'kumi-ai-process-summary-text') || undefined}>
          {summaryText}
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
          id={listId}
          data-slot="process-list"
          className={cx(!unstyled && 'kumi-ai-process-list', classNames?.list) || undefined}
        >
          {steps.map((step) => (
            <ProcessStepNode
              key={step.id}
              step={step}
              turnActive={turnActive}
              depth={0}
              labels={labels}
              unstyled={unstyled}
              classNames={classNames}
              onApproveStep={onApproveStep}
              onRejectStep={onRejectStep}
              onOpenSubagent={onOpenSubagent}
              onOpenArtifact={onOpenArtifact}
              renderStepOutput={renderStepOutput}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

interface ProcessStepNodeProps {
  readonly step: AgentProcessStep
  readonly turnActive: boolean
  readonly depth: number
  readonly labels: AiLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<AgentProcessTimelineSlot, string>>
  readonly onApproveStep?: (step: AgentProcessStep) => void
  readonly onRejectStep?: (step: AgentProcessStep) => void
  readonly onOpenSubagent?: (subagentId: string, step: AgentProcessStep) => void
  readonly onOpenArtifact?: (artifact: AgentArtifactRef) => void
  readonly renderStepOutput?: (
    payload: unknown,
    section: 'input' | 'output',
    step: AgentProcessStep
  ) => ReactNode
}

function ProcessStepNode({
  step,
  turnActive,
  depth,
  labels,
  unstyled,
  classNames,
  onApproveStep,
  onRejectStep,
  onOpenSubagent,
  onOpenArtifact,
  renderStepOutput
}: ProcessStepNodeProps): ReactNode {
  const rawBodyId = useId()
  const rawApprovalId = useId()
  const bodyId = sanitizeDomId('kumi-ai-step-body', rawBodyId)
  const approvalId = sanitizeDomId('kumi-ai-step-approval', rawApprovalId)

  const effectiveStatus = resolveEffectiveStatus(step.status, turnActive)
  const isRunning = effectiveStatus === 'running'
  const isAwaiting = effectiveStatus === 'awaiting-approval'
  const isError = effectiveStatus === 'error'
  const isThinking = step.kind === 'thinking'
  const isMcp = step.kind === 'mcp'
  const isSubagent = step.kind === 'subagent'

  const nestedSteps = step.subagent?.steps ?? []
  const nestedStats = useMemo(
    () => (nestedSteps.length > 0 ? collectAggregateStats(nestedSteps, turnActive) : null),
    [nestedSteps, turnActive]
  )
  const nestedNeedsAttention = Boolean(
    nestedStats &&
    (nestedStats.awaitingIds.length > 0 ||
      nestedStats.errorCount > 0 ||
      (turnActive && nestedStats.runningCount > 0))
  )

  const hasInput = step.input !== undefined && step.input !== null
  const hasOutput = step.output !== undefined && step.output !== null
  const formattedInput = useMemo(() => formatPayload(step.input), [step.input])
  const formattedOutput = useMemo(() => formatPayload(step.output), [step.output])
  const showInput =
    hasInput && formattedInput !== null && (Boolean(renderStepOutput) || formattedInput.length > 0)
  const showOutput =
    hasOutput &&
    formattedOutput !== null &&
    (Boolean(renderStepOutput) || formattedOutput.length > 0)
  const hasThinkingContent = Boolean(isThinking && step.content && step.content.length > 0)
  const hasNonThinkingContent = Boolean(!isThinking && step.content && step.content.length > 0)
  const hasSubagentSteps = isSubagent && nestedSteps.length > 0
  const hasDetails = Boolean(
    showInput ||
    showOutput ||
    step.error ||
    hasThinkingContent ||
    hasNonThinkingContent ||
    hasSubagentSteps
  )

  const [userOpen, setUserOpen] = useState<boolean | null>(null)
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(() =>
    step.durationMs !== undefined
      ? step.durationMs
      : isRunning && step.startedAt !== undefined
        ? Math.max(0, Date.now() - step.startedAt)
        : 0
  )
  const [copiedSection, setCopiedSection] = useState<'input' | 'output' | null>(null)

  const copyTimerRef = useRef<number | null>(null)
  const copyRequestIdRef = useRef(0)
  const mountedRef = useRef(true)
  const thinkingPreviewRef = useRef<HTMLDivElement | null>(null)
  const prevStatusRef = useRef<AgentStepStatus>(effectiveStatus)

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

  // Live timer while thinking or tool step is actively running without explicit durationMs.
  useEffect(() => {
    if (!isRunning || step.durationMs !== undefined) return
    const origin = step.startedAt ?? Date.now()
    setLiveElapsedMs(Math.max(0, Date.now() - origin))
    const timer = window.setInterval(() => {
      setLiveElapsedMs(Math.max(0, Date.now() - origin))
    }, 100)
    return () => {
      window.clearInterval(timer)
      const elapsed = Math.max(0, Date.now() - origin)
      if (elapsed > 0) {
        setLiveElapsedMs(elapsed)
      }
    }
  }, [isRunning, step.durationMs, step.startedAt])

  // Auto-open on newly awaiting approval or error; reset thinking expansion when settling cleanly.
  useEffect(() => {
    const prev = prevStatusRef.current
    prevStatusRef.current = effectiveStatus
    if (prev !== 'awaiting-approval' && effectiveStatus === 'awaiting-approval') {
      setUserOpen(true)
    } else if (prev !== 'error' && effectiveStatus === 'error' && step.error) {
      setUserOpen(true)
    } else if (isThinking && prev === 'running' && effectiveStatus === 'success') {
      setUserOpen(false)
    }
  }, [effectiveStatus, isThinking, step.error])

  // Keep live 3-line thinking preview scrolled to latest streamed line.
  useEffect(() => {
    if (!isThinking || !isRunning) return
    const el = thinkingPreviewRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [isThinking, isRunning, step.content])

  const defaultStepOpen =
    isAwaiting || (isError && Boolean(step.error)) || (isSubagent && nestedNeedsAttention)
  const isStepOpen = isAwaiting ? true : userOpen !== null ? userOpen : defaultStepOpen

  const showThinkingPreview = isThinking && isRunning && hasThinkingContent && !isStepOpen
  const showApprovalBar = isAwaiting
  const displayMs = step.durationMs ?? (liveElapsedMs > 0 ? liveElapsedMs : undefined)

  const toggleStep = (): void => {
    if (!hasDetails || isAwaiting) return
    setUserOpen(!isStepOpen)
  }

  const copyPayload = (section: 'input' | 'output', text: string): void => {
    const requestId = copyRequestIdRef.current + 1
    copyRequestIdRef.current = requestId
    void copyTextToClipboard(text).then((ok) => {
      if (!ok || !mountedRef.current || copyRequestIdRef.current !== requestId) return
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

  const primaryLabel = resolveStepPrimaryLabel(step, effectiveStatus, displayMs, labels)
  const statusAriaLabel = getStepStatusLabel(effectiveStatus, labels)

  const headerContent = (
    <>
      <span
        data-status={effectiveStatus}
        data-kind={step.kind}
        role="img"
        aria-label={statusAriaLabel}
        className={cx(!unstyled && 'kumi-ai-process-node-icon') || undefined}
      >
        {renderStepNodeIcon(step, effectiveStatus, unstyled)}
      </span>

      <span className={cx(!unstyled && 'kumi-ai-process-title-wrap') || undefined}>
        {isMcp && step.mcpServer ? (
          <span className={cx(!unstyled && 'kumi-ai-mcp-namespace') || undefined}>
            <span className={cx(!unstyled && 'kumi-ai-mcp-server') || undefined}>
              {step.mcpServer.name}
            </span>
            <span className={cx(!unstyled && 'kumi-ai-mcp-slash') || undefined} aria-hidden="true">
              /
            </span>
            <span className={cx(!unstyled && 'kumi-ai-mcp-tool') || undefined}>
              {step.toolName ?? step.title}
            </span>
          </span>
        ) : (
          <span
            data-shimmer={isThinking && isRunning ? '' : undefined}
            className={cx(!unstyled && 'kumi-ai-process-step-title') || undefined}
          >
            {primaryLabel}
          </span>
        )}

        {isMcp ? (
          <span
            data-transport={step.mcpServer?.transport}
            title={
              step.mcpServer?.transport
                ? `${labels.mcpBadge} (${step.mcpServer.transport})`
                : labels.mcpBadge
            }
            className={cx(!unstyled && 'kumi-ai-mcp-pill') || undefined}
          >
            {labels.mcpBadge}
          </span>
        ) : null}

        {isSubagent && nestedSteps.length > 0 ? (
          <span className={cx(!unstyled && 'kumi-ai-subagent-count') || undefined}>
            {labels.subagentSteps(nestedSteps.length)}
          </span>
        ) : null}

        {step.subtitle ? (
          <span className={cx(!unstyled && 'kumi-ai-process-subtitle') || undefined}>
            {step.subtitle}
          </span>
        ) : null}
      </span>

      <span className={cx(!unstyled && 'kumi-ai-process-step-meta') || undefined}>
        {isAwaiting ? (
          <span className={cx(!unstyled && 'kumi-ai-tool-approval-pill') || undefined}>
            {labels.toolAwaitingApproval}
          </span>
        ) : null}
        {!isThinking && displayMs !== undefined ? (
          <span className={cx(!unstyled && 'kumi-ai-tool-duration') || undefined}>
            {formatDurationMs(displayMs)}
          </span>
        ) : isThinking && !isGenericThinkingTitle(step.title) && displayMs !== undefined ? (
          <span className={cx(!unstyled && 'kumi-ai-tool-duration') || undefined}>
            {formatDurationMs(displayMs)}
          </span>
        ) : null}
        {hasDetails ? (
          <span
            className={cx(!unstyled && 'kumi-ai-disclosure-chevron') || undefined}
            aria-hidden="true"
          >
            {isStepOpen ? (
              <ChevronDown size={12.5} aria-hidden="true" />
            ) : (
              <ChevronRight size={12.5} aria-hidden="true" />
            )}
          </span>
        ) : null}
      </span>
    </>
  )

  return (
    <div
      data-slot="process-step"
      data-kind={step.kind}
      data-status={effectiveStatus}
      data-depth={depth}
      data-open={isStepOpen && hasDetails ? '' : undefined}
      className={cx(!unstyled && 'kumi-ai-process-step', classNames?.step) || undefined}
    >
      <div
        data-slot="process-step-header"
        className={
          cx(!unstyled && 'kumi-ai-process-step-header', classNames?.stepHeader) || undefined
        }
      >
        {hasDetails ? (
          <button
            type="button"
            aria-expanded={isStepOpen}
            aria-controls={isStepOpen ? bodyId : undefined}
            className={cx(!unstyled && 'kumi-ai-process-step-trigger') || undefined}
            onClick={toggleStep}
          >
            {headerContent}
          </button>
        ) : (
          <div
            data-static=""
            className={cx(!unstyled && 'kumi-ai-process-step-trigger') || undefined}
          >
            {headerContent}
          </div>
        )}

        {isSubagent && step.subagent && onOpenSubagent ? (
          <button
            type="button"
            aria-label={`${labels.openSubagent}: ${step.subagent.name}`}
            className={cx(!unstyled && 'kumi-ai-tool-artifact-btn') || undefined}
            onClick={() => {
              if (step.subagent) onOpenSubagent(step.subagent.id, step)
            }}
          >
            <span>{labels.openSubagent}</span>
            <ArrowUpRight size={11.5} aria-hidden="true" />
          </button>
        ) : null}

        {step.artifact && onOpenArtifact ? (
          <button
            type="button"
            aria-label={`${labels.openArtifact}: ${step.artifact.title}`}
            className={cx(!unstyled && 'kumi-ai-tool-artifact-btn') || undefined}
            onClick={() => {
              if (step.artifact) onOpenArtifact(step.artifact)
            }}
          >
            <span className={cx(!unstyled && 'kumi-ai-tool-artifact-title') || undefined}>
              {step.artifact.title}
            </span>
            <ArrowUpRight size={11.5} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Live 3-line top-masked preview while thinking is actively streaming */}
      {showThinkingPreview ? (
        <div
          ref={thinkingPreviewRef}
          data-slot="thinking-preview"
          className={cx(!unstyled && 'kumi-ai-process-thinking-preview') || undefined}
        >
          {step.content}
        </div>
      ) : null}

      {/* Inline approval bar locked open whenever status === awaiting-approval */}
      {showApprovalBar ? (
        <div
          role="group"
          aria-label={`${step.toolName ?? step.title}: ${labels.toolAwaitingApproval}`}
          aria-describedby={approvalId}
          data-slot="process-approval"
          className={cx(!unstyled && 'kumi-ai-process-approval', classNames?.approval) || undefined}
        >
          <span
            id={approvalId}
            className={cx(!unstyled && 'kumi-ai-tool-approval-note') || undefined}
          >
            <ShieldAlert size={13} aria-hidden="true" />
            <span>{step.approval?.reason ?? labels.toolAwaitingApproval}</span>
          </span>
          {onApproveStep || onRejectStep ? (
            <div className={cx(!unstyled && 'kumi-ai-tool-approval-actions') || undefined}>
              {onRejectStep ? (
                <button
                  type="button"
                  className={cx(!unstyled && 'kumi-ai-tool-reject-btn') || undefined}
                  onClick={() => onRejectStep(step)}
                >
                  <X size={12} aria-hidden="true" />
                  <span>{step.approval?.rejectLabel ?? labels.reject}</span>
                </button>
              ) : null}
              {onApproveStep ? (
                <button
                  type="button"
                  className={cx(!unstyled && 'kumi-ai-tool-approve-btn') || undefined}
                  onClick={() => onApproveStep(step)}
                >
                  <Check size={12} aria-hidden="true" />
                  <span>{step.approval?.approveLabel ?? labels.approve}</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Expandable details body */}
      {isStepOpen && hasDetails ? (
        <div
          id={bodyId}
          data-slot="process-step-body"
          className={
            cx(!unstyled && 'kumi-ai-process-step-body', classNames?.stepBody) || undefined
          }
        >
          {hasThinkingContent ? (
            <div className={cx(!unstyled && 'kumi-ai-process-thinking-full') || undefined}>
              {step.content}
              {isRunning ? (
                <span
                  className={cx(!unstyled && 'kumi-ai-caret') || undefined}
                  aria-hidden="true"
                />
              ) : null}
            </div>
          ) : null}

          {hasNonThinkingContent ? (
            <div className={cx(!unstyled && 'kumi-ai-process-content-note') || undefined}>
              {step.content}
            </div>
          ) : null}

          {showInput && formattedInput !== null ? (
            <div className={cx(!unstyled && 'kumi-ai-tool-section') || undefined}>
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
              {renderStepOutput ? (
                <div className={cx(!unstyled && 'kumi-ai-tool-payload-custom') || undefined}>
                  {renderStepOutput(step.input, 'input', step)}
                </div>
              ) : (
                <pre className={cx(!unstyled && 'kumi-ai-code-block') || undefined}>
                  <code>{formattedInput}</code>
                </pre>
              )}
            </div>
          ) : null}

          {step.error ? (
            <div role="alert" className={cx(!unstyled && 'kumi-ai-tool-error') || undefined}>
              {step.error}
            </div>
          ) : null}

          {showOutput && formattedOutput !== null ? (
            <div className={cx(!unstyled && 'kumi-ai-tool-section') || undefined}>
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
              {renderStepOutput ? (
                <div className={cx(!unstyled && 'kumi-ai-tool-payload-custom') || undefined}>
                  {renderStepOutput(step.output, 'output', step)}
                </div>
              ) : (
                <pre className={cx(!unstyled && 'kumi-ai-code-block') || undefined}>
                  <code>{formattedOutput}</code>
                </pre>
              )}
            </div>
          ) : null}

          {hasSubagentSteps ? (
            <div
              data-slot="process-subagent"
              className={
                cx(!unstyled && 'kumi-ai-process-subagent', classNames?.subagent) || undefined
              }
            >
              {nestedSteps.map((child) => (
                <ProcessStepNode
                  key={child.id}
                  step={child}
                  turnActive={turnActive}
                  depth={depth + 1}
                  labels={labels}
                  unstyled={unstyled}
                  classNames={classNames}
                  onApproveStep={onApproveStep}
                  onRejectStep={onRejectStep}
                  onOpenSubagent={onOpenSubagent}
                  onOpenArtifact={onOpenArtifact}
                  renderStepOutput={renderStepOutput}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function resolveEffectiveStatus(status: AgentStepStatus, turnActive: boolean): AgentStepStatus {
  if (!turnActive && (status === 'running' || status === 'pending')) {
    return 'cancelled'
  }
  return status
}

function collectAggregateStats(
  steps: readonly AgentProcessStep[],
  turnActive: boolean
): AggregateStats {
  const awaitingIds: string[] = []
  let runningCount = 0
  let errorCount = 0
  let totalDurationMs = 0
  let hasDuration = false

  const visit = (list: readonly AgentProcessStep[], isTopLevel: boolean): void => {
    for (const step of list) {
      const effective = resolveEffectiveStatus(step.status, turnActive)
      if (effective === 'awaiting-approval') {
        awaitingIds.push(step.id)
      } else if (effective === 'running' || effective === 'pending') {
        runningCount += 1
      } else if (effective === 'error') {
        errorCount += 1
      }
      if (isTopLevel && typeof step.durationMs === 'number' && Number.isFinite(step.durationMs)) {
        totalDurationMs += Math.max(0, step.durationMs)
        hasDuration = true
      }
      if (step.subagent?.steps && step.subagent.steps.length > 0) {
        visit(step.subagent.steps, false)
      }
    }
  }

  visit(steps, true)
  return { awaitingIds, runningCount, errorCount, totalDurationMs, hasDuration }
}

function isGenericThinkingTitle(title: string): boolean {
  const normalized = title.trim().toLowerCase()
  return normalized === '' || normalized === 'thinking' || normalized === 'reasoning'
}

function resolveStepPrimaryLabel(
  step: AgentProcessStep,
  effectiveStatus: AgentStepStatus,
  displayMs: number | undefined,
  labels: AiLabels
): string {
  if (step.kind === 'thinking') {
    const generic = isGenericThinkingTitle(step.title)
    if (effectiveStatus === 'running') {
      const base = generic ? labels.thinking : step.title
      return displayMs !== undefined && displayMs >= 200
        ? `${base} · ${formatSeconds(displayMs)}`
        : base
    }
    if (generic) {
      return displayMs !== undefined && displayMs > 0
        ? labels.thoughtFor(formatSeconds(displayMs))
        : labels.thoughtComplete
    }
    return step.title
  }

  if (step.kind === 'subagent') {
    return step.subagent?.name ?? step.title
  }

  return step.title || step.toolName || ''
}

function renderKindGlyph(kind: AgentStepKind, size: number): ReactNode {
  switch (kind) {
    case 'thinking':
      return <Sparkles size={size} aria-hidden="true" />
    case 'mcp':
      return <Plug size={size} aria-hidden="true" />
    case 'subagent':
      return <Bot size={size} aria-hidden="true" />
    case 'status':
      return <CircleDot size={size} aria-hidden="true" />
    default:
      return <Wrench size={size} aria-hidden="true" />
  }
}

function renderStepNodeIcon(
  step: AgentProcessStep,
  effectiveStatus: AgentStepStatus,
  unstyled: boolean
): ReactNode {
  if (effectiveStatus === 'running') {
    return (
      <Loader2
        size={13}
        aria-hidden="true"
        className={cx(!unstyled && 'kumi-ai-spin') || undefined}
      />
    )
  }
  if (effectiveStatus === 'awaiting-approval') {
    return <ShieldAlert size={13} aria-hidden="true" />
  }
  if (effectiveStatus === 'error') {
    return <AlertCircle size={13} aria-hidden="true" />
  }
  if (effectiveStatus === 'cancelled') {
    return <CircleSlash size={12.5} aria-hidden="true" />
  }
  if (effectiveStatus === 'pending') {
    return <Clock size={12.5} aria-hidden="true" />
  }
  if (step.kind === 'mcp' && step.mcpServer?.icon) {
    return step.mcpServer.icon
  }
  if (step.icon) {
    return step.icon
  }
  if (step.kind === 'status') {
    return <CheckCircle2 size={12} aria-hidden="true" />
  }
  return renderKindGlyph(step.kind, 12.5)
}

function getStepStatusLabel(status: AgentStepStatus, labels: AiLabels): string {
  switch (status) {
    case 'pending':
      return labels.toolPending
    case 'running':
      return labels.toolRunning
    case 'awaiting-approval':
      return labels.toolAwaitingApproval
    case 'success':
      return labels.toolSuccess
    case 'error':
      return labels.toolError
    case 'cancelled':
      return labels.stepCancelled
  }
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

function formatPayload(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    // Why: Circular or non-serializable step payloads must degrade cleanly to String representation.
    return String(value)
  }
}
