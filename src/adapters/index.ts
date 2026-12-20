// Private barrel for internal third-party UI adapters (never re-export from src/index.ts or package.json).
export { DirectionAdapter, type AdapterDirection, type DirectionAdapterProps } from './Direction.js'
export { IconButtonAdapter, type IconButtonAdapterProps } from './IconButton.js'
export {
  PortalContainerProvider,
  resolveAdapterPortalTarget,
  useAdapterPortalContainer,
  type AdapterPortalContainer,
  type PortalContainerProviderProps
} from './PortalContext.js'
export { TooltipAdapter, TooltipProviderAdapter, type TooltipAdapterProps } from './Tooltip.js'
