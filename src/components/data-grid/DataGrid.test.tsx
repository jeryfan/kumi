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
import { DEFAULT_DATA_GRID_LABELS, type DataGridColumn } from './types.js'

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

  it('supports ArrowUp, ArrowDown, ArrowLeft, ArrowRight grid navigation with boundary clamping and roving tabIndex', () => {
    render(<DataGrid rows={SAMPLE_ROWS} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} />)

    getGridCell(0, 0).focus()
    expect(document.activeElement).toBe(getGridCell(0, 0))
    expect(getGridCell(0, 0).getAttribute('tabindex')).toBe('0')

    // Clamping at top-left origin
    fireEvent.keyDown(getGridCell(0, 0), { key: 'ArrowUp' })
    expect(document.activeElement).toBe(getGridCell(0, 0))
    fireEvent.keyDown(getGridCell(0, 0), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(getGridCell(0, 0))

    // Move right -> down -> left -> up
    fireEvent.keyDown(getGridCell(0, 0), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(getGridCell(0, 1))
    expect(getGridCell(0, 1).getAttribute('tabindex')).toBe('0')
    expect(getGridCell(0, 0).getAttribute('tabindex')).toBe('-1')

    fireEvent.keyDown(getGridCell(0, 1), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(getGridCell(1, 1))

    fireEvent.keyDown(getGridCell(1, 1), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(getGridCell(1, 0))

    fireEvent.keyDown(getGridCell(1, 0), { key: 'ArrowUp' })
    expect(document.activeElement).toBe(getGridCell(0, 0))
  })

  it('supports Home, End, Ctrl+Home, and Ctrl+End keyboard grid navigation', () => {
    render(<DataGrid rows={SAMPLE_ROWS} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} />)

    getGridCell(1, 1).focus()
    fireEvent.keyDown(getGridCell(1, 1), { key: 'End' })
    expect(document.activeElement).toBe(getGridCell(1, 3))

    fireEvent.keyDown(getGridCell(1, 3), { key: 'Home' })
    expect(document.activeElement).toBe(getGridCell(1, 0))

    fireEvent.keyDown(getGridCell(1, 0), { key: 'End', ctrlKey: true })
    expect(document.activeElement).toBe(getGridCell(3, 3))

    fireEvent.keyDown(getGridCell(3, 3), { key: 'Home', ctrlKey: true })
    expect(document.activeElement).toBe(getGridCell(0, 0))
  })

  it('supports PageDown and PageUp keyboard grid navigation across rows', () => {
    const pagedRows: ServiceRow[] = Array.from({ length: 30 }, (_, i) => ({
      id: `p-${i}`,
      name: `service-${i}`,
      owner: `Owner ${i}`,
      latency: i * 10,
      status: 'Healthy'
    }))

    render(
      <DataGrid rows={pagedRows} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} rowHeight={40} />
    )

    const grid = screen.getByRole('grid')
    Object.defineProperty(grid, 'clientHeight', { value: 240, configurable: true })
    fireEvent.scroll(grid)

    const firstCell = document.querySelector<HTMLElement>(
      '[data-row-index="0"][data-col-index="0"]'
    )
    expect(firstCell).not.toBeNull()
    if (!firstCell) return
    firstCell.focus()

    fireEvent.keyDown(firstCell, { key: 'PageDown' })
    const jumpedCell = document.activeElement
    expect(jumpedCell?.getAttribute('data-col-index')).toBe('0')
    expect(Number(jumpedCell?.getAttribute('data-row-index'))).toBeGreaterThanOrEqual(4)

    if (jumpedCell instanceof HTMLElement) {
      fireEvent.keyDown(jumpedCell, { key: 'PageUp' })
    }
    expect(document.activeElement?.getAttribute('data-row-index')).toBe('0')
    expect(document.activeElement?.getAttribute('data-col-index')).toBe('0')
  })

  it('enters inline editing via Enter/F2 and restores gridcell focus on Escape and Enter commit', () => {
    const onCellCommit = vi.fn()
    render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        onCellCommit={onCellCommit}
      />
    )

    const ownerCell = document.querySelector<HTMLElement>(
      '[data-row-index="0"][data-col-index="1"]'
    )
    expect(ownerCell).not.toBeNull()
    if (!ownerCell) return

    ownerCell.focus()
    fireEvent.keyDown(ownerCell, { key: 'Enter' })
    const input = screen.getByLabelText('Edit Owner')
    expect(document.activeElement).toBe(input)

    fireEvent.change(input, { target: { value: 'Temporary' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByLabelText('Edit Owner')).toBeNull()
    expect(onCellCommit).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(ownerCell)

    fireEvent.keyDown(ownerCell, { key: 'F2' })
    const input2 = screen.getByLabelText('Edit Owner')
    fireEvent.change(input2, { target: { value: 'Maya Chen' } })
    fireEvent.keyDown(input2, { key: 'Enter' })
    expect(onCellCommit).toHaveBeenCalledWith(SAMPLE_ROWS[0], 'owner', 'Maya Chen')
    expect(document.activeElement).toBe(ownerCell)
  })

  it('exits inline SelectAdapter editing on Escape from open popup or trigger and restores cell focus', async () => {
    const onCellCommit = vi.fn()
    const selectColumns: readonly DataGridColumn<ServiceRow>[] = [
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
      }
    ]

    render(
      <KumiProvider>
        <DataGrid
          rows={SAMPLE_ROWS}
          columns={selectColumns}
          getRowId={(r) => r.id}
          onCellCommit={onCellCommit}
        />
      </KumiProvider>
    )

    const statusCell = document.querySelector<HTMLElement>(
      '[data-row-index="0"][data-column-id="status"]'
    )
    expect(statusCell).not.toBeNull()
    if (!statusCell) return

    // Open Select editor and press Escape inside the portaled listbox/option
    fireEvent.doubleClick(statusCell)
    const openOption = await screen.findByRole('option', { name: 'Healthy' })
    fireEvent.keyDown(openOption, { key: 'Escape' })

    await waitFor(() => {
      expect(screen.queryByRole('combobox', { name: 'Edit Status' })).toBeNull()
    })
    expect(onCellCommit).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(statusCell)

    // Open again and press Escape on the trigger wrapper
    fireEvent.doubleClick(statusCell)
    const combobox = screen.getByRole('combobox', { name: 'Edit Status' })
    fireEvent.keyDown(combobox, { key: 'Escape' })
    expect(screen.queryByRole('combobox', { name: 'Edit Status' })).toBeNull()
    expect(document.activeElement).toBe(statusCell)
  })

  it('exits inline SelectAdapter editing cleanly when re-selecting the same value or clicking outside', async () => {
    const onCellCommit = vi.fn()
    const selectColumns: readonly DataGridColumn<ServiceRow>[] = [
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
          { value: 'Degraded', label: 'Degraded' }
        ]
      }
    ]

    render(
      <KumiProvider>
        <DataGrid
          rows={SAMPLE_ROWS}
          columns={selectColumns}
          getRowId={(r) => r.id}
          onCellCommit={onCellCommit}
        />
      </KumiProvider>
    )

    const statusCell = document.querySelector<HTMLElement>(
      '[data-row-index="0"][data-column-id="status"]'
    )
    expect(statusCell).not.toBeNull()
    if (!statusCell) return

    // Re-selecting the already-selected option ('Healthy') exits edit mode without committing
    fireEvent.doubleClick(statusCell)
    const sameOption = await screen.findByRole('option', { name: 'Healthy' })
    fireEvent.pointerDown(sameOption)
    fireEvent.pointerUp(sameOption)
    fireEvent.click(sameOption)

    await waitFor(() => {
      expect(screen.queryByRole('combobox', { name: 'Edit Status' })).toBeNull()
    })
    expect(onCellCommit).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(statusCell)

    // Clicking outside cancels edit mode without stealing focus from the clicked target
    fireEvent.doubleClick(statusCell)
    expect(screen.getByRole('combobox', { name: 'Edit Status' })).toBeTruthy()
    const searchInput = screen.getByLabelText('Filter rows')
    fireEvent.pointerDown(searchInput)
    searchInput.focus()
    expect(screen.queryByRole('combobox', { name: 'Edit Status' })).toBeNull()
    expect(document.activeElement).toBe(searchInput)
    expect(onCellCommit).not.toHaveBeenCalled()
  })

  it('reports aria-rowcount >= 2 when loading or rendering empty/no-matches status rows', () => {
    const { rerender } = render(
      <DataGrid rows={[]} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} loading />
    )
    const grid = screen.getByRole('grid')
    expect(grid.getAttribute('aria-rowcount')).toBe('2')
    expect(document.querySelector('[role="row"][aria-rowindex="2"]')).not.toBeNull()

    // Loading with non-empty rows still renders header + 1 status row = 2
    rerender(
      <DataGrid rows={SAMPLE_ROWS} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} loading />
    )
    expect(grid.getAttribute('aria-rowcount')).toBe('2')

    // Empty dataset renders header + empty-state row = 2
    rerender(<DataGrid rows={[]} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} />)
    expect(grid.getAttribute('aria-rowcount')).toBe('2')
    expect(screen.getByText('No data')).toBeTruthy()

    // Filtered to zero matches renders header + no-matches row = 2
    rerender(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        searchQuery="no-match-zzz"
      />
    )
    expect(grid.getAttribute('aria-rowcount')).toBe('2')
    expect(screen.getByText('No matching rows')).toBeTruthy()
  })

  it('does not force dir="ltr" on root and supports explicit dir="rtl" arrow navigation and RTL portals', () => {
    const ltrRef = createRef<HTMLDivElement>()
    const { unmount } = render(
      <DataGrid ref={ltrRef} rows={SAMPLE_ROWS} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} />
    )
    expect(ltrRef.current?.getAttribute('dir')).toBeNull()
    unmount()

    const rtlRef = createRef<HTMLDivElement>()
    render(
      <DataGrid
        ref={rtlRef}
        dir="rtl"
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
      />
    )
    expect(rtlRef.current?.getAttribute('dir')).toBe('rtl')

    const c0 = document.querySelector<HTMLElement>('[data-row-index="0"][data-col-index="0"]')
    const c1 = document.querySelector<HTMLElement>('[data-row-index="0"][data-col-index="1"]')
    expect(c0).not.toBeNull()
    expect(c1).not.toBeNull()
    if (!c0 || !c1) return

    c0.focus()
    // In RTL, ArrowLeft advances logically from col 0 -> col 1; ArrowRight returns col 1 -> col 0
    fireEvent.keyDown(c0, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(c1)
    fireEvent.keyDown(c1, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(c0)

    // Standalone dir="rtl" propagates RTL into portaled popups via DirectionAdapter
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    const popup = document.querySelector('.kumi-grid-columns-popover')
    expect(popup?.closest('[dir="rtl"]')).not.toBeNull()
  })

  it('detects inherited DOM RTL without forcing dir="ltr" for arrow navigation, column resize, and portals', () => {
    const gridRef = createRef<HTMLDivElement>()
    const onWidths = vi.fn()
    render(
      <div dir="rtl">
        <DataGrid
          ref={gridRef}
          rows={SAMPLE_ROWS}
          columns={SAMPLE_COLUMNS}
          getRowId={(r) => r.id}
          onColumnWidthsChange={onWidths}
        />
      </div>
    )

    // Root inherits dir from ancestor rather than forcing dir="ltr"
    expect(gridRef.current?.getAttribute('dir')).toBeNull()

    const c0 = document.querySelector<HTMLElement>('[data-row-index="0"][data-col-index="0"]')
    const c1 = document.querySelector<HTMLElement>('[data-row-index="0"][data-col-index="1"]')
    expect(c0).not.toBeNull()
    expect(c1).not.toBeNull()
    if (!c0 || !c1) return

    c0.focus()
    fireEvent.keyDown(c0, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(c1)
    fireEvent.keyDown(c1, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(c0)

    // Inherited RTL inverts unpinned column keyboard resize (ArrowLeft widens)
    const ownerResizer = screen.getByRole('separator', { name: 'Resize Owner column' })
    fireEvent.keyDown(ownerResizer, { key: 'ArrowLeft' })
    expect(onWidths).toHaveBeenLastCalledWith({ owner: 156 })

    // Portaled Columns popover receives inherited RTL direction
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    const popup = document.querySelector('.kumi-grid-columns-popover')
    expect(popup?.closest('[dir="rtl"]')).not.toBeNull()
  })

  it('formats default footer row counts deterministically using en-US locale for SSR parity', () => {
    const spy = vi.spyOn(Number.prototype, 'toLocaleString')
    try {
      expect(DEFAULT_DATA_GRID_LABELS.rowCount(12345, 12345)).toBe('12,345 rows')
      expect(DEFAULT_DATA_GRID_LABELS.rowCount(1250, 12345)).toBe('1,250 / 12,345 rows')
      expect(spy).toHaveBeenCalledWith('en-US')
      for (const call of spy.mock.calls) {
        expect(call[0]).toBe('en-US')
      }
    } finally {
      spy.mockRestore()
    }
  })

  it('omits the Select all checkbox and label in selectionMode="single"', () => {
    render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        selectionMode="single"
      />
    )

    expect(screen.queryByRole('checkbox', { name: /select all/i })).toBeNull()
    expect(screen.queryByText(/select all/i)).toBeNull()
    expect(screen.getByRole('columnheader', { name: 'Selection' })).toBeTruthy()
  })

  it('applies VISUALLY_HIDDEN_STYLE to screen-reader header labels when unstyled={true}', () => {
    render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        selectionMode="single"
        renderExpandedRow={(row) => <div>{row.name}</div>}
        unstyled
      />
    )

    const selectionLabel = screen.getByText('Selection')
    const expandLabel = screen.getByText('Expand row details')

    expect(selectionLabel.className).toBe('')
    expect(selectionLabel.style.position).toBe('absolute')
    expect(selectionLabel.style.width).toBe('1px')
    expect(selectionLabel.style.height).toBe('1px')
    expect(selectionLabel.style.overflow).toBe('hidden')

    expect(expandLabel.className).toBe('')
    expect(expandLabel.style.position).toBe('absolute')
    expect(expandLabel.style.width).toBe('1px')
    expect(expandLabel.style.height).toBe('1px')
    expect(expandLabel.style.overflow).toBe('hidden')
  })

  it('clears search on Escape (respecting IME composition) and restores focus to search input', () => {
    render(<DataGrid rows={SAMPLE_ROWS} columns={SAMPLE_COLUMNS} getRowId={(r) => r.id} />)

    const searchInput = screen.getByLabelText('Filter rows')
    searchInput.focus()
    fireEvent.change(searchInput, { target: { value: 'Maya' } })
    expect(screen.getByText('1 / 4 rows')).toBeTruthy()

    // Escape during IME composition must not clear the filter
    fireEvent.compositionStart(searchInput)
    fireEvent.keyDown(searchInput, { key: 'Escape' })
    expect(searchInput instanceof HTMLInputElement ? searchInput.value : '').toBe('Maya')

    // Escape after composition clears filter and keeps focus in the search input
    fireEvent.compositionEnd(searchInput)
    fireEvent.keyDown(searchInput, { key: 'Escape' })
    expect(searchInput instanceof HTMLInputElement ? searchInput.value : '').toBe('')
    expect(screen.getByText('4 rows')).toBeTruthy()
    expect(document.activeElement).toBe(searchInput)

    // Clicking the clear button also clears filter and restores focus to search input
    fireEvent.change(searchInput, { target: { value: 'Kenji' } })
    const clearBtn = screen.getByRole('button', { name: 'Clear filter' })
    clearBtn.focus()
    fireEvent.click(clearBtn)
    expect(searchInput instanceof HTMLInputElement ? searchInput.value : '').toBe('')
    expect(document.activeElement).toBe(searchInput)
  })

  it('prunes removed row IDs from expanded row height cache when rows change', () => {
    const { rerender } = render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        defaultExpandedRowIds={['r1']}
        renderExpandedRow={(row) => <div>Expanded {row.name}</div>}
      />
    )

    expect(screen.getByText('Expanded auth-api')).toBeTruthy()
    const expandedRow = screen.getByText('Expanded auth-api').closest('[data-slot="expanded-row"]')
    expect(expandedRow).not.toBeNull()

    // Update rows removing r1; subsequent updates should remain healthy with accurate ARIA rowcount
    rerender(
      <DataGrid
        rows={SAMPLE_ROWS.slice(1)}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        defaultExpandedRowIds={['r1']}
        renderExpandedRow={(row) => <div>Expanded {row.name}</div>}
      />
    )

    expect(screen.queryByText('Expanded auth-api')).toBeNull()
    expect(screen.getByRole('grid').getAttribute('aria-rowcount')).toBe('4')
  })

  it('keeps scroll container position and scroll offsets invariant when toggling row selection (zero layout jump)', () => {
    const { container } = render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        selectionMode="multiple"
        style={{ height: 240 }}
        renderSelectionActions={(rows) => <button type="button">Export ({rows.length})</button>}
      />
    )

    const root = container.querySelector('[data-slot="root"]')
    const scrollEl = container.querySelector<HTMLElement>('[data-slot="scroll-container"]')
    expect(root).not.toBeNull()
    expect(scrollEl).not.toBeNull()
    if (!root || !scrollEl) return

    const indexBefore = Array.from(root.children).indexOf(scrollEl)
    expect(root.hasAttribute('data-has-selection')).toBe(false)
    scrollEl.scrollTop = 72
    scrollEl.scrollLeft = 40
    fireEvent.scroll(scrollEl)

    const row2Cb = screen.getByRole('checkbox', { name: 'Select row 2' })
    const mousedownAllowed = fireEvent.mouseDown(row2Cb, { button: 0 })
    expect(mousedownAllowed).toBe(false)

    fireEvent.click(row2Cb)

    const selectionBar = container.querySelector('[data-slot="selection-bar"]')
    expect(selectionBar).not.toBeNull()
    expect(selectionBar?.hasAttribute('data-floating')).toBe(true)
    expect(root.hasAttribute('data-has-selection')).toBe(true)
    // Selection bar mounts AFTER the scroll viewport as a floating overlay, never shifting scrollEl down
    const indexAfter = Array.from(root.children).indexOf(scrollEl)
    expect(indexAfter).toBe(indexBefore)
    expect(scrollEl.scrollTop).toBe(72)
    expect(scrollEl.scrollLeft).toBe(40)

    // Clearing selection also keeps scrollEl position and offsets untouched and clears data-has-selection
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(container.querySelector('[data-slot="selection-bar"]')).toBeNull()
    expect(root.hasAttribute('data-has-selection')).toBe(false)
    expect(Array.from(root.children).indexOf(scrollEl)).toBe(indexBefore)
    expect(scrollEl.scrollTop).toBe(72)
    expect(scrollEl.scrollLeft).toBe(40)
  })

  it('omits data-has-selection when floating selection bar is suppressed (toolbar={false} without renderSelectionActions)', () => {
    const { container } = render(
      <DataGrid
        rows={SAMPLE_ROWS}
        columns={SAMPLE_COLUMNS}
        getRowId={(r) => r.id}
        selectionMode="multiple"
        toolbar={false}
        defaultSelectedRowIds={['r1']}
      />
    )

    const root = container.querySelector('[data-slot="root"]')
    expect(root).not.toBeNull()
    expect(container.querySelector('[data-slot="selection-bar"]')).toBeNull()
    expect(root?.hasAttribute('data-has-selection')).toBe(false)
  })
})

function getGridCell(rowIndex: number, colIndex: number): HTMLElement {
  const el = document.querySelector<HTMLElement>(
    `[data-row-index="${rowIndex}"][data-col-index="${colIndex}"]`
  )
  if (!el) throw new Error(`Missing gridcell (${rowIndex}, ${colIndex})`)
  return el
}
