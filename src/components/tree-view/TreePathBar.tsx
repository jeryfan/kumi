'use client'
// Horizontal breadcrumb path bar with anchored TreeView level popovers for @jeryfan/kumi/tree-view (L2 shell domain).
import { ChevronRight } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { DirectionAdapter, PopoverAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { isBranchNode, resolveTreeNodePath } from './treeUtils.js'
import { TreeView } from './TreeView.js'
import {
  DEFAULT_TREE_PATH_BAR_LABELS,
  type TreeNodeData,
  type TreePathBarLabels,
  type TreePathBarProps,
  type TreeViewLabels
} from './types.js'

const ROOT_CRUMB_KEY = 'root'

interface PathCrumb<TData> {
  readonly key: string
  readonly label: string
  readonly icon?: ReactNode
  readonly expandedIcon?: ReactNode
  readonly isRoot: boolean
  readonly isActive: boolean
  readonly popoverNodes: readonly TreeNodeData<TData>[]
  readonly popoverActiveId: string | null
}

export function TreePathBar<TData = unknown>(props: TreePathBarProps<TData>): ReactNode {
  const {
    nodes,
    activeId,
    onSelect,
    rootLabel,
    rootIcon,
    searchable = true,
    density: controlledDensity,
    labels: customLabels,
    unstyled = false,
    classNames,
    className,
    style,
    ref,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    ...rest
  } = props

  const { dir: providerDir, density: providerDensity } = useKumi()
  const explicitDir = rest.dir === 'rtl' || rest.dir === 'ltr' ? rest.dir : undefined
  const stampedDir = explicitDir ?? (providerDir === 'rtl' ? 'rtl' : undefined)
  const density = controlledDensity ?? providerDensity

  const labels = useMemo<TreePathBarLabels>(
    () => ({ ...DEFAULT_TREE_PATH_BAR_LABELS, ...customLabels }),
    [customLabels]
  )

  const popoverTreeLabels = useMemo<Partial<TreeViewLabels>>(
    () => ({
      searchPlaceholder: labels.searchPlaceholder,
      searchLabel: labels.searchLabel,
      clearSearch: labels.clearSearch,
      emptyTitle: labels.emptyTitle,
      noMatchesTitle: labels.noMatchesTitle
    }),
    [labels]
  )

  const resolvedPath = useMemo(() => resolveTreeNodePath(nodes, activeId), [nodes, activeId])

  const crumbs = useMemo<readonly PathCrumb<TData>[]>(() => {
    const list: PathCrumb<TData>[] = []
    if (rootLabel !== undefined && rootLabel.length > 0) {
      list.push({
        key: ROOT_CRUMB_KEY,
        label: rootLabel,
        icon: rootIcon,
        isRoot: true,
        isActive: resolvedPath.length === 0,
        popoverNodes: nodes,
        popoverActiveId: resolvedPath[0]?.node.id ?? null
      })
    }

    for (let i = 0; i < resolvedPath.length; i += 1) {
      const segment = resolvedPath[i]
      if (!segment) continue
      const nextSegment = resolvedPath[i + 1]
      const hasLoadedChildren = Boolean(segment.node.children && segment.node.children.length > 0)
      list.push({
        key: `node:${segment.node.id}`,
        label: segment.node.label,
        icon: segment.node.icon,
        expandedIcon: segment.node.expandedIcon,
        isRoot: false,
        isActive: i === resolvedPath.length - 1,
        popoverNodes:
          hasLoadedChildren && segment.node.children ? segment.node.children : segment.siblings,
        popoverActiveId: hasLoadedChildren ? (nextSegment?.node.id ?? null) : segment.node.id
      })
    }

    return list
  }, [nodes, resolvedPath, rootIcon, rootLabel])

  const [openKey, setOpenKey] = useState<string | null>(null)

  useEffect(() => {
    if (openKey !== null && !crumbs.some((crumb) => crumb.key === openKey)) {
      setOpenKey(null)
    }
  }, [openKey, crumbs])

  const handleTreeActivate = useCallback(
    (node: TreeNodeData<TData>) => {
      onSelect?.(node)
      if (!isBranchNode(node)) {
        setOpenKey(null)
      }
    },
    [onSelect]
  )

  const navElement = (
    <nav
      {...rest}
      ref={ref}
      dir={stampedDir}
      aria-label={ariaLabelledBy ? ariaLabel : (ariaLabel ?? labels.navLabel)}
      aria-labelledby={ariaLabelledBy}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density}
      data-slot="root"
      style={style}
      className={cx(!unstyled && 'kumi-tree-path', classNames?.root, className) || undefined}
    >
      <ol
        data-slot="list"
        className={cx(!unstyled && 'kumi-tree-path-list', classNames?.list) || undefined}
      >
        {crumbs.map((crumb, index) => {
          const isOpen = openKey === crumb.key
          const displayIcon = isOpen && crumb.expandedIcon ? crumb.expandedIcon : crumb.icon
          const popoverLabel = labels.popoverLabel(crumb.label)

          return (
            <li
              key={crumb.key}
              data-slot="item"
              className={cx(!unstyled && 'kumi-tree-path-item', classNames?.item) || undefined}
            >
              {index > 0 ? (
                <span
                  aria-hidden="true"
                  data-slot="separator"
                  className={
                    cx(!unstyled && 'kumi-tree-path-separator', classNames?.separator) || undefined
                  }
                >
                  <ChevronRight size={12} />
                </span>
              ) : null}

              <PopoverAdapter
                open={isOpen}
                onOpenChange={(nextOpen) => {
                  setOpenKey((current) => {
                    if (nextOpen) return crumb.key
                    return current === crumb.key ? null : current
                  })
                }}
                side="bottom"
                align="start"
                sideOffset={4}
                unstyled={unstyled}
                ariaLabel={popoverLabel}
                popupClassName={
                  cx(!unstyled && 'kumi-tree-path-popover', classNames?.popover) || undefined
                }
                trigger={
                  <button
                    type="button"
                    data-slot="trigger"
                    data-active={crumb.isActive ? '' : undefined}
                    data-root={crumb.isRoot ? '' : undefined}
                    data-open={isOpen ? '' : undefined}
                    aria-current={crumb.isActive ? 'location' : undefined}
                    className={
                      cx(!unstyled && 'kumi-tree-path-trigger', classNames?.trigger) || undefined
                    }
                  >
                    {displayIcon ? (
                      <span
                        aria-hidden="true"
                        data-slot="icon"
                        className={
                          cx(!unstyled && 'kumi-tree-path-icon', classNames?.icon) || undefined
                        }
                      >
                        {displayIcon}
                      </span>
                    ) : null}
                    <span
                      data-slot="label"
                      className={
                        cx(!unstyled && 'kumi-tree-path-label', classNames?.label) || undefined
                      }
                    >
                      {crumb.label}
                    </span>
                  </button>
                }
              >
                <TreeView
                  nodes={crumb.popoverNodes}
                  activeId={crumb.popoverActiveId}
                  expandOnClick="chevron"
                  searchable={searchable}
                  density={density}
                  dir={explicitDir}
                  aria-label={popoverLabel}
                  labels={popoverTreeLabels}
                  onActivate={handleTreeActivate}
                  unstyled={unstyled}
                  className={cx(!unstyled && 'kumi-tree-path-tree', classNames?.tree) || undefined}
                />
              </PopoverAdapter>
            </li>
          )
        })}
      </ol>
    </nav>
  )

  return explicitDir ? (
    <DirectionAdapter direction={explicitDir}>{navElement}</DirectionAdapter>
  ) : (
    navElement
  )
}
