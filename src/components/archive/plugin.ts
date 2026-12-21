// FileViewer plugin factory for ZIP archives (.zip, application/zip).
import { createElement } from 'react'
import { matchesResource, type ViewerPlugin } from '../viewer/index.js'
import { ArchiveDocument, type ArchiveViewerOptions } from './ArchiveViewer.js'

const ARCHIVE_EXTENSIONS = ['zip'] as const
const ARCHIVE_MIMES = ['application/zip', 'application/x-zip-compressed'] as const

export interface ArchiveViewerPluginOptions extends ArchiveViewerOptions {
  readonly priority?: number
  readonly maxBytes?: number
}

/**
 * Creates a FileViewer plugin that browses ZIP directory trees and lazily extracts clicked files via onOpenResource.
 */
export function archiveViewerPlugin(options: ArchiveViewerPluginOptions = {}): ViewerPlugin {
  return {
    id: 'kumi:archive',
    priority: options.priority ?? 20,
    maxBytes: options.maxBytes,
    initialStatus: 'loading',
    capabilities: {
      find: true,
      fullscreen: true
    },
    canHandle: (resource) =>
      matchesResource(resource, {
        extensions: ARCHIVE_EXTENSIONS,
        mimeTypes: ARCHIVE_MIMES
      }),
    render: (ctx) => createElement(ArchiveDocument, { context: ctx, options })
  }
}
