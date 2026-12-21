// FileViewer plugin factory for Mermaid diagrams (.mmd, .mermaid, text/vnd.mermaid, text/x-mermaid).
import { createElement } from 'react'
import { matchesResource, type ViewerPlugin } from '../viewer/index.js'
import { MermaidDiagram, type MermaidViewerOptions } from './MermaidViewer.js'

const MERMAID_EXTENSIONS = ['mmd', 'mermaid'] as const
const MERMAID_MIMES = ['text/vnd.mermaid', 'text/x-mermaid'] as const

export interface MermaidViewerPluginOptions extends MermaidViewerOptions {
  readonly priority?: number
  readonly maxBytes?: number
}

/**
 * Creates a FileViewer plugin for Mermaid diagrams with initialStatus: 'loading' to avoid 1-frame ready flicker.
 */
export function mermaidViewerPlugin(options: MermaidViewerPluginOptions = {}): ViewerPlugin {
  return {
    id: 'kumi:mermaid',
    priority: options.priority ?? 20,
    maxBytes: options.maxBytes,
    initialStatus: 'loading',
    capabilities: {
      zoom: true,
      rotate: true,
      fullscreen: true,
      sourceToggle: true
    },
    canHandle: (resource) =>
      matchesResource(resource, {
        extensions: MERMAID_EXTENSIONS,
        mimeTypes: MERMAID_MIMES
      }),
    render: (ctx) => createElement(MermaidDiagram, { context: ctx, options })
  }
}
