// Unit tests for PanelGroup N-ary tree algebra, explicit %/px constraint math, and versioned serialization.
import { describe, expect, it } from 'vitest'
import {
  computeCollapseToggle,
  computeInitialSizes,
  computePairResize,
  enforceBranchConstraints,
  normalizeSizes,
  parsePanelSize
} from './constraints.js'
import { buildTiledSubtree } from './tiling.js'
import {
  activatePanelItem,
  addItemToPanel,
  closeTreeItem,
  closeTreePanel,
  collectLeaves,
  deserializeTreeLayout,
  equalizeTree,
  findItemLocation,
  findLeaf,
  groupTreePanels,
  moveTreeItem,
  moveTreePanel,
  normalizeTree,
  resizeTreeBranch,
  serializeTreeLayout,
  setTreeItemStatus,
  splitPanelNode,
  swapTreePanels,
  ungroupTreePanel
} from './tree.js'
import type { PanelBranchNode, PanelLeafNode, PanelNode } from './types.js'

function makeLeaf(id: string, itemIds: readonly string[]): PanelLeafNode {
  return {
    type: 'leaf',
    id,
    activeItemId: itemIds[0] ?? null,
    items: itemIds.map((itemId) => ({ id: itemId, title: `Item ${itemId}` }))
  }
}

function makeIdGen(prefix: string): () => string {
  let n = 0
  return () => {
    n += 1
    return `${prefix}-${n}`
  }
}

describe('PanelGroup tree algebra', () => {
  it('supports splitting in all four directions (left, right, top, bottom)', () => {
    const gen = makeIdGen('b')
    const base = makeLeaf('p1', ['i1'])

    const right = splitPanelNode(base, 'p1', 'right', makeLeaf('p2', ['i2']), gen)
    expect(right.changed).toBe(true)
    expect(right.root?.type).toBe('branch')
    if (right.root?.type === 'branch') {
      expect(right.root.orientation).toBe('horizontal')
      expect(right.root.children.map((c) => c.id)).toEqual(['p1', 'p2'])
      expect(right.root.sizes).toEqual([50, 50])
    }

    const left = splitPanelNode(base, 'p1', 'left', makeLeaf('p2', ['i2']), gen)
    if (left.root?.type === 'branch') {
      expect(left.root.orientation).toBe('horizontal')
      expect(left.root.children.map((c) => c.id)).toEqual(['p2', 'p1'])
    }

    const top = splitPanelNode(base, 'p1', 'top', makeLeaf('p2', ['i2']), gen)
    if (top.root?.type === 'branch') {
      expect(top.root.orientation).toBe('vertical')
      expect(top.root.children.map((c) => c.id)).toEqual(['p2', 'p1'])
    }

    const bottom = splitPanelNode(base, 'p1', 'bottom', makeLeaf('p2', ['i2']), gen)
    if (bottom.root?.type === 'branch') {
      expect(bottom.root.orientation).toBe('vertical')
      expect(bottom.root.children.map((c) => c.id)).toEqual(['p1', 'p2'])
    }
  })

  it('flattens same-axis splits into parent branch without squeezing unrelated siblings', () => {
    const gen = makeIdGen('b')
    const initial: PanelBranchNode = {
      type: 'branch',
      id: 'root',
      orientation: 'horizontal',
      children: [makeLeaf('p1', ['i1']), makeLeaf('p2', ['i2']), makeLeaf('p3', ['i3'])],
      sizes: [40, 40, 20]
    }

    const split = splitPanelNode(initial, 'p2', 'right', makeLeaf('p4', ['i4']), gen)
    expect(split.changed).toBe(true)
    expect(split.root?.type).toBe('branch')
    if (split.root?.type === 'branch') {
      expect(split.root.children.map((c) => c.id)).toEqual(['p1', 'p2', 'p4', 'p3'])
      expect(split.root.sizes).toEqual([40, 20, 20, 20])
      expect(split.root.sizes.reduce((a, b) => a + b, 0)).toBe(100)
    }
  })

  it('wraps cross-axis splits into perpendicular 50/50 branch while preserving sibling sizes', () => {
    const gen = makeIdGen('b')
    const initial: PanelBranchNode = {
      type: 'branch',
      id: 'root',
      orientation: 'horizontal',
      children: [makeLeaf('p1', ['i1']), makeLeaf('p2', ['i2'])],
      sizes: [30, 70]
    }

    const split = splitPanelNode(initial, 'p2', 'bottom', makeLeaf('p3', ['i3']), gen)
    expect(split.root?.type).toBe('branch')
    if (split.root?.type === 'branch') {
      expect(split.root.sizes).toEqual([30, 70])
      const nested = split.root.children[1]
      expect(nested?.type).toBe('branch')
      if (nested?.type === 'branch') {
        expect(nested.orientation).toBe('vertical')
        expect(nested.children.map((c) => c.id)).toEqual(['p2', 'p3'])
        expect(nested.sizes).toEqual([50, 50])
      }
    }
  })

  it('prunes empty leaves, collapses single-child branches, and renormalizes sizes to 100', () => {
    const tree: PanelBranchNode = {
      type: 'branch',
      id: 'root',
      orientation: 'horizontal',
      sizes: [20, 60, 20],
      children: [
        makeLeaf('p1', ['i1']),
        {
          type: 'branch',
          id: 'nested',
          orientation: 'vertical',
          sizes: [50, 50],
          children: [makeLeaf('p2', ['i2']), makeLeaf('p3', ['i3'])]
        },
        makeLeaf('p4', ['i4'])
      ]
    }

    // Closing i3 empties p3 and collapses nested branch to p2 directly.
    const afterCloseI3 = closeTreeItem(tree, 'i3')
    expect(afterCloseI3?.type).toBe('branch')
    if (afterCloseI3?.type === 'branch') {
      expect(afterCloseI3.children.map((c) => c.id)).toEqual(['p1', 'p2', 'p4'])
      expect(afterCloseI3.sizes).toEqual([20, 60, 20])
    }

    // Closing p1 renormalizes remaining [60, 20] -> [75, 25].
    const afterCloseP1 = closeTreePanel(afterCloseI3, 'p1')
    expect(afterCloseP1?.type).toBe('branch')
    if (afterCloseP1?.type === 'branch') {
      expect(afterCloseP1.children.map((c) => c.id)).toEqual(['p2', 'p4'])
      expect(afterCloseP1.sizes).toEqual([75, 25])
    }

    // Closing p4 collapses entire root back to single leaf p2.
    const finalTree = closeTreePanel(afterCloseP1, 'p4')
    expect(finalTree?.type).toBe('leaf')
    expect(finalTree?.id).toBe('p2')
  })

  it('enforces global item.id uniqueness across normalizeTree, addItemToPanel, and splitPanelNode', () => {
    const dupTree: PanelBranchNode = {
      type: 'branch',
      id: 'root',
      orientation: 'horizontal',
      sizes: [50, 50],
      children: [makeLeaf('p1', ['dup', 'a']), makeLeaf('p2', ['dup'])]
    }

    const normalized = normalizeTree(dupTree)
    expect(normalized?.type).toBe('leaf')
    expect(normalized?.id).toBe('p1')
    if (normalized?.type === 'leaf') {
      expect(normalized.items.map((i) => i.id)).toEqual(['dup', 'a'])
    }

    const addDup = addItemToPanel(normalized, 'p1', { id: 'a', title: 'Duplicate A' })
    expect(addDup.added).toBe(false)
    expect(addDup.panelId).toBe('p1')
    if (addDup.root?.type === 'leaf') {
      expect(addDup.root.activeItemId).toBe('a')
      expect(addDup.root.items).toHaveLength(2)
    }

    const splitDup = splitPanelNode(
      addDup.root,
      'p1',
      'right',
      makeLeaf('p2', ['dup']),
      makeIdGen('b')
    )
    expect(splitDup.changed).toBe(false)
    expect(splitDup.panelId).toBe('p1')
    expect(collectLeaves(splitDup.root)).toHaveLength(1)
  })

  it('supports groupPanels, ungroupPanel, swapPanels, moveItem, movePanel, equalize, and setItemStatus', () => {
    const genB = makeIdGen('b')
    const genP = makeIdGen('p')
    const tree: PanelBranchNode = {
      type: 'branch',
      id: 'root',
      orientation: 'horizontal',
      sizes: [25, 50, 25],
      children: [makeLeaf('p1', ['i1']), makeLeaf('p2', ['i2']), makeLeaf('p3', ['i3'])]
    }

    // Group p2 and p3 into p2
    const grouped = groupTreePanels(tree, ['p2', 'p3'], 'p2')
    expect(grouped.changed).toBe(true)
    expect(collectLeaves(grouped.root).map((l) => l.id)).toEqual(['p1', 'p2'])
    expect(findLeaf(grouped.root, 'p2')?.items.map((i) => i.id)).toEqual(['i2', 'i3'])

    // Update status by globally unique itemId inside grouped panel
    const withStatus = setTreeItemStatus(grouped.root, 'i3', 'loading')
    expect(findItemLocation(withStatus, 'i3')?.item.status).toBe('loading')

    // Activate item i3
    const activated = activatePanelItem(withStatus, 'p2', 'i3')
    expect(findLeaf(activated, 'p2')?.activeItemId).toBe('i3')

    // Split item i3 out of its own grouped panel onto bottom edge via moveTreeItem
    const splitOut = moveTreeItem(activated, 'p2', 'i3', 'p2', 'bottom', genP, genB)
    expect(splitOut.changed).toBe(true)
    expect(collectLeaves(splitOut.root)).toHaveLength(3)
    expect(findItemLocation(splitOut.root, 'i3')?.item.status).toBe('loading')

    // Self-drop no-ops on single-item panel or center
    const selfNoOp = moveTreeItem(splitOut.root, 'p1', 'i1', 'p1', 'right', genP, genB)
    expect(selfNoOp.changed).toBe(false)
    const panelSelfNoOp = moveTreePanel(splitOut.root, 'p1', 'p1', 'left', genB)
    expect(panelSelfNoOp.changed).toBe(false)

    // Swap p1 and p2 while preserving root branch sizes
    const swapped = swapTreePanels(splitOut.root, 'p1', 'p2')
    if (swapped?.type === 'branch') {
      expect(swapped.children[0]?.id).toBe('p2')
      expect(findLeaf(swapped, 'p1')).not.toBeNull()
    }

    // Outer group dock of p1 to top
    const outerDocked = moveTreePanel(swapped, 'p1', '', 'top', genB)
    expect(outerDocked.changed).toBe(true)
    expect(outerDocked.root?.type).toBe('branch')
    if (outerDocked.root?.type === 'branch') {
      expect(outerDocked.root.orientation).toBe('vertical')
      expect(outerDocked.root.children[0]?.id).toBe('p1')
    }

    // Equalize entire tree
    const eq = equalizeTree(resizeTreeBranch(tree, 'root', [10, 80, 10]))
    if (eq?.type === 'branch') {
      expect(eq.sizes.reduce((a, b) => a + b, 0)).toBe(100)
      expect(Math.abs((eq.sizes[0] ?? 0) - 33.3333)).toBeLessThan(0.01)
    }

    // Ungroup multi-item panel
    const ungrouped = ungroupTreePanel(
      grouped.root,
      'p2',
      (leaves) => buildTiledSubtree(leaves, 'columns', genB),
      genP
    )
    expect(ungrouped.changed).toBe(true)
    expect(collectLeaves(ungrouped.root)).toHaveLength(3)
  })

  it('serializes version 1 stripping non-serializable icon and defends against corrupt deserialization', () => {
    const root: PanelNode = {
      type: 'branch',
      id: 'root',
      orientation: 'horizontal',
      sizes: [40, 60],
      children: [
        {
          type: 'leaf',
          id: 'p1',
          activeItemId: 'i1',
          items: [
            {
              id: 'i1',
              title: 'One',
              type: 'doc',
              icon: { nonSerializable: true } as unknown as string
            }
          ]
        },
        {
          type: 'leaf',
          id: 'p2',
          activeItemId: 'i2',
          items: [
            { id: 'i2', title: 'Two', type: 'doc', status: 'running', params: { path: '/a' } }
          ]
        }
      ]
    }

    const raw = serializeTreeLayout({
      root,
      activePanelId: 'p2',
      maximizedPanelId: null,
      layoutMode: 'split',
      canUndo: false,
      canRedo: false
    })
    const parsedJson = JSON.parse(raw) as Record<string, unknown>
    expect(parsedJson.version).toBe(1)
    expect(raw).not.toContain('nonSerializable')

    const valid = deserializeTreeLayout(raw, { registeredTypes: new Set(['doc']) })
    expect(valid).not.toBeNull()
    expect(valid?.activePanelId).toBe('p2')
    expect(findItemLocation(valid?.root ?? null, 'i2')?.item.status).toBe('running')

    // Corrupt payloads must all return null safely
    expect(deserializeTreeLayout('not-json')).toBeNull()
    expect(
      deserializeTreeLayout(
        JSON.stringify({ version: 2, root: null, activePanelId: null, maximizedPanelId: null })
      )
    ).toBeNull()
    expect(deserializeTreeLayout(raw, { registeredTypes: new Set(['other-only']) })).toBeNull()
    expect(
      deserializeTreeLayout(
        JSON.stringify({
          version: 1,
          activePanelId: 'p1',
          maximizedPanelId: null,
          root: {
            type: 'branch',
            id: 'b',
            orientation: 'horizontal',
            sizes: [80, 80], // Corrupt sum = 160
            children: [makeLeaf('p1', ['i1']), makeLeaf('p2', ['i2'])]
          }
        })
      )
    ).toBeNull()
    expect(
      deserializeTreeLayout(
        JSON.stringify({
          version: 1,
          activePanelId: 'missing-panel',
          maximizedPanelId: null,
          root: makeLeaf('p1', ['i1'])
        })
      )
    ).toBeNull()

    // Explicit activePanelId: null must be preserved instead of silently selecting the first leaf.
    const nullActive = deserializeTreeLayout(
      JSON.stringify({
        version: 1,
        activePanelId: null,
        maximizedPanelId: null,
        root: makeLeaf('p1', ['i1'])
      })
    )
    expect(nullActive).not.toBeNull()
    expect(nullActive?.activePanelId).toBeNull()
  })
})

describe('PanelGroup constraints math', () => {
  it('parses explicit % and px units and rejects malformed values', () => {
    expect(parsePanelSize('25%')).toEqual({ value: 25, unit: '%' })
    expect(parsePanelSize('240px')).toEqual({ value: 240, unit: 'px' })
    expect(() => parsePanelSize('240' as unknown as `${number}%`)).toThrow(RangeError)
    expect(() => parsePanelSize('-10%' as unknown as `${number}%`)).toThrow(RangeError)
  })

  it('computes initial px/percent sizes, clamps drag, snaps magnetic collapse, and shrinks gracefully when narrow', () => {
    const constraints = [
      {
        defaultSize: '240px' as const,
        minSize: '180px' as const,
        maxSize: '400px' as const,
        collapsible: true,
        collapsedSize: '48px' as const
      },
      { minSize: '360px' as const }
    ]

    const initial = computeInitialSizes(constraints, [false, false], 1000)
    expect(initial[0]).toBeCloseTo(24, 1)
    expect(initial[1]).toBeCloseTo(76, 1)

    // Drag beyond maxSize (400px = 40%) clamps at 40%
    const clampedMax = computePairResize(initial, 0, 30, constraints, [false, false], 1000)
    expect(clampedMax.sizes[0]).toBeCloseTo(40, 1)
    expect(clampedMax.collapsed[0]).toBe(false)

    // Drag past magnetic threshold ((4.8 + 18)/2 = 11.4%) snaps collapsed to 48px (4.8%)
    const snapped = computePairResize(initial, 0, -15, constraints, [false, false], 1000)
    expect(snapped.collapsed[0]).toBe(true)
    expect(snapped.sizes[0]).toBeCloseTo(4.8, 1)
    expect(snapped.sizes[1]).toBeCloseTo(95.2, 1)

    // Toggle expand restores saved size
    const expanded = computeCollapseToggle(
      snapped.sizes,
      0,
      false,
      24,
      constraints,
      snapped.collapsed,
      1000
    )
    expect(expanded.collapsed[0]).toBe(false)
    expect(expanded.sizes[0]).toBeCloseTo(24, 1)

    // Narrow container (300px < 180px + 360px = 540px) shrinks proportionally to sum strictly 100
    const narrow = enforceBranchConstraints([50, 50], constraints, [false, false], 300)
    expect(narrow.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 3)
    expect(narrow[0]).toBeCloseTo(33.33, 1)
    expect(narrow[1]).toBeCloseTo(66.67, 1)
    expect(normalizeSizes([1, 2, 1])).toEqual([25, 50, 25])
  })
})
