// Internal-only shared recursive menu item renderer for DropdownMenu and ContextMenu adapters (L1 private).
import { Menu } from '@base-ui/react/menu'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { cx } from '../utils/index.js'
import type { AdapterMenuItem } from './menuTypes.js'
import type { AdapterPortalContainer } from './PortalContext.js'

export interface MenuItemsRendererProps {
  readonly items: readonly AdapterMenuItem[]
  readonly portalTarget: Exclude<AdapterPortalContainer, null> | undefined
  readonly unstyled: boolean
  readonly portalDir?: 'rtl'
}

export function renderAdapterMenuItems({
  items,
  portalTarget,
  unstyled,
  portalDir
}: MenuItemsRendererProps): ReactNode {
  const hasAnyIcon = items.some((item) => item.type !== 'separator' && item.icon !== undefined)

  return items.map((item) => {
    if (item.type === 'separator') {
      return (
        <Menu.Separator
          key={item.id}
          className={cx(!unstyled && 'kumi-menu-separator') || undefined}
        />
      )
    }

    if (item.type === 'submenu') {
      return (
        <Menu.SubmenuRoot key={item.id}>
          <Menu.SubmenuTrigger
            disabled={item.disabled}
            className={cx(!unstyled && 'kumi-menu-item kumi-menu-submenu-trigger') || undefined}
          >
            {hasAnyIcon ? (
              <span className={cx(!unstyled && 'kumi-menu-icon') || undefined} aria-hidden="true">
                {item.icon ?? null}
              </span>
            ) : null}
            <span className={cx(!unstyled && 'kumi-menu-label') || undefined}>{item.label}</span>
            <ChevronRight
              size={14}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-menu-chevron') || undefined}
            />
          </Menu.SubmenuTrigger>
          <Menu.Portal container={portalTarget}>
            <Menu.Positioner
              positionMethod="fixed"
              sideOffset={4}
              dir={portalDir}
              data-kumi-scope={unstyled ? undefined : ''}
              className={cx(!unstyled && 'kumi-menu-positioner') || undefined}
            >
              <Menu.Popup className={cx(!unstyled && 'kumi-menu-popup') || undefined}>
                {renderAdapterMenuItems({
                  items: item.items,
                  portalTarget,
                  unstyled,
                  portalDir
                })}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.SubmenuRoot>
      )
    }

    return (
      <Menu.Item
        key={item.id}
        disabled={item.disabled}
        data-active={item.active ? '' : undefined}
        data-danger={item.danger ? '' : undefined}
        className={cx(!unstyled && 'kumi-menu-item') || undefined}
        onClick={() => {
          if (!item.disabled) {
            item.onSelect()
          }
        }}
      >
        {hasAnyIcon ? (
          <span className={cx(!unstyled && 'kumi-menu-icon') || undefined} aria-hidden="true">
            {item.icon ?? null}
          </span>
        ) : null}
        <span className={cx(!unstyled && 'kumi-menu-label') || undefined}>{item.label}</span>
        {item.shortcut ? (
          <span className={cx(!unstyled && 'kumi-menu-shortcut') || undefined}>
            {item.shortcut}
          </span>
        ) : null}
      </Menu.Item>
    )
  })
}
