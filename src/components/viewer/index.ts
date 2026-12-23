// Public barrel for @jeryfan/kumi/viewer (zero optional peers; explicit named exports only).
export {
  HtmlViewer,
  type HtmlViewerPluginOptions,
  type HtmlViewerProps
} from './builtins/HtmlViewer.js'
export { ImageViewer, type ImageViewerProps } from './builtins/ImageViewer.js'
export { MediaViewer, type MediaViewerProps } from './builtins/MediaViewer.js'
export {
  TextViewer,
  type TextViewerPluginOptions,
  type TextViewerProps
} from './builtins/TextViewer.js'
export {
  useViewerFindMatch,
  useViewerStageControls,
  useViewerStatus,
  useViewerToolbarActions,
  ViewerRailPortal,
  type ViewerRailMeta,
  type ViewerRailPortalProps,
  type ViewerStageControls
} from './context.js'
export { FileViewer } from './FileViewer.js'
export { LightboxOverlay, type LightboxOverlayProps } from './LightboxOverlay.js'
export {
  builtinViewerPlugins,
  createViewerRegistry,
  getResourceExtension,
  matchesResource,
  normalizeMimeType,
  type BuiltinViewerPluginsOptions,
  type ResourceMatcher
} from './registry.js'
export {
  isSafeViewerUrl,
  rewriteStaticHtmlLinks,
  sanitizeHtml,
  sanitizeMarkdownHtml
} from './sanitize.js'
export {
  copyToArrayBuffer,
  createManagedObjectUrl,
  formatBytes,
  isAbortError,
  readSourceAsBytes,
  readSourceAsText,
  resolveViewerSource,
  ViewerSourceError,
  ViewerTooLargeError,
  type ManagedObjectUrl,
  type ResolveViewerSourceOptions
} from './source.js'
export {
  DEFAULT_FILE_VIEWER_LABELS,
  mergeFileViewerLabels,
  type FileViewerClassNames,
  type FileViewerLabels,
  type FileViewerProps,
  type FileViewerSlot,
  type StandaloneViewerProps,
  type ViewerCapabilities,
  type ViewerFindMatchReport,
  type ViewerOutlineItem,
  type ViewerPlugin,
  type ViewerRegistry,
  type ViewerRenderContext,
  type ViewerResolvedSource,
  type ViewerResource,
  type ViewerSource,
  type ViewerStatus,
  type ViewerThumbnailItem,
  type ViewerToolbarAction,
  type ViewerToolbarProps,
  type ViewerToolbarVariant
} from './types.js'
export { useManagedObjectUrl } from './useObjectUrl.js'
export { ViewerFindBar, type ViewerFindBarProps } from './ViewerFindBar.js'
export { ViewerOutlineRail, type ViewerOutlineRailProps } from './ViewerOutlineRail.js'
export {
  ViewerStateView,
  type ViewerStateKind,
  type ViewerStateViewProps
} from './ViewerStateView.js'
export { ViewerThumbnailRail, type ViewerThumbnailRailProps } from './ViewerThumbnailRail.js'
export { ViewerToolbar } from './ViewerToolbar.js'
export {
  findChild,
  findChildren,
  findDescendants,
  getAttr,
  getTextContent,
  parseXml,
  XmlParseError,
  type ParseXmlOptions,
  type XmlElement,
  type XmlNode,
  type XmlParseErrorCode,
  type XmlText
} from './xml.js'
export { ZoomableStage, type ZoomableFitMode, type ZoomableStageProps } from './ZoomableStage.js'
