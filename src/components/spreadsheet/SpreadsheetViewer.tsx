// Virtualized 2D XLSX/CSV/TSV spreadsheet viewer with optional Web Worker parsing, safe buffer copying, multi-sheet tabs, and cell find.
import { Table2, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type UIEvent as ReactUIEvent
} from 'react'
import { IconButtonAdapter, ModalOverlayAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx } from '../../utils/index.js'
import {
  copyToArrayBuffer,
  createViewerRegistry,
  FileViewer,
  getResourceExtension,
  isAbortError,
  normalizeMimeType,
  readSourceAsBytes,
  useViewerFindMatch,
  useViewerStageControls,
  useViewerStatus,
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource
} from '../viewer/index.js'
import type { SpreadsheetWorkerRequest, SpreadsheetWorkerResponse } from './handler.js'
import {
  columnIndexToLabel,
  parseSpreadsheet,
  type ParsedSheet,
  type ParsedWorkbook,
  type SpreadsheetFormat
} from './parser.js'

export interface SpreadsheetViewerOptions {
  /** Explicit spreadsheet format override; inferred from file extension/MIME type when omitted. */
  readonly format?: SpreadsheetFormat
  /** Optional Web Worker URL or factory for off-main-thread parsing. Runs directly when omitted. */
  readonly workerSrc?: string | (() => Worker)
  readonly maxUncompressedBytes?: number
  readonly maxCompressionRatio?: number
  readonly maxEntryCount?: number
  /** Fixed pixel height for virtualized grid rows (defaults to 32). */
  readonly rowHeight?: number
  /** Extra rows rendered above and below the visible viewport (defaults to 6). */
  readonly overscanRows?: number
  /** Extra columns rendered before and after the visible viewport (defaults to 4). */
  readonly overscanCols?: number
  /** Initial 0-based active sheet index (defaults to 0). */
  readonly initialSheet?: number
  /** Fired whenever the active sheet changes. */
  readonly onSheetChange?: (index: number, name: string) => void
}

export interface SpreadsheetViewerProps extends StandaloneViewerProps, SpreadsheetViewerOptions {}

export interface SpreadsheetDocumentProps {
  readonly context: ViewerRenderContext
  readonly options?: SpreadsheetViewerOptions
}

interface SpreadsheetLoadState {
  readonly source: ViewerRenderContext['resolvedSource']
  readonly workbook: ParsedWorkbook | null
  readonly error?: Error
}

interface SpreadsheetFindHit {
  readonly rowIndex: number
  readonly colIndex: number
}

const DEFAULT_ROW_HEIGHT = 32
const DEFAULT_OVERSCAN_ROWS = 6
const DEFAULT_OVERSCAN_COLS = 4
const ROW_HEADER_WIDTH = 56
const COL_HEADER_HEIGHT = 30
const FALLBACK_VIEWPORT_HEIGHT = 480
const FALLBACK_VIEWPORT_WIDTH = 900
const EMPTY_FIND_HITS: readonly SpreadsheetFindHit[] = []
const EMPTY_CELL_LOOKUP: ReadonlyMap<number, ReadonlyMap<number, string>> = new Map()

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

let nextSpreadsheetWorkerRequestId = 1

/**
 * Standalone XLSX/CSV/TSV viewer sharing the full FileViewer chrome, two-stage loading, 2D virtualized grid, and find bar.
 */
export function SpreadsheetViewer({
  source,
  name = 'workbook.xlsx',
  size,
  format,
  workerSrc,
  maxUncompressedBytes,
  maxCompressionRatio,
  maxEntryCount,
  rowHeight,
  overscanRows,
  overscanCols,
  initialSheet = 0,
  onSheetChange,
  ...viewerProps
}: SpreadsheetViewerProps): ReactNode {
  const inferredFormat = format ?? inferSpreadsheetFormatFromName(name)
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: formatToMimeType(inferredFormat),
      extension: inferredFormat,
      size,
      source
    }),
    [inferredFormat, name, size, source]
  )

  const options = useMemo<SpreadsheetViewerOptions>(
    () => ({
      format,
      workerSrc,
      maxUncompressedBytes,
      maxCompressionRatio,
      maxEntryCount,
      rowHeight,
      overscanRows,
      overscanCols,
      initialSheet,
      onSheetChange
    }),
    [
      format,
      initialSheet,
      maxCompressionRatio,
      maxEntryCount,
      maxUncompressedBytes,
      onSheetChange,
      overscanCols,
      overscanRows,
      rowHeight,
      workerSrc
    ]
  )

  const registry = useMemo(() => {
    const plugin: ViewerPlugin = {
      id: 'kumi:spreadsheet-standalone',
      priority: 20,
      initialStatus: 'loading',
      capabilities: {
        find: true,
        fullscreen: true
      },
      canHandle: () => true,
      render: (ctx) => <SpreadsheetDocument context={ctx} options={options} />
    }
    return createViewerRegistry().use(plugin)
  }, [options])

  return <FileViewer {...viewerProps} resource={resource} registry={registry} />
}

/**
 * Internal spreadsheet view rendered inside FileViewer (used by both SpreadsheetViewer and spreadsheetViewerPlugin).
 */
export function SpreadsheetDocument({ context, options }: SpreadsheetDocumentProps): ReactNode {
  const { resource, resolvedSource, findQuery, findCaseSensitive, labels, unstyled } = context
  const { dir } = useKumi()
  const stageControls = useViewerStageControls()

  const resolvedFormat = options?.format ?? inferSpreadsheetFormat(resource)
  const workerSrc = options?.workerSrc
  const maxUncompressedBytes = options?.maxUncompressedBytes
  const maxCompressionRatio = options?.maxCompressionRatio
  const maxEntryCount = options?.maxEntryCount
  const safeRowHeight = Math.max(20, options?.rowHeight ?? DEFAULT_ROW_HEIGHT)
  const safeOverscanRows = Math.max(1, options?.overscanRows ?? DEFAULT_OVERSCAN_ROWS)
  const safeOverscanCols = Math.max(1, options?.overscanCols ?? DEFAULT_OVERSCAN_COLS)
  const initialSheet = options?.initialSheet ?? 0
  const onSheetChange = options?.onSheetChange

  const [loadState, setLoadState] = useState<SpreadsheetLoadState | null>(null)
  const [activeSheetIndex, setActiveSheetIndex] = useState(() => Math.max(0, initialSheet))
  const [selectedCell, setSelectedCell] = useState<{
    readonly row: number
    readonly col: number
  }>({ row: 0, col: 0 })
  const [activeMatchIdx, setActiveMatchIdx] = useState(0)
  const [scrollPos, setScrollPos] = useState<{ readonly top: number; readonly left: number }>({
    top: 0,
    left: 0
  })
  const [viewportSize, setViewportSize] = useState<{
    readonly width: number
    readonly height: number
  }>({
    width: FALLBACK_VIEWPORT_WIDTH,
    height: FALLBACK_VIEWPORT_HEIGHT
  })

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const scrollPosRef = useRef<{ readonly top: number; readonly left: number }>({ top: 0, left: 0 })
  const dirRef = useRef(dir)

  useIsomorphicLayoutEffect(() => {
    dirRef.current = dir
  }, [dir])

  const setViewportRef = useCallback((el: HTMLDivElement | null) => {
    viewportRef.current = el
    if (!el) return
    el.scrollTop = scrollPosRef.current.top
    el.scrollLeft =
      dirRef.current === 'rtl' ? -scrollPosRef.current.left : scrollPosRef.current.left
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    let activeWorker: Worker | null = null

    const run = async () => {
      try {
        const bytes = await readSourceAsBytes(resolvedSource, { signal: controller.signal })
        if (!active || controller.signal.aborted) return

        const defaultSheetName = stripExtension(resource.name) || 'Sheet1'
        const workbook = workerSrc
          ? await parseSpreadsheetInWorker(
              bytes,
              resolvedFormat,
              workerSrc,
              {
                sheetName: defaultSheetName,
                maxUncompressedBytes,
                maxCompressionRatio,
                maxEntryCount
              },
              controller.signal,
              (worker) => {
                activeWorker = worker
              }
            )
          : await parseSpreadsheet(bytes, {
              format: resolvedFormat,
              sheetName: defaultSheetName,
              maxUncompressedBytes,
              maxCompressionRatio,
              maxEntryCount,
              signal: controller.signal
            })

        if (!active || controller.signal.aborted) return
        setLoadState({ source: resolvedSource, workbook })
        const clampedSheet =
          workbook.sheets.length > 0 ? clamp(initialSheet, 0, workbook.sheets.length - 1) : 0
        setActiveSheetIndex(clampedSheet)
        setSelectedCell({ row: 0, col: 0 })
        scrollPosRef.current = { top: 0, left: 0 }
        setScrollPos({ top: 0, left: 0 })
      } catch (err: unknown) {
        if (!active || controller.signal.aborted || isAbortError(err)) return
        // Why: Normalize arbitrary thrown values from Worker or parser into Error objects for FileViewer's error state.
        const error = err instanceof Error ? err : new Error(String(err))
        setLoadState({ source: resolvedSource, workbook: null, error })
      }
    }

    void run()

    return () => {
      active = false
      controller.abort()
      if (activeWorker) {
        activeWorker.terminate()
        activeWorker = null
      }
    }
  }, [
    initialSheet,
    maxCompressionRatio,
    maxEntryCount,
    maxUncompressedBytes,
    resolvedFormat,
    resolvedSource,
    resource.name,
    workerSrc
  ])

  const isCurrent = loadState !== null && loadState.source === resolvedSource
  const workbook = isCurrent ? loadState.workbook : null
  const loadError = isCurrent ? loadState.error : undefined

  useViewerStatus(loadError ? 'error' : workbook ? 'ready' : 'loading', loadError)

  const sheetCount = workbook?.sheets.length ?? 0
  const safeSheetIndex = sheetCount > 0 ? clamp(activeSheetIndex, 0, sheetCount - 1) : 0
  const activeSheet: ParsedSheet | null = workbook?.sheets[safeSheetIndex] ?? null

  useEffect(() => {
    if (activeSheet) {
      onSheetChange?.(safeSheetIndex, activeSheet.name)
    }
  }, [activeSheet, onSheetChange, safeSheetIndex])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const syncSize = () => {
      const nextWidth = el.clientWidth > 0 ? el.clientWidth : FALLBACK_VIEWPORT_WIDTH
      const nextHeight = el.clientHeight > 0 ? el.clientHeight : FALLBACK_VIEWPORT_HEIGHT
      setViewportSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      )
    }
    syncSize()

    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(syncSize)
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [stageControls.fullscreenOpen, workbook])

  useIsomorphicLayoutEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    viewport.scrollTop = scrollPosRef.current.top
    viewport.scrollLeft = dir === 'rtl' ? -scrollPosRef.current.left : scrollPosRef.current.left
  }, [dir, stageControls.fullscreenOpen])

  const cellLookup = useMemo<ReadonlyMap<number, ReadonlyMap<number, string>>>(() => {
    if (!activeSheet) {
      return EMPTY_CELL_LOOKUP
    }
    const rowsMap = new Map<number, ReadonlyMap<number, string>>()
    for (const row of activeSheet.rows) {
      const cellsMap = new Map<number, string>()
      for (const [colIndex, value] of row.cells) {
        cellsMap.set(colIndex, value)
      }
      rowsMap.set(row.rowIndex, cellsMap)
    }
    return rowsMap
  }, [activeSheet])

  const formulaLookup = useMemo<ReadonlyMap<string, string>>(() => {
    const map = new Map<string, string>()
    if (!activeSheet?.formulas) return map
    for (const [rowIndex, colIndex, formula] of activeSheet.formulas) {
      map.set(`${rowIndex}:${colIndex}`, formula)
    }
    return map
  }, [activeSheet])

  const colOffsets = useMemo<readonly number[]>(() => {
    if (!activeSheet) return [0]
    const offsets: number[] = [0]
    for (let c = 0; c < activeSheet.colCount; c += 1) {
      offsets.push((offsets[c] ?? 0) + (activeSheet.columnWidths[c] ?? 100))
    }
    return offsets
  }, [activeSheet])

  const findHits = useMemo<readonly SpreadsheetFindHit[]>(() => {
    if (!activeSheet || findQuery.length === 0) {
      return EMPTY_FIND_HITS
    }
    return collectSheetFindHits(activeSheet, findQuery, findCaseSensitive)
  }, [activeSheet, findCaseSensitive, findQuery])

  const findHitKeySet = useMemo<ReadonlySet<string>>(() => {
    const set = new Set<string>()
    for (const hit of findHits) {
      set.add(`${hit.rowIndex}:${hit.colIndex}`)
    }
    return set
  }, [findHits])

  useEffect(() => {
    setActiveMatchIdx(0)
  }, [activeSheet, findCaseSensitive, findQuery])

  const clampedMatchIdx =
    findHits.length > 0
      ? ((activeMatchIdx % findHits.length) + findHits.length) % findHits.length
      : 0
  const activeHit = findHits.length > 0 ? (findHits[clampedMatchIdx] ?? null) : null

  const scrollToCell = useCallback(
    (rowIndex: number, colIndex: number) => {
      const targetTop = Math.max(
        0,
        rowIndex * safeRowHeight -
          Math.floor(Math.max(0, viewportSize.height - COL_HEADER_HEIGHT) / 3)
      )
      const targetLeft = Math.max(
        0,
        (colOffsets[colIndex] ?? 0) -
          Math.floor(Math.max(0, viewportSize.width - ROW_HEADER_WIDTH) / 4)
      )
      const viewport = viewportRef.current
      if (viewport) {
        viewport.scrollTop = targetTop
        viewport.scrollLeft = dir === 'rtl' ? -targetLeft : targetLeft
      }
      const next = { top: targetTop, left: targetLeft }
      scrollPosRef.current = next
      setScrollPos(next)
    },
    [colOffsets, dir, safeRowHeight, viewportSize.height, viewportSize.width]
  )

  useEffect(() => {
    if (activeHit) {
      scrollToCell(activeHit.rowIndex, activeHit.colIndex)
      setSelectedCell({ row: activeHit.rowIndex, col: activeHit.colIndex })
    }
  }, [activeHit, scrollToCell])

  const handleNextMatch = useCallback(() => {
    if (findHits.length === 0) return
    setActiveMatchIdx((prev) => (prev + 1) % findHits.length)
  }, [findHits.length])

  const handlePreviousMatch = useCallback(() => {
    if (findHits.length === 0) return
    setActiveMatchIdx((prev) => (prev - 1 + findHits.length) % findHits.length)
  }, [findHits.length])

  useViewerFindMatch(
    findQuery.length > 0
      ? {
          currentIndex: findHits.length > 0 ? clampedMatchIdx + 1 : 0,
          totalMatches: findHits.length,
          onNext: handleNextMatch,
          onPrevious: handlePreviousMatch
        }
      : null
  )

  const handleScroll = useCallback((event: ReactUIEvent<HTMLDivElement>) => {
    const target = event.currentTarget
    const next = { top: target.scrollTop, left: Math.abs(target.scrollLeft) }
    scrollPosRef.current = next
    setScrollPos(next)
  }, [])

  const handleSelectSheet = useCallback((index: number) => {
    setActiveSheetIndex(index)
    setSelectedCell({ row: 0, col: 0 })
    const next = { top: 0, left: 0 }
    scrollPosRef.current = next
    setScrollPos(next)
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0
      viewportRef.current.scrollLeft = 0
    }
  }, [])

  const handleGridKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!activeSheet || activeSheet.rowCount === 0 || activeSheet.colCount === 0) {
        return
      }
      let nextRow = clamp(selectedCell.row, 0, activeSheet.rowCount - 1)
      let nextCol = clamp(selectedCell.col, 0, activeSheet.colCount - 1)
      const stepRight = dir === 'rtl' ? -1 : 1

      switch (event.key) {
        case 'ArrowUp':
          nextRow = Math.max(0, nextRow - 1)
          break
        case 'ArrowDown':
          nextRow = Math.min(activeSheet.rowCount - 1, nextRow + 1)
          break
        case 'ArrowRight':
          nextCol = clamp(nextCol + stepRight, 0, activeSheet.colCount - 1)
          break
        case 'ArrowLeft':
          nextCol = clamp(nextCol - stepRight, 0, activeSheet.colCount - 1)
          break
        default:
          return
      }

      event.preventDefault()
      setSelectedCell({ row: nextRow, col: nextCol })
    },
    [activeSheet, dir, selectedCell.col, selectedCell.row]
  )

  if (!workbook || loadError) {
    return null
  }

  const renderBody = () => {
    if (!activeSheet || (activeSheet.rowCount === 0 && activeSheet.colCount === 0)) {
      return (
        <div
          data-slot="spreadsheet-viewer"
          className={cx(!unstyled && 'kumi-spreadsheet-viewer') || undefined}
        >
          <div className={cx(!unstyled && 'kumi-spreadsheet-empty') || undefined}>
            <Table2 size={24} aria-hidden="true" />
            <span>This sheet is empty.</span>
          </div>
          {workbook.sheets.length > 0 ? (
            <SheetTabBar
              sheets={workbook.sheets}
              activeSheetIndex={safeSheetIndex}
              onSelectSheet={handleSelectSheet}
              activeSheet={activeSheet}
              unstyled={unstyled}
            />
          ) : null}
        </div>
      )
    }

    const safeSelectedRow = clamp(selectedCell.row, 0, Math.max(0, activeSheet.rowCount - 1))
    const safeSelectedCol = clamp(selectedCell.col, 0, Math.max(0, activeSheet.colCount - 1))
    const selectedCellRef = `${columnIndexToLabel(safeSelectedCol)}${safeSelectedRow + 1}`
    const selectedFormula = formulaLookup.get(`${safeSelectedRow}:${safeSelectedCol}`)
    const selectedDisplayValue = cellLookup.get(safeSelectedRow)?.get(safeSelectedCol) ?? ''
    const formulaBarValue = selectedFormula ?? selectedDisplayValue

    const totalGridWidth = colOffsets[activeSheet.colCount] ?? 0
    const totalGridHeight = activeSheet.rowCount * safeRowHeight

    const visibleHeight = Math.max(1, viewportSize.height - COL_HEADER_HEIGHT)
    const visibleWidth = Math.max(1, viewportSize.width - ROW_HEADER_WIDTH)

    const startRow = Math.max(0, Math.floor(scrollPos.top / safeRowHeight) - safeOverscanRows)
    const endRow = Math.min(
      activeSheet.rowCount,
      Math.ceil((scrollPos.top + visibleHeight) / safeRowHeight) + safeOverscanRows
    )

    const startCol = Math.max(0, findOffsetIndex(colOffsets, scrollPos.left) - safeOverscanCols)
    const endCol = Math.min(
      activeSheet.colCount,
      findOffsetIndex(colOffsets, scrollPos.left + visibleWidth) + 1 + safeOverscanCols
    )

    const visibleCols: number[] = []
    for (let c = startCol; c < endCol; c += 1) {
      visibleCols.push(c)
    }

    const visibleRows: number[] = []
    for (let r = startRow; r < endRow; r += 1) {
      visibleRows.push(r)
    }

    return (
      <div
        data-slot="spreadsheet-viewer"
        className={cx(!unstyled && 'kumi-spreadsheet-viewer') || undefined}
      >
        <SpreadsheetFormulaBar
          cellRef={selectedCellRef}
          value={formulaBarValue}
          unstyled={unstyled}
        />

        <div
          ref={setViewportRef}
          role="grid"
          tabIndex={0}
          aria-label={activeSheet.name}
          aria-rowcount={activeSheet.rowCount + 1}
          aria-colcount={activeSheet.colCount + 1}
          data-slot="spreadsheet-viewport"
          className={cx(!unstyled && 'kumi-spreadsheet-viewport') || undefined}
          onScroll={handleScroll}
          onKeyDown={handleGridKeyDown}
        >
          <div
            className={cx(!unstyled && 'kumi-spreadsheet-canvas') || undefined}
            style={{
              width: `${ROW_HEADER_WIDTH + totalGridWidth}px`,
              height: `${COL_HEADER_HEIGHT + totalGridHeight}px`
            }}
          >
            <div
              role="row"
              aria-rowindex={1}
              data-slot="spreadsheet-header-row"
              className={cx(!unstyled && 'kumi-spreadsheet-header-row') || undefined}
              style={{
                height: `${COL_HEADER_HEIGHT}px`,
                width: `${ROW_HEADER_WIDTH + totalGridWidth}px`
              }}
            >
              <div
                role="columnheader"
                aria-colindex={1}
                className={cx(!unstyled && 'kumi-spreadsheet-corner') || undefined}
                style={{ width: `${ROW_HEADER_WIDTH}px`, height: `${COL_HEADER_HEIGHT}px` }}
              />
              {visibleCols.map((colIdx) => {
                const colWidth = activeSheet.columnWidths[colIdx] ?? 100
                const colLeft = ROW_HEADER_WIDTH + (colOffsets[colIdx] ?? 0)
                const isSelectedCol = colIdx === safeSelectedCol
                return (
                  <div
                    key={`col-${colIdx}`}
                    role="columnheader"
                    aria-colindex={colIdx + 2}
                    data-selected={isSelectedCol ? '' : undefined}
                    className={cx(!unstyled && 'kumi-spreadsheet-col-header') || undefined}
                    style={{
                      insetInlineStart: `${colLeft}px`,
                      width: `${colWidth}px`,
                      height: `${COL_HEADER_HEIGHT}px`
                    }}
                  >
                    {columnIndexToLabel(colIdx)}
                  </div>
                )
              })}
            </div>

            {visibleRows.map((rowIdx) => {
              const rowCells = cellLookup.get(rowIdx)
              const isSelectedRow = rowIdx === safeSelectedRow
              return (
                <div
                  key={`row-${rowIdx}`}
                  role="row"
                  aria-rowindex={rowIdx + 2}
                  data-slot="spreadsheet-row"
                  data-row-index={rowIdx}
                  className={cx(!unstyled && 'kumi-spreadsheet-row') || undefined}
                  style={{
                    top: `${COL_HEADER_HEIGHT + rowIdx * safeRowHeight}px`,
                    height: `${safeRowHeight}px`,
                    width: `${ROW_HEADER_WIDTH + totalGridWidth}px`
                  }}
                >
                  <div
                    role="rowheader"
                    aria-colindex={1}
                    data-selected={isSelectedRow ? '' : undefined}
                    className={cx(!unstyled && 'kumi-spreadsheet-row-header') || undefined}
                    style={{ width: `${ROW_HEADER_WIDTH}px`, height: `${safeRowHeight}px` }}
                  >
                    {rowIdx + 1}
                  </div>

                  {visibleCols.map((colIdx) => {
                    const colWidth = activeSheet.columnWidths[colIdx] ?? 100
                    const colLeft = ROW_HEADER_WIDTH + (colOffsets[colIdx] ?? 0)
                    const value = rowCells?.get(colIdx) ?? ''
                    const cellKey = `${rowIdx}:${colIdx}`
                    const isMatch = findHitKeySet.has(cellKey)
                    const isActiveMatch =
                      activeHit !== null &&
                      activeHit.rowIndex === rowIdx &&
                      activeHit.colIndex === colIdx
                    const isActiveCell = rowIdx === safeSelectedRow && colIdx === safeSelectedCol
                    const isNumeric = rowIdx > 0 && isNumericDisplayValue(value)
                    const isError = isSpreadsheetErrorValue(value)

                    return (
                      <div
                        key={`cell-${rowIdx}-${colIdx}`}
                        role="gridcell"
                        aria-colindex={colIdx + 2}
                        aria-selected={isActiveCell ? true : undefined}
                        data-cell-ref={`${columnIndexToLabel(colIdx)}${rowIdx + 1}`}
                        data-active={isActiveCell ? '' : undefined}
                        data-header-row={rowIdx === 0 ? '' : undefined}
                        data-numeric={isNumeric ? '' : undefined}
                        data-error={isError ? '' : undefined}
                        data-find-match={isMatch ? '' : undefined}
                        data-find-active={isActiveMatch ? '' : undefined}
                        title={formulaLookup.get(cellKey) ?? (value || undefined)}
                        className={cx(!unstyled && 'kumi-spreadsheet-cell') || undefined}
                        style={{
                          insetInlineStart: `${colLeft}px`,
                          width: `${colWidth}px`,
                          height: `${safeRowHeight}px`
                        }}
                        onClick={() => {
                          setSelectedCell({ row: rowIdx, col: colIdx })
                        }}
                      >
                        {value}
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>

        <SheetTabBar
          sheets={workbook.sheets}
          activeSheetIndex={safeSheetIndex}
          onSelectSheet={handleSelectSheet}
          activeSheet={activeSheet}
          unstyled={unstyled}
        />
      </div>
    )
  }

  if (stageControls.fullscreenOpen) {
    return (
      <ModalOverlayAdapter
        open={stageControls.fullscreenOpen}
        onOpenChange={stageControls.setFullscreenOpen}
        title={resource.name}
        unstyled={unstyled}
        popupClassName={cx(!unstyled && 'kumi-spreadsheet-modal-popup') || undefined}
        viewportClassName={cx(!unstyled && 'kumi-lightbox-viewport') || undefined}
      >
        <div
          data-slot="spreadsheet-fullscreen-header"
          className={cx(!unstyled && 'kumi-lightbox-header') || undefined}
        >
          <span className={cx(!unstyled && 'kumi-lightbox-title') || undefined}>
            {`${resource.name}${activeSheet ? ` — ${activeSheet.name}` : ''}`}
          </span>
          <IconButtonAdapter
            label={labels.exitFullscreen}
            icon={<X size={16} />}
            unstyled={unstyled}
            onClick={() => {
              stageControls.setFullscreenOpen(false)
            }}
          />
        </div>
        <div className={cx(!unstyled && 'kumi-spreadsheet-fullscreen-body') || undefined}>
          {renderBody()}
        </div>
      </ModalOverlayAdapter>
    )
  }

  return renderBody()
}

interface SheetTabBarProps {
  readonly sheets: readonly ParsedSheet[]
  readonly activeSheetIndex: number
  readonly onSelectSheet: (index: number) => void
  readonly activeSheet: ParsedSheet | null
  readonly unstyled: boolean
}

function SheetTabBar({
  sheets,
  activeSheetIndex,
  onSelectSheet,
  activeSheet,
  unstyled
}: SheetTabBarProps): ReactNode {
  const { dir } = useKumi()
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const handleKeyDown = (idx: number, event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (sheets.length === 0) return
    let nextIdx: number | null = null
    if (event.key === 'Home') {
      nextIdx = 0
    } else if (event.key === 'End') {
      nextIdx = sheets.length - 1
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const forward = event.key === 'ArrowRight' ? dir !== 'rtl' : dir === 'rtl'
      const delta = forward ? 1 : -1
      nextIdx = (idx + delta + sheets.length) % sheets.length
    }
    if (nextIdx === null) return
    event.preventDefault()
    onSelectSheet(nextIdx)
    tabRefs.current[nextIdx]?.focus()
  }

  return (
    <div
      data-slot="spreadsheet-tabs"
      className={cx(!unstyled && 'kumi-spreadsheet-footer') || undefined}
    >
      <div
        role="tablist"
        aria-label="Worksheets"
        className={cx(!unstyled && 'kumi-spreadsheet-tablist') || undefined}
      >
        {sheets.map((sheet, idx) => {
          const isActive = idx === activeSheetIndex
          return (
            <button
              ref={(el) => {
                tabRefs.current[idx] = el
              }}
              key={`sheet-tab-${idx}`}
              type="button"
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              data-active={isActive ? '' : undefined}
              className={cx(!unstyled && 'kumi-spreadsheet-tab') || undefined}
              onClick={() => {
                onSelectSheet(idx)
              }}
              onKeyDown={(event) => {
                handleKeyDown(idx, event)
              }}
            >
              {sheet.name}
            </button>
          )
        })}
      </div>

      {activeSheet ? (
        <span
          data-slot="spreadsheet-stats"
          className={cx(!unstyled && 'kumi-spreadsheet-stats') || undefined}
        >
          {`${activeSheet.rowCount.toLocaleString('en-US')} rows × ${activeSheet.colCount.toLocaleString('en-US')} cols`}
        </span>
      ) : null}
    </div>
  )
}

function parseSpreadsheetInWorker(
  bytes: Uint8Array,
  format: SpreadsheetFormat,
  workerSrc: string | (() => Worker),
  options: {
    readonly sheetName?: string
    readonly maxUncompressedBytes?: number
    readonly maxCompressionRatio?: number
    readonly maxEntryCount?: number
  },
  signal: AbortSignal,
  registerWorker: (worker: Worker | null) => void
): Promise<ParsedWorkbook> {
  return new Promise<ParsedWorkbook>((resolve, reject) => {
    if (signal.aborted) {
      const err = new Error('Spreadsheet parsing was aborted.')
      err.name = 'AbortError'
      reject(err)
      return
    }

    let worker: Worker
    try {
      worker =
        typeof workerSrc === 'function' ? workerSrc() : new Worker(workerSrc, { type: 'module' })
    } catch (err: unknown) {
      // Why: Convert Worker construction failures (e.g. invalid URL or CSP block) into rejected promise for error state.
      reject(err instanceof Error ? err : new Error(String(err)))
      return
    }

    registerWorker(worker)
    const requestId = nextSpreadsheetWorkerRequestId
    nextSpreadsheetWorkerRequestId += 1

    const cleanup = () => {
      signal.removeEventListener('abort', onAbort)
      worker.removeEventListener('message', onMessage)
      worker.removeEventListener('error', onError)
      worker.removeEventListener('messageerror', onMessageError)
      worker.terminate()
      registerWorker(null)
    }

    const onAbort = () => {
      cleanup()
      const err = new Error('Spreadsheet parsing was aborted.')
      err.name = 'AbortError'
      reject(err)
    }

    const onMessage = (event: MessageEvent<SpreadsheetWorkerResponse>) => {
      const data = event.data
      if (!data || data.id !== requestId) {
        return
      }
      cleanup()
      if (data.type === 'result') {
        resolve(data.workbook)
      } else {
        reject(new Error(data.message))
      }
    }

    const onError = (event: ErrorEvent) => {
      cleanup()
      reject(new Error(event.message || 'Spreadsheet parser Web Worker failed.'))
    }

    const onMessageError = () => {
      cleanup()
      reject(new Error('Spreadsheet parser Web Worker message deserialization failed.'))
    }

    signal.addEventListener('abort', onAbort, { once: true })
    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', onError)
    worker.addEventListener('messageerror', onMessageError)

    // Always copy binary buffer before transferring so caller's ArrayBuffer is never neutered.
    const bufferCopy = copyToArrayBuffer(bytes)
    const request: SpreadsheetWorkerRequest = {
      id: requestId,
      type: 'parse',
      format,
      buffer: bufferCopy,
      options
    }
    worker.postMessage(request, [bufferCopy])
  })
}

function collectSheetFindHits(
  sheet: ParsedSheet,
  query: string,
  caseSensitive: boolean
): readonly SpreadsheetFindHit[] {
  const needle = caseSensitive ? query : query.toLowerCase()
  const hits: SpreadsheetFindHit[] = []
  for (const row of sheet.rows) {
    for (const [colIndex, value] of row.cells) {
      const haystack = caseSensitive ? value : value.toLowerCase()
      if (haystack.includes(needle)) {
        hits.push({ rowIndex: row.rowIndex, colIndex })
      }
    }
  }
  return hits
}

function findOffsetIndex(offsets: readonly number[], position: number): number {
  let lo = 0
  let hi = Math.max(0, offsets.length - 2)
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2)
    if ((offsets[mid] ?? 0) <= position) {
      lo = mid
    } else {
      hi = mid - 1
    }
  }
  return lo
}

function inferSpreadsheetFormat(resource: ViewerResource): SpreadsheetFormat {
  const mime = normalizeMimeType(resource.mimeType)
  if (mime === 'text/csv' || mime === 'application/csv') {
    return 'csv'
  }
  if (mime === 'text/tab-separated-values' || mime === 'text/tsv') {
    return 'tsv'
  }
  const ext = getResourceExtension(resource)
  if (ext === 'csv') return 'csv'
  if (ext === 'tsv') return 'tsv'
  return 'xlsx'
}

function inferSpreadsheetFormatFromName(name: string): SpreadsheetFormat {
  const ext = (name.split('.').pop() ?? '').toLowerCase()
  if (ext === 'csv') return 'csv'
  if (ext === 'tsv') return 'tsv'
  return 'xlsx'
}

function formatToMimeType(format: SpreadsheetFormat): string {
  switch (format) {
    case 'csv':
      return 'text/csv'
    case 'tsv':
      return 'text/tab-separated-values'
    default:
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  }
}

function stripExtension(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base
}

type FormulaTokenKind = 'fn' | 'ref' | 'str' | 'num' | 'op' | 'text'

interface FormulaToken {
  readonly kind: FormulaTokenKind
  readonly value: string
}

const FORMULA_TOKEN_RE =
  /"(?:""|[^"])*"|[A-Za-z_][A-Za-z0-9_.]*(?=\()|\$?[A-Za-z]{1,3}\$?[0-9]+(?::\$?[A-Za-z]{1,3}\$?[0-9]+)?|\b\d+(?:\.\d+)?%?\b|[=+\-*/^&<>(),:]+|\s+|./g

const NUMERIC_DISPLAY_RE =
  /^[+-]?(?:\$|€|£|¥)?\d{1,3}(?:,\d{3})*(?:\.\d+)?(?:\s?(?:%|kB|MB|GB|ms|fps))?$|^[+-]?\d+(?:\.\d+)?(?:\s?(?:%|kB|MB|GB|ms|fps))?$/
const ERROR_VALUE_RE = /^#(?:REF!|DIV\/0!|VALUE!|NAME\?|N\/A|NUM!|NULL!)$/

function isNumericDisplayValue(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed.length === 0) return false
  return NUMERIC_DISPLAY_RE.test(trimmed)
}

function isSpreadsheetErrorValue(value: string): boolean {
  return ERROR_VALUE_RE.test(value.trim())
}

function tokenizeFormula(formula: string): readonly FormulaToken[] {
  const tokens: FormulaToken[] = []
  FORMULA_TOKEN_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = FORMULA_TOKEN_RE.exec(formula)) !== null) {
    const token = match[0]
    if (!token) break
    let kind: FormulaTokenKind = 'text'
    if (token.startsWith('"')) {
      kind = 'str'
    } else if (
      /^[A-Za-z_][A-Za-z0-9_.]*$/.test(token) &&
      formula[match.index + token.length] === '('
    ) {
      kind = 'fn'
    } else if (/^\$?[A-Za-z]{1,3}\$?[0-9]+/.test(token)) {
      kind = 'ref'
    } else if (/^\d/.test(token)) {
      kind = 'num'
    } else if (/^[=+\-*/^&<>(),:]+$/.test(token)) {
      kind = 'op'
    }
    tokens.push({ kind, value: token })
  }
  return tokens
}

function formulaTokenClass(kind: FormulaTokenKind, unstyled: boolean): string | undefined {
  if (unstyled) return undefined
  switch (kind) {
    case 'fn':
      return 'kumi-spreadsheet-tok-fn'
    case 'ref':
      return 'kumi-spreadsheet-tok-ref'
    case 'str':
      return 'kumi-spreadsheet-tok-str'
    case 'num':
      return 'kumi-spreadsheet-tok-num'
    case 'op':
      return 'kumi-spreadsheet-tok-op'
    default:
      return undefined
  }
}

interface SpreadsheetFormulaBarProps {
  readonly cellRef: string
  readonly value: string
  readonly unstyled: boolean
}

function SpreadsheetFormulaBar({
  cellRef,
  value,
  unstyled
}: SpreadsheetFormulaBarProps): ReactNode {
  const tokens = useMemo(() => (value.startsWith('=') ? tokenizeFormula(value) : null), [value])

  return (
    <div
      role="region"
      aria-label="Formula bar"
      data-slot="spreadsheet-formula-bar"
      className={cx(!unstyled && 'kumi-spreadsheet-formula-bar') || undefined}
    >
      <span
        data-slot="spreadsheet-active-ref"
        aria-label="Active cell"
        className={cx(!unstyled && 'kumi-spreadsheet-formula-ref') || undefined}
      >
        {cellRef}
      </span>
      <span
        aria-hidden="true"
        className={cx(!unstyled && 'kumi-spreadsheet-formula-divider') || undefined}
      />
      <span
        aria-hidden="true"
        className={cx(!unstyled && 'kumi-spreadsheet-formula-fx') || undefined}
      >
        fx
      </span>
      <span
        data-slot="spreadsheet-formula-value"
        title={value || undefined}
        className={cx(!unstyled && 'kumi-spreadsheet-formula-value') || undefined}
      >
        {tokens
          ? tokens.map((tok, idx) => (
              <span
                key={`ft-${idx}`}
                data-token-kind={tok.kind}
                className={formulaTokenClass(tok.kind, unstyled)}
              >
                {tok.value}
              </span>
            ))
          : value}
      </span>
    </div>
  )
}
