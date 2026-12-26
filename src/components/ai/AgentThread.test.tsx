// Unit tests for @jeryfan/kumi/ai (AgentThread, ReasoningBlock, ToolCallCard, PromptComposer).
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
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

const ORIGINAL_CLIPBOARD_DESCRIPTOR = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function setMockClipboard(clipboard: { writeText?: (text: string) => Promise<void> } | undefined) {
  Object.defineProperty(navigator, 'clipboard', {
    value: clipboard,
    configurable: true,
    writable: true
  })
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (ORIGINAL_CLIPBOARD_DESCRIPTOR) {
    Object.defineProperty(navigator, 'clipboard', ORIGINAL_CLIPBOARD_DESCRIPTOR)
  } else {
    Reflect.deleteProperty(navigator, 'clipboard')
  }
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
    const disabledStop = screen.getByRole('button', {
      name: 'Stop generating'
    })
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
    const screenshot = new File(['png-bytes'], 'screenshot.png', {
      type: 'image/png'
    })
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
    Object.defineProperty(textarea, 'scrollHeight', {
      value: 64,
      configurable: true
    })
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

    Object.defineProperty(textarea, 'scrollHeight', {
      value: 260,
      configurable: true
    })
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

  it('parses unclosed mid-stream fences, inline code inside bold, bullet/ordered lists, and cleans up copy timers on unmount in FallbackMarkdown', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    setMockClipboard({ writeText })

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

    // Clicking copy starts timer after clipboard write resolves; unmounting before timer fires must not error
    const copyBtn = screen.getByRole('button', { name: 'Copy' })
    await act(async () => {
      fireEvent.click(copyBtn)
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith('int main() {\n  return 0;')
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
      Object.defineProperty(viewport, 'scrollHeight', {
        value: 1200,
        configurable: true
      })
      Object.defineProperty(viewport, 'clientHeight', {
        value: 400,
        configurable: true
      })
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
      Object.defineProperty(viewport, 'scrollHeight', {
        value: 1400,
        configurable: true
      })
      Object.defineProperty(viewport, 'clientHeight', {
        value: 400,
        configurable: true
      })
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
            artifact: {
              id: 'doc-1',
              title: 'Architecture Notes.md',
              subtitle: 'Markdown'
            }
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

    const artifactBtn = screen.getByRole('button', {
      name: 'Open artifact: Architecture Notes.md'
    })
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
      screen.queryByRole('button', {
        name: 'Open artifact: Architecture Notes.md'
      })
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

  it('renders ToolCallCard with custom renderPayload slot, status indicator, and expandable details', () => {
    const renderPayload = vi.fn((payload: unknown, section: 'input' | 'output') => (
      <div data-testid={`custom-${section}`}>{JSON.stringify(payload)}</div>
    ))

    render(
      <ToolCallCard
        name="run_release_preflight"
        summary="check + verify:pack"
        status="success"
        defaultOpen
        input={{ dryRun: true }}
        output={{ ok: true }}
        renderPayload={renderPayload}
      />
    )

    expect(screen.getByTestId('custom-input').textContent).toBe('{"dryRun":true}')
    expect(screen.getByTestId('custom-output').textContent).toBe('{"ok":true}')
  })

  it('groups consecutive tool calls into collapsible ToolCallGroup, auto-expands on error, and respects groupToolCalls=false', () => {
    const completedMsg: AgentMessage = {
      id: 'm-group',
      role: 'assistant',
      status: 'complete',
      parts: [
        {
          type: 'tool-call',
          id: 'tc-a',
          name: 'search_workspace',
          status: 'success',
          durationMs: 40,
          input: { q: 'portal' }
        },
        {
          type: 'tool-call',
          id: 'tc-b',
          name: 'verify_boundaries',
          status: 'success',
          durationMs: 60,
          output: { violations: 0 }
        }
      ]
    }

    const { container, rerender } = render(<AgentThread messages={[completedMsg]} />)

    // Consecutive completed tools collapse into a single summary trigger showing total duration
    const groupTrigger = screen.getByRole('button', { name: /Used 2 tools/i })
    expect(groupTrigger.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('100ms')).toBeTruthy()
    expect(container.querySelectorAll('[data-slot="tool-root"]').length).toBe(0)

    // Expanding reveals both individual ToolCallCards
    fireEvent.click(groupTrigger)
    expect(groupTrigger.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelectorAll('[data-slot="tool-root"]').length).toBe(2)

    // groupToolCalls={false} disables grouping
    rerender(<AgentThread messages={[completedMsg]} groupToolCalls={false} />)
    expect(container.querySelector('[data-slot="tool-group"]')).toBeNull()
    expect(container.querySelectorAll('[data-slot="tool-root"]').length).toBe(2)

    // Error inside a tool group auto-expands the group cleanly
    const failedMsg: AgentMessage = {
      id: 'm-failed',
      role: 'assistant',
      status: 'complete',
      parts: [
        {
          type: 'tool-call',
          id: 'tc-1',
          name: 'plan_release',
          status: 'success',
          durationMs: 25
        },
        {
          type: 'tool-call',
          id: 'tc-2',
          name: 'publish_tarball',
          status: 'error',
          error: 'Registry unreachable'
        }
      ]
    }
    rerender(<AgentThread messages={[failedMsg]} />)
    expect(container.querySelectorAll('[data-slot="tool-root"]').length).toBe(2)
  })

  it('supports inline user message edit/resend, multi-version branch switching, citations, metadata, follow-ups, and code wrap toggle', () => {
    const onEditMessage = vi.fn()
    const onSwitchBranch = vi.fn()
    const onClickCitation = vi.fn()
    const onOpenArtifact = vi.fn()
    const onSelectFollowUp = vi.fn()

    const messages: readonly AgentMessage[] = [
      {
        id: 'u-edit',
        role: 'user',
        timestamp: '10:02',
        content: 'Original prompt'
      },
      {
        id: 'a-rich',
        role: 'assistant',
        status: 'complete',
        branchIndex: 0,
        branchCount: 2,
        meta: {
          model: 'claude-sonnet-4',
          tokens: 1250,
          durationMs: 1800,
          cost: '$0.004'
        },
        citations: [
          {
            id: 'c-art',
            label: 'Architecture.md',
            artifact: { id: 'doc-arch', title: 'Architecture.md' }
          },
          {
            id: 'c-ext',
            label: 'External Spec',
            href: 'https://example.com/spec'
          },
          {
            id: 'c-bad',
            label: 'Blocked Link',
            href: 'javascript:alert(1)'
          }
        ],
        parts: [
          {
            type: 'text',
            text: 'Summary:\n\n```ts\nconst veryLongLine = "hello world"\n```'
          }
        ]
      }
    ]

    const { container, rerender } = render(
      <AgentThread
        messages={messages}
        onEditMessage={onEditMessage}
        onSwitchBranch={onSwitchBranch}
        onOpenArtifact={onOpenArtifact}
        followUpPrompts={[{ id: 'fu-1', label: 'Run preflight', prompt: '/deploy' }]}
        onSelectFollowUp={onSelectFollowUp}
      />
    )

    // Inline user edit: open, cancel via Esc, reopen, save via Save & Resend
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const editBox = screen.getByRole('textbox', { name: 'Edit' })
    fireEvent.keyDown(editBox, { key: 'Escape' })
    expect(screen.queryByRole('textbox', { name: 'Edit' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const editBox2 = screen.getByRole('textbox', { name: 'Edit' })
    fireEvent.change(editBox2, { target: { value: '  Updated prompt  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save & Resend' }))
    expect(onEditMessage).toHaveBeenCalledWith(messages[0], 'Updated prompt')

    // Branch switcher: 1 / 2 with Previous disabled and Next firing onSwitchBranch(msg, 1)
    expect(screen.getByText('1 / 2')).toBeTruthy()
    const prevBtn = screen.getByRole('button', { name: 'Previous version' })
    const nextBtn = screen.getByRole('button', { name: 'Next version' })
    expect(prevBtn.hasAttribute('disabled')).toBe(true)
    expect(nextBtn.hasAttribute('disabled')).toBe(false)
    fireEvent.click(nextBtn)
    expect(onSwitchBranch).toHaveBeenCalledWith(messages[1], 1)

    // Citations: artifact fallback, safe https link, unsafe javascript: blocked as non-interactive span
    fireEvent.click(screen.getByRole('button', { name: /Architecture\.md/i }))
    expect(onOpenArtifact).toHaveBeenCalledWith({
      id: 'doc-arch',
      title: 'Architecture.md'
    })

    const extLink = screen.getByRole('link', { name: /External Spec/i })
    expect(extLink.getAttribute('href')).toBe('https://example.com/spec')
    expect(extLink.getAttribute('rel')).toBe('noopener noreferrer')

    const blocked = screen.getByText('Blocked Link').closest('[data-interactive]')
    expect(blocked?.getAttribute('data-interactive')).toBe('false')

    // Custom onClickCitation takes precedence
    rerender(
      <AgentThread
        messages={messages}
        onClickCitation={onClickCitation}
        onOpenArtifact={onOpenArtifact}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /Architecture\.md/i }))
    expect(onClickCitation).toHaveBeenCalledTimes(1)

    // Metadata footer displays model, tokens, duration, cost
    expect(screen.getByText('claude-sonnet-4')).toBeTruthy()
    expect(screen.getByText('1,250 tok')).toBeTruthy()
    expect(screen.getByText('1.8s')).toBeTruthy()
    expect(screen.getByText('$0.004')).toBeTruthy()

    // Code block wrap toggle keeps constant aria-label and updates aria-pressed + data-wrap
    const wrapBtn = screen.getByRole('button', { name: 'Wrap lines' })
    expect(wrapBtn.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelector('pre')?.hasAttribute('data-wrap')).toBe(false)
    fireEvent.click(wrapBtn)
    expect(container.querySelector('pre')?.hasAttribute('data-wrap')).toBe(true)
    expect(wrapBtn.getAttribute('aria-pressed')).toBe('true')
    expect(wrapBtn.getAttribute('title')).toBe('No wrap')

    // Follow-up suggestion chips render when idle and hide while streaming
    rerender(
      <AgentThread
        messages={messages}
        followUpPrompts={[{ id: 'fu-1', label: 'Run preflight', prompt: '/deploy' }]}
        onSelectFollowUp={onSelectFollowUp}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Run preflight' }))
    expect(onSelectFollowUp).toHaveBeenCalledWith({
      id: 'fu-1',
      label: 'Run preflight',
      prompt: '/deploy'
    })

    rerender(
      <AgentThread
        messages={[
          {
            id: 'a-live',
            role: 'assistant',
            status: 'streaming',
            content: 'Working'
          }
        ]}
        followUpPrompts={[{ id: 'fu-1', label: 'Run preflight', prompt: '/deploy' }]}
        onSelectFollowUp={onSelectFollowUp}
      />
    )
    expect(screen.queryByRole('button', { name: 'Run preflight' })).toBeNull()
  })

  it('supports / slash commands, @ mentions WAI-ARIA combobox, clean toolbar swapping/toggling, and hardened preview URL sanitization in PromptComposer', () => {
    const onSelectSlashCommand = vi.fn()
    const onSelectMention = vi.fn()
    const onSubmit = vi.fn()

    const { container } = render(
      <PromptComposer
        onSubmit={onSubmit}
        slashCommands={[
          {
            id: 'c1',
            command: 'review',
            label: 'Review',
            description: 'Audit architecture'
          },
          {
            id: 'c2',
            command: 'deploy',
            label: 'Deploy',
            description: 'Run preflight'
          }
        ]}
        onSelectSlashCommand={onSelectSlashCommand}
        mentions={[
          {
            id: 'm1',
            label: 'layoutEngine.ts',
            kind: 'TypeScript',
            subtitle: 'src/layout.ts'
          },
          {
            id: 'm2',
            label: 'system-flow.mmd',
            kind: 'Mermaid',
            subtitle: 'docs/flow.mmd'
          }
        ]}
        onSelectMention={onSelectMention}
        attachments={[
          {
            id: 'img-safe',
            name: 'shot.png',
            previewUrl: 'data:image/png;base64,iVBORw0KGgo='
          },
          {
            id: 'img-svg-blocked',
            name: 'icon.svg',
            previewUrl: 'data:image/svg+xml,<svg onload=alert(1)/>'
          },
          {
            id: 'img-proto-rel-blocked',
            name: 'track.png',
            previewUrl: '//attacker.example/pixel.png'
          },
          {
            id: 'img-backslash-blocked',
            name: 'bs.png',
            previewUrl: '/\\attacker.example/x.png'
          },
          {
            id: 'img-unsafe',
            name: 'xss.svg',
            previewUrl: 'javascript:alert(1)'
          }
        ]}
      />
    )

    // Only safe raster data:image/png renders <img>; svg, protocol-relative, backslash, and javascript: are stripped
    const thumbs = container.querySelectorAll('img.kumi-ai-attachment-thumb')
    expect(thumbs.length).toBe(1)
    expect(thumbs[0]?.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=')

    const textarea = screen.getByRole('combobox', { name: 'Message input' })
    expect(textarea.getAttribute('aria-haspopup')).toBe('listbox')

    // Typing / opens slash command listbox; ArrowDown + Enter selects second command without submitting
    fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })
    expect(screen.getByRole('listbox', { name: 'Slash commands' })).toBeTruthy()
    fireEvent.keyDown(textarea, { key: 'ArrowDown' })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSelectSlashCommand).toHaveBeenCalledWith(
      expect.objectContaining({ command: 'deploy' })
    )
    expect(onSubmit).not.toHaveBeenCalled()
    // Why: Narrow HTMLElement to HTMLTextAreaElement for value assertion.
    expect((textarea as HTMLTextAreaElement).value).toBe('/deploy ')

    // Clicking toolbar / then @ swaps prefix cleanly in-place without stacking "/ @"
    fireEvent.click(screen.getByRole('button', { name: 'Slash commands' }))
    // Why: Narrow HTMLElement to HTMLTextAreaElement for value assertion.
    expect((textarea as HTMLTextAreaElement).value).toBe('/deploy /')
    fireEvent.click(screen.getByRole('button', { name: 'Mention context' }))
    // Why: Narrow HTMLElement to HTMLTextAreaElement for value assertion.
    expect((textarea as HTMLTextAreaElement).value).toBe('/deploy @')
    expect(screen.getByRole('listbox', { name: 'Mention context' })).toBeTruthy()

    // Clicking @ a second time toggles off and removes the empty @ prefix cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Mention context' }))
    expect(screen.queryByRole('listbox')).toBeNull()
    // Why: Narrow HTMLElement to HTMLTextAreaElement for value assertion.
    expect((textarea as HTMLTextAreaElement).value).toBe('/deploy ')

    // Opening @ again and selecting an option inserts the mention cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Mention context' }))
    fireEvent.click(screen.getByRole('option', { name: /layoutEngine\.ts/i }))
    expect(onSelectMention).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }))
    // Why: Narrow HTMLElement to HTMLTextAreaElement for value assertion.
    expect((textarea as HTMLTextAreaElement).value).toBe('/deploy @layoutEngine.ts ')

    // Non-matching query renders role="status" empty feedback outside any role="listbox"
    fireEvent.change(textarea, {
      target: { value: '/zzz-none', selectionStart: 9 }
    })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('No matching suggestions')

    // Escape closes popover cleanly
    fireEvent.keyDown(textarea, { key: 'Escape' })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('toggles running ToolCallGroup collapse, renders static header on empty payloads, and guards hostless citations and unstyled live region', () => {
    const onEditMessage = vi.fn()

    const initialGroupMsg: AgentMessage = {
      id: 'm-dyn',
      role: 'assistant',
      status: 'complete',
      parts: [
        { type: 'tool-call', id: 't1', name: 'plan', status: 'running' },
        {
          type: 'tool-call',
          id: 't2',
          name: 'deploy',
          status: 'pending',
          input: { env: 'prod' }
        }
      ]
    }

    const { rerender, container } = render(
      <AgentThread
        messages={[{ id: 'u-1', role: 'user', content: 'Deploy release' }, initialGroupMsg]}
        onEditMessage={onEditMessage}
      />
    )

    // User manually collapses running group
    const groupTrigger = screen.getByRole('button', {
      name: /Running 1 tool/i
    })
    expect(groupTrigger.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(groupTrigger)
    expect(groupTrigger.getAttribute('aria-expanded')).toBe('false')

    // Transitioning all tools to success updates summary cleanly
    rerender(
      <AgentThread
        messages={[
          { id: 'u-1', role: 'user', content: 'Deploy release' },
          {
            ...initialGroupMsg,
            parts: [
              { type: 'tool-call', id: 't1', name: 'plan', status: 'success' },
              {
                type: 'tool-call',
                id: 't2',
                name: 'deploy',
                status: 'success',
                input: { env: 'prod' }
              }
            ]
          }
        ]}
        onEditMessage={onEditMessage}
      />
    )

    expect(screen.getByRole('button', { name: /Used 2 tools/i })).toBeTruthy()

    // Empty-string input on ToolCallCard without custom renderPayload must render static header (no disabled button)
    const { container: toolContainer } = render(
      <ToolCallCard name="noop" status="success" input="" />
    )
    expect(toolContainer.querySelector('button.kumi-ai-tool-trigger')).toBeNull()
    expect(toolContainer.querySelector('[data-static]')).not.toBeNull()

    // Hostless https:// citation href is blocked cleanly; unstyled live region stays visually hidden
    const { container: unstyledContainer } = render(
      <AgentThread
        unstyled
        messages={[
          {
            id: 'a-cit',
            role: 'assistant',
            status: 'complete',
            content: 'Done',
            citations: [{ id: 'bad-hostless', label: 'Hostless', href: 'https://' }]
          }
        ]}
      />
    )
    const srEl = unstyledContainer.querySelector('[role="status"][aria-live="polite"]')
    expect(srEl?.getAttribute('style')).toContain('position: absolute')
    expect(screen.queryByRole('link', { name: /Hostless/i })).toBeNull()
    expect(container.querySelector('[data-slot="thread-root"]')).not.toBeNull()
  })

  it('supports sanitized highlightCode rendering in AgentThread fenced code blocks and falls back safely on error', () => {
    const highlightCode = vi.fn(
      (code: string, lang: string) =>
        `<span class="tok-lang-${lang}" data-tok="kw">${code}</span><script>alert(1)</script><img src="x" onerror="alert(2)">`
    )

    const { container, rerender } = render(
      <AgentThread
        highlightCode={highlightCode}
        messages={[
          {
            id: 'hl-1',
            role: 'assistant',
            status: 'complete',
            content: 'Here is code:\n\n```ts\nconst answer = 42\n```'
          }
        ]}
      />
    )

    expect(highlightCode).toHaveBeenCalledWith('const answer = 42', 'ts')
    const highlightedSpan = container.querySelector('code[data-highlighted] span.tok-lang-ts')
    expect(highlightedSpan?.textContent).toBe('const answer = 42')
    expect(highlightedSpan?.getAttribute('data-tok')).toBe('kw')
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.innerHTML.toLowerCase()).not.toContain('onerror')

    // Faulty highlighter falls back gracefully to plain code text
    rerender(
      <AgentThread
        highlightCode={() => {
          throw new Error('highlighter boom')
        }}
        messages={[
          {
            id: 'hl-2',
            role: 'assistant',
            status: 'complete',
            content: '```py\nprint("ok")\n```'
          }
        ]}
      />
    )
    expect(container.querySelector('pre code')?.textContent).toContain('print("ok")')
  })

  it('renders native structured model selector in PromptComposer via SelectAdapter', async () => {
    const onModelChange = vi.fn()
    render(
      <KumiProvider>
        <PromptComposer
          modelLabel="Assistant model"
          modelValue="gemini-2.5-pro"
          onModelChange={onModelChange}
          modelOptions={[
            {
              value: 'gemini-2.5-pro',
              label: 'Gemini 2.5 Pro',
              badge: 'Pro',
              group: 'Google'
            },
            {
              value: 'gemini-2.5-flash',
              label: 'Gemini 2.5 Flash',
              badge: 'Fast',
              group: 'Google'
            }
          ]}
        />
      </KumiProvider>
    )

    const trigger = screen.getByRole('combobox', { name: 'Assistant model' })
    expect(trigger.textContent).toContain('Gemini 2.5 Pro')
    expect(trigger.textContent).toContain('Pro')

    fireEvent.click(trigger)
    const flashOption = await screen.findByRole('option', {
      name: /Gemini 2\.5 Flash/i
    })
    fireEvent.pointerDown(flashOption)
    fireEvent.pointerUp(flashOption)
    fireEvent.click(flashOption)
    await waitFor(() => {
      expect(onModelChange).toHaveBeenCalledWith('gemini-2.5-flash')
    })
  })

  it('renders ATX headings, blockquotes, italic, and sanitized links in FallbackFormattedText and stamps data-empty when empty', () => {
    const { container, rerender } = render(<AgentThread messages={[]} />)

    const emptyList = container.querySelector('[data-slot="thread-list"]')
    expect(emptyList?.hasAttribute('data-empty')).toBe(true)

    rerender(
      <AgentThread
        messages={[
          {
            id: 'md-1',
            role: 'assistant',
            status: 'complete',
            content: [
              '### Calculation Result',
              '',
              '> Note: revenue uses *net* MRR (`2 * 3 * 4`).',
              '',
              'See [Beacon Docs](https://beacon.example.com/docs) and [blocked](javascript:alert(1)).'
            ].join('\n')
          }
        ]}
      />
    )

    expect(container.querySelector('[data-slot="thread-list"]')?.hasAttribute('data-empty')).toBe(
      false
    )

    const h3 = screen.getByRole('heading', { level: 3, name: 'Calculation Result' })
    expect(h3.className).toContain('kumi-ai-heading')
    expect(container.textContent).not.toContain('###')

    const quote = container.querySelector('blockquote.kumi-ai-blockquote')
    expect(quote).not.toBeNull()
    expect(quote?.querySelector('em')?.textContent).toBe('net')
    expect(quote?.querySelector('code')?.textContent).toBe('2 * 3 * 4')

    const safeLink = screen.getByRole('link', { name: 'Beacon Docs' })
    expect(safeLink.getAttribute('href')).toBe('https://beacon.example.com/docs')
    expect(safeLink.getAttribute('rel')).toBe('noopener noreferrer')
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull()
    expect(container.textContent).toContain('blocked')
  })

  it('portals PromptComposer / and @ suggestions outside overflow:hidden AgentThread with viewport-aware flipping, clamping, scroll/resize tracking, scroll fade flags, unstyled positioning, and RTL/dark scope', () => {
    const slashCommands = [
      { id: 's1', command: 'review', label: 'Review', description: 'Audit code' },
      { id: 's2', command: 'deploy', label: 'Deploy', description: 'Run release' },
      { id: 's3', command: 'explain', label: 'Explain', description: 'Explain diff' }
    ]
    const mentions = [
      { id: 'm1', label: 'AgentThread.tsx', kind: 'File', subtitle: 'src/components/ai' },
      { id: 'm2', label: 'PromptComposer.tsx', kind: 'File', subtitle: 'src/components/ai' }
    ]

    Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true })

    // 1. Inside AgentThread (overflow: hidden) + KumiProvider dark/rtl: portaled outside thread root, flipped above when near bottom
    const { container, unmount } = render(
      <KumiProvider data-theme="dark" dir="rtl">
        <AgentThread
          messages={[{ id: 'm1', role: 'user', content: 'Hi' }]}
          composer={
            <PromptComposer
              slashCommands={slashCommands}
              mentions={mentions}
              classNames={{ suggestions: 'custom-sug-class' }}
            />
          }
        />
      </KumiProvider>
    )

    const threadRoot = container.querySelector<HTMLElement>('[data-slot="thread-root"]')
    const composerRoot = container.querySelector<HTMLElement>('[data-slot="composer-root"]')
    expect(threadRoot).not.toBeNull()
    expect(composerRoot).not.toBeNull()

    let composerRect = {
      top: 500,
      bottom: 560,
      left: 620,
      right: 980,
      width: 360,
      height: 60,
      x: 620,
      y: 500,
      toJSON: () => ({})
    }
    if (composerRoot) {
      vi.spyOn(composerRoot, 'getBoundingClientRect').mockImplementation(() => composerRect)
    }

    const textarea = screen.getByRole('combobox', { name: 'Message input' })
    fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })

    const popup = document.querySelector<HTMLElement>('[data-slot="composer-suggestions"]')
    expect(popup).not.toBeNull()
    // Portaled outside overflow:hidden .kumi-ai-thread into KumiProvider's dark portal host
    expect(threadRoot?.contains(popup)).toBe(false)
    expect(popup?.closest('[data-theme="dark"]')).not.toBeNull()
    expect(popup?.getAttribute('dir')).toBe('rtl')
    expect(popup?.classList.contains('custom-sug-class')).toBe(true)
    expect(popup?.getAttribute('data-placement')).toBe('top')
    expect(popup?.style.position).toBe('fixed')
    expect(popup?.style.bottom).toBe('108px')
    // Clamped horizontally inside 800px viewport (800 - 360 - 8 = 432px)
    expect(popup?.style.left).toBe('432px')

    // Scroll fade indicators: marks data-scroll-bottom when scrollable, updates on scroll to bottom
    const listbox = screen.getByRole('listbox', { name: 'Slash commands' })
    let scrollTop = 0
    Object.defineProperty(listbox, 'scrollHeight', { value: 420, configurable: true })
    Object.defineProperty(listbox, 'clientHeight', { value: 180, configurable: true })
    Object.defineProperty(listbox, 'scrollTop', {
      get: () => scrollTop,
      set: (v: number) => {
        scrollTop = v
      },
      configurable: true
    })
    fireEvent.scroll(listbox)
    expect(listbox.hasAttribute('data-scroll-bottom')).toBe(true)
    expect(listbox.hasAttribute('data-scroll-top')).toBe(false)

    scrollTop = 240
    fireEvent.scroll(listbox)
    expect(listbox.hasAttribute('data-scroll-bottom')).toBe(false)
    expect(listbox.hasAttribute('data-scroll-top')).toBe(true)

    // Move composer near top of viewport and trigger resize/scroll -> flips below
    composerRect = {
      ...composerRect,
      top: 24,
      bottom: 84,
      left: -40,
      right: 320,
      x: -40,
      y: 24
    }
    fireEvent(window, new Event('scroll'))
    expect(popup?.getAttribute('data-placement')).toBe('bottom')
    expect(popup?.style.top).toBe('92px')
    // Clamped to left viewport margin (8px)
    expect(popup?.style.left).toBe('8px')

    // @ mentions also portal outside thread root
    fireEvent.change(textarea, { target: { value: '@', selectionStart: 1 } })
    const mentionPopup = document.querySelector<HTMLElement>(
      '[data-slot="composer-suggestions"][data-kind="mention"]'
    )
    expect(mentionPopup).not.toBeNull()
    expect(threadRoot?.contains(mentionPopup)).toBe(false)
    unmount()

    // 2. Standalone dark wrapper (no KumiProvider): mirrors data-theme="dark" onto portaled popup
    const { container: darkStandalone, unmount: unmountDark } = render(
      <div data-theme="dark">
        <PromptComposer slashCommands={slashCommands} />
      </div>
    )
    const darkInput = screen.getByRole('combobox', { name: 'Message input' })
    fireEvent.change(darkInput, { target: { value: '/', selectionStart: 1 } })
    const darkPopup = document.querySelector<HTMLElement>('[data-slot="composer-suggestions"]')
    expect(darkStandalone.contains(darkPopup)).toBe(false)
    expect(darkPopup?.getAttribute('data-theme')).toBe('dark')
    expect(darkPopup?.hasAttribute('data-kumi-scope')).toBe(true)
    unmountDark()

    // 3. unstyled={true} preserves fixed viewport positioning styles & classNames.suggestions without default kumi classes
    const { container: unstyledContainer } = render(
      <PromptComposer
        unstyled
        slashCommands={slashCommands}
        classNames={{ suggestions: 'headless-suggestions' }}
      />
    )
    const unstyledRoot = unstyledContainer.querySelector<HTMLElement>('[data-slot="composer-root"]')
    if (unstyledRoot) {
      vi.spyOn(unstyledRoot, 'getBoundingClientRect').mockReturnValue({
        top: 480,
        bottom: 540,
        left: 60,
        right: 420,
        width: 360,
        height: 60,
        x: 60,
        y: 480,
        toJSON: () => ({})
      })
    }
    const unstyledInput = screen.getByRole('combobox', { name: 'Message input' })
    fireEvent.change(unstyledInput, { target: { value: '/', selectionStart: 1 } })
    const unstyledPopup = document.querySelector<HTMLElement>('[data-slot="composer-suggestions"]')
    expect(unstyledPopup).not.toBeNull()
    expect(unstyledContainer.contains(unstyledPopup)).toBe(false)
    expect(unstyledPopup?.classList.contains('headless-suggestions')).toBe(true)
    expect(unstyledPopup?.classList.contains('kumi-ai-composer-suggestions')).toBe(false)
    expect(unstyledPopup?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(unstyledPopup?.style.position).toBe('fixed')
    expect(unstyledPopup?.style.left).toBe('60px')
    expect(unstyledPopup?.style.width).toBe('360px')
    expect(unstyledPopup?.style.bottom).toBe('128px')
  })

  it('never fakes copied state when clipboard is absent or rejects across AgentThread, FallbackMarkdown, and ToolCallCard', async () => {
    const onCopyMessage = vi.fn()
    const msg: AgentMessage = {
      id: 'm-clip',
      role: 'assistant',
      status: 'complete',
      content: 'Response text\n\n```ts\nconst x = 1\n```'
    }

    // Case 1: navigator.clipboard absent (undefined)
    setMockClipboard(undefined)
    const { unmount } = render(
      <>
        <AgentThread messages={[msg]} onCopyMessage={onCopyMessage} />
        <ToolCallCard name="inspect" status="success" defaultOpen input={{ ok: true }} />
      </>
    )

    const copyButtonsAbsent = screen.getAllByRole('button', { name: 'Copy' })
    expect(copyButtonsAbsent.length).toBe(3)
    await act(async () => {
      for (const btn of copyButtonsAbsent) {
        fireEvent.click(btn)
      }
      await Promise.resolve()
    })
    expect(onCopyMessage).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
    unmount()

    // Case 2: navigator.clipboard.writeText rejects
    const rejectingWrite = vi.fn().mockRejectedValue(new Error('Permission denied'))
    setMockClipboard({ writeText: rejectingWrite })
    const { unmount: unmountReject } = render(
      <>
        <AgentThread messages={[msg]} onCopyMessage={onCopyMessage} />
        <ToolCallCard name="inspect" status="success" defaultOpen input={{ ok: true }} />
      </>
    )

    const copyButtonsReject = screen.getAllByRole('button', { name: 'Copy' })
    await act(async () => {
      for (const btn of copyButtonsReject) {
        fireEvent.click(btn)
      }
      await Promise.resolve()
    })
    expect(rejectingWrite).toHaveBeenCalledTimes(3)
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
    unmountReject()

    // Case 3: navigator.clipboard.writeText resolves -> marks Copied honestly in all 3 surfaces
    const resolvingWrite = vi.fn().mockResolvedValue(undefined)
    setMockClipboard({ writeText: resolvingWrite })
    render(
      <>
        <AgentThread messages={[msg]} onCopyMessage={onCopyMessage} />
        <ToolCallCard name="inspect" status="success" defaultOpen input={{ ok: true }} />
      </>
    )

    const copyButtonsOk = screen.getAllByRole('button', { name: 'Copy' })
    await act(async () => {
      for (const btn of copyButtonsOk) {
        fireEvent.click(btn)
      }
      await Promise.resolve()
    })
    expect(resolvingWrite).toHaveBeenCalledTimes(3)
    expect(screen.getAllByRole('button', { name: 'Copied' }).length).toBe(3)
  })

  it('memoizes buildHighlightedNodes in FallbackMarkdown so streaming prose tokens and wrap toggles do not re-highlight completed code blocks', () => {
    const highlightCode = vi.fn(
      (code: string, lang: string) => `<span class="hl-${lang}">${code}</span>`
    )

    const { rerender } = render(
      <AgentThread
        highlightCode={highlightCode}
        messages={[
          {
            id: 'm-memo',
            role: 'assistant',
            status: 'streaming',
            content: '```ts\nconst stable = 1\n```\n\nToken 1'
          }
        ]}
      />
    )
    expect(highlightCode).toHaveBeenCalledTimes(1)

    // Streaming more tokens in prose after the completed fence must NOT re-invoke highlightCode
    rerender(
      <AgentThread
        highlightCode={highlightCode}
        messages={[
          {
            id: 'm-memo',
            role: 'assistant',
            status: 'streaming',
            content: '```ts\nconst stable = 1\n```\n\nToken 1 token 2 token 3'
          }
        ]}
      />
    )
    expect(highlightCode).toHaveBeenCalledTimes(1)

    // Toggling wrap lines inside the code block must NOT re-invoke highlightCode
    fireEvent.click(screen.getByRole('button', { name: 'Wrap lines' }))
    expect(highlightCode).toHaveBeenCalledTimes(1)
  })

  it('guards inline edit Escape and Ctrl/Meta+Enter during Safari IME composition and cancels exitEditMode requestAnimationFrame on unmount', () => {
    const onEditMessage = vi.fn()
    const messages: readonly AgentMessage[] = [
      { id: 'u-ime', role: 'user', content: 'Initial text' }
    ]

    const { unmount } = render(<AgentThread messages={messages} onEditMessage={onEditMessage} />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const editBox = screen.getByRole('textbox', { name: 'Edit' })
    fireEvent.change(editBox, { target: { value: 'Composing edit' } })

    // Safari IME compositionStart -> Escape and Ctrl/Meta+Enter must be ignored
    fireEvent.compositionStart(editBox)
    fireEvent.keyDown(editBox, { key: 'Escape' })
    expect(screen.getByRole('textbox', { name: 'Edit' })).toBeTruthy()
    fireEvent.keyDown(editBox, { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(editBox, { key: 'Enter', metaKey: true })
    expect(onEditMessage).not.toHaveBeenCalled()

    // After compositionEnd, Ctrl+Enter saves & schedules focus-restoration RAF
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(4242)
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame')

    fireEvent.compositionEnd(editBox)
    fireEvent.keyDown(editBox, { key: 'Enter', ctrlKey: true })
    expect(onEditMessage).toHaveBeenCalledWith(messages[0], 'Composing edit')
    expect(rafSpy).toHaveBeenCalledTimes(1)

    // Unmounting before the scheduled RAF executes must cancel that exact frame ID
    unmount()
    expect(cancelRafSpy).toHaveBeenCalledWith(4242)
  })

  it('blocks submit, file attach/drop/paste, slash/mention triggers, and model changes when PromptComposer is disabled', () => {
    const onSubmit = vi.fn()
    const onAttachFiles = vi.fn()
    const onRemoveAttachment = vi.fn()
    const onModelChange = vi.fn()
    const onStop = vi.fn()

    const { container, rerender } = render(
      <PromptComposer
        disabled
        value="Blocked draft"
        onSubmit={onSubmit}
        onAttachFiles={onAttachFiles}
        onRemoveAttachment={onRemoveAttachment}
        attachments={[{ id: 'a1', name: 'notes.txt', size: 128 }]}
        slashCommands={[{ id: 'c1', command: 'review', label: 'Review' }]}
        mentions={[{ id: 'm1', label: 'README.md' }]}
        modelValue="m-a"
        onModelChange={onModelChange}
        modelOptions={[
          { value: 'm-a', label: 'Model A' },
          { value: 'm-b', label: 'Model B' }
        ]}
      />
    )

    const root = container.querySelector<HTMLElement>('[data-slot="composer-root"]')
    expect(root?.hasAttribute('data-disabled')).toBe(true)

    const textarea = screen.getByRole('combobox', { name: 'Message input' })
    expect(textarea.hasAttribute('disabled')).toBe(true)
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSubmit).not.toHaveBeenCalled()

    const sendBtn = screen.getByRole('button', { name: 'Send message' })
    expect(sendBtn.hasAttribute('disabled')).toBe(true)
    fireEvent.click(sendBtn)
    expect(onSubmit).not.toHaveBeenCalled()

    // Attach button, hidden file input, paste, and file drop all blocked
    const attachBtn = screen.getByRole('button', { name: 'Attach files' })
    expect(attachBtn.hasAttribute('disabled')).toBe(true)
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(fileInput?.disabled).toBe(true)
    const file = new File(['abc'], 'a.txt', { type: 'text/plain' })
    if (fileInput) {
      fireEvent.change(fileInput, { target: { files: [file] } })
    }
    if (root) {
      const dropEvent = createEvent.drop(root)
      Object.defineProperty(dropEvent, 'dataTransfer', {
        value: { types: ['Files'], files: [file] }
      })
      fireEvent(root, dropEvent)
    }
    const pasteEvent = createEvent.paste(textarea)
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: { files: [file], items: [{ kind: 'file', getAsFile: () => file }], getData: () => '' }
    })
    fireEvent(textarea, pasteEvent)
    expect(onAttachFiles).not.toHaveBeenCalled()

    // Remove attachment, slash, mention, and model selector all disabled
    expect(screen.getByRole('button', { name: 'Remove notes.txt' }).hasAttribute('disabled')).toBe(
      true
    )
    expect(screen.getByRole('button', { name: 'Slash commands' }).hasAttribute('disabled')).toBe(
      true
    )
    expect(screen.getByRole('button', { name: 'Mention context' }).hasAttribute('disabled')).toBe(
      true
    )
    const modelTrigger = screen.getByRole('combobox', { name: 'Select model' })
    expect(
      modelTrigger.hasAttribute('disabled') ||
        modelTrigger.getAttribute('aria-disabled') === 'true' ||
        modelTrigger.hasAttribute('data-disabled')
    ).toBe(true)
    fireEvent.click(modelTrigger)
    expect(screen.queryByRole('option', { name: /Model B/i })).toBeNull()
    expect(onModelChange).not.toHaveBeenCalled()

    // Streaming + disabled also blocks Stop callback
    rerender(<PromptComposer disabled streaming onStop={onStop} />)
    const stopBtn = screen.getByRole('button', { name: 'Stop generating' })
    expect(stopBtn.hasAttribute('disabled')).toBe(true)
    fireEvent.click(stopBtn)
    expect(onStop).not.toHaveBeenCalled()
  })

  it('propagates compact density, wires dropOverlay slot className, and honors custom tokenCount/codeDefaultLanguage/escapeKey labels', () => {
    const onAttachFiles = vi.fn()
    const { container } = render(
      <KumiProvider density="compact">
        <AgentThread
          labels={{
            tokenCount: (n) => `${n} tokens`,
            codeDefaultLanguage: 'plain',
            escapeKey: 'ESC!'
          }}
          messages={[
            {
              id: 'm-compact',
              role: 'assistant',
              status: 'complete',
              meta: { tokens: 512 },
              parts: [
                { type: 'reasoning', content: 'Checking density', durationMs: 300 },
                { type: 'tool-call', id: 'tc-c', name: 'read_file', status: 'success' },
                { type: 'text', text: '```\nhello\n```' }
              ]
            }
          ]}
          composer={
            <PromptComposer
              onAttachFiles={onAttachFiles}
              slashCommands={[{ id: 's1', command: 'help', label: 'Help' }]}
              labels={{ escapeKey: 'ESC!' }}
              classNames={{ dropOverlay: 'custom-drop-overlay' }}
            />
          }
        />
      </KumiProvider>
    )

    // Compact density stamped across thread, reasoning, tool card, composer, and portaled suggestions
    expect(
      container.querySelector('[data-slot="thread-root"]')?.getAttribute('data-kumi-density')
    ).toBe('compact')
    expect(
      container.querySelector('[data-slot="reasoning-root"]')?.getAttribute('data-kumi-density')
    ).toBe('compact')
    expect(
      container.querySelector('[data-slot="tool-root"]')?.getAttribute('data-kumi-density')
    ).toBe('compact')
    expect(
      container.querySelector('[data-slot="composer-root"]')?.getAttribute('data-kumi-density')
    ).toBe('compact')

    // Custom tokenCount and codeDefaultLanguage labels wired cleanly
    expect(screen.getByText('512 tokens')).toBeTruthy()
    expect(screen.getByText('plain')).toBeTruthy()

    // Custom escapeKey label + compact density on portaled suggestions
    const composerInput = screen.getByRole('combobox', { name: 'Message input' })
    fireEvent.change(composerInput, { target: { value: '/', selectionStart: 1 } })
    const suggestionsPopup = document.querySelector<HTMLElement>(
      '[data-slot="composer-suggestions"]'
    )
    expect(suggestionsPopup?.getAttribute('data-kumi-density')).toBe('compact')
    expect(screen.getByText('ESC!')).toBeTruthy()

    // dropOverlay slot className applied when dragging files over composer
    const composerRoot = container.querySelector<HTMLElement>('[data-slot="composer-root"]')
    expect(composerRoot).not.toBeNull()
    if (composerRoot) {
      const dragEnter = createEvent.dragEnter(composerRoot)
      Object.defineProperty(dragEnter, 'dataTransfer', {
        value: { types: ['Files'] }
      })
      fireEvent(composerRoot, dragEnter)
    }
    const overlay = container.querySelector<HTMLElement>('[data-slot="composer-drop-overlay"]')
    expect(overlay).not.toBeNull()
    expect(overlay?.classList.contains('kumi-ai-composer-drop-overlay')).toBe(true)
    expect(overlay?.classList.contains('custom-drop-overlay')).toBe(true)
  })

  it('keeps FallbackMarkdown host-agnostic without private entity syntax parsing while supporting custom renderMarkdown', () => {
    const msg: AgentMessage = {
      id: 'a-md',
      role: 'assistant',
      status: 'complete',
      content: 'See [[doc:d-1|Plan]] and **bold** [Kumi](https://example.com).'
    }

    const { container, rerender } = render(<AgentThread messages={[msg]} />)
    expect(container.querySelector('[data-slot="entity-chip"]')).toBeNull()
    expect(container.textContent).toContain('[[doc:d-1|Plan]]')
    expect(container.querySelector('strong')?.textContent).toBe('bold')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com')

    rerender(
      <AgentThread
        messages={[msg]}
        renderMarkdown={(md, m) => (
          <div data-testid="custom-md" data-msg={m.id}>
            {md}
          </div>
        )}
      />
    )
    expect(screen.getByTestId('custom-md').getAttribute('data-msg')).toBe('a-md')
  })

  it('collapses long finalized assistant messages with fade mask and Expand/Collapse toggle while keeping streaming messages expanded', () => {
    const longText = 'Detailed architectural analysis paragraph. '.repeat(20) // > 520 chars
    const shortText = 'Short reply.'
    const messages: readonly AgentMessage[] = [
      { id: 'u-long', role: 'user', content: longText },
      { id: 'a-short', role: 'assistant', status: 'complete', content: shortText },
      { id: 'a-long-1', role: 'assistant', status: 'complete', content: longText },
      { id: 'a-long-2', role: 'assistant', status: 'complete', content: `${longText} Second.` }
    ]

    // Default (collapseLongMessages omitted / false): backwards-compatible, nothing collapsed
    const { container, rerender } = render(<AgentThread messages={messages} />)
    expect(screen.queryByRole('button', { name: 'Expand message' })).toBeNull()
    expect(container.querySelector('[data-slot="message-body"]')).toBeNull()

    // collapseLongMessages={true}: defaults to { maxHeight: 260, minChars: 520 }
    rerender(
      <AgentThread
        messages={messages}
        collapseLongMessages
        classNames={{ collapseToggle: 'custom-collapse-btn' }}
      />
    )

    // User long message and short assistant message are NOT collapsed; both long assistant messages ARE collapsed
    const expandButtons = screen.getAllByRole('button', { name: 'Expand message' })
    expect(expandButtons.length).toBe(2)

    const firstToggle = expandButtons[0]
    expect(firstToggle).toBeDefined()
    expect(firstToggle?.getAttribute('aria-expanded')).toBe('false')
    expect(firstToggle?.classList.contains('custom-collapse-btn')).toBe(true)
    const controlledId = firstToggle?.getAttribute('aria-controls')
    expect(controlledId).toBeTruthy()

    const firstBody = controlledId ? document.getElementById(controlledId) : null
    expect(firstBody?.getAttribute('data-slot')).toBe('message-body')
    expect(firstBody?.hasAttribute('data-collapsed')).toBe(true)
    expect(firstBody?.style.maxHeight).toBe('260px')
    expect(firstBody?.style.overflow).toBe('hidden')

    // Expanding first long message updates aria-expanded & label independently without affecting second message
    if (firstToggle) {
      fireEvent.click(firstToggle)
    }
    expect(firstToggle?.getAttribute('aria-expanded')).toBe('true')
    expect(firstToggle?.textContent).toBe('Collapse message')
    expect(firstBody?.hasAttribute('data-collapsed')).toBe(false)
    expect(firstBody?.style.maxHeight).toBe('')
    expect(screen.getAllByRole('button', { name: 'Expand message' }).length).toBe(1)

    // Clicking Collapse message re-collapses cleanly
    if (firstToggle) {
      fireEvent.click(firstToggle)
    }
    expect(firstToggle?.getAttribute('aria-expanded')).toBe('false')
    expect(firstToggle?.textContent).toBe('Expand message')
    expect(firstBody?.hasAttribute('data-collapsed')).toBe(true)
    expect(firstBody?.style.maxHeight).toBe('260px')

    // Streaming assistant message exceeding minChars MUST stay expanded until finalized
    rerender(
      <AgentThread
        collapseLongMessages={{ maxHeight: 180, minChars: 100 }}
        labels={{ expandMessage: '展开消息', collapseMessage: '收起消息' }}
        messages={[{ id: 'a-stream', role: 'assistant', status: 'streaming', content: longText }]}
      />
    )
    const streamingBody = container.querySelector<HTMLElement>('[data-slot="message-body"]')
    expect(streamingBody?.hasAttribute('data-collapsed')).toBe(false)
    expect(streamingBody?.style.maxHeight).toBe('')
    expect(screen.queryByRole('button', { name: '展开消息' })).toBeNull()

    // Once streaming completes, custom maxHeight (180px) and custom labels activate
    rerender(
      <AgentThread
        collapseLongMessages={{ maxHeight: 180, minChars: 100 }}
        labels={{ expandMessage: '展开消息', collapseMessage: '收起消息' }}
        messages={[{ id: 'a-stream', role: 'assistant', status: 'complete', content: longText }]}
      />
    )
    const zhToggle = screen.getByRole('button', { name: '展开消息' })
    expect(zhToggle.getAttribute('aria-expanded')).toBe('false')
    expect(streamingBody?.hasAttribute('data-collapsed')).toBe(true)
    expect(streamingBody?.style.maxHeight).toBe('180px')

    fireEvent.click(zhToggle)
    expect(screen.getByRole('button', { name: '收起消息' }).getAttribute('aria-expanded')).toBe(
      'true'
    )
  })

  it('formats assistant message durationMs badges and renders custom renderMessageActions alongside built-in footer actions', () => {
    const onForward = vi.fn()
    const onSaveDrive = vi.fn()
    const onRegenerate = vi.fn()

    const messages: readonly AgentMessage[] = [
      { id: 'u-dur', role: 'user', content: 'Summarize Q4', durationMs: 5000 },
      { id: 'a-ms', role: 'assistant', status: 'complete', content: 'Fast.', durationMs: 420 },
      {
        id: 'a-tenths',
        role: 'assistant',
        status: 'complete',
        content: 'Quick.',
        durationMs: 1400
      },
      {
        id: 'a-secs',
        role: 'assistant',
        status: 'complete',
        content: 'Detailed report.',
        durationMs: 39_000
      },
      {
        id: 'a-mins',
        role: 'assistant',
        status: 'complete',
        content: 'Deep research.',
        durationMs: 125_000
      },
      {
        id: 'a-exact-min',
        role: 'assistant',
        status: 'complete',
        content: 'Exact minute.',
        durationMs: 120_000
      },
      {
        id: 'a-invalid',
        role: 'assistant',
        status: 'complete',
        content: 'Invalid.',
        durationMs: -10
      }
    ]

    const { container, rerender } = render(
      <AgentThread
        messages={messages}
        onRegenerateMessage={onRegenerate}
        classNames={{ duration: 'custom-duration' }}
        renderMessageActions={(msg) =>
          msg.role === 'assistant' ? (
            <>
              <button type="button" aria-label={`Forward ${msg.id}`} onClick={() => onForward(msg)}>
                Forward
              </button>
              <button type="button" aria-label={`Save ${msg.id}`} onClick={() => onSaveDrive(msg)}>
                Save
              </button>
            </>
          ) : null
        }
      />
    )

    // Only valid assistant durationMs badges render (user & negative ignored)
    const durationNodes = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="message-duration"]')
    )
    expect(durationNodes.length).toBe(5)
    expect(durationNodes.map((n) => n.textContent)).toEqual(['420ms', '1.4s', '39s', '2m 5s', '2m'])
    expect(durationNodes[2]?.getAttribute('aria-label')).toBe('Duration: 39s')
    expect(durationNodes[2]?.classList.contains('kumi-ai-duration')).toBe(true)
    expect(durationNodes[2]?.classList.contains('custom-duration')).toBe(true)
    expect(durationNodes[2]?.querySelector('svg')).not.toBeNull()

    // Custom footer actions render alongside Copy & Regenerate and invoke callbacks with exact message
    fireEvent.click(screen.getByRole('button', { name: 'Forward a-secs' }))
    expect(onForward).toHaveBeenCalledWith(messages[3])
    fireEvent.click(screen.getByRole('button', { name: 'Save a-mins' }))
    expect(onSaveDrive).toHaveBeenCalledWith(messages[4])

    // Custom string labels.duration updates accessible label
    rerender(<AgentThread messages={[messages[3]]} labels={{ duration: '耗时' }} />)
    const strLabelNode = container.querySelector<HTMLElement>('[data-slot="message-duration"]')
    expect(strLabelNode?.textContent).toBe('39s')
    expect(strLabelNode?.getAttribute('aria-label')).toBe('耗时: 39s')

    // Custom formatter function labels.duration formats visible & accessible duration text
    rerender(
      <AgentThread
        messages={[messages[3]]}
        labels={{ duration: (formatted) => `耗时 ${formatted}` }}
      />
    )
    const fnLabelNode = container.querySelector<HTMLElement>('[data-slot="message-duration"]')
    expect(fnLabelNode?.textContent).toBe('耗时 39s')
    expect(fnLabelNode?.getAttribute('aria-label')).toBe('耗时 39s')
  })

  it('memoizes settled messages so streaming updates to the active message do not re-render earlier messages', () => {
    const renderCounts = new Map<string, number>()
    const renderMarkdown = (markdown: string, message: AgentMessage) => {
      renderCounts.set(message.id, (renderCounts.get(message.id) ?? 0) + 1)
      return <p>{markdown}</p>
    }

    const settledUser: AgentMessage = {
      id: 'u-1',
      role: 'user',
      status: 'complete',
      content: 'Explain memoization.'
    }
    const settledAssistant: AgentMessage = {
      id: 'a-1',
      role: 'assistant',
      status: 'complete',
      content: 'Settled earlier reply.'
    }
    const streamingV1: AgentMessage = {
      id: 'a-2',
      role: 'assistant',
      status: 'streaming',
      content: 'Token 1'
    }

    const { rerender } = render(
      <AgentThread
        messages={[settledUser, settledAssistant, streamingV1]}
        renderMarkdown={renderMarkdown}
        onCopyMessage={() => undefined}
        onQuoteMessage={() => undefined}
      />
    )

    expect(renderCounts.get('u-1')).toBe(1)
    expect(renderCounts.get('a-1')).toBe(1)
    expect(renderCounts.get('a-2')).toBe(1)

    // Stream two updates to a-2 while passing fresh inline event callbacks on each render.
    rerender(
      <AgentThread
        messages={[settledUser, settledAssistant, { ...streamingV1, content: 'Token 1 Token 2' }]}
        renderMarkdown={renderMarkdown}
        onCopyMessage={() => undefined}
        onQuoteMessage={() => undefined}
      />
    )
    rerender(
      <AgentThread
        messages={[
          settledUser,
          settledAssistant,
          { ...streamingV1, content: 'Token 1 Token 2 Token 3' }
        ]}
        renderMarkdown={renderMarkdown}
        onCopyMessage={() => undefined}
        onQuoteMessage={() => undefined}
      />
    )

    expect(renderCounts.get('u-1')).toBe(1)
    expect(renderCounts.get('a-1')).toBe(1)
    expect(renderCounts.get('a-2')).toBe(3)
  })

  it('consolidates live AgentProcessTimeline timers to a single 250ms interval and renders platform-neutral edit shortcut hint', () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval')
    try {
      const runningMessage: AgentMessage = {
        id: 'a-proc',
        role: 'assistant',
        status: 'streaming',
        parts: [
          {
            type: 'process',
            id: 'proc-1',
            steps: [
              {
                id: 's1',
                kind: 'thinking',
                title: 'Planning',
                status: 'running',
                content: 'Step 1'
              },
              { id: 's2', kind: 'tool', title: 'Search', status: 'running' },
              {
                id: 's3',
                kind: 'subagent',
                title: 'Researcher',
                status: 'running',
                subagent: {
                  id: 'sub-1',
                  name: 'Researcher',
                  steps: [
                    { id: 'sub-s1', kind: 'tool', title: 'Read file', status: 'running' },
                    { id: 'sub-s2', kind: 'tool', title: 'Parse AST', status: 'running' }
                  ]
                }
              }
            ]
          }
        ]
      }

      const editableUser: AgentMessage = {
        id: 'u-edit',
        role: 'user',
        status: 'complete',
        content: 'Draft prompt'
      }

      const { container, rerender } = render(
        <AgentThread messages={[editableUser, runningMessage]} onEditMessage={() => undefined} />
      )

      // 5 simultaneously running steps across parent + nested subagent MUST spawn only ONE 250ms interval.
      const intervalCalls = setIntervalSpy.mock.calls.filter(
        ([, delay]) => typeof delay === 'number'
      )
      expect(intervalCalls).toHaveLength(1)
      expect(intervalCalls[0]?.[1]).toBe(250)

      // Open inline editor and verify platform-neutral shortcut hint (not hardcoded Mac-only ⌘↵).
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
      const hint = container.querySelector('.kumi-ai-edit-hint')
      expect(hint?.textContent).toContain('Ctrl/⌘↵')

      // Custom label override works cleanly.
      rerender(
        <AgentThread
          messages={[editableUser, runningMessage]}
          onEditMessage={() => undefined}
          labels={{ submitShortcutKey: 'Ctrl+Enter' }}
        />
      )
      expect(container.querySelector('.kumi-ai-edit-hint')?.textContent).toContain('Ctrl+Enter')
    } finally {
      setIntervalSpy.mockRestore()
    }
  })

  it('invokes only onEditDraft when both onEditDraft and onEditMessage are provided, and deduplicates message.durationMs vs meta.durationMs', () => {
    const onEditDraft = vi.fn()
    const onEditMessage = vi.fn()

    const messages: readonly AgentMessage[] = [
      {
        id: 'u-both',
        role: 'user',
        content: 'Initial prompt',
        attachments: [{ id: 'a1', name: 'spec.md', size: 128 }]
      },
      {
        id: 'a-dup-dur',
        role: 'assistant',
        status: 'complete',
        content: 'Finished.',
        durationMs: 900,
        meta: {
          model: 'claude-sonnet-4',
          tokens: 512,
          durationMs: 1800,
          cost: '$0.002'
        }
      }
    ]

    const { container } = render(
      <AgentThread messages={messages} onEditDraft={onEditDraft} onEditMessage={onEditMessage} />
    )

    // Saving an edit fires ONLY onEditDraft (never double-fires onEditMessage simultaneously)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const editBox = screen.getByRole('textbox', { name: 'Edit' })
    fireEvent.change(editBox, { target: { value: 'Updated once' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save & Resend' }))

    expect(onEditDraft).toHaveBeenCalledTimes(1)
    expect(onEditDraft).toHaveBeenCalledWith(messages[0], {
      text: 'Updated once',
      attachments: messages[0]?.attachments,
      quote: null
    })
    expect(onEditMessage).not.toHaveBeenCalled()

    // Duration is deduplicated (prefers meta.durationMs and renders at most once, never duplicated in thread-meta)
    const durationNodes = container.querySelectorAll('[data-slot="message-duration"]')
    expect(durationNodes).toHaveLength(1)
    expect(durationNodes[0]?.textContent).toBe('1.8s')
    const metaNode = container.querySelector('[data-slot="thread-meta"]')
    expect(metaNode?.textContent).toContain('claude-sonnet-4')
    expect(metaNode?.textContent).toContain('512 tok')
    expect(metaNode?.textContent).toContain('$0.002')
    expect(metaNode?.textContent).not.toContain('1.8s')
    expect(metaNode?.textContent).not.toContain('900ms')
  })

  it('renders full GFM blocks (H1-H6, tables, strikethrough, task lists, safe images, indented code) and quote-aware highlight HTML in FallbackMarkdown', () => {
    const md = [
      '# H1',
      '##### H5',
      '###### H6',
      '',
      '~~deprecated~~ and ![Good](https://cdn.example.com/a.png) and ![Bad](javascript:alert(1)) and ![Svg](data:image/svg+xml,<svg/>)',
      '',
      '| Col A | Col B | Col C |',
      '| :--- | :---: | ---: |',
      '| Left | Center | Right |',
      '',
      '- [x] Completed task',
      '- [ ] Pending task',
      '',
      '---',
      '',
      '    const indented = true',
      '',
      '```ts',
      'a > b',
      '```'
    ].join('\n')

    const { container } = render(
      <AgentThread
        highlightCode={(_code, lang) =>
          lang === 'ts'
            ? '<span class="tok-op" data-op="a>b" style="color: var(--kumi-info)">a &gt; b</span><script>alert(1)</script>'
            : ''
        }
        messages={[{ id: 'a-gfm', role: 'assistant', status: 'complete', content: md }]}
      />
    )

    expect(screen.getByRole('heading', { level: 1, name: 'H1' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 5, name: 'H5' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 6, name: 'H6' })).toBeTruthy()
    expect(container.querySelector('del')?.textContent).toBe('deprecated')

    const imgs = container.querySelectorAll('img.kumi-ai-image')
    expect(imgs).toHaveLength(1)
    expect(imgs[0]?.getAttribute('src')).toBe('https://cdn.example.com/a.png')

    const headers = container.querySelectorAll<HTMLElement>('table th')
    expect(headers).toHaveLength(3)
    expect(headers[0]?.style.textAlign).toBe('left')
    expect(headers[1]?.style.textAlign).toBe('center')
    expect(headers[2]?.style.textAlign).toBe('right')

    const taskItems = container.querySelectorAll('li[data-task-item]')
    expect(taskItems).toHaveLength(2)
    expect(taskItems[0]?.getAttribute('data-checked')).toBe('true')
    expect(taskItems[1]?.getAttribute('data-checked')).toBe('false')
    expect(container.querySelector('hr.kumi-ai-hr')).not.toBeNull()
    expect(container.textContent).toContain('const indented = true')

    // Quote-aware tokenizeHtml preserves attributes containing `>` without leaking raw markup
    const opSpan = container.querySelector('code span.tok-op')
    expect(opSpan?.getAttribute('data-op')).toBe('a>b')
    expect(opSpan?.textContent).toBe('a > b')
    expect(container.textContent).not.toContain('b">')
    expect(container.querySelector('script')).toBeNull()
  })
})
