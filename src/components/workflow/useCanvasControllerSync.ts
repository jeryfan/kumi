'use client'
// Internal React hook synchronizing controlled declarative Canvas props with the internal WorkflowController without echo loops (private).
import { useEffect, useRef } from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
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
  const pendingControlledSyncRef = useRef({
    nodes: false,
    edges: false,
    viewport: false
  })

  const prevNotifiedRef = useRef({
    nodes: snapshot.nodes,
    edges: snapshot.edges,
    viewport: snapshot.viewport,
    selectedNodeIds: snapshot.selectedNodeIds,
    selectedEdgeIds: snapshot.selectedEdgeIds
  })

  // Sync incoming controlled props -> internalController before paint without echo loops.
  useIsomorphicLayoutEffect(() => {
    if (externalController) return
    const nodesEcho =
      declarativeNodes !== undefined && declarativeNodes === lastEmittedRef.current.nodes
    const edgesEcho =
      declarativeEdges !== undefined && declarativeEdges === lastEmittedRef.current.edges
    const viewportEcho =
      declarativeViewport !== undefined &&
      lastEmittedRef.current.viewport !== undefined &&
      areViewportsEqual(declarativeViewport, lastEmittedRef.current.viewport)

    if (nodesEcho) {
      prevControlledNodesRef.current = declarativeNodes
      pendingControlledSyncRef.current.nodes = false
    }
    if (edgesEcho) {
      prevControlledEdgesRef.current = declarativeEdges
      pendingControlledSyncRef.current.edges = false
    }
    if (viewportEcho) {
      prevControlledViewportRef.current = declarativeViewport
      pendingControlledSyncRef.current.viewport = false
    }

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
      !areViewportsEqual(declarativeViewport, prevControlledViewportRef.current)

    if (!nodesChanged && !edgesChanged && !viewportChanged) return

    const before = internalController.getSnapshot()
    if (nodesChanged || edgesChanged) {
      if (nodesChanged) {
        prevControlledNodesRef.current = declarativeNodes
        lastEmittedRef.current.nodes = undefined
        pendingControlledSyncRef.current.nodes = false
      }
      if (edgesChanged) {
        prevControlledEdgesRef.current = declarativeEdges
        lastEmittedRef.current.edges = undefined
        pendingControlledSyncRef.current.edges = false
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
      pendingControlledSyncRef.current.viewport = false
      internalController.setViewport(declarativeViewport)
    }
    const synced = internalController.getSnapshot()
    if (synced !== before) {
      // Keep prior selectedNodeIds/selectedEdgeIds intact so the notification effect
      // emits onSelectionChange if replaceGraph pruned deleted node/edge IDs.
      prevNotifiedRef.current = {
        ...prevNotifiedRef.current,
        nodes: synced.nodes,
        edges: synced.edges,
        viewport: synced.viewport
      }
    }
  }, [
    externalController,
    internalController,
    declarativeNodes,
    declarativeEdges,
    declarativeViewport
  ])

  // Notify host callbacks of controller snapshot mutations in layout phase so synchronous
  // controlled hosts echo updated props before passive reconciliation runs.
  useIsomorphicLayoutEffect(() => {
    const activeController = externalController ?? internalController
    if (snapshot !== activeController.getSnapshot()) return

    const prev = prevNotifiedRef.current
    if (!externalController) {
      if (snapshot.nodes !== prev.nodes && snapshot.nodes !== declarativeNodes) {
        lastEmittedRef.current.nodes = snapshot.nodes
        if (declarativeNodes !== undefined) {
          pendingControlledSyncRef.current.nodes = true
        }
        onNodesChange?.(snapshot.nodes)
      }
      if (snapshot.edges !== prev.edges && snapshot.edges !== declarativeEdges) {
        lastEmittedRef.current.edges = snapshot.edges
        if (declarativeEdges !== undefined) {
          pendingControlledSyncRef.current.edges = true
        }
        onEdgesChange?.(snapshot.edges)
      }
    }
    if (!areViewportsEqual(snapshot.viewport, prev.viewport)) {
      if (!externalController) {
        lastEmittedRef.current.viewport = snapshot.viewport
        if (
          declarativeViewport !== undefined &&
          !areViewportsEqual(snapshot.viewport, declarativeViewport)
        ) {
          pendingControlledSyncRef.current.viewport = true
        }
      }
      onViewportChange?.(snapshot.viewport)
    }
    if (
      !areStringArraysEqual(snapshot.selectedNodeIds, prev.selectedNodeIds) ||
      !areStringArraysEqual(snapshot.selectedEdgeIds, prev.selectedEdgeIds)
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
    internalController,
    snapshot,
    declarativeNodes,
    declarativeEdges,
    declarativeViewport,
    onNodesChange,
    onEdgesChange,
    onViewportChange,
    onSelectionChange
  ])

  // Reconcile controlled props when the host rejects or ignores an emitted change so internal
  // controller state never permanently diverges from controlled props.
  useEffect(() => {
    if (externalController) return
    const pending = pendingControlledSyncRef.current
    const revertNodes =
      pending.nodes &&
      declarativeNodes !== undefined &&
      declarativeNodes !== lastEmittedRef.current.nodes
    const revertEdges =
      pending.edges &&
      declarativeEdges !== undefined &&
      declarativeEdges !== lastEmittedRef.current.edges
    const revertViewport =
      pending.viewport &&
      declarativeViewport !== undefined &&
      !areViewportsEqual(declarativeViewport, lastEmittedRef.current.viewport)

    pending.nodes = false
    pending.edges = false
    pending.viewport = false

    if (!revertNodes && !revertEdges && !revertViewport) return

    const before = internalController.getSnapshot()
    if (revertNodes || revertEdges) {
      if (revertNodes) {
        prevControlledNodesRef.current = declarativeNodes
        lastEmittedRef.current.nodes = undefined
      }
      if (revertEdges) {
        prevControlledEdgesRef.current = declarativeEdges
        lastEmittedRef.current.edges = undefined
      }
      internalController.replaceGraph(
        revertNodes ? declarativeNodes : before.nodes,
        revertEdges ? declarativeEdges : before.edges,
        { recordHistory: false }
      )
    }
    if (revertViewport && declarativeViewport) {
      prevControlledViewportRef.current = declarativeViewport
      lastEmittedRef.current.viewport = undefined
      internalController.setViewport(declarativeViewport)
    }
    const synced = internalController.getSnapshot()
    if (synced !== before) {
      prevNotifiedRef.current = {
        ...prevNotifiedRef.current,
        nodes: synced.nodes,
        edges: synced.edges,
        viewport: synced.viewport
      }
    }
  }, [
    externalController,
    internalController,
    snapshot,
    declarativeNodes,
    declarativeEdges,
    declarativeViewport
  ])
}

function areViewportsEqual(
  a: WorkflowViewport | undefined,
  b: WorkflowViewport | undefined
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.x === b.x && a.y === b.y && a.zoom === b.zoom
}

function areStringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}
