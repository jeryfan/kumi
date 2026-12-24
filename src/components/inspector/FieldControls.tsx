'use client'
// Internal field control renderers for PropertyInspector (private to src/components/inspector).
import { AlertCircle, Braces, ChevronDown, Plus, Search, X } from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject
} from 'react'
import { DropdownMenuAdapter } from '../../adapters/DropdownMenu.js'
import type { AdapterMenuItem } from '../../adapters/menuTypes.js'
import { PopoverAdapter } from '../../adapters/Popover.js'
import { SliderAdapter } from '../../adapters/Slider.js'
import { cx } from '../../utils/index.js'
import type {
  InspectorField,
  InspectorKvEntry,
  InspectorLabels,
  InspectorValues,
  InspectorVariableOption
} from './types.js'
import {
  clampInspectorNumber,
  DEFAULT_COLOR_SWATCHES,
  formatReadonlyValue,
  isValidHexColor,
  normalizeHexColor,
  readKvEntries,
  readStringArray
} from './utils.js'

export interface FieldControlProps {
  readonly controlId: string
  readonly labelId: string
  readonly describedBy?: string
  readonly field: InspectorField
  readonly value: unknown
  readonly values: InspectorValues
  readonly invalid: boolean
  readonly disabled: boolean
  readonly readOnly: boolean
  readonly modified: boolean
  readonly unstyled: boolean
  readonly labels: InspectorLabels
  readonly onChange: (nextValue: unknown) => void
  readonly onReset: () => void
  readonly onFocus: () => void
  readonly onBlur: () => void
}

export function InspectorFieldControl(props: FieldControlProps): ReactNode {
  const { field } = props
  switch (field.kind) {
    case 'text':
      return <TextControl {...props} />
    case 'textarea':
    case 'code':
      return <TextareaControl {...props} isCode={field.kind === 'code'} />
    case 'number':
      return <NumberControl {...props} />
    case 'slider':
      return <SliderControl {...props} />
    case 'boolean':
      return <BooleanControl {...props} />
    case 'select':
      return <SelectControl {...props} />
    case 'color':
      return <ColorControl {...props} />
    case 'tags':
      return <TagsControl {...props} />
    case 'kv':
      return <KvControl {...props} />
    case 'variable':
      return <VariableControl {...props} />
    case 'template':
      return <TemplateControl {...props} />
    case 'readonly':
      return <ReadonlyControl {...props} />
    case 'custom':
      return field.render
        ? field.render({
            id: props.controlId,
            labelId: props.labelId,
            describedBy: props.describedBy,
            invalid: props.invalid,
            field,
            value: props.value,
            values: props.values,
            disabled: props.disabled,
            readOnly: props.readOnly,
            modified: props.modified,
            onChange: props.onChange,
            onReset: props.onReset,
            onFocus: props.onFocus,
            onBlur: props.onBlur
          })
        : null
  }
}

function TextControl({
  controlId,
  describedBy,
  field,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  onChange,
  onFocus,
  onBlur
}: FieldControlProps): ReactNode {
  const textValue = typeof value === 'string' ? value : value === undefined ? '' : String(value)
  return (
    <input
      id={controlId}
      type="text"
      value={textValue}
      placeholder={field.placeholder}
      disabled={disabled}
      readOnly={readOnly}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      onFocus={onFocus}
      onBlur={onBlur}
      onChange={(event) => onChange(event.target.value)}
      className={cx(!unstyled && 'kumi-inspector-input') || undefined}
    />
  )
}

const CODE_INDENT = '  '

function applyCodeTabIndent(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  outdent: boolean
): {
  readonly nextValue: string
  readonly nextStart: number
  readonly nextEnd: number
} | null {
  const lineStart = value.lastIndexOf('\n', Math.max(0, selectionStart - 1)) + 1
  if (!outdent && selectionStart === selectionEnd) {
    const nextValue = `${value.slice(0, selectionStart)}${CODE_INDENT}${value.slice(selectionEnd)}`
    const nextCaret = selectionStart + CODE_INDENT.length
    return { nextValue, nextStart: nextCaret, nextEnd: nextCaret }
  }

  const block = value.slice(lineStart, selectionEnd)
  const lines = block.split('\n')

  if (!outdent) {
    const indented = lines.map((line) => `${CODE_INDENT}${line}`).join('\n')
    const nextValue = `${value.slice(0, lineStart)}${indented}${value.slice(selectionEnd)}`
    return {
      nextValue,
      nextStart: selectionStart + CODE_INDENT.length,
      nextEnd: selectionEnd + lines.length * CODE_INDENT.length
    }
  }

  let firstRemoved = 0
  let totalRemoved = 0
  const outdentedLines = lines.map((line, index) => {
    let removed = 0
    if (line.startsWith(CODE_INDENT)) {
      removed = CODE_INDENT.length
    } else if (line.startsWith('\t') || line.startsWith(' ')) {
      removed = 1
    }
    if (index === 0) firstRemoved = removed
    totalRemoved += removed
    return removed > 0 ? line.slice(removed) : line
  })
  if (totalRemoved === 0) return null

  const nextValue = `${value.slice(0, lineStart)}${outdentedLines.join('\n')}${value.slice(selectionEnd)}`
  return {
    nextValue,
    nextStart: Math.max(lineStart, selectionStart - firstRemoved),
    nextEnd: Math.max(lineStart, selectionEnd - totalRemoved)
  }
}

function TextareaControl({
  controlId,
  describedBy,
  field,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  isCode,
  onChange,
  onFocus,
  onBlur
}: FieldControlProps & { readonly isCode: boolean }): ReactNode {
  const textValue = typeof value === 'string' ? value : value === undefined ? '' : String(value)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const pendingSelectionRef = useRef<{
    readonly start: number
    readonly end: number
  } | null>(null)

  useLayoutEffect(() => {
    const pending = pendingSelectionRef.current
    const el = textareaRef.current
    if (!pending || !el) return
    pendingSelectionRef.current = null
    el.setSelectionRange(pending.start, pending.end)
  }, [textValue])

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (!isCode || disabled || readOnly) return
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return

    event.preventDefault()
    const el = event.currentTarget
    const start = el.selectionStart ?? textValue.length
    const end = el.selectionEnd ?? start
    const result = applyCodeTabIndent(textValue, start, end, event.shiftKey)
    if (!result) return
    pendingSelectionRef.current = {
      start: result.nextStart,
      end: result.nextEnd
    }
    onChange(result.nextValue)
  }

  return (
    <textarea
      ref={textareaRef}
      id={controlId}
      rows={field.rows ?? (isCode ? 4 : 3)}
      value={textValue}
      placeholder={field.placeholder}
      disabled={disabled}
      readOnly={readOnly}
      spellCheck={isCode ? false : undefined}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={isCode ? handleKeyDown : undefined}
      onChange={(event) => onChange(event.target.value)}
      className={
        cx(!unstyled && 'kumi-inspector-textarea', !unstyled && isCode && 'kumi-inspector-code') ||
        undefined
      }
    />
  )
}

function NumberControl({
  controlId,
  describedBy,
  field,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  onChange,
  onFocus,
  onBlur
}: FieldControlProps): ReactNode {
  const numericValue = typeof value === 'number' && Number.isFinite(value) ? value : 0
  const [draft, setDraft] = useState<string | null>(null)
  const [syncedValue, setSyncedValue] = useState(numericValue)
  const lastEmittedRef = useRef<number | null>(null)

  // Reset local draft immediately if external value changed (e.g. Undo or Reset while focused).
  if (!Object.is(syncedValue, numericValue)) {
    setSyncedValue(numericValue)
    if (lastEmittedRef.current !== numericValue) {
      setDraft(null)
    }
    lastEmittedRef.current = null
  }

  const displayValue = draft ?? String(numericValue)

  const emitIfChanged = (candidate: number) => {
    const clamped = clampInspectorNumber(candidate, {
      min: field.min,
      max: field.max,
      step: field.step
    })
    if (!Object.is(clamped, numericValue)) {
      lastEmittedRef.current = clamped
      onChange(clamped)
    }
  }

  const commitText = (rawText: string) => {
    const trimmed = rawText.trim()
    if (trimmed !== '') {
      const parsed = Number(trimmed)
      if (Number.isFinite(parsed)) {
        emitIfChanged(parsed)
      }
    }
    setDraft(null)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled || readOnly) return
    if (event.key === 'Enter') {
      if (draft !== null) commitText(draft)
    } else if (event.key === 'Escape') {
      if (draft !== null) {
        event.stopPropagation()
        setDraft(null)
      }
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const step = field.step ?? 1
      const mult = event.shiftKey ? 10 : 1
      const dir = event.key === 'ArrowUp' ? 1 : -1
      const base = draft !== null && Number.isFinite(Number(draft)) ? Number(draft) : numericValue
      const next = clampInspectorNumber(base + dir * step * mult, {
        min: field.min,
        max: field.max,
        step
      })
      setDraft(String(next))
      emitIfChanged(next)
    }
  }

  return (
    <div className={cx(!unstyled && 'kumi-inspector-number-wrap') || undefined}>
      <input
        id={controlId}
        type="text"
        role="spinbutton"
        inputMode="decimal"
        value={displayValue}
        aria-valuenow={numericValue}
        aria-valuemin={field.min}
        aria-valuemax={field.max}
        placeholder={field.placeholder}
        disabled={disabled}
        readOnly={readOnly}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onFocus={() => {
          setDraft(String(numericValue))
          onFocus()
        }}
        onBlur={() => {
          if (draft !== null) commitText(draft)
          onBlur()
        }}
        onChange={(event) => {
          const nextRaw = event.target.value
          setDraft(nextRaw)
          const trimmed = nextRaw.trim()
          // Allow partial numeric typing (-, ., 1e-) without clobbering user input.
          if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') return
          if (/[eE][+-]?$/.test(trimmed)) return
          const parsed = Number(trimmed)
          if (!Number.isFinite(parsed)) return
          const withinMin = field.min === undefined || parsed >= field.min
          const withinMax = field.max === undefined || parsed <= field.max
          if (withinMin && withinMax) {
            emitIfChanged(parsed)
          }
        }}
        onKeyDown={handleKeyDown}
        className={
          cx(
            !unstyled && 'kumi-inspector-input',
            !unstyled && 'kumi-inspector-number-input',
            !unstyled && Boolean(field.unit) && 'kumi-inspector-number-has-unit'
          ) || undefined
        }
      />
      {field.unit ? (
        <span className={cx(!unstyled && 'kumi-inspector-unit') || undefined} aria-hidden="true">
          {field.unit}
        </span>
      ) : null}
    </div>
  )
}

function SliderControl({
  controlId,
  labelId,
  describedBy,
  field,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  onChange,
  onFocus,
  onBlur
}: FieldControlProps): ReactNode {
  const min = field.min ?? 0
  const max = field.max ?? 100
  const step = field.step ?? 1
  const numericValue = typeof value === 'number' && Number.isFinite(value) ? value : min
  const clamped = clampInspectorNumber(numericValue, { min, max, step })
  const formatted = field.formatValue
    ? field.formatValue(clamped)
    : `${clamped}${field.unit ? ` ${field.unit}` : ''}`
  const pointerActiveRef = useRef(false)

  return (
    <div className={cx(!unstyled && 'kumi-inspector-slider-wrap') || undefined}>
      <SliderAdapter
        id={controlId}
        min={min}
        max={max}
        step={step}
        value={clamped}
        disabled={disabled || readOnly}
        invalid={invalid}
        ariaLabelledBy={labelId}
        ariaDescribedBy={describedBy}
        ariaValueText={formatted}
        unstyled={unstyled}
        onPointerDown={() => {
          if (disabled || readOnly) return
          pointerActiveRef.current = true
          onFocus()
        }}
        onPointerUp={() => {
          if (!pointerActiveRef.current) return
          pointerActiveRef.current = false
          onBlur()
        }}
        onFocus={() => {
          if (!pointerActiveRef.current) onFocus()
        }}
        onBlur={() => {
          if (!pointerActiveRef.current) onBlur()
        }}
        onValueChange={(parsed) => {
          const next = clampInspectorNumber(parsed, { min, max, step })
          if (!Object.is(next, clamped)) onChange(next)
        }}
      />
      <span
        aria-hidden="true"
        className={cx(!unstyled && 'kumi-inspector-slider-readout') || undefined}
      >
        {formatted}
      </span>
    </div>
  )
}

function BooleanControl({
  controlId,
  describedBy,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  onChange
}: FieldControlProps): ReactNode {
  const checked = value === true
  const isLocked = disabled || readOnly
  return (
    <button
      id={controlId}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-invalid={invalid || undefined}
      aria-readonly={readOnly && !disabled ? 'true' : undefined}
      aria-describedby={describedBy}
      disabled={disabled}
      data-checked={checked ? 'true' : 'false'}
      data-readonly={readOnly ? 'true' : undefined}
      onClick={() => {
        if (!isLocked) onChange(!checked)
      }}
      className={cx(!unstyled && 'kumi-inspector-switch') || undefined}
    >
      <span className={cx(!unstyled && 'kumi-inspector-switch-thumb') || undefined} />
    </button>
  )
}

function SelectControl({
  controlId,
  describedBy,
  field,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  labels,
  onChange
}: FieldControlProps): ReactNode {
  const current = typeof value === 'string' ? value : ''
  const options = field.options ?? []
  const activeOption = options.find((opt) => opt.value === current)
  const displayLabel = activeOption?.label ?? (current || labels.selectPlaceholder)
  const isLocked = disabled || readOnly

  const menuItems: readonly AdapterMenuItem[] = options.map((opt) => ({
    type: 'item',
    id: opt.value,
    label: opt.label,
    shortcut: opt.description,
    active: opt.value === current,
    disabled: opt.disabled,
    onSelect: () => {
      if (!isLocked && opt.value !== current) {
        onChange(opt.value)
      }
    }
  }))

  return (
    <DropdownMenuAdapter
      items={menuItems}
      disabled={isLocked}
      side="bottom"
      align="start"
      sideOffset={4}
      unstyled={unstyled}
      ariaLabel={field.label}
      popupClassName={cx(!unstyled && 'kumi-inspector-select-popup') || undefined}
      trigger={
        <button
          id={controlId}
          type="button"
          disabled={isLocked}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          data-placeholder={!activeOption && !current ? 'true' : undefined}
          className={cx(!unstyled && 'kumi-inspector-select-trigger') || undefined}
        >
          <span className={cx(!unstyled && 'kumi-inspector-select-value') || undefined}>
            {displayLabel}
          </span>
          <ChevronDown
            size={13}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-inspector-select-chevron') || undefined}
          />
        </button>
      }
    />
  )
}

function ColorControl({
  controlId,
  describedBy,
  field,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  labels,
  onChange,
  onFocus,
  onBlur
}: FieldControlProps): ReactNode {
  const rawColor = typeof value === 'string' ? value : ''
  const validHex = isValidHexColor(rawColor)
  const pickerHex = normalizeHexColor(rawColor)
  const swatches = field.swatches ?? DEFAULT_COLOR_SWATCHES
  const isLocked = disabled || readOnly
  const uniqueSwatches = swatches.filter((hex, idx) => swatches.indexOf(hex) === idx)

  return (
    <div className={cx(!unstyled && 'kumi-inspector-color-wrap') || undefined}>
      <div className={cx(!unstyled && 'kumi-inspector-color-row') || undefined}>
        <label
          data-disabled={isLocked ? 'true' : undefined}
          className={cx(!unstyled && 'kumi-inspector-color-swatch-box') || undefined}
        >
          <span
            className={cx(!unstyled && 'kumi-inspector-color-preview') || undefined}
            style={{ backgroundColor: validHex ? rawColor : pickerHex }}
          />
          <input
            type="color"
            value={pickerHex}
            disabled={isLocked}
            aria-label={labels.colorPickerLabel(field.label)}
            onFocus={onFocus}
            onBlur={onBlur}
            onChange={(event) => onChange(event.target.value)}
            className={cx(!unstyled && 'kumi-inspector-color-native') || undefined}
          />
        </label>
        <input
          id={controlId}
          type="text"
          value={rawColor}
          placeholder={field.placeholder ?? '#4b718a'}
          disabled={disabled}
          readOnly={readOnly}
          spellCheck={false}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onFocus={onFocus}
          onBlur={onBlur}
          onChange={(event) => onChange(event.target.value)}
          className={
            cx(!unstyled && 'kumi-inspector-input', !unstyled && 'kumi-inspector-color-text') ||
            undefined
          }
        />
      </div>
      {uniqueSwatches.length > 0 && !isLocked ? (
        <div className={cx(!unstyled && 'kumi-inspector-swatches') || undefined}>
          {uniqueSwatches.map((hex) => {
            const normalizedHex = normalizeHexColor(hex, hex)
            const isSelected = validHex && normalizeHexColor(rawColor, '') === normalizedHex
            return (
              <button
                key={hex}
                type="button"
                aria-label={hex}
                aria-pressed={isSelected}
                data-selected={isSelected ? 'true' : undefined}
                onClick={() => {
                  if (!isSelected) onChange(hex)
                }}
                style={{ backgroundColor: hex }}
                className={cx(!unstyled && 'kumi-inspector-swatch-btn') || undefined}
              />
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

function TagsControl({
  controlId,
  labelId,
  describedBy,
  field,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  labels,
  onChange,
  onFocus,
  onBlur
}: FieldControlProps): ReactNode {
  const tags = readStringArray(value)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const isLocked = disabled || readOnly

  const commitTokens = (raw: string) => {
    const parts = raw
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
    if (parts.length === 0) {
      setDraft('')
      return
    }
    const next = [...tags]
    let changed = false
    for (const part of parts) {
      if (!next.includes(part)) {
        next.push(part)
        changed = true
      }
    }
    if (changed) onChange(next)
    setDraft('')
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isLocked) return
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      commitTokens(draft)
    } else if (event.key === 'Backspace' && draft === '' && tags.length > 0) {
      event.preventDefault()
      onChange(tags.slice(0, -1))
    }
  }

  return (
    <div
      role={isLocked ? 'group' : undefined}
      aria-labelledby={isLocked ? labelId : undefined}
      aria-describedby={isLocked ? describedBy : undefined}
      data-invalid={invalid ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      data-readonly={readOnly ? 'true' : undefined}
      onClick={(event) => {
        if (!isLocked && event.target === event.currentTarget) {
          inputRef.current?.focus()
        }
      }}
      className={cx(!unstyled && 'kumi-inspector-tags') || undefined}
    >
      {tags.map((tag, index) => (
        <span
          key={`${tag}-${index}`}
          className={cx(!unstyled && 'kumi-inspector-tag') || undefined}
        >
          <span className={cx(!unstyled && 'kumi-inspector-tag-text') || undefined}>{tag}</span>
          {!isLocked ? (
            <button
              type="button"
              aria-label={labels.removeTag(tag)}
              onClick={() => {
                onChange(tags.filter((_, idx) => idx !== index))
                inputRef.current?.focus()
              }}
              className={cx(!unstyled && 'kumi-inspector-tag-remove') || undefined}
            >
              <X size={11} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      ))}
      {!isLocked ? (
        <input
          ref={inputRef}
          id={controlId}
          type="text"
          value={draft}
          placeholder={field.placeholder ?? labels.addTagPlaceholder}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onFocus={onFocus}
          onBlur={() => {
            if (draft.trim()) commitTokens(draft)
            onBlur()
          }}
          onChange={(event) => {
            const nextVal = event.target.value
            if (nextVal.includes(',')) {
              const segments = nextVal.split(',')
              const trailing = segments.pop() ?? ''
              commitTokens(segments.join(','))
              setDraft(trailing)
            } else {
              setDraft(nextVal)
            }
          }}
          onKeyDown={handleKeyDown}
          className={cx(!unstyled && 'kumi-inspector-tags-input') || undefined}
        />
      ) : null}
    </div>
  )
}

function KvControl({
  labelId,
  describedBy,
  field,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  labels,
  onChange,
  onFocus,
  onBlur
}: FieldControlProps): ReactNode {
  const entries = readKvEntries(value)
  const isLocked = disabled || readOnly
  const groupRef = useRef<HTMLDivElement | null>(null)
  const addBtnRef = useRef<HTMLButtonElement | null>(null)
  const nextRowIdRef = useRef(0)
  const rowIdsRef = useRef<number[]>([])

  // Reconcile stable row IDs with current entries length without mutating existing IDs.
  while (rowIdsRef.current.length < entries.length) {
    rowIdsRef.current.push(nextRowIdRef.current)
    nextRowIdRef.current += 1
  }
  if (rowIdsRef.current.length > entries.length) {
    rowIdsRef.current.length = entries.length
  }

  const updateEntry = (index: number, patch: Partial<InspectorKvEntry>) => {
    const next = entries.map((entry, idx) => (idx === index ? { ...entry, ...patch } : entry))
    onChange(next)
  }

  const handleRemove = (index: number) => {
    rowIdsRef.current.splice(index, 1)
    const next = entries.filter((_, idx) => idx !== index)
    onChange(next)
    queueMicrotask(() => {
      const inputs = groupRef.current?.querySelectorAll<HTMLInputElement>(
        'input[data-kv-key="true"]'
      )
      if (inputs && inputs.length > 0) {
        const targetIndex = Math.min(index, inputs.length - 1)
        inputs[targetIndex]?.focus()
      } else {
        addBtnRef.current?.focus()
      }
    })
  }

  const handleAdd = () => {
    rowIdsRef.current.push(nextRowIdRef.current)
    nextRowIdRef.current += 1
    onChange([...entries, { key: '', value: '' }])
  }

  return (
    <div
      ref={groupRef}
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      className={cx(!unstyled && 'kumi-inspector-kv') || undefined}
    >
      {entries.map((entry, index) => (
        <div
          key={rowIdsRef.current[index] ?? index}
          className={cx(!unstyled && 'kumi-inspector-kv-row') || undefined}
        >
          <input
            type="text"
            data-kv-key="true"
            value={entry.key}
            placeholder={field.keyPlaceholder ?? labels.keyPlaceholder}
            disabled={disabled}
            readOnly={readOnly}
            spellCheck={false}
            aria-label={labels.kvKeyLabel(field.label, index)}
            aria-invalid={invalid || undefined}
            onFocus={onFocus}
            onBlur={onBlur}
            onChange={(event) => updateEntry(index, { key: event.target.value })}
            className={
              cx(!unstyled && 'kumi-inspector-input', !unstyled && 'kumi-inspector-kv-key') ||
              undefined
            }
          />
          <input
            type="text"
            value={entry.value}
            placeholder={field.valuePlaceholder ?? labels.valuePlaceholder}
            disabled={disabled}
            readOnly={readOnly}
            spellCheck={false}
            aria-label={labels.kvValueLabel(field.label, index)}
            aria-invalid={invalid || undefined}
            onFocus={onFocus}
            onBlur={onBlur}
            onChange={(event) => updateEntry(index, { value: event.target.value })}
            className={
              cx(!unstyled && 'kumi-inspector-input', !unstyled && 'kumi-inspector-kv-value') ||
              undefined
            }
          />
          {!isLocked ? (
            <button
              type="button"
              aria-label={labels.removeKvPair(index)}
              onClick={() => handleRemove(index)}
              className={cx(!unstyled && 'kumi-inspector-kv-remove') || undefined}
            >
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ))}
      {!isLocked ? (
        <button
          ref={addBtnRef}
          type="button"
          onClick={handleAdd}
          className={cx(!unstyled && 'kumi-inspector-kv-add') || undefined}
        >
          <Plus size={12} aria-hidden="true" />
          <span>{labels.addKvPair}</span>
        </button>
      ) : null}
    </div>
  )
}

function ReadonlyControl({
  controlId,
  labelId,
  describedBy,
  field,
  value,
  unstyled
}: FieldControlProps): ReactNode {
  const formatted = field.formatValue ? field.formatValue(value) : formatReadonlyValue(value)
  return (
    <span
      id={controlId}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      className={cx(!unstyled && 'kumi-inspector-readonly') || undefined}
    >
      {formatted}
    </span>
  )
}

const TEMPLATE_TOKEN_PATTERN = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g

function extractTemplateKeys(text: string): readonly string[] {
  if (!text.includes('{{')) return []
  const keys: string[] = []
  const seen = new Set<string>()
  const regex = new RegExp(TEMPLATE_TOKEN_PATTERN.source, 'g')
  let match = regex.exec(text)
  while (match !== null) {
    const key = match[1]?.trim()
    if (key && !seen.has(key)) {
      seen.add(key)
      keys.push(key)
    }
    match = regex.exec(text)
  }
  return keys
}

interface VariablePickerPopoverProps {
  readonly trigger: ReactElement
  readonly variables: readonly InspectorVariableOption[]
  readonly selectedKey?: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onSelect: (variable: InspectorVariableOption) => void
  readonly finalFocus?: RefObject<HTMLElement | null>
  readonly labels: InspectorLabels
  readonly unstyled: boolean
  readonly ariaLabel: string
}

function VariablePickerPopover({
  trigger,
  variables,
  selectedKey,
  open,
  onOpenChange,
  onSelect,
  finalFocus,
  labels,
  unstyled,
  ariaLabel
}: VariablePickerPopoverProps): ReactNode {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const listboxId = useId()

  const handleOpenChange = (nextOpen: boolean): void => {
    if (!nextOpen) {
      setQuery('')
      setActiveIndex(0)
    }
    onOpenChange(nextOpen)
  }

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return variables
    return variables.filter((item) => {
      const hay =
        `${item.group ?? ''} ${item.name} ${item.key} ${item.valueType ?? ''} ${item.description ?? ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [variables, query])

  const grouped = useMemo(() => {
    const map = new Map<
      string,
      Array<{
        readonly option: InspectorVariableOption
        readonly flatIndex: number
      }>
    >()
    filtered.forEach((option, flatIndex) => {
      const groupName = option.group ?? 'Variables'
      const bucket = map.get(groupName) ?? []
      bucket.push({ option, flatIndex })
      map.set(groupName, bucket)
    })
    return Array.from(map.entries())
  }, [filtered])

  const clampedIndex = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : -1
  const activeOptionId = clampedIndex >= 0 ? `${listboxId}-opt-${clampedIndex}` : undefined

  useEffect(() => {
    if (!open || clampedIndex < 0) return
    const activeEl = listRef.current?.querySelector<HTMLElement>('[data-active]')
    activeEl?.scrollIntoView?.({ block: 'nearest' })
  }, [open, clampedIndex])

  return (
    <PopoverAdapter
      trigger={trigger}
      open={open}
      onOpenChange={handleOpenChange}
      side="bottom"
      align="start"
      sideOffset={5}
      finalFocus={finalFocus}
      unstyled={unstyled}
      ariaLabel={ariaLabel}
      popupClassName={cx(!unstyled && 'kumi-inspector-var-popover') || undefined}
    >
      <div className={cx(!unstyled && 'kumi-inspector-var-popover-inner') || undefined}>
        <div className={cx(!unstyled && 'kumi-inspector-var-search') || undefined}>
          <Search
            size={12}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-inspector-var-search-icon') || undefined}
          />
          <input
            ref={searchInputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            aria-autocomplete="list"
            value={query}
            placeholder={labels.searchVariables}
            aria-label={labels.searchVariables}
            className={cx(!unstyled && 'kumi-inspector-var-search-input') || undefined}
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                if (filtered.length > 0) setActiveIndex((prev) => (prev + 1) % filtered.length)
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                if (filtered.length > 0) {
                  setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length)
                }
              } else if (event.key === 'Home') {
                event.preventDefault()
                setActiveIndex(0)
              } else if (event.key === 'End') {
                event.preventDefault()
                if (filtered.length > 0) setActiveIndex(filtered.length - 1)
              } else if (event.key === 'Enter') {
                event.preventDefault()
                const picked = clampedIndex >= 0 ? filtered[clampedIndex] : undefined
                if (picked) {
                  onSelect(picked)
                  handleOpenChange(false)
                }
              } else if (event.key === 'Escape') {
                event.stopPropagation()
                if (query) {
                  setQuery('')
                  setActiveIndex(0)
                } else {
                  handleOpenChange(false)
                }
              }
            }}
          />
        </div>

        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={cx(!unstyled && 'kumi-inspector-var-list') || undefined}
        >
          {grouped.length === 0 ? (
            <div className={cx(!unstyled && 'kumi-inspector-var-empty') || undefined}>
              {labels.noVariables}
            </div>
          ) : (
            grouped.map(([groupName, items]) => (
              <div
                key={groupName}
                className={cx(!unstyled && 'kumi-inspector-var-group') || undefined}
              >
                <div className={cx(!unstyled && 'kumi-inspector-var-group-title') || undefined}>
                  {groupName}
                </div>
                {items.map(({ option, flatIndex }) => {
                  const isActive = flatIndex === clampedIndex
                  const isSelected = selectedKey === option.key
                  return (
                    <button
                      key={option.key}
                      id={`${listboxId}-opt-${flatIndex}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={isSelected}
                      data-active={isActive ? '' : undefined}
                      data-selected={isSelected ? '' : undefined}
                      className={cx(!unstyled && 'kumi-inspector-var-item') || undefined}
                      onMouseEnter={() => setActiveIndex(flatIndex)}
                      onClick={() => {
                        onSelect(option)
                        handleOpenChange(false)
                      }}
                    >
                      <Braces
                        size={11.5}
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-inspector-var-brace') || undefined}
                      />
                      <span className={cx(!unstyled && 'kumi-inspector-var-name') || undefined}>
                        {option.name}
                      </span>
                      {option.valueType ? (
                        <span className={cx(!unstyled && 'kumi-inspector-var-type') || undefined}>
                          {option.valueType.toUpperCase()}
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </PopoverAdapter>
  )
}

function VariableControl({
  controlId,
  labelId,
  describedBy,
  field,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  labels,
  onChange,
  onFocus,
  onBlur
}: FieldControlProps): ReactNode {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const variables = field.variables ?? []
  const rawKey = typeof value === 'string' ? value.trim() : ''
  const selectedVar = variables.find((v) => v.key === rawKey)
  const isUnresolved = rawKey.length > 0 && field.variables !== undefined && !selectedVar
  const isLocked = disabled || readOnly

  useEffect(() => {
    if (isLocked && open) {
      setOpen(false)
      onBlur()
    }
  }, [isLocked, open, onBlur])

  return (
    <div className={cx(!unstyled && 'kumi-inspector-var-control') || undefined}>
      <VariablePickerPopover
        open={open && !isLocked}
        onOpenChange={(nextOpen) => {
          if (isLocked) return
          setOpen(nextOpen)
          if (nextOpen) onFocus()
          else onBlur()
        }}
        variables={variables}
        selectedKey={rawKey}
        labels={labels}
        unstyled={unstyled}
        ariaLabel={field.label}
        onSelect={(option) => onChange(option.key)}
        trigger={
          <button
            ref={triggerRef}
            id={controlId}
            type="button"
            disabled={isLocked}
            aria-labelledby={labelId}
            aria-describedby={describedBy}
            aria-invalid={invalid || isUnresolved || undefined}
            data-unresolved={isUnresolved ? '' : undefined}
            title={isUnresolved ? labels.unresolvedVariable : undefined}
            className={
              cx(
                !unstyled && 'kumi-inspector-select-trigger',
                !unstyled && 'kumi-inspector-var-trigger'
              ) || undefined
            }
          >
            {rawKey ? (
              <span className={cx(!unstyled && 'kumi-inspector-var-pill-inline') || undefined}>
                {isUnresolved ? (
                  <AlertCircle
                    size={11}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-inspector-var-unresolved-icon') || undefined}
                  />
                ) : (
                  <Braces
                    size={11}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-inspector-var-brace') || undefined}
                  />
                )}
                <span className={cx(!unstyled && 'kumi-inspector-var-pill-text') || undefined}>
                  {selectedVar?.group ? `${selectedVar.group} / ${selectedVar.name}` : rawKey}
                </span>
                {selectedVar?.valueType ? (
                  <span className={cx(!unstyled && 'kumi-inspector-var-type') || undefined}>
                    {selectedVar.valueType.toUpperCase()}
                  </span>
                ) : null}
              </span>
            ) : (
              <span className={cx(!unstyled && 'kumi-inspector-select-placeholder') || undefined}>
                {field.placeholder ?? labels.variablePlaceholder}
              </span>
            )}
            <ChevronDown
              size={13}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-inspector-select-caret') || undefined}
            />
          </button>
        }
      />
      {rawKey && !isLocked ? (
        <button
          type="button"
          aria-label={labels.clearVariable}
          title={labels.clearVariable}
          className={cx(!unstyled && 'kumi-inspector-var-clear-btn') || undefined}
          onClick={() => {
            onChange('')
            triggerRef.current?.focus()
          }}
        >
          <X size={12} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

function TemplateControl({
  controlId,
  describedBy,
  field,
  value,
  invalid,
  disabled,
  readOnly,
  unstyled,
  labels,
  onChange,
  onFocus,
  onBlur
}: FieldControlProps): ReactNode {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const slashTriggerPosRef = useRef<number | null>(null)
  const focusFrameRef = useRef<number | null>(null)
  const variables = field.variables ?? []
  const textValue = typeof value === 'string' ? value : value === undefined ? '' : String(value)
  const isLocked = disabled || readOnly

  useEffect(
    () => () => {
      if (focusFrameRef.current !== null) {
        window.cancelAnimationFrame(focusFrameRef.current)
      }
    },
    []
  )

  const varByKey = useMemo(() => {
    const map = new Map<string, InspectorVariableOption>()
    for (const v of variables) map.set(v.key, v)
    return map
  }, [variables])

  const referencedKeys = useMemo(() => extractTemplateKeys(textValue), [textValue])

  const insertVariableToken = (option: InspectorVariableOption): void => {
    const el = textareaRef.current
    const token = `{{${option.key}}}`
    const slashPos = slashTriggerPosRef.current
    slashTriggerPosRef.current = null

    if (el) {
      const start =
        slashPos !== null && textValue[slashPos] === '/'
          ? slashPos
          : (el.selectionStart ?? textValue.length)
      const end =
        slashPos !== null && textValue[slashPos] === '/'
          ? slashPos + 1
          : (el.selectionEnd ?? textValue.length)
      const next = `${textValue.slice(0, start)}${token}${textValue.slice(end)}`
      onChange(next)
      const nextCursor = start + token.length
      if (focusFrameRef.current !== null) {
        window.cancelAnimationFrame(focusFrameRef.current)
      }
      focusFrameRef.current = window.requestAnimationFrame(() => {
        focusFrameRef.current = null
        el.focus()
        el.setSelectionRange(nextCursor, nextCursor)
      })
      return
    }
    onChange(textValue ? `${textValue} ${token}` : token)
  }

  return (
    <div className={cx(!unstyled && 'kumi-inspector-template') || undefined}>
      {!isLocked && variables.length > 0 ? (
        <div className={cx(!unstyled && 'kumi-inspector-template-bar') || undefined}>
          <VariablePickerPopover
            open={pickerOpen}
            onOpenChange={(nextOpen) => {
              setPickerOpen(nextOpen)
              if (!nextOpen) slashTriggerPosRef.current = null
            }}
            variables={variables}
            finalFocus={textareaRef}
            labels={labels}
            unstyled={unstyled}
            ariaLabel={labels.insertVariable}
            onSelect={insertVariableToken}
            trigger={
              <button
                type="button"
                className={cx(!unstyled && 'kumi-inspector-template-insert-btn') || undefined}
              >
                <Braces size={11.5} aria-hidden="true" />
                <span>{labels.insertVariable}</span>
              </button>
            }
          />
          <span className={cx(!unstyled && 'kumi-inspector-template-hint') || undefined}>
            {labels.templateSlashHint}
          </span>
        </div>
      ) : null}

      <textarea
        ref={textareaRef}
        id={controlId}
        rows={field.rows ?? 4}
        value={textValue}
        placeholder={field.placeholder}
        disabled={disabled}
        readOnly={readOnly}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onFocus={onFocus}
        onBlur={onBlur}
        onChange={(event) => {
          const next = event.target.value
          const caret = event.target.selectionStart ?? next.length
          const nativeEvt = event.nativeEvent
          const isInteractiveSlashInsert =
            typeof InputEvent !== 'undefined' && nativeEvt instanceof InputEvent
              ? nativeEvt.inputType === 'insertText' && nativeEvt.data === '/'
              : next.length === textValue.length + 1 && caret > 0 && next[caret - 1] === '/'
          onChange(next)
          if (
            !isLocked &&
            variables.length > 0 &&
            isInteractiveSlashInsert &&
            caret > 0 &&
            next[caret - 1] === '/'
          ) {
            const prevChar = caret >= 2 ? next[caret - 2] : ''
            if (prevChar === '' || /\s/.test(prevChar)) {
              slashTriggerPosRef.current = caret - 1
              setPickerOpen(true)
            }
          }
        }}
        className={
          cx(!unstyled && 'kumi-inspector-textarea', !unstyled && 'kumi-inspector-code') ||
          undefined
        }
      />

      {referencedKeys.length > 0 ? (
        <div className={cx(!unstyled && 'kumi-inspector-template-chips') || undefined}>
          {referencedKeys.map((key) => {
            const resolved = varByKey.get(key)
            const isUnknown = field.variables !== undefined && !resolved
            return (
              <span
                key={key}
                data-unresolved={isUnknown ? '' : undefined}
                title={isUnknown ? labels.unresolvedVariable : (resolved?.description ?? key)}
                className={cx(!unstyled && 'kumi-inspector-template-chip') || undefined}
              >
                {isUnknown ? (
                  <AlertCircle size={10.5} aria-hidden="true" />
                ) : (
                  <Braces size={10.5} aria-hidden="true" />
                )}
                <span>{resolved?.group ? `${resolved.group}.${resolved.name}` : key}</span>
              </span>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
