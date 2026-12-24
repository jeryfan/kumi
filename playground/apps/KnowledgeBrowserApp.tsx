// Route #/docs: Beacon Team Wiki — hierarchical knowledge base built on SidebarWorkbench, TreeView, MarkdownEditor, MermaidViewer, OutlinePanel, and FilterBar (playground-only).
import { highlightCodeToHtml } from '@jeryfan/kumi/code-editor'
import { Content } from '@jeryfan/kumi/content'
import {
  applyFilterBarRules,
  FilterBar,
  type FilterFacet,
  type FilterPreset,
  type FilterRule,
  type FilterSortOption,
  type FilterSortValue
} from '@jeryfan/kumi/filter-bar'
import {
  computeMarkdownStats,
  DEFAULT_MARKDOWN_EDITOR_LABELS,
  extractMarkdownHeadings,
  MarkdownEditor,
  OutlinePanel,
  renderMarkdownBlocks,
  toggleMarkdownTaskAtLine,
  type MarkdownEditorCodeBlockContext,
  type MarkdownEditorMode,
  type MarkdownHeadingItem
} from '@jeryfan/kumi/markdown-editor'
import { MermaidViewer } from '@jeryfan/kumi/mermaid'
import {
  TreeView,
  type TreeContextMenuHelpers,
  type TreeContextMenuItem,
  type TreeDropPosition,
  type TreeNodeData
} from '@jeryfan/kumi/tree-view'
import { SidebarWorkbench, WorkbenchCanvas, WorkbenchSidebar } from '@jeryfan/kumi/workbench'
import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  BookmarkPlus,
  BookOpen,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Cloud,
  Code2,
  Compass,
  Copy,
  Database,
  Download,
  Eye,
  FilePlus2,
  FileText,
  FolderOpen,
  History,
  Home,
  Layers,
  ListTree,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  Rocket,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Tag,
  Trash2,
  X
} from 'lucide-react'
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { apiRequest } from '../apiClient.js'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { subscribeOwnedCollection } from '../firebase.js'
import { useStudioSettings } from '../studioSettings.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'

type WikiSpace = 'Company' | 'Engineering' | 'Product' | 'Operations'

interface WikiRevision {
  readonly id: string
  readonly summary: string
  readonly content: string
  readonly savedBy: string
  readonly savedAt: string
}

interface WikiPage {
  readonly id: string
  readonly parentId: string | null
  readonly order: number
  readonly title: string
  readonly icon: string
  readonly category: string
  readonly tags: readonly string[]
  readonly content: string
  readonly starred: boolean
  readonly revisions: readonly WikiRevision[]
  readonly updatedBy: string
  readonly updatedAt: string
}

interface RawWikiPage {
  readonly id: string
  readonly parentId?: string | null
  readonly order?: number
  readonly title?: string
  readonly icon?: string | null
  readonly category?: string
  readonly tags?: readonly unknown[]
  readonly content?: string
  readonly starred?: boolean
  readonly revisions?: readonly unknown[]
  readonly updatedBy?: string
  readonly updatedAt?: string
}

interface WikiSearchHit {
  readonly pageId: string
  readonly title: string
  readonly category: string
  readonly icon?: string | null
  readonly tags: readonly string[]
  readonly starred: boolean
  readonly snippet: string
  readonly matchCount: number
  readonly score: number
}

interface WikiBootstrapResponse {
  readonly bootstrapped: boolean
  readonly pages: readonly RawWikiPage[]
}

interface WikiSnapshotResponse {
  readonly snapshot: WikiRevision
  readonly page: RawWikiPage
}

interface QuickTemplate {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly icon: string
  readonly category: WikiSpace
  readonly tags: readonly string[]
  readonly title: string
  readonly content: string
}

const WIKI_SPACES: readonly WikiSpace[] = ['Company', 'Engineering', 'Product', 'Operations']

const SPACE_ACCENT_CLASS: Readonly<Record<WikiSpace, string>> = {
  Company: 'bg-kumi-info/12 text-kumi-info border-kumi-info/30',
  Engineering: 'bg-kumi-ring/12 text-kumi-ring border-kumi-ring/30',
  Product: 'bg-kumi-warning/12 text-kumi-warning border-kumi-warning/30',
  Operations: 'bg-kumi-success/12 text-kumi-success border-kumi-success/30'
}

const QUICK_TEMPLATES: readonly QuickTemplate[] = [
  {
    id: 'tpl-blank',
    name: 'Blank Page',
    description: 'Start from a clean Markdown document with headings, checklists, and diagrams.',
    icon: 'file-text',
    category: 'Engineering',
    tags: ['draft'],
    title: 'Untitled Page',
    content: ''
  },
  {
    id: 'tpl-rfc',
    name: 'Technical RFC',
    description:
      'Structured engineering proposal covering context, design, trade-offs, and rollout.',
    icon: 'layers',
    category: 'Engineering',
    tags: ['rfc', 'architecture'],
    title: 'RFC: Service Design Proposal',
    content: `**Status:** Draft · **Author:** You · **Reviewers:** Engineering

## 1. Context & Problem Statement

Describe the operational or product constraint this RFC addresses.

## 2. Proposed Architecture

\`\`\`mermaid
flowchart LR
    Client[API Client] --> Gateway[Edge Gateway]
    Gateway --> Worker[Async Worker]
    Worker --> Store[(Ledger DB)]
\`\`\`

## 3. Trade-offs & Alternatives Considered

| Option | Pros | Risks |
| --- | --- | --- |
| Proposed design | Predictable latency, idempotent retries | Extra queue hop |
| Synchronous write | Fewer moving parts | Tight coupling under burst traffic |

## 4. Rollout & Verification Plan

- [ ] Shadow traffic verification in staging
- [ ] 10% canary rollout with P99 & 5xx monitors
- [ ] Runbook updated and linked in \`#incidents\`
`
  },
  {
    id: 'tpl-meeting',
    name: 'Meeting Notes',
    description: 'Capture agenda, key metrics, decisions made, and follow-up owners.',
    icon: 'calendar',
    category: 'Company',
    tags: ['meeting', 'notes'],
    title: 'Team Sync Notes',
    content: `**Date:** ${new Date().toISOString().slice(0, 10)} · **Facilitator:** You

## 1. Metrics Check-in
- Active billable organizations:
- 7-day ingested events:
- Open SEV-2+ follow-ups:

## 2. Decisions Made
- Record concrete decisions and owners here.

## 3. Action Items
- [ ] Confirm owners and due dates before wrapping up
- [ ] Link relevant Work Studio issue IDs (\`ENG-*\`)
`
  },
  {
    id: 'tpl-postmortem',
    name: 'Incident Postmortem',
    description: 'Blameless incident summary, timeline, root cause, and preventative actions.',
    icon: 'shield-alert',
    category: 'Operations',
    tags: ['incident', 'postmortem', 'runbook'],
    title: 'Incident Postmortem',
    content: `**Severity:** SEV-2 · **Incident Commander:** You · **Status:** Mitigated

## 1. Executive Summary

Summarize customer impact, duration, and how service was restored.

## 2. Timeline (UTC)

| Time (UTC) | Event |
| --- | --- |
| 00:00 | Alert triggered in \`#incidents\` |
| 00:08 | Incident Commander acknowledged and began triage |
| 00:24 | Mitigation deployed and error rate returned to baseline |

## 3. Root Cause & Contributing Factors

Explain the underlying trigger and any monitoring or guardrail gaps.

## 4. Follow-up Action Items

- [ ] Add regression test covering boundary condition
- [ ] Tighten alert threshold or runbook triage steps
- [ ] Track remediation issue in Work Studio
`
  }
]

function createStarterWikiPages(): readonly WikiPage[] {
  const nowMs = Date.now()
  const hoursAgo = (hours: number): string => new Date(nowMs - hours * 3_600_000).toISOString()
  return [
    {
      id: 'wiki-welcome',
      parentId: null,
      order: 10,
      title: 'Welcome & Operating Principles',
      icon: 'compass',
      category: 'Company',
      tags: ['handbook', 'onboarding'],
      starred: true,
      content: `Beacon helps API-first engineering teams meter product usage, alert on quota spikes, and reconcile usage-based billing with zero revenue leakage.

## Operating Principles

- **Idempotency by default**: Every ingestion and billing endpoint must tolerate retries safely.
- **Observable latency**: Track P50/P99 timings and error budgets on every service boundary.
- **Write clear runbooks**: Every alert that pages an engineer links directly to a tested mitigation checklist.
`,
      revisions: [
        {
          id: 'rev-welcome-1',
          summary: 'Initial handbook version',
          content: 'Initial operating principles for the Beacon engineering handbook.',
          savedBy: 'Maya Lin',
          savedAt: hoursAgo(168)
        }
      ],
      updatedBy: 'Maya Lin',
      updatedAt: hoursAgo(2.5)
    },
    {
      id: 'wiki-weekly-sync',
      parentId: null,
      order: 20,
      title: 'Weekly Sync Template',
      icon: 'calendar',
      category: 'Company',
      tags: ['meeting', 'template'],
      starred: false,
      content: `## 1. Key Metrics
- Active billable organizations:
- 7-day ingested events:
- P99 ingestion latency:

## 2. Shipped This Week
- [ ] Highlight customer-facing launches

## 3. Risks & Blockers
- Call out dependencies and open SEV-2+ follow-ups
`,
      revisions: [],
      updatedBy: 'Alex Rivera',
      updatedAt: hoursAgo(5.5)
    },
    {
      id: 'wiki-architecture',
      parentId: null,
      order: 30,
      title: 'System Architecture Overview',
      icon: 'layers',
      category: 'Engineering',
      tags: ['architecture', 'metering', 'billing'],
      starred: true,
      content: `Beacon separates high-throughput event ingestion from financial ledger reconciliation so traffic bursts never degrade billing accuracy.

## Core Services

1. **Edge Ingest API**: Authenticates scoped API keys (\`ingest-only\`), enforces rate limits, and writes raw batches to durable storage.
2. **Rollup Worker**: Aggregates events into UTC hourly and daily usage counters with 24-hour idempotency deduplication.
3. **Alert Engine**: Evaluates 75%, 90%, and 100% quota thresholds and dispatches webhook/email alerts.
4. **Billing Reconciler**: Syncs tiered overages and active seats to Stripe with full webhook replay protection.

## Dataflow Topology

\`\`\`mermaid
flowchart TD
    API[Edge Ingest API] --> Queue[Event Stream]
    Queue --> Rollup[UTC Rollup Worker]
    Rollup --> Alerts[Threshold Alerts]
    Rollup --> Ledger[Billing Reconciler]
    Ledger --> Stripe[Stripe Invoices]
\`\`\`
`,
      revisions: [
        {
          id: 'rev-arch-1',
          summary: 'Added Mermaid dataflow diagram',
          content: 'Core ingestion and billing services overview.',
          savedBy: 'Kenji Sato',
          savedAt: hoursAgo(48)
        }
      ],
      updatedBy: 'Kenji Sato',
      updatedAt: hoursAgo(14)
    },
    {
      id: 'wiki-db-migration',
      parentId: 'wiki-architecture',
      order: 31,
      title: 'Database Migration Checklist',
      icon: 'database',
      category: 'Engineering',
      tags: ['architecture', 'runbook', 'database'],
      starred: false,
      content: `All schema migrations against the usage ledger must follow expand-and-contract deployment steps.

## Pre-Flight Checks
- [ ] Migration is strictly backward-compatible with the currently running release
- [ ] Indexes are created concurrently without locking active writes
- [ ] Backfill script runs in batches <= 5,000 rows with throttling
- [ ] Rollback script verified in staging
`,
      revisions: [],
      updatedBy: 'Priya Nair',
      updatedAt: hoursAgo(29)
    },
    {
      id: 'wiki-api-versioning',
      parentId: null,
      order: 40,
      title: 'API Design & Versioning Guide',
      icon: 'code',
      category: 'Engineering',
      tags: ['api', 'standards'],
      starred: false,
      content: `## Key Conventions
- Prefix public endpoints with \`/v1/\` and never introduce breaking response changes within a major version.
- Require \`Idempotency-Key\` headers on all mutation endpoints (\`POST /v1/events\`, \`POST /v1/invoices/preview\`).
- Support role-scoped keys: \`ingest-only\` tokens may only write events; \`read-only\` tokens may only read rollups and exports.
- Return RFC 7807 error objects with explicit machine-readable \`code\` and \`requestId\`.
`,
      revisions: [],
      updatedBy: 'Kenji Sato',
      updatedAt: hoursAgo(52)
    },
    {
      id: 'wiki-incident-runbook',
      parentId: null,
      order: 50,
      title: 'Incident Response Runbook',
      icon: 'shield-alert',
      category: 'Engineering',
      tags: ['runbook', 'incidents', 'on-call'],
      starred: true,
      content: `## Severity Matrix

| Severity | Definition | Target Ack | Update Cadence |
| --- | --- | --- | --- |
| SEV-1 | Ingest API down or double-billing detected | 10 min | Every 15 min |
| SEV-2 | Delayed rollups (>15 min) or webhook backlog | 30 min | Every 30 min |
| SEV-3 | Single-tenant export or UI degradation | 2 hours | Daily |

## Immediate Triage Steps
- [ ] Post incident summary in \`#incidents\` and designate Incident Commander
- [ ] Check dead-letter queue depth for Stripe webhooks (\`ENG-201\`)
- [ ] Verify UTC rollup worker lag and container RSS memory
- [ ] File postmortem page in Team Wiki within 48 hours of resolution
`,
      revisions: [],
      updatedBy: 'Priya Nair',
      updatedAt: hoursAgo(76)
    },
    {
      id: 'wiki-cycle18-prd',
      parentId: null,
      order: 60,
      title: 'Cycle 18 Metering & Billing PRD',
      icon: 'file-text',
      category: 'Product',
      tags: ['prd', 'billing', 'cycle-18'],
      starred: false,
      content: `## Goals
1. Eliminate webhook duplicate-billing edge cases via durable event idempotency (\`ENG-201\`).
2. Enable streaming CSV exports for >100k usage rows without OOM errors (\`ENG-202\`).
3. Ship proactive usage threshold alerts at 75%, 90%, and 100% quota (\`ENG-204\`).
4. Fix UTC rollover aggregation drift for non-UTC customer accounts (\`ENG-205\`).

## Pricing Tiers Reference
- **Starter**: $49/mo · 100k included events · $4.50 per 10k overage · $12/seat
- **Growth**: $249/mo · 500k included events · $3.20 per 10k overage · $18/seat
- **Enterprise**: $1,190/mo · 2.5M included events · $1.90 per 10k overage · $24/seat
`,
      revisions: [],
      updatedBy: 'Maya Lin',
      updatedAt: hoursAgo(102)
    },
    {
      id: 'wiki-release-playbook',
      parentId: null,
      order: 70,
      title: 'Release & Rollback Playbook',
      icon: 'rocket',
      category: 'Operations',
      tags: ['runbook', 'release'],
      starred: false,
      content: `## Canary Rollout
1. Deploy revision with 10% traffic split and monitor P99 latency + 5xx rate for 10 minutes.
2. Promote to 50% and confirm webhook DLQ remains at zero.
3. Promote to 100% and tag release commit.

## Instant Rollback
- Route 100% traffic back to the previous verified revision immediately if 5xx exceeds 0.5% or billing reconciliation assertions fail.
`,
      revisions: [],
      updatedBy: 'Alex Rivera',
      updatedAt: hoursAgo(134)
    }
  ]
}

function normalizeRevisions(raw: readonly unknown[] | undefined): readonly WikiRevision[] {
  if (!Array.isArray(raw)) return []
  const result: WikiRevision[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as Record<string, unknown> // Why: Narrowing untyped Firestore revision object fields safely.
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id : `rev-${result.length + 1}`
    result.push({
      id,
      summary:
        typeof rec.summary === 'string' && rec.summary.trim() ? rec.summary : 'Saved revision',
      content: typeof rec.content === 'string' ? rec.content : '',
      savedBy: typeof rec.savedBy === 'string' && rec.savedBy.trim() ? rec.savedBy : 'Team Member',
      savedAt:
        typeof rec.savedAt === 'string' && rec.savedAt ? rec.savedAt : new Date().toISOString()
    })
  }
  return result
}

function normalizeWikiPage(raw: RawWikiPage): WikiPage {
  const tags: string[] = []
  if (Array.isArray(raw.tags)) {
    for (const t of raw.tags) {
      if (typeof t === 'string' && t.trim()) {
        tags.push(t.trim())
      }
    }
  }
  return {
    id: String(raw.id),
    parentId: typeof raw.parentId === 'string' && raw.parentId.trim() ? raw.parentId.trim() : null,
    order: typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : 0,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : 'Untitled Page',
    icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon : 'file-text',
    category:
      typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : 'Engineering',
    tags,
    content: typeof raw.content === 'string' ? raw.content : '',
    starred: Boolean(raw.starred),
    revisions: normalizeRevisions(raw.revisions),
    updatedBy: typeof raw.updatedBy === 'string' && raw.updatedBy.trim() ? raw.updatedBy : 'You',
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date().toISOString()
  }
}

function sortWikiPages(list: readonly WikiPage[]): readonly WikiPage[] {
  return list.toSorted((a, b) => {
    if (a.order !== b.order) return a.order - b.order
    return a.title.localeCompare(b.title)
  })
}

function renderPageIcon(iconName?: string | null, size = 14): ReactNode {
  switch (iconName) {
    case 'compass':
      return <Compass size={size} className="text-kumi-info" />
    case 'calendar':
      return <Calendar size={size} className="text-kumi-warning" />
    case 'layers':
      return <Layers size={size} className="text-kumi-ring" />
    case 'database':
      return <Database size={size} className="text-kumi-info" />
    case 'code':
      return <Code2 size={size} className="text-kumi-ring" />
    case 'shield-alert':
      return <ShieldAlert size={size} className="text-kumi-danger" />
    case 'rocket':
      return <Rocket size={size} className="text-kumi-success" />
    default:
      return <FileText size={size} className="text-kumi-fg-muted" />
  }
}

function getSpaceBadgeClass(category: string): string {
  if (
    category === 'Company' ||
    category === 'Engineering' ||
    category === 'Product' ||
    category === 'Operations'
  ) {
    return SPACE_ACCENT_CLASS[category]
  }
  return 'bg-kumi-surface-subtle text-kumi-fg-muted border-kumi-border'
}

function formatRelativeTime(iso: string): string {
  const timestamp = Date.parse(iso)
  if (Number.isNaN(timestamp)) return 'Just now'
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (diffSec < 45) return 'Just now'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
  const days = Math.floor(diffSec / 86400)
  if (days < 7) return `${days}d ago`
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric'
  })
}

function formatTimestamp(iso: string): string {
  const timestamp = Date.parse(iso)
  if (Number.isNaN(timestamp)) return iso
  return new Date(timestamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function extractPlainExcerpt(markdown: string): string {
  const withoutBlocks = markdown.replace(/```[\s\S]*?```/g, ' ')
  const lines: string[] = []
  for (const rawLine of withoutBlocks.split(/\r\n|\n|\r/)) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    // Skip markdown table divider rows (e.g. | --- | --- |)
    if (/^\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed)) continue
    let line = trimmed
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-*+]\s+\[[ xX]\]\s+/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+\.\s+/, '')
    if (line.includes('|')) {
      line = line
        .replace(/^\|+|\|+$/g, '')
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(' · ')
    }
    line = line.replace(/[*_`>#[\]]/g, '').trim()
    if (line) lines.push(line)
  }
  const cleaned = lines.join(' · ').replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'Empty page.'
  if (cleaned.length <= 150) return cleaned
  const cut = cleaned.slice(0, 148)
  const lastSpace = cut.lastIndexOf(' ')
  const safe = lastSpace > 80 ? cut.slice(0, lastSpace) : cut
  return `${safe.replace(/[\s·,;:.]+$/, '')}…`
}

function isDescendantOrSelfPage(
  pagesById: ReadonlyMap<string, WikiPage>,
  ancestorId: string,
  candidateId: string | null
): boolean {
  let cursor = candidateId
  const visited = new Set<string>()
  while (cursor) {
    if (cursor === ancestorId) return true
    if (visited.has(cursor)) return false
    visited.add(cursor)
    cursor = pagesById.get(cursor)?.parentId ?? null
  }
  return false
}

function getAncestorChain(
  pagesById: ReadonlyMap<string, WikiPage>,
  page: WikiPage
): readonly WikiPage[] {
  const chain: WikiPage[] = []
  let cursor = page.parentId
  const visited = new Set<string>([page.id])
  while (cursor && !visited.has(cursor)) {
    const parent = pagesById.get(cursor)
    if (!parent) break
    visited.add(parent.id)
    chain.unshift(parent)
    cursor = parent.parentId
  }
  return chain
}

function searchPagesLocally(
  pages: readonly WikiPage[],
  rawQuery: string
): readonly WikiSearchHit[] {
  const needle = rawQuery.trim().toLowerCase()
  if (!needle) return []
  const tokens = needle.split(/[^a-z0-9_]+/).filter((t) => t.length > 1)
  const effectiveTokens = tokens.length > 0 ? tokens : [needle]
  const hits: WikiSearchHit[] = []

  for (const page of pages) {
    const haystack =
      `${page.title}\n${page.tags.join(' ')}\n${page.category}\n${page.content}`.toLowerCase()
    const exactCount = haystack.split(needle).length - 1
    const tokenHits = effectiveTokens.filter((tok) => haystack.includes(tok)).length
    if (exactCount === 0 && tokenHits === 0) continue

    let snippet = ''
    for (const line of page.content.split('\n')) {
      const lowerLine = line.toLowerCase()
      if (lowerLine.includes(needle) || effectiveTokens.some((tok) => lowerLine.includes(tok))) {
        snippet = line.trim().slice(0, 160)
        break
      }
    }
    if (!snippet) {
      snippet = extractPlainExcerpt(page.content)
    }

    const titleBoost = page.title.toLowerCase().includes(needle) ? 0.35 : 0
    const tagBoost = page.tags.some((t) => t.toLowerCase().includes(needle)) ? 0.2 : 0
    const score = Number(
      Math.min(
        1,
        (tokenHits / effectiveTokens.length) * 0.55 +
          Math.min(0.25, exactCount * 0.08) +
          titleBoost +
          tagBoost
      ).toFixed(3)
    )
    hits.push({
      pageId: page.id,
      title: page.title,
      category: page.category,
      icon: page.icon,
      tags: page.tags,
      starred: page.starred,
      snippet,
      matchCount: Math.max(exactCount, tokenHits),
      score
    })
  }

  return hits.toSorted((a, b) => b.score - a.score || b.matchCount - a.matchCount).slice(0, 30)
}

function getOffsetForLine(text: string, targetLine: number): number {
  if (targetLine <= 1) return 0
  let line = 1
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') {
      line += 1
      if (line === targetLine) return i + 1
    }
  }
  return text.length
}

function downloadMarkdownFile(title: string, content: string): void {
  if (typeof document === 'undefined') return
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'wiki-page'
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${slug}.md`
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

interface DiffLine {
  readonly kind: 'same' | 'added' | 'removed'
  readonly text: string
}

function computeSimpleLineDiff(beforeText: string, afterText: string): readonly DiffLine[] {
  const beforeLines = beforeText.split('\n')
  const afterLines = afterText.split('\n')
  const beforeSet = new Set(beforeLines)
  const afterSet = new Set(afterLines)
  const diff: DiffLine[] = []

  const maxLen = Math.max(beforeLines.length, afterLines.length)
  for (let i = 0; i < maxLen; i += 1) {
    const b = beforeLines[i]
    const a = afterLines[i]
    if (b === a && b !== undefined) {
      diff.push({ kind: 'same', text: b })
    } else {
      if (b !== undefined) {
        diff.push({ kind: afterSet.has(b) ? 'same' : 'removed', text: b })
      }
      if (a !== undefined && a !== b) {
        diff.push({ kind: beforeSet.has(a) ? 'same' : 'added', text: a })
      }
    }
  }
  return diff
}

function stripDuplicateLeadingH1(
  markdown: string,
  pageTitle?: string
): { readonly body: string; readonly strippedLines: number } {
  const normalizedTitle = (pageTitle ?? '').trim().toLowerCase()
  if (!normalizedTitle) return { body: markdown, strippedLines: 0 }
  const lines = markdown.split(/\r\n|\n|\r/)
  let idx = 0
  while (idx < lines.length && (lines[idx] ?? '').trim() === '') {
    idx += 1
  }
  const firstLine = lines[idx] ?? ''
  const match = /^ {0,3}#\s+(.+?)\s*#*\s*$/.exec(firstLine)
  if (!match) return { body: markdown, strippedLines: 0 }
  const headingText = (match[1] ?? '').trim().toLowerCase()
  if (headingText !== normalizedTitle) return { body: markdown, strippedLines: 0 }
  let nextIdx = idx + 1
  while (nextIdx < lines.length && (lines[nextIdx] ?? '').trim() === '') {
    nextIdx += 1
  }
  return {
    body: lines.slice(nextIdx).join('\n'),
    strippedLines: nextIdx
  }
}

function renderWikiCodeBlock({ code, language }: MarkdownEditorCodeBlockContext): ReactNode {
  if (language.toLowerCase() === 'mermaid') {
    const isHorizontal = /^\s*(?:flowchart|graph)\s+(?:LR|RL)\b/im.test(code)
    return (
      <div
        className={`my-4 overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-surface ${
          isHorizontal ? 'h-[240px] min-h-[220px]' : 'h-[380px] min-h-[340px]'
        }`}
      >
        <MermaidViewer
          source={{ kind: 'text', text: code }}
          toolbar="embedded"
          className="h-full rounded-none border-0"
        />
      </div>
    )
  }
  return null
}

const WikiMarkdownPreview = memo(function WikiMarkdownPreview({
  content,
  title,
  onToggleTask,
  readOnly = false
}: {
  readonly content: string
  readonly title?: string
  readonly onToggleTask?: (lineIndex: number, checked: boolean) => void
  readonly readOnly?: boolean
}): ReactNode {
  const { body, strippedLines } = useMemo(
    () => stripDuplicateLeadingH1(content, title),
    [content, title]
  )

  const handleToggle = useCallback(
    (lineIndex: number, checked: boolean) => {
      onToggleTask?.(lineIndex + strippedLines, checked)
    },
    [onToggleTask, strippedLines]
  )

  const rendered = useMemo(
    () =>
      renderMarkdownBlocks(body, {
        highlightCode: highlightCodeToHtml,
        renderCodeBlock: renderWikiCodeBlock,
        onToggleTask: onToggleTask ? handleToggle : undefined,
        readOnly: readOnly || !onToggleTask,
        labels: {
          emptyPreview: 'Start typing in Write or Split mode, or type / for blocks.'
        }
      }),
    [body, handleToggle, onToggleTask, readOnly]
  )

  return <div className="kumi-md-prose mx-auto max-w-[78ch] px-6 py-5 sm:px-8">{rendered}</div>
})

export function KnowledgeBrowserApp(): ReactNode {
  const { user } = useWorkspaceAuth()
  const { settings } = useStudioSettings()
  const search = useSearch({ from: '/docs' })
  const navigate = useNavigate({ from: '/docs' })

  const [pages, setPages] = useState<readonly WikiPage[]>(() =>
    sortWikiPages(createStarterWikiPages())
  )
  const [activePageId, setActivePageId] = useState<string | null>(() => search.tab ?? null)
  const [expandedIds, setExpandedIds] = useState<readonly string[]>(() => ['wiki-architecture'])
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [rightPanelOpen, setRightPanelOpen] = useState(false)
  const [rightPanelTab, setRightPanelTab] = useState<'outline' | 'history'>('outline')
  const [editorMode, setEditorMode] = useState<MarkdownEditorMode>('preview')
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null)

  const [draftContentById, setDraftContentById] = useState<Readonly<Record<string, string>>>({})
  const [draftTitleById, setDraftTitleById] = useState<Readonly<Record<string, string>>>({})
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [syncNotice, setSyncNotice] = useState<string | null>(null)

  // Sidebar search state (POST /api/docs/search + local fallback)
  const [sidebarQuery, setSidebarQuery] = useState('')
  const [searchResults, setSearchResults] = useState<readonly WikiSearchHit[]>([])
  const [isSearching, setIsSearching] = useState(false)

  // Metadata header & tree delete confirmation controls
  const [addingTag, setAddingTag] = useState(false)
  const [newTagInput, setNewTagInput] = useState('')
  const [spacePickerOpen, setSpacePickerOpen] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [pendingTreeDeletePageId, setPendingTreeDeletePageId] = useState<string | null>(null)

  // Revision history controls
  const [snapshotSummary, setSnapshotSummary] = useState('')
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false)
  const [restoringRevId, setRestoringRevId] = useState<string | null>(null)
  const [previewRevisionId, setPreviewRevisionId] = useState<string | null>(null)
  const [compareRevision, setCompareRevision] = useState<WikiRevision | null>(null)

  // Home dashboard FilterBar state
  const [homeFilterRules, setHomeFilterRules] = useState<readonly FilterRule[]>([])
  const [homeSearchQuery, setHomeSearchQuery] = useState('')
  const [homeSort, setHomeSort] = useState<FilterSortValue | null>({
    field: 'updatedAt',
    direction: 'desc'
  })

  const editorContainerRef = useRef<HTMLDivElement | null>(null)
  const titleInputRef = useRef<HTMLInputElement | null>(null)
  const spacePickerRef = useRef<HTMLDivElement | null>(null)
  const directorySectionRef = useRef<HTMLElement | null>(null)
  const autosaveTimerRef = useRef<number | null>(null)
  const bootstrapSettledUidRef = useRef<string | null>(null)
  const pagesRef = useRef(pages)
  pagesRef.current = pages

  const actorName = useMemo(() => {
    if (user?.displayName?.trim()) return user.displayName.trim()
    if (user?.email) return user.email.split('@')[0] ?? 'You'
    return 'You'
  }, [user])

  const pagesById = useMemo(() => {
    const map = new Map<string, WikiPage>()
    for (const page of pages) {
      map.set(page.id, page)
    }
    return map
  }, [pages])

  const activePage = activePageId ? (pagesById.get(activePageId) ?? null) : null
  const pendingTreeDeletePage = pendingTreeDeletePageId
    ? (pagesById.get(pendingTreeDeletePageId) ?? null)
    : null
  const currentDraftContent = activePage
    ? (draftContentById[activePage.id] ?? activePage.content)
    : ''
  const currentDraftTitle = activePage ? (draftTitleById[activePage.id] ?? activePage.title) : ''
  const isDirty = activePage
    ? currentDraftContent !== activePage.content || currentDraftTitle !== activePage.title
    : false

  // URL search sync (?tab=<pageId>)
  useEffect(() => {
    const nextTab = activePage ? activePage.id : undefined
    if (nextTab !== search.tab) {
      void navigate({
        search: { tab: nextTab },
        replace: true
      })
    }
  }, [activePage, navigate, search.tab])

  // Clear ephemeral per-page UI state when switching pages
  useEffect(() => {
    setConfirmDeleteId(null)
    setAddingTag(false)
    setNewTagInput('')
    setSpacePickerOpen(false)
    setPreviewRevisionId(null)
    setCompareRevision(null)
    setActiveHeadingId(null)
  }, [activePageId])

  // Dismiss Compare Revision modal, Tree Delete confirm modal, and Space Picker on Escape / outside click
  useEffect(() => {
    if (!compareRevision && !pendingTreeDeletePageId && !spacePickerOpen) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (pendingTreeDeletePageId) {
        event.preventDefault()
        setPendingTreeDeletePageId(null)
      } else if (compareRevision) {
        event.preventDefault()
        setCompareRevision(null)
      } else if (spacePickerOpen) {
        event.preventDefault()
        setSpacePickerOpen(false)
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!spacePickerOpen) return
      const target = event.target
      if (target instanceof Node && spacePickerRef.current?.contains(target)) return
      setSpacePickerOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [compareRevision, pendingTreeDeletePageId, spacePickerOpen])

  // Cloud bootstrap + Firestore live subscription when signed in
  useEffect(() => {
    if (!user) {
      bootstrapSettledUidRef.current = null
      return
    }
    let cancelled = false
    const uid = user.uid

    void apiRequest<WikiBootstrapResponse>('/api/docs/bootstrap', {
      method: 'POST',
      requireAuth: true
    })
      .then((res) => {
        if (cancelled) return
        bootstrapSettledUidRef.current = uid
        if (Array.isArray(res.pages)) {
          setPages(sortWikiPages(res.pages.map(normalizeWikiPage)))
        }
      })
      .catch(() => {
        // Why: Static preview environments without FastAPI remain functional via Firestore or local seed.
        if (!cancelled) {
          bootstrapSettledUidRef.current = uid
        }
      })

    const unsubscribe = subscribeOwnedCollection<RawWikiPage>(
      'wiki_pages',
      uid,
      (docs) => {
        if (cancelled) return
        if (docs.length > 0 || bootstrapSettledUidRef.current === uid) {
          const normalized = sortWikiPages(docs.map(normalizeWikiPage))
          setPages(normalized)
        }
      },
      () => {
        // Why: subscribeOwnedCollection reports structured Firestore diagnostics; local state stays interactive.
      }
    )

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [user])

  // Sidebar search calling POST /api/docs/search with instant local fallback
  useEffect(() => {
    const trimmed = sidebarQuery.trim()
    if (!trimmed) {
      setSearchResults([])
      setIsSearching(false)
      return
    }

    const controller = new AbortController()
    setIsSearching(true)
    const timer = window.setTimeout(() => {
      const serializedPages = pagesRef.current.map((p) => ({
        id: p.id,
        title: p.title,
        category: p.category,
        icon: p.icon,
        tags: [...p.tags],
        starred: p.starred,
        content: p.content
      }))

      void apiRequest<readonly WikiSearchHit[]>('/api/docs/search', {
        method: 'POST',
        body: { query: trimmed, pages: serializedPages },
        signal: controller.signal
      })
        .then((hits) => {
          if (!controller.signal.aborted) {
            setSearchResults(Array.isArray(hits) ? hits : [])
            setIsSearching(false)
          }
        })
        .catch(() => {
          // Why: Fall back immediately to local full-text search when backend API is offline.
          if (!controller.signal.aborted) {
            setSearchResults(searchPagesLocally(pagesRef.current, trimmed))
            setIsSearching(false)
          }
        })
    }, 160)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [sidebarQuery])

  // Clear pending autosave timer on unmount
  useEffect(
    () => () => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current)
      }
    },
    []
  )

  const persistPageToBackend = useCallback(
    async (page: WikiPage, options: { readonly includeRevisions?: boolean } = {}) => {
      if (!user) return
      const body: Record<string, unknown> = {
        id: page.id,
        parentId: page.parentId,
        order: page.order,
        title: page.title.trim() || 'Untitled Page',
        icon: page.icon,
        category: page.category,
        tags: [...page.tags],
        content: page.content,
        starred: page.starred,
        updatedBy: actorName
      }
      if (options.includeRevisions) {
        body.revisions = page.revisions
      }
      try {
        const saved = await apiRequest<RawWikiPage>(
          `/api/docs/pages/${encodeURIComponent(page.id)}`,
          {
            method: 'PUT',
            body,
            requireAuth: true
          }
        )
        const normalized = normalizeWikiPage(saved)
        setPages((prev) =>
          sortWikiPages(
            prev.some((item) => item.id === normalized.id)
              ? prev.map((item) => (item.id === normalized.id ? normalized : item))
              : [...prev, normalized]
          )
        )
        setSyncNotice(null)
      } catch {
        // Why: Preserve optimistic local state cleanly if backend API is temporarily unavailable.
        setSyncNotice('Saved locally (cloud sync pending)')
      }
    },
    [actorName, user]
  )

  const commitPagePatch = useCallback(
    (
      pageId: string,
      patch: Partial<Omit<WikiPage, 'id'>>,
      options: { readonly includeRevisions?: boolean } = {}
    ): WikiPage | null => {
      const existing = pagesRef.current.find((p) => p.id === pageId)
      if (!existing) return null
      const now = new Date().toISOString()
      const updated: WikiPage = {
        ...existing,
        ...patch,
        title: (patch.title ?? existing.title).trim() || 'Untitled Page',
        updatedBy: actorName,
        updatedAt: now
      }
      setPages((prev) => sortWikiPages(prev.map((p) => (p.id === pageId ? updated : p))))
      setSaveState('saving')
      void persistPageToBackend(updated, options).finally(() => {
        setSaveState('saved')
      })
      return updated
    },
    [actorName, persistPageToBackend]
  )

  const openPage = useCallback((pageId: string) => {
    setActivePageId(pageId)
    setEditorMode('preview')
    setPages((prev) => {
      const map = new Map(prev.map((p) => [p.id, p]))
      const target = map.get(pageId)
      if (target?.parentId) {
        const ancestors = getAncestorChain(map, target).map((a) => a.id)
        if (ancestors.length > 0) {
          setExpandedIds((curr) => Array.from(new Set([...curr, ...ancestors])))
        }
      }
      return prev
    })
  }, [])

  const handleCreatePage = useCallback(
    (opts?: {
      readonly parentId?: string | null
      readonly title?: string
      readonly category?: WikiSpace
      readonly icon?: string
      readonly tags?: readonly string[]
      readonly content?: string
      readonly focusTitle?: boolean
      readonly mode?: MarkdownEditorMode
    }) => {
      const parentId = opts?.parentId ?? null
      const parent = parentId ? pagesRef.current.find((p) => p.id === parentId) : null
      const siblings = pagesRef.current.filter((p) => p.parentId === parentId)
      const maxOrder = siblings.reduce((max, p) => Math.max(max, p.order), 0)
      const now = new Date().toISOString()
      const id = `wiki-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      const title = opts?.title?.trim() || 'Untitled Page'
      const initialContent = opts?.content ?? ''
      const created: WikiPage = {
        id,
        parentId,
        order: maxOrder + 10,
        title,
        icon: opts?.icon ?? 'file-text',
        category: opts?.category ?? parent?.category ?? 'Engineering',
        tags: opts?.tags ?? [],
        content: initialContent,
        starred: false,
        revisions: [],
        updatedBy: actorName,
        updatedAt: now
      }

      setPages((prev) => sortWikiPages([...prev, created]))
      if (parentId) {
        setExpandedIds((prev) => (prev.includes(parentId) ? prev : [...prev, parentId]))
      }
      setActivePageId(created.id)
      setEditorMode(opts?.mode ?? (initialContent.trim().length > 0 ? 'split' : 'write'))
      setSaveState('saving')
      void persistPageToBackend(created, { includeRevisions: true }).finally(() => {
        setSaveState('saved')
      })

      if (opts?.focusTitle) {
        requestAnimationFrame(() => {
          titleInputRef.current?.focus()
          titleInputRef.current?.select()
        })
      }
      return created
    },
    [actorName, persistPageToBackend]
  )

  const handleCreateFromTemplate = useCallback(
    (tpl: QuickTemplate) => {
      handleCreatePage({
        parentId: null,
        title: tpl.title,
        category: tpl.category,
        icon: tpl.icon,
        tags: tpl.tags,
        content: tpl.content,
        focusTitle: tpl.id === 'tpl-blank',
        mode: tpl.id === 'tpl-blank' ? 'write' : 'split'
      })
    },
    [handleCreatePage]
  )

  const handleDuplicatePage = useCallback(
    (pageId: string) => {
      const source = pagesRef.current.find((p) => p.id === pageId)
      if (!source) return
      const siblings = pagesRef.current.filter((p) => p.parentId === source.parentId)
      const maxOrder = siblings.reduce((max, p) => Math.max(max, p.order), source.order)
      const now = new Date().toISOString()
      const id = `wiki-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      const duplicate: WikiPage = {
        ...source,
        id,
        order: maxOrder + 5,
        title: `${source.title} (Copy)`,
        starred: false,
        revisions: [],
        updatedBy: actorName,
        updatedAt: now
      }
      setPages((prev) => sortWikiPages([...prev, duplicate]))
      setActivePageId(duplicate.id)
      setEditorMode('preview')
      void persistPageToBackend(duplicate, { includeRevisions: true })
    },
    [actorName, persistPageToBackend]
  )

  const handleDeletePage = useCallback(
    (pageId: string) => {
      const target = pagesRef.current.find((p) => p.id === pageId)
      if (!target) return
      const parentFallback = target.parentId
      const now = new Date().toISOString()

      setPages((prev) =>
        sortWikiPages(
          prev
            .filter((p) => p.id !== pageId)
            .map((p) =>
              p.parentId === pageId ? { ...p, parentId: parentFallback, updatedAt: now } : p
            )
        )
      )
      setDraftContentById((prev) => {
        if (!(pageId in prev)) return prev
        const next = { ...prev }
        delete next[pageId]
        return next
      })
      setDraftTitleById((prev) => {
        if (!(pageId in prev)) return prev
        const next = { ...prev }
        delete next[pageId]
        return next
      })
      setConfirmDeleteId(null)
      setPendingTreeDeletePageId(null)
      if (activePageId === pageId) {
        setActivePageId(parentFallback ?? null)
      }

      if (user) {
        void apiRequest<{ deleted: boolean }>(`/api/docs/pages/${encodeURIComponent(pageId)}`, {
          method: 'DELETE',
          requireAuth: true
        }).catch(() => {
          // Why: Optimistic removal keeps local UI responsive if backend API is unavailable.
          setSyncNotice('Deleted locally (cloud sync pending)')
        })
      }
    },
    [activePageId, user]
  )

  const handleMovePage = useCallback(
    (sourceId: string, targetId: string, position: TreeDropPosition) => {
      if (sourceId === targetId) return
      const currentMap = new Map(pagesRef.current.map((p) => [p.id, p]))
      const source = currentMap.get(sourceId)
      const target = currentMap.get(targetId)
      if (!source || !target) return

      const nextParentId = position === 'inside' ? target.id : target.parentId
      if (isDescendantOrSelfPage(currentMap, source.id, nextParentId)) {
        return
      }

      const siblings = sortWikiPages(
        pagesRef.current.filter((p) => p.parentId === nextParentId && p.id !== source.id)
      )

      let nextOrder: number
      if (position === 'inside') {
        const last = siblings[siblings.length - 1]
        nextOrder = last ? last.order + 10 : 10
      } else {
        const targetIdx = siblings.findIndex((p) => p.id === target.id)
        if (targetIdx === -1) {
          nextOrder = target.order + (position === 'after' ? 5 : -5)
        } else if (position === 'before') {
          const prevSibling = siblings[targetIdx - 1]
          nextOrder = prevSibling ? (prevSibling.order + target.order) / 2 : target.order - 10
        } else {
          const nextSibling = siblings[targetIdx + 1]
          nextOrder = nextSibling ? (target.order + nextSibling.order) / 2 : target.order + 10
        }
      }

      if (position === 'inside') {
        setExpandedIds((prev) => (prev.includes(target.id) ? prev : [...prev, target.id]))
      }

      commitPagePatch(source.id, { parentId: nextParentId, order: nextOrder })
    },
    [commitPagePatch]
  )

  const handleRenamePage = useCallback(
    (pageId: string, nextTitle: string) => {
      const cleaned = nextTitle.trim()
      if (!cleaned) return
      setDraftTitleById((prev) => {
        if (!(pageId in prev)) return prev
        const next = { ...prev }
        delete next[pageId]
        return next
      })
      commitPagePatch(pageId, { title: cleaned })
    },
    [commitPagePatch]
  )

  const handleToggleStar = useCallback(
    (pageId: string) => {
      const existing = pagesRef.current.find((p) => p.id === pageId)
      if (!existing) return
      commitPagePatch(pageId, { starred: !existing.starred })
    },
    [commitPagePatch]
  )

  const scheduleAutosave = useCallback(
    (pageId: string, nextTitle: string, nextContent: string) => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current)
      }
      autosaveTimerRef.current = window.setTimeout(() => {
        autosaveTimerRef.current = null
        commitPagePatch(pageId, { title: nextTitle, content: nextContent })
      }, 850)
    },
    [commitPagePatch]
  )

  const handleDraftContentChange = useCallback(
    (pageId: string, nextContent: string) => {
      setDraftContentById((prev) => ({ ...prev, [pageId]: nextContent }))
      setSaveState('idle')
      const page = pagesRef.current.find((p) => p.id === pageId)
      const title = draftTitleById[pageId] ?? page?.title ?? 'Untitled Page'
      scheduleAutosave(pageId, title, nextContent)
    },
    [draftTitleById, scheduleAutosave]
  )

  const handleDraftTitleChange = useCallback(
    (pageId: string, nextTitle: string) => {
      setDraftTitleById((prev) => ({ ...prev, [pageId]: nextTitle }))
      setSaveState('idle')
      const page = pagesRef.current.find((p) => p.id === pageId)
      const content = draftContentById[pageId] ?? page?.content ?? ''
      scheduleAutosave(pageId, nextTitle, content)
    },
    [draftContentById, scheduleAutosave]
  )

  const flushActiveSave = useCallback((): WikiPage | null => {
    if (!activePage) return null
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current)
      autosaveTimerRef.current = null
    }
    const nextTitle = (draftTitleById[activePage.id] ?? activePage.title).trim() || 'Untitled Page'
    const nextContent = draftContentById[activePage.id] ?? activePage.content
    setDraftTitleById((prev) => {
      if (!(activePage.id in prev)) return prev
      const next = { ...prev }
      delete next[activePage.id]
      return next
    })
    setDraftContentById((prev) => {
      if (!(activePage.id in prev)) return prev
      const next = { ...prev }
      delete next[activePage.id]
      return next
    })
    return commitPagePatch(activePage.id, {
      title: nextTitle,
      content: nextContent
    })
  }, [activePage, commitPagePatch, draftContentById, draftTitleById])

  const handleSaveSnapshot = useCallback(
    async (explicitSummary?: string) => {
      if (!activePage || isSavingSnapshot) return
      const summary = (explicitSummary ?? snapshotSummary).trim() || 'Manual snapshot'
      const contentToSave = draftContentById[activePage.id] ?? activePage.content
      const titleToSave =
        (draftTitleById[activePage.id] ?? activePage.title).trim() || 'Untitled Page'

      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current)
        autosaveTimerRef.current = null
      }

      setIsSavingSnapshot(true)
      const now = new Date().toISOString()
      const localSnapshot: WikiRevision = {
        id: `rev-${Date.now()}`,
        summary,
        content: contentToSave,
        savedBy: actorName,
        savedAt: now
      }

      // Optimistic local update
      const optimisticUpdated: WikiPage = {
        ...activePage,
        title: titleToSave,
        content: contentToSave,
        revisions: [localSnapshot, ...activePage.revisions].slice(0, 20),
        updatedBy: actorName,
        updatedAt: now
      }
      setPages((prev) =>
        sortWikiPages(prev.map((p) => (p.id === activePage.id ? optimisticUpdated : p)))
      )
      setDraftContentById((prev) => {
        const next = { ...prev }
        delete next[activePage.id]
        return next
      })
      setDraftTitleById((prev) => {
        const next = { ...prev }
        delete next[activePage.id]
        return next
      })
      setSnapshotSummary('')
      setSaveState('saved')

      if (user) {
        try {
          // Ensure latest metadata/title is saved before creating snapshot on backend.
          await apiRequest<RawWikiPage>(`/api/docs/pages/${encodeURIComponent(activePage.id)}`, {
            method: 'PUT',
            body: {
              id: activePage.id,
              parentId: activePage.parentId,
              order: activePage.order,
              title: titleToSave,
              icon: activePage.icon,
              category: activePage.category,
              tags: [...activePage.tags],
              content: contentToSave,
              starred: activePage.starred,
              updatedBy: actorName
            },
            requireAuth: true
          })
          const res = await apiRequest<WikiSnapshotResponse>(
            `/api/docs/pages/${encodeURIComponent(activePage.id)}/snapshots`,
            {
              method: 'POST',
              body: {
                summary,
                content: contentToSave,
                savedBy: actorName
              },
              requireAuth: true
            }
          )
          const serverPage = normalizeWikiPage(res.page)
          setPages((prev) =>
            sortWikiPages(prev.map((p) => (p.id === serverPage.id ? serverPage : p)))
          )
          setSyncNotice(null)
        } catch {
          // Why: Keep local snapshot revision available when backend API is unreachable.
          setSyncNotice('Snapshot saved locally (cloud sync pending)')
        }
      }
      setIsSavingSnapshot(false)
    },
    [
      activePage,
      actorName,
      draftContentById,
      draftTitleById,
      isSavingSnapshot,
      snapshotSummary,
      user
    ]
  )

  const handleRestoreRevision = useCallback(
    async (pageId: string, revision: WikiRevision) => {
      const targetPage = pagesRef.current.find((p) => p.id === pageId)
      if (!targetPage || restoringRevId) return

      setRestoringRevId(revision.id)
      const now = new Date().toISOString()
      const currentContent = draftContentById[pageId] ?? targetPage.content
      const backup: WikiRevision = {
        id: `rev-${Date.now()}`,
        summary: `Auto-saved before restoring '${revision.summary.slice(0, 60)}'`,
        content: currentContent,
        savedBy: actorName,
        savedAt: now
      }

      const optimisticRestored: WikiPage = {
        ...targetPage,
        content: revision.content,
        revisions: [backup, ...targetPage.revisions].slice(0, 20),
        updatedBy: actorName,
        updatedAt: now
      }
      setPages((prev) => sortWikiPages(prev.map((p) => (p.id === pageId ? optimisticRestored : p))))
      setDraftContentById((prev) => {
        const next = { ...prev }
        delete next[pageId]
        return next
      })
      setCompareRevision(null)
      setPreviewRevisionId(null)
      setSaveState('saved')

      if (user) {
        try {
          const restored = await apiRequest<RawWikiPage>(
            `/api/docs/pages/${encodeURIComponent(pageId)}/restore/${encodeURIComponent(revision.id)}`,
            {
              method: 'POST',
              requireAuth: true
            }
          )
          const normalized = normalizeWikiPage(restored)
          setPages((prev) =>
            sortWikiPages(prev.map((p) => (p.id === normalized.id ? normalized : p)))
          )
          setSyncNotice(null)
        } catch {
          // Why: Keep local restoration applied cleanly when backend API cannot be reached.
          setSyncNotice('Revision restored locally (cloud sync pending)')
        }
      }
      setRestoringRevId(null)
    },
    [actorName, draftContentById, restoringRevId, user]
  )

  const handleAddTag = useCallback(
    (page: WikiPage, rawTag: string) => {
      const normalized = rawTag.trim().toLowerCase().replace(/^#+/, '').replace(/\s+/g, '-')
      if (!normalized || page.tags.includes(normalized)) {
        setNewTagInput('')
        setAddingTag(false)
        return
      }
      commitPagePatch(page.id, { tags: [...page.tags, normalized] })
      setNewTagInput('')
      setAddingTag(false)
    },
    [commitPagePatch]
  )

  const handleRemoveTag = useCallback(
    (page: WikiPage, tagToRemove: string) => {
      commitPagePatch(page.id, {
        tags: page.tags.filter((t) => t !== tagToRemove)
      })
    },
    [commitPagePatch]
  )

  const handleSelectOutlineHeading = useCallback(
    (heading: MarkdownHeadingItem) => {
      setActiveHeadingId(heading.id)
      const root = editorContainerRef.current
      if (!root) return

      // Scroll preview heading element into view when preview pane is visible
      if (editorMode !== 'write') {
        const headingEls = root.querySelectorAll<HTMLElement>(
          'h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]'
        )
        for (const el of headingEls) {
          if (el.id === heading.id) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' })
            break
          }
        }
      }

      // Position textarea cursor & scroll when write/split pane is mounted
      if (editorMode !== 'preview') {
        const textarea = root.querySelector<HTMLTextAreaElement>('textarea')
        if (textarea) {
          const offset = getOffsetForLine(currentDraftContent, heading.line)
          textarea.focus()
          textarea.setSelectionRange(offset, offset)
          const totalLines = Math.max(1, currentDraftContent.split('\n').length)
          const maxScroll = Math.max(0, textarea.scrollHeight - textarea.clientHeight)
          if (maxScroll > 0) {
            textarea.scrollTop = Math.round(((heading.line - 1) / totalLines) * maxScroll)
          }
        }
      }
    },
    [currentDraftContent, editorMode]
  )

  // Build hierarchical TreeNodeData[] from flat pages using parentId
  const treeNodes = useMemo<readonly TreeNodeData<WikiPage>[]>(() => {
    const childrenMap = new Map<string | null, WikiPage[]>()
    for (const page of pages) {
      const parentKey = page.parentId && pagesById.has(page.parentId) ? page.parentId : null
      const bucket = childrenMap.get(parentKey)
      if (bucket) {
        bucket.push(page)
      } else {
        childrenMap.set(parentKey, [page])
      }
    }

    const buildBranch = (
      parentId: string | null,
      visited: ReadonlySet<string>
    ): readonly TreeNodeData<WikiPage>[] => {
      const items = sortWikiPages(childrenMap.get(parentId) ?? [])
      return items
        .filter((item) => !visited.has(item.id))
        .map((page) => {
          const nextVisited = new Set(visited)
          nextVisited.add(page.id)
          const children = buildBranch(page.id, nextVisited)
          return {
            id: page.id,
            label: draftTitleById[page.id] ?? page.title,
            icon: renderPageIcon(page.icon, 13),
            badge: page.starred ? (
              <Star
                size={10}
                className="text-kumi-warning"
                fill="currentColor"
                aria-hidden="true"
              />
            ) : undefined,
            children: children.length > 0 ? children : undefined,
            data: page
          }
        })
    }

    return buildBranch(null, new Set())
  }, [draftTitleById, pages, pagesById])

  const starredPages = useMemo(() => pages.filter((p) => p.starred), [pages])

  // Real computed metrics for Wiki Home Dashboard
  const wikiMetrics = useMemo(() => {
    const spaceCounts: Record<WikiSpace, number> = {
      Company: 0,
      Engineering: 0,
      Product: 0,
      Operations: 0
    }
    let totalRevisions = 0
    let nestedCount = 0
    for (const page of pages) {
      totalRevisions += page.revisions.length
      if (page.parentId && pagesById.has(page.parentId)) {
        nestedCount += 1
      }
      if (
        page.category === 'Company' ||
        page.category === 'Engineering' ||
        page.category === 'Product' ||
        page.category === 'Operations'
      ) {
        spaceCounts[page.category] += 1
      }
    }
    return {
      totalPages: pages.length,
      nestedCount,
      starredCount: starredPages.length,
      totalRevisions,
      spaceCounts
    }
  }, [pages, pagesById, starredPages.length])

  // Home dashboard FilterBar facets, presets, sorts, and filtered results
  const homeFacets = useMemo<readonly FilterFacet[]>(() => {
    const tagCounts = new Map<string, number>()
    for (const page of pages) {
      for (const tag of page.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
      }
    }
    const tagOptions = Array.from(tagCounts.entries())
      .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag, count]) => ({
        value: tag,
        label: `#${tag}`,
        count
      }))

    return [
      {
        id: 'space',
        label: 'Space',
        kind: 'select',
        icon: <FolderOpen size={12} />,
        options: WIKI_SPACES.map((space) => ({
          value: space,
          label: space,
          count: wikiMetrics.spaceCounts[space]
        }))
      },
      {
        id: 'tag',
        label: 'Tag',
        kind: 'multi-select',
        icon: <Tag size={12} />,
        options: tagOptions
      },
      {
        id: 'starred',
        label: 'Starred',
        kind: 'boolean',
        icon: <Star size={12} />,
        trueLabel: 'Starred only',
        falseLabel: 'Not starred'
      }
    ]
  }, [pages, wikiMetrics.spaceCounts])

  const homePresets = useMemo<readonly FilterPreset[]>(
    () => [
      {
        id: 'preset-all',
        label: 'All Pages',
        rules: []
      },
      {
        id: 'preset-starred',
        label: 'Starred',
        icon: <Star size={12} />,
        rules: [
          {
            id: 'rule-starred',
            facetId: 'starred',
            operator: 'is',
            values: ['true']
          }
        ]
      },
      {
        id: 'preset-engineering',
        label: 'Engineering',
        icon: <Layers size={12} />,
        rules: [
          {
            id: 'rule-eng',
            facetId: 'space',
            operator: 'is',
            values: ['Engineering']
          }
        ]
      },
      {
        id: 'preset-runbooks',
        label: 'Runbooks',
        icon: <ShieldAlert size={12} />,
        rules: [
          {
            id: 'rule-runbook',
            facetId: 'tag',
            operator: 'includes',
            values: ['runbook']
          }
        ]
      }
    ],
    []
  )

  const homeSortOptions = useMemo<readonly FilterSortOption[]>(
    () => [
      { id: 'updatedAt', label: 'Recently Updated', defaultDirection: 'desc' },
      { id: 'title', label: 'Title', defaultDirection: 'asc' },
      { id: 'order', label: 'Tree Order', defaultDirection: 'asc' },
      { id: 'revisions', label: 'Revision Count', defaultDirection: 'desc' }
    ],
    []
  )

  const filteredHomePages = useMemo(
    () =>
      applyFilterBarRules(
        pages,
        {
          rules: homeFilterRules,
          searchQuery: homeSearchQuery,
          sort: homeSort
        },
        {
          fields: {
            space: (page) => page.category,
            tag: (page) => page.tags,
            starred: (page) => page.starred
          },
          getSearchText: (page) => [
            page.title,
            page.category,
            page.updatedBy,
            ...page.tags,
            page.content
          ],
          getSortValue: (page, field) => {
            switch (field) {
              case 'updatedAt':
                return Date.parse(page.updatedAt) || 0
              case 'title':
                return page.title
              case 'order':
                return page.order
              case 'revisions':
                return page.revisions.length
              default:
                return page.order
            }
          }
        }
      ),
    [homeFilterRules, homeSearchQuery, homeSort, pages]
  )

  const activeHeadings = useMemo<readonly MarkdownHeadingItem[]>(() => {
    if (!activePage) return []
    const { body, strippedLines } = stripDuplicateLeadingH1(currentDraftContent, currentDraftTitle)
    return extractMarkdownHeadings(body).map((h) => ({
      ...h,
      line: h.line + strippedLines
    }))
  }, [activePage, currentDraftContent, currentDraftTitle])

  const activeStats = useMemo(
    () => (activePage ? computeMarkdownStats(currentDraftContent) : null),
    [activePage, currentDraftContent]
  )

  const activeAncestors = useMemo(
    () => (activePage ? getAncestorChain(pagesById, activePage) : []),
    [activePage, pagesById]
  )

  // Scroll-spy for OutlinePanel while reading in Preview or Split mode
  useEffect(() => {
    if (!activePage || editorMode === 'write') return
    const root = editorContainerRef.current
    if (!root) return
    const pane = root.querySelector<HTMLElement>('.kumi-md-preview-pane')
    if (!pane) return

    let rafId = 0
    const syncActiveHeading = () => {
      rafId = 0
      const headingEls = Array.from(
        pane.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]')
      )
      if (headingEls.length === 0) return
      const paneTop = pane.getBoundingClientRect().top
      let currentId: string | null = headingEls[0]?.id ?? null
      for (const el of headingEls) {
        if (el.getBoundingClientRect().top - paneTop <= 84) {
          currentId = el.id
        } else {
          break
        }
      }
      if (currentId) {
        setActiveHeadingId((prev) => (prev === currentId ? prev : currentId))
      }
    }

    const onScroll = () => {
      if (rafId !== 0) return
      rafId = window.requestAnimationFrame(syncActiveHeading)
    }

    syncActiveHeading()
    pane.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      pane.removeEventListener('scroll', onScroll)
      if (rafId !== 0) window.cancelAnimationFrame(rafId)
    }
  }, [activeHeadings, activePage, editorMode])

  const handleTogglePreviewTask = useCallback(
    (lineIndex: number, checked: boolean) => {
      if (!activePage) return
      const current = draftContentById[activePage.id] ?? activePage.content
      const next = toggleMarkdownTaskAtLine(current, lineIndex, checked)
      if (next !== current) {
        handleDraftContentChange(activePage.id, next)
      }
    },
    [activePage, draftContentById, handleDraftContentChange]
  )

  const renderWikiPreview = useCallback(
    (markdown: string): ReactNode => (
      <WikiMarkdownPreview
        content={markdown}
        title={currentDraftTitle}
        onToggleTask={handleTogglePreviewTask}
      />
    ),
    [currentDraftTitle, handleTogglePreviewTask]
  )

  const activeSpaceFilter = useMemo<WikiSpace | null>(() => {
    const rule = homeFilterRules.find((r) => r.facetId === 'space' && r.values.length === 1)
    const val = rule?.values[0]
    if (val === 'Company' || val === 'Engineering' || val === 'Product' || val === 'Operations') {
      return val
    }
    return null
  }, [homeFilterRules])

  const isStarredFilterActive = useMemo(
    () => homeFilterRules.some((r) => r.facetId === 'starred' && r.values.includes('true')),
    [homeFilterRules]
  )

  const scrollToDirectory = useCallback(() => {
    directorySectionRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    })
  }, [])

  const handleFilterBySpace = useCallback(
    (space: WikiSpace) => {
      setHomeFilterRules((prev) => {
        const alreadyActive = prev.some(
          (r) => r.facetId === 'space' && r.values.length === 1 && r.values[0] === space
        )
        const withoutSpace = prev.filter((r) => r.facetId !== 'space')
        return alreadyActive
          ? withoutSpace
          : [
              ...withoutSpace,
              {
                id: `rule-space-${space}`,
                facetId: 'space',
                operator: 'is',
                values: [space]
              }
            ]
      })
      scrollToDirectory()
    },
    [scrollToDirectory]
  )

  const handleFilterStarred = useCallback(() => {
    setHomeFilterRules((prev) => {
      const alreadyActive = prev.some((r) => r.facetId === 'starred' && r.values.includes('true'))
      const withoutStar = prev.filter((r) => r.facetId !== 'starred')
      return alreadyActive
        ? withoutStar
        : [
            ...withoutStar,
            {
              id: 'rule-starred',
              facetId: 'starred',
              operator: 'is',
              values: ['true']
            }
          ]
    })
    scrollToDirectory()
  }, [scrollToDirectory])

  const handleResetHomeFilters = useCallback(() => {
    setHomeFilterRules([])
    setHomeSearchQuery('')
    scrollToDirectory()
  }, [scrollToDirectory])

  const getTreeContextMenuItems = useCallback(
    (
      node: TreeNodeData<WikiPage>,
      helpers: TreeContextMenuHelpers
    ): readonly TreeContextMenuItem[] => {
      const page = node.data
      if (!page) return []
      return [
        {
          id: 'wiki-ctx-subpage',
          label: 'New sub-page',
          icon: <Plus size={13} />,
          onSelect: () => {
            setExpandedIds((prev) => (prev.includes(page.id) ? prev : [...prev, page.id]))
            helpers.startCreate({
              parentId: page.id,
              placeholder: 'Sub-page title…'
            })
          }
        },
        {
          id: 'wiki-ctx-rename',
          label: 'Rename',
          icon: <Pencil size={13} />,
          shortcut: 'F2',
          onSelect: () => helpers.startRename()
        },
        {
          id: 'wiki-ctx-duplicate',
          label: 'Duplicate',
          icon: <Copy size={13} />,
          onSelect: () => handleDuplicatePage(page.id)
        },
        {
          id: 'wiki-ctx-star',
          label: page.starred ? 'Unstar' : 'Star',
          icon: <Star size={13} />,
          onSelect: () => handleToggleStar(page.id)
        },
        { type: 'separator', id: 'wiki-ctx-sep' },
        {
          id: 'wiki-ctx-delete',
          label: 'Delete…',
          icon: <Trash2 size={13} />,
          danger: true,
          onSelect: () => setPendingTreeDeletePageId(page.id)
        }
      ]
    },
    [handleDuplicatePage, handleToggleStar]
  )

  const renderTreeRowActions = useCallback(
    (node: TreeNodeData<WikiPage>): ReactNode => (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          handleCreatePage({
            parentId: node.id,
            title: 'Untitled Sub-page',
            focusTitle: true
          })
        }}
        title="Add child sub-page"
        aria-label={`Add child sub-page under ${node.label}`}
        className="inline-flex h-5 w-5 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
      >
        <Plus size={12} />
      </button>
    ),
    [handleCreatePage]
  )

  const handleTagInputKeyDown = (event: KeyboardEvent<HTMLInputElement>, page: WikiPage) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      handleAddTag(page, newTagInput)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setNewTagInput('')
      setAddingTag(false)
    }
  }

  const sidebarNode = (
    <WorkbenchSidebar
      open={sidebarOpen}
      defaultWidth={276}
      minWidth={228}
      maxWidth={380}
      resizable
      ariaLabel="Team Wiki pages"
      header={
        <div className="flex w-full flex-col gap-2 py-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <TaskViewBackButton compact />
              <span className="inline-flex items-center gap-1.5 truncate text-xs font-semibold text-kumi-fg">
                <BookOpen size={14} className="flex-shrink-0 text-kumi-ring" />
                <span className="truncate">Team Wiki</span>
              </span>
            </div>
          </div>

          {/* Full-text search input backed by POST /api/docs/search + local fallback */}
          <div className="relative flex items-center">
            <Search
              size={12}
              aria-hidden="true"
              className="pointer-events-none absolute start-2.5 text-kumi-fg-muted"
            />
            <input
              type="search"
              value={sidebarQuery}
              onChange={(event) => setSidebarQuery(event.target.value)}
              placeholder="Search wiki pages…"
              aria-label="Search wiki pages"
              className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface pe-7 ps-7 text-xs text-kumi-fg outline-none transition-colors placeholder:text-kumi-fg-muted focus:border-kumi-ring/70 focus:ring-2 focus:ring-kumi-ring/20"
            />
            {sidebarQuery ? (
              <button
                type="button"
                onClick={() => setSidebarQuery('')}
                aria-label="Clear wiki search"
                className="absolute end-1.5 inline-flex h-4 w-4 items-center justify-center rounded text-kumi-fg-muted hover:text-kumi-fg"
              >
                <X size={11} />
              </button>
            ) : null}
          </div>
        </div>
      }
      footer={
        <div className="flex w-full flex-col gap-2">
          <button
            type="button"
            onClick={() => handleCreatePage({ focusTitle: true })}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-kumi-md border border-transparent bg-kumi-accent px-3 text-xs font-medium text-kumi-accent-fg shadow-2xs transition-colors hover:opacity-90 dark:border-kumi-border-strong dark:bg-kumi-surface-subtle dark:text-kumi-fg dark:hover:border-kumi-ring/50 dark:hover:bg-kumi-surface-hover"
          >
            <Plus size={13} />
            <span>New Page</span>
          </button>
          <div className="flex items-center justify-between px-1 text-[10.5px] text-kumi-fg-muted">
            <span className="inline-flex items-center gap-1 truncate">
              <Cloud size={11} className={user ? 'text-kumi-success' : 'text-kumi-fg-muted'} />
              <span className="truncate">
                {syncNotice ?? (user ? 'Cloud synced' : 'Local workspace')}
              </span>
            </span>
            <span className="tabular-nums">
              {pages.length} {pages.length === 1 ? 'page' : 'pages'}
            </span>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3 px-2 py-2">
        {/* Search results popover-style list when searching */}
        {sidebarQuery.trim() ? (
          <div className="flex flex-col gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface p-2">
            <div className="flex items-center justify-between px-1 text-[10.5px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
              <span>{isSearching ? 'Searching…' : `Matches (${searchResults.length})`}</span>
              <button
                type="button"
                onClick={() => setSidebarQuery('')}
                className="text-[10.5px] font-medium normal-case tracking-normal text-kumi-ring hover:underline"
              >
                Clear
              </button>
            </div>
            {searchResults.length === 0 && !isSearching ? (
              <p className="px-1 py-2 text-xs text-kumi-fg-muted">
                No pages match &ldquo;{sidebarQuery.trim()}&rdquo;.
              </p>
            ) : (
              <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
                {searchResults.map((hit) => (
                  <button
                    key={hit.pageId}
                    type="button"
                    onClick={() => {
                      openPage(hit.pageId)
                      setSidebarQuery('')
                    }}
                    className="flex flex-col gap-0.5 rounded-kumi-sm px-2 py-1.5 text-start transition-colors hover:bg-kumi-surface-hover"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-kumi-fg">
                        {renderPageIcon(hit.icon, 12)}
                        <span className="truncate">{hit.title}</span>
                      </span>
                      <span className="flex-shrink-0 rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 text-[9.5px] font-medium text-kumi-fg-muted">
                        {hit.category}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[11px] leading-snug text-kumi-fg-muted">
                      {hit.snippet}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* Home Navigation */}
        <button
          type="button"
          onClick={() => setActivePageId(null)}
          className={`flex h-8 w-full items-center justify-between rounded-kumi-md px-2.5 text-xs font-medium transition-colors ${
            activePageId === null
              ? 'bg-kumi-ring/14 text-kumi-fg'
              : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <Home size={13} className={activePageId === null ? 'text-kumi-ring' : undefined} />
            <span>Wiki Home</span>
          </span>
          <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] tabular-nums text-kumi-fg-muted">
            {pages.length}
          </span>
        </button>

        {/* Starred / Favorites Section */}
        {starredPages.length > 0 ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between px-2 text-[10.5px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
              <span className="inline-flex items-center gap-1">
                <Star size={10} className="text-kumi-warning" fill="currentColor" />
                <span>Starred</span>
              </span>
              <span className="tabular-nums">{starredPages.length}</span>
            </div>
            <div className="flex flex-col gap-0.5">
              {starredPages.map((page) => {
                const isActive = activePageId === page.id
                return (
                  <button
                    key={`star-${page.id}`}
                    type="button"
                    onClick={() => openPage(page.id)}
                    className={`flex h-7 w-full items-center gap-2 rounded-kumi-sm px-2 text-start text-xs transition-colors ${
                      isActive
                        ? 'bg-kumi-ring/14 font-medium text-kumi-fg'
                        : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                    }`}
                  >
                    <span className="flex-shrink-0">{renderPageIcon(page.icon, 12)}</span>
                    <span className="truncate">{draftTitleById[page.id] ?? page.title}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}

        {/* Hierarchical Nested Page Tree powered by upgraded TreeView */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-2 text-[10.5px] font-semibold uppercase tracking-wider text-kumi-fg-muted">
            <span>Pages</span>
          </div>
          <TreeView<WikiPage>
            nodes={treeNodes}
            expandedIds={expandedIds}
            onExpandedIdsChange={setExpandedIds}
            selectionMode="single"
            selectedIds={activePageId ? [activePageId] : []}
            activeId={activePageId}
            onSelectedIdsChange={(ids) => {
              const nextId = ids[0]
              if (nextId) openPage(nextId)
            }}
            onActivate={(node) => openPage(node.id)}
            expandOnClick="chevron"
            allowDrag
            allowDropInsideLeaf
            onMoveNode={handleMovePage}
            onRename={(node, nextLabel) => handleRenamePage(node.id, nextLabel)}
            onCreate={(parentId, label) => {
              handleCreatePage({ parentId, title: label })
            }}
            renderActions={renderTreeRowActions}
            getContextMenuItems={getTreeContextMenuItems}
            indentGuides
            virtualize={false}
            density="compact"
            aria-label="Wiki page hierarchy"
            className="border-0 bg-transparent"
          />
        </div>
      </div>
    </WorkbenchSidebar>
  )

  const headerNode = (
    <header className="flex h-11 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface/85 px-3 backdrop-blur-xs">
      <div className="flex min-w-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSidebarOpen((prev) => !prev)}
          aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
          title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
          className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
        >
          <PanelLeft size={14} />
        </button>

        {/* Breadcrumb trail */}
        <nav aria-label="Page breadcrumb" className="flex min-w-0 items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => setActivePageId(null)}
            className={`inline-flex items-center gap-1 rounded-kumi-sm px-1.5 py-0.5 transition-colors hover:bg-kumi-surface-hover ${
              activePage === null ? 'font-semibold text-kumi-fg' : 'text-kumi-fg-muted'
            }`}
          >
            <Home size={12} />
            <span>Wiki</span>
          </button>

          {activeAncestors.map((ancestor) => (
            <span key={ancestor.id} className="inline-flex min-w-0 items-center gap-1">
              <ChevronRight size={12} className="flex-shrink-0 text-kumi-fg-muted/60" />
              <button
                type="button"
                onClick={() => openPage(ancestor.id)}
                className="max-w-[140px] truncate rounded-kumi-sm px-1.5 py-0.5 text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                {ancestor.title}
              </button>
            </span>
          ))}

          {activePage ? (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <ChevronRight size={12} className="flex-shrink-0 text-kumi-fg-muted/60" />
              <span className="max-w-[240px] truncate font-semibold text-kumi-fg">
                {currentDraftTitle || activePage.title}
              </span>
              {isDirty ? (
                <span
                  title="Unsaved changes"
                  className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-kumi-ring"
                />
              ) : null}
            </span>
          ) : null}
        </nav>
      </div>

      <div className="flex flex-shrink-0 items-center gap-1.5">
        {activePage ? (
          <>
            <button
              type="button"
              onClick={() => {
                void handleSaveSnapshot()
              }}
              disabled={isSavingSnapshot}
              title="Save revision snapshot (Cmd/Ctrl+S)"
              className="hidden h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover disabled:opacity-50 sm:inline-flex"
            >
              <BookmarkPlus size={12} className="text-kumi-ring" />
              <span>Snapshot</span>
            </button>

            <button
              type="button"
              onClick={() => handleToggleStar(activePage.id)}
              aria-label={activePage.starred ? 'Unstar page' : 'Star page'}
              aria-pressed={activePage.starred}
              title={activePage.starred ? 'Remove star' : 'Star page'}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md transition-colors hover:bg-kumi-surface-hover ${
                activePage.starred ? 'text-kumi-warning' : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <Star size={14} fill={activePage.starred ? 'currentColor' : 'none'} />
            </button>

            <button
              type="button"
              onClick={() => downloadMarkdownFile(currentDraftTitle, currentDraftContent)}
              aria-label="Export page as Markdown"
              title="Export .md"
              className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
            >
              <Download size={14} />
            </button>

            <button
              type="button"
              onClick={() => setRightPanelOpen((prev) => !prev)}
              aria-label={rightPanelOpen ? 'Hide Outline and History' : 'Show Outline and History'}
              aria-pressed={rightPanelOpen}
              title="Outline & Revision History"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-md transition-colors hover:bg-kumi-surface-hover ${
                rightPanelOpen
                  ? 'bg-kumi-ring/12 text-kumi-ring'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <PanelRight size={14} />
            </button>

            <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          </>
        ) : null}

        <AccountStatusButton />
        <QuickThemeControls />
      </div>
    </header>
  )

  const asideNode =
    activePage && rightPanelOpen ? (
      <aside
        aria-label="Page outline and revision history"
        className="flex h-full w-[292px] flex-shrink-0 flex-col border-s border-kumi-border bg-kumi-surface max-lg:absolute max-lg:inset-y-0 max-lg:end-0 max-lg:z-20 max-lg:shadow-kumi-lg"
      >
        {/* Tab switch: Outline | History */}
        <div className="flex items-center justify-between gap-2 border-b border-kumi-border px-2.5 py-2">
          <div
            role="tablist"
            aria-label="Inspector panels"
            className="inline-flex flex-1 items-center rounded-kumi-md bg-kumi-surface-subtle p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={rightPanelTab === 'outline'}
              onClick={() => setRightPanelTab('outline')}
              className={`inline-flex h-6 flex-1 items-center justify-center gap-1.5 rounded-[5px] text-[11.5px] font-medium transition-colors ${
                rightPanelTab === 'outline'
                  ? 'bg-kumi-surface text-kumi-fg shadow-2xs'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <ListTree size={12} />
              <span>Outline</span>
              <span className="text-[10px] tabular-nums text-kumi-fg-muted">
                {activeHeadings.filter((h) => h.level <= 3).length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightPanelTab === 'history'}
              onClick={() => setRightPanelTab('history')}
              className={`inline-flex h-6 flex-1 items-center justify-center gap-1.5 rounded-[5px] text-[11.5px] font-medium transition-colors ${
                rightPanelTab === 'history'
                  ? 'bg-kumi-surface text-kumi-fg shadow-2xs'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <History size={12} />
              <span>History</span>
              <span className="text-[10px] tabular-nums text-kumi-fg-muted">
                {activePage.revisions.length}
              </span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setRightPanelOpen(false)}
            aria-label="Close inspector panel"
            className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
          >
            <X size={13} />
          </button>
        </div>

        {/* Panel Body */}
        {rightPanelTab === 'outline' ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
            {activeStats ? (
              <div className="mb-3 grid grid-cols-2 gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/50 p-2.5">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-kumi-fg-muted">
                    Words
                  </div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-kumi-fg">
                    {activeStats.words.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-kumi-fg-muted">
                    Read Time
                  </div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-kumi-fg">
                    {activeStats.readingTimeMinutes <= 0
                      ? '< 1 min'
                      : `${activeStats.readingTimeMinutes} min`}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-kumi-fg-muted">
                    Lines
                  </div>
                  <div className="mt-0.5 text-xs font-medium tabular-nums text-kumi-fg-muted">
                    {activeStats.lines}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-kumi-fg-muted">
                    Chars
                  </div>
                  <div className="mt-0.5 text-xs font-medium tabular-nums text-kumi-fg-muted">
                    {activeStats.chars.toLocaleString()}
                  </div>
                </div>
              </div>
            ) : null}

            <OutlinePanel
              headings={activeHeadings}
              activeHeadingId={activeHeadingId}
              onSelectHeading={handleSelectOutlineHeading}
              labels={{
                outlineTitle: DEFAULT_MARKDOWN_EDITOR_LABELS.outlineTitle,
                outlineEmpty: 'Add # or ## headings to build an outline.'
              }}
              className="w-full overflow-visible border-0 bg-transparent p-0"
            />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
            {/* Save Snapshot Composer */}
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void handleSaveSnapshot()
              }}
              className="mb-3 flex flex-col gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle/50 p-2.5"
            >
              <label className="text-[11px] font-medium text-kumi-fg">
                Create Revision Snapshot
              </label>
              <input
                type="text"
                value={snapshotSummary}
                onChange={(event) => setSnapshotSummary(event.target.value)}
                placeholder="Summary (e.g. Updated SLO table)…"
                aria-label="Snapshot summary"
                className="h-7 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-xs text-kumi-fg outline-none placeholder:text-kumi-fg-muted focus:border-kumi-ring/70"
              />
              <button
                type="submit"
                disabled={isSavingSnapshot}
                className="inline-flex h-7 items-center justify-center gap-1.5 rounded-kumi-sm bg-kumi-accent px-2.5 text-xs font-medium text-kumi-accent-fg transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <BookmarkPlus size={12} />
                <span>{isSavingSnapshot ? 'Saving…' : 'Save Snapshot'}</span>
              </button>
            </form>

            {/* Revisions List */}
            {activePage.revisions.length === 0 ? (
              <div className="rounded-kumi-md border border-dashed border-kumi-border px-3 py-6 text-center">
                <History size={18} className="mx-auto mb-1.5 text-kumi-fg-muted/70" />
                <p className="text-xs font-medium text-kumi-fg">No revisions saved yet</p>
                <p className="mt-1 text-[11px] text-kumi-fg-muted">
                  Save a snapshot above or press Cmd/Ctrl+S to record a restore point.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {activePage.revisions.map((rev) => {
                  const isPreviewing = previewRevisionId === rev.id
                  const isRestoring = restoringRevId === rev.id
                  return (
                    <div
                      key={rev.id}
                      className="flex flex-col gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-kumi-fg">{rev.summary}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-kumi-fg-muted">
                            <span>{rev.savedBy}</span>
                            <span>·</span>
                            <span>{formatTimestamp(rev.savedAt)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewRevisionId((prev) => (prev === rev.id ? null : rev.id))
                          }
                          className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:text-kumi-fg"
                        >
                          <Eye size={11} />
                          <span>{isPreviewing ? 'Hide' : 'Preview'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCompareRevision(rev)}
                          className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:text-kumi-fg"
                        >
                          <span>Diff</span>
                        </button>
                        <button
                          type="button"
                          disabled={isRestoring}
                          onClick={() => {
                            void handleRestoreRevision(activePage.id, rev)
                          }}
                          className="ms-auto inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-ring/40 bg-kumi-ring/10 px-2 text-[11px] font-medium text-kumi-ring transition-colors hover:bg-kumi-ring/20 disabled:opacity-50"
                        >
                          <RotateCcw size={11} />
                          <span>{isRestoring ? 'Restoring…' : 'Restore'}</span>
                        </button>
                      </div>

                      {isPreviewing ? (
                        <pre className="max-h-40 overflow-auto rounded-kumi-sm border border-kumi-border/80 bg-kumi-surface-subtle/75 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-kumi-fg-muted">
                          {rev.content || '(Empty snapshot)'}
                        </pre>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </aside>
    ) : null

  return (
    <div className="h-full w-full overflow-hidden">
      <SidebarWorkbench
        surface={settings.workbenchSurface}
        className={`h-full ${settings.silkBackdrop ? 'kumi-silk-workbench' : ''}`}
        sidebar={sidebarNode}
        header={headerNode}
        aside={asideNode}
      >
        <WorkbenchCanvas className="h-full overflow-hidden">
          {activePage === null ? (
            /* Computed Wiki Home Dashboard (Zero Fake OKR Metrics) */
            <div className="h-full overflow-y-auto px-6 py-7">
              <div className="mx-auto flex max-w-5xl flex-col gap-7">
                {/* Calm Hero Header (primary New Page CTA lives cleanly in sidebar footer) */}
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-kumi-fg">
                    Beacon Team Wiki
                  </h1>
                  <p className="mt-1 text-xs text-kumi-fg-muted">
                    Living architecture specifications, runbooks, and Cycle 18 product decisions.
                  </p>
                </div>

                {/* Real Computed Knowledge Metrics (Clickable Filters) */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                  <Content
                    surface="default"
                    shadow="sm"
                    radius="lg"
                    padding="none"
                    scrollable={false}
                    className="border border-kumi-border/85 transition-all hover:border-kumi-ring/50"
                  >
                    <button
                      type="button"
                      onClick={handleResetHomeFilters}
                      className="flex h-full w-full flex-col p-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kumi-ring/60"
                    >
                      <div className="flex w-full items-center justify-between text-[11px] font-medium text-kumi-fg-muted">
                        <span>Total Pages</span>
                        <FileText size={13} className="text-kumi-ring" />
                      </div>
                      <div className="mt-2 text-2xl font-semibold tabular-nums text-kumi-fg">
                        {wikiMetrics.totalPages}
                      </div>
                      <div className="mt-1 text-[11px] text-kumi-fg-muted">
                        {wikiMetrics.nestedCount} nested sub-page
                        {wikiMetrics.nestedCount === 1 ? '' : 's'}
                      </div>
                    </button>
                  </Content>

                  <Content
                    surface="default"
                    shadow="sm"
                    radius="lg"
                    padding="none"
                    scrollable={false}
                    className={`border transition-all hover:border-kumi-ring/50 ${
                      isStarredFilterActive
                        ? 'border-kumi-ring/70 ring-1 ring-kumi-ring/30'
                        : 'border-kumi-border/85'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={handleFilterStarred}
                      aria-pressed={isStarredFilterActive}
                      className="flex h-full w-full flex-col p-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kumi-ring/60"
                    >
                      <div className="flex w-full items-center justify-between text-[11px] font-medium text-kumi-fg-muted">
                        <span>Starred Pages</span>
                        <Star size={13} className="text-kumi-warning" />
                      </div>
                      <div className="mt-2 text-2xl font-semibold tabular-nums text-kumi-fg">
                        {wikiMetrics.starredCount}
                      </div>
                      <div className="mt-1 text-[11px] text-kumi-fg-muted">
                        {isStarredFilterActive
                          ? 'Filtering starred · click to clear'
                          : 'Click to filter favorites'}
                      </div>
                    </button>
                  </Content>

                  <Content
                    surface="default"
                    shadow="sm"
                    radius="lg"
                    padding="md"
                    scrollable={false}
                    className="border border-kumi-border/85"
                  >
                    <div className="flex items-center justify-between text-[11px] font-medium text-kumi-fg-muted">
                      <span>Spaces</span>
                      <FolderOpen size={13} className="text-kumi-info" />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {WIKI_SPACES.map((space) => {
                        const selected = activeSpaceFilter === space
                        return (
                          <button
                            key={space}
                            type="button"
                            onClick={() => handleFilterBySpace(space)}
                            aria-pressed={selected}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                              selected
                                ? `${getSpaceBadgeClass(space)} ring-1 ring-kumi-ring/30`
                                : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted hover:border-kumi-ring/45 hover:text-kumi-fg'
                            }`}
                          >
                            <span>{space}</span>
                            <strong className="tabular-nums text-kumi-fg">
                              {wikiMetrics.spaceCounts[space]}
                            </strong>
                          </button>
                        )
                      })}
                    </div>
                  </Content>

                  <Content
                    surface="default"
                    shadow="sm"
                    radius="lg"
                    padding="md"
                    scrollable={false}
                    className="border border-kumi-border/85"
                  >
                    <div className="flex items-center justify-between text-[11px] font-medium text-kumi-fg-muted">
                      <span>Saved Revisions</span>
                      <History size={13} className="text-kumi-success" />
                    </div>
                    <div className="mt-2 text-2xl font-semibold tabular-nums text-kumi-fg">
                      {wikiMetrics.totalRevisions}
                    </div>
                    <div className="mt-1 text-[11px] text-kumi-fg-muted">
                      Restorable snapshots across wiki
                    </div>
                  </Content>
                </div>

                {/* Quick Templates */}
                <section aria-label="Quick templates" className="flex flex-col gap-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-kumi-fg">
                    <Sparkles size={13} className="text-kumi-ring" />
                    <span>Quick Templates</span>
                  </div>
                  <div className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {QUICK_TEMPLATES.map((tpl) => (
                      <Content
                        key={tpl.id}
                        surface="default"
                        shadow="sm"
                        radius="lg"
                        padding="none"
                        scrollable={false}
                        className="group h-full border border-kumi-border/85 transition-all hover:-translate-y-0.5 hover:border-kumi-ring/50"
                      >
                        <button
                          type="button"
                          onClick={() => handleCreateFromTemplate(tpl)}
                          className="flex h-full w-full flex-col justify-between gap-3 p-3.5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kumi-ring/60"
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md bg-kumi-surface-subtle">
                              {tpl.id === 'tpl-blank' ? (
                                <FilePlus2 size={14} className="text-kumi-ring" />
                              ) : (
                                renderPageIcon(tpl.icon, 14)
                              )}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${getSpaceBadgeClass(tpl.category)}`}
                            >
                              {tpl.category}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-kumi-fg group-hover:text-kumi-ring">
                              {tpl.name}
                            </div>
                            <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-kumi-fg-muted">
                              {tpl.description}
                            </p>
                          </div>
                        </button>
                      </Content>
                    ))}
                  </div>
                </section>

                {/* FilterBar + Recently Updated Pages Grid */}
                <section
                  ref={directorySectionRef}
                  aria-label="Wiki pages directory"
                  className="flex flex-col gap-3.5"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-kumi-fg">Pages Directory</h2>
                  </div>

                  <FilterBar
                    facets={homeFacets}
                    rules={homeFilterRules}
                    onRulesChange={setHomeFilterRules}
                    searchable
                    searchQuery={homeSearchQuery}
                    onSearchQueryChange={setHomeSearchQuery}
                    presets={homePresets}
                    sortOptions={homeSortOptions}
                    sort={homeSort}
                    onSortChange={setHomeSort}
                    resultCount={filteredHomePages.length}
                    totalCount={pages.length}
                    onClearAll={() => {
                      setHomeFilterRules([])
                      setHomeSearchQuery('')
                    }}
                    labels={{
                      searchPlaceholder: 'Filter pages…'
                    }}
                  />

                  {filteredHomePages.length === 0 ? (
                    <Content
                      surface="default"
                      shadow="none"
                      radius="lg"
                      padding="md"
                      scrollable={false}
                      className="border border-dashed border-kumi-border text-center"
                    >
                      <p className="text-xs font-medium text-kumi-fg">
                        No pages match the active filters.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setHomeFilterRules([])
                          setHomeSearchQuery('')
                        }}
                        className="mt-2 inline-flex h-7 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover"
                      >
                        Reset filters
                      </button>
                    </Content>
                  ) : (
                    <div className="grid auto-rows-fr grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                      {filteredHomePages.map((page) => {
                        const parentPage = page.parentId ? pagesById.get(page.parentId) : null
                        return (
                          <Content
                            key={page.id}
                            surface="default"
                            shadow="sm"
                            radius="lg"
                            padding="none"
                            scrollable={false}
                            className="group h-full border border-kumi-border/85 transition-all hover:-translate-y-0.5 hover:border-kumi-ring/50"
                          >
                            <div className="flex h-full flex-col p-4">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${getSpaceBadgeClass(page.category)}`}
                                >
                                  {renderPageIcon(page.icon, 11)}
                                  <span>{page.category}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleStar(page.id)}
                                  aria-label={page.starred ? 'Unstar page' : 'Star page'}
                                  aria-pressed={page.starred}
                                  className={`inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm transition-colors hover:bg-kumi-surface-hover ${
                                    page.starred
                                      ? 'text-kumi-warning'
                                      : 'text-kumi-fg-muted hover:text-kumi-fg'
                                  }`}
                                >
                                  <Star size={12} fill={page.starred ? 'currentColor' : 'none'} />
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => openPage(page.id)}
                                className="mt-2.5 flex flex-1 flex-col rounded-kumi-sm text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
                              >
                                {parentPage ? (
                                  <span className="mb-0.5 inline-flex items-center gap-1 text-[10.5px] text-kumi-fg-muted">
                                    <span className="truncate">{parentPage.title}</span>
                                    <ChevronRight size={10} className="flex-shrink-0" />
                                  </span>
                                ) : null}
                                <span className="text-sm font-semibold text-kumi-fg transition-colors group-hover:text-kumi-ring">
                                  {page.title}
                                </span>
                                <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-relaxed text-kumi-fg-muted">
                                  {extractPlainExcerpt(page.content)}
                                </p>
                              </button>

                              {page.tags.length > 0 ? (
                                <div className="mt-3 flex flex-wrap items-center gap-1">
                                  {page.tags.slice(0, 3).map((tag) => (
                                    <span
                                      key={tag}
                                      className="max-w-[120px] truncate rounded-full bg-kumi-surface-subtle px-2 py-0.5 text-[10px] font-medium text-kumi-fg-muted"
                                    >
                                      #{tag}
                                    </span>
                                  ))}
                                  {page.tags.length > 3 ? (
                                    <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-kumi-fg-muted">
                                      +{page.tags.length - 3}
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}

                              <div className="mt-3 flex items-center justify-between border-t border-kumi-border/60 pt-2.5 text-[10.5px] text-kumi-fg-muted">
                                <span className="inline-flex items-center gap-1 truncate">
                                  <Clock size={10} />
                                  <span className="truncate">
                                    {page.updatedBy} · {formatRelativeTime(page.updatedAt)}
                                  </span>
                                </span>
                                <span className="flex-shrink-0 tabular-nums">
                                  {page.revisions.length} rev
                                </span>
                              </div>
                            </div>
                          </Content>
                        )
                      })}
                    </div>
                  )}
                </section>
              </div>
            </div>
          ) : (
            /* Active Page View: Compact Metadata Header + Reading-First MarkdownEditor */
            <div className="flex h-full min-h-0 flex-col bg-kumi-surface">
              {/* Compact Calm Metadata Header */}
              <div className="flex flex-shrink-0 flex-col gap-2 bg-kumi-surface px-5 pt-2.5 pb-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Single calm metadata row: Space, Updated info, Inline Tags */}
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <div ref={spacePickerRef} className="relative inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSpacePickerOpen((prev) => !prev)}
                        aria-expanded={spacePickerOpen}
                        aria-label="Change page space"
                        className={`inline-flex h-5.5 items-center gap-1.5 rounded-full border px-2 text-[10.5px] font-medium transition-opacity hover:opacity-85 ${getSpaceBadgeClass(activePage.category)}`}
                      >
                        {renderPageIcon(activePage.icon, 11)}
                        <span>{activePage.category}</span>
                      </button>

                      {spacePickerOpen ? (
                        <div
                          role="group"
                          aria-label="Select wiki space"
                          className="inline-flex items-center gap-0.5 rounded-full border border-kumi-border bg-kumi-surface-subtle p-0.5 shadow-2xs"
                        >
                          {WIKI_SPACES.map((space) => {
                            const selected = activePage.category === space
                            return (
                              <button
                                key={space}
                                type="button"
                                onClick={() => {
                                  commitPagePatch(activePage.id, {
                                    category: space
                                  })
                                  setSpacePickerOpen(false)
                                }}
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                                  selected
                                    ? 'bg-kumi-surface text-kumi-fg shadow-2xs'
                                    : 'text-kumi-fg-muted hover:text-kumi-fg'
                                }`}
                              >
                                {space}
                              </button>
                            )
                          })}
                        </div>
                      ) : null}
                    </div>

                    <span className="text-[11px] text-kumi-fg-muted">
                      {activePage.updatedBy} · {formatRelativeTime(activePage.updatedAt)}
                    </span>

                    <span className="text-kumi-border" aria-hidden="true">
                      ·
                    </span>

                    {activePage.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex h-5 items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 text-[10.5px] font-medium text-kumi-fg-muted"
                      >
                        <span>#{tag}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(activePage, tag)}
                          aria-label={`Remove tag ${tag}`}
                          className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full hover:bg-kumi-surface-hover hover:text-kumi-fg"
                        >
                          <X size={9.5} />
                        </button>
                      </span>
                    ))}

                    {addingTag ? (
                      <input
                        type="text"
                        value={newTagInput}
                        onChange={(event) => setNewTagInput(event.target.value)}
                        onKeyDown={(event) => handleTagInputKeyDown(event, activePage)}
                        onBlur={() => handleAddTag(activePage, newTagInput)}
                        autoFocus
                        placeholder="tag-name"
                        aria-label="New tag name"
                        className="h-5 w-24 rounded-full border border-kumi-ring/60 bg-kumi-surface px-2 text-[10.5px] text-kumi-fg outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAddingTag(true)}
                        className="inline-flex h-5 items-center gap-0.5 rounded-full border border-dashed border-kumi-border px-1.5 text-[10.5px] font-medium text-kumi-fg-muted transition-colors hover:border-kumi-ring/50 hover:text-kumi-fg"
                      >
                        <Plus size={9.5} />
                        <span>Tag</span>
                      </button>
                    )}
                  </div>

                  {/* Quiet Delete Action (Two-Step Confirm) */}
                  <div className="flex flex-shrink-0 items-center gap-1.5">
                    {confirmDeleteId === activePage.id ? (
                      <div className="inline-flex items-center gap-1 rounded-kumi-md border border-kumi-danger/40 bg-kumi-danger/8 px-2 py-0.5">
                        <span className="text-[11px] font-medium text-kumi-danger">
                          Delete page?
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeletePage(activePage.id)}
                          className="rounded-kumi-sm bg-kumi-danger px-2 py-0.5 text-[10.5px] font-medium text-white hover:opacity-90"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-kumi-sm px-1.5 py-0.5 text-[10.5px] text-kumi-fg-muted hover:text-kumi-fg"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(activePage.id)}
                        aria-label="Delete page"
                        title="Delete page"
                        className="inline-flex h-6 items-center gap-1 rounded-kumi-sm px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-danger/10 hover:text-kumi-danger"
                      >
                        <Trash2 size={12} />
                        <span className="hidden sm:inline">Delete</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Single Clean Inline-Editable H1 Page Title */}
                <input
                  ref={titleInputRef}
                  type="text"
                  value={currentDraftTitle}
                  onChange={(event) => handleDraftTitleChange(activePage.id, event.target.value)}
                  onBlur={() => {
                    if (draftTitleById[activePage.id] !== undefined) {
                      flushActiveSave()
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.currentTarget.blur()
                    }
                  }}
                  aria-label="Page title"
                  placeholder="Untitled Page"
                  className="w-full border-0 bg-transparent p-0 text-xl font-semibold tracking-tight text-kumi-fg outline-none placeholder:text-kumi-fg-muted/60 focus:ring-0"
                />
              </div>

              {/* Reading-First MarkdownEditor with MermaidViewer Preview & Hidden Redundant Outline Toggle */}
              <div ref={editorContainerRef} className="min-h-0 flex-1 overflow-hidden">
                <MarkdownEditor
                  key={activePage.id}
                  value={currentDraftContent}
                  onValueChange={(next) => handleDraftContentChange(activePage.id, next)}
                  mode={editorMode}
                  onModeChange={setEditorMode}
                  showOutline={false}
                  showOutlineToggle={false}
                  onSave={() => {
                    void handleSaveSnapshot('Saved via shortcut')
                  }}
                  renderPreview={renderWikiPreview}
                  highlightCode={highlightCodeToHtml}
                  className="h-full rounded-none border-0"
                  classNames={{
                    previewPane: 'overflow-y-auto p-0',
                    previewContent: 'min-h-full'
                  }}
                  toolbarEnd={
                    <div className="flex items-center gap-1.5">
                      <span className="hidden items-center gap-1 px-1 text-[11px] text-kumi-fg-muted md:inline-flex">
                        {saveState === 'saving' ? (
                          <span>Saving…</span>
                        ) : isDirty ? (
                          <>
                            <span className="h-1.5 w-1.5 rounded-full bg-kumi-ring" />
                            <span>Unsaved</span>
                          </>
                        ) : (
                          <>
                            <Check size={11} className="text-kumi-success" />
                            <span>Saved</span>
                          </>
                        )}
                      </span>
                      <button
                        type="button"
                        disabled={!isDirty}
                        onClick={flushActiveSave}
                        title="Save changes"
                        className={`inline-flex h-6 items-center gap-1 rounded-kumi-sm px-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                          isDirty
                            ? 'bg-kumi-accent text-kumi-accent-fg hover:opacity-90'
                            : 'bg-kumi-surface-subtle text-kumi-fg-muted'
                        }`}
                      >
                        <Save size={11} />
                        <span>Save</span>
                      </button>
                    </div>
                  }
                />
              </div>
            </div>
          )}
        </WorkbenchCanvas>
      </SidebarWorkbench>

      {/* Side-by-Side Revision Comparison Modal */}
      {activePage && compareRevision ? (
        <div
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setCompareRevision(null)
            }
          }}
          className="fixed inset-0 z-[var(--kumi-z-modal)] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Compare revision: ${compareRevision.summary}`}
            className="flex h-[min(82vh,680px)] w-[min(92vw,980px)] flex-col overflow-hidden rounded-kumi-lg border border-kumi-border-strong bg-kumi-surface text-kumi-fg shadow-kumi-md"
          >
            <div className="flex items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface-subtle px-4 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-kumi-fg">
                  Revision: {compareRevision.summary}
                </div>
                <div className="text-[11px] text-kumi-fg-muted">
                  Saved by {compareRevision.savedBy} · {formatTimestamp(compareRevision.savedAt)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={restoringRevId === compareRevision.id}
                  onClick={() => {
                    void handleRestoreRevision(activePage.id, compareRevision)
                  }}
                  className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3 text-xs font-medium text-kumi-accent-fg hover:opacity-90 disabled:opacity-50"
                >
                  <RotateCcw size={12} />
                  <span>Restore Revision</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompareRevision(null)}
                  aria-label="Close revision comparison"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-kumi-border md:grid-cols-2 md:divide-x md:divide-y-0">
              {/* Left: Rendered Revision Preview */}
              <div className="flex min-h-0 flex-col overflow-hidden">
                <div className="border-b border-kumi-border bg-kumi-surface-subtle/50 px-3 py-1.5 text-[11px] font-semibold text-kumi-fg-muted">
                  Snapshot Rendered Preview
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <WikiMarkdownPreview
                    content={compareRevision.content}
                    title={activePage.title}
                    readOnly
                  />
                </div>
              </div>

              {/* Right: Line-Level Diff vs Current */}
              <div className="flex min-h-0 flex-col overflow-hidden">
                <div className="border-b border-kumi-border bg-kumi-surface-subtle/50 px-3 py-1.5 text-[11px] font-semibold text-kumi-fg-muted">
                  Line Changes (Snapshot vs Current)
                </div>
                <div className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed">
                  {computeSimpleLineDiff(compareRevision.content, currentDraftContent).map(
                    (line, idx) => (
                      <div
                        key={idx}
                        className={`whitespace-pre-wrap rounded-[3px] px-2 py-0.5 ${
                          line.kind === 'added'
                            ? 'bg-kumi-success/12 text-kumi-success'
                            : line.kind === 'removed'
                              ? 'bg-kumi-danger/12 text-kumi-danger'
                              : 'text-kumi-fg-muted'
                        }`}
                      >
                        <span className="me-2 inline-block w-3 select-none opacity-70">
                          {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                        </span>
                        <span>{line.text || ' '}</span>
                      </div>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Two-Step Confirmation Dialog for TreeView Context Menu Delete */}
      {pendingTreeDeletePage ? (
        <div
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setPendingTreeDeletePageId(null)
            }
          }}
          className="fixed inset-0 z-[var(--kumi-z-modal)] flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="wiki-tree-delete-title"
            className="w-full max-w-sm overflow-hidden rounded-kumi-lg border border-kumi-border-strong bg-kumi-surface text-kumi-fg shadow-kumi-lg"
          >
            <div className="flex items-center justify-between border-b border-kumi-border px-4 py-3">
              <h2 id="wiki-tree-delete-title" className="text-sm font-semibold text-kumi-fg">
                Delete Wiki Page?
              </h2>
              <button
                type="button"
                onClick={() => setPendingTreeDeletePageId(null)}
                aria-label="Cancel delete"
                className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
              >
                <X size={13.5} aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-2 px-4 py-3.5 text-xs text-kumi-fg-muted">
              <p>
                Delete{' '}
                <strong className="font-semibold text-kumi-fg">
                  {pendingTreeDeletePage.title}
                </strong>
                ?
                {pages.some((p) => p.parentId === pendingTreeDeletePage.id)
                  ? ' Any nested sub-pages will be kept and moved up one level.'
                  : ' This action cannot be undone.'}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-kumi-border bg-kumi-surface-subtle/40 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setPendingTreeDeletePageId(null)}
                className="inline-flex h-7 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg-muted hover:text-kumi-fg"
              >
                Cancel
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => handleDeletePage(pendingTreeDeletePage.id)}
                className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md bg-kumi-danger px-3 text-xs font-semibold text-white transition-opacity hover:opacity-92"
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>Delete Page</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
