// Floating right-side Workflow Node Configuration & Single-Step Last Run drawer covering all 15 node types using @jeryfan/kumi/canvas + @jeryfan/kumi/code-editor (zero native select/checkbox/range/radio).
import {
  normalizeConditionOperator,
  WorkflowConditionBuilder,
  WorkflowKeyValueEditor,
  WorkflowModelPicker,
  WorkflowNodeDrawer,
  WorkflowOptionSelect,
  WorkflowParameterSlider,
  WorkflowPromptEditor,
  WorkflowRunPanel,
  WorkflowSection,
  WorkflowSegmentedControl,
  WorkflowTemplateEditor,
  WorkflowToggleRow,
  WorkflowVariableSelect,
  type CanvasMenuItem,
  type CanvasNode,
  type WorkflowConditionBranch,
  type WorkflowOptionItem,
  type WorkflowRunInputField,
  type WorkflowRunRecord,
  type WorkflowRunStep,
  type WorkflowRunTab,
  type WorkflowVariableGroup,
  type WorkflowVariableValueType
} from '@jeryfan/kumi/canvas'
import { CodeEditor, type CodeEditorDiagnostic } from '@jeryfan/kumi/code-editor'
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Database,
  Info,
  Plus,
  RotateCcw,
  Terminal,
  Trash2,
  X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  BLOCK_ACCENT_COLORS,
  CODE_STARTER_TEMPLATES,
  getBlockIcon,
  getWorkflowNodeOutputsSchema
} from './nodeRegistry.js'
import { parseCurlCommand } from './traceUtils.js'
import {
  BEACON_DEFAULT_DATASETS,
  STUDIO_CONDITION_OPERATORS,
  STUDIO_MODELS,
  type AggregatorMode,
  type AggregatorNodeData,
  type AnswerNodeData,
  type AssignerNodeData,
  type AssignerOperation,
  type ClassifierNodeData,
  type CodeNodeData,
  type CodeNodeLanguage,
  type ConditionOperator,
  type EndNodeData,
  type ExtractorParameter,
  type HttpAuthType,
  type HttpBodyType,
  type HttpMethod,
  type HttpNodeData,
  type IfElseNodeData,
  type IterationNodeData,
  type KnowledgeDatasetOption,
  type KnowledgeNodeData,
  type LlmNodeData,
  type LoopNodeData,
  type LoopVariableDefinition,
  type NodeErrorStrategy,
  type ParameterExtractorNodeData,
  type StartFieldType,
  type StartNodeData,
  type TemplateNodeData
} from './types.js'

export interface NodeConfigPanelProps {
  readonly node: CanvasNode
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly containerChildGroups: readonly WorkflowVariableGroup[]
  readonly availableDatasets: readonly KnowledgeDatasetOption[]
  readonly activeTab: 'settings' | 'last-run'
  readonly onActiveTabChange: (tab: 'settings' | 'last-run') => void
  readonly singleStepRunTab: WorkflowRunTab
  readonly onSingleStepRunTabChange: (tab: WorkflowRunTab) => void
  readonly lastRun: WorkflowRunRecord | null
  readonly singleStepInputFields: readonly WorkflowRunInputField[]
  readonly singleStepInputHint?: string | null
  readonly headerMenuItems?: readonly CanvasMenuItem[]
  readonly onUpdateTitle: (title: string) => void
  readonly onUpdateDescription: (description: string) => void
  readonly onUpdateData: (nextData: unknown) => void
  readonly onRunStep: (inputs?: Record<string, unknown>) => void
  readonly onStopStep: () => void
  readonly onClearLastRun: () => void
  readonly onRerunFromStep?: (step: WorkflowRunStep) => void
  readonly onFocusNode: (nodeId: string) => void
  readonly onClose: () => void
}

const START_FIELD_TYPE_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'text', label: 'Short text', badge: 'STR' },
  { value: 'paragraph', label: 'Paragraph', badge: 'TXT' },
  { value: 'number', label: 'Number', badge: 'NUM' },
  { value: 'select', label: 'Select', badge: 'ENUM' },
  { value: 'boolean', label: 'Boolean', badge: 'BOOL' },
  { value: 'file', label: 'File', badge: 'FILE' },
  { value: 'object', label: 'JSON Object', badge: 'OBJ' }
]

const VALUE_TYPE_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'string', label: 'String' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'Boolean' },
  { value: 'object', label: 'Object' },
  { value: 'array', label: 'Array' }
]

const ERROR_STRATEGY_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'none', label: 'Fail immediately', description: 'Stop execution on unhandled error' },
  {
    value: 'default-value',
    label: 'Return default value',
    description: 'Fallback to configured payload'
  },
  { value: 'fail-branch', label: 'Route fail branch', description: 'Continue along FAIL edge' }
]

const HTTP_METHOD_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'GET', label: 'GET' },
  { value: 'POST', label: 'POST' },
  { value: 'PUT', label: 'PUT' },
  { value: 'PATCH', label: 'PATCH' },
  { value: 'DELETE', label: 'DELETE' }
]

const HTTP_METHOD_COLORS: Readonly<Record<HttpMethod, string>> = {
  GET: 'text-kumi-success',
  POST: 'text-kumi-info',
  PUT: 'text-kumi-warning',
  PATCH: 'text-kumi-ring',
  DELETE: 'text-kumi-danger'
}

const HTTP_AUTH_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'none', label: 'No authentication' },
  { value: 'bearer', label: 'Bearer Token', badge: 'BEARER' },
  { value: 'api-key', label: 'Custom Header / API Key', badge: 'KEY' },
  { value: 'basic', label: 'Basic Auth', badge: 'BASIC' }
]

const HTTP_BODY_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'none', label: 'None' },
  { value: 'json', label: 'JSON' },
  { value: 'form-data', label: 'Form Data (multipart)' },
  { value: 'x-www-form-urlencoded', label: 'x-www-form-urlencoded' },
  { value: 'raw', label: 'Raw Text' }
]

const RERANK_MODEL_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'beacon-rerank-v2', label: 'Beacon Rerank v2', badge: 'FAST' },
  { value: 'bge-reranker-large', label: 'BGE Reranker Large', badge: 'OPEN' },
  { value: 'cohere-rerank-v3', label: 'Cohere Rerank v3.5', badge: 'PRO' }
]

const AGGREGATOR_MODE_OPTIONS: readonly WorkflowOptionItem[] = [
  {
    value: 'first-non-empty',
    label: 'First non-empty',
    description: 'Returns first active branch value'
  },
  { value: 'merge-list', label: 'Merge as array', description: 'Collect all non-empty values' },
  { value: 'merge-object', label: 'Merge as object', description: 'Keyed map by variable path' },
  { value: 'concat', label: 'Concatenate text', description: 'Join strings with newline' }
]

const ITERATION_ERROR_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'terminated', label: 'Terminate on error' },
  { value: 'continue-on-error', label: 'Continue and record null' },
  { value: 'remove-abnormal', label: 'Skip failed items' }
]

const ASSIGNER_OP_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'overwrite', label: 'Overwrite' },
  { value: 'append', label: 'Append to list' },
  { value: 'extend', label: 'Extend list' },
  { value: 'clear', label: 'Clear value' },
  { value: 'add', label: 'Add (+)' },
  { value: 'subtract', label: 'Subtract (−)' },
  { value: 'multiply', label: 'Multiply (×)' },
  { value: 'divide', label: 'Divide (÷)' }
]

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
}

function resolveBlockAccent(nodeType: string): string {
  const found = Object.entries(BLOCK_ACCENT_COLORS).find(([key]) => key === nodeType)
  return found ? found[1] : 'var(--kumi-info)'
}

function isConditionOperator(value: string): value is ConditionOperator {
  const canonical = normalizeConditionOperator(value)
  return STUDIO_CONDITION_OPERATORS.some((op) => op.value === canonical)
}

function toCanonicalConditionOperator(value: string): ConditionOperator {
  const canonical = normalizeConditionOperator(value)
  if (isConditionOperator(canonical)) return canonical
  return 'is'
}

function isStartFieldType(value: string): value is StartFieldType {
  return (
    value === 'text' ||
    value === 'paragraph' ||
    value === 'number' ||
    value === 'select' ||
    value === 'boolean' ||
    value === 'file' ||
    value === 'object'
  )
}

function isValueType(value: string): value is WorkflowVariableValueType {
  return (
    value === 'string' ||
    value === 'number' ||
    value === 'boolean' ||
    value === 'object' ||
    value === 'array' ||
    value === 'file' ||
    value === 'any'
  )
}

function isSimpleValueType(value: string): value is ExtractorParameter['type'] {
  return (
    value === 'string' ||
    value === 'number' ||
    value === 'boolean' ||
    value === 'array' ||
    value === 'object'
  )
}

function isErrorStrategy(value: string): value is NodeErrorStrategy {
  return value === 'none' || value === 'default-value' || value === 'fail-branch'
}

function isHttpMethod(value: string): value is HttpMethod {
  return (
    value === 'GET' ||
    value === 'POST' ||
    value === 'PUT' ||
    value === 'PATCH' ||
    value === 'DELETE'
  )
}

function isHttpAuthType(value: string): value is HttpAuthType {
  return value === 'none' || value === 'bearer' || value === 'api-key' || value === 'basic'
}

function isHttpBodyType(value: string): value is HttpBodyType {
  return (
    value === 'none' ||
    value === 'json' ||
    value === 'form-data' ||
    value === 'x-www-form-urlencoded' ||
    value === 'raw'
  )
}

function isAggregatorMode(value: string): value is AggregatorMode {
  return (
    value === 'first-non-empty' ||
    value === 'merge-list' ||
    value === 'merge-object' ||
    value === 'concat'
  )
}

function isAssignerOp(value: string): value is AssignerOperation {
  return (
    value === 'overwrite' ||
    value === 'clear' ||
    value === 'append' ||
    value === 'extend' ||
    value === 'add' ||
    value === 'subtract' ||
    value === 'multiply' ||
    value === 'divide'
  )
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

function computeJsonDiagnostics(raw: string): readonly CodeEditorDiagnostic[] {
  const trimmed = raw.trim()
  if (!trimmed) return []
  // Replace {{var}} template expressions with JSON-safe placeholder before syntax check.
  const sanitized = trimmed.replace(/"\{\{[^}]+\}\}"/g, '"__var__"').replace(/\{\{[^}]+\}\}/g, '0')
  try {
    JSON.parse(sanitized)
    return []
  } catch (err) {
    return [
      {
        line: 1,
        severity: 'error',
        source: 'JSON',
        message: err instanceof Error ? err.message : 'Invalid JSON syntax'
      }
    ]
  }
}

function AutoGrowDescriptionInput({
  value,
  onChange
}: {
  readonly value: string
  readonly onChange: (next: string) => void
}): ReactNode {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.max(24, el.scrollHeight)}px`
  }, [value])

  return (
    <textarea
      ref={textareaRef}
      rows={1}
      value={value}
      title={value || 'Add description…'}
      aria-label="Node description"
      placeholder="Add description…"
      onChange={(event) => onChange(event.target.value)}
      className="mt-0 min-h-[26px] w-full shrink-0 resize-none overflow-hidden rounded-kumi-md border border-transparent bg-transparent px-2 py-1 text-[11.5px] leading-snug text-kumi-fg-muted outline-none transition-colors hover:bg-kumi-surface-subtle focus:border-kumi-ring/55 focus:bg-kumi-surface focus:text-kumi-fg"
    />
  )
}

export function NodeConfigPanel({
  node,
  upstreamGroups,
  containerChildGroups,
  availableDatasets,
  activeTab,
  onActiveTabChange,
  singleStepRunTab,
  onSingleStepRunTabChange,
  lastRun,
  singleStepInputFields,
  singleStepInputHint,
  headerMenuItems,
  onUpdateTitle,
  onUpdateDescription,
  onUpdateData,
  onRunStep,
  onStopStep,
  onClearLastRun,
  onRerunFromStep,
  onFocusNode,
  onClose
}: NodeConfigPanelProps): ReactNode {
  const outputs = getWorkflowNodeOutputsSchema(node)
  const accentColor = resolveBlockAccent(node.type)
  const icon = getBlockIcon(node.type)

  return (
    <WorkflowNodeDrawer
      nodeId={node.id}
      appearance="floating"
      title={node.title}
      onTitleChange={onUpdateTitle}
      description={activeTab === 'last-run' ? node.description : undefined}
      icon={icon}
      accentColor={accentColor}
      headerMenuItems={headerMenuItems}
      onRunStep={() => {
        onActiveTabChange('last-run')
        onRunStep()
      }}
      onClose={onClose}
      tabs={[
        { id: 'settings', label: 'Settings' },
        {
          id: 'last-run',
          label: 'Last Run',
          badge:
            lastRun?.status === 'success' ? 'OK' : lastRun?.status === 'error' ? 'ERR' : undefined
        }
      ]}
      activeTab={activeTab}
      onTabChange={(nextTab) => {
        if (nextTab === 'settings' || nextTab === 'last-run') {
          onActiveTabChange(nextTab)
        }
      }}
      outputs={activeTab === 'settings' ? outputs : undefined}
      className="h-full w-full"
    >
      {activeTab === 'last-run' ? (
        <div className="flex h-full min-h-0 flex-col">
          {singleStepInputHint && singleStepRunTab === 'input' ? (
            <div
              role="status"
              className="mx-3 mt-2.5 flex items-start gap-2 rounded-kumi-md border border-kumi-info/35 bg-kumi-info/10 px-2.5 py-2 text-[11px] leading-snug text-kumi-fg"
            >
              <Info size={13} className="mt-0.5 shrink-0 text-kumi-info" aria-hidden="true" />
              <span>{singleStepInputHint}</span>
            </div>
          ) : null}
          <WorkflowRunPanel
            key={node.id}
            mode="single-step"
            targetNode={{ id: node.id, title: node.title, icon }}
            inputFields={singleStepInputFields}
            run={lastRun}
            activeTab={singleStepRunTab}
            onActiveTabChange={onSingleStepRunTabChange}
            onRun={(inputs) => onRunStep(inputs)}
            onStop={onStopStep}
            onClearRun={onClearLastRun}
            onFocusNode={onFocusNode}
            onRerunFromStep={onRerunFromStep}
            renderPayload={renderJsonPayload}
            className="min-h-0 flex-1 border-0"
          />
        </div>
      ) : (
        <>
          <AutoGrowDescriptionInput value={node.description ?? ''} onChange={onUpdateDescription} />
          <NodeSettingsBody
            node={node}
            upstreamGroups={upstreamGroups}
            containerChildGroups={containerChildGroups}
            availableDatasets={availableDatasets}
            onUpdateData={onUpdateData}
          />
        </>
      )}
    </WorkflowNodeDrawer>
  )
}

function NodeSettingsBody({
  node,
  upstreamGroups,
  containerChildGroups,
  availableDatasets,
  onUpdateData
}: {
  readonly node: CanvasNode
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly containerChildGroups: readonly WorkflowVariableGroup[]
  readonly availableDatasets: readonly KnowledgeDatasetOption[]
  readonly onUpdateData: (nextData: unknown) => void
}): ReactNode {
  switch (node.type) {
    case 'start':
      // Why: Registry guarantees start nodes store StartNodeData.
      return <StartSettings data={node.data as StartNodeData} onUpdate={onUpdateData} />
    case 'knowledge':
      // Why: Registry guarantees knowledge nodes store KnowledgeNodeData.
      return (
        <KnowledgeSettings
          data={node.data as KnowledgeNodeData}
          upstreamGroups={upstreamGroups}
          availableDatasets={availableDatasets}
          onUpdate={onUpdateData}
        />
      )
    case 'classifier':
      // Why: Registry guarantees classifier nodes store ClassifierNodeData.
      return (
        <ClassifierSettings
          data={node.data as ClassifierNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'parameter-extractor':
      // Why: Registry guarantees parameter-extractor nodes store ParameterExtractorNodeData.
      return (
        <ParameterExtractorSettings
          data={node.data as ParameterExtractorNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'if-else':
      // Why: Registry guarantees if-else nodes store IfElseNodeData.
      return (
        <IfElseSettings
          data={node.data as IfElseNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'llm':
      // Why: Registry guarantees llm nodes store LlmNodeData.
      return (
        <LlmSettings
          data={node.data as LlmNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'code':
      // Why: Registry guarantees code nodes store CodeNodeData.
      return (
        <CodeSettings
          data={node.data as CodeNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'template':
      // Why: Registry guarantees template nodes store TemplateNodeData.
      return (
        <TemplateSettings
          data={node.data as TemplateNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'aggregator':
      // Why: Registry guarantees aggregator nodes store AggregatorNodeData.
      return (
        <AggregatorSettings
          data={node.data as AggregatorNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'http':
      // Why: Registry guarantees http nodes store HttpNodeData.
      return (
        <HttpSettings
          data={node.data as HttpNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'iteration':
      // Why: Registry guarantees iteration nodes store IterationNodeData.
      return (
        <IterationSettings
          data={node.data as IterationNodeData}
          upstreamGroups={upstreamGroups}
          containerChildGroups={containerChildGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'loop':
      // Why: Registry guarantees loop nodes store LoopNodeData.
      return (
        <LoopSettings
          node={node}
          data={node.data as LoopNodeData}
          upstreamGroups={upstreamGroups}
          containerChildGroups={containerChildGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'assigner':
      // Why: Registry guarantees assigner nodes store AssignerNodeData.
      return (
        <AssignerSettings
          data={node.data as AssignerNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'answer':
      // Why: Registry guarantees answer nodes store AnswerNodeData.
      return (
        <AnswerSettings
          data={node.data as AnswerNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    case 'end':
      // Why: Registry guarantees end nodes store EndNodeData.
      return (
        <EndSettings
          data={node.data as EndNodeData}
          upstreamGroups={upstreamGroups}
          onUpdate={onUpdateData}
        />
      )
    default:
      return (
        <p className="text-xs text-kumi-fg-muted">
          No additional settings required for this node type.
        </p>
      )
  }
}

function StartSettings({
  data,
  onUpdate
}: {
  readonly data: StartNodeData
  readonly onUpdate: (next: StartNodeData) => void
}): ReactNode {
  const fields = data.fields ?? []

  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>()
    for (const f of fields) {
      const k = f.name.trim()
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    return new Set(
      Array.from(counts.entries())
        .filter(([, c]) => c > 1)
        .map(([k]) => k)
    )
  }, [fields])

  const addField = () => {
    const idx = fields.length + 1
    onUpdate({
      fields: [
        ...fields,
        {
          id: makeUid('field'),
          name: `input_${idx}`,
          label: `Input ${idx}`,
          type: 'text',
          required: false,
          defaultValue: ''
        }
      ]
    })
  }

  const moveField = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= fields.length) return
    const copy = [...fields]
    const current = copy[index]
    const swap = copy[target]
    if (!current || !swap) return
    copy[index] = swap
    copy[target] = current
    onUpdate({ fields: copy })
  }

  return (
    <WorkflowSection
      title="Input Fields"
      badge={fields.length}
      hint="Schema of parameters accepted when triggering this workflow."
      action={
        <button
          type="button"
          onClick={addField}
          className="inline-flex h-6 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover"
        >
          <Plus size={11.5} aria-hidden="true" />
          <span>Add field</span>
        </button>
      }
    >
      <div className="flex flex-col gap-2.5">
        {fields.map((field, index) => {
          const isDup = duplicateNames.has(field.name.trim())
          const options = field.options ?? []
          return (
            <div
              key={field.id}
              className="flex flex-col gap-2 rounded-kumi-lg border border-kumi-border/85 bg-kumi-surface-subtle/45 p-2.5"
            >
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={field.name}
                  aria-label="Variable key"
                  placeholder="variable_key"
                  onChange={(event) =>
                    onUpdate({
                      fields: fields.map((f) =>
                        f.id === field.id
                          ? { ...f, name: event.target.value.replace(/[^a-zA-Z0-9_]/g, '_') }
                          : f
                      )
                    })
                  }
                  className={`h-7 min-w-0 flex-1 rounded-kumi-md border bg-kumi-surface px-2 font-mono text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring/65 ${
                    isDup ? 'border-kumi-danger' : 'border-kumi-border'
                  }`}
                />
                <div className="w-28 flex-shrink-0">
                  <WorkflowOptionSelect
                    value={field.type}
                    options={START_FIELD_TYPE_OPTIONS}
                    size="sm"
                    ariaLabel="Field type"
                    onValueChange={(next) => {
                      if (!isStartFieldType(next)) return
                      onUpdate({
                        fields: fields.map((f) =>
                          f.id === field.id
                            ? {
                                ...f,
                                type: next,
                                defaultValue:
                                  next === 'boolean'
                                    ? false
                                    : next === 'number'
                                      ? 0
                                      : next === 'select'
                                        ? (f.options?.[0] ?? 'Option A')
                                        : '',
                                options:
                                  next === 'select'
                                    ? f.options && f.options.length > 0
                                      ? f.options
                                      : ['Option A', 'Option B']
                                    : f.options
                              }
                            : f
                        )
                      })
                    }}
                  />
                </div>
                <button
                  type="button"
                  disabled={index === 0}
                  aria-label={`Move ${field.name} up`}
                  onClick={() => moveField(index, -1)}
                  className="inline-flex h-6 w-5 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-35"
                >
                  <ArrowUp size={11} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={index === fields.length - 1}
                  aria-label={`Move ${field.name} down`}
                  onClick={() => moveField(index, 1)}
                  className="inline-flex h-6 w-5 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-35"
                >
                  <ArrowDown size={11} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${field.name}`}
                  onClick={() => onUpdate({ fields: fields.filter((f) => f.id !== field.id) })}
                  className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              </div>

              {isDup ? (
                <div className="flex items-center gap-1 text-[10.5px] text-kumi-danger">
                  <AlertCircle size={11} aria-hidden="true" />
                  <span>Duplicate variable key &ldquo;{field.name}&rdquo;</span>
                </div>
              ) : null}

              <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                <input
                  type="text"
                  value={field.label}
                  aria-label="Field label"
                  placeholder="Display label"
                  onChange={(event) =>
                    onUpdate({
                      fields: fields.map((f) =>
                        f.id === field.id ? { ...f, label: event.target.value } : f
                      )
                    })
                  }
                  className="h-7 min-w-0 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-xs text-kumi-fg outline-none focus:border-kumi-ring/65"
                />
                <WorkflowToggleRow
                  label="Required"
                  size="sm"
                  checked={field.required}
                  onCheckedChange={(required) =>
                    onUpdate({
                      fields: fields.map((f) => (f.id === field.id ? { ...f, required } : f))
                    })
                  }
                  className="border-0 bg-transparent px-1 py-0"
                />
              </div>

              {/* Default Value */}
              <div className="flex flex-col gap-1">
                <span className="text-[10.5px] font-medium text-kumi-fg-muted">Default Value</span>
                {field.type === 'boolean' ? (
                  <WorkflowToggleRow
                    label="Default checked"
                    size="sm"
                    checked={Boolean(field.defaultValue)}
                    onCheckedChange={(val) =>
                      onUpdate({
                        fields: fields.map((f) =>
                          f.id === field.id ? { ...f, defaultValue: val } : f
                        )
                      })
                    }
                  />
                ) : field.type === 'select' ? (
                  <WorkflowOptionSelect
                    value={String(field.defaultValue ?? '')}
                    size="sm"
                    placeholder="Select default…"
                    options={options.map((opt) => ({ value: opt, label: opt }))}
                    ariaLabel="Default select value"
                    onValueChange={(val) =>
                      onUpdate({
                        fields: fields.map((f) =>
                          f.id === field.id ? { ...f, defaultValue: val } : f
                        )
                      })
                    }
                  />
                ) : field.type === 'number' ? (
                  <input
                    type="number"
                    value={field.defaultValue === undefined ? '' : String(field.defaultValue)}
                    placeholder="0"
                    aria-label="Default number value"
                    onChange={(event) => {
                      const raw = event.target.value
                      const parsed = raw === '' ? '' : Number(raw)
                      onUpdate({
                        fields: fields.map((f) =>
                          f.id === field.id
                            ? { ...f, defaultValue: Number.isNaN(parsed) ? raw : parsed }
                            : f
                        )
                      })
                    }}
                    className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 font-mono text-xs text-kumi-fg outline-none focus:border-kumi-ring/65"
                  />
                ) : field.type === 'paragraph' || field.type === 'object' ? (
                  <textarea
                    rows={2}
                    value={String(field.defaultValue ?? '')}
                    placeholder={
                      field.type === 'object' ? '{"key": "value"}' : 'Default text value…'
                    }
                    aria-label="Default value"
                    onChange={(event) =>
                      onUpdate({
                        fields: fields.map((f) =>
                          f.id === field.id ? { ...f, defaultValue: event.target.value } : f
                        )
                      })
                    }
                    className="w-full rounded-kumi-md border border-kumi-border bg-kumi-surface p-2 font-mono text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65"
                  />
                ) : (
                  <input
                    type="text"
                    value={String(field.defaultValue ?? '')}
                    placeholder={
                      field.type === 'file' ? 'https://cdn.beacon.io/sample.pdf' : 'Default value…'
                    }
                    aria-label="Default value"
                    onChange={(event) =>
                      onUpdate({
                        fields: fields.map((f) =>
                          f.id === field.id ? { ...f, defaultValue: event.target.value } : f
                        )
                      })
                    }
                    className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-xs text-kumi-fg outline-none focus:border-kumi-ring/65"
                  />
                )}
              </div>

              {field.type === 'text' || field.type === 'paragraph' ? (
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={field.placeholder ?? ''}
                    placeholder="Placeholder…"
                    aria-label="Field placeholder"
                    onChange={(event) =>
                      onUpdate({
                        fields: fields.map((f) =>
                          f.id === field.id ? { ...f, placeholder: event.target.value } : f
                        )
                      })
                    }
                    className="h-7 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65"
                  />
                  <input
                    type="number"
                    min={1}
                    value={field.maxLength ?? ''}
                    placeholder="Max length"
                    aria-label="Max character length"
                    onChange={(event) => {
                      const num = event.target.value ? Number(event.target.value) : undefined
                      onUpdate({
                        fields: fields.map((f) =>
                          f.id === field.id
                            ? { ...f, maxLength: num && num > 0 ? num : undefined }
                            : f
                        )
                      })
                    }}
                    className="h-7 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 font-mono text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65"
                  />
                </div>
              ) : null}

              {/* Option Rows for Select */}
              {field.type === 'select' ? (
                <div className="flex flex-col gap-1.5 border-t border-kumi-border/70 pt-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-medium text-kumi-fg-muted">
                      Option Choices ({options.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdate({
                          fields: fields.map((f) =>
                            f.id === field.id
                              ? { ...f, options: [...options, `Option ${options.length + 1}`] }
                              : f
                          )
                        })
                      }
                      className="inline-flex h-5 items-center gap-0.5 rounded border border-kumi-border bg-kumi-surface px-1.5 text-[10px] font-medium text-kumi-fg hover:bg-kumi-surface-hover"
                    >
                      <Plus size={10} />
                      <span>Option</span>
                    </button>
                  </div>
                  {options.map((opt, optIdx) => (
                    <div key={`${field.id}-opt-${optIdx}`} className="flex items-center gap-1">
                      <input
                        type="text"
                        value={opt}
                        aria-label={`Option ${optIdx + 1}`}
                        onChange={(event) =>
                          onUpdate({
                            fields: fields.map((f) =>
                              f.id === field.id
                                ? {
                                    ...f,
                                    options: options.map((o, i) =>
                                      i === optIdx ? event.target.value : o
                                    )
                                  }
                                : f
                            )
                          })
                        }
                        className="h-7 min-w-0 flex-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65"
                      />
                      {options.length > 1 ? (
                        <button
                          type="button"
                          aria-label={`Remove option ${opt}`}
                          onClick={() =>
                            onUpdate({
                              fields: fields.map((f) =>
                                f.id === field.id
                                  ? { ...f, options: options.filter((_, i) => i !== optIdx) }
                                  : f
                              )
                            })
                          }
                          className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:text-kumi-danger"
                        >
                          <Trash2 size={11} />
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </WorkflowSection>
  )
}

function KnowledgeSettings({
  data,
  upstreamGroups,
  availableDatasets,
  onUpdate
}: {
  readonly data: KnowledgeNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly availableDatasets: readonly KnowledgeDatasetOption[]
  readonly onUpdate: (next: KnowledgeNodeData) => void
}): ReactNode {
  const datasets = data.datasets ?? []
  const datasetCatalog = availableDatasets.length > 0 ? availableDatasets : BEACON_DEFAULT_DATASETS

  const toggleDataset = (id: string) => {
    const exists = datasets.includes(id)
    onUpdate({
      ...data,
      datasets: exists ? datasets.filter((d) => d !== id) : [...datasets, id]
    })
  }

  return (
    <>
      <WorkflowSection
        title="Query Variable"
        hint="Upstream text variable used to search Beacon workspace wiki datasets."
      >
        <WorkflowVariableSelect
          value={data.queryVariable}
          groups={upstreamGroups}
          onChange={(queryVariable) => onUpdate({ ...data, queryVariable })}
        />
      </WorkflowSection>

      <WorkflowSection title="Beacon Wiki Datasets" badge={datasets.length}>
        <div className="flex flex-col gap-1.5">
          {datasetCatalog.map((ds) => {
            const active = datasets.includes(ds.id)
            return (
              <button
                key={ds.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleDataset(ds.id)}
                className={`flex items-center gap-2.5 rounded-kumi-md border px-2.5 py-2 text-start transition-colors ${
                  active
                    ? 'border-kumi-ring/45 bg-kumi-ring/8 text-kumi-fg'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:border-kumi-border-strong hover:text-kumi-fg'
                }`}
              >
                <span
                  className={`inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm ${
                    active
                      ? 'bg-kumi-ring text-kumi-accent-fg'
                      : 'bg-kumi-surface-subtle text-kumi-fg-muted'
                  }`}
                >
                  <Database size={12.5} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-kumi-fg">
                    {ds.label}
                  </span>
                  <span className="block truncate font-mono text-[10px] text-kumi-fg-muted">
                    {ds.category} · {ds.chunks} indexed chunks
                  </span>
                </span>
                {active ? <Check size={13} className="flex-shrink-0 text-kumi-ring" /> : null}
              </button>
            )
          })}
        </div>
      </WorkflowSection>

      <WorkflowSection title="Retrieval Settings" collapsible defaultOpen>
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-kumi-fg-muted">Search Strategy</span>
          <WorkflowSegmentedControl
            value={data.retrievalMode ?? 'hybrid'}
            size="sm"
            ariaLabel="Retrieval search mode"
            options={[
              { value: 'vector', label: 'Vector' },
              { value: 'full-text', label: 'Full-Text' },
              { value: 'hybrid', label: 'Hybrid' }
            ]}
            onValueChange={(next) => {
              if (next === 'vector' || next === 'full-text' || next === 'hybrid') {
                onUpdate({ ...data, retrievalMode: next })
              }
            }}
          />
        </div>
        <WorkflowParameterSlider
          label="Top K"
          hint="Maximum matching chunks returned per query."
          value={data.topK}
          min={1}
          max={20}
          step={1}
          onChange={(topK) => onUpdate({ ...data, topK })}
        />
        <WorkflowParameterSlider
          label="Score Threshold"
          hint="Minimum relevance score required to retain a chunk."
          value={data.scoreThreshold}
          min={0.05}
          max={0.95}
          step={0.05}
          enabled={data.scoreThresholdEnabled ?? true}
          onEnabledChange={(scoreThresholdEnabled) => onUpdate({ ...data, scoreThresholdEnabled })}
          formatValue={(v) => v.toFixed(2)}
          onChange={(scoreThreshold) => onUpdate({ ...data, scoreThreshold })}
        />
        <WorkflowToggleRow
          label="Rerank Model"
          description="Cross-encoder rescoring for higher top-K precision"
          checked={data.rerankEnabled}
          onCheckedChange={(rerankEnabled) => onUpdate({ ...data, rerankEnabled })}
        />
        {data.rerankEnabled ? (
          <WorkflowOptionSelect
            value={data.rerankModel ?? 'beacon-rerank-v2'}
            options={RERANK_MODEL_OPTIONS}
            size="sm"
            ariaLabel="Rerank model"
            onValueChange={(rerankModel) => onUpdate({ ...data, rerankModel })}
          />
        ) : null}
      </WorkflowSection>
    </>
  )
}

function ClassifierSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: ClassifierNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: ClassifierNodeData) => void
}): ReactNode {
  const classes = data.classes ?? []

  return (
    <>
      <WorkflowSection title="Input Variable">
        <WorkflowVariableSelect
          value={data.queryVariable}
          groups={upstreamGroups}
          onChange={(queryVariable) => onUpdate({ ...data, queryVariable })}
        />
      </WorkflowSection>

      <WorkflowSection title="Model & Sampling">
        <WorkflowModelPicker
          modelId={data.model}
          models={STUDIO_MODELS}
          onModelChange={(model) => onUpdate({ ...data, model })}
          parameters={{
            temperature: data.temperature ?? 0.1,
            topP: data.topP ?? 0.85,
            maxTokens: data.maxTokens ?? 256,
            temperatureEnabled: data.temperatureEnabled ?? true,
            topPEnabled: data.topPEnabled ?? false,
            maxTokensEnabled: data.maxTokensEnabled ?? true
          }}
          onParametersChange={(params) =>
            onUpdate({
              ...data,
              temperature: params.temperature,
              topP: params.topP,
              maxTokens: params.maxTokens,
              temperatureEnabled: params.temperatureEnabled,
              topPEnabled: params.topPEnabled,
              maxTokensEnabled: params.maxTokensEnabled
            })
          }
        />
      </WorkflowSection>

      <WorkflowSection
        title="Instructions"
        hint="Optional guidance for disambiguating overlapping intent classes."
      >
        <WorkflowTemplateEditor
          value={data.instructions ?? ''}
          variableGroups={upstreamGroups}
          rows={3}
          placeholder="Guide how the classifier separates classes…"
          ariaLabel="Classifier instructions"
          onChange={(instructions) => onUpdate({ ...data, instructions })}
        />
      </WorkflowSection>

      <WorkflowSection
        title="Intent Classes"
        badge={classes.length}
        action={
          <button
            type="button"
            onClick={() =>
              onUpdate({
                ...data,
                classes: [
                  ...classes,
                  {
                    id: makeUid('class'),
                    name: `Category ${classes.length + 1}`,
                    description: ''
                  }
                ]
              })
            }
            className="inline-flex h-6 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:border-kumi-border-strong hover:bg-kumi-surface-hover"
          >
            <Plus size={11.5} aria-hidden="true" />
            <span>Add Class</span>
          </button>
        }
      >
        <div className="flex flex-col gap-2">
          {classes.map((cls, idx) => (
            <div
              key={cls.id}
              className="flex flex-col gap-1.5 rounded-kumi-md border border-kumi-border/80 bg-kumi-surface-subtle/50 p-2.5"
            >
              <div className="flex items-center gap-2">
                <span className="w-12 flex-shrink-0 font-mono text-[10.5px] font-semibold text-kumi-fg-muted">
                  Class {idx + 1}
                </span>
                <input
                  type="text"
                  value={cls.name}
                  aria-label={`Class ${idx + 1} name`}
                  onChange={(event) =>
                    onUpdate({
                      ...data,
                      classes: classes.map((c) =>
                        c.id === cls.id ? { ...c, name: event.target.value } : c
                      )
                    })
                  }
                  className="h-7 min-w-0 flex-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-xs text-kumi-fg outline-none focus:border-kumi-ring/65"
                />
                {classes.length > 1 ? (
                  <button
                    type="button"
                    aria-label={`Delete ${cls.name}`}
                    onClick={() =>
                      onUpdate({ ...data, classes: classes.filter((c) => c.id !== cls.id) })
                    }
                    className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <input
                type="text"
                value={cls.description ?? ''}
                placeholder="Keywords, examples, or routing criteria…"
                aria-label={`Class ${idx + 1} description`}
                onChange={(event) =>
                  onUpdate({
                    ...data,
                    classes: classes.map((c) =>
                      c.id === cls.id ? { ...c, description: event.target.value } : c
                    )
                  })
                }
                className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65"
              />
            </div>
          ))}
        </div>
      </WorkflowSection>
    </>
  )
}

function ParameterExtractorSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: ParameterExtractorNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: ParameterExtractorNodeData) => void
}): ReactNode {
  const params = data.parameters ?? []

  return (
    <>
      <WorkflowSection title="Input Variable">
        <WorkflowVariableSelect
          value={data.queryVariable}
          groups={upstreamGroups}
          onChange={(queryVariable) => onUpdate({ ...data, queryVariable })}
        />
      </WorkflowSection>

      <WorkflowSection title="Model">
        <WorkflowModelPicker
          modelId={data.model}
          models={STUDIO_MODELS}
          onModelChange={(model) => onUpdate({ ...data, model })}
        />
      </WorkflowSection>

      <WorkflowSection title="Extraction Instructions">
        <WorkflowTemplateEditor
          value={data.instructions}
          variableGroups={upstreamGroups}
          rows={3}
          placeholder="Describe extraction rules and formatting constraints…"
          ariaLabel="Parameter extraction instructions"
          onChange={(instructions) => onUpdate({ ...data, instructions })}
        />
      </WorkflowSection>

      <WorkflowSection
        title="Extraction Parameters"
        badge={params.length}
        action={
          <button
            type="button"
            onClick={() =>
              onUpdate({
                ...data,
                parameters: [
                  ...params,
                  {
                    id: makeUid('param'),
                    name: `field_${params.length + 1}`,
                    type: 'string',
                    description: '',
                    required: false
                  }
                ]
              })
            }
            className="inline-flex h-6 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover"
          >
            <Plus size={11.5} />
            <span>Add Field</span>
          </button>
        }
      >
        <div className="flex flex-col gap-2">
          {params.map((param) => (
            <div
              key={param.id}
              className="flex flex-col gap-1.5 rounded-kumi-md border border-kumi-border/80 bg-kumi-surface-subtle/50 p-2.5"
            >
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={param.name}
                  placeholder="field_name"
                  aria-label="Parameter name"
                  onChange={(event) =>
                    onUpdate({
                      ...data,
                      parameters: params.map((p) =>
                        p.id === param.id
                          ? { ...p, name: event.target.value.replace(/[^a-zA-Z0-9_]/g, '_') }
                          : p
                      )
                    })
                  }
                  className="h-7 min-w-0 flex-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 font-mono text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring/65"
                />
                <div className="w-24 flex-shrink-0">
                  <WorkflowOptionSelect
                    value={param.type}
                    options={VALUE_TYPE_OPTIONS}
                    size="sm"
                    ariaLabel="Parameter type"
                    onValueChange={(next) => {
                      if (!isSimpleValueType(next)) return
                      onUpdate({
                        ...data,
                        parameters: params.map((p) =>
                          p.id === param.id ? { ...p, type: next } : p
                        )
                      })
                    }}
                  />
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${param.name}`}
                  onClick={() =>
                    onUpdate({ ...data, parameters: params.filter((p) => p.id !== param.id) })
                  }
                  className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                >
                  <Trash2 size={12} />
                </button>
              </div>
              <input
                type="text"
                value={param.description}
                placeholder="Field description for extractor…"
                aria-label="Parameter description"
                onChange={(event) =>
                  onUpdate({
                    ...data,
                    parameters: params.map((p) =>
                      p.id === param.id ? { ...p, description: event.target.value } : p
                    )
                  })
                }
                className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65"
              />
              <WorkflowToggleRow
                label="Required field"
                size="sm"
                checked={param.required}
                onCheckedChange={(required) =>
                  onUpdate({
                    ...data,
                    parameters: params.map((p) => (p.id === param.id ? { ...p, required } : p))
                  })
                }
                className="border-0 bg-transparent px-0.5 py-0"
              />
            </div>
          ))}
        </div>
      </WorkflowSection>
    </>
  )
}

function IfElseSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: IfElseNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: IfElseNodeData) => void
}): ReactNode {
  return (
    <WorkflowSection title="Branch Rules" badge={data.cases.length}>
      <WorkflowConditionBuilder
        branches={data.cases}
        operators={STUDIO_CONDITION_OPERATORS}
        variableGroups={upstreamGroups}
        onChange={(nextBranches) =>
          onUpdate({
            cases: nextBranches.map((branch) => ({
              id: branch.id,
              logicalOperator: branch.logicalOperator,
              conditions: branch.conditions.map((cond) => ({
                id: cond.id,
                variable: cond.variable,
                operator: toCanonicalConditionOperator(cond.operator),
                value: cond.value,
                valueMode: cond.valueMode ?? 'constant'
              }))
            }))
          })
        }
      />
    </WorkflowSection>
  )
}

function LlmSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: LlmNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: LlmNodeData) => void
}): ReactNode {
  const schemaDiagnostics = useMemo(
    () =>
      data.responseFormat === 'json' && data.structuredSchema
        ? computeJsonDiagnostics(data.structuredSchema)
        : [],
    [data.responseFormat, data.structuredSchema]
  )

  return (
    <>
      <WorkflowSection title="Model & Parameters">
        <WorkflowModelPicker
          modelId={data.model}
          models={STUDIO_MODELS}
          onModelChange={(model) => onUpdate({ ...data, model })}
          parameters={{
            temperature: data.temperature,
            topP: data.topP,
            maxTokens: data.maxTokens,
            temperatureEnabled: data.temperatureEnabled ?? true,
            topPEnabled: data.topPEnabled ?? true,
            maxTokensEnabled: data.maxTokensEnabled ?? true,
            presencePenalty: data.presencePenalty ?? 0,
            presencePenaltyEnabled: data.presencePenaltyEnabled ?? false,
            frequencyPenalty: data.frequencyPenalty ?? 0,
            frequencyPenaltyEnabled: data.frequencyPenaltyEnabled ?? false,
            stopSequences: data.stopSequences ?? [],
            stopSequencesEnabled: data.stopSequencesEnabled ?? false
          }}
          onParametersChange={(params) =>
            onUpdate({
              ...data,
              temperature: params.temperature,
              topP: params.topP,
              maxTokens: params.maxTokens,
              temperatureEnabled: params.temperatureEnabled,
              topPEnabled: params.topPEnabled,
              maxTokensEnabled: params.maxTokensEnabled,
              presencePenalty: params.presencePenalty,
              presencePenaltyEnabled: params.presencePenaltyEnabled,
              frequencyPenalty: params.frequencyPenalty,
              frequencyPenaltyEnabled: params.frequencyPenaltyEnabled,
              stopSequences: params.stopSequences,
              stopSequencesEnabled: params.stopSequencesEnabled
            })
          }
        />
      </WorkflowSection>

      <WorkflowSection title="Context" hint="Optional retrieval context injected into the prompt.">
        <WorkflowVariableSelect
          value={data.contextVariable}
          groups={upstreamGroups}
          placeholder="Attach retrieval context…"
          onChange={(contextVariable) => onUpdate({ ...data, contextVariable })}
        />
      </WorkflowSection>

      <WorkflowSection title="Prompts" badge={data.messages.length}>
        <WorkflowPromptEditor
          messages={data.messages}
          variableGroups={upstreamGroups}
          onChange={(messages) => onUpdate({ ...data, messages })}
        />
      </WorkflowSection>

      <WorkflowSection title="Vision, Memory & Output" collapsible defaultOpen={false}>
        <WorkflowToggleRow
          label="Vision Input"
          description="Attach an image or file variable to multimodal models"
          checked={Boolean(data.visionEnabled)}
          onCheckedChange={(visionEnabled) => onUpdate({ ...data, visionEnabled })}
        />
        {data.visionEnabled ? (
          <WorkflowVariableSelect
            value={data.visionVariable ?? ''}
            groups={upstreamGroups}
            placeholder="Select image/file variable…"
            onChange={(visionVariable) => onUpdate({ ...data, visionVariable })}
          />
        ) : null}

        <WorkflowToggleRow
          label="Conversation Memory"
          description="Include recent session turns as prompt context"
          checked={Boolean(data.memoryEnabled)}
          onCheckedChange={(memoryEnabled) => onUpdate({ ...data, memoryEnabled })}
        />
        {data.memoryEnabled ? (
          <WorkflowParameterSlider
            label="Memory Window"
            value={data.memoryWindow ?? 6}
            min={1}
            max={20}
            step={1}
            formatValue={(v) => `${v} turns`}
            onChange={(memoryWindow) => onUpdate({ ...data, memoryWindow })}
          />
        ) : null}

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-kumi-fg-muted">Response Format</span>
          <WorkflowSegmentedControl
            value={data.responseFormat ?? 'text'}
            size="sm"
            ariaLabel="LLM response format"
            options={[
              { value: 'text', label: 'Plain Text' },
              { value: 'json', label: 'Structured JSON' }
            ]}
            onValueChange={(fmt) => {
              if (fmt === 'text' || fmt === 'json') {
                onUpdate({
                  ...data,
                  responseFormat: fmt,
                  structuredSchema:
                    fmt === 'json' && !data.structuredSchema
                      ? '{\n  "type": "object",\n  "properties": {\n    "summary": { "type": "string" }\n  },\n  "required": ["summary"]\n}'
                      : data.structuredSchema
                })
              }
            }}
          />
        </div>
        {data.responseFormat === 'json' ? (
          <CodeEditor
            value={data.structuredSchema ?? ''}
            language="json"
            diagnostics={schemaDiagnostics}
            minHeight={120}
            maxHeight={220}
            statusBar={false}
            ariaLabel="Structured output JSON schema"
            onValueChange={(structuredSchema) => onUpdate({ ...data, structuredSchema })}
          />
        ) : null}
      </WorkflowSection>

      <WorkflowSection title="Retry & Fallback" collapsible defaultOpen={false}>
        <WorkflowToggleRow
          label="Retry on failure"
          description="Automatically retry transient provider errors"
          checked={data.retryEnabled}
          onCheckedChange={(retryEnabled) => onUpdate({ ...data, retryEnabled })}
        />
        {data.retryEnabled ? (
          <WorkflowParameterSlider
            label="Max Retries"
            value={data.maxRetries}
            min={1}
            max={3}
            step={1}
            onChange={(maxRetries) => onUpdate({ ...data, maxRetries })}
          />
        ) : null}
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-kumi-fg-muted">Error Handling</span>
          <WorkflowOptionSelect
            value={data.errorStrategy}
            options={ERROR_STRATEGY_OPTIONS}
            ariaLabel="Error handling strategy"
            onValueChange={(next) => {
              if (isErrorStrategy(next)) {
                onUpdate({ ...data, errorStrategy: next })
              }
            }}
          />
        </div>
        {data.errorStrategy === 'default-value' ? (
          <textarea
            value={data.defaultOutputText}
            rows={2}
            placeholder="Fallback output text…"
            aria-label="Fallback output text"
            onChange={(event) => onUpdate({ ...data, defaultOutputText: event.target.value })}
            className="w-full rounded-kumi-md border border-kumi-border bg-kumi-surface p-2 text-xs text-kumi-fg outline-none focus:border-kumi-ring/65"
          />
        ) : null}
      </WorkflowSection>
    </>
  )
}

function CodeSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: CodeNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: CodeNodeData) => void
}): ReactNode {
  const handleLanguageSwitch = (nextLang: CodeNodeLanguage) => {
    if (nextLang === data.language) return
    const trimmed = data.code.trim()
    const isUntouchedStarter =
      trimmed.length === 0 ||
      Object.values(CODE_STARTER_TEMPLATES).some((tpl) => tpl.trim() === trimmed)
    onUpdate({
      ...data,
      language: nextLang,
      code: isUntouchedStarter ? CODE_STARTER_TEMPLATES[nextLang] : data.code
    })
  }

  return (
    <>
      <WorkflowSection title="Input Variables" badge={data.inputs.length}>
        <WorkflowKeyValueEditor
          entries={data.inputs.map((inp) => ({ id: inp.id, key: inp.name, value: inp.variable }))}
          valueMode="variable"
          variableGroups={upstreamGroups}
          keyPlaceholder="arg_name"
          valuePlaceholder="Bind variable…"
          addLabel="Add input"
          onChange={(rows) =>
            onUpdate({
              ...data,
              inputs: rows.map((r) => ({ id: r.id, name: r.key, variable: r.value }))
            })
          }
        />
      </WorkflowSection>

      <WorkflowSection
        title="Code"
        action={
          <div className="flex items-center gap-1.5">
            <WorkflowSegmentedControl
              value={data.language}
              size="sm"
              ariaLabel="Code language"
              options={[
                { value: 'python', label: 'Py' },
                { value: 'javascript', label: 'JS' },
                { value: 'typescript', label: 'TS' }
              ]}
              onValueChange={(lang) => {
                if (lang === 'python' || lang === 'javascript' || lang === 'typescript') {
                  handleLanguageSwitch(lang)
                }
              }}
            />
            <button
              type="button"
              title="Reset to language starter template"
              aria-label="Reset to starter template"
              onClick={() => onUpdate({ ...data, code: CODE_STARTER_TEMPLATES[data.language] })}
              className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm border border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg"
            >
              <RotateCcw size={11} />
            </button>
          </div>
        }
      >
        <CodeEditor
          value={data.code}
          language={data.language}
          minHeight={180}
          maxHeight={300}
          tabSize={data.language === 'python' ? 4 : 2}
          ariaLabel="Code node source"
          onValueChange={(code) => onUpdate({ ...data, code })}
        />
      </WorkflowSection>

      <WorkflowSection title="Output Schema" badge={data.outputs.length}>
        <WorkflowKeyValueEditor
          entries={data.outputs.map((o) => ({ id: o.id, key: o.name, value: '', type: o.type }))}
          typeOptions={VALUE_TYPE_OPTIONS}
          keyPlaceholder="output_key"
          addLabel="Add output field"
          onChange={(rows) =>
            onUpdate({
              ...data,
              outputs: rows.map((r) => ({
                id: r.id,
                name: r.key,
                type: r.type && isValueType(r.type) ? r.type : 'string'
              }))
            })
          }
        />
      </WorkflowSection>

      <WorkflowSection title="Error Handling" collapsible defaultOpen={false}>
        <WorkflowOptionSelect
          value={data.errorStrategy ?? 'none'}
          options={ERROR_STRATEGY_OPTIONS}
          ariaLabel="Code error handling strategy"
          onValueChange={(next) => {
            if (isErrorStrategy(next)) {
              onUpdate({ ...data, errorStrategy: next })
            }
          }}
        />
        {data.errorStrategy === 'default-value' ? (
          <textarea
            value={data.defaultOutputText ?? ''}
            rows={2}
            placeholder="Fallback output text…"
            aria-label="Fallback output text"
            onChange={(event) => onUpdate({ ...data, defaultOutputText: event.target.value })}
            className="w-full rounded-kumi-md border border-kumi-border bg-kumi-surface p-2 text-xs text-kumi-fg outline-none focus:border-kumi-ring/65"
          />
        ) : null}
      </WorkflowSection>
    </>
  )
}

function TemplateSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: TemplateNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: TemplateNodeData) => void
}): ReactNode {
  const mergedGroups = useMemo<readonly WorkflowVariableGroup[]>(() => {
    const aliasVars = (data.inputs ?? [])
      .filter((inp) => inp.name.trim().length > 0)
      .map((inp) => ({
        key: inp.name.trim(),
        name: inp.name.trim(),
        label: inp.name.trim(),
        type: 'any' as const,
        scope: 'node' as const,
        description: inp.variable ? `Alias for ${inp.variable}` : 'Local template alias'
      }))
    if (aliasVars.length === 0) return upstreamGroups
    return [
      {
        id: 'template:aliases',
        title: 'Template Aliases',
        scope: 'node',
        variables: aliasVars
      },
      ...upstreamGroups
    ]
  }, [data.inputs, upstreamGroups])

  return (
    <>
      <WorkflowSection title="Input Aliases" badge={data.inputs.length}>
        <WorkflowKeyValueEditor
          entries={data.inputs.map((inp) => ({ id: inp.id, key: inp.name, value: inp.variable }))}
          valueMode="variable"
          variableGroups={upstreamGroups}
          keyPlaceholder="alias"
          valuePlaceholder="Bind variable…"
          addLabel="Add alias"
          onChange={(rows) =>
            onUpdate({
              ...data,
              inputs: rows.map((r) => ({ id: r.id, name: r.key, variable: r.value }))
            })
          }
        />
      </WorkflowSection>

      <WorkflowSection
        title="Template Body"
        hint="Type / or { to insert variables. Supports {% for x in list %} blocks and | filters."
      >
        <WorkflowTemplateEditor
          value={data.template}
          variableGroups={mergedGroups}
          rows={7}
          placeholder="Write template with {{alias}} or {{node.output}}…"
          ariaLabel="Template content"
          onChange={(template) => onUpdate({ ...data, template })}
        />
      </WorkflowSection>
    </>
  )
}

function AggregatorSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: AggregatorNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: AggregatorNodeData) => void
}): ReactNode {
  const vars = data.variables ?? []
  const rowIdsRef = useRef<string[]>([])
  while (rowIdsRef.current.length < vars.length) {
    rowIdsRef.current.push(makeUid('agg-row'))
  }
  if (rowIdsRef.current.length > vars.length) {
    rowIdsRef.current = rowIdsRef.current.slice(0, vars.length)
  }

  return (
    <>
      <WorkflowSection title="Aggregation Mode">
        <WorkflowOptionSelect
          value={data.mode ?? 'first-non-empty'}
          options={AGGREGATOR_MODE_OPTIONS}
          ariaLabel="Aggregation mode"
          onValueChange={(next) => {
            if (isAggregatorMode(next)) {
              onUpdate({ ...data, mode: next })
            }
          }}
        />
      </WorkflowSection>

      <WorkflowSection
        title="Branch Variables"
        badge={vars.length}
        hint="Candidate upstream variables merged according to the selected mode."
        action={
          <button
            type="button"
            onClick={() => {
              rowIdsRef.current.push(makeUid('agg-row'))
              onUpdate({ ...data, variables: [...vars, ''] })
            }}
            className="inline-flex h-6 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:border-kumi-border-strong hover:bg-kumi-surface-hover"
          >
            <Plus size={11.5} aria-hidden="true" />
            <span>Add</span>
          </button>
        }
      >
        <div className="flex flex-col gap-1.5">
          {vars.map((varKey, idx) => (
            <div
              key={rowIdsRef.current[idx] ?? `agg-row-${idx}`}
              className="flex items-center gap-1.5"
            >
              <WorkflowVariableSelect
                value={varKey}
                groups={upstreamGroups}
                onChange={(nextKey) =>
                  onUpdate({
                    ...data,
                    variables: vars.map((v, i) => (i === idx ? nextKey : v))
                  })
                }
              />
              {vars.length > 1 ? (
                <button
                  type="button"
                  aria-label="Remove variable"
                  onClick={() => {
                    rowIdsRef.current = rowIdsRef.current.filter((_, i) => i !== idx)
                    onUpdate({ ...data, variables: vars.filter((_, i) => i !== idx) })
                  }}
                  className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </WorkflowSection>

      <WorkflowSection title="Output Type">
        <WorkflowOptionSelect
          value={data.outputType}
          options={VALUE_TYPE_OPTIONS}
          ariaLabel="Aggregated output type"
          onValueChange={(next) => {
            if (isValueType(next)) {
              onUpdate({ ...data, outputType: next })
            }
          }}
        />
      </WorkflowSection>
    </>
  )
}

function HttpSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: HttpNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: HttpNodeData) => void
}): ReactNode {
  const [subTab, setSubTab] = useState<'headers' | 'params' | 'body' | 'auth'>('headers')
  const [curlOpen, setCurlOpen] = useState(false)
  const [curlDraft, setCurlDraft] = useState('')
  const [curlError, setCurlError] = useState<string | null>(null)
  const [jsonCopied, setJsonCopied] = useState(false)

  const jsonDiagnostics = useMemo(
    () => (data.bodyType === 'json' ? computeJsonDiagnostics(data.body) : []),
    [data.body, data.bodyType]
  )

  const handleImportCurl = () => {
    const parsed = parseCurlCommand(curlDraft)
    if ('error' in parsed) {
      setCurlError(parsed.error)
      return
    }
    onUpdate({
      ...data,
      method: parsed.method,
      url: parsed.url,
      authType: parsed.authType,
      authValue: parsed.authValue,
      authHeader: parsed.authHeader ?? data.authHeader,
      authUsername: parsed.authUsername ?? data.authUsername,
      headers: parsed.headers,
      params: parsed.params,
      bodyType: parsed.bodyType,
      body: parsed.body,
      bodyFields: parsed.bodyFields ?? data.bodyFields
    })
    setCurlDraft('')
    setCurlError(null)
    setCurlOpen(false)
  }

  return (
    <>
      <WorkflowSection
        title="API Endpoint"
        action={
          <button
            type="button"
            onClick={() => {
              setCurlOpen((prev) => !prev)
              setCurlError(null)
            }}
            className="inline-flex h-6 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[10.5px] font-medium text-kumi-fg hover:bg-kumi-surface-hover"
          >
            <Terminal size={11} aria-hidden="true" />
            <span>Import cURL</span>
          </button>
        }
      >
        {curlOpen ? (
          <div className="mb-2 flex flex-col gap-1.5 rounded-kumi-md border border-kumi-ring/40 bg-kumi-surface-subtle p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-kumi-fg">Import cURL Command</span>
              <button
                type="button"
                aria-label="Close cURL import"
                onClick={() => setCurlOpen(false)}
                className="inline-flex h-5 w-5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:text-kumi-fg"
              >
                <X size={11} />
              </button>
            </div>
            <textarea
              rows={3}
              value={curlDraft}
              spellCheck={false}
              placeholder={
                'curl -X POST https://api.beacon.io/v1/alerts -H "Authorization: Bearer {{env.webhook_api_key}}" -d \'{"ok":true}\''
              }
              aria-label="cURL command"
              onChange={(event) => {
                setCurlDraft(event.target.value)
                setCurlError(null)
              }}
              className="w-full rounded-kumi-md border border-kumi-border bg-kumi-surface p-2 font-mono text-[10.5px] text-kumi-fg outline-none focus:border-kumi-ring"
            />
            {curlError ? <div className="text-[10.5px] text-kumi-danger">{curlError}</div> : null}
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setCurlOpen(false)}
                className="h-7 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11px] text-kumi-fg-muted hover:text-kumi-fg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportCurl}
                className="h-7 rounded-kumi-md bg-kumi-accent px-2.5 text-[11px] font-semibold text-kumi-accent-fg hover:opacity-90"
              >
                Apply cURL
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-[88px_1fr] items-start gap-1.5">
          <WorkflowOptionSelect
            value={data.method}
            options={HTTP_METHOD_OPTIONS}
            size="sm"
            ariaLabel="HTTP method"
            className={`font-mono font-semibold ${HTTP_METHOD_COLORS[data.method]}`}
            onValueChange={(method) => {
              if (isHttpMethod(method)) onUpdate({ ...data, method })
            }}
          />
          <WorkflowTemplateEditor
            value={data.url}
            variableGroups={upstreamGroups}
            multiline={false}
            placeholder="https://api.beacon.io/v1/…"
            ariaLabel="Request URL"
            className="[&_.kumi-wf-tpl-backdrop]:pe-8 [&_.kumi-wf-tpl-input]:pe-8"
            onChange={(url) => onUpdate({ ...data, url })}
          />
        </div>
      </WorkflowSection>

      <WorkflowSection title="Request Payload">
        <WorkflowSegmentedControl
          value={subTab}
          size="sm"
          ariaLabel="HTTP configuration tabs"
          options={[
            { value: 'headers', label: `Headers (${data.headers.length})` },
            { value: 'params', label: `Params (${data.params.length})` },
            { value: 'body', label: 'Body' },
            { value: 'auth', label: 'Auth' }
          ]}
          onValueChange={(next) => {
            if (next === 'headers' || next === 'params' || next === 'body' || next === 'auth') {
              setSubTab(next)
            }
          }}
        />

        {subTab === 'headers' ? (
          <WorkflowKeyValueEditor
            entries={data.headers}
            valueMode="template"
            variableGroups={upstreamGroups}
            keyPlaceholder="Header"
            valuePlaceholder="Value or {{env.key}}"
            addLabel="Add header"
            className="[&_.kumi-wf-kv-row]:gap-2 [&_.kumi-wf-tpl-backdrop]:pe-9 [&_.kumi-wf-tpl-input]:pe-9"
            onChange={(headers) =>
              onUpdate({
                ...data,
                headers: headers.map((h) => ({ id: h.id, key: h.key, value: h.value }))
              })
            }
          />
        ) : subTab === 'params' ? (
          <WorkflowKeyValueEditor
            entries={data.params}
            valueMode="template"
            variableGroups={upstreamGroups}
            keyPlaceholder="Param"
            valuePlaceholder="Value or {{var}}"
            addLabel="Add query param"
            className="[&_.kumi-wf-kv-row]:gap-2 [&_.kumi-wf-tpl-backdrop]:pe-9 [&_.kumi-wf-tpl-input]:pe-9"
            onChange={(params) =>
              onUpdate({
                ...data,
                params: params.map((p) => ({ id: p.id, key: p.key, value: p.value }))
              })
            }
          />
        ) : subTab === 'body' ? (
          <div className="flex flex-col gap-2">
            <WorkflowOptionSelect
              value={data.bodyType}
              options={HTTP_BODY_OPTIONS}
              size="sm"
              ariaLabel="Body format"
              onValueChange={(bodyType) => {
                if (isHttpBodyType(bodyType)) onUpdate({ ...data, bodyType })
              }}
            />
            {data.bodyType === 'json' ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="min-w-0 flex-1">
                    <WorkflowVariableSelect
                      value=""
                      groups={upstreamGroups}
                      placeholder="Insert {{variable}} into JSON…"
                      onChange={(varKey) => {
                        if (!varKey) return
                        onUpdate({ ...data, body: `${data.body}{{${varKey}}}` })
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Copy JSON body"
                    onClick={() => {
                      void navigator.clipboard
                        ?.writeText(data.body)
                        .then(() => {
                          setJsonCopied(true)
                          window.setTimeout(() => setJsonCopied(false), 1200)
                        })
                        .catch(() => {
                          // Why: Clipboard permission may be restricted in headless contexts.
                        })
                    }}
                    className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg"
                  >
                    {jsonCopied ? <Check size={11.5} /> : <Copy size={11.5} />}
                  </button>
                </div>
                <CodeEditor
                  value={data.body}
                  language="json"
                  diagnostics={jsonDiagnostics}
                  minHeight={140}
                  maxHeight={240}
                  statusBar={false}
                  ariaLabel="JSON request body"
                  onFormat={(raw) => {
                    try {
                      return JSON.stringify(JSON.parse(raw), null, 2)
                    } catch {
                      // Why: Leave template JSON containing {{var}} tokens unchanged if unparseable.
                      return raw
                    }
                  }}
                  onValueChange={(body) => onUpdate({ ...data, body })}
                />
              </div>
            ) : data.bodyType === 'form-data' || data.bodyType === 'x-www-form-urlencoded' ? (
              <WorkflowKeyValueEditor
                entries={data.bodyFields ?? []}
                valueMode="template"
                variableGroups={upstreamGroups}
                keyPlaceholder="field_name"
                valuePlaceholder="Value or {{var}}"
                addLabel="Add form field"
                className="[&_.kumi-wf-kv-row]:gap-2 [&_.kumi-wf-tpl-backdrop]:pe-9 [&_.kumi-wf-tpl-input]:pe-9"
                onChange={(rows) =>
                  onUpdate({
                    ...data,
                    bodyFields: rows.map((r) => ({ id: r.id, key: r.key, value: r.value }))
                  })
                }
              />
            ) : data.bodyType === 'raw' ? (
              <WorkflowTemplateEditor
                value={data.body}
                variableGroups={upstreamGroups}
                rows={5}
                placeholder="Raw request body with {{variables}}…"
                ariaLabel="Raw request body"
                onChange={(body) => onUpdate({ ...data, body })}
              />
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <WorkflowOptionSelect
              value={data.authType}
              options={HTTP_AUTH_OPTIONS}
              ariaLabel="Authentication type"
              onValueChange={(authType) => {
                if (isHttpAuthType(authType)) onUpdate({ ...data, authType })
              }}
            />
            {data.authType === 'api-key' ? (
              <div className="flex flex-col gap-1.5">
                <input
                  type="text"
                  value={data.authHeader ?? 'X-API-Key'}
                  placeholder="X-API-Key"
                  aria-label="Custom API key header name"
                  onChange={(event) => onUpdate({ ...data, authHeader: event.target.value })}
                  className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 font-mono text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65"
                />
                <WorkflowTemplateEditor
                  value={data.authValue}
                  variableGroups={upstreamGroups}
                  multiline={false}
                  placeholder="{{env.webhook_api_key}}"
                  ariaLabel="API key value"
                  onChange={(authValue) => onUpdate({ ...data, authValue })}
                />
              </div>
            ) : data.authType === 'basic' ? (
              <div className="flex flex-col gap-1.5">
                <WorkflowTemplateEditor
                  value={data.authUsername ?? ''}
                  variableGroups={upstreamGroups}
                  multiline={false}
                  placeholder="Username or {{env.basic_user}}"
                  ariaLabel="Basic auth username"
                  onChange={(authUsername) => onUpdate({ ...data, authUsername })}
                />
                <WorkflowTemplateEditor
                  value={data.authValue}
                  variableGroups={upstreamGroups}
                  multiline={false}
                  placeholder="Password or {{env.webhook_api_key}}"
                  ariaLabel="Basic auth password"
                  onChange={(authValue) => onUpdate({ ...data, authValue })}
                />
              </div>
            ) : data.authType === 'bearer' ? (
              <WorkflowTemplateEditor
                value={data.authValue}
                variableGroups={upstreamGroups}
                multiline={false}
                placeholder="{{env.webhook_api_key}}"
                ariaLabel="Bearer token value"
                onChange={(authValue) => onUpdate({ ...data, authValue })}
              />
            ) : null}
          </div>
        )}
      </WorkflowSection>

      <WorkflowSection title="Timeout, Retry & Error Handling" collapsible defaultOpen>
        <WorkflowParameterSlider
          label="Timeout"
          value={data.timeoutMs}
          min={500}
          max={30000}
          step={500}
          formatValue={(ms) => `${(ms / 1000).toFixed(1)}s`}
          onChange={(timeoutMs) => onUpdate({ ...data, timeoutMs })}
        />
        <WorkflowToggleRow
          label="Retry on failure"
          description="Retry network timeouts and HTTP 5xx responses"
          checked={data.retryEnabled}
          onCheckedChange={(retryEnabled) => onUpdate({ ...data, retryEnabled })}
        />
        {data.retryEnabled ? (
          <WorkflowParameterSlider
            label="Max Retries"
            value={data.maxRetries}
            min={1}
            max={3}
            step={1}
            onChange={(maxRetries) => onUpdate({ ...data, maxRetries })}
          />
        ) : null}
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-kumi-fg-muted">Error Strategy</span>
          <WorkflowOptionSelect
            value={data.errorStrategy}
            options={ERROR_STRATEGY_OPTIONS}
            ariaLabel="HTTP error handling strategy"
            onValueChange={(next) => {
              if (isErrorStrategy(next)) {
                onUpdate({ ...data, errorStrategy: next })
              }
            }}
          />
        </div>
        {data.errorStrategy === 'default-value' ? (
          <WorkflowTemplateEditor
            value={data.defaultOutputText ?? ''}
            variableGroups={upstreamGroups}
            rows={2}
            placeholder='{"fallback": true}'
            ariaLabel="HTTP fallback output body"
            onChange={(defaultOutputText) => onUpdate({ ...data, defaultOutputText })}
          />
        ) : null}
      </WorkflowSection>
    </>
  )
}

function IterationSettings({
  data,
  upstreamGroups,
  containerChildGroups,
  onUpdate
}: {
  readonly data: IterationNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly containerChildGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: IterationNodeData) => void
}): ReactNode {
  const outputCandidateGroups = useMemo(
    () => [...containerChildGroups, ...upstreamGroups],
    [containerChildGroups, upstreamGroups]
  )

  return (
    <>
      <WorkflowSection
        title="Input Array"
        hint="Array or JSON list variable iterated one element at a time. Child nodes receive item & index."
      >
        <WorkflowVariableSelect
          value={data.iteratorVariable}
          groups={upstreamGroups}
          placeholder="Select list variable…"
          onChange={(iteratorVariable) => onUpdate({ ...data, iteratorVariable })}
        />
      </WorkflowSection>

      <WorkflowSection
        title="Output Variable"
        hint="Child node output collected into the final results array."
      >
        <WorkflowVariableSelect
          value={data.outputVariable}
          groups={outputCandidateGroups}
          placeholder="Select child node output…"
          onChange={(outputVariable) => onUpdate({ ...data, outputVariable })}
        />
      </WorkflowSection>

      <WorkflowSection title="Execution Controls" collapsible defaultOpen>
        <WorkflowToggleRow
          label="Parallel Execution"
          description="Process multiple items concurrently within container"
          checked={Boolean(data.parallelMode)}
          onCheckedChange={(parallelMode) => onUpdate({ ...data, parallelMode })}
        />
        {data.parallelMode ? (
          <WorkflowParameterSlider
            label="Max Concurrency"
            value={data.maxConcurrency ?? 4}
            min={1}
            max={10}
            step={1}
            onChange={(maxConcurrency) => onUpdate({ ...data, maxConcurrency })}
          />
        ) : null}
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-kumi-fg-muted">Error Response</span>
          <WorkflowOptionSelect
            value={data.errorHandling ?? 'terminated'}
            options={ITERATION_ERROR_OPTIONS}
            size="sm"
            ariaLabel="Iteration error handling"
            onValueChange={(next) => {
              if (
                next === 'terminated' ||
                next === 'continue-on-error' ||
                next === 'remove-abnormal'
              ) {
                onUpdate({ ...data, errorHandling: next })
              }
            }}
          />
        </div>
      </WorkflowSection>
    </>
  )
}

function LoopSettings({
  node,
  data,
  upstreamGroups,
  containerChildGroups,
  onUpdate
}: {
  readonly node: CanvasNode
  readonly data: LoopNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly containerChildGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: LoopNodeData) => void
}): ReactNode {
  const loopVars = data.loopVars ?? []

  const breakGroups = useMemo<readonly WorkflowVariableGroup[]>(() => {
    const loopGroup: WorkflowVariableGroup = {
      id: `loop-scoped:${node.id}`,
      title: `${node.title} (Loop State)`,
      scope: 'node',
      nodeId: node.id,
      variables: [
        {
          key: 'loop.index',
          name: 'index',
          label: 'loop.index',
          type: 'number',
          scope: 'node',
          nodeId: node.id
        },
        ...loopVars
          .filter((lv) => lv.name.trim().length > 0)
          .map((lv) => ({
            key: `loop.${lv.name}`,
            name: lv.name,
            label: `loop.${lv.name}`,
            type: lv.valueType,
            scope: 'node' as const,
            nodeId: node.id,
            value: lv.value
          }))
      ]
    }
    return [loopGroup, ...containerChildGroups, ...upstreamGroups]
  }, [node.id, node.title, loopVars, containerChildGroups, upstreamGroups])

  const breakBranch: readonly WorkflowConditionBranch[] = useMemo(
    () => [
      {
        id: 'loop-break',
        logicalOperator: data.breakLogicalOperator ?? 'and',
        conditions: data.breakConditions ?? []
      }
    ],
    [data.breakLogicalOperator, data.breakConditions]
  )

  return (
    <>
      <WorkflowSection title="Loop Limits">
        <WorkflowParameterSlider
          label="Max Iterations"
          hint="Hard safety cap preventing infinite loops."
          value={data.maxIterations}
          min={1}
          max={50}
          step={1}
          onChange={(maxIterations) => onUpdate({ ...data, maxIterations })}
        />
      </WorkflowSection>

      <WorkflowSection
        title="Loop Variables"
        badge={loopVars.length}
        hint="Accessible as {{loop.name}} inside this container and mutable via Variable Assigner."
        action={
          <button
            type="button"
            onClick={() =>
              onUpdate({
                ...data,
                loopVars: [
                  ...loopVars,
                  {
                    id: makeUid('lv'),
                    name: `var_${loopVars.length + 1}`,
                    valueType: 'string',
                    value: ''
                  }
                ]
              })
            }
            className="inline-flex h-6 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover"
          >
            <Plus size={11.5} />
            <span>Add Var</span>
          </button>
        }
      >
        <div className="flex flex-col gap-2">
          {loopVars.map((lv) => (
            <div
              key={lv.id}
              className="flex flex-col gap-1.5 rounded-kumi-md border border-kumi-border/80 bg-kumi-surface-subtle/50 p-2.5"
            >
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={lv.name}
                  placeholder="loop_var"
                  aria-label="Loop variable name"
                  onChange={(event) =>
                    onUpdate({
                      ...data,
                      loopVars: loopVars.map((item) =>
                        item.id === lv.id
                          ? { ...item, name: event.target.value.replace(/[^a-zA-Z0-9_]/g, '_') }
                          : item
                      )
                    })
                  }
                  className="h-7 min-w-0 flex-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 font-mono text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring/65"
                />
                <div className="w-24 flex-shrink-0">
                  <WorkflowOptionSelect
                    value={lv.valueType}
                    options={VALUE_TYPE_OPTIONS}
                    size="sm"
                    ariaLabel="Loop variable type"
                    onValueChange={(next) => {
                      if (!isSimpleValueType(next)) return
                      const initVal =
                        next === 'number'
                          ? 0
                          : next === 'boolean'
                            ? false
                            : next === 'array'
                              ? []
                              : next === 'object'
                                ? {}
                                : ''
                      onUpdate({
                        ...data,
                        loopVars: loopVars.map((item) =>
                          item.id === lv.id
                            ? ({
                                ...item,
                                valueType: next,
                                value: initVal
                              } satisfies LoopVariableDefinition)
                            : item
                        )
                      })
                    }}
                  />
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${lv.name}`}
                  onClick={() =>
                    onUpdate({ ...data, loopVars: loopVars.filter((item) => item.id !== lv.id) })
                  }
                  className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                >
                  <Trash2 size={12} />
                </button>
              </div>
              {lv.valueType === 'boolean' ? (
                <WorkflowToggleRow
                  label="Initial value"
                  size="sm"
                  checked={Boolean(lv.value)}
                  onCheckedChange={(checked) =>
                    onUpdate({
                      ...data,
                      loopVars: loopVars.map((item) =>
                        item.id === lv.id ? { ...item, value: checked } : item
                      )
                    })
                  }
                />
              ) : (
                <LoopVarValueInput
                  variable={lv}
                  onCommit={(nextVal) =>
                    onUpdate({
                      ...data,
                      loopVars: loopVars.map((item) =>
                        item.id === lv.id ? { ...item, value: nextVal } : item
                      )
                    })
                  }
                />
              )}
            </div>
          ))}
        </div>
      </WorkflowSection>

      <WorkflowSection
        title="Break Condition"
        hint="Loop stops early once these conditions evaluate true after an iteration."
      >
        <WorkflowConditionBuilder
          branches={breakBranch}
          operators={STUDIO_CONDITION_OPERATORS}
          variableGroups={breakGroups}
          allowMultipleBranches={false}
          showElse={false}
          labels={{
            branchIf: 'BREAK WHEN'
          }}
          onChange={(nextBranches) => {
            const first = nextBranches[0]
            if (!first) return
            onUpdate({
              ...data,
              breakLogicalOperator: first.logicalOperator,
              breakConditions: first.conditions.map((cond) => ({
                id: cond.id,
                variable: cond.variable,
                operator: toCanonicalConditionOperator(cond.operator),
                value: cond.value,
                valueMode: cond.valueMode ?? 'constant'
              }))
            })
          }}
        />
      </WorkflowSection>
    </>
  )
}

function serializeLoopVarDraft(variable: LoopVariableDefinition): string {
  if (typeof variable.value === 'object' && variable.value !== null) {
    try {
      return JSON.stringify(variable.value)
    } catch {
      // Why: Guard circular or non-serializable initial values cleanly.
      return ''
    }
  }
  return String(variable.value ?? '')
}

function LoopVarValueInput({
  variable,
  onCommit
}: {
  readonly variable: LoopVariableDefinition
  readonly onCommit: (nextValue: unknown) => void
}): ReactNode {
  const [draft, setDraft] = useState(() => serializeLoopVarDraft(variable))
  const [focused, setFocused] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!focused) {
      setDraft(serializeLoopVarDraft(variable))
      setError(null)
    }
  }, [variable.valueType, variable.value, focused])

  const commitDraft = (raw: string) => {
    if (variable.valueType === 'string') {
      setError(null)
      onCommit(raw)
      return
    }
    if (variable.valueType === 'number') {
      const trimmed = raw.trim()
      if (!trimmed) {
        setError('Enter a finite number.')
        return
      }
      const parsed = Number(trimmed)
      if (!Number.isFinite(parsed)) {
        setError('Enter a valid finite number.')
        return
      }
      setError(null)
      onCommit(parsed)
      return
    }
    try {
      const parsed: unknown = JSON.parse(raw)
      if (variable.valueType === 'array' && !Array.isArray(parsed)) {
        setError('Expected a JSON array (e.g. ["a", "b"]).')
        return
      }
      if (
        variable.valueType === 'object' &&
        (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      ) {
        setError('Expected a JSON object (e.g. {"key": "value"}).')
        return
      }
      setError(null)
      onCommit(parsed)
    } catch {
      // Why: Validation error feedback is rendered inline when JSON syntax is incomplete.
      setError(`Enter valid JSON ${variable.valueType}.`)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <input
        type="text"
        value={draft}
        placeholder={
          variable.valueType === 'array'
            ? '[]'
            : variable.valueType === 'object'
              ? '{}'
              : variable.valueType === 'number'
                ? '0'
                : 'Initial value…'
        }
        aria-label={`Initial value for ${variable.name}`}
        aria-invalid={error !== null || undefined}
        onFocus={() => setFocused(true)}
        onChange={(event) => {
          const next = event.target.value
          setDraft(next)
          setError(null)
          if (variable.valueType === 'string') {
            onCommit(next)
          }
        }}
        onBlur={() => {
          setFocused(false)
          commitDraft(draft)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commitDraft(draft)
          }
        }}
        className={`h-7 w-full rounded-kumi-md border bg-kumi-surface px-2 font-mono text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65 ${
          error ? 'border-kumi-danger' : 'border-kumi-border'
        }`}
      />
      {error ? <span className="text-[10.5px] text-kumi-danger">{error}</span> : null}
    </div>
  )
}

function AssignerSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: AssignerNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: AssignerNodeData) => void
}): ReactNode {
  const items = data.items ?? []

  const mutableTargetGroups = useMemo(() => {
    const filtered = upstreamGroups
      .map((g) => ({
        ...g,
        variables: g.variables.filter(
          (v) => v.scope === 'conversation' || v.key.startsWith('loop.')
        )
      }))
      .filter((g) => g.variables.length > 0)
    return filtered.length > 0 ? filtered : upstreamGroups
  }, [upstreamGroups])

  return (
    <WorkflowSection
      title="Variable Assignments"
      badge={items.length}
      hint="Mutate conversation.* or loop.* variables safely during workflow execution."
      action={
        <button
          type="button"
          onClick={() =>
            onUpdate({
              items: [
                ...items,
                {
                  id: makeUid('asgn'),
                  targetVariable: '',
                  operation: 'overwrite',
                  valueMode: 'variable',
                  valueVariable: '',
                  value: ''
                }
              ]
            })
          }
          className="inline-flex h-6 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:bg-kumi-surface-hover"
        >
          <Plus size={11.5} />
          <span>Add Rule</span>
        </button>
      }
    >
      <div className="flex flex-col gap-2.5">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex flex-col gap-2 rounded-kumi-lg border border-kumi-border/80 bg-kumi-surface-subtle/50 p-2.5"
          >
            <div className="flex items-center gap-1.5">
              <div className="min-w-0 flex-1">
                <WorkflowVariableSelect
                  value={item.targetVariable}
                  groups={mutableTargetGroups}
                  placeholder="Select conversation.* or loop.*…"
                  onChange={(targetVariable) =>
                    onUpdate({
                      items: items.map((row) =>
                        row.id === item.id ? { ...row, targetVariable } : row
                      )
                    })
                  }
                />
              </div>
              <button
                type="button"
                aria-label="Remove assignment rule"
                onClick={() => onUpdate({ items: items.filter((row) => row.id !== item.id) })}
                className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:text-kumi-danger"
              >
                <Trash2 size={12} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <WorkflowOptionSelect
                value={item.operation}
                options={ASSIGNER_OP_OPTIONS}
                size="sm"
                ariaLabel="Assignment operation"
                onValueChange={(op) => {
                  if (!isAssignerOp(op)) return
                  onUpdate({
                    items: items.map((row) =>
                      row.id === item.id ? { ...row, operation: op } : row
                    )
                  })
                }}
              />
              {item.operation !== 'clear' ? (
                <WorkflowSegmentedControl
                  value={item.valueMode}
                  size="sm"
                  ariaLabel="Value source mode"
                  options={[
                    { value: 'variable', label: 'Var' },
                    { value: 'constant', label: 'Const' }
                  ]}
                  onValueChange={(mode) => {
                    if (mode === 'variable' || mode === 'constant') {
                      onUpdate({
                        items: items.map((row) =>
                          row.id === item.id ? { ...row, valueMode: mode } : row
                        )
                      })
                    }
                  }}
                />
              ) : null}
            </div>

            {item.operation !== 'clear' ? (
              item.valueMode === 'variable' ? (
                <WorkflowVariableSelect
                  value={item.valueVariable}
                  groups={upstreamGroups}
                  placeholder="Select value variable…"
                  onChange={(valueVariable) =>
                    onUpdate({
                      items: items.map((row) =>
                        row.id === item.id ? { ...row, valueVariable } : row
                      )
                    })
                  }
                />
              ) : (
                <WorkflowTemplateEditor
                  value={item.value}
                  variableGroups={upstreamGroups}
                  multiline={false}
                  placeholder="Enter constant or {{template}}…"
                  ariaLabel="Assignment value"
                  onChange={(value) =>
                    onUpdate({
                      items: items.map((row) => (row.id === item.id ? { ...row, value } : row))
                    })
                  }
                />
              )
            ) : null}
          </div>
        ))}
      </div>
    </WorkflowSection>
  )
}

function AnswerSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: AnswerNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: AnswerNodeData) => void
}): ReactNode {
  return (
    <WorkflowSection
      title="Streaming Reply Template"
      hint="Streams immediately to callers using inline {{variable}} interpolation."
    >
      <WorkflowTemplateEditor
        value={data.answer}
        variableGroups={upstreamGroups}
        rows={7}
        placeholder="Compose reply with {{node.output}} pills…"
        ariaLabel="Answer template"
        onChange={(answer) => onUpdate({ answer })}
      />
    </WorkflowSection>
  )
}

function EndSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: EndNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: EndNodeData) => void
}): ReactNode {
  return (
    <WorkflowSection title="Output Variables" badge={data.outputs.length}>
      <WorkflowKeyValueEditor
        entries={data.outputs.map((o) => ({ id: o.id, key: o.name, value: o.variable }))}
        valueMode="variable"
        variableGroups={upstreamGroups}
        keyPlaceholder="output_name"
        valuePlaceholder="Bind output variable…"
        addLabel="Add output"
        onChange={(rows) =>
          onUpdate({
            outputs: rows.map((r) => ({ id: r.id, name: r.key, variable: r.value }))
          })
        }
      />
    </WorkflowSection>
  )
}
