// Internal fullscreen presentation overlay with body scroll lock, focus restoration, and keyboard/wheel navigation (internal sibling — never export publicly).
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { PortalAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx } from '../../utils/index.js'
import type { ParsedPresentation } from './parser.js'
import { resolveEffectiveDirection, SlideCanvas } from './SlideCanvas.js'

export interface SlidesPresentationOverlayProps {
  readonly deck: ParsedPresentation
  readonly activeIndex: number
  readonly title: string
  readonly imageUrls: ReadonlyMap<string, string>
  readonly previousSlideLabel: string
  readonly nextSlideLabel: string
  readonly exitLabel: string
  readonly slideLabel: (index: number, title: string) => string
  readonly unsupportedElementsNotice: (elements: readonly string[]) => string
  readonly unstyled: boolean
  readonly onSelectIndex: (index: number) => void
  readonly onExit: () => void
}

const WHEEL_FLIP_THRESHOLD_PX = 24
const WHEEL_FLIP_COOLDOWN_MS = 220
const PRESENTATION_HUD_HIDE_MS = 2500
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function SlidesPresentationOverlay({
  deck,
  activeIndex,
  title,
  imageUrls,
  previousSlideLabel,
  nextSlideLabel,
  exitLabel,
  slideLabel,
  unsupportedElementsNotice,
  unstyled,
  onSelectIndex,
  onExit
}: SlidesPresentationOverlayProps): ReactNode {
  const { dir } = useKumi()
  const overlayRef = useRef<HTMLDivElement | null>(null)
  const [overlayNode, setOverlayNode] = useState<HTMLDivElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const restoreInertRef = useRef<(() => void) | null>(null)
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hudVisibleRef = useRef(true)
  const lastWheelRef = useRef(0)
  const [hudVisible, setHudVisible] = useState(true)
  const [canvasWidth, setCanvasWidth] = useState<number | undefined>(undefined)

  const totalSlides = deck.slides.length
  const safeIndex = totalSlides > 0 ? clamp(activeIndex, 0, totalSlides - 1) : 0
  const currentSlide = deck.slides[safeIndex] ?? null
  const hasSlide = currentSlide !== null
  const canGoPrev = safeIndex > 0
  const canGoNext = safeIndex < totalSlides - 1

  const setOverlayRef = useCallback((node: HTMLDivElement | null) => {
    overlayRef.current = node
    setOverlayNode(node)
  }, [])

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

  // Lock document body scroll while the fullscreen presentation overlay is active, restoring previous overflow cleanly.
  useEffect(() => {
    if (!hasSlide || typeof document === 'undefined' || !document.body) {
      return
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [hasSlide])

  // Capture triggering activeElement on open and restore inert + focus + clear HUD timer cleanly on close/unmount.
  useEffect(() => {
    if (!hasSlide || typeof document === 'undefined') {
      return
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    bumpHud()
    return () => {
      if (hudTimerRef.current !== null) {
        clearTimeout(hudTimerRef.current)
        hudTimerRef.current = null
      }
      // Restore background inert state before restoring focus so focus() succeeds on elements outside the portal.
      restoreInertRef.current?.()
      const previousFocus = previousFocusRef.current
      previousFocusRef.current = null
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [bumpHud, hasSlide])

  // Mark direct document.body sibling elements outside the overlay root as inert while open, saving & restoring prior state.
  useEffect(() => {
    if (!overlayNode || typeof document === 'undefined' || !document.body) {
      return
    }
    let cursor: Node | null = overlayNode
    let overlayRoot: HTMLElement | null = null
    while (cursor) {
      if (cursor.parentNode === document.body && cursor instanceof HTMLElement) {
        overlayRoot = cursor
        break
      }
      if (cursor.parentNode) {
        cursor = cursor.parentNode
      } else if (typeof ShadowRoot !== 'undefined' && cursor instanceof ShadowRoot) {
        cursor = cursor.host
      } else {
        break
      }
    }
    if (!overlayRoot) {
      return
    }

    const saved = new Map<
      HTMLElement,
      { readonly prevProp: boolean; readonly prevAttr: string | null; readonly addedAttr: boolean }
    >()
    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement)) continue
      if (child === overlayRoot || child.contains(overlayNode)) continue
      const prevProp = Boolean(child.inert)
      const prevAttr = child.getAttribute('inert')
      child.inert = true
      const addedAttr = !child.hasAttribute('inert')
      if (addedAttr) {
        child.setAttribute('inert', '')
      }
      saved.set(child, { prevProp, prevAttr, addedAttr })
    }

    let restored = false
    const restoreInert = () => {
      if (restored) return
      restored = true
      for (const [el, prev] of saved) {
        el.inert = prev.prevProp
        if (prev.prevAttr !== null) {
          el.setAttribute('inert', prev.prevAttr)
        } else if (prev.addedAttr || !prev.prevProp) {
          el.removeAttribute('inert')
        }
      }
    }
    restoreInertRef.current = restoreInert

    return () => {
      restoreInert()
      if (restoreInertRef.current === restoreInert) {
        restoreInertRef.current = null
      }
    }
  }, [overlayNode])

  // Move keyboard focus into the overlay as soon as PortalAdapter mounts the dialog node (including deferred RefObject hosts).
  useEffect(() => {
    if (!overlayNode) {
      return
    }
    overlayNode.focus({ preventScroll: true })
  }, [overlayNode])

  useEffect(() => {
    if (!overlayNode) return
    const measure = () => {
      const availW = overlayNode.clientWidth - 48
      const availH = overlayNode.clientHeight - 48
      if (availW <= 0 || availH <= 0) return
      const next = Math.max(240, Math.floor(Math.min(availW, availH * deck.aspectRatio)))
      setCanvasWidth((prev) => (prev === next ? prev : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(overlayNode)
    return () => {
      observer.disconnect()
    }
  }, [deck.aspectRatio, overlayNode])

  useEffect(() => {
    if (!hasSlide) return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Tab') {
        const overlay = overlayRef.current
        if (!overlay) return
        const focusables = Array.from(
          overlay.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => !el.closest('[hidden], [inert]'))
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
          event.target.closest('button, input, select, textarea')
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
  }, [bumpHud, dir, hasSlide, onExit, onSelectIndex, stepSlide, totalSlides])

  useEffect(() => {
    if (!overlayNode) return
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()
      if (totalSlides <= 1 || Math.abs(event.deltaY) < WHEEL_FLIP_THRESHOLD_PX) return
      const now = Date.now()
      if (now - lastWheelRef.current < WHEEL_FLIP_COOLDOWN_MS) return
      lastWheelRef.current = now
      stepSlide(event.deltaY > 0 ? 1 : -1)
    }
    overlayNode.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      overlayNode.removeEventListener('wheel', handleWheel)
    }
  }, [overlayNode, stepSlide, totalSlides])

  if (!currentSlide) return null

  return (
    <PortalAdapter unstyled={unstyled}>
      <div
        ref={setOverlayRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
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
            slideLabel={slideLabel}
            unsupportedElementsNotice={unsupportedElementsNotice}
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
            aria-label={previousSlideLabel}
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
            aria-label={nextSlideLabel}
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
