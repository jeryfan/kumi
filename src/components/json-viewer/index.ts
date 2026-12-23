// Explicit public barrel for @jeryfan/kumi/json-viewer (L2 viewers component; zero optional peers).
export { JsonViewer } from './JsonViewer.js'
export {
  buildFlattenedJsonTree,
  classifyJsonValue,
  collectDefaultExpandedPaths,
  formatJsonPathSegment,
  parseJsonTextSafe,
  searchJsonValue,
  serializeJsonSafely,
  splitJsonHighlightSegments,
  type FlattenedJsonTree,
  type JsonHighlightSegment,
  type JsonParseFailure,
  type JsonParseResult,
  type JsonSearchIndex
} from './jsonUtils.js'
export { jsonViewerPlugin, type JsonViewerPluginOptions } from './plugin.js'
export {
  DEFAULT_JSON_VIEWER_LABELS,
  type JsonTreeNode,
  type JsonValueKind,
  type JsonViewerLabels,
  type JsonViewerProps,
  type JsonViewerSlot,
  type JsonViewMode
} from './types.js'
