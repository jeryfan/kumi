// Private barrel for internal third-party UI adapters (never re-export from src/index.ts or package.json).
export {
  copyTextToClipboard,
  prefersReducedMotion,
  useIsomorphicLayoutEffect,
  VISUALLY_HIDDEN_STYLE
} from './clientUtils.js'
export {
  ContextMenuAdapter,
  type AdapterVirtualAnchor,
  type ContextMenuAdapterProps
} from './ContextMenu.js'
export {
  DirectionAdapter,
  useAdapterDirection,
  type AdapterDirection,
  type DirectionAdapterProps
} from './Direction.js'
export { hasVisibleBlockingPopup, resolveEffectiveDirection } from './dom.js'
export { DropdownMenuAdapter, type DropdownMenuAdapterProps } from './DropdownMenu.js'
export { IconButtonAdapter, type IconButtonAdapterProps } from './IconButton.js'
export {
  type AdapterFocusTarget,
  type AdapterMenuActionItem,
  type AdapterMenuItem,
  type AdapterMenuSeparator,
  type AdapterMenuSubmenuItem
} from './menuTypes.js'
export {
  ModalOverlayAdapter,
  type ModalOverlayAdapterProps,
  type ModalOverlayOpenChangeDetails
} from './ModalOverlay.js'
export { PopoverAdapter, type PopoverAdapterProps } from './Popover.js'
export { PortalAdapter, type PortalAdapterProps } from './Portal.js'
export {
  PortalContainerProvider,
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer,
  type PortalContainerProviderProps
} from './PortalContext.js'
export { SelectAdapter, type AdapterSelectOption, type SelectAdapterProps } from './Select.js'
export { SliderAdapter, type SliderAdapterProps } from './Slider.js'
export { SwitchAdapter, type SwitchAdapterProps } from './Switch.js'
export { TooltipAdapter, TooltipProviderAdapter, type TooltipAdapterProps } from './Tooltip.js'
