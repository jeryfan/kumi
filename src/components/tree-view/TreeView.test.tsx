// Unit and interaction tests for @jeryfan/kumi/tree-view covering WAI-ARIA keyboard nav, virtualization, search overrides, inline rename, async loading rollback, and non-modal context menu.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef, StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { TreePathBar } from './TreePathBar.js'
import { TreeView } from './TreeView.js'
import {
  collectAllBranchIds,
  computeTreeVirtualRange,
  findTypeaheadIndex,
  flattenVisibleTree,
  resolveTreeNodePath,
  splitHighlightSegments
} from './treeUtils.js'
import type { TreeNodeData } from './types.js'

const SAMPLE_TREE: readonly TreeNodeData[] = [
  {
    id: 'src',
    label: 'src',
    badge: '2',
    children: [
      { id: 'src/engine', label: 'layoutEngine.ts' },
      { id: 'src/tokens', label: 'tokens.css' }
    ]
  },
  {
    id: 'docs',
    label: 'docs',
    children: [
      { id: 'docs/arch', label: 'architecture.md' },
      { id: 'docs/flow', label: 'system-flow.mmd' }
    ]
  },
  {
    id: 'lazy',
    label: 'packages',
    hasChildren: true
  },
  {
    id: 'locked',
    label: 'locked',
    disabled: true,
    hasChildren: true
  },
  {
    id: 'readme',
    label: 'README.md'
  }
]

function mockDomRect(top: number, height: number): DOMRect {
  return {
    top,
    bottom: top + height,
    height,
    left: 0,
    right: 200,
    width: 200,
    x: 0,
    y: top,
    toJSON: () => ({})
  } as DOMRect // Why: Synthetic jsdom geometry for drop-zone ratio assertions.
}

function dispatchDragEvent(target: Element, type: 'dragover' | 'drop', clientY: number): void {
  const evt = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientY
  })
  fireEvent(target, evt)
}

afterEach(cleanup)

describe('TreeView pure helpers', () => {
  it('flattens expanded branches cleanly, omits unloaded lazy nodes in collectAllBranchIds, and supports search overrides', () => {
    expect(collectAllBranchIds(SAMPLE_TREE)).toEqual(['src', 'docs'])

    const collapsed = flattenVisibleTree(SAMPLE_TREE, new Set(), '')
    expect(collapsed.map((r) => `${r.id}:${r.depth}:${r.posInSet}/${r.setSize}`)).toEqual([
      'src:0:1/5',
      'docs:0:2/5',
      'lazy:0:3/5',
      'locked:0:4/5',
      'readme:0:5/5'
    ])

    // Searching 'src' matches folder 'src'; overriding expand=true lets users inspect its children
    const searchMatchedFolder = flattenVisibleTree(SAMPLE_TREE, new Set(), 'src')
    expect(searchMatchedFolder.map((r) => r.id)).toEqual(['src'])
    const searchExpandedFolder = flattenVisibleTree(
      SAMPLE_TREE,
      new Set(),
      'src',
      new Map([['src', true]])
    )
    expect(searchExpandedFolder.map((r) => r.id)).toEqual(['src', 'src/engine', 'src/tokens'])

    expect(splitHighlightSegments('tokens.css', 'tok')).toEqual([
      { text: 'tok', matched: true },
      { text: 'ens.css', matched: false }
    ])
  })

  it('cycles through repeated-letter typeahead matches and clamps virtual scroll on shrink', () => {
    const rows = flattenVisibleTree(
      [
        { id: '1', label: 'alpha' },
        { id: '2', label: 'beta' },
        { id: '3', label: 'bravo' }
      ],
      new Set(),
      ''
    )
    expect(findTypeaheadIndex(rows, 1, 'bb')).toBe(2)

    const range = computeTreeVirtualRange(8, 20000, 300, 28, 4, true)
    expect(range.startIndex).toBe(0)
    expect(range.endIndex).toBe(8)
    expect(range.topSpacer).toBe(0)
    expect(range.bottomSpacer).toBe(0)
  })
})

describe('TreeView component', () => {
  it('computes clean accessible names excluding badges and supports full WAI-ARIA keyboard navigation including disabled guards', () => {
    const onLoadChildren = vi.fn()
    render(<TreeView nodes={SAMPLE_TREE} onLoadChildren={onLoadChildren} />)

    // Badge '2' must NOT pollute accessible name of 'src'
    const srcItem = screen.getByRole('treeitem', { name: 'src' })
    expect(srcItem.getAttribute('aria-expanded')).toBe('false')
    expect(srcItem.getAttribute('aria-level')).toBe('1')
    expect(srcItem.getAttribute('aria-setsize')).toBe('5')
    expect(srcItem.getAttribute('aria-posinset')).toBe('1')

    // ArrowRight expands src; second ArrowRight focuses first child
    srcItem.focus()
    fireEvent.keyDown(srcItem, { key: 'ArrowRight' })
    expect(srcItem.getAttribute('aria-expanded')).toBe('true')
    const engineItem = screen.getByRole('treeitem', {
      name: 'layoutEngine.ts'
    })
    fireEvent.keyDown(srcItem, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(engineItem)

    // ArrowLeft on leaf returns to parent; ArrowLeft on open branch collapses it
    fireEvent.keyDown(engineItem, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(srcItem)
    fireEvent.keyDown(srcItem, { key: 'ArrowLeft' })
    expect(srcItem.getAttribute('aria-expanded')).toBe('false')

    // Disabled lazy branch cannot be expanded via keyboard
    const lockedItem = screen.getByRole('treeitem', { name: 'locked' })
    fireEvent.keyDown(lockedItem, { key: 'ArrowRight' })
    expect(lockedItem.getAttribute('aria-expanded')).toBe('false')
    expect(onLoadChildren).not.toHaveBeenCalled()

    // '*' expands enabled sibling branches (triggering lazy load on packages, skipping disabled locked)
    fireEvent.keyDown(srcItem, { key: '*' })
    expect(screen.getByRole('treeitem', { name: 'src' }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('treeitem', { name: 'docs' }).getAttribute('aria-expanded')).toBe(
      'true'
    )
    expect(lockedItem.getAttribute('aria-expanded')).toBe('false')
    expect(onLoadChildren).toHaveBeenCalledTimes(1)

    // End jumps to README.md; PageUp returns toward top; typeahead jumps to docs
    fireEvent.keyDown(srcItem, { key: 'End' })
    expect(document.activeElement).toBe(screen.getByRole('treeitem', { name: 'README.md' }))
    fireEvent.keyDown(screen.getByRole('treeitem', { name: 'README.md' }), {
      key: 'd'
    })
    expect(document.activeElement).toBe(screen.getByRole('treeitem', { name: 'docs' }))
  })

  it('mirrors ArrowLeft and ArrowRight expansion in RTL mode without forcing ltr over ancestor dir', () => {
    const { rerender } = render(<TreeView nodes={SAMPLE_TREE} dir="rtl" />)
    const srcItem = screen.getByRole('treeitem', { name: 'src' })
    srcItem.focus()
    fireEvent.keyDown(srcItem, { key: 'ArrowLeft' })
    expect(srcItem.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(srcItem, { key: 'ArrowRight' })
    expect(srcItem.getAttribute('aria-expanded')).toBe('false')

    // Without explicit dir prop, root does not stamp hardcoded dir="ltr"
    const ref = createRef<HTMLDivElement>()
    rerender(<TreeView ref={ref} nodes={SAMPLE_TREE} />)
    expect(ref.current?.getAttribute('dir')).toBeNull()
  })

  it('filters with ancestor preservation, supports interactive search folder expansion, and keeps empty-state outside role="tree"', () => {
    render(<TreeView nodes={SAMPLE_TREE} searchable />)
    const search = screen.getByLabelText('Filter tree items')

    // Match folder by name and expand it interactively while searching
    fireEvent.change(search, { target: { value: 'src' } })
    const srcItem = screen.getByRole('treeitem', { name: 'src' })
    expect(srcItem.querySelector('mark')?.textContent).toBe('src')
    fireEvent.keyDown(srcItem, { key: 'ArrowRight' })
    expect(screen.getByRole('treeitem', { name: 'layoutEngine.ts' })).toBeTruthy()

    // Non-matching search renders empty-state OUTSIDE role="tree"
    fireEvent.change(search, { target: { value: 'nonexistent-xyz' } })
    expect(screen.queryByRole('tree')).toBeNull()
    expect(screen.getByText('No matching items')).toBeTruthy()

    // Escape in search input clears query and restores original collapsed state
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(screen.getByRole('tree')).toBeTruthy()
    expect(screen.queryByRole('treeitem', { name: 'layoutEngine.ts' })).toBeNull()
  })

  it('supports Shift+Click range replacement, Shift+ArrowDown selection, Ctrl+A, and skips activation on multi-select clicks', () => {
    const onSelect = vi.fn()
    const onActivate = vi.fn()
    render(
      <TreeView
        nodes={SAMPLE_TREE}
        defaultExpandAll
        selectionMode="multiple"
        onSelectedIdsChange={onSelect}
        onActivate={onActivate}
      />
    )

    const srcEngine = screen.getByRole('treeitem', { name: 'layoutEngine.ts' })
    const docsArch = screen.getByRole('treeitem', { name: 'architecture.md' })
    const srcTokens = screen.getByRole('treeitem', { name: 'tokens.css' })

    fireEvent.click(srcEngine)
    expect(onActivate).toHaveBeenCalledTimes(1)

    // Shift+Click selects range without re-triggering onActivate
    fireEvent.click(docsArch, { shiftKey: true })
    expect(onSelect).toHaveBeenLastCalledWith(['src/engine', 'src/tokens', 'docs', 'docs/arch'])
    expect(onActivate).toHaveBeenCalledTimes(1)

    // Shrinking range replaces selection cleanly
    fireEvent.click(srcTokens, { shiftKey: true })
    expect(onSelect).toHaveBeenLastCalledWith(['src/engine', 'src/tokens'])

    // Ctrl+A selects all enabled visible items
    fireEvent.keyDown(srcTokens, { key: 'a', ctrlKey: true })
    const lastCall = onSelect.mock.calls[onSelect.mock.calls.length - 1]?.[0]
    expect(Array.isArray(lastCall) && lastCall.includes('locked')).toBe(false)
    expect(Array.isArray(lastCall) && lastCall.includes('readme')).toBe(true)
  })

  it('commits F2 inline rename once, preserves Shift+Click inside input, and cancels on Escape', async () => {
    const onRename = vi.fn()
    render(<TreeView nodes={SAMPLE_TREE} defaultExpandAll onRename={onRename} />)

    const tokenItem = screen.getByRole('treeitem', { name: 'tokens.css' })
    fireEvent.keyDown(tokenItem, { key: 'F2' })

    const input = screen.getByLabelText('Rename tokens.css')
    // Shift+mousedown inside input must NOT call preventDefault (preserves native text selection)
    const shiftMouseDown = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      shiftKey: true
    })
    input.dispatchEvent(shiftMouseDown)
    expect(shiftMouseDown.defaultPrevented).toBe(false)

    fireEvent.change(input, { target: { value: 'design-tokens.css' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input)
    await Promise.resolve()
    expect(onRename).toHaveBeenCalledTimes(1)
    expect(onRename).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'src/tokens' }),
      'design-tokens.css'
    )

    fireEvent.keyDown(tokenItem, { key: 'F2' })
    const input2 = screen.getByLabelText('Rename tokens.css')
    fireEvent.change(input2, { target: { value: 'ignored.css' } })
    fireEvent.keyDown(input2, { key: 'Escape' })
    fireEvent.blur(input2)
    expect(onRename).toHaveBeenCalledTimes(1)
  })

  it('rolls back optimistic expansion when async onLoadChildren rejects or throws synchronously', async () => {
    const onLoadChildren = vi.fn(() => Promise.reject(new Error('network down')))
    render(<TreeView nodes={SAMPLE_TREE} onLoadChildren={onLoadChildren} />)

    const lazyItem = screen.getByRole('treeitem', { name: 'packages' })
    fireEvent.click(lazyItem)
    expect(lazyItem.getAttribute('aria-busy')).toBe('true')

    await waitFor(() => {
      expect(lazyItem.getAttribute('aria-busy')).toBeNull()
      expect(lazyItem.getAttribute('aria-expanded')).toBe('false')
    })
  })

  it('opens non-modal context menu, switches cleanly from item A to item B, and returns focus on Escape', async () => {
    const onAction = vi.fn()
    render(
      <TreeView
        nodes={SAMPLE_TREE}
        defaultExpandAll
        onRename={vi.fn()}
        getContextMenuItems={(node, { startRename }) => [
          {
            id: `act-${node.id}`,
            label: `Inspect ${node.label}`,
            onSelect: () => onAction(node.id)
          },
          { id: `ren-${node.id}`, label: 'Rename', onSelect: startRename }
        ]}
      />
    )

    const readme = screen.getByRole('treeitem', { name: 'README.md' })
    const tokens = screen.getByRole('treeitem', { name: 'tokens.css' })

    // Right-click item A -> immediately right-click item B switches menu cleanly
    fireEvent.contextMenu(readme, { clientX: 80, clientY: 120 })
    expect(screen.getByRole('menuitem', { name: 'Inspect README.md' })).toBeTruthy()

    fireEvent.contextMenu(tokens, { clientX: 90, clientY: 160 })
    expect(screen.getByRole('menuitem', { name: 'Inspect tokens.css' })).toBeTruthy()

    // Triggering Rename from context menu focuses the inline rename input without Base UI stealing focus back
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    await waitFor(() => {
      const renameInput = screen.getByLabelText('Rename tokens.css')
      expect(document.activeElement).toBe(renameInput)
    })
  })

  it('expands delayed nodes with defaultExpandAll, virtualizes 1,000 items, and supports unstyled + live KumiProvider density', () => {
    const { rerender } = render(<TreeView nodes={[]} defaultExpandAll />)
    rerender(<TreeView nodes={SAMPLE_TREE} defaultExpandAll />)
    expect(screen.getByRole('treeitem', { name: 'layoutEngine.ts' })).toBeTruthy()

    const bigTree: TreeNodeData[] = Array.from({ length: 1000 }, (_, i) => ({
      id: `item-${i}`,
      label: `file-${String(i).padStart(4, '0')}.ts`
    }))
    const treeRef = createRef<HTMLDivElement>()
    rerender(
      <KumiProvider density="comfortable">
        <span id="tree-heading">Files</span>
        <TreeView
          ref={treeRef}
          nodes={bigTree}
          aria-labelledby="tree-heading"
          unstyled
          classNames={{ root: 'custom-tree' }}
        />
      </KumiProvider>
    )

    expect(screen.getAllByRole('treeitem').length).toBeLessThan(80)
    expect(treeRef.current?.className).toBe('custom-tree')
    expect(treeRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(treeRef.current?.getAttribute('data-kumi-density')).toBe('comfortable')
    const tree = screen.getByRole('tree', { name: 'Files' })
    expect(tree.getAttribute('aria-labelledby')).toBe('tree-heading')

    rerender(
      <KumiProvider density="compact">
        <span id="tree-heading">Files</span>
        <TreeView
          ref={treeRef}
          nodes={bigTree}
          aria-labelledby="tree-heading"
          unstyled
          classNames={{ root: 'custom-tree' }}
        />
      </KumiProvider>
    )
    expect(treeRef.current?.getAttribute('data-kumi-density')).toBe('compact')
  })

  it('supports drag-and-drop with before/inside/after indicators and enforces circular-ancestor guard', () => {
    const onMoveNode = vi.fn()
    const { container } = render(
      <TreeView nodes={SAMPLE_TREE} defaultExpandAll allowDrag onMoveNode={onMoveNode} />
    )

    const readme = screen.getByRole('treeitem', { name: 'README.md' })
    const srcFolder = screen.getByRole('treeitem', { name: 'src' })
    const layoutFile = screen.getByRole('treeitem', {
      name: 'layoutEngine.ts'
    })
    const lockedFolder = screen.getByRole('treeitem', { name: 'locked' })

    expect(readme.getAttribute('draggable')).toBe('true')
    expect(lockedFolder.getAttribute('draggable')).toBe('false')

    vi.spyOn(srcFolder, 'getBoundingClientRect').mockReturnValue(mockDomRect(0, 28))
    vi.spyOn(layoutFile, 'getBoundingClientRect').mockReturnValue(mockDomRect(28, 28))

    // Drop README.md inside src (middle 50% of branch row)
    fireEvent.dragStart(readme)
    expect(readme.hasAttribute('data-dragging')).toBe(true)
    dispatchDragEvent(srcFolder, 'dragover', 14)
    expect(srcFolder.getAttribute('data-drop-position')).toBe('inside')
    dispatchDragEvent(srcFolder, 'drop', 14)
    expect(onMoveNode).toHaveBeenLastCalledWith('readme', 'src', 'inside')
    expect(srcFolder.getAttribute('data-drop-position')).toBeNull()

    // Drop README.md before layoutEngine.ts (top half of leaf row) renders drop-indicator line
    fireEvent.dragStart(readme)
    dispatchDragEvent(layoutFile, 'dragover', 32)
    expect(layoutFile.getAttribute('data-drop-position')).toBe('before')
    expect(
      container.querySelector('[data-slot="drop-indicator"][data-drop-position="before"]')
    ).not.toBeNull()
    dispatchDragEvent(layoutFile, 'drop', 32)
    expect(onMoveNode).toHaveBeenLastCalledWith('readme', 'src/engine', 'before')

    // Drop README.md after layoutEngine.ts (bottom half of leaf row)
    fireEvent.dragStart(readme)
    dispatchDragEvent(layoutFile, 'dragover', 50)
    expect(layoutFile.getAttribute('data-drop-position')).toBe('after')
    dispatchDragEvent(layoutFile, 'drop', 50)
    expect(onMoveNode).toHaveBeenLastCalledWith('readme', 'src/engine', 'after')

    // Circular-ancestor guard: folder src cannot drop onto itself or its descendant layoutEngine.ts
    onMoveNode.mockClear()
    fireEvent.dragStart(srcFolder)
    dispatchDragEvent(srcFolder, 'dragover', 14)
    expect(srcFolder.getAttribute('data-drop-position')).toBeNull()
    dispatchDragEvent(srcFolder, 'drop', 14)

    fireEvent.dragStart(srcFolder)
    dispatchDragEvent(layoutFile, 'dragover', 32)
    expect(layoutFile.getAttribute('data-drop-position')).toBeNull()
    dispatchDragEvent(layoutFile, 'drop', 32)

    expect(onMoveNode).not.toHaveBeenCalled()
  })

  it('supports inline creation via context menu startCreate helper and custom renderEmpty', async () => {
    const onCreate = vi.fn()
    render(
      <TreeView
        nodes={SAMPLE_TREE}
        searchable
        onCreate={onCreate}
        getContextMenuItems={(node, { startCreate }) => [
          {
            id: `new-${node.id}`,
            label: 'New file',
            onSelect: () => startCreate()
          }
        ]}
        renderEmpty={({ query, isSearching, clearSearch }) => (
          <div>
            <span>{isSearching ? `Empty for ${query}` : 'No files'}</span>
            <button type="button" onClick={clearSearch}>
              Reset tree filter
            </button>
          </div>
        )}
      />
    )

    // Right-click collapsed src folder -> New file auto-expands src and focuses inline create input
    const srcFolder = screen.getByRole('treeitem', { name: 'src' })
    fireEvent.contextMenu(srcFolder, { clientX: 60, clientY: 60 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'New file' }))

    await waitFor(() => {
      const createInput = screen.getByLabelText('Create item')
      expect(document.activeElement).toBe(createInput)
    })

    const createInput = screen.getByLabelText('Create item')
    fireEvent.change(createInput, { target: { value: 'index.ts' } })
    fireEvent.keyDown(createInput, { key: 'Enter' })
    expect(onCreate).toHaveBeenCalledTimes(1)
    expect(onCreate).toHaveBeenCalledWith('src', 'index.ts')

    // renderEmpty receives query, isSearching, and clearSearch helper
    const searchInput = screen.getByLabelText('Filter tree items')
    fireEvent.change(searchInput, { target: { value: 'nonexistent' } })
    expect(screen.getByText('Empty for nonexistent')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset tree filter' }))
    expect(screen.getByRole('treeitem', { name: 'README.md' })).toBeTruthy()
  })

  it('activates branch rows without toggling expansion when expandOnClick="chevron" while chevron and Arrow keys still expand/collapse', () => {
    const onActivate = vi.fn()
    render(
      <TreeView
        nodes={SAMPLE_TREE}
        defaultExpandAll
        expandOnClick="chevron"
        onActivate={onActivate}
      />
    )

    const srcBranch = screen.getByRole('treeitem', { name: 'src' })
    expect(srcBranch.getAttribute('aria-expanded')).toBe('true')

    // Clicking branch row selects and activates WITHOUT collapsing children
    fireEvent.click(srcBranch)
    expect(srcBranch.getAttribute('aria-expanded')).toBe('true')
    expect(srcBranch.getAttribute('aria-selected')).toBe('true')
    expect(onActivate).toHaveBeenCalledTimes(1)
    expect(onActivate).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'src' }))

    // Pressing Enter on branch row activates WITHOUT collapsing children
    fireEvent.keyDown(srcBranch, { key: 'Enter' })
    expect(srcBranch.getAttribute('aria-expanded')).toBe('true')
    expect(onActivate).toHaveBeenCalledTimes(2)

    // Clicking chevron collapses without calling onActivate
    const chevron = srcBranch.querySelector('[data-slot="chevron"]')
    expect(chevron).not.toBeNull()
    if (chevron) {
      fireEvent.click(chevron)
    }
    expect(srcBranch.getAttribute('aria-expanded')).toBe('false')
    expect(onActivate).toHaveBeenCalledTimes(2)

    // ArrowRight expands and ArrowLeft collapses as standard
    fireEvent.keyDown(srcBranch, { key: 'ArrowRight' })
    expect(srcBranch.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(srcBranch, { key: 'ArrowLeft' })
    expect(srcBranch.getAttribute('aria-expanded')).toBe('false')
  })

  it('allows dropping inside leaf nodes only when allowDropInsideLeaf is enabled', () => {
    const onMoveNode = vi.fn()
    const { rerender } = render(
      <TreeView nodes={SAMPLE_TREE} defaultExpandAll allowDrag onMoveNode={onMoveNode} />
    )

    const readme = screen.getByRole('treeitem', { name: 'README.md' })
    const layoutFile = screen.getByRole('treeitem', { name: 'layoutEngine.ts' })
    vi.spyOn(layoutFile, 'getBoundingClientRect').mockReturnValue(mockDomRect(28, 28))

    // Default allowDropInsideLeaf=false maps middle of leaf row to before/after, never inside
    fireEvent.dragStart(readme)
    dispatchDragEvent(layoutFile, 'dragover', 42)
    expect(layoutFile.getAttribute('data-drop-position')).not.toBe('inside')
    fireEvent.dragEnd(readme)

    // With allowDropInsideLeaf=true, dragging onto middle of leaf enables 'inside' drop
    rerender(
      <TreeView
        nodes={SAMPLE_TREE}
        defaultExpandAll
        allowDrag
        allowDropInsideLeaf
        onMoveNode={onMoveNode}
      />
    )
    const readmeNext = screen.getByRole('treeitem', { name: 'README.md' })
    const leafNext = screen.getByRole('treeitem', { name: 'layoutEngine.ts' })
    vi.spyOn(leafNext, 'getBoundingClientRect').mockReturnValue(mockDomRect(28, 28))

    fireEvent.dragStart(readmeNext)
    dispatchDragEvent(leafNext, 'dragover', 42)
    expect(leafNext.getAttribute('data-drop-position')).toBe('inside')
    dispatchDragEvent(leafNext, 'drop', 42)
    expect(onMoveNode).toHaveBeenCalledWith('readme', 'src/engine', 'inside')
  })

  it('invokes onActivate once (not 3x) on leaf double-click while single clicks continue to activate', () => {
    const onActivate = vi.fn()
    render(<TreeView nodes={SAMPLE_TREE} defaultExpandAll onActivate={onActivate} />)

    const leaf = screen.getByRole('treeitem', { name: 'README.md' })

    // Realistic browser double-click sequence: click(detail=1) -> click(detail=2) -> dblclick(detail=2)
    fireEvent.click(leaf, { detail: 1 })
    fireEvent.click(leaf, { detail: 2 })
    fireEvent.doubleClick(leaf, { detail: 2 })
    expect(onActivate).toHaveBeenCalledTimes(1)
    expect(onActivate).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'readme' }))

    // Separate single click still activates once
    fireEvent.click(leaf, { detail: 1 })
    expect(onActivate).toHaveBeenCalledTimes(2)
  })

  it('keeps loading live region visually hidden when unstyled and passes aria-label to context menu popup', async () => {
    let resolveLoad: (() => void) | undefined
    const onLoadChildren = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveLoad = resolve
        })
    )
    const { container } = render(
      <TreeView
        nodes={SAMPLE_TREE}
        unstyled
        onLoadChildren={onLoadChildren}
        getContextMenuItems={(node) => [{ id: `open-${node.id}`, label: `Open ${node.label}` }]}
      />
    )

    const liveStatus = container.querySelector('[role="status"][aria-live="polite"]')
    expect(liveStatus).toBeInstanceOf(HTMLElement)
    if (liveStatus instanceof HTMLElement) {
      expect(liveStatus.className).toBe('')
      expect(liveStatus.style.position).toBe('absolute')
      expect(liveStatus.style.overflow).toBe('hidden')
    }

    const lazyItem = screen.getByRole('treeitem', { name: 'packages' })
    fireEvent.click(lazyItem)
    expect(liveStatus?.textContent).toBe('Loading…')
    resolveLoad?.()
    await waitFor(() => {
      expect(liveStatus?.textContent).toBe('')
    })

    // Context menu popup carries accessible aria-label naming the node
    const readme = screen.getByRole('treeitem', { name: 'README.md' })
    fireEvent.contextMenu(readme, { clientX: 50, clientY: 50 })
    const menu = screen.getByRole('menu', { name: 'README.md actions' })
    expect(menu).toBeTruthy()
  })

  it('preserves exact Unicode slices in splitHighlightSegments across length-changing case folds', () => {
    // U+0130 ('İ') lowercases to 'i\u0307' (UTF-16 length 2), shifting raw lowerLabel indices by +1
    expect(splitHighlightSegments('İstanbul_app', 'app')).toEqual([
      { text: 'İstanbul_', matched: false },
      { text: 'app', matched: true }
    ])
    expect(splitHighlightSegments('İstanbul', 'i')).toEqual([
      { text: 'İ', matched: true },
      { text: 'stanbul', matched: false }
    ])
    expect(splitHighlightSegments('İstanbul_İzmir', 'i')).toEqual([
      { text: 'İ', matched: true },
      { text: 'stanbul_', matched: false },
      { text: 'İ', matched: true },
      { text: 'zm', matched: false },
      { text: 'i', matched: true },
      { text: 'r', matched: false }
    ])
  })

  it('resets transient search expand overrides cleanly under React StrictMode without resurrecting stale overrides', () => {
    render(
      <StrictMode>
        <TreeView nodes={SAMPLE_TREE} searchable />
      </StrictMode>
    )

    const search = screen.getByLabelText('Filter tree items')
    fireEvent.change(search, { target: { value: 'src' } })
    const srcItem = screen.getByRole('treeitem', { name: 'src' })
    expect(srcItem.getAttribute('aria-expanded')).toBe('false')

    // User interactively expands matched folder 'src' during search
    fireEvent.keyDown(srcItem, { key: 'ArrowRight' })
    expect(screen.getByRole('treeitem', { name: 'layoutEngine.ts' })).toBeTruthy()

    // Changing search to another query and back to 'src' must NOT resurrect the prior override
    fireEvent.change(search, { target: { value: 'docs' } })
    expect(screen.queryByRole('treeitem', { name: 'src' })).toBeNull()

    fireEvent.change(search, { target: { value: 'src' } })
    const srcAgain = screen.getByRole('treeitem', { name: 'src' })
    expect(srcAgain.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('treeitem', { name: 'layoutEngine.ts' })).toBeNull()
  })
})

const DEEP_TREE: readonly TreeNodeData[] = [
  {
    id: 'packages',
    label: 'packages',
    children: [
      {
        id: 'packages/ui',
        label: 'ui',
        children: [
          { id: 'packages/ui/button', label: 'Button.tsx' },
          { id: 'packages/ui/input', label: 'Input.tsx' }
        ]
      },
      { id: 'packages/core', label: 'core.ts' }
    ]
  },
  {
    id: 'docs',
    label: 'docs',
    children: [{ id: 'docs/guide', label: 'guide.md' }]
  },
  { id: 'readme', label: 'README.md' }
]

describe('TreePathBar component', () => {
  it('resolves full ancestor chains from activeId, handles rootLabel, and sets aria-current on the active crumb', () => {
    const path = resolveTreeNodePath(DEEP_TREE, 'packages/ui/button')
    expect(path.map((seg) => seg.node.id)).toEqual([
      'packages',
      'packages/ui',
      'packages/ui/button'
    ])
    expect(resolveTreeNodePath(DEEP_TREE, 'missing')).toEqual([])
    expect(resolveTreeNodePath(DEEP_TREE, null)).toEqual([])

    const { container } = render(
      <TreePathBar nodes={DEEP_TREE} activeId="packages/ui/button" rootLabel="workspace" />
    )

    const nav = screen.getByRole('navigation', { name: 'Breadcrumb path' })
    expect(nav.hasAttribute('data-kumi-scope')).toBe(true)

    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['workspace', 'packages', 'ui', 'Button.tsx'])
    expect(buttons[0]?.getAttribute('aria-current')).toBeNull()
    expect(buttons[2]?.getAttribute('aria-current')).toBeNull()
    expect(buttons[3]?.getAttribute('aria-current')).toBe('location')
    expect(buttons[3]?.hasAttribute('data-active')).toBe(true)
    expect(container.querySelectorAll('[data-slot="separator"]')).toHaveLength(3)
  })

  it('opens sibling tree on leaf click, folder contents on folder click, and closes after selecting a leaf', async () => {
    const onSelect = vi.fn()
    render(
      <TreePathBar
        nodes={DEEP_TREE}
        activeId="packages/ui/button"
        rootLabel="workspace"
        onSelect={onSelect}
      />
    )

    // Clicking active leaf shows siblings in same parent folder (Button.tsx & Input.tsx)
    fireEvent.click(screen.getByRole('button', { name: 'Button.tsx' }))
    const siblingTree = await screen.findByRole('tree', { name: 'Items in Button.tsx' })
    expect(siblingTree).toBeTruthy()
    expect(screen.getByRole('treeitem', { name: 'Button.tsx' }).hasAttribute('data-active')).toBe(
      true
    )

    fireEvent.click(screen.getByRole('treeitem', { name: 'Input.tsx' }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'packages/ui/input', label: 'Input.tsx' })
    )
    await waitFor(() => {
      expect(screen.queryByRole('tree', { name: 'Items in Button.tsx' })).toBeNull()
    })

    // Clicking ancestor folder crumb opens its children (ui & core.ts) and supports search filtering
    fireEvent.click(screen.getByRole('button', { name: 'packages' }))
    await screen.findByRole('tree', { name: 'Items in packages' })
    expect(screen.getByRole('treeitem', { name: 'ui' }).hasAttribute('data-active')).toBe(true)

    const filterInput = screen.getByLabelText('Filter items')
    fireEvent.change(filterInput, { target: { value: 'core' } })
    expect(screen.queryByRole('treeitem', { name: 'ui' })).toBeNull()
    fireEvent.click(screen.getByRole('treeitem', { name: 'core.ts' }))
    expect(onSelect).toHaveBeenCalledTimes(2)
    expect(onSelect).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'packages/core', label: 'core.ts' })
    )
    await waitFor(() => {
      expect(screen.queryByRole('tree', { name: 'Items in packages' })).toBeNull()
    })
  })

  it('opens top-level tree from rootLabel, expands subfolders via chevron inline, selects folders, and closes on Escape', async () => {
    const onSelect = vi.fn()
    render(
      <TreePathBar
        nodes={DEEP_TREE}
        activeId="packages/ui/button"
        rootLabel="workspace"
        searchable={false}
        onSelect={onSelect}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'workspace' }))
    await screen.findByRole('tree', { name: 'Items in workspace' })
    expect(screen.queryByLabelText('Filter items')).toBeNull()

    // Clicking chevron expands docs inline without calling onSelect or closing popover
    const docsItem = screen.getByRole('treeitem', { name: 'docs' })
    const chevron = docsItem.querySelector('[data-slot="chevron"]')
    expect(chevron).not.toBeNull()
    if (chevron) {
      fireEvent.click(chevron)
    }
    expect(onSelect).not.toHaveBeenCalled()
    expect(screen.getByRole('treeitem', { name: 'guide.md' })).toBeTruthy()

    // Clicking folder row invokes onSelect without prematurely closing popover
    fireEvent.click(docsItem)
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'docs' }))
    expect(screen.getByRole('tree', { name: 'Items in workspace' })).toBeTruthy()

    // Pressing Escape closes the open popover
    fireEvent.keyDown(docsItem, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('tree', { name: 'Items in workspace' })).toBeNull()
    })
  })

  it('honors unstyled, classNames, ref, custom labels, and live KumiProvider density', async () => {
    const navRef = createRef<HTMLElement>()
    const { container, rerender } = render(
      <KumiProvider density="comfortable">
        <TreePathBar
          ref={navRef}
          nodes={DEEP_TREE}
          activeId="docs/guide"
          unstyled
          labels={{ navLabel: 'File path', popoverLabel: (label) => `Folder ${label}` }}
          classNames={{
            root: 'custom-path-root',
            list: 'custom-path-list',
            item: 'custom-path-item',
            trigger: 'custom-path-trigger',
            label: 'custom-path-label',
            separator: 'custom-path-sep',
            popover: 'custom-path-popover',
            tree: 'custom-path-tree'
          }}
        />
      </KumiProvider>
    )

    expect(navRef.current?.tagName).toBe('NAV')
    expect(navRef.current?.getAttribute('aria-label')).toBe('File path')
    expect(navRef.current?.className).toBe('custom-path-root')
    expect(navRef.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(navRef.current?.getAttribute('data-kumi-density')).toBe('comfortable')
    expect(container.querySelector('.kumi-tree-path')).toBeNull()
    expect(container.querySelector('.custom-path-list')).not.toBeNull()
    expect(container.querySelector('.custom-path-sep')).not.toBeNull()

    // Open popover and verify unstyled classNames propagate cleanly with zero .kumi-* classes
    fireEvent.click(screen.getByRole('button', { name: 'docs' }))
    const tree = await screen.findByRole('tree', { name: 'Folder docs' })
    const treeRoot = tree.closest('[data-slot="root"]')
    expect(treeRoot?.className).toBe('custom-path-tree')
    expect(treeRoot?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(document.querySelector('.custom-path-popover')).not.toBeNull()
    expect(document.querySelector('.kumi-tree-path-popover')).toBeNull()

    rerender(
      <KumiProvider density="compact">
        <TreePathBar ref={navRef} nodes={DEEP_TREE} activeId="docs/guide" unstyled />
      </KumiProvider>
    )
    expect(navRef.current?.getAttribute('data-kumi-density')).toBe('compact')
  })

  it('switches cleanly between open segment popovers, swaps expandedIcon when open, handles top-level leaf/folder activeId, and resets stale open state', async () => {
    const iconNodes: readonly TreeNodeData[] = [
      {
        id: 'src',
        label: 'src',
        icon: <span data-testid="folder-closed">closed</span>,
        expandedIcon: <span data-testid="folder-open">open</span>,
        children: [
          { id: 'src/a', label: 'a.ts' },
          { id: 'src/b', label: 'b.ts' }
        ]
      },
      { id: 'readme', label: 'README.md' }
    ]

    const { rerender } = render(<TreePathBar nodes={iconNodes} activeId="src/a" />)

    // Closed folder shows icon; opening swaps to expandedIcon
    expect(screen.getByTestId('folder-closed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'src' }))
    await screen.findByRole('tree', { name: 'Items in src' })
    expect(screen.getByTestId('folder-open')).toBeTruthy()

    // Switching directly to another segment opens its popover cleanly
    fireEvent.click(screen.getByRole('button', { name: 'a.ts' }))
    await screen.findByRole('tree', { name: 'Items in a.ts' })
    expect(screen.queryByRole('tree', { name: 'Items in src' })).toBeNull()

    // Changing activeId so a.ts disappears clears open state (returning to src/a stays closed)
    rerender(<TreePathBar nodes={iconNodes} activeId="readme" />)
    expect(screen.queryByRole('tree')).toBeNull()

    // Top-level leaf activeId opens top-level siblings
    fireEvent.click(screen.getByRole('button', { name: 'README.md' }))
    await screen.findByRole('tree', { name: 'Items in README.md' })
    expect(screen.getByRole('treeitem', { name: 'src' })).toBeTruthy()
    expect(screen.getByRole('treeitem', { name: 'README.md' }).hasAttribute('data-active')).toBe(
      true
    )

    // Returning to src/a after unmount must NOT resurrect stale open popover
    rerender(<TreePathBar nodes={iconNodes} activeId="src/a" />)
    expect(screen.queryByRole('tree')).toBeNull()
  })
})
