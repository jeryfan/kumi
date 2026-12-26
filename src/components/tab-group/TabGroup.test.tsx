// Integration and accessibility tests for TabGroup (Phases 1–2): modes, standalone scope, unstyled slots, RTL, rename, keepAlive, loadingOverlay, 3-way menus across 4 portal scopes, overflow search, close lock, shortcuts, and onEmpty.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef, useRef, useState, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { useTabGroupInternal } from './context.js'
import { createTabController } from './controller.js'
import { createTabRegistry } from './registry.js'
import { useTabShortcuts } from './shortcuts.js'
import { TabGroup } from './TabGroup.js'
import type { TabGroupClassNames, TabItem, TabMenuResult } from './types.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

interface FileMap {
  doc: { readonly name: string }
}

function createSampleItems(): TabItem<{ readonly path: string }>[] {
  return [
    { id: 'a', title: 'Alpha', subtitle: '/a.ts', params: { path: '/a.ts' }, renameable: true },
    { id: 'b', title: 'Beta', subtitle: '/b.ts', params: { path: '/b.ts' }, preview: true },
    { id: 'c', title: 'Gamma', subtitle: '/c.ts', params: { path: '/c.ts' } }
  ]
}

function StatefulPanel({ label }: { readonly label: string }): ReactNode {
  const [text, setText] = useState('')
  return (
    <div>
      <span>{label}</span>
      <input
        aria-label={`Input ${label}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </div>
  )
}

function ShortcutsHarness({
  controller,
  scoped
}: {
  readonly controller: ReturnType<typeof createTabController>
  readonly scoped?: boolean
}): ReactNode {
  const scopeRef = useRef<HTMLDivElement | null>(null)
  useTabShortcuts({ controller, scopeRef: scoped ? scopeRef : undefined })
  return (
    <div>
      <button type="button" data-testid="outside-btn">
        Outside
      </button>
      <div ref={scopeRef} data-testid="shortcut-scope">
        <input aria-label="Editor input" />
        <TabGroup controller={controller} renderContent={(tab) => <div>{tab.title}</div>} />
      </div>
    </div>
  )
}

describe('TabGroup core rendering & modes', () => {
  it('renders standalone without KumiProvider, sets data-kumi-scope, and forwards ref and rest attributes', () => {
    const ref = createRef<HTMLDivElement>()
    render(
      <TabGroup
        ref={ref}
        data-testid="standalone-group"
        items={createSampleItems()}
        defaultActiveId="a"
        renderContent={(tab) => <div>Content {tab.title}</div>}
      />
    )

    const root = screen.getByTestId('standalone-group')
    expect(ref.current).toBe(root)
    expect(root.hasAttribute('data-kumi-scope')).toBe(true)
    expect(root.querySelector('[data-slot="bar"]')?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(root.querySelector('[data-slot="viewport"]')?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(screen.getByText('Content Alpha')).toBeTruthy()
  })

  it('supports declarative controlled & uncontrolled switching, 5-segment layout, spacer double-click, and barVisibility', () => {
    const onNewTab = vi.fn()
    const { container, rerender } = render(
      <TabGroup
        items={createSampleItems()}
        defaultActiveId="a"
        variant="chrome"
        size="lg"
        windowDragRegion
        leading={<span data-testid="lead">Lead</span>}
        inlineTrailing={<button type="button">+</button>}
        trailing={<span data-testid="trail">Trail</span>}
        onNewTab={onNewTab}
        renderContent={(tab) => <div>Body {tab.title}</div>}
      />
    )

    const root = container.querySelector('[data-slot="root"]')
    expect(root?.getAttribute('data-variant')).toBe('chrome')
    const bar = container.querySelector('[data-slot="bar"]')
    expect(bar?.getAttribute('data-variant')).toBe('chrome')
    expect(bar?.getAttribute('data-size')).toBe('lg')
    expect(bar?.hasAttribute('data-window-drag-region')).toBe(true)
    expect(screen.getByTestId('lead')).toBeTruthy()
    expect(screen.getByTestId('trail')).toBeTruthy()

    const spacer = container.querySelector('[data-slot="spacer"]')
    expect(spacer).not.toBeNull()
    if (spacer) fireEvent.doubleClick(spacer)
    expect(onNewTab).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('tab', { name: /Beta/ }))
    expect(screen.getByText('Body Beta')).toBeTruthy()

    // barVisibility="multiple" hides bar when only 1 tab exists.
    rerender(
      <TabGroup
        items={[{ id: 'only', title: 'Only' }]}
        barVisibility="multiple"
        renderContent={(tab) => <div>Body {tab.title}</div>}
      />
    )
    expect(container.querySelector('[data-slot="bar"]')).toBeNull()
    expect(screen.getByText('Body Only')).toBeTruthy()

    // barVisibility="non-empty" shows bar for 1 tab and hides for 0 tabs.
    rerender(<TabGroup items={[{ id: 'only', title: 'Only' }]} barVisibility="non-empty" />)
    expect(container.querySelector('[data-slot="bar"]')).not.toBeNull()
    rerender(<TabGroup items={[]} barVisibility="non-empty" emptyState={<span>No tabs</span>} />)
    expect(container.querySelector('[data-slot="bar"]')).toBeNull()
    expect(screen.getByText('No tabs')).toBeTruthy()
  })

  it('supports controller mode and detached compound TabGroup.Root + Bar + Viewport with typed registry', () => {
    const registry = createTabRegistry<FileMap>().register('doc', {
      title: (p) => p.name,
      render: ({ tab, actions }) => (
        <div>
          <span>Doc:{tab.params.name}</span>
          <button type="button" onClick={() => actions.setDirty(true)}>
            Mark Dirty
          </button>
        </div>
      )
    })
    const controller = createTabController({ registry })
    controller.open({ type: 'doc', params: { name: 'README.md' } })
    controller.open({ type: 'doc', params: { name: 'CHANGELOG.md' } })

    const { container } = render(
      <TabGroup.Root controller={controller}>
        <header data-testid="titlebar">
          <TabGroup.Bar variant="underline" windowDragRegion />
        </header>
        <main data-testid="main-area">
          <TabGroup.Viewport emptyState={<span>Empty Workbench</span>} />
        </main>
      </TabGroup.Root>
    )

    const bar = container.querySelector('[data-testid="titlebar"] [data-slot="bar"]')
    const viewport = container.querySelector('[data-testid="main-area"] [data-slot="viewport"]')
    expect(bar?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(viewport?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(screen.getByText('Doc:CHANGELOG.md')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Mark Dirty' }))
    expect(controller.getSnapshot().tabs[1]?.dirty).toBe(true)

    fireEvent.click(screen.getByRole('tab', { name: /README\.md/ }))
    expect(screen.getByText('Doc:README.md')).toBeTruthy()
  })

  it('throws an explicit error when TabGroup.Bar is mounted outside TabGroup.Root', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => render(<TabGroup.Bar />)).toThrow(/TabGroup\.Root/)
    spy.mockRestore()
  })

  it('supports unstyled mode and applies all 10 TabGroupSlot classNames without leaking .kumi-* classes', () => {
    const slots: TabGroupClassNames = {
      root: 'slot-root',
      bar: 'slot-bar',
      list: 'slot-list',
      tab: 'slot-tab',
      tabStatus: 'slot-tab-status',
      tabClose: 'slot-tab-close',
      viewport: 'slot-viewport',
      panel: 'slot-panel',
      panelLoading: 'slot-panel-loading',
      empty: 'slot-empty'
    }

    const { container, rerender } = render(
      <TabGroup
        unstyled
        classNames={slots}
        loadingOverlay
        onClose={vi.fn()}
        items={[{ id: 't1', title: 'Loading Tab', status: 'loading' }]}
        renderContent={() => <div>Inner</div>}
      />
    )

    expect(container.querySelector('[data-kumi-scope]')).toBeNull()
    expect(container.querySelector('.slot-root')).not.toBeNull()
    expect(container.querySelector('.slot-bar')).not.toBeNull()
    expect(container.querySelector('.slot-list')).not.toBeNull()
    expect(container.querySelector('.slot-tab')).not.toBeNull()
    expect(container.querySelector('.slot-tab-status')).not.toBeNull()
    expect(container.querySelector('.slot-tab-close')).not.toBeNull()
    expect(container.querySelector('.slot-viewport')).not.toBeNull()
    expect(container.querySelector('.slot-panel')).not.toBeNull()
    expect(container.querySelector('.slot-panel-loading')).not.toBeNull()

    // Ensure zero .kumi-* class names remain on any element.
    const allElements = Array.from(container.querySelectorAll('*'))
    for (const el of allElements) {
      for (const cls of Array.from(el.classList)) {
        expect(cls.startsWith('kumi-')).toBe(false)
      }
    }

    // Verify empty slot as well.
    rerender(<TabGroup unstyled classNames={slots} items={[]} emptyState={<span>Empty</span>} />)
    expect(container.querySelector('.slot-empty')).not.toBeNull()
  })

  it('triggers onEmpty strictly on >0 to 0 edge transition and never on initial empty mount', async () => {
    const onEmptyDeclarative = vi.fn()
    const { rerender } = render(<TabGroup items={[]} onEmpty={onEmptyDeclarative} />)
    expect(onEmptyDeclarative).not.toHaveBeenCalled()

    rerender(<TabGroup items={[{ id: 'a', title: 'A' }]} onEmpty={onEmptyDeclarative} />)
    expect(onEmptyDeclarative).not.toHaveBeenCalled()

    rerender(<TabGroup items={[]} onEmpty={onEmptyDeclarative} />)
    expect(onEmptyDeclarative).toHaveBeenCalledTimes(1)

    // Controller mode edge trigger check.
    const onEmptyCtrl = vi.fn()
    const ctrl = createTabController()
    render(<TabGroup controller={ctrl} onEmpty={onEmptyCtrl} />)
    expect(onEmptyCtrl).not.toHaveBeenCalled()

    act(() => {
      ctrl.open({ id: 'x', title: 'X' })
    })
    expect(onEmptyCtrl).not.toHaveBeenCalled()

    await act(async () => {
      await ctrl.close('x')
    })
    expect(onEmptyCtrl).toHaveBeenCalledTimes(1)
  })
})

describe('TabGroup WAI-ARIA, RTL keyboard, inline rename, middle-click & preview', () => {
  it('supports roving tabIndex, RTL keyboard mirroring, vertical navigation, Home/End, Delete, middle-click, and preview double-click', () => {
    const onClose = vi.fn()
    const onKeepOpen = vi.fn()

    const { rerender } = render(
      <KumiProvider dir="rtl" density="compact">
        <TabGroup
          items={[
            { id: 'a', title: 'Alpha', preview: true },
            { id: 'b', title: 'Beta', disabled: true },
            { id: 'c', title: 'Gamma' },
            { id: 'd', title: 'Delta', closable: false }
          ]}
          defaultActiveId="a"
          onClose={onClose}
          onKeepOpen={onKeepOpen}
        />
      </KumiProvider>
    )

    const tabA = screen.getByRole('tab', { name: 'Alpha' })
    const tabC = screen.getByRole('tab', { name: 'Gamma' })
    const tabD = screen.getByRole('tab', { name: 'Delta' })

    expect(tabA.tabIndex).toBe(0)
    expect(tabC.tabIndex).toBe(-1)
    expect(tabA.closest('[data-slot="bar"]')?.getAttribute('data-kumi-density')).toBe('compact')
    expect(tabA.closest('[data-slot="bar"]')?.hasAttribute('data-density')).toBe(false)

    // In RTL, ArrowLeft moves forward (skipping disabled Beta -> Gamma).
    tabA.focus()
    fireEvent.keyDown(tabA, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(tabC)
    expect(tabC.getAttribute('aria-selected')).toBe('true')

    // In RTL, ArrowRight moves backward (Gamma -> Alpha).
    fireEvent.keyDown(tabC, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(tabA)

    // End jumps to last enabled tab (Delta); Delete skips closable: false.
    fireEvent.keyDown(tabA, { key: 'End' })
    expect(document.activeElement).toBe(tabD)
    fireEvent.keyDown(tabD, { key: 'Delete' })
    expect(onClose).not.toHaveBeenCalled()

    // Home jumps to Alpha; double-click promotes preview via onKeepOpen.
    fireEvent.keyDown(tabD, { key: 'Home' })
    expect(document.activeElement).toBe(tabA)
    fireEvent.doubleClick(tabA)
    expect(onKeepOpen).toHaveBeenCalledWith('a')

    // Middle-click on Gamma closes it.
    fireEvent(tabC, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
    expect(onClose).toHaveBeenCalledWith('c')

    // Vertical orientation uses ArrowDown/ArrowUp.
    rerender(
      <TabGroup
        orientation="vertical"
        items={[
          { id: 'a', title: 'Alpha' },
          { id: 'c', title: 'Gamma' }
        ]}
        defaultActiveId="a"
      />
    )
    const list = screen.getByRole('tablist')
    expect(list.getAttribute('aria-orientation')).toBe('vertical')
    const vTabA = screen.getByRole('tab', { name: 'Alpha' })
    const vTabC = screen.getByRole('tab', { name: 'Gamma' })
    vTabA.focus()
    fireEvent.keyDown(vTabA, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(vTabC)
  })

  it('supports inline rename on double-click with Enter commit, Escape cancel, blur commit, and Delete key isolation', () => {
    const onRename = vi.fn()
    const onClose = vi.fn()
    render(
      <TabGroup
        items={[{ id: 'r1', title: 'Original', renameable: true }]}
        defaultActiveId="r1"
        onRename={onRename}
        onClose={onClose}
      />
    )

    const tab = screen.getByRole('tab', { name: 'Original' })
    fireEvent.doubleClick(tab)

    const input = screen.getByLabelText('Rename') as HTMLInputElement
    expect(input.value).toBe('Original')

    // Pressing Delete inside rename input MUST NOT close the tab.
    fireEvent.keyDown(input, { key: 'Delete' })
    expect(onClose).not.toHaveBeenCalled()

    // Escape cancels rename without invoking onRename.
    fireEvent.change(input, { target: { value: 'Discarded' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onRename).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Rename')).toBeNull()

    // Enter commits trimmed title.
    fireEvent.doubleClick(screen.getByRole('tab', { name: 'Original' }))
    const input2 = screen.getByLabelText('Rename')
    fireEvent.change(input2, { target: { value: '  Renamed  ' } })
    fireEvent.keyDown(input2, { key: 'Enter' })
    expect(onRename).toHaveBeenCalledWith('r1', 'Renamed')

    // Blur commits rename.
    fireEvent.doubleClick(screen.getByRole('tab', { name: 'Original' }))
    const input3 = screen.getByLabelText('Rename')
    fireEvent.change(input3, { target: { value: 'Blurred Title' } })
    fireEvent.blur(input3)
    expect(onRename).toHaveBeenCalledWith('r1', 'Blurred Title')
  })
})

describe('TabGroup keepAlive & two-layer loading', () => {
  it('keeps background keepAlive panels mounted with native hidden + inert and preserves internal state', () => {
    const controller = createTabController({
      initialTabs: [
        { id: 'one', title: 'One' },
        { id: 'two', title: 'Two' }
      ],
      initialActiveId: 'one'
    })

    const { container } = render(
      <TabGroup
        controller={controller}
        keepAlive
        renderContent={(tab) => <StatefulPanel label={tab.title} />}
      />
    )

    const inputOne = screen.getByLabelText('Input One') as HTMLInputElement
    fireEvent.change(inputOne, { target: { value: 'draft-text' } })
    expect(inputOne.value).toBe('draft-text')

    fireEvent.click(screen.getByRole('tab', { name: 'Two' }))
    const panelOne = container.querySelector('[data-slot="panel"][data-tab-id="one"]')
    const panelTwo = container.querySelector('[data-slot="panel"][data-tab-id="two"]')

    expect(panelOne).not.toBeNull()
    expect(panelOne?.hasAttribute('hidden')).toBe(true)
    expect(panelOne?.hasAttribute('inert')).toBe(true)
    expect(panelTwo?.hasAttribute('hidden')).toBe(false)
    expect(panelTwo?.hasAttribute('inert')).toBe(false)

    // Switch back: internal state preserved!
    fireEvent.click(screen.getByRole('tab', { name: 'One' }))
    expect((screen.getByLabelText('Input One') as HTMLInputElement).value).toBe('draft-text')
  })

  it('defaults loadingOverlay to false (even with renderLoading), sets aria-busy only on loading tabpanel, and uses sibling inert when loadingOverlay is explicitly true', () => {
    const { container, rerender } = render(
      <TabGroup
        items={[
          { id: 'load', title: 'Loading Tab', status: 'loading' },
          { id: 'run', title: 'Running Tab', status: 'running' }
        ]}
        activeId="load"
        renderLoading={() => <div data-testid="custom-overlay">Custom Loading</div>}
        renderContent={(tab) => <button type="button">Action {tab.title}</button>}
      />
    )

    // Default loadingOverlay is FALSE: passing renderLoading must NOT implicitly turn overlay on!
    expect(screen.queryByTestId('custom-overlay')).toBeNull()
    expect(container.querySelector('[data-slot="panelLoading"]')).toBeNull()

    // aria-busy="true" ONLY on loading tabpanel, NEVER on tablist.
    const tablist = screen.getByRole('tablist')
    expect(tablist.getAttribute('aria-busy')).toBeNull()
    const panel = screen.getByRole('tabpanel')
    expect(panel.getAttribute('aria-busy')).toBe('true')
    expect(container.querySelector('[data-slot="tabStatus"][data-status="loading"]')).not.toBeNull()

    // status="running" NEVER sets aria-busy and NEVER triggers overlay even when loadingOverlay=true.
    rerender(
      <TabGroup
        items={[
          { id: 'load', title: 'Loading Tab', status: 'loading' },
          { id: 'run', title: 'Running Tab', status: 'running' }
        ]}
        activeId="run"
        loadingOverlay
        renderLoading={() => <div data-testid="custom-overlay">Custom Loading</div>}
        renderContent={(tab) => <button type="button">Action {tab.title}</button>}
      />
    )
    expect(screen.getByRole('tabpanel').getAttribute('aria-busy')).toBeNull()
    expect(screen.queryByTestId('custom-overlay')).toBeNull()

    // Explicit loadingOverlay=true on loading tab: content stays mounted inside inert wrapper, overlay is sibling.
    rerender(
      <TabGroup
        items={[{ id: 'load', title: 'Loading Tab', status: 'loading', loadingOverlay: true }]}
        activeId="load"
        renderLoading={() => <button type="button">Cancel Load</button>}
        renderContent={() => <button type="button">Underlying Control</button>}
      />
    )
    const contentWrapper = container.querySelector('[data-slot="panel-content"]')
    const overlay = container.querySelector('[data-slot="panelLoading"]')
    const liveStatus = container.querySelector('[role="status"][aria-live="polite"]')
    expect(contentWrapper?.hasAttribute('inert')).toBe(true)
    expect(screen.getByText('Underlying Control')).toBeTruthy()
    expect(overlay).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Cancel Load' })).toBeTruthy()
    expect(liveStatus?.textContent).toBe('Loading...')
  })
})

describe('TabGroup 3-way menus, 4 portal scopes, overflow search, pointer close lock & shortcuts', () => {
  it('merges built-in and custom getMenuItems (before/after/replace/submenu) and respects contextMenu=false, actionsButton, Shift+F10, and viewport right-click pass-through', async () => {
    const onCustom = vi.fn()
    const controller = createTabController({
      initialTabs: [
        { id: 't1', title: 'First', preview: true, renameable: true },
        { id: 't2', title: 'Second' }
      ],
      initialActiveId: 't1'
    })

    const getMenuItems = (): TabMenuResult => ({
      placement: 'before',
      items: [
        { id: 'custom-1', label: 'Copy Path', shortcut: '⌘C', onSelect: onCustom },
        {
          type: 'submenu',
          id: 'sub-1',
          label: 'More Tools',
          items: [{ id: 'sub-item', label: 'Inspect', onSelect: vi.fn() }]
        }
      ]
    })

    const { rerender } = render(
      <KumiProvider>
        <TabGroup
          controller={controller}
          getMenuItems={getMenuItems}
          renderContent={(tab) => <div data-testid="viewport-body">Body {tab.title}</div>}
        />
      </KumiProvider>
    )

    // Right-click inside TabViewport MUST NEVER be intercepted.
    const viewportBody = screen.getByTestId('viewport-body')
    const vpEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    expect(viewportBody.dispatchEvent(vpEvent)).toBe(true)
    expect(vpEvent.defaultPrevented).toBe(false)

    // Right-click on tab opens merged menu.
    fireEvent.contextMenu(screen.getByRole('tab', { name: 'First' }))
    const copyPath = await screen.findByText('Copy Path')
    expect(screen.getByText('Keep Open')).toBeTruthy()
    expect(screen.getByText('Pin Tab')).toBeTruthy()
    expect(screen.getByText('More Tools')).toBeTruthy()
    fireEvent.click(copyPath)
    expect(onCustom).toHaveBeenCalledTimes(1)

    // contextMenu={false}: native contextmenu on tab passes through, actionsButton="auto" shows ⋯, and Shift+F10 opens menu!
    rerender(
      <KumiProvider>
        <TabGroup
          controller={controller}
          contextMenu={false}
          actionsButton="auto"
          getMenuItems={getMenuItems}
          renderContent={(tab) => <div>Body {tab.title}</div>}
        />
      </KumiProvider>
    )

    const tabEl = screen.getByRole('tab', { name: 'First' })
    const tabNativeEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    expect(tabEl.dispatchEvent(tabNativeEvent)).toBe(true)
    expect(tabNativeEvent.defaultPrevented).toBe(false)

    // Trailing ⋯ button is auto-visible when contextMenu={false}.
    const actionsBtn = screen.getByRole('button', { name: 'Tab Actions' })
    fireEvent.click(actionsBtn)
    const pinItem = await screen.findByText('Pin Tab')
    fireEvent.click(pinItem)
    expect(controller.getSnapshot().tabs[0]?.pinned).toBe(true)

    // Shift+F10 on focused tab opens action menu even with contextMenu={false}.
    const focusedTab = screen.getByRole('tab', { name: 'First' })
    focusedTab.focus()
    fireEvent.keyDown(focusedTab, { key: 'F10', shiftKey: true })
    expect(await screen.findByText('Unpin Tab')).toBeTruthy()
  })

  it('renders action menus cleanly across all 4 portal scopes (root Provider, nested dark Provider, portalContainer=null, no Provider)', async () => {
    const items: TabItem[] = [{ id: 'a', title: 'Scope Tab' }]

    // 1. Root KumiProvider
    const r1 = render(
      <KumiProvider>
        <TabGroup items={items} actionsButton="always" onPinChange={vi.fn()} />
      </KumiProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Tab Actions' }))
    const menu1 = await screen.findByText('Pin Tab')
    expect(menu1).toBeTruthy()
    const popup1 = r1.container.querySelector('[data-kumi-portal-host] [role="menu"]')
    expect(popup1).not.toBeNull()
    expect(popup1?.closest('[data-kumi-scope]')).not.toBeNull()
    cleanup()

    // 2. Nested dark KumiProvider
    const r2 = render(
      <KumiProvider>
        <KumiProvider data-theme="dark">
          <TabGroup items={items} actionsButton="always" onPinChange={vi.fn()} />
        </KumiProvider>
      </KumiProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Tab Actions' }))
    const pinItem2 = await screen.findByText('Pin Tab')
    expect(pinItem2.closest('[data-theme="dark"]')).not.toBeNull()
    expect(pinItem2.closest('[data-kumi-portal-host]')).not.toBeNull()
    expect(
      r2.container.querySelector('[data-theme="dark"] [data-kumi-portal-host]')?.contains(pinItem2)
    ).toBe(true)
    cleanup()

    // 3. KumiProvider with portalContainer={null}
    render(
      <KumiProvider portalContainer={null}>
        <TabGroup items={items} actionsButton="always" onPinChange={vi.fn()} />
      </KumiProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Tab Actions' }))
    const pinItem3 = await screen.findByText('Pin Tab')
    expect(document.body.contains(pinItem3)).toBe(true)
    expect(pinItem3.closest('[data-kumi-scope]')).not.toBeNull()
    cleanup()

    // 4. Standalone without KumiProvider
    render(<TabGroup items={items} actionsButton="always" onPinChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tab Actions' }))
    const pinItem4 = await screen.findByText('Pin Tab')
    expect(document.body.contains(pinItem4)).toBe(true)
    expect(pinItem4.closest('[data-kumi-scope]')).not.toBeNull()
  })

  it('auto-shows actionsButton on coarse pointer devices via matchMedia', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(pointer: coarse)',
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn()
        }) as unknown as MediaQueryList // Why: minimal MediaQueryList stub for jsdom coarse pointer simulation.
    )

    render(<TabGroup items={[{ id: 't1', title: 'Touch Tab' }]} actionsButton="auto" />)
    expect(screen.getByRole('button', { name: 'Tab Actions' })).toBeTruthy()
  })

  it('supports overflow dropdown live search, activation, direct close, and hover preview via PortalAdapter', async () => {
    const controller = createTabController({
      initialTabs: [
        { id: 't1', title: 'Alpha File', subtitle: 'src/a.ts' },
        { id: 't2', title: 'Beta File', subtitle: 'src/b.ts', status: 'error' },
        { id: 't3', title: 'Gamma File', subtitle: 'src/c.ts' }
      ],
      initialActiveId: 't1'
    })

    // Simulate horizontal overflow on HTMLDivElement scrollWidth/clientWidth.
    const scrollWidthSpy = vi
      .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.getAttribute('role') === 'tablist' ? 600 : 100
      })
    const clientWidthSpy = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.getAttribute('role') === 'tablist' ? 200 : 100
      })

    render(
      <KumiProvider>
        <TabGroup
          controller={controller}
          renderHoverPreview={(tab) => <div data-testid="preview-card">Preview: {tab.title}</div>}
        />
      </KumiProvider>
    )

    // Hover preview renders inside PortalAdapter after hover delay.
    const alphaTab = screen.getByRole('tab', { name: /Alpha File/ })
    fireEvent.mouseEnter(alphaTab)
    expect(screen.queryByTestId('preview-card')).toBeNull()
    const hoverCard = await waitFor(() => screen.getByTestId('preview-card'))
    expect(hoverCard.textContent).toBe('Preview: Alpha File')
    const tooltipEl = hoverCard.closest('[role="tooltip"]')
    expect(tooltipEl?.id).toBeTruthy()
    expect(alphaTab.getAttribute('aria-describedby')).toBe(tooltipEl?.id)
    fireEvent.mouseLeave(alphaTab)
    expect(screen.queryByTestId('preview-card')).toBeNull()
    expect(alphaTab.getAttribute('aria-describedby')).toBeNull()

    // Focus opens hover preview immediately (0ms), Escape closes it, and blur closes it.
    fireEvent.focus(alphaTab)
    expect(screen.getByTestId('preview-card').textContent).toBe('Preview: Alpha File')
    fireEvent.keyDown(alphaTab, { key: 'Escape' })
    expect(screen.queryByTestId('preview-card')).toBeNull()

    fireEvent.focus(alphaTab)
    expect(screen.getByTestId('preview-card').textContent).toBe('Preview: Alpha File')
    fireEvent.blur(alphaTab)
    expect(screen.queryByTestId('preview-card')).toBeNull()

    // Overflow popover dialog appears and supports listbox search + close + activate.
    const overflowBtn = screen.getByRole('button', { name: 'All Tabs' })
    fireEvent.click(overflowBtn)

    const searchInput = await screen.findByPlaceholderText('Filter tabs...')
    expect(screen.getByRole('dialog', { name: 'All Tabs' })).toBeTruthy()
    expect(screen.getByRole('listbox', { name: 'All Tabs' })).toBeTruthy()
    fireEvent.change(searchInput, { target: { value: 'zzz' } })
    expect(screen.getByText('No matching tabs')).toBeTruthy()

    fireEvent.change(searchInput, { target: { value: 'Beta' } })
    const overflowCloseBtns = screen.getAllByRole('button', { name: 'Close Beta File' })
    // Last one is inside overflow menu popup.
    const menuCloseBtn = overflowCloseBtns[overflowCloseBtns.length - 1]
    expect(menuCloseBtn).toBeDefined()
    if (menuCloseBtn) fireEvent.click(menuCloseBtn)
    await waitFor(() => {
      expect(controller.getSnapshot().tabs.some((t) => t.id === 't2')).toBe(false)
    })

    fireEvent.change(searchInput, { target: { value: 'Gamma' } })
    const selectGamma = screen.getByRole('option', { name: /^Gamma File/ })
    fireEvent.click(selectGamma)
    expect(controller.getSnapshot().activeId).toBe('t3')

    scrollWidthSpy.mockRestore()
    clientWidthSpy.mockRestore()
  })

  it('locks normal tab width on consecutive pointer close clicks and releases on pointer leave', async () => {
    const controller = createTabController({
      initialTabs: [
        { id: 't1', title: 'One' },
        { id: 't2', title: 'Two' },
        { id: 't3', title: 'Three' }
      ],
      initialActiveId: 't1'
    })

    const { container } = render(<TabGroup controller={controller} overflowMode="shrink" />)
    const tab1 = screen.getByRole('tab', { name: 'One' })
    vi.spyOn(tab1, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 150, 36))

    const closeBtn1 = screen.getByRole('button', { name: 'Close One' })
    fireEvent.click(closeBtn1, { detail: 1 })

    await waitFor(() => {
      expect(controller.getSnapshot().tabs).toHaveLength(2)
    })

    const bar = container.querySelector('[data-slot="bar"]')
    const tab2 = screen.getByRole('tab', { name: 'Two' })
    const tab2Wrap = tab2.closest('[data-slot="tab"]')
    expect(bar?.hasAttribute('data-close-locked')).toBe(true)
    expect(tab2Wrap instanceof HTMLElement ? tab2Wrap.style.width : '').toBe('150px')

    // Leaving tab bar releases lock immediately.
    if (bar) fireEvent.pointerLeave(bar)
    expect(bar?.hasAttribute('data-close-locked')).toBe(false)
    expect(tab2Wrap instanceof HTMLElement ? tab2Wrap.style.width : '').toBe('')
  })

  it('handles useTabShortcuts (Cmd/Ctrl+W, Shift+T, 1..9, Ctrl+Tab) respecting container scope and ignoring editable inputs', async () => {
    const controller = createTabController({
      initialTabs: [
        { id: 't1', title: 'Tab 1' },
        { id: 't2', title: 'Tab 2' },
        { id: 't3', title: 'Tab 3' }
      ],
      initialActiveId: 't1'
    })

    render(<ShortcutsHarness controller={controller} scoped />)
    const scope = screen.getByTestId('shortcut-scope')
    const outside = screen.getByTestId('outside-btn')
    const editorInput = screen.getByLabelText('Editor input')

    // Outside scope is ignored.
    fireEvent.keyDown(outside, { key: '2', ctrlKey: true })
    expect(controller.getSnapshot().activeId).toBe('t1')

    // Inside editable input is ignored.
    fireEvent.keyDown(editorInput, { key: 'w', ctrlKey: true })
    expect(controller.getSnapshot().tabs).toHaveLength(3)

    // Ctrl+2 jumps to 2nd tab, Ctrl+9 jumps to last tab.
    fireEvent.keyDown(scope, { key: '2', ctrlKey: true })
    expect(controller.getSnapshot().activeId).toBe('t2')

    fireEvent.keyDown(scope, { key: '9', ctrlKey: true })
    expect(controller.getSnapshot().activeId).toBe('t3')

    // Ctrl+Tab cycles forward (wraps t3 -> t1), Ctrl+Shift+Tab cycles backward (t1 -> t3).
    fireEvent.keyDown(scope, { key: 'Tab', ctrlKey: true })
    expect(controller.getSnapshot().activeId).toBe('t1')
    fireEvent.keyDown(scope, { key: 'Tab', ctrlKey: true, shiftKey: true })
    expect(controller.getSnapshot().activeId).toBe('t3')

    // Ctrl+W closes active tab (t3), Ctrl+Shift+T reopens it.
    fireEvent.keyDown(scope, { key: 'w', ctrlKey: true })
    await waitFor(() => {
      expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['t1', 't2'])
    })

    fireEvent.keyDown(scope, { key: 'T', ctrlKey: true, shiftKey: true })
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['t1', 't2', 't3'])
    expect(controller.getSnapshot().activeId).toBe('t3')
  })

  it('triggers inline rename from context menu, handles getMenuItems replace/after + declarative onReopenClosed, wheel scroll, pinnedCompact, function icon, and renderStatusIndicator', async () => {
    const controller = createTabController({
      initialTabs: [
        {
          id: 'p1',
          title: 'Home',
          pinned: true,
          icon: (state) => (
            <span data-testid="fn-icon">{state.active ? 'active-ic' : 'idle-ic'}</span>
          )
        },
        { id: 't1', title: 'Draft', renameable: true, status: 'error', badge: '3' }
      ],
      initialActiveId: 't1'
    })

    const { rerender } = render(
      <KumiProvider>
        <TabGroup
          controller={controller}
          pinnedCompact
          renderStatusIndicator={({ status }) =>
            status === 'error' ? <span data-testid="custom-err">!</span> : null
          }
        />
      </KumiProvider>
    )

    // pinnedCompact preserves accessible tab name and renders dynamic icon(state).
    const pinnedTab = screen.getByRole('tab', { name: 'Home' })
    expect(pinnedTab.hasAttribute('data-pinned-compact')).toBe(true)
    expect(screen.getByTestId('fn-icon').textContent).toBe('idle-ic')
    expect(screen.getByTestId('custom-err')).toBeTruthy()
    expect(screen.getByText('3')).toBeTruthy()

    // Wheel vertical-to-horizontal scroll shifts scrollLeft when overflowing.
    const tablist = screen.getByRole('tablist')
    const swSpy = vi.spyOn(tablist, 'scrollWidth', 'get').mockReturnValue(600)
    const cwSpy = vi.spyOn(tablist, 'clientWidth', 'get').mockReturnValue(200)
    fireEvent.wheel(tablist, { deltaY: 80, deltaX: 0 })
    expect(tablist.scrollLeft).toBe(80)
    swSpy.mockRestore()
    cwSpy.mockRestore()

    // Trigger Rename from right-click context menu and commit with Enter.
    fireEvent.contextMenu(screen.getByRole('tab', { name: /Draft/ }))
    const renameMenuItem = await screen.findByText('Rename')
    fireEvent.click(renameMenuItem)
    const renameInput = await screen.findByLabelText('Rename')
    fireEvent.change(renameInput, { target: { value: 'Final Doc' } })
    fireEvent.keyDown(renameInput, { key: 'Enter' })
    expect(controller.getSnapshot().tabs.find((t) => t.id === 't1')?.title).toBe('Final Doc')

    // Declarative mode: getMenuItems placement='replace' replaces built-ins; plain array appends after; onReopenClosed adds Reopen item.
    const onReopenClosed = vi.fn()
    const onOnlyCustom = vi.fn()
    rerender(
      <KumiProvider>
        <TabGroup
          items={[{ id: 'd1', title: 'Decl' }]}
          actionsButton="always"
          onReopenClosed={onReopenClosed}
          getMenuItems={() => [{ id: 'extra', label: 'Extra After', onSelect: onOnlyCustom }]}
        />
      </KumiProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Tab Actions' }))
    expect(await screen.findByText('Extra After')).toBeTruthy()
    const reopenItem = screen.getByText('Reopen Closed Tab')
    fireEvent.click(reopenItem)
    expect(onReopenClosed).toHaveBeenCalledTimes(1)

    rerender(
      <KumiProvider>
        <TabGroup
          items={[{ id: 'd1', title: 'Decl' }]}
          actionsButton="always"
          onClose={vi.fn()}
          getMenuItems={() => ({
            placement: 'replace',
            items: [{ id: 'sole', label: 'Sole Action', onSelect: onOnlyCustom }]
          })}
        />
      </KumiProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Tab Actions' }))
    expect(await screen.findByText('Sole Action')).toBeTruthy()
    expect(screen.queryByText('Close')).toBeNull()
  })

  it('hides close buttons in read-only declarative mode without onClose/onCloseMany and deduplicates concurrent closeOthers calls', async () => {
    const readOnly = render(
      <TabGroup
        items={[
          { id: 'r1', title: 'Read Only 1' },
          { id: 'r2', title: 'Read Only 2' }
        ]}
      />
    )
    expect(readOnly.container.querySelector('[data-slot="tabClose"]')).toBeNull()
    cleanup()

    let resolveConfirm: ((value: boolean) => void) | undefined
    const onBeforeClose = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveConfirm = resolve
        })
    )
    const onCloseMany = vi.fn()

    render(
      <KumiProvider>
        <TabGroup
          items={[
            { id: 'a', title: 'Alpha' },
            { id: 'b', title: 'Beta' }
          ]}
          actionsButton="always"
          onBeforeClose={onBeforeClose}
          onCloseMany={onCloseMany}
        />
      </KumiProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Tab Actions' }))
    fireEvent.click(await screen.findByText('Close Others'))

    // Trigger Close Others a second time while first onBeforeClose is still unresolved.
    fireEvent.click(screen.getByRole('button', { name: 'Tab Actions' }))
    fireEvent.click(await screen.findByText('Close Others'))

    expect(onBeforeClose).toHaveBeenCalledTimes(1)
    resolveConfirm?.(true)
    await waitFor(() => {
      expect(onCloseMany).toHaveBeenCalledWith(['b'])
    })
  })

  it('supports closeButtonVisibility modes (auto default, always, active, hover) and keeps dirty dot visible on inactive tabs in active mode', () => {
    const items = [
      { id: 't1', title: 'Active Tab' },
      { id: 't2', title: 'Inactive Clean' },
      { id: 't3', title: 'Inactive Dirty', dirty: true }
    ]

    // Default mode is "auto"
    const { container, rerender } = render(
      <TabGroup items={items} activeId="t1" onClose={vi.fn()} />
    )
    expect(
      container.querySelector('[data-slot="bar"]')?.getAttribute('data-close-visibility')
    ).toBe('auto')
    expect(screen.getByRole('button', { name: 'Close Active Tab' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Close Inactive Clean' })).toBeTruthy()

    // In "active" mode, only the active tab's close button is interactive; inactive dirty tab shows a non-interactive dirty dot.
    rerender(
      <TabGroup items={items} activeId="t1" closeButtonVisibility="active" onClose={vi.fn()} />
    )
    expect(
      container.querySelector('[data-slot="bar"]')?.getAttribute('data-close-visibility')
    ).toBe('active')
    const activeCloseBtn = screen.getByRole('button', { name: 'Close Active Tab' })
    expect(activeCloseBtn.hasAttribute('disabled')).toBe(false)

    const inactiveTab = screen.getByRole('tab', { name: 'Inactive Clean' })
    expect(inactiveTab.querySelector('[data-slot="tabClose"]')).toBeNull()
    const inactiveWrap = inactiveTab.closest('[data-slot="tab"]')
    const inactiveCloseBtn = inactiveWrap?.querySelector('[data-slot="tabClose"]')
    expect(inactiveCloseBtn?.getAttribute('aria-hidden')).toBe('true')
    expect(inactiveCloseBtn?.hasAttribute('disabled')).toBe(true)

    const dirtyTab = screen.getByRole('tab', { name: 'Inactive Dirty' })
    expect(dirtyTab.querySelector('[data-slot="dirty-dot"]')).not.toBeNull()

    // "always" and "hover" propagate data-close-visibility accurately
    rerender(
      <TabGroup items={items} activeId="t1" closeButtonVisibility="hover" onClose={vi.fn()} />
    )
    expect(
      container.querySelector('[data-slot="bar"]')?.getAttribute('data-close-visibility')
    ).toBe('hover')

    rerender(
      <TabGroup items={items} activeId="t1" closeButtonVisibility="always" onClose={vi.fn()} />
    )
    expect(
      container.querySelector('[data-slot="bar"]')?.getAttribute('data-close-visibility')
    ).toBe('always')
  })

  it('prevents closing the final remaining tab when allowCloseLast is false and hides menus when empty', async () => {
    const controller = createTabController({
      allowCloseLast: false,
      initialTabs: [
        { id: 't1', title: 'Primary' },
        { id: 't2', title: 'Secondary' }
      ]
    })

    const { container } = render(<TabGroup controller={controller} actionsButton="always" />)

    // With 2 tabs, closing t2 works normally
    expect(screen.getByRole('button', { name: 'Close Primary' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Close Secondary' })).toBeTruthy()

    await act(async () => {
      const closed = await controller.close('t2')
      expect(closed).toBe(true)
    })
    expect(controller.getSnapshot().tabs).toHaveLength(1)

    // With 1 remaining tab and allowCloseLast=false, close button disappears and Delete/close() are blocked
    expect(screen.queryByRole('button', { name: 'Close Primary' })).toBeNull()
    const soleTab = screen.getByRole('tab', { name: 'Primary' })
    fireEvent.keyDown(soleTab, { key: 'Delete' })
    await act(async () => {
      const blocked = await controller.close('t1')
      expect(blocked).toBe(false)
    })
    expect(controller.getSnapshot().tabs).toHaveLength(1)

    // When allowCloseLast is true and all tabs are closed, actionsButton renders nothing
    const closableController = createTabController({
      initialTabs: [{ id: 'only', title: 'Only Tab' }]
    })
    const emptyRender = render(<TabGroup controller={closableController} actionsButton="always" />)
    expect(emptyRender.container.querySelector('[data-slot="actions-button"]')).not.toBeNull()
    await act(async () => {
      await closableController.close('only')
    })
    expect(emptyRender.container.querySelector('[data-slot="actions-button"]')).toBeNull()
    expect(emptyRender.container.querySelector('[data-slot="trailing"]')).toBeNull()
    expect(container).toBeTruthy()
  })

  it('supports single + new-tab button and dropdown menu without split chevron', async () => {
    const onNewTab = vi.fn()
    const onCreateNote = vi.fn()

    const { container, rerender } = render(
      <TabGroup
        items={[{ id: 't1', title: 'Tab 1' }]}
        activeId="t1"
        newTabMenuItems={[{ id: 'note', label: 'New Note', onSelect: onCreateNote }]}
      />
    )

    // Single `+` button opens dropdown menu when newTabMenuItems is provided (no split chevron).
    expect(container.querySelector('[data-slot="new-tab-split"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'New Tab' }))
    const noteItem = await screen.findByRole('menuitem', { name: 'New Note' })
    fireEvent.click(noteItem)
    expect(onCreateNote).toHaveBeenCalledTimes(1)

    // Clean single `+` button calls onNewTab directly when newTabButton is true without menu items.
    rerender(
      <TabGroup
        items={[{ id: 't1', title: 'Tab 1' }]}
        activeId="t1"
        newTabButton
        onNewTab={onNewTab}
      />
    )
    expect(container.querySelector('[data-slot="new-tab-split"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'New Tab' }))
    expect(onNewTab).toHaveBeenCalledTimes(1)
  })

  it('supports custom closeIcon, per-tab dropdown menu (tabAction="menu"), tabActionIcon, and renderTabAction', async () => {
    const onClose = vi.fn()
    const onCustomDelete = vi.fn()

    const { rerender } = render(
      <KumiProvider>
        <TabGroup
          items={[{ id: 't1', title: 'Notes' }]}
          activeId="t1"
          onClose={onClose}
          closeIcon={<span data-testid="custom-close-icon">DEL</span>}
        />
      </KumiProvider>
    )

    expect(screen.getByTestId('custom-close-icon').textContent).toBe('DEL')
    fireEvent.click(screen.getByRole('button', { name: 'Close Notes' }))
    expect(onClose).toHaveBeenCalledWith('t1')

    // Per-tab dropdown menu mode renders a `⋯` (or custom tabActionIcon) button that opens the tab's menu.
    rerender(
      <KumiProvider>
        <TabGroup
          items={[
            { id: 't1', title: 'Notes' },
            { id: 't2', title: 'Archive' }
          ]}
          activeId="t1"
          onClose={onClose}
          tabAction="menu"
          tabActionIcon={<span data-testid="custom-menu-icon">...</span>}
          getMenuItems={(tab) => [
            {
              id: 'delete-item',
              label: `Delete ${tab.title}`,
              danger: true,
              onSelect: () => onCustomDelete(tab.id)
            }
          ]}
        />
      </KumiProvider>
    )

    const actionButtons = screen.getAllByRole('button', { name: 'Tab Actions' })
    expect(actionButtons).toHaveLength(2)
    expect(screen.getAllByTestId('custom-menu-icon')).toHaveLength(2)

    fireEvent.click(actionButtons[0])
    const deleteItem = await screen.findByRole('menuitem', { name: 'Delete Notes' })
    fireEvent.click(deleteItem)
    expect(onCustomDelete).toHaveBeenCalledWith('t1')

    // Full renderTabAction escape hatch
    rerender(
      <KumiProvider>
        <TabGroup
          items={[{ id: 't1', title: 'Notes' }]}
          activeId="t1"
          renderTabAction={(tab, state) => (
            <button type="button" data-testid="custom-slot">
              {tab.title}:{state.active ? 'active' : 'idle'}
            </button>
          )}
        />
      </KumiProvider>
    )
    expect(screen.getByTestId('custom-slot').textContent).toBe('Notes:active')
  })
})

describe('TabGroup — Audit P0/P1 Regressions', () => {
  it('commits inline rename once on Enter+blur without remounting tab DOM node and restores focus to tab (P0-3)', () => {
    const onRename = vi.fn()
    render(
      <TabGroup
        items={[{ id: 'r1', title: 'Alpha', renameable: true }]}
        activeId="r1"
        onRename={onRename}
      />
    )

    const tabBefore = screen.getByRole('tab', { name: 'Alpha' })
    fireEvent.doubleClick(tabBefore)

    // ContextMenuAdapter stays mounted with disabled={true}, so the tab DOM node is NOT unmounted/remounted.
    const tabDuring = screen.getByRole('tab')
    expect(tabDuring).toBe(tabBefore)

    const input = screen.getByLabelText('Rename')
    fireEvent.change(input, { target: { value: 'Beta' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    // Simulate trailing browser blur right after Enter
    fireEvent.blur(input)

    expect(onRename).toHaveBeenCalledTimes(1)
    expect(onRename).toHaveBeenCalledWith('r1', 'Beta')
    expect(document.activeElement).toBe(tabBefore)
  })

  it('attaches ResizeObserver when barVisibility="multiple" transitions from hidden to visible (P0-6)', () => {
    const observedElements: Element[] = []
    class TrackingResizeObserver {
      observe(el: Element) {
        observedElements.push(el)
      }
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', TrackingResizeObserver)

    const { rerender } = render(
      <TabGroup items={[{ id: 'a', title: 'Alpha' }]} barVisibility="multiple" />
    )
    expect(observedElements).toHaveLength(0)

    rerender(
      <TabGroup
        items={[
          { id: 'a', title: 'Alpha' },
          { id: 'b', title: 'Beta' }
        ]}
        barVisibility="multiple"
      />
    )
    const tablist = screen.getByRole('tablist')
    expect(observedElements).toContain(tablist)
  })

  it('does not intercept right-click or open an empty menu on read-only tabs without actions (P1-3)', () => {
    render(
      <KumiProvider>
        <TabGroup
          items={[
            { id: 'r1', title: 'Read Only 1' },
            { id: 'r2', title: 'Read Only 2' }
          ]}
        />
      </KumiProvider>
    )

    const tab = screen.getByRole('tab', { name: 'Read Only 1' })
    const evt = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    tab.dispatchEvent(evt)
    expect(evt.defaultPrevented).toBe(false)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('handles native non-passive wheel scrolling with RTL direction negation via DOM dir="rtl" (P1-4)', () => {
    render(
      <div dir="rtl">
        <TabGroup
          items={[
            { id: 'a', title: 'Alpha' },
            { id: 'b', title: 'Beta' }
          ]}
        />
      </div>
    )

    const tablist = screen.getByRole('tablist')
    const swSpy = vi.spyOn(tablist, 'scrollWidth', 'get').mockReturnValue(600)
    const cwSpy = vi.spyOn(tablist, 'clientWidth', 'get').mockReturnValue(200)
    tablist.scrollLeft = 0

    const wheelEvt = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      deltaY: 60,
      deltaX: 0
    })
    tablist.dispatchEvent(wheelEvt)

    expect(wheelEvt.defaultPrevented).toBe(true)
    expect(tablist.scrollLeft).toBe(-60)
    swSpy.mockRestore()
    cwSpy.mockRestore()
  })

  it('scrolls the active tab into view on mount and tab list updates (QA Defect #3)', () => {
    const scrollIntoViewMock = vi.fn()
    const origScrollIntoView = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })

    try {
      const { rerender } = render(
        <TabGroup
          items={[
            { id: 'a', title: 'Alpha' },
            { id: 'b', title: 'Beta' }
          ]}
          activeId="b"
        />
      )
      expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })

      scrollIntoViewMock.mockClear()
      rerender(
        <TabGroup
          items={[
            { id: 'a', title: 'Alpha' },
            { id: 'b', title: 'Beta' },
            { id: 'c', title: 'Gamma' }
          ]}
          activeId="c"
        />
      )
      expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView
      rafSpy.mockRestore()
    }
  })

  it('attaches tab.tooltip to the focusable tab element while preserving right-click context menu (P2-2)', async () => {
    const onClose = vi.fn()
    render(
      <KumiProvider>
        <TabGroup
          items={[{ id: 't1', title: 'Alpha', tooltip: '/workspace/src/alpha.ts' }]}
          activeId="t1"
          onClose={onClose}
        />
      </KumiProvider>
    )

    const tab = screen.getByRole('tab', { name: 'Alpha' })
    // Focusing the tab element opens the tooltip directly from the focusable role="tab" trigger
    fireEvent.focus(tab)
    expect(await screen.findByText('/workspace/src/alpha.ts')).toBeTruthy()

    // Right-clicking the same tab still opens its ContextMenu cleanly
    fireEvent.contextMenu(tab)
    const closeItem = await screen.findByText('Close')
    fireEvent.click(closeItem)
    expect(onClose).toHaveBeenCalledWith('t1')
  })

  it('supports custom actionsButtonIcon and contextual horizontal overflow scroll arrows without snapping back on resize', () => {
    let resizeCallback: ResizeObserverCallback | null = null
    const origResizeObserver = globalThis.ResizeObserver
    const origScrollIntoView = HTMLElement.prototype.scrollIntoView
    const scrollIntoViewMock = vi.fn()
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock

    class MockResizeObserver implements ResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    globalThis.ResizeObserver = MockResizeObserver

    try {
      const { container } = render(
        <KumiProvider>
          <TabGroup
            items={[
              { id: 't1', title: 'Tab One' },
              { id: 't2', title: 'Tab Two' },
              { id: 't3', title: 'Tab Three' }
            ]}
            activeId="t3"
            actionsButton="always"
            actionsButtonIcon={<span data-testid="vertical-dots">⋮</span>}
          />
        </KumiProvider>
      )

      expect(screen.getByTestId('vertical-dots').textContent).toBe('⋮')

      // Initially no overflow -> zero scroll arrows rendered
      expect(container.querySelector('[data-slot="scroll-start"]')).toBeNull()
      expect(container.querySelector('[data-slot="scroll-end"]')).toBeNull()

      // Simulate horizontal overflow scrolled to the far right (active rightmost tab)
      const listEl = screen.getByRole('tablist')
      let mockScrollLeft = 400
      Object.defineProperty(listEl, 'clientWidth', { value: 240, configurable: true })
      Object.defineProperty(listEl, 'scrollWidth', { value: 640, configurable: true })
      Object.defineProperty(listEl, 'scrollLeft', {
        get: () => mockScrollLeft,
        set: (val: number) => {
          mockScrollLeft = val
        },
        configurable: true
      })
      Object.defineProperty(listEl, 'scrollBy', {
        value: ({ left }: { readonly left: number }) => {
          mockScrollLeft = Math.max(0, Math.min(400, mockScrollLeft + left))
        },
        configurable: true
      })

      fireEvent.scroll(listEl)
      const scrollStartBtn = screen.getByRole('button', { name: 'Scroll to previous tabs' })
      const scrollEndBtn = screen.getByRole('button', { name: 'Scroll to next tabs' })
      // Both scroll buttons remain mounted during overflow (with disabled state at boundary) to prevent layout jumps
      expect((scrollStartBtn as HTMLButtonElement).disabled).toBe(false) // Why: narrowing button element for disabled check in test.
      expect((scrollEndBtn as HTMLButtonElement).disabled).toBe(true) // Why: narrowing button element for disabled check in test.

      scrollIntoViewMock.mockClear()
      fireEvent.click(scrollStartBtn)
      expect(mockScrollLeft).toBeLessThan(400)

      // Enabling scroll-end and triggering ResizeObserver must NOT snap scroll position back via scrollIntoView.
      expect((scrollEndBtn as HTMLButtonElement).disabled).toBe(false) // Why: narrowing button element for disabled check in test.
      expect(resizeCallback).not.toBeNull()
      const observerStub: ResizeObserver = {
        observe: () => {},
        unobserve: () => {},
        disconnect: () => {}
      }
      act(() => {
        resizeCallback?.([], observerStub)
      })
      expect(scrollIntoViewMock).not.toHaveBeenCalled()

      // Clicking the next arrow scrolls forward again
      const beforeForward = mockScrollLeft
      fireEvent.click(scrollEndBtn)
      expect(mockScrollLeft).toBeGreaterThan(beforeForward)
    } finally {
      globalThis.ResizeObserver = origResizeObserver
      HTMLElement.prototype.scrollIntoView = origScrollIntoView
    }
  })

  it('closes all closable tabs on closeAll when allowCloseLast is false and a protected tab exists', async () => {
    const controller = createTabController({
      allowCloseLast: false,
      initialTabs: [
        { id: 'pin-home', title: 'Home', pinned: true, closable: false },
        { id: 't1', title: 'Doc One' },
        { id: 't2', title: 'Doc Two' }
      ],
      initialActiveId: 't1'
    })

    await act(async () => {
      await controller.closeAll()
    })

    expect(controller.getSnapshot().tabs.map((tab) => tab.id)).toEqual(['pin-home'])
    expect(controller.getSnapshot().activeId).toBe('pin-home')

    const nonClosableController = createTabController({
      allowCloseLast: false,
      initialTabs: [
        { id: 'locked', title: 'Locked', closable: false },
        { id: 'a', title: 'Alpha' },
        { id: 'b', title: 'Beta' }
      ],
      initialActiveId: 'a'
    })

    await act(async () => {
      await nonClosableController.closeAll()
    })

    expect(nonClosableController.getSnapshot().tabs.map((tab) => tab.id)).toEqual(['locked'])
    expect(nonClosableController.getSnapshot().activeId).toBe('locked')
  })

  it('keeps rename input mounted and focused after triggering Rename from dropdown menu (microtask focus guard)', async () => {
    const onRename = vi.fn()
    const { container } = render(
      <KumiProvider>
        <TabGroup
          items={[{ id: 't1', title: 'Draft', renameable: true }]}
          activeId="t1"
          tabAction="menu"
          onRename={onRename}
        />
      </KumiProvider>
    )

    const tab = screen.getByRole('tab', { name: 'Draft' })
    tab.focus()
    const actionBtn = container.querySelector<HTMLButtonElement>('[data-slot="tabAction"]')
    expect(actionBtn).not.toBeNull()
    if (actionBtn) {
      actionBtn.focus()
      fireEvent.click(actionBtn)
    }

    const renameItem = await screen.findByRole('menuitem', { name: 'Rename' })
    fireEvent.click(renameItem)

    // Flush microtasks + macrotask where Base UI FloatingFocusManager would restore focus to trigger
    await act(async () => {
      await Promise.resolve()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    const renameInput = container.querySelector<HTMLInputElement>('[data-slot="rename-input"]')
    expect(renameInput).not.toBeNull()
    expect(document.activeElement).toBe(renameInput)
    if (renameInput) {
      fireEvent.change(renameInput, { target: { value: 'Final Title' } })
      fireEvent.keyDown(renameInput, { key: 'Enter' })
    }
    expect(onRename).toHaveBeenCalledWith('t1', 'Final Title')
  })

  it('restores focus to tab on Shift+F10 menu Escape and focuses rename input when Rename is chosen', async () => {
    const onRename = vi.fn()
    const { container } = render(
      <KumiProvider>
        <TabGroup
          items={[{ id: 't1', title: 'Notes', renameable: true }]}
          activeId="t1"
          onRename={onRename}
        />
      </KumiProvider>
    )

    const tab = screen.getByRole('tab', { name: 'Notes' })
    tab.focus()
    fireEvent.keyDown(tab, { key: 'F10', shiftKey: true })

    const menu = await screen.findByRole('menu', { name: 'Tab Actions' })
    expect(menu).toBeTruthy()
    fireEvent.keyDown(menu, { key: 'Escape' })

    await act(async () => {
      await Promise.resolve()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(tab)

    // Re-open via Shift+F10 and choose Rename -> focus stays on rename input
    fireEvent.keyDown(tab, { key: 'F10', shiftKey: true })
    const renameItem = await screen.findByRole('menuitem', { name: 'Rename' })
    fireEvent.click(renameItem)
    await act(async () => {
      await Promise.resolve()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    const renameInput = container.querySelector<HTMLInputElement>('[data-slot="rename-input"]')
    expect(renameInput).not.toBeNull()
    expect(document.activeElement).toBe(renameInput)
  })

  it('supports overflow popover keyboard nav without hijacking Home/End in search input', async () => {
    const scrollWidthSpy = vi
      .spyOn(HTMLDivElement.prototype, 'scrollWidth', 'get')
      .mockReturnValue(800)
    const clientWidthSpy = vi
      .spyOn(HTMLDivElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(240)

    try {
      render(
        <KumiProvider>
          <TabGroup
            items={[
              { id: 't1', title: 'Alpha' },
              { id: 't2', title: 'Beta' },
              { id: 't3', title: 'Gamma' }
            ]}
            activeId="t1"
          />
        </KumiProvider>
      )

      fireEvent.click(screen.getByRole('button', { name: 'All Tabs' }))
      const searchInput = await screen.findByPlaceholderText('Filter tabs...')
      await waitFor(() => {
        expect(document.activeElement).toBe(searchInput)
      })

      // Home/End inside search input must NOT be prevented or steal focus
      const homeEvt = new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })
      searchInput.dispatchEvent(homeEvt)
      expect(homeEvt.defaultPrevented).toBe(false)
      expect(document.activeElement).toBe(searchInput)

      const endEvt = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })
      searchInput.dispatchEvent(endEvt)
      expect(endEvt.defaultPrevented).toBe(false)
      expect(document.activeElement).toBe(searchInput)

      // ArrowDown from search moves directly to first option; ArrowUp returns to search
      const options = screen.getAllByRole('option')
      expect(options).toHaveLength(3)
      expect(options[0]?.getAttribute('aria-selected')).toBe('true')
      fireEvent.keyDown(searchInput, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(options[0])

      if (options[0]) {
        fireEvent.keyDown(options[0], { key: 'End' })
        expect(document.activeElement).toBe(options[2])
      }
      if (options[2]) {
        fireEvent.keyDown(options[2], { key: 'Home' })
        expect(document.activeElement).toBe(options[0])
      }
      if (options[0]) {
        fireEvent.keyDown(options[0], { key: 'ArrowUp' })
        expect(document.activeElement).toBe(searchInput)
      }

      // ArrowUp from search jumps to last option
      fireEvent.keyDown(searchInput, { key: 'ArrowUp' })
      expect(document.activeElement).toBe(options[2])
    } finally {
      scrollWidthSpy.mockRestore()
      clientWidthSpy.mockRestore()
    }
  })

  it('passes boundary horizontal wheel events through without preventDefault', () => {
    render(
      <TabGroup
        items={[
          { id: 'a', title: 'Alpha' },
          { id: 'b', title: 'Beta' }
        ]}
      />
    )
    const tablist = screen.getByRole('tablist')
    const swSpy = vi.spyOn(tablist, 'scrollWidth', 'get').mockReturnValue(600)
    const cwSpy = vi.spyOn(tablist, 'clientWidth', 'get').mockReturnValue(200)
    try {
      // At start boundary (scrollLeft = 0), scrolling backward must NOT preventDefault
      tablist.scrollLeft = 0
      const startEvt = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: -60,
        deltaX: 0
      })
      tablist.dispatchEvent(startEvt)
      expect(startEvt.defaultPrevented).toBe(false)
      expect(tablist.scrollLeft).toBe(0)

      // Scrolling forward when room exists consumes the wheel event
      const midEvt = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: 60,
        deltaX: 0
      })
      tablist.dispatchEvent(midEvt)
      expect(midEvt.defaultPrevented).toBe(true)
      expect(tablist.scrollLeft).toBe(60)

      // At end boundary (scrollLeft = 400), scrolling further forward must NOT preventDefault
      tablist.scrollLeft = 400
      const endEvt = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: 60,
        deltaX: 0
      })
      tablist.dispatchEvent(endEvt)
      expect(endEvt.defaultPrevented).toBe(false)
      expect(tablist.scrollLeft).toBe(400)
    } finally {
      swSpy.mockRestore()
      cwSpy.mockRestore()
    }
  })

  it('aligns hover preview from rect.right in RTL and dismisses on tablist scroll, window resize, and window blur', () => {
    render(
      <KumiProvider dir="rtl">
        <TabGroup
          items={[{ id: 't1', title: 'RTL Tab', status: 'running' }]}
          activeId="t1"
          renderHoverPreview={(tab) => <div data-testid="rtl-preview">{tab.title}</div>}
        />
      </KumiProvider>
    )

    // Status indicator exposes role="img" with accessible label
    expect(screen.getByRole('img', { name: 'Running' })).toBeTruthy()

    const tab = screen.getByRole('tab', { name: /RTL Tab/ })
    vi.spyOn(tab, 'getBoundingClientRect').mockReturnValue(new DOMRect(400, 10, 120, 32))

    fireEvent.focus(tab)
    const tooltip = screen.getByTestId('rtl-preview').closest('[role="tooltip"]')
    expect(tooltip).not.toBeNull()
    // rect.right = 520, previewW = 240 => left = 280px
    expect((tooltip as HTMLElement).style.left).toBe('280px') // Why: asserting fixed tooltip horizontal alignment in test.

    // Tablist scroll dismisses preview
    fireEvent.scroll(screen.getByRole('tablist'))
    expect(screen.queryByTestId('rtl-preview')).toBeNull()

    // Window resize dismisses preview
    fireEvent.focus(tab)
    expect(screen.getByTestId('rtl-preview')).toBeTruthy()
    fireEvent(window, new Event('resize'))
    expect(screen.queryByTestId('rtl-preview')).toBeNull()

    // Window blur dismisses preview
    fireEvent.focus(tab)
    expect(screen.getByTestId('rtl-preview')).toBeTruthy()
    fireEvent(window, new Event('blur'))
    expect(screen.queryByTestId('rtl-preview')).toBeNull()
  })

  it('releases pointer close lock when onBeforeClose rejects or window resizes', async () => {
    let allowClose = false
    const controller = createTabController({
      initialTabs: [
        { id: 't1', title: 'One' },
        { id: 't2', title: 'Two' },
        { id: 't3', title: 'Three' }
      ],
      initialActiveId: 't1',
      onBeforeClose: () => allowClose
    })

    const { container } = render(<TabGroup controller={controller} overflowMode="shrink" />)
    const tab1 = screen.getByRole('tab', { name: 'One' })
    vi.spyOn(tab1, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 150, 36))

    // Rejected close must release lock
    fireEvent.click(screen.getByRole('button', { name: 'Close One' }), { detail: 1 })
    await waitFor(() => {
      expect(container.querySelector('[data-slot="bar"]')?.hasAttribute('data-close-locked')).toBe(
        false
      )
    })

    // Accepted close locks width, then window resize releases lock
    allowClose = true
    fireEvent.click(screen.getByRole('button', { name: 'Close One' }), { detail: 1 })
    await waitFor(() => {
      expect(controller.getSnapshot().tabs).toHaveLength(2)
    })
    expect(container.querySelector('[data-slot="bar"]')?.hasAttribute('data-close-locked')).toBe(
      true
    )

    fireEvent(window, new Event('resize'))
    expect(container.querySelector('[data-slot="bar"]')?.hasAttribute('data-close-locked')).toBe(
      false
    )
  })

  it('emits data-kumi-density="compact" on TabGroup root and bar and applies VISUALLY_HIDDEN_STYLE in unstyled mode', () => {
    const { container } = render(
      <KumiProvider density="compact">
        <TabGroup
          unstyled
          pinnedCompact
          items={[
            { id: 'p1', title: 'Home', pinned: true, icon: <span>H</span>, status: 'loading' },
            { id: 't2', title: 'Editor', status: 'idle' }
          ]}
          activeId="p1"
          renderContent={(tab) => <div>{tab.title}</div>}
        />
      </KumiProvider>
    )

    const root = container.querySelector('[data-slot="root"]')
    const bar = container.querySelector('[data-slot="bar"]')
    expect(root?.getAttribute('data-kumi-density')).toBe('compact')
    expect(bar?.getAttribute('data-kumi-density')).toBe('compact')
    expect(bar?.hasAttribute('data-density')).toBe(false)

    // Unstyled pinnedCompact tab title keeps visually-hidden inline styles
    const pinnedTitle = container.querySelector(
      '[data-slot="tab-trigger"][data-tab-id="p1"] [data-slot="title"]'
    )
    expect(pinnedTitle).toBeInstanceOf(HTMLElement)
    if (pinnedTitle instanceof HTMLElement) {
      expect(pinnedTitle.className).toBe('')
      expect(pinnedTitle.style.position).toBe('absolute')
      expect(pinnedTitle.style.overflow).toBe('hidden')
    }

    // Unstyled TabViewport live loading status keeps visually-hidden inline styles
    const liveStatus = container.querySelector('[data-slot="panel-status-live"]')
    expect(liveStatus).toBeInstanceOf(HTMLElement)
    if (liveStatus instanceof HTMLElement) {
      expect(liveStatus.className).toBe('')
      expect(liveStatus.textContent).toBe('Loading...')
      expect(liveStatus.style.position).toBe('absolute')
      expect(liveStatus.style.overflow).toBe('hidden')
    }
  })

  it('omits dangling aria-controls on inactive unmounted panels and includes it once panels mount under keepAlive', () => {
    const items: readonly TabItem[] = [
      { id: 't1', title: 'First' },
      { id: 't2', title: 'Second' }
    ]

    const { rerender } = render(
      <TabGroup items={items} activeId="t1" renderContent={(tab) => <div>{tab.title}</div>} />
    )

    const tab1 = screen.getByRole('tab', { name: 'First' })
    const tab2 = screen.getByRole('tab', { name: 'Second' })
    const panel1 = screen.getByRole('tabpanel')
    expect(tab1.getAttribute('aria-controls')).toBe(panel1.id)
    // Inactive unmounted panel must NOT have a dangling aria-controls reference
    expect(tab2.getAttribute('aria-controls')).toBeNull()

    // With keepAlive={true}, activating t2 keeps t1 mounted so BOTH have valid aria-controls pointing to real DOM IDs
    rerender(
      <TabGroup
        items={items}
        activeId="t1"
        keepAlive
        renderContent={(tab) => <div>{tab.title}</div>}
      />
    )
    rerender(
      <TabGroup
        items={items}
        activeId="t2"
        keepAlive
        renderContent={(tab) => <div>{tab.title}</div>}
      />
    )
    const tab1Controls = screen.getByRole('tab', { name: 'First' }).getAttribute('aria-controls')
    const tab2Controls = screen.getByRole('tab', { name: 'Second' }).getAttribute('aria-controls')
    expect(tab1Controls).toBeTruthy()
    expect(tab2Controls).toBeTruthy()
    expect(tab1Controls ? document.getElementById(tab1Controls) : null).not.toBeNull()
    expect(tab2Controls ? document.getElementById(tab2Controls) : null).not.toBeNull()
  })

  it('keeps zero nested interactive buttons inside role="tab" and keeps overflow role="listbox" strictly option-only', async () => {
    const scrollWidthSpy = vi
      .spyOn(HTMLDivElement.prototype, 'scrollWidth', 'get')
      .mockReturnValue(800)
    const clientWidthSpy = vi
      .spyOn(HTMLDivElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(240)

    try {
      const onClose = vi.fn()
      render(
        <KumiProvider>
          <TabGroup
            items={[
              { id: 't1', title: 'Alpha' },
              { id: 't2', title: 'Beta' }
            ]}
            activeId="t1"
            onClose={onClose}
            renderContent={(tab) => <div>{tab.title}</div>}
          />
        </KumiProvider>
      )

      // Every role="tab" must have zero nested interactive buttons
      for (const tabEl of screen.getAllByRole('tab')) {
        expect(tabEl.querySelector('button, input, a')).toBeNull()
      }

      // Open overflow popover
      fireEvent.click(screen.getByRole('button', { name: 'All Tabs' }))
      const searchInput = await screen.findByPlaceholderText('Filter tabs...')
      const listbox = screen.getByRole('listbox', { name: 'All Tabs' })

      // Every direct child of role="listbox" must be role="option" (close buttons live in sibling column)
      for (const child of Array.from(listbox.children)) {
        expect(child.getAttribute('role')).toBe('option')
      }
      expect(listbox.querySelector('[data-slot="overflow-item-close"]')).toBeNull()
      expect(searchInput.getAttribute('aria-controls')).toBe(listbox.id)

      // Empty search renders role="status" outside role="listbox" with no dangling aria-controls
      fireEvent.change(searchInput, { target: { value: 'no-such-tab' } })
      expect(screen.queryByRole('listbox')).toBeNull()
      expect(searchInput.getAttribute('aria-controls')).toBeNull()
      expect(screen.getByText('No matching tabs').getAttribute('role')).toBe('status')

      // Delete key on focused option triggers close
      fireEvent.change(searchInput, { target: { value: '' } })
      const betaOption = screen.getByRole('option', { name: 'Beta' })
      fireEvent.keyDown(betaOption, { key: 'Delete' })
      expect(onClose).toHaveBeenCalledWith('t2')
    } finally {
      scrollWidthSpy.mockRestore()
      clientWidthSpy.mockRestore()
    }
  })

  it('honors uncontrolled activate(null) without snapping back to the first tab', () => {
    const onActiveIdChange = vi.fn()
    let latestActiveId: string | null = 'unset'
    let triggerActivate: ((id: string | null) => void) | undefined

    function ActivatorProbe() {
      const ctx = useTabGroupInternal('ActivatorProbe')
      latestActiveId = ctx.activeId
      triggerActivate = ctx.activate
      return <span data-testid="probe-active">{ctx.activeId ?? 'none'}</span>
    }

    render(
      <TabGroup
        items={[
          { id: 't1', title: 'One' },
          { id: 't2', title: 'Two' }
        ]}
        onActiveIdChange={onActiveIdChange}
        trailing={<ActivatorProbe />}
      />
    )

    expect(latestActiveId).toBe('t1')
    expect(screen.getByTestId('probe-active').textContent).toBe('t1')

    act(() => {
      triggerActivate?.(null)
    })

    expect(latestActiveId).toBeNull()
    expect(screen.getByTestId('probe-active').textContent).toBe('none')
    expect(onActiveIdChange).toHaveBeenLastCalledWith(null)

    act(() => {
      triggerActivate?.('t2')
    })
    expect(latestActiveId).toBe('t2')
    expect(screen.getByTestId('probe-active').textContent).toBe('t2')
    expect(onActiveIdChange).toHaveBeenLastCalledWith('t2')
  })

  it('gives instance renderContent precedence over registry default renderer', () => {
    const registry = createTabRegistry<FileMap>().register('doc', {
      title: (p) => p.name,
      render: ({ tab }) => <div>Registry:{tab.params.name}</div>
    })
    const controller = createTabController({ registry })
    controller.open({ type: 'doc', params: { name: 'SPEC.md' } })

    const { rerender } = render(
      <TabGroup
        controller={controller}
        renderContent={(tab) => <div>InstanceOverride:{tab.title}</div>}
      />
    )
    expect(screen.getByText('InstanceOverride:SPEC.md')).toBeTruthy()
    expect(screen.queryByText('Registry:SPEC.md')).toBeNull()

    rerender(<TabGroup controller={controller} />)
    expect(screen.getByText('Registry:SPEC.md')).toBeTruthy()
  })

  it('renders cleanly during SSR renderToString without throwing', () => {
    const html = renderToString(
      <TabGroup
        items={createSampleItems()}
        defaultActiveId="a"
        renderContent={(tab) => <div>{`SSR:${tab.title}`}</div>}
      />
    )
    expect(html).toContain('SSR:Alpha')
    expect(html).toContain('data-kumi-scope')
    expect(html).toContain('role="tablist"')
  })
})
