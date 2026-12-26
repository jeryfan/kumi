'use client'
// High-order type-aware IF/ELIF/ELSE Condition Builder (with Constant-vs-Variable RHS toggle & ELIF reorder) and Workflow Key-Value / Template Mapping Editor for @jeryfan/kumi/workflow.
import { ArrowDown, ArrowUp, Braces, Plus, Trash2, Type } from 'lucide-react'
import { useMemo, type HTMLAttributes, type ReactNode, type Ref } from 'react'
import { SelectAdapter } from '../../adapters/Select.js'
import { TooltipAdapter } from '../../adapters/Tooltip.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { WorkflowVariableSelect, type WorkflowOptionItem } from './WorkflowNodeDrawer.js'
import { WorkflowTemplateEditor } from './WorkflowTemplateEditor.js'
import type {
  WorkflowVariableDefinition,
  WorkflowVariableGroup,
  WorkflowVariableValueType
} from './workflowTypes.js'

export interface WorkflowConditionItem {
  readonly id: string
  readonly variable: string
  readonly operator: string
  readonly value: string
  readonly valueMode?: 'constant' | 'variable'
}

export interface WorkflowConditionBranch {
  readonly id: string
  readonly logicalOperator: 'and' | 'or'
  readonly conditions: readonly WorkflowConditionItem[]
}

export interface WorkflowConditionOperatorOption {
  readonly value: string
  readonly label: string
  readonly unary?: boolean
  readonly types?: readonly WorkflowVariableValueType[]
  readonly aliases?: readonly string[]
}

export type WorkflowConditionBuilderSlot =
  | 'root'
  | 'branch'
  | 'conditionCard'
  | 'addElifButton'
  | 'elseCard'

export interface WorkflowConditionBuilderLabels {
  readonly branchIf: string
  readonly branchElif: (index: number) => string
  readonly branchElse: string
  readonly branchElseDescription: string
  readonly toggleLogic: string
  readonly selectVariable: string
  readonly comparisonOperator: string
  readonly conditionValue: string
  readonly valuePlaceholder: string
  readonly selectRhsVariable: string
  readonly switchToVariable: string
  readonly switchToConstant: string
  readonly addCondition: string
  readonly removeCondition: string
  readonly addElifBranch: string
  readonly removeBranch: (branchLabel: string) => string
  readonly moveBranchUp: (branchLabel: string) => string
  readonly moveBranchDown: (branchLabel: string) => string
}

export const DEFAULT_WORKFLOW_CONDITION_BUILDER_LABELS: WorkflowConditionBuilderLabels = {
  branchIf: 'IF',
  branchElif: (index) => `ELIF ${index}`,
  branchElse: 'ELSE',
  branchElseDescription: 'Fallback branch when no condition matches',
  toggleLogic: 'Toggle logical operator',
  selectVariable: 'Select variable…',
  comparisonOperator: 'Comparison operator',
  conditionValue: 'Condition value',
  valuePlaceholder: 'Enter value…',
  selectRhsVariable: 'Select compare variable…',
  switchToVariable: 'Compare against variable',
  switchToConstant: 'Compare against constant',
  addCondition: 'Add Condition',
  removeCondition: 'Remove condition',
  addElifBranch: 'Add ELIF Branch',
  removeBranch: (branchLabel) => `Remove ${branchLabel} branch`,
  moveBranchUp: (branchLabel) => `Move ${branchLabel} branch up`,
  moveBranchDown: (branchLabel) => `Move ${branchLabel} branch down`
}

export interface WorkflowConditionBuilderProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange'
> {
  readonly branches: readonly WorkflowConditionBranch[]
  readonly onChange: (branches: readonly WorkflowConditionBranch[]) => void
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly operators?: readonly WorkflowConditionOperatorOption[]
  readonly allowMultipleBranches?: boolean
  readonly showElse?: boolean
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowConditionBuilderLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowConditionBuilderSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export interface WorkflowKeyValueEntry {
  readonly id: string
  readonly key: string
  readonly value: string
  readonly type?: string
}

export type WorkflowKeyValueEditorSlot = 'root' | 'row' | 'empty' | 'addButton'

export interface WorkflowKeyValueEditorLabels {
  readonly keyPlaceholder: string
  readonly valuePlaceholder: string
  readonly fieldType: string
  readonly removeRow: string
  readonly addRow: string
}

export const DEFAULT_WORKFLOW_KEY_VALUE_EDITOR_LABELS: WorkflowKeyValueEditorLabels = {
  keyPlaceholder: 'Key',
  valuePlaceholder: 'Value',
  fieldType: 'Field type',
  removeRow: 'Remove row',
  addRow: 'Add row'
}

export interface WorkflowKeyValueEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange'
> {
  readonly entries: readonly WorkflowKeyValueEntry[]
  readonly onChange: (entries: readonly WorkflowKeyValueEntry[]) => void
  readonly valueMode?: 'text' | 'variable' | 'template'
  readonly variableGroups?: readonly WorkflowVariableGroup[]
  readonly typeOptions?: readonly WorkflowOptionItem[]
  readonly keyPlaceholder?: string
  readonly valuePlaceholder?: string
  readonly addLabel?: string
  readonly emptyMessage?: string
  readonly disabled?: boolean
  readonly labels?: Partial<WorkflowKeyValueEditorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowKeyValueEditorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export const DEFAULT_CONDITION_OPERATORS: readonly WorkflowConditionOperatorOption[] = [
  {
    value: 'is',
    label: 'is',
    aliases: ['equals'],
    types: ['string', 'number', 'boolean', 'array', 'object', 'file', 'any']
  },
  {
    value: 'is-not',
    label: 'is not',
    aliases: ['not_equals'],
    types: ['string', 'number', 'boolean', 'array', 'object', 'file', 'any']
  },
  {
    value: 'contains',
    label: 'contains',
    types: ['string', 'array', 'any']
  },
  {
    value: 'not-contains',
    label: 'not contains',
    aliases: ['not_contains'],
    types: ['string', 'array', 'any']
  },
  {
    value: 'starts-with',
    label: 'starts with',
    aliases: ['starts_with'],
    types: ['string', 'any']
  },
  {
    value: 'ends-with',
    label: 'ends with',
    aliases: ['ends_with'],
    types: ['string', 'any']
  },
  {
    value: 'gt',
    label: '>',
    aliases: ['>'],
    types: ['number', 'any']
  },
  {
    value: 'gte',
    label: '>=',
    aliases: ['>='],
    types: ['number', 'any']
  },
  {
    value: 'lt',
    label: '<',
    aliases: ['<'],
    types: ['number', 'any']
  },
  {
    value: 'lte',
    label: '<=',
    aliases: ['<='],
    types: ['number', 'any']
  },
  {
    value: 'empty',
    label: 'is empty',
    aliases: ['is_empty'],
    unary: true,
    types: ['string', 'number', 'boolean', 'array', 'object', 'file', 'any']
  },
  {
    value: 'not-empty',
    label: 'is not empty',
    aliases: ['is_not_empty'],
    unary: true,
    types: ['string', 'number', 'boolean', 'array', 'object', 'file', 'any']
  }
]

const CANONICAL_OPERATOR_ALIASES: Readonly<Record<string, string>> = {
  equals: 'is',
  not_equals: 'is-not',
  is_empty: 'empty',
  is_not_empty: 'not-empty',
  not_contains: 'not-contains',
  starts_with: 'starts-with',
  ends_with: 'ends-with',
  '>': 'gt',
  '>=': 'gte',
  '<': 'lt',
  '<=': 'lte'
}

export function normalizeConditionOperator(operator: string): string {
  return CANONICAL_OPERATOR_ALIASES[operator] ?? operator
}

export function getOperatorsForVariableType(
  variableType?: WorkflowVariableValueType,
  operators: readonly WorkflowConditionOperatorOption[] = DEFAULT_CONDITION_OPERATORS
): readonly WorkflowConditionOperatorOption[] {
  if (!variableType || variableType === 'any') return operators
  const filtered = operators.filter((op) => !op.types || op.types.includes(variableType))
  return filtered.length > 0 ? filtered : operators
}

export function WorkflowConditionBuilder({
  branches,
  onChange,
  variableGroups,
  operators = DEFAULT_CONDITION_OPERATORS,
  allowMultipleBranches = true,
  showElse,
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowConditionBuilderProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_CONDITION_BUILDER_LABELS, ...customLabels }),
    [customLabels]
  )
  const effectiveShowElse = showElse ?? allowMultipleBranches
  const visibleBranches = allowMultipleBranches ? branches : branches.slice(0, 1)

  const variableByKey = useMemo(() => {
    const map = new Map<string, WorkflowVariableDefinition>()
    for (const group of variableGroups) {
      for (const variable of group.variables) {
        map.set(variable.key, variable)
      }
    }
    return map
  }, [variableGroups])

  const unarySet = useMemo(() => {
    const set = new Set<string>()
    for (const op of operators) {
      if (op.unary) {
        set.add(op.value)
        for (const alias of op.aliases ?? []) set.add(alias)
      }
    }
    set.add('empty')
    set.add('is_empty')
    set.add('not-empty')
    set.add('is_not_empty')
    return set
  }, [operators])

  const updateBranch = (
    branchId: string,
    updater: (b: WorkflowConditionBranch) => WorkflowConditionBranch
  ) => {
    onChange(branches.map((b) => (b.id === branchId ? updater(b) : b)))
  }

  const moveElifBranch = (index: number, delta: -1 | 1) => {
    // Keep primary IF at index 0; only reorder ELIF branches among indices >= 1.
    const nextIdx = index + delta
    if (index < 1 || nextIdx < 1 || nextIdx >= branches.length) return
    const copy = [...branches]
    const curr = copy[index]
    const target = copy[nextIdx]
    if (!curr || !target) return
    copy[index] = target
    copy[nextIdx] = curr
    onChange(copy)
  }

  const addElifBranch = () => {
    if (!allowMultipleBranches) return
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
    onChange([
      ...branches,
      {
        id: `case-elif-${suffix}`,
        logicalOperator: 'and',
        conditions: [
          {
            id: `cond-${suffix}`,
            variable: '',
            operator: operators[0]?.value ?? 'is',
            value: '',
            valueMode: 'constant'
          }
        ]
      }
    ])
  }

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-cond-builder', classNames?.root, className) || undefined}
    >
      {visibleBranches.map((branch, branchIdx) => {
        const isPrimary = branchIdx === 0
        const branchLabel = isPrimary ? labels.branchIf : labels.branchElif(branchIdx)
        const hasMultiple = branch.conditions.length > 1
        const canMoveUp = !isPrimary && branchIdx > 1 && !disabled
        const canMoveDown = !isPrimary && branchIdx < visibleBranches.length - 1 && !disabled

        return (
          <div
            key={branch.id}
            data-slot="branch"
            className={cx(!unstyled && 'kumi-wf-cond-branch', classNames?.branch) || undefined}
          >
            <div className={cx(!unstyled && 'kumi-wf-cond-branch-head') || undefined}>
              <span
                data-primary={isPrimary ? '' : undefined}
                className={cx(!unstyled && 'kumi-wf-cond-branch-badge') || undefined}
              >
                {branchLabel}
              </span>
              {!isPrimary && !disabled ? (
                <div className={cx(!unstyled && 'kumi-wf-cond-branch-actions') || undefined}>
                  <TooltipAdapter label={labels.moveBranchUp(branchLabel)} unstyled={unstyled}>
                    <button
                      type="button"
                      disabled={!canMoveUp}
                      aria-label={labels.moveBranchUp(branchLabel)}
                      onClick={() => moveElifBranch(branchIdx, -1)}
                      className={cx(!unstyled && 'kumi-wf-cond-move-btn') || undefined}
                    >
                      <ArrowUp size={11.5} aria-hidden="true" />
                    </button>
                  </TooltipAdapter>
                  <TooltipAdapter label={labels.moveBranchDown(branchLabel)} unstyled={unstyled}>
                    <button
                      type="button"
                      disabled={!canMoveDown}
                      aria-label={labels.moveBranchDown(branchLabel)}
                      onClick={() => moveElifBranch(branchIdx, 1)}
                      className={cx(!unstyled && 'kumi-wf-cond-move-btn') || undefined}
                    >
                      <ArrowDown size={11.5} aria-hidden="true" />
                    </button>
                  </TooltipAdapter>
                  <button
                    type="button"
                    aria-label={labels.removeBranch(branchLabel)}
                    onClick={() => onChange(branches.filter((b) => b.id !== branch.id))}
                    className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </div>

            <div
              data-multi={hasMultiple ? '' : undefined}
              className={cx(!unstyled && 'kumi-wf-cond-body') || undefined}
            >
              {hasMultiple ? (
                <div className={cx(!unstyled && 'kumi-wf-cond-rail') || undefined}>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={labels.toggleLogic}
                    onClick={() =>
                      updateBranch(branch.id, (b) => ({
                        ...b,
                        logicalOperator: b.logicalOperator === 'and' ? 'or' : 'and'
                      }))
                    }
                    className={cx(!unstyled && 'kumi-wf-cond-logic-pill') || undefined}
                  >
                    {branch.logicalOperator.toUpperCase()}
                  </button>
                </div>
              ) : null}

              <div className={cx(!unstyled && 'kumi-wf-cond-list') || undefined}>
                {branch.conditions.map((cond) => {
                  const selectedVar = cond.variable ? variableByKey.get(cond.variable) : undefined
                  const allowedOps = getOperatorsForVariableType(selectedVar?.type, operators)
                  const normalizedCurrentOp = normalizeConditionOperator(cond.operator)
                  const isUnary = unarySet.has(cond.operator) || unarySet.has(normalizedCurrentOp)
                  const valueMode = cond.valueMode ?? 'constant'

                  // Preserve backwards-compatible legacy operator aliases cleanly in SelectAdapter options.
                  const operatorSelectOptions = buildConditionOperatorSelectOptions(
                    allowedOps,
                    cond.operator
                  )

                  return (
                    <div
                      key={cond.id}
                      data-slot="condition-card"
                      className={
                        cx(!unstyled && 'kumi-wf-cond-card', classNames?.conditionCard) || undefined
                      }
                    >
                      <div className={cx(!unstyled && 'kumi-wf-cond-row-top') || undefined}>
                        <WorkflowVariableSelect
                          value={cond.variable}
                          groups={variableGroups}
                          disabled={disabled}
                          invalid={!cond.variable.trim()}
                          placeholder={labels.selectVariable}
                          unstyled={unstyled}
                          onChange={(variable) => {
                            const nextVar = variableByKey.get(variable)
                            const nextAllowed = getOperatorsForVariableType(
                              nextVar?.type,
                              operators
                            )
                            const currentStillValid = nextAllowed.some(
                              (op) =>
                                op.value === cond.operator ||
                                op.value === normalizedCurrentOp ||
                                op.aliases?.includes(cond.operator)
                            )
                            const nextOperator = currentStillValid
                              ? cond.operator
                              : (nextAllowed[0]?.value ?? 'is')
                            updateBranch(branch.id, (b) => ({
                              ...b,
                              conditions: b.conditions.map((c) =>
                                c.id === cond.id ? { ...c, variable, operator: nextOperator } : c
                              )
                            }))
                          }}
                        />
                        {branch.conditions.length > 1 && !disabled ? (
                          <button
                            type="button"
                            aria-label={labels.removeCondition}
                            onClick={() =>
                              updateBranch(branch.id, (b) => ({
                                ...b,
                                conditions: b.conditions.filter((c) => c.id !== cond.id)
                              }))
                            }
                            className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>

                      <div
                        data-value-mode={isUnary ? undefined : valueMode}
                        className={cx(!unstyled && 'kumi-wf-cond-row-bottom') || undefined}
                      >
                        <div className={cx(!unstyled && 'kumi-wf-cond-op-wrap') || undefined}>
                          <SelectAdapter
                            value={cond.operator}
                            options={operatorSelectOptions}
                            size="sm"
                            disabled={disabled}
                            ariaLabel={labels.comparisonOperator}
                            unstyled={unstyled}
                            onValueChange={(operator) =>
                              updateBranch(branch.id, (b) => ({
                                ...b,
                                conditions: b.conditions.map((c) =>
                                  c.id === cond.id ? { ...c, operator } : c
                                )
                              }))
                            }
                          />
                        </div>
                        {!isUnary ? (
                          <>
                            <TooltipAdapter
                              label={
                                valueMode === 'variable'
                                  ? labels.switchToConstant
                                  : labels.switchToVariable
                              }
                              unstyled={unstyled}
                            >
                              <button
                                type="button"
                                disabled={disabled}
                                data-mode={valueMode}
                                aria-pressed={valueMode === 'variable'}
                                aria-label={
                                  valueMode === 'variable'
                                    ? labels.switchToConstant
                                    : labels.switchToVariable
                                }
                                onClick={() =>
                                  updateBranch(branch.id, (b) => ({
                                    ...b,
                                    conditions: b.conditions.map((c) =>
                                      c.id === cond.id
                                        ? {
                                            ...c,
                                            valueMode:
                                              valueMode === 'variable' ? 'constant' : 'variable',
                                            value: ''
                                          }
                                        : c
                                    )
                                  }))
                                }
                                className={cx(!unstyled && 'kumi-wf-cond-mode-btn') || undefined}
                              >
                                {valueMode === 'variable' ? (
                                  <Braces size={11.5} aria-hidden="true" />
                                ) : (
                                  <Type size={11.5} aria-hidden="true" />
                                )}
                              </button>
                            </TooltipAdapter>

                            {valueMode !== 'variable' ? (
                              <input
                                type="text"
                                value={cond.value}
                                disabled={disabled}
                                placeholder={labels.valuePlaceholder}
                                aria-label={labels.conditionValue}
                                onChange={(event) =>
                                  updateBranch(branch.id, (b) => ({
                                    ...b,
                                    conditions: b.conditions.map((c) =>
                                      c.id === cond.id ? { ...c, value: event.target.value } : c
                                    )
                                  }))
                                }
                                className={cx(!unstyled && 'kumi-wf-cond-val-input') || undefined}
                              />
                            ) : null}
                          </>
                        ) : null}
                      </div>

                      {!isUnary && valueMode === 'variable' ? (
                        <div
                          data-slot="condition-rhs-row"
                          className={cx(!unstyled && 'kumi-wf-cond-row-rhs') || undefined}
                        >
                          <WorkflowVariableSelect
                            value={cond.value}
                            groups={variableGroups}
                            disabled={disabled}
                            placeholder={labels.selectRhsVariable}
                            ariaLabel={labels.conditionValue}
                            unstyled={unstyled}
                            onChange={(val) =>
                              updateBranch(branch.id, (b) => ({
                                ...b,
                                conditions: b.conditions.map((c) =>
                                  c.id === cond.id ? { ...c, value: val } : c
                                )
                              }))
                            }
                          />
                        </div>
                      ) : null}
                    </div>
                  )
                })}

                {!disabled ? (
                  <button
                    type="button"
                    onClick={() =>
                      updateBranch(branch.id, (b) => ({
                        ...b,
                        conditions: [
                          ...b.conditions,
                          {
                            id: `cond-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
                            variable: '',
                            operator: operators[0]?.value ?? 'is',
                            value: '',
                            valueMode: 'constant'
                          }
                        ]
                      }))
                    }
                    className={cx(!unstyled && 'kumi-wf-cond-add-cond') || undefined}
                  >
                    <Plus size={11.5} aria-hidden="true" />
                    <span>{labels.addCondition}</span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        )
      })}

      {!disabled && allowMultipleBranches ? (
        <button
          type="button"
          data-slot="add-elif"
          onClick={addElifBranch}
          className={
            cx(!unstyled && 'kumi-wf-cond-add-elif', classNames?.addElifButton) || undefined
          }
        >
          <Plus size={12.5} aria-hidden="true" />
          <span>{labels.addElifBranch}</span>
        </button>
      ) : null}

      {effectiveShowElse ? (
        <div
          data-slot="else-card"
          className={cx(!unstyled && 'kumi-wf-cond-else-card', classNames?.elseCard) || undefined}
        >
          <span className={cx(!unstyled && 'kumi-wf-cond-else-badge') || undefined}>
            {labels.branchElse}
          </span>
          <span className={cx(!unstyled && 'kumi-wf-cond-else-desc') || undefined}>
            {labels.branchElseDescription}
          </span>
        </div>
      ) : null}
    </div>
  )
}

export function WorkflowKeyValueEditor({
  entries,
  onChange,
  valueMode = 'text',
  variableGroups = [],
  typeOptions,
  keyPlaceholder,
  valuePlaceholder,
  addLabel,
  emptyMessage,
  disabled = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowKeyValueEditorProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_KEY_VALUE_EDITOR_LABELS, ...customLabels }),
    [customLabels]
  )

  const resolvedKeyPlaceholder = keyPlaceholder ?? labels.keyPlaceholder
  const resolvedValuePlaceholder = valuePlaceholder ?? labels.valuePlaceholder
  const resolvedAddLabel = addLabel ?? labels.addRow

  const updateRow = (id: string, patch: Partial<WorkflowKeyValueEntry>) => {
    onChange(entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)))
  }

  const removeRow = (id: string) => {
    onChange(entries.filter((entry) => entry.id !== id))
  }

  const addRow = () => {
    onChange([
      ...entries,
      {
        id: `kv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        key: '',
        value: '',
        type: typeOptions?.[0]?.value
      }
    ])
  }

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-kv-editor', classNames?.root, className) || undefined}
    >
      {entries.length === 0 && emptyMessage ? (
        <div
          data-slot="empty"
          className={cx(!unstyled && 'kumi-wf-kv-empty', classNames?.empty) || undefined}
        >
          {emptyMessage}
        </div>
      ) : null}

      {entries.map((entry) => (
        <div
          key={entry.id}
          data-slot="row"
          className={cx(!unstyled && 'kumi-wf-kv-row', classNames?.row) || undefined}
        >
          <input
            type="text"
            value={entry.key}
            disabled={disabled}
            placeholder={resolvedKeyPlaceholder}
            aria-label={resolvedKeyPlaceholder}
            onChange={(event) => updateRow(entry.id, { key: event.target.value })}
            className={cx(!unstyled && 'kumi-wf-kv-key-input') || undefined}
          />

          {typeOptions && typeOptions.length > 0 ? (
            <div className={cx(!unstyled && 'kumi-wf-kv-type-wrap') || undefined}>
              <SelectAdapter
                value={entry.type ?? typeOptions[0]?.value ?? ''}
                options={typeOptions}
                size="sm"
                disabled={disabled}
                ariaLabel={labels.fieldType}
                unstyled={unstyled}
                onValueChange={(type) => updateRow(entry.id, { type })}
              />
            </div>
          ) : valueMode === 'variable' ? (
            <WorkflowVariableSelect
              value={entry.value}
              groups={variableGroups}
              disabled={disabled}
              placeholder={resolvedValuePlaceholder}
              unstyled={unstyled}
              onChange={(value) => updateRow(entry.id, { value })}
            />
          ) : valueMode === 'template' ? (
            <WorkflowTemplateEditor
              value={entry.value}
              variableGroups={variableGroups}
              multiline={false}
              disabled={disabled}
              placeholder={resolvedValuePlaceholder}
              ariaLabel={resolvedValuePlaceholder}
              onChange={(value) => updateRow(entry.id, { value })}
              unstyled={unstyled}
            />
          ) : (
            <input
              type="text"
              value={entry.value}
              disabled={disabled}
              placeholder={resolvedValuePlaceholder}
              aria-label={resolvedValuePlaceholder}
              onChange={(event) => updateRow(entry.id, { value: event.target.value })}
              className={cx(!unstyled && 'kumi-wf-kv-val-input') || undefined}
            />
          )}

          {!disabled ? (
            <button
              type="button"
              aria-label={labels.removeRow}
              onClick={() => removeRow(entry.id)}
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
          data-slot="add-button"
          onClick={addRow}
          className={cx(!unstyled && 'kumi-wf-kv-add-btn', classNames?.addButton) || undefined}
        >
          <Plus size={12} aria-hidden="true" />
          <span>{resolvedAddLabel}</span>
        </button>
      ) : null}
    </div>
  )
}

function buildConditionOperatorSelectOptions(
  allowedOps: readonly WorkflowConditionOperatorOption[],
  currentOperator: string
): readonly { readonly value: string; readonly label: string }[] {
  const options = allowedOps.map((op) => ({ value: op.value, label: op.label }))
  if (!currentOperator || options.some((opt) => opt.value === currentOperator)) {
    return options
  }
  const canonical = normalizeConditionOperator(currentOperator)
  const matched = allowedOps.find(
    (op) => op.value === canonical || op.aliases?.includes(currentOperator)
  )
  if (matched) {
    return options.map((opt) =>
      opt.value === matched.value ? { value: currentOperator, label: matched.label } : opt
    )
  }
  return [{ value: currentOperator, label: currentOperator }, ...options]
}
