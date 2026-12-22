// Shared Playground ViewerRegistry wiring all Kumi built-in and optional format plugins (PDF, PPTX, XLSX, DOCX, MD, Notebook, Archive).
import { archiveViewerPlugin } from '@jeryfan/kumi/archive'
import { docxViewerPlugin } from '@jeryfan/kumi/docx'
import { markdownViewerPlugin } from '@jeryfan/kumi/markdown'
import { notebookViewerPlugin } from '@jeryfan/kumi/notebook'
import { pdfViewerPlugin } from '@jeryfan/kumi/pdf'
import { slidesViewerPlugin } from '@jeryfan/kumi/slides'
import { spreadsheetViewerPlugin } from '@jeryfan/kumi/spreadsheet'
import {
  builtinViewerPlugins,
  createViewerRegistry,
  type ViewerRegistry
} from '@jeryfan/kumi/viewer'

function resolvePlaygroundPdfAssets(): {
  readonly workerSrc: () => Worker
  readonly cMapUrl: string
  readonly standardFontDataUrl: string
} {
  const baseUrl =
    typeof window !== 'undefined'
      ? new URL(import.meta.env.BASE_URL || './', window.location.href).href
      : '/'
  const prefix = `${baseUrl.replace(/\/+$/, '')}/assets/kumi-pdf`
  return {
    workerSrc: () =>
      new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), {
        type: 'module'
      }),
    cMapUrl: `${prefix}/cmaps/`,
    standardFontDataUrl: `${prefix}/standard_fonts/`
  }
}

export function createPlaygroundViewerRegistry(): ViewerRegistry {
  const pdfAssets = resolvePlaygroundPdfAssets()
  return createViewerRegistry()
    .use(builtinViewerPlugins())
    .use(markdownViewerPlugin())
    .use(notebookViewerPlugin())
    .use(pdfViewerPlugin(pdfAssets))
    .use(docxViewerPlugin())
    .use(slidesViewerPlugin())
    .use(spreadsheetViewerPlugin())
    .use(archiveViewerPlugin())
}
