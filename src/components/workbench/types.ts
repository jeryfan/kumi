// Public TypeScript contracts for @jeryfan/kumi/workbench multi-layout application shells and shared chrome blocks.
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, Ref } from 'react'

export type WorkbenchSurface = 'framed' | 'flat'

export interface WorkbenchContextValue {
  readonly surface: WorkbenchSurface
  readonly unstyled: boolean
  readonly rightPanelOpen: boolean
  readonly setRightPanelOpen: (open: boolean) => void
  readonly bottomPanelOpen: boolean
  readonly setBottomPanelOpen: (open: boolean) => void
}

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

export type WorkbenchSidebarSlot =
  | 'root'
  | 'header'
  | 'title'
  | 'headerActions'
  | 'body'
  | 'footer'
  | 'resizeHandle'
export type WorkbenchSidebarClassNames = Partial<Record<WorkbenchSidebarSlot, string>>

export interface WorkbenchSidebarLabels {
  readonly sidebar: string
  readonly resizeHandle: string
}

export interface WorkbenchSidebarProps extends Omit<
  HTMLAttributes<HTMLElement>,
  'children' | 'title'
> {
  readonly open?: boolean
  readonly defaultOpen?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly width?: number
  readonly defaultWidth?: number
  readonly onWidthChange?: (width: number) => void
  readonly minWidth?: number
  readonly maxWidth?: number
  readonly resizable?: boolean
  readonly title?: ReactNode
  readonly headerActions?: ReactNode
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

export type WorkbenchPanelSlot =
  | 'root'
  | 'header'
  | 'headerStart'
  | 'icon'
  | 'title'
  | 'badge'
  | 'tabs'
  | 'actions'
  | 'closeButton'
  | 'body'
  | 'footer'
export type WorkbenchPanelClassNames = Partial<Record<WorkbenchPanelSlot, string>>

export interface WorkbenchPanelLabels {
  readonly panel: string
  readonly close: string
}

export interface WorkbenchPanelProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  readonly title?: ReactNode
  readonly icon?: ReactNode
  readonly badge?: ReactNode
  readonly tabs?: ReactNode
  readonly actions?: ReactNode
  readonly header?: ReactNode
  readonly footer?: ReactNode
  readonly onClose?: () => void
  readonly closeLabel?: string
  readonly ariaLabel?: string
  readonly labels?: Partial<WorkbenchPanelLabels>
  readonly unstyled?: boolean
  readonly classNames?: WorkbenchPanelClassNames
  readonly ref?: Ref<HTMLElement>
}

export type WorkbenchStatusBarSlot = 'root' | 'leading' | 'center' | 'trailing'
export type WorkbenchStatusBarClassNames = Partial<Record<WorkbenchStatusBarSlot, string>>

export interface WorkbenchStatusBarLabels {
  readonly statusBar: string
}

export interface WorkbenchStatusBarProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  readonly leading?: ReactNode
  readonly center?: ReactNode
  readonly trailing?: ReactNode
  readonly ariaLabel?: string
  readonly labels?: Partial<WorkbenchStatusBarLabels>
  readonly unstyled?: boolean
  readonly classNames?: WorkbenchStatusBarClassNames
  readonly ref?: Ref<HTMLElement>
}

export type WorkbenchStatusBarTone = 'default' | 'muted' | 'info' | 'success' | 'warning' | 'danger'

export interface WorkbenchStatusBarItemProps extends HTMLAttributes<HTMLSpanElement> {
  readonly icon?: ReactNode
  readonly tone?: WorkbenchStatusBarTone
  readonly unstyled?: boolean
  readonly ref?: Ref<HTMLSpanElement>
}

export interface WorkbenchStatusBarButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly icon?: ReactNode
  readonly active?: boolean
  readonly tone?: WorkbenchStatusBarTone
  readonly unstyled?: boolean
  readonly ref?: Ref<HTMLButtonElement>
}

export interface WorkbenchLabels {
  readonly rightPanel: string
  readonly rightPanelResizeHandle: string
  readonly bottomPanel: string
  readonly bottomPanelResizeHandle: string
}

export type TabbedWorkbenchSlot =
  | 'root'
  | 'topBar'
  | 'body'
  | 'rail'
  | 'sidebar'
  | 'main'
  | 'aside'
  | 'bottomPanel'
  | 'bottomResizeHandle'
  | 'rightPanel'
  | 'rightResizeHandle'
  | 'statusBar'
export type TabbedWorkbenchClassNames = Partial<Record<TabbedWorkbenchSlot, string>>

export interface TabbedWorkbenchProps extends HTMLAttributes<HTMLDivElement> {
  readonly topBar?: ReactNode
  readonly rail?: ReactNode
  readonly sidebar?: ReactNode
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
  readonly bottomPanel?: ReactNode
  readonly bottomPanelOpen?: boolean
  readonly defaultBottomPanelOpen?: boolean
  readonly onBottomPanelOpenChange?: (open: boolean) => void
  readonly bottomPanelHeight?: number
  readonly defaultBottomPanelHeight?: number
  readonly onBottomPanelHeightChange?: (height: number) => void
  readonly bottomPanelMinHeight?: number
  readonly bottomPanelMaxHeight?: number
  readonly bottomPanelResizable?: boolean
  readonly bottomPanelResizeLabel?: string
  readonly bottomPanelLabel?: string
  readonly labels?: Partial<WorkbenchLabels>
  readonly statusBar?: ReactNode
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
  | 'bottomPanel'
  | 'bottomResizeHandle'
  | 'rightPanel'
  | 'rightResizeHandle'
  | 'statusBar'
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
  readonly bottomPanel?: ReactNode
  readonly bottomPanelOpen?: boolean
  readonly defaultBottomPanelOpen?: boolean
  readonly onBottomPanelOpenChange?: (open: boolean) => void
  readonly bottomPanelHeight?: number
  readonly defaultBottomPanelHeight?: number
  readonly onBottomPanelHeightChange?: (height: number) => void
  readonly bottomPanelMinHeight?: number
  readonly bottomPanelMaxHeight?: number
  readonly bottomPanelResizable?: boolean
  readonly bottomPanelResizeLabel?: string
  readonly bottomPanelLabel?: string
  readonly labels?: Partial<WorkbenchLabels>
  readonly statusBar?: ReactNode
  readonly surface?: WorkbenchSurface
  readonly unstyled?: boolean
  readonly classNames?: SidebarWorkbenchClassNames
  readonly ref?: Ref<HTMLDivElement>
}
