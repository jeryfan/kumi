// Unit tests for @jeryfan/kumi/workbench (TabbedWorkbench, SidebarWorkbench, Rail, Sidebar, TopBar, Canvas).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  SidebarWorkbench,
  TabbedWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  WorkbenchTopBar,
  type WorkbenchRailItem
} from './index.js'

afterEach(cleanup)

const SAMPLE_ITEMS: readonly WorkbenchRailItem[] = [
  { id: 'home', label: 'Home', icon: <span>H</span> },
  { id: 'files', label: 'Files', icon: <span>F</span>, badge: 3 },
  { id: 'disabled', label: 'Disabled', icon: <span>D</span>, disabled: true },
  { id: 'search', label: 'Search', icon: <span>S</span> }
]

describe('@jeryfan/kumi/workbench', () => {
  it('renders TabbedWorkbench standalone without KumiProvider, propagates surface context, and forwards ref/rest', () => {
    const rootRef = createRef<HTMLDivElement>()

    render(
      <TabbedWorkbench
        ref={rootRef}
        data-testid="tabbed-shell"
        surface="framed"
        topBar={
          <WorkbenchTopBar
            windowDragRegion
            leading={<span>Traffic</span>}
            center={<span>Tabs</span>}
            trailing={<span>Actions</span>}
          />
        }
        rail={
          <WorkbenchRail items={SAMPLE_ITEMS} defaultActiveId="home" footer={<span>Gear</span>} />
        }
        sidebar={
          <WorkbenchSidebar defaultWidth={240} header={<span>Explorer</span>}>
            <div>Tree</div>
          </WorkbenchSidebar>
        }
      >
        <WorkbenchCanvas header={<span>Canvas Header</span>}>
          <div>Main Body</div>
        </WorkbenchCanvas>
      </TabbedWorkbench>
    )

    const root = screen.getByTestId('tabbed-shell')
    expect(rootRef.current).toBe(root)
    expect(root.hasAttribute('data-kumi-scope')).toBe(true)
    expect(root.getAttribute('data-workbench')).toBe('tabbed')
    expect(root.getAttribute('data-surface')).toBe('framed')
    expect(root.hasAttribute('data-has-top-bar')).toBe(true)
    expect(root.hasAttribute('data-has-leading')).toBe(true)

    const canvas = root.querySelector('[data-slot="canvas"]')
    expect(canvas?.getAttribute('data-surface')).toBe('framed')
    expect(root.querySelector('[data-slot="top-bar"]')?.hasAttribute('data-drag-region')).toBe(true)
    expect(screen.getByText('Main Body')).toBeTruthy()
  })

  it('renders SidebarWorkbench with vertical-first full-height rail/sidebar and flat surface mode', () => {
    render(
      <SidebarWorkbench
        data-testid="sidebar-shell"
        surface="flat"
        rail={<WorkbenchRail items={SAMPLE_ITEMS} activeId="files" />}
        sidebar={<WorkbenchSidebar defaultWidth={220}>Nav List</WorkbenchSidebar>}
        header={<div>Workspace Header</div>}
        aside={<div>Inspector</div>}
      >
        <WorkbenchCanvas>
          <div>Editor Content</div>
        </WorkbenchCanvas>
      </SidebarWorkbench>
    )

    const root = screen.getByTestId('sidebar-shell')
    expect(root.getAttribute('data-workbench')).toBe('sidebar')
    expect(root.getAttribute('data-surface')).toBe('flat')
    expect(root.querySelector('[data-slot="canvas"]')?.getAttribute('data-surface')).toBe('flat')
    expect(screen.getByText('Workspace Header')).toBeTruthy()
    expect(screen.getByText('Inspector')).toBeTruthy()
    expect(screen.getByText('Editor Content')).toBeTruthy()
  })

  it('supports vertical roving keyboard navigation on WorkbenchRail while skipping disabled items', () => {
    const onActiveIdChange = vi.fn()

    render(
      <WorkbenchRail
        items={SAMPLE_ITEMS}
        defaultActiveId="home"
        onActiveIdChange={onActiveIdChange}
        showTooltips={false}
      />
    )

    const homeBtn = screen.getByRole('button', { name: 'Home' })
    const filesBtn = screen.getByRole('button', { name: 'Files' })
    const searchBtn = screen.getByRole('button', { name: 'Search' })

    expect(homeBtn.getAttribute('aria-current')).toBe('page')
    expect(homeBtn.tabIndex).toBe(0)
    expect(filesBtn.tabIndex).toBe(-1)

    homeBtn.focus()
    fireEvent.keyDown(homeBtn, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(filesBtn)
    expect(filesBtn.getAttribute('aria-current')).toBe('page')
    expect(onActiveIdChange).toHaveBeenLastCalledWith('files')

    // ArrowDown skips the disabled item and wraps cleanly onto Search
    fireEvent.keyDown(filesBtn, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(searchBtn)
    expect(searchBtn.getAttribute('aria-current')).toBe('page')

    // Home returns to first enabled item; End jumps to last enabled item
    fireEvent.keyDown(searchBtn, { key: 'Home' })
    expect(document.activeElement).toBe(homeBtn)
    fireEvent.keyDown(homeBtn, { key: 'End' })
    expect(document.activeElement).toBe(searchBtn)
  })

  it('supports WorkbenchSidebar open/closed state, keyboard resize (LTR & RTL), clamping, and double-click reset', () => {
    const onWidthChange = vi.fn()

    const { rerender } = render(
      <KumiProvider dir="ltr">
        <WorkbenchSidebar
          open
          defaultWidth={240}
          minWidth={200}
          maxWidth={300}
          onWidthChange={onWidthChange}
        >
          <span>Sidebar Body</span>
        </WorkbenchSidebar>
      </KumiProvider>
    )

    const separator = screen.getByRole('separator', { name: 'Resize sidebar' })
    expect(separator.getAttribute('aria-valuenow')).toBe('240')

    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator.getAttribute('aria-valuenow')).toBe('256')
    expect(onWidthChange).toHaveBeenLastCalledWith(256)

    fireEvent.keyDown(separator, { key: 'End' })
    expect(separator.getAttribute('aria-valuenow')).toBe('300')

    fireEvent.keyDown(separator, { key: 'Home' })
    expect(separator.getAttribute('aria-valuenow')).toBe('200')

    fireEvent.doubleClick(separator)
    expect(separator.getAttribute('aria-valuenow')).toBe('240')

    // RTL flips horizontal keyboard arrow direction
    rerender(
      <KumiProvider dir="rtl">
        <WorkbenchSidebar
          open
          defaultWidth={240}
          minWidth={200}
          maxWidth={300}
          onWidthChange={onWidthChange}
        >
          <span>Sidebar Body</span>
        </WorkbenchSidebar>
      </KumiProvider>
    )

    const rtlSeparator = screen.getByRole('separator', { name: 'Resize sidebar' })
    fireEvent.keyDown(rtlSeparator, { key: 'ArrowLeft' })
    expect(rtlSeparator.getAttribute('aria-valuenow')).toBe('256')

    // Closing hides the sidebar landmark cleanly
    rerender(
      <KumiProvider dir="rtl">
        <WorkbenchSidebar open={false} defaultWidth={240}>
          <span>Sidebar Body</span>
        </WorkbenchSidebar>
      </KumiProvider>
    )
    expect(screen.queryByRole('separator', { name: 'Resize sidebar' })).toBeNull()
  })

  it('strips default kumi classes and data-kumi-scope when unstyled=true while preserving custom classNames', () => {
    render(
      <TabbedWorkbench
        data-testid="unstyled-shell"
        unstyled
        classNames={{ root: 'custom-root', main: 'custom-main' }}
        topBar={<WorkbenchTopBar center={<span>Head</span>} classNames={{ root: 'custom-top' }} />}
        rail={
          <WorkbenchRail
            items={SAMPLE_ITEMS}
            showTooltips={false}
            classNames={{ root: 'custom-rail' }}
          />
        }
      >
        <WorkbenchCanvas classNames={{ root: 'custom-canvas' }}>
          <span>Plain Content</span>
        </WorkbenchCanvas>
      </TabbedWorkbench>
    )

    const root = screen.getByTestId('unstyled-shell')
    expect(root.hasAttribute('data-kumi-scope')).toBe(false)
    expect(root.className).toBe('custom-root')
    expect(root.querySelector('[data-slot="main"]')?.className).toBe('custom-main')
    expect(root.querySelector('[data-slot="top-bar"]')?.className).toBe('custom-top')
    expect(root.querySelector('[data-slot="rail"]')?.className).toBe('custom-rail')
    expect(root.querySelector('[data-slot="canvas"]')?.className).toBe('custom-canvas')
    expect(root.querySelector('.kumi-workbench')).toBeNull()
  })

  it('renders WorkbenchRail footerItems with active state, click callbacks, and tooltips/titles', () => {
    const onThemeSelect = vi.fn()
    const onFooterItemClick = vi.fn()

    render(
      <KumiProvider>
        <WorkbenchRail
          items={SAMPLE_ITEMS}
          activeId="home"
          activeFooterId="settings"
          onFooterItemClick={onFooterItemClick}
          showTooltips={false}
          footerItems={[
            {
              id: 'theme',
              label: 'Toggle Theme',
              icon: <span>T</span>,
              onSelect: onThemeSelect
            },
            {
              id: 'settings',
              label: 'Settings',
              icon: <span>G</span>,
              badge: 1
            },
            {
              id: 'disabled-footer',
              label: 'Locked',
              icon: <span>L</span>,
              disabled: true
            }
          ]}
        />
      </KumiProvider>
    )

    const themeBtn = screen.getByRole('button', { name: 'Toggle Theme' })
    const settingsBtn = screen.getByRole('button', { name: 'Settings' })
    const lockedBtn = screen.getByRole('button', { name: 'Locked' })

    expect(themeBtn.getAttribute('title')).toBe('Toggle Theme')
    expect(settingsBtn.hasAttribute('data-active')).toBe(true)
    expect(settingsBtn.getAttribute('aria-current')).toBe('page')
    expect(settingsBtn.querySelector('[data-slot="rail-item-badge"]')?.textContent).toBe('1')
    expect(lockedBtn.hasAttribute('disabled')).toBe(true)

    fireEvent.click(themeBtn)
    expect(onThemeSelect).toHaveBeenCalledTimes(1)
    expect(onFooterItemClick).toHaveBeenCalledWith('theme')

    fireEvent.click(lockedBtn)
    expect(onFooterItemClick).toHaveBeenCalledTimes(1)
  })

  it('ignores boolean false optional slots across workbench components via hasRenderableNode (P1-1)', () => {
    const show = false
    const { container } = render(
      <>
        <TabbedWorkbench
          data-testid="empty-tabbed"
          topBar={show && <span>Top</span>}
          rail={show && <span>Rail</span>}
          sidebar={show && <span>Side</span>}
          aside={show && <span>Aside</span>}
        >
          <WorkbenchCanvas data-testid="empty-canvas" header={show && <span>H</span>}>
            <div>Body</div>
          </WorkbenchCanvas>
        </TabbedWorkbench>

        <SidebarWorkbench
          data-testid="empty-sidebar-wb"
          rail={show && <span>Rail</span>}
          sidebar={show && <span>Side</span>}
          header={show && <span>Header</span>}
          aside={show && <span>Aside</span>}
        >
          <div>Main</div>
        </SidebarWorkbench>

        <WorkbenchTopBar
          data-testid="empty-topbar"
          leading={show && <span>L</span>}
          center={show && <span>C</span>}
          trailing={show && <span>T</span>}
        />
      </>
    )

    const tabbed = screen.getByTestId('empty-tabbed')
    expect(tabbed.hasAttribute('data-has-top-bar')).toBe(false)
    expect(tabbed.hasAttribute('data-has-leading')).toBe(false)
    expect(tabbed.querySelector('[data-slot="top-bar-slot"]')).toBeNull()
    expect(tabbed.querySelector('[data-slot="rail-slot"]')).toBeNull()
    expect(tabbed.querySelector('[data-slot="sidebar-slot"]')).toBeNull()
    expect(tabbed.querySelector('[data-slot="aside-slot"]')).toBeNull()

    const canvas = screen.getByTestId('empty-canvas')
    expect(canvas.querySelector('[data-slot="canvas-header"]')).toBeNull()

    const sidebarWb = screen.getByTestId('empty-sidebar-wb')
    expect(sidebarWb.hasAttribute('data-has-leading')).toBe(false)
    expect(sidebarWb.querySelector('[data-slot="header-slot"]')).toBeNull()
    expect(sidebarWb.querySelector('[data-slot="rail-slot"]')).toBeNull()
    expect(sidebarWb.querySelector('[data-slot="sidebar-slot"]')).toBeNull()
    expect(sidebarWb.querySelector('[data-slot="aside-slot"]')).toBeNull()

    const topBar = screen.getByTestId('empty-topbar')
    expect(topBar.querySelector('[data-slot="top-bar-leading"]')).toBeNull()
    expect(topBar.querySelector('[data-slot="top-bar-trailing"]')).toBeNull()
    expect(container).toBeTruthy()
  })

  it('supports WorkbenchSidebar Escape rollback, mid-drag disable cleanup (P0-8), and DOM dir="rtl" keyboard resize (P2-2)', () => {
    const onWidthChange = vi.fn()
    const { rerender } = render(
      <div dir="rtl">
        <WorkbenchSidebar
          data-testid="rtl-sidebar"
          open
          resizable
          defaultWidth={240}
          minWidth={180}
          maxWidth={360}
          onWidthChange={onWidthChange}
        >
          <span>Nav</span>
        </WorkbenchSidebar>
      </div>
    )

    const sidebar = screen.getByTestId('rtl-sidebar')
    const handle = screen.getByRole('separator', { name: 'Resize sidebar' })

    // DOM dir="rtl" without KumiProvider flips ArrowLeft to widen sidebar
    fireEvent.keyDown(handle, { key: 'ArrowLeft' })
    expect(handle.getAttribute('aria-valuenow')).toBe('256')

    // Start pointer drag, move, then press Escape -> rolls back to startWidth (256)
    fireEvent.pointerDown(handle, { pointerId: 5, button: 0, clientX: 256 })
    expect(sidebar.hasAttribute('data-resizing')).toBe(true)
    fireEvent.pointerMove(handle, { pointerId: 5, clientX: 200 })
    expect(handle.getAttribute('aria-valuenow')).toBe('312')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(sidebar.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('256')
    expect(onWidthChange).toHaveBeenLastCalledWith(256)

    // Disabling resizable mid-drag clears data-resizing cleanly
    fireEvent.pointerDown(handle, { pointerId: 6, button: 0, clientX: 256 })
    expect(sidebar.hasAttribute('data-resizing')).toBe(true)
    rerender(
      <div dir="rtl">
        <WorkbenchSidebar
          data-testid="rtl-sidebar"
          open
          resizable={false}
          defaultWidth={240}
          minWidth={180}
          maxWidth={360}
          onWidthChange={onWidthChange}
        >
          <span>Nav</span>
        </WorkbenchSidebar>
      </div>
    )
    expect(screen.getByTestId('rtl-sidebar').hasAttribute('data-resizing')).toBe(false)
  })

  it('preserves rest aria-label, puts className after classNames.root, keeps disabled item title, and derives active item on async load (P1-8)', () => {
    const { rerender } = render(
      <>
        <WorkbenchRail
          data-testid="custom-rail"
          items={[]}
          showTooltips
          aria-label="Workspace Activities"
          classNames={{ root: 'slot-rail' }}
          className="override-rail"
        />
        <WorkbenchSidebar
          data-testid="custom-sidebar"
          aria-label="File Explorer"
          classNames={{ root: 'slot-sidebar' }}
          className="override-sidebar"
        >
          <span>Tree</span>
        </WorkbenchSidebar>
      </>
    )

    const rail = screen.getByTestId('custom-rail')
    const sidebar = screen.getByTestId('custom-sidebar')
    expect(rail.getAttribute('aria-label')).toBe('Workspace Activities')
    expect(sidebar.getAttribute('aria-label')).toBe('File Explorer')
    expect(rail.className.endsWith('slot-rail override-rail')).toBe(true)
    expect(sidebar.className.endsWith('slot-sidebar override-sidebar')).toBe(true)

    // Items load asynchronously -> uncontrolled WorkbenchRail derives first enabled item
    rerender(
      <WorkbenchRail
        data-testid="custom-rail"
        items={SAMPLE_ITEMS}
        showTooltips
        aria-label="Workspace Activities"
        classNames={{ root: 'slot-rail' }}
        className="override-rail"
      />
    )

    const homeBtn = screen.getByRole('button', { name: 'Home' })
    const disabledBtn = screen.getByRole('button', { name: 'Disabled' })
    expect(homeBtn.getAttribute('aria-current')).toBe('page')
    expect(homeBtn.tabIndex).toBe(0)
    // Disabled rail item preserves native title fallback even when showTooltips={true}
    expect(disabledBtn.getAttribute('title')).toBe('Disabled')
  })

  it('sets inert on closed WorkbenchSidebar and guards pointer resize against re-entry, window blur, buttons===0, and lostpointercapture', () => {
    const onWidthChange = vi.fn()
    const { rerender } = render(
      <WorkbenchSidebar
        data-testid="guarded-sidebar"
        open
        defaultWidth={240}
        minWidth={180}
        maxWidth={360}
        onWidthChange={onWidthChange}
      >
        <button type="button">Inner Action</button>
      </WorkbenchSidebar>
    )

    const sidebar = screen.getByTestId('guarded-sidebar')
    const handle = screen.getByRole('separator', { name: 'Resize sidebar' })
    expect(sidebar.hasAttribute('inert')).toBe(false)

    // Re-entry guard: second pointerDown during active drag is ignored
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 240 })
    fireEvent.pointerDown(handle, { pointerId: 2, button: 0, clientX: 300 })
    fireEvent.pointerMove(handle, {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 280
    })
    expect(handle.getAttribute('aria-valuenow')).toBe('280')

    // Window blur cancels drag and restores startWidth (240)
    fireEvent(window, new Event('blur'))
    expect(sidebar.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('240')
    expect(onWidthChange).toHaveBeenLastCalledWith(240)

    // Mouse move with buttons === 0 finishes drag cleanly
    fireEvent.pointerDown(handle, { pointerId: 3, button: 0, clientX: 240 })
    fireEvent.pointerMove(handle, {
      pointerId: 3,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 270
    })
    fireEvent.pointerMove(handle, {
      pointerId: 3,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 310
    })
    expect(sidebar.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('270')

    // onLostPointerCapture clears resizing cleanly
    fireEvent.pointerDown(handle, { pointerId: 4, button: 0, clientX: 270 })
    expect(sidebar.hasAttribute('data-resizing')).toBe(true)
    fireEvent.lostPointerCapture(handle, { pointerId: 4 })
    expect(sidebar.hasAttribute('data-resizing')).toBe(false)

    // Closed sidebar sets both hidden and inert
    rerender(
      <WorkbenchSidebar
        data-testid="guarded-sidebar"
        open={false}
        defaultWidth={240}
        minWidth={180}
        maxWidth={360}
        onWidthChange={onWidthChange}
      >
        <button type="button">Inner Action</button>
      </WorkbenchSidebar>
    )
    const closedSidebar = screen.getByTestId('guarded-sidebar')
    expect(closedSidebar.hasAttribute('hidden')).toBe(true)
    expect(closedSidebar.hasAttribute('inert')).toBe(true)
  })

  it('stamps data-kumi-density="compact" across TabbedWorkbench, SidebarWorkbench, and WorkbenchRail under compact KumiProvider', () => {
    render(
      <KumiProvider density="compact">
        <TabbedWorkbench
          data-testid="compact-tabbed"
          rail={
            <WorkbenchRail data-testid="compact-rail" items={SAMPLE_ITEMS} showTooltips={false} />
          }
        >
          <WorkbenchCanvas>
            <div>Compact Tabbed</div>
          </WorkbenchCanvas>
        </TabbedWorkbench>
        <SidebarWorkbench data-testid="compact-sidebar-shell">
          <div>Compact Sidebar</div>
        </SidebarWorkbench>
      </KumiProvider>
    )

    expect(screen.getByTestId('compact-tabbed').getAttribute('data-kumi-density')).toBe('compact')
    expect(screen.getByTestId('compact-rail').getAttribute('data-kumi-density')).toBe('compact')
    expect(screen.getByTestId('compact-sidebar-shell').getAttribute('data-kumi-density')).toBe(
      'compact'
    )
  })

  it('supports full RTL shell composition with pointer drag widening to the left and structured labels with flat prop compatibility', () => {
    const onWidthChange = vi.fn()
    render(
      <KumiProvider dir="rtl">
        <TabbedWorkbench
          data-testid="rtl-shell"
          rail={
            <WorkbenchRail
              data-testid="rtl-rail"
              items={SAMPLE_ITEMS}
              showTooltips={false}
              labels={{ navigation: 'التنقل الرئيسي' }}
            />
          }
          sidebar={
            <WorkbenchSidebar
              data-testid="rtl-shell-sidebar"
              defaultWidth={240}
              minWidth={180}
              maxWidth={360}
              onWidthChange={onWidthChange}
              labels={{ sidebar: 'الشريط الجانبي', resizeHandle: 'تغيير حجم الشريط' }}
            >
              <span>محتوى</span>
            </WorkbenchSidebar>
          }
        >
          <WorkbenchCanvas>
            <div>مساحة العمل</div>
          </WorkbenchCanvas>
        </TabbedWorkbench>
      </KumiProvider>
    )

    expect(screen.getByRole('navigation', { name: 'التنقل الرئيسي' })).toBe(
      screen.getByTestId('rtl-rail')
    )
    expect(screen.getByRole('complementary', { name: 'الشريط الجانبي' })).toBe(
      screen.getByTestId('rtl-shell-sidebar')
    )

    // In RTL, dragging pointer left (clientX decreases) widens the sidebar
    const handle = screen.getByRole('separator', { name: 'تغيير حجم الشريط' })
    fireEvent.pointerDown(handle, { pointerId: 7, button: 0, clientX: 300 })
    fireEvent.pointerMove(handle, { pointerId: 7, pointerType: 'mouse', buttons: 1, clientX: 260 })
    fireEvent.pointerUp(handle, { pointerId: 7, clientX: 260 })
    expect(handle.getAttribute('aria-valuenow')).toBe('280')
    expect(onWidthChange).toHaveBeenLastCalledWith(280)
  })

  it('omits right panel DOM when rightPanel is absent, boolean false, or closed', () => {
    const show = false
    const { rerender } = render(
      <SidebarWorkbench data-testid="no-right-wb">
        <div>Main</div>
      </SidebarWorkbench>
    )

    const root = screen.getByTestId('no-right-wb')
    expect(root.hasAttribute('data-has-right-panel')).toBe(false)
    expect(root.querySelector('[data-slot="workbench-right-panel"]')).toBeNull()
    expect(root.querySelector('[data-slot="workbench-right-resize-handle"]')).toBeNull()

    rerender(
      <SidebarWorkbench data-testid="no-right-wb" rightPanel={show && <div>Hidden</div>}>
        <div>Main</div>
      </SidebarWorkbench>
    )
    expect(root.hasAttribute('data-has-right-panel')).toBe(false)
    expect(root.querySelector('[data-slot="workbench-right-panel"]')).toBeNull()

    rerender(
      <SidebarWorkbench
        data-testid="no-right-wb"
        rightPanel={<div>Board</div>}
        rightPanelOpen={false}
      >
        <div>Main</div>
      </SidebarWorkbench>
    )
    expect(root.hasAttribute('data-has-right-panel')).toBe(false)
    expect(root.querySelector('[data-slot="workbench-right-panel"]')).toBeNull()
    expect(screen.queryByText('Board')).toBeNull()

    rerender(
      <SidebarWorkbench data-testid="no-right-wb" rightPanel={<div>Board</div>} rightPanelOpen>
        <div>Main</div>
      </SidebarWorkbench>
    )
    expect(root.hasAttribute('data-has-right-panel')).toBe(true)
    expect(root.querySelector('[data-slot="workbench-right-panel"]')).not.toBeNull()
    expect(screen.getByText('Board')).toBeTruthy()

    // Fresh mount with defaultRightPanelOpen={false} starts closed without extra DOM
    render(
      <SidebarWorkbench
        data-testid="default-closed-wb"
        rightPanel={<div>Initially Closed Board</div>}
        defaultRightPanelOpen={false}
      >
        <div>Main</div>
      </SidebarWorkbench>
    )
    const defaultClosed = screen.getByTestId('default-closed-wb')
    expect(defaultClosed.hasAttribute('data-has-right-panel')).toBe(false)
    expect(defaultClosed.querySelector('[data-slot="workbench-right-panel"]')).toBeNull()
    expect(screen.queryByText('Initially Closed Board')).toBeNull()
  })

  it('renders SidebarWorkbench 3rd-pane right panel with LTR pointer/keyboard resize, clamping, double-click reset, and Escape/blur rollback', () => {
    const onRightPanelWidthChange = vi.fn()
    const { rerender } = render(
      <KumiProvider dir="ltr">
        <SidebarWorkbench
          data-testid="three-pane-wb"
          sidebar={<WorkbenchSidebar defaultWidth={240}>Sidebar</WorkbenchSidebar>}
          rightPanel={<div>Tasks Panel</div>}
          onRightPanelWidthChange={onRightPanelWidthChange}
        >
          <WorkbenchCanvas>
            <div>Main Editor</div>
          </WorkbenchCanvas>
        </SidebarWorkbench>
      </KumiProvider>
    )

    const root = screen.getByTestId('three-pane-wb')
    expect(root.hasAttribute('data-has-right-panel')).toBe(true)

    const body = root.querySelector('[data-slot="body"]')
    const panel = root.querySelector('[data-slot="workbench-right-panel"]')
    expect(panel).not.toBeNull()
    expect(panel?.parentElement).toBe(body)
    expect((panel as HTMLElement | null)?.style.width).toBe('340px')
    expect(screen.getByText('Tasks Panel')).toBeTruthy()

    const handle = screen.getByRole('separator', { name: 'Resize right panel' })
    expect(handle.getAttribute('data-slot')).toBe('workbench-right-resize-handle')
    expect(handle.getAttribute('aria-orientation')).toBe('vertical')
    expect(handle.getAttribute('aria-valuemin')).toBe('260')
    expect(handle.getAttribute('aria-valuemax')).toBe('560')
    expect(handle.getAttribute('aria-valuenow')).toBe('340')

    // In LTR, ArrowLeft widens the right panel and ArrowRight narrows it
    fireEvent.keyDown(handle, { key: 'ArrowLeft' })
    expect(handle.getAttribute('aria-valuenow')).toBe('356')
    expect(onRightPanelWidthChange).toHaveBeenLastCalledWith(356)

    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true })
    expect(handle.getAttribute('aria-valuenow')).toBe('404')

    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(handle.getAttribute('aria-valuenow')).toBe('388')

    fireEvent.keyDown(handle, { key: 'End' })
    expect(handle.getAttribute('aria-valuenow')).toBe('560')

    fireEvent.keyDown(handle, { key: 'Home' })
    expect(handle.getAttribute('aria-valuenow')).toBe('260')

    fireEvent.doubleClick(handle)
    expect(handle.getAttribute('aria-valuenow')).toBe('340')

    // In LTR, dragging pointer left (clientX decreases) widens the right panel
    fireEvent.pointerDown(handle, { pointerId: 11, button: 0, clientX: 800 })
    expect(panel?.hasAttribute('data-resizing')).toBe(true)
    expect(handle.hasAttribute('data-resizing')).toBe(true)
    fireEvent.pointerMove(handle, {
      pointerId: 11,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 740
    })
    expect(handle.getAttribute('aria-valuenow')).toBe('400')
    fireEvent.pointerUp(handle, { pointerId: 11, clientX: 740 })
    expect(panel?.hasAttribute('data-resizing')).toBe(false)
    expect(onRightPanelWidthChange).toHaveBeenLastCalledWith(400)

    // Escape cancels active pointer drag and restores startWidth (400)
    fireEvent.pointerDown(handle, { pointerId: 12, button: 0, clientX: 740 })
    fireEvent.pointerMove(handle, {
      pointerId: 12,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 680
    })
    expect(handle.getAttribute('aria-valuenow')).toBe('460')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(panel?.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('400')

    // Window blur cancels active pointer drag and restores startWidth (400)
    fireEvent.pointerDown(handle, { pointerId: 13, button: 0, clientX: 740 })
    fireEvent.pointerMove(handle, {
      pointerId: 13,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 790
    })
    expect(handle.getAttribute('aria-valuenow')).toBe('350')
    fireEvent(window, new Event('blur'))
    expect(panel?.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('400')

    // Disabling rightPanelResizable hides the separator and clears active drag state
    fireEvent.pointerDown(handle, { pointerId: 14, button: 0, clientX: 740 })
    expect(panel?.hasAttribute('data-resizing')).toBe(true)
    rerender(
      <KumiProvider dir="ltr">
        <SidebarWorkbench
          data-testid="three-pane-wb"
          sidebar={<WorkbenchSidebar defaultWidth={240}>Sidebar</WorkbenchSidebar>}
          rightPanel={<div>Tasks Panel</div>}
          rightPanelResizable={false}
          onRightPanelWidthChange={onRightPanelWidthChange}
        >
          <WorkbenchCanvas>
            <div>Main Editor</div>
          </WorkbenchCanvas>
        </SidebarWorkbench>
      </KumiProvider>
    )
    expect(screen.queryByRole('separator', { name: 'Resize right panel' })).toBeNull()
    expect(
      screen
        .getByTestId('three-pane-wb')
        .querySelector('[data-slot="workbench-right-panel"]')
        ?.hasAttribute('data-resizing')
    ).toBe(false)
  })

  it('supports RTL pointer/keyboard resizing, controlled width, custom resize label, and unstyled classNames on SidebarWorkbench right panel', () => {
    const onRightPanelWidthChange = vi.fn()
    const { rerender } = render(
      <KumiProvider dir="rtl">
        <SidebarWorkbench
          data-testid="rtl-right-wb"
          rightPanel={<div>مهام</div>}
          rightPanelWidth={360}
          rightPanelMinWidth={240}
          rightPanelMaxWidth={500}
          rightPanelResizeLabel="تغيير حجم اللوحة اليمنى"
          onRightPanelWidthChange={onRightPanelWidthChange}
        >
          <div>المحتوى</div>
        </SidebarWorkbench>
      </KumiProvider>
    )

    const handle = screen.getByRole('separator', { name: 'تغيير حجم اللوحة اليمنى' })
    expect(handle.getAttribute('aria-valuenow')).toBe('360')

    // In RTL, ArrowRight widens the trailing right panel (which sits on the left edge)
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(onRightPanelWidthChange).toHaveBeenLastCalledWith(376)
    // Controlled width stays 360 until parent updates prop
    expect(handle.getAttribute('aria-valuenow')).toBe('360')

    // In RTL, dragging pointer right (clientX increases) widens the trailing right panel
    fireEvent.pointerDown(handle, { pointerId: 21, button: 0, clientX: 360 })
    fireEvent.pointerMove(handle, {
      pointerId: 21,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 410
    })
    fireEvent.pointerUp(handle, { pointerId: 21, clientX: 410 })
    expect(onRightPanelWidthChange).toHaveBeenLastCalledWith(410)

    // Unstyled mode strips default classes and preserves rightPanel / rightResizeHandle slots
    const onRightPanelOpenChange = vi.fn()
    rerender(
      <div dir="rtl">
        <SidebarWorkbench
          data-testid="rtl-right-wb"
          unstyled
          rightPanel={<div>Plain Panel</div>}
          defaultRightPanelWidth={320}
          onRightPanelOpenChange={onRightPanelOpenChange}
          classNames={{
            root: 'custom-wb-root',
            rightPanel: 'custom-right-panel',
            rightResizeHandle: 'custom-right-handle'
          }}
        >
          <div>Plain Main</div>
        </SidebarWorkbench>
      </div>
    )

    const unstyledRoot = screen.getByTestId('rtl-right-wb')
    expect(unstyledRoot.className).toBe('custom-wb-root')
    expect(unstyledRoot.hasAttribute('data-kumi-scope')).toBe(false)
    expect(unstyledRoot.hasAttribute('onrightpanelopenchange')).toBe(false)
    expect(unstyledRoot.querySelector('[data-slot="workbench-right-panel"]')?.className).toBe(
      'custom-right-panel'
    )
    const unstyledHandle = unstyledRoot.querySelector('[data-slot="workbench-right-resize-handle"]')
    expect(unstyledHandle?.className).toBe('custom-right-handle')
    // DOM dir="rtl" without KumiProvider still widens trailing right panel on ArrowRight
    if (unstyledHandle) {
      fireEvent.keyDown(unstyledHandle, { key: 'ArrowRight' })
    }
    expect(unstyledHandle?.getAttribute('aria-valuenow')).toBe('336')
  })
})
