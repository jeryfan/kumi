// PPTX slide deck viewer with optional Web Worker parsing, safe buffer copying, thumbnail rail, speaker notes, find, and fullscreen mode.
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  LayoutGrid,
  MessageSquareText,
  Presentation
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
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

let nextSlidesWorkerRequestId = 1

/**
 * Standalone PPTX slide deck viewer sharing the full FileViewer chrome, two-stage loading, thumbnails, zoom, find, and fullscreen mode.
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
      render: (ctx) => <SlidesDocument context={ctx} options={options} />
    }
    return createViewerRegistry().use(plugin)
  }, [options, showThumbnails])

  return <FileViewer {...viewerProps} resource={resource} registry={registry} />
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

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    let activeWorker: Worker | null = null
    const createdUrls: string[] = []

    const run = async () => {
      try {
        const bytes = await readSourceAsBytes(resolvedSource, { signal: controller.signal })
        if (!active || controller.signal.aborted) return

        const deck = workerSrc
          ? await parseSlidesInWorker(
              bytes,
              workerSrc,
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
          deck.slides.length > 0 ? clamp(initialSlide - 1, 0, deck.slides.length - 1) : 0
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
  }, [
    initialSlide,
    maxCompressionRatio,
    maxEntryCount,
    maxUncompressedBytes,
    resolvedSource,
    workerSrc
  ])

  const isCurrent = loadState !== null && loadState.source === resolvedSource
  const deck = isCurrent ? loadState.deck : null
  const loadError = isCurrent ? loadState.error : undefined
  const imageUrls = isCurrent ? loadState.imageUrls : EMPTY_URL_MAP

  useViewerStatus(loadError ? 'error' : deck ? 'ready' : 'loading', loadError)

  const totalSlides = deck?.slides.length ?? 0
  const safeSlideIndex = totalSlides > 0 ? clamp(slideIndex, 0, totalSlides - 1) : 0
  const currentSlide = deck?.slides[safeSlideIndex] ?? null

  useEffect(() => {
    if (totalSlides > 0) {
      onSlideChange?.(safeSlideIndex + 1, totalSlides)
    }
  }, [onSlideChange, safeSlideIndex, totalSlides])

  const goToSlide = useCallback(
    (nextIndex: number) => {
      if (totalSlides <= 0) return
      setSlideIndex(clamp(nextIndex, 0, totalSlides - 1))
    },
    [totalSlides]
  )

  const goPrevious = useCallback(() => {
    goToSlide(safeSlideIndex - 1)
  }, [goToSlide, safeSlideIndex])

  const goNext = useCallback(() => {
    goToSlide(safeSlideIndex + 1)
  }, [goToSlide, safeSlideIndex])

  const toolbarActions = useMemo<readonly ViewerToolbarAction[]>(
    () => [
      {
        id: 'slides-prev',
        label: 'Previous slide',
        icon: <ChevronLeft size={15} />,
        disabled: totalSlides <= 1 || safeSlideIndex <= 0,
        onSelect: goPrevious
      },
      {
        id: 'slides-next',
        label: 'Next slide',
        icon: <ChevronRight size={15} />,
        disabled: totalSlides <= 1 || safeSlideIndex >= totalSlides - 1,
        onSelect: goNext
      },
      {
        id: 'slides-toggle-grid',
        label: gridView ? 'Single slide view' : 'Grid view',
        icon: <LayoutGrid size={15} />,
        active: gridView,
        disabled: totalSlides <= 1,
        onSelect: () => {
          setGridView((prev) => !prev)
        }
      },
      {
        id: 'slides-toggle-notes',
        label: notesOpen ? 'Hide speaker notes' : 'Show speaker notes',
        icon: <MessageSquareText size={15} />,
        active: notesOpen,
        disabled: totalSlides === 0,
        onSelect: () => {
          setNotesOpen((prev) => !prev)
        }
      }
    ],
    [goNext, goPrevious, gridView, notesOpen, safeSlideIndex, totalSlides]
  )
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

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (isEditableTarget(event.target) || totalSlides <= 1) {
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
    [goNext, goPrevious, goToSlide, totalSlides]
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
              findQuery=""
              findCaseSensitive={false}
              fallbackWidth={136}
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
        title="Slides"
        countLabel={totalSlides > 0 ? `${safeSlideIndex + 1} / ${totalSlides}` : undefined}
      >
        <ViewerThumbnailRail
          items={thumbnailItems}
          activePage={safeSlideIndex + 1}
          onSelectPage={(pageNumber) => {
            goToSlide(pageNumber - 1)
            setGridView(false)
          }}
          renderThumbnail={renderThumbnailPreview}
          itemHeight={98}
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
                className={cx(!unstyled && 'kumi-slides-stage-wrap') || undefined}
              >
                <ZoomableStage
                  zoom={zoom}
                  onZoomChange={setZoom}
                  fitMode={stageControls.fitMode}
                  fitRequestKey={stageControls.fitRequestKey}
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

            <div
              data-slot="slides-footer"
              className={cx(!unstyled && 'kumi-slides-footer') || undefined}
            >
              <div className={cx(!unstyled && 'kumi-slides-nav') || undefined}>
                <button
                  type="button"
                  aria-label="Previous slide"
                  disabled={safeSlideIndex <= 0}
                  className={cx(!unstyled && 'kumi-slides-nav-btn') || undefined}
                  onClick={goPrevious}
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                  <span>Prev</span>
                </button>
                <span
                  data-slot="slides-counter"
                  className={cx(!unstyled && 'kumi-slides-counter') || undefined}
                >
                  {`Slide ${safeSlideIndex + 1} / ${totalSlides}`}
                </span>
                <button
                  type="button"
                  aria-label="Next slide"
                  disabled={safeSlideIndex >= totalSlides - 1}
                  className={cx(!unstyled && 'kumi-slides-nav-btn') || undefined}
                  onClick={goNext}
                >
                  <span>Next</span>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                aria-expanded={notesOpen}
                className={cx(!unstyled && 'kumi-slides-notes-toggle') || undefined}
                onClick={() => {
                  setNotesOpen((prev) => !prev)
                }}
              >
                <MessageSquareText size={14} aria-hidden="true" />
                <span>{notesOpen ? 'Hide notes' : 'Speaker notes'}</span>
                <ChevronDown
                  size={13}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-slides-notes-chevron') || undefined}
                />
              </button>
            </div>

            {notesOpen ? (
              <section
                aria-label="Speaker notes"
                data-slot="slides-notes"
                className={cx(!unstyled && 'kumi-slides-notes') || undefined}
              >
                <div className={cx(!unstyled && 'kumi-slides-notes-heading') || undefined}>
                  Speaker notes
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

            <LightboxOverlay
              open={stageControls.fullscreenOpen}
              onOpenChange={stageControls.setFullscreenOpen}
              title={`${resource.name} — Slide ${safeSlideIndex + 1} / ${totalSlides}`}
              zoom={zoom}
              onZoomChange={setZoom}
              labels={labels}
              unstyled={unstyled}
            >
              <div
                data-slot="slides-fullscreen"
                className={cx(!unstyled && 'kumi-slides-fullscreen') || undefined}
                onKeyDown={handleKeyDown}
              >
                <SlideCanvas
                  slide={currentSlide}
                  slideWidthPx={deck.slideWidthPx}
                  slideHeightPx={deck.slideHeightPx}
                  aspectRatio={deck.aspectRatio}
                  imageUrls={imageUrls}
                  findQuery={findQuery}
                  findCaseSensitive={findCaseSensitive}
                  unstyled={unstyled}
                />
                {totalSlides > 1 ? (
                  <div className={cx(!unstyled && 'kumi-slides-fullscreen-nav') || undefined}>
                    <button
                      type="button"
                      aria-label="Previous slide in presentation"
                      disabled={safeSlideIndex <= 0}
                      className={cx(!unstyled && 'kumi-slides-nav-btn') || undefined}
                      onClick={goPrevious}
                    >
                      <ChevronLeft size={15} aria-hidden="true" />
                      <span>Prev</span>
                    </button>
                    <span className={cx(!unstyled && 'kumi-slides-counter') || undefined}>
                      {`${safeSlideIndex + 1} / ${totalSlides}`}
                    </span>
                    <button
                      type="button"
                      aria-label="Next slide in presentation"
                      disabled={safeSlideIndex >= totalSlides - 1}
                      className={cx(!unstyled && 'kumi-slides-nav-btn') || undefined}
                      onClick={goNext}
                    >
                      <span>Next</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}
              </div>
            </LightboxOverlay>
          </>
        )}
      </div>
    </>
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

  return (
    <div ref={viewportRef} className={cx(!unstyled && 'kumi-slides-spatial-viewport') || undefined}>
      <div
        className={cx(!unstyled && 'kumi-slides-spatial-surface') || undefined}
        style={{
          width: `${slideWidthPx}px`,
          height: `${slideHeightPx}px`,
          transform: `scale(${scale})`,
          backgroundColor: slide.backgroundColor ?? '#FFFFFF',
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
        {slide.textBoxes.map((box) => {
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
                border: box.stroke ? `1px solid ${box.stroke}` : undefined,
                borderRadius: box.radiusPx !== undefined ? `${box.radiusPx}px` : undefined
              }}
            >
              {box.paragraphs.map((para, idx) => (
                <p
                  key={`${box.id}-sp-${idx}`}
                  className={cx(!unstyled && 'kumi-slides-spatial-paragraph') || undefined}
                  style={{ textAlign: para.align }}
                >
                  {renderParagraphRuns(para.runs, findQuery, findCaseSensitive, unstyled)}
                </p>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function hasSpatialElements(slide: ParsedSlide): boolean {
  return (
    slide.textBoxes.some((box) => box.bounds !== undefined) ||
    Boolean(slide.decorations && slide.decorations.length > 0)
  )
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
