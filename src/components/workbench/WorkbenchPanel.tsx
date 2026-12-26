// Auxiliary workbench panel chrome with pixel-aligned 40px header, optional icon/title/badge/tabs/actions/close button, scrollable body, and footer.
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButtonAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { useWorkbench } from './context.js'
import type { WorkbenchPanelLabels, WorkbenchPanelProps } from './types.js'

export const DEFAULT_WORKBENCH_PANEL_LABELS: WorkbenchPanelLabels = {
  panel: 'Panel',
  close: 'Close panel'
}

export function WorkbenchPanel({
  title,
  icon,
  badge,
  tabs,
  actions,
  header,
  footer,
  onClose,
  closeLabel,
  ariaLabel,
  labels,
  unstyled: propUnstyled,
  className,
  classNames,
  ref,
  children,
  ...rest
}: WorkbenchPanelProps): ReactNode {
  const { density } = useKumi()
  const shellContext = useWorkbench()
  const unstyled = propUnstyled ?? shellContext.unstyled

  const resolvedAriaLabel =
    rest['aria-label'] ??
    ariaLabel ??
    labels?.panel ??
    (rest['aria-labelledby']
      ? undefined
      : typeof title === 'string' && title.trim().length > 0
        ? title
        : DEFAULT_WORKBENCH_PANEL_LABELS.panel)
  const resolvedCloseLabel = closeLabel ?? labels?.close ?? DEFAULT_WORKBENCH_PANEL_LABELS.close

  const hasCustomHeader = hasRenderableNode(header)
  const hasIcon = hasRenderableNode(icon)
  const hasTitle = hasRenderableNode(title)
  const hasBadge = hasRenderableNode(badge)
  const hasTabs = hasRenderableNode(tabs)
  const hasActions = hasRenderableNode(actions)
  const hasClose = typeof onClose === 'function'
  const hasHeaderStart = hasIcon || hasTitle || hasBadge
  const hasHeaderTrailing = hasActions || hasClose
  const hasStructuredHeader = hasHeaderStart || hasTabs || hasHeaderTrailing
  const showHeader = hasCustomHeader || hasStructuredHeader
  const hasFooter = hasRenderableNode(footer)

  return (
    <section
      {...rest}
      ref={ref}
      aria-label={resolvedAriaLabel}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density === 'compact' ? 'compact' : undefined}
      data-slot="panel"
      className={cx(!unstyled && 'kumi-workbench-panel', classNames?.root, className) || undefined}
    >
      {showHeader ? (
        <div
          data-slot="panel-header"
          data-has-tabs={hasTabs && !hasCustomHeader ? '' : undefined}
          className={
            cx(!unstyled && 'kumi-workbench-panel-header', classNames?.header) || undefined
          }
        >
          {hasCustomHeader ? (
            header
          ) : (
            <>
              {hasHeaderStart ? (
                <div
                  data-slot="panel-header-start"
                  className={
                    cx(!unstyled && 'kumi-workbench-panel-header-start', classNames?.headerStart) ||
                    undefined
                  }
                >
                  {hasIcon ? (
                    <span
                      aria-hidden="true"
                      data-slot="panel-icon"
                      className={
                        cx(!unstyled && 'kumi-workbench-panel-icon', classNames?.icon) || undefined
                      }
                    >
                      {icon}
                    </span>
                  ) : null}

                  {hasTitle ? (
                    <span
                      data-slot="panel-title"
                      className={
                        cx(!unstyled && 'kumi-workbench-panel-title', classNames?.title) ||
                        undefined
                      }
                    >
                      {title}
                    </span>
                  ) : null}

                  {hasBadge ? (
                    <span
                      data-slot="panel-badge"
                      className={
                        cx(!unstyled && 'kumi-workbench-panel-badge', classNames?.badge) ||
                        undefined
                      }
                    >
                      {badge}
                    </span>
                  ) : null}
                </div>
              ) : null}

              {hasTabs ? (
                <div
                  data-slot="panel-tabs"
                  className={
                    cx(!unstyled && 'kumi-workbench-panel-tabs', classNames?.tabs) || undefined
                  }
                >
                  {tabs}
                </div>
              ) : null}

              {hasHeaderTrailing ? (
                <div
                  data-slot="panel-actions"
                  className={
                    cx(!unstyled && 'kumi-workbench-panel-actions', classNames?.actions) ||
                    undefined
                  }
                >
                  {actions}
                  {hasClose ? (
                    <IconButtonAdapter
                      label={resolvedCloseLabel}
                      icon={<X size={14} strokeWidth={1.75} aria-hidden="true" />}
                      unstyled={unstyled}
                      data-slot="panel-close"
                      className={
                        cx(!unstyled && 'kumi-workbench-panel-close', classNames?.closeButton) ||
                        undefined
                      }
                      onClick={onClose}
                    />
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      <div
        data-slot="panel-body"
        className={cx(!unstyled && 'kumi-workbench-panel-body', classNames?.body) || undefined}
      >
        {children}
      </div>

      {hasFooter ? (
        <div
          data-slot="panel-footer"
          className={
            cx(!unstyled && 'kumi-workbench-panel-footer', classNames?.footer) || undefined
          }
        >
          {footer}
        </div>
      ) : null}
    </section>
  )
}
