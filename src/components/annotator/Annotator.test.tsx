// Comprehensive unit and interaction tests for @jeryfan/kumi/annotator covering magnetic DOM/Shadow/iframe/region/hitTest picking, free drag marquee, point pins, normalized re-projection, floating command capsule, custom slots, and styling contracts.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import * as annotatorPublicApi from './index.js'
import { runBuiltinCapture } from './captureUtils.js'
import {
  buildCssSelector,
  findPickableTarget,
  getElementBoundingBox,
  isHardIgnoredElement,
  walkDomHierarchy
} from './domUtils.js'
import { Annotator } from './Annotator.js'
import type {
  AnnotatorCapture,
  AnnotatorCaptureContext,
  AnnotatorItem,
  AnnotatorPoint,
  AnnotatorRegion
} from './types.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function mockRect(el: Element, rect: { top: number; left: number; width: number; height: number }) {
  return vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    x: rect.left,
    y: rect.top,
    toJSON: () => rect
  })
}

describe('Annotator public barrel hygiene', () => {
  it('exports only Annotator and DEFAULT_ANNOTATOR_LABELS at runtime without leaking internal helpers', () => {
    expect(Object.keys(annotatorPublicApi).toSorted()).toEqual([
      'Annotator',
      'DEFAULT_ANNOTATOR_LABELS'
    ])
  })
})

describe('Annotator magnetic DOM picking & keyboard traversal', () => {
  it('picks hovered DOM element on click without firing underlying onClick, supports annotatable={false} & mode="single"', () => {
    const targetClick = vi.fn()
    const onPick = vi.fn()
    const onItemsChange = vi.fn()

    render(
      <div>
        <Annotator
          mode="single"
          annotatable={false}
          onPick={onPick}
          onItemsChange={onItemsChange}
        />
        <button className="primary-cta" onClick={targetClick}>
          Publish
        </button>
      </div>
    )

    const targetBtn = screen.getByRole('button', { name: 'Publish' })
    mockRect(targetBtn, { top: 120, left: 80, width: 112, height: 34 })

    const trigger = screen.getByRole('button', { name: 'Toggle annotator' })
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('toolbar', { name: 'Annotator controls' })).toBeTruthy()

    fireEvent.pointerMove(targetBtn, { clientX: 110, clientY: 132 })
    const badge = document.querySelector('[data-slot="hover-badge"]')
    expect(badge?.textContent).toContain('button.primary-cta')
    expect(badge?.textContent).toContain('112×34')

    fireEvent.click(targetBtn, { clientX: 110, clientY: 132 })
    expect(targetClick).not.toHaveBeenCalled()
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onItemsChange).toHaveBeenCalledTimes(1)
    // Why: Vitest mock call arguments are typed as unknown[]; narrow to AnnotatorItem for assertion.
    const picked = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(picked?.kind).toBe('element')
    expect(picked?.tagName).toBe('button')
    expect(picked?.textPreview).toBe('Publish')
    expect(picked?.selector).toContain('button.primary-cta')

    // Single mode exits automatically; subsequent click reaches target handler normally.
    expect(trigger.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(targetBtn)
    expect(targetClick).toHaveBeenCalledTimes(1)
  })

  it('walks DOM parent/child hierarchy with ArrowUp / ArrowDown and confirms with Enter', () => {
    const onPick = vi.fn()

    render(
      <main>
        <section className="pricing-card">
          <div className="price-row">
            <span className="price-value">$49</span>
          </div>
        </section>
        <Annotator defaultActive annotatable={false} onPick={onPick} />
      </main>
    )

    const leaf = document.querySelector('span.price-value')
    expect(leaf).not.toBeNull()
    if (!leaf) return

    fireEvent.pointerMove(leaf, { clientX: 40, clientY: 40 })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'span.price-value'
    )

    fireEvent.keyDown(document, { key: 'ArrowUp' })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'div.price-row'
    )

    fireEvent.keyDown(document, { key: 'ArrowUp' })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'section.pricing-card'
    )

    fireEvent.keyDown(document, { key: 'ArrowDown' })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'div.price-row'
    )

    fireEvent.keyDown(document, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledTimes(1)
    // Why: Narrow Vitest mock call tuple to AnnotatorItem.
    const picked = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(picked?.kind).toBe('element')
    expect(picked?.tagName).toBe('div')
    expect(picked?.classList).toContain('price-row')
  })

  it('respects [data-kumi-annotator-ignore] and ignoreSelector barriers cleanly', () => {
    const onPick = vi.fn()
    const hostClick = vi.fn()

    render(
      <div>
        <Annotator
          defaultActive
          annotatable={false}
          ignoreSelector=".no-annotate"
          onPick={onPick}
        />
        <div data-kumi-annotator-ignore="">
          <button onClick={hostClick}>Host Button</button>
        </div>
        <button className="no-annotate">Ignored Button</button>
        <button className="valid-target">Valid Button</button>
      </div>
    )

    const hostBtn = screen.getByRole('button', { name: 'Host Button' })
    fireEvent.pointerMove(hostBtn, { clientX: 10, clientY: 10 })
    expect(document.querySelector('[data-slot="hover-box"]')).toBeNull()
    fireEvent.click(hostBtn)
    expect(onPick).not.toHaveBeenCalled()
    expect(hostClick).toHaveBeenCalledTimes(1)

    const ignoredBtn = screen.getByRole('button', { name: 'Ignored Button' })
    fireEvent.pointerMove(ignoredBtn, { clientX: 20, clientY: 20 })
    expect(document.querySelector('[data-slot="hover-box"]')).toBeNull()
    fireEvent.click(ignoredBtn)
    expect(onPick).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Valid Button' }))
    expect(onPick).toHaveBeenCalledTimes(1)
  })
})

describe('Annotator Shadow DOM and same-origin iframe piercing', () => {
  it('pierces open Shadow DOM by default and respects pierceShadowDom={false}', () => {
    const stageRef = createRef<HTMLDivElement>()
    const onPick = vi.fn()

    render(
      <div ref={stageRef} id="shadow-stage">
        <div id="docx-host" />
        <Annotator defaultActive annotatable={false} containerRef={stageRef} onPick={onPick} />
      </div>
    )

    const stage = stageRef.current
    const host = document.getElementById('docx-host')
    expect(stage && host).toBeTruthy()
    if (!stage || !host) return

    const shadow = host.attachShadow({ mode: 'open' })
    const clause = document.createElement('p')
    clause.id = 'clause-7'
    clause.textContent = 'Liability limitation clause'
    shadow.appendChild(clause)
    mockRect(clause, { top: 140, left: 90, width: 320, height: 28 })

    Object.defineProperty(shadow, 'elementsFromPoint', {
      configurable: true,
      value: vi.fn(() => [clause, host])
    })
    const mockDoc = {
      elementsFromPoint: vi.fn(() => [host, stage])
    }
    // Why: Synthetic Document stub provides elementsFromPoint to test Shadow DOM piercing in jsdom.
    const docStub = mockDoc as unknown as Document

    expect(findPickableTarget(120, 150, { doc: docStub, root: stage })).toBe(clause)
    expect(
      findPickableTarget(120, 150, { doc: docStub, root: stage, pierceShadowDom: false })
    ).toBe(host)
    expect(buildCssSelector(clause)).toBe('#docx-host >>> #clause-7')

    fireEvent.pointerMove(clause, { clientX: 120, clientY: 150 })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain('p#clause-7')

    fireEvent.click(clause, { clientX: 120, clientY: 150 })
    expect(onPick).toHaveBeenCalledTimes(1)
    // Why: Narrow Vitest mock call tuple to AnnotatorItem.
    const picked = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(picked?.element).toBe(clause)
    expect(picked?.selector).toBe('#docx-host >>> #clause-7')
    expect(picked?.textPreview).toBe('Liability limitation clause')
  })

  it('pierces same-origin iframes with viewport coordinate translation and catches cross-origin SecurityError', () => {
    render(
      <div id="iframe-stage">
        <iframe id="same-frame" title="Same origin" />
        <iframe id="cross-frame" title="Cross origin" />
      </div>
    )

    const stage = document.getElementById('iframe-stage')
    const sameFrame = document.getElementById('same-frame')
    const crossFrame = document.getElementById('cross-frame')
    expect(stage && sameFrame && crossFrame).toBeTruthy()
    if (!stage || !sameFrame || !crossFrame) return

    mockRect(sameFrame, { top: 200, left: 100, width: 500, height: 300 })

    const frameDoc = document.implementation.createHTMLDocument('Embedded')
    const heading = frameDoc.createElement('h2')
    heading.id = 'frame-title'
    heading.textContent = 'Embedded Heading'
    frameDoc.body.appendChild(heading)
    mockRect(heading, { top: 40, left: 25, width: 180, height: 24 })

    const frameElementsFromPoint = vi.fn(() => [heading, frameDoc.body])
    Object.defineProperty(frameDoc, 'elementsFromPoint', {
      configurable: true,
      value: frameElementsFromPoint
    })
    Object.defineProperty(sameFrame, 'contentDocument', {
      configurable: true,
      get: () => frameDoc
    })
    Object.defineProperty(crossFrame, 'contentDocument', {
      configurable: true,
      get: () => {
        throw new DOMException('Blocked cross-origin frame', 'SecurityError')
      }
    })

    const mockDoc = {
      elementsFromPoint: vi.fn((x: number) => (x < 400 ? [sameFrame, stage] : [crossFrame, stage]))
    }
    // Why: Synthetic Document stub provides elementsFromPoint to test iframe coordinate translation in jsdom.
    const docStub = mockDoc as unknown as Document

    expect(findPickableTarget(145, 250, { doc: docStub, root: stage })).toBe(heading)
    expect(frameElementsFromPoint).toHaveBeenCalledWith(45, 50)
    expect(getElementBoundingBox(heading)).toEqual({
      top: 240,
      left: 125,
      width: 180,
      height: 24
    })
    expect(buildCssSelector(heading)).toBe('#same-frame >>> #frame-title')
    expect(walkDomHierarchy(heading, 'parent', stage)).toBe(sameFrame)
    expect(findPickableTarget(450, 250, { doc: docStub, root: stage })).toBe(crossFrame)
  })
})

describe('Annotator declarative regions & custom hitTest priority', () => {
  it('resolves priority hitTest -> declarative regions (normalized [0..1]) -> live DOM', () => {
    const stageRef = createRef<HTMLDivElement>()
    const onPick = vi.fn()

    const regions: readonly AnnotatorRegion[] = [
      {
        id: 'ocr-cta',
        label: 'OCR · Publish CTA',
        selector: 'ocr://mockup#cta',
        normalizedRect: { x: 0.5, y: 0.2, width: 0.4, height: 0.2 }
      },
      {
        id: 'ocr-cta-inner',
        label: 'OCR · CTA Text',
        selector: 'ocr://mockup#cta-text',
        normalizedRect: { x: 0.6, y: 0.25, width: 0.2, height: 0.1 }
      }
    ]

    const hitTest = vi.fn((pt: AnnotatorPoint): AnnotatorItem | null => {
      if (pt.x >= 120 && pt.x <= 220 && pt.y >= 110 && pt.y <= 150) {
        return {
          id: 'pdf-block-title',
          kind: 'element',
          label: 'PDF · Title',
          selector: 'pdf://brief#title',
          rect: { left: 120, top: 110, width: 100, height: 40 }
        }
      }
      return null
    })

    render(
      <div ref={stageRef} id="hybrid-stage">
        <button id="fallback-dom-btn">Fallback DOM</button>
        <Annotator
          defaultActive
          annotatable={false}
          containerRef={stageRef}
          regions={regions}
          hitTest={hitTest}
          onPick={onPick}
        />
      </div>
    )

    const stage = stageRef.current
    const fallbackBtn = document.getElementById('fallback-dom-btn')
    expect(stage && fallbackBtn).toBeTruthy()
    if (!stage || !fallbackBtn) return

    // Container box: left=100, top=100, width=500, height=400
    // ocr-cta -> left=350..550, top=180..260
    // ocr-cta-inner -> left=400..500, top=200..240
    mockRect(stage, { left: 100, top: 100, width: 500, height: 400 })
    mockRect(fallbackBtn, { left: 120, top: 360, width: 140, height: 32 })

    // 1. hitTest wins first
    fireEvent.pointerMove(stage, { clientX: 150, clientY: 130 })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'PDF · Title'
    )
    fireEvent.click(stage, { clientX: 150, clientY: 130 })
    // Why: Narrow Vitest mock call tuple to AnnotatorItem.
    const first = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(first?.id).toBe('pdf-block-title')
    expect(first?.normalizedRect).toEqual({ x: 0.04, y: 0.025, width: 0.2, height: 0.1 })

    // 2. Declarative normalized region matches smallest overlapping region (ocr-cta-inner)
    fireEvent.pointerMove(stage, { clientX: 440, clientY: 220 })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'OCR · CTA Text'
    )
    fireEvent.click(stage, { clientX: 440, clientY: 220 })
    // Why: Narrow Vitest mock call tuple to AnnotatorItem.
    const second = onPick.mock.calls[1]?.[0] as AnnotatorItem | undefined
    expect(second?.id).toBe('ocr-cta-inner')
    expect(second?.rect).toEqual({ left: 400, top: 200, width: 100, height: 40 })
    expect(second?.normalizedRect).toEqual({ x: 0.6, y: 0.25, width: 0.2, height: 0.1 })

    // 3. Outside hitTest & regions -> falls back cleanly to live DOM element
    fireEvent.pointerMove(fallbackBtn, { clientX: 150, clientY: 375 })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'button#fallback-dom-btn'
    )
    fireEvent.click(fallbackBtn, { clientX: 150, clientY: 375 })
    // Why: Narrow Vitest mock call tuple to AnnotatorItem.
    const third = onPick.mock.calls[2]?.[0] as AnnotatorItem | undefined
    expect(third?.idAttr).toBe('fallback-dom-btn')
  })
})

describe('Annotator free drag marquee & normalized [0..1] re-projection', () => {
  it('draws a free marquee box when dragging >= 6px, computes accurate normalizedRect, opens floating command capsule, and re-projects on resize', () => {
    const stageRef = createRef<HTMLDivElement>()
    const onPick = vi.fn()

    render(
      <div ref={stageRef} id="image-stage">
        <div id="image-surface">Mock Image</div>
        <Annotator
          defaultActive
          containerRef={stageRef}
          interactions={['element', 'region']}
          onPick={onPick}
        />
      </div>
    )

    const stage = stageRef.current
    expect(stage).not.toBeNull()
    if (!stage) return

    // Initial container rect: 100, 50, 400x200
    const rectSpy = mockRect(stage, { left: 100, top: 50, width: 400, height: 200 })

    // Drag from (140, 90) to (340, 190) -> rect: left=140, top=90, width=200, height=100
    // Expected normalizedRect: x=0.1, y=0.2, width=0.5, height=0.5
    fireEvent.pointerDown(stage, { button: 0, clientX: 140, clientY: 90 })
    fireEvent.pointerMove(stage, { clientX: 340, clientY: 190 })

    const liveMarquee = document.querySelector('[data-slot="marquee-box"]')
    expect(liveMarquee instanceof HTMLElement && liveMarquee.style.left).toBe('140px')
    expect(liveMarquee instanceof HTMLElement && liveMarquee.style.top).toBe('90px')
    expect(liveMarquee instanceof HTMLElement && liveMarquee.style.width).toBe('200px')
    expect(liveMarquee instanceof HTMLElement && liveMarquee.style.height).toBe('100px')

    const liveBadge = document.querySelector('[data-slot="hover-badge"]')
    expect(liveBadge?.textContent).toContain('Region')
    expect(liveBadge?.textContent).toContain('200×100')

    fireEvent.pointerUp(stage, { button: 0, clientX: 340, clientY: 190 })

    // Trailing browser click at pointerup coordinates must NOT dismiss the newly opened capsule!
    fireEvent.click(stage, { clientX: 340, clientY: 190 })

    // Floating command capsule opens and duplicate hover badge is hidden
    const dialog = screen.getByRole('dialog', { name: 'Annotation note' })
    expect(dialog.getAttribute('data-kind')).toBe('region')
    expect(dialog.textContent).toContain('Region')
    expect(dialog.textContent).toContain('200×100')
    expect(document.querySelector('[data-slot="hover-badge"]')).toBeNull()

    const input = screen.getByLabelText('Instruction for selection')
    fireEvent.change(input, { target: { value: 'Crop whitespace here' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onPick).toHaveBeenCalledTimes(1)
    // Why: Narrow Vitest mock call tuple to AnnotatorItem.
    const item = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(item?.kind).toBe('region')
    expect(item?.rect).toEqual({ left: 140, top: 90, width: 200, height: 100 })
    expect(item?.normalizedRect).toEqual({ x: 0.1, y: 0.2, width: 0.5, height: 0.5 })
    expect(item?.note).toBe('Crop whitespace here')

    // Verify persistent selection box re-projects pixel-perfectly when container moves/scales!
    rectSpy.mockReturnValue({
      left: 200,
      top: 100,
      width: 800,
      height: 400,
      right: 1000,
      bottom: 500,
      x: 200,
      y: 100,
      toJSON: () => ({})
    })
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    fireEvent(window, new Event('resize'))

    // Re-projected: left = 200 + 0.1*800 = 280, top = 100 + 0.2*400 = 180, width = 400, height = 200
    const selBox = document.querySelector('[data-slot="selection-box"]')
    expect(selBox instanceof HTMLElement && selBox.style.left).toBe('280px')
    expect(selBox instanceof HTMLElement && selBox.style.top).toBe('180px')
    expect(selBox instanceof HTMLElement && selBox.style.width).toBe('400px')
    expect(selBox instanceof HTMLElement && selBox.style.height).toBe('200px')
  })
})

describe('Annotator point pin interaction', () => {
  it('places numbered circular pin markers on non-drag clicks when pin is enabled and no element matches', () => {
    const stageRef = createRef<HTMLDivElement>()
    const onPick = vi.fn()
    const onItemsChange = vi.fn()

    render(
      <div ref={stageRef} id="pin-stage">
        <img alt="Studio mockup" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />
        <Annotator
          defaultActive
          containerRef={stageRef}
          interactions={['element', 'region', 'pin']}
          filter={() => false}
          onPick={onPick}
          onItemsChange={onItemsChange}
        />
      </div>
    )

    const stage = stageRef.current
    expect(stage).not.toBeNull()
    if (!stage) return

    const rectSpy = mockRect(stage, { left: 100, top: 200, width: 500, height: 250 })

    // Click without drag (< 6px) at (225, 325) -> normalized (0.25, 0.5)
    fireEvent.pointerDown(stage, { button: 0, clientX: 225, clientY: 325 })
    fireEvent.pointerUp(stage, { button: 0, clientX: 226, clientY: 325 })

    // Live draft pin + floating command capsule opens showing Pin #1 and normalized percentage
    const dialog = screen.getByRole('dialog', { name: 'Annotation note' })
    expect(dialog.getAttribute('data-kind')).toBe('pin')
    expect(dialog.textContent).toContain('Pin #1')
    expect(dialog.textContent).toContain('25%, 50%')

    const input = screen.getByLabelText('Instruction for selection')
    fireEvent.change(input, { target: { value: 'Check icon alignment' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onPick).toHaveBeenCalledTimes(1)
    // Why: Narrow Vitest mock call tuple to AnnotatorItem.
    const pin = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(pin?.kind).toBe('pin')
    expect(pin?.rect).toEqual({ left: 226, top: 325, width: 0, height: 0 })
    expect(pin?.normalizedRect).toEqual({ x: 0.252, y: 0.5, width: 0, height: 0 })
    expect(pin?.note).toBe('Check icon alignment')

    const pinMarker = document.querySelector('[data-slot="pin-marker"]')
    expect(pinMarker).not.toBeNull()
    expect(pinMarker?.getAttribute('data-index')).toBe('1')
    expect(pinMarker?.getAttribute('data-has-note')).toBe('true')

    // Re-projects pin when container moves/scales
    rectSpy.mockReturnValue({
      left: 50,
      top: 100,
      width: 1000,
      height: 500,
      right: 1050,
      bottom: 600,
      x: 50,
      y: 100,
      toJSON: () => ({})
    })
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    fireEvent(window, new Event('scroll'))
    expect(pinMarker instanceof HTMLElement && pinMarker.style.left).toBe('302px')
    expect(pinMarker instanceof HTMLElement && pinMarker.style.top).toBe('350px')

    // Clicking remove button on pin deletes it cleanly
    const removeBtn = screen.getByRole('button', { name: 'Remove selection 1: Pin #1' })
    fireEvent.click(removeBtn)
    expect(document.querySelector('[data-slot="pin-marker"]')).toBeNull()
  })
})

describe('Annotator floating command capsule, custom renderPopover, shortcuts & contracts', () => {
  it('supports Escape dismissal, click-outside dismissal, and custom renderPopover override', () => {
    const onPick = vi.fn()

    render(
      <div>
        <Annotator
          defaultActive
          onPick={onPick}
          renderPopover={({ item, note, setNote, submit, cancel }) => (
            <div data-testid="custom-capsule">
              <span data-testid="custom-kind">{item.kind}</span>
              <input
                aria-label="Custom note input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button type="button" onClick={() => submit()}>
                Submit Note
              </button>
              <button type="button" onClick={() => submit('Preset override')}>
                Preset Note
              </button>
              <button type="button" onClick={cancel}>
                Cancel Custom
              </button>
            </div>
          )}
        />
        <button id="slot-target">Slot Target</button>
        <div id="outside-area">Outside</div>
      </div>
    )

    const target = document.getElementById('slot-target')
    const outside = document.getElementById('outside-area')
    expect(target && outside).toBeTruthy()
    if (!target || !outside) return
    mockRect(target, { top: 80, left: 60, width: 120, height: 32 })

    // Opens custom popover inside bare positioned slot
    fireEvent.click(target)
    const popoverSlot = document.querySelector('[data-slot="note-popover"]')
    expect(popoverSlot?.getAttribute('data-custom')).toBe('true')
    expect(document.querySelector('[data-slot="note-input"]')).toBeNull()
    expect(screen.getByTestId('custom-kind').textContent).toBe('element')

    // Escape closes popover without exiting Annotator
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('custom-capsule')).toBeNull()
    expect(screen.getByRole('toolbar')).toBeTruthy()

    // Click outside dismisses popover
    fireEvent.click(target)
    expect(screen.getByTestId('custom-capsule')).toBeTruthy()
    fireEvent.click(outside)
    expect(screen.queryByTestId('custom-capsule')).toBeNull()

    // Custom cancel()
    fireEvent.click(target)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Custom' }))
    expect(screen.queryByTestId('custom-capsule')).toBeNull()

    // Custom setNote + submit()
    fireEvent.click(target)
    fireEvent.change(screen.getByLabelText('Custom note input'), {
      target: { value: 'Refine border radius' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit Note' }))
    expect(onPick).toHaveBeenCalledTimes(1)
    // Why: Narrow Vitest mock call tuple to AnnotatorItem.
    expect((onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined)?.note).toBe(
      'Refine border radius'
    )

    // Custom submit(override)
    fireEvent.click(target)
    fireEvent.click(screen.getByRole('button', { name: 'Preset Note' }))
    expect(onPick).toHaveBeenCalledTimes(2)
    // Why: Narrow Vitest mock call tuple to AnnotatorItem.
    expect((onPick.mock.calls[1]?.[0] as AnnotatorItem | undefined)?.note).toBe('Preset override')
  })

  it('toggles via default Alt+A shortcut and respects shortcut={false}', () => {
    const { rerender } = render(<Annotator />)
    const trigger = screen.getByRole('button', { name: 'Toggle annotator' })
    expect(trigger.getAttribute('aria-pressed')).toBe('false')

    fireEvent.keyDown(document, { key: 'a', code: 'KeyA', altKey: true })
    expect(trigger.getAttribute('aria-pressed')).toBe('true')

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(trigger.getAttribute('aria-pressed')).toBe('false')

    rerender(<Annotator shortcut={false} />)
    fireEvent.keyDown(document, { key: 'a', code: 'KeyA', altKey: true })
    expect(trigger.getAttribute('aria-pressed')).toBe('false')
  })

  it('supports unstyled, classNames, labels, ref forwarding, data-kumi-scope, and renderTrigger', () => {
    const rootRef = createRef<HTMLDivElement>()
    const { rerender } = render(
      <KumiProvider>
        <Annotator
          ref={rootRef}
          defaultActive
          classNames={{ root: 'custom-root', trigger: 'custom-trigger', toolbar: 'custom-toolbar' }}
          labels={{ triggerActiveLabel: 'Custom Active', done: 'Finish' }}
          data-testid="annotator-root"
        />
      </KumiProvider>
    )

    expect(rootRef.current).toBe(screen.getByTestId('annotator-root'))
    expect(rootRef.current?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(rootRef.current?.className).toContain('kumi-an-root')
    expect(rootRef.current?.className).toContain('custom-root')
    expect(screen.getByRole('button', { name: 'Toggle annotator' }).textContent).toContain(
      'Custom Active'
    )
    expect(screen.getByRole('button', { name: 'Finish' })).toBeTruthy()
    expect(screen.getByRole('toolbar').className).toContain('custom-toolbar')

    rerender(
      <Annotator
        ref={rootRef}
        defaultActive
        unstyled
        classNames={{ root: 'headless-root', toolbar: 'headless-toolbar' }}
        renderTrigger={({ active, toggle, count }) => (
          <button type="button" onClick={toggle}>
            {active ? `Stop (${count})` : `Start (${count})`}
          </button>
        )}
      />
    )

    expect(rootRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(rootRef.current?.className).toBe('headless-root')
    expect(screen.getByRole('toolbar').className).toBe('headless-toolbar')
    expect(screen.getByRole('button', { name: 'Stop (0)' })).toBeTruthy()
  })

  it('cancels an active marquee drag on Escape without exiting, and supports toolbar Clear / Done & badge removal', () => {
    const stageRef = createRef<HTMLDivElement>()
    const onPick = vi.fn()
    const onActiveChange = vi.fn()

    render(
      <div ref={stageRef} id="drag-cancel-stage">
        <button id="first-el">First</button>
        <button id="second-el">Second</button>
        <Annotator
          defaultActive
          annotatable={false}
          containerRef={stageRef}
          onPick={onPick}
          onActiveChange={onActiveChange}
        />
      </div>
    )

    const stage = stageRef.current
    const first = document.getElementById('first-el')
    const second = document.getElementById('second-el')
    expect(stage && first && second).toBeTruthy()
    if (!stage || !first || !second) return
    mockRect(stage, { left: 0, top: 0, width: 600, height: 400 })

    // Start dragging marquee, then press Escape -> aborts marquee cleanly while staying active
    fireEvent.pointerDown(stage, { button: 0, clientX: 20, clientY: 20 })
    fireEvent.pointerMove(stage, { clientX: 160, clientY: 140 })
    expect(document.querySelector('[data-slot="marquee-box"]')).not.toBeNull()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.querySelector('[data-slot="marquee-box"]')).toBeNull()
    expect(screen.getByRole('toolbar')).toBeTruthy()
    expect(onPick).not.toHaveBeenCalled()

    // Select two elements in multiple mode -> verify count, badge removal, Clear, and Done
    fireEvent.click(first)
    fireEvent.click(second)
    expect(document.querySelectorAll('[data-slot="selection-badge"]')).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: 'Remove selection 1: button#first-el' }))
    expect(document.querySelectorAll('[data-slot="selection-badge"]')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(document.querySelectorAll('[data-slot="selection-badge"]')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onActiveChange).toHaveBeenCalledWith(false)
    expect(screen.queryByRole('toolbar')).toBeNull()
  })

  it('supports static pixel rect regions and controlled active/items props', () => {
    const onActiveChange = vi.fn()
    const onItemsChange = vi.fn()
    const staticRegions: readonly AnnotatorRegion[] = [
      {
        id: 'layer-banner',
        label: 'Design · Hero Banner',
        rect: { left: 20, top: 30, width: 200, height: 80 }
      }
    ]

    render(
      <div>
        <Annotator
          active
          items={[]}
          onActiveChange={onActiveChange}
          onItemsChange={onItemsChange}
          annotatable={false}
          regions={staticRegions}
        />
        <div id="canvas-area">Canvas</div>
      </div>
    )

    const canvas = document.getElementById('canvas-area')
    expect(canvas).not.toBeNull()
    if (!canvas) return

    fireEvent.pointerMove(canvas, { clientX: 80, clientY: 60 })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'Design · Hero Banner'
    )

    fireEvent.click(canvas, { clientX: 80, clientY: 60 })
    expect(onItemsChange).toHaveBeenCalledTimes(1)
    // Controlled items={[]} remains empty until parent updates prop
    expect(document.querySelectorAll('[data-slot="selection-badge"]')).toHaveLength(0)

    // Controlled active={true} notifies parent on Done without self-mutating
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onActiveChange).toHaveBeenCalledWith(false)
    expect(screen.getByRole('toolbar')).toBeTruthy()
  })
})

function createDeferred<T>() {
  let resolveFn: ((value: T) => void) | undefined
  let rejectFn: ((reason?: unknown) => void) | undefined
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve
    rejectFn = reject
  })
  return {
    promise,
    resolve(value: T) {
      resolveFn?.(value)
    },
    reject(reason?: unknown) {
      rejectFn?.(reason)
    }
  }
}

describe('Annotator content capture & preview', () => {
  it('extracts DOM text and HTML by default and omits capture when capture={false}', () => {
    const onPickEnabled = vi.fn()
    const onPickDisabled = vi.fn()

    const { rerender } = render(
      <div>
        <Annotator key="enabled" defaultActive annotatable={false} onPick={onPickEnabled} />
        <article id="summary-card">
          <h3>Edge Latency</h3>
          <p>38 ms P95</p>
        </article>
      </div>
    )

    const card = document.getElementById('summary-card')
    expect(card).not.toBeNull()
    if (!card) return
    mockRect(card, { left: 10, top: 20, width: 220, height: 80 })

    fireEvent.click(card)
    expect(onPickEnabled).toHaveBeenCalledTimes(1)
    // Why: Vitest mock call arguments are typed as unknown[]; narrow to AnnotatorItem for assertion.
    const picked = onPickEnabled.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(picked?.capture?.text).toContain('Edge Latency')
    expect(picked?.capture?.text).toContain('38 ms P95')
    expect(picked?.capture?.html).toContain('<article id="summary-card">')

    rerender(
      <div>
        <Annotator
          key="disabled"
          defaultActive
          annotatable={false}
          capture={false}
          onPick={onPickDisabled}
        />
        <article id="summary-card">
          <h3>Edge Latency</h3>
          <p>38 ms P95</p>
        </article>
      </div>
    )

    fireEvent.click(card)
    expect(onPickDisabled).toHaveBeenCalledTimes(1)
    // Why: Vitest mock call arguments are typed as unknown[]; narrow to AnnotatorItem for assertion.
    const disabledPicked = onPickDisabled.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(disabledPicked?.capture).toBeUndefined()
  })

  it('extracts intersecting text for marquee regions and shows region preview in the built-in capsule', () => {
    const stageRef = createRef<HTMLDivElement>()
    const onPick = vi.fn()

    render(
      <div ref={stageRef} id="region-capture-stage">
        <p id="inside-copy">Quarterly SLO report</p>
        <p id="outside-copy">Unrelated footer copy</p>
        <Annotator defaultActive containerRef={stageRef} onPick={onPick} />
      </div>
    )

    const stage = stageRef.current
    const inside = document.getElementById('inside-copy')
    const outside = document.getElementById('outside-copy')
    expect(stage && inside && outside).toBeTruthy()
    if (!stage || !inside || !outside) return

    mockRect(stage, { left: 0, top: 0, width: 500, height: 400 })
    mockRect(inside, { left: 30, top: 40, width: 180, height: 24 })
    mockRect(outside, { left: 30, top: 320, width: 180, height: 24 })

    fireEvent.pointerDown(stage, { button: 0, clientX: 20, clientY: 30 })
    fireEvent.pointerMove(stage, { clientX: 240, clientY: 90 })
    fireEvent.pointerUp(stage, { button: 0, clientX: 240, clientY: 90 })

    const preview = document.querySelector('[data-slot="capture-preview"]')
    expect(preview).not.toBeNull()
    expect(preview?.textContent).toContain('Quarterly SLO report')
    expect(preview?.textContent).not.toContain('Unrelated footer copy')

    const input = screen.getByRole('textbox', { name: 'Instruction for selection' })
    fireEvent.change(input, { target: { value: 'Verify numbers' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onPick).toHaveBeenCalledTimes(1)
    // Why: Vitest mock call arguments are typed as unknown[]; narrow to AnnotatorItem for assertion.
    const picked = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(picked?.kind).toBe('region')
    expect(picked?.note).toBe('Verify numbers')
    expect(picked?.capture?.text).toContain('Quarterly SLO report')
    expect(picked?.capture?.text).not.toContain('Unrelated footer copy')
  })

  it('renders custom capture thumbnail with classNames.capturePreview and respects showCapturePreview={false}', () => {
    const sampleDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const customCapture = vi.fn(
      (_item: AnnotatorItem, _ctx: AnnotatorCaptureContext): AnnotatorCapture => ({
        dataUrl: sampleDataUrl,
        mimeType: 'image/png',
        width: 320,
        height: 180,
        text: 'Hero snapshot'
      })
    )
    const onPick = vi.fn()

    const { rerender } = render(
      <div>
        <Annotator
          defaultActive
          capture={customCapture}
          showCapturePreview
          classNames={{ capturePreview: 'custom-preview-slot' }}
          labels={{ capturePreviewAlt: 'Captured hero' }}
          onPick={onPick}
        />
        <button id="hero-btn">Hero CTA</button>
      </div>
    )

    const heroBtn = document.getElementById('hero-btn')
    expect(heroBtn).not.toBeNull()
    if (!heroBtn) return
    mockRect(heroBtn, { left: 40, top: 60, width: 120, height: 36 })

    fireEvent.click(heroBtn)
    const preview = document.querySelector('[data-slot="capture-preview"]')
    expect(preview).not.toBeNull()
    expect(preview?.className).toContain('kumi-an-capture-preview')
    expect(preview?.className).toContain('custom-preview-slot')
    expect(preview?.textContent).toContain('PNG · 320×180')
    expect(preview?.textContent).toContain('Hero snapshot')
    const img = screen.getByAltText('Captured hero')
    expect(img.getAttribute('src')).toBe(sampleDataUrl)

    // Cancel and re-test with showCapturePreview={false}: preview hides, capture data still delivered
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.querySelector('[data-slot="note-popover"]')).toBeNull()

    rerender(
      <div>
        <Annotator
          defaultActive
          capture={customCapture}
          showCapturePreview={false}
          onPick={onPick}
        />
        <button id="hero-btn">Hero CTA</button>
      </div>
    )

    fireEvent.click(heroBtn)
    expect(document.querySelector('[data-slot="note-popover"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="capture-preview"]')).toBeNull()

    const input = screen.getByRole('textbox', { name: 'Instruction for selection' })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onPick).toHaveBeenCalledTimes(1)
    // Why: Vitest mock call arguments are typed as unknown[]; narrow to AnnotatorItem for assertion.
    const picked = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(picked?.capture?.dataUrl).toBe(sampleDataUrl)
    expect(picked?.capture?.width).toBe(320)
    expect(picked?.capture?.height).toBe(180)
  })

  it('streams capturing state into renderPopover, resolves without stealing focus, and aborts on cancel', async () => {
    const deferredFirst = createDeferred<AnnotatorCapture | null>()
    const deferredSecond = createDeferred<AnnotatorCapture | null>()
    const signals: AbortSignal[] = []
    let callCount = 0

    const asyncCapture = vi.fn((_item: AnnotatorItem, ctx: AnnotatorCaptureContext) => {
      signals.push(ctx.signal)
      callCount += 1
      return callCount === 1 ? deferredFirst.promise : deferredSecond.promise
    })
    const onPick = vi.fn()

    render(
      <div>
        <Annotator
          defaultActive
          capture={asyncCapture}
          onPick={onPick}
          renderPopover={({ item, capturing, note, setNote, submit, cancel }) => (
            <div data-testid="custom-capsule" data-capturing={capturing ? 'true' : 'false'}>
              {item.capture?.dataUrl ? (
                <img src={item.capture.dataUrl} alt="Custom captured preview" />
              ) : null}
              <input
                aria-label="Custom note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button type="button" onClick={() => submit()}>
                Send
              </button>
              <button type="button" onClick={cancel}>
                Dismiss
              </button>
            </div>
          )}
        />
        <button id="async-target">Async Card</button>
      </div>
    )

    const target = document.getElementById('async-target')
    expect(target).not.toBeNull()
    if (!target) return
    mockRect(target, { left: 20, top: 20, width: 140, height: 40 })

    // 1. Pick -> capturing starts as true; user focuses input and types before capture resolves
    fireEvent.click(target)
    const capsule = screen.getByTestId('custom-capsule')
    expect(capsule.getAttribute('data-capturing')).toBe('true')
    expect(screen.queryByAltText('Custom captured preview')).toBeNull()

    const customInput = screen.getByLabelText('Custom note')
    customInput.focus()
    fireEvent.change(customInput, { target: { value: 'Tighten padding' } })
    expect(document.activeElement).toBe(customInput)

    await act(async () => {
      deferredFirst.resolve({
        dataUrl: 'data:image/png;base64,AAAA',
        mimeType: 'image/png',
        width: 140,
        height: 40
      })
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(screen.getByTestId('custom-capsule').getAttribute('data-capturing')).toBe('false')
    })
    expect(screen.getByAltText('Custom captured preview').getAttribute('src')).toBe(
      'data:image/png;base64,AAAA'
    )
    expect(document.activeElement).toBe(customInput)

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onPick).toHaveBeenCalledTimes(1)
    // Why: Vitest mock call arguments are typed as unknown[]; narrow to AnnotatorItem for assertion.
    const sent = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(sent?.note).toBe('Tighten padding')
    expect(sent?.capture?.dataUrl).toBe('data:image/png;base64,AAAA')

    // 2. Pick again and cancel while capture is still pending -> AbortSignal fires and onPick is not called
    fireEvent.click(target)
    expect(signals).toHaveLength(2)
    expect(signals[1]?.aborted).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(signals[1]?.aborted).toBe(true)

    await act(async () => {
      deferredSecond.resolve({ dataUrl: 'data:image/png;base64,BBBB', mimeType: 'image/png' })
      await Promise.resolve()
    })
    expect(onPick).toHaveBeenCalledTimes(1)
  })

  it('awaits in-flight async capture when user submits immediately before capture settles', async () => {
    const deferred = createDeferred<AnnotatorCapture | null>()
    const onPick = vi.fn()
    const onItemsChange = vi.fn()

    render(
      <div>
        <Annotator
          defaultActive
          capture={() => deferred.promise}
          onPick={onPick}
          onItemsChange={onItemsChange}
        />
        <button id="fast-submit-target">Fast Target</button>
      </div>
    )

    const target = document.getElementById('fast-submit-target')
    expect(target).not.toBeNull()
    if (!target) return
    mockRect(target, { left: 20, top: 20, width: 120, height: 32 })

    fireEvent.click(target)
    // Spinner-only preview is visible while capturing (no "Loading" text)
    const preview = document.querySelector('[data-slot="capture-preview"]')
    expect(preview?.getAttribute('data-capturing')).toBe('true')
    expect(preview?.textContent?.trim()).toBe('')

    const input = screen.getByRole('textbox', { name: 'Instruction for selection' })
    fireEvent.change(input, { target: { value: 'Ship fast' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    // Capsule closes immediately while async capture settles in the background
    expect(document.querySelector('[data-slot="note-popover"]')).toBeNull()
    expect(onPick).not.toHaveBeenCalled()

    await act(async () => {
      deferred.resolve({
        dataUrl: 'data:image/png;base64,FAST',
        mimeType: 'image/png',
        width: 120,
        height: 32
      })
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(onPick).toHaveBeenCalledTimes(1)
    })
    // Why: Vitest mock call arguments are typed as unknown[]; narrow to AnnotatorItem for assertion.
    const picked = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(picked?.note).toBe('Ship fast')
    expect(picked?.capture?.dataUrl).toBe('data:image/png;base64,FAST')
    expect(onItemsChange).toHaveBeenCalledTimes(1)
  })

  it('delivers async capture payload in silent annotatable={false} mode', async () => {
    const deferred = createDeferred<AnnotatorCapture | null>()
    const onPick = vi.fn()

    render(
      <div>
        <Annotator
          defaultActive
          annotatable={false}
          capture={() => deferred.promise}
          onPick={onPick}
        />
        <button id="silent-target">Silent Button</button>
      </div>
    )

    const target = document.getElementById('silent-target')
    expect(target).not.toBeNull()
    if (!target) return
    mockRect(target, { left: 0, top: 0, width: 100, height: 32 })

    fireEvent.click(target)
    expect(onPick).not.toHaveBeenCalled()

    await act(async () => {
      deferred.resolve({
        dataUrl: 'data:image/png;base64,SILENT',
        mimeType: 'image/png',
        width: 100,
        height: 32
      })
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(onPick).toHaveBeenCalledTimes(1)
    })
    // Why: Vitest mock call arguments are typed as unknown[]; narrow to AnnotatorItem for assertion.
    const picked = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(picked?.capture?.dataUrl).toBe('data:image/png;base64,SILENT')
  })

  it('crops overlapping canvas bitmap synchronously via runBuiltinCapture and returns dataUrl + Blob', () => {
    const stage = document.createElement('div')
    const sourceCanvas = document.createElement('canvas')
    sourceCanvas.width = 400
    sourceCanvas.height = 200
    stage.appendChild(sourceCanvas)
    document.body.appendChild(stage)

    mockRect(stage, { left: 0, top: 0, width: 200, height: 100 })
    mockRect(sourceCanvas, { left: 0, top: 0, width: 200, height: 100 })

    const drawImage = vi.fn()
    const fakeCtx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      drawImage
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      // Why: jsdom does not provide a native 2D canvas context; return a minimal mock for drawImage verification.
      return fakeCtx as unknown as CanvasRenderingContext2D
    })
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(tinyPng)

    const controller = new AbortController()
    const regionItem: AnnotatorItem = {
      id: 'reg-1',
      kind: 'region',
      rect: { left: 50, top: 25, width: 100, height: 50 }
    }

    const result = runBuiltinCapture(regionItem, {
      container: stage,
      pierceShadowDom: true,
      signal: controller.signal
    })

    expect(result.async).toBeUndefined()
    expect(drawImage).toHaveBeenCalledTimes(1)
    // Source canvas is 400x200 displayed in 200x100 -> scale 2x: (50,25,100,50) maps to (100,50,200,100)
    expect(drawImage).toHaveBeenCalledWith(sourceCanvas, 100, 50, 200, 100, 0, 0, 100, 50)
    expect(result.sync?.dataUrl).toBe(tinyPng)
    expect(result.sync?.mimeType).toBe('image/png')
    expect(result.sync?.width).toBe(100)
    expect(result.sync?.height).toBe(50)
    expect(result.sync?.blob).toBeInstanceOf(Blob)
    expect(result.sync?.blob?.type).toBe('image/png')

    stage.remove()
  })
})

describe('Annotator P0-9 hardening invariants', () => {
  it('prevents host spread props from stripping internal self-ignore, scope, or slot invariants on root', () => {
    const rootRef = createRef<HTMLDivElement>()
    const hostileProps = {
      'data-kumi-annotator-ignore': undefined,
      'data-kumi-annotator-ui': undefined,
      'data-kumi-scope': undefined,
      'data-slot': 'evil',
      'data-active': 'false',
      'data-mode': 'evil',
      'data-testid': 'hardened-root'
    }

    render(<Annotator ref={rootRef} defaultActive mode="single" {...hostileProps} />)

    const root = screen.getByTestId('hardened-root')
    expect(rootRef.current).toBe(root)
    expect(root.getAttribute('data-kumi-annotator-ignore')).toBe('')
    expect(root.getAttribute('data-kumi-annotator-ui')).toBe('')
    expect(root.getAttribute('data-kumi-scope')).toBe('')
    expect(root.getAttribute('data-slot')).toBe('root')
    expect(root.getAttribute('data-active')).toBe('true')
    expect(root.getAttribute('data-mode')).toBe('single')
  })

  it('does not let malformed ignoreSelector bypass [data-kumi-annotator-ignore] on ancestors or Shadow hosts and drops legacy picker-ignore alias', () => {
    const onPick = vi.fn()
    const ancestorBtnClick = vi.fn()
    const shadowBtnClick = vi.fn()

    render(
      <div>
        <Annotator defaultActive annotatable={false} ignoreSelector="[invalid" onPick={onPick} />
        <div data-kumi-annotator-ignore="">
          <button id="ignored-ancestor-btn" onClick={ancestorBtnClick}>
            Ancestor Ignored
          </button>
          <div id="ignored-shadow-host" />
        </div>
        <div id="direct-shadow-host" data-kumi-annotator-ignore="" />
        <div data-kumi-picker-ignore="">
          <button id="legacy-picker-ignore-btn">Legacy Alias</button>
        </div>
      </div>
    )

    const ancestorBtn = document.getElementById('ignored-ancestor-btn')
    const nestedShadowHost = document.getElementById('ignored-shadow-host')
    const directShadowHost = document.getElementById('direct-shadow-host')
    const legacyBtn = document.getElementById('legacy-picker-ignore-btn')
    expect(ancestorBtn && nestedShadowHost && directShadowHost && legacyBtn).toBeTruthy()
    if (!ancestorBtn || !nestedShadowHost || !directShadowHost || !legacyBtn) return

    const nestedShadow = nestedShadowHost.attachShadow({ mode: 'open' })
    const nestedShadowBtn = document.createElement('button')
    nestedShadowBtn.textContent = 'Nested Shadow Ignored'
    nestedShadowBtn.addEventListener('click', shadowBtnClick)
    nestedShadow.appendChild(nestedShadowBtn)

    const directShadow = directShadowHost.attachShadow({ mode: 'open' })
    const directShadowBtn = document.createElement('button')
    directShadowBtn.textContent = 'Direct Shadow Ignored'
    directShadow.appendChild(directShadowBtn)

    expect(isHardIgnoredElement(ancestorBtn, '[invalid')).toBe(true)
    expect(isHardIgnoredElement(nestedShadowBtn, '[invalid')).toBe(true)
    expect(isHardIgnoredElement(directShadowBtn, '[invalid')).toBe(true)
    // Legacy [data-kumi-picker-ignore] alias was removed; only [data-kumi-annotator-ignore] applies.
    expect(isHardIgnoredElement(legacyBtn)).toBe(false)

    fireEvent.pointerMove(nestedShadowBtn, { clientX: 20, clientY: 20 })
    expect(document.querySelector('[data-slot="hover-box"]')).toBeNull()
    fireEvent.click(nestedShadowBtn)
    expect(onPick).not.toHaveBeenCalled()
    expect(shadowBtnClick).toHaveBeenCalledTimes(1)

    fireEvent.click(ancestorBtn)
    expect(onPick).not.toHaveBeenCalled()
    expect(ancestorBtnClick).toHaveBeenCalledTimes(1)
  })

  it('passes clicks inside ignoreSelector elements through to onClick without swallowing even while a note draft is open', () => {
    const onPick = vi.fn()
    const ignoredClick = vi.fn()

    render(
      <div>
        <Annotator defaultActive ignoreSelector=".host-ignore" onPick={onPick} />
        <button id="normal-target">Normal Target</button>
        <div className="host-ignore">
          <button id="ignored-child-btn" onClick={ignoredClick}>
            Host Action
          </button>
        </div>
      </div>
    )

    const normalTarget = document.getElementById('normal-target')
    const ignoredBtn = document.getElementById('ignored-child-btn')
    expect(normalTarget && ignoredBtn).toBeTruthy()
    if (!normalTarget || !ignoredBtn) return
    mockRect(normalTarget, { left: 10, top: 10, width: 120, height: 32 })
    mockRect(ignoredBtn, { left: 160, top: 10, width: 120, height: 32 })

    // 1. Direct click on ignored element passes through to host onClick
    fireEvent.pointerDown(ignoredBtn, { button: 0, clientX: 180, clientY: 20 })
    fireEvent.pointerUp(ignoredBtn, { button: 0, clientX: 180, clientY: 20 })
    fireEvent.click(ignoredBtn, { clientX: 180, clientY: 20 })
    expect(ignoredClick).toHaveBeenCalledTimes(1)
    expect(onPick).not.toHaveBeenCalled()

    // 2. Open floating command capsule on normalTarget, then click ignored element -> click still reaches host onClick and is not swallowed
    fireEvent.click(normalTarget, { clientX: 40, clientY: 20 })
    expect(screen.getByRole('dialog', { name: 'Annotation note' })).toBeTruthy()

    fireEvent.click(ignoredBtn, { clientX: 180, clientY: 20 })
    expect(ignoredClick).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('dialog', { name: 'Annotation note' })).toBeTruthy()
    expect(onPick).not.toHaveBeenCalled()
  })

  it('isolates SecurityError during cross-origin iframe cleanup and re-binds dynamically loaded same-origin iframes on load', () => {
    const stageRef = createRef<HTMLDivElement>()
    const onPick = vi.fn()

    const { rerender, unmount } = render(
      <div ref={stageRef} id="iframe-hardening-stage">
        <iframe id="navigating-frame" title="Navigating frame" />
        <iframe id="healthy-frame" title="Healthy frame" />
        <iframe id="late-frame" title="Late loading frame" />
        <Annotator active={false} annotatable={false} containerRef={stageRef} onPick={onPick} />
      </div>
    )

    const stage = stageRef.current
    const navFrame = document.getElementById('navigating-frame')
    const healthyFrame = document.getElementById('healthy-frame')
    const lateFrame = document.getElementById('late-frame')
    expect(stage && navFrame && healthyFrame && lateFrame).toBeTruthy()
    if (!stage || !navFrame || !healthyFrame || !lateFrame) return

    mockRect(stage, { left: 0, top: 0, width: 800, height: 600 })
    mockRect(navFrame, { left: 10, top: 10, width: 200, height: 150 })
    mockRect(healthyFrame, { left: 220, top: 10, width: 200, height: 150 })
    mockRect(lateFrame, { left: 430, top: 10, width: 200, height: 150 })

    const navDoc = document.implementation.createHTMLDocument('NavFrame')
    const healthyDoc = document.implementation.createHTMLDocument('HealthyFrame')
    let lateDoc: Document | null = null

    Object.defineProperty(navFrame, 'contentDocument', {
      configurable: true,
      get: () => navDoc
    })
    Object.defineProperty(healthyFrame, 'contentDocument', {
      configurable: true,
      get: () => healthyDoc
    })
    Object.defineProperty(lateFrame, 'contentDocument', {
      configurable: true,
      get: () => lateDoc
    })

    const healthyRemoveSpy = vi.spyOn(healthyDoc, 'removeEventListener')
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame')
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 77)

    // Activate annotator so iframe listeners bind (lateFrame starts with contentDocument === null)
    rerender(
      <div ref={stageRef} id="iframe-hardening-stage">
        <iframe id="navigating-frame" title="Navigating frame" />
        <iframe id="healthy-frame" title="Healthy frame" />
        <iframe id="late-frame" title="Late loading frame" />
        <Annotator active annotatable={false} containerRef={stageRef} onPick={onPick} />
      </div>
    )

    // Dynamically load same-origin content into lateFrame and fire load -> listeners re-bind
    const loadedLateDoc = document.implementation.createHTMLDocument('LateFrame')
    const lateBtn = loadedLateDoc.createElement('button')
    lateBtn.id = 'late-frame-btn'
    lateBtn.textContent = 'Loaded Later'
    loadedLateDoc.body.appendChild(lateBtn)
    mockRect(lateBtn, { left: 20, top: 25, width: 100, height: 30 })
    lateDoc = loadedLateDoc

    fireEvent.load(lateFrame)
    act(() => {
      lateBtn.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 30, clientY: 35 })
      )
    })
    expect(onPick).toHaveBeenCalledTimes(1)
    // Why: Narrow Vitest mock call tuple to AnnotatorItem.
    const picked = onPick.mock.calls[0]?.[0] as AnnotatorItem | undefined
    expect(picked?.element).toBe(lateBtn)
    expect(picked?.selector).toBe('#late-frame >>> #late-frame-btn')

    // Queue a pending pointer rAF to ensure cancelPendingPointerRaf still runs even when an iframe throws
    fireEvent.pointerMove(stage, { clientX: 50, clientY: 50 })

    // Simulate navFrame having navigated cross-origin so removeEventListener throws SecurityError
    vi.spyOn(navDoc, 'removeEventListener').mockImplementation(() => {
      throw new DOMException('Blocked cross-origin frame', 'SecurityError')
    })

    expect(() => {
      rerender(
        <div ref={stageRef} id="iframe-hardening-stage">
          <iframe id="navigating-frame" title="Navigating frame" />
          <iframe id="healthy-frame" title="Healthy frame" />
          <iframe id="late-frame" title="Late loading frame" />
          <Annotator active={false} annotatable={false} containerRef={stageRef} onPick={onPick} />
        </div>
      )
    }).not.toThrow()

    // Healthy iframe cleanup AND pending pointer rAF cancellation both completed
    expect(healthyRemoveSpy).toHaveBeenCalledTimes(9)
    expect(cancelRafSpy).toHaveBeenCalledWith(77)

    // Re-activate while navDoc throws on addEventListener and unmount -> still no unhandled errors
    vi.spyOn(navDoc, 'addEventListener').mockImplementation(() => {
      throw new DOMException('Blocked cross-origin frame', 'SecurityError')
    })
    expect(() => {
      rerender(
        <div ref={stageRef} id="iframe-hardening-stage">
          <iframe id="navigating-frame" title="Navigating frame" />
          <iframe id="healthy-frame" title="Healthy frame" />
          <iframe id="late-frame" title="Late loading frame" />
          <Annotator active annotatable={false} containerRef={stageRef} onPick={onPick} />
        </div>
      )
    }).not.toThrow()
    expect(() => unmount()).not.toThrow()
  })

  it('supports explicit density prop overrides and strips data-kumi-density when unstyled', () => {
    const { rerender } = render(
      <KumiProvider density="compact">
        <Annotator data-testid="density-annotator" density="comfortable" />
      </KumiProvider>
    )

    expect(screen.getByTestId('density-annotator').getAttribute('data-kumi-density')).toBe(
      'comfortable'
    )

    rerender(
      <KumiProvider density="comfortable">
        <Annotator data-testid="density-annotator" density="compact" />
      </KumiProvider>
    )
    expect(screen.getByTestId('density-annotator').getAttribute('data-kumi-density')).toBe(
      'compact'
    )

    rerender(
      <KumiProvider density="compact">
        <Annotator data-testid="density-annotator" density="compact" unstyled />
      </KumiProvider>
    )
    expect(screen.getByTestId('density-annotator').hasAttribute('data-kumi-density')).toBe(false)
  })

  it('renders cleanly during SSR renderToString without throwing', () => {
    const html = renderToString(<Annotator />)
    expect(html).toContain('data-kumi-scope')
    expect(html).toContain('Annotate')
  })
})
