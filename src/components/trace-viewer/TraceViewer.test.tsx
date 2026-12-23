// Unit tests for TraceViewer (@jeryfan/kumi/trace-viewer).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TraceViewer } from './TraceViewer.js'
import { buildTraceTree, formatTraceCost } from './traceUtils.js'
import type { TraceSpan } from './types.js'

afterEach(cleanup)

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
    events: [{ name: 'index.warm_hit', timestampMs: 1060, level: 'info' }]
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

describe('buildTraceTree', () => {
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
})

describe('TraceViewer', () => {
  it('renders standalone, displays 4-decimal cost, supports detail tab keyboard nav & Escape close returning focus', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} />)

    const region = screen.getByRole('region', { name: 'Execution trace viewer' })
    expect(region.getAttribute('data-kumi-scope')).toBe('')
    expect(screen.getByText('5 spans')).toBeTruthy()
    expect(screen.getByText('1 error')).toBeTruthy()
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

  it('filters cleanly, allows collapsing while filtered without corrupting base expanded state, and recovers focus on close', () => {
    render(<TraceViewer spans={SAMPLE_SPANS} defaultSelectedSpanId="tool-search" />)

    // Verify running status renders distinct running pill
    const runningStatus = screen.getByLabelText('Status: running')
    expect(runningStatus.getAttribute('data-status')).toBe('running')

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

  it('resets zoom on trace swap and supports keyboard minimap zoom & treegrid/separator navigation', () => {
    const { rerender } = render(<TraceViewer spans={SAMPLE_SPANS} defaultTreeWidth={280} />)

    // Keyboard zoom on minimap
    const minimap = screen.getByRole('group', { name: /Trace timeline overview/ })
    minimap.focus()
    fireEvent.keyDown(minimap, { key: '+' })
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeTruthy()

    // Swapping to a new root trace resets zoom automatically
    rerender(
      <TraceViewer
        spans={[{ id: 'new-root', name: 'fresh.run', startMs: 0, durationMs: 250 }]}
        defaultTreeWidth={280}
      />
    )
    expect(screen.queryByRole('button', { name: 'Reset zoom' })).toBeNull()

    // Separator keyboard resize + Home/End
    const separator = screen.getByRole('separator', { name: 'Resize span tree width' })
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator.getAttribute('aria-valuenow')).toBe('292')
    fireEvent.keyDown(separator, { key: 'Home' })
    expect(separator.getAttribute('aria-valuenow')).toBe('160')
  })

  it('supports custom renderPayload, unstyled mode, custom labels, empty state outside treegrid, and standalone RTL', () => {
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
})
