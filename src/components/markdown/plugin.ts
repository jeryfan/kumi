// FileViewer plugin factory for Markdown documents (.md, .markdown, .mdx, .mkd, text/markdown).
import { createElement } from 'react'
import { matchesResource, type ViewerPlugin } from '../viewer/index.js'
import { MarkdownDocument, type MarkdownViewerOptions } from './MarkdownViewer.js'

const MARKDOWN_EXTENSIONS = ['md', 'markdown', 'mdx', 'mkd'] as const
const MARKDOWN_MIMES = ['text/markdown', 'text/x-markdown'] as const

export interface MarkdownViewerPluginOptions extends MarkdownViewerOptions {
  readonly priority?: number
  readonly maxBytes?: number
}

/**
 * Creates a FileViewer plugin that renders Markdown resources with optional code highlighting, math, and custom block hooks.
 */
export function markdownViewerPlugin(options: MarkdownViewerPluginOptions = {}): ViewerPlugin {
  return {
    id: 'kumi:markdown',
    priority: options.priority ?? 20,
    maxBytes: options.maxBytes,
    capabilities: {
      find: true,
      outline: options.showOutline ?? false,
      sourceToggle: true
    },
    canHandle: (resource) =>
      matchesResource(resource, {
        extensions: MARKDOWN_EXTENSIONS,
        mimeTypes: MARKDOWN_MIMES
      }),
    render: (ctx) => createElement(MarkdownDocument, { context: ctx, options })
  }
}
