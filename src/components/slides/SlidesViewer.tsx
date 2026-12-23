// PPTX slide deck viewer with optional Web Worker parsing, wheel navigation, thumbnail rail, grid view, speaker notes, find, and cinema presentation mode.
import {
  ChevronLeft,
  ChevronRight,
  Info,
  LayoutGrid,
  MessageSquareText,
  Presentation,
  X
} from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import { PortalAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx } from '../../utils/index.js'
import {
  copyToArrayBuffer,
  createViewerRegistry,
  FileViewer,
  isAbortError,
  readSourceAsBytes,
  useViewerFindMatch,
  useViewerStageControls,
  useViewerStatus,
  useViewerToolbarActions,
  ViewerRailPortal,
  ViewerThumbnailRail,
  ZoomableStage,
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource,
  type ViewerThumbnailItem,
  type ViewerToolbarAction
} from '../viewer/index.js'
import type { SlidesWorkerRequest, SlidesWorkerResponse } from './handler.js'
import {
  parsePptx,
  type ParsedPresentation,
  type ParsedSlide,
  type SlideBounds,
  type SlideCustomPath,
  type SlideDecoration,
  type SlideImage,
  type SlideTable,
  type SlideTextBox
} from './parser.js'

export interface SlidesViewerOptions {
  /** Optional Web Worker URL or factory for off-main-thread PPTX parsing. Runs directly when omitted. */
  readonly workerSrc?: string | (() => Worker)
  readonly maxUncompressedBytes?: number
  readonly maxCompressionRatio?: number
  readonly maxEntryCount?: number
  /** Initial 1-based slide index (defaults to 1). */
  readonly initialSlide?: number
  /** Fired whenever the active 1-based slide index or total slide count changes. */
  readonly onSlideChange?: (index: number, total: number) => void
  /** Whether to show the slide thumbnail sidebar rail (defaults to true). */
  readonly showThumbnails?: boolean
  /** Whether the speaker notes panel starts expanded when notes exist (defaults to false). */
  readonly defaultNotesOpen?: boolean
}

export interface SlidesViewerProps extends StandaloneViewerProps, SlidesViewerOptions {}

export interface SlidesDocumentProps {
  readonly context: ViewerRenderContext
  readonly options?: SlidesViewerOptions
}

interface SlidesLoadState {
  readonly source: ViewerRenderContext['resolvedSource']
  readonly deck: ParsedPresentation | null
  readonly imageUrls: ReadonlyMap<string, string>
  readonly error?: Error
}

interface SlideFindHit {
  readonly slideIndex: number
  readonly localIndex: number
  readonly inNotes: boolean
}

interface MatchCounter {
  current: number
}

const WHEEL_FLIP_THRESHOLD_PX = 24
const WHEEL_FLIP_COOLDOWN_MS = 220
const PRESENTATION_HUD_HIDE_MS = 2500
const LIGHT_SURFACE_INK = '#181a1f'
const DARK_SURFACE_INK = '#f8fafc'
const UNSAFE_WORKER_SCHEME_RE = /^\s*(?:javascript|vbscript|data)\s*:/i

let nextSlidesWorkerRequestId = 1

const SlidesStandaloneOptionsContext = createContext<SlidesViewerOptions | null>(null)

function SlidesStandaloneDocument({
  context
}: {
  readonly context: ViewerRenderContext
}): ReactNode {
  const options = useContext(SlidesStandaloneOptionsContext)
  return <SlidesDocument context={context} options={options ?? undefined} />
}

/**
 * Standalone PPTX slide deck viewer sharing the full FileViewer chrome, two-stage loading, thumbnails, zoom, find, and presentation mode.
 */
export function SlidesViewer({
  source,
  name = 'presentation.pptx',
  size,
  workerSrc,
  maxUncompressedBytes,
  maxCompressionRatio,
  maxEntryCount,
  initialSlide = 1,
  onSlideChange,
  showThumbnails = true,
  defaultNotesOpen = false,
  ...viewerProps
}: SlidesViewerProps): ReactNode {
  const resource = useMemo<ViewerResource>(
    () => ({
      name,
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      extension: 'pptx',
      size,
      source
    }),
    [name, size, source]
  )

  const options = useMemo<SlidesViewerOptions>(
    () => ({
      workerSrc,
      maxUncompressedBytes,
      maxCompressionRatio,
      maxEntryCount,
      initialSlide,
      onSlideChange,
      showThumbnails,
      defaultNotesOpen
    }),
    [
      defaultNotesOpen,
      initialSlide,
      maxCompressionRatio,
      maxEntryCount,
      maxUncompressedBytes,
      onSlideChange,
      showThumbnails,
      workerSrc
    ]
  )

  const registry = useMemo(() => {
    const plugin: ViewerPlugin = {
      id: 'kumi:slides-standalone',
      priority: 20,
      initialStatus: 'loading',
      capabilities: {
        zoom: true,
        find: true,
        thumbnails: showThumbnails,
        fullscreen: true
      },
      canHandle: () => true,
      render: (ctx) => <SlidesStandaloneDocument context={ctx} />
    }
    return createViewerRegistry().use(plugin)
  }, [showThumbnails])

  return (
    <SlidesStandaloneOptionsContext.Provider value={options}>
      <FileViewer {...viewerProps} resource={resource} registry={registry} />
    </SlidesStandaloneOptionsContext.Provider>
  )
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

/**
 * Internal PPTX document view rendered inside FileViewer (used by both SlidesViewer and slidesViewerPlugin).
 */
export function SlidesDocument({ context, options }: SlidesDocumentProps): ReactNode {
  const {
    resource,
    resolvedSource,
    zoom,
    setZoom,
    findQuery,
    findCaseSensitive,
    labels,
    unstyled
  } = context
  const { dir } = useKumi()
  const stageControls = useViewerStageControls()

  const workerSrc = options?.workerSrc
  const workerSrcKey = getSlidesWorkerSrcKey(workerSrc)
  const maxUncompressedBytes = options?.maxUncompressedBytes
  const maxCompressionRatio = options?.maxCompressionRatio
  const maxEntryCount = options?.maxEntryCount
  const initialSlide = options?.initialSlide ?? 1
  const onSlideChange = options?.onSlideChange
  const showThumbnails = options?.showThumbnails ?? true

  const [loadState, setLoadState] = useState<SlidesLoadState | null>(null)
  const [slideIndex, setSlideIndex] = useState(() => Math.max(0, initialSlide - 1))
  const [notesOpen, setNotesOpen] = useState(options?.defaultNotesOpen ?? false)
  const [gridView, setGridView] = useState(false)
  const [activeMatchIdx, setActiveMatchIdx] = useState(0)
  const stageWrapRef = useRef<HTMLDivElement | null>(null)
  const notesSectionRef = useRef<HTMLElement | null>(null)
  const [stageFitWidth, setStageFitWidth] = useState<number | undefined>(undefined)
  const zoomRef = useRef(zoom)
  const slideIndexRef = useRef(slideIndex)
  const lastWheelFlipRef = useRef(0)
  const workerSrcRef = useRef(workerSrc)
  const onSlideChangeRef = useRef(onSlideChange)
  const initialSlideRef = useRef(initialSlide)
  const lastReportedSlideRef = useRef<{ readonly index: number; readonly total: number } | null>(
    null
  )

  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  useEffect(() => {
    workerSrcRef.current = workerSrc
  }, [workerSrc])

  useEffect(() => {
    onSlideChangeRef.current = onSlideChange
  }, [onSlideChange])

  useEffect(() => {
    initialSlideRef.current = initialSlide
  }, [initialSlide])

  // SlideCanvas already sizes itself to fit stageWrapRef at zoom = 1; keep Fit page at 100% so wheel slide navigation stays active.
  useEffect(() => {
    if (stageControls.fitRequestKey <= 0 || stageControls.fitMode !== 'page') {
      return
    }
    setZoom(1)
  }, [setZoom, stageControls.fitMode, stageControls.fitRequestKey])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    let activeWorker: Worker | null = null
    const createdUrls: string[] = []
    lastReportedSlideRef.current = null

    const run = async () => {
      try {
        const bytes = await readSourceAsBytes(resolvedSource, { signal: controller.signal })
        if (!active || controller.signal.aborted) return

        const activeWorkerSrc = workerSrcRef.current
        const deck = activeWorkerSrc
          ? await parseSlidesInWorker(
              bytes,
              activeWorkerSrc,
              { maxUncompressedBytes, maxCompressionRatio, maxEntryCount },
              controller.signal,
              (worker) => {
                activeWorker = worker
              }
            )
          : await parsePptx(bytes, {
              maxUncompressedBytes,
              maxCompressionRatio,
              maxEntryCount,
              signal: controller.signal
            })

        if (!active || controller.signal.aborted) return

        const urlsMap = new Map<string, string>()
        const bytesToUrl = new Map<Uint8Array, string>()
        const registerImageBlob = (id: string, bytesData: Uint8Array, mimeType: string) => {
          let url = bytesToUrl.get(bytesData)
          if (!url) {
            const blob = new Blob([copyToArrayBuffer(bytesData)], { type: mimeType })
            url = URL.createObjectURL(blob)
            createdUrls.push(url)
            bytesToUrl.set(bytesData, url)
          }
          urlsMap.set(id, url)
        }
        for (const slide of deck.slides) {
          if (slide.backgroundImage) {
            registerImageBlob(
              slide.backgroundImage.id,
              slide.backgroundImage.bytes,
              slide.backgroundImage.mimeType
            )
          }
          for (const dec of slide.decorations ?? []) {
            if (dec.imageId && dec.imageBytes && dec.imageMimeType) {
              registerImageBlob(dec.imageId, dec.imageBytes, dec.imageMimeType)
            }
          }
          for (const img of slide.images) {
            registerImageBlob(img.id, img.bytes, img.mimeType)
          }
        }

        setLoadState({ source: resolvedSource, deck, imageUrls: urlsMap })
        const clampedInitial =
          deck.slides.length > 0 ? clamp(initialSlideRef.current - 1, 0, deck.slides.length - 1) : 0
        setSlideIndex(clampedInitial)
        setGridView(false)
      } catch (err: unknown) {
        if (!active || controller.signal.aborted || isAbortError(err)) return
        // Why: Normalize arbitrary thrown values from Worker or parser into Error objects for FileViewer's error state.
        const error = err instanceof Error ? err : new Error(String(err))
        setLoadState({ source: resolvedSource, deck: null, imageUrls: EMPTY_URL_MAP, error })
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
      for (const url of createdUrls) {
        URL.revokeObjectURL(url)
      }
    }
  }, [maxCompressionRatio, maxEntryCount, maxUncompressedBytes, resolvedSource, workerSrcKey])

  const isCurrent = loadState !== null && loadState.source === resolvedSource
  const deck = isCurrent ? loadState.deck : null
  const loadError = isCurrent ? loadState.error : undefined
  const imageUrls = isCurrent ? loadState.imageUrls : EMPTY_URL_MAP

  useViewerStatus(loadError ? 'error' : deck ? 'ready' : 'loading', loadError)

  const totalSlides = deck?.slides.length ?? 0
  const safeSlideIndex = totalSlides > 0 ? clamp(slideIndex, 0, totalSlides - 1) : 0
  const currentSlide = deck?.slides[safeSlideIndex] ?? null
  const deckHasNotes = Boolean(deck?.slides.some((slide) => slide.notes.trim().length > 0))

  useEffect(() => {
    slideIndexRef.current = safeSlideIndex
  }, [safeSlideIndex])

  useEffect(() => {
    if (totalSlides <= 0) {
      return
    }
    const nextPage = safeSlideIndex + 1
    const prev = lastReportedSlideRef.current
    if (prev && prev.index === nextPage && prev.total === totalSlides) {
      return
    }
    lastReportedSlideRef.current = { index: nextPage, total: totalSlides }
    onSlideChangeRef.current?.(nextPage, totalSlides)
  }, [safeSlideIndex, totalSlides])

  const goToSlide = useCallback(
    (nextIndex: number) => {
      if (totalSlides <= 0) return
      setSlideIndex(clamp(nextIndex, 0, totalSlides - 1))
    },
    [totalSlides]
  )

  const goPrevious = useCallback(() => {
    goToSlide(slideIndexRef.current - 1)
  }, [goToSlide])

  const goNext = useCallback(() => {
    goToSlide(slideIndexRef.current + 1)
  }, [goToSlide])

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(() => {
    const actions: ViewerToolbarAction[] = [
      {
        id: 'slides-toggle-grid',
        label: gridView ? 'Single slide view' : 'Grid view',
        icon: <LayoutGrid size={15} />,
        active: gridView,
        disabled: totalSlides <= 1,
        onSelect: () => {
          setGridView((prev) => !prev)
        }
      }
    ]
    if (deckHasNotes || notesOpen) {
      actions.push({
        id: 'slides-toggle-notes',
        label: notesOpen ? 'Hide speaker notes' : 'Show speaker notes',
        icon: <MessageSquareText size={15} />,
        active: notesOpen,
        disabled: totalSlides === 0,
        onSelect: () => {
          setNotesOpen((prev) => !prev)
        }
      })
    }
    return actions
  }, [deckHasNotes, gridView, notesOpen, totalSlides])
  useViewerToolbarActions(toolbarActions)

  const findHits = useMemo<readonly SlideFindHit[]>(
    () => (deck ? collectSlideFindHits(deck.slides, findQuery, findCaseSensitive) : EMPTY_HITS),
    [deck, findCaseSensitive, findQuery]
  )

  useEffect(() => {
    setActiveMatchIdx(0)
  }, [findQuery, findCaseSensitive, deck])

  const clampedMatchIdx =
    findHits.length > 0
      ? ((activeMatchIdx % findHits.length) + findHits.length) % findHits.length
      : 0

  const activeFindHit = findQuery.length > 0 ? (findHits[clampedMatchIdx] ?? null) : null
  const activeFindHitKey = activeFindHit
    ? `${activeFindHit.slideIndex}:${activeFindHit.inNotes ? 'n' : 'c'}:${activeFindHit.localIndex}`
    : ''
  const activeFindHitSlide = activeFindHit?.slideIndex ?? null
  const activeFindHitInNotes = activeFindHit?.inNotes ?? false

  useEffect(() => {
    if (activeFindHitSlide !== null) {
      setSlideIndex(activeFindHitSlide)
      setGridView(false)
      if (activeFindHitInNotes) {
        setNotesOpen(true)
      }
    }
  }, [activeFindHitInNotes, activeFindHitKey, activeFindHitSlide])

  useEffect(() => {
    if (!activeFindHit) return
    const targetRoot = activeFindHit.inNotes ? notesSectionRef.current : stageWrapRef.current
    const activeMark = targetRoot?.querySelector<HTMLElement>('mark[data-active]')
    if (activeMark && typeof activeMark.scrollIntoView === 'function') {
      activeMark.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [activeFindHit, activeFindHitKey, notesOpen, safeSlideIndex])

  const handleNextMatch = useCallback(() => {
    if (findHits.length === 0) return
    const nextIdx = (clampedMatchIdx + 1) % findHits.length
    setActiveMatchIdx(nextIdx)
    const hit = findHits[nextIdx]
    if (hit) {
      setSlideIndex(hit.slideIndex)
      setGridView(false)
      if (hit.inNotes) {
        setNotesOpen(true)
      }
    }
  }, [clampedMatchIdx, findHits])

  const handlePreviousMatch = useCallback(() => {
    if (findHits.length === 0) return
    const prevIdx = (clampedMatchIdx - 1 + findHits.length) % findHits.length
    setActiveMatchIdx(prevIdx)
    const hit = findHits[prevIdx]
    if (hit) {
      setSlideIndex(hit.slideIndex)
      setGridView(false)
      if (hit.inNotes) {
        setNotesOpen(true)
      }
    }
  }, [clampedMatchIdx, findHits])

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

  const thumbnailItems = useMemo<readonly ViewerThumbnailItem[]>(() => {
    if (!deck) return EMPTY_THUMBNAILS
    return deck.slides.map((slide) => ({
      id: `slide-${slide.index}`,
      pageNumber: slide.index,
      label: slide.title,
      aspectRatio: deck.aspectRatio
    }))
  }, [deck])

  const deckAspectRatio = deck?.aspectRatio ?? 16 / 9
  useIsomorphicLayoutEffect(() => {
    if (gridView || !deck || totalSlides === 0) {
      return
    }
    const node = stageWrapRef.current
    if (!node) {
      return
    }
    const updateFit = () => {
      const style = getComputedStyle(node)
      const padX =
        (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0)
      const padY =
        (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0)
      const availW = node.clientWidth - padX
      const availH = node.clientHeight - padY
      if (availW <= 0 || availH <= 0) {
        return
      }
      const fitted = Math.max(160, Math.floor(Math.min(availW, availH * deckAspectRatio, 960)))
      setStageFitWidth((prev) => (prev === fitted ? prev : fitted))
    }
    updateFit()
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(updateFit)
    observer.observe(node)
    return () => {
      observer.disconnect()
    }
  }, [deck, deckAspectRatio, gridView, totalSlides])

  // Mouse wheel navigation between slides when fitted (Ctrl/Cmd + wheel stays reserved for zoom).
  useEffect(() => {
    if (gridView || !deck || totalSlides <= 1) {
      return
    }
    const node = stageWrapRef.current
    if (!node) {
      return
    }
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return
      if (zoomRef.current > 1.02) return
      if (Math.abs(event.deltaY) < WHEEL_FLIP_THRESHOLD_PX) return

      const now = Date.now()
      if (now - lastWheelFlipRef.current < WHEEL_FLIP_COOLDOWN_MS) {
        event.preventDefault()
        return
      }
      lastWheelFlipRef.current = now
      event.preventDefault()
      if (event.deltaY > 0) {
        goNext()
      } else {
        goPrevious()
      }
    }
    node.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      node.removeEventListener('wheel', handleWheel)
    }
  }, [deck, goNext, goPrevious, gridView, totalSlides])

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (isEditableTarget(event.target)) {
        return
      }
      if (event.key === 'Escape' && notesOpen && !stageControls.fullscreenOpen) {
        event.preventDefault()
        event.stopPropagation()
        setNotesOpen(false)
        return
      }
      if (totalSlides <= 1) {
        return
      }
      const effectiveDir = resolveEffectiveDirection(event.currentTarget, dir)
      switch (event.key) {
        case 'ArrowRight':
          event.preventDefault()
          if (effectiveDir === 'rtl') {
            goPrevious()
          } else {
            goNext()
          }
          break
        case 'ArrowLeft':
          event.preventDefault()
          if (effectiveDir === 'rtl') {
            goNext()
          } else {
            goPrevious()
          }
          break
        case 'ArrowDown':
        case 'PageDown':
          event.preventDefault()
          goNext()
          break
        case 'ArrowUp':
        case 'PageUp':
          event.preventDefault()
          goPrevious()
          break
        case 'Home':
          event.preventDefault()
          goToSlide(0)
          break
        case 'End':
          event.preventDefault()
          goToSlide(totalSlides - 1)
          break
        default:
          break
      }
    },
    [dir, goNext, goPrevious, goToSlide, notesOpen, stageControls.fullscreenOpen, totalSlides]
  )

  const renderThumbnailPreview = useCallback(
    (item: ViewerThumbnailItem): ReactNode => {
      const slide = deck?.slides[item.pageNumber - 1]
      if (!slide || !deck) {
        return <span>{item.pageNumber}</span>
      }
      if (hasSpatialElements(slide)) {
        return (
          <div className={cx(!unstyled && 'kumi-slides-thumb-live') || undefined}>
            <SpatialSlideSurface
              slide={slide}
              slideWidthPx={deck.slideWidthPx}
              slideHeightPx={deck.slideHeightPx}
              imageUrls={imageUrls}
              findQuery=""
              findCaseSensitive={false}
              fallbackWidth={118}
              interactive={false}
              unstyled={unstyled}
            />
          </div>
        )
      }
      const firstImg = slide.images[0]
      const thumbImgSrc = firstImg ? imageUrls.get(firstImg.id) : undefined
      return (
        <span className={cx(!unstyled && 'kumi-slides-thumb-card') || undefined}>
          <span className={cx(!unstyled && 'kumi-slides-thumb-title') || undefined}>
            {slide.title}
          </span>
          {thumbImgSrc ? (
            <img
              src={thumbImgSrc}
              alt=""
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-slides-thumb-img') || undefined}
            />
          ) : null}
        </span>
      )
    },
    [deck, imageUrls, unstyled]
  )

  if (!deck || loadError) {
    return null
  }

  const activeCanvasMatchIndex =
    activeFindHit && !activeFindHit.inNotes && activeFindHit.slideIndex === safeSlideIndex
      ? activeFindHit.localIndex
      : undefined
  const activeNotesMatchIndex =
    activeFindHit && activeFindHit.inNotes && activeFindHit.slideIndex === safeSlideIndex
      ? activeFindHit.localIndex
      : undefined
  const notesMatchCounter: MatchCounter = { current: 0 }

  return (
    <>
      <ViewerRailPortal
        active={showThumbnails && totalSlides > 0}
        totalItems={totalSlides}
        activeItem={safeSlideIndex + 1}
      >
        <ViewerThumbnailRail
          items={thumbnailItems}
          activePage={safeSlideIndex + 1}
          onSelectPage={(pageNumber) => {
            goToSlide(pageNumber - 1)
            setGridView(false)
          }}
          renderThumbnail={renderThumbnailPreview}
          itemHeight={78}
          title="Slides"
          emptyMessage="No slides"
          hideHeader
          unstyled={unstyled}
        />
      </ViewerRailPortal>

      <div
        tabIndex={0}
        data-slot="slides-viewer"
        className={cx(!unstyled && 'kumi-slides-viewer') || undefined}
        onKeyDown={handleKeyDown}
      >
        {totalSlides === 0 || !currentSlide ? (
          <div className={cx(!unstyled && 'kumi-slides-empty') || undefined}>
            <Presentation size={24} aria-hidden="true" />
            <span>This presentation contains no slides.</span>
          </div>
        ) : (
          <>
            {gridView ? (
              <div
                role="region"
                aria-label="Slide grid overview"
                data-slot="slides-grid-view"
                className={cx(!unstyled && 'kumi-slides-grid-view') || undefined}
              >
                <div className={cx(!unstyled && 'kumi-slides-grid') || undefined}>
                  {deck.slides.map((slide, idx) => {
                    const isCurrentSlide = idx === safeSlideIndex
                    return (
                      <button
                        key={`grid-slide-${slide.index}`}
                        type="button"
                        aria-label={`Slide ${slide.index}: ${slide.title}`}
                        aria-current={isCurrentSlide ? 'page' : undefined}
                        data-active={isCurrentSlide ? '' : undefined}
                        className={cx(!unstyled && 'kumi-slides-grid-card') || undefined}
                        onClick={() => {
                          goToSlide(idx)
                          setGridView(false)
                        }}
                      >
                        <div
                          className={cx(!unstyled && 'kumi-slides-grid-frame') || undefined}
                          style={{ aspectRatio: String(deck.aspectRatio) }}
                        >
                          {hasSpatialElements(slide) ? (
                            <SpatialSlideSurface
                              slide={slide}
                              slideWidthPx={deck.slideWidthPx}
                              slideHeightPx={deck.slideHeightPx}
                              imageUrls={imageUrls}
                              findQuery={findQuery}
                              findCaseSensitive={findCaseSensitive}
                              fallbackWidth={220}
                              interactive={false}
                              unstyled={unstyled}
                            />
                          ) : (
                            <span
                              className={cx(!unstyled && 'kumi-slides-thumb-card') || undefined}
                            >
                              <span
                                className={cx(!unstyled && 'kumi-slides-thumb-title') || undefined}
                              >
                                {slide.title}
                              </span>
                            </span>
                          )}
                        </div>
                        <div className={cx(!unstyled && 'kumi-slides-grid-meta') || undefined}>
                          <span className={cx(!unstyled && 'kumi-slides-grid-num') || undefined}>
                            {slide.index}
                          </span>
                          <span className={cx(!unstyled && 'kumi-slides-grid-title') || undefined}>
                            {slide.title}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div
                ref={stageWrapRef}
                data-slot="slides-stage-wrap"
                className={cx(!unstyled && 'kumi-slides-stage-wrap') || undefined}
              >
                <ZoomableStage
                  zoom={zoom}
                  onZoomChange={setZoom}
                  fitMode={stageControls.fitMode === 'width' ? 'width' : 'none'}
                  fitRequestKey={stageControls.fitRequestKey}
                  pannable={zoom > 1.02}
                  unstyled={unstyled}
                >
                  <SlideCanvas
                    slide={currentSlide}
                    slideWidthPx={deck.slideWidthPx}
                    slideHeightPx={deck.slideHeightPx}
                    aspectRatio={deck.aspectRatio}
                    canvasWidth={stageFitWidth}
                    imageUrls={imageUrls}
                    findQuery={findQuery}
                    findCaseSensitive={findCaseSensitive}
                    activeMatchIndex={activeCanvasMatchIndex}
                    unstyled={unstyled}
                  />
                </ZoomableStage>
              </div>
            )}

            {notesOpen ? (
              <section
                ref={notesSectionRef}
                aria-label="Speaker notes"
                data-slot="slides-notes"
                className={cx(!unstyled && 'kumi-slides-notes') || undefined}
              >
                <div className={cx(!unstyled && 'kumi-slides-notes-header') || undefined}>
                  <span className={cx(!unstyled && 'kumi-slides-notes-heading') || undefined}>
                    Speaker notes
                  </span>
                  <button
                    type="button"
                    aria-label="Close speaker notes"
                    className={cx(!unstyled && 'kumi-slides-notes-close') || undefined}
                    onClick={() => {
                      setNotesOpen(false)
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                </div>
                {currentSlide.notes.length > 0 ? (
                  <p className={cx(!unstyled && 'kumi-slides-notes-body') || undefined}>
                    {renderHighlightedText(
                      currentSlide.notes,
                      findQuery,
                      findCaseSensitive,
                      unstyled,
                      notesMatchCounter,
                      activeNotesMatchIndex
                    )}
                  </p>
                ) : (
                  <p className={cx(!unstyled && 'kumi-slides-notes-empty') || undefined}>
                    No speaker notes for this slide.
                  </p>
                )}
              </section>
            ) : null}

            {stageControls.fullscreenOpen ? (
              <SlidesPresentationOverlay
                deck={deck}
                activeIndex={safeSlideIndex}
                title={resource.name}
                imageUrls={imageUrls}
                exitLabel={labels.exitFullscreen}
                unstyled={unstyled}
                onSelectIndex={goToSlide}
                onExit={() => {
                  stageControls.setFullscreenOpen(false)
                }}
              />
            ) : null}
          </>
        )}
      </div>
    </>
  )
}

interface SlidesPresentationOverlayProps {
  readonly deck: ParsedPresentation
  readonly activeIndex: number
  readonly title: string
  readonly imageUrls: ReadonlyMap<string, string>
  readonly exitLabel: string
  readonly unstyled: boolean
  readonly onSelectIndex: (index: number) => void
  readonly onExit: () => void
}

function SlidesPresentationOverlay({
  deck,
  activeIndex,
  title,
  imageUrls,
  exitLabel,
  unstyled,
  onSelectIndex,
  onExit
}: SlidesPresentationOverlayProps): ReactNode {
  const { dir } = useKumi()
  const overlayRef = useRef<HTMLDivElement | null>(null)
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hudVisibleRef = useRef(true)
  const lastWheelRef = useRef(0)
  const [hudVisible, setHudVisible] = useState(true)
  const [canvasWidth, setCanvasWidth] = useState<number | undefined>(undefined)

  const totalSlides = deck.slides.length
  const safeIndex = totalSlides > 0 ? clamp(activeIndex, 0, totalSlides - 1) : 0
  const currentSlide = deck.slides[safeIndex] ?? null
  const canGoPrev = safeIndex > 0
  const canGoNext = safeIndex < totalSlides - 1

  const bumpHud = useCallback(() => {
    if (!hudVisibleRef.current) {
      hudVisibleRef.current = true
      setHudVisible(true)
    }
    if (hudTimerRef.current !== null) {
      clearTimeout(hudTimerRef.current)
    }
    hudTimerRef.current = setTimeout(() => {
      hudTimerRef.current = null
      hudVisibleRef.current = false
      setHudVisible(false)
    }, PRESENTATION_HUD_HIDE_MS)
  }, [])

  const stepSlide = useCallback(
    (delta: number) => {
      if (totalSlides <= 0) return
      onSelectIndex(clamp(safeIndex + delta, 0, totalSlides - 1))
      bumpHud()
    },
    [bumpHud, onSelectIndex, safeIndex, totalSlides]
  )

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    overlayRef.current?.focus({ preventScroll: true })
    bumpHud()
    return () => {
      if (hudTimerRef.current !== null) {
        clearTimeout(hudTimerRef.current)
        hudTimerRef.current = null
      }
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [bumpHud])

  useEffect(() => {
    const node = overlayRef.current
    if (!node) return
    const measure = () => {
      const availW = node.clientWidth - 48
      const availH = node.clientHeight - 48
      if (availW <= 0 || availH <= 0) return
      const next = Math.max(240, Math.floor(Math.min(availW, availH * deck.aspectRatio)))
      setCanvasWidth((prev) => (prev === next ? prev : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => {
      observer.disconnect()
    }
  }, [deck.aspectRatio])

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Tab') {
        const overlay = overlayRef.current
        if (!overlay) return
        const focusables = Array.from(
          overlay.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
        )
        if (focusables.length === 0) {
          event.preventDefault()
          overlay.focus({ preventScroll: true })
          return
        }
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement
        if (event.shiftKey) {
          if (active === first || !overlay.contains(active) || active === overlay) {
            event.preventDefault()
            last?.focus()
          }
        } else if (active === last || !overlay.contains(active)) {
          event.preventDefault()
          first?.focus()
        }
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onExit()
        return
      }
      const effectiveDir = resolveEffectiveDirection(overlayRef.current, dir)
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        event.stopPropagation()
        stepSlide(effectiveDir === 'rtl' ? -1 : 1)
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        event.stopPropagation()
        stepSlide(effectiveDir === 'rtl' ? 1 : -1)
        return
      }
      if (event.key === ' ' || event.key === 'ArrowDown' || event.key === 'PageDown') {
        if (
          event.key === ' ' &&
          event.target instanceof HTMLElement &&
          event.target.closest('button')
        ) {
          return
        }
        event.preventDefault()
        event.stopPropagation()
        stepSlide(1)
        return
      }
      if (event.key === 'ArrowUp' || event.key === 'PageUp') {
        event.preventDefault()
        event.stopPropagation()
        stepSlide(-1)
        return
      }
      if (event.key === 'Home') {
        event.preventDefault()
        event.stopPropagation()
        onSelectIndex(0)
        bumpHud()
        return
      }
      if (event.key === 'End') {
        event.preventDefault()
        event.stopPropagation()
        onSelectIndex(Math.max(0, totalSlides - 1))
        bumpHud()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [bumpHud, dir, onExit, onSelectIndex, stepSlide, totalSlides])

  useEffect(() => {
    const node = overlayRef.current
    if (!node) return
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()
      if (totalSlides <= 1 || Math.abs(event.deltaY) < WHEEL_FLIP_THRESHOLD_PX) return
      const now = Date.now()
      if (now - lastWheelRef.current < WHEEL_FLIP_COOLDOWN_MS) return
      lastWheelRef.current = now
      stepSlide(event.deltaY > 0 ? 1 : -1)
    }
    node.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      node.removeEventListener('wheel', handleWheel)
    }
  }, [stepSlide, totalSlides])

  if (!currentSlide) return null

  return (
    <PortalAdapter unstyled={unstyled}>
      <div
        ref={overlayRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-kumi-scope={unstyled ? undefined : ''}
        data-slot="slides-presentation-overlay"
        className={cx(!unstyled && 'kumi-slides-presentation-overlay') || undefined}
        onPointerMove={bumpHud}
        onClick={(event) => {
          const target = event.target
          if (target instanceof Element && target.closest('button, a') !== null) {
            return
          }
          if (canGoNext) {
            stepSlide(1)
          }
        }}
      >
        <div className={cx(!unstyled && 'kumi-slides-presentation-stage') || undefined}>
          <SlideCanvas
            slide={currentSlide}
            slideWidthPx={deck.slideWidthPx}
            slideHeightPx={deck.slideHeightPx}
            aspectRatio={deck.aspectRatio}
            canvasWidth={canvasWidth}
            imageUrls={imageUrls}
            findQuery=""
            findCaseSensitive={false}
            unstyled={unstyled}
          />
        </div>

        <div
          data-slot="slides-presentation-hud"
          data-visible={hudVisible ? 'true' : 'false'}
          className={cx(!unstyled && 'kumi-slides-presentation-hud') || undefined}
          onClick={(event) => {
            event.stopPropagation()
          }}
        >
          <button
            type="button"
            aria-label="Previous slide in presentation"
            disabled={!canGoPrev}
            className={cx(!unstyled && 'kumi-slides-presentation-hud-btn') || undefined}
            onClick={() => {
              stepSlide(-1)
            }}
          >
            <ChevronLeft size={15} aria-hidden="true" />
          </button>

          <span
            data-slot="slides-presentation-counter"
            className={cx(!unstyled && 'kumi-slides-presentation-counter') || undefined}
          >
            {`${safeIndex + 1} / ${totalSlides}`}
          </span>

          <button
            type="button"
            aria-label="Next slide in presentation"
            disabled={!canGoNext}
            className={cx(!unstyled && 'kumi-slides-presentation-hud-btn') || undefined}
            onClick={() => {
              stepSlide(1)
            }}
          >
            <ChevronRight size={15} aria-hidden="true" />
          </button>

          <span
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-slides-presentation-hud-divider') || undefined}
          />

          <button
            type="button"
            aria-label={exitLabel}
            className={cx(!unstyled && 'kumi-slides-presentation-hud-btn') || undefined}
            onClick={onExit}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </PortalAdapter>
  )
}

interface SlideCanvasProps {
  readonly slide: ParsedSlide
  readonly slideWidthPx: number
  readonly slideHeightPx: number
  readonly aspectRatio: number
  readonly canvasWidth?: number
  readonly imageUrls: ReadonlyMap<string, string>
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly activeMatchIndex?: number
  readonly unstyled: boolean
}

function SlideCanvas({
  slide,
  slideWidthPx,
  slideHeightPx,
  aspectRatio,
  canvasWidth,
  imageUrls,
  findQuery,
  findCaseSensitive,
  activeMatchIndex,
  unstyled
}: SlideCanvasProps): ReactNode {
  const spatial = hasSpatialElements(slide)
  const sizedWidth = canvasWidth !== undefined ? `${canvasWidth}px` : undefined

  if (spatial) {
    return (
      <article
        dir="ltr"
        aria-label={`Slide ${slide.index}: ${slide.title}`}
        data-slot="slides-canvas"
        data-slide-index={slide.index}
        data-spatial=""
        className={cx(!unstyled && 'kumi-slides-canvas') || undefined}
        style={{
          aspectRatio: String(aspectRatio),
          width: sizedWidth
        }}
      >
        <SpatialSlideSurface
          slide={slide}
          slideWidthPx={slideWidthPx}
          slideHeightPx={slideHeightPx}
          imageUrls={imageUrls}
          findQuery={findQuery}
          findCaseSensitive={findCaseSensitive}
          activeMatchIndex={activeMatchIndex}
          explicitWidth={canvasWidth}
          fallbackWidth={canvasWidth ?? 760}
          interactive
          unstyled={unstyled}
        />
      </article>
    )
  }

  const surfaceBg = slide.backgroundColor ?? '#FFFFFF'
  const surfaceInk = getContrastInkColor(surfaceBg, slide.backgroundGradient)
  const matchCounter: MatchCounter = { current: 0 }

  return (
    <article
      dir="ltr"
      aria-label={`Slide ${slide.index}: ${slide.title}`}
      data-slot="slides-canvas"
      data-slide-index={slide.index}
      data-custom-bg=""
      className={cx(!unstyled && 'kumi-slides-canvas') || undefined}
      style={{
        aspectRatio: String(aspectRatio),
        width: sizedWidth,
        backgroundColor: surfaceBg,
        backgroundImage: slide.backgroundGradient,
        color: surfaceInk
      }}
    >
      <div className={cx(!unstyled && 'kumi-slides-canvas-inner') || undefined}>
        {slide.textBoxes.map((box) => (
          <SlideTextBoxView
            key={box.id}
            box={box}
            findQuery={findQuery}
            findCaseSensitive={findCaseSensitive}
            matchCounter={matchCounter}
            activeMatchIndex={activeMatchIndex}
            unstyled={unstyled}
          />
        ))}

        {slide.images.length > 0 ? (
          <div className={cx(!unstyled && 'kumi-slides-images') || undefined}>
            {slide.images.map((img) => {
              const src = imageUrls.get(img.id)
              if (!src) return null
              return (
                <figure key={img.id} className={cx(!unstyled && 'kumi-slides-figure') || undefined}>
                  <img
                    src={src}
                    alt={img.alt ?? img.name}
                    draggable={false}
                    className={cx(!unstyled && 'kumi-slides-image') || undefined}
                  />
                </figure>
              )
            })}
          </div>
        ) : null}

        {slide.tables.map((table) => (
          <div key={table.id} className={cx(!unstyled && 'kumi-slides-table-wrap') || undefined}>
            <table className={cx(!unstyled && 'kumi-slides-table') || undefined}>
              <tbody>
                {table.rows.map((row, rowIdx) => (
                  <tr key={`${table.id}-r-${rowIdx}`}>
                    {row.map((cell, cellIdx) => {
                      const CellTag = rowIdx === 0 ? 'th' : 'td'
                      return (
                        <CellTag key={`${table.id}-r-${rowIdx}-c-${cellIdx}`}>
                          {renderHighlightedText(
                            cell.text,
                            findQuery,
                            findCaseSensitive,
                            unstyled,
                            matchCounter,
                            activeMatchIndex
                          )}
                        </CellTag>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

        {slide.unsupportedElements.length > 0 ? (
          <div
            role="note"
            data-slot="slides-omitted-notice"
            className={cx(!unstyled && 'kumi-slides-notice') || undefined}
          >
            <Info size={14} aria-hidden="true" />
            <span>
              {`Preview omits unsupported elements: ${slide.unsupportedElements.join(', ')}.`}
            </span>
          </div>
        ) : null}
      </div>
    </article>
  )
}

interface SpatialSlideSurfaceProps {
  readonly slide: ParsedSlide
  readonly slideWidthPx: number
  readonly slideHeightPx: number
  readonly imageUrls: ReadonlyMap<string, string>
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly activeMatchIndex?: number
  readonly explicitWidth?: number
  readonly fallbackWidth: number
  readonly interactive: boolean
  readonly unstyled: boolean
}

function SpatialSlideSurface({
  slide,
  slideWidthPx,
  slideHeightPx,
  imageUrls,
  findQuery,
  findCaseSensitive,
  activeMatchIndex,
  explicitWidth,
  fallbackWidth,
  interactive,
  unstyled
}: SpatialSlideSurfaceProps): ReactNode {
  const svgIdPrefix = useId().replace(/:/g, '')
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [measuredWidth, setMeasuredWidth] = useState(fallbackWidth)

  useIsomorphicLayoutEffect(() => {
    if (explicitWidth !== undefined && explicitWidth > 0) {
      return
    }
    const node = viewportRef.current
    if (!node) return
    const sync = () => {
      if (node.clientWidth > 0) {
        setMeasuredWidth((prev) => (prev === node.clientWidth ? prev : node.clientWidth))
      }
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(sync)
    observer.observe(node)
    return () => {
      observer.disconnect()
    }
  }, [explicitWidth])

  const effectiveWidth =
    explicitWidth !== undefined && explicitWidth > 0 ? explicitWidth : measuredWidth
  const scale = slideWidthPx > 0 ? effectiveWidth / slideWidthPx : 1
  const surfaceBg = slide.backgroundColor ?? '#FFFFFF'
  const surfaceInk = getContrastInkColor(surfaceBg, slide.backgroundGradient)
  const bgImgSrc = slide.backgroundImage ? imageUrls.get(slide.backgroundImage.id) : undefined
  const matchCounter: MatchCounter = { current: 0 }

  const boundedTextBoxes = slide.textBoxes.filter((box) => box.bounds !== undefined)
  const unboundedTextBoxes = slide.textBoxes.filter((box) => box.bounds === undefined)
  const boundedImages = slide.images.filter((img) => img.bounds !== undefined)
  const unboundedImages = slide.images.filter((img) => img.bounds === undefined)
  const boundedTables = slide.tables.filter((tbl) => tbl.bounds !== undefined)
  const unboundedTables = slide.tables.filter((tbl) => tbl.bounds === undefined)

  const spatialLayers = buildOrderedSpatialLayers(
    slide.decorations ?? [],
    boundedImages,
    boundedTextBoxes,
    boundedTables
  )

  const hasFallbackFlow =
    unboundedTextBoxes.length > 0 || unboundedImages.length > 0 || unboundedTables.length > 0
  const showOmittedNotice = interactive && slide.unsupportedElements.length > 0

  let maxPositionedBottom = 0
  for (const box of boundedTextBoxes) {
    if (box.bounds) {
      maxPositionedBottom = Math.max(maxPositionedBottom, box.bounds.y + box.bounds.height)
    }
  }
  for (const img of boundedImages) {
    if (img.bounds) {
      maxPositionedBottom = Math.max(maxPositionedBottom, img.bounds.y + img.bounds.height)
    }
  }
  for (const tbl of boundedTables) {
    if (tbl.bounds) {
      maxPositionedBottom = Math.max(maxPositionedBottom, tbl.bounds.y + tbl.bounds.height)
    }
  }
  const fallbackTop =
    maxPositionedBottom > 0
      ? Math.min(maxPositionedBottom + 16, Math.round(slideHeightPx * 0.5))
      : 28

  return (
    <div
      ref={viewportRef}
      dir="ltr"
      data-slot="slides-spatial-viewport"
      className={cx(!unstyled && 'kumi-slides-spatial-viewport') || undefined}
    >
      <div
        data-slot="slides-spatial-surface"
        className={cx(!unstyled && 'kumi-slides-spatial-surface') || undefined}
        style={{
          width: `${slideWidthPx}px`,
          height: `${slideHeightPx}px`,
          transform: `scale(${scale})`,
          backgroundColor: surfaceBg,
          backgroundImage: slide.backgroundGradient,
          color: surfaceInk,
          pointerEvents: interactive ? 'auto' : 'none',
          userSelect: interactive ? 'text' : 'none'
        }}
      >
        {bgImgSrc && slide.backgroundImage ? (
          slide.backgroundImage.mode === 'tile' ? (
            <div
              aria-hidden="true"
              data-slot="slides-bg-image"
              className={cx(!unstyled && 'kumi-slides-bg-tile') || undefined}
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                backgroundImage: `url("${bgImgSrc}")`,
                backgroundRepeat: 'repeat',
                backgroundSize: 'auto'
              }}
            />
          ) : (
            <img
              src={bgImgSrc}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-slot="slides-bg-image"
              className={cx(!unstyled && 'kumi-slides-bg-image') || undefined}
              style={
                unstyled
                  ? {
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      objectFit: 'fill',
                      pointerEvents: 'none',
                      userSelect: 'none'
                    }
                  : undefined
              }
            />
          )
        ) : null}

        {spatialLayers.map((layer, layerIdx) => {
          switch (layer.kind) {
            case 'decoration':
              return (
                <SpatialDecorationView
                  key={layer.item.id}
                  decoration={layer.item}
                  imageUrl={layer.item.imageId ? imageUrls.get(layer.item.imageId) : undefined}
                  svgIdPrefix={`${svgIdPrefix}-d${layerIdx}`}
                  unstyled={unstyled}
                />
              )
            case 'image': {
              const img = layer.item
              if (!img.bounds) return null
              const src = imageUrls.get(img.id)
              if (!src) return null
              const imgTransform = buildElementTransform(img.rotationDeg, img.flipH, img.flipV)
              return (
                <img
                  key={img.id}
                  src={src}
                  alt={img.alt ?? img.name}
                  draggable={false}
                  className={cx(!unstyled && 'kumi-slides-spatial-image') || undefined}
                  style={{
                    position: unstyled ? 'absolute' : undefined,
                    display: unstyled ? 'block' : undefined,
                    left: `${img.bounds.x}px`,
                    top: `${img.bounds.y}px`,
                    width: `${img.bounds.width}px`,
                    height: `${img.bounds.height}px`,
                    transform: imgTransform,
                    transformOrigin: imgTransform ? 'center center' : undefined
                  }}
                />
              )
            }
            case 'textBox': {
              const box = layer.item
              if (!box.bounds) return null
              const hasCustomPaths = Boolean(box.customPaths && box.customPaths.length > 0)
              const boxTransform = buildElementTransform(box.rotationDeg, box.flipH, box.flipV)
              const borderRadius = resolveShapeBorderRadius(box.presetGeometry, box.radiusPx)
              const justifyContent =
                box.verticalAlign === 'middle'
                  ? 'center'
                  : box.verticalAlign === 'bottom'
                    ? 'flex-end'
                    : 'flex-start'
              return (
                <div
                  key={box.id}
                  className={cx(!unstyled && 'kumi-slides-spatial-box') || undefined}
                  style={{
                    position: unstyled ? 'absolute' : undefined,
                    left: `${box.bounds.x}px`,
                    top: `${box.bounds.y}px`,
                    width: `${box.bounds.width}px`,
                    height: `${box.bounds.height}px`,
                    justifyContent,
                    backgroundColor: hasCustomPaths ? undefined : box.fill,
                    backgroundImage: hasCustomPaths ? undefined : box.fillGradient,
                    color:
                      box.fill || box.fillGradient
                        ? getContrastInkColor(box.fill ?? surfaceBg, box.fillGradient)
                        : undefined,
                    border:
                      !hasCustomPaths && box.stroke
                        ? `${box.strokeWidthPx ?? 1}px ${resolveStrokeCssStyle(box.strokeDash)} ${box.stroke}`
                        : undefined,
                    borderRadius: hasCustomPaths ? undefined : borderRadius,
                    transform: boxTransform,
                    transformOrigin: boxTransform ? 'center center' : undefined
                  }}
                >
                  {hasCustomPaths && box.customPaths ? (
                    <CustomPathsSvg
                      paths={box.customPaths}
                      bounds={box.bounds}
                      fill={box.fill}
                      fillGradient={box.fillGradient}
                      stroke={box.stroke}
                      strokeWidthPx={box.strokeWidthPx}
                      strokeDash={box.strokeDash}
                      svgIdPrefix={`${svgIdPrefix}-tb${layerIdx}`}
                      unstyled={unstyled}
                    />
                  ) : null}
                  {box.paragraphs.map((para, idx) => (
                    <p
                      key={`${box.id}-sp-${idx}`}
                      data-bullet={para.bullet ? '' : undefined}
                      className={
                        cx(
                          !unstyled && 'kumi-slides-spatial-paragraph',
                          !unstyled && para.bullet && 'kumi-slides-spatial-paragraph-bullet'
                        ) || undefined
                      }
                      style={{
                        position: hasCustomPaths ? 'relative' : undefined,
                        textAlign: para.align,
                        paddingInlineStart: para.level ? `${para.level * 18}px` : undefined
                      }}
                    >
                      {para.bullet ? (
                        <span
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-slides-bullet-dot') || undefined}
                        >
                          •
                        </span>
                      ) : null}
                      <span>
                        {renderParagraphRuns(
                          para.runs,
                          findQuery,
                          findCaseSensitive,
                          unstyled,
                          matchCounter,
                          activeMatchIndex
                        )}
                      </span>
                    </p>
                  ))}
                </div>
              )
            }
            case 'table': {
              const table = layer.item
              if (!table.bounds) return null
              return (
                <div
                  key={table.id}
                  className={cx(!unstyled && 'kumi-slides-spatial-table-box') || undefined}
                  style={{
                    position: unstyled ? 'absolute' : undefined,
                    left: `${table.bounds.x}px`,
                    top: `${table.bounds.y}px`,
                    width: `${table.bounds.width}px`,
                    height: `${table.bounds.height}px`
                  }}
                >
                  <table className={cx(!unstyled && 'kumi-slides-table') || undefined}>
                    <tbody>
                      {table.rows.map((row, rowIdx) => (
                        <tr key={`${table.id}-r-${rowIdx}`}>
                          {row.map((cell, cellIdx) => {
                            const CellTag = rowIdx === 0 ? 'th' : 'td'
                            return (
                              <CellTag key={`${table.id}-r-${rowIdx}-c-${cellIdx}`}>
                                {renderHighlightedText(
                                  cell.text,
                                  findQuery,
                                  findCaseSensitive,
                                  unstyled,
                                  matchCounter,
                                  activeMatchIndex
                                )}
                              </CellTag>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            }
          }
        })}
        {hasFallbackFlow ? (
          <div
            data-slot="slides-spatial-fallback"
            className={cx(!unstyled && 'kumi-slides-spatial-fallback') || undefined}
            style={{
              top: `${fallbackTop}px`,
              bottom: showOmittedNotice ? '52px' : '20px',
              overflow: interactive ? 'auto' : 'hidden'
            }}
          >
            {unboundedTextBoxes.map((box) => (
              <SlideTextBoxView
                key={box.id}
                box={box}
                findQuery={findQuery}
                findCaseSensitive={findCaseSensitive}
                matchCounter={matchCounter}
                activeMatchIndex={activeMatchIndex}
                unstyled={unstyled}
              />
            ))}
            {unboundedImages.length > 0 ? (
              <div className={cx(!unstyled && 'kumi-slides-images') || undefined}>
                {unboundedImages.map((img) => {
                  const src = imageUrls.get(img.id)
                  if (!src) return null
                  return (
                    <figure
                      key={img.id}
                      className={cx(!unstyled && 'kumi-slides-figure') || undefined}
                    >
                      <img
                        src={src}
                        alt={img.alt ?? img.name}
                        draggable={false}
                        className={cx(!unstyled && 'kumi-slides-image') || undefined}
                      />
                    </figure>
                  )
                })}
              </div>
            ) : null}
            {unboundedTables.map((table) => (
              <div
                key={table.id}
                className={cx(!unstyled && 'kumi-slides-table-wrap') || undefined}
              >
                <table className={cx(!unstyled && 'kumi-slides-table') || undefined}>
                  <tbody>
                    {table.rows.map((row, rowIdx) => (
                      <tr key={`${table.id}-r-${rowIdx}`}>
                        {row.map((cell, cellIdx) => {
                          const CellTag = rowIdx === 0 ? 'th' : 'td'
                          return (
                            <CellTag key={`${table.id}-r-${rowIdx}-c-${cellIdx}`}>
                              {renderHighlightedText(
                                cell.text,
                                findQuery,
                                findCaseSensitive,
                                unstyled,
                                matchCounter,
                                activeMatchIndex
                              )}
                            </CellTag>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        ) : null}
        {showOmittedNotice ? (
          <div
            role="note"
            data-slot="slides-omitted-notice"
            className={
              cx(!unstyled && 'kumi-slides-notice', !unstyled && 'kumi-slides-spatial-notice') ||
              undefined
            }
          >
            <Info size={14} aria-hidden="true" />
            <span>
              {`Preview omits unsupported elements: ${slide.unsupportedElements.join(', ')}.`}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
}

type OrderedSpatialLayer =
  | {
      readonly kind: 'decoration'
      readonly z: number
      readonly order: number
      readonly item: SlideDecoration
    }
  | {
      readonly kind: 'image'
      readonly z: number
      readonly order: number
      readonly item: SlideImage
    }
  | {
      readonly kind: 'textBox'
      readonly z: number
      readonly order: number
      readonly item: SlideTextBox
    }
  | {
      readonly kind: 'table'
      readonly z: number
      readonly order: number
      readonly item: SlideTable
    }

function buildOrderedSpatialLayers(
  decorations: readonly SlideDecoration[],
  images: readonly SlideImage[],
  textBoxes: readonly SlideTextBox[],
  tables: readonly SlideTable[]
): readonly OrderedSpatialLayer[] {
  const layers: OrderedSpatialLayer[] = []
  let hasExplicitZ = false
  let order = 0

  for (const item of decorations) {
    if (item.zOrder !== undefined) hasExplicitZ = true
    layers.push({ kind: 'decoration', z: item.zOrder ?? order, order, item })
    order += 1
  }
  for (const item of images) {
    if (item.zOrder !== undefined) hasExplicitZ = true
    layers.push({ kind: 'image', z: item.zOrder ?? 100_000 + order, order, item })
    order += 1
  }
  for (const item of textBoxes) {
    if (item.zOrder !== undefined) hasExplicitZ = true
    layers.push({ kind: 'textBox', z: item.zOrder ?? 200_000 + order, order, item })
    order += 1
  }
  for (const item of tables) {
    if (item.zOrder !== undefined) hasExplicitZ = true
    layers.push({ kind: 'table', z: item.zOrder ?? 300_000 + order, order, item })
    order += 1
  }

  if (hasExplicitZ) {
    layers.sort((a, b) => (a.z !== b.z ? a.z - b.z : a.order - b.order))
  }
  return layers
}

const PRESET_SVG_POLYGONS: Readonly<Record<string, string>> = {
  triangle: '50,0 100,100 0,100',
  rtTriangle: '0,0 100,100 0,100',
  diamond: '50,0 100,50 50,100 0,50',
  rightArrow: '0,25 65,25 65,0 100,50 65,100 65,75 0,75',
  leftArrow: '100,25 35,25 35,0 0,50 35,100 35,75 100,75',
  upArrow: '50,0 100,35 75,35 75,100 25,100 25,35 0,35',
  downArrow: '25,0 75,0 75,65 100,65 50,100 0,65 25,65',
  pentagon: '50,0 100,38 81,100 19,100 0,38',
  hexagon: '25,0 75,0 100,50 75,100 25,100 0,50',
  chevron: '0,0 75,0 100,50 75,100 0,100 25,50'
}

interface SpatialDecorationViewProps {
  readonly decoration: SlideDecoration
  readonly imageUrl?: string
  readonly svgIdPrefix: string
  readonly unstyled: boolean
}

function SpatialDecorationView({
  decoration,
  imageUrl,
  svgIdPrefix,
  unstyled
}: SpatialDecorationViewProps): ReactNode {
  const { bounds } = decoration
  const transform = buildElementTransform(
    decoration.rotationDeg,
    decoration.flipH,
    decoration.flipV
  )

  if (decoration.customPaths && decoration.customPaths.length > 0) {
    return (
      <div
        aria-hidden="true"
        data-slot="slides-custom-shape"
        className={cx(!unstyled && 'kumi-slides-decoration') || undefined}
        style={{
          position: 'absolute',
          left: `${bounds.x}px`,
          top: `${bounds.y}px`,
          width: `${bounds.width}px`,
          height: `${bounds.height}px`,
          pointerEvents: 'none',
          transform,
          transformOrigin: transform ? 'center center' : undefined
        }}
      >
        <CustomPathsSvg
          paths={decoration.customPaths}
          bounds={bounds}
          fill={decoration.fill}
          fillGradient={decoration.fillGradient}
          imageUrl={imageUrl}
          imageMode={decoration.imageMode}
          stroke={decoration.stroke}
          strokeWidthPx={decoration.strokeWidthPx}
          strokeDash={decoration.strokeDash}
          svgIdPrefix={svgIdPrefix}
          unstyled={unstyled}
        />
      </div>
    )
  }

  const preset = decoration.presetGeometry
  if (preset === 'line' || preset === 'straightConnector1') {
    const strokeW = decoration.strokeWidthPx ?? 1.5
    const minDim = Math.max(strokeW * 2, 6)
    const boxW = Math.max(minDim, bounds.width)
    const boxH = Math.max(minDim, bounds.height)
    const padX = bounds.width < minDim ? (minDim - bounds.width) / 2 : 0
    const padY = bounds.height < minDim ? (minDim - bounds.height) / 2 : 0
    const x1 = padX
    const y1 = padY
    const x2 = padX + bounds.width
    const y2 = padY + bounds.height
    return (
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${boxW} ${boxH}`}
        className={cx(!unstyled && 'kumi-slides-custom-svg') || undefined}
        style={{
          position: 'absolute',
          left: `${bounds.x - padX}px`,
          top: `${bounds.y - padY}px`,
          width: `${boxW}px`,
          height: `${boxH}px`,
          overflow: 'visible',
          pointerEvents: 'none',
          transform,
          transformOrigin: transform ? 'center center' : undefined
        }}
      >
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={decoration.stroke ?? decoration.fill ?? 'currentColor'}
          strokeWidth={strokeW}
          strokeDasharray={resolveSvgDashArray(decoration.strokeDash, strokeW)}
        />
      </svg>
    )
  }

  const polygonPoints =
    preset && Object.hasOwn(PRESET_SVG_POLYGONS, preset) ? PRESET_SVG_POLYGONS[preset] : undefined
  if (polygonPoints) {
    const strokeW = decoration.strokeWidthPx ?? 1
    const scaleFactor = Math.sqrt(
      (100 / Math.max(1, bounds.width)) * (100 / Math.max(1, bounds.height))
    )
    const scaledStroke = strokeW * scaleFactor
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className={cx(!unstyled && 'kumi-slides-custom-svg') || undefined}
        style={{
          position: 'absolute',
          left: `${bounds.x}px`,
          top: `${bounds.y}px`,
          width: `${bounds.width}px`,
          height: `${bounds.height}px`,
          overflow: 'visible',
          pointerEvents: 'none',
          transform,
          transformOrigin: transform ? 'center center' : undefined
        }}
      >
        <polygon
          points={polygonPoints}
          fill={decoration.fill ?? 'none'}
          stroke={decoration.stroke}
          strokeWidth={decoration.stroke ? scaledStroke : undefined}
          strokeDasharray={
            decoration.stroke ? resolveSvgDashArray(decoration.strokeDash, scaledStroke) : undefined
          }
        />
      </svg>
    )
  }

  const borderRadius = resolveShapeBorderRadius(preset, decoration.radiusPx)
  const tileBg =
    imageUrl && decoration.imageMode === 'tile' ? `url("${imageUrl}")` : decoration.fillGradient

  return (
    <div
      aria-hidden="true"
      className={cx(!unstyled && 'kumi-slides-decoration') || undefined}
      style={{
        position: 'absolute',
        left: `${bounds.x}px`,
        top: `${bounds.y}px`,
        width: `${bounds.width}px`,
        height: `${bounds.height}px`,
        boxSizing: 'border-box',
        backgroundColor: decoration.fill,
        backgroundImage: tileBg,
        backgroundRepeat: imageUrl && decoration.imageMode === 'tile' ? 'repeat' : undefined,
        border: decoration.stroke
          ? `${decoration.strokeWidthPx ?? 1}px ${resolveStrokeCssStyle(decoration.strokeDash)} ${decoration.stroke}`
          : undefined,
        borderRadius,
        overflow: imageUrl ? 'hidden' : undefined,
        pointerEvents: 'none',
        transform,
        transformOrigin: transform ? 'center center' : undefined
      }}
    >
      {imageUrl && decoration.imageMode !== 'tile' ? (
        <img
          src={imageUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'fill',
            display: 'block'
          }}
        />
      ) : null}
    </div>
  )
}

interface CustomPathsSvgProps {
  readonly paths: readonly SlideCustomPath[]
  readonly bounds: SlideBounds
  readonly fill?: string
  readonly fillGradient?: string
  readonly imageUrl?: string
  readonly imageMode?: 'stretch' | 'tile'
  readonly stroke?: string
  readonly strokeWidthPx?: number
  readonly strokeDash?: 'solid' | 'dash' | 'dot'
  readonly svgIdPrefix: string
  readonly unstyled: boolean
}

function CustomPathsSvg({
  paths,
  bounds,
  fill,
  fillGradient,
  imageUrl,
  stroke,
  strokeWidthPx,
  strokeDash,
  svgIdPrefix,
  unstyled
}: CustomPathsSvgProps): ReactNode {
  const parsedGradient = fillGradient ? parseCssGradientForSvg(fillGradient) : null

  return (
    <>
      {paths.map((pathItem, idx) => {
        const w = Math.max(1, pathItem.width)
        const h = Math.max(1, pathItem.height)
        const paintId = `${svgIdPrefix}-p${idx}`
        const strokeScale = Math.sqrt(
          (w / Math.max(1, bounds.width)) * (h / Math.max(1, bounds.height))
        )
        const scaledStrokeWidth = (strokeWidthPx ?? 1) * strokeScale
        const hasStroke = Boolean(stroke && pathItem.stroke !== false)

        let pathFill = 'none'
        let defsNode: ReactNode = null

        if (pathItem.fillMode !== 'none') {
          if (imageUrl) {
            pathFill = `url(#${paintId})`
            defsNode = (
              <defs>
                <pattern id={paintId} patternUnits="userSpaceOnUse" width={w} height={h}>
                  <image href={imageUrl} width={w} height={h} preserveAspectRatio="none" />
                </pattern>
              </defs>
            )
          } else if (parsedGradient) {
            pathFill = `url(#${paintId})`
            defsNode = (
              <defs>
                {parsedGradient.radial ? (
                  <radialGradient id={paintId} cx="50%" cy="50%" r="50%">
                    {parsedGradient.stops.map((stop, sIdx) => (
                      <stop key={sIdx} offset={`${stop.offset}%`} stopColor={stop.color} />
                    ))}
                  </radialGradient>
                ) : (
                  <linearGradient
                    id={paintId}
                    x1={parsedGradient.x1}
                    y1={parsedGradient.y1}
                    x2={parsedGradient.x2}
                    y2={parsedGradient.y2}
                  >
                    {parsedGradient.stops.map((stop, sIdx) => (
                      <stop key={sIdx} offset={`${stop.offset}%`} stopColor={stop.color} />
                    ))}
                  </linearGradient>
                )}
              </defs>
            )
          } else if (fill) {
            pathFill = fill
          }
        }

        return (
          <svg
            key={paintId}
            aria-hidden="true"
            viewBox={`0 0 ${w} ${h}`}
            preserveAspectRatio="none"
            className={cx(!unstyled && 'kumi-slides-custom-svg') || undefined}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              overflow: 'visible',
              display: 'block',
              pointerEvents: 'none'
            }}
          >
            {defsNode}
            <path
              d={pathItem.d}
              fill={pathFill}
              stroke={hasStroke ? stroke : undefined}
              strokeWidth={hasStroke ? scaledStrokeWidth : undefined}
              strokeDasharray={
                hasStroke ? resolveSvgDashArray(strokeDash, scaledStrokeWidth) : undefined
              }
            />
          </svg>
        )
      })}
    </>
  )
}

interface ParsedSvgGradient {
  readonly radial: boolean
  readonly x1: string
  readonly y1: string
  readonly x2: string
  readonly y2: string
  readonly stops: readonly { readonly color: string; readonly offset: number }[]
}

const LINEAR_GRAD_RE = /^linear-gradient\(\s*([+-]?\d*\.?\d+)deg\s*,\s*(.+)\)$/i
const RADIAL_GRAD_RE = /^radial-gradient\(\s*circle\s*,\s*(.+)\)$/i
const GRAD_STOP_RE = /(#[0-9a-fA-F]{6}|rgba?\([^)]+\))\s+([+-]?\d*\.?\d+)%/g

function parseCssGradientForSvg(css: string): ParsedSvgGradient | null {
  const trimmed = css.trim()
  const radMatch = RADIAL_GRAD_RE.exec(trimmed)
  const linMatch = LINEAR_GRAD_RE.exec(trimmed)
  const stopStr = radMatch?.[1] ?? linMatch?.[2]
  if (!stopStr) return null

  const stops: Array<{ readonly color: string; readonly offset: number }> = []
  GRAD_STOP_RE.lastIndex = 0
  let match: RegExpExecArray | null = null
  while ((match = GRAD_STOP_RE.exec(stopStr)) !== null) {
    const color = match[1]
    const offset = Number.parseFloat(match[2] ?? '0')
    if (color && Number.isFinite(offset)) {
      stops.push({ color, offset })
    }
  }
  if (stops.length === 0) return null

  if (radMatch) {
    return { radial: true, x1: '0%', y1: '0%', x2: '100%', y2: '100%', stops }
  }

  const deg = Number.parseFloat(linMatch?.[1] ?? '180')
  const rad = ((deg - 90) * Math.PI) / 180
  const dx = Math.cos(rad)
  const dy = Math.sin(rad)
  const x1 = `${Math.round((50 - dx * 50) * 10) / 10}%`
  const y1 = `${Math.round((50 - dy * 50) * 10) / 10}%`
  const x2 = `${Math.round((50 + dx * 50) * 10) / 10}%`
  const y2 = `${Math.round((50 + dy * 50) * 10) / 10}%`
  return { radial: false, x1, y1, x2, y2, stops }
}

function buildElementTransform(
  rotationDeg?: number,
  flipH?: boolean,
  flipV?: boolean
): string | undefined {
  const parts: string[] = []
  if (rotationDeg && rotationDeg !== 0) {
    parts.push(`rotate(${rotationDeg}deg)`)
  }
  if (flipH) {
    parts.push('scaleX(-1)')
  }
  if (flipV) {
    parts.push('scaleY(-1)')
  }
  return parts.length > 0 ? parts.join(' ') : undefined
}

function resolveShapeBorderRadius(preset?: string, radiusPx?: number): string | undefined {
  if (preset === 'ellipse') return '50%'
  return radiusPx !== undefined ? `${radiusPx}px` : undefined
}

function resolveStrokeCssStyle(dash?: 'solid' | 'dash' | 'dot'): string {
  if (dash === 'dash') return 'dashed'
  if (dash === 'dot') return 'dotted'
  return 'solid'
}

function resolveSvgDashArray(
  dash: 'solid' | 'dash' | 'dot' | undefined,
  strokeWidth: number
): string | undefined {
  if (dash === 'dash') return `${strokeWidth * 4} ${strokeWidth * 2.5}`
  if (dash === 'dot') return `${strokeWidth * 1.5} ${strokeWidth * 2}`
  return undefined
}

function hasSpatialElements(slide: ParsedSlide): boolean {
  return (
    slide.backgroundImage !== undefined ||
    slide.backgroundGradient !== undefined ||
    slide.textBoxes.some((box) => box.bounds !== undefined) ||
    slide.images.some((img) => img.bounds !== undefined) ||
    slide.tables.some((tbl) => tbl.bounds !== undefined) ||
    Boolean(slide.decorations && slide.decorations.length > 0)
  )
}

function getSlidesWorkerSrcKey(workerSrc: SlidesViewerOptions['workerSrc']): string {
  if (workerSrc === undefined || workerSrc === null) return 'none'
  if (typeof workerSrc === 'function') return 'factory'
  return `url:${workerSrc}`
}

function srgbChannelToLinear(channel: number): number {
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

const COLOR_HEX_RE = /#([0-9a-fA-F]{6})/
const COLOR_RGBA_RE =
  /rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([0-9]*\.?[0-9]+))?\s*\)/i

function getContrastInkColor(backgroundColor: string, backgroundGradient?: string): string {
  const sample = backgroundGradient ?? backgroundColor
  const rgb = parseRgbChannelsForContrast(sample) ?? parseRgbChannelsForContrast(backgroundColor)
  if (!rgb) {
    return LIGHT_SURFACE_INK
  }
  const luminance =
    0.2126 * srgbChannelToLinear(rgb.r) +
    0.7152 * srgbChannelToLinear(rgb.g) +
    0.0722 * srgbChannelToLinear(rgb.b)
  return luminance < 0.4 ? DARK_SURFACE_INK : LIGHT_SURFACE_INK
}

function parseRgbChannelsForContrast(
  raw: string
): { readonly r: number; readonly g: number; readonly b: number } | null {
  const rgbaMatch = COLOR_RGBA_RE.exec(raw)
  if (rgbaMatch) {
    const r = Number.parseInt(rgbaMatch[1] ?? '255', 10) / 255
    const g = Number.parseInt(rgbaMatch[2] ?? '255', 10) / 255
    const b = Number.parseInt(rgbaMatch[3] ?? '255', 10) / 255
    const a = rgbaMatch[4] !== undefined ? Number.parseFloat(rgbaMatch[4]) : 1
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a)) {
      return null
    }
    const alpha = Math.min(1, Math.max(0, a))
    return {
      r: r * alpha + (1 - alpha),
      g: g * alpha + (1 - alpha),
      b: b * alpha + (1 - alpha)
    }
  }
  const hexMatch = COLOR_HEX_RE.exec(raw)
  if (hexMatch?.[1]) {
    const hex = hexMatch[1]
    return {
      r: Number.parseInt(hex.slice(0, 2), 16) / 255,
      g: Number.parseInt(hex.slice(2, 4), 16) / 255,
      b: Number.parseInt(hex.slice(4, 6), 16) / 255
    }
  }
  return null
}

interface SlideTextBoxViewProps {
  readonly box: SlideTextBox
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly matchCounter?: MatchCounter
  readonly activeMatchIndex?: number
  readonly unstyled: boolean
}

function SlideTextBoxView({
  box,
  findQuery,
  findCaseSensitive,
  matchCounter,
  activeMatchIndex,
  unstyled
}: SlideTextBoxViewProps): ReactNode {
  if (box.kind === 'title') {
    return (
      <div className={cx(!unstyled && 'kumi-slides-textbox-title') || undefined}>
        {box.paragraphs.map((para, idx) => (
          <h2
            key={`${box.id}-p-${idx}`}
            className={cx(!unstyled && 'kumi-slides-title') || undefined}
          >
            {renderParagraphRuns(
              para.runs,
              findQuery,
              findCaseSensitive,
              unstyled,
              matchCounter,
              activeMatchIndex
            )}
          </h2>
        ))}
      </div>
    )
  }

  if (box.kind === 'subtitle') {
    return (
      <div className={cx(!unstyled && 'kumi-slides-textbox-subtitle') || undefined}>
        {box.paragraphs.map((para, idx) => (
          <h3
            key={`${box.id}-p-${idx}`}
            className={cx(!unstyled && 'kumi-slides-subtitle') || undefined}
          >
            {renderParagraphRuns(
              para.runs,
              findQuery,
              findCaseSensitive,
              unstyled,
              matchCounter,
              activeMatchIndex
            )}
          </h3>
        ))}
      </div>
    )
  }

  return (
    <div className={cx(!unstyled && 'kumi-slides-textbox-body') || undefined}>
      {box.paragraphs.map((para, idx) => (
        <p
          key={`${box.id}-p-${idx}`}
          data-bullet={para.bullet ? '' : undefined}
          className={
            cx(
              !unstyled && 'kumi-slides-paragraph',
              !unstyled && para.bullet && 'kumi-slides-paragraph-bullet'
            ) || undefined
          }
          style={para.level ? { paddingInlineStart: `${para.level * 18}px` } : undefined}
        >
          {para.bullet ? (
            <span
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-slides-bullet-dot') || undefined}
            >
              •
            </span>
          ) : null}
          <span>
            {renderParagraphRuns(
              para.runs,
              findQuery,
              findCaseSensitive,
              unstyled,
              matchCounter,
              activeMatchIndex
            )}
          </span>
        </p>
      ))}
    </div>
  )
}

const EMPTY_URL_MAP: ReadonlyMap<string, string> = new Map()
const EMPTY_HITS: readonly SlideFindHit[] = []
const EMPTY_THUMBNAILS: readonly ViewerThumbnailItem[] = []

function parseSlidesInWorker(
  bytes: Uint8Array,
  workerSrc: string | (() => Worker),
  options: {
    readonly maxUncompressedBytes?: number
    readonly maxCompressionRatio?: number
    readonly maxEntryCount?: number
  },
  signal: AbortSignal,
  registerWorker: (worker: Worker | null) => void
): Promise<ParsedPresentation> {
  return new Promise<ParsedPresentation>((resolve, reject) => {
    if (signal.aborted) {
      const err = new Error('PPTX parsing was aborted.')
      err.name = 'AbortError'
      reject(err)
      return
    }

    let worker: Worker
    try {
      if (typeof workerSrc === 'function') {
        worker = workerSrc()
      } else {
        const trimmed = workerSrc.trim()
        if (trimmed.length === 0 || UNSAFE_WORKER_SCHEME_RE.test(trimmed)) {
          throw new Error(
            `Invalid slides "workerSrc" scheme ("${trimmed}"): provide a local worker URL or "() => Worker" factory.`
          )
        }
        worker = new Worker(trimmed, { type: 'module' })
      }
    } catch (err: unknown) {
      // Why: Convert Worker construction failures (e.g. invalid URL or CSP block) into rejected promise for error state.
      reject(err instanceof Error ? err : new Error(String(err)))
      return
    }

    registerWorker(worker)
    const requestId = nextSlidesWorkerRequestId
    nextSlidesWorkerRequestId += 1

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
      const err = new Error('PPTX parsing was aborted.')
      err.name = 'AbortError'
      reject(err)
    }

    const onMessage = (event: MessageEvent<SlidesWorkerResponse>) => {
      const data = event.data
      if (!data || data.id !== requestId) {
        return
      }
      cleanup()
      if (data.type === 'result') {
        resolve(data.deck)
      } else {
        reject(new Error(data.message))
      }
    }

    const onError = (event: ErrorEvent) => {
      cleanup()
      reject(new Error(event.message || 'Slides parser Web Worker failed.'))
    }

    const onMessageError = () => {
      cleanup()
      reject(new Error('Slides parser Web Worker message deserialization failed.'))
    }

    signal.addEventListener('abort', onAbort, { once: true })
    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', onError)
    worker.addEventListener('messageerror', onMessageError)

    // Always copy binary buffer before transferring so caller's ArrayBuffer is never neutered.
    const bufferCopy = copyToArrayBuffer(bytes)
    const request: SlidesWorkerRequest = {
      id: requestId,
      type: 'parse',
      buffer: bufferCopy,
      options
    }
    worker.postMessage(request, [bufferCopy])
  })
}

function collectSlideFindHits(
  slides: readonly ParsedSlide[],
  query: string,
  caseSensitive: boolean
): readonly SlideFindHit[] {
  if (query.length === 0) {
    return EMPTY_HITS
  }
  const needle = caseSensitive ? query : query.toLowerCase()
  const hits: SlideFindHit[] = []

  const pushTextHits = (
    text: string,
    slideIndex: number,
    inNotes: boolean,
    counter: MatchCounter
  ) => {
    if (text.length === 0) return
    const haystack = caseSensitive ? text : text.toLowerCase()
    let pos = 0
    while (pos <= haystack.length - needle.length) {
      const idx = haystack.indexOf(needle, pos)
      if (idx === -1) break
      hits.push({ slideIndex, localIndex: counter.current, inNotes })
      counter.current += 1
      pos = idx + needle.length
    }
  }

  const pushTextBoxHits = (box: SlideTextBox, slideIndex: number, counter: MatchCounter) => {
    for (const para of box.paragraphs) {
      for (const run of para.runs) {
        if (run.text === '\n') continue
        pushTextHits(run.text, slideIndex, false, counter)
      }
    }
  }

  const pushTableHits = (table: SlideTable, slideIndex: number, counter: MatchCounter) => {
    for (const row of table.rows) {
      for (const cell of row) {
        pushTextHits(cell.text, slideIndex, false, counter)
      }
    }
  }

  for (let slideIndex = 0; slideIndex < slides.length; slideIndex += 1) {
    const slide = slides[slideIndex]
    if (!slide) continue
    const canvasCounter: MatchCounter = { current: 0 }
    if (hasSpatialElements(slide)) {
      const boundedTextBoxes = slide.textBoxes.filter((box) => box.bounds !== undefined)
      const unboundedTextBoxes = slide.textBoxes.filter((box) => box.bounds === undefined)
      const boundedImages = slide.images.filter((img) => img.bounds !== undefined)
      const boundedTables = slide.tables.filter((tbl) => tbl.bounds !== undefined)
      const unboundedTables = slide.tables.filter((tbl) => tbl.bounds === undefined)
      const layers = buildOrderedSpatialLayers(
        slide.decorations ?? [],
        boundedImages,
        boundedTextBoxes,
        boundedTables
      )
      for (const layer of layers) {
        if (layer.kind === 'textBox') {
          pushTextBoxHits(layer.item, slideIndex, canvasCounter)
        } else if (layer.kind === 'table') {
          pushTableHits(layer.item, slideIndex, canvasCounter)
        }
      }
      for (const box of unboundedTextBoxes) {
        pushTextBoxHits(box, slideIndex, canvasCounter)
      }
      for (const table of unboundedTables) {
        pushTableHits(table, slideIndex, canvasCounter)
      }
    } else {
      for (const box of slide.textBoxes) {
        pushTextBoxHits(box, slideIndex, canvasCounter)
      }
      for (const table of slide.tables) {
        pushTableHits(table, slideIndex, canvasCounter)
      }
    }

    if (slide.notes.length > 0) {
      const notesCounter: MatchCounter = { current: 0 }
      pushTextHits(slide.notes, slideIndex, true, notesCounter)
    }
  }
  return hits
}

function renderParagraphRuns(
  runs: readonly {
    readonly text: string
    readonly bold?: boolean
    readonly italic?: boolean
    readonly underline?: boolean
    readonly color?: string
    readonly fontSizePx?: number
  }[],
  findQuery: string,
  caseSensitive: boolean,
  unstyled: boolean,
  matchCounter?: MatchCounter,
  activeMatchIndex?: number
): ReactNode {
  return runs.map((run, idx) => {
    if (run.text === '\n') {
      return <br key={`br-${idx}`} />
    }
    const content = renderHighlightedText(
      run.text,
      findQuery,
      caseSensitive,
      unstyled,
      matchCounter,
      activeMatchIndex
    )
    const style =
      run.bold || run.italic || run.underline || run.color || run.fontSizePx
        ? {
            fontWeight: run.bold ? 600 : undefined,
            fontStyle: run.italic ? 'italic' : undefined,
            textDecoration: run.underline ? 'underline' : undefined,
            color: run.color,
            fontSize: run.fontSizePx ? `${run.fontSizePx}px` : undefined
          }
        : undefined
    return (
      <span key={`run-${idx}`} style={style}>
        {content}
      </span>
    )
  })
}

function renderHighlightedText(
  text: string,
  query: string,
  caseSensitive: boolean,
  unstyled: boolean,
  matchCounter?: MatchCounter,
  activeMatchIndex?: number
): ReactNode {
  if (query.length === 0 || text.length === 0) {
    return text
  }
  const haystack = caseSensitive ? text : text.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  const parts: ReactNode[] = []
  let pos = 0
  let matchIdx = 0

  while (pos < text.length) {
    const idx = haystack.indexOf(needle, pos)
    if (idx === -1) {
      parts.push(text.slice(pos))
      break
    }
    if (idx > pos) {
      parts.push(text.slice(pos, idx))
    }
    const globalLocalIdx = matchCounter ? matchCounter.current : -1
    if (matchCounter) {
      matchCounter.current += 1
    }
    const isActive = activeMatchIndex !== undefined && globalLocalIdx === activeMatchIndex
    parts.push(
      <mark
        key={`m-${matchIdx}`}
        data-active={isActive ? '' : undefined}
        className={cx(!unstyled && 'kumi-slides-highlight') || undefined}
      >
        {text.slice(idx, idx + query.length)}
      </mark>
    )
    matchIdx += 1
    pos = idx + query.length
  }

  return parts.length > 0 ? parts : text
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

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}
