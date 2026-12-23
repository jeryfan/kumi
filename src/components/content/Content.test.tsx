// Unit tests for @jeryfan/kumi/content (normal props, context menu, 4-direction edge resize, shadow, loading, maximize, file drop, unstyled).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { Content, useContent } from './index.js'

afterEach(cleanup)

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
        maximizable
        onMaximizedChange={onMaximizedChange}
        onFileDrop={onFileDrop}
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

    // Turn off loading and exercise maximize + Escape restore
    rerender(
      <Content
        data-testid="adv-content"
        loading={false}
        maximizable
        onMaximizedChange={onMaximizedChange}
        onFileDrop={onFileDrop}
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
    fireEvent.drop(root, { dataTransfer: { types: ['Files'], files: [file] } })
    expect(root.querySelector('[data-slot="dropOverlay"]')).toBeNull()
    expect(onFileDrop).toHaveBeenCalledWith([file])
  })
})
