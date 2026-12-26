// Unit and interaction tests for TraceViewer (@jeryfan/kumi/trace-viewer).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { DEFAULT_TRACE_LABELS, TraceViewer } from './index.js'
import {
  buildTraceTree,
  computeMergedChildDuration,
  computeRulerTicks,
  formatAttributeValue,
  formatTraceCost,
  formatTraceDuration,
  formatTraceTokens,
  serializeTracePayload,
  type NormalizedSpanNode
} from './traceUtils.js'
import type { TraceSpan } from './types.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const SAMPLE_SPANS: readonly TraceSpan[] = [
  {
    id: 'root',
    name: 'agent.run',
    service: 'kumi-agent',
    kind: 'agent',
    status: 'ok',
    startMs: 1000,
    durationMs: 1200,
    attributes: { env: 'prod', model: 'claude-sonnet-4' }
  },
  {
    id: 'retrieve',
    parentId: 'root',
    name: 'context.retrieve',
    service: 'vector-db',
    kind: 'retrieval',
    status: 'ok',
    startMs: 1020,
    durationMs: 180,
    input: { query: 'data-kumi-portal-host', topK: 5 },
    output: { hits: 4 },
    events: [
      {
        name: 'index.warm_hit',
        timestampMs: 1060,
        level: 'info',
        attributes: { shard: 'us-west-2a' }
      },
      {
        name: 'cache.fallback',
        timestampMs: 1120,
        level: 'warn'
      }
    ]
  },
  {
    id: 'tool-search',
    parentId: 'root',
    name: 'tool.search_workspace',
    service: 'workspace-fs',
    kind: 'tool',
    status: 'running',
    startMs: 1210,
    durationMs: 90,
    attributes: { matches: 4 }
  },
  {
    id: 'tool-fail',
    parentId: 'root',
    name: 'tool.fetch_cache',
    service: 'redis',
    kind: 'db',
    status: 'error',
    startMs: 1240,
    durationMs: 65,
    errorMessage: 'ECONNREFUSED 127.0.0.1:6379'
  },
  {
    id: 'llm-synth',
    parentId: 'root',
    name: 'llm.synthesize',
    service: 'anthropic',
    kind: 'llm',
    status: 'ok',
    startMs: 1320,
    durationMs: 880,
    tokens: { input: 1420, output: 380, total: 1800 },
    costUsd: 0.0155,
    input: { promptTokens: 1420 },
    output: { finishReason: 'stop' }
  }
]

const NESTED_SPANS: readonly TraceSpan[] = [
  { id: 'r1', name: 'pipeline.root', startMs: 0, durationMs: 500 },
  { id: 'c1', parentId: 'r1', name: 'stage.fetch', startMs: 10, durationMs: 200 },
  { id: 'g1', parentId: 'c1', name: 'http.get', startMs: 20, durationMs: 120 },
  { id: 'c2', parentId: 'r1', name: 'stage.parse', startMs: 220, durationMs: 260 }
]

describe('traceUtils', () => {
  it('computes merged self-time, tokens, micro-cost, overlapping critical path, and never loops on 0ms/cyclic spans', () => {
    const metrics = buildTraceTree(SAMPLE_SPANS, 500)
    expect(metrics.totalDurationMs).toBe(1200)
    expect(metrics.totalTokens).toBe(1800)
    expect(metrics.errorCount).toBe(1)
    expect(metrics.slowCount).toBe(2)
    expect(formatTraceCost(metrics.totalCostUsd)).toBe('$0.0155')
    expect(metrics.criticalPathIds.has('root')).toBe(true)
    expect(metrics.criticalPathIds.has('llm-synth')).toBe(true)

    const rootNode = metrics.nodeById.get('root')
    expect(rootNode?.selfTimeMs).toBe(45)

    // Simultaneous 0ms/1ms siblings MUST terminate cleanly (regression guard for infinite loop)
    const zeroDur = buildTraceTree(
      [
        { id: 'r', name: 'root', startMs: 0, durationMs: 100 },
        { id: 'z1', parentId: 'r', name: 'zero-1', startMs: 10, durationMs: 0 },
        { id: 'z2', parentId: 'r', name: 'zero-2', startMs: 10, durationMs: 1 }
      ],
      500
    )
    expect(zeroDur.criticalPathIds.has('r')).toBe(true)

    // Pipelined overlapping siblings remain on critical path
    const pipelined = buildTraceTree(
      [
        { id: 'r', name: 'root', startMs: 0, durationMs: 1000 },
        { id: 'a', parentId: 'r', name: 'stage-a', startMs: 0, durationMs: 520 },
        { id: 'b', parentId: 'r', name: 'stage-b', startMs: 500, durationMs: 500 }
      ],
      500
    )
    expect(pipelined.criticalPathIds.has('a')).toBe(true)
    expect(pipelined.criticalPathIds.has('b')).toBe(true)

    // Cyclic parents preserve innocent descendant under cycle node without infinite recursion
    const cyclic = buildTraceTree(
      [
        { id: 'a', parentId: 'b', name: 'A', startMs: 0, durationMs: 10 },
        { id: 'b', parentId: 'a', name: 'B', startMs: 5, durationMs: 10 },
        { id: 'c', parentId: 'a', name: 'C', startMs: 6, durationMs: 3 }
      ],
      500
    )
    expect(cyclic.allIds.length).toBe(3)
    expect(cyclic.nodeById.get('c')?.parentId).toBe('a')
  })

  it('safely serializes circular objects and BigInt payloads and formats attributes', () => {
    const cyclic: Record<string, unknown> = { count: 9007199254740993n, ok: true }
    cyclic.self = cyclic

    const serialized = serializeTracePayload(cyclic)
    expect(serialized).toContain('"9007199254740993"')
    expect(serialized).toContain('"[Circular]"')
    expect(serializeTracePayload('plain text')).toBe('plain text')

    expect(formatAttributeValue(null)).toBe('null')
    expect(formatAttributeValue(undefined)).toBe('—')
    expect(formatAttributeValue(42)).toBe('42')
    expect(formatAttributeValue(cyclic)).toBe('[object Object]')
  })

  it('formats durations, tokens, costs, and zero-duration ruler ticks cleanly', () => {
    expect(formatTraceDuration(0)).toBe('0ms')
    expect(formatTraceDuration(0.4)).toBe('0.4ms')
    expect(formatTraceDuration(420)).toBe('420ms')
    expect(formatTraceDuration(2450)).toBe('2.45s')
    expect(formatTraceDuration(75_500)).toBe('1m 15.5s')
    expect(formatTraceTokens(60)).toBe('60')
    expect(formatTraceTokens(1800)).toBe('1,800')
    expect(formatTraceCost(0.25)).toBe('$0.25')
    expect(formatTraceCost(0.0042)).toBe('$0.0042')
    expect(computeRulerTicks(0, 0, 4, 0)).toEqual([
      { pct: 0, label: '0ms' },
      { pct: 100, label: '0ms' }
    ])
  })
})

describe('TraceViewer', () => {
  it('renders standalone with toolbar/filter ARIA, tok unit, 4-decimal cost, and detail tab keyboard nav', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} />)

    const region = screen.getByRole('region', { name: 'Execution trace viewer' })
    expect(region.getAttribute('data-kumi-scope')).toBe('')
    expect(screen.getByRole('toolbar', { name: 'Trace viewer controls' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Filter spans by status' })).toBeTruthy()
    expect(screen.getByText('5 spans')).toBeTruthy()
    expect(screen.getByText('1 error')).toBeTruthy()
    expect(screen.getByText('1,800 tok')).toBeTruthy()
    expect(screen.getByText('$0.0155')).toBeTruthy()

    const retrieveRow = screen.getByText('context.retrieve').closest('[role="row"]')
    expect(retrieveRow).toBeTruthy()
    if (retrieveRow) fireEvent.click(retrieveRow)

    const overviewTab = screen.getByRole('tab', { name: 'Overview' })
    const ioTab = screen.getByRole('tab', { name: 'Input / Output' })
    expect(overviewTab.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tabpanel')).toBeTruthy()

    // ArrowRight on tablist moves to Input / Output tab
    overviewTab.focus()
    fireEvent.keyDown(overviewTab, { key: 'ArrowRight' })
    expect(ioTab.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText(/"topK": 5/)).toBeTruthy()

    // Escape inside detail panel closes it and returns focus to row
    fireEvent.keyDown(ioTab, { key: 'Escape' })
    expect(screen.queryByRole('tabpanel')).toBeNull()
    expect(document.activeElement).toBe(retrieveRow)
  })

  it('displays tok unit for small summary token counts (e.g. 60 tok)', () => {
    render(
      <TraceViewer
        spans={[
          {
            id: 'small-llm',
            name: 'llm.tiny',
            kind: 'llm',
            startMs: 0,
            durationMs: 50,
            tokens: { input: 40, output: 20 }
          }
        ]}
      />
    )

    expect(screen.getByText('60 tok')).toBeTruthy()
  })

  it('filters cleanly, allows collapsing while filtered without corrupting base expanded state, and recovers focus on close', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} defaultSelectedSpanId="tool-search" />)

    // Verify running status renders distinct running pill with semantic role="status" and animated spinner
    const runningStatus = screen.getByRole('status', { name: 'Status: running' })
    expect(runningStatus.getAttribute('data-status')).toBe('running')
    expect(runningStatus.querySelector('.kumi-trace-spinner')).not.toBeNull()

    // Filter to Errors -> tool-search is hidden, root is dimmed contextOnly
    fireEvent.click(screen.getByRole('button', { name: /Errors/ }))
    expect(screen.getByText('tool.fetch_cache')).toBeTruthy()
    const rootRow = screen.getByText('agent.run').closest('[role="row"]')
    expect(rootRow?.getAttribute('data-context-only')).toBe('true')

    // Closing detail drawer when selected span is filtered out still lands focus inside viewer (not body)
    fireEvent.click(screen.getByRole('button', { name: 'Close span details' }))
    expect(document.activeElement).not.toBe(document.body)

    // Collapsing root while filtered works and does not persist after clearing filter
    fireEvent.click(screen.getByRole('button', { name: 'Collapse agent.run' }))
    expect(screen.queryByText('tool.fetch_cache')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByText('llm.synthesize')).toBeTruthy()
  })

  it('supports keyboard TreeGrid navigation (ArrowDown/Up/Home/End/Enter/Space/Escape)', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} />)

    const rows = Array.from(document.querySelectorAll<HTMLDivElement>('[data-span-id]'))
    expect(rows).toHaveLength(5)
    const firstRow = rows[0]
    expect(firstRow).toBeDefined()
    if (!firstRow) return

    firstRow.focus()
    fireEvent.keyDown(firstRow, { key: 'ArrowDown' })
    expect(document.activeElement?.getAttribute('data-span-id')).toBe('retrieve')

    fireEvent.keyDown(document.activeElement as Element, { key: 'End' })
    expect(document.activeElement?.getAttribute('data-span-id')).toBe('llm-synth')

    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowUp' })
    expect(document.activeElement?.getAttribute('data-span-id')).toBe('tool-fail')

    fireEvent.keyDown(document.activeElement as Element, { key: 'Home' })
    expect(document.activeElement?.getAttribute('data-span-id')).toBe('root')

    // Enter selects focused span and opens detail panel
    fireEvent.keyDown(document.activeElement as Element, { key: 'Enter' })
    expect(screen.getByRole('tabpanel')).toBeTruthy()

    // Escape on row deselects and closes detail panel
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    expect(screen.queryByRole('tabpanel')).toBeNull()

    // Space also selects focused span
    fireEvent.keyDown(document.activeElement as Element, { key: ' ' })
    expect(screen.getByRole('tabpanel')).toBeTruthy()
  })

  it('supports TreeGrid ArrowLeft/ArrowRight expand, collapse, enter child, and jump to parent', () => {
    render(<TraceViewer spans={NESTED_SPANS} />)

    const rootRow = document.querySelector<HTMLDivElement>('[data-span-id="r1"]')
    expect(rootRow).not.toBeNull()
    if (!rootRow) return

    rootRow.focus()
    // ArrowRight on expanded parent moves focus to first child
    fireEvent.keyDown(rootRow, { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('data-span-id')).toBe('c1')

    // ArrowLeft on expanded child c1 collapses c1 (hides g1)
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowLeft' })
    expect(document.querySelector('[data-span-id="g1"]')).toBeNull()

    // ArrowLeft on now-collapsed c1 jumps focus to parent r1
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowLeft' })
    expect(document.activeElement?.getAttribute('data-span-id')).toBe('r1')

    // ArrowDown to c1, then ArrowRight expands c1 again
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' })
    expect(document.activeElement?.getAttribute('data-span-id')).toBe('c1')
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' })
    expect(document.querySelector('[data-span-id="g1"]')).not.toBeNull()
  })

  it('inverts ArrowLeft and ArrowRight in RTL for TreeGrid, separator resize, and detail tablist', () => {
    const origGetComputedStyle = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
      const real = origGetComputedStyle(el, pseudo)
      return new Proxy(real, {
        get(target, prop) {
          if (prop === 'direction') return 'rtl'
          const val = Reflect.get(target, prop, target)
          return typeof val === 'function' ? val.bind(target) : val
        }
      })
    })

    render(
      <TraceViewer
        dir="rtl"
        spans={NESTED_SPANS}
        defaultSelectedSpanId="r1"
        defaultTreeWidth={260}
      />
    )

    const rootRow = document.querySelector<HTMLDivElement>('[data-span-id="r1"]')
    expect(rootRow).not.toBeNull()
    if (!rootRow) return

    rootRow.focus()
    // In RTL, ArrowLeft enters first child
    fireEvent.keyDown(rootRow, { key: 'ArrowLeft' })
    expect(document.activeElement?.getAttribute('data-span-id')).toBe('c1')

    // In RTL, ArrowRight collapses expanded c1
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' })
    expect(document.querySelector('[data-span-id="g1"]')).toBeNull()

    // In RTL, ArrowLeft expands c1 again
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowLeft' })
    expect(document.querySelector('[data-span-id="g1"]')).not.toBeNull()

    // In RTL, separator ArrowLeft widens tree column (+12) and ArrowRight shrinks it
    const separator = screen.getByRole('separator', { name: 'Resize span tree width' })
    fireEvent.keyDown(separator, { key: 'ArrowLeft' })
    expect(separator.getAttribute('aria-valuenow')).toBe('272')
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator.getAttribute('aria-valuenow')).toBe('260')

    // In RTL, tablist ArrowLeft moves to next tab (Input / Output)
    const overviewTab = screen.getByRole('tab', { name: 'Overview' })
    overviewTab.focus()
    fireEvent.keyDown(overviewTab, { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Input / Output' }).getAttribute('aria-selected')).toBe(
      'true'
    )
  })

  it('supports divider pointer drag resize and cleans up window listeners on pointerup and unmount', () => {
    const onTreeWidthChange = vi.fn()
    const { unmount } = render(
      <TraceViewer
        spans={SAMPLE_SPANS}
        defaultTreeWidth={240}
        onTreeWidthChange={onTreeWidthChange}
      />
    )

    const separator = screen.getByRole('separator', { name: 'Resize span tree width' })
    fireEvent.pointerDown(separator, { button: 0, pointerId: 1, clientX: 240 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 300 })
    expect(onTreeWidthChange).toHaveBeenLastCalledWith(300)
    expect(separator.getAttribute('aria-valuenow')).toBe('300')

    fireEvent.pointerUp(window, { pointerId: 1 })
    onTreeWidthChange.mockClear()

    // After pointerup, further pointermove events must be ignored
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 360 })
    expect(onTreeWidthChange).not.toHaveBeenCalled()

    // Start a second drag and unmount mid-drag -> listeners must detach cleanly
    fireEvent.pointerDown(separator, { button: 0, pointerId: 2, clientX: 300 })
    unmount()
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 400 })
    expect(onTreeWidthChange).not.toHaveBeenCalled()
  })

  it('supports minimap pointer brush drag, short-click reset, pointercancel, and keyboard pan/reset', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} />)

    const minimap = screen.getByRole('group', { name: /Trace timeline overview/ })
    vi.spyOn(minimap, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 200,
      bottom: 30,
      width: 200,
      height: 30,
      toJSON: () => ({})
    } as DOMRect)

    // Drag across 25%..75% -> activates zoom
    fireEvent.pointerDown(minimap, { button: 0, pointerId: 7, clientX: 50 })
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 150 })
    expect(document.querySelector('.kumi-trace-minimap-window')).not.toBeNull()
    fireEvent.pointerUp(window, { pointerId: 7 })
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeTruthy()

    // Keyboard pan & zoom out / reset
    minimap.focus()
    fireEvent.keyDown(minimap, { key: 'ArrowRight' })
    fireEvent.keyDown(minimap, { key: 'ArrowLeft' })
    fireEvent.keyDown(minimap, { key: '-' })
    fireEvent.keyDown(minimap, { key: '0' })
    expect(screen.queryByRole('button', { name: 'Reset zoom' })).toBeNull()

    // Short click (<2% width) keeps/resets unzoomed
    fireEvent.pointerDown(minimap, { button: 0, pointerId: 8, clientX: 80 })
    fireEvent.pointerUp(window, { pointerId: 8 })
    expect(screen.queryByRole('button', { name: 'Reset zoom' })).toBeNull()

    // Pointer cancel aborts brush preview without zooming
    fireEvent.pointerDown(minimap, { button: 0, pointerId: 9, clientX: 20 })
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 120 })
    fireEvent.pointerCancel(window, { pointerId: 9 })
    expect(screen.queryByRole('button', { name: 'Reset zoom' })).toBeNull()
  })

  it('resets zoom on trace swap and supports keyboard minimap zoom & separator Home/End', () => {
    const { rerender } = render(<TraceViewer spans={SAMPLE_SPANS} defaultTreeWidth={280} />)

    const minimap = screen.getByRole('group', { name: /Trace timeline overview/ })
    minimap.focus()
    fireEvent.keyDown(minimap, { key: '+' })
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeTruthy()

    rerender(
      <TraceViewer
        spans={[{ id: 'new-root', name: 'fresh.run', startMs: 0, durationMs: 250 }]}
        defaultTreeWidth={280}
      />
    )
    expect(screen.queryByRole('button', { name: 'Reset zoom' })).toBeNull()

    const separator = screen.getByRole('separator', { name: 'Resize span tree width' })
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator.getAttribute('aria-valuenow')).toBe('292')
    fireEvent.keyDown(separator, { key: 'Home' })
    expect(separator.getAttribute('aria-valuenow')).toBe('160')
    fireEvent.keyDown(separator, { key: 'End' })
    expect(separator.getAttribute('aria-valuenow')).toBe('520')
  })

  it('supports controlled selectedSpanId, expandedIds, filter, searchQuery, showCriticalPath, and treeWidth', () => {
    const onSelectedSpanIdChange = vi.fn()
    const onExpandedIdsChange = vi.fn()
    const onFilterChange = vi.fn()
    const onSearchQueryChange = vi.fn()
    const onShowCriticalPathChange = vi.fn()
    const onTreeWidthChange = vi.fn()

    const { rerender } = render(
      <TraceViewer
        spans={SAMPLE_SPANS}
        selectedSpanId="root"
        onSelectedSpanIdChange={onSelectedSpanIdChange}
        expandedIds={['root']}
        onExpandedIdsChange={onExpandedIdsChange}
        filter="all"
        onFilterChange={onFilterChange}
        searchQuery=""
        onSearchQueryChange={onSearchQueryChange}
        showCriticalPath={true}
        onShowCriticalPathChange={onShowCriticalPathChange}
        treeWidth={300}
        onTreeWidthChange={onTreeWidthChange}
      />
    )

    expect(screen.getByRole('tabpanel')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close span details' }))
    expect(onSelectedSpanIdChange).toHaveBeenCalledWith(null)
    // Still controlled as 'root' until parent updates
    expect(screen.getByRole('tabpanel')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(onExpandedIdsChange).toHaveBeenCalledWith([])

    fireEvent.click(screen.getByRole('button', { name: /Slow/ }))
    expect(onFilterChange).toHaveBeenCalledWith('slow')

    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter spans' }), {
      target: { value: 'redis' }
    })
    expect(onSearchQueryChange).toHaveBeenCalledWith('redis')

    fireEvent.click(screen.getByRole('button', { name: 'Critical path' }))
    expect(onShowCriticalPathChange).toHaveBeenCalledWith(false)

    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize span tree width' }), {
      key: 'ArrowRight'
    })
    expect(onTreeWidthChange).toHaveBeenCalledWith(312)

    rerender(
      <TraceViewer
        spans={SAMPLE_SPANS}
        selectedSpanId={null}
        expandedIds={[]}
        filter="errors"
        searchQuery="redis"
        showCriticalPath={false}
        treeWidth={312}
      />
    )
    expect(screen.queryByRole('tabpanel')).toBeNull()
    expect(screen.getByRole('button', { name: 'Critical path' }).getAttribute('aria-pressed')).toBe(
      'false'
    )
  })

  it('toggles critical path highlighting and Expand All / Collapse All toolbar buttons', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} />)

    const critBtn = screen.getByRole('button', { name: 'Critical path' })
    expect(critBtn.getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelectorAll('[role="row"][data-critical="true"]').length).toBeGreaterThan(
      0
    )

    fireEvent.click(critBtn)
    expect(critBtn.getAttribute('aria-pressed')).toBe('false')
    expect(document.querySelectorAll('[role="row"][data-critical="true"]')).toHaveLength(0)

    // Collapse all collapses root children; button switches to Expand all
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(document.querySelectorAll('[data-span-id]')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(document.querySelectorAll('[data-span-id]')).toHaveLength(5)
  })

  it('renders Events tab with timestamps/attributes, waterfall markers, and empty events fallback', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} defaultSelectedSpanId="retrieve" />)

    // Two event markers rendered on the waterfall timeline for retrieve
    expect(document.querySelectorAll('.kumi-trace-event-marker')).toHaveLength(2)

    const eventsTab = screen.getByRole('tab', { name: /Events/ })
    fireEvent.click(eventsTab)
    expect(screen.getByText('index.warm_hit')).toBeTruthy()
    expect(screen.getByText('+60ms')).toBeTruthy()
    expect(screen.getByText('{"shard":"us-west-2a"}')).toBeTruthy()
    expect(screen.getByText('cache.fallback')).toBeTruthy()

    // Select a span with no events -> shows detailNoEvents
    const synthRow = screen.getByText('llm.synthesize').closest('[role="row"]')
    if (synthRow) fireEvent.click(synthRow)
    fireEvent.click(screen.getByRole('tab', { name: 'Events' }))
    expect(screen.getByText('No events recorded on this span.')).toBeTruthy()
  })

  it('keeps role="region" and aria-label when renderSpanDetail is provided and closes on Escape or onClose', () => {
    render(
      <TraceViewer
        spans={SAMPLE_SPANS}
        defaultSelectedSpanId="llm-synth"
        renderSpanDetail={({ span, isCriticalPath, selfTimeMs, onClose }) => (
          <div>
            <span data-testid="custom-detail-name">{span.name}</span>
            <span data-testid="custom-detail-crit">{String(isCriticalPath)}</span>
            <span data-testid="custom-detail-self">{selfTimeMs}</span>
            <button type="button" onClick={onClose}>
              Dismiss custom
            </button>
          </div>
        )}
      />
    )

    const detailRegion = screen.getByRole('region', { name: 'llm.synthesize' })
    expect(detailRegion).toBeTruthy()
    expect(screen.getByTestId('custom-detail-name').textContent).toBe('llm.synthesize')
    expect(screen.getByTestId('custom-detail-crit').textContent).toBe('true')
    expect(screen.getByTestId('custom-detail-self').textContent).toBe('880')

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss custom' }))
    expect(screen.queryByTestId('custom-detail-name')).toBeNull()

    // Re-open and close with Escape
    const synthRow = screen.getByText('llm.synthesize').closest('[role="row"]')
    if (synthRow) fireEvent.click(synthRow)
    const reopenedRegion = screen.getByRole('region', { name: 'llm.synthesize' })
    fireEvent.keyDown(reopenedRegion, { key: 'Escape' })
    expect(screen.queryByTestId('custom-detail-name')).toBeNull()
  })

  it('forwards ref, allows rest props to override default role="region", and supports density prop & KumiProvider', () => {
    const ref = createRef<HTMLDivElement>()
    const { rerender } = render(
      <KumiProvider density="compact">
        <TraceViewer
          ref={ref}
          spans={SAMPLE_SPANS}
          role="group"
          data-testid="trace-root"
          style={{ maxHeight: 400 }}
        />
      </KumiProvider>
    )

    const root = screen.getByTestId('trace-root')
    expect(ref.current).toBe(root)
    expect(root.getAttribute('role')).toBe('group')
    expect(root.style.maxHeight).toBe('400px')
    expect(root.getAttribute('data-kumi-density')).toBe('compact')

    // Explicit density="comfortable" overrides KumiProvider compact density
    rerender(
      <KumiProvider density="compact">
        <TraceViewer
          ref={ref}
          spans={SAMPLE_SPANS}
          density="comfortable"
          data-testid="trace-root"
        />
      </KumiProvider>
    )
    expect(screen.getByTestId('trace-root').getAttribute('data-kumi-density')).toBe('comfortable')

    // Explicit density="compact" works standalone without KumiProvider
    rerender(
      <TraceViewer ref={ref} spans={SAMPLE_SPANS} density="compact" data-testid="trace-root" />
    )
    expect(screen.getByTestId('trace-root').getAttribute('data-kumi-density')).toBe('compact')
  })

  it('distinguishes empty spans state from no-match filter state with working Clear filters reset', () => {
    const { rerender } = render(<TraceViewer spans={[]} />)
    expect(screen.getByText('No execution spans recorded.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()

    rerender(<TraceViewer spans={SAMPLE_SPANS} />)
    const search = screen.getByRole('searchbox', { name: 'Filter spans' })
    fireEvent.change(search, { target: { value: 'does-not-match-anything' } })
    expect(screen.getByText('No spans match the current filter.')).toBeTruthy()

    const clearBtn = screen.getByRole('button', { name: 'Clear filters' })
    fireEvent.click(clearBtn)
    expect(screen.getByText('agent.run')).toBeTruthy()
    expect(document.activeElement).toBe(search)
  })

  it('uses non-assertive error banner (no static role="alert"), omits dangling aria-controls on inactive tabs, and sanitizes IDs', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} defaultSelectedSpanId="tool-fail" />)

    expect(screen.getByText('ECONNREFUSED 127.0.0.1:6379')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()

    const overviewTab = screen.getByRole('tab', { name: 'Overview' })
    const ioTab = screen.getByRole('tab', { name: 'Input / Output' })
    const eventsTab = screen.getByRole('tab', { name: 'Events' })

    const activeControls = overviewTab.getAttribute('aria-controls') ?? ''
    expect(activeControls).toMatch(/^[a-zA-Z0-9_-]+$/)
    expect(document.getElementById(activeControls)).not.toBeNull()
    expect(ioTab.getAttribute('aria-controls')).toBeNull()
    expect(eventsTab.getAttribute('aria-controls')).toBeNull()
  })

  it('renders circular/BigInt payloads safely and copies honestly via copyTextToClipboard', async () => {
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error('denied'))
      .mockResolvedValueOnce(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })

    const cyclicInput: Record<string, unknown> = { reqId: 12345678901234567890n }
    cyclicInput.loop = cyclicInput

    render(
      <TraceViewer
        spans={[
          {
            id: 'exotic',
            name: 'tool.exotic',
            startMs: 0,
            durationMs: 30,
            input: cyclicInput,
            output: { ok: true }
          }
        ]}
        defaultSelectedSpanId="exotic"
      />
    )

    fireEvent.click(screen.getByRole('tab', { name: 'Input / Output' }))
    expect(screen.getByText(/12345678901234567890/)).toBeTruthy()
    expect(screen.getByText(/\[Circular\]/)).toBeTruthy()

    const copyInputBtn = screen.getByRole('button', { name: 'Copy payload: Input' })
    // Rejected clipboard write must NOT show fake copied state
    fireEvent.click(copyInputBtn)
    await Promise.resolve()
    expect(copyInputBtn.getAttribute('data-copied')).toBeNull()

    // Successful write flips data-copied="true"
    fireEvent.click(copyInputBtn)
    await waitFor(() => {
      expect(copyInputBtn.getAttribute('data-copied')).toBe('true')
    })
  })

  it('supports toolbar={false}, showMinimap={false}, showDetails={false}, and search Escape/Clear controls', () => {
    const { rerender } = render(<TraceViewer spans={SAMPLE_SPANS} defaultSearchQuery="redis" />)

    const search = screen.getByRole('searchbox', { name: 'Filter spans' })
    fireEvent.click(screen.getByRole('button', { name: 'Clear span filter' }))
    expect((search as HTMLInputElement).value).toBe('')

    fireEvent.change(search, { target: { value: 'vector' } })
    fireEvent.keyDown(search, { key: 'Escape' })
    expect((search as HTMLInputElement).value).toBe('')

    rerender(
      <TraceViewer
        spans={SAMPLE_SPANS}
        defaultSelectedSpanId="root"
        toolbar={false}
        showMinimap={false}
        showDetails={false}
      />
    )
    expect(screen.queryByRole('toolbar')).toBeNull()
    expect(screen.queryByRole('group', { name: /Trace timeline overview/ })).toBeNull()
    expect(screen.queryByRole('tabpanel')).toBeNull()
  })

  it('supports custom renderPayload, unstyled mode, custom labels, and standalone RTL', () => {
    const { container } = render(
      <div dir="rtl">
        <TraceViewer
          spans={SAMPLE_SPANS}
          defaultSelectedSpanId="retrieve"
          unstyled
          classNames={{ root: 'custom-trace' }}
          labels={{ region: 'Trace personnalisé', detailTabIo: 'Charge' }}
          renderPayload={(payload, kind) => (
            <div data-testid={`payload-${kind}`}>{JSON.stringify(payload)}</div>
          )}
        />
      </div>
    )

    const region = screen.getByRole('region', { name: 'Trace personnalisé' })
    expect(region.getAttribute('data-kumi-scope')).toBeNull()
    expect(region.getAttribute('dir')).toBeNull()
    expect(region.className).toContain('custom-trace')
    expect(container.querySelector('.kumi-trace')).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: 'Charge' }))
    expect(screen.getByTestId('payload-input').textContent).toContain('data-kumi-portal-host')
    expect(screen.getByTestId('payload-output').textContent).toContain('"hits":4')
  })

  it('handles spans with defaultExpandedIds subset and missing attributes/payloads gracefully', () => {
    render(
      <TraceViewer spans={NESTED_SPANS} defaultExpandedIds={['r1']} defaultSelectedSpanId="c2" />
    )

    // r1 is expanded so c1 and c2 are visible, but c1 is NOT in defaultExpandedIds so g1 is hidden
    expect(screen.getByText('stage.fetch')).toBeTruthy()
    expect(screen.queryByText('http.get')).toBeNull()

    // c2 has no attributes and no I/O payload
    expect(screen.getByText('No span attributes recorded.')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Input / Output' }))
    expect(screen.getByText('No input or output payload recorded.')).toBeTruthy()
  })

  it('supports Home and End keys inside the detail tablist', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} defaultSelectedSpanId="retrieve" />)

    const overviewTab = screen.getByRole('tab', { name: 'Overview' })
    const eventsTab = screen.getByRole('tab', { name: /Events/ })

    overviewTab.focus()
    fireEvent.keyDown(overviewTab, { key: 'End' })
    expect(eventsTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(eventsTab)

    fireEvent.keyDown(eventsTab, { key: 'Home' })
    expect(overviewTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(overviewTab)
  })

  it('preserves Expand/Collapse All while filtered without corrupting unfiltered expanded state', () => {
    render(<TraceViewer spans={NESTED_SPANS} defaultSearchQuery="http.get" />)

    expect(screen.getByText('http.get')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(screen.queryByText('http.get')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getByText('http.get')).toBeTruthy()
  })

  it('supports Shift+Arrow large step resizing on the column separator', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} defaultTreeWidth={260} />)

    const separator = screen.getByRole('separator', { name: 'Resize span tree width' })
    fireEvent.keyDown(separator, { key: 'ArrowRight', shiftKey: true })
    expect(separator.getAttribute('aria-valuenow')).toBe('292')
    fireEvent.keyDown(separator, { key: 'ArrowLeft', shiftKey: true })
    expect(separator.getAttribute('aria-valuenow')).toBe('260')
  })

  it('handles Slow filter chip with custom slowThresholdMs', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} slowThresholdMs={150} />)

    fireEvent.click(screen.getByRole('button', { name: /Slow/ }))
    expect(screen.getByText('context.retrieve')).toBeTruthy()
    expect(screen.getByText('llm.synthesize')).toBeTruthy()
    expect(screen.queryByText('tool.fetch_cache')).toBeNull()
  })

  it('ignores non-primary mouse buttons on divider and minimap pointerDown', () => {
    const onTreeWidthChange = vi.fn()
    render(<TraceViewer spans={SAMPLE_SPANS} onTreeWidthChange={onTreeWidthChange} />)

    const separator = screen.getByRole('separator', { name: 'Resize span tree width' })
    fireEvent.pointerDown(separator, { button: 2, pointerId: 1, clientX: 200 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 350 })
    expect(onTreeWidthChange).not.toHaveBeenCalled()

    const minimap = screen.getByRole('group', { name: /Trace timeline overview/ })
    fireEvent.pointerDown(minimap, { button: 2, pointerId: 2, clientX: 10 })
    expect(document.querySelector('.kumi-trace-minimap-window')).toBeNull()
  })

  it('handles shared DAG refs, cyclic/exotic payloads, and NaN/non-finite bounds safely in traceUtils', () => {
    // Shared non-cyclic references must not be falsely flagged as [Circular].
    const shared = { model: 'gpt-5' }
    const dagText = serializeTracePayload({ first: shared, second: shared })
    expect(dagText).not.toContain('[Circular]')
    expect(JSON.parse(dagText)).toEqual({ first: { model: 'gpt-5' }, second: { model: 'gpt-5' } })

    // True cycles serialize cleanly as [Circular] without throwing.
    const cyclic: Record<string, unknown> = { ok: true }
    cyclic.self = cyclic
    expect(serializeTracePayload(cyclic)).toContain('"[Circular]"')
    expect(formatAttributeValue(cyclic)).toBe('[object Object]')

    // Top-level undefined, Symbol, Function, BigInt, and hostile null-prototype/throwing objects never throw or return undefined.
    expect(serializeTracePayload(undefined)).toBe('undefined')
    expect(serializeTracePayload(Symbol('trace'))).toBe('Symbol(trace)')
    expect(serializeTracePayload(function sampleFn() {})).toBe('[Function: sampleFn]')
    expect(formatAttributeValue(42n)).toBe('42')
    expect(formatAttributeValue(Symbol('attr'))).toBe('Symbol(attr)')

    const hostile = Object.create(null) as Record<string, unknown> // Why: Creating a null-prototype object to test exotic fallback without Object.prototype.toString.
    hostile.toJSON = () => {
      throw new Error('boom')
    }
    expect(serializeTracePayload(hostile)).toBe('[object Object]')
    expect(formatAttributeValue(hostile)).toBe('[object Object]')

    // computeMergedChildDuration guards NaN/Infinity bounds and merges overlapping intervals accurately.
    const children = [
      makeTestSpanNode('nan-child', Number.NaN, 50),
      makeTestSpanNode('inf-child', 10, Number.POSITIVE_INFINITY),
      makeTestSpanNode('c1', 10, 40),
      makeTestSpanNode('c2', 30, 60),
      makeTestSpanNode('c3', 80, 120)
    ]
    expect(computeMergedChildDuration(Number.NaN, 100, children)).toBe(0)
    expect(computeMergedChildDuration(0, Number.POSITIVE_INFINITY, children)).toBe(0)
    // Clamped to [0, 100]: [10, 60] (50) + [80, 100] (20) = 70.
    expect(computeMergedChildDuration(0, 100, children)).toBe(70)

    // computeRulerTicks handles invalid segments/NaN bounds cleanly.
    const safeTicks = computeRulerTicks(Number.NaN, Number.NaN, 0)
    expect(safeTicks.length).toBe(5)
    expect(safeTicks.every((t) => Number.isFinite(t.pct))).toBe(true)
  })

  it('exports DEFAULT_TRACE_LABELS, renders toolbarStart/toolbarEnd, and emits 1:1 data-slot attributes for every TraceViewerSlot', () => {
    expect(DEFAULT_TRACE_LABELS.region).toBe('Execution trace viewer')

    const slots = {
      root: 'slot-root',
      toolbar: 'slot-toolbar',
      summary: 'slot-summary',
      minimap: 'slot-minimap',
      header: 'slot-header',
      body: 'slot-body',
      row: 'slot-row',
      treeCell: 'slot-tree-cell',
      timelineCell: 'slot-timeline-cell',
      bar: 'slot-bar',
      detail: 'slot-detail',
      empty: 'slot-empty'
    } as const

    const { container, rerender } = render(
      <TraceViewer
        spans={SAMPLE_SPANS}
        defaultSelectedSpanId="retrieve"
        toolbarStart={<span data-testid="tb-start">Run #42</span>}
        toolbarEnd={<span data-testid="tb-end">Export</span>}
        classNames={slots}
      />
    )

    expect(screen.getByTestId('tb-start').textContent).toBe('Run #42')
    expect(screen.getByTestId('tb-end').textContent).toBe('Export')

    expect(container.querySelector('[data-slot="root"]')?.classList.contains('slot-root')).toBe(
      true
    )
    expect(
      container.querySelector('[data-slot="toolbar"]')?.classList.contains('slot-toolbar')
    ).toBe(true)
    expect(
      container.querySelector('[data-slot="summary"]')?.classList.contains('slot-summary')
    ).toBe(true)
    expect(
      container.querySelector('[data-slot="minimap"]')?.classList.contains('slot-minimap')
    ).toBe(true)
    expect(container.querySelector('[data-slot="header"]')?.classList.contains('slot-header')).toBe(
      true
    )
    expect(container.querySelector('[data-slot="body"]')?.classList.contains('slot-body')).toBe(
      true
    )
    expect(container.querySelector('[data-slot="row"]')?.classList.contains('slot-row')).toBe(true)
    expect(
      container.querySelector('[data-slot="tree-cell"]')?.classList.contains('slot-tree-cell')
    ).toBe(true)
    expect(
      container
        .querySelector('[data-slot="timeline-cell"]')
        ?.classList.contains('slot-timeline-cell')
    ).toBe(true)
    expect(container.querySelector('[data-slot="bar"]')?.classList.contains('slot-bar')).toBe(true)
    expect(container.querySelector('[data-slot="detail"]')?.classList.contains('slot-detail')).toBe(
      true
    )

    rerender(<TraceViewer spans={[]} classNames={slots} />)
    expect(container.querySelector('[data-slot="empty"]')?.classList.contains('slot-empty')).toBe(
      true
    )
  })

  it('renders cleanly during SSR renderToString without DOM globals', () => {
    const html = renderToString(
      <TraceViewer spans={SAMPLE_SPANS} defaultSelectedSpanId="retrieve" />
    )
    expect(html).toContain('data-slot="root"')
    expect(html).toContain('data-kumi-scope=""')
    expect(html).toContain('agent.run')
    expect(html).toContain('data-slot="detail"')
  })
})

function makeTestSpanNode(id: string, startMs: number, endMs: number): NormalizedSpanNode {
  return {
    span: { id, name: id, startMs, durationMs: Math.max(0, endMs - startMs) },
    startMs,
    durationMs: Math.max(0, endMs - startMs),
    endMs,
    subtreeMaxEndMs: endMs,
    offsetMs: 0,
    selfTimeMs: 0,
    parentId: 'p',
    children: []
  }
}
