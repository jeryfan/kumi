// Unit tests for PanelController: primary sizeRules & user takeover, 4 tile strategies, Split<->Grouped, undo/redo, spatial focus, hit-testing, and SSR.
import { describe, expect, it } from 'vitest'
import { createPanelController, getControllerInternal } from './controller.js'
import { createPanelRegistry } from './registry.js'
import { PRIMARY_ROOT_BRANCH_ID } from './tiling.js'
import { collectLeaves, findItemLocation } from './tree.js'
import type { PanelBranchNode, PanelLeafNode } from './types.js'

interface DemoPanelMap {
  main: undefined
  file: { readonly name: string }
}

function makePrimaryLeaf(): PanelLeafNode {
  return {
    type: 'leaf',
    id: 'primary',
    role: 'primary',
    activeItemId: 'home',
    items: [{ id: 'home', type: 'main', title: 'Files', closable: false }]
  }
}

function mockElementWithRect(rect: {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}): HTMLElement {
  const el = document.createElement('div')
  el.tabIndex = -1
  el.getBoundingClientRect = () =>
    ({
      x: rect.left,
      y: rect.top,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      toJSON: () => rect
    }) as DOMRect
  return el
}

describe('PanelController', () => {
  it('applies primary sizeRules, honors user drag takeover, and restores rules on resetSizes', () => {
    const registry = createPanelRegistry<DemoPanelMap>()
      .register('main', {
        title: 'Files',
        closable: false,
        render: () => null
      })
      .register('file', {
        title: (p) => p.name,
        render: () => null
      })

    const ctrl = createPanelController({
      registry,
      initialRoot: makePrimaryLeaf(),
      primary: {
        panelId: 'primary',
        side: 'left',
        tileStrategy: 'auto-grid',
        sizeRules: (count) => (count <= 1 ? '44%' : count === 2 ? '38%' : '32%')
      }
    })

    expect(ctrl.getSnapshot().root?.type).toBe('leaf')
    expect(ctrl.getSnapshot().layoutMode).toBe('split')

    ctrl.open({ id: 'f1', type: 'file', params: { name: 'a.ts' } })
    let root = ctrl.getSnapshot().root as PanelBranchNode
    expect(root.id).toBe(PRIMARY_ROOT_BRANCH_ID)
    expect(root.sizes[0]).toBeCloseTo(44, 1)

    ctrl.open({ id: 'f2', type: 'file', params: { name: 'b.ts' } })
    root = ctrl.getSnapshot().root as PanelBranchNode
    expect(root.sizes[0]).toBeCloseTo(38, 1)

    // User manually drags primary divider -> takes over sizing
    ctrl.resizeBranch(PRIMARY_ROOT_BRANCH_ID, [25, 75])
    root = ctrl.getSnapshot().root as PanelBranchNode
    expect(root.sizes[0]).toBeCloseTo(25, 1)

    // Opening a 3rd file keeps the user's 25% takeover
    ctrl.open({ id: 'f3', type: 'file', params: { name: 'c.ts' } })
    root = ctrl.getSnapshot().root as PanelBranchNode
    expect(root.sizes[0]).toBeCloseTo(25, 1)

    // Calling resetSizes hands control back to sizeRules (32% for 3 secondaries)
    ctrl.resetSizes()
    root = ctrl.getSnapshot().root as PanelBranchNode
    expect(root.sizes[0]).toBeCloseTo(32, 1)

    // Closing all secondaries returns primary to single leaf 100%
    ctrl.closeItem('f1')
    ctrl.closeItem('f2')
    ctrl.closeItem('f3')
    expect(ctrl.getSnapshot().root?.type).toBe('leaf')
    expect(ctrl.getSnapshot().root?.id).toBe('primary')
  })

  it('generates exact auto-grid (1 -> 1x2 -> 2x2 -> 2x3), columns, rows, and dwindle layouts', () => {
    // auto-grid progression
    const gridCtrl = createPanelController({
      initialRoot: makePrimaryLeaf(),
      primary: { panelId: 'primary', tileStrategy: 'auto-grid' }
    })

    gridCtrl.open({ id: 's1', title: 'S1' })
    let secondary = (gridCtrl.getSnapshot().root as PanelBranchNode).children[1]
    expect(secondary?.type).toBe('leaf')

    // 2 secondaries -> 1x2 horizontal row
    gridCtrl.open({ id: 's2', title: 'S2' })
    secondary = (gridCtrl.getSnapshot().root as PanelBranchNode).children[1]
    expect(secondary?.type).toBe('branch')
    if (secondary?.type === 'branch') {
      expect(secondary.orientation).toBe('horizontal')
      expect(secondary.children).toHaveLength(2)
    }

    // 4 secondaries -> 2x2 grid (vertical branch of 2 horizontal rows of 2)
    gridCtrl.open({ id: 's3', title: 'S3' })
    gridCtrl.open({ id: 's4', title: 'S4' })
    secondary = (gridCtrl.getSnapshot().root as PanelBranchNode).children[1]
    expect(secondary?.type).toBe('branch')
    if (secondary?.type === 'branch') {
      expect(secondary.orientation).toBe('vertical')
      expect(secondary.children).toHaveLength(2)
      expect((secondary.children[0] as PanelBranchNode).orientation).toBe('horizontal')
      expect((secondary.children[0] as PanelBranchNode).children).toHaveLength(2)
      expect((secondary.children[1] as PanelBranchNode).children).toHaveLength(2)
    }

    // 6 secondaries -> 2x3 grid (vertical branch of 2 horizontal rows of 3)
    gridCtrl.open({ id: 's5', title: 'S5' })
    gridCtrl.open({ id: 's6', title: 'S6' })
    secondary = (gridCtrl.getSnapshot().root as PanelBranchNode).children[1]
    if (secondary?.type === 'branch') {
      expect(secondary.orientation).toBe('vertical')
      expect(secondary.children).toHaveLength(2)
      expect((secondary.children[0] as PanelBranchNode).children).toHaveLength(3)
      expect((secondary.children[1] as PanelBranchNode).children).toHaveLength(3)
    }

    // columns
    const colCtrl = createPanelController({
      initialRoot: makePrimaryLeaf(),
      primary: { panelId: 'primary', tileStrategy: 'columns' }
    })
    colCtrl.open({ id: 'c1', title: 'C1' })
    colCtrl.open({ id: 'c2', title: 'C2' })
    colCtrl.open({ id: 'c3', title: 'C3' })
    const colSec = (colCtrl.getSnapshot().root as PanelBranchNode).children[1] as PanelBranchNode
    expect(colSec.orientation).toBe('horizontal')
    expect(colSec.children).toHaveLength(3)

    // rows
    const rowCtrl = createPanelController({
      initialRoot: makePrimaryLeaf(),
      primary: { panelId: 'primary', tileStrategy: 'rows' }
    })
    rowCtrl.open({ id: 'r1', title: 'R1' })
    rowCtrl.open({ id: 'r2', title: 'R2' })
    rowCtrl.open({ id: 'r3', title: 'R3' })
    const rowSec = (rowCtrl.getSnapshot().root as PanelBranchNode).children[1] as PanelBranchNode
    expect(rowSec.orientation).toBe('vertical')
    expect(rowSec.children).toHaveLength(3)

    // dwindle (alternating horizontal -> vertical)
    const dwindleCtrl = createPanelController({
      initialRoot: makePrimaryLeaf(),
      primary: { panelId: 'primary', tileStrategy: 'dwindle' }
    })
    dwindleCtrl.open({ id: 'd1', title: 'D1' })
    dwindleCtrl.open({ id: 'd2', title: 'D2' })
    dwindleCtrl.open({ id: 'd3', title: 'D3' })
    const dwSec = (dwindleCtrl.getSnapshot().root as PanelBranchNode).children[1] as PanelBranchNode
    expect(dwSec.orientation).toBe('horizontal')
    expect(dwSec.children[0]?.type).toBe('leaf')
    expect((dwSec.children[1] as PanelBranchNode).orientation).toBe('vertical')
  })

  it('remembers split proportions across Split <-> Grouped and preserves setItemStatus by itemId', () => {
    const ctrl = createPanelController({
      initialRoot: makePrimaryLeaf(),
      primary: { panelId: 'primary', tileStrategy: 'columns' }
    })

    ctrl.open({ id: 'a', title: 'A' })
    ctrl.open({ id: 'b', title: 'B' })

    const secBranchBefore = (ctrl.getSnapshot().root as PanelBranchNode)
      .children[1] as PanelBranchNode
    ctrl.resizeBranch(secBranchBefore.id, [70, 30])

    // Switch to grouped mode
    ctrl.setLayoutMode('grouped')
    expect(ctrl.getSnapshot().layoutMode).toBe('grouped')
    const groupedLeaf = (ctrl.getSnapshot().root as PanelBranchNode).children[1] as PanelLeafNode
    expect(groupedLeaf.type).toBe('leaf')
    expect(groupedLeaf.items.map((i) => i.id)).toEqual(['a', 'b'])

    // Update status by globally unique itemId while grouped (immune to panelId change!)
    ctrl.setItemStatus('a', 'loading')
    expect(findItemLocation(ctrl.getSnapshot().root, 'a')?.item.status).toBe('loading')

    // Switch back to split -> remembers [70, 30] split AND preserves 'loading' status on 'a'
    ctrl.setLayoutMode('split')
    expect(ctrl.getSnapshot().layoutMode).toBe('split')
    const secBranchAfter = (ctrl.getSnapshot().root as PanelBranchNode)
      .children[1] as PanelBranchNode
    expect(secBranchAfter.sizes[0]).toBeCloseTo(70, 1)
    expect(secBranchAfter.sizes[1]).toBeCloseTo(30, 1)
    expect(findItemLocation(ctrl.getSnapshot().root, 'a')?.item.status).toBe('loading')
  })

  it('records structural mutations and resize commits in undo/redo history', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'p1',
        activeItemId: 'i1',
        items: [{ id: 'i1', title: 'One' }]
      }
    })

    expect(ctrl.getSnapshot().canUndo).toBe(false)
    expect(ctrl.getSnapshot().canRedo).toBe(false)

    ctrl.split('p1', 'right', { id: 'i2', title: 'Two' })
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(2)
    expect(ctrl.getSnapshot().canUndo).toBe(true)

    const branchId = (ctrl.getSnapshot().root as PanelBranchNode).id
    ctrl.resizeBranch(branchId, [30, 70])
    expect((ctrl.getSnapshot().root as PanelBranchNode).sizes).toEqual([30, 70])

    // Non-structural status/focus changes do not pollute undo stack
    ctrl.setItemStatus('i2', 'running')
    ctrl.focusPanel('p1')

    ctrl.undo()
    expect((ctrl.getSnapshot().root as PanelBranchNode).sizes).toEqual([50, 50])
    expect(ctrl.getSnapshot().canRedo).toBe(true)

    ctrl.undo()
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(1)

    ctrl.redo()
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(2)
    ctrl.redo()
    expect((ctrl.getSnapshot().root as PanelBranchNode).sizes).toEqual([30, 70])
  })

  it('navigates spatial focus accurately on 2x2 and T-shape topologies', () => {
    // 2x2 layout
    const gridCtrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root',
        orientation: 'vertical',
        sizes: [50, 50],
        children: [
          {
            type: 'branch',
            id: 'top-row',
            orientation: 'horizontal',
            sizes: [50, 50],
            children: [
              { type: 'leaf', id: 'tl', activeItemId: 'a', items: [{ id: 'a', title: 'TL' }] },
              { type: 'leaf', id: 'tr', activeItemId: 'b', items: [{ id: 'b', title: 'TR' }] }
            ]
          },
          {
            type: 'branch',
            id: 'bot-row',
            orientation: 'horizontal',
            sizes: [50, 50],
            children: [
              { type: 'leaf', id: 'bl', activeItemId: 'c', items: [{ id: 'c', title: 'BL' }] },
              { type: 'leaf', id: 'br', activeItemId: 'd', items: [{ id: 'd', title: 'BR' }] }
            ]
          }
        ]
      },
      initialActivePanelId: 'tl'
    })

    const bridge = getControllerInternal(gridCtrl)
    bridge?.registerPanelElement(
      'tl',
      mockElementWithRect({ left: 0, top: 0, width: 500, height: 300 })
    )
    bridge?.registerPanelElement(
      'tr',
      mockElementWithRect({ left: 500, top: 0, width: 500, height: 300 })
    )
    bridge?.registerPanelElement(
      'bl',
      mockElementWithRect({ left: 0, top: 300, width: 500, height: 300 })
    )
    bridge?.registerPanelElement(
      'br',
      mockElementWithRect({ left: 500, top: 300, width: 500, height: 300 })
    )

    gridCtrl.moveFocus('right')
    expect(gridCtrl.getSnapshot().activePanelId).toBe('tr')
    gridCtrl.moveFocus('down')
    expect(gridCtrl.getSnapshot().activePanelId).toBe('br')
    gridCtrl.moveFocus('left')
    expect(gridCtrl.getSnapshot().activePanelId).toBe('bl')
    gridCtrl.moveFocus('up')
    expect(gridCtrl.getSnapshot().activePanelId).toBe('tl')

    // T-shape: top-left [0..500, 0..300], top-right [500..1000, 0..300], bottom-full [0..1000, 300..600]
    const tCtrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 't-root',
        orientation: 'vertical',
        sizes: [50, 50],
        children: [
          {
            type: 'branch',
            id: 't-top',
            orientation: 'horizontal',
            sizes: [50, 50],
            children: [
              { type: 'leaf', id: 'tl', activeItemId: 'a', items: [{ id: 'a', title: 'TL' }] },
              { type: 'leaf', id: 'tr', activeItemId: 'b', items: [{ id: 'b', title: 'TR' }] }
            ]
          },
          { type: 'leaf', id: 'bot', activeItemId: 'c', items: [{ id: 'c', title: 'Bot' }] }
        ]
      },
      initialActivePanelId: 'tr'
    })

    const tBridge = getControllerInternal(tCtrl)
    tBridge?.registerPanelElement(
      'tl',
      mockElementWithRect({ left: 0, top: 0, width: 500, height: 300 })
    )
    tBridge?.registerPanelElement(
      'tr',
      mockElementWithRect({ left: 500, top: 0, width: 500, height: 300 })
    )
    tBridge?.registerPanelElement(
      'bot',
      mockElementWithRect({ left: 0, top: 300, width: 1000, height: 300 })
    )

    tCtrl.moveFocus('down')
    expect(tCtrl.getSnapshot().activePanelId).toBe('bot')
    tCtrl.moveFocus('up')
    expect(['tl', 'tr']).toContain(tCtrl.getSnapshot().activePanelId)
  })

  it('hit-tests 5 panel compass zones, outer group edge dock bars, and out-of-bounds null', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root',
        orientation: 'horizontal',
        sizes: [50, 50],
        children: [
          { type: 'leaf', id: 'left', activeItemId: 'a', items: [{ id: 'a', title: 'Left' }] },
          { type: 'leaf', id: 'right', activeItemId: 'b', items: [{ id: 'b', title: 'Right' }] }
        ]
      }
    })

    const bridge = getControllerInternal(ctrl)
    bridge?.registerGroupElement(mockElementWithRect({ left: 0, top: 0, width: 1000, height: 600 }))
    bridge?.registerPanelElement(
      'left',
      mockElementWithRect({ left: 0, top: 0, width: 500, height: 600 })
    )
    bridge?.registerPanelElement(
      'right',
      mockElementWithRect({ left: 500, top: 0, width: 500, height: 600 })
    )

    // Outer group edge bars (within 16px margin)
    expect(ctrl.hitTestDropZone(5, 300)).toMatchObject({
      scope: 'group',
      targetPanelId: null,
      zone: 'left'
    })
    expect(ctrl.hitTestDropZone(995, 300)).toMatchObject({
      scope: 'group',
      targetPanelId: null,
      zone: 'right'
    })
    expect(ctrl.hitTestDropZone(500, 5)).toMatchObject({
      scope: 'group',
      targetPanelId: null,
      zone: 'top'
    })
    expect(ctrl.hitTestDropZone(500, 595)).toMatchObject({
      scope: 'group',
      targetPanelId: null,
      zone: 'bottom'
    })

    // 5 zones inside right panel [500..1000, 0..600]
    expect(ctrl.hitTestDropZone(540, 300)).toMatchObject({
      scope: 'panel',
      targetPanelId: 'right',
      zone: 'left'
    })
    expect(ctrl.hitTestDropZone(960, 300)).toMatchObject({
      scope: 'panel',
      targetPanelId: 'right',
      zone: 'right'
    })
    expect(ctrl.hitTestDropZone(750, 40)).toMatchObject({
      scope: 'panel',
      targetPanelId: 'right',
      zone: 'top'
    })
    expect(ctrl.hitTestDropZone(750, 560)).toMatchObject({
      scope: 'panel',
      targetPanelId: 'right',
      zone: 'bottom'
    })
    expect(ctrl.hitTestDropZone(750, 300)).toMatchObject({
      scope: 'panel',
      targetPanelId: 'right',
      zone: 'center'
    })

    // Outside group bounds -> null (tear-out)
    expect(ctrl.hitTestDropZone(-10, 300)).toBeNull()
    expect(ctrl.hitTestDropZone(1050, 300)).toBeNull()
  })

  it('auto-switches to grouped mode below compactBreakpoint and restores split above it', () => {
    const ctrl = createPanelController({
      initialRoot: makePrimaryLeaf(),
      primary: { panelId: 'primary', compactBreakpoint: 720, tileStrategy: 'columns' }
    })

    ctrl.open({ id: 'a', title: 'A' })
    ctrl.open({ id: 'b', title: 'B' })
    expect(ctrl.getSnapshot().layoutMode).toBe('split')

    const bridge = getControllerInternal(ctrl)
    bridge?.setContainerSize(600, 500)
    expect(ctrl.getSnapshot().layoutMode).toBe('grouped')
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(2)

    bridge?.setContainerSize(900, 500)
    expect(ctrl.getSnapshot().layoutMode).toBe('split')
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(3)
  })

  it('keeps SSR getServerSnapshot referentially stable and defends deserialize against corruption', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'p1',
        activeItemId: 'i1',
        items: [{ id: 'i1', title: 'Initial' }]
      }
    })

    const ssrSnap1 = ctrl.getServerSnapshot()
    ctrl.split('p1', 'right', { id: 'i2', title: 'Second' })
    const ssrSnap2 = ctrl.getServerSnapshot()
    expect(ssrSnap1).toBe(ssrSnap2)
    expect(collectLeaves(ssrSnap2.root)).toHaveLength(1)

    const serialized = ctrl.serialize()
    expect(ctrl.deserialize('{invalid')).toBe(false)
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(2)

    ctrl.closeItem('i2')
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(1)
    expect(ctrl.deserialize(serialized)).toBe(true)
    expect(collectLeaves(ctrl.getSnapshot().root)).toHaveLength(2)

    // Explicit activePanelId: null must survive init and deserialize without auto-selecting the first leaf.
    const nullCtrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'p1',
        activeItemId: 'i1',
        items: [{ id: 'i1', title: 'Initial' }]
      },
      initialActivePanelId: null
    })
    expect(nullCtrl.getSnapshot().activePanelId).toBeNull()
    const nullSerialized = nullCtrl.serialize()
    expect(ctrl.deserialize(nullSerialized)).toBe(true)
    expect(ctrl.getSnapshot().activePanelId).toBeNull()
  })

  it('syncs generated panel/branch IDs above existing IDs on init and deserialize to prevent collisions (P0-1)', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'kumi-branch-4',
        orientation: 'horizontal',
        sizes: [50, 50],
        children: [
          {
            type: 'leaf',
            id: 'kumi-panel-2',
            activeItemId: 'a',
            items: [{ id: 'a', title: 'A' }]
          },
          {
            type: 'leaf',
            id: 'kumi-panel-5',
            activeItemId: 'b',
            items: [{ id: 'b', title: 'B' }]
          }
        ]
      }
    })

    ctrl.split('kumi-panel-5', 'bottom', { id: 'c', title: 'C' })
    const leavesAfterInitSplit = collectLeaves(ctrl.getSnapshot().root)
    expect(leavesAfterInitSplit.map((l) => l.id)).toContain('kumi-panel-6')
    expect(new Set(leavesAfterInitSplit.map((l) => l.id)).size).toBe(3)

    // Deserialize a layout with higher kumi-panel / kumi-branch suffixes
    const sourceCtrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'kumi-branch-10',
        orientation: 'horizontal',
        sizes: [50, 50],
        children: [
          {
            type: 'leaf',
            id: 'kumi-panel-11',
            activeItemId: 'x',
            items: [{ id: 'x', title: 'X' }]
          },
          {
            type: 'leaf',
            id: 'kumi-panel-12',
            activeItemId: 'y',
            items: [{ id: 'y', title: 'Y' }]
          }
        ]
      }
    })
    const highPayload = sourceCtrl.serialize()
    expect(ctrl.deserialize(highPayload)).toBe(true)

    ctrl.split('kumi-panel-12', 'bottom', { id: 'z', title: 'Z' })
    const leavesAfterDeserSplit = collectLeaves(ctrl.getSnapshot().root)
    expect(leavesAfterDeserSplit.map((l) => l.id)).toContain('kumi-panel-13')
    expect(new Set(leavesAfterDeserSplit.map((l) => l.id)).size).toBe(3)
    const rootAfter = ctrl.getSnapshot().root
    expect(rootAfter?.type).toBe('branch')
    if (rootAfter?.type === 'branch') {
      const nestedBranch = rootAfter.children[1]
      expect(nestedBranch?.type).toBe('branch')
      expect(nestedBranch?.id).toBe('kumi-branch-14')
    }
  })

  it('maps physical left/right drop zones to inverted tree order when groupElement is RTL (P0-7)', () => {
    const rtlHost = document.createElement('div')
    rtlHost.dir = 'rtl'
    document.body.appendChild(rtlHost)

    try {
      const ctrl = createPanelController({
        initialRoot: {
          type: 'branch',
          id: 'root',
          orientation: 'horizontal',
          sizes: [50, 50],
          children: [
            {
              type: 'leaf',
              id: 'first',
              activeItemId: 'a',
              items: [{ id: 'a', title: 'First' }]
            },
            {
              type: 'leaf',
              id: 'second',
              activeItemId: 'b',
              items: [
                { id: 'b', title: 'Second' },
                { id: 'c', title: 'Third' }
              ]
            }
          ]
        }
      })

      const bridge = getControllerInternal(ctrl)
      bridge?.registerGroupElement(rtlHost)

      // In RTL, physical 'right' on panel 'first' places moved panel at index 0 (visual right).
      ctrl.movePanel('second', 'first', 'right')
      const afterPanelMove = ctrl.getSnapshot().root
      expect(afterPanelMove?.type).toBe('branch')
      if (afterPanelMove?.type === 'branch') {
        expect(afterPanelMove.children.map((c) => c.id)).toEqual(['second', 'first'])
      }

      // In RTL, physical 'left' on outer group ('') appends moved item as the trailing child (visual left).
      ctrl.moveItem('second', 'c', '', 'left')
      const afterItemMove = ctrl.getSnapshot().root
      expect(afterItemMove?.type).toBe('branch')
      if (afterItemMove?.type === 'branch') {
        const trailingLeaf = afterItemMove.children[afterItemMove.children.length - 1]
        expect(trailingLeaf?.type).toBe('leaf')
        if (trailingLeaf?.type === 'leaf') {
          expect(trailingLeaf.items.map((i) => i.id)).toEqual(['c'])
        }
      }

      // In RTL, physical split('first', 'right', ...) places new leaf before 'first' (visual right)
      ctrl.split('first', 'right', { id: 'rtl-right', title: 'RTL Right' })
      const leavesAfterRight = collectLeaves(ctrl.getSnapshot().root)
      const rightIdx = leavesAfterRight.findIndex((l) => l.items.some((i) => i.id === 'rtl-right'))
      const firstIdx = leavesAfterRight.findIndex((l) => l.id === 'first')
      expect(rightIdx).toBeGreaterThanOrEqual(0)
      expect(rightIdx).toBeLessThan(firstIdx)
    } finally {
      rtlHost.remove()
    }
  })

  it('clears maximizedPanelId when open(), activateItem(), or focusPanel() targets a different panel', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'branch',
        id: 'root',
        orientation: 'horizontal',
        sizes: [50, 50],
        children: [
          {
            type: 'leaf',
            id: 'primary',
            role: 'primary',
            activeItemId: 'p1',
            items: [{ id: 'p1', title: 'Primary' }]
          },
          {
            type: 'leaf',
            id: 'sec',
            role: 'secondary',
            activeItemId: 's1',
            items: [
              { id: 's1', title: 'Sec 1' },
              { id: 's2', title: 'Sec 2' }
            ]
          }
        ]
      },
      primary: { panelId: 'primary', defaultLayoutMode: 'grouped' },
      initialActivePanelId: 'primary'
    })

    // Maximize primary, then target same panel -> stays maximized
    ctrl.maximizePanel('primary')
    expect(ctrl.getSnapshot().maximizedPanelId).toBe('primary')
    ctrl.focusPanel('primary')
    expect(ctrl.getSnapshot().maximizedPanelId).toBe('primary')
    ctrl.activateItem('primary', 'p1')
    expect(ctrl.getSnapshot().maximizedPanelId).toBe('primary')

    // focusPanel on another panel clears maximizedPanelId
    ctrl.focusPanel('sec')
    expect(ctrl.getSnapshot().maximizedPanelId).toBeNull()
    expect(ctrl.getSnapshot().activePanelId).toBe('sec')

    // activateItem on another panel clears maximizedPanelId even if item was already active in that panel
    ctrl.maximizePanel('primary')
    ctrl.activateItem('sec', 's1')
    expect(ctrl.getSnapshot().maximizedPanelId).toBeNull()
    expect(ctrl.getSnapshot().activePanelId).toBe('sec')

    // open() in grouped primary mode targeting secondary panel clears maximizedPanelId on primary
    ctrl.maximizePanel('primary')
    ctrl.open({ id: 's3', title: 'Sec 3' })
    expect(ctrl.getSnapshot().maximizedPanelId).toBeNull()
    expect(ctrl.getSnapshot().activePanelId).toBe('sec')
  })

  it('returns targetPanelRect from hitTestDropZone for panel-scope targets', () => {
    const ctrl = createPanelController({
      initialRoot: {
        type: 'leaf',
        id: 'only',
        activeItemId: 'a',
        items: [{ id: 'a', title: 'Only' }]
      }
    })
    const bridge = getControllerInternal(ctrl)
    bridge?.registerGroupElement(
      mockElementWithRect({ left: 10, top: 20, width: 600, height: 400 })
    )
    bridge?.registerPanelElement(
      'only',
      mockElementWithRect({ left: 10, top: 20, width: 600, height: 400 })
    )

    const hit = ctrl.hitTestDropZone(300, 200)
    expect(hit?.scope).toBe('panel')
    expect(hit?.targetPanelRect).toMatchObject({
      left: 10,
      top: 20,
      width: 600,
      height: 400
    })
  })
})
