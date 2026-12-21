// FileViewer plugin factory for Word DOCX documents (.docx) with initialStatus: 'loading'.
import { createElement } from 'react'
import { matchesResource, type ViewerPlugin } from '../viewer/index.js'
import { DocxDocument, type DocxViewerOptions } from './DocxViewer.js'

const DOCX_EXTENSIONS = ['docx'] as const
const DOCX_MIMES = [
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
] as const

export interface DocxViewerPluginOptions extends DocxViewerOptions {
  readonly priority?: number
  readonly maxBytes?: number
}

/**
 * Creates a FileViewer plugin for DOCX files with streaming ZIP preflight and Shadow DOM style isolation.
 */
export function docxViewerPlugin(options: DocxViewerPluginOptions = {}): ViewerPlugin {
  return {
    id: 'kumi:docx',
    priority: options.priority ?? 20,
    maxBytes: options.maxBytes,
    initialStatus: 'loading',
    capabilities: {
      zoom: true,
      find: true,
      fullscreen: true
    },
    canHandle: (resource) =>
      matchesResource(resource, {
        extensions: DOCX_EXTENSIONS,
        mimeTypes: DOCX_MIMES
      }),
    render: (ctx) => createElement(DocxDocument, { context: ctx, options })
  }
}
