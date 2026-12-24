// Route #/ide: Code Studio — Beacon multi-pane engineering IDE powered by SidebarWorkbench, TreeView, PanelGroup, CodeEditor, MarkdownEditor, live sandbox preview, and FastAPI + Firestore persistence (playground-only).
import {
  CodeEditor,
  highlightCodeToHtml,
  normalizeCodeLanguage,
  type CodeEditorDiagnostic,
  type CodeLanguage
} from '@jeryfan/kumi/code-editor'
import type { LogEntry, LogLevel } from '@jeryfan/kumi/log-viewer'
import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
import { createPanelController, PanelGroup, type PanelNode } from '@jeryfan/kumi/panel-group'
import {
  TreeView,
  type TreeContextMenuItem,
  type TreeDropPosition,
  type TreeNodeData
} from '@jeryfan/kumi/tree-view'
import { FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import {
  SidebarWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  type WorkbenchRailItem
} from '@jeryfan/kumi/workbench'
import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  AlertCircle,
  Check,
  ChevronsDownUp,
  Cloud,
  Columns2,
  Copy,
  Eye,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitBranch,
  Globe,
  Layers,
  Loader2,
  PanelLeft,
  Pencil,
  PictureInPicture2,
  Play,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Undo2,
  Upload,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FormEvent,
  type ReactNode
} from 'react'
import { apiRequest } from '../apiClient.js'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { subscribeOwnedCollection } from '../firebase.js'
import { useStudioSettings } from '../studioSettings.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import { usePlaygroundWorkspace } from '../workspaceContext.js'
import { downloadWorkspaceResource, renderWorkspaceFileIcon } from '../workspaceFiles.js'
import { IdeConsoleDrawer, type IdeConsoleRunStatus } from './IdeConsoleDrawer.js'

type IdeRailSection = 'explorer' | 'search' | 'run'
type PreviewTargetMode = 'app' | 'active-html' | 'active-mmd' | 'active-csv'

interface CodeWorkspaceFile {
  readonly id: string
  readonly path: string
  readonly name: string
  readonly folder: string
  readonly language: string
  readonly content: string
  readonly isEntry: boolean
  readonly updatedAt: string
  readonly binaryResource?: ViewerResource
}

interface StoredCodeFileDoc {
  readonly id: string
  readonly ownerId?: string
  readonly path?: string
  readonly name?: string
  readonly folder?: string
  readonly language?: string
  readonly content?: string
  readonly isEntry?: boolean
  readonly updatedAt?: string
}

interface BootstrapCodeResponse {
  readonly bootstrapped: boolean
  readonly files: readonly StoredCodeFileDoc[]
}

interface BackendSearchHit {
  readonly fileId: string
  readonly path: string
  readonly line: number
  readonly col: number
  readonly matchLength: number
  readonly preview: string
}

interface BackendRunDiagnostic {
  readonly line?: number
  readonly col?: number
  readonly severity?: string
  readonly message?: string
}

interface BackendRunLog {
  readonly id?: string
  readonly timestamp?: string
  readonly level?: string
  readonly source?: string
  readonly message?: string
}

interface BackendCodeRunResponse {
  readonly command: string
  readonly language: string
  readonly filePath: string
  readonly status: 'passed' | 'failed'
  readonly exitCode: number
  readonly durationMs: number
  readonly logs: readonly BackendRunLog[]
  readonly diagnostics: readonly BackendRunDiagnostic[]
}

interface IdePaneParams {
  readonly kind: 'file' | 'preview' | 'extracted'
  readonly fileId?: string
  readonly extractedResource?: ViewerResource
}

interface IdePanelMap {
  editor: IdePaneParams
}

interface ExplorerNodeMeta {
  readonly kind: 'folder' | 'file'
  readonly folderPath: string
  readonly fileId?: string
}

interface PendingJumpTarget {
  readonly fileId: string
  readonly line: number
  readonly col: number
  readonly length: number
  readonly nonce: number
}

interface SandboxRunRequest {
  readonly token: string
  readonly fileId: string
  readonly filePath: string
  readonly srcDoc: string
}

const EXPLORER_TREE_LABELS = {
  treeLabel: 'Beacon workspace files',
  searchPlaceholder: 'Filter files…',
  createPlaceholder: 'filename.ts…'
} as const

const TEXT_EXTENSIONS = new Set([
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

const RUNNABLE_EXTENSIONS = new Set([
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

function createStarterBeaconCodeFiles(): readonly CodeWorkspaceFile[] {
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
  color-scheme: light dark;
  font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
}

body {
  margin: 0;
  padding: 2rem;
  background: #f8fafc;
  color: #0f172a;
}

.calc-shell {
  max-width: 640px;
  margin: 0 auto;
  display: grid;
  gap: 1.25rem;
}

.badge {
  display: inline-block;
  padding: 0.25rem 0.6rem;
  border-radius: 999px;
  background: #e0e7ff;
  color: #3730a3;
  font-size: 0.75rem;
  font-weight: 600;
}

.calc-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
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
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  font-size: 0.95rem;
}

.summary {
  padding: 0.85rem 1rem;
  border-radius: 8px;
  background: #f1f5f9;
  font-weight: 600;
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

function getFileExtension(nameOrPath: string): string {
  const base = nameOrPath.split('/').pop() ?? nameOrPath
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

function deriveFolderFromPath(path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, '')
  const slash = clean.lastIndexOf('/')
  return slash >= 0 ? clean.slice(0, slash) : ''
}

function deriveNameFromPath(path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, '')
  const slash = clean.lastIndexOf('/')
  return slash >= 0 ? clean.slice(slash + 1) : clean
}

function detectLanguageFromName(name: string, explicit?: string): string {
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

function resolveEditorLanguage(language: string, name: string): CodeLanguage {
  const ext = getFileExtension(name)
  if (ext === 'mmd' || ext === 'mermaid' || ext === 'csv') return 'plain'
  return normalizeCodeLanguage(language || ext || 'plain')
}

function normalizeStoredCodeFile(raw: StoredCodeFileDoc): CodeWorkspaceFile | null {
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

function createTemplateContent(fileName: string): string {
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

function validateJsonDiagnostics(content: string): readonly CodeEditorDiagnostic[] {
  if (!content.trim()) {
    return [
      { line: 1, column: 1, severity: 'warning', message: 'JSON file is empty.', source: 'JSON' }
    ]
  }
  try {
    JSON.parse(content)
    return []
  } catch (err) {
    // Why: Surface real JSON syntax error locations inside CodeEditor's diagnostics gutter.
    const message = err instanceof Error ? err.message : 'Invalid JSON syntax'
    let line = 1
    let column = 1
    const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message)
    if (lineColMatch) {
      line = Math.max(1, Number(lineColMatch[1]))
      column = Math.max(1, Number(lineColMatch[2]))
    } else {
      const posMatch = /position\s+(\d+)/i.exec(message)
      if (posMatch) {
        const pos = Math.min(content.length, Math.max(0, Number(posMatch[1])))
        const prefix = content.slice(0, pos)
        const lines = prefix.split('\n')
        line = lines.length
        column = (lines[lines.length - 1]?.length ?? 0) + 1
      }
    }
    return [{ line, column, severity: 'error', message, source: 'JSON' }]
  }
}

function formatWorkspaceCode(content: string, language: string, name: string): string {
  const ext = getFileExtension(name)
  if (language === 'json' || ext === 'json') {
    const parsed: unknown = JSON.parse(content)
    return `${JSON.stringify(parsed, null, 2)}\n`
  }
  const normalized = content
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()
  return normalized.length > 0 ? `${normalized}\n` : ''
}

function stripParamTypes(rawParams: string): string {
  if (!rawParams.trim()) return ''
  return rawParams
    .split(',')
    .map((chunk) => {
      const trimmed = chunk.trim()
      if (!trimmed) return ''
      const eqIdx = trimmed.indexOf('=')
      if (eqIdx >= 0) {
        const left = trimmed.slice(0, eqIdx).trim()
        const right = trimmed.slice(eqIdx + 1).trim()
        const namePart = left.split(':')[0]?.replace(/\?$/, '').trim() ?? left
        return `${namePart} = ${right}`
      }
      return trimmed.split(':')[0]?.replace(/\?$/, '').trim() ?? trimmed
    })
    .filter((p) => p.length > 0)
    .join(', ')
}

function removeInterfaceBlocks(source: string): string {
  const out: string[] = []
  let idx = 0
  const len = source.length
  const ifaceRe = /(?:^|\n)[ \t]*(?:export[ \t]+)?interface[ \t]+[A-Za-z_$][\w$]*(?:[^{]*)\{/g
  let match = ifaceRe.exec(source)
  while (match) {
    const start = match.index
    out.push(source.slice(idx, start))
    let braceDepth = 1
    let cursor = ifaceRe.lastIndex
    while (cursor < len && braceDepth > 0) {
      const ch = source[cursor]
      if (ch === '{') braceDepth += 1
      else if (ch === '}') braceDepth -= 1
      cursor += 1
    }
    idx = cursor
    ifaceRe.lastIndex = cursor
    match = ifaceRe.exec(source)
  }
  out.push(source.slice(idx))
  return out.join('')
}

function stripTypeScriptToJs(source: string): string {
  let code = source.replace(/\r\n/g, '\n')
  // Remove import statements (single and multi-line)
  code = code.replace(/^[ \t]*import[\s\S]*?from[ \t]+['"][^'"]+['"][ \t]*;?[ \t]*$/gm, '')
  code = code.replace(/^[ \t]*import[ \t]+['"][^'"]+['"][ \t]*;?[ \t]*$/gm, '')
  // Remove interface blocks and type aliases
  code = removeInterfaceBlocks(code)
  code = code.replace(/^[ \t]*(?:export[ \t]+)?type[ \t]+[A-Za-z_$][\w$]*[ \t]*=[^\n]+$/gm, '')
  // Strip export keywords
  code = code.replace(/^[ \t]*export[ \t]+default[ \t]+/gm, '')
  code = code.replace(
    /^[ \t]*export[ \t]+(?=(?:async[ \t]+)?(?:function|const|let|var|class)\b)/gm,
    ''
  )
  // Strip variable declaration type annotations before '='
  code = code.replace(
    /\b(const|let|var)[ \t]+([A-Za-z_$][\w$]*)[ \t]*:[ \t]*[^=\n]+(?=[ \t]*=)/g,
    '$1 $2'
  )
  // Strip function parameter types & return types
  code = code.replace(
    /\b(async[ \t]+)?function[ \t]+([A-Za-z_$][\w$]*)[ \t]*\(([^)]*)\)(?:[ \t]*:[ \t]*[^{]+)?[ \t]*\{/g,
    (_m, asyncPrefix: string | undefined, fnName: string, params: string) =>
      `${asyncPrefix ?? ''}function ${fnName}(${stripParamTypes(params)}) {`
  )
  // Strip arrow parameter types `(a: number, b: string) =>`
  code = code.replace(
    /\(([^()]*:[ \t]*[^()]+)\)(?:[ \t]*:[ \t]*[^=\n]+)?[ \t]*=>/g,
    (_m, params: string) => `(${stripParamTypes(params)}) =>`
  )
  // Strip `as const` and numeric underscores remain valid ES2021+ JS
  code = code.replace(/\s+as\s+const\b/g, '')
  return code
}

function escapeScriptClose(code: string): string {
  return code.replace(/<\/script>/gi, '<\\/script>')
}

function buildConsoleBridgeScript(token: string, channelSource: string): string {
  return `(function () {
  var TOKEN = ${JSON.stringify(token)};
  var SOURCE = ${JSON.stringify(channelSource)};
  function fmt(arg) {
    if (typeof arg === 'string') return arg;
    if (arg instanceof Error) return arg.stack || arg.message;
    try { return JSON.stringify(arg); } catch (_) { return String(arg); }
  }
  function emit(level, args) {
    try {
      window.parent.postMessage({
        source: SOURCE,
        token: TOKEN,
        level: level,
        message: Array.prototype.map.call(args, fmt).join(' ')
      }, '*');
    } catch (_) {}
  }
  ['log', 'info', 'warn', 'error'].forEach(function (method) {
    var orig = console[method];
    console[method] = function () {
      emit(method === 'log' ? 'info' : method, arguments);
      if (orig) orig.apply(console, arguments);
    };
  });
  window.addEventListener('error', function (ev) {
    emit('error', [ev.message + (ev.lineno ? ' (line ' + ev.lineno + ')' : '')]);
  });
  window.addEventListener('unhandledrejection', function (ev) {
    emit('error', ['Unhandled rejection:', ev.reason]);
  });
})();`
}

function buildLivePreviewSrcDoc(
  files: readonly CodeWorkspaceFile[],
  drafts: Readonly<Record<string, string>>,
  previewToken: string,
  overrideHtmlFile?: CodeWorkspaceFile
): string {
  const getLiveContent = (file: CodeWorkspaceFile): string => drafts[file.id] ?? file.content
  const byPath = new Map<string, CodeWorkspaceFile>()
  for (const f of files) {
    byPath.set(f.path, f)
  }

  const htmlFile =
    overrideHtmlFile ??
    byPath.get('index.html') ??
    files.find((f) => getFileExtension(f.name) === 'html')

  const rawHtml = htmlFile
    ? getLiveContent(htmlFile)
    : `<!doctype html><html><body style="font-family:system-ui;padding:24px;"><h3>No index.html found</h3><p>Create an <code>index.html</code> file to launch Live Preview.</p></body></html>`

  // Inline referenced stylesheets from the workspace
  let bundledHtml = rawHtml.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
    (fullMatch, href: string) => {
      const normalizedHref = href.replace(/^\.\//, '').replace(/^\/+/, '')
      const cssFile = byPath.get(normalizedHref)
      if (!cssFile) return fullMatch
      return `<style data-source="${normalizedHref}">\n${getLiveContent(cssFile)}\n</style>`
    }
  )

  // Gather JS/TS bundle (formatter first so pricing imports resolve cleanly)
  const formatterFile = byPath.get('src/formatter.ts')
  const pricingFile = byPath.get('src/pricing.ts')
  const scriptParts: string[] = []
  const includedIds = new Set<string>()
  if (formatterFile) {
    scriptParts.push(
      `// ${formatterFile.path}\n${stripTypeScriptToJs(getLiveContent(formatterFile))}`
    )
    includedIds.add(formatterFile.id)
  }
  if (pricingFile) {
    scriptParts.push(`// ${pricingFile.path}\n${stripTypeScriptToJs(getLiveContent(pricingFile))}`)
    includedIds.add(pricingFile.id)
  }

  // Inline any local script tags referencing workspace .ts/.js files
  bundledHtml = bundledHtml.replace(
    /<script\b[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi,
    (fullMatch, src: string) => {
      const normalizedSrc = src.replace(/^\.\//, '').replace(/^\/+/, '')
      const target = byPath.get(normalizedSrc)
      if (!target) return fullMatch
      if (!includedIds.has(target.id)) {
        scriptParts.push(`// ${target.path}\n${stripTypeScriptToJs(getLiveContent(target))}`)
        includedIds.add(target.id)
      }
      return ''
    }
  )

  const calculatorGlue = `
(function wireBeaconCalculator() {
  var eventsEl = document.getElementById('events-input');
  var seatsEl = document.getElementById('seats-input');
  var summaryEl = document.getElementById('summary-output');
  if (!eventsEl || !seatsEl || !summaryEl || typeof renderSummaryText !== 'function') return;
  function renderEstimate(shouldLog) {
    var events = Number(eventsEl.value || 0);
    var seats = Number(seatsEl.value || 1);
    try {
      var text = renderSummaryText(events, seats);
      var quote = typeof estimateMonthlyInvoice === 'function' ? estimateMonthlyInvoice(events, seats) : null;
      summaryEl.textContent = text;
      if (quote) {
        var meta = document.createElement('div');
        meta.style.cssText = 'margin-top:6px;font-size:12px;font-weight:500;opacity:0.75;';
        meta.textContent = 'Base $' + quote.baseUsd + ' + Seats $' + quote.seatUsd + ' + Overage $' + quote.overageUsd + ' = $' + quote.totalUsd + '/mo';
        summaryEl.appendChild(meta);
      }
      if (shouldLog) {
        console.log('[Preview]', text);
      }
    } catch (err) {
      summaryEl.textContent = 'Error: ' + (err && err.message ? err.message : String(err));
      console.error(err);
    }
  }
  eventsEl.addEventListener('input', function () { renderEstimate(true); });
  seatsEl.addEventListener('input', function () { renderEstimate(true); });
  renderEstimate(true);
})();`

  const consoleBridge = `<script>${escapeScriptClose(buildConsoleBridgeScript(previewToken, 'beacon-preview-console'))}</script>`
  const appScript =
    scriptParts.length > 0
      ? `<script>\n${escapeScriptClose(scriptParts.join('\n\n'))}\n${escapeScriptClose(calculatorGlue)}\n</script>`
      : ''

  if (/<head\b[^>]*>/i.test(bundledHtml)) {
    bundledHtml = bundledHtml.replace(/<head\b[^>]*>/i, (match) => `${match}\n${consoleBridge}`)
  } else {
    bundledHtml = `${consoleBridge}\n${bundledHtml}`
  }

  if (appScript) {
    if (/<\/body>/i.test(bundledHtml)) {
      bundledHtml = bundledHtml.replace(/<\/body>/i, () => `${appScript}\n</body>`)
    } else {
      bundledHtml = `${bundledHtml}\n${appScript}`
    }
  }

  return bundledHtml
}

function buildTsSandboxRunnerSrcDoc(
  file: CodeWorkspaceFile,
  liveContent: string,
  allFiles: readonly CodeWorkspaceFile[],
  drafts: Readonly<Record<string, string>>,
  token: string
): string {
  const deps: string[] = []
  const byPath = new Map(allFiles.map((f) => [f.path, f]))
  if (file.path === 'src/pricing.ts') {
    const formatter = byPath.get('src/formatter.ts')
    if (formatter) {
      deps.push(stripTypeScriptToJs(drafts[formatter.id] ?? formatter.content))
    }
  }
  const strippedTarget = stripTypeScriptToJs(liveContent)
  const combinedCode = [...deps, strippedTarget].join('\n\n')

  const runnerScript = `(function () {
  var TOKEN = ${JSON.stringify(token)};
  var t0 = performance.now();
  var captured = [];
  function fmt(arg) {
    if (typeof arg === 'string') return arg;
    if (arg instanceof Error) return arg.stack || arg.message;
    try { return JSON.stringify(arg, null, 2); } catch (_) { return String(arg); }
  }
  ['log', 'info', 'warn', 'error'].forEach(function (method) {
    console[method] = function () {
      captured.push({
        level: method === 'log' ? 'info' : method,
        source: method === 'error' ? 'stderr' : 'stdout',
        message: Array.prototype.map.call(arguments, fmt).join(' ')
      });
    };
  });
  try {
${combinedCode}
    if (captured.length === 0) {
      if (typeof renderSummaryText === 'function' && typeof estimateMonthlyInvoice === 'function') {
        var breakdown = estimateMonthlyInvoice(420000, 12);
        console.log(renderSummaryText(420000, 12));
        console.log(JSON.stringify(breakdown, null, 2));
      } else if (typeof formatUsd === 'function' && typeof formatCompactNumber === 'function') {
        console.log('formatUsd(1248.5) =>', formatUsd(1248.5));
        console.log('formatCompactNumber(420000) =>', formatCompactNumber(420000));
      } else if (typeof main === 'function') {
        var res = main();
        if (res !== undefined) console.log(res);
      } else {
        console.info('Module evaluated cleanly (no console output emitted).');
      }
    }
    var elapsed = Math.max(1, Math.round(performance.now() - t0));
    window.parent.postMessage({
      source: 'beacon-code-runner',
      token: TOKEN,
      ok: true,
      exitCode: 0,
      durationMs: elapsed,
      logs: captured
    }, '*');
  } catch (err) {
    var elapsedErr = Math.max(1, Math.round(performance.now() - t0));
    var errMsg = err && err.message ? err.message : String(err);
    captured.push({ level: 'error', source: 'stderr', message: errMsg });
    window.parent.postMessage({
      source: 'beacon-code-runner',
      token: TOKEN,
      ok: false,
      exitCode: 1,
      durationMs: elapsedErr,
      error: errMsg,
      logs: captured
    }, '*');
  }
})();`

  return `<!doctype html><html><body><script>${escapeScriptClose(runnerScript)}</script></body></html>`
}

function searchFilesLocally(
  files: readonly CodeWorkspaceFile[],
  drafts: Readonly<Record<string, string>>,
  query: string,
  useRegex: boolean,
  caseSensitive: boolean
): { readonly hits: readonly BackendSearchHit[]; readonly error: string | null } {
  if (!query) return { hits: [], error: null }
  let regex: RegExp
  try {
    const flags = caseSensitive ? 'g' : 'gi'
    const pattern = useRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    regex = new RegExp(pattern, flags)
  } catch (err) {
    // Why: Surface invalid regular expression feedback cleanly in the Search rail.
    return {
      hits: [],
      error: err instanceof Error ? err.message : 'Invalid regular expression'
    }
  }

  const hits: BackendSearchHit[] = []
  const sorted = files.toSorted((a, b) => a.path.localeCompare(b.path))
  for (const file of sorted) {
    if (file.binaryResource) continue
    const content = drafts[file.id] ?? file.content
    const lines = content.split('\n')
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? ''
      regex.lastIndex = 0
      let match = regex.exec(line)
      while (match) {
        const matchLen = Math.max(1, match[0].length)
        hits.push({
          fileId: file.id,
          path: file.path,
          line: i + 1,
          col: match.index + 1,
          matchLength: matchLen,
          preview: line.trim().slice(0, 180)
        })
        if (hits.length >= 200) return { hits, error: null }
        if (match[0].length === 0) {
          regex.lastIndex += 1
        }
        match = regex.exec(line)
      }
    }
  }
  return { hits, error: null }
}

function buildExplorerTree(
  files: readonly CodeWorkspaceFile[],
  emptyFolders: readonly string[],
  dirtyIds: ReadonlySet<string>
): readonly TreeNodeData<ExplorerNodeMeta>[] {
  interface MutableDir {
    readonly path: string
    readonly name: string
    readonly dirs: Map<string, MutableDir>
    readonly files: CodeWorkspaceFile[]
  }

  const rootDir: MutableDir = { path: '', name: '', dirs: new Map(), files: [] }

  const ensureDir = (folderPath: string): MutableDir => {
    const clean = folderPath.replace(/^\/+|\/+$/g, '')
    if (!clean) return rootDir
    const parts = clean.split('/').filter(Boolean)
    let current = rootDir
    let acc = ''
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part
      let next = current.dirs.get(part)
      if (!next) {
        next = { path: acc, name: part, dirs: new Map(), files: [] }
        current.dirs.set(part, next)
      }
      current = next
    }
    return current
  }

  for (const folder of emptyFolders) {
    ensureDir(folder)
  }
  for (const file of files) {
    const dir = ensureDir(file.folder)
    dir.files.push(file)
  }

  const countFiles = (dir: MutableDir): number => {
    let total = dir.files.length
    for (const child of dir.dirs.values()) {
      total += countFiles(child)
    }
    return total
  }

  const toNodes = (dir: MutableDir): readonly TreeNodeData<ExplorerNodeMeta>[] => {
    const folderNodes: TreeNodeData<ExplorerNodeMeta>[] = [...dir.dirs.values()]
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((sub) => {
        const subChildren = toNodes(sub)
        return {
          id: `dir:${sub.path}`,
          label: sub.name,
          icon: <Folder size={13} className="text-kumi-fg-muted" />,
          expandedIcon: <FolderOpen size={13} className="text-kumi-ring" />,
          badge: String(countFiles(sub)),
          children: subChildren,
          data: { kind: 'folder', folderPath: sub.path }
        }
      })

    const fileNodes: TreeNodeData<ExplorerNodeMeta>[] = dir.files
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((file) => {
        const ext = getFileExtension(file.name)
        const isDirty = dirtyIds.has(file.id)
        return {
          id: file.id,
          label: file.name,
          icon: renderWorkspaceFileIcon(ext, false, 13),
          badge: isDirty ? (
            <span
              title="Unsaved changes"
              aria-label="Unsaved changes"
              className="inline-block h-2 w-2 rounded-full bg-kumi-ring"
            />
          ) : undefined,
          data: { kind: 'file', folderPath: file.folder, fileId: file.id }
        }
      })

    return [...folderNodes, ...fileNodes]
  }

  return toNodes(rootDir)
}

function collectFolderNodeIds(nodes: readonly TreeNodeData<ExplorerNodeMeta>[]): readonly string[] {
  const ids: string[] = []
  const visit = (list: readonly TreeNodeData<ExplorerNodeMeta>[]) => {
    for (const node of list) {
      if (node.data?.kind === 'folder') {
        ids.push(node.id)
      }
      if (node.children) visit(node.children)
    }
  }
  visit(nodes)
  return ids
}

function createInitialIdeRoot(): PanelNode {
  return {
    type: 'branch',
    id: 'ide-root',
    orientation: 'horizontal',
    sizes: [56, 44],
    children: [
      {
        type: 'leaf',
        id: 'ide-leaf-left',
        items: [
          {
            id: 'ide-pane:beacon-pricing-ts',
            type: 'editor',
            title: 'pricing.ts',
            icon: renderWorkspaceFileIcon('ts', false, 13),
            closable: true,
            params: { kind: 'file', fileId: 'beacon-pricing-ts' } satisfies IdePaneParams
          },
          {
            id: 'ide-pane:beacon-index-html',
            type: 'editor',
            title: 'index.html',
            icon: renderWorkspaceFileIcon('html', false, 13),
            closable: true,
            params: { kind: 'file', fileId: 'beacon-index-html' } satisfies IdePaneParams
          },
          {
            id: 'ide-pane:beacon-forecast-py',
            type: 'editor',
            title: 'revenue_forecast.py',
            icon: renderWorkspaceFileIcon('py', false, 13),
            closable: true,
            params: { kind: 'file', fileId: 'beacon-forecast-py' } satisfies IdePaneParams
          }
        ],
        activeItemId: 'ide-pane:beacon-pricing-ts'
      },
      {
        type: 'leaf',
        id: 'ide-leaf-right',
        items: [
          {
            id: 'ide-pane:live-preview',
            type: 'editor',
            title: 'Live Preview',
            icon: <Globe size={13} className="text-kumi-ring" />,
            closable: true,
            params: { kind: 'preview' } satisfies IdePaneParams
          },
          {
            id: 'ide-pane:beacon-arch-md',
            type: 'editor',
            title: 'architecture.md',
            icon: renderWorkspaceFileIcon('md', false, 13),
            closable: true,
            params: { kind: 'file', fileId: 'beacon-arch-md' } satisfies IdePaneParams
          }
        ],
        activeItemId: 'ide-pane:live-preview'
      }
    ]
  }
}

function findFirstLeafId(node: PanelNode | null): string | null {
  if (!node) return null
  if (node.type === 'leaf') return node.id
  for (const child of node.children) {
    const found = findFirstLeafId(child)
    if (found) return found
  }
  return null
}

function findPaneByPredicate(
  node: PanelNode | null,
  predicate: (params: Partial<IdePaneParams>) => boolean
): { readonly panelId: string; readonly itemId: string } | null {
  if (!node) return null
  if (node.type === 'leaf') {
    for (const item of node.items) {
      // Why: PanelItem.params is untyped in tree snapshots.
      const params = item.params as Partial<IdePaneParams> | undefined
      if (params && predicate(params)) {
        return { panelId: node.id, itemId: item.id }
      }
    }
    return null
  }
  for (const child of node.children) {
    const match = findPaneByPredicate(child, predicate)
    if (match) return match
  }
  return null
}

function collectItemIdsByFileId(node: PanelNode | null, fileId: string): readonly string[] {
  const result: string[] = []
  const visit = (n: PanelNode | null) => {
    if (!n) return
    if (n.type === 'leaf') {
      for (const item of n.items) {
        // Why: PanelItem.params is untyped in tree snapshots.
        const params = item.params as Partial<IdePaneParams> | undefined
        if (params?.kind === 'file' && params.fileId === fileId) {
          result.push(item.id)
        }
      }
      return
    }
    for (const child of n.children) visit(child)
  }
  visit(node)
  return result
}

function toLogLevel(raw?: string): LogLevel {
  switch (raw) {
    case 'debug':
    case 'info':
    case 'warn':
    case 'error':
    case 'success':
      return raw
    case 'warning':
      return 'warn'
    default:
      return 'info'
  }
}

function toDiagnosticSeverity(raw?: string): 'error' | 'warning' | 'info' {
  if (raw === 'warning' || raw === 'info') return raw
  return 'error'
}

export function IdeStudioApp(): ReactNode {
  const { user } = useWorkspaceAuth()
  const { settings } = useStudioSettings()
  const { onPopoutResource } = usePlaygroundWorkspace()
  const routeSearch = useSearch({ from: '/ide' })
  const navigate = useNavigate({ from: '/ide' })

  const [railSection, setRailSection] = useState<IdeRailSection>(() =>
    routeSearch.section === 'search' ? 'search' : 'explorer'
  )
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [autoSave, setAutoSave] = useState(false)
  const [syncState, setSyncState] = useState<'local' | 'saving' | 'synced' | 'error'>('local')

  // Workspace code files + unsaved drafts + empty user folders
  const [files, setFiles] = useState<readonly CodeWorkspaceFile[]>(createStarterBeaconCodeFiles)
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({})
  const [emptyFolders, setEmptyFolders] = useState<readonly string[]>([])
  const [expandedFolderIds, setExpandedFolderIds] = useState<readonly string[]>(() => [
    'dir:src',
    'dir:styles',
    'dir:scripts',
    'dir:docs',
    'dir:data'
  ])

  // Header quick-create bar state (new file / new folder)
  const [quickCreateMode, setQuickCreateMode] = useState<'file' | 'folder' | null>(null)
  const [quickCreateValue, setQuickCreateValue] = useState('')
  const treeCreateModeRef = useRef<'file' | 'folder'>('file')
  const fileUploadInputRef = useRef<HTMLInputElement | null>(null)

  // Search rail state
  const [searchQuery, setSearchQuery] = useState('')
  const [searchRegex, setSearchRegex] = useState(false)
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false)
  const [searchHits, setSearchHits] = useState<readonly BackendSearchHit[]>([])
  const [searchError, setSearchError] = useState<string | null>(null)
  const [searchBusy, setSearchBusy] = useState(false)
  const [pendingJump, setPendingJump] = useState<PendingJumpTarget | null>(null)

  // Console + runner + diagnostics state
  const [consoleEntries, setConsoleEntries] = useState<readonly LogEntry[]>([])
  const [isRunning, setIsRunning] = useState(false)
  const [lastRunStatus, setLastRunStatus] = useState<IdeConsoleRunStatus>('idle')
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null)
  const [runDiagnosticsByFile, setRunDiagnosticsByFile] = useState<
    Readonly<Record<string, readonly CodeEditorDiagnostic[]>>
  >({})
  const [sandboxRun, setSandboxRun] = useState<SandboxRunRequest | null>(null)
  const runAbortRef = useRef<AbortController | null>(null)
  const sandboxTimeoutRef = useRef<number | null>(null)
  const logSeqRef = useRef(1)

  // Live Preview state
  const [previewTarget, setPreviewTarget] = useState<PreviewTargetMode>('app')
  const [previewNonce, setPreviewNonce] = useState(1)
  const previewTokenRef = useRef(`preview-${Math.random().toString(36).slice(2)}`)
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null)

  const paneCounterRef = useRef(1)
  const bootstrapDoneRef = useRef(false)
  const draftsRef = useRef(drafts)
  draftsRef.current = drafts
  const filesRef = useRef(files)
  filesRef.current = files
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const [controller, setController] = useState(() =>
    createPanelController<IdePanelMap>({
      initialRoot: createInitialIdeRoot(),
      initialActivePanelId: 'ide-leaf-left'
    })
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )

  const filesById = useMemo(() => {
    const map = new Map<string, CodeWorkspaceFile>()
    for (const file of files) {
      map.set(file.id, file)
    }
    return map
  }, [files])

  const dirtyIds = useMemo(() => {
    const set = new Set<string>()
    for (const file of files) {
      const draft = drafts[file.id]
      if (draft !== undefined && draft !== file.content) {
        set.add(file.id)
      }
    }
    return set
  }, [drafts, files])

  const activePaneInfo = useMemo<{
    readonly fileId: string | null
    readonly isPreview: boolean
  }>(() => {
    const activePanelId = snapshot.activePanelId
    if (!activePanelId) return { fileId: null, isPreview: false }
    const findActive = (
      node: PanelNode | null
    ): { readonly fileId: string | null; readonly isPreview: boolean } | null => {
      if (!node) return null
      if (node.type === 'leaf') {
        if (node.id !== activePanelId) return null
        const activeItem = node.items.find((it) => it.id === node.activeItemId) ?? node.items[0]
        // Why: PanelItem.params is untyped in PanelGroup snapshots.
        const params = activeItem?.params as Partial<IdePaneParams> | undefined
        return {
          fileId: params?.kind === 'file' ? (params.fileId ?? null) : null,
          isPreview: params?.kind === 'preview'
        }
      }
      for (const child of node.children) {
        const res = findActive(child)
        if (res) return res
      }
      return null
    }
    return findActive(snapshot.root) ?? { fileId: null, isPreview: false }
  }, [snapshot])

  const activeFileId = activePaneInfo.fileId
  const activeFile = activeFileId ? (filesById.get(activeFileId) ?? null) : null

  const isPreviewOpen = useMemo(
    () => Boolean(findPaneByPredicate(snapshot.root, (p) => p.kind === 'preview')),
    [snapshot.root]
  )

  const appendConsoleLogs = useCallback((items: readonly Omit<LogEntry, 'id'>[]) => {
    if (items.length === 0) return
    setConsoleEntries((prev) => {
      const next: LogEntry[] = [...prev]
      for (const item of items) {
        const id = `ide-log-${logSeqRef.current}`
        logSeqRef.current += 1
        next.push({ ...item, id })
      }
      return next.slice(-500)
    })
  }, [])

  // Signed-in bootstrap via POST /api/code/bootstrap + Firestore live subscription merging ALL owned docs
  useEffect(() => {
    if (!user) {
      bootstrapDoneRef.current = false
      setSyncState('local')
      return
    }

    let cancelled = false
    bootstrapDoneRef.current = false

    const applyRemoteDocs = (docs: readonly StoredCodeFileDoc[]) => {
      const normalized: CodeWorkspaceFile[] = []
      for (const doc of docs) {
        const item = normalizeStoredCodeFile(doc)
        if (item) normalized.push(item)
      }
      normalized.sort((a, b) => a.path.localeCompare(b.path))
      setFiles((prev) => {
        const localBinaries = prev.filter((f) => Boolean(f.binaryResource))
        return [...normalized, ...localBinaries]
      })
      setDrafts((prev) => {
        const next: Record<string, string> = {}
        const byId = new Map(normalized.map((f) => [f.id, f]))
        for (const [fid, val] of Object.entries(prev)) {
          const remote = byId.get(fid)
          if (remote && remote.content !== val) {
            next[fid] = val
          }
        }
        return next
      })
      setExpandedFolderIds((prev) => {
        const merged = new Set(prev)
        for (const f of normalized) {
          if (f.folder) {
            const parts = f.folder.split('/')
            let acc = ''
            for (const part of parts) {
              acc = acc ? `${acc}/${part}` : part
              merged.add(`dir:${acc}`)
            }
          }
        }
        return [...merged]
      })
    }

    void apiRequest<BootstrapCodeResponse>('/api/code/bootstrap', {
      method: 'POST',
      requireAuth: true
    })
      .then((res) => {
        if (cancelled) return
        bootstrapDoneRef.current = true
        if (Array.isArray(res.files)) {
          applyRemoteDocs(res.files)
        }
        setSyncState('synced')
      })
      .catch((err) => {
        // Why: Report bootstrap failures visibly in the console while keeping the local starter workspace usable.
        if (cancelled) return
        bootstrapDoneRef.current = true
        setSyncState('error')
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'warn',
            source: 'sync',
            message: `Workspace bootstrap failed: ${err instanceof Error ? err.message : String(err)}`
          }
        ])
      })

    const unsub = subscribeOwnedCollection<StoredCodeFileDoc>(
      'code_files',
      user.uid,
      (docs) => {
        if (cancelled) return
        if (docs.length === 0 && !bootstrapDoneRef.current) return
        applyRemoteDocs(docs)
        setSyncState('synced')
      },
      (err) => {
        if (cancelled) return
        setSyncState('error')
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'warn',
            source: 'sync',
            message: `Realtime sync interrupted: ${err.message}`
          }
        ])
      }
    )

    return () => {
      cancelled = true
      unsub()
    }
  }, [appendConsoleLogs, user])

  // Single FastAPI write path: PUT /api/code/files/{fileId}
  const persistCodeFile = useCallback(
    async (file: CodeWorkspaceFile): Promise<boolean> => {
      if (!user || file.binaryResource) return true
      setSyncState('saving')
      try {
        await apiRequest(`/api/code/files/${encodeURIComponent(file.id)}`, {
          method: 'PUT',
          requireAuth: true,
          body: {
            id: file.id,
            path: file.path,
            name: file.name,
            folder: file.folder,
            language: file.language,
            content: file.content,
            isEntry: file.isEntry
          }
        })
        setSyncState('synced')
        return true
      } catch (err) {
        // Why: Surface backend persistence failure explicitly instead of reporting false success.
        setSyncState('error')
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'error',
            source: 'sync',
            message: `Failed to save ${file.path}: ${err instanceof Error ? err.message : String(err)}`
          }
        ])
        return false
      }
    },
    [appendConsoleLogs, user]
  )

  const deletePersistedCodeFile = useCallback(
    async (fileId: string, filePath: string): Promise<void> => {
      if (!user) return
      setSyncState('saving')
      try {
        await apiRequest(`/api/code/files/${encodeURIComponent(fileId)}`, {
          method: 'DELETE',
          requireAuth: true
        })
        setSyncState('synced')
      } catch (err) {
        // Why: Surface backend delete errors explicitly in the output console.
        setSyncState('error')
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'error',
            source: 'sync',
            message: `Failed to delete ${filePath}: ${err instanceof Error ? err.message : String(err)}`
          }
        ])
      }
    },
    [appendConsoleLogs, user]
  )

  const handleSaveFile = useCallback(
    async (fileId: string, explicitContent?: string) => {
      const existing = filesRef.current.find((f) => f.id === fileId)
      if (!existing || existing.binaryResource) return
      const nextContent = explicitContent ?? draftsRef.current[fileId] ?? existing.content
      const updated: CodeWorkspaceFile = {
        ...existing,
        content: nextContent,
        updatedAt: new Date().toISOString()
      }
      setFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)))
      setDrafts((prev) => {
        if (!(fileId in prev)) return prev
        const copy = { ...prev }
        delete copy[fileId]
        return copy
      })
      await persistCodeFile(updated)
    },
    [persistCodeFile]
  )

  const handleDraftChange = useCallback((fileId: string, nextContent: string) => {
    setDrafts((prev) => {
      const saved = filesRef.current.find((f) => f.id === fileId)?.content
      if (saved === nextContent) {
        if (!(fileId in prev)) return prev
        const copy = { ...prev }
        delete copy[fileId]
        return copy
      }
      return { ...prev, [fileId]: nextContent }
    })
  }, [])

  // Optional debounced auto-save when toggled on
  useEffect(() => {
    if (!autoSave || dirtyIds.size === 0) return
    const timer = window.setTimeout(() => {
      for (const fileId of dirtyIds) {
        void handleSaveFile(fileId)
      }
    }, 850)
    return () => window.clearTimeout(timer)
  }, [autoSave, dirtyIds, drafts, handleSaveFile])

  // Open a workspace file in PanelGroup
  const openFileInIde = useCallback(
    (fileId: string, splitSide = false, targetFile?: CodeWorkspaceFile) => {
      const file = targetFile ?? filesRef.current.find((f) => f.id === fileId)
      if (!file) return

      const existing = findPaneByPredicate(
        controller.getSnapshot().root,
        (p) => p.kind === 'file' && p.fileId === fileId
      )
      if (existing && !splitSide) {
        controller.activateItem(existing.panelId, existing.itemId)
        return
      }

      const snap = controller.getSnapshot()
      const targetPanelId = snap.activePanelId ?? findFirstLeafId(snap.root)
      const nextId = `ide-pane:${fileId}:${paneCounterRef.current}`
      paneCounterRef.current += 1
      const itemSpec = {
        id: nextId,
        type: 'editor' as const,
        title: file.name,
        icon: renderWorkspaceFileIcon(getFileExtension(file.name), false, 13),
        closable: true,
        params: { kind: 'file', fileId: file.id } satisfies IdePaneParams
      }

      if (!targetPanelId) {
        controller.open(itemSpec)
      } else if (splitSide) {
        controller.split(targetPanelId, 'right', itemSpec)
      } else {
        controller.focusPanel(targetPanelId)
        controller.open(itemSpec)
      }
    },
    [controller]
  )

  const openOrToggleLivePreview = useCallback(
    (mode?: PreviewTargetMode, forceOpen = false) => {
      if (mode) setPreviewTarget(mode)
      const existing = findPaneByPredicate(
        controller.getSnapshot().root,
        (p) => p.kind === 'preview'
      )
      if (existing) {
        if (!forceOpen && !mode) {
          controller.closeItem(existing.itemId)
        } else {
          controller.activateItem(existing.panelId, existing.itemId)
        }
        return
      }
      const snap = controller.getSnapshot()
      const targetPanelId = snap.activePanelId ?? findFirstLeafId(snap.root)
      const itemSpec = {
        id: `ide-pane:live-preview:${paneCounterRef.current}`,
        type: 'editor' as const,
        title: 'Live Preview',
        icon: <Globe size={13} className="text-kumi-ring" />,
        closable: true,
        params: { kind: 'preview' } satisfies IdePaneParams
      }
      paneCounterRef.current += 1
      if (targetPanelId) {
        controller.split(targetPanelId, 'right', itemSpec)
      } else {
        controller.open(itemSpec)
      }
    },
    [controller]
  )

  const openExtractedResource = useCallback(
    (resource: ViewerResource) => {
      const snap = controller.getSnapshot()
      const targetPanelId = snap.activePanelId ?? findFirstLeafId(snap.root)
      const nextId = `ide-extracted:${paneCounterRef.current}`
      paneCounterRef.current += 1
      const itemSpec = {
        id: nextId,
        type: 'editor' as const,
        title: resource.name,
        icon: renderWorkspaceFileIcon(resource.extension, false, 13),
        closable: true,
        params: {
          kind: 'extracted',
          fileId: resource.id ?? resource.name,
          extractedResource: resource
        } satisfies IdePaneParams
      }
      if (targetPanelId) {
        controller.split(targetPanelId, 'right', itemSpec)
      } else {
        controller.open(itemSpec)
      }
    },
    [controller]
  )

  // Refresh open tab title after file rename while preserving panel position
  const refreshOpenPaneTitle = useCallback(
    (file: CodeWorkspaceFile) => {
      const existing = findPaneByPredicate(
        controller.getSnapshot().root,
        (p) => p.kind === 'file' && p.fileId === file.id
      )
      if (!existing) return
      const nextId = `ide-pane:${file.id}:${paneCounterRef.current}`
      paneCounterRef.current += 1
      controller.focusPanel(existing.panelId)
      controller.open({
        id: nextId,
        type: 'editor',
        title: file.name,
        icon: renderWorkspaceFileIcon(getFileExtension(file.name), false, 13),
        closable: true,
        params: { kind: 'file', fileId: file.id } satisfies IdePaneParams
      })
      controller.closeItem(existing.itemId)
    },
    [controller]
  )

  // Create new file or folder
  const createFileAtPath = useCallback(
    (rawPath: string) => {
      const cleanPath = rawPath.trim().replace(/^\/+|\/+$/g, '')
      if (!cleanPath) return
      const existingByPath = filesRef.current.find((f) => f.path === cleanPath)
      if (existingByPath) {
        openFileInIde(existingByPath.id, false, existingByPath)
        return
      }
      const name = deriveNameFromPath(cleanPath)
      const folder = deriveFolderFromPath(cleanPath)
      const created: CodeWorkspaceFile = {
        id: `code-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        path: cleanPath,
        name,
        folder,
        language: detectLanguageFromName(name),
        content: createTemplateContent(name),
        isEntry: false,
        updatedAt: new Date().toISOString()
      }
      setFiles((prev) => [...prev, created].toSorted((a, b) => a.path.localeCompare(b.path)))
      if (folder) {
        setEmptyFolders((prev) => prev.filter((f) => f !== folder))
        setExpandedFolderIds((prev) => {
          const next = new Set(prev)
          const parts = folder.split('/')
          let acc = ''
          for (const part of parts) {
            acc = acc ? `${acc}/${part}` : part
            next.add(`dir:${acc}`)
          }
          return [...next]
        })
      }
      openFileInIde(created.id, false, created)
      void persistCodeFile(created)
    },
    [openFileInIde, persistCodeFile]
  )

  const createFolderAtPath = useCallback((rawFolder: string) => {
    const clean = rawFolder.trim().replace(/^\/+|\/+$/g, '')
    if (!clean) return
    setEmptyFolders((prev) => (prev.includes(clean) ? prev : [...prev, clean]))
    setExpandedFolderIds((prev) => {
      const next = new Set(prev)
      const parts = clean.split('/')
      let acc = ''
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part
        next.add(`dir:${acc}`)
      }
      return [...next]
    })
  }, [])

  const handleDuplicateFile = useCallback(
    (fileId: string) => {
      const source = filesRef.current.find((f) => f.id === fileId)
      if (!source || source.binaryResource) return
      const dot = source.name.lastIndexOf('.')
      const stem = dot > 0 ? source.name.slice(0, dot) : source.name
      const ext = dot > 0 ? source.name.slice(dot) : ''
      let candidateName = `${stem}-copy${ext}`
      let suffix = 2
      const existingPaths = new Set(filesRef.current.map((f) => f.path))
      while (
        existingPaths.has(source.folder ? `${source.folder}/${candidateName}` : candidateName)
      ) {
        candidateName = `${stem}-copy-${suffix}${ext}`
        suffix += 1
      }
      const nextPath = source.folder ? `${source.folder}/${candidateName}` : candidateName
      const created: CodeWorkspaceFile = {
        id: `code-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        path: nextPath,
        name: candidateName,
        folder: source.folder,
        language: source.language,
        content: draftsRef.current[source.id] ?? source.content,
        isEntry: false,
        updatedAt: new Date().toISOString()
      }
      setFiles((prev) => [...prev, created].toSorted((a, b) => a.path.localeCompare(b.path)))
      openFileInIde(created.id, false, created)
      void persistCodeFile(created)
    },
    [openFileInIde, persistCodeFile]
  )

  const handleDeleteFile = useCallback(
    (fileId: string) => {
      const target = filesRef.current.find((f) => f.id === fileId)
      if (!target) return
      const openItemIds = collectItemIdsByFileId(controller.getSnapshot().root, fileId)
      for (const itemId of openItemIds) {
        controller.closeItem(itemId)
      }
      setFiles((prev) => prev.filter((f) => f.id !== fileId))
      setDrafts((prev) => {
        if (!(fileId in prev)) return prev
        const copy = { ...prev }
        delete copy[fileId]
        return copy
      })
      setRunDiagnosticsByFile((prev) => {
        if (!(fileId in prev)) return prev
        const copy = { ...prev }
        delete copy[fileId]
        return copy
      })
      if (!target.binaryResource) {
        void deletePersistedCodeFile(fileId, target.path)
      }
    },
    [controller, deletePersistedCodeFile]
  )

  const handleDeleteFolder = useCallback(
    (folderPath: string) => {
      const prefix = `${folderPath}/`
      const victims = filesRef.current.filter(
        (f) => f.folder === folderPath || f.folder.startsWith(prefix)
      )
      for (const victim of victims) {
        const openItemIds = collectItemIdsByFileId(controller.getSnapshot().root, victim.id)
        for (const itemId of openItemIds) {
          controller.closeItem(itemId)
        }
        if (!victim.binaryResource) {
          void deletePersistedCodeFile(victim.id, victim.path)
        }
      }
      setFiles((prev) =>
        prev.filter((f) => f.folder !== folderPath && !f.folder.startsWith(prefix))
      )
      setEmptyFolders((prev) =>
        prev.filter((folder) => folder !== folderPath && !folder.startsWith(prefix))
      )
    },
    [controller, deletePersistedCodeFile]
  )

  // Real TreeView rename (files & folders)
  const handleTreeRename = useCallback(
    (node: TreeNodeData<ExplorerNodeMeta>, rawNextLabel: string) => {
      const nextLabel = rawNextLabel.trim().replace(/^\/+|\/+$/g, '')
      if (!nextLabel || nextLabel.includes('/')) return

      if (node.data?.kind === 'file' && node.data.fileId) {
        const existing = filesRef.current.find((f) => f.id === node.data?.fileId)
        if (!existing || existing.name === nextLabel) return
        const nextPath = existing.folder ? `${existing.folder}/${nextLabel}` : nextLabel
        const updated: CodeWorkspaceFile = {
          ...existing,
          name: nextLabel,
          path: nextPath,
          language: detectLanguageFromName(nextLabel),
          content: draftsRef.current[existing.id] ?? existing.content,
          updatedAt: new Date().toISOString()
        }
        setFiles((prev) =>
          prev
            .map((f) => (f.id === existing.id ? updated : f))
            .toSorted((a, b) => a.path.localeCompare(b.path))
        )
        refreshOpenPaneTitle(updated)
        void persistCodeFile(updated)
        return
      }

      if (node.data?.kind === 'folder') {
        const oldFolder = node.data.folderPath
        const parent = deriveFolderFromPath(oldFolder)
        const newFolder = parent ? `${parent}/${nextLabel}` : nextLabel
        if (newFolder === oldFolder) return
        const oldPrefix = `${oldFolder}/`
        const changedFiles: CodeWorkspaceFile[] = []
        setFiles((prev) =>
          prev
            .map((file) => {
              if (file.folder === oldFolder) {
                const updated: CodeWorkspaceFile = {
                  ...file,
                  folder: newFolder,
                  path: `${newFolder}/${file.name}`,
                  content: draftsRef.current[file.id] ?? file.content,
                  updatedAt: new Date().toISOString()
                }
                changedFiles.push(updated)
                return updated
              }
              if (file.folder.startsWith(oldPrefix)) {
                const tail = file.folder.slice(oldPrefix.length)
                const remappedFolder = `${newFolder}/${tail}`
                const updated: CodeWorkspaceFile = {
                  ...file,
                  folder: remappedFolder,
                  path: `${remappedFolder}/${file.name}`,
                  content: draftsRef.current[file.id] ?? file.content,
                  updatedAt: new Date().toISOString()
                }
                changedFiles.push(updated)
                return updated
              }
              return file
            })
            .toSorted((a, b) => a.path.localeCompare(b.path))
        )
        setEmptyFolders((prev) =>
          prev.map((folder) => {
            if (folder === oldFolder) return newFolder
            if (folder.startsWith(oldPrefix))
              return `${newFolder}/${folder.slice(oldPrefix.length)}`
            return folder
          })
        )
        setExpandedFolderIds((prev) =>
          prev.map((id) => {
            if (id === `dir:${oldFolder}`) return `dir:${newFolder}`
            if (id.startsWith(`dir:${oldPrefix}`)) {
              return `dir:${newFolder}/${id.slice(`dir:${oldPrefix}`.length)}`
            }
            return id
          })
        )
        for (const f of changedFiles) {
          void persistCodeFile(f)
        }
      }
    },
    [persistCodeFile, refreshOpenPaneTitle]
  )

  // Real TreeView drag-and-drop reparenting across folders
  const handleTreeMoveNode = useCallback(
    (sourceId: string, targetId: string, position: TreeDropPosition) => {
      let targetFolder = ''
      if (targetId.startsWith('dir:')) {
        const folderPath = targetId.slice(4)
        targetFolder = position === 'inside' ? folderPath : deriveFolderFromPath(folderPath)
      } else {
        const targetFile = filesRef.current.find((f) => f.id === targetId)
        targetFolder = targetFile?.folder ?? ''
      }

      if (!sourceId.startsWith('dir:')) {
        const file = filesRef.current.find((f) => f.id === sourceId)
        if (!file || file.folder === targetFolder) return
        const nextPath = targetFolder ? `${targetFolder}/${file.name}` : file.name
        const updated: CodeWorkspaceFile = {
          ...file,
          folder: targetFolder,
          path: nextPath,
          content: draftsRef.current[file.id] ?? file.content,
          updatedAt: new Date().toISOString()
        }
        setFiles((prev) =>
          prev
            .map((f) => (f.id === file.id ? updated : f))
            .toSorted((a, b) => a.path.localeCompare(b.path))
        )
        if (targetFolder) {
          setEmptyFolders((prev) => prev.filter((f) => f !== targetFolder))
          setExpandedFolderIds((prev) =>
            prev.includes(`dir:${targetFolder}`) ? prev : [...prev, `dir:${targetFolder}`]
          )
        }
        void persistCodeFile(updated)
        return
      }

      // Folder drag-and-drop
      const sourceFolder = sourceId.slice(4)
      const leaf = deriveNameFromPath(sourceFolder)
      const nextFolder = targetFolder ? `${targetFolder}/${leaf}` : leaf
      if (nextFolder === sourceFolder || nextFolder.startsWith(`${sourceFolder}/`)) return
      const sourcePrefix = `${sourceFolder}/`
      const changedFiles: CodeWorkspaceFile[] = []

      setFiles((prev) =>
        prev
          .map((file) => {
            if (file.folder === sourceFolder) {
              const updated: CodeWorkspaceFile = {
                ...file,
                folder: nextFolder,
                path: `${nextFolder}/${file.name}`,
                content: draftsRef.current[file.id] ?? file.content,
                updatedAt: new Date().toISOString()
              }
              changedFiles.push(updated)
              return updated
            }
            if (file.folder.startsWith(sourcePrefix)) {
              const remapped = `${nextFolder}/${file.folder.slice(sourcePrefix.length)}`
              const updated: CodeWorkspaceFile = {
                ...file,
                folder: remapped,
                path: `${remapped}/${file.name}`,
                content: draftsRef.current[file.id] ?? file.content,
                updatedAt: new Date().toISOString()
              }
              changedFiles.push(updated)
              return updated
            }
            return file
          })
          .toSorted((a, b) => a.path.localeCompare(b.path))
      )
      setEmptyFolders((prev) =>
        prev.map((folder) => {
          if (folder === sourceFolder) return nextFolder
          if (folder.startsWith(sourcePrefix)) {
            return `${nextFolder}/${folder.slice(sourcePrefix.length)}`
          }
          return folder
        })
      )
      if (targetFolder) {
        setExpandedFolderIds((prev) =>
          prev.includes(`dir:${targetFolder}`) ? prev : [...prev, `dir:${targetFolder}`]
        )
      }
      for (const f of changedFiles) {
        void persistCodeFile(f)
      }
    },
    [persistCodeFile]
  )

  const handleTreeCreate = useCallback(
    (parentId: string | null, label: string) => {
      const parentFolder = parentId?.startsWith('dir:') ? parentId.slice(4) : ''
      const clean = label.trim().replace(/^\/+/, '')
      if (!clean) return
      const isFolder = treeCreateModeRef.current === 'folder' || clean.endsWith('/')
      const cleanNoTrail = clean.replace(/\/+$/, '')
      const fullPath = parentFolder ? `${parentFolder}/${cleanNoTrail}` : cleanNoTrail
      if (isFolder) {
        createFolderAtPath(fullPath)
      } else {
        createFileAtPath(fullPath)
      }
      treeCreateModeRef.current = 'file'
    },
    [createFileAtPath, createFolderAtPath]
  )

  const handleQuickCreateSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault()
      const raw = quickCreateValue.trim()
      if (!raw || !quickCreateMode) {
        setQuickCreateMode(null)
        setQuickCreateValue('')
        return
      }
      const defaultFolder = activeFile?.folder ?? ''
      const fullPath =
        !raw.includes('/') && defaultFolder && quickCreateMode === 'file'
          ? `${defaultFolder}/${raw}`
          : raw
      if (quickCreateMode === 'folder') {
        createFolderAtPath(raw)
      } else {
        createFileAtPath(fullPath)
      }
      setQuickCreateMode(null)
      setQuickCreateValue('')
    },
    [activeFile?.folder, createFileAtPath, createFolderAtPath, quickCreateMode, quickCreateValue]
  )

  const handleUploadLocalFiles = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const picked = event.target.files
      if (!picked || picked.length === 0) return
      const incoming = Array.from(picked)
      event.target.value = ''

      let firstCreated: CodeWorkspaceFile | null = null
      for (const rawFile of incoming) {
        const ext = getFileExtension(rawFile.name)
        const id = `upload-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
        if (TEXT_EXTENSIONS.has(ext) || rawFile.type.startsWith('text/')) {
          const text = await rawFile.text()
          const uploaded: CodeWorkspaceFile = {
            id,
            path: `uploads/${rawFile.name}`,
            name: rawFile.name,
            folder: 'uploads',
            language: detectLanguageFromName(rawFile.name),
            content: text,
            isEntry: false,
            updatedAt: new Date().toISOString()
          }
          setFiles((prev) => [...prev, uploaded].toSorted((a, b) => a.path.localeCompare(b.path)))
          void persistCodeFile(uploaded)
          if (!firstCreated) firstCreated = uploaded
        } else {
          const buffer = await rawFile.arrayBuffer()
          const bytes = new Uint8Array(buffer)
          const resource: ViewerResource = {
            id,
            name: rawFile.name,
            mimeType: rawFile.type || undefined,
            extension: ext || undefined,
            size: rawFile.size,
            source: { kind: 'bytes', bytes }
          }
          const uploaded: CodeWorkspaceFile = {
            id,
            path: `uploads/${rawFile.name}`,
            name: rawFile.name,
            folder: 'uploads',
            language: ext || 'binary',
            content: '',
            isEntry: false,
            updatedAt: new Date().toISOString(),
            binaryResource: resource
          }
          setFiles((prev) => [...prev, uploaded].toSorted((a, b) => a.path.localeCompare(b.path)))
          if (!firstCreated) firstCreated = uploaded
        }
      }
      setExpandedFolderIds((prev) =>
        prev.includes('dir:uploads') ? prev : [...prev, 'dir:uploads']
      )
      if (firstCreated) {
        openFileInIde(firstCreated.id, false, firstCreated)
      }
    },
    [openFileInIde, persistCodeFile]
  )

  // Listen to Live Preview and Sandbox TS/JS runner postMessage events
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const payload = event.data as Record<string, unknown> | null // Why: postMessage payloads are typed unknown in DOM MessageEvent.
      if (!payload || typeof payload !== 'object') return

      if (
        payload.source === 'beacon-preview-console' &&
        payload.token === previewTokenRef.current &&
        event.source === previewIframeRef.current?.contentWindow
      ) {
        const level = toLogLevel(typeof payload.level === 'string' ? payload.level : 'info')
        const message =
          typeof payload.message === 'string' ? payload.message : String(payload.message ?? '')
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level,
            source: 'preview',
            message
          }
        ])
        return
      }

      if (payload.source === 'beacon-code-runner') {
        const token = typeof payload.token === 'string' ? payload.token : ''
        setSandboxRun((current) => {
          if (!current || current.token !== token) return current
          if (sandboxTimeoutRef.current !== null) {
            window.clearTimeout(sandboxTimeoutRef.current)
            sandboxTimeoutRef.current = null
          }
          const ok = Boolean(payload.ok)
          const durationMs = typeof payload.durationMs === 'number' ? payload.durationMs : 1
          const rawLogs = Array.isArray(payload.logs) ? payload.logs : []
          const entries: Omit<LogEntry, 'id'>[] = []
          for (const rawEntry of rawLogs) {
            if (!rawEntry || typeof rawEntry !== 'object') continue
            // Why: Sandbox iframe posts structured { level, source, message } log items.
            const item = rawEntry as Record<string, unknown>
            entries.push({
              timestamp: Date.now(),
              level: toLogLevel(typeof item.level === 'string' ? item.level : 'info'),
              source: typeof item.source === 'string' ? item.source : 'runtime',
              message: typeof item.message === 'string' ? item.message : '',
              data: { fileId: current.fileId, line: 1 }
            })
          }
          entries.push({
            timestamp: Date.now(),
            level: ok ? 'success' : 'error',
            source: 'runner',
            message: ok
              ? `Executed ${current.filePath} cleanly (exit 0)`
              : `Runtime error in ${current.filePath}: ${typeof payload.error === 'string' ? payload.error : 'Execution failed'}`,
            durationMs,
            data: { fileId: current.fileId, line: 1 }
          })
          appendConsoleLogs(entries)
          if (!ok && typeof payload.error === 'string') {
            const errorMsg = payload.error
            setRunDiagnosticsByFile((prev) => ({
              ...prev,
              [current.fileId]: [
                ...(prev[current.fileId] ?? []),
                { line: 1, column: 1, severity: 'error', message: errorMsg, source: 'Runtime' }
              ]
            }))
          }
          setIsRunning(false)
          setLastRunStatus(ok ? 'passed' : 'failed')
          setLastDurationMs(durationMs)
          return null
        })
      }
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [appendConsoleLogs])

  const stopActiveRun = useCallback(() => {
    if (runAbortRef.current) {
      runAbortRef.current.abort()
      runAbortRef.current = null
    }
    if (sandboxTimeoutRef.current !== null) {
      window.clearTimeout(sandboxTimeoutRef.current)
      sandboxTimeoutRef.current = null
    }
    setSandboxRun(null)
    setIsRunning(false)
    setLastRunStatus('idle')
    appendConsoleLogs([
      {
        timestamp: Date.now(),
        level: 'warn',
        source: 'runner',
        message: 'Execution stopped by user.'
      }
    ])
  }, [appendConsoleLogs])

  // Real Code Runner (FastAPI POST /api/code/run + sandboxed iframe JS/TS evaluator)
  const runCodeFile = useCallback(
    async (targetFile?: CodeWorkspaceFile | null) => {
      const file =
        targetFile ??
        activeFile ??
        filesRef.current.find((f) => f.path === 'scripts/revenue_forecast.py') ??
        filesRef.current[0]
      if (!file) return

      setConsoleOpen(true)
      const ext = getFileExtension(file.name)
      if (ext === 'html') {
        openOrToggleLivePreview(file.path === 'index.html' ? 'app' : 'active-html', true)
        setPreviewNonce((n) => n + 1)
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'info',
            source: 'preview',
            message: `Loaded ${file.path} in Live Preview.`
          }
        ])
        return
      }
      if (ext === 'mmd' || ext === 'mermaid') {
        openOrToggleLivePreview('active-mmd', true)
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'info',
            source: 'preview',
            message: `Rendered Mermaid diagram ${file.path} in Live Preview.`
          }
        ])
        return
      }

      if (file.binaryResource) {
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'warn',
            source: 'runner',
            message: `${file.name} is a binary document and cannot be executed.`
          }
        ])
        return
      }

      if (runAbortRef.current) runAbortRef.current.abort()
      const abort = new AbortController()
      runAbortRef.current = abort
      setIsRunning(true)
      setLastRunStatus('running')
      setLastDurationMs(null)

      const content = draftsRef.current[file.id] ?? file.content
      const workspaceFilesPayload = filesRef.current
        .filter((f) => !f.binaryResource)
        .map((f) => ({
          id: f.id,
          path: f.path,
          name: f.name,
          language: f.language,
          content: draftsRef.current[f.id] ?? f.content
        }))

      const isJsOrTs = ext === 'ts' || ext === 'tsx' || ext === 'js' || ext === 'jsx'

      try {
        const res = await apiRequest<BackendCodeRunResponse>('/api/code/run', {
          method: 'POST',
          signal: abort.signal,
          body: {
            language: file.language,
            command: 'run',
            filePath: file.path,
            content,
            files: workspaceFilesPayload
          }
        })

        const nextDiagnostics: CodeEditorDiagnostic[] = (res.diagnostics ?? []).map((d) => ({
          line: Math.max(1, Number(d.line ?? 1)),
          column: Math.max(1, Number(d.col ?? 1)),
          severity: toDiagnosticSeverity(d.severity),
          message: String(d.message ?? 'Diagnostic reported'),
          source: res.language.toUpperCase()
        }))
        setRunDiagnosticsByFile((prev) => ({ ...prev, [file.id]: nextDiagnostics }))

        const mappedLogs: Omit<LogEntry, 'id'>[] = (res.logs ?? []).map((entry) => ({
          timestamp: entry.timestamp ?? Date.now(),
          level: toLogLevel(entry.level),
          source: entry.source ?? res.language,
          message: entry.message ?? '',
          data: { fileId: file.id, line: nextDiagnostics[0]?.line ?? 1 }
        }))
        if (!isJsOrTs) {
          mappedLogs.push({
            timestamp: Date.now(),
            level: res.status === 'passed' ? 'success' : 'error',
            source: 'runner',
            message: `${file.path} finished with exit code ${res.exitCode}`,
            durationMs: res.durationMs,
            data: { fileId: file.id, line: nextDiagnostics[0]?.line ?? 1 }
          })
        }
        appendConsoleLogs(mappedLogs)

        if (isJsOrTs && res.status === 'passed') {
          const token = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
          const srcDoc = buildTsSandboxRunnerSrcDoc(
            file,
            content,
            filesRef.current,
            draftsRef.current,
            token
          )
          setSandboxRun({ token, fileId: file.id, filePath: file.path, srcDoc })
          sandboxTimeoutRef.current = window.setTimeout(() => {
            setSandboxRun((cur) => (cur?.token === token ? null : cur))
            setIsRunning(false)
            setLastRunStatus('failed')
            appendConsoleLogs([
              {
                timestamp: Date.now(),
                level: 'error',
                source: 'runner',
                message: `Sandboxed execution of ${file.path} timed out after 2500ms.`
              }
            ])
          }, 2500)
          return
        }

        setIsRunning(false)
        setLastRunStatus(res.status === 'passed' ? 'passed' : 'failed')
        setLastDurationMs(res.durationMs)
      } catch (err) {
        // Why: Handle abort cleanly and provide real local validation/sandbox fallback only when backend is unreachable.
        if (abort.signal.aborted) return

        if (isJsOrTs) {
          const token = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
          const srcDoc = buildTsSandboxRunnerSrcDoc(
            file,
            content,
            filesRef.current,
            draftsRef.current,
            token
          )
          appendConsoleLogs([
            {
              timestamp: Date.now(),
              level: 'info',
              source: 'runner',
              message: `$ run ${file.path} (browser sandbox)`
            }
          ])
          setRunDiagnosticsByFile((prev) => ({ ...prev, [file.id]: [] }))
          setSandboxRun({ token, fileId: file.id, filePath: file.path, srcDoc })
          sandboxTimeoutRef.current = window.setTimeout(() => {
            setSandboxRun((cur) => (cur?.token === token ? null : cur))
            setIsRunning(false)
            setLastRunStatus('failed')
          }, 2500)
          return
        }

        if (ext === 'json') {
          const t0 = performance.now()
          const diags = validateJsonDiagnostics(content)
          const elapsed = Math.max(1, Math.round(performance.now() - t0))
          setRunDiagnosticsByFile((prev) => ({ ...prev, [file.id]: diags }))
          appendConsoleLogs([
            {
              timestamp: Date.now(),
              level: diags.length === 0 ? 'success' : 'error',
              source: 'json',
              message:
                diags.length === 0
                  ? `${file.path}: valid JSON.`
                  : `${file.path}: ${diags[0]?.message ?? 'Invalid JSON'}`,
              durationMs: elapsed,
              data: { fileId: file.id, line: diags[0]?.line ?? 1 }
            }
          ])
          setIsRunning(false)
          setLastRunStatus(diags.length === 0 ? 'passed' : 'failed')
          setLastDurationMs(elapsed)
          return
        }

        const errMsg = err instanceof Error ? err.message : String(err)
        appendConsoleLogs([
          {
            timestamp: Date.now(),
            level: 'error',
            source: 'runner',
            message: `Backend runner unavailable for ${file.path}: ${errMsg}`
          }
        ])
        setIsRunning(false)
        setLastRunStatus('failed')
      }
    },
    [activeFile, appendConsoleLogs, openOrToggleLivePreview]
  )

  // Real Find-in-Files via POST /api/code/search + local fallback
  useEffect(() => {
    const trimmed = searchQuery.trim()
    if (!trimmed) {
      setSearchHits([])
      setSearchError(null)
      setSearchBusy(false)
      return
    }

    const abort = new AbortController()
    const timer = window.setTimeout(() => {
      setSearchBusy(true)
      const payloadFiles = filesRef.current
        .filter((f) => !f.binaryResource)
        .map((f) => ({
          id: f.id,
          path: f.path,
          name: f.name,
          content: draftsRef.current[f.id] ?? f.content
        }))

      void apiRequest<readonly BackendSearchHit[]>('/api/code/search', {
        method: 'POST',
        signal: abort.signal,
        body: {
          query: trimmed,
          regex: searchRegex,
          caseSensitive: searchCaseSensitive,
          files: payloadFiles
        }
      })
        .then((hits) => {
          if (abort.signal.aborted) return
          setSearchHits(hits)
          setSearchError(null)
          setSearchBusy(false)
        })
        .catch((err) => {
          // Why: Fallback to identical local search when FastAPI is unavailable, while preserving regex errors.
          if (abort.signal.aborted) return
          const msg = err instanceof Error ? err.message : ''
          if (msg.toLowerCase().includes('regular expression')) {
            setSearchHits([])
            setSearchError(msg)
            setSearchBusy(false)
            return
          }
          const local = searchFilesLocally(
            filesRef.current,
            draftsRef.current,
            trimmed,
            searchRegex,
            searchCaseSensitive
          )
          setSearchHits(local.hits)
          setSearchError(local.error)
          setSearchBusy(false)
        })
    }, 180)

    return () => {
      window.clearTimeout(timer)
      abort.abort()
    }
  }, [drafts, files, searchCaseSensitive, searchQuery, searchRegex])

  // Jump & select match in CodeEditor textarea when clicking a search result
  useEffect(() => {
    if (!pendingJump) return
    const timer = window.setTimeout(() => {
      const textarea = document.getElementById(`beacon-code-ta-${pendingJump.fileId}`)
      if (!(textarea instanceof HTMLTextAreaElement)) return
      const lines = textarea.value.split('\n')
      let offset = 0
      const targetLineIdx = Math.max(0, Math.min(lines.length - 1, pendingJump.line - 1))
      for (let i = 0; i < targetLineIdx; i += 1) {
        offset += (lines[i]?.length ?? 0) + 1
      }
      const start = Math.min(textarea.value.length, offset + Math.max(0, pendingJump.col - 1))
      const end = Math.min(textarea.value.length, start + Math.max(1, pendingJump.length))
      textarea.focus()
      textarea.setSelectionRange(start, end)
      textarea.scrollTop = Math.max(0, targetLineIdx * 20 - 80)
    }, 60)
    return () => window.clearTimeout(timer)
  }, [pendingJump])

  const jumpToSearchHit = useCallback(
    (hit: BackendSearchHit) => {
      openFileInIde(hit.fileId, false)
      setPendingJump({
        fileId: hit.fileId,
        line: hit.line,
        col: hit.col,
        length: hit.matchLength,
        nonce: Date.now()
      })
    },
    [openFileInIde]
  )

  const explorerTreeNodes = useMemo(
    () => buildExplorerTree(files, emptyFolders, dirtyIds),
    [dirtyIds, emptyFolders, files]
  )

  const allFolderNodeIds = useMemo(
    () => collectFolderNodeIds(explorerTreeNodes),
    [explorerTreeNodes]
  )

  const selectedTreeIds = useMemo(() => (activeFileId ? [activeFileId] : []), [activeFileId])

  const railItems = useMemo<readonly WorkbenchRailItem[]>(
    () => [
      { id: 'explorer', label: 'Explorer', icon: <FolderTree size={16} /> },
      { id: 'search', label: 'Search in Files', icon: <Search size={16} /> },
      { id: 'run', label: 'Run & Preview', icon: <Play size={16} /> }
    ],
    []
  )

  const handleResetLayout = useCallback(() => {
    setController(
      createPanelController<IdePanelMap>({
        initialRoot: createInitialIdeRoot(),
        initialActivePanelId: 'ide-leaf-left'
      })
    )
  }, [])

  // Build Live Preview srcDoc dynamically from current workspace files & unsaved drafts
  const activeHtmlFile = useMemo(
    () => (activeFile && getFileExtension(activeFile.name) === 'html' ? activeFile : undefined),
    [activeFile]
  )

  const activeMmdFile = useMemo(() => {
    if (
      activeFile &&
      (getFileExtension(activeFile.name) === 'mmd' ||
        getFileExtension(activeFile.name) === 'mermaid')
    ) {
      return activeFile
    }
    return files.find((f) => getFileExtension(f.name) === 'mmd') ?? null
  }, [activeFile, files])

  const activeCsvFile = useMemo(() => {
    if (activeFile && getFileExtension(activeFile.name) === 'csv') return activeFile
    return files.find((f) => getFileExtension(f.name) === 'csv') ?? null
  }, [activeFile, files])

  const previewSrcDoc = useMemo(() => {
    // Depend on previewNonce so clicking refresh reloads the sandboxed iframe cleanly.
    void previewNonce
    const targetHtml = previewTarget === 'active-html' ? activeHtmlFile : undefined
    return buildLivePreviewSrcDoc(files, drafts, previewTokenRef.current, targetHtml)
  }, [activeHtmlFile, drafts, files, previewNonce, previewTarget])

  // Aggregate workspace diagnostics for Run & Preview rail
  const workspaceDiagnosticsSummary = useMemo(() => {
    const items: Array<{
      readonly fileId: string
      readonly path: string
      readonly diagnostic: CodeEditorDiagnostic
    }> = []
    for (const file of files) {
      const liveText = drafts[file.id] ?? file.content
      const liveJsonDiags =
        getFileExtension(file.name) === 'json' ? validateJsonDiagnostics(liveText) : []
      const runDiags = runDiagnosticsByFile[file.id] ?? []
      const combined = liveJsonDiags.length > 0 ? liveJsonDiags : runDiags
      for (const diagnostic of combined) {
        items.push({ fileId: file.id, path: file.path, diagnostic })
      }
    }
    return items
  }, [drafts, files, runDiagnosticsByFile])

  // Group search hits by file path for crisp multi-match display
  const groupedSearchHits = useMemo(() => {
    const groups = new Map<
      string,
      { readonly fileId: string; readonly path: string; readonly hits: BackendSearchHit[] }
    >()
    for (const hit of searchHits) {
      const existing = groups.get(hit.fileId)
      if (existing) {
        existing.hits.push(hit)
      } else {
        groups.set(hit.fileId, { fileId: hit.fileId, path: hit.path, hits: [hit] })
      }
    }
    return [...groups.values()]
  }, [searchHits])

  const quickRunTargets = useMemo(
    () => [
      {
        id: 'target-preview',
        title: 'Live Web Preview',
        path: 'index.html',
        badge: 'HTML/TS',
        kind: 'preview' as const
      },
      {
        id: 'target-py',
        title: 'Revenue Forecast',
        path: 'scripts/revenue_forecast.py',
        badge: 'Python',
        kind: 'run' as const
      },
      {
        id: 'target-ts',
        title: 'Pricing Estimator',
        path: 'src/pricing.ts',
        badge: 'TypeScript',
        kind: 'run' as const
      },
      {
        id: 'target-json',
        title: 'Plan Tiers Config',
        path: 'data/plan-tiers.json',
        badge: 'JSON',
        kind: 'run' as const
      },
      {
        id: 'target-csv',
        title: 'Usage Sample Data',
        path: 'data/usage-sample.csv',
        badge: 'CSV',
        kind: 'run' as const
      },
      {
        id: 'target-mmd',
        title: 'Checkout Sequence',
        path: 'docs/checkout-flow.mmd',
        badge: 'Mermaid',
        kind: 'mermaid' as const
      }
    ],
    []
  )

  return (
    <div className="h-full w-full overflow-hidden">
      <input
        ref={fileUploadInputRef}
        type="file"
        multiple
        onChange={(e) => {
          void handleUploadLocalFiles(e)
        }}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      {sandboxRun ? (
        <iframe
          key={sandboxRun.token}
          title="Beacon TypeScript Sandbox Runner"
          sandbox="allow-scripts"
          srcDoc={sandboxRun.srcDoc}
          className="hidden"
        />
      ) : null}

      <SidebarWorkbench
        surface={settings.workbenchSurface}
        className={`h-full ${settings.silkBackdrop ? 'kumi-silk-workbench' : ''}`}
        rail={
          <WorkbenchRail
            items={railItems}
            activeId={railSection}
            onActiveIdChange={(next) => {
              if (next === 'explorer' || next === 'search' || next === 'run') {
                if (railSection === next) {
                  setSidebarOpen((prev) => !prev)
                } else {
                  setRailSection(next)
                  setSidebarOpen(true)
                  if (next === 'explorer' || next === 'search') {
                    void navigate({
                      search: { section: next === 'explorer' ? undefined : 'search' },
                      replace: true
                    })
                  }
                }
              }
            }}
            header={<TaskViewBackButton compact />}
            footer={<QuickThemeControls showAppearanceLink vertical />}
            ariaLabel="Code Studio activity bar"
          />
        }
        sidebar={
          <WorkbenchSidebar
            open={sidebarOpen}
            defaultWidth={252}
            minWidth={204}
            maxWidth={360}
            ariaLabel="Code Studio sidebar"
            header={
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                    {railSection === 'explorer'
                      ? 'beacon-web'
                      : railSection === 'search'
                        ? 'Search'
                        : 'Run & Preview'}
                  </div>
                </div>
                {railSection === 'explorer' ? (
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setQuickCreateMode('file')
                        setQuickCreateValue('')
                      }}
                      title="New File"
                      aria-label="New File"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface hover:text-kumi-fg"
                    >
                      <FilePlus2 size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickCreateMode('folder')
                        setQuickCreateValue('')
                      }}
                      title="New Folder"
                      aria-label="New Folder"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface hover:text-kumi-fg"
                    >
                      <FolderPlus size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => fileUploadInputRef.current?.click()}
                      title="Upload local file"
                      aria-label="Upload local file"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface hover:text-kumi-fg"
                    >
                      <Upload size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFolderIds((prev) => (prev.length > 0 ? [] : allFolderNodeIds))
                      }
                      title="Collapse all folders"
                      aria-label="Collapse all folders"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface hover:text-kumi-fg"
                    >
                      <ChevronsDownUp size={13} />
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                    <GitBranch size={10} />
                    main
                  </span>
                )}
              </div>
            }
          >
            {railSection === 'search' ? (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center gap-1">
                  <div className="relative min-w-0 flex-1">
                    <Search
                      size={12}
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 start-2.5 -translate-y-1/2 text-kumi-fg-muted"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="Find in files…"
                      aria-label="Find in workspace files"
                      className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-2 text-xs text-kumi-fg outline-none transition-[border-color,box-shadow] placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
                    />
                  </div>
                  <button
                    type="button"
                    aria-pressed={searchCaseSensitive}
                    onClick={() => setSearchCaseSensitive((v) => !v)}
                    title="Match Case"
                    aria-label="Match Case"
                    className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md border font-mono text-[11px] font-semibold transition-colors ${
                      searchCaseSensitive
                        ? 'border-kumi-ring/60 bg-kumi-ring/14 text-kumi-ring'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    Aa
                  </button>
                  <button
                    type="button"
                    aria-pressed={searchRegex}
                    onClick={() => setSearchRegex((v) => !v)}
                    title="Use Regular Expression"
                    aria-label="Use Regular Expression"
                    className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md border font-mono text-[11px] font-semibold transition-colors ${
                      searchRegex
                        ? 'border-kumi-ring/60 bg-kumi-ring/14 text-kumi-ring'
                        : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    .*
                  </button>
                </div>

                {searchError ? (
                  <div className="rounded-kumi-md border border-kumi-danger/35 bg-kumi-danger/10 px-2 py-1.5 text-[11px] text-kumi-danger">
                    {searchError}
                  </div>
                ) : searchQuery.trim() === '' ? (
                  <p className="px-1 text-[11px] text-kumi-fg-muted">
                    Search across all Beacon code, scripts, docs, and data files.
                  </p>
                ) : searchBusy ? (
                  <div className="flex items-center gap-1.5 px-1 text-[11px] text-kumi-fg-muted">
                    <Loader2 size={12} className="animate-spin" />
                    <span>Searching workspace…</span>
                  </div>
                ) : searchHits.length === 0 ? (
                  <p className="px-1 text-[11px] text-kumi-fg-muted">
                    No matches for &ldquo;{searchQuery.trim()}&rdquo;.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    <div className="px-1 font-mono text-[10.5px] text-kumi-fg-muted">
                      {searchHits.length} {searchHits.length === 1 ? 'result' : 'results'} in{' '}
                      {groupedSearchHits.length} {groupedSearchHits.length === 1 ? 'file' : 'files'}
                    </div>
                    <div className="flex flex-col gap-2">
                      {groupedSearchHits.map((group) => (
                        <div key={group.fileId} className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between gap-1.5 px-1 text-[11px] font-semibold text-kumi-fg">
                            <span className="flex min-w-0 items-center gap-1.5">
                              {renderWorkspaceFileIcon(getFileExtension(group.path), false, 12)}
                              <span className="truncate">{group.path}</span>
                            </span>
                            <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.2 font-mono text-[10px] text-kumi-fg-muted">
                              {group.hits.length}
                            </span>
                          </div>
                          {group.hits.map((hit, idx) => (
                            <button
                              key={`${hit.fileId}:${hit.line}:${hit.col}:${idx}`}
                              type="button"
                              onClick={() => jumpToSearchHit(hit)}
                              className="flex flex-col items-start gap-0.5 rounded-kumi-md px-2 py-1 text-start transition-colors hover:bg-kumi-surface-hover"
                            >
                              <span className="font-mono text-[10px] text-kumi-ring">
                                {hit.path}:{hit.line}:{hit.col}
                              </span>
                              <span className="line-clamp-1 w-full font-mono text-[10.5px] text-kumi-fg-muted">
                                {hit.preview}
                              </span>
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : railSection === 'run' ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <div className="px-1 text-[10.5px] font-semibold tracking-wide text-kumi-fg-muted uppercase">
                    Runnable Targets
                  </div>
                  {quickRunTargets.map((target) => {
                    const matched = files.find((f) => f.path === target.path)
                    return (
                      <button
                        key={target.id}
                        type="button"
                        disabled={!matched}
                        onClick={() => {
                          if (!matched) return
                          openFileInIde(matched.id, false, matched)
                          if (target.kind === 'preview') {
                            openOrToggleLivePreview('app', true)
                          } else if (target.kind === 'mermaid') {
                            openOrToggleLivePreview('active-mmd', true)
                          } else {
                            void runCodeFile(matched)
                          }
                        }}
                        className="flex items-center justify-between gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-2 text-start transition-colors hover:border-kumi-ring/45 hover:bg-kumi-surface-hover disabled:opacity-45"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-kumi-fg">
                            {target.title}
                          </div>
                          <div className="truncate font-mono text-[10.5px] text-kumi-fg-muted">
                            {target.path}
                          </div>
                        </div>
                        <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                          {target.kind === 'preview' || target.kind === 'mermaid' ? (
                            <Eye size={10} />
                          ) : (
                            <Play size={10} />
                          )}
                          {target.badge}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <div className="flex flex-col gap-1.5 border-t border-kumi-border pt-2.5">
                  <div className="flex items-center justify-between px-1 text-[10.5px] font-semibold tracking-wide text-kumi-fg-muted uppercase">
                    <span>Diagnostics</span>
                    <span className="font-mono">{workspaceDiagnosticsSummary.length}</span>
                  </div>
                  {workspaceDiagnosticsSummary.length === 0 ? (
                    <div className="flex items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-2 text-[11px] text-kumi-fg-muted">
                      <Check size={12} className="text-kumi-success" />
                      <span>No workspace diagnostics.</span>
                    </div>
                  ) : (
                    workspaceDiagnosticsSummary.map((entry, idx) => (
                      <button
                        key={`${entry.fileId}:${entry.diagnostic.line}:${idx}`}
                        type="button"
                        onClick={() => {
                          openFileInIde(entry.fileId, false)
                          setPendingJump({
                            fileId: entry.fileId,
                            line: entry.diagnostic.line,
                            col: entry.diagnostic.column ?? 1,
                            length: 1,
                            nonce: Date.now()
                          })
                        }}
                        className="flex flex-col items-start gap-0.5 rounded-kumi-md border border-kumi-danger/30 bg-kumi-danger/8 px-2.5 py-1.5 text-start transition-colors hover:bg-kumi-danger/14"
                      >
                        <span className="flex items-center gap-1 font-mono text-[10.5px] font-semibold text-kumi-danger">
                          <AlertCircle size={11} />
                          {entry.path}:{entry.diagnostic.line}
                        </span>
                        <span className="line-clamp-2 text-[11px] text-kumi-fg">
                          {entry.diagnostic.message}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="flex h-full flex-col gap-2">
                {quickCreateMode ? (
                  <form
                    onSubmit={handleQuickCreateSubmit}
                    className="flex items-center gap-1 rounded-kumi-md border border-kumi-ring/55 bg-kumi-surface p-1"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={quickCreateValue}
                      onChange={(e) => setQuickCreateValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setQuickCreateMode(null)
                          setQuickCreateValue('')
                        }
                      }}
                      placeholder={quickCreateMode === 'folder' ? 'folder/name' : 'src/new-file.ts'}
                      aria-label={
                        quickCreateMode === 'folder' ? 'New folder path' : 'New file path'
                      }
                      className="h-6 min-w-0 flex-1 bg-transparent px-1.5 font-mono text-[11.5px] text-kumi-fg outline-none placeholder:text-kumi-fg-muted"
                    />
                    <button
                      type="submit"
                      aria-label="Confirm create"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm bg-kumi-accent text-kumi-accent-fg"
                    >
                      <Check size={12} />
                    </button>
                    <button
                      type="button"
                      aria-label="Cancel create"
                      onClick={() => {
                        setQuickCreateMode(null)
                        setQuickCreateValue('')
                      }}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                    >
                      <X size={12} />
                    </button>
                  </form>
                ) : null}

                <div className="min-h-0 flex-1">
                  <TreeView
                    nodes={explorerTreeNodes}
                    expandedIds={expandedFolderIds}
                    onExpandedIdsChange={setExpandedFolderIds}
                    searchable
                    allowDrag
                    activeId={activeFileId}
                    selectedIds={selectedTreeIds}
                    aria-label="Beacon workspace files"
                    labels={EXPLORER_TREE_LABELS}
                    onActivate={(node) => {
                      if (node.data?.kind === 'file' && node.data.fileId) {
                        openFileInIde(node.data.fileId, false)
                      }
                    }}
                    onRename={handleTreeRename}
                    onCreate={handleTreeCreate}
                    canDrop={(sourceId, targetId, position) => {
                      if (sourceId === targetId) return false
                      if (position === 'inside' && !targetId.startsWith('dir:')) return false
                      return true
                    }}
                    onMoveNode={handleTreeMoveNode}
                    renderActions={(node) =>
                      node.data?.kind === 'file' && node.data.fileId ? (
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={(event) => {
                            event.stopPropagation()
                            if (node.data?.fileId) openFileInIde(node.data.fileId, true)
                          }}
                          title={`Open ${node.label} to the side`}
                          aria-label={`Split open ${node.label}`}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface hover:text-kumi-fg"
                        >
                          <Columns2 size={11.5} />
                        </button>
                      ) : null
                    }
                    getContextMenuItems={(
                      node,
                      { startRename, startCreate }
                    ): readonly TreeContextMenuItem[] => {
                      if (node.data?.kind === 'folder') {
                        const folderPath = node.data.folderPath
                        return [
                          {
                            id: 'new-file-here',
                            label: 'New File…',
                            icon: <FilePlus2 size={12.5} />,
                            onSelect: () => {
                              treeCreateModeRef.current = 'file'
                              startCreate({ parentId: node.id, placeholder: 'filename.ts…' })
                            }
                          },
                          {
                            id: 'new-folder-here',
                            label: 'New Folder…',
                            icon: <FolderPlus size={12.5} />,
                            onSelect: () => {
                              treeCreateModeRef.current = 'folder'
                              startCreate({ parentId: node.id, placeholder: 'folder-name…' })
                            }
                          },
                          { type: 'separator', id: 'sep-folder-edit' },
                          {
                            id: 'rename-folder',
                            label: 'Rename Folder',
                            icon: <Pencil size={12.5} />,
                            shortcut: 'F2',
                            onSelect: startRename
                          },
                          {
                            id: 'delete-folder',
                            label: 'Delete Folder',
                            icon: <Trash2 size={12.5} />,
                            danger: true,
                            onSelect: () => handleDeleteFolder(folderPath)
                          }
                        ]
                      }

                      const fileId = node.data?.fileId
                      const file = fileId ? filesById.get(fileId) : undefined
                      if (!fileId || !file) return []
                      const ext = getFileExtension(file.name)
                      return [
                        {
                          id: 'open-file',
                          label: 'Open',
                          icon: <FileText size={12.5} />,
                          onSelect: () => openFileInIde(fileId, false)
                        },
                        {
                          id: 'split-file',
                          label: 'Open to the side',
                          icon: <Columns2 size={12.5} />,
                          onSelect: () => openFileInIde(fileId, true)
                        },
                        ...(RUNNABLE_EXTENSIONS.has(ext)
                          ? [
                              {
                                id: 'run-file',
                                label: 'Run File',
                                icon: <Play size={12.5} />,
                                onSelect: () => {
                                  void runCodeFile(file)
                                }
                              }
                            ]
                          : []),
                        {
                          id: 'popout-file',
                          label: 'Pop-out reader',
                          icon: <PictureInPicture2 size={12.5} />,
                          onSelect: () => {
                            const resource: ViewerResource = file.binaryResource ?? {
                              id: file.id,
                              name: file.name,
                              extension: ext || undefined,
                              source: { kind: 'text', text: drafts[file.id] ?? file.content }
                            }
                            onPopoutResource(resource)
                          }
                        },
                        { type: 'separator', id: 'sep-file-edit' },
                        {
                          id: 'new-sibling-file',
                          label: 'New File in Folder…',
                          icon: <FilePlus2 size={12.5} />,
                          onSelect: () => {
                            treeCreateModeRef.current = 'file'
                            startCreate({
                              parentId: file.folder ? `dir:${file.folder}` : null,
                              placeholder: 'filename.ts…'
                            })
                          }
                        },
                        ...(!file.binaryResource
                          ? [
                              {
                                id: 'duplicate-file',
                                label: 'Duplicate',
                                icon: <Copy size={12.5} />,
                                onSelect: () => handleDuplicateFile(fileId)
                              }
                            ]
                          : []),
                        {
                          id: 'rename-file',
                          label: 'Rename',
                          icon: <Pencil size={12.5} />,
                          shortcut: 'F2',
                          onSelect: startRename
                        },
                        {
                          id: 'delete-file',
                          label: 'Delete',
                          icon: <Trash2 size={12.5} />,
                          danger: true,
                          onSelect: () => handleDeleteFile(fileId)
                        }
                      ]
                    }}
                  />
                </div>
              </div>
            )}
          </WorkbenchSidebar>
        }
      >
        <WorkbenchCanvas className="flex flex-col overflow-hidden">
          {/* Code Studio Toolbar */}
          <div className="flex h-10 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface-subtle/60 px-3">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSidebarOpen((prev) => !prev)}
                title={sidebarOpen ? 'Hide Explorer' : 'Show Explorer'}
                aria-label={sidebarOpen ? 'Hide Explorer' : 'Show Explorer'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <PanelLeft size={14} />
              </button>
              <span className="inline-flex items-center gap-1.5 truncate text-xs font-semibold text-kumi-fg">
                <FileCode2 size={13.5} className="text-kumi-ring" aria-hidden="true" />
                <span>beacon-web</span>
              </span>
              {activeFile ? (
                <span className="hidden truncate font-mono text-[11px] text-kumi-fg-muted md:inline">
                  / {activeFile.path}
                </span>
              ) : null}
              {dirtyIds.size > 0 ? (
                <span className="hidden items-center gap-1 rounded-full border border-kumi-ring/35 bg-kumi-ring/10 px-2 py-0.5 font-mono text-[10px] font-medium text-kumi-ring sm:inline-flex">
                  {dirtyIds.size} unsaved
                </span>
              ) : null}
              {syncState !== 'local' ? (
                <span
                  className={`hidden items-center gap-1 font-mono text-[10px] lg:inline-flex ${
                    syncState === 'error' ? 'text-kumi-danger' : 'text-kumi-fg-muted'
                  }`}
                >
                  <Cloud
                    size={11}
                    className={syncState === 'synced' ? 'text-kumi-success' : undefined}
                  />
                  {syncState === 'saving'
                    ? 'Saving…'
                    : syncState === 'synced'
                      ? 'Synced'
                      : 'Sync error'}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Run Active File */}
              <button
                type="button"
                disabled={isRunning}
                onClick={() => {
                  void runCodeFile(activeFile)
                }}
                className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-2.5 text-[11.5px] font-semibold text-kumi-accent-fg transition-opacity hover:opacity-90 disabled:opacity-55"
              >
                {isRunning ? (
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Play size={11.5} aria-hidden="true" />
                )}
                <span>Run</span>
              </button>

              {/* One-click Live Preview Toggle */}
              <button
                type="button"
                aria-pressed={isPreviewOpen}
                onClick={() => openOrToggleLivePreview()}
                className={`inline-flex h-7 items-center gap-1.5 rounded-kumi-md border px-2.5 text-[11.5px] font-medium transition-colors ${
                  isPreviewOpen
                    ? 'border-kumi-ring/50 bg-kumi-ring/12 text-kumi-fg'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <Globe size={12} aria-hidden="true" />
                <span className="hidden sm:inline">Live Preview</span>
              </button>

              {/* Auto-save switch (custom accessible button, zero native checkbox) */}
              <button
                type="button"
                role="switch"
                aria-checked={autoSave}
                onClick={() => setAutoSave((v) => !v)}
                title="Toggle auto-save"
                className={`hidden h-7 items-center gap-1.5 rounded-kumi-md border px-2 text-[11px] font-medium transition-colors xl:inline-flex ${
                  autoSave
                    ? 'border-kumi-success/45 bg-kumi-success/10 text-kumi-success'
                    : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    autoSave ? 'bg-kumi-success' : 'bg-kumi-fg-muted/50'
                  }`}
                />
                <span>Auto-save</span>
              </button>

              {/* Split / Grouped Mode */}
              <div className="hidden items-center rounded-kumi-md border border-kumi-border bg-kumi-surface p-0.5 lg:inline-flex">
                <button
                  type="button"
                  onClick={() => controller.setLayoutMode('split')}
                  className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors ${
                    snapshot.layoutMode === 'split'
                      ? 'bg-kumi-ring/14 text-kumi-fg'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  <Columns2 size={12} />
                  <span>Split</span>
                </button>
                <button
                  type="button"
                  onClick={() => controller.setLayoutMode('grouped')}
                  className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors ${
                    snapshot.layoutMode === 'grouped'
                      ? 'bg-kumi-ring/14 text-kumi-fg'
                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                  }`}
                >
                  <Layers size={12} />
                  <span>Grouped</span>
                </button>
              </div>

              <button
                type="button"
                disabled={!snapshot.canUndo}
                onClick={() => controller.undo()}
                title="Undo layout change"
                aria-label="Undo layout change"
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-35"
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                disabled={!snapshot.canRedo}
                onClick={() => controller.redo()}
                title="Redo layout change"
                aria-label="Redo layout change"
                className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-35"
              >
                <Redo2 size={13} />
              </button>
              <button
                type="button"
                onClick={() => controller.equalize()}
                title="Equalize pane widths"
                aria-label="Equalize pane widths"
                className="hidden h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg md:inline-flex"
              >
                <SlidersHorizontal size={13} />
              </button>
              <button
                type="button"
                onClick={handleResetLayout}
                title="Reset default split"
                aria-label="Reset default split"
                className="hidden h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg md:inline-flex"
              >
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                aria-pressed={consoleOpen}
                onClick={() => setConsoleOpen((open) => !open)}
                title={consoleOpen ? 'Hide Output Console' : 'Show Output Console'}
                aria-label="Output Console"
                className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md transition-colors ${
                  consoleOpen
                    ? 'bg-kumi-surface-hover text-kumi-fg'
                    : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                }`}
              >
                <Terminal size={13} />
              </button>
              <AccountStatusButton compact />
            </div>
          </div>

          {/* Multi-Pane IDE Canvas */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="min-h-0 flex-1 overflow-hidden">
              {snapshot.root === null ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                  <FileCode2 size={28} className="text-kumi-fg-muted/60" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-kumi-fg">No open editors</p>
                    <p className="text-xs text-kumi-fg-muted">
                      Select a file from the Explorer or launch a workspace entry point.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const pricing = files.find((f) => f.path === 'src/pricing.ts') ?? files[0]
                        if (pricing) openFileInIde(pricing.id, false, pricing)
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover"
                    >
                      <FileCode2 size={13} />
                      <span>Open pricing.ts</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openOrToggleLivePreview('app', true)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 text-xs font-semibold text-kumi-accent-fg hover:opacity-90"
                    >
                      <Globe size={13} />
                      <span>Open Live Preview</span>
                    </button>
                  </div>
                </div>
              ) : (
                <PanelGroup
                  controller={controller}
                  variant="hairline"
                  moreActionsButton="auto"
                  className="h-full w-full"
                  renderHeaderActions={({ item }) => {
                    if (!item) return null
                    // Why: PanelHeaderActionsContext.item.params is typed unknown.
                    const params = item.params as Partial<IdePaneParams> | undefined
                    if (params?.kind === 'preview') {
                      return (
                        <button
                          type="button"
                          onClick={() => setPreviewNonce((n) => n + 1)}
                          title="Reload Live Preview"
                          aria-label="Reload Live Preview"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                        >
                          <RefreshCw size={12.5} />
                        </button>
                      )
                    }
                    if (params?.kind !== 'file' || !params.fileId) return null
                    const file = filesById.get(params.fileId)
                    if (!file) return null
                    const ext = getFileExtension(file.name)
                    return (
                      <div className="inline-flex items-center gap-0.5">
                        {dirtyIds.has(file.id) ? (
                          <button
                            type="button"
                            onClick={() => {
                              void handleSaveFile(file.id)
                            }}
                            title="Save file (Cmd/Ctrl+S)"
                            aria-label={`Save ${file.name}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-ring transition-colors hover:bg-kumi-surface-hover"
                          >
                            <Save size={12.5} />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => {
                            const resource: ViewerResource = file.binaryResource ?? {
                              id: file.id,
                              name: file.name,
                              extension: ext || undefined,
                              source: { kind: 'text', text: drafts[file.id] ?? file.content }
                            }
                            onPopoutResource(resource)
                          }}
                          title="Open in Pop-out Sub-Window"
                          aria-label="Open in Pop-out Sub-Window"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                        >
                          <PictureInPicture2 size={13} />
                        </button>
                      </div>
                    )
                  }}
                  renderContent={({ item }) => {
                    // Why: PanelItem.params is untyped in renderContent callback.
                    const params = item.params as Partial<IdePaneParams> | undefined

                    if (params?.kind === 'extracted' && params.extractedResource) {
                      return (
                        <FileViewer
                          resource={params.extractedResource}
                          registry={viewerRegistry}
                          toolbar="embedded"
                          defaultRailDocked={settings.viewerDefaultRailDocked}
                          onDownload={downloadWorkspaceResource}
                          onOpenResource={openExtractedResource}
                          className="h-full w-full rounded-none border-0"
                        />
                      )
                    }

                    if (params?.kind === 'preview') {
                      const previewOptions: ReadonlyArray<{
                        readonly id: PreviewTargetMode
                        readonly label: string
                        readonly disabled?: boolean
                      }> = [
                        { id: 'app', label: 'App (index.html)' },
                        {
                          id: 'active-mmd',
                          label: 'Mermaid',
                          disabled: !activeMmdFile
                        },
                        {
                          id: 'active-csv',
                          label: 'CSV Table',
                          disabled: !activeCsvFile
                        },
                        ...(activeHtmlFile && activeHtmlFile.path !== 'index.html'
                          ? [{ id: 'active-html' as const, label: activeHtmlFile.name }]
                          : [])
                      ]

                      const activeMode =
                        previewTarget === 'active-html' && !activeHtmlFile
                          ? 'app'
                          : previewTarget === 'active-mmd' && !activeMmdFile
                            ? 'app'
                            : previewTarget === 'active-csv' && !activeCsvFile
                              ? 'app'
                              : previewTarget

                      return (
                        <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface">
                          <div className="flex h-8.5 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface-subtle/60 px-2.5">
                            <div className="inline-flex min-w-0 items-center gap-1 overflow-x-auto">
                              {previewOptions.map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={opt.disabled}
                                  onClick={() => setPreviewTarget(opt.id)}
                                  className={`inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-kumi-sm px-2 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                                    activeMode === opt.id
                                      ? 'bg-kumi-ring/14 text-kumi-fg'
                                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={() => setPreviewNonce((n) => n + 1)}
                              className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[10.5px] font-medium text-kumi-fg-muted hover:text-kumi-fg"
                            >
                              <RefreshCw size={10.5} />
                              <span>Reload</span>
                            </button>
                          </div>

                          <div className="min-h-0 flex-1 overflow-hidden">
                            {activeMode === 'active-mmd' && activeMmdFile ? (
                              <FileViewer
                                resource={{
                                  id: `${activeMmdFile.id}-preview-${previewNonce}`,
                                  name: activeMmdFile.name,
                                  extension: 'mmd',
                                  mimeType: 'text/vnd.mermaid',
                                  source: {
                                    kind: 'text',
                                    text: drafts[activeMmdFile.id] ?? activeMmdFile.content
                                  }
                                }}
                                registry={viewerRegistry}
                                toolbar="embedded"
                                onDownload={downloadWorkspaceResource}
                                className="h-full w-full rounded-none border-0"
                              />
                            ) : activeMode === 'active-csv' && activeCsvFile ? (
                              <FileViewer
                                resource={{
                                  id: `${activeCsvFile.id}-preview-${previewNonce}`,
                                  name: activeCsvFile.name,
                                  extension: 'csv',
                                  mimeType: 'text/csv',
                                  source: {
                                    kind: 'text',
                                    text: drafts[activeCsvFile.id] ?? activeCsvFile.content
                                  }
                                }}
                                registry={viewerRegistry}
                                toolbar="embedded"
                                onDownload={downloadWorkspaceResource}
                                className="h-full w-full rounded-none border-0"
                              />
                            ) : (
                              <iframe
                                ref={previewIframeRef}
                                key={`live-preview-${previewNonce}`}
                                title="Beacon Live Preview"
                                sandbox="allow-scripts"
                                srcDoc={previewSrcDoc}
                                className="h-full w-full border-0 bg-white"
                              />
                            )}
                          </div>
                        </div>
                      )
                    }

                    const file = params?.fileId ? filesById.get(params.fileId) : undefined
                    if (!file) {
                      return (
                        <div className="flex h-full items-center justify-center text-xs text-kumi-fg-muted">
                          File not found in workspace.
                        </div>
                      )
                    }

                    if (file.binaryResource) {
                      return (
                        <FileViewer
                          resource={file.binaryResource}
                          registry={viewerRegistry}
                          toolbar="embedded"
                          defaultRailDocked={settings.viewerDefaultRailDocked}
                          onDownload={downloadWorkspaceResource}
                          onOpenResource={openExtractedResource}
                          className="h-full w-full rounded-none border-0"
                        />
                      )
                    }

                    const liveText = drafts[file.id] ?? file.content
                    const isDirty = dirtyIds.has(file.id)
                    const ext = getFileExtension(file.name)

                    if (ext === 'md' || ext === 'markdown') {
                      return (
                        <MarkdownEditor
                          key={file.id}
                          value={liveText}
                          onValueChange={(next) => handleDraftChange(file.id, next)}
                          defaultMode="split"
                          highlightCode={highlightCodeToHtml}
                          onSave={(next) => {
                            void handleSaveFile(file.id, next)
                          }}
                          toolbarStart={
                            <div className="inline-flex items-center gap-1.5 pe-1">
                              <span className="font-mono text-[11px] font-medium text-kumi-fg-muted">
                                {file.path}
                              </span>
                              {isDirty ? (
                                <span className="rounded-full bg-kumi-ring/14 px-1.5 py-0.2 font-mono text-[10px] font-medium text-kumi-ring">
                                  Modified
                                </span>
                              ) : null}
                            </div>
                          }
                          toolbarEnd={
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={!isDirty}
                                onClick={() => {
                                  void handleSaveFile(file.id, liveText)
                                }}
                                className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-45"
                              >
                                <Save size={11} />
                                <span>Save</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  void runCodeFile(file)
                                }}
                                className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                              >
                                <Play size={10.5} />
                                <span>Check</span>
                              </button>
                            </div>
                          }
                          className="h-full w-full rounded-none border-0"
                        />
                      )
                    }

                    const liveJsonDiags = ext === 'json' ? validateJsonDiagnostics(liveText) : []
                    const combinedDiags =
                      liveJsonDiags.length > 0
                        ? liveJsonDiags
                        : (runDiagnosticsByFile[file.id] ?? [])

                    return (
                      <CodeEditor
                        key={file.id}
                        value={liveText}
                        onValueChange={(next) => handleDraftChange(file.id, next)}
                        language={resolveEditorLanguage(file.language, file.name)}
                        diagnostics={combinedDiags}
                        textareaId={`beacon-code-ta-${file.id}`}
                        onSave={(next) => {
                          void handleSaveFile(file.id, next)
                        }}
                        onFormat={(current) => {
                          try {
                            return formatWorkspaceCode(current, file.language, file.name)
                          } catch (err) {
                            // Why: Surface JSON formatting parse error in diagnostics rather than throwing uncaught.
                            setRunDiagnosticsByFile((prev) => ({
                              ...prev,
                              [file.id]: validateJsonDiagnostics(current)
                            }))
                            appendConsoleLogs([
                              {
                                timestamp: Date.now(),
                                level: 'error',
                                source: 'format',
                                message: `Cannot format ${file.path}: ${err instanceof Error ? err.message : String(err)}`
                              }
                            ])
                            return undefined
                          }
                        }}
                        toolbarStart={
                          <div className="inline-flex min-w-0 items-center gap-1.5 pe-1">
                            <span className="truncate font-mono text-[11px] font-medium text-kumi-fg-muted">
                              {file.path}
                            </span>
                            {isDirty ? (
                              <span
                                title="Unsaved changes"
                                className="inline-flex items-center gap-1 rounded-full bg-kumi-ring/14 px-1.5 py-0.2 font-mono text-[10px] font-medium text-kumi-ring"
                              >
                                <span className="inline-block h-1.5 w-1.5 rounded-full bg-kumi-ring" />
                                Unsaved
                              </span>
                            ) : null}
                          </div>
                        }
                        toolbarEnd={
                          <div className="inline-flex items-center gap-1 ps-1">
                            <button
                              type="button"
                              disabled={!isDirty}
                              onClick={() => {
                                void handleSaveFile(file.id, liveText)
                              }}
                              className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-45"
                            >
                              <Save size={11} />
                              <span>Save</span>
                            </button>
                            {ext === 'html' ||
                            ext === 'mmd' ||
                            ext === 'mermaid' ||
                            ext === 'csv' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  if (ext === 'mmd' || ext === 'mermaid') {
                                    openOrToggleLivePreview('active-mmd', true)
                                  } else if (ext === 'csv') {
                                    openOrToggleLivePreview('active-csv', true)
                                  } else {
                                    openOrToggleLivePreview(
                                      file.path === 'index.html' ? 'app' : 'active-html',
                                      true
                                    )
                                  }
                                }}
                                className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover"
                              >
                                <Eye size={11} />
                                <span>Preview</span>
                              </button>
                            ) : null}
                            {RUNNABLE_EXTENSIONS.has(ext) ? (
                              <button
                                type="button"
                                disabled={isRunning}
                                onClick={() => {
                                  void runCodeFile(file)
                                }}
                                className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover disabled:opacity-45"
                              >
                                <Play size={10.5} />
                                <span>Run</span>
                              </button>
                            ) : null}
                          </div>
                        }
                        className="h-full w-full rounded-none border-0"
                      />
                    )
                  }}
                />
              )}
            </div>

            <IdeConsoleDrawer
              open={consoleOpen}
              entries={consoleEntries}
              isRunning={isRunning}
              activeTargetLabel={activeFile?.path ?? 'beacon-web'}
              lastRunStatus={lastRunStatus}
              lastDurationMs={lastDurationMs}
              onRunActive={() => {
                void runCodeFile(activeFile)
              }}
              onStop={stopActiveRun}
              onClear={() => setConsoleEntries([])}
              onEntryClick={(entry) => {
                // Why: Console entries produced by runCodeFile attach { fileId, line } metadata for jump-to-source.
                const meta = entry.data as
                  | { readonly fileId?: string; readonly line?: number }
                  | undefined
                if (meta?.fileId) {
                  openFileInIde(meta.fileId, false)
                  setPendingJump({
                    fileId: meta.fileId,
                    line: meta.line ?? 1,
                    col: 1,
                    length: 1,
                    nonce: Date.now()
                  })
                }
              }}
              onClose={() => setConsoleOpen(false)}
            />
          </div>
        </WorkbenchCanvas>
      </SidebarWorkbench>
    </div>
  )
}
