// Internal DOM hover-intent controller for floating left-edge viewer rail with pointerdown cancel and hull leave grace.
export interface RailHoverIntentOptions {
  readonly trigger: HTMLElement
  readonly panel: HTMLElement | null
  readonly openDelayMs?: number
  readonly closeDelayMs?: number
  readonly isOpen: () => boolean
  readonly canAutoClose?: () => boolean
  readonly onOpen: () => void
  readonly onClose: () => void
}

const DEFAULT_OPEN_DELAY_MS = 120
const DEFAULT_CLOSE_DELAY_MS = 150
const HULL_CORRIDOR_PADDING_PX = 10

/**
 * Attaches hover-intent listeners to a left-edge rail trigger and floating drawer panel.
 * Cancels pending hover opens on pointerdown so nearby split-panel resize drags never misfire the rail.
 */
export function attachRailHoverIntent({
  trigger,
  panel,
  openDelayMs = DEFAULT_OPEN_DELAY_MS,
  closeDelayMs = DEFAULT_CLOSE_DELAY_MS,
  isOpen,
  canAutoClose,
  onOpen,
  onClose
}: RailHoverIntentOptions): () => void {
  let openTimer: number | null = null
  let closeTimer: number | null = null

  const clearOpenTimer = () => {
    if (openTimer !== null) {
      window.clearTimeout(openTimer)
      openTimer = null
    }
  }

  const clearCloseTimer = () => {
    if (closeTimer !== null) {
      window.clearTimeout(closeTimer)
      closeTimer = null
    }
  }

  const isFocusInsidePanel = (): boolean =>
    panel !== null &&
    document.activeElement instanceof Node &&
    panel.contains(document.activeElement)

  const shouldSuppressAutoClose = (): boolean =>
    (canAutoClose !== undefined && !canAutoClose()) || isFocusInsidePanel()

  const scheduleOpen = () => {
    clearCloseTimer()
    if (isOpen() || openTimer !== null) {
      return
    }
    openTimer = window.setTimeout(() => {
      openTimer = null
      onOpen()
    }, openDelayMs)
  }

  const scheduleClose = () => {
    clearOpenTimer()
    if (!isOpen() || closeTimer !== null || shouldSuppressAutoClose()) {
      return
    }
    closeTimer = window.setTimeout(() => {
      closeTimer = null
      if (shouldSuppressAutoClose()) {
        return
      }
      onClose()
    }, closeDelayMs)
  }

  const handleTriggerPointerEnter = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    scheduleOpen()
  }

  const handleTriggerPointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    if (event.buttons !== 0) {
      clearOpenTimer()
      return
    }
    scheduleOpen()
  }

  const handleTriggerPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    clearOpenTimer()
    if (!isOpen()) return
    if (isPointInsideRailHull(event.clientX, event.clientY, trigger, panel)) {
      return
    }
    scheduleClose()
  }

  const handlePanelPointerEnter = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    clearCloseTimer()
  }

  const handlePanelPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    if (!isOpen()) return
    if (isPointInsideRailHull(event.clientX, event.clientY, trigger, panel)) {
      return
    }
    scheduleClose()
  }

  const handleGlobalPointerDown = () => {
    clearOpenTimer()
  }

  const handleGlobalPointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch' || !isOpen()) return
    if (isPointInsideRailHull(event.clientX, event.clientY, trigger, panel)) {
      clearCloseTimer()
    } else {
      scheduleClose()
    }
  }

  trigger.addEventListener('pointerenter', handleTriggerPointerEnter)
  trigger.addEventListener('pointermove', handleTriggerPointerMove)
  trigger.addEventListener('pointerleave', handleTriggerPointerLeave)
  panel?.addEventListener('pointerenter', handlePanelPointerEnter)
  panel?.addEventListener('pointerleave', handlePanelPointerLeave)
  window.addEventListener('pointerdown', handleGlobalPointerDown, true)
  window.addEventListener('pointermove', handleGlobalPointerMove, { passive: true })

  return () => {
    clearOpenTimer()
    clearCloseTimer()
    trigger.removeEventListener('pointerenter', handleTriggerPointerEnter)
    trigger.removeEventListener('pointermove', handleTriggerPointerMove)
    trigger.removeEventListener('pointerleave', handleTriggerPointerLeave)
    panel?.removeEventListener('pointerenter', handlePanelPointerEnter)
    panel?.removeEventListener('pointerleave', handlePanelPointerLeave)
    window.removeEventListener('pointerdown', handleGlobalPointerDown, true)
    window.removeEventListener('pointermove', handleGlobalPointerMove)
  }
}

function isPointInsideRailHull(
  clientX: number,
  clientY: number,
  trigger: HTMLElement,
  panel: HTMLElement | null
): boolean {
  const triggerRect = trigger.getBoundingClientRect()
  const panelRect = panel ? panel.getBoundingClientRect() : null
  const hasPanelBounds = panelRect !== null && panelRect.width > 0 && panelRect.height > 0

  const minX = hasPanelBounds
    ? Math.min(triggerRect.left, panelRect.left) - HULL_CORRIDOR_PADDING_PX
    : triggerRect.left - HULL_CORRIDOR_PADDING_PX
  const maxX = hasPanelBounds
    ? Math.max(triggerRect.right, panelRect.right) + HULL_CORRIDOR_PADDING_PX
    : triggerRect.right + HULL_CORRIDOR_PADDING_PX
  const minY = hasPanelBounds
    ? Math.min(triggerRect.top, panelRect.top) - HULL_CORRIDOR_PADDING_PX
    : triggerRect.top - HULL_CORRIDOR_PADDING_PX
  const maxY = hasPanelBounds
    ? Math.max(triggerRect.bottom, panelRect.bottom) + HULL_CORRIDOR_PADDING_PX
    : triggerRect.bottom + HULL_CORRIDOR_PADDING_PX

  return clientX >= minX && clientX <= maxX && clientY >= minY && clientY <= maxY
}
