// Public TypeScript contracts for PanelGroup (N-ary tree nodes, constraints, controller, registry, menus, and dual-mode props).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { KumiDensity } from '../../provider/index.js'

export type PanelGroupSlot =
  | 'root'
  | 'branch'
  | 'panel'
  | 'panelHeader'
  | 'panelStatus'
  | 'panelBody'
  | 'panelLoading'
  | 'handle'
  | 'dockOverlay'
  | 'empty'

export type PanelGroupClassNames = Partial<Record<PanelGroupSlot, string>>

export type PanelOrientation = 'horizontal' | 'vertical'
export type PanelSplitEdge = 'left' | 'right' | 'top' | 'bottom'
export type PanelFocusDirection = 'left' | 'right' | 'up' | 'down'
export type PanelDropZone = PanelSplitEdge | 'center'
export type PanelVariant = 'cards' | 'hairline'
export type PanelHeaderMode = 'auto' | 'always' | 'never'
export type PanelMoreActionsButtonMode = 'auto' | 'always' | 'never'
export type PanelCloseButtonVisibility = 'auto' | 'always' | 'active' | 'hover'
export type PanelTileStrategy = 'auto-grid' | 'columns' | 'rows' | 'dwindle'
export type PanelLayoutMode = 'split' | 'grouped'
export type PanelItemStatus = 'idle' | 'loading' | 'running' | 'error'
export type PanelSize = `${number}%` | `${number}px`

export interface PanelPointerPayload {
  readonly clientX: number
  readonly clientY: number
  readonly nativeEvent: globalThis.PointerEvent
}

export interface PanelConstraints {
  readonly minSize?: PanelSize
  readonly maxSize?: PanelSize
  readonly defaultSize?: PanelSize
  readonly collapsible?: boolean
  readonly collapsedSize?: PanelSize
  readonly collapseThreshold?: PanelSize
}

export interface PanelItem<TParams = undefined> {
  readonly id: string
  readonly title: string
  readonly type?: string
  readonly icon?: ReactNode
  readonly closable?: boolean
  readonly status?: PanelItemStatus
  readonly loadingOverlay?: boolean
  readonly params?: TParams
}

export interface PanelLeafNode {
  readonly type: 'leaf'
  readonly id: string
  readonly items: readonly PanelItem<unknown>[]
  readonly activeItemId: string | null
  readonly role?: 'primary' | 'secondary'
  readonly constraints?: PanelConstraints
  readonly collapsed?: boolean
}

export interface PanelBranchNode {
  readonly type: 'branch'
  readonly id: string
  readonly orientation: PanelOrientation
  readonly children: readonly PanelNode[]
  readonly sizes: readonly number[]
}

export type PanelNode = PanelBranchNode | PanelLeafNode

export interface PanelPrimaryConfig {
  readonly panelId: string
  readonly side?: PanelSplitEdge
  readonly sizeRules?: (secondaryCount: number, containerPx: number) => PanelSize
  readonly tileStrategy?: PanelTileStrategy
  readonly defaultLayoutMode?: PanelLayoutMode
  readonly compactBreakpoint?: number
}

export interface PanelControllerSnapshot {
  readonly root: PanelNode | null
  readonly activePanelId: string | null
  readonly maximizedPanelId: string | null
  readonly layoutMode?: PanelLayoutMode
  readonly canUndo: boolean
  readonly canRedo: boolean
}

export interface PanelDropTarget {
  readonly scope: 'panel' | 'group'
  readonly targetPanelId: string | null
  readonly zone: PanelDropZone
  readonly previewRect: DOMRectReadOnly
  readonly targetPanelRect?: DOMRectReadOnly
}

export interface PanelGroupLabels {
  readonly resizeHandle: string
  readonly splitPanel: string
  readonly splitRight: string
  readonly splitDown: string
  readonly splitLeft: string
  readonly splitUp: string
  readonly groupPanels: string
  readonly ungroupPanels: string
  readonly maximizePanel: string
  readonly unmaximizePanel: string
  readonly collapsePanel: string
  readonly expandPanel: string
  readonly equalizeSizes: string
  readonly closePanel: (title: string) => string
  readonly moreActions: string
  readonly loading: string
  readonly running: string
  readonly error: string
  readonly panelTabs?: string
}

export interface PanelInstance<TParams = unknown> extends Omit<PanelItem<TParams>, 'params'> {
  readonly type: string
  readonly params: TParams
}

export interface PanelItemActions<TParams> {
  close(): void
  setStatus(status: PanelItemStatus): void
  updateParams(updater: (prev: TParams) => TParams): void
}

export interface PanelOpenBase {
  readonly id: string
  readonly title?: string
  readonly icon?: ReactNode
  readonly closable?: boolean
  readonly status?: PanelItemStatus
  readonly loadingOverlay?: boolean
}

export type PanelOpenInput<TMap extends object, K extends keyof TMap & string> = string extends K
  ? PanelOpenBase & { readonly type?: K; readonly params?: TMap[K] }
  : undefined extends TMap[K]
    ? PanelOpenBase & { readonly type: K; readonly params?: TMap[K] }
    : PanelOpenBase & { readonly type: K; readonly params: TMap[K] }

export interface PanelControllerHandle {
  getSnapshot(): PanelControllerSnapshot
  getServerSnapshot(): PanelControllerSnapshot
  subscribe(listener: () => void): () => void
  activateItem(panelId: string, itemId: string): void
  closeItem(itemId: string): void
  closePanel(panelId: string): void
  setItemStatus(itemId: string, status: PanelItemStatus): void
  resizeBranch(branchId: string, nextSizes: readonly number[]): void
  collapsePanel(panelId: string): void
  expandPanel(panelId: string): void
  toggleCollapse(panelId: string): void
  groupPanels(panelIds: readonly string[], targetPanelId?: string): void
  ungroupPanel(panelId: string, strategy?: PanelTileStrategy): void
  setLayoutMode(mode: PanelLayoutMode): void
  maximizePanel(panelId: string): void
  unmaximizePanel(): void
  swapPanels(panelAId: string, panelBId: string): void
  moveItem(fromPanelId: string, itemId: string, targetPanelId: string, zone: PanelDropZone): void
  movePanel(fromPanelId: string, targetPanelId: string, zone: PanelDropZone): void
  equalize(branchId?: string): void
  resetSizes(): void
  focusPanel(panelId: string): void
  moveFocus(direction: PanelFocusDirection): void
  hitTestDropZone(clientX: number, clientY: number): PanelDropTarget | null
  undo(): void
  redo(): void
  serialize(): string
  deserialize(raw: string): boolean
}

export interface PanelController<
  TMap extends object = Record<string, unknown>
> extends PanelControllerHandle {
  open<K extends keyof TMap & string>(input: PanelOpenInput<TMap, K>): void
  split<K extends keyof TMap & string>(
    panelId: string,
    edge: PanelSplitEdge,
    input: PanelOpenInput<TMap, K>
  ): void
}

export interface PanelTypeDefinition<TMap extends object, K extends keyof TMap & string> {
  readonly title: string | ((params: TMap[K]) => string)
  readonly icon?: ReactNode | ((params: TMap[K]) => ReactNode)
  readonly closable?: boolean
  readonly loadingOverlay?: boolean
  readonly render: (ctx: {
    readonly panel: PanelLeafNode
    readonly item: PanelInstance<TMap[K]>
    readonly active: boolean
    readonly maximized: boolean
    readonly actions: PanelItemActions<TMap[K]>
    readonly controller: PanelController<TMap>
  }) => ReactNode
}

export interface PanelRegistry<TMap extends object = Record<string, unknown>> {
  register<K extends keyof TMap & string>(
    type: K,
    definition: PanelTypeDefinition<TMap, K>
  ): PanelRegistry<TMap>
}

export interface PanelControllerOptions<TMap extends object = Record<string, unknown>> {
  readonly initialRoot?: PanelNode | null
  readonly initialActivePanelId?: string | null
  readonly initialMaximizedPanelId?: string | null
  readonly registry?: PanelRegistry<TMap>
  readonly primary?: PanelPrimaryConfig
  readonly maxHistory?: number
}

export interface PanelMenuActionItem {
  readonly type?: 'item'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly shortcut?: string
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly onSelect: () => void
}

export interface PanelMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

export interface PanelMenuSubmenuItem {
  readonly type: 'submenu'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly items: readonly PanelMenuItem[]
}

export type PanelMenuItem = PanelMenuActionItem | PanelMenuSeparator | PanelMenuSubmenuItem

export interface PanelMenuResult {
  readonly placement?: 'before' | 'after' | 'replace'
  readonly items: readonly PanelMenuItem[]
}

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  readonly id: string
  readonly defaultSize?: PanelSize
  readonly minSize?: PanelSize
  readonly maxSize?: PanelSize
  readonly collapsible?: boolean
  readonly collapsed?: boolean
  readonly defaultCollapsed?: boolean
  readonly collapsedSize?: PanelSize
  readonly collapseThreshold?: PanelSize
  readonly onCollapsedChange?: (collapsed: boolean) => void
  readonly ref?: Ref<HTMLDivElement>
}

export interface PanelHandleProps extends HTMLAttributes<HTMLDivElement> {
  readonly disabled?: boolean
  readonly ref?: Ref<HTMLDivElement>
}

export interface PanelGroupSharedProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'contextMenu' | 'draggable'
> {
  readonly variant?: PanelVariant
  readonly density?: KumiDensity
  readonly labels?: Partial<PanelGroupLabels>
  readonly unstyled?: boolean
  readonly classNames?: PanelGroupClassNames
  readonly ref?: Ref<HTMLDivElement>
}

export interface PanelGroupDeclarativeProps extends PanelGroupSharedProps {
  readonly controller?: never
  readonly orientation?: PanelOrientation
  readonly sizes?: readonly number[]
  readonly defaultSizes?: readonly number[]
  readonly onSizesChange?: (sizes: readonly number[]) => void
  readonly children: ReactNode
}

export interface PanelHeaderActionsContext {
  readonly panel: PanelLeafNode
  readonly item: PanelItem<unknown> | null
  readonly active: boolean
  readonly maximized: boolean
  readonly controller: PanelControllerHandle
}

export interface PanelGroupControllerProps extends PanelGroupSharedProps {
  readonly controller: PanelControllerHandle
  readonly headerMode?: PanelHeaderMode
  /** Controls when grouped panel tabs reveal their close button (default 'auto'). */
  readonly closeButtonVisibility?: PanelCloseButtonVisibility
  readonly draggable?: boolean
  readonly keepMounted?: boolean
  readonly loadingOverlay?: boolean
  readonly contextMenu?: boolean
  /** Controls visibility of the panel header ⋯ menu button (default 'auto': shown only when panel has non-redundant menu actions or contextMenu=false / touch). */
  readonly moreActionsButton?: PanelMoreActionsButtonMode
  /** Custom icon replacing the default panel header ⋯ button icon (e.g. vertical dots). */
  readonly moreActionsIcon?: ReactNode
  readonly getMenuItems?: (
    panel: PanelLeafNode,
    item: PanelItem<unknown> | null
  ) => PanelMenuResult | readonly PanelMenuItem[]
  readonly renderContent?: (ctx: {
    readonly panel: PanelLeafNode
    readonly item: PanelItem<unknown>
    readonly active: boolean
    readonly maximized: boolean
    readonly controller: PanelControllerHandle
  }) => ReactNode
  /** Custom trailing actions rendered inside the built-in panel header before maximize/close controls. */
  readonly renderHeaderActions?: (ctx: PanelHeaderActionsContext) => ReactNode
  readonly renderPanelHeader?: (ctx: {
    readonly panel: PanelLeafNode
    readonly active: boolean
    readonly maximized: boolean
    readonly controller: PanelControllerHandle
  }) => ReactNode
  readonly renderStatusIndicator?: (ctx: {
    readonly status: PanelItemStatus
    readonly item: PanelItem<unknown>
  }) => ReactNode
  readonly renderLoading?: (ctx: { readonly item: PanelItem<unknown> }) => ReactNode
  readonly emptyState?: ReactNode
  readonly onTearOut?: (
    panel: PanelLeafNode,
    item: PanelItem<unknown>,
    pointer: PanelPointerPayload
  ) => void
  readonly onExternalDrop?: (dataTransfer: DataTransfer, target: PanelDropTarget) => void
  readonly children?: never
}

export type PanelGroupProps = PanelGroupDeclarativeProps | PanelGroupControllerProps
