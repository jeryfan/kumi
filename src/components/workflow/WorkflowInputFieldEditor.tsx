'use client'
// Start-node typed input variable schema editor and pure schema/run-field converters for @jeryfan/kumi/workflow.
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  Braces,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  FileText,
  Files,
  Film,
  Hash,
  Headphones,
  Image as ImageIcon,
  ListFilter,
  Pencil,
  Plus,
  Trash2,
  Type,
  X
} from 'lucide-react'
import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref
} from 'react'
import {
  ModalOverlayAdapter,
  SelectAdapter,
  SliderAdapter,
  SwitchAdapter,
  TooltipAdapter,
  VISUALLY_HIDDEN_STYLE,
  type AdapterSelectOption
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx } from '../../utils/index.js'
import { WorkflowSegmentedControl } from './WorkflowNodeDrawer.js'
import type {
  WorkflowNodeOutputSchema,
  WorkflowRunInputField,
  WorkflowVariableValueType
} from './workflowTypes.js'

export type WorkflowInputFieldType =
  | 'text-input'
  | 'paragraph'
  | 'select'
  | 'number'
  | 'checkbox'
  | 'file'
  | 'file-list'
  | 'json'

export type WorkflowAllowedFileType = 'document' | 'image' | 'audio' | 'video' | 'custom'

export type WorkflowFileUploadMethod = 'local_file' | 'remote_url' | 'both'

export interface WorkflowStartInputField {
  readonly id: string
  readonly variable: string
  readonly label: string
  readonly type: WorkflowInputFieldType
  readonly required?: boolean
  readonly maxLength?: number
  readonly min?: number
  readonly max?: number
  readonly step?: number
  readonly options?: readonly string[]
  readonly defaultValue?: unknown
  readonly placeholder?: string
  readonly description?: string
  readonly allowedFileTypes?: readonly WorkflowAllowedFileType[]
  readonly customExtensions?: readonly string[]
  readonly uploadMethod?: WorkflowFileUploadMethod
  readonly maxFiles?: number
  readonly hidden?: boolean
}

export interface WorkflowSystemVariableItem {
  readonly key: string
  readonly type: WorkflowVariableValueType
  readonly description?: string
}

export type WorkflowInputFieldEditorSlot =
  | 'root'
  | 'header'
  | 'list'
  | 'row'
  | 'empty'
  | 'modal'
  | 'systemVars'

export interface WorkflowInputFieldEditorLabels {
  readonly region: string
  readonly heading: string
  readonly addField: string
  readonly editField: string
  readonly duplicateField: string
  readonly deleteField: string
  readonly moveUp: string
  readonly moveDown: string
  readonly requiredBadge: string
  readonly emptyTitle: string
  readonly emptyDescription: string
  readonly modalAddTitle: string
  readonly modalEditTitle: string
  readonly closeModal: string
  readonly fieldType: string
  readonly variableName: string
  readonly variableNamePlaceholder: string
  readonly labelName: string
  readonly labelNamePlaceholder: string
  readonly maxLength: string
  readonly placeholder: string
  readonly placeholderHint: string
  readonly defaultValue: string
  readonly defaultChecked: string
  readonly defaultJson: string
  readonly jsonValid: string
  readonly jsonInvalid: string
  readonly options: string
  readonly optionPlaceholder: string
  readonly addOption: string
  readonly removeOption: string
  readonly moveOptionUp: string
  readonly moveOptionDown: string
  readonly noneOption: string
  readonly min: string
  readonly max: string
  readonly step: string
  readonly allowedFileTypes: string
  readonly customExtensions: string
  readonly customExtensionsPlaceholder: string
  readonly uploadMethod: string
  readonly uploadLocal: string
  readonly uploadUrl: string
  readonly uploadBoth: string
  readonly maxFiles: string
  readonly required: string
  readonly hidden: string
  readonly hiddenDescription: string
  readonly hiddenBadge: string
  readonly description: string
  readonly descriptionPlaceholder: string
  readonly cancel: string
  readonly save: string
  readonly systemVariables: string
  readonly typeTextInput: string
  readonly typeParagraph: string
  readonly typeSelect: string
  readonly typeNumber: string
  readonly typeCheckbox: string
  readonly typeFile: string
  readonly typeFileList: string
  readonly typeJson: string
  readonly fileTypeDocument: string
  readonly fileTypeDocumentHint: string
  readonly fileTypeImage: string
  readonly fileTypeImageHint: string
  readonly fileTypeAudio: string
  readonly fileTypeAudioHint: string
  readonly fileTypeVideo: string
  readonly fileTypeVideoHint: string
  readonly fileTypeCustom: string
  readonly fileTypeCustomHint: string
  readonly errorInvalidVariable: string
  readonly errorDuplicateVariable: string
  readonly errorEmptyOptions: string
  readonly errorInvalidNumber: string
  readonly errorMinGreaterThanMax: string
  readonly errorInvalidMaxLength: string
  readonly errorInvalidJson: string
}

export const DEFAULT_WORKFLOW_INPUT_FIELD_EDITOR_LABELS: WorkflowInputFieldEditorLabels = {
  region: 'Start node input fields',
  heading: 'Input Fields',
  addField: 'Add Field',
  editField: 'Edit field',
  duplicateField: 'Duplicate field',
  deleteField: 'Delete field',
  moveUp: 'Move field up',
  moveDown: 'Move field down',
  requiredBadge: 'Required',
  emptyTitle: 'No input fields configured',
  emptyDescription: 'Define typed parameters that callers provide when starting this workflow.',
  modalAddTitle: 'Add Input Field',
  modalEditTitle: 'Edit Input Field',
  closeModal: 'Close dialog',
  fieldType: 'Field Type',
  variableName: 'Variable Name',
  variableNamePlaceholder: 'e.g. user_query',
  labelName: 'Display Label',
  labelNamePlaceholder: 'e.g. User Query',
  maxLength: 'Max Length',
  placeholder: 'Placeholder',
  placeholderHint: 'Optional input hint…',
  defaultValue: 'Default Value',
  defaultChecked: 'Default Checked',
  defaultJson: 'Default JSON',
  jsonValid: 'Valid JSON',
  jsonInvalid: 'Invalid JSON syntax',
  options: 'Options',
  optionPlaceholder: 'Option label',
  addOption: 'Add Option',
  removeOption: 'Remove option',
  moveOptionUp: 'Move option up',
  moveOptionDown: 'Move option down',
  noneOption: 'None',
  min: 'Min',
  max: 'Max',
  step: 'Step',
  allowedFileTypes: 'Allowed File Types',
  customExtensions: 'Custom Extensions',
  customExtensionsPlaceholder: '.pdf, .csv, .txt',
  uploadMethod: 'Upload Method',
  uploadLocal: 'Local Upload',
  uploadUrl: 'URL',
  uploadBoth: 'Both',
  maxFiles: 'Max File Count',
  required: 'Required',
  hidden: 'Hidden Field',
  hiddenDescription: 'Available in workflow variables without appearing in the run form',
  hiddenBadge: 'HIDDEN',
  description: 'Description',
  descriptionPlaceholder: 'Optional guidance shown beneath the input',
  cancel: 'Cancel',
  save: 'Save',
  systemVariables: 'System Variables',
  typeTextInput: 'Short Text',
  typeParagraph: 'Paragraph',
  typeSelect: 'Dropdown',
  typeNumber: 'Number',
  typeCheckbox: 'Checkbox',
  typeFile: 'Single File',
  typeFileList: 'File List',
  typeJson: 'JSON',
  fileTypeDocument: 'Document',
  fileTypeDocumentHint: 'TXT, MD, PDF, DOCX, XLSX, CSV, PPTX, HTML…',
  fileTypeImage: 'Image',
  fileTypeImageHint: 'JPG, JPEG, PNG, GIF, WEBP, SVG',
  fileTypeAudio: 'Audio',
  fileTypeAudioHint: 'MP3, M4A, WAV, WEBM, AMR',
  fileTypeVideo: 'Video',
  fileTypeVideoHint: 'MP4, MOV, MPEG, MPGA',
  fileTypeCustom: 'Custom',
  fileTypeCustomHint: 'Specify custom file extensions',
  errorInvalidVariable:
    'Variable name must start with a letter or "_" and use only letters, digits, or "_".',
  errorDuplicateVariable: 'An input field with this variable name already exists.',
  errorEmptyOptions: 'Add at least one non-empty option for a dropdown field.',
  errorInvalidNumber: 'Enter valid finite numbers for numeric settings.',
  errorMinGreaterThanMax: 'Minimum value cannot exceed maximum value.',
  errorInvalidMaxLength: 'Max length must be a positive integer.',
  errorInvalidJson: 'Default JSON must be valid JSON syntax.'
}

export interface WorkflowInputFieldEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange'
> {
  readonly fields?: readonly WorkflowStartInputField[]
  readonly defaultFields?: readonly WorkflowStartInputField[]
  readonly onChange?: (fields: readonly WorkflowStartInputField[]) => void
  readonly systemVariables?: readonly WorkflowSystemVariableItem[]
  readonly systemVariablesDefaultOpen?: boolean
  readonly readOnly?: boolean
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowInputFieldEditorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowInputFieldEditorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

interface DraftSelectOption {
  readonly id: string
  readonly value: string
}

interface FieldDraft {
  readonly type: WorkflowInputFieldType
  readonly variable: string
  readonly label: string
  readonly labelTouched: boolean
  readonly required: boolean
  readonly hidden: boolean
  readonly maxLengthText: string
  readonly minText: string
  readonly maxText: string
  readonly stepText: string
  readonly defaultText: string
  readonly defaultChecked: boolean
  readonly defaultSelect: string
  readonly defaultJsonText: string
  readonly placeholder: string
  readonly description: string
  readonly options: readonly DraftSelectOption[]
  readonly allowedFileTypes: readonly WorkflowAllowedFileType[]
  readonly customExtensionsText: string
  readonly uploadMethod: WorkflowFileUploadMethod
  readonly maxFiles: number
}

const VARIABLE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/
const NONE_SELECT_SENTINEL = '__kumi_none__'

const ALL_FIELD_TYPES: readonly WorkflowInputFieldType[] = [
  'text-input',
  'paragraph',
  'select',
  'number',
  'checkbox',
  'file',
  'file-list',
  'json'
]

const ALL_ALLOWED_FILE_TYPES: readonly WorkflowAllowedFileType[] = [
  'document',
  'image',
  'audio',
  'video',
  'custom'
]

export function inputFieldsToOutputSchemas(
  fields: readonly WorkflowStartInputField[],
  nodeId?: string
): readonly WorkflowNodeOutputSchema[] {
  const schemas: WorkflowNodeOutputSchema[] = []
  for (const field of fields) {
    const cleanVar = field.variable.trim()
    if (!cleanVar) continue
    schemas.push({
      name: cleanVar,
      ...(nodeId ? { key: `${nodeId}.${cleanVar}` } : {}),
      label: field.label || cleanVar,
      type: mapInputFieldTypeToVariableType(field.type),
      ...(field.description ? { description: field.description } : {})
    })
  }
  return schemas
}

export function inputFieldsToRunFields(
  fields: readonly WorkflowStartInputField[]
): readonly WorkflowRunInputField[] {
  const runFields: WorkflowRunInputField[] = []
  for (const field of fields) {
    if (field.hidden) continue
    const cleanVar = field.variable.trim()
    if (!cleanVar) continue
    const mappedType = mapInputFieldTypeToRunType(field.type)
    const selectOptions =
      field.type === 'select'
        ? (field.options ?? []).map((opt) => ({ value: opt, label: opt }))
        : undefined
    runFields.push({
      name: cleanVar,
      label: field.label || cleanVar,
      type: mappedType,
      ...(field.required !== undefined ? { required: field.required } : {}),
      ...(field.placeholder !== undefined ? { placeholder: field.placeholder } : {}),
      ...(field.description !== undefined ? { description: field.description } : {}),
      ...(field.defaultValue !== undefined ? { defaultValue: field.defaultValue } : {}),
      ...(selectOptions ? { options: selectOptions } : {}),
      ...(field.maxLength !== undefined ? { maxLength: field.maxLength } : {}),
      ...(field.min !== undefined ? { min: field.min } : {}),
      ...(field.max !== undefined ? { max: field.max } : {}),
      ...(field.step !== undefined ? { step: field.step } : {}),
      ...(field.allowedFileTypes !== undefined ? { allowedFileTypes: field.allowedFileTypes } : {}),
      ...(field.customExtensions !== undefined ? { customExtensions: field.customExtensions } : {}),
      ...(field.uploadMethod !== undefined ? { uploadMethod: field.uploadMethod } : {}),
      ...(field.maxFiles !== undefined ? { maxFiles: field.maxFiles } : {})
    })
  }
  return runFields
}

export function WorkflowInputFieldEditor({
  fields: controlledFields,
  defaultFields = [],
  onChange,
  systemVariables,
  systemVariablesDefaultOpen = false,
  readOnly = false,
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowInputFieldEditorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const idPrefix = useId()
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_INPUT_FIELD_EDITOR_LABELS, ...customLabels }),
    [customLabels]
  )

  const [uncontrolledFields, setUncontrolledFields] =
    useState<readonly WorkflowStartInputField[]>(defaultFields)
  const fields = controlledFields !== undefined ? controlledFields : uncontrolledFields
  const isLocked = readOnly || disabled

  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<FieldDraft>(() => createEmptyDraft())
  const [validationError, setValidationError] = useState<string | null>(null)
  const [sysOpen, setSysOpen] = useState(systemVariablesDefaultOpen)

  const variableInputRef = useRef<HTMLInputElement | null>(null)
  const typeCardRefs = useRef<Partial<Record<WorkflowInputFieldType, HTMLButtonElement | null>>>({})

  const commitFields = useCallback(
    (next: readonly WorkflowStartInputField[]) => {
      if (controlledFields === undefined) {
        setUncontrolledFields(next)
      }
      onChange?.(next)
    },
    [controlledFields, onChange]
  )

  const openAddModal = useCallback(() => {
    if (isLocked) return
    setEditingId(null)
    setDraft(createEmptyDraft())
    setValidationError(null)
    setModalOpen(true)
  }, [isLocked])

  const openEditModal = useCallback(
    (field: WorkflowStartInputField) => {
      if (isLocked) return
      setEditingId(field.id)
      setDraft(draftFromField(field))
      setValidationError(null)
      setModalOpen(true)
    },
    [isLocked]
  )

  const closeModal = useCallback(() => {
    setModalOpen(false)
    setEditingId(null)
    setValidationError(null)
  }, [])

  const handleMoveField = useCallback(
    (index: number, delta: -1 | 1) => {
      if (isLocked) return
      const targetIndex = index + delta
      if (targetIndex < 0 || targetIndex >= fields.length) return
      const copy = [...fields]
      const current = copy[index]
      const target = copy[targetIndex]
      if (!current || !target) return
      copy[index] = target
      copy[targetIndex] = current
      commitFields(copy)
    },
    [isLocked, fields, commitFields]
  )

  const handleDuplicateField = useCallback(
    (index: number) => {
      if (isLocked) return
      const source = fields[index]
      if (!source) return
      const existingNames = new Set(fields.map((f) => f.variable))
      let candidate = `${source.variable}_copy`
      let suffix = 2
      while (existingNames.has(candidate)) {
        candidate = `${source.variable}_copy_${suffix}`
        suffix += 1
      }
      const copy: WorkflowStartInputField = {
        ...source,
        id: createLocalId('field'),
        variable: candidate,
        label: source.label === source.variable ? candidate : `${source.label} Copy`
      }
      const next = [...fields.slice(0, index + 1), copy, ...fields.slice(index + 1)]
      commitFields(next)
    },
    [isLocked, fields, commitFields]
  )

  const handleDeleteField = useCallback(
    (id: string) => {
      if (isLocked) return
      commitFields(fields.filter((f) => f.id !== id))
    },
    [isLocked, fields, commitFields]
  )

  const handleSelectFieldType = useCallback((nextType: WorkflowInputFieldType) => {
    setDraft((prev) => ({
      ...prev,
      type: nextType,
      options:
        nextType === 'select' && prev.options.length === 0
          ? [{ id: createLocalId('opt'), value: '' }]
          : prev.options
    }))
    setValidationError(null)
  }, [])

  const handleTypeGridKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
      const isRtl = resolvedDir === 'rtl'
      let nextIdx: number | null = null
      if (event.key === 'ArrowRight') {
        nextIdx = (currentIdx + (isRtl ? -1 : 1) + ALL_FIELD_TYPES.length) % ALL_FIELD_TYPES.length
      } else if (event.key === 'ArrowLeft') {
        nextIdx = (currentIdx + (isRtl ? 1 : -1) + ALL_FIELD_TYPES.length) % ALL_FIELD_TYPES.length
      } else if (event.key === 'ArrowDown') {
        nextIdx = (currentIdx + 4) % ALL_FIELD_TYPES.length
      } else if (event.key === 'ArrowUp') {
        nextIdx = (currentIdx - 4 + ALL_FIELD_TYPES.length) % ALL_FIELD_TYPES.length
      } else if (event.key === 'Home') {
        nextIdx = 0
      } else if (event.key === 'End') {
        nextIdx = ALL_FIELD_TYPES.length - 1
      }
      if (nextIdx === null) return
      event.preventDefault()
      const nextType = ALL_FIELD_TYPES[nextIdx]
      if (!nextType) return
      handleSelectFieldType(nextType)
      typeCardRefs.current[nextType]?.focus()
    },
    [resolvedDir, handleSelectFieldType]
  )

  const jsonValidationState = useMemo<'empty' | 'valid' | 'invalid'>(() => {
    if (draft.type !== 'json') return 'empty'
    const trimmed = draft.defaultJsonText.trim()
    if (!trimmed) return 'empty'
    try {
      JSON.parse(trimmed)
      return 'valid'
    } catch {
      // Why: Live JSON validation reports syntax state inline while the user edits.
      return 'invalid'
    }
  }, [draft.type, draft.defaultJsonText])

  const selectDefaultOptions = useMemo<readonly AdapterSelectOption[]>(() => {
    const seen = new Set<string>()
    const opts: AdapterSelectOption[] = [{ value: NONE_SELECT_SENTINEL, label: labels.noneOption }]
    for (const row of draft.options) {
      const clean = row.value.trim()
      if (!clean || seen.has(clean)) continue
      seen.add(clean)
      opts.push({ value: clean, label: clean })
    }
    return opts
  }, [draft.options, labels.noneOption])

  const handleSave = useCallback(() => {
    if (isLocked) return
    const cleanVariable = draft.variable.trim()
    if (!VARIABLE_NAME_RE.test(cleanVariable)) {
      setValidationError(labels.errorInvalidVariable)
      return
    }
    const isDuplicate = fields.some((f) => f.variable === cleanVariable && f.id !== editingId)
    if (isDuplicate) {
      setValidationError(labels.errorDuplicateVariable)
      return
    }

    const cleanLabel = draft.label.trim() || cleanVariable
    const cleanDescription = draft.description.trim() || undefined
    const cleanPlaceholder = draft.placeholder.trim() || undefined

    let maxLength: number | undefined
    let min: number | undefined
    let max: number | undefined
    let step: number | undefined
    let options: readonly string[] | undefined
    let defaultValue: unknown
    let allowedFileTypes: readonly WorkflowAllowedFileType[] | undefined
    let customExtensions: readonly string[] | undefined
    let uploadMethod: WorkflowFileUploadMethod | undefined
    let maxFiles: number | undefined

    if (draft.type === 'text-input' || draft.type === 'paragraph') {
      const lenTrim = draft.maxLengthText.trim()
      if (lenTrim !== '') {
        const parsedLen = Number(lenTrim)
        if (!Number.isInteger(parsedLen) || parsedLen <= 0) {
          setValidationError(labels.errorInvalidMaxLength)
          return
        }
        maxLength = parsedLen
      }
      if (draft.defaultText !== '') {
        defaultValue = draft.defaultText
      }
    } else if (draft.type === 'select') {
      const cleanedOptions: string[] = []
      const seen = new Set<string>()
      for (const row of draft.options) {
        const val = row.value.trim()
        if (!val || seen.has(val)) continue
        seen.add(val)
        cleanedOptions.push(val)
      }
      if (cleanedOptions.length === 0) {
        setValidationError(labels.errorEmptyOptions)
        return
      }
      options = cleanedOptions
      if (draft.defaultSelect && cleanedOptions.includes(draft.defaultSelect)) {
        defaultValue = draft.defaultSelect
      }
    } else if (draft.type === 'number') {
      const parsedMin = parseOptionalFiniteNumber(draft.minText)
      const parsedMax = parseOptionalFiniteNumber(draft.maxText)
      const parsedStep = parseOptionalFiniteNumber(draft.stepText)
      const parsedDef = parseOptionalFiniteNumber(draft.defaultText)
      if (!parsedMin.ok || !parsedMax.ok || !parsedStep.ok || !parsedDef.ok) {
        setValidationError(labels.errorInvalidNumber)
        return
      }
      if (
        parsedMin.value !== undefined &&
        parsedMax.value !== undefined &&
        parsedMin.value > parsedMax.value
      ) {
        setValidationError(labels.errorMinGreaterThanMax)
        return
      }
      min = parsedMin.value
      max = parsedMax.value
      step = parsedStep.value
      defaultValue = parsedDef.value
    } else if (draft.type === 'checkbox') {
      defaultValue = draft.defaultChecked
    } else if (draft.type === 'file' || draft.type === 'file-list') {
      allowedFileTypes =
        draft.allowedFileTypes.length > 0 ? draft.allowedFileTypes : ['document', 'image']
      if (allowedFileTypes.includes('custom')) {
        const parsedExts = draft.customExtensionsText
          .split(/[,\s]+/)
          .map((item) => item.trim())
          .filter(Boolean)
          .map((item) => (item.startsWith('.') ? item : `.${item}`))
        if (parsedExts.length > 0) {
          customExtensions = parsedExts
        }
      }
      uploadMethod = draft.uploadMethod
      if (draft.type === 'file-list') {
        maxFiles = clamp(Math.round(draft.maxFiles), 1, 10)
      }
    } else if (draft.type === 'json') {
      const trimmedJson = draft.defaultJsonText.trim()
      if (trimmedJson !== '') {
        try {
          defaultValue = JSON.parse(trimmedJson)
        } catch {
          // Why: Invalid default JSON surfaces inline modal validation instead of throwing.
          setValidationError(labels.errorInvalidJson)
          return
        }
      }
    }

    const nextField: WorkflowStartInputField = {
      id: editingId ?? createLocalId('field'),
      variable: cleanVariable,
      label: cleanLabel,
      type: draft.type,
      required: draft.required,
      ...(maxLength !== undefined ? { maxLength } : {}),
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      ...(step !== undefined ? { step } : {}),
      ...(options !== undefined ? { options } : {}),
      ...(defaultValue !== undefined ? { defaultValue } : {}),
      ...(cleanPlaceholder !== undefined &&
      (draft.type === 'text-input' || draft.type === 'paragraph' || draft.type === 'number')
        ? { placeholder: cleanPlaceholder }
        : {}),
      ...(cleanDescription !== undefined ? { description: cleanDescription } : {}),
      ...(allowedFileTypes !== undefined ? { allowedFileTypes } : {}),
      ...(customExtensions !== undefined ? { customExtensions } : {}),
      ...(uploadMethod !== undefined ? { uploadMethod } : {}),
      ...(maxFiles !== undefined ? { maxFiles } : {}),
      ...(draft.hidden ? { hidden: true } : {})
    }

    if (editingId) {
      commitFields(fields.map((f) => (f.id === editingId ? nextField : f)))
    } else {
      commitFields([...fields, nextField])
    }
    closeModal()
  }, [isLocked, draft, fields, editingId, labels, commitFields, closeModal])

  const uploadMethodOptions = useMemo(
    () => [
      { value: 'local_file', label: labels.uploadLocal },
      { value: 'remote_url', label: labels.uploadUrl },
      { value: 'both', label: labels.uploadBoth }
    ],
    [labels.uploadLocal, labels.uploadUrl, labels.uploadBoth]
  )

  return (
    <div
      role="region"
      aria-label={rest['aria-label'] ?? labels.region}
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-ife', classNames?.root, className) || undefined}
    >
      <div
        data-slot="header"
        className={cx(!unstyled && 'kumi-wf-ife-header', classNames?.header) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-wf-ife-heading') || undefined}>
          <span className={cx(!unstyled && 'kumi-wf-ife-title') || undefined}>
            {labels.heading}
          </span>
          <span className={cx(!unstyled && 'kumi-wf-ife-count') || undefined}>{fields.length}</span>
        </div>
        {!isLocked ? (
          <button
            type="button"
            onClick={openAddModal}
            className={cx(!unstyled && 'kumi-wf-ife-add-btn') || undefined}
          >
            <Plus size={12.5} aria-hidden="true" />
            <span>{labels.addField}</span>
          </button>
        ) : null}
      </div>

      {fields.length === 0 ? (
        <div
          data-slot="empty"
          className={cx(!unstyled && 'kumi-wf-ife-empty', classNames?.empty) || undefined}
        >
          <span className={cx(!unstyled && 'kumi-wf-ife-empty-title') || undefined}>
            {labels.emptyTitle}
          </span>
          <span className={cx(!unstyled && 'kumi-wf-ife-empty-desc') || undefined}>
            {labels.emptyDescription}
          </span>
        </div>
      ) : (
        <div
          data-slot="list"
          className={cx(!unstyled && 'kumi-wf-ife-list', classNames?.list) || undefined}
        >
          {fields.map((field, idx) => {
            const typeLabel = getFieldTypeLabel(field.type, labels)
            const category = getFieldTypeCategory(field.type)
            const canMoveUp = idx > 0
            const canMoveDown = idx < fields.length - 1
            return (
              <div
                key={field.id}
                data-slot="row"
                data-field-type={field.type}
                data-hidden={field.hidden ? '' : undefined}
                className={cx(!unstyled && 'kumi-wf-ife-row', classNames?.row) || undefined}
              >
                <div className={cx(!unstyled && 'kumi-wf-ife-row-lead') || undefined}>
                  <span
                    className={cx(!unstyled && 'kumi-wf-ife-row-var-icon') || undefined}
                    aria-hidden="true"
                  >
                    <Braces size={12.5} />
                  </span>
                  <code className={cx(!unstyled && 'kumi-wf-ife-var-name') || undefined}>
                    {field.variable}
                  </code>
                  {field.label && field.label !== field.variable ? (
                    <>
                      <span
                        className={cx(!unstyled && 'kumi-wf-ife-var-sep') || undefined}
                        aria-hidden="true"
                      >
                        ·
                      </span>
                      <span className={cx(!unstyled && 'kumi-wf-ife-var-label') || undefined}>
                        {field.label}
                      </span>
                    </>
                  ) : null}
                  {field.hidden ? (
                    <span className={cx(!unstyled && 'kumi-wf-ife-hidden-pill') || undefined}>
                      {labels.hiddenBadge}
                    </span>
                  ) : null}
                </div>

                <div className={cx(!unstyled && 'kumi-wf-ife-row-indicators') || undefined}>
                  {field.required ? (
                    <span className={cx(!unstyled && 'kumi-wf-ife-req-tag') || undefined}>
                      {labels.requiredBadge}
                    </span>
                  ) : null}
                  <TooltipAdapter label={typeLabel} unstyled={unstyled}>
                    <span
                      data-category={category}
                      className={cx(!unstyled && 'kumi-wf-ife-row-type-icon') || undefined}
                    >
                      <span aria-hidden="true">{renderFieldTypeIcon(field.type, 13.5)}</span>
                      <span style={VISUALLY_HIDDEN_STYLE}>{typeLabel}</span>
                    </span>
                  </TooltipAdapter>
                </div>

                {!isLocked ? (
                  <div className={cx(!unstyled && 'kumi-wf-ife-row-actions') || undefined}>
                    <TooltipAdapter label={labels.moveUp} unstyled={unstyled}>
                      <button
                        type="button"
                        disabled={!canMoveUp}
                        aria-label={`${labels.moveUp}: ${field.variable}`}
                        onClick={() => handleMoveField(idx, -1)}
                        className={cx(!unstyled && 'kumi-wf-ife-action-btn') || undefined}
                      >
                        <ArrowUp size={11.5} aria-hidden="true" />
                      </button>
                    </TooltipAdapter>
                    <TooltipAdapter label={labels.moveDown} unstyled={unstyled}>
                      <button
                        type="button"
                        disabled={!canMoveDown}
                        aria-label={`${labels.moveDown}: ${field.variable}`}
                        onClick={() => handleMoveField(idx, 1)}
                        className={cx(!unstyled && 'kumi-wf-ife-action-btn') || undefined}
                      >
                        <ArrowDown size={11.5} aria-hidden="true" />
                      </button>
                    </TooltipAdapter>
                    <TooltipAdapter label={labels.editField} unstyled={unstyled}>
                      <button
                        type="button"
                        aria-label={`${labels.editField}: ${field.variable}`}
                        onClick={() => openEditModal(field)}
                        className={cx(!unstyled && 'kumi-wf-ife-action-btn') || undefined}
                      >
                        <Pencil size={11.5} aria-hidden="true" />
                      </button>
                    </TooltipAdapter>
                    <TooltipAdapter label={labels.duplicateField} unstyled={unstyled}>
                      <button
                        type="button"
                        aria-label={`${labels.duplicateField}: ${field.variable}`}
                        onClick={() => handleDuplicateField(idx)}
                        className={cx(!unstyled && 'kumi-wf-ife-action-btn') || undefined}
                      >
                        <Copy size={11.5} aria-hidden="true" />
                      </button>
                    </TooltipAdapter>
                    <TooltipAdapter label={labels.deleteField} unstyled={unstyled}>
                      <button
                        type="button"
                        data-danger=""
                        aria-label={`${labels.deleteField}: ${field.variable}`}
                        onClick={() => handleDeleteField(field.id)}
                        className={cx(!unstyled && 'kumi-wf-ife-action-btn') || undefined}
                      >
                        <Trash2 size={11.5} aria-hidden="true" />
                      </button>
                    </TooltipAdapter>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      {systemVariables && systemVariables.length > 0 ? (
        <div
          data-slot="system-vars"
          data-open={sysOpen ? '' : undefined}
          className={cx(!unstyled && 'kumi-wf-ife-sys', classNames?.systemVars) || undefined}
        >
          <button
            type="button"
            aria-expanded={sysOpen}
            onClick={() => setSysOpen((prev) => !prev)}
            className={cx(!unstyled && 'kumi-wf-ife-sys-toggle') || undefined}
          >
            {sysOpen ? (
              <ChevronDown size={12.5} aria-hidden="true" />
            ) : (
              <ChevronRight size={12.5} aria-hidden="true" />
            )}
            <span className={cx(!unstyled && 'kumi-wf-ife-sys-title') || undefined}>
              {labels.systemVariables}
            </span>
            <span className={cx(!unstyled && 'kumi-wf-ife-count') || undefined}>
              {systemVariables.length}
            </span>
          </button>

          {sysOpen ? (
            <div className={cx(!unstyled && 'kumi-wf-ife-sys-list') || undefined}>
              {systemVariables.map((item) => (
                <div
                  key={item.key}
                  className={cx(!unstyled && 'kumi-wf-ife-sys-chip') || undefined}
                >
                  <Braces
                    size={11}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-wf-ife-sys-icon') || undefined}
                  />
                  <code className={cx(!unstyled && 'kumi-wf-ife-sys-key') || undefined}>
                    {item.key}
                  </code>
                  <span className={cx(!unstyled && 'kumi-wf-ife-sys-type') || undefined}>
                    {item.type}
                  </span>
                  {item.description ? (
                    <span className={cx(!unstyled && 'kumi-wf-ife-sys-desc') || undefined}>
                      {item.description}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <ModalOverlayAdapter
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open) closeModal()
        }}
        title={editingId ? labels.modalEditTitle : labels.modalAddTitle}
        initialFocus={variableInputRef}
        unstyled={unstyled}
        popupClassName={cx(!unstyled && 'kumi-wf-ife-modal', classNames?.modal) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-wf-ife-modal-head') || undefined}>
          <span className={cx(!unstyled && 'kumi-wf-ife-modal-title') || undefined}>
            {editingId ? labels.modalEditTitle : labels.modalAddTitle}
          </span>
          <button
            type="button"
            aria-label={labels.closeModal}
            onClick={closeModal}
            className={cx(!unstyled && 'kumi-wf-drawer-icon-btn') || undefined}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        <div className={cx(!unstyled && 'kumi-wf-ife-modal-body') || undefined}>
          {/* 8-card Field Type visual grid */}
          <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
            <span
              id={`${idPrefix}-type-label`}
              className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
            >
              {labels.fieldType}
            </span>
            <div
              role="radiogroup"
              aria-labelledby={`${idPrefix}-type-label`}
              className={cx(!unstyled && 'kumi-wf-ife-type-grid') || undefined}
            >
              {ALL_FIELD_TYPES.map((fieldType, idx) => {
                const isSelected = draft.type === fieldType
                const typeLabel = getFieldTypeLabel(fieldType, labels)
                const category = getFieldTypeCategory(fieldType)
                const underlyingType = getFieldUnderlyingTypeBadge(fieldType)
                return (
                  <button
                    key={fieldType}
                    ref={(el) => {
                      typeCardRefs.current[fieldType] = el
                    }}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    aria-label={typeLabel}
                    title={`${typeLabel} (${underlyingType})`}
                    tabIndex={isSelected ? 0 : -1}
                    data-active={isSelected ? '' : undefined}
                    data-category={category}
                    onClick={() => handleSelectFieldType(fieldType)}
                    onKeyDown={(event) => handleTypeGridKeyDown(event, idx)}
                    className={cx(!unstyled && 'kumi-wf-ife-type-card') || undefined}
                  >
                    {isSelected ? (
                      <span
                        className={cx(!unstyled && 'kumi-wf-ife-type-card-check') || undefined}
                        aria-hidden="true"
                      >
                        <Check size={9} strokeWidth={3} />
                      </span>
                    ) : null}
                    <span
                      data-category={category}
                      className={cx(!unstyled && 'kumi-wf-ife-type-card-icon') || undefined}
                      aria-hidden="true"
                    >
                      {renderFieldTypeIcon(fieldType, 14.5)}
                    </span>
                    <span className={cx(!unstyled && 'kumi-wf-ife-type-card-label') || undefined}>
                      {typeLabel}
                    </span>
                    <span className={cx(!unstyled && 'kumi-wf-ife-type-card-var') || undefined}>
                      {underlyingType}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Variable Name & Display Label */}
          <div className={cx(!unstyled && 'kumi-wf-ife-form-grid-2') || undefined}>
            <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
              <label
                htmlFor={`${idPrefix}-var-name`}
                className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
              >
                {labels.variableName}
              </label>
              <input
                ref={variableInputRef}
                id={`${idPrefix}-var-name`}
                type="text"
                value={draft.variable}
                placeholder={labels.variableNamePlaceholder}
                onChange={(event) => {
                  const nextVar = event.target.value
                  setDraft((prev) => ({
                    ...prev,
                    variable: nextVar,
                    label: prev.labelTouched ? prev.label : nextVar
                  }))
                  setValidationError(null)
                }}
                className={cx(!unstyled && 'kumi-wf-input') || undefined}
              />
            </div>

            <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
              <label
                htmlFor={`${idPrefix}-label-name`}
                className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
              >
                {labels.labelName}
              </label>
              <input
                id={`${idPrefix}-label-name`}
                type="text"
                value={draft.label}
                placeholder={labels.labelNamePlaceholder}
                onChange={(event) => {
                  setDraft((prev) => ({
                    ...prev,
                    label: event.target.value,
                    labelTouched: true
                  }))
                }}
                className={cx(!unstyled && 'kumi-wf-ife-text-input') || undefined}
              />
            </div>
          </div>

          {/* Type-specific configuration */}
          {draft.type === 'text-input' || draft.type === 'paragraph' ? (
            <>
              <div className={cx(!unstyled && 'kumi-wf-ife-form-grid-2') || undefined}>
                <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                  <label
                    htmlFor={`${idPrefix}-max-len`}
                    className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
                  >
                    {labels.maxLength}
                  </label>
                  <input
                    id={`${idPrefix}-max-len`}
                    type="number"
                    min={1}
                    step={1}
                    placeholder="256"
                    value={draft.maxLengthText}
                    onChange={(event) => {
                      setDraft((prev) => ({ ...prev, maxLengthText: event.target.value }))
                      setValidationError(null)
                    }}
                    className={cx(!unstyled && 'kumi-wf-input') || undefined}
                  />
                </div>

                <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                  <label
                    htmlFor={`${idPrefix}-placeholder`}
                    className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
                  >
                    {labels.placeholder}
                  </label>
                  <input
                    id={`${idPrefix}-placeholder`}
                    type="text"
                    placeholder={labels.placeholderHint}
                    value={draft.placeholder}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, placeholder: event.target.value }))
                    }
                    className={cx(!unstyled && 'kumi-wf-ife-text-input') || undefined}
                  />
                </div>
              </div>

              <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                <label
                  htmlFor={`${idPrefix}-default-text`}
                  className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
                >
                  {labels.defaultValue}
                </label>
                {draft.type === 'paragraph' ? (
                  <textarea
                    id={`${idPrefix}-default-text`}
                    rows={3}
                    value={draft.defaultText}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, defaultText: event.target.value }))
                    }
                    className={cx(!unstyled && 'kumi-wf-ife-textarea') || undefined}
                  />
                ) : (
                  <input
                    id={`${idPrefix}-default-text`}
                    type="text"
                    value={draft.defaultText}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, defaultText: event.target.value }))
                    }
                    className={cx(!unstyled && 'kumi-wf-ife-text-input') || undefined}
                  />
                )}
              </div>
            </>
          ) : draft.type === 'select' ? (
            <>
              <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                <span className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}>
                  {labels.options}
                </span>
                <div className={cx(!unstyled && 'kumi-wf-ife-options-list') || undefined}>
                  {draft.options.map((opt, idx) => (
                    <div
                      key={opt.id}
                      className={cx(!unstyled && 'kumi-wf-ife-option-row') || undefined}
                    >
                      <input
                        type="text"
                        value={opt.value}
                        placeholder={`${labels.optionPlaceholder} ${idx + 1}`}
                        aria-label={`${labels.optionPlaceholder} ${idx + 1}`}
                        onChange={(event) => {
                          const nextValue = event.target.value
                          setDraft((prev) => ({
                            ...prev,
                            options: prev.options.map((row) =>
                              row.id === opt.id ? { ...row, value: nextValue } : row
                            )
                          }))
                          setValidationError(null)
                        }}
                        className={cx(!unstyled && 'kumi-wf-ife-text-input') || undefined}
                      />
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label={`${labels.moveOptionUp} ${idx + 1}`}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            options: reorderItems(prev.options, idx, idx - 1)
                          }))
                        }
                        className={cx(!unstyled && 'kumi-wf-ife-action-btn') || undefined}
                      >
                        <ArrowUp size={11.5} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.options.length - 1}
                        aria-label={`${labels.moveOptionDown} ${idx + 1}`}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            options: reorderItems(prev.options, idx, idx + 1)
                          }))
                        }
                        className={cx(!unstyled && 'kumi-wf-ife-action-btn') || undefined}
                      >
                        <ArrowDown size={11.5} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`${labels.removeOption} ${idx + 1}`}
                        onClick={() =>
                          setDraft((prev) => {
                            const nextOpts = prev.options.filter((row) => row.id !== opt.id)
                            const stillHasDefault = nextOpts.some(
                              (row) => row.value.trim() === prev.defaultSelect
                            )
                            return {
                              ...prev,
                              options: nextOpts,
                              defaultSelect: stillHasDefault ? prev.defaultSelect : ''
                            }
                          })
                        }
                        className={cx(!unstyled && 'kumi-wf-ife-action-btn') || undefined}
                      >
                        <Trash2 size={11.5} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        options: [...prev.options, { id: createLocalId('opt'), value: '' }]
                      }))
                    }
                    className={cx(!unstyled && 'kumi-wf-ife-inline-add') || undefined}
                  >
                    <Plus size={12} aria-hidden="true" />
                    <span>{labels.addOption}</span>
                  </button>
                </div>
              </div>

              <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                <span className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}>
                  {labels.defaultValue}
                </span>
                <SelectAdapter
                  value={
                    draft.defaultSelect &&
                    selectDefaultOptions.some((o) => o.value === draft.defaultSelect)
                      ? draft.defaultSelect
                      : NONE_SELECT_SENTINEL
                  }
                  options={selectDefaultOptions}
                  ariaLabel={labels.defaultValue}
                  size="sm"
                  unstyled={unstyled}
                  onValueChange={(nextVal) =>
                    setDraft((prev) => ({
                      ...prev,
                      defaultSelect: nextVal === NONE_SELECT_SENTINEL ? '' : nextVal
                    }))
                  }
                />
              </div>
            </>
          ) : draft.type === 'number' ? (
            <>
              <div className={cx(!unstyled && 'kumi-wf-ife-form-grid-3') || undefined}>
                <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                  <label
                    htmlFor={`${idPrefix}-num-min`}
                    className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
                  >
                    {labels.min}
                  </label>
                  <input
                    id={`${idPrefix}-num-min`}
                    type="number"
                    value={draft.minText}
                    onChange={(event) => {
                      setDraft((prev) => ({ ...prev, minText: event.target.value }))
                      setValidationError(null)
                    }}
                    className={cx(!unstyled && 'kumi-wf-input') || undefined}
                  />
                </div>
                <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                  <label
                    htmlFor={`${idPrefix}-num-max`}
                    className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
                  >
                    {labels.max}
                  </label>
                  <input
                    id={`${idPrefix}-num-max`}
                    type="number"
                    value={draft.maxText}
                    onChange={(event) => {
                      setDraft((prev) => ({ ...prev, maxText: event.target.value }))
                      setValidationError(null)
                    }}
                    className={cx(!unstyled && 'kumi-wf-input') || undefined}
                  />
                </div>
                <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                  <label
                    htmlFor={`${idPrefix}-num-step`}
                    className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
                  >
                    {labels.step}
                  </label>
                  <input
                    id={`${idPrefix}-num-step`}
                    type="number"
                    value={draft.stepText}
                    placeholder="1"
                    onChange={(event) => {
                      setDraft((prev) => ({ ...prev, stepText: event.target.value }))
                      setValidationError(null)
                    }}
                    className={cx(!unstyled && 'kumi-wf-input') || undefined}
                  />
                </div>
              </div>

              <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                <label
                  htmlFor={`${idPrefix}-num-default`}
                  className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
                >
                  {labels.defaultValue}
                </label>
                <input
                  id={`${idPrefix}-num-default`}
                  type="number"
                  value={draft.defaultText}
                  onChange={(event) => {
                    setDraft((prev) => ({ ...prev, defaultText: event.target.value }))
                    setValidationError(null)
                  }}
                  className={cx(!unstyled && 'kumi-wf-input') || undefined}
                />
              </div>
            </>
          ) : draft.type === 'checkbox' ? (
            <div className={cx(!unstyled && 'kumi-wf-ife-switch-row') || undefined}>
              <label
                htmlFor={`${idPrefix}-default-checked`}
                className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
              >
                {labels.defaultChecked}
              </label>
              <SwitchAdapter
                id={`${idPrefix}-default-checked`}
                checked={draft.defaultChecked}
                onCheckedChange={(checked) =>
                  setDraft((prev) => ({ ...prev, defaultChecked: checked }))
                }
                size="sm"
                ariaLabel={labels.defaultChecked}
                unstyled={unstyled}
              />
            </div>
          ) : draft.type === 'file' || draft.type === 'file-list' ? (
            <>
              <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                <span className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}>
                  {labels.allowedFileTypes}
                </span>
                <div className={cx(!unstyled && 'kumi-wf-ife-file-cards') || undefined}>
                  {ALL_ALLOWED_FILE_TYPES.map((fileKind) => {
                    const active = draft.allowedFileTypes.includes(fileKind)
                    const kindLabel = getFileKindLabel(fileKind, labels)
                    const kindHint = getFileKindHint(fileKind, labels)
                    const descId = `${idPrefix}-file-desc-${fileKind}`
                    return (
                      <div
                        key={fileKind}
                        data-file-kind={fileKind}
                        data-active={active ? '' : undefined}
                        className={cx(!unstyled && 'kumi-wf-ife-file-card-group') || undefined}
                      >
                        <button
                          type="button"
                          aria-pressed={active}
                          aria-label={kindLabel}
                          aria-describedby={descId}
                          data-file-kind={fileKind}
                          data-active={active ? '' : undefined}
                          onClick={() =>
                            setDraft((prev) => {
                              const exists = prev.allowedFileTypes.includes(fileKind)
                              const nextTypes = exists
                                ? prev.allowedFileTypes.filter((item) => item !== fileKind)
                                : [...prev.allowedFileTypes, fileKind]
                              return { ...prev, allowedFileTypes: nextTypes }
                            })
                          }
                          className={cx(!unstyled && 'kumi-wf-ife-file-card') || undefined}
                        >
                          <span
                            data-file-kind={fileKind}
                            className={cx(!unstyled && 'kumi-wf-ife-file-card-badge') || undefined}
                            aria-hidden="true"
                          >
                            {renderFileKindIcon(fileKind, 15.5)}
                          </span>
                          <span
                            className={cx(!unstyled && 'kumi-wf-ife-file-card-copy') || undefined}
                          >
                            <span
                              className={
                                cx(!unstyled && 'kumi-wf-ife-file-card-title') || undefined
                              }
                            >
                              {kindLabel}
                            </span>
                            <span
                              id={descId}
                              className={cx(!unstyled && 'kumi-wf-ife-file-card-ext') || undefined}
                            >
                              {kindHint}
                            </span>
                          </span>
                          <span
                            data-checked={active ? '' : undefined}
                            className={cx(!unstyled && 'kumi-wf-ife-file-card-check') || undefined}
                            aria-hidden="true"
                          >
                            {active ? <Check size={11} strokeWidth={3} /> : null}
                          </span>
                        </button>

                        {fileKind === 'custom' && active ? (
                          <div
                            className={cx(!unstyled && 'kumi-wf-ife-file-custom-dock') || undefined}
                          >
                            <label
                              htmlFor={`${idPrefix}-custom-ext`}
                              className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
                            >
                              {labels.customExtensions}
                            </label>
                            <input
                              id={`${idPrefix}-custom-ext`}
                              type="text"
                              value={draft.customExtensionsText}
                              placeholder={labels.customExtensionsPlaceholder}
                              onChange={(event) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  customExtensionsText: event.target.value
                                }))
                              }
                              className={cx(!unstyled && 'kumi-wf-input') || undefined}
                            />
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                <span className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}>
                  {labels.uploadMethod}
                </span>
                <WorkflowSegmentedControl
                  value={draft.uploadMethod}
                  options={uploadMethodOptions}
                  size="sm"
                  ariaLabel={labels.uploadMethod}
                  unstyled={unstyled}
                  onValueChange={(nextMethod) => {
                    if (
                      nextMethod === 'local_file' ||
                      nextMethod === 'remote_url' ||
                      nextMethod === 'both'
                    ) {
                      setDraft((prev) => ({ ...prev, uploadMethod: nextMethod }))
                    }
                  }}
                />
              </div>

              {draft.type === 'file-list' ? (
                <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
                  <div className={cx(!unstyled && 'kumi-wf-ife-slider-head') || undefined}>
                    <label
                      htmlFor={`${idPrefix}-max-files`}
                      className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
                    >
                      {labels.maxFiles}
                    </label>
                    <input
                      id={`${idPrefix}-max-files`}
                      type="number"
                      min={1}
                      max={10}
                      step={1}
                      value={draft.maxFiles}
                      onChange={(event) => {
                        const parsed = Number(event.target.value)
                        if (Number.isFinite(parsed)) {
                          setDraft((prev) => ({
                            ...prev,
                            maxFiles: clamp(Math.round(parsed), 1, 10)
                          }))
                        }
                      }}
                      className={cx(!unstyled && 'kumi-wf-ife-num-pill') || undefined}
                    />
                  </div>
                  <SliderAdapter
                    value={draft.maxFiles}
                    min={1}
                    max={10}
                    step={1}
                    ariaLabel={`${labels.maxFiles} slider`}
                    onValueChange={(val) =>
                      setDraft((prev) => ({ ...prev, maxFiles: clamp(Math.round(val), 1, 10) }))
                    }
                    unstyled={unstyled}
                  />
                </div>
              ) : null}
            </>
          ) : (
            <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
              <div className={cx(!unstyled && 'kumi-wf-ife-slider-head') || undefined}>
                <label
                  htmlFor={`${idPrefix}-default-json`}
                  className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
                >
                  {labels.defaultJson}
                </label>
                {jsonValidationState !== 'empty' ? (
                  <span
                    data-status={jsonValidationState}
                    className={cx(!unstyled && 'kumi-wf-ife-json-status') || undefined}
                  >
                    {jsonValidationState === 'valid' ? labels.jsonValid : labels.jsonInvalid}
                  </span>
                ) : null}
              </div>
              <textarea
                id={`${idPrefix}-default-json`}
                rows={4}
                spellCheck={false}
                placeholder='{"key": "value"}'
                value={draft.defaultJsonText}
                aria-invalid={jsonValidationState === 'invalid' ? true : undefined}
                onChange={(event) => {
                  setDraft((prev) => ({ ...prev, defaultJsonText: event.target.value }))
                  setValidationError(null)
                }}
                className={cx(!unstyled && 'kumi-wf-textarea') || undefined}
              />
            </div>
          )}

          {/* Required & Hidden switches + Description */}
          <div className={cx(!unstyled && 'kumi-wf-ife-switches-card') || undefined}>
            <div className={cx(!unstyled && 'kumi-wf-ife-switch-row') || undefined}>
              <label
                htmlFor={`${idPrefix}-required`}
                className={cx(!unstyled && 'kumi-wf-ife-switch-label') || undefined}
              >
                {labels.required}
              </label>
              <SwitchAdapter
                id={`${idPrefix}-required`}
                checked={draft.required}
                onCheckedChange={(checked) => setDraft((prev) => ({ ...prev, required: checked }))}
                size="sm"
                ariaLabel={labels.required}
                unstyled={unstyled}
              />
            </div>

            <div className={cx(!unstyled && 'kumi-wf-ife-switch-row') || undefined}>
              <div className={cx(!unstyled && 'kumi-wf-ife-switch-copy') || undefined}>
                <label
                  htmlFor={`${idPrefix}-hidden`}
                  className={cx(!unstyled && 'kumi-wf-ife-switch-label') || undefined}
                >
                  {labels.hidden}
                </label>
                <span className={cx(!unstyled && 'kumi-wf-ife-switch-desc') || undefined}>
                  {labels.hiddenDescription}
                </span>
              </div>
              <SwitchAdapter
                id={`${idPrefix}-hidden`}
                checked={draft.hidden}
                onCheckedChange={(checked) => setDraft((prev) => ({ ...prev, hidden: checked }))}
                size="sm"
                ariaLabel={labels.hidden}
                unstyled={unstyled}
              />
            </div>
          </div>

          <div className={cx(!unstyled && 'kumi-wf-ife-form-group') || undefined}>
            <label
              htmlFor={`${idPrefix}-description`}
              className={cx(!unstyled && 'kumi-wf-ife-form-label') || undefined}
            >
              {labels.description}
            </label>
            <input
              id={`${idPrefix}-description`}
              type="text"
              value={draft.description}
              placeholder={labels.descriptionPlaceholder}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, description: event.target.value }))
              }
              className={cx(!unstyled && 'kumi-wf-ife-text-input') || undefined}
            />
          </div>

          {validationError ? (
            <div role="alert" className={cx(!unstyled && 'kumi-wf-ife-error-banner') || undefined}>
              {validationError}
            </div>
          ) : null}
        </div>

        <div className={cx(!unstyled && 'kumi-wf-ife-modal-footer') || undefined}>
          <button
            type="button"
            onClick={closeModal}
            className={cx(!unstyled && 'kumi-wf-btn') || undefined}
          >
            {labels.cancel}
          </button>
          <button
            type="button"
            data-primary=""
            onClick={handleSave}
            className={cx(!unstyled && 'kumi-wf-btn') || undefined}
          >
            {labels.save}
          </button>
        </div>
      </ModalOverlayAdapter>
    </div>
  )
}

function createLocalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function createEmptyDraft(): FieldDraft {
  return {
    type: 'text-input',
    variable: '',
    label: '',
    labelTouched: false,
    required: true,
    hidden: false,
    maxLengthText: '',
    minText: '',
    maxText: '',
    stepText: '',
    defaultText: '',
    defaultChecked: false,
    defaultSelect: '',
    defaultJsonText: '',
    placeholder: '',
    description: '',
    options: [{ id: createLocalId('opt'), value: '' }],
    allowedFileTypes: ['document', 'image'],
    customExtensionsText: '',
    uploadMethod: 'both',
    maxFiles: 5
  }
}

function draftFromField(field: WorkflowStartInputField): FieldDraft {
  let defaultJsonText = ''
  if (field.type === 'json' && field.defaultValue !== undefined) {
    if (typeof field.defaultValue === 'string') {
      defaultJsonText = field.defaultValue
    } else {
      try {
        defaultJsonText = JSON.stringify(field.defaultValue, null, 2)
      } catch {
        // Why: Non-serializable default values degrade cleanly to an empty editor draft.
        defaultJsonText = ''
      }
    }
  }

  return {
    type: field.type,
    variable: field.variable,
    label: field.label,
    labelTouched: field.label !== field.variable,
    required: Boolean(field.required),
    hidden: Boolean(field.hidden),
    maxLengthText: field.maxLength !== undefined ? String(field.maxLength) : '',
    minText: field.min !== undefined ? String(field.min) : '',
    maxText: field.max !== undefined ? String(field.max) : '',
    stepText: field.step !== undefined ? String(field.step) : '',
    defaultText:
      (field.type === 'text-input' || field.type === 'paragraph' || field.type === 'number') &&
      field.defaultValue !== undefined
        ? String(field.defaultValue)
        : '',
    defaultChecked: field.type === 'checkbox' ? Boolean(field.defaultValue) : false,
    defaultSelect:
      field.type === 'select' && typeof field.defaultValue === 'string' ? field.defaultValue : '',
    defaultJsonText,
    placeholder: field.placeholder ?? '',
    description: field.description ?? '',
    options:
      field.options && field.options.length > 0
        ? field.options.map((value) => ({ id: createLocalId('opt'), value }))
        : [{ id: createLocalId('opt'), value: '' }],
    allowedFileTypes:
      field.allowedFileTypes && field.allowedFileTypes.length > 0
        ? [...field.allowedFileTypes]
        : ['document', 'image'],
    customExtensionsText: field.customExtensions ? field.customExtensions.join(', ') : '',
    uploadMethod: field.uploadMethod ?? 'both',
    maxFiles: clamp(field.maxFiles ?? 5, 1, 10)
  }
}

function mapInputFieldTypeToVariableType(type: WorkflowInputFieldType): WorkflowVariableValueType {
  switch (type) {
    case 'number':
      return 'number'
    case 'checkbox':
      return 'boolean'
    case 'file':
      return 'file'
    case 'file-list':
      return 'array'
    case 'json':
      return 'object'
    default:
      return 'string'
  }
}

function mapInputFieldTypeToRunType(
  type: WorkflowInputFieldType
): NonNullable<WorkflowRunInputField['type']> {
  switch (type) {
    case 'paragraph':
      return 'textarea'
    case 'select':
      return 'select'
    case 'number':
      return 'number'
    case 'checkbox':
      return 'boolean'
    case 'file':
      return 'file'
    case 'file-list':
      return 'file-list'
    case 'json':
      return 'json'
    default:
      return 'text'
  }
}

function getFieldTypeLabel(
  type: WorkflowInputFieldType,
  labels: WorkflowInputFieldEditorLabels
): string {
  switch (type) {
    case 'text-input':
      return labels.typeTextInput
    case 'paragraph':
      return labels.typeParagraph
    case 'select':
      return labels.typeSelect
    case 'number':
      return labels.typeNumber
    case 'checkbox':
      return labels.typeCheckbox
    case 'file':
      return labels.typeFile
    case 'file-list':
      return labels.typeFileList
    case 'json':
      return labels.typeJson
  }
}

function getFieldTypeCategory(
  type: WorkflowInputFieldType
): 'text' | 'select' | 'number' | 'checkbox' | 'file' | 'json' {
  switch (type) {
    case 'text-input':
    case 'paragraph':
      return 'text'
    case 'select':
      return 'select'
    case 'number':
      return 'number'
    case 'checkbox':
      return 'checkbox'
    case 'file':
    case 'file-list':
      return 'file'
    case 'json':
      return 'json'
  }
}

function getFieldUnderlyingTypeBadge(type: WorkflowInputFieldType): string {
  switch (type) {
    case 'number':
      return 'number'
    case 'checkbox':
      return 'boolean'
    case 'file':
      return 'file'
    case 'file-list':
      return 'array[file]'
    case 'json':
      return 'object'
    default:
      return 'string'
  }
}

function getFileKindLabel(
  kind: WorkflowAllowedFileType,
  labels: WorkflowInputFieldEditorLabels
): string {
  switch (kind) {
    case 'document':
      return labels.fileTypeDocument
    case 'image':
      return labels.fileTypeImage
    case 'audio':
      return labels.fileTypeAudio
    case 'video':
      return labels.fileTypeVideo
    case 'custom':
      return labels.fileTypeCustom
  }
}

function getFileKindHint(
  kind: WorkflowAllowedFileType,
  labels: WorkflowInputFieldEditorLabels
): string {
  switch (kind) {
    case 'document':
      return labels.fileTypeDocumentHint
    case 'image':
      return labels.fileTypeImageHint
    case 'audio':
      return labels.fileTypeAudioHint
    case 'video':
      return labels.fileTypeVideoHint
    case 'custom':
      return labels.fileTypeCustomHint
  }
}

function renderFileKindIcon(kind: WorkflowAllowedFileType, size: number): ReactNode {
  switch (kind) {
    case 'document':
      return <FileText size={size} />
    case 'image':
      return <ImageIcon size={size} />
    case 'audio':
      return <Headphones size={size} />
    case 'video':
      return <Film size={size} />
    case 'custom':
      return <FileCode2 size={size} />
  }
}

function renderFieldTypeIcon(type: WorkflowInputFieldType, size: number): ReactNode {
  switch (type) {
    case 'text-input':
      return <Type size={size} />
    case 'paragraph':
      return <AlignLeft size={size} />
    case 'select':
      return <ListFilter size={size} />
    case 'number':
      return <Hash size={size} />
    case 'checkbox':
      return <CheckSquare size={size} />
    case 'file':
      return <FileText size={size} />
    case 'file-list':
      return <Files size={size} />
    case 'json':
      return <Braces size={size} />
  }
}

function parseOptionalFiniteNumber(
  raw: string
): { readonly ok: true; readonly value: number | undefined } | { readonly ok: false } {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: true, value: undefined }
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return { ok: false }
  return { ok: true, value: parsed }
}

function reorderItems<T>(items: readonly T[], fromIdx: number, toIdx: number): readonly T[] {
  if (fromIdx < 0 || toIdx < 0 || fromIdx >= items.length || toIdx >= items.length) return items
  const copy = [...items]
  const source = copy[fromIdx]
  const target = copy[toIdx]
  if (source === undefined || target === undefined) return items
  copy[fromIdx] = target
  copy[toIdx] = source
  return copy
}
