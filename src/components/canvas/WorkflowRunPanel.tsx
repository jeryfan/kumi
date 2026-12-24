'use client'
// WorkflowRunPanel supporting Full Workflow Test Run, Single-Step Node Run, Last Run inspection, and Run History switching.
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Crosshair,
  History,
  Loader2,
  MinusCircle,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trash2
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import type { CanvasNodeStatus } from './types.js'
import {
  DEFAULT_WORKFLOW_RUN_PANEL_LABELS,
  type WorkflowRunInputField,
  type WorkflowRunPanelProps,
  type WorkflowRunStatus,
  type WorkflowRunStep,
  type WorkflowRunTab
} from './workflowTypes.js'

const RUN_TABS: readonly WorkflowRunTab[] = ['input', 'result', 'detail']

export function WorkflowRunPanel({
  mode = 'workflow',
  targetNode,
  inputFields = [],
  inputValues: controlledInputs,
  defaultInputValues,
  onInputValuesChange,
  run = null,
  activeTab: controlledTab,
  defaultActiveTab,
  onActiveTabChange,
  onRun,
  onStop,
  onClearRun,
  onFocusNode,
  renderPayload,
  history,
  onSelectHistoryRun,
  onClearHistory,
  showHeader = true,
  headerExtra,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowRunPanelProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const idPrefix = useId()
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_RUN_PANEL_LABELS, ...customLabels }),
    [customLabels]
  )

  // Track only fields explicitly edited by the user in uncontrolled mode so updated field.defaultValue stays live.
  const [userEdits, setUserEdits] = useState<Record<string, unknown>>(() =>
    defaultInputValues ? { ...defaultInputValues } : {}
  )
  const [numberDrafts, setNumberDrafts] = useState<Record<string, string>>({})
  const [jsonDrafts, setJsonDrafts] = useState<Record<string, string>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [uncontrolledTab, setUncontrolledTab] = useState<WorkflowRunTab>(
    defaultActiveTab ?? (run && run.status !== 'idle' ? 'result' : 'input')
  )
  const [expandedStepsByRun, setExpandedStepsByRun] = useState<{
    readonly runId: string | null
    readonly map: Readonly<Record<string, boolean>>
  }>({ runId: run?.id ?? null, map: {} })
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const tabRefs = useRef<Record<WorkflowRunTab, HTMLButtonElement | null>>({
    input: null,
    result: null,
    detail: null
  })

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    },
    []
  )

  // Clear local raw text drafts only when field definitions change or controlled inputs diverge externally.
  const fieldSignature = useMemo(
    () => inputFields.map((f) => `${f.name}:${f.type ?? 'text'}`).join('|'),
    [inputFields]
  )
  const lastEmittedInputsRef = useRef<Readonly<Record<string, unknown>> | null>(null)
  const prevFieldSignatureRef = useRef(fieldSignature)
  useEffect(() => {
    const fieldsChanged = prevFieldSignatureRef.current !== fieldSignature
    prevFieldSignatureRef.current = fieldSignature
    if (fieldsChanged) {
      lastEmittedInputsRef.current = null
      setJsonDrafts({})
      setNumberDrafts({})
      setFieldErrors({})
      return
    }
    if (controlledInputs === undefined) return
    const lastEmitted = lastEmittedInputsRef.current
    if (lastEmitted !== null && shallowRecordsEqual(controlledInputs, lastEmitted)) {
      return
    }
    lastEmittedInputsRef.current = null
    setJsonDrafts({})
    setNumberDrafts({})
    setFieldErrors({})
  }, [controlledInputs, fieldSignature])

  const inputs = useMemo(
    () => buildResolvedInputs(inputFields, controlledInputs ?? userEdits),
    [inputFields, controlledInputs, userEdits]
  )

  const activeTab = controlledTab ?? uncontrolledTab

  const setActiveTab = useCallback(
    (tab: WorkflowRunTab) => {
      if (controlledTab === undefined) {
        setUncontrolledTab(tab)
      }
      onActiveTabChange?.(tab)
    },
    [controlledTab, onActiveTabChange]
  )

  // Auto-switch to Result or Trace when a new run begins or finishes (uncontrolled tab).
  const prevRunRef = useRef<{
    readonly id: string | null
    readonly status: WorkflowRunStatus | null
  }>({
    id: run?.id ?? null,
    status: run?.status ?? null
  })
  useEffect(() => {
    const nextId = run?.id ?? null
    const nextStatus = run?.status ?? null
    const prev = prevRunRef.current
    prevRunRef.current = { id: nextId, status: nextStatus }
    if (controlledTab !== undefined) return
    if (nextId !== prev.id && nextStatus === 'running') {
      const targetTab: WorkflowRunTab = mode === 'single-step' ? 'result' : 'detail'
      setUncontrolledTab(targetTab)
      onActiveTabChange?.(targetTab)
    } else if (
      (nextId !== prev.id || prev.status === 'running') &&
      (nextStatus === 'success' || nextStatus === 'error')
    ) {
      setUncontrolledTab('result')
      onActiveTabChange?.('result')
    }
  }, [run?.id, run?.status, controlledTab, mode, onActiveTabChange])

  const updateInput = useCallback(
    (name: string, nextVal: unknown) => {
      const next = { ...inputs, [name]: nextVal }
      if (controlledInputs === undefined) {
        setUserEdits((prev) => ({ ...prev, [name]: nextVal }))
      } else {
        lastEmittedInputsRef.current = next
      }
      setFieldErrors((prev) => {
        if (!prev[name]) return prev
        const copy = { ...prev }
        delete copy[name]
        return copy
      })
      onInputValuesChange?.(next)
    },
    [inputs, controlledInputs, onInputValuesChange]
  )

  const handleTriggerRun = useCallback(() => {
    if (!onRun || run?.status === 'running') return
    const nextErrors: Record<string, string> = {}
    const payload: Record<string, unknown> = { ...inputs }

    for (const field of inputFields) {
      let hasSyntaxError = false
      if (field.type === 'json' && Object.hasOwn(jsonDrafts, field.name)) {
        const draft = jsonDrafts[field.name] ?? ''
        if (draft.trim() === '') {
          payload[field.name] = undefined
        } else {
          try {
            payload[field.name] = JSON.parse(draft)
          } catch {
            // Why: Invalid JSON in test-run input field surfaces inline validation instead of throwing.
            nextErrors[field.name] = labels.invalidJsonField
            hasSyntaxError = true
          }
        }
      }
      if (field.type === 'number' && Object.hasOwn(numberDrafts, field.name)) {
        const draft = (numberDrafts[field.name] ?? '').trim()
        if (draft === '') {
          payload[field.name] = undefined
        } else {
          const parsedNum = Number(draft)
          if (Number.isFinite(parsedNum)) {
            payload[field.name] = parsedNum
          } else {
            nextErrors[field.name] = labels.invalidNumberField
            hasSyntaxError = true
          }
        }
      }
      if (!hasSyntaxError && field.required) {
        const val = payload[field.name]
        if (
          val === undefined ||
          val === null ||
          (typeof val === 'string' && val.trim() === '') ||
          (typeof val === 'number' && !Number.isFinite(val))
        ) {
          nextErrors[field.name] = labels.requiredField
        }
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      setActiveTab('input')
      return
    }
    setFieldErrors({})
    onRun(payload)
  }, [
    onRun,
    run?.status,
    inputs,
    inputFields,
    jsonDrafts,
    numberDrafts,
    labels.invalidJsonField,
    labels.invalidNumberField,
    labels.requiredField,
    setActiveTab
  ])

  const handleCopy = useCallback((id: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {
        // Why: Clipboard permission may be unavailable in non-secure origins or jsdom.
      })
    }
    setCopiedId(id)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null
      setCopiedId(null)
    }, 1500)
  }, [])

  const handleTabKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
      const isRtl = resolvedDir === 'rtl'
      let nextIdx: number | null = null
      if (event.key === 'ArrowRight') {
        nextIdx = (currentIdx + (isRtl ? -1 : 1) + RUN_TABS.length) % RUN_TABS.length
      } else if (event.key === 'ArrowLeft') {
        nextIdx = (currentIdx + (isRtl ? 1 : -1) + RUN_TABS.length) % RUN_TABS.length
      } else if (event.key === 'Home') {
        nextIdx = 0
      } else if (event.key === 'End') {
        nextIdx = RUN_TABS.length - 1
      }
      if (nextIdx === null) return
      event.preventDefault()
      const nextTab = RUN_TABS[nextIdx]
      if (!nextTab) return
      setActiveTab(nextTab)
      tabRefs.current[nextTab]?.focus()
    },
    [resolvedDir, setActiveTab]
  )

  const isRunning = run?.status === 'running'
  const hasCompletedRun = Boolean(run && run.status !== 'idle')
  const runStatus: WorkflowRunStatus = run?.status ?? 'idle'
  const panelTitle = mode === 'single-step' ? labels.singleStepTitle : labels.workflowTitle
  const expandedMap = expandedStepsByRun.runId === (run?.id ?? null) ? expandedStepsByRun.map : {}
  const activeTabId = `${idPrefix}-tab-${activeTab}`
  const activePanelId = `${idPrefix}-panel-${activeTab}`

  const renderStructuredBlock = (
    blockId: string,
    sectionLabel: string,
    section: 'input' | 'process' | 'output',
    payload: unknown,
    step?: WorkflowRunStep
  ): ReactNode => {
    if (payload === undefined) return null
    const text = formatPayloadText(payload)
    return (
      <div className={cx(!unstyled && 'kumi-wf-run-block') || undefined}>
        <div className={cx(!unstyled && 'kumi-wf-run-block-head') || undefined}>
          <span>{sectionLabel}</span>
          <button
            type="button"
            aria-label={copiedId === blockId ? labels.copied : labels.copy}
            className={cx(!unstyled && 'kumi-wf-run-copy-btn') || undefined}
            onClick={() => handleCopy(blockId, text)}
          >
            {copiedId === blockId ? (
              <Check size={11} aria-hidden="true" />
            ) : (
              <Copy size={11} aria-hidden="true" />
            )}
            <span>{copiedId === blockId ? labels.copied : labels.copy}</span>
          </button>
        </div>
        {renderPayload ? (
          <div className={cx(!unstyled && 'kumi-wf-run-payload-custom') || undefined}>
            {renderPayload(payload, { section, step })}
          </div>
        ) : (
          <pre className={cx(!unstyled && 'kumi-wf-run-pre') || undefined}>
            <code>{text}</code>
          </pre>
        )}
      </div>
    )
  }

  return (
    <div
      {...rest}
      ref={ref}
      role="region"
      aria-label={rest['aria-label'] ?? labels.region}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-mode={mode}
      data-status={runStatus}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-run', classNames?.root, className) || undefined}
    >
      {showHeader ? (
        <div
          data-slot="header"
          className={cx(!unstyled && 'kumi-wf-run-header', classNames?.header) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-wf-run-heading') || undefined}>
            {targetNode?.icon ? (
              <span
                className={cx(!unstyled && 'kumi-wf-run-title-icon') || undefined}
                aria-hidden="true"
              >
                {targetNode.icon}
              </span>
            ) : (
              <Sparkles
                size={13.5}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-wf-run-title-icon') || undefined}
              />
            )}
            <span
              title={targetNode?.title ? `${panelTitle} · ${targetNode.title}` : panelTitle}
              className={cx(!unstyled && 'kumi-wf-run-title') || undefined}
            >
              {panelTitle}
            </span>
            <span
              data-status={runStatus}
              className={cx(!unstyled && 'kumi-wf-run-status-pill') || undefined}
            >
              {resolveStatusLabel(runStatus, labels)}
            </span>
          </div>

          <div className={cx(!unstyled && 'kumi-wf-run-header-actions') || undefined}>
            {hasCompletedRun && !isRunning && onClearRun ? (
              <button
                type="button"
                aria-label={labels.clearRun}
                title={labels.clearRun}
                className={cx(!unstyled && 'kumi-wf-run-ghost-btn') || undefined}
                onClick={onClearRun}
              >
                <Trash2 size={12} aria-hidden="true" />
              </button>
            ) : null}
            {isRunning && onStop ? (
              <button
                type="button"
                data-variant="danger"
                className={cx(!unstyled && 'kumi-wf-run-primary-btn') || undefined}
                onClick={onStop}
              >
                <Square size={10.5} fill="currentColor" aria-hidden="true" />
                <span>{labels.stopRun}</span>
              </button>
            ) : onRun ? (
              <button
                type="button"
                disabled={isRunning}
                className={cx(!unstyled && 'kumi-wf-run-primary-btn') || undefined}
                onClick={handleTriggerRun}
              >
                {isRunning ? (
                  <Loader2
                    size={11}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-canvas-spin') || undefined}
                  />
                ) : hasCompletedRun ? (
                  <RotateCcw size={11} aria-hidden="true" />
                ) : (
                  <Play size={10.5} fill="currentColor" aria-hidden="true" />
                )}
                <span>
                  {isRunning
                    ? labels.statusRunning
                    : hasCompletedRun
                      ? labels.rerun
                      : mode === 'single-step'
                        ? labels.runStep
                        : labels.startRun}
                </span>
              </button>
            ) : null}
            {headerExtra}
          </div>
        </div>
      ) : null}

      {/* Optional compact Run History Strip */}
      {history && history.length > 0 && onSelectHistoryRun ? (
        <div className={cx(!unstyled && 'kumi-wf-run-history-strip') || undefined}>
          <div className={cx(!unstyled && 'kumi-wf-run-history-label') || undefined}>
            <History size={11.5} aria-hidden="true" />
            <span>{labels.runsHistory(history.length)}</span>
          </div>
          <div className={cx(!unstyled && 'kumi-wf-run-history-pills') || undefined}>
            {history.slice(0, 6).map((record, idx) => {
              const isCurrent = record.id === run?.id
              return (
                <button
                  key={record.id}
                  type="button"
                  aria-pressed={isCurrent}
                  data-active={isCurrent ? '' : undefined}
                  data-status={record.status}
                  className={cx(!unstyled && 'kumi-wf-run-history-pill') || undefined}
                  onClick={() => onSelectHistoryRun(record)}
                >
                  <span
                    className={cx(!unstyled && 'kumi-wf-run-history-dot') || undefined}
                    aria-hidden="true"
                  />
                  <span>#{history.length - idx}</span>
                  {record.durationMs !== undefined ? (
                    <span className={cx(!unstyled && 'kumi-wf-run-history-ms') || undefined}>
                      {formatDurationMs(record.durationMs)}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
          {onClearHistory ? (
            <button
              type="button"
              aria-label={labels.clearHistory}
              title={labels.clearHistory}
              className={cx(!unstyled && 'kumi-wf-run-ghost-btn') || undefined}
              onClick={onClearHistory}
            >
              <Trash2 size={11} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Segmented Tab Strip: Input | Result | Trace */}
      <div
        role="tablist"
        aria-label={labels.region}
        data-slot="tabs"
        className={cx(!unstyled && 'kumi-wf-run-tabs', classNames?.tabs) || undefined}
      >
        {(
          [
            { id: 'input', label: labels.tabInput },
            { id: 'result', label: labels.tabResult },
            {
              id: 'detail',
              label:
                run && run.steps.length > 0
                  ? `${labels.tabDetail} (${run.steps.length})`
                  : labels.tabDetail
            }
          ] as const
        ).map((tab, idx) => {
          const isSelected = activeTab === tab.id
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el
              }}
              id={`${idPrefix}-tab-${tab.id}`}
              type="button"
              role="tab"
              tabIndex={isSelected ? 0 : -1}
              aria-selected={isSelected}
              aria-controls={`${idPrefix}-panel-${tab.id}`}
              data-active={isSelected ? '' : undefined}
              className={cx(!unstyled && 'kumi-wf-run-tab') || undefined}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, idx)}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Tab Body */}
      <div
        id={activePanelId}
        role="tabpanel"
        aria-labelledby={activeTabId}
        data-slot="body"
        className={cx(!unstyled && 'kumi-wf-run-body', classNames?.body) || undefined}
      >
        {activeTab === 'input' ? (
          <div
            data-slot="form"
            className={cx(!unstyled && 'kumi-wf-run-form', classNames?.form) || undefined}
          >
            {inputFields.length === 0 ? (
              <div className={cx(!unstyled && 'kumi-wf-run-empty-inline') || undefined}>
                {labels.noInputsNeeded}
              </div>
            ) : (
              inputFields.map((field) => {
                const fieldId = `${idPrefix}-field-${field.name}`
                const value = inputs[field.name]
                const err = fieldErrors[field.name]
                const fieldType = field.type ?? 'text'
                return (
                  <div
                    key={field.name}
                    className={cx(!unstyled && 'kumi-wf-run-field') || undefined}
                  >
                    <label
                      htmlFor={fieldId}
                      className={cx(!unstyled && 'kumi-wf-run-field-label') || undefined}
                    >
                      <span>{field.label}</span>
                      {field.required ? (
                        <span
                          className={cx(!unstyled && 'kumi-wf-run-required') || undefined}
                          aria-hidden="true"
                        >
                          *
                        </span>
                      ) : null}
                    </label>
                    {field.description ? (
                      <span className={cx(!unstyled && 'kumi-wf-run-field-desc') || undefined}>
                        {field.description}
                      </span>
                    ) : null}

                    {fieldType === 'textarea' || fieldType === 'json' ? (
                      <textarea
                        id={fieldId}
                        rows={fieldType === 'json' ? 4 : 3}
                        spellCheck={fieldType === 'json' ? false : undefined}
                        placeholder={field.placeholder}
                        value={
                          fieldType === 'json'
                            ? Object.hasOwn(jsonDrafts, field.name)
                              ? (jsonDrafts[field.name] ?? '')
                              : formatPayloadText(value)
                            : typeof value === 'string'
                              ? value
                              : value === undefined
                                ? ''
                                : String(value)
                        }
                        aria-invalid={err ? true : undefined}
                        className={
                          cx(
                            !unstyled && 'kumi-wf-run-textarea',
                            !unstyled && fieldType === 'json' && 'kumi-wf-run-code'
                          ) || undefined
                        }
                        onChange={(event) => {
                          const nextRaw = event.target.value
                          if (fieldType === 'json') {
                            setJsonDrafts((prev) => ({ ...prev, [field.name]: nextRaw }))
                            if (nextRaw.trim() === '') {
                              updateInput(field.name, undefined)
                              return
                            }
                            try {
                              updateInput(field.name, JSON.parse(nextRaw))
                            } catch {
                              // Why: Allow partial JSON typing until the user clicks Run.
                            }
                          } else {
                            updateInput(field.name, nextRaw)
                          }
                        }}
                      />
                    ) : fieldType === 'boolean' ? (
                      <button
                        id={fieldId}
                        type="button"
                        role="switch"
                        aria-checked={Boolean(value)}
                        data-checked={value ? '' : undefined}
                        className={cx(!unstyled && 'kumi-wf-run-switch') || undefined}
                        onClick={() => updateInput(field.name, !value)}
                      >
                        <span
                          className={cx(!unstyled && 'kumi-wf-run-switch-thumb') || undefined}
                        />
                      </button>
                    ) : fieldType === 'select' && field.options ? (
                      <select
                        id={fieldId}
                        value={typeof value === 'string' ? value : (field.options[0]?.value ?? '')}
                        className={cx(!unstyled && 'kumi-wf-run-input') || undefined}
                        onChange={(event) => updateInput(field.name, event.target.value)}
                      >
                        {field.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={fieldId}
                        type={fieldType === 'number' ? 'text' : 'text'}
                        inputMode={fieldType === 'number' ? 'decimal' : undefined}
                        placeholder={field.placeholder}
                        value={
                          fieldType === 'number' && Object.hasOwn(numberDrafts, field.name)
                            ? (numberDrafts[field.name] ?? '')
                            : typeof value === 'string' ||
                                (typeof value === 'number' && Number.isFinite(value))
                              ? String(value)
                              : ''
                        }
                        aria-invalid={err ? true : undefined}
                        className={cx(!unstyled && 'kumi-wf-run-input') || undefined}
                        onChange={(event) => {
                          const nextRaw = event.target.value
                          if (fieldType === 'number') {
                            setNumberDrafts((prev) => ({ ...prev, [field.name]: nextRaw }))
                            const trimmed = nextRaw.trim()
                            if (trimmed === '') {
                              updateInput(field.name, undefined)
                              return
                            }
                            const num = Number(trimmed)
                            if (Number.isFinite(num)) {
                              updateInput(field.name, num)
                            }
                          } else {
                            updateInput(field.name, nextRaw)
                          }
                        }}
                      />
                    )}
                    {err ? (
                      <span
                        role="alert"
                        className={cx(!unstyled && 'kumi-wf-run-field-error') || undefined}
                      >
                        {err}
                      </span>
                    ) : null}
                  </div>
                )
              })
            )}

            {onRun ? (
              <div className={cx(!unstyled && 'kumi-wf-run-form-footer') || undefined}>
                {isRunning && onStop ? (
                  <button
                    type="button"
                    data-variant="danger"
                    className={cx(!unstyled && 'kumi-wf-run-submit-btn') || undefined}
                    onClick={onStop}
                  >
                    <Square size={11} fill="currentColor" aria-hidden="true" />
                    <span>{labels.stopRun}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isRunning}
                    className={cx(!unstyled && 'kumi-wf-run-submit-btn') || undefined}
                    onClick={handleTriggerRun}
                  >
                    {isRunning ? (
                      <Loader2
                        size={11}
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-canvas-spin') || undefined}
                      />
                    ) : (
                      <Play size={11} fill="currentColor" aria-hidden="true" />
                    )}
                    <span>
                      {isRunning
                        ? labels.statusRunning
                        : mode === 'single-step'
                          ? labels.runStep
                          : labels.startRun}
                    </span>
                  </button>
                )}
              </div>
            ) : null}
          </div>
        ) : activeTab === 'result' ? (
          run ? (
            <div
              data-slot="result"
              className={cx(!unstyled && 'kumi-wf-run-result', classNames?.result) || undefined}
            >
              {/* Metrics Strip */}
              <div
                data-slot="metrics"
                className={cx(!unstyled && 'kumi-wf-run-metrics', classNames?.metrics) || undefined}
              >
                <div className={cx(!unstyled && 'kumi-wf-run-metric') || undefined}>
                  <span className={cx(!unstyled && 'kumi-wf-run-metric-label') || undefined}>
                    {labels.metricDuration}
                  </span>
                  <span className={cx(!unstyled && 'kumi-wf-run-metric-val') || undefined}>
                    {formatDurationMs(run.durationMs)}
                  </span>
                </div>
                <div className={cx(!unstyled && 'kumi-wf-run-metric') || undefined}>
                  <span className={cx(!unstyled && 'kumi-wf-run-metric-label') || undefined}>
                    {labels.metricTokens}
                  </span>
                  <span className={cx(!unstyled && 'kumi-wf-run-metric-val') || undefined}>
                    {run.totalTokens !== undefined ? run.totalTokens.toLocaleString('en-US') : '—'}
                  </span>
                </div>
                <div className={cx(!unstyled && 'kumi-wf-run-metric') || undefined}>
                  <span className={cx(!unstyled && 'kumi-wf-run-metric-label') || undefined}>
                    {labels.metricSteps}
                  </span>
                  <span className={cx(!unstyled && 'kumi-wf-run-metric-val') || undefined}>
                    {run.steps.length}
                  </span>
                </div>
              </div>

              {run.error ? (
                <div
                  role="alert"
                  className={cx(!unstyled && 'kumi-wf-run-error-banner') || undefined}
                >
                  <AlertCircle size={13.5} aria-hidden="true" />
                  <span>{run.error}</span>
                </div>
              ) : null}

              {renderStructuredBlock('run-output', labels.sectionOutput, 'output', run.outputs)}
              {renderStructuredBlock('run-input', labels.sectionInput, 'input', run.inputs)}
            </div>
          ) : (
            <div
              data-slot="empty"
              className={cx(!unstyled && 'kumi-wf-run-empty', classNames?.empty) || undefined}
            >
              <Clock size={16} aria-hidden="true" />
              <span>{labels.noRunYet}</span>
            </div>
          )
        ) : (
          /* Detail / Step-by-step Trace Tab */
          <div
            data-slot="step-list"
            className={cx(!unstyled && 'kumi-wf-run-steps', classNames?.stepList) || undefined}
          >
            {!run || run.steps.length === 0 ? (
              <div
                data-slot="empty"
                className={cx(!unstyled && 'kumi-wf-run-empty', classNames?.empty) || undefined}
              >
                <span>{labels.noStepsYet}</span>
              </div>
            ) : (
              run.steps.map((step, idx) => {
                const isExpanded = expandedMap[step.id] ?? idx === run.steps.length - 1
                return (
                  <div
                    key={step.id}
                    data-slot="step-card"
                    data-status={step.status}
                    data-open={isExpanded ? '' : undefined}
                    className={
                      cx(!unstyled && 'kumi-wf-run-step', classNames?.stepCard) || undefined
                    }
                  >
                    <div className={cx(!unstyled && 'kumi-wf-run-step-head') || undefined}>
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        className={cx(!unstyled && 'kumi-wf-run-step-trigger') || undefined}
                        onClick={() =>
                          setExpandedStepsByRun({
                            runId: run.id,
                            map: { ...expandedMap, [step.id]: !isExpanded }
                          })
                        }
                      >
                        <span
                          className={cx(!unstyled && 'kumi-wf-run-step-chevron') || undefined}
                          aria-hidden="true"
                        >
                          {isExpanded ? (
                            <ChevronDown size={12.5} />
                          ) : (
                            <ChevronRight
                              size={12.5}
                              className={
                                cx(!unstyled && 'kumi-wf-run-chevron-collapsed') || undefined
                              }
                            />
                          )}
                        </span>
                        <span
                          data-status={step.status}
                          className={cx(!unstyled && 'kumi-wf-run-step-status') || undefined}
                          aria-hidden="true"
                        >
                          {renderStepStatusIcon(step.status, unstyled)}
                        </span>
                        {step.icon ? (
                          <span
                            className={cx(!unstyled && 'kumi-wf-run-step-icon') || undefined}
                            aria-hidden="true"
                          >
                            {step.icon}
                          </span>
                        ) : null}
                        <span className={cx(!unstyled && 'kumi-wf-run-step-title') || undefined}>
                          {step.title}
                        </span>
                        <span className={cx(!unstyled && 'kumi-wf-run-step-meta') || undefined}>
                          {step.tokens !== undefined ? labels.tokensUnit(step.tokens) : null}
                          {step.tokens !== undefined && step.durationMs !== undefined
                            ? ' · '
                            : null}
                          {step.durationMs !== undefined ? formatDurationMs(step.durationMs) : null}
                        </span>
                      </button>

                      {onFocusNode ? (
                        <button
                          type="button"
                          aria-label={`${labels.focusNode}: ${step.title}`}
                          title={labels.focusNode}
                          className={cx(!unstyled && 'kumi-wf-run-locate-btn') || undefined}
                          onClick={() => onFocusNode(step.nodeId)}
                        >
                          <Crosshair size={11.5} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>

                    {isExpanded ? (
                      <div className={cx(!unstyled && 'kumi-wf-run-step-body') || undefined}>
                        {step.error ? (
                          <div
                            role="alert"
                            className={cx(!unstyled && 'kumi-wf-run-error-banner') || undefined}
                          >
                            <AlertCircle size={13} aria-hidden="true" />
                            <span>{step.error}</span>
                          </div>
                        ) : null}
                        {renderStructuredBlock(
                          `${step.id}:in`,
                          labels.sectionInput,
                          'input',
                          step.inputs,
                          step
                        )}
                        {renderStructuredBlock(
                          `${step.id}:proc`,
                          labels.sectionProcess,
                          'process',
                          step.processData,
                          step
                        )}
                        {renderStructuredBlock(
                          `${step.id}:out`,
                          labels.sectionOutput,
                          'output',
                          step.outputs,
                          step
                        )}
                      </div>
                    ) : null}
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function buildResolvedInputs(
  fields: readonly WorkflowRunInputField[],
  overrides?: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  const next: Record<string, unknown> = {}
  for (const field of fields) {
    if (overrides && Object.hasOwn(overrides, field.name)) {
      next[field.name] = overrides[field.name]
    } else if (field.defaultValue !== undefined) {
      next[field.name] = field.defaultValue
    } else if (field.type === 'boolean') {
      next[field.name] = false
    } else if (field.type === 'select') {
      next[field.name] = field.options?.[0]?.value ?? ''
    } else if (field.type === 'number') {
      next[field.name] = undefined
    } else {
      next[field.name] = ''
    }
  }
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      if (!Object.hasOwn(next, k)) next[k] = v
    }
  }
  return next
}

function formatDurationMs(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—'
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`
  return `${(ms / 1000).toFixed(2)}s`
}

function formatPayloadText(payload: unknown): string {
  if (payload === undefined) return ''
  if (typeof payload === 'string') return payload
  try {
    return JSON.stringify(payload, null, 2)
  } catch {
    // Why: Non-serializable host objects degrade safely to String(payload).
    return String(payload)
  }
}

function resolveStatusLabel(
  status: WorkflowRunStatus,
  labels: typeof DEFAULT_WORKFLOW_RUN_PANEL_LABELS
): string {
  switch (status) {
    case 'running':
      return labels.statusRunning
    case 'success':
      return labels.statusSuccess
    case 'error':
      return labels.statusError
    case 'aborted':
      return labels.statusAborted
    default:
      return labels.statusIdle
  }
}

function renderStepStatusIcon(status: CanvasNodeStatus, unstyled: boolean): ReactNode {
  switch (status) {
    case 'running':
      return (
        <Loader2
          size={12}
          className={cx(!unstyled && 'kumi-canvas-spin') || undefined}
          aria-hidden="true"
        />
      )
    case 'success':
      return <CheckCircle2 size={12} aria-hidden="true" />
    case 'error':
      return <AlertCircle size={12} aria-hidden="true" />
    case 'skipped':
      return <MinusCircle size={12} aria-hidden="true" />
    default:
      return <Clock size={12} aria-hidden="true" />
  }
}

function shallowRecordsEqual(
  a: Readonly<Record<string, unknown>>,
  b: Readonly<Record<string, unknown>>
): boolean {
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (!Object.hasOwn(b, key) || !Object.is(a[key], b[key])) {
      return false
    }
  }
  return true
}
