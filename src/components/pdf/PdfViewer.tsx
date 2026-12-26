// PDF viewer with bundler-agnostic offline worker config, virtualized canvas + text layer, cross-page find, and page thumbnail rail.
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  getDocument,
  GlobalWorkerOptions,
  PDFWorker,
  RenderingCancelledException,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask
} from 'pdfjs-dist'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type UIEvent as ReactUIEvent
} from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { clamp, cx } from '../../utils/index.js'
import {
  createViewerRegistry,
  FileViewer,
  isAbortError,
  LightboxOverlay,
  readSourceAsBytes,
  useViewerFindMatch,
  useViewerStageControls,
  useViewerStatus,
  useViewerToolbarActions,
  ViewerRailPortal,
  ViewerThumbnailRail,
  type FileViewerLabels,
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource,
  type ViewerThumbnailItem,
  type ViewerToolbarAction
} from '../viewer/index.js'
import { useStableViewerSource } from '../viewer/useStableViewerSource.js'

export interface PdfViewerLabels {
  readonly previousPage: string
  readonly nextPage: string
  readonly pages: string
  readonly noPages: string
  readonly documentRegion: string
  readonly pageLabel: (pageNumber: number) => string
  readonly lightboxTitle: (name: string, pageNumber: number, totalPages: number) => string
}

export const DEFAULT_PDF_VIEWER_LABELS: PdfViewerLabels = {
  previousPage: 'Previous page',
  nextPage: 'Next page',
  pages: 'Pages',
  noPages: 'No pages',
  documentRegion: 'PDF document',
  pageLabel: (pageNumber) => `Page ${pageNumber}`,
  lightboxTitle: (name, pageNumber, totalPages) => `${name} — Page ${pageNumber} / ${totalPages}`
}

export interface PdfViewerOptions {
  /** Required offline PDF.js worker URL or factory function returning a Web Worker (zero CDN fallback). */
  readonly workerSrc?: string | (() => Worker)
  /** Optional local URL directory containing PDF.js binary CMap files (e.g. `"/assets/kumi-pdf/cmaps/"`). */
  readonly cMapUrl?: string
  /** Optional local URL directory containing PDF.js standard fonts (e.g. `"/assets/kumi-pdf/standard_fonts/"`). */
  readonly standardFontDataUrl?: string
  /** Controlled 1-based active page number. Pair with `onPageChange` for controlled navigation. */
  readonly page?: number
  /** Initial 1-based page number to display when the document loads in uncontrolled mode (defaults to 1). */
  readonly defaultPage?: number
  /** Callback fired whenever the active page or total page count changes. */
  readonly onPageChange?: (page: number, totalPages: number) => void
  /** Whether to expose the hover-reveal page thumbnail rail when pages are loaded (defaults to true). */
  readonly showThumbnails?: boolean
  /** Number of extra pages to render above and below the visible window (defaults to 2). */
  readonly overscan?: number
  /** Optional label overrides for PDF-specific toolbar, rail, page, and lightbox text. */
  readonly labels?: Partial<PdfViewerLabels>
}

export interface PdfViewerProps
  extends Omit<StandaloneViewerProps, 'labels'>, Omit<PdfViewerOptions, 'labels'> {
  readonly labels?: Partial<FileViewerLabels & PdfViewerLabels>
}

export interface PdfDocumentProps {
  readonly context: ViewerRenderContext
  readonly options?: PdfViewerOptions
}

interface PdfTextSpan {
  readonly str: string
  readonly left: number
  readonly top: number
  readonly fontSize: number
  readonly dir: string
}

interface PdfPageTextData {
  readonly pageNumber: number
  readonly spans: readonly PdfTextSpan[]
}

interface PdfFindMatch {
  readonly pageNumber: number
  readonly spanIndex: number
  readonly startOffset: number
  readonly endOffset: number
  readonly globalIndex: number
}

interface PdfLoadedState {
  readonly source: ViewerRenderContext['resolvedSource']
  readonly status: 'loading' | 'ready' | 'error'
  readonly document: PDFDocumentProxy | null
  readonly numPages: number
  readonly basePageWidth: number
  readonly basePageHeight: number
  readonly error?: Error
}

type ValidatedWorkerConfig =
  | { readonly ok: true; readonly kind: 'url'; readonly url: string }
  | { readonly ok: true; readonly kind: 'factory'; readonly factory: () => Worker }
  | { readonly ok: false; readonly error: Error }

type PdfDocumentInitParams = NonNullable<Parameters<typeof getDocument>[0]>

const DEFAULT_PAGE_WIDTH = 612
const DEFAULT_PAGE_HEIGHT = 792
const PAGE_VERTICAL_GAP = 24
const DEFAULT_OVERSCAN = 2
const THUMBNAIL_SCALE = 0.3
const WHEEL_ZOOM_STEP = 0.12
const UNSAFE_WORKER_SCHEME_RE = /^\s*(?:javascript|vbscript|data)\s*:/i
const EMPTY_TEXT_SPANS: readonly PdfTextSpan[] = []
const EMPTY_FIND_MATCHES: readonly PdfFindMatch[] = []

let pdfWorkerInitChain: Promise<void> = Promise.resolve()

function enqueuePdfUrlInit<T>(fn: () => T): Promise<T> {
  const next = pdfWorkerInitChain.then(fn, fn)
  pdfWorkerInitChain = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

const PdfStandaloneOptionsContext = createContext<PdfViewerOptions | null>(null)

function PdfStandaloneDocument({ context }: { readonly context: ViewerRenderContext }): ReactNode {
  const options = useContext(PdfStandaloneOptionsContext)
  return <PdfDocument context={context} options={options ?? undefined} />
}

/**
 * Standalone PDF viewer component sharing FileViewer chrome, two-stage loading, virtualized pages,
 * selectable text layer, cross-page find, and page thumbnail rail.
 */
export function PdfViewer({
  source,
  name = 'document.pdf',
  size,
  workerSrc,
  cMapUrl,
  standardFontDataUrl,
  page,
  defaultPage,
  onPageChange,
  showThumbnails = true,
  overscan,
  labels,
  ...viewerProps
}: PdfViewerProps): ReactNode {
  const stableSource = useStableViewerSource(source)
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'application/pdf',
      extension: 'pdf',
      size,
      source: stableSource
    }),
    [name, size, stableSource]
  )

  const pdfLabels = useMemo<Partial<PdfViewerLabels> | undefined>(
    () =>
      labels?.previousPage !== undefined ||
      labels?.nextPage !== undefined ||
      labels?.pages !== undefined ||
      labels?.noPages !== undefined ||
      labels?.documentRegion !== undefined ||
      labels?.pageLabel !== undefined ||
      labels?.lightboxTitle !== undefined
        ? {
            previousPage: labels.previousPage,
            nextPage: labels.nextPage,
            pages: labels.pages,
            noPages: labels.noPages,
            documentRegion: labels.documentRegion,
            pageLabel: labels.pageLabel,
            lightboxTitle: labels.lightboxTitle
          }
        : undefined,
    [
      labels?.documentRegion,
      labels?.lightboxTitle,
      labels?.nextPage,
      labels?.noPages,
      labels?.pageLabel,
      labels?.pages,
      labels?.previousPage
    ]
  )

  const options = useMemo<PdfViewerOptions>(
    () => ({
      workerSrc,
      cMapUrl,
      standardFontDataUrl,
      page,
      defaultPage,
      onPageChange,
      showThumbnails,
      overscan,
      labels: pdfLabels
    }),
    [
      cMapUrl,
      defaultPage,
      onPageChange,
      overscan,
      page,
      pdfLabels,
      showThumbnails,
      standardFontDataUrl,
      workerSrc
    ]
  )

  const registry = useMemo(() => {
    const plugin: ViewerPlugin = {
      id: 'kumi:pdf-standalone',
      priority: 20,
      initialStatus: 'loading',
      capabilities: {
        zoom: true,
        rotate: true,
        find: true,
        thumbnails: showThumbnails,
        fullscreen: true
      },
      canHandle: () => true,
      render: (ctx) => <PdfStandaloneDocument context={ctx} />
    }
    return createViewerRegistry().use(plugin)
  }, [showThumbnails])

  return (
    <PdfStandaloneOptionsContext.Provider value={options}>
      <FileViewer {...viewerProps} labels={labels} resource={resource} registry={registry} />
    </PdfStandaloneOptionsContext.Provider>
  )
}

/**
 * Internal PDF document body rendered inside FileViewer (used by both PdfViewer and pdfViewerPlugin).
 */
export function PdfDocument({ context, options }: PdfDocumentProps): ReactNode {
  const {
    resource,
    resolvedSource,
    zoom,
    setZoom,
    findOpen,
    findQuery,
    findCaseSensitive,
    labels,
    unstyled
  } = context
  const stageControls = useViewerStageControls()

  const showThumbnails = options?.showThumbnails ?? true
  const overscan = Math.max(0, options?.overscan ?? DEFAULT_OVERSCAN)
  const controlledPage = options?.page
  const isControlledPage = controlledPage !== undefined
  const defaultPageOption = options?.defaultPage ?? 1
  const onPageChange = options?.onPageChange
  const workerSrcKey = getWorkerSrcKey(options?.workerSrc)
  const pdfLabels = useMemo<PdfViewerLabels>(
    () => mergePdfViewerLabels(options?.labels),
    [options?.labels]
  )

  const [state, setState] = useState<PdfLoadedState>({
    source: resolvedSource,
    status: 'loading',
    document: null,
    numPages: 0,
    basePageWidth: DEFAULT_PAGE_WIDTH,
    basePageHeight: DEFAULT_PAGE_HEIGHT
  })

  const [uncontrolledPage, setUncontrolledPage] = useState<number>(1)
  const [scrollTop, setScrollTop] = useState<number>(0)
  const [viewportHeight, setViewportHeight] = useState<number>(0)
  const [pageDimensionsMap, setPageDimensionsMap] = useState<
    ReadonlyMap<number, { readonly width: number; readonly height: number }>
  >(() => new Map())
  const [pageTextMap, setPageTextMap] = useState<ReadonlyMap<number, PdfPageTextData>>(
    () => new Map()
  )
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(0)

  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const indexedPagesRef = useRef<Set<number>>(new Set())
  const inFlightPagesRef = useRef<Set<number>>(new Set())
  const rawPageItemsRef = useRef<Map<number, readonly unknown[]>>(new Map())
  const currentPageRef = useRef<number>(1)
  const controlledPageRef = useRef<number | undefined>(controlledPage)
  const isControlledPageRef = useRef<boolean>(isControlledPage)
  useIsomorphicLayoutEffect(() => {
    controlledPageRef.current = controlledPage
    isControlledPageRef.current = isControlledPage
  }, [controlledPage, isControlledPage])
  const zoomRef = useRef<number>(zoom)
  const onPageChangeRef = useRef(onPageChange)
  const defaultPageRef = useRef(defaultPageOption)
  const workerSrcRef = useRef(options?.workerSrc)
  const pendingInitialScrollPageRef = useRef<number | null>(null)
  const prevSyncedControlledPageRef = useRef<{
    readonly doc: PDFDocumentProxy
    readonly page: number
  } | null>(null)
  const scrollOriginatedPageRef = useRef<number | null>(null)
  const lastScrollNotifiedPageRef = useRef<number | null>(null)
  const prevLayoutRef = useRef<{
    readonly doc: PDFDocumentProxy
    readonly zoom: number
    readonly rotation: number
    readonly totalExtent: number
  } | null>(null)
  const lastReportedPageRef = useRef<{ readonly page: number; readonly total: number } | null>(null)
  const suppressScrollSyncRef = useRef<boolean>(false)

  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  useEffect(() => {
    onPageChangeRef.current = onPageChange
  }, [onPageChange])

  useEffect(() => {
    defaultPageRef.current = defaultPageOption
  }, [defaultPageOption])

  useEffect(() => {
    workerSrcRef.current = options?.workerSrc
  }, [options?.workerSrc])

  // Load PDF document safely via pdfjs-dist with strict offline worker validation and clean teardown.
  useEffect(() => {
    const workerConfig = validateWorkerSrc(workerSrcRef.current)
    if (!workerConfig.ok) {
      setState({
        source: resolvedSource,
        status: 'error',
        document: null,
        numPages: 0,
        basePageWidth: DEFAULT_PAGE_WIDTH,
        basePageHeight: DEFAULT_PAGE_HEIGHT,
        error: workerConfig.error
      })
      return
    }

    const controller = new AbortController()
    let active = true
    let loadingTask: PDFDocumentLoadingTask | null = null
    let loadedDoc: PDFDocumentProxy | null = null
    let ownedPdfWorker: PDFWorker | null = null
    let ownedWorkerPort: Worker | null = null

    setState({
      source: resolvedSource,
      status: 'loading',
      document: null,
      numPages: 0,
      basePageWidth: DEFAULT_PAGE_WIDTH,
      basePageHeight: DEFAULT_PAGE_HEIGHT
    })
    indexedPagesRef.current.clear()
    inFlightPagesRef.current.clear()
    rawPageItemsRef.current.clear()
    pendingInitialScrollPageRef.current = null
    prevSyncedControlledPageRef.current = null
    scrollOriginatedPageRef.current = null
    lastScrollNotifiedPageRef.current = null
    prevLayoutRef.current = null
    lastReportedPageRef.current = null
    setPageDimensionsMap(new Map())
    setPageTextMap(new Map())
    setScrollTop(0)

    const run = async () => {
      const rawBytes = await readSourceAsBytes(resolvedSource, { signal: controller.signal })
      if (!active || controller.signal.aborted) return

      // readSourceAsBytes already returns a freshly owned Uint8Array; only slice if it is a sub-view of a larger buffer.
      const ownedBytes =
        rawBytes.byteOffset === 0 && rawBytes.byteLength === rawBytes.buffer.byteLength
          ? rawBytes
          : rawBytes.slice()

      const initParams: PdfDocumentInitParams = {
        data: ownedBytes
      }

      const normalizedCMapUrl = normalizeDirectoryUrl(options?.cMapUrl)
      if (normalizedCMapUrl) {
        initParams.cMapUrl = normalizedCMapUrl
        initParams.cMapPacked = true
      }

      const normalizedFontUrl = normalizeDirectoryUrl(options?.standardFontDataUrl)
      if (normalizedFontUrl) {
        initParams.standardFontDataUrl = normalizedFontUrl
      }

      let task: PDFDocumentLoadingTask
      if (workerConfig.kind === 'url') {
        const queuedTask = await enqueuePdfUrlInit(() => {
          if (!active || controller.signal.aborted) {
            return null
          }
          GlobalWorkerOptions.workerPort = null
          GlobalWorkerOptions.workerSrc = workerConfig.url
          return getDocument(initParams)
        })
        if (!queuedTask) return
        task = queuedTask
        if (!active || controller.signal.aborted) {
          await teardownPdfSession(task, null, ownedPdfWorker, ownedWorkerPort)
          return
        }
      } else {
        const createdWorker = instantiateWorkerFactory(workerConfig.factory)
        ownedWorkerPort = createdWorker
        ownedPdfWorker = PDFWorker.create({ port: createdWorker })
        initParams.worker = ownedPdfWorker
        task = getDocument(initParams)
      }

      loadingTask = task

      const pdfDoc = await task.promise
      loadedDoc = pdfDoc
      if (!active || controller.signal.aborted) {
        await teardownPdfSession(task, pdfDoc, ownedPdfWorker, ownedWorkerPort)
        loadingTask = null
        loadedDoc = null
        ownedPdfWorker = null
        ownedWorkerPort = null
        return
      }

      const numPages = Math.max(0, pdfDoc.numPages)
      let baseWidth = DEFAULT_PAGE_WIDTH
      let baseHeight = DEFAULT_PAGE_HEIGHT

      if (numPages > 0) {
        const firstPage = await pdfDoc.getPage(1)
        if (!active || controller.signal.aborted) {
          await teardownPdfSession(task, pdfDoc, ownedPdfWorker, ownedWorkerPort)
          loadingTask = null
          loadedDoc = null
          ownedPdfWorker = null
          ownedWorkerPort = null
          return
        }
        const firstViewport = firstPage.getViewport({
          scale: 1,
          rotation: getEffectivePageRotation(firstPage, 0)
        })
        if (firstViewport.width > 0 && firstViewport.height > 0) {
          baseWidth = firstViewport.width
          baseHeight = firstViewport.height
        }
      }

      const desiredStart =
        controlledPageRef.current !== undefined ? controlledPageRef.current : defaultPageRef.current
      const startPage = numPages > 0 ? clamp(Math.trunc(desiredStart), 1, numPages) : 1
      currentPageRef.current = startPage
      pendingInitialScrollPageRef.current = startPage > 1 ? startPage : null
      if (!isControlledPageRef.current) {
        setUncontrolledPage(startPage)
      }
      setState({
        source: resolvedSource,
        status: 'ready',
        document: pdfDoc,
        numPages,
        basePageWidth: baseWidth,
        basePageHeight: baseHeight
      })
    }

    run().catch((err: unknown) => {
      void teardownPdfSession(loadingTask, loadedDoc, ownedPdfWorker, ownedWorkerPort)
      loadingTask = null
      loadedDoc = null
      ownedPdfWorker = null
      ownedWorkerPort = null
      if (!active || controller.signal.aborted || isAbortError(err)) return
      const normalized = err instanceof Error ? err : new Error(String(err))
      setState({
        source: resolvedSource,
        status: 'error',
        document: null,
        numPages: 0,
        basePageWidth: DEFAULT_PAGE_WIDTH,
        basePageHeight: DEFAULT_PAGE_HEIGHT,
        error: normalized
      })
    })

    return () => {
      active = false
      controller.abort()
      void teardownPdfSession(loadingTask, loadedDoc, ownedPdfWorker, ownedWorkerPort)
      loadingTask = null
      loadedDoc = null
      ownedPdfWorker = null
      ownedWorkerPort = null
    }
  }, [options?.cMapUrl, options?.standardFontDataUrl, resolvedSource, workerSrcKey])

  const isCurrent = state.source === resolvedSource
  const status = isCurrent ? state.status : 'loading'
  const loadError = isCurrent ? state.error : undefined
  const pdfDocument = isCurrent ? state.document : null
  const numPages = isCurrent ? state.numPages : 0

  const currentPage =
    numPages > 0
      ? clamp(Math.trunc(isControlledPage ? controlledPage : uncontrolledPage), 1, numPages)
      : 1
  useIsomorphicLayoutEffect(() => {
    currentPageRef.current = currentPage
  }, [currentPage])

  useViewerStatus(status, loadError)

  // Notify host when active page or page count changes once document is ready in uncontrolled mode.
  useEffect(() => {
    if (status !== 'ready' || numPages <= 0 || isControlledPage) {
      return
    }
    const prev = lastReportedPageRef.current
    if (prev && prev.page === currentPage && prev.total === numPages) {
      return
    }
    lastReportedPageRef.current = { page: currentPage, total: numPages }
    onPageChangeRef.current?.(currentPage, numPages)
  }, [currentPage, isControlledPage, numPages, status])

  // Track viewport height for virtualized page windowing.
  useEffect(() => {
    const el = scrollContainerRef.current
    if (!el) return

    const syncHeight = () => {
      if (el.clientHeight > 0) {
        setViewportHeight(el.clientHeight)
      }
    }
    syncHeight()

    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(syncHeight)
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [status])

  // Support Ctrl/Cmd + wheel zoom directly inside the PDF scroll viewport.
  useEffect(() => {
    const el = scrollContainerRef.current
    if (!el) return
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      stageControls.setFitMode('none')
      const factor = event.deltaY < 0 ? 1 + WHEEL_ZOOM_STEP : 1 / (1 + WHEEL_ZOOM_STEP)
      setZoom(zoomRef.current * factor)
    }
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', handleWheel)
    }
  }, [setZoom, stageControls.setFitMode, status])

  // Single-page Fit page / Fit width calculation (uses active page dimensions; never shrinks the whole stack).
  useEffect(() => {
    if (stageControls.fitRequestKey <= 0 || stageControls.fitMode === 'none') {
      return
    }
    const el = scrollContainerRef.current
    if (!el) return
    const style = getComputedStyle(el)
    const padX =
      (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0)
    const padY =
      (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0)
    const availW = el.clientWidth - padX
    const availH = el.clientHeight - padY
    if (availW <= 0 || availH <= 0) return

    const activeDims = pageDimensionsMap.get(currentPageRef.current)
    const naturalW = activeDims?.width ?? state.basePageWidth
    const naturalH = activeDims?.height ?? state.basePageHeight
    const fitRotation = ((stageControls.rotation % 360) + 360) % 360
    const swapped = fitRotation === 90 || fitRotation === 270
    const pageW = swapped ? naturalH : naturalW
    const pageH = swapped ? naturalW : naturalH
    if (pageW <= 0 || pageH <= 0) return

    const ratioW = availW / pageW
    const ratioH = availH / pageH
    const targetZoom = stageControls.fitMode === 'width' ? ratioW : Math.min(ratioW, ratioH)
    setZoom(targetZoom)
  }, [
    pageDimensionsMap,
    setZoom,
    stageControls.fitMode,
    stageControls.fitRequestKey,
    stageControls.rotation,
    state.basePageHeight,
    state.basePageWidth
  ])

  const normalizedRotation = ((stageControls.rotation % 360) + 360) % 360
  const rotationSwapped = normalizedRotation === 90 || normalizedRotation === 270
  const effectiveBaseWidth = rotationSwapped ? state.basePageHeight : state.basePageWidth
  const effectiveBaseHeight = rotationSwapped ? state.basePageWidth : state.basePageHeight

  const pageLayout = useMemo(
    () =>
      computePdfPageLayout(
        numPages,
        pageDimensionsMap,
        state.basePageWidth,
        state.basePageHeight,
        rotationSwapped,
        zoom
      ),
    [numPages, pageDimensionsMap, rotationSwapped, state.basePageHeight, state.basePageWidth, zoom]
  )

  const handlePageSizeMeasured = useCallback(
    (measuredPage: number, naturalWidth: number, naturalHeight: number) => {
      if (naturalWidth <= 0 || naturalHeight <= 0) return
      setPageDimensionsMap((prev) => {
        const existing = prev.get(measuredPage)
        if (
          existing &&
          Math.abs(existing.width - naturalWidth) < 0.5 &&
          Math.abs(existing.height - naturalHeight) < 0.5
        ) {
          return prev
        }
        const next = new Map(prev)
        next.set(measuredPage, { width: naturalWidth, height: naturalHeight })
        return next
      })
    },
    []
  )

  const goToPage = useCallback(
    (targetPage: number) => {
      if (numPages <= 0) return
      const clamped = clamp(Math.trunc(targetPage), 1, numPages)
      if (isControlledPageRef.current) {
        if (clamped !== currentPageRef.current) {
          lastScrollNotifiedPageRef.current = null
          scrollOriginatedPageRef.current = null
          onPageChangeRef.current?.(clamped, numPages)
        }
        return
      }
      currentPageRef.current = clamped
      setUncontrolledPage(clamped)

      const el = scrollContainerRef.current
      if (el) {
        const targetTop = pageLayout.entries[clamped - 1]?.top ?? 0
        suppressScrollSyncRef.current = true
        el.scrollTop = targetTop
        setScrollTop(targetTop)
        scheduleReleaseScrollSync(suppressScrollSyncRef)
      }
    },
    [numPages, pageLayout]
  )

  const goToPageRef = useRef(goToPage)
  useEffect(() => {
    goToPageRef.current = goToPage
  }, [goToPage])

  // Scroll to defaultPage / initial controlled page > 1 once the document finishes loading and the scroll viewport mounts.
  useEffect(() => {
    if (status !== 'ready' || !pdfDocument) return
    const targetPage = pendingInitialScrollPageRef.current
    if (targetPage === null || targetPage <= 1) return
    const el = scrollContainerRef.current
    if (!el) return
    pendingInitialScrollPageRef.current = null
    const targetTop = pageLayout.entries[targetPage - 1]?.top ?? 0
    suppressScrollSyncRef.current = true
    el.scrollTop = targetTop
    setScrollTop(targetTop)
    scheduleReleaseScrollSync(suppressScrollSyncRef)
  }, [pageLayout, pdfDocument, status])

  // Keep scroll viewport synced when the host updates the controlled `page` prop externally.
  useEffect(() => {
    if (status !== 'ready' || !pdfDocument || !isControlledPage) {
      prevSyncedControlledPageRef.current = null
      return
    }
    const prev = prevSyncedControlledPageRef.current
    prevSyncedControlledPageRef.current = { doc: pdfDocument, page: currentPage }
    lastScrollNotifiedPageRef.current = null
    if (!prev || prev.doc !== pdfDocument || prev.page === currentPage) {
      return
    }
    if (scrollOriginatedPageRef.current === currentPage) {
      scrollOriginatedPageRef.current = null
      return
    }
    scrollOriginatedPageRef.current = null
    const el = scrollContainerRef.current
    if (!el) return
    const targetTop = pageLayout.entries[currentPage - 1]?.top ?? 0
    suppressScrollSyncRef.current = true
    el.scrollTop = targetTop
    setScrollTop(targetTop)
    scheduleReleaseScrollSync(suppressScrollSyncRef)
  }, [currentPage, isControlledPage, pageLayout, pdfDocument, status])

  // Preserve proportional vertical scroll position when zoom or rotation changes the stack extent.
  useEffect(() => {
    if (status !== 'ready' || !pdfDocument) {
      prevLayoutRef.current = null
      return
    }
    const prev = prevLayoutRef.current
    prevLayoutRef.current = {
      doc: pdfDocument,
      zoom,
      rotation: normalizedRotation,
      totalExtent: pageLayout.totalExtent
    }
    if (
      !prev ||
      prev.doc !== pdfDocument ||
      prev.totalExtent <= 0 ||
      (prev.zoom === zoom && prev.rotation === normalizedRotation) ||
      prev.totalExtent === pageLayout.totalExtent
    ) {
      return
    }
    const el = scrollContainerRef.current
    if (!el) return
    const currentScrollTop = el.scrollTop
    if (currentScrollTop <= 0) return
    const nextTop = Math.round(currentScrollTop * (pageLayout.totalExtent / prev.totalExtent))
    suppressScrollSyncRef.current = true
    el.scrollTop = nextTop
    setScrollTop(nextTop)
    scheduleReleaseScrollSync(suppressScrollSyncRef)
  }, [normalizedRotation, pageLayout.totalExtent, pdfDocument, status, zoom])

  const goToPreviousPage = useCallback(() => {
    goToPage(currentPageRef.current - 1)
  }, [goToPage])

  const goToNextPage = useCallback(() => {
    goToPage(currentPageRef.current + 1)
  }, [goToPage])

  // Compute cross-page find matches across all indexed pages.
  const findMatches = useMemo<readonly PdfFindMatch[]>(() => {
    if (findQuery.length === 0 || numPages <= 0) {
      return EMPTY_FIND_MATCHES
    }
    return computeCrossPageMatches(pageTextMap, numPages, findQuery, findCaseSensitive)
  }, [findCaseSensitive, findQuery, numPages, pageTextMap])

  useEffect(() => {
    setActiveMatchIdx(0)
  }, [findCaseSensitive, findQuery, pdfDocument])

  const clampedMatchIdx =
    findMatches.length > 0
      ? ((activeMatchIdx % findMatches.length) + findMatches.length) % findMatches.length
      : 0

  const activeMatch = findMatches[clampedMatchIdx] ?? null
  const activeMatchPage = activeMatch?.pageNumber ?? null
  const activeMatchKey = activeMatch
    ? `${activeMatch.pageNumber}:${activeMatch.spanIndex}:${activeMatch.startOffset}:${activeMatch.endOffset}`
    : ''

  // Jump only when the active find match itself changes; scroll active mark into view on same-page stepping too.
  useEffect(() => {
    if (activeMatchPage === null) {
      return
    }
    if (activeMatchPage !== currentPageRef.current) {
      goToPageRef.current(activeMatchPage)
    }
    const activeMark = scrollContainerRef.current?.querySelector(
      '[data-slot="pdf-text-layer"] mark[data-active]'
    )
    if (activeMark && typeof activeMark.scrollIntoView === 'function') {
      activeMark.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [activeMatchKey, activeMatchPage])

  const handleNextMatch = useCallback(() => {
    if (findMatches.length === 0) return
    const nextIdx = (clampedMatchIdx + 1) % findMatches.length
    setActiveMatchIdx(nextIdx)
    const target = findMatches[nextIdx]
    if (target && target.pageNumber !== currentPageRef.current) {
      goToPageRef.current(target.pageNumber)
    }
  }, [clampedMatchIdx, findMatches])

  const handlePreviousMatch = useCallback(() => {
    if (findMatches.length === 0) return
    const prevIdx = (clampedMatchIdx - 1 + findMatches.length) % findMatches.length
    setActiveMatchIdx(prevIdx)
    const target = findMatches[prevIdx]
    if (target && target.pageNumber !== currentPageRef.current) {
      goToPageRef.current(target.pageNumber)
    }
  }, [clampedMatchIdx, findMatches])

  useViewerFindMatch(
    findQuery.length > 0
      ? {
          currentIndex: findMatches.length > 0 ? clampedMatchIdx + 1 : 0,
          totalMatches: findMatches.length,
          onNext: handleNextMatch,
          onPrevious: handlePreviousMatch
        }
      : null
  )

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'pdf-prev-page',
        label: pdfLabels.previousPage,
        icon: <ChevronLeft size={15} />,
        disabled: status !== 'ready' || currentPage <= 1,
        onSelect: goToPreviousPage
      },
      {
        id: 'pdf-next-page',
        label: pdfLabels.nextPage,
        icon: <ChevronRight size={15} />,
        disabled: status !== 'ready' || currentPage >= numPages,
        onSelect: goToNextPage
      }
    ],
    [
      currentPage,
      goToNextPage,
      goToPreviousPage,
      numPages,
      pdfLabels.nextPage,
      pdfLabels.previousPage,
      status
    ]
  )

  useViewerToolbarActions(toolbarActions)

  const handleScroll = useCallback(
    (event: ReactUIEvent<HTMLDivElement>) => {
      const el = event.currentTarget
      const nextTop = el.scrollTop
      setScrollTop(nextTop)
      if (suppressScrollSyncRef.current || numPages <= 0) {
        return
      }
      if (pageLayout.entries.length > 0) {
        const atBottom =
          el.scrollHeight > el.clientHeight && nextTop + el.clientHeight >= el.scrollHeight - 2
        const estimatedPage = atBottom ? numPages : findPageAtScrollTop(pageLayout.entries, nextTop)
        if (estimatedPage !== currentPageRef.current) {
          if (isControlledPageRef.current) {
            if (lastScrollNotifiedPageRef.current !== estimatedPage) {
              lastScrollNotifiedPageRef.current = estimatedPage
              scrollOriginatedPageRef.current = estimatedPage
              onPageChangeRef.current?.(estimatedPage, numPages)
            }
            return
          }
          currentPageRef.current = estimatedPage
          setUncontrolledPage(estimatedPage)
        }
      }
    },
    [numPages, pageLayout]
  )

  const handleStageKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'PageDown') {
        event.preventDefault()
        goToNextPage()
      } else if (event.key === 'PageUp') {
        event.preventDefault()
        goToPreviousPage()
      } else if (event.key === 'Home') {
        event.preventDefault()
        goToPage(1)
      } else if (event.key === 'End') {
        event.preventDefault()
        goToPage(numPages)
      }
    },
    [goToNextPage, goToPage, goToPreviousPage, numPages]
  )

  const thumbnailItems = useMemo<readonly ViewerThumbnailItem[]>(() => {
    if (numPages <= 0) return []
    const fallbackRatio =
      effectiveBaseHeight > 0 ? effectiveBaseWidth / effectiveBaseHeight : undefined
    const items: ViewerThumbnailItem[] = []
    for (let pageNumber = 1; pageNumber <= numPages; pageNumber += 1) {
      const dims = pageDimensionsMap.get(pageNumber)
      let aspectRatio = fallbackRatio
      if (dims && dims.width > 0 && dims.height > 0) {
        aspectRatio = rotationSwapped ? dims.height / dims.width : dims.width / dims.height
      }
      items.push({
        id: `pdf-thumb-${pageNumber}`,
        pageNumber,
        label: pdfLabels.pageLabel(pageNumber),
        aspectRatio
      })
    }
    return items
  }, [
    effectiveBaseHeight,
    effectiveBaseWidth,
    numPages,
    pageDimensionsMap,
    pdfLabels,
    rotationSwapped
  ])

  // Compute virtualized page range: scroll-based when laid out, currentPage-centered when viewportHeight is 0.
  let visibleStartPage = 0
  let visibleEndPage = -1
  if (numPages > 0) {
    if (viewportHeight > 0 && pageLayout.entries.length > 0) {
      const range = findVisiblePageRange(pageLayout.entries, scrollTop, viewportHeight)
      visibleStartPage = clamp(range.startPage - overscan, 1, numPages)
      visibleEndPage = clamp(range.endPage + overscan, 1, numPages)
    } else {
      visibleStartPage = clamp(currentPage - overscan, 1, numPages)
      visibleEndPage = clamp(currentPage + overscan, 1, numPages)
    }
  }

  const visiblePageNumbers = useMemo<readonly number[]>(() => {
    if (visibleStartPage <= 0 || visibleEndPage < visibleStartPage) return []
    const pages: number[] = []
    for (let p = visibleStartPage; p <= visibleEndPage; p += 1) {
      pages.push(p)
    }
    return pages
  }, [visibleEndPage, visibleStartPage])

  const extractSinglePageText = useCallback(
    async (
      doc: PDFDocumentProxy,
      pageNumber: number,
      rotation: number,
      signal: AbortSignal,
      isActive: () => boolean,
      ownedInFlight: Set<number>
    ) => {
      if (
        indexedPagesRef.current.has(pageNumber) ||
        inFlightPagesRef.current.has(pageNumber) ||
        !isActive() ||
        signal.aborted
      ) {
        return
      }
      inFlightPagesRef.current.add(pageNumber)
      ownedInFlight.add(pageNumber)
      try {
        const page = await doc.getPage(pageNumber)
        if (!isActive() || signal.aborted) {
          return
        }
        let items = rawPageItemsRef.current.get(pageNumber)
        if (!items) {
          const content = await page.getTextContent()
          if (!isActive() || signal.aborted) {
            return
          }
          items = content.items
          rawPageItemsRef.current.set(pageNumber, items)
        }
        const viewport = page.getViewport({
          scale: 1,
          rotation: getEffectivePageRotation(page, rotation)
        })
        const spans = extractTextSpans(items, viewport.transform)
        indexedPagesRef.current.add(pageNumber)
        setPageTextMap((prev) => {
          const next = new Map(prev)
          next.set(pageNumber, { pageNumber, spans })
          return next
        })
      } catch {
        // Why: Text extraction failures on individual pages must not abort rendering or indexing remaining pages.
      } finally {
        if (ownedInFlight.delete(pageNumber)) {
          inFlightPagesRef.current.delete(pageNumber)
        }
      }
    },
    []
  )

  // Re-project cached text spans when page rotation changes without calling getTextContent() again.
  useEffect(() => {
    if (!pdfDocument || rawPageItemsRef.current.size === 0) {
      return
    }
    let active = true
    const reproject = async () => {
      const updates = new Map<number, PdfPageTextData>()
      for (const [pageNumber, items] of rawPageItemsRef.current.entries()) {
        if (!active) return
        try {
          const page = await pdfDocument.getPage(pageNumber)
          if (!active) return
          const viewport = page.getViewport({
            scale: 1,
            rotation: getEffectivePageRotation(page, normalizedRotation)
          })
          updates.set(pageNumber, {
            pageNumber,
            spans: extractTextSpans(items, viewport.transform)
          })
        } catch {
          // Why: Ignore transient page lookup failures during rotation re-projection.
        }
      }
      if (active && updates.size > 0) {
        setPageTextMap((prev) => {
          const next = new Map(prev)
          for (const [pageNumber, data] of updates.entries()) {
            next.set(pageNumber, data)
          }
          return next
        })
      }
    }
    void reproject()
    return () => {
      active = false
    }
  }, [normalizedRotation, pdfDocument])

  // Lazily extract text for currently visible pages (plus overscan) only.
  useEffect(() => {
    if (!pdfDocument || visiblePageNumbers.length === 0) {
      return
    }
    const controller = new AbortController()
    const ownedInFlight = new Set<number>()
    let active = true
    const isActive = () => active

    const indexVisible = async () => {
      for (const pageNumber of visiblePageNumbers) {
        if (!active || controller.signal.aborted) return
        await extractSinglePageText(
          pdfDocument,
          pageNumber,
          normalizedRotation,
          controller.signal,
          isActive,
          ownedInFlight
        )
      }
    }

    void indexVisible()
    return () => {
      active = false
      controller.abort()
      for (const p of ownedInFlight) {
        inFlightPagesRef.current.delete(p)
      }
      ownedInFlight.clear()
    }
  }, [extractSinglePageText, normalizedRotation, pdfDocument, visiblePageNumbers])

  const [textIndexLatchedDoc, setTextIndexLatchedDoc] = useState<PDFDocumentProxy | null>(null)
  const shouldTriggerTextIndex =
    pdfDocument !== null && numPages > 0 && (findOpen || findQuery.length > 0)

  useEffect(() => {
    if (shouldTriggerTextIndex && textIndexLatchedDoc !== pdfDocument) {
      setTextIndexLatchedDoc(pdfDocument)
    }
  }, [pdfDocument, shouldTriggerTextIndex, textIndexLatchedDoc])

  const needsTextIndex =
    pdfDocument !== null &&
    numPages > 0 &&
    (shouldTriggerTextIndex || textIndexLatchedDoc === pdfDocument)

  // Index remaining pages sequentially once Find opens or a query becomes non-empty without restarting per keystroke.
  useEffect(() => {
    if (!pdfDocument || numPages <= 0 || !needsTextIndex) {
      return
    }
    const controller = new AbortController()
    const ownedInFlight = new Set<number>()
    let active = true
    const isActive = () => active

    const indexRemaining = async () => {
      for (let pageNumber = 1; pageNumber <= numPages; pageNumber += 1) {
        if (!active || controller.signal.aborted) return
        await extractSinglePageText(
          pdfDocument,
          pageNumber,
          normalizedRotation,
          controller.signal,
          isActive,
          ownedInFlight
        )
      }
    }

    void indexRemaining()
    return () => {
      active = false
      controller.abort()
      for (const p of ownedInFlight) {
        inFlightPagesRef.current.delete(p)
      }
      ownedInFlight.clear()
    }
  }, [extractSinglePageText, needsTextIndex, normalizedRotation, numPages, pdfDocument])

  const matchesByPage = useMemo(() => groupMatchesByPage(findMatches), [findMatches])
  const showRail = status === 'ready' && showThumbnails && numPages > 0

  const renderThumbnail = useCallback(
    (item: ViewerThumbnailItem) =>
      pdfDocument ? (
        <PdfThumbnailCanvas
          pdfDocument={pdfDocument}
          pageNumber={item.pageNumber}
          rotation={normalizedRotation}
          unstyled={unstyled}
        />
      ) : null,
    [normalizedRotation, pdfDocument, unstyled]
  )

  if (status !== 'ready' || !pdfDocument) {
    return null
  }

  const totalStackHeight = pageLayout.totalHeight
  const stackWidth = pageLayout.maxWidth

  return (
    <div
      data-slot="pdf-viewer"
      className={cx(!unstyled && 'kumi-pdf-viewer') || undefined}
      onKeyDown={handleStageKeyDown}
    >
      <ViewerRailPortal active={showRail} totalItems={numPages} activeItem={currentPage}>
        <div data-slot="pdf-rail" className={cx(!unstyled && 'kumi-pdf-rail') || undefined}>
          <ViewerThumbnailRail
            items={thumbnailItems}
            activePage={currentPage}
            onSelectPage={goToPage}
            renderThumbnail={renderThumbnail}
            itemHeight={136}
            title={pdfLabels.pages}
            emptyMessage={pdfLabels.noPages}
            hideHeader
            unstyled={unstyled}
          />
        </div>
      </ViewerRailPortal>

      <div
        ref={scrollContainerRef}
        role="region"
        aria-label={pdfLabels.documentRegion}
        tabIndex={0}
        data-slot="pdf-scroll-viewport"
        className={cx(!unstyled && 'kumi-pdf-scroll-viewport') || undefined}
        onScroll={handleScroll}
      >
        <div
          data-slot="pdf-page-stack"
          className={cx(!unstyled && 'kumi-pdf-page-stack') || undefined}
          style={{
            width: `${stackWidth}px`,
            height: `${totalStackHeight}px`
          }}
        >
          {visiblePageNumbers.map((pageNumber) => {
            const pageText = pageTextMap.get(pageNumber)
            const pageMatches = matchesByPage.get(pageNumber) ?? EMPTY_FIND_MATCHES
            const layoutEntry = pageLayout.entries[pageNumber - 1]
            const topOffset = layoutEntry?.top ?? 0
            const leftOffset = layoutEntry
              ? Math.max(0, Math.round((stackWidth - layoutEntry.width) / 2))
              : 0
            return (
              <PdfPageView
                key={pageNumber}
                pdfDocument={pdfDocument}
                pageNumber={pageNumber}
                pageLabel={pdfLabels.pageLabel(pageNumber)}
                retryLabel={labels.retry}
                zoom={zoom}
                rotation={normalizedRotation}
                fallbackWidth={effectiveBaseWidth}
                fallbackHeight={effectiveBaseHeight}
                topOffset={topOffset}
                leftOffset={leftOffset}
                onPageSizeMeasured={handlePageSizeMeasured}
                textSpans={pageText?.spans ?? EMPTY_TEXT_SPANS}
                matches={pageMatches}
                activeMatchGlobalIndex={activeMatch ? activeMatch.globalIndex : -1}
                isCurrent={pageNumber === currentPage}
                unstyled={unstyled}
              />
            )
          })}
        </div>
      </div>

      <LightboxOverlay
        open={stageControls.fullscreenOpen}
        onOpenChange={stageControls.setFullscreenOpen}
        title={pdfLabels.lightboxTitle(resource.name, currentPage, numPages)}
        zoom={zoom}
        onZoomChange={setZoom}
        rotation={stageControls.rotation}
        onRotationChange={stageControls.setRotation}
        disableStageRotation
        labels={labels}
        unstyled={unstyled}
      >
        {stageControls.fullscreenOpen ? (
          <PdfPageView
            pdfDocument={pdfDocument}
            pageNumber={currentPage}
            pageLabel={pdfLabels.pageLabel(currentPage)}
            retryLabel={labels.retry}
            zoom={zoom}
            displayZoom={1}
            rotation={normalizedRotation}
            fallbackWidth={effectiveBaseWidth}
            fallbackHeight={effectiveBaseHeight}
            textSpans={pageTextMap.get(currentPage)?.spans ?? EMPTY_TEXT_SPANS}
            matches={matchesByPage.get(currentPage) ?? EMPTY_FIND_MATCHES}
            activeMatchGlobalIndex={activeMatch ? activeMatch.globalIndex : -1}
            isCurrent
            positioned={false}
            skipCleanupOnUnmount
            unstyled={unstyled}
          />
        ) : null}
      </LightboxOverlay>
    </div>
  )
}

function mergePdfViewerLabels(overrides?: Partial<PdfViewerLabels>): PdfViewerLabels {
  if (!overrides) {
    return DEFAULT_PDF_VIEWER_LABELS
  }
  return {
    previousPage: overrides.previousPage ?? DEFAULT_PDF_VIEWER_LABELS.previousPage,
    nextPage: overrides.nextPage ?? DEFAULT_PDF_VIEWER_LABELS.nextPage,
    pages: overrides.pages ?? DEFAULT_PDF_VIEWER_LABELS.pages,
    noPages: overrides.noPages ?? DEFAULT_PDF_VIEWER_LABELS.noPages,
    documentRegion: overrides.documentRegion ?? DEFAULT_PDF_VIEWER_LABELS.documentRegion,
    pageLabel: overrides.pageLabel ?? DEFAULT_PDF_VIEWER_LABELS.pageLabel,
    lightboxTitle: overrides.lightboxTitle ?? DEFAULT_PDF_VIEWER_LABELS.lightboxTitle
  }
}

interface PdfPageLayoutEntry {
  readonly pageNumber: number
  readonly width: number
  readonly height: number
  readonly top: number
  readonly bottom: number
}

interface PdfPageLayout {
  readonly entries: readonly PdfPageLayoutEntry[]
  readonly maxWidth: number
  readonly totalHeight: number
  readonly totalExtent: number
}

function computePdfPageLayout(
  numPages: number,
  pageDimensionsMap: ReadonlyMap<number, { readonly width: number; readonly height: number }>,
  basePageWidth: number,
  basePageHeight: number,
  rotationSwapped: boolean,
  zoom: number
): PdfPageLayout {
  if (numPages <= 0) {
    return { entries: [], maxWidth: 0, totalHeight: 0, totalExtent: 0 }
  }
  const entries: PdfPageLayoutEntry[] = []
  let cursorTop = 0
  let maxWidth = 0
  for (let pageNumber = 1; pageNumber <= numPages; pageNumber += 1) {
    const dims = pageDimensionsMap.get(pageNumber)
    const rawW = dims?.width ?? basePageWidth
    const rawH = dims?.height ?? basePageHeight
    const baseW = rotationSwapped ? rawH : rawW
    const baseH = rotationSwapped ? rawW : rawH
    const width = Math.max(1, Math.round(baseW * zoom))
    const height = Math.max(1, Math.round(baseH * zoom))
    const top = cursorTop
    const bottom = top + height
    entries.push({ pageNumber, width, height, top, bottom })
    if (width > maxWidth) {
      maxWidth = width
    }
    cursorTop = bottom + PAGE_VERTICAL_GAP
  }
  const totalHeight = Math.max(0, cursorTop - PAGE_VERTICAL_GAP)
  return { entries, maxWidth, totalHeight, totalExtent: cursorTop }
}

function findPageAtScrollTop(entries: readonly PdfPageLayoutEntry[], scrollTop: number): number {
  let low = 0
  let high = entries.length - 1
  let result = 0
  while (low <= high) {
    const mid = (low + high) >> 1
    const entry = entries[mid]
    if (entry && entry.top <= scrollTop) {
      result = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return result + 1
}

function findVisiblePageRange(
  entries: readonly PdfPageLayoutEntry[],
  scrollTop: number,
  viewportHeight: number
): { readonly startPage: number; readonly endPage: number } {
  const count = entries.length
  if (count === 0) {
    return { startPage: 1, endPage: 1 }
  }
  // Binary search for first page whose bottom >= scrollTop.
  let low = 0
  let high = count - 1
  let startIdx = count - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const entry = entries[mid]
    if (entry && entry.bottom >= scrollTop) {
      startIdx = mid
      high = mid - 1
    } else {
      low = mid + 1
    }
  }

  const viewportBottom = scrollTop + viewportHeight
  let endIdx = startIdx
  while (endIdx + 1 < count) {
    const nextEntry = entries[endIdx + 1]
    if (!nextEntry || nextEntry.top > viewportBottom) {
      break
    }
    endIdx += 1
  }

  return { startPage: startIdx + 1, endPage: endIdx + 1 }
}

function scheduleReleaseScrollSync(ref: { current: boolean }): void {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      ref.current = false
    })
  } else {
    queueMicrotask(() => {
      ref.current = false
    })
  }
}

interface PdfPageViewProps {
  readonly pdfDocument: PDFDocumentProxy
  readonly pageNumber: number
  readonly pageLabel: string
  readonly retryLabel: string
  readonly zoom: number
  /** CSS display scale (defaults to `zoom`). Pass `1` inside ZoomableStage/LightboxOverlay so canvas rasterizes at `zoom` without double-scaling layout. */
  readonly displayZoom?: number
  readonly rotation: number
  readonly fallbackWidth: number
  readonly fallbackHeight: number
  readonly topOffset?: number
  readonly leftOffset?: number
  readonly positioned?: boolean
  readonly skipCleanupOnUnmount?: boolean
  readonly onPageSizeMeasured?: (pageNumber: number, width: number, height: number) => void
  readonly textSpans: readonly PdfTextSpan[]
  readonly matches: readonly PdfFindMatch[]
  readonly activeMatchGlobalIndex: number
  readonly isCurrent: boolean
  readonly unstyled: boolean
}

function PdfPageView({
  pdfDocument,
  pageNumber,
  pageLabel,
  retryLabel,
  zoom,
  displayZoom,
  rotation,
  fallbackWidth,
  fallbackHeight,
  topOffset = 0,
  leftOffset = 0,
  positioned = true,
  skipCleanupOnUnmount = false,
  onPageSizeMeasured,
  textSpans,
  matches,
  activeMatchGlobalIndex,
  isCurrent,
  unstyled
}: PdfPageViewProps): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const pageProxyRef = useRef<PDFPageProxy | null>(null)
  const activeRenderTaskRef = useRef<RenderTask | null>(null)
  const onPageSizeMeasuredRef = useRef(onPageSizeMeasured)
  useIsomorphicLayoutEffect(() => {
    onPageSizeMeasuredRef.current = onPageSizeMeasured
  }, [onPageSizeMeasured])
  const normalizedRotation = ((rotation % 360) + 360) % 360
  const [renderAttempt, setRenderAttempt] = useState(0)
  const [measuredSize, setMeasuredSize] = useState<{
    readonly doc: PDFDocumentProxy
    readonly pageNumber: number
    readonly rotation: number
    readonly width: number
    readonly height: number
  } | null>(null)
  const [renderErrorState, setRenderErrorState] = useState<{
    readonly doc: PDFDocumentProxy
    readonly pageNumber: number
    readonly rotation: number
    readonly zoom: number
    readonly attempt: number
    readonly message: string
  } | null>(null)

  useEffect(() => {
    let active = true

    const renderPage = async () => {
      const prevTask = activeRenderTaskRef.current
      if (prevTask) {
        prevTask.cancel()
        try {
          await prevTask.promise
        } catch {
          // Why: Prior cancelled PDF.js render tasks reject with RenderingCancelledException before freeing the canvas.
        }
        if (activeRenderTaskRef.current === prevTask) {
          activeRenderTaskRef.current = null
        }
      }
      if (!active) return

      const page = await pdfDocument.getPage(pageNumber)
      pageProxyRef.current = page
      if (!active) return

      const pageRotation = getEffectivePageRotation(page, normalizedRotation)
      const baseViewport = page.getViewport({ scale: 1, rotation: pageRotation })
      if (baseViewport.width > 0 && baseViewport.height > 0) {
        setMeasuredSize({
          doc: pdfDocument,
          pageNumber,
          rotation: normalizedRotation,
          width: baseViewport.width,
          height: baseViewport.height
        })
        const swapped = normalizedRotation === 90 || normalizedRotation === 270
        const naturalW = swapped ? baseViewport.height : baseViewport.width
        const naturalH = swapped ? baseViewport.width : baseViewport.height
        onPageSizeMeasuredRef.current?.(pageNumber, naturalW, naturalH)
      }

      const canvas = canvasRef.current
      if (!canvas || !active) return

      const inFlightTask = activeRenderTaskRef.current
      if (inFlightTask) {
        inFlightTask.cancel()
        try {
          await inFlightTask.promise
        } catch {
          // Why: Ensure any concurrent render task settles before reusing the same canvas element.
        }
        if (activeRenderTaskRef.current === inFlightTask) {
          activeRenderTaskRef.current = null
        }
      }
      if (!active) return

      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
      const renderScale = clamp(zoom * dpr, 1, 3)
      const renderViewport = page.getViewport({ scale: renderScale, rotation: pageRotation })

      canvas.width = Math.max(1, Math.floor(renderViewport.width))
      canvas.height = Math.max(1, Math.floor(renderViewport.height))

      const ctx = safeGet2dContext(canvas)
      const task = page.render({
        canvas,
        canvasContext: ctx ?? undefined,
        viewport: renderViewport
      })
      activeRenderTaskRef.current = task
      try {
        await task.promise
      } finally {
        if (activeRenderTaskRef.current === task) {
          activeRenderTaskRef.current = null
        }
      }
    }

    renderPage().catch((err: unknown) => {
      if (
        !active ||
        err instanceof RenderingCancelledException ||
        (err instanceof Error && err.name === 'RenderingCancelledException') ||
        isAbortError(err)
      ) {
        return
      }
      const message =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : `Failed to render ${pageLabel}.`
      setRenderErrorState({
        doc: pdfDocument,
        pageNumber,
        rotation: normalizedRotation,
        zoom,
        attempt: renderAttempt,
        message
      })
    })

    return () => {
      active = false
      activeRenderTaskRef.current?.cancel()
    }
  }, [normalizedRotation, pageLabel, pageNumber, pdfDocument, renderAttempt, zoom])

  // Only flush pdf.js cached operator lists when the page unmounts or document/page identity changes.
  useEffect(() => {
    if (skipCleanupOnUnmount) {
      return
    }
    return () => {
      const proxy = pageProxyRef.current
      pageProxyRef.current = null
      if (proxy && typeof proxy.cleanup === 'function') {
        proxy.cleanup()
      }
    }
  }, [pageNumber, pdfDocument, skipCleanupOnUnmount])

  const matchesBySpan = useMemo(() => groupMatchesBySpan(matches), [matches])
  const pageSize =
    measuredSize &&
    measuredSize.doc === pdfDocument &&
    measuredSize.pageNumber === pageNumber &&
    measuredSize.rotation === normalizedRotation
      ? measuredSize
      : { width: fallbackWidth, height: fallbackHeight }
  const activeRenderError =
    renderErrorState &&
    renderErrorState.doc === pdfDocument &&
    renderErrorState.pageNumber === pageNumber &&
    renderErrorState.rotation === normalizedRotation &&
    renderErrorState.zoom === zoom &&
    renderErrorState.attempt === renderAttempt
      ? renderErrorState.message
      : null
  const effectiveDisplayZoom = displayZoom ?? zoom
  const displayWidth = Math.max(1, Math.round(pageSize.width * effectiveDisplayZoom))
  const displayHeight = Math.max(1, Math.round(pageSize.height * effectiveDisplayZoom))

  return (
    <div
      data-slot="pdf-page"
      data-page-number={pageNumber}
      data-current={isCurrent ? '' : undefined}
      className={cx(!unstyled && 'kumi-pdf-page') || undefined}
      style={{
        width: `${displayWidth}px`,
        height: `${displayHeight}px`,
        ...(positioned
          ? { position: 'absolute' as const, top: `${topOffset}px`, left: `${leftOffset}px` }
          : {})
      }}
    >
      <canvas
        ref={canvasRef}
        aria-label={pageLabel}
        className={cx(!unstyled && 'kumi-pdf-canvas') || undefined}
        style={{ width: `${displayWidth}px`, height: `${displayHeight}px` }}
      />
      {activeRenderError ? (
        <div
          role="alert"
          data-slot="pdf-page-error"
          className={cx(!unstyled && 'kumi-pdf-page-error') || undefined}
        >
          <p className={cx(!unstyled && 'kumi-pdf-page-error-message') || undefined}>
            {activeRenderError}
          </p>
          <button
            type="button"
            className={cx(!unstyled && 'kumi-pdf-page-error-retry') || undefined}
            onClick={() => {
              setRenderAttempt((prev) => prev + 1)
            }}
          >
            {retryLabel}
          </button>
        </div>
      ) : null}
      <div
        data-slot="pdf-text-layer"
        className={cx(!unstyled && 'kumi-pdf-text-layer') || undefined}
      >
        {textSpans.map((span, spanIdx) => {
          const spanMatches = matchesBySpan.get(spanIdx)
          return (
            <span
              key={spanIdx}
              dir={span.dir === 'rtl' ? 'rtl' : 'ltr'}
              className={cx(!unstyled && 'kumi-pdf-text-span') || undefined}
              style={{
                left: `${Math.round(span.left * effectiveDisplayZoom * 10) / 10}px`,
                top: `${Math.round(span.top * effectiveDisplayZoom * 10) / 10}px`,
                fontSize: `${Math.round(span.fontSize * effectiveDisplayZoom * 10) / 10}px`
              }}
            >
              {spanMatches && spanMatches.length > 0
                ? renderHighlightedSpan(span.str, spanMatches, activeMatchGlobalIndex, unstyled)
                : span.str}
            </span>
          )
        })}
      </div>
    </div>
  )
}

interface PdfThumbnailCanvasProps {
  readonly pdfDocument: PDFDocumentProxy
  readonly pageNumber: number
  readonly rotation: number
  readonly unstyled: boolean
}

function PdfThumbnailCanvas({
  pdfDocument,
  pageNumber,
  rotation,
  unstyled
}: PdfThumbnailCanvasProps): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const activeRenderTaskRef = useRef<RenderTask | null>(null)
  const [rendered, setRendered] = useState(false)

  useEffect(() => {
    let active = true

    const renderThumb = async () => {
      const prevTask = activeRenderTaskRef.current
      if (prevTask) {
        prevTask.cancel()
        try {
          await prevTask.promise
        } catch {
          // Why: Prior cancelled thumbnail render tasks reject before freeing the canvas element.
        }
        if (activeRenderTaskRef.current === prevTask) {
          activeRenderTaskRef.current = null
        }
      }
      if (!active) return

      const page = await pdfDocument.getPage(pageNumber)
      if (!active) return
      const canvas = canvasRef.current
      if (!canvas) return

      const inFlightTask = activeRenderTaskRef.current
      if (inFlightTask) {
        inFlightTask.cancel()
        try {
          await inFlightTask.promise
        } catch {
          // Why: Ensure any concurrent thumbnail render settles before reusing the same canvas.
        }
        if (activeRenderTaskRef.current === inFlightTask) {
          activeRenderTaskRef.current = null
        }
      }
      if (!active) return

      const pageRotation = getEffectivePageRotation(page, rotation)
      const viewport = page.getViewport({ scale: THUMBNAIL_SCALE, rotation: pageRotation })
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const ctx = safeGet2dContext(canvas)
      const task = page.render({
        canvas,
        canvasContext: ctx ?? undefined,
        viewport
      })
      activeRenderTaskRef.current = task
      try {
        await task.promise
      } finally {
        if (activeRenderTaskRef.current === task) {
          activeRenderTaskRef.current = null
        }
      }
      if (active) {
        setRendered(true)
      }
    }

    renderThumb().catch(() => {
      // Why: Thumbnail rendering is lazy and non-fatal; cancelled or unsupported canvases keep the page fallback.
    })

    return () => {
      active = false
      activeRenderTaskRef.current?.cancel()
    }
  }, [pageNumber, pdfDocument, rotation])

  return (
    <span className={cx(!unstyled && 'kumi-pdf-thumbnail-wrap') || undefined}>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-rendered={rendered ? '' : undefined}
        className={cx(!unstyled && 'kumi-pdf-thumbnail-canvas') || undefined}
      />
    </span>
  )
}

function getWorkerSrcKey(workerSrc: PdfViewerOptions['workerSrc']): string {
  if (workerSrc === undefined || workerSrc === null) {
    return 'missing'
  }
  if (typeof workerSrc === 'function') {
    return 'factory'
  }
  if (typeof workerSrc === 'string') {
    return `url:${workerSrc}`
  }
  return `invalid:${typeof workerSrc}`
}

function getEffectivePageRotation(page: PDFPageProxy, extraRotation: number): number {
  const intrinsic =
    typeof page.rotate === 'number' && Number.isFinite(page.rotate) ? page.rotate : 0
  return (((intrinsic + extraRotation) % 360) + 360) % 360
}

function validateWorkerSrc(workerSrc: PdfViewerOptions['workerSrc']): ValidatedWorkerConfig {
  if (workerSrc === undefined || workerSrc === null) {
    return {
      ok: false,
      error: new Error(
        'PDF worker is not configured. Provide "workerSrc" (a local URL string or "() => Worker" factory) on <PdfViewer> or pdfViewerPlugin(), or enable kumiPdfAssetsPlugin() from "@jeryfan/kumi/pdf/vite".'
      )
    }
  }

  if (typeof workerSrc === 'function') {
    return { ok: true, kind: 'factory', factory: workerSrc }
  }

  if (typeof workerSrc === 'string') {
    const trimmed = workerSrc.trim()
    if (trimmed.length === 0) {
      return {
        ok: false,
        error: new Error(
          'Invalid PDF "workerSrc": expected a non-empty local asset URL or "() => Worker" factory.'
        )
      }
    }
    if (UNSAFE_WORKER_SCHEME_RE.test(trimmed)) {
      return {
        ok: false,
        error: new Error(
          `Invalid PDF "workerSrc" scheme ("${trimmed}"): provide a local worker URL or "() => Worker" factory.`
        )
      }
    }
    return { ok: true, kind: 'url', url: trimmed }
  }

  return {
    ok: false,
    error: new Error(
      'Invalid PDF "workerSrc": expected a local asset URL string or "() => Worker" factory.'
    )
  }
}

function instantiateWorkerFactory(factory: () => Worker): Worker {
  let worker: unknown
  try {
    worker = factory()
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err)
    throw new Error(`PDF worker factory threw an error: ${detail}`, { cause: err })
  }
  if (
    !worker ||
    typeof worker !== 'object' ||
    typeof (worker as { postMessage?: unknown }).postMessage !== 'function' || // Why: Runtime validation of caller-supplied Worker factory output.
    typeof (worker as { terminate?: unknown }).terminate !== 'function' // Why: Runtime validation ensuring Worker instance supports clean termination.
  ) {
    throw new Error(
      'Invalid PDF worker factory: expected "workerSrc()" to return a Web Worker instance.'
    )
  }
  // Why: Validated above to expose postMessage and terminate methods matching Web Worker contract.
  return worker as Worker
}

function normalizeDirectoryUrl(url?: string): string | undefined {
  if (!url) return undefined
  const trimmed = url.trim()
  if (trimmed.length === 0) return undefined
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`
}

async function teardownPdfSession(
  loadingTask: PDFDocumentLoadingTask | null,
  pdfDocument: PDFDocumentProxy | null,
  pdfWorker: PDFWorker | null,
  workerPort: Worker | null
): Promise<void> {
  if (pdfDocument && typeof pdfDocument.cleanup === 'function') {
    try {
      await pdfDocument.cleanup()
    } catch {
      // Why: Cleanup on an already-aborted or destroyed document may reject harmlessly during teardown.
    }
  }
  if (loadingTask && typeof loadingTask.destroy === 'function') {
    try {
      await loadingTask.destroy()
    } catch {
      // Why: Destroying an in-flight or already-destroyed PDFDocumentLoadingTask may reject with an abort error.
    }
  }
  if (pdfWorker && typeof pdfWorker.destroy === 'function') {
    try {
      pdfWorker.destroy()
    } catch {
      // Why: Worker teardown must never mask subsequent resource loads.
    }
  }
  if (workerPort && typeof workerPort.terminate === 'function') {
    try {
      workerPort.terminate()
    } catch {
      // Why: Worker termination on teardown is best-effort after PDFWorker.destroy().
    }
  }
}

function extractTextSpans(
  items: readonly unknown[],
  viewportTransform: readonly number[]
): readonly PdfTextSpan[] {
  const spans: PdfTextSpan[] = []
  for (const item of items) {
    if (!isPdfTextItem(item) || item.str.length === 0) {
      continue
    }
    const tx = multiplyTransform(viewportTransform, item.transform)
    const fontHeight = Math.hypot(tx[2] ?? 0, tx[3] ?? 0) || Math.hypot(tx[0] ?? 0, tx[1] ?? 0)
    const fontSize = Math.max(6, Math.round(fontHeight * 10) / 10)
    const left = Math.round((tx[4] ?? 0) * 10) / 10
    const top = Math.round(((tx[5] ?? 0) - fontSize) * 10) / 10
    spans.push({
      str: item.str,
      left,
      top,
      fontSize,
      dir: item.dir
    })
  }
  return spans
}

interface NarrowedPdfTextItem {
  readonly str: string
  readonly dir: string
  readonly transform: readonly number[]
}

function isPdfTextItem(value: unknown): value is NarrowedPdfTextItem {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown> // Why: Type guard distinguishing TextItem from TextMarkedContent in pdfjs-dist.
  return (
    typeof record.str === 'string' &&
    Array.isArray(record.transform) &&
    record.transform.length >= 6
  )
}

function multiplyTransform(
  m1: readonly number[],
  m2: readonly number[]
): readonly [number, number, number, number, number, number] {
  const a1 = m1[0] ?? 1
  const b1 = m1[1] ?? 0
  const c1 = m1[2] ?? 0
  const d1 = m1[3] ?? 1
  const e1 = m1[4] ?? 0
  const f1 = m1[5] ?? 0

  const a2 = m2[0] ?? 1
  const b2 = m2[1] ?? 0
  const c2 = m2[2] ?? 0
  const d2 = m2[3] ?? 1
  const e2 = m2[4] ?? 0
  const f2 = m2[5] ?? 0

  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1
  ]
}

function computeCrossPageMatches(
  pageTextMap: ReadonlyMap<number, PdfPageTextData>,
  numPages: number,
  query: string,
  caseSensitive: boolean
): readonly PdfFindMatch[] {
  const needle = caseSensitive ? query : query.toLowerCase()
  const matches: PdfFindMatch[] = []
  let globalIndex = 0

  for (let pageNumber = 1; pageNumber <= numPages; pageNumber += 1) {
    const pageData = pageTextMap.get(pageNumber)
    if (!pageData) continue
    for (let spanIndex = 0; spanIndex < pageData.spans.length; spanIndex += 1) {
      const span = pageData.spans[spanIndex]
      if (!span) continue
      const haystack = caseSensitive ? span.str : span.str.toLowerCase()
      let pos = 0
      while (pos <= haystack.length - needle.length) {
        const idx = haystack.indexOf(needle, pos)
        if (idx === -1) break
        matches.push({
          pageNumber,
          spanIndex,
          startOffset: idx,
          endOffset: idx + needle.length,
          globalIndex
        })
        globalIndex += 1
        pos = idx + needle.length
      }
    }
  }

  return matches
}

function groupMatchesByPage(
  matches: readonly PdfFindMatch[]
): ReadonlyMap<number, readonly PdfFindMatch[]> {
  const map = new Map<number, PdfFindMatch[]>()
  for (const match of matches) {
    const list = map.get(match.pageNumber)
    if (list) {
      list.push(match)
    } else {
      map.set(match.pageNumber, [match])
    }
  }
  return map
}

function groupMatchesBySpan(
  matches: readonly PdfFindMatch[]
): ReadonlyMap<number, readonly PdfFindMatch[]> {
  const map = new Map<number, PdfFindMatch[]>()
  for (const match of matches) {
    const list = map.get(match.spanIndex)
    if (list) {
      list.push(match)
    } else {
      map.set(match.spanIndex, [match])
    }
  }
  return map
}

function renderHighlightedSpan(
  text: string,
  matches: readonly PdfFindMatch[],
  activeGlobalIndex: number,
  unstyled: boolean
): ReactNode {
  const nodes: ReactNode[] = []
  let cursor = 0

  for (const match of matches) {
    if (match.startOffset > cursor) {
      nodes.push(text.slice(cursor, match.startOffset))
    }
    const isActive = match.globalIndex === activeGlobalIndex
    nodes.push(
      <mark
        key={match.globalIndex}
        data-active={isActive ? '' : undefined}
        className={cx(!unstyled && 'kumi-find-mark') || undefined}
      >
        {text.slice(match.startOffset, match.endOffset)}
      </mark>
    )
    cursor = match.endOffset
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor))
  }

  return nodes
}

function safeGet2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return canvas.getContext('2d')
  } catch {
    // Why: Environments like jsdom without canvas bindings throw on getContext('2d'); pdfjs-dist still accepts canvas.
    return null
  }
}
