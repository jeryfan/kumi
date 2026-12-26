'use client'
// Internal Span Detail drawer panel for TraceViewer (private to src/components/trace-viewer).
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Cpu,
  Flame,
  Loader2,
  MinusCircle,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { copyTextToClipboard } from '../../adapters/index.js'
import { cx, sanitizeDomId } from '../../utils/index.js'
import {
  formatAttributeValue,
  formatTraceCost,
  formatTraceDuration,
  formatTraceTokens,
  resolveSpanTokenTotal,
  serializeTracePayload,
  type NormalizedSpanNode
} from './traceUtils.js'
import type { TraceLabels, TraceSpan, TraceSpanDetailContext, TraceSpanStatus } from './types.js'

type DetailTab = 'overview' | 'io' | 'events'
const DETAIL_TAB_ORDER: readonly DetailTab[] = ['overview', 'io', 'events']

export interface TraceDetailPanelProps {
  readonly node: NormalizedSpanNode
  readonly minStartMs: number
  readonly isCriticalPath: boolean
  readonly labels: TraceLabels
  readonly unstyled: boolean
  readonly className?: string
  readonly renderSpanDetail?: (context: TraceSpanDetailContext) => ReactNode
  readonly renderPayload?: (
    payload: unknown,
    kind: 'input' | 'output',
    span: TraceSpan
  ) => ReactNode
  readonly onClose: () => void
}

export function TraceDetailPanel({
  node,
  minStartMs,
  isCriticalPath,
  labels,
  unstyled,
  className,
  renderSpanDetail,
  renderPayload,
  onClose
}: TraceDetailPanelProps): ReactNode {
  const [tab, setTab] = useState<DetailTab>('overview')
  const [copiedPayload, setCopiedPayload] = useState<'input' | 'output' | null>(null)
  const idPrefix = sanitizeDomId('kumi-trace-detail', useId())
  const tabRefs = useRef<Record<DetailTab, HTMLButtonElement | null>>({
    overview: null,
    io: null,
    events: null
  })
  const mountedRef = useRef(true)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { span } = node

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const handleCopyPayload = useCallback((kind: 'input' | 'output', payload: unknown) => {
    const serialized = serializeTracePayload(payload)
    void copyTextToClipboard(serialized).then((ok) => {
      if (!mountedRef.current || !ok) return
      setCopiedPayload(kind)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setCopiedPayload(null)
      }, 1500)
    })
  }, [])

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  if (renderSpanDetail) {
    return (
      <div
        role="region"
        aria-label={span.name}
        data-slot="detail"
        onKeyDown={handlePanelKeyDown}
        className={cx(!unstyled && 'kumi-trace-detail', className) || undefined}
      >
        {renderSpanDetail({
          span,
          offsetMs: node.offsetMs,
          selfTimeMs: node.selfTimeMs,
          isCriticalPath,
          onClose
        })}
      </div>
    )
  }

  const attributes = span.attributes ? Object.entries(span.attributes) : []
  const events = span.events ?? []
  const hasIo = span.input !== undefined || span.output !== undefined
  const totalTok = resolveSpanTokenTotal(span)
  const kind = span.kind ?? 'custom'
  const status: TraceSpanStatus = span.status ?? 'ok'

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: DetailTab) => {
    const isRtl =
      typeof window !== 'undefined' &&
      window.getComputedStyle(event.currentTarget).direction === 'rtl'
    const nextKey = isRtl ? 'ArrowLeft' : 'ArrowRight'
    const prevKey = isRtl ? 'ArrowRight' : 'ArrowLeft'
    const idx = DETAIL_TAB_ORDER.indexOf(current)
    let nextTab: DetailTab | undefined

    if (event.key === nextKey) {
      nextTab = DETAIL_TAB_ORDER[(idx + 1) % DETAIL_TAB_ORDER.length]
    } else if (event.key === prevKey) {
      nextTab = DETAIL_TAB_ORDER[(idx - 1 + DETAIL_TAB_ORDER.length) % DETAIL_TAB_ORDER.length]
    } else if (event.key === 'Home') {
      nextTab = DETAIL_TAB_ORDER[0]
    } else if (event.key === 'End') {
      nextTab = DETAIL_TAB_ORDER[DETAIL_TAB_ORDER.length - 1]
    }

    if (nextTab) {
      event.preventDefault()
      setTab(nextTab)
      tabRefs.current[nextTab]?.focus()
    }
  }

  const activeTabId = `${idPrefix}-tab-${tab}`
  const activePanelId = `${idPrefix}-panel-${tab}`

  const tokenBreakdown =
    span.tokens &&
    typeof span.tokens.input === 'number' &&
    typeof span.tokens.output === 'number' &&
    Number.isFinite(span.tokens.input) &&
    Number.isFinite(span.tokens.output)
      ? `${formatTraceTokens(span.tokens.input)} / ${formatTraceTokens(span.tokens.output)}`
      : null

  return (
    <div
      role="region"
      aria-label={span.name}
      data-slot="detail"
      onKeyDown={handlePanelKeyDown}
      className={cx(!unstyled && 'kumi-trace-detail', className) || undefined}
    >
      <div className={cx(!unstyled && 'kumi-trace-detail-header') || undefined}>
        <div className={cx(!unstyled && 'kumi-trace-detail-title-group') || undefined}>
          <span data-kind={kind} className={cx(!unstyled && 'kumi-trace-kind-badge') || undefined}>
            {labels.formatKind(kind)}
          </span>
          <span
            title={span.name}
            className={cx(!unstyled && 'kumi-trace-detail-name') || undefined}
          >
            {span.name}
          </span>
          <span
            role="status"
            data-status={status}
            aria-label={`${labels.detailStatus}: ${labels.formatStatus(status)}`}
            className={cx(!unstyled && 'kumi-trace-status-pill') || undefined}
          >
            {renderStatusIcon(status, unstyled)}
            <span>{labels.formatStatus(status)}</span>
          </span>
          {isCriticalPath ? (
            <span className={cx(!unstyled && 'kumi-trace-critical-pill') || undefined}>
              <Flame size={10} aria-hidden="true" />
              <span>{labels.criticalBadge}</span>
            </span>
          ) : null}
        </div>

        <div className={cx(!unstyled && 'kumi-trace-detail-actions') || undefined}>
          <div
            role="tablist"
            aria-label={span.name}
            className={cx(!unstyled && 'kumi-trace-detail-tabs') || undefined}
          >
            {(
              [
                { id: 'overview', label: labels.detailTabOverview },
                { id: 'io', label: labels.detailTabIo },
                { id: 'events', label: labels.detailTabEvents, count: events.length }
              ] as const
            ).map((item) => {
              const selected = tab === item.id
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    tabRefs.current[item.id] = el
                  }}
                  id={`${idPrefix}-tab-${item.id}`}
                  type="button"
                  role="tab"
                  tabIndex={selected ? 0 : -1}
                  aria-selected={selected}
                  aria-controls={selected ? `${idPrefix}-panel-${item.id}` : undefined}
                  data-active={selected ? 'true' : undefined}
                  onClick={() => setTab(item.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, item.id)}
                  className={cx(!unstyled && 'kumi-trace-detail-tab') || undefined}
                >
                  <span>{item.label}</span>
                  {'count' in item && item.count > 0 ? (
                    <span className={cx(!unstyled && 'kumi-trace-detail-tab-count') || undefined}>
                      {item.count}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
          <button
            type="button"
            aria-label={labels.closeDetails}
            onClick={onClose}
            className={cx(!unstyled && 'kumi-trace-detail-close') || undefined}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        id={activePanelId}
        role="tabpanel"
        aria-labelledby={activeTabId}
        tabIndex={0}
        className={cx(!unstyled && 'kumi-trace-detail-body') || undefined}
      >
        {tab === 'overview' ? (
          <div className={cx(!unstyled && 'kumi-trace-detail-overview') || undefined}>
            {span.errorMessage ? (
              <div
                data-tone="error"
                className={cx(!unstyled && 'kumi-trace-detail-error') || undefined}
              >
                <AlertCircle size={13} aria-hidden="true" />
                <span>{span.errorMessage}</span>
              </div>
            ) : null}

            <div className={cx(!unstyled && 'kumi-trace-detail-metrics') || undefined}>
              <div className={cx(!unstyled && 'kumi-trace-metric') || undefined}>
                <span className={cx(!unstyled && 'kumi-trace-metric-label') || undefined}>
                  <Clock size={11} aria-hidden="true" />
                  {labels.detailStart}
                </span>
                <span className={cx(!unstyled && 'kumi-trace-metric-value') || undefined}>
                  +{formatTraceDuration(node.offsetMs)}
                </span>
              </div>
              <div className={cx(!unstyled && 'kumi-trace-metric') || undefined}>
                <span className={cx(!unstyled && 'kumi-trace-metric-label') || undefined}>
                  {labels.detailDuration}
                </span>
                <span className={cx(!unstyled && 'kumi-trace-metric-value') || undefined}>
                  {formatTraceDuration(node.durationMs)}
                </span>
              </div>
              <div className={cx(!unstyled && 'kumi-trace-metric') || undefined}>
                <span className={cx(!unstyled && 'kumi-trace-metric-label') || undefined}>
                  {labels.detailSelfTime}
                </span>
                <span className={cx(!unstyled && 'kumi-trace-metric-value') || undefined}>
                  {formatTraceDuration(node.selfTimeMs)}
                </span>
              </div>
              {span.service ? (
                <div className={cx(!unstyled && 'kumi-trace-metric') || undefined}>
                  <span className={cx(!unstyled && 'kumi-trace-metric-label') || undefined}>
                    {labels.detailService}
                  </span>
                  <span className={cx(!unstyled && 'kumi-trace-metric-value') || undefined}>
                    {span.service}
                  </span>
                </div>
              ) : null}
              {totalTok > 0 ? (
                <div
                  title={tokenBreakdown ?? undefined}
                  className={cx(!unstyled && 'kumi-trace-metric') || undefined}
                >
                  <span className={cx(!unstyled && 'kumi-trace-metric-label') || undefined}>
                    <Cpu size={11} aria-hidden="true" />
                    {labels.detailTokens}
                  </span>
                  <span className={cx(!unstyled && 'kumi-trace-metric-value') || undefined}>
                    {formatTraceTokens(totalTok)}
                  </span>
                </div>
              ) : null}
              {typeof span.costUsd === 'number' &&
              Number.isFinite(span.costUsd) &&
              span.costUsd > 0 ? (
                <div className={cx(!unstyled && 'kumi-trace-metric') || undefined}>
                  <span className={cx(!unstyled && 'kumi-trace-metric-label') || undefined}>
                    <Coins size={11} aria-hidden="true" />
                    {labels.detailCost}
                  </span>
                  <span className={cx(!unstyled && 'kumi-trace-metric-value') || undefined}>
                    {formatTraceCost(span.costUsd)}
                  </span>
                </div>
              ) : null}
            </div>

            {attributes.length > 0 ? (
              <div className={cx(!unstyled && 'kumi-trace-attrs') || undefined}>
                <div className={cx(!unstyled && 'kumi-trace-section-heading') || undefined}>
                  {labels.detailAttributes}
                </div>
                <dl className={cx(!unstyled && 'kumi-trace-attrs-grid') || undefined}>
                  {attributes.map(([key, val]) => {
                    const formattedVal = formatAttributeValue(val)
                    return (
                      <div
                        key={key}
                        className={cx(!unstyled && 'kumi-trace-attr-row') || undefined}
                      >
                        <dt
                          title={key}
                          className={cx(!unstyled && 'kumi-trace-attr-key') || undefined}
                        >
                          {key}
                        </dt>
                        <dd
                          title={formattedVal}
                          className={cx(!unstyled && 'kumi-trace-attr-val') || undefined}
                        >
                          {formattedVal}
                        </dd>
                      </div>
                    )
                  })}
                </dl>
              </div>
            ) : (
              <p className={cx(!unstyled && 'kumi-trace-detail-muted') || undefined}>
                {labels.detailNoAttributes}
              </p>
            )}
          </div>
        ) : tab === 'io' ? (
          hasIo ? (
            <div className={cx(!unstyled && 'kumi-trace-io-grid') || undefined}>
              {span.input !== undefined ? (
                <div className={cx(!unstyled && 'kumi-trace-io-block') || undefined}>
                  <div className={cx(!unstyled && 'kumi-trace-io-header') || undefined}>
                    <div className={cx(!unstyled && 'kumi-trace-section-heading') || undefined}>
                      {labels.detailInput}
                    </div>
                    {!renderPayload ? (
                      <button
                        type="button"
                        data-copied={copiedPayload === 'input' ? 'true' : undefined}
                        aria-label={
                          copiedPayload === 'input'
                            ? labels.detailCopiedPayload
                            : `${labels.detailCopyPayload}: ${labels.detailInput}`
                        }
                        title={
                          copiedPayload === 'input'
                            ? labels.detailCopiedPayload
                            : labels.detailCopyPayload
                        }
                        onClick={() => handleCopyPayload('input', span.input)}
                        className={cx(!unstyled && 'kumi-trace-copy-btn') || undefined}
                      >
                        {copiedPayload === 'input' ? (
                          <Check size={11} aria-hidden="true" />
                        ) : (
                          <Copy size={11} aria-hidden="true" />
                        )}
                      </button>
                    ) : null}
                  </div>
                  {renderPayload ? (
                    <div className={cx(!unstyled && 'kumi-trace-io-custom') || undefined}>
                      {renderPayload(span.input, 'input', span)}
                    </div>
                  ) : (
                    <pre className={cx(!unstyled && 'kumi-trace-io-pre') || undefined}>
                      {serializeTracePayload(span.input)}
                    </pre>
                  )}
                </div>
              ) : null}
              {span.output !== undefined ? (
                <div className={cx(!unstyled && 'kumi-trace-io-block') || undefined}>
                  <div className={cx(!unstyled && 'kumi-trace-io-header') || undefined}>
                    <div className={cx(!unstyled && 'kumi-trace-section-heading') || undefined}>
                      {labels.detailOutput}
                    </div>
                    {!renderPayload ? (
                      <button
                        type="button"
                        data-copied={copiedPayload === 'output' ? 'true' : undefined}
                        aria-label={
                          copiedPayload === 'output'
                            ? labels.detailCopiedPayload
                            : `${labels.detailCopyPayload}: ${labels.detailOutput}`
                        }
                        title={
                          copiedPayload === 'output'
                            ? labels.detailCopiedPayload
                            : labels.detailCopyPayload
                        }
                        onClick={() => handleCopyPayload('output', span.output)}
                        className={cx(!unstyled && 'kumi-trace-copy-btn') || undefined}
                      >
                        {copiedPayload === 'output' ? (
                          <Check size={11} aria-hidden="true" />
                        ) : (
                          <Copy size={11} aria-hidden="true" />
                        )}
                      </button>
                    ) : null}
                  </div>
                  {renderPayload ? (
                    <div className={cx(!unstyled && 'kumi-trace-io-custom') || undefined}>
                      {renderPayload(span.output, 'output', span)}
                    </div>
                  ) : (
                    <pre className={cx(!unstyled && 'kumi-trace-io-pre') || undefined}>
                      {serializeTracePayload(span.output)}
                    </pre>
                  )}
                </div>
              ) : null}
            </div>
          ) : (
            <p className={cx(!unstyled && 'kumi-trace-detail-muted') || undefined}>
              {labels.detailNoPayload}
            </p>
          )
        ) : events.length > 0 ? (
          <ul className={cx(!unstyled && 'kumi-trace-events-list') || undefined}>
            {events.map((evt, index) => (
              <li
                key={`${evt.name}-${evt.timestampMs}-${index}`}
                data-level={evt.level ?? 'info'}
                className={cx(!unstyled && 'kumi-trace-event-item') || undefined}
              >
                <span className={cx(!unstyled && 'kumi-trace-event-time') || undefined}>
                  +{formatTraceDuration(Math.max(0, evt.timestampMs - minStartMs))}
                </span>
                <span className={cx(!unstyled && 'kumi-trace-event-name') || undefined}>
                  {evt.name}
                </span>
                {evt.attributes ? (
                  <span className={cx(!unstyled && 'kumi-trace-event-meta') || undefined}>
                    {formatAttributeValue(evt.attributes)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className={cx(!unstyled && 'kumi-trace-detail-muted') || undefined}>
            {labels.detailNoEvents}
          </p>
        )}
      </div>
    </div>
  )
}

function renderStatusIcon(status: TraceSpanStatus, unstyled: boolean): ReactNode {
  switch (status) {
    case 'error':
      return <AlertCircle size={11} aria-hidden="true" />
    case 'running':
      return (
        <Loader2
          size={11}
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-trace-spinner') || undefined}
        />
      )
    case 'skipped':
      return <MinusCircle size={11} aria-hidden="true" />
    case 'ok':
      return <CheckCircle2 size={11} aria-hidden="true" />
  }
}
