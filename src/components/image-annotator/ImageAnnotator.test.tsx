// Unit and integration tests for @jeryfan/kumi/image-annotator (geometry helpers, drawing tools, pins, comments, undo/redo, sidebar, readOnly, export, and headless customization).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import {
  buildArrowGeometry,
  buildFreehandPath,
  clampNormalized,
  clientPointToNormalized,
  createAnnotationHistory,
  DEFAULT_ANNOTATION_COLORS,
  findHitAnnotation,
  getAnnotationAnchorPoint,
  getAnnotationBounds,
  ImageAnnotator,
  normalizeRect,
  pushAnnotationHistory,
  redoAnnotationHistory,
  translateAnnotation,
  undoAnnotationHistory,
  type ImageAnnotation
} from './index.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const SAMPLE_SRC =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const SAMPLE_ANNOTATIONS: readonly ImageAnnotation[] = [
  {
    id: 'rect-1',
    type: 'rect',
    x: 0.1,
    y: 0.15,
    width: 0.3,
    height: 0.25,
    color: '#e11d48',
    strokeWidth: 3,
    label: 'Hero card',
    comment: 'Tighten padding here'
  },
  {
    id: 'arrow-1',
    type: 'arrow',
    x1: 0.2,
    y1: 0.6,
    x2: 0.55,
    y2: 0.75,
    color: '#2563eb',
    strokeWidth: 3
  },
  {
    id: 'pin-1',
    type: 'pin',
    x: 0.72,
    y: 0.32,
    index: 1,
    color: '#059669',
    author: 'Alex',
    comment: 'Align button baseline',
    resolved: false
  }
]

function mockFrameRect(width = 400, height = 300): void {
  const frame = screen.getByRole('application', { name: 'Image annotation canvas' })
  vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({})
  })
}

describe('image-annotator geometry & history helpers', () => {
  it('clamps coordinates, converts client points safely, and normalizes reverse drags', () => {
    expect(clampNormalized(-0.4)).toBe(0)
    expect(clampNormalized(1.8)).toBe(1)
    expect(clampNormalized(Number.NaN)).toBe(0)

    expect(clientPointToNormalized(100, 150, { left: 0, top: 0, width: 400, height: 300 })).toEqual(
      { x: 0.25, y: 0.5 }
    )
    expect(clientPointToNormalized(50, 50, { left: 0, top: 0, width: 0, height: 0 })).toEqual({
      x: 0,
      y: 0
    })

    expect(normalizeRect({ x: 0.8, y: 0.7 }, { x: 0.2, y: 0.1 })).toEqual({
      x: 0.2,
      y: 0.1,
      width: expect.closeTo(0.6, 5),
      height: expect.closeTo(0.6, 5)
    })
  })

  it('builds proportional arrow SVG paths and smooth quadratic freehand paths', () => {
    const arrow = buildArrowGeometry(0.1, 0.2, 0.7, 0.6, 3, 16 / 9)
    expect(arrow.shaftPath).toMatch(/^M 100 200 L /)
    expect(arrow.headPath).toMatch(/^M 700 600 L .* Z$/)

    const zeroArrow = buildArrowGeometry(0.5, 0.5, 0.5, 0.5, 3)
    expect(zeroArrow.shaftPath).toBe('')
    expect(zeroArrow.headPath).toBe('')

    expect(buildFreehandPath([])).toBe('')
    expect(buildFreehandPath([{ x: 0.1, y: 0.2 }])).toBe('M 100 200 L 100 200')
    expect(
      buildFreehandPath([
        { x: 0.1, y: 0.1 },
        { x: 0.5, y: 0.5 }
      ])
    ).toBe('M 100 100 L 500 500')
    expect(
      buildFreehandPath([
        { x: 0.1, y: 0.1 },
        { x: 0.3, y: 0.4 },
        { x: 0.7, y: 0.2 }
      ])
    ).toContain('Q 300 400')
  })

  it('computes bounds, anchors, hit-testing, and edge-clamped translation without squashing shapes', () => {
    const rect = SAMPLE_ANNOTATIONS[0]
    expect(rect).toBeDefined()
    if (!rect || rect.type !== 'rect') return

    expect(getAnnotationBounds(rect)).toEqual({ x: 0.1, y: 0.15, width: 0.3, height: 0.25 })
    expect(getAnnotationAnchorPoint(rect)).toEqual({ x: 0.4, y: 0.15 })
    expect(findHitAnnotation({ x: 0.72, y: 0.32 }, SAMPLE_ANNOTATIONS)?.id).toBe('pin-1')
    expect(findHitAnnotation({ x: 0.99, y: 0.99 }, SAMPLE_ANNOTATIONS)).toBeNull()

    const movedToEdge = translateAnnotation(rect, 0.9, 0.9)
    expect(movedToEdge.width).toBeCloseTo(0.3, 5)
    expect(movedToEdge.height).toBeCloseTo(0.25, 5)
    expect(movedToEdge.x + movedToEdge.width).toBeCloseTo(1, 5)
    expect(movedToEdge.y + movedToEdge.height).toBeCloseTo(1, 5)
  })

  it('maintains pure undo/redo history stacks and clears future on new branch', () => {
    const s0 = createAnnotationHistory([])
    const first = SAMPLE_ANNOTATIONS.slice(0, 1)
    const second = SAMPLE_ANNOTATIONS.slice(0, 2)

    const s1 = pushAnnotationHistory(s0, first)
    const s2 = pushAnnotationHistory(s1, second)
    expect(s2.past).toHaveLength(2)
    expect(s2.present).toEqual(second)

    const undone = undoAnnotationHistory(s2)
    expect(undone.present).toEqual(first)
    expect(undone.future).toHaveLength(1)

    const redone = redoAnnotationHistory(undone)
    expect(redone.present).toEqual(second)
    expect(redone.future).toHaveLength(0)

    const branched = pushAnnotationHistory(undone, SAMPLE_ANNOTATIONS)
    expect(branched.future).toHaveLength(0)
    expect(branched.present).toEqual(SAMPLE_ANNOTATIONS)
  })
})

describe('ImageAnnotator', () => {
  it('renders standalone without KumiProvider with data-kumi-scope, ref, and 1000x1000 SVG overlay', () => {
    const ref = createRef<HTMLDivElement>()
    render(
      <ImageAnnotator
        ref={ref}
        src={SAMPLE_SRC}
        alt="Dashboard screenshot"
        data-testid="annotator-root"
        toolbarEnd={<span data-testid="custom-end">v2</span>}
      />
    )

    const root = screen.getByTestId('annotator-root')
    expect(ref.current).toBe(root)
    expect(root.getAttribute('data-kumi-scope')).toBe('')
    expect(screen.getByAltText('Dashboard screenshot')).toBeTruthy()
    expect(screen.getByTestId('custom-end').textContent).toBe('v2')

    const svg = root.querySelector('svg[viewBox="0 0 1000 1000"]')
    expect(svg).not.toBeNull()
  })

  it('draws rectangle, arrow, and freehand annotations in normalized [0..1] coordinates with selected swatch & stroke', () => {
    const onAnnotationsChange = vi.fn()
    render(
      <ImageAnnotator src={SAMPLE_SRC} alt="Mockup" onAnnotationsChange={onAnnotationsChange} />
    )
    mockFrameRect(400, 300)
    const frame = screen.getByRole('application', { name: 'Image annotation canvas' })

    // Pick Azure color & 5px stroke, switch to Rectangle tool
    fireEvent.click(screen.getByRole('button', { name: 'Color Azure' }))
    fireEvent.click(screen.getByRole('button', { name: '5px stroke' }))
    fireEvent.click(screen.getByRole('button', { name: 'Rectangle' }))

    fireEvent.pointerDown(frame, { clientX: 40, clientY: 60, button: 0, pointerId: 1 })
    fireEvent.pointerMove(frame, { clientX: 200, clientY: 180, pointerId: 1 })
    expect(frame.querySelector('[data-draft="rect"]')).not.toBeNull()
    fireEvent.pointerUp(frame, { clientX: 200, clientY: 180, pointerId: 1 })

    expect(onAnnotationsChange).toHaveBeenCalledTimes(1)
    const afterRect = onAnnotationsChange.mock.calls[0]?.[0] as readonly ImageAnnotation[] // Why: inspecting Vitest spy argument typed as any[].
    expect(afterRect).toHaveLength(1)
    expect(afterRect[0]).toMatchObject({
      type: 'rect',
      x: 0.1,
      y: 0.2,
      width: 0.4,
      height: 0.4,
      color: DEFAULT_ANNOTATION_COLORS[3],
      strokeWidth: 5
    })

    // Draw Arrow
    fireEvent.click(screen.getByRole('button', { name: 'Arrow' }))
    fireEvent.pointerDown(frame, { clientX: 80, clientY: 90, button: 0, pointerId: 2 })
    fireEvent.pointerMove(frame, { clientX: 280, clientY: 210, pointerId: 2 })
    expect(frame.querySelector('[data-draft="arrow"]')).not.toBeNull()
    fireEvent.pointerUp(frame, { clientX: 280, clientY: 210, pointerId: 2 })

    const afterArrow = onAnnotationsChange.mock.calls[1]?.[0] as readonly ImageAnnotation[] // Why: inspecting Vitest spy argument.
    expect(afterArrow).toHaveLength(2)
    expect(afterArrow[1]).toMatchObject({
      type: 'arrow',
      x1: 0.2,
      y1: 0.3,
      x2: 0.7,
      y2: 0.7
    })

    // Draw Freehand
    fireEvent.click(screen.getByRole('button', { name: 'Freehand' }))
    fireEvent.pointerDown(frame, { clientX: 40, clientY: 30, button: 0, pointerId: 3 })
    fireEvent.pointerMove(frame, { clientX: 100, clientY: 60, pointerId: 3 })
    fireEvent.pointerMove(frame, { clientX: 160, clientY: 120, pointerId: 3 })
    expect(frame.querySelector('[data-draft="freehand"]')).not.toBeNull()
    fireEvent.pointerUp(frame, { clientX: 200, clientY: 150, pointerId: 3 })

    const afterFreehand = onAnnotationsChange.mock.calls[2]?.[0] as readonly ImageAnnotation[] // Why: inspecting Vitest spy argument.
    expect(afterFreehand).toHaveLength(3)
    const freehand = afterFreehand[2]
    expect(freehand?.type).toBe('freehand')
    if (freehand?.type === 'freehand') {
      expect(freehand.points.length).toBeGreaterThanOrEqual(3)
    }
  })

  it('drops numbered pins, immediately opens comment popover, and supports save, resolve, edit, and delete', () => {
    const onAnnotationsChange = vi.fn()
    render(
      <ImageAnnotator
        src={SAMPLE_SRC}
        defaultTool="pin"
        onAnnotationsChange={onAnnotationsChange}
      />
    )
    mockFrameRect(400, 300)
    const frame = screen.getByRole('application', { name: 'Image annotation canvas' })

    // Drop Pin #1
    fireEvent.click(frame, { clientX: 160, clientY: 120 })
    const pinBtn = screen.getByRole('button', { name: 'Pin 1' })
    expect(pinBtn.textContent).toContain('1')

    // Popover opens immediately
    const textarea = screen.getByPlaceholderText('Add feedback or AI instruction…')
    fireEvent.change(textarea, { target: { value: 'Increase contrast on CTA' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    const latestAfterSave = onAnnotationsChange.mock.calls.at(-1)?.[0] as readonly ImageAnnotation[] // Why: inspecting latest spy call.
    expect(latestAfterSave[0]).toMatchObject({
      type: 'pin',
      index: 1,
      x: 0.4,
      y: 0.4,
      comment: 'Increase contrast on CTA'
    })

    // Reopen pin popover, toggle Resolve, then Delete
    const updatedPinBtn = screen.getByRole('button', { name: 'Pin 1: Increase contrast on CTA' })
    fireEvent.click(updatedPinBtn)
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    const latestAfterResolve = onAnnotationsChange.mock.calls.at(
      -1
    )?.[0] as readonly ImageAnnotation[] // Why: inspecting latest spy call.
    expect(latestAfterResolve[0]).toMatchObject({ type: 'pin', resolved: true })
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const latestAfterDelete = onAnnotationsChange.mock.calls.at(
      -1
    )?.[0] as readonly ImageAnnotation[] // Why: inspecting latest spy call.
    expect(latestAfterDelete).toHaveLength(0)
  })

  it('supports selecting, dragging to reposition, deleting via Delete/Backspace, and Undo/Redo shortcuts', () => {
    const onAnnotationsChange = vi.fn()
    render(
      <ImageAnnotator
        src={SAMPLE_SRC}
        defaultAnnotations={SAMPLE_ANNOTATIONS}
        onAnnotationsChange={onAnnotationsChange}
      />
    )
    mockFrameRect(400, 300)

    const root = screen.getByRole('region', { name: 'Image annotator' })
    const frame = screen.getByRole('application', { name: 'Image annotation canvas' })
    const rectShape = frame.querySelector('[data-annotation-id="rect-1"]')
    expect(rectShape).not.toBeNull()
    if (!rectShape) return

    // Drag rectangle in select mode
    fireEvent.pointerDown(rectShape, { clientX: 100, clientY: 90, button: 0, pointerId: 4 })
    fireEvent.pointerMove(frame, { clientX: 140, clientY: 120, pointerId: 4 })
    fireEvent.pointerUp(frame, { clientX: 140, clientY: 120, pointerId: 4 })

    const moved = onAnnotationsChange.mock.calls[0]?.[0] as readonly ImageAnnotation[] // Why: inspecting spy output.
    expect(moved[0]).toMatchObject({
      id: 'rect-1',
      x: expect.closeTo(0.2, 4),
      y: expect.closeTo(0.25, 4)
    })

    // Delete selected via keyboard Delete
    fireEvent.keyDown(root, { key: 'Delete' })
    const afterDelete = onAnnotationsChange.mock.calls[1]?.[0] as readonly ImageAnnotation[] // Why: inspecting spy output.
    expect(afterDelete.map((a) => a.id)).toEqual(['arrow-1', 'pin-1'])

    // Undo via Ctrl+Z restores rect-1
    fireEvent.keyDown(root, { key: 'z', ctrlKey: true })
    const afterUndo = onAnnotationsChange.mock.calls[2]?.[0] as readonly ImageAnnotation[] // Why: inspecting spy output.
    expect(afterUndo.map((a) => a.id)).toEqual(['rect-1', 'arrow-1', 'pin-1'])

    // Redo via Ctrl+Shift+Z removes rect-1 again
    fireEvent.keyDown(root, { key: 'Z', ctrlKey: true, shiftKey: true })
    const afterRedo = onAnnotationsChange.mock.calls[3]?.[0] as readonly ImageAnnotation[] // Why: inspecting spy output.
    expect(afterRedo.map((a) => a.id)).toEqual(['arrow-1', 'pin-1'])

    // Clear all via toolbar button
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(onAnnotationsChange.mock.calls[4]?.[0]).toEqual([])
  })

  it('enforces readOnly mode while still permitting pin comment inspection and zoom', () => {
    const onAnnotationsChange = vi.fn()
    render(
      <ImageAnnotator
        src={SAMPLE_SRC}
        defaultAnnotations={SAMPLE_ANNOTATIONS}
        readOnly
        onAnnotationsChange={onAnnotationsChange}
      />
    )
    mockFrameRect(400, 300)

    expect(screen.getByText('Read-only')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Rectangle' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()

    // Click pin to view read-only comment (no textarea / Save / Delete)
    fireEvent.click(screen.getByRole('button', { name: 'Pin 1: Align button baseline' }))
    expect(screen.getByText('Align button baseline')).toBeTruthy()
    expect(screen.queryByPlaceholderText('Add feedback or AI instruction…')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()

    // Delete keyboard shortcut does nothing in readOnly
    const root = screen.getByRole('region', { name: 'Image annotator' })
    fireEvent.keyDown(root, { key: 'Delete' })
    expect(onAnnotationsChange).not.toHaveBeenCalled()

    // Zoom controls still work
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByText('125%')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '125%' }))
    expect(screen.getByText('100%')).toBeTruthy()
  })

  it('renders showSidebar with comment snippets, syncs selection on click, and triggers onExport', () => {
    const onExport = vi.fn()
    const onSelectedIdChange = vi.fn()
    render(
      <ImageAnnotator
        src={SAMPLE_SRC}
        defaultAnnotations={SAMPLE_ANNOTATIONS}
        showSidebar
        onSelectedIdChange={onSelectedIdChange}
        onExport={onExport}
      />
    )

    const sidebar = screen.getByRole('complementary', { name: 'Annotations' })
    expect(sidebar.textContent).toContain('Hero card')
    expect(sidebar.textContent).toContain('Tighten padding here')
    expect(sidebar.textContent).toContain('Pin #1')
    expect(sidebar.textContent).toContain('Align button baseline')

    // Clicking sidebar item selects & highlights pin on the image
    fireEvent.click(screen.getByRole('button', { name: /^Pin #1/i }))
    expect(onSelectedIdChange).toHaveBeenCalledWith('pin-1')
    const pinButton = screen.getByRole('button', { name: 'Pin 1: Align button baseline' })
    expect(pinButton.hasAttribute('data-selected')).toBe(true)

    // Collapse sidebar via close button
    fireEvent.click(screen.getByRole('button', { name: 'Close annotations panel' }))
    expect(screen.queryByRole('complementary', { name: 'Annotations' })).toBeNull()

    // Export callback receives current annotations
    fireEvent.click(screen.getByRole('button', { name: 'Export' }))
    expect(onExport).toHaveBeenCalledWith(SAMPLE_ANNOTATIONS)
  })

  it('edits shape comments via popover, guards Backspace inside textarea, ignores tiny drags, and respects showToolbar={false}', () => {
    const onAnnotationsChange = vi.fn()
    const { rerender } = render(
      <ImageAnnotator
        src={SAMPLE_SRC}
        defaultAnnotations={SAMPLE_ANNOTATIONS}
        onAnnotationsChange={onAnnotationsChange}
        classNames={{ zoomBar: 'custom-zoom-bar' }}
      />
    )
    mockFrameRect(400, 300)

    const root = screen.getByRole('region', { name: 'Image annotator' })
    expect(root.querySelector('.custom-zoom-bar')).not.toBeNull()

    // Clicking a shape in select mode selects it and opens its comment popover
    const arrowShape = root.querySelector('[data-annotation-id="arrow-1"]')
    expect(arrowShape).not.toBeNull()
    if (!arrowShape) return
    fireEvent.click(arrowShape)

    const textarea = screen.getByPlaceholderText('Add feedback or AI instruction…')
    // Backspace inside editable textarea must NOT delete the selected annotation
    fireEvent.keyDown(textarea, { key: 'Backspace' })
    expect(onAnnotationsChange).not.toHaveBeenCalled()

    fireEvent.change(textarea, { target: { value: 'Point directly to icon' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const updated = onAnnotationsChange.mock.calls[0]?.[0] as readonly ImageAnnotation[] // Why: inspecting spy output.
    expect(updated.find((a) => a.id === 'arrow-1')?.comment).toBe('Point directly to icon')

    // Accidental tiny rect drag below threshold should not create a shape
    fireEvent.click(screen.getByRole('button', { name: 'Rectangle' }))
    const frame = screen.getByRole('application', { name: 'Image annotation canvas' })
    fireEvent.pointerDown(frame, { clientX: 50, clientY: 50, button: 0, pointerId: 9 })
    fireEvent.pointerMove(frame, { clientX: 51, clientY: 51, pointerId: 9 })
    fireEvent.pointerUp(frame, { clientX: 51, clientY: 51, pointerId: 9 })
    expect(onAnnotationsChange).toHaveBeenCalledTimes(1)

    // Hiding toolbar omits toolbar landmark
    rerender(
      <ImageAnnotator
        src={SAMPLE_SRC}
        defaultAnnotations={SAMPLE_ANNOTATIONS}
        showToolbar={false}
      />
    )
    expect(screen.queryByRole('toolbar')).toBeNull()
  })

  it('supports controlled annotations with Undo/Redo, zoomable={false}, unstyled, classNames, and KumiProvider density', () => {
    render(<ControlledHarness />)

    const root = screen.getByRole('region', { name: 'Image annotator' })
    expect(root.className).toBe('custom-root')
    expect(root.hasAttribute('data-kumi-scope')).toBe(false)
    expect(root.getAttribute('data-kumi-density')).toBe('compact')
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull()

    expect(screen.getByRole('toolbar').className).toBe('custom-toolbar')
    expect(root.querySelector('.custom-stage')).not.toBeNull()
    expect(root.querySelector('.custom-image')).not.toBeNull()
    expect(root.querySelector('.custom-overlay')).not.toBeNull()
    expect(root.querySelector('.custom-pin')).not.toBeNull()
    expect(screen.getByRole('complementary').className).toBe('custom-sidebar')

    // Open pin popover and verify commentPopover slot class
    fireEvent.click(screen.getByRole('button', { name: 'Pin 1: Align button baseline' }))
    expect(document.querySelector('.custom-popover')).not.toBeNull()

    // Delete in controlled mode and undo
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.queryByRole('button', { name: 'Pin 1: Align button baseline' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('button', { name: 'Pin 1: Align button baseline' })).toBeTruthy()
  })
})

function ControlledHarness() {
  const [items, setItems] = useState<readonly ImageAnnotation[]>(SAMPLE_ANNOTATIONS)
  return (
    <KumiProvider density="compact">
      <ImageAnnotator
        src={SAMPLE_SRC}
        annotations={items}
        onAnnotationsChange={setItems}
        zoomable={false}
        showSidebar
        unstyled
        classNames={{
          root: 'custom-root',
          toolbar: 'custom-toolbar',
          stage: 'custom-stage',
          image: 'custom-image',
          overlay: 'custom-overlay',
          pin: 'custom-pin',
          commentPopover: 'custom-popover',
          sidebar: 'custom-sidebar'
        }}
      />
    </KumiProvider>
  )
}
