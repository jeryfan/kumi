// Multi-facet filter, inline search, sort, preset, and view-mode orchestrator for @jeryfan/kumi/filter-bar (L2 shell domain).
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ListFilter,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import {
  DropdownMenuAdapter,
  PopoverAdapter,
  SelectAdapter,
  TooltipAdapter,
  type AdapterMenuItem,
  type AdapterSelectOption
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { getFacetOperators } from './filterUtils.js'
import {
  DEFAULT_FILTER_BAR_LABELS,
  type FilterBarLabels,
  type FilterBarProps,
  type FilterBarSlot,
  type FilterFacet,
  type FilterFacetOption,
  type FilterOperator,
  type FilterPreset,
  type FilterRule,
  type FilterSortOption,
  type FilterSortValue,
  type FilterViewOption
} from './types.js'

const EMPTY_FACETS: readonly FilterFacet[] = []
const EMPTY_RULES: readonly FilterRule[] = []
const EMPTY_SORT_OPTIONS: readonly FilterSortOption[] = []
const EMPTY_PRESETS: readonly FilterPreset[] = []
const EMPTY_VIEWS: readonly FilterViewOption[] = []

export function FilterBar({
  facets = EMPTY_FACETS,
  rules: controlledRules,
  defaultRules = EMPTY_RULES,
  onRulesChange,
  searchable = true,
  searchQuery: controlledSearchQuery,
  defaultSearchQuery = '',
  onSearchQueryChange,
  sortOptions = EMPTY_SORT_OPTIONS,
  sort: controlledSort,
  defaultSort = null,
  onSortChange,
  presets = EMPTY_PRESETS,
  activePresetId,
  onApplyPreset,
  views = EMPTY_VIEWS,
  activeView: controlledActiveView,
  defaultActiveView,
  onActiveViewChange,
  onClearAll,
  resultCount,
  totalCount,
  density: densityProp,
  leadingSlot,
  trailingSlot,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  ref,
  ...rest
}: FilterBarProps): ReactNode {
  const { dir, density: contextDensity } = useKumi()
  const resolvedDir = rest.dir ?? (dir === 'rtl' ? 'rtl' : undefined)
  const resolvedDensity = densityProp ?? contextDensity
  const labels = useMemo<FilterBarLabels>(
    () => ({
      ...DEFAULT_FILTER_BAR_LABELS,
      ...customLabels,
      operators: {
        ...DEFAULT_FILTER_BAR_LABELS.operators,
        ...customLabels?.operators
      }
    }),
    [customLabels]
  )

  const [uncontrolledRules, setUncontrolledRules] = useState<readonly FilterRule[]>(defaultRules)
  const [uncontrolledSearch, setUncontrolledSearch] = useState(defaultSearchQuery)
  const [uncontrolledSort, setUncontrolledSort] = useState<FilterSortValue | null>(defaultSort)
  const [uncontrolledView, setUncontrolledView] = useState<string>(
    defaultActiveView ?? views[0]?.id ?? ''
  )

  const rules = controlledRules !== undefined ? controlledRules : uncontrolledRules
  const searchQuery =
    controlledSearchQuery !== undefined ? controlledSearchQuery : uncontrolledSearch
  const sort = controlledSort !== undefined ? controlledSort : uncontrolledSort
  const activeView =
    controlledActiveView !== undefined
      ? controlledActiveView
      : uncontrolledView || views[0]?.id || ''

  const idPrefix = useId()
  const ruleCounterRef = useRef(0)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const viewButtonsRef = useRef<Array<HTMLButtonElement | null>>([])

  const facetsById = useMemo(() => {
    const map = new Map<string, FilterFacet>()
    for (const facet of facets) {
      map.set(facet.id, facet)
    }
    return map
  }, [facets])

  const setRules = useCallback(
    (next: readonly FilterRule[]) => {
      if (controlledRules === undefined) {
        setUncontrolledRules(next)
      }
      onRulesChange?.(next)
    },
    [controlledRules, onRulesChange]
  )

  const setSearchQuery = useCallback(
    (next: string) => {
      if (controlledSearchQuery === undefined) {
        setUncontrolledSearch(next)
      }
      onSearchQueryChange?.(next)
    },
    [controlledSearchQuery, onSearchQueryChange]
  )

  const setSort = useCallback(
    (next: FilterSortValue | null) => {
      if (controlledSort === undefined) {
        setUncontrolledSort(next)
      }
      onSortChange?.(next)
    },
    [controlledSort, onSortChange]
  )

  const setActiveView = useCallback(
    (nextViewId: string) => {
      if (controlledActiveView === undefined) {
        setUncontrolledView(nextViewId)
      }
      onActiveViewChange?.(nextViewId)
    },
    [controlledActiveView, onActiveViewChange]
  )

  const nextRuleId = useCallback(
    (facetId: string): string => {
      ruleCounterRef.current += 1
      return `${idPrefix}-rule-${facetId}-${ruleCounterRef.current}`
    },
    [idPrefix]
  )

  const handleAddRule = useCallback(
    (rule: FilterRule) => {
      const facet = facetsById.get(rule.facetId)
      if (facet?.kind === 'select' || facet?.kind === 'boolean') {
        const existingIdx = rules.findIndex((existing) => existing.facetId === rule.facetId)
        if (existingIdx >= 0) {
          setRules(
            rules.map((existing, idx) =>
              idx === existingIdx
                ? { ...existing, operator: rule.operator, values: rule.values }
                : existing
            )
          )
          return
        }
      }
      setRules([...rules, rule])
    },
    [facetsById, rules, setRules]
  )

  const handleUpdateRule = useCallback(
    (updated: FilterRule) => {
      setRules(rules.map((existing) => (existing.id === updated.id ? updated : existing)))
    },
    [rules, setRules]
  )

  const handleRemoveRule = useCallback(
    (ruleId: string) => {
      setRules(rules.filter((existing) => existing.id !== ruleId))
    },
    [rules, setRules]
  )

  const handleClearAll = useCallback(() => {
    if (rules.length > 0) {
      setRules([])
    }
    if (searchQuery.length > 0) {
      setSearchQuery('')
    }
    onClearAll?.()
  }, [rules.length, searchQuery.length, setRules, setSearchQuery, onClearAll])

  const handleApplyPreset = useCallback(
    (preset: FilterPreset) => {
      setRules(preset.rules)
      if (preset.searchQuery !== undefined) {
        setSearchQuery(preset.searchQuery)
      }
      if (preset.sort !== undefined) {
        setSort(preset.sort)
      }
      onApplyPreset?.(preset)
    },
    [setRules, setSearchQuery, setSort, onApplyPreset]
  )

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Backspace' && searchQuery === '' && rules.length > 0) {
      event.preventDefault()
      setRules(rules.slice(0, -1))
      return
    }
    if (event.key === 'Escape' && searchQuery.length > 0) {
      event.preventDefault()
      setSearchQuery('')
    }
  }

  const sortSelectOptions = useMemo<readonly AdapterSelectOption[]>(
    () =>
      sortOptions.map((option) => ({
        value: option.id,
        label: option.label,
        icon: option.icon,
        badge: option.badge
      })),
    [sortOptions]
  )

  const handleSortFieldChange = useCallback(
    (field: string) => {
      const option = sortOptions.find((entry) => entry.id === field)
      const direction = option?.defaultDirection ?? sort?.direction ?? 'asc'
      setSort({ field, direction })
    },
    [sortOptions, sort?.direction, setSort]
  )

  const handleToggleSortDirection = useCallback(() => {
    if (sort && sort.field) {
      setSort({
        field: sort.field,
        direction: sort.direction === 'asc' ? 'desc' : 'asc'
      })
      return
    }
    const first = sortOptions[0]
    if (first) {
      setSort({
        field: first.id,
        direction: first.defaultDirection === 'desc' ? 'asc' : 'desc'
      })
    }
  }, [sort, sortOptions, setSort])

  const presetMenuItems = useMemo<readonly AdapterMenuItem[]>(
    () =>
      presets.map((preset) => ({
        type: 'item',
        id: preset.id,
        label: preset.label,
        icon: preset.icon ?? <Bookmark size={13} aria-hidden="true" />,
        active: activePresetId === preset.id,
        onSelect: () => handleApplyPreset(preset)
      })),
    [presets, activePresetId, handleApplyPreset]
  )

  const activePreset = useMemo(
    () => (activePresetId ? (presets.find((p) => p.id === activePresetId) ?? null) : null),
    [presets, activePresetId]
  )

  const handleViewKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number): void => {
    const enabledIndices: number[] = []
    for (let i = 0; i < views.length; i += 1) {
      if (!views[i]?.disabled) {
        enabledIndices.push(i)
      }
    }
    if (enabledIndices.length <= 1) return

    const pos = enabledIndices.indexOf(index)
    if (pos < 0) return

    const isRtl = resolvedDir === 'rtl'
    let nextPos: number | null = null
    if (event.key === 'ArrowRight') {
      nextPos = (pos + (isRtl ? -1 : 1) + enabledIndices.length) % enabledIndices.length
    } else if (event.key === 'ArrowLeft') {
      nextPos = (pos + (isRtl ? 1 : -1) + enabledIndices.length) % enabledIndices.length
    } else if (event.key === 'Home') {
      nextPos = 0
    } else if (event.key === 'End') {
      nextPos = enabledIndices.length - 1
    }

    if (nextPos === null) return
    event.preventDefault()
    const targetIdx = enabledIndices[nextPos]
    if (targetIdx === undefined) return
    const targetView = views[targetIdx]
    if (!targetView) return
    setActiveView(targetView.id)
    viewButtonsRef.current[targetIdx]?.focus()
  }

  const hasActiveFilters = rules.length > 0 || searchQuery.trim().length > 0
  const hasSecondaryControls =
    presets.length > 0 ||
    sortOptions.length > 0 ||
    views.length > 0 ||
    resultCount !== undefined ||
    Boolean(trailingSlot)

  return (
    <div
      {...rest}
      ref={ref}
      role={rest.role ?? 'region'}
      aria-label={rest['aria-label'] ?? labels.toolbarLabel}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : resolvedDensity}
      data-slot="filter-bar"
      data-has-filters={hasActiveFilters ? '' : undefined}
      className={cx(!unstyled && 'kumi-filter-bar', classNames?.root, className) || undefined}
    >
      <div
        data-slot="filter-bar-main"
        className={cx(!unstyled && 'kumi-filter-bar-main', classNames?.mainRow) || undefined}
      >
        {leadingSlot ? (
          <div className={cx(!unstyled && 'kumi-filter-bar-leading') || undefined}>
            {leadingSlot}
          </div>
        ) : null}

        {searchable ? (
          <div
            data-slot="filter-bar-search-wrap"
            className={
              cx(!unstyled && 'kumi-filter-search-wrap', classNames?.searchWrap) || undefined
            }
          >
            <Search
              size={13}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-filter-search-icon') || undefined}
            />
            <input
              ref={searchInputRef}
              type="text"
              role="searchbox"
              value={searchQuery}
              placeholder={labels.searchPlaceholder}
              aria-label={labels.searchLabel}
              data-slot="filter-bar-search-input"
              className={
                cx(!unstyled && 'kumi-filter-search-input', classNames?.searchInput) || undefined
              }
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
            />
            {searchQuery.length > 0 ? (
              <button
                type="button"
                aria-label={labels.clearSearch}
                data-slot="filter-bar-search-clear"
                className={
                  cx(!unstyled && 'kumi-filter-search-clear', classNames?.searchClear) || undefined
                }
                onClick={() => {
                  setSearchQuery('')
                  searchInputRef.current?.focus()
                }}
              >
                <X size={12} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}

        <div
          data-slot="filter-bar-chips"
          className={cx(!unstyled && 'kumi-filter-chips', classNames?.chips) || undefined}
        >
          {rules.map((rule) => (
            <FilterRuleChip
              key={rule.id}
              rule={rule}
              facet={facetsById.get(rule.facetId)}
              labels={labels}
              unstyled={unstyled}
              classNames={classNames}
              onUpdate={handleUpdateRule}
              onRemove={handleRemoveRule}
            />
          ))}

          {facets.length > 0 ? (
            <AddFilterPopover
              facets={facets}
              rules={rules}
              labels={labels}
              unstyled={unstyled}
              classNames={classNames}
              nextRuleId={nextRuleId}
              onAddRule={handleAddRule}
              onUpdateRule={handleUpdateRule}
              onRemoveRule={handleRemoveRule}
            />
          ) : null}

          {hasActiveFilters ? (
            <button
              type="button"
              data-slot="filter-bar-clear"
              className={
                cx(!unstyled && 'kumi-filter-clear-btn', classNames?.clearButton) || undefined
              }
              onClick={handleClearAll}
            >
              {labels.clearAll}
            </button>
          ) : null}
        </div>

        {hasSecondaryControls ? (
          <div
            data-slot="filter-bar-controls"
            className={cx(!unstyled && 'kumi-filter-controls', classNames?.controls) || undefined}
          >
            {resultCount !== undefined ? (
              <span
                data-slot="filter-bar-result-count"
                className={
                  cx(!unstyled && 'kumi-filter-result-count', classNames?.resultCount) || undefined
                }
              >
                {labels.resultCount(resultCount, totalCount)}
              </span>
            ) : null}

            {presets.length > 0 ? (
              <DropdownMenuAdapter
                items={presetMenuItems}
                align="end"
                unstyled={unstyled}
                ariaLabel={labels.presetsLabel}
                trigger={
                  <button
                    type="button"
                    data-slot="filter-bar-presets"
                    data-active={activePreset ? '' : undefined}
                    className={
                      cx(!unstyled && 'kumi-filter-presets-btn', classNames?.presetsButton) ||
                      undefined
                    }
                  >
                    <Bookmark size={12.5} aria-hidden="true" />
                    <span>{activePreset ? activePreset.label : labels.presets}</span>
                    <ChevronDown size={12} aria-hidden="true" />
                  </button>
                }
              />
            ) : null}

            {sortOptions.length > 0 ? (
              <div
                data-slot="filter-bar-sort"
                className={
                  cx(!unstyled && 'kumi-filter-sort-wrap', classNames?.sortWrap) || undefined
                }
              >
                <SelectAdapter
                  value={sort?.field ?? ''}
                  options={sortSelectOptions}
                  onValueChange={handleSortFieldChange}
                  placeholder={labels.sortPlaceholder}
                  ariaLabel={labels.sortLabel}
                  size="sm"
                  align="end"
                  unstyled={unstyled}
                  className={
                    cx(!unstyled && 'kumi-filter-sort-select', classNames?.sortSelect) || undefined
                  }
                />
                <TooltipAdapter
                  label={sort?.direction === 'desc' ? labels.sortDescending : labels.sortAscending}
                  unstyled={unstyled}
                >
                  <button
                    type="button"
                    aria-label={
                      sort?.direction === 'desc' ? labels.sortDescending : labels.sortAscending
                    }
                    data-slot="filter-bar-sort-dir"
                    data-direction={sort?.direction ?? 'asc'}
                    className={
                      cx(!unstyled && 'kumi-filter-sort-dir', classNames?.sortDirectionButton) ||
                      undefined
                    }
                    onClick={handleToggleSortDirection}
                  >
                    {sort?.direction === 'desc' ? (
                      <ArrowDownWideNarrow size={13.5} aria-hidden="true" />
                    ) : (
                      <ArrowUpNarrowWide size={13.5} aria-hidden="true" />
                    )}
                  </button>
                </TooltipAdapter>
              </div>
            ) : null}

            {views.length > 0 ? (
              <div
                role="radiogroup"
                aria-label={labels.viewSwitcherLabel}
                data-slot="filter-bar-views"
                className={
                  cx(!unstyled && 'kumi-filter-view-switcher', classNames?.viewSwitcher) ||
                  undefined
                }
              >
                {views.map((view, idx) => {
                  const isActive = view.id === activeView
                  return (
                    <button
                      key={view.id}
                      ref={(el) => {
                        viewButtonsRef.current[idx] = el
                      }}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      tabIndex={isActive ? 0 : -1}
                      disabled={view.disabled}
                      data-slot="filter-bar-view-btn"
                      data-active={isActive ? '' : undefined}
                      className={
                        cx(!unstyled && 'kumi-filter-view-btn', classNames?.viewButton) || undefined
                      }
                      onClick={() => setActiveView(view.id)}
                      onKeyDown={(event) => handleViewKeyDown(event, idx)}
                    >
                      {view.icon ? (
                        <span
                          className={cx(!unstyled && 'kumi-filter-view-icon') || undefined}
                          aria-hidden="true"
                        >
                          {view.icon}
                        </span>
                      ) : null}
                      <span>{view.label}</span>
                      {view.badge !== undefined ? (
                        <span className={cx(!unstyled && 'kumi-filter-view-badge') || undefined}>
                          {view.badge}
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            ) : null}

            {trailingSlot ? (
              <div className={cx(!unstyled && 'kumi-filter-bar-trailing') || undefined}>
                {trailingSlot}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

interface FilterRuleChipProps {
  readonly rule: FilterRule
  readonly facet: FilterFacet | undefined
  readonly labels: FilterBarLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<FilterBarSlot, string>>
  readonly onUpdate: (rule: FilterRule) => void
  readonly onRemove: (ruleId: string) => void
}

function FilterRuleChip({
  rule,
  facet,
  labels,
  unstyled,
  classNames,
  onUpdate,
  onRemove
}: FilterRuleChipProps): ReactNode {
  const [open, setOpen] = useState(false)
  const [optionQuery, setOptionQuery] = useState('')
  const [textDraft, setTextDraft] = useState(rule.values[0] ?? '')

  const facetLabel = facet?.label ?? rule.facetId
  const operators = facet ? getFacetOperators(facet) : ([rule.operator] as const)
  const operatorLabel = labels.operators[rule.operator] ?? rule.operator

  const formattedSummary = useMemo(
    () => formatRuleValues(rule, facet, labels),
    [rule, facet, labels]
  )

  const handleOpenChange = (nextOpen: boolean): void => {
    setOpen(nextOpen)
    if (nextOpen) {
      setOptionQuery('')
      setTextDraft(rule.values[0] ?? '')
    } else if (rule.values.length === 0) {
      onRemove(rule.id)
    }
  }

  const handleOperatorSelect = (nextOp: FilterOperator): void => {
    onUpdate({ ...rule, operator: nextOp })
  }

  const handleSelectOption = (value: string): void => {
    if (facet?.kind === 'multi-select') {
      const exists = rule.values.includes(value)
      const nextValues = exists ? rule.values.filter((v) => v !== value) : [...rule.values, value]
      onUpdate({ ...rule, values: nextValues })
      return
    }
    onUpdate({ ...rule, values: [value] })
    setOpen(false)
  }

  const handleCommitText = (): void => {
    const trimmed = textDraft.trim()
    if (!trimmed) {
      onRemove(rule.id)
    } else {
      onUpdate({ ...rule, values: [trimmed] })
    }
    setOpen(false)
  }

  const filteredOptions = useMemo(() => {
    const opts = facet?.options ?? []
    const q = optionQuery.trim().toLowerCase()
    if (!q) return opts
    return opts.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q)
    )
  }, [facet?.options, optionQuery])

  return (
    <div
      data-slot="filter-bar-chip"
      data-facet-id={rule.facetId}
      className={cx(!unstyled && 'kumi-filter-chip', classNames?.chip) || undefined}
    >
      <PopoverAdapter
        open={open}
        onOpenChange={handleOpenChange}
        side="bottom"
        align="start"
        unstyled={unstyled}
        ariaLabel={labels.editFilter(facetLabel)}
        popupClassName={cx(!unstyled && 'kumi-filter-popover', classNames?.popover) || undefined}
        trigger={
          <button
            type="button"
            aria-label={labels.editFilter(facetLabel)}
            data-slot="filter-bar-chip-trigger"
            className={cx(!unstyled && 'kumi-filter-chip-trigger') || undefined}
          >
            <span
              data-slot="filter-bar-chip-facet"
              className={
                cx(!unstyled && 'kumi-filter-chip-facet', classNames?.chipFacet) || undefined
              }
            >
              {facet?.icon ? (
                <span
                  className={cx(!unstyled && 'kumi-filter-chip-icon') || undefined}
                  aria-hidden="true"
                >
                  {facet.icon}
                </span>
              ) : null}
              <span>{facetLabel}</span>
            </span>
            <span
              data-slot="filter-bar-chip-operator"
              className={
                cx(!unstyled && 'kumi-filter-chip-operator', classNames?.chipOperator) || undefined
              }
            >
              {operatorLabel}
            </span>
            <span
              data-slot="filter-bar-chip-value"
              className={
                cx(!unstyled && 'kumi-filter-chip-value', classNames?.chipValue) || undefined
              }
            >
              {formattedSummary.color ? (
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-filter-option-dot') || undefined}
                  style={{ backgroundColor: formattedSummary.color }}
                />
              ) : null}
              <span className={cx(!unstyled && 'kumi-filter-chip-value-text') || undefined}>
                {formattedSummary.text}
              </span>
            </span>
          </button>
        }
      >
        <div className={cx(!unstyled && 'kumi-filter-popover-inner') || undefined}>
          <div className={cx(!unstyled && 'kumi-filter-popover-head') || undefined}>
            <span className={cx(!unstyled && 'kumi-filter-popover-title') || undefined}>
              {facet?.icon ? <span aria-hidden="true">{facet.icon}</span> : null}
              <span>{facetLabel}</span>
            </span>
          </div>

          {operators.length > 1 ? (
            <div
              role="radiogroup"
              aria-label={facetLabel}
              className={cx(!unstyled && 'kumi-filter-operator-row') || undefined}
            >
              {operators.map((op) => {
                const selected = op === rule.operator
                return (
                  <button
                    key={op}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-active={selected ? '' : undefined}
                    className={cx(!unstyled && 'kumi-filter-operator-pill') || undefined}
                    onClick={() => handleOperatorSelect(op)}
                  >
                    {labels.operators[op] ?? op}
                  </button>
                )
              })}
            </div>
          ) : null}

          {facet ? (
            <FacetValueEditor
              facet={facet}
              selectedValues={rule.values}
              optionQuery={optionQuery}
              onOptionQueryChange={setOptionQuery}
              filteredOptions={filteredOptions}
              textDraft={textDraft}
              onTextDraftChange={setTextDraft}
              onToggleOption={handleSelectOption}
              onCommitText={handleCommitText}
              labels={labels}
              unstyled={unstyled}
              classNames={classNames}
            />
          ) : null}

          <div className={cx(!unstyled && 'kumi-filter-popover-footer') || undefined}>
            <button
              type="button"
              className={cx(!unstyled && 'kumi-filter-popover-remove') || undefined}
              onClick={() => {
                setOpen(false)
                onRemove(rule.id)
              }}
            >
              <Trash2 size={12} aria-hidden="true" />
              <span>{labels.removeFilter(facetLabel)}</span>
            </button>
            {facet?.kind === 'multi-select' ? (
              <button
                type="button"
                className={cx(!unstyled && 'kumi-filter-popover-done') || undefined}
                onClick={() => handleOpenChange(false)}
              >
                {labels.done}
              </button>
            ) : null}
          </div>
        </div>
      </PopoverAdapter>

      <button
        type="button"
        aria-label={labels.removeFilter(facetLabel)}
        data-slot="filter-bar-chip-remove"
        className={cx(!unstyled && 'kumi-filter-chip-remove', classNames?.chipRemove) || undefined}
        onClick={() => onRemove(rule.id)}
      >
        <X size={11.5} aria-hidden="true" />
      </button>
    </div>
  )
}

interface AddFilterPopoverProps {
  readonly facets: readonly FilterFacet[]
  readonly rules: readonly FilterRule[]
  readonly labels: FilterBarLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<FilterBarSlot, string>>
  readonly nextRuleId: (facetId: string) => string
  readonly onAddRule: (rule: FilterRule) => void
  readonly onUpdateRule: (rule: FilterRule) => void
  readonly onRemoveRule: (ruleId: string) => void
}

function AddFilterPopover({
  facets,
  rules,
  labels,
  unstyled,
  classNames,
  nextRuleId,
  onAddRule,
  onUpdateRule,
  onRemoveRule
}: AddFilterPopoverProps): ReactNode {
  const facetListId = useId()
  const facetSearchRef = useRef<HTMLInputElement | null>(null)
  const facetListRef = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)
  const [facetQuery, setFacetQuery] = useState('')
  const [activeFacetIndex, setActiveFacetIndex] = useState(0)
  const [selectedFacetId, setSelectedFacetId] = useState<string | null>(null)
  const [operator, setOperator] = useState<FilterOperator>('is')
  const [optionQuery, setOptionQuery] = useState('')
  const [draftValues, setDraftValues] = useState<readonly string[]>([])
  const [textDraft, setTextDraft] = useState('')
  const [liveRuleId, setLiveRuleId] = useState<string | null>(null)

  const selectedFacet = useMemo(
    () => (selectedFacetId ? (facets.find((f) => f.id === selectedFacetId) ?? null) : null),
    [facets, selectedFacetId]
  )

  const resetDraftState = useCallback(() => {
    setFacetQuery('')
    setActiveFacetIndex(0)
    setSelectedFacetId(null)
    setOptionQuery('')
    setDraftValues([])
    setTextDraft('')
    setLiveRuleId(null)
  }, [])

  const handleOpenChange = (nextOpen: boolean): void => {
    setOpen(nextOpen)
    if (!nextOpen) {
      resetDraftState()
    }
  }

  const handlePickFacet = (facet: FilterFacet): void => {
    const existingRule =
      facet.kind === 'select' || facet.kind === 'boolean'
        ? (rules.find((r) => r.facetId === facet.id) ?? null)
        : null
    const defaultOp = existingRule?.operator ?? getFacetOperators(facet)[0] ?? 'is'
    setSelectedFacetId(facet.id)
    setOperator(defaultOp)
    setOptionQuery('')
    setDraftValues(existingRule ? existingRule.values : [])
    setTextDraft('')
    setLiveRuleId(null)
  }

  const filteredFacets = useMemo(() => {
    const q = facetQuery.trim().toLowerCase()
    if (!q) return facets
    return facets.filter((facet) => {
      if (facet.label.toLowerCase().includes(q) || facet.id.toLowerCase().includes(q)) {
        return true
      }
      return Boolean(facet.options?.some((opt) => opt.label.toLowerCase().includes(q)))
    })
  }, [facets, facetQuery])

  const clampedFacetIndex =
    filteredFacets.length > 0 ? Math.min(activeFacetIndex, filteredFacets.length - 1) : -1
  const activeFacetOptionId =
    clampedFacetIndex >= 0 ? `${facetListId}-opt-${clampedFacetIndex}` : undefined

  useEffect(() => {
    if (open && !selectedFacet) {
      facetSearchRef.current?.focus()
    }
  }, [open, selectedFacet])

  useEffect(() => {
    if (!open || selectedFacet || clampedFacetIndex < 0) return
    const activeEl = facetListRef.current?.querySelector<HTMLElement>('[data-active]')
    activeEl?.scrollIntoView?.({ block: 'nearest' })
  }, [open, selectedFacet, clampedFacetIndex])

  const filteredOptions = useMemo(() => {
    if (!selectedFacet?.options) return []
    const q = optionQuery.trim().toLowerCase()
    if (!q) return selectedFacet.options
    return selectedFacet.options.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q)
    )
  }, [selectedFacet, optionQuery])

  const handleOperatorChange = (nextOp: FilterOperator): void => {
    setOperator(nextOp)
    if (selectedFacet && liveRuleId && draftValues.length > 0) {
      onUpdateRule({
        id: liveRuleId,
        facetId: selectedFacet.id,
        operator: nextOp,
        values: draftValues
      })
    }
  }

  const handleToggleOption = (value: string): void => {
    if (!selectedFacet) return
    if (selectedFacet.kind === 'multi-select') {
      const exists = draftValues.includes(value)
      const nextValues = exists
        ? draftValues.filter((entry) => entry !== value)
        : [...draftValues, value]
      setDraftValues(nextValues)
      if (nextValues.length === 0) {
        if (liveRuleId) {
          onRemoveRule(liveRuleId)
          setLiveRuleId(null)
        }
        return
      }
      if (liveRuleId) {
        onUpdateRule({
          id: liveRuleId,
          facetId: selectedFacet.id,
          operator,
          values: nextValues
        })
      } else {
        const createdId = nextRuleId(selectedFacet.id)
        setLiveRuleId(createdId)
        onAddRule({
          id: createdId,
          facetId: selectedFacet.id,
          operator,
          values: nextValues
        })
      }
      return
    }

    onAddRule({
      id: nextRuleId(selectedFacet.id),
      facetId: selectedFacet.id,
      operator,
      values: [value]
    })
    setOpen(false)
    resetDraftState()
  }

  const handleCommitText = (): void => {
    if (!selectedFacet) return
    const trimmed = textDraft.trim()
    if (!trimmed) return
    onAddRule({
      id: nextRuleId(selectedFacet.id),
      facetId: selectedFacet.id,
      operator,
      values: [trimmed]
    })
    setOpen(false)
    resetDraftState()
  }

  const handleFacetSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (filteredFacets.length > 0) {
        setActiveFacetIndex((prev) => (prev + 1) % filteredFacets.length)
      }
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (filteredFacets.length > 0) {
        setActiveFacetIndex((prev) => (prev - 1 + filteredFacets.length) % filteredFacets.length)
      }
      return
    }
    if (event.key === 'Enter') {
      const picked = clampedFacetIndex >= 0 ? filteredFacets[clampedFacetIndex] : undefined
      if (picked) {
        event.preventDefault()
        handlePickFacet(picked)
      }
    }
  }

  const activeOperators = selectedFacet ? getFacetOperators(selectedFacet) : []

  return (
    <PopoverAdapter
      open={open}
      onOpenChange={handleOpenChange}
      side="bottom"
      align="start"
      initialFocus={facetSearchRef}
      unstyled={unstyled}
      ariaLabel={labels.filterPopoverLabel}
      popupClassName={cx(!unstyled && 'kumi-filter-popover', classNames?.popover) || undefined}
      trigger={
        <button
          type="button"
          aria-label={labels.addFilterAriaLabel}
          data-slot="filter-bar-add-button"
          className={
            cx(!unstyled && 'kumi-filter-add-btn', classNames?.addFilterButton) || undefined
          }
        >
          <Plus size={13} aria-hidden="true" />
          <span>{labels.addFilter}</span>
        </button>
      }
    >
      <div className={cx(!unstyled && 'kumi-filter-popover-inner') || undefined}>
        {!selectedFacet ? (
          <>
            <div className={cx(!unstyled && 'kumi-filter-popover-search-wrap') || undefined}>
              <ListFilter
                size={13}
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-filter-popover-search-icon') || undefined}
              />
              <input
                ref={facetSearchRef}
                type="text"
                autoFocus
                role="combobox"
                aria-expanded={true}
                aria-controls={facetListId}
                aria-activedescendant={activeFacetOptionId}
                value={facetQuery}
                placeholder={labels.filterSearchPlaceholder}
                aria-label={labels.filterSearchPlaceholder}
                data-slot="filter-bar-popover-search"
                className={
                  cx(!unstyled && 'kumi-filter-popover-search', classNames?.popoverSearch) ||
                  undefined
                }
                onChange={(event) => {
                  setFacetQuery(event.target.value)
                  setActiveFacetIndex(0)
                }}
                onKeyDown={handleFacetSearchKeyDown}
              />
            </div>

            <div
              ref={facetListRef}
              id={facetListId}
              role="listbox"
              aria-label={labels.filterPopoverLabel}
              data-slot="filter-bar-popover-list"
              className={
                cx(!unstyled && 'kumi-filter-popover-list', classNames?.popoverList) || undefined
              }
            >
              {filteredFacets.length === 0 ? (
                <div className={cx(!unstyled && 'kumi-filter-popover-empty') || undefined}>
                  {labels.noMatches}
                </div>
              ) : (
                filteredFacets.map((facet, idx) => {
                  const isActive = idx === clampedFacetIndex
                  return (
                    <button
                      key={facet.id}
                      id={`${facetListId}-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      data-active={isActive ? '' : undefined}
                      data-slot="filter-bar-popover-item"
                      className={
                        cx(!unstyled && 'kumi-filter-popover-item', classNames?.popoverItem) ||
                        undefined
                      }
                      onMouseEnter={() => setActiveFacetIndex(idx)}
                      onClick={() => handlePickFacet(facet)}
                    >
                      {facet.icon ? (
                        <span
                          className={cx(!unstyled && 'kumi-filter-popover-item-icon') || undefined}
                          aria-hidden="true"
                        >
                          {facet.icon}
                        </span>
                      ) : null}
                      <span
                        className={cx(!unstyled && 'kumi-filter-popover-item-label') || undefined}
                      >
                        {facet.label}
                      </span>
                      <ChevronRight
                        size={13}
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-filter-popover-chevron') || undefined}
                      />
                    </button>
                  )
                })
              )}
            </div>
          </>
        ) : (
          <>
            <div className={cx(!unstyled && 'kumi-filter-popover-head') || undefined}>
              <button
                type="button"
                aria-label={labels.backToFacets}
                className={cx(!unstyled && 'kumi-filter-popover-back') || undefined}
                onClick={() => {
                  if (liveRuleId) {
                    onRemoveRule(liveRuleId)
                  }
                  setSelectedFacetId(null)
                  setOptionQuery('')
                  setDraftValues([])
                  setTextDraft('')
                  setLiveRuleId(null)
                  setActiveFacetIndex(0)
                }}
              >
                <ChevronLeft size={13.5} aria-hidden="true" />
              </button>
              <span className={cx(!unstyled && 'kumi-filter-popover-title') || undefined}>
                {selectedFacet.icon ? <span aria-hidden="true">{selectedFacet.icon}</span> : null}
                <span>{selectedFacet.label}</span>
              </span>
            </div>

            {activeOperators.length > 1 ? (
              <div
                role="radiogroup"
                aria-label={selectedFacet.label}
                className={cx(!unstyled && 'kumi-filter-operator-row') || undefined}
              >
                {activeOperators.map((op) => {
                  const selected = op === operator
                  return (
                    <button
                      key={op}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-active={selected ? '' : undefined}
                      className={cx(!unstyled && 'kumi-filter-operator-pill') || undefined}
                      onClick={() => handleOperatorChange(op)}
                    >
                      {labels.operators[op] ?? op}
                    </button>
                  )
                })}
              </div>
            ) : null}

            <FacetValueEditor
              facet={selectedFacet}
              selectedValues={draftValues}
              optionQuery={optionQuery}
              onOptionQueryChange={setOptionQuery}
              filteredOptions={filteredOptions}
              textDraft={textDraft}
              onTextDraftChange={setTextDraft}
              onToggleOption={handleToggleOption}
              onCommitText={handleCommitText}
              labels={labels}
              unstyled={unstyled}
              classNames={classNames}
            />

            {selectedFacet.kind === 'multi-select' ? (
              <div className={cx(!unstyled && 'kumi-filter-popover-footer') || undefined}>
                <button
                  type="button"
                  className={cx(!unstyled && 'kumi-filter-popover-done') || undefined}
                  onClick={() => handleOpenChange(false)}
                >
                  {labels.done}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </PopoverAdapter>
  )
}

interface FacetValueEditorProps {
  readonly facet: FilterFacet
  readonly selectedValues: readonly string[]
  readonly optionQuery: string
  readonly onOptionQueryChange: (query: string) => void
  readonly filteredOptions: readonly FilterFacetOption[]
  readonly textDraft: string
  readonly onTextDraftChange: (value: string) => void
  readonly onToggleOption: (value: string) => void
  readonly onCommitText: () => void
  readonly labels: FilterBarLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<FilterBarSlot, string>>
}

function findNextEnabledOptionIndex(
  options: readonly FilterFacetOption[],
  currentIdx: number,
  step: 1 | -1
): number {
  const len = options.length
  if (len === 0) return -1
  for (let offset = 1; offset <= len; offset += 1) {
    const candidate = (currentIdx + step * offset + len) % len
    if (!options[candidate]?.disabled) {
      return candidate
    }
  }
  return -1
}

function FacetValueEditor({
  facet,
  selectedValues,
  optionQuery,
  onOptionQueryChange,
  filteredOptions,
  textDraft,
  onTextDraftChange,
  onToggleOption,
  onCommitText,
  labels,
  unstyled,
  classNames
}: FacetValueEditorProps): ReactNode {
  const optionListId = useId()
  const optionSearchRef = useRef<HTMLInputElement | null>(null)
  const textInputRef = useRef<HTMLInputElement | null>(null)
  const optionListRef = useRef<HTMLDivElement | null>(null)
  const [activeOptionIndex, setActiveOptionIndex] = useState(0)

  const enabledIndices = useMemo(() => {
    const result: number[] = []
    for (let i = 0; i < filteredOptions.length; i += 1) {
      if (!filteredOptions[i]?.disabled) {
        result.push(i)
      }
    }
    return result
  }, [filteredOptions])

  const clampedOptionIndex = useMemo(() => {
    if (enabledIndices.length === 0) return -1
    if (
      activeOptionIndex >= 0 &&
      activeOptionIndex < filteredOptions.length &&
      !filteredOptions[activeOptionIndex]?.disabled
    ) {
      return activeOptionIndex
    }
    return enabledIndices[0] ?? -1
  }, [activeOptionIndex, enabledIndices, filteredOptions])

  useEffect(() => {
    setActiveOptionIndex(0)
  }, [facet.id, optionQuery])

  useEffect(() => {
    if (facet.kind === 'text') {
      textInputRef.current?.focus()
    } else if (facet.kind === 'select' || facet.kind === 'multi-select') {
      optionSearchRef.current?.focus()
    }
  }, [facet.id, facet.kind])

  useEffect(() => {
    if (clampedOptionIndex < 0) return
    const activeEl = optionListRef.current?.querySelector<HTMLElement>('[data-active]')
    activeEl?.scrollIntoView?.({ block: 'nearest' })
  }, [clampedOptionIndex])

  if (facet.kind === 'boolean') {
    const booleanOptions: readonly FilterFacetOption[] = [
      { value: 'true', label: facet.trueLabel ?? labels.trueLabel },
      { value: 'false', label: facet.falseLabel ?? labels.falseLabel }
    ]
    return (
      <div
        role="listbox"
        aria-label={facet.label}
        data-slot="filter-bar-popover-list"
        className={
          cx(!unstyled && 'kumi-filter-popover-list', classNames?.popoverList) || undefined
        }
      >
        {booleanOptions.map((option, idx) => {
          const isSelected = selectedValues.includes(option.value)
          return (
            <button
              key={option.value}
              type="button"
              autoFocus={idx === 0}
              role="option"
              aria-selected={isSelected}
              data-selected={isSelected ? '' : undefined}
              data-slot="filter-bar-popover-item"
              className={
                cx(!unstyled && 'kumi-filter-popover-item', classNames?.popoverItem) || undefined
              }
              onClick={() => onToggleOption(option.value)}
            >
              <span className={cx(!unstyled && 'kumi-filter-popover-item-label') || undefined}>
                {option.label}
              </span>
              {isSelected ? (
                <Check
                  size={13}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-filter-option-check') || undefined}
                />
              ) : null}
            </button>
          )
        })}
      </div>
    )
  }

  if (facet.kind === 'text') {
    return (
      <div className={cx(!unstyled && 'kumi-filter-text-editor') || undefined}>
        <input
          ref={textInputRef}
          type="text"
          autoFocus
          value={textDraft}
          placeholder={facet.placeholder ?? labels.textValuePlaceholder}
          aria-label={facet.label}
          data-slot="filter-bar-popover-search"
          className={
            cx(!unstyled && 'kumi-filter-text-input', classNames?.popoverSearch) || undefined
          }
          onChange={(event) => onTextDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              onCommitText()
            }
          }}
        />
        <button
          type="button"
          disabled={textDraft.trim().length === 0}
          className={cx(!unstyled && 'kumi-filter-popover-apply') || undefined}
          onClick={onCommitText}
        >
          {labels.apply}
        </button>
      </div>
    )
  }

  const isMulti = facet.kind === 'multi-select'
  const showOptionSearch = (facet.options?.length ?? 0) > 0
  const activeOptionId =
    clampedOptionIndex >= 0 ? `${optionListId}-opt-${clampedOptionIndex}` : undefined

  const handleOptionSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = findNextEnabledOptionIndex(
        filteredOptions,
        clampedOptionIndex < 0 ? -1 : clampedOptionIndex,
        1
      )
      if (next >= 0) setActiveOptionIndex(next)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      const prev = findNextEnabledOptionIndex(
        filteredOptions,
        clampedOptionIndex < 0 ? 0 : clampedOptionIndex,
        -1
      )
      if (prev >= 0) setActiveOptionIndex(prev)
      return
    }
    if (event.key === 'Enter') {
      const picked = clampedOptionIndex >= 0 ? filteredOptions[clampedOptionIndex] : undefined
      if (picked && !picked.disabled) {
        event.preventDefault()
        onToggleOption(picked.value)
      }
    }
  }

  return (
    <>
      {showOptionSearch ? (
        <div className={cx(!unstyled && 'kumi-filter-popover-search-wrap') || undefined}>
          <Search
            size={12.5}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-filter-popover-search-icon') || undefined}
          />
          <input
            ref={optionSearchRef}
            type="text"
            autoFocus
            role="combobox"
            aria-expanded={true}
            aria-controls={optionListId}
            aria-activedescendant={activeOptionId}
            value={optionQuery}
            placeholder={facet.placeholder ?? labels.valueSearchPlaceholder}
            aria-label={labels.valueSearchPlaceholder}
            data-slot="filter-bar-popover-search"
            className={
              cx(!unstyled && 'kumi-filter-popover-search', classNames?.popoverSearch) || undefined
            }
            onChange={(event) => onOptionQueryChange(event.target.value)}
            onKeyDown={handleOptionSearchKeyDown}
          />
        </div>
      ) : null}

      <div
        ref={optionListRef}
        id={optionListId}
        role="listbox"
        aria-label={facet.label}
        aria-multiselectable={isMulti || undefined}
        data-slot="filter-bar-popover-list"
        className={
          cx(!unstyled && 'kumi-filter-popover-list', classNames?.popoverList) || undefined
        }
      >
        {filteredOptions.length === 0 ? (
          <div className={cx(!unstyled && 'kumi-filter-popover-empty') || undefined}>
            {labels.noMatches}
          </div>
        ) : (
          filteredOptions.map((option, idx) => {
            const isSelected = selectedValues.includes(option.value)
            const isActive = idx === clampedOptionIndex
            return (
              <button
                key={option.value}
                id={`${optionListId}-opt-${idx}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={option.disabled}
                data-selected={isSelected ? '' : undefined}
                data-active={isActive ? '' : undefined}
                data-slot="filter-bar-popover-item"
                className={
                  cx(!unstyled && 'kumi-filter-popover-item', classNames?.popoverItem) || undefined
                }
                onMouseEnter={() => {
                  if (!option.disabled) setActiveOptionIndex(idx)
                }}
                onClick={() => onToggleOption(option.value)}
              >
                {isMulti ? (
                  <span
                    aria-hidden="true"
                    data-checked={isSelected ? '' : undefined}
                    className={cx(!unstyled && 'kumi-filter-option-box') || undefined}
                  >
                    {isSelected ? <Check size={10.5} strokeWidth={2.75} /> : null}
                  </span>
                ) : null}
                {option.color ? (
                  <span
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-filter-option-dot') || undefined}
                    style={{ backgroundColor: option.color }}
                  />
                ) : null}
                {option.icon ? (
                  <span
                    className={cx(!unstyled && 'kumi-filter-popover-item-icon') || undefined}
                    aria-hidden="true"
                  >
                    {option.icon}
                  </span>
                ) : null}
                <span className={cx(!unstyled && 'kumi-filter-popover-item-label') || undefined}>
                  {option.label}
                </span>
                {option.badge ? (
                  <span className={cx(!unstyled && 'kumi-filter-option-badge') || undefined}>
                    {option.badge}
                  </span>
                ) : null}
                {option.count !== undefined ? (
                  <span className={cx(!unstyled && 'kumi-filter-option-count') || undefined}>
                    {option.count}
                  </span>
                ) : null}
                {!isMulti && isSelected ? (
                  <Check
                    size={13}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-filter-option-check') || undefined}
                  />
                ) : null}
              </button>
            )
          })
        )}
      </div>
    </>
  )
}

function formatRuleValues(
  rule: FilterRule,
  facet: FilterFacet | undefined,
  labels: FilterBarLabels
): { readonly text: string; readonly color?: string } {
  if (rule.values.length === 0) {
    return { text: '…' }
  }

  if (facet?.kind === 'boolean') {
    const first = rule.values[0]
    return {
      text:
        first === 'true'
          ? (facet.trueLabel ?? labels.trueLabel)
          : (facet.falseLabel ?? labels.falseLabel)
    }
  }

  const optionsByValue = new Map<string, FilterFacetOption>()
  if (facet?.options) {
    for (const option of facet.options) {
      optionsByValue.set(option.value, option)
    }
  }

  const resolvedLabels = rule.values.map((val) => optionsByValue.get(val)?.label ?? val)
  const firstColor =
    rule.values.length === 1 ? optionsByValue.get(rule.values[0] ?? '')?.color : undefined

  if (resolvedLabels.length <= 2) {
    return { text: resolvedLabels.join(', '), color: firstColor }
  }
  const head = resolvedLabels.slice(0, 2).join(', ')
  return {
    text: `${head} ${labels.moreValues(resolvedLabels.length - 2)}`,
    color: firstColor
  }
}
