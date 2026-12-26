'use client'
// Dockable workflow Variable Inspector with scope grouping, secret masking, live value preview, and inline mock override editing.
import {
  Braces,
  Check,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Lock,
  Pencil,
  Play,
  RotateCcw,
  Search,
  Variable,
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
import { cx, sanitizeDomId } from '../../utils/index.js'
import {
  DEFAULT_VARIABLE_INSPECTOR_LABELS,
  type VariableInspectorProps,
  type WorkflowVariableDefinition,
  type WorkflowVariableScope,
  type WorkflowVariableValueType
} from './workflowTypes.js'

export function VariableInspector({
  appearance = 'docked',
  groups,
  selectedVariableKey: controlledSelectedKey,
  defaultSelectedVariableKey = null,
  onSelectVariable,
  onChangeValue,
  onResetVariable,
  onResetAll,
  onFocusNode,
  onRunNode,
  renderValue,
  onClose,
  readOnly = false,
  headerExtra,
  emptyState,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: VariableInspectorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const groupIdPrefix = useId()
  const labels = useMemo(
    () => ({ ...DEFAULT_VARIABLE_INSPECTOR_LABELS, ...customLabels }),
    [customLabels]
  )

  const [query, setQuery] = useState('')
  const [uncontrolledSelectedKey, setUncontrolledSelectedKey] = useState<string | null>(
    defaultSelectedVariableKey
  )
  // Derive edit mode purely from editingKey === selectedVariable.key (zero render-time ref mutations).
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [draftText, setDraftText] = useState('')
  const [editError, setEditError] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [revealedSecretKey, setRevealedSecretKey] = useState<string | null>(null)
  const isMountedRef = useRef(true)
  const copyTimerRef = useRef<number | null>(null)
  const editorRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
  const sidebarRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const allVariables = useMemo(() => {
    const list: WorkflowVariableDefinition[] = []
    for (const group of groups) {
      for (const variable of group.variables) {
        list.push(variable)
      }
    }
    return list
  }, [groups])

  const overriddenCount = useMemo(
    () => allVariables.filter((v) => v.overridden).length,
    [allVariables]
  )

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return groups.filter((g) => g.variables.length > 0)
    return groups
      .map((group) => ({
        ...group,
        variables: group.variables.filter((v) => {
          const hay =
            `${group.title} ${v.name} ${v.label ?? ''} ${v.key} ${v.type} ${v.description ?? ''}`.toLowerCase()
          return hay.includes(q)
        })
      }))
      .filter((group) => group.variables.length > 0)
  }, [groups, query])

  const isControlled = controlledSelectedKey !== undefined
  const activeKey = isControlled ? controlledSelectedKey : uncontrolledSelectedKey

  const selectedVariable = useMemo(() => {
    if (activeKey === null && isControlled) {
      return null
    }
    if (activeKey) {
      const exact = allVariables.find((v) => v.key === activeKey)
      if (exact) return exact
    }
    if (isControlled) return null
    return filteredGroups[0]?.variables[0] ?? allVariables[0] ?? null
  }, [activeKey, isControlled, allVariables, filteredGroups])

  const isEditing =
    !readOnly &&
    Boolean(onChangeValue) &&
    selectedVariable !== null &&
    editingKey === selectedVariable.key

  useEffect(() => {
    if (!isEditing) return
    const frame = window.requestAnimationFrame(() => {
      editorRef.current?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [isEditing, editingKey])

  const selectVariable = useCallback(
    (variable: WorkflowVariableDefinition) => {
      if (!isControlled) {
        setUncontrolledSelectedKey(variable.key)
      }
      setEditingKey(null)
      setEditError(null)
      onSelectVariable?.(variable)
    },
    [isControlled, onSelectVariable]
  )

  const copyReference = useCallback((variable: WorkflowVariableDefinition) => {
    const refText = `{{${variable.key}}}`
    void copyTextToClipboard(refText).then((copied) => {
      if (!copied || !isMountedRef.current) return
      setCopiedKey(variable.key)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        setCopiedKey(null)
      }, 1500)
    })
  }, [])

  const beginEdit = useCallback(() => {
    if (!selectedVariable || readOnly || !onChangeValue) return
    setDraftText(formatEditableValue(selectedVariable.value, selectedVariable.type))
    setEditError(null)
    setEditingKey(selectedVariable.key)
  }, [selectedVariable, readOnly, onChangeValue])

  const cancelEdit = useCallback(() => {
    setEditingKey(null)
    setEditError(null)
  }, [])

  const commitEdit = useCallback(() => {
    if (!selectedVariable || !onChangeValue) return
    const parsed = parseEditedValue(draftText, selectedVariable.type)
    if (!parsed.ok) {
      setEditError(
        parsed.reason === 'number'
          ? labels.invalidNumber
          : parsed.reason === 'boolean'
            ? labels.invalidBoolean
            : labels.invalidJson
      )
      return
    }
    onChangeValue(selectedVariable, parsed.value)
    setEditingKey(null)
    setEditError(null)
  }, [
    selectedVariable,
    onChangeValue,
    draftText,
    labels.invalidJson,
    labels.invalidNumber,
    labels.invalidBoolean
  ])

  const handleSidebarKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return
    }
    const container = sidebarRef.current
    if (!container) return
    const items = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-slot="item"]'))
    if (items.length === 0) return
    const currentIndex = items.findIndex((el) => el === document.activeElement)
    if (currentIndex < 0) return
    event.preventDefault()
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowDown'
            ? (currentIndex + 1) % items.length
            : (currentIndex - 1 + items.length) % items.length
    items[nextIndex]?.focus()
  }, [])

  const canEditSelected = Boolean(!readOnly && onChangeValue && selectedVariable)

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
      className={cx(!unstyled && 'kumi-wf-vars', classNames?.root, className) || undefined}
    >
      {/* Header Bar */}
      <div
        data-slot="header"
        className={cx(!unstyled && 'kumi-wf-vars-header', classNames?.header) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-wf-vars-title-group') || undefined}>
          <Variable
            size={14}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-wf-vars-title-icon') || undefined}
          />
          <span className={cx(!unstyled && 'kumi-wf-vars-title') || undefined}>{labels.title}</span>
          <span className={cx(!unstyled && 'kumi-wf-vars-count') || undefined}>
            {labels.variableCount(allVariables.length)}
          </span>
          {overriddenCount > 0 ? (
            <span className={cx(!unstyled && 'kumi-wf-vars-override-pill') || undefined}>
              {labels.overriddenCount(overriddenCount)}
            </span>
          ) : null}
        </div>

        <div className={cx(!unstyled && 'kumi-wf-vars-header-actions') || undefined}>
          <div
            data-slot="search"
            className={cx(!unstyled && 'kumi-wf-vars-search', classNames?.search) || undefined}
          >
            <Search
              size={12}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-wf-vars-search-icon') || undefined}
            />
            <input
              type="text"
              value={query}
              placeholder={labels.searchPlaceholder}
              aria-label={labels.searchPlaceholder}
              className={cx(!unstyled && 'kumi-wf-vars-search-input') || undefined}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query) {
                  event.stopPropagation()
                  setQuery('')
                }
              }}
            />
            {query ? (
              <button
                type="button"
                aria-label={labels.clearSearch}
                className={cx(!unstyled && 'kumi-wf-vars-search-clear') || undefined}
                onClick={() => setQuery('')}
              >
                <X size={11} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {!readOnly && overriddenCount > 0 && onResetAll ? (
            <button
              type="button"
              className={cx(!unstyled && 'kumi-wf-vars-action-btn') || undefined}
              onClick={() => {
                cancelEdit()
                onResetAll()
              }}
            >
              <RotateCcw size={11.5} aria-hidden="true" />
              <span>{labels.resetAll}</span>
            </button>
          ) : null}

          {headerExtra}

          {onClose ? (
            <button
              type="button"
              aria-label={labels.close}
              title={labels.close}
              className={cx(!unstyled && 'kumi-wf-vars-icon-btn') || undefined}
              onClick={onClose}
            >
              <X size={13} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Body Split */}
      {allVariables.length === 0 ? (
        <div
          data-slot="empty"
          className={cx(!unstyled && 'kumi-wf-vars-empty', classNames?.empty) || undefined}
        >
          {emptyState ?? (
            <>
              <Variable
                size={18}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-wf-vars-empty-icon') || undefined}
              />
              <span>{labels.emptyTitle}</span>
            </>
          )}
        </div>
      ) : (
        <div
          data-slot="body"
          className={cx(!unstyled && 'kumi-wf-vars-body', classNames?.body) || undefined}
        >
          {/* Left Grouped Variable Navigator */}
          <div
            ref={sidebarRef}
            data-slot="sidebar"
            role="listbox"
            aria-label={labels.title}
            className={cx(!unstyled && 'kumi-wf-vars-sidebar', classNames?.sidebar) || undefined}
            onKeyDown={handleSidebarKeyDown}
          >
            {filteredGroups.length === 0 ? (
              <div className={cx(!unstyled && 'kumi-wf-vars-no-matches') || undefined}>
                {labels.noMatches}
              </div>
            ) : (
              filteredGroups.map((group, groupIdx) => {
                const groupLabelId = sanitizeDomId(`${groupIdPrefix}-group-${groupIdx}`, group.id)
                return (
                  <div
                    key={group.id}
                    data-slot="group"
                    data-scope={group.scope}
                    role="group"
                    aria-labelledby={groupLabelId}
                    className={
                      cx(!unstyled && 'kumi-wf-vars-group', classNames?.group) || undefined
                    }
                  >
                    <div className={cx(!unstyled && 'kumi-wf-vars-group-head') || undefined}>
                      <span className={cx(!unstyled && 'kumi-wf-vars-group-title') || undefined}>
                        {group.icon ? (
                          <span
                            className={cx(!unstyled && 'kumi-wf-vars-group-icon') || undefined}
                            aria-hidden="true"
                          >
                            {group.icon}
                          </span>
                        ) : (
                          <span
                            className={cx(!unstyled && 'kumi-wf-vars-scope-tag') || undefined}
                            data-scope={group.scope}
                          >
                            {formatScopeTag(group.scope, labels)}
                          </span>
                        )}
                        <span
                          id={groupLabelId}
                          className={cx(!unstyled && 'kumi-wf-vars-group-name') || undefined}
                        >
                          {group.title}
                        </span>
                        {group.nodeStatus && group.nodeStatus !== 'idle' ? (
                          <span
                            data-status={group.nodeStatus}
                            className={cx(!unstyled && 'kumi-wf-vars-status-dot') || undefined}
                            aria-hidden="true"
                          />
                        ) : null}
                      </span>

                      {group.nodeId && (onFocusNode || onRunNode) ? (
                        <span
                          className={cx(!unstyled && 'kumi-wf-vars-group-actions') || undefined}
                        >
                          {onFocusNode ? (
                            <button
                              type="button"
                              aria-label={`${labels.focusNode}: ${group.title}`}
                              title={labels.focusNode}
                              className={cx(!unstyled && 'kumi-wf-vars-micro-btn') || undefined}
                              onClick={() => {
                                if (group.nodeId) onFocusNode(group.nodeId)
                              }}
                            >
                              <Crosshair size={11} aria-hidden="true" />
                            </button>
                          ) : null}
                          {onRunNode ? (
                            <button
                              type="button"
                              aria-label={`${labels.runNode}: ${group.title}`}
                              title={labels.runNode}
                              className={cx(!unstyled && 'kumi-wf-vars-micro-btn') || undefined}
                              onClick={() => {
                                if (group.nodeId) onRunNode(group.nodeId)
                              }}
                            >
                              <Play size={10.5} fill="currentColor" aria-hidden="true" />
                            </button>
                          ) : null}
                        </span>
                      ) : null}
                    </div>

                    <div className={cx(!unstyled && 'kumi-wf-vars-group-items') || undefined}>
                      {group.variables.map((variable) => {
                        const isSelected = selectedVariable?.key === variable.key
                        return (
                          <button
                            key={variable.key}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            data-slot="item"
                            data-selected={isSelected ? '' : undefined}
                            data-overridden={variable.overridden ? '' : undefined}
                            className={
                              cx(!unstyled && 'kumi-wf-vars-item', classNames?.item) || undefined
                            }
                            onClick={() => selectVariable(variable)}
                          >
                            {variable.secret ? (
                              <Lock
                                size={11}
                                aria-hidden="true"
                                className={cx(!unstyled && 'kumi-wf-vars-item-brace') || undefined}
                              />
                            ) : (
                              <Braces
                                size={11.5}
                                aria-hidden="true"
                                className={cx(!unstyled && 'kumi-wf-vars-item-brace') || undefined}
                              />
                            )}
                            <span
                              className={cx(!unstyled && 'kumi-wf-vars-item-name') || undefined}
                            >
                              {variable.name}
                            </span>
                            {variable.overridden ? (
                              <span
                                role="img"
                                title={labels.overriddenBadge}
                                aria-label={labels.overriddenBadge}
                                className={cx(!unstyled && 'kumi-wf-vars-mock-dot') || undefined}
                              />
                            ) : null}
                            <span className={cx(!unstyled && 'kumi-wf-vars-type-tag') || undefined}>
                              {variable.secret ? labels.secretTag : formatTypeTag(variable.type)}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Right Value Viewer & Mock Editor */}
          <div
            data-slot="detail"
            className={cx(!unstyled && 'kumi-wf-vars-detail', classNames?.detail) || undefined}
          >
            {selectedVariable ? (
              <>
                <div className={cx(!unstyled && 'kumi-wf-vars-detail-head') || undefined}>
                  <div className={cx(!unstyled && 'kumi-wf-vars-detail-id') || undefined}>
                    <code className={cx(!unstyled && 'kumi-wf-vars-ref-chip') || undefined}>
                      {`{{${selectedVariable.key}}}`}
                    </code>
                    <span className={cx(!unstyled && 'kumi-wf-vars-type-tag') || undefined}>
                      {selectedVariable.secret
                        ? labels.secretTag
                        : formatTypeTag(selectedVariable.type)}
                    </span>
                    {selectedVariable.overridden ? (
                      <span className={cx(!unstyled && 'kumi-wf-vars-override-pill') || undefined}>
                        {labels.overriddenBadge}
                      </span>
                    ) : null}
                  </div>

                  <div className={cx(!unstyled && 'kumi-wf-vars-detail-actions') || undefined}>
                    {selectedVariable.secret ? (
                      <button
                        type="button"
                        aria-label={
                          revealedSecretKey === selectedVariable.key
                            ? labels.hideSecretAria
                            : labels.revealSecretAria
                        }
                        className={cx(!unstyled && 'kumi-wf-vars-action-btn') || undefined}
                        onClick={() =>
                          setRevealedSecretKey((prev) =>
                            prev === selectedVariable.key ? null : selectedVariable.key
                          )
                        }
                      >
                        {revealedSecretKey === selectedVariable.key ? (
                          <EyeOff size={11.5} aria-hidden="true" />
                        ) : (
                          <Eye size={11.5} aria-hidden="true" />
                        )}
                        <span>
                          {revealedSecretKey === selectedVariable.key
                            ? labels.hideSecret
                            : labels.revealSecret}
                        </span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label={
                        copiedKey === selectedVariable.key ? labels.copied : labels.copyRef
                      }
                      className={cx(!unstyled && 'kumi-wf-vars-action-btn') || undefined}
                      onClick={() => copyReference(selectedVariable)}
                    >
                      {copiedKey === selectedVariable.key ? (
                        <Check size={11.5} aria-hidden="true" />
                      ) : (
                        <Copy size={11.5} aria-hidden="true" />
                      )}
                      <span>
                        {copiedKey === selectedVariable.key ? labels.copied : labels.copyRef}
                      </span>
                    </button>

                    {selectedVariable.overridden && onResetVariable && !readOnly ? (
                      <button
                        type="button"
                        className={cx(!unstyled && 'kumi-wf-vars-action-btn') || undefined}
                        onClick={() => {
                          cancelEdit()
                          onResetVariable(selectedVariable)
                        }}
                      >
                        <RotateCcw size={11.5} aria-hidden="true" />
                        <span>{labels.resetVariable}</span>
                      </button>
                    ) : null}

                    {canEditSelected && !isEditing ? (
                      <button
                        type="button"
                        className={cx(!unstyled && 'kumi-wf-vars-action-btn') || undefined}
                        data-primary=""
                        onClick={beginEdit}
                      >
                        <Pencil size={11.5} aria-hidden="true" />
                        <span>{labels.editValue}</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {selectedVariable.description ? (
                  <p className={cx(!unstyled && 'kumi-wf-vars-detail-desc') || undefined}>
                    {selectedVariable.description}
                  </p>
                ) : null}

                <div
                  data-slot="editor"
                  data-editing={isEditing ? '' : undefined}
                  className={
                    cx(!unstyled && 'kumi-wf-vars-value-stage', classNames?.editor) || undefined
                  }
                >
                  {isEditing ? (
                    <div className={cx(!unstyled && 'kumi-wf-vars-editor-wrap') || undefined}>
                      {selectedVariable.type === 'boolean' ? (
                        <div className={cx(!unstyled && 'kumi-wf-vars-bool-row') || undefined}>
                          {(['true', 'false'] as const).map((boolVal) => (
                            <button
                              key={boolVal}
                              type="button"
                              aria-pressed={draftText === boolVal}
                              data-active={draftText === boolVal ? '' : undefined}
                              className={cx(!unstyled && 'kumi-wf-vars-bool-btn') || undefined}
                              onClick={() => {
                                setDraftText(boolVal)
                                setEditError(null)
                              }}
                            >
                              {boolVal}
                            </button>
                          ))}
                        </div>
                      ) : selectedVariable.secret ? (
                        <input
                          ref={(el) => {
                            editorRef.current = el
                          }}
                          type={revealedSecretKey === selectedVariable.key ? 'text' : 'password'}
                          value={draftText}
                          spellCheck={false}
                          autoComplete="off"
                          aria-label={labels.editValue}
                          aria-invalid={editError !== null || undefined}
                          className={cx(!unstyled && 'kumi-wf-vars-editor-input') || undefined}
                          onChange={(event) => {
                            setDraftText(event.target.value)
                            if (editError) setEditError(null)
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              commitEdit()
                            } else if (event.key === 'Escape') {
                              event.stopPropagation()
                              cancelEdit()
                            }
                          }}
                        />
                      ) : (
                        <textarea
                          ref={(el) => {
                            editorRef.current = el
                          }}
                          value={draftText}
                          rows={
                            selectedVariable.type === 'object' || selectedVariable.type === 'array'
                              ? 4
                              : 2
                          }
                          spellCheck={false}
                          aria-label={labels.editValue}
                          aria-invalid={editError !== null || undefined}
                          className={cx(!unstyled && 'kumi-wf-vars-editor-input') || undefined}
                          onChange={(event) => {
                            setDraftText(event.target.value)
                            if (editError) setEditError(null)
                          }}
                          onKeyDown={(event) => {
                            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                              event.preventDefault()
                              commitEdit()
                            } else if (event.key === 'Escape') {
                              event.stopPropagation()
                              cancelEdit()
                            }
                          }}
                        />
                      )}
                      {editError ? (
                        <div
                          role="alert"
                          className={cx(!unstyled && 'kumi-wf-vars-edit-error') || undefined}
                        >
                          {editError}
                        </div>
                      ) : null}
                      <div className={cx(!unstyled && 'kumi-wf-vars-editor-footer') || undefined}>
                        <button
                          type="button"
                          className={cx(!unstyled && 'kumi-wf-vars-action-btn') || undefined}
                          onClick={cancelEdit}
                        >
                          {labels.cancelEdit}
                        </button>
                        <button
                          type="button"
                          data-primary=""
                          className={cx(!unstyled && 'kumi-wf-vars-action-btn') || undefined}
                          onClick={commitEdit}
                        >
                          <Check size={11.5} aria-hidden="true" />
                          <span>{labels.saveValue}</span>
                        </button>
                      </div>
                    </div>
                  ) : selectedVariable.secret && revealedSecretKey !== selectedVariable.key ? (
                    <pre className={cx(!unstyled && 'kumi-wf-vars-pre') || undefined}>
                      <code>••••••••••••</code>
                    </pre>
                  ) : renderValue ? (
                    renderValue(selectedVariable)
                  ) : (
                    <pre className={cx(!unstyled && 'kumi-wf-vars-pre') || undefined}>
                      <code>{formatDisplayValue(selectedVariable.value)}</code>
                    </pre>
                  )}
                </div>
              </>
            ) : (
              <div className={cx(!unstyled && 'kumi-wf-vars-empty') || undefined}>
                <Variable
                  size={18}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-wf-vars-empty-icon') || undefined}
                />
                <span>{labels.emptySelection}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function formatTypeTag(type: WorkflowVariableValueType): string {
  switch (type) {
    case 'string':
      return 'STR'
    case 'number':
      return 'NUM'
    case 'boolean':
      return 'BOOL'
    case 'object':
      return 'OBJ'
    case 'array':
      return 'ARR'
    case 'file':
      return 'FILE'
    default:
      return 'ANY'
  }
}

function formatScopeTag(
  scope: WorkflowVariableScope,
  labels: typeof DEFAULT_VARIABLE_INSPECTOR_LABELS
): string {
  switch (scope) {
    case 'sys':
      return labels.scopeSys
    case 'env':
      return labels.scopeEnv
    case 'conversation':
      return labels.scopeConversation
    default:
      return labels.scopeNode
  }
}

function formatEditableValue(value: unknown, type: WorkflowVariableValueType): string {
  if (value === undefined) return ''
  if (type === 'string' && typeof value === 'string') return value
  if (type === 'number' && typeof value === 'number') return String(value)
  if (type === 'boolean' && typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    // Why: Circular host runtime payloads fall back to string coercion for inspection.
    return String(value)
  }
}

function formatDisplayValue(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (value === null) return 'null'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    // Why: Non-serializable host objects degrade safely to String(value).
    return String(value)
  }
}

function parseEditedValue(
  raw: string,
  type: WorkflowVariableValueType
):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly reason: 'number' | 'boolean' | 'json' } {
  const trimmed = raw.trim()
  if (type === 'string') {
    return { ok: true, value: raw }
  }
  if (type === 'number') {
    if (trimmed === '') return { ok: false, reason: 'number' }
    const num = Number(trimmed)
    return Number.isFinite(num) ? { ok: true, value: num } : { ok: false, reason: 'number' }
  }
  if (type === 'boolean') {
    if (trimmed === 'true') return { ok: true, value: true }
    if (trimmed === 'false') return { ok: true, value: false }
    return { ok: false, reason: 'boolean' }
  }
  if (type === 'object' || type === 'array') {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (type === 'array' && !Array.isArray(parsed)) return { ok: false, reason: 'json' }
      if (
        type === 'object' &&
        (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      ) {
        return { ok: false, reason: 'json' }
      }
      return { ok: true, value: parsed }
    } catch {
      // Why: Invalid user JSON syntax is reported via controlled validation state instead of throwing.
      return { ok: false, reason: 'json' }
    }
  }
  // 'any' / 'file': attempt structured JSON parse for JSON objects/arrays/primitives.
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      return { ok: true, value: JSON.parse(trimmed) }
    } catch {
      // Why: Malformed JSON-like payload on a structured/any variable surfaces validation feedback.
      return { ok: false, reason: 'json' }
    }
  }
  if (trimmed === 'true') return { ok: true, value: true }
  if (trimmed === 'false') return { ok: true, value: false }
  if (trimmed === 'null') return { ok: true, value: null }
  return { ok: true, value: raw }
}
