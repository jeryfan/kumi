// Unit tests for Wave 0 shared internal adapters: Portal, DropdownMenu, ContextMenu, and ModalOverlay.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef, useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../provider/index.js'
import {
  ContextMenuAdapter,
  DropdownMenuAdapter,
  ModalOverlayAdapter,
  PopoverAdapter,
  PortalAdapter,
  SelectAdapter,
  SliderAdapter,
  SwitchAdapter,
  TooltipAdapter,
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

describe('Adapter hardening (RTL propagation, detached Portal ref, empty DropdownMenu, PopoverAdapter)', () => {
  it('falls back to document.body when a previously connected PortalAdapter ref host is detached', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const hostRef = createRef<HTMLElement>()
    // Why: test simulates imperative DOM host ref lifecycle before and after detachment.
    ;(hostRef as { current: HTMLElement | null }).current = host

    const { rerender } = render(
      <PortalAdapter container={hostRef}>
        <span data-testid="detachable-portal">Portal Content</span>
      </PortalAdapter>
    )
    expect(host.contains(screen.getByTestId('detachable-portal'))).toBe(true)

    host.remove()
    rerender(
      <PortalAdapter container={hostRef}>
        <span data-testid="detachable-portal">Portal Content Updated</span>
      </PortalAdapter>
    )
    const child = screen.getByTestId('detachable-portal')
    expect(document.body.contains(child)).toBe(true)
    expect(host.contains(child)).toBe(false)
  })

  it('disables empty uncontrolled DropdownMenuAdapter so trigger never sticks in aria-expanded=true', () => {
    render(<DropdownMenuAdapter trigger={<button type="button">Empty Menu</button>} items={[]} />)
    const trigger = screen.getByRole('button', { name: 'Empty Menu' })
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).not.toBe('true')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('propagates dir="rtl" onto portaled scope roots when portalContainer={null}', async () => {
    const { rerender } = render(
      <KumiProvider dir="rtl" portalContainer={null}>
        <PortalAdapter>
          <span data-testid="rtl-portal-child">RTL Portal</span>
        </PortalAdapter>
        <DropdownMenuAdapter
          trigger={<button type="button">RTL Dropdown</button>}
          items={[{ id: 'a', label: 'RTL Action', onSelect: vi.fn() }]}
        />
        <ContextMenuAdapter items={[{ id: 'b', label: 'RTL Context', onSelect: vi.fn() }]}>
          <div data-testid="rtl-ctx-target">Target</div>
        </ContextMenuAdapter>
        <TooltipAdapter label="RTL Tip">
          <button type="button">RTL Tooltip Trigger</button>
        </TooltipAdapter>
      </KumiProvider>
    )

    expect(screen.getByTestId('rtl-portal-child').closest('[dir="rtl"]')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'RTL Dropdown' }))
    const dropdownItem = await screen.findByText('RTL Action')
    expect(dropdownItem.closest('[dir="rtl"]')).not.toBeNull()

    fireEvent.contextMenu(screen.getByTestId('rtl-ctx-target'))
    const ctxItem = await screen.findByText('RTL Context')
    expect(ctxItem.closest('[dir="rtl"]')).not.toBeNull()
    fireEvent.click(ctxItem)

    fireEvent.focus(screen.getByRole('button', { name: 'RTL Tooltip Trigger' }))
    const tip = await screen.findByText('RTL Tip')
    expect(tip.closest('[dir="rtl"]')).not.toBeNull()

    rerender(
      <KumiProvider dir="rtl" portalContainer={null}>
        <ModalOverlayAdapter open onOpenChange={vi.fn()} title="RTL Dialog">
          <span data-testid="rtl-modal-child">Modal Body</span>
        </ModalOverlayAdapter>
      </KumiProvider>
    )
    expect(screen.getByTestId('rtl-modal-child').closest('[dir="rtl"]')).not.toBeNull()
  })

  it('mounts PopoverAdapter as role="dialog" with initialFocus, RTL dir propagation, and Escape close', async () => {
    const { container } = render(<PopoverHarness />)
    const trigger = screen.getByRole('button', { name: 'Open Popover' })
    fireEvent.click(trigger)

    const dialog = await screen.findByRole('dialog', { name: 'Filter Popover' })
    const search = screen.getByLabelText('Popover Search')
    expect(container.querySelector('[data-kumi-portal-host]')?.contains(dialog)).toBe(true)
    expect(dialog.closest('[data-kumi-scope]')).not.toBeNull()
    expect(dialog.closest('[dir="rtl"]')).not.toBeNull()
    await waitFor(() => {
      expect(document.activeElement).toBe(search)
    })

    fireEvent.keyDown(search, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Filter Popover' })).toBeNull()
    })
  })
})

function PopoverHarness(): ReactNode {
  const inputRef = createRef<HTMLInputElement>()
  return (
    <KumiProvider dir="rtl" data-theme="dark">
      <PopoverAdapter
        initialFocus={inputRef}
        ariaLabel="Filter Popover"
        trigger={<button type="button">Open Popover</button>}
      >
        <input ref={inputRef} aria-label="Popover Search" />
      </PopoverAdapter>
    </KumiProvider>
  )
}

describe('SelectAdapter, SwitchAdapter, and SliderAdapter', () => {
  it('renders SelectAdapter options inside KumiProvider portal host and updates value on click', async () => {
    const onValueChange = vi.fn()
    const { container } = render(
      <KumiProvider data-theme="dark">
        <SelectAdapter
          ariaLabel="Model selector"
          value="fast"
          options={[
            { value: 'fast', label: 'Fast', group: 'Core' },
            { value: 'pro', label: 'Pro', badge: '128K', group: 'Core' }
          ]}
          onValueChange={onValueChange}
        />
      </KumiProvider>
    )
    const trigger = screen.getByRole('combobox', { name: 'Model selector' })
    fireEvent.click(trigger)
    const proOption = await screen.findByRole('option', { name: /Pro/ })
    const portalHost = container.querySelector('[data-kumi-portal-host]')
    expect(portalHost?.contains(proOption)).toBe(true)
    fireEvent.pointerDown(proOption)
    fireEvent.pointerUp(proOption)
    fireEvent.click(proOption)
    await waitFor(() => {
      expect(onValueChange).toHaveBeenCalledWith('pro')
    })
  })

  it('toggles SwitchAdapter and updates SliderAdapter via range input change', () => {
    const onCheckedChange = vi.fn()
    const onSliderChange = vi.fn()
    render(
      <div>
        <SwitchAdapter
          ariaLabel="Enable rerank"
          checked={false}
          onCheckedChange={onCheckedChange}
        />
        <SliderAdapter
          ariaLabel="Temperature"
          value={0.2}
          min={0}
          max={1}
          step={0.1}
          onValueChange={onSliderChange}
        />
      </div>
    )
    const sw = screen.getByRole('switch', { name: 'Enable rerank' })
    expect(sw.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(sw)
    expect(onCheckedChange).toHaveBeenCalledWith(true)

    const slider = screen.getByRole('slider', { name: 'Temperature' })
    fireEvent.change(slider, { target: { value: '0.7' } })
    expect(onSliderChange).toHaveBeenCalledWith(0.7)
  })
})

describe('clientUtils & ModalOverlayAdapter RTL', () => {
  it('copyTextToClipboard returns false when clipboard is missing or rejects, and true only on resolve', async () => {
    const { copyTextToClipboard } = await import('./index.js')
    const origClipboard = navigator.clipboard
    try {
      Object.defineProperty(navigator, 'clipboard', {
        value: undefined,
        configurable: true
      })
      expect(await copyTextToClipboard('hello')).toBe(false)

      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
        configurable: true
      })
      expect(await copyTextToClipboard('hello')).toBe(false)

      const writeText = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        configurable: true
      })
      expect(await copyTextToClipboard('hello')).toBe(true)
      expect(writeText).toHaveBeenCalledWith('hello')
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: origClipboard,
        configurable: true
      })
    }
  })

  it('ModalOverlayAdapter does not force dir="ltr" when adapter direction is unset, preserving host RTL', async () => {
    const host = document.createElement('div')
    host.setAttribute('dir', 'rtl')
    document.body.appendChild(host)
    try {
      render(
        <ModalOverlayAdapter open onOpenChange={vi.fn()} title="RTL Dialog" container={host}>
          <span data-testid="rtl-dialog-body">Content</span>
        </ModalOverlayAdapter>
      )
      const body = await screen.findByTestId('rtl-dialog-body')
      const portalEl = body.closest('[data-kumi-scope]')
      expect(portalEl).not.toBeNull()
      expect(portalEl?.getAttribute('dir')).toBeNull()
      expect(portalEl?.closest('[dir="rtl"]')).toBe(host)
    } finally {
      host.remove()
    }
  })
})
