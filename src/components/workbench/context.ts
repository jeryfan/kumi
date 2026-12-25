// Internal React context sharing shell surface mode and unstyled defaults from workbench shells to child blocks (private).
import { createContext, useContext } from 'react'
import type { WorkbenchSurface } from './types.js'

export interface WorkbenchContextValue {
  readonly surface: WorkbenchSurface
  readonly unstyled: boolean
  readonly rightPanelOpen?: boolean
  readonly setRightPanelOpen?: (open: boolean) => void
}

const DEFAULT_WORKBENCH_CONTEXT: WorkbenchContextValue = {
  surface: 'framed',
  unstyled: false
}

export const WorkbenchContext = createContext<WorkbenchContextValue>(DEFAULT_WORKBENCH_CONTEXT)

export function useWorkbenchContext(): WorkbenchContextValue {
  return useContext(WorkbenchContext)
}
