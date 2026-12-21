// Primary flexible master-detail tiling engine (auto-grid, columns, rows, dwindle) and Split <-> Grouped layout builder (internal).
import { clamp } from '../../utils/index.js'
import { normalizeSizes, panelSizeToPercent } from './constraints.js'
import {
  collectLeaves,
  edgeToOrientation,
  hydrateTreeItems,
  isBeforeEdge,
  normalizeTree,
  type IdGenerator
} from './tree.js'
import type {
  PanelBranchNode,
  PanelItem,
  PanelLayoutMode,
  PanelLeafNode,
  PanelNode,
  PanelOrientation,
  PanelPrimaryConfig,
  PanelTileStrategy
} from './types.js'

export const PRIMARY_ROOT_BRANCH_ID = 'kumi-primary-root'
export const SECONDARY_GROUP_PANEL_ID = 'kumi-secondary-group'

export interface ComposePrimaryLayoutOptions {
  readonly primaryLeaf: PanelLeafNode
  readonly secondaryLeaves: readonly PanelLeafNode[]
  readonly primaryConfig: PanelPrimaryConfig
  readonly layoutMode: PanelLayoutMode
  readonly containerPx: number
  readonly userPrimaryPercent: number | null
  readonly rememberedSplitSecondary: PanelNode | null
  readonly preferredActiveItemId: string | null
  readonly createBranchId: IdGenerator
}

export function buildTiledSubtree(
  leaves: readonly PanelLeafNode[],
  strategy: PanelTileStrategy,
  createBranchId: IdGenerator
): PanelNode | null {
  if (leaves.length === 0) return null
  if (leaves.length === 1) return leaves[0] ?? null

  switch (strategy) {
    case 'columns':
      return createUniformBranch('horizontal', leaves, createBranchId)
    case 'rows':
      return createUniformBranch('vertical', leaves, createBranchId)
    case 'dwindle':
      return buildDwindleTree(leaves, 'horizontal', createBranchId)
    case 'auto-grid':
      return buildAutoGridTree(leaves, createBranchId)
  }
}

export function computePrimaryTargetPercent(
  secondaryCount: number,
  containerPx: number,
  primaryConfig: PanelPrimaryConfig,
  userPrimaryPercent: number | null
): number {
  if (userPrimaryPercent !== null && Number.isFinite(userPrimaryPercent)) {
    return clamp(userPrimaryPercent, 5, 95)
  }

  if (primaryConfig.sizeRules) {
    const rawSize = primaryConfig.sizeRules(secondaryCount, containerPx)
    return clamp(panelSizeToPercent(rawSize, containerPx, 40), 5, 95)
  }

  if (secondaryCount <= 1) return 45
  if (secondaryCount === 2) return 38
  return 32
}

export function composePrimaryLayout({
  primaryLeaf,
  secondaryLeaves,
  primaryConfig,
  layoutMode,
  containerPx,
  userPrimaryPercent,
  rememberedSplitSecondary,
  preferredActiveItemId,
  createBranchId
}: ComposePrimaryLayoutOptions): PanelNode {
  const normalizedPrimary: PanelLeafNode = {
    ...primaryLeaf,
    role: 'primary'
  }

  if (secondaryLeaves.length === 0) {
    return normalizedPrimary
  }

  const allSecondaryItems: PanelItem<unknown>[] = []
  for (const leaf of secondaryLeaves) {
    allSecondaryItems.push(...leaf.items)
  }

  if (allSecondaryItems.length === 0) {
    return normalizedPrimary
  }

  let secondarySubtree: PanelNode | null = null
  if (layoutMode === 'grouped') {
    const activeItemId =
      preferredActiveItemId && allSecondaryItems.some((item) => item.id === preferredActiveItemId)
        ? preferredActiveItemId
        : (secondaryLeaves[secondaryLeaves.length - 1]?.activeItemId ??
          allSecondaryItems[0]?.id ??
          null)

    const existingGroupId =
      secondaryLeaves.length === 1
        ? (secondaryLeaves[0]?.id ?? SECONDARY_GROUP_PANEL_ID)
        : SECONDARY_GROUP_PANEL_ID

    secondarySubtree = {
      type: 'leaf',
      id: existingGroupId,
      role: 'secondary',
      items: allSecondaryItems,
      activeItemId
    }
  } else {
    // Restore remembered split proportions when switching back from grouped with the same secondary items.
    if (
      rememberedSplitSecondary &&
      matchesSameItemSet(rememberedSplitSecondary, allSecondaryItems)
    ) {
      const latestMap = new Map(allSecondaryItems.map((item) => [item.id, item]))
      secondarySubtree = hydrateTreeItems(rememberedSplitSecondary, latestMap)
    }

    if (!secondarySubtree) {
      const normalizedSecondaries = secondaryLeaves.map((leaf) => ({
        ...leaf,
        role: 'secondary' as const
      }))
      secondarySubtree = buildTiledSubtree(
        normalizedSecondaries,
        primaryConfig.tileStrategy ?? 'auto-grid',
        createBranchId
      )
    }
  }

  if (!secondarySubtree) {
    return normalizedPrimary
  }

  const effectiveSecondaryCount =
    layoutMode === 'grouped' ? allSecondaryItems.length : collectLeaves(secondarySubtree).length
  const primaryPercent = computePrimaryTargetPercent(
    effectiveSecondaryCount,
    containerPx,
    primaryConfig,
    userPrimaryPercent
  )

  const side = primaryConfig.side ?? 'left'
  const orientation = edgeToOrientation(side)
  const primaryFirst = isBeforeEdge(side)

  const branch: PanelBranchNode = {
    type: 'branch',
    id: PRIMARY_ROOT_BRANCH_ID,
    orientation,
    children: primaryFirst
      ? [normalizedPrimary, secondarySubtree]
      : [secondarySubtree, normalizedPrimary],
    sizes: normalizeSizes(
      primaryFirst ? [primaryPercent, 100 - primaryPercent] : [100 - primaryPercent, primaryPercent]
    )
  }

  return normalizeTree(branch) ?? normalizedPrimary
}

export function extractPrimaryAndSecondarySubtree(
  root: PanelNode | null,
  primaryPanelId: string
): {
  readonly primaryLeaf: PanelLeafNode | null
  readonly secondaryLeaves: readonly PanelLeafNode[]
  readonly secondarySubtree: PanelNode | null
  readonly primaryPercentInRoot: number | null
} {
  if (!root) {
    return {
      primaryLeaf: null,
      secondaryLeaves: [],
      secondarySubtree: null,
      primaryPercentInRoot: null
    }
  }

  const leaves = collectLeaves(root)
  const primaryLeaf = leaves.find((leaf) => leaf.id === primaryPanelId) ?? null
  const secondaryLeaves = leaves.filter((leaf) => leaf.id !== primaryPanelId)

  let secondarySubtree: PanelNode | null = null
  let primaryPercentInRoot: number | null = null

  if (root.type === 'branch' && root.id === PRIMARY_ROOT_BRANCH_ID && root.children.length === 2) {
    const first = root.children[0]
    const second = root.children[1]
    if (first?.type === 'leaf' && first.id === primaryPanelId && second) {
      secondarySubtree = second
      primaryPercentInRoot = root.sizes[0] ?? null
    } else if (second?.type === 'leaf' && second.id === primaryPanelId && first) {
      secondarySubtree = first
      primaryPercentInRoot = root.sizes[1] ?? null
    }
  }

  return {
    primaryLeaf,
    secondaryLeaves,
    secondarySubtree,
    primaryPercentInRoot
  }
}

function createUniformBranch(
  orientation: PanelOrientation,
  children: readonly PanelNode[],
  createBranchId: IdGenerator
): PanelBranchNode {
  return {
    type: 'branch',
    id: createBranchId(),
    orientation,
    children: [...children],
    sizes: normalizeSizes(children.map(() => 1))
  }
}

/**
 * Replicates finder-ui progressive auto-grid tiling: 1 -> 1x2 -> 2x2 -> 2x3.
 */
function buildAutoGridTree(
  leaves: readonly PanelLeafNode[],
  createBranchId: IdGenerator
): PanelNode {
  const count = leaves.length
  const cols = Math.ceil(Math.sqrt(count))
  const rows = Math.ceil(count / cols)

  if (rows <= 1) {
    return createUniformBranch('horizontal', leaves, createBranchId)
  }

  const rowNodes: PanelNode[] = []
  for (let row = 0; row < rows; row += 1) {
    const start = row * cols
    const slice = leaves.slice(start, start + cols)
    if (slice.length === 1) {
      const only = slice[0]
      if (only) rowNodes.push(only)
    } else if (slice.length > 1) {
      rowNodes.push(createUniformBranch('horizontal', slice, createBranchId))
    }
  }

  if (rowNodes.length === 1) {
    return rowNodes[0] ?? leaves[0] ?? createUniformBranch('horizontal', leaves, createBranchId)
  }

  return createUniformBranch('vertical', rowNodes, createBranchId)
}

function buildDwindleTree(
  leaves: readonly PanelLeafNode[],
  orientation: PanelOrientation,
  createBranchId: IdGenerator
): PanelNode {
  const first = leaves[0]
  if (!first) {
    throw new Error('Cannot build dwindle tree from empty leaves')
  }
  if (leaves.length === 1) return first

  const rest = leaves.slice(1)
  const nextOrientation: PanelOrientation = orientation === 'horizontal' ? 'vertical' : 'horizontal'
  const second = buildDwindleTree(rest, nextOrientation, createBranchId)

  return {
    type: 'branch',
    id: createBranchId(),
    orientation,
    children: [first, second],
    sizes: [50, 50]
  }
}

function matchesSameItemSet(subtree: PanelNode, items: readonly PanelItem<unknown>[]): boolean {
  const subtreeLeaves = collectLeaves(subtree)
  const subtreeIds = new Set<string>()
  for (const leaf of subtreeLeaves) {
    for (const item of leaf.items) {
      subtreeIds.add(item.id)
    }
  }
  if (subtreeIds.size !== items.length) return false
  for (const item of items) {
    if (!subtreeIds.has(item.id)) return false
  }
  return true
}
