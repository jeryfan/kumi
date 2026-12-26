// Unit and interaction tests for @jeryfan/kumi/log-viewer (LogViewer & pure logUtils).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { LogViewer, type LogEntry } from './index.js'
import {
  ALL_LOG_LEVELS,
  countEntriesByLevel,
  filterLogEntries,
  formatDetailsPayload,
  formatLogTimestamp,
  serializeLogEntries,
  splitHighlightSegments
} from './logUtils.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const BASE_MS = Date.parse('2026-12-23T09:00:00.000Z')

const SAMPLE_LOGS: readonly LogEntry[] = [
  {
    id: 'l1',
    timestamp: BASE_MS,
    level: 'info',
    source: 'vite',
    message: 'Starting library build in ESM mode',
    durationMs: 42
  },
  {
    id: 'l2',
    timestamp: BASE_MS + 350,
    level: 'warn',
    source: 'tsc',
    message: 'Deprecated helper imported in legacy fixture',
    details: { file: 'fixtures/legacy.ts', line: 18, rule: 'TS6385' }
  },
  {
    id: 'l3',
    timestamp: BASE_MS + 1420,
    level: 'error',
    source: 'vitest',
    message: 'Assertion failed in DataGrid viewport scroll clamp',
    count: 2,
    details: { expected: 0, received: 140, suite: 'DataGrid.test.tsx' }
  },
  {
    id: 'l4',
    timestamp: BASE_MS + 2100,
    level: 'success',
    source: 'verify-pack',
    message: 'All 17 zero-peer subpaths passed strict Node16/NodeNext/Bundler checks',
    durationMs: 1840
  },
  {
    id: 'l5',
    timestamp: BASE_MS + 2500,
    level: 'debug',
    source: 'oxlint',
    message: 'Scanned 213 files across 4 worker threads',
    durationMs: 510
  }
]

describe('logUtils', () => {
  it('counts levels and filters independently per field without false cross-field hits', () => {
    expect(countEntriesByLevel(SAMPLE_LOGS)).toEqual({
      error: 1,
      warn: 1,
      info: 1,
      success: 1,
      debug: 1
    })

    expect(filterLogEntries(SAMPLE_LOGS, ['error', 'warn'], '', false)).toHaveLength(2)
    expect(filterLogEntries(SAMPLE_LOGS, [], 'datagrid', false)).toHaveLength(1)
    expect(filterLogEntries(SAMPLE_LOGS, [], 'datagrid', true)).toHaveLength(0)
    expect(filterLogEntries(SAMPLE_LOGS, [], 'TS6385', false)).toHaveLength(1)
    expect(filterLogEntries(SAMPLE_LOGS, [], 'mode info', false)).toHaveLength(0)
  })

  it('splits literal highlight segments (including Unicode case-folding) and distinguishes DAG refs from cycles', () => {
    expect(splitHighlightSegments('Build Vite bundle with vite', 'vite', false)).toEqual([
      { text: 'Build ', match: false },
      { text: 'Vite', match: true },
      { text: ' bundle with ', match: false },
      { text: 'vite', match: true }
    ])

    expect(splitHighlightSegments('İstanbul build ok', 'build', false)).toEqual([
      { text: 'İstanbul ', match: false },
      { text: 'build', match: true },
      { text: ' ok', match: false }
    ])

    const shared = { tag: 'v1' }
    const dag = { a: shared, b: shared }
    expect(formatDetailsPayload(dag)).not.toContain('[Circular]')

    const circular: Record<string, unknown> = { ok: true }
    circular.self = circular
    expect(formatDetailsPayload(circular)).toContain('[Circular]')
  })

  it('formats relative, iso, hidden timestamps and serializes logs with consistent base timestamp', () => {
    expect(formatLogTimestamp(BASE_MS + 1420, 'relative', BASE_MS)).toBe('+1.42s')
    expect(formatLogTimestamp(BASE_MS, 'iso', BASE_MS)).toBe('2026-12-23T09:00:00.000Z')
    expect(formatLogTimestamp(BASE_MS, 'hidden', BASE_MS)).toBe('')

    const serialized = serializeLogEntries(SAMPLE_LOGS.slice(1, 2), 'relative', BASE_MS)
    expect(serialized).toContain('[+350ms] [WARN] [tsc]')
    expect(serialized).toContain('TS6385')
  })
})

describe('LogViewer', () => {
  it('renders rows, level badges, counts, durations, roving tabIndex, and standalone data-kumi-scope', () => {
    const ref = createRef<HTMLDivElement>()
    render(<LogViewer ref={ref} entries={SAMPLE_LOGS} />)

    const region = screen.getByRole('region', { name: 'Log console' })
    expect(ref.current).toBe(region)
    expect(region.getAttribute('data-kumi-scope')).toBe('')
    expect(region.getAttribute('data-kumi-density')).toBe('comfortable')
    expect(screen.getByText('Starting library build in ESM mode')).toBeTruthy()
    expect(screen.getByText('×2')).toBeTruthy()
    expect(screen.getByText('1.84s')).toBeTruthy()

    const rows = Array.from(document.querySelectorAll('.kumi-log-row'))
    expect(rows[0]?.getAttribute('tabindex')).toBe('0')
    expect(rows[1]?.getAttribute('tabindex')).toBe('-1')
  })

  it('filters by log level chips (including all-5 controlled reset), preserves original line numbers, and resets from empty state', () => {
    const onLevelsChange = vi.fn()
    render(
      <LogViewer
        entries={SAMPLE_LOGS}
        defaultLevels={ALL_LOG_LEVELS}
        onLevelsChange={onLevelsChange}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Error/ }))
    expect(onLevelsChange).toHaveBeenCalledWith(['error'])
    expect(screen.getByText('Assertion failed in DataGrid viewport scroll clamp')).toBeTruthy()
    expect(screen.queryByText('Starting library build in ESM mode')).toBeNull()

    // Original 1-based line number of l3 is 3, even when filtered to 1 visible row.
    const lineNum = document.querySelector('.kumi-log-line-num')
    expect(lineNum?.textContent).toBe('3')

    const searchInput = screen.getByRole('searchbox', { name: 'Filter logs…' })
    fireEvent.change(searchInput, { target: { value: 'does-not-exist' } })
    expect(screen.getByText('No log entries match the current filters')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }))
    expect(screen.getByText('Starting library build in ESM mode')).toBeTruthy()
  })

  it('highlights search matches, steps through matches without skipping match 1, and toggles case sensitivity', () => {
    render(<LogViewer entries={SAMPLE_LOGS} />)

    const searchInput = screen.getByRole('searchbox', { name: 'Filter logs…' })
    fireEvent.change(searchInput, { target: { value: 'build' } })
    expect(screen.getByText('1 / 1')).toBeTruthy()

    const marks = document.querySelectorAll('mark.kumi-log-mark')
    expect(marks).toHaveLength(1)
    expect(marks[0]?.textContent).toBe('build')

    fireEvent.click(screen.getByRole('button', { name: 'Match case' }))
    fireEvent.change(searchInput, { target: { value: 'BUILD' } })
    expect(screen.getByText('0 matches')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(document.activeElement).toBe(searchInput)
  })

  it('expands and collapses inline details via button & keyboard while ignoring text-selection clicks', () => {
    render(<LogViewer entries={SAMPLE_LOGS} />)

    const expandButtons = screen.getAllByRole('button', { name: 'Expand entry details' })
    const firstExpand = expandButtons[0]
    expect(firstExpand).toBeDefined()
    if (!firstExpand) return

    // Dangling aria-controls omitted when collapsed.
    expect(firstExpand.getAttribute('aria-controls')).toBeNull()

    fireEvent.click(firstExpand)
    expect(screen.getByText(/fixtures\/legacy\.ts/)).toBeTruthy()
    expect(firstExpand.getAttribute('aria-expanded')).toBe('true')
    expect(firstExpand.getAttribute('aria-controls')).not.toBeNull()

    // Keyboard Enter on focused row collapses it cleanly.
    const warnRow = firstExpand.closest('.kumi-log-row') as HTMLDivElement | null // Why: narrowing closest Element to HTMLDivElement for focus/keyDown.
    expect(warnRow).not.toBeNull()
    if (!warnRow) return
    // aria-expanded must ONLY live on the interactive expand <button>, never on the role-less row <div>.
    expect(warnRow.getAttribute('aria-expanded')).toBeNull()
    expect(firstExpand.getAttribute('aria-expanded')).toBe('true')
    const controlsId = firstExpand.getAttribute('aria-controls') ?? ''
    expect(controlsId).toMatch(/^[a-zA-Z0-9_-]+$/)
    expect(document.getElementById(controlsId)).not.toBeNull()
    expect(screen.getByRole('toolbar', { name: 'Log console controls' })).toBeTruthy()

    warnRow.focus()
    fireEvent.keyDown(warnRow, { key: 'Enter' })
    expect(screen.queryByText(/fixtures\/legacy\.ts/)).toBeNull()
    expect(warnRow.getAttribute('aria-expanded')).toBeNull()

    // Non-empty text selection blocks accidental row click toggle.
    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'Deprecated helper'
    } as Selection) // Why: minimal mock Selection to assert text-selection click guard.
    fireEvent.click(warnRow)
    expect(screen.queryByText(/fixtures\/legacy\.ts/)).toBeNull()
  })

  it('handles clipboard success and rejection honestly without unhandled rejections or fake Copied UI', async () => {
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error('denied'))
      .mockResolvedValueOnce(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })

    const onCopyEntry = vi.fn()
    render(<LogViewer entries={SAMPLE_LOGS} onCopyEntry={onCopyEntry} />)

    const copyBtn = screen.getAllByRole('button', { name: 'Copy log line' })[0]
    expect(copyBtn).toBeDefined()
    if (!copyBtn) return

    // Rejected write must NOT flip to Copied state.
    fireEvent.click(copyBtn)
    expect(onCopyEntry).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    expect(copyBtn.getAttribute('data-copied')).toBeNull()

    // Successful write flips to Copied state cleanly.
    fireEvent.click(copyBtn)
    await waitFor(() => {
      expect(copyBtn.getAttribute('data-copied')).toBe('true')
    })
  })

  it('supports wrap toggle, timestamp cycling, download, and clear callbacks', () => {
    const onDownload = vi.fn()
    const onClear = vi.fn()

    render(<LogViewer entries={SAMPLE_LOGS} onDownload={onDownload} onClear={onClear} />)

    const region = screen.getByRole('region', { name: 'Log console' })
    expect(region.getAttribute('data-wrap')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'Toggle line wrap' }))
    expect(region.getAttribute('data-wrap')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: /Timestamp format: time/ }))
    expect(screen.getByText('+1.42s')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Download logs' }))
    expect(onDownload).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Clear logs' }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('tracks unread entries on ring-buffer streams when follow is paused and clears on Jump to latest', () => {
    const { rerender } = render(<LogViewer entries={SAMPLE_LOGS} defaultFollow={false} />)
    expect(screen.getByRole('button', { name: /Jump to latest/ })).toBeTruthy()

    // Sliding window of identical length (5 -> 5): drops oldest, appends newest.
    const nextWindow: readonly LogEntry[] = [
      ...SAMPLE_LOGS.slice(1),
      {
        id: 'l6',
        timestamp: BASE_MS + 3000,
        level: 'info',
        source: 'vite',
        message: 'Preview server ready'
      }
    ]
    rerender(<LogViewer entries={nextWindow} defaultFollow={false} />)
    expect(screen.getByText('+1 new')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Jump to latest/ }))
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull()
  })

  it('virtualizes large datasets and transfers keyboard focus on Home/End without dropping to body', () => {
    const manyLogs: LogEntry[] = Array.from({ length: 250 }, (_, i) => ({
      id: `v-${i}`,
      timestamp: BASE_MS + i * 10,
      level: i % 10 === 0 ? 'error' : 'info',
      source: 'runner',
      message: `Execution step ${i}`
    }))

    render(<LogViewer entries={manyLogs} defaultFollow={false} virtualizeThreshold={50} />)
    const renderedRows = document.querySelectorAll('.kumi-log-row')
    expect(renderedRows.length).toBeGreaterThan(0)
    expect(renderedRows.length).toBeLessThan(250)

    const firstRow = document.querySelector(
      '.kumi-log-row[data-entry-id="v-0"]'
    ) as HTMLDivElement | null // Why: narrowing Element to HTMLDivElement for keyboard focus verification.
    expect(firstRow).not.toBeNull()
    if (!firstRow) return

    firstRow.focus()
    fireEvent.keyDown(firstRow, { key: 'End' })
    expect(document.activeElement?.getAttribute('data-entry-id')).toBe('v-249')
  })

  it('supports unstyled mode, custom classNames, custom renderEntryDetails, and live KumiProvider density', () => {
    const { rerender } = render(
      <KumiProvider density="compact">
        <LogViewer
          entries={SAMPLE_LOGS}
          defaultExpandedIds={['l2']}
          renderEntryDetails={(entry) => <div data-testid="custom-detail">Detail: {entry.id}</div>}
          unstyled
          classNames={{ root: 'custom-console' }}
        />
      </KumiProvider>
    )

    const region = screen.getByRole('region', { name: 'Log console' })
    expect(region.className).toBe('custom-console')
    expect(region.getAttribute('data-kumi-scope')).toBeNull()
    expect(region.getAttribute('data-kumi-density')).toBe('compact')
    expect(screen.getByTestId('custom-detail').textContent).toBe('Detail: l2')

    rerender(
      <KumiProvider density="comfortable">
        <LogViewer entries={SAMPLE_LOGS} />
      </KumiProvider>
    )
    expect(region.getAttribute('data-kumi-density')).toBe('comfortable')
    expect(region.classList.contains('kumi-log')).toBe(true)
  })

  it('counts only filter-matching appended entries in unreadCount when follow is paused', () => {
    const { rerender } = render(
      <LogViewer entries={SAMPLE_LOGS} defaultLevels={['error']} defaultFollow={false} />
    )
    expect(screen.queryByText(/\+\d+ new/)).toBeNull()

    // Appending non-matching info/warn entries must NOT increment unreadCount.
    const withNonMatching: readonly LogEntry[] = [
      ...SAMPLE_LOGS,
      { id: 'l6', timestamp: BASE_MS + 3000, level: 'info', message: 'Noise info' },
      { id: 'l7', timestamp: BASE_MS + 3100, level: 'warn', message: 'Noise warn' }
    ]
    rerender(
      <LogViewer entries={withNonMatching} defaultLevels={['error']} defaultFollow={false} />
    )
    expect(screen.queryByText(/\+\d+ new/)).toBeNull()

    // Appending 1 info + 1 error entry increments unreadCount by only 1 (the matching error).
    const withOneError: readonly LogEntry[] = [
      ...withNonMatching,
      { id: 'l8', timestamp: BASE_MS + 3200, level: 'info', message: 'More noise' },
      { id: 'l9', timestamp: BASE_MS + 3300, level: 'error', message: 'Disk full' }
    ]
    rerender(<LogViewer entries={withOneError} defaultLevels={['error']} defaultFollow={false} />)
    expect(screen.getByText('+1 new')).toBeTruthy()
  })

  it('does not flip follow back on from incidental bottom scrolls after explicit pause, until scrolling up and back to bottom or clicking Jump to latest', () => {
    const onFollowChange = vi.fn()
    const { container } = render(
      <LogViewer entries={SAMPLE_LOGS} defaultFollow={true} onFollowChange={onFollowChange} />
    )
    const viewport = container.querySelector('.kumi-log-viewport') as HTMLDivElement | null // Why: narrowing Element to HTMLDivElement for scroll geometry simulation.
    expect(viewport).not.toBeNull()
    if (!viewport) return

    Object.defineProperty(viewport, 'clientHeight', { value: 200, configurable: true })
    Object.defineProperty(viewport, 'scrollHeight', { value: 1000, configurable: true })
    viewport.scrollTop = 800

    // Explicitly pause follow via toolbar button while at bottom.
    const followBtn = screen.getByRole('button', { name: 'Auto-follow latest output' })
    fireEvent.click(followBtn)
    expect(followBtn.getAttribute('aria-pressed')).toBe('false')
    expect(onFollowChange).toHaveBeenLastCalledWith(false)
    onFollowChange.mockClear()

    // Clear programmatic scroll guard and emit incidental scroll events within bottom threshold.
    fireEvent.wheel(viewport)
    viewport.scrollTop = 795
    fireEvent.scroll(viewport)
    viewport.scrollTop = 800
    fireEvent.scroll(viewport)
    expect(followBtn.getAttribute('aria-pressed')).toBe('false')
    expect(onFollowChange).not.toHaveBeenCalled()

    // Controlled follow={false} also stays paused on incidental bottom scrolls.
    // Actively scrolling up away from bottom and then back down to bottom re-engages follow.
    viewport.scrollTop = 200
    fireEvent.scroll(viewport)
    expect(followBtn.getAttribute('aria-pressed')).toBe('false')

    viewport.scrollTop = 800
    fireEvent.scroll(viewport)
    expect(followBtn.getAttribute('aria-pressed')).toBe('true')
    expect(onFollowChange).toHaveBeenCalledWith(true)
  })

  it('resets and recomputes virtualized maxRowWidth when entries shrink or dataset identity changes', () => {
    const OriginalResizeObserver = globalThis.ResizeObserver
    let rowObserverCb: ResizeObserverCallback | null = null
    const observedRows = new Set<Element>()
    class MockResizeObserver {
      private readonly cb: ResizeObserverCallback
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb
      }
      observe(target: Element): void {
        if (target.classList.contains('kumi-log-row')) {
          rowObserverCb = this.cb
          observedRows.add(target)
        }
      }
      unobserve(target: Element): void {
        observedRows.delete(target)
      }
      disconnect(): void {
        observedRows.clear()
      }
    }
    // Why: Injecting deterministic ResizeObserver test double to control row scrollWidth measurements.
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver

    try {
      const makeLogs = (prefix: string, count: number): LogEntry[] =>
        Array.from({ length: count }, (_, i) => ({
          id: `${prefix}-${i}`,
          timestamp: BASE_MS + i * 10,
          level: 'info' as const,
          message: `Message ${prefix} ${i}`
        }))

      const wideDataset = makeLogs('wide', 60)
      const { container, rerender } = render(
        <LogViewer entries={wideDataset} defaultFollow={false} virtualizeThreshold={20} />
      )

      const firstRow = container.querySelector('.kumi-log-row') as HTMLDivElement | null // Why: narrowing Element to HTMLDivElement to mock scrollWidth.
      expect(firstRow).not.toBeNull()
      if (!firstRow) return

      Object.defineProperty(firstRow, 'scrollWidth', { value: 1400, configurable: true })
      const triggerObserver = () => {
        if (!rowObserverCb) return
        const entry = {
          target: firstRow,
          contentRect: { height: 28, width: 1400 } as DOMRectReadOnly, // Why: minimal ResizeObserverEntry rect for test.
          borderBoxSize: [{ blockSize: 28, inlineSize: 1400 }] as unknown as ResizeObserverSize[] // Why: minimal ResizeObserverSize for test.
        } as unknown as ResizeObserverEntry // Why: minimal ResizeObserverEntry for test.
        rowObserverCb([entry], {} as ResizeObserver) // Why: minimal ResizeObserver handle for test.
      }
      fireEvent.scroll(container.querySelector('.kumi-log-viewport') as HTMLElement) // Why: ensure viewport mounted.
      act(() => {
        triggerObserver()
      })

      const canvas = container.querySelector('.kumi-log-canvas') as HTMLDivElement | null // Why: inspect virtual canvas width style.
      expect(canvas?.style.width).toBe('1400px')

      // Replace with a brand-new dataset of shorter rows (same length, different identity) -> maxRowWidth must reset!
      const narrowDataset = makeLogs('narrow', 60)
      rerender(<LogViewer entries={narrowDataset} defaultFollow={false} virtualizeThreshold={20} />)
      const updatedCanvas = container.querySelector('.kumi-log-canvas') as HTMLDivElement | null // Why: inspect virtual canvas width after reset.
      expect(updatedCanvas?.style.width).toBe('')
    } finally {
      globalThis.ResizeObserver = OriginalResizeObserver
    }
  })

  it('honors all symmetric controlled props without mutating internal state until parent updates', () => {
    const onLevelsChange = vi.fn()
    const onSearchQueryChange = vi.fn()
    const onCaseSensitiveChange = vi.fn()
    const onWrapLinesChange = vi.fn()
    const onTimestampFormatChange = vi.fn()
    const onFollowChange = vi.fn()
    const onExpandedIdsChange = vi.fn()
    const onEntryClick = vi.fn()

    const { rerender } = render(
      <LogViewer
        entries={SAMPLE_LOGS}
        levels={['warn', 'error']}
        onLevelsChange={onLevelsChange}
        searchQuery="legacy"
        onSearchQueryChange={onSearchQueryChange}
        caseSensitive={false}
        onCaseSensitiveChange={onCaseSensitiveChange}
        wrapLines={false}
        onWrapLinesChange={onWrapLinesChange}
        timestampFormat="iso"
        onTimestampFormatChange={onTimestampFormatChange}
        follow={false}
        onFollowChange={onFollowChange}
        expandedIds={[]}
        onExpandedIdsChange={onExpandedIdsChange}
        onEntryClick={onEntryClick}
      />
    )

    // Controlled levels + searchQuery filter down to l2 only, and timestampFormat="iso" renders ISO string.
    expect(document.querySelector('[data-entry-id="l2"] .kumi-log-message')?.textContent).toBe(
      'Deprecated helper imported in legacy fixture'
    )
    expect(screen.getByText('2026-12-23T09:00:00.350Z')).toBeTruthy()
    expect(screen.queryByText('Starting library build in ESM mode')).toBeNull()

    // Interacting fires callbacks while controlled state remains locked until parent re-renders.
    fireEvent.click(screen.getByRole('button', { name: /Info/ }))
    expect(onLevelsChange).toHaveBeenCalledWith(['warn', 'error', 'info'])
    expect(screen.queryByText('Starting library build in ESM mode')).toBeNull()

    const searchInput = screen.getByRole('searchbox', { name: 'Filter logs…' })
    fireEvent.change(searchInput, { target: { value: 'Assertion' } })
    expect(onSearchQueryChange).toHaveBeenCalledWith('Assertion')
    expect((searchInput as HTMLInputElement).value).toBe('legacy') // Why: narrowing searchbox to HTMLInputElement to assert controlled value.

    fireEvent.click(screen.getByRole('button', { name: 'Match case' }))
    expect(onCaseSensitiveChange).toHaveBeenCalledWith(true)

    fireEvent.click(screen.getByRole('button', { name: 'Toggle line wrap' }))
    expect(onWrapLinesChange).toHaveBeenCalledWith(true)
    expect(screen.getByRole('region', { name: 'Log console' }).getAttribute('data-wrap')).toBe(
      'false'
    )

    fireEvent.click(screen.getByRole('button', { name: /Timestamp format: iso/ }))
    expect(onTimestampFormatChange).toHaveBeenCalledWith('hidden')

    fireEvent.click(screen.getByRole('button', { name: 'Auto-follow latest output' }))
    expect(onFollowChange).toHaveBeenCalledWith(true)
    expect(screen.getByRole('button', { name: /Jump to latest/ })).toBeTruthy()

    const warnRow = document.querySelector('[data-entry-id="l2"]') as HTMLDivElement | null // Why: narrowing Element to HTMLDivElement for row click test.
    expect(warnRow).not.toBeNull()
    if (warnRow) fireEvent.click(warnRow)
    expect(onEntryClick).toHaveBeenCalledWith(SAMPLE_LOGS[1])
    expect(onExpandedIdsChange).toHaveBeenCalledWith(['l2'])
    expect(screen.queryByText(/fixtures\/legacy\.ts/)).toBeNull()

    // Once parent commits updated controlled props, DOM reflects them immediately.
    rerender(
      <LogViewer
        entries={SAMPLE_LOGS}
        levels={['warn']}
        onLevelsChange={onLevelsChange}
        searchQuery="legacy"
        onSearchQueryChange={onSearchQueryChange}
        caseSensitive={true}
        onCaseSensitiveChange={onCaseSensitiveChange}
        wrapLines={true}
        onWrapLinesChange={onWrapLinesChange}
        timestampFormat="relative"
        onTimestampFormatChange={onTimestampFormatChange}
        follow={true}
        onFollowChange={onFollowChange}
        expandedIds={['l2']}
        onExpandedIdsChange={onExpandedIdsChange}
        onEntryClick={onEntryClick}
      />
    )
    expect(screen.getByRole('region', { name: 'Log console' }).getAttribute('data-wrap')).toBe(
      'true'
    )
    expect(screen.getByText('+350ms')).toBeTruthy()
    expect(document.querySelector('[data-slot="details"]')?.textContent).toContain(
      'fixtures/legacy.ts'
    )
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull()
  })

  it('emits 1:1 kebab-case data-slot attributes matching every LogViewerSlot classNames key', () => {
    const { container, rerender } = render(
      <LogViewer
        entries={SAMPLE_LOGS}
        defaultFollow={false}
        defaultExpandedIds={['l2']}
        classNames={{
          root: 'slot-root',
          toolbar: 'slot-toolbar',
          levelFilter: 'slot-level-filter',
          searchInput: 'slot-search-input',
          viewport: 'slot-viewport',
          row: 'slot-row',
          details: 'slot-details',
          followBanner: 'slot-follow-banner',
          empty: 'slot-empty'
        }}
      />
    )

    expect(container.querySelector('[data-slot="root"]')?.classList.contains('slot-root')).toBe(
      true
    )
    expect(
      container.querySelector('[data-slot="toolbar"]')?.classList.contains('slot-toolbar')
    ).toBe(true)
    expect(
      container.querySelector('[data-slot="level-filter"]')?.classList.contains('slot-level-filter')
    ).toBe(true)
    expect(
      container.querySelector('[data-slot="search-input"]')?.classList.contains('slot-search-input')
    ).toBe(true)
    expect(
      container.querySelector('[data-slot="viewport"]')?.classList.contains('slot-viewport')
    ).toBe(true)
    expect(container.querySelector('[data-slot="row"]')?.classList.contains('slot-row')).toBe(true)
    expect(
      container.querySelector('[data-slot="details"]')?.classList.contains('slot-details')
    ).toBe(true)
    expect(
      container
        .querySelector('[data-slot="follow-banner"]')
        ?.classList.contains('slot-follow-banner')
    ).toBe(true)

    rerender(<LogViewer entries={[]} classNames={{ empty: 'slot-empty' }} />)
    expect(container.querySelector('[data-slot="empty"]')?.classList.contains('slot-empty')).toBe(
      true
    )
  })

  it('renders cleanly during SSR renderToString without DOM globals', () => {
    const html = renderToString(
      <LogViewer
        entries={SAMPLE_LOGS}
        defaultTimestampFormat="iso"
        defaultExpandedIds={['l2']}
        defaultFollow={false}
      />
    )
    expect(html).toContain('data-slot="root"')
    expect(html).toContain('data-kumi-scope=""')
    expect(html).toContain('Starting library build in ESM mode')
    expect(html).toContain('data-slot="details"')
    expect(html).toContain('data-slot="follow-banner"')
  })
})
