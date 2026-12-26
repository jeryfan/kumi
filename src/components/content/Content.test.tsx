// Unit tests for @jeryfan/kumi/content (normal props, context menu, 4-direction edge resize, shadow, loading, maximize, file drop, unstyled).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve as resolvePath } from 'node:path'
import { createRef, useEffect } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { Content, DEFAULT_CONTENT_LABELS, useContent } from './index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function ContentInspector() {
  const ctx = useContent()
  return (
    <div>
      <span data-testid="ctx-surface">{ctx.surface}</span>
      <span data-testid="ctx-maximized">{String(ctx.maximized)}</span>
      <span data-testid="ctx-width">{ctx.width ?? 'auto'}</span>
      <button type="button" onClick={ctx.toggleMaximized}>
        Toggle Max
      </button>
    </div>
  )
}

function preventEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape') event.preventDefault()
}

describe('@jeryfan/kumi/content', () => {
  it('renders standalone without KumiProvider, applies normal props, and forwards ref/rest', () => {
    const ref = createRef<HTMLDivElement>()
    render(
      <Content
        ref={ref}
        data-testid="content-root"
        surface="subtle"
        padding="md"
        radius="lg"
        shadow="md"
        bordered
        active
        maxWidth={720}
        header={<span>Header Title</span>}
        footer={<span>Footer Note</span>}
      >
        <p>Main body content</p>
      </Content>
    )

    const root = screen.getByTestId('content-root')
    expect(ref.current).toBe(root)
    expect(root.hasAttribute('data-kumi-scope')).toBe(true)
    expect(root.getAttribute('data-surface')).toBe('subtle')
    expect(root.getAttribute('data-padding')).toBe('md')
    expect(root.getAttribute('data-radius')).toBe('lg')
    expect(root.getAttribute('data-shadow')).toBe('md')
    expect(root.hasAttribute('data-bordered')).toBe(true)
    expect(root.hasAttribute('data-active')).toBe(true)
    expect(screen.getByText('Header Title')).toBeTruthy()
    expect(screen.getByText('Footer Note')).toBeTruthy()
    expect(screen.getByText('Main body content')).toBeTruthy()
    const inner = root.querySelector('[data-slot="inner"]') as HTMLElement | null // Why: assert inline maxWidth on inner wrapper in jsdom.
    expect(inner?.style.maxWidth).toBe('720px')
    // Resize handles are off by default
    expect(root.querySelectorAll('[data-slot="resizeHandle"]')).toHaveLength(0)
  })

  it('supports unstyled mode and classNames slot overrides without breaking structure', () => {
    render(
      <Content
        data-testid="unstyled-content"
        unstyled
        header={<span>H</span>}
        footer={<span>F</span>}
        classNames={{
          root: 'custom-root',
          header: 'custom-header',
          body: 'custom-body',
          footer: 'custom-footer'
        }}
      >
        <span>Body</span>
      </Content>
    )

    const root = screen.getByTestId('unstyled-content')
    expect(root.hasAttribute('data-kumi-scope')).toBe(false)
    expect(root.className).toBe('custom-root')
    expect(root.querySelector('[data-slot="header"]')?.className).toBe('custom-header')
    expect(root.querySelector('[data-slot="body"]')?.className).toBe('custom-body')
    expect(root.querySelector('[data-slot="footer"]')?.className).toBe('custom-footer')
  })

  it('injects opt-in right-click context menu when configured and leaves native context menu untouched when omitted', async () => {
    const onCopy = vi.fn()
    const { rerender } = render(
      <KumiProvider>
        <Content data-testid="plain-content">
          <span>Plain Area</span>
        </Content>
      </KumiProvider>
    )

    const plainEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    screen.getByTestId('plain-content').dispatchEvent(plainEvent)
    expect(plainEvent.defaultPrevented).toBe(false)

    rerender(
      <KumiProvider>
        <Content
          data-testid="menu-content"
          contextMenuItems={[
            { id: 'copy', label: 'Copy Section', onSelect: onCopy },
            { type: 'separator', id: 'sep' },
            { id: 'delete', label: 'Delete Section', danger: true, onSelect: vi.fn() }
          ]}
        >
          <span>Context Area</span>
        </Content>
      </KumiProvider>
    )

    fireEvent.contextMenu(screen.getByTestId('menu-content'))
    const copyItem = await screen.findByRole('menuitem', { name: 'Copy Section' })
    fireEvent.click(copyItem)
    expect(onCopy).toHaveBeenCalledTimes(1)
  })

  it('supports selective 4-direction edge resizing via pointer drag and keyboard arrows with clamping', () => {
    const onResize = vi.fn()
    const onResizeEnd = vi.fn()

    render(
      <Content
        data-testid="resizable-content"
        resizable={['right', 'bottom']}
        defaultWidth={320}
        defaultHeight={200}
        minWidth={200}
        maxResizeWidth={500}
        minHeight={120}
        maxResizeHeight={400}
        onResize={onResize}
        onResizeEnd={onResizeEnd}
      >
        <ContentInspector />
      </Content>
    )

    const root = screen.getByTestId('resizable-content')
    const handles = root.querySelectorAll('[data-slot="resizeHandle"]')
    expect(handles).toHaveLength(2)

    const rightHandle = screen.getByRole('separator', { name: 'Resize right edge' })
    fireEvent.pointerDown(rightHandle, { pointerId: 1, clientX: 320, clientY: 100, button: 0 })
    fireEvent.pointerMove(rightHandle, { pointerId: 1, clientX: 400, clientY: 100 })
    fireEvent.pointerUp(rightHandle, { pointerId: 1, clientX: 400, clientY: 100 })

    expect(screen.getByTestId('ctx-width').textContent).toBe('400')
    expect(root.style.width).toBe('400px')
    expect(onResize).toHaveBeenCalled()
    expect(onResizeEnd).toHaveBeenLastCalledWith({ width: 400, height: 200 }, 'right')

    // Keyboard resize with clamping
    const bottomHandle = screen.getByRole('separator', { name: 'Resize bottom edge' })
    fireEvent.keyDown(bottomHandle, { key: 'ArrowDown', shiftKey: true })
    expect(root.style.height).toBe('240px')
    fireEvent.keyDown(bottomHandle, { key: 'ArrowDown', shiftKey: true })
    fireEvent.keyDown(bottomHandle, { key: 'ArrowDown', shiftKey: true })
    fireEvent.keyDown(bottomHandle, { key: 'ArrowDown', shiftKey: true })
    fireEvent.keyDown(bottomHandle, { key: 'ArrowDown', shiftKey: true })
    expect(root.style.height).toBe('400px')
  })

  it('supports loading overlay with inert body sibling, maximize with Escape restore, and OS file drop', () => {
    const onFileDrop = vi.fn()
    const onMaximizedChange = vi.fn()

    const { rerender } = render(
      <Content
        data-testid="adv-content"
        loading
        loadingContent={<span data-testid="custom-loading">Syncing…</span>}
        maximizable
        onMaximizedChange={onMaximizedChange}
        onFileDrop={onFileDrop}
        dropContent={<span data-testid="custom-drop">Release to upload</span>}
      >
        <ContentInspector />
      </Content>
    )

    const root = screen.getByTestId('adv-content')
    const body = root.querySelector('[data-slot="body"]')
    const loadingEl = root.querySelector('[data-slot="loading"]')
    expect(body?.hasAttribute('inert')).toBe(true)
    expect(loadingEl).not.toBeNull()
    expect(loadingEl?.hasAttribute('inert')).toBe(false)
    expect(screen.getByTestId('custom-loading').textContent).toBe('Syncing…')

    // Turn off loading and exercise maximize + Escape restore
    rerender(
      <Content
        data-testid="adv-content"
        loading={false}
        maximizable
        onMaximizedChange={onMaximizedChange}
        onFileDrop={onFileDrop}
        dropContent={<span data-testid="custom-drop">Release to upload</span>}
      >
        <ContentInspector />
      </Content>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Toggle Max' }))
    expect(screen.getByTestId('ctx-maximized').textContent).toBe('true')
    expect(root.hasAttribute('data-maximized')).toBe(true)
    expect(onMaximizedChange).toHaveBeenLastCalledWith(true)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByTestId('ctx-maximized').textContent).toBe('false')
    expect(onMaximizedChange).toHaveBeenLastCalledWith(false)

    // OS file drop
    const file = new File(['hello'], 'notes.md', { type: 'text/markdown' })
    fireEvent.dragEnter(root, { dataTransfer: { types: ['Files'] } })
    expect(root.querySelector('[data-slot="dropOverlay"]')).not.toBeNull()
    expect(screen.getByTestId('custom-drop').textContent).toBe('Release to upload')
    fireEvent.drop(root, { dataTransfer: { types: ['Files'], files: [file] } })
    expect(root.querySelector('[data-slot="dropOverlay"]')).toBeNull()
    expect(onFileDrop).toHaveBeenCalledWith([file])
  })

  it('preserves root and child DOM identity when toggling contextMenuItems on/off (P0-3)', () => {
    const { rerender } = render(
      <KumiProvider>
        <Content data-testid="stable-content">
          <input data-testid="stable-input" defaultValue="keep-me" />
        </Content>
      </KumiProvider>
    )

    const rootBefore = screen.getByTestId('stable-content')
    const inputBefore = screen.getByTestId('stable-input')

    rerender(
      <KumiProvider>
        <Content
          data-testid="stable-content"
          contextMenuItems={[{ id: 'copy', label: 'Copy', onSelect: vi.fn() }]}
        >
          <input data-testid="stable-input" defaultValue="keep-me" />
        </Content>
      </KumiProvider>
    )

    expect(screen.getByTestId('stable-content')).toBe(rootBefore)
    expect(screen.getByTestId('stable-input')).toBe(inputBefore)

    rerender(
      <KumiProvider>
        <Content data-testid="stable-content">
          <input data-testid="stable-input" defaultValue="keep-me" />
        </Content>
      </KumiProvider>
    )

    expect(screen.getByTestId('stable-content')).toBe(rootBefore)
    expect(screen.getByTestId('stable-input')).toBe(inputBefore)
  })

  it('clears active resize and fires onResizeEnd on maximize/disable mid-drag (P0-8) and runs React 19 ref cleanup (P0-9)', () => {
    const refCleanup = vi.fn()
    const refCallback = () => refCleanup
    const onResizeEnd = vi.fn()

    const { rerender, unmount } = render(
      <Content
        ref={refCallback}
        data-testid="resize-cleanup"
        resizable={['right']}
        defaultWidth={320}
        onResizeEnd={onResizeEnd}
      >
        <div>Body</div>
      </Content>
    )

    const root = screen.getByTestId('resize-cleanup')
    const rightHandle = screen.getByRole('separator', { name: 'Resize right edge' })
    fireEvent.pointerDown(rightHandle, { pointerId: 9, button: 0, clientX: 320, clientY: 100 })
    fireEvent.pointerMove(rightHandle, { pointerId: 9, clientX: 380, clientY: 100 })
    expect(root.hasAttribute('data-resizing')).toBe(true)

    // Maximizing mid-drag cleans up active resize and calls onResizeEnd
    rerender(
      <Content
        ref={refCallback}
        data-testid="resize-cleanup"
        resizable={['right']}
        defaultWidth={320}
        maximizable
        maximized
        onResizeEnd={onResizeEnd}
      >
        <div>Body</div>
      </Content>
    )

    expect(root.hasAttribute('data-resizing')).toBe(false)
    expect(onResizeEnd).toHaveBeenCalledTimes(1)
    expect(onResizeEnd).toHaveBeenLastCalledWith({ width: 380 }, 'right')

    unmount()
    expect(refCleanup).toHaveBeenCalledTimes(1)
  })

  it('ignores boolean false header/footer (P1-1), guards maximize Escape (P1-6), exports DEFAULT_CONTENT_LABELS (P1-8), and supports RTL keyboard resize (P2-2)', () => {
    expect(DEFAULT_CONTENT_LABELS.loading).toBe('Loading...')
    const show = false

    const { container } = render(
      <div dir="rtl">
        <Content
          data-testid="rtl-content"
          header={show && <span>Header</span>}
          footer={show && <span>Footer</span>}
          maximizable
          defaultMaximized
          resizable={['right']}
          defaultWidth={300}
          minWidth={180}
          maxResizeWidth={500}
        >
          <ContentInspector />
        </Content>
      </div>
    )

    const root = screen.getByTestId('rtl-content')
    expect(root.querySelector('[data-slot="header"]')).toBeNull()
    expect(root.querySelector('[data-slot="footer"]')).toBeNull()
    expect(root.hasAttribute('data-maximized')).toBe(true)

    // Dialog open -> Escape does NOT exit maximize
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)
    try {
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(screen.getByTestId('ctx-maximized').textContent).toBe('true')
    } finally {
      dialog.remove()
    }

    // defaultPrevented Escape -> does NOT exit maximize
    window.addEventListener('keydown', preventEscape, true)
    try {
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(screen.getByTestId('ctx-maximized').textContent).toBe('true')
    } finally {
      window.removeEventListener('keydown', preventEscape, true)
    }

    // Unobstructed Escape restores -> resize handle becomes available in RTL
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByTestId('ctx-maximized').textContent).toBe('false')

    const rightHandle = screen.getByRole('separator', { name: 'Resize right edge' })
    // Even in RTL, physical right edge stays on the right: ArrowRight widens by 12px and ArrowLeft narrows.
    fireEvent.keyDown(rightHandle, { key: 'ArrowRight' })
    expect(root.style.width).toBe('312px')
    fireEvent.keyDown(rightHandle, { key: 'ArrowLeft' })
    expect(root.style.width).toBe('300px')
    expect(container).toBeTruthy()
  })

  it('provides numeric aria-valuenow fallback on auto-sized handles (P1-10) and observes inner scroll wrapper for scrollShadow updates (P1-11)', () => {
    const callbacks: ResizeObserverCallback[] = []
    const observed: Element[] = []
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callbacks.push(cb)
      }
      observe(el: Element) {
        observed.push(el)
      }
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver)

    try {
      render(
        <Content
          data-testid="auto-shadow-content"
          resizable={['right', 'bottom']}
          minWidth={240}
          minHeight={160}
          scrollable
          scrollShadow
        >
          <div>Async Content</div>
        </Content>
      )

      const root = screen.getByTestId('auto-shadow-content')
      const rightHandle = screen.getByRole('separator', { name: 'Resize right edge' })
      const bottomHandle = screen.getByRole('separator', { name: 'Resize bottom edge' })
      expect(rightHandle.getAttribute('aria-valuenow')).toBe('240')
      expect(bottomHandle.getAttribute('aria-valuenow')).toBe('160')

      const body = root.querySelector('[data-slot="body"]') as HTMLElement // Why: mock scrollHeight/clientHeight on scroll container.
      const scrollContent = root.querySelector(
        '[data-slot="inner"][data-scroll-shadow]'
      ) as HTMLElement // Why: verify inner wrapper is observed by ResizeObserver.
      expect(scrollContent).not.toBeNull()
      expect(observed).toContain(body)
      expect(observed).toContain(scrollContent)

      // Initially no overflow -> no bottom shadow
      let mockScrollHeight = 200
      vi.spyOn(body, 'scrollHeight', 'get').mockImplementation(() => mockScrollHeight)
      vi.spyOn(body, 'clientHeight', 'get').mockReturnValue(200)
      expect(root.hasAttribute('data-scroll-bottom')).toBe(false)

      // Async child grows height -> ResizeObserver callback updates data-scroll-bottom
      mockScrollHeight = 600
      act(() => {
        for (const cb of callbacks) {
          cb([], {} as ResizeObserver) // Why: invoke mocked ResizeObserver callback to simulate child height growth.
        }
      })
      expect(root.hasAttribute('data-scroll-bottom')).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('clears OS file drop overlay on dragLeave outside or window dragend/drop even after multiple dragEnters', () => {
    const onFileDrop = vi.fn()
    render(
      <Content data-testid="drop-content" onFileDrop={onFileDrop}>
        <span data-testid="inner-child">Inner</span>
      </Content>
    )

    const root = screen.getByTestId('drop-content')
    const inner = screen.getByTestId('inner-child')

    // Multiple dragEnters (entering root and child) then a single dragLeave to document.body must clear immediately
    fireEvent.dragEnter(root, { dataTransfer: { types: ['Files'] } })
    fireEvent.dragEnter(inner, { dataTransfer: { types: ['Files'] } })
    expect(root.querySelector('[data-slot="dropOverlay"]')).not.toBeNull()

    fireEvent.dragLeave(root, { relatedTarget: document.body })
    expect(root.querySelector('[data-slot="dropOverlay"]')).toBeNull()

    // Window dragend also guarantees cleanup when drag leaves the browser window
    fireEvent.dragEnter(root, { dataTransfer: { types: ['Files'] } })
    expect(root.querySelector('[data-slot="dropOverlay"]')).not.toBeNull()
    fireEvent(window, new Event('dragend'))
    expect(root.querySelector('[data-slot="dropOverlay"]')).toBeNull()
  })

  it('restores auto-sized width/height to undefined on resize cancel without fabricating pixel locks and guards re-entry, blur, lostpointercapture, and buttons=0', () => {
    const onResize = vi.fn()
    const onResizeEnd = vi.fn()
    const onWidthChange = vi.fn()

    render(
      <Content
        data-testid="auto-resize-content"
        resizable={['right', 'bottom']}
        minWidth={120}
        minHeight={80}
        onWidthChange={onWidthChange}
        onResize={onResize}
        onResizeEnd={onResizeEnd}
      >
        <ContentInspector />
      </Content>
    )

    const root = screen.getByTestId('auto-resize-content')
    const rightHandle = screen.getByRole('separator', { name: 'Resize right edge' })

    // Drag right edge on auto-sized container, ignore second pointer re-entry, then cancel via window blur
    fireEvent.pointerDown(rightHandle, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      clientX: 200,
      clientY: 100
    })
    fireEvent.pointerDown(rightHandle, {
      pointerId: 2,
      pointerType: 'touch',
      button: 0,
      clientX: 210,
      clientY: 100
    })
    fireEvent.pointerMove(rightHandle, {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 300,
      clientY: 100
    })
    expect(root.style.width).not.toBe('')
    expect(root.style.height).toBe('')

    fireEvent(window, new Event('blur'))
    expect(root.hasAttribute('data-resizing')).toBe(false)
    expect(root.style.width).toBe('')
    expect(root.style.height).toBe('')
    expect(screen.getByTestId('ctx-width').textContent).toBe('auto')
    expect(onResizeEnd).toHaveBeenLastCalledWith({}, 'right')

    // Mouse buttons === 0 on pointerMove ends drag cleanly
    fireEvent.pointerDown(rightHandle, {
      pointerId: 3,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      clientX: 200,
      clientY: 100
    })
    fireEvent.pointerMove(rightHandle, {
      pointerId: 3,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 260,
      clientY: 100
    })
    expect(root.hasAttribute('data-resizing')).toBe(false)

    // lostpointercapture ends drag cleanly
    fireEvent.pointerDown(rightHandle, {
      pointerId: 4,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      clientX: 200,
      clientY: 100
    })
    expect(root.hasAttribute('data-resizing')).toBe(true)
    fireEvent.lostPointerCapture(rightHandle, { pointerId: 4 })
    expect(root.hasAttribute('data-resizing')).toBe(false)
  })

  it('never stamps WebkitTouchCallout on plain Content and prioritizes innermost maximized Content over outer while ignoring hidden dialogs', () => {
    render(
      <Content data-testid="outer-max" maximizable defaultMaximized>
        <Content data-testid="inner-max" maximizable defaultMaximized>
          <Content data-testid="plain-leaf">Prose</Content>
        </Content>
      </Content>
    )

    const plainLeaf = screen.getByTestId('plain-leaf')
    expect(plainLeaf.getAttribute('style')).toBeNull()

    const outerMax = screen.getByTestId('outer-max')
    const innerMax = screen.getByTestId('inner-max')
    expect(outerMax.hasAttribute('data-maximized')).toBe(true)
    expect(innerMax.hasAttribute('data-maximized')).toBe(true)

    // Hidden / data-closed dialog must NOT block Escape
    const hiddenDialog = document.createElement('div')
    hiddenDialog.setAttribute('role', 'dialog')
    hiddenDialog.setAttribute('hidden', '')
    document.body.appendChild(hiddenDialog)

    try {
      // First Escape restores ONLY the inner maximized Content
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(innerMax.hasAttribute('data-maximized')).toBe(false)
      expect(outerMax.hasAttribute('data-maximized')).toBe(true)

      // Second Escape restores the outer maximized Content
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(outerMax.hasAttribute('data-maximized')).toBe(false)
    } finally {
      hiddenDialog.remove()
    }
  })

  it('preserves child DOM identity and React state when scrollShadow or maxWidth toggles dynamically', () => {
    const onMount = vi.fn()
    const onUnmount = vi.fn()

    function StatefulChild() {
      useEffect(() => {
        onMount()
        return () => onUnmount()
      }, [])
      return <input data-testid="stateful-child" defaultValue="unsaved-draft" />
    }

    const { rerender } = render(
      <Content data-testid="dynamic-wrapper" scrollable scrollShadow={false}>
        <StatefulChild />
      </Content>
    )

    const inputBefore = screen.getByTestId('stateful-child')
    expect(onMount).toHaveBeenCalledTimes(1)
    expect(onUnmount).toHaveBeenCalledTimes(0)

    // Toggle scrollShadow on
    rerender(
      <Content data-testid="dynamic-wrapper" scrollable scrollShadow>
        <StatefulChild />
      </Content>
    )
    expect(screen.getByTestId('stateful-child')).toBe(inputBefore)
    expect(onMount).toHaveBeenCalledTimes(1)
    expect(onUnmount).toHaveBeenCalledTimes(0)

    // Toggle maxWidth on while scrollShadow is active
    rerender(
      <Content data-testid="dynamic-wrapper" scrollable scrollShadow maxWidth={720}>
        <StatefulChild />
      </Content>
    )
    expect(screen.getByTestId('stateful-child')).toBe(inputBefore)
    expect(onMount).toHaveBeenCalledTimes(1)
    expect(onUnmount).toHaveBeenCalledTimes(0)

    // Toggle both off
    rerender(
      <Content data-testid="dynamic-wrapper" scrollable={false} scrollShadow={false}>
        <StatefulChild />
      </Content>
    )
    expect(screen.getByTestId('stateful-child')).toBe(inputBefore)
    expect(onMount).toHaveBeenCalledTimes(1)
    expect(onUnmount).toHaveBeenCalledTimes(0)
  })

  it('applies inline visually-hidden styles to loading status in unstyled mode and stamps compact density', () => {
    render(
      <KumiProvider density="compact">
        <Content data-testid="unstyled-loading" unstyled loading>
          <span>Body</span>
        </Content>
      </KumiProvider>
    )

    const root = screen.getByTestId('unstyled-loading')
    expect(root.getAttribute('data-kumi-density')).toBe('compact')
    expect(root.hasAttribute('data-kumi-scope')).toBe(false)

    const status = root.querySelector('[role="status"]')
    expect(status).toBeInstanceOf(HTMLElement)
    if (status instanceof HTMLElement) {
      expect(status.className).toBe('')
      expect(status.textContent).toBe('Loading...')
      expect(status.style.position).toBe('absolute')
      expect(status.style.overflow).toBe('hidden')
      expect(status.style.width).toBe('1px')
    }
  })

  it('aligns 4-edge resize indicators flush on the outer border with zero seam and provides dark scroll shadows and forced-colors focus fallback', () => {
    const css = readFileSync(resolvePath(import.meta.dirname, './content.css'), 'utf8')
    const cssWithoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')

    expect(cssWithoutComments).not.toContain('!important')
    // Hit zones straddle the outer edge (-4px) and ::after sits flush at calc(4px - var(--_kumi-content-border-w)) -> -1px bordered / 0px unbordered.
    expect(cssWithoutComments).toMatch(/\.kumi-content-resize-top\s*\{[^}]*top:\s*-4px;/)
    expect(cssWithoutComments).toMatch(
      /\.kumi-content-resize-top::after\s*\{[^}]*top:\s*calc\(4px - var\(--_kumi-content-border-w\)\);/
    )
    expect(cssWithoutComments).toMatch(/\.kumi-content-resize-bottom\s*\{[^}]*bottom:\s*-4px;/)
    expect(cssWithoutComments).toMatch(
      /\.kumi-content-resize-bottom::after\s*\{[^}]*bottom:\s*calc\(4px - var\(--_kumi-content-border-w\)\);/
    )
    expect(cssWithoutComments).toMatch(/\.kumi-content-resize-left\s*\{[^}]*left:\s*-4px;/)
    expect(cssWithoutComments).toMatch(
      /\.kumi-content-resize-left::after\s*\{[^}]*left:\s*calc\(4px - var\(--_kumi-content-border-w\)\);/
    )
    expect(cssWithoutComments).toMatch(/\.kumi-content-resize-right\s*\{[^}]*right:\s*-4px;/)
    expect(cssWithoutComments).toMatch(
      /\.kumi-content-resize-right::after\s*\{[^}]*right:\s*calc\(4px - var\(--_kumi-content-border-w\)\);/
    )
    // Dark mode scroll shadow derives from --kumi-bg rather than light --kumi-fg
    expect(cssWithoutComments).toContain(
      '--_kumi-content-scroll-shadow: color-mix(in srgb, var(--kumi-bg)'
    )
    expect(cssWithoutComments).toContain('@media (forced-colors: active)')
    expect(cssWithoutComments).toContain('@media (prefers-reduced-motion: reduce)')
  })

  it('preserves physical left/right pointer resize semantics in RTL and reads getComputedStyle only once on pointerdown', () => {
    render(
      <div dir="rtl">
        <Content
          data-testid="rtl-physical-content"
          resizable={['left', 'right']}
          defaultWidth={300}
          minWidth={180}
          maxResizeWidth={500}
          style={{ maxWidth: '420px' }}
        >
          <div>RTL Physical Body</div>
        </Content>
      </div>
    )

    const root = screen.getByTestId('rtl-physical-content')
    const rightHandle = screen.getByRole('separator', { name: 'Resize right edge' })
    const leftHandle = screen.getByRole('separator', { name: 'Resize left edge' })
    const computedSpy = vi.spyOn(window, 'getComputedStyle')

    // Dragging physical right handle rightward (+60px) widens in RTL, clamped by CSS maxWidth (420px)
    fireEvent.pointerDown(rightHandle, { pointerId: 1, button: 0, clientX: 300, clientY: 100 })
    expect(computedSpy).toHaveBeenCalledTimes(1)

    fireEvent.pointerMove(rightHandle, {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 360,
      clientY: 100
    })
    fireEvent.pointerMove(rightHandle, {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 500,
      clientY: 100
    })
    fireEvent.pointerUp(rightHandle, { pointerId: 1, clientX: 500, clientY: 100 })

    // Zero getComputedStyle calls during pointermove
    expect(computedSpy).toHaveBeenCalledTimes(1)
    expect(root.style.width).toBe('420px')

    // Dragging physical left handle rightward (+40px) narrows width in RTL (420 -> 380)
    fireEvent.pointerDown(leftHandle, { pointerId: 2, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(leftHandle, {
      pointerId: 2,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 140,
      clientY: 100
    })
    fireEvent.pointerUp(leftHandle, { pointerId: 2, clientX: 140, clientY: 100 })

    expect(computedSpy).toHaveBeenCalledTimes(2)
    expect(root.style.width).toBe('380px')
  })

  it('renders cleanly during SSR renderToString with deterministic data-slot="inner" and data-scroll-shadow', () => {
    const html = renderToString(
      <Content header={<span>Header</span>} footer={<span>Footer</span>} scrollable scrollShadow>
        <div>SSR Content Body</div>
      </Content>
    )
    expect(html).toContain('SSR Content Body')
    expect(html).toContain('data-kumi-scope')
    expect(html).toContain('data-slot="inner"')
    expect(html).toContain('data-scroll-shadow=""')
    expect(html).not.toContain('data-slot="scroll-content"')
  })
})
