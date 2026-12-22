// Public entry point for @jeryfan/kumi/tab-group (explicit named exports only, zero @dnd-kit dependencies).
export { TabBar } from './TabBar.js'
export { TabGroup, TabGroupRoot, type TabGroupComponent } from './TabGroup.js'
export { TabViewport } from './TabViewport.js'
export {
  createTabController,
  type CreateTabControllerOptions,
  type InitialTabInput
} from './controller.js'
export { DEFAULT_TAB_GROUP_LABELS } from './labels.js'
export { createTabRegistry } from './registry.js'
export { useTabShortcuts, type UseTabShortcutsOptions } from './shortcuts.js'
export type {
  SortableTabBarProps,
  TabActionsButtonMode,
  TabBarVisibility,
  TabCloseButtonVisibility,
  TabController,
  TabControllerHandle,
  TabControllerSnapshot,
  TabGroupBarProps,
  TabGroupClassNames,
  TabGroupControllerProps,
  TabGroupDeclarativeProps,
  TabGroupLabels,
  TabGroupOrientation,
  TabGroupProps,
  TabGroupRootProps,
  TabGroupSharedProps,
  TabGroupSize,
  TabGroupSlot,
  TabGroupVariant,
  TabGroupViewportProps,
  TabInstance,
  TabInstanceActions,
  TabItem,
  TabMenuActionItem,
  TabMenuItem,
  TabMenuResult,
  TabMenuSeparator,
  TabMenuSubmenuItem,
  TabOpenInput,
  TabOpenOptions,
  TabOverflowMode,
  TabPointerPayload,
  TabRegistry,
  TabRenderState,
  TabStatus,
  TabTypeDefinition
} from './types.js'
