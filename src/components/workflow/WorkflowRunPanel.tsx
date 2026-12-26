'use client'
// WorkflowRunPanel supporting Full Workflow Test Run, Single-Step Run, 4-Tab Inspection (Input | Result | Detail | Tracing Gantt Waterfall), Floating Appearance, and Run History switching.
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Crosshair,
  FileText,
  History,
  Link2,
  Loader2,
  MinusCircle,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import {
  copyTextToClipboard,
  SelectAdapter,
  SwitchAdapter,
  useIsomorphicLayoutEffect
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx } from '../../utils/index.js'
import type { WorkflowNodeStatus } from './types.js'
import {
  DEFAULT_WORKFLOW_RUN_PANEL_LABELS,
  type WorkflowRunFileValue,
  type WorkflowRunInputField,
  type WorkflowRunPanelProps,
  type WorkflowRunStatus,
  type WorkflowRunStep,
  type WorkflowRunTab,
  type WorkflowTraceStepFilter
} from './workflowTypes.js'

const RUN_TABS: readonly WorkflowRunTab[] = ['input', 'result', 'detail', 'tracing']

interface TraceStepRow {
  readonly step: WorkflowRunStep
  readonly depth: number
  readonly startOffsetMs: number
  readonly durationMs: number
}

export function WorkflowRunPanel({
  mode = 'workflow',
  appearance = 'docked',
  targetNode,
  inputFields = [],
  inputValues: controlledInputs,
  defaultInputValues,
  onInputValuesChange,
  onUploadFile,
  run = null,
  activeTab: controlledTab,
  defaultActiveTab,
  onActiveTabChange,
  onRun,
  onStop,
  onClearRun,
  onFocusNode,
  onRerunFromStep,
  renderTrace,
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
  const [fileUrlDrafts, setFileUrlDrafts] = useState<Record<string, string>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [uncontrolledTab, setUncontrolledTab] = useState<WorkflowRunTab>(
    defaultActiveTab ?? (run && run.status !== 'idle' ? 'result' : 'input')
  )
  const [traceFilter, setTraceFilter] = useState<WorkflowTraceStepFilter>('all')
  const [expandedStepsByRun, setExpandedStepsByRun] = useState<{
    readonly runId: string | null
    readonly map: Readonly<Record<string, boolean>>
  }>({ runId: run?.id ?? null, map: {} })
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const isMountedRef = useRef(true)
  const copyTimerRef = useRef<number | null>(null)
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const fieldEpochRef = useRef(0)
  const singleFileUploadSeqRef = useRef<Record<string, number>>({})
  const tabRefs = useRef<Record<WorkflowRunTab, HTMLButtonElement | null>>({
    input: null,
    result: null,
    detail: null,
    tracing: null
  })

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    }
  }, [])

  // Clear local raw text drafts only when field definitions change or controlled inputs diverge externally.
  const fieldSignature = useMemo(
    () => inputFields.map((f) => `${f.name}:${f.type ?? 'text'}`).join('|'),
    [inputFields]
  )
  const lastEmittedInputsRef = useRef<Readonly<Record<string, unknown>> | null>(null)
  const prevFieldSignatureRef = useRef(fieldSignature)
  const fileUrlDraftsRef = useRef<Record<string, string>>(fileUrlDrafts)
  useIsomorphicLayoutEffect(() => {
    fileUrlDraftsRef.current = fileUrlDrafts
  }, [fileUrlDrafts])

  useEffect(() => {
    const fieldsChanged = prevFieldSignatureRef.current !== fieldSignature
    prevFieldSignatureRef.current = fieldSignature
    if (fieldsChanged) {
      fieldEpochRef.current += 1
      singleFileUploadSeqRef.current = {}
      lastEmittedInputsRef.current = null
      fileUrlDraftsRef.current = {}
      setJsonDrafts({})
      setNumberDrafts({})
      setFileUrlDrafts({})
      setFieldErrors({})
      return
    }
    if (controlledInputs === undefined) return
    const lastEmitted = lastEmittedInputsRef.current
    if (lastEmitted !== null && shallowRecordsEqual(controlledInputs, lastEmitted)) {
      return
    }
    lastEmittedInputsRef.current = null
    fileUrlDraftsRef.current = {}
    setJsonDrafts({})
    setNumberDrafts({})
    setFileUrlDrafts({})
    setFieldErrors({})
  }, [controlledInputs, fieldSignature])

  const inputs = useMemo(
    () => buildResolvedInputs(inputFields, controlledInputs ?? userEdits),
    [inputFields, controlledInputs, userEdits]
  )
  const inputsRef = useRef<Record<string, unknown>>(inputs)
  useIsomorphicLayoutEffect(() => {
    inputsRef.current = inputs
  }, [inputs])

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

  // Auto-switch to Tracing or Result when a new run begins or finishes (uncontrolled tab).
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
      const targetTab: WorkflowRunTab = mode === 'single-step' ? 'result' : 'tracing'
      setUncontrolledTab(targetTab)
      onActiveTabChange?.(targetTab)
    } else if (
      (nextId !== prev.id || prev.status === 'running') &&
      (nextStatus === 'success' || nextStatus === 'error' || nextStatus === 'exception')
    ) {
      setUncontrolledTab('result')
      onActiveTabChange?.('result')
    }
  }, [run?.id, run?.status, controlledTab, mode, onActiveTabChange])

  const clearFieldError = useCallback((name: string) => {
    setFieldErrors((prev) => {
      if (!prev[name]) return prev
      const copy = { ...prev }
      delete copy[name]
      return copy
    })
  }, [])

  const updateInput = useCallback(
    (name: string, nextVal: unknown) => {
      const next = { ...inputsRef.current, [name]: nextVal }
      inputsRef.current = next
      if (controlledInputs === undefined) {
        setUserEdits((prev) => ({ ...prev, [name]: nextVal }))
      } else {
        lastEmittedInputsRef.current = next
      }
      clearFieldError(name)
      onInputValuesChange?.(next)
    },
    [controlledInputs, clearFieldError, onInputValuesChange]
  )

  const handleLocalFileChange = useCallback(
    (field: WorkflowRunInputField, event: ReactChangeEvent<HTMLInputElement>) => {
      const fileList = event.target.files
      if (!fileList || fileList.length === 0) return
      const isList = field.type === 'file-list'
      const maxFiles = isList ? Math.max(1, field.maxFiles ?? 5) : 1
      const existing = normalizeFileValues(inputsRef.current[field.name], isList)
      const selectedFiles: File[] = []
      for (let idx = 0; idx < fileList.length; idx += 1) {
        const file = typeof fileList.item === 'function' ? fileList.item(idx) : fileList[idx]
        if (file) selectedFiles.push(file)
      }
      // Reset native file input value so re-selecting the same file still fires onChange.
      event.target.value = ''
      if (selectedFiles.length === 0) return

      let filesToProcess = selectedFiles
      let overflowed = false
      if (isList) {
        const remaining = maxFiles - existing.length
        if (remaining <= 0) {
          setFieldErrors((prev) => ({
            ...prev,
            [field.name]: labels.maxFilesReached(maxFiles)
          }))
          return
        }
        overflowed = selectedFiles.length > remaining
        filesToProcess = selectedFiles.slice(0, remaining)
      } else {
        filesToProcess = selectedFiles.slice(0, 1)
      }

      const buildFallbackItem = (file: File, idx: number): WorkflowRunFileValue => ({
        id: `file-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}-${idx}`,
        name: file.name,
        transferMethod: 'local_file',
        size: file.size,
        mimeType: file.type || undefined,
        fileType: inferRunFileType(file.name, file.type),
        file
      })

      const requestEpoch = fieldEpochRef.current
      const requestSeq = (singleFileUploadSeqRef.current[field.name] ?? 0) + 1
      if (!isList) {
        singleFileUploadSeqRef.current[field.name] = requestSeq
      }

      const applyResolved = (resolved: readonly WorkflowRunFileValue[], uploadError?: string) => {
        if (!isMountedRef.current || fieldEpochRef.current !== requestEpoch) return
        if (!isList && singleFileUploadSeqRef.current[field.name] !== requestSeq) return

        if (resolved.length > 0) {
          if (!isList) {
            updateInput(field.name, resolved[0])
          } else {
            const latestExisting = normalizeFileValues(inputsRef.current[field.name], true)
            const latestRemaining = Math.max(0, maxFiles - latestExisting.length)
            if (latestRemaining > 0) {
              const accepted = resolved.slice(0, latestRemaining)
              updateInput(field.name, [...latestExisting, ...accepted])
            } else if (!uploadError) {
              setFieldErrors((prev) => ({
                ...prev,
                [field.name]: labels.maxFilesReached(maxFiles)
              }))
              return
            }
          }
        }

        if (uploadError) {
          setFieldErrors((prev) => ({ ...prev, [field.name]: uploadError }))
        } else if (overflowed) {
          setFieldErrors((prev) => ({
            ...prev,
            [field.name]: labels.maxFilesReached(maxFiles)
          }))
        } else if (resolved.length > 0) {
          clearFieldError(field.name)
        }
      }

      if (!onUploadFile) {
        applyResolved(filesToProcess.map((file, idx) => buildFallbackItem(file, idx)))
        return
      }

      void (async () => {
        const uploaded: WorkflowRunFileValue[] = []
        let uploadError: string | undefined
        for (let idx = 0; idx < filesToProcess.length; idx += 1) {
          const file = filesToProcess[idx]
          if (!file) continue
          const fallback = buildFallbackItem(file, idx)
          try {
            const result = await onUploadFile(file, field)
            if (!isMountedRef.current || fieldEpochRef.current !== requestEpoch) return
            if (!isList && singleFileUploadSeqRef.current[field.name] !== requestSeq) return
            if (result) {
              uploaded.push({
                ...fallback,
                ...result,
                file: result.file ?? file
              })
            }
          } catch (err) {
            // Why: Host file upload errors surface as inline field validation messages without leaking unhandled rejections.
            uploadError =
              err instanceof Error && err.message.trim().length > 0
                ? err.message
                : labels.fileUploadFailed
          }
        }
        applyResolved(uploaded, uploadError)
      })()
    },
    [updateInput, clearFieldError, labels, onUploadFile]
  )

  const handleAddFileUrl = useCallback(
    (field: WorkflowRunInputField) => {
      const rawUrl = (fileUrlDraftsRef.current[field.name] ?? '').trim()
      if (!rawUrl) return
      let parsedUrl: URL
      try {
        parsedUrl = new URL(rawUrl)
      } catch {
        // Why: Invalid remote file URL surfaces inline field validation instead of throwing.
        setFieldErrors((prev) => ({ ...prev, [field.name]: labels.invalidFileUrl }))
        return
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        setFieldErrors((prev) => ({ ...prev, [field.name]: labels.invalidFileUrl }))
        return
      }

      const isList = field.type === 'file-list'
      const maxFiles = isList ? Math.max(1, field.maxFiles ?? 5) : 1
      const existing = normalizeFileValues(inputsRef.current[field.name], isList)
      if (isList && existing.length >= maxFiles) {
        setFieldErrors((prev) => ({
          ...prev,
          [field.name]: labels.maxFilesReached(maxFiles)
        }))
        return
      }

      const rawSegment = parsedUrl.pathname.split('/').filter(Boolean).pop() ?? parsedUrl.hostname
      let fileName = rawSegment
      try {
        fileName = decodeURIComponent(rawSegment)
      } catch {
        // Why: Malformed percent-encoding in external URLs falls back safely to the raw segment.
      }
      const fileItem: WorkflowRunFileValue = {
        id: `url-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: fileName || parsedUrl.hostname,
        transferMethod: 'remote_url',
        url: rawUrl,
        fileType: inferRunFileType(fileName)
      }

      if (isList) {
        updateInput(field.name, [...existing, fileItem])
      } else {
        singleFileUploadSeqRef.current[field.name] =
          (singleFileUploadSeqRef.current[field.name] ?? 0) + 1
        updateInput(field.name, fileItem)
      }
      fileUrlDraftsRef.current = { ...fileUrlDraftsRef.current, [field.name]: '' }
      setFileUrlDrafts((prev) => ({ ...prev, [field.name]: '' }))
    },
    [updateInput, labels]
  )

  const handleRemoveFile = useCallback(
    (field: WorkflowRunInputField, fileId: string) => {
      const isList = field.type === 'file-list'
      if (!isList) {
        singleFileUploadSeqRef.current[field.name] =
          (singleFileUploadSeqRef.current[field.name] ?? 0) + 1
        updateInput(field.name, undefined)
        return
      }
      const existing = normalizeFileValues(inputsRef.current[field.name], true)
      updateInput(
        field.name,
        existing.filter((item) => item.id !== fileId)
      )
    },
    [updateInput]
  )

  const handleTriggerRun = useCallback(() => {
    if (!onRun || run?.status === 'running') return
    const nextErrors: Record<string, string> = {}
    const payload: Record<string, unknown> = { ...inputsRef.current }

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

      if (hasSyntaxError) continue

      const val = payload[field.name]
      if (field.required) {
        const isMissing =
          field.type === 'file'
            ? !isWorkflowRunFileValue(val)
            : field.type === 'file-list'
              ? normalizeFileValues(val, true).length === 0
              : val === undefined ||
                val === null ||
                (typeof val === 'string' && val.trim() === '') ||
                (typeof val === 'number' && !Number.isFinite(val))
        if (isMissing) {
          nextErrors[field.name] = labels.requiredField
          continue
        }
      }

      if (
        (field.type === undefined || field.type === 'text' || field.type === 'textarea') &&
        field.maxLength !== undefined &&
        field.maxLength > 0 &&
        typeof val === 'string' &&
        val.length > field.maxLength
      ) {
        nextErrors[field.name] = labels.maxLengthExceeded(field.maxLength)
        continue
      }

      if (field.type === 'number' && typeof val === 'number' && Number.isFinite(val)) {
        if (field.min !== undefined && val < field.min) {
          nextErrors[field.name] = labels.minNumberExceeded(field.min)
          continue
        }
        if (field.max !== undefined && val > field.max) {
          nextErrors[field.name] = labels.maxNumberExceeded(field.max)
          continue
        }
      }

      if (field.type === 'file-list' && field.maxFiles !== undefined) {
        const list = normalizeFileValues(val, true)
        if (list.length > field.maxFiles) {
          nextErrors[field.name] = labels.maxFilesReached(field.maxFiles)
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
  }, [onRun, run?.status, inputFields, jsonDrafts, numberDrafts, labels, setActiveTab])

  const handleCopy = useCallback((id: string, text: string) => {
    void copyTextToClipboard(text).then((copied) => {
      if (!copied || !isMountedRef.current) return
      setCopiedId(id)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        if (isMountedRef.current) {
          setCopiedId(null)
        }
      }, 1500)
    })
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

  const traceRows = useMemo<readonly TraceStepRow[]>(
    () => (run ? buildOrderedTraceRows(run.steps) : []),
    [run]
  )

  const totalTraceTimelineMs = useMemo(() => {
    let maxEnd = run?.durationMs ?? 0
    for (const row of traceRows) {
      maxEnd = Math.max(maxEnd, row.startOffsetMs + row.durationMs)
    }
    return Math.max(1, maxEnd)
  }, [run?.durationMs, traceRows])

  const stepCounts = useMemo(() => {
    let success = 0
    let error = 0
    let exception = 0
    let running = 0
    let skipped = 0
    for (const step of run?.steps ?? []) {
      if (step.status === 'success') success += 1
      else if (step.status === 'error') error += 1
      else if (step.status === 'exception') exception += 1
      else if (step.status === 'running') running += 1
      else if (step.status === 'skipped') skipped += 1
    }
    return {
      total: run?.steps.length ?? 0,
      success,
      error,
      exception,
      running,
      skipped
    }
  }, [run?.steps])

  const filteredTraceRows = useMemo(() => {
    if (traceFilter === 'all') return traceRows
    return traceRows.filter(({ step }) => {
      if (traceFilter === 'failed') return step.status === 'error' || step.status === 'exception'
      if (traceFilter === 'running') return step.status === 'running'
      if (traceFilter === 'success') return step.status === 'success'
      return true
    })
  }, [traceRows, traceFilter])

  const defaultExpandedStepId = useMemo<string | null>(() => {
    if (filteredTraceRows.length === 0) return null
    const failed =
      filteredTraceRows.find(({ step }) => step.status === 'error') ??
      filteredTraceRows.find(({ step }) => step.status === 'exception')
    if (failed) return failed.step.id
    for (let i = filteredTraceRows.length - 1; i >= 0; i -= 1) {
      const row = filteredTraceRows[i]
      if (row && (row.step.status === 'success' || row.step.status === 'skipped')) {
        return row.step.id
      }
    }
    return filteredTraceRows[filteredTraceRows.length - 1]?.step.id ?? null
  }, [filteredTraceRows])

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
      data-appearance={appearance}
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
            ) : onRun && (isRunning || activeTab !== 'input') ? (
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

      {/* 4-Tab Segmented Strip: Input | Result | Detail | Tracing */}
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
            { id: 'detail', label: labels.tabDetail },
            {
              id: 'tracing',
              label:
                run && run.steps.length > 0
                  ? `${labels.tabTracing} (${run.steps.length})`
                  : labels.tabTracing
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
                const isFileField = fieldType === 'file' || fieldType === 'file-list'
                const isFileList = fieldType === 'file-list'
                const currentFiles = isFileField ? normalizeFileValues(value, isFileList) : []
                const effectiveMaxFiles = isFileList ? Math.max(1, field.maxFiles ?? 5) : 1
                const uploadMethod = field.uploadMethod ?? 'both'
                const acceptAttr = isFileField
                  ? buildFileAcceptAttr(field.allowedFileTypes, field.customExtensions)
                  : undefined
                const stringLen = typeof value === 'string' ? value.length : 0
                const overLength =
                  (fieldType === 'text' || fieldType === 'textarea') &&
                  field.maxLength !== undefined &&
                  field.maxLength > 0 &&
                  stringLen > field.maxLength

                return (
                  <div
                    key={field.name}
                    className={cx(!unstyled && 'kumi-wf-run-field') || undefined}
                  >
                    <div className={cx(!unstyled && 'kumi-wf-run-field-head') || undefined}>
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
                      {isFileList ? (
                        <span className={cx(!unstyled && 'kumi-wf-run-field-counter') || undefined}>
                          {labels.fileCountHint(currentFiles.length, effectiveMaxFiles)}
                        </span>
                      ) : (fieldType === 'text' || fieldType === 'textarea') &&
                        field.maxLength !== undefined &&
                        field.maxLength > 0 ? (
                        <span
                          data-invalid={overLength ? '' : undefined}
                          className={cx(!unstyled && 'kumi-wf-run-field-counter') || undefined}
                        >
                          {stringLen}/{field.maxLength}
                        </span>
                      ) : null}
                    </div>
                    {field.description ? (
                      <span className={cx(!unstyled && 'kumi-wf-run-field-desc') || undefined}>
                        {field.description}
                      </span>
                    ) : null}

                    {isFileField ? (
                      <div
                        data-slot="file-control"
                        data-invalid={err ? '' : undefined}
                        className={cx(!unstyled && 'kumi-wf-run-file-control') || undefined}
                      >
                        {uploadMethod === 'local_file' || uploadMethod === 'both' ? (
                          <div
                            className={cx(!unstyled && 'kumi-wf-run-file-upload-row') || undefined}
                          >
                            <input
                              ref={(el) => {
                                if (el) {
                                  fileInputRefs.current[field.name] = el
                                } else {
                                  delete fileInputRefs.current[field.name]
                                }
                              }}
                              type="file"
                              accept={acceptAttr}
                              multiple={isFileList}
                              tabIndex={-1}
                              aria-hidden="true"
                              className={cx(!unstyled && 'kumi-wf-run-file-native') || undefined}
                              style={unstyled ? { display: 'none' } : undefined}
                              onChange={(event) => handleLocalFileChange(field, event)}
                            />
                            <button
                              id={fieldId}
                              type="button"
                              disabled={isFileList && currentFiles.length >= effectiveMaxFiles}
                              onClick={() => fileInputRefs.current[field.name]?.click()}
                              className={
                                cx(!unstyled && 'kumi-wf-run-file-upload-btn') || undefined
                              }
                            >
                              <Upload size={12.5} aria-hidden="true" />
                              <span>{isFileList ? labels.uploadFiles : labels.uploadFile}</span>
                            </button>
                          </div>
                        ) : null}

                        {uploadMethod === 'remote_url' || uploadMethod === 'both' ? (
                          <div className={cx(!unstyled && 'kumi-wf-run-file-url-row') || undefined}>
                            <input
                              id={uploadMethod === 'remote_url' ? fieldId : `${fieldId}-url`}
                              type="url"
                              placeholder={field.placeholder ?? labels.fileUrlPlaceholder}
                              aria-label={`${field.label} URL`}
                              aria-invalid={err ? true : undefined}
                              value={fileUrlDrafts[field.name] ?? ''}
                              disabled={isFileList && currentFiles.length >= effectiveMaxFiles}
                              className={cx(!unstyled && 'kumi-wf-run-input') || undefined}
                              onChange={(event) => {
                                const nextUrl = event.target.value
                                fileUrlDraftsRef.current = {
                                  ...fileUrlDraftsRef.current,
                                  [field.name]: nextUrl
                                }
                                setFileUrlDrafts((prev) => ({ ...prev, [field.name]: nextUrl }))
                                clearFieldError(field.name)
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault()
                                  handleAddFileUrl(field)
                                }
                              }}
                            />
                            <button
                              type="button"
                              disabled={
                                !(fileUrlDrafts[field.name] ?? '').trim() ||
                                (isFileList && currentFiles.length >= effectiveMaxFiles)
                              }
                              onClick={() => handleAddFileUrl(field)}
                              className={cx(!unstyled && 'kumi-wf-run-file-add-btn') || undefined}
                            >
                              {labels.addFileUrl}
                            </button>
                          </div>
                        ) : null}

                        {currentFiles.length > 0 ? (
                          <div className={cx(!unstyled && 'kumi-wf-run-file-list') || undefined}>
                            {currentFiles.map((fileItem) => (
                              <div
                                key={fileItem.id}
                                data-slot="file-chip"
                                className={cx(!unstyled && 'kumi-wf-run-file-chip') || undefined}
                              >
                                <span
                                  className={
                                    cx(!unstyled && 'kumi-wf-run-file-chip-icon') || undefined
                                  }
                                  aria-hidden="true"
                                >
                                  {fileItem.transferMethod === 'remote_url' ? (
                                    <Link2 size={12} />
                                  ) : (
                                    <FileText size={12} />
                                  )}
                                </span>
                                <span
                                  className={
                                    cx(!unstyled && 'kumi-wf-run-file-chip-info') || undefined
                                  }
                                >
                                  <span
                                    title={fileItem.name}
                                    className={
                                      cx(!unstyled && 'kumi-wf-run-file-chip-name') || undefined
                                    }
                                  >
                                    {fileItem.name}
                                  </span>
                                  <span
                                    title={fileItem.url}
                                    className={
                                      cx(!unstyled && 'kumi-wf-run-file-chip-meta') || undefined
                                    }
                                  >
                                    {fileItem.transferMethod === 'remote_url'
                                      ? (fileItem.url ?? '')
                                      : formatRunFileSize(fileItem.size)}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  aria-label={`${labels.removeFile} ${fileItem.name}`}
                                  onClick={() => handleRemoveFile(field, fileItem.id)}
                                  className={
                                    cx(!unstyled && 'kumi-wf-run-file-chip-remove') || undefined
                                  }
                                >
                                  <X size={11.5} aria-hidden="true" />
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : fieldType === 'textarea' || fieldType === 'json' ? (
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
                        aria-invalid={err || overLength ? true : undefined}
                        className={
                          cx(
                            !unstyled && 'kumi-wf-run-textarea',
                            !unstyled && fieldType === 'json' && 'kumi-wf-run-code'
                          ) || undefined
                        }
                        onChange={(event) => {
                          const nextRaw = event.target.value
                          if (fieldType === 'json') {
                            setJsonDrafts((prev) => ({
                              ...prev,
                              [field.name]: nextRaw
                            }))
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
                      <SwitchAdapter
                        id={fieldId}
                        checked={Boolean(value)}
                        onCheckedChange={(checked) => updateInput(field.name, checked)}
                        unstyled={unstyled}
                      />
                    ) : fieldType === 'select' && field.options ? (
                      <SelectAdapter
                        id={fieldId}
                        value={typeof value === 'string' ? value : (field.options[0]?.value ?? '')}
                        options={field.options}
                        onValueChange={(nextVal) => updateInput(field.name, nextVal)}
                        invalid={Boolean(err)}
                        ariaLabel={field.label}
                        unstyled={unstyled}
                      />
                    ) : (
                      <input
                        id={fieldId}
                        type="text"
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
                        aria-invalid={err || overLength ? true : undefined}
                        className={cx(!unstyled && 'kumi-wf-run-input') || undefined}
                        onChange={(event) => {
                          const nextRaw = event.target.value
                          if (fieldType === 'number') {
                            setNumberDrafts((prev) => ({
                              ...prev,
                              [field.name]: nextRaw
                            }))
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
        ) : activeTab === 'detail' ? (
          run ? (
            <div
              data-slot="detail"
              className={cx(!unstyled && 'kumi-wf-run-detail', classNames?.detail) || undefined}
            >
              <dl className={cx(!unstyled && 'kumi-wf-run-meta-grid') || undefined}>
                <div className={cx(!unstyled && 'kumi-wf-run-meta-row') || undefined}>
                  <dt className={cx(!unstyled && 'kumi-wf-run-meta-key') || undefined}>
                    {labels.detailStatus}
                  </dt>
                  <dd className={cx(!unstyled && 'kumi-wf-run-meta-val') || undefined}>
                    <span
                      data-status={run.status}
                      className={cx(!unstyled && 'kumi-wf-run-status-pill') || undefined}
                    >
                      {resolveStatusLabel(run.status, labels)}
                    </span>
                  </dd>
                </div>

                <div className={cx(!unstyled && 'kumi-wf-run-meta-row') || undefined}>
                  <dt className={cx(!unstyled && 'kumi-wf-run-meta-key') || undefined}>
                    {labels.detailRunId}
                  </dt>
                  <dd className={cx(!unstyled && 'kumi-wf-run-meta-val') || undefined}>
                    <code className={cx(!unstyled && 'kumi-wf-run-id-code') || undefined}>
                      {run.id}
                    </code>
                    <button
                      type="button"
                      aria-label={copiedId === 'run-id' ? labels.copied : labels.copy}
                      onClick={() => handleCopy('run-id', run.id)}
                      className={cx(!unstyled && 'kumi-wf-run-copy-btn') || undefined}
                    >
                      {copiedId === 'run-id' ? (
                        <Check size={11} aria-hidden="true" />
                      ) : (
                        <Copy size={11} aria-hidden="true" />
                      )}
                    </button>
                  </dd>
                </div>

                <div className={cx(!unstyled && 'kumi-wf-run-meta-row') || undefined}>
                  <dt className={cx(!unstyled && 'kumi-wf-run-meta-key') || undefined}>
                    {labels.detailStartedAt}
                  </dt>
                  <dd className={cx(!unstyled && 'kumi-wf-run-meta-val') || undefined}>
                    {run.startedAt ?? '—'}
                  </dd>
                </div>

                <div className={cx(!unstyled && 'kumi-wf-run-meta-row') || undefined}>
                  <dt className={cx(!unstyled && 'kumi-wf-run-meta-key') || undefined}>
                    {labels.detailDuration}
                  </dt>
                  <dd className={cx(!unstyled && 'kumi-wf-run-meta-val') || undefined}>
                    {formatDurationMs(run.durationMs)}
                  </dd>
                </div>

                <div className={cx(!unstyled && 'kumi-wf-run-meta-row') || undefined}>
                  <dt className={cx(!unstyled && 'kumi-wf-run-meta-key') || undefined}>
                    {labels.detailTotalTokens}
                  </dt>
                  <dd className={cx(!unstyled && 'kumi-wf-run-meta-val') || undefined}>
                    {run.totalTokens !== undefined ? run.totalTokens.toLocaleString('en-US') : '—'}
                  </dd>
                </div>

                <div className={cx(!unstyled && 'kumi-wf-run-meta-row') || undefined}>
                  <dt className={cx(!unstyled && 'kumi-wf-run-meta-key') || undefined}>
                    {labels.detailStepCounts}
                  </dt>
                  <dd className={cx(!unstyled && 'kumi-wf-run-meta-val') || undefined}>
                    <span className={cx(!unstyled && 'kumi-wf-run-step-counts') || undefined}>
                      <span>{stepCounts.total}</span>
                      {stepCounts.success > 0 ? (
                        <span
                          data-status="success"
                          className={cx(!unstyled && 'kumi-wf-run-count-chip') || undefined}
                        >
                          {stepCounts.success} {labels.filterSuccess.toLowerCase()}
                        </span>
                      ) : null}
                      {stepCounts.error > 0 ? (
                        <span
                          data-status="error"
                          className={cx(!unstyled && 'kumi-wf-run-count-chip') || undefined}
                        >
                          {stepCounts.error} {labels.filterFailed.toLowerCase()}
                        </span>
                      ) : null}
                      {stepCounts.exception > 0 ? (
                        <span
                          data-status="exception"
                          className={cx(!unstyled && 'kumi-wf-run-count-chip') || undefined}
                        >
                          {stepCounts.exception} {labels.statusException.toLowerCase()}
                        </span>
                      ) : null}
                      {stepCounts.running > 0 ? (
                        <span
                          data-status="running"
                          className={cx(!unstyled && 'kumi-wf-run-count-chip') || undefined}
                        >
                          {stepCounts.running} {labels.filterRunning.toLowerCase()}
                        </span>
                      ) : null}
                    </span>
                  </dd>
                </div>
              </dl>

              {run.error ? (
                <div
                  role="alert"
                  className={cx(!unstyled && 'kumi-wf-run-error-banner') || undefined}
                >
                  <AlertCircle size={13.5} aria-hidden="true" />
                  <span>{run.error}</span>
                </div>
              ) : null}

              {renderStructuredBlock('detail-summary', labels.detailSummary, 'output', run.outputs)}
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
          /* Tracing Tab: Custom renderTrace slot OR Proportional Gantt Waterfall + Nested Step Tree */
          <div
            data-slot="step-list"
            className={cx(!unstyled && 'kumi-wf-run-steps', classNames?.stepList) || undefined}
          >
            {!run ? (
              <div
                data-slot="empty"
                className={cx(!unstyled && 'kumi-wf-run-empty', classNames?.empty) || undefined}
              >
                <span>{labels.noStepsYet}</span>
              </div>
            ) : renderTrace ? (
              renderTrace(run)
            ) : run.steps.length === 0 ? (
              <div
                data-slot="empty"
                className={cx(!unstyled && 'kumi-wf-run-empty', classNames?.empty) || undefined}
              >
                <span>{labels.noStepsYet}</span>
              </div>
            ) : (
              <>
                <div
                  role="group"
                  aria-label={labels.tabTracing}
                  data-slot="trace-filters"
                  className={
                    cx(!unstyled && 'kumi-wf-run-trace-filters', classNames?.traceFilters) ||
                    undefined
                  }
                >
                  {(
                    [
                      {
                        id: 'all',
                        label: labels.filterAll,
                        count: stepCounts.total
                      },
                      {
                        id: 'failed',
                        label: labels.filterFailed,
                        count: stepCounts.error + stepCounts.exception
                      },
                      {
                        id: 'running',
                        label: labels.filterRunning,
                        count: stepCounts.running
                      },
                      {
                        id: 'success',
                        label: labels.filterSuccess,
                        count: stepCounts.success
                      }
                    ] as const
                  ).map((item) => {
                    const active = traceFilter === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        data-active={active ? '' : undefined}
                        data-filter={item.id}
                        onClick={() => setTraceFilter(item.id)}
                        className={cx(!unstyled && 'kumi-wf-run-trace-filter-btn') || undefined}
                      >
                        <span>{item.label}</span>
                        <span
                          className={cx(!unstyled && 'kumi-wf-run-trace-filter-count') || undefined}
                        >
                          {item.count}
                        </span>
                      </button>
                    )
                  })}
                </div>

                {filteredTraceRows.length === 0 ? (
                  <div
                    data-slot="empty"
                    className={cx(!unstyled && 'kumi-wf-run-empty', classNames?.empty) || undefined}
                  >
                    <span>{labels.noMatchingSteps}</span>
                  </div>
                ) : (
                  filteredTraceRows.map((row) => {
                    const { step, depth, startOffsetMs, durationMs } = row
                    const isExpanded = expandedMap[step.id] ?? step.id === defaultExpandedStepId
                    const leftPct = clamp((startOffsetMs / totalTraceTimelineMs) * 100, 0, 96)
                    const widthPct = clamp(
                      (durationMs / totalTraceTimelineMs) * 100,
                      durationMs > 0 ? 3 : 2,
                      100 - leftPct
                    )
                    let stepStyle: CSSProperties | undefined
                    if (depth > 0) {
                      // Why: Custom CSS variable passes container nesting depth cleanly for step tree indentation.
                      stepStyle = {
                        '--_kumi-step-depth': depth
                      } as CSSProperties
                    }
                    return (
                      <div
                        key={step.id}
                        data-slot="step-card"
                        data-status={step.status}
                        data-depth={depth}
                        data-open={isExpanded ? '' : undefined}
                        style={stepStyle}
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
                            <span
                              className={cx(!unstyled && 'kumi-wf-run-step-title') || undefined}
                            >
                              {step.title}
                            </span>
                            {step.iterationIndex !== undefined ? (
                              <span
                                data-slot="step-iteration"
                                className={
                                  cx(!unstyled && 'kumi-wf-run-step-iter-pill') || undefined
                                }
                              >
                                {labels.iterationBadge(step.iterationIndex)}
                              </span>
                            ) : null}
                            <span className={cx(!unstyled && 'kumi-wf-run-step-meta') || undefined}>
                              {step.tokens !== undefined ? labels.tokensUnit(step.tokens) : null}
                              {step.tokens !== undefined && step.durationMs !== undefined
                                ? ' · '
                                : null}
                              {step.durationMs !== undefined
                                ? formatDurationMs(step.durationMs)
                                : null}
                            </span>
                          </button>

                          {onRerunFromStep ? (
                            <button
                              type="button"
                              aria-label={`${labels.rerunFromStep}: ${step.title}`}
                              title={labels.rerunFromStep}
                              className={cx(!unstyled && 'kumi-wf-run-locate-btn') || undefined}
                              onClick={() => onRerunFromStep(step)}
                            >
                              <RotateCcw size={11.5} aria-hidden="true" />
                            </button>
                          ) : null}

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

                        {/* Proportional Gantt Latency Waterfall Bar */}
                        <div
                          data-slot="waterfall"
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-wf-run-waterfall-track') || undefined}
                        >
                          <div
                            data-status={step.status}
                            style={{
                              insetInlineStart: `${leftPct.toFixed(2)}%`,
                              width: `${widthPct.toFixed(2)}%`
                            }}
                            className={cx(!unstyled && 'kumi-wf-run-waterfall-bar') || undefined}
                          />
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
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function buildOrderedTraceRows(steps: readonly WorkflowRunStep[]): readonly TraceStepRow[] {
  if (steps.length === 0) return []
  const byId = new Map<string, WorkflowRunStep>()
  for (const step of steps) byId.set(step.id, step)

  const childrenByParent = new Map<string, WorkflowRunStep[]>()
  const roots: WorkflowRunStep[] = []
  for (const step of steps) {
    if (step.parentStepId && byId.has(step.parentStepId) && step.parentStepId !== step.id) {
      const bucket = childrenByParent.get(step.parentStepId) ?? []
      bucket.push(step)
      childrenByParent.set(step.parentStepId, bucket)
    } else {
      roots.push(step)
    }
  }

  const ordered: Array<{
    readonly step: WorkflowRunStep
    readonly depth: number
  }> = []
  const visited = new Set<string>()
  const visit = (step: WorkflowRunStep, depth: number): void => {
    if (visited.has(step.id)) return
    visited.add(step.id)
    ordered.push({ step, depth })
    for (const child of childrenByParent.get(step.id) ?? []) {
      visit(child, depth + 1)
    }
  }

  for (const root of roots) visit(root, 0)
  for (const step of steps) {
    if (!visited.has(step.id)) visit(step, 0)
  }

  // Compute fallback sequential offsets when startOffsetMs is omitted.
  const rows: TraceStepRow[] = []
  let cursorMs = 0
  for (const { step, depth } of ordered) {
    const dur = Math.max(0, step.durationMs ?? 0)
    const offset =
      step.startOffsetMs !== undefined && Number.isFinite(step.startOffsetMs)
        ? Math.max(0, step.startOffsetMs)
        : cursorMs
    rows.push({
      step,
      depth,
      startOffsetMs: offset,
      durationMs: dur
    })
    if (depth === 0) {
      cursorMs = Math.max(cursorMs, offset + dur)
    }
  }
  return rows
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
    } else if (field.type === 'number' || field.type === 'file') {
      next[field.name] = undefined
    } else if (field.type === 'file-list') {
      next[field.name] = []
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

function isWorkflowRunFileValue(value: unknown): value is WorkflowRunFileValue {
  if (typeof value !== 'object' || value === null) return false
  if (!('id' in value) || !('name' in value) || !('transferMethod' in value)) return false
  const record: Record<string, unknown> = Object.fromEntries(Object.entries(value))
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    (record.transferMethod === 'local_file' || record.transferMethod === 'remote_url')
  )
}

function normalizeFileValues(value: unknown, isList: boolean): readonly WorkflowRunFileValue[] {
  if (isList) {
    if (!Array.isArray(value)) return []
    return value.filter(isWorkflowRunFileValue)
  }
  return isWorkflowRunFileValue(value) ? [value] : []
}

const FILE_TYPE_ACCEPT_MAP: Readonly<Record<string, string>> = {
  document: '.pdf,.txt,.md,.markdown,.doc,.docx,.xls,.xlsx,.csv,.pptx,.html,.xml,.epub',
  image: 'image/*',
  audio: 'audio/*',
  video: 'video/*'
}

function buildFileAcceptAttr(
  allowedFileTypes?: readonly ('document' | 'image' | 'audio' | 'video' | 'custom')[],
  customExtensions?: readonly string[]
): string | undefined {
  if (!allowedFileTypes || allowedFileTypes.length === 0) return undefined
  const tokens: string[] = []
  for (const kind of allowedFileTypes) {
    if (kind === 'custom') {
      for (const ext of customExtensions ?? []) {
        const cleaned = ext.trim()
        if (!cleaned) continue
        tokens.push(cleaned.startsWith('.') ? cleaned : `.${cleaned}`)
      }
    } else {
      const mapped = FILE_TYPE_ACCEPT_MAP[kind]
      if (mapped) tokens.push(mapped)
    }
  }
  return tokens.length > 0 ? tokens.join(',') : undefined
}

function inferRunFileType(fileName: string, mimeType?: string): string {
  const mime = (mimeType ?? '').toLowerCase()
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime.startsWith('video/')) return 'video'
  const lower = fileName.toLowerCase()
  if (/\.(?:png|jpe?g|gif|webp|svg|bmp|avif)$/.test(lower)) return 'image'
  if (/\.(?:mp3|wav|ogg|m4a|flac|aac)$/.test(lower)) return 'audio'
  if (/\.(?:mp4|webm|mov|mkv|avi)$/.test(lower)) return 'video'
  if (/\.(?:pdf|txt|md|markdown|docx?|xlsx?|csv|pptx?|html?|xml|epub)$/.test(lower)) {
    return 'document'
  }
  return 'custom'
}

function formatRunFileSize(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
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
    case 'exception':
      return labels.statusException
    case 'aborted':
      return labels.statusAborted
    default:
      return labels.statusIdle
  }
}

function renderStepStatusIcon(status: WorkflowNodeStatus, unstyled: boolean): ReactNode {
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
    case 'exception':
      return <AlertTriangle size={12} aria-hidden="true" />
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
