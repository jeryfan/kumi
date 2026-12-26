// Public types, slots, labels, and controller/registry contracts for @jeryfan/kumi/canvas (L2 editors domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { WorkflowNodeOutputSchema } from './workflowTypes.js'

export type CanvasPoint = {
  readonly x: number
  readonly y: number
}

export type CanvasSize = {
  readonly width: number
  readonly height: number
}

export type CanvasRect = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export type CanvasViewport = {
  readonly x: number
  readonly y: number
  readonly zoom: number
}

export type CanvasInteractionMode = 'select' | 'hand'
export type CanvasControlsLayout = 'dock' | 'rail'
export type CanvasNodeIconStyle = 'tinted' | 'solid'
export type CanvasEdgeStyle = 'bezier' | 'smoothstep'
export type CanvasLayoutDirection = 'LR' | 'TB'
export type CanvasPortSide = 'left' | 'right' | 'top' | 'bottom'
export type CanvasNodeTone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger'
export type CanvasNodeStatus = 'idle' | 'running' | 'success' | 'error' | 'exception' | 'skipped'
export type CanvasEdgeStatus =
  | 'idle'
  | 'active'
  | 'running'
  | 'success'
  | 'error'
  | 'exception'
  | 'skipped'
export type CanvasNodeVariant = 'default' | 'note' | 'container'
export type CanvasNoteColor = 'amber' | 'sky' | 'sage' | 'rose' | 'violet' | 'slate'

export interface CanvasPortDefinition {
  readonly id: string
  readonly label?: string
  readonly side?: CanvasPortSide
  readonly dataType?: string
  readonly maxConnections?: number
  readonly required?: boolean
  readonly color?: string
  /** When true, the port is rendered inline inside the custom node body via `renderPort(portId)`. */
  readonly inline?: boolean
  /** Hide the generic footer port label row for compact side-handle nodes. */
  readonly hideLabel?: boolean
}

export interface CanvasNodeDataMap {
  readonly [type: string]: unknown
}

export interface CanvasNode<TData = unknown, TType extends string = string> {
  readonly id: string
  readonly type: TType
  readonly variant?: CanvasNodeVariant
  readonly parentId?: string
  readonly noteColor?: CanvasNoteColor
  readonly title: string
  readonly subtitle?: string
  readonly description?: string
  readonly position: CanvasPoint
  readonly width?: number
  readonly height?: number
  readonly minWidth?: number
  readonly minHeight?: number
  readonly resizable?: boolean
  readonly collapsible?: boolean
  readonly collapsed?: boolean
  readonly locked?: boolean
  readonly tone?: CanvasNodeTone
  readonly accentColor?: string
  readonly icon?: ReactNode
  readonly status?: CanvasNodeStatus
  readonly statusText?: string
  readonly durationMs?: number
  readonly inputs?: readonly CanvasPortDefinition[]
  readonly outputs?: readonly CanvasPortDefinition[]
  readonly outputsSchema?: readonly WorkflowNodeOutputSchema[]
  /** Container-scoped upstream variables (e.g. `item`, `index`, `loop.*`) visible only to descendants. */
  readonly scopedVariables?: readonly WorkflowNodeOutputSchema[]
  readonly data: TData
}

export interface CanvasEdge {
  readonly id: string
  readonly source: string
  readonly sourcePort: string
  readonly target: string
  readonly targetPort: string
  readonly label?: string
  readonly animated?: boolean
  readonly status?: CanvasEdgeStatus
  readonly deletable?: boolean
}

export interface CanvasConnection {
  readonly source: string
  readonly sourcePort: string
  readonly target: string
  readonly targetPort: string
}

export interface CanvasNodeCatalogItem<TData = unknown, TType extends string = string> {
  readonly type: TType
  readonly variant?: CanvasNodeVariant
  readonly noteColor?: CanvasNoteColor
  readonly label: string
  readonly description?: string
  readonly category?: string
  readonly icon?: ReactNode
  readonly tone?: CanvasNodeTone
  readonly accentColor?: string
  readonly defaultWidth?: number
  readonly defaultHeight?: number
  readonly resizable?: boolean
  readonly collapsible?: boolean
  readonly inputs?: readonly CanvasPortDefinition[]
  readonly outputs?: readonly CanvasPortDefinition[]
  readonly outputsSchema?: readonly WorkflowNodeOutputSchema[]
  readonly scopedVariables?: readonly WorkflowNodeOutputSchema[]
  readonly createData?: () => TData
}

export interface CanvasNodeRenderContext<TData = unknown, TType extends string = string> {
  readonly node: CanvasNode<TData, TType>
  readonly selected: boolean
  readonly collapsed: boolean
  readonly readOnly: boolean
  readonly updateData: (updater: TData | ((prev: TData) => TData)) => void
  readonly updateNode: (patch: CanvasNodePatch<TData>) => void
  /** Render a wireable port handle (with quick-connect + picker) inline inside a branch row. */
  readonly renderPort: (portId: string, kind?: 'input' | 'output') => ReactNode
}

export interface CanvasNodePatch<TData = unknown> {
  readonly variant?: CanvasNodeVariant
  readonly parentId?: string
  readonly noteColor?: CanvasNoteColor
  readonly title?: string
  readonly subtitle?: string
  readonly description?: string
  readonly position?: CanvasPoint
  readonly width?: number
  readonly height?: number
  readonly collapsed?: boolean
  readonly locked?: boolean
  readonly tone?: CanvasNodeTone
  readonly accentColor?: string
  readonly icon?: ReactNode
  readonly status?: CanvasNodeStatus
  readonly statusText?: string
  readonly durationMs?: number
  readonly inputs?: readonly CanvasPortDefinition[]
  readonly outputs?: readonly CanvasPortDefinition[]
  readonly outputsSchema?: readonly WorkflowNodeOutputSchema[]
  readonly scopedVariables?: readonly WorkflowNodeOutputSchema[]
  readonly data?: TData
}

export interface CanvasNodeTypeDefinition<
  TData = unknown,
  TType extends string = string
> extends CanvasNodeCatalogItem<TData, TType> {
  readonly render?: (context: CanvasNodeRenderContext<TData, TType>) => ReactNode
}

export interface CanvasRegistryHandle {
  get(type: string): CanvasNodeTypeDefinition | undefined
  list(): readonly CanvasNodeTypeDefinition[]
  has(type: string): boolean
}

export interface CanvasRegistry<
  TMap extends object = Record<string, unknown>
> extends CanvasRegistryHandle {
  register<K extends string & keyof TMap>(
    definition: CanvasNodeTypeDefinition<TMap[K], K>
  ): CanvasRegistry<TMap>
  register<K extends string, TData = unknown>(
    definition: CanvasNodeTypeDefinition<TData, K>
  ): CanvasRegistry<TMap & Record<K, TData>>
}

export interface CanvasMenuActionItem {
  readonly type?: 'item'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly shortcut?: string
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly active?: boolean
  readonly onSelect: () => void
}

export interface CanvasMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

export interface CanvasMenuSubmenuItem {
  readonly type: 'submenu'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly items: readonly CanvasMenuItem[]
}

export type CanvasMenuItem = CanvasMenuActionItem | CanvasMenuSeparator | CanvasMenuSubmenuItem

export interface CanvasMenuCustomization {
  readonly placement?: 'before' | 'after' | 'replace'
  readonly items: readonly CanvasMenuItem[]
}

export interface CanvasSerializedNode {
  readonly id: string
  readonly type: string
  readonly variant?: CanvasNodeVariant
  readonly parentId?: string
  readonly noteColor?: CanvasNoteColor
  readonly title: string
  readonly subtitle?: string
  readonly description?: string
  readonly position: CanvasPoint
  readonly width?: number
  readonly height?: number
  readonly collapsed?: boolean
  readonly locked?: boolean
  readonly tone?: CanvasNodeTone
  readonly accentColor?: string
  readonly status?: CanvasNodeStatus
  readonly statusText?: string
  readonly durationMs?: number
  readonly inputs?: readonly CanvasPortDefinition[]
  readonly outputs?: readonly CanvasPortDefinition[]
  readonly outputsSchema?: readonly WorkflowNodeOutputSchema[]
  readonly scopedVariables?: readonly WorkflowNodeOutputSchema[]
  readonly data: unknown
}

export interface CanvasSerializedState {
  readonly version: 1
  readonly nodes: readonly CanvasSerializedNode[]
  readonly edges: readonly CanvasEdge[]
  readonly viewport: CanvasViewport
}

export interface CanvasSnapshot {
  readonly nodes: readonly CanvasNode[]
  readonly edges: readonly CanvasEdge[]
  readonly selectedNodeIds: readonly string[]
  readonly selectedEdgeIds: readonly string[]
  readonly viewport: CanvasViewport
  readonly canUndo: boolean
  readonly canRedo: boolean
}

export interface CanvasLayoutOptions {
  readonly direction?: CanvasLayoutDirection
  readonly nodeGapX?: number
  readonly nodeGapY?: number
  readonly startX?: number
  readonly startY?: number
  readonly measuredSizes?: Readonly<Record<string, CanvasSize>>
}

export interface CanvasViewportPadding {
  readonly top?: number
  readonly right?: number
  readonly bottom?: number
  readonly left?: number
}

export interface CanvasFitViewOptions {
  readonly padding?: number
  readonly viewportPadding?: CanvasViewportPadding
  readonly minZoom?: number
  readonly maxZoom?: number
  readonly nodeIds?: readonly string[]
  readonly measuredSizes?: Readonly<Record<string, CanvasSize>>
}

export interface CanvasFocusNodeOptions {
  readonly zoom?: number
  readonly viewportPadding?: CanvasViewportPadding
  readonly measuredSizes?: Readonly<Record<string, CanvasSize>>
  readonly containerSize?: CanvasSize
}

export interface CanvasControllerOptions {
  readonly initialNodes?: readonly CanvasNode[]
  readonly initialEdges?: readonly CanvasEdge[]
  readonly initialViewport?: CanvasViewport
  readonly registry?: CanvasRegistryHandle
  readonly maxHistory?: number
  readonly minZoom?: number
  readonly maxZoom?: number
  readonly snapToGrid?: boolean
  readonly gridSize?: number
  readonly canConnect?: (
    connection: CanvasConnection,
    nodes: readonly CanvasNode[],
    edges: readonly CanvasEdge[]
  ) => boolean
  readonly onChange?: (snapshot: CanvasSnapshot) => void
}

export interface CanvasAddNodeInput<TData = unknown, TType extends string = string> {
  readonly id?: string
  readonly type: TType
  readonly variant?: CanvasNodeVariant
  readonly parentId?: string
  readonly noteColor?: CanvasNoteColor
  readonly title?: string
  readonly subtitle?: string
  readonly description?: string
  readonly position: CanvasPoint
  readonly width?: number
  readonly height?: number
  readonly minWidth?: number
  readonly minHeight?: number
  readonly resizable?: boolean
  readonly collapsible?: boolean
  readonly collapsed?: boolean
  readonly locked?: boolean
  readonly tone?: CanvasNodeTone
  readonly accentColor?: string
  readonly icon?: ReactNode
  readonly status?: CanvasNodeStatus
  readonly statusText?: string
  readonly durationMs?: number
  readonly inputs?: readonly CanvasPortDefinition[]
  readonly outputs?: readonly CanvasPortDefinition[]
  readonly outputsSchema?: readonly WorkflowNodeOutputSchema[]
  readonly scopedVariables?: readonly WorkflowNodeOutputSchema[]
  readonly data?: TData
}

export interface CanvasDropConnectContext {
  readonly fromNodeId: string
  readonly fromPortId: string
  readonly fromKind: 'input' | 'output'
  readonly worldPoint: CanvasPoint
}

export interface CanvasController {
  readonly getSnapshot: () => CanvasSnapshot
  readonly subscribe: (listener: () => void) => () => void
  readonly replaceGraph: (
    nodes: readonly CanvasNode[],
    edges: readonly CanvasEdge[],
    options?: { readonly recordHistory?: boolean }
  ) => void
  readonly addNode: (input: CanvasAddNodeInput) => CanvasNode
  readonly updateNode: (id: string, patch: CanvasNodePatch) => void
  readonly updateNodeData: <TData = unknown>(
    id: string,
    updater: TData | ((prev: TData) => TData)
  ) => void
  readonly setNodeStatus: (
    id: string,
    status: CanvasNodeStatus,
    options?: { readonly statusText?: string; readonly durationMs?: number }
  ) => void
  readonly toggleNodeCollapse: (id: string, collapsed?: boolean) => void
  readonly reparentNode: (nodeId: string, parentId: string | null | undefined) => void
  readonly removeNodes: (
    ids: readonly string[],
    options?: { readonly cascadeChildren?: boolean }
  ) => void
  readonly moveNodes: (
    positions: Readonly<Record<string, CanvasPoint>>,
    options?: {
      readonly recordHistory?: boolean
      readonly expandContainers?: boolean
    }
  ) => void
  readonly resizeNode: (
    id: string,
    size: CanvasSize,
    options?: { readonly recordHistory?: boolean }
  ) => void
  readonly connect: (
    connection: CanvasConnection,
    extra?: {
      readonly id?: string
      readonly label?: string
      readonly animated?: boolean
    }
  ) => CanvasEdge | null
  readonly updateEdge: (
    id: string,
    patch: Partial<Pick<CanvasEdge, 'label' | 'animated' | 'status' | 'deletable'>>
  ) => void
  readonly removeEdges: (ids: readonly string[]) => void
  readonly insertNodeOnEdge: (
    edgeId: string,
    nodeInput: Omit<CanvasAddNodeInput, 'position'> & {
      readonly position?: CanvasPoint
    },
    options?: {
      readonly measuredSizes?: Readonly<Record<string, CanvasSize>>
      readonly snapToGrid?: boolean
    }
  ) => CanvasNode | null
  readonly appendConnectedNode: (
    sourceNodeId: string,
    sourcePortId: string,
    nodeInput: Omit<CanvasAddNodeInput, 'position'> & {
      readonly position?: CanvasPoint
    },
    options?: {
      readonly measuredSizes?: Readonly<Record<string, CanvasSize>>
      readonly snapToGrid?: boolean
    }
  ) => CanvasNode | null
  readonly prependConnectedNode: (
    targetNodeId: string,
    targetPortId: string,
    nodeInput: Omit<CanvasAddNodeInput, 'position'> & {
      readonly position?: CanvasPoint
    },
    options?: {
      readonly measuredSizes?: Readonly<Record<string, CanvasSize>>
      readonly snapToGrid?: boolean
    }
  ) => CanvasNode | null
  readonly changeNodeType: (
    nodeId: string,
    nodeInput: Omit<CanvasAddNodeInput, 'id' | 'position'>
  ) => CanvasNode | null
  readonly duplicateSelection: (offset?: CanvasPoint) => readonly CanvasNode[]
  readonly deleteSelection: () => void
  readonly selectNodes: (ids: readonly string[], mode?: 'replace' | 'add' | 'toggle') => void
  readonly selectEdges: (ids: readonly string[], mode?: 'replace' | 'add' | 'toggle') => void
  readonly selectAll: () => void
  readonly clearSelection: () => void
  readonly setViewport: (viewport: CanvasViewport) => void
  readonly panBy: (deltaX: number, deltaY: number) => void
  readonly zoomTo: (zoom: number, anchor?: CanvasPoint) => void
  readonly fitView: (containerSize: CanvasSize, options?: CanvasFitViewOptions) => void
  readonly focusNode: {
    (id: string, containerSize: CanvasSize, zoomOrOptions?: number | CanvasFocusNodeOptions): void
    (id: string, options: CanvasFocusNodeOptions & { readonly containerSize: CanvasSize }): void
  }
  readonly autoLayout: (options?: CanvasLayoutOptions) => void
  readonly beginTransaction: () => void
  readonly commitTransaction: () => void
  readonly cancelTransaction: () => void
  readonly undo: () => boolean
  readonly redo: () => boolean
  readonly serialize: () => CanvasSerializedState
  readonly deserialize: (data: CanvasSerializedState) => void
}

export type CanvasSlot =
  | 'root'
  | 'viewport'
  | 'grid'
  | 'world'
  | 'containersLayer'
  | 'edgesLayer'
  | 'edgePath'
  | 'edgeControls'
  | 'nodesLayer'
  | 'node'
  | 'nodeHeader'
  | 'nodeBody'
  | 'port'
  | 'marquee'
  | 'snapGuides'
  | 'controls'
  | 'minimap'
  | 'emptyState'

export interface CanvasLabels {
  readonly canvasRegion: string
  readonly canvasRoleDescription: string
  readonly selectMode: string
  readonly handMode: string
  readonly addNode: string
  readonly addStickyNote: string
  readonly addStickyNoteDescription: string
  readonly stickyNotePlaceholder: string
  readonly noteTitle: string
  readonly noteCategory: string
  readonly defaultNodeCategory: string
  readonly addChildNode: string
  readonly containerEmptyHint: string
  readonly containerSubflow: string
  readonly collapsed: string
  readonly detachFromContainer: string
  readonly childCount: (count: number) => string
  readonly errorCount: (count: number) => string
  readonly warningCount: (count: number) => string
  readonly portInput: string
  readonly portOutput: string
  readonly activeCollaboratorsOnNode: (nodeTitle: string) => string
  readonly collaboratorEditing: (name: string) => string
  readonly collaboratorSelected: (name: string) => string
  readonly searchNodes: string
  readonly findNode: string
  readonly connectNextNode: string
  readonly connectPrevNode: string
  readonly changeNode: string
  readonly runNode: string
  readonly noteColor: string
  readonly autoLayout: string
  readonly snapToGrid: string
  readonly undo: string
  readonly redo: string
  readonly zoomOut: string
  readonly zoomIn: string
  readonly zoomLevel: (percent: string) => string
  readonly fitView: string
  readonly actualSize: string
  readonly toggleMinimap: string
  readonly minimapRegion: string
  readonly nodeActions: string
  readonly collapseNode: string
  readonly expandNode: string
  readonly duplicateNode: string
  readonly deleteNode: string
  readonly deleteEdge: string
  readonly insertNodeOnEdge: string
  readonly addNodeHere: string
  readonly selectAll: string
  readonly statusRunning: string
  readonly statusSuccess: string
  readonly statusError: string
  readonly statusException: string
  readonly statusSkipped: string
  readonly emptyTitle: string
  readonly emptyDescription: string
  readonly clearSearch: string
  readonly noMatchingNodes: string
  readonly showCollaboratorCursors: string
  readonly hideCollaboratorCursors: string
}

export const DEFAULT_CANVAS_LABELS: CanvasLabels = {
  canvasRegion: 'Workflow canvas',
  canvasRoleDescription: 'interactive workflow canvas',
  selectMode: 'Select (V)',
  handMode: 'Hand / Pan (H)',
  addNode: 'Add node',
  addStickyNote: 'Sticky Note',
  addStickyNoteDescription: 'Add a freeform annotation card',
  stickyNotePlaceholder: 'Write a workflow note…',
  noteTitle: 'Note title',
  noteCategory: 'Annotation',
  defaultNodeCategory: 'Nodes',
  addChildNode: 'Add child node',
  containerEmptyHint: 'Add nodes inside this container',
  containerSubflow: 'Sub-flow',
  collapsed: 'collapsed',
  detachFromContainer: 'Detach from container',
  childCount: (count) => `${count} ${count === 1 ? 'node' : 'nodes'}`,
  errorCount: (count) => `${count} ${count === 1 ? 'error' : 'errors'}`,
  warningCount: (count) => `${count} ${count === 1 ? 'warning' : 'warnings'}`,
  portInput: 'input',
  portOutput: 'output',
  activeCollaboratorsOnNode: (nodeTitle) => `Active collaborators on ${nodeTitle}`,
  collaboratorEditing: (name) => `${name} (editing)`,
  collaboratorSelected: (name) => `${name} (selected)`,
  searchNodes: 'Search nodes…',
  findNode: 'Jump to node',
  connectNextNode: 'Add next node',
  connectPrevNode: 'Add previous node',
  changeNode: 'Change block',
  runNode: 'Run this step',
  noteColor: 'Note color',
  autoLayout: 'Auto layout',
  snapToGrid: 'Snap to grid',
  undo: 'Undo',
  redo: 'Redo',
  zoomOut: 'Zoom out',
  zoomIn: 'Zoom in',
  zoomLevel: (percent) => `Zoom (${percent})`,
  fitView: 'Fit view',
  actualSize: 'Reset to 100%',
  toggleMinimap: 'Toggle minimap',
  minimapRegion: 'Canvas minimap',
  nodeActions: 'Node actions',
  collapseNode: 'Collapse node',
  expandNode: 'Expand node',
  duplicateNode: 'Duplicate',
  deleteNode: 'Delete',
  deleteEdge: 'Remove connection',
  insertNodeOnEdge: 'Insert node on connection',
  addNodeHere: 'Add node here',
  selectAll: 'Select all',
  statusRunning: 'Running',
  statusSuccess: 'Succeeded',
  statusError: 'Failed',
  statusException: 'Exception',
  statusSkipped: 'Skipped',
  emptyTitle: 'Empty canvas',
  emptyDescription: 'Add a node from the toolbar below to start building.',
  clearSearch: 'Clear search',
  noMatchingNodes: 'No matching nodes.',
  showCollaboratorCursors: 'Show collaborator cursors',
  hideCollaboratorCursors: 'Hide collaborator cursors'
}

export interface CanvasNodeIssueSummary {
  readonly errors: number
  readonly warnings: number
}

export interface CanvasCollaborator {
  readonly id: string
  readonly name: string
  readonly color: string
  readonly avatarUrl?: string
  readonly cursor?: CanvasPoint | null
  readonly selectedNodeIds?: readonly string[]
  readonly editingNodeId?: string | null
  readonly isSelf?: boolean
  readonly lastSeenAt?: number
}

export interface CanvasBaseProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'contextMenu' | 'onSelect'
> {
  readonly registry?: CanvasRegistryHandle
  readonly nodeCatalog?: readonly CanvasNodeCatalogItem[]
  readonly renderNode?: (context: CanvasNodeRenderContext) => ReactNode
  readonly renderNodeHeaderActions?: (node: CanvasNode) => ReactNode
  readonly renderNodeFloatingToolbar?: (node: CanvasNode) => ReactNode
  readonly onRunNode?: (node: CanvasNode) => void
  readonly onAddChildNode?: (containerNode: CanvasNode) => void
  readonly onDropConnectNew?: (context: CanvasDropConnectContext) => void
  readonly onChangeNodeType?: (node: CanvasNode, item: CanvasNodeCatalogItem) => void
  readonly enableNotes?: boolean
  readonly highlightedNodeIds?: readonly string[]
  readonly issueCountByNodeId?: Readonly<Record<string, CanvasNodeIssueSummary>>
  readonly collaborators?: readonly CanvasCollaborator[]
  readonly showCollaboratorCursors?: boolean
  readonly defaultShowCollaboratorCursors?: boolean
  readonly onShowCollaboratorCursorsChange?: (visible: boolean) => void
  readonly onCursorMove?: (worldPoint: CanvasPoint | null) => void
  readonly interactionMode?: CanvasInteractionMode
  readonly defaultInteractionMode?: CanvasInteractionMode
  readonly onInteractionModeChange?: (mode: CanvasInteractionMode) => void
  readonly controlsLayout?: CanvasControlsLayout
  readonly portLabels?: boolean
  readonly nodeIconStyle?: CanvasNodeIconStyle
  readonly edgeStyle?: CanvasEdgeStyle
  readonly layoutDirection?: CanvasLayoutDirection
  readonly showGrid?: boolean
  readonly showControls?: boolean
  readonly showMinimap?: boolean
  readonly defaultShowMinimap?: boolean
  readonly onShowMinimapChange?: (visible: boolean) => void
  readonly snapToGrid?: boolean
  readonly defaultSnapToGrid?: boolean
  readonly onSnapToGridChange?: (snap: boolean) => void
  readonly snapGuides?: boolean
  readonly gridSize?: number
  readonly minZoom?: number
  readonly maxZoom?: number
  readonly readOnly?: boolean
  readonly fitViewOnMount?: boolean
  readonly viewportPadding?: CanvasViewportPadding
  readonly contextMenu?: boolean
  readonly getCanvasMenuItems?: (worldPoint: CanvasPoint) => CanvasMenuCustomization | undefined
  readonly getNodeMenuItems?: (node: CanvasNode) => CanvasMenuCustomization | undefined
  readonly canConnect?: (
    connection: CanvasConnection,
    nodes: readonly CanvasNode[],
    edges: readonly CanvasEdge[]
  ) => boolean
  readonly onNodeClick?: (node: CanvasNode) => void
  readonly onNodeDoubleClick?: (node: CanvasNode) => void
  readonly onEdgeClick?: (edge: CanvasEdge) => void
  readonly onPaneClick?: () => void
  readonly onSelectionChange?: (selection: {
    readonly nodeIds: readonly string[]
    readonly edgeIds: readonly string[]
  }) => void
  readonly onViewportChange?: (viewport: CanvasViewport) => void
  readonly topStartOverlay?: ReactNode
  readonly topEndOverlay?: ReactNode
  readonly bottomOverlay?: ReactNode
  readonly controlsExtra?: ReactNode
  readonly emptyState?: ReactNode
  readonly labels?: Partial<CanvasLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<CanvasSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export interface CanvasControlledProps extends CanvasBaseProps {
  readonly controller?: undefined
  readonly nodes?: readonly CanvasNode[]
  readonly defaultNodes?: readonly CanvasNode[]
  readonly edges?: readonly CanvasEdge[]
  readonly defaultEdges?: readonly CanvasEdge[]
  readonly viewport?: CanvasViewport
  readonly defaultViewport?: CanvasViewport
  readonly onNodesChange?: (nodes: readonly CanvasNode[]) => void
  readonly onEdgesChange?: (edges: readonly CanvasEdge[]) => void
  readonly onConnect?: (connection: CanvasConnection) => void
}

export interface CanvasControllerDrivenProps extends CanvasBaseProps {
  readonly controller: CanvasController
  readonly nodes?: undefined
  readonly defaultNodes?: undefined
  readonly edges?: undefined
  readonly defaultEdges?: undefined
  readonly viewport?: undefined
  readonly defaultViewport?: undefined
  readonly onNodesChange?: undefined
  readonly onEdgesChange?: undefined
  readonly onConnect?: undefined
}

export type CanvasProps = CanvasControlledProps | CanvasControllerDrivenProps
