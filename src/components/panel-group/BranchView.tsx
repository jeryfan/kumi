// Recursive N-ary branch layout view orchestrating child nodes and interactive resize handles (internal).
import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode
} from 'react'
import { cx } from '../../utils/index.js'
import { computePairResize, resolveEffectiveBounds } from './constraints.js'
import type { PanelControllerInternalBridge } from './controller.js'
import { ControllerPanelView } from './Panel.js'
import { InteractivePanelHandle } from './PanelHandle.js'
import type { PanelPortalEntryData, PortalHostRegistry } from './PanelPortalPool.js'
import { PRIMARY_ROOT_BRANCH_ID } from './tiling.js'
import type {
  PanelBranchNode,
  PanelCloseButtonVisibility,
  PanelConstraints,
  PanelControllerHandle,
  PanelGroupClassNames,
  PanelGroupLabels,
  PanelHeaderActionsContext,
  PanelHeaderMode,
  PanelItem,
  PanelItemStatus,
  PanelLayoutMode,
  PanelLeafNode,
  PanelMenuItem,
  PanelMenuResult,
  PanelMoreActionsButtonMode,
  PanelNode
} from './types.js'

export interface BranchViewProps {
  readonly node: PanelNode
  readonly sizePercent: number
  readonly activePanelId: string | null
  readonly maximizedPanelId: string | null
  readonly totalPanels: number
  readonly secondaryPanelCount: number
  readonly layoutMode?: PanelLayoutMode
  readonly headerMode: PanelHeaderMode
  readonly closeButtonVisibility: PanelCloseButtonVisibility
  readonly draggable: boolean
  readonly contextMenu: boolean
  readonly moreActionsButton: PanelMoreActionsButtonMode
  readonly moreActionsIcon?: ReactNode
  readonly usePortalPool: boolean
  readonly portalRegistry: PortalHostRegistry
  readonly loadingOverlay: boolean
  readonly unstyled: boolean
  readonly labels: PanelGroupLabels
  readonly classNames?: PanelGroupClassNames
  readonly controller: PanelControllerHandle
  readonly internalBridge?: PanelControllerInternalBridge
  readonly getMenuItems?: (
    panel: PanelLeafNode,
    item: PanelItem<unknown> | null
  ) => PanelMenuResult | readonly PanelMenuItem[]
  readonly renderItemContent: (entry: PanelPortalEntryData) => ReactNode
  readonly renderHeaderActions?: (ctx: PanelHeaderActionsContext) => ReactNode
  readonly renderPanelHeader?: (ctx: {
    readonly panel: PanelLeafNode
    readonly active: boolean
    readonly maximized: boolean
    readonly controller: PanelControllerHandle
  }) => ReactNode
  readonly renderStatusIndicator?: (ctx: {
    readonly status: PanelItemStatus
    readonly item: PanelItem<unknown>
  }) => ReactNode
  readonly renderLoading?: (ctx: { readonly item: PanelItem<unknown> }) => ReactNode
  readonly onResizingChange: (resizing: boolean) => void
  readonly onStartDrag: (
    event: PointerEvent<HTMLElement>,
    panel: PanelLeafNode,
    item: PanelItem<unknown>,
    kind: 'panel' | 'item'
  ) => void
}

interface BranchDragDraft {
  readonly startSizes: readonly number[]
  readonly startCollapsed: readonly boolean[]
  readonly latestSizes: readonly number[]
  readonly latestCollapsed: readonly boolean[]
}

export function BranchView(props: BranchViewProps): ReactNode {
  const { node } = props
  if (node.type === 'leaf') {
    return (
      <ControllerPanelView
        panel={node}
        sizePercent={props.sizePercent}
        activePanelId={props.activePanelId}
        maximizedPanelId={props.maximizedPanelId}
        totalPanels={props.totalPanels}
        secondaryPanelCount={props.secondaryPanelCount}
        layoutMode={props.layoutMode}
        headerMode={props.headerMode}
        closeButtonVisibility={props.closeButtonVisibility}
        draggable={props.draggable}
        contextMenu={props.contextMenu}
        moreActionsButton={props.moreActionsButton}
        moreActionsIcon={props.moreActionsIcon}
        usePortalPool={props.usePortalPool}
        portalRegistry={props.portalRegistry}
        loadingOverlay={props.loadingOverlay}
        unstyled={props.unstyled}
        labels={props.labels}
        classNames={props.classNames}
        controller={props.controller}
        internalBridge={props.internalBridge}
        getMenuItems={props.getMenuItems}
        renderItemContent={props.renderItemContent}
        renderHeaderActions={props.renderHeaderActions}
        renderPanelHeader={props.renderPanelHeader}
        renderStatusIndicator={props.renderStatusIndicator}
        renderLoading={props.renderLoading}
        onStartDrag={props.onStartDrag}
      />
    )
  }

  return <BranchContainer {...props} branch={node} />
}

interface BranchContainerProps extends Omit<BranchViewProps, 'node'> {
  readonly branch: PanelBranchNode
}

function BranchContainer({
  branch,
  sizePercent,
  activePanelId,
  maximizedPanelId,
  totalPanels,
  secondaryPanelCount,
  layoutMode,
  headerMode,
  closeButtonVisibility,
  draggable,
  contextMenu,
  moreActionsButton,
  moreActionsIcon,
  usePortalPool,
  portalRegistry,
  loadingOverlay,
  unstyled,
  labels,
  classNames,
  controller,
  internalBridge,
  getMenuItems,
  renderItemContent,
  renderHeaderActions,
  renderPanelHeader,
  renderStatusIndicator,
  renderLoading,
  onResizingChange,
  onStartDrag
}: BranchContainerProps): ReactNode {
  const branchElRef = useRef<HTMLDivElement | null>(null)
  const dragDraftRef = useRef<BranchDragDraft | null>(null)
  const [branchMainPx, setBranchMainPx] = useState(0)

  useEffect(() => {
    const el = branchElRef.current
    if (!el) return
    const measure = () => {
      const rect = el.getBoundingClientRect()
      const next = branch.orientation === 'horizontal' ? rect.width : rect.height
      if (next > 0) {
        setBranchMainPx((prev) => (prev === next ? prev : next))
      }
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [branch.orientation])

  const constraintsList: readonly (PanelConstraints | undefined)[] = branch.children.map((child) =>
    child.type === 'leaf' ? child.constraints : undefined
  )
  const collapsedList: readonly boolean[] = branch.children.map((child) =>
    child.type === 'leaf' ? Boolean(child.collapsed) : false
  )

  const getBranchMainPx = useCallback((): number => {
    const el = branchElRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    return branch.orientation === 'horizontal' ? rect.width : rect.height
  }, [branch.orientation])

  const buildCollapsedOverrides = useCallback(
    (nextCollapsed: readonly boolean[]): ReadonlyMap<string, boolean> => {
      const overrides = new Map<string, boolean>()
      for (let i = 0; i < branch.children.length; i += 1) {
        const child = branch.children[i]
        if (child?.type === 'leaf') {
          overrides.set(child.id, Boolean(nextCollapsed[i]))
        }
      }
      return overrides
    },
    [branch.children]
  )

  const bounds = resolveEffectiveBounds(constraintsList, collapsedList, branchMainPx)

  return (
    <div
      ref={branchElRef}
      data-slot="branch"
      data-branch-id={branch.id}
      data-orientation={branch.orientation}
      className={cx(!unstyled && 'kumi-panel-branch', classNames?.branch) || undefined}
      style={{
        flexGrow: sizePercent,
        flexShrink: 1,
        flexBasis: '0%'
      }}
    >
      {branch.children.map((child, idx) => {
        const childSize = branch.sizes[idx] ?? 100 / branch.children.length
        const nextChild = branch.children[idx + 1]
        const beforeBound = bounds[idx]
        const afterBound = bounds[idx + 1]
        const pairTotal = childSize + (branch.sizes[idx + 1] ?? 0)
        const minForHandle = beforeBound
          ? Math.max(beforeBound.min, afterBound ? pairTotal - afterBound.max : 0)
          : 0
        const maxForHandle = beforeBound
          ? Math.min(beforeBound.max, afterBound ? pairTotal - afterBound.min : 100)
          : 100

        const collapsibleTargetId =
          child.type === 'leaf' && child.constraints?.collapsible
            ? child.id
            : nextChild?.type === 'leaf' && nextChild.constraints?.collapsible
              ? nextChild.id
              : undefined

        return (
          <Fragment key={child.id}>
            <BranchView
              node={child}
              sizePercent={childSize}
              activePanelId={activePanelId}
              maximizedPanelId={maximizedPanelId}
              totalPanels={totalPanels}
              secondaryPanelCount={secondaryPanelCount}
              layoutMode={layoutMode}
              headerMode={headerMode}
              closeButtonVisibility={closeButtonVisibility}
              draggable={draggable}
              contextMenu={contextMenu}
              moreActionsButton={moreActionsButton}
              moreActionsIcon={moreActionsIcon}
              usePortalPool={usePortalPool}
              portalRegistry={portalRegistry}
              loadingOverlay={loadingOverlay}
              unstyled={unstyled}
              labels={labels}
              classNames={classNames}
              controller={controller}
              internalBridge={internalBridge}
              getMenuItems={getMenuItems}
              renderItemContent={renderItemContent}
              renderHeaderActions={renderHeaderActions}
              renderPanelHeader={renderPanelHeader}
              renderStatusIndicator={renderStatusIndicator}
              renderLoading={renderLoading}
              onResizingChange={onResizingChange}
              onStartDrag={onStartDrag}
            />

            {idx < branch.children.length - 1 ? (
              <InteractivePanelHandle
                orientation={branch.orientation}
                valueNow={childSize}
                valueMin={minForHandle}
                valueMax={Math.max(minForHandle, maxForHandle)}
                label={labels.resizeHandle}
                disabled={maximizedPanelId !== null}
                unstyled={unstyled}
                slotClassName={classNames?.handle}
                getContainerMainPx={getBranchMainPx}
                onDragStart={() => {
                  dragDraftRef.current = {
                    startSizes: [...branch.sizes],
                    startCollapsed: [...collapsedList],
                    latestSizes: [...branch.sizes],
                    latestCollapsed: [...collapsedList]
                  }
                  internalBridge?.beginResize()
                  onResizingChange(true)
                }}
                onDragMove={(deltaPercent, cachedMainPx) => {
                  const draft = dragDraftRef.current
                  if (!draft) return
                  const computed = computePairResize(
                    draft.startSizes,
                    idx,
                    deltaPercent,
                    constraintsList,
                    draft.startCollapsed,
                    cachedMainPx
                  )
                  dragDraftRef.current = {
                    ...draft,
                    latestSizes: computed.sizes,
                    latestCollapsed: computed.collapsed
                  }
                  const overrides = buildCollapsedOverrides(computed.collapsed)
                  if (internalBridge) {
                    internalBridge.previewResizeBranch(branch.id, computed.sizes, overrides)
                  } else {
                    controller.resizeBranch(branch.id, computed.sizes)
                  }
                }}
                onDragEnd={() => {
                  const draft = dragDraftRef.current
                  dragDraftRef.current = null
                  onResizingChange(false)
                  if (!draft) return
                  const overrides = buildCollapsedOverrides(draft.latestCollapsed)
                  if (internalBridge) {
                    internalBridge.commitResizeBranch(branch.id, draft.latestSizes, overrides)
                  } else {
                    controller.resizeBranch(branch.id, draft.latestSizes)
                  }
                }}
                onDragCancel={() => {
                  const draft = dragDraftRef.current
                  dragDraftRef.current = null
                  onResizingChange(false)
                  if (!draft) return
                  if (internalBridge) {
                    internalBridge.cancelResizeBranch()
                  } else {
                    controller.resizeBranch(branch.id, draft.startSizes)
                  }
                }}
                onStepResize={(deltaPercent) => {
                  const computed = computePairResize(
                    branch.sizes,
                    idx,
                    deltaPercent,
                    constraintsList,
                    collapsedList,
                    getBranchMainPx()
                  )
                  const overrides = buildCollapsedOverrides(computed.collapsed)
                  if (internalBridge) {
                    internalBridge.beginResize()
                    internalBridge.commitResizeBranch(branch.id, computed.sizes, overrides)
                  } else {
                    controller.resizeBranch(branch.id, computed.sizes)
                  }
                }}
                onResizeToMin={() => {
                  const computed = computePairResize(
                    branch.sizes,
                    idx,
                    -100,
                    constraintsList,
                    collapsedList,
                    getBranchMainPx()
                  )
                  const overrides = buildCollapsedOverrides(computed.collapsed)
                  if (internalBridge) {
                    internalBridge.beginResize()
                    internalBridge.commitResizeBranch(branch.id, computed.sizes, overrides)
                  } else {
                    controller.resizeBranch(branch.id, computed.sizes)
                  }
                }}
                onResizeToMax={() => {
                  const computed = computePairResize(
                    branch.sizes,
                    idx,
                    100,
                    constraintsList,
                    collapsedList,
                    getBranchMainPx()
                  )
                  const overrides = buildCollapsedOverrides(computed.collapsed)
                  if (internalBridge) {
                    internalBridge.beginResize()
                    internalBridge.commitResizeBranch(branch.id, computed.sizes, overrides)
                  } else {
                    controller.resizeBranch(branch.id, computed.sizes)
                  }
                }}
                onReset={() => {
                  if (branch.id === PRIMARY_ROOT_BRANCH_ID) {
                    controller.resetSizes()
                  } else {
                    controller.equalize(branch.id)
                  }
                }}
                onToggleCollapse={
                  collapsibleTargetId
                    ? () => controller.toggleCollapse(collapsibleTargetId)
                    : undefined
                }
              />
            ) : null}
          </Fragment>
        )
      })}
    </div>
  )
}
