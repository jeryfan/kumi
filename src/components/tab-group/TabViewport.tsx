// Accessible TabViewport with keepAlive (native hidden + inert), explicit two-layer loading overlay, and non-intrusive context menu boundary.
import { Loader2 } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useIsomorphicLayoutEffect, VISUALLY_HIDDEN_STYLE } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import { getPanelElementId, getTabElementId, useTabGroupInternal } from './context.js'
import type { TabGroupViewportProps, TabStatus } from './types.js'

export function TabViewport({
  keepAlive: containerKeepAlive = false,
  loadingOverlay: containerLoadingOverlay = false,
  emptyState,
  renderLoading,
  renderContent,
  className,
  style,
  ref,
  ...rest
}: TabGroupViewportProps): ReactNode {
  const ctx = useTabGroupInternal('TabGroup.Viewport')
  const {
    tabs,
    activeId,
    labels,
    unstyled,
    classNames,
    baseId,
    syncMountedPanelIds,
    renderRegistryContent
  } = ctx

  const [visitedIds, setVisitedIds] = useState<ReadonlySet<string>>(() =>
    activeId ? new Set([activeId]) : new Set()
  )

  useEffect(() => {
    setVisitedIds((prev) => {
      const currentIds = new Set(tabs.map((tab) => tab.id))
      let changed = false
      const next = new Set<string>()
      for (const id of prev) {
        if (currentIds.has(id)) {
          next.add(id)
        } else {
          changed = true
        }
      }
      if (activeId && currentIds.has(activeId) && !next.has(activeId)) {
        next.add(activeId)
        changed = true
      }
      return changed ? next : prev
    })
  }, [tabs, activeId])

  const mountedTabs = useMemo(
    () =>
      tabs.filter((tab) => {
        if (tab.id === activeId) return true
        const tabKeepAlive = tab.keepAlive ?? containerKeepAlive
        return Boolean(tabKeepAlive && visitedIds.has(tab.id))
      }),
    [tabs, activeId, containerKeepAlive, visitedIds]
  )

  const mountedIds = useMemo(() => mountedTabs.map((tab) => tab.id), [mountedTabs])

  useIsomorphicLayoutEffect(() => {
    syncMountedPanelIds(mountedIds)
  }, [mountedIds, syncMountedPanelIds])

  useEffect(() => {
    return () => {
      syncMountedPanelIds([])
    }
  }, [syncMountedPanelIds])

  return (
    <div
      {...rest}
      ref={ref}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="viewport"
      style={style}
      className={cx(!unstyled && 'kumi-tab-viewport', classNames.viewport, className) || undefined}
    >
      {tabs.length === 0 ? (
        <div
          data-slot="empty"
          className={cx(!unstyled && 'kumi-tab-empty', classNames.empty) || undefined}
        >
          {emptyState ?? null}
        </div>
      ) : (
        mountedTabs.map((tab) => {
          const isActive = tab.id === activeId
          const status: TabStatus = tab.status ?? 'idle'
          const isOverlayEnabled = tab.loadingOverlay ?? containerLoadingOverlay
          const isOverlayLoading = Boolean(isOverlayEnabled && status === 'loading')

          const registryOutput = renderRegistryContent?.(tab, {
            active: isActive,
            visible: isActive
          })
          const contentNode =
            registryOutput !== undefined
              ? registryOutput
              : renderContent
                ? renderContent(tab, { active: isActive, visible: isActive })
                : null

          return (
            <div
              key={tab.id}
              id={getPanelElementId(baseId, tab.id)}
              role="tabpanel"
              aria-labelledby={getTabElementId(baseId, tab.id)}
              aria-busy={status === 'loading' ? true : undefined}
              hidden={!isActive}
              inert={!isActive}
              data-slot="panel"
              data-tab-id={tab.id}
              data-active={isActive ? '' : undefined}
              data-status={status}
              className={cx(!unstyled && 'kumi-tab-panel', classNames.panel) || undefined}
            >
              <div
                data-slot="panel-content"
                className={cx(!unstyled && 'kumi-tab-panel-content') || undefined}
                inert={isOverlayLoading}
              >
                {contentNode}
              </div>

              <div
                role="status"
                aria-live="polite"
                data-slot="panel-status-live"
                style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
                className={cx(!unstyled && 'kumi-sr-only') || undefined}
              >
                {status === 'loading' ? labels.loading : ''}
              </div>

              {isOverlayLoading ? (
                <div
                  data-slot="panelLoading"
                  className={
                    cx(!unstyled && 'kumi-tab-panel-loading', classNames.panelLoading) || undefined
                  }
                >
                  {renderLoading ? (
                    renderLoading({ tab })
                  ) : (
                    <div
                      aria-hidden="true"
                      className={cx(!unstyled && 'kumi-tab-panel-loading-default') || undefined}
                    >
                      <Loader2
                        size={18}
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-tab-spinner') || undefined}
                      />
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )
        })
      )}
    </div>
  )
}
