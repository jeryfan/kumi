// Responsive FileViewer toolbar with filename/format badge, zoom/find/fullscreen/download controls, embedded auto-hide mode, and ResizeObserver overflow menu.
import {
  ChevronDown,
  Download,
  Expand,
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
  TooltipAdapter,
  type AdapterMenuItem
} from '../../adapters/index.js'
import { cx, mergeRefs } from '../../utils/index.js'
import type { ViewerToolbarProps } from './types.js'

export type { ViewerToolbarProps } from './types.js'

const COMPACT_TOOLBAR_BREAKPOINT = 540
const ZOOM_PRESETS: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 2]

export function ViewerToolbar({
  title,
  badge,
  variant = 'default',
  showTitle,
  showBadge,
  capabilities,
  zoom,
  minZoom = 0.1,
  maxZoom = 5,
  onZoomIn,
  onZoomOut,
  onZoomSelect,
  onFitWidth,
  onFitPage,
  onActualSize,
  onRotateClockwise,
  findOpen = false,
  onToggleFind,
  railOpen: _railOpen,
  hasRail: _hasRail,
  onToggleRail: _onToggleRail,
  fullscreenOpen = false,
  onToggleFullscreen,
  onDownload,
  pluginActions = [],
  toolbarStart,
  toolbarEnd,
  labels,
  unstyled = false,
  className,
  ref,
  ...rest
}: ViewerToolbarProps): ReactNode {
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const [compact, setCompact] = useState(false)

  const resolvedShowTitle = showTitle ?? variant !== 'embedded'
  const resolvedShowBadge = showBadge ?? variant !== 'embedded'
  const hasVisibleTitle = resolvedShowTitle && Boolean(title)
  const hasExplicitEmbeddedBadge = showBadge === true && Boolean(badge)
  const hasEmbeddedControls = Boolean(
    toolbarStart ||
    toolbarEnd ||
    capabilities?.zoom ||
    capabilities?.rotate ||
    capabilities?.find ||
    capabilities?.fullscreen ||
    onDownload ||
    pluginActions.length > 0 ||
    hasVisibleTitle ||
    hasExplicitEmbeddedBadge
  )
  const isHidden = variant === 'embedded' && !hasEmbeddedControls

  useEffect(() => {
    if (isHidden) {
      setCompact(false)
      return
    }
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
  }, [isHidden])

  const zoomPercent = `${Math.round(zoom * 100)}%`
  const zoomLabel = labels.zoom ?? 'Zoom'
  const zoomTriggerLabel = `${zoomLabel} (${zoomPercent})`

  const zoomMenuItems = useMemo<readonly AdapterMenuItem[]>(() => {
    const items: AdapterMenuItem[] = []
    if (onFitWidth) {
      items.push({
        id: 'kumi-zoom-fit-width',
        label: labels.fitWidth,
        icon: <FitWidthIcon size={14} />,
        onSelect: onFitWidth
      })
    }
    if (onFitPage) {
      items.push({
        id: 'kumi-zoom-fit-page',
        label: labels.fitPage,
        icon: <FitPageIcon size={14} />,
        onSelect: onFitPage
      })
    }
    if (items.length > 0) {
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
          if (preset === 1 && onActualSize) {
            onActualSize()
          } else {
            onZoomSelect?.(preset)
          }
        }
      })
    }
    return items
  }, [
    labels.fitPage,
    labels.fitWidth,
    maxZoom,
    minZoom,
    onActualSize,
    onFitPage,
    onFitWidth,
    onZoomSelect,
    zoom
  ])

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
    compact,
    explicitOverflowActions,
    labels.rotateClockwise,
    onRotateClockwise,
    primaryPluginActions
  ])

  if (isHidden) {
    return null
  }

  return (
    <div
      {...rest}
      ref={mergeRefs(toolbarRef, ref)}
      role="toolbar"
      aria-label={labels.toolbar}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="toolbar"
      data-variant={variant}
      data-compact={compact ? '' : undefined}
      className={cx(!unstyled && 'kumi-viewer-toolbar', className) || undefined}
    >
      <div
        data-slot="toolbar-start"
        className={cx(!unstyled && 'kumi-viewer-toolbar-start') || undefined}
      >
        {toolbarStart}
        {hasVisibleTitle && title ? (
          <span
            data-slot="title"
            title={title}
            className={cx(!unstyled && 'kumi-viewer-title') || undefined}
          >
            {title}
          </span>
        ) : null}
        {resolvedShowBadge && badge ? (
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
            aria-label={zoomLabel}
            data-slot="zoom-controls"
            className={cx(!unstyled && 'kumi-viewer-zoom-pill') || undefined}
          >
            <TooltipAdapter label={labels.zoomOut} disabled={zoom <= minZoom} unstyled={unstyled}>
              <button
                type="button"
                data-slot="zoom-out"
                aria-label={labels.zoomOut}
                disabled={zoom <= minZoom}
                className={cx(!unstyled && 'kumi-viewer-zoom-btn') || undefined}
                onClick={onZoomOut}
              >
                <Minus size={12} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </TooltipAdapter>
            <DropdownMenuAdapter
              ariaLabel={zoomLabel}
              items={zoomMenuItems}
              side="bottom"
              align="center"
              unstyled={unstyled}
              trigger={
                <button
                  type="button"
                  data-slot="zoom-level"
                  aria-label={zoomTriggerLabel}
                  title={zoomTriggerLabel}
                  className={cx(!unstyled && 'kumi-viewer-zoom-level') || undefined}
                >
                  <span>{zoomPercent}</span>
                  <ChevronDown size={11} strokeWidth={2} aria-hidden="true" />
                </button>
              }
            />
            <TooltipAdapter label={labels.zoomIn} disabled={zoom >= maxZoom} unstyled={unstyled}>
              <button
                type="button"
                data-slot="zoom-in"
                aria-label={labels.zoomIn}
                disabled={zoom >= maxZoom}
                className={cx(!unstyled && 'kumi-viewer-zoom-btn') || undefined}
                onClick={onZoomIn}
              >
                <Plus size={12} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </TooltipAdapter>
          </div>
        ) : null}
      </div>

      <div
        data-slot="toolbar-end"
        className={cx(!unstyled && 'kumi-viewer-toolbar-end') || undefined}
      >
        {!compact && capabilities?.zoom && onFitWidth ? (
          <IconButtonAdapter
            label={labels.fitWidth}
            icon={<FitWidthIcon size={15} />}
            unstyled={unstyled}
            onClick={onFitWidth}
          />
        ) : null}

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
            icon={fullscreenOpen ? <Minimize2 size={15} /> : <Expand size={15} />}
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

function FitWidthIcon({ size = 15 }: { readonly size?: number }): ReactNode {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 5v14" opacity="0.65" />
      <path d="M20 5v14" opacity="0.65" />
      <path d="M7.5 12h9" />
      <path d="M10 9.5 7.5 12 10 14.5" />
      <path d="M14 9.5 16.5 12 14 14.5" />
    </svg>
  )
}

function FitPageIcon({ size = 15 }: { readonly size?: number }): ReactNode {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2.5" strokeDasharray="3 2.5" opacity="0.65" />
      <rect x="7" y="7.5" width="10" height="9" rx="1.5" />
    </svg>
  )
}
