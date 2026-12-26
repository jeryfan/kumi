// Workflow-grade interactive node card with floating quick-actions, port + picker, sticky note mode, sub-graph container frames, and issue badges.
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  Layers,
  Loader2,
  Minus,
  Play,
  Plus,
  StickyNote,
  Trash2,
  Unlink
} from 'lucide-react'
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import {
  ContextMenuAdapter,
  DropdownMenuAdapter,
  IconButtonAdapter,
  useIsomorphicLayoutEffect,
  type AdapterMenuItem
} from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import { CanvasNodePicker } from './CanvasNodePicker.js'
import {
  DEFAULT_CONTAINER_HEIGHT,
  DEFAULT_CONTAINER_WIDTH,
  DEFAULT_NODE_WIDTH,
  resolvePortSide
} from './geometry.js'
import type {
  WorkflowCollaborator,
  WorkflowEdgeStatus,
  WorkflowLabels,
  WorkflowMenuCustomization,
  WorkflowNode,
  WorkflowNodeCatalogItem,
  WorkflowNodeIconStyle,
  WorkflowNodeIssueSummary,
  WorkflowNodePatch,
  WorkflowNodeRenderContext,
  WorkflowNoteColor,
  WorkflowPoint,
  WorkflowPortDefinition,
  WorkflowSize,
  WorkflowSlot
} from './types.js'

const NOTE_COLORS: readonly WorkflowNoteColor[] = [
  'amber',
  'sky',
  'sage',
  'rose',
  'violet',
  'slate'
]

export interface CanvasNodeCardProps {
  readonly node: WorkflowNode
  readonly selected: boolean
  readonly dragging: boolean
  readonly highlighted: boolean
  readonly dropTarget?: boolean
  readonly childCount?: number
  readonly issueSummary?: WorkflowNodeIssueSummary
  readonly activeCollaborators?: readonly WorkflowCollaborator[]
  readonly readOnly: boolean
  readonly contextMenuEnabled: boolean
  readonly portLabels: boolean
  readonly nodeIconStyle: WorkflowNodeIconStyle
  readonly connectCatalog: readonly WorkflowNodeCatalogItem[]
  readonly prependCatalog: readonly WorkflowNodeCatalogItem[]
  readonly changeCatalog: readonly WorkflowNodeCatalogItem[]
  readonly childCatalog?: readonly WorkflowNodeCatalogItem[]
  readonly outgoingCountByPort?: Readonly<Record<string, number>>
  readonly incomingCountByPort?: Readonly<Record<string, number>>
  readonly outgoingStatusByPort?: Readonly<Record<string, WorkflowEdgeStatus>>
  readonly incomingStatusByPort?: Readonly<Record<string, WorkflowEdgeStatus>>
  readonly activeWireFrom: {
    readonly nodeId: string
    readonly portId: string
    readonly kind: 'input' | 'output'
  } | null
  readonly snappedPortKey: string | null
  readonly compatiblePortKeys: ReadonlySet<string> | null
  readonly renderBody?: (context: WorkflowNodeRenderContext) => ReactNode
  readonly renderHeaderActions?: (node: WorkflowNode) => ReactNode
  readonly renderFloatingToolbar?: (node: WorkflowNode) => ReactNode
  readonly getNodeMenuItems?: (node: WorkflowNode) => WorkflowMenuCustomization | undefined
  readonly labels: WorkflowLabels
  readonly unstyled: boolean
  readonly classNames?: Partial<Record<WorkflowSlot, string>>
  readonly onUpdateData: (id: string, updater: unknown | ((prev: unknown) => unknown)) => void
  readonly onUpdateNode: (id: string, patch: WorkflowNodePatch) => void
  readonly onBeginTransaction?: () => void
  readonly onCommitTransaction?: () => void
  readonly onSelectNode: (node: WorkflowNode, additive: boolean) => void
  readonly onDoubleClickNode?: (node: WorkflowNode) => void
  readonly onRunNode?: (node: WorkflowNode) => void
  readonly onAddChildNode?: (containerNode: WorkflowNode) => void
  readonly onAddCatalogChildNode?: (
    containerNode: WorkflowNode,
    item: WorkflowNodeCatalogItem
  ) => void
  readonly onAppendConnectedNode?: (
    sourceNodeId: string,
    sourcePortId: string,
    item: WorkflowNodeCatalogItem
  ) => void
  readonly onPrependConnectedNode?: (
    targetNodeId: string,
    targetPortId: string,
    item: WorkflowNodeCatalogItem
  ) => void
  readonly onChangeNodeType?: (node: WorkflowNode, item: WorkflowNodeCatalogItem) => void
  readonly onStartNodeDrag: (event: ReactPointerEvent<HTMLDivElement>, node: WorkflowNode) => void
  readonly onStartNodeResize: (event: ReactPointerEvent<HTMLDivElement>, node: WorkflowNode) => void
  readonly onStartPortWire: (
    event: ReactPointerEvent<HTMLButtonElement>,
    node: WorkflowNode,
    port: WorkflowPortDefinition,
    kind: 'input' | 'output'
  ) => void
  readonly onToggleCollapse: (id: string) => void
  readonly onDetachNode?: (id: string) => void
  readonly onDuplicateNode: (id: string) => void
  readonly onDeleteNode: (id: string) => void
  readonly onMeasureNode: (
    nodeId: string,
    size: WorkflowSize,
    portOffsets: Readonly<Record<string, WorkflowPoint>>
  ) => void
}

export const CanvasNodeCard = memo(function CanvasNodeCard({
  node,
  selected,
  dragging,
  highlighted,
  dropTarget = false,
  childCount = 0,
  issueSummary,
  activeCollaborators,
  readOnly,
  contextMenuEnabled,
  portLabels,
  nodeIconStyle,
  connectCatalog,
  prependCatalog,
  changeCatalog,
  childCatalog = [],
  outgoingCountByPort,
  incomingCountByPort,
  outgoingStatusByPort,
  incomingStatusByPort,
  activeWireFrom,
  snappedPortKey,
  compatiblePortKeys,
  renderBody,
  renderHeaderActions,
  renderFloatingToolbar,
  getNodeMenuItems,
  labels,
  unstyled,
  classNames,
  onUpdateData,
  onUpdateNode,
  onBeginTransaction,
  onCommitTransaction,
  onSelectNode,
  onDoubleClickNode,
  onRunNode,
  onAddChildNode,
  onAddCatalogChildNode,
  onAppendConnectedNode,
  onPrependConnectedNode,
  onChangeNodeType,
  onStartNodeDrag,
  onStartNodeResize,
  onStartPortWire,
  onToggleCollapse,
  onDetachNode,
  onDuplicateNode,
  onDeleteNode,
  onMeasureNode
}: CanvasNodeCardProps): ReactNode {
  const cardRef = useRef<HTMLDivElement | null>(null)
  const [openPortPickerId, setOpenPortPickerId] = useState<string | null>(null)
  const [changePickerOpen, setChangePickerOpen] = useState(false)
  const [openChildPickerSource, setOpenChildPickerSource] = useState<'header' | 'empty' | null>(
    null
  )
  const isNote = node.variant === 'note'
  const isContainer = node.variant === 'container'
  const collapsed = !isNote && Boolean(node.collapsed)
  const inputs = useMemo(() => (isNote ? [] : (node.inputs ?? [])), [isNote, node.inputs])
  const outputs = useMemo(() => (isNote ? [] : (node.outputs ?? [])), [isNote, node.outputs])

  // Inline ports are rendered directly inside the custom body via renderContext.renderPort().
  const chromeInputs = useMemo(
    () => (collapsed ? inputs : inputs.filter((p) => !p.inline)),
    [collapsed, inputs]
  )
  const chromeOutputs = useMemo(
    () => (collapsed ? outputs : outputs.filter((p) => !p.inline)),
    [collapsed, outputs]
  )

  const leftPorts = useMemo(
    () => [
      ...chromeInputs
        .filter((p) => resolvePortSide(p, 'input') === 'left')
        .map((p) => ({ port: p, kind: 'input' as const })),
      ...chromeOutputs
        .filter((p) => resolvePortSide(p, 'output') === 'left')
        .map((p) => ({ port: p, kind: 'output' as const }))
    ],
    [chromeInputs, chromeOutputs]
  )
  const rightPorts = useMemo(
    () => [
      ...chromeOutputs
        .filter((p) => resolvePortSide(p, 'output') === 'right')
        .map((p) => ({ port: p, kind: 'output' as const })),
      ...chromeInputs
        .filter((p) => resolvePortSide(p, 'input') === 'right')
        .map((p) => ({ port: p, kind: 'input' as const }))
    ],
    [chromeInputs, chromeOutputs]
  )

  const hasLabeledOrMultiSidePorts = useMemo(() => {
    if (isContainer) return false
    if (leftPorts.length > 1 || rightPorts.length > 1) return true
    if (!portLabels) return false
    return (
      leftPorts.some(({ port }) => Boolean(port.label) && !port.hideLabel) ||
      rightPorts.some(({ port }) => Boolean(port.label) && !port.hideLabel)
    )
  }, [isContainer, leftPorts, rightPorts, portLabels])

  const measureGeometry = useCallback(() => {
    const el = cardRef.current
    if (!el) return
    const width = el.offsetWidth
    const height = el.offsetHeight
    if (width <= 0 || height <= 0) return

    const cardRect = el.getBoundingClientRect()
    const scaleX = cardRect.width > 0 ? width / cardRect.width : 1
    const scaleY = cardRect.height > 0 ? height / cardRect.height : 1

    // Align inline branch port anchors flush to the card edge regardless of custom inner row padding.
    if (cardRect.width > 0) {
      const inlineAnchors = el.querySelectorAll<HTMLElement>('.kumi-canvas-inline-port-anchor')
      inlineAnchors.forEach((anchor) => {
        const parentEl = anchor.parentElement
        if (!parentEl) return
        const parentRect = parentEl.getBoundingClientRect()
        if (parentRect.width <= 0) return
        const side = anchor.dataset.side
        const inset =
          side === 'left'
            ? (parentRect.left - cardRect.left) * scaleX
            : (cardRect.right - parentRect.right) * scaleX
        if (Number.isFinite(inset)) {
          const nextValue = `${Math.round(inset * 10) / 10}px`
          if (anchor.style.getPropertyValue('--_kumi-inline-port-inset') !== nextValue) {
            anchor.style.setProperty('--_kumi-inline-port-inset', nextValue)
          }
        }
      })
    }

    const offsets: Record<string, WorkflowPoint> = {}
    const portButtons = el.querySelectorAll<HTMLElement>('[data-port-key]')

    portButtons.forEach((btn) => {
      const key = btn.dataset.portKey
      if (!key) return
      const rect = btn.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0 && cardRect.width > 0 && cardRect.height > 0) {
        offsets[key] = {
          x: (rect.left + rect.width / 2 - cardRect.left) * scaleX,
          y: (rect.top + rect.height / 2 - cardRect.top) * scaleY
        }
      }
    })

    onMeasureNode(node.id, { width, height }, offsets)
  }, [node.id, onMeasureNode])

  useIsomorphicLayoutEffect(() => {
    const el = cardRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      measureGeometry()
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [measureGeometry])

  useIsomorphicLayoutEffect(() => {
    measureGeometry()
  }, [
    measureGeometry,
    collapsed,
    inputs,
    outputs,
    hasLabeledOrMultiSidePorts,
    node.width,
    node.height,
    node.description,
    node.data
  ])

  const renderPortButton = useCallback(
    (port: WorkflowPortDefinition, kind: 'input' | 'output', isInline = false): ReactNode => {
      const side = resolvePortSide(port, kind)
      const portKey = `${node.id}:${kind}:${port.id}`
      const isWireOrigin =
        activeWireFrom?.nodeId === node.id &&
        activeWireFrom.portId === port.id &&
        activeWireFrom.kind === kind
      const isCompatible =
        !isWireOrigin && compatiblePortKeys !== null && compatiblePortKeys.has(portKey)
      const isSnapped = snappedPortKey === portKey

      const connectedCount =
        kind === 'output'
          ? (outgoingCountByPort?.[port.id] ?? 0)
          : (incomingCountByPort?.[port.id] ?? 0)
      const isConnected = connectedCount > 0
      const edgeStatus =
        kind === 'output' ? outgoingStatusByPort?.[port.id] : incomingStatusByPort?.[port.id]
      const isFailPort = port.id === 'fail-branch' || port.id === 'on-fail'
      const portStatus: WorkflowEdgeStatus =
        edgeStatus && edgeStatus !== 'idle'
          ? edgeStatus
          : isFailPort && isConnected
            ? 'exception'
            : isConnected &&
                (node.status === 'running' ||
                  node.status === 'success' ||
                  node.status === 'error' ||
                  node.status === 'exception')
              ? node.status
              : 'idle'

      const isOutputQuickConnectWrapper =
        kind === 'output' &&
        !readOnly &&
        connectCatalog.length > 0 &&
        Boolean(onAppendConnectedNode)
      const isInputQuickConnectWrapper =
        kind === 'input' &&
        !readOnly &&
        prependCatalog.length > 0 &&
        Boolean(onPrependConnectedNode)

      const portAtCapacity =
        port.maxConnections !== undefined && connectedCount >= port.maxConnections

      const compatibleCatalog = isOutputQuickConnectWrapper
        ? connectCatalog.filter((item) => {
            if (!port.dataType || port.dataType === 'any') return true
            const itemInputs = item.inputs
            if (!itemInputs || itemInputs.length === 0) return true
            return itemInputs.some(
              (inp) => !inp.dataType || inp.dataType === 'any' || inp.dataType === port.dataType
            )
          })
        : isInputQuickConnectWrapper
          ? prependCatalog.filter((item) => {
              if (!port.dataType || port.dataType === 'any') return true
              const itemOutputs = item.outputs
              if (!itemOutputs || itemOutputs.length === 0) return true
              return itemOutputs.some(
                (out) => !out.dataType || out.dataType === 'any' || out.dataType === port.dataType
              )
            })
          : []

      let portStyle: CSSProperties | undefined
      if (port.color) {
        // Why: CSS custom property sets optional per-port accent color cleanly without inline border overrides.
        portStyle = { '--_kumi-port-color': port.color } as CSSProperties
      }

      const kindLabel = kind === 'input' ? labels.portInput : labels.portOutput
      const pickerKey = `${kind}:${port.id}`
      const pickerOpen = openPortPickerId === pickerKey && !activeWireFrom
      const showQuickAdd =
        (isOutputQuickConnectWrapper || isInputQuickConnectWrapper) &&
        !portAtCapacity &&
        compatibleCatalog.length > 0 &&
        (kind === 'output' || !isConnected)
      const pickerTitle = kind === 'output' ? labels.connectNextNode : labels.connectPrevNode

      const portButton = (
        <button
          key={portKey}
          type="button"
          role="button"
          tabIndex={readOnly ? -1 : 0}
          data-slot="port"
          data-port-key={portKey}
          data-port-id={port.id}
          data-port-kind={kind}
          data-port-side={side}
          data-port-status={portStatus}
          data-connected={isConnected ? '' : undefined}
          data-inline-port={isInline ? '' : undefined}
          data-wire-origin={isWireOrigin ? '' : undefined}
          data-wire-compatible={isCompatible ? '' : undefined}
          data-wire-snapped={isSnapped ? '' : undefined}
          aria-label={`${node.title} ${kindLabel} ${port.label ?? port.id}`}
          aria-expanded={showQuickAdd ? pickerOpen : undefined}
          disabled={readOnly}
          style={portStyle}
          className={cx(!unstyled && 'kumi-canvas-port', classNames?.port) || undefined}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.stopPropagation()
            if (readOnly) return
            setOpenPortPickerId(null)
            onStartPortWire(event, node, port, kind)
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.stopPropagation()
            if (readOnly) return
            if (showQuickAdd) {
              setOpenPortPickerId((prev) => (prev === pickerKey ? null : pickerKey))
            } else {
              onSelectNode(node, event.shiftKey || event.metaKey || event.ctrlKey)
            }
          }}
        >
          <span
            className={cx(!unstyled && 'kumi-canvas-port-dot') || undefined}
            aria-hidden="true"
          />
        </button>
      )

      if (!isOutputQuickConnectWrapper && !isInputQuickConnectWrapper) {
        return portButton
      }

      return (
        <span
          key={portKey}
          data-picker-open={pickerOpen ? '' : undefined}
          data-inline-port={isInline ? '' : undefined}
          data-port-kind={kind}
          data-port-status={portStatus}
          data-connected={isConnected ? '' : undefined}
          data-has-quick-add={showQuickAdd ? '' : undefined}
          className={cx(!unstyled && 'kumi-canvas-port-wrap') || undefined}
        >
          {portButton}
          {showQuickAdd ? (
            <CanvasNodePicker
              catalog={compatibleCatalog}
              open={pickerOpen}
              onOpenChange={(nextOpen) => setOpenPortPickerId(nextOpen ? pickerKey : null)}
              side={
                side === 'left'
                  ? 'left'
                  : side === 'top'
                    ? 'top'
                    : side === 'bottom'
                      ? 'bottom'
                      : 'right'
              }
              align="center"
              sideOffset={8}
              title={pickerTitle}
              searchPlaceholder={labels.searchNodes}
              clearSearchLabel={labels.clearSearch}
              defaultCategoryLabel={labels.defaultNodeCategory}
              noteCategoryLabel={labels.noteCategory}
              emptyText={labels.noMatchingNodes}
              unstyled={unstyled}
              ariaLabel={`${pickerTitle}: ${node.title}`}
              onSelectNode={(item) => {
                setOpenPortPickerId(null)
                if (kind === 'output') {
                  onAppendConnectedNode?.(node.id, port.id, item)
                } else {
                  onPrependConnectedNode?.(node.id, port.id, item)
                }
              }}
              trigger={
                <button
                  type="button"
                  data-no-drag=""
                  data-action="port-add"
                  data-port-side={side}
                  aria-label={`${pickerTitle} (${port.label ?? port.id})`}
                  title={pickerTitle}
                  className={cx(!unstyled && 'kumi-canvas-port-add') || undefined}
                  onPointerDown={(event) => event.stopPropagation()}
                >
                  <Plus size={10} strokeWidth={2.75} aria-hidden="true" />
                </button>
              }
            />
          ) : null}
        </span>
      )
    },
    [
      node,
      activeWireFrom,
      compatiblePortKeys,
      snappedPortKey,
      outgoingCountByPort,
      incomingCountByPort,
      outgoingStatusByPort,
      incomingStatusByPort,
      readOnly,
      connectCatalog,
      prependCatalog,
      onAppendConnectedNode,
      onPrependConnectedNode,
      openPortPickerId,
      labels.connectNextNode,
      labels.connectPrevNode,
      labels.searchNodes,
      labels.clearSearch,
      labels.defaultNodeCategory,
      labels.noteCategory,
      labels.noMatchingNodes,
      labels.portInput,
      labels.portOutput,
      unstyled,
      classNames?.port,
      onStartPortWire,
      onSelectNode
    ]
  )

  const renderInlinePort = useCallback(
    (portId: string, kind: 'input' | 'output' = 'output'): ReactNode => {
      const list = kind === 'input' ? inputs : outputs
      const port = list.find((p) => p.id === portId)
      if (!port) return null
      const side = resolvePortSide(port, kind)
      return (
        <span
          className={cx(!unstyled && 'kumi-canvas-inline-port-anchor') || undefined}
          data-side={side}
          data-no-drag=""
        >
          {renderPortButton(port, kind, true)}
        </span>
      )
    },
    [inputs, outputs, renderPortButton, unstyled]
  )

  const renderContext = useMemo<WorkflowNodeRenderContext>(
    () => ({
      node,
      selected,
      collapsed,
      readOnly,
      updateData: (updater) => onUpdateData(node.id, updater),
      updateNode: (patch) => onUpdateNode(node.id, patch),
      renderPort: renderInlinePort
    }),
    [node, selected, collapsed, readOnly, onUpdateData, onUpdateNode, renderInlinePort]
  )

  const menuItems = useMemo<readonly AdapterMenuItem[]>(() => {
    const defaults: AdapterMenuItem[] = []
    if (!isNote && onRunNode) {
      defaults.push({
        id: 'kumi:run-step',
        label: labels.runNode,
        icon: <Play size={14} />,
        onSelect: () => onRunNode(node)
      })
    }
    if (!isNote && node.collapsible !== false) {
      defaults.push({
        id: 'kumi:toggle-collapse',
        label: collapsed ? labels.expandNode : labels.collapseNode,
        icon: collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />,
        onSelect: () => onToggleCollapse(node.id)
      })
    }
    if (!readOnly && node.parentId && !node.locked && onDetachNode) {
      defaults.push({
        id: 'kumi:detach',
        label: labels.detachFromContainer,
        icon: <Unlink size={14} />,
        onSelect: () => onDetachNode(node.id)
      })
    }
    if (!readOnly) {
      defaults.push({
        id: 'kumi:duplicate',
        label: labels.duplicateNode,
        icon: <Copy size={14} />,
        shortcut: '⌘D',
        onSelect: () => onDuplicateNode(node.id)
      })
      if (!node.locked) {
        defaults.push({ type: 'separator', id: 'kumi:sep-delete' })
        defaults.push({
          id: 'kumi:delete',
          label: labels.deleteNode,
          icon: <Trash2 size={14} />,
          shortcut: 'Del',
          danger: true,
          onSelect: () => onDeleteNode(node.id)
        })
      }
    }

    const custom = getNodeMenuItems?.(node)
    if (!custom) return defaults
    if (custom.placement === 'replace') return custom.items
    if (custom.placement === 'before') {
      return custom.items.length > 0 && defaults.length > 0
        ? [...custom.items, { type: 'separator', id: 'kumi:sep-custom-before' }, ...defaults]
        : [...custom.items, ...defaults]
    }
    return custom.items.length > 0 && defaults.length > 0
      ? [...defaults, { type: 'separator', id: 'kumi:sep-custom-after' }, ...custom.items]
      : [...defaults, ...custom.items]
  }, [
    node,
    isNote,
    collapsed,
    readOnly,
    labels,
    onRunNode,
    getNodeMenuItems,
    onToggleCollapse,
    onDetachNode,
    onDuplicateNode,
    onDeleteNode
  ])

  let accentStyle: CSSProperties | undefined
  if (node.accentColor) {
    // Why: Custom CSS variable threads host-provided accentColor cleanly into node badge/border tints.
    accentStyle = { '--_kumi-node-accent': node.accentColor } as CSSProperties
  }

  const cardStyle: CSSProperties = {
    transform: `translate3d(${node.position.x}px, ${node.position.y}px, 0)`,
    width:
      node.width ?? (isNote ? 236 : isContainer ? DEFAULT_CONTAINER_WIDTH : DEFAULT_NODE_WIDTH),
    height: isContainer && !collapsed ? (node.height ?? DEFAULT_CONTAINER_HEIGHT) : undefined,
    minHeight: collapsed
      ? undefined
      : (node.height ?? (isNote ? 132 : isContainer ? DEFAULT_CONTAINER_HEIGHT : undefined)),
    ...accentStyle
  }

  const statusBadge = isNote ? null : renderStatusIndicator(node, labels, unstyled)
  const hasErrors = (issueSummary?.errors ?? 0) > 0
  const hasWarnings = (issueSummary?.warnings ?? 0) > 0
  const canChangeType =
    !isNote &&
    !isContainer &&
    !readOnly &&
    !node.locked &&
    Boolean(onChangeNodeType) &&
    changeCatalog.filter((item) => item.type !== node.type).length > 0
  const showFloatingToolbar =
    !dragging &&
    ((!isNote && Boolean(onRunNode)) ||
      !readOnly ||
      menuItems.length > 0 ||
      Boolean(renderFloatingToolbar))

  const topPorts = [
    ...chromeInputs
      .filter((p) => resolvePortSide(p, 'input') === 'top')
      .map((p) => ({ port: p, kind: 'input' as const })),
    ...chromeOutputs
      .filter((p) => resolvePortSide(p, 'output') === 'top')
      .map((p) => ({ port: p, kind: 'output' as const }))
  ]
  const bottomPorts = [
    ...chromeInputs
      .filter((p) => resolvePortSide(p, 'input') === 'bottom')
      .map((p) => ({ port: p, kind: 'input' as const })),
    ...chromeOutputs
      .filter((p) => resolvePortSide(p, 'output') === 'bottom')
      .map((p) => ({ port: p, kind: 'output' as const }))
  ]
  const showSideHeaderPorts = collapsed || isContainer || !hasLabeledOrMultiSidePorts

  const noteText = isNote ? readNoteText(node.data) : ''

  const canAddChildFromContainer =
    isContainer &&
    !readOnly &&
    (Boolean(onAddChildNode) || (childCatalog.length > 0 && Boolean(onAddCatalogChildNode)))

  const renderAddChildControl = (source: 'header' | 'empty'): ReactNode => {
    if (!canAddChildFromContainer) return null
    const compact = source === 'header'
    if (onAddChildNode) {
      return (
        <button
          type="button"
          data-no-drag=""
          data-action="add-child"
          data-child-picker-source={source}
          aria-label={`${labels.addChildNode}: ${node.title}`}
          title={labels.addChildNode}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            onAddChildNode(node)
          }}
          className={
            cx(
              !unstyled &&
                (compact ? 'kumi-canvas-container-add-btn' : 'kumi-canvas-container-empty-btn')
            ) || undefined
          }
        >
          <Plus size={compact ? 12.5 : 13.5} strokeWidth={2.3} aria-hidden="true" />
          {!compact ? <span>{labels.addChildNode}</span> : null}
        </button>
      )
    }
    const isSourceOpen = openChildPickerSource === source
    return (
      <CanvasNodePicker
        catalog={childCatalog}
        open={isSourceOpen}
        onOpenChange={(nextOpen) => {
          setOpenChildPickerSource((prev) => {
            if (nextOpen) return source
            return prev === source ? null : prev
          })
        }}
        side="bottom"
        align={compact ? 'end' : 'center'}
        sideOffset={compact ? 6 : 8}
        title={labels.addChildNode}
        searchPlaceholder={labels.searchNodes}
        clearSearchLabel={labels.clearSearch}
        defaultCategoryLabel={labels.defaultNodeCategory}
        noteCategoryLabel={labels.noteCategory}
        containerBadgeLabel={labels.containerSubflow}
        emptyText={labels.noMatchingNodes}
        unstyled={unstyled}
        ariaLabel={`${labels.addChildNode}: ${node.title}`}
        onSelectNode={(item) => {
          setOpenChildPickerSource(null)
          onAddCatalogChildNode?.(node, item)
        }}
        trigger={
          <button
            type="button"
            data-no-drag=""
            data-action="add-child"
            data-child-picker-source={source}
            aria-label={`${labels.addChildNode}: ${node.title}`}
            title={labels.addChildNode}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            className={
              cx(
                !unstyled &&
                  (compact ? 'kumi-canvas-container-add-btn' : 'kumi-canvas-container-empty-btn')
              ) || undefined
            }
          >
            <Plus size={compact ? 12.5 : 13.5} strokeWidth={2.3} aria-hidden="true" />
            {!compact ? <span>{labels.addChildNode}</span> : null}
          </button>
        }
      />
    )
  }

  const cardElement = (
    <div
      ref={cardRef}
      role="group"
      aria-roledescription={isNote ? 'sticky note' : isContainer ? 'container' : 'node'}
      tabIndex={0}
      aria-label={node.title}
      data-slot="node"
      data-node-id={node.id}
      data-node-type={node.type}
      data-variant={isNote ? 'note' : isContainer ? 'container' : 'default'}
      data-parent-id={node.parentId}
      data-note-color={isNote ? (node.noteColor ?? 'amber') : undefined}
      data-tone={node.tone ?? 'neutral'}
      data-icon-style={nodeIconStyle}
      data-port-labels={portLabels ? 'true' : 'false'}
      data-status={node.status ?? 'idle'}
      data-selected={selected ? '' : undefined}
      data-highlighted={highlighted ? '' : undefined}
      data-drop-target={dropTarget ? 'true' : undefined}
      data-has-errors={hasErrors ? '' : undefined}
      data-dragging={dragging ? '' : undefined}
      data-collapsed={collapsed ? '' : undefined}
      data-locked={node.locked ? '' : undefined}
      data-port-picker-open={
        openPortPickerId || changePickerOpen || openChildPickerSource !== null ? '' : undefined
      }
      style={cardStyle}
      className={cx(!unstyled && 'kumi-canvas-node', classNames?.node) || undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        // Ignore React-bubbled pointer events originating from portaled popovers or menus.
        if (event.target instanceof Node && !cardRef.current?.contains(event.target)) {
          return
        }
        const target = event.target instanceof Element ? event.target : null
        if (target?.closest('button, input, textarea, select, a, [data-no-drag]')) {
          event.stopPropagation()
          onSelectNode(node, event.shiftKey || event.metaKey || event.ctrlKey)
          return
        }
        event.stopPropagation()
        onStartNodeDrag(event, node)
      }}
      onDoubleClick={(event) => {
        const target = event.target instanceof Element ? event.target : null
        if (target?.closest('button, input, textarea, select, a, [data-no-drag]')) {
          event.stopPropagation()
          return
        }
        event.stopPropagation()
        onDoubleClickNode?.(node)
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          event.stopPropagation()
          onSelectNode(node, event.shiftKey || event.metaKey || event.ctrlKey)
        }
      }}
    >
      {/* Remote Collaborator Presence Badges */}
      {activeCollaborators && activeCollaborators.length > 0 ? (
        <div
          data-slot="node-collaborators"
          aria-label={labels.activeCollaboratorsOnNode(node.title)}
          className={cx(!unstyled && 'kumi-canvas-node-collab-bar') || undefined}
        >
          {activeCollaborators.slice(0, 3).map((peer) => {
            const isEditing = peer.editingNodeId === node.id
            // Why: Custom CSS variable passes collaborator accent hex without raw inline color overrides.
            const peerStyle = {
              '--_kumi-peer-color': peer.color
            } as CSSProperties
            return (
              <span
                key={peer.id}
                title={
                  isEditing
                    ? labels.collaboratorEditing(peer.name)
                    : labels.collaboratorSelected(peer.name)
                }
                style={peerStyle}
                className={cx(!unstyled && 'kumi-canvas-node-collab-pill') || undefined}
              >
                <span
                  className={cx(!unstyled && 'kumi-canvas-node-collab-dot') || undefined}
                  aria-hidden="true"
                />
                <span>{peer.name}</span>
              </span>
            )
          })}
        </div>
      ) : null}

      {/* Floating hover/selected quick-action pill above card */}
      {showFloatingToolbar ? (
        <div
          data-slot="node-toolbar"
          data-no-drag=""
          className={cx(!unstyled && 'kumi-canvas-node-floating-bar') || undefined}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {!isNote && onRunNode ? (
            <button
              type="button"
              aria-label={`${labels.runNode}: ${node.title}`}
              title={labels.runNode}
              data-action="run-step"
              disabled={node.status === 'running'}
              className={cx(!unstyled && 'kumi-canvas-node-quick-btn') || undefined}
              onClick={(event) => {
                event.stopPropagation()
                onRunNode(node)
              }}
            >
              {node.status === 'running' ? (
                <Loader2
                  size={12}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-canvas-spin') || undefined}
                />
              ) : (
                <Play size={11.5} fill="currentColor" aria-hidden="true" />
              )}
            </button>
          ) : null}
          {canChangeType ? (
            <CanvasNodePicker
              catalog={changeCatalog.filter((item) => item.type !== node.type)}
              open={changePickerOpen}
              onOpenChange={setChangePickerOpen}
              side="right"
              align="start"
              sideOffset={8}
              title={labels.changeNode}
              searchPlaceholder={labels.searchNodes}
              clearSearchLabel={labels.clearSearch}
              defaultCategoryLabel={labels.defaultNodeCategory}
              noteCategoryLabel={labels.noteCategory}
              emptyText={labels.noMatchingNodes}
              unstyled={unstyled}
              ariaLabel={`${labels.changeNode}: ${node.title}`}
              onSelectNode={(item) => {
                setChangePickerOpen(false)
                onChangeNodeType?.(node, item)
              }}
              trigger={
                <button
                  type="button"
                  aria-label={`${labels.changeNode}: ${node.title}`}
                  title={labels.changeNode}
                  data-action="change-block"
                  className={cx(!unstyled && 'kumi-canvas-node-quick-btn') || undefined}
                  onPointerDown={(event) => event.stopPropagation()}
                >
                  <ArrowLeftRight size={12} aria-hidden="true" />
                </button>
              }
            />
          ) : null}
          {isNote && !readOnly ? (
            <div
              role="group"
              aria-label={labels.noteColor}
              className={cx(!unstyled && 'kumi-canvas-note-swatches') || undefined}
            >
              {NOTE_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  data-color={color}
                  data-active={(node.noteColor ?? 'amber') === color ? '' : undefined}
                  aria-label={`${labels.noteColor}: ${color}`}
                  aria-pressed={(node.noteColor ?? 'amber') === color}
                  className={cx(!unstyled && 'kumi-canvas-note-swatch') || undefined}
                  onClick={(event) => {
                    event.stopPropagation()
                    onUpdateNode(node.id, { noteColor: color })
                  }}
                />
              ))}
            </div>
          ) : null}
          {renderFloatingToolbar ? renderFloatingToolbar(node) : null}
          {!readOnly ? (
            <button
              type="button"
              aria-label={`${labels.duplicateNode}: ${node.title}`}
              title={labels.duplicateNode}
              data-action="duplicate"
              className={cx(!unstyled && 'kumi-canvas-node-quick-btn') || undefined}
              onClick={(event) => {
                event.stopPropagation()
                onDuplicateNode(node.id)
              }}
            >
              <Copy size={12} aria-hidden="true" />
            </button>
          ) : null}
          {!readOnly && !node.locked ? (
            <button
              type="button"
              aria-label={`${labels.deleteNode}: ${node.title}`}
              title={labels.deleteNode}
              data-action="delete"
              className={cx(!unstyled && 'kumi-canvas-node-quick-btn') || undefined}
              onClick={(event) => {
                event.stopPropagation()
                onDeleteNode(node.id)
              }}
            >
              <Trash2 size={12} aria-hidden="true" />
            </button>
          ) : null}
          {menuItems.length > 0 ? (
            <DropdownMenuAdapter
              items={menuItems}
              side="bottom"
              align="end"
              unstyled={unstyled}
              ariaLabel={`${labels.nodeActions}: ${node.title}`}
              trigger={
                <button
                  type="button"
                  aria-label={`${labels.nodeActions}: ${node.title}`}
                  title={labels.nodeActions}
                  data-action="more"
                  className={cx(!unstyled && 'kumi-canvas-node-quick-btn') || undefined}
                  onPointerDown={(event) => event.stopPropagation()}
                >
                  <Ellipsis size={12.5} aria-hidden="true" />
                </button>
              }
            />
          ) : null}
        </div>
      ) : null}

      {/* Optional top vertical ports */}
      {topPorts.length > 0 ? (
        <div className={cx(!unstyled && 'kumi-canvas-ports-edge-row') || undefined} data-edge="top">
          {topPorts.map(({ port, kind }) => renderPortButton(port, kind))}
        </div>
      ) : null}

      {/* Sticky Note Card Layout */}
      {isNote ? (
        <>
          <div
            data-slot="node-header"
            className={
              cx(!unstyled && 'kumi-canvas-note-header', classNames?.nodeHeader) || undefined
            }
          >
            <StickyNote
              size={13}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-canvas-note-icon') || undefined}
            />
            {readOnly ? (
              <span className={cx(!unstyled && 'kumi-canvas-note-title-text') || undefined}>
                {node.title}
              </span>
            ) : (
              <input
                type="text"
                value={node.title}
                aria-label={labels.noteTitle}
                data-no-drag=""
                className={cx(!unstyled && 'kumi-canvas-note-title-input') || undefined}
                onFocus={() => onBeginTransaction?.()}
                onBlur={() => onCommitTransaction?.()}
                onContextMenu={(event) => event.stopPropagation()}
                onChange={(event) => onUpdateNode(node.id, { title: event.target.value })}
              />
            )}
          </div>
          <div
            data-slot="node-body"
            className={cx(!unstyled && 'kumi-canvas-note-body', classNames?.nodeBody) || undefined}
          >
            {renderBody ? (
              renderBody(renderContext)
            ) : (
              <textarea
                value={noteText}
                readOnly={readOnly}
                placeholder={labels.stickyNotePlaceholder}
                aria-label={node.title || labels.addStickyNote}
                rows={4}
                data-no-drag=""
                data-canvas-scrollable=""
                className={cx(!unstyled && 'kumi-canvas-note-textarea') || undefined}
                onFocus={() => onBeginTransaction?.()}
                onBlur={() => onCommitTransaction?.()}
                onContextMenu={(event) => event.stopPropagation()}
                onChange={(event) => {
                  const nextText = event.target.value
                  onUpdateData(node.id, (prev: unknown) => mergeNoteText(prev, nextText))
                }}
              />
            )}
          </div>
        </>
      ) : isContainer ? (
        <>
          {/* Sub-Graph Container Frame Header (Iteration / Loop / Group) */}
          <div
            data-slot="node-header"
            className={
              cx(
                !unstyled && 'kumi-canvas-node-header',
                !unstyled && 'kumi-canvas-container-header',
                classNames?.nodeHeader
              ) || undefined
            }
          >
            {leftPorts.length > 0 ? (
              <div
                className={cx(!unstyled && 'kumi-canvas-port-anchor') || undefined}
                data-side="left"
                data-multi={leftPorts.length > 1 ? '' : undefined}
              >
                {leftPorts.map(({ port, kind }) => renderPortButton(port, kind))}
              </div>
            ) : null}

            <span
              className={cx(!unstyled && 'kumi-canvas-node-icon') || undefined}
              aria-hidden="true"
            >
              {node.icon ?? <Layers size={14} />}
            </span>

            <div className={cx(!unstyled && 'kumi-canvas-node-heading') || undefined}>
              <div className={cx(!unstyled && 'kumi-canvas-container-title-row') || undefined}>
                <span className={cx(!unstyled && 'kumi-canvas-node-title') || undefined}>
                  {node.title}
                </span>
                <span
                  data-slot="container-count"
                  data-collapsed={collapsed ? '' : undefined}
                  title={
                    collapsed && childCount > 0
                      ? `${labels.childCount(childCount)} (${labels.collapsed})`
                      : undefined
                  }
                  className={cx(!unstyled && 'kumi-canvas-container-count') || undefined}
                >
                  {collapsed && childCount > 0 ? <Layers size={10} aria-hidden="true" /> : null}
                  <span>{labels.childCount(childCount)}</span>
                </span>
              </div>
              {node.subtitle || hasErrors || hasWarnings ? (
                <div className={cx(!unstyled && 'kumi-canvas-node-meta-row') || undefined}>
                  {node.subtitle ? (
                    <span className={cx(!unstyled && 'kumi-canvas-node-subtitle') || undefined}>
                      {node.subtitle}
                    </span>
                  ) : null}
                  {hasErrors || hasWarnings ? (
                    <span
                      role="status"
                      data-severity={hasErrors ? 'error' : 'warning'}
                      aria-label={
                        hasErrors
                          ? labels.errorCount(issueSummary?.errors ?? 0)
                          : labels.warningCount(issueSummary?.warnings ?? 0)
                      }
                      title={
                        hasErrors
                          ? labels.errorCount(issueSummary?.errors ?? 0)
                          : labels.warningCount(issueSummary?.warnings ?? 0)
                      }
                      className={cx(!unstyled && 'kumi-canvas-node-issue-pill') || undefined}
                    >
                      {hasErrors ? (
                        <AlertCircle size={10.5} aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={10.5} aria-hidden="true" />
                      )}
                      <span>{(issueSummary?.errors ?? 0) + (issueSummary?.warnings ?? 0)}</span>
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            {statusBadge}

            <div
              className={cx(!unstyled && 'kumi-canvas-node-header-end') || undefined}
              data-no-drag=""
              onPointerDown={(event) => event.stopPropagation()}
            >
              {renderAddChildControl('header')}
              {renderHeaderActions ? renderHeaderActions(node) : null}
              {node.collapsible !== false ? (
                <IconButtonAdapter
                  label={collapsed ? labels.expandNode : labels.collapseNode}
                  icon={collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  unstyled={unstyled}
                  className={cx(!unstyled && 'kumi-canvas-node-icon-btn') || undefined}
                  onClick={(event) => {
                    event.stopPropagation()
                    onToggleCollapse(node.id)
                  }}
                />
              ) : null}
              {menuItems.length > 0 ? (
                <DropdownMenuAdapter
                  items={menuItems}
                  side="bottom"
                  align="end"
                  unstyled={unstyled}
                  ariaLabel={labels.nodeActions}
                  trigger={
                    <IconButtonAdapter
                      label={labels.nodeActions}
                      icon={<Ellipsis size={13} />}
                      showTooltip={false}
                      unstyled={unstyled}
                      className={cx(!unstyled && 'kumi-canvas-node-icon-btn') || undefined}
                    />
                  }
                />
              ) : null}
            </div>

            {rightPorts.length > 0 ? (
              <div
                className={cx(!unstyled && 'kumi-canvas-port-anchor') || undefined}
                data-side="right"
                data-multi={rightPorts.length > 1 ? '' : undefined}
              >
                {rightPorts.map(({ port, kind }) => renderPortButton(port, kind))}
              </div>
            ) : null}
          </div>

          {!collapsed ? (
            <div
              data-slot="node-body"
              className={
                cx(!unstyled && 'kumi-canvas-container-body', classNames?.nodeBody) || undefined
              }
            >
              {renderBody ? (
                <div className={cx(!unstyled && 'kumi-canvas-container-meta') || undefined}>
                  {renderBody(renderContext)}
                </div>
              ) : null}
              <div className={cx(!unstyled && 'kumi-canvas-container-stage') || undefined}>
                {childCount === 0 ? (
                  <div className={cx(!unstyled && 'kumi-canvas-container-empty') || undefined}>
                    <div
                      className={cx(!unstyled && 'kumi-canvas-container-starter-row') || undefined}
                    >
                      <span
                        data-slot="container-start-badge"
                        aria-hidden="true"
                        className={
                          cx(!unstyled && 'kumi-canvas-container-start-badge') || undefined
                        }
                      >
                        <span
                          className={
                            cx(!unstyled && 'kumi-canvas-container-start-dot') || undefined
                          }
                        >
                          <Play size={10} fill="currentColor" aria-hidden="true" />
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-canvas-container-start-wire') || undefined}
                      />
                      {renderAddChildControl('empty')}
                    </div>
                    <span
                      className={cx(!unstyled && 'kumi-canvas-container-empty-hint') || undefined}
                    >
                      {labels.containerEmptyHint}
                    </span>
                  </div>
                ) : (
                  <span
                    data-slot="container-subflow-cue"
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-canvas-container-subflow-cue') || undefined}
                  >
                    <span
                      className={cx(!unstyled && 'kumi-canvas-container-subflow-dot') || undefined}
                    >
                      <Play size={7.5} fill="currentColor" aria-hidden="true" />
                    </span>
                    <span>{labels.containerSubflow}</span>
                  </span>
                )}
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <div
          data-slot="node-card"
          className={cx(!unstyled && 'kumi-canvas-node-card') || undefined}
        >
          {/* Standard Workflow Node Header */}
          <div
            data-slot="node-header"
            className={
              cx(!unstyled && 'kumi-canvas-node-header', classNames?.nodeHeader) || undefined
            }
          >
            {showSideHeaderPorts && leftPorts.length > 0 ? (
              <div
                className={cx(!unstyled && 'kumi-canvas-port-anchor') || undefined}
                data-side="left"
                data-multi={leftPorts.length > 1 ? '' : undefined}
              >
                {leftPorts.map(({ port, kind }) => renderPortButton(port, kind))}
              </div>
            ) : null}

            {node.icon ? (
              <span
                className={cx(!unstyled && 'kumi-canvas-node-icon') || undefined}
                aria-hidden="true"
              >
                {node.icon}
              </span>
            ) : null}

            <div className={cx(!unstyled && 'kumi-canvas-node-heading') || undefined}>
              <span className={cx(!unstyled && 'kumi-canvas-node-title') || undefined}>
                {node.title}
              </span>
              {node.subtitle || hasErrors || hasWarnings ? (
                <div className={cx(!unstyled && 'kumi-canvas-node-meta-row') || undefined}>
                  {node.subtitle ? (
                    <span className={cx(!unstyled && 'kumi-canvas-node-subtitle') || undefined}>
                      {node.subtitle}
                    </span>
                  ) : null}
                  {hasErrors || hasWarnings ? (
                    <span
                      role="status"
                      data-severity={hasErrors ? 'error' : 'warning'}
                      aria-label={
                        hasErrors
                          ? labels.errorCount(issueSummary?.errors ?? 0)
                          : labels.warningCount(issueSummary?.warnings ?? 0)
                      }
                      title={
                        hasErrors
                          ? labels.errorCount(issueSummary?.errors ?? 0)
                          : labels.warningCount(issueSummary?.warnings ?? 0)
                      }
                      className={cx(!unstyled && 'kumi-canvas-node-issue-pill') || undefined}
                    >
                      {hasErrors ? (
                        <AlertCircle size={10.5} aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={10.5} aria-hidden="true" />
                      )}
                      <span>{(issueSummary?.errors ?? 0) + (issueSummary?.warnings ?? 0)}</span>
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            {statusBadge}

            <div
              className={cx(!unstyled && 'kumi-canvas-node-header-end') || undefined}
              data-no-drag=""
              onPointerDown={(event) => event.stopPropagation()}
            >
              {renderHeaderActions ? renderHeaderActions(node) : null}
              {node.collapsible !== false ? (
                <IconButtonAdapter
                  label={collapsed ? labels.expandNode : labels.collapseNode}
                  icon={collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  unstyled={unstyled}
                  className={cx(!unstyled && 'kumi-canvas-node-icon-btn') || undefined}
                  onClick={(event) => {
                    event.stopPropagation()
                    onToggleCollapse(node.id)
                  }}
                />
              ) : null}
            </div>

            {showSideHeaderPorts && rightPorts.length > 0 ? (
              <div
                className={cx(!unstyled && 'kumi-canvas-port-anchor') || undefined}
                data-side="right"
                data-multi={rightPorts.length > 1 ? '' : undefined}
              >
                {rightPorts.map(({ port, kind }) => renderPortButton(port, kind))}
              </div>
            ) : null}
          </div>

          {/* Expandable Body & Branching Port Rows */}
          {!collapsed ? (
            <div
              data-slot="node-body"
              className={
                cx(!unstyled && 'kumi-canvas-node-body', classNames?.nodeBody) || undefined
              }
            >
              {renderBody ? renderBody(renderContext) : null}

              {!showSideHeaderPorts && (leftPorts.length > 0 || rightPorts.length > 0) ? (
                <div className={cx(!unstyled && 'kumi-canvas-port-rows') || undefined}>
                  {Array.from({
                    length: Math.max(leftPorts.length, rightPorts.length)
                  }).map((_, rowIdx) => {
                    const leftEntry = leftPorts[rowIdx]
                    const rightEntry = rightPorts[rowIdx]
                    return (
                      <div
                        key={`port-row-${leftEntry ? `${leftEntry.kind}:${leftEntry.port.id}` : 'none'}-${rightEntry ? `${rightEntry.kind}:${rightEntry.port.id}` : 'none'}`}
                        className={cx(!unstyled && 'kumi-canvas-port-row') || undefined}
                      >
                        <div className={cx(!unstyled && 'kumi-canvas-port-slot-in') || undefined}>
                          {leftEntry ? (
                            <>
                              <span
                                className={cx(!unstyled && 'kumi-canvas-port-anchor') || undefined}
                                data-side="left"
                              >
                                {renderPortButton(leftEntry.port, leftEntry.kind)}
                              </span>
                              <span
                                className={cx(!unstyled && 'kumi-canvas-port-label') || undefined}
                              >
                                {leftEntry.port.label ?? leftEntry.port.id}
                              </span>
                            </>
                          ) : null}
                        </div>
                        <div className={cx(!unstyled && 'kumi-canvas-port-slot-out') || undefined}>
                          {rightEntry ? (
                            <>
                              <span
                                className={cx(!unstyled && 'kumi-canvas-port-label') || undefined}
                              >
                                {rightEntry.port.label ?? rightEntry.port.id}
                              </span>
                              <span
                                className={cx(!unstyled && 'kumi-canvas-port-anchor') || undefined}
                                data-side="right"
                              >
                                {renderPortButton(rightEntry.port, rightEntry.kind)}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : null}

              {node.description && node.description.trim().length > 0 ? (
                <p className={cx(!unstyled && 'kumi-canvas-node-description') || undefined}>
                  {node.description}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {/* Optional bottom vertical ports */}
      {bottomPorts.length > 0 ? (
        <div
          className={cx(!unstyled && 'kumi-canvas-ports-edge-row') || undefined}
          data-edge="bottom"
        >
          {bottomPorts.map(({ port, kind }) => renderPortButton(port, kind))}
        </div>
      ) : null}

      {/* Optional bottom-right resize handle */}
      {(node.resizable || isNote || isContainer) && !collapsed && !readOnly && !node.locked ? (
        <div
          role="button"
          tabIndex={0}
          aria-label={`Resize ${node.title}`}
          data-no-drag=""
          className={cx(!unstyled && 'kumi-canvas-node-resizer') || undefined}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.stopPropagation()
            onStartNodeResize(event, node)
          }}
          onKeyDown={(event) => {
            if (
              event.key !== 'ArrowRight' &&
              event.key !== 'ArrowLeft' &&
              event.key !== 'ArrowDown' &&
              event.key !== 'ArrowUp' &&
              event.key !== 'Enter' &&
              event.key !== ' '
            ) {
              return
            }
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Enter' || event.key === ' ') {
              onSelectNode(node, event.shiftKey || event.metaKey || event.ctrlKey)
              return
            }
            const step = event.shiftKey ? 32 : 16
            const currentWidth =
              node.width ??
              cardRef.current?.offsetWidth ??
              (isContainer ? DEFAULT_CONTAINER_WIDTH : DEFAULT_NODE_WIDTH)
            const currentHeight =
              node.height ??
              cardRef.current?.offsetHeight ??
              (isContainer ? DEFAULT_CONTAINER_HEIGHT : 140)
            const minW = isContainer ? 260 : 180
            const minH = isContainer ? 160 : 96
            const nextWidth =
              event.key === 'ArrowRight'
                ? currentWidth + step
                : event.key === 'ArrowLeft'
                  ? Math.max(minW, currentWidth - step)
                  : currentWidth
            const nextHeight =
              event.key === 'ArrowDown'
                ? currentHeight + step
                : event.key === 'ArrowUp'
                  ? Math.max(minH, currentHeight - step)
                  : currentHeight
            onUpdateNode(node.id, { width: nextWidth, height: nextHeight })
          }}
        />
      ) : null}
    </div>
  )

  if (!contextMenuEnabled || menuItems.length === 0) {
    return cardElement
  }

  return (
    <ContextMenuAdapter items={menuItems} unstyled={unstyled} ariaLabel={labels.nodeActions}>
      {cardElement}
    </ContextMenuAdapter>
  )
})

function renderStatusIndicator(
  node: WorkflowNode,
  labels: WorkflowLabels,
  unstyled: boolean
): ReactNode {
  const status = node.status ?? 'idle'
  if (status === 'idle' && node.durationMs === undefined) {
    return null
  }

  const label =
    node.statusText ??
    (status === 'running'
      ? labels.statusRunning
      : status === 'success'
        ? labels.statusSuccess
        : status === 'error'
          ? labels.statusError
          : status === 'exception'
            ? labels.statusException
            : status === 'skipped'
              ? labels.statusSkipped
              : '')

  const durationText = node.durationMs !== undefined ? formatDuration(node.durationMs) : undefined
  const titleText = label && durationText ? `${label} (${durationText})` : label || durationText

  return (
    <span
      role="status"
      aria-label={label || durationText || undefined}
      title={titleText || undefined}
      data-status={status}
      className={cx(!unstyled && 'kumi-canvas-node-status') || undefined}
    >
      {durationText ? (
        <span className={cx(!unstyled && 'kumi-canvas-node-duration') || undefined}>
          {durationText}
        </span>
      ) : null}
      {status !== 'idle' ? (
        <span
          data-status={status}
          className={cx(!unstyled && 'kumi-canvas-node-status-circle') || undefined}
          aria-hidden="true"
        >
          {status === 'running' ? (
            <Loader2
              size={10}
              strokeWidth={2.6}
              className={cx(!unstyled && 'kumi-canvas-spin') || undefined}
            />
          ) : status === 'success' ? (
            <Check size={10} strokeWidth={3} />
          ) : status === 'error' ? (
            <AlertCircle size={10.5} strokeWidth={2.5} />
          ) : status === 'exception' ? (
            <AlertTriangle size={9.5} strokeWidth={2.6} />
          ) : (
            <Minus size={10} strokeWidth={2.8} />
          )}
        </span>
      ) : null}
    </span>
  )
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function readNoteText(data: unknown): string {
  if (typeof data !== 'object' || data === null || !('text' in data)) return ''
  return typeof data.text === 'string' ? data.text : ''
}

function mergeNoteText(prev: unknown, nextText: string): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  if (typeof prev === 'object' && prev !== null && !Array.isArray(prev)) {
    for (const [key, value] of Object.entries(prev)) {
      result[key] = value
    }
  }
  result.text = nextText
  return result
}
