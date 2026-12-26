'use client'
// Internal keyboard shortcut, clipboard copy/paste, and batched arrow-key nudge hook for Canvas (private).
import {
  useCallback,
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject
} from 'react'
import {
  cloneClipboardData,
  collectCanvasDescendants,
  sortNodesByContainerDepth,
  stepZoomStop
} from './canvasHelpers.js'
import type { WireDropPickerState } from './CanvasStageOverlays.js'
import type {
  WorkflowController,
  WorkflowEdge,
  WorkflowInteractionMode,
  WorkflowNode,
  WorkflowPoint,
  WorkflowSnapshot
} from './types.js'

interface ClipboardSnapshot {
  readonly nodes: readonly WorkflowNode[]
  readonly edges: readonly WorkflowEdge[]
  pasteCount: number
}

export interface UseCanvasKeyboardOptions {
  readonly activeController: WorkflowController
  readonly snapshotRef: MutableRefObject<WorkflowSnapshot>
  readonly readOnly: boolean
  readonly snapToGrid: boolean
  readonly gridSize: number
  readonly minZoom: number
  readonly maxZoom: number
  readonly wireDropPicker: WireDropPickerState | null
  readonly setWireDropPicker: (next: WireDropPickerState | null) => void
  readonly setSpaceHeld: (held: boolean) => void
  readonly setInteractionMode: (mode: WorkflowInteractionMode) => void
  readonly handleFitView: () => void
  readonly handleZoomAtCenter: (nextZoom: number) => void
  readonly hasActiveGesture: () => boolean
  readonly cancelActiveGesture: (rollbackTransaction: boolean) => void
}

export interface UseCanvasKeyboardResult {
  readonly flushArrowNudge: () => void
  readonly handleKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void
}

export function useCanvasKeyboard({
  activeController,
  snapshotRef,
  readOnly,
  snapToGrid,
  gridSize,
  minZoom,
  maxZoom,
  wireDropPicker,
  setWireDropPicker,
  setSpaceHeld,
  setInteractionMode,
  handleFitView,
  handleZoomAtCenter,
  hasActiveGesture,
  cancelActiveGesture
}: UseCanvasKeyboardOptions): UseCanvasKeyboardResult {
  const clipboardRef = useRef<ClipboardSnapshot | null>(null)
  const arrowNudgeTimerRef = useRef<number | null>(null)
  const arrowNudgeActiveRef = useRef(false)

  const flushArrowNudge = useCallback(() => {
    if (arrowNudgeTimerRef.current !== null) {
      window.clearTimeout(arrowNudgeTimerRef.current)
      arrowNudgeTimerRef.current = null
    }
    if (arrowNudgeActiveRef.current) {
      arrowNudgeActiveRef.current = false
      activeController.commitTransaction()
    }
  }, [activeController])

  useEffect(() => flushArrowNudge, [flushArrowNudge])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing) return
    const target = event.target instanceof Element ? event.target : null
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        (target instanceof HTMLElement && target.isContentEditable))
    ) {
      return
    }
    if (target?.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="toolbar"]')) {
      return
    }

    const mod = event.metaKey || event.ctrlKey
    const key = event.key.toLowerCase()

    if (event.code === 'Space') {
      if (
        target?.closest(
          'button, a, [role="button"], [role="menuitem"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], summary'
        )
      ) {
        return
      }
      event.preventDefault()
      if (!event.repeat) {
        setSpaceHeld(true)
      }
      return
    }

    if (event.key === 'Escape') {
      flushArrowNudge()
      if (wireDropPicker !== null) {
        event.preventDefault()
        setWireDropPicker(null)
        return
      }
      if (hasActiveGesture()) {
        event.preventDefault()
        cancelActiveGesture(true)
        return
      }
      const liveSnap = activeController.getSnapshot()
      if (liveSnap.selectedNodeIds.length > 0 || liveSnap.selectedEdgeIds.length > 0) {
        event.preventDefault()
        activeController.clearSelection()
      }
      return
    }

    if (!mod && key === 'v') {
      event.preventDefault()
      setInteractionMode('select')
      return
    }
    if (!mod && key === 'h') {
      event.preventDefault()
      setInteractionMode('hand')
      return
    }

    if (key === '0') {
      event.preventDefault()
      handleFitView()
      return
    }

    if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      handleZoomAtCenter(stepZoomStop(snapshotRef.current.viewport.zoom, 1, minZoom, maxZoom))
      return
    }
    if (event.key === '-') {
      event.preventDefault()
      handleZoomAtCenter(stepZoomStop(snapshotRef.current.viewport.zoom, -1, minZoom, maxZoom))
      return
    }

    if (mod && key === 'a') {
      event.preventDefault()
      activeController.selectAll()
      return
    }

    if (mod && key === 'c') {
      const liveSnap = activeController.getSnapshot()
      if (liveSnap.selectedNodeIds.length > 0) {
        event.preventDefault()
        const copySet = new Set<string>(liveSnap.selectedNodeIds)
        for (const descId of collectCanvasDescendants(liveSnap.nodes, liveSnap.selectedNodeIds)) {
          copySet.add(descId)
        }
        const copiedNodes = liveSnap.nodes.filter((n) => copySet.has(n.id))
        const copiedEdges = liveSnap.edges.filter(
          (e) => copySet.has(e.source) && copySet.has(e.target)
        )
        clipboardRef.current = {
          nodes: copiedNodes,
          edges: copiedEdges,
          pasteCount: 0
        }
      }
      return
    }

    if (readOnly) return

    if (mod && key === 'v') {
      const clip = clipboardRef.current
      if (clip && clip.nodes.length > 0) {
        event.preventDefault()
        flushArrowNudge()
        clip.pasteCount += 1
        const offsetX = 36 * clip.pasteCount
        const offsetY = 36 * clip.pasteCount
        // Order parents before children so newly created container IDs resolve before child addNode calls.
        const sortedClipNodes = sortNodesByContainerDepth(clip.nodes)
        const idMap = new Map<string, string>()
        const pastedIds: string[] = []
        activeController.beginTransaction()
        for (const orig of sortedClipNodes) {
          const mappedParent = orig.parentId
            ? (idMap.get(orig.parentId) ?? orig.parentId)
            : undefined
          const created = activeController.addNode({
            type: orig.type,
            variant: orig.variant,
            parentId: mappedParent,
            noteColor: orig.noteColor,
            title: orig.title,
            subtitle: orig.subtitle,
            description: orig.description,
            position: {
              x: orig.position.x + offsetX,
              y: orig.position.y + offsetY
            },
            width: orig.width,
            height: orig.height,
            minWidth: orig.minWidth,
            minHeight: orig.minHeight,
            resizable: orig.resizable,
            collapsible: orig.collapsible,
            collapsed: orig.collapsed,
            locked: false,
            tone: orig.tone,
            accentColor: orig.accentColor,
            icon: orig.icon,
            inputs: orig.inputs,
            outputs: orig.outputs,
            outputsSchema: orig.outputsSchema,
            scopedVariables: orig.scopedVariables,
            data: cloneClipboardData(orig.data)
          })
          idMap.set(orig.id, created.id)
          pastedIds.push(created.id)
        }
        for (const edge of clip.edges) {
          const nextSource = idMap.get(edge.source)
          const nextTarget = idMap.get(edge.target)
          if (nextSource && nextTarget) {
            activeController.connect(
              {
                source: nextSource,
                sourcePort: edge.sourcePort,
                target: nextTarget,
                targetPort: edge.targetPort
              },
              {
                label: edge.label,
                animated: edge.animated
              }
            )
          }
        }
        if (pastedIds.length > 0) {
          activeController.selectNodes(pastedIds, 'replace')
        }
        activeController.commitTransaction()
      }
      return
    }

    if (mod && key === 'z') {
      event.preventDefault()
      flushArrowNudge()
      if (event.shiftKey) {
        activeController.redo()
      } else {
        activeController.undo()
      }
      return
    }
    if (mod && key === 'y') {
      event.preventDefault()
      flushArrowNudge()
      activeController.redo()
      return
    }
    if (mod && key === 'd') {
      event.preventDefault()
      flushArrowNudge()
      activeController.duplicateSelection()
      return
    }

    const isCanvasOrNodeFocus =
      target !== null &&
      (target.getAttribute('data-slot') === 'root' || target.getAttribute('data-slot') === 'node')

    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (!isCanvasOrNodeFocus) return
      flushArrowNudge()
      if (
        snapshotRef.current.selectedNodeIds.length > 0 ||
        snapshotRef.current.selectedEdgeIds.length > 0
      ) {
        event.preventDefault()
        activeController.deleteSelection()
      }
      return
    }

    if (
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight'
    ) {
      if (!isCanvasOrNodeFocus) return
      const selected = snapshotRef.current.selectedNodeIds
      if (selected.length === 0) return
      event.preventDefault()
      const step = snapToGrid
        ? event.shiftKey
          ? gridSize * 2
          : gridSize
        : event.shiftKey
          ? gridSize
          : 2
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
      const nextPositions: Record<string, WorkflowPoint> = {}
      for (const node of snapshotRef.current.nodes) {
        if (selected.includes(node.id) && !node.locked) {
          nextPositions[node.id] = {
            x: node.position.x + dx,
            y: node.position.y + dy
          }
        }
      }
      if (Object.keys(nextPositions).length === 0) return
      if (!arrowNudgeActiveRef.current) {
        arrowNudgeActiveRef.current = true
        activeController.beginTransaction()
      }
      activeController.moveNodes(nextPositions, { recordHistory: false })
      if (arrowNudgeTimerRef.current !== null) {
        window.clearTimeout(arrowNudgeTimerRef.current)
      }
      arrowNudgeTimerRef.current = window.setTimeout(() => {
        arrowNudgeTimerRef.current = null
        if (arrowNudgeActiveRef.current) {
          arrowNudgeActiveRef.current = false
          activeController.commitTransaction()
        }
      }, 400)
    }
  }

  return { flushArrowNudge, handleKeyDown }
}
