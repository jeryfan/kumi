// SSR-safe external store controller for PanelGroup: tree commands, tiling, undo/redo, spatial focus, hit-testing, and serialization.
import type { ReactNode } from 'react'
import { computeCollapseToggle, computeInitialSizes, normalizeSizes } from './constraints.js'
import { getInternalRegistryMap, type InternalPanelTypeDefinition } from './registry.js'
import {
  buildTiledSubtree,
  composePrimaryLayout,
  extractPrimaryAndSecondarySubtree,
  PRIMARY_ROOT_BRANCH_ID
} from './tiling.js'
import {
  activatePanelItem,
  addItemToPanel,
  closeTreeItem,
  closeTreePanel,
  collectLeaves,
  deserializeTreeLayout,
  edgeToOrientation,
  equalizeTree,
  findItemLocation,
  findLeaf,
  findParentBranch,
  groupTreePanels,
  moveTreeItem,
  moveTreePanel,
  normalizeTree,
  resizeTreeBranch,
  serializeTreeLayout,
  setTreeItemStatus,
  setTreePanelCollapsed,
  splitPanelNode,
  swapTreePanels,
  ungroupTreePanel,
  updateTreeItem
} from './tree.js'
import type {
  PanelConstraints,
  PanelController,
  PanelControllerHandle,
  PanelControllerOptions,
  PanelControllerSnapshot,
  PanelDropTarget,
  PanelDropZone,
  PanelFocusDirection,
  PanelInstance,
  PanelItem,
  PanelItemActions,
  PanelItemStatus,
  PanelLayoutMode,
  PanelLeafNode,
  PanelNode,
  PanelOpenInput,
  PanelPrimaryConfig,
  PanelSplitEdge,
  PanelTileStrategy
} from './types.js'

export interface PanelControllerInternalBridge {
  registerGroupElement(el: HTMLElement | null): void
  registerPanelElement(panelId: string, el: HTMLElement | null): void
  getPanelElement(panelId: string): HTMLElement | null
  getGroupElement(): HTMLElement | null
  setContainerSize(width: number, height: number): void
  beginResize(): void
  previewResizeBranch(
    branchId: string,
    nextSizes: readonly number[],
    collapsedOverrides?: ReadonlyMap<string, boolean>
  ): void
  commitResizeBranch(
    branchId: string,
    nextSizes: readonly number[],
    collapsedOverrides?: ReadonlyMap<string, boolean>
  ): void
  cancelResizeBranch(): void
  renderRegistryItem(ctx: {
    readonly panel: PanelLeafNode
    readonly item: PanelItem<unknown>
    readonly active: boolean
    readonly maximized: boolean
  }): ReactNode | undefined
  getRegistryDefinition(type: string | undefined): InternalPanelTypeDefinition | undefined
  getPrimaryConfig(): PanelPrimaryConfig | undefined
  isItemClosable(item: PanelItem<unknown>, panel: PanelLeafNode): boolean
}

interface InternalHistoryState {
  readonly root: PanelNode | null
  readonly activePanelId: string | null
  readonly maximizedPanelId: string | null
  readonly layoutMode?: PanelLayoutMode
  readonly userPrimaryPercent: number | null
  readonly rememberedSplitSecondary: PanelNode | null
}

const CONTROLLER_BRIDGES = new WeakMap<PanelControllerHandle, PanelControllerInternalBridge>()
const DEFAULT_MAX_HISTORY = 50
const OUTER_DOCK_MAX_PX = 16
const EDGE_ZONE_RATIO = 0.25
const GENERATED_NODE_ID_RE = /^kumi-(?:panel|branch)-(\d+)$/

export function getControllerInternal(
  controller: PanelControllerHandle
): PanelControllerInternalBridge | undefined {
  return CONTROLLER_BRIDGES.get(controller)
}

export function createPanelController<TMap extends object = Record<string, unknown>>(
  options: PanelControllerOptions<TMap> = {}
): PanelController<TMap> {
  const registryMap = getInternalRegistryMap(options.registry)
  const primaryConfig = options.primary
  const maxHistory = Math.max(1, options.maxHistory ?? DEFAULT_MAX_HISTORY)

  const initialNormalizedRoot = normalizeTree(options.initialRoot ?? null)
  const initialLeaves = collectLeaves(initialNormalizedRoot)
  const initialActivePanelId =
    options.initialActivePanelId !== undefined
      ? options.initialActivePanelId &&
        findLeaf(initialNormalizedRoot, options.initialActivePanelId)
        ? options.initialActivePanelId
        : (initialLeaves[0]?.id ?? null)
      : (initialLeaves[0]?.id ?? null)
  const initialMaximizedPanelId =
    options.initialMaximizedPanelId &&
    findLeaf(initialNormalizedRoot, options.initialMaximizedPanelId)
      ? options.initialMaximizedPanelId
      : null
  const initialLayoutMode: PanelLayoutMode | undefined = primaryConfig
    ? (primaryConfig.defaultLayoutMode ?? 'split')
    : undefined

  let root: PanelNode | null = initialNormalizedRoot
  let activePanelId: string | null = initialActivePanelId
  let maximizedPanelId: string | null = initialMaximizedPanelId
  let layoutMode: PanelLayoutMode | undefined = initialLayoutMode
  let userPrimaryPercent: number | null = null
  let rememberedSplitSecondary: PanelNode | null = null
  let autoCompactFromSplit = false

  let idCounter = maxGeneratedIdInTree(initialNormalizedRoot)
  const syncIdCounterFromTree = (tree: PanelNode | null): void => {
    const treeMax = maxGeneratedIdInTree(tree)
    if (treeMax > idCounter) {
      idCounter = treeMax
    }
  }
  const nextPanelId = (): string => {
    let candidate: string
    do {
      idCounter += 1
      candidate = `kumi-panel-${idCounter}`
    } while (treeHasNodeId(root, candidate))
    return candidate
  }
  const nextBranchId = (): string => {
    let candidate: string
    do {
      idCounter += 1
      candidate = `kumi-branch-${idCounter}`
    } while (treeHasNodeId(root, candidate))
    return candidate
  }

  let containerWidth = 0
  let containerHeight = 0
  let groupElement: HTMLElement | null = null
  const panelElements = new Map<string, HTMLElement>()
  const preCollapseSizes = new Map<string, number>()

  const isEffectiveRtl = (): boolean => {
    if (!groupElement) return false
    if (typeof getComputedStyle === 'function') {
      const computedDir = getComputedStyle(groupElement).direction
      if (computedDir === 'rtl') return true
      if (computedDir === 'ltr') return false
    }
    return groupElement.closest('[dir]')?.getAttribute('dir') === 'rtl'
  }

  const mapPhysicalEdgeToTreeEdge = (edge: PanelSplitEdge): PanelSplitEdge => {
    if (!isEffectiveRtl()) return edge
    if (edge === 'left') return 'right'
    if (edge === 'right') return 'left'
    return edge
  }

  const mapPhysicalZoneToTreeZone = (zone: PanelDropZone): PanelDropZone =>
    zone === 'center' ? 'center' : mapPhysicalEdgeToTreeEdge(zone)

  const past: InternalHistoryState[] = []
  const future: InternalHistoryState[] = []
  const listeners = new Set<() => void>()

  const buildSnapshot = (): PanelControllerSnapshot => ({
    root,
    activePanelId,
    maximizedPanelId,
    ...(layoutMode !== undefined ? { layoutMode } : {}),
    canUndo: past.length > 0,
    canRedo: future.length > 0
  })

  let snapshot: PanelControllerSnapshot = buildSnapshot()
  const serverSnapshot: PanelControllerSnapshot = snapshot

  const captureHistoryState = (): InternalHistoryState => ({
    root,
    activePanelId,
    maximizedPanelId,
    layoutMode,
    userPrimaryPercent,
    rememberedSplitSecondary
  })

  const pushHistory = (entry: InternalHistoryState): void => {
    past.push(entry)
    if (past.length > maxHistory) {
      past.shift()
    }
    future.length = 0
  }

  const commit = (): void => {
    const next = buildSnapshot()
    if (
      next.root === snapshot.root &&
      next.activePanelId === snapshot.activePanelId &&
      next.maximizedPanelId === snapshot.maximizedPanelId &&
      next.layoutMode === snapshot.layoutMode &&
      next.canUndo === snapshot.canUndo &&
      next.canRedo === snapshot.canRedo
    ) {
      return
    }
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  }

  const getPrimaryMainAxisPx = (): number => {
    if (!primaryConfig) return containerWidth
    const orientation = edgeToOrientation(primaryConfig.side ?? 'left')
    return orientation === 'horizontal' ? containerWidth : containerHeight
  }

  const resolveInputToItem = (input: {
    readonly id: string
    readonly title?: string
    readonly type?: string
    readonly icon?: ReactNode
    readonly closable?: boolean
    readonly status?: PanelItemStatus
    readonly loadingOverlay?: boolean
    readonly params?: unknown
  }): PanelItem<unknown> => {
    const def = input.type ? registryMap?.get(input.type) : undefined
    const resolvedTitle =
      input.title !== undefined
        ? input.title
        : def
          ? typeof def.title === 'function'
            ? def.title(input.params)
            : def.title
          : input.id
    const resolvedIcon =
      input.icon !== undefined
        ? input.icon
        : def && def.icon !== undefined
          ? typeof def.icon === 'function'
            ? def.icon(input.params)
            : def.icon
          : undefined
    const resolvedClosable = input.closable ?? def?.closable
    const resolvedLoadingOverlay = input.loadingOverlay ?? def?.loadingOverlay

    return {
      id: input.id,
      title: resolvedTitle,
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(resolvedIcon !== undefined ? { icon: resolvedIcon } : {}),
      ...(resolvedClosable !== undefined ? { closable: resolvedClosable } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(resolvedLoadingOverlay !== undefined ? { loadingOverlay: resolvedLoadingOverlay } : {}),
      ...(input.params !== undefined ? { params: input.params } : {})
    }
  }

  const isItemClosable = (item: PanelItem<unknown>, panel: PanelLeafNode): boolean => {
    if (item.closable !== undefined) return item.closable
    const def = item.type ? registryMap?.get(item.type) : undefined
    if (def?.closable !== undefined) return def.closable
    if (primaryConfig && panel.id === primaryConfig.panelId) return false
    return true
  }

  const reconcileActiveAndMaximized = (preferredPanelId?: string | null): void => {
    if (!root) {
      activePanelId = null
      maximizedPanelId = null
      return
    }
    if (maximizedPanelId && !findLeaf(root, maximizedPanelId)) {
      maximizedPanelId = null
    }
    if (preferredPanelId && findLeaf(root, preferredPanelId)) {
      activePanelId = preferredPanelId
      return
    }
    if (activePanelId && findLeaf(root, activePanelId)) {
      return
    }
    activePanelId = collectLeaves(root)[0]?.id ?? null
  }

  const syncPrimarySizeRuleIfNeeded = (): void => {
    if (!primaryConfig || userPrimaryPercent !== null || !root) return
    const extracted = extractPrimaryAndSecondarySubtree(root, primaryConfig.panelId)
    if (!extracted.primaryLeaf || extracted.secondaryLeaves.length === 0) return
    if (root.type !== 'branch' || root.id !== PRIMARY_ROOT_BRANCH_ID) return

    const secondaryItemCount = extracted.secondaryLeaves.reduce(
      (acc, leaf) => acc + leaf.items.length,
      0
    )
    const secondaryCount =
      layoutMode === 'grouped' ? secondaryItemCount : extracted.secondaryLeaves.length
    const recomposed = composePrimaryLayout({
      primaryLeaf: extracted.primaryLeaf,
      secondaryLeaves: extracted.secondaryLeaves,
      primaryConfig,
      layoutMode: layoutMode ?? 'split',
      containerPx: getPrimaryMainAxisPx(),
      userPrimaryPercent: null,
      rememberedSplitSecondary:
        layoutMode === 'split' && extracted.secondarySubtree ? extracted.secondarySubtree : null,
      preferredActiveItemId: null,
      createBranchId: nextBranchId
    })
    if (secondaryCount > 0) {
      root = recomposed
    }
  }

  const applyLayoutModeInternal = (mode: PanelLayoutMode, recordHistory: boolean): void => {
    if (!root) {
      if (primaryConfig) {
        layoutMode = mode
        commit()
      }
      return
    }

    if (primaryConfig) {
      const currentMode = layoutMode ?? 'split'
      if (currentMode === mode) return

      const extracted = extractPrimaryAndSecondarySubtree(root, primaryConfig.panelId)
      if (!extracted.primaryLeaf) {
        layoutMode = mode
        commit()
        return
      }

      if (recordHistory) {
        pushHistory(captureHistoryState())
      }

      if (extracted.secondaryLeaves.length === 0) {
        layoutMode = mode
        commit()
        return
      }

      const activeLeaf = activePanelId ? findLeaf(root, activePanelId) : null
      const activeSecondaryItemId =
        activeLeaf && activeLeaf.id !== primaryConfig.panelId ? activeLeaf.activeItemId : null

      if (mode === 'grouped') {
        if (extracted.secondarySubtree) {
          rememberedSplitSecondary = extracted.secondarySubtree
        }
        if (extracted.primaryPercentInRoot !== null && userPrimaryPercent !== null) {
          userPrimaryPercent = extracted.primaryPercentInRoot
        }
        const nextRoot = composePrimaryLayout({
          primaryLeaf: extracted.primaryLeaf,
          secondaryLeaves: extracted.secondaryLeaves,
          primaryConfig,
          layoutMode: 'grouped',
          containerPx: getPrimaryMainAxisPx(),
          userPrimaryPercent,
          rememberedSplitSecondary,
          preferredActiveItemId: activeSecondaryItemId,
          createBranchId: nextBranchId
        })
        root = nextRoot
        layoutMode = 'grouped'
        if (activeSecondaryItemId) {
          const loc = findItemLocation(root, activeSecondaryItemId)
          reconcileActiveAndMaximized(loc?.panel.id ?? null)
        } else {
          reconcileActiveAndMaximized()
        }
        commit()
        return
      }

      // Switching grouped -> split: explode grouped items into separate leaves (or restore remembered split tree).
      const allSecondaryItems: PanelItem<unknown>[] = []
      for (const leaf of extracted.secondaryLeaves) {
        allSecondaryItems.push(...leaf.items)
      }
      const explodedLeaves: PanelLeafNode[] = allSecondaryItems.map((item) => ({
        type: 'leaf',
        id: nextPanelId(),
        role: 'secondary',
        items: [item],
        activeItemId: item.id
      }))

      const nextRoot = composePrimaryLayout({
        primaryLeaf: extracted.primaryLeaf,
        secondaryLeaves: explodedLeaves,
        primaryConfig,
        layoutMode: 'split',
        containerPx: getPrimaryMainAxisPx(),
        userPrimaryPercent,
        rememberedSplitSecondary,
        preferredActiveItemId: activeSecondaryItemId,
        createBranchId: nextBranchId
      })
      root = nextRoot
      layoutMode = 'split'
      if (activeSecondaryItemId) {
        const loc = findItemLocation(root, activeSecondaryItemId)
        reconcileActiveAndMaximized(loc?.panel.id ?? null)
      } else {
        reconcileActiveAndMaximized()
      }
      commit()
      return
    }

    // Non-primary mode fallback for setLayoutMode.
    const leaves = collectLeaves(root)
    if (mode === 'grouped' && leaves.length >= 2) {
      if (recordHistory) pushHistory(captureHistoryState())
      const targetId = activePanelId ?? leaves[0]?.id
      const grouped = groupTreePanels(
        root,
        leaves.map((l) => l.id),
        targetId
      )
      if (grouped.changed) {
        root = grouped.root
        reconcileActiveAndMaximized(grouped.targetPanelId)
        commit()
      }
    } else if (mode === 'split' && leaves.length === 1 && (leaves[0]?.items.length ?? 0) >= 2) {
      const only = leaves[0]
      if (!only) return
      if (recordHistory) pushHistory(captureHistoryState())
      const ungrouped = ungroupTreePanel(
        root,
        only.id,
        (exploded) => buildTiledSubtree(exploded, 'auto-grid', nextBranchId),
        nextPanelId
      )
      if (ungrouped.changed) {
        root = ungrouped.root
        reconcileActiveAndMaximized(ungrouped.panelIds[0] ?? null)
        commit()
      }
    }
  }

  const updateUserPrimaryPercentFromBranch = (
    branchId: string,
    nextSizes: readonly number[]
  ): void => {
    if (!primaryConfig || branchId !== PRIMARY_ROOT_BRANCH_ID) return
    if (!root || root.type !== 'branch' || root.id !== PRIMARY_ROOT_BRANCH_ID) return
    const normalized = normalizeSizes(nextSizes)
    if (root.children[0]?.type === 'leaf' && root.children[0].id === primaryConfig.panelId) {
      userPrimaryPercent = normalized[0] ?? null
    } else if (root.children[1]?.type === 'leaf' && root.children[1].id === primaryConfig.panelId) {
      userPrimaryPercent = normalized[1] ?? null
    }
  }

  const controller: PanelController<TMap> = {
    getSnapshot() {
      return snapshot
    },

    getServerSnapshot() {
      return serverSnapshot
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    open<K extends keyof TMap & string>(input: PanelOpenInput<TMap, K>) {
      const item = resolveInputToItem(input)

      // Global item.id deduplication: focus and activate existing item instead of duplicating.
      const existing = findItemLocation(root, item.id)
      if (existing) {
        root = activatePanelItem(root, existing.panel.id, existing.item.id)
        activePanelId = existing.panel.id
        if (maximizedPanelId && maximizedPanelId !== existing.panel.id) {
          maximizedPanelId = null
        }
        commit()
        return
      }

      pushHistory(captureHistoryState())

      if (!root) {
        const panelId = primaryConfig ? primaryConfig.panelId : nextPanelId()
        root = {
          type: 'leaf',
          id: panelId,
          role: primaryConfig ? 'primary' : undefined,
          items: [item],
          activeItemId: item.id
        }
        activePanelId = panelId
        commit()
        return
      }

      if (primaryConfig) {
        const extracted = extractPrimaryAndSecondarySubtree(root, primaryConfig.panelId)
        if (extracted.primaryLeaf) {
          const currentMode = layoutMode ?? 'split'
          if (currentMode === 'grouped' && extracted.secondaryLeaves.length === 1) {
            const targetSecondary = extracted.secondaryLeaves[0]
            if (targetSecondary) {
              const added = addItemToPanel(root, targetSecondary.id, item)
              root = added.root
              rememberedSplitSecondary = null
              syncPrimarySizeRuleIfNeeded()
              if (maximizedPanelId && maximizedPanelId !== targetSecondary.id) {
                maximizedPanelId = null
              }
              reconcileActiveAndMaximized(targetSecondary.id)
              commit()
              return
            }
          }

          const newSecondary: PanelLeafNode = {
            type: 'leaf',
            id: nextPanelId(),
            role: 'secondary',
            items: [item],
            activeItemId: item.id
          }
          rememberedSplitSecondary = null
          root = composePrimaryLayout({
            primaryLeaf: extracted.primaryLeaf,
            secondaryLeaves: [...extracted.secondaryLeaves, newSecondary],
            primaryConfig,
            layoutMode: currentMode,
            containerPx: getPrimaryMainAxisPx(),
            userPrimaryPercent,
            rememberedSplitSecondary: null,
            preferredActiveItemId: item.id,
            createBranchId: nextBranchId
          })
          const loc = findItemLocation(root, item.id)
          const targetPanelId = loc?.panel.id ?? newSecondary.id
          if (maximizedPanelId && maximizedPanelId !== targetPanelId) {
            maximizedPanelId = null
          }
          reconcileActiveAndMaximized(targetPanelId)
          commit()
          return
        }
      }

      const targetPanelId =
        (activePanelId && findLeaf(root, activePanelId) ? activePanelId : null) ??
        collectLeaves(root)[0]?.id
      if (!targetPanelId) return

      const added = addItemToPanel(root, targetPanelId, item)
      root = added.root
      if (maximizedPanelId && added.panelId && maximizedPanelId !== added.panelId) {
        maximizedPanelId = null
      }
      reconcileActiveAndMaximized(added.panelId)
      commit()
    },

    split<K extends keyof TMap & string>(
      panelId: string,
      edge: PanelSplitEdge,
      input: PanelOpenInput<TMap, K>
    ) {
      const item = resolveInputToItem(input)

      const existing = findItemLocation(root, item.id)
      if (existing) {
        root = activatePanelItem(root, existing.panel.id, existing.item.id)
        activePanelId = existing.panel.id
        if (maximizedPanelId && maximizedPanelId !== existing.panel.id) {
          maximizedPanelId = null
        }
        commit()
        return
      }

      if (!root || !findLeaf(root, panelId)) return

      const prevState = captureHistoryState()
      const newLeaf: PanelLeafNode = {
        type: 'leaf',
        id: nextPanelId(),
        role: primaryConfig ? 'secondary' : undefined,
        items: [item],
        activeItemId: item.id
      }

      const mappedEdge = mapPhysicalEdgeToTreeEdge(edge)
      const res = splitPanelNode(root, panelId, mappedEdge, newLeaf, nextBranchId)
      if (!res.changed) return

      pushHistory(prevState)
      rememberedSplitSecondary = null
      root = res.root
      if (maximizedPanelId && res.panelId && maximizedPanelId !== res.panelId) {
        maximizedPanelId = null
      }
      reconcileActiveAndMaximized(res.panelId)
      commit()
    },

    activateItem(panelId, itemId) {
      if (!root || !findLeaf(root, panelId)) return
      const nextRoot = activatePanelItem(root, panelId, itemId)
      const shouldUnmaximize = maximizedPanelId !== null && maximizedPanelId !== panelId
      if (nextRoot === root && activePanelId === panelId && !shouldUnmaximize) return
      root = nextRoot
      activePanelId = panelId
      if (shouldUnmaximize) {
        maximizedPanelId = null
      }
      commit()
    },

    closeItem(itemId) {
      if (!root) return
      const loc = findItemLocation(root, itemId)
      if (!loc) return
      if (!isItemClosable(loc.item, loc.panel)) return

      pushHistory(captureHistoryState())
      rememberedSplitSecondary = null
      root = closeTreeItem(root, itemId)
      syncPrimarySizeRuleIfNeeded()
      reconcileActiveAndMaximized()
      commit()
    },

    closePanel(panelId) {
      if (!root) return
      const leaf = findLeaf(root, panelId)
      if (!leaf) return

      const remainingNonClosable = leaf.items.filter((item) => !isItemClosable(item, leaf))
      if (remainingNonClosable.length === leaf.items.length) {
        return
      }

      pushHistory(captureHistoryState())
      rememberedSplitSecondary = null

      if (remainingNonClosable.length > 0) {
        let nextRoot: PanelNode | null = root
        for (const item of leaf.items) {
          if (isItemClosable(item, leaf)) {
            nextRoot = closeTreeItem(nextRoot, item.id)
          }
        }
        root = nextRoot
      } else {
        root = closeTreePanel(root, panelId)
      }

      syncPrimarySizeRuleIfNeeded()
      reconcileActiveAndMaximized()
      commit()
    },

    setItemStatus(itemId, status) {
      if (!root) return
      const nextRoot = setTreeItemStatus(root, itemId, status)
      if (nextRoot === root) return
      root = nextRoot
      commit()
    },

    resizeBranch(branchId, nextSizes) {
      if (!root) return
      const prevState = captureHistoryState()
      const nextRoot = resizeTreeBranch(root, branchId, nextSizes)
      if (nextRoot === root) return

      pushHistory(prevState)
      updateUserPrimaryPercentFromBranch(branchId, nextSizes)
      root = nextRoot
      commit()
    },

    collapsePanel(panelId) {
      if (!root) return
      const leaf = findLeaf(root, panelId)
      if (!leaf || leaf.collapsed) return

      pushHistory(captureHistoryState())
      const parentLoc = findParentBranch(root, panelId)
      if (parentLoc) {
        const { branch, index } = parentLoc
        const currentSize = branch.sizes[index] ?? 0
        if (currentSize > 0) {
          preCollapseSizes.set(panelId, currentSize)
        }
        const constraintsList = branch.children.map((child) =>
          child.type === 'leaf' ? child.constraints : undefined
        )
        const collapsedList = branch.children.map((child) =>
          child.type === 'leaf' ? Boolean(child.collapsed) : false
        )
        const branchPx = branch.orientation === 'horizontal' ? containerWidth : containerHeight
        const toggled = computeCollapseToggle(
          branch.sizes,
          index,
          true,
          preCollapseSizes.get(panelId),
          constraintsList,
          collapsedList,
          branchPx
        )
        root = resizeTreeBranch(root, branch.id, toggled.sizes)
      }
      root = setTreePanelCollapsed(root, panelId, true)
      commit()
    },

    expandPanel(panelId) {
      if (!root) return
      const leaf = findLeaf(root, panelId)
      if (!leaf || !leaf.collapsed) return

      pushHistory(captureHistoryState())
      const parentLoc = findParentBranch(root, panelId)
      if (parentLoc) {
        const { branch, index } = parentLoc
        const constraintsList = branch.children.map((child) =>
          child.type === 'leaf' ? child.constraints : undefined
        )
        const collapsedList = branch.children.map((child) =>
          child.type === 'leaf' ? Boolean(child.collapsed) : false
        )
        const branchPx = branch.orientation === 'horizontal' ? containerWidth : containerHeight
        const toggled = computeCollapseToggle(
          branch.sizes,
          index,
          false,
          preCollapseSizes.get(panelId),
          constraintsList,
          collapsedList,
          branchPx
        )
        root = resizeTreeBranch(root, branch.id, toggled.sizes)
      }
      root = setTreePanelCollapsed(root, panelId, false)
      commit()
    },

    toggleCollapse(panelId) {
      if (!root) return
      const leaf = findLeaf(root, panelId)
      if (!leaf) return
      if (leaf.collapsed) {
        controller.expandPanel(panelId)
      } else {
        controller.collapsePanel(panelId)
      }
    },

    groupPanels(panelIds, targetPanelId) {
      if (!root) return
      const prevState = captureHistoryState()
      const res = groupTreePanels(root, panelIds, targetPanelId)
      if (!res.changed) return

      pushHistory(prevState)
      if (primaryConfig) {
        const extracted = extractPrimaryAndSecondarySubtree(prevState.root, primaryConfig.panelId)
        if (extracted.secondarySubtree) {
          rememberedSplitSecondary = extracted.secondarySubtree
        }
      }
      root = res.root
      reconcileActiveAndMaximized(res.targetPanelId)
      commit()
    },

    ungroupPanel(panelId, strategy) {
      if (!root) return
      const leaf = findLeaf(root, panelId)
      if (!leaf || leaf.items.length < 2) return

      if (
        primaryConfig &&
        layoutMode === 'grouped' &&
        panelId !== primaryConfig.panelId &&
        strategy === undefined
      ) {
        autoCompactFromSplit = false
        applyLayoutModeInternal('split', true)
        return
      }

      const prevState = captureHistoryState()
      const resolvedStrategy: PanelTileStrategy =
        strategy ?? primaryConfig?.tileStrategy ?? 'auto-grid'
      const res = ungroupTreePanel(
        root,
        panelId,
        (exploded) => buildTiledSubtree(exploded, resolvedStrategy, nextBranchId),
        nextPanelId
      )
      if (!res.changed) return

      pushHistory(prevState)
      rememberedSplitSecondary = null
      root = res.root
      if (primaryConfig && panelId !== primaryConfig.panelId) {
        layoutMode = 'split'
        autoCompactFromSplit = false
      }
      reconcileActiveAndMaximized(res.panelIds[0] ?? null)
      commit()
    },

    setLayoutMode(mode) {
      autoCompactFromSplit = false
      applyLayoutModeInternal(mode, true)
    },

    maximizePanel(panelId) {
      if (!root || !findLeaf(root, panelId)) return
      if (maximizedPanelId === panelId && activePanelId === panelId) return
      maximizedPanelId = panelId
      activePanelId = panelId
      commit()
    },

    unmaximizePanel() {
      if (maximizedPanelId === null) return
      maximizedPanelId = null
      commit()
    },

    swapPanels(panelAId, panelBId) {
      if (!root) return
      const prevState = captureHistoryState()
      const nextRoot = swapTreePanels(root, panelAId, panelBId)
      if (nextRoot === root) return

      pushHistory(prevState)
      root = nextRoot
      commit()
    },

    moveItem(fromPanelId, itemId, targetPanelId, zone) {
      if (!root) return
      const prevState = captureHistoryState()
      const mappedZone = mapPhysicalZoneToTreeZone(zone)
      const res = moveTreeItem(
        root,
        fromPanelId,
        itemId,
        targetPanelId,
        mappedZone,
        nextPanelId,
        nextBranchId
      )
      if (!res.changed) return

      pushHistory(prevState)
      rememberedSplitSecondary = null
      root = res.root
      reconcileActiveAndMaximized(res.panelId)
      commit()
    },

    movePanel(fromPanelId, targetPanelId, zone) {
      if (!root) return
      const prevState = captureHistoryState()
      const mappedZone = mapPhysicalZoneToTreeZone(zone)
      const res = moveTreePanel(root, fromPanelId, targetPanelId, mappedZone, nextBranchId)
      if (!res.changed) return

      pushHistory(prevState)
      rememberedSplitSecondary = null
      root = res.root
      reconcileActiveAndMaximized(res.panelId)
      commit()
    },

    equalize(branchId) {
      if (!root) return
      const prevState = captureHistoryState()
      const nextRoot = equalizeTree(root, branchId)
      if (nextRoot === root) return

      pushHistory(prevState)
      if (branchId === undefined || branchId === PRIMARY_ROOT_BRANCH_ID) {
        userPrimaryPercent = null
      }
      root = nextRoot
      commit()
    },

    resetSizes() {
      if (!root) return
      const prevState = captureHistoryState()
      let nextRoot: PanelNode | null = root

      if (primaryConfig) {
        userPrimaryPercent = null
        const extracted = extractPrimaryAndSecondarySubtree(root, primaryConfig.panelId)
        if (extracted.primaryLeaf && extracted.secondaryLeaves.length > 0) {
          const resetSecondary = extracted.secondarySubtree
            ? resetBranchSizesRecursive(extracted.secondarySubtree, containerWidth, containerHeight)
            : null
          nextRoot = composePrimaryLayout({
            primaryLeaf: extracted.primaryLeaf,
            secondaryLeaves: extracted.secondaryLeaves,
            primaryConfig,
            layoutMode: layoutMode ?? 'split',
            containerPx: getPrimaryMainAxisPx(),
            userPrimaryPercent: null,
            rememberedSplitSecondary: layoutMode === 'split' ? resetSecondary : null,
            preferredActiveItemId: null,
            createBranchId: nextBranchId
          })
        }
      } else {
        nextRoot = resetBranchSizesRecursive(root, containerWidth, containerHeight)
      }

      if (nextRoot === root && prevState.userPrimaryPercent === userPrimaryPercent) return
      pushHistory(prevState)
      root = nextRoot
      commit()
    },

    focusPanel(panelId) {
      if (!root || !findLeaf(root, panelId)) return
      const shouldUnmaximize = maximizedPanelId !== null && maximizedPanelId !== panelId
      const changed = activePanelId !== panelId || shouldUnmaximize
      activePanelId = panelId
      if (shouldUnmaximize) {
        maximizedPanelId = null
      }
      if (changed) {
        commit()
      }
    },

    moveFocus(direction: PanelFocusDirection) {
      if (!root) return
      const leaves = collectLeaves(root)
      if (leaves.length === 0) return

      if (maximizedPanelId) {
        controller.focusPanel(maximizedPanelId)
        panelElements.get(maximizedPanelId)?.focus({ preventScroll: true })
        return
      }

      const currentId = activePanelId ?? leaves[0]?.id ?? null
      if (!currentId) return
      const currentEl = panelElements.get(currentId)
      if (!currentEl) return

      const currentRect = currentEl.getBoundingClientRect()
      if (currentRect.width <= 0 || currentRect.height <= 0) return

      const candidates: Array<{
        readonly id: string
        readonly el: HTMLElement
        readonly rect: DOMRect
      }> = []
      for (const leaf of leaves) {
        if (leaf.id === currentId) continue
        const el = panelElements.get(leaf.id)
        if (!el) continue
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) continue
        candidates.push({ id: leaf.id, el, rect })
      }

      const best = selectSpatialFocusCandidate(currentRect, candidates, direction)
      if (!best) return

      controller.focusPanel(best.id)
      best.el.focus({ preventScroll: true })
    },

    hitTestDropZone(clientX: number, clientY: number): PanelDropTarget | null {
      if (!root || !groupElement) return null
      const groupRect = groupElement.getBoundingClientRect()
      if (groupRect.width <= 0 || groupRect.height <= 0) return null

      if (
        clientX < groupRect.left ||
        clientX > groupRect.right ||
        clientY < groupRect.top ||
        clientY > groupRect.bottom
      ) {
        return null
      }

      const leaves = maximizedPanelId
        ? collectLeaves(root).filter((leaf) => leaf.id === maximizedPanelId)
        : collectLeaves(root)

      // Check outer group full-edge dock bars when within outer margin.
      if (leaves.length >= 2) {
        const outerBand = Math.min(
          OUTER_DOCK_MAX_PX,
          groupRect.width * 0.08,
          groupRect.height * 0.08
        )
        const distLeft = clientX - groupRect.left
        const distRight = groupRect.right - clientX
        const distTop = clientY - groupRect.top
        const distBottom = groupRect.bottom - clientY
        const edges: ReadonlyArray<{ readonly zone: PanelSplitEdge; readonly dist: number }> = [
          { zone: 'left', dist: distLeft },
          { zone: 'right', dist: distRight },
          { zone: 'top', dist: distTop },
          { zone: 'bottom', dist: distBottom }
        ]
        let nearestEdge: { readonly zone: PanelSplitEdge; readonly dist: number } | null = null
        for (const candidate of edges) {
          if (candidate.dist <= outerBand) {
            if (!nearestEdge || candidate.dist < nearestEdge.dist) {
              nearestEdge = candidate
            }
          }
        }
        if (nearestEdge) {
          return {
            scope: 'group',
            targetPanelId: null,
            zone: nearestEdge.zone,
            previewRect: computeGroupEdgePreviewRect(groupRect, nearestEdge.zone)
          }
        }
      }

      // Hit-test concrete panel rects for 5-zone compass (25% edges + center merge).
      let closestPanel: {
        readonly id: string
        readonly rect: DOMRect
        readonly dist: number
      } | null = null

      for (const leaf of leaves) {
        const el = panelElements.get(leaf.id)
        if (!el) continue
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) continue

        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          const zone = classifyPanelZone(rect, clientX, clientY)
          return {
            scope: 'panel',
            targetPanelId: leaf.id,
            zone,
            previewRect: computePanelZonePreviewRect(rect, zone),
            targetPanelRect: createDOMRectReadOnly(rect.left, rect.top, rect.width, rect.height)
          }
        }

        const dx = clientX < rect.left ? rect.left - clientX : Math.max(0, clientX - rect.right)
        const dy = clientY < rect.top ? rect.top - clientY : Math.max(0, clientY - rect.bottom)
        const dist = Math.hypot(dx, dy)
        if (!closestPanel || dist < closestPanel.dist) {
          closestPanel = { id: leaf.id, rect, dist }
        }
      }

      // If pointer falls in the narrow visual gap between Bento cards inside groupRect, snap to closest panel.
      if (closestPanel && closestPanel.dist <= 24) {
        const clampedX = Math.max(
          closestPanel.rect.left,
          Math.min(closestPanel.rect.right, clientX)
        )
        const clampedY = Math.max(
          closestPanel.rect.top,
          Math.min(closestPanel.rect.bottom, clientY)
        )
        const zone = classifyPanelZone(closestPanel.rect, clampedX, clampedY)
        return {
          scope: 'panel',
          targetPanelId: closestPanel.id,
          zone,
          previewRect: computePanelZonePreviewRect(closestPanel.rect, zone),
          targetPanelRect: createDOMRectReadOnly(
            closestPanel.rect.left,
            closestPanel.rect.top,
            closestPanel.rect.width,
            closestPanel.rect.height
          )
        }
      }

      return null
    },

    undo() {
      const previous = past.pop()
      if (!previous) return
      future.push(captureHistoryState())
      root = previous.root
      activePanelId = previous.activePanelId
      maximizedPanelId = previous.maximizedPanelId
      layoutMode = previous.layoutMode
      userPrimaryPercent = previous.userPrimaryPercent
      rememberedSplitSecondary = previous.rememberedSplitSecondary
      commit()
    },

    redo() {
      const next = future.pop()
      if (!next) return
      past.push(captureHistoryState())
      root = next.root
      activePanelId = next.activePanelId
      maximizedPanelId = next.maximizedPanelId
      layoutMode = next.layoutMode
      userPrimaryPercent = next.userPrimaryPercent
      rememberedSplitSecondary = next.rememberedSplitSecondary
      commit()
    },

    serialize() {
      return serializeTreeLayout(snapshot)
    },

    deserialize(raw: string): boolean {
      const registeredTypes = registryMap ? new Set(registryMap.keys()) : undefined
      const parsed = deserializeTreeLayout(raw, {
        registeredTypes,
        hydrateItem: (item) => {
          const def = item.type ? registryMap?.get(item.type) : undefined
          if (!def || def.icon === undefined) return item
          const hydratedIcon = typeof def.icon === 'function' ? def.icon(item.params) : def.icon
          return { ...item, icon: hydratedIcon }
        }
      })

      if (!parsed) {
        return false
      }

      pushHistory(captureHistoryState())
      root = parsed.root
      syncIdCounterFromTree(root)
      activePanelId = parsed.activePanelId
      maximizedPanelId = parsed.maximizedPanelId
      if (primaryConfig) {
        layoutMode = parsed.layoutMode ?? primaryConfig.defaultLayoutMode ?? 'split'
      } else {
        layoutMode = undefined
      }
      userPrimaryPercent = null
      rememberedSplitSecondary = null
      autoCompactFromSplit = false
      commit()
      return true
    }
  }

  let activeResizeStart: InternalHistoryState | null = null

  const bridge: PanelControllerInternalBridge = {
    registerGroupElement(el) {
      groupElement = el
    },

    registerPanelElement(panelId, el) {
      if (el) {
        panelElements.set(panelId, el)
      } else {
        panelElements.delete(panelId)
      }
    },

    getPanelElement(panelId) {
      return panelElements.get(panelId) ?? null
    },

    getGroupElement() {
      return groupElement
    },

    setContainerSize(width, height) {
      if (Math.abs(width - containerWidth) < 0.5 && Math.abs(height - containerHeight) < 0.5) {
        return
      }
      containerWidth = width
      containerHeight = height

      if (primaryConfig) {
        const bp = primaryConfig.compactBreakpoint
        if (bp !== undefined && width > 0) {
          if (width < bp && layoutMode === 'split') {
            autoCompactFromSplit = true
            applyLayoutModeInternal('grouped', false)
            return
          }
          if (width >= bp && autoCompactFromSplit && layoutMode === 'grouped') {
            autoCompactFromSplit = false
            applyLayoutModeInternal('split', false)
            return
          }
        }

        if (userPrimaryPercent === null && primaryConfig.sizeRules) {
          const before = root
          syncPrimarySizeRuleIfNeeded()
          if (root !== before) {
            commit()
          }
        }
      }
    },

    beginResize() {
      activeResizeStart = captureHistoryState()
    },

    previewResizeBranch(branchId, nextSizes, collapsedOverrides) {
      if (!root) return
      let nextRoot = resizeTreeBranch(root, branchId, nextSizes)
      nextRoot = applyCollapsedOverrides(nextRoot, collapsedOverrides)
      if (nextRoot === root) return
      updateUserPrimaryPercentFromBranch(branchId, nextSizes)
      root = nextRoot
      commit()
    },

    commitResizeBranch(branchId, nextSizes, collapsedOverrides) {
      const startState = activeResizeStart
      activeResizeStart = null
      if (!root) return
      let nextRoot = resizeTreeBranch(root, branchId, nextSizes)
      nextRoot = applyCollapsedOverrides(nextRoot, collapsedOverrides)
      updateUserPrimaryPercentFromBranch(branchId, nextSizes)
      if (startState && nextRoot !== startState.root) {
        pushHistory(startState)
      }
      root = nextRoot
      commit()
    },

    cancelResizeBranch() {
      const startState = activeResizeStart
      activeResizeStart = null
      if (!startState) return
      root = startState.root
      userPrimaryPercent = startState.userPrimaryPercent
      commit()
    },

    renderRegistryItem({ panel, item, active, maximized }) {
      if (!item.type || !registryMap) return undefined
      const def = registryMap.get(item.type)
      if (!def) return undefined

      const instance: PanelInstance<unknown> = {
        ...item,
        type: item.type,
        params: item.params
      }

      const actions: PanelItemActions<unknown> = {
        close: () => {
          controller.closeItem(item.id)
        },
        setStatus: (status) => {
          controller.setItemStatus(item.id, status)
        },
        updateParams: (updater) => {
          if (!root) return
          const nextRoot = updateTreeItem(root, item.id, (prev) => {
            const nextParams = updater(prev.params)
            const nextTitle = typeof def.title === 'function' ? def.title(nextParams) : prev.title
            const nextIcon = typeof def.icon === 'function' ? def.icon(nextParams) : prev.icon
            return {
              ...prev,
              title: nextTitle,
              ...(nextIcon !== undefined ? { icon: nextIcon } : {}),
              params: nextParams
            }
          })
          if (nextRoot !== root) {
            root = nextRoot
            commit()
          }
        }
      }

      return def.render({
        panel,
        item: instance,
        active,
        maximized,
        actions,
        // Why: Erased registry render callback receives the owning controller whose runtime methods satisfy PanelController.
        controller: controller as unknown as PanelController<Record<string, unknown>>
      })
    },

    getRegistryDefinition(type) {
      if (!type || !registryMap) return undefined
      return registryMap.get(type)
    },

    getPrimaryConfig() {
      return primaryConfig
    },

    isItemClosable
  }

  CONTROLLER_BRIDGES.set(controller, bridge)
  return controller
}

function resetBranchSizesRecursive(
  node: PanelNode,
  containerWidth: number,
  containerHeight: number
): PanelNode {
  if (node.type === 'leaf') return node

  const nextChildren = node.children.map((child) =>
    resetBranchSizesRecursive(child, containerWidth, containerHeight)
  )
  const constraintsList: Array<PanelConstraints | undefined> = nextChildren.map((child) =>
    child.type === 'leaf' ? child.constraints : undefined
  )
  const collapsedList = nextChildren.map((child) =>
    child.type === 'leaf' ? Boolean(child.collapsed) : false
  )
  const axisPx = node.orientation === 'horizontal' ? containerWidth : containerHeight
  const resetSizes = computeInitialSizes(constraintsList, collapsedList, axisPx)

  return {
    ...node,
    children: nextChildren,
    sizes: resetSizes
  }
}

function selectSpatialFocusCandidate(
  currentRect: DOMRect,
  candidates: ReadonlyArray<{
    readonly id: string
    readonly el: HTMLElement
    readonly rect: DOMRect
  }>,
  direction: PanelFocusDirection
): { readonly id: string; readonly el: HTMLElement; readonly rect: DOMRect } | null {
  const currCx = currentRect.left + currentRect.width / 2
  const currCy = currentRect.top + currentRect.height / 2
  const tolerance = 2

  const isHorizontal = direction === 'left' || direction === 'right'

  const scoreCandidate = (cand: {
    readonly id: string
    readonly el: HTMLElement
    readonly rect: DOMRect
  }): {
    readonly strictEdge: boolean
    readonly hasOverlap: boolean
    readonly primaryGap: number
    readonly orthoCenterDist: number
    readonly orthoOverlap: number
  } | null => {
    const r = cand.rect
    const candCx = r.left + r.width / 2
    const candCy = r.top + r.height / 2

    let strictEdge = false
    let primaryGap = 0
    if (direction === 'right') {
      if (candCx <= currCx + tolerance) return null
      strictEdge = r.left >= currentRect.right - tolerance
      primaryGap = Math.max(0, r.left - currentRect.right)
    } else if (direction === 'left') {
      if (candCx >= currCx - tolerance) return null
      strictEdge = r.right <= currentRect.left + tolerance
      primaryGap = Math.max(0, currentRect.left - r.right)
    } else if (direction === 'down') {
      if (candCy <= currCy + tolerance) return null
      strictEdge = r.top >= currentRect.bottom - tolerance
      primaryGap = Math.max(0, r.top - currentRect.bottom)
    } else {
      if (candCy >= currCy - tolerance) return null
      strictEdge = r.bottom <= currentRect.top + tolerance
      primaryGap = Math.max(0, currentRect.top - r.bottom)
    }

    const orthoOverlap = isHorizontal
      ? Math.max(0, Math.min(currentRect.bottom, r.bottom) - Math.max(currentRect.top, r.top))
      : Math.max(0, Math.min(currentRect.right, r.right) - Math.max(currentRect.left, r.left))
    const orthoCenterDist = isHorizontal ? Math.abs(candCy - currCy) : Math.abs(candCx - currCx)

    return {
      strictEdge,
      hasOverlap: orthoOverlap > 0,
      primaryGap,
      orthoCenterDist,
      orthoOverlap
    }
  }

  let best: {
    readonly item: { readonly id: string; readonly el: HTMLElement; readonly rect: DOMRect }
    readonly score: NonNullable<ReturnType<typeof scoreCandidate>>
  } | null = null

  for (const cand of candidates) {
    const score = scoreCandidate(cand)
    if (!score) continue
    if (!best) {
      best = { item: cand, score }
      continue
    }

    const a = score
    const b = best.score
    if (a.strictEdge !== b.strictEdge) {
      if (a.strictEdge) best = { item: cand, score }
      continue
    }
    if (a.hasOverlap !== b.hasOverlap) {
      if (a.hasOverlap) best = { item: cand, score }
      continue
    }
    if (Math.abs(a.primaryGap - b.primaryGap) > tolerance) {
      if (a.primaryGap < b.primaryGap) best = { item: cand, score }
      continue
    }
    if (Math.abs(a.orthoCenterDist - b.orthoCenterDist) > tolerance) {
      if (a.orthoCenterDist < b.orthoCenterDist) best = { item: cand, score }
      continue
    }
    if (a.orthoOverlap > b.orthoOverlap) {
      best = { item: cand, score }
    }
  }

  return best ? best.item : null
}

function classifyPanelZone(rect: DOMRect, clientX: number, clientY: number): PanelDropZone {
  const rx = (clientX - rect.left) / rect.width
  const ry = (clientY - rect.top) / rect.height

  const edgeMatches: Array<{ readonly zone: PanelSplitEdge; readonly dist: number }> = []
  if (rx < EDGE_ZONE_RATIO) edgeMatches.push({ zone: 'left', dist: rx })
  if (rx > 1 - EDGE_ZONE_RATIO) edgeMatches.push({ zone: 'right', dist: 1 - rx })
  if (ry < EDGE_ZONE_RATIO) edgeMatches.push({ zone: 'top', dist: ry })
  if (ry > 1 - EDGE_ZONE_RATIO) edgeMatches.push({ zone: 'bottom', dist: 1 - ry })

  if (edgeMatches.length === 0) return 'center'

  let closest = edgeMatches[0]
  for (let i = 1; i < edgeMatches.length; i += 1) {
    const match = edgeMatches[i]
    if (match && closest && match.dist < closest.dist) {
      closest = match
    }
  }
  return closest ? closest.zone : 'center'
}

function computePanelZonePreviewRect(rect: DOMRect, zone: PanelDropZone): DOMRectReadOnly {
  switch (zone) {
    case 'left':
      return createDOMRectReadOnly(rect.left, rect.top, rect.width / 2, rect.height)
    case 'right':
      return createDOMRectReadOnly(
        rect.left + rect.width / 2,
        rect.top,
        rect.width / 2,
        rect.height
      )
    case 'top':
      return createDOMRectReadOnly(rect.left, rect.top, rect.width, rect.height / 2)
    case 'bottom':
      return createDOMRectReadOnly(
        rect.left,
        rect.top + rect.height / 2,
        rect.width,
        rect.height / 2
      )
    case 'center':
      return createDOMRectReadOnly(rect.left, rect.top, rect.width, rect.height)
  }
}

function computeGroupEdgePreviewRect(rect: DOMRect, zone: PanelSplitEdge): DOMRectReadOnly {
  switch (zone) {
    case 'left':
      return createDOMRectReadOnly(rect.left, rect.top, rect.width * 0.25, rect.height)
    case 'right':
      return createDOMRectReadOnly(
        rect.left + rect.width * 0.75,
        rect.top,
        rect.width * 0.25,
        rect.height
      )
    case 'top':
      return createDOMRectReadOnly(rect.left, rect.top, rect.width, rect.height * 0.25)
    case 'bottom':
      return createDOMRectReadOnly(
        rect.left,
        rect.top + rect.height * 0.75,
        rect.width,
        rect.height * 0.25
      )
  }
}

function createDOMRectReadOnly(
  x: number,
  y: number,
  width: number,
  height: number
): DOMRectReadOnly {
  if (typeof DOMRectReadOnly === 'function') {
    return new DOMRectReadOnly(x, y, width, height)
  }
  const rect = {
    x,
    y,
    width,
    height,
    top: y,
    left: x,
    right: x + width,
    bottom: y + height,
    toJSON() {
      return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height }
    }
  }
  return Object.freeze(rect)
}

function applyCollapsedOverrides(
  targetRoot: PanelNode | null,
  collapsedOverrides: ReadonlyMap<string, boolean> | undefined
): PanelNode | null {
  if (!targetRoot || !collapsedOverrides || collapsedOverrides.size === 0) return targetRoot
  let next: PanelNode | null = targetRoot
  for (const [panelId, isCollapsed] of collapsedOverrides.entries()) {
    next = setTreePanelCollapsed(next, panelId, isCollapsed)
  }
  return next
}

function maxGeneratedIdInTree(node: PanelNode | null): number {
  if (!node) return 0
  let max = 0
  const match = GENERATED_NODE_ID_RE.exec(node.id)
  if (match) {
    const parsed = Number.parseInt(match[1] ?? '0', 10)
    if (Number.isFinite(parsed) && parsed > max) {
      max = parsed
    }
  }
  if (node.type === 'branch') {
    for (const child of node.children) {
      const childMax = maxGeneratedIdInTree(child)
      if (childMax > max) {
        max = childMax
      }
    }
  }
  return max
}

function treeHasNodeId(node: PanelNode | null, id: string): boolean {
  if (!node) return false
  if (node.id === id) return true
  if (node.type === 'leaf') return false
  for (const child of node.children) {
    if (treeHasNodeId(child, id)) return true
  }
  return false
}
