// PDF viewer with bundler-agnostic offline worker config, virtualized canvas + text layer, cross-page find, and outline/thumbnail rails.
import { ChevronLeft, ChevronRight, LayoutGrid, ListTree } from 'lucide-react'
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
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type UIEvent as ReactUIEvent
} from 'react'
import { useKumi } from '../../provider/index.js'
import { clamp, cx } from '../../utils/index.js'
import {
  copyToArrayBuffer,
  createViewerRegistry,
  FileViewer,
  isAbortError,
  LightboxOverlay,
  readSourceAsBytes,
  useViewerFindMatch,
  useViewerStageControls,
  useViewerStatus,
  useViewerToolbarActions,
  ViewerOutlineRail,
  ViewerRailPortal,
  ViewerThumbnailRail,
  ZoomableStage,
  type StandaloneViewerProps,
  type ViewerOutlineItem,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource,
  type ViewerThumbnailItem,
  type ViewerToolbarAction
} from '../viewer/index.js'

export interface PdfViewerOptions {
  /** Required offline PDF.js worker URL or factory function returning a Web Worker (zero CDN fallback). */
  readonly workerSrc?: string | (() => Worker)
  /** Optional local URL directory containing PDF.js binary CMap files (e.g. `"/assets/kumi-pdf/cmaps/"`). */
  readonly cMapUrl?: string
  /** Optional local URL directory containing PDF.js standard fonts (e.g. `"/assets/kumi-pdf/standard_fonts/"`). */
  readonly standardFontDataUrl?: string
  /** Initial 1-based page number to display when the document loads (defaults to 1). */
  readonly initialPage?: number
  /** Callback fired whenever the active page or total page count changes. */
  readonly onPageChange?: (page: number, totalPages: number) => void
  /** Whether to expose the thumbnail rail when pages are loaded (defaults to true). */
  readonly showThumbnails?: boolean
  /** Whether to expose the PDF bookmark outline rail when bookmarks exist (defaults to true). */
  readonly showOutline?: boolean
  /** Number of extra pages to render above and below the visible window (defaults to 2). */
  readonly overscan?: number
}

export interface PdfViewerProps extends StandaloneViewerProps, PdfViewerOptions {}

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

interface PdfOutlineData {
  readonly items: readonly ViewerOutlineItem[]
  readonly pageById: ReadonlyMap<string, number>
}

interface PdfLoadedState {
  readonly source: ViewerRenderContext['resolvedSource']
  readonly status: 'loading' | 'ready' | 'error'
  readonly document: PDFDocumentProxy | null
  readonly numPages: number
  readonly basePageWidth: number
  readonly basePageHeight: number
  readonly outline: PdfOutlineData
  readonly error?: Error
}

type ValidatedWorkerConfig =
  | { readonly ok: true; readonly kind: 'url'; readonly url: string }
  | { readonly ok: true; readonly kind: 'factory'; readonly factory: () => Worker }
  | { readonly ok: false; readonly error: Error }

type PdfRailTab = 'thumbnails' | 'outline'

type PdfDocumentInitParams = NonNullable<Parameters<typeof getDocument>[0]>

const DEFAULT_PAGE_WIDTH = 612
const DEFAULT_PAGE_HEIGHT = 792
const PAGE_VERTICAL_GAP = 24
const DEFAULT_OVERSCAN = 2
const THUMBNAIL_SCALE = 0.3
const UNSAFE_WORKER_SCHEME_RE = /^\s*(?:javascript|vbscript|data)\s*:/i
const EMPTY_OUTLINE: PdfOutlineData = { items: [], pageById: new Map() }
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

/**
 * Standalone PDF viewer component sharing FileViewer chrome, two-stage loading, virtualized pages,
 * selectable text layer, cross-page find, and outline/thumbnail rails.
 */
export function PdfViewer({
  source,
  name = 'document.pdf',
  size,
  workerSrc,
  cMapUrl,
  standardFontDataUrl,
  initialPage,
  onPageChange,
  showThumbnails = true,
  showOutline = true,
  overscan,
  ...viewerProps
}: PdfViewerProps): ReactNode {
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'application/pdf',
      extension: 'pdf',
      size,
      source
    }),
    [name, size, source]
  )

  const options = useMemo<PdfViewerOptions>(
    () => ({
      workerSrc,
      cMapUrl,
      standardFontDataUrl,
      initialPage,
      onPageChange,
      showThumbnails,
      showOutline,
      overscan
    }),
    [
      cMapUrl,
      initialPage,
      onPageChange,
      overscan,
      showOutline,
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
        outline: showOutline,
        thumbnails: showThumbnails,
        fullscreen: true
      },
      canHandle: () => true,
      render: (ctx) => <PdfDocument context={ctx} options={options} />
    }
    return createViewerRegistry().use(plugin)
  }, [options, showOutline, showThumbnails])

  return <FileViewer {...viewerProps} resource={resource} registry={registry} />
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
  const { dir } = useKumi()
  const stageControls = useViewerStageControls()

  const showThumbnails = options?.showThumbnails ?? true
  const showOutline = options?.showOutline ?? true
  const overscan = Math.max(0, options?.overscan ?? DEFAULT_OVERSCAN)
  const initialPageOption = options?.initialPage ?? 1
  const onPageChange = options?.onPageChange

  const [state, setState] = useState<PdfLoadedState>({
    source: resolvedSource,
    status: 'loading',
    document: null,
    numPages: 0,
    basePageWidth: DEFAULT_PAGE_WIDTH,
    basePageHeight: DEFAULT_PAGE_HEIGHT,
    outline: EMPTY_OUTLINE
  })

  const [currentPage, setCurrentPage] = useState<number>(1)
  const [pageInput, setPageInput] = useState<string>('1')
  const [railTab, setRailTab] = useState<PdfRailTab>(showThumbnails ? 'thumbnails' : 'outline')
  const [activeOutlineId, setActiveOutlineId] = useState<string | null>(null)
  const [scrollTop, setScrollTop] = useState<number>(0)
  const [viewportHeight, setViewportHeight] = useState<number>(0)
  const [pageTextMap, setPageTextMap] = useState<ReadonlyMap<number, PdfPageTextData>>(
    () => new Map()
  )
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(0)

  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const thumbnailsTabRef = useRef<HTMLButtonElement | null>(null)
  const outlineTabRef = useRef<HTMLButtonElement | null>(null)
  const indexedPagesRef = useRef<Set<number>>(new Set())
  const currentPageRef = useRef<number>(1)
  const lastReportedPageRef = useRef<{ readonly page: number; readonly total: number } | null>(null)
  const suppressScrollSyncRef = useRef<boolean>(false)

  // Load PDF document safely via pdfjs-dist with strict offline worker validation and clean teardown.
  useEffect(() => {
    const workerConfig = validateWorkerSrc(options?.workerSrc)
    if (!workerConfig.ok) {
      setState({
        source: resolvedSource,
        status: 'error',
        document: null,
        numPages: 0,
        basePageWidth: DEFAULT_PAGE_WIDTH,
        basePageHeight: DEFAULT_PAGE_HEIGHT,
        outline: EMPTY_OUTLINE,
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
      basePageHeight: DEFAULT_PAGE_HEIGHT,
      outline: EMPTY_OUTLINE
    })
    indexedPagesRef.current.clear()
    setPageTextMap(new Map())
    setActiveOutlineId(null)
    setScrollTop(0)

    const run = async () => {
      const rawBytes = await readSourceAsBytes(resolvedSource, { signal: controller.signal })
      if (!active || controller.signal.aborted) return

      // Ensure pdfjs-dist receives an isolated copy so caller-owned buffers are never neutered on worker transfer.
      const isolatedBytes = new Uint8Array(copyToArrayBuffer(rawBytes))

      const initParams: PdfDocumentInitParams = {
        data: isolatedBytes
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
        return
      }

      const numPages = Math.max(0, pdfDoc.numPages)
      let baseWidth = DEFAULT_PAGE_WIDTH
      let baseHeight = DEFAULT_PAGE_HEIGHT

      if (numPages > 0) {
        const firstPage = await pdfDoc.getPage(1)
        if (!active || controller.signal.aborted) {
          await teardownPdfSession(task, pdfDoc, ownedPdfWorker, ownedWorkerPort)
          return
        }
        const firstViewport = firstPage.getViewport({ scale: 1 })
        if (firstViewport.width > 0 && firstViewport.height > 0) {
          baseWidth = firstViewport.width
          baseHeight = firstViewport.height
        }
      }

      const outline = await extractPdfOutline(pdfDoc, controller.signal)
      if (!active || controller.signal.aborted) {
        await teardownPdfSession(task, pdfDoc, ownedPdfWorker, ownedWorkerPort)
        return
      }

      const startPage = numPages > 0 ? clamp(Math.trunc(initialPageOption), 1, numPages) : 1
      currentPageRef.current = startPage
      setCurrentPage(startPage)
      setPageInput(String(startPage))
      setState({
        source: resolvedSource,
        status: 'ready',
        document: pdfDoc,
        numPages,
        basePageWidth: baseWidth,
        basePageHeight: baseHeight,
        outline
      })
    }

    run().catch((err: unknown) => {
      if (!active || controller.signal.aborted || isAbortError(err)) return
      const normalized = err instanceof Error ? err : new Error(String(err))
      setState({
        source: resolvedSource,
        status: 'error',
        document: null,
        numPages: 0,
        basePageWidth: DEFAULT_PAGE_WIDTH,
        basePageHeight: DEFAULT_PAGE_HEIGHT,
        outline: EMPTY_OUTLINE,
        error: normalized
      })
    })

    return () => {
      active = false
      controller.abort()
      void teardownPdfSession(loadingTask, loadedDoc, ownedPdfWorker, ownedWorkerPort)
    }
  }, [
    initialPageOption,
    options?.cMapUrl,
    options?.standardFontDataUrl,
    options?.workerSrc,
    resolvedSource
  ])

  const isCurrent = state.source === resolvedSource
  const status = isCurrent ? state.status : 'loading'
  const loadError = isCurrent ? state.error : undefined
  const pdfDocument = isCurrent ? state.document : null
  const numPages = isCurrent ? state.numPages : 0
  const outlineData = isCurrent ? state.outline : EMPTY_OUTLINE

  useViewerStatus(status, loadError)

  // Notify host when active page or page count changes once document is ready.
  useEffect(() => {
    if (status !== 'ready' || numPages <= 0) {
      return
    }
    const prev = lastReportedPageRef.current
    if (prev && prev.page === currentPage && prev.total === numPages) {
      return
    }
    lastReportedPageRef.current = { page: currentPage, total: numPages }
    onPageChange?.(currentPage, numPages)
  }, [currentPage, numPages, onPageChange, status])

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

  const pageStride = state.basePageHeight + PAGE_VERTICAL_GAP

  const goToPage = useCallback(
    (targetPage: number) => {
      if (numPages <= 0) return
      const clamped = clamp(Math.trunc(targetPage), 1, numPages)
      currentPageRef.current = clamped
      setCurrentPage(clamped)
      setPageInput(String(clamped))

      const el = scrollContainerRef.current
      if (el) {
        const targetTop = (clamped - 1) * pageStride * zoom
        suppressScrollSyncRef.current = true
        el.scrollTop = targetTop
        setScrollTop(targetTop)
        queueMicrotask(() => {
          suppressScrollSyncRef.current = false
        })
      }
    },
    [numPages, pageStride, zoom]
  )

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

  useEffect(() => {
    if (activeMatch && activeMatch.pageNumber !== currentPage) {
      goToPage(activeMatch.pageNumber)
    }
  }, [activeMatch, currentPage, goToPage])

  const handleNextMatch = useCallback(() => {
    if (findMatches.length === 0) return
    setActiveMatchIdx((prev) => (prev + 1) % findMatches.length)
  }, [findMatches.length])

  const handlePreviousMatch = useCallback(() => {
    if (findMatches.length === 0) return
    setActiveMatchIdx((prev) => (prev - 1 + findMatches.length) % findMatches.length)
  }, [findMatches.length])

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

  const hasThumbnails = showThumbnails && numPages > 0
  const hasOutline = showOutline && outlineData.items.length > 0

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(() => {
    const actions: ViewerToolbarAction[] = [
      {
        id: 'pdf-prev-page',
        label: 'Previous page',
        icon: <ChevronLeft size={15} />,
        disabled: status !== 'ready' || currentPage <= 1,
        onSelect: goToPreviousPage
      },
      {
        id: 'pdf-next-page',
        label: 'Next page',
        icon: <ChevronRight size={15} />,
        disabled: status !== 'ready' || currentPage >= numPages,
        onSelect: goToNextPage
      }
    ]

    if (hasThumbnails && hasOutline) {
      actions.push({
        id: 'pdf-toggle-rail-mode',
        label: railTab === 'thumbnails' ? 'Show outline' : 'Show thumbnails',
        icon: railTab === 'thumbnails' ? <ListTree size={15} /> : <LayoutGrid size={15} />,
        active: railTab === 'outline',
        onSelect: () => {
          setRailTab((prev) => (prev === 'thumbnails' ? 'outline' : 'thumbnails'))
        }
      })
    }

    return actions
  }, [
    currentPage,
    goToNextPage,
    goToPreviousPage,
    hasOutline,
    hasThumbnails,
    numPages,
    railTab,
    status
  ])

  useViewerToolbarActions(toolbarActions)

  const handleScroll = useCallback(
    (event: ReactUIEvent<HTMLDivElement>) => {
      const nextTop = event.currentTarget.scrollTop
      setScrollTop(nextTop)
      if (suppressScrollSyncRef.current || numPages <= 0) {
        return
      }
      const scaledStride = pageStride * zoom
      if (scaledStride > 0) {
        const estimatedPage = clamp(Math.floor(nextTop / scaledStride) + 1, 1, numPages)
        if (estimatedPage !== currentPageRef.current) {
          currentPageRef.current = estimatedPage
          setCurrentPage(estimatedPage)
          setPageInput(String(estimatedPage))
        }
      }
    },
    [numPages, pageStride, zoom]
  )

  const handlePageInputChange = useCallback((event: ReactChangeEvent<HTMLInputElement>) => {
    setPageInput(event.target.value)
  }, [])

  const commitPageInput = useCallback(() => {
    const parsed = Number.parseInt(pageInput, 10)
    if (Number.isFinite(parsed) && numPages > 0) {
      goToPage(parsed)
    } else {
      setPageInput(String(currentPage))
    }
  }, [currentPage, goToPage, numPages, pageInput])

  const handlePageInputKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        commitPageInput()
      }
    },
    [commitPageInput]
  )

  const handleStageKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'PageDown') {
        event.preventDefault()
        goToNextPage()
      } else if (event.key === 'PageUp') {
        event.preventDefault()
        goToPreviousPage()
      }
    },
    [goToNextPage, goToPreviousPage]
  )

  const handleSelectOutline = useCallback(
    (item: ViewerOutlineItem) => {
      setActiveOutlineId(item.id)
      const targetPage = outlineData.pageById.get(item.id)
      if (targetPage !== undefined) {
        goToPage(targetPage)
      }
    },
    [goToPage, outlineData.pageById]
  )

  const thumbnailItems = useMemo<readonly ViewerThumbnailItem[]>(() => {
    if (numPages <= 0) return []
    const aspectRatio =
      state.basePageHeight > 0 ? state.basePageWidth / state.basePageHeight : undefined
    const items: ViewerThumbnailItem[] = []
    for (let pageNumber = 1; pageNumber <= numPages; pageNumber += 1) {
      items.push({
        id: `pdf-thumb-${pageNumber}`,
        pageNumber,
        label: `Page ${pageNumber}`,
        aspectRatio
      })
    }
    return items
  }, [numPages, state.basePageHeight, state.basePageWidth])

  // Compute virtualized page range: scroll-based when laid out, currentPage-centered when viewportHeight is 0.
  const visiblePageNumbers = useMemo<readonly number[]>(() => {
    if (numPages <= 0) return []
    let startPage: number
    let endPage: number

    if (viewportHeight > 0) {
      const scaledStride = Math.max(1, pageStride * zoom)
      const firstVisible = Math.floor(scrollTop / scaledStride) + 1
      const visibleCount = Math.max(1, Math.ceil(viewportHeight / scaledStride))
      startPage = clamp(firstVisible - overscan, 1, numPages)
      endPage = clamp(firstVisible + visibleCount + overscan, 1, numPages)
    } else {
      startPage = clamp(currentPage - overscan, 1, numPages)
      endPage = clamp(currentPage + overscan, 1, numPages)
    }

    const pages: number[] = []
    for (let p = startPage; p <= endPage; p += 1) {
      pages.push(p)
    }
    return pages
  }, [currentPage, numPages, overscan, pageStride, scrollTop, viewportHeight, zoom])

  const extractSinglePageText = useCallback(
    async (
      doc: PDFDocumentProxy,
      pageNumber: number,
      signal: AbortSignal,
      isActive: () => boolean
    ) => {
      if (indexedPagesRef.current.has(pageNumber) || !isActive() || signal.aborted) {
        return
      }
      indexedPagesRef.current.add(pageNumber)
      try {
        const page = await doc.getPage(pageNumber)
        if (!isActive() || signal.aborted) {
          indexedPagesRef.current.delete(pageNumber)
          return
        }
        const viewport = page.getViewport({ scale: 1 })
        const content = await page.getTextContent()
        if (!isActive() || signal.aborted) {
          indexedPagesRef.current.delete(pageNumber)
          return
        }
        const spans = extractTextSpans(content.items, viewport.transform)
        setPageTextMap((prev) => {
          const next = new Map(prev)
          next.set(pageNumber, { pageNumber, spans })
          return next
        })
      } catch {
        indexedPagesRef.current.delete(pageNumber)
        // Why: Text extraction failures on individual pages must not abort rendering or indexing remaining pages.
      }
    },
    []
  )

  // Lazily extract text for currently visible pages (plus overscan) only.
  useEffect(() => {
    if (!pdfDocument || visiblePageNumbers.length === 0) {
      return
    }
    const controller = new AbortController()
    let active = true
    const isActive = () => active

    const indexVisible = async () => {
      for (const pageNumber of visiblePageNumbers) {
        if (!active || controller.signal.aborted) return
        await extractSinglePageText(pdfDocument, pageNumber, controller.signal, isActive)
      }
    }

    void indexVisible()
    return () => {
      active = false
      controller.abort()
    }
  }, [extractSinglePageText, pdfDocument, visiblePageNumbers])

  // Index remaining pages sequentially only once Find is opened or has an active query.
  useEffect(() => {
    if (!pdfDocument || numPages <= 0 || (!findOpen && findQuery.length === 0)) {
      return
    }
    const controller = new AbortController()
    let active = true
    const isActive = () => active

    const indexRemaining = async () => {
      for (let pageNumber = 1; pageNumber <= numPages; pageNumber += 1) {
        if (!active || controller.signal.aborted) return
        await extractSinglePageText(pdfDocument, pageNumber, controller.signal, isActive)
      }
    }

    void indexRemaining()
    return () => {
      active = false
      controller.abort()
    }
  }, [extractSinglePageText, findOpen, findQuery, numPages, pdfDocument])

  const matchesByPage = useMemo(() => groupMatchesByPage(findMatches), [findMatches])

  const effectiveRailTab: PdfRailTab =
    railTab === 'outline' && hasOutline
      ? 'outline'
      : hasThumbnails
        ? 'thumbnails'
        : hasOutline
          ? 'outline'
          : 'thumbnails'

  const handleRailTabKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (!hasThumbnails || !hasOutline) return
      let nextTab: PdfRailTab | null = null
      if (event.key === 'Home') {
        nextTab = 'thumbnails'
      } else if (event.key === 'End') {
        nextTab = 'outline'
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        const order: readonly PdfRailTab[] = ['thumbnails', 'outline']
        const currentIdx = order.indexOf(effectiveRailTab)
        const forward = event.key === 'ArrowRight' ? dir !== 'rtl' : dir === 'rtl'
        const delta = forward ? 1 : -1
        nextTab = order[(currentIdx + delta + order.length) % order.length] ?? null
      }
      if (!nextTab) return
      event.preventDefault()
      setRailTab(nextTab)
      if (nextTab === 'thumbnails') {
        thumbnailsTabRef.current?.focus()
      } else {
        outlineTabRef.current?.focus()
      }
    },
    [dir, effectiveRailTab, hasOutline, hasThumbnails]
  )

  const showRail = status === 'ready' && (hasThumbnails || hasOutline)

  const renderThumbnail = useCallback(
    (item: ViewerThumbnailItem) =>
      pdfDocument ? (
        <PdfThumbnailCanvas
          pdfDocument={pdfDocument}
          pageNumber={item.pageNumber}
          unstyled={unstyled}
        />
      ) : null,
    [pdfDocument, unstyled]
  )

  if (status !== 'ready' || !pdfDocument) {
    return null
  }

  const totalStackHeight = Math.max(0, numPages * pageStride - PAGE_VERTICAL_GAP)

  return (
    <div
      data-slot="pdf-viewer"
      className={cx(!unstyled && 'kumi-pdf-viewer') || undefined}
      onKeyDown={handleStageKeyDown}
    >
      <ViewerRailPortal
        active={showRail}
        totalItems={numPages}
        activeItem={currentPage}
        title={effectiveRailTab === 'outline' ? 'Outline' : 'Pages'}
        countLabel={numPages > 0 ? `${currentPage} / ${numPages}` : undefined}
      >
        <div data-slot="pdf-rail" className={cx(!unstyled && 'kumi-pdf-rail') || undefined}>
          {hasThumbnails && hasOutline ? (
            <div
              role="tablist"
              aria-label="PDF navigation panels"
              className={cx(!unstyled && 'kumi-pdf-rail-tabs') || undefined}
            >
              <button
                ref={thumbnailsTabRef}
                type="button"
                role="tab"
                tabIndex={effectiveRailTab === 'thumbnails' ? 0 : -1}
                aria-selected={effectiveRailTab === 'thumbnails'}
                data-active={effectiveRailTab === 'thumbnails' ? '' : undefined}
                className={cx(!unstyled && 'kumi-pdf-rail-tab') || undefined}
                onClick={() => {
                  setRailTab('thumbnails')
                }}
                onKeyDown={handleRailTabKeyDown}
              >
                Pages
              </button>
              <button
                ref={outlineTabRef}
                type="button"
                role="tab"
                tabIndex={effectiveRailTab === 'outline' ? 0 : -1}
                aria-selected={effectiveRailTab === 'outline'}
                data-active={effectiveRailTab === 'outline' ? '' : undefined}
                className={cx(!unstyled && 'kumi-pdf-rail-tab') || undefined}
                onClick={() => {
                  setRailTab('outline')
                }}
                onKeyDown={handleRailTabKeyDown}
              >
                Outline
              </button>
            </div>
          ) : null}

          {effectiveRailTab === 'outline' && hasOutline ? (
            <ViewerOutlineRail
              items={outlineData.items}
              activeId={activeOutlineId}
              onSelect={handleSelectOutline}
              title="Outline"
              emptyMessage="No bookmarks"
              hideHeader
              unstyled={unstyled}
            />
          ) : (
            <ViewerThumbnailRail
              items={thumbnailItems}
              activePage={currentPage}
              onSelectPage={goToPage}
              renderThumbnail={renderThumbnail}
              itemHeight={148}
              title="Pages"
              hideHeader
              unstyled={unstyled}
            />
          )}
        </div>
      </ViewerRailPortal>

      <div data-slot="pdf-page-bar" className={cx(!unstyled && 'kumi-pdf-page-bar') || undefined}>
        <label className={cx(!unstyled && 'kumi-pdf-page-input-group') || undefined}>
          <span>Page</span>
          <input
            type="number"
            aria-label="Page number"
            min={1}
            max={numPages}
            value={pageInput}
            onChange={handlePageInputChange}
            onBlur={commitPageInput}
            onKeyDown={handlePageInputKeyDown}
            className={cx(!unstyled && 'kumi-pdf-page-input') || undefined}
          />
          <span
            data-slot="pdf-page-count"
            className={cx(!unstyled && 'kumi-pdf-page-count') || undefined}
          >
            {`/ ${numPages}`}
          </span>
        </label>
      </div>

      <div
        ref={scrollContainerRef}
        data-slot="pdf-scroll-viewport"
        className={cx(!unstyled && 'kumi-pdf-scroll-viewport') || undefined}
        onScroll={handleScroll}
      >
        <ZoomableStage
          zoom={zoom}
          onZoomChange={setZoom}
          rotation={stageControls.rotation}
          fitMode={stageControls.fitMode}
          fitRequestKey={stageControls.fitRequestKey}
          pannable={false}
          unstyled={unstyled}
          className={cx(!unstyled && 'kumi-pdf-zoom-stage') || undefined}
        >
          <div
            data-slot="pdf-page-stack"
            className={cx(!unstyled && 'kumi-pdf-page-stack') || undefined}
            style={{
              width: `${state.basePageWidth}px`,
              height: `${totalStackHeight}px`
            }}
          >
            {visiblePageNumbers.map((pageNumber) => {
              const pageText = pageTextMap.get(pageNumber)
              const pageMatches = matchesByPage.get(pageNumber) ?? EMPTY_FIND_MATCHES
              const topOffset = (pageNumber - 1) * pageStride
              return (
                <PdfPageView
                  key={pageNumber}
                  pdfDocument={pdfDocument}
                  pageNumber={pageNumber}
                  zoom={zoom}
                  fallbackWidth={state.basePageWidth}
                  fallbackHeight={state.basePageHeight}
                  topOffset={topOffset}
                  textSpans={pageText?.spans ?? EMPTY_TEXT_SPANS}
                  matches={pageMatches}
                  activeMatchGlobalIndex={activeMatch ? activeMatch.globalIndex : -1}
                  isCurrent={pageNumber === currentPage}
                  unstyled={unstyled}
                />
              )
            })}
          </div>
        </ZoomableStage>
      </div>

      <LightboxOverlay
        open={stageControls.fullscreenOpen}
        onOpenChange={stageControls.setFullscreenOpen}
        title={`${resource.name} — Page ${currentPage} / ${numPages}`}
        zoom={zoom}
        onZoomChange={setZoom}
        rotation={stageControls.rotation}
        onRotationChange={stageControls.setRotation}
        labels={labels}
        unstyled={unstyled}
      >
        {stageControls.fullscreenOpen ? (
          <PdfPageView
            pdfDocument={pdfDocument}
            pageNumber={currentPage}
            zoom={zoom}
            fallbackWidth={state.basePageWidth}
            fallbackHeight={state.basePageHeight}
            textSpans={pageTextMap.get(currentPage)?.spans ?? EMPTY_TEXT_SPANS}
            matches={matchesByPage.get(currentPage) ?? EMPTY_FIND_MATCHES}
            activeMatchGlobalIndex={activeMatch ? activeMatch.globalIndex : -1}
            isCurrent
            positioned={false}
            unstyled={unstyled}
          />
        ) : null}
      </LightboxOverlay>
    </div>
  )
}

interface PdfPageViewProps {
  readonly pdfDocument: PDFDocumentProxy
  readonly pageNumber: number
  readonly zoom: number
  readonly fallbackWidth: number
  readonly fallbackHeight: number
  readonly topOffset?: number
  readonly positioned?: boolean
  readonly textSpans: readonly PdfTextSpan[]
  readonly matches: readonly PdfFindMatch[]
  readonly activeMatchGlobalIndex: number
  readonly isCurrent: boolean
  readonly unstyled: boolean
}

function PdfPageView({
  pdfDocument,
  pageNumber,
  zoom,
  fallbackWidth,
  fallbackHeight,
  topOffset = 0,
  positioned = true,
  textSpans,
  matches,
  activeMatchGlobalIndex,
  isCurrent,
  unstyled
}: PdfPageViewProps): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [pageSize, setPageSize] = useState<{ readonly width: number; readonly height: number }>({
    width: fallbackWidth,
    height: fallbackHeight
  })

  useEffect(() => {
    let active = true
    let renderTask: RenderTask | null = null
    let pageProxy: PDFPageProxy | null = null

    const renderPage = async () => {
      const page = await pdfDocument.getPage(pageNumber)
      pageProxy = page
      if (!active) return

      const baseViewport = page.getViewport({ scale: 1 })
      if (baseViewport.width > 0 && baseViewport.height > 0) {
        setPageSize({ width: baseViewport.width, height: baseViewport.height })
      }

      const canvas = canvasRef.current
      if (!canvas) return

      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
      const renderScale = clamp(zoom * dpr, 1, 3)
      const renderViewport = page.getViewport({ scale: renderScale })

      canvas.width = Math.max(1, Math.floor(renderViewport.width))
      canvas.height = Math.max(1, Math.floor(renderViewport.height))

      const ctx = safeGet2dContext(canvas)
      const task = page.render({
        canvas,
        canvasContext: ctx ?? undefined,
        viewport: renderViewport
      })
      renderTask = task
      await task.promise
    }

    renderPage().catch((err: unknown) => {
      if (!active || err instanceof RenderingCancelledException || isAbortError(err)) {
        return
      }
      // Why: Transient page canvas cancellations or headless canvas stubs should not crash the viewer tree.
    })

    return () => {
      active = false
      if (renderTask) {
        renderTask.cancel()
      }
      if (pageProxy && typeof pageProxy.cleanup === 'function') {
        pageProxy.cleanup()
      }
    }
  }, [pageNumber, pdfDocument, zoom])

  const matchesBySpan = useMemo(() => groupMatchesBySpan(matches), [matches])

  return (
    <div
      data-slot="pdf-page"
      data-page-number={pageNumber}
      data-current={isCurrent ? '' : undefined}
      className={cx(!unstyled && 'kumi-pdf-page') || undefined}
      style={{
        width: `${pageSize.width}px`,
        height: `${pageSize.height}px`,
        ...(positioned ? { position: 'absolute' as const, top: `${topOffset}px`, left: 0 } : {})
      }}
    >
      <canvas
        ref={canvasRef}
        aria-label={`Page ${pageNumber}`}
        className={cx(!unstyled && 'kumi-pdf-canvas') || undefined}
        style={{ width: `${pageSize.width}px`, height: `${pageSize.height}px` }}
      />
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
                left: `${span.left}px`,
                top: `${span.top}px`,
                fontSize: `${span.fontSize}px`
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
  readonly unstyled: boolean
}

function PdfThumbnailCanvas({
  pdfDocument,
  pageNumber,
  unstyled
}: PdfThumbnailCanvasProps): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [rendered, setRendered] = useState(false)

  useEffect(() => {
    let active = true
    let renderTask: RenderTask | null = null

    const renderThumb = async () => {
      const page = await pdfDocument.getPage(pageNumber)
      if (!active) return
      const canvas = canvasRef.current
      if (!canvas) return
      const viewport = page.getViewport({ scale: THUMBNAIL_SCALE })
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const ctx = safeGet2dContext(canvas)
      const task = page.render({
        canvas,
        canvasContext: ctx ?? undefined,
        viewport
      })
      renderTask = task
      await task.promise
      if (active) {
        setRendered(true)
      }
    }

    renderThumb().catch(() => {
      // Why: Thumbnail rendering is lazy and non-fatal; cancelled or unsupported canvases keep the page fallback.
    })

    return () => {
      active = false
      if (renderTask) {
        renderTask.cancel()
      }
    }
  }, [pageNumber, pdfDocument])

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

interface RawOutlineNode {
  readonly title: string
  readonly dest: string | readonly unknown[] | null
  readonly items?: readonly RawOutlineNode[]
}

async function extractPdfOutline(
  pdfDocument: PDFDocumentProxy,
  signal: AbortSignal
): Promise<PdfOutlineData> {
  if (typeof pdfDocument.getOutline !== 'function') {
    return EMPTY_OUTLINE
  }

  let rawNodes: readonly RawOutlineNode[] | null
  try {
    rawNodes = await pdfDocument.getOutline()
  } catch {
    // Why: PDFs with malformed or missing bookmark dictionaries should still render pages normally.
    return EMPTY_OUTLINE
  }

  if (!Array.isArray(rawNodes) || rawNodes.length === 0 || signal.aborted) {
    return EMPTY_OUTLINE
  }

  const pageById = new Map<string, number>()
  let counter = 0

  const convertNodes = async (
    nodes: readonly RawOutlineNode[],
    level: number
  ): Promise<readonly ViewerOutlineItem[]> => {
    const items: ViewerOutlineItem[] = []
    for (const node of nodes) {
      if (signal.aborted) break
      counter += 1
      const id = `pdf-outline-${counter}`
      const resolvedPage = await resolveOutlineDestinationPage(pdfDocument, node.dest)
      if (resolvedPage !== null) {
        pageById.set(id, resolvedPage)
      }
      const children =
        Array.isArray(node.items) && node.items.length > 0
          ? await convertNodes(node.items, level + 1)
          : undefined
      items.push({
        id,
        label: node.title || `Bookmark ${counter}`,
        level,
        children: children && children.length > 0 ? children : undefined
      })
    }
    return items
  }

  const items = await convertNodes(rawNodes, 1)
  return { items, pageById }
}

async function resolveOutlineDestinationPage(
  pdfDocument: PDFDocumentProxy,
  dest: string | readonly unknown[] | null | undefined
): Promise<number | null> {
  if (!dest) return null

  let explicitDest: readonly unknown[] | null = null
  if (typeof dest === 'string') {
    try {
      explicitDest = await pdfDocument.getDestination(dest)
    } catch {
      // Why: Broken named destinations in PDF bookmarks should not fail outline loading.
      return null
    }
  } else if (Array.isArray(dest)) {
    explicitDest = dest
  }

  if (!explicitDest || explicitDest.length === 0) {
    return null
  }

  const refOrIndex = explicitDest[0]
  if (typeof refOrIndex === 'number' && Number.isFinite(refOrIndex)) {
    return clamp(Math.trunc(refOrIndex) + 1, 1, Math.max(1, pdfDocument.numPages))
  }
  if (isRefProxy(refOrIndex)) {
    try {
      const zeroBased = await pdfDocument.getPageIndex(refOrIndex)
      if (Number.isFinite(zeroBased)) {
        return clamp(Math.trunc(zeroBased) + 1, 1, Math.max(1, pdfDocument.numPages))
      }
    } catch {
      // Why: Dangling indirect page references in PDF bookmarks are safely ignored.
      return null
    }
  }

  return null
}

function isRefProxy(value: unknown): value is { readonly num: number; readonly gen: number } {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown> // Why: Type guard narrowing PDF.js destination RefProxy object.
  return typeof record.num === 'number' && typeof record.gen === 'number'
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
