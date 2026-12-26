// Unit and integration tests for @jeryfan/kumi/json-viewer (JsonViewer, jsonUtils, and jsonViewerPlugin).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { notebookViewerPlugin } from '../notebook/index.js'
import { createViewerRegistry, FileViewer } from '../viewer/index.js'
import { JsonViewer, jsonViewerPlugin } from './index.js'
import {
  formatJsonPathSegment,
  parseJsonTextSafe,
  searchJsonValue,
  serializeJsonSafely
} from './jsonUtils.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const SAMPLE_DATA = {
  name: '@jeryfan/kumi',
  version: '0.1.0',
  private: false,
  budgets: {
    kanbanGzipKb: 8.87,
    logViewerGzipKb: 9.2,
    zeroPeer: true
  },
  exports: {
    './kanban': {
      import: './dist/components/kanban/index.js',
      types: './dist/components/kanban/index.d.ts'
    }
  },
  domains: ['shell', 'viewers', 'editors', 'ai'],
  deprecated: null
}

describe('jsonUtils', () => {
  it('formats standard dot and bracket JSONPath segments cleanly', () => {
    expect(formatJsonPathSegment('$', 'budgets')).toBe('$.budgets')
    expect(formatJsonPathSegment('$.exports', './kanban')).toBe('$.exports["./kanban"]')
    expect(formatJsonPathSegment('$.domains', 2)).toBe('$.domains[2]')
  })

  it('safely parses valid JSON including UTF-8 BOM and reports invalid JSON cleanly', () => {
    expect(parseJsonTextSafe('{"ok":true}')).toEqual({ ok: true, value: { ok: true } })
    expect(parseJsonTextSafe('\uFEFF{"bom":1}')).toEqual({ ok: true, value: { bom: 1 } })
    const failed = parseJsonTextSafe('{bad')
    expect(failed.ok).toBe(false)
  })

  it('serializes top-level strings as valid JSON and handles DAG + cyclic objects even with sortKeys=true', () => {
    expect(serializeJsonSafely('hello')).toBe('"hello"')
    expect(serializeJsonSafely('')).toBe('""')

    const shared = { id: 1 }
    const dag = { first: shared, second: shared }
    expect(serializeJsonSafely(dag, true)).not.toContain('[Circular]')

    const cyclic: Record<string, unknown> = { b: 1 }
    cyclic.a = cyclic
    const serialized = serializeJsonSafely(cyclic, true)
    expect(serialized).toContain('"[Circular]"')
    expect(serialized).toContain('"b": 1')
  })

  it('searches keys and values without cascading false-positive matches to descendant paths', () => {
    const exportsHit = searchJsonValue(SAMPLE_DATA, 'exports', false, false)
    expect(exportsHit.matchedPaths).toEqual(['$.exports'])

    const dollarHit = searchJsonValue(SAMPLE_DATA, '$', false, false)
    expect(dollarHit.matchedPaths).toEqual([])

    const deepHit = searchJsonValue(SAMPLE_DATA, 'kanban/index.js', false, false)
    expect(deepHit.matchedPaths).toEqual(['$.exports["./kanban"].import'])
    expect(deepHit.revealPathSet.has('$')).toBe(true)
    expect(deepHit.revealPathSet.has('$.exports')).toBe(true)
    expect(deepHit.revealPathSet.has('$.exports["./kanban"]')).toBe(true)
  })
})

describe('JsonViewer', () => {
  it('renders interactive syntax-colored tree with aria-posinset/setsize, rootName, and standalone data-kumi-scope', () => {
    const ref = createRef<HTMLDivElement>()
    render(<JsonViewer ref={ref} value={SAMPLE_DATA} rootName="package.json" />)

    const region = screen.getByRole('region', { name: 'JSON explorer' })
    expect(ref.current).toBe(region)
    expect(region.getAttribute('data-kumi-scope')).toBe('')
    expect(region.getAttribute('data-kumi-density')).toBe('comfortable')
    expect(screen.getByText('package.json')).toBeTruthy()
    expect(screen.getByText('"@jeryfan/kumi"')).toBeTruthy()
    expect(screen.getByText('8.87')).toBeTruthy()
    expect(screen.getByText('null')).toBeTruthy()

    const nameRow = document.querySelector('[data-path="$.name"]')
    expect(nameRow?.getAttribute('aria-posinset')).toBe('1')
    expect(nameRow?.getAttribute('aria-setsize')).toBe('7')
  })

  it('supports keyboard tree navigation and keeps arrow keys working after clicking a chevron', () => {
    render(<JsonViewer value={SAMPLE_DATA} defaultExpandDepth={1} />)

    const rootItem = document.querySelector('[data-path="$"]') as HTMLDivElement | null // Why: narrowing Element to HTMLDivElement for focus/keyDown assertions.
    expect(rootItem).not.toBeNull()
    if (!rootItem) return

    rootItem.focus()
    fireEvent.keyDown(rootItem, { key: 'ArrowDown' })
    expect(document.activeElement?.getAttribute('data-path')).toBe('$.name')

    fireEvent.keyDown(document.activeElement as Element, { key: 'End' }) // Why: asserting keyboard End moves to last visible node.
    expect(document.activeElement?.getAttribute('data-path')).toBe('$.deprecated')

    fireEvent.keyDown(document.activeElement as Element, { key: 'Home' }) // Why: asserting keyboard Home returns to root node.
    expect(document.activeElement?.getAttribute('data-path')).toBe('$')

    // Clicking pointer chevron keeps focus on treeitem so ArrowDown still works immediately.
    const budgetsRow = document.querySelector('[data-path="$.budgets"]')
    const chevron = budgetsRow?.querySelector('.kumi-json-chevron-hit')
    expect(chevron).not.toBeNull()
    if (chevron) {
      fireEvent.click(chevron)
    }
    expect(document.activeElement?.getAttribute('data-path')).toBe('$.budgets')
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' }) // Why: confirming arrow navigation works right after chevron click.
    expect(document.activeElement?.getAttribute('data-path')).toBe('$.budgets.kanbanGzipKb')
  })

  it('auto-reveals search matches, advances Next match on first click, and supports Raw mode match nav', () => {
    render(<JsonViewer value={SAMPLE_DATA} defaultExpandDepth={1} />)

    expect(screen.queryByText('"./dist/components/kanban/index.js"')).toBeNull()

    const searchInput = screen.getByRole('searchbox', { name: 'Search keys or values…' })
    fireEvent.change(searchInput, { target: { value: 'kanban/index' } })

    const matchCountEl = document.querySelector('.kumi-json-match-count')
    expect(matchCountEl?.textContent).toBe('1 / 2')
    expect(document.querySelectorAll('mark.kumi-json-mark').length).toBeGreaterThan(0)

    // First click on Next match immediately advances 1 / 2 -> 2 / 2.
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(matchCountEl?.textContent).toBe('2 / 2')

    // Raw mode preserves match counter & Prev/Next stepping.
    fireEvent.click(screen.getByRole('button', { name: 'Raw' }))
    expect(document.querySelector('.kumi-json-match-count')?.textContent).toBe('1 / 2')
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(document.querySelector('.kumi-json-match-count')?.textContent).toBe('2 / 2')

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(document.activeElement).toBe(searchInput)
  })

  it('switches cleanly between Tree and Raw views, sorts keys, and toggles expand/collapse all', () => {
    render(<JsonViewer value={SAMPLE_DATA} defaultExpandDepth={1} />)

    fireEvent.click(screen.getByRole('button', { name: 'Sort keys alphabetically' }))
    const items = Array.from(document.querySelectorAll('[role="treeitem"]')).map((el) =>
      el.getAttribute('data-path')
    )
    expect(items[1]).toBe('$.budgets')

    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(document.querySelectorAll('[role="treeitem"]')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(document.querySelectorAll('[role="treeitem"]').length).toBeGreaterThan(10)

    fireEvent.click(screen.getByRole('button', { name: 'Raw' }))
    expect(document.querySelector('.kumi-json-raw')).not.toBeNull()
    expect(screen.getByText(/"kanbanGzipKb"/)).toBeTruthy()
  })

  it('makes selected row Copy Path and Copy Value keyboard-reachable and handles clipboard rejection honestly', async () => {
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error('denied'))
      .mockResolvedValueOnce(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })

    const onCopyPath = vi.fn()
    const onCopyValue = vi.fn()
    render(
      <JsonViewer
        value={SAMPLE_DATA}
        defaultExpandDepth={3}
        onCopyPath={onCopyPath}
        onCopyValue={onCopyValue}
      />
    )

    const targetItem = document.querySelector(
      '[role="treeitem"][data-path="$.exports[\\"./kanban\\"].import"]'
    ) as HTMLDivElement | null // Why: narrowing Element to HTMLDivElement for row selection/focus assertions.
    expect(targetItem).not.toBeNull()
    if (!targetItem) return

    // Copy buttons MUST NOT be nested inside role="treeitem" (prevents nested-interactive violation),
    // and every direct child of role="tree" MUST be a valid role="treeitem" or role="group" (prevents aria-required-children violation).
    expect(targetItem.querySelector('button')).toBeNull()
    const targetRow = targetItem.parentElement
    expect(targetRow?.getAttribute('role')).toBe('group')

    const tree = screen.getByRole('tree')
    expect(tree.children.length).toBeGreaterThan(0)
    for (const child of Array.from(tree.children)) {
      const role = child.getAttribute('role')
      expect(role === 'treeitem' || role === 'group').toBe(true)
    }

    fireEvent.click(targetItem)

    const copyPathBtn = targetRow?.querySelector('button[aria-label="Copy JSONPath"]') ?? null
    const copyValBtn = targetRow?.querySelector('button[aria-label="Copy value"]') ?? null
    expect(copyPathBtn?.getAttribute('tabindex')).toBe('0')
    expect(copyValBtn?.getAttribute('tabindex')).toBe('0')
    if (!copyPathBtn || !copyValBtn) return

    fireEvent.click(copyPathBtn)
    expect(onCopyPath).toHaveBeenCalledWith('$.exports["./kanban"].import')
    await Promise.resolve()
    expect(copyPathBtn.getAttribute('data-copied')).toBeNull()

    fireEvent.click(copyPathBtn)
    await waitFor(() => {
      expect(copyPathBtn.getAttribute('data-copied')).toBe('true')
    })

    fireEvent.click(copyValBtn)
    expect(onCopyValue).toHaveBeenCalledWith(
      '$.exports["./kanban"].import',
      './dist/components/kanban/index.js'
    )
  })

  it('exposes toolbar ARIA, sanitized DOM IDs, and expandNode/collapseNode chevron titles', () => {
    render(
      <JsonViewer
        value={SAMPLE_DATA}
        defaultExpandDepth={1}
        labels={{
          toolbarLabel: 'Custom JSON controls',
          expandNode: (name) => `Open ${name}`,
          collapseNode: (name) => `Close ${name}`
        }}
      />
    )

    expect(screen.getByRole('toolbar', { name: 'Custom JSON controls' })).toBeTruthy()
    const rootItem = document.querySelector('[role="treeitem"][data-path="$"]')
    const labelledBy = rootItem?.getAttribute('aria-labelledby') ?? ''
    expect(labelledBy).toMatch(/^[a-zA-Z0-9_-]+$/)
    expect(document.getElementById(labelledBy)).not.toBeNull()

    const budgetsChevron = document.querySelector('[data-path="$.budgets"] .kumi-json-chevron-hit')
    expect(budgetsChevron?.getAttribute('title')).toBe('Open budgets')
    if (budgetsChevron) fireEvent.click(budgetsChevron)
    expect(budgetsChevron?.getAttribute('title')).toBe('Close budgets')
  })

  it('renders controlled syntax error state with disabled Tree/Raw toggles for invalid rawText JSON', () => {
    render(<JsonViewer rawText='{"broken": }' />)

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Invalid JSON syntax')
    expect((screen.getByRole('button', { name: 'Tree' }) as HTMLButtonElement).disabled).toBe(true) // Why: asserting Tree button is disabled on invalid JSON.
    expect((screen.getByRole('button', { name: 'Raw' }) as HTMLButtonElement).disabled).toBe(true) // Why: asserting Raw button is disabled on invalid JSON.
  })

  it('integrates with FileViewer unified toolbar, supports +json MIMEs, wires plugin labels, and yields to notebookViewerPlugin for .ipynb', () => {
    const registry = createViewerRegistry()
      .use(notebookViewerPlugin())
      .use(
        jsonViewerPlugin({
          labels: {
            rawViewAction: 'Inspect raw',
            expandAll: 'Unfold all',
            collapseAll: 'Fold all',
            sortKeys: 'Alphabetize',
            copyJson: 'Clone JSON'
          }
        })
      )

    const { rerender } = render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'error.json',
          extension: 'json',
          mimeType: 'application/problem+json',
          source: { kind: 'text', text: JSON.stringify(SAMPLE_DATA, null, 2) }
        }}
      />
    )

    expect(screen.getByRole('tree', { name: 'error.json' })).toBeTruthy()
    // Embedded JsonViewer uses FileViewer's single toolbar (no duplicate .kumi-json-toolbar).
    expect(document.querySelector('.kumi-json-toolbar')).toBeNull()
    expect(screen.getByRole('button', { name: 'Inspect raw' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Unfold all' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Fold all' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Alphabetize' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Clone JSON' })).toBeTruthy()

    // A .ipynb served with application/json still resolves to notebookViewerPlugin (priority 20 > 15).
    rerender(
      <FileViewer
        registry={registry}
        resource={{
          name: 'analysis.ipynb',
          extension: 'ipynb',
          mimeType: 'application/json',
          source: {
            kind: 'text',
            text: JSON.stringify({
              nbformat: 4,
              nbformat_minor: 5,
              metadata: {},
              cells: [{ cell_type: 'markdown', source: ['# Notebook OK'] }]
            })
          }
        }}
      />
    )
    expect(screen.queryByRole('tree', { name: 'analysis.ipynb' })).toBeNull()
  })

  it('reports 1-based FileViewer Find match index so Next immediately advances 1 / 2 -> 2 / 2', () => {
    const registry = createViewerRegistry().use(jsonViewerPlugin())
    render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'package.json',
          extension: 'json',
          mimeType: 'application/json',
          source: { kind: 'text', text: JSON.stringify(SAMPLE_DATA, null, 2) }
        }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Find in document' }))
    const findInput = screen.getByRole('searchbox', { name: 'Find...' })
    fireEvent.change(findInput, { target: { value: 'kanban/index' } })

    const countEl = document.querySelector('[data-slot="find-count"]')
    expect(countEl?.textContent).toBe('1 / 2')

    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(countEl?.textContent).toBe('2 / 2')

    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(countEl?.textContent).toBe('1 / 2')
  })

  it('supports unstyled mode, custom classNames, RTL inheritance, and live KumiProvider density', () => {
    const { rerender } = render(
      <KumiProvider density="compact">
        <JsonViewer value={SAMPLE_DATA} unstyled classNames={{ root: 'custom-json' }} />
      </KumiProvider>
    )

    const region = screen.getByRole('region', { name: 'JSON explorer' })
    expect(region.className).toBe('custom-json')
    expect(region.getAttribute('data-kumi-scope')).toBeNull()
    expect(region.getAttribute('data-kumi-density')).toBe('compact')
    // Must NOT forcibly stamp dir="ltr" when KumiProvider is default LTR so host <html dir="rtl"> works.
    expect(region.getAttribute('dir')).toBeNull()

    rerender(
      <KumiProvider density="comfortable" dir="rtl">
        <JsonViewer value={SAMPLE_DATA} />
      </KumiProvider>
    )
    expect(region.getAttribute('data-kumi-density')).toBe('comfortable')
    expect(region.getAttribute('dir')).toBe('rtl')
    expect(region.classList.contains('kumi-json')).toBe(true)
  })

  it('survives 300+ deep nesting and 30-level shared-reference DAGs without RangeError or hangs (P0-3)', () => {
    // 350-level nested object must not overflow call stack across expansion, search, flatten, or serialization.
    let deep: Record<string, unknown> = { leaf: 'bottom' }
    for (let i = 0; i < 350; i += 1) {
      deep = { child: deep }
    }

    const startDeep = performance.now()
    const serializedDeep = serializeJsonSafely(deep)
    expect(serializedDeep).toContain('[Max Depth]')
    const deepSearch = searchJsonValue(deep, 'bottom', false, false)
    expect(deepSearch.matchedPaths).toEqual([])
    const { unmount } = render(<JsonViewer value={deep} defaultExpandDepth={500} />)
    expect(screen.getByRole('tree')).toBeTruthy()
    expect(performance.now() - startDeep).toBeLessThan(2000)
    unmount()

    // 30-level binary shared-reference DAG has 2^30 (~1e9) logical paths; traversal budgets must terminate swiftly.
    let dag: Record<string, unknown> = { leaf: 'needle' }
    for (let i = 0; i < 30; i += 1) {
      dag = { left: dag, right: dag }
    }

    const startDag = performance.now()
    const dagSearch = searchJsonValue(dag, 'nonexistent-sentinel', false, false)
    expect(dagSearch.matchedPaths).toEqual([])
    const dagSerialized = serializeJsonSafely(dag)
    expect(dagSerialized).toContain('[Truncated]')
    render(<JsonViewer value={dag} defaultExpandDepth={40} maxNodes={200} />)
    expect(screen.getByRole('tree')).toBeTruthy()
    expect(performance.now() - startDag).toBeLessThan(2000)
  })

  it('preserves own "__proto__" keys in serialization and Raw view (P0-3)', () => {
    const rawWithProto = '{"__proto__":{"role":"admin"},"safe":1}'
    const parsed: unknown = JSON.parse(rawWithProto)

    const serialized = serializeJsonSafely(parsed)
    expect(serialized).toContain('"__proto__"')
    expect(serialized).toContain('"role": "admin"')

    render(<JsonViewer rawText={rawWithProto} defaultViewMode="raw" />)
    const rawPre = document.querySelector('.kumi-json-raw')
    expect(rawPre?.textContent).toContain('"__proto__"')
    expect(rawPre?.textContent).toContain('"role": "admin"')
  })

  it('does not falsely un-collapse $.a when stepping search match onto sibling $.ab (P1-5)', () => {
    const data = {
      a: { target: 'match-in-a' },
      ab: { target: 'match-in-ab' }
    }
    render(<JsonViewer value={data} defaultExpandDepth={2} defaultSearchQuery="match-in-" />)

    // Both $.a and $.ab are auto-revealed initially. Collapse $.a manually.
    const aChevron = document.querySelector('[data-path="$.a"] .kumi-json-chevron-hit')
    expect(aChevron).not.toBeNull()
    if (aChevron) {
      fireEvent.click(aChevron)
    }
    expect(document.querySelector('[data-path="$.a"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('[data-path="$.a.target"]')).toBeNull()

    // Step Next match from $.a.target (index 0) to $.ab.target (index 1).
    // $.ab starts with "$.a" as a string, so prefix matching must NOT falsely un-collapse $.a!
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(document.querySelector('[data-path="$.a"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('[data-path="$.a.target"]')).toBeNull()
    expect(document.querySelector('[data-path="$.ab.target"]')).not.toBeNull()
  })

  it('sets initialStatus="loading" and parses valid JSON only once in jsonViewerPlugin (P1-5)', () => {
    const plugin = jsonViewerPlugin()
    expect(plugin.initialStatus).toBe('loading')

    const parseSpy = vi.spyOn(JSON, 'parse')
    const registry = createViewerRegistry().use(plugin)
    render(
      <FileViewer
        registry={registry}
        resource={{
          name: 'single-parse.json',
          extension: 'json',
          mimeType: 'application/json',
          source: { kind: 'text', text: '{"alpha":1,"beta":[2,3]}' }
        }}
      />
    )

    expect(screen.getByRole('tree', { name: 'single-parse.json' })).toBeTruthy()
    expect(parseSpy).toHaveBeenCalledTimes(1)
  })

  it('honors controlled expandedPaths, searchQuery, viewMode, caseSensitive, sortKeys, activeMatchIndex, and defaultActiveMatchIndex', () => {
    const onExpandedPathsChange = vi.fn()
    const onSearchQueryChange = vi.fn()
    const onViewModeChange = vi.fn()
    const onCaseSensitiveChange = vi.fn()
    const onSortKeysChange = vi.fn()
    const onActiveMatchIndexChange = vi.fn()

    const { rerender } = render(
      <JsonViewer
        value={SAMPLE_DATA}
        expandedPaths={['$']}
        onExpandedPathsChange={onExpandedPathsChange}
        searchQuery="kanban/index"
        onSearchQueryChange={onSearchQueryChange}
        viewMode="tree"
        onViewModeChange={onViewModeChange}
        caseSensitive={false}
        onCaseSensitiveChange={onCaseSensitiveChange}
        sortKeys={false}
        onSortKeysChange={onSortKeysChange}
        activeMatchIndex={1}
        onActiveMatchIndexChange={onActiveMatchIndexChange}
      />
    )

    // Controlled activeMatchIndex=1 renders 2 / 2 immediately.
    expect(document.querySelector('.kumi-json-match-count')?.textContent).toBe('2 / 2')

    // Controlled viewMode="tree" stays in tree mode until parent updates it.
    fireEvent.click(screen.getByRole('button', { name: 'Raw' }))
    expect(onViewModeChange).toHaveBeenCalledWith('raw')
    expect(document.querySelector('[data-slot="tree"]')).not.toBeNull()

    // Controlled searchQuery fires callback without mutating input value.
    const searchInput = screen.getByRole('searchbox', { name: 'Search keys or values…' })
    fireEvent.change(searchInput, { target: { value: 'budgets' } })
    expect(onSearchQueryChange).toHaveBeenCalledWith('budgets')
    expect((searchInput as HTMLInputElement).value).toBe('kanban/index') // Why: narrowing searchbox to HTMLInputElement to assert controlled value.

    // Controlled caseSensitive, sortKeys, activeMatchIndex, and expandedPaths fire callbacks cleanly.
    fireEvent.click(screen.getByRole('button', { name: 'Match case' }))
    expect(onCaseSensitiveChange).toHaveBeenCalledWith(true)

    fireEvent.click(screen.getByRole('button', { name: 'Sort keys alphabetically' }))
    expect(onSortKeysChange).toHaveBeenCalledWith(true)

    fireEvent.click(screen.getByRole('button', { name: 'Next match' }))
    expect(onActiveMatchIndexChange).toHaveBeenCalledWith(0)

    const budgetsChevron = document.querySelector('[data-path="$.budgets"] .kumi-json-chevron-hit')
    expect(budgetsChevron).not.toBeNull()
    if (budgetsChevron) fireEvent.click(budgetsChevron)
    expect(onExpandedPathsChange).toHaveBeenCalledWith(['$', '$.budgets'])

    // Parent switches to controlled raw mode and activeMatchIndex=0.
    rerender(
      <JsonViewer
        value={SAMPLE_DATA}
        expandedPaths={['$', '$.budgets']}
        onExpandedPathsChange={onExpandedPathsChange}
        searchQuery="kanban/index"
        onSearchQueryChange={onSearchQueryChange}
        viewMode="raw"
        onViewModeChange={onViewModeChange}
        caseSensitive={true}
        onCaseSensitiveChange={onCaseSensitiveChange}
        sortKeys={true}
        onSortKeysChange={onSortKeysChange}
        activeMatchIndex={0}
        onActiveMatchIndexChange={onActiveMatchIndexChange}
      />
    )
    expect(document.querySelector('[data-slot="raw"]')).not.toBeNull()
    expect(document.querySelector('.kumi-json-match-count')?.textContent).toBe('1 / 2')

    // Uncontrolled defaultActiveMatchIndex initializes match pointer to index 1 (2 / 2).
    cleanup()
    render(
      <JsonViewer
        value={SAMPLE_DATA}
        defaultSearchQuery="kanban/index"
        defaultActiveMatchIndex={1}
      />
    )
    expect(document.querySelector('.kumi-json-match-count')?.textContent).toBe('2 / 2')
  })

  it('supports full ArrowDown, ArrowUp, ArrowRight, and ArrowLeft WAI-ARIA tree keyboard navigation', () => {
    render(<JsonViewer value={SAMPLE_DATA} defaultExpandDepth={1} />)

    const rootItem = document.querySelector(
      '[role="treeitem"][data-path="$"]'
    ) as HTMLDivElement | null // Why: narrowing root treeitem for focus/keyboard navigation assertions.
    expect(rootItem).not.toBeNull()
    if (!rootItem) return

    rootItem.focus()
    // Move down to $.name, $.version, $.private, $.budgets (collapsed object).
    fireEvent.keyDown(rootItem, { key: 'ArrowDown' })
    expect(document.activeElement?.getAttribute('data-path')).toBe('$.name')
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowUp' }) // Why: asserting ArrowUp returns focus to parent/previous item.
    expect(document.activeElement?.getAttribute('data-path')).toBe('$')

    // Navigate to $.budgets (collapsed).
    for (let i = 0; i < 4; i += 1) {
      fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' }) // Why: advancing focus to $.budgets treeitem.
    }
    expect(document.activeElement?.getAttribute('data-path')).toBe('$.budgets')
    expect(document.activeElement?.getAttribute('aria-expanded')).toBe('false')

    // ArrowRight on collapsed node expands it; second ArrowRight moves to first child.
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' }) // Why: expanding $.budgets via ArrowRight.
    expect(document.activeElement?.getAttribute('data-path')).toBe('$.budgets')
    expect(document.activeElement?.getAttribute('aria-expanded')).toBe('true')

    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' }) // Why: entering first child via ArrowRight on expanded node.
    expect(document.activeElement?.getAttribute('data-path')).toBe('$.budgets.kanbanGzipKb')

    // ArrowLeft on leaf moves back to parent $.budgets; second ArrowLeft collapses $.budgets.
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowLeft' }) // Why: moving from leaf to parent via ArrowLeft.
    expect(document.activeElement?.getAttribute('data-path')).toBe('$.budgets')
    expect(document.activeElement?.getAttribute('aria-expanded')).toBe('true')

    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowLeft' }) // Why: collapsing expanded parent via ArrowLeft.
    expect(document.activeElement?.getAttribute('data-path')).toBe('$.budgets')
    expect(document.activeElement?.getAttribute('aria-expanded')).toBe('false')
  })

  it('emits 1:1 kebab-case data-slot attributes matching every JsonViewerSlot classNames key', () => {
    const slots = {
      root: 'slot-root',
      toolbar: 'slot-toolbar',
      searchInput: 'slot-search-input',
      tree: 'slot-tree',
      row: 'slot-row',
      raw: 'slot-raw',
      error: 'slot-error'
    } as const

    const { container, rerender } = render(<JsonViewer value={SAMPLE_DATA} classNames={slots} />)
    expect(container.querySelector('[data-slot="root"]')?.classList.contains('slot-root')).toBe(
      true
    )
    expect(
      container.querySelector('[data-slot="toolbar"]')?.classList.contains('slot-toolbar')
    ).toBe(true)
    expect(
      container.querySelector('[data-slot="search-input"]')?.classList.contains('slot-search-input')
    ).toBe(true)
    expect(container.querySelector('[data-slot="tree"]')?.classList.contains('slot-tree')).toBe(
      true
    )
    expect(container.querySelector('[data-slot="row"]')?.classList.contains('slot-row')).toBe(true)

    rerender(<JsonViewer value={SAMPLE_DATA} viewMode="raw" classNames={slots} />)
    expect(container.querySelector('[data-slot="raw"]')?.classList.contains('slot-raw')).toBe(true)

    rerender(<JsonViewer rawText="{invalid" classNames={slots} />)
    expect(container.querySelector('[data-slot="error"]')?.classList.contains('slot-error')).toBe(
      true
    )
  })

  it('renders cleanly during SSR renderToString without DOM globals', () => {
    const html = renderToString(
      <JsonViewer value={SAMPLE_DATA} rootName="package.json" defaultExpandDepth={2} />
    )
    expect(html).toContain('data-slot="root"')
    expect(html).toContain('data-kumi-scope=""')
    expect(html).toContain('data-slot="tree"')
    expect(html).toContain('@jeryfan/kumi')
  })
})
