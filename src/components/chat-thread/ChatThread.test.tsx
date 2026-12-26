// Unit and interaction tests for @jeryfan/kumi/chat-thread covering grouping, dividers, hover actions, reactions, inline editing, attachments, typing bar, jump-to-latest, IME-safe @/# ChatComposer, comments variant, SSR UTC timestamps, RTL, compact density, honest clipboard copy, ARIA emoji grid, and contract invariants.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { ChatComposer } from './ChatComposer.js'
import { ChatThread } from './ChatThread.js'
import type { ChatMentionCandidate, ChatMessageItem } from './types.js'

const SAMPLE_MESSAGES: readonly ChatMessageItem[] = [
  {
    id: 'm-1',
    author: { id: 'u-lin', name: 'Lin Chen', initials: 'LC', role: 'Product Lead' },
    body: 'Uploaded the updated deck for @Maya in #release-room.',
    createdAt: '2026-12-24T10:12:00Z',
    dateGroupLabel: 'Today',
    pinned: true,
    reactions: [
      { emoji: '👍', count: 2, reactedByMe: true, users: ['You', 'Maya Zhou'] },
      { emoji: '🚀', count: 1, reactedByMe: false, users: ['Lin Chen'] }
    ],
    attachments: [
      {
        id: 'att-1',
        name: 'kumi-deck.pptx',
        kind: 'slides',
        meta: 'PPTX · 4 slides',
        previewText: 'Q2 milestone review'
      }
    ],
    replyCount: 3,
    replyAuthors: [
      { id: 'u-maya', name: 'Maya Zhou', initials: 'MZ' },
      { id: 'u-alex', name: 'Alex Rivera', initials: 'AR' }
    ]
  },
  {
    id: 'm-2',
    author: { id: 'u-lin', name: 'Lin Chen', initials: 'LC', role: 'Product Lead' },
    body: 'Second message within 2 minutes should group cleanly.',
    createdAt: '2026-12-24T10:14:00Z'
  },
  {
    id: 'm-3',
    author: { id: 'u-lin', name: 'Lin Chen', initials: 'LC', role: 'Product Lead' },
    body: 'Third message 20 minutes later should start a fresh group.',
    createdAt: '2026-12-24T10:34:00Z'
  },
  {
    id: 'm-4',
    author: { id: 'u-me', name: 'You', initials: 'ME' },
    body: 'Sounds good, reviewing now!',
    createdAt: '2026-12-24T10:35:00Z',
    isOwn: true,
    editedAt: '2026-12-24T10:36:00Z',
    isHighlighted: true
  }
]

const SAMPLE_MENTIONS: readonly ChatMentionCandidate[] = [
  { id: 'u-lin', label: 'Lin Chen', subtitle: 'Product Lead', initials: 'LC', kind: 'user' },
  { id: 'u-maya', label: 'Maya Zhou', subtitle: 'Engineering', initials: 'MZ', kind: 'user' }
]

const SAMPLE_CHANNELS: readonly ChatMentionCandidate[] = [
  { id: 'ch-rel', label: 'release-room', subtitle: 'Product & Engineering', kind: 'channel' },
  { id: 'ch-des', label: 'design-review', subtitle: 'Design Systems', kind: 'channel' }
]

afterEach(cleanup)

describe('ChatThread component', () => {
  it('groups consecutive messages by same author within window, renders date/unread dividers, pinned badge, and inline mention/channel tokens', () => {
    const { container } = render(
      <ChatThread
        messages={[
          {
            id: 'g-1',
            author: { id: 'u-lin', name: 'Lin Chen', initials: 'LC' },
            body: 'First message in group for @Maya in #release-room',
            createdAt: '2026-12-24T10:12:00Z',
            dateGroupLabel: 'Today'
          },
          {
            id: 'g-2',
            author: { id: 'u-lin', name: 'Lin Chen', initials: 'LC' },
            body: 'Grouped follow-up within 2 minutes',
            createdAt: '2026-12-24T10:14:00Z'
          },
          {
            id: 'g-3',
            author: { id: 'u-lin', name: 'Lin Chen', initials: 'LC' },
            body: 'Unread divider breaks grouping even within 1 minute',
            createdAt: '2026-12-24T10:15:00Z'
          },
          {
            id: 'g-4',
            author: { id: 'u-lin', name: 'Lin Chen', initials: 'LC' },
            body: 'Pinned message starts fresh group',
            createdAt: '2026-12-24T10:16:00Z',
            pinned: true
          }
        ]}
        unreadBeforeId="g-3"
      />
    )

    expect(screen.getByRole('separator', { name: 'Today' })).toBeTruthy()
    expect(screen.getByRole('separator', { name: 'New' })).toBeTruthy()
    expect(screen.getByText('Pinned')).toBeTruthy()

    const m1 = container.querySelector('[data-message-id="g-1"]')
    const m2 = container.querySelector('[data-message-id="g-2"]')
    const m3 = container.querySelector('[data-message-id="g-3"]')
    const m4 = container.querySelector('[data-message-id="g-4"]')

    expect(m1?.hasAttribute('data-grouped')).toBe(false)
    expect(m2?.hasAttribute('data-grouped')).toBe(true)
    expect(m3?.hasAttribute('data-grouped')).toBe(false)
    expect(m4?.hasAttribute('data-grouped')).toBe(false)
    expect(m4?.hasAttribute('data-pinned')).toBe(true)

    expect(container.querySelector('[data-token="mention"]')?.textContent).toBe('@Maya')
    expect(container.querySelector('[data-token="channel"]')?.textContent).toBe('#release-room')
  })

  it('supports hover quick reactions, thread reply pill, attachment cards, and reaction pill toggles', () => {
    const onToggleReaction = vi.fn()
    const onOpenThread = vi.fn()
    const onOpenAttachment = vi.fn()

    render(
      <KumiProvider>
        <ChatThread
          messages={SAMPLE_MESSAGES}
          onToggleReaction={onToggleReaction}
          onOpenThread={onOpenThread}
          onOpenAttachment={onOpenAttachment}
        />
      </KumiProvider>
    )

    const firstMsg = screen.getByText(/Uploaded the updated deck/).closest('article')
    expect(firstMsg).toBeTruthy()

    // Quick reaction button in hover toolbar (6 default quick reactions)
    fireEvent.click(within(firstMsg as HTMLElement).getByRole('button', { name: 'React with 🔥' })) // Why: guarded by expect(firstMsg).toBeTruthy() above.
    expect(onToggleReaction).toHaveBeenCalledWith('m-1', '🔥')

    // Existing reaction pill toggle
    const thumbsPill = within(firstMsg as HTMLElement).getByRole('button', { name: '👍 2' }) // Why: guarded above.
    expect(thumbsPill.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(thumbsPill)
    expect(onToggleReaction).toHaveBeenCalledWith('m-1', '👍')

    // Clickable thread reply summary pill
    const threadPill = screen.getByText('3 replies').closest('button')
    expect(threadPill).toBeTruthy()
    fireEvent.click(threadPill as HTMLElement) // Why: guarded above.
    expect(onOpenThread).toHaveBeenCalledWith(SAMPLE_MESSAGES[0])

    // Clickable attachment card
    fireEvent.click(screen.getByRole('button', { name: 'Open kumi-deck.pptx' }))
    expect(onOpenAttachment).toHaveBeenCalledWith(
      SAMPLE_MESSAGES[0]?.attachments?.[0],
      SAMPLE_MESSAGES[0]
    )
  })

  it('supports DropdownMenuAdapter actions: pin/unpin, copy, inline edit (IME-safe), and delete with ownership scoping', () => {
    const onTogglePin = vi.fn()
    const onCopyMessage = vi.fn()
    const onEditMessage = vi.fn()
    const onDeleteMessage = vi.fn()

    render(
      <KumiProvider>
        <ChatThread
          messages={SAMPLE_MESSAGES}
          currentUserId="u-me"
          onTogglePin={onTogglePin}
          onCopyMessage={onCopyMessage}
          onEditMessage={onEditMessage}
          onDeleteMessage={onDeleteMessage}
        />
      </KumiProvider>
    )

    // Message m-1 is owned by u-lin (not currentUserId): has Unpin & Copy, NOT Edit/Delete
    const otherMsg = screen.getByText(/Uploaded the updated deck/).closest('article')
    fireEvent.click(within(otherMsg as HTMLElement).getByRole('button', { name: 'More actions' })) // Why: article exists for m-1.
    expect(screen.queryByRole('menuitem', { name: 'Edit message' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Delete message' })).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin message' }))
    expect(onTogglePin).toHaveBeenCalledWith(SAMPLE_MESSAGES[0])

    // Copy action on m-1
    fireEvent.click(within(otherMsg as HTMLElement).getByRole('button', { name: 'More actions' })) // Why: article exists for m-1.
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy text' }))
    expect(onCopyMessage).toHaveBeenCalledWith(SAMPLE_MESSAGES[0])

    // Message m-4 is owned by u-me: Edit inline + Save with Enter (and ignore IME Enter)
    const ownMsg = screen.getByText('Sounds good, reviewing now!').closest('article')
    fireEvent.click(within(ownMsg as HTMLElement).getByRole('button', { name: 'More actions' })) // Why: article exists for m-4.
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit message' }))

    const editBox = screen.getByRole('textbox', { name: 'Edit message' })
    fireEvent.change(editBox, { target: { value: 'Updated review comment!' } })
    // IME composing Enter should not save
    fireEvent.compositionStart(editBox)
    fireEvent.keyDown(editBox, { key: 'Enter' })
    expect(onEditMessage).not.toHaveBeenCalled()
    fireEvent.compositionEnd(editBox)
    // Normal Enter saves
    fireEvent.keyDown(editBox, { key: 'Enter' })
    expect(onEditMessage).toHaveBeenCalledWith('m-4', 'Updated review comment!')

    // Delete action on m-4
    fireEvent.click(within(ownMsg as HTMLElement).getByRole('button', { name: 'More actions' })) // Why: article exists for m-4.
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete message' }))
    expect(onDeleteMessage).toHaveBeenCalledWith('m-4')
  })

  it('renders typing indicator bar and Jump to latest button when scrolled away from bottom', () => {
    const { container, rerender } = render(
      <ChatThread messages={SAMPLE_MESSAGES} typingUsers={[{ id: 'u-maya', name: 'Maya Zhou' }]} />
    )

    expect(screen.getByRole('status').textContent).toContain('Maya Zhou is typing…')

    rerender(
      <ChatThread
        messages={SAMPLE_MESSAGES}
        typingUsers={[
          { id: 'u-1', name: 'Maya' },
          { id: 'u-2', name: 'Lin' },
          { id: 'u-3', name: 'Alex' },
          { id: 'u-4', name: 'Sora' }
        ]}
      />
    )
    expect(screen.getByRole('status').textContent).toContain('Maya, Lin and 2 others are typing…')

    // Simulate viewport scrolled up from bottom
    const viewport = container.querySelector('[data-slot="chat-thread-viewport"]') as HTMLDivElement // Why: viewport element is always rendered.
    Object.defineProperty(viewport, 'scrollHeight', { value: 900, configurable: true })
    Object.defineProperty(viewport, 'clientHeight', { value: 300, configurable: true })
    Object.defineProperty(viewport, 'scrollTop', { value: 120, writable: true, configurable: true })
    const scrollToSpy = vi.fn()
    viewport.scrollTo = scrollToSpy

    fireEvent.scroll(viewport)
    const jumpBtn = screen.getByRole('button', { name: 'Jump to latest' })
    fireEvent.click(jumpBtn)
    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 900 }))
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull()
  })

  it('sanitizes unsafe attachment and avatar URLs cleanly', () => {
    const { container } = render(
      <ChatThread
        messages={[
          {
            id: 'x-1',
            author: { id: 'u-1', name: 'Alice', avatarUrl: 'javascript:alert(1)' },
            body: 'Check link',
            createdAt: '10:00',
            attachments: [{ id: 'a-bad', name: 'evil.html', url: 'javascript:alert(1)' }]
          }
        ]}
      />
    )

    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull()
  })

  it('supports variant="comments" compact mode and empty state', () => {
    const { container } = render(
      <ChatThread
        variant="comments"
        messages={[]}
        onSendMessage={vi.fn()}
        data-testid="comments-thread"
      />
    )

    expect(screen.getByTestId('comments-thread').getAttribute('data-variant')).toBe('comments')
    expect(screen.getByText('No comments yet')).toBeTruthy()
    expect(screen.getByPlaceholderText('Add a comment…')).toBeTruthy()
    expect(
      container.querySelector('[data-slot="chat-composer"]')?.getAttribute('data-variant')
    ).toBe('comments')
  })
})

describe('ChatComposer component', () => {
  it('submits on Enter, preserves newline on Shift+Enter, ignores IME Enter, and supports @mention & #channel autocomplete', () => {
    const onSubmit = vi.fn()
    const onSelectMention = vi.fn()
    const onSelectChannel = vi.fn()
    const onAttachFiles = vi.fn()

    const { container } = render(
      <ChatComposer
        mentions={SAMPLE_MENTIONS}
        channels={SAMPLE_CHANNELS}
        onSubmit={onSubmit}
        onSelectMention={onSelectMention}
        onSelectChannel={onSelectChannel}
        onAttachFiles={onAttachFiles}
        leadingSlot={<span data-testid="lead-slot">Lead</span>}
        trailingSlot={<span data-testid="trail-slot">Trail</span>}
      />
    )

    expect(screen.getByTestId('lead-slot')).toBeTruthy()
    expect(screen.getByTestId('trail-slot')).toBeTruthy()

    const textarea = screen.getByRole('combobox', { name: 'Message input' }) as HTMLTextAreaElement // Why: ChatComposer renders textarea with combobox role when suggestions exist.

    // Type "@ma" to trigger @mention popup and select with Enter
    fireEvent.change(textarea, { target: { value: 'Hi @ma', selectionStart: 6 } })
    expect(screen.getByRole('listbox', { name: 'People' })).toBeTruthy()
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSelectMention).toHaveBeenCalledWith(SAMPLE_MENTIONS[1])
    expect(textarea.value).toBe('Hi @Maya Zhou ')

    // Type "#des" to trigger #channel popup, navigate, and select with Tab
    const nextWithHash = `${textarea.value}#des`
    fireEvent.change(textarea, {
      target: { value: nextWithHash, selectionStart: nextWithHash.length }
    })
    expect(screen.getByRole('listbox', { name: 'Channels' })).toBeTruthy()
    fireEvent.keyDown(textarea, { key: 'Tab' })
    expect(onSelectChannel).toHaveBeenCalledWith(SAMPLE_CHANNELS[1])
    expect(textarea.value).toBe('Hi @Maya Zhou #design-review ')

    // Shift+Enter does not submit
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true })
    expect(onSubmit).not.toHaveBeenCalled()

    // IME composing Enter does not submit
    fireEvent.compositionStart(textarea)
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSubmit).not.toHaveBeenCalled()
    fireEvent.compositionEnd(textarea)

    // Enter submits trimmed text and clears uncontrolled value
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledWith('Hi @Maya Zhou #design-review')
    expect(textarea.value).toBe('')

    // Attach files input triggers callback
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement // Why: onAttachFiles renders hidden file input.
    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    fireEvent.change(fileInput, { target: { files: [file] } })
    expect(onAttachFiles).toHaveBeenCalledWith([file])
  })

  it('honors AGENTS.md contract on ChatThread and ChatComposer: data-kumi-scope, unstyled, classNames, labels, ref, zero native controls', () => {
    const threadRef = createRef<HTMLDivElement>()
    const composerRef = createRef<HTMLDivElement>()

    const { container, rerender } = render(
      <>
        <ChatThread
          ref={threadRef}
          messages={SAMPLE_MESSAGES}
          classNames={{ root: 'custom-thread', message: 'custom-msg' }}
          labels={{ pinned: 'Pinned Note' }}
          data-testid="thread"
        />
        <ChatComposer
          ref={composerRef}
          classNames={{ root: 'custom-comp' }}
          labels={{ composerPlaceholder: 'Write a reply…' }}
          data-testid="composer"
        />
      </>
    )

    expect(threadRef.current).toBe(screen.getByTestId('thread'))
    expect(threadRef.current?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(threadRef.current?.className).toContain('kumi-chat-thread')
    expect(threadRef.current?.className).toContain('custom-thread')
    expect(screen.getByText('Pinned Note')).toBeTruthy()

    expect(composerRef.current).toBe(screen.getByTestId('composer'))
    expect(composerRef.current?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(composerRef.current?.className).toContain('kumi-chat-composer')
    expect(composerRef.current?.className).toContain('custom-comp')
    expect(screen.getByPlaceholderText('Write a reply…')).toBeTruthy()

    // Zero native select, checkbox, or range controls
    expect(container.querySelector('select')).toBeNull()
    expect(container.querySelector('input[type="checkbox"]')).toBeNull()
    expect(container.querySelector('input[type="range"]')).toBeNull()

    rerender(
      <>
        <ChatThread
          ref={threadRef}
          unstyled
          messages={SAMPLE_MESSAGES}
          classNames={{ root: 'headless-thread' }}
          data-testid="thread"
        />
        <ChatComposer
          ref={composerRef}
          unstyled
          classNames={{ root: 'headless-comp' }}
          data-testid="composer"
        />
      </>
    )

    expect(threadRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(threadRef.current?.className).toBe('headless-thread')
    expect(composerRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(composerRef.current?.className).toBe('headless-comp')
  })

  it('uses --_kumi-avatar-color on custom avatar colors, ignores emails in inline mentions, and supports 12-hour AM/PM grouping', () => {
    const { container } = render(
      <ChatThread
        messages={[
          {
            id: 'c-1',
            author: { id: 'u-1', name: 'Maya Lin', avatarColor: '#7c3aed' },
            body: '@kenji please email user@beacon.io about foo#123 in #ops',
            createdAt: '11:58 AM',
            replyCount: 1,
            replyAuthors: [{ id: 'u-2', name: 'Kenji Sato', avatarColor: '#0284c7' }]
          },
          {
            id: 'c-2',
            author: { id: 'u-1', name: 'Maya Lin', avatarColor: '#7c3aed' },
            body: 'Follow-up across noon boundary',
            createdAt: '12:01 PM'
          },
          {
            id: 'c-3',
            author: { id: 'u-1', name: 'Maya Lin', avatarColor: '#7c3aed' },
            body: 'Much later in the day',
            createdAt: '12:01 AM'
          }
        ]}
      />
    )

    // Custom avatar color uses CSS custom prop + data-custom-color instead of raw backgroundColor
    const mainAvatar = container.querySelector<HTMLElement>('[data-slot="chat-thread-avatar"]')
    expect(mainAvatar?.hasAttribute('data-custom-color')).toBe(true)
    expect(mainAvatar?.style.getPropertyValue('--_kumi-avatar-color')).toBe('#7c3aed')
    expect(mainAvatar?.style.backgroundColor).toBe('')

    const miniAvatar = container.querySelector<HTMLElement>('.kumi-chat-mini-avatar')
    expect(miniAvatar?.hasAttribute('data-custom-color')).toBe(true)
    expect(miniAvatar?.style.getPropertyValue('--_kumi-avatar-color')).toBe('#0284c7')
    expect(miniAvatar?.style.backgroundColor).toBe('')

    // Only boundary-separated @kenji and #ops highlight; user@beacon.io and foo#123 stay plain text
    const mentions = Array.from(container.querySelectorAll('[data-token="mention"]')).map(
      (el) => el.textContent
    )
    const channels = Array.from(container.querySelectorAll('[data-token="channel"]')).map(
      (el) => el.textContent
    )
    expect(mentions).toEqual(['@kenji'])
    expect(channels).toEqual(['#ops'])

    // 11:58 AM -> 12:01 PM (3 min) groups; 12:01 PM -> 12:01 AM (12h) starts a fresh group
    expect(container.querySelector('[data-message-id="c-2"]')?.hasAttribute('data-grouped')).toBe(
      true
    )
    expect(container.querySelector('[data-message-id="c-3"]')?.hasAttribute('data-grouped')).toBe(
      false
    )
  })

  it('portals ChatComposer autocomplete suggestions outside overflow-hidden ancestors via PortalAdapter', () => {
    const { container } = render(
      <div style={{ overflow: 'hidden', height: 80 }}>
        <ChatComposer mentions={SAMPLE_MENTIONS} channels={SAMPLE_CHANNELS} />
      </div>
    )

    const textarea = screen.getByRole('combobox', { name: 'Message input' })
    fireEvent.change(textarea, { target: { value: '@ma', selectionStart: 3 } })

    const popup = document.querySelector<HTMLElement>('[data-slot="chat-composer-suggestions"]')
    expect(popup).not.toBeNull()
    // Portaled outside the overflow:hidden wrapper so drawer clipping cannot slice suggestions
    expect(container.contains(popup)).toBe(false)
    expect(screen.getByRole('option', { name: /@Maya Zhou/i }).hasAttribute('data-active')).toBe(
      true
    )
  })

  it('keeps native hidden attribute on file input when unstyled={true}', () => {
    const { container } = render(<ChatComposer unstyled onAttachFiles={vi.fn()} />)
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(fileInput).not.toBeNull()
    expect(fileInput?.hidden).toBe(true)
    expect(fileInput?.hasAttribute('hidden')).toBe(true)
    expect(fileInput?.getAttribute('aria-hidden')).toBe('true')
    expect(fileInput?.tabIndex).toBe(-1)
    expect(fileInput?.className).toBe('')
  })

  it('supports controlled ChatComposer composed into ChatThread without mutating value on submit', () => {
    const onValueChange = vi.fn()
    const onSend = vi.fn()

    const { rerender } = render(
      <ChatThread
        messages={[]}
        composer={
          <ChatComposer value="Initial draft" onValueChange={onValueChange} onSubmit={onSend} />
        }
      />
    )

    const textarea = screen.getByRole('textbox', { name: 'Message input' }) as HTMLTextAreaElement // Why: ChatComposer renders textarea for message input.
    expect(textarea.value).toBe('Initial draft')

    fireEvent.change(textarea, { target: { value: 'Updated draft' } })
    expect(onValueChange).toHaveBeenCalledWith('Updated draft')
    expect(textarea.value).toBe('Initial draft')

    rerender(
      <ChatThread
        messages={[]}
        composer={
          <ChatComposer value="  Ready to ship  " onValueChange={onValueChange} onSubmit={onSend} />
        }
      />
    )
    expect(textarea.value).toBe('  Ready to ship  ')

    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith('Ready to ship')
    // Controlled value remains owned by parent until parent updates it
    expect(textarea.value).toBe('  Ready to ship  ')
  })

  it('handles drag-and-drop file attachment with drop overlay and respects multiple={false}', () => {
    const onAttachFiles = vi.fn()
    const fileA = new File(['alpha'], 'alpha.txt', { type: 'text/plain' })
    const fileB = new File(['beta'], 'beta.txt', { type: 'text/plain' })

    const { container, rerender } = render(
      <ChatComposer onAttachFiles={onAttachFiles} multiple={false} />
    )
    const composer = container.querySelector('[data-slot="chat-composer"]') as HTMLDivElement // Why: root slot always renders.

    fireEvent.dragEnter(composer, { dataTransfer: { types: ['Files'] } })
    expect(composer.hasAttribute('data-drop-active')).toBe(true)
    expect(screen.getByText('Drop files to attach')).toBeTruthy()

    fireEvent.dragLeave(composer, { relatedTarget: document.body })
    expect(composer.hasAttribute('data-drop-active')).toBe(false)

    fireEvent.dragEnter(composer, { dataTransfer: { types: ['Files'] } })
    fireEvent.drop(composer, {
      dataTransfer: { types: ['Files'], files: [fileA, fileB] }
    })
    expect(onAttachFiles).toHaveBeenCalledWith([fileA])
    expect(composer.hasAttribute('data-drop-active')).toBe(false)

    // Disabled composer ignores drag/drop
    rerender(<ChatComposer onAttachFiles={onAttachFiles} disabled />)
    fireEvent.dragEnter(composer, { dataTransfer: { types: ['Files'] } })
    expect(composer.hasAttribute('data-drop-active')).toBe(false)
    fireEvent.drop(composer, {
      dataTransfer: { types: ['Files'], files: [fileA] }
    })
    expect(onAttachFiles).toHaveBeenCalledTimes(1)
  })

  it('supports autocomplete ArrowDown/ArrowUp wrap-around, Escape dismiss, empty suggestions, and custom escapeKey label', () => {
    const onSelectMention = vi.fn()
    render(
      <ChatComposer
        mentions={SAMPLE_MENTIONS}
        onSelectMention={onSelectMention}
        labels={{ escapeKey: 'ESC', noSuggestions: 'Nothing found' }}
      />
    )

    const textarea = screen.getByRole('combobox', { name: 'Message input' })
    fireEvent.change(textarea, { target: { value: '@', selectionStart: 1 } })

    expect(screen.getByText('ESC')).toBeTruthy()
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(2)
    expect(options[0]?.getAttribute('aria-selected')).toBe('true')
    expect(textarea.getAttribute('aria-activedescendant')).toBe(options[0]?.id)

    fireEvent.keyDown(textarea, { key: 'ArrowDown' })
    expect(options[1]?.getAttribute('aria-selected')).toBe('true')
    expect(textarea.getAttribute('aria-activedescendant')).toBe(options[1]?.id)

    // Wraps back to first on ArrowDown, then wraps to last on ArrowUp
    fireEvent.keyDown(textarea, { key: 'ArrowDown' })
    expect(options[0]?.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(textarea, { key: 'ArrowUp' })
    expect(options[1]?.getAttribute('aria-selected')).toBe('true')

    // Escape closes suggestions without selecting
    fireEvent.keyDown(textarea, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onSelectMention).not.toHaveBeenCalled()

    // Unmatched query shows empty status
    fireEvent.change(textarea, { target: { value: '@nobodyhere', selectionStart: 11 } })
    expect(screen.getByRole('status').textContent).toBe('Nothing found')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('renders sanitized avatarUrl in mention candidates and rejects unsafe avatar URLs', () => {
    render(
      <ChatComposer
        mentions={[
          {
            id: 'u-safe',
            label: 'Sora Tanaka',
            initials: 'ST',
            avatarUrl: 'https://cdn.example.com/sora.png'
          },
          {
            id: 'u-unsafe',
            label: 'Eve Malloy',
            initials: 'EM',
            avatarUrl: 'javascript:alert(1)'
          }
        ]}
      />
    )

    const textarea = screen.getByRole('combobox', { name: 'Message input' })
    fireEvent.change(textarea, { target: { value: '@', selectionStart: 1 } })

    const popup = document.querySelector('[data-slot="chat-composer-suggestions"]')
    expect(popup).not.toBeNull()
    const imgs = popup?.querySelectorAll('img')
    expect(imgs).toHaveLength(1)
    expect(imgs?.[0]?.getAttribute('src')).toBe('https://cdn.example.com/sora.png')
    // Unsafe URL falls back to initials
    expect(popup?.textContent).toContain('EM')
  })

  it('removes pending attachments via remove button and toggles mention/channel triggers from footer buttons', () => {
    const onRemovePendingAttachment = vi.fn()
    render(
      <ChatComposer
        mentions={SAMPLE_MENTIONS}
        channels={SAMPLE_CHANNELS}
        pendingAttachments={[{ id: 'p-1', name: 'spec.pdf', meta: '240 KB' }]}
        onRemovePendingAttachment={onRemovePendingAttachment}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove spec.pdf' }))
    expect(onRemovePendingAttachment).toHaveBeenCalledWith('p-1')

    // Mention button opens People listbox; clicking again closes it
    const mentionBtn = screen.getByRole('button', { name: 'Mention someone' })
    fireEvent.click(mentionBtn)
    expect(screen.getByRole('listbox', { name: 'People' })).toBeTruthy()
    fireEvent.click(mentionBtn)
    expect(screen.queryByRole('listbox', { name: 'People' })).toBeNull()
  })
})

describe('ChatThread P0/P1/P2 audit invariants', () => {
  it('formats ISO and Date timestamps deterministically in UTC across SSR renderToString and client render without layout effect warnings', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {
      // Why: Spy captures any React SSR useLayoutEffect or hydration warnings during test.
    })
    try {
      const ssrMessages: readonly ChatMessageItem[] = [
        {
          id: 'utc-1',
          author: { id: 'u-1', name: 'Lin Chen' },
          body: 'Zulu ISO timestamp',
          createdAt: '2026-12-24T10:12:00Z'
        },
        {
          id: 'utc-2',
          author: { id: 'u-2', name: 'Maya Zhou' },
          body: 'Offset ISO timestamp normalized to UTC',
          createdAt: '2026-12-24T12:12:00+02:00'
        },
        {
          id: 'utc-3',
          author: { id: 'u-3', name: 'Alex Rivera' },
          body: 'Naive ISO timestamp deterministic without TZ skew',
          createdAt: '2026-12-24T09:05:00'
        },
        {
          id: 'utc-4',
          author: { id: 'u-4', name: 'Sora Tanaka' },
          body: 'Date object UTC timestamp',
          createdAt: new Date('2026-12-24T23:45:00Z')
        }
      ]

      const ssrHtml = renderToString(<ChatThread messages={ssrMessages} onSendMessage={() => {}} />)
      expect(ssrHtml).toContain('>10:12</time>')
      expect(ssrHtml).toContain('>09:05</time>')
      expect(ssrHtml).toContain('>23:45</time>')

      const { container } = render(<ChatThread messages={ssrMessages} onSendMessage={() => {}} />)
      const times = Array.from(container.querySelectorAll('time')).map((el) => el.textContent)
      expect(times).toEqual(['10:12', '10:12', '09:05', '23:45'])

      // No React SSR useLayoutEffect warnings emitted
      const layoutWarnings = errorSpy.mock.calls.filter((args) =>
        String(args[0] ?? '').includes('useLayoutEffect')
      )
      expect(layoutWarnings).toHaveLength(0)
    } finally {
      errorSpy.mockRestore()
    }
  })

  it('supports RTL mode with mirrored reply chevron, centered jump pill structure, and DirectionAdapter propagation', () => {
    const { container, rerender } = render(
      <ChatThread
        dir="rtl"
        messages={SAMPLE_MESSAGES}
        onOpenThread={vi.fn()}
        onSendMessage={vi.fn()}
        data-testid="rtl-thread"
      />
    )

    const root = screen.getByTestId('rtl-thread')
    expect(root.getAttribute('dir')).toBe('rtl')

    // Built-in default ChatComposer receives dir="rtl"
    const composer = container.querySelector('[data-slot="chat-composer"]')
    expect(composer?.getAttribute('dir')).toBe('rtl')

    // Mirrored reply chevron renders ChevronLeft with data-rtl-mirrored (no double-flip data-icon="chevron-right")
    const replyPill = container.querySelector('[data-slot="chat-thread-reply-pill"]')
    expect(replyPill?.querySelector('[data-rtl-mirrored]')).not.toBeNull()
    expect(replyPill?.querySelector('[data-icon="chevron-right"]')).toBeNull()

    // Jump-to-latest pill mounts cleanly in RTL
    const viewport = container.querySelector('[data-slot="chat-thread-viewport"]') as HTMLDivElement // Why: viewport slot always exists.
    Object.defineProperty(viewport, 'scrollHeight', { value: 900, configurable: true })
    Object.defineProperty(viewport, 'clientHeight', { value: 300, configurable: true })
    Object.defineProperty(viewport, 'scrollTop', { value: 100, writable: true, configurable: true })
    fireEvent.scroll(viewport)
    const jumpBtn = container.querySelector('[data-slot="chat-thread-jump"]')
    expect(jumpBtn?.className).toContain('kumi-chat-jump-btn')

    // Composed ChatComposer with mentions portals autocomplete suggestions with dir="rtl"
    rerender(
      <ChatThread
        dir="rtl"
        messages={SAMPLE_MESSAGES}
        onOpenThread={vi.fn()}
        composer={<ChatComposer dir="rtl" mentions={SAMPLE_MENTIONS} onSubmit={vi.fn()} />}
        data-testid="rtl-thread"
      />
    )
    const textarea = screen.getByRole('combobox', { name: 'Message input' })
    fireEvent.change(textarea, { target: { value: '@', selectionStart: 1 } })
    const popup = document.querySelector('[data-slot="chat-composer-suggestions"]')
    expect(popup?.getAttribute('dir')).toBe('rtl')
  })

  it('propagates compact density to ChatThread, ChatComposer, and portaled suggestions, and strips it when unstyled', () => {
    const { container, rerender } = render(
      <KumiProvider density="compact">
        <ChatThread
          messages={SAMPLE_MESSAGES}
          composer={<ChatComposer mentions={SAMPLE_MENTIONS} onSubmit={vi.fn()} />}
          data-testid="compact-thread"
        />
      </KumiProvider>
    )

    expect(screen.getByTestId('compact-thread').getAttribute('data-kumi-density')).toBe('compact')
    expect(
      container.querySelector('[data-slot="chat-composer"]')?.getAttribute('data-kumi-density')
    ).toBe('compact')

    const textarea = screen.getByRole('combobox', { name: 'Message input' })
    fireEvent.change(textarea, { target: { value: '@', selectionStart: 1 } })
    expect(
      document
        .querySelector('[data-slot="chat-composer-suggestions"]')
        ?.getAttribute('data-kumi-density')
    ).toBe('compact')

    rerender(
      <KumiProvider density="compact">
        <ChatThread
          unstyled
          messages={SAMPLE_MESSAGES}
          onSendMessage={vi.fn()}
          data-testid="compact-thread"
        />
      </KumiProvider>
    )
    expect(screen.getByTestId('compact-thread').hasAttribute('data-kumi-density')).toBe(false)
  })

  it('uses copyTextToClipboard honestly: never fakes Copied when clipboard is unavailable or rejects, and sets Copied only on success', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    const restoreClipboard = (): void => {
      if (originalDescriptor) {
        Object.defineProperty(navigator, 'clipboard', originalDescriptor)
      } else {
        Object.defineProperty(navigator, 'clipboard', {
          value: undefined,
          configurable: true
        })
      }
    }

    try {
      // Case 1: Clipboard unavailable
      Object.defineProperty(navigator, 'clipboard', {
        value: undefined,
        configurable: true
      })
      const firstMessage = SAMPLE_MESSAGES.slice(0, 1)
      const onCopy = vi.fn()
      const { unmount } = render(
        <KumiProvider>
          <ChatThread messages={firstMessage} onCopyMessage={onCopy} />
        </KumiProvider>
      )

      fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Copy text' }))
      expect(onCopy).toHaveBeenCalledTimes(1)

      await Promise.resolve()
      fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
      expect(screen.getByRole('menuitem', { name: 'Copy text' })).toBeTruthy()
      expect(screen.queryByRole('menuitem', { name: 'Copied' })).toBeNull()
      unmount()

      // Case 2: Clipboard writeText rejects
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: vi.fn().mockRejectedValue(new Error('Permission denied')) },
        configurable: true
      })
      const view2 = render(
        <KumiProvider>
          <ChatThread messages={firstMessage} onCopyMessage={onCopy} />
        </KumiProvider>
      )

      fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Copy text' }))
      await Promise.resolve()
      await Promise.resolve()

      fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
      expect(screen.getByRole('menuitem', { name: 'Copy text' })).toBeTruthy()
      expect(screen.queryByRole('menuitem', { name: 'Copied' })).toBeNull()
      view2.unmount()

      // Case 3: Clipboard writeText resolves
      const writeText = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        configurable: true
      })
      render(
        <KumiProvider>
          <ChatThread messages={firstMessage} onCopyMessage={onCopy} />
        </KumiProvider>
      )

      fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Copy text' }))
      expect(writeText).toHaveBeenCalledWith(firstMessage[0]?.body)

      await waitFor(() => {
        fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
        expect(screen.getByRole('menuitem', { name: 'Copied' })).toBeTruthy()
      })
    } finally {
      restoreClipboard()
    }
  })

  it('guards inline edit against empty/whitespace submission and cancels cleanly on Escape', () => {
    const onEditMessage = vi.fn()
    render(
      <KumiProvider>
        <ChatThread
          messages={SAMPLE_MESSAGES.slice(3, 4)}
          currentUserId="u-me"
          onEditMessage={onEditMessage}
        />
      </KumiProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit message' }))

    const editBox = screen.getByRole('textbox', { name: 'Edit message' })
    const saveBtn = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement // Why: Save button is rendered in inline edit form.

    // Empty / whitespace text disables Save and blocks Enter submission
    fireEvent.change(editBox, { target: { value: '   ' } })
    expect(saveBtn.disabled).toBe(true)
    fireEvent.keyDown(editBox, { key: 'Enter' })
    expect(onEditMessage).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: 'Edit message' })).toBeTruthy()

    // Escape cancels editing and restores message body
    fireEvent.keyDown(editBox, { key: 'Escape' })
    expect(onEditMessage).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: 'Edit message' })).toBeNull()
    expect(screen.getByText('Sounds good, reviewing now!')).toBeTruthy()
  })

  it('renders 6 default quickReactions, honors custom quickReactions, and supports built-in onSendMessage vs composer={false}', () => {
    const onToggleReaction = vi.fn()
    const onSendMessage = vi.fn()
    const firstOnly = SAMPLE_MESSAGES.slice(0, 1)

    const { container, rerender } = render(
      <KumiProvider>
        <ChatThread
          messages={firstOnly}
          onToggleReaction={onToggleReaction}
          onSendMessage={onSendMessage}
        />
      </KumiProvider>
    )

    // Default 6 quick reactions rendered directly in toolbar (no bloated 24-emoji search modal)
    const defaultButtons = container.querySelectorAll('.kumi-chat-action-emoji')
    expect(defaultButtons).toHaveLength(6)
    expect(screen.queryByRole('button', { name: 'Add reaction' })).toBeNull()

    // Built-in default ChatComposer renders when composer is omitted and onSendMessage is provided
    const builtInInput = screen.getByRole('textbox', { name: 'Message input' })
    fireEvent.change(builtInInput, { target: { value: 'Ship it' } })
    fireEvent.keyDown(builtInInput, { key: 'Enter' })
    expect(onSendMessage).toHaveBeenCalledWith('Ship it')

    // Custom quickReactions overrides the toolbar emoji list and composer={false} hides the built-in composer
    rerender(
      <KumiProvider>
        <ChatThread
          messages={firstOnly}
          quickReactions={['✅', '💡']}
          onToggleReaction={onToggleReaction}
          onSendMessage={onSendMessage}
          composer={false}
        />
      </KumiProvider>
    )
    const customButtons = container.querySelectorAll('.kumi-chat-action-emoji')
    expect(customButtons).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'React with 💡' }))
    expect(onToggleReaction).toHaveBeenCalledWith('m-1', '💡')
    expect(container.querySelector('[data-slot="chat-composer"]')).toBeNull()
  })

  it('renders sanitized avatarUrl for reply authors and falls back to initials for unsafe URLs', () => {
    const { container } = render(
      <ChatThread
        messages={[
          {
            id: 'r-1',
            author: { id: 'u-1', name: 'Lin Chen' },
            body: 'Thread starter',
            createdAt: '2026-12-24T10:00:00Z',
            replyCount: 2,
            replyAuthors: [
              {
                id: 'u-maya',
                name: 'Maya Zhou',
                initials: 'MZ',
                avatarUrl: 'https://cdn.example.com/maya.png',
                avatarColor: '#0284c7'
              },
              {
                id: 'u-bad',
                name: 'Eve Malloy',
                initials: 'EM',
                avatarUrl: 'javascript:alert(1)'
              }
            ]
          }
        ]}
        onOpenThread={vi.fn()}
      />
    )

    const miniAvatars = container.querySelectorAll<HTMLElement>('.kumi-chat-mini-avatar')
    expect(miniAvatars).toHaveLength(2)

    // Safe avatarUrl renders <img> and does not set data-custom-color
    const firstImg = miniAvatars[0]?.querySelector('img')
    expect(firstImg?.getAttribute('src')).toBe('https://cdn.example.com/maya.png')
    expect(miniAvatars[0]?.hasAttribute('data-custom-color')).toBe(false)

    // Unsafe avatarUrl falls back cleanly to initials without <img>
    expect(miniAvatars[1]?.querySelector('img')).toBeNull()
    expect(miniAvatars[1]?.textContent).toBe('EM')
  })

  it('renders non-interactive spans when onToggleReaction, onOpenThread, or onOpenAttachment+url are absent, and anchors when url is present', () => {
    const { container } = render(
      <ChatThread
        messages={[
          {
            id: 'ro-1',
            author: { id: 'u-1', name: 'Lin Chen' },
            body: 'Read-only metadata check',
            createdAt: '2026-12-24T10:00:00Z',
            reactions: [{ emoji: '👍', count: 3, reactedByMe: false }],
            replyCount: 2,
            attachments: [
              { id: 'att-static', name: 'offline-note.txt', meta: '12 KB' },
              {
                id: 'att-link',
                name: 'release-doc.pdf',
                url: 'https://docs.example.com/release.pdf'
              }
            ]
          }
        ]}
      />
    )

    // Reaction pill is non-interactive <span> with data-readonly
    const reactionPill = container.querySelector('[data-slot="chat-thread-reaction-pill"]')
    expect(reactionPill?.tagName).toBe('SPAN')
    expect(reactionPill?.hasAttribute('data-readonly')).toBe(true)

    // Thread reply pill is non-interactive <span> with data-readonly (no View thread CTA)
    const replyPill = container.querySelector('[data-slot="chat-thread-reply-pill"]')
    expect(replyPill?.tagName).toBe('SPAN')
    expect(replyPill?.hasAttribute('data-readonly')).toBe(true)
    expect(replyPill?.textContent).toContain('2 replies')
    expect(screen.queryByText('View thread')).toBeNull()

    // Attachment without url/callback renders as non-interactive <span> without open arrow; attachment with safe url renders <a>
    const attachmentCards = container.querySelectorAll('[data-slot="chat-thread-attachment-card"]')
    expect(attachmentCards).toHaveLength(2)
    expect(attachmentCards[0]?.tagName).toBe('SPAN')
    expect(attachmentCards[0]?.hasAttribute('data-readonly')).toBe(true)
    expect(attachmentCards[0]?.querySelector('.kumi-chat-attachment-open')).toBeNull()

    expect(attachmentCards[1]?.tagName).toBe('A')
    expect(attachmentCards[1]?.getAttribute('href')).toBe('https://docs.example.com/release.pdf')
    expect(attachmentCards[1]?.querySelector('.kumi-chat-attachment-open')).not.toBeNull()
  })

  it('uses distinct accessible labels for message action toolbar vs overflow dropdown button', () => {
    render(
      <ChatThread
        messages={SAMPLE_MESSAGES.slice(0, 1)}
        labels={{ messageActions: 'Row tools', moreActions: 'Overflow menu' }}
      />
    )

    const toolbar = screen.getByRole('toolbar', { name: 'Row tools' })
    expect(toolbar).toBeTruthy()
    expect(within(toolbar).getByRole('button', { name: 'Overflow menu' })).toBeTruthy()
  })

  it('uses roving tabIndex on message action toolbars (1 Tab stop per message) with ArrowLeft/ArrowRight navigation and restores focus after inline edit save/cancel', () => {
    const onEditMessage = vi.fn()
    const manyMessages: ChatMessageItem[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `msg-${idx}`,
      author: { id: 'u-me', name: 'You', initials: 'ME' },
      body: `Message #${idx}`,
      createdAt: `2026-12-24T10:${String(idx).padStart(2, '0')}:00Z`,
      isOwn: true
    }))

    render(
      <KumiProvider>
        <ChatThread
          messages={manyMessages}
          currentUserId="u-me"
          onToggleReaction={vi.fn()}
          onOpenThread={vi.fn()}
          onEditMessage={onEditMessage}
          renderMessageActions={() => <button type="button">Bookmark</button>}
        />
      </KumiProvider>
    )

    const toolbars = screen.getAllByRole('toolbar', { name: 'Message actions' })
    expect(toolbars).toHaveLength(12)

    // Each toolbar exposes strictly ONE tabIndex=0 button (12 Tab stops total instead of 108)
    for (const toolbar of toolbars) {
      const buttons = Array.from(toolbar.querySelectorAll('button'))
      expect(buttons.length).toBeGreaterThanOrEqual(8)
      const tabbable = buttons.filter((btn) => btn.tabIndex === 0)
      expect(tabbable).toHaveLength(1)
    }

    // ArrowRight / End / Home rove focus and tabIndex across the first toolbar
    const firstToolbar = toolbars[0] as HTMLElement // Why: guarded by expect(toolbars).toHaveLength(12).
    const firstButtons = Array.from(firstToolbar.querySelectorAll('button'))
    const firstBtn = firstButtons[0] as HTMLButtonElement // Why: verified buttons.length >= 8 above.
    const secondBtn = firstButtons[1] as HTMLButtonElement // Why: verified buttons.length >= 8 above.
    const lastBtn = firstButtons[firstButtons.length - 1] as HTMLButtonElement // Why: verified buttons.length >= 8 above.

    firstBtn.focus()
    fireEvent.keyDown(firstToolbar, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(secondBtn)
    expect(secondBtn.tabIndex).toBe(0)
    expect(firstBtn.tabIndex).toBe(-1)

    fireEvent.keyDown(firstToolbar, { key: 'End' })
    expect(document.activeElement).toBe(lastBtn)
    expect(lastBtn.tabIndex).toBe(0)

    // Enter inline edit and cancel with Escape -> focus returns inside the message
    const firstArticle = firstToolbar.closest('article') as HTMLElement // Why: toolbar lives inside message article.
    fireEvent.click(lastBtn)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit message' }))
    const editBoxCancel = screen.getByRole('textbox', { name: 'Edit message' })
    editBoxCancel.focus()
    fireEvent.keyDown(editBoxCancel, { key: 'Escape' })
    expect(firstArticle.contains(document.activeElement)).toBe(true)

    // Enter inline edit and save with Enter -> focus returns inside the message
    const restoredMoreBtn = within(firstArticle).getByRole('button', { name: 'More actions' })
    expect(document.activeElement).toBe(restoredMoreBtn)
    fireEvent.click(restoredMoreBtn)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit message' }))
    const editBoxSave = screen.getByRole('textbox', { name: 'Edit message' })
    fireEvent.change(editBoxSave, { target: { value: 'Edited message #0' } })
    fireEvent.keyDown(editBoxSave, { key: 'Enter' })
    expect(onEditMessage).toHaveBeenCalledWith('msg-0', 'Edited message #0')
    expect(firstArticle.contains(document.activeElement)).toBe(true)
  })

  it('throttles ChatComposer suggestions scroll anchor sync via requestAnimationFrame and supports Unicode/CJK mentions and channels', () => {
    const rafQueue: FrameRequestCallback[] = []
    let nextRafId = 1
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb)
      return nextRafId++
    })
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    try {
      const unicodeMentions: readonly ChatMentionCandidate[] = [
        { id: 'u-cn', label: '林晨', subtitle: '产品负责人', kind: 'user' },
        { id: 'u-es', label: 'José', subtitle: 'Design', kind: 'user' }
      ]
      const unicodeChannels: readonly ChatMentionCandidate[] = [
        { id: 'ch-cn', label: '发布-群', subtitle: 'Release', kind: 'channel' }
      ]

      const { container } = render(
        <ChatComposer
          data-testid="unicode-composer"
          mentions={unicodeMentions}
          channels={unicodeChannels}
        />
      )

      const composerRoot = screen.getByTestId('unicode-composer')
      const rectSpy = vi.spyOn(composerRoot, 'getBoundingClientRect').mockReturnValue({
        x: 0,
        y: 300,
        left: 0,
        top: 300,
        width: 400,
        height: 44,
        right: 400,
        bottom: 344,
        toJSON: () => ({})
      } as DOMRect) // Why: mock DOMRect to count synchronous vs rAF-batched scroll measurements.

      const textarea = screen.getByRole('combobox') as HTMLTextAreaElement // Why: composer renders combobox textarea when autocomplete is enabled.

      // Directly after CJK text with no space: '你好@林' triggers mention autocomplete
      fireEvent.change(textarea, { target: { value: '你好@林', selectionStart: 4 } })
      expect(screen.getByRole('option', { name: /@林晨/ })).toBeTruthy()

      // Rapid scroll events coalesce into a single rAF callback instead of synchronous reflow per event
      rectSpy.mockClear()
      fireEvent.scroll(window)
      fireEvent.scroll(window)
      fireEvent.scroll(window)
      expect(rectSpy).not.toHaveBeenCalled()
      expect(rafQueue.length).toBeGreaterThanOrEqual(1)
      const pendingFrame = rafQueue.pop()
      pendingFrame?.(16)
      expect(rectSpy).toHaveBeenCalledTimes(1)

      // Accented Latin & CJK channels match, while emails stay ignored
      fireEvent.change(textarea, { target: { value: 'Hola @Jos', selectionStart: 9 } })
      expect(screen.getByRole('option', { name: /@José/ })).toBeTruthy()

      fireEvent.change(textarea, { target: { value: '请看#发布', selectionStart: 5 } })
      expect(screen.getByRole('option', { name: /#发布-群/ })).toBeTruthy()

      fireEvent.change(textarea, { target: { value: 'user@beacon.io', selectionStart: 14 } })
      expect(screen.queryByRole('listbox')).toBeNull()

      // Inline message body formatting highlights Unicode/CJK mentions and channels too
      const { container: threadContainer } = render(
        <ChatThread
          messages={[
            {
              id: 'u-1',
              author: { id: 'a-1', name: '林晨' },
              body: '你好@林晨 和 @José，请看 #发布-群，联系 user@beacon.io',
              createdAt: '10:00'
            }
          ]}
        />
      )
      const renderedMentions = Array.from(
        threadContainer.querySelectorAll('[data-token="mention"]')
      ).map((el) => el.textContent)
      const renderedChannels = Array.from(
        threadContainer.querySelectorAll('[data-token="channel"]')
      ).map((el) => el.textContent)
      expect(renderedMentions).toEqual(['@林晨', '@José'])
      expect(renderedChannels).toEqual(['#发布-群'])
      expect(container).toBeTruthy()
    } finally {
      rafSpy.mockRestore()
      cancelRafSpy.mockRestore()
    }
  })

  it('supports explicit density prop overrides on ChatThread and ChatComposer and strips density when unstyled', () => {
    const { container, rerender } = render(
      <KumiProvider density="compact">
        <ChatThread
          data-testid="density-thread"
          density="comfortable"
          messages={SAMPLE_MESSAGES}
          onSendMessage={() => {}}
        />
      </KumiProvider>
    )

    expect(screen.getByTestId('density-thread').getAttribute('data-kumi-density')).toBe(
      'comfortable'
    )
    expect(
      container.querySelector('[data-slot="chat-composer"]')?.getAttribute('data-kumi-density')
    ).toBe('comfortable')

    rerender(
      <KumiProvider density="comfortable">
        <ChatComposer data-testid="density-composer" density="compact" />
      </KumiProvider>
    )
    expect(screen.getByTestId('density-composer').getAttribute('data-kumi-density')).toBe('compact')

    rerender(
      <KumiProvider density="compact">
        <ChatThread
          data-testid="density-thread"
          density="compact"
          unstyled
          messages={SAMPLE_MESSAGES}
        />
      </KumiProvider>
    )
    expect(screen.getByTestId('density-thread').hasAttribute('data-kumi-density')).toBe(false)
  })
})
