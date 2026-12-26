// Unit and interaction tests for @jeryfan/kumi/command-palette covering DP fuzzy ranking, multi-word queries, Unicode offsets, multi-page Escape/Backspace stack, IME guards, sync throws, and Combobox ARIA.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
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

  it('supports loading progressbar, unstyled mode without visible sr-only title leak, ref forwarding, and KumiProvider/prop density', () => {
    const paletteRef = createRef<HTMLDivElement>()
    const { rerender } = render(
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
    expect(paletteRef.current?.hasAttribute('data-kumi-density')).toBe(false)
    expect(paletteRef.current?.getAttribute('aria-label')).toBe('Quick actions')
    expect(screen.getByRole('progressbar', { name: 'Searching…' })).toBeTruthy()

    rerender(
      <KumiProvider density="compact">
        <CommandPalette
          ref={paletteRef}
          mode="inline"
          aria-label="Quick actions"
          items={createSampleItems(() => {})}
        />
      </KumiProvider>
    )
    expect(paletteRef.current?.getAttribute('data-kumi-density')).toBe('compact')

    rerender(
      <KumiProvider density="compact">
        <CommandPalette
          ref={paletteRef}
          mode="inline"
          density="comfortable"
          aria-label="Quick actions"
          items={createSampleItems(() => {})}
        />
      </KumiProvider>
    )
    expect(paletteRef.current?.getAttribute('data-kumi-density')).toBe('comfortable')
  })

  it('forwards rejected async item.onSelect promises to onSelectError without swallowing errors', async () => {
    const onSelectError = vi.fn()
    const onOpenChange = vi.fn()
    const boom = new Error('async failure')
    const asyncItems: readonly CommandItem[] = [
      {
        id: 'async-fail',
        label: 'Deploy Service',
        onSelect: () => Promise.reject(boom)
      }
    ]
    render(
      <CommandPalette
        open
        onOpenChange={onOpenChange}
        onSelectError={onSelectError}
        items={asyncItems}
      />
    )

    const input = screen.getByRole('combobox')
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => {
      expect(onSelectError).toHaveBeenCalledTimes(1)
    })
    expect(onSelectError).toHaveBeenCalledWith(boom, asyncItems[0])
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('does not silently swallow rejected async item.onSelect promises when onSelectError is omitted', async () => {
    const boom = new Error('unhandled async boom')
    let returnedPromise: Promise<void> | undefined
    let thenSpy: ReturnType<typeof vi.spyOn> | undefined
    let catchSpy: ReturnType<typeof vi.spyOn> | undefined

    const asyncItems: readonly CommandItem[] = [
      {
        id: 'async-propagate',
        label: 'Run Unhandled',
        onSelect: () => {
          const p = Promise.reject(boom)
          thenSpy = vi.spyOn(p, 'then')
          catchSpy = vi.spyOn(p, 'catch')
          returnedPromise = p
          return p
        }
      }
    ]

    render(<CommandPalette mode="inline" items={asyncItems} />)
    const input = screen.getByRole('combobox')
    fireEvent.keyDown(input, { key: 'Enter' })

    // CommandPalette must NOT attach a silent .catch()/.then() handler when onSelectError is omitted
    expect(thenSpy).not.toHaveBeenCalled()
    expect(catchSpy).not.toHaveBeenCalled()
    await expect(returnedPromise).rejects.toThrow('unhandled async boom')
  })

  it('pops nested page on Backspace only when query is empty', () => {
    render(<CommandPalette mode="inline" items={createSampleItems(() => {})} />)
    const input = screen.getByRole('combobox')

    // Navigate to Switch Theme (index 3, skipping disabled index 2) and enter sub-page
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText('Theme Presets')).toBeTruthy()

    // Backspace when query is non-empty must NOT pop the page
    fireEvent.change(input, { target: { value: 'ink' } })
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(screen.getByText('Theme Presets')).toBeTruthy()

    // Clear query, then Backspace pops back to root page
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(screen.queryByText('Theme Presets')).toBeNull()
    expect(screen.getByText('Code Studio')).toBeTruthy()
  })

  it('supports clicking Back button and breadcrumb trail items to jump between page depths', () => {
    render(<CommandPalette mode="inline" items={createSampleItems(() => {})} />)
    const input = screen.getByRole('combobox')

    // Enter depth 1 -> depth 2
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText('Accent Hue')).toBeTruthy()

    // Click intermediate breadcrumb ('Theme Presets') -> depth 1
    fireEvent.click(screen.getByRole('button', { name: 'Theme Presets' }))
    expect(screen.queryByText('Accent Hue')).toBeNull()
    expect(screen.getByText('Ink Mist')).toBeTruthy()

    // Enter depth 2 again, then click Back button -> depth 1
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    expect(screen.getByText('Ink Mist')).toBeTruthy()

    // Click root breadcrumb ('Commands') -> root page
    fireEvent.click(screen.getByRole('button', { name: 'Commands' }))
    expect(screen.getByText('Code Studio')).toBeTruthy()
  })

  it('renders deduplicated Recent group at root when query is empty and respects maxRecent', () => {
    render(
      <CommandPalette
        mode="inline"
        items={createSampleItems(() => {})}
        recentIds={['ws-grid', 'disabled-item', 'ws-ide', 'theme-page']}
        maxRecent={2}
      />
    )

    const recentGroup = screen.getByRole('group', { name: 'Recent' })
    const recentOptions = Array.from(recentGroup.querySelectorAll('[role="option"]'))
    expect(recentOptions).toHaveLength(2)
    expect(recentOptions[0]?.textContent).toContain('Operations Grid')
    expect(recentOptions[1]?.textContent).toContain('Code Studio')

    // Typing a query hides the Recent group
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'grid' } })
    expect(screen.queryByRole('group', { name: 'Recent' })).toBeNull()
  })

  it('preserves host-provided items unchanged when filter={false} for external async search', () => {
    const onQueryChange = vi.fn()
    const externalItems: readonly CommandItem[] = [
      { id: 'srv-1', label: 'Server Result Alpha' },
      { id: 'srv-2', label: 'Server Result Beta' }
    ]
    render(
      <CommandPalette
        mode="inline"
        filter={false}
        items={externalItems}
        onQueryChange={onQueryChange}
      />
    )

    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'unrelated-query' } })
    expect(onQueryChange).toHaveBeenCalledWith('unrelated-query')
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(2)
    expect(options[0]?.textContent).toBe('Server Result Alpha')
    expect(options[1]?.textContent).toBe('Server Result Beta')
  })

  it('propagates dir="rtl" to modal root and portaled dialog scope', () => {
    const paletteRef = createRef<HTMLDivElement>()
    render(<CommandPalette ref={paletteRef} open dir="rtl" items={createSampleItems(() => {})} />)

    expect(paletteRef.current?.getAttribute('dir')).toBe('rtl')
    const dialog = screen.getByRole('dialog')
    expect(dialog.contains(paletteRef.current)).toBe(true)
    // Portaled popup / positioner ancestor inherits RTL via DirectionAdapter
    const rtlAncestor = paletteRef.current?.closest('[dir="rtl"]')
    expect(rtlAncestor).not.toBeNull()
  })

  it('renders custom emptyState and clears query cleanly via header clear and empty-state reset buttons', () => {
    const { rerender } = render(
      <CommandPalette mode="inline" items={createSampleItems(() => {})} />
    )
    const input = screen.getByRole('combobox')

    fireEvent.change(input, { target: { value: 'no-match-anywhere' } })
    expect(screen.getByText('No matching commands')).toBeTruthy()

    // Empty-state Clear query button restores listbox and focuses input
    const clearButtons = screen.getAllByRole('button', { name: 'Clear query' })
    const emptyClearBtn = clearButtons[clearButtons.length - 1]
    expect(emptyClearBtn).toBeTruthy()
    if (emptyClearBtn) fireEvent.click(emptyClearBtn)
    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(document.activeElement).toBe(input)

    // Header clear button clears query and restores focus
    fireEvent.change(input, { target: { value: 'grid' } })
    const headerClear = screen.getByRole('button', { name: 'Clear query' })
    fireEvent.click(headerClear)
    expect(input.getAttribute('value')).toBe('')
    expect(document.activeElement).toBe(input)

    // Custom emptyState overrides default empty block
    rerender(
      <CommandPalette mode="inline" items={[]} emptyState={<div>Custom empty fallback</div>} />
    )
    expect(screen.getByText('Custom empty fallback')).toBeTruthy()
  })

  it('supports ArrowUp wrap-around, Home/End navigation, and PageUp clamping', () => {
    render(<CommandPalette mode="inline" items={createSampleItems(() => {})} />)
    const input = screen.getByRole('combobox')

    // ArrowUp from first enabled wraps to last enabled ('Switch Theme', index 3)
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(screen.getAllByRole('option')[3]?.getAttribute('aria-selected')).toBe('true')

    // Home on empty query jumps to first enabled ('Code Studio', index 0)
    fireEvent.keyDown(input, { key: 'Home' })
    expect(screen.getAllByRole('option')[0]?.getAttribute('aria-selected')).toBe('true')

    // End on empty query jumps to last enabled ('Switch Theme', index 3)
    fireEvent.keyDown(input, { key: 'End' })
    expect(screen.getAllByRole('option')[3]?.getAttribute('aria-selected')).toBe('true')

    // PageUp clamps to first enabled without wrapping
    fireEvent.keyDown(input, { key: 'PageUp' })
    expect(screen.getAllByRole('option')[0]?.getAttribute('aria-selected')).toBe('true')

    // Ctrl+End works even when query is non-empty
    fireEvent.change(input, { target: { value: 'o' } })
    fireEvent.keyDown(input, { key: 'End', ctrlKey: true })
    const opts = screen.getAllByRole('option')
    expect(opts[opts.length - 1]?.getAttribute('aria-selected')).toBe('true')
  })

  it('respects closeOnSelect={false} and invokes both onSelectItem and item.onSelect', () => {
    const onRun = vi.fn()
    const onSelectItem = vi.fn()
    const onOpenChange = vi.fn()
    render(
      <CommandPalette
        open
        closeOnSelect={false}
        onOpenChange={onOpenChange}
        onSelectItem={onSelectItem}
        items={createSampleItems(onRun)}
      />
    )

    const input = screen.getByRole('combobox')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onRun).toHaveBeenCalledWith('ws-ide')
    expect(onSelectItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'ws-ide' }))
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('highlights enabled options on pointerMove, ignores disabled options, and executes on click', () => {
    const onRun = vi.fn()
    render(<CommandPalette mode="inline" items={createSampleItems(onRun)} />)

    const options = screen.getAllByRole('option')
    const gridOpt = options[1]
    const disabledOpt = options[2]
    expect(gridOpt).toBeTruthy()
    expect(disabledOpt).toBeTruthy()

    if (gridOpt) {
      fireEvent.pointerMove(gridOpt, { clientX: 40, clientY: 80 })
      expect(gridOpt.getAttribute('aria-selected')).toBe('true')
    }

    if (disabledOpt) {
      fireEvent.pointerMove(disabledOpt, { clientX: 40, clientY: 120 })
      expect(disabledOpt.getAttribute('aria-selected')).toBe('false')
      fireEvent.click(disabledOpt)
      expect(onRun).not.toHaveBeenCalled()
    }

    if (gridOpt) {
      fireEvent.click(gridOpt)
      expect(onRun).toHaveBeenCalledWith('ws-grid')
    }
  })

  it('supports custom renderPreview, custom footer node, and hiding footer with footer={false}', () => {
    const { container, rerender } = render(
      <CommandPalette
        mode="inline"
        items={createSampleItems(() => {})}
        renderPreview={(active) => <div>Previewing: {active?.label ?? 'none'}</div>}
        footer={<div>Custom Footer Bar</div>}
      />
    )

    expect(screen.getByText('Previewing: Code Studio')).toBeTruthy()
    expect(screen.getByText('Custom Footer Bar')).toBeTruthy()

    const input = screen.getByRole('combobox')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(screen.getByText('Previewing: Operations Grid')).toBeTruthy()

    rerender(<CommandPalette mode="inline" items={createSampleItems(() => {})} footer={false} />)
    expect(container.querySelector('[data-slot="footer"]')).toBeNull()
  })

  it('shows spinner-only accessible loading status instead of flashing emptyTitle/clearSearch while loading with zero items', () => {
    const { container } = render(
      <CommandPalette
        mode="inline"
        filter={false}
        query="3468"
        items={[]}
        loading
        labels={{
          loadingLabel: 'Searching workspace…',
          emptyTitle: 'No matching results',
          clearSearch: 'Clear search'
        }}
      />
    )

    const status = screen.getByRole('status', { name: 'Searching workspace…' })
    expect(status.textContent).toBe('')
    expect(status.querySelector('.kumi-cmd-spinner')).not.toBeNull()
    expect(screen.queryByText('Searching workspace…')).toBeNull()
    expect(screen.queryByText('No matching results')).toBeNull()
    expect(container.querySelector('.kumi-cmd-empty-btn')).toBeNull()
  })

  it('supports bottom scope menu bar filtering, Ctrl+Tab cycling without hijacking Tab, RTL arrows, and footerEnd', () => {
    const onScopeChange = vi.fn()
    const scopedItems: readonly CommandItem[] = [
      { id: 'c1', label: 'Toggle Theme', scope: 'commands', group: 'Commands' },
      { id: 'f1', label: 'tokens.css', scope: 'files', group: 'Files' },
      { id: 's1', label: 'Compact Density', scope: 'settings', group: 'Settings' }
    ]

    const { container } = render(
      <CommandPalette
        mode="inline"
        items={scopedItems}
        scopes={[
          { id: 'all', label: 'All', badge: 3 },
          { id: 'commands', label: 'Commands', badge: 1 },
          { id: 'files', label: 'Files', badge: 1 },
          { id: 'settings', label: 'Settings', badge: 1 }
        ]}
        onActiveScopeChange={onScopeChange}
        footerEnd={<span data-testid="custom-footer-end">Regex: Off</span>}
      />
    )

    const scopeBar = screen.getByRole('radiogroup', { name: 'Search scopes' })
    expect(scopeBar).toBeTruthy()
    expect(screen.getByTestId('custom-footer-end').textContent).toBe('Regex: Off')

    // All scope shows all 3 items initially
    expect(screen.getAllByRole('option')).toHaveLength(3)

    // Clicking Files filters to files scope and triggers callback
    const filesTab = screen.getByRole('radio', { name: /Files/ })
    fireEvent.click(filesTab)
    expect(onScopeChange).toHaveBeenLastCalledWith('files')
    expect(filesTab.getAttribute('aria-checked')).toBe('true')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByText('tokens.css')).toBeTruthy()

    // Ctrl+Tab cycles to Settings; Ctrl+Shift+Tab cycles back to Files; plain Tab is NEVER intercepted
    const root = container.querySelector('[data-slot="root"]')
    expect(root).not.toBeNull()
    if (root) {
      fireEvent.keyDown(root, { key: 'Tab', ctrlKey: true })
      expect(onScopeChange).toHaveBeenLastCalledWith('settings')
      expect(screen.getByText('Compact Density')).toBeTruthy()

      fireEvent.keyDown(root, { key: 'Tab', ctrlKey: true, shiftKey: true })
      expect(onScopeChange).toHaveBeenLastCalledWith('files')

      const plainTabAllowed = fireEvent.keyDown(root, { key: 'Tab' })
      expect(plainTabAllowed).toBe(true)
    }

    // ArrowRight & Home/End work inside the scope radiogroup
    fireEvent.keyDown(scopeBar, { key: 'Home' })
    expect(onScopeChange).toHaveBeenLastCalledWith('all')
    expect(screen.getAllByRole('option')).toHaveLength(3)

    fireEvent.keyDown(scopeBar, { key: 'End' })
    expect(onScopeChange).toHaveBeenLastCalledWith('settings')
  })

  it('supports bottom placement modal sheet and bottom inputPosition ordering', () => {
    const { container } = render(
      <CommandPalette mode="inline" inputPosition="bottom" items={createSampleItems(() => {})} />
    )

    const root = container.querySelector('[data-slot="root"]')
    const body = container.querySelector('[data-slot="body"]')
    const header = container.querySelector('[data-slot="header"]')
    expect(root?.getAttribute('data-input-position')).toBe('bottom')
    expect(root && body && header).toBeTruthy()
    if (root && body && header) {
      const children = Array.from(root.children)
      expect(children.indexOf(body)).toBeLessThan(children.indexOf(header))
    }

    render(
      <CommandPalette
        mode="modal"
        placement="bottom"
        inputPosition="bottom"
        defaultOpen
        items={createSampleItems(() => {})}
      />
    )

    expect(document.querySelector('.kumi-cmd-viewport-bottom')).not.toBeNull()
    expect(document.querySelector('.kumi-cmd-popup-bottom')).not.toBeNull()
  })

  it('filters scoped subpages consistently, hides scope bar on unscoped subpages, and supports custom unfiltered scope ids', () => {
    const itemsWithSubpages: readonly CommandItem[] = [
      {
        id: 'scoped-folder',
        label: 'Scoped Workspace',
        scope: 'commands',
        children: [
          { id: 'sub-cmd', label: 'Run Sub Command', scope: 'commands' },
          { id: 'sub-file', label: 'sub-config.ts', scope: 'files' }
        ]
      },
      {
        id: 'unscoped-folder',
        label: 'Plain Submenu',
        scope: 'files',
        children: [{ id: 'plain-child', label: 'Plain Child Action' }]
      }
    ]

    render(
      <CommandPalette
        mode="inline"
        items={itemsWithSubpages}
        scopes={[
          { id: 'everything', label: 'Everything' },
          { id: 'commands', label: 'Commands' },
          { id: 'files', label: 'Files' }
        ]}
      />
    )

    // Custom first unfiltered scope ('everything') shows both root items without hardcoding 'all'
    expect(screen.getAllByRole('option')).toHaveLength(2)

    // Enter scoped subpage -> scope bar remains visible and actively filters subpage items!
    fireEvent.click(screen.getByText('Scoped Workspace'))
    expect(screen.getByRole('radiogroup', { name: 'Search scopes' })).toBeTruthy()
    expect(screen.getAllByRole('option')).toHaveLength(2)

    fireEvent.click(screen.getByRole('radio', { name: 'Files' }))
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByText('sub-config.ts')).toBeTruthy()

    // Navigate back to root and enter unscoped subpage -> scope bar hides cleanly instead of silently ignoring clicks
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    fireEvent.click(screen.getByText('Plain Submenu'))
    expect(screen.getByText('Plain Child Action')).toBeTruthy()
    expect(screen.queryByRole('radiogroup', { name: 'Search scopes' })).toBeNull()
  })

  it('never lets custom footer or footer={false} swallow the scopes bar', () => {
    const scopedItems: readonly CommandItem[] = [
      { id: 'c1', label: 'Format Document', scope: 'commands' },
      { id: 'f1', label: 'index.ts', scope: 'files' }
    ]
    const scopes = [
      { id: 'commands', label: 'Commands' },
      { id: 'files', label: 'Files' }
    ]

    const { container, rerender } = render(
      <CommandPalette
        mode="inline"
        items={scopedItems}
        scopes={scopes}
        footer={<div data-testid="custom-footer-node">Custom Status</div>}
      />
    )

    // Explicit non-catch-all first scope ('commands') filters immediately AND both scopes + custom footer render
    expect(screen.getByRole('radiogroup', { name: 'Search scopes' })).toBeTruthy()
    expect(screen.getByTestId('custom-footer-node').textContent).toBe('Custom Status')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByText('Format Document')).toBeTruthy()

    fireEvent.click(screen.getByRole('radio', { name: 'Files' }))
    expect(screen.getByText('index.ts')).toBeTruthy()

    // footer={false} hides footer slot but keeps scopes bar rendered and interactive
    rerender(<CommandPalette mode="inline" items={scopedItems} scopes={scopes} footer={false} />)
    expect(container.querySelector('[data-slot="footer"]')).toBeNull()
    expect(screen.getByRole('radiogroup', { name: 'Search scopes' })).toBeTruthy()
  })

  it('never splits UTF-16 surrogate pairs (emojis / astral Unicode) during fuzzy matching or highlight slicing', () => {
    const label = '🔥 Fire 🚀 Launch'
    const match = scoreFuzzyMatch(label, '🚀')
    expect(match).not.toBeNull()
    const chunks = splitTextByRanges(label, match?.ranges ?? [])
    expect(chunks.find((c) => c.matched)?.text).toBe('🚀')
    expect(chunks.map((c) => c.text).join('')).toBe(label)

    // Ensure no chunk contains broken lone surrogates (even with an adversarial mid-pair range)
    const loneSurrogateRe = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
    const adversarial = splitTextByRanges('🚀 Launch', [[0, 1]])
    expect(adversarial.map((c) => c.text).join('')).toBe('🚀 Launch')
    for (const chunk of [...chunks, ...adversarial]) {
      expect(loneSurrogateRe.test(chunk.text)).toBe(false)
    }

    // Subsequence match across astral emojis must not cross-match high/low surrogates
    const subMatch = scoreFuzzyMatch('🔥 🚀 Deploy', '🚀d')
    expect(subMatch).not.toBeNull()
    const subChunks = splitTextByRanges('🔥 🚀 Deploy', subMatch?.ranges ?? [])
    for (const chunk of subChunks) {
      expect(loneSurrogateRe.test(chunk.text)).toBe(false)
    }
    expect(subChunks.filter((c) => c.matched).map((c) => c.text)).toEqual(['🚀', 'D'])
  })

  it('renders cleanly during SSR renderToString without throwing', () => {
    const inlineHtml = renderToString(
      <CommandPalette mode="inline" items={createSampleItems(() => {})} />
    )
    expect(inlineHtml).toContain('data-kumi-scope')
    expect(inlineHtml).toContain('Code Studio')

    const closedModalHtml = renderToString(
      <CommandPalette mode="modal" open={false} items={createSampleItems(() => {})} />
    )
    expect(closedModalHtml).toBe('')
  })
})
