// Floating frosted bottom dock for @jeryfan/kumi/workflow (mode, searchable node picker, find node, auto-layout, snap, undo/redo, zoom, minimap).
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
  Search,
  StickyNote,
  Undo2,
  Users,
  Workflow,
  X
} from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  DropdownMenuAdapter,
  IconButtonAdapter,
  PopoverAdapter,
  TooltipAdapter,
  type AdapterMenuItem
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { CanvasNodePicker } from './CanvasNodePicker.js'
import type {
  WorkflowControlsLayout,
  WorkflowInteractionMode,
  WorkflowLabels,
  WorkflowNode,
  WorkflowNodeCatalogItem,
  WorkflowSlot
} from './types.js'

const ZOOM_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const

export interface CanvasControlsProps {
  readonly layout?: WorkflowControlsLayout
  readonly interactionMode: WorkflowInteractionMode
  readonly onInteractionModeChange: (mode: WorkflowInteractionMode) => void
  readonly nodes: readonly WorkflowNode[]
  readonly catalog: readonly WorkflowNodeCatalogItem[]
  readonly enableNotes: boolean
  readonly onAddNode: (item: WorkflowNodeCatalogItem) => void
  readonly onAddNote: () => void
  readonly onFocusNode: (nodeId: string) => void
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
  readonly minimapNode?: ReactNode
  readonly hasCollaborators?: boolean
  readonly showCollaboratorCursors?: boolean
  readonly onToggleCollaboratorCursors?: () => void
  readonly readOnly: boolean
  readonly hasNodes: boolean
  readonly extra?: ReactNode
  readonly labels: WorkflowLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<WorkflowSlot, string>>
}

export function CanvasControls({
  layout = 'dock',
  interactionMode,
  onInteractionModeChange,
  nodes,
  catalog,
  enableNotes,
  onAddNode,
  onAddNote,
  onFocusNode,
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
  minimapNode,
  hasCollaborators = false,
  showCollaboratorCursors = true,
  onToggleCollaboratorCursors,
  readOnly,
  hasNodes,
  extra,
  labels,
  unstyled,
  classNames
}: CanvasControlsProps): ReactNode {
  const { dir } = useKumi()
  const railSide = dir === 'rtl' ? 'left' : 'right'
  const zoomPercent = `${Math.round(zoom * 100)}%`
  const jumpListId = useId()
  const [jumpOpen, setJumpOpen] = useState(false)
  const [jumpQuery, setJumpQuery] = useState('')
  const [jumpActiveIndex, setJumpActiveIndex] = useState(0)
  const jumpInputRef = useRef<HTMLInputElement | null>(null)
  const jumpListRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!jumpOpen) return
    const frame = window.requestAnimationFrame(() => {
      jumpInputRef.current?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [jumpOpen])

  const filteredNodes = useMemo(() => {
    const q = jumpQuery.trim().toLowerCase()
    if (!q) return nodes
    return nodes.filter((node) => {
      const hay = `${node.title} ${node.subtitle ?? ''} ${node.type} ${node.id}`.toLowerCase()
      return hay.includes(q)
    })
  }, [nodes, jumpQuery])

  const clampedJumpIndex =
    filteredNodes.length > 0 ? Math.min(jumpActiveIndex, filteredNodes.length - 1) : -1
  const jumpActiveOptionId =
    clampedJumpIndex >= 0 ? `${jumpListId}-opt-${clampedJumpIndex}` : undefined

  useEffect(() => {
    if (!jumpOpen || !jumpActiveOptionId) return
    const el = jumpListRef.current?.querySelector<HTMLElement>(`[id="${jumpActiveOptionId}"]`)
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [jumpOpen, jumpActiveOptionId])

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

  const showAddButton = !readOnly && (catalog.length > 0 || enableNotes)

  const jumpPopover = (side: 'top' | 'right' | 'left') => (
    <PopoverAdapter
      open={jumpOpen}
      onOpenChange={(nextOpen) => {
        setJumpOpen(nextOpen)
        if (!nextOpen) {
          setJumpQuery('')
          setJumpActiveIndex(0)
        }
      }}
      side={side}
      align={side === 'top' ? 'center' : 'start'}
      sideOffset={10}
      unstyled={unstyled}
      ariaLabel={labels.findNode}
      popupClassName={cx(!unstyled && 'kumi-canvas-node-picker') || undefined}
      trigger={
        <IconButtonAdapter
          label={labels.findNode}
          icon={<Search size={side === 'top' ? 13.5 : 14} />}
          disabled={!hasNodes}
          active={jumpOpen}
          unstyled={unstyled}
          className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
        />
      }
    >
      <div
        className={cx(!unstyled && 'kumi-canvas-node-picker-inner') || undefined}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className={cx(!unstyled && 'kumi-canvas-node-picker-search') || undefined}>
          <Search
            size={13}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-canvas-node-picker-search-icon') || undefined}
          />
          <input
            ref={jumpInputRef}
            type="text"
            role="combobox"
            aria-expanded={jumpOpen}
            aria-controls={jumpListId}
            aria-activedescendant={jumpActiveOptionId}
            aria-autocomplete="list"
            value={jumpQuery}
            placeholder={labels.searchNodes}
            aria-label={labels.findNode}
            className={cx(!unstyled && 'kumi-canvas-node-picker-input') || undefined}
            onChange={(event) => {
              setJumpQuery(event.target.value)
              setJumpActiveIndex(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                if (filteredNodes.length > 0) {
                  setJumpActiveIndex((prev) => (prev + 1) % filteredNodes.length)
                }
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                if (filteredNodes.length > 0) {
                  setJumpActiveIndex(
                    (prev) => (prev - 1 + filteredNodes.length) % filteredNodes.length
                  )
                }
              } else if (event.key === 'Home') {
                event.preventDefault()
                if (filteredNodes.length > 0) setJumpActiveIndex(0)
              } else if (event.key === 'End') {
                event.preventDefault()
                if (filteredNodes.length > 0) setJumpActiveIndex(filteredNodes.length - 1)
              } else if (event.key === 'Escape') {
                event.stopPropagation()
                if (jumpQuery) setJumpQuery('')
                else setJumpOpen(false)
              } else if (event.key === 'Enter' && clampedJumpIndex >= 0) {
                const chosen = filteredNodes[clampedJumpIndex]
                if (chosen) {
                  event.preventDefault()
                  onFocusNode(chosen.id)
                  setJumpOpen(false)
                  setJumpQuery('')
                  setJumpActiveIndex(0)
                }
              }
            }}
          />
          {jumpQuery ? (
            <button
              type="button"
              aria-label={labels.clearSearch}
              className={cx(!unstyled && 'kumi-canvas-node-picker-clear') || undefined}
              onClick={() => {
                setJumpQuery('')
                setJumpActiveIndex(0)
                jumpInputRef.current?.focus()
              }}
            >
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div
          ref={jumpListRef}
          id={jumpListId}
          role="listbox"
          aria-label={labels.findNode}
          className={cx(!unstyled && 'kumi-canvas-node-picker-list') || undefined}
        >
          {filteredNodes.length === 0 ? (
            <div className={cx(!unstyled && 'kumi-canvas-node-picker-empty') || undefined}>
              {labels.noMatchingNodes}
            </div>
          ) : (
            filteredNodes.map((node, idx) => {
              const isActive = idx === clampedJumpIndex
              return (
                <button
                  key={node.id}
                  id={`${jumpListId}-opt-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  data-active={isActive ? '' : undefined}
                  data-tone={node.tone ?? 'neutral'}
                  className={cx(!unstyled && 'kumi-canvas-node-picker-item') || undefined}
                  onMouseEnter={() => setJumpActiveIndex(idx)}
                  onClick={() => {
                    onFocusNode(node.id)
                    setJumpOpen(false)
                    setJumpQuery('')
                    setJumpActiveIndex(0)
                  }}
                >
                  <span
                    className={cx(!unstyled && 'kumi-canvas-node-picker-icon') || undefined}
                    aria-hidden="true"
                  >
                    {node.variant === 'note' ? (
                      <StickyNote size={13} aria-hidden="true" />
                    ) : (
                      node.icon
                    )}
                  </span>
                  <span className={cx(!unstyled && 'kumi-canvas-node-picker-text') || undefined}>
                    <span className={cx(!unstyled && 'kumi-canvas-node-picker-label') || undefined}>
                      {node.title}
                    </span>
                    {node.subtitle ? (
                      <span
                        className={cx(!unstyled && 'kumi-canvas-node-picker-desc') || undefined}
                      >
                        {node.subtitle}
                      </span>
                    ) : null}
                  </span>
                </button>
              )
            })
          )}
        </div>
      </div>
    </PopoverAdapter>
  )

  const cursorToggleButton =
    hasCollaborators && onToggleCollaboratorCursors ? (
      <IconButtonAdapter
        label={
          showCollaboratorCursors ? labels.hideCollaboratorCursors : labels.showCollaboratorCursors
        }
        icon={<Users size={13.5} />}
        active={showCollaboratorCursors}
        aria-pressed={showCollaboratorCursors}
        unstyled={unstyled}
        className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
        onClick={onToggleCollaboratorCursors}
      />
    ) : null

  if (layout === 'rail') {
    return (
      <>
        {/* Left Vertical Operator Rail */}
        <div
          role="toolbar"
          aria-orientation="vertical"
          aria-label={labels.canvasRegion}
          data-slot="controls"
          data-layout="rail"
          className={cx(!unstyled && 'kumi-canvas-rail', classNames?.controls) || undefined}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {showAddButton ? (
            <div className={cx(!unstyled && 'kumi-canvas-rail-group') || undefined}>
              <CanvasNodePicker
                catalog={catalog}
                side={railSide}
                align="start"
                sideOffset={10}
                title={labels.addNode}
                searchPlaceholder={labels.searchNodes}
                clearSearchLabel={labels.clearSearch}
                defaultCategoryLabel={labels.defaultNodeCategory}
                noteCategoryLabel={labels.noteCategory}
                containerBadgeLabel={labels.containerSubflow}
                emptyText={labels.noMatchingNodes}
                showNoteAction={false}
                onSelectNode={onAddNode}
                unstyled={unstyled}
                ariaLabel={labels.addNode}
                trigger={
                  <IconButtonAdapter
                    label={labels.addNode}
                    icon={<Plus size={15} strokeWidth={2.2} />}
                    unstyled={unstyled}
                    className={cx(!unstyled && 'kumi-canvas-rail-add-btn') || undefined}
                  />
                }
              />
              {enableNotes ? (
                <IconButtonAdapter
                  label={labels.addStickyNote}
                  icon={<StickyNote size={14.5} />}
                  unstyled={unstyled}
                  className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
                  onClick={onAddNote}
                />
              ) : null}
            </div>
          ) : null}

          <div className={cx(!unstyled && 'kumi-canvas-rail-group') || undefined}>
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

          <div className={cx(!unstyled && 'kumi-canvas-rail-group') || undefined}>
            {jumpPopover(railSide)}
            {!readOnly ? (
              <>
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
              </>
            ) : null}
          </div>

          {extra ? (
            <div className={cx(!unstyled && 'kumi-canvas-rail-group') || undefined}>{extra}</div>
          ) : null}
        </div>

        {/* Bottom-Left Operator Bar (Minimap stacked above Zoom + Undo/Redo) */}
        <div
          className={cx(!unstyled && 'kumi-canvas-bottom-left') || undefined}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {minimapNode ? (
            <div className={cx(!unstyled && 'kumi-canvas-rail-minimap-wrap') || undefined}>
              {minimapNode}
            </div>
          ) : null}

          <div className={cx(!unstyled && 'kumi-canvas-bottom-left-row') || undefined}>
            {/* Zoom + Minimap + Fit View pill */}
            <div className={cx(!unstyled && 'kumi-canvas-rail-pill') || undefined}>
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
                align="start"
                sideOffset={8}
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

              <span
                className={cx(!unstyled && 'kumi-canvas-dock-sep') || undefined}
                aria-hidden="true"
              />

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
                icon={<MapIcon size={13.5} />}
                active={showMinimap}
                aria-pressed={showMinimap}
                unstyled={unstyled}
                className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
                onClick={onToggleMinimap}
              />

              {cursorToggleButton}
            </div>

            {/* Undo / Redo pill */}
            {!readOnly ? (
              <div className={cx(!unstyled && 'kumi-canvas-rail-pill') || undefined}>
                <IconButtonAdapter
                  label={labels.undo}
                  icon={<Undo2 size={13.5} />}
                  disabled={!canUndo}
                  unstyled={unstyled}
                  className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
                  onClick={onUndo}
                />
                <IconButtonAdapter
                  label={labels.redo}
                  icon={<Redo2 size={13.5} />}
                  disabled={!canRedo}
                  unstyled={unstyled}
                  className={cx(!unstyled && 'kumi-canvas-dock-btn') || undefined}
                  onClick={onRedo}
                />
              </div>
            ) : null}
          </div>
        </div>
      </>
    )
  }

  return (
    <div
      role="toolbar"
      aria-label={labels.canvasRegion}
      data-slot="controls"
      data-layout="dock"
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

      {showAddButton ? (
        <>
          <span
            className={cx(!unstyled && 'kumi-canvas-dock-sep') || undefined}
            aria-hidden="true"
          />
          <CanvasNodePicker
            catalog={catalog}
            side="top"
            align="center"
            sideOffset={10}
            searchPlaceholder={labels.searchNodes}
            clearSearchLabel={labels.clearSearch}
            defaultCategoryLabel={labels.defaultNodeCategory}
            noteCategoryLabel={labels.noteCategory}
            containerBadgeLabel={labels.containerSubflow}
            emptyText={labels.noMatchingNodes}
            showNoteAction={enableNotes}
            noteActionLabel={labels.addStickyNote}
            noteActionDescription={labels.addStickyNoteDescription}
            onSelectNode={onAddNode}
            onAddNote={onAddNote}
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

      {/* Jump to Node Quick Search */}
      {jumpPopover('top')}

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

      {cursorToggleButton}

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
