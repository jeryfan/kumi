// Unit and integration tests for Phase 3 SortableTabBar, TabGroupDndProvider, DropIndicator, pinned boundary policies, tear-out, and external drops.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../../provider/index.js'
import { createTabController, getTabControllerInternals } from '../controller.js'
import { TabGroup } from '../TabGroup.js'
import type { TabItem } from '../types.js'
import { DropIndicator } from './DropIndicator.js'
import {
  SortableTabBar,
  TabGroupDndProvider,
  computeCrossGroupDropPlan,
  computeExternalDropIndex,
  computeIntraGroupDropPlan
} from './SortableTabBar.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({})
  }
}

describe('DropIndicator', () => {
  it('renders horizontal and vertical indicators and supports unstyled mode', () => {
    const { container, rerender } = render(
      <DropIndicator orientation="horizontal" position="before" />
    )
    const el = container.querySelector('[data-slot="drop-indicator"]')
    expect(el?.getAttribute('data-orientation')).toBe('horizontal')
    expect(el?.getAttribute('data-position')).toBe('before')
    expect(el?.classList.contains('kumi-tab-drop-indicator')).toBe(true)

    rerender(
      <DropIndicator orientation="vertical" position="after" unstyled className="custom-line" />
    )
    const el2 = container.querySelector('[data-slot="drop-indicator"]')
    expect(el2?.getAttribute('data-orientation')).toBe('vertical')
    expect(el2?.getAttribute('data-position')).toBe('after')
    expect(el2?.classList.contains('kumi-tab-drop-indicator')).toBe(false)
    expect(el2?.classList.contains('custom-line')).toBe(true)
  })
})

describe('Pinned boundary drop planning & external drop index', () => {
  const sampleTabs: readonly TabItem<unknown>[] = [
    { id: 'p1', title: 'Pinned 1', pinned: true },
    { id: 'p2', title: 'Pinned 2', pinned: true },
    { id: 'n1', title: 'Normal 1' },
    { id: 'n2', title: 'Normal 2' }
  ]

  it('forbids crossing pinned boundary when crossPinnedBoundary is forbid', () => {
    // Normal tab dragged onto pinned tab -> forbidden.
    const nToP = computeIntraGroupDropPlan({
      tabs: sampleTabs,
      fromIndex: 2,
      toIndex: 0,
      crossPinnedBoundary: 'forbid'
    })
    expect(nToP.allowed).toBe(false)
    expect(nToP.crossedBoundary).toBe(true)

    // Pinned tab dragged onto normal tab -> forbidden.
    const pToN = computeIntraGroupDropPlan({
      tabs: sampleTabs,
      fromIndex: 0,
      toIndex: 3,
      crossPinnedBoundary: 'forbid'
    })
    expect(pToN.allowed).toBe(false)
    expect(pToN.crossedBoundary).toBe(true)

    // Same-zone reorders remain allowed.
    expect(
      computeIntraGroupDropPlan({
        tabs: sampleTabs,
        fromIndex: 2,
        toIndex: 3,
        crossPinnedBoundary: 'forbid'
      })
    ).toEqual({ allowed: true, targetIndex: 3, nextPinned: false, crossedBoundary: false })

    expect(
      computeIntraGroupDropPlan({
        tabs: sampleTabs,
        fromIndex: 0,
        toIndex: 1,
        crossPinnedBoundary: 'forbid'
      })
    ).toEqual({ allowed: true, targetIndex: 1, nextPinned: true, crossedBoundary: false })
  })

  it('auto-pins and auto-unpins when crossPinnedBoundary is auto-pin', () => {
    const nToP = computeIntraGroupDropPlan({
      tabs: sampleTabs,
      fromIndex: 2,
      toIndex: 1,
      crossPinnedBoundary: 'auto-pin'
    })
    expect(nToP).toEqual({
      allowed: true,
      targetIndex: 1,
      nextPinned: true,
      crossedBoundary: true
    })

    const pToN = computeIntraGroupDropPlan({
      tabs: sampleTabs,
      fromIndex: 0,
      toIndex: 2,
      crossPinnedBoundary: 'auto-pin'
    })
    expect(pToN).toEqual({
      allowed: true,
      targetIndex: 2,
      nextPinned: false,
      crossedBoundary: true
    })

    // Cross-group auto-pin vs forbid.
    expect(
      computeCrossGroupDropPlan({
        targetTabs: sampleTabs,
        movingPinned: false,
        rawTargetIndex: 0,
        crossPinnedBoundary: 'forbid'
      }).allowed
    ).toBe(false)

    expect(
      computeCrossGroupDropPlan({
        targetTabs: sampleTabs,
        movingPinned: false,
        rawTargetIndex: 0,
        crossPinnedBoundary: 'auto-pin'
      })
    ).toEqual({
      allowed: true,
      targetIndex: 0,
      nextPinned: true,
      crossedBoundary: true
    })
  })

  it('computes accurate external drop target indices in LTR, RTL, and vertical orientations', () => {
    const horizontalRects = [makeRect(0, 0, 100, 36), makeRect(100, 0, 100, 36)]
    expect(
      computeExternalDropIndex({
        tabRects: horizontalRects,
        clientX: 20,
        clientY: 18,
        orientation: 'horizontal',
        isRtl: false
      })
    ).toBe(0)
    expect(
      computeExternalDropIndex({
        tabRects: horizontalRects,
        clientX: 80,
        clientY: 18,
        orientation: 'horizontal',
        isRtl: false
      })
    ).toBe(1)
    expect(
      computeExternalDropIndex({
        tabRects: horizontalRects,
        clientX: 190,
        clientY: 18,
        orientation: 'horizontal',
        isRtl: false
      })
    ).toBe(2)

    // RTL reverses midpoint comparison (first tab on right).
    const rtlRects = [makeRect(100, 0, 100, 36), makeRect(0, 0, 100, 36)]
    expect(
      computeExternalDropIndex({
        tabRects: rtlRects,
        clientX: 180,
        clientY: 18,
        orientation: 'horizontal',
        isRtl: true
      })
    ).toBe(0)
    expect(
      computeExternalDropIndex({
        tabRects: rtlRects,
        clientX: 10,
        clientY: 18,
        orientation: 'horizontal',
        isRtl: true
      })
    ).toBe(2)

    // Vertical orientation compares Y midpoints.
    const verticalRects = [makeRect(0, 0, 200, 32), makeRect(0, 32, 200, 32)]
    expect(
      computeExternalDropIndex({
        tabRects: verticalRects,
        clientX: 50,
        clientY: 40,
        orientation: 'vertical',
        isRtl: false
      })
    ).toBe(1)
  })
})

describe('SortableTabBar integration', () => {
  it('preserves WAI-ARIA tab semantics, renders hover previews via PortalAdapter, and handles external drops with DropIndicator', () => {
    const controller = createTabController({
      initialTabs: [
        { id: 't1', title: 'First' },
        { id: 't2', title: 'Second' }
      ],
      initialActiveId: 't1'
    })
    const onExternalDrop = vi.fn()

    const { container } = render(
      <KumiProvider>
        <TabGroup.Root controller={controller}>
          <SortableTabBar
            dndGroupId="main-bar"
            onExternalDrop={onExternalDrop}
            renderHoverPreview={(tab) => <span data-testid="dnd-preview">Card: {tab.title}</span>}
          />
          <TabGroup.Viewport renderContent={(tab) => <div>{tab.title}</div>} />
        </TabGroup.Root>
      </KumiProvider>
    )

    // WAI-ARIA tab role and roving tabIndex must not be clobbered by dnd-kit attributes.
    const tab1 = screen.getByRole('tab', { name: 'First' })
    const tab2 = screen.getByRole('tab', { name: 'Second' })
    expect(tab1.tabIndex).toBe(0)
    expect(tab2.tabIndex).toBe(-1)

    // Hover preview still renders inside scoped KumiProvider portal host.
    fireEvent.mouseEnter(tab1)
    const previewCard = screen.getByTestId('dnd-preview')
    expect(container.querySelector('[data-kumi-portal-host]')?.contains(previewCard)).toBe(true)
    fireEvent.mouseLeave(tab1)

    // Mock tab rects and simulate external dragOver -> DropIndicator -> drop.
    vi.spyOn(tab1, 'getBoundingClientRect').mockReturnValue(makeRect(0, 0, 100, 36))
    vi.spyOn(tab2, 'getBoundingClientRect').mockReturnValue(makeRect(100, 0, 100, 36))

    const tablist = screen.getByRole('tablist')
    const dataTransfer = {
      files: [],
      types: ['text/plain'],
      getData: () => 'external-file.ts'
    } as unknown as DataTransfer // Why: jsdom DragEvent dataTransfer stub for external drop testing.

    const makeDragEvent = (type: string, clientX: number, clientY: number): MouseEvent => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY })
      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
      return event
    }

    fireEvent(tablist, makeDragEvent('dragover', 110, 16))
    expect(container.querySelector('[data-slot="drop-indicator"]')).not.toBeNull()

    fireEvent(tablist, makeDragEvent('drop', 110, 16))
    expect(onExternalDrop).toHaveBeenCalledTimes(1)
    expect(onExternalDrop).toHaveBeenCalledWith(dataTransfer, 1)
    expect(container.querySelector('[data-slot="drop-indicator"]')).toBeNull()

    // DragLeave hides DropIndicator cleanly.
    fireEvent(tablist, makeDragEvent('dragover', 10, 16))
    expect(container.querySelector('[data-slot="drop-indicator"]')).not.toBeNull()
    fireEvent.dragLeave(tablist, { relatedTarget: document.body })
    expect(container.querySelector('[data-slot="drop-indicator"]')).toBeNull()
  })

  it('invokes onTearOut with TabPointerPayload when dragging a tab outside the tab bar', () => {
    const originalPointerEvent = globalThis.PointerEvent
    class JsdomPointerEvent extends MouseEvent {
      readonly isPrimary: boolean
      readonly pointerId: number
      constructor(type: string, init?: PointerEventInit) {
        super(type, init)
        this.isPrimary = init?.isPrimary ?? true
        this.pointerId = init?.pointerId ?? 1
      }
    }
    // Why: jsdom lacks global PointerEvent needed by @dnd-kit PointerSensor.
    globalThis.PointerEvent = JsdomPointerEvent as unknown as typeof PointerEvent

    try {
      const controller = createTabController({
        initialTabs: [
          { id: 't1', title: 'Tearable' },
          { id: 't2', title: 'Stay' }
        ],
        initialActiveId: 't1'
      })
      const onTearOut = vi.fn()

      render(
        <TabGroup.Root controller={controller}>
          <SortableTabBar dndGroupId="tear-group" onTearOut={onTearOut} />
        </TabGroup.Root>
      )

      const tablist = screen.getByRole('tablist')
      const tab1 = screen.getByRole('tab', { name: 'Tearable' })
      vi.spyOn(tablist, 'getBoundingClientRect').mockReturnValue(makeRect(0, 0, 300, 36))
      vi.spyOn(tab1, 'getBoundingClientRect').mockReturnValue(makeRect(0, 0, 120, 36))

      // Trigger PointerSensor (distance > 6px) and release well outside the bar's bottom edge.
      fireEvent(
        tab1,
        new JsdomPointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          isPrimary: true,
          clientX: 40,
          clientY: 18
        })
      )
      fireEvent(
        document,
        new JsdomPointerEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          clientX: 40,
          clientY: 140
        })
      )
      fireEvent(
        document,
        new JsdomPointerEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          clientX: 40,
          clientY: 140
        })
      )

      expect(onTearOut).toHaveBeenCalledTimes(1)
      const firstCall = onTearOut.mock.calls[0]
      expect(firstCall?.[0]?.id).toBe('t1')
      expect(firstCall?.[1]?.clientX).toBe(40)
      expect(firstCall?.[1]?.clientY).toBe(140)
    } finally {
      globalThis.PointerEvent = originalPointerEvent
    }
  })

  it('supports TabGroupDndProvider across multiple groups and atomic controller detach/attach/moveWithPin', () => {
    const ctrlA = createTabController({
      initialTabs: [
        { id: 'p1', title: 'Pinned A', pinned: true },
        { id: 'a1', title: 'Normal A1' }
      ]
    })
    const ctrlB = createTabController({
      initialTabs: [{ id: 'b1', title: 'Normal B1' }]
    })

    render(
      <TabGroupDndProvider>
        <TabGroup.Root controller={ctrlA}>
          <SortableTabBar dndGroupId="group-a" crossPinnedBoundary="auto-pin" />
        </TabGroup.Root>
        <TabGroup.Root controller={ctrlB}>
          <SortableTabBar dndGroupId="group-b" crossPinnedBoundary="forbid" />
        </TabGroup.Root>
      </TabGroupDndProvider>
    )

    expect(screen.getByRole('tab', { name: 'Pinned A' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Normal B1' })).toBeTruthy()

    // Verify controller internal moveWithPin & cross-group detach/attach invariants directly.
    const internalsA = getTabControllerInternals(ctrlA)
    const internalsB = getTabControllerInternals(ctrlB)
    expect(internalsA).toBeDefined()
    expect(internalsB).toBeDefined()

    internalsA?.moveWithPin(1, 0, true)
    expect(ctrlA.getSnapshot().tabs.map((t) => `${t.id}:${t.pinned}`)).toEqual([
      'a1:true',
      'p1:true'
    ])

    const detached = internalsA?.detachTab('a1')
    expect(detached?.id).toBe('a1')
    expect(ctrlA.getSnapshot().tabs.map((t) => t.id)).toEqual(['p1'])

    if (detached) {
      internalsB?.attachTab(detached, 1, { pinned: false })
    }
    expect(ctrlB.getSnapshot().tabs.map((t) => `${t.id}:${t.pinned}`)).toEqual([
      'b1:false',
      'a1:false'
    ])
  })

  it('reaches KeyboardSensor via Space without arrow-key hijacking (P0-4) and never tears out on stray pointermove during keyboard drag (P1-12)', async () => {
    const controller = createTabController({
      initialTabs: [
        { id: 't1', title: 'First' },
        { id: 't2', title: 'Second' },
        { id: 't3', title: 'Third' }
      ],
      initialActiveId: 't1'
    })
    const onTearOut = vi.fn()

    const { container } = render(
      <TabGroup.Root controller={controller}>
        <SortableTabBar dndGroupId="kbd-group" onTearOut={onTearOut} />
      </TabGroup.Root>
    )

    const tablist = screen.getByRole('tablist')
    const tab1 = screen.getByRole('tab', { name: 'First' })
    const tab2 = screen.getByRole('tab', { name: 'Second' })
    const tab3 = screen.getByRole('tab', { name: 'Third' })
    vi.spyOn(tablist, 'getBoundingClientRect').mockReturnValue(makeRect(0, 0, 360, 36))
    vi.spyOn(tab1, 'getBoundingClientRect').mockReturnValue(makeRect(0, 0, 120, 36))
    vi.spyOn(tab2, 'getBoundingClientRect').mockReturnValue(makeRect(120, 0, 120, 36))
    vi.spyOn(tab3, 'getBoundingClientRect').mockReturnValue(makeRect(240, 0, 120, 36))

    tab1.focus()
    // Pressing Space starts KeyboardSensor drag instead of being swallowed by TabBar onKeyDown
    fireEvent.keyDown(tab1, { key: ' ', code: 'Space' })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(tab1.hasAttribute('data-dragging')).toBe(true)
    expect(
      container.querySelector('[data-slot="drag-overlay"]') ??
        document.body.querySelector('[data-slot="drag-overlay"]')
    ).not.toBeNull()

    // While keyboard drag is active, ArrowRight must NOT be hijacked by TabBar roving tab activation
    fireEvent.keyDown(tab1, { key: 'ArrowRight', code: 'ArrowRight' })
    expect(controller.getSnapshot().activeId).toBe('t1')

    // Stray pointer movement far outside the tab bar during a keyboard drag must NOT trigger tear-out
    fireEvent(
      document,
      new MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX: 50, clientY: 400 })
    )

    // Ending keyboard drag with Space completes without invoking onTearOut
    fireEvent.keyDown(document, { key: ' ', code: 'Space' })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(tab1.hasAttribute('data-dragging')).toBe(false)
    expect(onTearOut).not.toHaveBeenCalled()
  })
})
