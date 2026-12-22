// Responsive FileViewer toolbar with filename/format badge, zoom/find/rail/fullscreen/download controls, and ResizeObserver overflow menu.
import {
  ChevronDown,
  Download,
  Maximize2,
  Minimize2,
  Minus,
  MoreHorizontal,
  Plus,
  RotateCw,
  Search
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  DropdownMenuAdapter,
  IconButtonAdapter,
  type AdapterMenuItem
} from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import type { FileViewerLabels, ViewerCapabilities, ViewerToolbarAction } from './types.js'

export interface ViewerToolbarProps {
  readonly title?: string
  readonly badge?: string
  readonly capabilities?: ViewerCapabilities
  readonly zoom: number
  readonly minZoom?: number
  readonly maxZoom?: number
  readonly onZoomIn?: () => void
  readonly onZoomOut?: () => void
  readonly onZoomSelect?: (zoom: number) => void
  readonly onFitWidth?: () => void
  readonly onFitPage?: () => void
  readonly onActualSize?: () => void
  readonly onRotateClockwise?: () => void
  readonly findOpen?: boolean
  readonly onToggleFind?: () => void
  readonly railOpen?: boolean
  readonly hasRail?: boolean
  readonly onToggleRail?: () => void
  readonly fullscreenOpen?: boolean
  readonly onToggleFullscreen?: () => void
  readonly onDownload?: () => void
  readonly pluginActions?: readonly ViewerToolbarAction[]
  readonly toolbarStart?: ReactNode
  readonly toolbarEnd?: ReactNode
  readonly labels: FileViewerLabels
  readonly unstyled?: boolean
  readonly className?: string
}

const COMPACT_TOOLBAR_BREAKPOINT = 540
const ZOOM_PRESETS: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 2]

function FitPageIcon({ size = 15 }: { readonly size?: number }): ReactNode {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8" />
      <path d="M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8" />
      <path d="M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16" />
      <path d="M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <rect x="8" y="6.5" width="8" height="11" rx="1" />
    </svg>
  )
}

export function ViewerToolbar({
  title,
  badge,
  capabilities,
  zoom,
  minZoom = 0.25,
  maxZoom = 5,
  onZoomIn,
  onZoomOut,
  onZoomSelect,
  onFitPage,
  onActualSize,
  onRotateClockwise,
  findOpen = false,
  onToggleFind,
  fullscreenOpen = false,
  onToggleFullscreen,
  onDownload,
  pluginActions = [],
  toolbarStart,
  toolbarEnd,
  labels,
  unstyled = false,
  className
}: ViewerToolbarProps): ReactNode {
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const el = toolbarRef.current
    if (!el || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0
      if (width > 0) {
        setCompact(width < COMPACT_TOOLBAR_BREAKPOINT)
      }
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [])

  const zoomPercent = `${Math.round(zoom * 100)}%`

  const zoomMenuItems = useMemo<readonly AdapterMenuItem[]>(() => {
    const items: AdapterMenuItem[] = []
    if (onFitPage) {
      items.push({
        id: 'kumi-zoom-fit-page',
        label: labels.fitPage,
        icon: <FitPageIcon size={14} />,
        onSelect: onFitPage
      })
      items.push({ type: 'separator', id: 'kumi-zoom-sep' })
    }
    for (const preset of ZOOM_PRESETS) {
      if (preset < minZoom || preset > maxZoom) {
        continue
      }
      const label = `${Math.round(preset * 100)}%`
      items.push({
        id: `kumi-zoom-${Math.round(preset * 100)}`,
        label,
        active: Math.abs(zoom - preset) < 0.015,
        onSelect: () => {
          if (onZoomSelect) {
            onZoomSelect(preset)
          } else if (preset === 1) {
            onActualSize?.()
          }
        }
      })
    }
    return items
  }, [labels.fitPage, maxZoom, minZoom, onActualSize, onFitPage, onZoomSelect, zoom])

  const primaryPluginActions = useMemo(
    () => pluginActions.filter((action) => action.priority !== 'overflow'),
    [pluginActions]
  )
  const explicitOverflowActions = useMemo(
    () => pluginActions.filter((action) => action.priority === 'overflow'),
    [pluginActions]
  )

  const inlinePluginActions = compact ? [] : primaryPluginActions

  const overflowItems = useMemo<readonly AdapterMenuItem[]>(() => {
    const items: AdapterMenuItem[] = []

    if (compact) {
      if (capabilities?.zoom && onFitPage) {
        items.push({
          id: 'kumi-fit-page',
          label: labels.fitPage,
          icon: <FitPageIcon size={14} />,
          onSelect: onFitPage
        })
      }
      if (capabilities?.rotate && onRotateClockwise) {
        items.push({
          id: 'kumi-rotate',
          label: labels.rotateClockwise,
          icon: <RotateCw size={14} />,
          onSelect: onRotateClockwise
        })
      }
      for (const action of primaryPluginActions) {
        items.push({
          id: action.id,
          label: action.label,
          icon: action.icon,
          active: action.active,
          disabled: action.disabled,
          onSelect: action.onSelect
        })
      }
    }

    if (items.length > 0 && explicitOverflowActions.length > 0) {
      items.push({ type: 'separator', id: 'kumi-overflow-sep' })
    }

    for (const action of explicitOverflowActions) {
      items.push({
        id: action.id,
        label: action.label,
        icon: action.icon,
        active: action.active,
        disabled: action.disabled,
        onSelect: action.onSelect
      })
    }

    return items
  }, [
    capabilities?.rotate,
    capabilities?.zoom,
    compact,
    explicitOverflowActions,
    labels.fitPage,
    labels.rotateClockwise,
    onFitPage,
    onRotateClockwise,
    primaryPluginActions
  ])

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label={labels.toolbar}
      data-slot="toolbar"
      data-compact={compact ? '' : undefined}
      className={cx(!unstyled && 'kumi-viewer-toolbar', className) || undefined}
    >
      <div
        data-slot="toolbar-start"
        className={cx(!unstyled && 'kumi-viewer-toolbar-start') || undefined}
      >
        {toolbarStart}
        {title ? (
          <span
            data-slot="title"
            title={title}
            className={cx(!unstyled && 'kumi-viewer-title') || undefined}
          >
            {title}
          </span>
        ) : null}
        {badge ? (
          <span data-slot="badge" className={cx(!unstyled && 'kumi-viewer-badge') || undefined}>
            {badge}
          </span>
        ) : null}
      </div>

      <div
        data-slot="toolbar-center"
        className={cx(!unstyled && 'kumi-viewer-toolbar-center') || undefined}
      >
        {capabilities?.zoom ? (
          <div
            role="group"
            aria-label={labels.actualSize}
            data-slot="zoom-controls"
            className={cx(!unstyled && 'kumi-viewer-zoom-pill') || undefined}
          >
            <button
              type="button"
              data-slot="zoom-out"
              aria-label={labels.zoomOut}
              title={labels.zoomOut}
              disabled={zoom <= minZoom}
              className={cx(!unstyled && 'kumi-viewer-zoom-btn') || undefined}
              onClick={onZoomOut}
            >
              <Minus size={12} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <DropdownMenuAdapter
              ariaLabel={labels.actualSize}
              items={zoomMenuItems}
              side="bottom"
              align="center"
              unstyled={unstyled}
              trigger={
                <button
                  type="button"
                  data-slot="zoom-level"
                  aria-label={labels.actualSize}
                  title={labels.actualSize}
                  className={cx(!unstyled && 'kumi-viewer-zoom-level') || undefined}
                >
                  <span>{zoomPercent}</span>
                  <ChevronDown size={11} strokeWidth={2} aria-hidden="true" />
                </button>
              }
            />
            <button
              type="button"
              data-slot="zoom-in"
              aria-label={labels.zoomIn}
              title={labels.zoomIn}
              disabled={zoom >= maxZoom}
              className={cx(!unstyled && 'kumi-viewer-zoom-btn') || undefined}
              onClick={onZoomIn}
            >
              <Plus size={12} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      <div
        data-slot="toolbar-end"
        className={cx(!unstyled && 'kumi-viewer-toolbar-end') || undefined}
      >
        {!compact && capabilities?.zoom && onFitPage ? (
          <IconButtonAdapter
            label={labels.fitPage}
            icon={<FitPageIcon size={15} />}
            unstyled={unstyled}
            onClick={onFitPage}
          />
        ) : null}

        {!compact && capabilities?.rotate && onRotateClockwise ? (
          <IconButtonAdapter
            label={labels.rotateClockwise}
            icon={<RotateCw size={15} />}
            unstyled={unstyled}
            onClick={onRotateClockwise}
          />
        ) : null}

        {capabilities?.find && onToggleFind ? (
          <IconButtonAdapter
            label={labels.find}
            icon={<Search size={15} />}
            active={findOpen}
            aria-pressed={findOpen}
            unstyled={unstyled}
            onClick={onToggleFind}
          />
        ) : null}

        {inlinePluginActions.map((action) => (
          <IconButtonAdapter
            key={action.id}
            label={action.label}
            icon={action.icon ?? <span>{action.label.slice(0, 2)}</span>}
            active={action.active}
            aria-pressed={action.active}
            disabled={action.disabled}
            unstyled={unstyled}
            onClick={action.onSelect}
          />
        ))}

        {capabilities?.fullscreen && onToggleFullscreen ? (
          <IconButtonAdapter
            label={fullscreenOpen ? labels.exitFullscreen : labels.fullscreen}
            icon={fullscreenOpen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            active={fullscreenOpen}
            aria-pressed={fullscreenOpen}
            unstyled={unstyled}
            onClick={onToggleFullscreen}
          />
        ) : null}

        {onDownload ? (
          <IconButtonAdapter
            label={labels.download}
            icon={<Download size={15} />}
            unstyled={unstyled}
            onClick={onDownload}
          />
        ) : null}

        {overflowItems.length > 0 ? (
          <DropdownMenuAdapter
            ariaLabel={labels.moreActions}
            items={overflowItems}
            unstyled={unstyled}
            trigger={
              <IconButtonAdapter
                label={labels.moreActions}
                icon={<MoreHorizontal size={15} />}
                showTooltip={false}
                unstyled={unstyled}
              />
            }
          />
        ) : null}

        {toolbarEnd}
      </div>
    </div>
  )
}
