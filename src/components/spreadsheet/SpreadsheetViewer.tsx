// Virtualized 2D XLSX/CSV/TSV spreadsheet viewer with optional Web Worker parsing, zoom, range selection, clipboard copy, merged cells, multi-sheet tabs, and find.
import { Table2, X } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type UIEvent as ReactUIEvent
} from 'react'
import {
  copyTextToClipboard,
  IconButtonAdapter,
  ModalOverlayAdapter,
  useIsomorphicLayoutEffect
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, sanitizeDomId } from '../../utils/index.js'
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
  type FileViewerLabels,
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource
} from '../viewer/index.js'
import type { SpreadsheetWorkerRequest, SpreadsheetWorkerResponse } from './handler.js'
import {
  columnIndexToLabel,
  parseSpreadsheet,
  type ParsedMergeRange,
  type ParsedSheet,
  type ParsedWorkbook,
  type SpreadsheetFormat
} from './parser.js'

export interface SpreadsheetViewerLabels {
  readonly emptySheet: string
  readonly selectAll: string
  readonly worksheets: string
  readonly formulaBar: string
  readonly activeCell: string
  readonly copied: string
  readonly copiedTruncated: (maxCells: number) => string
  readonly selectionSum: (formattedSum: string) => string
  readonly sheetStats: (rowCount: number, colCount: number) => string
}

export const DEFAULT_SPREADSHEET_VIEWER_LABELS: SpreadsheetViewerLabels = {
  emptySheet: 'This sheet is empty.',
  selectAll: 'Select all cells',
  worksheets: 'Worksheets',
  formulaBar: 'Formula bar',
  activeCell: 'Active cell',
  copied: 'Copied',
  copiedTruncated: (maxCells) => `Copied first ${maxCells.toLocaleString('en-US')} cells`,
  selectionSum: (formattedSum) => `Sum: ${formattedSum}`,
  sheetStats: (rowCount, colCount) =>
    `${rowCount.toLocaleString('en-US')} rows × ${colCount.toLocaleString('en-US')} cols`
}

export interface SpreadsheetViewerOptions {
  /** Explicit spreadsheet format override; inferred from file extension/MIME type when omitted. */
  readonly format?: SpreadsheetFormat
  /** Optional Web Worker URL or factory for off-main-thread parsing. Runs directly when omitted. */
  readonly workerSrc?: string | (() => Worker)
  readonly maxUncompressedBytes?: number
  readonly maxCompressionRatio?: number
  readonly maxEntryCount?: number
  /** Fixed pixel height for virtualized grid rows (defaults to 32, or 26 in compact density). */
  readonly rowHeight?: number
  /** Extra rows rendered above and below the visible viewport (defaults to 6). */
  readonly overscanRows?: number
  /** Extra columns rendered before and after the visible viewport (defaults to 4). */
  readonly overscanCols?: number
  /** Controlled 0-based active sheet index. When provided, sheet selection is controlled by the host. */
  readonly activeSheet?: number
  /** Initial 0-based active sheet index when uncontrolled (defaults to 0). */
  readonly defaultActiveSheet?: number
  /** Fired whenever the user selects a sheet (symmetric with `activeSheet` / `defaultActiveSheet`). */
  readonly onActiveSheetChange?: (index: number, name: string) => void
  /** Optional label overrides for spreadsheet-specific UI and ARIA strings. */
  readonly labels?: Partial<SpreadsheetViewerLabels>
}

export interface SpreadsheetViewerProps
  extends Omit<StandaloneViewerProps, 'labels'>, Omit<SpreadsheetViewerOptions, 'labels'> {
  readonly labels?: Partial<FileViewerLabels & SpreadsheetViewerLabels>
}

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

interface CellCoord {
  readonly row: number
  readonly col: number
}

interface CellSelection {
  readonly anchor: CellCoord
  readonly focus: CellCoord
}

type CopiedNotice = 'none' | 'copied' | 'truncated'

type SpreadsheetZoomStyle = CSSProperties & {
  readonly '--kumi-spreadsheet-zoom'?: string
}

const DEFAULT_ROW_HEIGHT = 32
const COMPACT_ROW_HEIGHT = 26
const DEFAULT_OVERSCAN_ROWS = 6
const DEFAULT_OVERSCAN_COLS = 4
const ROW_HEADER_WIDTH = 54
const COL_HEADER_HEIGHT = 30
const COMPACT_COL_HEADER_HEIGHT = 26
const FALLBACK_VIEWPORT_HEIGHT = 480
const FALLBACK_VIEWPORT_WIDTH = 900
const MIN_SPREADSHEET_ZOOM = 0.25
const MAX_SPREADSHEET_ZOOM = 5
const WHEEL_ZOOM_STEP = 0.1
const MAX_COPY_CELLS = 10_000
const MAX_SUM_CELLS = 50_000
const MAX_VIRTUAL_CANVAS_HEIGHT = 15_000_000
const COPIED_NOTICE_MS = 1800
const UNSAFE_WORKER_SCHEME_RE = /^\s*(?:javascript|vbscript|data)\s*:/i
const EMPTY_FIND_HITS: readonly SpreadsheetFindHit[] = []
const EMPTY_CELL_LOOKUP: ReadonlyMap<number, ReadonlyMap<number, string>> = new Map()
const EMPTY_NUMERIC_LOOKUP: ReadonlyMap<number, ReadonlyMap<number, number>> = new Map()

let nextSpreadsheetWorkerRequestId = 1

const SpreadsheetStandaloneOptionsContext = createContext<SpreadsheetViewerOptions | null>(null)

function SpreadsheetStandaloneDocument({
  context
}: {
  readonly context: ViewerRenderContext
}): ReactNode {
  const options = useContext(SpreadsheetStandaloneOptionsContext)
  return <SpreadsheetDocument context={context} options={options ?? undefined} />
}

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
  activeSheet,
  defaultActiveSheet = 0,
  onActiveSheetChange,
  labels,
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

  const spreadsheetLabels = useMemo<Partial<SpreadsheetViewerLabels> | undefined>(
    () => extractSpreadsheetLabels(labels),
    [
      labels?.activeCell,
      labels?.copied,
      labels?.copiedTruncated,
      labels?.emptySheet,
      labels?.formulaBar,
      labels?.selectAll,
      labels?.selectionSum,
      labels?.sheetStats,
      labels?.worksheets
    ]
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
      activeSheet,
      defaultActiveSheet,
      onActiveSheetChange,
      labels: spreadsheetLabels
    }),
    [
      activeSheet,
      defaultActiveSheet,
      format,
      maxCompressionRatio,
      maxEntryCount,
      maxUncompressedBytes,
      onActiveSheetChange,
      overscanCols,
      overscanRows,
      rowHeight,
      spreadsheetLabels,
      workerSrc
    ]
  )

  const registry = useMemo(() => {
    const plugin: ViewerPlugin = {
      id: 'kumi:spreadsheet-standalone',
      priority: 20,
      initialStatus: 'loading',
      capabilities: {
        zoom: true,
        find: true,
        fullscreen: true
      },
      canHandle: () => true,
      render: (ctx) => <SpreadsheetStandaloneDocument context={ctx} />
    }
    return createViewerRegistry().use(plugin)
  }, [])

  return (
    <SpreadsheetStandaloneOptionsContext.Provider value={options}>
      <FileViewer {...viewerProps} labels={labels} resource={resource} registry={registry} />
    </SpreadsheetStandaloneOptionsContext.Provider>
  )
}

/**
 * Internal spreadsheet view rendered inside FileViewer (used by both SpreadsheetViewer and spreadsheetViewerPlugin).
 */
export function SpreadsheetDocument({ context, options }: SpreadsheetDocumentProps): ReactNode {
  const {
    resource,
    resolvedSource,
    zoom: contextZoom,
    setZoom,
    findQuery,
    findCaseSensitive,
    labels,
    unstyled
  } = context
  const { dir, density } = useKumi()
  const stageControls = useViewerStageControls()
  const rawInstanceId = useId()
  const gridIdPrefix = useMemo(() => sanitizeDomId('kumi-sheet', rawInstanceId), [rawInstanceId])

  const sheetLabels = useMemo<SpreadsheetViewerLabels>(
    () => mergeSpreadsheetLabels(options?.labels),
    [options?.labels]
  )

  const resolvedFormat = options?.format ?? inferSpreadsheetFormat(resource)
  const workerSrc = options?.workerSrc
  const workerSrcKey = getSpreadsheetWorkerSrcKey(workerSrc)
  const maxUncompressedBytes = options?.maxUncompressedBytes
  const maxCompressionRatio = options?.maxCompressionRatio
  const maxEntryCount = options?.maxEntryCount
  const defaultRowHeight = density === 'compact' ? COMPACT_ROW_HEIGHT : DEFAULT_ROW_HEIGHT
  const defaultColHeaderHeight =
    density === 'compact' ? COMPACT_COL_HEADER_HEIGHT : COL_HEADER_HEIGHT
  const safeRowHeight = Math.max(20, options?.rowHeight ?? defaultRowHeight)
  const safeOverscanRows = Math.max(1, options?.overscanRows ?? DEFAULT_OVERSCAN_ROWS)
  const safeOverscanCols = Math.max(1, options?.overscanCols ?? DEFAULT_OVERSCAN_COLS)
  const controlledSheet = options?.activeSheet
  const isControlledSheet = controlledSheet !== undefined
  const defaultActiveSheet = options?.defaultActiveSheet ?? 0
  const onActiveSheetChange = options?.onActiveSheetChange

  const zoom = clamp(contextZoom, MIN_SPREADSHEET_ZOOM, MAX_SPREADSHEET_ZOOM)
  const scaledRowHeight = Math.max(18, Math.round(safeRowHeight * zoom))
  const scaledRowHeaderWidth = Math.max(38, Math.round(ROW_HEADER_WIDTH * zoom))
  const scaledColHeaderHeight = Math.max(22, Math.round(defaultColHeaderHeight * zoom))

  const [loadState, setLoadState] = useState<SpreadsheetLoadState | null>(null)
  const [uncontrolledSheetIndex, setUncontrolledSheetIndex] = useState(() =>
    Math.max(0, defaultActiveSheet)
  )
  const [selection, setSelection] = useState<CellSelection>({
    anchor: { row: 0, col: 0 },
    focus: { row: 0, col: 0 }
  })
  const [copiedNotice, setCopiedNotice] = useState<CopiedNotice>('none')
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
  const isDraggingRef = useRef(false)
  const pointerDownTargetRef = useRef<string | null>(null)
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const zoomRef = useRef(zoom)
  const workerSrcRef = useRef(workerSrc)
  const onActiveSheetChangeRef = useRef(onActiveSheetChange)
  const defaultActiveSheetRef = useRef(defaultActiveSheet)
  const prevRenderedSheetRef = useRef<{
    readonly source: ViewerRenderContext['resolvedSource']
    readonly index: number
  } | null>(null)

  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  useEffect(() => {
    workerSrcRef.current = workerSrc
  }, [workerSrc])

  useEffect(() => {
    onActiveSheetChangeRef.current = onActiveSheetChange
  }, [onActiveSheetChange])

  useEffect(() => {
    defaultActiveSheetRef.current = defaultActiveSheet
  }, [defaultActiveSheet])

  useIsomorphicLayoutEffect(() => {
    dirRef.current = resolveEffectiveDirection(viewportRef.current, dir)
  }, [dir])

  useEffect(() => {
    const endDrag = () => {
      isDraggingRef.current = false
      pointerDownTargetRef.current = null
    }
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)
    window.addEventListener('blur', endDrag)
    return () => {
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
      window.removeEventListener('blur', endDrag)
    }
  }, [])

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current)
      }
    }
  }, [])

  const setViewportRef = useCallback(
    (el: HTMLDivElement | null) => {
      viewportRef.current = el
      if (!el) return
      const effectiveDir = resolveEffectiveDirection(el, dir)
      dirRef.current = effectiveDir
      el.scrollTop = scrollPosRef.current.top
      el.scrollLeft =
        effectiveDir === 'rtl' ? -scrollPosRef.current.left : scrollPosRef.current.left
    },
    [dir]
  )

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    let activeWorker: Worker | null = null
    prevRenderedSheetRef.current = null

    const run = async () => {
      try {
        const bytes = await readSourceAsBytes(resolvedSource, { signal: controller.signal })
        if (!active || controller.signal.aborted) return

        const defaultSheetName = stripExtension(resource.name) || 'Sheet1'
        const activeWorkerSrc = workerSrcRef.current
        const workbook =
          activeWorkerSrc !== undefined
            ? await parseSpreadsheetInWorker(
                bytes,
                resolvedFormat,
                activeWorkerSrc,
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
          workbook.sheets.length > 0
            ? clamp(defaultActiveSheetRef.current, 0, workbook.sheets.length - 1)
            : 0
        setUncontrolledSheetIndex(clampedSheet)
        setSelection({ anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 } })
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
    maxCompressionRatio,
    maxEntryCount,
    maxUncompressedBytes,
    resolvedFormat,
    resolvedSource,
    resource.name,
    workerSrcKey
  ])

  const isCurrent = loadState !== null && loadState.source === resolvedSource
  const workbook = isCurrent ? loadState.workbook : null
  const loadError = isCurrent ? loadState.error : undefined

  useViewerStatus(loadError ? 'error' : workbook ? 'ready' : 'loading', loadError)

  const sheetCount = workbook?.sheets.length ?? 0
  const requestedSheetIndex = isControlledSheet ? controlledSheet : uncontrolledSheetIndex
  const safeSheetIndex = sheetCount > 0 ? clamp(requestedSheetIndex, 0, sheetCount - 1) : 0
  const activeSheet: ParsedSheet | null = workbook?.sheets[safeSheetIndex] ?? null

  useEffect(() => {
    if (!activeSheet) {
      prevRenderedSheetRef.current = null
      return
    }
    const prev = prevRenderedSheetRef.current
    prevRenderedSheetRef.current = { source: resolvedSource, index: safeSheetIndex }
    if (prev && prev.source === resolvedSource && prev.index !== safeSheetIndex) {
      setSelection({ anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 } })
      const next = { top: 0, left: 0 }
      scrollPosRef.current = next
      setScrollPos(next)
      if (viewportRef.current) {
        viewportRef.current.scrollTop = 0
        viewportRef.current.scrollLeft = 0
      }
    }
  }, [activeSheet, resolvedSource, safeSheetIndex])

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

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      stageControls.setFitMode('none')
      const direction = event.deltaY < 0 ? 1 : -1
      const nextZoom = clamp(
        Math.round((zoomRef.current + direction * WHEEL_ZOOM_STEP) * 100) / 100,
        MIN_SPREADSHEET_ZOOM,
        MAX_SPREADSHEET_ZOOM
      )
      setZoom(nextZoom)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
    }
  }, [setZoom, stageControls.fullscreenOpen, stageControls.setFitMode, workbook])

  useIsomorphicLayoutEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const effectiveDir = resolveEffectiveDirection(viewport, dir)
    dirRef.current = effectiveDir
    viewport.scrollTop = scrollPosRef.current.top
    viewport.scrollLeft =
      effectiveDir === 'rtl' ? -scrollPosRef.current.left : scrollPosRef.current.left
  }, [dir, stageControls.fullscreenOpen])

  useEffect(() => {
    if (stageControls.fitRequestKey <= 0 || stageControls.fitMode === 'none') {
      return
    }
    const unscaledColsWidth = activeSheet
      ? activeSheet.columnWidths.reduce((sum, w) => sum + w, 0)
      : 0
    if (!activeSheet || unscaledColsWidth <= 0) {
      setZoom(1)
      return
    }
    const availableWidth = Math.max(240, viewportSize.width - 8)
    const totalUnscaledWidth = ROW_HEADER_WIDTH + unscaledColsWidth
    if (stageControls.fitMode === 'width') {
      const fitRatio = Math.floor((availableWidth / totalUnscaledWidth) * 100) / 100
      setZoom(clamp(fitRatio, MIN_SPREADSHEET_ZOOM, MAX_SPREADSHEET_ZOOM))
      return
    }
    const fitRatio =
      totalUnscaledWidth > availableWidth
        ? Math.floor((availableWidth / totalUnscaledWidth) * 100) / 100
        : 1
    setZoom(clamp(fitRatio, MIN_SPREADSHEET_ZOOM, 1))
  }, [activeSheet, setZoom, stageControls.fitMode, stageControls.fitRequestKey, viewportSize.width])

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

  const numericLookup = useMemo<ReadonlyMap<number, ReadonlyMap<number, number>>>(() => {
    if (!activeSheet?.numericValues || activeSheet.numericValues.length === 0) {
      return EMPTY_NUMERIC_LOOKUP
    }
    const rowsMap = new Map<number, Map<number, number>>()
    for (const [rowIndex, colIndex, value] of activeSheet.numericValues) {
      let rowNums = rowsMap.get(rowIndex)
      if (!rowNums) {
        rowNums = new Map<number, number>()
        rowsMap.set(rowIndex, rowNums)
      }
      rowNums.set(colIndex, value)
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

  const mergeIndex = useMemo<SpreadsheetMergeIndex>(
    () => buildMergeIndex(activeSheet?.merges ?? []),
    [activeSheet]
  )

  const scaledColumnWidths = useMemo<readonly number[]>(() => {
    if (!activeSheet) return []
    const widths: number[] = []
    for (let c = 0; c < activeSheet.colCount; c += 1) {
      const baseWidth = activeSheet.columnWidths[c] ?? 100
      widths.push(Math.max(44, Math.round(baseWidth * zoom)))
    }
    return widths
  }, [activeSheet, zoom])

  const colOffsets = useMemo<readonly number[]>(() => {
    const offsets: number[] = [0]
    for (let c = 0; c < scaledColumnWidths.length; c += 1) {
      offsets.push((offsets[c] ?? 0) + (scaledColumnWidths[c] ?? 100))
    }
    return offsets
  }, [scaledColumnWidths])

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

  const applyScrollPosition = useCallback(
    (top: number, left: number) => {
      const safeTop = Math.max(0, top)
      const safeLeft = Math.max(0, left)
      const viewport = viewportRef.current
      if (viewport) {
        const effectiveDir = resolveEffectiveDirection(viewport, dir)
        dirRef.current = effectiveDir
        viewport.scrollTop = safeTop
        viewport.scrollLeft = effectiveDir === 'rtl' ? -safeLeft : safeLeft
      }
      const next = { top: safeTop, left: safeLeft }
      scrollPosRef.current = next
      setScrollPos(next)
    },
    [dir]
  )

  const scrollToCell = useCallback(
    (rowIndex: number, colIndex: number) => {
      const targetTop = Math.max(
        0,
        rowIndex * scaledRowHeight -
          Math.floor(Math.max(0, viewportSize.height - scaledColHeaderHeight) / 3)
      )
      const targetLeft = Math.max(
        0,
        (colOffsets[colIndex] ?? 0) -
          Math.floor(Math.max(0, viewportSize.width - scaledRowHeaderWidth) / 4)
      )
      applyScrollPosition(targetTop, targetLeft)
    },
    [
      applyScrollPosition,
      colOffsets,
      scaledColHeaderHeight,
      scaledRowHeaderWidth,
      scaledRowHeight,
      viewportSize.height,
      viewportSize.width
    ]
  )

  const ensureCellVisible = useCallback(
    (rowIndex: number, colIndex: number) => {
      const visibleHeight = Math.max(scaledRowHeight, viewportSize.height - scaledColHeaderHeight)
      const visibleWidth = Math.max(60, viewportSize.width - scaledRowHeaderWidth)

      const cellTop = rowIndex * scaledRowHeight
      const cellBottom = cellTop + scaledRowHeight
      const cellLeft = colOffsets[colIndex] ?? 0
      const cellRight = cellLeft + (scaledColumnWidths[colIndex] ?? 100)

      let nextTop = scrollPosRef.current.top
      let nextLeft = scrollPosRef.current.left

      if (cellTop < nextTop) {
        nextTop = cellTop
      } else if (cellBottom > nextTop + visibleHeight) {
        nextTop = cellBottom - visibleHeight
      }

      if (cellLeft < nextLeft) {
        nextLeft = cellLeft
      } else if (cellRight > nextLeft + visibleWidth) {
        nextLeft = cellRight - visibleWidth
      }

      if (nextTop !== scrollPosRef.current.top || nextLeft !== scrollPosRef.current.left) {
        applyScrollPosition(nextTop, nextLeft)
      }
    },
    [
      applyScrollPosition,
      colOffsets,
      scaledColHeaderHeight,
      scaledColumnWidths,
      scaledRowHeaderWidth,
      scaledRowHeight,
      viewportSize.height,
      viewportSize.width
    ]
  )

  const scrollToCellRef = useRef(scrollToCell)
  useIsomorphicLayoutEffect(() => {
    scrollToCellRef.current = scrollToCell
  }, [scrollToCell])

  useEffect(() => {
    if (activeHit) {
      const hitMerge = mergeIndex.findMergeAt(activeHit.rowIndex, activeHit.colIndex)
      const targetRow = hitMerge ? hitMerge.startRow : activeHit.rowIndex
      const targetCol = hitMerge ? hitMerge.startCol : activeHit.colIndex
      scrollToCellRef.current(targetRow, targetCol)
      setSelection({
        anchor: { row: targetRow, col: targetCol },
        focus: { row: targetRow, col: targetCol }
      })
    }
  }, [activeHit, mergeIndex])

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

  const handleSelectSheet = useCallback(
    (index: number) => {
      if (!workbook || workbook.sheets.length === 0) return
      const clamped = clamp(index, 0, workbook.sheets.length - 1)
      const targetSheet = workbook.sheets[clamped]
      if (!targetSheet) return
      if (!isControlledSheet) {
        setUncontrolledSheetIndex(clamped)
        setSelection({ anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 } })
        const next = { top: 0, left: 0 }
        scrollPosRef.current = next
        setScrollPos(next)
        if (viewportRef.current) {
          viewportRef.current.scrollTop = 0
          viewportRef.current.scrollLeft = 0
        }
      }
      if (clamped !== safeSheetIndex) {
        onActiveSheetChangeRef.current?.(clamped, targetSheet.name)
      }
    },
    [isControlledSheet, safeSheetIndex, workbook]
  )

  const normalizedSelection = useMemo(() => {
    if (!activeSheet || activeSheet.rowCount === 0 || activeSheet.colCount === 0) {
      return {
        anchorRow: 0,
        anchorCol: 0,
        focusRow: 0,
        focusCol: 0,
        minRow: 0,
        maxRow: 0,
        minCol: 0,
        maxCol: 0,
        isMultiCell: false,
        isFullSheet: false
      }
    }
    const maxR = activeSheet.rowCount - 1
    const maxC = activeSheet.colCount - 1
    const anchorRow = clamp(selection.anchor.row, 0, maxR)
    const anchorCol = clamp(selection.anchor.col, 0, maxC)
    const focusRow = clamp(selection.focus.row, 0, maxR)
    const focusCol = clamp(selection.focus.col, 0, maxC)
    const minRow = Math.min(anchorRow, focusRow)
    const maxRow = Math.max(anchorRow, focusRow)
    const minCol = Math.min(anchorCol, focusCol)
    const maxCol = Math.max(anchorCol, focusCol)
    return {
      anchorRow,
      anchorCol,
      focusRow,
      focusCol,
      minRow,
      maxRow,
      minCol,
      maxCol,
      isMultiCell: minRow !== maxRow || minCol !== maxCol,
      isFullSheet: minRow === 0 && minCol === 0 && maxRow === maxR && maxCol === maxC
    }
  }, [activeSheet, selection])

  const selectionSummary = useMemo(() => {
    if (!activeSheet || !normalizedSelection.isMultiCell) {
      return { numericCount: 0, sum: 0 }
    }
    const { minRow, maxRow, minCol, maxCol } = normalizedSelection
    const totalCells = (maxRow - minRow + 1) * (maxCol - minCol + 1)
    if (totalCells > MAX_SUM_CELLS) {
      return { numericCount: 0, sum: 0 }
    }
    let numericCount = 0
    let sum = 0
    const hasParsedNumerics = numericLookup.size > 0
    const allowFormattedTextFallback =
      !hasParsedNumerics || workbook?.format === 'csv' || workbook?.format === 'tsv'
    for (let r = minRow; r <= maxRow; r += 1) {
      const rowNums = hasParsedNumerics ? numericLookup.get(r) : undefined
      const rowCells = cellLookup.get(r)
      if (!rowNums && !rowCells) continue
      for (let c = minCol; c <= maxCol; c += 1) {
        const parsedVal = rowNums?.get(c)
        if (parsedVal !== undefined) {
          numericCount += 1
          sum += parsedVal
        } else if (allowFormattedTextFallback) {
          const display = rowCells?.get(c)
          if (display !== undefined) {
            const fallbackNum = parseFallbackNumericDisplay(display)
            if (fallbackNum !== null) {
              numericCount += 1
              sum += fallbackNum
            }
          }
        }
      }
    }
    return { numericCount, sum }
  }, [activeSheet, cellLookup, normalizedSelection, numericLookup, workbook?.format])

  const flashCopiedNotice = useCallback((notice: CopiedNotice) => {
    setCopiedNotice(notice)
    if (copiedTimerRef.current !== null) {
      clearTimeout(copiedTimerRef.current)
    }
    copiedTimerRef.current = setTimeout(() => {
      setCopiedNotice('none')
      copiedTimerRef.current = null
    }, COPIED_NOTICE_MS)
  }, [])

  const copySelectionToClipboard = useCallback(async () => {
    if (!activeSheet || activeSheet.rowCount === 0 || activeSheet.colCount === 0) return
    const { minRow, maxRow, minCol, maxCol } = normalizedSelection
    const lines: string[] = []
    let count = 0
    let truncated = false

    for (let r = minRow; r <= maxRow; r += 1) {
      const rowCells = cellLookup.get(r)
      const cols: string[] = []
      for (let c = minCol; c <= maxCol; c += 1) {
        if (count >= MAX_COPY_CELLS) {
          truncated = true
          break
        }
        const rawVal = rowCells?.get(c) ?? ''
        cols.push(rawVal.replaceAll('\t', ' ').replaceAll('\r\n', ' ').replaceAll('\n', ' '))
        count += 1
      }
      lines.push(cols.join('\t'))
      if (truncated) break
    }

    const tsv = lines.join('\n')
    const copied = await copyTextToClipboard(tsv)
    if (!copied) {
      return
    }
    flashCopiedNotice(truncated ? 'truncated' : 'copied')
  }, [activeSheet, cellLookup, flashCopiedNotice, normalizedSelection])

  const focusViewport = useCallback(() => {
    viewportRef.current?.focus({ preventScroll: true })
  }, [])

  const handleCellPointerDown = useCallback(
    (rowIdx: number, colIdx: number, event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      pointerDownTargetRef.current = `cell:${rowIdx}:${colIdx}`
      focusViewport()
      if (event.shiftKey) {
        setSelection((prev) => ({ anchor: prev.anchor, focus: { row: rowIdx, col: colIdx } }))
      } else {
        setSelection({
          anchor: { row: rowIdx, col: colIdx },
          focus: { row: rowIdx, col: colIdx }
        })
        isDraggingRef.current = true
      }
    },
    [focusViewport]
  )

  const handleCellClick = useCallback(
    (rowIdx: number, colIdx: number, shiftKey: boolean) => {
      const targetKey = `cell:${rowIdx}:${colIdx}`
      if (pointerDownTargetRef.current === targetKey) {
        pointerDownTargetRef.current = null
        return
      }
      pointerDownTargetRef.current = null
      focusViewport()
      if (shiftKey) {
        setSelection((prev) => ({ anchor: prev.anchor, focus: { row: rowIdx, col: colIdx } }))
      } else {
        setSelection({
          anchor: { row: rowIdx, col: colIdx },
          focus: { row: rowIdx, col: colIdx }
        })
      }
    },
    [focusViewport]
  )

  const handleCellPointerEnter = useCallback((rowIdx: number, colIdx: number) => {
    if (!isDraggingRef.current) return
    pointerDownTargetRef.current = null
    setSelection((prev) =>
      prev.focus.row === rowIdx && prev.focus.col === colIdx
        ? prev
        : { anchor: prev.anchor, focus: { row: rowIdx, col: colIdx } }
    )
  }, [])

  const selectColumn = useCallback(
    (colIdx: number, shiftKey: boolean) => {
      if (!activeSheet || activeSheet.rowCount === 0) return
      focusViewport()
      const lastRow = activeSheet.rowCount - 1
      if (shiftKey) {
        setSelection((prev) => ({
          anchor: { row: 0, col: prev.anchor.col },
          focus: { row: lastRow, col: colIdx }
        }))
      } else {
        setSelection({
          anchor: { row: 0, col: colIdx },
          focus: { row: lastRow, col: colIdx }
        })
      }
    },
    [activeSheet, focusViewport]
  )

  const selectRow = useCallback(
    (rowIdx: number, shiftKey: boolean) => {
      if (!activeSheet || activeSheet.colCount === 0) return
      focusViewport()
      const lastCol = activeSheet.colCount - 1
      if (shiftKey) {
        setSelection((prev) => ({
          anchor: { row: prev.anchor.row, col: 0 },
          focus: { row: rowIdx, col: lastCol }
        }))
      } else {
        setSelection({
          anchor: { row: rowIdx, col: 0 },
          focus: { row: rowIdx, col: lastCol }
        })
      }
    },
    [activeSheet, focusViewport]
  )

  const handleColHeaderPointerDown = useCallback(
    (colIdx: number, event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      pointerDownTargetRef.current = `col:${colIdx}`
      selectColumn(colIdx, event.shiftKey)
    },
    [selectColumn]
  )

  const handleRowHeaderPointerDown = useCallback(
    (rowIdx: number, event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      pointerDownTargetRef.current = `row:${rowIdx}`
      selectRow(rowIdx, event.shiftKey)
    },
    [selectRow]
  )

  const handleSelectAll = useCallback(() => {
    if (!activeSheet || activeSheet.rowCount === 0 || activeSheet.colCount === 0) return
    focusViewport()
    setSelection({
      anchor: { row: 0, col: 0 },
      focus: { row: activeSheet.rowCount - 1, col: activeSheet.colCount - 1 }
    })
  }, [activeSheet, focusViewport])

  const handleGridKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!activeSheet || activeSheet.rowCount === 0 || activeSheet.colCount === 0) {
        return
      }
      const modKey = event.metaKey || event.ctrlKey
      const lowerKey = event.key.toLowerCase()

      if (modKey && lowerKey === 'c') {
        event.preventDefault()
        void copySelectionToClipboard()
        return
      }

      if (modKey && lowerKey === 'a') {
        event.preventDefault()
        setSelection({
          anchor: { row: 0, col: 0 },
          focus: { row: activeSheet.rowCount - 1, col: activeSheet.colCount - 1 }
        })
        return
      }

      const maxRow = activeSheet.rowCount - 1
      const maxCol = activeSheet.colCount - 1
      const extend = event.shiftKey && event.key !== 'Tab' && event.key !== 'Enter'
      const originRow = extend ? normalizedSelection.focusRow : normalizedSelection.anchorRow
      const originCol = extend ? normalizedSelection.focusCol : normalizedSelection.anchorCol
      const originMerge = !extend ? mergeIndex.findMergeAt(originRow, originCol) : undefined
      let nextRow = originRow
      let nextCol = originCol
      const effectiveDir = resolveEffectiveDirection(viewportRef.current, dir)
      const stepRight = effectiveDir === 'rtl' ? -1 : 1
      const pageRows = Math.max(
        1,
        Math.floor(
          Math.max(scaledRowHeight, viewportSize.height - scaledColHeaderHeight) / scaledRowHeight
        ) - 1
      )

      const stepVertical = (delta: number) => {
        if (originMerge) {
          const edgeRow = delta > 0 ? originMerge.endRow : originMerge.startRow
          nextRow = clamp(edgeRow + delta, 0, maxRow)
        } else {
          nextRow = clamp(originRow + delta, 0, maxRow)
        }
      }

      const stepHorizontal = (delta: number) => {
        if (originMerge) {
          const edgeCol = delta > 0 ? originMerge.endCol : originMerge.startCol
          nextCol = clamp(edgeCol + delta, 0, maxCol)
        } else {
          nextCol = clamp(originCol + delta, 0, maxCol)
        }
      }

      switch (event.key) {
        case 'ArrowUp':
          stepVertical(-1)
          break
        case 'ArrowDown':
          stepVertical(1)
          break
        case 'ArrowRight':
          stepHorizontal(stepRight)
          break
        case 'ArrowLeft':
          stepHorizontal(-stepRight)
          break
        case 'Tab':
          stepHorizontal(event.shiftKey ? -stepRight : stepRight)
          break
        case 'Enter':
          stepVertical(event.shiftKey ? -1 : 1)
          break
        case 'Home':
          nextCol = 0
          if (modKey) nextRow = 0
          break
        case 'End':
          nextCol = maxCol
          if (modKey) nextRow = maxRow
          break
        case 'PageUp':
          stepVertical(-pageRows)
          break
        case 'PageDown':
          stepVertical(pageRows)
          break
        default:
          return
      }

      if (!extend) {
        const landedMerge = mergeIndex.findMergeAt(nextRow, nextCol)
        if (landedMerge) {
          nextRow = landedMerge.startRow
          nextCol = landedMerge.startCol
        }
      }

      event.preventDefault()
      if (extend) {
        setSelection({
          anchor: { row: normalizedSelection.anchorRow, col: normalizedSelection.anchorCol },
          focus: { row: nextRow, col: nextCol }
        })
      } else {
        setSelection({
          anchor: { row: nextRow, col: nextCol },
          focus: { row: nextRow, col: nextCol }
        })
      }
      ensureCellVisible(nextRow, nextCol)
    },
    [
      activeSheet,
      copySelectionToClipboard,
      dir,
      ensureCellVisible,
      mergeIndex,
      normalizedSelection.anchorCol,
      normalizedSelection.anchorRow,
      normalizedSelection.focusCol,
      normalizedSelection.focusRow,
      scaledColHeaderHeight,
      scaledRowHeight,
      viewportSize.height
    ]
  )

  if (!workbook || loadError) {
    return null
  }

  const renderBody = () => {
    if (!activeSheet || (activeSheet.rowCount === 0 && activeSheet.colCount === 0)) {
      return (
        <div
          data-slot="spreadsheet-viewer"
          data-kumi-density={unstyled ? undefined : density}
          className={cx(!unstyled && 'kumi-spreadsheet-viewer') || undefined}
        >
          <div className={cx(!unstyled && 'kumi-spreadsheet-empty') || undefined}>
            <Table2 size={24} aria-hidden="true" />
            <span>{sheetLabels.emptySheet}</span>
          </div>
          {workbook.sheets.length > 0 ? (
            <SheetTabBar
              sheets={workbook.sheets}
              activeSheetIndex={safeSheetIndex}
              onSelectSheet={handleSelectSheet}
              activeSheet={activeSheet}
              selectionNumericCount={0}
              selectionSum={0}
              sheetLabels={sheetLabels}
              unstyled={unstyled}
            />
          ) : null}
        </div>
      )
    }

    const { anchorRow, anchorCol, minRow, maxRow, minCol, maxCol, isMultiCell, isFullSheet } =
      normalizedSelection

    const anchorMerge = mergeIndex.findMergeAt(anchorRow, anchorCol)
    const activeOriginRow = anchorMerge ? anchorMerge.startRow : anchorRow
    const activeOriginCol = anchorMerge ? anchorMerge.startCol : anchorCol

    const anchorRef = `${columnIndexToLabel(activeOriginCol)}${activeOriginRow + 1}`
    const selectedCellRef = isMultiCell
      ? `${columnIndexToLabel(minCol)}${minRow + 1}:${columnIndexToLabel(maxCol)}${maxRow + 1}`
      : anchorRef
    const selectedFormula = formulaLookup.get(`${activeOriginRow}:${activeOriginCol}`)
    const selectedDisplayValue = cellLookup.get(activeOriginRow)?.get(activeOriginCol) ?? ''
    const formulaBarValue = selectedFormula ?? selectedDisplayValue

    const totalGridWidth = colOffsets[activeSheet.colCount] ?? 0
    const totalGridHeight = Math.min(
      activeSheet.rowCount * scaledRowHeight,
      MAX_VIRTUAL_CANVAS_HEIGHT
    )

    const visibleHeight = Math.max(1, viewportSize.height - scaledColHeaderHeight)
    const visibleWidth = Math.max(1, viewportSize.width - scaledRowHeaderWidth)

    const startRow = Math.max(0, Math.floor(scrollPos.top / scaledRowHeight) - safeOverscanRows)
    const endRow = Math.min(
      activeSheet.rowCount,
      Math.ceil((scrollPos.top + visibleHeight) / scaledRowHeight) + safeOverscanRows
    )

    const startCol = Math.max(0, findOffsetIndex(colOffsets, scrollPos.left) - safeOverscanCols)
    const endCol = Math.min(
      activeSheet.colCount,
      findOffsetIndex(colOffsets, scrollPos.left + visibleWidth) + 1 + safeOverscanCols
    )

    const visibleColSet = new Set<number>()
    for (let c = startCol; c < endCol; c += 1) {
      visibleColSet.add(c)
    }
    const visibleRowSet = new Set<number>()
    for (let r = startRow; r < endRow; r += 1) {
      visibleRowSet.add(r)
    }

    // Include origins of merged cells that overlap the visible window so tall/wide merges stay mounted while scrolling.
    for (const merge of mergeIndex.findOverlappingMerges(startRow, endRow, startCol, endCol)) {
      visibleRowSet.add(merge.startRow)
      visibleColSet.add(merge.startCol)
    }

    const visibleCols = Array.from(visibleColSet).toSorted((a, b) => a - b)
    const visibleRows = Array.from(visibleRowSet).toSorted((a, b) => a - b)
    const isActiveCellRendered =
      visibleRowSet.has(activeOriginRow) && visibleColSet.has(activeOriginCol)
    const activeDescendantId = isActiveCellRendered
      ? `${gridIdPrefix}-r${activeOriginRow}-c${activeOriginCol}`
      : undefined

    const overlayTop = scaledColHeaderHeight + minRow * scaledRowHeight
    const overlayLeft = scaledRowHeaderWidth + (colOffsets[minCol] ?? 0)
    const overlayWidth = (colOffsets[maxCol + 1] ?? 0) - (colOffsets[minCol] ?? 0)
    const overlayHeight = Math.min(
      (maxRow - minRow + 1) * scaledRowHeight,
      MAX_VIRTUAL_CANVAS_HEIGHT
    )
    const canvasZoomStyle: SpreadsheetZoomStyle = {
      width: `${scaledRowHeaderWidth + totalGridWidth}px`,
      height: `${scaledColHeaderHeight + totalGridHeight}px`,
      '--kumi-spreadsheet-zoom': String(zoom)
    }

    return (
      <div
        data-slot="spreadsheet-viewer"
        data-kumi-density={unstyled ? undefined : density}
        className={cx(!unstyled && 'kumi-spreadsheet-viewer') || undefined}
      >
        <SpreadsheetFormulaBar
          cellRef={selectedCellRef}
          value={formulaBarValue}
          copiedNotice={copiedNotice}
          sheetLabels={sheetLabels}
          unstyled={unstyled}
        />

        <div
          ref={setViewportRef}
          role="grid"
          tabIndex={0}
          aria-label={activeSheet.name || sheetLabels.worksheets}
          aria-rowcount={activeSheet.rowCount + 1}
          aria-colcount={activeSheet.colCount + 1}
          aria-activedescendant={activeDescendantId}
          aria-multiselectable="true"
          data-slot="spreadsheet-viewport"
          className={cx(!unstyled && 'kumi-spreadsheet-viewport') || undefined}
          onScroll={handleScroll}
          onKeyDown={handleGridKeyDown}
        >
          <div
            className={cx(!unstyled && 'kumi-spreadsheet-canvas') || undefined}
            style={canvasZoomStyle}
          >
            <div
              role="row"
              aria-rowindex={1}
              data-slot="spreadsheet-header-row"
              className={cx(!unstyled && 'kumi-spreadsheet-header-row') || undefined}
              style={{
                height: `${scaledColHeaderHeight}px`,
                width: `${scaledRowHeaderWidth + totalGridWidth}px`
              }}
            >
              <div
                role="columnheader"
                aria-colindex={1}
                data-selected={isFullSheet ? '' : undefined}
                className={cx(!unstyled && 'kumi-spreadsheet-corner') || undefined}
                style={{
                  width: `${scaledRowHeaderWidth}px`,
                  height: `${scaledColHeaderHeight}px`
                }}
              >
                <button
                  type="button"
                  aria-label={sheetLabels.selectAll}
                  aria-pressed={isFullSheet}
                  className={cx(!unstyled && 'kumi-spreadsheet-corner-btn') || undefined}
                  onClick={handleSelectAll}
                />
              </div>
              {visibleCols.map((colIdx) => {
                const colWidth = scaledColumnWidths[colIdx] ?? 100
                const colLeft = scaledRowHeaderWidth + (colOffsets[colIdx] ?? 0)
                const isSelectedCol = colIdx >= minCol && colIdx <= maxCol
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
                      height: `${scaledColHeaderHeight}px`
                    }}
                    onPointerDown={(event) => {
                      handleColHeaderPointerDown(colIdx, event)
                    }}
                    onClick={(event) => {
                      const targetKey = `col:${colIdx}`
                      if (pointerDownTargetRef.current === targetKey) {
                        pointerDownTargetRef.current = null
                        return
                      }
                      pointerDownTargetRef.current = null
                      selectColumn(colIdx, event.shiftKey)
                    }}
                  >
                    {columnIndexToLabel(colIdx)}
                  </div>
                )
              })}
            </div>

            {visibleRows.map((rowIdx) => {
              const rowCells = cellLookup.get(rowIdx)
              const isSelectedRow = rowIdx >= minRow && rowIdx <= maxRow
              return (
                <div
                  key={`row-${rowIdx}`}
                  role="row"
                  aria-rowindex={rowIdx + 2}
                  data-slot="spreadsheet-row"
                  data-row-index={rowIdx}
                  className={cx(!unstyled && 'kumi-spreadsheet-row') || undefined}
                  style={{
                    top: `${scaledColHeaderHeight + rowIdx * scaledRowHeight}px`,
                    height: `${scaledRowHeight}px`,
                    width: `${scaledRowHeaderWidth + totalGridWidth}px`
                  }}
                >
                  <div
                    role="rowheader"
                    aria-colindex={1}
                    data-selected={isSelectedRow ? '' : undefined}
                    className={cx(!unstyled && 'kumi-spreadsheet-row-header') || undefined}
                    style={{
                      width: `${scaledRowHeaderWidth}px`,
                      height: `${scaledRowHeight}px`
                    }}
                    onPointerDown={(event) => {
                      handleRowHeaderPointerDown(rowIdx, event)
                    }}
                    onClick={(event) => {
                      const targetKey = `row:${rowIdx}`
                      if (pointerDownTargetRef.current === targetKey) {
                        pointerDownTargetRef.current = null
                        return
                      }
                      pointerDownTargetRef.current = null
                      selectRow(rowIdx, event.shiftKey)
                    }}
                  >
                    {rowIdx + 1}
                  </div>

                  {visibleCols.map((colIdx) => {
                    const cellKey = `${rowIdx}:${colIdx}`
                    if (mergeIndex.isCoveredCell(rowIdx, colIdx)) {
                      return null
                    }
                    const merge = mergeIndex.originMap.get(cellKey)
                    const colSpan = merge ? merge.endCol - merge.startCol + 1 : 1
                    const rowSpan = merge ? merge.endRow - merge.startRow + 1 : 1
                    const colWidth = merge
                      ? (colOffsets[merge.endCol + 1] ?? 0) - (colOffsets[merge.startCol] ?? 0)
                      : (scaledColumnWidths[colIdx] ?? 100)
                    const cellHeight = Math.min(
                      rowSpan * scaledRowHeight,
                      MAX_VIRTUAL_CANVAS_HEIGHT
                    )
                    const colLeft = scaledRowHeaderWidth + (colOffsets[colIdx] ?? 0)
                    const value = rowCells?.get(colIdx) ?? ''
                    const isMatch = findHitKeySet.has(cellKey)
                    const isActiveMatch =
                      activeHit !== null &&
                      activeHit.rowIndex === rowIdx &&
                      activeHit.colIndex === colIdx
                    const isActiveCell = rowIdx === activeOriginRow && colIdx === activeOriginCol
                    const isInRange =
                      isMultiCell &&
                      rowIdx >= minRow &&
                      rowIdx <= maxRow &&
                      colIdx >= minCol &&
                      colIdx <= maxCol
                    const isNumeric = rowIdx > 0 && isNumericDisplayValue(value)
                    const isError = isSpreadsheetErrorValue(value)

                    return (
                      <div
                        key={`cell-${rowIdx}-${colIdx}`}
                        id={`${gridIdPrefix}-r${rowIdx}-c${colIdx}`}
                        role="gridcell"
                        aria-colindex={colIdx + 2}
                        aria-colspan={colSpan > 1 ? colSpan : undefined}
                        aria-rowspan={rowSpan > 1 ? rowSpan : undefined}
                        aria-selected={isActiveCell || isInRange ? true : undefined}
                        data-cell-ref={`${columnIndexToLabel(colIdx)}${rowIdx + 1}`}
                        data-active={isActiveCell ? '' : undefined}
                        data-range-anchor={isMultiCell && isActiveCell ? '' : undefined}
                        data-in-range={isInRange && !isActiveCell ? '' : undefined}
                        data-merged={merge ? '' : undefined}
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
                          height: `${cellHeight}px`
                        }}
                        onPointerDown={(event) => {
                          handleCellPointerDown(rowIdx, colIdx, event)
                        }}
                        onPointerEnter={() => {
                          handleCellPointerEnter(rowIdx, colIdx)
                        }}
                        onClick={(event) => {
                          handleCellClick(rowIdx, colIdx, event.shiftKey)
                        }}
                      >
                        {value}
                      </div>
                    )
                  })}
                </div>
              )
            })}

            {isMultiCell && overlayWidth > 0 && overlayHeight > 0 ? (
              <div
                aria-hidden="true"
                data-slot="spreadsheet-selection-overlay"
                className={cx(!unstyled && 'kumi-spreadsheet-selection-overlay') || undefined}
                style={{
                  top: `${overlayTop}px`,
                  insetInlineStart: `${overlayLeft}px`,
                  width: `${overlayWidth}px`,
                  height: `${overlayHeight}px`
                }}
              />
            ) : null}
          </div>
        </div>

        <SheetTabBar
          sheets={workbook.sheets}
          activeSheetIndex={safeSheetIndex}
          onSelectSheet={handleSelectSheet}
          activeSheet={activeSheet}
          selectionNumericCount={selectionSummary.numericCount}
          selectionSum={selectionSummary.sum}
          sheetLabels={sheetLabels}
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
            icon={<X size={15} />}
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
  readonly selectionNumericCount: number
  readonly selectionSum: number
  readonly sheetLabels: SpreadsheetViewerLabels
  readonly unstyled: boolean
}

function SheetTabBar({
  sheets,
  activeSheetIndex,
  onSelectSheet,
  activeSheet,
  selectionNumericCount,
  selectionSum,
  sheetLabels,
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
      const effectiveDir = resolveEffectiveDirection(event.currentTarget, dir)
      const forward = event.key === 'ArrowRight' ? effectiveDir !== 'rtl' : effectiveDir === 'rtl'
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
        aria-label={sheetLabels.worksheets}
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
        <div className={cx(!unstyled && 'kumi-spreadsheet-summary') || undefined}>
          {selectionNumericCount >= 2 ? (
            <span
              data-slot="spreadsheet-selection-sum"
              className={cx(!unstyled && 'kumi-spreadsheet-summary-metric') || undefined}
            >
              {sheetLabels.selectionSum(formatSummaryNumber(selectionSum))}
            </span>
          ) : null}
          <span
            data-slot="spreadsheet-stats"
            className={cx(!unstyled && 'kumi-spreadsheet-stats') || undefined}
          >
            {sheetLabels.sheetStats(activeSheet.rowCount, activeSheet.colCount)}
          </span>
        </div>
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
      if (typeof workerSrc === 'function') {
        const created: unknown = workerSrc()
        if (!isValidWorker(created)) {
          throw new Error(
            'Invalid spreadsheet "workerSrc" factory return value: expected a Worker object with postMessage() and terminate().'
          )
        }
        worker = created
      } else {
        const trimmed = workerSrc.trim()
        if (trimmed.length === 0 || UNSAFE_WORKER_SCHEME_RE.test(trimmed)) {
          throw new Error(
            `Invalid spreadsheet "workerSrc" scheme ("${trimmed}"): provide a local worker URL or "() => Worker" factory.`
          )
        }
        worker = new Worker(trimmed, { type: 'module' })
      }
    } catch (err: unknown) {
      // Why: Convert Worker construction failures (e.g. invalid URL, invalid factory return, or CSP block) into rejected promise for error state.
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

    try {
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
    } catch (err: unknown) {
      // Why: Ensure worker listeners and instance are cleaned up if dispatch fails synchronously.
      cleanup()
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  })
}

function isValidWorker(value: unknown): value is Worker {
  return (
    typeof value === 'object' &&
    value !== null &&
    'postMessage' in value &&
    typeof value.postMessage === 'function' &&
    'terminate' in value &&
    typeof value.terminate === 'function' &&
    'addEventListener' in value &&
    typeof value.addEventListener === 'function' &&
    'removeEventListener' in value &&
    typeof value.removeEventListener === 'function'
  )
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
const FALLBACK_NUMBER_RE =
  /^(?:[+-]?\s*(?:\$|€|£|¥)|(?:\$|€|£|¥)\s*[+-]?|[+-]?)\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?$/

function isNumericDisplayValue(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed.length === 0) return false
  return NUMERIC_DISPLAY_RE.test(trimmed)
}

function parseFallbackNumericDisplay(value: string): number | null {
  const trimmed = value.trim()
  if (!FALLBACK_NUMBER_RE.test(trimmed)) return null
  const isPercent = trimmed.endsWith('%')
  const cleaned = trimmed.replaceAll(/[$€£¥,%\s]/g, '')
  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed)) return null
  return isPercent ? parsed / 100 : parsed
}

function getSpreadsheetWorkerSrcKey(workerSrc: SpreadsheetViewerOptions['workerSrc']): string {
  if (workerSrc === undefined || workerSrc === null) return 'none'
  if (typeof workerSrc === 'function') return 'factory'
  return `url:${workerSrc}`
}

function resolveEffectiveDirection(
  el: HTMLElement | null,
  contextDir: 'ltr' | 'rtl'
): 'ltr' | 'rtl' {
  if (el && typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(el).direction
    if (computed === 'rtl') return 'rtl'
    const closestDir = el.closest('[dir]')?.getAttribute('dir')?.toLowerCase()
    if (closestDir === 'rtl') return 'rtl'
    if (closestDir === 'ltr') return 'ltr'
  }
  return contextDir
}

function formatSummaryNumber(value: number): string {
  if (!Number.isFinite(value)) return '0'
  if (Number.isInteger(value)) return value.toLocaleString('en-US')
  return Number(value.toPrecision(10)).toLocaleString('en-US', { maximumFractionDigits: 4 })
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
  readonly copiedNotice: CopiedNotice
  readonly sheetLabels: SpreadsheetViewerLabels
  readonly unstyled: boolean
}

function SpreadsheetFormulaBar({
  cellRef,
  value,
  copiedNotice,
  sheetLabels,
  unstyled
}: SpreadsheetFormulaBarProps): ReactNode {
  const tokens = useMemo(() => (value.startsWith('=') ? tokenizeFormula(value) : null), [value])

  return (
    <div
      role="region"
      aria-label={sheetLabels.formulaBar}
      data-slot="spreadsheet-formula-bar"
      className={cx(!unstyled && 'kumi-spreadsheet-formula-bar') || undefined}
    >
      <span
        data-slot="spreadsheet-active-ref"
        aria-label={sheetLabels.activeCell}
        title={cellRef}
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
      {copiedNotice !== 'none' ? (
        <span
          role="status"
          data-slot="spreadsheet-copied"
          className={cx(!unstyled && 'kumi-spreadsheet-formula-copied') || undefined}
        >
          {copiedNotice === 'truncated'
            ? sheetLabels.copiedTruncated(MAX_COPY_CELLS)
            : sheetLabels.copied}
        </span>
      ) : null}
    </div>
  )
}

function extractSpreadsheetLabels(
  labels?: Partial<FileViewerLabels & SpreadsheetViewerLabels>
): Partial<SpreadsheetViewerLabels> | undefined {
  if (!labels) return undefined
  const extracted: {
    emptySheet?: string
    selectAll?: string
    worksheets?: string
    formulaBar?: string
    activeCell?: string
    copied?: string
    copiedTruncated?: (maxCells: number) => string
    selectionSum?: (formattedSum: string) => string
    sheetStats?: (rowCount: number, colCount: number) => string
  } = {}
  let hasAny = false
  if (labels.emptySheet !== undefined) {
    extracted.emptySheet = labels.emptySheet
    hasAny = true
  }
  if (labels.selectAll !== undefined) {
    extracted.selectAll = labels.selectAll
    hasAny = true
  }
  if (labels.worksheets !== undefined) {
    extracted.worksheets = labels.worksheets
    hasAny = true
  }
  if (labels.formulaBar !== undefined) {
    extracted.formulaBar = labels.formulaBar
    hasAny = true
  }
  if (labels.activeCell !== undefined) {
    extracted.activeCell = labels.activeCell
    hasAny = true
  }
  if (labels.copied !== undefined) {
    extracted.copied = labels.copied
    hasAny = true
  }
  if (labels.copiedTruncated !== undefined) {
    extracted.copiedTruncated = labels.copiedTruncated
    hasAny = true
  }
  if (labels.selectionSum !== undefined) {
    extracted.selectionSum = labels.selectionSum
    hasAny = true
  }
  if (labels.sheetStats !== undefined) {
    extracted.sheetStats = labels.sheetStats
    hasAny = true
  }
  return hasAny ? extracted : undefined
}

function mergeSpreadsheetLabels(
  overrides?: Partial<SpreadsheetViewerLabels>
): SpreadsheetViewerLabels {
  if (!overrides) {
    return DEFAULT_SPREADSHEET_VIEWER_LABELS
  }
  return {
    emptySheet: overrides.emptySheet ?? DEFAULT_SPREADSHEET_VIEWER_LABELS.emptySheet,
    selectAll: overrides.selectAll ?? DEFAULT_SPREADSHEET_VIEWER_LABELS.selectAll,
    worksheets: overrides.worksheets ?? DEFAULT_SPREADSHEET_VIEWER_LABELS.worksheets,
    formulaBar: overrides.formulaBar ?? DEFAULT_SPREADSHEET_VIEWER_LABELS.formulaBar,
    activeCell: overrides.activeCell ?? DEFAULT_SPREADSHEET_VIEWER_LABELS.activeCell,
    copied: overrides.copied ?? DEFAULT_SPREADSHEET_VIEWER_LABELS.copied,
    copiedTruncated: overrides.copiedTruncated ?? DEFAULT_SPREADSHEET_VIEWER_LABELS.copiedTruncated,
    selectionSum: overrides.selectionSum ?? DEFAULT_SPREADSHEET_VIEWER_LABELS.selectionSum,
    sheetStats: overrides.sheetStats ?? DEFAULT_SPREADSHEET_VIEWER_LABELS.sheetStats
  }
}

interface SpreadsheetMergeIndex {
  readonly originMap: ReadonlyMap<string, ParsedMergeRange>
  readonly merges: readonly ParsedMergeRange[]
  readonly findMergeAt: (row: number, col: number) => ParsedMergeRange | undefined
  readonly isCoveredCell: (row: number, col: number) => boolean
  readonly findOverlappingMerges: (
    startRow: number,
    endRowExclusive: number,
    startCol: number,
    endColExclusive: number
  ) => readonly ParsedMergeRange[]
}

function buildMergeIndex(rawMerges: readonly ParsedMergeRange[]): SpreadsheetMergeIndex {
  const originMap = new Map<string, ParsedMergeRange>()
  if (rawMerges.length === 0) {
    return {
      originMap,
      merges: [],
      findMergeAt: () => undefined,
      isCoveredCell: () => false,
      findOverlappingMerges: () => []
    }
  }

  const merges = rawMerges.toSorted((a, b) => a.startRow - b.startRow || a.startCol - b.startCol)
  const prefixMaxEndRow: number[] = []
  let runningMaxEndRow = -1
  for (const merge of merges) {
    originMap.set(`${merge.startRow}:${merge.startCol}`, merge)
    if (merge.endRow > runningMaxEndRow) {
      runningMaxEndRow = merge.endRow
    }
    prefixMaxEndRow.push(runningMaxEndRow)
  }

  const findUpperBoundByStartRow = (targetRow: number): number => {
    let lo = 0
    let hi = merges.length - 1
    let ans = -1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      const item = merges[mid]
      if (item && item.startRow <= targetRow) {
        ans = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    return ans
  }

  const findMergeAt = (row: number, col: number): ParsedMergeRange | undefined => {
    const origin = originMap.get(`${row}:${col}`)
    if (origin) return origin
    const hi = findUpperBoundByStartRow(row)
    for (let i = hi; i >= 0; i -= 1) {
      if ((prefixMaxEndRow[i] ?? -1) < row) {
        break
      }
      const candidate = merges[i]
      if (
        candidate &&
        candidate.endRow >= row &&
        candidate.startCol <= col &&
        col <= candidate.endCol
      ) {
        return candidate
      }
    }
    return undefined
  }

  const isCoveredCell = (row: number, col: number): boolean => {
    if (originMap.has(`${row}:${col}`)) {
      return false
    }
    return findMergeAt(row, col) !== undefined
  }

  const findOverlappingMerges = (
    startRow: number,
    endRowExclusive: number,
    startCol: number,
    endColExclusive: number
  ): readonly ParsedMergeRange[] => {
    if (endRowExclusive <= startRow || endColExclusive <= startCol) {
      return []
    }
    const result: ParsedMergeRange[] = []
    const hi = findUpperBoundByStartRow(endRowExclusive - 1)
    for (let i = hi; i >= 0; i -= 1) {
      if ((prefixMaxEndRow[i] ?? -1) < startRow) {
        break
      }
      const candidate = merges[i]
      if (
        candidate &&
        candidate.endRow >= startRow &&
        candidate.endCol >= startCol &&
        candidate.startCol < endColExclusive
      ) {
        result.push(candidate)
      }
    }
    return result
  }

  return { originMap, merges, findMergeAt, isCoveredCell, findOverlappingMerges }
}
