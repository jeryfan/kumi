// Shared Workspace ViewerRegistry registering all 10 Kumi format plugins (built-ins, Markdown, Mermaid, Notebook, JSON, PDF, DOCX, Slides, Spreadsheet, Archive).
import { archiveViewerPlugin } from '@jeryfan/kumi/archive'
import { docxViewerPlugin } from '@jeryfan/kumi/docx'
import { jsonViewerPlugin } from '@jeryfan/kumi/json-viewer'
import { markdownViewerPlugin } from '@jeryfan/kumi/markdown'
import { mermaidViewerPlugin } from '@jeryfan/kumi/mermaid'
import { notebookViewerPlugin } from '@jeryfan/kumi/notebook'
import { pdfViewerPlugin } from '@jeryfan/kumi/pdf'
import { slidesViewerPlugin } from '@jeryfan/kumi/slides'
import { spreadsheetViewerPlugin } from '@jeryfan/kumi/spreadsheet'
import {
  builtinViewerPlugins,
  createViewerRegistry,
  type ViewerRegistry
} from '@jeryfan/kumi/viewer'
import { Marked } from 'marked'

let cachedRegistry: ViewerRegistry | null = null
const notebookMarkdown = new Marked({ gfm: true, breaks: false })

function renderNotebookMarkdown(markdown: string): string {
  const rendered = notebookMarkdown.parse(markdown, { async: false })
  return typeof rendered === 'string' ? rendered : ''
}

function resolvePlaygroundPdfAssets(): {
  readonly workerSrc: string
  readonly cMapUrl: string
  readonly standardFontDataUrl: string
} {
  const baseUrl =
    typeof window !== 'undefined'
      ? new URL(import.meta.env.BASE_URL || './', window.location.href).href
      : '/'
  const prefix = `${baseUrl.replace(/\/+$/, '')}/assets/kumi-pdf`
  return {
    workerSrc: `${prefix}/pdf.worker.min.mjs`,
    cMapUrl: `${prefix}/cmaps/`,
    standardFontDataUrl: `${prefix}/standard_fonts/`
  }
}

export function createPlaygroundViewerRegistry(): ViewerRegistry {
  const pdfAssets = resolvePlaygroundPdfAssets()
  return createViewerRegistry()
    .use(builtinViewerPlugins())
    .use(markdownViewerPlugin())
    .use(mermaidViewerPlugin())
    .use(notebookViewerPlugin({ renderMarkdown: renderNotebookMarkdown }))
    .use(jsonViewerPlugin())
    .use(pdfViewerPlugin(pdfAssets))
    .use(docxViewerPlugin())
    .use(slidesViewerPlugin())
    .use(spreadsheetViewerPlugin())
    .use(archiveViewerPlugin())
}

export function getPlaygroundViewerRegistry(): ViewerRegistry {
  if (!cachedRegistry) {
    cachedRegistry = createPlaygroundViewerRegistry()
  }
  return cachedRegistry
}
