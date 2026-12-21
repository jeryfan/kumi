// Optional keyboard shortcuts hook for TabGroup controllers (Cmd/Ctrl+W, Cmd/Ctrl+Shift+T, Cmd/Ctrl+1..9, Ctrl+Tab).
import { useEffect, type RefObject } from 'react'
import type { TabControllerHandle } from './types.js'

export interface UseTabShortcutsOptions {
  readonly controller: TabControllerHandle
  /** Restricts shortcut handling to events inside this element; defaults to document when omitted. */
  readonly scopeRef?: RefObject<HTMLElement | null>
  readonly enabled?: boolean
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return target.closest('[contenteditable="true"], [contenteditable=""]') !== null
}

function findNextEnabledTabId(controller: TabControllerHandle, direction: 1 | -1): string | null {
  const { tabs, activeId } = controller.getSnapshot()
  const enabledTabs = tabs.filter((tab) => !tab.disabled)
  if (enabledTabs.length === 0) return null
  if (enabledTabs.length === 1) return enabledTabs[0]?.id ?? null

  const currentIdx = enabledTabs.findIndex((tab) => tab.id === activeId)
  if (currentIdx === -1) {
    return direction === 1
      ? (enabledTabs[0]?.id ?? null)
      : (enabledTabs[enabledTabs.length - 1]?.id ?? null)
  }
  const nextIdx = (currentIdx + direction + enabledTabs.length) % enabledTabs.length
  return enabledTabs[nextIdx]?.id ?? null
}

export function useTabShortcuts({
  controller,
  scopeRef,
  enabled = true
}: UseTabShortcutsOptions): void {
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) return
      if (isEditableElement(event.target)) return

      if (scopeRef) {
        const scope = scopeRef.current
        if (!scope) return
        const targetNode = event.target instanceof Node ? event.target : null
        if (!targetNode || !scope.contains(targetNode)) return
      }

      const mod = (event.metaKey || event.ctrlKey) && !event.altKey
      const key = event.key.toLowerCase()

      // Ctrl+Tab / Ctrl+Shift+Tab cycles tabs in order.
      if (event.ctrlKey && !event.metaKey && !event.altKey && event.key === 'Tab') {
        const nextId = findNextEnabledTabId(controller, event.shiftKey ? -1 : 1)
        if (nextId !== null) {
          event.preventDefault()
          controller.activate(nextId)
        }
        return
      }

      if (!mod) return

      // Cmd/Ctrl+Shift+T: Reopen closed tab.
      if (event.shiftKey && key === 't') {
        const { canUndoClose } = controller.getSnapshot()
        if (canUndoClose) {
          event.preventDefault()
          controller.undoClose()
        }
        return
      }

      if (event.shiftKey) return

      // Cmd/Ctrl+W: Close active tab (skips pinned and non-closable tabs).
      if (key === 'w') {
        const { tabs, activeId } = controller.getSnapshot()
        if (!activeId) return
        const activeTab = tabs.find((tab) => tab.id === activeId)
        if (!activeTab || activeTab.pinned || activeTab.closable === false) return
        event.preventDefault()
        void controller.close(activeId)
        return
      }

      // Cmd/Ctrl+1..9: Jump to tab 1..8, or last tab for 9.
      if (event.key.length === 1 && event.key >= '1' && event.key <= '9') {
        const { tabs } = controller.getSnapshot()
        if (tabs.length === 0) return
        const digit = Number(event.key)
        const targetTab = digit === 9 ? tabs[tabs.length - 1] : tabs[digit - 1]
        if (targetTab && !targetTab.disabled) {
          event.preventDefault()
          controller.activate(targetTab.id)
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [controller, scopeRef, enabled])
}
