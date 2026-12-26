// Unit and interaction tests for @jeryfan/kumi/element-picker covering selector synthesis, snapshot extraction, click interception, ignore barriers, keyboard traversal, multi-select, inline annotations, scoping, and styling contracts.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  buildCssSelector,
  buildDomPath,
  extractElementSnapshot,
  findPickableTarget,
  walkDomHierarchy
} from './domUtils.js'
import { ElementPicker } from './ElementPicker.js'
import type { ElementPickItem } from './types.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function mockRect(el: Element, rect: { top: number; left: number; width: number; height: number }) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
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

describe('domUtils', () => {
  it('buildCssSelector prefers stable #id, [data-testid], [data-slot], meaningful classes, and :nth-of-type fallback', () => {
    render(
      <main>
        <button id="save-action" className="btn primary">
          Save
        </button>
        <button id=":r0:" data-testid="deploy-btn" className="css-1a2b3c4 px-4 hover:bg-blue-500">
          Deploy
        </button>
        <div data-slot="unique-banner">Banner</div>
        <ul className="nav-list">
          <li className="nav-item">One</li>
          <li className="nav-item">Two</li>
        </ul>
      </main>
    )

    const saveBtn = document.getElementById('save-action')
    const deployBtn = screen.getByTestId('deploy-btn')
    const banner = document.querySelector('[data-slot="unique-banner"]')
    const items = document.querySelectorAll('li.nav-item')
    const secondItem = items[1]

    expect(saveBtn).not.toBeNull()
    expect(banner).not.toBeNull()
    expect(secondItem).not.toBeUndefined()

    if (saveBtn) {
      expect(buildCssSelector(saveBtn)).toBe('#save-action')
    }
    expect(buildCssSelector(deployBtn)).toBe('[data-testid="deploy-btn"]')
    if (banner) {
      expect(buildCssSelector(banner)).toBe('[data-slot="unique-banner"]')
    }
    if (secondItem) {
      const sel = buildCssSelector(secondItem)
      expect(sel).toContain(':nth-of-type(2)')
      expect(sel).not.toContain('css-1a2b3c4')
      expect(document.querySelector(sel)).toBe(secondItem)
    }
  })

  it('buildCssSelector filters ephemeral empty classes and hashed CSS-in-JS tokens', () => {
    render(
      <section className="card-shell">
        <button className="  css-9f8e7d6   sc-ab12cd   cta-button   [&>svg]:size-4 ">Go</button>
      </section>
    )
    const btn = screen.getByRole('button', { name: 'Go' })
    const selector = buildCssSelector(btn)
    expect(selector).toContain('button.cta-button')
    expect(selector).not.toContain('css-9f8e7d6')
    expect(selector).not.toContain('sc-ab12cd')
    expect(selector).not.toContain('[&>svg]')
    expect(document.querySelector(selector)).toBe(btn)
  })

  it('buildDomPath builds a compact top-down breadcrumb bounded by optional root', () => {
    render(
      <div id="outer">
        <main>
          <section className="card">
            <button className="primary">Run</button>
          </section>
        </main>
      </div>
    )

    const main = document.querySelector('main')
    const button = screen.getByRole('button', { name: 'Run' })
    expect(buildDomPath(button, main)).toEqual(['main', 'section.card', 'button.primary'])
  })

  it('extractElementSnapshot returns styles, rect, componentHint, and 120-char collapsed textPreview', () => {
    const longText = `   Hello   world   ${'a'.repeat(150)}   `
    render(
      <main>
        <button
          id="hero-cta"
          role="button"
          aria-label="Launch workspace"
          data-kumi-component="HeroAction"
          className="kumi-btn primary"
          style={{
            display: 'inline-flex',
            position: 'relative',
            color: 'rgb(20, 21, 24)',
            backgroundColor: 'rgb(255, 255, 255)',
            fontSize: '14px',
            fontFamily: 'Inter, sans-serif',
            padding: '8px 12px',
            borderRadius: '8px'
          }}
        >
          {longText}
        </button>
      </main>
    )

    const btn = document.getElementById('hero-cta')
    expect(btn).not.toBeNull()
    if (!btn) return
    mockRect(btn, { top: 40, left: 80, width: 124, height: 36 })

    const snapshot = extractElementSnapshot(btn, { note: 'Make corners rounder' })
    expect(snapshot.selector).toBe('#hero-cta')
    expect(snapshot.tagName).toBe('button')
    expect(snapshot.idAttr).toBe('hero-cta')
    expect(snapshot.classList).toEqual(['kumi-btn', 'primary'])
    expect(snapshot.role).toBe('button')
    expect(snapshot.ariaLabel).toBe('Launch workspace')
    expect(snapshot.componentHint).toBe('HeroAction')
    expect(snapshot.rect).toEqual({ top: 40, left: 80, width: 124, height: 36 })
    expect(snapshot.computedStyles.display).toBe('inline-flex')
    expect(snapshot.computedStyles.fontSize).toBe('14px')
    expect(snapshot.computedStyles.borderRadius).toBe('8px')
    expect(snapshot.textPreview.length).toBeLessThanOrEqual(120)
    expect(snapshot.textPreview.startsWith('Hello world ')).toBe(true)
    expect(snapshot.textPreview.endsWith('…')).toBe(true)
    expect(snapshot.note).toBe('Make corners rounder')
    expect(snapshot.element).toBe(btn)
  })

  it('findPickableTarget skips picker overlay, respects ignore barriers, and applies filter', () => {
    render(
      <div id="stage">
        <div data-kumi-picker-overlay="" />
        <button id="real-btn">
          <span id="inner-label">Click</span>
        </button>
        <div data-kumi-picker-ignore="">
          <button id="ignored-btn">Ignored</button>
        </div>
      </div>
    )

    const overlay = document.querySelector('[data-kumi-picker-overlay]')
    const btn = document.getElementById('real-btn')
    const span = document.getElementById('inner-label')
    const ignoredBtn = document.getElementById('ignored-btn')
    const stage = document.getElementById('stage')

    expect(overlay && btn && span && ignoredBtn && stage).toBeTruthy()
    if (!overlay || !btn || !span || !ignoredBtn || !stage) return

    const mockDoc = {
      elementsFromPoint: vi.fn((x: number) =>
        x < 100 ? [overlay, span, btn, stage] : [ignoredBtn, stage]
      )
    }
    // Why: Synthetic Document stub provides only elementsFromPoint for unit-testing hit-stack filtering in jsdom.
    const docStub = mockDoc as unknown as Document

    expect(
      findPickableTarget(50, 50, {
        doc: docStub,
        root: stage,
        filter: (el) => el.tagName === 'BUTTON'
      })
    ).toBe(btn)

    expect(findPickableTarget(150, 50, { doc: docStub, root: stage })).toBeNull()
  })

  it('walkDomHierarchy walks parent and child within root bounds', () => {
    render(
      <div id="scope-root">
        <section id="card">
          <button id="leaf">Leaf</button>
        </section>
      </div>
    )

    const scopeRoot = document.getElementById('scope-root')
    const card = document.getElementById('card')
    const leaf = document.getElementById('leaf')
    expect(scopeRoot && card && leaf).toBeTruthy()
    if (!scopeRoot || !card || !leaf) return

    expect(walkDomHierarchy(leaf, 'parent', scopeRoot)).toBe(card)
    expect(walkDomHierarchy(card, 'parent', scopeRoot)).toBe(scopeRoot)
    expect(walkDomHierarchy(scopeRoot, 'parent', scopeRoot)).toBeNull()
    expect(walkDomHierarchy(scopeRoot, 'child', scopeRoot)).toBe(card)
    expect(walkDomHierarchy(card, 'child', scopeRoot, undefined, { preferredChild: leaf })).toBe(
      leaf
    )
  })
})

describe('ElementPicker component', () => {
  it('picks hovered element on click without firing the target button onClick handler', () => {
    const targetClick = vi.fn()
    const onPick = vi.fn()
    const onSelectedChange = vi.fn()

    render(
      <div>
        <ElementPicker onPick={onPick} onSelectedChange={onSelectedChange} />
        <button className="kumi-btn" onClick={targetClick}>
          Submit Order
        </button>
      </div>
    )

    const targetBtn = screen.getByRole('button', { name: 'Submit Order' })
    mockRect(targetBtn, { top: 120, left: 60, width: 124, height: 36 })

    // Activate picker via default trigger
    const trigger = screen.getByRole('button', { name: 'Toggle element picker' })
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('toolbar', { name: 'Element picker controls' })).toBeTruthy()

    // Hover target button -> verify hover box and badge
    fireEvent.pointerMove(targetBtn, { clientX: 80, clientY: 130 })
    const badge = document.querySelector('[data-slot="hover-badge"]')
    expect(badge?.textContent).toContain('button.kumi-btn')
    expect(badge?.textContent).toContain('124×36')
    expect(badge?.getAttribute('data-placement')).toBe('top')

    // Click target button -> intercepted, real onClick NOT fired
    fireEvent.click(targetBtn)
    expect(targetClick).not.toHaveBeenCalled()
    expect(onPick).toHaveBeenCalledTimes(1)
    const picked = onPick.mock.calls[0]?.[0] as ElementPickItem | undefined
    expect(picked?.tagName).toBe('button')
    expect(picked?.textPreview).toBe('Submit Order')
    expect(onSelectedChange).toHaveBeenCalledTimes(1)

    // Single mode automatically exits picking mode
    expect(trigger.getAttribute('aria-pressed')).toBe('false')

    // Once exited, clicking target button fires its real handler normally
    fireEvent.click(targetBtn)
    expect(targetClick).toHaveBeenCalledTimes(1)
  })

  it('auto-flips hover badge below the element when near the top viewport edge', () => {
    render(
      <div>
        <ElementPicker defaultActive />
        <header className="top-bar">Top bar</header>
      </div>
    )
    const header = document.querySelector('header.top-bar')
    expect(header).not.toBeNull()
    if (!header) return
    mockRect(header, { top: 4, left: 20, width: 400, height: 44 })

    fireEvent.pointerMove(header, { clientX: 50, clientY: 16 })
    const badge = document.querySelector('[data-slot="hover-badge"]')
    expect(badge?.getAttribute('data-placement')).toBe('bottom')
  })

  it('skips [data-kumi-picker-ignore] and custom ignoreSelector elements cleanly', () => {
    const onPick = vi.fn()
    const ignoredClick = vi.fn()

    render(
      <div data-testid="wrapper">
        <ElementPicker defaultActive ignoreSelector=".no-inspect" onPick={onPick} />
        <div data-kumi-picker-ignore="">
          <button onClick={ignoredClick}>Host Control</button>
        </div>
        <button className="no-inspect">Secret Action</button>
        <button className="valid-target">Valid Action</button>
      </div>
    )

    // Ignored host button is never picked and remains clickable
    const hostBtn = screen.getByRole('button', { name: 'Host Control' })
    fireEvent.pointerMove(hostBtn, { clientX: 10, clientY: 10 })
    expect(document.querySelector('[data-slot="hover-box"]')).toBeNull()
    fireEvent.click(hostBtn)
    expect(onPick).not.toHaveBeenCalled()
    expect(ignoredClick).toHaveBeenCalledTimes(1)

    // ignoreSelector button is never picked and never leaks to wrapper
    const secretBtn = screen.getByRole('button', { name: 'Secret Action' })
    fireEvent.pointerMove(secretBtn, { clientX: 20, clientY: 20 })
    expect(document.querySelector('[data-slot="hover-box"]')).toBeNull()
    fireEvent.click(secretBtn)
    expect(onPick).not.toHaveBeenCalled()

    // Valid target picks normally
    fireEvent.click(screen.getByRole('button', { name: 'Valid Action' }))
    expect(onPick).toHaveBeenCalledTimes(1)
  })

  it('supports ArrowUp / ArrowDown parent-child DOM traversal and Enter confirmation', () => {
    const onPick = vi.fn()

    render(
      <main>
        <section className="card-box">
          <div className="card-inner">
            <span className="leaf-text">Price $49</span>
          </div>
        </section>
        <ElementPicker defaultActive onPick={onPick} />
      </main>
    )

    const leaf = document.querySelector('span.leaf-text')
    expect(leaf).not.toBeNull()
    if (!leaf) return

    fireEvent.pointerMove(leaf, { clientX: 40, clientY: 40 })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'span.leaf-text'
    )

    // ArrowUp -> div.card-inner
    fireEvent.keyDown(document, { key: 'ArrowUp' })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'div.card-inner'
    )

    // ArrowUp -> section.card-box
    fireEvent.keyDown(document, { key: 'ArrowUp' })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'section.card-box'
    )

    // ArrowDown -> walks back down traversed stack to div.card-inner
    fireEvent.keyDown(document, { key: 'ArrowDown' })
    expect(document.querySelector('[data-slot="hover-badge"]')?.textContent).toContain(
      'div.card-inner'
    )

    // Enter confirms currently highlighted element
    fireEvent.keyDown(document, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledTimes(1)
    const picked = onPick.mock.calls[0]?.[0] as ElementPickItem | undefined
    expect(picked?.tagName).toBe('div')
    expect(picked?.classList).toContain('card-inner')
  })

  it('cancels picking mode on Escape key', () => {
    const onActiveChange = vi.fn()
    render(<ElementPicker defaultActive onActiveChange={onActiveChange} />)

    expect(screen.getByRole('toolbar', { name: 'Element picker controls' })).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })

    expect(onActiveChange).toHaveBeenCalledWith(false)
    expect(screen.queryByRole('toolbar')).toBeNull()
  })

  it('supports mode="multiple" with numbered selection boxes, badge removal, Clear, and Done', () => {
    const onPick = vi.fn()
    const onSelectedChange = vi.fn()

    render(
      <div>
        <ElementPicker
          mode="multiple"
          defaultActive
          onPick={onPick}
          onSelectedChange={onSelectedChange}
        />
        <button id="first-btn">First</button>
        <button id="second-btn">Second</button>
      </div>
    )

    const first = document.getElementById('first-btn')
    const second = document.getElementById('second-btn')
    expect(first && second).toBeTruthy()
    if (!first || !second) return

    fireEvent.click(first)
    fireEvent.click(second)

    expect(onPick).toHaveBeenCalledTimes(2)
    // Remains active in multiple mode
    expect(screen.getByRole('toolbar', { name: 'Element picker controls' })).toBeTruthy()
    expect(screen.getByText('2 selected')).toBeTruthy()

    const badges = document.querySelectorAll('[data-slot="selection-badge"]')
    expect(badges).toHaveLength(2)
    expect(badges[0]?.textContent).toContain('1')
    expect(badges[1]?.textContent).toContain('2')

    // Remove first selection via × button
    const removeFirst = screen.getByRole('button', { name: /Remove selection 1/i })
    fireEvent.click(removeFirst)
    expect(document.querySelectorAll('[data-slot="selection-badge"]')).toHaveLength(1)
    expect(screen.getByText('1 selected')).toBeTruthy()

    // Clear all selections via toolbar Clear button
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(document.querySelectorAll('[data-slot="selection-badge"]')).toHaveLength(0)

    // Exit via Done button
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('toolbar')).toBeNull()
  })

  it('opens inline note popover when annotatable={true}, handles Escape-first dismissal and Enter submission', () => {
    const onPick = vi.fn()
    const onActiveChange = vi.fn()

    render(
      <div>
        <ElementPicker defaultActive annotatable onPick={onPick} onActiveChange={onActiveChange} />
        <button id="hero-btn">Hero CTA</button>
      </div>
    )

    const heroBtn = document.getElementById('hero-btn')
    expect(heroBtn).not.toBeNull()
    if (!heroBtn) return
    mockRect(heroBtn, { top: 100, left: 80, width: 140, height: 40 })

    // Clicking element opens inline note popover instead of immediately firing onPick
    fireEvent.click(heroBtn)
    expect(onPick).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Element annotation' })).toBeTruthy()

    // First Escape closes note popover only (stays in picking mode)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onActiveChange).not.toHaveBeenCalledWith(false)
    expect(screen.getByRole('toolbar')).toBeTruthy()

    // Click element again, enter instruction, submit
    fireEvent.click(heroBtn)
    const input = screen.getByLabelText('Instruction for selected element')
    fireEvent.change(input, { target: { value: 'Increase contrast in dark mode' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(onPick).toHaveBeenCalledTimes(1)
    const item = onPick.mock.calls[0]?.[0] as ElementPickItem | undefined
    expect(item?.idAttr).toBe('hero-btn')
    expect(item?.note).toBe('Increase contrast in dark mode')
    expect(onActiveChange).toHaveBeenCalledWith(false)
  })

  it('scopes picking strictly inside containerRef while leaving outside elements interactive', () => {
    const onPick = vi.fn()
    const outsideClick = vi.fn()
    const insideClick = vi.fn()
    const scopeRef = createRef<HTMLDivElement>()

    render(
      <div>
        <button onClick={outsideClick}>Outside Button</button>
        <div ref={scopeRef} data-testid="scoped-canvas">
          <button onClick={insideClick}>Inside Button</button>
        </div>
        <ElementPicker defaultActive containerRef={scopeRef} onPick={onPick} />
      </div>
    )

    // Clicking outside containerRef is NOT picked and fires real onClick
    fireEvent.click(screen.getByRole('button', { name: 'Outside Button' }))
    expect(onPick).not.toHaveBeenCalled()
    expect(outsideClick).toHaveBeenCalledTimes(1)

    // Clicking inside containerRef IS picked and blocks real onClick
    fireEvent.click(screen.getByRole('button', { name: 'Inside Button' }))
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(insideClick).not.toHaveBeenCalled()
  })

  it('toggles active state via keyboard shortcut and supports custom renderTrigger', () => {
    render(
      <ElementPicker
        shortcut="Alt+Shift+C"
        renderTrigger={({ active, toggle, count }) => (
          <button type="button" onClick={toggle} data-testid="custom-trigger">
            {active ? 'Active' : 'Idle'} ({count})
          </button>
        )}
      />
    )

    const trigger = screen.getByTestId('custom-trigger')
    expect(trigger.textContent).toBe('Idle (0)')

    fireEvent.keyDown(document, { key: 'c', code: 'KeyC', altKey: true, shiftKey: true })
    expect(trigger.textContent).toBe('Active (0)')

    fireEvent.keyDown(document, { key: 'c', code: 'KeyC', altKey: true, shiftKey: true })
    expect(trigger.textContent).toBe('Idle (0)')
  })

  it('honors standalone data-kumi-scope, unstyled, classNames, ref forwarding, and KumiProvider integration', () => {
    const rootRef = createRef<HTMLDivElement>()

    // 1. Standalone default renders data-kumi-scope without KumiProvider
    const { unmount } = render(
      <ElementPicker ref={rootRef} defaultActive data-testid="picker-root" />
    )
    expect(rootRef.current).toBeInstanceOf(HTMLDivElement)
    expect(rootRef.current?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(rootRef.current?.className).toContain('kumi-ep-root')
    unmount()

    // 2. unstyled={true} strips default classes & scope while preserving classNames & behavior
    const unstyledRef = createRef<HTMLDivElement>()
    render(
      <KumiProvider>
        <ElementPicker
          ref={unstyledRef}
          defaultActive
          annotatable
          unstyled
          className="extra-root"
          classNames={{
            root: 'slot-root',
            trigger: 'slot-trigger',
            overlay: 'slot-overlay',
            hoverBox: 'slot-hover-box',
            hoverBadge: 'slot-hover-badge',
            notePopover: 'slot-popover',
            noteInput: 'slot-note-input',
            toolbar: 'slot-toolbar'
          }}
        />
        <button id="unstyled-target">Target</button>
      </KumiProvider>
    )

    expect(unstyledRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(unstyledRef.current?.className).toBe('slot-root extra-root')
    expect(document.querySelector('[data-slot="trigger"]')?.className).toBe('slot-trigger')
    expect(document.querySelector('[data-slot="overlay"]')?.className).toBe('slot-overlay')
    expect(document.querySelector('[data-slot="toolbar"]')?.className).toBe('slot-toolbar')

    const target = document.getElementById('unstyled-target')
    expect(target).not.toBeNull()
    if (!target) return

    fireEvent.pointerMove(target, { clientX: 25, clientY: 25 })
    expect(document.querySelector('[data-slot="hover-box"]')?.className).toBe('slot-hover-box')
    expect(document.querySelector('[data-slot="hover-badge"]')?.className).toBe('slot-hover-badge')

    fireEvent.click(target)
    expect(document.querySelector('[data-slot="note-popover"]')?.className).toBe('slot-popover')
    expect(document.querySelector('[data-slot="note-input"]')?.className).toBe('slot-note-input')
  })

  it('submits inline note via Enter key in multiple mode and stays active with note badge indicator', () => {
    const onPick = vi.fn()
    render(
      <div>
        <ElementPicker mode="multiple" defaultActive annotatable onPick={onPick} />
        <button id="note-target">Save</button>
      </div>
    )

    const target = document.getElementById('note-target')
    expect(target).not.toBeNull()
    if (!target) return

    fireEvent.click(target)
    const input = screen.getByLabelText('Instruction for selected element')
    fireEvent.change(input, { target: { value: 'Align icon left' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onPick).toHaveBeenCalledTimes(1)
    const item = onPick.mock.calls[0]?.[0] as ElementPickItem | undefined
    expect(item?.note).toBe('Align icon left')
    // Multiple mode stays active after committing note
    expect(screen.getByRole('toolbar')).toBeTruthy()
    expect(
      document.querySelector('[data-slot="selection-badge"] [title="Align icon left"]')
    ).not.toBeNull()
  })

  it('promotes inner element click to nearest ancestor satisfying filter prop', () => {
    const onPick = vi.fn()
    render(
      <div>
        <ElementPicker defaultActive filter={(el) => el.tagName === 'BUTTON'} onPick={onPick} />
        <button id="filtered-btn">
          <span id="filtered-span">Click label</span>
        </button>
      </div>
    )

    const span = document.getElementById('filtered-span')
    expect(span).not.toBeNull()
    if (!span) return

    fireEvent.click(span)
    expect(onPick).toHaveBeenCalledTimes(1)
    const item = onPick.mock.calls[0]?.[0] as ElementPickItem | undefined
    expect(item?.tagName).toBe('button')
    expect(item?.idAttr).toBe('filtered-btn')
  })

  it('supports controlled active/selected, showToolbar={false}, and selectionBox/selectionBadge classNames', () => {
    const mockItem: ElementPickItem = {
      id: 'ext-1',
      selector: '#controlled-el',
      domPath: ['div#controlled-el'],
      tagName: 'div',
      idAttr: 'controlled-el',
      classList: ['panel'],
      textPreview: 'Panel',
      rect: { top: 40, left: 40, width: 200, height: 80 },
      computedStyles: {
        display: 'block',
        position: 'static',
        color: '',
        backgroundColor: '',
        fontSize: '',
        fontFamily: '',
        padding: '',
        borderRadius: ''
      }
    }

    render(
      <div>
        <div id="controlled-el" className="panel">
          Panel
        </div>
        <ElementPicker
          active
          showToolbar={false}
          selected={[mockItem]}
          unstyled
          classNames={{
            selectionBox: 'custom-sel-box',
            selectionBadge: 'custom-sel-badge'
          }}
        />
      </div>
    )

    expect(screen.queryByRole('toolbar')).toBeNull()
    expect(document.querySelector('[data-slot="selection-box"]')?.className).toBe('custom-sel-box')
    expect(document.querySelector('[data-slot="selection-badge"]')?.className).toBe(
      'custom-sel-badge'
    )
  })

  it('resyncs hover highlight box geometry on window scroll', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })

    render(
      <div>
        <ElementPicker defaultActive />
        <div id="scroll-card">Card</div>
      </div>
    )

    const card = document.getElementById('scroll-card')
    expect(card).not.toBeNull()
    if (!card) return

    let currentTop = 180
    vi.spyOn(card, 'getBoundingClientRect').mockImplementation(() => ({
      top: currentTop,
      left: 30,
      width: 240,
      height: 100,
      right: 270,
      bottom: currentTop + 100,
      x: 30,
      y: currentTop,
      toJSON: () => ({})
    }))

    fireEvent.pointerMove(card, { clientX: 50, clientY: 200 })
    const box = document.querySelector('[data-slot="hover-box"]')
    expect(box instanceof HTMLElement && box.style.top).toBe('180px')

    currentTop = 90
    fireEvent.scroll(window)
    const updatedBox = document.querySelector('[data-slot="hover-box"]')
    expect(updatedBox instanceof HTMLElement && updatedBox.style.top).toBe('90px')
  })
})
