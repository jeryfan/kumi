// Pure tree flattening, ancestor-preserving search filtering, match highlighting, typeahead, and virtual range helpers.
import type { TreeNodeData } from './types.js'

export interface HighlightSegment {
  readonly text: string
  readonly matched: boolean
}

export interface FlatTreeRow<TData = unknown> {
  readonly node: TreeNodeData<TData>
  readonly id: string
  readonly parentId: string | null
  readonly depth: number
  readonly index: number
  readonly posInSet: number
  readonly setSize: number
  readonly isBranch: boolean
  readonly isExpanded: boolean
  readonly ancestorIds: readonly string[]
  readonly matchedQuery: boolean
}

export interface TreeVirtualRange {
  readonly startIndex: number
  readonly endIndex: number
  readonly topSpacer: number
  readonly bottomSpacer: number
  readonly totalHeight: number
}

export function isBranchNode<TData>(node: TreeNodeData<TData>): boolean {
  return Boolean(node.hasChildren || (node.children && node.children.length > 0))
}

export function collectAllBranchIds<TData>(
  nodes: readonly TreeNodeData<TData>[]
): readonly string[] {
  const result: string[] = []
  const visit = (list: readonly TreeNodeData<TData>[]): void => {
    for (const node of list) {
      // Only expand branches that already have loaded children; never fake-expand unloaded lazy nodes.
      if (node.children && node.children.length > 0) {
        result.push(node.id)
        visit(node.children)
      }
    }
  }
  visit(nodes)
  return result
}

export function flattenVisibleTree<TData>(
  nodes: readonly TreeNodeData<TData>[],
  expandedSet: ReadonlySet<string>,
  query: string,
  searchExpandedOverrides?: ReadonlyMap<string, boolean>
): readonly FlatTreeRow<TData>[] {
  const normalized = query.trim().toLowerCase()
  if (normalized.length === 0) {
    const flat: FlatTreeRow<TData>[] = []
    const walk = (
      list: readonly TreeNodeData<TData>[],
      parentId: string | null,
      depth: number,
      ancestors: readonly string[]
    ): void => {
      const setSize = list.length
      for (let i = 0; i < setSize; i += 1) {
        const node = list[i]
        if (!node) continue
        const branch = isBranchNode(node)
        const expanded = branch && expandedSet.has(node.id)
        flat.push({
          node,
          id: node.id,
          parentId,
          depth,
          index: flat.length,
          posInSet: i + 1,
          setSize,
          isBranch: branch,
          isExpanded: expanded,
          ancestorIds: ancestors,
          matchedQuery: false
        })
        if (expanded && node.children && node.children.length > 0) {
          walk(node.children, node.id, depth + 1, [...ancestors, node.id])
        }
      }
    }
    walk(nodes, null, 0, [])
    return flat
  }

  // Filter pass: keep matching nodes and every ancestor leading to a match, auto-expanding ancestor paths
  // while still honoring transient user expand/collapse overrides during search.
  interface FilteredBranch {
    readonly node: TreeNodeData<TData>
    readonly matchedSelf: boolean
    readonly visibleChildren: readonly FilteredBranch[]
  }

  const filterList = (list: readonly TreeNodeData<TData>[]): readonly FilteredBranch[] => {
    const kept: FilteredBranch[] = []
    for (const node of list) {
      const matchedSelf = node.label.toLowerCase().includes(normalized)
      const visibleChildren =
        node.children && node.children.length > 0 ? filterList(node.children) : []
      if (matchedSelf || visibleChildren.length > 0) {
        kept.push({ node, matchedSelf, visibleChildren })
      }
    }
    return kept
  }

  const wrapRawChildren = (list: readonly TreeNodeData<TData>[]): readonly FilteredBranch[] =>
    list.map((child) => ({
      node: child,
      matchedSelf: child.label.toLowerCase().includes(normalized),
      visibleChildren: child.children ? wrapRawChildren(child.children) : []
    }))

  const filteredRoot = filterList(nodes)
  const flat: FlatTreeRow<TData>[] = []

  const emitFiltered = (
    list: readonly FilteredBranch[],
    parentId: string | null,
    depth: number,
    ancestors: readonly string[]
  ): void => {
    const setSize = list.length
    for (let i = 0; i < setSize; i += 1) {
      const entry = list[i]
      if (!entry) continue
      const { node, matchedSelf, visibleChildren } = entry
      const branch = isBranchNode(node)
      const override = searchExpandedOverrides?.get(node.id)
      const defaultExpanded = visibleChildren.length > 0
      const expanded = branch && (override !== undefined ? override : defaultExpanded)
      flat.push({
        node,
        id: node.id,
        parentId,
        depth,
        index: flat.length,
        posInSet: i + 1,
        setSize,
        isBranch: branch,
        isExpanded: expanded,
        ancestorIds: ancestors,
        matchedQuery: matchedSelf
      })
      if (expanded) {
        const nextChildren =
          visibleChildren.length > 0
            ? visibleChildren
            : node.children && node.children.length > 0
              ? wrapRawChildren(node.children)
              : []
        if (nextChildren.length > 0) {
          emitFiltered(nextChildren, node.id, depth + 1, [...ancestors, node.id])
        }
      }
    }
  }

  emitFiltered(filteredRoot, null, 0, [])
  return flat
}

export function splitHighlightSegments(label: string, query: string): readonly HighlightSegment[] {
  const trimmed = query.trim()
  if (trimmed.length === 0) return [{ text: label, matched: false }]
  const lowerLabel = label.toLowerCase()
  const lowerQuery = trimmed.toLowerCase()
  let hit = lowerLabel.indexOf(lowerQuery, 0)
  if (hit < 0) return [{ text: label, matched: false }]

  // Map each UTF-16 index in lowerLabel back to its originating code-point range in label
  // so length-changing case folds (e.g. U+0130 'İ' -> 'i\u0307') never shift highlight slices.
  const origStart: number[] = []
  const origEnd: number[] = []
  for (let i = 0; i < label.length;) {
    const cp = label.codePointAt(i)
    const step = cp !== undefined && cp > 0xffff ? 2 : 1
    const loweredLen = label.slice(i, i + step).toLowerCase().length
    for (let k = 0; k < loweredLen; k += 1) {
      origStart.push(i)
      origEnd.push(i + step)
    }
    i += step
  }

  if (origStart.length !== lowerLabel.length) {
    return [{ text: label, matched: false }]
  }

  const segments: HighlightSegment[] = []
  let origCursor = 0
  let lowerCursor = 0

  while (hit >= 0) {
    const matchStart = origStart[hit] ?? origCursor
    const matchEnd = origEnd[hit + lowerQuery.length - 1] ?? matchStart
    const clampedStart = Math.max(origCursor, matchStart)

    if (clampedStart > origCursor) {
      segments.push({ text: label.slice(origCursor, clampedStart), matched: false })
    }
    if (matchEnd > clampedStart) {
      segments.push({ text: label.slice(clampedStart, matchEnd), matched: true })
    }
    origCursor = Math.max(origCursor, matchEnd)
    lowerCursor = hit + lowerQuery.length
    while (lowerCursor < origStart.length && (origStart[lowerCursor] ?? origCursor) < origCursor) {
      lowerCursor += 1
    }
    hit = lowerLabel.indexOf(lowerQuery, lowerCursor)
  }

  if (origCursor < label.length) {
    segments.push({ text: label.slice(origCursor), matched: false })
  }
  return segments
}

export function findTypeaheadIndex<TData>(
  rows: readonly FlatTreeRow<TData>[],
  fromIndex: number,
  buffer: string
): number {
  const raw = buffer.trim().toLowerCase()
  if (raw.length === 0 || rows.length === 0) return -1
  // Per WAI-ARIA APG: repeating the same letter ("ss") cycles through matching items starting with that letter.
  const allSameChar = raw.length > 1 && raw.split('').every((ch) => ch === raw[0])
  const needle = allSameChar ? (raw[0] ?? raw) : raw
  const start = needle.length === 1 ? fromIndex + 1 : fromIndex
  for (let offset = 0; offset < rows.length; offset += 1) {
    const idx = (start + offset) % rows.length
    const row = rows[idx]
    if (row && !row.node.disabled && row.node.label.toLowerCase().startsWith(needle)) {
      return idx
    }
  }
  return -1
}

export function computeTreeVirtualRange(
  totalRows: number,
  scrollTop: number,
  viewportHeight: number,
  itemHeight: number,
  overscan: number,
  virtualize: boolean,
  fallbackVisibleCount: number = 60
): TreeVirtualRange {
  const safeHeight = Math.max(18, itemHeight)
  const totalHeight = Math.max(0, totalRows) * safeHeight
  if (totalRows <= 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      topSpacer: 0,
      bottomSpacer: 0,
      totalHeight: 0
    }
  }
  if (!virtualize) {
    return {
      startIndex: 0,
      endIndex: totalRows,
      topSpacer: 0,
      bottomSpacer: 0,
      totalHeight
    }
  }
  if (viewportHeight <= 0) {
    const endIndex = Math.min(totalRows, fallbackVisibleCount)
    return {
      startIndex: 0,
      endIndex,
      topSpacer: 0,
      bottomSpacer: Math.max(0, (totalRows - endIndex) * safeHeight),
      totalHeight
    }
  }

  const maxScrollTop = Math.max(0, totalHeight - viewportHeight)
  const clampedTop = Math.max(0, Math.min(scrollTop, maxScrollTop))
  const visibleStart = Math.floor(clampedTop / safeHeight)
  const visibleCount = Math.ceil(viewportHeight / safeHeight) + 1
  const startIndex = Math.max(0, Math.min(totalRows - 1, visibleStart - overscan))
  const endIndex = Math.min(totalRows, Math.max(startIndex, visibleStart + visibleCount + overscan))
  return {
    startIndex,
    endIndex,
    topSpacer: startIndex * safeHeight,
    bottomSpacer: Math.max(0, (totalRows - endIndex) * safeHeight),
    totalHeight
  }
}

export function isDescendantOrSelf<TData>(
  nodes: readonly TreeNodeData<TData>[],
  ancestorId: string,
  candidateId: string
): boolean {
  if (ancestorId === candidateId) return true
  const findNode = (list: readonly TreeNodeData<TData>[]): TreeNodeData<TData> | null => {
    for (const node of list) {
      if (node.id === ancestorId) return node
      if (node.children && node.children.length > 0) {
        const hit = findNode(node.children)
        if (hit) return hit
      }
    }
    return null
  }
  const ancestor = findNode(nodes)
  if (!ancestor || !ancestor.children || ancestor.children.length === 0) return false

  const containsId = (list: readonly TreeNodeData<TData>[]): boolean => {
    for (const child of list) {
      if (child.id === candidateId) return true
      if (child.children && child.children.length > 0 && containsId(child.children)) {
        return true
      }
    }
    return false
  }
  return containsId(ancestor.children)
}

export function computeTreeDropPosition(
  offsetY: number,
  height: number,
  acceptsInside: boolean
): 'before' | 'inside' | 'after' {
  if (!Number.isFinite(offsetY) || !Number.isFinite(height) || height <= 0) {
    return acceptsInside ? 'inside' : 'after'
  }
  const ratio = offsetY / height
  if (acceptsInside) {
    if (ratio < 0.25) return 'before'
    if (ratio > 0.75) return 'after'
    return 'inside'
  }
  return ratio < 0.5 ? 'before' : 'after'
}

export interface TreePathSegment<TData = unknown> {
  readonly node: TreeNodeData<TData>
  readonly siblings: readonly TreeNodeData<TData>[]
}

export function resolveTreeNodePath<TData>(
  nodes: readonly TreeNodeData<TData>[],
  targetId: string | null | undefined
): readonly TreePathSegment<TData>[] {
  if (!targetId) return []

  const path: TreePathSegment<TData>[] = []
  const visited = new Set<TreeNodeData<TData>>()

  const dfs = (list: readonly TreeNodeData<TData>[]): boolean => {
    for (const node of list) {
      if (visited.has(node)) continue
      visited.add(node)
      path.push({ node, siblings: list })
      if (node.id === targetId) return true
      if (node.children && node.children.length > 0 && dfs(node.children)) {
        return true
      }
      path.pop()
    }
    return false
  }

  return dfs(nodes) ? path : []
}
