// Unit tests for @jeryfan/kumi/ai (AgentThread, ReasoningBlock, ToolCallCard, PromptComposer).
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  AgentThread,
  PromptComposer,
  ReasoningBlock,
  ToolCallCard,
  type AgentArtifactRef,
  type AgentMessage
} from './index.js'

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('@jeryfan/kumi/ai', () => {
  it('renders ReasoningBlock collapsed/expanded with streaming & completed timing labels', () => {
    const { rerender } = render(
      <ReasoningBlock
        content="Checking architecture invariants..."
        status="streaming"
        durationMs={1400}
      />
    )

    const trigger = screen.getByRole('button')
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(trigger.getAttribute('aria-controls')).toBeTruthy()
    expect(screen.getByText('Thinking · 1.4s')).toBeTruthy()
    expect(screen.getByText('Checking architecture invariants...')).toBeTruthy()

    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(trigger.getAttribute('aria-controls')).toBeNull()
    expect(screen.queryByText('Checking architecture invariants...')).toBeNull()

    rerender(<ReasoningBlock content="Done." status="complete" durationMs={3200} />)
    expect(screen.getByText('Thought for 3.2s')).toBeTruthy()

    rerender(<ReasoningBlock content="Fast." status="complete" durationMs={42} />)
    expect(screen.getByText('Thought for 42ms')).toBeTruthy()

    rerender(<ReasoningBlock content="Long." status="complete" durationMs={65_000} />)
    expect(screen.getByText('Thought for 1m 5s')).toBeTruthy()
  })

  it('persists ReasoningBlock liveElapsedMs and auto-collapses on streaming->complete unless manually toggled', () => {
    vi.useFakeTimers()
    const onOpenChange = vi.fn()

    // Case 1: uncontrolled without manual toggle -> persists elapsed ms AND auto-collapses
    const { rerender, unmount } = render(
      <ReasoningBlock content="Working..." status="streaming" onOpenChange={onOpenChange} />
    )
    const trigger = screen.getByRole('button')
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(screen.getByText('Thinking · 1.5s')).toBeTruthy()

    rerender(<ReasoningBlock content="Done." status="complete" onOpenChange={onOpenChange} />)
    expect(screen.getByText('Thought for 1.5s')).toBeTruthy()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(onOpenChange).toHaveBeenCalledWith(false)
    unmount()

    // Case 2: user manually toggled open -> preserves user choice when streaming completes
    const { rerender: rerenderManual } = render(
      <ReasoningBlock content="Inspecting..." status="streaming" />
    )
    const manualTrigger = screen.getByRole('button')
    fireEvent.click(manualTrigger) // collapse
    fireEvent.click(manualTrigger) // re-open manually
    expect(manualTrigger.getAttribute('aria-expanded')).toBe('true')

    rerenderManual(<ReasoningBlock content="Finished." status="complete" />)
    expect(manualTrigger.getAttribute('aria-expanded')).toBe('true')
  })

  it('renders ToolCallCard with expandable input/output inspection and artifact jump', () => {
    const onOpenArtifact = vi.fn()
    const artifact: AgentArtifactRef = {
      id: 'art-1',
      title: 'layoutEngine.ts',
      kind: 'TypeScript'
    }

    render(
      <ToolCallCard
        name="read_file"
        summary="src/components/panel-group/tree.ts"
        status="success"
        durationMs={84}
        input={{ path: 'src/components/panel-group/tree.ts' }}
        output={{ lines: 240 }}
        artifact={artifact}
        onOpenArtifact={onOpenArtifact}
      />
    )

    expect(screen.getByText('read_file')).toBeTruthy()
    expect(screen.getByText('84ms')).toBeTruthy()
    expect(screen.queryByText(/"lines": 240/)).toBeNull()

    const toggleBtn = screen.getByRole('button', { name: /read_file/i })
    expect(toggleBtn.getAttribute('aria-controls')).toBeNull()

    // Expand tool card details
    fireEvent.click(toggleBtn)
    expect(toggleBtn.getAttribute('aria-controls')).toBeTruthy()
    expect(screen.getByText(/"lines": 240/)).toBeTruthy()

    // Click artifact jump button
    fireEvent.click(screen.getByRole('button', { name: 'Open artifact: layoutEngine.ts' }))
    expect(onOpenArtifact).toHaveBeenCalledWith(artifact)
  })

  it('renders BOTH error and output in ToolCallCard and honors controlled open state', () => {
    const onOpenChange = vi.fn()
    const { rerender } = render(
      <ToolCallCard
        name="run_tests"
        status="error"
        open={false}
        onOpenChange={onOpenChange}
        error="Command exited with code 1"
        output="FAIL src/app.test.ts\nExpected true, received false"
      />
    )

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(/FAIL src\/app\.test\.ts/)).toBeNull()

    const toggleBtn = screen.getByRole('button', { name: /run_tests/i })
    fireEvent.click(toggleBtn)
    expect(onOpenChange).toHaveBeenCalledWith(true)
    // Controlled open=false must not self-open
    expect(screen.queryByRole('alert')).toBeNull()

    rerender(
      <ToolCallCard
        name="run_tests"
        status="error"
        open={true}
        onOpenChange={onOpenChange}
        error="Command exited with code 1"
        output="FAIL src/app.test.ts\nExpected true, received false"
      />
    )

    expect(screen.getByRole('alert').textContent).toBe('Command exited with code 1')
    expect(screen.getByText(/FAIL src\/app\.test\.ts/)).toBeTruthy()
  })

  it('handles IME composition, Shift+Enter/Alt+Enter newline, Enter submit, attachments, and Stop streaming in PromptComposer', () => {
    const onSubmit = vi.fn()
    const onValueChange = vi.fn()
    const onStop = vi.fn()
    const onRemoveAttachment = vi.fn()

    const { rerender } = render(
      <PromptComposer
        onSubmit={onSubmit}
        onValueChange={onValueChange}
        attachments={[{ id: 'a1', name: 'spec.md', size: 2048 }]}
        onRemoveAttachment={onRemoveAttachment}
      />
    )

    const textarea = screen.getByRole('textbox', { name: 'Message input' })
    fireEvent.change(textarea, { target: { value: 'Audit portal scoping' } })

    // Shift+Enter and Alt+Enter must NOT submit
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true })
    fireEvent.keyDown(textarea, { key: 'Enter', altKey: true })
    expect(onSubmit).not.toHaveBeenCalled()

    // IME composition Enter must NOT submit
    fireEvent.compositionStart(textarea)
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSubmit).not.toHaveBeenCalled()
    fireEvent.compositionEnd(textarea)

    // Plain Enter submits, clears uncontrolled input, and notifies onValueChange('')
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledWith('Audit portal scoping', [
      { id: 'a1', name: 'spec.md', size: 2048 }
    ])
    // Why: Narrow HTMLElement returned by testing-library to HTMLTextAreaElement for value assertion.
    expect((textarea as HTMLTextAreaElement).value).toBe('')
    expect(onValueChange).toHaveBeenLastCalledWith('')

    // Remove attachment chip
    fireEvent.click(screen.getByRole('button', { name: 'Remove spec.md' }))
    expect(onRemoveAttachment).toHaveBeenCalledWith('a1')

    // Streaming mode swaps Send for Stop button and respects disabled
    rerender(<PromptComposer streaming disabled onStop={onStop} />)
    const disabledStop = screen.getByRole('button', { name: 'Stop generating' })
    expect(disabledStop.hasAttribute('disabled')).toBe(true)

    rerender(<PromptComposer streaming onStop={onStop} />)
    fireEvent.click(screen.getByRole('button', { name: 'Stop generating' }))
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it('supports clipboard file paste, safe non-file text drop, controlled value preservation, hidden file input in unstyled mode, and maxHeight overflowY toggle in PromptComposer', () => {
    const onAttachFiles = vi.fn()
    const onSubmit = vi.fn()

    const { container, rerender } = render(
      <PromptComposer
        value="Controlled draft"
        onSubmit={onSubmit}
        onAttachFiles={onAttachFiles}
        maxHeight={120}
        unstyled
      />
    )

    // Unstyled mode keeps <input type="file" hidden> so native control never leaks visually
    const fileInput = container.querySelector('input[type="file"]')
    expect(fileInput).not.toBeNull()
    expect(fileInput?.hasAttribute('hidden')).toBe(true)

    const root = container.querySelector('[data-slot="composer-root"]')
    expect(root).not.toBeNull()
    const textarea = screen.getByRole('textbox', { name: 'Message input' })

    // Controlled value must NOT auto-clear on Enter submit
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledWith('Controlled draft', [])
    // Why: Narrow HTMLElement to HTMLTextAreaElement for value assertion.
    expect((textarea as HTMLTextAreaElement).value).toBe('Controlled draft')

    // Non-file text drop must NOT call preventDefault()
    if (root) {
      const textDropEvent = createEvent.drop(root)
      Object.defineProperty(textDropEvent, 'dataTransfer', {
        value: {
          types: ['text/plain'],
          files: []
        }
      })
      fireEvent(root, textDropEvent)
      expect(textDropEvent.defaultPrevented).toBe(false)
      expect(onAttachFiles).not.toHaveBeenCalled()
    }

    // Clipboard file paste without text/plain attaches files and prevents default
    const screenshot = new File(['png-bytes'], 'screenshot.png', { type: 'image/png' })
    const pasteEvent = createEvent.paste(textarea)
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        files: [screenshot],
        items: [{ kind: 'file', getAsFile: () => screenshot }],
        getData: () => ''
      }
    })
    fireEvent(textarea, pasteEvent)
    expect(pasteEvent.defaultPrevented).toBe(true)
    expect(onAttachFiles).toHaveBeenCalledWith([screenshot])

    // Auto-resize toggles overflowY between hidden and auto based on maxHeight
    Object.defineProperty(textarea, 'scrollHeight', { value: 64, configurable: true })
    rerender(
      <PromptComposer
        value="Short text"
        onSubmit={onSubmit}
        onAttachFiles={onAttachFiles}
        maxHeight={120}
      />
    )
    // Why: Narrow HTMLElement to HTMLTextAreaElement for style inspection.
    expect((textarea as HTMLTextAreaElement).style.overflowY).toBe('hidden')

    Object.defineProperty(textarea, 'scrollHeight', { value: 260, configurable: true })
    rerender(
      <PromptComposer
        value={'Long text\n'.repeat(20)}
        onSubmit={onSubmit}
        onAttachFiles={onAttachFiles}
        maxHeight={120}
      />
    )
    // Why: Narrow HTMLElement to HTMLTextAreaElement for style inspection.
    expect((textarea as HTMLTextAreaElement).style.overflowY).toBe('auto')
  })

  it('parses unclosed mid-stream fences, inline code inside bold, bullet/ordered lists, and cleans up copy timers on unmount in FallbackFormattedText', () => {
    vi.useFakeTimers()

    const messages: readonly AgentMessage[] = [
      {
        id: 'm-stream',
        role: 'assistant',
        status: 'streaming',
        parts: [
          {
            type: 'text',
            text:
              'Intro with **bold `code` and 2*3**.\r\n\r\n' +
              '- First bullet\r\n' +
              '• Second bullet\r\n\r\n' +
              '1. Step one\r\n' +
              '2. Step two\r\n\r\n' +
              '```c++ title="main.cpp"\r\n' +
              'int main() {\r\n' +
              '  return 0;'
          }
        ]
      }
    ]

    const { container, unmount } = render(<AgentThread messages={messages} />)

    // Inline code nested inside bold + single asterisk preserved
    const strong = container.querySelector('strong')
    expect(strong?.textContent).toBe('bold code and 2*3')
    expect(strong?.querySelector('code')?.textContent).toBe('code')

    // Semantic unordered and ordered lists
    const ulItems = container.querySelectorAll('ul > li')
    expect(ulItems.length).toBe(2)
    expect(ulItems[0]?.textContent).toBe('First bullet')
    expect(ulItems[1]?.textContent).toBe('Second bullet')

    const olItems = container.querySelectorAll('ol > li')
    expect(olItems.length).toBe(2)
    expect(olItems[0]?.textContent).toBe('Step one')
    expect(olItems[1]?.textContent).toBe('Step two')

    // Unclosed mid-stream trailing fence renders cleanly as a code block with lang="c++" and inline caret
    expect(screen.getByText('c++')).toBeTruthy()
    const codeBlock = container.querySelector('pre code')
    expect(codeBlock?.textContent).toContain('int main() {')
    expect(codeBlock?.querySelector('.kumi-ai-caret')).not.toBeNull()

    // Clicking copy starts timer; unmounting before timer fires must not error
    const copyBtn = screen.getByRole('button', { name: 'Copy' })
    fireEvent.click(copyBtn)
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()

    unmount()
    expect(() => {
      act(() => {
        vi.advanceTimersByTime(3000)
      })
    }).not.toThrow()
  })

  it('renders custom renderMarkdown, error retry banner, aborted status, aria-live="off" on log, polite announcements, and resets jump button on empty messages', () => {
    const onRetryMessage = vi.fn()
    const renderMarkdown = vi.fn((markdown: string, msg: AgentMessage) => (
      <div data-testid={`custom-md-${msg.id}`}>{`MD:${markdown}`}</div>
    ))

    const initialMessages: readonly AgentMessage[] = [
      {
        id: 'u-1',
        role: 'user',
        timestamp: '10:00',
        content: 'Run build'
      },
      {
        id: 'a-1',
        role: 'assistant',
        status: 'aborted',
        content: 'Partial response'
      },
      {
        id: 'a-2',
        role: 'assistant',
        status: 'error',
        errorMessage: 'Rate limit exceeded',
        content: 'Failed turn'
      }
    ]

    const { container, rerender } = render(
      <AgentThread
        messages={initialMessages}
        renderMarkdown={renderMarkdown}
        onRetryMessage={onRetryMessage}
      />
    )

    // Log must explicitly disable live chatter so streaming tokens never flood screen readers
    const logEl = screen.getByRole('log')
    expect(logEl.getAttribute('aria-live')).toBe('off')

    // Dedicated polite status announcer exists
    const statusRegion = container.querySelector('[role="status"][aria-live="polite"]')
    expect(statusRegion).not.toBeNull()

    // Custom renderMarkdown callback used for text parts
    expect(renderMarkdown).toHaveBeenCalled()
    expect(screen.getByTestId('custom-md-a-1').textContent).toBe('MD:Partial response')

    // Aborted notice & error retry banner
    expect(screen.getByText('Generation stopped')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('Rate limit exceeded')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetryMessage).toHaveBeenCalledWith(initialMessages[2])

    // Simulate user scrolled away from bottom so Jump to latest pill appears
    const viewport = container.querySelector('[data-slot="thread-viewport"]')
    expect(viewport).not.toBeNull()
    if (viewport) {
      Object.defineProperty(viewport, 'scrollHeight', { value: 1200, configurable: true })
      Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true })
      Object.defineProperty(viewport, 'scrollTop', {
        value: 100,
        writable: true,
        configurable: true
      })
      fireEvent.scroll(viewport)
    }
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeTruthy()

    // Clearing messages to [] must reset sticky state and hide the jump button
    rerender(
      <AgentThread messages={[]} renderMarkdown={renderMarkdown} onRetryMessage={onRetryMessage} />
    )
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull()
  })

  it('guards smooth Jump to latest against intermediate scroll events and announces discrete assistant lifecycle transitions', () => {
    const initialMessages: readonly AgentMessage[] = [
      { id: 'u-1', role: 'user', content: 'Hello' },
      {
        id: 'a-1',
        role: 'assistant',
        status: 'streaming',
        parts: [{ type: 'text', text: 'First' }]
      }
    ]

    const { container, rerender } = render(<AgentThread messages={initialMessages} />)
    const logEl = screen.getByRole('log')
    expect(logEl.getAttribute('aria-busy')).toBe('true')

    const statusRegion = container.querySelector('[role="status"][aria-live="polite"]')
    expect(statusRegion).not.toBeNull()

    // Token update during streaming must NOT change polite live region
    rerender(
      <AgentThread
        messages={[
          { id: 'u-1', role: 'user', content: 'Hello' },
          {
            id: 'a-1',
            role: 'assistant',
            status: 'streaming',
            parts: [{ type: 'text', text: 'First second third' }]
          }
        ]}
      />
    )
    expect(statusRegion?.textContent).toBe('')

    // Transition streaming -> complete emits one discrete polite announcement
    rerender(
      <AgentThread
        messages={[
          { id: 'u-1', role: 'user', content: 'Hello' },
          {
            id: 'a-1',
            role: 'assistant',
            status: 'complete',
            parts: [{ type: 'text', text: 'First second third' }]
          }
        ]}
      />
    )
    expect(logEl.getAttribute('aria-busy')).toBeNull()
    expect(statusRegion?.textContent).toBe('Assistant: Completed')

    // Scroll up so Jump to latest appears
    const viewport = container.querySelector('[data-slot="thread-viewport"]')
    expect(viewport).not.toBeNull()
    if (viewport) {
      let currentScrollTop = 100
      Object.defineProperty(viewport, 'scrollHeight', { value: 1400, configurable: true })
      Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true })
      Object.defineProperty(viewport, 'scrollTop', {
        get: () => currentScrollTop,
        set: (v: number) => {
          currentScrollTop = v
        },
        configurable: true
      })
      viewport.scrollTo = vi.fn()
      fireEvent.scroll(viewport)

      const jumpBtn = screen.getByRole('button', { name: 'Jump to latest' })
      fireEvent.click(jumpBtn)
      expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull()

      // Intermediate scroll event while smooth scroll is in flight must NOT re-show jump button
      currentScrollTop = 350
      fireEvent.scroll(viewport)
      expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull()

      // User upward wheel immediately cancels programmatic guard so scroll up re-shows jump button
      fireEvent.wheel(viewport, { deltaY: -40 })
      currentScrollTop = 200
      fireEvent.scroll(viewport)
      expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeTruthy()
    }
  })

  it('renders AgentThread standalone with starter prompts, multi-part messages, copy/regenerate/artifact actions, and unstyled/RTL support', () => {
    const onSelectStarterPrompt = vi.fn()
    const onCopyMessage = vi.fn()
    const onRegenerateMessage = vi.fn()
    const onOpenArtifact = vi.fn()

    const { rerender, container } = render(
      <AgentThread
        messages={[]}
        starterPrompts={[
          {
            id: 'sp-1',
            title: 'Explain portal isolation',
            prompt: 'Explain how Kumi isolates dark mode portals'
          }
        ]}
        onSelectStarterPrompt={onSelectStarterPrompt}
      />
    )

    expect(
      container.querySelector('[data-slot="thread-root"]')?.hasAttribute('data-kumi-scope')
    ).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Explain portal isolation' }))
    expect(onSelectStarterPrompt).toHaveBeenCalledTimes(1)

    const messages: readonly AgentMessage[] = [
      {
        id: 'm1',
        role: 'user',
        content: 'Inspect the canvas architecture'
      },
      {
        id: 'm2',
        role: 'assistant',
        status: 'complete',
        parts: [
          {
            type: 'reasoning',
            content: 'Tracing domain boundaries...',
            durationMs: 900
          },
          {
            type: 'tool-call',
            id: 'tc-1',
            name: 'check_boundaries',
            status: 'success',
            durationMs: 42
          },
          {
            type: 'text',
            text: 'Everything in `editors` is strictly isolated.\n\n```ts\nexport const ok = true\n```'
          },
          {
            type: 'artifact',
            artifact: { id: 'doc-1', title: 'Architecture Notes.md', subtitle: 'Markdown' }
          }
        ]
      }
    ]

    rerender(
      <KumiProvider dir="rtl">
        <AgentThread
          messages={messages}
          onCopyMessage={onCopyMessage}
          onRegenerateMessage={onRegenerateMessage}
          onOpenArtifact={onOpenArtifact}
          activeArtifactId="doc-1"
        />
      </KumiProvider>
    )

    expect(container.querySelector('[data-slot="thread-root"]')?.getAttribute('dir')).toBe('rtl')
    expect(screen.getByText('Thought for 900ms')).toBeTruthy()
    expect(screen.getByText('check_boundaries')).toBeTruthy()
    expect(screen.getByText('export const ok = true')).toBeTruthy()

    const artifactBtn = screen.getByRole('button', { name: 'Open artifact: Architecture Notes.md' })
    expect(artifactBtn.hasAttribute('data-active')).toBe(true)
    fireEvent.click(artifactBtn)
    expect(onOpenArtifact).toHaveBeenCalledWith({
      id: 'doc-1',
      title: 'Architecture Notes.md',
      subtitle: 'Markdown'
    })

    const copyButtons = screen.getAllByRole('button', { name: 'Copy' })
    // Why: Array indexing returns Element | undefined; copyButtons is guaranteed non-empty above.
    const lastCopy = copyButtons[copyButtons.length - 1]
    expect(lastCopy).toBeDefined()
    if (lastCopy) {
      fireEvent.click(lastCopy)
    }
    expect(onCopyMessage).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }))
    expect(onRegenerateMessage).toHaveBeenCalledWith(messages[1])

    // When onOpenArtifact is omitted, artifact card renders as non-interactive div
    rerender(<AgentThread messages={messages} />)
    expect(
      screen.queryByRole('button', { name: 'Open artifact: Architecture Notes.md' })
    ).toBeNull()
    expect(
      container.querySelector('[data-slot="artifact-card"]')?.getAttribute('data-interactive')
    ).toBe('false')
  })

  it('supports unstyled mode and ref forwarding on AgentThread', () => {
    const refObj: { current: HTMLDivElement | null } = { current: null }
    render(
      <AgentThread
        ref={refObj}
        messages={[{ id: 'm1', role: 'user', content: 'Hello' }]}
        unstyled
        classNames={{ root: 'custom-thread' }}
      />
    )
    expect(refObj.current).toBeInstanceOf(HTMLElement)
    expect(refObj.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(refObj.current?.classList.contains('custom-thread')).toBe(true)
    expect(refObj.current?.classList.contains('kumi-ai-thread')).toBe(false)
  })
})
