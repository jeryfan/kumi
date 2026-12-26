// Unit tests for PromptComposer dual-form compact/expanded adaptation, quote preview bar, + action menu, voice states, and toolbar slots.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PromptComposer } from './index.js'

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
})

describe('PromptComposer Phase 2 upgrades', () => {
  it('renders a compact pill at rest, expands on focus, keeps focus, and collapses on empty blur', () => {
    const onExpandedChange = vi.fn()
    const onVoiceToggle = vi.fn()
    const onAttachFiles = vi.fn()

    const { container } = render(
      <PromptComposer
        layout="compact"
        onExpandedChange={onExpandedChange}
        onVoiceToggle={onVoiceToggle}
        onAttachFiles={onAttachFiles}
        toolbarStart={<span>Custom start</span>}
        toolbarEnd={<span>Custom end</span>}
      />
    )

    const root = container.querySelector<HTMLElement>('[data-slot="composer-root"]')
    expect(root?.getAttribute('data-layout')).toBe('compact')
    expect(root?.hasAttribute('data-expanded')).toBe(false)
    expect(container.querySelector('[data-slot="composer-footer"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Voice input' })).toBeTruthy()

    // Focus input -> smoothly expands into full composer card without losing textarea node
    const textarea = screen.getByRole('textbox', { name: 'Message input' })
    fireEvent.focus(textarea)
    expect(root?.getAttribute('data-layout')).toBe('expanded')
    expect(root?.hasAttribute('data-expanded')).toBe(true)
    expect(container.querySelector('[data-slot="composer-footer"]')).not.toBeNull()
    expect(screen.getByText('Custom start')).toBeTruthy()
    expect(screen.getByText('Custom end')).toBeTruthy()
    expect(onExpandedChange).toHaveBeenCalledWith(true)

    // Blur while empty -> collapses back to compact pill
    fireEvent.blur(textarea, { relatedTarget: null })
    expect(root?.getAttribute('data-layout')).toBe('compact')
    expect(onExpandedChange).toHaveBeenLastCalledWith(false)

    // Focus, type text, then blur -> remains expanded because content is non-empty
    fireEvent.focus(textarea)
    fireEvent.change(textarea, { target: { value: 'Draft in progress' } })
    fireEvent.blur(textarea, { relatedTarget: null })
    expect(root?.getAttribute('data-layout')).toBe('expanded')
  })

  it('shows Stop button in compact pill while streaming and supports controlled expanded prop', () => {
    const onStop = vi.fn()
    const onExpandedChange = vi.fn()
    const { container, rerender } = render(
      <PromptComposer layout="compact" streaming onStop={onStop} />
    )

    const root = container.querySelector<HTMLElement>('[data-slot="composer-root"]')
    expect(root?.getAttribute('data-layout')).toBe('compact')
    fireEvent.click(screen.getByRole('button', { name: 'Stop generating' }))
    expect(onStop).toHaveBeenCalledTimes(1)

    // Controlled expanded={false} emits onExpandedChange(true) without self-mutating
    rerender(
      <PromptComposer layout="compact" expanded={false} onExpandedChange={onExpandedChange} />
    )
    fireEvent.focus(screen.getByRole('textbox', { name: 'Message input' }))
    expect(onExpandedChange).toHaveBeenCalledWith(true)
    expect(root?.getAttribute('data-layout')).toBe('compact')

    rerender(
      <PromptComposer layout="compact" expanded={true} onExpandedChange={onExpandedChange} />
    )
    expect(root?.getAttribute('data-layout')).toBe('expanded')
  })

  it('switches between expanded and compact automatically when layout="auto" crosses compactBreakpoint', () => {
    const callbacks: ResizeObserverCallback[] = []
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callbacks.push(cb)
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver)

    const { container } = render(<PromptComposer layout="auto" compactBreakpoint={460} />)
    const root = container.querySelector<HTMLElement>('[data-slot="composer-root"]')
    expect(root?.getAttribute('data-layout')).toBe('expanded')

    act(() => {
      for (const cb of callbacks) {
        // Why: Minimal ResizeObserverEntry shape required by width check in unit test.
        const entry = { contentRect: { width: 380 } } as ResizeObserverEntry
        cb([entry], {} as ResizeObserver)
      }
    })
    expect(root?.getAttribute('data-layout')).toBe('compact')

    act(() => {
      for (const cb of callbacks) {
        // Why: Minimal ResizeObserverEntry shape required by width check in unit test.
        const entry = { contentRect: { width: 640 } } as ResizeObserverEntry
        cb([entry], {} as ResizeObserver)
      }
    })
    expect(root?.getAttribute('data-layout')).toBe('expanded')
  })

  it('renders replyingTo quote preview bar with author, sanitized thumbnail, deleted fallback, and dismiss button', () => {
    const onCancelReply = vi.fn()
    const { container, rerender } = render(
      <PromptComposer
        layout="compact"
        replyingTo={{
          messageId: 'm-1',
          authorName: 'Alice',
          previewText: 'Let us review the timeline specs',
          thumbnailUrl: 'data:image/png;base64,iVBORw0KGgo='
        }}
        onCancelReply={onCancelReply}
      />
    )

    // Presence of replyingTo auto-expands compact composer
    expect(
      container.querySelector('[data-slot="composer-root"]')?.getAttribute('data-layout')
    ).toBe('expanded')
    expect(screen.getByText('Replying to Alice')).toBeTruthy()
    expect(screen.getByText('Let us review the timeline specs')).toBeTruthy()
    expect(container.querySelector('img.kumi-ai-quote-thumb')?.getAttribute('src')).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cancel reply' }))
    expect(onCancelReply).toHaveBeenCalledTimes(1)

    // Deleted quote shows muted unavailable text and omits thumbnail
    rerender(
      <PromptComposer
        replyingTo={{
          messageId: 'm-2',
          authorName: 'Bob',
          previewText: 'Hidden text',
          thumbnailUrl: 'data:image/png;base64,iVBORw0KGgo=',
          deleted: true
        }}
      />
    )
    expect(screen.getByText('Original message unavailable')).toBeTruthy()
    expect(container.querySelector('img.kumi-ai-quote-thumb')).toBeNull()
  })

  it('opens DropdownMenuAdapter when plusMenuItems are provided and triggers selected actions', async () => {
    const onSelectSearch = vi.fn()
    const onSelectDisabled = vi.fn()
    const onAttachFiles = vi.fn()

    render(
      <PromptComposer
        onAttachFiles={onAttachFiles}
        plusMenuItems={[
          {
            id: 'web-search',
            label: 'Search workspace',
            description: 'Index docs',
            onSelect: onSelectSearch
          },
          {
            id: 'locked',
            label: 'Disabled action',
            disabled: true,
            onSelect: onSelectDisabled
          }
        ]}
      />
    )

    const plusBtn = screen.getByRole('button', { name: 'More actions' })
    fireEvent.click(plusBtn)

    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: /Search workspace/i })).toBeTruthy()
    })
    expect(screen.getByRole('menuitem', { name: /Attach files/i })).toBeTruthy()

    fireEvent.click(screen.getByRole('menuitem', { name: /Search workspace/i }))
    expect(onSelectSearch).toHaveBeenCalledTimes(1)
    expect(onSelectDisabled).not.toHaveBeenCalled()
  })

  it('handles voiceState idle, recording (wave + duration + cancel/done), and transcribing (spinner-only)', () => {
    const onVoiceToggle = vi.fn()
    const onVoiceCancel = vi.fn()
    const ref = createRef<HTMLDivElement>()

    const { container, rerender } = render(
      <PromptComposer
        ref={ref}
        voiceState="idle"
        onVoiceToggle={onVoiceToggle}
        onVoiceCancel={onVoiceCancel}
      />
    )

    expect(ref.current).toBeInstanceOf(HTMLDivElement)
    fireEvent.click(screen.getByRole('button', { name: 'Voice input' }))
    expect(onVoiceToggle).toHaveBeenCalledTimes(1)

    // Recording state: pulsing recording dot + duration + cancel & finish controls (no fake waveform bars)
    rerender(
      <PromptComposer
        voiceState="recording"
        voiceDuration="0:14"
        onVoiceToggle={onVoiceToggle}
        onVoiceCancel={onVoiceCancel}
      />
    )
    const voiceBar = container.querySelector('[data-slot="composer-voice"]')
    expect(voiceBar?.getAttribute('data-voice-state')).toBe('recording')
    expect(container.querySelector('.kumi-ai-voice-dot')).not.toBeNull()
    expect(container.querySelector('.kumi-ai-voice-wave')).toBeNull()
    expect(screen.getByText('0:14')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel recording' }))
    expect(onVoiceCancel).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Finish recording' }))
    expect(onVoiceToggle).toHaveBeenCalledTimes(2)

    // Transcribing state: spinner-only indicator with NO "Loading..." text
    rerender(
      <PromptComposer
        voiceState="transcribing"
        onVoiceToggle={onVoiceToggle}
        onVoiceCancel={onVoiceCancel}
      />
    )
    const transcribingBar = screen.getByRole('status', { name: 'Transcribing audio' })
    expect(transcribingBar.getAttribute('data-voice-state')).toBe('transcribing')
    expect(transcribingBar.querySelector('.kumi-ai-spin')).not.toBeNull()
    expect(transcribingBar.textContent).toBe('')
  })

  it('uses unified circular composer-plus attach slot in expanded mode when onAttachFiles is provided', () => {
    const onAttachFiles = vi.fn()
    const { container } = render(
      <PromptComposer
        layout="expanded"
        onAttachFiles={onAttachFiles}
        classNames={{ plusButton: 'custom-plus-btn' }}
      />
    )

    const plusBtn = container.querySelector('[data-slot="composer-plus"]')
    expect(plusBtn).not.toBeNull()
    expect(plusBtn?.getAttribute('aria-label')).toBe('Attach files')
    expect(plusBtn?.classList.contains('kumi-ai-composer-plus-btn')).toBe(true)
    expect(plusBtn?.classList.contains('custom-plus-btn')).toBe(true)
  })

  it('pairs combobox aria-expanded strictly with a rendered listbox, renders div options, and avoids recreating ResizeObserver per keystroke', () => {
    const slashCommands = [
      { id: 'sum', command: 'summarize', label: 'Summarize', description: 'Condense text' },
      { id: 'sup', command: 'support', label: 'Support', description: 'Draft reply' }
    ]
    const onSelectSlashCommand = vi.fn()
    let observerCount = 0
    const OriginalResizeObserver = globalThis.ResizeObserver

    class CountingResizeObserver {
      constructor() {
        observerCount += 1
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }

    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      writable: true,
      value: CountingResizeObserver
    })

    try {
      render(
        <PromptComposer
          layout="expanded"
          slashCommands={slashCommands}
          onSelectSlashCommand={onSelectSlashCommand}
        />
      )

      const combobox = screen.getByRole('combobox')
      expect(combobox.getAttribute('aria-expanded')).toBe('false')
      expect(combobox.getAttribute('aria-controls')).toBeNull()

      // Typing '/' opens the listbox with div[role="option"] items and paired aria-expanded/aria-controls.
      fireEvent.change(combobox, { target: { value: '/', selectionStart: 1 } })
      const listbox = screen.getByRole('listbox', { name: 'Slash commands' })
      expect(combobox.getAttribute('aria-expanded')).toBe('true')
      expect(combobox.getAttribute('aria-controls')).toBe(listbox.id)

      const options = screen.getAllByRole('option')
      expect(options).toHaveLength(2)
      for (const option of options) {
        expect(option.tagName).toBe('DIV')
        expect(option.getAttribute('tabindex')).toBe('-1')
      }

      const observerCountWhenOpen = observerCount

      // Filtering while the listbox remains open must NOT tear down & recreate ResizeObserver per keystroke.
      fireEvent.change(combobox, { target: { value: '/s', selectionStart: 2 } })
      fireEvent.change(combobox, { target: { value: '/su', selectionStart: 3 } })
      fireEvent.change(combobox, { target: { value: '/sum', selectionStart: 4 } })
      expect(observerCount).toBe(observerCountWhenOpen)

      // Non-matching query hides the listbox and sets aria-expanded="false" with no dangling aria-controls.
      fireEvent.change(combobox, { target: { value: '/zzz', selectionStart: 4 } })
      expect(screen.queryByRole('listbox')).toBeNull()
      expect(combobox.getAttribute('aria-expanded')).toBe('false')
      expect(combobox.getAttribute('aria-controls')).toBeNull()

      // Back to matching query and click the div option to select it cleanly.
      fireEvent.change(combobox, { target: { value: '/sum', selectionStart: 4 } })
      fireEvent.click(screen.getByRole('option', { name: /\/summarize/i }))
      expect(onSelectSlashCommand).toHaveBeenCalledWith(slashCommands[0])
    } finally {
      Object.defineProperty(globalThis, 'ResizeObserver', {
        configurable: true,
        writable: true,
        value: OriginalResizeObserver
      })
    }
  })
})
