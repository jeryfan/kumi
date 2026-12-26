// Public types, slots, labels, and controller/registry contracts for @jeryfan/kumi/workflow (L2 editors domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { WorkflowNodeOutputSchema } from './workflowTypes.js'

export type WorkflowPoint = {
  readonly x: number
  readonly y: number
}

export type WorkflowSize = {
  readonly width: number
  readonly height: number
}

export type WorkflowRect = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export type WorkflowViewport = {
  readonly x: number
  readonly y: number
  readonly zoom: number
}

export type WorkflowInteractionMode = 'select' | 'hand'
export type WorkflowControlsLayout = 'dock' | 'rail'
export type WorkflowNodeIconStyle = 'tinted' | 'solid'
export type WorkflowEdgeStyle = 'bezier' | 'smoothstep'
export type WorkflowLayoutDirection = 'LR' | 'TB'
export type WorkflowPortSide = 'left' | 'right' | 'top' | 'bottom'
export type WorkflowNodeTone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger'
export type WorkflowNodeStatus = 'idle' | 'running' | 'success' | 'error' | 'exception' | 'skipped'
export type WorkflowEdgeStatus =
  | 'idle'
  | 'active'
  | 'running'
  | 'success'
  | 'error'
  | 'exception'
  | 'skipped'
export type WorkflowNodeVariant = 'default' | 'note' | 'container'
export type WorkflowNoteColor = 'amber' | 'sky' | 'sage' | 'rose' | 'violet' | 'slate'

export interface WorkflowPortDefinition {
  readonly id: string
  readonly label?: string
  readonly side?: WorkflowPortSide
  readonly dataType?: string
  readonly maxConnections?: number
  readonly required?: boolean
  readonly color?: string
  /** When true, the port is rendered inline inside the custom node body via `renderPort(portId)`. */
  readonly inline?: boolean
  /** Hide the generic footer port label row for compact side-handle nodes. */
  readonly hideLabel?: boolean
}

export interface WorkflowNodeDataMap {
  readonly [type: string]: unknown
}

export interface WorkflowNode<TData = unknown, TType extends string = string> {
  readonly id: string
  readonly type: TType
  readonly variant?: WorkflowNodeVariant
  readonly parentId?: string
  readonly noteColor?: WorkflowNoteColor
  readonly title: string
  readonly subtitle?: string
  readonly description?: string
  readonly position: WorkflowPoint
  readonly width?: number
  readonly height?: number
  readonly minWidth?: number
  readonly minHeight?: number
  readonly resizable?: boolean
  readonly collapsible?: boolean
  readonly collapsed?: boolean
  readonly locked?: boolean
  readonly tone?: WorkflowNodeTone
  readonly accentColor?: string
  readonly icon?: ReactNode
  readonly status?: WorkflowNodeStatus
  readonly statusText?: string
  readonly durationMs?: number
  readonly inputs?: readonly WorkflowPortDefinition[]
  readonly outputs?: readonly WorkflowPortDefinition[]
  readonly outputsSchema?: readonly WorkflowNodeOutputSchema[]
  /** Container-scoped upstream variables (e.g. `item`, `index`, `loop.*`) visible only to descendants. */
  readonly scopedVariables?: readonly WorkflowNodeOutputSchema[]
  readonly data: TData
}

export interface WorkflowEdge {
  readonly id: string
  readonly source: string
  readonly sourcePort: string
  readonly target: string
  readonly targetPort: string
  readonly label?: string
  readonly animated?: boolean
  readonly status?: WorkflowEdgeStatus
  readonly deletable?: boolean
}

export interface WorkflowConnection {
  readonly source: string
  readonly sourcePort: string
  readonly target: string
  readonly targetPort: string
}

export interface WorkflowNodeCatalogItem<TData = unknown, TType extends string = string> {
  readonly type: TType
  readonly variant?: WorkflowNodeVariant
  readonly noteColor?: WorkflowNoteColor
  readonly label: string
  readonly description?: string
  readonly category?: string
  readonly icon?: ReactNode
  readonly tone?: WorkflowNodeTone
  readonly accentColor?: string
  readonly defaultWidth?: number
  readonly defaultHeight?: number
  readonly resizable?: boolean
  readonly collapsible?: boolean
  readonly inputs?: readonly WorkflowPortDefinition[]
  readonly outputs?: readonly WorkflowPortDefinition[]
  readonly outputsSchema?: readonly WorkflowNodeOutputSchema[]
  readonly scopedVariables?: readonly WorkflowNodeOutputSchema[]
  readonly createData?: () => TData
}

export interface WorkflowNodeRenderContext<TData = unknown, TType extends string = string> {
  readonly node: WorkflowNode<TData, TType>
  readonly selected: boolean
  readonly collapsed: boolean
  readonly readOnly: boolean
  readonly updateData: (updater: TData | ((prev: TData) => TData)) => void
  readonly updateNode: (patch: WorkflowNodePatch<TData>) => void
  /** Render a wireable port handle (with quick-connect + picker) inline inside a branch row. */
  readonly renderPort: (portId: string, kind?: 'input' | 'output') => ReactNode
}

export interface WorkflowNodePatch<TData = unknown> {
  readonly variant?: WorkflowNodeVariant
  readonly parentId?: string
  readonly noteColor?: WorkflowNoteColor
  readonly title?: string
  readonly subtitle?: string
  readonly description?: string
  readonly position?: WorkflowPoint
  readonly width?: number
  readonly height?: number
  readonly collapsed?: boolean
  readonly locked?: boolean
  readonly tone?: WorkflowNodeTone
  readonly accentColor?: string
  readonly icon?: ReactNode
  readonly status?: WorkflowNodeStatus
  readonly statusText?: string
  readonly durationMs?: number
  readonly inputs?: readonly WorkflowPortDefinition[]
  readonly outputs?: readonly WorkflowPortDefinition[]
  readonly outputsSchema?: readonly WorkflowNodeOutputSchema[]
  readonly scopedVariables?: readonly WorkflowNodeOutputSchema[]
  readonly data?: TData
}

export interface WorkflowNodeTypeDefinition<
  TData = unknown,
  TType extends string = string
> extends WorkflowNodeCatalogItem<TData, TType> {
  readonly render?: (context: WorkflowNodeRenderContext<TData, TType>) => ReactNode
}

export interface WorkflowRegistryHandle {
  get(type: string): WorkflowNodeTypeDefinition | undefined
  list(): readonly WorkflowNodeTypeDefinition[]
  has(type: string): boolean
}

export interface WorkflowRegistry<
  TMap extends object = Record<string, unknown>
> extends WorkflowRegistryHandle {
  register<K extends string & keyof TMap>(
    definition: WorkflowNodeTypeDefinition<TMap[K], K>
  ): WorkflowRegistry<TMap>
  register<K extends string, TData = unknown>(
    definition: WorkflowNodeTypeDefinition<TData, K>
  ): WorkflowRegistry<TMap & Record<K, TData>>
}

export interface WorkflowMenuActionItem {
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

export interface WorkflowMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

export interface WorkflowMenuSubmenuItem {
  readonly type: 'submenu'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly items: readonly WorkflowMenuItem[]
}

export type WorkflowMenuItem =
  | WorkflowMenuActionItem
  | WorkflowMenuSeparator
  | WorkflowMenuSubmenuItem

export interface WorkflowMenuCustomization {
  readonly placement?: 'before' | 'after' | 'replace'
  readonly items: readonly WorkflowMenuItem[]
}

export interface WorkflowSerializedNode {
  readonly id: string
  readonly type: string
  readonly variant?: WorkflowNodeVariant
  readonly parentId?: string
  readonly noteColor?: WorkflowNoteColor
  readonly title: string
  readonly subtitle?: string
  readonly description?: string
  readonly position: WorkflowPoint
  readonly width?: number
  readonly height?: number
  readonly collapsed?: boolean
  readonly locked?: boolean
  readonly tone?: WorkflowNodeTone
  readonly accentColor?: string
  readonly status?: WorkflowNodeStatus
  readonly statusText?: string
  readonly durationMs?: number
  readonly inputs?: readonly WorkflowPortDefinition[]
  readonly outputs?: readonly WorkflowPortDefinition[]
  readonly outputsSchema?: readonly WorkflowNodeOutputSchema[]
  readonly scopedVariables?: readonly WorkflowNodeOutputSchema[]
  readonly data: unknown
}

export interface WorkflowSerializedState {
  readonly version: 1
  readonly nodes: readonly WorkflowSerializedNode[]
  readonly edges: readonly WorkflowEdge[]
  readonly viewport: WorkflowViewport
}

export interface WorkflowSnapshot {
  readonly nodes: readonly WorkflowNode[]
  readonly edges: readonly WorkflowEdge[]
  readonly selectedNodeIds: readonly string[]
  readonly selectedEdgeIds: readonly string[]
  readonly viewport: WorkflowViewport
  readonly canUndo: boolean
  readonly canRedo: boolean
}

export interface WorkflowLayoutOptions {
  readonly direction?: WorkflowLayoutDirection
  readonly nodeGapX?: number
  readonly nodeGapY?: number
  readonly startX?: number
  readonly startY?: number
  readonly measuredSizes?: Readonly<Record<string, WorkflowSize>>
}

export interface WorkflowViewportPadding {
  readonly top?: number
  readonly right?: number
  readonly bottom?: number
  readonly left?: number
}

export interface WorkflowFitViewOptions {
  readonly padding?: number
  readonly viewportPadding?: WorkflowViewportPadding
  readonly minZoom?: number
  readonly maxZoom?: number
  readonly nodeIds?: readonly string[]
  readonly measuredSizes?: Readonly<Record<string, WorkflowSize>>
}

export interface WorkflowFocusNodeOptions {
  readonly zoom?: number
  readonly viewportPadding?: WorkflowViewportPadding
  readonly measuredSizes?: Readonly<Record<string, WorkflowSize>>
  readonly containerSize?: WorkflowSize
}

export interface WorkflowControllerOptions {
  readonly initialNodes?: readonly WorkflowNode[]
  readonly initialEdges?: readonly WorkflowEdge[]
  readonly initialViewport?: WorkflowViewport
  readonly registry?: WorkflowRegistryHandle
  readonly maxHistory?: number
  readonly minZoom?: number
  readonly maxZoom?: number
  readonly snapToGrid?: boolean
  readonly gridSize?: number
  readonly canConnect?: (
    connection: WorkflowConnection,
    nodes: readonly WorkflowNode[],
    edges: readonly WorkflowEdge[]
  ) => boolean
  readonly onChange?: (snapshot: WorkflowSnapshot) => void
}

export interface WorkflowAddNodeInput<TData = unknown, TType extends string = string> {
  readonly id?: string
  readonly type: TType
  readonly variant?: WorkflowNodeVariant
  readonly parentId?: string
  readonly noteColor?: WorkflowNoteColor
  readonly title?: string
  readonly subtitle?: string
  readonly description?: string
  readonly position: WorkflowPoint
  readonly width?: number
  readonly height?: number
  readonly minWidth?: number
  readonly minHeight?: number
  readonly resizable?: boolean
  readonly collapsible?: boolean
  readonly collapsed?: boolean
  readonly locked?: boolean
  readonly tone?: WorkflowNodeTone
  readonly accentColor?: string
  readonly icon?: ReactNode
  readonly status?: WorkflowNodeStatus
  readonly statusText?: string
  readonly durationMs?: number
  readonly inputs?: readonly WorkflowPortDefinition[]
  readonly outputs?: readonly WorkflowPortDefinition[]
  readonly outputsSchema?: readonly WorkflowNodeOutputSchema[]
  readonly scopedVariables?: readonly WorkflowNodeOutputSchema[]
  readonly data?: TData
}

export interface WorkflowDropConnectContext {
  readonly fromNodeId: string
  readonly fromPortId: string
  readonly fromKind: 'input' | 'output'
  readonly worldPoint: WorkflowPoint
}

export interface WorkflowController {
  readonly getSnapshot: () => WorkflowSnapshot
  readonly subscribe: (listener: () => void) => () => void
  readonly replaceGraph: (
    nodes: readonly WorkflowNode[],
    edges: readonly WorkflowEdge[],
    options?: { readonly recordHistory?: boolean }
  ) => void
  readonly addNode: (input: WorkflowAddNodeInput) => WorkflowNode
  readonly updateNode: (id: string, patch: WorkflowNodePatch) => void
  readonly updateNodeData: <TData = unknown>(
    id: string,
    updater: TData | ((prev: TData) => TData)
  ) => void
  readonly setNodeStatus: (
    id: string,
    status: WorkflowNodeStatus,
    options?: { readonly statusText?: string; readonly durationMs?: number }
  ) => void
  readonly toggleNodeCollapse: (id: string, collapsed?: boolean) => void
  readonly reparentNode: (nodeId: string, parentId: string | null | undefined) => void
  readonly removeNodes: (
    ids: readonly string[],
    options?: { readonly cascadeChildren?: boolean }
  ) => void
  readonly moveNodes: (
    positions: Readonly<Record<string, WorkflowPoint>>,
    options?: {
      readonly recordHistory?: boolean
      readonly expandContainers?: boolean
    }
  ) => void
  readonly resizeNode: (
    id: string,
    size: WorkflowSize,
    options?: { readonly recordHistory?: boolean }
  ) => void
  readonly connect: (
    connection: WorkflowConnection,
    extra?: {
      readonly id?: string
      readonly label?: string
      readonly animated?: boolean
    }
  ) => WorkflowEdge | null
  readonly updateEdge: (
    id: string,
    patch: Partial<Pick<WorkflowEdge, 'label' | 'animated' | 'status' | 'deletable'>>
  ) => void
  readonly removeEdges: (ids: readonly string[]) => void
  readonly insertNodeOnEdge: (
    edgeId: string,
    nodeInput: Omit<WorkflowAddNodeInput, 'position'> & {
      readonly position?: WorkflowPoint
    },
    options?: {
      readonly measuredSizes?: Readonly<Record<string, WorkflowSize>>
      readonly snapToGrid?: boolean
    }
  ) => WorkflowNode | null
  readonly appendConnectedNode: (
    sourceNodeId: string,
    sourcePortId: string,
    nodeInput: Omit<WorkflowAddNodeInput, 'position'> & {
      readonly position?: WorkflowPoint
    },
    options?: {
      readonly measuredSizes?: Readonly<Record<string, WorkflowSize>>
      readonly snapToGrid?: boolean
    }
  ) => WorkflowNode | null
  readonly prependConnectedNode: (
    targetNodeId: string,
    targetPortId: string,
    nodeInput: Omit<WorkflowAddNodeInput, 'position'> & {
      readonly position?: WorkflowPoint
    },
    options?: {
      readonly measuredSizes?: Readonly<Record<string, WorkflowSize>>
      readonly snapToGrid?: boolean
    }
  ) => WorkflowNode | null
  readonly changeNodeType: (
    nodeId: string,
    nodeInput: Omit<WorkflowAddNodeInput, 'id' | 'position'>
  ) => WorkflowNode | null
  readonly duplicateSelection: (offset?: WorkflowPoint) => readonly WorkflowNode[]
  readonly deleteSelection: () => void
  readonly selectNodes: (ids: readonly string[], mode?: 'replace' | 'add' | 'toggle') => void
  readonly selectEdges: (ids: readonly string[], mode?: 'replace' | 'add' | 'toggle') => void
  readonly selectAll: () => void
  readonly clearSelection: () => void
  readonly setViewport: (viewport: WorkflowViewport) => void
  readonly panBy: (deltaX: number, deltaY: number) => void
  readonly zoomTo: (zoom: number, anchor?: WorkflowPoint) => void
  readonly fitView: (containerSize: WorkflowSize, options?: WorkflowFitViewOptions) => void
  readonly focusNode: {
    (
      id: string,
      containerSize: WorkflowSize,
      zoomOrOptions?: number | WorkflowFocusNodeOptions
    ): void
    (id: string, options: WorkflowFocusNodeOptions & { readonly containerSize: WorkflowSize }): void
  }
  readonly autoLayout: (options?: WorkflowLayoutOptions) => void
  readonly beginTransaction: () => void
  readonly commitTransaction: () => void
  readonly cancelTransaction: () => void
  readonly undo: () => boolean
  readonly redo: () => boolean
  readonly serialize: () => WorkflowSerializedState
  readonly deserialize: (data: WorkflowSerializedState) => void
}

export type WorkflowSlot =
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

export interface WorkflowLabels {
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

export const DEFAULT_WORKFLOW_LABELS: WorkflowLabels = {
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

export interface WorkflowNodeIssueSummary {
  readonly errors: number
  readonly warnings: number
}

export interface WorkflowCollaborator {
  readonly id: string
  readonly name: string
  readonly color: string
  readonly avatarUrl?: string
  readonly cursor?: WorkflowPoint | null
  readonly selectedNodeIds?: readonly string[]
  readonly editingNodeId?: string | null
  readonly isSelf?: boolean
  readonly lastSeenAt?: number
}

export interface WorkflowBaseProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'contextMenu' | 'onSelect'
> {
  readonly registry?: WorkflowRegistryHandle
  readonly nodeCatalog?: readonly WorkflowNodeCatalogItem[]
  readonly renderNode?: (context: WorkflowNodeRenderContext) => ReactNode
  readonly renderNodeHeaderActions?: (node: WorkflowNode) => ReactNode
  readonly renderNodeFloatingToolbar?: (node: WorkflowNode) => ReactNode
  readonly onRunNode?: (node: WorkflowNode) => void
  readonly onAddChildNode?: (containerNode: WorkflowNode) => void
  readonly onDropConnectNew?: (context: WorkflowDropConnectContext) => void
  readonly onChangeNodeType?: (node: WorkflowNode, item: WorkflowNodeCatalogItem) => void
  readonly enableNotes?: boolean
  readonly highlightedNodeIds?: readonly string[]
  readonly issueCountByNodeId?: Readonly<Record<string, WorkflowNodeIssueSummary>>
  readonly collaborators?: readonly WorkflowCollaborator[]
  readonly showCollaboratorCursors?: boolean
  readonly defaultShowCollaboratorCursors?: boolean
  readonly onShowCollaboratorCursorsChange?: (visible: boolean) => void
  readonly onCursorMove?: (worldPoint: WorkflowPoint | null) => void
  readonly interactionMode?: WorkflowInteractionMode
  readonly defaultInteractionMode?: WorkflowInteractionMode
  readonly onInteractionModeChange?: (mode: WorkflowInteractionMode) => void
  readonly controlsLayout?: WorkflowControlsLayout
  readonly portLabels?: boolean
  readonly nodeIconStyle?: WorkflowNodeIconStyle
  readonly edgeStyle?: WorkflowEdgeStyle
  readonly layoutDirection?: WorkflowLayoutDirection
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
  readonly viewportPadding?: WorkflowViewportPadding
  readonly contextMenu?: boolean
  readonly getCanvasMenuItems?: (worldPoint: WorkflowPoint) => WorkflowMenuCustomization | undefined
  readonly getNodeMenuItems?: (node: WorkflowNode) => WorkflowMenuCustomization | undefined
  readonly canConnect?: (
    connection: WorkflowConnection,
    nodes: readonly WorkflowNode[],
    edges: readonly WorkflowEdge[]
  ) => boolean
  readonly onNodeClick?: (node: WorkflowNode) => void
  readonly onNodeDoubleClick?: (node: WorkflowNode) => void
  readonly onEdgeClick?: (edge: WorkflowEdge) => void
  readonly onPaneClick?: () => void
  readonly onSelectionChange?: (selection: {
    readonly nodeIds: readonly string[]
    readonly edgeIds: readonly string[]
  }) => void
  readonly onViewportChange?: (viewport: WorkflowViewport) => void
  readonly topStartOverlay?: ReactNode
  readonly topEndOverlay?: ReactNode
  readonly bottomOverlay?: ReactNode
  readonly controlsExtra?: ReactNode
  readonly emptyState?: ReactNode
  readonly labels?: Partial<WorkflowLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export interface WorkflowControlledProps extends WorkflowBaseProps {
  readonly controller?: undefined
  readonly nodes?: readonly WorkflowNode[]
  readonly defaultNodes?: readonly WorkflowNode[]
  readonly edges?: readonly WorkflowEdge[]
  readonly defaultEdges?: readonly WorkflowEdge[]
  readonly viewport?: WorkflowViewport
  readonly defaultViewport?: WorkflowViewport
  readonly onNodesChange?: (nodes: readonly WorkflowNode[]) => void
  readonly onEdgesChange?: (edges: readonly WorkflowEdge[]) => void
  readonly onConnect?: (connection: WorkflowConnection) => void
}

export interface WorkflowControllerDrivenProps extends WorkflowBaseProps {
  readonly controller: WorkflowController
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

export type WorkflowProps = WorkflowControlledProps | WorkflowControllerDrivenProps
