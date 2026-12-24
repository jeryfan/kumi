// Native Pointer Events drag docking state machine for panel headers, grouped tabs, tear-out, and external drops (internal).
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { collectLeaves } from './tree.js'
import type {
  PanelControllerHandle,
  PanelDropTarget,
  PanelItem,
  PanelLeafNode,
  PanelPointerPayload
} from './types.js'

export interface ActivePanelDrag {
  readonly kind: 'panel' | 'item'
  readonly fromPanelId: string
  readonly panel: PanelLeafNode
  readonly item: PanelItem<unknown>
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  readonly currentX: number
  readonly currentY: number
  readonly active: boolean
  readonly dropTarget: PanelDropTarget | null
  readonly isSelfNoOp: boolean
}

export interface UsePanelDragOptions {
  readonly controller: PanelControllerHandle
  readonly enabled: boolean
  readonly onTearOut?: (
    panel: PanelLeafNode,
    item: PanelItem<unknown>,
    pointer: PanelPointerPayload
  ) => void
}

export interface UsePanelDragResult {
  readonly dragState: ActivePanelDrag | null
  readonly startDrag: (
    event: PointerEvent<HTMLElement>,
    panel: PanelLeafNode,
    item: PanelItem<unknown>,
    kind: 'panel' | 'item'
  ) => void
}

const DRAG_THRESHOLD_PX = 5

export function usePanelDrag({
  controller,
  enabled,
  onTearOut
}: UsePanelDragOptions): UsePanelDragResult {
  const [dragState, setDragState] = useState<ActivePanelDrag | null>(null)
  const dragRef = useRef<ActivePanelDrag | null>(null)
  const onTearOutRef = useRef(onTearOut)
  useIsomorphicLayoutEffect(() => {
    onTearOutRef.current = onTearOut
  }, [onTearOut])

  const clearDrag = useCallback(() => {
    dragRef.current = null
    setDragState(null)
  }, [])

  useEffect(() => {
    if (!enabled && dragRef.current !== null) {
      clearDrag()
    }
  }, [clearDrag, enabled])

  const isTrackingDrag = dragState !== null

  useEffect(() => {
    if (!isTrackingDrag) return

    const handlePointerMove = (event: globalThis.PointerEvent) => {
      const current = dragRef.current
      if (!current || event.pointerId !== current.pointerId) return
      if (event.pointerType === 'mouse' && event.buttons === 0) {
        clearDrag()
        return
      }

      const movedDist = Math.hypot(event.clientX - current.startX, event.clientY - current.startY)
      const isNowActive = current.active || movedDist >= DRAG_THRESHOLD_PX
      if (!isNowActive) return

      const rawTarget = controller.hitTestDropZone(event.clientX, event.clientY)
      const totalPanels = collectLeaves(controller.getSnapshot().root).length
      const selfNoOp = computeIsSelfNoOp(current, rawTarget, totalPanels)

      const next: ActivePanelDrag = {
        ...current,
        currentX: event.clientX,
        currentY: event.clientY,
        active: true,
        dropTarget: selfNoOp ? null : rawTarget,
        isSelfNoOp: selfNoOp
      }
      dragRef.current = next
      setDragState(next)
    }

    const handlePointerUp = (event: globalThis.PointerEvent) => {
      const current = dragRef.current
      if (!current || event.pointerId !== current.pointerId) return

      const wasActive = current.active
      const rawTarget = wasActive ? controller.hitTestDropZone(event.clientX, event.clientY) : null
      const totalPanels = collectLeaves(controller.getSnapshot().root).length
      const selfNoOp = wasActive ? computeIsSelfNoOp(current, rawTarget, totalPanels) : false
      const finalTarget = selfNoOp ? null : rawTarget

      clearDrag()
      if (!wasActive || selfNoOp) return

      if (finalTarget) {
        const targetId = finalTarget.scope === 'group' ? '' : (finalTarget.targetPanelId ?? '')
        if (current.kind === 'item') {
          controller.moveItem(current.fromPanelId, current.item.id, targetId, finalTarget.zone)
        } else {
          controller.movePanel(current.fromPanelId, targetId, finalTarget.zone)
        }
        return
      }

      onTearOutRef.current?.(current.panel, current.item, {
        clientX: event.clientX,
        clientY: event.clientY,
        nativeEvent: event
      })
    }

    const handlePointerCancel = (event: globalThis.PointerEvent) => {
      const current = dragRef.current
      if (!current || event.pointerId !== current.pointerId) return
      clearDrag()
    }

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (!dragRef.current) return
      event.preventDefault()
      event.stopPropagation()
      clearDrag()
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerCancel)
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('blur', clearDrag)

    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerCancel)
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('blur', clearDrag)
    }
  }, [clearDrag, controller, isTrackingDrag])

  const startDrag = useCallback(
    (
      event: PointerEvent<HTMLElement>,
      panel: PanelLeafNode,
      item: PanelItem<unknown>,
      kind: 'panel' | 'item'
    ) => {
      if (!enabled || event.button !== 0 || event.defaultPrevented || dragRef.current !== null) {
        return
      }
      if (isInteractiveDragExclusion(event.target, event.currentTarget)) return
      event.preventDefault()

      const initial: ActivePanelDrag = {
        kind,
        fromPanelId: panel.id,
        panel,
        item,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        currentX: event.clientX,
        currentY: event.clientY,
        active: false,
        dropTarget: null,
        isSelfNoOp: false
      }
      dragRef.current = initial
      setDragState(initial)
    },
    [enabled]
  )

  return { dragState, startDrag }
}

function computeIsSelfNoOp(
  drag: ActivePanelDrag,
  target: PanelDropTarget | null,
  totalPanels: number
): boolean {
  if (!target) return false
  if (target.scope === 'group') {
    return drag.kind === 'panel' && totalPanels <= 1
  }
  if (target.targetPanelId !== drag.fromPanelId) return false
  if (drag.kind === 'panel') return true
  if (target.zone === 'center') return true
  return drag.panel.items.length <= 1
}

function isInteractiveDragExclusion(target: EventTarget | null, boundary: HTMLElement): boolean {
  if (!(target instanceof Element)) return false
  let node: Element | null = target
  while (node && node !== boundary) {
    const tag = node.tagName.toLowerCase()
    if (
      (tag === 'button' && node.getAttribute('role') !== 'tab') ||
      tag === 'a' ||
      tag === 'input' ||
      tag === 'select' ||
      tag === 'textarea' ||
      node.hasAttribute('data-panel-no-drag')
    ) {
      return true
    }
    node = node.parentElement
  }
  return false
}
