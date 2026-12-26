// Unit and integration tests for AgentProcessTimeline and AgentThread Phase 2/3 integration (thinking preview/settle, concurrent tools, MCP namespace/payloads, nested subagents, turnActive guard, error lock-open, cards variant, quote jump highlight, and lossless edit draft).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AgentProcessTimeline,
  AgentThread,
  type AgentMessage,
  type AgentProcessStep
} from './index.js'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  cleanup()
})

describe('AgentProcessTimeline', () => {
  it('renders live thinking preview with shimmer, expands full text, and auto-collapses when all steps settle cleanly', () => {
    const onOpenChange = vi.fn()
    const liveSteps: readonly AgentProcessStep[] = [
      {
        id: 's-think',
        kind: 'thinking',
        title: 'Thinking',
        status: 'running',
        durationMs: 2400,
        content: 'Step 1: inspect schema\nStep 2: compare migrations\nStep 3: validate types'
      }
    ]

    const { container, rerender } = render(
      <AgentProcessTimeline steps={liveSteps} turnActive={true} onOpenChange={onOpenChange} />
    )

    // Active timeline is open with live thinking preview & shimmer title
    expect(container.querySelector('[data-slot="process-list"]')).not.toBeNull()
    expect(screen.getByText('Thinking · 2.4s')).toBeTruthy()
    expect(container.querySelector('[data-slot="thinking-preview"]')?.textContent).toContain(
      'Step 3: validate types'
    )

    // Click thinking header to expand full unmasked reasoning body
    fireEvent.click(screen.getByRole('button', { name: /Thinking · 2\.4s/i }))
    expect(container.querySelector('[data-slot="thinking-preview"]')).toBeNull()
    expect(container.querySelector('[data-slot="process-step-body"]')?.textContent).toContain(
      'Step 1: inspect schema'
    )

    // Transition to settled complete -> auto-collapses entire timeline into one crisp summary row
    const settledSteps: readonly AgentProcessStep[] = [
      {
        id: 's-think',
        kind: 'thinking',
        title: 'Thinking',
        status: 'success',
        durationMs: 3200,
        content: 'Step 1: inspect schema\nStep 2: compare migrations\nStep 3: validate types'
      },
      {
        id: 's-tool',
        kind: 'tool',
        title: 'read_file',
        subtitle: 'src/components/ai/types.ts',
        status: 'success',
        durationMs: 1000,
        input: { path: 'src/components/ai/types.ts' },
        output: { lines: 450 }
      }
    ]

    rerender(
      <AgentProcessTimeline steps={settledSteps} turnActive={false} onOpenChange={onOpenChange} />
    )

    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(container.querySelector('[data-slot="process-list"]')).toBeNull()
    const summaryBtn = screen.getByRole('button', { name: /Completed 2 steps · 4\.2s/i })
    expect(summaryBtn.getAttribute('aria-expanded')).toBe('false')

    // Re-expanding reveals settled thinking row ("Thought for 3.2s") and tool row
    fireEvent.click(summaryBtn)
    expect(screen.getByText('Thought for 3.2s')).toBeTruthy()
    expect(screen.getByText('read_file')).toBeTruthy()
    expect(screen.getByText('src/components/ai/types.ts')).toBeTruthy()
  })

  it('renders concurrent tool steps, custom renderStepOutput, MCP server namespace/payload inspection, artifact jump, and status milestone', () => {
    const onOpenArtifact = vi.fn()
    const renderStepOutput = vi.fn((payload: unknown, section: 'input' | 'output') => (
      <div data-testid={`custom-${section}`}>{JSON.stringify(payload)}</div>
    ))

    const steps: readonly AgentProcessStep[] = [
      {
        id: 't1',
        kind: 'tool',
        title: 'grep_search',
        subtitle: 'AgentThread.tsx',
        status: 'running',
        input: { pattern: 'AgentProcessTimeline' }
      },
      {
        id: 'mcp-1',
        kind: 'mcp',
        title: 'list_pull_requests',
        toolName: 'list_pull_requests',
        subtitle: 'jeryfan/kumi',
        status: 'success',
        durationMs: 310,
        mcpServer: { name: 'github', transport: 'http' },
        input: { repo: 'jeryfan/kumi', state: 'open' },
        output: { openPrs: 2 },
        artifact: { id: 'art-pr', title: 'PR Summary' }
      },
      {
        id: 'st-1',
        kind: 'status',
        title: 'Loaded 3 workspace skills',
        status: 'success'
      }
    ]

    const { container } = render(
      <AgentProcessTimeline
        steps={steps}
        turnActive={true}
        onOpenArtifact={onOpenArtifact}
        renderStepOutput={renderStepOutput}
      />
    )

    // Spinner-only running tool indicator (no "Loading..." text)
    expect(container.querySelectorAll('.kumi-ai-spin').length).toBeGreaterThanOrEqual(1)
    expect(container.textContent).not.toContain('Loading...')

    // MCP namespace + MCP pill badge + expandable input/output inspection via custom renderStepOutput
    expect(screen.getByText('github')).toBeTruthy()
    expect(screen.getByText('list_pull_requests')).toBeTruthy()
    expect(screen.getByText('MCP')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /github.*list_pull_requests/i }))
    expect(screen.getByTestId('custom-input').textContent).toContain('jeryfan/kumi')
    expect(screen.getByTestId('custom-output').textContent).toContain('"openPrs":2')

    fireEvent.click(screen.getByRole('button', { name: 'Open artifact: PR Summary' }))
    expect(onOpenArtifact).toHaveBeenCalledWith({ id: 'art-pr', title: 'PR Summary' })

    // Status milestone row renders cleanly
    expect(screen.getByText('Loaded 3 workspace skills')).toBeTruthy()
  })

  it('renders nested subagent steps recursively, fires onOpenSubagent, guards spinners when turnActive=false, locks open on errors, and supports cards variant', () => {
    const onOpenSubagent = vi.fn()
    const ref = createRef<HTMLDivElement>()

    const steps: readonly AgentProcessStep[] = [
      {
        id: 'sub-1',
        kind: 'subagent',
        title: 'Researcher',
        status: 'running',
        subagent: {
          id: 'agent-res-1',
          name: 'Codebase Researcher',
          steps: [
            {
              id: 'child-1',
              kind: 'tool',
              title: 'find_files',
              subtitle: 'src/components/ai',
              status: 'running'
            },
            {
              id: 'child-2',
              kind: 'tool',
              title: 'run_tests',
              status: 'error',
              error: 'Assertion failed in PromptComposer'
            }
          ]
        }
      }
    ]

    const { container, rerender } = render(
      <AgentProcessTimeline
        ref={ref}
        steps={steps}
        variant="cards"
        turnActive={false}
        onOpenSubagent={onOpenSubagent}
      />
    )

    expect(ref.current).toBeInstanceOf(HTMLDivElement)
    expect(ref.current?.getAttribute('data-variant')).toBe('cards')

    // turnActive=false guards ALL orphaned running steps (top-level & nested!) from spinning
    expect(container.querySelectorAll('.kumi-ai-spin').length).toBe(0)

    // Error locks open both the timeline and the nested subagent error step
    expect(screen.getByText('Codebase Researcher')).toBeTruthy()
    expect(screen.getByText('2 steps')).toBeTruthy()
    expect(screen.getByText('find_files')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('Assertion failed in PromptComposer')

    fireEvent.click(screen.getByRole('button', { name: 'Open subagent: Codebase Researcher' }))
    expect(onOpenSubagent).toHaveBeenCalledWith('agent-res-1', steps[0])

    // Empty steps returns null
    rerender(<AgentProcessTimeline steps={[]} />)
    expect(container.firstChild).toBeNull()
  })
})

describe('AgentThread Phase 2 & Phase 3 integration', () => {
  it('integrates quotes with jump highlight pulse, structured attachments, lossless onEditDraft, and AgentProcessPart', () => {
    vi.useFakeTimers()
    const onJumpToQuote = vi.fn()
    const onQuoteMessage = vi.fn()
    const onPreviewAttachment = vi.fn()
    const onEditDraft = vi.fn()
    const onOpenSubagent = vi.fn()

    const messages: readonly AgentMessage[] = [
      {
        id: 'm-1',
        role: 'assistant',
        authorLabel: 'Architect',
        content: 'Initial plan drafted.',
        parts: [
          {
            type: 'process',
            id: 'proc-1',
            steps: [
              {
                id: 'p-mcp',
                kind: 'mcp',
                title: 'list_deployments',
                toolName: 'list_deployments',
                status: 'success',
                durationMs: 240,
                mcpServer: { name: 'cloud' },
                output: { active: 1 }
              },
              {
                id: 'p-sub',
                kind: 'subagent',
                title: 'Verifier',
                status: 'error',
                error: 'Lint warning detected',
                subagent: {
                  id: 'sub-ver',
                  name: 'Test Verifier',
                  steps: [{ id: 'v1', kind: 'tool', title: 'vitest', status: 'success' }]
                }
              }
            ]
          },
          { type: 'text', text: 'Initial plan drafted.' }
        ]
      },
      {
        id: 'm-2',
        role: 'user',
        content: 'Please ship it with these assets.',
        quote: {
          messageId: 'm-1',
          authorName: 'Architect',
          previewText: 'Initial plan drafted.'
        },
        attachments: [
          {
            id: 'img-1',
            name: 'mockup.png',
            kind: 'image',
            url: 'https://example.com/mockup.png'
          },
          {
            id: 'file-1',
            name: 'notes.md',
            size: 512
          }
        ]
      }
    ]

    const { container } = render(
      <AgentThread
        messages={messages}
        onJumpToQuote={onJumpToQuote}
        onQuoteMessage={onQuoteMessage}
        onPreviewAttachment={onPreviewAttachment}
        onEditDraft={onEditDraft}
        onOpenSubagent={onOpenSubagent}
      />
    )

    // Process part renders MCP namespace and forwards subagent callback (subagentId, step, message)
    expect(screen.getByText('cloud')).toBeTruthy()
    expect(screen.getByText('list_deployments')).toBeTruthy()
    expect(screen.getByText('MCP')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open subagent: Test Verifier' }))
    expect(onOpenSubagent).toHaveBeenCalledWith(
      'sub-ver',
      expect.objectContaining({ id: 'p-sub' }),
      messages[0]
    )

    // Structured image & file attachments call onPreviewAttachment(att, message)
    fireEvent.click(screen.getByRole('button', { name: 'Preview mockup.png' }))
    expect(onPreviewAttachment).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'img-1' }),
      messages[1]
    )
    fireEvent.click(screen.getByRole('button', { name: 'Open notes.md' }))
    expect(onPreviewAttachment).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'file-1' }),
      messages[1]
    )

    // Clicking quote block triggers onJumpToQuote and pulses data-highlighted on target article
    fireEvent.click(screen.getByRole('button', { name: 'Jump to quoted message: Architect' }))
    expect(onJumpToQuote).toHaveBeenCalledWith('m-1', messages[1])
    const targetArticle = container.querySelector('[data-message-id="m-1"]')
    expect(targetArticle?.hasAttribute('data-highlighted')).toBe(true)

    act(() => {
      vi.advanceTimersByTime(1700)
    })
    expect(targetArticle?.hasAttribute('data-highlighted')).toBe(false)

    // Reply action fires onQuoteMessage(message)
    const replyButtons = screen.getAllByRole('button', { name: 'Reply' })
    fireEvent.click(replyButtons[0] as HTMLElement) // Why: Non-empty result verified by user & assistant messages.
    expect(onQuoteMessage).toHaveBeenCalledWith(messages[0])

    // Lossless inline edit via onEditDraft preserves attachments & quote
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const editBox = screen.getByRole('textbox', { name: 'Edit' })
    fireEvent.change(editBox, { target: { value: 'Ship with updated text.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save & Resend' }))

    expect(onEditDraft).toHaveBeenCalledWith(messages[1], {
      text: 'Ship with updated text.',
      attachments: messages[1].attachments,
      quote: messages[1].quote
    })
  })
})
