// Unit tests for @jeryfan/kumi/workbench (TabbedWorkbench, SidebarWorkbench, Rail, Sidebar, TopBar, Canvas, Panel, StatusBar, useWorkbench).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  DEFAULT_WORKBENCH_LABELS,
  SidebarWorkbench,
  TabbedWorkbench,
  useWorkbench,
  WorkbenchCanvas,
  WorkbenchPanel,
  WorkbenchRail,
  WorkbenchSidebar,
  WorkbenchStatusBar,
  WorkbenchStatusBarButton,
  WorkbenchStatusBarItem,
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

function ContextInspector() {
  const {
    surface,
    unstyled,
    rightPanelOpen,
    setRightPanelOpen,
    bottomPanelOpen,
    setBottomPanelOpen
  } = useWorkbench()

  return (
    <div>
      <span data-testid="ctx-state">
        {`${surface}|${String(unstyled)}|${String(rightPanelOpen)}|${String(bottomPanelOpen)}`}
      </span>
      <button
        type="button"
        onClick={() => {
          setRightPanelOpen(!rightPanelOpen)
        }}
      >
        Toggle Right
      </button>
      <button
        type="button"
        onClick={() => {
          setBottomPanelOpen(!bottomPanelOpen)
        }}
      >
        Toggle Bottom
      </button>
    </div>
  )
}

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

  it('supports SidebarWorkbench bottomPanel open/collapse, placement beneath main, pointer & keyboard vertical resize, clamp, double-click reset, and Escape/blur rollback', () => {
    const onBottomPanelHeightChange = vi.fn()
    const show = false
    const { rerender } = render(
      <SidebarWorkbench
        data-testid="bottom-sidebar-wb"
        bottomPanel={show && <div>Hidden Bottom</div>}
      >
        <WorkbenchCanvas>
          <div>Editor</div>
        </WorkbenchCanvas>
      </SidebarWorkbench>
    )

    const root = screen.getByTestId('bottom-sidebar-wb')
    expect(root.hasAttribute('data-has-bottom-panel')).toBe(false)
    expect(root.querySelector('[data-slot="workbench-bottom-panel"]')).toBeNull()

    rerender(
      <SidebarWorkbench
        data-testid="bottom-sidebar-wb"
        sidebar={<WorkbenchSidebar defaultWidth={220}>Files</WorkbenchSidebar>}
        rightPanel={<div>Inspector</div>}
        bottomPanel={<div>Terminal Output</div>}
        bottomPanelOpen={false}
        onBottomPanelHeightChange={onBottomPanelHeightChange}
      >
        <WorkbenchCanvas>
          <div>Editor</div>
        </WorkbenchCanvas>
      </SidebarWorkbench>
    )
    expect(root.hasAttribute('data-has-bottom-panel')).toBe(false)
    expect(screen.queryByText('Terminal Output')).toBeNull()

    rerender(
      <SidebarWorkbench
        data-testid="bottom-sidebar-wb"
        sidebar={<WorkbenchSidebar defaultWidth={220}>Files</WorkbenchSidebar>}
        rightPanel={<div>Inspector</div>}
        bottomPanel={<div>Terminal Output</div>}
        defaultBottomPanelHeight={200}
        bottomPanelMinHeight={120}
        bottomPanelMaxHeight={400}
        onBottomPanelHeightChange={onBottomPanelHeightChange}
      >
        <WorkbenchCanvas>
          <div>Editor</div>
        </WorkbenchCanvas>
      </SidebarWorkbench>
    )

    expect(root.hasAttribute('data-has-bottom-panel')).toBe(true)
    const main = root.querySelector('[data-slot="main"]')
    const bottomPanel = root.querySelector('[data-slot="workbench-bottom-panel"]')
    expect(bottomPanel).not.toBeNull()
    expect(bottomPanel?.parentElement).toBe(main)
    expect(bottomPanel instanceof HTMLElement ? bottomPanel.style.height : null).toBe('200px')
    expect(screen.getByRole('region', { name: 'Bottom panel' })).toBe(bottomPanel)

    const handle = screen.getByRole('separator', { name: 'Resize bottom panel' })
    expect(handle.getAttribute('data-slot')).toBe('workbench-bottom-resize-handle')
    expect(handle.getAttribute('aria-orientation')).toBe('horizontal')
    expect(handle.getAttribute('aria-valuemin')).toBe('120')
    expect(handle.getAttribute('aria-valuemax')).toBe('400')
    expect(handle.getAttribute('aria-valuenow')).toBe('200')

    // ArrowUp grows the bottom panel, Shift+ArrowUp uses large step, ArrowDown shrinks
    fireEvent.keyDown(handle, { key: 'ArrowUp' })
    expect(handle.getAttribute('aria-valuenow')).toBe('216')
    expect(onBottomPanelHeightChange).toHaveBeenLastCalledWith(216)

    fireEvent.keyDown(handle, { key: 'ArrowUp', shiftKey: true })
    expect(handle.getAttribute('aria-valuenow')).toBe('264')

    fireEvent.keyDown(handle, { key: 'ArrowDown' })
    expect(handle.getAttribute('aria-valuenow')).toBe('248')

    // Horizontal arrows are ignored on vertical separator
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(handle.getAttribute('aria-valuenow')).toBe('248')

    // End clamps to max, Home clamps to min, double-click resets to defaultSize (200)
    fireEvent.keyDown(handle, { key: 'End' })
    expect(handle.getAttribute('aria-valuenow')).toBe('400')

    fireEvent.keyDown(handle, { key: 'Home' })
    expect(handle.getAttribute('aria-valuenow')).toBe('120')

    fireEvent.doubleClick(handle)
    expect(handle.getAttribute('aria-valuenow')).toBe('200')

    // Dragging pointer UP (clientY decreases) increases bottom panel height; clamps cleanly
    fireEvent.pointerDown(handle, { pointerId: 31, button: 0, clientY: 600 })
    expect(bottomPanel?.hasAttribute('data-resizing')).toBe(true)
    expect(handle.hasAttribute('data-resizing')).toBe(true)
    fireEvent.pointerMove(handle, {
      pointerId: 31,
      pointerType: 'mouse',
      buttons: 1,
      clientY: 540
    })
    expect(handle.getAttribute('aria-valuenow')).toBe('260')
    fireEvent.pointerMove(handle, {
      pointerId: 31,
      pointerType: 'mouse',
      buttons: 1,
      clientY: 100
    })
    expect(handle.getAttribute('aria-valuenow')).toBe('400')
    fireEvent.pointerUp(handle, { pointerId: 31, clientY: 100 })
    expect(bottomPanel?.hasAttribute('data-resizing')).toBe(false)
    expect(onBottomPanelHeightChange).toHaveBeenLastCalledWith(400)

    // Escape cancels active drag and restores startSize (400)
    fireEvent.pointerDown(handle, { pointerId: 32, button: 0, clientY: 400 })
    fireEvent.pointerMove(handle, {
      pointerId: 32,
      pointerType: 'mouse',
      buttons: 1,
      clientY: 520
    })
    expect(handle.getAttribute('aria-valuenow')).toBe('280')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(bottomPanel?.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('400')

    // Window blur cancels active drag and restores startSize (400)
    fireEvent.pointerDown(handle, { pointerId: 33, button: 0, clientY: 400 })
    fireEvent.pointerMove(handle, {
      pointerId: 33,
      pointerType: 'mouse',
      buttons: 1,
      clientY: 480
    })
    expect(handle.getAttribute('aria-valuenow')).toBe('320')
    fireEvent(window, new Event('blur'))
    expect(bottomPanel?.hasAttribute('data-resizing')).toBe(false)
    expect(handle.getAttribute('aria-valuenow')).toBe('400')

    // Disabling bottomPanelResizable mid-drag clears data-resizing and hides handle
    fireEvent.pointerDown(handle, { pointerId: 34, button: 0, clientY: 400 })
    expect(bottomPanel?.hasAttribute('data-resizing')).toBe(true)
    rerender(
      <SidebarWorkbench
        data-testid="bottom-sidebar-wb"
        bottomPanel={<div>Terminal Output</div>}
        bottomPanelResizable={false}
      >
        <WorkbenchCanvas>
          <div>Editor</div>
        </WorkbenchCanvas>
      </SidebarWorkbench>
    )
    expect(screen.queryByRole('separator', { name: 'Resize bottom panel' })).toBeNull()
    expect(
      root.querySelector('[data-slot="workbench-bottom-panel"]')?.hasAttribute('data-resizing')
    ).toBe(false)
  })

  it('supports TabbedWorkbench rightPanel and bottomPanel parity (open/collapse, horizontal & vertical resize, controlled height, and unstyled classNames)', () => {
    const onRightWidthChange = vi.fn()
    const onBottomHeightChange = vi.fn()

    const { rerender } = render(
      <KumiProvider dir="ltr">
        <TabbedWorkbench
          data-testid="full-tabbed-wb"
          surface="flat"
          topBar={<WorkbenchTopBar center={<span>Editor Tabs</span>} />}
          sidebar={<WorkbenchSidebar defaultWidth={220}>Tree</WorkbenchSidebar>}
          rightPanel={<div>AI Assistant</div>}
          defaultRightPanelWidth={320}
          rightPanelMinWidth={240}
          rightPanelMaxWidth={500}
          onRightPanelWidthChange={onRightWidthChange}
          bottomPanel={<div>Problems</div>}
          bottomPanelHeight={180}
          bottomPanelMinHeight={100}
          bottomPanelMaxHeight={360}
          bottomPanelLabel="Diagnostics"
          bottomPanelResizeLabel="Resize diagnostics"
          onBottomPanelHeightChange={onBottomHeightChange}
        >
          <WorkbenchCanvas>
            <div>Code Editor</div>
          </WorkbenchCanvas>
        </TabbedWorkbench>
      </KumiProvider>
    )

    const root = screen.getByTestId('full-tabbed-wb')
    expect(root.hasAttribute('data-has-right-panel')).toBe(true)
    expect(root.hasAttribute('data-has-bottom-panel')).toBe(true)

    const body = root.querySelector('[data-slot="body"]')
    const main = root.querySelector('[data-slot="main"]')
    const rightPanel = root.querySelector('[data-slot="workbench-right-panel"]')
    const bottomPanel = root.querySelector('[data-slot="workbench-bottom-panel"]')
    expect(rightPanel?.parentElement).toBe(body)
    expect(bottomPanel?.parentElement).toBe(main)
    expect(screen.getByRole('region', { name: 'Diagnostics' })).toBe(bottomPanel)

    // Horizontal resize on TabbedWorkbench rightPanel
    const rightHandle = screen.getByRole('separator', { name: 'Resize right panel' })
    expect(rightHandle.getAttribute('aria-valuenow')).toBe('320')
    fireEvent.pointerDown(rightHandle, { pointerId: 41, button: 0, clientX: 900 })
    fireEvent.pointerMove(rightHandle, {
      pointerId: 41,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 840
    })
    fireEvent.pointerUp(rightHandle, { pointerId: 41, clientX: 840 })
    expect(rightHandle.getAttribute('aria-valuenow')).toBe('380')
    expect(onRightWidthChange).toHaveBeenLastCalledWith(380)

    fireEvent.doubleClick(rightHandle)
    expect(rightHandle.getAttribute('aria-valuenow')).toBe('320')

    // Controlled vertical resize on TabbedWorkbench bottomPanel
    const bottomHandle = screen.getByRole('separator', { name: 'Resize diagnostics' })
    expect(bottomHandle.getAttribute('aria-valuenow')).toBe('180')
    fireEvent.keyDown(bottomHandle, { key: 'ArrowUp' })
    expect(onBottomHeightChange).toHaveBeenLastCalledWith(196)
    // Controlled height stays 180 until parent updates prop
    expect(bottomHandle.getAttribute('aria-valuenow')).toBe('180')

    fireEvent.pointerDown(bottomHandle, { pointerId: 42, button: 0, clientY: 500 })
    fireEvent.pointerMove(bottomHandle, {
      pointerId: 42,
      pointerType: 'mouse',
      buttons: 1,
      clientY: 450
    })
    fireEvent.pointerUp(bottomHandle, { pointerId: 42, clientY: 450 })
    expect(onBottomHeightChange).toHaveBeenLastCalledWith(230)

    // Collapsing both panels removes their DOM cleanly
    rerender(
      <KumiProvider dir="ltr">
        <TabbedWorkbench
          data-testid="full-tabbed-wb"
          rightPanel={<div>AI Assistant</div>}
          rightPanelOpen={false}
          bottomPanel={<div>Problems</div>}
          bottomPanelOpen={false}
        >
          <div>Code Editor</div>
        </TabbedWorkbench>
      </KumiProvider>
    )
    expect(root.hasAttribute('data-has-right-panel')).toBe(false)
    expect(root.hasAttribute('data-has-bottom-panel')).toBe(false)
    expect(screen.queryByText('AI Assistant')).toBeNull()
    expect(screen.queryByText('Problems')).toBeNull()

    // Unstyled TabbedWorkbench preserves custom slot classNames for right/bottom/statusBar
    rerender(
      <TabbedWorkbench
        data-testid="full-tabbed-wb"
        unstyled
        rightPanel={<div>R</div>}
        bottomPanel={<div>B</div>}
        statusBar={<div>S</div>}
        classNames={{
          root: 'u-root',
          rightPanel: 'u-right',
          rightResizeHandle: 'u-right-handle',
          bottomPanel: 'u-bottom',
          bottomResizeHandle: 'u-bottom-handle',
          statusBar: 'u-status'
        }}
      >
        <div>Main</div>
      </TabbedWorkbench>
    )
    const unstyledRoot = screen.getByTestId('full-tabbed-wb')
    expect(unstyledRoot.className).toBe('u-root')
    expect(unstyledRoot.querySelector('[data-slot="workbench-right-panel"]')?.className).toBe(
      'u-right'
    )
    expect(
      unstyledRoot.querySelector('[data-slot="workbench-right-resize-handle"]')?.className
    ).toBe('u-right-handle')
    expect(unstyledRoot.querySelector('[data-slot="workbench-bottom-panel"]')?.className).toBe(
      'u-bottom'
    )
    expect(
      unstyledRoot.querySelector('[data-slot="workbench-bottom-resize-handle"]')?.className
    ).toBe('u-bottom-handle')
    expect(unstyledRoot.querySelector('[data-slot="status-bar-slot"]')?.className).toBe('u-status')
  })

  it('renders WorkbenchStatusBar inside SidebarWorkbench and TabbedWorkbench with item/button helpers, custom role, and compact density', () => {
    const statusRef = createRef<HTMLElement>()
    const onBranchClick = vi.fn()
    const show = false

    const { rerender } = render(
      <KumiProvider density="compact">
        <SidebarWorkbench
          data-testid="status-sidebar-wb"
          statusBar={
            <WorkbenchStatusBar
              ref={statusRef}
              leading={
                <WorkbenchStatusBarButton
                  icon={<span>G</span>}
                  active
                  tone="info"
                  onClick={onBranchClick}
                >
                  main
                </WorkbenchStatusBarButton>
              }
              center={<WorkbenchStatusBarItem tone="success">Ready</WorkbenchStatusBarItem>}
              trailing={
                <>
                  <WorkbenchStatusBarItem>Ln 42, Col 8</WorkbenchStatusBarItem>
                  <WorkbenchStatusBarItem icon={<span>U</span>}>UTF-8</WorkbenchStatusBarItem>
                </>
              }
            />
          }
        >
          <div>Workspace</div>
        </SidebarWorkbench>
      </KumiProvider>
    )

    const root = screen.getByTestId('status-sidebar-wb')
    expect(root.hasAttribute('data-has-status-bar')).toBe(true)
    const statusSlot = root.querySelector('[data-slot="status-bar-slot"]')
    expect(statusSlot?.parentElement).toBe(root)

    const statusBar = screen.getByRole('contentinfo', { name: 'Status bar' })
    expect(statusRef.current).toBe(statusBar)
    expect(statusBar.tagName).toBe('FOOTER')
    expect(statusBar.hasAttribute('data-kumi-scope')).toBe(true)
    expect(statusBar.getAttribute('data-kumi-density')).toBe('compact')

    const branchBtn = screen.getByRole('button', { name: 'main' })
    expect(branchBtn.hasAttribute('data-active')).toBe(true)
    expect(branchBtn.getAttribute('data-tone')).toBe('info')
    fireEvent.click(branchBtn)
    expect(onBranchClick).toHaveBeenCalledTimes(1)

    expect(screen.getByText('Ready').getAttribute('data-tone')).toBe('success')
    expect(screen.getByText('Ln 42, Col 8')).toBeTruthy()
    expect(screen.getByText('UTF-8')).toBeTruthy()

    // Supports custom role override, ignores boolean false slots, and works in TabbedWorkbench
    rerender(
      <TabbedWorkbench
        data-testid="status-tabbed-wb"
        statusBar={
          <WorkbenchStatusBar
            role="status"
            ariaLabel="Editor status"
            leading={show && <span>Hidden</span>}
            center={show && <span>Hidden</span>}
            trailing={<span>TypeScript</span>}
          />
        }
      >
        <div>Editor</div>
      </TabbedWorkbench>
    )

    const tabbedRoot = screen.getByTestId('status-tabbed-wb')
    expect(tabbedRoot.hasAttribute('data-has-status-bar')).toBe(true)
    const customStatus = screen.getByRole('status', { name: 'Editor status' })
    expect(customStatus.querySelector('[data-slot="status-bar-leading"]')).toBeNull()
    expect(customStatus.querySelector('[data-slot="status-bar-center"]')).toBeNull()
    expect(customStatus.querySelector('[data-slot="status-bar-trailing"]')?.textContent).toBe(
      'TypeScript'
    )
  })

  it('renders WorkbenchPanel with structured header (icon, title, badge, tabs, actions, close), footer, custom header override, and unstyled mode', () => {
    const panelRef = createRef<HTMLElement>()
    const onClose = vi.fn()

    const { rerender } = render(
      <WorkbenchPanel
        ref={panelRef}
        data-testid="aux-panel"
        icon={<span>I</span>}
        title="Diagnostics"
        badge={3}
        tabs={
          <div role="tablist">
            <button type="button" role="tab">
              Problems
            </button>
            <button type="button" role="tab">
              Output
            </button>
          </div>
        }
        actions={<button type="button">Clear</button>}
        onClose={onClose}
        closeLabel="Close diagnostics"
        footer={<span>3 issues found</span>}
      >
        <div>Panel Body Content</div>
      </WorkbenchPanel>
    )

    const panel = screen.getByRole('region', { name: 'Diagnostics' })
    expect(panelRef.current).toBe(panel)
    expect(panel.hasAttribute('data-kumi-scope')).toBe(true)
    expect(panel.querySelector('[data-slot="panel-icon"]')?.textContent).toBe('I')
    expect(panel.querySelector('[data-slot="panel-title"]')?.textContent).toBe('Diagnostics')
    expect(panel.querySelector('[data-slot="panel-badge"]')?.textContent).toBe('3')
    expect(panel.querySelector('[data-slot="panel-tabs"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy()
    expect(panel.querySelector('[data-slot="panel-body"]')?.textContent).toBe('Panel Body Content')
    expect(panel.querySelector('[data-slot="panel-footer"]')?.textContent).toBe('3 issues found')

    const closeBtn = screen.getByRole('button', { name: 'Close diagnostics' })
    fireEvent.click(closeBtn)
    expect(onClose).toHaveBeenCalledTimes(1)

    // Custom header override replaces structured header
    rerender(
      <WorkbenchPanel
        data-testid="aux-panel"
        title="Ignored Title"
        header={<div>Custom Header Bar</div>}
        ariaLabel="Custom Panel"
      >
        <div>Body</div>
      </WorkbenchPanel>
    )
    expect(screen.getByRole('region', { name: 'Custom Panel' })).toBeTruthy()
    expect(screen.getByText('Custom Header Bar')).toBeTruthy()
    expect(screen.queryByText('Ignored Title')).toBeNull()
    expect(screen.getByTestId('aux-panel').querySelector('[data-slot="panel-footer"]')).toBeNull()

    // Unstyled mode strips default classes while preserving slot classNames and accessible close button
    rerender(
      <WorkbenchPanel
        data-testid="aux-panel"
        unstyled
        title="Plain"
        onClose={onClose}
        classNames={{
          root: 'p-root',
          header: 'p-header',
          title: 'p-title',
          closeButton: 'p-close',
          body: 'p-body'
        }}
      >
        <div>Plain Body</div>
      </WorkbenchPanel>
    )
    const unstyledPanel = screen.getByTestId('aux-panel')
    expect(unstyledPanel.hasAttribute('data-kumi-scope')).toBe(false)
    expect(unstyledPanel.className).toBe('p-root')
    expect(unstyledPanel.querySelector('[data-slot="panel-header"]')?.className).toBe('p-header')
    expect(unstyledPanel.querySelector('[data-slot="panel-title"]')?.className).toBe('p-title')
    expect(unstyledPanel.querySelector('[data-slot="panel-close"]')?.className).toBe('p-close')
    expect(unstyledPanel.querySelector('[data-slot="panel-body"]')?.className).toBe('p-body')
    expect(unstyledPanel.querySelector('.kumi-icon-btn')).toBeNull()
  })

  it('renders WorkbenchSidebar structured title and headerActions while preserving custom header override precedence', () => {
    const { rerender } = render(
      <WorkbenchSidebar
        data-testid="titled-sidebar"
        title="Explorer"
        headerActions={<button type="button">New File</button>}
        classNames={{
          header: 'custom-sb-header',
          title: 'custom-sb-title',
          headerActions: 'custom-sb-actions'
        }}
      >
        <div>Tree Items</div>
      </WorkbenchSidebar>
    )

    const sidebar = screen.getByTestId('titled-sidebar')
    const header = sidebar.querySelector('[data-slot="sidebar-header"]')
    expect(header?.hasAttribute('data-structured')).toBe(true)
    expect(header?.className).toContain('kumi-workbench-sidebar-header')
    expect(header?.className).toContain('custom-sb-header')

    const title = sidebar.querySelector('[data-slot="sidebar-title"]')
    expect(title?.textContent).toBe('Explorer')
    expect(title?.className).toContain('custom-sb-title')

    const actions = sidebar.querySelector('[data-slot="sidebar-header-actions"]')
    expect(actions?.className).toContain('custom-sb-actions')
    expect(screen.getByRole('button', { name: 'New File' })).toBeTruthy()

    // Explicit header prop overrides title & headerActions
    rerender(
      <WorkbenchSidebar
        data-testid="titled-sidebar"
        title="Ignored"
        headerActions={<button type="button">Ignored Action</button>}
        header={<span>Custom Sidebar Header</span>}
      >
        <div>Tree Items</div>
      </WorkbenchSidebar>
    )
    const customHeader = screen
      .getByTestId('titled-sidebar')
      .querySelector('[data-slot="sidebar-header"]')
    expect(customHeader?.hasAttribute('data-structured')).toBe(false)
    expect(screen.getByText('Custom Sidebar Header')).toBeTruthy()
    expect(screen.queryByText('Ignored')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ignored Action' })).toBeNull()
  })

  it('exposes live surface, unstyled, and auxiliary panel toggle controls via useWorkbench() in both shells and safe defaults standalone', () => {
    // Standalone defaults outside any shell
    const { unmount } = render(<ContextInspector />)
    expect(screen.getByTestId('ctx-state').textContent).toBe('framed|false|false|false')
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Right' }))
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Bottom' }))
    expect(screen.getByTestId('ctx-state').textContent).toBe('framed|false|false|false')
    unmount()

    // Inside SidebarWorkbench: uncontrolled toggling + callback notification
    const onRightOpenChange = vi.fn()
    const onBottomOpenChange = vi.fn()
    const { unmount: unmountSidebar } = render(
      <SidebarWorkbench
        surface="flat"
        rightPanel={<div>Right Content</div>}
        defaultRightPanelOpen
        onRightPanelOpenChange={onRightOpenChange}
        bottomPanel={<div>Bottom Content</div>}
        defaultBottomPanelOpen={false}
        onBottomPanelOpenChange={onBottomOpenChange}
        statusBar={<WorkbenchStatusBar trailing={<ContextInspector />} />}
      >
        <div>Main</div>
      </SidebarWorkbench>
    )

    expect(screen.getByTestId('ctx-state').textContent).toBe('flat|false|true|false')
    expect(screen.getByText('Right Content')).toBeTruthy()
    expect(screen.queryByText('Bottom Content')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Toggle Right' }))
    expect(onRightOpenChange).toHaveBeenLastCalledWith(false)
    expect(screen.getByTestId('ctx-state').textContent).toBe('flat|false|false|false')
    expect(screen.queryByText('Right Content')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Toggle Bottom' }))
    expect(onBottomOpenChange).toHaveBeenLastCalledWith(true)
    expect(screen.getByTestId('ctx-state').textContent).toBe('flat|false|false|true')
    expect(screen.getByText('Bottom Content')).toBeTruthy()
    unmountSidebar()

    // Inside TabbedWorkbench: unstyled propagation + panel toggling
    render(
      <TabbedWorkbench
        surface="framed"
        unstyled
        rightPanel={<div>Tabbed Right</div>}
        bottomPanel={<div>Tabbed Bottom</div>}
      >
        <ContextInspector />
      </TabbedWorkbench>
    )
    expect(screen.getByTestId('ctx-state').textContent).toBe('framed|true|true|true')
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Bottom' }))
    expect(screen.getByTestId('ctx-state').textContent).toBe('framed|true|true|false')
    expect(screen.queryByText('Tabbed Bottom')).toBeNull()
  })

  it('emits aria-pressed on WorkbenchStatusBarButton only when active prop is explicitly provided', () => {
    render(
      <WorkbenchStatusBar
        leading={
          <>
            <WorkbenchStatusBarButton active>Pinned</WorkbenchStatusBarButton>
            <WorkbenchStatusBarButton active={false}>Auto Save</WorkbenchStatusBarButton>
            <WorkbenchStatusBarButton>Plain Action</WorkbenchStatusBarButton>
          </>
        }
      />
    )

    expect(screen.getByRole('button', { name: 'Pinned' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Auto Save' }).getAttribute('aria-pressed')).toBe(
      'false'
    )
    expect(screen.getByRole('button', { name: 'Plain Action' }).hasAttribute('aria-pressed')).toBe(
      false
    )
  })

  it('enforces at most one aria-current="page" across WorkbenchRail primary and footer sections', () => {
    const { container, rerender } = render(
      <WorkbenchRail
        items={SAMPLE_ITEMS}
        activeId="home"
        activeFooterId="settings"
        showTooltips={false}
        footerItems={[
          { id: 'settings', label: 'Settings', icon: <span>G</span> },
          { id: 'profile', label: 'Profile', icon: <span>P</span>, active: true }
        ]}
      />
    )

    // Strictly one element across both primary and footer sections carries aria-current="page"
    const currentItems = container.querySelectorAll('[aria-current="page"]')
    expect(currentItems).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBeNull()
    expect(screen.getByRole('button', { name: 'Settings' }).getAttribute('aria-current')).toBe(
      'page'
    )
    expect(screen.getByRole('button', { name: 'Profile' }).getAttribute('aria-current')).toBeNull()

    // Clearing active footer restores aria-current="page" to the active primary item
    rerender(
      <WorkbenchRail
        items={SAMPLE_ITEMS}
        activeId="files"
        activeFooterId={null}
        showTooltips={false}
        footerItems={[
          { id: 'settings', label: 'Settings', icon: <span>G</span> },
          { id: 'profile', label: 'Profile', icon: <span>P</span> }
        ]}
      />
    )
    expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Files' }).getAttribute('aria-current')).toBe('page')
  })

  it('caches drag-start bounds in useResizablePane with zero getComputedStyle calls or redundant clamped commits on pointermove', () => {
    const onWidthChange = vi.fn()
    render(
      <WorkbenchSidebar
        open
        defaultWidth={280}
        minWidth={200}
        maxWidth={300}
        onWidthChange={onWidthChange}
      >
        <div>Body</div>
      </WorkbenchSidebar>
    )

    const handle = screen.getByRole('separator', { name: 'Resize sidebar' })
    const computedSpy = vi.spyOn(window, 'getComputedStyle')
    try {
      fireEvent.pointerDown(handle, { pointerId: 21, button: 0, clientX: 280 })
      expect(computedSpy).toHaveBeenCalledTimes(1)

      // Move to maxWidth (300) once, then continue moving past maxWidth -> zero extra layout reads or duplicate commits
      fireEvent.pointerMove(handle, {
        pointerId: 21,
        pointerType: 'mouse',
        buttons: 1,
        clientX: 310
      })
      fireEvent.pointerMove(handle, {
        pointerId: 21,
        pointerType: 'mouse',
        buttons: 1,
        clientX: 360
      })
      fireEvent.pointerMove(handle, {
        pointerId: 21,
        pointerType: 'mouse',
        buttons: 1,
        clientX: 420
      })
      fireEvent.pointerUp(handle, { pointerId: 21, clientX: 420 })

      expect(computedSpy).toHaveBeenCalledTimes(1)
      expect(onWidthChange).toHaveBeenCalledTimes(1)
      expect(onWidthChange).toHaveBeenLastCalledWith(300)
    } finally {
      computedSpy.mockRestore()
    }
  })

  it('supports DEFAULT_WORKBENCH_LABELS and labels prop on TabbedWorkbench and SidebarWorkbench while preserving explicit prop overrides', () => {
    expect(DEFAULT_WORKBENCH_LABELS.rightPanel).toBe('Right panel')
    expect(DEFAULT_WORKBENCH_LABELS.bottomPanel).toBe('Bottom panel')

    const { rerender } = render(
      <TabbedWorkbench
        rightPanel={<div>Inspector</div>}
        bottomPanel={<div>Console</div>}
        labels={{
          rightPanel: 'Inspecteur',
          rightPanelResizeHandle: 'Redimensionner le panneau droit',
          bottomPanel: 'Sortie',
          bottomPanelResizeHandle: 'Redimensionner le panneau inférieur'
        }}
      >
        <WorkbenchCanvas>Main</WorkbenchCanvas>
      </TabbedWorkbench>
    )

    expect(screen.getByRole('complementary', { name: 'Inspecteur' })).toBeTruthy()
    expect(screen.getByRole('separator', { name: 'Redimensionner le panneau droit' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Sortie' })).toBeTruthy()
    expect(
      screen.getByRole('separator', { name: 'Redimensionner le panneau inférieur' })
    ).toBeTruthy()

    rerender(
      <SidebarWorkbench
        rightPanel={<div>Inspector</div>}
        rightPanelLabel="Explicit Right"
        bottomPanel={<div>Console</div>}
        labels={{
          rightPanel: 'Fallback Right',
          bottomPanel: 'Translated Bottom'
        }}
      >
        <WorkbenchCanvas>Main</WorkbenchCanvas>
      </SidebarWorkbench>
    )

    expect(screen.getByRole('complementary', { name: 'Explicit Right' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Translated Bottom' })).toBeTruthy()
  })

  it('forwards ref, rest attributes, and data-kumi-scope on WorkbenchStatusBarItem and WorkbenchStatusBarButton', () => {
    const itemRef = createRef<HTMLSpanElement>()
    const buttonRef = createRef<HTMLButtonElement>()

    const { rerender } = render(
      <WorkbenchStatusBar
        leading={
          <>
            <WorkbenchStatusBarItem ref={itemRef} data-testid="sb-item" data-branch="main">
              main
            </WorkbenchStatusBarItem>
            <WorkbenchStatusBarButton ref={buttonRef} data-testid="sb-btn" data-action="sync">
              Sync
            </WorkbenchStatusBarButton>
          </>
        }
      />
    )

    expect(itemRef.current).toBe(screen.getByTestId('sb-item'))
    expect(itemRef.current?.getAttribute('data-branch')).toBe('main')
    expect(itemRef.current?.hasAttribute('data-kumi-scope')).toBe(true)

    expect(buttonRef.current).toBe(screen.getByTestId('sb-btn'))
    expect(buttonRef.current?.getAttribute('data-action')).toBe('sync')
    expect(buttonRef.current?.hasAttribute('data-kumi-scope')).toBe(true)

    rerender(
      <WorkbenchStatusBar
        unstyled
        leading={
          <>
            <WorkbenchStatusBarItem ref={itemRef} data-testid="sb-item">
              main
            </WorkbenchStatusBarItem>
            <WorkbenchStatusBarButton ref={buttonRef} data-testid="sb-btn">
              Sync
            </WorkbenchStatusBarButton>
          </>
        }
      />
    )

    expect(itemRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(buttonRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
  })

  it('supports symmetric defaultOpen and onOpenChange alongside controlled open on WorkbenchSidebar', () => {
    const onOpenChange = vi.fn()
    const { rerender } = render(
      <WorkbenchSidebar data-testid="uncontrolled-sb" defaultOpen={false}>
        <span>Hidden initially</span>
      </WorkbenchSidebar>
    )

    const initialClosed = screen.getByTestId('uncontrolled-sb')
    expect(initialClosed.getAttribute('data-state')).toBe('closed')
    expect(initialClosed.hasAttribute('hidden')).toBe(true)

    rerender(
      <WorkbenchSidebar key="open-sb" data-testid="open-sb" defaultOpen onOpenChange={onOpenChange}>
        <span>Visible initially</span>
      </WorkbenchSidebar>
    )

    const openSidebar = screen.getByTestId('open-sb')
    expect(openSidebar.getAttribute('data-state')).toBe('open')
    const separator = screen.getByRole('separator', { name: 'Resize sidebar' })
    fireEvent.keyDown(separator, { key: 'Enter' })

    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(openSidebar.getAttribute('data-state')).toBe('closed')
    expect(openSidebar.hasAttribute('hidden')).toBe(true)
  })

  it('renders TabbedWorkbench and SidebarWorkbench cleanly during SSR renderToString', () => {
    const tabbedHtml = renderToString(
      <TabbedWorkbench
        topBar={<WorkbenchTopBar leading={<span>Brand</span>} />}
        rail={<WorkbenchRail items={SAMPLE_ITEMS} defaultActiveId="home" />}
        sidebar={<WorkbenchSidebar title="Explorer">Files</WorkbenchSidebar>}
        rightPanel={<WorkbenchPanel title="Inspector">Details</WorkbenchPanel>}
        bottomPanel={<WorkbenchPanel title="Terminal">Logs</WorkbenchPanel>}
        statusBar={
          <WorkbenchStatusBar leading={<WorkbenchStatusBarItem>UTF-8</WorkbenchStatusBarItem>} />
        }
      >
        <WorkbenchCanvas>SSR Tabbed Body</WorkbenchCanvas>
      </TabbedWorkbench>
    )
    expect(tabbedHtml).toContain('SSR Tabbed Body')
    expect(tabbedHtml).toContain('data-kumi-scope')

    const sidebarHtml = renderToString(
      <SidebarWorkbench sidebar={<WorkbenchSidebar title="Nav">Links</WorkbenchSidebar>}>
        <WorkbenchCanvas>SSR Sidebar Body</WorkbenchCanvas>
      </SidebarWorkbench>
    )
    expect(sidebarHtml).toContain('SSR Sidebar Body')
    expect(sidebarHtml).toContain('data-workbench="sidebar"')
  })
})
