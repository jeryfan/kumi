'use client'
// Internal Canvas stage visual overlays: snap alignment hairlines, remote collaborator cursors, and wire drop-on-pane node picker (private).
import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import { PortalAdapter } from '../../adapters/index.js'
import { clamp, cx } from '../../utils/index.js'
import { CanvasNodePickerPanel } from './CanvasNodePicker.js'
import type { SnapGuideLine } from './geometry.js'
import type {
  WorkflowCollaborator,
  WorkflowLabels,
  WorkflowNodeCatalogItem,
  WorkflowPoint,
  WorkflowSlot
} from './types.js'

export interface WireDropPickerState {
  readonly fromNodeId: string
  readonly fromPortId: string
  readonly fromKind: 'input' | 'output'
  readonly worldPoint: WorkflowPoint
  readonly clientPoint: WorkflowPoint
}

export interface CanvasSnapGuidesProps {
  readonly guides: readonly SnapGuideLine[]
  readonly unstyled: boolean
  readonly className?: string
}

export function CanvasSnapGuides({
  guides,
  unstyled,
  className
}: CanvasSnapGuidesProps): ReactNode {
  if (guides.length === 0) return null
  return (
    <svg
      data-slot="snap-guides"
      aria-hidden="true"
      className={cx(!unstyled && 'kumi-canvas-snap-guides', className) || undefined}
    >
      {guides.map((guide, index) =>
        guide.orientation === 'vertical' ? (
          <line
            key={`v-${index}-${guide.position}`}
            x1={guide.position}
            y1={guide.start}
            x2={guide.position}
            y2={guide.end}
            className={cx(!unstyled && 'kumi-canvas-snap-line') || undefined}
          />
        ) : (
          <line
            key={`h-${index}-${guide.position}`}
            x1={guide.start}
            y1={guide.position}
            x2={guide.end}
            y2={guide.position}
            className={cx(!unstyled && 'kumi-canvas-snap-line') || undefined}
          />
        )
      )}
    </svg>
  )
}

export interface CanvasCollaboratorCursorsProps {
  readonly peers: readonly WorkflowCollaborator[]
  readonly zoom: number
  readonly unstyled: boolean
}

export function CanvasCollaboratorCursors({
  peers,
  zoom,
  unstyled
}: CanvasCollaboratorCursorsProps): ReactNode {
  if (peers.length === 0) return null
  return (
    <div
      data-slot="collaborator-cursors"
      aria-hidden="true"
      className={cx(!unstyled && 'kumi-canvas-cursors-layer') || undefined}
    >
      {peers.map((peer) => {
        if (!peer.cursor) return null
        // Why: Custom CSS variable passes collaborator cursor color without inline color hacks.
        const cursorStyle = {
          transform: `translate3d(${peer.cursor.x}px, ${peer.cursor.y}px, 0) scale(${1 / Math.max(0.25, zoom)})`,
          '--_kumi-peer-color': peer.color
        } as CSSProperties
        return (
          <div
            key={peer.id}
            style={cursorStyle}
            className={cx(!unstyled && 'kumi-canvas-remote-cursor') || undefined}
          >
            <svg
              width="15"
              height="17"
              viewBox="0 0 15 17"
              fill="none"
              className={cx(!unstyled && 'kumi-canvas-remote-cursor-arrow') || undefined}
            >
              <path
                d="M1.2 1.2L13.5 7.4L7.7 9.2L5.6 15.3L1.2 1.2Z"
                fill="currentColor"
                stroke="var(--kumi-surface)"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </svg>
            <span className={cx(!unstyled && 'kumi-canvas-remote-cursor-label') || undefined}>
              {peer.name}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export interface CanvasWireDropPickerProps {
  readonly picker: WireDropPickerState | null
  readonly catalog: readonly WorkflowNodeCatalogItem[]
  readonly labels: WorkflowLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<WorkflowSlot, string>>
  readonly onSelectNode: (item: WorkflowNodeCatalogItem) => void
  readonly onRequestClose: () => void
}

export function CanvasWireDropPicker({
  picker,
  catalog,
  labels,
  unstyled,
  onSelectNode,
  onRequestClose
}: CanvasWireDropPickerProps): ReactNode {
  const pickerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!picker) return
    const handleDocPointerDown = (event: PointerEvent): void => {
      const target = event.target instanceof Node ? event.target : null
      if (target && pickerRef.current?.contains(target)) return
      onRequestClose()
    }
    const handleDocKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onRequestClose()
      }
    }
    document.addEventListener('pointerdown', handleDocPointerDown, true)
    document.addEventListener('keydown', handleDocKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handleDocPointerDown, true)
      document.removeEventListener('keydown', handleDocKeyDown)
    }
  }, [picker, onRequestClose])

  const style = useMemo<CSSProperties | undefined>(() => {
    if (!picker) return undefined
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768
    const left = Math.round(clamp(picker.clientPoint.x, 12, Math.max(12, vw - 284)))
    const top = Math.round(clamp(picker.clientPoint.y, 12, Math.max(12, vh - 340)))
    return {
      position: 'fixed',
      left,
      top
    }
  }, [picker])

  if (!picker || catalog.length === 0) return null

  const title = picker.fromKind === 'output' ? labels.connectNextNode : labels.connectPrevNode

  return (
    <PortalAdapter unstyled={unstyled}>
      <div
        ref={pickerRef}
        data-slot="wire-drop-picker"
        style={style}
        className={
          cx(
            !unstyled && 'kumi-popover-popup',
            !unstyled && 'kumi-canvas-node-picker',
            !unstyled && 'kumi-canvas-wire-drop-picker'
          ) || undefined
        }
      >
        <CanvasNodePickerPanel
          catalog={catalog}
          open
          title={title}
          searchPlaceholder={labels.searchNodes}
          clearSearchLabel={labels.clearSearch}
          defaultCategoryLabel={labels.defaultNodeCategory}
          noteCategoryLabel={labels.noteCategory}
          emptyText={labels.noMatchingNodes}
          onSelectNode={onSelectNode}
          onRequestClose={onRequestClose}
          unstyled={unstyled}
          ariaLabel={title}
        />
      </div>
    </PortalAdapter>
  )
}
