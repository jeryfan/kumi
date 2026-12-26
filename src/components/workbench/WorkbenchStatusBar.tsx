// Full-width desktop workbench status bar with leading, center, and trailing regions plus styled inline item and button helpers.
import { createContext, useContext, type ReactNode } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx, hasRenderableNode } from '../../utils/index.js'
import { useWorkbench } from './context.js'
import type {
  WorkbenchStatusBarButtonProps,
  WorkbenchStatusBarItemProps,
  WorkbenchStatusBarLabels,
  WorkbenchStatusBarProps
} from './types.js'

const StatusBarUnstyledContext = createContext<boolean | undefined>(undefined)

export const DEFAULT_WORKBENCH_STATUS_BAR_LABELS: WorkbenchStatusBarLabels = {
  statusBar: 'Status bar'
}

export function WorkbenchStatusBar({
  leading,
  center,
  trailing,
  ariaLabel,
  labels,
  unstyled: propUnstyled,
  className,
  classNames,
  ref,
  role = 'contentinfo',
  ...rest
}: WorkbenchStatusBarProps): ReactNode {
  const { density } = useKumi()
  const shellContext = useWorkbench()
  const unstyled = propUnstyled ?? shellContext.unstyled

  const resolvedAriaLabel =
    rest['aria-label'] ??
    ariaLabel ??
    labels?.statusBar ??
    DEFAULT_WORKBENCH_STATUS_BAR_LABELS.statusBar

  const hasLeading = hasRenderableNode(leading)
  const hasCenter = hasRenderableNode(center)
  const hasTrailing = hasRenderableNode(trailing)

  return (
    <StatusBarUnstyledContext value={unstyled}>
      <footer
        {...rest}
        ref={ref}
        role={role}
        aria-label={resolvedAriaLabel}
        data-kumi-scope={unstyled ? undefined : ''}
        data-kumi-density={density === 'compact' ? 'compact' : undefined}
        data-slot="status-bar"
        className={
          cx(!unstyled && 'kumi-workbench-statusbar', classNames?.root, className) || undefined
        }
      >
        {hasLeading ? (
          <div
            data-slot="status-bar-leading"
            className={
              cx(!unstyled && 'kumi-workbench-statusbar-leading', classNames?.leading) || undefined
            }
          >
            {leading}
          </div>
        ) : null}

        {hasCenter ? (
          <div
            data-slot="status-bar-center"
            className={
              cx(!unstyled && 'kumi-workbench-statusbar-center', classNames?.center) || undefined
            }
          >
            {center}
          </div>
        ) : null}

        {hasTrailing ? (
          <div
            data-slot="status-bar-trailing"
            className={
              cx(!unstyled && 'kumi-workbench-statusbar-trailing', classNames?.trailing) ||
              undefined
            }
          >
            {trailing}
          </div>
        ) : null}
      </footer>
    </StatusBarUnstyledContext>
  )
}

export function WorkbenchStatusBarItem({
  icon,
  tone = 'default',
  unstyled: propUnstyled,
  className,
  ref,
  children,
  ...rest
}: WorkbenchStatusBarItemProps): ReactNode {
  const shellContext = useWorkbench()
  const statusBarUnstyled = useContext(StatusBarUnstyledContext)
  const unstyled = propUnstyled ?? statusBarUnstyled ?? shellContext.unstyled
  const hasIcon = hasRenderableNode(icon)

  return (
    <span
      {...rest}
      ref={ref}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="status-bar-item"
      data-tone={tone === 'default' ? undefined : tone}
      className={cx(!unstyled && 'kumi-workbench-statusbar-item', className) || undefined}
    >
      {hasIcon ? (
        <span
          aria-hidden="true"
          data-slot="status-bar-item-icon"
          className={cx(!unstyled && 'kumi-workbench-statusbar-item-icon') || undefined}
        >
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  )
}

export function WorkbenchStatusBarButton({
  icon,
  active,
  tone = 'default',
  unstyled: propUnstyled,
  className,
  type = 'button',
  ref,
  children,
  ...rest
}: WorkbenchStatusBarButtonProps): ReactNode {
  const shellContext = useWorkbench()
  const statusBarUnstyled = useContext(StatusBarUnstyledContext)
  const unstyled = propUnstyled ?? statusBarUnstyled ?? shellContext.unstyled
  const hasIcon = hasRenderableNode(icon)

  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      aria-pressed={rest['aria-pressed'] ?? (active !== undefined ? active : undefined)}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="status-bar-button"
      data-active={active ? '' : undefined}
      data-tone={tone === 'default' ? undefined : tone}
      className={cx(!unstyled && 'kumi-workbench-statusbar-button', className) || undefined}
    >
      {hasIcon ? (
        <span
          aria-hidden="true"
          data-slot="status-bar-item-icon"
          className={cx(!unstyled && 'kumi-workbench-statusbar-item-icon') || undefined}
        >
          {icon}
        </span>
      ) : null}
      {children}
    </button>
  )
}
