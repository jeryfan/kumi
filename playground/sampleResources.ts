// Sample in-memory ViewerResources (including PDF, PPTX, XLSX, DOCX, and ZIP) for the Kumi Playground.
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js'
import type { ViewerResource } from '@jeryfan/kumi/viewer'
import {
  buildKumiDocxBytes,
  buildKumiPdfBytes,
  buildKumiPptxBytes,
  buildKumiXlsxBytes
} from './officeFixtures.js'

const SAMPLE_MARKDOWN = `# @jeryfan/kumi Workbench Architecture

Kumi provides turnkey **high-level React 19** workbench components built on a strict L0 -> L1 -> L2 DAG.

## Core Modules

| Package | Domain | Optional Peers |
| :--- | :--- | :--- |
| \`@jeryfan/kumi/tab-group\` | \`shell\` | None (DnD via \`./tab-group/dnd\`) |
| \`@jeryfan/kumi/panel-group\` | \`shell\` | None |
| \`@jeryfan/kumi/viewer\` | \`viewers\` | None |
| \`@jeryfan/kumi/archive\` | \`viewers\` | \`@zip.js/zip.js\` |

## Verification Checklist

- [x] Zero \`!important\` and zero global element resets
- [x] Scoped portals inside nested dark/theme providers
- [x] Strict two-stage loading with zero double spinners
- [x] Multi-sandbox pack verification across Node16 / NodeNext / Bundler

## Security Invariants

All untrusted HTML, Markdown, SVG, Notebook, and ZIP content passes through strict allowlist sanitization, streaming decompression metering, and sandboxed isolation.
`

const SAMPLE_CSV = [
  'Component,Domain,Subpath,Status,BundleStrategy',
  'TabGroup,shell,@jeryfan/kumi/tab-group,Shipped,Zero optional peer',
  'SortableTabBar,shell,@jeryfan/kumi/tab-group/dnd,Shipped,Optional @dnd-kit',
  'PanelGroup,shell,@jeryfan/kumi/panel-group,Shipped,Native Pointer Events',
  'FileViewer,viewers,@jeryfan/kumi/viewer,Shipped,Zero optional peer',
  'MarkdownViewer,viewers,@jeryfan/kumi/markdown,Shipped,Optional marked',
  'MermaidViewer,viewers,@jeryfan/kumi/mermaid,Shipped,Optional mermaid',
  'NotebookViewer,viewers,@jeryfan/kumi/notebook,Shipped,Zero optional peer',
  'PdfViewer,viewers,@jeryfan/kumi/pdf,Shipped,Optional pdfjs-dist',
  'DocxViewer,viewers,@jeryfan/kumi/docx,Shipped,Optional docx-preview + zip.js',
  'SlidesViewer,viewers,@jeryfan/kumi/slides,Shipped,Worker + zip.js + xml.ts',
  'SpreadsheetViewer,viewers,@jeryfan/kumi/spreadsheet,Shipped,Worker + pure OOXML',
  'ArchiveViewer,viewers,@jeryfan/kumi/archive,Shipped,Streaming zip.js'
].join('\n')

const SAMPLE_NOTEBOOK = JSON.stringify(
  {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }
    },
    cells: [
      {
        cell_type: 'markdown',
        source: ['# Kumi Telemetry Notebook\n', 'Inspect sanitized HTML & isolated SVG outputs.']
      },
      {
        cell_type: 'code',
        execution_count: 1,
        source: [
          'metrics = {"tab_group": 33, "panel_group": 28, "viewer": 85}\n',
          'sum(metrics.values())'
        ],
        outputs: [
          {
            output_type: 'stream',
            name: 'stdout',
            text: ['Total verified specs: 146\n']
          },
          {
            output_type: 'execute_result',
            execution_count: 1,
            data: {
              'text/plain': ['146'],
              'text/html': [
                '<div><strong>Verified Summary:</strong> <code>146 tests</code> <script>alert("blocked")</script></div>'
              ]
            }
          }
        ]
      }
    ]
  },
  null,
  2
)

const SAMPLE_HTML = `<!doctype html>
<html>
  <head>
    <style>
      body { font-family: system-ui, sans-serif; padding: 20px; color: #181a1f; }
      .card { border: 1px solid #d0d7de; border-radius: 10px; padding: 16px; background: #f8fafc; }
      a { color: #2563eb; }
    </style>
  </head>
  <body>
    <div class="card">
      <h2 id="top">Sandboxed HTML Preview</h2>
      <p>Rendered with <code>sandbox=""</code> and strict static CSP.</p>
      <p>
        <a href="#top">In-page anchor (allowed)</a> ·
        <a href="https://example.com">External link (neutralized in static mode)</a>
      </p>
    </div>
  </body>
</html>`

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 220" width="360" height="220">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#4f46e5" />
      <stop offset="100%" stop-color="#06b6d4" />
    </linearGradient>
  </defs>
  <rect width="360" height="220" rx="16" fill="url(#g)" />
  <rect x="24" y="24" width="104" height="172" rx="10" fill="rgba(255,255,255,0.2)" />
  <rect x="144" y="24" width="192" height="78" rx="10" fill="rgba(255,255,255,0.28)" />
  <rect x="144" y="118" width="192" height="78" rx="10" fill="rgba(255,255,255,0.2)" />
  <text x="42" y="116" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="600">Primary</text>
  <text x="172" y="68" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="600">Split Tile A</text>
  <text x="172" y="162" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="600">Split Tile B</text>
</svg>`

const SAMPLE_JSON = JSON.stringify(
  {
    package: '@jeryfan/kumi',
    layers: ['L0: utils/themes', 'L1: adapters/provider', 'L2: shell/viewers'],
    zIndexOrder: { panel: 20, modal: 40, popover: 50, tooltip: 70 },
    strictIsolation: true
  },
  null,
  2
)

async function buildSampleArchiveBytes(signal: AbortSignal): Promise<Uint8Array> {
  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  const writer = new ZipWriter(new BlobWriter('application/zip'))
  await writer.add(
    'docs/README.md',
    new TextReader(
      '# Bundled Release Notes\n\nExtracted lazily from `release-bundle.zip` via `ArchiveViewer` -> `onOpenResource`.\n'
    )
  )
  await writer.add(
    'data/benchmarks.csv',
    new TextReader(
      'Suite,Passed,DurationMs\nTabGroup,33,2100\nPanelGroup,28,2300\nFileViewer,85,4800\n'
    )
  )
  await writer.add(
    'config/manifest.json',
    new TextReader(JSON.stringify({ name: 'kumi-bundle', files: 3, verified: true }, null, 2))
  )
  const blob = await writer.close()
  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  return new Uint8Array(await blob.arrayBuffer())
}

export const SAMPLE_RESOURCES: readonly ViewerResource[] = [
  {
    id: 'res-arch-md',
    name: 'architecture.md',
    mimeType: 'text/markdown',
    extension: 'md',
    source: { kind: 'text', text: SAMPLE_MARKDOWN }
  },
  {
    id: 'res-spec-pdf',
    name: 'kumi-spec.pdf',
    mimeType: 'application/pdf',
    extension: 'pdf',
    source: {
      kind: 'loader',
      load: async () => ({ kind: 'bytes', bytes: buildKumiPdfBytes() })
    }
  },
  {
    id: 'res-deck-pptx',
    name: 'kumi-deck.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    extension: 'pptx',
    source: {
      kind: 'loader',
      load: async (signal) => ({ kind: 'bytes', bytes: await buildKumiPptxBytes(signal) })
    }
  },
  {
    id: 'res-budgets-xlsx',
    name: 'bundle-budgets.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extension: 'xlsx',
    source: {
      kind: 'loader',
      load: async (signal) => ({ kind: 'bytes', bytes: await buildKumiXlsxBytes(signal) })
    }
  },
  {
    id: 'res-memo-docx',
    name: 'design-memo.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extension: 'docx',
    source: {
      kind: 'loader',
      load: async (signal) => ({ kind: 'bytes', bytes: await buildKumiDocxBytes(signal) })
    }
  },
  {
    id: 'res-metrics-csv',
    name: 'metrics.csv',
    mimeType: 'text/csv',
    extension: 'csv',
    source: { kind: 'text', text: SAMPLE_CSV }
  },
  {
    id: 'res-notebook',
    name: 'analysis.ipynb',
    mimeType: 'application/x-ipynb+json',
    extension: 'ipynb',
    source: { kind: 'text', text: SAMPLE_NOTEBOOK }
  },
  {
    id: 'res-html',
    name: 'preview.html',
    mimeType: 'text/html',
    extension: 'html',
    source: { kind: 'text', text: SAMPLE_HTML }
  },
  {
    id: 'res-svg',
    name: 'layout-diagram.svg',
    mimeType: 'image/svg+xml',
    extension: 'svg',
    source: {
      kind: 'bytes',
      bytes: new TextEncoder().encode(SAMPLE_SVG)
    }
  },
  {
    id: 'res-json',
    name: 'kumi.config.json',
    mimeType: 'application/json',
    extension: 'json',
    source: { kind: 'text', text: SAMPLE_JSON }
  },
  {
    id: 'res-zip',
    name: 'release-bundle.zip',
    mimeType: 'application/zip',
    extension: 'zip',
    source: {
      kind: 'loader',
      load: async (signal) => {
        const bytes = await buildSampleArchiveBytes(signal)
        return { kind: 'bytes', bytes }
      }
    }
  }
]
