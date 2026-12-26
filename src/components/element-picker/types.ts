// Public TypeScript contracts, slots, and default labels for @jeryfan/kumi/element-picker (L2 shell domain).
import type { HTMLAttributes, ReactNode, Ref, RefObject } from 'react'

export type ElementPickerMode = 'single' | 'multiple'

export interface ElementComputedSummary {
  readonly display: string
  readonly position: string
  readonly color: string
  readonly backgroundColor: string
  readonly fontSize: string
  readonly fontFamily: string
  readonly padding: string
  readonly borderRadius: string
}

export interface ElementBoundingBox {
  readonly top: number
  readonly left: number
  readonly width: number
  readonly height: number
}

export interface ElementPickItem {
  readonly id: string
  readonly selector: string
  readonly domPath: readonly string[]
  readonly tagName: string
  readonly idAttr?: string
  readonly classList: readonly string[]
  readonly textPreview: string
  readonly role?: string
  readonly ariaLabel?: string
  readonly componentHint?: string
  readonly rect: ElementBoundingBox
  readonly computedStyles: ElementComputedSummary
  readonly note?: string
  readonly element?: Element
}

export type ElementPickerSlot =
  | 'root'
  | 'trigger'
  | 'overlay'
  | 'hoverBox'
  | 'hoverBadge'
  | 'selectionBox'
  | 'selectionBadge'
  | 'notePopover'
  | 'noteInput'
  | 'toolbar'

export interface ElementPickerLabels {
  readonly triggerLabel: string
  readonly triggerActiveLabel: string
  readonly triggerAriaLabel: string
  readonly overlayLabel: string
  readonly toolbarLabel: string
  readonly toolbarHint: string
  readonly parentChildHint: string
  readonly exitHint: string
  readonly selectedCount: (count: number) => string
  readonly done: string
  readonly clear: string
  readonly cancel: string
  readonly add: string
  readonly notePopoverLabel: string
  readonly notePlaceholder: string
  readonly noteInputLabel: string
  readonly removeSelection: (index: number, label: string) => string
}

export const DEFAULT_ELEMENT_PICKER_LABELS: ElementPickerLabels = {
  triggerLabel: 'Pick element',
  triggerActiveLabel: 'Picking…',
  triggerAriaLabel: 'Toggle element picker',
  overlayLabel: 'Element picker overlay',
  toolbarLabel: 'Element picker controls',
  toolbarHint: 'Select an element',
  parentChildHint: '↑/↓ parent/child',
  exitHint: 'Esc exit',
  selectedCount: (count) => `${count} selected`,
  done: 'Done',
  clear: 'Clear',
  cancel: 'Cancel',
  add: 'Add',
  notePopoverLabel: 'Element annotation',
  notePlaceholder: 'Add instruction for this element…',
  noteInputLabel: 'Instruction for selected element',
  removeSelection: (index, label) => `Remove selection ${index}: ${label}`
}

export interface ElementPickerPoint {
  readonly x: number
  readonly y: number
}

export interface ElementPickerTriggerContext {
  readonly active: boolean
  readonly toggle: () => void
  readonly count: number
}

export interface ElementPickerPopoverContext {
  readonly item: ElementPickItem
  readonly note: string
  readonly setNote: (next: string) => void
  readonly submit: (noteOverride?: string) => void
  readonly cancel: () => void
}

export interface ExtractElementSnapshotOptions {
  readonly root?: Element | null
  readonly note?: string
  readonly id?: string
}

export interface FindPickableTargetOptions {
  readonly root?: Element | null
  readonly filter?: (el: Element) => boolean
  readonly ignoreSelector?: string
  readonly doc?: Document
  readonly pierceShadowDom?: boolean
}

export interface WalkDomHierarchyOptions {
  readonly ignoreSelector?: string
  readonly preferredChild?: Element | null
  readonly pierceShadowDom?: boolean
}

export interface ElementPickerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly active?: boolean
  readonly defaultActive?: boolean
  readonly onActiveChange?: (active: boolean) => void
  readonly mode?: ElementPickerMode
  readonly selected?: readonly ElementPickItem[]
  readonly defaultSelected?: readonly ElementPickItem[]
  readonly onSelectedChange?: (items: readonly ElementPickItem[]) => void
  readonly onPick?: (item: ElementPickItem) => void
  readonly annotatable?: boolean
  readonly containerRef?: RefObject<HTMLElement | null>
  readonly filter?: (el: Element) => boolean
  readonly ignoreSelector?: string
  readonly pierceShadowDom?: boolean
  readonly hitTest?: (point: ElementPickerPoint) => ElementPickItem | null
  readonly shortcut?: string | false
  readonly showToolbar?: boolean
  readonly showSelections?: boolean
  readonly renderTrigger?: (ctx: ElementPickerTriggerContext) => ReactNode
  readonly renderPopover?: (ctx: ElementPickerPopoverContext) => ReactNode
  readonly labels?: Partial<ElementPickerLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<ElementPickerSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
