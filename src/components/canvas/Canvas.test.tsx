// Unit and interaction tests for Canvas freeform spatial board inside @jeryfan/kumi/canvas.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  Canvas,
  type CanvasEdge,
  type CanvasItem,
  type CanvasSelectionActionsContext
} from './index.js'
import {
  canRedoCanvasHistory,
  canUndoCanvasHistory,
  computeAlignmentSnap,
  computeCanvasFitViewport,
  createCanvasHistory,
  getItemsInsideFrame,
  isSafeCanvasUrl,
  pushCanvasHistory,
  redoCanvasHistory,
  resizeRectByHandle,
  sanitizeCanvasUrl,
  undoCanvasHistory
} from './utils.js'
import { rectsIntersect } from './viewport.js'

afterEach(cleanup)

const SAFE_RASTER_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAIAAADbtmxLAAAATklEQVR42mPQtvIiCXkXdpGEnm5OIgkxjDpo1EGjDhp10KiDRh006qBRB406aNRBQ8xBXz6+pgq6llNFFTTqoFEHjTpo1EGjDhp1EIkIANeWCNd2H0SoAAAAAElFTkSuQmCC'

const SAMPLE_ITEMS: readonly CanvasItem[] = [
  {
    id: 'frame-1',
    kind: 'frame',
    x: 40,
    y: 40,
    width: 480,
    height: 320,
    title: 'Discovery Cluster',
    color: 'stone',
    zIndex: 0
  },
  {
    id: 'sticky-1',
    kind: 'sticky',
    x: 80,
    y: 110,
    width: 180,
    height: 150,
    title: 'Key Finding',
    content: 'Users group cards spatially before prompting AI.',
    color: 'amber',
    zIndex: 1
  },
  {
    id: 'note-1',
    kind: 'note',
    x: 290,
    y: 110,
    width: 200,
    height: 170,
    title: 'Research Brief',
    content: '## Goals\n- [x] Map visual clusters\n- **Export** structured `markdown`',
    tags: ['ux', 'ai'],
    zIndex: 2
  },
  {
    id: 'img-1',
    kind: 'image',
    x: 580,
    y: 60,
    width: 220,
    height: 180,
    title: 'Palette Study',
    imageUrl: SAFE_RASTER_PNG,
    imageAlt: 'Studio color swatch',
    zIndex: 3
  },
  {
    id: 'link-1',
    kind: 'link',
    x: 580,
    y: 270,
    width: 220,
    height: 130,
    title: 'Spatial Interfaces Spec',
    content: 'Reference architecture for infinite boards.',
    href: 'https://example.com/spec',
    domain: 'example.com',
    tags: ['spec'],
    zIndex: 4
  },
  {
    id: 'custom-1',
    kind: 'custom',
    x: 840,
    y: 80,
    width: 180,
    height: 120,
    title: 'Custom Widget',
    data: { metric: '94%' },
    zIndex: 5
  }
]

const SAMPLE_EDGES: readonly CanvasEdge[] = [
  {
    id: 'edge-1',
    source: 'sticky-1',
    target: 'note-1',
    label: 'informs'
  }
]

function mockViewportRect(viewport: Element, width = 1000, height = 700): void {
  Object.defineProperty(viewport, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      x: 0,
      y: 0,
      toJSON: () => ({})
    })
  })
}

describe('freeCanvasUtils pure helpers', () => {
  it('validates safe URLs and strictly blocks javascript: and data:image/svg+xml', () => {
    expect(isSafeCanvasUrl('https://example.com/path')).toBe(true)
    expect(isSafeCanvasUrl('http://localhost:3000/img.png')).toBe(true)
    expect(isSafeCanvasUrl('/assets/preview.png')).toBe(true)
    expect(isSafeCanvasUrl('./local.png')).toBe(true)
    expect(isSafeCanvasUrl('../parent.webp')).toBe(true)
    expect(isSafeCanvasUrl(SAFE_RASTER_PNG)).toBe(true)
    expect(isSafeCanvasUrl('data:image/jpeg;base64,/9j/4AAQ')).toBe(true)
    expect(isSafeCanvasUrl('data:image/webp;base64,UklGR')).toBe(true)
    expect(isSafeCanvasUrl('data:image/gif;base64,R0lGOD')).toBe(true)

    expect(isSafeCanvasUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeCanvasUrl('  JAVASCRIPT:alert(1)')).toBe(false)
    expect(isSafeCanvasUrl('java\tscript:alert(1)')).toBe(false)
    expect(isSafeCanvasUrl('data:image/svg+xml;base64,PHN2Zy8+')).toBe(false)
    expect(isSafeCanvasUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBe(false)
    expect(isSafeCanvasUrl('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isSafeCanvasUrl('//evil.example/script.js')).toBe(false)
    expect(isSafeCanvasUrl('/\\evil.com/payload.png')).toBe(false)
    expect(isSafeCanvasUrl('\\/evil.com/payload.png')).toBe(false)
    expect(isSafeCanvasUrl('./nested\\path.png')).toBe(false)
    expect(isSafeCanvasUrl('https://evil.com\\redirect')).toBe(false)
    expect(isSafeCanvasUrl('')).toBe(false)
    expect(isSafeCanvasUrl(undefined)).toBe(false)

    expect(sanitizeCanvasUrl('  https://example.com/clean.png  ')).toBe(
      'https://example.com/clean.png'
    )
    expect(sanitizeCanvasUrl('  /assets/logo.png  ')).toBe('/assets/logo.png')
    expect(sanitizeCanvasUrl('/\\evil.com')).toBeUndefined()
  })

  it('blocks backslash-bypass URLs and renders trimmed URLs in Canvas link and image cards', () => {
    const items: readonly CanvasItem[] = [
      {
        id: 'bad-img',
        kind: 'image',
        x: 0,
        y: 0,
        width: 200,
        height: 150,
        imageUrl: '/\\evil.com/steal.png'
      },
      {
        id: 'good-link',
        kind: 'link',
        x: 240,
        y: 0,
        width: 200,
        height: 120,
        href: '  https://example.com/docs  '
      }
    ]
    const { container } = render(<Canvas defaultItems={items} />)
    expect(container.querySelector('[data-item-id="bad-img"] img')).toBeNull()
    expect(container.querySelector('[data-item-id="bad-img"] [data-unsafe-url]')).not.toBeNull()
    const linkEl = container.querySelector('[data-item-id="good-link"] a')
    expect(linkEl?.getAttribute('href')).toBe('https://example.com/docs')
  })

  it('resizes rectangles across all 8 directions with minWidth/minHeight clamping', () => {
    const base = { x: 100, y: 100, width: 200, height: 140 }

    expect(resizeRectByHandle(base, 'e', 40, 0)).toEqual({
      x: 100,
      y: 100,
      width: 240,
      height: 140
    })
    expect(resizeRectByHandle(base, 's', 0, 50)).toEqual({
      x: 100,
      y: 100,
      width: 200,
      height: 190
    })
    expect(resizeRectByHandle(base, 'se', 30, 20)).toEqual({
      x: 100,
      y: 100,
      width: 230,
      height: 160
    })
    expect(resizeRectByHandle(base, 'w', -30, 0)).toEqual({
      x: 70,
      y: 100,
      width: 230,
      height: 140
    })
    expect(resizeRectByHandle(base, 'n', 0, -25)).toEqual({
      x: 100,
      y: 75,
      width: 200,
      height: 165
    })
    expect(resizeRectByHandle(base, 'nw', 20, 15)).toEqual({
      x: 120,
      y: 115,
      width: 180,
      height: 125
    })
    expect(resizeRectByHandle(base, 'ne', 25, -20)).toEqual({
      x: 100,
      y: 80,
      width: 225,
      height: 160
    })
    expect(resizeRectByHandle(base, 'sw', -15, 35)).toEqual({
      x: 85,
      y: 100,
      width: 215,
      height: 175
    })

    // Clamping west/north keeps right/bottom edges pinned at x+width=300 and y+height=240.
    expect(resizeRectByHandle(base, 'nw', 250, 250, { minWidth: 120, minHeight: 80 })).toEqual({
      x: 180,
      y: 160,
      width: 120,
      height: 80
    })
  })

  it('computes magnetic 6px alignment snap and emits vertical & horizontal guide segments', () => {
    const moving = { x: 104, y: 196, width: 160, height: 100 }
    const siblings = [
      { x: 100, y: 40, width: 160, height: 80 }, // left aligns at x=100 (diff -4)
      { x: 340, y: 200, width: 140, height: 100 } // top aligns at y=200 (diff +4)
    ]

    const snapped = computeAlignmentSnap(moving, siblings, 6)
    expect(snapped.x).toBe(100)
    expect(snapped.y).toBe(200)
    expect(snapped.dx).toBe(-4)
    expect(snapped.dy).toBe(4)
    expect(snapped.guides.some((g) => g.orientation === 'vertical' && g.position === 100)).toBe(
      true
    )
    expect(snapped.guides.some((g) => g.orientation === 'horizontal' && g.position === 200)).toBe(
      true
    )

    // Outside 6px threshold should not snap.
    const far = computeAlignmentSnap({ x: 112, y: 220, width: 160, height: 100 }, siblings, 6)
    expect(far.dx).toBe(0)
    expect(far.dy).toBe(0)
    expect(far.guides).toHaveLength(0)
  })

  it('detects frame containment, rect intersection, fit viewport, and history undo/redo', () => {
    const frame = SAMPLE_ITEMS[0]
    expect(frame).toBeDefined()
    if (!frame) return

    const inside = getItemsInsideFrame(frame, SAMPLE_ITEMS)
    expect(inside.map((item) => item.id)).toEqual(['sticky-1', 'note-1'])

    expect(
      rectsIntersect({ x: 0, y: 0, width: 50, height: 50 }, { x: 40, y: 40, width: 50, height: 50 })
    ).toBe(true)
    expect(
      rectsIntersect({ x: 0, y: 0, width: 50, height: 50 }, { x: 60, y: 60, width: 50, height: 50 })
    ).toBe(false)

    const fit = computeCanvasFitViewport(SAMPLE_ITEMS, { width: 1000, height: 600 })
    expect(fit.zoom).toBeGreaterThan(0.2)
    expect(fit.zoom).toBeLessThanOrEqual(1.15)

    const h0 = createCanvasHistory({ items: SAMPLE_ITEMS.slice(0, 1), edges: [] })
    expect(canUndoCanvasHistory(h0)).toBe(false)
    expect(canRedoCanvasHistory(h0)).toBe(false)

    const h1 = pushCanvasHistory(h0, { items: SAMPLE_ITEMS.slice(0, 2), edges: SAMPLE_EDGES })
    expect(canUndoCanvasHistory(h1)).toBe(true)
    expect(h1.present.items).toHaveLength(2)

    const hUndo = undoCanvasHistory(h1)
    expect(hUndo.present.items).toHaveLength(1)
    expect(canRedoCanvasHistory(hUndo)).toBe(true)

    const hRedo = redoCanvasHistory(hUndo)
    expect(hRedo.present.items).toHaveLength(2)
    expect(hRedo.present.edges).toHaveLength(1)
  })
})

describe('<Canvas />', () => {
  it('renders standalone without KumiProvider with all card kinds, safe image/link, edges, and dock', () => {
    const { container } = render(
      <Canvas
        defaultItems={SAMPLE_ITEMS}
        defaultEdges={SAMPLE_EDGES}
        renderItem={(item) =>
          item.kind === 'custom' ? (
            <div data-testid="custom-card">{String(item.data?.metric)}</div>
          ) : undefined
        }
      />
    )

    const root = container.querySelector('[data-slot="root"]')
    expect(root).not.toBeNull()
    expect(root?.hasAttribute('data-kumi-scope')).toBe(true)
    expect(screen.getByText('Discovery Cluster')).toBeTruthy()
    expect(screen.getByText('Key Finding')).toBeTruthy()
    expect(screen.getByText('Research Brief')).toBeTruthy()
    expect(screen.getByText('#ux')).toBeTruthy()
    expect(screen.getByText('Palette Study')).toBeTruthy()
    expect(screen.getByText('Spatial Interfaces Spec')).toBeTruthy()
    expect(screen.getByTestId('custom-card').textContent).toBe('94%')

    const img = container.querySelector('img')
    expect(img?.getAttribute('src')).toBe(SAFE_RASTER_PNG)

    const link = screen.getByRole('link', { name: 'Open link' })
    expect(link.getAttribute('href')).toBe('https://example.com/spec')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')

    expect(container.querySelectorAll('[data-slot="edge"]')).toHaveLength(1)
    expect(screen.getByText('informs')).toBeTruthy()
    expect(container.querySelector('[data-slot="dock"]')).not.toBeNull()
  })

  it('adds sticky, note, and frame cards from the bottom studio dock', () => {
    const onItemsChange = vi.fn()
    const { container } = render(<Canvas defaultItems={[]} onItemsChange={onItemsChange} />)

    fireEvent.click(screen.getByRole('button', { name: 'Add sticky note (S)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add note card (N)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add frame (F)' }))

    expect(container.querySelectorAll('[data-kind="sticky"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-kind="note"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-kind="frame"]')).toHaveLength(1)
    expect(onItemsChange).toHaveBeenCalledTimes(3)
  })

  it('supports 8-direction pointer resizing on a single-selected unlocked card with zoom compensation', () => {
    const onItemsChange = vi.fn()
    const { container } = render(
      <Canvas
        defaultItems={[SAMPLE_ITEMS[1] as CanvasItem]} // Why: fixture array has known sticky item at index 1.
        defaultSelectedIds={['sticky-1']}
        defaultViewport={{ x: 0, y: 0, zoom: 2 }}
        onItemsChange={onItemsChange}
      />
    )

    const handles = container.querySelectorAll('[data-slot="resizeHandle"]')
    expect(handles).toHaveLength(8)

    const seHandle = screen.getByRole('button', { name: 'Resize se' })
    fireEvent.pointerDown(seHandle, { button: 0, clientX: 200, clientY: 200 })
    // At zoom=2, screen delta (80, 40) corresponds to world delta (40, 20).
    fireEvent.pointerMove(window, { clientX: 280, clientY: 240 })
    fireEvent.pointerUp(window, { clientX: 280, clientY: 240 })

    const lastCall = onItemsChange.mock.calls.at(-1)?.[0] as readonly CanvasItem[] // Why: mock call args are typed as unknown[] by vitest.
    expect(lastCall[0]?.width).toBe(220)
    expect(lastCall[0]?.height).toBe(170)
  })

  it('translates contained items when dragging a Frame while leaving outside cards fixed', () => {
    const onItemsChange = vi.fn()
    const { container } = render(
      <Canvas defaultItems={SAMPLE_ITEMS} snapToGuides={false} onItemsChange={onItemsChange} />
    )

    const frameEl = container.querySelector('[data-item-id="frame-1"]')
    expect(frameEl).not.toBeNull()
    if (!frameEl) return

    fireEvent.pointerDown(frameEl, { button: 0, clientX: 60, clientY: 60 })
    fireEvent.pointerMove(window, { clientX: 110, clientY: 95 })
    fireEvent.pointerUp(window, { clientX: 110, clientY: 95 })

    const updated = onItemsChange.mock.calls.at(-1)?.[0] as readonly CanvasItem[] // Why: mock call args are typed as unknown[] by vitest.
    const movedFrame = updated.find((i) => i.id === 'frame-1')
    const movedSticky = updated.find((i) => i.id === 'sticky-1')
    const movedNote = updated.find((i) => i.id === 'note-1')
    const untouchedImg = updated.find((i) => i.id === 'img-1')

    expect(movedFrame?.x).toBe(90)
    expect(movedFrame?.y).toBe(75)
    expect(movedSticky?.x).toBe(130)
    expect(movedSticky?.y).toBe(145)
    expect(movedNote?.x).toBe(340)
    expect(movedNote?.y).toBe(145)
    expect(untouchedImg?.x).toBe(580)
    expect(untouchedImg?.y).toBe(60)
  })

  it('supports marquee lasso multi-select and moves the entire selected group together', () => {
    const onItemsChange = vi.fn()
    const onSelectedIdsChange = vi.fn()
    const twoStickies: readonly CanvasItem[] = [
      {
        id: 's1',
        kind: 'sticky',
        x: 50,
        y: 50,
        width: 120,
        height: 100,
        title: 'One',
        color: 'amber'
      },
      {
        id: 's2',
        kind: 'sticky',
        x: 220,
        y: 60,
        width: 120,
        height: 100,
        title: 'Two',
        color: 'sky'
      },
      {
        id: 's3',
        kind: 'sticky',
        x: 600,
        y: 400,
        width: 120,
        height: 100,
        title: 'Far',
        color: 'rose'
      }
    ]

    const { container } = render(
      <Canvas
        defaultItems={twoStickies}
        snapToGuides={false}
        onItemsChange={onItemsChange}
        onSelectedIdsChange={onSelectedIdsChange}
      />
    )

    const viewport = container.querySelector('[data-slot="viewport"]')
    expect(viewport).not.toBeNull()
    if (!viewport) return
    mockViewportRect(viewport)

    // Lasso over s1 and s2 (0,0 -> 360,200).
    fireEvent.pointerDown(viewport, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(window, { clientX: 360, clientY: 200 })
    expect(container.querySelector('[data-slot="marquee"]')).not.toBeNull()
    fireEvent.pointerUp(window, { clientX: 360, clientY: 200 })

    expect(onSelectedIdsChange).toHaveBeenLastCalledWith(['s1', 's2'])
    expect(screen.getByText('2 selected')).toBeTruthy()

    // Drag s1 by (+40, +30) — both s1 and s2 move together.
    const s1El = container.querySelector('[data-item-id="s1"]')
    expect(s1El).not.toBeNull()
    if (!s1El) return

    fireEvent.pointerDown(s1El, { button: 0, clientX: 80, clientY: 80 })
    fireEvent.pointerMove(window, { clientX: 120, clientY: 110 })
    fireEvent.pointerUp(window, { clientX: 120, clientY: 110 })

    const updated = onItemsChange.mock.calls.at(-1)?.[0] as readonly CanvasItem[] // Why: mock call args are typed as unknown[] by vitest.
    expect(updated.find((i) => i.id === 's1')).toMatchObject({ x: 90, y: 80 })
    expect(updated.find((i) => i.id === 's2')).toMatchObject({ x: 260, y: 90 })
    expect(updated.find((i) => i.id === 's3')).toMatchObject({ x: 600, y: 400 })
  })

  it('connects two cards via anchor drag and deletes an edge on click + delete button', () => {
    const onEdgesChange = vi.fn()
    const pair: readonly CanvasItem[] = [
      {
        id: 'a',
        kind: 'sticky',
        x: 40,
        y: 80,
        width: 160,
        height: 120,
        title: 'Alpha',
        color: 'amber'
      },
      { id: 'b', kind: 'note', x: 320, y: 80, width: 180, height: 120, title: 'Beta' }
    ]

    const { container } = render(
      <Canvas defaultItems={pair} defaultEdges={[]} onEdgesChange={onEdgesChange} />
    )
    const viewport = container.querySelector('[data-slot="viewport"]')
    expect(viewport).not.toBeNull()
    if (!viewport) return
    mockViewportRect(viewport)

    const rightAnchor = container.querySelector('[data-item-id="a"] [data-side="right"]')
    expect(rightAnchor).not.toBeNull()
    if (!rightAnchor) return

    fireEvent.pointerDown(rightAnchor, { button: 0, clientX: 200, clientY: 140 })
    // Move onto card 'b' (x: 320..500, y: 80..200).
    fireEvent.pointerMove(window, { clientX: 380, clientY: 140 })
    expect(container.querySelector('[data-item-id="b"]')?.hasAttribute('data-wire-target')).toBe(
      true
    )
    fireEvent.pointerUp(window, { clientX: 380, clientY: 140 })

    expect(container.querySelectorAll('[data-slot="edge"]')).toHaveLength(1)
    expect(onEdgesChange).toHaveBeenCalledTimes(1)

    // Select the created edge and delete it via its midpoint delete button.
    const hitPath = container.querySelector('.kumi-free-canvas-edge-hit')
    expect(hitPath).not.toBeNull()
    if (!hitPath) return
    fireEvent.pointerDown(hitPath, { button: 0 })

    const deleteEdgeBtn = screen.getByRole('button', { name: 'Delete connection' })
    fireEvent.click(deleteEdgeBtn)
    expect(container.querySelectorAll('[data-slot="edge"]')).toHaveLength(0)
  })

  it('supports double-click inline editing and guards Delete/Backspace while typing', () => {
    const onItemsChange = vi.fn()
    const { container } = render(
      <Canvas
        defaultItems={[
          {
            id: 's1',
            kind: 'sticky',
            x: 60,
            y: 60,
            width: 200,
            height: 160,
            title: 'Old Title',
            content: 'Old Body',
            color: 'sage'
          }
        ]}
        onItemsChange={onItemsChange}
      />
    )

    const card = container.querySelector('[data-item-id="s1"]')
    expect(card).not.toBeNull()
    if (!card) return

    fireEvent.doubleClick(card)
    const titleInput = screen.getByPlaceholderText('Title...')
    const contentArea = screen.getByPlaceholderText('Double-click to write...')

    // Pressing Backspace/Delete inside inputs must NOT delete the card.
    fireEvent.keyDown(titleInput, { key: 'Backspace' })
    fireEvent.keyDown(contentArea, { key: 'Delete' })
    expect(container.querySelector('[data-item-id="s1"]')).not.toBeNull()

    fireEvent.change(titleInput, { target: { value: 'Updated Title' } })
    fireEvent.change(contentArea, { target: { value: 'Fresh insight content' } })
    fireEvent.keyDown(contentArea, { key: 'Escape' })

    expect(screen.getByText('Updated Title')).toBeTruthy()
    expect(screen.getByText('Fresh insight content')).toBeTruthy()
    expect(onItemsChange).toHaveBeenCalled()
  })

  it('supports undo and redo via dock buttons and keyboard shortcuts', () => {
    const { container } = render(<Canvas defaultItems={[]} />)
    const root = container.querySelector('[data-slot="root"]')
    expect(root).not.toBeNull()
    if (!root) return

    fireEvent.click(screen.getByRole('button', { name: 'Add sticky note (S)' }))
    expect(container.querySelectorAll('[data-slot="item"]')).toHaveLength(1)

    fireEvent.keyDown(root, { key: 'z', ctrlKey: true })
    expect(container.querySelectorAll('[data-slot="item"]')).toHaveLength(0)

    fireEvent.keyDown(root, { key: 'z', ctrlKey: true, shiftKey: true })
    expect(container.querySelectorAll('[data-slot="item"]')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(container.querySelectorAll('[data-slot="item"]')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(container.querySelectorAll('[data-slot="item"]')).toHaveLength(1)
  })

  it('provides floating selection bar actions: color change, group into frame, z-order, duplicate, and delete', () => {
    const items: readonly CanvasItem[] = [
      {
        id: 's1',
        kind: 'sticky',
        x: 50,
        y: 60,
        width: 160,
        height: 140,
        title: 'One',
        color: 'amber',
        zIndex: 1
      },
      {
        id: 's2',
        kind: 'sticky',
        x: 260,
        y: 60,
        width: 160,
        height: 140,
        title: 'Two',
        color: 'sky',
        zIndex: 2
      }
    ]
    const { container } = render(<Canvas defaultItems={items} defaultSelectedIds={['s1', 's2']} />)

    // Change sticky color to violet.
    fireEvent.click(screen.getByRole('button', { name: 'Set color violet' }))
    expect(container.querySelector('[data-item-id="s1"]')?.getAttribute('data-color')).toBe(
      'violet'
    )
    expect(container.querySelector('[data-item-id="s2"]')?.getAttribute('data-color')).toBe(
      'violet'
    )

    // Group >=2 non-frame items into a new Frame.
    fireEvent.click(screen.getByRole('button', { name: 'Group into frame' }))
    expect(container.querySelectorAll('[data-slot="frame"]')).toHaveLength(1)

    // Duplicate selected frame.
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }))
    expect(container.querySelectorAll('[data-slot="frame"]')).toHaveLength(2)

    // Delete duplicated frame.
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(container.querySelectorAll('[data-slot="frame"]')).toHaveLength(1)
  })

  it('renders custom selection bar actions with selectedItems, selectedEdges, items, edges, and clearSelection', () => {
    const onExport = vi.fn<(ctx: CanvasSelectionActionsContext) => void>()
    const { container } = render(
      <Canvas
        defaultItems={SAMPLE_ITEMS}
        defaultEdges={SAMPLE_EDGES}
        defaultSelectedIds={['sticky-1', 'note-1']}
        renderSelectionActions={(ctx) => (
          <>
            <button type="button" onClick={() => onExport(ctx)}>
              Export cluster
            </button>
            <button type="button" onClick={ctx.clearSelection}>
              Clear selection
            </button>
          </>
        )}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Export cluster' }))
    expect(onExport).toHaveBeenCalledTimes(1)
    const ctx = onExport.mock.calls[0]?.[0]
    expect(ctx?.selectedItems.map((item) => item.id)).toEqual(['sticky-1', 'note-1'])
    expect(ctx?.selectedEdges).toHaveLength(1)
    expect(ctx?.selectedEdges[0]?.id).toBe('edge-1')
    expect(ctx?.items).toHaveLength(SAMPLE_ITEMS.length)
    expect(ctx?.edges).toHaveLength(SAMPLE_EDGES.length)

    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(container.querySelector('[data-slot="selectionBar"]')).toBeNull()
  })

  it('blocks javascript: and data:image/svg+xml URLs on Image and Link cards without rendering unsafe DOM attributes', () => {
    const unsafeItems: readonly CanvasItem[] = [
      {
        id: 'bad-img-svg',
        kind: 'image',
        x: 20,
        y: 20,
        width: 200,
        height: 160,
        title: 'Malicious SVG',
        imageUrl: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSkvPg=='
      },
      {
        id: 'bad-img-js',
        kind: 'image',
        x: 250,
        y: 20,
        width: 200,
        height: 160,
        title: 'Malicious JS Image',
        imageUrl: 'javascript:alert(1)'
      },
      {
        id: 'bad-link',
        kind: 'link',
        x: 480,
        y: 20,
        width: 220,
        height: 140,
        title: 'Malicious Link',
        href: 'javascript:alert(document.cookie)'
      }
    ]

    const { container } = render(<Canvas defaultItems={unsafeItems} />)

    expect(container.querySelectorAll('img')).toHaveLength(0)
    expect(container.querySelectorAll('a')).toHaveLength(0)
    expect(container.querySelectorAll('[data-unsafe-url]')).toHaveLength(3)
    expect(screen.getAllByText('Blocked unsafe URL').length).toBeGreaterThanOrEqual(2)
  })

  it('supports unstyled mode, strong-typed classNames, custom labels, ref forwarding, and rest props', () => {
    const refObj: { current: HTMLDivElement | null } = { current: null }
    const { container } = render(
      <Canvas
        ref={refObj}
        data-testid="custom-board"
        defaultItems={SAMPLE_ITEMS.slice(0, 2)}
        unstyled
        classNames={{
          root: 'my-board-root',
          item: 'my-board-item',
          dock: 'my-board-dock'
        }}
        labels={{
          boardRegion: 'Moodboard Canvas',
          addSticky: 'New Post-it'
        }}
      />
    )

    expect(refObj.current).toBeInstanceOf(HTMLDivElement)
    expect(refObj.current?.getAttribute('data-testid')).toBe('custom-board')
    expect(refObj.current?.hasAttribute('data-kumi-scope')).toBe(false)
    expect(refObj.current?.classList.contains('kumi-free-canvas')).toBe(false)
    expect(refObj.current?.classList.contains('my-board-root')).toBe(true)
    expect(container.querySelectorAll('.my-board-item')).toHaveLength(2)
    expect(container.querySelector('.my-board-dock')).not.toBeNull()
    expect(screen.getByRole('region', { name: 'Moodboard Canvas' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'New Post-it' })).toBeTruthy()
  })

  it('handles pan/zoom tools (V/H, zoom buttons, fit view) and readOnly mode cleanly', () => {
    const onViewportChange = vi.fn()
    const onCustomAction = vi.fn()
    const { container } = render(
      <Canvas
        defaultItems={SAMPLE_ITEMS.slice(0, 2)}
        defaultSelectedIds={['sticky-1']}
        readOnly
        onViewportChange={onViewportChange}
        renderSelectionActions={(ctx) => (
          <button type="button" onClick={() => onCustomAction(ctx.selectedItems)}>
            Inspect selection
          </button>
        )}
      />
    )

    const root = container.querySelector('[data-slot="root"]')
    const viewport = container.querySelector('[data-slot="viewport"]')
    expect(root).not.toBeNull()
    expect(viewport).not.toBeNull()
    if (!root || !viewport) return

    // readOnly hides mutation tools but still permits renderSelectionActions and pan/zoom.
    expect(screen.queryByRole('button', { name: 'Add sticky note (S)' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Inspect selection' }))
    expect(onCustomAction).toHaveBeenCalledTimes(1)

    // Switch between Hand (H) and Select (V) tools.
    fireEvent.keyDown(root, { key: 'h' })
    expect(viewport.getAttribute('data-tool')).toBe('hand')
    fireEvent.keyDown(root, { key: 'v' })
    expect(viewport.getAttribute('data-tool')).toBe('select')

    // Zoom in and reset to 100%.
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByText('120%')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom to 100%' }))
    expect(screen.getByText('100%')).toBeTruthy()
    expect(onViewportChange).toHaveBeenCalled()
  })

  it('snaps dragged item to sibling alignment guides and suppresses snap while Alt is held', () => {
    const onItemsChange = vi.fn()
    const pair: readonly CanvasItem[] = [
      {
        id: 'anchor',
        kind: 'sticky',
        x: 100,
        y: 100,
        width: 160,
        height: 120,
        title: 'Anchor',
        color: 'amber'
      },
      {
        id: 'mover',
        kind: 'sticky',
        x: 320,
        y: 260,
        width: 160,
        height: 120,
        title: 'Mover',
        color: 'sky'
      }
    ]

    const { container } = render(
      <Canvas defaultItems={pair} snapToGuides onItemsChange={onItemsChange} />
    )
    const mover = container.querySelector('[data-item-id="mover"]')
    expect(mover).not.toBeNull()
    if (!mover) return

    // Drag mover left by -217px so raw x = 103 (within 6px of anchor x = 100) -> snaps to x = 100.
    fireEvent.pointerDown(mover, { button: 0, clientX: 350, clientY: 300 })
    fireEvent.pointerMove(window, { clientX: 133, clientY: 300 })

    expect(container.querySelector('[data-slot="guidesLayer"]')).not.toBeNull()
    expect(container.querySelectorAll('.kumi-free-canvas-guide-line').length).toBeGreaterThan(0)
    const snapped = onItemsChange.mock.calls.at(-1)?.[0] as readonly CanvasItem[] // Why: mock call args are typed as unknown[] by vitest.
    expect(snapped.find((i) => i.id === 'mover')?.x).toBe(100)

    // Holding Alt suppresses snapping so x stays at raw 103 and guide lines disappear.
    fireEvent.pointerMove(window, { clientX: 133, clientY: 300, altKey: true })
    expect(container.querySelector('[data-slot="guidesLayer"]')).toBeNull()
    const unsnapped = onItemsChange.mock.calls.at(-1)?.[0] as readonly CanvasItem[] // Why: mock call args are typed as unknown[] by vitest.
    expect(unsnapped.find((i) => i.id === 'mover')?.x).toBe(103)

    fireEvent.pointerUp(window, { clientX: 133, clientY: 300, altKey: true })
  })

  it('supports keyboard roving focus, Enter/Space select & edit, Arrow 8px/24px move, Escape, and Delete on cards and frames', () => {
    const onItemsChange = vi.fn()
    const onSelectedIdsChange = vi.fn()
    const items: readonly CanvasItem[] = [
      {
        id: 'frame-a',
        kind: 'frame',
        x: 20,
        y: 20,
        width: 300,
        height: 240,
        title: 'Sprint Frame',
        color: 'stone',
        zIndex: 0
      },
      {
        id: 'sticky-a',
        kind: 'sticky',
        x: 380,
        y: 60,
        width: 180,
        height: 140,
        title: 'Alpha Card',
        content: 'Initial note',
        color: 'amber',
        zIndex: 1
      },
      {
        id: 'note-b',
        kind: 'note',
        x: 600,
        y: 60,
        width: 200,
        height: 150,
        title: 'Beta Card',
        content: 'Second note',
        zIndex: 2
      }
    ]

    const { container } = render(
      <Canvas
        defaultItems={items}
        snapToGuides={false}
        onItemsChange={onItemsChange}
        onSelectedIdsChange={onSelectedIdsChange}
      />
    )

    const frameEl = container.querySelector<HTMLElement>('[data-item-id="frame-a"]')
    const stickyEl = container.querySelector<HTMLElement>('[data-item-id="sticky-a"]')
    const noteEl = container.querySelector<HTMLElement>('[data-item-id="note-b"]')
    expect(frameEl).not.toBeNull()
    expect(stickyEl).not.toBeNull()
    expect(noteEl).not.toBeNull()
    if (!frameEl || !stickyEl || !noteEl) return

    // Roving tabIndex puts 0 on first item when nothing is selected, -1 on others, with ARIA semantics.
    expect(frameEl.getAttribute('tabindex')).toBe('0')
    expect(stickyEl.getAttribute('tabindex')).toBe('-1')
    expect(noteEl.getAttribute('tabindex')).toBe('-1')
    expect(frameEl.getAttribute('role')).toBe('group')
    expect(frameEl.getAttribute('aria-roledescription')).toBe('canvas frame')
    expect(frameEl.getAttribute('aria-label')).toBe('Sprint Frame')
    expect(frameEl.getAttribute('aria-selected')).toBe('false')
    expect(stickyEl.getAttribute('role')).toBe('group')
    expect(stickyEl.getAttribute('aria-roledescription')).toBe('canvas card')
    expect(stickyEl.getAttribute('aria-label')).toBe('Alpha Card')

    // Roving Arrow navigation moves focus to next card when nothing is selected.
    frameEl.focus()
    fireEvent.keyDown(frameEl, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(stickyEl)
    expect(stickyEl.getAttribute('tabindex')).toBe('0')
    expect(frameEl.getAttribute('tabindex')).toBe('-1')

    // First Enter selects the focused card; Space also works on unselected cards.
    fireEvent.keyDown(stickyEl, { key: 'Enter' })
    expect(onSelectedIdsChange).toHaveBeenLastCalledWith(['sticky-a'])
    expect(stickyEl.getAttribute('aria-selected')).toBe('true')

    // ArrowRight moves selected card by 8px; Shift+ArrowDown moves by 24px.
    fireEvent.keyDown(stickyEl, { key: 'ArrowRight' })
    let latestItems = onItemsChange.mock.calls.at(-1)?.[0] as readonly CanvasItem[] // Why: vitest mock call args are typed as unknown[].
    expect(latestItems.find((item) => item.id === 'sticky-a')).toMatchObject({ x: 388, y: 60 })

    fireEvent.keyDown(stickyEl, { key: 'ArrowDown', shiftKey: true })
    latestItems = onItemsChange.mock.calls.at(-1)?.[0] as readonly CanvasItem[] // Why: vitest mock call args are typed as unknown[].
    expect(latestItems.find((item) => item.id === 'sticky-a')).toMatchObject({ x: 388, y: 84 })

    // Second Enter on already-selected card enters inline edit mode.
    fireEvent.keyDown(stickyEl, { key: 'Enter' })
    const titleInput = screen.getByPlaceholderText('Title...')
    expect(titleInput).toBeTruthy()
    fireEvent.change(titleInput, { target: { value: 'Alpha Renamed' } })

    // Escape inside editor commits edit and exits edit mode without clearing selection.
    fireEvent.keyDown(titleInput, { key: 'Escape' })
    expect(screen.queryByPlaceholderText('Title...')).toBeNull()
    expect(screen.getByText('Alpha Renamed')).toBeTruthy()
    expect(stickyEl.getAttribute('aria-selected')).toBe('true')

    // Escape on selected card clears selection.
    fireEvent.keyDown(stickyEl, { key: 'Escape' })
    expect(stickyEl.getAttribute('aria-selected')).toBe('false')

    // Space selects Beta Card, then Delete removes it.
    noteEl.focus()
    fireEvent.keyDown(noteEl, { key: ' ' })
    expect(noteEl.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(noteEl, { key: 'Delete' })
    expect(container.querySelector('[data-item-id="note-b"]')).toBeNull()
  })

  it('makes interactive Canvas edges keyboard focusable, selectable via Enter/Space, and deletable via Delete/Backspace', () => {
    const onEdgesChange = vi.fn()
    const { container } = render(
      <Canvas
        defaultItems={SAMPLE_ITEMS}
        defaultEdges={SAMPLE_EDGES}
        onEdgesChange={onEdgesChange}
      />
    )

    // Interactive edges SVG is exposed to AT while decorative grid stays aria-hidden.
    const edgesSvg = container.querySelector('[data-slot="edgesLayer"]')
    const gridEl = container.querySelector('[data-slot="grid"]')
    expect(edgesSvg?.hasAttribute('aria-hidden')).toBe(false)
    expect(gridEl?.getAttribute('aria-hidden')).toBe('true')

    const edgeButton = container.querySelector('[data-edge-id="edge-1"] .kumi-free-canvas-edge-hit')
    expect(edgeButton).not.toBeNull()
    if (!edgeButton) return

    expect(edgeButton.getAttribute('role')).toBe('button')
    expect(edgeButton.getAttribute('tabindex')).toBe('0')
    expect(edgeButton.getAttribute('aria-label')).toContain('Key Finding')
    expect(edgeButton.getAttribute('aria-label')).toContain('Research Brief')
    expect(edgeButton.getAttribute('aria-label')).toContain('informs')

    // Enter selects the edge and exposes its delete overlay control.
    fireEvent.keyDown(edgeButton, { key: 'Enter' })
    expect(container.querySelector('[data-edge-id="edge-1"]')?.hasAttribute('data-selected')).toBe(
      true
    )
    expect(screen.getByRole('button', { name: 'Delete connection' })).toBeTruthy()

    // Backspace deletes the edge cleanly.
    fireEvent.keyDown(edgeButton, { key: 'Backspace' })
    expect(container.querySelectorAll('[data-slot="edge"]')).toHaveLength(0)
    expect(onEdgesChange).toHaveBeenLastCalledWith([])
  })

  it('memoizes card items so moving one card does not re-render untouched cards', () => {
    const renderCounts = new Map<string, number>()
    const renderItem = (item: CanvasItem) => {
      renderCounts.set(item.id, (renderCounts.get(item.id) ?? 0) + 1)
      return <div data-testid={`memo-card-${item.id}`}>{item.title}</div>
    }

    const pair: readonly CanvasItem[] = [
      {
        id: 'card-1',
        kind: 'custom',
        x: 40,
        y: 40,
        width: 160,
        height: 100,
        title: 'Moving Card'
      },
      {
        id: 'card-2',
        kind: 'custom',
        x: 320,
        y: 40,
        width: 160,
        height: 100,
        title: 'Untouched Card'
      }
    ]

    const { container } = render(
      <Canvas
        defaultItems={pair}
        defaultSelectedIds={['card-1']}
        snapToGuides={false}
        renderItem={renderItem}
      />
    )

    expect(renderCounts.get('card-1')).toBe(1)
    expect(renderCounts.get('card-2')).toBe(1)

    const card1El = container.querySelector<HTMLElement>('[data-item-id="card-1"]')
    expect(card1El).not.toBeNull()
    if (!card1El) return

    fireEvent.keyDown(card1El, { key: 'ArrowRight' })
    fireEvent.keyDown(card1El, { key: 'ArrowDown' })

    expect(renderCounts.get('card-1')).toBeGreaterThan(1)
    expect(renderCounts.get('card-2')).toBe(1)
  })

  it('emits data-kumi-density from KumiProvider or explicit density prop and omits it when unstyled', () => {
    const { container, rerender } = render(
      <KumiProvider density="compact">
        <Canvas defaultItems={SAMPLE_ITEMS} />
      </KumiProvider>
    )
    const root = container.querySelector('[data-slot="root"]')
    expect(root?.getAttribute('data-kumi-density')).toBe('compact')
    expect(root?.hasAttribute('data-density')).toBe(false)

    rerender(
      <KumiProvider density="compact">
        <Canvas defaultItems={SAMPLE_ITEMS} density="comfortable" />
      </KumiProvider>
    )
    expect(container.querySelector('[data-slot="root"]')?.getAttribute('data-kumi-density')).toBe(
      'comfortable'
    )

    rerender(
      <KumiProvider density="compact">
        <Canvas defaultItems={SAMPLE_ITEMS} unstyled />
      </KumiProvider>
    )
    expect(container.querySelector('[data-slot="root"]')?.hasAttribute('data-kumi-density')).toBe(
      false
    )
  })

  it('renders cleanly during SSR renderToString without DOM access errors', () => {
    const html = renderToString(
      <Canvas defaultItems={SAMPLE_ITEMS} defaultEdges={SAMPLE_EDGES} density="compact" />
    )
    expect(html).toContain('data-slot="root"')
    expect(html).toContain('data-kumi-density="compact"')
    expect(html).toContain('Discovery Cluster')
    expect(html).toContain('Key Finding')
  })

  it('exposes only the converged public Canvas barrel without internal geometry/history helpers', async () => {
    const publicExports = Object.keys(await import('./index.js')).toSorted()
    expect(publicExports).toEqual(['Canvas', 'DEFAULT_CANVAS_LABELS'])
  })
})
