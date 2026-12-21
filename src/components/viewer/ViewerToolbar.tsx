// Responsive FileViewer toolbar with filename/format badge, zoom/find/rail/fullscreen/download controls, and ResizeObserver overflow menu.
import {
  Download,
  Expand,
  LayoutGrid,
  ListTree,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  MoveHorizontal,
  RotateCw,
  Scan,
  Search,
  ZoomIn,
  ZoomOut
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

export function ViewerToolbar({
  title,
  badge,
  capabilities,
  zoom,
  minZoom = 0.25,
  maxZoom = 5,
  onZoomIn,
  onZoomOut,
  onFitWidth,
  onFitPage,
  onActualSize,
  onRotateClockwise,
  findOpen = false,
  onToggleFind,
  railOpen = false,
  hasRail = false,
  onToggleRail,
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

  const showRailToggle = Boolean(onToggleRail && hasRail)
  const railLabel = capabilities?.thumbnails ? labels.toggleThumbnails : labels.toggleOutline
  const railIcon = capabilities?.thumbnails ? <LayoutGrid size={15} /> : <ListTree size={15} />

  const zoomPercent = `${Math.round(zoom * 100)}%`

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
      if (capabilities?.zoom) {
        if (onFitWidth) {
          items.push({
            id: 'kumi-fit-width',
            label: labels.fitWidth,
            icon: <MoveHorizontal size={14} />,
            onSelect: onFitWidth
          })
        }
        if (onFitPage) {
          items.push({
            id: 'kumi-fit-page',
            label: labels.fitPage,
            icon: <Expand size={14} />,
            onSelect: onFitPage
          })
        }
        if (onActualSize) {
          items.push({
            id: 'kumi-actual-size',
            label: labels.actualSize,
            icon: <Scan size={14} />,
            onSelect: onActualSize
          })
        }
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
    labels.actualSize,
    labels.fitPage,
    labels.fitWidth,
    labels.rotateClockwise,
    onActualSize,
    onFitPage,
    onFitWidth,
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
        {showRailToggle ? (
          <IconButtonAdapter
            label={railLabel}
            icon={railIcon}
            active={railOpen}
            aria-pressed={railOpen}
            unstyled={unstyled}
            onClick={onToggleRail}
          />
        ) : null}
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
          <>
            <IconButtonAdapter
              label={labels.zoomOut}
              icon={<ZoomOut size={15} />}
              disabled={zoom <= minZoom}
              unstyled={unstyled}
              onClick={onZoomOut}
            />
            <span
              data-slot="zoom-level"
              className={cx(!unstyled && 'kumi-viewer-zoom-level') || undefined}
            >
              {zoomPercent}
            </span>
            <IconButtonAdapter
              label={labels.zoomIn}
              icon={<ZoomIn size={15} />}
              disabled={zoom >= maxZoom}
              unstyled={unstyled}
              onClick={onZoomIn}
            />
          </>
        ) : null}
      </div>

      <div
        data-slot="toolbar-end"
        className={cx(!unstyled && 'kumi-viewer-toolbar-end') || undefined}
      >
        {!compact && capabilities?.zoom ? (
          <>
            {onFitWidth ? (
              <IconButtonAdapter
                label={labels.fitWidth}
                icon={<MoveHorizontal size={15} />}
                unstyled={unstyled}
                onClick={onFitWidth}
              />
            ) : null}
            {onFitPage ? (
              <IconButtonAdapter
                label={labels.fitPage}
                icon={<Expand size={15} />}
                unstyled={unstyled}
                onClick={onFitPage}
              />
            ) : null}
            {onActualSize ? (
              <IconButtonAdapter
                label={labels.actualSize}
                icon={<Scan size={15} />}
                unstyled={unstyled}
                onClick={onActualSize}
              />
            ) : null}
          </>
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
