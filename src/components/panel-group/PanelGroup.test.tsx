// Integration tests for PanelGroup (Phases 1-4): declarative & controller modes, constraints, ARIA/RTL, two-layer loading, PanelPortalPool state preservation, Solo maximize, menus across 4 portal scopes, drag docking, compactBreakpoint, standalone & unstyled slots.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef, StrictMode, useEffect, useState, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { createPanelController } from './controller.js'
import { DockOverlay } from './DockOverlay.js'
import { DEFAULT_PANEL_GROUP_LABELS } from './index.js'
import { Panel } from './Panel.js'
import { PanelGroup } from './PanelGroup.js'
import { PanelHandle } from './PanelHandle.js'
import { createPortalHostRegistry } from './PanelPortalPool.js'
import { createPanelRegistry } from './registry.js'
import { collectLeaves } from './tree.js'
import type { PanelGroupClassNames, PanelLeafNode } from './types.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function mockRect(
  el: Element,
  rect: {
    readonly left: number
    readonly top: number
    readonly width: number
    readonly height: number
  }
): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () =>
      ({
        x: rect.left,
        y: rect.top,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
        toJSON: () => rect
      }) as DOMRect
  })
}

function StatefulCounter({
  id,
  onMount,
  onUnmount
}: {
  readonly id: string
  readonly onMount: (id: string) => void
  readonly onUnmount: (id: string) => void
}): ReactNode {
  const [count, setCount] = useState(0)

  useEffect(() => {
    onMount(id)
    return () => {
      onUnmount(id)
    }
  }, [id, onMount, onUnmount])

  return (
    <div data-testid={`counter-box-${id}`}>
      <span data-testid={`counter-val-${id}`}>{count}</span>
      <button
        type="button"
        data-testid={`counter-inc-${id}`}
        onClick={() => setCount((c) => c + 1)}
      >
        Inc {id}
      </button>
    </div>
  )
}

function makePrimaryInitialRoot(): PanelLeafNode {
  return {
    type: 'leaf',
    id: 'primary',
    role: 'primary',
    activeItemId: 'main',
    items: [{ id: 'main', title: 'Files', closable: false }]
  }
}

function preventEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape') event.preventDefault()
}

describe('PanelGroup — Mode A (Declarative)', () => {
  it('supports nested PanelGroups, WAI-ARIA separator orientations, keyboard resize, and RTL mirroring', () => {
    const onOuterSizes = vi.fn()
    const { container } = render(
      <KumiProvider dir="rtl">
        <PanelGroup orientation="horizontal" defaultSizes={[40, 60]} onSizesChange={onOuterSizes}>
          <Panel id="sidebar" minSize="20%" maxSize="60%">
            <div>Sidebar</div>
          </Panel>
          <PanelHandle data-testid="outer-handle" />
          <Panel id="workspace">
            <PanelGroup orientation="vertical" defaultSizes={[70, 30]}>
              <Panel id="main">
                <div>Main</div>
              </Panel>
              <PanelHandle data-testid="inner-handle" />
              <Panel id="drawer">
                <div>Drawer</div>
              </Panel>
            </PanelGroup>
          </Panel>
        </PanelGroup>
      </KumiProvider>
    )

    const outerHandle = screen.getByTestId('outer-handle')
    const innerHandle = screen.getByTestId('inner-handle')
    expect(outerHandle.getAttribute('role')).toBe('separator')
    // Horizontal layout -> vertical separator bar; vertical layout -> horizontal separator bar
    expect(outerHandle.getAttribute('aria-orientation')).toBe('vertical')
    expect(innerHandle.getAttribute('aria-orientation')).toBe('horizontal')
    expect(outerHandle.getAttribute('aria-valuenow')).toBe('40')

    // In RTL, ArrowLeft increases first panel size (+2%) and Shift+ArrowRight decreases (-10%)
    fireEvent.keyDown(outerHandle, { key: 'ArrowLeft' })
    expect(outerHandle.getAttribute('aria-valuenow')).toBe('42')
    fireEvent.keyDown(outerHandle, { key: 'ArrowRight', shiftKey: true })
    expect(outerHandle.getAttribute('aria-valuenow')).toBe('32')

    // Home / End respect minSize (20%) and maxSize (60%)
    fireEvent.keyDown(outerHandle, { key: 'Home' })
    expect(outerHandle.getAttribute('aria-valuenow')).toBe('20')
    fireEvent.keyDown(outerHandle, { key: 'End' })
    expect(outerHandle.getAttribute('aria-valuenow')).toBe('60')

    // Double-click resets back to defaultSizes [40, 60]
    fireEvent.doubleClick(outerHandle)
    expect(outerHandle.getAttribute('aria-valuenow')).toBe('40')
    expect(onOuterSizes).toHaveBeenCalled()
    expect(container.querySelector('[data-panel-id="drawer"]')).not.toBeNull()
  })

  it('handles px constraints, magnetic collapse, data-resizing, and Escape/pointercancel rollback', () => {
    const onCollapsedChange = vi.fn()
    const { container } = render(
      <PanelGroup orientation="horizontal" variant="hairline" data-testid="group-root">
        <Panel
          id="nav"
          defaultSize="240px"
          minSize="180px"
          maxSize="400px"
          collapsible
          collapsedSize="48px"
          onCollapsedChange={onCollapsedChange}
        >
          <div>Nav</div>
        </Panel>
        <PanelHandle data-testid="nav-handle" />
        <Panel id="content" minSize="360px">
          <div>Content</div>
        </Panel>
      </PanelGroup>
    )

    const root = screen.getByTestId('group-root')
    const handle = screen.getByTestId('nav-handle')
    mockRect(root, { left: 0, top: 0, width: 1000, height: 600 })

    // Pointer drag sets data-resizing and Escape rolls back to initial size
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 240, clientY: 100 })
    expect(root.hasAttribute('data-resizing')).toBe(true)
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 340, clientY: 100 })
    expect(Number(handle.getAttribute('aria-valuenow'))).toBeGreaterThan(30)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(root.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('24')

    // pointercancel also rolls back cleanly
    fireEvent.pointerDown(handle, { pointerId: 2, button: 0, clientX: 240, clientY: 100 })
    fireEvent.pointerMove(handle, { pointerId: 2, clientX: 360, clientY: 100 })
    fireEvent.pointerCancel(handle, { pointerId: 2 })
    expect(root.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('24')

    // Drag past collapse threshold magnetically snaps collapsed
    fireEvent.pointerDown(handle, { pointerId: 3, button: 0, clientX: 240, clientY: 100 })
    fireEvent.pointerMove(handle, { pointerId: 3, clientX: 50, clientY: 100 })
    fireEvent.pointerUp(handle, { pointerId: 3, clientX: 50, clientY: 100 })
    expect(onCollapsedChange).toHaveBeenCalledWith(true)
    expect(container.querySelector('[data-panel-id="nav"]')?.hasAttribute('data-collapsed')).toBe(
      true
    )

    // Enter toggles collapse back open
    fireEvent.keyDown(handle, { key: 'Enter' })
    expect(onCollapsedChange).toHaveBeenCalledWith(false)
  })
})

describe('PanelGroup — Mode B (Controller, Loading, Portal Pool, Solo Maximize)', () => {
  it('applies headerMode="auto" single->multi->single transition and standalone data-kumi-scope', () => {
    const rootRef = createRef<HTMLDivElement>()
    const ctrl = createPanelController({
      initialRoot: makePrimaryInitialRoot(),
      primary: { panelId: 'primary', tileStrategy: 'auto-grid' }
    })

    const { container } = render(
      <PanelGroup
        ref={rootRef}
        controller={ctrl}
        headerMode="auto"
        data-testid="standalone-group"
        renderContent={({ item }) => <div>Body {item.title}</div>}
      />
    )

    // Works standalone without KumiProvider and marks data-kumi-scope=""
    const rootEl = screen.getByTestId('standalone-group')
    expect(rootRef.current).toBe(rootEl)
    expect(rootEl.hasAttribute('data-kumi-scope')).toBe(true)
    expect(container.querySelector('[data-slot="panel-header"]')).toBeNull()

    // Opening a secondary panel displays headers on all panels
    act(() => {
      ctrl.open({ id: 'doc-1', title: 'Doc 1' })
    })
    expect(container.querySelectorAll('[data-slot="panel-header"]')).toHaveLength(2)

    // Closing secondary panel returns to zero-chrome single page
    act(() => {
      ctrl.closeItem('doc-1')
    })
    expect(container.querySelector('[data-slot="panel-header"]')).toBeNull()
  })

  it('implements two-layer loading: default off even with renderLoading, explicit overlay keeps content mounted inside inert', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root',
        orientation: 'horizontal',
        sizes: [50, 50],
        children: [
          {
            type: 'leaf',
            id: 'p1',
            activeItemId: 'i1',
            items: [{ id: 'i1', title: 'Default Off', status: 'loading' }]
          },
          {
            type: 'leaf',
            id: 'p2',
            activeItemId: 'i2',
            items: [{ id: 'i2', title: 'Explicit On', status: 'loading', loadingOverlay: true }]
          }
        ]
      }
    })

    const { container } = render(
      <PanelGroup
        controller={ctrl}
        headerMode="always"
        renderLoading={({ item }) => (
          <span data-testid={`custom-load-${item.id}`}>Loading {item.title}</span>
        )}
        renderContent={({ item }) => <button type="button">Action {item.id}</button>}
      />
    )

    const p1 = container.querySelector('[data-panel-id="p1"]')
    const p2 = container.querySelector('[data-panel-id="p2"]')
    expect(p1?.querySelector('[data-slot="panel-body"]')?.getAttribute('aria-busy')).toBe('true')
    // No implicit upgrade from renderLoading when loadingOverlay is false (default)
    expect(p1?.querySelector('[data-slot="panel-loading"]')).toBeNull()
    expect(p1?.querySelector('[data-slot="panel-content-layer"]')?.hasAttribute('inert')).toBe(
      false
    )

    // Explicit loadingOverlay: true renders overlay while keeping real content mounted inside inert layer
    expect(screen.getByTestId('custom-load-i2')).toBeTruthy()
    expect(p2?.querySelector('[data-slot="panel-content-layer"]')?.hasAttribute('inert')).toBe(true)
    expect(screen.getByRole('button', { name: 'Action i2' })).toBeTruthy()

    // Status 'running' does NOT set aria-busy or overlay
    act(() => {
      ctrl.setItemStatus('i2', 'running')
    })
    expect(p2?.querySelector('[data-slot="panel-body"]')?.getAttribute('aria-busy')).toBeNull()
    expect(p2?.querySelector('[data-slot="panel-loading"]')).toBeNull()
    expect(p2?.querySelector('[data-slot="panel-status"]')?.getAttribute('data-status')).toBe(
      'running'
    )
  })

  it('preserves React state with zero unmount across split -> 2x2 -> grouped -> ungroup -> Solo maximize -> restore and tracks cross-portal focus', () => {
    const mounts: string[] = []
    const unmounts: string[] = []
    const onMount = (id: string) => mounts.push(id)
    const onUnmount = (id: string) => unmounts.push(id)

    const registry = createPanelRegistry<{
      main: undefined
      card: undefined
    }>()
      .register('main', {
        title: 'Primary',
        closable: false,
        render: ({ item }) => (
          <StatefulCounter id={item.id} onMount={onMount} onUnmount={onUnmount} />
        )
      })
      .register('card', {
        title: 'Card',
        render: ({ item }) => (
          <StatefulCounter id={item.id} onMount={onMount} onUnmount={onUnmount} />
        )
      })

    const ctrl = createPanelController({
      registry,
      initialRoot: {
        type: 'leaf',
        id: 'primary',
        role: 'primary',
        activeItemId: 'main',
        items: [{ id: 'main', type: 'main', title: 'Primary', closable: false }]
      },
      primary: { panelId: 'primary', tileStrategy: 'auto-grid' }
    })

    const { container } = render(<PanelGroup controller={ctrl} keepMounted />)

    // Increment primary counter twice
    fireEvent.click(screen.getByTestId('counter-inc-main'))
    fireEvent.click(screen.getByTestId('counter-inc-main'))
    expect(screen.getByTestId('counter-val-main').textContent).toBe('2')

    // Open 4 secondary cards -> 2x2 grid
    act(() => {
      ctrl.open({ id: 'c1', type: 'card', title: 'C1' })
      ctrl.open({ id: 'c2', type: 'card', title: 'C2' })
      ctrl.open({ id: 'c3', type: 'card', title: 'C3' })
      ctrl.open({ id: 'c4', type: 'card', title: 'C4' })
    })
    fireEvent.click(screen.getByTestId('counter-inc-c1'))
    expect(screen.getByTestId('counter-val-c1').textContent).toBe('1')

    // Switch to grouped mode
    act(() => {
      ctrl.setLayoutMode('grouped')
    })
    expect(screen.getByTestId('counter-val-main').textContent).toBe('2')
    expect(screen.getByTestId('counter-val-c1').textContent).toBe('1')

    // Ungroup back to split
    act(() => {
      ctrl.setLayoutMode('split')
    })
    expect(screen.getByTestId('counter-val-main').textContent).toBe('2')
    expect(screen.getByTestId('counter-val-c1').textContent).toBe('1')

    // Solo maximize primary -> background panels get inert + aria-hidden; Escape restores
    act(() => {
      ctrl.maximizePanel('primary')
    })
    const primaryEl = container.querySelector('[data-panel-id="primary"]')
    expect(primaryEl?.hasAttribute('data-maximized')).toBe(true)
    const secondaryPanels = Array.from(container.querySelectorAll('[data-slot="panel"]')).filter(
      (el) => el.getAttribute('data-panel-id') !== 'primary'
    )
    expect(secondaryPanels.length).toBe(4)
    for (const bg of secondaryPanels) {
      expect(bg.hasAttribute('inert')).toBe(true)
      expect(bg.getAttribute('aria-hidden')).toBe('true')
    }

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(ctrl.getSnapshot().maximizedPanelId).toBeNull()
    expect(screen.getByTestId('counter-val-main').textContent).toBe('2')
    expect(screen.getByTestId('counter-val-c1').textContent).toBe('1')

    // Zero unmounts occurred for any surviving item across the entire lifecycle!
    expect(unmounts).toEqual([])
    expect(mounts.filter((id) => id === 'main')).toHaveLength(1)
    expect(mounts.filter((id) => id === 'c1')).toHaveLength(1)

    // Cross-portal focus/pointer tracking updates activePanelId
    fireEvent.pointerDown(screen.getByTestId('counter-inc-main'))
    expect(ctrl.getSnapshot().activePanelId).toBe('primary')
    fireEvent.pointerDown(screen.getByTestId('counter-inc-c1'))
    const c1PanelId = collectLeaves(ctrl.getSnapshot().root).find((l) =>
      l.items.some((i) => i.id === 'c1')
    )?.id
    expect(ctrl.getSnapshot().activePanelId).toBe(c1PanelId)
  })

  it('renders cleanly during SSR renderToString without document mismatch', () => {
    const ctrl = createPanelController({
      initialRoot: makePrimaryInitialRoot()
    })
    const html = renderToString(
      <PanelGroup
        controller={ctrl}
        renderContent={({ item }) => <span>{`SSR ${item.title}`}</span>}
      />
    )
    expect(html).toContain('SSR Files')
    expect(html).toContain('data-kumi-scope')
  })
})

describe('PanelGroup — Menus across 4 portal scopes & native right-click safety', () => {
  it('shares menu items between More button and ContextMenu across all 4 portal scopes and respects contextMenu={false} and panelBody', async () => {
    const onCustom = vi.fn()
    const renderScope = (wrapper: (node: ReactNode) => ReactNode) => {
      const ctrl = createPanelController({
        initialRoot: {
          type: 'branch',
          id: 'b',
          orientation: 'horizontal',
          sizes: [50, 50],
          children: [
            { type: 'leaf', id: 'p1', activeItemId: 'i1', items: [{ id: 'i1', title: 'Alpha' }] },
            { type: 'leaf', id: 'p2', activeItemId: 'i2', items: [{ id: 'i2', title: 'Beta' }] }
          ]
        }
      })
      return render(
        wrapper(
          <PanelGroup
            controller={ctrl}
            getMenuItems={() => ({
              placement: 'after',
              items: [
                { id: 'custom-act', label: 'Custom Action', onSelect: onCustom },
                {
                  type: 'submenu',
                  id: 'custom-sub',
                  label: 'Extra Submenu',
                  items: [{ id: 'sub-item', label: 'Sub Item', onSelect: vi.fn() }]
                }
              ]
            })}
            renderContent={({ item }) => (
              <div data-testid={`body-${item.id}`}>Content {item.title}</div>
            )}
          />
        )
      )
    }

    // Scope 1: Standalone (no KumiProvider) -> mounts in document.body
    renderScope((node) => node)
    const moreButtons1 = screen.getAllByRole('button', { name: 'More panel actions' })
    fireEvent.click(moreButtons1[0] as HTMLElement)
    const customItem1 = await screen.findByText('Custom Action')
    expect(document.body.contains(customItem1)).toBe(true)
    expect(screen.getByText('Extra Submenu')).toBeTruthy()
    fireEvent.click(customItem1)
    expect(onCustom).toHaveBeenCalledTimes(1)
    cleanup()

    // Scope 2: Root KumiProvider -> mounts inside root [data-kumi-portal-host]
    const rootRes = renderScope((node) => <KumiProvider>{node}</KumiProvider>)
    const headers2 = rootRes.container.querySelectorAll('[data-slot="panel-header"]')
    fireEvent.contextMenu(headers2[0] as HTMLElement)
    const customItem2 = await screen.findByText('Custom Action')
    const rootHost = rootRes.container.querySelector('[data-kumi-portal-host]')
    expect(rootHost?.contains(customItem2)).toBe(true)
    cleanup()

    // Scope 3: Nested dark visual override KumiProvider -> mounts inside nested dark portal host
    const nestedRes = renderScope((node) => (
      <KumiProvider>
        <KumiProvider data-theme="dark">{node}</KumiProvider>
      </KumiProvider>
    ))
    expect(nestedRes.container.querySelectorAll('[data-kumi-portal-host]')).toHaveLength(2)
    const moreButtons3 = screen.getAllByRole('button', { name: 'More panel actions' })
    fireEvent.click(moreButtons3[0] as HTMLElement)
    const customItem3 = await screen.findByText('Custom Action')
    expect(customItem3.closest('[data-theme="dark"]')).not.toBeNull()
    cleanup()

    // Scope 4: Explicit portalContainer={null} -> mounts into document.body with 0 internal portal hosts
    const nullPortalRes = renderScope((node) => (
      <KumiProvider portalContainer={null}>{node}</KumiProvider>
    ))
    expect(nullPortalRes.container.querySelectorAll('[data-kumi-portal-host]')).toHaveLength(0)
    const headers4 = nullPortalRes.container.querySelectorAll('[data-slot="panel-header"]')
    fireEvent.contextMenu(headers4[0] as HTMLElement)
    const customItem4 = await screen.findByText('Custom Action')
    expect(document.body.contains(customItem4)).toBe(true)

    // Native contextmenu on panelBody is NEVER intercepted
    const bodyEl = screen.getByTestId('body-i1')
    const bodyCtxEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    bodyEl.dispatchEvent(bodyCtxEvent)
    expect(bodyCtxEvent.defaultPrevented).toBe(false)
    cleanup()

    // contextMenu={false} never intercepts native contextmenu on header while preserving More button
    const ctrlNoCtx = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'p1',
        activeItemId: 'i1',
        items: [{ id: 'i1', title: 'Solo' }]
      }
    })
    const noCtxRes = render(
      <PanelGroup
        controller={ctrlNoCtx}
        headerMode="always"
        contextMenu={false}
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )
    const hdr = noCtxRes.container.querySelector('[data-slot="panel-header"]') as HTMLElement
    const hdrCtxEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    hdr.dispatchEvent(hdrCtxEvent)
    expect(hdrCtxEvent.defaultPrevented).toBe(false)

    // More button still works
    fireEvent.click(screen.getByRole('button', { name: 'More panel actions' }))
    expect(await screen.findByText('Maximize panel')).toBeTruthy()
  })
})

describe('PanelGroup — Phase 3 Drag Docking, Tear-out, External Drop & Responsive', () => {
  it('supports 5-zone compass docking inside dark KumiProvider, self-drop ignore, Escape cancel, tear-out, and external drop', () => {
    const onTearOut = vi.fn()
    const onExternalDrop = vi.fn()
    const ctrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root',
        orientation: 'horizontal',
        sizes: [50, 50],
        children: [
          { type: 'leaf', id: 'left', activeItemId: 'a', items: [{ id: 'a', title: 'Left' }] },
          { type: 'leaf', id: 'right', activeItemId: 'b', items: [{ id: 'b', title: 'Right' }] }
        ]
      }
    })

    const { container } = render(
      <KumiProvider data-theme="dark">
        <PanelGroup
          controller={ctrl}
          draggable
          onTearOut={onTearOut}
          onExternalDrop={onExternalDrop}
          data-testid="dock-group"
          renderContent={({ item }) => <div>{item.title}</div>}
        />
      </KumiProvider>
    )

    const rootEl = screen.getByTestId('dock-group')
    const leftPanel = container.querySelector('[data-panel-id="left"]') as HTMLElement
    const rightPanel = container.querySelector('[data-panel-id="right"]') as HTMLElement
    mockRect(rootEl, { left: 0, top: 0, width: 1000, height: 600 })
    mockRect(leftPanel, { left: 0, top: 0, width: 500, height: 600 })
    mockRect(rightPanel, { left: 500, top: 0, width: 500, height: 600 })

    const leftHeader = leftPanel.querySelector('[data-slot="panel-header"]') as HTMLElement

    // 1. Self-drop onto own panel is ignored
    fireEvent.pointerDown(leftHeader, { pointerId: 1, button: 0, clientX: 100, clientY: 16 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 250, clientY: 300 })
    expect(container.querySelector('[data-slot="dock-preview"]')).toBeNull()
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 250, clientY: 300 })
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(2)
    expect(onTearOut).not.toHaveBeenCalled()

    // 2. Escape cancels drag without docking or tear-out
    fireEvent.pointerDown(leftHeader, { pointerId: 2, button: 0, clientX: 100, clientY: 16 })
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 750, clientY: 300 })
    const overlay = container.querySelector('[data-slot="dock-overlay"]')
    expect(overlay).not.toBeNull()
    // DockOverlay mounts inside KumiProvider dark portal scope
    expect(overlay?.closest('[data-theme="dark"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="dock-compass"]')).not.toBeNull()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(container.querySelector('[data-slot="dock-overlay"]')).toBeNull()
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(2)

    // 3. Releasing outside group bounds invokes onTearOut
    fireEvent.pointerDown(leftHeader, { pointerId: 3, button: 0, clientX: 100, clientY: 16 })
    fireEvent.pointerMove(window, { pointerId: 3, clientX: -50, clientY: 300 })
    fireEvent.pointerUp(window, { pointerId: 3, clientX: -50, clientY: 300 })
    expect(onTearOut).toHaveBeenCalledTimes(1)
    expect(onTearOut.mock.calls[0]?.[1]?.id).toBe('a')

    // 4. HTML5 external drop calls onExternalDrop(dataTransfer, target)
    const fakeDataTransfer = { types: ['Files'] } as unknown as DataTransfer
    const dragOverEvt = new MouseEvent('dragover', {
      bubbles: true,
      cancelable: true,
      clientX: 750,
      clientY: 300
    })
    Object.defineProperty(dragOverEvt, 'dataTransfer', { value: fakeDataTransfer })
    fireEvent(rootEl, dragOverEvt)
    expect(container.querySelector('[data-slot="dock-preview"]')).not.toBeNull()

    const dropEvt = new MouseEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: 750,
      clientY: 300
    })
    Object.defineProperty(dropEvt, 'dataTransfer', { value: fakeDataTransfer })
    fireEvent(rootEl, dropEvt)
    expect(onExternalDrop).toHaveBeenCalledTimes(1)
    expect(onExternalDrop.mock.calls[0]?.[0]).toBe(fakeDataTransfer)
    expect(onExternalDrop.mock.calls[0]?.[1]).toMatchObject({
      scope: 'panel',
      targetPanelId: 'right',
      zone: 'center'
    })

    // 5. Drag left panel into right panel's center merges into a grouped panel
    fireEvent.pointerDown(leftHeader, { pointerId: 4, button: 0, clientX: 100, clientY: 16 })
    fireEvent.pointerMove(window, { pointerId: 4, clientX: 750, clientY: 300 })
    fireEvent.pointerUp(window, { pointerId: 4, clientX: 750, clientY: 300 })
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(1)
    expect(collectLeaves(ctrl.getSnapshot().root)[0]?.items.map((i) => i.id)).toEqual(['b', 'a'])
  })

  it('auto-switches compactBreakpoint via ResizeObserver and supports unstyled + all 10 PanelGroupSlot classNames', () => {
    let resizeCallback:
      | ((
          entries: readonly {
            readonly contentRect: { readonly width: number; readonly height: number }
          }[]
        ) => void)
      | null = null

    class MockResizeObserver {
      constructor(
        cb: (
          entries: readonly {
            readonly contentRect: { readonly width: number; readonly height: number }
          }[]
        ) => void
      ) {
        resizeCallback = cb
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver)

    const ctrl = createPanelController({
      initialRoot: makePrimaryInitialRoot(),
      primary: { panelId: 'primary', compactBreakpoint: 720, tileStrategy: 'columns' }
    })
    act(() => {
      ctrl.open({ id: 's1', title: 'S1', status: 'loading', loadingOverlay: true })
      ctrl.open({ id: 's2', title: 'S2' })
    })

    const slots: PanelGroupClassNames = {
      root: 'slot-root',
      branch: 'slot-branch',
      panel: 'slot-panel',
      panelHeader: 'slot-header',
      panelStatus: 'slot-status',
      panelBody: 'slot-body',
      panelLoading: 'slot-loading',
      handle: 'slot-handle',
      dockOverlay: 'slot-dock',
      empty: 'slot-empty'
    }

    const { container } = render(
      <PanelGroup
        controller={ctrl}
        unstyled
        classNames={slots}
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )

    // unstyled omits data-kumi-scope and all .kumi-* classes while preserving all custom slot classes
    expect(container.querySelector('[data-kumi-scope]')).toBeNull()
    expect(container.querySelector('.kumi-panel-group')).toBeNull()
    expect(container.querySelector('.slot-root')).not.toBeNull()
    expect(container.querySelector('.slot-branch')).not.toBeNull()
    expect(container.querySelector('.slot-panel')).not.toBeNull()
    expect(container.querySelector('.slot-header')).not.toBeNull()
    expect(container.querySelector('.slot-status')).not.toBeNull()
    expect(container.querySelector('.slot-body')).not.toBeNull()
    expect(container.querySelector('.slot-loading')).not.toBeNull()
    expect(container.querySelector('.slot-handle')).not.toBeNull()

    // Trigger ResizeObserver below compactBreakpoint (600 < 720)
    act(() => {
      resizeCallback?.([{ contentRect: { width: 600, height: 500 } }])
    })
    expect(ctrl.getSnapshot().layoutMode).toBe('grouped')

    // Empty state slot renders classNames.empty when controller root is null
    const emptyCtrl = createPanelController({ initialRoot: null })
    const emptyRes = render(
      <PanelGroup
        controller={emptyCtrl}
        unstyled
        classNames={slots}
        emptyState={<span>Empty!</span>}
      />
    )
    expect(emptyRes.container.querySelector('.slot-empty')).not.toBeNull()
    expect(screen.getByText('Empty!')).toBeTruthy()
  })

  it('splits an individual grouped tab via drag moveItem, supports outer group edge dock, and cancels on pointercancel', () => {
    const onTearOut = vi.fn()
    const ctrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root',
        orientation: 'horizontal',
        sizes: [50, 50],
        children: [
          {
            type: 'leaf',
            id: 'grouped',
            activeItemId: 't1',
            items: [
              { id: 't1', title: 'Tab One' },
              { id: 't2', title: 'Tab Two' }
            ]
          },
          {
            type: 'leaf',
            id: 'right',
            activeItemId: 't3',
            items: [{ id: 't3', title: 'Tab Three' }]
          }
        ]
      }
    })

    const { container } = render(
      <PanelGroup
        controller={ctrl}
        draggable
        onTearOut={onTearOut}
        data-testid="tab-drag-group"
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )

    const rootEl = screen.getByTestId('tab-drag-group')
    const groupedPanel = container.querySelector('[data-panel-id="grouped"]') as HTMLElement
    const rightPanel = container.querySelector('[data-panel-id="right"]') as HTMLElement
    mockRect(rootEl, { left: 0, top: 0, width: 1000, height: 600 })
    mockRect(groupedPanel, { left: 0, top: 0, width: 500, height: 600 })
    mockRect(rightPanel, { left: 500, top: 0, width: 500, height: 600 })

    // pointercancel during drag aborts cleanly without mutating or calling onTearOut
    const tabTwo = container.querySelector(
      '[data-slot="panel-tab"][data-item-id="t2"]'
    ) as HTMLElement
    fireEvent.pointerDown(tabTwo, { pointerId: 10, button: 0, clientX: 80, clientY: 16 })
    fireEvent.pointerMove(window, { pointerId: 10, clientX: -20, clientY: 200 })
    fireEvent.pointerCancel(window, { pointerId: 10 })
    expect(onTearOut).not.toHaveBeenCalled()
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(2)

    // Drag grouped tab "t2" onto the outer top edge of the entire group -> splits out into full-width top dock
    fireEvent.pointerDown(tabTwo, { pointerId: 11, button: 0, clientX: 80, clientY: 16 })
    fireEvent.pointerMove(window, { pointerId: 11, clientX: 500, clientY: 6 })
    const edgeBar = document.body.querySelector('[data-slot="dock-edge-bar"]')
    expect(edgeBar).not.toBeNull()
    expect(edgeBar?.closest('[data-kumi-scope]')).not.toBeNull()
    fireEvent.pointerUp(window, { pointerId: 11, clientX: 500, clientY: 6 })

    const rootAfter = ctrl.getSnapshot().root
    expect(rootAfter?.type).toBe('branch')
    if (rootAfter?.type === 'branch') {
      expect(rootAfter.orientation).toBe('vertical')
      expect(collectLeaves(rootAfter)).toHaveLength(3)
    }
  })

  it('supports registry actions (setStatus/updateParams/close), menu placement before/replace, and controller handle drag with single undo entry', async () => {
    interface TypedMap {
      note: { readonly title: string }
      blank: undefined
    }

    const registry = createPanelRegistry<TypedMap>()
      .register('note', {
        title: (p) => p.title,
        render: ({ item, actions }) => (
          <div>
            <span data-testid="note-title">{item.title}</span>
            <button type="button" onClick={() => actions.setStatus('error')}>
              Mark Error
            </button>
            <button
              type="button"
              onClick={() => actions.updateParams((prev) => ({ title: `${prev.title}!` }))}
            >
              Rename Note
            </button>
            <button type="button" onClick={() => actions.close()}>
              Close Note
            </button>
          </div>
        )
      })
      .register('blank', {
        title: 'Blank',
        render: () => <div>Blank Pane</div>
      })

    const ctrl = createPanelController({ registry })
    // Verify strongly-typed open/split overloads & covariant PanelControllerHandle assignment
    ctrl.open({ id: 'n1', type: 'note', params: { title: 'Draft' } })
    const firstPanelId = collectLeaves(ctrl.getSnapshot().root)[0]?.id ?? ''
    ctrl.split(firstPanelId, 'right', { id: 'b1', type: 'blank' })

    const { container } = render(
      <PanelGroup
        controller={ctrl}
        headerMode="always"
        getMenuItems={(_panel, item) =>
          item?.id === 'n1'
            ? {
                placement: 'before',
                items: [{ id: 'pin', label: 'Before Action', onSelect: vi.fn() }]
              }
            : {
                placement: 'replace',
                items: [{ id: 'only', label: 'Replaced Only', onSelect: vi.fn() }]
              }
        }
      />
    )

    // Registry actions work end-to-end
    fireEvent.click(screen.getByRole('button', { name: 'Rename Note' }))
    expect(screen.getByTestId('note-title').textContent).toBe('Draft!')

    fireEvent.click(screen.getByRole('button', { name: 'Mark Error' }))
    expect(container.querySelector('[data-slot="panel-status"]')?.getAttribute('data-status')).toBe(
      'error'
    )

    // Menu placement 'before' and 'replace'
    const moreBtns = screen.getAllByRole('button', { name: 'More panel actions' })
    fireEvent.click(moreBtns[0] as HTMLElement)
    expect(await screen.findByText('Before Action')).toBeTruthy()
    expect(screen.getByText('Maximize panel')).toBeTruthy()
    fireEvent.keyDown(document.activeElement ?? window, { key: 'Escape' })

    fireEvent.click(moreBtns[1] as HTMLElement)
    expect(await screen.findByText('Replaced Only')).toBeTruthy()
    expect(screen.queryByText('Maximize panel')).toBeNull()
    fireEvent.keyDown(document.activeElement ?? window, { key: 'Escape' })

    // Controller handle drag commits ONE undo entry on pointerup
    const branchEl = container.querySelector('[data-slot="branch"]') as HTMLElement
    mockRect(branchEl, { left: 0, top: 0, width: 1000, height: 500 })
    const handle = container.querySelector('[role="separator"]') as HTMLElement
    fireEvent.pointerDown(handle, { pointerId: 20, button: 0, clientX: 500, clientY: 100 })
    fireEvent.pointerMove(handle, { pointerId: 20, clientX: 600, clientY: 100 })
    fireEvent.pointerMove(handle, { pointerId: 20, clientX: 700, clientY: 100 })
    fireEvent.pointerUp(handle, { pointerId: 20, clientX: 700, clientY: 100 })

    expect(Number(handle.getAttribute('aria-valuenow'))).toBe(70)
    act(() => {
      ctrl.undo()
    })
    expect(Number(handle.getAttribute('aria-valuenow'))).toBe(50)

    // actions.close removes note panel cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Close Note' }))
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(1)
  })

  it('preserves mounted React state under StrictMode across split -> grouped -> ungroup -> maximize -> restore', () => {
    const mounts: string[] = []
    const unmounts: string[] = []
    const onMount = (id: string) => mounts.push(id)
    const onUnmount = (id: string) => unmounts.push(id)

    const ctrl = createPanelController({
      initialRoot: makePrimaryInitialRoot(),
      primary: { panelId: 'primary', tileStrategy: 'auto-grid' }
    })

    render(
      <StrictMode>
        <PanelGroup
          controller={ctrl}
          keepMounted
          renderContent={({ item }) => (
            <StatefulCounter id={item.id} onMount={onMount} onUnmount={onUnmount} />
          )}
        />
      </StrictMode>
    )

    // Clear initial StrictMode double-invocation lifecycle noise so we strictly verify post-mount transitions.
    unmounts.length = 0

    fireEvent.click(screen.getByTestId('counter-inc-main'))
    fireEvent.click(screen.getByTestId('counter-inc-main'))
    expect(screen.getByTestId('counter-val-main').textContent).toBe('2')

    act(() => {
      ctrl.open({ id: 'side', title: 'Side' })
    })
    // Record unmount baseline after 'side' finishes StrictMode initial mount cycle.
    unmounts.length = 0
    fireEvent.click(screen.getByTestId('counter-inc-side'))
    expect(screen.getByTestId('counter-val-side').textContent).toBe('1')

    act(() => {
      ctrl.setLayoutMode('grouped')
    })
    expect(screen.getByTestId('counter-val-main').textContent).toBe('2')
    expect(screen.getByTestId('counter-val-side').textContent).toBe('1')

    act(() => {
      ctrl.setLayoutMode('split')
    })
    expect(screen.getByTestId('counter-val-main').textContent).toBe('2')
    expect(screen.getByTestId('counter-val-side').textContent).toBe('1')

    act(() => {
      ctrl.maximizePanel('primary')
    })
    act(() => {
      ctrl.unmaximizePanel()
    })

    expect(screen.getByTestId('counter-val-main').textContent).toBe('2')
    expect(screen.getByTestId('counter-val-side').textContent).toBe('1')
    expect(unmounts).toEqual([])
  })

  it('opens the panel context menu for an inactive grouped tab on right-click', async () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'grouped',
        activeItemId: 'a',
        items: [
          { id: 'a', title: 'Item A' },
          { id: 'b', title: 'Item B' }
        ]
      }
    })

    const { container } = render(
      <PanelGroup
        controller={ctrl}
        headerMode="always"
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )

    const tabB = container.querySelector('[data-slot="panel-tab"][data-item-id="b"]') as HTMLElement
    expect(tabB).not.toBeNull()

    fireEvent.contextMenu(tabB)
    expect(await screen.findByText('Close Item B')).toBeTruthy()
  })

  it('supports ArrowRight, ArrowLeft, Home, and End keyboard navigation across grouped PanelHeader tabs', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'grouped',
        activeItemId: 'a',
        items: [
          { id: 'a', title: 'Item A' },
          { id: 'b', title: 'Item B' },
          { id: 'c', title: 'Item C' }
        ]
      }
    })

    const { container } = render(
      <PanelGroup
        controller={ctrl}
        headerMode="always"
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )

    const getTab = (id: string) =>
      container.querySelector(`[data-slot="panel-tab"][data-item-id="${id}"]`) as HTMLElement

    getTab('a').focus()
    fireEvent.keyDown(getTab('a'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(getTab('b'))
    expect(collectLeaves(ctrl.getSnapshot().root)[0]?.activeItemId).toBe('b')

    fireEvent.keyDown(getTab('b'), { key: 'End' })
    expect(document.activeElement).toBe(getTab('c'))
    expect(collectLeaves(ctrl.getSnapshot().root)[0]?.activeItemId).toBe('c')

    fireEvent.keyDown(getTab('c'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(getTab('a'))

    fireEvent.keyDown(getTab('a'), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(getTab('c'))

    fireEvent.keyDown(getTab('c'), { key: 'Home' })
    expect(document.activeElement).toBe(getTab('a'))
  })

  it('shows the Split panel submenu label in grouped panel header menu', async () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'grouped',
        activeItemId: 'a',
        items: [
          { id: 'a', title: 'Item A' },
          { id: 'b', title: 'Item B' }
        ]
      }
    })

    render(
      <PanelGroup
        controller={ctrl}
        headerMode="always"
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'More panel actions' }))
    expect(await screen.findByText('Split panel')).toBeTruthy()
  })

  it('supports closeButtonVisibility (auto default, always, active, hover) on grouped panel header tabs', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'grouped',
        activeItemId: 'a',
        items: [
          { id: 'a', title: 'Item A' },
          { id: 'b', title: 'Item B' }
        ]
      }
    })

    const { container, rerender } = render(
      <PanelGroup
        controller={ctrl}
        headerMode="always"
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )

    expect(
      container.querySelector('[data-slot="panel-header"]')?.getAttribute('data-close-visibility')
    ).toBe('auto')

    rerender(
      <PanelGroup
        controller={ctrl}
        headerMode="always"
        closeButtonVisibility="active"
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )
    expect(
      container.querySelector('[data-slot="panel-header"]')?.getAttribute('data-close-visibility')
    ).toBe('active')

    const tabAItem = container.querySelector('[data-slot="panel-tab-item"][data-item-id="a"]')
    const tabBItem = container.querySelector('[data-slot="panel-tab-item"][data-item-id="b"]')
    const closeA = tabAItem?.querySelector('[data-slot="panel-tab-close"]')
    const closeB = tabBItem?.querySelector('[data-slot="panel-tab-close"]')
    expect(closeA?.hasAttribute('disabled')).toBe(false)
    expect(closeB?.getAttribute('aria-hidden')).toBe('true')
    expect(closeB?.hasAttribute('disabled')).toBe(true)
    // Verify WAI-ARIA: close button is a sibling of role="tab", never nested inside it
    expect(container.querySelector('[data-slot="panel-tab"][data-item-id="a"] button')).toBeNull()
  })
})

describe('PanelGroup — Audit P0/P1 Regressions', () => {
  it('preserves PanelPortalPool scroll offset across topology transitions without clobbering to 0 (P0-2)', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })

    const ctrl = createPanelController({
      initialRoot: makePrimaryInitialRoot(),
      primary: { panelId: 'primary', tileStrategy: 'columns' }
    })
    act(() => {
      ctrl.open({ id: 'doc-a', title: 'Doc A' })
      ctrl.open({ id: 'doc-b', title: 'Doc B' })
    })

    const { container } = render(
      <PanelGroup
        controller={ctrl}
        keepMounted
        renderContent={({ item }) => <div style={{ height: 1200 }}>Body {item.title}</div>}
      />
    )

    const portalContent = container.querySelector(
      '[data-slot="panel-slot"][data-item-id="doc-a"] [data-slot="panel-portal-content"]'
    ) as HTMLElement | null // Why: inspect scrollTop/scrollLeft properties on portal content wrapper.
    expect(portalContent).not.toBeNull()
    if (!portalContent) return

    portalContent.scrollTop = 240
    portalContent.scrollLeft = 36
    fireEvent.scroll(portalContent)

    // Transition Split -> Grouped -> Split forces slot host unmount/remount
    act(() => {
      ctrl.setLayoutMode('grouped')
    })
    act(() => {
      ctrl.setLayoutMode('split')
    })

    const remountedContent = container.querySelector(
      '[data-slot="panel-slot"][data-item-id="doc-a"] [data-slot="panel-portal-content"]'
    ) as HTMLElement | null // Why: inspect restored scrollTop/scrollLeft after portal reparenting.
    expect(remountedContent).not.toBeNull()
    expect(remountedContent?.scrollTop).toBe(240)
    expect(remountedContent?.scrollLeft).toBe(36)

    rafSpy.mockRestore()
  })

  it('clears active resize on handle disable/unmount mid-drag (P0-8) and preserves React 19 ref cleanup (P0-9)', () => {
    const refCleanup = vi.fn()
    const refCallback = () => refCleanup
    const { rerender, unmount } = render(
      <PanelGroup
        ref={refCallback}
        orientation="horizontal"
        defaultSizes={[40, 60]}
        data-testid="cleanup-group"
      >
        <Panel id="p1">
          <div>One</div>
        </Panel>
        <PanelHandle data-testid="cleanup-handle" />
        <Panel id="p2">
          <div>Two</div>
        </Panel>
      </PanelGroup>
    )

    const root = screen.getByTestId('cleanup-group')
    const handle = screen.getByTestId('cleanup-handle')
    mockRect(root, { left: 0, top: 0, width: 1000, height: 400 })

    // Start pointer drag, move, then disable handle mid-drag
    fireEvent.pointerDown(handle, { pointerId: 7, button: 0, clientX: 400, clientY: 100 })
    fireEvent.pointerMove(handle, { pointerId: 7, clientX: 550, clientY: 100 })
    expect(root.hasAttribute('data-resizing')).toBe(true)

    rerender(
      <PanelGroup
        ref={refCallback}
        orientation="horizontal"
        defaultSizes={[40, 60]}
        data-testid="cleanup-group"
      >
        <Panel id="p1">
          <div>One</div>
        </Panel>
        <PanelHandle data-testid="cleanup-handle" disabled />
        <Panel id="p2">
          <div>Two</div>
        </Panel>
      </PanelGroup>
    )

    expect(root.hasAttribute('data-resizing')).toBe(false)
    expect(screen.getByTestId('cleanup-handle').getAttribute('aria-valuenow')).toBe('40')

    unmount()
    expect(refCleanup).toHaveBeenCalledTimes(1)
  })

  it('guards maximize Escape when dialog/defaultPrevented active (P1-6) and cancels active drag when draggable disables (P1-7)', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root',
        orientation: 'horizontal',
        sizes: [50, 50],
        children: [
          { type: 'leaf', id: 'left', activeItemId: 'a', items: [{ id: 'a', title: 'Left' }] },
          { type: 'leaf', id: 'right', activeItemId: 'b', items: [{ id: 'b', title: 'Right' }] }
        ]
      }
    })

    const { container, rerender } = render(
      <PanelGroup
        controller={ctrl}
        draggable
        data-testid="guard-group"
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )

    const rootEl = screen.getByTestId('guard-group')
    const leftPanel = container.querySelector('[data-panel-id="left"]') as HTMLElement // Why: mock geometry for drag start test.
    const rightPanel = container.querySelector('[data-panel-id="right"]') as HTMLElement // Why: mock geometry for drag target test.
    mockRect(rootEl, { left: 0, top: 0, width: 1000, height: 600 })
    mockRect(leftPanel, { left: 0, top: 0, width: 500, height: 600 })
    mockRect(rightPanel, { left: 500, top: 0, width: 500, height: 600 })

    // Start dragging left panel, then toggle draggable={false} mid-drag -> drag cancels cleanly
    const leftHeader = leftPanel.querySelector('[data-slot="panel-header"]') as HTMLElement // Why: initiate pointer drag from panel header.
    fireEvent.pointerDown(leftHeader, { pointerId: 31, button: 0, clientX: 100, clientY: 16 })
    fireEvent.pointerMove(window, { pointerId: 31, clientX: 750, clientY: 300 })
    expect(rootEl.hasAttribute('data-dragging')).toBe(true)

    rerender(
      <PanelGroup
        controller={ctrl}
        draggable={false}
        data-testid="guard-group"
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )
    expect(rootEl.hasAttribute('data-dragging')).toBe(false)

    // Maximize panel -> Escape ignored while a role="dialog" is open
    act(() => {
      ctrl.maximizePanel('left')
    })
    const fakeDialog = document.createElement('div')
    fakeDialog.setAttribute('role', 'dialog')
    document.body.appendChild(fakeDialog)
    try {
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(ctrl.getSnapshot().maximizedPanelId).toBe('left')
    } finally {
      fakeDialog.remove()
    }

    // Escape also ignored if already defaultPrevented
    window.addEventListener('keydown', preventEscape, true)
    try {
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(ctrl.getSnapshot().maximizedPanelId).toBe('left')
    } finally {
      window.removeEventListener('keydown', preventEscape, true)
    }

    // Unobstructed Escape restores cleanly
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(ctrl.getSnapshot().maximizedPanelId).toBeNull()
  })

  it('handles simultaneous multi-panel controlled collapse, controlled collapse rejection, and exports DEFAULT_PANEL_GROUP_LABELS (P1-8)', () => {
    expect(DEFAULT_PANEL_GROUP_LABELS.moreActions).toBe('More panel actions')

    // Multi-panel simultaneous collapse: collapsing p1 and p3 together must collapse BOTH (no early break)
    const { rerender } = render(
      <PanelGroup orientation="horizontal" defaultSizes={[30, 40, 30]}>
        <Panel id="p1" collapsible collapsed={false} collapsedSize="10%">
          <div>P1</div>
        </Panel>
        <PanelHandle data-testid="h1" />
        <Panel id="p2">
          <div>P2</div>
        </Panel>
        <PanelHandle data-testid="h2" />
        <Panel id="p3" collapsible collapsed={false} collapsedSize="10%">
          <div>P3</div>
        </Panel>
      </PanelGroup>
    )

    rerender(
      <PanelGroup orientation="horizontal" defaultSizes={[30, 40, 30]}>
        <Panel id="p1" collapsible collapsed collapsedSize="10%">
          <div>P1</div>
        </Panel>
        <PanelHandle data-testid="h1" />
        <Panel id="p2">
          <div>P2</div>
        </Panel>
        <PanelHandle data-testid="h2" />
        <Panel id="p3" collapsible collapsed collapsedSize="10%">
          <div>P3</div>
        </Panel>
      </PanelGroup>
    )

    expect(screen.getByTestId('h1').getAttribute('aria-valuenow')).toBe('10')
    expect(screen.getByTestId('h2').getAttribute('aria-valuenow')).toBe('80')

    // Controlled collapse rejection: when host keeps collapsed={false}, sizes stay intact and later prop true still works
    cleanup()
    const onCollapsedChange = vi.fn()
    const controlledRes = render(
      <PanelGroup orientation="horizontal" defaultSizes={[30, 70]}>
        <Panel
          id="c1"
          collapsible
          collapsed={false}
          collapsedSize="10%"
          onCollapsedChange={onCollapsedChange}
        >
          <div>C1</div>
        </Panel>
        <PanelHandle data-testid="hc" />
        <Panel id="c2">
          <div>C2</div>
        </Panel>
      </PanelGroup>
    )

    fireEvent.keyDown(screen.getByTestId('hc'), { key: 'Enter' })
    expect(onCollapsedChange).toHaveBeenCalledWith(true)
    expect(screen.getByTestId('hc').getAttribute('aria-valuenow')).toBe('30')

    // Now host accepts controlled collapse={true}
    controlledRes.rerender(
      <PanelGroup orientation="horizontal" defaultSizes={[30, 70]}>
        <Panel
          id="c1"
          collapsible
          collapsed
          collapsedSize="10%"
          onCollapsedChange={onCollapsedChange}
        >
          <div>C1</div>
        </Panel>
        <PanelHandle data-testid="hc" />
        <Panel id="c2">
          <div>C2</div>
        </Panel>
      </PanelGroup>
    )
    expect(screen.getByTestId('hc').getAttribute('aria-valuenow')).toBe('10')
  })

  it('wires grouped tablist/tabpanel ARIA, inert on hidden/collapsed bodies, tabIndex=-1 on tab close, and DOM dir=rtl keyboard nav (P1-10)', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'grouped',
        activeItemId: 'a',
        items: [
          { id: 'a', title: 'Alpha' },
          { id: 'b', title: 'Beta' }
        ]
      }
    })

    const { container } = render(
      <div dir="rtl">
        <PanelGroup
          controller={ctrl}
          headerMode="always"
          renderContent={({ item }) => <div>Body {item.title}</div>}
        />
      </div>
    )

    const tablist = screen.getByRole('tablist', { name: 'Panel tabs' })
    expect(tablist).toBeTruthy()

    const tabA = container.querySelector('[data-slot="panel-tab"][data-item-id="a"]') as HTMLElement // Why: inspect grouped tab ARIA attributes and keyboard focus.
    const tabB = container.querySelector('[data-slot="panel-tab"][data-item-id="b"]') as HTMLElement // Why: inspect grouped tab ARIA attributes and keyboard focus.
    const slotA = container.querySelector(
      '[data-slot="panel-slot"][data-item-id="a"]'
    ) as HTMLElement // Why: verify tabpanel linkage and inert state.
    const slotB = container.querySelector(
      '[data-slot="panel-slot"][data-item-id="b"]'
    ) as HTMLElement // Why: verify tabpanel linkage and inert state.

    expect(tabA.id).toBeTruthy()
    expect(tabA.getAttribute('aria-controls')).toBe(slotA.id)
    expect(slotA.getAttribute('role')).toBe('tabpanel')
    expect(slotA.getAttribute('aria-labelledby')).toBe(tabA.id)
    expect(slotA.hasAttribute('inert')).toBe(false)
    expect(slotB.hasAttribute('inert')).toBe(true)

    // Grouped tab close buttons stay out of Tab sequence and are siblings of role="tab" (never nested inside it)
    expect(tabA.querySelector('button')).toBeNull()
    const closeBtnA = container.querySelector(
      '[data-slot="panel-tab-item"][data-item-id="a"] [data-slot="panel-tab-close"]'
    )
    expect(closeBtnA).toBeInstanceOf(HTMLButtonElement)
    expect(closeBtnA instanceof HTMLButtonElement ? closeBtnA.tabIndex : null).toBe(-1)
    // Multi-tab panel omits redundant panel-level close button since each tab has its own close trigger
    expect(container.querySelector('[data-slot="panel-close-btn"]')).toBeNull()

    // DOM dir="rtl" flips ArrowLeft to advance forward without requiring KumiProvider dir="rtl"
    tabA.focus()
    fireEvent.keyDown(tabA, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(tabB)
    expect(collectLeaves(ctrl.getSnapshot().root)[0]?.activeItemId).toBe('b')

    // Collapsed panel body gets hidden + inert
    act(() => {
      ctrl.collapsePanel('grouped')
    })
    const body = container.querySelector('[data-slot="panel-body"]')
    expect(body?.hasAttribute('hidden')).toBe(true)
    expect(body?.hasAttribute('inert')).toBe(true)
  })

  it('auto-hides redundant moreActionsButton on plain single-item panels and supports moreActionsIcon and renderHeaderActions', async () => {
    const onCustomHeaderClick = vi.fn()
    const ctrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root',
        orientation: 'horizontal',
        sizes: [50, 50],
        children: [
          { type: 'leaf', id: 'left', activeItemId: 'a', items: [{ id: 'a', title: 'Alpha' }] },
          { type: 'leaf', id: 'right', activeItemId: 'b', items: [{ id: 'b', title: 'Beta' }] }
        ]
      }
    })

    const { rerender } = render(
      <KumiProvider>
        <PanelGroup
          controller={ctrl}
          renderHeaderActions={({ panel, item }) => (
            <button
              type="button"
              data-testid={`custom-action-${panel.id}`}
              onClick={() => onCustomHeaderClick(item?.id)}
            >
              Pop-out
            </button>
          )}
          renderContent={({ item }) => <div>{item.title}</div>}
        />
      </KumiProvider>
    )

    // Default moreActionsButton="auto": plain single-item desktop panels omit the redundant ⋯ button
    expect(screen.queryAllByRole('button', { name: 'More panel actions' })).toHaveLength(0)

    // Custom header action slot renders and fires cleanly
    fireEvent.click(screen.getByTestId('custom-action-left'))
    expect(onCustomHeaderClick).toHaveBeenCalledWith('a')

    // Explicit moreActionsButton="always" with custom vertical icon renders on all panels
    rerender(
      <KumiProvider>
        <PanelGroup
          controller={ctrl}
          moreActionsButton="always"
          moreActionsIcon={<span data-testid="panel-vertical-dots">⋮</span>}
          renderContent={({ item }) => <div>{item.title}</div>}
        />
      </KumiProvider>
    )
    expect(screen.getAllByTestId('panel-vertical-dots')).toHaveLength(2)

    // Opening the menu renders Equalize sizes with an aligned icon column
    const moreBtns = screen.getAllByRole('button', { name: 'More panel actions' })
    fireEvent.click(moreBtns[0] as HTMLElement)
    expect(await screen.findByText('Equalize sizes')).toBeTruthy()
    fireEvent.keyDown(document.activeElement ?? window, { key: 'Escape' })

    // Explicit moreActionsButton="never" suppresses ⋯ even when getMenuItems is provided
    rerender(
      <KumiProvider>
        <PanelGroup
          controller={ctrl}
          moreActionsButton="never"
          getMenuItems={() => [{ id: 'x', label: 'Extra', onSelect: vi.fn() }]}
          renderContent={({ item }) => <div>{item.title}</div>}
        />
      </KumiProvider>
    )
    expect(screen.queryAllByRole('button', { name: 'More panel actions' })).toHaveLength(0)
  })

  it('omits dock-preview for group-scope drop targets and renders it for panel-scope targets', () => {
    const previewRect = new DOMRect(0, 0, 300, 120)
    const { rerender } = render(
      <KumiProvider>
        <DockOverlay
          dragState={null}
          externalDropTarget={{
            scope: 'group',
            targetPanelId: null,
            zone: 'top',
            previewRect
          }}
          targetPanelRect={null}
          unstyled={false}
        />
      </KumiProvider>
    )

    expect(document.body.querySelector('[data-slot="dock-edge-bar"]')).not.toBeNull()
    expect(document.body.querySelector('[data-slot="dock-preview"]')).toBeNull()

    rerender(
      <KumiProvider>
        <DockOverlay
          dragState={null}
          externalDropTarget={{
            scope: 'panel',
            targetPanelId: 'right',
            zone: 'center',
            previewRect
          }}
          targetPanelRect={new DOMRect(300, 0, 300, 300)}
          unstyled={false}
        />
      </KumiProvider>
    )

    expect(document.body.querySelector('[data-slot="dock-preview"]')).not.toBeNull()
  })

  it('marks collapsed size-0 panels with data-collapsed-empty and sets body inert', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root',
        orientation: 'horizontal',
        sizes: [0, 100],
        children: [
          {
            type: 'leaf',
            id: 'sidebar',
            collapsed: true,
            constraints: { collapsible: true, collapsedSize: '0%' },
            activeItemId: 's1',
            items: [{ id: 's1', title: 'Sidebar' }]
          },
          {
            type: 'leaf',
            id: 'main',
            activeItemId: 'm1',
            items: [{ id: 'm1', title: 'Main' }]
          }
        ]
      }
    })

    const { container } = render(
      <PanelGroup controller={ctrl} renderContent={({ item }) => <div>{item.title}</div>} />
    )

    const sidebarPanel = container.querySelector('[data-panel-id="sidebar"]')
    const sidebarBody = sidebarPanel?.querySelector('[data-slot="panel-body"]')
    expect(sidebarPanel?.hasAttribute('data-collapsed-empty')).toBe(true)
    expect(sidebarBody?.hasAttribute('inert')).toBe(true)
    expect(sidebarBody?.getAttribute('aria-hidden')).toBe('true')
  })

  it('guards PanelHandle against pointer re-entry, cancels on window blur, and finishes on lostpointercapture / buttons===0', () => {
    const onSizesChange = vi.fn()
    render(
      <PanelGroup
        orientation="horizontal"
        defaultSizes={[40, 60]}
        onSizesChange={onSizesChange}
        data-testid="guard-group"
      >
        <Panel id="p1" collapsible minSize="20%" collapsedSize="0%" collapseThreshold="10%">
          <div>One</div>
        </Panel>
        <PanelHandle data-testid="guard-handle" />
        <Panel id="p2">
          <div>Two</div>
        </Panel>
      </PanelGroup>
    )

    const root = screen.getByTestId('guard-group')
    const handle = screen.getByTestId('guard-handle')
    mockRect(root, { left: 0, top: 0, width: 1000, height: 400 })

    // Start drag with pointer 1; second pointerDown (pointer 2) must be ignored
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 400, clientY: 100 })
    fireEvent.pointerDown(handle, { pointerId: 2, button: 0, clientX: 600, clientY: 100 })
    fireEvent.pointerMove(handle, {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 550,
      clientY: 100
    })
    expect(handle.getAttribute('aria-valuenow')).toBe('55')

    // Window blur cancels active resize and restores initial size (40)
    fireEvent(window, new Event('blur'))
    expect(root.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('40')

    // Mouse pointerMove with buttons === 0 finishes drag cleanly
    fireEvent.pointerDown(handle, { pointerId: 3, button: 0, clientX: 400, clientY: 100 })
    fireEvent.pointerMove(handle, {
      pointerId: 3,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 520,
      clientY: 100
    })
    fireEvent.pointerMove(handle, {
      pointerId: 3,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 580,
      clientY: 100
    })
    expect(root.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('52')

    // onLostPointerCapture ends drag cleanly
    fireEvent.pointerDown(handle, { pointerId: 4, button: 0, clientX: 520, clientY: 100 })
    fireEvent.pointerMove(handle, {
      pointerId: 4,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 600,
      clientY: 100
    })
    expect(root.hasAttribute('data-resizing')).toBe(true)
    fireEvent.lostPointerCapture(handle, { pointerId: 4 })
    expect(root.hasAttribute('data-resizing')).toBe(false)
  })

  it('ignores hidden dialogs on Escape and yields Escape priority to inner maximized descendants', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root',
        orientation: 'horizontal',
        sizes: [50, 50],
        children: [
          { type: 'leaf', id: 'p1', activeItemId: 'i1', items: [{ id: 'i1', title: 'One' }] },
          { type: 'leaf', id: 'p2', activeItemId: 'i2', items: [{ id: 'i2', title: 'Two' }] }
        ]
      }
    })
    ctrl.maximizePanel('p1')

    function Host({ innerMaximized }: { readonly innerMaximized: boolean }): ReactNode {
      return (
        <div>
          <div role="dialog" hidden>
            Hidden Dialog
          </div>
          <PanelGroup
            controller={ctrl}
            renderContent={({ item }) => (
              <div data-maximized={item.id === 'i1' && innerMaximized ? '' : undefined}>
                {item.title}
              </div>
            )}
          />
        </div>
      )
    }

    const { rerender } = render(<Host innerMaximized />)

    // While inner descendant has [data-maximized], outer PanelGroup must NOT unmaximize on Escape
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(ctrl.getSnapshot().maximizedPanelId).toBe('p1')

    // Once inner descendant clears [data-maximized], hidden dialog must NOT block Escape
    rerender(<Host innerMaximized={false} />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(ctrl.getSnapshot().maximizedPanelId).toBeNull()
  })

  it('isolates PortalHostRegistry subscriptions per itemId without global fan-out', () => {
    const registry = createPortalHostRegistry()
    const listenerA = vi.fn()
    const listenerB = vi.fn()
    const unsubA = registry.subscribeItem('item-a', listenerA)
    const unsubB = registry.subscribeItem('item-b', listenerB)

    const hostA = document.createElement('div')
    const hostB = document.createElement('div')

    registry.mountHost('item-a', hostA)
    expect(listenerA).toHaveBeenCalledTimes(1)
    expect(listenerB).toHaveBeenCalledTimes(0)

    registry.mountHost('item-b', hostB)
    expect(listenerA).toHaveBeenCalledTimes(1)
    expect(listenerB).toHaveBeenCalledTimes(1)

    registry.unmountHost('item-b', hostB)
    expect(listenerA).toHaveBeenCalledTimes(1)
    expect(listenerB).toHaveBeenCalledTimes(2)

    unsubA()
    unsubB()
  })

  it('passes boundary wheel events in PanelHeader, scrolls focused grouped tab into view, exposes role="img" status, and clamps DockOverlay ghost', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'grouped',
        activeItemId: 'a',
        items: [
          { id: 'a', title: 'Alpha', status: 'running' },
          { id: 'b', title: 'Beta', status: 'error' }
        ]
      }
    })

    const scrollIntoViewMock = vi.fn()
    const origScrollIntoView = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock

    try {
      const { container } = render(
        <KumiProvider>
          <PanelGroup
            controller={ctrl}
            headerMode="always"
            renderContent={({ item }) => <div>{item.title}</div>}
          />
          <DockOverlay
            dragState={{
              kind: 'item',
              fromPanelId: 'grouped',
              panel: {
                type: 'leaf',
                id: 'grouped',
                activeItemId: 'a',
                items: [{ id: 'a', title: 'Alpha' }]
              },
              item: { id: 'a', title: 'Alpha' },
              pointerId: 1,
              startX: 100,
              startY: 100,
              currentX: window.innerWidth + 200,
              currentY: window.innerHeight + 200,
              active: true,
              dropTarget: null,
              isSelfNoOp: false
            }}
            externalDropTarget={null}
            targetPanelRect={null}
            unstyled={false}
          />
        </KumiProvider>
      )

      // Status indicators expose role="img" with accessible labels
      expect(screen.getByRole('img', { name: 'Running' })).toBeTruthy()
      expect(screen.getByRole('img', { name: 'Error' })).toBeTruthy()

      // Boundary wheel event on grouped panel tabs passes through when scrollLeft does not change
      const tablist = screen.getByRole('tablist', { name: 'Panel tabs' })
      const swSpy = vi.spyOn(tablist, 'scrollWidth', 'get').mockReturnValue(600)
      const cwSpy = vi.spyOn(tablist, 'clientWidth', 'get').mockReturnValue(200)
      tablist.scrollLeft = 0

      const boundaryEvt = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: -60,
        deltaX: 0
      })
      tablist.dispatchEvent(boundaryEvt)
      expect(boundaryEvt.defaultPrevented).toBe(false)

      const forwardEvt = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: 60,
        deltaX: 0
      })
      tablist.dispatchEvent(forwardEvt)
      expect(forwardEvt.defaultPrevented).toBe(true)
      expect(tablist.scrollLeft).toBe(60)
      swSpy.mockRestore()
      cwSpy.mockRestore()

      // ArrowRight on grouped tab calls scrollIntoView on newly focused tab
      const alphaTab = container.querySelector<HTMLElement>(
        '[data-slot="panel-tab"][data-item-id="a"]'
      )
      expect(alphaTab).not.toBeNull()
      if (alphaTab) {
        alphaTab.focus()
        fireEvent.keyDown(alphaTab, { key: 'ArrowRight' })
      }
      expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })

      // DockOverlay drag ghost clamps within viewport bounds
      const ghost = container.querySelector<HTMLElement>('[data-slot="drag-ghost"]')
      expect(ghost).not.toBeNull()
      if (ghost) {
        expect(Number.parseFloat(ghost.style.left)).toBeLessThanOrEqual(window.innerWidth - 228)
        expect(Number.parseFloat(ghost.style.top)).toBeLessThanOrEqual(window.innerHeight - 40)
      }
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView
    }
  })

  it('applies inline visually-hidden styles on loading status region when unstyled={true}', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'p1',
        activeItemId: 'i1',
        items: [{ id: 'i1', title: 'Report', status: 'loading' }]
      }
    })

    const { container } = render(
      <PanelGroup
        controller={ctrl}
        unstyled
        loadingOverlay
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )

    const status = container.querySelector('[role="status"][aria-live="polite"]')
    expect(status).toBeInstanceOf(HTMLElement)
    if (status instanceof HTMLElement) {
      expect(status.className).toBe('')
      expect(status.textContent).toBe('Loading')
      expect(status.style.position).toBe('absolute')
      expect(status.style.overflow).toBe('hidden')
      expect(status.style.width).toBe('1px')
    }
  })

  it('blocks Escape unmaximize shortcut while a visible [role="listbox"] popup is open', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'p1',
        activeItemId: 'i1',
        items: [{ id: 'i1', title: 'Canvas' }]
      }
    })
    ctrl.maximizePanel('p1')

    render(<PanelGroup controller={ctrl} renderContent={({ item }) => <div>{item.title}</div>} />)
    expect(ctrl.getSnapshot().maximizedPanelId).toBe('p1')

    const listbox = document.createElement('div')
    listbox.setAttribute('role', 'listbox')
    document.body.appendChild(listbox)
    try {
      // Visible listbox blocks Escape from unmaximizing panel
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(ctrl.getSnapshot().maximizedPanelId).toBe('p1')

      // Hidden listbox no longer blocks Escape
      listbox.setAttribute('hidden', '')
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(ctrl.getSnapshot().maximizedPanelId).toBeNull()
    } finally {
      listbox.remove()
    }
  })

  it('skips getComputedStyle in Escape popup checks for hidden, inline-hidden, and zero-rect popups', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'p1',
        activeItemId: 'i1',
        items: [{ id: 'i1', title: 'Canvas' }]
      }
    })
    ctrl.maximizePanel('p1')
    render(<PanelGroup controller={ctrl} renderContent={({ item }) => <div>{item.title}</div>} />)

    const hiddenDialog = document.createElement('div')
    hiddenDialog.setAttribute('role', 'dialog')
    hiddenDialog.setAttribute('data-closed', '')

    const inlineHiddenMenu = document.createElement('div')
    inlineHiddenMenu.setAttribute('role', 'menu')
    inlineHiddenMenu.style.display = 'none'

    const zeroRectDialog = document.createElement('div')
    zeroRectDialog.setAttribute('role', 'dialog')
    const docRectSpy = vi.spyOn(document.documentElement, 'getClientRects').mockReturnValue({
      length: 1,
      item: () => null,
      [Symbol.iterator]: function* () {}
    } as DOMRectList) // Why: simulate browser layout presence in jsdom to exercise getClientRects() short-circuit.
    const computedStyleSpy = vi.spyOn(window, 'getComputedStyle')

    document.body.append(hiddenDialog, inlineHiddenMenu, zeroRectDialog)
    try {
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(ctrl.getSnapshot().maximizedPanelId).toBeNull()
      expect(computedStyleSpy).not.toHaveBeenCalled()
    } finally {
      hiddenDialog.remove()
      inlineHiddenMenu.remove()
      zeroRectDialog.remove()
      docRectSpy.mockRestore()
      computedStyleSpy.mockRestore()
    }
  })

  it('wires useKumi().density and density prop override on both declarative and controller PanelGroups', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'p1',
        activeItemId: 'i1',
        items: [{ id: 'i1', title: 'Alpha' }]
      }
    })

    const { rerender } = render(
      <KumiProvider density="compact">
        <PanelGroup data-testid="decl-group" orientation="horizontal">
          <Panel id="a">
            <div>A</div>
          </Panel>
          <PanelHandle />
          <Panel id="b">
            <div>B</div>
          </Panel>
        </PanelGroup>
        <PanelGroup
          data-testid="ctrl-group"
          controller={ctrl}
          renderContent={({ item }) => <div>{item.title}</div>}
        />
      </KumiProvider>
    )

    expect(screen.getByTestId('decl-group').getAttribute('data-kumi-density')).toBe('compact')
    expect(screen.getByTestId('ctrl-group').getAttribute('data-kumi-density')).toBe('compact')

    // Explicit density prop overrides KumiProvider, and unstyled omits data-kumi-density
    rerender(
      <KumiProvider density="compact">
        <PanelGroup data-testid="decl-group" orientation="horizontal" density="comfortable">
          <Panel id="a">
            <div>A</div>
          </Panel>
          <PanelHandle />
          <Panel id="b">
            <div>B</div>
          </Panel>
        </PanelGroup>
        <PanelGroup
          data-testid="ctrl-group"
          controller={ctrl}
          unstyled
          density="compact"
          renderContent={({ item }) => <div>{item.title}</div>}
        />
      </KumiProvider>
    )

    expect(screen.getByTestId('decl-group').getAttribute('data-kumi-density')).toBe('comfortable')
    expect(screen.getByTestId('ctrl-group').hasAttribute('data-kumi-density')).toBe(false)
  })

  it('supports Delete/Backspace to close closable grouped tabs and Shift+F10/ContextMenu to open tab context menu', async () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'p1',
        activeItemId: 'i2',
        items: [
          { id: 'i1', title: 'Pinned', closable: false },
          { id: 'i2', title: 'Draft', closable: true },
          { id: 'i3', title: 'Notes', closable: true }
        ]
      }
    })

    render(
      <KumiProvider>
        <PanelGroup
          controller={ctrl}
          headerMode="always"
          renderContent={({ item }) => <div>{item.title}</div>}
        />
      </KumiProvider>
    )

    const pinnedTab = screen.getByRole('tab', { name: 'Pinned' })
    const draftTab = screen.getByRole('tab', { name: 'Draft' })
    const notesTab = screen.getByRole('tab', { name: 'Notes' })

    // Shift+F10 opens context menu targeting the focused tab ('Draft')
    fireEvent.keyDown(draftTab, { key: 'F10', shiftKey: true })
    expect(await screen.findByRole('menuitem', { name: 'Close Draft' })).toBeTruthy()
    fireEvent.keyDown(document.activeElement ?? window, { key: 'Escape' })

    // ContextMenu key opens context menu targeting 'Notes'
    fireEvent.keyDown(notesTab, { key: 'ContextMenu' })
    expect(await screen.findByRole('menuitem', { name: 'Close Notes' })).toBeTruthy()
    fireEvent.keyDown(document.activeElement ?? window, { key: 'Escape' })

    // Non-closable tab ignores Delete and Backspace
    fireEvent.keyDown(pinnedTab, { key: 'Delete' })
    fireEvent.keyDown(pinnedTab, { key: 'Backspace' })
    expect(screen.getAllByRole('tab')).toHaveLength(3)

    // Delete closes closable 'Draft' tab
    fireEvent.keyDown(draftTab, { key: 'Delete' })
    expect(screen.queryByRole('tab', { name: 'Draft' })).toBeNull()
    expect(screen.getAllByRole('tab')).toHaveLength(2)

    // Backspace closes remaining closable 'Notes' tab
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Notes' }), { key: 'Backspace' })
    expect(collectLeaves(ctrl.getSnapshot().root)[0]?.items.map((item) => item.id)).toEqual(['i1'])
  })

  it('retains aria-busy and visually-hidden role="status" loading announcement even when loadingOverlay={false}', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'p1',
        activeItemId: 'i1',
        items: [{ id: 'i1', title: 'Report', status: 'loading' }]
      }
    })

    const { container } = render(
      <PanelGroup
        controller={ctrl}
        loadingOverlay={false}
        renderContent={({ item }) => <div>{item.title}</div>}
      />
    )

    const body = container.querySelector('[data-slot="panel-body"]')
    const overlay = container.querySelector('[data-slot="panel-loading"]')
    const status = container.querySelector('[role="status"][aria-live="polite"]')

    expect(body?.getAttribute('aria-busy')).toBe('true')
    expect(overlay).toBeNull()
    expect(status?.className).toContain('kumi-sr-only')
    expect(status?.textContent).toBe('Loading')
  })

  it('caches drag-start rect/RTL and batches rapid pointermove resize updates via requestAnimationFrame with pointerup flush', () => {
    const onSizesChange = vi.fn()
    const rafQueue: FrameRequestCallback[] = []
    let nextRafId = 1
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb)
      return nextRafId++
    })
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    try {
      render(
        <PanelGroup
          data-testid="raf-group"
          orientation="horizontal"
          defaultSizes={[50, 50]}
          onSizesChange={onSizesChange}
        >
          <Panel id="p1" minSize="10%">
            <div>One</div>
          </Panel>
          <PanelHandle data-testid="raf-handle" />
          <Panel id="p2" minSize="10%">
            <div>Two</div>
          </Panel>
        </PanelGroup>
      )

      const root = screen.getByTestId('raf-group')
      const handle = screen.getByTestId('raf-handle')
      const rectSpy = vi.fn(
        () =>
          ({
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            width: 1000,
            height: 400,
            right: 1000,
            bottom: 400,
            toJSON: () => ({})
          }) as DOMRect // Why: mock DOMRect for deterministic drag-start rect measurement.
      )
      Object.defineProperty(root, 'getBoundingClientRect', {
        configurable: true,
        value: rectSpy
      })
      const computedSpy = vi.spyOn(window, 'getComputedStyle')

      rectSpy.mockClear()
      computedSpy.mockClear()

      fireEvent.pointerDown(handle, { pointerId: 9, button: 0, clientX: 500, clientY: 100 })
      expect(rectSpy).toHaveBeenCalledTimes(1)
      expect(computedSpy).toHaveBeenCalledTimes(1)

      // Burst of 4 pointermove events in the same animation frame: zero layout reads, coalesced via rAF
      fireEvent.pointerMove(handle, { pointerId: 9, clientX: 550, clientY: 100 })
      fireEvent.pointerMove(handle, { pointerId: 9, clientX: 600, clientY: 100 })
      fireEvent.pointerMove(handle, { pointerId: 9, clientX: 650, clientY: 100 })
      fireEvent.pointerMove(handle, { pointerId: 9, clientX: 700, clientY: 100 })

      expect(rectSpy).toHaveBeenCalledTimes(1)
      expect(computedSpy).toHaveBeenCalledTimes(1)
      expect(onSizesChange).toHaveBeenCalledTimes(1)
      expect(handle.getAttribute('aria-valuenow')).toBe('55')

      // pointerup flushes the pending final position (70%) immediately
      fireEvent.pointerUp(handle, { pointerId: 9, clientX: 700, clientY: 100 })
      expect(cancelRafSpy).toHaveBeenCalled()
      expect(onSizesChange).toHaveBeenCalledTimes(2)
      expect(handle.getAttribute('aria-valuenow')).toBe('70')
    } finally {
      rafSpy.mockRestore()
      cancelRafSpy.mockRestore()
    }
  })
})
