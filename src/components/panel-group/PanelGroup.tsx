// Unified PanelGroup entry supporting Mode A (declarative <Panel>/<PanelHandle>) and Mode B (controller-driven N-ary split/tile/dock).
import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type ReactElement,
  type ReactNode
} from 'react'
import { useKumi } from '../../provider/index.js'
import { cx, mergeRefs } from '../../utils/index.js'
import { BranchView } from './BranchView.js'
import {
  computeCollapseToggle,
  computeInitialSizes,
  computePairResize,
  enforceBranchConstraints,
  normalizeSizes,
  resolveEffectiveBounds
} from './constraints.js'
import { getControllerInternal } from './controller.js'
import { DockOverlay } from './DockOverlay.js'
import { Panel } from './Panel.js'
import { InteractivePanelHandle, PanelHandle } from './PanelHandle.js'
import { DEFAULT_PANEL_GROUP_LABELS } from './PanelHeader.js'
import {
  createPortalHostRegistry,
  PanelPortalPool,
  useIsHydrated,
  type PanelPortalEntryData
} from './PanelPortalPool.js'
import { collectLeaves } from './tree.js'
import type {
  PanelConstraints,
  PanelDropTarget,
  PanelGroupControllerProps,
  PanelGroupDeclarativeProps,
  PanelGroupLabels,
  PanelGroupProps,
  PanelHandleProps,
  PanelProps
} from './types.js'
import { usePanelDrag } from './usePanelDrag.js'

interface DeclarativePanelItem {
  readonly element: ReactElement<PanelProps>
  readonly props: PanelProps
  readonly constraints: PanelConstraints
}

interface DeclarativeStructure {
  readonly panels: readonly DeclarativePanelItem[]
  readonly handles: ReadonlyMap<number, PanelHandleProps>
}

interface DeclarativeDragDraft {
  readonly startSizes: readonly number[]
  readonly startCollapsed: readonly boolean[]
  readonly startHasUserResized: boolean
  readonly startPreCollapse: ReadonlyMap<string, number>
}

export function PanelGroup(props: PanelGroupProps): ReactNode {
  if ('controller' in props && props.controller !== undefined) {
    return <ControllerPanelGroup {...props} />
  }
  return <DeclarativePanelGroup {...props} />
}

function ControllerPanelGroup({
  controller,
  variant = 'cards',
  density: propDensity,
  headerMode = 'auto',
  closeButtonVisibility = 'auto',
  draggable = false,
  keepMounted = true,
  loadingOverlay = false,
  contextMenu = true,
  moreActionsButton = 'auto',
  moreActionsIcon,
  getMenuItems,
  renderContent,
  renderHeaderActions,
  renderPanelHeader,
  renderStatusIndicator,
  renderLoading,
  emptyState,
  onTearOut,
  onExternalDrop,
  labels: partialLabels,
  unstyled = false,
  classNames,
  className,
  style,
  ref,
  onDragOver,
  onDragLeave,
  onDrop,
  ...rest
}: PanelGroupControllerProps): ReactNode {
  const { density: providerDensity } = useKumi()
  const effectiveDensity = propDensity ?? providerDensity
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getServerSnapshot
  )
  const internalBridge = getControllerInternal(controller)
  const isHydrated = useIsHydrated()
  const usePortalPool = isHydrated && keepMounted

  const [portalRegistry] = useState(() => createPortalHostRegistry())
  const [resizing, setResizing] = useState(false)
  const [externalDropTarget, setExternalDropTarget] = useState<PanelDropTarget | null>(null)
  const rootElRef = useRef<HTMLDivElement | null>(null)

  const labels = useMemo<PanelGroupLabels>(
    () => ({ ...DEFAULT_PANEL_GROUP_LABELS, ...partialLabels }),
    [partialLabels]
  )

  const { dragState, startDrag } = usePanelDrag({
    controller,
    enabled: draggable,
    onTearOut
  })

  const setMergedRootRef = useMemo(
    () =>
      mergeRefs<HTMLDivElement>(
        rootElRef,
        internalBridge
          ? (el) => {
              if (!el) return undefined
              internalBridge.registerGroupElement(el)
              return () => {
                if (internalBridge.getGroupElement() === el) {
                  internalBridge.registerGroupElement(null)
                }
              }
            }
          : undefined,
        ref
      ),
    [internalBridge, ref]
  )

  useEffect(() => {
    const el = rootElRef.current
    if (!el || !internalBridge) return

    const syncSize = (width: number, height: number) => {
      internalBridge.setContainerSize(width, height)
    }

    const rect = el.getBoundingClientRect()
    if (rect.width > 0 || rect.height > 0) {
      syncSize(rect.width, rect.height)
    }

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      const { width, height } = entry.contentRect
      syncSize(width, height)
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [internalBridge])

  // Escape exits Solo Maximize cleanly when no visible popup or deeper maximized descendant claims it.
  useEffect(() => {
    if (snapshot.maximizedPanelId === null) return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (hasVisibleBlockingPopup()) return
      const maximizedHost =
        (snapshot.maximizedPanelId
          ? internalBridge?.getPanelElement(snapshot.maximizedPanelId)
          : null) ??
        rootElRef.current?.querySelector<HTMLElement>('[data-slot="panel"][data-maximized]') ??
        null
      if (maximizedHost && maximizedHost.querySelector('[data-maximized]') !== null) return
      event.preventDefault()
      controller.unmaximizePanel()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [controller, internalBridge, snapshot.maximizedPanelId])

  const renderItemContent = useCallback(
    (entry: PanelPortalEntryData): ReactNode => {
      if (renderContent) {
        return renderContent({
          panel: entry.panel,
          item: entry.item,
          active: entry.active,
          maximized: entry.maximized,
          controller
        })
      }
      if (internalBridge) {
        const rendered = internalBridge.renderRegistryItem(entry)
        if (rendered !== undefined) {
          return rendered
        }
      }
      return null
    },
    [controller, internalBridge, renderContent]
  )

  const handleActivatePanel = useCallback(
    (panelId: string) => {
      controller.focusPanel(panelId)
    },
    [controller]
  )

  const handleRootDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      onDragOver?.(event)
      if (!onExternalDrop) return
      event.preventDefault()
      const target = controller.hitTestDropZone(event.clientX, event.clientY)
      setExternalDropTarget(target)
    },
    [controller, onDragOver, onExternalDrop]
  )

  const handleRootDragLeave = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      onDragLeave?.(event)
      if (!onExternalDrop) return
      const rootEl = rootElRef.current
      if (rootEl && event.relatedTarget instanceof Node && rootEl.contains(event.relatedTarget)) {
        return
      }
      setExternalDropTarget(null)
    },
    [onDragLeave, onExternalDrop]
  )

  const handleRootDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      onDrop?.(event)
      if (!onExternalDrop) return
      event.preventDefault()
      const target = controller.hitTestDropZone(event.clientX, event.clientY)
      setExternalDropTarget(null)
      if (target) {
        onExternalDrop(event.dataTransfer, target)
      }
    },
    [controller, onDrop, onExternalDrop]
  )

  const leaves = collectLeaves(snapshot.root)
  const totalPanels = leaves.length
  const primaryConfig = internalBridge?.getPrimaryConfig()
  const secondaryPanelCount = primaryConfig
    ? leaves.filter((leaf) => leaf.id !== primaryConfig.panelId).length
    : totalPanels
  const isSingleChromeFree = totalPanels === 1 && (leaves[0]?.items.length ?? 0) <= 1

  const activeDropTarget = dragState?.active ? dragState.dropTarget : externalDropTarget
  const targetPanelRect =
    activeDropTarget?.scope === 'panel' ? (activeDropTarget.targetPanelRect ?? null) : null

  return (
    <div
      {...rest}
      ref={setMergedRootRef}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : effectiveDensity}
      data-slot="root"
      data-variant={variant}
      data-resizing={resizing ? '' : undefined}
      data-dragging={dragState?.active ? '' : undefined}
      data-has-maximized={snapshot.maximizedPanelId ? '' : undefined}
      data-single-panel={isSingleChromeFree ? '' : undefined}
      className={cx(!unstyled && 'kumi-panel-group', classNames?.root, className) || undefined}
      style={style}
      onDragOver={handleRootDragOver}
      onDragLeave={handleRootDragLeave}
      onDrop={handleRootDrop}
    >
      {snapshot.root ? (
        <BranchView
          node={snapshot.root}
          sizePercent={100}
          activePanelId={snapshot.activePanelId}
          maximizedPanelId={snapshot.maximizedPanelId}
          totalPanels={totalPanels}
          secondaryPanelCount={secondaryPanelCount}
          layoutMode={snapshot.layoutMode}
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
          onResizingChange={setResizing}
          onStartDrag={startDrag}
        />
      ) : (
        <div
          data-slot="empty"
          className={cx(!unstyled && 'kumi-panel-empty', classNames?.empty) || undefined}
        >
          {emptyState ?? null}
        </div>
      )}

      {usePortalPool ? (
        <PanelPortalPool
          root={snapshot.root}
          activePanelId={snapshot.activePanelId}
          maximizedPanelId={snapshot.maximizedPanelId}
          registry={portalRegistry}
          unstyled={unstyled}
          renderItem={renderItemContent}
          onActivatePanel={handleActivatePanel}
        />
      ) : null}

      <DockOverlay
        dragState={dragState}
        externalDropTarget={externalDropTarget}
        targetPanelRect={targetPanelRect}
        unstyled={unstyled}
        className={classNames?.dockOverlay}
      />
    </div>
  )
}

function DeclarativePanelGroup({
  orientation = 'horizontal',
  variant = 'cards',
  density: propDensity,
  sizes: controlledSizes,
  defaultSizes,
  onSizesChange,
  labels: partialLabels,
  unstyled = false,
  classNames,
  className,
  style,
  ref,
  children,
  ...rest
}: PanelGroupDeclarativeProps): ReactNode {
  const { density: providerDensity } = useKumi()
  const effectiveDensity = propDensity ?? providerDensity
  const rootElRef = useRef<HTMLDivElement | null>(null)
  const dragDraftRef = useRef<DeclarativeDragDraft | null>(null)
  const preCollapseRef = useRef<Map<string, number>>(new Map())
  const hasUserResizedRef = useRef(false)
  const [resizing, setResizing] = useState(false)
  const [containerMainPx, setContainerMainPx] = useState(0)

  const labels = useMemo<PanelGroupLabels>(
    () => ({ ...DEFAULT_PANEL_GROUP_LABELS, ...partialLabels }),
    [partialLabels]
  )

  const structure = useMemo(() => parseDeclarativeChildren(children), [children])
  const panelIdsKey = structure.panels.map((p) => p.props.id).join('\0')
  const constraintsList = useMemo(
    () => structure.panels.map((p) => p.constraints),
    [structure.panels]
  )

  const [uncontrolledCollapsed, setUncontrolledCollapsed] = useState<Record<string, boolean>>(() =>
    buildInitialCollapsedMap(structure.panels)
  )

  const collapsedList = useMemo(
    () =>
      structure.panels.map((panel) =>
        panel.props.collapsed !== undefined
          ? panel.props.collapsed
          : Boolean(uncontrolledCollapsed[panel.props.id] ?? panel.props.defaultCollapsed)
      ),
    [structure.panels, uncontrolledCollapsed]
  )

  const [internalSizes, setInternalSizes] = useState<readonly number[]>(() => {
    if (defaultSizes && defaultSizes.length === structure.panels.length) {
      return normalizeSizes(defaultSizes)
    }
    return computeInitialSizes(constraintsList, collapsedList, 0)
  })

  // Re-initialize sizes if panel topology changes in uncontrolled mode.
  const prevPanelIdsKeyRef = useRef(panelIdsKey)
  useEffect(() => {
    if (prevPanelIdsKeyRef.current === panelIdsKey) return
    prevPanelIdsKeyRef.current = panelIdsKey
    hasUserResizedRef.current = false
    setInternalSizes(computeInitialSizes(constraintsList, collapsedList, containerMainPx))
  }, [collapsedList, constraintsList, containerMainPx, panelIdsKey])

  // Observe container main-axis pixel size to keep px constraints accurate.
  useEffect(() => {
    const el = rootElRef.current
    if (!el) return

    const updateMainPx = (width: number, height: number) => {
      const nextPx = orientation === 'horizontal' ? width : height
      setContainerMainPx((prev) => (Math.abs(prev - nextPx) < 0.5 ? prev : nextPx))
    }

    const rect = el.getBoundingClientRect()
    if (rect.width > 0 || rect.height > 0) {
      updateMainPx(rect.width, rect.height)
    }

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      updateMainPx(entry.contentRect.width, entry.contentRect.height)
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [orientation])

  // Recalculate px-based initial/constrained sizes when real container px arrives.
  const prevMeasuredPxRef = useRef(0)
  useEffect(() => {
    if (containerMainPx <= 0 || Math.abs(prevMeasuredPxRef.current - containerMainPx) < 0.5) {
      return
    }
    const wasUnmeasured = prevMeasuredPxRef.current === 0
    prevMeasuredPxRef.current = containerMainPx

    if (controlledSizes !== undefined) return
    if (wasUnmeasured && !hasUserResizedRef.current && !defaultSizes) {
      setInternalSizes(computeInitialSizes(constraintsList, collapsedList, containerMainPx))
      return
    }
    setInternalSizes((prev) =>
      enforceBranchConstraints(prev, constraintsList, collapsedList, containerMainPx)
    )
  }, [collapsedList, constraintsList, containerMainPx, controlledSizes, defaultSizes])

  // Sync sizes when one or more panels' controlled `collapsed` props flip externally.
  const prevCollapsedRef = useRef<readonly boolean[]>(collapsedList)
  useEffect(() => {
    const prev = prevCollapsedRef.current
    prevCollapsedRef.current = collapsedList
    if (prev.length !== collapsedList.length) return
    let workingSizes =
      controlledSizes && controlledSizes.length === structure.panels.length
        ? normalizeSizes(controlledSizes)
        : internalSizes
    let workingCollapsed = [...prev]
    let changed = false
    for (let i = 0; i < collapsedList.length; i += 1) {
      if (workingCollapsed[i] !== collapsedList[i]) {
        const panel = structure.panels[i]
        if (!panel || panel.props.collapsed === undefined) continue
        if (collapsedList[i]) {
          const prevSize = workingSizes[i] ?? 0
          if (prevSize > 0) preCollapseRef.current.set(panel.props.id, prevSize)
        }
        const toggled = computeCollapseToggle(
          workingSizes,
          i,
          Boolean(collapsedList[i]),
          preCollapseRef.current.get(panel.props.id),
          constraintsList,
          workingCollapsed,
          containerMainPx
        )
        workingSizes = toggled.sizes
        workingCollapsed = [...toggled.collapsed]
        changed = true
      }
    }
    if (changed) {
      if (controlledSizes === undefined) {
        setInternalSizes(workingSizes)
      }
      onSizesChange?.(workingSizes)
    }
  }, [
    collapsedList,
    constraintsList,
    containerMainPx,
    controlledSizes,
    internalSizes,
    onSizesChange,
    structure.panels
  ])

  const effectiveSizes = useMemo(() => {
    if (controlledSizes && controlledSizes.length === structure.panels.length) {
      return normalizeSizes(controlledSizes)
    }
    if (internalSizes.length === structure.panels.length) {
      return internalSizes
    }
    return computeInitialSizes(constraintsList, collapsedList, containerMainPx)
  }, [
    collapsedList,
    constraintsList,
    containerMainPx,
    controlledSizes,
    internalSizes,
    structure.panels.length
  ])

  const applyNextState = useCallback(
    (nextSizes: readonly number[], nextCollapsed: readonly boolean[]) => {
      let hasControlledCollapseChange = false
      let uncontrolledChanged = false
      const nextUncontrolled: Record<string, boolean> = { ...uncontrolledCollapsed }
      for (let i = 0; i < structure.panels.length; i += 1) {
        const panel = structure.panels[i]
        if (!panel) continue
        const prevFlag = Boolean(collapsedList[i])
        const nextFlag = Boolean(nextCollapsed[i])
        if (prevFlag !== nextFlag) {
          if (panel.props.collapsed === undefined) {
            nextUncontrolled[panel.props.id] = nextFlag
            uncontrolledChanged = true
          } else {
            hasControlledCollapseChange = true
          }
          panel.props.onCollapsedChange?.(nextFlag)
        }
      }
      if (uncontrolledChanged) {
        setUncontrolledCollapsed(nextUncontrolled)
      }
      if (!hasControlledCollapseChange) {
        prevCollapsedRef.current = nextCollapsed
        if (controlledSizes === undefined) {
          setInternalSizes(nextSizes)
        }
        onSizesChange?.(nextSizes)
      }
    },
    [collapsedList, controlledSizes, onSizesChange, structure.panels, uncontrolledCollapsed]
  )

  const getMainPx = useCallback((): number => {
    const el = rootElRef.current
    if (!el) return containerMainPx
    const rect = el.getBoundingClientRect()
    const measured = orientation === 'horizontal' ? rect.width : rect.height
    return measured > 0 ? measured : containerMainPx
  }, [containerMainPx, orientation])

  const setMergedRootRef = useMemo(() => mergeRefs<HTMLDivElement>(rootElRef, ref), [ref])

  const bounds = resolveEffectiveBounds(constraintsList, collapsedList, containerMainPx)

  return (
    <div
      {...rest}
      ref={setMergedRootRef}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : effectiveDensity}
      data-slot="root"
      data-variant={variant}
      data-orientation={orientation}
      data-resizing={resizing ? '' : undefined}
      className={cx(!unstyled && 'kumi-panel-group', classNames?.root, className) || undefined}
      style={style}
    >
      <div
        data-slot="branch"
        data-orientation={orientation}
        className={cx(!unstyled && 'kumi-panel-branch', classNames?.branch) || undefined}
        style={{ flexGrow: 1, flexShrink: 1, flexBasis: '0%' }}
      >
        {structure.panels.map((panelItem, idx) => {
          const {
            id,
            defaultSize: _ds,
            minSize: _min,
            maxSize: _max,
            collapsible: _col,
            collapsed: _colVal,
            defaultCollapsed: _dc,
            collapsedSize: _cs,
            collapseThreshold: _ct,
            onCollapsedChange: _occ,
            className: panelClassName,
            style: panelStyle,
            ref: panelRef,
            children: panelChildren,
            ...panelRest
          } = panelItem.props

          const size = effectiveSizes[idx] ?? 100 / Math.max(1, structure.panels.length)
          const isCollapsed = Boolean(collapsedList[idx])
          const handleProps = structure.handles.get(idx)
          const nextPanel = structure.panels[idx + 1]

          const beforeBound = bounds[idx]
          const afterBound = bounds[idx + 1]
          const pairTotal = size + (effectiveSizes[idx + 1] ?? 0)
          const minForHandle = beforeBound
            ? Math.max(beforeBound.min, afterBound ? pairTotal - afterBound.max : 0)
            : 0
          const maxForHandle = beforeBound
            ? Math.min(beforeBound.max, afterBound ? pairTotal - afterBound.min : 100)
            : 100

          const toggleCollapseIndex = panelItem.constraints.collapsible
            ? idx
            : nextPanel?.constraints.collapsible
              ? idx + 1
              : -1

          const isCollapsedEmpty = isCollapsed && size <= 0
          return (
            <Fragment key={id}>
              <div
                {...panelRest}
                ref={panelRef}
                data-slot="panel"
                data-panel-id={id}
                data-collapsed={isCollapsed ? '' : undefined}
                data-collapsed-empty={isCollapsedEmpty ? '' : undefined}
                className={
                  cx(!unstyled && 'kumi-panel', classNames?.panel, panelClassName) || undefined
                }
                style={{
                  ...panelStyle,
                  flexGrow: size,
                  flexShrink: 1,
                  flexBasis: '0%'
                }}
              >
                <div
                  data-slot="panel-body"
                  inert={isCollapsedEmpty || undefined}
                  aria-hidden={isCollapsedEmpty ? true : undefined}
                  className={cx(!unstyled && 'kumi-panel-body', classNames?.panelBody) || undefined}
                >
                  {panelChildren}
                </div>
              </div>

              {idx < structure.panels.length - 1 && handleProps !== undefined ? (
                <InteractivePanelHandle
                  orientation={orientation}
                  valueNow={size}
                  valueMin={minForHandle}
                  valueMax={Math.max(minForHandle, maxForHandle)}
                  label={labels.resizeHandle}
                  disabled={handleProps.disabled}
                  unstyled={unstyled}
                  slotClassName={classNames?.handle}
                  handleProps={handleProps}
                  getContainerMainPx={getMainPx}
                  onDragStart={() => {
                    dragDraftRef.current = {
                      startSizes: [...effectiveSizes],
                      startCollapsed: [...collapsedList],
                      startHasUserResized: hasUserResizedRef.current,
                      startPreCollapse: new Map(preCollapseRef.current)
                    }
                    hasUserResizedRef.current = true
                    setResizing(true)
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
                    for (let i = 0; i < structure.panels.length; i += 1) {
                      const panel = structure.panels[i]
                      if (!panel) continue
                      if (!draft.startCollapsed[i] && computed.collapsed[i]) {
                        const prevSize = draft.startSizes[i] ?? 0
                        if (prevSize > 0) {
                          preCollapseRef.current.set(panel.props.id, prevSize)
                        }
                      }
                    }
                    applyNextState(computed.sizes, computed.collapsed)
                  }}
                  onDragEnd={() => {
                    dragDraftRef.current = null
                    setResizing(false)
                  }}
                  onDragCancel={() => {
                    const draft = dragDraftRef.current
                    dragDraftRef.current = null
                    setResizing(false)
                    if (!draft) return
                    hasUserResizedRef.current = draft.startHasUserResized
                    preCollapseRef.current = new Map(draft.startPreCollapse)
                    applyNextState(draft.startSizes, draft.startCollapsed)
                  }}
                  onStepResize={(deltaPercent) => {
                    hasUserResizedRef.current = true
                    const computed = computePairResize(
                      effectiveSizes,
                      idx,
                      deltaPercent,
                      constraintsList,
                      collapsedList,
                      getMainPx()
                    )
                    for (let i = 0; i < structure.panels.length; i += 1) {
                      const panel = structure.panels[i]
                      if (!panel) continue
                      if (!collapsedList[i] && computed.collapsed[i]) {
                        const prevSize = effectiveSizes[i] ?? 0
                        if (prevSize > 0) {
                          preCollapseRef.current.set(panel.props.id, prevSize)
                        }
                      }
                    }
                    applyNextState(computed.sizes, computed.collapsed)
                  }}
                  onResizeToMin={() => {
                    hasUserResizedRef.current = true
                    const computed = computePairResize(
                      effectiveSizes,
                      idx,
                      -100,
                      constraintsList,
                      collapsedList,
                      getMainPx()
                    )
                    for (let i = 0; i < structure.panels.length; i += 1) {
                      const panel = structure.panels[i]
                      if (!panel) continue
                      if (!collapsedList[i] && computed.collapsed[i]) {
                        const prevSize = effectiveSizes[i] ?? 0
                        if (prevSize > 0) {
                          preCollapseRef.current.set(panel.props.id, prevSize)
                        }
                      }
                    }
                    applyNextState(computed.sizes, computed.collapsed)
                  }}
                  onResizeToMax={() => {
                    hasUserResizedRef.current = true
                    const computed = computePairResize(
                      effectiveSizes,
                      idx,
                      100,
                      constraintsList,
                      collapsedList,
                      getMainPx()
                    )
                    for (let i = 0; i < structure.panels.length; i += 1) {
                      const panel = structure.panels[i]
                      if (!panel) continue
                      if (!collapsedList[i] && computed.collapsed[i]) {
                        const prevSize = effectiveSizes[i] ?? 0
                        if (prevSize > 0) {
                          preCollapseRef.current.set(panel.props.id, prevSize)
                        }
                      }
                    }
                    applyNextState(computed.sizes, computed.collapsed)
                  }}
                  onReset={() => {
                    hasUserResizedRef.current = false
                    preCollapseRef.current.clear()
                    const resetCollapsed = structure.panels.map((p) =>
                      p.props.collapsed !== undefined
                        ? p.props.collapsed
                        : Boolean(p.props.defaultCollapsed)
                    )
                    const resetSizes =
                      defaultSizes && defaultSizes.length === structure.panels.length
                        ? normalizeSizes(defaultSizes)
                        : computeInitialSizes(constraintsList, resetCollapsed, getMainPx())
                    applyNextState(resetSizes, resetCollapsed)
                  }}
                  onToggleCollapse={
                    toggleCollapseIndex >= 0
                      ? () => {
                          const targetPanel = structure.panels[toggleCollapseIndex]
                          if (!targetPanel) return
                          const nextCollapsedFlag = !collapsedList[toggleCollapseIndex]
                          if (nextCollapsedFlag && targetPanel.props.collapsed === undefined) {
                            const prevSize = effectiveSizes[toggleCollapseIndex] ?? 0
                            if (prevSize > 0) {
                              preCollapseRef.current.set(targetPanel.props.id, prevSize)
                            }
                          }
                          const toggled = computeCollapseToggle(
                            effectiveSizes,
                            toggleCollapseIndex,
                            nextCollapsedFlag,
                            preCollapseRef.current.get(targetPanel.props.id),
                            constraintsList,
                            collapsedList,
                            getMainPx()
                          )
                          applyNextState(toggled.sizes, toggled.collapsed)
                        }
                      : undefined
                  }
                />
              ) : null}
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

const BLOCKING_POPUP_SELECTOR =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]'
const VISIBLE_BLOCKING_POPUP_SELECTOR =
  '[role="menu"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"]), ' +
  '[role="dialog"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"]), ' +
  '[role="alertdialog"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"]), ' +
  '[role="listbox"]:not([hidden]):not([data-closed]):not([inert]):not([aria-hidden="true"])'

function isPopupVisible(el: Element, hasLayout: boolean): boolean {
  if (!el.isConnected) return false
  if (
    el.hasAttribute('hidden') ||
    el.hasAttribute('data-closed') ||
    el.hasAttribute('inert') ||
    el.getAttribute('aria-hidden') === 'true'
  ) {
    return false
  }
  if (
    el instanceof HTMLElement &&
    (el.style.display === 'none' || el.style.visibility === 'hidden')
  ) {
    return false
  }
  if (el.closest('[hidden], [inert], [data-closed], [aria-hidden="true"]')) return false
  if (hasLayout && typeof el.getClientRects === 'function' && el.getClientRects().length === 0) {
    return false
  }
  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  return true
}

function hasVisibleBlockingPopup(): boolean {
  const hasLayout =
    typeof document.documentElement?.getClientRects === 'function' &&
    document.documentElement.getClientRects().length > 0
  const active = document.activeElement
  let checkedActivePopup: Element | null = null
  if (active instanceof Element) {
    checkedActivePopup = active.closest(BLOCKING_POPUP_SELECTOR)
    if (checkedActivePopup && isPopupVisible(checkedActivePopup, hasLayout)) return true
  }
  const popups = document.querySelectorAll(VISIBLE_BLOCKING_POPUP_SELECTOR)
  for (const popup of popups) {
    if (popup === checkedActivePopup) continue
    if (isPopupVisible(popup, hasLayout)) return true
  }
  return false
}

function parseDeclarativeChildren(children: ReactNode): DeclarativeStructure {
  const flatNodes = flattenFragmentChildren(children)
  const panels: DeclarativePanelItem[] = []
  const handles = new Map<number, PanelHandleProps>()

  for (const child of flatNodes) {
    if (!isValidElement(child)) continue
    if (child.type === Panel) {
      // Why: `child.type === Panel` guarantees `child` is a ReactElement<PanelProps>.
      const panelEl = child as ReactElement<PanelProps>
      const p = panelEl.props
      panels.push({
        element: panelEl,
        props: p,
        constraints: {
          minSize: p.minSize,
          maxSize: p.maxSize,
          defaultSize: p.defaultSize,
          collapsible: p.collapsible,
          collapsedSize: p.collapsedSize,
          collapseThreshold: p.collapseThreshold
        }
      })
    } else if (child.type === PanelHandle) {
      // Why: `child.type === PanelHandle` guarantees `child` is a ReactElement<PanelHandleProps>.
      const handleEl = child as ReactElement<PanelHandleProps>
      if (panels.length > 0) {
        handles.set(panels.length - 1, handleEl.props)
      }
    }
  }

  return { panels, handles }
}

function flattenFragmentChildren(children: ReactNode): ReactNode[] {
  const out: ReactNode[] = []
  for (const child of Children.toArray(children)) {
    if (isValidElement<{ readonly children?: ReactNode }>(child) && child.type === Fragment) {
      out.push(...flattenFragmentChildren(child.props.children))
    } else {
      out.push(child)
    }
  }
  return out
}

function buildInitialCollapsedMap(
  panels: readonly DeclarativePanelItem[]
): Record<string, boolean> {
  const map: Record<string, boolean> = {}
  for (const panel of panels) {
    map[panel.props.id] = Boolean(panel.props.collapsed ?? panel.props.defaultCollapsed)
  }
  return map
}
