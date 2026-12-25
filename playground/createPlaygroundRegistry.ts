// Shared Workspace ViewerRegistry registering all 10 Kumi format plugins (built-ins, Markdown, Mermaid, Notebook, JSON, PDF, DOCX, Slides, Spreadsheet, Archive).
import { archiveViewerPlugin } from '@jeryfan/kumi/archive'
import { docxViewerPlugin } from '@jeryfan/kumi/docx'
import { jsonViewerPlugin } from '@jeryfan/kumi/json-viewer'
import { markdownViewerPlugin, type MarkdownViewerLabels } from '@jeryfan/kumi/markdown'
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

type RegistryLanguage = 'zh-CN' | 'en-US'

const cachedRegistries: Partial<Record<RegistryLanguage, ViewerRegistry>> = {}
const notebookMarkdown = new Marked({ gfm: true, breaks: false })

const ZH_MARKDOWN_LABELS: Partial<MarkdownViewerLabels> = {
  showSource: '查看源码',
  showRendered: '查看渲染',
  outline: '大纲',
  copyCode: '复制代码',
  copiedCode: '已复制',
  copyFailed: '复制失败',
  footnotes: '脚注',
  backToReference: '返回引用',
  section: (index) => `第 ${index} 节`
}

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

export function createPlaygroundViewerRegistry(
  language: RegistryLanguage = 'zh-CN'
): ViewerRegistry {
  const pdfAssets = resolvePlaygroundPdfAssets()
  return createViewerRegistry()
    .use(builtinViewerPlugins())
    .use(markdownViewerPlugin(language === 'zh-CN' ? { labels: ZH_MARKDOWN_LABELS } : undefined))
    .use(mermaidViewerPlugin())
    .use(notebookViewerPlugin({ renderMarkdown: renderNotebookMarkdown }))
    .use(jsonViewerPlugin())
    .use(pdfViewerPlugin(pdfAssets))
    .use(docxViewerPlugin())
    .use(slidesViewerPlugin())
    .use(spreadsheetViewerPlugin())
    .use(archiveViewerPlugin())
}

export function getPlaygroundViewerRegistry(language: RegistryLanguage = 'zh-CN'): ViewerRegistry {
  const existing = cachedRegistries[language]
  if (existing) {
    return existing
  }
  const created = createPlaygroundViewerRegistry(language)
  cachedRegistries[language] = created
  return created
}
