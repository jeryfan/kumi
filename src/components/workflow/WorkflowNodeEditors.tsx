'use client'
// Universal domain-agnostic workflow node configuration editors (Error Handling, HTTP Request, Code, Iteration/Loop, Variable Aggregator, Variable Assigner, and Output Mapping) for @jeryfan/kumi/workflow.
import {
  Braces,
  Check,
  Copy,
  FolderPlus,
  GitBranch,
  Plus,
  ShieldAlert,
  Trash2,
  Type
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type Ref
} from 'react'
import {
  copyTextToClipboard,
  SelectAdapter,
  SliderAdapter,
  type AdapterSelectOption
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx } from '../../utils/index.js'
import {
  WorkflowConditionBuilder,
  WorkflowKeyValueEditor,
  type WorkflowConditionBranch,
  type WorkflowKeyValueEntry
} from './WorkflowConditionBuilder.js'
import {
  WorkflowParameterSlider,
  WorkflowSection,
  WorkflowSegmentedControl,
  WorkflowToggleRow,
  WorkflowVariableSelect,
  type WorkflowOptionItem
} from './WorkflowNodeDrawer.js'
import { WorkflowTemplateEditor } from './WorkflowTemplateEditor.js'
import type { WorkflowVariableGroup, WorkflowVariableValueType } from './workflowTypes.js'

// =========================================================================
// 1. WorkflowErrorHandlingSection
// =========================================================================

export type WorkflowErrorStrategy = 'none' | 'default-value' | 'fail-branch'

export interface WorkflowNodeErrorConfig {
  readonly retryEnabled: boolean
  readonly maxRetries: number
  readonly retryIntervalMs: number
  readonly strategy: WorkflowErrorStrategy
  readonly defaultValue?: string
}

export const DEFAULT_WORKFLOW_NODE_ERROR_CONFIG: WorkflowNodeErrorConfig = {
  retryEnabled: false,
  maxRetries: 3,
  retryIntervalMs: 1000,
  strategy: 'none',
  defaultValue: ''
}

export type WorkflowErrorHandlingSectionSlot =
  | 'root'
  | 'retryPanel'
  | 'strategyPanel'
  | 'fallbackEditor'
  | 'failBranchNotice'

export interface WorkflowErrorHandlingSectionLabels {
  readonly heading: string
  readonly retryToggle: string
  readonly retryDescription: string
  readonly maxRetries: string
  readonly retryIntervalMs: string
  readonly strategyHeading: string
  readonly strategyNone: string
  readonly strategyDefaultValue: string
  readonly strategyFailBranch: string
  readonly defaultValueLabel: string
  readonly defaultValuePlaceholder: string
  readonly jsonValid: string
  readonly jsonInvalid: string
  readonly failBranchBadge: string
  readonly failBranchHint: string
}

export const DEFAULT_WORKFLOW_ERROR_HANDLING_LABELS: WorkflowErrorHandlingSectionLabels = {
  heading: 'Error Handling',
  retryToggle: 'Retry on Failure',
  retryDescription: 'Automatically re-attempt this step before triggering fallback behavior.',
  maxRetries: 'Max Retries',
  retryIntervalMs: 'Retry Interval (ms)',
  strategyHeading: 'Error Strategy',
  strategyNone: 'None',
  strategyDefaultValue: 'Default Value',
  strategyFailBranch: 'Fail Branch',
  defaultValueLabel: 'Fallback JSON Value',
  defaultValuePlaceholder: '{"status": "fallback"}',
  jsonValid: 'Valid JSON',
  jsonInvalid: 'Invalid JSON syntax',
  failBranchBadge: 'Fail Branch Port Enabled',
  failBranchHint: 'Connect the error output handle to route failures to a recovery path.'
}

export interface WorkflowErrorHandlingSectionProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange' | 'defaultValue'
> {
  readonly value?: WorkflowNodeErrorConfig
  readonly defaultValue?: WorkflowNodeErrorConfig
  readonly onChange?: (next: WorkflowNodeErrorConfig) => void
  readonly collapsible?: boolean
  readonly defaultOpen?: boolean
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowErrorHandlingSectionLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowErrorHandlingSectionSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

// =========================================================================
// 2. WorkflowHttpConfigEditor
// =========================================================================

export type WorkflowHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD'

export type WorkflowHttpBodyType =
  | 'none'
  | 'form-data'
  | 'x-www-form-urlencoded'
  | 'raw-text'
  | 'json'
  | 'binary'

export interface WorkflowHttpAuthConfig {
  readonly type: 'none' | 'api-key'
  readonly authType?: 'bearer' | 'basic' | 'custom'
  readonly headerName?: string
  readonly apiKey?: string
}

export interface WorkflowHttpTimeoutConfig {
  readonly connect: number
  readonly read: number
  readonly write: number
}

export interface WorkflowHttpConfig {
  readonly method: WorkflowHttpMethod
  readonly url: string
  readonly auth: WorkflowHttpAuthConfig
  readonly headers: readonly WorkflowKeyValueEntry[]
  readonly params: readonly WorkflowKeyValueEntry[]
  readonly bodyType: WorkflowHttpBodyType
  readonly bodyText?: string
  readonly bodyFormEntries?: readonly WorkflowKeyValueEntry[]
  readonly bodyBinaryVar?: string
  readonly timeout: WorkflowHttpTimeoutConfig
  readonly sslVerify?: boolean
  readonly followRedirects?: boolean
}

export const DEFAULT_WORKFLOW_HTTP_CONFIG: WorkflowHttpConfig = {
  method: 'GET',
  url: '',
  auth: { type: 'none', authType: 'bearer' },
  headers: [],
  params: [],
  bodyType: 'none',
  bodyText: '',
  bodyFormEntries: [],
  bodyBinaryVar: '',
  timeout: { connect: 10, read: 60, write: 20 },
  sslVerify: true,
  followRedirects: true
}

export type WorkflowHttpConfigEditorSlot =
  | 'root'
  | 'endpoint'
  | 'auth'
  | 'params'
  | 'headers'
  | 'body'
  | 'timeout'

export interface WorkflowHttpConfigEditorLabels {
  readonly method: string
  readonly url: string
  readonly urlPlaceholder: string
  readonly authHeading: string
  readonly authNone: string
  readonly authApiKey: string
  readonly authType: string
  readonly authBearer: string
  readonly authBasic: string
  readonly authCustom: string
  readonly authHeaderName: string
  readonly authHeaderPlaceholder: string
  readonly authApiKeyLabel: string
  readonly authApiKeyPlaceholder: string
  readonly paramsHeading: string
  readonly headersHeading: string
  readonly bodyHeading: string
  readonly bodyType: string
  readonly bodyNone: string
  readonly bodyFormData: string
  readonly bodyUrlEncoded: string
  readonly bodyRawText: string
  readonly bodyJson: string
  readonly bodyBinary: string
  readonly bodyTextPlaceholder: string
  readonly bodyJsonPlaceholder: string
  readonly bodyBinaryVariable: string
  readonly keyPlaceholder: string
  readonly valuePlaceholder: string
  readonly addParam: string
  readonly addHeader: string
  readonly addBodyEntry: string
  readonly timeoutHeading: string
  readonly connectTimeout: string
  readonly readTimeout: string
  readonly writeTimeout: string
  readonly sslVerify: string
  readonly followRedirects: string
}

export const DEFAULT_WORKFLOW_HTTP_CONFIG_LABELS: WorkflowHttpConfigEditorLabels = {
  method: 'HTTP method',
  url: 'Request URL',
  urlPlaceholder: 'https://api.example.com/v1/resource/{{start.id}}',
  authHeading: 'Authorization',
  authNone: 'None',
  authApiKey: 'API Key',
  authType: 'Auth Scheme',
  authBearer: 'Bearer Token',
  authBasic: 'Basic Auth',
  authCustom: 'Custom Header',
  authHeaderName: 'Header Name',
  authHeaderPlaceholder: 'X-API-Key',
  authApiKeyLabel: 'API Key / Token',
  authApiKeyPlaceholder: '{{env.api_token}}',
  paramsHeading: 'Query Params',
  headersHeading: 'Headers',
  bodyHeading: 'Body',
  bodyType: 'Body Format',
  bodyNone: 'None',
  bodyFormData: 'form-data',
  bodyUrlEncoded: 'x-www-form-urlencoded',
  bodyRawText: 'raw text',
  bodyJson: 'JSON',
  bodyBinary: 'binary',
  bodyTextPlaceholder: 'Enter raw payload or type / to insert variables…',
  bodyJsonPlaceholder: '{\n  "id": "{{start.id}}"\n}',
  bodyBinaryVariable: 'Select binary/file variable…',
  keyPlaceholder: 'Key',
  valuePlaceholder: 'Value or {{variable}}',
  addParam: 'Add Param',
  addHeader: 'Add Header',
  addBodyEntry: 'Add Field',
  timeoutHeading: 'Timeout & Network',
  connectTimeout: 'Connect (s)',
  readTimeout: 'Read (s)',
  writeTimeout: 'Write (s)',
  sslVerify: 'Verify SSL Certificate',
  followRedirects: 'Follow Redirects'
}

export interface WorkflowHttpConfigEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange' | 'defaultValue'
> {
  readonly value?: WorkflowHttpConfig
  readonly defaultValue?: WorkflowHttpConfig
  readonly onChange?: (next: WorkflowHttpConfig) => void
  readonly variableGroups?: readonly WorkflowVariableGroup[]
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowHttpConfigEditorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowHttpConfigEditorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

// =========================================================================
// 3. WorkflowCodeConfigEditor
// =========================================================================

export type WorkflowCodeLanguage = 'javascript' | 'python3'

export interface WorkflowCodeInputBinding {
  readonly id: string
  readonly name: string
  readonly variableKey: string
}

export interface WorkflowCodeOutputField {
  readonly id: string
  readonly name: string
  readonly type: WorkflowVariableValueType
}

export interface WorkflowCodeConfig {
  readonly language: WorkflowCodeLanguage
  readonly inputs: readonly WorkflowCodeInputBinding[]
  readonly code: string
  readonly outputs: readonly WorkflowCodeOutputField[]
}

export const DEFAULT_WORKFLOW_CODE_CONFIG: WorkflowCodeConfig = {
  language: 'javascript',
  inputs: [],
  code: 'function main({ input }) {\n  return { result: input }\n}\n',
  outputs: [{ id: 'out-default', name: 'result', type: 'string' }]
}

export type WorkflowCodeConfigEditorSlot = 'root' | 'inputs' | 'editor' | 'outputs'

export interface WorkflowCodeConfigEditorLabels {
  readonly inputsHeading: string
  readonly inputNamePlaceholder: string
  readonly selectInputVariable: string
  readonly addInput: string
  readonly removeInput: string
  readonly emptyInputs: string
  readonly codeHeading: string
  readonly languageLabel: string
  readonly languageJavascript: string
  readonly languagePython3: string
  readonly codeAriaLabel: string
  readonly codePlaceholder: string
  readonly copyCode: string
  readonly copied: string
  readonly outputsHeading: string
  readonly outputNamePlaceholder: string
  readonly outputTypeLabel: string
  readonly addOutput: string
  readonly removeOutput: string
  readonly emptyOutputs: string
}

export const DEFAULT_WORKFLOW_CODE_CONFIG_LABELS: WorkflowCodeConfigEditorLabels = {
  inputsHeading: 'Input Variables',
  inputNamePlaceholder: 'arg_name',
  selectInputVariable: 'Select variable…',
  addInput: 'Add Input',
  removeInput: 'Remove input variable',
  emptyInputs: 'No input variables bound.',
  codeHeading: 'Code',
  languageLabel: 'Code language',
  languageJavascript: 'JavaScript',
  languagePython3: 'Python 3',
  codeAriaLabel: 'Source code editor',
  codePlaceholder: 'Write transformation logic…',
  copyCode: 'Copy code',
  copied: 'Copied',
  outputsHeading: 'Output Variables',
  outputNamePlaceholder: 'output_key',
  outputTypeLabel: 'Output value type',
  addOutput: 'Add Output',
  removeOutput: 'Remove output variable',
  emptyOutputs: 'Declare typed output fields returned by your code.'
}

export interface WorkflowCodeConfigEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange' | 'defaultValue'
> {
  readonly value?: WorkflowCodeConfig
  readonly defaultValue?: WorkflowCodeConfig
  readonly onChange?: (next: WorkflowCodeConfig) => void
  readonly variableGroups?: readonly WorkflowVariableGroup[]
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowCodeConfigEditorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowCodeConfigEditorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

// =========================================================================
// 4. WorkflowIterationConfigEditor
// =========================================================================

export type WorkflowIterationMode = 'iteration' | 'loop'

export type WorkflowIterationErrorMethod =
  | 'terminated'
  | 'continue-on-error'
  | 'remove-abnormal-output'

export interface WorkflowLoopVariableItem {
  readonly id: string
  readonly name: string
  readonly type: WorkflowVariableValueType
  readonly value: string
}

export interface WorkflowIterationConfig {
  readonly mode: WorkflowIterationMode
  readonly inputVariable?: string
  readonly outputVariable?: string
  readonly parallel?: boolean
  readonly parallelNums?: number
  readonly errorResponseMethod?: WorkflowIterationErrorMethod
  readonly maxLoops?: number
  readonly loopVariables?: readonly WorkflowLoopVariableItem[]
  readonly breakBranches?: readonly WorkflowConditionBranch[]
}

export const DEFAULT_WORKFLOW_ITERATION_CONFIG: WorkflowIterationConfig = {
  mode: 'iteration',
  inputVariable: '',
  outputVariable: '',
  parallel: false,
  parallelNums: 5,
  errorResponseMethod: 'terminated',
  maxLoops: 10,
  loopVariables: [],
  breakBranches: []
}

export type WorkflowIterationConfigEditorSlot =
  | 'root'
  | 'modeSwitch'
  | 'iterationSection'
  | 'loopVariables'
  | 'breakConditions'
  | 'limits'

export interface WorkflowIterationConfigEditorLabels {
  readonly modeLabel: string
  readonly modeIteration: string
  readonly modeLoop: string
  readonly inputVariableHeading: string
  readonly inputVariablePlaceholder: string
  readonly outputVariableHeading: string
  readonly outputVariablePlaceholder: string
  readonly parallelHeading: string
  readonly parallelToggle: string
  readonly parallelDescription: string
  readonly maxParallelism: string
  readonly errorResponseHeading: string
  readonly errorTerminated: string
  readonly errorContinue: string
  readonly errorRemoveAbnormal: string
  readonly loopVariablesHeading: string
  readonly loopVarNamePlaceholder: string
  readonly loopVarTypeLabel: string
  readonly loopVarValuePlaceholder: string
  readonly addLoopVariable: string
  readonly removeLoopVariable: string
  readonly emptyLoopVariables: string
  readonly breakConditionsHeading: string
  readonly addBreakCondition: string
  readonly maxLoopsLabel: string
}

export const DEFAULT_WORKFLOW_ITERATION_CONFIG_LABELS: WorkflowIterationConfigEditorLabels = {
  modeLabel: 'Container mode',
  modeIteration: 'Array Iteration',
  modeLoop: 'Conditional Loop',
  inputVariableHeading: 'Input Array',
  inputVariablePlaceholder: 'Select array variable…',
  outputVariableHeading: 'Output Variable',
  outputVariablePlaceholder: 'Select output variable…',
  parallelHeading: 'Execution & Resilience',
  parallelToggle: 'Parallel Execution',
  parallelDescription: 'Run array items concurrently up to the concurrency cap.',
  maxParallelism: 'Max Concurrency',
  errorResponseHeading: 'Error Response Method',
  errorTerminated: 'Terminate on Error',
  errorContinue: 'Continue on Error',
  errorRemoveAbnormal: 'Remove Abnormal Output',
  loopVariablesHeading: 'Loop Variables',
  loopVarNamePlaceholder: 'counter',
  loopVarTypeLabel: 'Loop variable type',
  loopVarValuePlaceholder: 'Initial value',
  addLoopVariable: 'Add Loop Variable',
  removeLoopVariable: 'Remove loop variable',
  emptyLoopVariables: 'No loop-scoped variables declared.',
  breakConditionsHeading: 'Break Conditions',
  addBreakCondition: 'Add Break Condition',
  maxLoopsLabel: 'Max Loops'
}

export interface WorkflowIterationConfigEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange' | 'defaultValue'
> {
  readonly value?: WorkflowIterationConfig
  readonly defaultValue?: WorkflowIterationConfig
  readonly onChange?: (next: WorkflowIterationConfig) => void
  readonly variableGroups?: readonly WorkflowVariableGroup[]
  readonly outputVariableGroups?: readonly WorkflowVariableGroup[]
  readonly allowModeSwitch?: boolean
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowIterationConfigEditorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowIterationConfigEditorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

// =========================================================================
// 5. WorkflowVariableAggregatorEditor
// =========================================================================

export interface WorkflowAggregatorGroup {
  readonly id: string
  readonly name: string
  readonly variables: readonly string[]
}

export interface WorkflowAggregatorConfig {
  readonly groupEnabled: boolean
  readonly variables: readonly string[]
  readonly groups?: readonly WorkflowAggregatorGroup[]
}

export const DEFAULT_WORKFLOW_AGGREGATOR_CONFIG: WorkflowAggregatorConfig = {
  groupEnabled: false,
  variables: [],
  groups: []
}

export type WorkflowVariableAggregatorEditorSlot =
  | 'root'
  | 'toggle'
  | 'list'
  | 'groupCard'
  | 'empty'

export interface WorkflowVariableAggregatorEditorLabels {
  readonly heading: string
  readonly groupEnabledLabel: string
  readonly groupEnabledDescription: string
  readonly selectVariable: string
  readonly addVariable: string
  readonly removeVariable: string
  readonly emptyVariables: string
  readonly groupNamePlaceholder: string
  readonly defaultGroupName: (index: number) => string
  readonly addGroup: string
  readonly removeGroup: string
  readonly emptyGroups: string
}

export const DEFAULT_WORKFLOW_AGGREGATOR_LABELS: WorkflowVariableAggregatorEditorLabels = {
  heading: 'Variables to Aggregate',
  groupEnabledLabel: 'Aggregation Groups',
  groupEnabledDescription: 'Group branch outputs into separate named output slots.',
  selectVariable: 'Select upstream variable…',
  addVariable: 'Add Variable',
  removeVariable: 'Remove variable',
  emptyVariables: 'Add upstream variables from mutually exclusive branches to merge.',
  groupNamePlaceholder: 'Group name',
  defaultGroupName: (index) => `Group${index}`,
  addGroup: 'Add Group',
  removeGroup: 'Remove group',
  emptyGroups: 'Create one or more groups to output separate aggregated values.'
}

export interface WorkflowVariableAggregatorEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange' | 'defaultValue'
> {
  readonly value?: WorkflowAggregatorConfig
  readonly defaultValue?: WorkflowAggregatorConfig
  readonly onChange?: (next: WorkflowAggregatorConfig) => void
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowVariableAggregatorEditorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowVariableAggregatorEditorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

// =========================================================================
// 6. WorkflowVariableAssignerEditor
// =========================================================================

export type WorkflowAssignerOperation =
  | 'overwrite'
  | 'clear'
  | 'append'
  | 'extend'
  | 'add'
  | 'subtract'
  | 'multiply'
  | 'divide'

export type WorkflowAssignerInputMode = 'variable' | 'constant'

export interface WorkflowAssignerItem {
  readonly id: string
  readonly targetVariable: string
  readonly operation: WorkflowAssignerOperation
  readonly inputMode: WorkflowAssignerInputMode
  readonly value: string
}

export type WorkflowVariableAssignerEditorSlot = 'root' | 'list' | 'card' | 'empty' | 'addButton'

export interface WorkflowVariableAssignerEditorLabels {
  readonly heading: string
  readonly targetVariable: string
  readonly targetPlaceholder: string
  readonly operationLabel: string
  readonly modeLabel: string
  readonly modeVariable: string
  readonly modeConstant: string
  readonly sourcePlaceholder: string
  readonly constantPlaceholder: string
  readonly removeItem: string
  readonly addItem: string
  readonly emptyMessage: string
  readonly opOverwrite: string
  readonly opClear: string
  readonly opAppend: string
  readonly opExtend: string
  readonly opAdd: string
  readonly opSubtract: string
  readonly opMultiply: string
  readonly opDivide: string
}

export const DEFAULT_WORKFLOW_ASSIGNER_LABELS: WorkflowVariableAssignerEditorLabels = {
  heading: 'Variable Assignments',
  targetVariable: 'Target Variable',
  targetPlaceholder: 'Select target variable…',
  operationLabel: 'Write operation',
  modeLabel: 'Value source mode',
  modeVariable: 'Variable',
  modeConstant: 'Constant',
  sourcePlaceholder: 'Select source variable…',
  constantPlaceholder: 'Enter constant value…',
  removeItem: 'Remove assignment',
  addItem: 'Add Assignment',
  emptyMessage: 'No variable assignments configured yet.',
  opOverwrite: 'Overwrite',
  opClear: 'Clear',
  opAppend: 'Append',
  opExtend: 'Extend',
  opAdd: 'Add (+=)',
  opSubtract: 'Subtract (-=)',
  opMultiply: 'Multiply (*=)',
  opDivide: 'Divide (/=)'
}

export interface WorkflowVariableAssignerEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange'
> {
  readonly items?: readonly WorkflowAssignerItem[]
  readonly defaultItems?: readonly WorkflowAssignerItem[]
  readonly onChange?: (items: readonly WorkflowAssignerItem[]) => void
  readonly targetVariableGroups: readonly WorkflowVariableGroup[]
  readonly sourceVariableGroups?: readonly WorkflowVariableGroup[]
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowVariableAssignerEditorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowVariableAssignerEditorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

// =========================================================================
// 7. WorkflowOutputMappingEditor
// =========================================================================

export interface WorkflowOutputMappingItem {
  readonly id: string
  readonly name: string
  readonly variableKey: string
}

export type WorkflowOutputMappingEditorSlot = 'root' | 'list' | 'row' | 'empty' | 'addButton'

export interface WorkflowOutputMappingEditorLabels {
  readonly heading: string
  readonly namePlaceholder: string
  readonly variablePlaceholder: string
  readonly removeOutput: string
  readonly addOutput: string
  readonly emptyMessage: string
  readonly duplicateNameWarning: string
}

export const DEFAULT_WORKFLOW_OUTPUT_MAPPING_LABELS: WorkflowOutputMappingEditorLabels = {
  heading: 'Output Variables',
  namePlaceholder: 'output_name',
  variablePlaceholder: 'Select upstream variable…',
  removeOutput: 'Remove output mapping',
  addOutput: 'Add Output Variable',
  emptyMessage: 'Map upstream variables to expose them as workflow outputs.',
  duplicateNameWarning: 'Duplicate output variable name'
}

export interface WorkflowOutputMappingEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange'
> {
  readonly items?: readonly WorkflowOutputMappingItem[]
  readonly defaultItems?: readonly WorkflowOutputMappingItem[]
  readonly onChange?: (items: readonly WorkflowOutputMappingItem[]) => void
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowOutputMappingEditorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowOutputMappingEditorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

// =========================================================================
// Shared Constants
// =========================================================================

const VALUE_TYPE_OPTIONS: readonly AdapterSelectOption[] = [
  { value: 'string', label: 'String' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'Boolean' },
  { value: 'object', label: 'Object' },
  { value: 'array', label: 'Array' },
  { value: 'file', label: 'File' },
  { value: 'any', label: 'Any' }
]

const HTTP_METHOD_OPTIONS: readonly WorkflowOptionItem[] = [
  { value: 'GET', label: 'GET' },
  { value: 'POST', label: 'POST' },
  { value: 'PUT', label: 'PUT' },
  { value: 'PATCH', label: 'PATCH' },
  { value: 'DELETE', label: 'DELETE' },
  { value: 'HEAD', label: 'HEAD' }
]

// =========================================================================
// Component 1: WorkflowErrorHandlingSection
// =========================================================================

export function WorkflowErrorHandlingSection({
  value: controlledValue,
  defaultValue = DEFAULT_WORKFLOW_NODE_ERROR_CONFIG,
  onChange,
  collapsible = true,
  defaultOpen = true,
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowErrorHandlingSectionProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const idPrefix = useId()
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_ERROR_HANDLING_LABELS, ...customLabels }),
    [customLabels]
  )

  const [uncontrolled, setUncontrolled] = useState<WorkflowNodeErrorConfig>(defaultValue)
  const config = controlledValue ?? uncontrolled

  const commit = useCallback(
    (patch: Partial<WorkflowNodeErrorConfig>) => {
      const next: WorkflowNodeErrorConfig = { ...config, ...patch }
      if (controlledValue === undefined) {
        setUncontrolled(next)
      }
      onChange?.(next)
    },
    [config, controlledValue, onChange]
  )

  const strategyOptions = useMemo(
    () => [
      { value: 'none', label: labels.strategyNone, disabled },
      { value: 'default-value', label: labels.strategyDefaultValue, disabled },
      { value: 'fail-branch', label: labels.strategyFailBranch, disabled }
    ],
    [labels.strategyNone, labels.strategyDefaultValue, labels.strategyFailBranch, disabled]
  )

  const jsonState = useMemo<'empty' | 'valid' | 'invalid'>(() => {
    const raw = (config.defaultValue ?? '').trim()
    if (!raw) return 'empty'
    try {
      JSON.parse(raw)
      return 'valid'
    } catch {
      // Why: Live JSON validation shows inline syntax feedback without disrupting typing.
      return 'invalid'
    }
  }, [config.defaultValue])

  const badgeText =
    config.strategy === 'fail-branch'
      ? labels.strategyFailBranch
      : config.strategy === 'default-value'
        ? labels.strategyDefaultValue
        : config.retryEnabled
          ? `${config.maxRetries}x`
          : undefined

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-ne-root', classNames?.root, className) || undefined}
    >
      <WorkflowSection
        title={labels.heading}
        badge={badgeText}
        collapsible={collapsible}
        defaultOpen={defaultOpen}
        unstyled={unstyled}
      >
        <div
          data-slot="retry-panel"
          className={cx(!unstyled && 'kumi-wf-ne-stack', classNames?.retryPanel) || undefined}
        >
          <WorkflowToggleRow
            label={labels.retryToggle}
            description={labels.retryDescription}
            checked={config.retryEnabled}
            disabled={disabled}
            unstyled={unstyled}
            onCheckedChange={(retryEnabled) => commit({ retryEnabled })}
          />

          {config.retryEnabled ? (
            <div className={cx(!unstyled && 'kumi-wf-ne-card') || undefined}>
              <div className={cx(!unstyled && 'kumi-wf-ne-field') || undefined}>
                <div className={cx(!unstyled && 'kumi-wf-ne-field-head') || undefined}>
                  <label
                    htmlFor={`${idPrefix}-max-retries`}
                    className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}
                  >
                    {labels.maxRetries}
                  </label>
                  <input
                    id={`${idPrefix}-max-retries`}
                    type="number"
                    min={1}
                    max={10}
                    step={1}
                    disabled={disabled}
                    value={config.maxRetries}
                    onChange={(event) => {
                      const num = Number(event.target.value)
                      if (Number.isFinite(num)) {
                        commit({ maxRetries: clamp(Math.round(num), 1, 10) })
                      }
                    }}
                    className={cx(!unstyled && 'kumi-wf-ife-num-pill') || undefined}
                  />
                </div>
                <SliderAdapter
                  value={clamp(config.maxRetries, 1, 10)}
                  min={1}
                  max={10}
                  step={1}
                  disabled={disabled}
                  ariaLabel={`${labels.maxRetries} slider`}
                  onValueChange={(val) => commit({ maxRetries: clamp(Math.round(val), 1, 10) })}
                  unstyled={unstyled}
                />
              </div>

              <div className={cx(!unstyled && 'kumi-wf-ne-field') || undefined}>
                <label
                  htmlFor={`${idPrefix}-retry-interval`}
                  className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}
                >
                  {labels.retryIntervalMs}
                </label>
                <input
                  id={`${idPrefix}-retry-interval`}
                  type="number"
                  min={0}
                  step={100}
                  disabled={disabled}
                  value={config.retryIntervalMs}
                  onChange={(event) => {
                    const num = Number(event.target.value)
                    if (Number.isFinite(num) && num >= 0) {
                      commit({ retryIntervalMs: Math.round(num) })
                    }
                  }}
                  className={cx(!unstyled && 'kumi-wf-input') || undefined}
                />
              </div>
            </div>
          ) : null}
        </div>

        <div
          data-slot="strategy-panel"
          className={cx(!unstyled && 'kumi-wf-ne-stack', classNames?.strategyPanel) || undefined}
        >
          <span className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}>
            {labels.strategyHeading}
          </span>
          <WorkflowSegmentedControl
            value={config.strategy}
            options={strategyOptions}
            size="sm"
            ariaLabel={labels.strategyHeading}
            unstyled={unstyled}
            onValueChange={(nextStrategy) => {
              if (
                nextStrategy === 'none' ||
                nextStrategy === 'default-value' ||
                nextStrategy === 'fail-branch'
              ) {
                commit({ strategy: nextStrategy })
              }
            }}
          />

          {config.strategy === 'default-value' ? (
            <div
              data-slot="fallback-editor"
              className={
                cx(!unstyled && 'kumi-wf-ne-field', classNames?.fallbackEditor) || undefined
              }
            >
              <div className={cx(!unstyled && 'kumi-wf-ne-field-head') || undefined}>
                <label
                  htmlFor={`${idPrefix}-fallback-json`}
                  className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}
                >
                  {labels.defaultValueLabel}
                </label>
                {jsonState !== 'empty' ? (
                  <span
                    data-status={jsonState}
                    className={cx(!unstyled && 'kumi-wf-ife-json-status') || undefined}
                  >
                    {jsonState === 'valid' ? labels.jsonValid : labels.jsonInvalid}
                  </span>
                ) : null}
              </div>
              <textarea
                id={`${idPrefix}-fallback-json`}
                rows={3}
                spellCheck={false}
                disabled={disabled}
                placeholder={labels.defaultValuePlaceholder}
                value={config.defaultValue ?? ''}
                aria-invalid={jsonState === 'invalid' ? true : undefined}
                onChange={(event) => commit({ defaultValue: event.target.value })}
                className={cx(!unstyled && 'kumi-wf-textarea') || undefined}
              />
            </div>
          ) : null}

          {config.strategy === 'fail-branch' ? (
            <div
              data-slot="fail-branch-notice"
              className={
                cx(!unstyled && 'kumi-wf-ne-notice', classNames?.failBranchNotice) || undefined
              }
            >
              <div className={cx(!unstyled && 'kumi-wf-ne-notice-head') || undefined}>
                <GitBranch size={13} aria-hidden="true" />
                <span>{labels.failBranchBadge}</span>
              </div>
              <span className={cx(!unstyled && 'kumi-wf-ne-notice-desc') || undefined}>
                {labels.failBranchHint}
              </span>
            </div>
          ) : null}
        </div>
      </WorkflowSection>
    </div>
  )
}

// =========================================================================
// Component 2: WorkflowHttpConfigEditor
// =========================================================================

export function WorkflowHttpConfigEditor({
  value: controlledValue,
  defaultValue = DEFAULT_WORKFLOW_HTTP_CONFIG,
  onChange,
  variableGroups = [],
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowHttpConfigEditorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const idPrefix = useId()
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_HTTP_CONFIG_LABELS, ...customLabels }),
    [customLabels]
  )

  const [uncontrolled, setUncontrolled] = useState<WorkflowHttpConfig>(defaultValue)
  const config = controlledValue ?? uncontrolled

  const commit = useCallback(
    (patch: Partial<WorkflowHttpConfig>) => {
      const next: WorkflowHttpConfig = { ...config, ...patch }
      if (controlledValue === undefined) {
        setUncontrolled(next)
      }
      onChange?.(next)
    },
    [config, controlledValue, onChange]
  )

  const authTypeModeOptions = useMemo(
    () => [
      { value: 'none', label: labels.authNone, disabled },
      { value: 'api-key', label: labels.authApiKey, disabled }
    ],
    [labels.authNone, labels.authApiKey, disabled]
  )

  const authSchemeOptions = useMemo<readonly WorkflowOptionItem[]>(
    () => [
      { value: 'bearer', label: labels.authBearer },
      { value: 'basic', label: labels.authBasic },
      { value: 'custom', label: labels.authCustom }
    ],
    [labels.authBearer, labels.authBasic, labels.authCustom]
  )

  const bodyTypeOptions = useMemo<readonly WorkflowOptionItem[]>(
    () => [
      { value: 'none', label: labels.bodyNone },
      { value: 'form-data', label: labels.bodyFormData },
      { value: 'x-www-form-urlencoded', label: labels.bodyUrlEncoded },
      { value: 'raw-text', label: labels.bodyRawText },
      { value: 'json', label: labels.bodyJson },
      { value: 'binary', label: labels.bodyBinary }
    ],
    [
      labels.bodyNone,
      labels.bodyFormData,
      labels.bodyUrlEncoded,
      labels.bodyRawText,
      labels.bodyJson,
      labels.bodyBinary
    ]
  )

  const updateTimeout = (field: keyof WorkflowHttpTimeoutConfig, raw: string) => {
    const parsed = Number(raw)
    if (!Number.isFinite(parsed) || parsed < 0) return
    commit({
      timeout: {
        ...config.timeout,
        [field]: Math.round(parsed)
      }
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
      className={cx(!unstyled && 'kumi-wf-ne-root', classNames?.root, className) || undefined}
    >
      {/* Endpoint Bar */}
      <div
        data-slot="endpoint"
        className={cx(!unstyled && 'kumi-wf-http-endpoint', classNames?.endpoint) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-wf-http-method-wrap') || undefined}>
          <SelectAdapter
            value={config.method}
            options={HTTP_METHOD_OPTIONS}
            size="sm"
            disabled={disabled}
            ariaLabel={labels.method}
            unstyled={unstyled}
            onValueChange={(nextMethod) => {
              if (isHttpMethod(nextMethod)) {
                commit({ method: nextMethod })
              }
            }}
          />
        </div>
        <div className={cx(!unstyled && 'kumi-wf-http-url-wrap') || undefined}>
          <WorkflowTemplateEditor
            value={config.url}
            variableGroups={variableGroups}
            multiline={false}
            disabled={disabled}
            placeholder={labels.urlPlaceholder}
            ariaLabel={labels.url}
            onChange={(url) => commit({ url })}
            unstyled={unstyled}
          />
        </div>
      </div>

      {/* Authorization */}
      <WorkflowSection
        title={labels.authHeading}
        badge={config.auth.type === 'api-key' ? (config.auth.authType ?? 'bearer') : undefined}
        collapsible
        defaultOpen={config.auth.type === 'api-key'}
        unstyled={unstyled}
        className={classNames?.auth}
      >
        <WorkflowSegmentedControl
          value={config.auth.type}
          options={authTypeModeOptions}
          size="sm"
          ariaLabel={labels.authHeading}
          unstyled={unstyled}
          onValueChange={(nextType) => {
            if (nextType === 'none' || nextType === 'api-key') {
              commit({
                auth: {
                  ...config.auth,
                  type: nextType,
                  authType: config.auth.authType ?? 'bearer'
                }
              })
            }
          }}
        />

        {config.auth.type === 'api-key' ? (
          <div className={cx(!unstyled && 'kumi-wf-ne-card') || undefined}>
            <div className={cx(!unstyled && 'kumi-wf-ne-field') || undefined}>
              <span className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}>
                {labels.authType}
              </span>
              <SelectAdapter
                value={config.auth.authType ?? 'bearer'}
                options={authSchemeOptions}
                size="sm"
                disabled={disabled}
                ariaLabel={labels.authType}
                unstyled={unstyled}
                onValueChange={(nextScheme) => {
                  if (
                    nextScheme === 'bearer' ||
                    nextScheme === 'basic' ||
                    nextScheme === 'custom'
                  ) {
                    commit({ auth: { ...config.auth, authType: nextScheme } })
                  }
                }}
              />
            </div>

            {config.auth.authType === 'custom' ? (
              <div className={cx(!unstyled && 'kumi-wf-ne-field') || undefined}>
                <label
                  htmlFor={`${idPrefix}-auth-header`}
                  className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}
                >
                  {labels.authHeaderName}
                </label>
                <input
                  id={`${idPrefix}-auth-header`}
                  type="text"
                  disabled={disabled}
                  value={config.auth.headerName ?? ''}
                  placeholder={labels.authHeaderPlaceholder}
                  onChange={(event) =>
                    commit({ auth: { ...config.auth, headerName: event.target.value } })
                  }
                  className={cx(!unstyled && 'kumi-wf-input') || undefined}
                />
              </div>
            ) : null}

            <div className={cx(!unstyled && 'kumi-wf-ne-field') || undefined}>
              <span className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}>
                {labels.authApiKeyLabel}
              </span>
              <WorkflowTemplateEditor
                value={config.auth.apiKey ?? ''}
                variableGroups={variableGroups}
                multiline={false}
                disabled={disabled}
                placeholder={labels.authApiKeyPlaceholder}
                ariaLabel={labels.authApiKeyLabel}
                onChange={(apiKey) => commit({ auth: { ...config.auth, apiKey } })}
                unstyled={unstyled}
              />
            </div>
          </div>
        ) : null}
      </WorkflowSection>

      {/* Query Params */}
      <WorkflowSection
        title={labels.paramsHeading}
        badge={config.params.length > 0 ? config.params.length : undefined}
        collapsible
        defaultOpen
        unstyled={unstyled}
        className={classNames?.params}
      >
        <WorkflowKeyValueEditor
          entries={config.params}
          onChange={(params) => commit({ params })}
          valueMode="template"
          variableGroups={variableGroups}
          keyPlaceholder={labels.keyPlaceholder}
          valuePlaceholder={labels.valuePlaceholder}
          addLabel={labels.addParam}
          disabled={disabled}
          unstyled={unstyled}
        />
      </WorkflowSection>

      {/* Headers */}
      <WorkflowSection
        title={labels.headersHeading}
        badge={config.headers.length > 0 ? config.headers.length : undefined}
        collapsible
        defaultOpen
        unstyled={unstyled}
        className={classNames?.headers}
      >
        <WorkflowKeyValueEditor
          entries={config.headers}
          onChange={(headers) => commit({ headers })}
          valueMode="template"
          variableGroups={variableGroups}
          keyPlaceholder={labels.keyPlaceholder}
          valuePlaceholder={labels.valuePlaceholder}
          addLabel={labels.addHeader}
          disabled={disabled}
          unstyled={unstyled}
        />
      </WorkflowSection>

      {/* Request Body */}
      <WorkflowSection
        title={labels.bodyHeading}
        badge={config.bodyType !== 'none' ? config.bodyType : undefined}
        collapsible
        defaultOpen
        unstyled={unstyled}
        className={classNames?.body}
      >
        <SelectAdapter
          value={config.bodyType}
          options={bodyTypeOptions}
          size="sm"
          disabled={disabled}
          ariaLabel={labels.bodyType}
          unstyled={unstyled}
          onValueChange={(nextBodyType) => {
            if (isHttpBodyType(nextBodyType)) {
              commit({ bodyType: nextBodyType })
            }
          }}
        />

        {config.bodyType === 'form-data' || config.bodyType === 'x-www-form-urlencoded' ? (
          <WorkflowKeyValueEditor
            entries={config.bodyFormEntries ?? []}
            onChange={(bodyFormEntries) => commit({ bodyFormEntries })}
            valueMode="template"
            variableGroups={variableGroups}
            keyPlaceholder={labels.keyPlaceholder}
            valuePlaceholder={labels.valuePlaceholder}
            addLabel={labels.addBodyEntry}
            disabled={disabled}
            unstyled={unstyled}
          />
        ) : config.bodyType === 'raw-text' || config.bodyType === 'json' ? (
          <WorkflowTemplateEditor
            value={config.bodyText ?? ''}
            variableGroups={variableGroups}
            multiline
            rows={5}
            disabled={disabled}
            placeholder={
              config.bodyType === 'json' ? labels.bodyJsonPlaceholder : labels.bodyTextPlaceholder
            }
            ariaLabel={labels.bodyHeading}
            onChange={(bodyText) => commit({ bodyText })}
            unstyled={unstyled}
          />
        ) : config.bodyType === 'binary' ? (
          <WorkflowVariableSelect
            value={config.bodyBinaryVar ?? ''}
            groups={variableGroups}
            disabled={disabled}
            placeholder={labels.bodyBinaryVariable}
            ariaLabel={labels.bodyBinaryVariable}
            unstyled={unstyled}
            onChange={(bodyBinaryVar) => commit({ bodyBinaryVar })}
          />
        ) : null}
      </WorkflowSection>

      {/* Timeout & SSL */}
      <WorkflowSection
        title={labels.timeoutHeading}
        collapsible
        defaultOpen={false}
        unstyled={unstyled}
        className={classNames?.timeout}
      >
        <div className={cx(!unstyled && 'kumi-wf-ife-form-grid-3') || undefined}>
          <div className={cx(!unstyled && 'kumi-wf-ne-field') || undefined}>
            <label
              htmlFor={`${idPrefix}-to-connect`}
              className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}
            >
              {labels.connectTimeout}
            </label>
            <input
              id={`${idPrefix}-to-connect`}
              type="number"
              min={0}
              disabled={disabled}
              value={config.timeout.connect}
              onChange={(event) => updateTimeout('connect', event.target.value)}
              className={cx(!unstyled && 'kumi-wf-input') || undefined}
            />
          </div>
          <div className={cx(!unstyled && 'kumi-wf-ne-field') || undefined}>
            <label
              htmlFor={`${idPrefix}-to-read`}
              className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}
            >
              {labels.readTimeout}
            </label>
            <input
              id={`${idPrefix}-to-read`}
              type="number"
              min={0}
              disabled={disabled}
              value={config.timeout.read}
              onChange={(event) => updateTimeout('read', event.target.value)}
              className={cx(!unstyled && 'kumi-wf-input') || undefined}
            />
          </div>
          <div className={cx(!unstyled && 'kumi-wf-ne-field') || undefined}>
            <label
              htmlFor={`${idPrefix}-to-write`}
              className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}
            >
              {labels.writeTimeout}
            </label>
            <input
              id={`${idPrefix}-to-write`}
              type="number"
              min={0}
              disabled={disabled}
              value={config.timeout.write}
              onChange={(event) => updateTimeout('write', event.target.value)}
              className={cx(!unstyled && 'kumi-wf-input') || undefined}
            />
          </div>
        </div>

        <WorkflowToggleRow
          label={labels.sslVerify}
          checked={config.sslVerify ?? true}
          disabled={disabled}
          unstyled={unstyled}
          onCheckedChange={(sslVerify) => commit({ sslVerify })}
        />
        <WorkflowToggleRow
          label={labels.followRedirects}
          checked={config.followRedirects ?? true}
          disabled={disabled}
          unstyled={unstyled}
          onCheckedChange={(followRedirects) => commit({ followRedirects })}
        />
      </WorkflowSection>
    </div>
  )
}

// =========================================================================
// Component 3: WorkflowCodeConfigEditor
// =========================================================================

export function WorkflowCodeConfigEditor({
  value: controlledValue,
  defaultValue = DEFAULT_WORKFLOW_CODE_CONFIG,
  onChange,
  variableGroups = [],
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowCodeConfigEditorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_CODE_CONFIG_LABELS, ...customLabels }),
    [customLabels]
  )

  const [uncontrolled, setUncontrolled] = useState<WorkflowCodeConfig>(defaultValue)
  const config = controlledValue ?? uncontrolled
  const [copied, setCopied] = useState(false)
  const isMountedRef = useRef(true)
  const copyTimerRef = useRef<number | null>(null)
  const codeGutterRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const commit = useCallback(
    (patch: Partial<WorkflowCodeConfig>) => {
      const next: WorkflowCodeConfig = { ...config, ...patch }
      if (controlledValue === undefined) {
        setUncontrolled(next)
      }
      onChange?.(next)
    },
    [config, controlledValue, onChange]
  )

  const languageOptions = useMemo(
    () => [
      { value: 'javascript', label: labels.languageJavascript, disabled },
      { value: 'python3', label: labels.languagePython3, disabled }
    ],
    [labels.languageJavascript, labels.languagePython3, disabled]
  )

  const lineCount = useMemo(() => Math.max(1, config.code.split('\n').length), [config.code])

  const handleCopyCode = () => {
    void copyTextToClipboard(config.code).then((ok) => {
      if (!ok || !isMountedRef.current) return
      setCopied(true)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        setCopied(false)
      }, 1500)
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
      className={cx(!unstyled && 'kumi-wf-ne-root', classNames?.root, className) || undefined}
    >
      {/* Input Variable Bindings */}
      <WorkflowSection
        title={labels.inputsHeading}
        badge={config.inputs.length}
        collapsible
        defaultOpen
        unstyled={unstyled}
        className={classNames?.inputs}
      >
        <div className={cx(!unstyled && 'kumi-wf-ne-stack') || undefined}>
          {config.inputs.length === 0 ? (
            <div className={cx(!unstyled && 'kumi-wf-kv-empty') || undefined}>
              {labels.emptyInputs}
            </div>
          ) : (
            config.inputs.map((item) => (
              <div key={item.id} className={cx(!unstyled && 'kumi-wf-kv-row') || undefined}>
                <input
                  type="text"
                  disabled={disabled}
                  value={item.name}
                  placeholder={labels.inputNamePlaceholder}
                  aria-label={labels.inputNamePlaceholder}
                  onChange={(event) =>
                    commit({
                      inputs: config.inputs.map((row) =>
                        row.id === item.id ? { ...row, name: event.target.value } : row
                      )
                    })
                  }
                  className={cx(!unstyled && 'kumi-wf-kv-key-input') || undefined}
                />
                <WorkflowVariableSelect
                  value={item.variableKey}
                  groups={variableGroups}
                  disabled={disabled}
                  placeholder={labels.selectInputVariable}
                  unstyled={unstyled}
                  onChange={(variableKey) =>
                    commit({
                      inputs: config.inputs.map((row) =>
                        row.id === item.id ? { ...row, variableKey } : row
                      )
                    })
                  }
                />
                {!disabled ? (
                  <button
                    type="button"
                    aria-label={labels.removeInput}
                    onClick={() =>
                      commit({
                        inputs: config.inputs.filter((row) => row.id !== item.id)
                      })
                    }
                    className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ))
          )}
          {!disabled ? (
            <button
              type="button"
              onClick={() =>
                commit({
                  inputs: [
                    ...config.inputs,
                    { id: createNodeEditorId('cin'), name: '', variableKey: '' }
                  ]
                })
              }
              className={cx(!unstyled && 'kumi-wf-kv-add-btn') || undefined}
            >
              <Plus size={12} aria-hidden="true" />
              <span>{labels.addInput}</span>
            </button>
          ) : null}
        </div>
      </WorkflowSection>

      {/* Code Surface */}
      <WorkflowSection
        title={labels.codeHeading}
        unstyled={unstyled}
        className={classNames?.editor}
        action={
          <div className={cx(!unstyled && 'kumi-wf-code-toolbar') || undefined}>
            <WorkflowSegmentedControl
              value={config.language}
              options={languageOptions}
              size="sm"
              ariaLabel={labels.languageLabel}
              unstyled={unstyled}
              onValueChange={(nextLang) => {
                if (nextLang === 'javascript' || nextLang === 'python3') {
                  commit({ language: nextLang })
                }
              }}
            />
            <button
              type="button"
              aria-label={copied ? labels.copied : labels.copyCode}
              onClick={handleCopyCode}
              className={cx(!unstyled && 'kumi-wf-icon-btn') || undefined}
            >
              {copied ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <Copy size={12} aria-hidden="true" />
              )}
            </button>
          </div>
        }
      >
        <div
          data-slot="code-surface"
          data-language={config.language}
          className={cx(!unstyled && 'kumi-wf-code-surface') || undefined}
        >
          <div
            ref={codeGutterRef}
            data-slot="code-gutter"
            className={cx(!unstyled && 'kumi-wf-code-gutter') || undefined}
            aria-hidden="true"
          >
            {Array.from({ length: lineCount }, (_, index) => (
              <span
                key={index + 1}
                className={cx(!unstyled && 'kumi-wf-code-line-no') || undefined}
              >
                {index + 1}
              </span>
            ))}
          </div>
          <textarea
            value={config.code}
            disabled={disabled}
            spellCheck={false}
            rows={Math.min(16, Math.max(6, lineCount))}
            aria-label={labels.codeAriaLabel}
            placeholder={labels.codePlaceholder}
            onChange={(event) => commit({ code: event.target.value })}
            onScroll={(event) => {
              if (codeGutterRef.current) {
                codeGutterRef.current.scrollTop = event.currentTarget.scrollTop
              }
            }}
            className={cx(!unstyled && 'kumi-wf-code-textarea') || undefined}
          />
        </div>
      </WorkflowSection>

      {/* Typed Output Schema */}
      <WorkflowSection
        title={labels.outputsHeading}
        badge={config.outputs.length}
        collapsible
        defaultOpen
        unstyled={unstyled}
        className={classNames?.outputs}
      >
        <div className={cx(!unstyled && 'kumi-wf-ne-stack') || undefined}>
          {config.outputs.length === 0 ? (
            <div className={cx(!unstyled && 'kumi-wf-kv-empty') || undefined}>
              {labels.emptyOutputs}
            </div>
          ) : (
            config.outputs.map((item) => (
              <div key={item.id} className={cx(!unstyled && 'kumi-wf-kv-row') || undefined}>
                <input
                  type="text"
                  disabled={disabled}
                  value={item.name}
                  placeholder={labels.outputNamePlaceholder}
                  aria-label={labels.outputNamePlaceholder}
                  onChange={(event) =>
                    commit({
                      outputs: config.outputs.map((row) =>
                        row.id === item.id ? { ...row, name: event.target.value } : row
                      )
                    })
                  }
                  className={cx(!unstyled && 'kumi-wf-kv-key-input') || undefined}
                />
                <div className={cx(!unstyled && 'kumi-wf-kv-type-wrap') || undefined}>
                  <SelectAdapter
                    value={item.type}
                    options={VALUE_TYPE_OPTIONS}
                    size="sm"
                    disabled={disabled}
                    ariaLabel={labels.outputTypeLabel}
                    unstyled={unstyled}
                    onValueChange={(nextType) => {
                      if (isVariableValueType(nextType)) {
                        commit({
                          outputs: config.outputs.map((row) =>
                            row.id === item.id ? { ...row, type: nextType } : row
                          )
                        })
                      }
                    }}
                  />
                </div>
                {!disabled ? (
                  <button
                    type="button"
                    aria-label={labels.removeOutput}
                    onClick={() =>
                      commit({
                        outputs: config.outputs.filter((row) => row.id !== item.id)
                      })
                    }
                    className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ))
          )}
          {!disabled ? (
            <button
              type="button"
              onClick={() =>
                commit({
                  outputs: [
                    ...config.outputs,
                    { id: createNodeEditorId('cout'), name: '', type: 'string' }
                  ]
                })
              }
              className={cx(!unstyled && 'kumi-wf-kv-add-btn') || undefined}
            >
              <Plus size={12} aria-hidden="true" />
              <span>{labels.addOutput}</span>
            </button>
          ) : null}
        </div>
      </WorkflowSection>
    </div>
  )
}

// =========================================================================
// Component 4: WorkflowIterationConfigEditor
// =========================================================================

export function WorkflowIterationConfigEditor({
  value: controlledValue,
  defaultValue = DEFAULT_WORKFLOW_ITERATION_CONFIG,
  onChange,
  variableGroups = [],
  outputVariableGroups,
  allowModeSwitch = false,
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowIterationConfigEditorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_ITERATION_CONFIG_LABELS, ...customLabels }),
    [customLabels]
  )

  const [uncontrolled, setUncontrolled] = useState<WorkflowIterationConfig>(defaultValue)
  const config = controlledValue ?? uncontrolled
  const resolvedOutputGroups = outputVariableGroups ?? variableGroups

  const commit = useCallback(
    (patch: Partial<WorkflowIterationConfig>) => {
      const next: WorkflowIterationConfig = { ...config, ...patch }
      if (controlledValue === undefined) {
        setUncontrolled(next)
      }
      onChange?.(next)
    },
    [config, controlledValue, onChange]
  )

  const modeOptions = useMemo(
    () => [
      { value: 'iteration', label: labels.modeIteration, disabled },
      { value: 'loop', label: labels.modeLoop, disabled }
    ],
    [labels.modeIteration, labels.modeLoop, disabled]
  )

  const errorMethodOptions = useMemo<readonly WorkflowOptionItem[]>(
    () => [
      { value: 'terminated', label: labels.errorTerminated },
      { value: 'continue-on-error', label: labels.errorContinue },
      { value: 'remove-abnormal-output', label: labels.errorRemoveAbnormal }
    ],
    [labels.errorTerminated, labels.errorContinue, labels.errorRemoveAbnormal]
  )

  const loopVariables = config.loopVariables ?? []
  const breakBranches = config.breakBranches ?? []

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      data-mode={config.mode}
      className={cx(!unstyled && 'kumi-wf-ne-root', classNames?.root, className) || undefined}
    >
      {allowModeSwitch ? (
        <div
          data-slot="mode-switch"
          className={cx(!unstyled && 'kumi-wf-ne-field', classNames?.modeSwitch) || undefined}
        >
          <WorkflowSegmentedControl
            value={config.mode}
            options={modeOptions}
            size="sm"
            ariaLabel={labels.modeLabel}
            unstyled={unstyled}
            onValueChange={(nextMode) => {
              if (nextMode === 'iteration' || nextMode === 'loop') {
                commit({ mode: nextMode })
              }
            }}
          />
        </div>
      ) : null}

      {config.mode === 'iteration' ? (
        <div
          data-slot="iteration-section"
          className={cx(!unstyled && 'kumi-wf-ne-stack', classNames?.iterationSection) || undefined}
        >
          <WorkflowSection title={labels.inputVariableHeading} unstyled={unstyled}>
            <WorkflowVariableSelect
              value={config.inputVariable ?? ''}
              groups={variableGroups}
              disabled={disabled}
              placeholder={labels.inputVariablePlaceholder}
              ariaLabel={labels.inputVariableHeading}
              unstyled={unstyled}
              onChange={(inputVariable) => commit({ inputVariable })}
            />
          </WorkflowSection>

          <WorkflowSection title={labels.outputVariableHeading} unstyled={unstyled}>
            <WorkflowVariableSelect
              value={config.outputVariable ?? ''}
              groups={resolvedOutputGroups}
              disabled={disabled}
              placeholder={labels.outputVariablePlaceholder}
              ariaLabel={labels.outputVariableHeading}
              unstyled={unstyled}
              onChange={(outputVariable) => commit({ outputVariable })}
            />
          </WorkflowSection>

          <WorkflowSection title={labels.parallelHeading} unstyled={unstyled}>
            <WorkflowToggleRow
              label={labels.parallelToggle}
              description={labels.parallelDescription}
              checked={Boolean(config.parallel)}
              disabled={disabled}
              unstyled={unstyled}
              onCheckedChange={(parallel) => commit({ parallel })}
            />

            {config.parallel ? (
              <WorkflowParameterSlider
                label={labels.maxParallelism}
                value={clamp(config.parallelNums ?? 5, 1, 10)}
                min={1}
                max={10}
                step={1}
                disabled={disabled}
                formatValue={(v) => String(Math.round(v))}
                onChange={(val) => commit({ parallelNums: clamp(Math.round(val), 1, 10) })}
                unstyled={unstyled}
              />
            ) : null}

            <div className={cx(!unstyled && 'kumi-wf-ne-field') || undefined}>
              <span className={cx(!unstyled && 'kumi-wf-ne-label') || undefined}>
                {labels.errorResponseHeading}
              </span>
              <SelectAdapter
                value={config.errorResponseMethod ?? 'terminated'}
                options={errorMethodOptions}
                size="sm"
                disabled={disabled}
                ariaLabel={labels.errorResponseHeading}
                unstyled={unstyled}
                onValueChange={(nextMethod) => {
                  if (
                    nextMethod === 'terminated' ||
                    nextMethod === 'continue-on-error' ||
                    nextMethod === 'remove-abnormal-output'
                  ) {
                    commit({ errorResponseMethod: nextMethod })
                  }
                }}
              />
            </div>
          </WorkflowSection>
        </div>
      ) : (
        <>
          <WorkflowSection
            title={labels.loopVariablesHeading}
            badge={loopVariables.length}
            collapsible
            defaultOpen
            unstyled={unstyled}
            className={classNames?.loopVariables}
          >
            <div className={cx(!unstyled && 'kumi-wf-ne-stack') || undefined}>
              {loopVariables.length === 0 ? (
                <div className={cx(!unstyled && 'kumi-wf-kv-empty') || undefined}>
                  {labels.emptyLoopVariables}
                </div>
              ) : (
                loopVariables.map((item) => (
                  <div
                    key={item.id}
                    className={cx(!unstyled && 'kumi-wf-loop-var-card') || undefined}
                  >
                    <div className={cx(!unstyled && 'kumi-wf-loop-var-top') || undefined}>
                      <input
                        type="text"
                        disabled={disabled}
                        value={item.name}
                        placeholder={labels.loopVarNamePlaceholder}
                        aria-label={labels.loopVarNamePlaceholder}
                        onChange={(event) =>
                          commit({
                            loopVariables: loopVariables.map((row) =>
                              row.id === item.id ? { ...row, name: event.target.value } : row
                            )
                          })
                        }
                        className={cx(!unstyled && 'kumi-wf-kv-key-input') || undefined}
                      />
                      <div className={cx(!unstyled && 'kumi-wf-kv-type-wrap') || undefined}>
                        <SelectAdapter
                          value={item.type}
                          options={VALUE_TYPE_OPTIONS}
                          size="sm"
                          disabled={disabled}
                          ariaLabel={labels.loopVarTypeLabel}
                          unstyled={unstyled}
                          onValueChange={(nextType) => {
                            if (isVariableValueType(nextType)) {
                              commit({
                                loopVariables: loopVariables.map((row) =>
                                  row.id === item.id ? { ...row, type: nextType } : row
                                )
                              })
                            }
                          }}
                        />
                      </div>
                      {!disabled ? (
                        <button
                          type="button"
                          aria-label={labels.removeLoopVariable}
                          onClick={() =>
                            commit({
                              loopVariables: loopVariables.filter((row) => row.id !== item.id)
                            })
                          }
                          className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                    <input
                      type="text"
                      disabled={disabled}
                      value={item.value}
                      placeholder={labels.loopVarValuePlaceholder}
                      aria-label={labels.loopVarValuePlaceholder}
                      onChange={(event) =>
                        commit({
                          loopVariables: loopVariables.map((row) =>
                            row.id === item.id ? { ...row, value: event.target.value } : row
                          )
                        })
                      }
                      className={cx(!unstyled && 'kumi-wf-input') || undefined}
                    />
                  </div>
                ))
              )}

              {!disabled ? (
                <button
                  type="button"
                  onClick={() =>
                    commit({
                      loopVariables: [
                        ...loopVariables,
                        { id: createNodeEditorId('lvar'), name: '', type: 'string', value: '' }
                      ]
                    })
                  }
                  className={cx(!unstyled && 'kumi-wf-kv-add-btn') || undefined}
                >
                  <Plus size={12} aria-hidden="true" />
                  <span>{labels.addLoopVariable}</span>
                </button>
              ) : null}
            </div>
          </WorkflowSection>

          <WorkflowSection
            title={labels.breakConditionsHeading}
            collapsible
            defaultOpen
            unstyled={unstyled}
            className={classNames?.breakConditions}
          >
            {breakBranches.length === 0 ? (
              !disabled ? (
                <button
                  type="button"
                  onClick={() =>
                    commit({
                      breakBranches: [
                        {
                          id: createNodeEditorId('brk-branch'),
                          logicalOperator: 'and',
                          conditions: [
                            {
                              id: createNodeEditorId('brk-cond'),
                              variable: '',
                              operator: 'is',
                              value: '',
                              valueMode: 'constant'
                            }
                          ]
                        }
                      ]
                    })
                  }
                  className={cx(!unstyled && 'kumi-wf-kv-add-btn') || undefined}
                >
                  <Plus size={12} aria-hidden="true" />
                  <span>{labels.addBreakCondition}</span>
                </button>
              ) : null
            ) : (
              <WorkflowConditionBuilder
                branches={breakBranches}
                onChange={(nextBranches) => commit({ breakBranches: nextBranches })}
                variableGroups={variableGroups}
                allowMultipleBranches={false}
                showElse={false}
                disabled={disabled}
                unstyled={unstyled}
              />
            )}
          </WorkflowSection>

          <div
            data-slot="limits"
            className={cx(!unstyled && 'kumi-wf-ne-field', classNames?.limits) || undefined}
          >
            <WorkflowParameterSlider
              label={labels.maxLoopsLabel}
              value={clamp(config.maxLoops ?? 10, 1, 100)}
              min={1}
              max={100}
              step={1}
              disabled={disabled}
              formatValue={(v) => String(Math.round(v))}
              onChange={(val) => commit({ maxLoops: clamp(Math.round(val), 1, 100) })}
              unstyled={unstyled}
            />
          </div>
        </>
      )}
    </div>
  )
}

// =========================================================================
// Component 5: WorkflowVariableAggregatorEditor
// =========================================================================

export function WorkflowVariableAggregatorEditor({
  value: controlledValue,
  defaultValue = DEFAULT_WORKFLOW_AGGREGATOR_CONFIG,
  onChange,
  variableGroups,
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowVariableAggregatorEditorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_AGGREGATOR_LABELS, ...customLabels }),
    [customLabels]
  )

  const [uncontrolled, setUncontrolled] = useState<WorkflowAggregatorConfig>(defaultValue)
  const config = controlledValue ?? uncontrolled
  const groups = config.groups ?? []

  const commit = useCallback(
    (patch: Partial<WorkflowAggregatorConfig>) => {
      const next: WorkflowAggregatorConfig = { ...config, ...patch }
      if (controlledValue === undefined) {
        setUncontrolled(next)
      }
      onChange?.(next)
    },
    [config, controlledValue, onChange]
  )

  const handleToggleGroups = (groupEnabled: boolean) => {
    if (groupEnabled && groups.length === 0) {
      commit({
        groupEnabled: true,
        groups: [
          {
            id: createNodeEditorId('agg-grp'),
            name: labels.defaultGroupName(1),
            variables: config.variables.length > 0 ? [...config.variables] : ['']
          }
        ]
      })
      return
    }
    commit({ groupEnabled })
  }

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-ne-root', classNames?.root, className) || undefined}
    >
      <div
        data-slot="toggle"
        className={cx(!unstyled && 'kumi-wf-ne-field', classNames?.toggle) || undefined}
      >
        <WorkflowToggleRow
          label={labels.groupEnabledLabel}
          description={labels.groupEnabledDescription}
          checked={config.groupEnabled}
          disabled={disabled}
          unstyled={unstyled}
          onCheckedChange={handleToggleGroups}
        />
      </div>

      {!config.groupEnabled ? (
        <WorkflowSection
          title={labels.heading}
          badge={config.variables.filter(Boolean).length}
          unstyled={unstyled}
          className={classNames?.list}
        >
          <div className={cx(!unstyled && 'kumi-wf-ne-stack') || undefined}>
            {config.variables.length === 0 ? (
              <div
                data-slot="empty"
                className={cx(!unstyled && 'kumi-wf-kv-empty', classNames?.empty) || undefined}
              >
                {labels.emptyVariables}
              </div>
            ) : (
              config.variables.map((varKey, idx) => (
                <div
                  key={`var-${idx}`}
                  className={cx(!unstyled && 'kumi-wf-agg-var-row') || undefined}
                >
                  <WorkflowVariableSelect
                    value={varKey}
                    groups={variableGroups}
                    disabled={disabled}
                    placeholder={labels.selectVariable}
                    ariaLabel={`${labels.selectVariable} ${idx + 1}`}
                    unstyled={unstyled}
                    onChange={(nextKey) =>
                      commit({
                        variables: config.variables.map((v, i) => (i === idx ? nextKey : v))
                      })
                    }
                  />
                  {!disabled ? (
                    <button
                      type="button"
                      aria-label={`${labels.removeVariable} ${idx + 1}`}
                      onClick={() =>
                        commit({
                          variables: config.variables.filter((_, i) => i !== idx)
                        })
                      }
                      className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ))
            )}

            {!disabled ? (
              <button
                type="button"
                onClick={() => commit({ variables: [...config.variables, ''] })}
                className={cx(!unstyled && 'kumi-wf-kv-add-btn') || undefined}
              >
                <Plus size={12} aria-hidden="true" />
                <span>{labels.addVariable}</span>
              </button>
            ) : null}
          </div>
        </WorkflowSection>
      ) : (
        <div
          data-slot="list"
          className={cx(!unstyled && 'kumi-wf-ne-stack', classNames?.list) || undefined}
        >
          {groups.length === 0 ? (
            <div
              data-slot="empty"
              className={cx(!unstyled && 'kumi-wf-kv-empty', classNames?.empty) || undefined}
            >
              {labels.emptyGroups}
            </div>
          ) : (
            groups.map((group) => (
              <div
                key={group.id}
                data-slot="group-card"
                className={cx(!unstyled && 'kumi-wf-ne-card', classNames?.groupCard) || undefined}
              >
                <div className={cx(!unstyled && 'kumi-wf-agg-group-head') || undefined}>
                  <input
                    type="text"
                    disabled={disabled}
                    value={group.name}
                    placeholder={labels.groupNamePlaceholder}
                    aria-label={labels.groupNamePlaceholder}
                    onChange={(event) =>
                      commit({
                        groups: groups.map((g) =>
                          g.id === group.id ? { ...g, name: event.target.value } : g
                        )
                      })
                    }
                    className={cx(!unstyled && 'kumi-wf-kv-key-input') || undefined}
                  />
                  {!disabled ? (
                    <button
                      type="button"
                      aria-label={`${labels.removeGroup}: ${group.name}`}
                      onClick={() =>
                        commit({
                          groups: groups.filter((g) => g.id !== group.id)
                        })
                      }
                      className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                <div className={cx(!unstyled && 'kumi-wf-ne-stack') || undefined}>
                  {group.variables.map((varKey, idx) => (
                    <div
                      key={`${group.id}-${idx}`}
                      className={cx(!unstyled && 'kumi-wf-agg-var-row') || undefined}
                    >
                      <WorkflowVariableSelect
                        value={varKey}
                        groups={variableGroups}
                        disabled={disabled}
                        placeholder={labels.selectVariable}
                        ariaLabel={`${group.name} ${labels.selectVariable} ${idx + 1}`}
                        unstyled={unstyled}
                        onChange={(nextKey) =>
                          commit({
                            groups: groups.map((g) =>
                              g.id === group.id
                                ? {
                                    ...g,
                                    variables: g.variables.map((v, i) => (i === idx ? nextKey : v))
                                  }
                                : g
                            )
                          })
                        }
                      />
                      {!disabled ? (
                        <button
                          type="button"
                          aria-label={`${labels.removeVariable} ${idx + 1}`}
                          onClick={() =>
                            commit({
                              groups: groups.map((g) =>
                                g.id === group.id
                                  ? {
                                      ...g,
                                      variables: g.variables.filter((_, i) => i !== idx)
                                    }
                                  : g
                              )
                            })
                          }
                          className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  ))}

                  {!disabled ? (
                    <button
                      type="button"
                      onClick={() =>
                        commit({
                          groups: groups.map((g) =>
                            g.id === group.id ? { ...g, variables: [...g.variables, ''] } : g
                          )
                        })
                      }
                      className={cx(!unstyled && 'kumi-wf-cond-add-cond') || undefined}
                    >
                      <Plus size={11.5} aria-hidden="true" />
                      <span>{labels.addVariable}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          )}

          {!disabled ? (
            <button
              type="button"
              onClick={() =>
                commit({
                  groups: [
                    ...groups,
                    {
                      id: createNodeEditorId('agg-grp'),
                      name: labels.defaultGroupName(groups.length + 1),
                      variables: ['']
                    }
                  ]
                })
              }
              className={cx(!unstyled && 'kumi-wf-kv-add-btn') || undefined}
            >
              <FolderPlus size={12.5} aria-hidden="true" />
              <span>{labels.addGroup}</span>
            </button>
          ) : null}
        </div>
      )}
    </div>
  )
}

// =========================================================================
// Component 6: WorkflowVariableAssignerEditor
// =========================================================================

export function WorkflowVariableAssignerEditor({
  items: controlledItems,
  defaultItems = [],
  onChange,
  targetVariableGroups,
  sourceVariableGroups,
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowVariableAssignerEditorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_ASSIGNER_LABELS, ...customLabels }),
    [customLabels]
  )

  const [uncontrolledItems, setUncontrolledItems] =
    useState<readonly WorkflowAssignerItem[]>(defaultItems)
  const items = controlledItems !== undefined ? controlledItems : uncontrolledItems
  const rhsGroups = sourceVariableGroups ?? targetVariableGroups

  const commitItems = useCallback(
    (next: readonly WorkflowAssignerItem[]) => {
      if (controlledItems === undefined) {
        setUncontrolledItems(next)
      }
      onChange?.(next)
    },
    [controlledItems, onChange]
  )

  const updateItem = (id: string, patch: Partial<WorkflowAssignerItem>) => {
    commitItems(items.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  const operationOptions = useMemo<readonly AdapterSelectOption[]>(
    () => [
      { value: 'overwrite', label: labels.opOverwrite },
      { value: 'clear', label: labels.opClear },
      { value: 'append', label: labels.opAppend },
      { value: 'extend', label: labels.opExtend },
      { value: 'add', label: labels.opAdd },
      { value: 'subtract', label: labels.opSubtract },
      { value: 'multiply', label: labels.opMultiply },
      { value: 'divide', label: labels.opDivide }
    ],
    [
      labels.opOverwrite,
      labels.opClear,
      labels.opAppend,
      labels.opExtend,
      labels.opAdd,
      labels.opSubtract,
      labels.opMultiply,
      labels.opDivide
    ]
  )

  const inputModeOptions = useMemo(
    () => [
      {
        value: 'variable',
        label: labels.modeVariable,
        icon: <Braces size={11} />,
        disabled
      },
      {
        value: 'constant',
        label: labels.modeConstant,
        icon: <Type size={11} />,
        disabled
      }
    ],
    [labels.modeVariable, labels.modeConstant, disabled]
  )

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-ne-root', classNames?.root, className) || undefined}
    >
      <WorkflowSection
        title={labels.heading}
        badge={items.length}
        unstyled={unstyled}
        className={classNames?.list}
      >
        <div className={cx(!unstyled && 'kumi-wf-ne-stack') || undefined}>
          {items.length === 0 ? (
            <div
              data-slot="empty"
              className={cx(!unstyled && 'kumi-wf-kv-empty', classNames?.empty) || undefined}
            >
              {labels.emptyMessage}
            </div>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                data-slot="card"
                className={cx(!unstyled && 'kumi-wf-ne-card', classNames?.card) || undefined}
              >
                <div className={cx(!unstyled && 'kumi-wf-agg-var-row') || undefined}>
                  <WorkflowVariableSelect
                    value={item.targetVariable}
                    groups={targetVariableGroups}
                    disabled={disabled}
                    placeholder={labels.targetPlaceholder}
                    ariaLabel={labels.targetVariable}
                    unstyled={unstyled}
                    onChange={(targetVariable) => updateItem(item.id, { targetVariable })}
                  />
                  {!disabled ? (
                    <button
                      type="button"
                      aria-label={labels.removeItem}
                      onClick={() => commitItems(items.filter((row) => row.id !== item.id))}
                      className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                <div className={cx(!unstyled && 'kumi-wf-assign-op-row') || undefined}>
                  <div className={cx(!unstyled && 'kumi-wf-assign-op-select') || undefined}>
                    <SelectAdapter
                      value={item.operation}
                      options={operationOptions}
                      size="sm"
                      disabled={disabled}
                      ariaLabel={labels.operationLabel}
                      unstyled={unstyled}
                      onValueChange={(nextOp) => {
                        if (isAssignerOperation(nextOp)) {
                          updateItem(item.id, {
                            operation: nextOp,
                            value: nextOp === 'clear' ? '' : item.value
                          })
                        }
                      }}
                    />
                  </div>

                  {item.operation !== 'clear' ? (
                    <WorkflowSegmentedControl
                      value={item.inputMode}
                      options={inputModeOptions}
                      size="sm"
                      ariaLabel={labels.modeLabel}
                      unstyled={unstyled}
                      onValueChange={(nextMode) => {
                        if (nextMode === 'variable' || nextMode === 'constant') {
                          updateItem(item.id, { inputMode: nextMode, value: '' })
                        }
                      }}
                    />
                  ) : null}
                </div>

                {item.operation !== 'clear' ? (
                  item.inputMode === 'variable' ? (
                    <WorkflowVariableSelect
                      value={item.value}
                      groups={rhsGroups}
                      disabled={disabled}
                      placeholder={labels.sourcePlaceholder}
                      ariaLabel={labels.sourcePlaceholder}
                      unstyled={unstyled}
                      onChange={(value) => updateItem(item.id, { value })}
                    />
                  ) : (
                    <input
                      type="text"
                      disabled={disabled}
                      value={item.value}
                      placeholder={labels.constantPlaceholder}
                      aria-label={labels.constantPlaceholder}
                      onChange={(event) => updateItem(item.id, { value: event.target.value })}
                      className={cx(!unstyled && 'kumi-wf-input') || undefined}
                    />
                  )
                ) : null}
              </div>
            ))
          )}

          {!disabled ? (
            <button
              type="button"
              data-slot="add-button"
              onClick={() =>
                commitItems([
                  ...items,
                  {
                    id: createNodeEditorId('assign'),
                    targetVariable: '',
                    operation: 'overwrite',
                    inputMode: 'variable',
                    value: ''
                  }
                ])
              }
              className={cx(!unstyled && 'kumi-wf-kv-add-btn', classNames?.addButton) || undefined}
            >
              <Plus size={12} aria-hidden="true" />
              <span>{labels.addItem}</span>
            </button>
          ) : null}
        </div>
      </WorkflowSection>
    </div>
  )
}

// =========================================================================
// Component 7: WorkflowOutputMappingEditor
// =========================================================================

export function WorkflowOutputMappingEditor({
  items: controlledItems,
  defaultItems = [],
  onChange,
  variableGroups,
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowOutputMappingEditorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_OUTPUT_MAPPING_LABELS, ...customLabels }),
    [customLabels]
  )

  const [uncontrolledItems, setUncontrolledItems] =
    useState<readonly WorkflowOutputMappingItem[]>(defaultItems)
  const items = controlledItems !== undefined ? controlledItems : uncontrolledItems

  const commitItems = useCallback(
    (next: readonly WorkflowOutputMappingItem[]) => {
      if (controlledItems === undefined) {
        setUncontrolledItems(next)
      }
      onChange?.(next)
    },
    [controlledItems, onChange]
  )

  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of items) {
      const clean = item.name.trim()
      if (!clean) continue
      counts.set(clean, (counts.get(clean) ?? 0) + 1)
    }
    const dupes = new Set<string>()
    for (const [name, count] of counts) {
      if (count > 1) dupes.add(name)
    }
    return dupes
  }, [items])

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-ne-root', classNames?.root, className) || undefined}
    >
      <WorkflowSection
        title={labels.heading}
        badge={items.length}
        unstyled={unstyled}
        className={classNames?.list}
      >
        <div className={cx(!unstyled && 'kumi-wf-ne-stack') || undefined}>
          {items.length === 0 ? (
            <div
              data-slot="empty"
              className={cx(!unstyled && 'kumi-wf-kv-empty', classNames?.empty) || undefined}
            >
              {labels.emptyMessage}
            </div>
          ) : (
            items.map((item) => {
              const isDuplicate = duplicateNames.has(item.name.trim())
              return (
                <div
                  key={item.id}
                  data-slot="row"
                  data-invalid={isDuplicate ? '' : undefined}
                  className={cx(!unstyled && 'kumi-wf-kv-row', classNames?.row) || undefined}
                >
                  <input
                    type="text"
                    disabled={disabled}
                    value={item.name}
                    placeholder={labels.namePlaceholder}
                    aria-label={labels.namePlaceholder}
                    aria-invalid={isDuplicate ? true : undefined}
                    title={isDuplicate ? labels.duplicateNameWarning : undefined}
                    onChange={(event) =>
                      commitItems(
                        items.map((row) =>
                          row.id === item.id ? { ...row, name: event.target.value } : row
                        )
                      )
                    }
                    className={cx(!unstyled && 'kumi-wf-kv-key-input') || undefined}
                  />
                  <WorkflowVariableSelect
                    value={item.variableKey}
                    groups={variableGroups}
                    disabled={disabled}
                    placeholder={labels.variablePlaceholder}
                    unstyled={unstyled}
                    onChange={(variableKey) =>
                      commitItems(
                        items.map((row) => (row.id === item.id ? { ...row, variableKey } : row))
                      )
                    }
                  />
                  {!disabled ? (
                    <button
                      type="button"
                      aria-label={labels.removeOutput}
                      onClick={() => commitItems(items.filter((row) => row.id !== item.id))}
                      className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              )
            })
          )}

          {duplicateNames.size > 0 ? (
            <div role="alert" className={cx(!unstyled && 'kumi-wf-ne-warn-row') || undefined}>
              <ShieldAlert size={12} aria-hidden="true" />
              <span>{labels.duplicateNameWarning}</span>
            </div>
          ) : null}

          {!disabled ? (
            <button
              type="button"
              data-slot="add-button"
              onClick={() =>
                commitItems([
                  ...items,
                  { id: createNodeEditorId('out'), name: '', variableKey: '' }
                ])
              }
              className={cx(!unstyled && 'kumi-wf-kv-add-btn', classNames?.addButton) || undefined}
            >
              <Plus size={12} aria-hidden="true" />
              <span>{labels.addOutput}</span>
            </button>
          ) : null}
        </div>
      </WorkflowSection>
    </div>
  )
}

// =========================================================================
// Internal Pure Helpers
// =========================================================================

function createNodeEditorId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function isHttpMethod(value: string): value is WorkflowHttpMethod {
  return (
    value === 'GET' ||
    value === 'POST' ||
    value === 'PUT' ||
    value === 'PATCH' ||
    value === 'DELETE' ||
    value === 'HEAD'
  )
}

function isHttpBodyType(value: string): value is WorkflowHttpBodyType {
  return (
    value === 'none' ||
    value === 'form-data' ||
    value === 'x-www-form-urlencoded' ||
    value === 'raw-text' ||
    value === 'json' ||
    value === 'binary'
  )
}

function isVariableValueType(value: string): value is WorkflowVariableValueType {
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

function isAssignerOperation(value: string): value is WorkflowAssignerOperation {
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
