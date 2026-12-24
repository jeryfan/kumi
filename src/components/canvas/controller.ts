// SSR-safe immutable state controller for @jeryfan/kumi/canvas with Undo/Redo, transactions, auto-layout, and serialization.
import { clamp } from '../../utils/index.js'
import {
  computeFitViewport,
  DEFAULT_GRID_SIZE,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_WIDTH,
  getNodeRect,
  getNodesBoundingRect,
  snapPointToGrid,
  zoomViewportAtPoint
} from './geometry.js'
import { computeAutoLayoutPositions } from './layout.js'
import type {
  CanvasAddNodeInput,
  CanvasConnection,
  CanvasController,
  CanvasControllerOptions,
  CanvasEdge,
  CanvasFitViewOptions,
  CanvasLayoutOptions,
  CanvasNode,
  CanvasPoint,
  CanvasPortDefinition,
  CanvasSerializedNode,
  CanvasSerializedState,
  CanvasSize,
  CanvasSnapshot,
  CanvasViewport
} from './types.js'
import type { WorkflowNodeOutputSchema } from './workflowTypes.js'

interface GraphHistoryEntry {
  readonly nodes: readonly CanvasNode[]
  readonly edges: readonly CanvasEdge[]
}

const DEFAULT_MAX_HISTORY = 50
const DEFAULT_VIEWPORT: CanvasViewport = { x: 0, y: 0, zoom: 1 }

export function validateCanvasConnection(
  connection: CanvasConnection,
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  customCanConnect?: CanvasControllerOptions['canConnect']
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

export function createCanvasController(options: CanvasControllerOptions = {}): CanvasController {
  const maxHistory = Math.max(1, options.maxHistory ?? DEFAULT_MAX_HISTORY)
  const minZoom = options.minZoom ?? DEFAULT_MIN_ZOOM
  const maxZoom = options.maxZoom ?? DEFAULT_MAX_ZOOM
  const gridSize = options.gridSize ?? DEFAULT_GRID_SIZE
  const defaultSnap = options.snapToGrid ?? false
  const registry = options.registry

  let idCounter = 1
  let nodes: readonly CanvasNode[] = (options.initialNodes ?? []).map(cloneNode)
  let edges: readonly CanvasEdge[] = (options.initialEdges ?? []).map(cloneEdge)
  let selectedNodeIds: readonly string[] = []
  let selectedEdgeIds: readonly string[] = []
  let viewport: CanvasViewport = {
    x: options.initialViewport?.x ?? DEFAULT_VIEWPORT.x,
    y: options.initialViewport?.y ?? DEFAULT_VIEWPORT.y,
    zoom: clamp(options.initialViewport?.zoom ?? DEFAULT_VIEWPORT.zoom, minZoom, maxZoom)
  }

  let past: GraphHistoryEntry[] = []
  let future: GraphHistoryEntry[] = []
  let transactionBaseline: GraphHistoryEntry | null = null

  const listeners = new Set<() => void>()

  let snapshot: CanvasSnapshot = buildSnapshot()

  function buildSnapshot(): CanvasSnapshot {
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

  function generateEdgeId(conn: CanvasConnection): string {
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

  function resolveNodeFromInput(input: CanvasAddNodeInput, snapOverride?: boolean): CanvasNode {
    const def = registry?.get(input.type)
    const variant = input.variant ?? def?.variant ?? 'default'
    const shouldSnap = snapOverride ?? defaultSnap
    const position = shouldSnap ? snapPointToGrid(input.position, gridSize) : input.position
    const isNote = variant === 'note'
    const inputs = isNote
      ? []
      : (input.inputs ?? def?.inputs ?? [{ id: 'in', side: 'left' as const }])
    const outputs = isNote
      ? []
      : (input.outputs ?? def?.outputs ?? [{ id: 'out', side: 'right' as const }])
    const outputsSchema = input.outputsSchema ?? def?.outputsSchema
    return {
      id: input.id ?? generateNodeId(input.type),
      type: input.type,
      variant,
      noteColor: input.noteColor ?? def?.noteColor ?? (isNote ? 'amber' : undefined),
      title: input.title ?? def?.label ?? (isNote ? 'Note' : input.type),
      subtitle: input.subtitle ?? def?.category,
      description: input.description,
      position: { x: position.x, y: position.y },
      width: input.width ?? def?.defaultWidth,
      height: input.height ?? def?.defaultHeight,
      minWidth: input.minWidth,
      minHeight: input.minHeight,
      resizable: input.resizable ?? def?.resizable ?? (isNote ? true : undefined),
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
      data: input.data !== undefined ? input.data : def?.createData ? def.createData() : {}
    }
  }

  function pruneSelection(): void {
    const nodeIdSet = new Set(nodes.map((n) => n.id))
    const edgeIdSet = new Set(edges.map((e) => e.id))
    selectedNodeIds = selectedNodeIds.filter((id) => nodeIdSet.has(id))
    selectedEdgeIds = selectedEdgeIds.filter((id) => edgeIdSet.has(id))
  }

  const controller: CanvasController = {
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
      nodes = [...nodes, node]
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
      const updated: CanvasNode = {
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
      const updated: CanvasNode = { ...current, data: nextData }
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
      const updated: CanvasNode = {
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

    removeNodes(ids) {
      if (ids.length === 0) return
      const idSet = new Set(ids)
      const removable = nodes.filter((n) => idSet.has(n.id) && !n.locked)
      if (removable.length === 0) return
      const removeSet = new Set(removable.map((n) => n.id))
      if (!transactionBaseline) {
        pushHistory(captureEntry())
      }
      nodes = nodes.filter((n) => !removeSet.has(n.id))
      edges = edges.filter((e) => !removeSet.has(e.source) && !removeSet.has(e.target))
      pruneSelection()
      emit()
    },

    moveNodes(positions, moveOptions) {
      let changed = false
      const nextNodes = nodes.map((node) => {
        const nextPos = positions[node.id]
        if (!nextPos || node.locked) return node
        if (nextPos.x === node.position.x && nextPos.y === node.position.y) return node
        changed = true
        return {
          ...node,
          position: { x: nextPos.x, y: nextPos.y }
        }
      })
      if (!changed) return
      if (moveOptions?.recordHistory !== false && !transactionBaseline) {
        pushHistory(captureEntry())
      }
      nodes = nextNodes
      emit()
    },

    resizeNode(id, size, resizeOptions) {
      const idx = nodes.findIndex((n) => n.id === id)
      if (idx === -1) return
      const current = nodes[idx]
      if (!current || current.locked) return
      const minW = current.minWidth ?? 180
      const minH = current.minHeight ?? 84
      const nextWidth = Math.max(minW, Math.round(size.width))
      const nextHeight = Math.max(minH, Math.round(size.height))
      if (current.width === nextWidth && current.height === nextHeight) return
      if (resizeOptions?.recordHistory !== false && !transactionBaseline) {
        pushHistory(captureEntry())
      }
      nodes = [
        ...nodes.slice(0, idx),
        { ...current, width: nextWidth, height: nextHeight },
        ...nodes.slice(idx + 1)
      ]
      emit()
    },

    connect(connection, extra) {
      if (!validateCanvasConnection(connection, nodes, edges, options.canConnect)) {
        return null
      }
      if (!transactionBaseline) {
        pushHistory(captureEntry())
      }
      const edge: CanvasEdge = {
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
      const computedPos: CanvasPoint = nodeInput.position ?? {
        x: shouldNudge
          ? Math.round(sourceRect.x + sourceRect.width + minGap)
          : Math.round((sourceRect.x + sourceRect.width + targetRect.x) / 2 - newWidth / 2),
        y: computedY
      }

      const newNode = resolveNodeFromInput(
        {
          ...nodeInput,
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

      const leftConn: CanvasConnection = {
        source: edge.source,
        sourcePort: edge.sourcePort,
        target: newNode.id,
        targetPort: firstIn
      }
      const rightConn: CanvasConnection = {
        source: newNode.id,
        sourcePort: firstOut,
        target: edge.target,
        targetPort: edge.targetPort
      }
      const remainingEdges = edges.filter((e) => e.id !== edgeId)
      const previewNodes = [...nodes, newNode]
      if (
        !validateCanvasConnection(leftConn, previewNodes, remainingEdges, options.canConnect) ||
        !validateCanvasConnection(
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

      const nextNodes = [...baseNodes, newNode]
      const leftEdge: CanvasEdge = {
        id: generateEdgeId(leftConn),
        ...leftConn,
        label: edge.label,
        animated: edge.animated,
        status: 'idle',
        deletable: true
      }
      const rightEdge: CanvasEdge = {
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
      const computedPos: CanvasPoint =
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
          position: computedPos
        },
        appendOptions?.snapToGrid
      )

      const targetPort = pickCompatiblePort(newNode.inputs, sourcePortDef.dataType)
      if (!targetPort) {
        return null
      }

      const conn: CanvasConnection = {
        source: sourceNodeId,
        sourcePort: sourcePortId,
        target: newNode.id,
        targetPort: targetPort.id
      }
      const nextNodes = [...nodes, newNode]
      if (!validateCanvasConnection(conn, nextNodes, edges, options.canConnect)) {
        return null
      }

      flushOpenTransaction()
      pushHistory(captureEntry())
      const newEdge: CanvasEdge = {
        id: generateEdgeId(conn),
        ...conn,
        status: 'idle',
        deletable: true
      }
      nodes = nextNodes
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
      const computedPos: CanvasPoint =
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
          position: computedPos
        },
        prependOptions?.snapToGrid
      )

      const sourcePort = pickCompatiblePort(newNode.outputs, targetPortDef.dataType)
      if (!sourcePort) {
        return null
      }

      const conn: CanvasConnection = {
        source: newNode.id,
        sourcePort: sourcePort.id,
        target: targetNodeId,
        targetPort: targetPortId
      }
      const nextNodes = [...nodes, newNode]
      if (!validateCanvasConnection(conn, nextNodes, edges, options.canConnect)) {
        return null
      }

      flushOpenTransaction()
      pushHistory(captureEntry())
      const newEdge: CanvasEdge = {
        id: generateEdgeId(conn),
        ...conn,
        status: 'idle',
        deletable: true
      }
      nodes = nextNodes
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
          position: current.position,
          description: nodeInput.description ?? current.description
        },
        false
      )

      const nextNodes = [...nodes.slice(0, idx), replaced, ...nodes.slice(idx + 1)]
      const remappedEdges: CanvasEdge[] = []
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
        const candidateConn: CanvasConnection = {
          source: edge.source,
          sourcePort: nextSourcePort,
          target: edge.target,
          targetPort: nextTargetPort
        }
        if (
          !validateCanvasConnection(candidateConn, nextNodes, remappedEdges, options.canConnect)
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
      const sourceNodes = nodes.filter((n) => selectedSet.has(n.id))
      if (sourceNodes.length === 0) return []

      flushOpenTransaction()
      pushHistory(captureEntry())
      const idMap = new Map<string, string>()
      const createdNodes: CanvasNode[] = []

      for (const orig of sourceNodes) {
        const newId = generateNodeId(orig.type)
        idMap.set(orig.id, newId)
        createdNodes.push({
          ...cloneNode(orig),
          id: newId,
          locked: false,
          position: {
            x: orig.position.x + offset.x,
            y: orig.position.y + offset.y
          }
        })
      }

      const createdEdges: CanvasEdge[] = []
      for (const edge of edges) {
        const mappedSource = idMap.get(edge.source)
        const mappedTarget = idMap.get(edge.target)
        if (mappedSource && mappedTarget) {
          const conn: CanvasConnection = {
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

      nodes = [...nodes, ...createdNodes]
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
      const edgeRemoveSet = new Set(edgeIds)
      const nextNodes = nodes.filter((n) => !nodeRemoveSet.has(n.id))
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

    fitView(containerSize: CanvasSize, fitOptions?: CanvasFitViewOptions) {
      if (containerSize.width <= 0 || containerSize.height <= 0) return
      const targetNodes =
        fitOptions?.nodeIds && fitOptions.nodeIds.length > 0
          ? nodes.filter((n) => fitOptions.nodeIds?.includes(n.id))
          : nodes
      const bounds = getNodesBoundingRect(targetNodes)
      if (!bounds) {
        viewport = { x: 0, y: 0, zoom: 1 }
        emit()
        return
      }
      viewport = computeFitViewport(bounds, containerSize, {
        padding: fitOptions?.padding ?? 60,
        minZoom: fitOptions?.minZoom ?? minZoom,
        maxZoom: fitOptions?.maxZoom ?? Math.min(maxZoom, 1.15)
      })
      emit()
    },

    focusNode(id: string, containerSize: CanvasSize, targetZoom?: number) {
      const node = nodes.find((n) => n.id === id)
      if (!node || containerSize.width <= 0 || containerSize.height <= 0) return
      const rect = getNodeRect(node)
      const zoom = clamp(targetZoom ?? viewport.zoom, minZoom, maxZoom)
      viewport = {
        x: containerSize.width / 2 - (rect.x + rect.width / 2) * zoom,
        y: containerSize.height / 2 - (rect.y + rect.height / 2) * zoom,
        zoom
      }
      selectedNodeIds = [id]
      selectedEdgeIds = []
      emit()
    },

    autoLayout(layoutOptions?: CanvasLayoutOptions) {
      if (nodes.length === 0) return
      const layoutableNodes = nodes.filter((node) => node.variant !== 'note')
      if (layoutableNodes.length === 0) return
      const positions = computeAutoLayoutPositions(layoutableNodes, edges, layoutOptions)
      let changed = false
      const nextNodes = nodes.map((node) => {
        if (node.locked || node.variant === 'note') return node
        const nextPos = positions[node.id]
        if (!nextPos) return node
        if (nextPos.x === node.position.x && nextPos.y === node.position.y) return node
        changed = true
        return { ...node, position: nextPos }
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

    serialize(): CanvasSerializedState {
      const serializedNodes: CanvasSerializedNode[] = nodes.map((node) => ({
        id: node.id,
        type: node.type,
        variant: node.variant,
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
        data: node.data
      }))
      return {
        version: 1,
        nodes: serializedNodes,
        edges: edges.map(cloneEdge),
        viewport: { ...viewport }
      }
    },

    deserialize(state: CanvasSerializedState) {
      if (
        !state ||
        typeof state !== 'object' ||
        state.version !== 1 ||
        !Array.isArray(state.nodes) ||
        !Array.isArray(state.edges)
      ) {
        throw new Error('Invalid CanvasSerializedState payload (expected version 1).')
      }
      const seenNodeIds = new Set<string>()
      const nextNodes: CanvasNode[] = state.nodes.map((item, idx) => {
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
        return {
          id: item.id,
          type: item.type,
          variant,
          noteColor: item.noteColor ?? def?.noteColor ?? (isNote ? 'amber' : undefined),
          title: item.title,
          subtitle: item.subtitle ?? def?.category,
          description: item.description,
          position: { x: item.position.x, y: item.position.y },
          width: item.width ?? def?.defaultWidth,
          height: item.height ?? def?.defaultHeight,
          resizable: def?.resizable ?? (isNote ? true : undefined),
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
            : (item.inputs ?? def?.inputs)?.map((p: CanvasPortDefinition) => ({ ...p })),
          outputs: isNote
            ? []
            : (item.outputs ?? def?.outputs)?.map((p: CanvasPortDefinition) => ({ ...p })),
          outputsSchema: (item.outputsSchema ?? def?.outputsSchema)?.map(
            (s: WorkflowNodeOutputSchema) => ({ ...s })
          ),
          data: item.data
        }
      })

      const nextEdges: CanvasEdge[] = []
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
      const nextViewport: CanvasViewport = {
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

function findPort(
  ports: readonly CanvasPortDefinition[] | undefined,
  portId: string
): CanvasPortDefinition | undefined {
  if (ports === undefined) {
    return { id: portId }
  }
  return ports.find((p) => p.id === portId)
}

function pickCompatiblePort(
  ports: readonly CanvasPortDefinition[] | undefined,
  expectedType: string | undefined
): CanvasPortDefinition | undefined {
  if (!ports || ports.length === 0) return undefined
  if (expectedType && expectedType !== 'any') {
    const exactMatch = ports.find((p) => p.dataType === expectedType)
    if (exactMatch) return exactMatch
    const wildcardMatch = ports.find((p) => !p.dataType || p.dataType === 'any')
    if (wildcardMatch) return wildcardMatch
  }
  return ports[0]
}

function cloneNode(node: CanvasNode): CanvasNode {
  return {
    ...node,
    position: { x: node.position.x, y: node.position.y },
    inputs: node.inputs?.map((p) => ({ ...p })),
    outputs: node.outputs?.map((p) => ({ ...p })),
    outputsSchema: node.outputsSchema?.map((s) => ({ ...s }))
  }
}

function cloneEdge(edge: CanvasEdge): CanvasEdge {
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
