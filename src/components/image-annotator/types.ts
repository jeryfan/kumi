// Public TypeScript contracts, slots, curated swatches, and default English labels for @jeryfan/kumi/image-annotator (L2 viewers).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { KumiDensity } from '../../provider/index.js'

export type AnnotationTool = 'select' | 'rect' | 'arrow' | 'pin' | 'freehand'

export type AnnotationColor = string

export const DEFAULT_ANNOTATION_COLORS: readonly AnnotationColor[] = [
  '#e11d48',
  '#d97706',
  '#059669',
  '#2563eb',
  '#7c3aed',
  '#18181b'
] as const

export const DEFAULT_STROKE_WIDTHS: readonly number[] = [2, 3, 5] as const

/** Human-readable names for the built-in preset swatches used in tooltips and ARIA labels. */
export const DEFAULT_COLOR_NAMES: Readonly<Record<string, string>> = {
  '#e11d48': 'Rose',
  '#d97706': 'Amber',
  '#059669': 'Emerald',
  '#2563eb': 'Azure',
  '#7c3aed': 'Violet',
  '#18181b': 'Ink'
}

export interface NormalizedPoint {
  readonly x: number
  readonly y: number
}

export interface NormalizedBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface RectAnnotation {
  readonly id: string
  readonly type: 'rect'
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly color: AnnotationColor
  readonly strokeWidth: number
  readonly label?: string
  readonly comment?: string
}

export interface ArrowAnnotation {
  readonly id: string
  readonly type: 'arrow'
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
  readonly color: AnnotationColor
  readonly strokeWidth: number
  readonly label?: string
  readonly comment?: string
}

export interface PinAnnotation {
  readonly id: string
  readonly type: 'pin'
  readonly x: number
  readonly y: number
  readonly index?: number
  readonly color: AnnotationColor
  readonly comment?: string
  readonly author?: string
  readonly resolved?: boolean
}

export interface FreehandAnnotation {
  readonly id: string
  readonly type: 'freehand'
  readonly points: readonly NormalizedPoint[]
  readonly color: AnnotationColor
  readonly strokeWidth: number
  readonly comment?: string
}

export type ImageAnnotation = RectAnnotation | ArrowAnnotation | PinAnnotation | FreehandAnnotation

export type ImageAnnotatorSlot =
  | 'root'
  | 'toolbar'
  | 'stage'
  | 'image'
  | 'overlay'
  | 'pin'
  | 'commentPopover'
  | 'sidebar'
  | 'zoomBar'

export interface ImageAnnotatorLabels {
  readonly annotatorLabel: string
  readonly toolbarLabel: string
  readonly toolsGroupLabel: string
  readonly colorsGroupLabel: string
  readonly strokeWidthGroupLabel: string
  readonly stageLabel: string
  readonly selectTool: string
  readonly rectTool: string
  readonly arrowTool: string
  readonly pinTool: string
  readonly freehandTool: string
  readonly undo: string
  readonly redo: string
  readonly deleteSelected: string
  readonly clearAll: string
  readonly zoomIn: string
  readonly zoomOut: string
  readonly zoomReset: string
  readonly zoomLevel: (percent: number) => string
  readonly exportAction: string
  readonly toggleSidebar: string
  readonly closeSidebar: string
  readonly sidebarTitle: string
  readonly sidebarEmpty: string
  readonly noComment: string
  readonly commentPopoverLabel: string
  readonly commentPlaceholder: string
  readonly saveComment: string
  readonly resolvePin: string
  readonly reopenPin: string
  readonly resolvedBadge: string
  readonly deleteAnnotation: string
  readonly editComment: string
  readonly closePopover: string
  readonly readOnlyBadge: string
  readonly strokeWidthOption: (width: number) => string
  readonly colorOption: (colorName: string) => string
  readonly annotationCount: (count: number) => string
  readonly pinTitle: (index: number) => string
  readonly pinAriaLabel: (index: number, comment?: string) => string
  readonly shapeAriaLabel: (
    type: 'rect' | 'arrow' | 'freehand',
    index: number,
    comment?: string
  ) => string
  readonly annotationTypeLabel: (type: ImageAnnotation['type']) => string
}

export const DEFAULT_IMAGE_ANNOTATOR_LABELS: ImageAnnotatorLabels = {
  annotatorLabel: 'Image annotator',
  toolbarLabel: 'Annotation toolbar',
  toolsGroupLabel: 'Annotation tools',
  colorsGroupLabel: 'Annotation color',
  strokeWidthGroupLabel: 'Stroke width',
  stageLabel: 'Image annotation canvas',
  selectTool: 'Select',
  rectTool: 'Rectangle',
  arrowTool: 'Arrow',
  pinTool: 'Pin',
  freehandTool: 'Freehand',
  undo: 'Undo',
  redo: 'Redo',
  deleteSelected: 'Delete selected',
  clearAll: 'Clear all',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomReset: 'Reset zoom',
  zoomLevel: (percent) => `${percent}%`,
  exportAction: 'Export',
  toggleSidebar: 'Toggle annotations panel',
  closeSidebar: 'Close annotations panel',
  sidebarTitle: 'Annotations',
  sidebarEmpty: 'No annotations yet. Pick a tool above to mark up the image.',
  noComment: 'No comment',
  commentPopoverLabel: 'Annotation comment',
  commentPlaceholder: 'Add feedback or AI instruction…',
  saveComment: 'Save',
  resolvePin: 'Resolve',
  reopenPin: 'Reopen',
  resolvedBadge: 'Resolved',
  deleteAnnotation: 'Delete',
  editComment: 'Edit comment',
  closePopover: 'Close',
  readOnlyBadge: 'Read-only',
  strokeWidthOption: (width) => `${width}px stroke`,
  colorOption: (colorName) => `Color ${colorName}`,
  annotationCount: (count) => (count === 1 ? '1 annotation' : `${count} annotations`),
  pinTitle: (index) => `Pin #${index}`,
  pinAriaLabel: (index, comment) => (comment ? `Pin ${index}: ${comment}` : `Pin ${index}`),
  shapeAriaLabel: (type, index, comment) => {
    const typeName = type === 'rect' ? 'Rectangle' : type === 'arrow' ? 'Arrow' : 'Freehand stroke'
    return comment ? `${typeName} ${index}: ${comment}` : `${typeName} ${index}`
  },
  annotationTypeLabel: (type) => {
    switch (type) {
      case 'rect':
        return 'Rectangle'
      case 'arrow':
        return 'Arrow'
      case 'pin':
        return 'Pin'
      case 'freehand':
        return 'Freehand'
    }
  }
}

export interface ImageAnnotatorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'color'
> {
  /** Image URL or data URI to annotate. */
  readonly src: string
  /** Accessible alt text for the underlying image. */
  readonly alt?: string
  /** Controlled annotation list in normalized [0..1] image coordinates. */
  readonly annotations?: readonly ImageAnnotation[]
  /** Initial annotation list for uncontrolled usage. */
  readonly defaultAnnotations?: readonly ImageAnnotation[]
  /** Fired whenever annotations are created, edited, moved, resolved, deleted, cleared, or undone/redone. */
  readonly onAnnotationsChange?: (next: readonly ImageAnnotation[]) => void
  /** Controlled active drawing/selection tool. */
  readonly tool?: AnnotationTool
  /** Initial tool for uncontrolled usage. Defaults to `'select'`. */
  readonly defaultTool?: AnnotationTool
  /** Fired when the active tool changes. */
  readonly onToolChange?: (tool: AnnotationTool) => void
  /** Controlled active stroke/pin color. */
  readonly color?: AnnotationColor
  /** Initial stroke/pin color for uncontrolled usage. Defaults to the first swatch in `colors`. */
  readonly defaultColor?: AnnotationColor
  /** Fired when the active color swatch changes. */
  readonly onColorChange?: (color: AnnotationColor) => void
  /** Curated palette of selectable color swatches. Defaults to `DEFAULT_ANNOTATION_COLORS`. */
  readonly colors?: readonly AnnotationColor[]
  /** Controlled stroke width in px (`2`, `3`, or `5`). */
  readonly strokeWidth?: number
  /** Initial stroke width for uncontrolled usage. Defaults to `3`. */
  readonly defaultStrokeWidth?: number
  /** Fired when the active stroke width changes. */
  readonly onStrokeWidthChange?: (strokeWidth: number) => void
  /** Controlled selected annotation ID (`null` when nothing is selected). */
  readonly selectedId?: string | null
  /** Initial selected annotation ID for uncontrolled usage. */
  readonly defaultSelectedId?: string | null
  /** Fired when selection changes. */
  readonly onSelectedIdChange?: (id: string | null) => void
  /** Show top studio toolbar. Defaults to `true`. */
  readonly showToolbar?: boolean
  /** Show optional collapsible right annotation list sidebar. Defaults to `false`. */
  readonly showSidebar?: boolean
  /** Lock creation, movement, comment editing, and deletion while preserving inspection and zoom. Defaults to `false`. */
  readonly readOnly?: boolean
  /** Enable zoom controls and wheel zoom on the stage. Defaults to `true`. */
  readonly zoomable?: boolean
  /** Optional export callback; when provided, renders an Export action button in the toolbar. */
  readonly onExport?: (annotations: readonly ImageAnnotation[]) => void
  /** Optional trailing content rendered at the end of the top toolbar. */
  readonly toolbarEnd?: ReactNode
  /** Visual density override (inherits from `<KumiProvider>` when omitted). */
  readonly density?: KumiDensity
  /** Partial label overrides for i18n or custom wording. */
  readonly labels?: Partial<ImageAnnotatorLabels>
  /** Strip default `.kumi-*` classes while preserving DOM structure, ARIA, and keyboard/pointer behavior. */
  readonly unstyled?: boolean
  /** Strongly-typed slot class overrides. */
  readonly classNames?: Partial<Record<ImageAnnotatorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
