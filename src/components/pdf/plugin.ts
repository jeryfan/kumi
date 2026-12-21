// FileViewer plugin factory for PDF documents (.pdf, application/pdf) with initialStatus: 'loading'.
import { createElement } from 'react'
import { matchesResource, type ViewerPlugin } from '../viewer/index.js'
import { PdfDocument, type PdfViewerOptions } from './PdfViewer.js'

const PDF_EXTENSIONS = ['pdf'] as const
const PDF_MIMES = ['application/pdf', 'application/x-pdf'] as const

export interface PdfViewerPluginOptions extends PdfViewerOptions {
  readonly priority?: number
  readonly maxBytes?: number
}

/**
 * Creates a FileViewer plugin for PDF documents with offline worker configuration and two-stage loading support.
 */
export function pdfViewerPlugin(options: PdfViewerPluginOptions = {}): ViewerPlugin {
  return {
    id: 'kumi:pdf',
    priority: options.priority ?? 20,
    maxBytes: options.maxBytes,
    initialStatus: 'loading',
    capabilities: {
      zoom: true,
      rotate: true,
      find: true,
      outline: options.showOutline ?? true,
      thumbnails: options.showThumbnails ?? true,
      fullscreen: true
    },
    canHandle: (resource) =>
      matchesResource(resource, {
        extensions: PDF_EXTENSIONS,
        mimeTypes: PDF_MIMES
      }),
    render: (ctx) => createElement(PdfDocument, { context: ctx, options })
  }
}
