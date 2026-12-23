// Unit tests for @jeryfan/kumi/workbench (TabbedWorkbench, SidebarWorkbench, Rail, Sidebar, TopBar, Canvas, StatusBar).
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
  WorkbenchStatusBar,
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
        statusBar={
          <WorkbenchStatusBar leading={<span>Ready</span>} trailing={<span>UTF-8</span>} />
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
    expect(screen.getByText('Ready')).toBeTruthy()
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
})
