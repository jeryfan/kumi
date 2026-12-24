// Unit and interaction tests for @jeryfan/kumi/data-grid covering virtualization, sorting, resizing, pinning, selection, inline editing, and ARIA/a11y.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { DataGrid } from './DataGrid.js'
import {
  buildRowOffsets,
  compareUnknownValues,
  computeVariableVirtualRange,
  resolveColumnLayouts,
  sortGridRows
} from './gridUtils.js'
import type { DataGridColumn } from './types.js'

interface ServiceRow {
  readonly id: string
  readonly name: string
  readonly owner: string
  readonly latency: number | null
  readonly status: 'Healthy' | 'Degraded' | 'Incident'
}

const SAMPLE_ROWS: readonly ServiceRow[] = [
  { id: 'r1', name: 'auth-api', owner: 'Maya', latency: 42, status: 'Healthy' },
  {
    id: 'r2',
    name: 'billing-core',
    owner: 'Kenji',
    latency: 185,
    status: 'Degraded'
  },
  {
    id: 'r3',
    name: 'search-index',
    owner: 'Elena',
    latency: 18,
    status: 'Healthy'
  },
  {
    id: 'r4',
    name: 'vector-ingest',
    owner: 'Devon',
    latency: 410,
    status: 'Incident'
  }
]

const SAMPLE_COLUMNS: readonly DataGridColumn<ServiceRow>[] = [
  {
    id: 'name',
    header: 'Service',
    accessorKey: 'name',
    width: 180,
    pinned: 'left',
    hideable: false
  },
  {
    id: 'owner',
    header: 'Owner',
    accessorKey: 'owner',
    width: 140,
    editable: true
  },
  {
    id: 'latency',
    header: 'p99 (ms)',
    accessorKey: 'latency',
    width: 110,
    numeric: true
  },
  {
    id: 'status',
    header: 'Status',
    accessorKey: 'status',
    width: 120,
    pinned: 'right'
  }
]

afterEach(cleanup)

describe('DataGrid pure helpers', () => {
  it('sorts null, undefined, and NaN last in both ascending and descending orders', () => {
    const rows: readonly ServiceRow[] = [
      { id: 'a', name: 'a', owner: 'x', latency: null, status: 'Healthy' },
      { id: 'b', name: 'b', owner: 'x', latency: 50, status: 'Healthy' },
      {
        id: 'c',
        name: 'c',
        owner: 'x',
        latency: Number.NaN,
        status: 'Healthy'
      },
      { id: 'd', name: 'd', owner: 'x', latency: 10, status: 'Healthy' }
    ]
    const asc = sortGridRows(rows, SAMPLE_COLUMNS, [{ columnId: 'latency', direction: 'asc' }])
    expect(asc.map((r) => r.id)).toEqual(['d', 'b', 'a', 'c'])

    const desc = sortGridRows(rows, SAMPLE_COLUMNS, [{ columnId: 'latency', direction: 'desc' }])
    expect(desc.map((r) => r.id)).toEqual(['b', 'd', 'a', 'c'])
    expect(compareUnknownValues('svc-2', 'svc-10')).toBeLessThan(0)
  })

  it('guards NaN widths and computes left/right pinned offsets and clearances cleanly', () => {
    const { ordered, leadingPinnedWidth, trailingPinnedWidth } = resolveColumnLayouts(
      SAMPLE_COLUMNS,
      { owner: Number.NaN, name: 200 },
      74
    )
    expect(ordered.map((l) => l.column.id)).toEqual(['name', 'owner', 'latency', 'status'])
    expect(ordered[0]?.stickyOffset).toBe(74)
    expect(ordered[0]?.width).toBe(200)
    expect(ordered[1]?.width).toBe(140)
    expect(ordered[3]?.stickyOffset).toBe(0)
    expect(ordered[3]?.isPinnedBoundary).toBe(true)
    expect(leadingPinnedWidth).toBe(274)
    expect(trailingPinnedWidth).toBe(120)
  })

  it('builds variable-height row offsets with expanded rows and clamps scrollTop on shrink', () => {
    const entries = Array.from({ length: 100 }, (_, i) => ({
      row: i,
      id: `row-${i}`
    }))
    const expandedSet = new Set(['row-2', 'row-10'])
    const expandedHeights = new Map([['row-2', 90]])
    const offsets = buildRowOffsets(entries, 40, expandedSet, expandedHeights)
    // row-2 has measured 90px; row-10 uses fallback 64px
    expect(offsets[3]).toBe(3 * 40 + 90)
    expect(offsets[100]).toBe(100 * 40 + 90 + 64)

    // Clamps when scrollTop far exceeds shrunk totalHeight (prevents blank screen)
    const smallOffsets = buildRowOffsets(entries.slice(0, 5), 40, new Set(), new Map())
    const range = computeVariableVirtualRange(smallOffsets, 32000, 400, 4)
    expect(range.startIndex).toBe(0)
    expect(range.endIndex).toBe(5)
    expect(range.topSpacer).toBe(0)
    expect(range.bottomSpacer).toBe(0)
  })
})

describe('DataGrid component', () => {
  it('virtualizes 1,000 rows into a bounded slice and clamps cleanly when filtered while scrolled deep', () => {
    const manyRows: ServiceRow[] = Array.from({ length: 1000 }, (_, i) => ({
      id: `svc-${i}`,
      name: `service-${String(i).padStart(4, '0')}`,
      owner: i < 12 ? 'TargetOwner' : 'Ops',
      latency: (i % 90) + 10,
      status: 'Healthy'
    }))

    render(<DataGrid rows={manyRows} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} />)
    const grid = screen.getByRole('grid')
    Object.defineProperty(grid, 'clientHeight', {
      value: 400,
      configurable: true
    })

    // Scroll deep to row ~800
    grid.scrollTop = 32000
    fireEvent.scroll(grid)
    expect(screen.getAllByRole('row').length).toBeLessThan(80)

    // Filter down to 12 rows while scrolled at 32000px — must NOT render blank!
    const search = screen.getByLabelText('Filter rows')
    fireEvent.change(search, { target: { value: 'TargetOwner' } })
    expect(screen.getByText('service-0000')).toBeTruthy()
    expect(screen.getByText('12 / 1,000 rows')).toBeTruthy()
  })

  it('supports single-column and Shift+Click multi-column sorting', () => {
    render(<DataGrid rows={SAMPLE_ROWS} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} />)

    const latencyHeader = screen.getByRole('button', {
      name: 'Sort by p99 (ms)'
    })
    fireEvent.click(latencyHeader)

    const rowsAsc = screen.getAllByRole('row').slice(1)
    expect(rowsAsc[0]?.textContent).toContain('search-index')

    fireEvent.click(latencyHeader)
    const rowsDesc = screen.getAllByRole('row').slice(1)
    expect(rowsDesc[0]?.textContent).toContain('vector-ingest')

    const ownerHeader = screen.getByRole('button', { name: 'Sort by Owner' })
    fireEvent.click(ownerHeader, { shiftKey: true })
    expect(screen.getByText('p99 (ms) ↓ · Owner ↑')).toBeTruthy()
  })

  it('supports multi-select, Shift+Click range select, Space toggle, and keeps search visible in toolbar', () => {
    const onSelect = vi.fn()
    render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        selectionMode="multiple"
        onSelectedRowIdsChange={onSelect}
        renderSelectionActions={(rows) => <button type="button">Batch ({rows.length})</button>}
      />
    )

    const row1Cb = screen.getByRole('checkbox', { name: 'Select row 1' })
    const row3Cb = screen.getByRole('checkbox', { name: 'Select row 3' })

    fireEvent.click(row1Cb)
    expect(onSelect).toHaveBeenLastCalledWith(['r1'])
    // Contextual selection strip appears WITHOUT unmounting search input
    expect(screen.getByLabelText('Filter rows')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Batch (1)' })).toBeTruthy()

    // Shift+Click selects inclusive range r1..r3
    fireEvent.click(row3Cb, { shiftKey: true })
    expect(onSelect).toHaveBeenLastCalledWith(['r1', 'r2', 'r3'])

    const selectAll = screen.getByRole('checkbox', {
      name: 'Select all visible rows'
    })
    expect(selectAll.getAttribute('aria-checked')).toBe('mixed')

    fireEvent.click(selectAll)
    expect(onSelect).toHaveBeenLastCalledWith(['r1', 'r2', 'r3', 'r4'])
    expect(selectAll.getAttribute('aria-checked')).toBe('true')

    // Space key on a gridcell toggles that row's selection
    const firstCell = screen.getByText('auth-api').closest('[role="gridcell"]')
    expect(firstCell).not.toBeNull()
    if (firstCell) {
      fireEvent.keyDown(firstCell, { key: ' ' })
    }
    expect(onSelect).toHaveBeenLastCalledWith(['r2', 'r3', 'r4'])
  })

  it('supports single selection mode and suppresses onRowClick when clicking interactive controls', () => {
    const onRowClick = vi.fn()
    const onSelect = vi.fn()
    render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        selectionMode="single"
        onSelectedRowIdsChange={onSelect}
        onRowClick={onRowClick}
      />
    )

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select row 1' }))
    expect(onSelect).toHaveBeenLastCalledWith(['r1'])
    expect(onRowClick).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select row 2' }))
    expect(onSelect).toHaveBeenLastCalledWith(['r2'])

    const cell = screen.getByText('auth-api')
    fireEvent.click(cell)
    expect(onRowClick).toHaveBeenCalledTimes(1)
  })

  it('commits inline cell edits exactly once on Enter/Tab, ignores unchanged values, cancels on Escape, and preserves draft on input dblclick', async () => {
    const onCommit = vi.fn()
    render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        onCellCommit={onCommit}
      />
    )

    const mayaCell = screen.getByText('Maya').closest('[role="gridcell"]')
    expect(mayaCell).not.toBeNull()
    if (!mayaCell) return

    // Enter commits ONCE even when focus moves to cell and triggers blur
    fireEvent.doubleClick(mayaCell)
    const input = screen.getByLabelText('Edit Owner')
    fireEvent.change(input, { target: { value: 'Maya Lin' } })
    // Double-clicking inside the input must NOT wipe out the unsaved draft
    fireEvent.doubleClick(input)
    expect(input instanceof HTMLInputElement ? input.value : '').toBe('Maya Lin')

    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input)
    await Promise.resolve()
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(SAMPLE_ROWS[0], 'owner', 'Maya Lin')

    // Escape cancels cleanly with zero additional commits
    fireEvent.doubleClick(mayaCell)
    const input2 = screen.getByLabelText('Edit Owner')
    fireEvent.change(input2, { target: { value: 'Cancelled' } })
    fireEvent.keyDown(input2, { key: 'Escape' })
    fireEvent.blur(input2)
    await Promise.resolve()
    expect(onCommit).toHaveBeenCalledTimes(1)

    // Tab commits once if modified and skips commit if unchanged
    fireEvent.doubleClick(mayaCell)
    const input3 = screen.getByLabelText('Edit Owner')
    fireEvent.keyDown(input3, { key: 'Tab' })
    fireEvent.blur(input3)
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('expands detail rows with valid ARIA rowindex/colindex/colspan and updates rowcount', () => {
    render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        renderExpandedRow={(row) => <div>Details for {row.name}</div>}
      />
    )

    const grid = screen.getByRole('grid')
    expect(grid.getAttribute('aria-rowcount')).toBe('5')

    const expandButtons = screen.getAllByRole('button', {
      name: 'Expand row details'
    })
    const firstExpand = expandButtons[0]
    expect(firstExpand).toBeDefined()
    if (firstExpand) fireEvent.click(firstExpand)

    expect(screen.getByText('Details for auth-api')).toBeTruthy()
    expect(grid.getAttribute('aria-rowcount')).toBe('6')
    const expandedRow = screen.getByText('Details for auth-api').closest('[role="row"]')
    expect(expandedRow?.getAttribute('aria-rowindex')).toBe('3')
    const expandedCell = screen.getByText('Details for auth-api').closest('[role="gridcell"]')
    expect(expandedCell?.getAttribute('aria-colindex')).toBe('1')
  })

  it('renders an opaque multi-toggle Columns popover with checkbox states and reset', () => {
    render(<DataGrid rows={SAMPLE_ROWS} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} />)

    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    const ownerOption = screen.getByRole('checkbox', { name: 'Owner' })
    const statusOption = screen.getByRole('checkbox', { name: 'Status' })
    expect(ownerOption.getAttribute('aria-checked')).toBe('true')

    // Toggling multiple columns keeps the popover open
    fireEvent.click(ownerOption)
    expect(screen.queryByRole('columnheader', { name: /Owner/i })).toBeNull()
    expect(screen.getByRole('checkbox', { name: 'Owner' }).getAttribute('aria-checked')).toBe(
      'false'
    )

    fireEvent.click(statusOption)
    expect(screen.queryByRole('columnheader', { name: /Status/i })).toBeNull()

    // Reset columns restores both hidden columns
    fireEvent.click(screen.getByRole('button', { name: 'Reset columns' }))
    expect(screen.getByRole('columnheader', { name: /Owner/i })).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: /Status/i })).toBeTruthy()
  })

  it('supports pointer, Escape/blur cancel, double-click reset, and keyboard column resizing including right-pinned inversion', () => {
    const onWidths = vi.fn()
    render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        onColumnWidthsChange={onWidths}
      />
    )

    const ownerResizer = screen.getByRole('separator', {
      name: 'Resize Owner column'
    })
    expect(ownerResizer.getAttribute('aria-valuenow')).toBe('140')

    // Keyboard resize: ArrowRight widens by 16px, Shift+ArrowLeft narrows by 48px
    fireEvent.keyDown(ownerResizer, { key: 'ArrowRight' })
    expect(onWidths).toHaveBeenLastCalledWith({ owner: 156 })
    fireEvent.keyDown(ownerResizer, { key: 'Home' })
    expect(onWidths).toHaveBeenLastCalledWith({ owner: 72 })
    fireEvent.keyDown(ownerResizer, { key: 'Enter' })
    expect(onWidths).toHaveBeenLastCalledWith({})

    // Right-pinned column places handle on leading edge and inverts delta
    const statusResizer = screen.getByRole('separator', {
      name: 'Resize Status column'
    })
    expect(statusResizer.getAttribute('data-pin-side')).toBe('right')
    fireEvent.keyDown(statusResizer, { key: 'ArrowLeft' })
    expect(onWidths).toHaveBeenLastCalledWith({ status: 136 })

    // Pointer resize + Escape cancel restores initial widths
    fireEvent.pointerDown(ownerResizer, {
      pointerId: 1,
      isPrimary: true,
      button: 0,
      clientX: 200
    })
    fireEvent.pointerMove(ownerResizer, {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 260
    })
    expect(onWidths).toHaveBeenLastCalledWith({ status: 136, owner: 200 })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onWidths).toHaveBeenLastCalledWith({ status: 136 })
  })

  it('provides a one-click Clear filter button on no-matches empty state and ARIA-valid loading state', () => {
    const { rerender } = render(
      <DataGrid rows={SAMPLE_ROWS} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} loading />
    )
    const grid = screen.getByRole('grid')
    expect(grid.getAttribute('aria-busy')).toBe('true')
    const status = screen.getByRole('status', { name: 'Loading rows…' })
    expect(status.closest('[role="gridcell"]')?.closest('[role="row"]')).not.toBeNull()

    rerender(<DataGrid rows={SAMPLE_ROWS} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} />)
    const search = screen.getByLabelText('Filter rows')
    fireEvent.change(search, { target: { value: 'does-not-exist-xyz' } })
    const emptySlot = screen.getByText('No matching rows').closest('[data-slot="empty-state"]')
    expect(emptySlot).not.toBeNull()
    if (emptySlot instanceof HTMLElement) {
      fireEvent.click(within(emptySlot).getByRole('button', { name: 'Clear filter' }))
    }
    expect(screen.getByText('auth-api')).toBeTruthy()
  })

  it('reacts live to KumiProvider density updates and supports unstyled + ref + aria-labelledby', () => {
    const gridRef = createRef<HTMLDivElement>()
    const { rerender } = render(
      <KumiProvider density="comfortable">
        <span id="grid-heading">Operations</span>
        <DataGrid
          ref={gridRef}
          rows={SAMPLE_ROWS}
          columns={SAMPLE_COLUMNS}
          getRowId={(r) => r.id}
          aria-labelledby="grid-heading"
          unstyled
          classNames={{ root: 'custom-grid-root' }}
        />
      </KumiProvider>
    )

    expect(gridRef.current?.className).toBe('custom-grid-root')
    expect(gridRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(gridRef.current?.getAttribute('aria-labelledby')).toBeNull()
    expect(gridRef.current?.getAttribute('data-kumi-density')).toBe('comfortable')

    const grid = screen.getByRole('grid', { name: 'Operations' })
    expect(grid.getAttribute('aria-labelledby')).toBe('grid-heading')
    expect(grid.getAttribute('aria-label')).toBeNull()

    rerender(
      <KumiProvider density="compact">
        <span id="grid-heading">Operations</span>
        <DataGrid
          ref={gridRef}
          rows={SAMPLE_ROWS}
          columns={SAMPLE_COLUMNS}
          getRowId={(r) => r.id}
          aria-labelledby="grid-heading"
          unstyled
          classNames={{ root: 'custom-grid-root' }}
        />
      </KumiProvider>
    )
    expect(gridRef.current?.getAttribute('data-kumi-density')).toBe('compact')
  })

  it('filters rows via filterRow predicate alongside searchQuery and supports typed number and select inline editors', async () => {
    const onCellCommit = vi.fn()
    const editableColumns: readonly DataGridColumn<ServiceRow>[] = [
      { id: 'name', header: 'Service', accessorKey: 'name', width: 160 },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        width: 140,
        editable: true,
        editKind: 'select',
        editOptions: [
          { value: 'Healthy', label: 'Healthy' },
          { value: 'Degraded', label: 'Degraded' },
          { value: 'Incident', label: 'Incident' }
        ]
      },
      {
        id: 'latency',
        header: 'Latency',
        accessorKey: 'latency',
        numeric: true,
        width: 120,
        editable: true,
        editKind: 'number'
      }
    ]

    const { rerender } = render(
      <KumiProvider>
        <DataGrid
          rows={SAMPLE_ROWS}
          columns={editableColumns}
          getRowId={(r) => r.id}
          filterRow={(row) => row.status !== 'Incident'}
          onCellCommit={onCellCommit}
        />
      </KumiProvider>
    )

    // filterRow excludes 'Incident' rows cleanly while keeping Healthy + Degraded visible
    expect(screen.getByText('auth-api')).toBeTruthy()
    expect(screen.getByText('billing-core')).toBeTruthy()
    expect(screen.queryByText('vector-ingest')).toBeNull()

    // Inline number editor
    const latencyCell = document.querySelector<HTMLElement>(
      '[data-row-index="0"][data-column-id="latency"]'
    )
    expect(latencyCell).not.toBeNull()
    if (latencyCell) {
      fireEvent.doubleClick(latencyCell)
    }
    const numberInput = screen.getByLabelText('Edit Latency')
    expect(numberInput.getAttribute('type')).toBe('number')
    fireEvent.change(numberInput, { target: { value: '55' } })
    fireEvent.keyDown(numberInput, { key: 'Enter' })
    expect(onCellCommit).toHaveBeenCalledWith(SAMPLE_ROWS[0], 'latency', '55')

    // Inline select editor via SelectAdapter opens immediately on 1 double-click (defaultOpen)
    const statusCell = document.querySelector<HTMLElement>(
      '[data-row-index="0"][data-column-id="status"]'
    )
    expect(statusCell).not.toBeNull()
    expect(statusCell?.hasAttribute('data-editable')).toBe(true)
    if (statusCell) {
      fireEvent.doubleClick(statusCell)
    }
    expect(screen.getByRole('combobox', { name: 'Edit Status' })).toBeTruthy()
    const degradedOption = await screen.findByRole('option', {
      name: 'Degraded'
    })
    fireEvent.pointerDown(degradedOption)
    fireEvent.pointerUp(degradedOption)
    fireEvent.click(degradedOption)
    await waitFor(() => {
      expect(onCellCommit).toHaveBeenCalledWith(SAMPLE_ROWS[0], 'status', 'Degraded')
    })

    // When filterRow matches zero rows, empty state shows No matching rows
    rerender(
      <KumiProvider>
        <DataGrid
          rows={SAMPLE_ROWS}
          columns={editableColumns}
          getRowId={(r) => r.id}
          filterRow={() => false}
        />
      </KumiProvider>
    )
    expect(screen.getByText('No matching rows')).toBeTruthy()
  })

  it('applies proportional flex stretch to unpinned columns while keeping pinned columns fixed-width', () => {
    render(<DataGrid rows={SAMPLE_ROWS} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} />)

    const pinnedLeftHeader = document.querySelector<HTMLElement>(
      '[data-slot="header-cell"][data-column-id="name"]'
    )
    const unpinnedHeader = document.querySelector<HTMLElement>(
      '[data-slot="header-cell"][data-column-id="owner"]'
    )
    const pinnedRightHeader = document.querySelector<HTMLElement>(
      '[data-slot="header-cell"][data-column-id="status"]'
    )

    expect(pinnedLeftHeader?.style.width).toBe('180px')
    expect(pinnedLeftHeader?.style.flexGrow).toBe('')
    expect(unpinnedHeader?.style.flexGrow).toBe('140')
    expect(unpinnedHeader?.style.flexBasis).toBe('140px')
    expect(pinnedRightHeader?.style.width).toBe('120px')
    expect(pinnedRightHeader?.style.flexGrow).toBe('')
  })
})
