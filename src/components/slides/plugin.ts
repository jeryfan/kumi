// FileViewer plugin factory for PowerPoint presentations (.pptx).
import { createElement } from 'react'
import { matchesResource, type ViewerPlugin } from '../viewer/index.js'
import { SlidesDocument, type SlidesViewerOptions } from './SlidesViewer.js'

const SLIDES_EXTENSIONS = ['pptx'] as const
const SLIDES_MIMES = [
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
] as const

export interface SlidesViewerPluginOptions extends SlidesViewerOptions {
  readonly priority?: number
  readonly maxBytes?: number
}

/**
 * Creates a FileViewer plugin that renders PPTX presentations with optional Web Worker parsing, thumbnails, notes, and fullscreen mode.
 */
export function slidesViewerPlugin(options: SlidesViewerPluginOptions = {}): ViewerPlugin {
  return {
    id: 'kumi:slides',
    priority: options.priority ?? 20,
    maxBytes: options.maxBytes,
    initialStatus: 'loading',
    capabilities: {
      zoom: true,
      find: true,
      thumbnails: options.showThumbnails ?? true,
      fullscreen: true
    },
    canHandle: (resource) =>
      matchesResource(resource, {
        extensions: SLIDES_EXTENSIONS,
        mimeTypes: SLIDES_MIMES
      }),
    render: (ctx) => createElement(SlidesDocument, { context: ctx, options })
  }
}
