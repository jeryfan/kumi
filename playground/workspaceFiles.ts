// Local-first workspace document catalog, local file import, real browser downloads, and content search helpers (playground-only).
import { resolveViewerSource, type ViewerResource } from '@jeryfan/kumi/viewer'
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js'
import {
  BookOpen,
  FileCode,
  FilePenLine,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  GitBranch,
  Image as ImageIcon,
  Presentation
} from 'lucide-react'
import { createElement, type ReactNode } from 'react'
import {
  buildKumiDocxBytes,
  buildKumiPdfBytes,
  buildKumiPptxBytes,
  buildKumiXlsxBytes
} from './officeFixtures.js'

export type WorkspaceFolderId =
  | 'code'
  | 'notes'
  | 'documents'
  | 'data'
  | 'diagrams'
  | 'bundle'
  | 'imported'

export interface WorkspaceFolderMeta {
  readonly id: WorkspaceFolderId
  readonly label: string
}

export interface WorkspaceFile {
  readonly id: string
  readonly name: string
  readonly folder: WorkspaceFolderId
  readonly extension: string
  readonly mimeType?: string
  readonly editable?: boolean
  readonly searchableText?: string
  readonly resource: ViewerResource
}

export interface WorkspaceSearchHit {
  readonly file: WorkspaceFile
  readonly matchIn: 'name' | 'content'
  readonly snippet?: string
}

export const WORKSPACE_FOLDERS: readonly WorkspaceFolderMeta[] = [
  { id: 'code', label: 'src' },
  { id: 'notes', label: 'Notes' },
  { id: 'documents', label: 'Documents' },
  { id: 'data', label: 'Data' },
  { id: 'diagrams', label: 'Diagrams' },
  { id: 'bundle', label: 'Bundle' },
  { id: 'imported', label: 'Imported' }
]

export const PRODUCT_ROADMAP_CONTENT = `# Q1–Q2 Product Roadmap

A calm, local-first document workspace for reviewing specifications, spreadsheets, slide decks, diagrams, and working notes side by side.

## Active Milestones

| Milestone | Target | Owner | Status |
| :--- | :--- | :--- | :--- |
| Multi-pane split & drag docking | Q1 W4 | Workspace Core | Shipped |
| Local file drop & offline PDF | Q1 W6 | Viewer Engine | Shipped |
| Live Markdown notes & split preview | Q2 W1 | Authoring | In Progress |
| Cross-document instant search | Q2 W3 | Knowledge Index | Planned |

## Release Checklist

- [x] Zero-flicker embedded document toolbars
- [x] Independent pop-out multi-tab window & drag-to-dock multi-pane layouts
- [x] Curated Tender Silk & Studio themes with harmonized Light and Dark palettes
- [ ] Export workspace snapshot as portable archive

## Working Notes

> Tip: Edit this note directly in **Split** or **Write** mode, save changes anytime, or pop any document into the floating multi-tab window to read side by side.
`

export const ARCHITECTURE_NOTES_CONTENT = `# Architecture Notes

Reference index connecting system diagrams, spreadsheets, and technical specifications stored in this workspace.

## Linked Artifacts

- **System Flow**: See \`Diagrams/system-flow.mmd\` for the end-to-end document loading and sanitization pipeline.
- **Budget Metrics**: See \`Data/bundle-budgets.xlsx\` for module size budgets and target thresholds.
- **Specification**: See \`Documents/kumi-spec.pdf\` for full architectural contracts and security invariants.

## Design Principles

1. **Content over chrome** — keep persistent chrome compact so documents breathe.
2. **Local-first responsiveness** — zero cloud round-trips for reading, writing, searching, or importing local files.
3. **Predictable pane ergonomics** — split, reorder, tear out, and merge panes without losing scroll position or unsaved drafts.

\`\`\`ts
// Open any local document directly in a split pane
controller.split(activePaneId, 'right', {
  id: nextPaneId,
  type: 'pane',
  params: { paneId: nextPaneId }
})
\`\`\`
`

const SYSTEM_FLOW_MERMAID = `flowchart LR
  Drop["Local File / Workspace Note"] --> Stage1["Stage 1: Source & Limit Guard"]
  Stage1 -->|"Resolved Bytes / Text"| Dispatch{"Format Registry"}
  Dispatch -->|".md"| Markdown["Markdown & Live Notes"]
  Dispatch -->|".pdf"| Pdf["Offline PDF.js Canvas"]
  Dispatch -->|".pptx / .xlsx"| Worker["OOXML Web Worker"]
  Dispatch -->|".mmd"| Mermaid["Mermaid SVG Renderer"]
  Dispatch -->|".zip"| Archive["Streaming ZIP Explorer"]
  Markdown & Pdf & Worker & Mermaid & Archive --> Stage["Unified Multi-Pane Canvas"]
`

const SAMPLE_CSV = [
  'Module,Area,Format,Status,BudgetKB',
  'Workspace Shell,Navigation,Layout,Shipped,14.2',
  'Tab Strip,Navigation,Interactive,Shipped,11.8',
  'Split Panes,Layout,Docking,Shipped,16.4',
  'Document Viewer,Preview,Core,Shipped,18.9',
  'Markdown Preview,Preview,GFM,Shipped,9.4',
  'Mermaid Diagrams,Preview,SVG,Shipped,22.0',
  'Notebook Preview,Preview,IPYNB,Shipped,8.1',
  'PDF Renderer,Preview,Offline Worker,Shipped,34.5',
  'Slides Renderer,Preview,OOXML Worker,Shipped,19.2',
  'Spreadsheet Grid,Preview,OOXML Worker,Shipped,21.6',
  'Archive Explorer,Preview,Streaming ZIP,Shipped,10.3'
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
        source: [
          '# Workspace Performance Summary\n',
          'Quick notebook summarizing latency targets across document formats.'
        ]
      },
      {
        cell_type: 'code',
        execution_count: 1,
        source: [
          'budgets_ms = {"markdown": 12, "spreadsheet": 48, "slides": 64, "pdf": 95}\n',
          'round(sum(budgets_ms.values()) / len(budgets_ms), 1)'
        ],
        outputs: [
          {
            output_type: 'stream',
            name: 'stdout',
            text: ['Average cold preview render: 54.8 ms\n']
          },
          {
            output_type: 'execute_result',
            execution_count: 1,
            data: {
              'text/plain': ['54.8'],
              'text/html': [
                '<div><strong>Mean cold render:</strong> <code>54.8 ms</code> across 4 heavy formats</div>'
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
      body { font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #181a1f; line-height: 1.5; }
      .card { max-width: 560px; border: 1px solid #d0d7de; border-radius: 10px; padding: 18px 20px; background: #f8fafc; }
      h2 { margin: 0 0 8px; font-size: 18px; }
      p { margin: 8px 0; font-size: 14px; color: #334155; }
      code { background: #e2e8f0; padding: 1px 5px; border-radius: 4px; font-size: 12px; }
      a { color: #2563eb; }
    </style>
  </head>
  <body>
    <div class="card">
      <h2 id="top">Release Preview Snapshot</h2>
      <p>Static HTML rendered inside an isolated sandbox with zero script execution and strict CSP.</p>
      <p>
        <a href="#top">Jump to top</a> ·
        <a href="https://example.com">External link (blocked in static mode)</a>
      </p>
    </div>
  </body>
</html>`

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 240" width="420" height="240">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1e293b" />
      <stop offset="100%" stop-color="#334155" />
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#6366f1" />
      <stop offset="100%" stop-color="#06b6d4" />
    </linearGradient>
  </defs>
  <rect width="420" height="240" rx="14" fill="url(#bg)" />
  <rect x="20" y="20" width="96" height="200" rx="8" fill="rgba(255,255,255,0.09)" stroke="rgba(255,255,255,0.16)" />
  <rect x="130" y="20" width="132" height="200" rx="8" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.22)" />
  <rect x="274" y="20" width="126" height="94" rx="8" fill="rgba(255,255,255,0.11)" stroke="rgba(255,255,255,0.18)" />
  <rect x="274" y="126" width="126" height="94" rx="8" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.16)" />
  <rect x="142" y="34" width="64" height="6" rx="3" fill="url(#accent)" />
  <text x="40" y="124" fill="#e2e8f0" font-family="sans-serif" font-size="12" font-weight="600">Explorer</text>
  <text x="164" y="124" fill="#ffffff" font-family="sans-serif" font-size="12" font-weight="600">Active Note</text>
  <text x="306" y="72" fill="#e2e8f0" font-family="sans-serif" font-size="12" font-weight="600">PDF Spec</text>
  <text x="304" y="178" fill="#cbd5e1" font-family="sans-serif" font-size="12" font-weight="600">Metrics</text>
</svg>`

const SAMPLE_JSON = JSON.stringify(
  {
    workspace: 'Kumi Workspace',
    version: '0.1.0',
    storage: 'local-first',
    strictTypes: true,
    zeroOptionalCorePeers: true,
    budgets: {
      kanbanGzipKb: 8.87,
      logViewerGzipKb: 9.42,
      dataGridGzipKb: 10.5,
      maxVirtualRows: 50000
    },
    formats: [
      'md',
      'pdf',
      'docx',
      'pptx',
      'xlsx',
      'csv',
      'ipynb',
      'mmd',
      'svg',
      'html',
      'json',
      'zip'
    ],
    themes: ['neutral', 'celadon', 'matcha', 'lavender', 'amber', 'champagne', 'glacier', 'pearl'],
    shells: ['TabbedWorkbench', 'SidebarWorkbench', 'PanelGroup', 'Content'],
    legacyBridge: null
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
      '# Bundled Release Notes\n\nExtracted lazily from `release-bundle.zip`. Click any file inside the archive to open it in a tab.\n'
    )
  )
  await writer.add(
    'data/benchmarks.csv',
    new TextReader(
      'Suite,Passed,DurationMs\nNavigation,33,1820\nSplitLayout,28,2110\nDocumentViewers,85,4350\n'
    )
  )
  await writer.add(
    'config/manifest.json',
    new TextReader(JSON.stringify({ name: 'release-bundle', files: 3, verified: true }, null, 2))
  )
  const blob = await writer.close()
  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  return new Uint8Array(await blob.arrayBuffer())
}

const TEXT_EXTENSIONS = new Set([
  'md',
  'markdown',
  'txt',
  'json',
  'csv',
  'tsv',
  'html',
  'htm',
  'xml',
  'yaml',
  'yml',
  'toml',
  'ini',
  'mmd',
  'mermaid',
  'ipynb',
  'ts',
  'tsx',
  'js',
  'jsx',
  'css',
  'py',
  'rs',
  'go',
  'sh',
  'sql',
  'log'
])

export function extractExtension(filename: string): string {
  const dot = filename.lastIndexOf('.')
  if (dot <= 0 || dot === filename.length - 1) {
    return ''
  }
  return filename.slice(dot + 1).toLowerCase()
}

const SAMPLE_LAYOUT_TS = `// Binary split-tree layout reconciliation for Kumi multi-pane workspaces.
export type SplitDirection = 'horizontal' | 'vertical'

export interface PanelLeafNode {
  readonly kind: 'leaf'
  readonly id: string
  readonly itemIds: readonly string[]
  readonly activeItemId: string
}

export interface PanelBranchNode {
  readonly kind: 'branch'
  readonly id: string
  readonly direction: SplitDirection
  readonly sizes: readonly number[]
  readonly children: readonly PanelNode[]
}

export type PanelNode = PanelLeafNode | PanelBranchNode

export function equalizeBranchSizes(count: number): readonly number[] {
  if (count <= 0) return []
  const base = Math.floor((100 / count) * 100) / 100
  const sizes = Array.from({ length: count }, () => base)
  const remainder = Number((100 - base * count).toFixed(2))
  sizes[count - 1] = Number((base + remainder).toFixed(2))
  return sizes
}

export function findLeafByItemId(root: PanelNode, itemId: string): PanelLeafNode | null {
  if (root.kind === 'leaf') {
    return root.itemIds.includes(itemId) ? root : null
  }
  for (const child of root.children) {
    const match = findLeafByItemId(child, itemId)
    if (match) return match
  }
  return null
}
`

const SAMPLE_TOKENS_CSS = `/* Semantic design tokens shared across all Kumi workspaces */
:root {
  --kumi-surface: #ffffff;
  --kumi-surface-subtle: #f6f8fa;
  --kumi-surface-elevated: #ffffff;
  --kumi-fg: #181a1f;
  --kumi-fg-muted: #5c6370;
  --kumi-border: rgba(24, 26, 31, 0.1);
  --kumi-accent: #4b718a;
  --kumi-ring: #4b718a;
  --kumi-radius-md: 8px;
  --kumi-radius-lg: 12px;
}

[data-theme='dark'] {
  --kumi-surface: #15171b;
  --kumi-surface-subtle: #111317;
  --kumi-surface-elevated: #1c1f25;
  --kumi-fg: #eef0f4;
  --kumi-fg-muted: #8b919c;
  --kumi-border: rgba(255, 255, 255, 0.1);
  --kumi-accent: #7ba3be;
  --kumi-ring: #7ba3be;
}
`

export const DESIGN_SPEC_CONTENT = `# Visual Language & Interaction Spec

Principles governing surfaces, elevation, typography, and keyboard ergonomics across desktop and web products.

## Elevation Hierarchy

- **Canvas (\`flat\`)**: Recessed reading background for full-bleed editors and side-by-side documents.
- **Card (\`shadow="md"\`)**: Subtle floating lift for dashboard summaries, embedded notes, and Task View window cards.
- **Floating Overlay (\`shadow="lg"\`)**: High-contrast layered depth for pop-out multi-tab windows and resizable group panels.

## Focus & Contrast Policy

1. Interactive focus rings bind exclusively to \`--kumi-ring\` (never pure black borders on light surfaces).
2. Text inputs and search fields transition cleanly to a soft halo ring rather than thick outer outlines.
3. All dropdown and context menus align icon rails automatically so labels sit on a single vertical axis.
`

export const WEEKLY_SYNC_CONTENT = `# Weekly Product & Engineering Sync

**Date:** Week 14 · **Facilitator:** Lin Chen · **Status:** Live Notes

## Agenda

1. Finalize multi-workspace routing & Task View overview cards
2. Review Series A slide deck and Q2 financial projections in Deal Room
3. Validate sub-window multi-tab ergonomics in Team Chat

## Action Items

- [x] Verify horizontal tab scroll arrows (\`<\` / \`>\`) with 10+ open tabs
- [x] Ship smart \`moreActionsButton="auto"\` hiding duplicate panel menus
- [ ] Collect design sign-off on Celadon Breeze & Glacier Rose dark polarity
`

export function createInitialWorkspaceFiles(): readonly WorkspaceFile[] {
  return [
    {
      id: 'file-product-roadmap',
      name: 'Product Roadmap.md',
      folder: 'notes',
      extension: 'md',
      mimeType: 'text/markdown',
      editable: true,
      searchableText: PRODUCT_ROADMAP_CONTENT,
      resource: {
        id: 'file-product-roadmap',
        name: 'Product Roadmap.md',
        mimeType: 'text/markdown',
        extension: 'md',
        source: { kind: 'text', text: PRODUCT_ROADMAP_CONTENT }
      }
    },
    {
      id: 'file-architecture-notes',
      name: 'Architecture Notes.md',
      folder: 'notes',
      extension: 'md',
      mimeType: 'text/markdown',
      editable: true,
      searchableText: ARCHITECTURE_NOTES_CONTENT,
      resource: {
        id: 'file-architecture-notes',
        name: 'Architecture Notes.md',
        mimeType: 'text/markdown',
        extension: 'md',
        source: { kind: 'text', text: ARCHITECTURE_NOTES_CONTENT }
      }
    },
    {
      id: 'file-kumi-spec',
      name: 'kumi-spec.pdf',
      folder: 'documents',
      extension: 'pdf',
      mimeType: 'application/pdf',
      searchableText:
        'Acyclic Architecture TabGroup PanelGroup FileViewer Hover Rail Security Offline PDF.js Worker',
      resource: {
        id: 'file-kumi-spec',
        name: 'kumi-spec.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        source: {
          kind: 'loader',
          load: async () => ({ kind: 'bytes', bytes: buildKumiPdfBytes() })
        }
      }
    },
    {
      id: 'file-design-memo',
      name: 'design-memo.docx',
      folder: 'documents',
      extension: 'docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      searchableText: 'Design Memo Architecture Document Preview Workbench Typography',
      resource: {
        id: 'file-design-memo',
        name: 'design-memo.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        extension: 'docx',
        source: {
          kind: 'loader',
          load: async (signal) => ({ kind: 'bytes', bytes: await buildKumiDocxBytes(signal) })
        }
      }
    },
    {
      id: 'file-kumi-deck',
      name: 'kumi-deck.pptx',
      folder: 'documents',
      extension: 'pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      searchableText: 'Workbench Suite Presentation Slides Speaker Notes Production Readiness',
      resource: {
        id: 'file-kumi-deck',
        name: 'kumi-deck.pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        extension: 'pptx',
        source: {
          kind: 'loader',
          load: async (signal) => ({ kind: 'bytes', bytes: await buildKumiPptxBytes(signal) })
        }
      }
    },
    {
      id: 'file-bundle-budgets',
      name: 'bundle-budgets.xlsx',
      folder: 'data',
      extension: 'xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      searchableText: 'Bundle Budgets Spreadsheet Formulas Metrics Performance Targets',
      resource: {
        id: 'file-bundle-budgets',
        name: 'bundle-budgets.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        extension: 'xlsx',
        source: {
          kind: 'loader',
          load: async (signal) => ({ kind: 'bytes', bytes: await buildKumiXlsxBytes(signal) })
        }
      }
    },
    {
      id: 'file-metrics-csv',
      name: 'metrics.csv',
      folder: 'data',
      extension: 'csv',
      mimeType: 'text/csv',
      searchableText: SAMPLE_CSV,
      resource: {
        id: 'file-metrics-csv',
        name: 'metrics.csv',
        mimeType: 'text/csv',
        extension: 'csv',
        source: { kind: 'text', text: SAMPLE_CSV }
      }
    },
    {
      id: 'file-analysis-ipynb',
      name: 'analysis.ipynb',
      folder: 'data',
      extension: 'ipynb',
      mimeType: 'application/x-ipynb+json',
      searchableText: SAMPLE_NOTEBOOK,
      resource: {
        id: 'file-analysis-ipynb',
        name: 'analysis.ipynb',
        mimeType: 'application/x-ipynb+json',
        extension: 'ipynb',
        source: { kind: 'text', text: SAMPLE_NOTEBOOK }
      }
    },
    {
      id: 'file-system-flow',
      name: 'system-flow.mmd',
      folder: 'diagrams',
      extension: 'mmd',
      mimeType: 'text/vnd.mermaid',
      searchableText: SYSTEM_FLOW_MERMAID,
      resource: {
        id: 'file-system-flow',
        name: 'system-flow.mmd',
        mimeType: 'text/vnd.mermaid',
        extension: 'mmd',
        source: { kind: 'text', text: SYSTEM_FLOW_MERMAID }
      }
    },
    {
      id: 'file-layout-diagram',
      name: 'layout-diagram.svg',
      folder: 'diagrams',
      extension: 'svg',
      mimeType: 'image/svg+xml',
      searchableText: 'Layout Diagram Explorer Active Note PDF Spec Metrics SVG',
      resource: {
        id: 'file-layout-diagram',
        name: 'layout-diagram.svg',
        mimeType: 'image/svg+xml',
        extension: 'svg',
        source: { kind: 'bytes', bytes: new TextEncoder().encode(SAMPLE_SVG) }
      }
    },
    {
      id: 'file-release-bundle',
      name: 'release-bundle.zip',
      folder: 'bundle',
      extension: 'zip',
      mimeType: 'application/zip',
      searchableText: 'Release Bundle ZIP Archive README benchmarks manifest',
      resource: {
        id: 'file-release-bundle',
        name: 'release-bundle.zip',
        mimeType: 'application/zip',
        extension: 'zip',
        source: {
          kind: 'loader',
          load: async (signal) => ({ kind: 'bytes', bytes: await buildSampleArchiveBytes(signal) })
        }
      }
    },
    {
      id: 'file-preview-html',
      name: 'preview.html',
      folder: 'bundle',
      extension: 'html',
      mimeType: 'text/html',
      searchableText: SAMPLE_HTML,
      resource: {
        id: 'file-preview-html',
        name: 'preview.html',
        mimeType: 'text/html',
        extension: 'html',
        source: { kind: 'text', text: SAMPLE_HTML }
      }
    },
    {
      id: 'file-layout-engine',
      name: 'layoutEngine.ts',
      folder: 'code',
      extension: 'ts',
      mimeType: 'text/typescript',
      searchableText: SAMPLE_LAYOUT_TS,
      resource: {
        id: 'file-layout-engine',
        name: 'layoutEngine.ts',
        mimeType: 'text/typescript',
        extension: 'ts',
        source: { kind: 'text', text: SAMPLE_LAYOUT_TS }
      }
    },
    {
      id: 'file-theme-tokens',
      name: 'themeTokens.css',
      folder: 'code',
      extension: 'css',
      mimeType: 'text/css',
      searchableText: SAMPLE_TOKENS_CSS,
      resource: {
        id: 'file-theme-tokens',
        name: 'themeTokens.css',
        mimeType: 'text/css',
        extension: 'css',
        source: { kind: 'text', text: SAMPLE_TOKENS_CSS }
      }
    },
    {
      id: 'file-design-spec',
      name: 'Design Spec.md',
      folder: 'notes',
      extension: 'md',
      mimeType: 'text/markdown',
      editable: true,
      searchableText: DESIGN_SPEC_CONTENT,
      resource: {
        id: 'file-design-spec',
        name: 'Design Spec.md',
        mimeType: 'text/markdown',
        extension: 'md',
        source: { kind: 'text', text: DESIGN_SPEC_CONTENT }
      }
    },
    {
      id: 'file-weekly-sync',
      name: 'Weekly Sync.md',
      folder: 'notes',
      extension: 'md',
      mimeType: 'text/markdown',
      editable: true,
      searchableText: WEEKLY_SYNC_CONTENT,
      resource: {
        id: 'file-weekly-sync',
        name: 'Weekly Sync.md',
        mimeType: 'text/markdown',
        extension: 'md',
        source: { kind: 'text', text: WEEKLY_SYNC_CONTENT }
      }
    },

    {
      id: 'file-kumi-config',
      name: 'kumi.config.json',
      folder: 'bundle',
      extension: 'json',
      mimeType: 'application/json',
      searchableText: SAMPLE_JSON,
      resource: {
        id: 'file-kumi-config',
        name: 'kumi.config.json',
        mimeType: 'application/json',
        extension: 'json',
        source: { kind: 'text', text: SAMPLE_JSON }
      }
    }
  ]
}

export function createNewNoteFile(existingFiles: readonly WorkspaceFile[]): {
  readonly file: WorkspaceFile
  readonly initialContent: string
} {
  const existingNames = new Set(existingFiles.map((f) => f.name.toLowerCase()))
  let name = 'Untitled Note.md'
  let suffix = 2
  while (existingNames.has(name.toLowerCase())) {
    name = `Untitled Note ${suffix}.md`
    suffix += 1
  }
  const heading = name.replace(/\.md$/i, '')
  const initialContent = `# ${heading}\n\n`
  const id = `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const file: WorkspaceFile = {
    id,
    name,
    folder: 'notes',
    extension: 'md',
    mimeType: 'text/markdown',
    editable: true,
    searchableText: initialContent,
    resource: {
      id,
      name,
      mimeType: 'text/markdown',
      extension: 'md',
      source: { kind: 'text', text: initialContent }
    }
  }
  return { file, initialContent }
}

export async function importLocalFiles(
  fileList: FileList | readonly File[]
): Promise<readonly WorkspaceFile[]> {
  const list = Array.from(fileList)
  const imported: WorkspaceFile[] = []

  for (const rawFile of list) {
    const ext = extractExtension(rawFile.name)
    const id = `import-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const isText = TEXT_EXTENSIONS.has(ext) || rawFile.type.startsWith('text/')
    const isMarkdown = ext === 'md' || ext === 'markdown'

    if (isText) {
      const text = await rawFile.text()
      imported.push({
        id,
        name: rawFile.name,
        folder: 'imported',
        extension: ext || 'txt',
        mimeType: rawFile.type || (isMarkdown ? 'text/markdown' : 'text/plain'),
        editable: isMarkdown,
        searchableText: text,
        resource: {
          id,
          name: rawFile.name,
          mimeType: rawFile.type || undefined,
          extension: ext || undefined,
          size: rawFile.size,
          source: { kind: 'text', text }
        }
      })
    } else {
      const buffer = await rawFile.arrayBuffer()
      const bytes = new Uint8Array(buffer)
      imported.push({
        id,
        name: rawFile.name,
        folder: 'imported',
        extension: ext,
        mimeType: rawFile.type || undefined,
        editable: false,
        resource: {
          id,
          name: rawFile.name,
          mimeType: rawFile.type || undefined,
          extension: ext || undefined,
          size: rawFile.size,
          source: { kind: 'bytes', bytes }
        }
      })
    }
  }

  return imported
}

export async function downloadWorkspaceResource(resource: ViewerResource): Promise<void> {
  if (typeof document === 'undefined') return
  const controller = new AbortController()
  const resolved = await resolveViewerSource(resource, { signal: controller.signal })

  let blob: Blob
  if (resolved.kind === 'blob') {
    blob = resolved.blob
  } else if (resolved.kind === 'text') {
    blob = new Blob([resolved.text], { type: resource.mimeType ?? 'text/plain;charset=utf-8' })
  } else if (resolved.kind === 'bytes') {
    const copy =
      resolved.bytes instanceof Uint8Array
        ? new Uint8Array(resolved.bytes)
        : new Uint8Array(resolved.bytes.slice(0))
    blob = new Blob([copy], { type: resource.mimeType ?? 'application/octet-stream' })
  } else {
    const response = await fetch(resolved.url)
    blob = await response.blob()
  }

  const objectUrl = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = resource.name || 'download'
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl)
    }, 1000)
  }
}

export function searchWorkspaceFiles(
  files: readonly WorkspaceFile[],
  noteContents: Readonly<Record<string, string>>,
  rawQuery: string
): readonly WorkspaceSearchHit[] {
  const query = rawQuery.trim().toLowerCase()
  if (!query) return []

  const hits: WorkspaceSearchHit[] = []
  for (const file of files) {
    const nameMatch = file.name.toLowerCase().includes(query)
    const content =
      noteContents[file.id] ??
      file.searchableText ??
      (file.resource.source.kind === 'text' ? file.resource.source.text : '')
    const lowerContent = content.toLowerCase()
    const contentIdx = lowerContent.indexOf(query)

    if (nameMatch || contentIdx >= 0) {
      let snippet: string | undefined
      if (contentIdx >= 0) {
        const start = Math.max(0, contentIdx - 32)
        const end = Math.min(content.length, contentIdx + query.length + 56)
        const rawSnippet = content.slice(start, end).replace(/\s+/g, ' ').trim()
        snippet = `${start > 0 ? '…' : ''}${rawSnippet}${end < content.length ? '…' : ''}`
      }
      hits.push({
        file,
        matchIn: nameMatch ? 'name' : 'content',
        snippet
      })
    }
  }

  hits.sort((a, b) => {
    if (a.matchIn === 'name' && b.matchIn !== 'name') return -1
    if (a.matchIn !== 'name' && b.matchIn === 'name') return 1
    return a.file.name.localeCompare(b.file.name)
  })
  return hits
}

export function getFolderLabel(folder: WorkspaceFolderId): string {
  return WORKSPACE_FOLDERS.find((f) => f.id === folder)?.label ?? folder
}

export function renderWorkspaceFileIcon(ext?: string, editable?: boolean, size = 14): ReactNode {
  if (editable) {
    return createElement(FilePenLine, { size, className: 'text-kumi-fg-muted' })
  }
  switch (ext) {
    case 'pdf':
      return createElement(BookOpen, { size, className: 'text-kumi-danger/80' })
    case 'pptx':
      return createElement(Presentation, { size, className: 'text-kumi-warning/85' })
    case 'xlsx':
    case 'csv':
      return createElement(FileSpreadsheet, { size, className: 'text-kumi-success/80' })
    case 'docx':
    case 'md':
      return createElement(FileText, { size, className: 'text-kumi-info/80' })
    case 'mmd':
    case 'mermaid':
      return createElement(GitBranch, { size, className: 'text-kumi-info/80' })
    case 'svg':
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
      return createElement(ImageIcon, { size, className: 'text-kumi-warning/80' })
    case 'zip':
      return createElement(FolderArchive, { size, className: 'text-kumi-fg-muted' })
    default:
      return createElement(FileCode, { size, className: 'text-kumi-fg-muted' })
  }
}
