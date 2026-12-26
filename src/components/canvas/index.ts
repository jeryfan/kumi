// Public barrel for @jeryfan/kumi/canvas (freeform infinite spatial canvas — explicit named exports only, zero optional peers).
export { Canvas } from './Canvas.js'
export { DEFAULT_CANVAS_LABELS } from './types.js'
export {
  buildAiContextPayload,
  CANVAS_ANCHOR_SIDES,
  CANVAS_MAX_HISTORY,
  CANVAS_MAX_ZOOM,
  CANVAS_MIN_FRAME_HEIGHT,
  CANVAS_MIN_FRAME_WIDTH,
  CANVAS_MIN_ITEM_HEIGHT,
  CANVAS_MIN_ITEM_WIDTH,
  CANVAS_MIN_ZOOM,
  CANVAS_RESIZE_HANDLES,
  CANVAS_SNAP_THRESHOLD,
  CANVAS_STICKY_COLORS,
  canRedoCanvasHistory,
  canUndoCanvasHistory,
  computeAlignmentSnap,
  computeBoundingRect,
  computeCanvasEdgePath,
  computeCanvasFitViewport,
  computeDraftEdgePath,
  createCanvasHistory,
  extractSafeDomain,
  findTargetItemAtWorldPoint,
  getItemAnchorPoint,
  getItemsInsideFrame,
  isSafeCanvasUrl,
  pushCanvasHistory,
  redoCanvasHistory,
  resizeRectByHandle,
  undoCanvasHistory
} from './utils.js'
export {
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  normalizeMarqueeRect,
  rectsIntersect,
  screenToWorld,
  worldToScreen,
  zoomViewportAtPoint
} from './viewport.js'
export type {
  CanvasAiContextPayload,
  CanvasAlignGuide,
  CanvasAnchorSide,
  CanvasEdge,
  CanvasHistory,
  CanvasHistorySnapshot,
  CanvasItem,
  CanvasItemKind,
  CanvasItemRenderContext,
  CanvasLabels,
  CanvasProps,
  CanvasResizeHandle,
  CanvasSlot,
  CanvasStickyColor,
  CanvasTool
} from './types.js'
export type { CanvasEdgeGeometry, CanvasSnapResult } from './utils.js'
export type { CanvasPoint, CanvasRect, CanvasViewport } from './viewport.js'
