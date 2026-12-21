// FileViewer plugin factory for Jupyter Notebooks (.ipynb, application/x-ipynb+json; zero optional peers).
import { createElement } from 'react'
import { matchesResource, type ViewerPlugin } from '../viewer/index.js'
import { NotebookDocument, type NotebookViewerOptions } from './NotebookViewer.js'

const NOTEBOOK_EXTENSIONS = ['ipynb'] as const
const NOTEBOOK_MIMES = ['application/x-ipynb+json'] as const

export interface NotebookViewerPluginOptions extends NotebookViewerOptions {
  readonly priority?: number
  readonly maxBytes?: number
}

/**
 * Creates a zero-optional-peer FileViewer plugin for Jupyter Notebook (`.ipynb`) resources.
 */
export function notebookViewerPlugin(options: NotebookViewerPluginOptions = {}): ViewerPlugin {
  return {
    id: 'kumi:notebook',
    priority: options.priority ?? 20,
    maxBytes: options.maxBytes,
    capabilities: {
      find: true,
      sourceToggle: true
    },
    canHandle: (resource) =>
      matchesResource(resource, {
        extensions: NOTEBOOK_EXTENSIONS,
        mimeTypes: NOTEBOOK_MIMES
      }),
    render: (ctx) => createElement(NotebookDocument, { context: ctx, options })
  }
}
