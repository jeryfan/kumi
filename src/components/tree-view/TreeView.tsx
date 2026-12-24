// VS Code / Figma-caliber virtualized WAI-ARIA TreeView with indent guides, ancestor-preserving filter, inline rename/create, drag-and-drop, async children, and context menu.
import { ChevronDown, ChevronRight, Loader2, Search, X } from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode
} from 'react'
import {
  DirectionAdapter,
  DropdownMenuAdapter,
  useIsomorphicLayoutEffect,
  VISUALLY_HIDDEN_STYLE,
  type AdapterMenuItem,
  type AdapterVirtualAnchor
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx } from '../../utils/index.js'
import {
  collectAllBranchIds,
  computeTreeDropPosition,
  computeTreeVirtualRange,
  findTypeaheadIndex,
  flattenVisibleTree,
  isDescendantOrSelf,
  splitHighlightSegments,
  type FlatTreeRow
} from './treeUtils.js'
import {
  DEFAULT_TREE_VIEW_LABELS,
  type TreeContextMenuItem,
  type TreeDropPosition,
  type TreeNodeData,
  type TreeStartCreateOptions,
  type TreeViewLabels,
  type TreeViewProps
} from './types.js'

const EMPTY_STRINGS: readonly string[] = []
const EMPTY_OVERRIDE_MAP: ReadonlyMap<string, boolean> = new Map()
const DEFAULT_OVERSCAN = 10
const TYPEAHEAD_RESET_MS = 500
const DRAG_AUTO_EXPAND_MS = 550
const DRAG_DATA_MIME = 'application/x-kumi-tree-node'
const BASE_ITEM_PAD = 8
const CHEVRON_CENTER_OFFSET = 7.5
const INTERACTIVE_ITEM_SELECTOR =
  'button, input, textarea, a, select, [role="button"], [contenteditable="true"]'

interface ContextMenuState<TData> {
  readonly sessionId: number
  readonly node: TreeNodeData<TData>
  readonly anchor: AdapterVirtualAnchor | HTMLElement | null
  readonly items: readonly AdapterMenuItem[]
}

interface RenamingState {
  readonly nodeId: string
  readonly initialLabel: string
  readonly draft: string
}

interface CreatingState {
  readonly parentId: string | null
  readonly draft: string
  readonly placeholder: string
}

interface DropTargetState {
  readonly targetId: string
  readonly position: TreeDropPosition
}

export function TreeView<TData = unknown>(props: TreeViewProps<TData>): ReactNode {
  const {
    nodes,
    expandedIds: controlledExpandedIds,
    defaultExpandedIds,
    defaultExpandAll = false,
    onExpandedIdsChange,
    expandOnClick = 'row',
    selectionMode = 'single',
    selectedIds: controlledSelectedIds,
    defaultSelectedIds = EMPTY_STRINGS,
    onSelectedIdsChange,
    activeId,
    searchable = false,
    searchQuery: controlledSearch,
    defaultSearchQuery = '',
    onSearchQueryChange,
    onActivate,
    onRename,
    onCreate,
    allowDrag = false,
    allowDropInsideLeaf = false,
    canDrop,
    onMoveNode,
    onLoadChildren,
    renderActions,
    renderEmpty,
    getContextMenuItems,
    indentGuides = true,
    indentSize = 16,
    itemHeight: propItemHeight,
    overscan = DEFAULT_OVERSCAN,
    virtualize = true,
    density: controlledDensity,
    emptyState,
    labels: customLabels,
    unstyled = false,
    classNames,
    className,
    style,
    ref,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    'aria-describedby': ariaDescribedBy,
    ...rest
  } = props

  const treeInstanceId = useId()
  const { dir: providerDir, density: providerDensity } = useKumi()
  const explicitDir = rest.dir === 'rtl' || rest.dir === 'ltr' ? rest.dir : undefined
  const stampedDir = explicitDir ?? (providerDir === 'rtl' ? 'rtl' : undefined)
  const density = controlledDensity ?? providerDensity
  const itemHeight = Math.max(18, propItemHeight ?? (density === 'compact' ? 24 : 28))
  const safeIndentSize = Math.max(8, indentSize)

  const labels = useMemo<TreeViewLabels>(
    () => ({ ...DEFAULT_TREE_VIEW_LABELS, ...customLabels }),
    [customLabels]
  )

  // Controlled / uncontrolled expanded IDs (supports async defaultExpandAll once nodes first arrive)
  const userToggledExpansionRef = useRef(false)
  const appliedInitialExpandAllRef = useRef(
    defaultExpandedIds !== undefined || (defaultExpandAll && nodes.length > 0)
  )
  const [uncontrolledExpanded, setUncontrolledExpanded] = useState<readonly string[]>(() => {
    if (defaultExpandedIds !== undefined) return defaultExpandedIds
    if (defaultExpandAll) return collectAllBranchIds(nodes)
    return EMPTY_STRINGS
  })
  const expandedIds = controlledExpandedIds ?? uncontrolledExpanded
  const expandedIdsRef = useRef(expandedIds)
  useIsomorphicLayoutEffect(() => {
    expandedIdsRef.current = expandedIds
  }, [expandedIds])

  const commitExpandedIds = useCallback(
    (next: readonly string[], fromUser = true) => {
      if (fromUser) userToggledExpansionRef.current = true
      expandedIdsRef.current = next
      if (controlledExpandedIds === undefined) setUncontrolledExpanded(next)
      onExpandedIdsChange?.(next)
    },
    [controlledExpandedIds, onExpandedIdsChange]
  )

  useEffect(() => {
    if (
      controlledExpandedIds !== undefined ||
      !defaultExpandAll ||
      appliedInitialExpandAllRef.current ||
      userToggledExpansionRef.current ||
      nodes.length === 0
    ) {
      return
    }
    appliedInitialExpandAllRef.current = true
    const allIds = collectAllBranchIds(nodes)
    if (allIds.length > 0) {
      commitExpandedIds(allIds, false)
    }
  }, [controlledExpandedIds, defaultExpandAll, nodes, commitExpandedIds])

  const expandedSet = useMemo(() => new Set(expandedIds), [expandedIds])

  // Controlled / uncontrolled selected IDs
  const [uncontrolledSelected, setUncontrolledSelected] =
    useState<readonly string[]>(defaultSelectedIds)
  const selectedIds = controlledSelectedIds ?? uncontrolledSelected
  const setSelectedIds = useCallback(
    (next: readonly string[]) => {
      if (controlledSelectedIds === undefined) setUncontrolledSelected(next)
      onSelectedIdsChange?.(next)
    },
    [controlledSelectedIds, onSelectedIdsChange]
  )
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const lastSelectedIdRef = useRef<string | null>(
    defaultSelectedIds[defaultSelectedIds.length - 1] ?? null
  )

  // Controlled / uncontrolled search query + transient search expand/collapse overrides keyed by query
  const [uncontrolledSearch, setUncontrolledSearch] = useState(defaultSearchQuery)
  const searchQuery = controlledSearch ?? uncontrolledSearch
  const setSearchQuery = useCallback(
    (next: string) => {
      if (controlledSearch === undefined) setUncontrolledSearch(next)
      onSearchQueryChange?.(next)
    },
    [controlledSearch, onSearchQueryChange]
  )
  const isSearching = searchQuery.trim().length > 0
  const [searchOverridesState, setSearchOverridesState] = useState<{
    readonly query: string
    readonly map: ReadonlyMap<string, boolean>
  }>(() => ({ query: searchQuery, map: EMPTY_OVERRIDE_MAP }))

  const effectiveSearchOverrides = useMemo<ReadonlyMap<string, boolean>>(
    () =>
      searchOverridesState.query === searchQuery ? searchOverridesState.map : EMPTY_OVERRIDE_MAP,
    [searchOverridesState, searchQuery]
  )

  useEffect(() => {
    setSearchOverridesState((prev) =>
      prev.query === searchQuery || prev.map.size === 0
        ? prev
        : { query: searchQuery, map: EMPTY_OVERRIDE_MAP }
    )
  }, [searchQuery])

  // Async lazy branch loading state
  const [loadingIds, setLoadingIds] = useState<ReadonlySet<string>>(() => new Set())
  const loadingIdsRef = useRef<Set<string>>(new Set())
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Flatten visible tree (auto-expands ancestors while searching without mutating user expandedIds)
  const flatRows = useMemo(
    () =>
      flattenVisibleTree(
        nodes,
        expandedSet,
        searchQuery,
        isSearching ? effectiveSearchOverrides : undefined
      ),
    [nodes, expandedSet, searchQuery, isSearching, effectiveSearchOverrides]
  )

  const rowIndexById = useMemo(() => {
    const map = new Map<string, number>()
    flatRows.forEach((row, idx) => map.set(row.id, idx))
    return map
  }, [flatRows])

  // Element map (O(1) lookup, zero CSS.escape dependency) + scroll & ResizeObserver refs
  const listRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const itemElementsRef = useRef<Map<string, HTMLDivElement>>(new Map())
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(0)

  const isRuntimeRtl = useCallback((): boolean => {
    if (stampedDir === 'rtl') return true
    if (explicitDir === 'ltr') return false
    const el = listRef.current
    if (el && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      return window.getComputedStyle(el).direction === 'rtl'
    }
    return false
  }, [stampedDir, explicitDir])

  const syncScrollMetrics = useCallback(() => {
    const el = listRef.current
    if (!el) return
    const nextTop = el.scrollTop
    const nextH = el.clientHeight
    setScrollTop((prev) => (Math.abs(prev - nextTop) >= 1 ? nextTop : prev))
    setViewportHeight((prev) => (prev === nextH ? prev : nextH))
  }, [])

  useIsomorphicLayoutEffect(() => {
    syncScrollMetrics()
    const el = listRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncScrollMetrics)
    observer.observe(el)
    return () => observer.disconnect()
  }, [syncScrollMetrics])

  const prevSearchRef = useRef(searchQuery)
  useIsomorphicLayoutEffect(() => {
    if (prevSearchRef.current !== searchQuery) {
      prevSearchRef.current = searchQuery
      const el = listRef.current
      if (el && el.scrollTop !== 0) el.scrollTop = 0
      setScrollTop(0)
    }
  }, [searchQuery])

  // Clamp scrollTop only when total content height or viewport shrinks (avoids fighting bottom padding scroll).
  const totalContentHeight = flatRows.length * itemHeight
  useIsomorphicLayoutEffect(() => {
    const el = listRef.current
    if (!el || viewportHeight <= 0) return
    const realMaxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
    const fallbackMaxScroll = Math.max(0, totalContentHeight - viewportHeight)
    const maxScroll = Math.max(realMaxScroll, fallbackMaxScroll)
    if (el.scrollTop > maxScroll + 1) {
      el.scrollTop = maxScroll
      setScrollTop(maxScroll)
    }
  }, [totalContentHeight, viewportHeight])

  const virtualRange = useMemo(
    () =>
      computeTreeVirtualRange(
        flatRows.length,
        scrollTop,
        viewportHeight,
        itemHeight,
        overscan,
        virtualize
      ),
    [flatRows.length, scrollTop, viewportHeight, itemHeight, overscan, virtualize]
  )

  const visibleSlice = useMemo(
    () => flatRows.slice(virtualRange.startIndex, virtualRange.endIndex),
    [flatRows, virtualRange.startIndex, virtualRange.endIndex]
  )

  // Roving focus management (survives virtual window jumps via pendingFocusIdRef + O(1) element map)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const pendingFocusIdRef = useRef<string | null>(null)

  const effectiveFocusedId = useMemo(() => {
    if (visibleSlice.length === 0) return null
    if (focusedId && visibleSlice.some((r) => r.id === focusedId)) return focusedId
    if (activeId && visibleSlice.some((r) => r.id === activeId)) return activeId
    const firstSelectedVisible = visibleSlice.find((r) => selectedSet.has(r.id))
    if (firstSelectedVisible) return firstSelectedVisible.id
    return visibleSlice[0]?.id ?? null
  }, [visibleSlice, focusedId, activeId, selectedSet])

  // Active ancestor chain for VS Code-style active indent guide tint (falls back to focused node if activeId is collapsed)
  const activeAncestorSet = useMemo(() => {
    const activeIdx = activeId ? rowIndexById.get(activeId) : undefined
    const targetIdx =
      activeIdx !== undefined
        ? activeIdx
        : effectiveFocusedId
          ? rowIndexById.get(effectiveFocusedId)
          : undefined
    if (targetIdx === undefined) return new Set<string>()
    const row = flatRows[targetIdx]
    if (!row) return new Set<string>()
    const set = new Set<string>()
    // Highlight the deepest active parent rail (or the open active branch itself) for clean visual focus.
    if (row.isBranch && row.isExpanded) {
      set.add(row.id)
    } else if (row.parentId !== null) {
      set.add(row.parentId)
    }
    return set
  }, [activeId, effectiveFocusedId, rowIndexById, flatRows])

  useIsomorphicLayoutEffect(() => {
    const pendingId = pendingFocusIdRef.current
    if (!pendingId) return
    pendingFocusIdRef.current = null
    const targetEl = itemElementsRef.current.get(pendingId)
    if (targetEl && targetEl.isConnected) {
      targetEl.focus({ preventScroll: true })
    }
  }, [focusedId, virtualRange.startIndex, virtualRange.endIndex])

  useEffect(() => {
    // Cancel any pending focus jump whenever search changes so we never steal focus from the search input.
    pendingFocusIdRef.current = null
  }, [searchQuery])

  const focusNodeByIndex = useCallback(
    (index: number) => {
      if (flatRows.length === 0) return
      const clampedIdx = clamp(index, 0, flatRows.length - 1)
      const row = flatRows[clampedIdx]
      if (!row) return

      pendingFocusIdRef.current = row.id
      setFocusedId(row.id)

      const listEl = listRef.current
      if (listEl && listEl.clientHeight > 0) {
        const targetTop = clampedIdx * itemHeight
        const targetBottom = targetTop + itemHeight + 4
        let nextScroll = listEl.scrollTop
        if (targetTop < listEl.scrollTop) {
          nextScroll = targetTop
        } else if (targetBottom > listEl.scrollTop + listEl.clientHeight) {
          nextScroll = Math.max(0, targetBottom - listEl.clientHeight)
        }
        if (Math.abs(nextScroll - listEl.scrollTop) >= 1) {
          listEl.scrollTop = nextScroll
          setScrollTop(nextScroll)
        }
      }

      const existing = itemElementsRef.current.get(row.id)
      if (existing && existing.isConnected) {
        pendingFocusIdRef.current = null
        existing.focus({ preventScroll: true })
      }
    },
    [flatRows, itemHeight]
  )

  // Branch expand / collapse with safe async lazy loading (catches sync throws, rolls back on rejection)
  const triggerLazyLoadIfNeeded = useCallback(
    (node: TreeNodeData<TData>, rollbackOnError: boolean) => {
      const needsLazyLoad =
        Boolean(onLoadChildren) &&
        Boolean(node.hasChildren) &&
        node.children === undefined &&
        !loadingIdsRef.current.has(node.id)
      if (!needsLazyLoad || !onLoadChildren) return

      loadingIdsRef.current.add(node.id)
      setLoadingIds(new Set(loadingIdsRef.current))
      let loadPromise: Promise<void>
      try {
        loadPromise = Promise.resolve(onLoadChildren(node))
      } catch (err) {
        // Why: Convert synchronous callback throws into rejected promises so rollback and spinner cleanup run uniformly.
        loadPromise = Promise.reject(err)
      }
      loadPromise
        .catch(() => {
          // Why: Host onLoadChildren handles its own error UI; roll back fake-expanded empty branch cleanly.
          if (mountedRef.current && rollbackOnError) {
            const current = expandedIdsRef.current
            if (current.includes(node.id)) {
              commitExpandedIds(
                current.filter((id) => id !== node.id),
                false
              )
            }
          }
        })
        .finally(() => {
          loadingIdsRef.current.delete(node.id)
          if (mountedRef.current) {
            setLoadingIds(new Set(loadingIdsRef.current))
          }
        })
    },
    [onLoadChildren, commitExpandedIds]
  )

  const expandBranch = useCallback(
    (node: TreeNodeData<TData>) => {
      if (node.disabled) return
      if (isSearching) {
        setSearchOverridesState((prev) => {
          const base = prev.query === searchQuery ? prev.map : EMPTY_OVERRIDE_MAP
          const next = new Map(base)
          next.set(node.id, true)
          return { query: searchQuery, map: next }
        })
        triggerLazyLoadIfNeeded(node, false)
        return
      }
      if (!expandedIdsRef.current.includes(node.id)) {
        commitExpandedIds([...expandedIdsRef.current, node.id], true)
      }
      triggerLazyLoadIfNeeded(node, true)
    },
    [isSearching, searchQuery, commitExpandedIds, triggerLazyLoadIfNeeded]
  )

  const collapseBranch = useCallback(
    (node: TreeNodeData<TData>) => {
      if (node.disabled) return
      if (isSearching) {
        setSearchOverridesState((prev) => {
          const base = prev.query === searchQuery ? prev.map : EMPTY_OVERRIDE_MAP
          const next = new Map(base)
          next.set(node.id, false)
          return { query: searchQuery, map: next }
        })
        return
      }
      if (!expandedIdsRef.current.includes(node.id)) return
      commitExpandedIds(
        expandedIdsRef.current.filter((id) => id !== node.id),
        true
      )
    },
    [isSearching, searchQuery, commitExpandedIds]
  )

  const toggleBranch = useCallback(
    (row: FlatTreeRow<TData>) => {
      if (row.node.disabled) return
      if (row.isExpanded) {
        collapseBranch(row.node)
      } else {
        expandBranch(row.node)
      }
    },
    [collapseBranch, expandBranch]
  )

  // Selection logic (single, multiple, Ctrl/Cmd toggle, Shift replace-or-union range)
  const applySelection = useCallback(
    (
      row: FlatTreeRow<TData>,
      options: { readonly multiToggle: boolean; readonly range: boolean }
    ) => {
      if (selectionMode === 'none' || row.node.disabled) return
      if (selectionMode === 'single') {
        setSelectedIds([row.id])
        lastSelectedIdRef.current = row.id
        return
      }

      if (options.range) {
        const anchorId =
          lastSelectedIdRef.current ??
          selectedIds[selectedIds.length - 1] ??
          effectiveFocusedId ??
          row.id
        const anchorIdx = rowIndexById.get(anchorId)
        if (anchorIdx !== undefined) {
          const start = Math.min(anchorIdx, row.index)
          const end = Math.max(anchorIdx, row.index)
          const next = options.multiToggle ? new Set(selectedIds) : new Set<string>()
          for (let i = start; i <= end; i += 1) {
            const entry = flatRows[i]
            if (entry && !entry.node.disabled) next.add(entry.id)
          }
          setSelectedIds(Array.from(next))
          return
        }
      }

      if (options.multiToggle) {
        const next = new Set(selectedIds)
        if (next.has(row.id)) next.delete(row.id)
        else next.add(row.id)
        setSelectedIds(Array.from(next))
        lastSelectedIdRef.current = row.id
        return
      }

      setSelectedIds([row.id])
      lastSelectedIdRef.current = row.id
    },
    [selectionMode, selectedIds, effectiveFocusedId, rowIndexById, flatRows, setSelectedIds]
  )

  // Inline rename state (single-settlement guard + IME safety + unmount/scroll cleanup)
  const [renaming, setRenaming] = useState<RenamingState | null>(null)
  const renamingNodeIdRef = useRef<string | null>(null)
  const renameSettledRef = useRef(false)
  const isComposingRef = useRef(false)
  const renameInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (renaming) {
      renameInputRef.current?.focus()
      renameInputRef.current?.select()
    }
  }, [renaming?.nodeId])

  // Clear rename if the target node disappears from the visible slice (filtered, collapsed, or scrolled out).
  useEffect(() => {
    if (!renaming) return
    const stillVisible = visibleSlice.some((row) => row.id === renaming.nodeId)
    if (!stillVisible) {
      renameSettledRef.current = true
      isComposingRef.current = false
      renamingNodeIdRef.current = null
      setRenaming(null)
    }
  }, [renaming, visibleSlice])

  const startRename = useCallback(
    (node: TreeNodeData<TData>) => {
      if (!onRename || node.disabled) return
      renameSettledRef.current = false
      isComposingRef.current = false
      renamingNodeIdRef.current = node.id
      setRenaming({
        nodeId: node.id,
        initialLabel: node.label,
        draft: node.label
      })
    },
    [onRename]
  )

  const cancelRename = useCallback(
    (restoreNodeId?: string) => {
      renameSettledRef.current = true
      isComposingRef.current = false
      renamingNodeIdRef.current = null
      setRenaming(null)
      if (restoreNodeId) {
        const idx = rowIndexById.get(restoreNodeId)
        if (idx !== undefined) focusNodeByIndex(idx)
      }
    },
    [rowIndexById, focusNodeByIndex]
  )

  const commitRename = useCallback(
    (node: TreeNodeData<TData>, initialLabel: string, draft: string, restoreFocus: boolean) => {
      if (renameSettledRef.current) return
      renameSettledRef.current = true
      isComposingRef.current = false
      renamingNodeIdRef.current = null
      setRenaming(null)
      const trimmed = draft.trim()
      if (trimmed.length > 0 && trimmed !== initialLabel) {
        onRename?.(node, trimmed)
      }
      if (restoreFocus) {
        const idx = rowIndexById.get(node.id)
        if (idx !== undefined) focusNodeByIndex(idx)
      }
    },
    [onRename, rowIndexById, focusNodeByIndex]
  )

  // Inline create state (single-settlement guard + IME safety)
  const [creating, setCreating] = useState<CreatingState | null>(null)
  const creatingActiveRef = useRef(false)
  const createSettledRef = useRef(false)
  const createComposingRef = useRef(false)
  const createInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (creating) {
      createInputRef.current?.focus()
      createInputRef.current?.select()
    }
  }, [creating?.parentId])

  const startCreate = useCallback(
    (options?: TreeStartCreateOptions) => {
      if (!onCreate) return
      const targetParentId = options?.parentId ?? null
      if (targetParentId !== null) {
        const parentIdx = rowIndexById.get(targetParentId)
        const parentRow = parentIdx !== undefined ? flatRows[parentIdx] : undefined
        if (parentRow && parentRow.isBranch && !parentRow.isExpanded) {
          expandBranch(parentRow.node)
        }
      }
      createSettledRef.current = false
      createComposingRef.current = false
      creatingActiveRef.current = true
      setCreating({
        parentId: targetParentId,
        draft: options?.defaultLabel ?? '',
        placeholder: options?.placeholder ?? labels.createPlaceholder
      })
    },
    [onCreate, rowIndexById, flatRows, expandBranch, labels.createPlaceholder]
  )

  const cancelCreate = useCallback(
    (restoreParentId?: string | null) => {
      createSettledRef.current = true
      createComposingRef.current = false
      creatingActiveRef.current = false
      setCreating(null)
      if (restoreParentId) {
        const idx = rowIndexById.get(restoreParentId)
        if (idx !== undefined) focusNodeByIndex(idx)
      }
    },
    [rowIndexById, focusNodeByIndex]
  )

  const commitCreate = useCallback(
    (parentId: string | null, draft: string, restoreFocus: boolean) => {
      if (createSettledRef.current) return
      createSettledRef.current = true
      createComposingRef.current = false
      creatingActiveRef.current = false
      setCreating(null)
      const trimmed = draft.trim()
      if (trimmed.length > 0) {
        onCreate?.(parentId, trimmed)
      }
      if (restoreFocus && parentId) {
        const idx = rowIndexById.get(parentId)
        if (idx !== undefined) focusNodeByIndex(idx)
      }
    },
    [onCreate, rowIndexById, focusNodeByIndex]
  )

  // Drag-and-drop state (circular-ancestor guard + auto-expand collapsed folders on hover)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const draggingIdRef = useRef<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null)
  const dragHoverExpandRef = useRef<{
    nodeId: string | null
    timer: number | null
  }>({
    nodeId: null,
    timer: null
  })

  const clearDragHoverTimer = useCallback(() => {
    if (dragHoverExpandRef.current.timer !== null) {
      window.clearTimeout(dragHoverExpandRef.current.timer)
      dragHoverExpandRef.current.timer = null
    }
    dragHoverExpandRef.current.nodeId = null
  }, [])

  const clearDragState = useCallback(() => {
    clearDragHoverTimer()
    draggingIdRef.current = null
    setDraggingId(null)
    setDropTarget(null)
  }, [clearDragHoverTimer])

  useEffect(() => () => clearDragHoverTimer(), [clearDragHoverTimer])

  const isValidDrop = useCallback(
    (sourceId: string, targetRow: FlatTreeRow<TData>, position: TreeDropPosition): boolean => {
      if (!sourceId || targetRow.node.disabled) return false
      if (isDescendantOrSelf(nodes, sourceId, targetRow.id)) return false
      const acceptsInside =
        allowDropInsideLeaf || targetRow.isBranch || Array.isArray(targetRow.node.children)
      if (position === 'inside' && !acceptsInside) return false
      if (canDrop && !canDrop(sourceId, targetRow.id, position)) return false
      return true
    },
    [nodes, allowDropInsideLeaf, canDrop]
  )

  const handleRowDragStart = useCallback(
    (event: ReactDragEvent<HTMLDivElement>, row: FlatTreeRow<TData>) => {
      if (!allowDrag || row.node.disabled || renaming?.nodeId === row.id) {
        event.preventDefault()
        return
      }
      const target = event.target instanceof Element ? event.target : null
      if (target && target !== event.currentTarget && target.closest(INTERACTIVE_ITEM_SELECTOR)) {
        event.preventDefault()
        return
      }
      draggingIdRef.current = row.id
      setDraggingId(row.id)
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData(DRAG_DATA_MIME, row.id)
        event.dataTransfer.setData('text/plain', row.id)
      }
    },
    [allowDrag, renaming?.nodeId]
  )

  const handleRowDragOver = useCallback(
    (event: ReactDragEvent<HTMLDivElement>, row: FlatTreeRow<TData>) => {
      if (!allowDrag) return
      const sourceId =
        draggingIdRef.current ??
        event.dataTransfer?.getData(DRAG_DATA_MIME) ??
        event.dataTransfer?.getData('text/plain') ??
        ''
      if (!sourceId) return

      const rect = event.currentTarget.getBoundingClientRect()
      const acceptsInside = allowDropInsideLeaf || row.isBranch || Array.isArray(row.node.children)
      const position = computeTreeDropPosition(event.clientY - rect.top, rect.height, acceptsInside)

      if (!isValidDrop(sourceId, row, position)) {
        clearDragHoverTimer()
        setDropTarget((prev) => (prev?.targetId === row.id ? null : prev))
        return
      }

      event.preventDefault()
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'move'
      }
      setDropTarget((prev) =>
        prev?.targetId === row.id && prev.position === position
          ? prev
          : { targetId: row.id, position }
      )

      if (position === 'inside' && row.isBranch && !row.isExpanded) {
        if (dragHoverExpandRef.current.nodeId !== row.id) {
          clearDragHoverTimer()
          dragHoverExpandRef.current.nodeId = row.id
          dragHoverExpandRef.current.timer = window.setTimeout(() => {
            dragHoverExpandRef.current.timer = null
            dragHoverExpandRef.current.nodeId = null
            expandBranch(row.node)
          }, DRAG_AUTO_EXPAND_MS)
        }
      } else if (dragHoverExpandRef.current.nodeId === row.id) {
        clearDragHoverTimer()
      }
    },
    [allowDrag, allowDropInsideLeaf, isValidDrop, clearDragHoverTimer, expandBranch]
  )

  const handleRowDragLeave = useCallback(
    (event: ReactDragEvent<HTMLDivElement>, row: FlatTreeRow<TData>) => {
      if (!allowDrag) return
      if (
        event.relatedTarget instanceof Node &&
        event.currentTarget.contains(event.relatedTarget)
      ) {
        return
      }
      if (dragHoverExpandRef.current.nodeId === row.id) {
        clearDragHoverTimer()
      }
      setDropTarget((prev) => (prev?.targetId === row.id ? null : prev))
    },
    [allowDrag, clearDragHoverTimer]
  )

  const handleRowDrop = useCallback(
    (event: ReactDragEvent<HTMLDivElement>, row: FlatTreeRow<TData>) => {
      if (!allowDrag) return
      const sourceId =
        draggingIdRef.current ||
        event.dataTransfer?.getData(DRAG_DATA_MIME) ||
        event.dataTransfer?.getData('text/plain') ||
        ''
      const rect = event.currentTarget.getBoundingClientRect()
      const acceptsInside = allowDropInsideLeaf || row.isBranch || Array.isArray(row.node.children)
      const position =
        dropTarget?.targetId === row.id
          ? dropTarget.position
          : computeTreeDropPosition(event.clientY - rect.top, rect.height, acceptsInside)

      event.preventDefault()
      event.stopPropagation()
      clearDragState()

      if (sourceId && isValidDrop(sourceId, row, position)) {
        onMoveNode?.(sourceId, row.id, position)
      }
    },
    [allowDrag, allowDropInsideLeaf, dropTarget, clearDragState, isValidDrop, onMoveNode]
  )

  // Non-modal anchored context menu state (0ms outside-click dismissal, instant A -> B right-click, clean focus return)
  const [contextMenu, setContextMenu] = useState<ContextMenuState<TData> | null>(null)
  const menuSessionCounterRef = useRef(0)

  // Close context menu if its target node disappears from the tree.
  useEffect(() => {
    if (!contextMenu) return
    if (!rowIndexById.has(contextMenu.node.id)) {
      setContextMenu(null)
    }
  }, [contextMenu, rowIndexById])

  const openContextMenuForNode = useCallback(
    (node: TreeNodeData<TData>, anchor: AdapterVirtualAnchor | HTMLElement | null) => {
      if (!getContextMenuItems || node.disabled) return
      const rowIdx = rowIndexById.get(node.id)
      const row = rowIdx !== undefined ? flatRows[rowIdx] : undefined
      const rawItems = getContextMenuItems(node, {
        startRename: () => {
          startRename(node)
        },
        startCreate: (options) => {
          const defaultParentId =
            row?.isBranch || Array.isArray(node.children) ? node.id : (row?.parentId ?? null)
          startCreate({
            ...options,
            parentId: options?.parentId !== undefined ? options.parentId : defaultParentId
          })
        }
      })
      if (rawItems.length === 0) return
      menuSessionCounterRef.current += 1
      setContextMenu({
        sessionId: menuSessionCounterRef.current,
        node,
        anchor,
        items: mapContextItems(rawItems)
      })
    },
    [getContextMenuItems, rowIndexById, flatRows, startRename, startCreate]
  )

  // Printable-character 500ms typeahead buffer
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({
    buffer: '',
    timer: null
  })
  useEffect(
    () => () => {
      if (typeaheadRef.current.timer !== null) {
        window.clearTimeout(typeaheadRef.current.timer)
      }
    },
    []
  )

  const handleItemKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
    row: FlatTreeRow<TData>
  ): void => {
    if (renaming?.nodeId === row.id) return
    const target = event.target instanceof Element ? event.target : null
    if (target && target !== event.currentTarget && target.closest(INTERACTIVE_ITEM_SELECTOR)) {
      return
    }

    const rtl = isRuntimeRtl()
    const expandKey = rtl ? 'ArrowLeft' : 'ArrowRight'
    const collapseKey = rtl ? 'ArrowRight' : 'ArrowLeft'
    const mod = event.metaKey || event.ctrlKey

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const nextIdx = clamp(row.index + 1, 0, flatRows.length - 1)
      focusNodeByIndex(nextIdx)
      if (event.shiftKey && selectionMode === 'multiple') {
        const nextRow = flatRows[nextIdx]
        if (nextRow) applySelection(nextRow, { multiToggle: false, range: true })
      }
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      const prevIdx = clamp(row.index - 1, 0, flatRows.length - 1)
      focusNodeByIndex(prevIdx)
      if (event.shiftKey && selectionMode === 'multiple') {
        const prevRow = flatRows[prevIdx]
        if (prevRow) applySelection(prevRow, { multiToggle: false, range: true })
      }
      return
    }
    if (event.key === 'PageDown') {
      event.preventDefault()
      const pageStep = Math.max(1, Math.floor((viewportHeight || 360) / itemHeight))
      const nextIdx = clamp(row.index + pageStep, 0, flatRows.length - 1)
      focusNodeByIndex(nextIdx)
      return
    }
    if (event.key === 'PageUp') {
      event.preventDefault()
      const pageStep = Math.max(1, Math.floor((viewportHeight || 360) / itemHeight))
      const prevIdx = clamp(row.index - pageStep, 0, flatRows.length - 1)
      focusNodeByIndex(prevIdx)
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      focusNodeByIndex(0)
      if (event.shiftKey && selectionMode === 'multiple') {
        const firstRow = flatRows[0]
        if (firstRow) applySelection(firstRow, { multiToggle: false, range: true })
      }
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      const lastIdx = flatRows.length - 1
      focusNodeByIndex(lastIdx)
      if (event.shiftKey && selectionMode === 'multiple') {
        const lastRow = flatRows[lastIdx]
        if (lastRow) applySelection(lastRow, { multiToggle: false, range: true })
      }
      return
    }
    if (mod && event.key.toLowerCase() === 'a' && selectionMode === 'multiple') {
      event.preventDefault()
      const allSelectable = flatRows.filter((r) => !r.node.disabled).map((r) => r.id)
      setSelectedIds(allSelectable)
      return
    }
    if (event.key === expandKey) {
      event.preventDefault()
      if (row.node.disabled || !row.isBranch) return
      if (!row.isExpanded) {
        expandBranch(row.node)
      } else {
        const nextRow = flatRows[row.index + 1]
        if (nextRow && nextRow.parentId === row.id) {
          focusNodeByIndex(row.index + 1)
        }
      }
      return
    }
    if (event.key === collapseKey) {
      event.preventDefault()
      if (row.isBranch && row.isExpanded && !row.node.disabled) {
        collapseBranch(row.node)
      } else if (row.parentId !== null) {
        const parentIdx = rowIndexById.get(row.parentId)
        if (parentIdx !== undefined) focusNodeByIndex(parentIdx)
      }
      return
    }
    if (event.key === '*') {
      event.preventDefault()
      const siblingsToExpand = flatRows.filter(
        (candidate) =>
          candidate.parentId === row.parentId &&
          candidate.isBranch &&
          !candidate.isExpanded &&
          !candidate.node.disabled
      )
      if (siblingsToExpand.length === 0) return
      if (isSearching) {
        setSearchOverridesState((prev) => {
          const base = prev.query === searchQuery ? prev.map : EMPTY_OVERRIDE_MAP
          const next = new Map(base)
          for (const sibling of siblingsToExpand) next.set(sibling.id, true)
          return { query: searchQuery, map: next }
        })
      } else {
        const nextExpanded = new Set(expandedIdsRef.current)
        for (const sibling of siblingsToExpand) nextExpanded.add(sibling.id)
        commitExpandedIds(Array.from(nextExpanded), true)
      }
      for (const sibling of siblingsToExpand) {
        triggerLazyLoadIfNeeded(sibling.node, !isSearching)
      }
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (row.node.disabled) return
      applySelection(row, { multiToggle: false, range: false })
      if (row.isBranch && expandOnClick === 'row') {
        toggleBranch(row)
      }
      onActivate?.(row.node)
      return
    }
    if (event.key === ' ') {
      // Allow mid-typeahead spaces (e.g. "Architecture Notes") to continue typeahead instead of toggling selection.
      if (typeaheadRef.current.buffer.length > 0) {
        event.preventDefault()
        if (typeaheadRef.current.timer !== null) {
          window.clearTimeout(typeaheadRef.current.timer)
        }
        typeaheadRef.current.buffer += ' '
        typeaheadRef.current.timer = window.setTimeout(() => {
          typeaheadRef.current.buffer = ''
          typeaheadRef.current.timer = null
        }, TYPEAHEAD_RESET_MS)
        const hitIdx = findTypeaheadIndex(flatRows, row.index, typeaheadRef.current.buffer)
        if (hitIdx >= 0) focusNodeByIndex(hitIdx)
        return
      }
      event.preventDefault()
      if (row.node.disabled) return
      applySelection(row, {
        multiToggle: selectionMode === 'multiple',
        range: event.shiftKey
      })
      return
    }
    if (event.key === 'F2') {
      if (onRename && !row.node.disabled) {
        event.preventDefault()
        startRename(row.node)
      }
      return
    }
    if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      if (getContextMenuItems && !row.node.disabled) {
        event.preventDefault()
        openContextMenuForNode(row.node, event.currentTarget)
      }
      return
    }

    // Printable-character WAI-ARIA typeahead jump (supports repeated-letter cycling)
    if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      event.key.trim().length > 0
    ) {
      if (typeaheadRef.current.timer !== null) {
        window.clearTimeout(typeaheadRef.current.timer)
      }
      typeaheadRef.current.buffer += event.key
      typeaheadRef.current.timer = window.setTimeout(() => {
        typeaheadRef.current.buffer = ''
        typeaheadRef.current.timer = null
      }, TYPEAHEAD_RESET_MS)
      const hitIdx = findTypeaheadIndex(flatRows, row.index, typeaheadRef.current.buffer)
      if (hitIdx >= 0) {
        focusNodeByIndex(hitIdx)
      }
    }
  }

  const handleRowClick = (
    event: ReactMouseEvent<HTMLDivElement>,
    row: FlatTreeRow<TData>
  ): void => {
    const target = event.target instanceof Element ? event.target : null
    if (target && target !== event.currentTarget && target.closest(INTERACTIVE_ITEM_SELECTOR)) {
      return
    }
    if (row.node.disabled) return

    setFocusedId(row.id)
    const isMultiModifier =
      selectionMode === 'multiple' && (event.metaKey || event.ctrlKey || event.shiftKey)
    applySelection(row, {
      multiToggle: event.metaKey || event.ctrlKey,
      range: event.shiftKey
    })
    // Modifier multi-select clicks select rows without accidentally toggling branches or opening files.
    if (isMultiModifier) return
    if (row.isBranch && expandOnClick === 'row') {
      toggleBranch(row)
    } else if (event.detail <= 1) {
      onActivate?.(row.node)
    }
  }

  const clearSearchAndFocus = useCallback(() => {
    setSearchQuery('')
    searchInputRef.current?.focus()
  }, [setSearchQuery])

  const renderCreateRow = (depth: number): ReactNode => {
    if (!creating) return null
    return (
      <div
        key="__kumi_tree_create__"
        data-slot="create-row"
        style={{
          height: itemHeight,
          paddingInlineStart: BASE_ITEM_PAD + depth * safeIndentSize
        }}
        className={
          cx(!unstyled && 'kumi-tree-item kumi-tree-create-row', classNames?.item) || undefined
        }
      >
        <span
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-tree-chevron-spacer') || undefined}
        />
        <input
          ref={createInputRef}
          type="text"
          aria-label={labels.createNode}
          placeholder={creating.placeholder}
          data-slot="create-input"
          value={creating.draft}
          className={
            cx(!unstyled && 'kumi-tree-create-input', classNames?.createInput) || undefined
          }
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.stopPropagation()}
          onChange={(event) =>
            setCreating((prev) => (prev ? { ...prev, draft: event.target.value } : null))
          }
          onCompositionStart={() => {
            createComposingRef.current = true
          }}
          onCompositionEnd={() => {
            createComposingRef.current = false
          }}
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              createComposingRef.current ||
              event.keyCode === 229
            ) {
              return
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              event.stopPropagation()
              commitCreate(creating.parentId, creating.draft, true)
            } else if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              cancelCreate(creating.parentId)
            }
          }}
          onBlur={() => commitCreate(creating.parentId, creating.draft, false)}
        />
      </div>
    )
  }

  const treeElement = (
    <div
      {...rest}
      ref={ref}
      dir={stampedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density}
      data-slot="root"
      style={style}
      className={cx(!unstyled && 'kumi-tree', classNames?.root, className) || undefined}
    >
      {searchable ? (
        <div
          data-slot="search-bar"
          className={cx(!unstyled && 'kumi-tree-search-bar', classNames?.searchBar) || undefined}
        >
          <div className={cx(!unstyled && 'kumi-tree-search-wrap') || undefined}>
            <Search
              size={12.5}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-tree-search-icon') || undefined}
            />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              aria-label={labels.searchLabel}
              placeholder={labels.searchPlaceholder}
              data-slot="search-input"
              className={
                cx(!unstyled && 'kumi-tree-search-input', classNames?.searchInput) || undefined
              }
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && searchQuery.length > 0) {
                  event.preventDefault()
                  setSearchQuery('')
                } else if (event.key === 'ArrowDown' && flatRows.length > 0) {
                  event.preventDefault()
                  focusNodeByIndex(0)
                }
              }}
            />
            {searchQuery.length > 0 ? (
              <button
                type="button"
                aria-label={labels.clearSearch}
                data-slot="search-clear"
                className={
                  cx(!unstyled && 'kumi-tree-search-clear', classNames?.searchClear) || undefined
                }
                onClick={clearSearchAndFocus}
              >
                <X size={11.5} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Visually-hidden polite live region for async branch loading announcements */}
      <span
        role="status"
        aria-live="polite"
        style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
        className={cx(!unstyled && 'kumi-sr-only') || undefined}
      >
        {loadingIds.size > 0 ? labels.loadingChildren : ''}
      </span>

      <div
        ref={listRef}
        data-slot="list"
        className={cx(!unstyled && 'kumi-tree-list', classNames?.list) || undefined}
        onScroll={syncScrollMetrics}
      >
        {flatRows.length === 0 && !creating ? (
          <div
            role="status"
            data-slot="empty-state"
            className={cx(!unstyled && 'kumi-tree-empty', classNames?.emptyState) || undefined}
          >
            {renderEmpty
              ? renderEmpty({
                  query: searchQuery,
                  isSearching,
                  clearSearch: clearSearchAndFocus
                })
              : (emptyState ?? (
                  <div className={cx(!unstyled && 'kumi-tree-empty-inner') || undefined}>
                    <span className={cx(!unstyled && 'kumi-tree-empty-text') || undefined}>
                      {isSearching ? labels.noMatchesTitle : labels.emptyTitle}
                    </span>
                    {isSearching ? (
                      <button
                        type="button"
                        className={cx(!unstyled && 'kumi-tree-empty-btn') || undefined}
                        onClick={clearSearchAndFocus}
                      >
                        {labels.clearSearch}
                      </button>
                    ) : null}
                  </div>
                ))}
          </div>
        ) : (
          <div
            role="tree"
            aria-label={ariaLabelledBy ? ariaLabel : (ariaLabel ?? labels.treeLabel)}
            aria-labelledby={ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            aria-multiselectable={selectionMode === 'multiple' ? true : undefined}
            className={cx(!unstyled && 'kumi-tree-items') || undefined}
          >
            {virtualRange.topSpacer > 0 ? (
              <div
                aria-hidden="true"
                style={{ height: virtualRange.topSpacer }}
                className={cx(!unstyled && 'kumi-tree-spacer') || undefined}
              />
            ) : null}

            {creating && creating.parentId === null ? renderCreateRow(0) : null}

            {visibleSlice.map((row) => {
              const isSelected = selectedSet.has(row.id)
              const isActive = activeId === row.id
              const isRoving = effectiveFocusedId === row.id
              const isLoading = loadingIds.has(row.id)
              const isRenaming = renaming?.nodeId === row.id
              const isDragging = draggingId === row.id
              const activeDropPosition =
                dropTarget?.targetId === row.id ? dropTarget.position : undefined
              const labelId = `${treeInstanceId}-label-${row.index}`
              const displayIcon =
                row.isBranch && row.isExpanded && row.node.expandedIcon
                  ? row.node.expandedIcon
                  : row.node.icon
              const labelSegments =
                isSearching && row.matchedQuery
                  ? splitHighlightSegments(row.node.label, searchQuery)
                  : null

              return (
                <Fragment key={row.id}>
                  <div
                    ref={(el) => {
                      if (el) {
                        itemElementsRef.current.set(row.id, el)
                      } else {
                        itemElementsRef.current.delete(row.id)
                      }
                    }}
                    role="treeitem"
                    tabIndex={isRoving ? 0 : -1}
                    draggable={allowDrag && !row.node.disabled && !isRenaming}
                    aria-labelledby={isRenaming ? undefined : labelId}
                    aria-label={isRenaming ? row.node.label : undefined}
                    aria-level={row.depth + 1}
                    aria-setsize={row.setSize}
                    aria-posinset={row.posInSet}
                    aria-expanded={row.isBranch ? row.isExpanded : undefined}
                    aria-selected={selectionMode !== 'none' ? isSelected : undefined}
                    aria-disabled={row.node.disabled || undefined}
                    aria-busy={isLoading || undefined}
                    data-slot="item"
                    data-tree-item-id={row.id}
                    data-branch={row.isBranch ? '' : undefined}
                    data-expanded={row.isExpanded ? '' : undefined}
                    data-selected={isSelected ? '' : undefined}
                    data-active={isActive ? '' : undefined}
                    data-disabled={row.node.disabled ? '' : undefined}
                    data-dragging={isDragging ? '' : undefined}
                    data-drop-position={activeDropPosition}
                    style={{
                      height: itemHeight,
                      paddingInlineStart: BASE_ITEM_PAD + row.depth * safeIndentSize
                    }}
                    className={cx(!unstyled && 'kumi-tree-item', classNames?.item) || undefined}
                    onFocus={() => setFocusedId(row.id)}
                    onMouseDown={(event) => {
                      const target = event.target instanceof Element ? event.target : null
                      if (target && target.closest('input, textarea')) return
                      if (event.shiftKey) event.preventDefault()
                    }}
                    onClick={(event) => handleRowClick(event, row)}
                    onDragStart={allowDrag ? (event) => handleRowDragStart(event, row) : undefined}
                    onDragOver={allowDrag ? (event) => handleRowDragOver(event, row) : undefined}
                    onDragLeave={allowDrag ? (event) => handleRowDragLeave(event, row) : undefined}
                    onDrop={allowDrag ? (event) => handleRowDrop(event, row) : undefined}
                    onDragEnd={allowDrag ? clearDragState : undefined}
                    onContextMenu={(event) => {
                      if (!getContextMenuItems || row.node.disabled) return
                      const target = event.target instanceof Element ? event.target : null
                      if (target && target.closest('input, textarea')) return
                      event.preventDefault()
                      setFocusedId(row.id)
                      if (!selectedSet.has(row.id)) {
                        applySelection(row, {
                          multiToggle: false,
                          range: false
                        })
                      }
                      const x = event.clientX
                      const y = event.clientY
                      openContextMenuForNode(row.node, {
                        getBoundingClientRect: () => {
                          if (typeof DOMRect === 'function') {
                            return new DOMRect(x, y, 0, 0)
                          }
                          const rectLike = {
                            x,
                            y,
                            width: 0,
                            height: 0,
                            top: y,
                            right: x,
                            bottom: y,
                            left: x,
                            toJSON: () => ({})
                          }
                          // Why: Fallback rect object for minimal test DOM runtimes lacking global DOMRect.
                          return rectLike as DOMRect
                        }
                      })
                    }}
                    onKeyDown={(event) => handleItemKeyDown(event, row)}
                  >
                    {/* Drag-and-drop insertion line indicator for before / after positions */}
                    {activeDropPosition === 'before' || activeDropPosition === 'after' ? (
                      <span
                        aria-hidden="true"
                        data-slot="drop-indicator"
                        data-drop-position={activeDropPosition}
                        style={{
                          insetInlineStart: BASE_ITEM_PAD + row.depth * safeIndentSize
                        }}
                        className={
                          cx(!unstyled && 'kumi-tree-drop-line', classNames?.dropIndicator) ||
                          undefined
                        }
                      />
                    ) : null}

                    {/* Vertical Indent Guide Rails */}
                    {indentGuides && row.depth > 0
                      ? row.ancestorIds.map((ancestorId, guideDepth) => (
                          <span
                            key={`${row.id}-guide-${guideDepth}`}
                            aria-hidden="true"
                            data-slot="indent-guide"
                            data-active={activeAncestorSet.has(ancestorId) ? '' : undefined}
                            style={{
                              insetInlineStart:
                                BASE_ITEM_PAD + guideDepth * safeIndentSize + CHEVRON_CENTER_OFFSET
                            }}
                            className={
                              cx(!unstyled && 'kumi-tree-indent-guide', classNames?.indentGuide) ||
                              undefined
                            }
                          />
                        ))
                      : null}

                    {/* Pointer-only Chevron Toggle (keyboard expand/collapse lives on role="treeitem" to avoid nested-interactive) */}
                    {row.isBranch ? (
                      <span
                        aria-hidden="true"
                        data-slot="chevron"
                        title={
                          row.isExpanded
                            ? labels.collapseNode(row.node.label)
                            : labels.expandNode(row.node.label)
                        }
                        className={
                          cx(!unstyled && 'kumi-tree-chevron', classNames?.chevron) || undefined
                        }
                        onClick={(event) => {
                          event.stopPropagation()
                          if (row.node.disabled) return
                          toggleBranch(row)
                        }}
                        onDoubleClick={(event) => {
                          event.stopPropagation()
                        }}
                      >
                        {isLoading ? (
                          <Loader2
                            size={12}
                            aria-hidden="true"
                            className={cx(!unstyled && 'kumi-tree-spinner') || undefined}
                          />
                        ) : row.isExpanded ? (
                          <ChevronDown size={12.5} aria-hidden="true" />
                        ) : (
                          <ChevronRight
                            size={12.5}
                            aria-hidden="true"
                            className={cx(!unstyled && 'kumi-tree-chevron-collapsed') || undefined}
                          />
                        )}
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-tree-chevron-spacer') || undefined}
                      />
                    )}

                    {/* Optional Node Icon */}
                    {displayIcon ? (
                      <span
                        aria-hidden="true"
                        data-slot="icon"
                        className={cx(!unstyled && 'kumi-tree-icon', classNames?.icon) || undefined}
                      >
                        {displayIcon}
                      </span>
                    ) : null}

                    {/* Label or Inline Rename Input */}
                    {isRenaming && renaming ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        aria-label={labels.renameNode(row.node.label)}
                        data-slot="rename-input"
                        value={renaming.draft}
                        className={
                          cx(!unstyled && 'kumi-tree-rename-input', classNames?.renameInput) ||
                          undefined
                        }
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => event.stopPropagation()}
                        onContextMenu={(event) => event.stopPropagation()}
                        onChange={(event) =>
                          setRenaming((prev) =>
                            prev ? { ...prev, draft: event.target.value } : null
                          )
                        }
                        onCompositionStart={() => {
                          isComposingRef.current = true
                        }}
                        onCompositionEnd={() => {
                          isComposingRef.current = false
                        }}
                        onKeyDown={(event) => {
                          if (
                            event.nativeEvent.isComposing ||
                            isComposingRef.current ||
                            event.keyCode === 229
                          ) {
                            return
                          }
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            event.stopPropagation()
                            commitRename(row.node, renaming.initialLabel, renaming.draft, true)
                          } else if (event.key === 'Escape') {
                            event.preventDefault()
                            event.stopPropagation()
                            cancelRename(row.id)
                          }
                        }}
                        onBlur={() =>
                          commitRename(row.node, renaming.initialLabel, renaming.draft, false)
                        }
                      />
                    ) : (
                      <span
                        id={labelId}
                        data-slot="label"
                        className={
                          cx(!unstyled && 'kumi-tree-label', classNames?.label) || undefined
                        }
                      >
                        {labelSegments
                          ? labelSegments.map((seg, segIdx) =>
                              seg.matched ? (
                                <mark
                                  key={segIdx}
                                  className={cx(!unstyled && 'kumi-tree-mark') || undefined}
                                >
                                  {seg.text}
                                </mark>
                              ) : (
                                <span key={segIdx}>{seg.text}</span>
                              )
                            )
                          : row.node.label}
                      </span>
                    )}

                    {/* Optional Trailing Badge */}
                    {row.node.badge !== undefined && !isRenaming ? (
                      <span
                        aria-hidden="true"
                        data-slot="badge"
                        className={
                          cx(!unstyled && 'kumi-tree-badge', classNames?.badge) || undefined
                        }
                      >
                        {row.node.badge}
                      </span>
                    ) : null}

                    {/* Optional Hover / Focus-Within Quick Actions */}
                    {renderActions && !isRenaming ? (
                      <div
                        data-slot="actions"
                        className={
                          cx(!unstyled && 'kumi-tree-actions', classNames?.actions) || undefined
                        }
                      >
                        {renderActions(row.node)}
                      </div>
                    ) : null}
                  </div>
                  {creating && creating.parentId === row.id ? renderCreateRow(row.depth + 1) : null}
                </Fragment>
              )
            })}

            {virtualRange.bottomSpacer > 0 ? (
              <div
                aria-hidden="true"
                style={{ height: virtualRange.bottomSpacer }}
                className={cx(!unstyled && 'kumi-tree-spacer') || undefined}
              />
            ) : null}
          </div>
        )}
      </div>

      {/* Non-modal Anchored Menu Popup for Right-Click & Shift+F10 (0ms dismissal, instant A -> B switch, concrete focus return) */}
      {getContextMenuItems && contextMenu ? (
        <DropdownMenuAdapter
          key={contextMenu.sessionId}
          open
          modal={false}
          side="bottom"
          align="start"
          sideOffset={2}
          ariaLabel={labels.nodeActions(contextMenu.node.label)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setContextMenu(null)
          }}
          items={contextMenu.items}
          anchor={contextMenu.anchor}
          finalFocus={() => {
            if (renamingNodeIdRef.current !== null || creatingActiveRef.current) return false
            const targetEl = itemElementsRef.current.get(contextMenu.node.id)
            return targetEl && targetEl.isConnected ? targetEl : false
          }}
          unstyled={unstyled}
          popupClassName={
            cx(!unstyled && 'kumi-tree-context-popup', classNames?.contextMenuPopup) || undefined
          }
          trigger={<button type="button" hidden aria-hidden="true" tabIndex={-1} />}
        />
      ) : null}
    </div>
  )

  return explicitDir ? (
    <DirectionAdapter direction={explicitDir}>{treeElement}</DirectionAdapter>
  ) : (
    treeElement
  )
}

function mapContextItems(items: readonly TreeContextMenuItem[]): readonly AdapterMenuItem[] {
  return items.map((item): AdapterMenuItem => {
    if (item.type === 'separator') {
      return { type: 'separator', id: item.id }
    }
    return {
      type: 'item',
      id: item.id,
      label: item.label,
      icon: item.icon,
      shortcut: item.shortcut,
      danger: item.danger,
      disabled: item.disabled,
      onSelect:
        item.onSelect ??
        (() => {
          // Intentionally no-op when a display-only menu item omits onSelect.
        })
    }
  })
}
