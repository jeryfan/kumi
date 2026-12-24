// Structured right-side Node Configuration & Single-Step Last Run panel opening immediately on node click.
import {
  WorkflowRunPanel,
  type CanvasNode,
  type WorkflowRunInputField,
  type WorkflowRunRecord,
  type WorkflowVariableGroup,
  type WorkflowVariableValueType
} from '@jeryfan/kumi/canvas'
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import { Braces, ChevronDown, Play, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BLOCK_ACCENT_COLORS, getBlockIcon, getWorkflowNodeOutputsSchema } from './nodeRegistry.js'
import { useDismissibleLayer } from './StudioOverlays.js'
import {
  AVAILABLE_DATASETS,
  AVAILABLE_MODELS,
  CONDITION_OPERATORS,
  type AggregatorNodeData,
  type ClassifierNodeData,
  type CodeNodeData,
  type ConditionOperator,
  type EndNodeData,
  type HttpNodeData,
  type IfElseCase,
  type IfElseNodeData,
  type KnowledgeNodeData,
  type LlmNodeData,
  type LlmPromptMessage,
  type StartFieldType,
  type StartNodeData,
  type TemplateNodeData
} from './types.js'

export interface NodeConfigPanelProps {
  readonly node: CanvasNode
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly activeTab: 'settings' | 'last-run'
  readonly onActiveTabChange: (tab: 'settings' | 'last-run') => void
  readonly lastRun: WorkflowRunRecord | null
  readonly singleStepInputFields: readonly WorkflowRunInputField[]
  readonly onUpdateTitle: (title: string) => void
  readonly onUpdateDescription: (description: string) => void
  readonly onUpdateData: (nextData: unknown) => void
  readonly onRunStep: (inputs?: Record<string, unknown>) => void
  readonly onStopStep: () => void
  readonly onClearLastRun: () => void
  readonly onFocusNode: (nodeId: string) => void
  readonly onClose: () => void
}

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
}

function resolveBlockAccent(nodeType: string): string {
  const entries = Object.entries(BLOCK_ACCENT_COLORS)
  const found = entries.find(([key]) => key === nodeType)
  return found ? found[1] : '#2970FF'
}

function renderJsonPayload(payload: unknown): ReactNode {
  if (typeof payload === 'object' && payload !== null) {
    return (
      <JsonViewer
        value={payload}
        toolbar={false}
        defaultExpandDepth={2}
        className="max-h-52 border-0"
      />
    )
  }
  return (
    <pre className="m-0 overflow-auto bg-kumi-surface-subtle p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-kumi-fg">
      <code>{typeof payload === 'string' ? payload : String(payload ?? '')}</code>
    </pre>
  )
}

function SelectOptionsInput({
  options,
  onCommit
}: {
  readonly options: readonly string[]
  readonly onCommit: (next: readonly string[]) => void
}): ReactNode {
  const serialized = options.join(', ')
  const [draft, setDraft] = useState(serialized)
  const focusedRef = useRef(false)

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(serialized)
    }
  }, [serialized])

  const commitDraft = (raw: string) => {
    const parsed = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    onCommit(parsed)
    setDraft(parsed.join(', '))
  }

  return (
    <input
      type="text"
      value={draft}
      placeholder="Options (comma-separated)"
      onFocus={() => {
        focusedRef.current = true
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        focusedRef.current = false
        commitDraft(draft)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commitDraft(draft)
        }
      }}
      className="h-6.5 w-full rounded border border-kumi-border bg-kumi-surface px-2 text-[11px] text-kumi-fg outline-none focus:border-kumi-ring"
    />
  )
}

function ClampedNumberInput({
  value,
  min,
  max,
  step = 1,
  fallback,
  ariaLabel,
  className,
  onCommit
}: {
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step?: number
  readonly fallback: number
  readonly ariaLabel?: string
  readonly className: string
  readonly onCommit: (next: number) => void
}): ReactNode {
  const [draft, setDraft] = useState(String(value))
  const focusedRef = useRef(false)

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(String(value))
    }
  }, [value])

  const commit = (raw: string) => {
    const parsed = Number(raw.trim())
    const next = Number.isFinite(parsed)
      ? Math.min(max, Math.max(min, Math.round(parsed)))
      : fallback
    onCommit(next)
    setDraft(String(next))
  }

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft}
      aria-label={ariaLabel}
      onFocus={() => {
        focusedRef.current = true
      }}
      onChange={(e) => {
        const nextRaw = e.target.value
        setDraft(nextRaw)
        const parsed = Number(nextRaw.trim())
        if (nextRaw.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max) {
          onCommit(Math.round(parsed))
        }
      }}
      onBlur={() => {
        focusedRef.current = false
        commit(draft)
      }}
      className={className}
    />
  )
}

function VarSelectField({
  value,
  groups,
  placeholder = 'Select variable…',
  onChange
}: {
  readonly value: string
  readonly groups: readonly WorkflowVariableGroup[]
  readonly placeholder?: string
  readonly onChange: (nextKey: string) => void
}): ReactNode {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const containerRef = useRef<HTMLDivElement | null>(null)
  useDismissibleLayer(containerRef, open, () => setOpen(false))

  const allVars = groups.flatMap((g) => g.variables.map((v) => ({ group: g.title, v })))
  const selected = allVars.find((entry) => entry.v.key === value)
  const filteredGroups = groups
    .map((g) => ({
      ...g,
      variables: g.variables.filter((v) => {
        if (!query.trim()) return true
        const q = query.trim().toLowerCase()
        return `${g.title} ${v.name} ${v.key} ${v.type}`.toLowerCase().includes(q)
      })
    }))
    .filter((g) => g.variables.length > 0)

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-7.5 w-full items-center justify-between gap-1.5 rounded-md border border-kumi-border bg-kumi-surface px-2 text-left text-[11.5px] transition-colors hover:border-kumi-border-strong"
      >
        {selected ? (
          <span className="inline-flex min-w-0 items-center gap-1 font-mono text-[11px]">
            <Braces size={11} className="shrink-0 text-kumi-ring" />
            <span className="truncate text-kumi-fg-muted">{selected.group} /</span>
            <span className="truncate font-semibold text-kumi-ring">{selected.v.name}</span>
          </span>
        ) : value ? (
          <span className="truncate font-mono text-[11px] text-kumi-danger">{value}</span>
        ) : (
          <span className="truncate text-kumi-fg-muted">{placeholder}</span>
        )}
        <ChevronDown size={12} className="shrink-0 text-kumi-fg-muted" />
      </button>

      {open ? (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-lg border border-kumi-border bg-kumi-surface shadow-lg">
          <div className="border-b border-kumi-border p-1.5">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search variables…"
              className="h-6.5 w-full rounded border border-kumi-border bg-kumi-surface-subtle px-2 text-[11px] text-kumi-fg outline-none focus:border-kumi-ring"
            />
          </div>
          <div className="max-h-48 overflow-y-auto p-1">
            {value ? (
              <button
                type="button"
                onClick={() => {
                  onChange('')
                  setOpen(false)
                }}
                className="mb-1 flex w-full items-center justify-between rounded px-2 py-1 text-[11px] text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <span>Clear selection</span>
                <X size={11} />
              </button>
            ) : null}
            {filteredGroups.length === 0 ? (
              <div className="px-2 py-3 text-center text-[11px] text-kumi-fg-muted">
                No reachable variables
              </div>
            ) : (
              filteredGroups.map((group) => (
                <div key={group.id} className="mb-1 last:mb-0">
                  <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-kumi-fg-muted">
                    {group.title}
                  </div>
                  {group.variables.map((v) => (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => {
                        onChange(v.key)
                        setOpen(false)
                        setQuery('')
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[11px] transition-colors ${
                        v.key === value
                          ? 'bg-kumi-ring/12 font-semibold text-kumi-fg'
                          : 'text-kumi-fg hover:bg-kumi-surface-hover'
                      }`}
                    >
                      <span className="inline-flex min-w-0 items-center gap-1 font-mono">
                        <Braces size={10.5} className="shrink-0 text-kumi-ring" />
                        <span className="truncate">{v.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[9.5px] uppercase text-kumi-fg-muted">
                        {v.type}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function PromptVariableTextarea({
  value,
  rows = 3,
  placeholder,
  groups,
  onChange
}: {
  readonly value: string
  readonly rows?: number
  readonly placeholder?: string
  readonly groups: readonly WorkflowVariableGroup[]
  readonly onChange: (next: string) => void
}): ReactNode {
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  useDismissibleLayer(containerRef, pickerOpen, () => setPickerOpen(false))

  const insertVar = (key: string) => {
    const el = ref.current
    const token = `{{${key}}}`
    if (el) {
      const start = el.selectionStart ?? value.length
      const end = el.selectionEnd ?? value.length
      const prevChar = start > 0 ? value[start - 1] : ''
      const replaceStart = prevChar === '/' || prevChar === '{' ? start - 1 : start
      const next = `${value.slice(0, replaceStart)}${token}${value.slice(end)}`
      onChange(next)
      setPickerOpen(false)
      window.requestAnimationFrame(() => {
        el.focus()
        const pos = replaceStart + token.length
        el.setSelectionRange(pos, pos)
      })
      return
    }
    onChange(value ? `${value} ${token}` : token)
    setPickerOpen(false)
  }

  return (
    <div ref={containerRef} className="relative space-y-1">
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((prev) => !prev)}
          className="inline-flex h-5.5 items-center gap-1 rounded border border-kumi-border bg-kumi-surface px-1.5 text-[10.5px] font-medium text-kumi-fg-muted transition-colors hover:border-kumi-ring/50 hover:text-kumi-fg"
        >
          <Braces size={10.5} className="text-kumi-ring" />
          <span>Insert var</span>
        </button>
        <span className="font-mono text-[10px] text-kumi-fg-muted">
          Type / or {'{'} · {value.length} chars
        </span>
      </div>

      {pickerOpen ? (
        <div className="absolute left-0 right-0 top-6 z-40 max-h-44 overflow-y-auto rounded-lg border border-kumi-border bg-kumi-surface p-1 shadow-lg">
          {groups.every((g) => g.variables.length === 0) ? (
            <div className="p-2 text-center text-[11px] text-kumi-fg-muted">
              No reachable variables
            </div>
          ) : (
            groups.map((group) =>
              group.variables.length > 0 ? (
                <div key={group.id} className="mb-1 last:mb-0">
                  <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-kumi-fg-muted">
                    {group.title}
                  </div>
                  {group.variables.map((v) => (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => insertVar(v.key)}
                      className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left font-mono text-[11px] text-kumi-fg hover:bg-kumi-surface-hover"
                    >
                      <span className="truncate">{v.name}</span>
                      <span className="text-[9.5px] uppercase text-kumi-fg-muted">{v.type}</span>
                    </button>
                  ))}
                </div>
              ) : null
            )
          )}
        </div>
      ) : null}

      <textarea
        ref={ref}
        rows={rows}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(event) => {
          const next = event.target.value
          onChange(next)
          const caret = event.target.selectionStart ?? next.length
          if (next.length === value.length + 1 && caret > 0) {
            const ch = next[caret - 1]
            const before = caret >= 2 ? next[caret - 2] : ''
            if ((ch === '/' || ch === '{') && (before === '' || /\s/.test(before))) {
              setPickerOpen(true)
            }
          }
        }}
        className="w-full rounded-md border border-kumi-border bg-kumi-surface-subtle px-2 py-1.5 font-mono text-[11.5px] leading-relaxed text-kumi-fg outline-none focus:border-kumi-ring focus:bg-kumi-surface"
      />
    </div>
  )
}

function SectionHeading({
  title,
  extra
}: {
  readonly title: string
  readonly extra?: ReactNode
}): ReactNode {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-kumi-fg-muted">
        {title}
      </span>
      {extra}
    </div>
  )
}

export function NodeConfigPanel({
  node,
  upstreamGroups,
  activeTab,
  onActiveTabChange,
  lastRun,
  singleStepInputFields,
  onUpdateTitle,
  onUpdateDescription,
  onUpdateData,
  onRunStep,
  onStopStep,
  onClearLastRun,
  onFocusNode,
  onClose
}: NodeConfigPanelProps): ReactNode {
  const accentColor = node.accentColor ?? resolveBlockAccent(node.type)
  const outputSchemas = getWorkflowNodeOutputsSchema(node)

  return (
    <div className="flex h-full min-h-0 flex-col bg-kumi-surface text-kumi-fg">
      {/* Node Panel Header: Colored Icon + Inline Editable Title + Run + Close */}
      <div className="flex-shrink-0 border-b border-kumi-border px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white shadow-2xs"
            style={{ backgroundColor: accentColor }}
            aria-hidden="true"
          >
            {getBlockIcon(node.type, 13)}
          </span>
          <input
            type="text"
            value={node.title}
            aria-label="Node title"
            onChange={(event) => onUpdateTitle(event.target.value)}
            className="min-w-0 flex-1 rounded px-1.5 py-0.5 text-[13px] font-semibold text-kumi-fg outline-none hover:bg-kumi-surface-hover focus:bg-kumi-surface-subtle focus:ring-1 focus:ring-kumi-ring"
          />
          <button
            type="button"
            aria-label={`Run ${node.title}`}
            title="Run this step"
            onClick={() => onRunStep()}
            className="inline-flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted transition-colors hover:border-kumi-ring/50 hover:bg-kumi-ring/10 hover:text-kumi-ring"
          >
            <Play size={11.5} fill="currentColor" />
          </button>
          <button
            type="button"
            aria-label="Close node editor"
            onClick={onClose}
            className="inline-flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
          >
            <X size={13.5} />
          </button>
        </div>

        {/* Inline Editable Description */}
        <input
          type="text"
          value={node.description ?? ''}
          placeholder="Add description…"
          aria-label="Node description"
          onChange={(event) => onUpdateDescription(event.target.value)}
          className="mt-1.5 w-full rounded px-1.5 py-0.5 text-[11.5px] text-kumi-fg-muted placeholder:text-kumi-fg-muted/60 outline-none hover:bg-kumi-surface-hover focus:bg-kumi-surface-subtle focus:text-kumi-fg"
        />

        {/* Settings | Last Run Switcher */}
        <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg border border-kumi-border bg-kumi-surface-subtle p-0.5">
          {(['settings', 'last-run'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              aria-pressed={activeTab === tab}
              onClick={() => onActiveTabChange(tab)}
              className={`inline-flex h-6.5 items-center justify-center gap-1.5 rounded-md text-[11.5px] font-medium transition-colors ${
                activeTab === tab
                  ? 'bg-kumi-surface font-semibold text-kumi-fg shadow-2xs'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <span>{tab === 'settings' ? 'Settings' : 'Last Run'}</span>
              {tab === 'last-run' && lastRun ? (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    lastRun.status === 'success'
                      ? 'bg-kumi-success'
                      : lastRun.status === 'error'
                        ? 'bg-kumi-danger'
                        : 'bg-kumi-ring'
                  }`}
                />
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {activeTab === 'last-run' ? (
          <WorkflowRunPanel
            key={node.id}
            mode="single-step"
            targetNode={{ id: node.id, title: node.title, icon: node.icon }}
            inputFields={singleStepInputFields}
            run={lastRun}
            onRun={(inputs) => onRunStep(inputs)}
            onStop={onStopStep}
            onClearRun={onClearLastRun}
            onFocusNode={onFocusNode}
            renderPayload={renderJsonPayload}
            className="h-full border-0"
          />
        ) : (
          <div className="space-y-4 p-3">
            {renderNodeSpecificEditor(node, upstreamGroups, onUpdateData)}

            {/* Output Variables Schema Section */}
            {outputSchemas.length > 0 ? (
              <div className="space-y-2 border-t border-kumi-border pt-3">
                <SectionHeading title="Output Variables" />
                <div className="space-y-1">
                  {outputSchemas.map((out) => (
                    <div
                      key={out.name}
                      className="flex items-start justify-between gap-2 rounded-md border border-kumi-border bg-kumi-surface-subtle/60 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11.5px] font-semibold text-kumi-fg">
                            {out.name}
                          </span>
                          <span className="rounded bg-kumi-surface px-1 py-0.5 font-mono text-[9.5px] uppercase text-kumi-fg-muted">
                            {out.type}
                          </span>
                        </div>
                        {out.description ? (
                          <div className="mt-0.5 text-[10.5px] text-kumi-fg-muted">
                            {out.description}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}

function renderNodeSpecificEditor(
  node: CanvasNode,
  upstreamGroups: readonly WorkflowVariableGroup[],
  onUpdateData: (nextData: unknown) => void
): ReactNode {
  switch (node.type) {
    case 'start': {
      // Why: Registry guarantees start nodes hold StartNodeData.
      const data = node.data as StartNodeData
      const fields = data.fields ?? []
      return (
        <div className="space-y-2.5">
          <SectionHeading
            title="Input Fields"
            extra={
              <button
                type="button"
                onClick={() =>
                  onUpdateData({
                    ...data,
                    fields: [
                      ...fields,
                      {
                        id: makeUid('field'),
                        name: `input_${fields.length + 1}`,
                        label: `Input ${fields.length + 1}`,
                        type: 'text' satisfies StartFieldType,
                        required: false,
                        defaultValue: ''
                      }
                    ]
                  })
                }
                className="inline-flex h-6 items-center gap-1 rounded-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover"
              >
                <Plus size={11.5} />
                <span>Add Field</span>
              </button>
            }
          />
          <div className="space-y-2">
            {fields.map((field, idx) => (
              <div
                key={field.id}
                className="space-y-2 rounded-lg border border-kumi-border bg-kumi-surface-subtle/70 p-2.5"
              >
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={field.name}
                    aria-label={`Field ${idx + 1} variable name`}
                    placeholder="var_name"
                    spellCheck={false}
                    onChange={(e) => {
                      const next = fields.map((f) =>
                        f.id === field.id ? { ...f, name: e.target.value.replace(/\s+/g, '_') } : f
                      )
                      onUpdateData({ ...data, fields: next })
                    }}
                    className="h-7 min-w-0 flex-1 rounded border border-kumi-border bg-kumi-surface px-2 font-mono text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring"
                  />
                  <select
                    value={field.type}
                    aria-label={`Field ${idx + 1} type`}
                    onChange={(e) => {
                      // Why: Option values are constrained strictly to StartFieldType literals.
                      const nextType = e.target.value as StartFieldType
                      const next = fields.map((f) =>
                        f.id === field.id
                          ? {
                              ...f,
                              type: nextType,
                              options:
                                nextType === 'select' && !f.options?.length
                                  ? ['option_a', 'option_b']
                                  : f.options
                            }
                          : f
                      )
                      onUpdateData({ ...data, fields: next })
                    }}
                    className="h-7 rounded border border-kumi-border bg-kumi-surface px-1.5 text-[11px] text-kumi-fg outline-none focus:border-kumi-ring"
                  >
                    <option value="text">Text</option>
                    <option value="paragraph">Paragraph</option>
                    <option value="number">Number</option>
                    <option value="select">Select</option>
                    <option value="boolean">Boolean</option>
                  </select>
                  <button
                    type="button"
                    aria-label={`Delete field ${field.name}`}
                    onClick={() =>
                      onUpdateData({
                        ...data,
                        fields: fields.filter((f) => f.id !== field.id)
                      })
                    }
                    className="inline-flex h-7 w-7 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={field.label}
                    placeholder="Display label"
                    onChange={(e) => {
                      const next = fields.map((f) =>
                        f.id === field.id ? { ...f, label: e.target.value } : f
                      )
                      onUpdateData({ ...data, fields: next })
                    }}
                    className="h-6.5 min-w-0 flex-1 rounded border border-kumi-border bg-kumi-surface px-2 text-[11px] text-kumi-fg outline-none focus:border-kumi-ring"
                  />
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-[11px] text-kumi-fg-muted">
                    <input
                      type="checkbox"
                      checked={field.required}
                      onChange={(e) => {
                        const next = fields.map((f) =>
                          f.id === field.id ? { ...f, required: e.target.checked } : f
                        )
                        onUpdateData({ ...data, fields: next })
                      }}
                    />
                    <span>Required</span>
                  </label>
                </div>
                {field.type === 'select' ? (
                  <SelectOptionsInput
                    options={field.options ?? []}
                    onCommit={(opts) => {
                      const next = fields.map((f) =>
                        f.id === field.id ? { ...f, options: opts } : f
                      )
                      onUpdateData({ ...data, fields: next })
                    }}
                  />
                ) : null}
              </div>
            ))}
          </div>
        </div>
      )
    }

    case 'knowledge': {
      // Why: Registry guarantees knowledge nodes hold KnowledgeNodeData.
      const data = node.data as KnowledgeNodeData
      return (
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <SectionHeading title="Query Variable" />
            <VarSelectField
              value={data.queryVariable}
              groups={upstreamGroups}
              onChange={(nextKey) => onUpdateData({ ...data, queryVariable: nextKey })}
            />
          </div>

          <div className="space-y-1.5">
            <SectionHeading title="Knowledge Bases" />
            <div className="space-y-1">
              {AVAILABLE_DATASETS.map((ds) => {
                const active = data.datasets.includes(ds.id)
                return (
                  <button
                    key={ds.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      const next = active
                        ? data.datasets.filter((id) => id !== ds.id)
                        : [...data.datasets, ds.id]
                      onUpdateData({ ...data, datasets: next })
                    }}
                    className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
                      active
                        ? 'border-kumi-success/50 bg-kumi-success/10 text-kumi-fg'
                        : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    <span className="truncate font-medium">{ds.label}</span>
                    <span className="font-mono text-[10px] opacity-75">{ds.chunks} chunks</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-kumi-fg-muted">
                Top-K ({data.topK})
              </span>
              <input
                type="range"
                min={1}
                max={15}
                step={1}
                value={data.topK}
                onChange={(e) => onUpdateData({ ...data, topK: Number(e.target.value) })}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-kumi-fg-muted">
                Score ≥ {data.scoreThreshold.toFixed(2)}
              </span>
              <input
                type="range"
                min={0.3}
                max={0.98}
                step={0.02}
                value={data.scoreThreshold}
                onChange={(e) => onUpdateData({ ...data, scoreThreshold: Number(e.target.value) })}
                className="w-full"
              />
            </label>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-kumi-border bg-kumi-surface-subtle px-2.5 py-2 text-[11.5px]">
            <span className="font-medium text-kumi-fg">Enable Rerank Model</span>
            <input
              type="checkbox"
              checked={data.rerankEnabled}
              onChange={(e) => onUpdateData({ ...data, rerankEnabled: e.target.checked })}
            />
          </label>
        </div>
      )
    }

    case 'classifier': {
      // Why: Registry guarantees classifier nodes hold ClassifierNodeData.
      const data = node.data as ClassifierNodeData
      return (
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <SectionHeading title="Input Variable" />
            <VarSelectField
              value={data.queryVariable}
              groups={upstreamGroups}
              onChange={(nextKey) => onUpdateData({ ...data, queryVariable: nextKey })}
            />
          </div>

          <label className="block space-y-1.5">
            <SectionHeading title="Model" />
            <select
              value={data.model}
              onChange={(e) => onUpdateData({ ...data, model: e.target.value })}
              className="h-8 w-full rounded-md border border-kumi-border bg-kumi-surface px-2 text-[12px] text-kumi-fg outline-none focus:border-kumi-ring"
            >
              {AVAILABLE_MODELS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label} ({m.badge})
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-2">
            <SectionHeading
              title="Intent Classes"
              extra={
                <button
                  type="button"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      classes: [
                        ...data.classes,
                        { id: makeUid('cls'), name: `Class ${data.classes.length + 1}` }
                      ]
                    })
                  }
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover"
                >
                  <Plus size={11.5} />
                  <span>Add Class</span>
                </button>
              }
            />
            {data.classes.map((cls, idx) => (
              <div key={cls.id} className="flex items-center gap-1.5">
                <span className="w-12 shrink-0 text-[10.5px] font-semibold text-kumi-fg-muted">
                  Class {idx + 1}
                </span>
                <input
                  type="text"
                  value={cls.name}
                  onChange={(e) =>
                    onUpdateData({
                      ...data,
                      classes: data.classes.map((c) =>
                        c.id === cls.id ? { ...c, name: e.target.value } : c
                      )
                    })
                  }
                  className="h-7 min-w-0 flex-1 rounded border border-kumi-border bg-kumi-surface px-2 text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring"
                />
                {data.classes.length > 1 ? (
                  <button
                    type="button"
                    aria-label={`Remove ${cls.name}`}
                    onClick={() =>
                      onUpdateData({
                        ...data,
                        classes: data.classes.filter((c) => c.id !== cls.id)
                      })
                    }
                    className="inline-flex h-7 w-7 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                  >
                    <Trash2 size={12} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      )
    }

    case 'if-else': {
      // Why: Registry guarantees if-else nodes hold IfElseNodeData.
      const data = node.data as IfElseNodeData
      const cases = data.cases ?? []
      const updateCases = (nextCases: readonly IfElseCase[]) => {
        onUpdateData({ ...data, cases: nextCases })
      }
      return (
        <div className="space-y-3">
          {cases.map((caseItem, caseIdx) => (
            <div
              key={caseItem.id}
              className="space-y-2 rounded-lg border border-kumi-border bg-kumi-surface-subtle/60 p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-kumi-ring/12 px-1.5 py-0.5 text-[10.5px] font-bold text-kumi-ring">
                    {caseIdx === 0 ? 'IF' : `ELIF ${caseIdx}`}
                  </span>
                  {caseItem.conditions.length > 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        updateCases(
                          cases.map((c) =>
                            c.id === caseItem.id
                              ? {
                                  ...c,
                                  logicalOperator: c.logicalOperator === 'and' ? 'or' : 'and'
                                }
                              : c
                          )
                        )
                      }
                      className="rounded border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-kumi-fg hover:border-kumi-ring"
                    >
                      {caseItem.logicalOperator}
                    </button>
                  ) : null}
                </div>
                {caseIdx > 0 ? (
                  <button
                    type="button"
                    aria-label={`Remove ELIF ${caseIdx}`}
                    onClick={() => updateCases(cases.filter((c) => c.id !== caseItem.id))}
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                  >
                    <Trash2 size={11.5} />
                  </button>
                ) : null}
              </div>

              <div className="space-y-2">
                {caseItem.conditions.map((cond) => {
                  const isUnary = cond.operator === 'is_empty' || cond.operator === 'is_not_empty'
                  return (
                    <div
                      key={cond.id}
                      className="space-y-1.5 rounded-md border border-kumi-border bg-kumi-surface p-2"
                    >
                      <div className="flex items-center gap-1">
                        <div className="min-w-0 flex-1">
                          <VarSelectField
                            value={cond.variable}
                            groups={upstreamGroups}
                            onChange={(nextVar) =>
                              updateCases(
                                cases.map((c) =>
                                  c.id === caseItem.id
                                    ? {
                                        ...c,
                                        conditions: c.conditions.map((item) =>
                                          item.id === cond.id
                                            ? { ...item, variable: nextVar }
                                            : item
                                        )
                                      }
                                    : c
                                )
                              )
                            }
                          />
                        </div>
                        <button
                          type="button"
                          aria-label="Remove condition"
                          onClick={() =>
                            updateCases(
                              cases.map((c) =>
                                c.id === caseItem.id
                                  ? {
                                      ...c,
                                      conditions: c.conditions.filter((item) => item.id !== cond.id)
                                    }
                                  : c
                              )
                            )
                          }
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                        >
                          <Trash2 size={11.5} />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <select
                          value={cond.operator}
                          aria-label="Condition operator"
                          onChange={(e) => {
                            // Why: Option values come strictly from CONDITION_OPERATORS entries.
                            const nextOp = e.target.value as ConditionOperator
                            updateCases(
                              cases.map((c) =>
                                c.id === caseItem.id
                                  ? {
                                      ...c,
                                      conditions: c.conditions.map((item) =>
                                        item.id === cond.id ? { ...item, operator: nextOp } : item
                                      )
                                    }
                                  : c
                              )
                            )
                          }}
                          className="h-7 rounded border border-kumi-border bg-kumi-surface-subtle px-1.5 text-[11px] text-kumi-fg outline-none focus:border-kumi-ring"
                        >
                          {CONDITION_OPERATORS.map((op) => (
                            <option key={op.value} value={op.value}>
                              {op.label}
                            </option>
                          ))}
                        </select>
                        {!isUnary ? (
                          <input
                            type="text"
                            value={cond.value}
                            placeholder="Expected value or {{env.x}}"
                            onChange={(e) =>
                              updateCases(
                                cases.map((c) =>
                                  c.id === caseItem.id
                                    ? {
                                        ...c,
                                        conditions: c.conditions.map((item) =>
                                          item.id === cond.id
                                            ? { ...item, value: e.target.value }
                                            : item
                                        )
                                      }
                                    : c
                                )
                              )
                            }
                            className="h-7 min-w-0 flex-1 rounded border border-kumi-border bg-kumi-surface-subtle px-2 font-mono text-[11px] text-kumi-fg outline-none focus:border-kumi-ring"
                          />
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>

              <button
                type="button"
                onClick={() =>
                  updateCases(
                    cases.map((c) =>
                      c.id === caseItem.id
                        ? {
                            ...c,
                            conditions: [
                              ...c.conditions,
                              {
                                id: makeUid('cond'),
                                variable: '',
                                operator: 'equals',
                                value: ''
                              }
                            ]
                          }
                        : c
                    )
                  )
                }
                className="inline-flex h-6.5 items-center gap-1 rounded-md border border-dashed border-kumi-border-strong px-2 text-[11px] font-medium text-kumi-fg-muted hover:border-kumi-ring hover:text-kumi-fg"
              >
                <Plus size={11} />
                <span>Add Condition</span>
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() =>
              updateCases([
                ...cases,
                {
                  id: makeUid('case-elif'),
                  logicalOperator: 'and',
                  conditions: [
                    {
                      id: makeUid('cond'),
                      variable: '',
                      operator: 'equals',
                      value: ''
                    }
                  ]
                }
              ])
            }
            className="flex h-8 w-full items-center justify-center gap-1 rounded-lg border border-dashed border-kumi-border-strong bg-kumi-surface-subtle text-[11.5px] font-semibold text-kumi-fg transition-colors hover:border-kumi-ring hover:bg-kumi-surface-hover"
          >
            <Plus size={12.5} />
            <span>Add ELIF Branch</span>
          </button>

          <div className="rounded-lg border border-kumi-border bg-kumi-surface-subtle/40 px-2.5 py-2 text-[11px] text-kumi-fg-muted">
            <span className="font-bold text-kumi-fg">ELSE</span> — Runs when none of the above IF /
            ELIF conditions match.
          </div>
        </div>
      )
    }

    case 'llm': {
      // Why: Registry guarantees llm nodes hold LlmNodeData.
      const data = node.data as LlmNodeData
      const messages = data.messages ?? []
      return (
        <div className="space-y-3.5">
          <div className="space-y-2">
            <SectionHeading title="Model & Parameters" />
            <select
              value={data.model}
              onChange={(e) => onUpdateData({ ...data, model: e.target.value })}
              className="h-8 w-full rounded-md border border-kumi-border bg-kumi-surface px-2 text-[12px] font-medium text-kumi-fg outline-none focus:border-kumi-ring"
            >
              {AVAILABLE_MODELS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label} ({m.badge})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-kumi-border bg-kumi-surface-subtle/60 p-2">
              <label className="space-y-0.5">
                <span className="text-[10px] text-kumi-fg-muted">
                  Temp {data.temperature.toFixed(1)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.1}
                  value={data.temperature}
                  onChange={(e) => onUpdateData({ ...data, temperature: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-kumi-fg-muted">Top-P {data.topP.toFixed(1)}</span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.1}
                  value={data.topP}
                  onChange={(e) => onUpdateData({ ...data, topP: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-kumi-fg-muted">Max Tokens</span>
                <ClampedNumberInput
                  min={128}
                  max={8192}
                  step={128}
                  fallback={1024}
                  value={data.maxTokens}
                  onCommit={(maxTokens) => onUpdateData({ ...data, maxTokens })}
                  className="h-6 w-full rounded border border-kumi-border bg-kumi-surface px-1.5 font-mono text-[10.5px] text-kumi-fg"
                />
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <SectionHeading title="Context Variable" />
            <VarSelectField
              value={data.contextVariable}
              groups={upstreamGroups}
              placeholder="Optional knowledge context…"
              onChange={(nextVar) => onUpdateData({ ...data, contextVariable: nextVar })}
            />
          </div>

          <div className="space-y-2">
            <SectionHeading
              title="Prompt Messages"
              extra={
                <button
                  type="button"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      messages: [
                        ...messages,
                        { id: makeUid('msg'), role: 'user', text: '' } satisfies LlmPromptMessage
                      ]
                    })
                  }
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover"
                >
                  <Plus size={11.5} />
                  <span>Add Message</span>
                </button>
              }
            />
            {messages.map((msg) => (
              <div
                key={msg.id}
                className="space-y-1.5 rounded-lg border border-kumi-border bg-kumi-surface-subtle/50 p-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={msg.role}
                    aria-label="Prompt message role"
                    onChange={(e) => {
                      // Why: Option values are constrained strictly to LlmPromptMessage role literals.
                      const nextRole = e.target.value as LlmPromptMessage['role']
                      onUpdateData({
                        ...data,
                        messages: messages.map((m) =>
                          m.id === msg.id ? { ...m, role: nextRole } : m
                        )
                      })
                    }}
                    className="h-6 rounded border border-kumi-border bg-kumi-surface px-1.5 font-mono text-[10.5px] font-semibold uppercase text-kumi-fg"
                  >
                    <option value="system">SYSTEM</option>
                    <option value="user">USER</option>
                    <option value="assistant">ASSISTANT</option>
                  </select>
                  {messages.length > 1 ? (
                    <button
                      type="button"
                      aria-label="Remove message"
                      onClick={() =>
                        onUpdateData({
                          ...data,
                          messages: messages.filter((m) => m.id !== msg.id)
                        })
                      }
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                    >
                      <Trash2 size={11.5} />
                    </button>
                  ) : null}
                </div>
                <PromptVariableTextarea
                  value={msg.text}
                  rows={msg.role === 'system' ? 4 : 2}
                  placeholder="Write prompt instructions or type / to insert variables…"
                  groups={upstreamGroups}
                  onChange={(nextText) =>
                    onUpdateData({
                      ...data,
                      messages: messages.map((m) =>
                        m.id === msg.id ? { ...m, text: nextText } : m
                      )
                    })
                  }
                />
              </div>
            ))}
          </div>

          <div className="space-y-2 border-t border-kumi-border pt-3">
            <SectionHeading title="Reliability & Error Handling" />
            <div className="flex items-center justify-between rounded-lg border border-kumi-border bg-kumi-surface-subtle px-2.5 py-1.5 text-[11.5px]">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
                <input
                  type="checkbox"
                  checked={data.retryEnabled}
                  onChange={(e) => onUpdateData({ ...data, retryEnabled: e.target.checked })}
                />
                <span>Retry on failure</span>
              </label>
              {data.retryEnabled ? (
                <ClampedNumberInput
                  min={1}
                  max={5}
                  fallback={1}
                  value={data.maxRetries}
                  ariaLabel="Max retries"
                  onCommit={(maxRetries) => onUpdateData({ ...data, maxRetries })}
                  className="h-6 w-14 rounded border border-kumi-border bg-kumi-surface px-1.5 font-mono text-[11px]"
                />
              ) : null}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'none', label: 'None' },
                  { id: 'default-value', label: 'Default' },
                  { id: 'fail-branch', label: 'Fail Branch' }
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={data.errorStrategy === opt.id}
                  onClick={() => onUpdateData({ ...data, errorStrategy: opt.id })}
                  className={`h-7 rounded-md border text-[11px] font-medium transition-colors ${
                    data.errorStrategy === opt.id
                      ? 'border-kumi-warning/60 bg-kumi-warning/12 text-kumi-fg'
                      : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {data.errorStrategy === 'default-value' ? (
              <input
                type="text"
                value={data.defaultOutputText}
                placeholder="Fallback text on error…"
                onChange={(e) => onUpdateData({ ...data, defaultOutputText: e.target.value })}
                className="h-7.5 w-full rounded-md border border-kumi-border bg-kumi-surface-subtle px-2 text-[11.5px] text-kumi-fg"
              />
            ) : null}
          </div>
        </div>
      )
    }

    case 'code': {
      // Why: Registry guarantees code nodes hold CodeNodeData.
      const data = node.data as CodeNodeData
      return (
        <div className="space-y-3.5">
          <div className="space-y-2">
            <SectionHeading
              title="Input Variables"
              extra={
                <button
                  type="button"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      inputs: [
                        ...data.inputs,
                        { id: makeUid('cin'), name: `arg${data.inputs.length + 1}`, variable: '' }
                      ]
                    })
                  }
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium hover:bg-kumi-surface-hover"
                >
                  <Plus size={11} />
                  <span>Add</span>
                </button>
              }
            />
            {data.inputs.map((inp) => (
              <div key={inp.id} className="grid grid-cols-[90px_1fr_26px] items-center gap-1.5">
                <input
                  type="text"
                  value={inp.name}
                  placeholder="arg"
                  onChange={(e) =>
                    onUpdateData({
                      ...data,
                      inputs: data.inputs.map((item) =>
                        item.id === inp.id ? { ...item, name: e.target.value } : item
                      )
                    })
                  }
                  className="h-7.5 rounded border border-kumi-border bg-kumi-surface px-2 font-mono text-[11px]"
                />
                <VarSelectField
                  value={inp.variable}
                  groups={upstreamGroups}
                  onChange={(nextVar) =>
                    onUpdateData({
                      ...data,
                      inputs: data.inputs.map((item) =>
                        item.id === inp.id ? { ...item, variable: nextVar } : item
                      )
                    })
                  }
                />
                <button
                  type="button"
                  aria-label="Remove input"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      inputs: data.inputs.filter((item) => item.id !== inp.id)
                    })
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-danger"
                >
                  <Trash2 size={11.5} />
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <SectionHeading
              title="Transform Code"
              extra={
                <select
                  value={data.language}
                  onChange={(e) => {
                    // Why: Option values are constrained strictly to typescript or python.
                    const language = e.target.value as 'typescript' | 'python'
                    onUpdateData({ ...data, language })
                  }}
                  className="h-6 rounded border border-kumi-border bg-kumi-surface px-1.5 font-mono text-[10.5px]"
                >
                  <option value="typescript">TypeScript</option>
                  <option value="python">Python 3</option>
                </select>
              }
            />
            <textarea
              rows={6}
              value={data.code}
              spellCheck={false}
              onChange={(e) => onUpdateData({ ...data, code: e.target.value })}
              className="w-full rounded-md border border-kumi-border bg-kumi-surface-subtle p-2 font-mono text-[11px] leading-relaxed text-kumi-fg outline-none focus:border-kumi-ring"
            />
          </div>

          <div className="space-y-2">
            <SectionHeading
              title="Declared Outputs"
              extra={
                <button
                  type="button"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      outputs: [
                        ...data.outputs,
                        {
                          id: makeUid('cout'),
                          name: `result_${data.outputs.length + 1}`,
                          type: 'string'
                        }
                      ]
                    })
                  }
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium hover:bg-kumi-surface-hover"
                >
                  <Plus size={11} />
                  <span>Add</span>
                </button>
              }
            />
            {data.outputs.map((out) => (
              <div key={out.id} className="grid grid-cols-[1fr_92px_26px] items-center gap-1.5">
                <input
                  type="text"
                  value={out.name}
                  onChange={(e) =>
                    onUpdateData({
                      ...data,
                      outputs: data.outputs.map((item) =>
                        item.id === out.id ? { ...item, name: e.target.value } : item
                      )
                    })
                  }
                  className="h-7 rounded border border-kumi-border bg-kumi-surface px-2 font-mono text-[11px]"
                />
                <select
                  value={out.type}
                  onChange={(e) => {
                    // Why: Option values are constrained strictly to WorkflowVariableValueType literals.
                    const nextType = e.target.value as WorkflowVariableValueType
                    onUpdateData({
                      ...data,
                      outputs: data.outputs.map((item) =>
                        item.id === out.id ? { ...item, type: nextType } : item
                      )
                    })
                  }}
                  className="h-7 rounded border border-kumi-border bg-kumi-surface px-1.5 font-mono text-[10.5px]"
                >
                  <option value="string">string</option>
                  <option value="number">number</option>
                  <option value="boolean">boolean</option>
                  <option value="object">object</option>
                  <option value="array">array</option>
                </select>
                <button
                  type="button"
                  aria-label="Remove output"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      outputs: data.outputs.filter((item) => item.id !== out.id)
                    })
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-danger"
                >
                  <Trash2 size={11.5} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )
    }

    case 'template': {
      // Why: Registry guarantees template nodes hold TemplateNodeData.
      const data = node.data as TemplateNodeData
      return (
        <div className="space-y-3.5">
          <div className="space-y-2">
            <SectionHeading
              title="Template Inputs"
              extra={
                <button
                  type="button"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      inputs: [
                        ...data.inputs,
                        { id: makeUid('tin'), name: `var_${data.inputs.length + 1}`, variable: '' }
                      ]
                    })
                  }
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium hover:bg-kumi-surface-hover"
                >
                  <Plus size={11} />
                  <span>Add</span>
                </button>
              }
            />
            {data.inputs.map((inp) => (
              <div key={inp.id} className="grid grid-cols-[90px_1fr_26px] items-center gap-1.5">
                <input
                  type="text"
                  value={inp.name}
                  onChange={(e) =>
                    onUpdateData({
                      ...data,
                      inputs: data.inputs.map((item) =>
                        item.id === inp.id ? { ...item, name: e.target.value } : item
                      )
                    })
                  }
                  className="h-7.5 rounded border border-kumi-border bg-kumi-surface px-2 font-mono text-[11px]"
                />
                <VarSelectField
                  value={inp.variable}
                  groups={upstreamGroups}
                  onChange={(nextVar) =>
                    onUpdateData({
                      ...data,
                      inputs: data.inputs.map((item) =>
                        item.id === inp.id ? { ...item, variable: nextVar } : item
                      )
                    })
                  }
                />
                <button
                  type="button"
                  aria-label="Remove template input"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      inputs: data.inputs.filter((item) => item.id !== inp.id)
                    })
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-danger"
                >
                  <Trash2 size={11.5} />
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <SectionHeading title="Template Body" />
            <PromptVariableTextarea
              value={data.template}
              rows={5}
              placeholder="Write template with {{var}} placeholders…"
              groups={upstreamGroups}
              onChange={(nextText) => onUpdateData({ ...data, template: nextText })}
            />
          </div>
        </div>
      )
    }

    case 'aggregator': {
      // Why: Registry guarantees aggregator nodes hold AggregatorNodeData.
      const data = node.data as AggregatorNodeData
      return (
        <div className="space-y-3">
          <SectionHeading
            title="Candidate Branch Variables"
            extra={
              <button
                type="button"
                onClick={() => onUpdateData({ ...data, variables: [...data.variables, ''] })}
                className="inline-flex h-6 items-center gap-1 rounded-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium hover:bg-kumi-surface-hover"
              >
                <Plus size={11} />
                <span>Add Variable</span>
              </button>
            }
          />
          <p className="m-0 text-[11px] leading-relaxed text-kumi-fg-muted">
            Select outputs from parallel or conditional branches. At runtime, the first non-empty
            value becomes <code className="font-mono text-kumi-fg">output</code>.
          </p>
          <div className="space-y-1.5">
            {data.variables.map((varKey, idx) => (
              <div key={`${varKey || 'slot'}-${idx}`} className="flex items-center gap-1.5">
                <div className="min-w-0 flex-1">
                  <VarSelectField
                    value={varKey}
                    groups={upstreamGroups}
                    onChange={(nextVar) =>
                      onUpdateData({
                        ...data,
                        variables: data.variables.map((item, i) => (i === idx ? nextVar : item))
                      })
                    }
                  />
                </div>
                <button
                  type="button"
                  aria-label="Remove candidate variable"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      variables: data.variables.filter((_, i) => i !== idx)
                    })
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-danger"
                >
                  <Trash2 size={11.5} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )
    }

    case 'http': {
      // Why: Registry guarantees http nodes hold HttpNodeData.
      const data = node.data as HttpNodeData
      return (
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <SectionHeading title="Request Endpoint" />
            <div className="flex items-center gap-1.5">
              <select
                value={data.method}
                aria-label="HTTP method"
                onChange={(e) => {
                  // Why: Option values are constrained strictly to HttpNodeData method literals.
                  const method = e.target.value as HttpNodeData['method']
                  onUpdateData({ ...data, method })
                }}
                className="h-8 rounded-md border border-kumi-border bg-kumi-surface px-2 font-mono text-[11px] font-semibold"
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="PATCH">PATCH</option>
                <option value="DELETE">DELETE</option>
              </select>
              <input
                type="text"
                value={data.url}
                placeholder="https://api.example.com/v1/…"
                spellCheck={false}
                onChange={(e) => onUpdateData({ ...data, url: e.target.value })}
                className="h-8 min-w-0 flex-1 rounded-md border border-kumi-border bg-kumi-surface-subtle px-2 font-mono text-[11.5px] outline-none focus:border-kumi-ring"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <SectionHeading title="Authorization" />
            <div className="grid grid-cols-3 gap-1">
              {(['none', 'bearer', 'api-key'] as const).map((auth) => (
                <button
                  key={auth}
                  type="button"
                  aria-pressed={data.authType === auth}
                  onClick={() => onUpdateData({ ...data, authType: auth })}
                  className={`h-7 rounded-md border text-[11px] font-medium uppercase ${
                    data.authType === auth
                      ? 'border-kumi-ring/60 bg-kumi-ring/10 text-kumi-fg'
                      : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted'
                  }`}
                >
                  {auth}
                </button>
              ))}
            </div>
            {data.authType !== 'none' ? (
              <input
                type="text"
                value={data.authValue}
                placeholder="{{env.webhook_api_key}}"
                spellCheck={false}
                onChange={(e) => onUpdateData({ ...data, authValue: e.target.value })}
                className="h-7.5 w-full rounded-md border border-kumi-border bg-kumi-surface-subtle px-2 font-mono text-[11px]"
              />
            ) : null}
          </div>

          <div className="space-y-1.5">
            <SectionHeading
              title="Headers"
              extra={
                <button
                  type="button"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      headers: [...data.headers, { id: makeUid('hdr'), key: '', value: '' }]
                    })
                  }
                  className="inline-flex h-5.5 items-center gap-1 rounded border border-kumi-border px-1.5 text-[10.5px]"
                >
                  <Plus size={10.5} />
                  <span>Add</span>
                </button>
              }
            />
            {data.headers.map((row) => (
              <div key={row.id} className="grid grid-cols-[1fr_1fr_24px] gap-1">
                <input
                  type="text"
                  value={row.key}
                  placeholder="Header"
                  onChange={(e) =>
                    onUpdateData({
                      ...data,
                      headers: data.headers.map((h) =>
                        h.id === row.id ? { ...h, key: e.target.value } : h
                      )
                    })
                  }
                  className="h-7 rounded border border-kumi-border bg-kumi-surface px-1.5 font-mono text-[10.5px]"
                />
                <input
                  type="text"
                  value={row.value}
                  placeholder="Value or {{env.x}}"
                  onChange={(e) =>
                    onUpdateData({
                      ...data,
                      headers: data.headers.map((h) =>
                        h.id === row.id ? { ...h, value: e.target.value } : h
                      )
                    })
                  }
                  className="h-7 rounded border border-kumi-border bg-kumi-surface px-1.5 font-mono text-[10.5px]"
                />
                <button
                  type="button"
                  aria-label="Remove header"
                  onClick={() =>
                    onUpdateData({
                      ...data,
                      headers: data.headers.filter((h) => h.id !== row.id)
                    })
                  }
                  className="inline-flex h-7 w-6 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-danger"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <SectionHeading title="Body Payload" />
            <PromptVariableTextarea
              value={data.body}
              rows={3}
              placeholder='{"query":"{{node-start.user_query}}"}'
              groups={upstreamGroups}
              onChange={(nextBody) => onUpdateData({ ...data, body: nextBody })}
            />
          </div>

          <div className="space-y-2 border-t border-kumi-border pt-3">
            <SectionHeading title="Error Strategy" />
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'none', label: 'None' },
                  { id: 'default-value', label: 'Default' },
                  { id: 'fail-branch', label: 'Fail Branch' }
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={data.errorStrategy === opt.id}
                  onClick={() => onUpdateData({ ...data, errorStrategy: opt.id })}
                  className={`h-7 rounded-md border text-[11px] font-medium ${
                    data.errorStrategy === opt.id
                      ? 'border-kumi-warning/60 bg-kumi-warning/12 text-kumi-fg'
                      : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )
    }

    case 'end': {
      // Why: Registry guarantees end nodes hold EndNodeData.
      const data = node.data as EndNodeData
      return (
        <div className="space-y-2.5">
          <SectionHeading
            title="Workflow Output Variables"
            extra={
              <button
                type="button"
                onClick={() =>
                  onUpdateData({
                    ...data,
                    outputs: [
                      ...data.outputs,
                      {
                        id: makeUid('end-out'),
                        name: `output_${data.outputs.length + 1}`,
                        variable: ''
                      }
                    ]
                  })
                }
                className="inline-flex h-6 items-center gap-1 rounded-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium hover:bg-kumi-surface-hover"
              >
                <Plus size={11} />
                <span>Add Output</span>
              </button>
            }
          />
          {data.outputs.map((out) => (
            <div key={out.id} className="grid grid-cols-[100px_1fr_26px] items-center gap-1.5">
              <input
                type="text"
                value={out.name}
                placeholder="output_key"
                onChange={(e) =>
                  onUpdateData({
                    ...data,
                    outputs: data.outputs.map((item) =>
                      item.id === out.id ? { ...item, name: e.target.value } : item
                    )
                  })
                }
                className="h-7.5 rounded border border-kumi-border bg-kumi-surface px-2 font-mono text-[11px]"
              />
              <VarSelectField
                value={out.variable}
                groups={upstreamGroups}
                onChange={(nextVar) =>
                  onUpdateData({
                    ...data,
                    outputs: data.outputs.map((item) =>
                      item.id === out.id ? { ...item, variable: nextVar } : item
                    )
                  })
                }
              />
              <button
                type="button"
                aria-label={`Remove output ${out.name}`}
                onClick={() =>
                  onUpdateData({
                    ...data,
                    outputs: data.outputs.filter((item) => item.id !== out.id)
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-danger"
              >
                <Trash2 size={11.5} />
              </button>
            </div>
          ))}
        </div>
      )
    }

    default:
      return (
        <div className="text-[11.5px] text-kumi-fg-muted">
          No configurable parameters for this node type.
        </div>
      )
  }
}
