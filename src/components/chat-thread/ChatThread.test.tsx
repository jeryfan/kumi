// Unit and interaction tests for @jeryfan/kumi/chat-thread covering grouping, dividers, hover actions, reactions, inline editing, attachments, typing bar, jump-to-latest, IME-safe @/# ChatComposer, comments variant, and contract invariants.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createRef } from 'react'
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

  it('supports hover quick reactions, emoji picker PopoverAdapter, thread reply pill, attachment cards, and reaction pill toggles', () => {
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

    // Quick reaction button in hover toolbar
    fireEvent.click(within(firstMsg as HTMLElement).getByRole('button', { name: 'React with 🔥' })) // Why: guarded by expect(firstMsg).toBeTruthy() above.
    expect(onToggleReaction).toHaveBeenCalledWith('m-1', '🔥')

    // Emoji picker PopoverAdapter search and pick
    const addReactionButtons = within(firstMsg as HTMLElement).getAllByRole('button', {
      name: 'Add reaction'
    }) // Why: guarded by expect(firstMsg).toBeTruthy() above.
    fireEvent.click(addReactionButtons[0] as HTMLElement) // Why: toolbar Add reaction button is always present.
    const emojiSearch = screen.getByPlaceholderText('Search emoji…')
    fireEvent.change(emojiSearch, { target: { value: 'sparkles' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sparkles' }))
    expect(onToggleReaction).toHaveBeenCalledWith('m-1', '✨')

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
})
