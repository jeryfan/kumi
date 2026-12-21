// Pure immutable N-ary layout tree algebra, normalization, moves, swaps, and versioned JSON serialization (internal).
import { normalizeSizes, tryParsePanelSize } from './constraints.js'
import type {
  PanelBranchNode,
  PanelConstraints,
  PanelControllerSnapshot,
  PanelDropZone,
  PanelItem,
  PanelItemStatus,
  PanelLayoutMode,
  PanelLeafNode,
  PanelNode,
  PanelOrientation,
  PanelSize,
  PanelSplitEdge
} from './types.js'

export type IdGenerator = () => string

export interface ItemLocation {
  readonly panel: PanelLeafNode
  readonly item: PanelItem<unknown>
  readonly index: number
}

export interface ParentBranchLocation {
  readonly branch: PanelBranchNode
  readonly index: number
}

export interface SplitResult {
  readonly root: PanelNode | null
  readonly panelId: string | null
  readonly changed: boolean
}

export interface GroupPanelsResult {
  readonly root: PanelNode | null
  readonly targetPanelId: string | null
  readonly changed: boolean
}

export interface DeserializedLayout {
  readonly root: PanelNode | null
  readonly activePanelId: string | null
  readonly maximizedPanelId: string | null
  readonly layoutMode?: PanelLayoutMode
}

const VALID_STATUSES = new Set<string>(['idle', 'loading', 'running', 'error'])
const VALID_ORIENTATIONS = new Set<string>(['horizontal', 'vertical'])
const VALID_LAYOUT_MODES = new Set<string>(['split', 'grouped'])
const VALID_ROLES = new Set<string>(['primary', 'secondary'])

export function edgeToOrientation(edge: PanelSplitEdge): PanelOrientation {
  return edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical'
}

export function isBeforeEdge(edge: PanelSplitEdge): boolean {
  return edge === 'left' || edge === 'top'
}

export function collectLeaves(root: PanelNode | null): PanelLeafNode[] {
  if (!root) return []
  const leaves: PanelLeafNode[] = []
  visitLeaves(root, leaves)
  return leaves
}

export function findLeaf(root: PanelNode | null, panelId: string): PanelLeafNode | null {
  if (!root) return null
  if (root.type === 'leaf') {
    return root.id === panelId ? root : null
  }
  for (const child of root.children) {
    const found = findLeaf(child, panelId)
    if (found) return found
  }
  return null
}

export function findNode(root: PanelNode | null, nodeId: string): PanelNode | null {
  if (!root) return null
  if (root.id === nodeId) return root
  if (root.type === 'leaf') return null
  for (const child of root.children) {
    const found = findNode(child, nodeId)
    if (found) return found
  }
  return null
}

export function findItemLocation(root: PanelNode | null, itemId: string): ItemLocation | null {
  if (!root) return null
  if (root.type === 'leaf') {
    const index = root.items.findIndex((item) => item.id === itemId)
    if (index >= 0) {
      const item = root.items[index]
      if (item) {
        return { panel: root, item, index }
      }
    }
    return null
  }
  for (const child of root.children) {
    const found = findItemLocation(child, itemId)
    if (found) return found
  }
  return null
}

export function findParentBranch(
  root: PanelNode | null,
  childId: string
): ParentBranchLocation | null {
  if (!root || root.type === 'leaf') return null
  for (let i = 0; i < root.children.length; i += 1) {
    const child = root.children[i]
    if (!child) continue
    if (child.id === childId) {
      return { branch: root, index: i }
    }
    const nested = findParentBranch(child, childId)
    if (nested) return nested
  }
  return null
}

export function countTotalItems(root: PanelNode | null): number {
  let count = 0
  for (const leaf of collectLeaves(root)) {
    count += leaf.items.length
  }
  return count
}

export function normalizeTree(root: PanelNode | null): PanelNode | null {
  if (!root) return null
  const seenItemIds = new Set<string>()
  return normalizeNode(root, seenItemIds)
}

export function splitPanelNode(
  root: PanelNode | null,
  targetPanelId: string,
  edge: PanelSplitEdge,
  newPanel: PanelLeafNode,
  createBranchId: IdGenerator
): SplitResult {
  if (!root) {
    const normalized = normalizeTree(newPanel)
    return {
      root: normalized,
      panelId: normalized?.type === 'leaf' ? normalized.id : null,
      changed: normalized !== null
    }
  }

  // Enforce global item.id uniqueness across the entire layout tree.
  const dedupedItems = newPanel.items.filter((item) => findItemLocation(root, item.id) === null)
  if (dedupedItems.length === 0) {
    const firstItem = newPanel.items[0]
    const existing = firstItem ? findItemLocation(root, firstItem.id) : null
    return {
      root: existing ? activatePanelItem(root, existing.panel.id, existing.item.id) : root,
      panelId: existing ? existing.panel.id : null,
      changed: false
    }
  }

  if (!findLeaf(root, targetPanelId)) {
    return { root, panelId: null, changed: false }
  }

  const sanitizedNewPanel: PanelLeafNode = {
    ...newPanel,
    items: dedupedItems,
    activeItemId:
      newPanel.activeItemId && dedupedItems.some((item) => item.id === newPanel.activeItemId)
        ? newPanel.activeItemId
        : (dedupedItems[0]?.id ?? null)
  }

  const orientation = edgeToOrientation(edge)
  const before = isBeforeEdge(edge)

  if (root.type === 'leaf') {
    const children = before ? [sanitizedNewPanel, root] : [root, sanitizedNewPanel]
    return {
      root: {
        type: 'branch',
        id: createBranchId(),
        orientation,
        children,
        sizes: [50, 50]
      },
      panelId: sanitizedNewPanel.id,
      changed: true
    }
  }

  const nextRoot = insertSplitIntoBranch(
    root,
    targetPanelId,
    orientation,
    before,
    sanitizedNewPanel,
    createBranchId
  )
  return {
    root: normalizeTree(nextRoot),
    panelId: sanitizedNewPanel.id,
    changed: nextRoot !== root
  }
}

export function dockPanelToRootEdge(
  root: PanelNode | null,
  edge: PanelSplitEdge,
  panel: PanelLeafNode,
  createBranchId: IdGenerator
): PanelNode | null {
  if (!root) {
    return normalizeTree(panel)
  }

  const orientation = edgeToOrientation(edge)
  const before = isBeforeEdge(edge)
  const edgeShare = 25

  if (root.type === 'branch' && root.orientation === orientation) {
    const remainingScale = (100 - edgeShare) / 100
    const scaledExisting = root.sizes.map((size) => size * remainingScale)
    const nextChildren = before ? [panel, ...root.children] : [...root.children, panel]
    const nextSizes = normalizeSizes(
      before ? [edgeShare, ...scaledExisting] : [...scaledExisting, edgeShare]
    )
    return normalizeTree({
      ...root,
      children: nextChildren,
      sizes: nextSizes
    })
  }

  const children = before ? [panel, root] : [root, panel]
  const sizes = before ? [edgeShare, 100 - edgeShare] : [100 - edgeShare, edgeShare]
  return normalizeTree({
    type: 'branch',
    id: createBranchId(),
    orientation,
    children,
    sizes
  })
}

export function addItemToPanel(
  root: PanelNode | null,
  panelId: string,
  item: PanelItem<unknown>
): { readonly root: PanelNode | null; readonly panelId: string | null; readonly added: boolean } {
  const existing = findItemLocation(root, item.id)
  if (existing) {
    return {
      root: activatePanelItem(root, existing.panel.id, existing.item.id),
      panelId: existing.panel.id,
      added: false
    }
  }

  if (!root || !findLeaf(root, panelId)) {
    return { root, panelId: null, added: false }
  }

  const updated = mapLeaf(root, panelId, (leaf) => ({
    ...leaf,
    items: [...leaf.items, item],
    activeItemId: item.id
  }))
  return { root: updated, panelId, added: true }
}

export function activatePanelItem(
  root: PanelNode | null,
  panelId: string,
  itemId: string
): PanelNode | null {
  if (!root) return null
  return mapLeaf(root, panelId, (leaf) => {
    if (!leaf.items.some((item) => item.id === itemId)) return leaf
    if (leaf.activeItemId === itemId) return leaf
    return { ...leaf, activeItemId: itemId }
  })
}

export function setTreeItemStatus(
  root: PanelNode | null,
  itemId: string,
  status: PanelItemStatus
): PanelNode | null {
  if (!root) return null
  return updateTreeItem(root, itemId, (item) =>
    item.status === status ? item : { ...item, status }
  )
}

export function updateTreeItem(
  root: PanelNode | null,
  itemId: string,
  updater: (item: PanelItem<unknown>) => PanelItem<unknown>
): PanelNode | null {
  if (!root) return null
  if (root.type === 'leaf') {
    const idx = root.items.findIndex((item) => item.id === itemId)
    if (idx < 0) return root
    const prevItem = root.items[idx]
    if (!prevItem) return root
    const nextItem = updater(prevItem)
    if (nextItem === prevItem) return root
    const nextItems = [...root.items]
    nextItems[idx] = nextItem
    return { ...root, items: nextItems }
  }

  let changed = false
  const nextChildren = root.children.map((child) => {
    const nextChild = updateTreeItem(child, itemId, updater)
    if (nextChild !== child) changed = true
    return nextChild ?? child
  })
  return changed ? { ...root, children: nextChildren } : root
}

export function closeTreeItem(root: PanelNode | null, itemId: string): PanelNode | null {
  if (!root) return null
  const loc = findItemLocation(root, itemId)
  if (!loc) return root

  const updated = mapLeaf(root, loc.panel.id, (leaf) => {
    const idx = leaf.items.findIndex((item) => item.id === itemId)
    if (idx < 0) return leaf
    const nextItems = leaf.items.filter((item) => item.id !== itemId)
    let nextActive = leaf.activeItemId
    if (nextActive === itemId) {
      const neighbor = nextItems[Math.min(idx, nextItems.length - 1)]
      nextActive = neighbor ? neighbor.id : null
    }
    return {
      ...leaf,
      items: nextItems,
      activeItemId: nextActive
    }
  })

  return normalizeTree(updated)
}

export function closeTreePanel(root: PanelNode | null, panelId: string): PanelNode | null {
  if (!root) return null
  if (!findLeaf(root, panelId)) return root
  const pruned = removeNodeById(root, panelId)
  return normalizeTree(pruned)
}

export function resizeTreeBranch(
  root: PanelNode | null,
  branchId: string,
  nextSizes: readonly number[]
): PanelNode | null {
  if (!root || root.type === 'leaf') return root
  if (root.id === branchId) {
    if (nextSizes.length !== root.children.length) return root
    const normalized = normalizeSizes(nextSizes)
    if (arraysNearlyEqual(root.sizes, normalized)) return root
    return { ...root, sizes: normalized }
  }

  let changed = false
  const nextChildren = root.children.map((child) => {
    const nextChild = resizeTreeBranch(child, branchId, nextSizes)
    if (nextChild !== child) changed = true
    return nextChild ?? child
  })
  return changed ? { ...root, children: nextChildren } : root
}

export function equalizeTree(root: PanelNode | null, branchId?: string): PanelNode | null {
  if (!root || root.type === 'leaf') return root

  const shouldEqualizeHere = branchId === undefined || root.id === branchId
  const equalSizes = shouldEqualizeHere ? normalizeSizes(root.children.map(() => 1)) : root.sizes

  let childrenChanged = false
  const nextChildren =
    branchId !== undefined && root.id === branchId
      ? root.children
      : root.children.map((child) => {
          const nextChild = equalizeTree(child, branchId)
          if (nextChild !== child) childrenChanged = true
          return nextChild ?? child
        })

  const sizesChanged = !arraysNearlyEqual(root.sizes, equalSizes)
  if (!childrenChanged && !sizesChanged) return root
  return {
    ...root,
    children: nextChildren,
    sizes: equalSizes
  }
}

export function setTreePanelCollapsed(
  root: PanelNode | null,
  panelId: string,
  collapsed: boolean
): PanelNode | null {
  if (!root) return null
  return mapLeaf(root, panelId, (leaf) =>
    Boolean(leaf.collapsed) === collapsed ? leaf : { ...leaf, collapsed }
  )
}

export function groupTreePanels(
  root: PanelNode | null,
  panelIds: readonly string[],
  targetPanelId?: string
): GroupPanelsResult {
  if (!root) return { root: null, targetPanelId: null, changed: false }

  const uniqueLeaves: PanelLeafNode[] = []
  const seen = new Set<string>()
  for (const id of panelIds) {
    if (seen.has(id)) continue
    const leaf = findLeaf(root, id)
    if (leaf) {
      seen.add(id)
      uniqueLeaves.push(leaf)
    }
  }

  const resolvedTarget =
    (targetPanelId ? findLeaf(root, targetPanelId) : null) ?? uniqueLeaves[0] ?? null
  if (!resolvedTarget) {
    return { root, targetPanelId: null, changed: false }
  }

  const donors = uniqueLeaves.filter((leaf) => leaf.id !== resolvedTarget.id)
  if (donors.length === 0) {
    return { root, targetPanelId: resolvedTarget.id, changed: false }
  }

  const donorIds = new Set(donors.map((leaf) => leaf.id))
  const mergedItems: PanelItem<unknown>[] = [...resolvedTarget.items]
  for (const donor of donors) {
    mergedItems.push(...donor.items)
  }

  let nextRoot: PanelNode | null = mapLeaf(root, resolvedTarget.id, (leaf) => ({
    ...leaf,
    items: mergedItems,
    activeItemId: leaf.activeItemId ?? mergedItems[0]?.id ?? null
  }))

  for (const donorId of donorIds) {
    nextRoot = nextRoot ? removeNodeById(nextRoot, donorId) : null
  }

  return {
    root: normalizeTree(nextRoot),
    targetPanelId: resolvedTarget.id,
    changed: true
  }
}

export function ungroupTreePanel(
  root: PanelNode | null,
  panelId: string,
  buildSubtree: (leaves: readonly PanelLeafNode[]) => PanelNode | null,
  createPanelId: IdGenerator
): {
  readonly root: PanelNode | null
  readonly panelIds: readonly string[]
  readonly changed: boolean
} {
  if (!root) return { root: null, panelIds: [], changed: false }
  const target = findLeaf(root, panelId)
  if (!target || target.items.length < 2) {
    return { root, panelIds: target ? [target.id] : [], changed: false }
  }

  const explodedLeaves: PanelLeafNode[] = target.items.map((item, idx) => ({
    type: 'leaf',
    id: idx === 0 ? target.id : createPanelId(),
    items: [item],
    activeItemId: item.id,
    role: target.role,
    constraints: idx === 0 ? target.constraints : undefined
  }))

  const replacement = buildSubtree(explodedLeaves)
  if (!replacement) {
    return { root, panelIds: [target.id], changed: false }
  }

  const replaced = replaceNodeById(root, panelId, replacement)
  return {
    root: normalizeTree(replaced),
    panelIds: explodedLeaves.map((leaf) => leaf.id),
    changed: true
  }
}

export function swapTreePanels(
  root: PanelNode | null,
  panelAId: string,
  panelBId: string
): PanelNode | null {
  if (!root || panelAId === panelBId) return root
  const leafA = findLeaf(root, panelAId)
  const leafB = findLeaf(root, panelBId)
  if (!leafA || !leafB) return root

  return swapNodesInTree(root, leafA, leafB)
}

export function moveTreeItem(
  root: PanelNode | null,
  fromPanelId: string,
  itemId: string,
  targetPanelId: string,
  zone: PanelDropZone,
  createPanelId: IdGenerator,
  createBranchId: IdGenerator
): { readonly root: PanelNode | null; readonly panelId: string | null; readonly changed: boolean } {
  if (!root) return { root: null, panelId: null, changed: false }
  const sourceLeaf = findLeaf(root, fromPanelId)
  if (!sourceLeaf) return { root, panelId: null, changed: false }
  const movingItem = sourceLeaf.items.find((item) => item.id === itemId)
  if (!movingItem) return { root, panelId: null, changed: false }

  const isOuterGroupDock =
    targetPanelId === '' || (root.type === 'branch' && targetPanelId === root.id)

  // Ignore self-drop no-ops.
  if (!isOuterGroupDock && fromPanelId === targetPanelId) {
    if (zone === 'center' || sourceLeaf.items.length <= 1) {
      return { root, panelId: fromPanelId, changed: false }
    }
  }

  if (isOuterGroupDock) {
    if (zone === 'center') {
      return { root, panelId: fromPanelId, changed: false }
    }
    const leaves = collectLeaves(root)
    if (leaves.length === 1 && sourceLeaf.items.length <= 1) {
      return { root, panelId: fromPanelId, changed: false }
    }
    const afterRemoval = closeTreeItem(root, itemId)
    const newLeaf: PanelLeafNode = {
      type: 'leaf',
      id: createPanelId(),
      items: [movingItem],
      activeItemId: movingItem.id,
      role: sourceLeaf.role === 'primary' ? 'secondary' : sourceLeaf.role
    }
    const docked = dockPanelToRootEdge(afterRemoval, zone, newLeaf, createBranchId)
    return { root: docked, panelId: newLeaf.id, changed: true }
  }

  const targetLeaf = findLeaf(root, targetPanelId)
  if (!targetLeaf) return { root, panelId: null, changed: false }

  if (zone === 'center') {
    const afterRemoval = closeTreeItem(root, itemId)
    const added = addItemToPanel(afterRemoval, targetPanelId, movingItem)
    return { root: added.root, panelId: targetPanelId, changed: true }
  }

  const afterRemoval = closeTreeItem(root, itemId)
  const newLeaf: PanelLeafNode = {
    type: 'leaf',
    id: createPanelId(),
    items: [movingItem],
    activeItemId: movingItem.id,
    role: targetLeaf.role === 'primary' ? 'secondary' : targetLeaf.role
  }
  const split = splitPanelNode(afterRemoval, targetPanelId, zone, newLeaf, createBranchId)
  return { root: split.root, panelId: split.panelId, changed: split.changed }
}

export function moveTreePanel(
  root: PanelNode | null,
  fromPanelId: string,
  targetPanelId: string,
  zone: PanelDropZone,
  createBranchId: IdGenerator
): { readonly root: PanelNode | null; readonly panelId: string | null; readonly changed: boolean } {
  if (!root) return { root: null, panelId: null, changed: false }
  const sourceLeaf = findLeaf(root, fromPanelId)
  if (!sourceLeaf) return { root, panelId: null, changed: false }

  const isOuterGroupDock =
    targetPanelId === '' || (root.type === 'branch' && targetPanelId === root.id)

  if (!isOuterGroupDock && fromPanelId === targetPanelId) {
    return { root, panelId: fromPanelId, changed: false }
  }

  const leaves = collectLeaves(root)
  if (leaves.length <= 1) {
    return { root, panelId: fromPanelId, changed: false }
  }

  if (isOuterGroupDock) {
    if (zone === 'center') {
      return { root, panelId: fromPanelId, changed: false }
    }
    const remaining = closeTreePanel(root, fromPanelId)
    const docked = dockPanelToRootEdge(remaining, zone, sourceLeaf, createBranchId)
    return { root: docked, panelId: sourceLeaf.id, changed: true }
  }

  const targetLeaf = findLeaf(root, targetPanelId)
  if (!targetLeaf) return { root, panelId: null, changed: false }

  if (zone === 'center') {
    const grouped = groupTreePanels(root, [targetPanelId, fromPanelId], targetPanelId)
    const activeFromSource = sourceLeaf.activeItemId ?? sourceLeaf.items[0]?.id ?? null
    const nextRoot =
      grouped.root && activeFromSource
        ? activatePanelItem(grouped.root, targetPanelId, activeFromSource)
        : grouped.root
    return { root: nextRoot, panelId: targetPanelId, changed: grouped.changed }
  }

  const remaining = closeTreePanel(root, fromPanelId)
  const split = splitPanelNode(remaining, targetPanelId, zone, sourceLeaf, createBranchId)
  return { root: split.root, panelId: sourceLeaf.id, changed: split.changed }
}

export function hydrateTreeItems(
  templateRoot: PanelNode | null,
  latestItemsById: ReadonlyMap<string, PanelItem<unknown>>
): PanelNode | null {
  if (!templateRoot) return null
  if (templateRoot.type === 'leaf') {
    const nextItems: PanelItem<unknown>[] = []
    for (const item of templateRoot.items) {
      const latest = latestItemsById.get(item.id)
      if (latest) {
        nextItems.push(latest)
      }
    }
    if (nextItems.length === 0) return null
    const activeId =
      templateRoot.activeItemId && nextItems.some((item) => item.id === templateRoot.activeItemId)
        ? templateRoot.activeItemId
        : (nextItems[0]?.id ?? null)
    return {
      ...templateRoot,
      items: nextItems,
      activeItemId: activeId
    }
  }

  const nextChildren = templateRoot.children.map((child) =>
    hydrateTreeItems(child, latestItemsById)
  )
  const keptChildren: PanelNode[] = []
  const keptSizes: number[] = []
  for (let i = 0; i < nextChildren.length; i += 1) {
    const child = nextChildren[i]
    if (child) {
      keptChildren.push(child)
      keptSizes.push(templateRoot.sizes[i] ?? 0)
    }
  }
  if (keptChildren.length === 0) return null
  if (keptChildren.length === 1) return keptChildren[0] ?? null
  return {
    ...templateRoot,
    children: keptChildren,
    sizes: normalizeSizes(keptSizes)
  }
}

export function serializeTreeLayout(snapshot: PanelControllerSnapshot): string {
  const payload = {
    version: 1 as const,
    root: snapshot.root ? stripNonSerializableNode(snapshot.root) : null,
    activePanelId: snapshot.activePanelId,
    maximizedPanelId: snapshot.maximizedPanelId,
    ...(snapshot.layoutMode !== undefined ? { layoutMode: snapshot.layoutMode } : {})
  }
  return JSON.stringify(payload)
}

export function deserializeTreeLayout(
  raw: string,
  options?: {
    readonly registeredTypes?: ReadonlySet<string>
    readonly hydrateItem?: (item: PanelItem<unknown>) => PanelItem<unknown>
  }
): DeserializedLayout | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // Why: Malformed persisted JSON must fail safely by returning null instead of throwing into host UI.
    return null
  }

  if (!isPlainRecord(parsed)) return null
  if (parsed.version !== 1) return null

  const layoutModeRaw = parsed.layoutMode
  let layoutMode: PanelLayoutMode | undefined
  if (layoutModeRaw !== undefined) {
    if (typeof layoutModeRaw !== 'string' || !VALID_LAYOUT_MODES.has(layoutModeRaw)) {
      return null
    }
    // Why: Validated against VALID_LAYOUT_MODES ('split' | 'grouped') immediately above.
    layoutMode = layoutModeRaw as PanelLayoutMode
  }

  const activePanelIdRaw = parsed.activePanelId
  if (activePanelIdRaw !== null && typeof activePanelIdRaw !== 'string') return null

  const maximizedPanelIdRaw = parsed.maximizedPanelId
  if (maximizedPanelIdRaw !== null && typeof maximizedPanelIdRaw !== 'string') return null

  const seenPanelIds = new Set<string>()
  const seenItemIds = new Set<string>()
  let root: PanelNode | null = null
  if (parsed.root !== null) {
    const validated = validateSerializedNode(
      parsed.root,
      seenPanelIds,
      seenItemIds,
      options?.registeredTypes,
      options?.hydrateItem
    )
    if (!validated) return null
    root = normalizeTree(validated)
  }

  if (root === null) {
    if (activePanelIdRaw !== null || maximizedPanelIdRaw !== null) return null
    return {
      root: null,
      activePanelId: null,
      maximizedPanelId: null,
      layoutMode
    }
  }

  if (activePanelIdRaw !== null && !findLeaf(root, activePanelIdRaw)) return null
  if (maximizedPanelIdRaw !== null && !findLeaf(root, maximizedPanelIdRaw)) return null

  return {
    root,
    activePanelId: activePanelIdRaw ?? collectLeaves(root)[0]?.id ?? null,
    maximizedPanelId: maximizedPanelIdRaw,
    layoutMode
  }
}

function visitLeaves(node: PanelNode, out: PanelLeafNode[]): void {
  if (node.type === 'leaf') {
    out.push(node)
    return
  }
  for (const child of node.children) {
    visitLeaves(child, out)
  }
}

function normalizeNode(node: PanelNode, seenItemIds: Set<string>): PanelNode | null {
  if (node.type === 'leaf') {
    const uniqueItems: PanelItem<unknown>[] = []
    for (const item of node.items) {
      if (!seenItemIds.has(item.id)) {
        seenItemIds.add(item.id)
        uniqueItems.push(item)
      }
    }
    if (uniqueItems.length === 0) return null
    const activeItemId =
      node.activeItemId && uniqueItems.some((item) => item.id === node.activeItemId)
        ? node.activeItemId
        : (uniqueItems[0]?.id ?? null)
    if (uniqueItems.length === node.items.length && activeItemId === node.activeItemId) {
      return node
    }
    return {
      ...node,
      items: uniqueItems,
      activeItemId
    }
  }

  const keptChildren: PanelNode[] = []
  const keptSizes: number[] = []
  let childChanged = false

  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i]
    if (!child) continue
    const normalizedChild = normalizeNode(child, seenItemIds)
    if (normalizedChild !== child) childChanged = true
    if (normalizedChild) {
      keptChildren.push(normalizedChild)
      keptSizes.push(node.sizes[i] ?? 0)
    }
  }

  if (keptChildren.length === 0) return null
  if (keptChildren.length === 1) return keptChildren[0] ?? null

  const normalizedSizes = normalizeSizes(keptSizes)
  const sizesChanged =
    keptChildren.length !== node.children.length || !arraysNearlyEqual(node.sizes, normalizedSizes)

  if (!childChanged && !sizesChanged) return node

  return {
    ...node,
    children: keptChildren,
    sizes: normalizedSizes
  }
}

function insertSplitIntoBranch(
  branch: PanelBranchNode,
  targetPanelId: string,
  orientation: PanelOrientation,
  before: boolean,
  newPanel: PanelLeafNode,
  createBranchId: IdGenerator
): PanelBranchNode {
  const directIdx = branch.children.findIndex(
    (child) => child.type === 'leaf' && child.id === targetPanelId
  )

  if (directIdx >= 0) {
    const target = branch.children[directIdx]
    if (!target) return branch

    // Same-axis split flattens into parent branch and splits only the target's share in half.
    if (branch.orientation === orientation) {
      const targetShare = branch.sizes[directIdx] ?? 100 / branch.children.length
      const half = targetShare / 2
      const nextChildren = [...branch.children]
      const nextSizes = [...branch.sizes]

      if (before) {
        nextChildren.splice(directIdx, 1, newPanel, target)
        nextSizes.splice(directIdx, 1, half, targetShare - half)
      } else {
        nextChildren.splice(directIdx, 1, target, newPanel)
        nextSizes.splice(directIdx, 1, targetShare - half, half)
      }

      return {
        ...branch,
        children: nextChildren,
        sizes: normalizeSizes(nextSizes)
      }
    }

    // Cross-axis split wraps target into a perpendicular 50/50 branch leaving siblings untouched.
    const nestedBranch: PanelBranchNode = {
      type: 'branch',
      id: createBranchId(),
      orientation,
      children: before ? [newPanel, target] : [target, newPanel],
      sizes: [50, 50]
    }
    const nextChildren = [...branch.children]
    nextChildren[directIdx] = nestedBranch
    return {
      ...branch,
      children: nextChildren
    }
  }

  let changed = false
  const nextChildren = branch.children.map((child) => {
    if (child.type === 'leaf') return child
    const nextChild = insertSplitIntoBranch(
      child,
      targetPanelId,
      orientation,
      before,
      newPanel,
      createBranchId
    )
    if (nextChild !== child) changed = true
    return nextChild
  })
  return changed ? { ...branch, children: nextChildren } : branch
}

function mapLeaf(
  node: PanelNode,
  panelId: string,
  updater: (leaf: PanelLeafNode) => PanelLeafNode
): PanelNode {
  if (node.type === 'leaf') {
    return node.id === panelId ? updater(node) : node
  }
  let changed = false
  const nextChildren = node.children.map((child) => {
    const nextChild = mapLeaf(child, panelId, updater)
    if (nextChild !== child) changed = true
    return nextChild
  })
  return changed ? { ...node, children: nextChildren } : node
}

function removeNodeById(node: PanelNode, targetId: string): PanelNode | null {
  if (node.id === targetId) return null
  if (node.type === 'leaf') return node

  let changed = false
  const nextChildren: PanelNode[] = []
  const nextSizes: number[] = []
  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i]
    if (!child) continue
    const nextChild = removeNodeById(child, targetId)
    if (nextChild !== child) changed = true
    if (nextChild) {
      nextChildren.push(nextChild)
      nextSizes.push(node.sizes[i] ?? 0)
    }
  }
  if (!changed) return node
  if (nextChildren.length === 0) return null
  return {
    ...node,
    children: nextChildren,
    sizes: nextSizes
  }
}

function replaceNodeById(node: PanelNode, targetId: string, replacement: PanelNode): PanelNode {
  if (node.id === targetId) return replacement
  if (node.type === 'leaf') return node
  let changed = false
  const nextChildren = node.children.map((child) => {
    const nextChild = replaceNodeById(child, targetId, replacement)
    if (nextChild !== child) changed = true
    return nextChild
  })
  return changed ? { ...node, children: nextChildren } : node
}

function swapNodesInTree(node: PanelNode, leafA: PanelLeafNode, leafB: PanelLeafNode): PanelNode {
  if (node.type === 'leaf') {
    if (node.id === leafA.id) return leafB
    if (node.id === leafB.id) return leafA
    return node
  }
  let changed = false
  const nextChildren = node.children.map((child) => {
    const nextChild = swapNodesInTree(child, leafA, leafB)
    if (nextChild !== child) changed = true
    return nextChild
  })
  return changed ? { ...node, children: nextChildren } : node
}

function arraysNearlyEqual(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (Math.abs((a[i] ?? 0) - (b[i] ?? 0)) > 1e-4) return false
  }
  return true
}

function stripNonSerializableNode(node: PanelNode): Record<string, unknown> {
  if (node.type === 'leaf') {
    return {
      type: 'leaf',
      id: node.id,
      activeItemId: node.activeItemId,
      ...(node.role !== undefined ? { role: node.role } : {}),
      ...(node.constraints !== undefined ? { constraints: node.constraints } : {}),
      ...(node.collapsed !== undefined ? { collapsed: node.collapsed } : {}),
      items: node.items.map((item) => ({
        id: item.id,
        title: item.title,
        ...(item.type !== undefined ? { type: item.type } : {}),
        ...(item.closable !== undefined ? { closable: item.closable } : {}),
        ...(item.status !== undefined ? { status: item.status } : {}),
        ...(item.loadingOverlay !== undefined ? { loadingOverlay: item.loadingOverlay } : {}),
        ...(item.params !== undefined ? { params: item.params } : {})
      }))
    }
  }
  return {
    type: 'branch',
    id: node.id,
    orientation: node.orientation,
    sizes: [...node.sizes],
    children: node.children.map(stripNonSerializableNode)
  }
}

function validateSerializedNode(
  raw: unknown,
  seenPanelIds: Set<string>,
  seenItemIds: Set<string>,
  registeredTypes: ReadonlySet<string> | undefined,
  hydrateItem: ((item: PanelItem<unknown>) => PanelItem<unknown>) | undefined
): PanelNode | null {
  if (!isPlainRecord(raw)) return null
  if (typeof raw.id !== 'string' || raw.id.length === 0) return null

  if (raw.type === 'leaf') {
    if (seenPanelIds.has(raw.id)) return null
    seenPanelIds.add(raw.id)

    if (!Array.isArray(raw.items) || raw.items.length === 0) return null
    const items: PanelItem<unknown>[] = []
    for (const rawItem of raw.items) {
      const validatedItem = validateSerializedItem(rawItem, seenItemIds, registeredTypes)
      if (!validatedItem) return null
      items.push(hydrateItem ? hydrateItem(validatedItem) : validatedItem)
    }

    if (raw.activeItemId !== null && typeof raw.activeItemId !== 'string') return null
    const activeItemId =
      raw.activeItemId !== null && items.some((item) => item.id === raw.activeItemId)
        ? raw.activeItemId
        : (items[0]?.id ?? null)

    let role: 'primary' | 'secondary' | undefined
    if (raw.role !== undefined) {
      if (typeof raw.role !== 'string' || !VALID_ROLES.has(raw.role)) return null
      // Why: Validated against VALID_ROLES ('primary' | 'secondary') immediately above.
      role = raw.role as 'primary' | 'secondary'
    }

    let constraints: PanelConstraints | undefined
    if (raw.constraints !== undefined) {
      const validatedConstraints = validateSerializedConstraints(raw.constraints)
      if (!validatedConstraints) return null
      constraints = validatedConstraints
    }

    if (raw.collapsed !== undefined && typeof raw.collapsed !== 'boolean') return null

    return {
      type: 'leaf',
      id: raw.id,
      items,
      activeItemId,
      ...(role !== undefined ? { role } : {}),
      ...(constraints !== undefined ? { constraints } : {}),
      ...(raw.collapsed !== undefined ? { collapsed: raw.collapsed } : {})
    }
  }

  if (raw.type === 'branch') {
    if (typeof raw.orientation !== 'string' || !VALID_ORIENTATIONS.has(raw.orientation)) {
      return null
    }
    if (!Array.isArray(raw.children) || raw.children.length < 2) return null
    if (!Array.isArray(raw.sizes) || raw.sizes.length !== raw.children.length) return null

    const sizes: number[] = []
    let sum = 0
    for (const size of raw.sizes) {
      if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) return null
      sizes.push(size)
      sum += size
    }
    if (Math.abs(sum - 100) > 1) return null

    const children: PanelNode[] = []
    for (const rawChild of raw.children) {
      const validatedChild = validateSerializedNode(
        rawChild,
        seenPanelIds,
        seenItemIds,
        registeredTypes,
        hydrateItem
      )
      if (!validatedChild) return null
      children.push(validatedChild)
    }

    return {
      type: 'branch',
      id: raw.id,
      // Why: Validated against VALID_ORIENTATIONS ('horizontal' | 'vertical') immediately above.
      orientation: raw.orientation as PanelOrientation,
      children,
      sizes: normalizeSizes(sizes)
    }
  }

  return null
}

function validateSerializedItem(
  raw: unknown,
  seenItemIds: Set<string>,
  registeredTypes: ReadonlySet<string> | undefined
): PanelItem<unknown> | null {
  if (!isPlainRecord(raw)) return null
  if (typeof raw.id !== 'string' || raw.id.length === 0) return null
  if (typeof raw.title !== 'string') return null
  if (seenItemIds.has(raw.id)) return null
  seenItemIds.add(raw.id)

  if (raw.type !== undefined) {
    if (typeof raw.type !== 'string' || raw.type.length === 0) return null
    if (registeredTypes && registeredTypes.size > 0 && !registeredTypes.has(raw.type)) {
      return null
    }
  }

  if (raw.closable !== undefined && typeof raw.closable !== 'boolean') return null
  if (raw.loadingOverlay !== undefined && typeof raw.loadingOverlay !== 'boolean') return null

  let status: PanelItemStatus | undefined
  if (raw.status !== undefined) {
    if (typeof raw.status !== 'string' || !VALID_STATUSES.has(raw.status)) return null
    // Why: Validated against VALID_STATUSES ('idle' | 'loading' | 'running' | 'error') immediately above.
    status = raw.status as PanelItemStatus
  }

  return {
    id: raw.id,
    title: raw.title,
    ...(raw.type !== undefined ? { type: raw.type } : {}),
    ...(raw.closable !== undefined ? { closable: raw.closable } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(raw.loadingOverlay !== undefined ? { loadingOverlay: raw.loadingOverlay } : {}),
    ...(raw.params !== undefined ? { params: raw.params } : {})
  }
}

function validateSerializedConstraints(raw: unknown): PanelConstraints | null {
  if (!isPlainRecord(raw)) return null

  const sizeFields = [
    'minSize',
    'maxSize',
    'defaultSize',
    'collapsedSize',
    'collapseThreshold'
  ] as const
  const result: Record<string, PanelSize | boolean> = {}

  for (const field of sizeFields) {
    const val = raw[field]
    if (val !== undefined) {
      if (typeof val !== 'string' || !tryParsePanelSize(val)) return null
      // Why: tryParsePanelSize strictly verified `${number}%` | `${number}px` format.
      result[field] = val as PanelSize
    }
  }

  if (raw.collapsible !== undefined) {
    if (typeof raw.collapsible !== 'boolean') return null
    result.collapsible = raw.collapsible
  }

  // Why: All keys and value types in `result` were explicitly validated against PanelConstraints fields above.
  return result as PanelConstraints
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
