// Unit tests for standalone MessageBubble (quotes, image grids, file cards, grouped corners, highlight, lossless inline edit & resend, and unstyled/ref contract).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { MessageBubble, type AgentAttachment, type MessageQuoteRef } from './index.js'

const ORIGINAL_CLIPBOARD_DESCRIPTOR = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function setMockClipboard(clipboard: { writeText?: (text: string) => Promise<void> } | undefined) {
  Object.defineProperty(navigator, 'clipboard', {
    value: clipboard,
    configurable: true,
    writable: true
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  if (ORIGINAL_CLIPBOARD_DESCRIPTOR) {
    Object.defineProperty(navigator, 'clipboard', ORIGINAL_CLIPBOARD_DESCRIPTOR)
  } else {
    Reflect.deleteProperty(navigator, 'clipboard')
  }
  cleanup()
})

function makeImg(id: string, name: string): AgentAttachment {
  return {
    id,
    name,
    mimeType: 'image/png',
    url: `https://example.com/${id}.png`,
    width: 800,
    height: 600
  }
}

describe('MessageBubble', () => {
  it('renders standalone quote card with click handler, sanitized thumbnail, and deleted fallback', () => {
    const onQuoteClick = vi.fn()
    const quote: MessageQuoteRef = {
      messageId: 'orig-1',
      authorName: 'Planner',
      previewText: 'Keep the token layer clean and minimal.',
      thumbnailUrl: 'data:image/png;base64,iVBORw0KGgo='
    }

    const { container, rerender } = render(
      <MessageBubble
        role="user"
        content="Agreed, proceeding with Phase 2."
        quote={quote}
        onQuoteClick={onQuoteClick}
      />
    )

    const root = container.querySelector('[data-slot="bubble-root"]')
    expect(root?.hasAttribute('data-kumi-scope')).toBe(true)

    const quoteBtn = screen.getByRole('button', { name: 'Jump to quoted message: Planner' })
    expect(quoteBtn.textContent).toContain('Planner')
    expect(quoteBtn.textContent).toContain('Keep the token layer clean and minimal.')
    expect(container.querySelector('img.kumi-ai-quote-thumb')?.getAttribute('src')).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    )

    fireEvent.click(quoteBtn)
    expect(onQuoteClick).toHaveBeenCalledWith('orig-1')

    // Deleted quote renders non-interactive muted notice and omits thumbnail
    rerender(
      <MessageBubble
        role="user"
        content="Replying to removed message"
        quote={{ ...quote, deleted: true }}
        onQuoteClick={onQuoteClick}
      />
    )
    expect(screen.queryByRole('button', { name: /Jump to quoted message/i })).toBeNull()
    const deletedBlock = container.querySelector('[data-slot="bubble-quote"]')
    expect(deletedBlock?.getAttribute('data-interactive')).toBe('false')
    expect(deletedBlock?.hasAttribute('data-deleted')).toBe(true)
    expect(screen.getByText('Original message unavailable')).toBeTruthy()
    expect(container.querySelector('img.kumi-ai-quote-thumb')).toBeNull()
  })

  it('renders adaptive 1, 2-4, and 5+ image grids and extension-aware file cards', () => {
    const onPreviewAttachment = vi.fn()

    const { container, rerender } = render(
      <MessageBubble
        role="user"
        content="Single image and files"
        attachments={[
          makeImg('i1', 'hero.png'),
          { id: 'f1', name: 'schema.ts', size: 2048 },
          { id: 'f2', name: 'metrics.csv', size: 1536000 },
          { id: 'f3', name: 'bundle.zip', size: 512, url: 'https://example.com/bundle.zip' },
          { id: 'f4', name: 'spec.pdf', size: 4096 }
        ]}
        onPreviewAttachment={onPreviewAttachment}
      />
    )

    // 1 image -> single adaptive layout
    const singleGrid = container.querySelector('[data-slot="bubble-images"]')
    expect(singleGrid?.getAttribute('data-layout')).toBe('single')
    expect(singleGrid?.getAttribute('data-count')).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: 'Preview hero.png' }))
    expect(onPreviewAttachment).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }))

    // File cards display name, extension, and formatted byte size
    expect(screen.getByText('schema.ts')).toBeTruthy()
    expect(screen.getByText('TS · 2.0 KB')).toBeTruthy()
    expect(screen.getByText('CSV · 1.5 MB')).toBeTruthy()
    expect(screen.getByText('ZIP · 512 B')).toBeTruthy()
    expect(screen.getByText('PDF · 4.0 KB')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open schema.ts' }))
    expect(onPreviewAttachment).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'f1' }))

    // 3 images -> 2-column grid
    rerender(
      <MessageBubble
        role="user"
        attachments={[makeImg('i1', '1.png'), makeImg('i2', '2.png'), makeImg('i3', '3.png')]}
      />
    )
    expect(
      container.querySelector('[data-slot="bubble-images"]')?.getAttribute('data-layout')
    ).toBe('grid-2')

    // 5 images -> 3-column grid
    rerender(
      <MessageBubble
        role="user"
        attachments={[
          makeImg('i1', '1.png'),
          makeImg('i2', '2.png'),
          makeImg('i3', '3.png'),
          makeImg('i4', '4.png'),
          makeImg('i5', '5.png')
        ]}
      />
    )
    expect(
      container.querySelector('[data-slot="bubble-images"]')?.getAttribute('data-layout')
    ).toBe('grid-3')
  })

  it('supports grouped corner positions, assistant bubble style, highlight state, children, and ref/unstyled contract', () => {
    const ref = createRef<HTMLElement>()
    const { container, rerender } = render(
      <MessageBubble
        ref={ref}
        role="assistant"
        assistantStyle="bubble"
        groupPosition="middle"
        highlighted
        authorLabel="Bot"
        content="Middle grouped reply"
      >
        <div data-testid="embedded-child">Child slot</div>
      </MessageBubble>
    )

    expect(ref.current).toBeInstanceOf(HTMLElement)
    expect(ref.current?.getAttribute('data-assistant-style')).toBe('bubble')
    expect(ref.current?.getAttribute('data-group-position')).toBe('middle')
    expect(ref.current?.hasAttribute('data-highlighted')).toBe(true)
    // Middle/last grouped assistant message suppresses redundant header by default
    expect(container.querySelector('[data-slot="bubble-header"]')).toBeNull()
    expect(screen.getByTestId('embedded-child')).toBeTruthy()

    rerender(
      <MessageBubble
        role="user"
        groupPosition="first"
        content="Unstyled check"
        unstyled
        classNames={{ root: 'custom-root', bubble: 'custom-bubble' }}
      />
    )
    const root = container.querySelector('[data-slot="bubble-root"]')
    expect(root?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(root?.className).toBe('custom-root')
    expect(container.querySelector('[data-slot="bubble-surface"]')?.className).toBe('custom-bubble')
  })

  it('performs lossless inline edit & resend preserving quote and attachments (and supports removing/adding)', async () => {
    const onEditSubmit = vi.fn()
    const onQuote = vi.fn()
    const onRegenerate = vi.fn()
    const onCopy = vi.fn()
    setMockClipboard({ writeText: vi.fn().mockResolvedValue(undefined) })

    const initialQuote: MessageQuoteRef = {
      messageId: 'q-1',
      authorName: 'Reviewer',
      previewText: 'Check the SQL migration'
    }
    const initialAttachments: readonly AgentAttachment[] = [
      { id: 'a1', name: 'up.sql', size: 1024 },
      {
        id: 'a2',
        name: 'shot.png',
        kind: 'image',
        thumbnailUrl: 'data:image/png;base64,iVBORw0KGgo='
      }
    ]
    const onAttachEditFiles = vi.fn((files: readonly File[]) =>
      files.map((f, idx) => ({ id: `added-${idx}`, name: f.name, size: f.size }))
    )

    const { container } = render(
      <MessageBubble
        role="user"
        content={'Line one\nLine two'}
        quote={initialQuote}
        attachments={initialAttachments}
        onEditSubmit={onEditSubmit}
        onAttachEditFiles={onAttachEditFiles}
        onQuote={onQuote}
        onRegenerate={onRegenerate}
        onCopy={onCopy}
      />
    )

    // Action bar buttons
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(onCopy).toHaveBeenCalledWith('Line one\nLine two')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    expect(onQuote).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }))
    expect(onRegenerate).toHaveBeenCalledTimes(1)

    // Enter lossless edit mode: preserves raw multi-line text, quote, and all attachments
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const editTextarea = screen.getByRole('textbox', { name: 'Edit' })
    // Why: Narrow HTMLElement returned by testing-library to HTMLTextAreaElement for value check.
    expect((editTextarea as HTMLTextAreaElement).value).toBe('Line one\nLine two')
    expect(screen.getByText('Check the SQL migration')).toBeTruthy()
    expect(screen.getByText('up.sql')).toBeTruthy()
    expect(screen.getByText('shot.png')).toBeTruthy()

    // Save with modified text while leaving quote & attachments untouched -> zero loss!
    fireEvent.change(editTextarea, { target: { value: 'Line one\nLine two updated' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save & Resend' }))

    expect(onEditSubmit).toHaveBeenCalledWith({
      text: 'Line one\nLine two updated',
      attachments: initialAttachments,
      quote: initialQuote
    })

    // Re-open edit mode, remove one attachment + quote, and attach a new file
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove up.sql' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove quote' }))

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(fileInput).not.toBeNull()
    const newFile = new File(['hello'], 'extra.md', { type: 'text/markdown' })
    if (fileInput) {
      fireEvent.change(fileInput, { target: { files: [newFile] } })
    }
    expect(onAttachEditFiles).toHaveBeenCalledWith([newFile])
    expect(screen.getByText('extra.md')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Save & Resend' }))
    expect(onEditSubmit).toHaveBeenLastCalledWith({
      text: 'Line one\nLine two',
      attachments: [initialAttachments[1], { id: 'added-0', name: 'extra.md', size: 5 }],
      quote: null
    })
  })

  it('auto-resizes the borderless inline editor textarea, keeps footer attach available without attachments, and honors custom escapeKey hint', () => {
    const onEditSubmit = vi.fn()
    const onAttachEditFiles = vi.fn()

    const { container } = render(
      <MessageBubble
        role="user"
        defaultEditing
        content="Short note"
        labels={{ escapeKey: 'ESC' }}
        onEditSubmit={onEditSubmit}
        onAttachEditFiles={onAttachEditFiles}
      />
    )

    const root = container.querySelector('[data-slot="bubble-root"]')
    expect(root?.hasAttribute('data-editing')).toBe(true)
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeTruthy()
    expect(container.querySelector('.kumi-ai-edit-hint')?.textContent).toContain('ESC')

    const editTextarea = screen.getByRole('textbox', { name: 'Edit' })
    // Why: Narrow HTMLElement to HTMLTextAreaElement for height/overflow inspection.
    const ta = editTextarea as HTMLTextAreaElement
    Object.defineProperty(ta, 'scrollHeight', { value: 96, configurable: true })
    fireEvent.change(ta, { target: { value: 'Line 1\nLine 2\nLine 3' } })
    expect(ta.style.height).toBe('96px')
    expect(ta.style.overflowY).toBe('hidden')

    Object.defineProperty(ta, 'scrollHeight', { value: 480, configurable: true })
    fireEvent.change(ta, { target: { value: 'Very long text\n'.repeat(30) } })
    expect(ta.style.height).toBe('320px')
    expect(ta.style.overflowY).toBe('auto')

    // Clearing text with zero attachments disables Save & Resend
    fireEvent.change(ta, { target: { value: '   ' } })
    expect(screen.getByRole('button', { name: 'Save & Resend' }).hasAttribute('disabled')).toBe(
      true
    )
  })

  it('preserves textarea caret position on parent re-renders with fresh attachments and contains rejected onAttachEditFiles', async () => {
    const rafCallbacks: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    const unhandled: unknown[] = []
    const onUnhandledRejection = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandledRejection)

    try {
      const rejectedAttach = vi.fn(() => Promise.reject(new Error('Upload service unavailable')))
      const { container, rerender } = render(
        <MessageBubble
          role="user"
          defaultEditing
          content="Hello middle world"
          attachments={[{ id: 'a1', name: 'note.txt', size: 12 }]}
          onEditSubmit={vi.fn()}
          onAttachEditFiles={rejectedAttach}
        />
      )

      // Flush initial edit-entry focus frame -> caret starts at end of content
      const initialFrame = rafCallbacks.shift()
      initialFrame?.(0)

      // Why: Narrow HTMLElement returned by testing-library to HTMLTextAreaElement for selection assertions.
      const ta = screen.getByRole('textbox', { name: 'Edit' }) as HTMLTextAreaElement
      expect(ta.selectionStart).toBe('Hello middle world'.length)

      // User moves caret to the middle and parent re-renders with a fresh attachments array reference
      ta.setSelectionRange(6, 6)
      expect(rafCallbacks).toHaveLength(0)

      rerender(
        <MessageBubble
          role="user"
          defaultEditing
          content="Hello middle world"
          attachments={[{ id: 'a1', name: 'note.txt', size: 12 }]}
          quote={{ messageId: 'q1', authorName: 'User', previewText: 'Fresh ref' }}
          onEditSubmit={vi.fn()}
          onAttachEditFiles={rejectedAttach}
        />
      )

      // No new focus/caret-reset frame was scheduled and caret stays at offset 6
      expect(rafCallbacks).toHaveLength(0)
      expect(ta.selectionStart).toBe(6)
      expect(ta.selectionEnd).toBe(6)

      // Trigger rejected async onAttachEditFiles and verify no unhandledRejection fires
      const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')
      expect(fileInput).not.toBeNull()
      if (fileInput) {
        const f = new File(['bad'], 'fail.bin', { type: 'application/octet-stream' })
        fireEvent.change(fileInput, { target: { files: [f] } })
      }
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(rejectedAttach).toHaveBeenCalledTimes(1)
      expect(unhandled).toHaveLength(0)
    } finally {
      process.off('unhandledRejection', onUnhandledRejection)
    }
  })

  it('handles consecutive grouping positions (single, first, middle, last) and explicit hideHeader override', () => {
    const positions = ['single', 'first', 'middle', 'last'] as const
    const { container, rerender } = render(
      <MessageBubble role="assistant" authorLabel="Guide" groupPosition="single" content="One" />
    )

    for (const pos of positions) {
      rerender(
        <MessageBubble role="assistant" authorLabel="Guide" groupPosition={pos} content="Msg" />
      )
      const root = container.querySelector('[data-slot="bubble-root"]')
      expect(root?.getAttribute('data-group-position')).toBe(pos)
      const header = container.querySelector('[data-slot="bubble-header"]')
      if (pos === 'single' || pos === 'first') {
        expect(header).not.toBeNull()
      } else {
        expect(header).toBeNull()
      }
    }

    // Explicit hideHeader={false} forces header visibility even on middle grouped message
    rerender(
      <MessageBubble
        role="assistant"
        authorLabel="Guide"
        groupPosition="middle"
        hideHeader={false}
        content="Forced header"
      />
    )
    expect(container.querySelector('[data-slot="bubble-header"]')).not.toBeNull()
  })

  it('supports inline edit Cancel via Escape and Save via Ctrl/Cmd+Enter plus controlled editing symmetry', () => {
    const onEditSubmit = vi.fn()
    const onEditingChange = vi.fn()

    const { rerender } = render(
      <MessageBubble
        role="user"
        content="Original text"
        onEditSubmit={onEditSubmit}
        onEditingChange={onEditingChange}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(onEditingChange).toHaveBeenCalledWith(true)
    const editBox = screen.getByRole('textbox', { name: 'Edit' })
    fireEvent.change(editBox, { target: { value: 'Unsaved change' } })
    fireEvent.keyDown(editBox, { key: 'Escape' })
    expect(onEditingChange).toHaveBeenLastCalledWith(false)
    expect(onEditSubmit).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: 'Edit' })).toBeNull()

    // Re-enter edit and submit via Ctrl+Enter
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const editBox2 = screen.getByRole('textbox', { name: 'Edit' })
    fireEvent.change(editBox2, { target: { value: 'Updated via shortcut' } })
    fireEvent.keyDown(editBox2, { key: 'Enter', ctrlKey: true })
    expect(onEditSubmit).toHaveBeenCalledWith({
      text: 'Updated via shortcut',
      attachments: [],
      quote: null
    })

    // Controlled editing={true} invokes onEditingChange(false) on Cancel without self-closing
    rerender(
      <MessageBubble
        role="user"
        content="Controlled"
        editing={true}
        onEditingChange={onEditingChange}
        onEditSubmit={onEditSubmit}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onEditingChange).toHaveBeenLastCalledWith(false)
    expect(screen.getByRole('textbox', { name: 'Edit' })).toBeTruthy()
  })

  it('uses custom copyText, never fakes Copied state when clipboard fails, and honors hideActions', async () => {
    const onCopy = vi.fn()
    setMockClipboard({ writeText: vi.fn().mockRejectedValue(new Error('Clipboard denied')) })

    const { container, rerender } = render(
      <MessageBubble
        role="assistant"
        content="Rendered markdown"
        copyText="Plain copy override"
        onCopy={onCopy}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(onCopy).toHaveBeenCalledWith('Plain copy override')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()

    rerender(<MessageBubble role="assistant" content="No actions" onCopy={onCopy} hideActions />)
    expect(container.querySelector('[data-slot="bubble-actions"]')).toBeNull()
  })

  it('inherits KumiProvider density, supports explicit density prop override, and omits data-kumi-density when unstyled', () => {
    const { container, rerender } = render(
      <KumiProvider density="compact">
        <MessageBubble role="user" content="Compact bubble" />
      </KumiProvider>
    )
    expect(
      container.querySelector('[data-slot="bubble-root"]')?.getAttribute('data-kumi-density')
    ).toBe('compact')

    rerender(
      <KumiProvider density="compact">
        <MessageBubble role="user" content="Comfortable override" density="comfortable" />
      </KumiProvider>
    )
    expect(
      container.querySelector('[data-slot="bubble-root"]')?.getAttribute('data-kumi-density')
    ).toBe('comfortable')

    rerender(
      <KumiProvider density="compact">
        <MessageBubble role="user" content="Headless" density="compact" unstyled />
      </KumiProvider>
    )
    expect(
      container.querySelector('[data-slot="bubble-root"]')?.hasAttribute('data-kumi-density')
    ).toBe(false)
  })

  it('supports collapsibleBody, custom renderMarkdown, footer, actionsStart/actions slots, and system role', () => {
    const { container, rerender } = render(
      <MessageBubble
        role="assistant"
        content="Long assistant output"
        renderMarkdown={(md) => <div data-testid="custom-md">{md.toUpperCase()}</div>}
        collapsibleBody={{ id: 'body-1', collapsed: true, maxHeight: 160 }}
        actionsStart={<span data-testid="lead-act">v1/2</span>}
        actions={<button type="button">Pin</button>}
        footer={<div data-testid="bubble-footer">Sources</div>}
      />
    )

    expect(screen.getByTestId('custom-md').textContent).toBe('LONG ASSISTANT OUTPUT')
    const collapsible = container.querySelector<HTMLElement>('[data-slot="message-body"]')
    expect(collapsible?.id).toBe('body-1')
    expect(collapsible?.hasAttribute('data-collapsed')).toBe(true)
    expect(collapsible?.style.maxHeight).toBe('160px')
    expect(screen.getByTestId('lead-act')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Pin' })).toBeTruthy()
    expect(screen.getByTestId('bubble-footer')).toBeTruthy()

    rerender(<MessageBubble role="system" content="System notice" onCopy={vi.fn()} />)
    expect(container.querySelector('[data-slot="bubble-root"]')?.getAttribute('data-role')).toBe(
      'system'
    )
    expect(container.querySelector('[data-slot="bubble-actions"]')).toBeNull()
  })

  it('enforces allowAttachmentOnlySave={false} and blocks unsafe javascript: image URLs in quotes and attachments', () => {
    const onEditSubmit = vi.fn()
    const { container, rerender } = render(
      <MessageBubble
        role="user"
        defaultEditing
        content=""
        allowAttachmentOnlySave={false}
        attachments={[{ id: 'f1', name: 'doc.pdf', size: 100 }]}
        onEditSubmit={onEditSubmit}
      />
    )

    expect(screen.getByRole('button', { name: 'Save & Resend' }).hasAttribute('disabled')).toBe(
      true
    )

    rerender(
      <MessageBubble
        role="user"
        content="Safe rendering check"
        quote={{
          messageId: 'q-bad',
          authorName: 'Attacker',
          previewText: 'Sneaky',
          thumbnailUrl: 'javascript:alert(1)'
        }}
        attachments={[
          {
            id: 'bad-img',
            name: 'evil.svg',
            kind: 'image',
            url: 'javascript:alert(2)'
          }
        ]}
      />
    )
    expect(container.querySelector('img[src^="javascript:"]')).toBeNull()
  })

  it('renders cleanly during SSR renderToString with quote, attachments, and density', () => {
    const html = renderToString(
      <MessageBubble
        role="user"
        density="compact"
        content="Review the updated design."
        quote={{
          messageId: 'm-0',
          authorName: 'Designer',
          previewText: 'Attached latest spec'
        }}
        attachments={[
          makeImg('img-ssr', 'hero.png'),
          { id: 'file-ssr', name: 'spec.md', size: 2048 }
        ]}
      />
    )
    expect(html).toContain('data-slot="bubble-root"')
    expect(html).toContain('data-kumi-density="compact"')
    expect(html).toContain('Review the updated design.')
    expect(html).toContain('Designer')
    expect(html).toContain('spec.md')
  })
})
