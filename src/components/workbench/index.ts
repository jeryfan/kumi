// Public entry point for @jeryfan/kumi/workbench (explicit named exports only — multi-layout application shells and chrome blocks).
export { useWorkbench } from './context.js'
export { SidebarWorkbench } from './SidebarWorkbench.js'
export { TabbedWorkbench } from './TabbedWorkbench.js'
export { DEFAULT_WORKBENCH_LABELS } from './useWorkbenchAuxiliaryPanels.js'
export { WorkbenchCanvas } from './WorkbenchCanvas.js'
export { DEFAULT_WORKBENCH_PANEL_LABELS, WorkbenchPanel } from './WorkbenchPanel.js'
export { DEFAULT_WORKBENCH_RAIL_LABELS, WorkbenchRail } from './WorkbenchRail.js'
export { DEFAULT_WORKBENCH_SIDEBAR_LABELS, WorkbenchSidebar } from './WorkbenchSidebar.js'
export {
  DEFAULT_WORKBENCH_STATUS_BAR_LABELS,
  WorkbenchStatusBar,
  WorkbenchStatusBarButton,
  WorkbenchStatusBarItem
} from './WorkbenchStatusBar.js'
export { WorkbenchTopBar } from './WorkbenchTopBar.js'
export type {
  SidebarWorkbenchClassNames,
  SidebarWorkbenchProps,
  SidebarWorkbenchSlot,
  TabbedWorkbenchClassNames,
  TabbedWorkbenchProps,
  TabbedWorkbenchSlot,
  WorkbenchCanvasClassNames,
  WorkbenchCanvasProps,
  WorkbenchCanvasSlot,
  WorkbenchContextValue,
  WorkbenchLabels,
  WorkbenchPanelClassNames,
  WorkbenchPanelLabels,
  WorkbenchPanelProps,
  WorkbenchPanelSlot,
  WorkbenchRailClassNames,
  WorkbenchRailFooterItem,
  WorkbenchRailItem,
  WorkbenchRailLabels,
  WorkbenchRailProps,
  WorkbenchRailSlot,
  WorkbenchSidebarClassNames,
  WorkbenchSidebarLabels,
  WorkbenchSidebarProps,
  WorkbenchSidebarSlot,
  WorkbenchStatusBarButtonProps,
  WorkbenchStatusBarClassNames,
  WorkbenchStatusBarItemProps,
  WorkbenchStatusBarLabels,
  WorkbenchStatusBarProps,
  WorkbenchStatusBarSlot,
  WorkbenchStatusBarTone,
  WorkbenchSurface,
  WorkbenchTopBarClassNames,
  WorkbenchTopBarProps,
  WorkbenchTopBarSlot
} from './types.js'
