// Public TypeScript contracts for TabGroup (Phases 1–3). Never imports private adapters or utils.
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type TabGroupSlot =
  | 'root'
  | 'bar'
  | 'list'
  | 'tab'
  | 'tabStatus'
  | 'tabClose'
  | 'viewport'
  | 'panel'
  | 'panelLoading'
  | 'empty'

export type TabGroupClassNames = Partial<Record<TabGroupSlot, string>>

export type TabStatus = 'idle' | 'loading' | 'running' | 'error'
export type TabGroupVariant = 'pill' | 'underline' | 'chrome'
export type TabGroupSize = 'sm' | 'md' | 'lg'
export type TabGroupOrientation = 'horizontal' | 'vertical'
export type TabBarVisibility = 'always' | 'non-empty' | 'multiple' | 'never'
export type TabOverflowMode = 'scroll' | 'shrink'
export type TabActionsButtonMode = 'auto' | 'always' | 'never'
export type TabCloseButtonVisibility = 'auto' | 'always' | 'active' | 'hover'

export interface TabPointerPayload {
  readonly clientX: number
  readonly clientY: number
  readonly nativeEvent: globalThis.PointerEvent
}

export interface TabRenderState {
  readonly active: boolean
  readonly pinned: boolean
  readonly preview: boolean
  readonly dirty: boolean
  readonly status: TabStatus
}

export interface TabItem<TParams = unknown> {
  readonly id: string
  readonly title: string
  readonly type?: string
  readonly icon?: ReactNode | ((state: TabRenderState) => ReactNode)
  readonly subtitle?: string
  readonly tooltip?: ReactNode
  readonly badge?: ReactNode
  readonly pinned?: boolean
  readonly preview?: boolean
  readonly dirty?: boolean
  readonly closable?: boolean
  readonly renameable?: boolean
  readonly disabled?: boolean
  readonly status?: TabStatus
  /** Explicitly opt into shell-managed content loading overlay (defaults to false). */
  readonly loadingOverlay?: boolean
  readonly keepAlive?: boolean
  readonly params?: TParams
}

/** Public menu item types structurally compatible with internal AdapterMenuItem (zero .d.ts leak). */
export interface TabMenuActionItem {
  readonly type?: 'item'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly shortcut?: string
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly onSelect: () => void
}

export interface TabMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

export interface TabMenuSubmenuItem {
  readonly type: 'submenu'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly items: readonly TabMenuItem[]
}

export type TabMenuItem = TabMenuActionItem | TabMenuSeparator | TabMenuSubmenuItem

export interface TabMenuResult {
  readonly placement?: 'before' | 'after' | 'replace'
  readonly items: readonly TabMenuItem[]
}

export interface TabGroupLabels {
  readonly tabList: string
  readonly closeTab: (title: string) => string
  readonly pinTab: string
  readonly unpinTab: string
  readonly keepOpen: string
  readonly rename: string
  readonly duplicate: string
  readonly close: string
  readonly closeOthers: string
  readonly closeToRight: string
  readonly closeAll: string
  readonly reopenClosed: string
  readonly overflowMenu: string
  readonly scrollPrevious?: string
  readonly scrollNext?: string
  readonly moreActions: string
  readonly newTab: string
  readonly newTabMenu: string
  readonly searchTabsPlaceholder: string
  readonly noMatchingTabs: string
  readonly loading: string
  readonly running: string
  readonly error: string
}

export interface TabInstance<TParams = unknown> extends Omit<TabItem<TParams>, 'params'> {
  readonly type: string
  readonly params: TParams
  readonly createdAt: number
}

export interface TabInstanceActions<TParams> {
  close(): Promise<boolean>
  pin(pinned?: boolean): void
  keepOpen(): void
  rename(title: string): void
  setDirty(dirty: boolean): void
  setStatus(status: TabStatus): void
  updateParams(updater: (prev: TParams) => TParams): void
}

export interface TabControllerSnapshot {
  readonly tabs: readonly TabInstance<unknown>[]
  readonly activeId: string | null
  readonly canUndoClose: boolean
}

/** Covariant non-generic UI handle consumed by <TabGroup> / <TabGroup.Root> under strictFunctionTypes. */
export interface TabControllerHandle {
  getSnapshot(): TabControllerSnapshot
  getServerSnapshot(): TabControllerSnapshot
  subscribe(listener: () => void): () => void
  activate(id: string | null): void
  close(id: string): Promise<boolean>
  closeOthers(id: string): Promise<void>
  closeToRight(id: string): Promise<void>
  closeAll(): Promise<void>
  pin(id: string): void
  unpin(id: string): void
  keepOpen(id: string): void
  rename(id: string, title: string): void
  setDirty(id: string, dirty: boolean): void
  setStatus(id: string, status: TabStatus): void
  reorder(fromIndex: number, toIndex: number): void
  undoClose(): TabInstance<unknown> | null
  serialize(): string
  deserialize(raw: string): boolean
}

export interface TabOpenOptions {
  readonly id?: string
  readonly title?: string
  readonly preview?: boolean
  readonly pinned?: boolean
  readonly status?: TabStatus
  readonly loadingOverlay?: boolean
}

export type TabOpenInput<TMap extends object, K extends keyof TMap & string> = string extends K
  ? TabOpenOptions & { readonly type?: K; readonly params?: TMap[K] }
  : undefined extends TMap[K]
    ? TabOpenOptions & { readonly type: K; readonly params?: TMap[K] }
    : TabOpenOptions & { readonly type: K; readonly params: TMap[K] }

export interface TabController<
  TMap extends object = Record<string, unknown>
> extends TabControllerHandle {
  open<K extends keyof TMap & string>(input: TabOpenInput<TMap, K>): TabInstance<TMap[K]>
  updateParams<K extends keyof TMap & string>(id: string, updater: (prev: TMap[K]) => TMap[K]): void
}

export interface TabTypeDefinition<TMap extends object, K extends keyof TMap & string> {
  readonly title: string | ((params: TMap[K]) => string)
  readonly subtitle?: string | ((params: TMap[K]) => string | undefined)
  readonly icon?: ReactNode | ((params: TMap[K], state: TabRenderState) => ReactNode)
  readonly dedupeKey?: (params: TMap[K]) => string | null
  readonly closable?: boolean
  readonly renameable?: boolean
  readonly keepAlive?: boolean
  readonly loadingOverlay?: boolean
  readonly onBeforeClose?: (tab: TabInstance<TMap[K]>) => boolean | Promise<boolean>
  readonly getMenuItems?: (
    tab: TabInstance<TMap[K]>,
    actions: TabInstanceActions<TMap[K]>
  ) => TabMenuResult | readonly TabMenuItem[]
  readonly renderHoverPreview?: (tab: TabInstance<TMap[K]>) => ReactNode
  readonly render: (ctx: {
    readonly tab: TabInstance<TMap[K]>
    readonly active: boolean
    readonly visible: boolean
    readonly actions: TabInstanceActions<TMap[K]>
    readonly controller: TabController<TMap>
  }) => ReactNode
}

export interface TabRegistry<TMap extends object = Record<string, unknown>> {
  register<K extends keyof TMap & string>(
    type: K,
    definition: TabTypeDefinition<TMap, K>
  ): TabRegistry<TMap>
}

export interface TabGroupSharedProps<TParams = unknown> extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'contextMenu'
> {
  readonly variant?: TabGroupVariant
  readonly size?: TabGroupSize
  readonly orientation?: TabGroupOrientation
  readonly overflowMode?: TabOverflowMode
  readonly pinnedCompact?: boolean
  readonly windowDragRegion?: boolean
  readonly barVisibility?: TabBarVisibility
  readonly keepAlive?: boolean
  readonly loadingOverlay?: boolean
  readonly leading?: ReactNode
  readonly inlineTrailing?: ReactNode
  readonly trailing?: ReactNode
  readonly emptyState?: ReactNode
  readonly onNewTab?: () => void
  /** Static menu items rendered from the built-in `+` button dropdown menu. */
  readonly newTabMenuItems?: readonly TabMenuItem[]
  /** Dynamic menu item builder evaluated lazily when opening the built-in `+` button dropdown menu. */
  readonly getNewTabMenuItems?: () => readonly TabMenuItem[]
  /** Explicitly show or hide the built-in `+` button (auto-shown when newTabMenuItems or getNewTabMenuItems is provided). */
  readonly newTabButton?: boolean
  /** Whether the final remaining tab can be closed (defaults to true). */
  readonly allowCloseLast?: boolean
  /** Edge-triggered: fires only when tab count transitions from > 0 to 0. */
  readonly onEmpty?: () => void
  /** Enables tab right-click menu (default true; false preserves native browser contextmenu). */
  readonly contextMenu?: boolean
  /** Trailing active-tab actions button mode (default 'auto': shown on coarse pointer or contextMenu=false). */
  readonly actionsButton?: TabActionsButtonMode
  /** Custom icon replacing the default bar-level actions (⋯) icon when actionsButton is visible. */
  readonly actionsButtonIcon?: ReactNode
  /** Controls when closable tabs reveal their close button (default 'auto'). */
  readonly closeButtonVisibility?: TabCloseButtonVisibility
  /** Trailing per-tab button behavior: 'close' (default) closes the tab, 'menu' opens the tab's action dropdown menu. */
  readonly tabAction?: 'close' | 'menu'
  /** Custom icon replacing the default close (×) icon when tabAction is 'close'. */
  readonly closeIcon?: ReactNode
  /** Custom icon replacing the default menu (⋯) icon when tabAction is 'menu'. */
  readonly tabActionIcon?: ReactNode
  /** Fully custom per-tab trailing action renderer overriding the built-in close/menu button. */
  readonly renderTabAction?: (tab: TabItem<TParams>, state: TabRenderState) => ReactNode
  readonly getMenuItems?: (tab: TabItem<TParams>) => TabMenuResult | readonly TabMenuItem[]
  readonly renderTab?: (tab: TabItem<TParams>, state: TabRenderState) => ReactNode
  readonly renderStatusIndicator?: (ctx: {
    readonly status: TabStatus
    readonly tab: TabItem<TParams>
  }) => ReactNode
  readonly renderLoading?: (ctx: { readonly tab: TabItem<TParams> }) => ReactNode
  readonly renderHoverPreview?: (tab: TabItem<TParams>) => ReactNode
  readonly labels?: Partial<TabGroupLabels>
  readonly unstyled?: boolean
  readonly classNames?: TabGroupClassNames
  readonly ref?: Ref<HTMLDivElement>
}

export interface TabGroupDeclarativeProps<TParams = unknown> extends TabGroupSharedProps<TParams> {
  readonly controller?: never
  readonly items: readonly TabItem<TParams>[]
  readonly activeId?: string | null
  readonly defaultActiveId?: string | null
  readonly onActiveIdChange?: (id: string | null) => void
  readonly onClose?: (id: string) => void | Promise<void>
  readonly onCloseMany?: (ids: readonly string[]) => void | Promise<void>
  readonly onBeforeClose?: (tab: TabItem<TParams>) => boolean | Promise<boolean>
  readonly onPinChange?: (id: string, pinned: boolean) => void
  readonly onKeepOpen?: (id: string) => void
  readonly onRename?: (id: string, nextTitle: string) => void
  readonly onDuplicate?: (tab: TabItem<TParams>) => void
  /** When provided, action menu shows Reopen Closed Tab. */
  readonly onReopenClosed?: () => void
  readonly renderContent?: (
    tab: TabItem<TParams>,
    state: { readonly active: boolean; readonly visible: boolean }
  ) => ReactNode
}

export interface TabGroupControllerProps extends TabGroupSharedProps<unknown> {
  readonly controller: TabControllerHandle
  readonly items?: never
  readonly renderContent?: (
    tab: TabItem<unknown>,
    state: { readonly active: boolean; readonly visible: boolean }
  ) => ReactNode
}

export type TabGroupProps<TParams = unknown> =
  | TabGroupDeclarativeProps<TParams>
  | TabGroupControllerProps

export interface TabGroupRootProps {
  readonly controller: TabControllerHandle
  /** Whether the final remaining tab can be closed (defaults to controller setting or true). */
  readonly allowCloseLast?: boolean
  readonly onEmpty?: () => void
  readonly labels?: Partial<TabGroupLabels>
  readonly unstyled?: boolean
  readonly classNames?: TabGroupClassNames
  readonly children: ReactNode
}

export interface TabGroupBarProps
  extends
    Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'contextMenu'>,
    Pick<
      TabGroupSharedProps<unknown>,
      | 'variant'
      | 'size'
      | 'orientation'
      | 'overflowMode'
      | 'pinnedCompact'
      | 'windowDragRegion'
      | 'barVisibility'
      | 'leading'
      | 'inlineTrailing'
      | 'trailing'
      | 'onNewTab'
      | 'newTabMenuItems'
      | 'getNewTabMenuItems'
      | 'newTabButton'
      | 'contextMenu'
      | 'actionsButton'
      | 'actionsButtonIcon'
      | 'closeButtonVisibility'
      | 'tabAction'
      | 'closeIcon'
      | 'tabActionIcon'
      | 'renderTabAction'
      | 'getMenuItems'
      | 'renderTab'
      | 'renderStatusIndicator'
      | 'renderHoverPreview'
      | 'ref'
    > {}

export interface TabGroupViewportProps
  extends
    Omit<HTMLAttributes<HTMLDivElement>, 'children'>,
    Pick<
      TabGroupSharedProps<unknown>,
      'keepAlive' | 'loadingOverlay' | 'emptyState' | 'renderLoading' | 'ref'
    > {
  readonly renderContent?: (
    tab: TabItem<unknown>,
    state: { readonly active: boolean; readonly visible: boolean }
  ) => ReactNode
}

/** Phase 3 optional subpath @jeryfan/kumi/tab-group/dnd sortable tab bar contract. */
export interface SortableTabBarProps extends TabGroupBarProps {
  readonly dndGroupId?: string
  readonly crossPinnedBoundary?: 'forbid' | 'auto-pin'
  readonly onTearOut?: (tab: TabItem<unknown>, pointer: TabPointerPayload) => void
  readonly onExternalDrop?: (dataTransfer: DataTransfer, targetIndex: number) => void
}
