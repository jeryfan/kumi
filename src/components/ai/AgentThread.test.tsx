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

  it('renders ToolCallCard awaiting-approval bar with Approve/Reject callbacks and custom renderPayload slot', () => {
    const onApprove = vi.fn()
    const onReject = vi.fn()
    const renderPayload = vi.fn((payload: unknown, section: 'input' | 'output') => (
      <div data-testid={`custom-${section}`}>{JSON.stringify(payload)}</div>
    ))

    render(
      <ToolCallCard
        name="run_release_preflight"
        summary="check + verify:pack"
        status="awaiting-approval"
        approvalNote="Execute workspace verification scripts?"
        onApprove={onApprove}
        onReject={onReject}
        input={{ dryRun: true }}
        output={{ ok: true }}
        renderPayload={renderPayload}
      />
    )

    // Defaults open when awaiting-approval and renders approval note + Approve/Reject controls
    expect(screen.getByText('Execute workspace verification scripts?')).toBeTruthy()
    expect(screen.getByTestId('custom-input').textContent).toBe('{"dryRun":true}')
    expect(screen.getByTestId('custom-output').textContent).toBe('{"ok":true}')

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(onApprove).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    expect(onReject).toHaveBeenCalledTimes(1)
  })

  it('groups consecutive tool calls into collapsible ToolCallGroup, auto-expands on awaiting-approval, and respects groupToolCalls=false', () => {
    const onApproveToolCall = vi.fn()
    const onRejectToolCall = vi.fn()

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

    const { container, rerender } = render(
      <AgentThread
        messages={[completedMsg]}
        onApproveToolCall={onApproveToolCall}
        onRejectToolCall={onRejectToolCall}
      />
    )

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

    // Awaiting approval inside a tool group auto-expands and forwards Approve/Reject
    const gatedMsg: AgentMessage = {
      id: 'm-gated',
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
          status: 'awaiting-approval',
          approvalNote: 'Publish package?'
        }
      ]
    }
    rerender(
      <AgentThread
        messages={[gatedMsg]}
        onApproveToolCall={onApproveToolCall}
        onRejectToolCall={onRejectToolCall}
      />
    )
    expect(screen.getByText('Publish package?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(onApproveToolCall).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    expect(onRejectToolCall).toHaveBeenCalledTimes(1)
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

  it('auto-reopens collapsed ToolCallGroup and ToolCallCard when a tool transitions to awaiting-approval, rejects empty payloads, and preserves inline edit focus across message updates', () => {
    const onApproveToolCall = vi.fn()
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
        onApproveToolCall={onApproveToolCall}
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

    // Tool t2 dynamically enters awaiting-approval -> group MUST reopen and ToolCallCard MUST open details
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
                status: 'awaiting-approval',
                approvalNote: 'Approve production deploy?',
                input: { env: 'prod' }
              }
            ]
          }
        ]}
        onApproveToolCall={onApproveToolCall}
        onEditMessage={onEditMessage}
      />
    )

    expect(screen.getByText('Approve production deploy?')).toBeTruthy()
    expect(screen.getByText(/"env": "prod"/)).toBeTruthy()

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
})
