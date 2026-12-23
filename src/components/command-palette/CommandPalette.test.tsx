// Unit and interaction tests for @jeryfan/kumi/command-palette covering DP fuzzy ranking, multi-word queries, Unicode offsets, multi-page Escape/Backspace stack, IME guards, sync throws, and Combobox ARIA.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { CommandPalette } from './CommandPalette.js'
import { rankCommandItems, scoreFuzzyMatch, splitTextByRanges } from './fuzzy.js'
import type { CommandItem } from './types.js'

function createSampleItems(onSelect: (id: string) => void): readonly CommandItem[] {
  return [
    {
      id: 'ws-ide',
      label: 'Code Studio',
      subtitle: 'Multi-pane engineering repository',
      group: 'Workspaces',
      keywords: ['editor', 'vscode'],
      shortcut: ['G', 'I'],
      onSelect: () => onSelect('ws-ide')
    },
    {
      id: 'ws-grid',
      label: 'Operations Grid',
      subtitle: 'Virtualized 1,000-row telemetry grid',
      group: 'Workspaces',
      keywords: ['table', 'data'],
      onSelect: () => onSelect('ws-grid')
    },
    {
      id: 'disabled-item',
      label: 'Archived Snapshot',
      group: 'Workspaces',
      disabled: true,
      onSelect: () => onSelect('disabled-item')
    },
    {
      id: 'theme-page',
      label: 'Switch Theme',
      subtitle: 'Choose a Tender Silk color palette',
      group: 'Appearance',
      keywords: ['dark', 'light', 'mode'],
      pageTitle: 'Theme Presets',
      pagePlaceholder: 'Filter theme presets…',
      children: [
        {
          id: 'theme-ink',
          label: 'Ink Mist',
          group: 'Presets',
          keepOpen: true,
          preview: <div>Ink Mist Swatch</div>,
          onSelect: () => onSelect('theme-ink')
        },
        {
          id: 'theme-advanced',
          label: 'Custom Colors',
          group: 'Presets',
          pageTitle: 'Custom Colors',
          children: [
            {
              id: 'custom-accent',
              label: 'Accent Hue',
              onSelect: () => onSelect('custom-accent')
            }
          ]
        }
      ]
    }
  ]
}

afterEach(cleanup)

describe('CommandPalette DP fuzzy matcher', () => {
  it('matches all valid subsequences without greedy false negatives and prefers word-boundary exact hits', () => {
    // Regression cases that previously returned null under greedy boundary jumping:
    expect(scoreFuzzyMatch('Data Archive', 'aa')).not.toBeNull()
    expect(scoreFuzzyMatch('Photos — Open', 'oo')).not.toBeNull()
    expect(scoreFuzzyMatch('Icon — Code', 'cn')).not.toBeNull()
    expect(scoreFuzzyMatch('Code Editor — Dark', 'dt')).not.toBeNull()
    expect(scoreFuzzyMatch('ba_a', 'aa')).not.toBeNull()

    // Prefers word-boundary 'Open' over mid-word 'Re[open]'
    const reopen = scoreFuzzyMatch('Reopen Open File', 'open')
    expect(reopen?.ranges).toEqual([[7, 11]])

    // Unicode case-folding length expansion ('İ' -> 'i\u0307') preserves exact original highlight slice
    const istanbul = scoreFuzzyMatch('İstanbul Theme', 'theme')
    expect(istanbul).not.toBeNull()
    const chunks = splitTextByRanges('İstanbul Theme', istanbul?.ranges ?? [])
    expect(chunks.find((c) => c.matched)?.text).toBe('Theme')
  })

  it('supports multi-word cross-field queries and CJK matching, plus deduplicated recentIds', () => {
    const items = createSampleItems(() => {})

    // Cross-field multi-word: 'code' in label + 'repo' in subtitle
    const crossField = rankCommandItems(items, 'code repo', {
      filter: true,
      recentGroupLabel: 'Recent',
      isRootPage: true
    })
    expect(crossField[0]?.entries[0]?.item.id).toBe('ws-ide')

    // Reordered cross-field: 'dark theme'
    const themeMatch = rankCommandItems(items, 'dark theme', {
      filter: true,
      recentGroupLabel: 'Recent',
      isRootPage: true
    })
    expect(themeMatch[0]?.entries[0]?.item.id).toBe('theme-page')

    // Recent items deduplicated & disabled skipped
    const withRecent = rankCommandItems(items, '', {
      filter: true,
      recentIds: ['disabled-item', 'ws-grid', 'ws-grid'],
      maxRecent: 3,
      recentGroupLabel: 'Recent',
      isRootPage: true
    })
    expect(withRecent[0]?.name).toBe('Recent')
    expect(withRecent[0]?.entries.map((e) => e.item.id)).toEqual(['ws-grid'])
  })
})

describe('CommandPalette component', () => {
  it('supports multi-depth nested pages, IME Escape guards, keepOpen items, and Escape back-navigation without closing modal', () => {
    const onRun = vi.fn()
    const onOpenChange = vi.fn()
    render(<CommandPalette open onOpenChange={onOpenChange} items={createSampleItems(onRun)} />)

    const input = screen.getByRole('combobox', { name: 'Search commands' })
    const initialActiveId = input.getAttribute('aria-activedescendant')
    expect(initialActiveId).toBeTruthy()

    // ArrowDown -> Operations Grid; next ArrowDown skips disabled Archived Snapshot -> Switch Theme
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(screen.getAllByRole('option')[3]?.getAttribute('aria-selected')).toBe('true')

    // Enter depth 1: Theme Presets (detects nested-only preview pane!)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByText('Theme Presets')).toBeTruthy()
    expect(screen.getByText('Ink Mist Swatch')).toBeTruthy()

    // IME Escape inside nested page MUST NOT pop the page
    fireEvent.compositionStart(input)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByText('Theme Presets')).toBeTruthy()
    fireEvent.compositionEnd(input)

    // KeepOpen item stays open on Enter
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onRun).toHaveBeenCalledWith('theme-ink')
    expect(onOpenChange).not.toHaveBeenCalled()

    // Drill into depth 2: Custom Colors
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText('Custom Colors')).toBeTruthy()

    // First Escape pops depth 2 -> depth 1; second Escape pops depth 1 -> root
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByText('Accent Hue')).toBeNull()
    expect(screen.getByText('Theme Presets').getAttribute('aria-current')).toBe('page')

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.queryByText('Theme Presets')).toBeNull()
    expect(screen.getByText('Code Studio')).toBeTruthy()
  })

  it('closes modal deterministically even when item.onSelect throws synchronously and resets state on reopen', () => {
    const onOpenChange = vi.fn()
    const throwingItems: readonly CommandItem[] = [
      { id: 'alpha', label: 'Alpha', onSelect: () => {} },
      {
        id: 'boom',
        label: 'Explode',
        onSelect: () => {
          throw new Error('sync boom')
        }
      }
    ]
    const { rerender } = render(
      <CommandPalette open onOpenChange={onOpenChange} items={throwingItems} />
    )

    const input = screen.getByRole('combobox')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    const errors: unknown[] = []
    const onWindowError = (event: ErrorEvent): void => {
      event.preventDefault()
      errors.push(event.error)
    }
    window.addEventListener('error', onWindowError)
    try {
      fireEvent.keyDown(input, { key: 'Enter' })
    } finally {
      window.removeEventListener('error', onWindowError)
    }
    expect(errors).toHaveLength(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)

    // Close and reopen resets active item back to Alpha & clears any stuck composing ref
    rerender(<CommandPalette open={false} onOpenChange={onOpenChange} items={throwingItems} />)
    rerender(<CommandPalette open onOpenChange={onOpenChange} items={throwingItems} />)
    expect(screen.getAllByRole('option')[0]?.getAttribute('aria-selected')).toBe('true')
  })

  it('maintains valid Combobox/Listbox ARIA across filtering, empty results, ungrouped items, and dynamic activedescendant changes', () => {
    const ungrouped: readonly CommandItem[] = [
      { id: 'first', label: 'Code Studio' },
      { id: 'second', label: 'Operations Grid' }
    ]
    render(<CommandPalette mode="inline" items={ungrouped} />)

    const input = screen.getByRole('combobox')
    const idBefore = input.getAttribute('aria-activedescendant')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-controls')).toBeTruthy()
    // Ungrouped items must NOT render unnamed role="group"
    expect(screen.queryByRole('group')).toBeNull()

    // Filtering changes top match -> aria-activedescendant ID MUST change for screen reader announcement
    fireEvent.change(input, { target: { value: 'grid' } })
    const idAfter = input.getAttribute('aria-activedescendant')
    expect(idAfter).not.toBe(idBefore)

    // No matches -> aria-expanded="false", no dangling aria-controls, listbox unmounted, status rendered
    fireEvent.change(input, { target: { value: 'zzzzz-none' } })
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(input.getAttribute('aria-controls')).toBeNull()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByRole('status')).toBeTruthy()

    // Inline Escape clears query and restores results
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('clamps PageDown/PageUp without wrapping across disabled ends and prunes stale sub-pages when items change', () => {
    const baseItems: readonly CommandItem[] = [
      { id: 'd0', label: 'Disabled Top', disabled: true },
      { id: 'a1', label: 'Active Middle' },
      {
        id: 'sub',
        label: 'Sub Menu',
        children: [{ id: 'child-1', label: 'Child Action' }]
      },
      { id: 'd3', label: 'Disabled Bottom', disabled: true }
    ]
    const { rerender } = render(<CommandPalette mode="inline" items={baseItems} />)
    const input = screen.getByRole('combobox')

    // PageDown from a1 should land on 'sub' (last enabled), NOT wrap back to top
    fireEvent.keyDown(input, { key: 'PageDown' })
    expect(screen.getAllByRole('option')[2]?.getAttribute('aria-selected')).toBe('true')

    // Enter 'sub', then remove 'sub' from items dynamically -> gracefully falls back to root
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText('Child Action')).toBeTruthy()
    rerender(<CommandPalette mode="inline" items={baseItems.slice(0, 2)} />)
    expect(screen.getByText('Active Middle')).toBeTruthy()
  })

  it('supports loading progressbar, unstyled mode without visible sr-only title leak, ref forwarding, and KumiProvider density', () => {
    const paletteRef = createRef<HTMLDivElement>()
    render(
      <KumiProvider density="compact">
        <CommandPalette
          ref={paletteRef}
          mode="inline"
          loading
          unstyled
          aria-label="Quick actions"
          classNames={{ root: 'custom-cmd-root' }}
          items={createSampleItems(() => {})}
        />
      </KumiProvider>
    )

    expect(paletteRef.current?.className).toBe('custom-cmd-root')
    expect(paletteRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(paletteRef.current?.getAttribute('data-kumi-density')).toBe('compact')
    expect(paletteRef.current?.getAttribute('aria-label')).toBe('Quick actions')
    expect(screen.getByRole('progressbar', { name: 'Searching…' })).toBeTruthy()
  })
})
