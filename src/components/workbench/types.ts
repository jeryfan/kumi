// Public TypeScript contracts for @jeryfan/kumi/workbench multi-layout application shells and shared chrome blocks.
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type WorkbenchSurface = 'framed' | 'flat'

export interface WorkbenchRailItem {
  readonly id: string
  readonly label: string
  readonly icon: ReactNode
  readonly badge?: ReactNode
  readonly disabled?: boolean
  readonly title?: string
}

export interface WorkbenchRailFooterItem extends WorkbenchRailItem {
  readonly active?: boolean
  readonly onSelect?: () => void
}

export type WorkbenchRailSlot =
  | 'root'
  | 'header'
  | 'nav'
  | 'item'
  | 'itemIcon'
  | 'itemBadge'
  | 'footer'
export type WorkbenchRailClassNames = Partial<Record<WorkbenchRailSlot, string>>

export interface WorkbenchRailLabels {
  readonly navigation: string
}

export interface WorkbenchRailProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  readonly items: readonly WorkbenchRailItem[]
  readonly activeId?: string | null
  readonly defaultActiveId?: string | null
  readonly onActiveIdChange?: (id: string) => void
  readonly header?: ReactNode
  readonly footer?: ReactNode
  readonly footerItems?: readonly WorkbenchRailFooterItem[]
  readonly activeFooterId?: string | null
  readonly onFooterItemClick?: (id: string) => void
  readonly showTooltips?: boolean
  readonly ariaLabel?: string
  readonly labels?: Partial<WorkbenchRailLabels>
  readonly unstyled?: boolean
  readonly classNames?: WorkbenchRailClassNames
  readonly ref?: Ref<HTMLElement>
}

export type WorkbenchSidebarSlot = 'root' | 'header' | 'body' | 'footer' | 'resizeHandle'
export type WorkbenchSidebarClassNames = Partial<Record<WorkbenchSidebarSlot, string>>

export interface WorkbenchSidebarLabels {
  readonly sidebar: string
  readonly resizeHandle: string
}

export interface WorkbenchSidebarProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  readonly open?: boolean
  readonly width?: number
  readonly defaultWidth?: number
  readonly onWidthChange?: (width: number) => void
  readonly minWidth?: number
  readonly maxWidth?: number
  readonly resizable?: boolean
  readonly header?: ReactNode
  readonly footer?: ReactNode
  readonly children?: ReactNode
  readonly ariaLabel?: string
  readonly resizeLabel?: string
  readonly labels?: Partial<WorkbenchSidebarLabels>
  readonly unstyled?: boolean
  readonly classNames?: WorkbenchSidebarClassNames
  readonly ref?: Ref<HTMLElement>
}

export type WorkbenchTopBarSlot = 'root' | 'leading' | 'center' | 'trailing'
export type WorkbenchTopBarClassNames = Partial<Record<WorkbenchTopBarSlot, string>>

export interface WorkbenchTopBarProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  readonly leading?: ReactNode
  readonly center?: ReactNode
  readonly trailing?: ReactNode
  readonly windowDragRegion?: boolean
  readonly unstyled?: boolean
  readonly classNames?: WorkbenchTopBarClassNames
  readonly ref?: Ref<HTMLElement>
}

export type WorkbenchCanvasSlot = 'root' | 'frame' | 'header' | 'body'
export type WorkbenchCanvasClassNames = Partial<Record<WorkbenchCanvasSlot, string>>

export interface WorkbenchCanvasProps extends HTMLAttributes<HTMLElement> {
  readonly surface?: WorkbenchSurface
  readonly header?: ReactNode
  readonly unstyled?: boolean
  readonly classNames?: WorkbenchCanvasClassNames
  readonly ref?: Ref<HTMLElement>
}

export type TabbedWorkbenchSlot = 'root' | 'topBar' | 'body' | 'rail' | 'sidebar' | 'main' | 'aside'
export type TabbedWorkbenchClassNames = Partial<Record<TabbedWorkbenchSlot, string>>

export interface TabbedWorkbenchProps extends HTMLAttributes<HTMLDivElement> {
  readonly topBar?: ReactNode
  readonly rail?: ReactNode
  readonly sidebar?: ReactNode
  readonly aside?: ReactNode
  readonly surface?: WorkbenchSurface
  readonly unstyled?: boolean
  readonly classNames?: TabbedWorkbenchClassNames
  readonly ref?: Ref<HTMLDivElement>
}

export type SidebarWorkbenchSlot =
  | 'root'
  | 'body'
  | 'rail'
  | 'sidebar'
  | 'main'
  | 'header'
  | 'content'
  | 'aside'
  | 'rightPanel'
  | 'rightResizeHandle'
export type SidebarWorkbenchClassNames = Partial<Record<SidebarWorkbenchSlot, string>>

export interface SidebarWorkbenchProps extends HTMLAttributes<HTMLDivElement> {
  readonly rail?: ReactNode
  readonly sidebar?: ReactNode
  readonly header?: ReactNode
  readonly aside?: ReactNode
  readonly rightPanel?: ReactNode
  readonly rightPanelOpen?: boolean
  readonly defaultRightPanelOpen?: boolean
  readonly onRightPanelOpenChange?: (open: boolean) => void
  readonly rightPanelWidth?: number
  readonly defaultRightPanelWidth?: number
  readonly onRightPanelWidthChange?: (width: number) => void
  readonly rightPanelMinWidth?: number
  readonly rightPanelMaxWidth?: number
  readonly rightPanelResizable?: boolean
  readonly rightPanelResizeLabel?: string
  readonly rightPanelLabel?: string
  readonly surface?: WorkbenchSurface
  readonly unstyled?: boolean
  readonly classNames?: SidebarWorkbenchClassNames
  readonly ref?: Ref<HTMLDivElement>
}
