'use client'
// Rich inline {{variable}} pill template editor with caret-anchored / and { variable autocomplete for @jeryfan/kumi/workflow.
import { AlertCircle, Braces, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref
} from 'react'
import { PopoverAdapter, PortalAdapter, useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import {
  filterWorkflowVariableGroups,
  flattenWorkflowVariableGroups,
  WorkflowVariablePickerList,
  type FlattenedWorkflowVariableOption
} from './WorkflowVariablePickerList.js'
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
  | 'summary'
  | 'unresolved'

export interface WorkflowTemplateEditorLabels {
  readonly placeholder: string
  readonly insertVariable: string
  readonly searchVariables: string
  readonly noMatchingVariables: string
  readonly unresolvedPrefix: string
  readonly removeVariable: string
  readonly scopeSys: string
  readonly scopeEnv: string
  readonly scopeConversation: string
  readonly scopeNode: string
  readonly secretType: string
  readonly triggerHint: string
}

export const DEFAULT_WORKFLOW_TEMPLATE_EDITOR_LABELS: WorkflowTemplateEditorLabels = {
  placeholder: 'Type text, or / or { to insert variables…',
  insertVariable: 'Insert variable',
  searchVariables: 'Filter variables…',
  noMatchingVariables: 'No matching variables.',
  unresolvedPrefix: 'Unresolved:',
  removeVariable: 'Remove variable',
  scopeSys: 'SYS',
  scopeEnv: 'ENV',
  scopeConversation: 'CONV',
  scopeNode: 'NODE',
  secretType: 'secret',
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
  readonly showVariableSummary?: boolean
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

interface ReferencedVariableItem {
  readonly definition: WorkflowVariableDefinition
  readonly ownerLabel: string
  readonly firstStart: number
  readonly firstEnd: number
}

const TOKEN_REGEX = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g
const POPUP_ESTIMATED_WIDTH = 276
const POPUP_ESTIMATED_HEIGHT = 296
const POPUP_VIEWPORT_MARGIN = 12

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
  showVariableSummary,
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
  const selectionRafRef = useRef<number | null>(null)
  const isComposingRef = useRef(false)
  const lastSelectionRef = useRef<{ start: number; end: number }>({
    start: value.length,
    end: value.length
  })

  const [triggerMatch, setTriggerMatch] = useState<TriggerMatch | null>(null)
  const [caretCoords, setCaretCoords] = useState<{
    readonly left: number
    readonly top: number
  }>({
    left: 12,
    top: 36
  })
  const [activeIndex, setActiveIndex] = useState(0)
  const [buttonPopoverOpen, setButtonPopoverOpen] = useState(false)

  useEffect(
    () => () => {
      if (selectionRafRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(selectionRafRef.current)
        selectionRafRef.current = null
      }
    },
    []
  )

  const emitValue = useCallback(
    (next: string) => {
      if (controlledValue === undefined) {
        setUncontrolledValue(next)
      }
      onChange?.(next)
    },
    [controlledValue, onChange]
  )

  const variableEntryMap = useMemo(() => {
    const map = new Map<
      string,
      {
        readonly definition: WorkflowVariableDefinition
        readonly groupTitle: string
      }
    >()
    for (const group of variableGroups) {
      for (const variable of group.variables) {
        map.set(variable.key, {
          definition: variable,
          groupTitle: group.title
        })
      }
    }
    return map
  }, [variableGroups])

  const segments = useMemo(() => parseTemplateSegments(value), [value])

  const unresolvedKeys = useMemo(() => {
    const missing: string[] = []
    const seen = new Set<string>()
    for (const seg of segments) {
      if (seg.kind === 'var' && !variableEntryMap.has(seg.key) && !seen.has(seg.key)) {
        seen.add(seg.key)
        missing.push(seg.key)
      }
    }
    return missing
  }, [segments, variableEntryMap])

  const scopeLabelMap = useMemo<Readonly<Record<WorkflowVariableScope, string>>>(
    () => ({
      sys: labels.scopeSys,
      env: labels.scopeEnv,
      conversation: labels.scopeConversation,
      node: labels.scopeNode
    }),
    [labels.scopeSys, labels.scopeEnv, labels.scopeConversation, labels.scopeNode]
  )

  const referencedVariables = useMemo<readonly ReferencedVariableItem[]>(() => {
    const list: ReferencedVariableItem[] = []
    const seen = new Set<string>()
    for (const seg of segments) {
      if (seg.kind !== 'var' || seen.has(seg.key)) continue
      const entry = variableEntryMap.get(seg.key)
      if (!entry) continue
      seen.add(seg.key)
      const def = entry.definition
      const ownerLabel =
        def.scope === 'node'
          ? (def.nodeTitle ?? entry.groupTitle ?? def.key.split('.')[0] ?? def.scope)
          : scopeLabelMap[def.scope]
      list.push({
        definition: def,
        ownerLabel,
        firstStart: seg.start,
        firstEnd: seg.end
      })
    }
    return list
  }, [segments, variableEntryMap, scopeLabelMap])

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
    const popRect = popoverRef.current?.getBoundingClientRect()
    const measuredPopupSize =
      popRect && popRect.width > 0 && popRect.height > 0
        ? { width: popRect.width, height: popRect.height }
        : undefined
    const next = measureTextareaCaretViewportPosition(ta, caretOffset, measuredPopupSize)
    setCaretCoords((prev) =>
      Math.abs(prev.left - next.left) < 1 && Math.abs(prev.top - next.top) < 1 ? prev : next
    )
  }, [])

  const applySelectionAfterFrame = useCallback((cursor: number) => {
    lastSelectionRef.current = { start: cursor, end: cursor }
    if (typeof window === 'undefined') return
    if (selectionRafRef.current !== null) {
      window.cancelAnimationFrame(selectionRafRef.current)
    }
    selectionRafRef.current = window.requestAnimationFrame(() => {
      selectionRafRef.current = null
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

  const focusVariableOccurrence = useCallback((start: number, end: number) => {
    const ta = textareaRef.current
    if (!ta) return
    ta.focus()
    try {
      ta.setSelectionRange(start, end)
    } catch {
      // Why: Detached or disabled textareas in jsdom may reject setSelectionRange.
    }
    lastSelectionRef.current = { start, end }
  }, [])

  const removeVariableReferences = useCallback(
    (key: string) => {
      if (disabled || readOnly) return
      const next = segments
        .filter((seg) => !(seg.kind === 'var' && seg.key === key))
        .map((seg) => (seg.kind === 'text' ? seg.text : seg.raw))
        .join('')
      emitValue(next)
      textareaRef.current?.focus()
    },
    [disabled, readOnly, segments, emitValue]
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
    () => filterWorkflowVariableGroups(variableGroups, triggerMatch?.query ?? ''),
    [variableGroups, triggerMatch?.query]
  )

  const flatTriggerOptions = useMemo(
    () => flattenWorkflowVariableGroups(filteredTriggerGroups),
    [filteredTriggerGroups]
  )

  const clampedTriggerIndex =
    flatTriggerOptions.length > 0 ? Math.min(activeIndex, flatTriggerOptions.length - 1) : -1

  // Close caret-anchored autocomplete on outside pointer click and keep viewport flip aligned on scroll/resize.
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
      updateCaretPosition(triggerMatch.caret)
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('resize', handleResizeOrScroll)
    window.addEventListener('scroll', handleResizeOrScroll, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('resize', handleResizeOrScroll)
      window.removeEventListener('scroll', handleResizeOrScroll, true)
    }
  }, [triggerMatch, updateCaretPosition])

  // Re-measure actual rendered popover height/width so flipping above the caret is pixel-accurate.
  useIsomorphicLayoutEffect(() => {
    if (!triggerMatch) return
    updateCaretPosition(triggerMatch.caret)
  }, [triggerMatch, flatTriggerOptions.length, updateCaretPosition])

  useIsomorphicLayoutEffect(() => {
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
    if (isComposingRef.current || event.nativeEvent.isComposing) return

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
  const supportsAutocomplete = !disabled && !readOnly
  const hasVariableButton = showVariableButton && !disabled && !readOnly
  const effectiveShowSummary = showVariableSummary ?? multiline
  const effectivePlaceholder = placeholder ?? labels.placeholder
  const listboxId = `${idPrefix}-ac-listbox`
  const activeDescendantId =
    triggerMatch && clampedTriggerIndex >= 0
      ? `${idPrefix}-ac-opt-${clampedTriggerIndex}`
      : undefined

  const renderScopeLabel = (scope: WorkflowVariableScope): string => scopeLabelMap[scope]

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
      data-has-trigger={hasVariableButton ? '' : undefined}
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
                const def = variableEntryMap.get(seg.key)?.definition
                const isValid = Boolean(def)
                const keyIdx = seg.raw.indexOf(seg.key)
                const openPart = keyIdx >= 0 ? seg.raw.slice(0, keyIdx) : '{{'
                const bodyPart =
                  keyIdx >= 0 ? seg.raw.slice(keyIdx, keyIdx + seg.key.length) : seg.key
                const closePart = keyIdx >= 0 ? seg.raw.slice(keyIdx + seg.key.length) : '}}'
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
                    <span className={cx(!unstyled && 'kumi-wf-tpl-brace') || undefined}>
                      {openPart}
                    </span>
                    <span>{bodyPart}</span>
                    <span className={cx(!unstyled && 'kumi-wf-tpl-brace') || undefined}>
                      {closePart}
                    </span>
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
          role={supportsAutocomplete ? 'combobox' : undefined}
          aria-label={ariaLabel ?? labels.placeholder}
          aria-invalid={hasInvalid || undefined}
          aria-haspopup={supportsAutocomplete ? 'listbox' : undefined}
          aria-expanded={supportsAutocomplete ? Boolean(triggerMatch) : undefined}
          aria-controls={supportsAutocomplete && triggerMatch ? listboxId : undefined}
          aria-activedescendant={supportsAutocomplete ? activeDescendantId : undefined}
          aria-autocomplete={supportsAutocomplete ? 'list' : undefined}
          spellCheck={false}
          data-slot="input"
          className={cx(!unstyled && 'kumi-wf-tpl-input', classNames?.input) || undefined}
          onCompositionStart={() => {
            isComposingRef.current = true
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false
          }}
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

        {hasVariableButton ? (
          <div className={cx(!unstyled && 'kumi-wf-tpl-trigger-wrap') || undefined}>
            <PopoverAdapter
              open={buttonPopoverOpen}
              onOpenChange={setButtonPopoverOpen}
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
              <WorkflowVariablePickerList
                groups={variableGroups}
                open={buttonPopoverOpen}
                searchPlaceholder={labels.searchVariables}
                emptyMessage={labels.noMatchingVariables}
                ariaLabel={labels.insertVariable}
                scopeLabels={scopeLabelMap}
                searchInputRef={popoverSearchRef}
                unstyled={unstyled}
                onSelect={(variableKey) => {
                  insertVariableKey(variableKey)
                  setButtonPopoverOpen(false)
                }}
                onRequestClose={() => setButtonPopoverOpen(false)}
              />
            </PopoverAdapter>
          </div>
        ) : null}
      </div>

      {/* Referenced Variables Compact Chip Bar (human-readable Node Title / field summary) */}
      {effectiveShowSummary && referencedVariables.length > 0 ? (
        <div
          data-slot="summary"
          className={cx(!unstyled && 'kumi-wf-tpl-summary', classNames?.summary) || undefined}
        >
          {referencedVariables.map((item) => {
            const { definition: def, ownerLabel, firstStart, firstEnd } = item
            const typeTag = def.secret ? labels.secretType : def.type
            const previewVal =
              def.value !== undefined && !def.secret
                ? ` = ${formatVariablePreviewValue(def.value)}`
                : ''
            const tooltipText = `{{${def.key}}} · ${typeTag}${previewVal}`
            return (
              <span
                key={def.key}
                data-slot="summary-chip"
                data-scope={def.scope}
                data-var-key={def.key}
                title={tooltipText}
                className={cx(!unstyled && 'kumi-wf-tpl-summary-chip') || undefined}
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => focusVariableOccurrence(firstStart, firstEnd)}
                  className={cx(!unstyled && 'kumi-wf-tpl-summary-chip-btn') || undefined}
                >
                  <Braces
                    size={10}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-wf-tpl-summary-icon') || undefined}
                  />
                  <span className={cx(!unstyled && 'kumi-wf-tpl-summary-owner') || undefined}>
                    {ownerLabel}
                  </span>
                  <span className={cx(!unstyled && 'kumi-wf-tpl-summary-sep') || undefined}>/</span>
                  <span className={cx(!unstyled && 'kumi-wf-tpl-summary-name') || undefined}>
                    {def.name}
                  </span>
                </button>
                {!disabled && !readOnly ? (
                  <button
                    type="button"
                    aria-label={`${labels.removeVariable}: ${def.key}`}
                    onClick={() => removeVariableReferences(def.key)}
                    className={cx(!unstyled && 'kumi-wf-tpl-summary-rm') || undefined}
                  >
                    <X size={10} aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            )
          })}
        </div>
      ) : null}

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
                  labels.secretType,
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
  flatOptions: readonly FlattenedWorkflowVariableOption[],
  activeIndex: number,
  optIdPrefix: string,
  renderScopeLabel: (scope: WorkflowVariableScope) => string,
  secretTypeLabel: string,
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
              {v.secret ? secretTypeLabel : v.type}
            </span>
          </button>
        )
      })}
    </div>
  ))
}

function formatVariablePreviewValue(value: unknown): string {
  if (typeof value === 'string') {
    return value.length > 48 ? `"${value.slice(0, 48)}…"` : `"${value}"`
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    const json = JSON.stringify(value)
    return json.length > 48 ? `${json.slice(0, 48)}…` : json
  } catch {
    // Why: Non-serializable host values degrade safely to String(value) in hover tooltip.
    return String(value)
  }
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

  // Match `/` trigger at start or after delimiter (including `}` right after a `{{var}}` pill, excluding `//` URL schemes).
  const slashMatch = /(?:^|[\s([,:=?"'&>}])(\/([a-zA-Z0-9_.-]*))$/.exec(before)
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

function measureTextareaCaretViewportPosition(
  textarea: HTMLTextAreaElement,
  caretOffset: number,
  popupSize?: { readonly width: number; readonly height: number }
): { readonly left: number; readonly top: number } {
  const rect = textarea.getBoundingClientRect()
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768
  const popupW = popupSize?.width ?? POPUP_ESTIMATED_WIDTH
  const popupH = popupSize?.height ?? POPUP_ESTIMATED_HEIGHT
  const maxLeft = Math.max(POPUP_VIEWPORT_MARGIN, vw - popupW - POPUP_VIEWPORT_MARGIN)
  const maxTop = Math.max(POPUP_VIEWPORT_MARGIN, vh - popupH - POPUP_VIEWPORT_MARGIN)

  // Fallback safely in headless/jsdom environments without computed layout boxes.
  if (rect.width <= 0 || rect.height <= 0 || typeof document === 'undefined') {
    const rawBottom = rect.bottom || 36
    const fitsBelow = rawBottom + 4 + popupH <= vh - POPUP_VIEWPORT_MARGIN
    const rawTop = fitsBelow ? rawBottom + 4 : (rect.top || rawBottom) - popupH - 4
    return {
      left: Math.round(Math.max(POPUP_VIEWPORT_MARGIN, Math.min(rect.left || 12, maxLeft))),
      top: Math.round(Math.max(POPUP_VIEWPORT_MARGIN, Math.min(rawTop, maxTop)))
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
  mirror.style.direction = style.direction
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
  const caretTop = rect.top + markerTop - textarea.scrollTop
  const caretBottom = caretTop + lineH
  const fitsBelow = caretBottom + popupH <= vh - POPUP_VIEWPORT_MARGIN
  const rawTop = fitsBelow ? caretBottom + 4 : caretTop - popupH - 4

  return {
    left: Math.round(Math.max(POPUP_VIEWPORT_MARGIN, Math.min(rawLeft, maxLeft))),
    top: Math.round(Math.max(POPUP_VIEWPORT_MARGIN, Math.min(rawTop, maxTop)))
  }
}
