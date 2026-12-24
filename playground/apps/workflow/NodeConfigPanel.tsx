// Structured right-side Workflow Node Configuration & Single-Step Last Run panel built entirely on @jeryfan/kumi/canvas high-order configuration components (zero native select/checkbox/range).
import {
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
  WorkflowToggleRow,
  WorkflowVariableSelect,
  type CanvasNode,
  type WorkflowModelOption,
  type WorkflowOptionItem,
  type WorkflowRunInputField,
  type WorkflowRunRecord,
  type WorkflowVariableGroup,
  type WorkflowVariableValueType
} from '@jeryfan/kumi/canvas'
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import { Check, Code2, Copy, Database, Globe, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { BLOCK_ACCENT_COLORS, getBlockIcon, getWorkflowNodeOutputsSchema } from './nodeRegistry.js'
import {
  AVAILABLE_DATASETS,
  CONDITION_OPERATORS,
  type AggregatorNodeData,
  type ClassifierNodeData,
  type CodeNodeData,
  type ConditionOperator,
  type EndNodeData,
  type HttpNodeData,
  type IfElseNodeData,
  type KnowledgeNodeData,
  type LlmErrorStrategy,
  type LlmNodeData,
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

const STUDIO_MODELS: readonly WorkflowModelOption[] = [
  { id: 'claude-sonnet-4', label: 'Claude Sonnet 4', provider: 'Anthropic', contextWindow: '200K' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', provider: 'Google', contextWindow: '1M' },
  { id: 'gpt-4.1', label: 'GPT-4.1', provider: 'OpenAI', contextWindow: '128K' },
  { id: 'deepseek-r1', label: 'DeepSeek R1', provider: 'DeepSeek', contextWindow: '128K' }
]

const START_FIELD_TYPE_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'text', label: 'Short text', badge: 'STR' },
  { value: 'paragraph', label: 'Paragraph', badge: 'TXT' },
  { value: 'number', label: 'Number', badge: 'NUM' },
  { value: 'select', label: 'Select', badge: 'ENUM' },
  { value: 'boolean', label: 'Boolean', badge: 'BOOL' }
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
  { value: 'fail-branch', label: 'Route fail branch', description: 'Continue along error edge' }
]

const HTTP_METHOD_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'GET', label: 'GET', badge: 'READ' },
  { value: 'POST', label: 'POST', badge: 'WRITE' },
  { value: 'PUT', label: 'PUT', badge: 'UPDATE' },
  { value: 'PATCH', label: 'PATCH', badge: 'PATCH' },
  { value: 'DELETE', label: 'DELETE', badge: 'DEL' }
]

const HTTP_AUTH_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'none', label: 'No authentication' },
  { value: 'bearer', label: 'Bearer Token', badge: 'AUTH' },
  { value: 'api-key', label: 'API Key Header', badge: 'KEY' }
]

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
}

function resolveBlockAccent(nodeType: string): string {
  const found = Object.entries(BLOCK_ACCENT_COLORS).find(([key]) => key === nodeType)
  return found ? found[1] : '#2970FF'
}

function isConditionOperator(value: string): value is ConditionOperator {
  return CONDITION_OPERATORS.some((op) => op.value === value)
}

function isStartFieldType(value: string): value is StartFieldType {
  return (
    value === 'text' ||
    value === 'paragraph' ||
    value === 'number' ||
    value === 'select' ||
    value === 'boolean'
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

function isErrorStrategy(value: string): value is LlmErrorStrategy {
  return value === 'none' || value === 'default-value' || value === 'fail-branch'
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
  const joined = options.join(', ')
  const [draft, setDraft] = useState(joined)

  useEffect(() => {
    setDraft(joined)
  }, [joined])

  return (
    <input
      type="text"
      value={draft}
      placeholder="en, zh-CN, ja"
      aria-label="Select choices (comma-separated)"
      onChange={(event) => {
        const next = event.target.value
        setDraft(next)
        onCommit(
          next
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        )
      }}
      onBlur={() => setDraft(options.join(', '))}
      className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-xs text-kumi-fg outline-none transition-[border-color,box-shadow] focus:border-kumi-ring/65 focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
    />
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
  const outputs = getWorkflowNodeOutputsSchema(node)
  const accentColor = resolveBlockAccent(node.type)
  const icon = getBlockIcon(node.type)

  return (
    <WorkflowNodeDrawer
      title={node.title}
      onTitleChange={onUpdateTitle}
      description={node.description ?? ''}
      onDescriptionChange={onUpdateDescription}
      icon={icon}
      accentColor={accentColor}
      onRunStep={() => {
        onActiveTabChange('last-run')
        onRunStep()
      }}
      onClose={onClose}
      tabs={[
        { id: 'settings', label: 'Settings' },
        { id: 'last-run', label: 'Last Run' }
      ]}
      activeTab={activeTab}
      onTabChange={(nextTab) => {
        if (nextTab === 'settings' || nextTab === 'last-run') {
          onActiveTabChange(nextTab)
        }
      }}
      outputs={activeTab === 'settings' ? outputs : undefined}
    >
      {activeTab === 'last-run' ? (
        <WorkflowRunPanel
          key={node.id}
          mode="single-step"
          targetNode={{ id: node.id, title: node.title }}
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
        <NodeSettingsBody node={node} upstreamGroups={upstreamGroups} onUpdateData={onUpdateData} />
      )}
    </WorkflowNodeDrawer>
  )
}

function NodeSettingsBody({
  node,
  upstreamGroups,
  onUpdateData
}: {
  readonly node: CanvasNode
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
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

  return (
    <WorkflowSection
      title="Input Fields"
      badge={fields.length}
      hint="Fields accepted when triggering this workflow."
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
        {fields.map((field) => (
          <div
            key={field.id}
            className="flex flex-col gap-2 rounded-[9px] border border-kumi-border/85 bg-kumi-surface-subtle/45 p-2.5"
          >
            <div className="flex items-center gap-1.5">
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
                className="h-7 min-w-0 flex-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 font-mono text-[11.5px] text-kumi-fg outline-none focus:border-kumi-ring/65"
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
                              options:
                                next === 'select'
                                  ? (f.options ?? ['Option A', 'Option B'])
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
                aria-label={`Remove ${field.name}`}
                onClick={() => onUpdate({ fields: fields.filter((f) => f.id !== field.id) })}
                className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
              >
                <Trash2 size={12} aria-hidden="true" />
              </button>
            </div>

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

            {field.type === 'select' ? (
              <SelectOptionsInput
                options={field.options ?? []}
                onCommit={(nextOpts) =>
                  onUpdate({
                    fields: fields.map((f) => (f.id === field.id ? { ...f, options: nextOpts } : f))
                  })
                }
              />
            ) : null}
          </div>
        ))}
      </div>
    </WorkflowSection>
  )
}

function KnowledgeSettings({
  data,
  upstreamGroups,
  onUpdate
}: {
  readonly data: KnowledgeNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: KnowledgeNodeData) => void
}): ReactNode {
  const datasets = data.datasets ?? []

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
        hint="Upstream text variable used for semantic retrieval."
      >
        <WorkflowVariableSelect
          value={data.queryVariable}
          groups={upstreamGroups}
          onChange={(queryVariable) => onUpdate({ ...data, queryVariable })}
        />
      </WorkflowSection>

      <WorkflowSection title="Knowledge Bases" badge={datasets.length}>
        <div className="flex flex-col gap-1.5">
          {AVAILABLE_DATASETS.map((ds) => {
            const active = datasets.includes(ds.id)
            return (
              <button
                key={ds.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleDataset(ds.id)}
                className={`flex items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-start transition-colors ${
                  active
                    ? 'border-kumi-ring/45 bg-kumi-ring/8 text-kumi-fg'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:border-kumi-border-strong hover:text-kumi-fg'
                }`}
              >
                <span
                  className={`inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-[6px] ${
                    active ? 'bg-kumi-ring text-white' : 'bg-kumi-surface-subtle text-kumi-fg-muted'
                  }`}
                >
                  <Database size={12.5} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-kumi-fg">
                    {ds.label}
                  </span>
                  <span className="block font-mono text-[10px] text-kumi-fg-muted">
                    {ds.chunks} indexed chunks
                  </span>
                </span>
                {active ? <Check size={13} className="flex-shrink-0 text-kumi-ring" /> : null}
              </button>
            )
          })}
        </div>
      </WorkflowSection>

      <WorkflowSection title="Retrieval Settings" collapsible defaultOpen>
        <WorkflowParameterSlider
          label="Top K"
          hint="Maximum matching chunks returned per query."
          value={data.topK}
          min={1}
          max={12}
          step={1}
          onChange={(topK) => onUpdate({ ...data, topK })}
        />
        <WorkflowParameterSlider
          label="Score Threshold"
          hint="Minimum cosine similarity required to include a chunk."
          value={data.scoreThreshold}
          min={0.1}
          max={0.99}
          step={0.02}
          formatValue={(v) => v.toFixed(2)}
          onChange={(scoreThreshold) => onUpdate({ ...data, scoreThreshold })}
        />
        <WorkflowToggleRow
          label="Rerank Model"
          description="Cross-encoder rescoring for higher top-K precision"
          checked={data.rerankEnabled}
          onCheckedChange={(rerankEnabled) => onUpdate({ ...data, rerankEnabled })}
        />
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

      <WorkflowSection title="Model">
        <WorkflowModelPicker
          modelId={data.model}
          models={STUDIO_MODELS}
          onModelChange={(model) => onUpdate({ ...data, model })}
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
                  { id: makeUid('class'), name: `Category ${classes.length + 1}` }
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
        <div className="flex flex-col gap-1.5">
          {classes.map((cls, idx) => (
            <div key={cls.id} className="flex items-center gap-2">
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
                className="h-7 min-w-0 flex-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs text-kumi-fg outline-none focus:border-kumi-ring/65"
              />
              {classes.length > 1 ? (
                <button
                  type="button"
                  aria-label={`Delete ${cls.name}`}
                  onClick={() =>
                    onUpdate({ ...data, classes: classes.filter((c) => c.id !== cls.id) })
                  }
                  className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              ) : null}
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
        operators={CONDITION_OPERATORS}
        variableGroups={upstreamGroups}
        onChange={(nextBranches) =>
          onUpdate({
            cases: nextBranches.map((branch) => ({
              id: branch.id,
              logicalOperator: branch.logicalOperator,
              conditions: branch.conditions.map((cond) => ({
                id: cond.id,
                variable: cond.variable,
                operator: isConditionOperator(cond.operator) ? cond.operator : 'equals',
                value: cond.value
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
  return (
    <>
      <WorkflowSection title="Model">
        <WorkflowModelPicker
          modelId={data.model}
          models={STUDIO_MODELS}
          onModelChange={(model) => onUpdate({ ...data, model })}
          parameters={{
            temperature: data.temperature,
            topP: data.topP,
            maxTokens: data.maxTokens
          }}
          onParametersChange={(params) =>
            onUpdate({
              ...data,
              temperature: params.temperature,
              topP: params.topP,
              maxTokens: params.maxTokens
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
            max={5}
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
  const [copied, setCopied] = useState(false)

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
                { value: 'typescript', label: 'TS' },
                { value: 'python', label: 'Py' }
              ]}
              onValueChange={(lang) => {
                if (lang === 'typescript' || lang === 'python') {
                  onUpdate({ ...data, language: lang })
                }
              }}
            />
            <button
              type="button"
              aria-label="Copy code"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(data.code)
                  .then(() => {
                    setCopied(true)
                    window.setTimeout(() => setCopied(false), 1400)
                  })
                  .catch(() => {
                    // Why: Clipboard access may be blocked in restricted browser contexts.
                  })
              }}
              className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm border border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg"
            >
              {copied ? <Check size={11.5} /> : <Copy size={11.5} />}
            </button>
          </div>
        }
      >
        <div className="overflow-hidden rounded-[9px] border border-kumi-border bg-kumi-surface-subtle/70">
          <div className="flex items-center gap-1.5 border-b border-kumi-border/75 px-2.5 py-1 text-[10.5px] font-mono text-kumi-fg-muted">
            <Code2 size={11.5} aria-hidden="true" />
            <span>{data.language === 'typescript' ? 'main.ts' : 'main.py'}</span>
          </div>
          <textarea
            value={data.code}
            rows={8}
            spellCheck={false}
            aria-label="Transform code"
            onChange={(event) => onUpdate({ ...data, code: event.target.value })}
            className="w-full bg-transparent p-2.5 font-mono text-[11.5px] leading-relaxed text-kumi-fg outline-none"
          />
        </div>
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

      <WorkflowSection title="Template Body">
        <textarea
          value={data.template}
          rows={7}
          spellCheck={false}
          aria-label="Template content"
          placeholder="Use {{alias}} placeholders…"
          onChange={(event) => onUpdate({ ...data, template: event.target.value })}
          className="w-full rounded-[9px] border border-kumi-border bg-kumi-surface p-2.5 font-mono text-[11.5px] leading-relaxed text-kumi-fg outline-none focus:border-kumi-ring/65"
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

  return (
    <>
      <WorkflowSection
        title="Branch Variables"
        badge={vars.length}
        hint="Returns the first non-empty value from active upstream branches."
        action={
          <button
            type="button"
            onClick={() => onUpdate({ ...data, variables: [...vars, ''] })}
            className="inline-flex h-6 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg hover:border-kumi-border-strong hover:bg-kumi-surface-hover"
          >
            <Plus size={11.5} aria-hidden="true" />
            <span>Add</span>
          </button>
        }
      >
        <div className="flex flex-col gap-1.5">
          {vars.map((varKey, idx) => (
            <div key={`agg-${idx}-${varKey}`} className="flex items-center gap-1.5">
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
                  onClick={() => onUpdate({ ...data, variables: vars.filter((_, i) => i !== idx) })}
                  className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-danger/10 hover:text-kumi-danger"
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
  upstreamGroups: _upstreamGroups,
  onUpdate
}: {
  readonly data: HttpNodeData
  readonly upstreamGroups: readonly WorkflowVariableGroup[]
  readonly onUpdate: (next: HttpNodeData) => void
}): ReactNode {
  const [subTab, setSubTab] = useState<'headers' | 'params' | 'body' | 'auth'>('headers')

  return (
    <>
      <WorkflowSection title="API Endpoint">
        <div className="grid grid-cols-[104px_1fr] items-center gap-1.5">
          <WorkflowOptionSelect
            value={data.method}
            options={HTTP_METHOD_OPTIONS}
            size="sm"
            ariaLabel="HTTP method"
            onValueChange={(method) => {
              if (
                method === 'GET' ||
                method === 'POST' ||
                method === 'PUT' ||
                method === 'PATCH' ||
                method === 'DELETE'
              ) {
                onUpdate({ ...data, method })
              }
            }}
          />
          <div className="relative flex items-center">
            <Globe
              size={12}
              aria-hidden="true"
              className="pointer-events-none absolute start-2 text-kumi-fg-muted"
            />
            <input
              type="text"
              value={data.url}
              placeholder="https://api.example.com/v1/..."
              aria-label="Request URL"
              onChange={(event) => onUpdate({ ...data, url: event.target.value })}
              className="h-[26px] w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-2 font-mono text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65"
            />
          </div>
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
            keyPlaceholder="Header"
            valuePlaceholder="Value or {{env.key}}"
            addLabel="Add header"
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
            keyPlaceholder="Param"
            valuePlaceholder="Value"
            addLabel="Add query param"
            onChange={(params) =>
              onUpdate({
                ...data,
                params: params.map((p) => ({ id: p.id, key: p.key, value: p.value }))
              })
            }
          />
        ) : subTab === 'body' ? (
          <div className="flex flex-col gap-2">
            <WorkflowSegmentedControl
              value={data.bodyType}
              size="sm"
              ariaLabel="Body format"
              options={[
                { value: 'none', label: 'None' },
                { value: 'json', label: 'JSON' },
                { value: 'raw', label: 'Raw' }
              ]}
              onValueChange={(bodyType) => {
                if (bodyType === 'none' || bodyType === 'json' || bodyType === 'raw') {
                  onUpdate({ ...data, bodyType })
                }
              }}
            />
            {data.bodyType !== 'none' ? (
              <textarea
                value={data.body}
                rows={5}
                spellCheck={false}
                placeholder='{"query": "{{node-start.user_query}}"}'
                onChange={(event) => onUpdate({ ...data, body: event.target.value })}
                className="w-full rounded-[8px] border border-kumi-border bg-kumi-surface p-2 font-mono text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65"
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
                if (authType === 'none' || authType === 'bearer' || authType === 'api-key') {
                  onUpdate({ ...data, authType })
                }
              }}
            />
            {data.authType !== 'none' ? (
              <input
                type="text"
                value={data.authValue}
                placeholder="{{env.webhook_api_key}}"
                aria-label="Auth credential reference"
                onChange={(event) => onUpdate({ ...data, authValue: event.target.value })}
                className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface px-2 font-mono text-[11px] text-kumi-fg outline-none focus:border-kumi-ring/65"
              />
            ) : null}
          </div>
        )}
      </WorkflowSection>

      <WorkflowSection title="Timeout & Retry" collapsible defaultOpen={false}>
        <WorkflowParameterSlider
          label="Timeout"
          value={data.timeoutMs}
          min={1000}
          max={15000}
          step={500}
          formatValue={(ms) => `${(ms / 1000).toFixed(1)}s`}
          onChange={(timeoutMs) => onUpdate({ ...data, timeoutMs })}
        />
        <WorkflowToggleRow
          label="Retry on failure"
          checked={data.retryEnabled}
          onCheckedChange={(retryEnabled) => onUpdate({ ...data, retryEnabled })}
        />
      </WorkflowSection>
    </>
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
