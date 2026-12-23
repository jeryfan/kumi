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
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import { PortalAdapter } from '../../adapters/index.js'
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
}

const WHEEL_FLIP_THRESHOLD_PX = 24
const WHEEL_FLIP_COOLDOWN_MS = 220
const PRESENTATION_HUD_HIDE_MS = 2500
const LIGHT_SURFACE_INK = '#181a1f'
const DARK_SURFACE_INK = '#f8fafc'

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
        for (const slide of deck.slides) {
          for (const img of slide.images) {
            const blob = new Blob([copyToArrayBuffer(img.bytes)], { type: img.mimeType })
            const url = URL.createObjectURL(blob)
            createdUrls.push(url)
            urlsMap.set(img.id, url)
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

  const handleNextMatch = useCallback(() => {
    if (findHits.length === 0) return
    const nextIdx = (clampedMatchIdx + 1) % findHits.length
    setActiveMatchIdx(nextIdx)
    const hit = findHits[nextIdx]
    if (hit) {
      setSlideIndex(hit.slideIndex)
      setGridView(false)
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
  useEffect(() => {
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
      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
          event.preventDefault()
          goNext()
          break
        case 'ArrowLeft':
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
    [goNext, goPrevious, goToSlide, notesOpen, stageControls.fullscreenOpen, totalSlides]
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
                  fitMode={stageControls.fitMode}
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
                    unstyled={unstyled}
                  />
                </ZoomableStage>
              </div>
            )}

            {notesOpen ? (
              <section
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
                      unstyled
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
  const overlayRef = useRef<HTMLDivElement | null>(null)
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastWheelRef = useRef(0)
  const [hudVisible, setHudVisible] = useState(true)
  const [canvasWidth, setCanvasWidth] = useState<number | undefined>(undefined)

  const totalSlides = deck.slides.length
  const safeIndex = totalSlides > 0 ? clamp(activeIndex, 0, totalSlides - 1) : 0
  const currentSlide = deck.slides[safeIndex] ?? null
  const canGoPrev = safeIndex > 0
  const canGoNext = safeIndex < totalSlides - 1

  const bumpHud = useCallback(() => {
    setHudVisible(true)
    if (hudTimerRef.current !== null) {
      clearTimeout(hudTimerRef.current)
    }
    hudTimerRef.current = setTimeout(() => {
      hudTimerRef.current = null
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
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onExit()
        return
      }
      if (
        event.key === ' ' ||
        event.key === 'ArrowRight' ||
        event.key === 'ArrowDown' ||
        event.key === 'PageDown'
      ) {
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
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp' || event.key === 'PageUp') {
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
  }, [bumpHud, onExit, onSelectIndex, stepSlide, totalSlides])

  useEffect(() => {
    const node = overlayRef.current
    if (!node || totalSlides <= 1) return
    const handleWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < WHEEL_FLIP_THRESHOLD_PX) return
      event.preventDefault()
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
          fallbackWidth={canvasWidth ?? 760}
          interactive
          unstyled={unstyled}
        />
      </article>
    )
  }

  return (
    <article
      dir="ltr"
      aria-label={`Slide ${slide.index}: ${slide.title}`}
      data-slot="slides-canvas"
      data-slide-index={slide.index}
      className={cx(!unstyled && 'kumi-slides-canvas') || undefined}
      style={{
        aspectRatio: String(aspectRatio),
        width: sizedWidth,
        backgroundColor: slide.backgroundColor
      }}
    >
      <div className={cx(!unstyled && 'kumi-slides-canvas-inner') || undefined}>
        {slide.textBoxes.map((box) => (
          <SlideTextBoxView
            key={box.id}
            box={box}
            findQuery={findQuery}
            findCaseSensitive={findCaseSensitive}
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
                          {renderHighlightedText(cell.text, findQuery, findCaseSensitive, unstyled)}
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
  fallbackWidth,
  interactive,
  unstyled
}: SpatialSlideSurfaceProps): ReactNode {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [measuredWidth, setMeasuredWidth] = useState(fallbackWidth)

  useEffect(() => {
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
  }, [])

  const scale = slideWidthPx > 0 ? measuredWidth / slideWidthPx : 1
  const surfaceBg = slide.backgroundColor ?? '#FFFFFF'
  const surfaceInk = getContrastInkColor(surfaceBg)

  const boundedTextBoxes = slide.textBoxes.filter((box) => box.bounds !== undefined)
  const unboundedTextBoxes = slide.textBoxes.filter((box) => box.bounds === undefined)
  const boundedImages = slide.images.filter((img) => img.bounds !== undefined)
  const unboundedImages = slide.images.filter((img) => img.bounds === undefined)
  const boundedTables = slide.tables.filter((tbl) => tbl.bounds !== undefined)
  const unboundedTables = slide.tables.filter((tbl) => tbl.bounds === undefined)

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
          color: surfaceInk,
          pointerEvents: interactive ? 'auto' : 'none',
          userSelect: interactive ? 'text' : 'none'
        }}
      >
        {slide.decorations?.map((dec) => (
          <div
            key={dec.id}
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: `${dec.bounds.x}px`,
              top: `${dec.bounds.y}px`,
              width: `${dec.bounds.width}px`,
              height: `${dec.bounds.height}px`,
              backgroundColor: dec.fill,
              border: dec.stroke ? `1px solid ${dec.stroke}` : undefined,
              borderRadius: dec.radiusPx !== undefined ? `${dec.radiusPx}px` : undefined
            }}
          />
        ))}
        {boundedImages.map((img) => {
          if (!img.bounds) return null
          const src = imageUrls.get(img.id)
          if (!src) return null
          return (
            <img
              key={img.id}
              src={src}
              alt={img.alt ?? img.name}
              draggable={false}
              className={cx(!unstyled && 'kumi-slides-spatial-image') || undefined}
              style={{
                left: `${img.bounds.x}px`,
                top: `${img.bounds.y}px`,
                width: `${img.bounds.width}px`,
                height: `${img.bounds.height}px`
              }}
            />
          )
        })}
        {boundedTextBoxes.map((box) => {
          if (!box.bounds) return null
          return (
            <div
              key={box.id}
              className={cx(!unstyled && 'kumi-slides-spatial-box') || undefined}
              style={{
                left: `${box.bounds.x}px`,
                top: `${box.bounds.y}px`,
                width: `${box.bounds.width}px`,
                height: `${box.bounds.height}px`,
                backgroundColor: box.fill,
                color: box.fill ? getContrastInkColor(box.fill) : undefined,
                border: box.stroke ? `1px solid ${box.stroke}` : undefined,
                borderRadius: box.radiusPx !== undefined ? `${box.radiusPx}px` : undefined
              }}
            >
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
                    {renderParagraphRuns(para.runs, findQuery, findCaseSensitive, unstyled)}
                  </span>
                </p>
              ))}
            </div>
          )
        })}
        {boundedTables.map((table) => {
          if (!table.bounds) return null
          return (
            <div
              key={table.id}
              className={cx(!unstyled && 'kumi-slides-spatial-table-box') || undefined}
              style={{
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
                              unstyled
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
                                unstyled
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

function hasSpatialElements(slide: ParsedSlide): boolean {
  return (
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

function getContrastInkColor(backgroundColor: string): string {
  const hex = backgroundColor.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
    return LIGHT_SURFACE_INK
  }
  const r = Number.parseInt(hex.slice(0, 2), 16) / 255
  const g = Number.parseInt(hex.slice(2, 4), 16) / 255
  const b = Number.parseInt(hex.slice(4, 6), 16) / 255
  const luminance =
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  return luminance < 0.4 ? DARK_SURFACE_INK : LIGHT_SURFACE_INK
}

interface SlideTextBoxViewProps {
  readonly box: SlideTextBox
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly unstyled: boolean
}

function SlideTextBoxView({
  box,
  findQuery,
  findCaseSensitive,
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
            {renderParagraphRuns(para.runs, findQuery, findCaseSensitive, unstyled)}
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
            {renderParagraphRuns(para.runs, findQuery, findCaseSensitive, unstyled)}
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
          <span>{renderParagraphRuns(para.runs, findQuery, findCaseSensitive, unstyled)}</span>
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
      worker =
        typeof workerSrc === 'function' ? workerSrc() : new Worker(workerSrc, { type: 'module' })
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

  for (let slideIndex = 0; slideIndex < slides.length; slideIndex += 1) {
    const slide = slides[slideIndex]
    if (!slide) continue
    const haystack = caseSensitive ? slide.plainText : slide.plainText.toLowerCase()
    let pos = 0
    let localIndex = 0
    while (pos <= haystack.length - needle.length) {
      const idx = haystack.indexOf(needle, pos)
      if (idx === -1) break
      hits.push({ slideIndex, localIndex })
      localIndex += 1
      pos = idx + needle.length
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
  unstyled: boolean
): ReactNode {
  return runs.map((run, idx) => {
    if (run.text === '\n') {
      return <br key={`br-${idx}`} />
    }
    const content = renderHighlightedText(run.text, findQuery, caseSensitive, unstyled)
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
  unstyled: boolean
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
    parts.push(
      <mark key={`m-${matchIdx}`} className={cx(!unstyled && 'kumi-slides-highlight') || undefined}>
        {text.slice(idx, idx + query.length)}
      </mark>
    )
    matchIdx += 1
    pos = idx + query.length
  }

  return parts.length > 0 ? parts : text
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}
