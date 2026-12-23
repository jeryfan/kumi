// Unit tests for Wave 0 shared internal adapters: Portal, DropdownMenu, ContextMenu, and ModalOverlay.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef, useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../provider/index.js'
import {
  ContextMenuAdapter,
  DropdownMenuAdapter,
  ModalOverlayAdapter,
  PortalAdapter,
  type AdapterMenuItem
} from './index.js'

afterEach(() => {
  cleanup()
})

describe('PortalAdapter', () => {
  it('mounts into document.body when container is explicitly null and marks data-kumi-scope', () => {
    render(
      <PortalAdapter container={null}>
        <span data-testid="portal-body-child">Body Portal</span>
      </PortalAdapter>
    )
    const child = screen.getByTestId('portal-body-child')
    expect(document.body.contains(child)).toBe(true)
    expect(child.closest('[data-kumi-scope]')).not.toBeNull()
  })

  it('mounts into a concrete Element container directly', () => {
    const target = document.createElement('div')
    document.body.appendChild(target)
    try {
      render(
        <PortalAdapter container={target}>
          <span data-testid="portal-el-child">Element Portal</span>
        </PortalAdapter>
      )
      const child = screen.getByTestId('portal-el-child')
      expect(target.contains(child)).toBe(true)
    } finally {
      target.remove()
    }
  })

  it('defers first-frame RefObject mounting until useLayoutEffect commits so overlays never escape KumiProvider dark scope', () => {
    const { container } = render(
      <KumiProvider data-theme="dark">
        <PortalAdapter>
          <span data-testid="scoped-portal-child">Scoped Portal</span>
        </PortalAdapter>
      </KumiProvider>
    )
    const providerHost = container.querySelector('[data-kumi-portal-host]')
    const child = screen.getByTestId('scoped-portal-child')
    expect(providerHost).not.toBeNull()
    expect(providerHost?.contains(child)).toBe(true)
    expect(child.closest('[data-theme="dark"]')).not.toBeNull()
  })

  it('falls back to document.body after layout when passed a permanently detached RefObject', () => {
    const emptyRef = createRef<HTMLElement>()
    render(
      <PortalAdapter container={emptyRef}>
        <span data-testid="detached-ref-child">Fallback Portal</span>
      </PortalAdapter>
    )
    const child = screen.getByTestId('detached-ref-child')
    expect(document.body.contains(child)).toBe(true)
  })

  it('omits data-kumi-scope when unstyled is true', () => {
    render(
      <PortalAdapter container={null} unstyled>
        <span data-testid="unstyled-portal-child">Unstyled Portal</span>
      </PortalAdapter>
    )
    const child = screen.getByTestId('unstyled-portal-child')
    expect(child.closest('[data-kumi-scope]')).toBeNull()
  })
})

describe('DropdownMenuAdapter', () => {
  it('opens menu inside KumiProvider portal host, invokes item onSelect, and renders submenus', async () => {
    const onRename = vi.fn()
    const items: readonly AdapterMenuItem[] = [
      { id: 'rename', label: 'Rename', shortcut: 'F2', onSelect: onRename },
      { type: 'separator', id: 'sep-1' },
      {
        type: 'submenu',
        id: 'more',
        label: 'More',
        items: [{ id: 'sub-1', label: 'Sub Action', onSelect: vi.fn() }]
      }
    ]

    const { container } = render(
      <KumiProvider data-theme="dark">
        <DropdownMenuAdapter trigger={<button type="button">Open menu</button>} items={items} />
      </KumiProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const renameItem = await screen.findByText('Rename')
    const portalHost = container.querySelector('[data-kumi-portal-host]')
    expect(portalHost?.contains(renameItem)).toBe(true)
    expect(renameItem.closest('[data-kumi-scope]')).not.toBeNull()

    fireEvent.click(renameItem)
    expect(onRename).toHaveBeenCalledTimes(1)
  })
})

describe('ContextMenuAdapter', () => {
  it('opens on right click inside scoped portal host and calls item onSelect', async () => {
    const onClose = vi.fn()
    const items: readonly AdapterMenuItem[] = [
      { id: 'close', label: 'Close', danger: true, onSelect: onClose }
    ]

    const { container } = render(
      <KumiProvider data-theme="dark">
        <ContextMenuAdapter items={items}>
          <div data-testid="ctx-target">Target</div>
        </ContextMenuAdapter>
      </KumiProvider>
    )

    fireEvent.contextMenu(screen.getByTestId('ctx-target'))
    const closeItem = await screen.findByText('Close')
    const portalHost = container.querySelector('[data-kumi-portal-host]')
    expect(portalHost?.contains(closeItem)).toBe(true)

    fireEvent.click(closeItem)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('does not intercept native contextmenu when disabled is true', () => {
    const onSelect = vi.fn()
    render(
      <ContextMenuAdapter disabled items={[{ id: 'hidden', label: 'Hidden Action', onSelect }]}>
        <div data-testid="native-target">Native Target</div>
      </ContextMenuAdapter>
    )

    const target = screen.getByTestId('native-target')
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    const notCanceled = target.dispatchEvent(event)
    expect(notCanceled).toBe(true)
    expect(event.defaultPrevented).toBe(false)
    expect(screen.queryByText('Hidden Action')).toBeNull()
  })

  it('preserves child DOM node identity without unmount/remount when toggling disabled', () => {
    const items: readonly AdapterMenuItem[] = [{ id: 'copy', label: 'Copy', onSelect: vi.fn() }]

    const { rerender } = render(
      <ContextMenuAdapter disabled={false} items={items}>
        <div data-testid="stable-target">Target</div>
      </ContextMenuAdapter>
    )
    const beforeNode = screen.getByTestId('stable-target')

    rerender(
      <ContextMenuAdapter disabled items={items}>
        <div data-testid="stable-target">Target</div>
      </ContextMenuAdapter>
    )
    const afterDisabledNode = screen.getByTestId('stable-target')
    expect(afterDisabledNode).toBe(beforeNode)

    rerender(
      <ContextMenuAdapter disabled={false} items={items}>
        <div data-testid="stable-target">Target</div>
      </ContextMenuAdapter>
    )
    expect(screen.getByTestId('stable-target')).toBe(beforeNode)
  })

  it('does not open an empty menu popup when items or getItems resolve to empty', () => {
    const onOpenChange = vi.fn()
    const { rerender } = render(
      <ContextMenuAdapter items={[]} onOpenChange={onOpenChange}>
        <div data-testid="empty-static">Static Empty</div>
      </ContextMenuAdapter>
    )

    fireEvent.contextMenu(screen.getByTestId('empty-static'))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onOpenChange).not.toHaveBeenCalled()

    rerender(
      <ContextMenuAdapter getItems={() => []} onOpenChange={onOpenChange}>
        <div data-testid="empty-dynamic">Dynamic Empty</div>
      </ContextMenuAdapter>
    )

    fireEvent.contextMenu(screen.getByTestId('empty-dynamic'))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})

function ModalHarness(): ReactNode {
  const [open, setOpen] = useState(true)
  return (
    <KumiProvider data-theme="dark">
      <button type="button" onClick={() => setOpen(true)}>
        Reopen
      </button>
      <ModalOverlayAdapter open={open} onOpenChange={setOpen} title="Preview Lightbox">
        <button type="button" onClick={() => setOpen(false)}>
          Close Lightbox
        </button>
      </ModalOverlayAdapter>
    </KumiProvider>
  )
}

describe('ModalOverlayAdapter', () => {
  it('renders dialog inside KumiProvider portal host and closes on Escape', async () => {
    const { container } = render(<ModalHarness />)
    const closeBtn = await screen.findByRole('button', { name: 'Close Lightbox' })
    const portalHost = container.querySelector('[data-kumi-portal-host]')
    expect(portalHost?.contains(closeBtn)).toBe(true)
    expect(closeBtn.closest('[data-kumi-scope]')).not.toBeNull()

    fireEvent.keyDown(closeBtn, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Close Lightbox' })).toBeNull()
    })
  })
})

describe('IconButtonAdapter', () => {
  it('passes native title fallback when showTooltip is false', async () => {
    const { IconButtonAdapter } = await import('./index.js')
    render(<IconButtonAdapter label="Split Right" icon={<span>S</span>} showTooltip={false} />)
    const btn = screen.getByRole('button', { name: 'Split Right' })
    expect(btn.getAttribute('title')).toBe('Split Right')
  })
})
