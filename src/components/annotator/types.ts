// Public TypeScript contracts, slots, and default labels for @jeryfan/kumi/annotator (L2 shell domain).
import type { HTMLAttributes, ReactNode, Ref, RefObject } from 'react'
import type { KumiDensity } from '../../provider/index.js'

export type AnnotatorMode = 'single' | 'multiple'

export type AnnotatorItemKind = 'element' | 'region' | 'pin'

export type AnnotatorInteraction = 'element' | 'region' | 'pin'

export interface AnnotatorPoint {
  readonly x: number
  readonly y: number
}

export interface AnnotatorRect {
  readonly top: number
  readonly left: number
  readonly width: number
  readonly height: number
}

export interface AnnotatorNormalizedRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface AnnotatorComputedSummary {
  readonly display: string
  readonly position: string
  readonly color: string
  readonly backgroundColor: string
  readonly fontSize: string
  readonly fontFamily: string
  readonly padding: string
  readonly borderRadius: string
}

export interface AnnotatorRegion {
  readonly id: string
  readonly label: string
  readonly selector?: string
  readonly tagName?: string
  readonly textPreview?: string
  readonly componentHint?: string
  readonly rect?: AnnotatorRect
  readonly normalizedRect?: AnnotatorNormalizedRect
  readonly metadata?: Readonly<Record<string, unknown>>
}

export interface AnnotatorCapture {
  readonly dataUrl?: string
  readonly blob?: Blob
  readonly mimeType?: string
  readonly width?: number
  readonly height?: number
  readonly text?: string
  readonly html?: string
}

export interface AnnotatorCaptureContext {
  readonly container: HTMLElement | null
  readonly pierceShadowDom: boolean
  readonly ignoreSelector?: string
  readonly signal: AbortSignal
}

export type AnnotatorCaptureFn = (
  item: AnnotatorItem,
  context: AnnotatorCaptureContext
) => Promise<AnnotatorCapture | null> | AnnotatorCapture | null

export interface AnnotatorItem {
  readonly id: string
  readonly kind: AnnotatorItemKind
  readonly rect: AnnotatorRect
  readonly normalizedRect?: AnnotatorNormalizedRect
  readonly label?: string
  readonly note?: string
  readonly selector?: string
  readonly domPath?: readonly string[]
  readonly tagName?: string
  readonly idAttr?: string
  readonly classList?: readonly string[]
  readonly textPreview?: string
  readonly role?: string
  readonly ariaLabel?: string
  readonly componentHint?: string
  readonly computedStyles?: AnnotatorComputedSummary
  readonly element?: Element
  readonly capture?: AnnotatorCapture
  readonly metadata?: Readonly<Record<string, unknown>>
}

export type AnnotatorSlot =
  | 'root'
  | 'trigger'
  | 'overlay'
  | 'hoverBox'
  | 'hoverBadge'
  | 'marqueeBox'
  | 'selectionBox'
  | 'selectionBadge'
  | 'pinMarker'
  | 'notePopover'
  | 'capturePreview'
  | 'noteInput'
  | 'toolbar'

export interface AnnotatorLabels {
  readonly triggerLabel: string
  readonly triggerActiveLabel: string
  readonly triggerAriaLabel: string
  readonly overlayLabel: string
  readonly toolbarLabel: string
  readonly toolbarHint: string
  readonly dragHint: string
  readonly pinHint: string
  readonly parentChildHint: string
  readonly exitHint: string
  readonly selectedCount: (count: number) => string
  readonly done: string
  readonly clear: string
  readonly cancel: string
  readonly add: string
  readonly regionLabel: string
  readonly pinLabel: (index: number) => string
  readonly notePopoverLabel: string
  readonly notePlaceholder: string
  readonly noteInputLabel: string
  readonly capturePreviewAlt: string
  readonly removeSelection: (index: number, label: string) => string
}

export const DEFAULT_ANNOTATOR_LABELS: AnnotatorLabels = {
  triggerLabel: 'Annotate',
  triggerActiveLabel: 'Annotating…',
  triggerAriaLabel: 'Toggle annotator',
  overlayLabel: 'Annotator overlay',
  toolbarLabel: 'Annotator controls',
  toolbarHint: 'Target',
  dragHint: 'Drag to box',
  pinHint: 'Click to pin',
  parentChildHint: '↑/↓ walk',
  exitHint: 'Esc exit',
  selectedCount: (count) => `${count} selected`,
  done: 'Done',
  clear: 'Clear',
  cancel: 'Cancel',
  add: 'Add',
  regionLabel: 'Region',
  pinLabel: (index) => `Pin #${index}`,
  notePopoverLabel: 'Annotation note',
  notePlaceholder: 'Add instruction or feedback…',
  noteInputLabel: 'Instruction for selection',
  capturePreviewAlt: 'Captured selection preview',
  removeSelection: (index, label) => `Remove selection ${index}: ${label}`
}

export interface AnnotatorTriggerContext {
  readonly active: boolean
  readonly toggle: () => void
  readonly count: number
}

export interface AnnotatorPopoverContext {
  readonly item: AnnotatorItem
  readonly capturing: boolean
  readonly note: string
  readonly setNote: (next: string) => void
  readonly submit: (noteOverride?: string) => void
  readonly cancel: () => void
}

export interface AnnotatorProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly active?: boolean
  readonly defaultActive?: boolean
  readonly onActiveChange?: (active: boolean) => void
  readonly items?: readonly AnnotatorItem[]
  readonly defaultItems?: readonly AnnotatorItem[]
  readonly onItemsChange?: (items: readonly AnnotatorItem[]) => void
  readonly onPick?: (item: AnnotatorItem) => void
  readonly mode?: AnnotatorMode
  readonly interactions?: readonly AnnotatorInteraction[]
  readonly annotatable?: boolean
  readonly capture?: boolean | AnnotatorCaptureFn
  readonly showCapturePreview?: boolean
  readonly renderPopover?: (ctx: AnnotatorPopoverContext) => ReactNode
  readonly renderTrigger?: (ctx: AnnotatorTriggerContext) => ReactNode
  readonly containerRef?: RefObject<HTMLElement | null>
  readonly pierceShadowDom?: boolean
  readonly regions?: readonly AnnotatorRegion[]
  readonly hitTest?: (point: AnnotatorPoint) => AnnotatorItem | null
  readonly filter?: (el: Element) => boolean
  readonly ignoreSelector?: string
  readonly shortcut?: string | false
  readonly showToolbar?: boolean
  readonly showSelections?: boolean
  readonly density?: KumiDensity
  readonly labels?: Partial<AnnotatorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<AnnotatorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
