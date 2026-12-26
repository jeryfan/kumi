// SSR-safe immutable state controller for @jeryfan/kumi/workflow with Undo/Redo, transactions, auto-layout, and serialization.
import { clamp } from '../../utils/index.js'
import {
  computeFitViewport,
  CONTAINER_HEADER_HEIGHT,
  CONTAINER_PADDING,
  DEFAULT_CONTAINER_HEIGHT,
  DEFAULT_CONTAINER_WIDTH,
  DEFAULT_GRID_SIZE,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_WIDTH,
  getNodeRect,
  getNodesBoundingRect,
  resolveViewportSafeArea,
  snapPointToGrid,
  zoomViewportAtPoint
} from './geometry.js'
import { computeAutoLayout } from './layout.js'
import type {
  WorkflowAddNodeInput,
  WorkflowConnection,
  WorkflowController,
  WorkflowControllerOptions,
  WorkflowEdge,
  WorkflowFitViewOptions,
  WorkflowFocusNodeOptions,
  WorkflowLayoutOptions,
  WorkflowNode,
  WorkflowPoint,
  WorkflowPortDefinition,
  WorkflowSerializedNode,
  WorkflowSerializedState,
  WorkflowSize,
  WorkflowSnapshot,
  WorkflowViewport
} from './types.js'
import type { WorkflowNodeOutputSchema } from './workflowTypes.js'

interface GraphHistoryEntry {
  readonly nodes: readonly WorkflowNode[]
  readonly edges: readonly WorkflowEdge[]
}

const DEFAULT_MAX_HISTORY = 50
const DEFAULT_VIEWPORT: WorkflowViewport = { x: 0, y: 0, zoom: 1 }

export function validateWorkflowConnection(
  connection: WorkflowConnection,
  nodes: readonly WorkflowNode[],
  edges: readonly WorkflowEdge[],
  customCanConnect?: WorkflowControllerOptions['canConnect']
): boolean {
  if (!connection.source || !connection.target) return false
  if (connection.source === connection.target) return false

  const sourceNode = nodes.find((n) => n.id === connection.source)
  const targetNode = nodes.find((n) => n.id === connection.target)
  if (!sourceNode || !targetNode) return false

  const sourcePort = findPort(sourceNode.outputs, connection.sourcePort)
  const targetPort = findPort(targetNode.inputs, connection.targetPort)
  if (!sourcePort || !targetPort) return false

  // Prevent exact duplicate connections between the same port pair.
  const duplicate = edges.some(
    (edge) =>
      edge.source === connection.source &&
      edge.sourcePort === connection.sourcePort &&
      edge.target === connection.target &&
      edge.targetPort === connection.targetPort
  )
  if (duplicate) return false

  // Check dataType compatibility when both sides declare concrete types.
  if (
    sourcePort.dataType &&
    targetPort.dataType &&
    sourcePort.dataType !== 'any' &&
    targetPort.dataType !== 'any' &&
    sourcePort.dataType !== targetPort.dataType
  ) {
    return false
  }

  // Enforce optional maxConnections caps.
  if (sourcePort.maxConnections !== undefined) {
    const outCount = edges.filter(
      (edge) => edge.source === connection.source && edge.sourcePort === connection.sourcePort
    ).length
    if (outCount >= sourcePort.maxConnections) return false
  }
  if (targetPort.maxConnections !== undefined) {
    const inCount = edges.filter(
      (edge) => edge.target === connection.target && edge.targetPort === connection.targetPort
    ).length
    if (inCount >= targetPort.maxConnections) return false
  }

  if (customCanConnect && !customCanConnect(connection, nodes, edges)) {
    return false
  }

  return true
}

export function createWorkflowController(
  options: WorkflowControllerOptions = {}
): WorkflowController {
  const maxHistory = Math.max(1, options.maxHistory ?? DEFAULT_MAX_HISTORY)
  const minZoom = options.minZoom ?? DEFAULT_MIN_ZOOM
  const maxZoom = options.maxZoom ?? DEFAULT_MAX_ZOOM
  const gridSize = options.gridSize ?? DEFAULT_GRID_SIZE
  const defaultSnap = options.snapToGrid ?? false
  const registry = options.registry

  let idCounter = 1
  let nodes: readonly WorkflowNode[] = (options.initialNodes ?? []).map(cloneNode)
  let edges: readonly WorkflowEdge[] = (options.initialEdges ?? []).map(cloneEdge)
  let selectedNodeIds: readonly string[] = []
  let selectedEdgeIds: readonly string[] = []
  let viewport: WorkflowViewport = {
    x: options.initialViewport?.x ?? DEFAULT_VIEWPORT.x,
    y: options.initialViewport?.y ?? DEFAULT_VIEWPORT.y,
    zoom: clamp(options.initialViewport?.zoom ?? DEFAULT_VIEWPORT.zoom, minZoom, maxZoom)
  }

  let past: GraphHistoryEntry[] = []
  let future: GraphHistoryEntry[] = []
  let transactionBaseline: GraphHistoryEntry | null = null

  const listeners = new Set<() => void>()

  let snapshot: WorkflowSnapshot = buildSnapshot()

  function buildSnapshot(): WorkflowSnapshot {
    return {
      nodes,
      edges,
      selectedNodeIds,
      selectedEdgeIds,
      viewport,
      canUndo: past.length > 0,
      canRedo: future.length > 0
    }
  }

  function emit(): void {
    snapshot = buildSnapshot()
    options.onChange?.(snapshot)
    for (const listener of listeners) {
      listener()
    }
  }

  function pushHistory(entry: GraphHistoryEntry): void {
    past = [...past.slice(-(maxHistory - 1)), entry]
    future = []
  }

  function captureEntry(): GraphHistoryEntry {
    return { nodes, edges }
  }

  function flushOpenTransaction(): void {
    if (transactionBaseline === null) return
    const baseline = transactionBaseline
    transactionBaseline = null
    if (baseline.nodes !== nodes || baseline.edges !== edges) {
      pushHistory(baseline)
    }
  }

  function generateNodeId(type: string): string {
    const safePrefix = type.replace(/[^a-zA-Z0-9_-]/g, '') || 'node'
    let candidate = `${safePrefix}-${idCounter}`
    while (nodes.some((n) => n.id === candidate)) {
      idCounter += 1
      candidate = `${safePrefix}-${idCounter}`
    }
    idCounter += 1
    return candidate
  }

  function generateEdgeId(conn: WorkflowConnection): string {
    const base = `edge-${conn.source}:${conn.sourcePort}->${conn.target}:${conn.targetPort}`
    if (!edges.some((e) => e.id === base)) {
      return base
    }
    let idx = 1
    while (edges.some((e) => e.id === `${base}-${idx}`)) {
      idx += 1
    }
    return `${base}-${idx}`
  }

  function resolveNodeFromInput(input: WorkflowAddNodeInput, snapOverride?: boolean): WorkflowNode {
    const def = registry?.get(input.type)
    const variant = input.variant ?? def?.variant ?? 'default'
    const shouldSnap = snapOverride ?? defaultSnap
    const position = shouldSnap ? snapPointToGrid(input.position, gridSize) : input.position
    const isNote = variant === 'note'
    const isContainer = variant === 'container'
    const inputs = isNote
      ? []
      : (input.inputs ?? def?.inputs ?? [{ id: 'in', side: 'left' as const }])
    const outputs = isNote
      ? []
      : (input.outputs ?? def?.outputs ?? [{ id: 'out', side: 'right' as const }])
    const outputsSchema = input.outputsSchema ?? def?.outputsSchema
    const scopedVariables = input.scopedVariables ?? def?.scopedVariables
    const validParentId =
      input.parentId && nodes.some((n) => n.id === input.parentId && n.variant === 'container')
        ? input.parentId
        : undefined
    return {
      id: input.id ?? generateNodeId(input.type),
      type: input.type,
      variant,
      parentId: validParentId,
      noteColor: input.noteColor ?? def?.noteColor ?? (isNote ? 'amber' : undefined),
      title: input.title ?? def?.label ?? (isNote ? 'Note' : input.type),
      subtitle: input.subtitle ?? def?.category,
      description: input.description,
      position: { x: position.x, y: position.y },
      width:
        input.width ?? def?.defaultWidth ?? (isContainer ? DEFAULT_CONTAINER_WIDTH : undefined),
      height:
        input.height ?? def?.defaultHeight ?? (isContainer ? DEFAULT_CONTAINER_HEIGHT : undefined),
      minWidth: input.minWidth ?? (isContainer ? 320 : undefined),
      minHeight: input.minHeight ?? (isContainer ? 200 : undefined),
      resizable: input.resizable ?? def?.resizable ?? (isNote || isContainer ? true : undefined),
      collapsible: input.collapsible ?? def?.collapsible ?? !isNote,
      collapsed: input.collapsed ?? false,
      locked: input.locked ?? false,
      tone: input.tone ?? def?.tone ?? 'neutral',
      accentColor: input.accentColor ?? def?.accentColor,
      icon: input.icon ?? def?.icon,
      status: input.status ?? 'idle',
      statusText: input.statusText,
      durationMs: input.durationMs,
      inputs: inputs.map((p) => ({ ...p })),
      outputs: outputs.map((p) => ({ ...p })),
      outputsSchema: outputsSchema?.map((s) => ({ ...s })),
      scopedVariables: scopedVariables?.map((s) => ({ ...s })),
      data: input.data !== undefined ? input.data : def?.createData ? def.createData() : {}
    }
  }

  function pruneSelection(): void {
    const nodeIdSet = new Set(nodes.map((n) => n.id))
    const edgeIdSet = new Set(edges.map((e) => e.id))
    selectedNodeIds = selectedNodeIds.filter((id) => nodeIdSet.has(id))
    selectedEdgeIds = selectedEdgeIds.filter((id) => edgeIdSet.has(id))
  }

  const controller: WorkflowController = {
    getSnapshot: () => snapshot,

    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    replaceGraph(nextNodes, nextEdges, replaceOptions) {
      const nodesSame = nextNodes === nodes
      const edgesSame = nextEdges === edges
      if (nodesSame && edgesSame) return
      flushOpenTransaction()
      if (replaceOptions?.recordHistory) {
        pushHistory(captureEntry())
      }
      if (!nodesSame) {
        nodes = nextNodes.map(cloneNode)
      }
      if (!edgesSame) {
        edges = nextEdges.map(cloneEdge)
      }
      pruneSelection()
      emit()
    },

    addNode(input) {
      if (!transactionBaseline) {
        pushHistory(captureEntry())
      }
      const node = resolveNodeFromInput(input)
      const nextList = [...nodes, node]
      nodes = node.parentId ? expandContainersForChildren(nextList, [node.id], true) : nextList
      selectedNodeIds = [node.id]
      selectedEdgeIds = []
      emit()
      return node
    },

    updateNode(id, patch) {
      const idx = nodes.findIndex((n) => n.id === id)
      if (idx === -1) return
      const current = nodes[idx]
      if (!current) return
      if (!transactionBaseline) {
        pushHistory(captureEntry())
      }
      const updated: WorkflowNode = {
        ...current,
        ...patch,
        position: patch.position ? { x: patch.position.x, y: patch.position.y } : current.position
      }
      nodes = [...nodes.slice(0, idx), updated, ...nodes.slice(idx + 1)]
      emit()
    },

    updateNodeData(id, updater) {
      const idx = nodes.findIndex((n) => n.id === id)
      if (idx === -1) return
      const current = nodes[idx]
      if (!current) return
      let nextData: unknown = updater
      if (typeof updater === 'function') {
        // Why: Generic updater callback signature matches current node data type at call site.
        const fn = updater as (prev: unknown) => unknown
        nextData = fn(current.data)
      }
      if (Object.is(nextData, current.data)) return
      if (!transactionBaseline) {
        pushHistory(captureEntry())
      }
      const updated: WorkflowNode = { ...current, data: nextData }
      nodes = [...nodes.slice(0, idx), updated, ...nodes.slice(idx + 1)]
      emit()
    },

    setNodeStatus(id, status, statusOptions) {
      const idx = nodes.findIndex((n) => n.id === id)
      if (idx === -1) return
      const current = nodes[idx]
      if (!current) return
      const nextStatusText =
        statusOptions && 'statusText' in statusOptions
          ? statusOptions.statusText
          : current.statusText
      const nextDuration =
        statusOptions && 'durationMs' in statusOptions
          ? statusOptions.durationMs
          : current.durationMs
      if (
        current.status === status &&
        current.statusText === nextStatusText &&
        current.durationMs === nextDuration
      ) {
        return
      }
      const updated: WorkflowNode = {
        ...current,
        status,
        statusText: nextStatusText,
        durationMs: nextDuration
      }
      nodes = [...nodes.slice(0, idx), updated, ...nodes.slice(idx + 1)]
      emit()
    },

    toggleNodeCollapse(id, collapsed) {
      const idx = nodes.findIndex((n) => n.id === id)
      if (idx === -1) return
      const current = nodes[idx]
      if (!current || current.collapsible === false) return
      const nextCollapsed = collapsed ?? !current.collapsed
      if (Boolean(current.collapsed) === nextCollapsed) return
      flushOpenTransaction()
      pushHistory(captureEntry())
      nodes = [
        ...nodes.slice(0, idx),
        { ...current, collapsed: nextCollapsed },
        ...nodes.slice(idx + 1)
      ]
      emit()
    },

    reparentNode(nodeId, parentId) {
      const idx = nodes.findIndex((n) => n.id === nodeId)
      if (idx === -1) return
      const current = nodes[idx]
      if (!current || current.locked) return
      const nextParentId = parentId ?? undefined
      if (current.parentId === nextParentId) return
      if (nextParentId !== undefined) {
        if (nextParentId === nodeId) return
        const targetParent = nodes.find((n) => n.id === nextParentId)
        if (!targetParent || targetParent.variant !== 'container') return
        const descendants = collectDescendantIds(nodes, [nodeId])
        if (descendants.has(nextParentId)) return
      }
      if (!transactionBaseline) {
        pushHistory(captureEntry())
      }
      const updated: WorkflowNode = { ...current, parentId: nextParentId }
      const nextList = [...nodes.slice(0, idx), updated, ...nodes.slice(idx + 1)]
      nodes = nextParentId ? expandContainersForChildren(nextList, [nodeId]) : nextList
      emit()
    },

    removeNodes(ids, removeOptions) {
      if (ids.length === 0) return
      const cascadeChildren = removeOptions?.cascadeChildren !== false
      const idSet = new Set(ids)
      const directRemovable = nodes.filter((n) => idSet.has(n.id) && !n.locked)
      if (directRemovable.length === 0) return
      const removeSet = new Set(directRemovable.map((n) => n.id))
      if (cascadeChildren) {
        const descendants = collectDescendantIds(nodes, Array.from(removeSet))
        for (const node of nodes) {
          if (descendants.has(node.id) && !node.locked) {
            removeSet.add(node.id)
          }
        }
      }
      if (!transactionBaseline) {
        pushHistory(captureEntry())
      }
      nodes = nodes
        .filter((n) => !removeSet.has(n.id))
        .map((n) => (n.parentId && removeSet.has(n.parentId) ? { ...n, parentId: undefined } : n))
      edges = edges.filter((e) => !removeSet.has(e.source) && !removeSet.has(e.target))
      pruneSelection()
      emit()
    },

    moveNodes(positions, moveOptions) {
      // Expand explicit positions so dragging a container moves all its unlocked descendants atomically.
      const effectivePositions: Record<string, WorkflowPoint> = { ...positions }
      const movedContainerIds = new Set<string>()
      for (const node of nodes) {
        const nextPos = positions[node.id]
        if (!nextPos || node.locked) continue
        if (node.variant !== 'container') continue
        const dx = nextPos.x - node.position.x
        const dy = nextPos.y - node.position.y
        if (dx === 0 && dy === 0) continue
        movedContainerIds.add(node.id)
        const descendants = collectDescendantIds(nodes, [node.id])
        for (const desc of nodes) {
          if (!descendants.has(desc.id) || desc.locked || effectivePositions[desc.id]) continue
          effectivePositions[desc.id] = {
            x: desc.position.x + dx,
            y: desc.position.y + dy
          }
        }
      }

      let changed = false
      const movedChildIds: string[] = []
      const movedNodes = nodes.map((node) => {
        const nextPos = effectivePositions[node.id]
        if (!nextPos || node.locked) return node
        if (nextPos.x === node.position.x && nextPos.y === node.position.y) return node
        changed = true
        if (node.parentId && !movedContainerIds.has(node.parentId)) {
          movedChildIds.push(node.id)
        }
        return {
          ...node,
          position: { x: nextPos.x, y: nextPos.y }
        }
      })
      if (!changed) return
      if (moveOptions?.recordHistory !== false && !transactionBaseline) {
        pushHistory(captureEntry())
      }
      nodes =
        movedChildIds.length > 0 && moveOptions?.expandContainers !== false
          ? expandContainersForChildren(movedNodes, movedChildIds)
          : movedNodes
      emit()
    },

    resizeNode(id, size, resizeOptions) {
      const idx = nodes.findIndex((n) => n.id === id)
      if (idx === -1) return
      const current = nodes[idx]
      if (!current || current.locked) return
      const minW = current.minWidth ?? (current.variant === 'container' ? 320 : 180)
      const minH = current.minHeight ?? (current.variant === 'container' ? 200 : 84)
      const nextWidth = Math.max(minW, Math.round(size.width))
      const nextHeight = Math.max(minH, Math.round(size.height))
      if (current.width === nextWidth && current.height === nextHeight) return
      if (resizeOptions?.recordHistory !== false && !transactionBaseline) {
        pushHistory(captureEntry())
      }
      const resizedList = [
        ...nodes.slice(0, idx),
        { ...current, width: nextWidth, height: nextHeight },
        ...nodes.slice(idx + 1)
      ]
      nodes = current.parentId ? expandContainersForChildren(resizedList, [id]) : resizedList
      emit()
    },

    connect(connection, extra) {
      if (!validateWorkflowConnection(connection, nodes, edges, options.canConnect)) {
        return null
      }
      if (!transactionBaseline) {
        pushHistory(captureEntry())
      }
      const edge: WorkflowEdge = {
        id: extra?.id ?? generateEdgeId(connection),
        source: connection.source,
        sourcePort: connection.sourcePort,
        target: connection.target,
        targetPort: connection.targetPort,
        label: extra?.label,
        animated: extra?.animated ?? false,
        status: 'idle',
        deletable: true
      }
      edges = [...edges, edge]
      emit()
      return edge
    },

    updateEdge(id, patch) {
      const idx = edges.findIndex((e) => e.id === id)
      if (idx === -1) return
      const current = edges[idx]
      if (!current) return
      const nextLabel = 'label' in patch ? patch.label : current.label
      const nextAnimated = 'animated' in patch ? patch.animated : current.animated
      const nextStatus = 'status' in patch ? patch.status : current.status
      const nextDeletable = 'deletable' in patch ? patch.deletable : current.deletable
      if (
        current.label === nextLabel &&
        current.animated === nextAnimated &&
        current.status === nextStatus &&
        current.deletable === nextDeletable
      ) {
        return
      }
      edges = [
        ...edges.slice(0, idx),
        {
          ...current,
          label: nextLabel,
          animated: nextAnimated,
          status: nextStatus,
          deletable: nextDeletable
        },
        ...edges.slice(idx + 1)
      ]
      emit()
    },

    removeEdges(ids) {
      if (ids.length === 0) return
      const idSet = new Set(ids)
      const nextEdges = edges.filter((e) => !idSet.has(e.id) || e.deletable === false)
      if (nextEdges.length === edges.length) return
      if (!transactionBaseline) {
        pushHistory(captureEntry())
      }
      edges = nextEdges
      pruneSelection()
      emit()
    },

    insertNodeOnEdge(edgeId, nodeInput, insertOptions) {
      const edge = edges.find((e) => e.id === edgeId)
      if (!edge) return null
      const sourceNode = nodes.find((n) => n.id === edge.source)
      const targetNode = nodes.find((n) => n.id === edge.target)
      if (!sourceNode || !targetNode) return null

      const measuredSizes = insertOptions?.measuredSizes
      const sourceRect = getNodeRect(sourceNode, measuredSizes)
      const targetRect = getNodeRect(targetNode, measuredSizes)
      const def = registry?.get(nodeInput.type)
      const newWidth = nodeInput.width ?? def?.defaultWidth ?? DEFAULT_NODE_WIDTH
      const newHeight = nodeInput.height ?? def?.defaultHeight ?? DEFAULT_NODE_HEIGHT

      const minGap = 56
      const availableGap = targetRect.x - (sourceRect.x + sourceRect.width)
      const shouldNudge =
        nodeInput.position === undefined &&
        targetRect.x >= sourceRect.x &&
        availableGap < newWidth + minGap * 2
      const shiftX = shouldNudge ? Math.round(newWidth + minGap * 2 - availableGap) : 0

      const computedY = Math.round(
        (sourceRect.y + sourceRect.height / 2 + targetRect.y + targetRect.height / 2) / 2 -
          newHeight / 2
      )
      const computedPos: WorkflowPoint = nodeInput.position ?? {
        x: shouldNudge
          ? Math.round(sourceRect.x + sourceRect.width + minGap)
          : Math.round((sourceRect.x + sourceRect.width + targetRect.x) / 2 - newWidth / 2),
        y: computedY
      }

      const inheritedParentId =
        nodeInput.parentId ??
        (sourceNode.parentId && sourceNode.parentId === targetNode.parentId
          ? sourceNode.parentId
          : undefined)

      const newNode = resolveNodeFromInput(
        {
          ...nodeInput,
          parentId: inheritedParentId,
          position: computedPos
        },
        insertOptions?.snapToGrid
      )

      const sourcePortDef = findPort(sourceNode.outputs, edge.sourcePort)
      const targetPortDef = findPort(targetNode.inputs, edge.targetPort)
      const firstIn = pickCompatiblePort(newNode.inputs, sourcePortDef?.dataType)?.id
      const firstOut = pickCompatiblePort(newNode.outputs, targetPortDef?.dataType)?.id
      if (!firstIn || !firstOut) {
        return null
      }

      const leftConn: WorkflowConnection = {
        source: edge.source,
        sourcePort: edge.sourcePort,
        target: newNode.id,
        targetPort: firstIn
      }
      const rightConn: WorkflowConnection = {
        source: newNode.id,
        sourcePort: firstOut,
        target: edge.target,
        targetPort: edge.targetPort
      }
      const remainingEdges = edges.filter((e) => e.id !== edgeId)
      const previewNodes = [...nodes, newNode]
      if (
        !validateWorkflowConnection(leftConn, previewNodes, remainingEdges, options.canConnect) ||
        !validateWorkflowConnection(
          rightConn,
          previewNodes,
          [...remainingEdges, { id: '__preview__', ...leftConn }],
          options.canConnect
        )
      ) {
        return null
      }

      flushOpenTransaction()
      pushHistory(captureEntry())

      let baseNodes = nodes
      if (shiftX > 0) {
        const upstreamOfSource = new Set<string>([edge.source])
        const upQueue: string[] = [edge.source]
        while (upQueue.length > 0) {
          const curr = upQueue.shift()
          if (!curr) continue
          for (const e of edges) {
            if (e.target === curr && !upstreamOfSource.has(e.source)) {
              upstreamOfSource.add(e.source)
              upQueue.push(e.source)
            }
          }
        }

        const shiftIds = new Set<string>()
        const downQueue: string[] = [edge.target]
        const visitedDown = new Set<string>([edge.target])
        while (downQueue.length > 0) {
          const curr = downQueue.shift()
          if (!curr) continue
          if (!upstreamOfSource.has(curr)) {
            shiftIds.add(curr)
          }
          for (const e of edges) {
            if (e.source === curr && !visitedDown.has(e.target)) {
              visitedDown.add(e.target)
              downQueue.push(e.target)
            }
          }
        }

        const bandTop = Math.min(sourceRect.y, targetRect.y, computedPos.y) - 48
        const bandBottom =
          Math.max(
            sourceRect.y + sourceRect.height,
            targetRect.y + targetRect.height,
            computedPos.y + newHeight
          ) + 48
        for (const candidate of nodes) {
          if (upstreamOfSource.has(candidate.id) || candidate.locked) continue
          if (candidate.position.x < targetRect.x - 16) continue
          const rect = getNodeRect(candidate, measuredSizes)
          if (rect.y + rect.height >= bandTop && rect.y <= bandBottom) {
            shiftIds.add(candidate.id)
          }
        }

        baseNodes = nodes.map((node) =>
          shiftIds.has(node.id) && !node.locked
            ? {
                ...node,
                position: { x: node.position.x + shiftX, y: node.position.y }
              }
            : node
        )
      }

      const rawNextNodes = [...baseNodes, newNode]
      const nextNodes = newNode.parentId
        ? expandContainersForChildren(rawNextNodes, [newNode.id, edge.target])
        : rawNextNodes
      const leftEdge: WorkflowEdge = {
        id: generateEdgeId(leftConn),
        ...leftConn,
        label: edge.label,
        animated: edge.animated,
        status: 'idle',
        deletable: true
      }
      const rightEdge: WorkflowEdge = {
        id: generateEdgeId(rightConn),
        ...rightConn,
        animated: edge.animated,
        status: 'idle',
        deletable: true
      }

      nodes = nextNodes
      edges = [...remainingEdges, leftEdge, rightEdge]
      selectedNodeIds = [newNode.id]
      selectedEdgeIds = []
      emit()
      return newNode
    },

    appendConnectedNode(sourceNodeId, sourcePortId, nodeInput, appendOptions) {
      const sourceNode = nodes.find((n) => n.id === sourceNodeId)
      if (!sourceNode || sourceNode.variant === 'note') return null
      const sourcePortDef = findPort(sourceNode.outputs, sourcePortId)
      if (!sourcePortDef) return null

      const measuredSizes = appendOptions?.measuredSizes
      const sourceRect = getNodeRect(sourceNode, measuredSizes)
      const def = registry?.get(nodeInput.type)
      const newWidth = nodeInput.width ?? def?.defaultWidth ?? DEFAULT_NODE_WIDTH
      const newHeight = nodeInput.height ?? def?.defaultHeight ?? DEFAULT_NODE_HEIGHT

      // Count outgoing connections on the same side so sibling branch handles (IF/ELSE, Classifier) stagger cleanly.
      const side = sourcePortDef.side ?? 'right'
      const existingOutCount = edges.filter((e) => {
        if (e.source !== sourceNodeId) return false
        const portSide = findPort(sourceNode.outputs, e.sourcePort)?.side ?? 'right'
        return portSide === side
      }).length
      const horizontalGap = 88
      const verticalGap = 76
      const verticalStep = Math.max(newHeight + 32, 152)
      const horizontalStep = Math.max(newWidth + 32, 260)
      const computedPos: WorkflowPoint =
        nodeInput.position ??
        (side === 'bottom'
          ? {
              x: Math.round(sourceRect.x + existingOutCount * horizontalStep),
              y: Math.round(sourceRect.y + sourceRect.height + verticalGap)
            }
          : side === 'top'
            ? {
                x: Math.round(sourceRect.x + existingOutCount * horizontalStep),
                y: Math.round(sourceRect.y - newHeight - verticalGap)
              }
            : side === 'left'
              ? {
                  x: Math.round(sourceRect.x - newWidth - horizontalGap),
                  y: Math.round(sourceRect.y + existingOutCount * verticalStep)
                }
              : {
                  x: Math.round(sourceRect.x + sourceRect.width + horizontalGap),
                  y: Math.round(sourceRect.y + existingOutCount * verticalStep)
                })

      const newNode = resolveNodeFromInput(
        {
          ...nodeInput,
          parentId: nodeInput.parentId ?? sourceNode.parentId,
          position: computedPos
        },
        appendOptions?.snapToGrid
      )

      const targetPort = pickCompatiblePort(newNode.inputs, sourcePortDef.dataType)
      if (!targetPort) {
        return null
      }

      const conn: WorkflowConnection = {
        source: sourceNodeId,
        sourcePort: sourcePortId,
        target: newNode.id,
        targetPort: targetPort.id
      }
      const rawNextNodes = [...nodes, newNode]
      if (!validateWorkflowConnection(conn, rawNextNodes, edges, options.canConnect)) {
        return null
      }

      flushOpenTransaction()
      pushHistory(captureEntry())
      const newEdge: WorkflowEdge = {
        id: generateEdgeId(conn),
        ...conn,
        status: 'idle',
        deletable: true
      }
      nodes = newNode.parentId
        ? expandContainersForChildren(rawNextNodes, [newNode.id])
        : rawNextNodes
      edges = [...edges, newEdge]
      selectedNodeIds = [newNode.id]
      selectedEdgeIds = []
      emit()
      return newNode
    },

    prependConnectedNode(targetNodeId, targetPortId, nodeInput, prependOptions) {
      const targetNode = nodes.find((n) => n.id === targetNodeId)
      if (!targetNode || targetNode.variant === 'note') return null
      const targetPortDef = findPort(targetNode.inputs, targetPortId)
      if (!targetPortDef) return null

      const measuredSizes = prependOptions?.measuredSizes
      const targetRect = getNodeRect(targetNode, measuredSizes)
      const def = registry?.get(nodeInput.type)
      const newWidth = nodeInput.width ?? def?.defaultWidth ?? DEFAULT_NODE_WIDTH
      const newHeight = nodeInput.height ?? def?.defaultHeight ?? DEFAULT_NODE_HEIGHT

      const side = targetPortDef.side ?? 'left'
      const existingInCount = edges.filter((e) => {
        if (e.target !== targetNodeId) return false
        const portSide = findPort(targetNode.inputs, e.targetPort)?.side ?? 'left'
        return portSide === side
      }).length
      const horizontalGap = 88
      const verticalGap = 76
      const verticalStep = Math.max(newHeight + 32, 152)
      const horizontalStep = Math.max(newWidth + 32, 260)
      const computedPos: WorkflowPoint =
        nodeInput.position ??
        (side === 'top'
          ? {
              x: Math.round(targetRect.x + existingInCount * horizontalStep),
              y: Math.round(targetRect.y - newHeight - verticalGap)
            }
          : side === 'bottom'
            ? {
                x: Math.round(targetRect.x + existingInCount * horizontalStep),
                y: Math.round(targetRect.y + targetRect.height + verticalGap)
              }
            : side === 'right'
              ? {
                  x: Math.round(targetRect.x + targetRect.width + horizontalGap),
                  y: Math.round(targetRect.y + existingInCount * verticalStep)
                }
              : {
                  x: Math.round(targetRect.x - newWidth - horizontalGap),
                  y: Math.round(targetRect.y + existingInCount * verticalStep)
                })

      const newNode = resolveNodeFromInput(
        {
          ...nodeInput,
          parentId: nodeInput.parentId ?? targetNode.parentId,
          position: computedPos
        },
        prependOptions?.snapToGrid
      )

      const sourcePort = pickCompatiblePort(newNode.outputs, targetPortDef.dataType)
      if (!sourcePort) {
        return null
      }

      const conn: WorkflowConnection = {
        source: newNode.id,
        sourcePort: sourcePort.id,
        target: targetNodeId,
        targetPort: targetPortId
      }
      const rawNextNodes = [...nodes, newNode]
      if (!validateWorkflowConnection(conn, rawNextNodes, edges, options.canConnect)) {
        return null
      }

      flushOpenTransaction()
      pushHistory(captureEntry())
      const newEdge: WorkflowEdge = {
        id: generateEdgeId(conn),
        ...conn,
        status: 'idle',
        deletable: true
      }
      nodes = newNode.parentId
        ? expandContainersForChildren(rawNextNodes, [newNode.id])
        : rawNextNodes
      edges = [...edges, newEdge]
      selectedNodeIds = [newNode.id]
      selectedEdgeIds = []
      emit()
      return newNode
    },

    changeNodeType(nodeId, nodeInput) {
      const idx = nodes.findIndex((n) => n.id === nodeId)
      if (idx === -1) return null
      const current = nodes[idx]
      if (!current || current.locked || current.variant === 'note') return null

      const replaced = resolveNodeFromInput(
        {
          ...nodeInput,
          id: current.id,
          parentId: nodeInput.parentId ?? current.parentId,
          position: current.position,
          description: nodeInput.description ?? current.description
        },
        false
      )

      const nextNodes = [...nodes.slice(0, idx), replaced, ...nodes.slice(idx + 1)]
      const remappedEdges: WorkflowEdge[] = []
      for (const edge of edges) {
        let nextSourcePort = edge.sourcePort
        let nextTargetPort = edge.targetPort
        let keep = true

        if (edge.source === nodeId) {
          const targetNode = nextNodes.find((n) => n.id === edge.target)
          const targetPortDef = targetNode
            ? findPort(targetNode.inputs, edge.targetPort)
            : undefined
          const existingPort = findPort(replaced.outputs, edge.sourcePort)
          const compatiblePort =
            existingPort ?? pickCompatiblePort(replaced.outputs, targetPortDef?.dataType)
          if (!compatiblePort) {
            keep = false
          } else {
            nextSourcePort = compatiblePort.id
          }
        }
        if (keep && edge.target === nodeId) {
          const sourceNode = nextNodes.find((n) => n.id === edge.source)
          const sourcePortDef = sourceNode
            ? findPort(sourceNode.outputs, edge.sourcePort)
            : undefined
          const existingPort = findPort(replaced.inputs, edge.targetPort)
          const compatiblePort =
            existingPort ?? pickCompatiblePort(replaced.inputs, sourcePortDef?.dataType)
          if (!compatiblePort) {
            keep = false
          } else {
            nextTargetPort = compatiblePort.id
          }
        }
        if (!keep) continue
        const candidateConn: WorkflowConnection = {
          source: edge.source,
          sourcePort: nextSourcePort,
          target: edge.target,
          targetPort: nextTargetPort
        }
        if (
          !validateWorkflowConnection(candidateConn, nextNodes, remappedEdges, options.canConnect)
        ) {
          continue
        }
        remappedEdges.push({
          ...edge,
          sourcePort: nextSourcePort,
          targetPort: nextTargetPort
        })
      }

      flushOpenTransaction()
      pushHistory(captureEntry())
      nodes = nextNodes
      edges = remappedEdges
      selectedNodeIds = [replaced.id]
      selectedEdgeIds = []
      emit()
      return replaced
    },

    duplicateSelection(offset = { x: 36, y: 36 }) {
      if (selectedNodeIds.length === 0) return []
      const selectedSet = new Set(selectedNodeIds)
      const expandedSet = new Set(selectedSet)
      for (const descId of collectDescendantIds(nodes, Array.from(selectedSet))) {
        expandedSet.add(descId)
      }
      const sourceNodes = nodes.filter((n) => expandedSet.has(n.id))
      if (sourceNodes.length === 0) return []

      flushOpenTransaction()
      pushHistory(captureEntry())
      const idMap = new Map<string, string>()
      for (const orig of sourceNodes) {
        idMap.set(orig.id, generateNodeId(orig.type))
      }

      const createdNodes: WorkflowNode[] = []
      const createdWithParentIds: string[] = []
      for (const orig of sourceNodes) {
        const newId = idMap.get(orig.id) ?? generateNodeId(orig.type)
        const nextParentId = orig.parentId ? (idMap.get(orig.parentId) ?? orig.parentId) : undefined
        if (nextParentId) createdWithParentIds.push(newId)
        createdNodes.push({
          ...cloneNode(orig),
          id: newId,
          parentId: nextParentId,
          locked: false,
          position: {
            x: orig.position.x + offset.x,
            y: orig.position.y + offset.y
          }
        })
      }

      const createdEdges: WorkflowEdge[] = []
      for (const edge of edges) {
        const mappedSource = idMap.get(edge.source)
        const mappedTarget = idMap.get(edge.target)
        if (mappedSource && mappedTarget) {
          const conn: WorkflowConnection = {
            source: mappedSource,
            sourcePort: edge.sourcePort,
            target: mappedTarget,
            targetPort: edge.targetPort
          }
          createdEdges.push({
            ...cloneEdge(edge),
            id: generateEdgeId(conn),
            source: mappedSource,
            target: mappedTarget
          })
        }
      }

      const combinedNodes = [...nodes, ...createdNodes]
      nodes =
        createdWithParentIds.length > 0
          ? expandContainersForChildren(combinedNodes, createdWithParentIds)
          : combinedNodes
      edges = [...edges, ...createdEdges]
      selectedNodeIds = createdNodes.map((n) => n.id)
      selectedEdgeIds = []
      emit()
      return createdNodes
    },

    deleteSelection() {
      const nodeIds = selectedNodeIds
      const edgeIds = selectedEdgeIds
      if (nodeIds.length === 0 && edgeIds.length === 0) return

      const nodeRemoveSet = new Set(
        nodes.filter((n) => nodeIds.includes(n.id) && !n.locked).map((n) => n.id)
      )
      for (const descId of collectDescendantIds(nodes, Array.from(nodeRemoveSet))) {
        const descNode = nodes.find((n) => n.id === descId)
        if (descNode && !descNode.locked) {
          nodeRemoveSet.add(descId)
        }
      }
      const edgeRemoveSet = new Set(edgeIds)
      const nextNodes = nodes
        .filter((n) => !nodeRemoveSet.has(n.id))
        .map((n) =>
          n.parentId && nodeRemoveSet.has(n.parentId) ? { ...n, parentId: undefined } : n
        )
      const nextEdges = edges.filter(
        (e) =>
          !nodeRemoveSet.has(e.source) &&
          !nodeRemoveSet.has(e.target) &&
          (!edgeRemoveSet.has(e.id) || e.deletable === false)
      )

      if (nextNodes.length === nodes.length && nextEdges.length === edges.length) {
        return
      }
      flushOpenTransaction()
      pushHistory(captureEntry())
      nodes = nextNodes
      edges = nextEdges
      pruneSelection()
      emit()
    },

    selectNodes(ids, mode = 'replace') {
      const validIds = ids.filter((id) => nodes.some((n) => n.id === id))
      let nextNodesSel: string[]
      if (mode === 'replace') {
        nextNodesSel = uniqueStrings(validIds)
      } else if (mode === 'add') {
        nextNodesSel = uniqueStrings([...selectedNodeIds, ...validIds])
      } else {
        const set = new Set(selectedNodeIds)
        for (const id of validIds) {
          if (set.has(id)) {
            set.delete(id)
          } else {
            set.add(id)
          }
        }
        nextNodesSel = Array.from(set)
      }
      const nextEdgesSel = mode === 'replace' ? [] : selectedEdgeIds
      if (
        arraysEqual(nextNodesSel, selectedNodeIds) &&
        arraysEqual(nextEdgesSel, selectedEdgeIds)
      ) {
        return
      }
      selectedNodeIds = nextNodesSel
      selectedEdgeIds = nextEdgesSel
      emit()
    },

    selectEdges(ids, mode = 'replace') {
      const validIds = ids.filter((id) => edges.some((e) => e.id === id))
      let nextEdgesSel: string[]
      if (mode === 'replace') {
        nextEdgesSel = uniqueStrings(validIds)
      } else if (mode === 'add') {
        nextEdgesSel = uniqueStrings([...selectedEdgeIds, ...validIds])
      } else {
        const set = new Set(selectedEdgeIds)
        for (const id of validIds) {
          if (set.has(id)) {
            set.delete(id)
          } else {
            set.add(id)
          }
        }
        nextEdgesSel = Array.from(set)
      }
      const nextNodesSel = mode === 'replace' ? [] : selectedNodeIds
      if (
        arraysEqual(nextNodesSel, selectedNodeIds) &&
        arraysEqual(nextEdgesSel, selectedEdgeIds)
      ) {
        return
      }
      selectedNodeIds = nextNodesSel
      selectedEdgeIds = nextEdgesSel
      emit()
    },

    selectAll() {
      const nextNodesSel = nodes.map((n) => n.id)
      const nextEdgesSel = edges.map((e) => e.id)
      if (
        arraysEqual(nextNodesSel, selectedNodeIds) &&
        arraysEqual(nextEdgesSel, selectedEdgeIds)
      ) {
        return
      }
      selectedNodeIds = nextNodesSel
      selectedEdgeIds = nextEdgesSel
      emit()
    },

    clearSelection() {
      if (selectedNodeIds.length === 0 && selectedEdgeIds.length === 0) return
      selectedNodeIds = []
      selectedEdgeIds = []
      emit()
    },

    setViewport(next) {
      const clampedZoom = Math.round(clamp(next.zoom, minZoom, maxZoom) * 1000) / 1000
      if (viewport.x === next.x && viewport.y === next.y && viewport.zoom === clampedZoom) {
        return
      }
      viewport = { x: next.x, y: next.y, zoom: clampedZoom }
      emit()
    },

    panBy(deltaX, deltaY) {
      if (deltaX === 0 && deltaY === 0) return
      viewport = { ...viewport, x: viewport.x + deltaX, y: viewport.y + deltaY }
      emit()
    },

    zoomTo(nextZoom, anchor) {
      const targetAnchor = anchor ?? { x: 0, y: 0 }
      const nextViewport = zoomViewportAtPoint(viewport, nextZoom, targetAnchor, minZoom, maxZoom)
      if (
        nextViewport.x === viewport.x &&
        nextViewport.y === viewport.y &&
        nextViewport.zoom === viewport.zoom
      ) {
        return
      }
      viewport = nextViewport
      emit()
    },

    fitView(containerSize: WorkflowSize, fitOptions?: WorkflowFitViewOptions) {
      if (containerSize.width <= 0 || containerSize.height <= 0) return
      const hiddenDescendants = collectCollapsedContainerDescendants(nodes)
      const targetNodes =
        fitOptions?.nodeIds && fitOptions.nodeIds.length > 0
          ? nodes.filter((n) => fitOptions.nodeIds?.includes(n.id))
          : nodes.filter((n) => !hiddenDescendants.has(n.id))
      const bounds = getNodesBoundingRect(targetNodes, fitOptions?.measuredSizes)
      if (!bounds) {
        viewport = { x: 0, y: 0, zoom: 1 }
        emit()
        return
      }
      viewport = computeFitViewport(bounds, containerSize, {
        padding: fitOptions?.padding ?? 60,
        viewportPadding: fitOptions?.viewportPadding,
        minZoom: fitOptions?.minZoom ?? minZoom,
        maxZoom: fitOptions?.maxZoom ?? Math.min(maxZoom, 1.15)
      })
      emit()
    },

    focusNode(
      id: string,
      sizeOrOptions:
        | WorkflowSize
        | (WorkflowFocusNodeOptions & { readonly containerSize: WorkflowSize }),
      zoomOrOptions?: number | WorkflowFocusNodeOptions
    ) {
      const node = nodes.find((n) => n.id === id)
      const containerSize: WorkflowSize =
        'containerSize' in sizeOrOptions ? sizeOrOptions.containerSize : sizeOrOptions
      const focusOptions: WorkflowFocusNodeOptions | undefined =
        'containerSize' in sizeOrOptions
          ? sizeOrOptions
          : typeof zoomOrOptions === 'object'
            ? zoomOrOptions
            : undefined
      const targetZoom = typeof zoomOrOptions === 'number' ? zoomOrOptions : focusOptions?.zoom
      if (!node || containerSize.width <= 0 || containerSize.height <= 0) return
      const rect = getNodeRect(node, focusOptions?.measuredSizes)
      const zoom = clamp(targetZoom ?? viewport.zoom, minZoom, maxZoom)
      const safe = resolveViewportSafeArea(containerSize, focusOptions?.viewportPadding)
      viewport = {
        x: safe.x + safe.width / 2 - (rect.x + rect.width / 2) * zoom,
        y: safe.y + safe.height / 2 - (rect.y + rect.height / 2) * zoom,
        zoom
      }
      selectedNodeIds = [id]
      selectedEdgeIds = []
      emit()
    },

    autoLayout(layoutOptions?: WorkflowLayoutOptions) {
      if (nodes.length === 0) return
      const layoutableNodes = nodes.filter((node) => node.variant !== 'note')
      if (layoutableNodes.length === 0) return
      const { positions, sizes } = computeAutoLayout(layoutableNodes, edges, layoutOptions)
      let changed = false
      const nextNodes = nodes.map((node) => {
        if (node.locked || node.variant === 'note') return node
        const nextPos = positions[node.id]
        const nextSize = sizes[node.id]
        const posChanged =
          Boolean(nextPos) && (nextPos?.x !== node.position.x || nextPos?.y !== node.position.y)
        const sizeChanged =
          Boolean(nextSize) && (nextSize?.width !== node.width || nextSize?.height !== node.height)
        if (!posChanged && !sizeChanged) return node
        changed = true
        return {
          ...node,
          position: nextPos ?? node.position,
          width: nextSize ? nextSize.width : node.width,
          height: nextSize ? nextSize.height : node.height
        }
      })
      if (!changed) return
      flushOpenTransaction()
      pushHistory(captureEntry())
      nodes = nextNodes
      emit()
    },

    beginTransaction() {
      if (transactionBaseline !== null) return
      transactionBaseline = captureEntry()
    },

    commitTransaction() {
      if (transactionBaseline === null) return
      const baseline = transactionBaseline
      transactionBaseline = null
      if (baseline.nodes !== nodes || baseline.edges !== edges) {
        pushHistory(baseline)
        emit()
      }
    },

    cancelTransaction() {
      if (transactionBaseline === null) return
      const baseline = transactionBaseline
      transactionBaseline = null
      if (baseline.nodes !== nodes || baseline.edges !== edges) {
        nodes = baseline.nodes
        edges = baseline.edges
        pruneSelection()
        emit()
      }
    },

    undo() {
      if (past.length === 0) return false
      const previous = past[past.length - 1]
      if (!previous) return false
      future = [captureEntry(), ...future.slice(0, maxHistory - 1)]
      past = past.slice(0, -1)
      nodes = previous.nodes
      edges = previous.edges
      pruneSelection()
      emit()
      return true
    },

    redo() {
      if (future.length === 0) return false
      const next = future[0]
      if (!next) return false
      past = [...past.slice(-(maxHistory - 1)), captureEntry()]
      future = future.slice(1)
      nodes = next.nodes
      edges = next.edges
      pruneSelection()
      emit()
      return true
    },

    serialize(): WorkflowSerializedState {
      const serializedNodes: WorkflowSerializedNode[] = nodes.map((node) => ({
        id: node.id,
        type: node.type,
        variant: node.variant,
        parentId: node.parentId,
        noteColor: node.noteColor,
        title: node.title,
        subtitle: node.subtitle,
        description: node.description,
        position: { x: node.position.x, y: node.position.y },
        width: node.width,
        height: node.height,
        collapsed: node.collapsed,
        locked: node.locked,
        tone: node.tone,
        accentColor: node.accentColor,
        status: node.status,
        statusText: node.statusText,
        durationMs: node.durationMs,
        inputs: node.inputs?.map((p) => ({ ...p })),
        outputs: node.outputs?.map((p) => ({ ...p })),
        outputsSchema: node.outputsSchema?.map((s) => ({ ...s })),
        scopedVariables: node.scopedVariables?.map((s) => ({ ...s })),
        data: node.data
      }))
      return {
        version: 1,
        nodes: serializedNodes,
        edges: edges.map(cloneEdge),
        viewport: { ...viewport }
      }
    },

    deserialize(state: WorkflowSerializedState) {
      if (
        !state ||
        typeof state !== 'object' ||
        state.version !== 1 ||
        !Array.isArray(state.nodes) ||
        !Array.isArray(state.edges)
      ) {
        throw new Error('Invalid WorkflowSerializedState payload (expected version 1).')
      }
      const seenNodeIds = new Set<string>()
      const rawNextNodes: WorkflowNode[] = state.nodes.map((item, idx) => {
        if (
          !item ||
          typeof item !== 'object' ||
          typeof item.id !== 'string' ||
          item.id.trim().length === 0 ||
          typeof item.type !== 'string' ||
          item.type.trim().length === 0 ||
          typeof item.title !== 'string' ||
          !item.position ||
          typeof item.position !== 'object' ||
          !Number.isFinite(item.position.x) ||
          !Number.isFinite(item.position.y)
        ) {
          throw new Error(`Invalid serialized canvas node at index ${idx}.`)
        }
        if (seenNodeIds.has(item.id)) {
          throw new Error(`Duplicate serialized canvas node id "${item.id}".`)
        }
        seenNodeIds.add(item.id)
        const def = registry?.get(item.type)
        const variant = item.variant ?? def?.variant ?? 'default'
        const isNote = variant === 'note'
        const isContainer = variant === 'container'
        return {
          id: item.id,
          type: item.type,
          variant,
          parentId: typeof item.parentId === 'string' && item.parentId ? item.parentId : undefined,
          noteColor: item.noteColor ?? def?.noteColor ?? (isNote ? 'amber' : undefined),
          title: item.title,
          subtitle: item.subtitle ?? def?.category,
          description: item.description,
          position: { x: item.position.x, y: item.position.y },
          width:
            item.width ?? def?.defaultWidth ?? (isContainer ? DEFAULT_CONTAINER_WIDTH : undefined),
          height:
            item.height ??
            def?.defaultHeight ??
            (isContainer ? DEFAULT_CONTAINER_HEIGHT : undefined),
          minWidth: isContainer ? 320 : undefined,
          minHeight: isContainer ? 200 : undefined,
          resizable: def?.resizable ?? (isNote || isContainer ? true : undefined),
          collapsible: def?.collapsible ?? !isNote,
          collapsed: item.collapsed ?? false,
          locked: item.locked ?? false,
          tone: item.tone ?? def?.tone ?? 'neutral',
          accentColor: item.accentColor ?? def?.accentColor,
          icon: def?.icon,
          status: item.status ?? 'idle',
          statusText: item.statusText,
          durationMs: item.durationMs,
          inputs: isNote
            ? []
            : (item.inputs ?? def?.inputs)?.map((p: WorkflowPortDefinition) => ({ ...p })),
          outputs: isNote
            ? []
            : (item.outputs ?? def?.outputs)?.map((p: WorkflowPortDefinition) => ({ ...p })),
          outputsSchema: (item.outputsSchema ?? def?.outputsSchema)?.map(
            (s: WorkflowNodeOutputSchema) => ({ ...s })
          ),
          scopedVariables: (item.scopedVariables ?? def?.scopedVariables)?.map(
            (s: WorkflowNodeOutputSchema) => ({ ...s })
          ),
          data: item.data
        }
      })

      // Sanitize parentId references so deserialized graphs never have dangling or cyclic parents.
      const deserializedMap = new Map<string, WorkflowNode>()
      for (const n of rawNextNodes) deserializedMap.set(n.id, n)
      const nextNodes: WorkflowNode[] = rawNextNodes.map((n) => {
        if (!n.parentId) return n
        const parent = deserializedMap.get(n.parentId)
        if (!parent || parent.variant !== 'container' || parent.id === n.id) {
          return { ...n, parentId: undefined }
        }
        const seen = new Set<string>([n.id])
        let cursor: string | undefined = n.parentId
        while (cursor) {
          if (seen.has(cursor)) {
            return { ...n, parentId: undefined }
          }
          seen.add(cursor)
          cursor = deserializedMap.get(cursor)?.parentId
        }
        return n
      })

      const nextEdges: WorkflowEdge[] = []
      for (let i = 0; i < state.edges.length; i += 1) {
        const edge = state.edges[i]
        if (
          !edge ||
          typeof edge !== 'object' ||
          typeof edge.id !== 'string' ||
          edge.id.trim().length === 0 ||
          typeof edge.source !== 'string' ||
          typeof edge.sourcePort !== 'string' ||
          typeof edge.target !== 'string' ||
          typeof edge.targetPort !== 'string'
        ) {
          throw new Error(`Invalid serialized canvas edge at index ${i}.`)
        }
        if (seenNodeIds.has(edge.source) && seenNodeIds.has(edge.target)) {
          nextEdges.push(cloneEdge(edge))
        }
      }

      const rawViewport = state.viewport
      const nextViewport: WorkflowViewport = {
        x: rawViewport && Number.isFinite(rawViewport.x) ? rawViewport.x : 0,
        y: rawViewport && Number.isFinite(rawViewport.y) ? rawViewport.y : 0,
        zoom: clamp(
          rawViewport && Number.isFinite(rawViewport.zoom) ? rawViewport.zoom : 1,
          minZoom,
          maxZoom
        )
      }

      // Atomic commit only after full validation succeeds.
      nodes = nextNodes
      edges = nextEdges
      viewport = nextViewport
      selectedNodeIds = []
      selectedEdgeIds = []
      past = []
      future = []
      transactionBaseline = null
      emit()
    }
  }

  return controller
}

function collectDescendantIds(
  nodes: readonly WorkflowNode[],
  rootIds: readonly string[]
): ReadonlySet<string> {
  const childrenByParent = new Map<string, string[]>()
  for (const node of nodes) {
    if (!node.parentId) continue
    const list = childrenByParent.get(node.parentId) ?? []
    list.push(node.id)
    childrenByParent.set(node.parentId, list)
  }
  const visited = new Set<string>(rootIds)
  const descendants = new Set<string>()
  const queue: string[] = [...rootIds]
  while (queue.length > 0) {
    const curr = queue.shift()
    if (!curr) continue
    for (const childId of childrenByParent.get(curr) ?? []) {
      if (visited.has(childId)) continue
      visited.add(childId)
      descendants.add(childId)
      queue.push(childId)
    }
  }
  return descendants
}

function collectCollapsedContainerDescendants(nodes: readonly WorkflowNode[]): ReadonlySet<string> {
  const collapsedIds = nodes
    .filter((n) => n.variant === 'container' && Boolean(n.collapsed))
    .map((n) => n.id)
  if (collapsedIds.length === 0) return new Set()
  return collectDescendantIds(nodes, collapsedIds)
}

function expandContainersForChildren(
  nodes: readonly WorkflowNode[],
  childIds: readonly string[],
  nudgeRightSiblings = false
): readonly WorkflowNode[] {
  const mutable = [...nodes]
  const indexById = new Map<string, number>()
  mutable.forEach((n, idx) => indexById.set(n.id, idx))

  const queue: string[] = [...childIds]
  const visitedPairs = new Set<string>()

  while (queue.length > 0) {
    const childId = queue.shift()
    if (!childId) continue
    const childIdx = indexById.get(childId)
    if (childIdx === undefined) continue
    const child = mutable[childIdx]
    if (!child?.parentId) continue

    const pairKey = `${child.id}->${child.parentId}`
    if (visitedPairs.has(pairKey)) continue
    visitedPairs.add(pairKey)

    const parentIdx = indexById.get(child.parentId)
    if (parentIdx === undefined) continue
    const parent = mutable[parentIdx]
    if (!parent || parent.variant !== 'container' || parent.locked) continue

    const childRect = getNodeRect(child)
    const parentRect = getNodeRect(parent)
    const prevRight = parentRect.x + parentRect.width

    const requiredLeft = childRect.x - CONTAINER_PADDING
    const requiredTop = childRect.y - CONTAINER_HEADER_HEIGHT - CONTAINER_PADDING
    const requiredRight = childRect.x + childRect.width + CONTAINER_PADDING
    const requiredBottom = childRect.y + childRect.height + CONTAINER_PADDING

    const nextX = Math.min(parentRect.x, requiredLeft)
    const nextY = Math.min(parentRect.y, requiredTop)
    const nextRight = Math.max(prevRight, requiredRight)
    const nextBottom = Math.max(parentRect.y + parentRect.height, requiredBottom)
    const nextWidth = Math.round(nextRight - nextX)
    const nextHeight = Math.round(nextBottom - nextY)

    if (
      nextX !== parentRect.x ||
      nextY !== parentRect.y ||
      nextWidth !== parentRect.width ||
      nextHeight !== parentRect.height
    ) {
      mutable[parentIdx] = {
        ...parent,
        position: { x: Math.round(nextX), y: Math.round(nextY) },
        width: nextWidth,
        height: nextHeight
      }

      // When adding children expands a container rightward into adjacent downstream nodes,
      // glide unlocked sibling nodes (and their descendants) rightward to preserve clean forward edges.
      if (nudgeRightSiblings && nextRight > prevRight) {
        const descendants = collectDescendantIds(mutable, [parent.id])
        const ancestors = new Set<string>([parent.id])
        let ancCursor = parent.parentId
        while (ancCursor && !ancestors.has(ancCursor)) {
          ancestors.add(ancCursor)
          const ancIdx = indexById.get(ancCursor)
          ancCursor = ancIdx !== undefined ? mutable[ancIdx]?.parentId : undefined
        }

        const rightSiblingIds: string[] = []
        let minRightSiblingX = Number.POSITIVE_INFINITY
        for (const candidate of mutable) {
          if (
            candidate.locked ||
            descendants.has(candidate.id) ||
            ancestors.has(candidate.id) ||
            candidate.parentId !== parent.parentId
          ) {
            continue
          }
          if (candidate.position.x >= prevRight - 16) {
            rightSiblingIds.push(candidate.id)
            minRightSiblingX = Math.min(minRightSiblingX, candidate.position.x)
          }
        }

        const minClearance = 56
        if (
          rightSiblingIds.length > 0 &&
          Number.isFinite(minRightSiblingX) &&
          nextRight + minClearance > minRightSiblingX
        ) {
          const shiftX = Math.round(nextRight + minClearance - minRightSiblingX)
          const shiftTargets = new Set<string>(rightSiblingIds)
          for (const descId of collectDescendantIds(mutable, rightSiblingIds)) {
            shiftTargets.add(descId)
          }
          for (let i = 0; i < mutable.length; i += 1) {
            const candidate = mutable[i]
            if (!candidate || candidate.locked || !shiftTargets.has(candidate.id)) continue
            mutable[i] = {
              ...candidate,
              position: {
                x: candidate.position.x + shiftX,
                y: candidate.position.y
              }
            }
          }
        }
      }

      if (parent.parentId) {
        queue.push(parent.id)
      }
    }
  }

  return mutable
}

function findPort(
  ports: readonly WorkflowPortDefinition[] | undefined,
  portId: string
): WorkflowPortDefinition | undefined {
  if (ports === undefined) {
    return { id: portId }
  }
  return ports.find((p) => p.id === portId)
}

function pickCompatiblePort(
  ports: readonly WorkflowPortDefinition[] | undefined,
  expectedType: string | undefined
): WorkflowPortDefinition | undefined {
  if (!ports || ports.length === 0) return undefined
  if (expectedType && expectedType !== 'any') {
    const exactMatch = ports.find((p) => p.dataType === expectedType)
    if (exactMatch) return exactMatch
    const wildcardMatch = ports.find((p) => !p.dataType || p.dataType === 'any')
    if (wildcardMatch) return wildcardMatch
  }
  return ports[0]
}

function cloneNode(node: WorkflowNode): WorkflowNode {
  return {
    ...node,
    position: { x: node.position.x, y: node.position.y },
    inputs: node.inputs?.map((p) => ({ ...p })),
    outputs: node.outputs?.map((p) => ({ ...p })),
    outputsSchema: node.outputsSchema?.map((s) => ({ ...s })),
    scopedVariables: node.scopedVariables?.map((s) => ({ ...s }))
  }
}

function cloneEdge(edge: WorkflowEdge): WorkflowEdge {
  return { ...edge }
}

function uniqueStrings(list: readonly string[]): string[] {
  return Array.from(new Set(list))
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}
