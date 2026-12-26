'use client'
// Internal React hook synchronizing controlled declarative Canvas props with the internal WorkflowController without echo loops (private).
import { useEffect, useRef } from 'react'
import type {
  WorkflowController,
  WorkflowEdge,
  WorkflowNode,
  WorkflowSnapshot,
  WorkflowViewport
} from './types.js'

export interface UseCanvasControllerSyncOptions {
  readonly externalController: WorkflowController | undefined
  readonly internalController: WorkflowController
  readonly snapshot: WorkflowSnapshot
  readonly declarativeNodes: readonly WorkflowNode[] | undefined
  readonly declarativeEdges: readonly WorkflowEdge[] | undefined
  readonly declarativeViewport: WorkflowViewport | undefined
  readonly onNodesChange: ((nodes: readonly WorkflowNode[]) => void) | undefined
  readonly onEdgesChange: ((edges: readonly WorkflowEdge[]) => void) | undefined
  readonly onViewportChange: ((viewport: WorkflowViewport) => void) | undefined
  readonly onSelectionChange:
    | ((selection: {
        readonly nodeIds: readonly string[]
        readonly edgeIds: readonly string[]
      }) => void)
    | undefined
}

export function useCanvasControllerSync({
  externalController,
  internalController,
  snapshot,
  declarativeNodes,
  declarativeEdges,
  declarativeViewport,
  onNodesChange,
  onEdgesChange,
  onViewportChange,
  onSelectionChange
}: UseCanvasControllerSyncOptions): void {
  const prevControlledNodesRef = useRef(declarativeNodes)
  const prevControlledEdgesRef = useRef(declarativeEdges)
  const prevControlledViewportRef = useRef(declarativeViewport)
  const lastEmittedRef = useRef<{
    nodes: readonly WorkflowNode[] | undefined
    edges: readonly WorkflowEdge[] | undefined
    viewport: WorkflowViewport | undefined
  }>({
    nodes: undefined,
    edges: undefined,
    viewport: undefined
  })
  const syncingFromPropsRef = useRef(false)

  const prevNotifiedRef = useRef({
    nodes: snapshot.nodes,
    edges: snapshot.edges,
    viewport: snapshot.viewport,
    selectedNodeIds: snapshot.selectedNodeIds,
    selectedEdgeIds: snapshot.selectedEdgeIds
  })

  useEffect(() => {
    if (externalController) return
    const nodesEcho =
      declarativeNodes !== undefined && declarativeNodes === lastEmittedRef.current.nodes
    const edgesEcho =
      declarativeEdges !== undefined && declarativeEdges === lastEmittedRef.current.edges
    const viewportEcho =
      declarativeViewport !== undefined &&
      lastEmittedRef.current.viewport !== undefined &&
      declarativeViewport.x === lastEmittedRef.current.viewport.x &&
      declarativeViewport.y === lastEmittedRef.current.viewport.y &&
      declarativeViewport.zoom === lastEmittedRef.current.viewport.zoom

    if (nodesEcho) prevControlledNodesRef.current = declarativeNodes
    if (edgesEcho) prevControlledEdgesRef.current = declarativeEdges
    if (viewportEcho) prevControlledViewportRef.current = declarativeViewport

    const nodesChanged =
      declarativeNodes !== undefined &&
      !nodesEcho &&
      declarativeNodes !== prevControlledNodesRef.current
    const edgesChanged =
      declarativeEdges !== undefined &&
      !edgesEcho &&
      declarativeEdges !== prevControlledEdgesRef.current
    const viewportChanged =
      declarativeViewport !== undefined &&
      !viewportEcho &&
      declarativeViewport !== prevControlledViewportRef.current

    if (!nodesChanged && !edgesChanged && !viewportChanged) return

    const before = internalController.getSnapshot()
    if (nodesChanged || edgesChanged) {
      if (nodesChanged) {
        prevControlledNodesRef.current = declarativeNodes
        lastEmittedRef.current.nodes = undefined
      }
      if (edgesChanged) {
        prevControlledEdgesRef.current = declarativeEdges
        lastEmittedRef.current.edges = undefined
      }
      internalController.replaceGraph(
        nodesChanged ? declarativeNodes : before.nodes,
        edgesChanged ? declarativeEdges : before.edges,
        { recordHistory: false }
      )
    }
    if (viewportChanged && declarativeViewport) {
      prevControlledViewportRef.current = declarativeViewport
      lastEmittedRef.current.viewport = undefined
      internalController.setViewport(declarativeViewport)
    }
    const synced = internalController.getSnapshot()
    if (synced !== before) {
      syncingFromPropsRef.current = true
      prevNotifiedRef.current = {
        nodes: synced.nodes,
        edges: synced.edges,
        viewport: synced.viewport,
        selectedNodeIds: synced.selectedNodeIds,
        selectedEdgeIds: synced.selectedEdgeIds
      }
    }
  }, [
    externalController,
    internalController,
    declarativeNodes,
    declarativeEdges,
    declarativeViewport
  ])

  useEffect(() => {
    if (syncingFromPropsRef.current) {
      syncingFromPropsRef.current = false
      return
    }
    const prev = prevNotifiedRef.current
    if (!externalController) {
      if (snapshot.nodes !== prev.nodes && snapshot.nodes !== declarativeNodes) {
        lastEmittedRef.current.nodes = snapshot.nodes
        onNodesChange?.(snapshot.nodes)
      }
      if (snapshot.edges !== prev.edges && snapshot.edges !== declarativeEdges) {
        lastEmittedRef.current.edges = snapshot.edges
        onEdgesChange?.(snapshot.edges)
      }
    }
    if (
      snapshot.viewport.x !== prev.viewport.x ||
      snapshot.viewport.y !== prev.viewport.y ||
      snapshot.viewport.zoom !== prev.viewport.zoom
    ) {
      if (!externalController) {
        lastEmittedRef.current.viewport = snapshot.viewport
      }
      onViewportChange?.(snapshot.viewport)
    }
    if (
      snapshot.selectedNodeIds !== prev.selectedNodeIds ||
      snapshot.selectedEdgeIds !== prev.selectedEdgeIds
    ) {
      onSelectionChange?.({
        nodeIds: snapshot.selectedNodeIds,
        edgeIds: snapshot.selectedEdgeIds
      })
    }
    prevNotifiedRef.current = {
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      viewport: snapshot.viewport,
      selectedNodeIds: snapshot.selectedNodeIds,
      selectedEdgeIds: snapshot.selectedEdgeIds
    }
  }, [
    externalController,
    snapshot.nodes,
    snapshot.edges,
    snapshot.viewport,
    snapshot.selectedNodeIds,
    snapshot.selectedEdgeIds,
    declarativeNodes,
    declarativeEdges,
    declarativeViewport,
    onNodesChange,
    onEdgesChange,
    onViewportChange,
    onSelectionChange
  ])
}
