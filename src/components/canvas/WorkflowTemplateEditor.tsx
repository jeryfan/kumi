'use client'
// Rich inline {{variable}} pill template editor with caret-anchored / and { variable autocomplete for @jeryfan/kumi/canvas.
import { AlertCircle, Braces, Search } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref
} from 'react'
import { PopoverAdapter } from '../../adapters/Popover.js'
import { PortalAdapter } from '../../adapters/Portal.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import type {
  WorkflowVariableDefinition,
  WorkflowVariableGroup,
  WorkflowVariableScope
} from './workflowTypes.js'

export type WorkflowTemplateEditorSlot =
  | 'root'
  | 'stage'
  | 'backdrop'
  | 'input'
  | 'pill'
  | 'trigger'
  | 'popover'
  | 'unresolved'

export interface WorkflowTemplateEditorLabels {
  readonly placeholder: string
  readonly insertVariable: string
  readonly searchVariables: string
  readonly noMatchingVariables: string
  readonly unresolvedPrefix: string
  readonly scopeSys: string
  readonly scopeEnv: string
  readonly scopeConversation: string
  readonly scopeNode: string
  readonly triggerHint: string
}

export const DEFAULT_WORKFLOW_TEMPLATE_EDITOR_LABELS: WorkflowTemplateEditorLabels = {
  placeholder: 'Type text, or / or { to insert variables…',
  insertVariable: 'Insert variable',
  searchVariables: 'Filter variables…',
  noMatchingVariables: 'No matching variables.',
  unresolvedPrefix: 'Unresolved:',
  scopeSys: 'SYS',
  scopeEnv: 'ENV',
  scopeConversation: 'CONV',
  scopeNode: 'NODE',
  triggerHint: 'Variables'
}

export interface WorkflowTemplateEditorHandle {
  readonly focus: () => void
  readonly insertVariable: (key: string) => void
  readonly getSelection: () => { readonly start: number; readonly end: number }
}

export interface WorkflowTemplateEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'onChange' | 'defaultValue' | 'children'
> {
  readonly value?: string
  readonly defaultValue?: string
  readonly onChange?: (value: string) => void
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly multiline?: boolean
  readonly rows?: number
  readonly placeholder?: string
  readonly disabled?: boolean
  readonly readOnly?: boolean
  readonly invalid?: boolean
  readonly showVariableButton?: boolean
  readonly ariaLabel?: string
  readonly labels?: Partial<WorkflowTemplateEditorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowTemplateEditorSlot, string>>
  readonly editorRef?: Ref<WorkflowTemplateEditorHandle>
  readonly ref?: Ref<HTMLDivElement>
}

interface TemplateSegmentText {
  readonly kind: 'text'
  readonly text: string
  readonly start: number
  readonly end: number
}

interface TemplateSegmentVar {
  readonly kind: 'var'
  readonly raw: string
  readonly key: string
  readonly start: number
  readonly end: number
}

type TemplateSegment = TemplateSegmentText | TemplateSegmentVar

interface TriggerMatch {
  readonly triggerStart: number
  readonly caret: number
  readonly triggerChar: '/' | '{'
  readonly query: string
}

interface FlattenedVarOption {
  readonly group: WorkflowVariableGroup
  readonly variable: WorkflowVariableDefinition
  readonly flatIndex: number
}

const TOKEN_REGEX = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g
const POPUP_ESTIMATED_WIDTH = 276
const POPUP_ESTIMATED_HEIGHT = 248

export function WorkflowTemplateEditor({
  value: controlledValue,
  defaultValue = '',
  onChange,
  variableGroups,
  multiline = true,
  rows = 3,
  placeholder,
  disabled = false,
  readOnly = false,
  invalid = false,
  showVariableButton = true,
  ariaLabel,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  editorRef,
  ref,
  ...rest
}: WorkflowTemplateEditorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const idPrefix = useId()
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_TEMPLATE_EDITOR_LABELS, ...customLabels }),
    [customLabels]
  )

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue)
  const value = controlledValue !== undefined ? controlledValue : uncontrolledValue

  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const backdropRef = useRef<HTMLDivElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const popoverSearchRef = useRef<HTMLInputElement | null>(null)
  const lastSelectionRef = useRef<{ start: number; end: number }>({
    start: value.length,
    end: value.length
  })

  const [triggerMatch, setTriggerMatch] = useState<TriggerMatch | null>(null)
  const [caretCoords, setCaretCoords] = useState<{ readonly left: number; readonly top: number }>({
    left: 12,
    top: 36
  })
  const [activeIndex, setActiveIndex] = useState(0)
  const [buttonPopoverOpen, setButtonPopoverOpen] = useState(false)
  const [buttonQuery, setButtonQuery] = useState('')
  const [buttonActiveIndex, setButtonActiveIndex] = useState(0)

  const emitValue = useCallback(
    (next: string) => {
      if (controlledValue === undefined) {
        setUncontrolledValue(next)
      }
      onChange?.(next)
    },
    [controlledValue, onChange]
  )

  const variableMap = useMemo(() => {
    const map = new Map<string, WorkflowVariableDefinition>()
    for (const group of variableGroups) {
      for (const variable of group.variables) {
        map.set(variable.key, variable)
      }
    }
    return map
  }, [variableGroups])

  const segments = useMemo(() => parseTemplateSegments(value), [value])

  const unresolvedKeys = useMemo(() => {
    const missing: string[] = []
    const seen = new Set<string>()
    for (const seg of segments) {
      if (seg.kind === 'var' && !variableMap.has(seg.key) && !seen.has(seg.key)) {
        seen.add(seg.key)
        missing.push(seg.key)
      }
    }
    return missing
  }, [segments, variableMap])

  const syncBackdropScroll = useCallback(() => {
    const ta = textareaRef.current
    const bd = backdropRef.current
    if (!ta || !bd) return
    bd.scrollTop = ta.scrollTop
    bd.scrollLeft = ta.scrollLeft
  }, [])

  const updateCaretPosition = useCallback((caretOffset: number) => {
    const ta = textareaRef.current
    if (!ta) return
    setCaretCoords(measureTextareaCaretViewportPosition(ta, caretOffset))
  }, [])

  const applySelectionAfterFrame = useCallback((cursor: number) => {
    lastSelectionRef.current = { start: cursor, end: cursor }
    if (typeof window === 'undefined') return
    window.requestAnimationFrame(() => {
      const ta = textareaRef.current
      if (!ta) return
      ta.focus()
      try {
        ta.setSelectionRange(cursor, cursor)
      } catch {
        // Why: Detached or disabled textareas in jsdom may reject setSelectionRange.
      }
      if (backdropRef.current) {
        backdropRef.current.scrollTop = ta.scrollTop
        backdropRef.current.scrollLeft = ta.scrollLeft
      }
    })
  }, [])

  const insertVariableKey = useCallback(
    (key: string, replaceRange?: { readonly start: number; readonly end: number }) => {
      const token = `{{${key}}}`
      const ta = textareaRef.current
      const start =
        replaceRange?.start ??
        (ta && document.activeElement === ta
          ? (ta.selectionStart ?? lastSelectionRef.current.start)
          : lastSelectionRef.current.start)
      let end =
        replaceRange?.end ??
        (ta && document.activeElement === ta
          ? (ta.selectionEnd ?? start)
          : lastSelectionRef.current.end)

      // Consume immediately trailing auto-paired closing braces when replacing a `{` trigger.
      if (replaceRange && value.slice(end, end + 2) === '}}') {
        end += 2
      } else if (replaceRange && value.slice(end, end + 1) === '}') {
        end += 1
      }

      const clampedStart = Math.max(0, Math.min(start, value.length))
      const clampedEnd = Math.max(clampedStart, Math.min(end, value.length))
      const next = `${value.slice(0, clampedStart)}${token}${value.slice(clampedEnd)}`
      emitValue(next)
      setTriggerMatch(null)
      setActiveIndex(0)
      applySelectionAfterFrame(clampedStart + token.length)
    },
    [value, emitValue, applySelectionAfterFrame]
  )

  useImperativeHandle(
    editorRef,
    () => ({
      focus: () => textareaRef.current?.focus(),
      insertVariable: (key: string) => insertVariableKey(key),
      getSelection: () => ({ ...lastSelectionRef.current })
    }),
    [insertVariableKey]
  )

  const filteredTriggerGroups = useMemo(
    () => filterVariableGroups(variableGroups, triggerMatch?.query ?? ''),
    [variableGroups, triggerMatch?.query]
  )

  const flatTriggerOptions = useMemo(
    () => flattenVariableGroups(filteredTriggerGroups),
    [filteredTriggerGroups]
  )

  const filteredButtonGroups = useMemo(
    () => filterVariableGroups(variableGroups, buttonQuery),
    [variableGroups, buttonQuery]
  )

  const flatButtonOptions = useMemo(
    () => flattenVariableGroups(filteredButtonGroups),
    [filteredButtonGroups]
  )

  const clampedTriggerIndex =
    flatTriggerOptions.length > 0 ? Math.min(activeIndex, flatTriggerOptions.length - 1) : -1
  const clampedButtonIndex =
    flatButtonOptions.length > 0 ? Math.min(buttonActiveIndex, flatButtonOptions.length - 1) : -1

  // Close caret-anchored autocomplete on outside pointer click.
  useEffect(() => {
    if (!triggerMatch) return
    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target instanceof Node ? event.target : null
      if (!target) return
      if (textareaRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return
      }
      setTriggerMatch(null)
    }
    const handleResizeOrScroll = (): void => {
      if (triggerMatch) {
        updateCaretPosition(triggerMatch.caret)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('resize', handleResizeOrScroll)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('resize', handleResizeOrScroll)
    }
  }, [triggerMatch, updateCaretPosition])

  useLayoutEffect(() => {
    if (!triggerMatch) return
    const listId = `${idPrefix}-ac-opt-${clampedTriggerIndex}`
    const el = popoverRef.current?.querySelector<HTMLElement>(`[id="${listId}"]`)
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [triggerMatch, clampedTriggerIndex, idPrefix])

  const recordSelection = useCallback(() => {
    const ta = textareaRef.current
    if (!ta) return
    lastSelectionRef.current = {
      start: ta.selectionStart ?? value.length,
      end: ta.selectionEnd ?? value.length
    }
  }, [value.length])

  const handleChange = (nextRaw: string, caret: number): void => {
    const nextValue = multiline ? nextRaw : nextRaw.replace(/[\r\n]+/g, ' ')
    lastSelectionRef.current = { start: caret, end: caret }
    emitValue(nextValue)
    syncBackdropScroll()

    if (disabled || readOnly) {
      setTriggerMatch(null)
      return
    }
    const detected = detectVariableTrigger(nextValue, caret)
    if (detected) {
      setTriggerMatch(detected)
      setActiveIndex(0)
      updateCaretPosition(caret)
    } else if (triggerMatch !== null) {
      setTriggerMatch(null)
    }
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return

    // Keyboard navigation when caret-anchored variable picker is open.
    if (triggerMatch) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        if (flatTriggerOptions.length > 0) {
          setActiveIndex((prev) => (prev + 1) % flatTriggerOptions.length)
        }
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        if (flatTriggerOptions.length > 0) {
          setActiveIndex(
            (prev) => (prev - 1 + flatTriggerOptions.length) % flatTriggerOptions.length
          )
        }
        return
      }
      if (event.key === 'Home') {
        event.preventDefault()
        if (flatTriggerOptions.length > 0) setActiveIndex(0)
        return
      }
      if (event.key === 'End') {
        event.preventDefault()
        if (flatTriggerOptions.length > 0) setActiveIndex(flatTriggerOptions.length - 1)
        return
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && clampedTriggerIndex >= 0) {
        const chosen = flatTriggerOptions[clampedTriggerIndex]
        if (chosen) {
          event.preventDefault()
          insertVariableKey(chosen.variable.key, {
            start: triggerMatch.triggerStart,
            end: triggerMatch.caret
          })
          return
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setTriggerMatch(null)
        return
      }
    }

    if (!multiline && event.key === 'Enter') {
      event.preventDefault()
      return
    }

    if (disabled || readOnly) return
    const ta = event.currentTarget
    const start = ta.selectionStart ?? 0
    const end = ta.selectionEnd ?? start

    // Atomic Backspace / Delete for whole {{...}} tokens when cursor is collapsed.
    if (start === end && event.key === 'Backspace') {
      const hit = segments.find(
        (seg): seg is TemplateSegmentVar =>
          seg.kind === 'var' && start > seg.start && start <= seg.end
      )
      if (hit) {
        event.preventDefault()
        const next = `${value.slice(0, hit.start)}${value.slice(hit.end)}`
        emitValue(next)
        applySelectionAfterFrame(hit.start)
        return
      }
    }

    if (start === end && event.key === 'Delete') {
      const hit = segments.find(
        (seg): seg is TemplateSegmentVar =>
          seg.kind === 'var' && start >= seg.start && start < seg.end
      )
      if (hit) {
        event.preventDefault()
        const next = `${value.slice(0, hit.start)}${value.slice(hit.end)}`
        emitValue(next)
        applySelectionAfterFrame(hit.start)
        return
      }
    }

    // Smooth atomic cursor stepping over {{...}} tokens with ArrowLeft / ArrowRight.
    if (start === end && !event.shiftKey && event.key === 'ArrowLeft') {
      const hit = segments.find(
        (seg): seg is TemplateSegmentVar =>
          seg.kind === 'var' && start > seg.start && start <= seg.end
      )
      if (hit) {
        event.preventDefault()
        ta.setSelectionRange(hit.start, hit.start)
        lastSelectionRef.current = { start: hit.start, end: hit.start }
        return
      }
    }

    if (start === end && !event.shiftKey && event.key === 'ArrowRight') {
      const hit = segments.find(
        (seg): seg is TemplateSegmentVar =>
          seg.kind === 'var' && start >= seg.start && start < seg.end
      )
      if (hit) {
        event.preventDefault()
        ta.setSelectionRange(hit.end, hit.end)
        lastSelectionRef.current = { start: hit.end, end: hit.end }
      }
    }
  }

  const handleTextareaClick = (): void => {
    const ta = textareaRef.current
    if (!ta) return
    const start = ta.selectionStart ?? 0
    const end = ta.selectionEnd ?? start
    lastSelectionRef.current = { start, end }
    // Clicking inside a {{var}} pill selects the whole token atomically.
    if (start === end) {
      const hit = segments.find(
        (seg): seg is TemplateSegmentVar =>
          seg.kind === 'var' && start > seg.start && start < seg.end
      )
      if (hit) {
        ta.setSelectionRange(hit.start, hit.end)
        lastSelectionRef.current = { start: hit.start, end: hit.end }
      }
    }
    if (triggerMatch) {
      const nextTrigger = detectVariableTrigger(value, start)
      if (!nextTrigger) setTriggerMatch(null)
    }
  }

  const hasInvalid = invalid || unresolvedKeys.length > 0
  const effectivePlaceholder = placeholder ?? labels.placeholder
  const listboxId = `${idPrefix}-ac-listbox`
  const activeDescendantId =
    triggerMatch && clampedTriggerIndex >= 0
      ? `${idPrefix}-ac-opt-${clampedTriggerIndex}`
      : undefined

  const renderScopeLabel = (scope: WorkflowVariableScope): string => {
    switch (scope) {
      case 'sys':
        return labels.scopeSys
      case 'env':
        return labels.scopeEnv
      case 'conversation':
        return labels.scopeConversation
      case 'node':
        return labels.scopeNode
    }
  }

  const autocompleteStyle: CSSProperties = {
    position: 'fixed',
    left: caretCoords.left,
    top: caretCoords.top
  }

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      data-multiline={multiline ? '' : undefined}
      data-invalid={hasInvalid ? '' : undefined}
      data-disabled={disabled ? '' : undefined}
      data-readonly={readOnly ? '' : undefined}
      className={cx(!unstyled && 'kumi-wf-tpl-editor', classNames?.root, className) || undefined}
    >
      <div
        data-slot="stage"
        className={cx(!unstyled && 'kumi-wf-tpl-stage', classNames?.stage) || undefined}
      >
        {/* Synchronized Highlighted Pill Backdrop */}
        <div
          ref={backdropRef}
          aria-hidden="true"
          data-slot="backdrop"
          className={cx(!unstyled && 'kumi-wf-tpl-backdrop', classNames?.backdrop) || undefined}
        >
          {segments.length === 0 ? (
            <span className={cx(!unstyled && 'kumi-wf-tpl-placeholder-mirror') || undefined}>
              {effectivePlaceholder}
            </span>
          ) : (
            <>
              {segments.map((seg) => {
                if (seg.kind === 'text') {
                  return <span key={`t-${seg.start}`}>{seg.text}</span>
                }
                const def = variableMap.get(seg.key)
                const isValid = Boolean(def)
                return (
                  <mark
                    key={`v-${seg.start}-${seg.key}`}
                    data-slot="pill"
                    data-var-key={seg.key}
                    data-scope={def ? def.scope : 'unknown'}
                    data-valid={isValid ? '' : undefined}
                    data-invalid={isValid ? undefined : ''}
                    className={cx(!unstyled && 'kumi-wf-tpl-pill', classNames?.pill) || undefined}
                  >
                    {seg.raw}
                  </mark>
                )
              })}
              {value.endsWith('\n') ? '\u200b' : null}
            </>
          )}
        </div>

        {/* Native Transparent Textarea for Rock-Solid Caret, Undo/Redo, & IME */}
        <textarea
          ref={textareaRef}
          value={value}
          rows={multiline ? rows : 1}
          disabled={disabled}
          readOnly={readOnly}
          placeholder={effectivePlaceholder}
          aria-label={ariaLabel ?? labels.placeholder}
          aria-invalid={hasInvalid || undefined}
          aria-expanded={triggerMatch ? true : undefined}
          aria-controls={triggerMatch ? listboxId : undefined}
          aria-activedescendant={activeDescendantId}
          aria-autocomplete="list"
          spellCheck={false}
          data-slot="input"
          className={cx(!unstyled && 'kumi-wf-tpl-input', classNames?.input) || undefined}
          onChange={(event) =>
            handleChange(
              event.target.value,
              event.target.selectionStart ?? event.target.value.length
            )
          }
          onKeyDown={handleKeyDown}
          onKeyUp={recordSelection}
          onSelect={recordSelection}
          onClick={handleTextareaClick}
          onScroll={syncBackdropScroll}
        />

        {showVariableButton && !disabled && !readOnly ? (
          <div className={cx(!unstyled && 'kumi-wf-tpl-trigger-wrap') || undefined}>
            <PopoverAdapter
              open={buttonPopoverOpen}
              onOpenChange={(next) => {
                setButtonPopoverOpen(next)
                if (!next) {
                  setButtonQuery('')
                  setButtonActiveIndex(0)
                }
              }}
              side="bottom"
              align="end"
              sideOffset={4}
              initialFocus={popoverSearchRef}
              unstyled={unstyled}
              ariaLabel={labels.insertVariable}
              popupClassName={
                cx(!unstyled && 'kumi-wf-var-popover', classNames?.popover) || undefined
              }
              trigger={
                <button
                  type="button"
                  data-slot="trigger"
                  aria-label={labels.insertVariable}
                  title={labels.insertVariable}
                  className={
                    cx(!unstyled && 'kumi-wf-tpl-trigger-btn', classNames?.trigger) || undefined
                  }
                >
                  <Braces size={11.5} aria-hidden="true" />
                </button>
              }
            >
              <div className={cx(!unstyled && 'kumi-wf-var-search-row') || undefined}>
                <Search
                  size={12}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-wf-var-search-icon') || undefined}
                />
                <input
                  ref={popoverSearchRef}
                  type="text"
                  value={buttonQuery}
                  placeholder={labels.searchVariables}
                  aria-label={labels.searchVariables}
                  onChange={(event) => {
                    setButtonQuery(event.target.value)
                    setButtonActiveIndex(0)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowDown') {
                      event.preventDefault()
                      if (flatButtonOptions.length > 0) {
                        setButtonActiveIndex((prev) => (prev + 1) % flatButtonOptions.length)
                      }
                    } else if (event.key === 'ArrowUp') {
                      event.preventDefault()
                      if (flatButtonOptions.length > 0) {
                        setButtonActiveIndex(
                          (prev) => (prev - 1 + flatButtonOptions.length) % flatButtonOptions.length
                        )
                      }
                    } else if (event.key === 'Enter' && clampedButtonIndex >= 0) {
                      const chosen = flatButtonOptions[clampedButtonIndex]
                      if (chosen) {
                        event.preventDefault()
                        insertVariableKey(chosen.variable.key)
                        setButtonPopoverOpen(false)
                        setButtonQuery('')
                        setButtonActiveIndex(0)
                      }
                    } else if (event.key === 'Escape') {
                      setButtonPopoverOpen(false)
                    }
                  }}
                  className={cx(!unstyled && 'kumi-wf-var-search-input') || undefined}
                />
              </div>
              <div className={cx(!unstyled && 'kumi-wf-var-list') || undefined}>
                {filteredButtonGroups.length === 0 ? (
                  <div className={cx(!unstyled && 'kumi-wf-var-empty') || undefined}>
                    {labels.noMatchingVariables}
                  </div>
                ) : (
                  renderVariableOptionGroups(
                    filteredButtonGroups,
                    flatButtonOptions,
                    clampedButtonIndex,
                    `${idPrefix}-btn-opt`,
                    renderScopeLabel,
                    unstyled,
                    setButtonActiveIndex,
                    (variableKey) => {
                      insertVariableKey(variableKey)
                      setButtonPopoverOpen(false)
                      setButtonQuery('')
                      setButtonActiveIndex(0)
                    }
                  )
                )}
              </div>
            </PopoverAdapter>
          </div>
        ) : null}
      </div>

      {/* Unresolved Variable Warning Footer */}
      {unresolvedKeys.length > 0 ? (
        <div
          role="status"
          data-slot="unresolved"
          className={cx(!unstyled && 'kumi-wf-tpl-unresolved', classNames?.unresolved) || undefined}
        >
          <AlertCircle size={11} aria-hidden="true" />
          <span>{labels.unresolvedPrefix}</span>
          {unresolvedKeys.map((key) => (
            <code key={key} className={cx(!unstyled && 'kumi-wf-tpl-unresolved-key') || undefined}>
              {`{{${key}}}`}
            </code>
          ))}
        </div>
      ) : null}

      {/* Caret-Anchored / and { Variable Autocomplete Popover */}
      {triggerMatch ? (
        <PortalAdapter unstyled={unstyled}>
          <div
            ref={popoverRef}
            id={listboxId}
            role="listbox"
            aria-label={labels.insertVariable}
            data-slot="popover"
            style={autocompleteStyle}
            className={
              cx(
                !unstyled && 'kumi-popover-popup',
                !unstyled && 'kumi-wf-var-popover',
                !unstyled && 'kumi-wf-tpl-ac-popover',
                classNames?.popover
              ) || undefined
            }
          >
            <div className={cx(!unstyled && 'kumi-wf-tpl-ac-head') || undefined}>
              <Braces size={11.5} aria-hidden="true" />
              <span>{labels.triggerHint}</span>
              {triggerMatch.query ? (
                <code className={cx(!unstyled && 'kumi-wf-tpl-ac-query') || undefined}>
                  {triggerMatch.triggerChar}
                  {triggerMatch.query}
                </code>
              ) : null}
            </div>
            <div className={cx(!unstyled && 'kumi-wf-var-list') || undefined}>
              {filteredTriggerGroups.length === 0 ? (
                <div className={cx(!unstyled && 'kumi-wf-var-empty') || undefined}>
                  {labels.noMatchingVariables}
                </div>
              ) : (
                renderVariableOptionGroups(
                  filteredTriggerGroups,
                  flatTriggerOptions,
                  clampedTriggerIndex,
                  `${idPrefix}-ac-opt`,
                  renderScopeLabel,
                  unstyled,
                  setActiveIndex,
                  (variableKey) =>
                    insertVariableKey(variableKey, {
                      start: triggerMatch.triggerStart,
                      end: triggerMatch.caret
                    })
                )
              )}
            </div>
          </div>
        </PortalAdapter>
      ) : null}
    </div>
  )
}

function renderVariableOptionGroups(
  groups: readonly WorkflowVariableGroup[],
  flatOptions: readonly FlattenedVarOption[],
  activeIndex: number,
  optIdPrefix: string,
  renderScopeLabel: (scope: WorkflowVariableScope) => string,
  unstyled: boolean,
  onHoverIndex: (index: number) => void,
  onChoose: (key: string) => void
): ReactNode {
  const indexByKey = new Map<string, number>()
  for (const item of flatOptions) {
    indexByKey.set(`${item.group.id}:${item.variable.key}`, item.flatIndex)
  }

  return groups.map((group) => (
    <div key={group.id} className={cx(!unstyled && 'kumi-wf-var-group') || undefined}>
      <div className={cx(!unstyled && 'kumi-wf-var-group-title') || undefined}>
        <span>{group.title}</span>
        <span
          data-scope={group.scope}
          className={cx(!unstyled && 'kumi-wf-var-scope-badge') || undefined}
        >
          {renderScopeLabel(group.scope)}
        </span>
      </div>
      {group.variables.map((v) => {
        const flatIdx = indexByKey.get(`${group.id}:${v.key}`) ?? -1
        const isActive = flatIdx === activeIndex
        return (
          <button
            key={v.key}
            id={`${optIdPrefix}-${flatIdx}`}
            type="button"
            role="option"
            aria-selected={isActive}
            data-active={isActive ? '' : undefined}
            data-scope={v.scope}
            onMouseDown={(event) => {
              // Preserve textarea focus so click inserts cleanly without blur race.
              event.preventDefault()
            }}
            onMouseEnter={() => {
              if (flatIdx >= 0) onHoverIndex(flatIdx)
            }}
            onClick={() => onChoose(v.key)}
            className={cx(!unstyled && 'kumi-wf-var-option') || undefined}
          >
            <Braces
              size={11}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-wf-var-option-icon') || undefined}
            />
            <span className={cx(!unstyled && 'kumi-wf-var-option-name') || undefined}>
              {v.name}
            </span>
            <span className={cx(!unstyled && 'kumi-wf-var-option-type') || undefined}>
              {v.secret ? 'secret' : v.type}
            </span>
          </button>
        )
      })}
    </div>
  ))
}

function parseTemplateSegments(text: string): readonly TemplateSegment[] {
  if (!text) return []
  const result: TemplateSegment[] = []
  const matcher = new RegExp(TOKEN_REGEX.source, 'g')
  let lastIndex = 0
  let match = matcher.exec(text)
  while (match !== null) {
    const start = match.index
    const raw = match[0]
    const key = (match[1] ?? '').trim()
    if (start > lastIndex) {
      result.push({
        kind: 'text',
        text: text.slice(lastIndex, start),
        start: lastIndex,
        end: start
      })
    }
    if (key) {
      result.push({
        kind: 'var',
        raw,
        key,
        start,
        end: start + raw.length
      })
    } else {
      result.push({
        kind: 'text',
        text: raw,
        start,
        end: start + raw.length
      })
    }
    lastIndex = start + raw.length
    match = matcher.exec(text)
  }
  if (lastIndex < text.length) {
    result.push({
      kind: 'text',
      text: text.slice(lastIndex),
      start: lastIndex,
      end: text.length
    })
  }
  return result
}

function detectVariableTrigger(text: string, caret: number): TriggerMatch | null {
  if (caret <= 0 || caret > text.length) return null
  const before = text.slice(0, caret)

  // Match open `{` or `{{` followed by optional variable query characters.
  const braceMatch = /(\{\{|\{)([a-zA-Z0-9_.-]*)$/.exec(before)
  if (braceMatch) {
    const full = braceMatch[0]
    const query = braceMatch[2] ?? ''
    const triggerStart = caret - full.length
    // Do not re-trigger immediately inside an already-complete closing sequence.
    if (triggerStart > 0 && before[triggerStart - 1] === '{') {
      return null
    }
    return {
      triggerStart,
      caret,
      triggerChar: '{',
      query
    }
  }

  // Match `/` trigger at start or after delimiter (excluding `//` URL schemes).
  const slashMatch = /(?:^|[\s([,:=?"'&>])(\/([a-zA-Z0-9_.-]*))$/.exec(before)
  if (slashMatch) {
    const slashToken = slashMatch[1] ?? '/'
    const query = slashMatch[2] ?? ''
    const triggerStart = caret - slashToken.length
    if (triggerStart > 0 && before[triggerStart - 1] === '/') {
      return null
    }
    return {
      triggerStart,
      caret,
      triggerChar: '/',
      query
    }
  }

  return null
}

function filterVariableGroups(
  groups: readonly WorkflowVariableGroup[],
  rawQuery: string
): readonly WorkflowVariableGroup[] {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return groups.filter((g) => g.variables.length > 0)
  return groups
    .map((group) => ({
      ...group,
      variables: group.variables.filter(
        (v) =>
          v.key.toLowerCase().includes(q) ||
          v.name.toLowerCase().includes(q) ||
          (v.nodeTitle ?? group.title).toLowerCase().includes(q) ||
          v.scope.toLowerCase().includes(q) ||
          v.type.toLowerCase().includes(q)
      )
    }))
    .filter((group) => group.variables.length > 0)
}

function flattenVariableGroups(
  groups: readonly WorkflowVariableGroup[]
): readonly FlattenedVarOption[] {
  const flat: FlattenedVarOption[] = []
  let idx = 0
  for (const group of groups) {
    for (const variable of group.variables) {
      flat.push({ group, variable, flatIndex: idx })
      idx += 1
    }
  }
  return flat
}

function measureTextareaCaretViewportPosition(
  textarea: HTMLTextAreaElement,
  caretOffset: number
): { readonly left: number; readonly top: number } {
  const rect = textarea.getBoundingClientRect()
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768

  // Fallback safely in headless/jsdom environments without computed layout boxes.
  if (rect.width <= 0 || rect.height <= 0 || typeof document === 'undefined') {
    return {
      left: Math.max(8, Math.min(rect.left || 12, vw - POPUP_ESTIMATED_WIDTH - 8)),
      top: Math.max(8, Math.min((rect.bottom || 36) + 4, vh - POPUP_ESTIMATED_HEIGHT - 8))
    }
  }

  const style = window.getComputedStyle(textarea)
  const mirror = document.createElement('div')
  const copiedProps = [
    'boxSizing',
    'width',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'letterSpacing',
    'lineHeight',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'whiteSpace',
    'wordBreak',
    'overflowWrap',
    'tabSize'
  ] as const

  mirror.style.position = 'fixed'
  mirror.style.visibility = 'hidden'
  mirror.style.pointerEvents = 'none'
  mirror.style.top = '-9999px'
  mirror.style.left = '-9999px'
  mirror.style.whiteSpace = 'pre-wrap'
  mirror.style.wordWrap = 'break-word'
  for (const prop of copiedProps) {
    mirror.style[prop] = style[prop]
  }

  const textBefore = textarea.value.slice(0, caretOffset)
  mirror.textContent = textBefore
  const marker = document.createElement('span')
  marker.textContent = '\u200b'
  mirror.appendChild(marker)
  document.body.appendChild(mirror)

  const markerLeft = marker.offsetLeft
  const markerTop = marker.offsetTop
  const lineH = Number.parseFloat(style.lineHeight) || 20
  document.body.removeChild(mirror)

  const rawLeft = rect.left + markerLeft - textarea.scrollLeft
  const rawTopBelow = rect.top + markerTop - textarea.scrollTop + lineH + 4
  const fitsBelow = rawTopBelow + POPUP_ESTIMATED_HEIGHT <= vh - 8
  const rawTop = fitsBelow
    ? rawTopBelow
    : Math.max(8, rect.top + markerTop - textarea.scrollTop - POPUP_ESTIMATED_HEIGHT - 4)

  return {
    left: Math.round(Math.max(8, Math.min(rawLeft, vw - POPUP_ESTIMATED_WIDTH - 8))),
    top: Math.round(Math.max(8, Math.min(rawTop, vh - 40)))
  }
}
