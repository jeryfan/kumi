// Phase 3 optional sortable tab bar (@jeryfan/kumi/tab-group/dnd): intra-group & cross-group drag reorder, pinned boundary rules, tear-out, and external drops.
import {
  DndContext,
  DragOverlay,
  KeyboardCode,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode
} from 'react'
import { PortalAdapter } from '../../../adapters/index.js'
import { useKumi } from '../../../provider/index.js'
import { clamp, cx } from '../../../utils/index.js'
import { TabBarBase, type InternalTabBarDndIntegration, type TabItemDndProps } from '../TabBar.js'
import { useTabGroupInternal } from '../context.js'
import { getTabControllerInternals } from '../controller.js'
import type {
  SortableTabBarProps,
  TabControllerHandle,
  TabGroupOrientation,
  TabItem,
  TabPointerPayload
} from '../types.js'
import { DropIndicator } from './DropIndicator.js'

export interface TabGroupDndProviderProps {
  readonly children: ReactNode
  readonly unstyled?: boolean
}

export interface SortableDropPlan {
  readonly allowed: boolean
  readonly targetIndex: number
  readonly nextPinned: boolean
  readonly crossedBoundary: boolean
}

interface RegisteredDndGroup {
  readonly groupId: string
  readonly controller: TabControllerHandle | null
  readonly tabs: readonly TabItem<unknown>[]
  readonly orientation: TabGroupOrientation
  readonly crossPinnedBoundary: 'forbid' | 'auto-pin'
  readonly onTearOut?: (tab: TabItem<unknown>, pointer: TabPointerPayload) => void
  readonly getListElement: () => HTMLDivElement | null
}

interface ActiveDragState {
  readonly sourceGroupId: string
  readonly tab: TabItem<unknown>
}

interface ActiveDropIndicator {
  readonly groupId: string
  readonly index: number
  readonly position: 'before' | 'after'
}

interface SortableTabData {
  readonly kind: 'tab'
  readonly groupId: string
  readonly tabId: string
  readonly index: number
  readonly tab: TabItem<unknown>
}

interface GroupContainerData {
  readonly kind: 'container'
  readonly groupId: string
}

interface SharedDndCoordinatorValue {
  readonly registerGroup: (group: RegisteredDndGroup) => () => void
  readonly dropIndicator: ActiveDropIndicator | null
  readonly isDragActive: boolean
}

const TEAR_OUT_MARGIN_PX = 24
const SORTABLE_ID_SEPARATOR = '::'
const CONTAINER_PREFIX = 'kumi-tab-group-container::'

const SharedDndCoordinatorContext = createContext<SharedDndCoordinatorValue | null>(null)

function encodeSortableId(groupId: string, tabId: string): string {
  return `${groupId}${SORTABLE_ID_SEPARATOR}${tabId}`
}

function encodeContainerId(groupId: string): string {
  return `${CONTAINER_PREFIX}${groupId}`
}

function isSortableTabData(data: unknown): data is SortableTabData {
  return (
    typeof data === 'object' &&
    data !== null &&
    'kind' in data &&
    (data as { readonly kind?: unknown }).kind === 'tab' // Why: runtime narrowing of dnd-kit custom DataRef payload.
  )
}

function isGroupContainerData(data: unknown): data is GroupContainerData {
  return (
    typeof data === 'object' &&
    data !== null &&
    'kind' in data &&
    (data as { readonly kind?: unknown }).kind === 'container' // Why: runtime narrowing of dnd-kit custom DataRef payload.
  )
}

function countPinned(tabs: readonly TabItem<unknown>[]): number {
  let count = 0
  for (const tab of tabs) {
    if (tab.pinned) count += 1
  }
  return count
}

/** Pure planner for intra-group sortable drops respecting `crossPinnedBoundary`. */
export function computeIntraGroupDropPlan({
  tabs,
  fromIndex,
  toIndex,
  crossPinnedBoundary
}: {
  readonly tabs: readonly TabItem<unknown>[]
  readonly fromIndex: number
  readonly toIndex: number
  readonly crossPinnedBoundary: 'forbid' | 'auto-pin'
}): SortableDropPlan {
  const moving = tabs[fromIndex]
  if (!moving || fromIndex < 0 || toIndex < 0 || toIndex >= tabs.length) {
    return { allowed: false, targetIndex: fromIndex, nextPinned: false, crossedBoundary: false }
  }

  const pinnedCount = countPinned(tabs)
  const isMovingPinned = Boolean(moving.pinned)
  const targetInPinnedZone = toIndex < pinnedCount
  const crossedBoundary = isMovingPinned !== targetInPinnedZone

  if (!crossedBoundary) {
    return {
      allowed: true,
      targetIndex: toIndex,
      nextPinned: isMovingPinned,
      crossedBoundary: false
    }
  }

  if (crossPinnedBoundary === 'forbid') {
    return {
      allowed: false,
      targetIndex: fromIndex,
      nextPinned: isMovingPinned,
      crossedBoundary: true
    }
  }

  return {
    allowed: true,
    targetIndex: toIndex,
    nextPinned: targetInPinnedZone,
    crossedBoundary: true
  }
}

/** Pure planner for cross-group drops respecting target `crossPinnedBoundary`. */
export function computeCrossGroupDropPlan({
  targetTabs,
  movingPinned,
  rawTargetIndex,
  crossPinnedBoundary
}: {
  readonly targetTabs: readonly TabItem<unknown>[]
  readonly movingPinned: boolean
  readonly rawTargetIndex: number
  readonly crossPinnedBoundary: 'forbid' | 'auto-pin'
}): SortableDropPlan {
  const pinnedCount = countPinned(targetTabs)
  const boundedIndex = clamp(rawTargetIndex, 0, targetTabs.length)
  const targetInPinnedZone = pinnedCount > 0 && boundedIndex < pinnedCount

  if (crossPinnedBoundary === 'auto-pin') {
    return {
      allowed: true,
      targetIndex: boundedIndex,
      nextPinned: targetInPinnedZone,
      crossedBoundary: movingPinned !== targetInPinnedZone
    }
  }

  // In 'forbid' mode, a tab keeps its pinned state and cannot be dropped inside the opposite zone.
  if (movingPinned && boundedIndex > pinnedCount) {
    return {
      allowed: false,
      targetIndex: pinnedCount,
      nextPinned: true,
      crossedBoundary: true
    }
  }
  if (!movingPinned && targetInPinnedZone) {
    return {
      allowed: false,
      targetIndex: pinnedCount,
      nextPinned: false,
      crossedBoundary: true
    }
  }

  return {
    allowed: true,
    targetIndex: boundedIndex,
    nextPinned: movingPinned,
    crossedBoundary: false
  }
}

/** Pure insertion index calculator for native HTML5 external drops onto a tab list. */
export function computeExternalDropIndex({
  tabRects,
  clientX,
  clientY,
  orientation,
  isRtl
}: {
  readonly tabRects: readonly DOMRect[]
  readonly clientX: number
  readonly clientY: number
  readonly orientation: TabGroupOrientation
  readonly isRtl: boolean
}): number {
  for (let i = 0; i < tabRects.length; i += 1) {
    const rect = tabRects[i]
    if (!rect) continue
    if (orientation === 'vertical') {
      const midpoint = rect.top + rect.height / 2
      if (clientY < midpoint) return i
    } else {
      const midpoint = rect.left + rect.width / 2
      if (isRtl ? clientX > midpoint : clientX < midpoint) {
        return i
      }
    }
  }
  return tabRects.length
}

function isPointInsideExpandedRect(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  margin: number
): boolean {
  if (rect.width === 0 && rect.height === 0) return false
  return (
    clientX >= rect.left - margin &&
    clientX <= rect.right + margin &&
    clientY >= rect.top - margin &&
    clientY <= rect.bottom + margin
  )
}

function isPointerActivatorEvent(event: Event | null): boolean {
  if (!event) return false
  if (typeof PointerEvent !== 'undefined' && event instanceof PointerEvent) return true
  if (typeof MouseEvent !== 'undefined' && event instanceof MouseEvent) return true
  return false
}

function resolvePointerPayload(
  lastPointerEvent: globalThis.PointerEvent | null,
  activatorEvent: Event | null
): TabPointerPayload | null {
  if (lastPointerEvent) {
    return {
      clientX: lastPointerEvent.clientX,
      clientY: lastPointerEvent.clientY,
      nativeEvent: lastPointerEvent
    }
  }
  if (typeof PointerEvent !== 'undefined' && activatorEvent instanceof PointerEvent) {
    return {
      clientX: activatorEvent.clientX,
      clientY: activatorEvent.clientY,
      nativeEvent: activatorEvent
    }
  }
  return null
}

function isPointerOutsideRegisteredGroups(
  groups: Iterable<RegisteredDndGroup>,
  pointerPayload: TabPointerPayload | null,
  hasOver: boolean
): boolean {
  if (!pointerPayload) return !hasOver
  let hasMeasuredAnyRect = false
  for (const group of groups) {
    const rect = group.getListElement()?.getBoundingClientRect()
    if (rect && (rect.width > 0 || rect.height > 0)) {
      hasMeasuredAnyRect = true
      if (
        isPointInsideExpandedRect(
          pointerPayload.clientX,
          pointerPayload.clientY,
          rect,
          TEAR_OUT_MARGIN_PX
        )
      ) {
        return false
      }
    }
  }
  if (hasMeasuredAnyRect) return true
  return !hasOver
}

function useDndCoordinatorEngine(unstyled: boolean): {
  readonly value: SharedDndCoordinatorValue
  readonly renderProvider: (children: ReactNode) => ReactNode
} {
  const groupsRef = useRef<Map<string, RegisteredDndGroup>>(new Map())
  const lastPointerRef = useRef<globalThis.PointerEvent | null>(null)
  const activeSourceGroupIdRef = useRef<string | null>(null)
  const isPointerDragRef = useRef<boolean>(false)
  const cleanupPointerListenersRef = useRef<(() => void) | null>(null)
  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null)
  const [dropIndicator, setDropIndicator] = useState<ActiveDropIndicator | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 }
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: {
        start: [KeyboardCode.Space],
        cancel: [KeyboardCode.Esc],
        end: [KeyboardCode.Space, KeyboardCode.Enter, KeyboardCode.Tab]
      }
    })
  )

  const stopTrackingPointer = useCallback(() => {
    cleanupPointerListenersRef.current?.()
    cleanupPointerListenersRef.current = null
  }, [])

  const startTrackingPointer = useCallback(() => {
    stopTrackingPointer()
    if (typeof document === 'undefined') return
    const recordPointer = (event: globalThis.PointerEvent): void => {
      lastPointerRef.current = event
      const sourceGroupId = activeSourceGroupIdRef.current
      if (!sourceGroupId) return
      const sourceGroup = groupsRef.current.get(sourceGroupId)
      if (!sourceGroup?.onTearOut) return
      const payload: TabPointerPayload = {
        clientX: event.clientX,
        clientY: event.clientY,
        nativeEvent: event
      }
      if (isPointerOutsideRegisteredGroups(groupsRef.current.values(), payload, true)) {
        setDropIndicator((prev) => (prev === null ? prev : null))
      }
    }
    document.addEventListener('pointermove', recordPointer, { capture: true, passive: true })
    document.addEventListener('pointerup', recordPointer, { capture: true, passive: true })
    cleanupPointerListenersRef.current = () => {
      document.removeEventListener('pointermove', recordPointer, { capture: true })
      document.removeEventListener('pointerup', recordPointer, { capture: true })
    }
  }, [stopTrackingPointer])

  useEffect(() => stopTrackingPointer, [stopTrackingPointer])

  const registerGroup = useCallback((group: RegisteredDndGroup) => {
    groupsRef.current.set(group.groupId, group)
    return () => {
      const current = groupsRef.current.get(group.groupId)
      if (current === group) {
        groupsRef.current.delete(group.groupId)
      }
    }
  }, [])

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      const activeData = event.active.data.current
      if (!isSortableTabData(activeData)) return
      const isPointerDrag = isPointerActivatorEvent(event.activatorEvent)
      isPointerDragRef.current = isPointerDrag
      activeSourceGroupIdRef.current = activeData.groupId
      if (isPointerDrag) {
        if (typeof PointerEvent !== 'undefined' && event.activatorEvent instanceof PointerEvent) {
          lastPointerRef.current = event.activatorEvent
        }
        startTrackingPointer()
      } else {
        stopTrackingPointer()
        lastPointerRef.current = null
      }
      setActiveDrag({
        sourceGroupId: activeData.groupId,
        tab: activeData.tab
      })
    },
    [startTrackingPointer, stopTrackingPointer]
  )

  const handleDragOver = useCallback((event: DragOverEvent) => {
    const activeData = event.active.data.current
    const overData = event.over?.data.current
    if (!isSortableTabData(activeData) || !overData) {
      setDropIndicator(null)
      return
    }

    const sourceGroup = groupsRef.current.get(activeData.groupId)
    if (!sourceGroup) {
      setDropIndicator(null)
      return
    }

    if (isPointerDragRef.current && sourceGroup.onTearOut && lastPointerRef.current) {
      const pointerPayload: TabPointerPayload = {
        clientX: lastPointerRef.current.clientX,
        clientY: lastPointerRef.current.clientY,
        nativeEvent: lastPointerRef.current
      }
      if (isPointerOutsideRegisteredGroups(groupsRef.current.values(), pointerPayload, true)) {
        setDropIndicator(null)
        return
      }
    }

    if (isSortableTabData(overData)) {
      const targetGroup = groupsRef.current.get(overData.groupId)
      if (!targetGroup) {
        setDropIndicator(null)
        return
      }
      if (overData.groupId === activeData.groupId) {
        if (activeData.index === overData.index) {
          setDropIndicator(null)
          return
        }
        const plan = computeIntraGroupDropPlan({
          tabs: sourceGroup.tabs,
          fromIndex: activeData.index,
          toIndex: overData.index,
          crossPinnedBoundary: sourceGroup.crossPinnedBoundary
        })
        if (!plan.allowed) {
          setDropIndicator(null)
          return
        }
        setDropIndicator({
          groupId: overData.groupId,
          index: plan.targetIndex,
          position: plan.targetIndex > activeData.index ? 'after' : 'before'
        })
        return
      }

      const plan = computeCrossGroupDropPlan({
        targetTabs: targetGroup.tabs,
        movingPinned: Boolean(activeData.tab.pinned),
        rawTargetIndex: overData.index,
        crossPinnedBoundary: targetGroup.crossPinnedBoundary
      })
      if (!plan.allowed) {
        setDropIndicator(null)
        return
      }
      setDropIndicator({
        groupId: overData.groupId,
        index: plan.targetIndex,
        position: 'before'
      })
      return
    }

    if (isGroupContainerData(overData)) {
      const targetGroup = groupsRef.current.get(overData.groupId)
      if (!targetGroup || overData.groupId === activeData.groupId) {
        setDropIndicator(null)
        return
      }
      const plan = computeCrossGroupDropPlan({
        targetTabs: targetGroup.tabs,
        movingPinned: Boolean(activeData.tab.pinned),
        rawTargetIndex: targetGroup.tabs.length,
        crossPinnedBoundary: targetGroup.crossPinnedBoundary
      })
      if (!plan.allowed) {
        setDropIndicator(null)
        return
      }
      setDropIndicator({
        groupId: overData.groupId,
        index: plan.targetIndex,
        position: plan.targetIndex === targetGroup.tabs.length ? 'after' : 'before'
      })
    }
  }, [])

  const handleDragCancel = useCallback(() => {
    stopTrackingPointer()
    activeSourceGroupIdRef.current = null
    isPointerDragRef.current = false
    setActiveDrag(null)
    setDropIndicator(null)
    lastPointerRef.current = null
  }, [stopTrackingPointer])

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const activeData = event.active.data.current
      const overData = event.over?.data.current
      const wasPointerDrag =
        isPointerDragRef.current || isPointerActivatorEvent(event.activatorEvent)
      const pointerPayload = wasPointerDrag
        ? resolvePointerPayload(lastPointerRef.current, event.activatorEvent)
        : null

      stopTrackingPointer()
      activeSourceGroupIdRef.current = null
      isPointerDragRef.current = false
      setActiveDrag(null)
      setDropIndicator(null)
      lastPointerRef.current = null

      if (!isSortableTabData(activeData)) return
      const sourceGroup = groupsRef.current.get(activeData.groupId)
      if (!sourceGroup) return

      // Detect tear-out only for pointer/mouse drags when the source group actually handles onTearOut.
      if (wasPointerDrag && sourceGroup.onTearOut) {
        const pointerOutsideAllGroups = isPointerOutsideRegisteredGroups(
          groupsRef.current.values(),
          pointerPayload,
          event.over !== null
        )
        if (pointerOutsideAllGroups) {
          const sourceRect = sourceGroup.getListElement()?.getBoundingClientRect() ?? null
          if (pointerPayload) {
            sourceGroup.onTearOut(activeData.tab, pointerPayload)
          } else if (event.over === null && sourceRect && typeof PointerEvent !== 'undefined') {
            const synthetic = new PointerEvent('pointerup', {
              clientX: sourceRect.left,
              clientY: sourceRect.bottom + TEAR_OUT_MARGIN_PX
            })
            sourceGroup.onTearOut(activeData.tab, {
              clientX: synthetic.clientX,
              clientY: synthetic.clientY,
              nativeEvent: synthetic
            })
          }
          return
        }
      }

      if (!overData) return

      // Intra-group reorder
      if (isSortableTabData(overData) && overData.groupId === activeData.groupId) {
        if (activeData.index === overData.index) return
        const plan = computeIntraGroupDropPlan({
          tabs: sourceGroup.tabs,
          fromIndex: activeData.index,
          toIndex: overData.index,
          crossPinnedBoundary: sourceGroup.crossPinnedBoundary
        })
        if (!plan.allowed) return
        const controller = sourceGroup.controller
        if (!controller) return
        if (plan.crossedBoundary) {
          const internals = getTabControllerInternals(controller)
          internals?.moveWithPin(activeData.index, plan.targetIndex, plan.nextPinned)
        } else {
          controller.reorder(activeData.index, plan.targetIndex)
        }
        return
      }

      // Cross-group transfer
      const targetGroupId = isSortableTabData(overData)
        ? overData.groupId
        : isGroupContainerData(overData)
          ? overData.groupId
          : null
      if (!targetGroupId || targetGroupId === activeData.groupId) return

      const targetGroup = groupsRef.current.get(targetGroupId)
      if (!targetGroup || !sourceGroup.controller || !targetGroup.controller) return

      const rawTargetIndex = isSortableTabData(overData) ? overData.index : targetGroup.tabs.length

      const plan = computeCrossGroupDropPlan({
        targetTabs: targetGroup.tabs,
        movingPinned: Boolean(activeData.tab.pinned),
        rawTargetIndex,
        crossPinnedBoundary: targetGroup.crossPinnedBoundary
      })
      if (!plan.allowed) return

      const sourceInternals = getTabControllerInternals(sourceGroup.controller)
      const targetInternals = getTabControllerInternals(targetGroup.controller)
      if (!sourceInternals || !targetInternals) return

      const detached = sourceInternals.detachTab(activeData.tabId)
      if (!detached) return
      targetInternals.attachTab(detached, plan.targetIndex, { pinned: plan.nextPinned })
    },
    [stopTrackingPointer]
  )

  const value = useMemo<SharedDndCoordinatorValue>(
    () => ({ registerGroup, dropIndicator, isDragActive: activeDrag !== null }),
    [registerGroup, dropIndicator, activeDrag]
  )

  const activeDragIcon = activeDrag?.tab.icon
    ? typeof activeDrag.tab.icon === 'function'
      ? activeDrag.tab.icon({
          active: true,
          pinned: Boolean(activeDrag.tab.pinned),
          preview: Boolean(activeDrag.tab.preview),
          dirty: Boolean(activeDrag.tab.dirty),
          status: activeDrag.tab.status ?? 'idle'
        })
      : activeDrag.tab.icon
    : null

  const renderProvider = (children: ReactNode): ReactNode => (
    <SharedDndCoordinatorContext.Provider value={value}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        {children}
        {activeDrag ? (
          <PortalAdapter unstyled={unstyled}>
            <DragOverlay dropAnimation={null}>
              <div
                data-slot="drag-overlay"
                className={cx(!unstyled && 'kumi-tab-drag-overlay') || undefined}
              >
                {activeDragIcon ? (
                  <span
                    data-slot="icon"
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-tab-icon') || undefined}
                  >
                    {activeDragIcon}
                  </span>
                ) : null}
                <span>{activeDrag.tab.title}</span>
              </div>
            </DragOverlay>
          </PortalAdapter>
        ) : null}
      </DndContext>
    </SharedDndCoordinatorContext.Provider>
  )

  return { value, renderProvider }
}

export function TabGroupDndProvider({
  children,
  unstyled = false
}: TabGroupDndProviderProps): ReactNode {
  const { renderProvider } = useDndCoordinatorEngine(unstyled)
  return renderProvider(children)
}

interface SortableTabWrapperProps {
  readonly groupId: string
  readonly tab: TabItem<unknown>
  readonly index: number
  readonly renderTabItem: (dndProps?: TabItemDndProps) => ReactNode
}

function SortableTabWrapper({
  groupId,
  tab,
  index,
  renderTabItem
}: SortableTabWrapperProps): ReactNode {
  const sortableData: SortableTabData = useMemo(
    () => ({
      kind: 'tab',
      groupId,
      tabId: tab.id,
      index,
      tab
    }),
    [groupId, tab, index]
  )

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: encodeSortableId(groupId, tab.id),
    disabled: Boolean(tab.disabled),
    data: sortableData
  })

  const dndProps: TabItemDndProps = useMemo(
    () => ({
      ref: setNodeRef,
      style: {
        transform: CSS.Transform.toString(transform),
        transition
      },
      // Why: dnd-kit DraggableAttributes is a plain key/value object of aria-* attributes.
      attributes: attributes as unknown as Record<string, unknown>,
      // Why: dnd-kit SyntheticListenerMap is a plain record of DOM event handlers.
      listeners: listeners as unknown as Record<string, unknown> | undefined,
      isDragging
    }),
    [setNodeRef, transform, transition, attributes, listeners, isDragging]
  )

  return renderTabItem(dndProps)
}

interface SortableTabBarInnerProps extends SortableTabBarProps {
  readonly coordinator: SharedDndCoordinatorValue
}

function SortableTabBarInner({
  coordinator,
  dndGroupId,
  crossPinnedBoundary = 'forbid',
  onTearOut,
  onExternalDrop,
  orientation = 'horizontal',
  ...barProps
}: SortableTabBarInnerProps): ReactNode {
  const ctx = useTabGroupInternal('SortableTabBar')
  const { dir } = useKumi()
  const fallbackId = useId()
  const groupId = dndGroupId ?? fallbackId
  const listElRef = useRef<HTMLDivElement | null>(null)
  const [externalDropIndex, setExternalDropIndex] = useState<number | null>(null)

  const containerData: GroupContainerData = useMemo(
    () => ({
      kind: 'container',
      groupId
    }),
    [groupId]
  )

  const { setNodeRef: setDroppableRef } = useDroppable({
    id: encodeContainerId(groupId),
    data: containerData
  })

  const groupRegistration = useMemo<RegisteredDndGroup>(
    () => ({
      groupId,
      controller: ctx.controllerHandle,
      tabs: ctx.tabs,
      orientation,
      crossPinnedBoundary,
      onTearOut,
      getListElement: () => listElRef.current
    }),
    [groupId, ctx.controllerHandle, ctx.tabs, orientation, crossPinnedBoundary, onTearOut]
  )

  useEffect(() => {
    return coordinator.registerGroup(groupRegistration)
  }, [coordinator, groupRegistration])

  const sortableIds = useMemo(
    () => ctx.tabs.map((tab) => encodeSortableId(groupId, tab.id)),
    [ctx.tabs, groupId]
  )

  const resolveExternalTargetIndex = useCallback(
    (event: DragEvent<HTMLDivElement>): number => {
      const listEl = listElRef.current
      if (!listEl) return ctx.tabs.length
      const tabEls = Array.from(listEl.querySelectorAll<HTMLElement>('[role="tab"]'))
      const tabRects = tabEls.map((el) => el.getBoundingClientRect())
      const computedDir =
        typeof getComputedStyle === 'function' ? getComputedStyle(listEl).direction : dir
      const isRtl = computedDir === 'rtl' || (computedDir !== 'ltr' && dir === 'rtl')
      return computeExternalDropIndex({
        tabRects,
        clientX: event.clientX,
        clientY: event.clientY,
        orientation,
        isRtl
      })
    },
    [ctx.tabs.length, orientation, dir]
  )

  const handleExternalDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!onExternalDrop) return
      event.preventDefault()
      const idx = resolveExternalTargetIndex(event)
      setExternalDropIndex((prev) => (prev === idx ? prev : idx))
    },
    [onExternalDrop, resolveExternalTargetIndex]
  )

  const handleExternalDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    const related = event.relatedTarget
    if (related instanceof Node && event.currentTarget.contains(related)) {
      return
    }
    setExternalDropIndex(null)
  }, [])

  const handleExternalDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!onExternalDrop) return
      event.preventDefault()
      const targetIndex = resolveExternalTargetIndex(event)
      setExternalDropIndex(null)
      onExternalDrop(event.dataTransfer, targetIndex)
    },
    [onExternalDrop, resolveExternalTargetIndex]
  )

  const activeDropIndicator = useMemo(() => {
    if (externalDropIndex !== null) {
      return {
        index: externalDropIndex,
        position: externalDropIndex === ctx.tabs.length ? ('after' as const) : ('before' as const)
      }
    }
    if (coordinator.dropIndicator?.groupId === groupId) {
      return {
        index: coordinator.dropIndicator.index,
        position: coordinator.dropIndicator.position
      }
    }
    return null
  }, [externalDropIndex, ctx.tabs.length, coordinator.dropIndicator, groupId])

  const listRefCallback = useCallback(
    (el: HTMLDivElement | null) => {
      listElRef.current = el
      setDroppableRef(el)
    },
    [setDroppableRef]
  )

  const dndIntegration = useMemo<InternalTabBarDndIntegration>(
    () => ({
      isDragActive: coordinator.isDragActive,
      listRefCallback,
      wrapList: (listContent) => (
        <SortableContext
          id={groupId}
          items={sortableIds}
          strategy={
            orientation === 'vertical' ? verticalListSortingStrategy : horizontalListSortingStrategy
          }
        >
          {listContent}
        </SortableContext>
      ),
      wrapTab: (tab, index, renderTabItem) => (
        <SortableTabWrapper
          groupId={groupId}
          tab={tab}
          index={index}
          renderTabItem={renderTabItem}
        />
      ),
      dropIndicator: activeDropIndicator,
      renderDropIndicator: (position) => (
        <DropIndicator orientation={orientation} position={position} unstyled={ctx.unstyled} />
      ),
      onListDragOver: onExternalDrop ? handleExternalDragOver : undefined,
      onListDragLeave: onExternalDrop ? handleExternalDragLeave : undefined,
      onListDrop: onExternalDrop ? handleExternalDrop : undefined
    }),
    [
      coordinator.isDragActive,
      listRefCallback,
      groupId,
      sortableIds,
      orientation,
      activeDropIndicator,
      ctx.unstyled,
      onExternalDrop,
      handleExternalDragOver,
      handleExternalDragLeave,
      handleExternalDrop
    ]
  )

  return <TabBarBase {...barProps} orientation={orientation} dndIntegration={dndIntegration} />
}

function StandaloneSortableTabBar(props: SortableTabBarProps): ReactNode {
  const ctx = useTabGroupInternal('SortableTabBar')
  const { value, renderProvider } = useDndCoordinatorEngine(ctx.unstyled)
  return renderProvider(<SortableTabBarInner {...props} coordinator={value} />)
}

export function SortableTabBar(props: SortableTabBarProps): ReactNode {
  const existingCoordinator = useContext(SharedDndCoordinatorContext)
  if (existingCoordinator) {
    return <SortableTabBarInner {...props} coordinator={existingCoordinator} />
  }
  return <StandaloneSortableTabBar {...props} />
}
