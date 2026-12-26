'use client'
// Studio-grade DOM, Shadow DOM, iframe & virtual file-region Element Picker with hover overlay, keyboard traversal, click interception, Codex floating command capsule, and custom popover slot (L2 shell domain).
import { ArrowUp, Check, Crosshair, MessageSquare, Trash2, X } from 'lucide-react'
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
import {
  extractElementSnapshot,
  findPickableTarget,
  formatElementLabel,
  getElementBoundingBox,
  getElementFromEventTarget,
  getIframeContentDocument,
  isEditableEventTarget,
  isElementWithinRoot,
  isHardIgnoredElement,
  matchesShortcut,
  resolvePickableElement,
  walkDomHierarchy
} from './domUtils.js'
import {
  DEFAULT_ELEMENT_PICKER_LABELS,
  type ElementBoundingBox,
  type ElementPickerLabels,
  type ElementPickerProps,
  type ElementPickItem,
  type FindPickableTargetOptions
} from './types.js'

const EMPTY_SELECTIONS: readonly ElementPickItem[] = []
const HOVER_BADGE_HEIGHT = 23
const HOVER_BADGE_GAP = 6
const HOVER_BADGE_EST_WIDTH = 220
const SELECTION_BADGE_HEIGHT = 22
const SELECTION_BADGE_EST_WIDTH = 180
const NOTE_POPOVER_WIDTH = 344
const NOTE_POPOVER_EST_HEIGHT = 86
const NOTE_POPOVER_GAP = 10
const VIEWPORT_EDGE_PAD = 8

interface HoverTargetState {
  readonly element?: Element
  readonly virtualItem?: ElementPickItem
  readonly label: string
  readonly componentHint?: string
  readonly rect: ElementBoundingBox
}

interface NoteDraftState {
  readonly element?: Element
  readonly virtualItem?: ElementPickItem
  readonly snapshot: ElementPickItem
  readonly rect: ElementBoundingBox
}

interface PendingPointerSample {
  readonly x: number
  readonly y: number
  readonly target: Element | null
}

type BadgePlacement = 'top' | 'bottom' | 'inside'

interface PositionedPlacement {
  readonly top: number
  readonly left: number
  readonly placement: BadgePlacement
}

export function ElementPicker(props: ElementPickerProps): ReactNode {
  const {
    active: controlledActive,
    defaultActive = false,
    onActiveChange,
    mode = 'single',
    selected: controlledSelected,
    defaultSelected = EMPTY_SELECTIONS,
    onSelectedChange,
    onPick,
    annotatable,
    containerRef,
    filter,
    ignoreSelector,
    pierceShadowDom = true,
    hitTest,
    shortcut,
    showToolbar = true,
    showSelections,
    renderTrigger,
    renderPopover,
    labels: customLabels,
    unstyled = false,
    classNames,
    className,
    style,
    ref,
    ...rest
  } = props

  const isAnnotatable = annotatable ?? renderPopover !== undefined

  const rawId = useId()
  const noteInputId = sanitizeDomId('kumi-ep-note', rawId)
  const { dir: providerDir, density: providerDensity } = useKumi()
  const explicitDir = rest.dir === 'rtl' || rest.dir === 'ltr' ? rest.dir : undefined
  const stampedDir = explicitDir ?? (providerDir === 'rtl' ? 'rtl' : undefined)

  const labels = useMemo<ElementPickerLabels>(
    () => ({ ...DEFAULT_ELEMENT_PICKER_LABELS, ...customLabels }),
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

  // Controlled / uncontrolled selected items
  const [uncontrolledSelected, setUncontrolledSelected] =
    useState<readonly ElementPickItem[]>(defaultSelected)
  const selectedItems = controlledSelected ?? uncontrolledSelected
  const updateSelected = useCallback(
    (next: readonly ElementPickItem[]) => {
      if (controlledSelected === undefined) {
        setUncontrolledSelected(next)
      }
      onSelectedChange?.(next)
    },
    [controlledSelected, onSelectedChange]
  )

  const [hoverState, setHoverState] = useState<HoverTargetState | null>(null)
  const [noteDraft, setNoteDraft] = useState<NoteDraftState | null>(null)
  const [noteText, setNoteText] = useState('')
  const [layoutTick, setLayoutTick] = useState(0)

  const noteInputRef = useRef<HTMLInputElement | null>(null)
  const noteTextRef = useRef('')
  const hoverStateRef = useRef<HoverTargetState | null>(null)
  const noteDraftRef = useRef<NoteDraftState | null>(null)
  const selectedItemsRef = useRef<readonly ElementPickItem[]>(selectedItems)
  const childStackRef = useRef<Element[]>([])
  const keyboardNavActiveRef = useRef(false)
  const pointerRafRef = useRef<number | null>(null)
  const pendingPointerRef = useRef<PendingPointerSample | null>(null)
  const syncRafRef = useRef<number | null>(null)

  const callbacksRef = useRef({
    onPick,
    filter,
    ignoreSelector,
    pierceShadowDom,
    hitTest,
    mode,
    isAnnotatable,
    setActive,
    updateSelected
  })

  useIsomorphicLayoutEffect(() => {
    hoverStateRef.current = hoverState
  }, [hoverState])

  useIsomorphicLayoutEffect(() => {
    noteDraftRef.current = noteDraft
  }, [noteDraft])

  useIsomorphicLayoutEffect(() => {
    selectedItemsRef.current = selectedItems
  }, [selectedItems])

  useIsomorphicLayoutEffect(() => {
    callbacksRef.current = {
      onPick,
      filter,
      ignoreSelector,
      pierceShadowDom,
      hitTest,
      mode,
      isAnnotatable,
      setActive,
      updateSelected
    }
  }, [
    onPick,
    filter,
    ignoreSelector,
    pierceShadowDom,
    hitTest,
    mode,
    isAnnotatable,
    setActive,
    updateSelected
  ])

  const getRootElement = useCallback((): Element | null => {
    return containerRef?.current ?? null
  }, [containerRef])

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

  const clearHoverAndDraft = useCallback(() => {
    cancelPendingPointerRaf()
    setHoverState(null)
    setNoteDraft(null)
    noteTextRef.current = ''
    setNoteText('')
    childStackRef.current = []
    keyboardNavActiveRef.current = false
  }, [cancelPendingPointerRaf])

  // Reset ephemeral hover and draft state whenever picking mode turns off.
  useEffect(() => {
    if (!isActive) {
      clearHoverAndDraft()
    }
  }, [isActive, clearHoverAndDraft])

  // Focus inline annotation input as soon as the built-in command capsule opens.
  useIsomorphicLayoutEffect(() => {
    if (noteDraft !== null) {
      noteInputRef.current?.focus()
    }
  }, [noteDraft])

  const commitSnapshot = useCallback(
    (snapshot: ElementPickItem, matchElement: Element | undefined, hadNoteStep: boolean) => {
      const {
        mode: currentMode,
        onPick: handlePick,
        setActive: changeActive,
        updateSelected: changeSelected
      } = callbacksRef.current
      const currentSelected = selectedItemsRef.current

      if (currentMode === 'multiple') {
        const existingIndex = findMatchingSelectionIndex(
          currentSelected,
          matchElement,
          snapshot.id,
          snapshot.selector
        )
        if (existingIndex >= 0 && !hadNoteStep) {
          // Clicking an already-picked item in non-annotatable multi mode toggles it off cleanly.
          const next = currentSelected.filter((_, index) => index !== existingIndex)
          changeSelected(next)
          return
        }
        handlePick?.(snapshot)
        if (existingIndex >= 0) {
          const next = currentSelected.map((item, index) =>
            index === existingIndex ? snapshot : item
          )
          changeSelected(next)
        } else {
          changeSelected([...currentSelected, snapshot])
        }
        return
      }

      handlePick?.(snapshot)
      changeSelected([snapshot])
      changeActive(false)
    },
    []
  )

  const commitPickedElement = useCallback(
    (el: Element, note?: string) => {
      const rootEl = getRootElement()
      const snapshot = extractElementSnapshot(el, { root: rootEl, note })
      commitSnapshot(snapshot, el, note !== undefined)
    },
    [commitSnapshot, getRootElement]
  )

  const commitPickedVirtualItem = useCallback(
    (item: ElementPickItem, note?: string) => {
      const snapshot = applyOptionalNote(item, note)
      commitSnapshot(snapshot, item.element, note !== undefined)
    },
    [commitSnapshot]
  )

  const beginPickTarget = useCallback(
    (el: Element) => {
      cancelPendingPointerRaf()
      if (!callbacksRef.current.isAnnotatable) {
        commitPickedElement(el)
        return
      }
      const rootEl = getRootElement()
      const snapshot = extractElementSnapshot(el, { root: rootEl })
      const existing = selectedItemsRef.current.find(
        (item) => item.element === el || item.selector === snapshot.selector
      )
      setNoteDraft({
        element: el,
        snapshot,
        rect: snapshot.rect
      })
      handleNoteTextChange(existing?.note ?? '')
    },
    [cancelPendingPointerRaf, commitPickedElement, getRootElement, handleNoteTextChange]
  )

  const beginPickVirtualItem = useCallback(
    (item: ElementPickItem) => {
      cancelPendingPointerRaf()
      if (!callbacksRef.current.isAnnotatable) {
        commitPickedVirtualItem(item)
        return
      }
      const existing = selectedItemsRef.current.find(
        (entry) =>
          entry.id === item.id ||
          (item.selector.length > 0 && entry.selector === item.selector) ||
          (item.element !== undefined && entry.element === item.element)
      )
      setNoteDraft({
        ...(item.element !== undefined ? { element: item.element } : {}),
        virtualItem: item,
        snapshot: item,
        rect: item.rect
      })
      handleNoteTextChange(existing?.note ?? item.note ?? '')
    },
    [cancelPendingPointerRaf, commitPickedVirtualItem, handleNoteTextChange]
  )

  const handleNoteCancel = useCallback(() => {
    cancelPendingPointerRaf()
    setNoteDraft(null)
    handleNoteTextChange('')
  }, [cancelPendingPointerRaf, handleNoteTextChange])

  const submitNoteDraft = useCallback(
    (noteOverride?: string) => {
      const draft = noteDraftRef.current
      if (draft === null) {
        return
      }
      const rawNote = noteOverride !== undefined ? noteOverride : noteTextRef.current
      const trimmed = rawNote.trim()
      cancelPendingPointerRaf()
      setNoteDraft(null)
      handleNoteTextChange('')
      if (draft.virtualItem !== undefined) {
        commitPickedVirtualItem(draft.virtualItem, trimmed)
      } else if (draft.element !== undefined) {
        commitPickedElement(draft.element, trimmed)
      }
    },
    [cancelPendingPointerRaf, commitPickedElement, commitPickedVirtualItem, handleNoteTextChange]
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
      const next = selectedItemsRef.current.filter((item) => item.id !== id)
      updateSelected(next)
    },
    [updateSelected]
  )

  const handleClearSelections = useCallback(() => {
    updateSelected([])
  }, [updateSelected])

  const handleDone = useCallback(() => {
    setActive(false)
  }, [setActive])

  // Global keyboard shortcut toggle (`shortcut` prop).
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

  // Scoped crosshair cursor while actively picking (and not typing a note).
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

  // Active picking interaction listeners: rAF-throttled pointermove, capture click interception, Shadow DOM/iframe bridging, hitTest, and keyboard UX.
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
      if (rawEl !== null) {
        return isElementWithinRoot(rootEl, rawEl)
      }
      return isPointWithinBox(x, y, getElementBoundingBox(rootEl))
    }

    const runVirtualHitTest = (
      x: number,
      y: number,
      rawEl: Element | null,
      options: FindPickableTargetOptions
    ): ElementPickItem | null => {
      const customHitTest = callbacksRef.current.hitTest
      if (customHitTest === undefined) {
        return null
      }
      if (rawEl !== null && isHardIgnoredElement(rawEl, options.ignoreSelector)) {
        return null
      }
      if (!isInsideScope(options.root ?? null, rawEl, x, y)) {
        return null
      }
      return customHitTest({ x, y })
    }

    const applyPointerSample = (sample: PendingPointerSample) => {
      if (noteDraftRef.current !== null) {
        return
      }
      const options = buildPickOptions()
      const virtualHit = runVirtualHitTest(sample.x, sample.y, sample.target, options)
      if (virtualHit !== null) {
        const prev = hoverStateRef.current
        if (
          prev !== null &&
          prev.virtualItem !== undefined &&
          prev.virtualItem.id === virtualHit.id &&
          prev.virtualItem.selector === virtualHit.selector &&
          boxesEqual(prev.rect, virtualHit.rect)
        ) {
          return
        }
        childStackRef.current = []
        keyboardNavActiveRef.current = false
        setHoverState(createVirtualHoverState(virtualHit))
        return
      }

      const candidate = resolveEventTarget(sample.x, sample.y, sample.target, options)
      if (candidate === null) {
        if (hoverStateRef.current !== null) {
          childStackRef.current = []
          keyboardNavActiveRef.current = false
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
        boxesEqual(prev.rect, nextRect)
      ) {
        return
      }
      if (prev === null || prev.element !== candidate || prev.virtualItem !== undefined) {
        childStackRef.current = []
        keyboardNavActiveRef.current = false
      }
      setHoverState(createHoverState(candidate, nextRect))
    }

    const schedulePointerSample = (sample: PendingPointerSample) => {
      if (pointerRafRef.current === null) {
        // Leading-edge update for zero-lag responsiveness, then coalesce subsequent moves to one update per animation frame.
        applyPointerSample(sample)
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          pointerRafRef.current = window.requestAnimationFrame(() => {
            pointerRafRef.current = null
            const queued = pendingPointerRef.current
            pendingPointerRef.current = null
            if (queued !== null) {
              applyPointerSample(queued)
            }
          })
        }
      } else {
        pendingPointerRef.current = sample
      }
    }

    const handlePointerDownAt = (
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
      const virtualHit = runVirtualHitTest(clientX, clientY, rawEl, options)
      if (virtualHit !== null) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const candidate = resolveEventTarget(clientX, clientY, rawEl, options)
      if (candidate !== null) {
        event.preventDefault()
        event.stopPropagation()
      }
    }

    const handleClickCaptureAt = (
      event: MouseEvent,
      clientX: number,
      clientY: number,
      rawEl: Element | null
    ) => {
      if (rawEl !== null && isHardIgnoredElement(rawEl)) {
        return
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

      const options = buildPickOptions()
      if (rawEl !== null && isHardIgnoredElement(rawEl, options.ignoreSelector)) {
        return
      }
      if (!isInsideScope(options.root ?? null, rawEl, clientX, clientY)) {
        return
      }

      let virtualHit = runVirtualHitTest(clientX, clientY, rawEl, options)
      if (
        virtualHit === null &&
        callbacksRef.current.hitTest !== undefined &&
        clientX === 0 &&
        clientY === 0 &&
        hoverStateRef.current?.virtualItem !== undefined
      ) {
        virtualHit = hoverStateRef.current.virtualItem
      }
      if (virtualHit !== null) {
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        beginPickVirtualItem(virtualHit)
        return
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
        target = resolveEventTarget(clientX, clientY, rawEl, options)
      }

      if (target === null) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      beginPickTarget(target)
    }

    const onPointerMove = (event: MouseEvent) => {
      if (noteDraftRef.current !== null) {
        return
      }
      schedulePointerSample({
        x: event.clientX,
        y: event.clientY,
        target: getEventTargetElement(event, callbacksRef.current.pierceShadowDom)
      })
    }

    const onPointerDown = (event: MouseEvent) => {
      handlePointerDownAt(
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
        callbacksRef.current.setActive(false)
        return
      }

      const currentHover = hoverStateRef.current
      if (currentHover === null) {
        return
      }

      if (event.key === 'Enter') {
        if (currentHover.virtualItem !== undefined) {
          event.preventDefault()
          event.stopPropagation()
          event.stopImmediatePropagation()
          beginPickVirtualItem(currentHover.virtualItem)
          return
        }
        if (currentHover.element !== undefined && currentHover.element.isConnected) {
          event.preventDefault()
          event.stopPropagation()
          event.stopImmediatePropagation()
          beginPickTarget(currentHover.element)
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
          setHoverState(createHoverState(parent, getElementBoundingBox(parent)))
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
          setHoverState(createHoverState(child, getElementBoundingBox(child)))
        }
      }
    }

    document.addEventListener('pointermove', onPointerMove, { capture: true, passive: true })
    document.addEventListener('mousemove', onPointerMove, { capture: true, passive: true })
    document.addEventListener('pointerdown', onPointerDown, { capture: true })
    document.addEventListener('mousedown', onPointerDown, { capture: true })
    document.addEventListener('click', onClickCapture, { capture: true })
    document.addEventListener('keydown', onKeyDownCapture, { capture: true })

    // Bridge events inside same-origin iframes so hovering and clicking nested document frames align with the top viewport.
    const iframeCleanups: Array<() => void> = []
    if (pierceShadowDom) {
      const scopeNode = getRootElement() ?? document
      const frames = scopeNode.querySelectorAll('iframe')
      for (const frame of Array.from(frames)) {
        if (isHardIgnoredElement(frame, callbacksRef.current.ignoreSelector)) {
          continue
        }
        const frameDoc = getIframeContentDocument(frame)
        if (frameDoc === null) {
          continue
        }
        const translatePoint = (event: MouseEvent) => {
          const frameRect = getElementBoundingBox(frame)
          return {
            x: event.clientX + frameRect.left + frame.clientLeft,
            y: event.clientY + frameRect.top + frame.clientTop
          }
        }
        const onFrameMove = (event: MouseEvent) => {
          if (noteDraftRef.current !== null) return
          const pt = translatePoint(event)
          schedulePointerSample({
            x: pt.x,
            y: pt.y,
            target: getEventTargetElement(event, true)
          })
        }
        const onFrameDown = (event: MouseEvent) => {
          const pt = translatePoint(event)
          handlePointerDownAt(event, pt.x, pt.y, getEventTargetElement(event, true))
        }
        const onFrameClick = (event: MouseEvent) => {
          const pt = translatePoint(event)
          handleClickCaptureAt(event, pt.x, pt.y, getEventTargetElement(event, true))
        }

        frameDoc.addEventListener('pointermove', onFrameMove, { capture: true, passive: true })
        frameDoc.addEventListener('mousemove', onFrameMove, { capture: true, passive: true })
        frameDoc.addEventListener('pointerdown', onFrameDown, { capture: true })
        frameDoc.addEventListener('mousedown', onFrameDown, { capture: true })
        frameDoc.addEventListener('click', onFrameClick, { capture: true })
        frameDoc.addEventListener('keydown', onKeyDownCapture, { capture: true })

        iframeCleanups.push(() => {
          frameDoc.removeEventListener('pointermove', onFrameMove, { capture: true })
          frameDoc.removeEventListener('mousemove', onFrameMove, { capture: true })
          frameDoc.removeEventListener('pointerdown', onFrameDown, { capture: true })
          frameDoc.removeEventListener('mousedown', onFrameDown, { capture: true })
          frameDoc.removeEventListener('click', onFrameClick, { capture: true })
          frameDoc.removeEventListener('keydown', onKeyDownCapture, { capture: true })
        })
      }
    }

    return () => {
      document.removeEventListener('pointermove', onPointerMove, { capture: true })
      document.removeEventListener('mousemove', onPointerMove, { capture: true })
      document.removeEventListener('pointerdown', onPointerDown, { capture: true })
      document.removeEventListener('mousedown', onPointerDown, { capture: true })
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
    beginPickTarget,
    beginPickVirtualItem,
    cancelPendingPointerRaf,
    getRootElement,
    handleNoteCancel
  ])

  const shouldShowSelections =
    selectedItems.length > 0 && (showSelections ?? (isActive || mode === 'multiple'))

  const shouldRenderOverlay = isActive || shouldShowSelections

  // Scroll & resize bounding-box synchronization while any overlay boxes are mounted.
  useEffect(() => {
    if (!shouldRenderOverlay || typeof window === 'undefined') {
      return
    }

    const syncRects = () => {
      const currentHover = hoverStateRef.current
      if (currentHover !== null && currentHover.element !== undefined) {
        if (currentHover.element.isConnected) {
          const nextRect = getElementBoundingBox(currentHover.element)
          if (!boxesEqual(currentHover.rect, nextRect)) {
            setHoverState({ ...currentHover, rect: nextRect })
          }
        } else {
          setHoverState(null)
        }
      }

      const currentDraft = noteDraftRef.current
      if (
        currentDraft !== null &&
        currentDraft.element !== undefined &&
        currentDraft.element.isConnected
      ) {
        const nextRect = getElementBoundingBox(currentDraft.element)
        if (!boxesEqual(currentDraft.rect, nextRect)) {
          setNoteDraft({ ...currentDraft, rect: nextRect })
        }
      }

      if (selectedItemsRef.current.length > 0) {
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

    return () => {
      window.removeEventListener('scroll', scheduleSync, { capture: true })
      window.removeEventListener('resize', scheduleSync)
      if (syncRafRef.current !== null) {
        window.cancelAnimationFrame(syncRafRef.current)
        syncRafRef.current = null
      }
    }
  }, [shouldRenderOverlay])

  // Compute live viewport positions for persistent numbered selection boxes.
  const selectionBoxes = useMemo(() => {
    // Reference layoutTick so scroll/resize recalculates live element rects cleanly.
    void layoutTick
    if (!shouldShowSelections) {
      return []
    }
    const doc = typeof document !== 'undefined' ? document : null
    return selectedItems.map((item, index) => {
      let rect = item.rect
      if (item.element && item.element.isConnected) {
        rect = getElementBoundingBox(item.element)
      } else if (doc !== null && item.selector) {
        try {
          const liveEl = doc.querySelector(item.selector)
          if (liveEl !== null) {
            rect = getElementBoundingBox(liveEl)
          }
        } catch {
          // Why: Persisted or virtual selectors (e.g. `>>>` or `pdf://`) are not standard querySelector strings; fall back to stored rect.
        }
      }
      const shortLabel = formatSnapshotShortLabel(item)
      return { item, index: index + 1, rect, shortLabel }
    })
  }, [shouldShowSelections, selectedItems, layoutTick])

  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800

  const activeHighlight =
    noteDraft !== null
      ? {
          label:
            noteDraft.element !== undefined
              ? formatElementLabel(noteDraft.element)
              : formatSnapshotShortLabel(noteDraft.snapshot),
          componentHint: noteDraft.snapshot.componentHint,
          rect: noteDraft.rect,
          pinned: true
        }
      : hoverState !== null
        ? {
            label: hoverState.label,
            componentHint: hoverState.componentHint,
            rect: hoverState.rect,
            pinned: false
          }
        : null

  const hoverBadgePos =
    activeHighlight !== null
      ? computeHoverBadgePosition(activeHighlight.rect, viewportW, viewportH)
      : null

  const notePopoverPos =
    noteDraft !== null ? computePopoverPosition(noteDraft.rect, viewportW, viewportH) : null

  const shortcutDisplay = typeof shortcut === 'string' && shortcut.trim().length > 0 ? shortcut : ''
  const isCustomPopover = renderPopover !== undefined
  const isNoteEmpty = noteText.trim().length === 0

  return (
    <div
      ref={ref}
      dir={stampedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : providerDensity}
      data-kumi-picker-ignore=""
      data-kumi-picker-ui=""
      data-slot="root"
      data-active={isActive ? 'true' : 'false'}
      data-mode={mode}
      className={cx(!unstyled && 'kumi-ep-root', classNames?.root, className) || undefined}
      style={style}
      {...rest}
    >
      {renderTrigger ? (
        renderTrigger({ active: isActive, toggle, count: selectedItems.length })
      ) : (
        <button
          type="button"
          data-slot="trigger"
          data-active={isActive ? 'true' : 'false'}
          aria-pressed={isActive}
          aria-label={labels.triggerAriaLabel}
          className={cx(!unstyled && 'kumi-ep-trigger', classNames?.trigger) || undefined}
          onClick={toggle}
        >
          <Crosshair
            size={14}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-ep-trigger-icon') || undefined}
          />
          <span className={cx(!unstyled && 'kumi-ep-trigger-label') || undefined}>
            {isActive ? labels.triggerActiveLabel : labels.triggerLabel}
          </span>
          {selectedItems.length > 0 && (
            <span className={cx(!unstyled && 'kumi-ep-trigger-count') || undefined}>
              {selectedItems.length}
            </span>
          )}
          {shortcutDisplay && !isActive && (
            <kbd className={cx(!unstyled && 'kumi-ep-trigger-kbd') || undefined}>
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
            data-kumi-picker-overlay=""
            data-kumi-picker-ignore=""
            className={cx(!unstyled && 'kumi-ep-overlay', classNames?.overlay) || undefined}
          >
            {/* Persistent numbered selection boxes */}
            {selectionBoxes.map(({ item, index, rect, shortLabel }) => {
              const badgePos = computeSelectionBadgePosition(rect, viewportW, viewportH)
              return (
                <div key={item.id}>
                  <div
                    data-slot="selection-box"
                    data-index={index}
                    className={
                      cx(!unstyled && 'kumi-ep-selection-box', classNames?.selectionBox) ||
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
                    data-index={index}
                    data-placement={badgePos.placement}
                    data-kumi-picker-ignore=""
                    data-kumi-picker-ui=""
                    className={
                      cx(!unstyled && 'kumi-ep-selection-badge', classNames?.selectionBadge) ||
                      undefined
                    }
                    style={{
                      top: badgePos.top,
                      left: badgePos.left
                    }}
                  >
                    <span className={cx(!unstyled && 'kumi-ep-selection-num') || undefined}>
                      {index}
                    </span>
                    <span className={cx(!unstyled && 'kumi-ep-selection-tag') || undefined}>
                      {shortLabel}
                    </span>
                    {item.note && (
                      <span
                        className={cx(!unstyled && 'kumi-ep-selection-note-dot') || undefined}
                        title={item.note}
                      >
                        <MessageSquare size={10} aria-hidden="true" />
                      </span>
                    )}
                    <button
                      type="button"
                      data-kumi-picker-ignore=""
                      data-kumi-picker-ui=""
                      aria-label={labels.removeSelection(index, shortLabel)}
                      className={cx(!unstyled && 'kumi-ep-selection-remove') || undefined}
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

            {/* Live hover / pinned highlight frame & auto-flipping badge */}
            {isActive && activeHighlight !== null && (
              <>
                <div
                  data-slot="hover-box"
                  data-pinned={activeHighlight.pinned ? 'true' : 'false'}
                  className={
                    cx(!unstyled && 'kumi-ep-hover-box', classNames?.hoverBox) || undefined
                  }
                  style={{
                    top: activeHighlight.rect.top,
                    left: activeHighlight.rect.left,
                    width: activeHighlight.rect.width,
                    height: activeHighlight.rect.height
                  }}
                />
                {hoverBadgePos !== null && noteDraft === null && (
                  <div
                    data-slot="hover-badge"
                    data-placement={hoverBadgePos.placement}
                    className={
                      cx(!unstyled && 'kumi-ep-hover-badge', classNames?.hoverBadge) || undefined
                    }
                    style={{
                      top: hoverBadgePos.top,
                      left: hoverBadgePos.left
                    }}
                  >
                    <span className={cx(!unstyled && 'kumi-ep-badge-tag') || undefined}>
                      {activeHighlight.label}
                    </span>
                    {activeHighlight.componentHint &&
                      activeHighlight.componentHint !== activeHighlight.label && (
                        <span className={cx(!unstyled && 'kumi-ep-badge-hint') || undefined}>
                          {activeHighlight.componentHint}
                        </span>
                      )}
                    <span
                      aria-hidden="true"
                      className={cx(!unstyled && 'kumi-ep-badge-sep') || undefined}
                    >
                      ·
                    </span>
                    <span className={cx(!unstyled && 'kumi-ep-badge-dims') || undefined}>
                      {Math.round(activeHighlight.rect.width)}×
                      {Math.round(activeHighlight.rect.height)}
                    </span>
                  </div>
                )}
              </>
            )}

            {/* Codex-style floating command capsule OR host-provided custom renderPopover */}
            {isActive && noteDraft !== null && notePopoverPos !== null && (
              <div
                role="dialog"
                aria-label={labels.notePopoverLabel}
                data-slot="note-popover"
                data-placement={notePopoverPos.placement}
                data-custom={isCustomPopover ? 'true' : undefined}
                data-kumi-picker-ignore=""
                data-kumi-picker-ui=""
                className={
                  cx(!unstyled && 'kumi-ep-note-popover', classNames?.notePopover) || undefined
                }
                style={{
                  top: notePopoverPos.top,
                  left: notePopoverPos.left
                }}
              >
                {renderPopover ? (
                  renderPopover({
                    item: noteDraft.snapshot,
                    note: noteText,
                    setNote: handleNoteTextChange,
                    submit: submitNoteDraft,
                    cancel: handleNoteCancel
                  })
                ) : (
                  <>
                    <div className={cx(!unstyled && 'kumi-ep-note-header') || undefined}>
                      <span className={cx(!unstyled && 'kumi-ep-note-tag') || undefined}>
                        {formatDraftHeaderLabel(noteDraft)}
                      </span>
                      <span className={cx(!unstyled && 'kumi-ep-note-dims') || undefined}>
                        {Math.round(noteDraft.rect.width)}×{Math.round(noteDraft.rect.height)}
                      </span>
                      <button
                        type="button"
                        aria-label={labels.cancel}
                        className={cx(!unstyled && 'kumi-ep-note-close') || undefined}
                        onClick={handleNoteCancel}
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </div>
                    <form
                      onSubmit={handleNoteSubmit}
                      className={cx(!unstyled && 'kumi-ep-note-form') || undefined}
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
                          cx(!unstyled && 'kumi-ep-note-input', classNames?.noteInput) || undefined
                        }
                      />
                      <button
                        type="submit"
                        aria-label={labels.add}
                        data-empty={isNoteEmpty ? 'true' : 'false'}
                        className={cx(!unstyled && 'kumi-ep-note-submit') || undefined}
                      >
                        <ArrowUp size={14} strokeWidth={2.25} aria-hidden="true" />
                      </button>
                    </form>
                  </>
                )}
              </div>
            )}

            {/* Floating bottom-center HUD toolbar while active */}
            {isActive && showToolbar && (
              <div
                role="toolbar"
                aria-label={labels.toolbarLabel}
                data-slot="toolbar"
                data-kumi-picker-ignore=""
                data-kumi-picker-ui=""
                className={cx(!unstyled && 'kumi-ep-toolbar', classNames?.toolbar) || undefined}
              >
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-ep-toolbar-dot') || undefined}
                />
                <span className={cx(!unstyled && 'kumi-ep-toolbar-status') || undefined}>
                  {hoverState !== null ? hoverState.label : labels.toolbarHint}
                </span>
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-ep-toolbar-sep') || undefined}
                >
                  ·
                </span>
                <span className={cx(!unstyled && 'kumi-ep-toolbar-hint') || undefined}>
                  {labels.parentChildHint}
                </span>
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-ep-toolbar-sep') || undefined}
                >
                  ·
                </span>
                <span className={cx(!unstyled && 'kumi-ep-toolbar-hint') || undefined}>
                  {labels.exitHint}
                </span>

                {(mode === 'multiple' || selectedItems.length > 0) && (
                  <span className={cx(!unstyled && 'kumi-ep-toolbar-count') || undefined}>
                    {labels.selectedCount(selectedItems.length)}
                  </span>
                )}

                {selectedItems.length > 0 && (
                  <button
                    type="button"
                    className={cx(!unstyled && 'kumi-ep-toolbar-btn') || undefined}
                    onClick={handleClearSelections}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    <span>{labels.clear}</span>
                  </button>
                )}

                {mode === 'multiple' ? (
                  <button
                    type="button"
                    className={cx(!unstyled && 'kumi-ep-toolbar-btn-primary') || undefined}
                    onClick={handleDone}
                  >
                    <Check size={12} aria-hidden="true" />
                    <span>{labels.done}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={labels.exitHint}
                    className={cx(!unstyled && 'kumi-ep-toolbar-close') || undefined}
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

function createHoverState(el: Element, rect: ElementBoundingBox): HoverTargetState {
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

function createVirtualHoverState(item: ElementPickItem): HoverTargetState {
  return {
    ...(item.element !== undefined ? { element: item.element } : {}),
    virtualItem: item,
    label: formatSnapshotShortLabel(item),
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
    // In headless/mocked DOMs where elementsFromPoint returns empty, fall back to the dispatched event target.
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

function findMatchingSelectionIndex(
  items: readonly ElementPickItem[],
  el: Element | undefined,
  id: string,
  selector: string
): number {
  return items.findIndex(
    (item) =>
      (el !== undefined && item.element === el) ||
      item.id === id ||
      (selector.length > 0 && item.selector === selector)
  )
}

function applyOptionalNote(item: ElementPickItem, note?: string): ElementPickItem {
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

function formatSnapshotShortLabel(item: ElementPickItem): string {
  if (item.idAttr) {
    return `${item.tagName}#${item.idAttr}`
  }
  const firstClass = item.classList[0]
  if (firstClass !== undefined) {
    return `${item.tagName}.${firstClass}`
  }
  return item.tagName
}

function formatDraftHeaderLabel(draft: NoteDraftState): string {
  const core =
    draft.element !== undefined
      ? formatElementLabel(draft.element)
      : formatSnapshotShortLabel(draft.snapshot)
  return `<${core}>`
}

function boxesEqual(a: ElementBoundingBox, b: ElementBoundingBox): boolean {
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
}

function isPointWithinBox(x: number, y: number, box: ElementBoundingBox): boolean {
  return x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height
}

function computeHoverBadgePosition(
  rect: ElementBoundingBox,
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
  rect: ElementBoundingBox,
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
  rect: ElementBoundingBox,
  viewportW: number,
  viewportH: number
): PositionedPlacement {
  const pad = 12
  const left = clamp(rect.left, pad, Math.max(pad, viewportW - NOTE_POPOVER_WIDTH - pad))
  const topBelow = rect.top + rect.height + NOTE_POPOVER_GAP
  if (topBelow + NOTE_POPOVER_EST_HEIGHT <= viewportH - pad) {
    return { top: topBelow, left, placement: 'bottom' }
  }
  const topAbove = rect.top - NOTE_POPOVER_GAP - NOTE_POPOVER_EST_HEIGHT
  if (topAbove >= pad) {
    return { top: topAbove, left, placement: 'top' }
  }
  return {
    top: clamp(topBelow, pad, Math.max(pad, viewportH - NOTE_POPOVER_EST_HEIGHT - pad)),
    left,
    placement: 'inside'
  }
}
