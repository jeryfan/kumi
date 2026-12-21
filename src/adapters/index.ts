// Private barrel for internal third-party UI adapters (never re-export from src/index.ts or package.json).
export { ContextMenuAdapter, type ContextMenuAdapterProps } from './ContextMenu.js'
export { DirectionAdapter, type AdapterDirection, type DirectionAdapterProps } from './Direction.js'
export { DropdownMenuAdapter, type DropdownMenuAdapterProps } from './DropdownMenu.js'
export { IconButtonAdapter, type IconButtonAdapterProps } from './IconButton.js'
export {
  type AdapterMenuActionItem,
  type AdapterMenuItem,
  type AdapterMenuSeparator,
  type AdapterMenuSubmenuItem
} from './menuTypes.js'
export { ModalOverlayAdapter, type ModalOverlayAdapterProps } from './ModalOverlay.js'
export { PortalAdapter, type PortalAdapterProps } from './Portal.js'
export {
  PortalContainerProvider,
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer,
  type PortalContainerProviderProps
} from './PortalContext.js'
export { TooltipAdapter, TooltipProviderAdapter, type TooltipAdapterProps } from './Tooltip.js'
