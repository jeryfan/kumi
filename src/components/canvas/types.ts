// Public types, slot contracts, and default English labels for Canvas inside @jeryfan/kumi/canvas (L2 editors domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { KumiDensity } from '../../provider/index.js'
import type { CanvasPoint, CanvasRect, CanvasViewport } from './viewport.js'

export type { CanvasPoint, CanvasRect, CanvasViewport }

export type CanvasItemKind = 'sticky' | 'note' | 'image' | 'link' | 'frame' | 'custom'

export type CanvasStickyColor = 'amber' | 'rose' | 'sage' | 'sky' | 'violet' | 'stone'

export type CanvasTool = 'select' | 'hand'

export type CanvasResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

export type CanvasAnchorSide = 'top' | 'right' | 'bottom' | 'left'

export interface CanvasItem {
  readonly id: string
  readonly kind: CanvasItemKind
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly title?: string
  readonly content?: string
  readonly imageUrl?: string
  readonly imageAlt?: string
  readonly href?: string
  readonly domain?: string
  readonly tags?: readonly string[]
  readonly color?: CanvasStickyColor
  readonly zIndex?: number
  readonly locked?: boolean
  readonly data?: Readonly<Record<string, unknown>>
}

export interface CanvasEdge {
  readonly id: string
  readonly source: string
  readonly target: string
  readonly label?: string
  readonly dashed?: boolean
}

export interface CanvasAlignGuide {
  readonly orientation: 'vertical' | 'horizontal'
  readonly position: number
  readonly start: number
  readonly end: number
}

export interface CanvasSelectionActionsContext {
  readonly selectedItems: readonly CanvasItem[]
  readonly selectedEdges: readonly CanvasEdge[]
  readonly items: readonly CanvasItem[]
  readonly edges: readonly CanvasEdge[]
  readonly clearSelection: () => void
}

export interface CanvasHistorySnapshot {
  readonly items: readonly CanvasItem[]
  readonly edges: readonly CanvasEdge[]
}

export interface CanvasHistory {
  readonly past: readonly CanvasHistorySnapshot[]
  readonly present: CanvasHistorySnapshot
  readonly future: readonly CanvasHistorySnapshot[]
}

export type CanvasSlot =
  | 'root'
  | 'viewport'
  | 'grid'
  | 'world'
  | 'edgesLayer'
  | 'edge'
  | 'edgeLabel'
  | 'guidesLayer'
  | 'framesLayer'
  | 'itemsLayer'
  | 'item'
  | 'frame'
  | 'sticky'
  | 'note'
  | 'image'
  | 'link'
  | 'resizeHandle'
  | 'anchor'
  | 'marquee'
  | 'selectionBar'
  | 'dock'
  | 'toolbarEnd'
  | 'empty'

export interface CanvasItemRenderContext {
  readonly selected: boolean
  readonly editing: boolean
}

export interface CanvasLabels {
  readonly boardRegion: string
  readonly selectTool: string
  readonly handTool: string
  readonly addSticky: string
  readonly addNote: string
  readonly addFrame: string
  readonly undo: string
  readonly redo: string
  readonly zoomOut: string
  readonly zoomIn: string
  readonly zoomReset: string
  readonly fitView: string
  readonly groupIntoFrame: string
  readonly bringForward: string
  readonly sendBackward: string
  readonly duplicate: string
  readonly deleteItem: string
  readonly deleteEdge: string
  readonly lockItem: string
  readonly unlockItem: string
  readonly openLink: string
  readonly unsafeUrlBlocked: string
  readonly untitledSticky: string
  readonly untitledNote: string
  readonly untitledFrame: string
  readonly untitledImage: string
  readonly untitledLink: string
  readonly titlePlaceholder: string
  readonly contentPlaceholder: string
  readonly connectFrom: string
  readonly resizeHandle: (direction: CanvasResizeHandle) => string
  readonly colorOption: (color: CanvasStickyColor) => string
  readonly selectedCount: (count: number) => string
  readonly emptyHint: string
  readonly selectionBarLabel: string
  readonly dockLabel: string
}

export const DEFAULT_CANVAS_LABELS: CanvasLabels = {
  boardRegion: 'Freeform spatial board',
  selectTool: 'Select (V)',
  handTool: 'Hand / Pan (H)',
  addSticky: 'Add sticky note (S)',
  addNote: 'Add note card (N)',
  addFrame: 'Add frame (F)',
  undo: 'Undo',
  redo: 'Redo',
  zoomOut: 'Zoom out',
  zoomIn: 'Zoom in',
  zoomReset: 'Reset zoom to 100%',
  fitView: 'Fit view',
  groupIntoFrame: 'Group into frame',
  bringForward: 'Bring forward',
  sendBackward: 'Send backward',
  duplicate: 'Duplicate',
  deleteItem: 'Delete',
  deleteEdge: 'Delete connection',
  lockItem: 'Lock item',
  unlockItem: 'Unlock item',
  openLink: 'Open link',
  unsafeUrlBlocked: 'Blocked unsafe URL',
  untitledSticky: 'Sticky note',
  untitledNote: 'Note',
  untitledFrame: 'Frame',
  untitledImage: 'Image',
  untitledLink: 'Link',
  titlePlaceholder: 'Title...',
  contentPlaceholder: 'Double-click to write...',
  connectFrom: 'Drag to connect',
  resizeHandle: (direction) => `Resize ${direction}`,
  colorOption: (color) => `Set color ${color}`,
  selectedCount: (count) => `${count} selected`,
  emptyHint: 'Use the dock below to add stickies, notes, or frames.',
  selectionBarLabel: 'Selection actions',
  dockLabel: 'Canvas tools'
}

export interface CanvasProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'defaultValue'
> {
  readonly items?: readonly CanvasItem[]
  readonly defaultItems?: readonly CanvasItem[]
  readonly onItemsChange?: (items: readonly CanvasItem[]) => void
  readonly edges?: readonly CanvasEdge[]
  readonly defaultEdges?: readonly CanvasEdge[]
  readonly onEdgesChange?: (edges: readonly CanvasEdge[]) => void
  readonly selectedIds?: readonly string[]
  readonly defaultSelectedIds?: readonly string[]
  readonly onSelectedIdsChange?: (selectedIds: readonly string[]) => void
  readonly viewport?: CanvasViewport
  readonly defaultViewport?: CanvasViewport
  readonly onViewportChange?: (viewport: CanvasViewport) => void
  readonly renderSelectionActions?: (ctx: CanvasSelectionActionsContext) => ReactNode
  readonly renderItem?: (item: CanvasItem, ctx: CanvasItemRenderContext) => ReactNode
  readonly toolbarEnd?: ReactNode
  readonly readOnly?: boolean
  readonly showGrid?: boolean
  readonly snapToGuides?: boolean
  readonly minZoom?: number
  readonly maxZoom?: number
  readonly density?: KumiDensity
  readonly labels?: Partial<CanvasLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<CanvasSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
