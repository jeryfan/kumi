// Internal hook sharing rightPanel and bottomPanel open state and resize behavior across workbench shells (private).
import { useCallback, useState } from 'react'
import type { WorkbenchLabels } from './types.js'
import {
  useResizablePane,
  useResizableVerticalPane,
  type UseResizablePaneResult,
  type UseResizableVerticalPaneResult
} from './useResizablePane.js'

export const DEFAULT_RIGHT_PANEL_WIDTH = 340
export const DEFAULT_RIGHT_PANEL_MIN_WIDTH = 260
export const DEFAULT_RIGHT_PANEL_MAX_WIDTH = 560
export const DEFAULT_RIGHT_PANEL_RESIZE_LABEL = 'Resize right panel'
export const DEFAULT_RIGHT_PANEL_LABEL = 'Right panel'

export const DEFAULT_BOTTOM_PANEL_HEIGHT = 200
export const DEFAULT_BOTTOM_PANEL_MIN_HEIGHT = 120
export const DEFAULT_BOTTOM_PANEL_MAX_HEIGHT = 480
export const DEFAULT_BOTTOM_PANEL_RESIZE_LABEL = 'Resize bottom panel'
export const DEFAULT_BOTTOM_PANEL_LABEL = 'Bottom panel'

export const DEFAULT_WORKBENCH_LABELS: WorkbenchLabels = {
  rightPanel: DEFAULT_RIGHT_PANEL_LABEL,
  rightPanelResizeHandle: DEFAULT_RIGHT_PANEL_RESIZE_LABEL,
  bottomPanel: DEFAULT_BOTTOM_PANEL_LABEL,
  bottomPanelResizeHandle: DEFAULT_BOTTOM_PANEL_RESIZE_LABEL
}

export interface UseWorkbenchAuxiliaryPanelsOptions {
  readonly hasRightPanel: boolean
  readonly rightPanelOpen: boolean | undefined
  readonly defaultRightPanelOpen: boolean
  readonly onRightPanelOpenChange: ((open: boolean) => void) | undefined
  readonly rightPanelWidth: number | undefined
  readonly defaultRightPanelWidth: number
  readonly onRightPanelWidthChange: ((width: number) => void) | undefined
  readonly rightPanelMinWidth: number
  readonly rightPanelMaxWidth: number
  readonly rightPanelResizable: boolean
  readonly hasBottomPanel: boolean
  readonly bottomPanelOpen: boolean | undefined
  readonly defaultBottomPanelOpen: boolean
  readonly onBottomPanelOpenChange: ((open: boolean) => void) | undefined
  readonly bottomPanelHeight: number | undefined
  readonly defaultBottomPanelHeight: number
  readonly onBottomPanelHeightChange: ((height: number) => void) | undefined
  readonly bottomPanelMinHeight: number
  readonly bottomPanelMaxHeight: number
  readonly bottomPanelResizable: boolean
}

export interface UseWorkbenchAuxiliaryPanelsResult {
  readonly showRightPanel: boolean
  readonly setRightPanelOpen: (open: boolean) => void
  readonly rightPane: UseResizablePaneResult
  readonly showBottomPanel: boolean
  readonly setBottomPanelOpen: (open: boolean) => void
  readonly bottomPane: UseResizableVerticalPaneResult
}

export function useWorkbenchAuxiliaryPanels({
  hasRightPanel,
  rightPanelOpen: controlledRightPanelOpen,
  defaultRightPanelOpen,
  onRightPanelOpenChange,
  rightPanelWidth: controlledRightPanelWidth,
  defaultRightPanelWidth,
  onRightPanelWidthChange,
  rightPanelMinWidth,
  rightPanelMaxWidth,
  rightPanelResizable,
  hasBottomPanel,
  bottomPanelOpen: controlledBottomPanelOpen,
  defaultBottomPanelOpen,
  onBottomPanelOpenChange,
  bottomPanelHeight: controlledBottomPanelHeight,
  defaultBottomPanelHeight,
  onBottomPanelHeightChange,
  bottomPanelMinHeight,
  bottomPanelMaxHeight,
  bottomPanelResizable
}: UseWorkbenchAuxiliaryPanelsOptions): UseWorkbenchAuxiliaryPanelsResult {
  const [uncontrolledRightPanelOpen, setUncontrolledRightPanelOpen] =
    useState<boolean>(defaultRightPanelOpen)
  const isRightPanelOpen =
    controlledRightPanelOpen !== undefined ? controlledRightPanelOpen : uncontrolledRightPanelOpen
  const showRightPanel = hasRightPanel && isRightPanelOpen

  const setRightPanelOpen = useCallback(
    (next: boolean) => {
      if (controlledRightPanelOpen === undefined) {
        setUncontrolledRightPanelOpen(next)
      }
      onRightPanelOpenChange?.(next)
    },
    [controlledRightPanelOpen, onRightPanelOpenChange]
  )

  const [uncontrolledBottomPanelOpen, setUncontrolledBottomPanelOpen] =
    useState<boolean>(defaultBottomPanelOpen)
  const isBottomPanelOpen =
    controlledBottomPanelOpen !== undefined
      ? controlledBottomPanelOpen
      : uncontrolledBottomPanelOpen
  const showBottomPanel = hasBottomPanel && isBottomPanelOpen

  const setBottomPanelOpen = useCallback(
    (next: boolean) => {
      if (controlledBottomPanelOpen === undefined) {
        setUncontrolledBottomPanelOpen(next)
      }
      onBottomPanelOpenChange?.(next)
    },
    [controlledBottomPanelOpen, onBottomPanelOpenChange]
  )

  const rightPane = useResizablePane({
    active: showRightPanel && rightPanelResizable,
    edge: 'start',
    width: controlledRightPanelWidth,
    defaultWidth: defaultRightPanelWidth,
    minWidth: rightPanelMinWidth,
    maxWidth: rightPanelMaxWidth,
    onWidthChange: onRightPanelWidthChange
  })

  const bottomPane = useResizableVerticalPane({
    active: showBottomPanel && bottomPanelResizable,
    edge: 'top',
    size: controlledBottomPanelHeight,
    defaultSize: defaultBottomPanelHeight,
    minSize: bottomPanelMinHeight,
    maxSize: bottomPanelMaxHeight,
    onSizeChange: onBottomPanelHeightChange
  })

  return {
    showRightPanel,
    setRightPanelOpen,
    rightPane,
    showBottomPanel,
    setBottomPanelOpen,
    bottomPane
  }
}
