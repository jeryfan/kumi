// Internal L1 structurally compatible menu item types (private — never export publicly or import L2).
import type { ReactNode, RefObject } from 'react'

export type AdapterFocusTarget =
  | boolean
  | RefObject<HTMLElement | null>
  | (() => boolean | HTMLElement | null | void)

export interface AdapterMenuActionItem {
  readonly type?: 'item'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly shortcut?: string
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly active?: boolean
  readonly onSelect: () => void
}

export interface AdapterMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

export interface AdapterMenuSubmenuItem {
  readonly type: 'submenu'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly items: readonly AdapterMenuItem[]
}

export type AdapterMenuItem = AdapterMenuActionItem | AdapterMenuSeparator | AdapterMenuSubmenuItem
