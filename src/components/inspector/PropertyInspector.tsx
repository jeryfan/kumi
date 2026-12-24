'use client'
// Schema-driven PropertyInspector component (@jeryfan/kumi/inspector).
import { AlertCircle, AlertTriangle, ChevronRight, RotateCcw, Search, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode
} from 'react'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { InspectorFieldControl } from './FieldControls.js'
import type { InspectorField, PropertyInspectorProps } from './types.js'
import {
  buildDefaultValuesFromSections,
  clampInspectorNumber,
  cloneInspectorValue,
  filterInspectorSections,
  isFieldHidden,
  isFieldModified,
  resolveFieldLayout,
  resolveFieldValue,
  resolveInspectorLabels,
  validateInspectorField
} from './utils.js'

function usesNativeLabelElement(field: InspectorField, isLocked: boolean): boolean {
  if (
    field.kind === 'kv' ||
    field.kind === 'variable' ||
    field.kind === 'readonly' ||
    field.kind === 'custom'
  ) {
    return false
  }
  if (field.kind === 'tags' && isLocked) return false
  return true
}

function suppressScrubTrailingClick(clickEvent: MouseEvent): void {
  clickEvent.preventDefault()
  clickEvent.stopPropagation()
}

export function PropertyInspector({
  sections,
  values: controlledValues,
  defaultValues,
  onChange,
  onFieldFocus,
  onFieldBlur,
  collapsedSections: controlledCollapsed,
  defaultCollapsedSections,
  onCollapsedSectionsChange,
  searchable = true,
  searchQuery: controlledSearch,
  defaultSearchQuery = '',
  onSearchQueryChange,
  showResetAll = true,
  onResetField,
  onResetAll,
  layout = 'auto',
  readOnly = false,
  header,
  footer,
  emptyState,
  labels: labelOverrides,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  ref,
  ...rest
}: PropertyInspectorProps): ReactNode {
  const kumi = useKumi()
  const resolvedDir = dirProp ?? (kumi.dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(() => resolveInspectorLabels(labelOverrides), [labelOverrides])
  const idPrefix = useId()
  const rootElRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const [internalValues, setInternalValues] = useState<Record<string, unknown>>(() =>
    buildDefaultValuesFromSections(sections, defaultValues)
  )
  const activeValues = controlledValues ?? internalValues

  const activeValuesRef = useRef(activeValues)
  activeValuesRef.current = activeValues
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onFieldFocusRef = useRef(onFieldFocus)
  onFieldFocusRef.current = onFieldFocus
  const onFieldBlurRef = useRef(onFieldBlur)
  onFieldBlurRef.current = onFieldBlur
  const focusedFieldKeyRef = useRef<string | null>(null)
  const activeScrubCleanupRef = useRef<(() => void) | null>(null)

  const [internalCollapsed, setInternalCollapsed] = useState<readonly string[]>(() => {
    if (defaultCollapsedSections !== undefined) return defaultCollapsedSections
    return sections.filter((section) => section.defaultCollapsed).map((section) => section.id)
  })
  const collapsedIds = controlledCollapsed ?? internalCollapsed
  const collapsedSet = useMemo(() => new Set(collapsedIds), [collapsedIds])

  const [internalSearch, setInternalSearch] = useState(defaultSearchQuery)
  const activeSearch = controlledSearch ?? internalSearch
  const isSearching = activeSearch.trim().length > 0

  const setRootRef = useCallback(
    (node: HTMLDivElement | null) => {
      rootElRef.current = node
      if (typeof ref === 'function') {
        ref(node)
      } else if (ref && 'current' in ref) {
        ref.current = node
      }
    },
    [ref]
  )

  const handleFieldFocus = useCallback((fieldKey: string) => {
    focusedFieldKeyRef.current = fieldKey
    onFieldFocusRef.current?.(fieldKey)
  }, [])

  const handleFieldBlur = useCallback((fieldKey: string) => {
    if (focusedFieldKeyRef.current === fieldKey) {
      focusedFieldKeyRef.current = null
    }
    onFieldBlurRef.current?.(fieldKey)
  }, [])

  // Guarantee active scrub listeners tear down and open focus transactions close on unmount.
  useEffect(() => {
    return () => {
      activeScrubCleanupRef.current?.()
      activeScrubCleanupRef.current = null
      const pendingKey = focusedFieldKeyRef.current
      if (pendingKey !== null) {
        focusedFieldKeyRef.current = null
        onFieldBlurRef.current?.(pendingKey)
      }
    }
  }, [])

  const setSearch = useCallback(
    (next: string) => {
      if (controlledSearch === undefined) setInternalSearch(next)
      onSearchQueryChange?.(next)
    },
    [controlledSearch, onSearchQueryChange]
  )

  const toggleSection = useCallback(
    (sectionId: string) => {
      if (isSearching) return
      const next = collapsedSet.has(sectionId)
        ? collapsedIds.filter((id) => id !== sectionId)
        : [...collapsedIds, sectionId]
      if (controlledCollapsed === undefined) setInternalCollapsed(next)
      onCollapsedSectionsChange?.(next)
    },
    [collapsedIds, collapsedSet, controlledCollapsed, isSearching, onCollapsedSectionsChange]
  )

  const updateFieldValue = useCallback(
    (fieldKey: string, nextValue: unknown, source: 'edit' | 'reset') => {
      const current = activeValuesRef.current
      const previousValue = current[fieldKey]
      const nextRecord: Record<string, unknown> = { ...current, [fieldKey]: nextValue }
      activeValuesRef.current = nextRecord
      if (controlledValues === undefined) {
        setInternalValues((prev) => ({ ...prev, [fieldKey]: nextValue }))
      }
      onChangeRef.current?.(nextRecord, { key: fieldKey, value: nextValue, previousValue, source })
    },
    [controlledValues]
  )

  const focusFieldControl = useCallback((controlId: string) => {
    const root = rootElRef.current
    if (!root) return
    const target = root.querySelector<HTMLElement>(`[id="${controlId}"]`)
    if (target && typeof target.focus === 'function' && target.tabIndex >= 0) {
      target.focus()
      return
    }
    const fieldEl = target?.closest('.kumi-inspector-field')
    const focusable = fieldEl?.querySelector<HTMLElement>(
      'input:not(:disabled), textarea:not(:disabled), button:not(:disabled), [tabindex]:not([tabindex="-1"])'
    )
    if (focusable) {
      focusable.focus()
      return
    }
    root.focus()
  }, [])

  const handleResetField = useCallback(
    (field: InspectorField, controlId: string) => {
      if (field.defaultValue === undefined || field.disabled || field.readOnly || readOnly) return
      const restored = cloneInspectorValue(field.defaultValue)
      updateFieldValue(field.key, restored, 'reset')
      onResetField?.(field.key, restored)
      focusFieldControl(controlId)
    },
    [focusFieldControl, onResetField, readOnly, updateFieldValue]
  )

  const modifiedFields = useMemo(() => {
    const list: InspectorField[] = []
    for (const section of sections) {
      for (const field of section.fields) {
        if (field.disabled || field.readOnly || readOnly) continue
        if (isFieldHidden(field, activeValues)) continue
        const resolved = resolveFieldValue(field, activeValues)
        if (isFieldModified(field, resolved)) {
          list.push(field)
        }
      }
    }
    return list
  }, [sections, activeValues, readOnly])

  const handleResetAll = useCallback(() => {
    if (modifiedFields.length === 0 || readOnly) return
    const current = activeValuesRef.current
    const nextRecord: Record<string, unknown> = { ...current }
    const changedKeys: string[] = []
    for (const field of modifiedFields) {
      if (field.defaultValue !== undefined) {
        nextRecord[field.key] = cloneInspectorValue(field.defaultValue)
        changedKeys.push(field.key)
      }
    }
    activeValuesRef.current = nextRecord
    if (controlledValues === undefined) {
      setInternalValues(nextRecord)
    }
    if (onResetAll) {
      onResetAll(nextRecord)
    } else if (onChangeRef.current && changedKeys.length > 0) {
      onChangeRef.current(nextRecord, {
        key: '*',
        keys: changedKeys,
        value: nextRecord,
        previousValue: current,
        source: 'reset-all'
      })
    }
    if (searchInputRef.current) {
      searchInputRef.current.focus()
    } else {
      rootElRef.current?.focus()
    }
  }, [controlledValues, modifiedFields, onResetAll, readOnly])

  const filteredSections = useMemo(
    () => filterInspectorSections(sections, activeValues, activeSearch),
    [sections, activeValues, activeSearch]
  )

  const hasAnyVisibleField = useMemo(
    () =>
      sections.some((section) =>
        section.fields.some((field) => !isFieldHidden(field, activeValues))
      ),
    [sections, activeValues]
  )

  const handleNumberLabelScrub = useCallback(
    (event: PointerEvent<HTMLLabelElement>, field: InspectorField) => {
      if (event.button !== 0 || field.disabled || field.readOnly || readOnly) return
      activeScrubCleanupRef.current?.()

      const labelEl = event.currentTarget
      const pointerId = event.pointerId
      const rawCurrent = resolveFieldValue(field, activeValuesRef.current)
      let currentAccum =
        typeof rawCurrent === 'number' && Number.isFinite(rawCurrent) ? rawCurrent : 0
      let lastEmitted = currentAccum
      let lastClientX = event.clientX
      const startX = event.clientX
      const step = field.step ?? 1
      let moved = false
      let finished = false
      const direction =
        typeof window !== 'undefined' && window.getComputedStyle(labelEl).direction === 'rtl'
          ? -1
          : 1

      try {
        labelEl.setPointerCapture?.(pointerId)
      } catch {
        // Why: Synthetic or already-released pointer events may reject setPointerCapture.
      }

      const onMove = (moveEvent: globalThis.PointerEvent) => {
        if (!moved && Math.abs(moveEvent.clientX - startX) < 3) return
        if (!moved) {
          moved = true
          lastClientX = moveEvent.clientX
          handleFieldFocus(field.key)
          return
        }
        const deltaPx = (moveEvent.clientX - lastClientX) * direction
        const pixelsPerStep = 4
        const rawSteps = Math.trunc(deltaPx / pixelsPerStep)
        if (rawSteps === 0) return
        lastClientX += rawSteps * pixelsPerStep * direction
        const multiplier = moveEvent.shiftKey ? 10 : 1
        currentAccum = clampInspectorNumber(currentAccum + rawSteps * step * multiplier, {
          min: field.min,
          max: field.max,
          step
        })
        if (!Object.is(currentAccum, lastEmitted)) {
          lastEmitted = currentAccum
          updateFieldValue(field.key, currentAccum, 'edit')
        }
      }

      const cleanup = () => {
        if (finished) return
        finished = true
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', cleanup)
        window.removeEventListener('pointercancel', cleanup)
        if (activeScrubCleanupRef.current === cleanup) {
          activeScrubCleanupRef.current = null
        }
        try {
          if (labelEl.hasPointerCapture?.(pointerId)) {
            labelEl.releasePointerCapture(pointerId)
          }
        } catch {
          // Why: Pointer capture may already be released by browser cancellation or unmount.
        }
        if (moved) {
          // Suppress trailing click-to-focus on the label immediately after a scrub gesture.
          labelEl.addEventListener('click', suppressScrubTrailingClick, {
            capture: true,
            once: true
          })
          window.setTimeout(
            () =>
              labelEl.removeEventListener('click', suppressScrubTrailingClick, { capture: true }),
            0
          )
          handleFieldBlur(field.key)
        }
      }

      activeScrubCleanupRef.current = cleanup
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', cleanup)
      window.addEventListener('pointercancel', cleanup)
    },
    [handleFieldBlur, handleFieldFocus, readOnly, updateFieldValue]
  )

  const showToolbar = searchable || (showResetAll && modifiedFields.length > 0 && !readOnly)
  const resolvedAriaLabel = ariaLabelledBy ? ariaLabel : (ariaLabel ?? labels.region)

  return (
    <div
      {...rest}
      ref={setRootRef}
      tabIndex={rest.tabIndex ?? -1}
      role="region"
      aria-label={resolvedAriaLabel}
      aria-labelledby={ariaLabelledBy}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : kumi.density}
      className={cx(!unstyled && 'kumi-inspector', classNames?.root, className) || undefined}
    >
      {header ? (
        <div className={cx(!unstyled && 'kumi-inspector-header', classNames?.header) || undefined}>
          {header}
        </div>
      ) : null}

      {showToolbar ? (
        <div
          className={cx(!unstyled && 'kumi-inspector-toolbar', classNames?.toolbar) || undefined}
        >
          {searchable ? (
            <div
              className={
                cx(!unstyled && 'kumi-inspector-search-box', classNames?.search) || undefined
              }
            >
              <Search
                size={13}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-inspector-search-icon') || undefined}
              />
              <input
                ref={searchInputRef}
                type="search"
                value={activeSearch}
                placeholder={labels.searchPlaceholder}
                aria-label={labels.searchLabel}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && activeSearch) {
                    event.stopPropagation()
                    setSearch('')
                  }
                }}
                className={cx(!unstyled && 'kumi-inspector-search-input') || undefined}
              />
              {activeSearch ? (
                <button
                  type="button"
                  aria-label={labels.clearSearch}
                  onClick={() => {
                    setSearch('')
                    searchInputRef.current?.focus()
                  }}
                  className={cx(!unstyled && 'kumi-inspector-search-clear') || undefined}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}

          {showResetAll && modifiedFields.length > 0 && !readOnly ? (
            <div className={cx(!unstyled && 'kumi-inspector-modified-bar') || undefined}>
              <span className={cx(!unstyled && 'kumi-inspector-modified-pill') || undefined}>
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-inspector-modified-dot') || undefined}
                />
                {labels.modifiedCount(modifiedFields.length)}
              </span>
              <button
                type="button"
                onClick={handleResetAll}
                className={cx(!unstyled && 'kumi-inspector-reset-all') || undefined}
              >
                <RotateCcw size={11} aria-hidden="true" />
                <span>{labels.resetAll}</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className={cx(!unstyled && 'kumi-inspector-body', classNames?.body) || undefined}>
        {filteredSections.length === 0 ? (
          <div className={cx(!unstyled && 'kumi-inspector-empty', classNames?.empty) || undefined}>
            {!hasAnyVisibleField && emptyState ? (
              emptyState
            ) : isSearching ? (
              <>
                <p className={cx(!unstyled && 'kumi-inspector-empty-text') || undefined}>
                  {labels.noMatchesTitle}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch('')
                    searchInputRef.current?.focus()
                  }}
                  className={cx(!unstyled && 'kumi-inspector-empty-btn') || undefined}
                >
                  {labels.noMatchesAction}
                </button>
              </>
            ) : (
              <p className={cx(!unstyled && 'kumi-inspector-empty-text') || undefined}>
                {labels.emptyTitle}
              </p>
            )}
          </div>
        ) : (
          filteredSections.map(({ section, fields }) => {
            const collapsible = section.collapsible !== false
            const isCollapsed = collapsible && !isSearching && collapsedSet.has(section.id)
            const contentId = `${idPrefix}-sec-${section.id}`
            const sectionModifiedCount = fields.filter(
              (f) =>
                !f.disabled &&
                !f.readOnly &&
                !readOnly &&
                isFieldModified(f, resolveFieldValue(f, activeValues))
            ).length

            return (
              <section
                key={section.id}
                data-collapsed={isCollapsed ? 'true' : 'false'}
                className={
                  cx(!unstyled && 'kumi-inspector-section', classNames?.section) || undefined
                }
              >
                <div
                  className={
                    cx(!unstyled && 'kumi-inspector-section-header', classNames?.sectionHeader) ||
                    undefined
                  }
                >
                  {collapsible ? (
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      aria-controls={!isCollapsed ? contentId : undefined}
                      disabled={isSearching}
                      onClick={() => toggleSection(section.id)}
                      className={cx(!unstyled && 'kumi-inspector-section-toggle') || undefined}
                    >
                      <ChevronRight
                        size={13}
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-inspector-section-chevron') || undefined}
                      />
                      {section.icon ? (
                        <span
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-inspector-section-icon') || undefined}
                        >
                          {section.icon}
                        </span>
                      ) : null}
                      <span
                        className={cx(!unstyled && 'kumi-inspector-section-title') || undefined}
                      >
                        {section.title}
                      </span>
                      {sectionModifiedCount > 0 ? (
                        <span
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-inspector-section-dot') || undefined}
                        />
                      ) : null}
                    </button>
                  ) : (
                    <div className={cx(!unstyled && 'kumi-inspector-section-static') || undefined}>
                      {section.icon ? (
                        <span
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-inspector-section-icon') || undefined}
                        >
                          {section.icon}
                        </span>
                      ) : null}
                      <span
                        className={cx(!unstyled && 'kumi-inspector-section-title') || undefined}
                      >
                        {section.title}
                      </span>
                      {sectionModifiedCount > 0 ? (
                        <span
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-inspector-section-dot') || undefined}
                        />
                      ) : null}
                    </div>
                  )}

                  {section.badge || section.actions ? (
                    <div className={cx(!unstyled && 'kumi-inspector-section-end') || undefined}>
                      {section.badge}
                      {section.actions}
                    </div>
                  ) : null}
                </div>

                {!isCollapsed ? (
                  <div
                    id={contentId}
                    className={
                      cx(
                        !unstyled && 'kumi-inspector-section-content',
                        classNames?.sectionContent
                      ) || undefined
                    }
                  >
                    {section.description ? (
                      <p className={cx(!unstyled && 'kumi-inspector-section-desc') || undefined}>
                        {section.description}
                      </p>
                    ) : null}

                    {fields.map((field) => {
                      const controlId = `${idPrefix}-fld-${field.key}`
                      const labelId = `${controlId}-label`
                      const value = resolveFieldValue(field, activeValues)
                      const fieldReadOnly = readOnly || field.readOnly === true
                      const fieldDisabled = field.disabled === true
                      const isLocked = fieldDisabled || fieldReadOnly
                      const modified = !isLocked && isFieldModified(field, value)
                      const validation = validateInspectorField(field, value, activeValues)
                      const fieldLayout = resolveFieldLayout(field, layout)
                      const descId = field.description ? `${controlId}-desc` : undefined
                      const valId = validation ? `${controlId}-val` : undefined
                      const describedBy = [descId, valId].filter(Boolean).join(' ') || undefined
                      const canScrub = field.kind === 'number' && field.scrub !== false && !isLocked
                      const useLabel = usesNativeLabelElement(field, isLocked)

                      return (
                        <div
                          key={field.key}
                          data-layout={fieldLayout}
                          data-kind={field.kind}
                          data-modified={modified ? 'true' : undefined}
                          data-validation={validation?.level}
                          className={
                            cx(!unstyled && 'kumi-inspector-field', classNames?.field) || undefined
                          }
                        >
                          <div
                            className={
                              cx(
                                !unstyled && 'kumi-inspector-field-label-wrap',
                                classNames?.fieldLabel
                              ) || undefined
                            }
                          >
                            {modified ? (
                              <span
                                aria-hidden="true"
                                className={
                                  cx(!unstyled && 'kumi-inspector-field-gutter') || undefined
                                }
                              />
                            ) : null}
                            {useLabel ? (
                              <label
                                id={labelId}
                                htmlFor={controlId}
                                title={canScrub ? labels.scrubHint : field.description}
                                data-scrub={canScrub ? 'true' : undefined}
                                onPointerDown={
                                  canScrub
                                    ? (event) => handleNumberLabelScrub(event, field)
                                    : undefined
                                }
                                className={
                                  cx(!unstyled && 'kumi-inspector-field-label') || undefined
                                }
                              >
                                {field.label}
                              </label>
                            ) : (
                              <span
                                id={labelId}
                                title={field.description}
                                className={
                                  cx(!unstyled && 'kumi-inspector-field-label') || undefined
                                }
                              >
                                {field.label}
                              </span>
                            )}
                            {modified ? (
                              <button
                                type="button"
                                aria-label={labels.resetField(field.label)}
                                title={labels.resetField(field.label)}
                                onClick={() => handleResetField(field, controlId)}
                                className={
                                  cx(
                                    !unstyled && 'kumi-inspector-field-reset',
                                    classNames?.resetButton
                                  ) || undefined
                                }
                              >
                                <RotateCcw size={11} aria-hidden="true" />
                              </button>
                            ) : null}
                          </div>

                          <div
                            className={
                              cx(
                                !unstyled && 'kumi-inspector-field-control',
                                classNames?.fieldControl
                              ) || undefined
                            }
                          >
                            <InspectorFieldControl
                              controlId={controlId}
                              labelId={labelId}
                              describedBy={describedBy}
                              field={field}
                              value={value}
                              values={activeValues}
                              invalid={validation?.level === 'error'}
                              disabled={fieldDisabled}
                              readOnly={fieldReadOnly}
                              modified={modified}
                              unstyled={unstyled}
                              labels={labels}
                              onChange={(nextValue) =>
                                updateFieldValue(field.key, nextValue, 'edit')
                              }
                              onReset={() => handleResetField(field, controlId)}
                              onFocus={() => handleFieldFocus(field.key)}
                              onBlur={() => handleFieldBlur(field.key)}
                            />
                            {field.description ? (
                              <p
                                id={descId}
                                className={
                                  cx(
                                    !unstyled && 'kumi-inspector-field-desc',
                                    classNames?.fieldDescription
                                  ) || undefined
                                }
                              >
                                {field.description}
                              </p>
                            ) : null}
                            {validation ? (
                              <p
                                id={valId}
                                role={validation.level === 'error' ? 'alert' : 'status'}
                                data-level={validation.level}
                                className={
                                  cx(
                                    !unstyled && 'kumi-inspector-field-validation',
                                    classNames?.fieldValidation
                                  ) || undefined
                                }
                              >
                                {validation.level === 'error' ? (
                                  <AlertCircle size={12} aria-hidden="true" />
                                ) : (
                                  <AlertTriangle size={12} aria-hidden="true" />
                                )}
                                <span>{validation.message}</span>
                              </p>
                            ) : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : null}
              </section>
            )
          })
        )}
      </div>

      {footer ? (
        <div className={cx(!unstyled && 'kumi-inspector-footer', classNames?.footer) || undefined}>
          {footer}
        </div>
      ) : null}
    </div>
  )
}
