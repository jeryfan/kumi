'use client'
// High-order searchable LLM Model Picker (with capability badges & full parameter studio) and structured Prompt Message Editor (powered by inline {{var}} pill WorkflowTemplateEditor) for @jeryfan/kumi/canvas.
import {
  ArrowDown,
  ArrowUp,
  Braces,
  Check,
  ChevronDown,
  Copy,
  Maximize2,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type Ref
} from 'react'
import { ModalOverlayAdapter } from '../../adapters/ModalOverlay.js'
import { PopoverAdapter } from '../../adapters/Popover.js'
import { SelectAdapter } from '../../adapters/Select.js'
import { SwitchAdapter } from '../../adapters/Switch.js'
import { TooltipAdapter } from '../../adapters/Tooltip.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { WorkflowParameterSlider } from './WorkflowNodeDrawer.js'
import {
  WorkflowTemplateEditor,
  type WorkflowTemplateEditorHandle
} from './WorkflowTemplateEditor.js'
import type { WorkflowVariableGroup } from './workflowTypes.js'

export type WorkflowModelCapability = 'vision' | 'tools' | 'json' | 'reasoning'

export interface WorkflowModelOption {
  readonly id: string
  readonly label: string
  readonly provider: string
  readonly contextWindow?: string
  readonly maxOutputTokens?: number
  readonly capabilities?: readonly WorkflowModelCapability[]
  readonly badge?: string
  readonly icon?: ReactNode
}

export interface WorkflowModelParameters {
  readonly temperature: number
  readonly topP: number
  readonly maxTokens: number
  readonly temperatureEnabled?: boolean
  readonly topPEnabled?: boolean
  readonly maxTokensEnabled?: boolean
  readonly presencePenalty?: number
  readonly presencePenaltyEnabled?: boolean
  readonly frequencyPenalty?: number
  readonly frequencyPenaltyEnabled?: boolean
  readonly stopSequences?: readonly string[]
  readonly stopSequencesEnabled?: boolean
}

export type WorkflowModelPickerSlot =
  | 'root'
  | 'trigger'
  | 'dropdown'
  | 'paramsTrigger'
  | 'paramsPopover'

export interface WorkflowModelPickerLabels {
  readonly selectModel: string
  readonly searchModels: string
  readonly noMatchingModels: string
  readonly modelParameters: string
  readonly configureParameters: string
  readonly presetCreative: string
  readonly presetBalanced: string
  readonly presetPrecise: string
  readonly temperature: string
  readonly temperatureHint: string
  readonly topP: string
  readonly topPHint: string
  readonly maxTokens: string
  readonly maxTokensHint: string
  readonly presencePenalty: string
  readonly presencePenaltyHint: string
  readonly frequencyPenalty: string
  readonly frequencyPenaltyHint: string
  readonly stopSequences: string
  readonly stopSequencesPlaceholder: string
  readonly capabilityVision: string
  readonly capabilityTools: string
  readonly capabilityJson: string
  readonly capabilityReasoning: string
}

export const DEFAULT_WORKFLOW_MODEL_PICKER_LABELS: WorkflowModelPickerLabels = {
  selectModel: 'Select model',
  searchModels: 'Search models or providers…',
  noMatchingModels: 'No matching models.',
  modelParameters: 'Model Parameters',
  configureParameters: 'Configure model parameters',
  presetCreative: 'Creative',
  presetBalanced: 'Balanced',
  presetPrecise: 'Precise',
  temperature: 'Temperature',
  temperatureHint: 'Controls randomness: lower values produce deterministic responses.',
  topP: 'Top P',
  topPHint: 'Nucleus sampling probability cutoff.',
  maxTokens: 'Max Tokens',
  maxTokensHint: 'Upper limit on generated response tokens.',
  presencePenalty: 'Presence Penalty',
  presencePenaltyHint: 'Encourages introducing new topics by penalizing repeated tokens.',
  frequencyPenalty: 'Frequency Penalty',
  frequencyPenaltyHint: 'Reduces verbatim repetition proportional to token frequency.',
  stopSequences: 'Stop Sequences',
  stopSequencesPlaceholder: 'Type sequence and press Enter…',
  capabilityVision: 'Vision',
  capabilityTools: 'Tools',
  capabilityJson: 'JSON',
  capabilityReasoning: 'Reasoning'
}

export interface WorkflowModelPickerProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange'
> {
  readonly modelId: string
  readonly models: readonly WorkflowModelOption[]
  readonly onModelChange: (modelId: string) => void
  readonly parameters?: WorkflowModelParameters
  readonly onParametersChange?: (next: WorkflowModelParameters) => void
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowModelPickerLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowModelPickerSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export type WorkflowPromptRole = 'system' | 'user' | 'assistant'

export interface WorkflowPromptMessage {
  readonly id: string
  readonly role: WorkflowPromptRole
  readonly text: string
}

export type WorkflowPromptEditorSlot = 'root' | 'card' | 'cardHeader' | 'editor' | 'addButton'

export interface WorkflowPromptEditorLabels {
  readonly messageRole: string
  readonly addMessage: string
  readonly copyPrompt: string
  readonly copied: string
  readonly expandEditor: string
  readonly deleteMessage: string
  readonly moveUp: string
  readonly moveDown: string
  readonly modalTitle: string
  readonly closeModal: string
  readonly insertVariable: string
  readonly searchVariables: string
  readonly noMatchingVariables: string
  readonly promptPlaceholder: string
  readonly tokenEstimate: (count: number) => string
}

export const DEFAULT_WORKFLOW_PROMPT_EDITOR_LABELS: WorkflowPromptEditorLabels = {
  messageRole: 'Message role',
  addMessage: 'Add message',
  copyPrompt: 'Copy prompt',
  copied: 'Copied',
  expandEditor: 'Expand editor',
  deleteMessage: 'Delete message',
  moveUp: 'Move message up',
  moveDown: 'Move message down',
  modalTitle: 'Prompt Editor',
  closeModal: 'Close prompt editor',
  insertVariable: 'Insert variable',
  searchVariables: 'Insert variable…',
  noMatchingVariables: 'No matching variables.',
  promptPlaceholder: 'Write your prompt. Type / or { to insert variables…',
  tokenEstimate: (count) => `~${count} tok`
}

export interface WorkflowPromptEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange'
> {
  readonly messages: readonly WorkflowPromptMessage[]
  readonly onChange: (messages: readonly WorkflowPromptMessage[]) => void
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly maxMessages?: number
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowPromptEditorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowPromptEditorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

const ROLE_OPTIONS = [
  { value: 'system', label: 'SYSTEM' },
  { value: 'user', label: 'USER' },
  { value: 'assistant', label: 'ASSISTANT' }
] as const

const PARAMETER_PRESETS = [
  { id: 'creative', temperature: 0.85, topP: 0.95 },
  { id: 'balanced', temperature: 0.4, topP: 0.85 },
  { id: 'precise', temperature: 0.1, topP: 0.7 }
] as const

export function WorkflowModelPicker({
  modelId,
  models,
  onModelChange,
  parameters,
  onParametersChange,
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowModelPickerProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const idPrefix = useId()
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_MODEL_PICKER_LABELS, ...customLabels }),
    [customLabels]
  )

  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [stopDraft, setStopDraft] = useState('')
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const selectedModel = useMemo(
    () => models.find((m) => m.id === modelId) ?? models[0] ?? null,
    [models, modelId]
  )

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return models
    return models.filter((m) => {
      const caps = (m.capabilities ?? []).join(' ')
      const hay = `${m.label} ${m.provider} ${m.id} ${m.contextWindow ?? ''} ${caps}`.toLowerCase()
      return hay.includes(q)
    })
  }, [models, searchQuery])

  const groupedModels = useMemo(() => {
    const groups: Array<{
      readonly provider: string
      readonly items: Array<{ readonly model: WorkflowModelOption; readonly flatIndex: number }>
    }> = []
    const indexByProvider = new Map<string, number>()
    filteredModels.forEach((model, flatIndex) => {
      const key = model.provider || 'Other'
      let idx = indexByProvider.get(key)
      if (idx === undefined) {
        idx = groups.length
        indexByProvider.set(key, idx)
        groups.push({ provider: key, items: [] })
      }
      groups[idx]?.items.push({ model, flatIndex })
    })
    return groups
  }, [filteredModels])

  const clampedIndex =
    filteredModels.length > 0 ? Math.min(activeIndex, filteredModels.length - 1) : -1

  const capabilityLabel = (cap: WorkflowModelCapability): string => {
    switch (cap) {
      case 'vision':
        return labels.capabilityVision
      case 'tools':
        return labels.capabilityTools
      case 'json':
        return labels.capabilityJson
      case 'reasoning':
        return labels.capabilityReasoning
    }
  }

  // Always emit complete explicit *Enabled flags so host state persists toggles cleanly.
  const emitParameters = (patch: Partial<WorkflowModelParameters>): void => {
    if (!parameters || !onParametersChange) return
    onParametersChange({
      temperature: parameters.temperature,
      topP: parameters.topP,
      maxTokens: parameters.maxTokens,
      temperatureEnabled: parameters.temperatureEnabled ?? true,
      topPEnabled: parameters.topPEnabled ?? true,
      maxTokensEnabled: parameters.maxTokensEnabled ?? true,
      presencePenalty: parameters.presencePenalty ?? 0,
      presencePenaltyEnabled: parameters.presencePenaltyEnabled ?? false,
      frequencyPenalty: parameters.frequencyPenalty ?? 0,
      frequencyPenaltyEnabled: parameters.frequencyPenaltyEnabled ?? false,
      stopSequences: parameters.stopSequences ?? [],
      stopSequencesEnabled: parameters.stopSequencesEnabled ?? false,
      ...patch
    })
  }

  const maxTokenUpperBound = Math.max(8192, selectedModel?.maxOutputTokens ?? 16384)

  const paramSummary = useMemo(() => {
    if (!parameters) return null
    if (parameters.temperatureEnabled !== false) {
      return `T=${Number(parameters.temperature.toFixed(2))}`
    }
    if (parameters.topPEnabled !== false) {
      return `P=${Number(parameters.topP.toFixed(2))}`
    }
    if (parameters.maxTokensEnabled !== false) {
      return `${parameters.maxTokens}`
    }
    return 'Off'
  }, [parameters])

  const addStopSequence = (): void => {
    const trimmed = stopDraft.trim()
    if (!trimmed || !parameters) return
    const existing = parameters.stopSequences ?? []
    if (!existing.includes(trimmed)) {
      emitParameters({
        stopSequences: [...existing, trimmed],
        stopSequencesEnabled: true
      })
    }
    setStopDraft('')
  }

  const removeStopSequence = (seq: string): void => {
    if (!parameters) return
    emitParameters({
      stopSequences: (parameters.stopSequences ?? []).filter((s) => s !== seq)
    })
  }

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-model-picker', classNames?.root, className) || undefined}
    >
      <div className={cx(!unstyled && 'kumi-wf-model-select-wrap') || undefined}>
        <PopoverAdapter
          open={dropdownOpen}
          onOpenChange={(next) => {
            setDropdownOpen(next)
            if (!next) {
              setSearchQuery('')
              setActiveIndex(0)
            }
          }}
          side="bottom"
          align="start"
          sideOffset={4}
          initialFocus={searchInputRef}
          unstyled={unstyled}
          ariaLabel={labels.selectModel}
          popupClassName={
            cx(!unstyled && 'kumi-wf-model-dropdown', classNames?.dropdown) || undefined
          }
          trigger={
            <button
              type="button"
              disabled={disabled}
              aria-label={labels.selectModel}
              data-slot="trigger"
              className={cx(!unstyled && 'kumi-wf-model-trigger', classNames?.trigger) || undefined}
            >
              <span className={cx(!unstyled && 'kumi-wf-model-trigger-main') || undefined}>
                <span
                  className={cx(!unstyled && 'kumi-wf-model-trigger-icon') || undefined}
                  aria-hidden="true"
                >
                  {selectedModel?.icon ?? <Sparkles size={13} />}
                </span>
                <span className={cx(!unstyled && 'kumi-wf-model-trigger-label') || undefined}>
                  {selectedModel ? selectedModel.label : modelId || labels.selectModel}
                </span>
                {selectedModel?.capabilities && selectedModel.capabilities.length > 0 ? (
                  <span className={cx(!unstyled && 'kumi-wf-model-caps') || undefined}>
                    {selectedModel.capabilities.slice(0, 2).map((cap) => (
                      <span
                        key={cap}
                        data-capability={cap}
                        className={cx(!unstyled && 'kumi-wf-model-cap-badge') || undefined}
                      >
                        {capabilityLabel(cap)}
                      </span>
                    ))}
                  </span>
                ) : selectedModel?.contextWindow || selectedModel?.badge ? (
                  <span className={cx(!unstyled && 'kumi-wf-model-context') || undefined}>
                    {selectedModel.contextWindow ?? selectedModel.badge}
                  </span>
                ) : null}
              </span>
              <ChevronDown
                size={12.5}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-wf-var-chevron') || undefined}
              />
            </button>
          }
        >
          <div className={cx(!unstyled && 'kumi-wf-var-search-row') || undefined}>
            <Search
              size={12.5}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-wf-var-search-icon') || undefined}
            />
            <input
              ref={searchInputRef}
              type="text"
              role="combobox"
              aria-expanded={dropdownOpen}
              aria-controls={`${idPrefix}-models`}
              aria-label={labels.searchModels}
              value={searchQuery}
              placeholder={labels.searchModels}
              onChange={(event) => {
                setSearchQuery(event.target.value)
                setActiveIndex(0)
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  if (filteredModels.length > 0) {
                    setActiveIndex((prev) => (prev + 1) % filteredModels.length)
                  }
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  if (filteredModels.length > 0) {
                    setActiveIndex(
                      (prev) => (prev - 1 + filteredModels.length) % filteredModels.length
                    )
                  }
                } else if (event.key === 'Enter' && clampedIndex >= 0) {
                  const chosen = filteredModels[clampedIndex]
                  if (chosen) {
                    event.preventDefault()
                    onModelChange(chosen.id)
                    setDropdownOpen(false)
                    setSearchQuery('')
                    setActiveIndex(0)
                  }
                } else if (event.key === 'Escape') {
                  setDropdownOpen(false)
                }
              }}
              className={cx(!unstyled && 'kumi-wf-var-search-input') || undefined}
            />
          </div>

          <div
            id={`${idPrefix}-models`}
            role="listbox"
            aria-label={labels.selectModel}
            className={cx(!unstyled && 'kumi-wf-model-list') || undefined}
          >
            {groupedModels.length === 0 ? (
              <div className={cx(!unstyled && 'kumi-wf-var-empty') || undefined}>
                {labels.noMatchingModels}
              </div>
            ) : (
              groupedModels.map((group) => (
                <div
                  key={group.provider}
                  className={cx(!unstyled && 'kumi-wf-var-group') || undefined}
                >
                  <div className={cx(!unstyled && 'kumi-wf-var-group-title') || undefined}>
                    <span>{group.provider}</span>
                  </div>
                  {group.items.map(({ model, flatIndex }) => {
                    const isSelected = model.id === modelId
                    const isActive = flatIndex === clampedIndex
                    return (
                      <button
                        key={model.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-selected={isSelected ? '' : undefined}
                        data-active={isActive ? '' : undefined}
                        onMouseEnter={() => setActiveIndex(flatIndex)}
                        onClick={() => {
                          onModelChange(model.id)
                          setDropdownOpen(false)
                          setSearchQuery('')
                          setActiveIndex(0)
                        }}
                        className={cx(!unstyled && 'kumi-wf-model-option') || undefined}
                      >
                        <span
                          className={cx(!unstyled && 'kumi-wf-model-option-icon') || undefined}
                          aria-hidden="true"
                        >
                          {model.icon ?? <Sparkles size={12.5} />}
                        </span>
                        <span className={cx(!unstyled && 'kumi-wf-model-option-main') || undefined}>
                          <span
                            className={cx(!unstyled && 'kumi-wf-model-option-top') || undefined}
                          >
                            <span
                              className={cx(!unstyled && 'kumi-wf-model-option-label') || undefined}
                            >
                              {model.label}
                            </span>
                            {model.contextWindow || model.badge ? (
                              <span
                                className={cx(!unstyled && 'kumi-wf-model-context') || undefined}
                              >
                                {model.contextWindow ?? model.badge}
                              </span>
                            ) : null}
                          </span>
                          {model.capabilities && model.capabilities.length > 0 ? (
                            <span className={cx(!unstyled && 'kumi-wf-model-caps') || undefined}>
                              {model.capabilities.map((cap) => (
                                <span
                                  key={cap}
                                  data-capability={cap}
                                  className={
                                    cx(!unstyled && 'kumi-wf-model-cap-badge') || undefined
                                  }
                                >
                                  {capabilityLabel(cap)}
                                </span>
                              ))}
                            </span>
                          ) : null}
                        </span>
                        {isSelected ? (
                          <Check
                            size={12.5}
                            aria-hidden="true"
                            className={cx(!unstyled && 'kumi-wf-model-option-check') || undefined}
                          />
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              ))
            )}
          </div>
        </PopoverAdapter>
      </div>

      {parameters && onParametersChange ? (
        <PopoverAdapter
          side="bottom"
          align="end"
          sideOffset={6}
          unstyled={unstyled}
          ariaLabel={labels.modelParameters}
          popupClassName={
            cx(!unstyled && 'kumi-wf-model-params-popover', classNames?.paramsPopover) || undefined
          }
          trigger={
            <button
              type="button"
              disabled={disabled}
              data-slot="params-trigger"
              aria-label={labels.configureParameters}
              title={labels.modelParameters}
              className={
                cx(!unstyled && 'kumi-wf-model-params-btn', classNames?.paramsTrigger) || undefined
              }
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              {paramSummary ? (
                <span className={cx(!unstyled && 'kumi-wf-model-param-summary') || undefined}>
                  {paramSummary}
                </span>
              ) : null}
            </button>
          }
        >
          <div className={cx(!unstyled && 'kumi-wf-model-params-head') || undefined}>
            <span className={cx(!unstyled && 'kumi-wf-section-title') || undefined}>
              {labels.modelParameters}
            </span>
            <div className={cx(!unstyled && 'kumi-wf-model-presets') || undefined}>
              {PARAMETER_PRESETS.map((preset) => {
                const presetLabel =
                  preset.id === 'creative'
                    ? labels.presetCreative
                    : preset.id === 'balanced'
                      ? labels.presetBalanced
                      : labels.presetPrecise
                const isMatch =
                  parameters.temperatureEnabled !== false &&
                  Math.abs(parameters.temperature - preset.temperature) < 0.05 &&
                  Math.abs(parameters.topP - preset.topP) < 0.05
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-active={isMatch ? '' : undefined}
                    onClick={() =>
                      emitParameters({
                        temperature: preset.temperature,
                        topP: preset.topP,
                        temperatureEnabled: true,
                        topPEnabled: true
                      })
                    }
                    className={cx(!unstyled && 'kumi-wf-model-preset-pill') || undefined}
                  >
                    {presetLabel}
                  </button>
                )
              })}
            </div>
          </div>

          <div className={cx(!unstyled && 'kumi-wf-model-params-list') || undefined}>
            <WorkflowParameterSlider
              label={labels.temperature}
              hint={labels.temperatureHint}
              value={parameters.temperature}
              min={0}
              max={2}
              step={0.05}
              formatValue={(v) => v.toFixed(2)}
              enabled={parameters.temperatureEnabled ?? true}
              onEnabledChange={(temperatureEnabled) => emitParameters({ temperatureEnabled })}
              onChange={(temperature) => emitParameters({ temperature })}
              unstyled={unstyled}
            />

            <WorkflowParameterSlider
              label={labels.topP}
              hint={labels.topPHint}
              value={parameters.topP}
              min={0}
              max={1}
              step={0.05}
              formatValue={(v) => v.toFixed(2)}
              enabled={parameters.topPEnabled ?? true}
              onEnabledChange={(topPEnabled) => emitParameters({ topPEnabled })}
              onChange={(topP) => emitParameters({ topP })}
              unstyled={unstyled}
            />

            <WorkflowParameterSlider
              label={labels.maxTokens}
              hint={labels.maxTokensHint}
              value={parameters.maxTokens}
              min={128}
              max={maxTokenUpperBound}
              step={128}
              formatValue={(v) => `${v}`}
              enabled={parameters.maxTokensEnabled ?? true}
              onEnabledChange={(maxTokensEnabled) => emitParameters({ maxTokensEnabled })}
              onChange={(maxTokens) => emitParameters({ maxTokens })}
              unstyled={unstyled}
            />

            <WorkflowParameterSlider
              label={labels.presencePenalty}
              hint={labels.presencePenaltyHint}
              value={parameters.presencePenalty ?? 0}
              min={-2}
              max={2}
              step={0.1}
              formatValue={(v) => v.toFixed(1)}
              enabled={parameters.presencePenaltyEnabled ?? false}
              onEnabledChange={(presencePenaltyEnabled) =>
                emitParameters({ presencePenaltyEnabled })
              }
              onChange={(presencePenalty) => emitParameters({ presencePenalty })}
              unstyled={unstyled}
            />

            <WorkflowParameterSlider
              label={labels.frequencyPenalty}
              hint={labels.frequencyPenaltyHint}
              value={parameters.frequencyPenalty ?? 0}
              min={-2}
              max={2}
              step={0.1}
              formatValue={(v) => v.toFixed(1)}
              enabled={parameters.frequencyPenaltyEnabled ?? false}
              onEnabledChange={(frequencyPenaltyEnabled) =>
                emitParameters({ frequencyPenaltyEnabled })
              }
              onChange={(frequencyPenalty) => emitParameters({ frequencyPenalty })}
              unstyled={unstyled}
            />

            {/* Stop Sequences */}
            <div
              data-disabled={parameters.stopSequencesEnabled ? undefined : ''}
              className={cx(!unstyled && 'kumi-wf-model-stop-wrap') || undefined}
            >
              <div className={cx(!unstyled && 'kumi-wf-param-slider-head') || undefined}>
                <div className={cx(!unstyled && 'kumi-wf-param-slider-title') || undefined}>
                  <SwitchAdapter
                    checked={Boolean(parameters.stopSequencesEnabled)}
                    onCheckedChange={(stopSequencesEnabled) =>
                      emitParameters({ stopSequencesEnabled })
                    }
                    disabled={disabled}
                    ariaLabel={`Enable ${labels.stopSequences}`}
                    size="sm"
                    unstyled={unstyled}
                  />
                  <span className={cx(!unstyled && 'kumi-wf-param-slider-label') || undefined}>
                    {labels.stopSequences}
                  </span>
                </div>
              </div>
              <div className={cx(!unstyled && 'kumi-wf-model-stop-box') || undefined}>
                {(parameters.stopSequences ?? []).map((seq) => (
                  <span
                    key={seq}
                    className={cx(!unstyled && 'kumi-wf-model-stop-chip') || undefined}
                  >
                    <code>{seq}</code>
                    <button
                      type="button"
                      aria-label={`Remove stop sequence ${seq}`}
                      onClick={() => removeStopSequence(seq)}
                      className={cx(!unstyled && 'kumi-wf-model-stop-chip-rm') || undefined}
                    >
                      <X size={10} aria-hidden="true" />
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  value={stopDraft}
                  disabled={disabled || !parameters.stopSequencesEnabled}
                  placeholder={labels.stopSequencesPlaceholder}
                  aria-label={labels.stopSequences}
                  onChange={(event) => setStopDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ',') {
                      event.preventDefault()
                      addStopSequence()
                    }
                  }}
                  onBlur={addStopSequence}
                  className={cx(!unstyled && 'kumi-wf-model-stop-input') || undefined}
                />
              </div>
            </div>
          </div>
        </PopoverAdapter>
      ) : null}
    </div>
  )
}

export function WorkflowPromptEditor({
  messages,
  onChange,
  variableGroups,
  maxMessages = 12,
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowPromptEditorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_PROMPT_EDITOR_LABELS, ...customLabels }),
    [customLabels]
  )

  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const modalEditorRef = useRef<WorkflowTemplateEditorHandle | null>(null)

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    },
    []
  )

  const expandedMessage = useMemo(
    () => messages.find((m) => m.id === expandedId) ?? null,
    [expandedId, messages]
  )

  const updateMessage = (id: string, patch: Partial<WorkflowPromptMessage>) => {
    onChange(messages.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  }

  const removeMessage = (id: string) => {
    if (messages.length <= 1) return
    onChange(messages.filter((m) => m.id !== id))
    if (expandedId === id) setExpandedId(null)
  }

  const moveMessage = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta
    if (nextIdx < 0 || nextIdx >= messages.length) return
    const copy = [...messages]
    const current = copy[index]
    const target = copy[nextIdx]
    if (!current || !target) return
    copy[index] = target
    copy[nextIdx] = current
    onChange(copy)
  }

  const addMessage = () => {
    if (messages.length >= maxMessages) return
    const lastRole = messages[messages.length - 1]?.role
    const nextRole: WorkflowPromptRole = lastRole === 'user' ? 'assistant' : 'user'
    onChange([
      ...messages,
      {
        id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        role: nextRole,
        text: ''
      }
    ])
  }

  const handleCopy = (msg: WorkflowPromptMessage) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return
    void navigator.clipboard
      .writeText(msg.text)
      .then(() => {
        setCopiedId(msg.id)
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1500)
      })
      .catch(() => {
        // Why: Clipboard permission denial in restricted iframes should fail gracefully without throwing unhandled rejections.
      })
  }

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-prompt-stack', classNames?.root, className) || undefined}
    >
      {messages.map((msg, idx) => (
        <PromptMessageCard
          key={msg.id}
          message={msg}
          variableGroups={variableGroups}
          canDelete={messages.length > 1 && !disabled}
          canMoveUp={idx > 0 && !disabled}
          canMoveDown={idx < messages.length - 1 && !disabled}
          copied={copiedId === msg.id}
          disabled={disabled}
          labels={labels}
          unstyled={unstyled}
          classNames={classNames}
          onRoleChange={(role) => updateMessage(msg.id, { role })}
          onTextChange={(text) => updateMessage(msg.id, { text })}
          onMoveUp={() => moveMessage(idx, -1)}
          onMoveDown={() => moveMessage(idx, 1)}
          onCopy={() => handleCopy(msg)}
          onExpand={() => setExpandedId(msg.id)}
          onDelete={() => removeMessage(msg.id)}
        />
      ))}

      {!disabled && messages.length < maxMessages ? (
        <button
          type="button"
          data-slot="add-button"
          onClick={addMessage}
          className={cx(!unstyled && 'kumi-wf-prompt-add-btn', classNames?.addButton) || undefined}
        >
          <Plus size={12.5} aria-hidden="true" />
          <span>{labels.addMessage}</span>
        </button>
      ) : null}

      <ModalOverlayAdapter
        open={expandedMessage !== null}
        onOpenChange={(open) => {
          if (!open) setExpandedId(null)
        }}
        unstyled={unstyled}
        title={labels.modalTitle}
        popupClassName={cx(!unstyled && 'kumi-wf-prompt-modal') || undefined}
      >
        {expandedMessage ? (
          <>
            <div className={cx(!unstyled && 'kumi-wf-prompt-modal-head') || undefined}>
              <span
                data-role={expandedMessage.role}
                className={cx(!unstyled && 'kumi-wf-prompt-role-tag') || undefined}
              >
                {expandedMessage.role.toUpperCase()}
              </span>
              <span className={cx(!unstyled && 'kumi-wf-prompt-modal-title') || undefined}>
                {labels.modalTitle}
              </span>
              {!disabled ? (
                <PromptVariablePopover
                  variableGroups={variableGroups}
                  labels={labels}
                  unstyled={unstyled}
                  onInsert={(key) => {
                    if (modalEditorRef.current) {
                      modalEditorRef.current.insertVariable(key)
                    } else {
                      updateMessage(expandedMessage.id, {
                        text: `${expandedMessage.text}{{${key}}}`
                      })
                    }
                  }}
                />
              ) : null}
              <button
                type="button"
                aria-label={labels.closeModal}
                onClick={() => setExpandedId(null)}
                className={cx(!unstyled && 'kumi-wf-drawer-icon-btn') || undefined}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <WorkflowTemplateEditor
              editorRef={modalEditorRef}
              value={expandedMessage.text}
              variableGroups={variableGroups}
              rows={14}
              disabled={disabled}
              showVariableButton={false}
              placeholder={labels.promptPlaceholder}
              ariaLabel={labels.modalTitle}
              onChange={(text) => updateMessage(expandedMessage.id, { text })}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-wf-prompt-modal-editor') || undefined}
            />
          </>
        ) : null}
      </ModalOverlayAdapter>
    </div>
  )
}

interface PromptMessageCardProps {
  readonly message: WorkflowPromptMessage
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly canDelete: boolean
  readonly canMoveUp: boolean
  readonly canMoveDown: boolean
  readonly copied: boolean
  readonly disabled: boolean
  readonly labels: WorkflowPromptEditorLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<WorkflowPromptEditorSlot, string>>
  readonly onRoleChange: (role: WorkflowPromptRole) => void
  readonly onTextChange: (text: string) => void
  readonly onMoveUp: () => void
  readonly onMoveDown: () => void
  readonly onCopy: () => void
  readonly onExpand: () => void
  readonly onDelete: () => void
}

function PromptMessageCard({
  message,
  variableGroups,
  canDelete,
  canMoveUp,
  canMoveDown,
  copied,
  disabled,
  labels,
  unstyled,
  classNames,
  onRoleChange,
  onTextChange,
  onMoveUp,
  onMoveDown,
  onCopy,
  onExpand,
  onDelete
}: PromptMessageCardProps): ReactNode {
  const editorHandleRef = useRef<WorkflowTemplateEditorHandle | null>(null)
  const tokenEstimate = Math.max(0, Math.ceil(message.text.trim().length / 4))

  return (
    <div
      data-slot="card"
      data-role={message.role}
      className={cx(!unstyled && 'kumi-wf-prompt-card', classNames?.card) || undefined}
    >
      <div
        data-slot="card-header"
        className={cx(!unstyled && 'kumi-wf-prompt-card-head', classNames?.cardHeader) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-wf-prompt-role-select') || undefined}>
          <SelectAdapter
            value={message.role}
            options={ROLE_OPTIONS}
            size="sm"
            disabled={disabled}
            ariaLabel={labels.messageRole}
            unstyled={unstyled}
            onValueChange={(nextRole) => {
              if (nextRole === 'system' || nextRole === 'user' || nextRole === 'assistant') {
                onRoleChange(nextRole)
              }
            }}
          />
        </div>

        <span className={cx(!unstyled && 'kumi-wf-prompt-token-count') || undefined}>
          {labels.tokenEstimate(tokenEstimate)}
        </span>

        <div className={cx(!unstyled && 'kumi-wf-prompt-card-tools') || undefined}>
          {!disabled ? (
            <PromptVariablePopover
              variableGroups={variableGroups}
              labels={labels}
              unstyled={unstyled}
              onInsert={(key) => editorHandleRef.current?.insertVariable(key)}
            />
          ) : null}

          {canMoveUp ? (
            <TooltipAdapter label={labels.moveUp} unstyled={unstyled}>
              <button
                type="button"
                aria-label={labels.moveUp}
                onClick={onMoveUp}
                className={cx(!unstyled && 'kumi-wf-prompt-tool-btn') || undefined}
              >
                <ArrowUp size={12} aria-hidden="true" />
              </button>
            </TooltipAdapter>
          ) : null}

          {canMoveDown ? (
            <TooltipAdapter label={labels.moveDown} unstyled={unstyled}>
              <button
                type="button"
                aria-label={labels.moveDown}
                onClick={onMoveDown}
                className={cx(!unstyled && 'kumi-wf-prompt-tool-btn') || undefined}
              >
                <ArrowDown size={12} aria-hidden="true" />
              </button>
            </TooltipAdapter>
          ) : null}

          <TooltipAdapter label={copied ? labels.copied : labels.copyPrompt} unstyled={unstyled}>
            <button
              type="button"
              aria-label={copied ? labels.copied : labels.copyPrompt}
              onClick={onCopy}
              className={cx(!unstyled && 'kumi-wf-prompt-tool-btn') || undefined}
            >
              {copied ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <Copy size={12} aria-hidden="true" />
              )}
            </button>
          </TooltipAdapter>

          <TooltipAdapter label={labels.expandEditor} unstyled={unstyled}>
            <button
              type="button"
              aria-label={labels.expandEditor}
              onClick={onExpand}
              className={cx(!unstyled && 'kumi-wf-prompt-tool-btn') || undefined}
            >
              <Maximize2 size={12} aria-hidden="true" />
            </button>
          </TooltipAdapter>

          {canDelete ? (
            <TooltipAdapter label={labels.deleteMessage} unstyled={unstyled}>
              <button
                type="button"
                aria-label={labels.deleteMessage}
                onClick={onDelete}
                data-danger=""
                className={cx(!unstyled && 'kumi-wf-prompt-tool-btn') || undefined}
              >
                <Trash2 size={12} aria-hidden="true" />
              </button>
            </TooltipAdapter>
          ) : null}
        </div>
      </div>

      <WorkflowTemplateEditor
        editorRef={editorHandleRef}
        value={message.text}
        variableGroups={variableGroups}
        disabled={disabled}
        rows={message.role === 'system' ? 4 : 3}
        showVariableButton={false}
        placeholder={labels.promptPlaceholder}
        ariaLabel={`${message.role} prompt`}
        onChange={onTextChange}
        unstyled={unstyled}
        className={cx(!unstyled && 'kumi-wf-prompt-inline-editor', classNames?.editor) || undefined}
      />
    </div>
  )
}

interface PromptVariablePopoverProps {
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly labels: WorkflowPromptEditorLabels
  readonly unstyled: boolean
  readonly onInsert: (key: string) => void
}

function PromptVariablePopover({
  variableGroups,
  labels,
  unstyled,
  onInsert
}: PromptVariablePopoverProps): ReactNode {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return variableGroups.filter((g) => g.variables.length > 0)
    return variableGroups
      .map((g) => ({
        ...g,
        variables: g.variables.filter(
          (v) =>
            v.key.toLowerCase().includes(q) ||
            v.name.toLowerCase().includes(q) ||
            (v.nodeTitle ?? g.title).toLowerCase().includes(q)
        )
      }))
      .filter((g) => g.variables.length > 0)
  }, [query, variableGroups])

  return (
    <PopoverAdapter
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery('')
      }}
      side="bottom"
      align="end"
      sideOffset={4}
      initialFocus={inputRef}
      unstyled={unstyled}
      ariaLabel={labels.insertVariable}
      popupClassName={cx(!unstyled && 'kumi-wf-var-popover') || undefined}
      trigger={
        <button
          type="button"
          aria-label={labels.insertVariable}
          title={labels.insertVariable}
          className={cx(!unstyled && 'kumi-wf-prompt-tool-btn') || undefined}
        >
          <Braces size={12} aria-hidden="true" />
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
          ref={inputRef}
          type="text"
          value={query}
          placeholder={labels.searchVariables}
          aria-label={labels.searchVariables}
          onChange={(event) => setQuery(event.target.value)}
          className={cx(!unstyled && 'kumi-wf-var-search-input') || undefined}
        />
      </div>
      <div className={cx(!unstyled && 'kumi-wf-var-list') || undefined}>
        {filtered.length === 0 ? (
          <div className={cx(!unstyled && 'kumi-wf-var-empty') || undefined}>
            {labels.noMatchingVariables}
          </div>
        ) : (
          filtered.map((group) => (
            <div key={group.id} className={cx(!unstyled && 'kumi-wf-var-group') || undefined}>
              <div className={cx(!unstyled && 'kumi-wf-var-group-title') || undefined}>
                <span>{group.title}</span>
              </div>
              {group.variables.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => {
                    onInsert(v.key)
                    setOpen(false)
                    setQuery('')
                  }}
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
                    {v.type}
                  </span>
                </button>
              ))}
            </div>
          ))
        )}
      </div>
    </PopoverAdapter>
  )
}
