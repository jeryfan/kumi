// Local-first Beacon workspace reference catalog, local file import, browser downloads, and content search helpers (playground-only).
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
  buildBeaconDocxBytes,
  buildBeaconPdfBytes,
  buildBeaconPptxBytes,
  buildBeaconXlsxBytes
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

const BEACON_HANDBOOK_CONTENT = `# Beacon Team Handbook

Beacon helps API-first engineering teams meter product usage, trigger proactive quota alerts, and reconcile usage-based Stripe billing with zero revenue leakage.

## Operating Principles

- **Idempotency by default**: Every ingestion and billing mutation must tolerate retries safely.
- **Observable latency**: Track P50/P99 timings and error budgets across every service boundary.
- **Tested runbooks**: Every alert that pages an on-call engineer links directly to a verified mitigation checklist.

## Cycle 18 Reference Documents

- **Q4 Review Deck**: \`Documents/beacon-q4-deck.pptx\`
- **Architecture Specification**: \`Documents/beacon-architecture-spec.pdf\`
- **Enterprise Billing Memo**: \`Documents/beacon-enterprise-memo.docx\`
- **Pricing Model Workbook**: \`Data/beacon-pricing-model.xlsx\`
- **Event Ingestion Flow**: \`Diagrams/beacon-ingest-flow.mmd\`
`

const CYCLE18_PRD_CONTENT = `# Cycle 18 Metering & Billing PRD

**Owners:** Maya Lin, Kenji Sato, Priya Nair · **Target Ship:** Cycle 18

## Goals

1. Eliminate duplicate-billing webhook edge cases via durable event idempotency (\`ENG-201\`).
2. Ship chunked streaming CSV exports for >100k usage rows under 64 MB worker RSS (\`ENG-202\`).
3. Launch configurable usage threshold alerts at 75%, 90%, and 100% quota (\`ENG-204\`).
4. Fix UTC day-boundary rollover drift for non-UTC customer accounts (\`ENG-205\`).

## Pricing Tiers

| Tier | Base / mo | Included Events | Overage / 10k | Seat Price |
| :--- | :--- | :--- | :--- | :--- |
| Starter | $49 | 100,000 | $4.50 | $12 |
| Growth | $249 | 500,000 | $3.20 | $18 |
| Enterprise | $1,190 | 2,500,000 | $1.90 | $24 |

## Readiness Checklist

- [x] Persist processed Stripe event IDs with 7-day TTL
- [x] Benchmark streaming CSV export at 250k usage rows (41 MB peak RSS)
- [ ] Verify DLQ replay CLI & alert webhook in staging
- [ ] Backfill November UTC rollover buckets for Pacific-timezone orgs
`

const WEEKLY_SYNC_CONTENT = `# Weekly Product & Engineering Sync

**Facilitator:** Alex Rivera · **Cycle:** Cycle 18

## Key Metrics

- Active billable organizations: **159**
- October recurring MRR: **$58,500** (+12.7% MoM)
- P99 edge ingest latency: **38 ms** (99.98% 30-day availability)

## Agenda

1. Walk through Stripe webhook DLQ replay demo (\`ENG-201\`)
2. Review streaming CSV memory benchmark with enterprise support (\`ENG-202\`)
3. Align on hybrid seat + metered overage invoice line items for Cycle 19 (\`ENG-208\`)

## Action Items

- [x] Publish Cycle 18 billing runbook in Team Wiki
- [x] Share Q4 enterprise usage growth snapshot in \`#general\`
- [ ] Confirm holiday on-call escalation handoff in \`#incidents\`
`

const BEACON_INGEST_FLOW_MERMAID = `sequenceDiagram
    participant Client as Customer API
    participant Ingest as Edge Ingest API
    participant Rollup as UTC Rollup Worker
    participant Alerts as Quota Alert Engine
    participant Stripe as Stripe Billing

    Client->>Ingest: POST /v1/events (Idempotency-Key)
    Ingest-->>Client: 202 Accepted (P99 38ms)
    Ingest->>Rollup: Enqueue validated event batch
    Rollup->>Rollup: 24h dedupe & UTC daily bucket rollup
    Rollup->>Alerts: Evaluate 75% / 90% / 100% thresholds
    Rollup->>Stripe: Sync metered overage & seat line items
    Stripe-->>Rollup: webhook invoice.finalized (DLQ protected)
`

const BEACON_USAGE_CSV = [
  'org_id,plan,events_30d,seats,base_usd,seat_usd,overage_usd,total_usd',
  'org_northwind,growth,640000,14,249.00,252.00,44.80,545.80',
  'org_solstice,enterprise,3120000,32,1190.00,768.00,117.80,2075.80',
  'org_veridian,starter,125000,6,49.00,72.00,13.50,134.50',
  'org_meridian,growth,488000,11,249.00,198.00,0.00,447.00',
  'org_halcyon,enterprise,2690000,28,1190.00,672.00,36.10,1898.10',
  'org_cinder,starter,94000,5,49.00,60.00,0.00,109.00'
].join('\n')

const BEACON_FORECAST_NOTEBOOK = JSON.stringify(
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
          '# Beacon Q4 Revenue & ARPU Forecast\n',
          'Reproducible notebook matching `scripts/revenue_forecast.py` for July–October recurring MRR.'
        ]
      },
      {
        cell_type: 'code',
        execution_count: 1,
        source: [
          'monthly_mrr = [42000, 46800, 51900, 58500]\n',
          'growth = [(monthly_mrr[i] - monthly_mrr[i-1]) / monthly_mrr[i-1] for i in range(1, len(monthly_mrr))]\n',
          'avg_growth = sum(growth) / len(growth)\n',
          'projected = round(monthly_mrr[-1] * (1 + avg_growth), 2)\n',
          'f"Avg MoM: {avg_growth*100:.2f}% | Projected Nov MRR: ${projected:,.2f}"'
        ],
        outputs: [
          {
            output_type: 'stream',
            name: 'stdout',
            text: ['Avg MoM: 11.68% | Projected Nov MRR: $65,332.02\n']
          },
          {
            output_type: 'execute_result',
            execution_count: 1,
            data: {
              'text/plain': ['Avg MoM: 11.68% | Projected Nov MRR: $65,332.02'],
              'text/html': [
                '<div><strong>Projected Nov MRR:</strong> <code>$65,332.02</code> across <strong>159</strong> active organizations (ARPU <code>$367.92</code>)</div>'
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

const BEACON_STATUS_HTML = `<!doctype html>
<html lang="en">
  <head>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a; line-height: 1.5; }
      .card { max-width: 580px; border: 1px solid #cbd5e1; border-radius: 10px; padding: 18px 20px; background: #f8fafc; }
      h2 { margin: 0 0 8px; font-size: 18px; }
      p { margin: 8px 0; font-size: 14px; color: #334155; }
      code { background: #e2e8f0; padding: 1px 5px; border-radius: 4px; font-size: 12px; }
    </style>
  </head>
  <body>
    <div class="card">
      <h2>Beacon Cycle 18 Operational Snapshot</h2>
      <p>Synthetic ingestion probes in <code>us-central1</code> and <code>europe-west1</code> report <strong>99.98%</strong> 30-day availability with <strong>38 ms</strong> P99 latency.</p>
      <p>Stripe webhook dead-letter queue depth: <code>0</code> · Streaming CSV export RSS: <code>41 MB</code>.</p>
    </div>
  </body>
</html>`

const BEACON_TOPOLOGY_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 240" width="440" height="240">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a" />
      <stop offset="100%" stop-color="#1e293b" />
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#38bdf8" />
      <stop offset="100%" stop-color="#34d399" />
    </linearGradient>
  </defs>
  <rect width="440" height="240" rx="14" fill="url(#bg)" />
  <rect x="20" y="24" width="112" height="192" rx="8" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.16)" />
  <rect x="150" y="24" width="132" height="192" rx="8" fill="rgba(255,255,255,0.12)" stroke="rgba(56,189,248,0.45)" />
  <rect x="300" y="24" width="120" height="88" rx="8" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.18)" />
  <rect x="300" y="128" width="120" height="88" rx="8" fill="rgba(255,255,255,0.08)" stroke="rgba(52,211,153,0.4)" />
  <rect x="164" y="38" width="72" height="5" rx="2.5" fill="url(#accent)" />
  <text x="36" y="118" fill="#e2e8f0" font-family="sans-serif" font-size="12" font-weight="600">Edge Ingest</text>
  <text x="36" y="136" fill="#94a3b8" font-family="sans-serif" font-size="10">us + eu · 38ms</text>
  <text x="170" y="118" fill="#ffffff" font-family="sans-serif" font-size="12" font-weight="600">UTC Rollup</text>
  <text x="170" y="136" fill="#94a3b8" font-family="sans-serif" font-size="10">24h idempotency</text>
  <text x="318" y="66" fill="#e2e8f0" font-family="sans-serif" font-size="12" font-weight="600">Quota Alerts</text>
  <text x="318" y="84" fill="#94a3b8" font-family="sans-serif" font-size="10">75 / 90 / 100%</text>
  <text x="318" y="170" fill="#e2e8f0" font-family="sans-serif" font-size="12" font-weight="600">Stripe Ledger</text>
  <text x="318" y="188" fill="#94a3b8" font-family="sans-serif" font-size="10">DLQ protected</text>
</svg>`

const BEACON_PLANS_JSON = JSON.stringify(
  {
    platform: 'Beacon Metering & Billing',
    currency: 'USD',
    billingInterval: 'monthly',
    regions: ['us-central1', 'europe-west1'],
    alertThresholdsPct: [75, 90, 100],
    tiers: [
      {
        id: 'starter',
        name: 'Starter',
        includedEvents: 100000,
        baseUsd: 49,
        overagePer10kUsd: 4.5,
        seatPriceUsd: 12
      },
      {
        id: 'growth',
        name: 'Growth',
        includedEvents: 500000,
        baseUsd: 249,
        overagePer10kUsd: 3.2,
        seatPriceUsd: 18
      },
      {
        id: 'enterprise',
        name: 'Enterprise',
        includedEvents: 2500000,
        baseUsd: 1190,
        overagePer10kUsd: 1.9,
        seatPriceUsd: 24
      }
    ]
  },
  null,
  2
)

async function buildBeaconReleaseArchiveBytes(signal: AbortSignal): Promise<Uint8Array> {
  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  const writer = new ZipWriter(new BlobWriter('application/zip'))
  await writer.add(
    'docs/RELEASE_NOTES.md',
    new TextReader(
      '# Beacon Cycle 18 Release Notes\n\n- ENG-201: Stripe webhook idempotency ledger & DLQ replay\n- ENG-202: Streaming CSV exports at 41 MB peak RSS\n- ENG-206: Role-scoped ingest-only and read-only API keys\n'
    )
  )
  await writer.add(
    'data/slo-benchmarks.csv',
    new TextReader(
      'Service,Region,AvailabilityPct,P99Ms\nEdgeIngest,us-central1,99.98,36\nEdgeIngest,europe-west1,99.98,40\nRollupWorker,global,99.99,112\n'
    )
  )
  await writer.add(
    'config/release-manifest.json',
    new TextReader(
      JSON.stringify(
        {
          release: 'beacon-cycle-18',
          canaryStagesPct: [10, 50, 100],
          rollbackMax5xxPct: 0.5,
          verified: true
        },
        null,
        2
      )
    )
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

export function createInitialWorkspaceFiles(): readonly WorkspaceFile[] {
  return [
    {
      id: 'file-beacon-handbook',
      name: 'beacon-handbook.md',
      folder: 'notes',
      extension: 'md',
      mimeType: 'text/markdown',
      editable: true,
      searchableText: BEACON_HANDBOOK_CONTENT,
      resource: {
        id: 'file-beacon-handbook',
        name: 'beacon-handbook.md',
        mimeType: 'text/markdown',
        extension: 'md',
        source: { kind: 'text', text: BEACON_HANDBOOK_CONTENT }
      }
    },
    {
      id: 'file-cycle18-prd',
      name: 'Cycle 18 Billing PRD.md',
      folder: 'notes',
      extension: 'md',
      mimeType: 'text/markdown',
      editable: true,
      searchableText: CYCLE18_PRD_CONTENT,
      resource: {
        id: 'file-cycle18-prd',
        name: 'Cycle 18 Billing PRD.md',
        mimeType: 'text/markdown',
        extension: 'md',
        source: { kind: 'text', text: CYCLE18_PRD_CONTENT }
      }
    },
    {
      id: 'file-weekly-sync',
      name: 'Weekly Sync Notes.md',
      folder: 'notes',
      extension: 'md',
      mimeType: 'text/markdown',
      editable: true,
      searchableText: WEEKLY_SYNC_CONTENT,
      resource: {
        id: 'file-weekly-sync',
        name: 'Weekly Sync Notes.md',
        mimeType: 'text/markdown',
        extension: 'md',
        source: { kind: 'text', text: WEEKLY_SYNC_CONTENT }
      }
    },
    {
      id: 'file-beacon-architecture-spec',
      name: 'beacon-architecture-spec.pdf',
      folder: 'documents',
      extension: 'pdf',
      mimeType: 'application/pdf',
      searchableText:
        'Beacon Metering Billing Architecture Edge Ingest UTC Rollup Worker Stripe Webhook Idempotency DLQ SAML SSO',
      resource: {
        id: 'file-beacon-architecture-spec',
        name: 'beacon-architecture-spec.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        source: {
          kind: 'loader',
          load: async () => ({ kind: 'bytes', bytes: buildBeaconPdfBytes() })
        }
      }
    },
    {
      id: 'file-beacon-enterprise-memo',
      name: 'beacon-enterprise-memo.docx',
      folder: 'documents',
      extension: 'docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      searchableText:
        'Beacon Enterprise Billing Security Memo Hybrid Per-Seat Metered Invoicing SAML SSO Scoped API Keys',
      resource: {
        id: 'file-beacon-enterprise-memo',
        name: 'beacon-enterprise-memo.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        extension: 'docx',
        source: {
          kind: 'loader',
          load: async (signal) => ({ kind: 'bytes', bytes: await buildBeaconDocxBytes(signal) })
        }
      }
    },
    {
      id: 'file-beacon-q4-deck',
      name: 'beacon-q4-deck.pptx',
      folder: 'documents',
      extension: 'pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      searchableText:
        'Beacon Q4 Product Revenue Review MRR Active Orgs Cycle 18 Engineering Deliverables Streaming CSV',
      resource: {
        id: 'file-beacon-q4-deck',
        name: 'beacon-q4-deck.pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        extension: 'pptx',
        source: {
          kind: 'loader',
          load: async (signal) => ({ kind: 'bytes', bytes: await buildBeaconPptxBytes(signal) })
        }
      }
    },
    {
      id: 'file-beacon-pricing-model',
      name: 'beacon-pricing-model.xlsx',
      folder: 'data',
      extension: 'xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      searchableText:
        'Beacon Pricing Model Plan Tiers Starter Growth Enterprise Overage MRR Forecast ARPU',
      resource: {
        id: 'file-beacon-pricing-model',
        name: 'beacon-pricing-model.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        extension: 'xlsx',
        source: {
          kind: 'loader',
          load: async (signal) => ({ kind: 'bytes', bytes: await buildBeaconXlsxBytes(signal) })
        }
      }
    },
    {
      id: 'file-beacon-usage-csv',
      name: 'usage-metrics.csv',
      folder: 'data',
      extension: 'csv',
      mimeType: 'text/csv',
      searchableText: BEACON_USAGE_CSV,
      resource: {
        id: 'file-beacon-usage-csv',
        name: 'usage-metrics.csv',
        mimeType: 'text/csv',
        extension: 'csv',
        source: { kind: 'text', text: BEACON_USAGE_CSV }
      }
    },
    {
      id: 'file-beacon-forecast-ipynb',
      name: 'revenue-forecast.ipynb',
      folder: 'data',
      extension: 'ipynb',
      mimeType: 'application/x-ipynb+json',
      searchableText: BEACON_FORECAST_NOTEBOOK,
      resource: {
        id: 'file-beacon-forecast-ipynb',
        name: 'revenue-forecast.ipynb',
        mimeType: 'application/x-ipynb+json',
        extension: 'ipynb',
        source: { kind: 'text', text: BEACON_FORECAST_NOTEBOOK }
      }
    },
    {
      id: 'file-beacon-ingest-flow',
      name: 'beacon-ingest-flow.mmd',
      folder: 'diagrams',
      extension: 'mmd',
      mimeType: 'text/vnd.mermaid',
      searchableText: BEACON_INGEST_FLOW_MERMAID,
      resource: {
        id: 'file-beacon-ingest-flow',
        name: 'beacon-ingest-flow.mmd',
        mimeType: 'text/vnd.mermaid',
        extension: 'mmd',
        source: { kind: 'text', text: BEACON_INGEST_FLOW_MERMAID }
      }
    },
    {
      id: 'file-beacon-topology-svg',
      name: 'region-topology.svg',
      folder: 'diagrams',
      extension: 'svg',
      mimeType: 'image/svg+xml',
      searchableText:
        'Beacon Region Topology Edge Ingest UTC Rollup Quota Alerts Stripe Ledger SVG',
      resource: {
        id: 'file-beacon-topology-svg',
        name: 'region-topology.svg',
        mimeType: 'image/svg+xml',
        extension: 'svg',
        source: { kind: 'bytes', bytes: new TextEncoder().encode(BEACON_TOPOLOGY_SVG) }
      }
    },
    {
      id: 'file-beacon-release-notes',
      name: 'beacon-release-notes.zip',
      folder: 'bundle',
      extension: 'zip',
      mimeType: 'application/zip',
      searchableText: 'Beacon Release Notes Cycle 18 SLO Benchmarks Manifest ZIP Archive',
      resource: {
        id: 'file-beacon-release-notes',
        name: 'beacon-release-notes.zip',
        mimeType: 'application/zip',
        extension: 'zip',
        source: {
          kind: 'loader',
          load: async (signal) => ({
            kind: 'bytes',
            bytes: await buildBeaconReleaseArchiveBytes(signal)
          })
        }
      }
    },
    {
      id: 'file-beacon-status-html',
      name: 'status-snapshot.html',
      folder: 'bundle',
      extension: 'html',
      mimeType: 'text/html',
      searchableText: BEACON_STATUS_HTML,
      resource: {
        id: 'file-beacon-status-html',
        name: 'status-snapshot.html',
        mimeType: 'text/html',
        extension: 'html',
        source: { kind: 'text', text: BEACON_STATUS_HTML }
      }
    },
    {
      id: 'file-beacon-plans-json',
      name: 'plan-tiers.json',
      folder: 'bundle',
      extension: 'json',
      mimeType: 'application/json',
      searchableText: BEACON_PLANS_JSON,
      resource: {
        id: 'file-beacon-plans-json',
        name: 'plan-tiers.json',
        mimeType: 'application/json',
        extension: 'json',
        source: { kind: 'text', text: BEACON_PLANS_JSON }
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
