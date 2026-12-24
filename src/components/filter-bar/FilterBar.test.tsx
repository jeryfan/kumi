// Unit and interaction tests for @jeryfan/kumi/filter-bar covering applyFilterBarRules, facet popovers, chip editing, Backspace removal, sort, presets, view switcher, and contract invariants.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { FilterBar } from './FilterBar.js'
import { applyFilterBarRules, getFacetOperators, matchesFilterRule } from './filterUtils.js'
import type {
  FilterFacet,
  FilterPreset,
  FilterRule,
  FilterSortOption,
  FilterViewOption
} from './types.js'

interface SampleTask {
  readonly id: string
  readonly title: string
  readonly status: 'todo' | 'in-progress' | 'done'
  readonly priority: 'urgent' | 'high' | 'low'
  readonly tags: readonly string[]
  readonly blocked: boolean
  readonly points: number | null
  readonly updatedAt: Date
}

const SAMPLE_TASKS: readonly SampleTask[] = [
  {
    id: 't-1',
    title: 'Replace native selects with adapters',
    status: 'done',
    priority: 'urgent',
    tags: ['design-system', 'a11y'],
    blocked: false,
    points: 5,
    updatedAt: new Date('2026-12-20T10:00:00Z')
  },
  {
    id: 't-2',
    title: 'WebSocket realtime sync for workflow canvas',
    status: 'in-progress',
    priority: 'high',
    tags: ['workflow', 'realtime'],
    blocked: true,
    points: 8,
    updatedAt: new Date('2026-12-23T12:00:00Z')
  },
  {
    id: 't-3',
    title: 'Add SSRF guardrails to HTTP node',
    status: 'todo',
    priority: 'urgent',
    tags: ['security', 'backend'],
    blocked: false,
    points: 3,
    updatedAt: new Date('2026-12-21T08:30:00Z')
  },
  {
    id: 't-4',
    title: 'Benchmark gzipped bundle budgets',
    status: 'todo',
    priority: 'low',
    tags: ['perf'],
    blocked: false,
    points: null,
    updatedAt: new Date('2026-12-19T09:00:00Z')
  }
]

const SAMPLE_FACETS: readonly FilterFacet[] = [
  {
    id: 'status',
    label: 'Status',
    kind: 'select',
    options: [
      { value: 'todo', label: 'Todo', color: '#6366f1' },
      { value: 'in-progress', label: 'In Progress', color: '#3b82f6' },
      { value: 'done', label: 'Done', color: '#10b981' }
    ]
  },
  {
    id: 'tags',
    label: 'Labels',
    kind: 'multi-select',
    options: [
      { value: 'security', label: 'Security' },
      { value: 'workflow', label: 'Workflow' },
      { value: 'a11y', label: 'Accessibility' },
      { value: 'perf', label: 'Performance' }
    ]
  },
  {
    id: 'blocked',
    label: 'Blocked',
    kind: 'boolean',
    trueLabel: 'Yes',
    falseLabel: 'No'
  },
  {
    id: 'title',
    label: 'Title',
    kind: 'text',
    placeholder: 'Match title…'
  }
]

const SAMPLE_SORTS: readonly FilterSortOption[] = [
  { id: 'points', label: 'Points', defaultDirection: 'desc' },
  { id: 'title', label: 'Title', defaultDirection: 'asc' },
  { id: 'updatedAt', label: 'Updated', defaultDirection: 'desc' }
]

const SAMPLE_PRESETS: readonly FilterPreset[] = [
  {
    id: 'urgent-open',
    label: 'Blocked Work',
    rules: [{ id: 'p-1', facetId: 'blocked', operator: 'is', values: ['true'] }],
    searchQuery: 'sync',
    sort: { field: 'points', direction: 'desc' }
  },
  {
    id: 'todo-only',
    label: 'Todo Queue',
    rules: [{ id: 'p-2', facetId: 'status', operator: 'is', values: ['todo'] }],
    searchQuery: ''
  }
]

const SAMPLE_VIEWS: readonly FilterViewOption[] = [
  { id: 'board', label: 'Board' },
  { id: 'table', label: 'Table' },
  { id: 'timeline', label: 'Timeline', disabled: true }
]

afterEach(cleanup)

describe('applyFilterBarRules pure helpers', () => {
  const getters = {
    fields: {
      status: (t: SampleTask) => t.status,
      priority: (t: SampleTask) => t.priority,
      tags: (t: SampleTask) => t.tags,
      blocked: (t: SampleTask) => t.blocked,
      title: (t: SampleTask) => t.title
    },
    getSearchText: (t: SampleTask) => [t.title, t.status, t.priority, ...t.tags],
    getSortValue: (t: SampleTask, field: string) => {
      if (field === 'points') return t.points
      if (field === 'title') return t.title
      if (field === 'updatedAt') return t.updatedAt
      return undefined
    }
  }

  it('evaluates is, is-not, includes, excludes, contains, and boolean rules accurately', () => {
    expect(
      applyFilterBarRules(
        SAMPLE_TASKS,
        { rules: [{ id: 'r1', facetId: 'status', operator: 'is', values: ['todo'] }] },
        getters
      ).map((t) => t.id)
    ).toEqual(['t-3', 't-4'])

    expect(
      applyFilterBarRules(
        SAMPLE_TASKS,
        { rules: [{ id: 'r2', facetId: 'status', operator: 'is-not', values: ['done'] }] },
        getters
      ).map((t) => t.id)
    ).toEqual(['t-2', 't-3', 't-4'])

    expect(
      applyFilterBarRules(
        SAMPLE_TASKS,
        {
          rules: [{ id: 'r3', facetId: 'tags', operator: 'includes', values: ['security', 'a11y'] }]
        },
        getters
      ).map((t) => t.id)
    ).toEqual(['t-1', 't-3'])

    expect(
      applyFilterBarRules(
        SAMPLE_TASKS,
        {
          rules: [{ id: 'r4', facetId: 'tags', operator: 'excludes', values: ['perf', 'workflow'] }]
        },
        getters
      ).map((t) => t.id)
    ).toEqual(['t-1', 't-3'])

    expect(
      applyFilterBarRules(
        SAMPLE_TASKS,
        { rules: [{ id: 'r5', facetId: 'title', operator: 'contains', values: ['ssrf'] }] },
        getters
      ).map((t) => t.id)
    ).toEqual(['t-3'])

    expect(
      applyFilterBarRules(
        SAMPLE_TASKS,
        { rules: [{ id: 'r6', facetId: 'blocked', operator: 'is', values: ['true'] }] },
        getters
      ).map((t) => t.id)
    ).toEqual(['t-2'])

    // Empty values rule is treated as a no-op pass-through
    expect(
      matchesFilterRule(
        SAMPLE_TASKS[0] as SampleTask, // Why: SAMPLE_TASKS is a non-empty constant fixture tuple.
        { id: 'empty', facetId: 'status', operator: 'is', values: [] },
        getters
      )
    ).toBe(true)
  })

  it('combines multi-token search and sorting without mutating input, pushing null values last', () => {
    const searchMatched = applyFilterBarRules(
      SAMPLE_TASKS,
      { searchQuery: 'urgent security' },
      getters
    )
    expect(searchMatched.map((t) => t.id)).toEqual(['t-3'])

    const sortedDesc = applyFilterBarRules(
      SAMPLE_TASKS,
      { sort: { field: 'points', direction: 'desc' } },
      getters
    )
    expect(sortedDesc.map((t) => t.id)).toEqual(['t-2', 't-1', 't-3', 't-4'])

    const sortedAsc = applyFilterBarRules(
      SAMPLE_TASKS,
      { sort: { field: 'points', direction: 'asc' } },
      getters
    )
    expect(sortedAsc.map((t) => t.id)).toEqual(['t-3', 't-1', 't-2', 't-4'])

    const sortedDate = applyFilterBarRules(
      SAMPLE_TASKS,
      { sort: { field: 'updatedAt', direction: 'desc' } },
      getters
    )
    expect(sortedDate.map((t) => t.id)).toEqual(['t-2', 't-3', 't-1', 't-4'])

    // Input array order remains untouched
    expect(SAMPLE_TASKS.map((t) => t.id)).toEqual(['t-1', 't-2', 't-3', 't-4'])
  })

  it('returns default operators per facet kind and honors custom overrides', () => {
    expect(getFacetOperators(SAMPLE_FACETS[0] as FilterFacet)).toEqual(['is', 'is-not']) // Why: non-empty fixture.
    expect(
      getFacetOperators({ id: 'custom', label: 'Custom', kind: 'text', operators: ['is'] })
    ).toEqual(['is'])
  })
})

describe('FilterBar component', () => {
  it('adds select, multi-select, boolean, and text rules through + Filter popover', () => {
    const onRulesChange = vi.fn()
    render(<FilterBar facets={SAMPLE_FACETS} onRulesChange={onRulesChange} />)

    // 1. Add select rule via facet search
    fireEvent.click(screen.getByRole('button', { name: 'Add filter' }))
    const facetSearch = screen.getByPlaceholderText('Filter by field…')
    fireEvent.change(facetSearch, { target: { value: 'Status' } })
    fireEvent.click(screen.getByRole('option', { name: 'Status' }))
    fireEvent.click(screen.getByRole('option', { name: 'In Progress' }))

    expect(onRulesChange).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Edit Status filter' }).textContent).toContain(
      'In Progress'
    )

    // 2. Add multi-select rule and toggle two options
    fireEvent.click(screen.getByRole('button', { name: 'Add filter' }))
    fireEvent.click(screen.getByRole('option', { name: 'Labels' }))
    fireEvent.click(screen.getByRole('option', { name: 'Security' }))
    fireEvent.click(screen.getByRole('option', { name: 'Workflow' }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    expect(screen.getByRole('button', { name: 'Edit Labels filter' }).textContent).toContain(
      'Security, Workflow'
    )

    // 3. Add boolean rule
    fireEvent.click(screen.getByRole('button', { name: 'Add filter' }))
    fireEvent.click(screen.getByRole('option', { name: 'Blocked' }))
    fireEvent.click(screen.getByRole('option', { name: 'Yes' }))
    expect(screen.getByRole('button', { name: 'Edit Blocked filter' }).textContent).toContain('Yes')

    // 4. Add text rule via Enter key
    fireEvent.click(screen.getByRole('button', { name: 'Add filter' }))
    fireEvent.click(screen.getByRole('option', { name: 'Title' }))
    const textInput = screen.getByPlaceholderText('Match title…')
    fireEvent.change(textInput, { target: { value: 'canvas' } })
    fireEvent.keyDown(textInput, { key: 'Enter' })
    expect(screen.getByRole('button', { name: 'Edit Title filter' }).textContent).toContain(
      'canvas'
    )
  })

  it('edits active chip operator and value, removes via x button, and removes last chip via Backspace in empty search', () => {
    const initialRules: readonly FilterRule[] = [
      { id: 'r1', facetId: 'status', operator: 'is', values: ['todo'] },
      { id: 'r2', facetId: 'blocked', operator: 'is', values: ['true'] }
    ]
    const onRulesChange = vi.fn()
    render(
      <FilterBar facets={SAMPLE_FACETS} defaultRules={initialRules} onRulesChange={onRulesChange} />
    )

    // Edit first chip operator & value
    fireEvent.click(screen.getByRole('button', { name: 'Edit Status filter' }))
    fireEvent.click(screen.getByRole('radio', { name: 'is not' }))
    fireEvent.click(screen.getByRole('option', { name: 'Done' }))
    expect(screen.getByRole('button', { name: 'Edit Status filter' }).textContent).toContain(
      'is not'
    )
    expect(screen.getByRole('button', { name: 'Edit Status filter' }).textContent).toContain('Done')

    // Backspace in empty search removes last chip (Blocked)
    const searchbox = screen.getByRole('searchbox', { name: 'Search items' })
    fireEvent.keyDown(searchbox, { key: 'Backspace' })
    expect(screen.queryByRole('button', { name: 'Edit Blocked filter' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Edit Status filter' })).toBeTruthy()

    // Click x button removes remaining chip
    fireEvent.click(screen.getByRole('button', { name: 'Remove Status filter' }))
    expect(screen.queryByRole('button', { name: 'Edit Status filter' })).toBeNull()
  })

  it('handles inline search, clear button, Escape, and Clear all', () => {
    const onSearchQueryChange = vi.fn()
    const onClearAll = vi.fn()
    render(
      <FilterBar
        facets={SAMPLE_FACETS}
        defaultRules={[{ id: 'r1', facetId: 'status', operator: 'is', values: ['todo'] }]}
        onSearchQueryChange={onSearchQueryChange}
        onClearAll={onClearAll}
      />
    )

    const searchbox = screen.getByRole('searchbox')
    fireEvent.change(searchbox, { target: { value: 'guardrail' } })
    expect(onSearchQueryChange).toHaveBeenLastCalledWith('guardrail')

    // Clear search button resets query
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(onSearchQueryChange).toHaveBeenLastCalledWith('')

    // Escape clears non-empty search
    fireEvent.change(searchbox, { target: { value: 'sync' } })
    fireEvent.keyDown(searchbox, { key: 'Escape' })
    expect(onSearchQueryChange).toHaveBeenLastCalledWith('')

    // Clear all clears rules too
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(onClearAll).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Edit Status filter' })).toBeNull()
  })

  it('supports SelectAdapter sort selector, direction toggle, presets dropdown, and keyboard view switcher', () => {
    const onSortChange = vi.fn()
    const onApplyPreset = vi.fn()
    const onActiveViewChange = vi.fn()

    render(
      <KumiProvider>
        <FilterBar
          facets={SAMPLE_FACETS}
          sortOptions={SAMPLE_SORTS}
          defaultSort={{ field: 'points', direction: 'desc' }}
          onSortChange={onSortChange}
          presets={SAMPLE_PRESETS}
          onApplyPreset={onApplyPreset}
          views={SAMPLE_VIEWS}
          defaultActiveView="board"
          onActiveViewChange={onActiveViewChange}
          resultCount={3}
          totalCount={8}
        />
      </KumiProvider>
    )

    // Result count badge
    expect(screen.getByText('3 / 8')).toBeTruthy()

    // Toggle sort direction desc -> asc
    fireEvent.click(screen.getByRole('button', { name: 'Sort descending' }))
    expect(onSortChange).toHaveBeenLastCalledWith({ field: 'points', direction: 'asc' })

    // Open Presets dropdown and select a preset
    fireEvent.click(screen.getByRole('button', { name: 'Presets' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Blocked Work' }))
    expect(onApplyPreset).toHaveBeenCalledWith(SAMPLE_PRESETS[0])
    expect(screen.getByRole('button', { name: 'Edit Blocked filter' })).toBeTruthy()
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('sync') // Why: searchbox is rendered as <input type="text">.

    // Segmented view switcher click + ArrowRight skipping disabled Timeline view
    const viewGroup = screen.getByRole('radiogroup', { name: 'Switch view' })
    const boardBtn = within(viewGroup).getByRole('radio', { name: 'Board' })
    const tableBtn = within(viewGroup).getByRole('radio', { name: 'Table' })
    expect(boardBtn.getAttribute('aria-checked')).toBe('true')
    fireEvent.keyDown(boardBtn, { key: 'ArrowRight' })
    expect(onActiveViewChange).toHaveBeenLastCalledWith('table')
    expect(tableBtn.getAttribute('aria-checked')).toBe('true')
    // Pressing ArrowRight again skips disabled Timeline and wraps to Board
    fireEvent.keyDown(tableBtn, { key: 'ArrowRight' })
    expect(onActiveViewChange).toHaveBeenLastCalledWith('board')
  })

  it('honors AGENTS.md contract: standalone data-kumi-scope, unstyled, classNames, labels, ref, and zero native form controls', () => {
    const ref = createRef<HTMLDivElement>()
    const { container, rerender } = render(
      <FilterBar
        ref={ref}
        facets={SAMPLE_FACETS}
        sortOptions={SAMPLE_SORTS}
        views={SAMPLE_VIEWS}
        classNames={{ root: 'custom-root', addFilterButton: 'custom-add' }}
        labels={{ addFilter: 'Add Criteria', searchPlaceholder: 'Find tasks…' }}
        data-testid="fb"
      />
    )

    expect(ref.current).toBe(screen.getByTestId('fb'))
    expect(ref.current?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(ref.current?.className).toContain('kumi-filter-bar')
    expect(ref.current?.className).toContain('custom-root')
    expect(screen.getByText('Add Criteria').closest('button')?.className).toContain('custom-add')
    expect(screen.getByPlaceholderText('Find tasks…')).toBeTruthy()

    // Zero native select, checkbox, or range controls
    expect(container.querySelector('select')).toBeNull()
    expect(container.querySelector('input[type="checkbox"]')).toBeNull()
    expect(container.querySelector('input[type="range"]')).toBeNull()

    // Unstyled mode strips data-kumi-scope and default .kumi-* classes
    rerender(
      <FilterBar
        ref={ref}
        unstyled
        facets={SAMPLE_FACETS}
        classNames={{ root: 'headless-root' }}
        data-testid="fb"
      />
    )
    expect(ref.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(ref.current?.className).toBe('headless-root')
  })

  it('supports AddFilterPopover autoFocus + ArrowDown/ArrowUp/Enter keyboard nav, deduplicates single-select rules, cleans up multi-select on Back, and truncates chip value on inner span', () => {
    const onRulesChange = vi.fn()
    const { container } = render(
      <KumiProvider>
        <FilterBar facets={SAMPLE_FACETS} onRulesChange={onRulesChange} />
      </KumiProvider>
    )

    // Open + Filter popover -> search input auto-focuses, ArrowDown/Enter picks facet, ArrowDown/Enter picks value
    fireEvent.click(screen.getByRole('button', { name: 'Add filter' }))
    const facetSearch = screen.getByPlaceholderText('Filter by field…')
    expect(document.activeElement).toBe(facetSearch)

    // Initially Status (index 0) is active; ArrowDown -> Labels (1); ArrowUp -> Status (0); Enter picks Status
    fireEvent.keyDown(facetSearch, { key: 'ArrowDown' })
    fireEvent.keyDown(facetSearch, { key: 'ArrowUp' })
    fireEvent.keyDown(facetSearch, { key: 'Enter' })

    const valueSearch = screen.getByPlaceholderText('Search values…')
    expect(document.activeElement).toBe(valueSearch)
    // ArrowDown from Todo (0) -> In Progress (1), Enter selects In Progress
    fireEvent.keyDown(valueSearch, { key: 'ArrowDown' })
    fireEvent.keyDown(valueSearch, { key: 'Enter' })

    expect(container.querySelectorAll('[data-slot="filter-bar-chip"]')).toHaveLength(1)
    const valueTextSpan = container.querySelector('.kumi-filter-chip-value-text')
    expect(valueTextSpan?.textContent).toBe('In Progress')

    // Adding a second rule on the same single-select facet ('status') updates instead of duplicating
    fireEvent.click(screen.getByRole('button', { name: 'Add filter' }))
    fireEvent.click(screen.getByRole('option', { name: 'Status' }))
    fireEvent.click(screen.getByRole('option', { name: 'Done' }))

    const chipsAfterSecondSelect = container.querySelectorAll('[data-slot="filter-bar-chip"]')
    expect(chipsAfterSecondSelect).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Edit Status filter' }).textContent).toContain('Done')

    // Picking multi-select, selecting an option, then clicking Back cleans up the uncommitted live rule
    fireEvent.click(screen.getByRole('button', { name: 'Add filter' }))
    fireEvent.click(screen.getByRole('option', { name: 'Labels' }))
    fireEvent.click(screen.getByRole('option', { name: 'Security' }))
    expect(container.querySelectorAll('[data-slot="filter-bar-chip"]')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Back to fields' }))
    expect(container.querySelectorAll('[data-slot="filter-bar-chip"]')).toHaveLength(1)
  })
})
