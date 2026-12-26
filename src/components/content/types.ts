// Public TypeScript contracts for @jeryfan/kumi/content (normal & advanced workspace content container). Never imports private adapters or utils.
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type ContentSurface = 'default' | 'subtle' | 'transparent'
export type ContentPadding = 'none' | 'sm' | 'md' | 'lg'
export type ContentRadius = 'none' | 'sm' | 'md' | 'lg'
export type ContentShadow = 'none' | 'sm' | 'md' | 'lg'
export type ContentResizeEdge = 'top' | 'right' | 'bottom' | 'left'

export type ContentSlot =
  | 'root'
  | 'header'
  | 'body'
  | 'inner'
  | 'footer'
  | 'loading'
  | 'dropOverlay'
  | 'resizeHandle'

export type ContentClassNames = Partial<Record<ContentSlot, string>>

export interface ContentSize {
  readonly width?: number
  readonly height?: number
}

/** Public menu item types structurally compatible with internal AdapterMenuItem (zero .d.ts leak). */
export interface ContentMenuActionItem {
  readonly type?: 'item'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly shortcut?: string
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly onSelect: () => void
}

export interface ContentMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

export interface ContentMenuSubmenuItem {
  readonly type: 'submenu'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly items: readonly ContentMenuItem[]
}

export type ContentMenuItem = ContentMenuActionItem | ContentMenuSeparator | ContentMenuSubmenuItem

export interface ContentLabels {
  readonly loading: string
  readonly dropFiles: string
  readonly contextMenu: string
  readonly resizeHandle: (edge: ContentResizeEdge) => string
}

export interface ContentContextValue {
  readonly surface: ContentSurface
  readonly active: boolean
  readonly loading: boolean
  readonly maximized: boolean
  readonly setMaximized: (next: boolean) => void
  readonly toggleMaximized: () => void
  readonly width: number | undefined
  readonly height: number | undefined
  readonly unstyled: boolean
}

export interface ContentProps extends Omit<HTMLAttributes<HTMLDivElement>, 'contextMenu'> {
  /** Surface background level (defaults to 'default'). */
  readonly surface?: ContentSurface
  /** Inner content padding scale (defaults to 'none'). */
  readonly padding?: ContentPadding
  /** Corner radius preset (defaults to 'none'). */
  readonly radius?: ContentRadius
  /** Outer elevation shadow preset (defaults to 'none'). */
  readonly shadow?: ContentShadow
  /** Adds a subtle semantic border around the container (defaults to false). */
  readonly bordered?: boolean
  /** Enables scoped overflow scrolling with overscroll containment (defaults to true). */
  readonly scrollable?: boolean
  /** Optional centered maximum measure for reading/form layouts inside the body. */
  readonly maxWidth?: number | string
  /** Optional sticky header band rendered above the scrollable body. */
  readonly header?: ReactNode
  /** Optional sticky footer band rendered below the scrollable body. */
  readonly footer?: ReactNode
  /** Visual active highlight for multi-region layouts (defaults to false). */
  readonly active?: boolean
  /** Static context menu items injected on right-click (default off; omitted preserves native menu). */
  readonly contextMenuItems?: readonly ContentMenuItem[]
  /** Dynamic context menu builder evaluated lazily on right-click (default off). */
  readonly getContextMenuItems?: () => readonly ContentMenuItem[]
  /** Opt-in 4-direction edge resizing: false (default), true (all 4 edges), or explicit edge list. */
  readonly resizable?: boolean | readonly ContentResizeEdge[]
  /** Controlled resized width in pixels. */
  readonly width?: number
  /** Initial uncontrolled width in pixels. */
  readonly defaultWidth?: number
  /** Fired whenever width changes via edge resizing. */
  readonly onWidthChange?: (width: number) => void
  /** Controlled resized height in pixels. */
  readonly height?: number
  /** Initial uncontrolled height in pixels. */
  readonly defaultHeight?: number
  /** Fired whenever height changes via edge resizing. */
  readonly onHeightChange?: (height: number) => void
  /** Minimum width constraint while resizing (defaults to 120). */
  readonly minWidth?: number
  /** Maximum width constraint while resizing. */
  readonly maxResizeWidth?: number
  /** Minimum height constraint while resizing (defaults to 80). */
  readonly minHeight?: number
  /** Maximum height constraint while resizing. */
  readonly maxResizeHeight?: number
  /** Fired continuously during pointer or keyboard edge resizing. */
  readonly onResize?: (size: ContentSize, edge: ContentResizeEdge) => void
  /** Fired once when a pointer resize gesture finishes or keyboard step completes. */
  readonly onResizeEnd?: (size: ContentSize, edge: ContentResizeEdge) => void
  /** Shows subtle top/bottom edge shadows while the body is scrolled away from boundaries (defaults to false). */
  readonly scrollShadow?: boolean
  /** Displays a delayed frosted-glass loading overlay and marks body content inert (defaults to false). */
  readonly loading?: boolean
  /** Custom loading overlay content replacing the default pill indicator. */
  readonly loadingContent?: ReactNode
  /** Enables maximizing the container to fill the viewport with Escape-to-restore (defaults to false). */
  readonly maximizable?: boolean
  /** Controlled maximized state. */
  readonly maximized?: boolean
  /** Initial uncontrolled maximized state (defaults to false). */
  readonly defaultMaximized?: boolean
  /** Fired when maximized state changes. */
  readonly onMaximizedChange?: (maximized: boolean) => void
  /** Enables OS file drag-and-drop highlight overlay and delivers dropped files. */
  readonly onFileDrop?: (files: readonly File[]) => void
  /** Custom drop overlay content rendered while dragging OS files over the container. */
  readonly dropContent?: ReactNode
  /** Optional English/localized UI and ARIA labels. */
  readonly labels?: Partial<ContentLabels>
  /** Strips default .kumi-* class names while keeping semantic slots, ARIA, and interactions. */
  readonly unstyled?: boolean
  /** Per-slot class overrides. */
  readonly classNames?: ContentClassNames
  readonly ref?: Ref<HTMLDivElement>
}
