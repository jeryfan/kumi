// Public workflow debugging, variable inspection, test-run, and checklist types for @jeryfan/kumi/workflow (L2 editors domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { WorkflowEdge, WorkflowNode, WorkflowNodeStatus } from './types.js'

export type WorkflowVariableValueType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'object'
  | 'array'
  | 'file'
  | 'any'

export type WorkflowVariableScope = 'sys' | 'env' | 'conversation' | 'node'

export interface WorkflowNodeOutputSchema {
  readonly name: string
  /** Optional explicit canonical variable key (defaults to `${nodeId}.${name}`). */
  readonly key?: string
  readonly label?: string
  readonly type: WorkflowVariableValueType
  readonly description?: string
}

export interface WorkflowVariableDefinition {
  /** Canonical reference key used inside `{{key}}` expressions, e.g. `sys.query` or `node-llm.text`. */
  readonly key: string
  readonly name: string
  readonly label?: string
  readonly type: WorkflowVariableValueType
  readonly scope: WorkflowVariableScope
  readonly nodeId?: string
  readonly nodeTitle?: string
  readonly nodeIcon?: ReactNode
  readonly description?: string
  readonly value?: unknown
  readonly overridden?: boolean
  readonly secret?: boolean
  readonly required?: boolean
  readonly defaultValue?: unknown
}

export interface WorkflowVariableGroup {
  readonly id: string
  readonly title: string
  readonly scope: WorkflowVariableScope
  readonly nodeId?: string
  readonly nodeStatus?: WorkflowNodeStatus
  readonly icon?: ReactNode
  readonly variables: readonly WorkflowVariableDefinition[]
}

export type WorkflowValidationSeverity = 'error' | 'warning'

export interface WorkflowValidationIssue {
  readonly id: string
  readonly severity: WorkflowValidationSeverity
  readonly nodeId?: string
  readonly nodeTitle?: string
  readonly fieldKey?: string
  readonly message: string
  readonly hint?: string
}

export interface WorkflowValidationRuleContext {
  readonly nodes: readonly WorkflowNode[]
  readonly edges: readonly WorkflowEdge[]
  readonly upstreamByNode: ReadonlyMap<string, readonly WorkflowVariableDefinition[]>
  readonly knownVariableKeys: ReadonlySet<string>
}

export type WorkflowValidationRule = (
  context: WorkflowValidationRuleContext
) => readonly WorkflowValidationIssue[]

export interface ValidateWorkflowGraphOptions {
  readonly nodes: readonly WorkflowNode[]
  readonly edges: readonly WorkflowEdge[]
  readonly entryNodeTypes?: readonly string[]
  readonly terminalNodeTypes?: readonly string[]
  readonly globalVariables?: readonly WorkflowVariableDefinition[]
  readonly getNodeOutputs?: (node: WorkflowNode) => readonly WorkflowNodeOutputSchema[]
  readonly getContainerScopedVariables?: (node: WorkflowNode) => readonly WorkflowNodeOutputSchema[]
  readonly extractVariableRefs?: (node: WorkflowNode) => readonly string[]
  readonly rules?: readonly WorkflowValidationRule[]
  readonly detectCycles?: boolean
  readonly checkDisconnected?: boolean
}

export interface ResolveUpstreamVariablesOptions {
  readonly nodeId: string
  readonly nodes: readonly WorkflowNode[]
  readonly edges: readonly WorkflowEdge[]
  readonly globalVariables?: readonly WorkflowVariableDefinition[]
  readonly getNodeOutputs?: (node: WorkflowNode) => readonly WorkflowNodeOutputSchema[]
  readonly getContainerScopedVariables?: (node: WorkflowNode) => readonly WorkflowNodeOutputSchema[]
  readonly runtimeValues?: Readonly<Record<string, unknown>>
  readonly overriddenKeys?: ReadonlySet<string>
}

export type WorkflowRunMode = 'workflow' | 'single-step'
export type WorkflowRunStatus = 'idle' | 'running' | 'success' | 'error' | 'exception' | 'aborted'
export type WorkflowRunTab = 'input' | 'result' | 'detail' | 'tracing'
export type WorkflowPanelAppearance = 'docked' | 'floating'
export type WorkflowTraceStepFilter = 'all' | 'failed' | 'running' | 'success'

export interface WorkflowRunInputOption {
  readonly value: string
  readonly label: string
}

export interface WorkflowRunFileValue {
  readonly id: string
  readonly name: string
  readonly transferMethod: 'local_file' | 'remote_url'
  readonly url?: string
  readonly size?: number
  readonly mimeType?: string
  readonly fileType?: string
  readonly file?: File
}

export interface WorkflowRunInputField {
  readonly name: string
  readonly label: string
  readonly type?:
    | 'text'
    | 'textarea'
    | 'number'
    | 'boolean'
    | 'select'
    | 'json'
    | 'file'
    | 'file-list'
  readonly required?: boolean
  readonly placeholder?: string
  readonly description?: string
  readonly defaultValue?: unknown
  readonly options?: readonly WorkflowRunInputOption[]
  readonly maxLength?: number
  readonly min?: number
  readonly max?: number
  readonly step?: number
  readonly allowedFileTypes?: readonly ('document' | 'image' | 'audio' | 'video' | 'custom')[]
  readonly customExtensions?: readonly string[]
  readonly uploadMethod?: 'local_file' | 'remote_url' | 'both'
  readonly maxFiles?: number
}

export interface WorkflowRunStep {
  readonly id: string
  readonly nodeId: string
  readonly title: string
  readonly nodeType?: string
  readonly icon?: ReactNode
  readonly status: WorkflowNodeStatus
  readonly startOffsetMs?: number
  readonly durationMs?: number
  readonly parentStepId?: string
  readonly iterationIndex?: number
  readonly tokens?: number
  readonly inputs?: unknown
  readonly processData?: unknown
  readonly outputs?: unknown
  readonly error?: string
  readonly startedAt?: string
}

export interface WorkflowRunRecord {
  readonly id: string
  readonly mode: WorkflowRunMode
  readonly status: WorkflowRunStatus
  readonly targetNodeId?: string
  readonly targetNodeTitle?: string
  readonly startedAt?: string
  readonly durationMs?: number
  readonly totalTokens?: number
  readonly inputs?: Readonly<Record<string, unknown>>
  readonly outputs?: unknown
  readonly error?: string
  readonly steps: readonly WorkflowRunStep[]
}

export type VariableInspectorSlot =
  | 'root'
  | 'header'
  | 'search'
  | 'body'
  | 'sidebar'
  | 'group'
  | 'item'
  | 'detail'
  | 'editor'
  | 'empty'

export interface VariableInspectorLabels {
  readonly region: string
  readonly title: string
  readonly searchPlaceholder: string
  readonly clearSearch: string
  readonly resetAll: string
  readonly resetVariable: string
  readonly copyRef: string
  readonly copied: string
  readonly editValue: string
  readonly saveValue: string
  readonly cancelEdit: string
  readonly invalidJson: string
  readonly invalidNumber: string
  readonly invalidBoolean: string
  readonly focusNode: string
  readonly runNode: string
  readonly overriddenBadge: string
  readonly emptyTitle: string
  readonly emptySelection: string
  readonly noMatches: string
  readonly scopeSys: string
  readonly scopeEnv: string
  readonly scopeConversation: string
  readonly scopeNode: string
  readonly secretTag: string
  readonly revealSecret: string
  readonly hideSecret: string
  readonly revealSecretAria: string
  readonly hideSecretAria: string
  readonly variableCount: (count: number) => string
  readonly overriddenCount: (count: number) => string
  readonly close: string
}

export const DEFAULT_VARIABLE_INSPECTOR_LABELS: VariableInspectorLabels = {
  region: 'Variable inspector',
  title: 'Variables',
  searchPlaceholder: 'Filter variables…',
  clearSearch: 'Clear filter',
  resetAll: 'Clear overrides',
  resetVariable: 'Reset value',
  copyRef: 'Copy reference',
  copied: 'Copied',
  editValue: 'Mock value',
  saveValue: 'Apply',
  cancelEdit: 'Cancel',
  invalidJson: 'Enter valid JSON for object or array values.',
  invalidNumber: 'Enter a valid finite number.',
  invalidBoolean: 'Select true or false.',
  focusNode: 'Locate node on canvas',
  runNode: 'Run this step',
  overriddenBadge: 'Mocked',
  emptyTitle: 'No runtime variables captured yet.',
  emptySelection: 'Select a variable to inspect or override its value.',
  noMatches: 'No variables match the current filter.',
  scopeSys: 'SYS',
  scopeEnv: 'ENV',
  scopeConversation: 'CONV',
  scopeNode: 'NODE',
  secretTag: 'SEC',
  revealSecret: 'Reveal',
  hideSecret: 'Hide',
  revealSecretAria: 'Reveal secret value',
  hideSecretAria: 'Hide secret value',
  variableCount: (count) => `${count} vars`,
  overriddenCount: (count) => `${count} mocked`,
  close: 'Close variable inspector'
}

export interface VariableInspectorProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly appearance?: WorkflowPanelAppearance
  readonly groups: readonly WorkflowVariableGroup[]
  readonly selectedVariableKey?: string | null
  readonly defaultSelectedVariableKey?: string | null
  readonly onSelectVariable?: (variable: WorkflowVariableDefinition | null) => void
  readonly onChangeValue?: (variable: WorkflowVariableDefinition, nextValue: unknown) => void
  readonly onResetVariable?: (variable: WorkflowVariableDefinition) => void
  readonly onResetAll?: () => void
  readonly onFocusNode?: (nodeId: string) => void
  readonly onRunNode?: (nodeId: string) => void
  readonly renderValue?: (variable: WorkflowVariableDefinition) => ReactNode
  readonly onClose?: () => void
  readonly readOnly?: boolean
  readonly headerExtra?: ReactNode
  readonly emptyState?: ReactNode
  readonly labels?: Partial<VariableInspectorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<VariableInspectorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export type WorkflowRunPanelSlot =
  | 'root'
  | 'header'
  | 'tabs'
  | 'body'
  | 'form'
  | 'metrics'
  | 'result'
  | 'detail'
  | 'traceFilters'
  | 'stepList'
  | 'stepCard'
  | 'empty'

export interface WorkflowRunPanelLabels {
  readonly region: string
  readonly workflowTitle: string
  readonly singleStepTitle: string
  readonly tabInput: string
  readonly tabResult: string
  readonly tabDetail: string
  readonly tabTracing: string
  readonly startRun: string
  readonly runStep: string
  readonly stopRun: string
  readonly rerun: string
  readonly clearRun: string
  readonly statusIdle: string
  readonly statusRunning: string
  readonly statusSuccess: string
  readonly statusError: string
  readonly statusException: string
  readonly statusAborted: string
  readonly metricDuration: string
  readonly metricTokens: string
  readonly metricSteps: string
  readonly detailRunId: string
  readonly detailStatus: string
  readonly detailStartedAt: string
  readonly detailDuration: string
  readonly detailTotalTokens: string
  readonly detailStepCounts: string
  readonly detailSummary: string
  readonly filterAll: string
  readonly filterFailed: string
  readonly filterRunning: string
  readonly filterSuccess: string
  readonly rerunFromStep: string
  readonly noMatchingSteps: string
  readonly sectionInput: string
  readonly sectionProcess: string
  readonly sectionOutput: string
  readonly sectionError: string
  readonly noInputsNeeded: string
  readonly noRunYet: string
  readonly noStepsYet: string
  readonly focusNode: string
  readonly copy: string
  readonly copied: string
  readonly invalidJsonField: string
  readonly invalidNumberField: string
  readonly requiredField: string
  readonly uploadFile: string
  readonly uploadFiles: string
  readonly addFileUrl: string
  readonly fileUrlPlaceholder: string
  readonly removeFile: string
  readonly invalidFileUrl: string
  readonly fileUploadFailed: string
  readonly maxFilesReached: (max: number) => string
  readonly maxLengthExceeded: (max: number) => string
  readonly minNumberExceeded: (min: number) => string
  readonly maxNumberExceeded: (max: number) => string
  readonly fileCountHint: (current: number, max: number) => string
  readonly runsHistory: (count: number) => string
  readonly clearHistory: string
  readonly tokensUnit: (count: number) => string
  readonly iterationBadge: (index: number) => string
}

export const DEFAULT_WORKFLOW_RUN_PANEL_LABELS: WorkflowRunPanelLabels = {
  region: 'Workflow test run',
  workflowTitle: 'Test Run',
  singleStepTitle: 'Last Run',
  tabInput: 'Input',
  tabResult: 'Result',
  tabDetail: 'Detail',
  tabTracing: 'Tracing',
  startRun: 'Start Run',
  runStep: 'Run Step',
  stopRun: 'Stop',
  rerun: 'Re-run',
  clearRun: 'Clear',
  statusIdle: 'Ready',
  statusRunning: 'Running…',
  statusSuccess: 'Succeeded',
  statusError: 'Failed',
  statusException: 'Exception',
  statusAborted: 'Stopped',
  metricDuration: 'Duration',
  metricTokens: 'Tokens',
  metricSteps: 'Steps',
  detailRunId: 'Run ID',
  detailStatus: 'Status',
  detailStartedAt: 'Started',
  detailDuration: 'Duration',
  detailTotalTokens: 'Total Tokens',
  detailStepCounts: 'Steps',
  detailSummary: 'Final Output',
  filterAll: 'All',
  filterFailed: 'Failed',
  filterRunning: 'Running',
  filterSuccess: 'Success',
  rerunFromStep: 'Re-run from step',
  noMatchingSteps: 'No steps match this filter.',
  sectionInput: 'Input',
  sectionProcess: 'Process',
  sectionOutput: 'Output',
  sectionError: 'Error',
  noInputsNeeded: 'No input parameters required. Run immediately.',
  noRunYet: 'Execute a test run to inspect outputs and step traces.',
  noStepsYet: 'No execution steps recorded yet.',
  focusNode: 'Locate node on canvas',
  copy: 'Copy',
  copied: 'Copied',
  invalidJsonField: 'Invalid JSON syntax',
  invalidNumberField: 'Enter a valid number',
  requiredField: 'Required',
  uploadFile: 'Upload file',
  uploadFiles: 'Upload files',
  addFileUrl: 'Add',
  fileUrlPlaceholder: 'https://example.com/document.pdf',
  removeFile: 'Remove file',
  invalidFileUrl: 'Enter a valid http(s) URL',
  fileUploadFailed: 'File upload failed',
  maxFilesReached: (max) => `Up to ${max} ${max === 1 ? 'file' : 'files'} allowed`,
  maxLengthExceeded: (max) => `Maximum ${max} characters`,
  minNumberExceeded: (min) => `Must be at least ${min}`,
  maxNumberExceeded: (max) => `Must be at most ${max}`,
  fileCountHint: (current, max) => `${current} / ${max}`,
  runsHistory: (count) => `Runs (${count})`,
  clearHistory: 'Clear history',
  tokensUnit: (count) => `${count} tok`,
  iterationBadge: (index) => `Iteration #${index + 1}`
}

export interface WorkflowRunPanelProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly mode?: WorkflowRunMode
  readonly appearance?: WorkflowPanelAppearance
  readonly targetNode?: {
    readonly id: string
    readonly title: string
    readonly icon?: ReactNode
  }
  readonly inputFields?: readonly WorkflowRunInputField[]
  readonly inputValues?: Readonly<Record<string, unknown>>
  readonly defaultInputValues?: Readonly<Record<string, unknown>>
  readonly onInputValuesChange?: (nextValues: Record<string, unknown>) => void
  readonly onUploadFile?: (
    file: File,
    field: WorkflowRunInputField
  ) => Promise<WorkflowRunFileValue | null | undefined> | WorkflowRunFileValue | null | undefined
  readonly run?: WorkflowRunRecord | null
  readonly activeTab?: WorkflowRunTab
  readonly defaultActiveTab?: WorkflowRunTab
  readonly onActiveTabChange?: (tab: WorkflowRunTab) => void
  readonly onRun?: (inputs: Record<string, unknown>) => void
  readonly onStop?: () => void
  readonly onClearRun?: () => void
  readonly onFocusNode?: (nodeId: string) => void
  readonly onRerunFromStep?: (step: WorkflowRunStep) => void
  readonly renderTrace?: (run: WorkflowRunRecord) => ReactNode
  readonly renderPayload?: (
    payload: unknown,
    meta: {
      readonly section: 'input' | 'process' | 'output'
      readonly step?: WorkflowRunStep
    }
  ) => ReactNode
  readonly history?: readonly WorkflowRunRecord[]
  readonly onSelectHistoryRun?: (run: WorkflowRunRecord) => void
  readonly onClearHistory?: () => void
  readonly showHeader?: boolean
  readonly headerExtra?: ReactNode
  readonly labels?: Partial<WorkflowRunPanelLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowRunPanelSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export type WorkflowChecklistSlot = 'root' | 'header' | 'filters' | 'list' | 'item' | 'empty'

export interface WorkflowChecklistLabels {
  readonly region: string
  readonly title: string
  readonly filterAll: string
  readonly filterErrors: string
  readonly filterWarnings: string
  readonly errorCount: (count: number) => string
  readonly warningCount: (count: number) => string
  readonly allClearTitle: string
  readonly allClearDescription: string
  readonly noMatchingFilter: string
  readonly locateNode: string
  readonly workflowLevel: string
}

export const DEFAULT_WORKFLOW_CHECKLIST_LABELS: WorkflowChecklistLabels = {
  region: 'Workflow checklist',
  title: 'Checklist',
  filterAll: 'All',
  filterErrors: 'Errors',
  filterWarnings: 'Warnings',
  errorCount: (count) => `${count} ${count === 1 ? 'error' : 'errors'}`,
  warningCount: (count) => `${count} ${count === 1 ? 'warning' : 'warnings'}`,
  allClearTitle: 'All checks passed',
  allClearDescription: 'Graph wiring, variables, and node parameters look ready.',
  noMatchingFilter: 'No matching issues in this filter.',
  locateNode: 'Locate on canvas',
  workflowLevel: 'Workflow'
}

export interface WorkflowChecklistProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly appearance?: WorkflowPanelAppearance
  readonly issues: readonly WorkflowValidationIssue[]
  readonly onSelectIssue?: (issue: WorkflowValidationIssue) => void
  readonly filter?: 'all' | 'error' | 'warning'
  readonly defaultFilter?: 'all' | 'error' | 'warning'
  readonly onFilterChange?: (filter: 'all' | 'error' | 'warning') => void
  readonly headerExtra?: ReactNode
  readonly emptyState?: ReactNode
  readonly labels?: Partial<WorkflowChecklistLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowChecklistSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export type WorkflowEnvValueType = 'string' | 'number' | 'secret' | 'object' | 'array'

export interface WorkflowEnvVariable {
  readonly id: string
  readonly name: string
  readonly valueType: WorkflowEnvValueType
  readonly value: unknown
  readonly description?: string
}

export type WorkflowEnvPanelSlot = 'root' | 'header' | 'list' | 'item' | 'form' | 'empty'

export interface WorkflowEnvPanelLabels {
  readonly region: string
  readonly title: string
  readonly description: string
  readonly addVariable: string
  readonly editVariable: string
  readonly deleteVariable: string
  readonly copyRef: string
  readonly copied: string
  readonly revealSecret: string
  readonly hideSecret: string
  readonly fieldType: string
  readonly fieldName: string
  readonly fieldValue: string
  readonly fieldDescription: string
  readonly namePlaceholder: string
  readonly valuePlaceholder: string
  readonly descriptionPlaceholder: string
  readonly save: string
  readonly cancel: string
  readonly emptyTitle: string
  readonly emptyDescription: string
  readonly invalidName: string
  readonly duplicateName: string
  readonly invalidNumber: string
  readonly invalidJson: string
  readonly close: string
  readonly conversationRegion: string
  readonly conversationTitle: string
  readonly conversationDescription: string
  readonly emptyValue: string
}

export const DEFAULT_WORKFLOW_ENV_PANEL_LABELS: WorkflowEnvPanelLabels = {
  region: 'Environment variables',
  title: 'Environment Variables',
  description:
    'Store reusable constants and masked secrets accessible as {{env.name}} across all workflow nodes.',
  addVariable: 'Add Variable',
  editVariable: 'Edit variable',
  deleteVariable: 'Delete variable',
  copyRef: 'Copy reference',
  copied: 'Copied',
  revealSecret: 'Reveal secret',
  hideSecret: 'Hide secret',
  fieldType: 'Type',
  fieldName: 'Name',
  fieldValue: 'Value',
  fieldDescription: 'Description',
  namePlaceholder: 'e.g. api_base_url',
  valuePlaceholder: 'Enter value…',
  descriptionPlaceholder: 'Optional note about how this variable is used',
  save: 'Save',
  cancel: 'Cancel',
  emptyTitle: 'No variables defined',
  emptyDescription: 'Create a variable to reference it in prompts, headers, or conditions.',
  invalidName: 'Use letters, numbers, or underscores starting with a letter or "_".',
  duplicateName: 'A variable with this name already exists.',
  invalidNumber: 'Enter a valid finite number.',
  invalidJson: 'Enter valid JSON matching the selected type.',
  close: 'Close panel',
  conversationRegion: 'Conversation variables',
  conversationTitle: 'Conversation Variables',
  conversationDescription:
    'Persist mutable session state across turns, accessible as {{conversation.name}} in nodes.',
  emptyValue: '(empty)'
}

export interface WorkflowEnvPanelProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly appearance?: WorkflowPanelAppearance
  readonly scope?: 'env' | 'conversation'
  readonly variables?: readonly WorkflowEnvVariable[]
  readonly defaultVariables?: readonly WorkflowEnvVariable[]
  readonly onVariablesChange?: (nextVariables: readonly WorkflowEnvVariable[]) => void
  readonly allowedTypes?: readonly WorkflowEnvValueType[]
  readonly readOnly?: boolean
  readonly onClose?: () => void
  readonly headerExtra?: ReactNode
  readonly labels?: Partial<WorkflowEnvPanelLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowEnvPanelSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
