'use client'
// Unified spatial selection & annotation component merging magnetic DOM/Shadow/iframe/region picking, free drag marquee, point pins, floating command capsule, and normalized [0..1] re-projection (L2 shell domain).
import { ArrowUp, Check, Crosshair, Loader2, MessageSquare, Trash2, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode
} from 'react'
import { PortalAdapter, useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, sanitizeDomId } from '../../utils/index.js'
import { runBuiltinCapture } from './captureUtils.js'
import {
  computeNormalizedRect,
  extractElementSnapshot,
  findPickableTarget,
  formatElementLabel,
  getElementBoundingBox,
  getElementFromEventTarget,
  getIframeContentDocument,
  isEditableEventTarget,
  isElementWithinRoot,
  isHardIgnoredElement,
  isPointWithinRect,
  matchDeclarativeRegion,
  matchesShortcut,
  nextAnnotatorId,
  projectNormalizedRect,
  resolvePickableElement,
  walkDomHierarchy,
  type FindPickableTargetOptions
} from './domUtils.js'
import {
  DEFAULT_ANNOTATOR_LABELS,
  type AnnotatorCapture,
  type AnnotatorCaptureContext,
  type AnnotatorInteraction,
  type AnnotatorItem,
  type AnnotatorLabels,
  type AnnotatorProps,
  type AnnotatorRect
} from './types.js'

const EMPTY_ITEMS: readonly AnnotatorItem[] = []
const DEFAULT_INTERACTIONS: readonly AnnotatorInteraction[] = ['element', 'region']
const DEFAULT_SHORTCUT = 'Alt+A'
const DRAG_THRESHOLD_PX = 6
const MIN_MARQUEE_DIM_PX = 2
const HOVER_BADGE_HEIGHT = 23
const HOVER_BADGE_GAP = 6
const HOVER_BADGE_EST_WIDTH = 220
const SELECTION_BADGE_HEIGHT = 22
const SELECTION_BADGE_EST_WIDTH = 180
const NOTE_POPOVER_WIDTH = 344
const NOTE_POPOVER_EST_HEIGHT = 88
const NOTE_POPOVER_PREVIEW_EXTRA_HEIGHT = 56
const NOTE_POPOVER_GAP = 10
const PIN_POPOVER_CLEARANCE = 18
const VIEWPORT_EDGE_PAD = 8
const SUPPRESS_CLICK_WINDOW_MS = 120
const SUPPRESS_CLICK_RADIUS_PX = 4

interface HoverTargetState {
  readonly element?: Element
  readonly virtualItem?: AnnotatorItem
  readonly label: string
  readonly componentHint?: string
  readonly rect: AnnotatorRect
}

interface NoteDraftState {
  readonly element?: Element
  readonly snapshot: AnnotatorItem
  readonly rect: AnnotatorRect
  readonly isDomElement: boolean
}

interface PendingPointerSample {
  readonly x: number
  readonly y: number
  readonly target: Element | null
}

interface DragSession {
  readonly source: 'pointer' | 'mouse'
  readonly startX: number
  readonly startY: number
  readonly startTarget: Element | null
  currentX: number
  currentY: number
  isDragging: boolean
}

interface SuppressClickInfo {
  readonly x: number
  readonly y: number
  readonly target: Element | null
  readonly wasDrag: boolean
  readonly time: number
}

type BadgePlacement = 'top' | 'bottom' | 'inside'

interface PositionedPlacement {
  readonly top: number
  readonly left: number
  readonly placement: BadgePlacement
}

export function Annotator(props: AnnotatorProps): ReactNode {
  const {
    active: controlledActive,
    defaultActive = false,
    onActiveChange,
    items: controlledItems,
    defaultItems = EMPTY_ITEMS,
    onItemsChange,
    onPick,
    mode = 'multiple',
    interactions = DEFAULT_INTERACTIONS,
    annotatable = true,
    capture = true,
    showCapturePreview = true,
    renderPopover,
    renderTrigger,
    containerRef,
    pierceShadowDom = true,
    regions,
    hitTest,
    filter,
    ignoreSelector,
    shortcut = DEFAULT_SHORTCUT,
    showToolbar = true,
    showSelections = true,
    density: propDensity,
    labels: customLabels,
    unstyled = false,
    classNames,
    className,
    style,
    ref,
    ...rest
  } = props

  const canElement = interactions.includes('element')
  const canRegion = interactions.includes('region')
  const canPin = interactions.includes('pin')

  const rawId = useId()
  const noteInputId = sanitizeDomId('kumi-an-note', rawId)
  const { dir: providerDir, density: providerDensity } = useKumi()
  const effectiveDensity = propDensity ?? providerDensity
  const explicitDir = rest.dir === 'rtl' || rest.dir === 'ltr' ? rest.dir : undefined
  const stampedDir = explicitDir ?? (providerDir === 'rtl' ? 'rtl' : undefined)

  const labels = useMemo<AnnotatorLabels>(
    () => ({ ...DEFAULT_ANNOTATOR_LABELS, ...customLabels }),
    [customLabels]
  )

  // Controlled / uncontrolled active state
  const [uncontrolledActive, setUncontrolledActive] = useState(defaultActive)
  const isActive = controlledActive ?? uncontrolledActive
  const setActive = useCallback(
    (next: boolean) => {
      if (controlledActive === undefined) {
        setUncontrolledActive(next)
      }
      onActiveChange?.(next)
    },
    [controlledActive, onActiveChange]
  )

  // Controlled / uncontrolled items state
  const [uncontrolledItems, setUncontrolledItems] = useState<readonly AnnotatorItem[]>(defaultItems)
  const items = controlledItems ?? uncontrolledItems
  const updateItems = useCallback(
    (next: readonly AnnotatorItem[]) => {
      if (controlledItems === undefined) {
        setUncontrolledItems(next)
      }
      onItemsChange?.(next)
    },
    [controlledItems, onItemsChange]
  )

  const [hoverState, setHoverState] = useState<HoverTargetState | null>(null)
  const [marqueeRect, setMarqueeRect] = useState<AnnotatorRect | null>(null)
  const [noteDraft, setNoteDraft] = useState<NoteDraftState | null>(null)
  const [capturing, setCapturing] = useState(false)
  const [noteText, setNoteText] = useState('')
  const [layoutTick, setLayoutTick] = useState(0)

  const noteInputRef = useRef<HTMLInputElement | null>(null)
  const noteTextRef = useRef('')
  const hoverStateRef = useRef<HoverTargetState | null>(null)
  const noteDraftRef = useRef<NoteDraftState | null>(null)
  const itemsRef = useRef<readonly AnnotatorItem[]>(items)
  const dragSessionRef = useRef<DragSession | null>(null)
  const suppressClickRef = useRef<SuppressClickInfo | null>(null)
  const childStackRef = useRef<Element[]>([])
  const keyboardNavActiveRef = useRef(false)
  const pointerRafRef = useRef<number | null>(null)
  const pendingPointerRef = useRef<PendingPointerSample | null>(null)
  const syncRafRef = useRef<number | null>(null)
  const captureAbortRef = useRef<AbortController | null>(null)
  const capturePromiseRef = useRef<Promise<AnnotatorCapture | null> | null>(null)
  const captureGenRef = useRef(0)
  const activeCaptureControllersRef = useRef<Set<AbortController>>(new Set())
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    const controllers = activeCaptureControllersRef.current
    return () => {
      mountedRef.current = false
      captureAbortRef.current?.abort()
      captureAbortRef.current = null
      capturePromiseRef.current = null
      for (const ctrl of controllers) {
        ctrl.abort()
      }
      controllers.clear()
    }
  }, [])

  const callbacksRef = useRef({
    onPick,
    filter,
    ignoreSelector,
    pierceShadowDom,
    regions,
    hitTest,
    mode,
    canElement,
    canRegion,
    canPin,
    annotatable,
    capture,
    labels,
    setActive,
    updateItems
  })

  useIsomorphicLayoutEffect(() => {
    hoverStateRef.current = hoverState
  }, [hoverState])

  useIsomorphicLayoutEffect(() => {
    noteDraftRef.current = noteDraft
  }, [noteDraft])

  useIsomorphicLayoutEffect(() => {
    itemsRef.current = items
  }, [items])

  useIsomorphicLayoutEffect(() => {
    callbacksRef.current = {
      onPick,
      filter,
      ignoreSelector,
      pierceShadowDom,
      regions,
      hitTest,
      mode,
      canElement,
      canRegion,
      canPin,
      annotatable,
      capture,
      labels,
      setActive,
      updateItems
    }
  }, [
    onPick,
    filter,
    ignoreSelector,
    pierceShadowDom,
    regions,
    hitTest,
    mode,
    canElement,
    canRegion,
    canPin,
    annotatable,
    capture,
    labels,
    setActive,
    updateItems
  ])

  const getRootElement = useCallback((): HTMLElement | null => {
    return containerRef?.current ?? null
  }, [containerRef])

  const getReferenceBounds = useCallback((): AnnotatorRect => {
    const rootEl = getRootElement()
    if (rootEl !== null) {
      const box = getElementBoundingBox(rootEl)
      if (box.width > 0 && box.height > 0) {
        return box
      }
    }
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800
    return { left: 0, top: 0, width: vw, height: vh }
  }, [getRootElement])

  const handleNoteTextChange = useCallback((next: string) => {
    noteTextRef.current = next
    setNoteText(next)
  }, [])

  const toggle = useCallback(() => {
    setActive(!isActive)
  }, [isActive, setActive])

  const cancelPendingPointerRaf = useCallback(() => {
    if (pointerRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(pointerRafRef.current)
      pointerRafRef.current = null
    }
    pendingPointerRef.current = null
  }, [])

  const cancelPendingDraftCapture = useCallback(() => {
    captureGenRef.current += 1
    if (captureAbortRef.current !== null) {
      activeCaptureControllersRef.current.delete(captureAbortRef.current)
      captureAbortRef.current.abort()
      captureAbortRef.current = null
    }
    capturePromiseRef.current = null
    setCapturing(false)
  }, [])

  const clearEphemeralState = useCallback(() => {
    cancelPendingPointerRaf()
    cancelPendingDraftCapture()
    dragSessionRef.current = null
    suppressClickRef.current = null
    hoverStateRef.current = null
    noteDraftRef.current = null
    setHoverState(null)
    setMarqueeRect(null)
    setNoteDraft(null)
    noteTextRef.current = ''
    setNoteText('')
    childStackRef.current = []
    keyboardNavActiveRef.current = false
  }, [cancelPendingDraftCapture, cancelPendingPointerRaf])

  // Reset ephemeral hover, marquee, and draft state whenever annotating turns off.
  useEffect(() => {
    if (!isActive) {
      clearEphemeralState()
    }
  }, [isActive, clearEphemeralState])

  // Focus inline annotation input only when a new draft opens (never steal focus when async capture resolves).
  const activeDraftId = noteDraft?.snapshot.id ?? null
  useIsomorphicLayoutEffect(() => {
    if (activeDraftId !== null) {
      noteInputRef.current?.focus()
    }
  }, [activeDraftId])

  const commitSnapshot = useCallback(
    (snapshot: AnnotatorItem, matchElement: Element | undefined, hadNoteStep: boolean) => {
      const {
        mode: currentMode,
        onPick: handlePick,
        setActive: changeActive,
        updateItems: changeItems
      } = callbacksRef.current
      const currentItems = itemsRef.current

      if (currentMode === 'multiple') {
        if (snapshot.kind === 'element') {
          const existingIndex = findMatchingElementIndex(
            currentItems,
            matchElement,
            snapshot.id,
            snapshot.selector
          )
          if (existingIndex >= 0 && !hadNoteStep) {
            const next = currentItems.filter((_, index) => index !== existingIndex)
            changeItems(next)
            return
          }
          handlePick?.(snapshot)
          if (existingIndex >= 0) {
            const next = currentItems.map((entry, index) =>
              index === existingIndex ? snapshot : entry
            )
            changeItems(next)
          } else {
            changeItems([...currentItems, snapshot])
          }
          return
        }

        handlePick?.(snapshot)
        changeItems([...currentItems, snapshot])
        return
      }

      handlePick?.(snapshot)
      changeItems([snapshot])
      changeActive(false)
    },
    []
  )

  const startCaptureForSnapshot = useCallback(
    (
      snapshot: AnnotatorItem
    ): {
      readonly sync: AnnotatorItem
      readonly async?: Promise<AnnotatorCapture | null>
      readonly controller?: AbortController
    } => {
      const captureOption = callbacksRef.current.capture
      if (captureOption === false) {
        return { sync: snapshot }
      }

      const controller = new AbortController()
      const context: AnnotatorCaptureContext = {
        container: getRootElement(),
        pierceShadowDom: callbacksRef.current.pierceShadowDom,
        ignoreSelector: callbacksRef.current.ignoreSelector,
        signal: controller.signal
      }

      if (typeof captureOption === 'function') {
        try {
          const result = captureOption(snapshot, context)
          if (isPromiseLike(result)) {
            const safePromise = Promise.resolve(result).catch(() => {
              // Why: Host async capture failures must degrade gracefully without breaking selection or leaking unhandled rejections.
              return null
            })
            return { sync: snapshot, async: safePromise, controller }
          }
          return { sync: applyOptionalCapture(snapshot, result) }
        } catch {
          // Why: Synchronous exceptions in a host capture hook must not crash annotator selection.
          return { sync: snapshot }
        }
      }

      const builtin = runBuiltinCapture(snapshot, context)
      const syncSnapshot = applyOptionalCapture(snapshot, builtin.sync)
      if (builtin.async !== undefined) {
        return { sync: syncSnapshot, async: builtin.async, controller }
      }
      return { sync: syncSnapshot }
    },
    [getRootElement]
  )

  const commitWithCapture = useCallback(
    (snapshot: AnnotatorItem, matchElement: Element | undefined) => {
      const plan = startCaptureForSnapshot(snapshot)
      if (plan.async === undefined) {
        commitSnapshot(plan.sync, matchElement, false)
        return
      }
      const controller = plan.controller
      if (controller !== undefined) {
        activeCaptureControllersRef.current.add(controller)
      }
      void plan.async.then((resolved) => {
        if (controller !== undefined) {
          activeCaptureControllersRef.current.delete(controller)
        }
        if (!mountedRef.current || controller?.signal.aborted) {
          return
        }
        commitSnapshot(applyOptionalCapture(plan.sync, resolved), matchElement, false)
      })
    },
    [commitSnapshot, startCaptureForSnapshot]
  )

  const openNoteDraft = useCallback(
    (draft: NoteDraftState, initialNote: string) => {
      cancelPendingDraftCapture()
      const plan = startCaptureForSnapshot(draft.snapshot)
      const hydratedDraft: NoteDraftState = {
        ...draft,
        snapshot: plan.sync
      }
      noteDraftRef.current = hydratedDraft
      setNoteDraft(hydratedDraft)
      handleNoteTextChange(initialNote)

      if (plan.async === undefined) {
        return
      }

      const gen = captureGenRef.current
      const controller = plan.controller ?? null
      captureAbortRef.current = controller
      if (controller !== null) {
        activeCaptureControllersRef.current.add(controller)
      }
      capturePromiseRef.current = plan.async
      setCapturing(true)

      void plan.async.then((resolved) => {
        if (controller !== null) {
          activeCaptureControllersRef.current.delete(controller)
        }
        if (!mountedRef.current || captureGenRef.current !== gen) {
          return
        }
        captureAbortRef.current = null
        capturePromiseRef.current = null
        setCapturing(false)
        const current = noteDraftRef.current
        if (current === null) {
          return
        }
        const updated: NoteDraftState = {
          ...current,
          snapshot: applyOptionalCapture(current.snapshot, resolved)
        }
        noteDraftRef.current = updated
        setNoteDraft(updated)
      })
    },
    [cancelPendingDraftCapture, handleNoteTextChange, startCaptureForSnapshot]
  )

  const beginPickDomElement = useCallback(
    (el: Element) => {
      cancelPendingPointerRaf()
      const rootEl = getRootElement()
      const referenceBounds = getReferenceBounds()
      const snapshot = extractElementSnapshot(el, { root: rootEl, referenceBounds })
      if (!callbacksRef.current.annotatable) {
        commitWithCapture(snapshot, el)
        return
      }
      const existing = itemsRef.current.find(
        (entry) =>
          entry.kind === 'element' &&
          (entry.element === el || (snapshot.selector && entry.selector === snapshot.selector))
      )
      openNoteDraft(
        {
          element: el,
          snapshot,
          rect: snapshot.rect,
          isDomElement: true
        },
        existing?.note ?? ''
      )
    },
    [cancelPendingPointerRaf, commitWithCapture, getReferenceBounds, getRootElement, openNoteDraft]
  )

  const beginPickItem = useCallback(
    (item: AnnotatorItem) => {
      cancelPendingPointerRaf()
      const referenceBounds = getReferenceBounds()
      const normalizedRect =
        item.normalizedRect ?? computeNormalizedRect(item.rect, referenceBounds)
      const enriched: AnnotatorItem = {
        ...item,
        ...(normalizedRect !== undefined ? { normalizedRect } : {})
      }
      if (!callbacksRef.current.annotatable) {
        commitWithCapture(enriched, enriched.element)
        return
      }
      const existing =
        enriched.kind === 'element'
          ? itemsRef.current.find(
              (entry) =>
                entry.kind === 'element' &&
                (entry.id === enriched.id ||
                  (enriched.selector && entry.selector === enriched.selector) ||
                  (enriched.element !== undefined && entry.element === enriched.element))
            )
          : undefined
      openNoteDraft(
        {
          ...(enriched.element !== undefined ? { element: enriched.element } : {}),
          snapshot: enriched,
          rect: enriched.rect,
          isDomElement: false
        },
        existing?.note ?? enriched.note ?? ''
      )
    },
    [cancelPendingPointerRaf, commitWithCapture, getReferenceBounds, openNoteDraft]
  )

  const beginPickRegionRect = useCallback(
    (rect: AnnotatorRect) => {
      const referenceBounds = getReferenceBounds()
      const normalizedRect = computeNormalizedRect(rect, referenceBounds)
      const regionItem: AnnotatorItem = {
        id: nextAnnotatorId('region'),
        kind: 'region',
        rect,
        ...(normalizedRect !== undefined ? { normalizedRect } : {}),
        label: callbacksRef.current.labels.regionLabel
      }
      beginPickItem(regionItem)
    },
    [beginPickItem, getReferenceBounds]
  )

  const beginPickPinAt = useCallback(
    (x: number, y: number) => {
      const referenceBounds = getReferenceBounds()
      const clampedX =
        referenceBounds.width > 0
          ? clamp(x, referenceBounds.left, referenceBounds.left + referenceBounds.width)
          : x
      const clampedY =
        referenceBounds.height > 0
          ? clamp(y, referenceBounds.top, referenceBounds.top + referenceBounds.height)
          : y
      const pinRect: AnnotatorRect = { left: clampedX, top: clampedY, width: 0, height: 0 }
      const rawNorm = computeNormalizedRect(pinRect, referenceBounds)
      const normalizedRect =
        rawNorm !== undefined ? { x: rawNorm.x, y: rawNorm.y, width: 0, height: 0 } : undefined
      const pinIndex = itemsRef.current.length + 1
      const pinItem: AnnotatorItem = {
        id: nextAnnotatorId('pin'),
        kind: 'pin',
        rect: pinRect,
        ...(normalizedRect !== undefined ? { normalizedRect } : {}),
        label: callbacksRef.current.labels.pinLabel(pinIndex)
      }
      beginPickItem(pinItem)
    },
    [beginPickItem, getReferenceBounds]
  )

  const handleNoteCancel = useCallback(() => {
    cancelPendingPointerRaf()
    cancelPendingDraftCapture()
    noteDraftRef.current = null
    setNoteDraft(null)
    handleNoteTextChange('')
  }, [cancelPendingDraftCapture, cancelPendingPointerRaf, handleNoteTextChange])

  const submitNoteDraft = useCallback(
    (noteOverride?: string) => {
      const draft = noteDraftRef.current
      if (draft === null) {
        return
      }
      const rawNote = noteOverride !== undefined ? noteOverride : noteTextRef.current
      const trimmed = rawNote.trim()
      const pendingCapture = capturePromiseRef.current
      const pendingController = captureAbortRef.current

      // Detach draft UI immediately while keeping any in-flight async capture alive until it settles for onPick.
      captureGenRef.current += 1
      captureAbortRef.current = null
      capturePromiseRef.current = null
      setCapturing(false)
      cancelPendingPointerRaf()
      noteDraftRef.current = null
      setNoteDraft(null)
      handleNoteTextChange('')

      const buildBaseSnapshot = (): AnnotatorItem => {
        if (draft.isDomElement && draft.element !== undefined) {
          const rootEl = getRootElement()
          const referenceBounds = getReferenceBounds()
          const freshSnapshot = extractElementSnapshot(draft.element, {
            root: rootEl,
            referenceBounds,
            note: trimmed
          })
          return applyOptionalCapture(freshSnapshot, draft.snapshot.capture)
        }
        return applyOptionalNote(draft.snapshot, trimmed)
      }

      const baseSnapshot = buildBaseSnapshot()

      if (pendingCapture !== null) {
        void pendingCapture.then((resolved) => {
          if (pendingController !== null) {
            activeCaptureControllersRef.current.delete(pendingController)
          }
          if (!mountedRef.current || pendingController?.signal.aborted) {
            return
          }
          commitSnapshot(applyOptionalCapture(baseSnapshot, resolved), draft.element, true)
        })
        return
      }

      commitSnapshot(baseSnapshot, draft.element, true)
    },
    [
      cancelPendingPointerRaf,
      commitSnapshot,
      getReferenceBounds,
      getRootElement,
      handleNoteTextChange
    ]
  )

  const handleNoteSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      submitNoteDraft()
    },
    [submitNoteDraft]
  )

  const handleRemoveSelection = useCallback(
    (id: string) => {
      const next = itemsRef.current.filter((item) => item.id !== id)
      updateItems(next)
    },
    [updateItems]
  )

  const handleClearSelections = useCallback(() => {
    updateItems([])
  }, [updateItems])

  const handleDone = useCallback(() => {
    setActive(false)
  }, [setActive])

  // Global keyboard shortcut toggle (`shortcut` prop; defaults to 'Alt+A', false disables).
  useEffect(() => {
    if (typeof shortcut !== 'string' || shortcut.trim().length === 0) {
      return
    }
    if (typeof document === 'undefined') {
      return
    }
    const spec = shortcut.trim()
    const hasHardModifier = /\b(?:mod|ctrl|control|meta|cmd|command)\b/i.test(spec)

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) {
        return
      }
      if (!hasHardModifier && isEditableEventTarget(event.target)) {
        return
      }
      if (matchesShortcut(event, spec)) {
        event.preventDefault()
        setActive(!isActive)
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [shortcut, isActive, setActive])

  // Scoped crosshair cursor while actively annotating (and not typing in the command capsule).
  useEffect(() => {
    if (!isActive || noteDraft !== null || typeof document === 'undefined') {
      return
    }
    const host = containerRef?.current ?? document.body
    if (!host) {
      return
    }
    const previousCursor = host.style.cursor
    host.style.cursor = 'crosshair'
    return () => {
      host.style.cursor = previousCursor
    }
  }, [isActive, noteDraft, containerRef])

  // Unified active interaction listeners: magnetic hover, free drag marquee, click-to-pin, Shadow DOM / iframe bridging, and keyboard traversal.
  useEffect(() => {
    if (!isActive || typeof document === 'undefined') {
      return
    }

    const buildPickOptions = (): FindPickableTargetOptions => ({
      root: getRootElement(),
      filter: callbacksRef.current.filter,
      ignoreSelector: callbacksRef.current.ignoreSelector,
      pierceShadowDom: callbacksRef.current.pierceShadowDom,
      doc: document
    })

    const isInsideScope = (rootEl: Element | null, rawEl: Element | null, x: number, y: number) => {
      if (rootEl === null) {
        return true
      }
      if (rawEl !== null && isElementWithinRoot(rootEl, rawEl)) {
        return true
      }
      const box = getElementBoundingBox(rootEl)
      if (box.width > 0 && box.height > 0) {
        return isPointWithinRect(x, y, box)
      }
      return false
    }

    const resolveVirtualOrRegionTarget = (
      x: number,
      y: number,
      rawEl: Element | null,
      options: FindPickableTargetOptions
    ): AnnotatorItem | null => {
      if (!callbacksRef.current.canElement) {
        return null
      }
      if (rawEl !== null && isHardIgnoredElement(rawEl, options.ignoreSelector)) {
        return null
      }
      if (!isInsideScope(options.root ?? null, rawEl, x, y)) {
        return null
      }

      const referenceBounds = getReferenceBounds()
      const customHitTest = callbacksRef.current.hitTest
      if (customHitTest !== undefined) {
        const hit = customHitTest({ x, y })
        if (hit !== null) {
          const normalizedRect =
            hit.normalizedRect ?? computeNormalizedRect(hit.rect, referenceBounds)
          return {
            ...hit,
            ...(normalizedRect !== undefined ? { normalizedRect } : {})
          }
        }
      }

      const regionHit = matchDeclarativeRegion(x, y, callbacksRef.current.regions, referenceBounds)
      if (regionHit !== null) {
        return regionHit
      }

      return null
    }

    const computeClampedMarquee = (session: DragSession): AnnotatorRect => {
      const bounds = getReferenceBounds()
      const hasBounds = bounds.width > 0 && bounds.height > 0
      const minX = hasBounds ? bounds.left : 0
      const maxX = hasBounds ? bounds.left + bounds.width : Number.POSITIVE_INFINITY
      const minY = hasBounds ? bounds.top : 0
      const maxY = hasBounds ? bounds.top + bounds.height : Number.POSITIVE_INFINITY

      const ax = clamp(session.startX, minX, maxX)
      const ay = clamp(session.startY, minY, maxY)
      const bx = clamp(session.currentX, minX, maxX)
      const by = clamp(session.currentY, minY, maxY)

      return {
        left: Math.min(ax, bx),
        top: Math.min(ay, by),
        width: Math.abs(bx - ax),
        height: Math.abs(by - ay)
      }
    }

    const applyHoverSample = (sample: PendingPointerSample) => {
      if (noteDraftRef.current !== null || dragSessionRef.current?.isDragging) {
        return
      }
      if (!callbacksRef.current.canElement) {
        if (hoverStateRef.current !== null) {
          hoverStateRef.current = null
          setHoverState(null)
        }
        return
      }

      const options = buildPickOptions()
      const virtualHit = resolveVirtualOrRegionTarget(sample.x, sample.y, sample.target, options)
      if (virtualHit !== null) {
        const prev = hoverStateRef.current
        if (
          prev !== null &&
          prev.virtualItem !== undefined &&
          prev.virtualItem.id === virtualHit.id &&
          prev.virtualItem.selector === virtualHit.selector &&
          rectsEqual(prev.rect, virtualHit.rect)
        ) {
          return
        }
        childStackRef.current = []
        keyboardNavActiveRef.current = false
        const nextHover = createVirtualHoverState(virtualHit)
        hoverStateRef.current = nextHover
        setHoverState(nextHover)
        return
      }

      const candidate = resolveEventTarget(sample.x, sample.y, sample.target, options)
      if (candidate === null) {
        if (hoverStateRef.current !== null) {
          childStackRef.current = []
          keyboardNavActiveRef.current = false
          hoverStateRef.current = null
          setHoverState(null)
        }
        return
      }

      const nextRect = getElementBoundingBox(candidate)
      const prev = hoverStateRef.current
      if (
        prev !== null &&
        prev.virtualItem === undefined &&
        prev.element === candidate &&
        rectsEqual(prev.rect, nextRect)
      ) {
        return
      }
      if (prev === null || prev.element !== candidate || prev.virtualItem !== undefined) {
        childStackRef.current = []
        keyboardNavActiveRef.current = false
      }
      const nextHover = createDomHoverState(candidate, nextRect)
      hoverStateRef.current = nextHover
      setHoverState(nextHover)
    }

    const scheduleHoverSample = (sample: PendingPointerSample) => {
      if (pointerRafRef.current === null) {
        applyHoverSample(sample)
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          pointerRafRef.current = window.requestAnimationFrame(() => {
            pointerRafRef.current = null
            const queued = pendingPointerRef.current
            pendingPointerRef.current = null
            if (queued !== null) {
              applyHoverSample(queued)
            }
          })
        }
      } else {
        pendingPointerRef.current = sample
      }
    }

    const performClickSelection = (x: number, y: number, rawEl: Element | null): boolean => {
      const options = buildPickOptions()
      if (rawEl !== null && isHardIgnoredElement(rawEl, options.ignoreSelector)) {
        return false
      }
      if (!isInsideScope(options.root ?? null, rawEl, x, y)) {
        return false
      }

      if (callbacksRef.current.canElement) {
        let virtualHit = resolveVirtualOrRegionTarget(x, y, rawEl, options)
        if (
          virtualHit === null &&
          x === 0 &&
          y === 0 &&
          hoverStateRef.current?.virtualItem !== undefined
        ) {
          virtualHit = hoverStateRef.current.virtualItem
        }
        if (virtualHit !== null) {
          beginPickItem(virtualHit)
          return true
        }

        const currentHover = hoverStateRef.current
        let target: Element | null = null
        if (
          keyboardNavActiveRef.current &&
          currentHover !== null &&
          currentHover.element !== undefined &&
          currentHover.element.isConnected &&
          (rawEl === null || isElementWithinRoot(currentHover.element, rawEl))
        ) {
          target = currentHover.element
        } else {
          target = resolveEventTarget(x, y, rawEl, options)
        }

        if (target !== null) {
          beginPickDomElement(target)
          return true
        }
      }

      if (callbacksRef.current.canPin) {
        beginPickPinAt(x, y)
        return true
      }

      return false
    }

    const handleDownAt = (
      source: 'pointer' | 'mouse',
      event: MouseEvent,
      clientX: number,
      clientY: number,
      rawEl: Element | null
    ) => {
      if (event.button !== 0) {
        return
      }
      if (rawEl !== null && isHardIgnoredElement(rawEl, callbacksRef.current.ignoreSelector)) {
        return
      }
      if (noteDraftRef.current !== null) {
        return
      }

      const options = buildPickOptions()
      if (!isInsideScope(options.root ?? null, rawEl, clientX, clientY)) {
        return
      }

      const { canElement: allowEl, canRegion: allowReg, canPin: allowPin } = callbacksRef.current
      if (!allowEl && !allowReg && !allowPin) {
        return
      }

      // Prevent native text selection during marquee drags and host focus/active states while annotating.
      event.preventDefault()
      event.stopPropagation()

      // Avoid double-initializing when pointerdown is immediately followed by compatibility mousedown.
      if (dragSessionRef.current !== null && source === 'mouse') {
        return
      }

      dragSessionRef.current = {
        source,
        startX: clientX,
        startY: clientY,
        startTarget: rawEl,
        currentX: clientX,
        currentY: clientY,
        isDragging: false
      }
    }

    const handleMoveAt = (
      source: 'pointer' | 'mouse',
      clientX: number,
      clientY: number,
      rawEl: Element | null
    ) => {
      if (noteDraftRef.current !== null) {
        return
      }

      const session = dragSessionRef.current
      if (session !== null) {
        if (session.source !== source) {
          return
        }
        session.currentX = clientX
        session.currentY = clientY
        const distance = Math.hypot(clientX - session.startX, clientY - session.startY)
        if (
          !session.isDragging &&
          callbacksRef.current.canRegion &&
          distance >= DRAG_THRESHOLD_PX
        ) {
          session.isDragging = true
          cancelPendingPointerRaf()
          hoverStateRef.current = null
          setHoverState(null)
        }
        if (session.isDragging) {
          setMarqueeRect(computeClampedMarquee(session))
        }
        return
      }

      scheduleHoverSample({
        x: clientX,
        y: clientY,
        target: rawEl
      })
    }

    const handleUpAt = (
      source: 'pointer' | 'mouse',
      event: MouseEvent,
      clientX: number,
      clientY: number,
      rawEl: Element | null
    ) => {
      const session = dragSessionRef.current
      if (session === null || session.source !== source) {
        return
      }

      dragSessionRef.current = null
      session.currentX = clientX
      session.currentY = clientY

      const distance = Math.hypot(clientX - session.startX, clientY - session.startY)
      const wasDrag =
        session.isDragging || (callbacksRef.current.canRegion && distance >= DRAG_THRESHOLD_PX)

      suppressClickRef.current = {
        x: clientX,
        y: clientY,
        target: rawEl ?? session.startTarget,
        wasDrag,
        time: Date.now()
      }

      if (wasDrag) {
        const finalRect = computeClampedMarquee(session)
        setMarqueeRect(null)
        event.preventDefault()
        event.stopPropagation()
        if (finalRect.width >= MIN_MARQUEE_DIM_PX && finalRect.height >= MIN_MARQUEE_DIM_PX) {
          beginPickRegionRect(finalRect)
        }
        return
      }

      setMarqueeRect(null)
      const picked = performClickSelection(clientX, clientY, rawEl ?? session.startTarget)
      if (picked) {
        event.preventDefault()
        event.stopPropagation()
      }
    }

    const handlePointerCancel = () => {
      if (dragSessionRef.current !== null) {
        dragSessionRef.current = null
        setMarqueeRect(null)
      }
    }

    const handleClickCaptureAt = (
      event: MouseEvent,
      clientX: number,
      clientY: number,
      rawEl: Element | null
    ) => {
      if (rawEl !== null && isHardIgnoredElement(rawEl, callbacksRef.current.ignoreSelector)) {
        return
      }

      // Consume the browser's trailing click from a pointerup we already processed (including drag-to-marquee opening a popover).
      const suppressed = suppressClickRef.current
      if (suppressed !== null) {
        suppressClickRef.current = null
        const withinTime = Date.now() - suppressed.time < SUPPRESS_CLICK_WINDOW_MS
        const nearPoint =
          Math.hypot(clientX - suppressed.x, clientY - suppressed.y) <= SUPPRESS_CLICK_RADIUS_PX
        const sameTarget = suppressed.target !== null && rawEl === suppressed.target
        if (
          withinTime &&
          nearPoint &&
          (suppressed.wasDrag || sameTarget || suppressed.x !== 0 || suppressed.y !== 0)
        ) {
          if (isInsideScope(getRootElement(), rawEl, clientX, clientY)) {
            event.preventDefault()
            event.stopPropagation()
            event.stopImmediatePropagation()
          }
          return
        }
      }

      if (noteDraftRef.current !== null) {
        const rootEl = getRootElement()
        if (isInsideScope(rootEl, rawEl, clientX, clientY)) {
          event.preventDefault()
          event.stopPropagation()
          event.stopImmediatePropagation()
        }
        handleNoteCancel()
        return
      }

      const handled = performClickSelection(clientX, clientY, rawEl)
      if (handled) {
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
      }
    }

    const onPointerMove = (event: MouseEvent) => {
      handleMoveAt(
        'pointer',
        event.clientX,
        event.clientY,
        getEventTargetElement(event, callbacksRef.current.pierceShadowDom)
      )
    }

    const onMouseMove = (event: MouseEvent) => {
      handleMoveAt(
        'mouse',
        event.clientX,
        event.clientY,
        getEventTargetElement(event, callbacksRef.current.pierceShadowDom)
      )
    }

    const onPointerDown = (event: MouseEvent) => {
      handleDownAt(
        'pointer',
        event,
        event.clientX,
        event.clientY,
        getEventTargetElement(event, callbacksRef.current.pierceShadowDom)
      )
    }

    const onMouseDown = (event: MouseEvent) => {
      handleDownAt(
        'mouse',
        event,
        event.clientX,
        event.clientY,
        getEventTargetElement(event, callbacksRef.current.pierceShadowDom)
      )
    }

    const onPointerUp = (event: MouseEvent) => {
      handleUpAt(
        'pointer',
        event,
        event.clientX,
        event.clientY,
        getEventTargetElement(event, callbacksRef.current.pierceShadowDom)
      )
    }

    const onMouseUp = (event: MouseEvent) => {
      handleUpAt(
        'mouse',
        event,
        event.clientX,
        event.clientY,
        getEventTargetElement(event, callbacksRef.current.pierceShadowDom)
      )
    }

    const onClickCapture = (event: MouseEvent) => {
      handleClickCaptureAt(
        event,
        event.clientX,
        event.clientY,
        getEventTargetElement(event, callbacksRef.current.pierceShadowDom)
      )
    }

    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (event.isComposing) {
        return
      }

      if (noteDraftRef.current !== null) {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          handleNoteCancel()
        }
        return
      }

      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (dragSessionRef.current !== null) {
          dragSessionRef.current = null
          setMarqueeRect(null)
          return
        }
        callbacksRef.current.setActive(false)
        return
      }

      const currentHover = hoverStateRef.current
      if (currentHover === null || !callbacksRef.current.canElement) {
        return
      }

      if (event.key === 'Enter') {
        if (currentHover.virtualItem !== undefined) {
          event.preventDefault()
          event.stopPropagation()
          event.stopImmediatePropagation()
          beginPickItem(currentHover.virtualItem)
          return
        }
        if (currentHover.element !== undefined && currentHover.element.isConnected) {
          event.preventDefault()
          event.stopPropagation()
          event.stopImmediatePropagation()
          beginPickDomElement(currentHover.element)
        }
        return
      }

      if (
        currentHover.virtualItem !== undefined ||
        currentHover.element === undefined ||
        !currentHover.element.isConnected
      ) {
        return
      }

      const rootEl = getRootElement()

      if (event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        const parent = walkDomHierarchy(
          currentHover.element,
          'parent',
          rootEl,
          callbacksRef.current.filter,
          {
            ignoreSelector: callbacksRef.current.ignoreSelector,
            pierceShadowDom: callbacksRef.current.pierceShadowDom
          }
        )
        if (parent !== null) {
          childStackRef.current.push(currentHover.element)
          keyboardNavActiveRef.current = true
          const nextHover = createDomHoverState(parent, getElementBoundingBox(parent))
          hoverStateRef.current = nextHover
          setHoverState(nextHover)
        }
        return
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault()
        event.stopPropagation()
        const stack = childStackRef.current
        const preferredChild = stack.length > 0 ? (stack[stack.length - 1] ?? null) : null
        const child = walkDomHierarchy(
          currentHover.element,
          'child',
          rootEl,
          callbacksRef.current.filter,
          {
            ignoreSelector: callbacksRef.current.ignoreSelector,
            preferredChild,
            pierceShadowDom: callbacksRef.current.pierceShadowDom
          }
        )
        if (child !== null) {
          if (preferredChild !== null && child === preferredChild) {
            stack.pop()
          }
          keyboardNavActiveRef.current = true
          const nextHover = createDomHoverState(child, getElementBoundingBox(child))
          hoverStateRef.current = nextHover
          setHoverState(nextHover)
        }
      }
    }

    document.addEventListener('pointermove', onPointerMove, { capture: true, passive: true })
    document.addEventListener('mousemove', onMouseMove, { capture: true, passive: true })
    document.addEventListener('pointerdown', onPointerDown, { capture: true })
    document.addEventListener('mousedown', onMouseDown, { capture: true })
    document.addEventListener('pointerup', onPointerUp, { capture: true })
    document.addEventListener('mouseup', onMouseUp, { capture: true })
    document.addEventListener('pointercancel', handlePointerCancel, { capture: true })
    document.addEventListener('click', onClickCapture, { capture: true })
    document.addEventListener('keydown', onKeyDownCapture, { capture: true })

    // Bridge events inside same-origin iframes so hovering, marquee dragging, and clicking align with the top viewport.
    let disposed = false
    const iframeCleanups: Array<() => void> = []
    if (pierceShadowDom) {
      const scopeNode = getRootElement() ?? document
      const frames = scopeNode.querySelectorAll('iframe')

      const bindFrame = (frame: HTMLIFrameElement) => {
        let detachDoc: (() => void) | null = null

        const detachCurrentDoc = () => {
          if (detachDoc !== null) {
            const fn = detachDoc
            detachDoc = null
            fn()
          }
        }

        const attachCurrentDoc = () => {
          detachCurrentDoc()
          if (
            disposed ||
            !frame.isConnected ||
            isHardIgnoredElement(frame, callbacksRef.current.ignoreSelector)
          ) {
            return
          }
          const frameDoc = getIframeContentDocument(frame)
          if (frameDoc === null) {
            return
          }

          const translatePoint = (event: MouseEvent) => {
            const frameRect = getElementBoundingBox(frame)
            return {
              x: event.clientX + frameRect.left + frame.clientLeft,
              y: event.clientY + frameRect.top + frame.clientTop
            }
          }
          const onFramePointerMove = (event: MouseEvent) => {
            const pt = translatePoint(event)
            handleMoveAt('pointer', pt.x, pt.y, getEventTargetElement(event, true))
          }
          const onFrameMouseMove = (event: MouseEvent) => {
            const pt = translatePoint(event)
            handleMoveAt('mouse', pt.x, pt.y, getEventTargetElement(event, true))
          }
          const onFramePointerDown = (event: MouseEvent) => {
            const pt = translatePoint(event)
            handleDownAt('pointer', event, pt.x, pt.y, getEventTargetElement(event, true))
          }
          const onFrameMouseDown = (event: MouseEvent) => {
            const pt = translatePoint(event)
            handleDownAt('mouse', event, pt.x, pt.y, getEventTargetElement(event, true))
          }
          const onFramePointerUp = (event: MouseEvent) => {
            const pt = translatePoint(event)
            handleUpAt('pointer', event, pt.x, pt.y, getEventTargetElement(event, true))
          }
          const onFrameMouseUp = (event: MouseEvent) => {
            const pt = translatePoint(event)
            handleUpAt('mouse', event, pt.x, pt.y, getEventTargetElement(event, true))
          }
          const onFrameClick = (event: MouseEvent) => {
            const pt = translatePoint(event)
            handleClickCaptureAt(event, pt.x, pt.y, getEventTargetElement(event, true))
          }

          const removers: Array<() => void> = []
          const bindDocListener = <K extends keyof DocumentEventMap>(
            type: K,
            listener: (event: DocumentEventMap[K]) => void,
            options: AddEventListenerOptions
          ) => {
            try {
              frameDoc.addEventListener(type, listener, options)
              removers.push(() => {
                try {
                  frameDoc.removeEventListener(type, listener, { capture: options.capture })
                } catch {
                  // Why: An iframe may navigate cross-origin while active so removeEventListener throws SecurityError; isolate so remaining cleanups and cancelPendingPointerRaf still run.
                }
              })
            } catch {
              // Why: An iframe can navigate cross-origin between reading contentDocument and attaching listeners, throwing SecurityError.
            }
          }

          bindDocListener('pointermove', onFramePointerMove, { capture: true, passive: true })
          bindDocListener('mousemove', onFrameMouseMove, { capture: true, passive: true })
          bindDocListener('pointerdown', onFramePointerDown, { capture: true })
          bindDocListener('mousedown', onFrameMouseDown, { capture: true })
          bindDocListener('pointerup', onFramePointerUp, { capture: true })
          bindDocListener('mouseup', onFrameMouseUp, { capture: true })
          bindDocListener('pointercancel', handlePointerCancel, { capture: true })
          bindDocListener('click', onFrameClick, { capture: true })
          bindDocListener('keydown', onKeyDownCapture, { capture: true })

          if (removers.length > 0) {
            detachDoc = () => {
              for (const remove of removers) {
                remove()
              }
            }
          }
        }

        attachCurrentDoc()
        frame.addEventListener('load', attachCurrentDoc)

        iframeCleanups.push(() => {
          frame.removeEventListener('load', attachCurrentDoc)
          detachCurrentDoc()
        })
      }

      for (const frame of Array.from(frames)) {
        if (isHardIgnoredElement(frame, callbacksRef.current.ignoreSelector)) {
          continue
        }
        bindFrame(frame)
      }
    }

    return () => {
      disposed = true
      document.removeEventListener('pointermove', onPointerMove, { capture: true })
      document.removeEventListener('mousemove', onMouseMove, { capture: true })
      document.removeEventListener('pointerdown', onPointerDown, { capture: true })
      document.removeEventListener('mousedown', onMouseDown, { capture: true })
      document.removeEventListener('pointerup', onPointerUp, { capture: true })
      document.removeEventListener('mouseup', onMouseUp, { capture: true })
      document.removeEventListener('pointercancel', handlePointerCancel, { capture: true })
      document.removeEventListener('click', onClickCapture, { capture: true })
      document.removeEventListener('keydown', onKeyDownCapture, { capture: true })
      for (const cleanupIframe of iframeCleanups) {
        cleanupIframe()
      }
      cancelPendingPointerRaf()
    }
  }, [
    isActive,
    pierceShadowDom,
    beginPickDomElement,
    beginPickItem,
    beginPickPinAt,
    beginPickRegionRect,
    cancelPendingPointerRaf,
    getReferenceBounds,
    getRootElement,
    handleNoteCancel
  ])

  const shouldShowSelections = showSelections && items.length > 0
  const shouldRenderOverlay = isActive || shouldShowSelections

  // Scroll, resize, and container ResizeObserver synchronization so normalized regions/pins & DOM boxes stay pixel-locked.
  useEffect(() => {
    if (!shouldRenderOverlay || typeof window === 'undefined') {
      return
    }

    const syncRects = () => {
      const currentHover = hoverStateRef.current
      if (currentHover !== null && currentHover.element !== undefined) {
        if (currentHover.element.isConnected) {
          const nextRect = getElementBoundingBox(currentHover.element)
          if (!rectsEqual(currentHover.rect, nextRect)) {
            const updated = { ...currentHover, rect: nextRect }
            hoverStateRef.current = updated
            setHoverState(updated)
          }
        } else {
          hoverStateRef.current = null
          setHoverState(null)
        }
      }

      const currentDraft = noteDraftRef.current
      if (currentDraft !== null) {
        let nextDraftRect: AnnotatorRect | null = null
        if (currentDraft.element !== undefined && currentDraft.element.isConnected) {
          nextDraftRect = getElementBoundingBox(currentDraft.element)
        } else if (currentDraft.snapshot.normalizedRect !== undefined) {
          const rootEl = getRootElement()
          const refBounds = rootEl !== null ? getElementBoundingBox(rootEl) : getReferenceBounds()
          if (refBounds.width > 0 && refBounds.height > 0) {
            nextDraftRect = projectNormalizedRect(currentDraft.snapshot.normalizedRect, refBounds)
          }
        }
        if (nextDraftRect !== null && !rectsEqual(currentDraft.rect, nextDraftRect)) {
          const updated = { ...currentDraft, rect: nextDraftRect }
          noteDraftRef.current = updated
          setNoteDraft(updated)
        }
      }

      if (itemsRef.current.length > 0) {
        setLayoutTick((tick) => tick + 1)
      }
    }

    const scheduleSync = () => {
      if (syncRafRef.current !== null) {
        return
      }
      if (typeof window.requestAnimationFrame === 'function') {
        syncRafRef.current = window.requestAnimationFrame(() => {
          syncRafRef.current = null
          syncRects()
        })
      } else {
        syncRects()
      }
    }

    window.addEventListener('scroll', scheduleSync, { capture: true, passive: true })
    window.addEventListener('resize', scheduleSync, { passive: true })

    let resizeObserver: ResizeObserver | null = null
    const containerEl = containerRef?.current ?? null
    if (containerEl !== null && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleSync)
      resizeObserver.observe(containerEl)
    }

    return () => {
      window.removeEventListener('scroll', scheduleSync, { capture: true })
      window.removeEventListener('resize', scheduleSync)
      resizeObserver?.disconnect()
      if (syncRafRef.current !== null) {
        window.cancelAnimationFrame(syncRafRef.current)
        syncRafRef.current = null
      }
    }
  }, [shouldRenderOverlay, containerRef, getReferenceBounds, getRootElement])

  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800

  // Compute live viewport positions for persistent selection boxes and pins, re-projecting normalizedRect on scroll/resize/zoom.
  const renderedSelections = useMemo(() => {
    void layoutTick
    if (!shouldShowSelections) {
      return []
    }
    const doc = typeof document !== 'undefined' ? document : null
    const rootEl = containerRef?.current ?? null
    const containerBounds = rootEl !== null ? getElementBoundingBox(rootEl) : null
    const hasContainerBounds =
      containerBounds !== null && containerBounds.width > 0 && containerBounds.height > 0
    const viewportBounds: AnnotatorRect = { left: 0, top: 0, width: viewportW, height: viewportH }

    return items.map((item, idx) => {
      let rect = item.rect
      if (item.kind === 'region' || item.kind === 'pin') {
        if (item.normalizedRect !== undefined) {
          const targetBounds = hasContainerBounds ? containerBounds : viewportBounds
          if (targetBounds.width > 0 && targetBounds.height > 0) {
            rect = projectNormalizedRect(item.normalizedRect, targetBounds)
          }
        }
      } else if (item.element && item.element.isConnected) {
        rect = getElementBoundingBox(item.element)
      } else if (item.normalizedRect !== undefined && hasContainerBounds) {
        rect = projectNormalizedRect(item.normalizedRect, containerBounds)
      } else if (doc !== null && item.selector) {
        try {
          const liveEl = doc.querySelector(item.selector)
          if (liveEl !== null) {
            rect = getElementBoundingBox(liveEl)
          }
        } catch {
          // Why: Virtual or cross-boundary selectors (`>>>`, `pdf://`) are not standard querySelector strings; fall back to stored rect.
        }
      }
      const shortLabel = formatItemShortLabel(item, labels, idx + 1)
      return { item, index: idx + 1, rect, shortLabel }
    })
  }, [shouldShowSelections, items, layoutTick, containerRef, viewportW, viewportH, labels])

  const activeDraftKind = noteDraft?.snapshot.kind ?? null
  const activeElementHighlight =
    noteDraft !== null && activeDraftKind === 'element'
      ? {
          label:
            noteDraft.element !== undefined
              ? formatElementLabel(noteDraft.element)
              : formatItemShortLabel(noteDraft.snapshot, labels, items.length + 1),
          componentHint: noteDraft.snapshot.componentHint,
          rect: noteDraft.rect,
          pinned: true
        }
      : noteDraft === null && marqueeRect === null && hoverState !== null
        ? {
            label: hoverState.label,
            componentHint: hoverState.componentHint,
            rect: hoverState.rect,
            pinned: false
          }
        : null

  const activeMarquee =
    noteDraft !== null && activeDraftKind === 'region'
      ? { rect: noteDraft.rect, pinned: true }
      : marqueeRect !== null
        ? { rect: marqueeRect, pinned: false }
        : null

  const hoverBadgeRect =
    noteDraft === null ? (activeMarquee?.rect ?? activeElementHighlight?.rect ?? null) : null
  const hoverBadgePos =
    hoverBadgeRect !== null ? computeHoverBadgePosition(hoverBadgeRect, viewportW, viewportH) : null

  const isCustomPopover = renderPopover !== undefined
  const draftCapture = noteDraft?.snapshot.capture
  const shouldShowBuiltinPreview =
    !isCustomPopover &&
    showCapturePreview &&
    noteDraft !== null &&
    (Boolean(draftCapture?.dataUrl) ||
      capturing ||
      (noteDraft.snapshot.kind === 'region' && Boolean(draftCapture?.text)))

  const notePopoverPos =
    noteDraft !== null
      ? computePopoverPosition(
          noteDraft.rect,
          viewportW,
          viewportH,
          noteDraft.snapshot.kind === 'pin',
          shouldShowBuiltinPreview
        )
      : null

  const shortcutDisplay =
    typeof shortcut === 'string' && shortcut.trim().length > 0 ? shortcut.trim() : ''
  const isNoteEmpty = noteText.trim().length === 0

  const toolbarStatusText =
    activeMarquee !== null && !activeMarquee.pinned
      ? `${labels.regionLabel} · ${Math.round(activeMarquee.rect.width)}×${Math.round(activeMarquee.rect.height)}`
      : hoverState !== null
        ? hoverState.label
        : labels.toolbarHint

  const toolbarHints: string[] = []
  if (canRegion) {
    toolbarHints.push(labels.dragHint)
  }
  if (canElement) {
    toolbarHints.push(labels.parentChildHint)
  } else if (canPin) {
    toolbarHints.push(labels.pinHint)
  }
  toolbarHints.push(labels.exitHint)

  return (
    <div
      ref={ref}
      {...rest}
      dir={stampedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : effectiveDensity}
      data-kumi-annotator-ignore=""
      data-kumi-annotator-ui=""
      data-slot="root"
      data-active={isActive ? 'true' : 'false'}
      data-mode={mode}
      className={cx(!unstyled && 'kumi-an-root', classNames?.root, className) || undefined}
      style={style}
    >
      {renderTrigger ? (
        renderTrigger({ active: isActive, toggle, count: items.length })
      ) : (
        <button
          type="button"
          data-slot="trigger"
          data-active={isActive ? 'true' : 'false'}
          aria-pressed={isActive}
          aria-label={labels.triggerAriaLabel}
          className={cx(!unstyled && 'kumi-an-trigger', classNames?.trigger) || undefined}
          onClick={toggle}
        >
          <Crosshair
            size={14}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-an-trigger-icon') || undefined}
          />
          <span className={cx(!unstyled && 'kumi-an-trigger-label') || undefined}>
            {isActive ? labels.triggerActiveLabel : labels.triggerLabel}
          </span>
          {items.length > 0 && (
            <span className={cx(!unstyled && 'kumi-an-trigger-count') || undefined}>
              {items.length}
            </span>
          )}
          {shortcutDisplay && !isActive && (
            <kbd className={cx(!unstyled && 'kumi-an-trigger-kbd') || undefined}>
              {shortcutDisplay}
            </kbd>
          )}
        </button>
      )}

      {shouldRenderOverlay && (
        <PortalAdapter unstyled={unstyled}>
          <div
            dir={stampedDir}
            role="region"
            aria-label={labels.overlayLabel}
            data-slot="overlay"
            data-active={isActive ? 'true' : 'false'}
            data-mode={mode}
            data-kumi-annotator-overlay=""
            data-kumi-annotator-ignore=""
            className={cx(!unstyled && 'kumi-an-overlay', classNames?.overlay) || undefined}
          >
            {/* Persistent numbered selection boxes, region frames, and circular point pins */}
            {renderedSelections.map(({ item, index, rect, shortLabel }) => {
              if (item.kind === 'pin') {
                return (
                  <div
                    key={item.id}
                    data-slot="pin-marker"
                    data-kind="pin"
                    data-index={index}
                    data-has-note={item.note ? 'true' : 'false'}
                    data-kumi-annotator-ignore=""
                    data-kumi-annotator-ui=""
                    className={
                      cx(!unstyled && 'kumi-an-pin-marker', classNames?.pinMarker) || undefined
                    }
                    style={{
                      top: rect.top,
                      left: rect.left
                    }}
                    title={item.note ?? shortLabel}
                  >
                    <span className={cx(!unstyled && 'kumi-an-pin-dot') || undefined}>{index}</span>
                    {item.note && (
                      <span
                        className={cx(!unstyled && 'kumi-an-pin-note-dot') || undefined}
                        aria-hidden="true"
                      />
                    )}
                    <button
                      type="button"
                      data-kumi-annotator-ignore=""
                      data-kumi-annotator-ui=""
                      aria-label={labels.removeSelection(index, shortLabel)}
                      className={cx(!unstyled && 'kumi-an-pin-remove') || undefined}
                      onClick={(event) => {
                        event.stopPropagation()
                        handleRemoveSelection(item.id)
                      }}
                    >
                      <X size={10} aria-hidden="true" />
                    </button>
                  </div>
                )
              }

              const badgePos = computeSelectionBadgePosition(rect, viewportW, viewportH)
              return (
                <div key={item.id}>
                  <div
                    data-slot="selection-box"
                    data-kind={item.kind}
                    data-index={index}
                    className={
                      cx(!unstyled && 'kumi-an-selection-box', classNames?.selectionBox) ||
                      undefined
                    }
                    style={{
                      top: rect.top,
                      left: rect.left,
                      width: rect.width,
                      height: rect.height
                    }}
                  />
                  <div
                    data-slot="selection-badge"
                    data-kind={item.kind}
                    data-index={index}
                    data-placement={badgePos.placement}
                    data-kumi-annotator-ignore=""
                    data-kumi-annotator-ui=""
                    className={
                      cx(!unstyled && 'kumi-an-selection-badge', classNames?.selectionBadge) ||
                      undefined
                    }
                    style={{
                      top: badgePos.top,
                      left: badgePos.left
                    }}
                  >
                    <span className={cx(!unstyled && 'kumi-an-selection-num') || undefined}>
                      {index}
                    </span>
                    <span className={cx(!unstyled && 'kumi-an-selection-tag') || undefined}>
                      {shortLabel}
                    </span>
                    {item.note && (
                      <span
                        className={cx(!unstyled && 'kumi-an-selection-note-dot') || undefined}
                        title={item.note}
                      >
                        <MessageSquare size={10} aria-hidden="true" />
                      </span>
                    )}
                    <button
                      type="button"
                      data-kumi-annotator-ignore=""
                      data-kumi-annotator-ui=""
                      aria-label={labels.removeSelection(index, shortLabel)}
                      className={cx(!unstyled && 'kumi-an-selection-remove') || undefined}
                      onClick={(event) => {
                        event.stopPropagation()
                        handleRemoveSelection(item.id)
                      }}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )
            })}

            {/* Live magnetic element highlight frame */}
            {isActive && activeElementHighlight !== null && (
              <div
                data-slot="hover-box"
                data-pinned={activeElementHighlight.pinned ? 'true' : 'false'}
                className={cx(!unstyled && 'kumi-an-hover-box', classNames?.hoverBox) || undefined}
                style={{
                  top: activeElementHighlight.rect.top,
                  left: activeElementHighlight.rect.left,
                  width: activeElementHighlight.rect.width,
                  height: activeElementHighlight.rect.height
                }}
              />
            )}

            {/* Live free drag marquee box (and pinned marquee while writing a note) */}
            {isActive && activeMarquee !== null && (
              <div
                data-slot="marquee-box"
                data-pinned={activeMarquee.pinned ? 'true' : 'false'}
                className={
                  cx(!unstyled && 'kumi-an-marquee-box', classNames?.marqueeBox) || undefined
                }
                style={{
                  top: activeMarquee.rect.top,
                  left: activeMarquee.rect.left,
                  width: activeMarquee.rect.width,
                  height: activeMarquee.rect.height
                }}
              />
            )}

            {/* Live draft pin marker while writing a pin note */}
            {isActive && noteDraft !== null && noteDraft.snapshot.kind === 'pin' && (
              <div
                data-slot="pin-marker"
                data-kind="pin"
                data-draft="true"
                className={
                  cx(!unstyled && 'kumi-an-pin-marker', classNames?.pinMarker) || undefined
                }
                style={{
                  top: noteDraft.rect.top,
                  left: noteDraft.rect.left
                }}
              >
                <span className={cx(!unstyled && 'kumi-an-pin-dot') || undefined}>
                  {items.length + 1}
                </span>
              </div>
            )}

            {/* Live compact hover or marquee W×H pill badge (hidden while command capsule is open) */}
            {isActive && noteDraft === null && hoverBadgePos !== null && (
              <div
                data-slot="hover-badge"
                data-kind={activeMarquee !== null ? 'region' : 'element'}
                data-placement={hoverBadgePos.placement}
                className={
                  cx(!unstyled && 'kumi-an-hover-badge', classNames?.hoverBadge) || undefined
                }
                style={{
                  top: hoverBadgePos.top,
                  left: hoverBadgePos.left
                }}
              >
                {activeMarquee !== null ? (
                  <>
                    <span className={cx(!unstyled && 'kumi-an-badge-tag') || undefined}>
                      {labels.regionLabel}
                    </span>
                    <span
                      aria-hidden="true"
                      className={cx(!unstyled && 'kumi-an-badge-sep') || undefined}
                    >
                      ·
                    </span>
                    <span className={cx(!unstyled && 'kumi-an-badge-dims') || undefined}>
                      {Math.round(activeMarquee.rect.width)}×{Math.round(activeMarquee.rect.height)}
                    </span>
                  </>
                ) : (
                  activeElementHighlight !== null && (
                    <>
                      <span className={cx(!unstyled && 'kumi-an-badge-tag') || undefined}>
                        {activeElementHighlight.label}
                      </span>
                      {activeElementHighlight.componentHint &&
                        activeElementHighlight.componentHint !== activeElementHighlight.label && (
                          <span className={cx(!unstyled && 'kumi-an-badge-hint') || undefined}>
                            {activeElementHighlight.componentHint}
                          </span>
                        )}
                      <span
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-an-badge-sep') || undefined}
                      >
                        ·
                      </span>
                      <span className={cx(!unstyled && 'kumi-an-badge-dims') || undefined}>
                        {Math.round(activeElementHighlight.rect.width)}×
                        {Math.round(activeElementHighlight.rect.height)}
                      </span>
                    </>
                  )
                )}
              </div>
            )}

            {/* Opaque elevated Floating Command Capsule OR host-provided custom renderPopover */}
            {isActive && noteDraft !== null && notePopoverPos !== null && (
              <div
                role="dialog"
                aria-label={labels.notePopoverLabel}
                data-slot="note-popover"
                data-kind={noteDraft.snapshot.kind}
                data-placement={notePopoverPos.placement}
                data-custom={isCustomPopover ? 'true' : undefined}
                data-kumi-annotator-ignore=""
                data-kumi-annotator-ui=""
                className={
                  cx(!unstyled && 'kumi-an-note-popover', classNames?.notePopover) || undefined
                }
                style={{
                  top: notePopoverPos.top,
                  left: notePopoverPos.left
                }}
              >
                {renderPopover ? (
                  renderPopover({
                    item: noteDraft.snapshot,
                    capturing,
                    note: noteText,
                    setNote: handleNoteTextChange,
                    submit: submitNoteDraft,
                    cancel: handleNoteCancel
                  })
                ) : (
                  <>
                    <div className={cx(!unstyled && 'kumi-an-note-header') || undefined}>
                      <span className={cx(!unstyled && 'kumi-an-note-tag') || undefined}>
                        {formatDraftHeaderLabel(noteDraft, labels, items.length + 1)}
                      </span>
                      <span className={cx(!unstyled && 'kumi-an-note-dims') || undefined}>
                        {formatDraftMeta(noteDraft)}
                      </span>
                      <button
                        type="button"
                        aria-label={labels.cancel}
                        className={cx(!unstyled && 'kumi-an-note-close') || undefined}
                        onClick={handleNoteCancel}
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </div>
                    {shouldShowBuiltinPreview && (
                      <div
                        data-slot="capture-preview"
                        data-capturing={capturing ? 'true' : 'false'}
                        className={
                          cx(!unstyled && 'kumi-an-capture-preview', classNames?.capturePreview) ||
                          undefined
                        }
                      >
                        {draftCapture?.dataUrl ? (
                          <img
                            src={draftCapture.dataUrl}
                            alt={labels.capturePreviewAlt}
                            className={cx(!unstyled && 'kumi-an-capture-thumb') || undefined}
                          />
                        ) : capturing ? (
                          <span
                            aria-hidden="true"
                            className={cx(!unstyled && 'kumi-an-capture-spinner') || undefined}
                          >
                            <Loader2
                              size={13}
                              className={cx(!unstyled && 'kumi-an-spin') || undefined}
                            />
                          </span>
                        ) : null}
                        {(draftCapture?.text || draftCapture?.dataUrl) && (
                          <div className={cx(!unstyled && 'kumi-an-capture-meta') || undefined}>
                            {draftCapture.text && (
                              <span
                                className={cx(!unstyled && 'kumi-an-capture-text') || undefined}
                              >
                                {draftCapture.text}
                              </span>
                            )}
                            {draftCapture.dataUrl && (
                              <span
                                className={cx(!unstyled && 'kumi-an-capture-dims') || undefined}
                              >
                                {draftCapture.width !== undefined &&
                                draftCapture.height !== undefined
                                  ? `${formatCaptureMimeShort(draftCapture.mimeType)} · ${draftCapture.width}×${draftCapture.height}`
                                  : formatCaptureMimeShort(draftCapture.mimeType)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    <form
                      onSubmit={handleNoteSubmit}
                      className={cx(!unstyled && 'kumi-an-note-form') || undefined}
                    >
                      <input
                        ref={noteInputRef}
                        id={noteInputId}
                        type="text"
                        value={noteText}
                        onChange={(event) => handleNoteTextChange(event.target.value)}
                        onKeyDown={(event) => {
                          if (
                            event.key === 'Enter' &&
                            !event.shiftKey &&
                            !event.nativeEvent.isComposing
                          ) {
                            event.preventDefault()
                            submitNoteDraft()
                          }
                        }}
                        placeholder={labels.notePlaceholder}
                        aria-label={labels.noteInputLabel}
                        data-slot="note-input"
                        className={
                          cx(!unstyled && 'kumi-an-note-input', classNames?.noteInput) || undefined
                        }
                      />
                      <button
                        type="submit"
                        aria-label={labels.add}
                        data-empty={isNoteEmpty ? 'true' : 'false'}
                        className={cx(!unstyled && 'kumi-an-note-submit') || undefined}
                      >
                        <ArrowUp size={14} strokeWidth={2.25} aria-hidden="true" />
                      </button>
                    </form>
                  </>
                )}
              </div>
            )}

            {/* Calm bottom-center floating HUD toolbar while active */}
            {isActive && showToolbar && (
              <div
                role="toolbar"
                aria-label={labels.toolbarLabel}
                data-slot="toolbar"
                data-kumi-annotator-ignore=""
                data-kumi-annotator-ui=""
                className={cx(!unstyled && 'kumi-an-toolbar', classNames?.toolbar) || undefined}
              >
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-an-toolbar-dot') || undefined}
                />
                <span className={cx(!unstyled && 'kumi-an-toolbar-status') || undefined}>
                  {toolbarStatusText}
                </span>

                {toolbarHints.map((hint, idx) => (
                  <span
                    key={`${hint}-${idx}`}
                    className={cx(!unstyled && 'kumi-an-toolbar-group') || undefined}
                  >
                    <span
                      aria-hidden="true"
                      className={cx(!unstyled && 'kumi-an-toolbar-sep') || undefined}
                    >
                      {idx === 0 ? '|' : '·'}
                    </span>
                    <span className={cx(!unstyled && 'kumi-an-toolbar-hint') || undefined}>
                      {hint}
                    </span>
                  </span>
                ))}

                {(mode === 'multiple' || items.length > 0) && (
                  <span className={cx(!unstyled && 'kumi-an-toolbar-count') || undefined}>
                    {labels.selectedCount(items.length)}
                  </span>
                )}

                {items.length > 0 && (
                  <button
                    type="button"
                    className={cx(!unstyled && 'kumi-an-toolbar-btn') || undefined}
                    onClick={handleClearSelections}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    <span>{labels.clear}</span>
                  </button>
                )}

                {mode === 'multiple' ? (
                  <button
                    type="button"
                    className={cx(!unstyled && 'kumi-an-toolbar-btn-primary') || undefined}
                    onClick={handleDone}
                  >
                    <Check size={12} aria-hidden="true" />
                    <span>{labels.done}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={labels.exitHint}
                    className={cx(!unstyled && 'kumi-an-toolbar-close') || undefined}
                    onClick={handleDone}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        </PortalAdapter>
      )}
    </div>
  )
}

function createDomHoverState(el: Element, rect: AnnotatorRect): HoverTargetState {
  const hint =
    el.getAttribute('data-kumi-component')?.trim() ||
    el.getAttribute('data-component')?.trim() ||
    el.getAttribute('data-slot')?.trim() ||
    undefined
  return {
    element: el,
    label: formatElementLabel(el),
    ...(hint ? { componentHint: hint } : {}),
    rect
  }
}

function createVirtualHoverState(item: AnnotatorItem): HoverTargetState {
  const label = item.label || formatTagOrSelector(item) || item.id
  return {
    ...(item.element !== undefined ? { element: item.element } : {}),
    virtualItem: item,
    label,
    ...(item.componentHint ? { componentHint: item.componentHint } : {}),
    rect: item.rect
  }
}

function getEventTargetElement(event: Event, pierceShadowDom: boolean): Element | null {
  if (pierceShadowDom && typeof event.composedPath === 'function') {
    const path = event.composedPath()
    const first = path[0] ?? null
    const fromPath = getElementFromEventTarget(first)
    if (fromPath !== null) {
      return fromPath
    }
  }
  return getElementFromEventTarget(event.target)
}

function resolveEventTarget(
  clientX: number,
  clientY: number,
  eventEl: Element | null,
  options: FindPickableTargetOptions
): Element | null {
  if (eventEl !== null && isHardIgnoredElement(eventEl, options.ignoreSelector)) {
    return null
  }

  const doc = options.doc ?? (typeof document !== 'undefined' ? document : null)
  const hasHitTestApi =
    doc !== null &&
    (typeof doc.elementsFromPoint === 'function' || typeof doc.elementFromPoint === 'function')
  const hasRealCoords = clientX !== 0 || clientY !== 0

  if (hasHitTestApi && hasRealCoords) {
    const hit = findPickableTarget(clientX, clientY, options)
    if (hit !== null) {
      return hit
    }
    if (
      eventEl !== null &&
      typeof doc.elementsFromPoint === 'function' &&
      doc.elementsFromPoint(clientX, clientY).length === 0
    ) {
      return resolvePickableElement(eventEl, options)
    }
    return null
  }

  return resolvePickableElement(eventEl, options)
}

function findMatchingElementIndex(
  items: readonly AnnotatorItem[],
  el: Element | undefined,
  id: string,
  selector: string | undefined
): number {
  return items.findIndex(
    (item) =>
      item.kind === 'element' &&
      ((el !== undefined && item.element === el) ||
        item.id === id ||
        (selector !== undefined && selector.length > 0 && item.selector === selector))
  )
}

function applyOptionalNote(item: AnnotatorItem, note?: string): AnnotatorItem {
  if (note === undefined) {
    return item
  }
  const trimmed = note.trim()
  if (trimmed.length > 0) {
    return { ...item, note: trimmed }
  }
  const { note: _removed, ...rest } = item
  return rest
}

function hasCaptureData(capture: AnnotatorCapture | null | undefined): capture is AnnotatorCapture {
  if (capture === null || capture === undefined) {
    return false
  }
  return (
    capture.dataUrl !== undefined ||
    capture.blob !== undefined ||
    capture.text !== undefined ||
    capture.html !== undefined
  )
}

function applyOptionalCapture(
  item: AnnotatorItem,
  capture: AnnotatorCapture | null | undefined
): AnnotatorItem {
  if (!hasCaptureData(capture)) {
    return item
  }
  const merged: AnnotatorCapture = {
    ...item.capture,
    ...(capture.dataUrl !== undefined ? { dataUrl: capture.dataUrl } : {}),
    ...(capture.blob !== undefined ? { blob: capture.blob } : {}),
    ...(capture.mimeType !== undefined ? { mimeType: capture.mimeType } : {}),
    ...(capture.width !== undefined ? { width: capture.width } : {}),
    ...(capture.height !== undefined ? { height: capture.height } : {}),
    ...(capture.text !== undefined ? { text: capture.text } : {}),
    ...(capture.html !== undefined ? { html: capture.html } : {})
  }
  return { ...item, capture: merged }
}

function isPromiseLike<T>(value: T | PromiseLike<T>): value is PromiseLike<T> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    'then' in value &&
    typeof value.then === 'function'
  )
}

function formatCaptureMimeShort(mimeType: string | undefined): string {
  if (!mimeType) {
    return 'IMG'
  }
  const slash = mimeType.indexOf('/')
  const subtype = (slash >= 0 ? mimeType.slice(slash + 1) : mimeType).split('+')[0]?.trim()
  return subtype ? subtype.toUpperCase() : 'IMG'
}

function formatTagOrSelector(item: AnnotatorItem): string {
  if (item.tagName) {
    if (item.idAttr) {
      return `${item.tagName}#${item.idAttr}`
    }
    const firstClass = item.classList?.[0]
    if (firstClass !== undefined) {
      return `${item.tagName}.${firstClass}`
    }
    return item.tagName
  }
  return item.selector ?? ''
}

function formatItemShortLabel(item: AnnotatorItem, labels: AnnotatorLabels, index: number): string {
  if (item.kind === 'region') {
    return item.label || labels.regionLabel
  }
  if (item.kind === 'pin') {
    return item.label || labels.pinLabel(index)
  }
  if (item.label) {
    return item.label
  }
  return formatTagOrSelector(item) || item.id
}

function formatDraftHeaderLabel(
  draft: NoteDraftState,
  labels: AnnotatorLabels,
  nextIndex: number
): string {
  if (draft.snapshot.kind === 'region') {
    return draft.snapshot.label || labels.regionLabel
  }
  if (draft.snapshot.kind === 'pin') {
    return draft.snapshot.label || labels.pinLabel(nextIndex)
  }
  if (draft.element !== undefined) {
    return `<${formatElementLabel(draft.element)}>`
  }
  if (draft.snapshot.tagName) {
    return `<${formatTagOrSelector(draft.snapshot)}>`
  }
  return draft.snapshot.label || draft.snapshot.selector || draft.snapshot.id
}

function formatDraftMeta(draft: NoteDraftState): string {
  if (draft.snapshot.kind === 'pin') {
    if (draft.snapshot.normalizedRect !== undefined) {
      const px = Math.round(draft.snapshot.normalizedRect.x * 100)
      const py = Math.round(draft.snapshot.normalizedRect.y * 100)
      return `${px}%, ${py}%`
    }
    return `${Math.round(draft.rect.left)}, ${Math.round(draft.rect.top)}`
  }
  return `${Math.round(draft.rect.width)}×${Math.round(draft.rect.height)}`
}

function rectsEqual(a: AnnotatorRect, b: AnnotatorRect): boolean {
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
}

function computeHoverBadgePosition(
  rect: AnnotatorRect,
  viewportW: number,
  viewportH: number
): PositionedPlacement {
  const left = clamp(
    rect.left,
    VIEWPORT_EDGE_PAD,
    Math.max(VIEWPORT_EDGE_PAD, viewportW - HOVER_BADGE_EST_WIDTH - VIEWPORT_EDGE_PAD)
  )

  const topAbove = rect.top - HOVER_BADGE_HEIGHT - HOVER_BADGE_GAP
  if (topAbove >= VIEWPORT_EDGE_PAD) {
    return { top: topAbove, left, placement: 'top' }
  }

  const topBelow = rect.top + rect.height + HOVER_BADGE_GAP
  if (topBelow + HOVER_BADGE_HEIGHT <= viewportH - VIEWPORT_EDGE_PAD) {
    return { top: topBelow, left, placement: 'bottom' }
  }

  return {
    top: clamp(
      rect.top + HOVER_BADGE_GAP,
      VIEWPORT_EDGE_PAD,
      Math.max(VIEWPORT_EDGE_PAD, viewportH - HOVER_BADGE_HEIGHT - VIEWPORT_EDGE_PAD)
    ),
    left,
    placement: 'inside'
  }
}

function computeSelectionBadgePosition(
  rect: AnnotatorRect,
  viewportW: number,
  viewportH: number
): PositionedPlacement {
  const left = clamp(
    rect.left,
    VIEWPORT_EDGE_PAD,
    Math.max(VIEWPORT_EDGE_PAD, viewportW - SELECTION_BADGE_EST_WIDTH - VIEWPORT_EDGE_PAD)
  )
  const topAbove = rect.top - SELECTION_BADGE_HEIGHT - 4
  if (topAbove >= VIEWPORT_EDGE_PAD) {
    return { top: topAbove, left, placement: 'top' }
  }
  return {
    top: clamp(
      rect.top + 4,
      VIEWPORT_EDGE_PAD,
      Math.max(VIEWPORT_EDGE_PAD, viewportH - SELECTION_BADGE_HEIGHT - VIEWPORT_EDGE_PAD)
    ),
    left,
    placement: 'inside'
  }
}

function computePopoverPosition(
  rect: AnnotatorRect,
  viewportW: number,
  viewportH: number,
  isPin: boolean,
  hasCapturePreview: boolean
): PositionedPlacement {
  const pad = 12
  const gap = isPin ? PIN_POPOVER_CLEARANCE : NOTE_POPOVER_GAP
  const estHeight =
    NOTE_POPOVER_EST_HEIGHT + (hasCapturePreview ? NOTE_POPOVER_PREVIEW_EXTRA_HEIGHT : 0)
  const anchorLeft = isPin ? rect.left - 24 : rect.left
  const left = clamp(anchorLeft, pad, Math.max(pad, viewportW - NOTE_POPOVER_WIDTH - pad))
  const topBelow = rect.top + rect.height + gap
  if (topBelow + estHeight <= viewportH - pad) {
    return { top: topBelow, left, placement: 'bottom' }
  }
  const topAbove = rect.top - gap - estHeight
  if (topAbove >= pad) {
    return { top: topAbove, left, placement: 'top' }
  }
  return {
    top: clamp(topBelow, pad, Math.max(pad, viewportH - estHeight - pad)),
    left,
    placement: 'inside'
  }
}
