// Coze-style floating frosted bottom dock for @jeryfan/kumi/canvas (mode, add node, auto-layout, snap, undo/redo, zoom, minimap).
import {
  ChevronDown,
  Hand,
  Magnet,
  Map as MapIcon,
  Maximize2,
  Minus,
  MousePointer2,
  Plus,
  Redo2,
  Undo2,
  Workflow
} from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import {
  DropdownMenuAdapter,
  IconButtonAdapter,
  TooltipAdapter,
  type AdapterMenuItem
} from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import type {
  CanvasInteractionMode,
  CanvasLabels,
  CanvasNodeCatalogItem,
  CanvasSlot
} from './types.js'

const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5] as const

export interface CanvasControlsProps {
  readonly interactionMode: CanvasInteractionMode
  readonly onInteractionModeChange: (mode: CanvasInteractionMode) => void
  readonly catalog: readonly CanvasNodeCatalogItem[]
  readonly onAddNode: (item: CanvasNodeCatalogItem) => void
  readonly onAutoLayout: () => void
  readonly snapToGrid: boolean
  readonly onToggleSnapToGrid: () => void
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly onUndo: () => void
  readonly onRedo: () => void
  readonly zoom: number
  readonly minZoom: number
  readonly maxZoom: number
  readonly onZoomIn: () => void
  readonly onZoomOut: () => void
  readonly onZoomTo: (zoom: number) => void
  readonly onFitView: () => void
  readonly showMinimap: boolean
  readonly onToggleMinimap: () => void
  readonly readOnly: boolean
  readonly hasNodes: boolean
  readonly extra?: ReactNode
  readonly labels: CanvasLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<CanvasSlot, string>>
}

export function CanvasControls({
  interactionMode,
  onInteractionModeChange,
  catalog,
  onAddNode,
  onAutoLayout,
  snapToGrid,
  onToggleSnapToGrid,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  zoom,
  minZoom,
  maxZoom,
  onZoomIn,
  onZoomOut,
  onZoomTo,
  onFitView,
  showMinimap,
  onToggleMinimap,
  readOnly,
  hasNodes,
  extra,
  labels,
  unstyled,
  classNames
}: CanvasControlsProps): ReactNode {
  const zoomPercent = `${Math.round(zoom * 100)}%`

  const addNodeMenuItems = useMemo<readonly AdapterMenuItem[]>(() => {
    if (catalog.length === 0) return []
    // Group by category if multiple categories exist.
    const categories = new Map<string, CanvasNodeCatalogItem[]>()
    for (const item of catalog) {
      const cat = item.category ?? ''
      const list = categories.get(cat) ?? []
      list.push(item)
      categories.set(cat, list)
    }

    const items: AdapterMenuItem[] = []
    let groupIndex = 0
    for (const [, group] of categories) {
      if (groupIndex > 0) {
        items.push({ type: 'separator', id: `kumi-add-sep-${groupIndex}` })
      }
      for (const item of group) {
        items.push({
          id: `kumi-add-${item.type}`,
          label: item.label,
          icon: item.icon,
          onSelect: () => onAddNode(item)
        })
      }
      groupIndex += 1
    }
    return items
  }, [catalog, onAddNode])

  const zoomMenuItems = useMemo<readonly AdapterMenuItem[]>(() => {
    const items: AdapterMenuItem[] = [
      {
        id: 'kumi-zoom-fit',
        label: labels.fitView,
        shortcut: '0',
        onSelect: onFitView
      },
      {
        id: 'kumi-zoom-actual',
        label: labels.actualSize,
        active: Math.abs(zoom - 1) < 0.015,
        onSelect: () => onZoomTo(1)
      },
      { type: 'separator', id: 'kumi-zoom-sep' }
    ]
    for (const preset of ZOOM_PRESETS) {
      if (preset < minZoom || preset > maxZoom) continue
      items.push({
        id: `kumi-zoom-${preset}`,
        label: `${Math.round(preset * 100)}%`,
        active: Math.abs(zoom - preset) < 0.015,
        onSelect: () => onZoomTo(preset)
      })
    }
    return items
  }, [labels.fitView, labels.actualSize, zoom, minZoom, maxZoom, onFitView, onZoomTo])

  return (
    <div
      role="toolbar"
      aria-label={labels.canvasRegion}
      data-slot="controls"
      className={cx(!unstyled && 'kumi-canvas-controls', classNames?.controls) || undefined}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {/* Mode switch: Select / Hand */}
      <div className={cx(!unstyled && 'kumi-canvas-dock-segment') || undefined}>
        <IconButtonAdapter
          label={labels.selectMode}
          icon={<MousePointer2 size={14} />}
          active={interactionMode === 'select'}
          aria-pressed={interactionMode === 'select'}
          unstyled={unstyled}
          className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
          onClick={() => onInteractionModeChange('select')}
        />
        <IconButtonAdapter
          label={labels.handMode}
          icon={<Hand size={14} />}
          active={interactionMode === 'hand'}
          aria-pressed={interactionMode === 'hand'}
          unstyled={unstyled}
          className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
          onClick={() => onInteractionModeChange('hand')}
        />
      </div>

      {!readOnly && addNodeMenuItems.length > 0 ? (
        <>
          <span
            className={cx(!unstyled && 'kumi-canvas-dock-sep') || undefined}
            aria-hidden="true"
          />
          <DropdownMenuAdapter
            items={addNodeMenuItems}
            side="top"
            align="center"
            sideOffset={10}
            unstyled={unstyled}
            ariaLabel={labels.addNode}
            trigger={
              <button
                type="button"
                className={cx(!unstyled && 'kumi-canvas-add-btn') || undefined}
                aria-label={labels.addNode}
              >
                <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
                <span>{labels.addNode}</span>
              </button>
            }
          />
        </>
      ) : null}

      {!readOnly ? (
        <>
          <span
            className={cx(!unstyled && 'kumi-canvas-dock-sep') || undefined}
            aria-hidden="true"
          />
          <IconButtonAdapter
            label={labels.autoLayout}
            icon={<Workflow size={14} />}
            disabled={!hasNodes}
            unstyled={unstyled}
            className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
            onClick={onAutoLayout}
          />
          <IconButtonAdapter
            label={labels.snapToGrid}
            icon={<Magnet size={14} />}
            active={snapToGrid}
            aria-pressed={snapToGrid}
            unstyled={unstyled}
            className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
            onClick={onToggleSnapToGrid}
          />

          <span
            className={cx(!unstyled && 'kumi-canvas-dock-sep') || undefined}
            aria-hidden="true"
          />
          <IconButtonAdapter
            label={labels.undo}
            icon={<Undo2 size={14} />}
            disabled={!canUndo}
            unstyled={unstyled}
            className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
            onClick={onUndo}
          />
          <IconButtonAdapter
            label={labels.redo}
            icon={<Redo2 size={14} />}
            disabled={!canRedo}
            unstyled={unstyled}
            className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
            onClick={onRedo}
          />
        </>
      ) : null}

      <span className={cx(!unstyled && 'kumi-canvas-dock-sep') || undefined} aria-hidden="true" />

      {/* Zoom pill */}
      <div className={cx(!unstyled && 'kumi-canvas-zoom-group') || undefined}>
        <TooltipAdapter label={labels.zoomOut} unstyled={unstyled}>
          <button
            type="button"
            aria-label={labels.zoomOut}
            disabled={zoom <= minZoom + 0.001}
            className={cx(!unstyled && 'kumi-canvas-zoom-step') || undefined}
            onClick={onZoomOut}
          >
            <Minus size={13} />
          </button>
        </TooltipAdapter>

        <DropdownMenuAdapter
          items={zoomMenuItems}
          side="top"
          align="center"
          sideOffset={10}
          unstyled={unstyled}
          ariaLabel={labels.zoomLevel(zoomPercent)}
          trigger={
            <button
              type="button"
              aria-label={labels.zoomLevel(zoomPercent)}
              className={cx(!unstyled && 'kumi-canvas-zoom-value') || undefined}
            >
              <span>{zoomPercent}</span>
              <ChevronDown size={11} aria-hidden="true" />
            </button>
          }
        />

        <TooltipAdapter label={labels.zoomIn} unstyled={unstyled}>
          <button
            type="button"
            aria-label={labels.zoomIn}
            disabled={zoom >= maxZoom - 0.001}
            className={cx(!unstyled && 'kumi-canvas-zoom-step') || undefined}
            onClick={onZoomIn}
          >
            <Plus size={13} />
          </button>
        </TooltipAdapter>
      </div>

      <IconButtonAdapter
        label={labels.fitView}
        icon={<Maximize2 size={13.5} />}
        disabled={!hasNodes}
        unstyled={unstyled}
        className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
        onClick={onFitView}
      />

      <IconButtonAdapter
        label={labels.toggleMinimap}
        icon={<MapIcon size={14} />}
        active={showMinimap}
        aria-pressed={showMinimap}
        unstyled={unstyled}
        className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
        onClick={onToggleMinimap}
      />

      {extra ? (
        <>
          <span
            className={cx(!unstyled && 'kumi-canvas-dock-sep') || undefined}
            aria-hidden="true"
          />
          <div className={cx(!unstyled && 'kumi-canvas-dock-extra') || undefined}>{extra}</div>
        </>
      ) : null}
    </div>
  )
}
