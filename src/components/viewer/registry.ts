// Viewer plugin registry (priority descending, later wins ties), MIME/extension matchers, and 4 zero-peer built-in plugins.
import { createElement } from 'react'
import { HtmlViewer, type HtmlViewerPluginOptions } from './builtins/HtmlViewer.js'
import { ImageViewer } from './builtins/ImageViewer.js'
import { MediaViewer } from './builtins/MediaViewer.js'
import { TextViewer, type TextViewerPluginOptions } from './builtins/TextViewer.js'
import type { ViewerPlugin, ViewerRegistry, ViewerResource } from './types.js'

export interface ResourceMatcher {
  readonly extensions?: readonly string[]
  readonly mimeTypes?: readonly string[]
  readonly mimePrefixes?: readonly string[]
}

export interface BuiltinViewerPluginsOptions {
  readonly text?: TextViewerPluginOptions
  readonly html?: HtmlViewerPluginOptions
}

interface RegisteredPluginEntry {
  readonly plugin: ViewerPlugin
  readonly order: number
}

const HTML_EXTENSIONS = ['html', 'htm', 'xhtml'] as const
const HTML_MIMES = ['text/html', 'application/xhtml+xml'] as const

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg'] as const

const MEDIA_EXTENSIONS = [
  'mp3',
  'wav',
  'ogg',
  'flac',
  'aac',
  'm4a',
  'opus',
  'weba',
  'mp4',
  'webm',
  'mov',
  'mkv',
  'ogv',
  'm4v'
] as const

const TEXT_EXTENSIONS = [
  'txt',
  'text',
  'log',
  'json',
  'jsonl',
  'jsonc',
  'xml',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'env',
  'csv',
  'tsv',
  'js',
  'jsx',
  'ts',
  'tsx',
  'mjs',
  'cjs',
  'mts',
  'cts',
  'css',
  'scss',
  'sass',
  'less',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'kts',
  'c',
  'h',
  'cpp',
  'cc',
  'hpp',
  'cs',
  'php',
  'swift',
  'sh',
  'bash',
  'zsh',
  'fish',
  'ps1',
  'sql',
  'graphql',
  'gql',
  'dockerfile',
  'gitignore',
  'editorconfig',
  'properties'
] as const

const TEXT_MIMES = [
  'application/json',
  'application/ld+json',
  'application/xml',
  'application/javascript',
  'application/typescript',
  'application/x-yaml',
  'application/yaml',
  'application/toml',
  'application/x-sh'
] as const

/**
 * Extracts a lowercase file extension (without leading dot) from a ViewerResource.
 */
export function getResourceExtension(resource: ViewerResource): string {
  if (resource.extension && resource.extension.trim().length > 0) {
    return resource.extension.trim().replace(/^\./, '').toLowerCase()
  }
  const cleanName = resource.name.split(/[?#]/)[0] ?? resource.name
  const lastSlash = Math.max(cleanName.lastIndexOf('/'), cleanName.lastIndexOf('\\'))
  const baseName = lastSlash >= 0 ? cleanName.slice(lastSlash + 1) : cleanName
  const dotIndex = baseName.lastIndexOf('.')
  if (dotIndex <= 0 || dotIndex === baseName.length - 1) {
    return ''
  }
  return baseName.slice(dotIndex + 1).toLowerCase()
}

/**
 * Normalizes a MIME type string by lowercasing and stripping `; charset=...` parameters.
 */
export function normalizeMimeType(mimeType?: string): string {
  if (!mimeType) {
    return ''
  }
  return (mimeType.split(';')[0] ?? '').trim().toLowerCase()
}

/**
 * Checks whether a ViewerResource matches any configured extension, exact MIME type, or MIME prefix.
 */
export function matchesResource(resource: ViewerResource, matcher: ResourceMatcher): boolean {
  const mime = normalizeMimeType(resource.mimeType)
  if (mime.length > 0) {
    if (matcher.mimeTypes?.some((candidate) => candidate.toLowerCase() === mime)) {
      return true
    }
    if (matcher.mimePrefixes?.some((prefix) => mime.startsWith(prefix.toLowerCase()))) {
      return true
    }
  }

  const ext = getResourceExtension(resource)
  if (ext.length > 0 && matcher.extensions?.some((candidate) => candidate.toLowerCase() === ext)) {
    return true
  }

  return false
}

/**
 * Creates a chainable ViewerRegistry resolving plugins by descending priority (later registration wins ties).
 */
export function createViewerRegistry(): ViewerRegistry {
  const entries: RegisteredPluginEntry[] = []
  let nextOrder = 0

  const getSortedPlugins = (): readonly ViewerPlugin[] => {
    return entries
      .toSorted((a, b) => {
        const priorityDiff = (b.plugin.priority ?? 0) - (a.plugin.priority ?? 0)
        if (priorityDiff !== 0) {
          return priorityDiff
        }
        return b.order - a.order
      })
      .map((entry) => entry.plugin)
  }

  const registry: ViewerRegistry = {
    use(pluginOrList) {
      const list = Array.isArray(pluginOrList) ? pluginOrList : [pluginOrList]
      for (const plugin of list) {
        const existingIdx = entries.findIndex((entry) => entry.plugin.id === plugin.id)
        const entry: RegisteredPluginEntry = { plugin, order: nextOrder }
        nextOrder += 1
        if (existingIdx >= 0) {
          entries[existingIdx] = entry
        } else {
          entries.push(entry)
        }
      }
      return registry
    },
    resolve(resource) {
      for (const plugin of getSortedPlugins()) {
        if (plugin.canHandle(resource)) {
          return plugin
        }
      }
      return null
    },
    list() {
      return getSortedPlugins()
    }
  }

  return registry
}

/**
 * Returns the 4 zero-optional-peer built-in plugins: html, image, media, and text.
 */
export function builtinViewerPlugins(
  options: BuiltinViewerPluginsOptions = {}
): readonly ViewerPlugin[] {
  const htmlPlugin: ViewerPlugin = {
    id: 'kumi:html',
    priority: 10,
    capabilities: { sourceToggle: true },
    canHandle: (resource) =>
      matchesResource(resource, { extensions: HTML_EXTENSIONS, mimeTypes: HTML_MIMES }),
    render: (ctx) => createElement(HtmlViewer, { context: ctx, options: options.html })
  }

  const imagePlugin: ViewerPlugin = {
    id: 'kumi:image',
    priority: 10,
    capabilities: { zoom: true, rotate: true, fullscreen: true },
    canHandle: (resource) =>
      matchesResource(resource, { extensions: IMAGE_EXTENSIONS, mimePrefixes: ['image/'] }),
    render: (ctx) => createElement(ImageViewer, { context: ctx })
  }

  const mediaPlugin: ViewerPlugin = {
    id: 'kumi:media',
    priority: 10,
    capabilities: {},
    canHandle: (resource) =>
      matchesResource(resource, {
        extensions: MEDIA_EXTENSIONS,
        mimePrefixes: ['audio/', 'video/']
      }),
    render: (ctx) => createElement(MediaViewer, { context: ctx })
  }

  const textPlugin: ViewerPlugin = {
    id: 'kumi:text',
    priority: 0,
    capabilities: { find: true },
    canHandle: (resource) =>
      matchesResource(resource, {
        extensions: TEXT_EXTENSIONS,
        mimeTypes: TEXT_MIMES,
        mimePrefixes: ['text/']
      }),
    render: (ctx) => createElement(TextViewer, { context: ctx, options: options.text })
  }

  return [htmlPlugin, imagePlugin, mediaPlugin, textPlugin]
}
