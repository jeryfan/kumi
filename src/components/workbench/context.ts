// React context sharing workbench shell surface, unstyled mode, and auxiliary panel toggle controls across child blocks.
import { createContext, useContext } from 'react'
import type { WorkbenchContextValue } from './types.js'

const NOOP_SET_PANEL_OPEN = (_open: boolean): void => {}

const DEFAULT_WORKBENCH_CONTEXT: WorkbenchContextValue = {
  surface: 'framed',
  unstyled: false,
  rightPanelOpen: false,
  setRightPanelOpen: NOOP_SET_PANEL_OPEN,
  bottomPanelOpen: false,
  setBottomPanelOpen: NOOP_SET_PANEL_OPEN
}

export const WorkbenchContext = createContext<WorkbenchContextValue>(DEFAULT_WORKBENCH_CONTEXT)

export function useWorkbench(): WorkbenchContextValue {
  return useContext(WorkbenchContext)
}

export function useWorkbenchContext(): WorkbenchContextValue {
  return useContext(WorkbenchContext)
}
