// SSR-safe state controller for TabGroup: lifecycle, pinned/preview invariants, async close approval, undo stack, and serialization.
import type { ReactNode } from 'react'
import { clamp } from '../../utils/index.js'
import { getTabRegistryDefinition, type ErasedTabTypeDefinition } from './registry.js'
import type {
  TabController,
  TabControllerHandle,
  TabControllerSnapshot,
  TabInstance,
  TabInstanceActions,
  TabOpenInput,
  TabRegistry,
  TabRenderState,
  TabStatus
} from './types.js'

export type InitialTabInput = Omit<TabInstance<unknown>, 'createdAt' | 'params' | 'type'> & {
  readonly type?: string
  readonly params?: unknown
  readonly createdAt?: number
}

export interface CreateTabControllerOptions<TMap extends object = Record<string, unknown>> {
  readonly registry?: TabRegistry<TMap>
  readonly initialTabs?: readonly InitialTabInput[]
  readonly initialActiveId?: string | null
  readonly maxUndoHistory?: number
  /** Whether the final remaining tab can be closed (defaults to true). */
  readonly allowCloseLast?: boolean
  readonly onBeforeClose?: (tab: TabInstance<unknown>) => boolean | Promise<boolean>
  /** Edge-triggered: fires only when tab count transitions from > 0 to 0. */
  readonly onEmpty?: () => void
  readonly generateId?: () => string
}

/** Private controller bridge consumed by TabBar, TabViewport, and dnd/SortableTabBar via WeakMap. */
export interface TabControllerInternals {
  readonly allowCloseLast: boolean
  getDefinition(type: string): ErasedTabTypeDefinition | undefined
  createActions(tabId: string): TabInstanceActions<unknown>
  getErasedController(): TabController<Record<string, unknown>>
  duplicate(id: string): TabInstance<unknown> | null
  moveWithPin(fromIndex: number, toIndex: number, nextPinned: boolean): void
  detachTab(id: string): TabInstance<unknown> | null
  attachTab(
    tab: TabInstance<unknown>,
    targetIndex: number,
    options?: { readonly pinned?: boolean }
  ): TabInstance<unknown>
}

interface ClosedTabEntry {
  readonly tab: TabInstance<unknown>
  readonly index: number
}

interface SerializedTabPayload {
  readonly id: string
  readonly type: string
  readonly title: string
  readonly subtitle?: string
  readonly pinned?: boolean
  readonly preview?: boolean
  readonly dirty?: boolean
  readonly closable?: boolean
  readonly renameable?: boolean
  readonly disabled?: boolean
  readonly status?: TabStatus
  readonly loadingOverlay?: boolean
  readonly keepAlive?: boolean
  readonly params?: unknown
  readonly createdAt: number
}

interface SerializedSnapshotPayload {
  readonly version: 1
  readonly activeId: string | null
  readonly tabs: readonly SerializedTabPayload[]
}

const DEFAULT_MAX_UNDO = 20
const SERIALIZED_VERSION = 1
const VALID_STATUSES: ReadonlySet<string> = new Set<TabStatus>([
  'idle',
  'loading',
  'running',
  'error'
])

const CONTROLLER_INTERNALS = new WeakMap<TabControllerHandle, TabControllerInternals>()

function isValidStatus(value: unknown): value is TabStatus {
  return typeof value === 'string' && VALID_STATUSES.has(value)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function resolveDefinitionIcon(
  def: ErasedTabTypeDefinition | undefined,
  params: unknown
): ReactNode | ((state: TabRenderState) => ReactNode) | undefined {
  if (!def || def.icon === undefined) return undefined
  const defIcon = def.icon
  if (typeof defIcon === 'function') {
    return (state: TabRenderState) => defIcon(params, state)
  }
  return defIcon
}

function countPinnedTabs(tabs: readonly TabInstance<unknown>[]): number {
  let count = 0
  for (const tab of tabs) {
    if (tab.pinned) {
      count += 1
    }
  }
  return count
}

function findNextActiveId(
  nextTabs: readonly TabInstance<unknown>[],
  closedIndex: number
): string | null {
  for (let i = closedIndex; i < nextTabs.length; i += 1) {
    const candidate = nextTabs[i]
    if (candidate && !candidate.disabled) return candidate.id
  }
  for (let i = Math.min(closedIndex - 1, nextTabs.length - 1); i >= 0; i -= 1) {
    const candidate = nextTabs[i]
    if (candidate && !candidate.disabled) return candidate.id
  }
  return null
}

function findFirstEnabledId(tabs: readonly TabInstance<unknown>[]): string | null {
  for (const tab of tabs) {
    if (!tab.disabled) return tab.id
  }
  return null
}

function enforceTabInvariants(rawTabs: readonly TabInstance<unknown>[]): TabInstance<unknown>[] {
  const seenIds = new Set<string>()
  const pinned: TabInstance<unknown>[] = []
  const normal: TabInstance<unknown>[] = []

  for (const tab of rawTabs) {
    if (!tab.id || seenIds.has(tab.id)) continue
    seenIds.add(tab.id)
    if (tab.pinned) {
      pinned.push(tab.preview ? { ...tab, preview: false } : tab)
    } else {
      normal.push(tab)
    }
  }

  // Enforce single-slot preview invariant: keep only the last preview tab.
  let lastPreviewIndex = -1
  for (let i = 0; i < normal.length; i += 1) {
    if (normal[i]?.preview) {
      lastPreviewIndex = i
    }
  }
  for (let i = 0; i < normal.length; i += 1) {
    const item = normal[i]
    if (item && item.preview && i !== lastPreviewIndex) {
      normal[i] = { ...item, preview: false }
    }
  }

  return [...pinned, ...normal]
}

function serializeTab(tab: TabInstance<unknown>): SerializedTabPayload {
  const payload: Record<string, unknown> = {
    id: tab.id,
    type: tab.type,
    title: tab.title,
    createdAt: tab.createdAt
  }
  if (tab.subtitle !== undefined) payload.subtitle = tab.subtitle
  if (tab.pinned !== undefined) payload.pinned = tab.pinned
  if (tab.preview !== undefined) payload.preview = tab.preview
  if (tab.dirty !== undefined) payload.dirty = tab.dirty
  if (tab.closable !== undefined) payload.closable = tab.closable
  if (tab.renameable !== undefined) payload.renameable = tab.renameable
  if (tab.disabled !== undefined) payload.disabled = tab.disabled
  if (tab.status !== undefined) payload.status = tab.status
  if (tab.loadingOverlay !== undefined) payload.loadingOverlay = tab.loadingOverlay
  if (tab.keepAlive !== undefined) payload.keepAlive = tab.keepAlive
  if (tab.params !== undefined) payload.params = tab.params
  // Why: all required SerializedTabPayload fields were assigned above and ReactNode fields (icon/badge/tooltip) were intentionally excluded.
  return payload as unknown as SerializedTabPayload
}

function normalizeInitialTab(
  input: InitialTabInput,
  registry: object | undefined,
  fallbackCreatedAt: number
): TabInstance<unknown> {
  const type = input.type ?? 'default'
  const def = getTabRegistryDefinition(registry, type)
  const params = input.params
  const icon = input.icon !== undefined ? input.icon : resolveDefinitionIcon(def, params)
  const pinned = Boolean(input.pinned)
  const preview = pinned ? false : Boolean(input.preview)

  return {
    ...input,
    type,
    params,
    icon,
    pinned,
    preview,
    dirty: Boolean(input.dirty),
    status: input.status ?? 'idle',
    createdAt: input.createdAt ?? fallbackCreatedAt
  }
}

export function getTabControllerInternals(
  handle: TabControllerHandle
): TabControllerInternals | undefined {
  return CONTROLLER_INTERNALS.get(handle)
}

export function createTabController<TMap extends object = Record<string, unknown>>(
  options?: CreateTabControllerOptions<TMap>
): TabController<TMap> {
  const registry = options?.registry
  const maxUndoHistory = Math.max(0, options?.maxUndoHistory ?? DEFAULT_MAX_UNDO)
  const allowCloseLast = options?.allowCloseLast ?? true
  const onBeforeCloseGlobal = options?.onBeforeClose
  const onEmptyCallback = options?.onEmpty
  let autoIdCounter = 0

  const nextUniqueId = (): string => {
    const customGenerator = options?.generateId
    if (customGenerator) {
      const candidate = customGenerator()
      if (candidate && !tabs.some((tab) => tab.id === candidate)) {
        return candidate
      }
    }
    let candidate = ''
    do {
      autoIdCounter += 1
      candidate = `tab-${autoIdCounter}`
    } while (tabs.some((tab) => tab.id === candidate))
    return candidate
  }

  const baseTimestamp = Date.now()
  let tabs: TabInstance<unknown>[] = enforceTabInvariants(
    (options?.initialTabs ?? []).map((item, idx) =>
      normalizeInitialTab(item, registry, baseTimestamp + idx)
    )
  )

  let activeId: string | null = (() => {
    if (options?.initialActiveId !== undefined) {
      if (options.initialActiveId === null) return null
      const match = tabs.find((tab) => tab.id === options.initialActiveId && !tab.disabled)
      return match ? match.id : findFirstEnabledId(tabs)
    }
    return findFirstEnabledId(tabs)
  })()

  const undoStack: ClosedTabEntry[] = []
  const customTitleIds = new Set<string>()
  const pendingCloses = new Map<string, Promise<boolean>>()
  const listeners = new Set<() => void>()

  let snapshot: TabControllerSnapshot = Object.freeze({
    tabs: Object.freeze([...tabs]),
    activeId,
    canUndoClose: false
  })

  // Frozen initial snapshot guarantees SSR hydration parity for useSyncExternalStore.
  const serverSnapshot: TabControllerSnapshot = snapshot

  const emit = (prevTabCount: number): void => {
    snapshot = Object.freeze({
      tabs: Object.freeze([...tabs]),
      activeId,
      canUndoClose: undoStack.length > 0
    })
    for (const listener of listeners) {
      listener()
    }
    if (prevTabCount > 0 && tabs.length === 0) {
      onEmptyCallback?.()
    }
  }

  const pushUndo = (entry: ClosedTabEntry): void => {
    if (maxUndoHistory <= 0) return
    undoStack.push(entry)
    if (undoStack.length > maxUndoHistory) {
      undoStack.splice(0, undoStack.length - maxUndoHistory)
    }
  }

  const activate = (id: string | null): void => {
    if (id === null) {
      if (activeId === null) return
      const prevCount = tabs.length
      activeId = null
      emit(prevCount)
      return
    }
    const target = tabs.find((tab) => tab.id === id)
    if (!target || target.disabled) return
    if (activeId === id) return
    const prevCount = tabs.length
    activeId = id
    emit(prevCount)
  }

  const pinTabInPlace = (id: string): boolean => {
    const index = tabs.findIndex((tab) => tab.id === id)
    if (index === -1) return false
    const current = tabs[index]
    if (!current || current.pinned) return false
    const updated: TabInstance<unknown> = { ...current, pinned: true, preview: false }
    const without = [...tabs.slice(0, index), ...tabs.slice(index + 1)]
    const pinnedCount = countPinnedTabs(without)
    tabs = [...without.slice(0, pinnedCount), updated, ...without.slice(pinnedCount)]
    return true
  }

  const pin = (id: string): void => {
    const prevCount = tabs.length
    if (pinTabInPlace(id)) {
      emit(prevCount)
    }
  }

  const unpin = (id: string): void => {
    const index = tabs.findIndex((tab) => tab.id === id)
    if (index === -1) return
    const current = tabs[index]
    if (!current || !current.pinned) return
    const prevCount = tabs.length
    const updated: TabInstance<unknown> = { ...current, pinned: false }
    const without = [...tabs.slice(0, index), ...tabs.slice(index + 1)]
    const pinnedCount = countPinnedTabs(without)
    tabs = [...without.slice(0, pinnedCount), updated, ...without.slice(pinnedCount)]
    emit(prevCount)
  }

  const keepOpen = (id: string): void => {
    const index = tabs.findIndex((tab) => tab.id === id)
    if (index === -1) return
    const current = tabs[index]
    if (!current || !current.preview) return
    const prevCount = tabs.length
    tabs = [...tabs.slice(0, index), { ...current, preview: false }, ...tabs.slice(index + 1)]
    emit(prevCount)
  }

  const rename = (id: string, title: string): void => {
    const trimmed = title.trim()
    if (!trimmed) return
    const index = tabs.findIndex((tab) => tab.id === id)
    if (index === -1) return
    const current = tabs[index]
    if (!current) return
    if (current.title === trimmed && !current.preview) return
    const prevCount = tabs.length
    customTitleIds.add(id)
    tabs = [
      ...tabs.slice(0, index),
      { ...current, title: trimmed, preview: false },
      ...tabs.slice(index + 1)
    ]
    emit(prevCount)
  }

  const setDirty = (id: string, dirty: boolean): void => {
    const index = tabs.findIndex((tab) => tab.id === id)
    if (index === -1) return
    const current = tabs[index]
    if (!current) return
    const nextPreview = dirty ? false : Boolean(current.preview)
    if (Boolean(current.dirty) === dirty && Boolean(current.preview) === nextPreview) return
    const prevCount = tabs.length
    tabs = [
      ...tabs.slice(0, index),
      { ...current, dirty, preview: nextPreview },
      ...tabs.slice(index + 1)
    ]
    emit(prevCount)
  }

  const setStatus = (id: string, status: TabStatus): void => {
    const index = tabs.findIndex((tab) => tab.id === id)
    if (index === -1) return
    const current = tabs[index]
    if (!current || current.status === status) return
    const prevCount = tabs.length
    tabs = [...tabs.slice(0, index), { ...current, status }, ...tabs.slice(index + 1)]
    emit(prevCount)
  }

  const updateParams = <K extends keyof TMap & string>(
    id: string,
    updater: (prev: TMap[K]) => TMap[K]
  ): void => {
    const index = tabs.findIndex((tab) => tab.id === id)
    if (index === -1) return
    const current = tabs[index]
    if (!current) return
    const prevCount = tabs.length
    // Why: caller supplies updater matching the registered params type for tab id.
    const nextParams = updater(current.params as TMap[K])
    const def = getTabRegistryDefinition(registry, current.type)
    const nextTitle = !customTitleIds.has(id) && def ? def.title(nextParams) : current.title
    const nextSubtitle = def?.subtitle ? def.subtitle(nextParams) : current.subtitle
    const nextIcon = def?.icon !== undefined ? resolveDefinitionIcon(def, nextParams) : current.icon

    tabs = [
      ...tabs.slice(0, index),
      {
        ...current,
        title: nextTitle,
        subtitle: nextSubtitle,
        icon: nextIcon,
        params: nextParams
      },
      ...tabs.slice(index + 1)
    ]
    emit(prevCount)
  }

  const reorder = (fromIndex: number, toIndex: number): void => {
    if (
      fromIndex < 0 ||
      fromIndex >= tabs.length ||
      toIndex < 0 ||
      toIndex >= tabs.length ||
      fromIndex === toIndex
    ) {
      return
    }
    const moving = tabs[fromIndex]
    if (!moving) return
    const pinnedCount = countPinnedTabs(tabs)
    const clampedTarget = moving.pinned
      ? clamp(toIndex, 0, Math.max(0, pinnedCount - 1))
      : clamp(toIndex, pinnedCount, tabs.length - 1)
    if (clampedTarget === fromIndex) return
    const prevCount = tabs.length
    const nextTabs = [...tabs]
    const [removed] = nextTabs.splice(fromIndex, 1)
    if (!removed) return
    nextTabs.splice(clampedTarget, 0, removed)
    tabs = nextTabs
    emit(prevCount)
  }

  const moveWithPin = (fromIndex: number, toIndex: number, nextPinned: boolean): void => {
    if (fromIndex < 0 || fromIndex >= tabs.length) return
    const moving = tabs[fromIndex]
    if (!moving) return
    const prevCount = tabs.length
    const remaining = [...tabs.slice(0, fromIndex), ...tabs.slice(fromIndex + 1)]
    const remainingPinned = countPinnedTabs(remaining)
    const clampedTarget = nextPinned
      ? clamp(toIndex, 0, remainingPinned)
      : clamp(toIndex, remainingPinned, remaining.length)
    const updated: TabInstance<unknown> = {
      ...moving,
      pinned: nextPinned,
      preview: nextPinned ? false : moving.preview
    }
    remaining.splice(clampedTarget, 0, updated)
    tabs = remaining
    emit(prevCount)
  }

  const close = (id: string): Promise<boolean> => {
    const existingPending = pendingCloses.get(id)
    if (existingPending) {
      return existingPending
    }

    if (!allowCloseLast && tabs.length <= 1) {
      return Promise.resolve(false)
    }

    const initialTab = tabs.find((tab) => tab.id === id)
    if (!initialTab || initialTab.closable === false) {
      return Promise.resolve(false)
    }

    let settled = false
    const task = (async (): Promise<boolean> => {
      try {
        const def = getTabRegistryDefinition(registry, initialTab.type)
        if (def?.onBeforeClose) {
          const allowedByDef = await def.onBeforeClose(initialTab)
          if (!allowedByDef) return false
        }
        if (onBeforeCloseGlobal) {
          const allowedByGlobal = await onBeforeCloseGlobal(initialTab)
          if (!allowedByGlobal) return false
        }

        if (!allowCloseLast && tabs.length <= 1) return false

        const currentIndex = tabs.findIndex((tab) => tab.id === id)
        if (currentIndex === -1) return false
        const currentTab = tabs[currentIndex]
        if (!currentTab || currentTab.closable === false) return false

        const prevCount = tabs.length
        const nextTabs = [...tabs.slice(0, currentIndex), ...tabs.slice(currentIndex + 1)]
        tabs = nextTabs
        customTitleIds.delete(id)
        pushUndo({ tab: currentTab, index: currentIndex })

        if (activeId === id) {
          activeId = findNextActiveId(nextTabs, currentIndex)
        }
        emit(prevCount)
        return true
      } finally {
        settled = true
        pendingCloses.delete(id)
      }
    })()

    if (!settled) {
      pendingCloses.set(id, task)
    }
    return task
  }

  const closeBatch = async (targetIds: readonly string[]): Promise<void> => {
    for (const targetId of targetIds) {
      await close(targetId)
    }
  }

  const closeOthers = async (id: string): Promise<void> => {
    const targets = tabs
      .filter((tab) => tab.id !== id && !tab.pinned && tab.closable !== false)
      .map((tab) => tab.id)
    await closeBatch(targets)
  }

  const closeToRight = async (id: string): Promise<void> => {
    const anchorIndex = tabs.findIndex((tab) => tab.id === id)
    if (anchorIndex === -1) return
    const targets = tabs
      .slice(anchorIndex + 1)
      .filter((tab) => !tab.pinned && tab.closable !== false)
      .map((tab) => tab.id)
    await closeBatch(targets)
  }

  const closeAll = async (): Promise<void> => {
    if (!allowCloseLast) {
      if (tabs.length <= 1) return
      const hasProtectedTab = tabs.some((tab) => tab.pinned || tab.closable === false)
      const keepId = hasProtectedTab ? null : (activeId ?? tabs[0]?.id ?? null)
      const targets = tabs
        .filter((tab) => tab.id !== keepId && !tab.pinned && tab.closable !== false)
        .map((tab) => tab.id)
      await closeBatch(targets)
      return
    }
    const targets = tabs.filter((tab) => !tab.pinned && tab.closable !== false).map((tab) => tab.id)
    await closeBatch(targets)
  }

  const open = <K extends keyof TMap & string>(
    input: TabOpenInput<TMap, K>
  ): TabInstance<TMap[K]> => {
    const prevCount = tabs.length
    const type = input.type ?? 'default'
    const params: unknown = input.params
    const def = getTabRegistryDefinition(registry, type)

    // 1. Deduplicate by explicit id first, then by registered dedupeKey.
    let existingIndex = -1
    if (input.id !== undefined) {
      const idMatchIndex = tabs.findIndex((tab) => tab.id === input.id)
      if (idMatchIndex !== -1) {
        const matched = tabs[idMatchIndex]
        if (matched && matched.type !== type) {
          throw new Error(
            `Tab "${input.id}" already exists with type "${matched.type}" and cannot be opened as type "${type}".`
          )
        }
        existingIndex = idMatchIndex
      }
    }
    if (existingIndex === -1 && def?.dedupeKey) {
      const targetKey = def.dedupeKey(params)
      if (targetKey !== null) {
        existingIndex = tabs.findIndex(
          (tab) => tab.type === type && def.dedupeKey?.(tab.params) === targetKey
        )
      }
    }

    if (existingIndex !== -1) {
      const existing = tabs[existingIndex]
      if (existing) {
        let nextTab = existing
        let mutated = false

        if (existing.preview && input.preview === false) {
          nextTab = { ...nextTab, preview: false }
          mutated = true
        }
        if (input.status !== undefined && existing.status !== input.status) {
          nextTab = { ...nextTab, status: input.status }
          mutated = true
        }
        if (mutated) {
          tabs = [...tabs.slice(0, existingIndex), nextTab, ...tabs.slice(existingIndex + 1)]
        }
        if (input.pinned === true && !nextTab.pinned) {
          if (pinTabInPlace(nextTab.id)) {
            mutated = true
            nextTab = tabs.find((tab) => tab.id === existing.id) ?? nextTab
          }
        }
        if (!nextTab.disabled && activeId !== nextTab.id) {
          activeId = nextTab.id
          mutated = true
        }
        if (mutated) {
          emit(prevCount)
        }
        // Why: matched existing tab shares the same registered type K and params shape TMap[K].
        return nextTab as TabInstance<TMap[K]>
      }
    }

    const id = input.id ?? nextUniqueId()
    const pinned = Boolean(input.pinned)
    const preview = pinned ? false : Boolean(input.preview)
    const title = input.title ?? def?.title(params) ?? type
    const subtitle = def?.subtitle ? def.subtitle(params) : undefined
    const icon = resolveDefinitionIcon(def, params)

    const newTab: TabInstance<unknown> = {
      id,
      type,
      title,
      subtitle,
      icon,
      pinned,
      preview,
      dirty: false,
      closable: def?.closable,
      renameable: def?.renameable,
      keepAlive: def?.keepAlive,
      loadingOverlay: input.loadingOverlay ?? def?.loadingOverlay,
      status: input.status ?? 'idle',
      params,
      createdAt: Date.now()
    }

    if (preview) {
      const previewIndex = tabs.findIndex((tab) => tab.preview)
      if (previewIndex !== -1) {
        tabs = [...tabs.slice(0, previewIndex), newTab, ...tabs.slice(previewIndex + 1)]
      } else {
        tabs = [...tabs, newTab]
      }
    } else if (pinned) {
      const pinnedCount = countPinnedTabs(tabs)
      tabs = [...tabs.slice(0, pinnedCount), newTab, ...tabs.slice(pinnedCount)]
    } else {
      tabs = [...tabs, newTab]
    }

    activeId = newTab.id
    emit(prevCount)
    // Why: newly constructed tab carries params supplied by TabOpenInput<TMap, K>.
    return newTab as TabInstance<TMap[K]>
  }

  const duplicate = (id: string): TabInstance<unknown> | null => {
    const sourceIndex = tabs.findIndex((tab) => tab.id === id)
    if (sourceIndex === -1) return null
    const source = tabs[sourceIndex]
    if (!source) return null
    const prevCount = tabs.length
    const cloned: TabInstance<unknown> = {
      ...source,
      id: nextUniqueId(),
      pinned: false,
      preview: false,
      dirty: false,
      status: 'idle',
      createdAt: Date.now()
    }
    const pinnedCount = countPinnedTabs(tabs)
    const insertIndex = source.pinned ? pinnedCount : sourceIndex + 1
    tabs = [...tabs.slice(0, insertIndex), cloned, ...tabs.slice(insertIndex)]
    activeId = cloned.id
    emit(prevCount)
    return cloned
  }

  const detachTab = (id: string): TabInstance<unknown> | null => {
    const index = tabs.findIndex((tab) => tab.id === id)
    if (index === -1) return null
    const removed = tabs[index]
    if (!removed) return null
    const prevCount = tabs.length
    const nextTabs = [...tabs.slice(0, index), ...tabs.slice(index + 1)]
    tabs = nextTabs
    customTitleIds.delete(id)
    if (activeId === id) {
      activeId = findNextActiveId(nextTabs, index)
    }
    emit(prevCount)
    return removed
  }

  const attachTab = (
    tab: TabInstance<unknown>,
    targetIndex: number,
    attachOptions?: { readonly pinned?: boolean }
  ): TabInstance<unknown> => {
    const prevCount = tabs.length
    const nextPinned = attachOptions?.pinned ?? Boolean(tab.pinned)
    const existingIndex = tabs.findIndex((item) => item.id === tab.id)
    const nextId = existingIndex === -1 ? tab.id : nextUniqueId()
    const def = getTabRegistryDefinition(registry, tab.type)
    const icon = tab.icon !== undefined ? tab.icon : resolveDefinitionIcon(def, tab.params)
    const attached: TabInstance<unknown> = {
      ...tab,
      id: nextId,
      icon,
      pinned: nextPinned,
      preview: nextPinned ? false : Boolean(tab.preview)
    }
    const pinnedCount = countPinnedTabs(tabs)
    const insertIndex = nextPinned
      ? clamp(targetIndex, 0, pinnedCount)
      : clamp(targetIndex, pinnedCount, tabs.length)

    // Maintain single-slot preview invariant when attaching a preview tab.
    let baseTabs = tabs
    if (attached.preview) {
      baseTabs = tabs.map((item) => (item.preview ? { ...item, preview: false } : item))
    }

    tabs = [...baseTabs.slice(0, insertIndex), attached, ...baseTabs.slice(insertIndex)]
    if (!attached.disabled) {
      activeId = attached.id
    }
    emit(prevCount)
    return attached
  }

  const undoClose = (): TabInstance<unknown> | null => {
    const entry = undoStack.pop()
    if (!entry) return null
    const prevCount = tabs.length

    const existing = tabs.find((tab) => tab.id === entry.tab.id)
    if (existing) {
      if (!existing.disabled) {
        activeId = existing.id
      }
      emit(prevCount)
      return existing
    }

    const pinnedCount = countPinnedTabs(tabs)
    const insertIndex = entry.tab.pinned
      ? clamp(entry.index, 0, pinnedCount)
      : clamp(entry.index, pinnedCount, tabs.length)

    const restoredTab: TabInstance<unknown> =
      entry.tab.preview && tabs.some((item) => item.preview)
        ? { ...entry.tab, preview: false }
        : entry.tab

    tabs = [...tabs.slice(0, insertIndex), restoredTab, ...tabs.slice(insertIndex)]
    if (!restoredTab.disabled) {
      activeId = restoredTab.id
    }
    emit(prevCount)
    return restoredTab
  }

  const serialize = (): string => {
    const payload: SerializedSnapshotPayload = {
      version: SERIALIZED_VERSION,
      activeId,
      tabs: tabs.map(serializeTab)
    }
    return JSON.stringify(payload)
  }

  const deserialize = (raw: string): boolean => {
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      // Why: corrupted or malformed persisted JSON must return false safely without crashing hydration.
      return false
    }

    if (!isPlainRecord(parsed)) return false
    if (parsed.version !== SERIALIZED_VERSION) return false
    if (parsed.activeId !== null && typeof parsed.activeId !== 'string') return false
    if (!Array.isArray(parsed.tabs)) return false

    const restored: TabInstance<unknown>[] = []
    const seenIds = new Set<string>()
    const now = Date.now()
    for (let i = 0; i < parsed.tabs.length; i += 1) {
      const rawItem: unknown = parsed.tabs[i]
      if (!isPlainRecord(rawItem)) return false
      if (typeof rawItem.id !== 'string' || rawItem.id.length === 0) return false
      if (seenIds.has(rawItem.id)) return false
      seenIds.add(rawItem.id)
      if (typeof rawItem.title !== 'string') return false
      if (typeof rawItem.type !== 'string' || rawItem.type.length === 0) return false

      const def = getTabRegistryDefinition(registry, rawItem.type)
      if (registry && !def) return false
      const params: unknown = rawItem.params
      const pinned = rawItem.pinned === true
      const preview = pinned ? false : rawItem.preview === true
      const status: TabStatus = isValidStatus(rawItem.status) ? rawItem.status : 'idle'

      restored.push({
        id: rawItem.id,
        type: rawItem.type,
        title: rawItem.title,
        subtitle: typeof rawItem.subtitle === 'string' ? rawItem.subtitle : undefined,
        icon: resolveDefinitionIcon(def, params),
        pinned,
        preview,
        dirty: rawItem.dirty === true,
        closable: typeof rawItem.closable === 'boolean' ? rawItem.closable : def?.closable,
        renameable: typeof rawItem.renameable === 'boolean' ? rawItem.renameable : def?.renameable,
        disabled: rawItem.disabled === true ? true : undefined,
        status,
        loadingOverlay:
          typeof rawItem.loadingOverlay === 'boolean'
            ? rawItem.loadingOverlay
            : def?.loadingOverlay,
        keepAlive: typeof rawItem.keepAlive === 'boolean' ? rawItem.keepAlive : def?.keepAlive,
        params,
        createdAt: typeof rawItem.createdAt === 'number' ? rawItem.createdAt : now + i
      })
    }

    const prevCount = tabs.length
    const normalizedTabs = enforceTabInvariants(restored)
    const nextActiveId =
      parsed.activeId === null
        ? null
        : normalizedTabs.some((tab) => tab.id === parsed.activeId && !tab.disabled)
          ? parsed.activeId
          : findFirstEnabledId(normalizedTabs)

    tabs = normalizedTabs
    activeId = nextActiveId
    undoStack.length = 0
    customTitleIds.clear()
    emit(prevCount)
    return true
  }

  const controller: TabController<TMap> = {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => serverSnapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    open,
    activate,
    close,
    closeOthers,
    closeToRight,
    closeAll,
    pin,
    unpin,
    keepOpen,
    rename,
    setDirty,
    setStatus,
    updateParams,
    reorder,
    undoClose,
    serialize,
    deserialize
  }

  const createActions = (tabId: string): TabInstanceActions<unknown> => ({
    close: () => close(tabId),
    pin: (nextPinned = true) => {
      if (nextPinned) {
        pin(tabId)
      } else {
        unpin(tabId)
      }
    },
    keepOpen: () => keepOpen(tabId),
    rename: (title: string) => rename(tabId, title),
    setDirty: (dirty: boolean) => setDirty(tabId, dirty),
    setStatus: (status: TabStatus) => setStatus(tabId, status),
    updateParams: (updater) => {
      // Why: erased TabInstanceActions delegates directly into updateParams for tabId.
      updateParams(tabId, updater as (prev: TMap[keyof TMap & string]) => TMap[keyof TMap & string])
    }
  })

  CONTROLLER_INTERNALS.set(controller, {
    allowCloseLast,
    getDefinition: (type) => getTabRegistryDefinition(registry, type),
    createActions,
    getErasedController: () => {
      // Why: TabTypeDefinition.render casts controller back to TabController<TMap> at registration boundary.
      return controller as unknown as TabController<Record<string, unknown>>
    },
    duplicate,
    moveWithPin,
    detachTab,
    attachTab
  })

  return controller
}
