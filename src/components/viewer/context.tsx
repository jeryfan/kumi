// Internal ViewerContext and public declarative lifecycle hooks (useViewerToolbarActions, useViewerStatus, useViewerFindMatch).
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject
} from 'react'
import { PortalAdapter } from '../../adapters/index.js'
import type { ViewerFindMatchReport, ViewerStatus, ViewerToolbarAction } from './types.js'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export interface ViewerRailMeta {
  readonly totalItems?: number
  readonly activeItem?: number
  readonly title?: string
  readonly countLabel?: string
}

export interface ViewerStageControls {
  readonly rotation: number
  readonly setRotation: (next: number) => void
  readonly rotateClockwise: () => void
  readonly fitMode: 'none' | 'width' | 'page'
  readonly setFitMode: (mode: 'none' | 'width' | 'page') => void
  readonly fitRequestKey: number
  readonly fullscreenOpen: boolean
  readonly setFullscreenOpen: (open: boolean) => void
  readonly railOpen: boolean
  readonly setRailOpen: (open: boolean) => void
  readonly railDocked: boolean
  readonly setRailDocked: (docked: boolean) => void
  readonly railMounted: boolean
  readonly hasRail: boolean
}

export interface InternalViewerContextValue {
  readonly syncToolbarActions: (
    registrationId: string,
    actionsRef: RefObject<readonly ViewerToolbarAction[]>,
    signature: string
  ) => void
  readonly unregisterToolbarActions: (registrationId: string) => void
  readonly reportStatus: (status: ViewerStatus, error?: Error) => void
  readonly syncFindMatch: (
    reportRef: RefObject<ViewerFindMatchReport | null>,
    signature: string
  ) => void
  readonly clearFindMatch: () => void
  readonly registerRailPresence: (
    registrationId: string,
    present: boolean,
    meta?: ViewerRailMeta
  ) => void
  readonly railHost: HTMLElement | null
  readonly stageControls: ViewerStageControls
}

const DEFAULT_STAGE_CONTROLS: ViewerStageControls = {
  rotation: 0,
  setRotation: () => {},
  rotateClockwise: () => {},
  fitMode: 'none',
  setFitMode: () => {},
  fitRequestKey: 0,
  fullscreenOpen: false,
  setFullscreenOpen: () => {},
  railOpen: false,
  setRailOpen: () => {},
  railDocked: false,
  setRailDocked: () => {},
  railMounted: false,
  hasRail: false
}

const ViewerContext = createContext<InternalViewerContextValue | null>(null)

export interface ViewerContextProviderProps {
  readonly value: InternalViewerContextValue
  readonly children: ReactNode
}

export function ViewerContextProvider({ value, children }: ViewerContextProviderProps): ReactNode {
  return <ViewerContext.Provider value={value}>{children}</ViewerContext.Provider>
}

/**
 * Declaratively registers plugin-specific toolbar actions into the enclosing FileViewer toolbar.
 * Registers and cleans up strictly via useEffect (never mutates state during render).
 */
export function useViewerToolbarActions(actions: readonly ViewerToolbarAction[]): void {
  const ctx = useContext(ViewerContext)
  const registrationId = useId()
  const actionsRef = useRef<readonly ViewerToolbarAction[]>(actions)
  const signature = computeToolbarSignature(actions)

  useEffect(() => {
    actionsRef.current = actions
    ctx?.syncToolbarActions(registrationId, actionsRef, signature)
  }, [ctx, registrationId, actions, signature])

  useEffect(() => {
    return () => {
      ctx?.unregisterToolbarActions(registrationId)
    }
  }, [ctx, registrationId])
}

/**
 * Declaratively reports plugin load/render lifecycle status to the enclosing FileViewer shell.
 */
export function useViewerStatus(status: ViewerStatus, error?: Error): void {
  const ctx = useContext(ViewerContext)

  useIsomorphicLayoutEffect(() => {
    ctx?.reportStatus(status, error)
  }, [ctx, status, error])
}

/**
 * Declaratively reports in-document find match counts and navigation handlers to ViewerFindBar.
 */
export function useViewerFindMatch(report: ViewerFindMatchReport | null): void {
  const ctx = useContext(ViewerContext)
  const reportRef = useRef<ViewerFindMatchReport | null>(report)
  const signature = computeFindSignature(report)

  useEffect(() => {
    reportRef.current = report
    ctx?.syncFindMatch(reportRef, signature)
  }, [ctx, report, signature])

  useEffect(() => {
    return () => {
      ctx?.clearFindMatch()
    }
  }, [ctx])
}

/**
 * Reads shared stage controls (rotation, fit requests, fullscreen, rail visibility) from FileViewer.
 */
export function useViewerStageControls(): ViewerStageControls {
  const ctx = useContext(ViewerContext)
  return ctx ? ctx.stageControls : DEFAULT_STAGE_CONTROLS
}

export interface ViewerRailPortalProps {
  readonly active?: boolean
  /** Total navigable items (pages, slides, headings) used to draw the collapsed left-edge tick strip. */
  readonly totalItems?: number
  /** 1-based active item index highlighted on the collapsed left-edge tick strip. */
  readonly activeItem?: number
  /** Accessible title rendered in the rail header and hover trigger (e.g. "Pages", "Slides", "Outline"). */
  readonly title?: string
  /** Optional concise counter shown in the rail header (e.g. "1 / 3"). */
  readonly countLabel?: string
  readonly children: ReactNode
}

/**
 * Mounts an outline or thumbnail rail cleanly into the enclosing FileViewer `rail` slot.
 */
export function ViewerRailPortal({
  active = true,
  totalItems,
  activeItem,
  title,
  countLabel,
  children
}: ViewerRailPortalProps): ReactNode {
  const ctx = useContext(ViewerContext)
  const registrationId = useId()

  useEffect(() => {
    ctx?.registerRailPresence(
      registrationId,
      active,
      active ? { totalItems, activeItem, title, countLabel } : undefined
    )
  }, [ctx, registrationId, active, totalItems, activeItem, title, countLabel])

  useEffect(() => {
    return () => {
      ctx?.registerRailPresence(registrationId, false)
    }
  }, [ctx, registrationId])

  if (!active || !ctx || !ctx.stageControls.railMounted || !ctx.railHost) {
    return null
  }

  return (
    <PortalAdapter container={ctx.railHost} unstyled>
      {children}
    </PortalAdapter>
  )
}

function computeToolbarSignature(actions: readonly ViewerToolbarAction[]): string {
  if (actions.length === 0) {
    return ''
  }
  const parts: string[] = []
  for (const action of actions) {
    parts.push(
      `${action.id}\u0000${action.label}\u0000${action.active ? '1' : '0'}\u0000${
        action.disabled ? '1' : '0'
      }\u0000${action.priority ?? 'primary'}`
    )
  }
  return parts.join('\u0001')
}

function computeFindSignature(report: ViewerFindMatchReport | null): string {
  if (!report) {
    return 'none'
  }
  return `${report.currentIndex}:${report.totalMatches}:${report.onNext ? '1' : '0'}:${
    report.onPrevious ? '1' : '0'
  }`
}
