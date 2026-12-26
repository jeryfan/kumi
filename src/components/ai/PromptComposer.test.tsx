// Unit tests for PromptComposer dual-form compact/expanded adaptation, quote preview bar, + action menu, voice states, and toolbar slots.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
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

  it('switches models through the model selector in both uncontrolled and controlled modes', async () => {
    const onModelChange = vi.fn()
    const modelOptions = [
      { value: 'sonnet', label: 'Sonnet 4', badge: 'Fast' },
      { value: 'opus', label: 'Opus 4', badge: 'Deep' }
    ]

    const { rerender } = render(
      <PromptComposer
        layout="expanded"
        modelOptions={modelOptions}
        defaultModelValue="sonnet"
        onModelChange={onModelChange}
      />
    )

    const trigger = screen.getByRole('combobox', { name: 'Select model' })
    expect(trigger.textContent).toContain('Sonnet 4')
    fireEvent.click(trigger)

    const opusOption = await screen.findByRole('option', { name: /Opus 4/i })
    fireEvent.pointerDown(opusOption)
    fireEvent.pointerUp(opusOption)
    fireEvent.click(opusOption)
    await waitFor(() => {
      expect(onModelChange).toHaveBeenCalledWith('opus')
    })
    expect(trigger.textContent).toContain('Opus 4')

    rerender(
      <PromptComposer
        layout="expanded"
        modelOptions={modelOptions}
        modelValue="sonnet"
        modelLabel="Reasoning model"
        onModelChange={onModelChange}
      />
    )
    expect(screen.getByRole('combobox', { name: 'Reasoning model' }).textContent).toContain(
      'Sonnet 4'
    )
  })

  it('supports keyboard navigation (ArrowDown, ArrowUp, Enter, Escape) in slash command combobox', () => {
    const onSelectSlashCommand = vi.fn()
    const onSubmit = vi.fn()
    const slashCommands = [
      {
        id: 'fix',
        command: 'fix',
        label: 'Fix bugs',
        insertText: 'Fix the failing test '
      },
      {
        id: 'explain',
        command: 'explain',
        label: 'Explain code',
        insertText: 'Explain this module '
      }
    ]

    render(
      <PromptComposer
        layout="expanded"
        slashCommands={slashCommands}
        onSelectSlashCommand={onSelectSlashCommand}
        onSubmit={onSubmit}
      />
    )

    const combobox = screen.getByRole('combobox') as HTMLTextAreaElement // Why: Testing Library returns HTMLElement; composer input is a textarea.
    fireEvent.change(combobox, { target: { value: '/', selectionStart: 1 } })
    expect(screen.getByRole('listbox', { name: 'Slash commands' })).toBeTruthy()

    // ArrowDown moves selection to second item; Enter selects it instead of submitting prompt
    fireEvent.keyDown(combobox, { key: 'ArrowDown' })
    fireEvent.keyDown(combobox, { key: 'Enter' })
    expect(onSelectSlashCommand).toHaveBeenCalledWith(slashCommands[1])
    expect(onSubmit).not.toHaveBeenCalled()
    expect(combobox.value).toBe('Explain this module ')

    // Opening again and pressing Escape dismisses suggestions cleanly
    fireEvent.change(combobox, { target: { value: '/', selectionStart: 1 } })
    expect(screen.getByRole('listbox', { name: 'Slash commands' })).toBeTruthy()
    fireEvent.keyDown(combobox, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('supports @ mention combobox filtering and keyboard Tab selection', () => {
    const onSelectMention = vi.fn()
    const mentions = [
      {
        id: 'm1',
        label: 'AgentThread.tsx',
        subtitle: 'src/components/ai',
        kind: 'file',
        insertText: '@AgentThread.tsx '
      },
      {
        id: 'm2',
        label: 'PromptComposer.tsx',
        subtitle: 'src/components/ai',
        kind: 'file',
        insertText: '@PromptComposer.tsx '
      }
    ]

    render(
      <PromptComposer layout="expanded" mentions={mentions} onSelectMention={onSelectMention} />
    )

    const combobox = screen.getByRole('combobox') as HTMLTextAreaElement // Why: Narrow to HTMLTextAreaElement for value assertion.
    fireEvent.change(combobox, { target: { value: 'Inspect @Prompt', selectionStart: 15 } })
    const listbox = screen.getByRole('listbox', { name: 'Mention context' })
    expect(listbox).toBeTruthy()
    expect(screen.getAllByRole('option')).toHaveLength(1)

    fireEvent.keyDown(combobox, { key: 'Tab' })
    expect(onSelectMention).toHaveBeenCalledWith(mentions[1])
    expect(combobox.value).toBe('Inspect @PromptComposer.tsx ')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('renders file & image attachments, fires onAttachFiles on file input and drop, and supports removing attachments', () => {
    const onAttachFiles = vi.fn()
    const onRemoveAttachment = vi.fn()
    const attachments = [
      {
        id: 'att-img',
        name: 'preview.png',
        kind: 'image' as const,
        previewUrl: 'data:image/png;base64,iVBORw0KGgo='
      },
      {
        id: 'att-doc',
        name: 'architecture.md',
        size: 1024
      }
    ]

    const { container } = render(
      <PromptComposer
        layout="expanded"
        attachments={attachments}
        onAttachFiles={onAttachFiles}
        onRemoveAttachment={onRemoveAttachment}
      />
    )

    expect(container.querySelector('[data-slot="composer-attachments"]')).not.toBeNull()
    expect(screen.getByText('architecture.md')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remove architecture.md' }))
    expect(onRemoveAttachment).toHaveBeenCalledWith('att-doc')

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(fileInput).not.toBeNull()
    const uploaded = new File(['notes'], 'notes.txt', { type: 'text/plain' })
    if (fileInput) {
      fireEvent.change(fileInput, { target: { files: [uploaded] } })
    }
    expect(onAttachFiles).toHaveBeenCalledWith([uploaded])

    // Drag & drop files activates drop overlay and triggers onAttachFiles
    const root = container.querySelector<HTMLElement>('[data-slot="composer-root"]')
    expect(root).not.toBeNull()
    if (root) {
      const dropped = new File(['pdf'], 'report.pdf', { type: 'application/pdf' })
      fireEvent.dragEnter(root, { dataTransfer: { types: ['Files'], files: [dropped] } })
      expect(container.querySelector('[data-slot="composer-drop-overlay"]')).not.toBeNull()
      fireEvent.drop(root, { dataTransfer: { types: ['Files'], files: [dropped] } })
      expect(onAttachFiles).toHaveBeenLastCalledWith([dropped])
      expect(container.querySelector('[data-slot="composer-drop-overlay"]')).toBeNull()
    }
  })

  it('submits on Enter, preserves Shift+Enter newlines, allows attachment-only submit, and blocks submit when disabled or IME composing', () => {
    const onSubmit = vi.fn()
    const { rerender } = render(
      <PromptComposer layout="expanded" onSubmit={onSubmit} defaultValue="" />
    )

    const textarea = screen.getByRole('textbox', { name: 'Message input' }) as HTMLTextAreaElement // Why: Narrow to HTMLTextAreaElement for value checks.
    fireEvent.change(textarea, { target: { value: 'Ship wave 4' } })

    // Shift+Enter does not submit
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true })
    expect(onSubmit).not.toHaveBeenCalled()

    // IME composing Enter does not submit
    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 229 })
    expect(onSubmit).not.toHaveBeenCalled()

    // Plain Enter submits and clears uncontrolled draft
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledWith('Ship wave 4', [])
    expect(textarea.value).toBe('')

    // Attachment-only submission is enabled
    const attachments = [{ id: 'a1', name: 'spec.pdf', size: 100 }]
    rerender(<PromptComposer layout="expanded" attachments={attachments} onSubmit={onSubmit} />)
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(onSubmit).toHaveBeenLastCalledWith('', attachments)

    // Disabled composer prevents submission
    rerender(<PromptComposer layout="expanded" value="Blocked" disabled onSubmit={onSubmit} />)
    expect(screen.getByRole('button', { name: 'Send message' }).hasAttribute('disabled')).toBe(true)
  })

  it('supports density prop override over KumiProvider on root and suggestions popup, and honors unstyled/classNames', () => {
    const { container, rerender } = render(
      <KumiProvider density="compact">
        <PromptComposer
          layout="expanded"
          slashCommands={[{ id: 's1', command: 'help', label: 'Help' }]}
        />
      </KumiProvider>
    )

    const root = container.querySelector('[data-slot="composer-root"]')
    expect(root?.getAttribute('data-kumi-density')).toBe('compact')

    const combobox = screen.getByRole('combobox')
    fireEvent.change(combobox, { target: { value: '/', selectionStart: 1 } })
    expect(
      document
        .querySelector('[data-slot="composer-suggestions"]')
        ?.getAttribute('data-kumi-density')
    ).toBe('compact')

    rerender(
      <KumiProvider density="compact">
        <PromptComposer
          layout="expanded"
          density="comfortable"
          slashCommands={[{ id: 's1', command: 'help', label: 'Help' }]}
        />
      </KumiProvider>
    )
    expect(
      container.querySelector('[data-slot="composer-root"]')?.getAttribute('data-kumi-density')
    ).toBe('comfortable')
    expect(
      document
        .querySelector('[data-slot="composer-suggestions"]')
        ?.getAttribute('data-kumi-density')
    ).toBe('comfortable')

    rerender(
      <PromptComposer
        layout="expanded"
        density="compact"
        unstyled
        classNames={{ root: 'headless-composer', textarea: 'headless-ta' }}
      />
    )
    const headlessRoot = container.querySelector('[data-slot="composer-root"]')
    expect(headlessRoot?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(headlessRoot?.hasAttribute('data-kumi-density')).toBe(false)
    expect(headlessRoot?.className).toBe('headless-composer')
    expect(screen.getByRole('textbox', { name: 'Message input' }).className).toBe('headless-ta')
  })

  it('renders cleanly during SSR renderToString with quote preview, attachments, model selector, and density', () => {
    const html = renderToString(
      <PromptComposer
        layout="expanded"
        density="compact"
        defaultValue="Draft prompt"
        replyingTo={{
          messageId: 'm-1',
          authorName: 'Reviewer',
          previewText: 'Please check edge cases'
        }}
        attachments={[{ id: 'f1', name: 'diff.patch', size: 2048 }]}
        modelOptions={[{ value: 'sonnet', label: 'Sonnet 4' }]}
        defaultModelValue="sonnet"
      />
    )
    expect(html).toContain('data-slot="composer-root"')
    expect(html).toContain('data-kumi-density="compact"')
    expect(html).toContain('Replying to Reviewer')
    expect(html).toContain('diff.patch')
    expect(html).toContain('Sonnet 4')
  })
})
