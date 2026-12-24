'use client'
// High-order IF/ELIF/ELSE Condition Builder (with vertical AND/OR connector rail) and Workflow Key-Value / Variable Mapping Editor for @jeryfan/kumi/canvas.
import { Plus, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { SelectAdapter } from '../../adapters/Select.js'
import { cx } from '../../utils/index.js'
import { WorkflowVariableSelect, type WorkflowOptionItem } from './WorkflowNodeDrawer.js'
import type { WorkflowVariableGroup } from './workflowTypes.js'

export interface WorkflowConditionItem {
  readonly id: string
  readonly variable: string
  readonly operator: string
  readonly value: string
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
}

export interface WorkflowConditionBuilderProps {
  readonly branches: readonly WorkflowConditionBranch[]
  readonly onChange: (branches: readonly WorkflowConditionBranch[]) => void
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly operators?: readonly WorkflowConditionOperatorOption[]
  readonly disabled?: boolean
  readonly unstyled?: boolean
  readonly className?: string
}

export interface WorkflowKeyValueEntry {
  readonly id: string
  readonly key: string
  readonly value: string
  readonly type?: string
}

export interface WorkflowKeyValueEditorProps {
  readonly entries: readonly WorkflowKeyValueEntry[]
  readonly onChange: (entries: readonly WorkflowKeyValueEntry[]) => void
  readonly valueMode?: 'text' | 'variable'
  readonly variableGroups?: readonly WorkflowVariableGroup[]
  readonly typeOptions?: readonly WorkflowOptionItem[]
  readonly keyPlaceholder?: string
  readonly valuePlaceholder?: string
  readonly addLabel?: string
  readonly emptyMessage?: string
  readonly disabled?: boolean
  readonly unstyled?: boolean
  readonly className?: string
}

export const DEFAULT_CONDITION_OPERATORS: readonly WorkflowConditionOperatorOption[] = [
  { value: 'contains', label: 'contains' },
  { value: 'not-contains', label: 'not contains' },
  { value: 'is', label: 'is' },
  { value: 'is-not', label: 'is not' },
  { value: 'gte', label: '>=' },
  { value: 'gt', label: '>' },
  { value: 'lte', label: '<=' },
  { value: 'lt', label: '<' },
  { value: 'empty', label: 'is empty', unary: true },
  { value: 'not-empty', label: 'is not empty', unary: true }
]

export function WorkflowConditionBuilder({
  branches,
  onChange,
  variableGroups,
  operators = DEFAULT_CONDITION_OPERATORS,
  disabled = false,
  unstyled = false,
  className
}: WorkflowConditionBuilderProps): ReactNode {
  const operatorSelectOptions = operators.map((op) => ({ value: op.value, label: op.label }))
  const unarySet = new Set(operators.filter((op) => op.unary).map((op) => op.value))

  const updateBranch = (
    branchId: string,
    updater: (b: WorkflowConditionBranch) => WorkflowConditionBranch
  ) => {
    onChange(branches.map((b) => (b.id === branchId ? updater(b) : b)))
  }

  const addElifBranch = () => {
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
            value: ''
          }
        ]
      }
    ])
  }

  return (
    <div className={cx(!unstyled && 'kumi-wf-cond-builder', className) || undefined}>
      {branches.map((branch, branchIdx) => {
        const isPrimary = branchIdx === 0
        const branchLabel = isPrimary ? 'IF' : `ELIF ${branchIdx}`
        const hasMultiple = branch.conditions.length > 1

        return (
          <div key={branch.id} className={cx(!unstyled && 'kumi-wf-cond-branch') || undefined}>
            <div className={cx(!unstyled && 'kumi-wf-cond-branch-head') || undefined}>
              <span
                data-primary={isPrimary ? '' : undefined}
                className={cx(!unstyled && 'kumi-wf-cond-branch-badge') || undefined}
              >
                {branchLabel}
              </span>
              {!isPrimary && !disabled ? (
                <button
                  type="button"
                  aria-label={`Remove ${branchLabel} branch`}
                  onClick={() => onChange(branches.filter((b) => b.id !== branch.id))}
                  className={cx(!unstyled && 'kumi-wf-cond-icon-btn') || undefined}
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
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
                    aria-label="Toggle logical operator"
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
                  const isUnary = unarySet.has(cond.operator)
                  return (
                    <div
                      key={cond.id}
                      className={cx(!unstyled && 'kumi-wf-cond-card') || undefined}
                    >
                      <div className={cx(!unstyled && 'kumi-wf-cond-row-top') || undefined}>
                        <WorkflowVariableSelect
                          value={cond.variable}
                          groups={variableGroups}
                          disabled={disabled}
                          invalid={!cond.variable.trim()}
                          placeholder="Select variable…"
                          unstyled={unstyled}
                          onChange={(variable) =>
                            updateBranch(branch.id, (b) => ({
                              ...b,
                              conditions: b.conditions.map((c) =>
                                c.id === cond.id ? { ...c, variable } : c
                              )
                            }))
                          }
                        />
                        {branch.conditions.length > 1 && !disabled ? (
                          <button
                            type="button"
                            aria-label="Remove condition"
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

                      <div className={cx(!unstyled && 'kumi-wf-cond-row-bottom') || undefined}>
                        <div className={cx(!unstyled && 'kumi-wf-cond-op-wrap') || undefined}>
                          <SelectAdapter
                            value={cond.operator}
                            options={operatorSelectOptions}
                            size="sm"
                            disabled={disabled}
                            ariaLabel="Comparison operator"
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
                          <input
                            type="text"
                            value={cond.value}
                            disabled={disabled}
                            placeholder="Enter value…"
                            aria-label="Condition value"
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
                      </div>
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
                            value: ''
                          }
                        ]
                      }))
                    }
                    className={cx(!unstyled && 'kumi-wf-cond-add-cond') || undefined}
                  >
                    <Plus size={11.5} aria-hidden="true" />
                    <span>Add Condition</span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        )
      })}

      {!disabled ? (
        <button
          type="button"
          onClick={addElifBranch}
          className={cx(!unstyled && 'kumi-wf-cond-add-elif') || undefined}
        >
          <Plus size={12.5} aria-hidden="true" />
          <span>Add ELIF Branch</span>
        </button>
      ) : null}

      <div className={cx(!unstyled && 'kumi-wf-cond-else-card') || undefined}>
        <span className={cx(!unstyled && 'kumi-wf-cond-else-badge') || undefined}>ELSE</span>
        <span className={cx(!unstyled && 'kumi-wf-cond-else-desc') || undefined}>
          Fallback branch when no condition matches
        </span>
      </div>
    </div>
  )
}

export function WorkflowKeyValueEditor({
  entries,
  onChange,
  valueMode = 'text',
  variableGroups = [],
  typeOptions,
  keyPlaceholder = 'Key',
  valuePlaceholder = 'Value',
  addLabel = 'Add row',
  emptyMessage,
  disabled = false,
  unstyled = false,
  className
}: WorkflowKeyValueEditorProps): ReactNode {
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
    <div className={cx(!unstyled && 'kumi-wf-kv-editor', className) || undefined}>
      {entries.length === 0 && emptyMessage ? (
        <div className={cx(!unstyled && 'kumi-wf-kv-empty') || undefined}>{emptyMessage}</div>
      ) : null}

      {entries.map((entry) => (
        <div key={entry.id} className={cx(!unstyled && 'kumi-wf-kv-row') || undefined}>
          <input
            type="text"
            value={entry.key}
            disabled={disabled}
            placeholder={keyPlaceholder}
            aria-label={keyPlaceholder}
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
                ariaLabel="Field type"
                unstyled={unstyled}
                onValueChange={(type) => updateRow(entry.id, { type })}
              />
            </div>
          ) : valueMode === 'variable' ? (
            <WorkflowVariableSelect
              value={entry.value}
              groups={variableGroups}
              disabled={disabled}
              placeholder={valuePlaceholder}
              unstyled={unstyled}
              onChange={(value) => updateRow(entry.id, { value })}
            />
          ) : (
            <input
              type="text"
              value={entry.value}
              disabled={disabled}
              placeholder={valuePlaceholder}
              aria-label={valuePlaceholder}
              onChange={(event) => updateRow(entry.id, { value: event.target.value })}
              className={cx(!unstyled && 'kumi-wf-kv-val-input') || undefined}
            />
          )}

          {!disabled ? (
            <button
              type="button"
              aria-label="Remove row"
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
          onClick={addRow}
          className={cx(!unstyled && 'kumi-wf-kv-add-btn') || undefined}
        >
          <Plus size={12} aria-hidden="true" />
          <span>{addLabel}</span>
        </button>
      ) : null}
    </div>
  )
}
