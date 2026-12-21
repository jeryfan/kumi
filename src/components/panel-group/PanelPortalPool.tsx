// Flat keyed Portal projection pool preserving React component state and scroll across layout topology changes (internal).
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../../utils/index.js'
import { collectLeaves } from './tree.js'
import type { PanelItem, PanelLeafNode, PanelNode } from './types.js'

export interface ScrollOffset {
  readonly top: number
  readonly left: number
}

export interface PortalHostRegistry {
  subscribe(listener: () => void): () => void
  getVersion(): number
  mountHost(itemId: string, el: HTMLElement): void
  unmountHost(itemId: string, el: HTMLElement): void
  getHost(itemId: string): HTMLElement | null
  setParkingHost(el: HTMLElement | null): void
  getParkingHost(): HTMLElement | null
  getOrCreateItemContainer(itemId: string, unstyled: boolean): HTMLDivElement | null
  attachItemContainer(itemId: string, container: HTMLDivElement): void
  releaseItemContainer(itemId: string, container: HTMLDivElement): void
  saveScroll(itemId: string, top: number, left: number): void
  getScroll(itemId: string): ScrollOffset | undefined
}

export interface PanelPortalEntryData {
  readonly panel: PanelLeafNode
  readonly item: PanelItem<unknown>
  readonly active: boolean
  readonly maximized: boolean
}

export interface PanelPortalPoolProps {
  readonly root: PanelNode | null
  readonly activePanelId: string | null
  readonly maximizedPanelId: string | null
  readonly registry: PortalHostRegistry
  readonly unstyled: boolean
  readonly renderItem: (entry: PanelPortalEntryData) => ReactNode
  readonly onActivatePanel: (panelId: string) => void
}

const noopSubscribe = (): (() => void) => () => {}
const getClientHydrated = (): boolean => true
const getServerHydrated = (): boolean => false

export function useIsHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, getClientHydrated, getServerHydrated)
}

export function createPortalHostRegistry(): PortalHostRegistry {
  const hosts = new Map<string, HTMLElement>()
  const itemContainers = new Map<string, HTMLDivElement>()
  const scrollOffsets = new Map<string, ScrollOffset>()
  const listeners = new Set<() => void>()
  let parkingHost: HTMLElement | null = null
  let version = 0

  const notify = (): void => {
    version += 1
    for (const listener of listeners) {
      listener()
    }
  }

  const attachContainer = (itemId: string, container: HTMLDivElement): void => {
    const host = hosts.get(itemId)
    const targetParent = host ?? parkingHost
    if (!targetParent) return
    if (container.parentNode !== targetParent) {
      targetParent.appendChild(container)
    }
    if (host) {
      const saved = scrollOffsets.get(itemId)
      if (saved) {
        host.scrollTop = saved.top
        host.scrollLeft = saved.left
      }
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    getVersion() {
      return version
    },

    mountHost(itemId, el) {
      const prev = hosts.get(itemId)
      if (prev === el) return
      if (prev) {
        scrollOffsets.set(itemId, { top: prev.scrollTop, left: prev.scrollLeft })
      }
      hosts.set(itemId, el)
      const container = itemContainers.get(itemId)
      if (container) {
        attachContainer(itemId, container)
      }
      notify()
    },

    unmountHost(itemId, el) {
      // React 19 identity-guarded ref cleanup: never delete a newer mounted host for the same itemId.
      if (hosts.get(itemId) !== el) return
      scrollOffsets.set(itemId, { top: el.scrollTop, left: el.scrollLeft })
      hosts.delete(itemId)
      const container = itemContainers.get(itemId)
      if (container && parkingHost && container.parentNode === el) {
        parkingHost.appendChild(container)
      }
      notify()
    },

    getHost(itemId) {
      return hosts.get(itemId) ?? null
    },

    setParkingHost(el) {
      if (parkingHost === el) return
      parkingHost = el
      if (parkingHost) {
        for (const [itemId, container] of itemContainers.entries()) {
          if (!hosts.has(itemId) && container.parentNode !== parkingHost) {
            parkingHost.appendChild(container)
          }
        }
      }
      notify()
    },

    getParkingHost() {
      return parkingHost
    },

    getOrCreateItemContainer(itemId, unstyled) {
      const existing = itemContainers.get(itemId)
      if (existing) {
        existing.className = cx(!unstyled && 'kumi-panel-portal-item')
        return existing
      }
      if (typeof document === 'undefined') return null
      const container = document.createElement('div')
      container.setAttribute('data-slot', 'panel-portal-item')
      container.setAttribute('data-panel-item-id', itemId)
      container.className = cx(!unstyled && 'kumi-panel-portal-item')
      itemContainers.set(itemId, container)
      return container
    },

    attachItemContainer(itemId, container) {
      if (itemContainers.get(itemId) !== container) {
        itemContainers.set(itemId, container)
      }
      attachContainer(itemId, container)
    },

    releaseItemContainer(itemId, container) {
      // Identity-guarded cleanup ensures StrictMode remounts or newer entries are never wiped.
      if (itemContainers.get(itemId) !== container) return
      container.remove()
      itemContainers.delete(itemId)
      if (!hosts.has(itemId)) {
        scrollOffsets.delete(itemId)
      }
    },

    saveScroll(itemId, top, left) {
      scrollOffsets.set(itemId, { top, left })
    },

    getScroll(itemId) {
      return scrollOffsets.get(itemId)
    }
  }
}

export function PanelPortalPool({
  root,
  activePanelId,
  maximizedPanelId,
  registry,
  unstyled,
  renderItem,
  onActivatePanel
}: PanelPortalPoolProps): ReactNode {
  const parkingRef = useCallback(
    (el: HTMLDivElement | null) => {
      registry.setParkingHost(el)
    },
    [registry]
  )

  const entries = collectPortalEntries(root, activePanelId, maximizedPanelId)

  return (
    <>
      <div
        ref={parkingRef}
        hidden
        inert
        data-slot="panel-parking-host"
        className={cx(!unstyled && 'kumi-panel-parking-host') || undefined}
      />
      {entries.map((entry) => (
        <PortalEntry
          key={entry.item.id}
          entry={entry}
          registry={registry}
          unstyled={unstyled}
          renderItem={renderItem}
          onActivatePanel={onActivatePanel}
        />
      ))}
    </>
  )
}

interface PortalEntryProps {
  readonly entry: PanelPortalEntryData
  readonly registry: PortalHostRegistry
  readonly unstyled: boolean
  readonly renderItem: (entry: PanelPortalEntryData) => ReactNode
  readonly onActivatePanel: (panelId: string) => void
}

function PortalEntry({
  entry,
  registry,
  unstyled,
  renderItem,
  onActivatePanel
}: PortalEntryProps): ReactNode {
  useSyncExternalStore(registry.subscribe, registry.getVersion, registry.getVersion)

  // Stable per-item container created outside render ensures React's createPortal NEVER sees a
  // changed containerInfo, guaranteeing zero unmount/remount while reparenting live DOM.
  const [stableContainer, setStableContainer] = useState<HTMLDivElement | null>(null)
  const hostEl = registry.getHost(entry.item.id)
  const parkingEl = registry.getParkingHost()

  const contentWrapperRef = useRef<HTMLDivElement | null>(null)
  const panelIdRef = useRef(entry.panel.id)

  useLayoutEffect(() => {
    panelIdRef.current = entry.panel.id
  }, [entry.panel.id])

  useLayoutEffect(() => {
    const container = registry.getOrCreateItemContainer(entry.item.id, unstyled)
    if (!container) return
    container.className = cx(!unstyled && 'kumi-panel-portal-item')
    registry.attachItemContainer(entry.item.id, container)
    setStableContainer((prev) => (prev === container ? prev : container))
  }, [entry.item.id, registry, unstyled])

  useLayoutEffect(() => {
    if (!stableContainer) return
    registry.attachItemContainer(entry.item.id, stableContainer)
    if (hostEl) {
      const saved = registry.getScroll(entry.item.id)
      if (saved) {
        hostEl.scrollTop = saved.top
        hostEl.scrollLeft = saved.left
        if (contentWrapperRef.current) {
          contentWrapperRef.current.scrollTop = saved.top
          contentWrapperRef.current.scrollLeft = saved.left
        }
      }
    }
  }, [entry.item.id, hostEl, parkingEl, registry, stableContainer])

  useEffect(() => {
    if (!stableContainer) return undefined
    registry.attachItemContainer(entry.item.id, stableContainer)
    return () => {
      registry.releaseItemContainer(entry.item.id, stableContainer)
    }
  }, [entry.item.id, registry, stableContainer])

  const handleActivate = useCallback(() => {
    onActivatePanel(panelIdRef.current)
  }, [onActivatePanel])

  const handleScroll = useCallback(() => {
    const wrapper = contentWrapperRef.current
    if (!wrapper) return
    registry.saveScroll(entry.item.id, wrapper.scrollTop, wrapper.scrollLeft)
  }, [entry.item.id, registry])

  if (!stableContainer) {
    return null
  }

  return createPortal(
    <div
      ref={contentWrapperRef}
      data-slot="panel-portal-content"
      data-panel-item-id={entry.item.id}
      className={cx(!unstyled && 'kumi-panel-portal-content') || undefined}
      onPointerDownCapture={handleActivate}
      onFocusCapture={handleActivate}
      onScroll={handleScroll}
    >
      {renderItem(entry)}
    </div>,
    stableContainer
  )
}

function collectPortalEntries(
  root: PanelNode | null,
  activePanelId: string | null,
  maximizedPanelId: string | null
): readonly PanelPortalEntryData[] {
  const leaves = collectLeaves(root)
  const entries: PanelPortalEntryData[] = []
  for (const panel of leaves) {
    const isPanelActive = panel.id === activePanelId
    const isMaximized = panel.id === maximizedPanelId
    for (const item of panel.items) {
      entries.push({
        panel,
        item,
        active: isPanelActive && panel.activeItemId === item.id,
        maximized: isMaximized
      })
    }
  }
  return entries
}
