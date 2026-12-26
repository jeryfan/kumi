'use client'
// Internal shared keyboard-accessible variable search & listbox content for @jeryfan/kumi/workflow popovers (private).
import { Braces, Search } from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import type {
  WorkflowVariableDefinition,
  WorkflowVariableGroup,
  WorkflowVariableScope
} from './workflowTypes.js'

const DEFAULT_SCOPE_LABELS: Readonly<Record<WorkflowVariableScope, string>> = {
  sys: 'SYS',
  env: 'ENV',
  conversation: 'CONV',
  node: 'NODE'
}

export interface FlattenedWorkflowVariableOption {
  readonly group: WorkflowVariableGroup
  readonly variable: WorkflowVariableDefinition
  readonly flatIndex: number
}

export interface WorkflowVariablePickerListProps {
  readonly groups: readonly WorkflowVariableGroup[]
  readonly selectedKey?: string
  readonly open: boolean
  readonly searchPlaceholder: string
  readonly emptyMessage: string
  readonly ariaLabel: string
  readonly scopeLabels?: Readonly<Record<WorkflowVariableScope, string>>
  readonly searchInputRef: RefObject<HTMLInputElement | null>
  readonly unstyled: boolean
  readonly onSelect: (key: string) => void
  readonly onRequestClose: () => void
}

export function filterWorkflowVariableGroups(
  groups: readonly WorkflowVariableGroup[],
  rawQuery: string
): readonly WorkflowVariableGroup[] {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return groups.filter((g) => g.variables.length > 0)
  return groups
    .map((group) => ({
      ...group,
      variables: group.variables.filter(
        (v) =>
          v.key.toLowerCase().includes(q) ||
          v.name.toLowerCase().includes(q) ||
          (v.nodeTitle ?? group.title).toLowerCase().includes(q) ||
          v.scope.toLowerCase().includes(q) ||
          v.type.toLowerCase().includes(q)
      )
    }))
    .filter((group) => group.variables.length > 0)
}

export function flattenWorkflowVariableGroups(
  groups: readonly WorkflowVariableGroup[]
): readonly FlattenedWorkflowVariableOption[] {
  const flat: FlattenedWorkflowVariableOption[] = []
  let idx = 0
  for (const group of groups) {
    for (const variable of group.variables) {
      flat.push({ group, variable, flatIndex: idx })
      idx += 1
    }
  }
  return flat
}

export function WorkflowVariablePickerList({
  groups,
  selectedKey,
  open,
  searchPlaceholder,
  emptyMessage,
  ariaLabel,
  scopeLabels = DEFAULT_SCOPE_LABELS,
  searchInputRef,
  unstyled,
  onSelect,
  onRequestClose
}: WorkflowVariablePickerListProps): ReactNode {
  const idPrefix = useId()
  const listRef = useRef<HTMLDivElement | null>(null)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  const filteredGroups = useMemo(() => filterWorkflowVariableGroups(groups, query), [groups, query])
  const flatOptions = useMemo(() => flattenWorkflowVariableGroups(filteredGroups), [filteredGroups])

  const openContextRef = useRef({ selectedKey, flatOptions })
  useIsomorphicLayoutEffect(() => {
    openContextRef.current = { selectedKey, flatOptions }
  })

  useEffect(() => {
    if (!open) {
      setQuery('')
      setActiveIndex(0)
      return
    }
    const { selectedKey: currentKey, flatOptions: currentOptions } = openContextRef.current
    if (currentKey) {
      const selectedIdx = currentOptions.findIndex((item) => item.variable.key === currentKey)
      setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0)
    } else {
      setActiveIndex(0)
    }
  }, [open])

  const clampedActiveIndex =
    flatOptions.length > 0 ? Math.min(activeIndex, flatOptions.length - 1) : -1
  const listboxId = `${idPrefix}-var-listbox`
  const activeOptionId =
    clampedActiveIndex >= 0 ? `${idPrefix}-var-opt-${clampedActiveIndex}` : undefined

  useEffect(() => {
    if (!open || !activeOptionId) return
    const el = listRef.current?.querySelector<HTMLElement>(`[id="${activeOptionId}"]`)
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [open, activeOptionId])

  const indexByKey = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of flatOptions) {
      map.set(`${item.group.id}:${item.variable.key}`, item.flatIndex)
    }
    return map
  }, [flatOptions])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % flatOptions.length)
      }
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev - 1 + flatOptions.length) % flatOptions.length)
      }
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      if (flatOptions.length > 0) {
        setActiveIndex(0)
      }
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      if (flatOptions.length > 0) {
        setActiveIndex(flatOptions.length - 1)
      }
      return
    }
    if (event.key === 'Enter' && clampedActiveIndex >= 0) {
      const chosen = flatOptions[clampedActiveIndex]
      if (chosen) {
        event.preventDefault()
        onSelect(chosen.variable.key)
        setQuery('')
        setActiveIndex(0)
      }
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onRequestClose()
    }
  }

  return (
    <>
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
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          aria-autocomplete="list"
          value={query}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={handleKeyDown}
          className={cx(!unstyled && 'kumi-wf-var-search-input') || undefined}
        />
      </div>

      <div
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={ariaLabel}
        className={cx(!unstyled && 'kumi-wf-var-list') || undefined}
      >
        {filteredGroups.length === 0 ? (
          <div className={cx(!unstyled && 'kumi-wf-var-empty') || undefined}>{emptyMessage}</div>
        ) : (
          filteredGroups.map((group) => (
            <div key={group.id} className={cx(!unstyled && 'kumi-wf-var-group') || undefined}>
              <div className={cx(!unstyled && 'kumi-wf-var-group-title') || undefined}>
                <span>{group.title}</span>
                <span
                  data-scope={group.scope}
                  className={cx(!unstyled && 'kumi-wf-var-scope-badge') || undefined}
                >
                  {scopeLabels[group.scope]}
                </span>
              </div>
              {group.variables.map((variable) => {
                const flatIdx = indexByKey.get(`${group.id}:${variable.key}`) ?? -1
                const isActive = flatIdx === clampedActiveIndex
                const isSelected = Boolean(selectedKey && variable.key === selectedKey)
                return (
                  <button
                    key={variable.key}
                    id={`${idPrefix}-var-opt-${flatIdx}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    data-active={isActive ? '' : undefined}
                    data-selected={isSelected ? '' : undefined}
                    data-scope={variable.scope}
                    onMouseDown={(event) => {
                      event.preventDefault()
                    }}
                    onMouseEnter={() => {
                      if (flatIdx >= 0) setActiveIndex(flatIdx)
                    }}
                    onClick={() => {
                      onSelect(variable.key)
                      setQuery('')
                      setActiveIndex(0)
                    }}
                    className={cx(!unstyled && 'kumi-wf-var-option') || undefined}
                  >
                    <Braces
                      size={11.5}
                      aria-hidden="true"
                      className={cx(!unstyled && 'kumi-wf-var-option-icon') || undefined}
                    />
                    <span className={cx(!unstyled && 'kumi-wf-var-option-name') || undefined}>
                      {variable.name}
                    </span>
                    <span className={cx(!unstyled && 'kumi-wf-var-option-type') || undefined}>
                      {variable.secret ? 'secret' : variable.type}
                    </span>
                  </button>
                )
              })}
            </div>
          ))
        )}
      </div>
    </>
  )
}
