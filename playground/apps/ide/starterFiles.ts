// Starter Beacon repository files (with light & dark preview themes), templates, and path/language helpers for Code Studio (playground-only).
import { normalizeCodeLanguage, type CodeLanguage } from '@jeryfan/kumi/code-editor'
import type { CodeWorkspaceFile, StoredCodeFileDoc } from './types.js'

export const TEXT_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'mts',
  'js',
  'jsx',
  'mjs',
  'json',
  'html',
  'htm',
  'css',
  'scss',
  'py',
  'md',
  'markdown',
  'mmd',
  'mermaid',
  'csv',
  'sql',
  'yaml',
  'yml',
  'sh',
  'bash',
  'txt',
  'xml',
  'svg'
])

export const RUNNABLE_EXTENSIONS = new Set([
  'py',
  'ts',
  'tsx',
  'js',
  'jsx',
  'json',
  'csv',
  'md',
  'html',
  'css'
])

export function getFileExtension(nameOrPath: string): string {
  const base = nameOrPath.split('/').pop() ?? nameOrPath
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

export function deriveFolderFromPath(path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, '')
  const slash = clean.lastIndexOf('/')
  return slash >= 0 ? clean.slice(0, slash) : ''
}

export function deriveNameFromPath(path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, '')
  const slash = clean.lastIndexOf('/')
  return slash >= 0 ? clean.slice(slash + 1) : clean
}

export function detectLanguageFromName(name: string, explicit?: string): string {
  if (explicit && explicit.trim().length > 0) return explicit.trim().toLowerCase()
  const ext = getFileExtension(name)
  switch (ext) {
    case 'ts':
    case 'mts':
      return 'ts'
    case 'tsx':
      return 'tsx'
    case 'js':
    case 'mjs':
      return 'js'
    case 'jsx':
      return 'jsx'
    case 'py':
      return 'python'
    case 'md':
    case 'markdown':
      return 'markdown'
    case 'mmd':
    case 'mermaid':
      return 'mermaid'
    case 'json':
      return 'json'
    case 'html':
    case 'htm':
      return 'html'
    case 'css':
    case 'scss':
      return 'css'
    case 'csv':
      return 'csv'
    case 'sql':
      return 'sql'
    case 'yaml':
    case 'yml':
      return 'yaml'
    case 'sh':
    case 'bash':
      return 'bash'
    default:
      return ext || 'plain'
  }
}

export function resolveEditorLanguage(language: string, name: string): CodeLanguage {
  const ext = getFileExtension(name)
  if (ext === 'mmd' || ext === 'mermaid' || ext === 'csv') return 'plain'
  return normalizeCodeLanguage(language || ext || 'plain')
}

export function normalizeStoredCodeFile(raw: StoredCodeFileDoc): CodeWorkspaceFile | null {
  if (!raw.id || typeof raw.id !== 'string') return null
  const rawPath = (raw.path ?? raw.name ?? raw.id).replace(/^\/+/, '')
  const name = raw.name?.trim() || deriveNameFromPath(rawPath) || raw.id
  const folder =
    typeof raw.folder === 'string'
      ? raw.folder.replace(/^\/+|\/+$/g, '')
      : deriveFolderFromPath(rawPath)
  const path = folder ? `${folder}/${name}` : name
  return {
    id: raw.id,
    path,
    name,
    folder,
    language: detectLanguageFromName(name, raw.language),
    content: typeof raw.content === 'string' ? raw.content : '',
    isEntry: Boolean(raw.isEntry),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString()
  }
}

export function createTemplateContent(fileName: string): string {
  const ext = getFileExtension(fileName)
  const stem = fileName.replace(/\.[^.]+$/, '')
  switch (ext) {
    case 'ts':
    case 'tsx':
      return `// ${fileName}\nexport function computeMetric(value: number): number {\n  return Number((value * 1.1).toFixed(2))\n}\n`
    case 'js':
    case 'jsx':
      return `// ${fileName}\nexport function computeMetric(value) {\n  return Number((value * 1.1).toFixed(2))\n}\n`
    case 'py':
      return `import json\n\nresult = {"module": "${stem}", "status": "ok"}\nprint(json.dumps(result, indent=2))\n`
    case 'json':
      return `{\n  "name": "${stem}",\n  "enabled": true\n}\n`
    case 'md':
      return `# ${stem}\n\nDocument notes and technical specifications.\n`
    case 'html':
      return `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <title>${stem}</title>\n  </head>\n  <body>\n    <main>\n      <h1>${stem}</h1>\n      <p>Live Beacon preview document.</p>\n    </main>\n  </body>\n</html>\n`
    case 'css':
      return `/* ${fileName} */\n.section {\n  display: grid;\n  gap: 1rem;\n}\n`
    case 'mmd':
      return `flowchart LR\n    A[Request] --> B[Beacon API]\n    B --> C[Response]\n`
    case 'csv':
      return `id,name,value\n1,sample,100\n`
    default:
      return ''
  }
}

export function createStarterBeaconCodeFiles(): readonly CodeWorkspaceFile[] {
  const nowIso = '2026-12-24T08:00:00Z'
  return [
    {
      id: 'beacon-index-html',
      path: 'index.html',
      name: 'index.html',
      folder: '',
      language: 'html',
      isEntry: true,
      content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Beacon — Usage Pricing Calculator</title>
    <link rel="stylesheet" href="styles/app.css" />
  </head>
  <body>
    <main class="calc-shell">
      <header class="calc-header">
        <span class="badge">Beacon Billing</span>
        <h1>Metered API Pricing Estimator</h1>
        <p>Model monthly invoice totals across Starter, Growth, and Enterprise volume tiers.</p>
      </header>
      <section class="calc-card">
        <label class="field">
          <span>Monthly API Events</span>
          <input id="events-input" type="number" value="420000" min="0" step="10000" />
        </label>
        <label class="field">
          <span>Active Team Seats</span>
          <input id="seats-input" type="number" value="12" min="1" step="1" />
        </label>
        <div class="summary" id="summary-output">Calculating estimate...</div>
      </section>
    </main>
    <script type="module" src="src/pricing.ts"></script>
  </body>
</html>
`,
      updatedAt: nowIso
    },
    {
      id: 'beacon-pricing-ts',
      path: 'src/pricing.ts',
      name: 'pricing.ts',
      folder: 'src',
      language: 'ts',
      isEntry: false,
      content: `import { formatCompactNumber, formatUsd } from './formatter'

export interface PricingTier {
  readonly name: 'Starter' | 'Growth' | 'Enterprise'
  readonly includedEvents: number
  readonly baseMonthlyUsd: number
  readonly overagePer10kUsd: number
  readonly seatPriceUsd: number
}

export const BEACON_TIERS: readonly PricingTier[] = [
  { name: 'Starter', includedEvents: 100_000, baseMonthlyUsd: 49, overagePer10kUsd: 4.5, seatPriceUsd: 12 },
  { name: 'Growth', includedEvents: 500_000, baseMonthlyUsd: 249, overagePer10kUsd: 3.2, seatPriceUsd: 18 },
  { name: 'Enterprise', includedEvents: 2_500_000, baseMonthlyUsd: 1190, overagePer10kUsd: 1.9, seatPriceUsd: 24 },
]

export interface InvoiceBreakdown {
  readonly tier: PricingTier['name']
  readonly baseUsd: number
  readonly seatUsd: number
  readonly overageUsd: number
  readonly totalUsd: number
}

export function estimateMonthlyInvoice(events: number, seats: number): InvoiceBreakdown {
  const safeEvents = Math.max(0, Math.floor(events))
  const safeSeats = Math.max(1, Math.floor(seats))
  const candidates = BEACON_TIERS.map((tier) => {
    const billableOverage = Math.max(0, safeEvents - tier.includedEvents)
    const overageUnits = Math.ceil(billableOverage / 10_000)
    const overageUsd = Number((overageUnits * tier.overagePer10kUsd).toFixed(2))
    const seatUsd = safeSeats * tier.seatPriceUsd
    const totalUsd = Number((tier.baseMonthlyUsd + seatUsd + overageUsd).toFixed(2))
    return { tier: tier.name, baseUsd: tier.baseMonthlyUsd, seatUsd, overageUsd, totalUsd }
  })
  return candidates.reduce((best, cur) => (cur.totalUsd < best.totalUsd ? cur : best))
}

export function renderSummaryText(events: number, seats: number): string {
  const quote = estimateMonthlyInvoice(events, seats)
  return \`Recommended \${quote.tier}: \${formatUsd(quote.totalUsd)}/mo for \${formatCompactNumber(events)} events & \${seats} seats\`
}
`,
      updatedAt: nowIso
    },
    {
      id: 'beacon-formatter-ts',
      path: 'src/formatter.ts',
      name: 'formatter.ts',
      folder: 'src',
      language: 'ts',
      isEntry: false,
      content: `export function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(amount)
}

export function formatCompactNumber(value: number): string {
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value)
}
`,
      updatedAt: nowIso
    },
    {
      id: 'beacon-styles-css',
      path: 'styles/app.css',
      name: 'app.css',
      folder: 'styles',
      language: 'css',
      isEntry: false,
      content: `:root {
  color-scheme: light;
  font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
  --page-bg: #f8fafc;
  --page-fg: #0f172a;
  --muted-fg: #475569;
  --card-bg: #ffffff;
  --card-border: #e2e8f0;
  --input-bg: #ffffff;
  --input-border: #cbd5e1;
  --badge-bg: #e0e7ff;
  --badge-fg: #3730a3;
  --summary-bg: #f1f5f9;
  --summary-border: #e2e8f0;
}

:root[data-theme='dark'] {
  color-scheme: dark;
  --page-bg: #111317;
  --page-fg: #f1f5f9;
  --muted-fg: #94a3b8;
  --card-bg: #181b21;
  --card-border: #2a303c;
  --input-bg: #12151b;
  --input-border: #333b4a;
  --badge-bg: #312e81;
  --badge-fg: #c7d2fe;
  --summary-bg: #1e232d;
  --summary-border: #2f3644;
}

body {
  margin: 0;
  padding: 1.75rem;
  background: var(--page-bg);
  color: var(--page-fg);
}

.calc-shell {
  max-width: 640px;
  margin: 0 auto;
  display: grid;
  gap: 1.15rem;
}

.calc-header h1 {
  margin: 0.45rem 0 0.35rem;
  font-size: 1.45rem;
  letter-spacing: -0.02em;
}

.calc-header p {
  margin: 0;
  color: var(--muted-fg);
  font-size: 0.9rem;
  line-height: 1.5;
}

.badge {
  display: inline-block;
  padding: 0.25rem 0.65rem;
  border-radius: 999px;
  background: var(--badge-bg);
  color: var(--badge-fg);
  font-size: 0.75rem;
  font-weight: 600;
}

.calc-card {
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  border-radius: 12px;
  padding: 1.25rem;
  display: grid;
  gap: 1rem;
}

.field {
  display: grid;
  gap: 0.35rem;
  font-size: 0.875rem;
  font-weight: 500;
}

.field input {
  padding: 0.55rem 0.75rem;
  border: 1px solid var(--input-border);
  border-radius: 8px;
  background: var(--input-bg);
  color: var(--page-fg);
  font-size: 0.95rem;
}

.summary {
  padding: 0.85rem 1rem;
  border-radius: 8px;
  border: 1px solid var(--summary-border);
  background: var(--summary-bg);
  font-weight: 600;
  line-height: 1.45;
}
`,
      updatedAt: nowIso
    },
    {
      id: 'beacon-forecast-py',
      path: 'scripts/revenue_forecast.py',
      name: 'revenue_forecast.py',
      folder: 'scripts',
      language: 'python',
      isEntry: true,
      content: `import json
import statistics

monthly_mrr = [
    {"month": "2026-07", "mrr": 42000, "active_orgs": 118},
    {"month": "2026-08", "mrr": 46800, "active_orgs": 131},
    {"month": "2026-09", "mrr": 51900, "active_orgs": 144},
    {"month": "2026-10", "mrr": 58500, "active_orgs": 159},
]

growth_rates = [
    (monthly_mrr[i]["mrr"] - monthly_mrr[i - 1]["mrr"]) / monthly_mrr[i - 1]["mrr"]
    for i in range(1, len(monthly_mrr))
]
avg_growth = statistics.mean(growth_rates)
projected_next = round(monthly_mrr[-1]["mrr"] * (1 + avg_growth), 2)
arpu = round(monthly_mrr[-1]["mrr"] / monthly_mrr[-1]["active_orgs"], 2)

report = {
    "latestMonth": monthly_mrr[-1]["month"],
    "latestMrrUsd": monthly_mrr[-1]["mrr"],
    "avgMonthlyGrowthPct": round(avg_growth * 100, 2),
    "projectedNextMonthMrrUsd": projected_next,
    "latestArpuUsd": arpu,
}
print(json.dumps(report, indent=2))
`,
      updatedAt: nowIso
    },
    {
      id: 'beacon-arch-md',
      path: 'docs/architecture.md',
      name: 'architecture.md',
      folder: 'docs',
      language: 'markdown',
      isEntry: false,
      content: `# Beacon Metering Architecture

Beacon ingests high-volume API usage events from customer gateways, rolls them up into hourly/daily usage buckets, and reconciles Stripe invoices at cycle close.

## Ingestion Pipeline

1. **Edge Collector**: Validates API key scopes (\`ingest-only\` vs \`read-only\`) and rejects malformed payloads.
2. **Deduplication Window**: Uses \`idempotency_key\` over a 24-hour sliding window so retries never double-bill.
3. **Rollup Aggregator**: Compacts raw events into UTC daily aggregates and publishes alert threshold events.
4. **Billing Sync**: Converts metered overages + active seats into Stripe invoice line items.
`,
      updatedAt: nowIso
    },
    {
      id: 'beacon-checkout-mmd',
      path: 'docs/checkout-flow.mmd',
      name: 'checkout-flow.mmd',
      folder: 'docs',
      language: 'mermaid',
      isEntry: false,
      content: `sequenceDiagram
    participant Client as Customer API
    participant Ingest as Beacon Ingest
    participant Rollup as Usage Rollup
    participant Stripe as Stripe Billing

    Client->>Ingest: POST /v1/events (idempotency_key)
    Ingest-->>Client: 202 Accepted
    Ingest->>Rollup: Enqueue validated usage batch
    Rollup->>Rollup: Deduplicate & compute UTC rollup
    Rollup->>Stripe: Sync metered invoice items
    Stripe-->>Rollup: webhook invoice.finalized
`,
      updatedAt: nowIso
    },
    {
      id: 'beacon-plans-json',
      path: 'data/plan-tiers.json',
      name: 'plan-tiers.json',
      folder: 'data',
      language: 'json',
      isEntry: false,
      content: `{
  "currency": "USD",
  "billingInterval": "monthly",
  "tiers": [
    { "id": "starter", "name": "Starter", "includedEvents": 100000, "baseUsd": 49, "overagePer10kUsd": 4.5 },
    { "id": "growth", "name": "Growth", "includedEvents": 500000, "baseUsd": 249, "overagePer10kUsd": 3.2 },
    { "id": "enterprise", "name": "Enterprise", "includedEvents": 2500000, "baseUsd": 1190, "overagePer10kUsd": 1.9 }
  ]
}
`,
      updatedAt: nowIso
    },
    {
      id: 'beacon-usage-csv',
      path: 'data/usage-sample.csv',
      name: 'usage-sample.csv',
      folder: 'data',
      language: 'csv',
      isEntry: false,
      content: `org_id,plan,events_30d,seats,overage_usd
org_northwind,growth,640000,14,44.80
org_solstice,enterprise,3120000,32,117.80
org_veridian,starter,125000,6,13.50
org_meridian,growth,488000,11,0.00
`,
      updatedAt: nowIso
    }
  ]
}
