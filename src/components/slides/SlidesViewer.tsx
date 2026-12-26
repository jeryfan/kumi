// PPTX slide deck viewer with optional Web Worker parsing, wheel navigation, thumbnail rail, grid view, speaker notes, find, and cinema presentation mode.
import { LayoutGrid, MessageSquareText, Presentation, X } from 'lucide-react'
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
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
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
  type FileViewerLabels,
  type StandaloneViewerProps,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResource,
  type ViewerThumbnailItem,
  type ViewerToolbarAction
} from '../viewer/index.js'
import { looksLikeSvgBytes, sanitizeSvgMarkup } from '../viewer/svgSanitize.js'
import type { SlidesWorkerRequest, SlidesWorkerResponse } from './handler.js'
import {
  parsePptx,
  type ParsedPresentation,
  type ParsedSlide,
  type SlideTable,
  type SlideTextBox
} from './parser.js'
import {
  buildOrderedSpatialLayers,
  hasSpatialElements,
  renderHighlightedText,
  resolveEffectiveDirection,
  SlideCanvas,
  SpatialSlideSurface,
  type MatchCounter
} from './SlideCanvas.js'
import { SlidesPresentationOverlay } from './SlidesPresentationOverlay.js'

export interface SlidesViewerLabels {
  readonly gridView: string
  readonly singleSlideView: string
  readonly showSpeakerNotes: string
  readonly hideSpeakerNotes: string
  readonly slides: string
  readonly noSlides: string
  readonly emptyPresentation: string
  readonly slideGridOverview: string
  readonly slideLabel: (index: number, title: string) => string
  readonly speakerNotes: string
  readonly closeSpeakerNotes: string
  readonly emptySpeakerNotes: string
  readonly previousPresentationSlide: string
  readonly nextPresentationSlide: string
  readonly unsupportedElementsNotice: (elements: readonly string[]) => string
}

export const DEFAULT_SLIDES_VIEWER_LABELS: SlidesViewerLabels = {
  gridView: 'Grid view',
  singleSlideView: 'Single slide view',
  showSpeakerNotes: 'Show speaker notes',
  hideSpeakerNotes: 'Hide speaker notes',
  slides: 'Slides',
  noSlides: 'No slides',
  emptyPresentation: 'This presentation contains no slides.',
  slideGridOverview: 'Slide grid overview',
  slideLabel: (index, title) => `Slide ${index}: ${title}`,
  speakerNotes: 'Speaker notes',
  closeSpeakerNotes: 'Close speaker notes',
  emptySpeakerNotes: 'No speaker notes for this slide.',
  previousPresentationSlide: 'Previous slide in presentation',
  nextPresentationSlide: 'Next slide in presentation',
  unsupportedElementsNotice: (elements) =>
    `Preview omits unsupported elements: ${elements.join(', ')}.`
}

export interface SlidesViewerOptions {
  /** Optional Web Worker URL or factory for off-main-thread PPTX parsing. Runs directly when omitted. */
  readonly workerSrc?: string | (() => Worker)
  readonly maxUncompressedBytes?: number
  readonly maxCompressionRatio?: number
  readonly maxEntryCount?: number
  /** Controlled 1-based active slide number. Pair with `onSlideChange` for controlled navigation. */
  readonly slide?: number
  /** Initial 1-based slide number in uncontrolled mode (defaults to 1). */
  readonly defaultSlide?: number
  /** Fired whenever the active 1-based slide number or total slide count changes. */
  readonly onSlideChange?: (index: number, total: number) => void
  /** Whether to show the slide thumbnail sidebar rail (defaults to true). */
  readonly showThumbnails?: boolean
  /** Controlled expanded state of the speaker notes panel. Pair with `onNotesOpenChange`. */
  readonly notesOpen?: boolean
  /** Whether the speaker notes panel starts expanded when notes exist in uncontrolled mode (defaults to false). */
  readonly defaultNotesOpen?: boolean
  /** Fired whenever the speaker notes panel open state changes. */
  readonly onNotesOpenChange?: (open: boolean) => void
  /** Optional label overrides for Slides-specific toolbar, grid, speaker notes, and presentation text. */
  readonly labels?: Partial<SlidesViewerLabels>
}

export interface SlidesViewerProps
  extends Omit<StandaloneViewerProps, 'labels'>, Omit<SlidesViewerOptions, 'labels'> {
  readonly labels?: Partial<FileViewerLabels & SlidesViewerLabels>
}

export interface SlidesDocumentProps {
  readonly context: ViewerRenderContext
  readonly options?: SlidesViewerOptions
}

interface SlidesLoadState {
  readonly source: ViewerRenderContext['resolvedSource']
  readonly deck: ParsedPresentation | null
  readonly imageUrls: ReadonlyMap<string, string>
  readonly ownedBatchId: number | null
  readonly error?: Error
}

interface SlideFindHit {
  readonly slideIndex: number
  readonly localIndex: number
  readonly inNotes: boolean
}

const WHEEL_FLIP_THRESHOLD_PX = 24
const WHEEL_FLIP_COOLDOWN_MS = 220
const UNSAFE_WORKER_SCHEME_RE = /^\s*(?:javascript|vbscript|data)\s*:/i
const EMPTY_URL_MAP: ReadonlyMap<string, string> = new Map()
const EMPTY_HITS: readonly SlideFindHit[] = []
const EMPTY_THUMBNAILS: readonly ViewerThumbnailItem[] = []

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
  slide,
  defaultSlide = 1,
  onSlideChange,
  showThumbnails = true,
  notesOpen,
  defaultNotesOpen = false,
  onNotesOpenChange,
  labels,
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

  const slidesLabels = useMemo<Partial<SlidesViewerLabels> | undefined>(
    () =>
      labels?.gridView !== undefined ||
      labels?.singleSlideView !== undefined ||
      labels?.showSpeakerNotes !== undefined ||
      labels?.hideSpeakerNotes !== undefined ||
      labels?.slides !== undefined ||
      labels?.noSlides !== undefined ||
      labels?.emptyPresentation !== undefined ||
      labels?.slideGridOverview !== undefined ||
      labels?.slideLabel !== undefined ||
      labels?.speakerNotes !== undefined ||
      labels?.closeSpeakerNotes !== undefined ||
      labels?.emptySpeakerNotes !== undefined ||
      labels?.previousPresentationSlide !== undefined ||
      labels?.nextPresentationSlide !== undefined ||
      labels?.unsupportedElementsNotice !== undefined
        ? {
            gridView: labels.gridView,
            singleSlideView: labels.singleSlideView,
            showSpeakerNotes: labels.showSpeakerNotes,
            hideSpeakerNotes: labels.hideSpeakerNotes,
            slides: labels.slides,
            noSlides: labels.noSlides,
            emptyPresentation: labels.emptyPresentation,
            slideGridOverview: labels.slideGridOverview,
            slideLabel: labels.slideLabel,
            speakerNotes: labels.speakerNotes,
            closeSpeakerNotes: labels.closeSpeakerNotes,
            emptySpeakerNotes: labels.emptySpeakerNotes,
            previousPresentationSlide: labels.previousPresentationSlide,
            nextPresentationSlide: labels.nextPresentationSlide,
            unsupportedElementsNotice: labels.unsupportedElementsNotice
          }
        : undefined,
    [
      labels?.closeSpeakerNotes,
      labels?.emptyPresentation,
      labels?.emptySpeakerNotes,
      labels?.gridView,
      labels?.hideSpeakerNotes,
      labels?.nextPresentationSlide,
      labels?.noSlides,
      labels?.previousPresentationSlide,
      labels?.showSpeakerNotes,
      labels?.singleSlideView,
      labels?.slideGridOverview,
      labels?.slideLabel,
      labels?.slides,
      labels?.speakerNotes,
      labels?.unsupportedElementsNotice
    ]
  )

  const options = useMemo<SlidesViewerOptions>(
    () => ({
      workerSrc,
      maxUncompressedBytes,
      maxCompressionRatio,
      maxEntryCount,
      slide,
      defaultSlide,
      onSlideChange,
      showThumbnails,
      notesOpen,
      defaultNotesOpen,
      onNotesOpenChange,
      labels: slidesLabels
    }),
    [
      defaultNotesOpen,
      defaultSlide,
      maxCompressionRatio,
      maxEntryCount,
      maxUncompressedBytes,
      notesOpen,
      onNotesOpenChange,
      onSlideChange,
      showThumbnails,
      slide,
      slidesLabels,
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

  const fileViewerLabels = useMemo<Partial<FileViewerLabels> | undefined>(() => {
    if (!labels) return undefined
    if (labels.slides !== undefined && labels.pages === undefined) {
      return { ...labels, pages: labels.slides }
    }
    return labels
  }, [labels])

  return (
    <SlidesStandaloneOptionsContext.Provider value={options}>
      <FileViewer
        {...viewerProps}
        labels={fileViewerLabels}
        resource={resource}
        registry={registry}
      />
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
  const { dir } = useKumi()
  const stageControls = useViewerStageControls()

  const workerSrc = options?.workerSrc
  const workerSrcKey = getSlidesWorkerSrcKey(workerSrc)
  const maxUncompressedBytes = options?.maxUncompressedBytes
  const maxCompressionRatio = options?.maxCompressionRatio
  const maxEntryCount = options?.maxEntryCount
  const controlledSlide = options?.slide
  const isSlideControlled = controlledSlide !== undefined
  const defaultSlide = options?.defaultSlide ?? 1
  const onSlideChange = options?.onSlideChange
  const showThumbnails = options?.showThumbnails ?? true
  const controlledNotesOpen = options?.notesOpen
  const isNotesControlled = controlledNotesOpen !== undefined
  const onNotesOpenChange = options?.onNotesOpenChange
  const slidesLabels = useMemo<SlidesViewerLabels>(
    () => mergeSlidesViewerLabels(options?.labels),
    [options?.labels]
  )

  const [loadState, setLoadState] = useState<SlidesLoadState | null>(null)
  const [uncontrolledSlideIndex, setUncontrolledSlideIndex] = useState(() =>
    Math.max(0, Math.trunc(defaultSlide) - 1)
  )
  const [uncontrolledNotesOpen, setUncontrolledNotesOpen] = useState(
    options?.defaultNotesOpen ?? false
  )
  const [gridView, setGridView] = useState(false)
  const [activeMatchIdx, setActiveMatchIdx] = useState(0)
  const stageWrapRef = useRef<HTMLDivElement | null>(null)
  const notesSectionRef = useRef<HTMLElement | null>(null)
  const [stageFitWidth, setStageFitWidth] = useState<number | undefined>(undefined)

  const zoomRef = useRef(zoom)
  const slideIndexRef = useRef(uncontrolledSlideIndex)
  const isSlideControlledRef = useRef(isSlideControlled)
  const notesOpen = isNotesControlled ? controlledNotesOpen : uncontrolledNotesOpen
  const notesOpenRef = useRef(notesOpen)
  const isNotesControlledRef = useRef(isNotesControlled)
  useIsomorphicLayoutEffect(() => {
    isSlideControlledRef.current = isSlideControlled
    notesOpenRef.current = notesOpen
    isNotesControlledRef.current = isNotesControlled
  }, [isNotesControlled, isSlideControlled, notesOpen])
  const lastWheelFlipRef = useRef(0)
  const workerSrcRef = useRef(workerSrc)
  const onSlideChangeRef = useRef(onSlideChange)
  const onNotesOpenChangeRef = useRef(onNotesOpenChange)
  const defaultSlideRef = useRef(defaultSlide)
  const lastReportedSlideRef = useRef<{ readonly index: number; readonly total: number } | null>(
    null
  )
  const nextUrlBatchIdRef = useRef(1)
  const committedUrlBatchRef = useRef<{
    readonly batchId: number
    readonly urls: readonly string[]
  } | null>(null)
  const pendingUrlBatchesRef = useRef(new Map<number, readonly string[]>())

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
    onNotesOpenChangeRef.current = onNotesOpenChange
  }, [onNotesOpenChange])

  useEffect(() => {
    defaultSlideRef.current = defaultSlide
  }, [defaultSlide])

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
    let handedOff = false
    lastReportedSlideRef.current = null

    const revokeUncommittedUrls = () => {
      if (handedOff || createdUrls.length === 0) return
      for (const url of createdUrls) {
        URL.revokeObjectURL(url)
      }
      createdUrls.length = 0
    }

    const run = async () => {
      try {
        const bytes = await readSourceAsBytes(resolvedSource, { signal: controller.signal })
        if (!active || controller.signal.aborted) return

        const activeWorkerSrc = workerSrcRef.current
        const deck =
          activeWorkerSrc !== undefined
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
        const bytesToUrl = new Map<Uint8Array, string | null>()
        const registerImageBlob = (id: string, bytesData: Uint8Array, mimeType: string) => {
          const cached = bytesToUrl.get(bytesData)
          if (cached !== undefined) {
            if (cached !== null) {
              urlsMap.set(id, cached)
            }
            return
          }
          const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
          let blobBytes: Uint8Array = bytesData
          let blobMime = mimeType
          if (normalizedMime === 'image/svg+xml' || looksLikeSvgBytes(bytesData)) {
            const rawSvg = new TextDecoder('utf-8').decode(bytesData)
            const cleanedSvg = sanitizeSvgMarkup(rawSvg)
            if (cleanedSvg === null || cleanedSvg.trim().length === 0) {
              bytesToUrl.set(bytesData, null)
              return
            }
            blobBytes = new TextEncoder().encode(cleanedSvg)
            blobMime = 'image/svg+xml'
          }
          const blob = new Blob([copyToArrayBuffer(blobBytes)], { type: blobMime })
          const url = URL.createObjectURL(blob)
          createdUrls.push(url)
          bytesToUrl.set(bytesData, url)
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

        const ownedBatchId = createdUrls.length > 0 ? nextUrlBatchIdRef.current++ : null
        if (ownedBatchId !== null) {
          pendingUrlBatchesRef.current.set(ownedBatchId, createdUrls)
          handedOff = true
        }
        setLoadState({ source: resolvedSource, deck, imageUrls: urlsMap, ownedBatchId })
        if (!isSlideControlledRef.current) {
          const clampedInitial =
            deck.slides.length > 0
              ? clamp(Math.trunc(defaultSlideRef.current) - 1, 0, deck.slides.length - 1)
              : 0
          setUncontrolledSlideIndex(clampedInitial)
        }
        setGridView(false)
      } catch (err: unknown) {
        // Why: Revoke any partial uncommitted ObjectURLs and surface Worker/parser failures via FileViewer error state instead of unhandled rejections.
        revokeUncommittedUrls()
        if (!active || controller.signal.aborted || isAbortError(err)) return
        const error = err instanceof Error ? err : new Error(String(err))
        setLoadState({
          source: resolvedSource,
          deck: null,
          imageUrls: EMPTY_URL_MAP,
          ownedBatchId: null,
          error
        })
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
      revokeUncommittedUrls()
    }
  }, [maxCompressionRatio, maxEntryCount, maxUncompressedBytes, resolvedSource, workerSrcKey])

  const isCurrent = loadState !== null && loadState.source === resolvedSource
  const deck = isCurrent ? loadState.deck : null
  const loadError = isCurrent ? loadState.error : undefined
  const imageUrls = isCurrent ? loadState.imageUrls : EMPTY_URL_MAP
  const activeOwnedBatchId = isCurrent ? loadState.ownedBatchId : null

  // Defer revoking the active deck's ObjectURLs until a replacement deck commits (or source changes / unmount).
  useEffect(() => {
    const prevCommitted = committedUrlBatchRef.current
    if (prevCommitted && prevCommitted.batchId !== activeOwnedBatchId) {
      for (const url of prevCommitted.urls) {
        URL.revokeObjectURL(url)
      }
      committedUrlBatchRef.current = null
    }
    if (activeOwnedBatchId !== null) {
      const pending = pendingUrlBatchesRef.current.get(activeOwnedBatchId)
      if (pending) {
        committedUrlBatchRef.current = { batchId: activeOwnedBatchId, urls: pending }
        pendingUrlBatchesRef.current.delete(activeOwnedBatchId)
      }
      for (const [batchId, urls] of Array.from(pendingUrlBatchesRef.current.entries())) {
        if (batchId < activeOwnedBatchId) {
          for (const url of urls) {
            URL.revokeObjectURL(url)
          }
          pendingUrlBatchesRef.current.delete(batchId)
        }
      }
    }
  }, [activeOwnedBatchId])

  useEffect(() => {
    const pendingBatches = pendingUrlBatchesRef.current
    return () => {
      const committed = committedUrlBatchRef.current
      if (committed) {
        for (const url of committed.urls) {
          URL.revokeObjectURL(url)
        }
        committedUrlBatchRef.current = null
      }
      for (const urls of pendingBatches.values()) {
        for (const url of urls) {
          URL.revokeObjectURL(url)
        }
      }
      pendingBatches.clear()
    }
  }, [])

  useViewerStatus(loadError ? 'error' : deck ? 'ready' : 'loading', loadError)

  const totalSlides = deck?.slides.length ?? 0
  const rawSlideIndex = isSlideControlled ? Math.trunc(controlledSlide) - 1 : uncontrolledSlideIndex
  const safeSlideIndex = totalSlides > 0 ? clamp(rawSlideIndex, 0, totalSlides - 1) : 0
  useIsomorphicLayoutEffect(() => {
    slideIndexRef.current = safeSlideIndex
  }, [safeSlideIndex])
  const currentSlide = deck?.slides[safeSlideIndex] ?? null
  const deckHasNotes = Boolean(deck?.slides.some((slide) => slide.notes.trim().length > 0))

  useEffect(() => {
    if (totalSlides <= 0 || isSlideControlled) {
      return
    }
    const nextPage = safeSlideIndex + 1
    const prev = lastReportedSlideRef.current
    if (prev && prev.index === nextPage && prev.total === totalSlides) {
      return
    }
    lastReportedSlideRef.current = { index: nextPage, total: totalSlides }
    onSlideChangeRef.current?.(nextPage, totalSlides)
  }, [isSlideControlled, safeSlideIndex, totalSlides])

  const goToSlide = useCallback(
    (nextIndex: number) => {
      if (totalSlides <= 0) return
      const clamped = clamp(Math.trunc(nextIndex), 0, totalSlides - 1)
      if (isSlideControlledRef.current) {
        if (clamped !== slideIndexRef.current) {
          onSlideChangeRef.current?.(clamped + 1, totalSlides)
        }
        return
      }
      setUncontrolledSlideIndex(clamped)
    },
    [totalSlides]
  )

  const setNotesOpenState = useCallback((next: boolean) => {
    if (next === notesOpenRef.current) {
      return
    }
    if (!isNotesControlledRef.current) {
      setUncontrolledNotesOpen(next)
    }
    onNotesOpenChangeRef.current?.(next)
  }, [])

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
        label: gridView ? slidesLabels.singleSlideView : slidesLabels.gridView,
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
        label: notesOpen ? slidesLabels.hideSpeakerNotes : slidesLabels.showSpeakerNotes,
        icon: <MessageSquareText size={15} />,
        active: notesOpen,
        disabled: totalSlides === 0,
        onSelect: () => {
          setNotesOpenState(!notesOpenRef.current)
        }
      })
    }
    return actions
  }, [
    deckHasNotes,
    gridView,
    notesOpen,
    setNotesOpenState,
    slidesLabels.gridView,
    slidesLabels.hideSpeakerNotes,
    slidesLabels.showSpeakerNotes,
    slidesLabels.singleSlideView,
    totalSlides
  ])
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

  const goToSlideRef = useRef(goToSlide)
  useIsomorphicLayoutEffect(() => {
    goToSlideRef.current = goToSlide
  }, [goToSlide])

  useEffect(() => {
    if (activeFindHitSlide !== null) {
      goToSlideRef.current(activeFindHitSlide)
      setGridView(false)
      if (activeFindHitInNotes) {
        setNotesOpenState(true)
      }
    }
  }, [activeFindHitInNotes, activeFindHitKey, activeFindHitSlide, setNotesOpenState])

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
      goToSlide(hit.slideIndex)
      setGridView(false)
      if (hit.inNotes) {
        setNotesOpenState(true)
      }
    }
  }, [clampedMatchIdx, findHits, goToSlide, setNotesOpenState])

  const handlePreviousMatch = useCallback(() => {
    if (findHits.length === 0) return
    const prevIdx = (clampedMatchIdx - 1 + findHits.length) % findHits.length
    setActiveMatchIdx(prevIdx)
    const hit = findHits[prevIdx]
    if (hit) {
      goToSlide(hit.slideIndex)
      setGridView(false)
      if (hit.inNotes) {
        setNotesOpenState(true)
      }
    }
  }, [clampedMatchIdx, findHits, goToSlide, setNotesOpenState])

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
        setNotesOpenState(false)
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
    [
      dir,
      goNext,
      goPrevious,
      goToSlide,
      notesOpen,
      setNotesOpenState,
      stageControls.fullscreenOpen,
      totalSlides
    ]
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
          title={slidesLabels.slides}
          emptyMessage={slidesLabels.noSlides}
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
            <span>{slidesLabels.emptyPresentation}</span>
          </div>
        ) : (
          <>
            {gridView ? (
              <div
                role="region"
                aria-label={slidesLabels.slideGridOverview}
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
                        aria-label={slidesLabels.slideLabel(slide.index, slide.title)}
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
                    slideLabel={slidesLabels.slideLabel}
                    unsupportedElementsNotice={slidesLabels.unsupportedElementsNotice}
                    unstyled={unstyled}
                  />
                </ZoomableStage>
              </div>
            )}

            {notesOpen ? (
              <section
                ref={notesSectionRef}
                aria-label={slidesLabels.speakerNotes}
                data-slot="slides-notes"
                className={cx(!unstyled && 'kumi-slides-notes') || undefined}
              >
                <div className={cx(!unstyled && 'kumi-slides-notes-header') || undefined}>
                  <span className={cx(!unstyled && 'kumi-slides-notes-heading') || undefined}>
                    {slidesLabels.speakerNotes}
                  </span>
                  <button
                    type="button"
                    aria-label={slidesLabels.closeSpeakerNotes}
                    className={cx(!unstyled && 'kumi-slides-notes-close') || undefined}
                    onClick={() => {
                      setNotesOpenState(false)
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
                    {slidesLabels.emptySpeakerNotes}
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
                previousSlideLabel={slidesLabels.previousPresentationSlide}
                nextSlideLabel={slidesLabels.nextPresentationSlide}
                exitLabel={labels.exitFullscreen}
                slideLabel={slidesLabels.slideLabel}
                unsupportedElementsNotice={slidesLabels.unsupportedElementsNotice}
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

function mergeSlidesViewerLabels(overrides?: Partial<SlidesViewerLabels>): SlidesViewerLabels {
  if (!overrides) {
    return DEFAULT_SLIDES_VIEWER_LABELS
  }
  return {
    gridView: overrides.gridView ?? DEFAULT_SLIDES_VIEWER_LABELS.gridView,
    singleSlideView: overrides.singleSlideView ?? DEFAULT_SLIDES_VIEWER_LABELS.singleSlideView,
    showSpeakerNotes: overrides.showSpeakerNotes ?? DEFAULT_SLIDES_VIEWER_LABELS.showSpeakerNotes,
    hideSpeakerNotes: overrides.hideSpeakerNotes ?? DEFAULT_SLIDES_VIEWER_LABELS.hideSpeakerNotes,
    slides: overrides.slides ?? DEFAULT_SLIDES_VIEWER_LABELS.slides,
    noSlides: overrides.noSlides ?? DEFAULT_SLIDES_VIEWER_LABELS.noSlides,
    emptyPresentation:
      overrides.emptyPresentation ?? DEFAULT_SLIDES_VIEWER_LABELS.emptyPresentation,
    slideGridOverview:
      overrides.slideGridOverview ?? DEFAULT_SLIDES_VIEWER_LABELS.slideGridOverview,
    slideLabel: overrides.slideLabel ?? DEFAULT_SLIDES_VIEWER_LABELS.slideLabel,
    speakerNotes: overrides.speakerNotes ?? DEFAULT_SLIDES_VIEWER_LABELS.speakerNotes,
    closeSpeakerNotes:
      overrides.closeSpeakerNotes ?? DEFAULT_SLIDES_VIEWER_LABELS.closeSpeakerNotes,
    emptySpeakerNotes:
      overrides.emptySpeakerNotes ?? DEFAULT_SLIDES_VIEWER_LABELS.emptySpeakerNotes,
    previousPresentationSlide:
      overrides.previousPresentationSlide ?? DEFAULT_SLIDES_VIEWER_LABELS.previousPresentationSlide,
    nextPresentationSlide:
      overrides.nextPresentationSlide ?? DEFAULT_SLIDES_VIEWER_LABELS.nextPresentationSlide,
    unsupportedElementsNotice:
      overrides.unsupportedElementsNotice ?? DEFAULT_SLIDES_VIEWER_LABELS.unsupportedElementsNotice
  }
}

function getSlidesWorkerSrcKey(workerSrc: SlidesViewerOptions['workerSrc']): string {
  if (workerSrc === undefined || workerSrc === null) return 'none'
  if (typeof workerSrc === 'function') return 'factory'
  return `url:${workerSrc}`
}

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
        worker = instantiateSlidesWorkerFactory(workerSrc)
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
      // Why: Convert Worker construction or factory validation failures into rejected promise for FileViewer error state.
      reject(err instanceof Error ? err : new Error(String(err)))
      return
    }

    registerWorker(worker)
    const requestId = nextSlidesWorkerRequestId
    nextSlidesWorkerRequestId += 1

    const cleanup = () => {
      signal.removeEventListener('abort', onAbort)
      if (typeof worker.removeEventListener === 'function') {
        worker.removeEventListener('message', onMessage)
        worker.removeEventListener('error', onError)
        worker.removeEventListener('messageerror', onMessageError)
      }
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

    try {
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
    } catch (err: unknown) {
      // Why: Terminate and clean up the worker if attaching listeners or posting the payload fails synchronously.
      cleanup()
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  })
}

function instantiateSlidesWorkerFactory(factory: () => Worker): Worker {
  let created: unknown
  try {
    created = factory()
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err)
    throw new Error(`Slides worker factory threw an error: ${detail}`, { cause: err })
  }
  if (
    !created ||
    typeof created !== 'object' ||
    // Why: Runtime validation of caller-supplied Worker factory output before transferring buffers.
    typeof (created as { postMessage?: unknown }).postMessage !== 'function' ||
    // Why: Runtime validation ensuring Worker instance supports clean termination on abort/unmount.
    typeof (created as { terminate?: unknown }).terminate !== 'function'
  ) {
    throw new Error(
      'Invalid slides worker factory: expected "workerSrc()" to return a Web Worker instance with postMessage and terminate.'
    )
  }
  // Why: Validated above to expose postMessage and terminate methods matching the Web Worker contract.
  return created as Worker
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

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}
