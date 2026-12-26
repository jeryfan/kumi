// Public TypeScript contracts, slot names, and default English labels for @jeryfan/kumi/viewer.
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type ViewerResolvedSource =
  /** Caller-owned URL; pass kind: 'blob' when you want FileViewer to manage ObjectURL lifecycle safely under React 19 StrictMode. */
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'bytes'; readonly bytes: Uint8Array | ArrayBuffer }
  | { readonly kind: 'blob'; readonly blob: Blob }

export type ViewerSource =
  | ViewerResolvedSource
  | {
      readonly kind: 'loader'
      readonly load: (signal: AbortSignal) => Promise<ViewerResolvedSource>
    }

export interface ViewerResource {
  readonly id?: string
  readonly name: string
  readonly mimeType?: string
  readonly extension?: string
  readonly size?: number
  readonly source: ViewerSource
  readonly meta?: Readonly<Record<string, unknown>>
}

export type ViewerStatus = 'idle' | 'loading' | 'ready' | 'error' | 'too-large' | 'unsupported'

export interface ViewerCapabilities {
  readonly zoom?: boolean
  readonly rotate?: boolean
  readonly find?: boolean
  readonly outline?: boolean
  readonly thumbnails?: boolean
  readonly fullscreen?: boolean
  readonly sourceToggle?: boolean
}

export interface ViewerToolbarAction {
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly active?: boolean
  readonly disabled?: boolean
  readonly priority?: 'primary' | 'overflow'
  readonly onSelect: () => void
}

export interface ViewerRenderContext {
  readonly resource: ViewerResource
  readonly resolvedSource: ViewerResolvedSource
  readonly zoom: number
  readonly setZoom: (next: number) => void
  readonly findOpen: boolean
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly onOpenResource?: (resource: ViewerResource) => void
  readonly labels: FileViewerLabels
  readonly unstyled: boolean
}

export interface ViewerFindMatchReport {
  readonly currentIndex: number
  readonly totalMatches: number
  readonly onNext?: () => void
  readonly onPrevious?: () => void
}

export interface ViewerPlugin {
  readonly id: string
  readonly priority?: number
  readonly capabilities?: ViewerCapabilities
  readonly maxBytes?: number
  /** Initial status on mount (e.g. 'loading' for async PDF/DOCX/Worker/Mermaid plugins to prevent 1-frame ready flash). */
  readonly initialStatus?: 'loading' | 'ready'
  readonly canHandle: (resource: ViewerResource) => boolean
  readonly render: (ctx: ViewerRenderContext) => ReactNode
}

export interface ViewerRegistry {
  use(plugin: ViewerPlugin | readonly ViewerPlugin[]): ViewerRegistry
  resolve(resource: ViewerResource): ViewerPlugin | null
  list(): readonly ViewerPlugin[]
}

export type FileViewerSlot = 'root' | 'toolbar' | 'findBar' | 'rail' | 'stage' | 'state' | 'empty'

export type FileViewerClassNames = Partial<Record<FileViewerSlot, string>>

export interface FileViewerLabels {
  readonly toolbar: string
  readonly loading: string
  readonly retry: string
  readonly download: string
  readonly zoom?: string
  readonly zoomIn: string
  readonly zoomOut: string
  readonly fitWidth: string
  readonly fitPage: string
  readonly actualSize: string
  readonly rotateClockwise: string
  readonly fullscreen: string
  readonly exitFullscreen: string
  readonly find: string
  readonly findPlaceholder: string
  readonly findMatchCase?: string
  readonly findPrevious: string
  readonly findNext: string
  readonly closeFind: string
  readonly toggleOutline: string
  readonly toggleThumbnails: string
  readonly pages?: string
  readonly outline?: string
  readonly emptyOutline?: string
  readonly emptyPages?: string
  readonly expandOutlineItem?: (label: string) => string
  readonly collapseOutlineItem?: (label: string) => string
  readonly pageNumber?: (pageNumber: number) => string
  readonly showRail: string
  readonly dockRail: string
  readonly undockRail: string
  readonly moreActions: string
  readonly emptyDescription?: string
  readonly unsupportedTitle: string
  readonly unsupportedDescription: string
  readonly tooLargeTitle: string
  readonly tooLargeDescription: (sizeText: string, limitText: string) => string
  readonly errorTitle: string
  readonly showHtmlSource?: string
  readonly showRenderedHtml?: string
  readonly showLineNumbers?: string
  readonly hideLineNumbers?: string
  readonly enableWordWrap?: string
  readonly disableWordWrap?: string
  readonly truncatedTextNotice?: (shownText: string, totalText: string) => string
  readonly showFullText?: string
}

export type ViewerToolbarVariant = 'default' | 'embedded'

export interface ViewerToolbarProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'title' | 'children'
> {
  readonly title?: string
  readonly badge?: string
  readonly variant?: ViewerToolbarVariant
  readonly showTitle?: boolean
  readonly showBadge?: boolean
  readonly capabilities?: ViewerCapabilities
  readonly zoom: number
  readonly minZoom?: number
  readonly maxZoom?: number
  readonly onZoomIn?: () => void
  readonly onZoomOut?: () => void
  readonly onZoomSelect?: (zoom: number) => void
  readonly onFitWidth?: () => void
  readonly onFitPage?: () => void
  readonly onActualSize?: () => void
  readonly onRotateClockwise?: () => void
  readonly findOpen?: boolean
  readonly onToggleFind?: () => void
  readonly railOpen?: boolean
  readonly hasRail?: boolean
  readonly onToggleRail?: () => void
  readonly fullscreenOpen?: boolean
  readonly onToggleFullscreen?: () => void
  readonly onDownload?: () => void
  readonly pluginActions?: readonly ViewerToolbarAction[]
  readonly toolbarStart?: ReactNode
  readonly toolbarEnd?: ReactNode
  readonly labels: FileViewerLabels
  readonly unstyled?: boolean
  readonly className?: string
  readonly ref?: Ref<HTMLDivElement>
}

export interface FileViewerProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'resource'
> {
  readonly resource?: ViewerResource | null
  readonly registry?: ViewerRegistry
  readonly zoom?: number
  readonly defaultZoom?: number
  readonly onZoomChange?: (zoom: number) => void
  /** Read-only status stream for outer shells such as TabGroup or PanelGroup. */
  readonly onStatusChange?: (status: ViewerStatus, error?: Error) => void
  /** Toolbar display mode: true/'default' (full bar), 'embedded' (compact, hides duplicate title & auto-hides when empty), or false (hidden). */
  readonly toolbar?: boolean | ViewerToolbarVariant
  readonly toolbarStart?: ReactNode
  readonly toolbarEnd?: ReactNode
  /** Optional custom toolbar renderer receiving the live resolved ViewerToolbarProps. */
  readonly renderToolbar?: (props: ViewerToolbarProps) => ReactNode
  /** Whether to show the left outline/thumbnail navigation rail when the active format provides one (defaults to true). */
  readonly rail?: boolean
  /** Controlled docked state of the outline/thumbnail navigation rail. Pair with `onRailDockedChange`. */
  readonly railDocked?: boolean
  /** Whether the outline/thumbnail rail starts docked side-by-side instead of collapsed hover-reveal mode (defaults to false). */
  readonly defaultRailDocked?: boolean
  /** Callback invoked when the user docks or undocks the navigation rail. */
  readonly onRailDockedChange?: (docked: boolean) => void
  readonly maxBytes?: number
  readonly onDownload?: (resource: ViewerResource) => void
  readonly onOpenResource?: (resource: ViewerResource) => void
  readonly emptyState?: ReactNode
  readonly renderLoading?: (resource: ViewerResource) => ReactNode
  readonly renderError?: (error: Error, retry: () => void) => ReactNode
  readonly renderUnsupported?: (resource: ViewerResource) => ReactNode
  readonly labels?: Partial<FileViewerLabels>
  readonly unstyled?: boolean
  readonly classNames?: FileViewerClassNames
  readonly ref?: Ref<HTMLDivElement>
}

export interface StandaloneViewerProps extends Omit<
  FileViewerProps,
  'resource' | 'registry' | 'renderUnsupported'
> {
  readonly source: ViewerSource
  readonly name?: string
  readonly size?: number
}

export interface ViewerOutlineItem {
  readonly id: string
  readonly label: string
  readonly level: number
  readonly children?: readonly ViewerOutlineItem[]
}

export interface ViewerThumbnailItem {
  readonly id: string
  readonly pageNumber: number
  readonly label?: string
  readonly src?: string
  readonly aspectRatio?: number
}

export const DEFAULT_FILE_VIEWER_LABELS: Required<FileViewerLabels> = {
  toolbar: 'File preview toolbar',
  loading: 'Loading preview...',
  retry: 'Retry',
  download: 'Download',
  zoom: 'Zoom',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  fitWidth: 'Fit width',
  fitPage: 'Fit page',
  actualSize: 'Actual size',
  rotateClockwise: 'Rotate clockwise',
  fullscreen: 'Fullscreen',
  exitFullscreen: 'Exit fullscreen',
  find: 'Find in document',
  findPlaceholder: 'Find...',
  findMatchCase: 'Match case',
  findPrevious: 'Previous match',
  findNext: 'Next match',
  closeFind: 'Close find',
  toggleOutline: 'Toggle outline',
  toggleThumbnails: 'Toggle thumbnails',
  pages: 'Pages',
  outline: 'Outline',
  emptyOutline: 'No headings',
  emptyPages: 'No pages',
  expandOutlineItem: (label) => `Expand ${label}`,
  collapseOutlineItem: (label) => `Collapse ${label}`,
  pageNumber: (pageNumber) => `Page ${pageNumber}`,
  showRail: 'Show navigation sidebar',
  dockRail: 'Dock sidebar',
  undockRail: 'Undock sidebar',
  moreActions: 'More actions',
  emptyDescription: 'No file selected',
  unsupportedTitle: 'Preview unavailable',
  unsupportedDescription: 'This file format does not have a registered previewer.',
  tooLargeTitle: 'File is too large to preview',
  tooLargeDescription: (sizeText, limitText) =>
    `File size (${sizeText}) exceeds the preview limit (${limitText}).`,
  errorTitle: 'Unable to load preview',
  showHtmlSource: 'Show HTML source',
  showRenderedHtml: 'Show rendered HTML',
  showLineNumbers: 'Show line numbers',
  hideLineNumbers: 'Hide line numbers',
  enableWordWrap: 'Enable word wrap',
  disableWordWrap: 'Disable word wrap',
  truncatedTextNotice: (shownText, totalText) =>
    `Showing first ${shownText} of ${totalText} characters.`,
  showFullText: 'Show full text'
}

export function mergeFileViewerLabels(
  overrides?: Partial<FileViewerLabels>
): Required<FileViewerLabels> {
  if (!overrides) {
    return DEFAULT_FILE_VIEWER_LABELS
  }
  return {
    ...DEFAULT_FILE_VIEWER_LABELS,
    ...overrides
  }
}
