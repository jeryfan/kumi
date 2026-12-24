// Public barrel for @jeryfan/kumi/slides (optional peer: @zip.js/zip.js; explicit named exports only; never exports worker.ts).
export {
  createSlidesWorkerHandler,
  type SlidesWorkerParseOptions,
  type SlidesWorkerPostMessage,
  type SlidesWorkerRequest,
  type SlidesWorkerResponse
} from './handler.js'
export {
  parsePptx,
  SlidesParseError,
  validateZipEntryPath,
  type ParsedPresentation,
  type ParsedSlide,
  type SlideBackgroundImage,
  type SlideBounds,
  type SlideCustomPath,
  type SlideCustomPathFillMode,
  type SlideDecoration,
  type SlideImage,
  type SlideParagraph,
  type SlidesParseErrorCode,
  type SlidesParseOptions,
  type SlideTable,
  type SlideTableCell,
  type SlideTextBox,
  type SlideTextRun
} from './parser.js'
export { slidesViewerPlugin, type SlidesViewerPluginOptions } from './plugin.js'
export {
  DEFAULT_SLIDES_VIEWER_LABELS,
  SlidesViewer,
  type SlidesViewerLabels,
  type SlidesViewerOptions,
  type SlidesViewerProps
} from './SlidesViewer.js'
