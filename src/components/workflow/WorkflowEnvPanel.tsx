'use client'
// Reusable Environment & Conversation Variable CRUD panel for @jeryfan/kumi/workflow with secret masking and reference copy.
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
  X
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
import { copyTextToClipboard } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import {
  DEFAULT_WORKFLOW_ENV_PANEL_LABELS,
  type WorkflowEnvPanelProps,
  type WorkflowEnvValueType,
  type WorkflowEnvVariable
} from './workflowTypes.js'

const VARIABLE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/
const DEFAULT_ENV_TYPES: readonly WorkflowEnvValueType[] = ['string', 'number', 'secret']
const DEFAULT_CONV_TYPES: readonly WorkflowEnvValueType[] = ['string', 'number', 'object', 'array']

export function WorkflowEnvPanel({
  appearance = 'docked',
  scope = 'env',
  variables: controlledVariables,
  defaultVariables = [],
  onVariablesChange,
  allowedTypes,
  readOnly = false,
  onClose,
  headerExtra,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowEnvPanelProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const typeLabelId = useId()

  const labels = useMemo(() => {
    const merged = { ...DEFAULT_WORKFLOW_ENV_PANEL_LABELS, ...customLabels }
    if (scope === 'conversation') {
      return {
        ...merged,
        region: customLabels?.region ?? merged.conversationRegion,
        title: customLabels?.title ?? merged.conversationTitle,
        description: customLabels?.description ?? merged.conversationDescription
      }
    }
    return merged
  }, [scope, customLabels])

  const valueTypes = useMemo<readonly WorkflowEnvValueType[]>(
    () => allowedTypes ?? (scope === 'conversation' ? DEFAULT_CONV_TYPES : DEFAULT_ENV_TYPES),
    [allowedTypes, scope]
  )

  const [uncontrolledVars, setUncontrolledVars] =
    useState<readonly WorkflowEnvVariable[]>(defaultVariables)
  const variables = controlledVariables !== undefined ? controlledVariables : uncontrolledVars

  const [formMode, setFormMode] = useState<'closed' | 'create' | 'edit'>('closed')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftType, setDraftType] = useState<WorkflowEnvValueType>(valueTypes[0] ?? 'string')
  const [draftName, setDraftName] = useState('')
  const [draftValue, setDraftValue] = useState('')
  const [draftDesc, setDraftDesc] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [revealedIds, setRevealedIds] = useState<ReadonlySet<string>>(() => new Set())
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const isMountedRef = useRef(true)
  const copyTimerRef = useRef<number | null>(null)
  const nameInputRef = useRef<HTMLInputElement | null>(null)
  const radioRefs = useRef<Partial<Record<WorkflowEnvValueType, HTMLButtonElement | null>>>({})

  // Reset form drafts and reveal state whenever scope changes without remounting.
  useEffect(() => {
    setFormMode('closed')
    setEditingId(null)
    setFormError(null)
    setRevealedIds(new Set())
  }, [scope])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (formMode === 'closed') return
    const frame = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [formMode, editingId])

  const commitVariables = useCallback(
    (next: readonly WorkflowEnvVariable[]) => {
      if (controlledVariables === undefined) {
        setUncontrolledVars(next)
      }
      onVariablesChange?.(next)
    },
    [controlledVariables, onVariablesChange]
  )

  const openCreateForm = useCallback(() => {
    if (readOnly) return
    setEditingId(null)
    setDraftType(valueTypes[0] ?? 'string')
    setDraftName('')
    setDraftValue('')
    setDraftDesc('')
    setFormError(null)
    setFormMode('create')
  }, [readOnly, valueTypes])

  const openEditForm = useCallback(
    (item: WorkflowEnvVariable) => {
      if (readOnly) return
      setEditingId(item.id)
      setDraftType(item.valueType)
      setDraftName(item.name)
      setDraftValue(formatDraftValue(item.value, item.valueType))
      setDraftDesc(item.description ?? '')
      setFormError(null)
      setFormMode('edit')
    },
    [readOnly]
  )

  const closeForm = useCallback(() => {
    setFormMode('closed')
    setEditingId(null)
    setFormError(null)
  }, [])

  const selectDraftType = useCallback(
    (nextType: WorkflowEnvValueType) => {
      // Prevent leaking an unrevealed secret into plaintext when switching away from secret type.
      if (
        draftType === 'secret' &&
        nextType !== 'secret' &&
        formMode === 'edit' &&
        editingId !== null &&
        !revealedIds.has(editingId)
      ) {
        setDraftValue('')
      }
      setDraftType(nextType)
      setFormError(null)
    },
    [draftType, formMode, editingId, revealedIds]
  )

  const handleRadioKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      const isRtl = resolvedDir === 'rtl'
      let nextIndex: number | null = null
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        const delta = event.key === 'ArrowRight' && isRtl ? -1 : 1
        nextIndex = (currentIndex + delta + valueTypes.length) % valueTypes.length
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        const delta = event.key === 'ArrowLeft' && isRtl ? 1 : -1
        nextIndex = (currentIndex + delta + valueTypes.length) % valueTypes.length
      } else if (event.key === 'Home') {
        nextIndex = 0
      } else if (event.key === 'End') {
        nextIndex = valueTypes.length - 1
      }
      if (nextIndex === null) return
      event.preventDefault()
      const nextType = valueTypes[nextIndex]
      if (!nextType) return
      selectDraftType(nextType)
      radioRefs.current[nextType]?.focus()
    },
    [resolvedDir, valueTypes, selectDraftType]
  )

  const handleSave = useCallback(() => {
    if (readOnly) return
    const cleanName = draftName.trim()
    if (!VARIABLE_NAME_RE.test(cleanName)) {
      setFormError(labels.invalidName)
      return
    }
    const duplicate = variables.some((v) => v.name === cleanName && v.id !== editingId)
    if (duplicate) {
      setFormError(labels.duplicateName)
      return
    }

    const parsed = parseDraftValue(draftValue, draftType)
    if (!parsed.ok) {
      setFormError(parsed.reason === 'number' ? labels.invalidNumber : labels.invalidJson)
      return
    }

    const nextItem: WorkflowEnvVariable = {
      id:
        editingId ??
        `${scope}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      valueType: draftType,
      value: parsed.value,
      description: draftDesc.trim() || undefined
    }

    if (formMode === 'edit' && editingId) {
      commitVariables(variables.map((v) => (v.id === editingId ? nextItem : v)))
    } else {
      commitVariables([...variables, nextItem])
    }
    closeForm()
  }, [
    readOnly,
    draftName,
    draftValue,
    draftType,
    draftDesc,
    editingId,
    formMode,
    scope,
    variables,
    labels.invalidName,
    labels.duplicateName,
    labels.invalidNumber,
    labels.invalidJson,
    commitVariables,
    closeForm
  ])

  const handleDelete = useCallback(
    (id: string) => {
      if (readOnly) return
      commitVariables(variables.filter((v) => v.id !== id))
      if (editingId === id) {
        closeForm()
      }
    },
    [readOnly, variables, commitVariables, editingId, closeForm]
  )

  const toggleReveal = useCallback((id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const handleCopyRef = useCallback(
    (item: WorkflowEnvVariable) => {
      const refText = `{{${scope}.${item.name}}}`
      void copyTextToClipboard(refText).then((copied) => {
        if (!copied || !isMountedRef.current) return
        setCopiedId(item.id)
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current)
        }
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null
          setCopiedId(null)
        }, 1500)
      })
    },
    [scope]
  )

  return (
    <div
      {...rest}
      ref={ref}
      role="region"
      aria-label={rest['aria-label'] ?? labels.region}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      data-appearance={appearance}
      data-scope={scope}
      className={cx(!unstyled && 'kumi-wf-env', classNames?.root, className) || undefined}
    >
      <div
        data-slot="header"
        className={cx(!unstyled && 'kumi-wf-env-header', classNames?.header) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-wf-env-header-top') || undefined}>
          <div className={cx(!unstyled && 'kumi-wf-env-title-row') || undefined}>
            {scope === 'conversation' ? (
              <MessageSquare size={14} aria-hidden="true" />
            ) : (
              <KeyRound size={14} aria-hidden="true" />
            )}
            <span className={cx(!unstyled && 'kumi-wf-env-title') || undefined}>
              {labels.title}
            </span>
            <span className={cx(!unstyled && 'kumi-wf-env-count') || undefined}>
              {variables.length}
            </span>
          </div>
          <div className={cx(!unstyled && 'kumi-wf-env-header-actions') || undefined}>
            {headerExtra}
            {onClose ? (
              <button
                type="button"
                aria-label={labels.close}
                className={cx(!unstyled && 'kumi-wf-icon-btn') || undefined}
                onClick={onClose}
              >
                <X size={13.5} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
        <p className={cx(!unstyled && 'kumi-wf-env-desc') || undefined}>{labels.description}</p>
        {!readOnly && formMode === 'closed' ? (
          <button
            type="button"
            className={cx(!unstyled && 'kumi-wf-env-add-btn') || undefined}
            onClick={openCreateForm}
          >
            <Plus size={13} aria-hidden="true" />
            <span>{labels.addVariable}</span>
          </button>
        ) : null}
      </div>

      {/* Inline Create / Edit Form */}
      {formMode !== 'closed' ? (
        <div
          data-slot="form"
          className={cx(!unstyled && 'kumi-wf-env-form', classNames?.form) || undefined}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              closeForm()
            } else if (
              event.key === 'Enter' &&
              !(event.target instanceof HTMLTextAreaElement) &&
              !(event.target instanceof HTMLButtonElement)
            ) {
              event.preventDefault()
              handleSave()
            }
          }}
        >
          <div className={cx(!unstyled && 'kumi-wf-env-field') || undefined}>
            <span id={typeLabelId} className={cx(!unstyled && 'kumi-wf-env-label') || undefined}>
              {labels.fieldType}
            </span>
            <div
              className={cx(!unstyled && 'kumi-wf-env-type-pills') || undefined}
              role="radiogroup"
              aria-labelledby={typeLabelId}
            >
              {valueTypes.map((typeOption, idx) => {
                const isSelected = draftType === typeOption
                return (
                  <button
                    key={typeOption}
                    ref={(el) => {
                      radioRefs.current[typeOption] = el
                    }}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={isSelected ? 0 : -1}
                    data-active={isSelected ? '' : undefined}
                    className={cx(!unstyled && 'kumi-wf-env-type-pill') || undefined}
                    onClick={() => selectDraftType(typeOption)}
                    onKeyDown={(event) => handleRadioKeyDown(event, idx)}
                  >
                    {typeOption}
                  </button>
                )
              })}
            </div>
          </div>

          <label className={cx(!unstyled && 'kumi-wf-env-field') || undefined}>
            <span className={cx(!unstyled && 'kumi-wf-env-label') || undefined}>
              {labels.fieldName}
            </span>
            <input
              ref={nameInputRef}
              type="text"
              value={draftName}
              placeholder={labels.namePlaceholder}
              spellCheck={false}
              className={cx(!unstyled && 'kumi-wf-input') || undefined}
              onChange={(event) => {
                setDraftName(event.target.value)
                setFormError(null)
              }}
            />
          </label>

          <label className={cx(!unstyled && 'kumi-wf-env-field') || undefined}>
            <span className={cx(!unstyled && 'kumi-wf-env-label') || undefined}>
              {labels.fieldValue}
            </span>
            {draftType === 'object' || draftType === 'array' ? (
              <textarea
                rows={3}
                value={draftValue}
                placeholder={draftType === 'array' ? '["item"]' : '{"key":"value"}'}
                spellCheck={false}
                className={cx(!unstyled && 'kumi-wf-textarea') || undefined}
                onChange={(event) => {
                  setDraftValue(event.target.value)
                  setFormError(null)
                }}
              />
            ) : (
              <input
                type={draftType === 'secret' ? 'password' : 'text'}
                value={draftValue}
                placeholder={draftType === 'number' ? '0' : labels.valuePlaceholder}
                spellCheck={false}
                className={cx(!unstyled && 'kumi-wf-input') || undefined}
                onChange={(event) => {
                  setDraftValue(event.target.value)
                  setFormError(null)
                }}
              />
            )}
          </label>

          <label className={cx(!unstyled && 'kumi-wf-env-field') || undefined}>
            <span className={cx(!unstyled && 'kumi-wf-env-label') || undefined}>
              {labels.fieldDescription}
            </span>
            <input
              type="text"
              value={draftDesc}
              placeholder={labels.descriptionPlaceholder}
              className={cx(!unstyled && 'kumi-wf-input') || undefined}
              onChange={(event) => setDraftDesc(event.target.value)}
            />
          </label>

          {formError ? (
            <div role="alert" className={cx(!unstyled && 'kumi-wf-env-error') || undefined}>
              {formError}
            </div>
          ) : null}

          <div className={cx(!unstyled && 'kumi-wf-env-form-actions') || undefined}>
            <button
              type="button"
              className={cx(!unstyled && 'kumi-wf-btn') || undefined}
              onClick={closeForm}
            >
              {labels.cancel}
            </button>
            <button
              type="button"
              data-primary=""
              className={cx(!unstyled && 'kumi-wf-btn') || undefined}
              onClick={handleSave}
            >
              <Check size={12.5} aria-hidden="true" />
              <span>{labels.save}</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Variable List */}
      <div
        data-slot="list"
        className={cx(!unstyled && 'kumi-wf-env-list', classNames?.list) || undefined}
      >
        {variables.length === 0 ? (
          <div
            data-slot="empty"
            className={cx(!unstyled && 'kumi-wf-env-empty', classNames?.empty) || undefined}
          >
            <p className={cx(!unstyled && 'kumi-wf-env-empty-title') || undefined}>
              {labels.emptyTitle}
            </p>
            <p className={cx(!unstyled && 'kumi-wf-env-empty-desc') || undefined}>
              {labels.emptyDescription}
            </p>
          </div>
        ) : (
          variables.map((item) => {
            const isSecret = item.valueType === 'secret'
            const isRevealed = revealedIds.has(item.id)
            const displayValue =
              isSecret && !isRevealed
                ? '••••••••••••'
                : formatDisplayValue(item.value, labels.emptyValue)
            return (
              <div
                key={item.id}
                data-slot="item"
                className={cx(!unstyled && 'kumi-wf-env-item', classNames?.item) || undefined}
              >
                <div className={cx(!unstyled && 'kumi-wf-env-item-top') || undefined}>
                  <div className={cx(!unstyled && 'kumi-wf-env-item-name-wrap') || undefined}>
                    {isSecret ? (
                      <Lock
                        size={11.5}
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-wf-env-secret-icon') || undefined}
                      />
                    ) : null}
                    <span className={cx(!unstyled && 'kumi-wf-env-item-name') || undefined}>
                      {item.name}
                    </span>
                    <span className={cx(!unstyled && 'kumi-wf-env-item-type') || undefined}>
                      {item.valueType}
                    </span>
                  </div>
                  <div className={cx(!unstyled && 'kumi-wf-env-item-actions') || undefined}>
                    <button
                      type="button"
                      aria-label={copiedId === item.id ? labels.copied : labels.copyRef}
                      title={copiedId === item.id ? labels.copied : `{{${scope}.${item.name}}}`}
                      className={cx(!unstyled && 'kumi-wf-icon-btn') || undefined}
                      onClick={() => handleCopyRef(item)}
                    >
                      {copiedId === item.id ? (
                        <Check size={12} aria-hidden="true" />
                      ) : (
                        <Copy size={12} aria-hidden="true" />
                      )}
                    </button>
                    {isSecret ? (
                      <button
                        type="button"
                        aria-label={isRevealed ? labels.hideSecret : labels.revealSecret}
                        title={isRevealed ? labels.hideSecret : labels.revealSecret}
                        className={cx(!unstyled && 'kumi-wf-icon-btn') || undefined}
                        onClick={() => toggleReveal(item.id)}
                      >
                        {isRevealed ? (
                          <EyeOff size={12} aria-hidden="true" />
                        ) : (
                          <Eye size={12} aria-hidden="true" />
                        )}
                      </button>
                    ) : null}
                    {!readOnly ? (
                      <>
                        <button
                          type="button"
                          aria-label={`${labels.editVariable}: ${item.name}`}
                          title={labels.editVariable}
                          className={cx(!unstyled && 'kumi-wf-icon-btn') || undefined}
                          onClick={() => openEditForm(item)}
                        >
                          <Pencil size={12} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${labels.deleteVariable}: ${item.name}`}
                          title={labels.deleteVariable}
                          className={cx(!unstyled && 'kumi-wf-icon-btn') || undefined}
                          onClick={() => handleDelete(item.id)}
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
                <div className={cx(!unstyled && 'kumi-wf-env-item-value') || undefined}>
                  {displayValue}
                </div>
                {item.description ? (
                  <div className={cx(!unstyled && 'kumi-wf-env-item-desc') || undefined}>
                    {item.description}
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

function formatDraftValue(value: unknown, valueType: WorkflowEnvValueType): string {
  if (value === undefined || value === null) return ''
  if (valueType === 'object' || valueType === 'array') {
    try {
      return JSON.stringify(value, null, 2)
    } catch {
      // Why: Fallback stringification when value cannot be JSON serialized.
      return String(value)
    }
  }
  return String(value)
}

function formatDisplayValue(value: unknown, emptyLabel: string): string {
  if (value === undefined || value === null || value === '') return emptyLabel
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    // Why: Fallback stringification when value cannot be JSON serialized.
    return String(value)
  }
}

function parseDraftValue(
  raw: string,
  valueType: WorkflowEnvValueType
):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly reason: 'number' | 'json' } {
  if (valueType === 'string' || valueType === 'secret') {
    return { ok: true, value: raw }
  }
  if (valueType === 'number') {
    const num = Number(raw.trim())
    if (raw.trim() === '' || !Number.isFinite(num)) {
      return { ok: false, reason: 'number' }
    }
    return { ok: true, value: num }
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: true, value: valueType === 'array' ? [] : {} }
  }
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (valueType === 'array' && !Array.isArray(parsed)) {
      return { ok: false, reason: 'json' }
    }
    if (
      valueType === 'object' &&
      (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    ) {
      return { ok: false, reason: 'json' }
    }
    return { ok: true, value: parsed }
  } catch {
    // Why: Invalid JSON in variable form returns structured validation failure instead of throwing.
    return { ok: false, reason: 'json' }
  }
}
