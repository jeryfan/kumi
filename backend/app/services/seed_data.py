from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any


def _offset_iso(now_iso: str, hours_ago: float) -> str:
    try:
        base = datetime.fromisoformat(now_iso.replace("Z", "+00:00"))
    except ValueError:
        base = datetime.now(timezone.utc)
    return (base - timedelta(hours=hours_ago)).isoformat()


def starter_code_files(now_iso: str) -> list[dict[str, Any]]:
    return [
        {
            "id": "beacon-index-html",
            "path": "index.html",
            "name": "index.html",
            "folder": "",
            "language": "html",
            "isEntry": True,
            "content": """<!doctype html>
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
""",
            "updatedAt": now_iso,
        },
        {
            "id": "beacon-pricing-ts",
            "path": "src/pricing.ts",
            "name": "pricing.ts",
            "folder": "src",
            "language": "ts",
            "isEntry": False,
            "content": """import { formatCompactNumber, formatUsd } from './formatter'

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
  return `Recommended ${quote.tier}: ${formatUsd(quote.totalUsd)}/mo for ${formatCompactNumber(events)} events & ${seats} seats`
}
""",
            "updatedAt": now_iso,
        },
        {
            "id": "beacon-formatter-ts",
            "path": "src/formatter.ts",
            "name": "formatter.ts",
            "folder": "src",
            "language": "ts",
            "isEntry": False,
            "content": """export function formatUsd(amount: number): string {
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
""",
            "updatedAt": now_iso,
        },
        {
            "id": "beacon-styles-css",
            "path": "styles/app.css",
            "name": "app.css",
            "folder": "styles",
            "language": "css",
            "isEntry": False,
            "content": """:root {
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
""",
            "updatedAt": now_iso,
        },
        {
            "id": "beacon-forecast-py",
            "path": "scripts/revenue_forecast.py",
            "name": "revenue_forecast.py",
            "folder": "scripts",
            "language": "python",
            "isEntry": True,
            "content": """import json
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
""",
            "updatedAt": now_iso,
        },
        {
            "id": "beacon-arch-md",
            "path": "docs/architecture.md",
            "name": "architecture.md",
            "folder": "docs",
            "language": "markdown",
            "isEntry": False,
            "content": """# Beacon Metering Architecture

Beacon ingests high-volume API usage events from customer gateways, rolls them up into hourly/daily usage buckets, and reconciles Stripe invoices at cycle close.

## Ingestion Pipeline

1. **Edge Collector**: Validates API key scopes (`ingest-only` vs `read-only`) and rejects malformed payloads.
2. **Deduplication Window**: Uses `idempotency_key` over a 24-hour sliding window so retries never double-bill.
3. **Rollup Aggregator**: Compacts raw events into UTC daily aggregates and publishes alert threshold events.
4. **Billing Sync**: Converts metered overages + active seats into Stripe invoice line items.
""",
            "updatedAt": now_iso,
        },
        {
            "id": "beacon-checkout-mmd",
            "path": "docs/checkout-flow.mmd",
            "name": "checkout-flow.mmd",
            "folder": "docs",
            "language": "mermaid",
            "isEntry": False,
            "content": """sequenceDiagram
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
""",
            "updatedAt": now_iso,
        },
        {
            "id": "beacon-plans-json",
            "path": "data/plan-tiers.json",
            "name": "plan-tiers.json",
            "folder": "data",
            "language": "json",
            "isEntry": False,
            "content": """{
  "currency": "USD",
  "billingInterval": "monthly",
  "tiers": [
    { "id": "starter", "name": "Starter", "includedEvents": 100000, "baseUsd": 49, "overagePer10kUsd": 4.5 },
    { "id": "growth", "name": "Growth", "includedEvents": 500000, "baseUsd": 249, "overagePer10kUsd": 3.2 },
    { "id": "enterprise", "name": "Enterprise", "includedEvents": 2500000, "baseUsd": 1190, "overagePer10kUsd": 1.9 }
  ]
}
""",
            "updatedAt": now_iso,
        },
        {
            "id": "beacon-usage-csv",
            "path": "data/usage-sample.csv",
            "name": "usage-sample.csv",
            "folder": "data",
            "language": "csv",
            "isEntry": False,
            "content": """org_id,plan,events_30d,seats,overage_usd
org_northwind,growth,640000,14,44.80
org_solstice,enterprise,3120000,32,117.80
org_veridian,starter,125000,6,13.50
org_meridian,growth,488000,11,0.00
""",
            "updatedAt": now_iso,
        },
    ]


def starter_tasks(now_iso: str) -> list[dict[str, Any]]:
    return [
        {
            "id": "eng-201",
            "identifier": "ENG-201",
            "title": "Stripe webhook idempotency & retry dead-letter queue",
            "description": "Ensure duplicate `invoice.finalized` and `customer.subscription.updated` webhooks are safely deduplicated using event IDs, with exponential backoff and a dead-letter queue after 5 failed attempts.",
            "issueType": "feature",
            "status": "in-progress",
            "priority": "urgent",
            "assignee": "Kenji Sato",
            "sprint": "Cycle 18",
            "estimate": 5,
            "dueDate": "2026-12-30",
            "order": 100,
            "tags": ["billing", "reliability", "stripe"],
            "subtasks": [
                {"id": "st-201-1", "title": "Persist processed Stripe event IDs with 7-day TTL", "done": True},
                {"id": "st-201-2", "title": "Add exponential backoff retry worker", "done": True},
                {"id": "st-201-3", "title": "Expose DLQ replay CLI & alert webhook", "done": False},
            ],
            "comments": [
                {
                    "id": "cmt-201-1",
                    "authorName": "Kenji Sato",
                    "authorInitials": "KS",
                    "body": "Idempotency store is live in staging. Running replay tests against duplicate webhook bursts next.",
                    "createdAt": now_iso,
                },
                {
                    "id": "cmt-201-2",
                    "authorName": "Maya Lin",
                    "authorInitials": "ML",
                    "body": "Let's surface DLQ count on the Operations status card once the metric endpoint lands.",
                    "createdAt": now_iso,
                },
            ],
            "updatedAt": now_iso,
        },
        {
            "id": "eng-202",
            "identifier": "ENG-202",
            "title": "Streaming CSV export for >100k usage events without OOM",
            "description": "Replace buffered pandas/in-memory export with chunked streaming generator so enterprise accounts exporting 250k+ daily rows stay under 64MB worker RSS.",
            "issueType": "feature",
            "status": "review",
            "priority": "high",
            "assignee": "Priya Nair",
            "sprint": "Cycle 18",
            "estimate": 3,
            "dueDate": "2026-12-28",
            "order": 100,
            "tags": ["exports", "performance"],
            "subtasks": [
                {"id": "st-202-1", "title": "Stream cursor batches of 2,000 rows", "done": True},
                {"id": "st-202-2", "title": "Verify UTF-8 BOM & RFC 4180 quoting in Excel", "done": True},
            ],
            "comments": [],
            "updatedAt": now_iso,
        },
        {
            "id": "eng-203",
            "identifier": "ENG-203",
            "title": "SAML SSO assertion clock-skew tolerance (60s window)",
            "description": "Allow configurable ±60s `NotBefore` / `NotOnOrAfter` clock skew when validating Okta and Entra ID SAML assertions to stop intermittent login rejections.",
            "issueType": "bug",
            "status": "in-progress",
            "priority": "high",
            "assignee": "Kenji Sato",
            "sprint": "Cycle 18",
            "estimate": 2,
            "dueDate": "2026-12-29",
            "order": 200,
            "tags": ["auth", "enterprise"],
            "subtasks": [
                {"id": "st-203-1", "title": "Add skew unit tests for boundary timestamps", "done": False},
            ],
            "comments": [],
            "updatedAt": now_iso,
        },
        {
            "id": "eng-204",
            "identifier": "ENG-204",
            "title": "Usage alert threshold notifications via webhook & email",
            "description": "Trigger configurable alerts at 75%, 90%, and 100% of monthly included event quotas with cooldown suppression to prevent duplicate pages.",
            "issueType": "feature",
            "status": "todo",
            "priority": "medium",
            "assignee": "Maya Lin",
            "sprint": "Cycle 18",
            "estimate": 5,
            "dueDate": "2027-01-03",
            "order": 100,
            "tags": ["alerts", "notifications"],
            "subtasks": [],
            "comments": [],
            "updatedAt": now_iso,
        },
        {
            "id": "eng-205",
            "identifier": "ENG-205",
            "title": "Fix timezone rollover bug in daily rollup aggregation",
            "description": "Orgs configured in UTC-8 see the last 8 hours of month-end usage shifted into the next billing cycle when the rollup worker uses local container time instead of explicit UTC.",
            "issueType": "bug",
            "status": "todo",
            "priority": "urgent",
            "assignee": "Priya Nair",
            "sprint": "Cycle 18",
            "estimate": 3,
            "dueDate": "2026-12-27",
            "order": 200,
            "tags": ["metering", "bug"],
            "subtasks": [
                {"id": "st-205-1", "title": "Enforce UTC-anchored day boundary in rollup SQL", "done": False},
                {"id": "st-205-2", "title": "Backfill affected November usage records", "done": False},
            ],
            "comments": [],
            "updatedAt": now_iso,
        },
        {
            "id": "eng-206",
            "identifier": "ENG-206",
            "title": "Role-based API key scoping (read-only vs ingest-only)",
            "description": "Support fine-grained API key permissions so ingestion agents can only call `/v1/events` while BI tools hold read-only analytics tokens.",
            "issueType": "feature",
            "status": "done",
            "priority": "medium",
            "assignee": "Kenji Sato",
            "sprint": "Cycle 18",
            "estimate": 3,
            "dueDate": "2026-12-22",
            "order": 100,
            "tags": ["security", "api"],
            "subtasks": [
                {"id": "st-206-1", "title": "Add scope bitmask validation middleware", "done": True},
                {"id": "st-206-2", "title": "Document key rotation flow in Team Wiki", "done": True},
            ],
            "comments": [],
            "updatedAt": now_iso,
        },
        {
            "id": "eng-207",
            "identifier": "ENG-207",
            "title": "Dark-mode contrast audit for embedded billing widgets",
            "description": "Verify WCAG AA contrast ratios across embedded usage charts, invoice status badges, and overage banners in dark host portals.",
            "issueType": "chore",
            "status": "backlog",
            "priority": "low",
            "assignee": "Maya Lin",
            "sprint": "Cycle 19",
            "estimate": 2,
            "order": 100,
            "tags": ["design", "a11y"],
            "subtasks": [],
            "comments": [],
            "updatedAt": now_iso,
        },
        {
            "id": "eng-208",
            "identifier": "ENG-208",
            "title": "Per-seat vs metered overage hybrid invoice line items",
            "description": "Split hybrid contracts into clear base platform, active seat, and metered overage line items with transparent unit math on PDF receipts.",
            "issueType": "feature",
            "status": "backlog",
            "priority": "high",
            "assignee": "Alex Rivera",
            "sprint": "Cycle 19",
            "estimate": 8,
            "order": 200,
            "tags": ["billing", "pricing"],
            "subtasks": [],
            "comments": [],
            "updatedAt": now_iso,
        },
    ]


def starter_chat_channels(now_iso: str) -> list[dict[str, Any]]:
    return [
        {
            "id": "general",
            "name": "general",
            "kind": "channel",
            "description": "Company-wide announcements, milestones, and weekly product demos.",
            "topic": "Cycle 18 ships Friday — add your demo links below",
            "members": ["Alex Rivera", "Maya Lin", "Kenji Sato", "Priya Nair"],
            "pinnedNote": {
                "title": "Weekly Demo Checklist",
                "lines": [
                    "Record 2-minute walkthrough for Stripe DLQ replay",
                    "Share Q4 enterprise usage growth snapshot",
                    "Confirm holiday on-call rotation handoff",
                ],
            },
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
        {
            "id": "engineering",
            "name": "engineering",
            "kind": "channel",
            "description": "Architecture decisions, PR reviews, and backend metering discussions.",
            "topic": "Rollup timezone fix (ENG-205) & streaming CSV export review",
            "members": ["Kenji Sato", "Priya Nair", "Alex Rivera"],
            "pinnedNote": {
                "title": "Active Engineering Priorities",
                "lines": [
                    "ENG-201: Stripe webhook idempotency & retry DLQ",
                    "ENG-202: Streaming CSV export memory benchmark",
                    "ENG-205: UTC day-boundary rollup patch",
                ],
            },
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
        {
            "id": "product",
            "name": "product",
            "kind": "channel",
            "description": "Cycle 18 launch checklist, pricing feedback, and customer insights.",
            "topic": "Hybrid seat + metered billing pricing feedback",
            "members": ["Maya Lin", "Alex Rivera", "Priya Nair"],
            "pinnedNote": {
                "title": "Cycle 18 Launch Readiness",
                "lines": [
                    "Review Usage Pricing Calculator copy with Sales",
                    "Sign off on alert threshold email templates",
                ],
            },
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
        {
            "id": "incidents",
            "name": "incidents",
            "kind": "channel",
            "description": "Production alerting, triage threads, and postmortem action items.",
            "topic": "All systems operational · P99 ingest latency 38ms",
            "members": ["Kenji Sato", "Priya Nair", "Alex Rivera"],
            "pinnedNote": {
                "title": "Incident Response Quick Links",
                "lines": [
                    "SEV-1 page escalation: <= 10 min acknowledgement",
                    "Always link postmortem page in Team Wiki within 48h",
                ],
            },
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
        {
            "id": "dm-maya",
            "name": "Maya Lin (Design)",
            "kind": "dm",
            "description": "Direct messages with Maya Lin",
            "topic": "Design reviews & billing widget polish",
            "members": ["Maya Lin", "You"],
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
        {
            "id": "dm-kenji",
            "name": "Kenji Sato (Backend)",
            "kind": "dm",
            "description": "Direct messages with Kenji Sato",
            "topic": "Stripe webhooks & SAML SSO",
            "members": ["Kenji Sato", "You"],
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
        {
            "id": "dm-notes",
            "name": "Saved Notes (You)",
            "kind": "dm",
            "description": "Private scratchpad for snippets, links, and reminders.",
            "topic": "Personal reminders",
            "members": ["You"],
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
    ]


def starter_chat_messages(now_iso: str) -> list[dict[str, Any]]:
    return [
        {
            "id": "msg-gen-1",
            "channelId": "general",
            "authorId": "member-maya",
            "authorName": "Maya Lin",
            "authorInitials": "ML",
            "body": "Morning team! Cycle 18 metering & billing docs are updated in Team Wiki. Drop any customer questions before Friday's demo.",
            "pinned": True,
            "replies": [
                {
                    "id": "rep-gen-1",
                    "authorName": "Kenji Sato",
                    "authorInitials": "KS",
                    "body": "Added the webhook idempotency sequence diagram to the Architecture page too.",
                    "createdAt": now_iso,
                }
            ],
            "reactions": [{"emoji": "🚀", "count": 3, "users": ["member-kenji", "member-priya", "member-alex"]}],
            "createdAt": now_iso,
        },
        {
            "id": "msg-eng-1",
            "channelId": "engineering",
            "authorId": "member-kenji",
            "authorName": "Kenji Sato",
            "authorInitials": "KS",
            "body": "Heads up on ENG-201: Stripe retry bursts are now deduplicated by event ID before hitting the invoice ledger. Ready for final review.",
            "pinned": False,
            "replies": [
                {
                    "id": "rep-eng-1",
                    "authorName": "Priya Nair",
                    "authorInitials": "PN",
                    "body": "Nice! I'll verify the DLQ metric counter right after lunch.",
                    "createdAt": now_iso,
                }
            ],
            "reactions": [{"emoji": "👍", "count": 2, "users": ["member-priya", "member-alex"]}],
            "createdAt": now_iso,
        },
        {
            "id": "msg-eng-2",
            "channelId": "engineering",
            "authorId": "member-priya",
            "authorName": "Priya Nair",
            "authorInitials": "PN",
            "body": "Benchmarked the streaming CSV exporter (ENG-202) at 250k usage rows — peak RSS stayed at 41 MB vs 1.4 GB before.",
            "pinned": True,
            "replies": [],
            "reactions": [{"emoji": "🔥", "count": 3, "users": ["member-kenji", "member-maya", "member-alex"]}],
            "createdAt": now_iso,
        },
        {
            "id": "msg-prod-1",
            "channelId": "product",
            "authorId": "member-maya",
            "authorName": "Maya Lin",
            "authorInitials": "ML",
            "body": "Enterprise prospects asked for transparent per-seat + metered overage line items on monthly invoices (tracked in ENG-208).",
            "pinned": False,
            "replies": [],
            "reactions": [{"emoji": "👀", "count": 1, "users": ["member-alex"]}],
            "createdAt": now_iso,
        },
        {
            "id": "msg-inc-1",
            "channelId": "incidents",
            "authorId": "member-kenji",
            "authorName": "Kenji Sato",
            "authorInitials": "KS",
            "body": "No active incidents. Synthetic ingest checks across us-central1 and europe-west1 are green at 99.98% 30-day availability.",
            "pinned": False,
            "replies": [],
            "reactions": [],
            "createdAt": now_iso,
        },
    ]


def starter_wiki_pages(now_iso: str) -> list[dict[str, Any]]:
    return [
        {
            "id": "wiki-welcome",
            "order": 10,
            "title": "Welcome & Operating Principles",
            "icon": "compass",
            "category": "Company",
            "tags": ["handbook", "onboarding"],
            "starred": True,
            "content": """# Welcome to Beacon

Beacon helps API-first engineering teams meter product usage, alert on quota spikes, and reconcile usage-based billing with zero revenue leakage.

## Operating Principles

- **Idempotency by default**: Every ingestion and billing endpoint must tolerate retries safely.
- **Observable latency**: Track P50/P99 timings and error budgets on every service boundary.
- **Write clear runbooks**: Every alert that pages an engineer links directly to a tested mitigation checklist.
""",
            "revisions": [
                {
                    "id": "rev-welcome-1",
                    "summary": "Initial handbook version",
                    "content": "# Welcome to Beacon\n\nInitial operating principles.",
                    "savedBy": "Maya Lin",
                    "savedAt": _offset_iso(now_iso, 168),
                }
            ],
            "updatedBy": "Maya Lin",
            "updatedAt": _offset_iso(now_iso, 2.5),
        },
        {
            "id": "wiki-weekly-sync",
            "order": 20,
            "title": "Weekly Sync Template",
            "icon": "calendar",
            "category": "Company",
            "tags": ["meeting", "template"],
            "starred": False,
            "content": """# Weekly Product & Engineering Sync

## 1. Key Metrics
- Active billable organizations:
- 7-day ingested events:
- P99 ingestion latency:

## 2. Shipped This Week
- [ ] Highlight customer-facing launches

## 3. Risks & Blockers
- Call out dependencies and open SEV-2+ follow-ups
""",
            "revisions": [],
            "updatedBy": "Alex Rivera",
            "updatedAt": _offset_iso(now_iso, 5.5),
        },
        {
            "id": "wiki-architecture",
            "order": 30,
            "title": "System Architecture Overview",
            "icon": "layers",
            "category": "Engineering",
            "tags": ["architecture", "metering", "billing"],
            "starred": True,
            "content": """# System Architecture Overview

Beacon separates high-throughput event ingestion from financial ledger reconciliation so traffic bursts never degrade billing accuracy.

## Core Services

1. **Edge Ingest API**: Authenticates scoped API keys (`ingest-only`), enforces rate limits, and writes raw batches to durable storage.
2. **Rollup Worker**: Aggregates events into UTC hourly and daily usage counters with 24-hour idempotency deduplication.
3. **Alert Engine**: Evaluates 75%, 90%, and 100% quota thresholds and dispatches webhook/email alerts.
4. **Billing Reconciler**: Syncs tiered overages and active seats to Stripe with full webhook replay protection.

## Dataflow Topology

```mermaid
flowchart TD
    API[Edge Ingest API] --> Queue[Event Stream]
    Queue --> Rollup[UTC Rollup Worker]
    Rollup --> Alerts[Threshold Alerts]
    Rollup --> Ledger[Billing Reconciler]
    Ledger --> Stripe[Stripe Invoices]
```
""",
            "revisions": [
                {
                    "id": "rev-arch-1",
                    "summary": "Added Mermaid dataflow diagram",
                    "content": "# System Architecture Overview\n\nCore ingestion and billing services overview.",
                    "savedBy": "Kenji Sato",
                    "savedAt": _offset_iso(now_iso, 48),
                }
            ],
            "updatedBy": "Kenji Sato",
            "updatedAt": _offset_iso(now_iso, 14),
        },
        {
            "id": "wiki-db-migration",
            "parentId": "wiki-architecture",
            "order": 31,
            "title": "Database Migration Checklist",
            "icon": "database",
            "category": "Engineering",
            "tags": ["architecture", "runbook", "database"],
            "starred": False,
            "content": """# Database Migration Checklist

All schema migrations against the usage ledger must follow expand-and-contract deployment steps.

## Pre-Flight Checks
- [ ] Migration is strictly backward-compatible with the currently running release
- [ ] Indexes are created concurrently without locking active writes
- [ ] Backfill script runs in batches <= 5,000 rows with throttling
- [ ] Rollback script verified in staging
""",
            "revisions": [],
            "updatedBy": "Priya Nair",
            "updatedAt": _offset_iso(now_iso, 29),
        },
        {
            "id": "wiki-api-versioning",
            "order": 40,
            "title": "API Design & Versioning Guide",
            "icon": "code",
            "category": "Engineering",
            "tags": ["api", "standards"],
            "starred": False,
            "content": """# API Design & Versioning Guide

## Key Conventions
- Prefix public endpoints with `/v1/` and never introduce breaking response changes within a major version.
- Require `Idempotency-Key` headers on all mutation endpoints (`POST /v1/events`, `POST /v1/invoices/preview`).
- Support role-scoped keys: `ingest-only` tokens may only write events; `read-only` tokens may only read rollups and exports.
- Return RFC 7807 error objects with explicit machine-readable `code` and `requestId`.
""",
            "revisions": [],
            "updatedBy": "Kenji Sato",
            "updatedAt": _offset_iso(now_iso, 52),
        },
        {
            "id": "wiki-incident-runbook",
            "order": 50,
            "title": "Incident Response Runbook",
            "icon": "shield-alert",
            "category": "Engineering",
            "tags": ["runbook", "incidents", "on-call"],
            "starred": True,
            "content": """# Incident Response Runbook

## Severity Matrix

| Severity | Definition | Target Ack | Update Cadence |
| --- | --- | --- | --- |
| SEV-1 | Ingest API down or double-billing detected | 10 min | Every 15 min |
| SEV-2 | Delayed rollups (>15 min) or webhook backlog | 30 min | Every 30 min |
| SEV-3 | Single-tenant export or UI degradation | 2 hours | Daily |

## Immediate Triage Steps
- [ ] Post incident summary in `#incidents` and designate Incident Commander
- [ ] Check dead-letter queue depth for Stripe webhooks (`ENG-201`)
- [ ] Verify UTC rollup worker lag and container RSS memory
- [ ] File postmortem page in Team Wiki within 48 hours of resolution
""",
            "revisions": [],
            "updatedBy": "Priya Nair",
            "updatedAt": _offset_iso(now_iso, 76),
        },
        {
            "id": "wiki-cycle18-prd",
            "order": 60,
            "title": "Cycle 18 Metering & Billing PRD",
            "icon": "file-text",
            "category": "Product",
            "tags": ["prd", "billing", "cycle-18"],
            "starred": False,
            "content": """# Cycle 18 Metering & Billing PRD

## Goals
1. Eliminate webhook duplicate-billing edge cases via durable event idempotency (`ENG-201`).
2. Enable streaming CSV exports for >100k usage rows without OOM errors (`ENG-202`).
3. Ship proactive usage threshold alerts at 75%, 90%, and 100% quota (`ENG-204`).
4. Fix UTC rollover aggregation drift for non-UTC customer accounts (`ENG-205`).

## Pricing Tiers Reference
- **Starter**: $49/mo · 100k included events · $4.50 per 10k overage · $12/seat
- **Growth**: $249/mo · 500k included events · $3.20 per 10k overage · $18/seat
- **Enterprise**: $1,190/mo · 2.5M included events · $1.90 per 10k overage · $24/seat
""",
            "revisions": [],
            "updatedBy": "Maya Lin",
            "updatedAt": _offset_iso(now_iso, 102),
        },
        {
            "id": "wiki-release-playbook",
            "order": 70,
            "title": "Release & Rollback Playbook",
            "icon": "rocket",
            "category": "Operations",
            "tags": ["runbook", "release"],
            "starred": False,
            "content": """# Release & Rollback Playbook

## Canary Rollout
1. Deploy revision with 10% traffic split and monitor P99 latency + 5xx rate for 10 minutes.
2. Promote to 50% and confirm webhook DLQ remains at zero.
3. Promote to 100% and tag release commit.

## Instant Rollback
- Route 100% traffic back to the previous verified revision immediately if 5xx exceeds 0.5% or billing reconciliation assertions fail.
""",
            "revisions": [],
            "updatedBy": "Alex Rivera",
            "updatedAt": _offset_iso(now_iso, 134),
        },
    ]


def starter_knowledge_chunks() -> list[dict[str, Any]]:
    now_iso = "2026-12-24T00:00:00+00:00"
    return [
        {
            "id": page["id"],
            "title": page["title"],
            "category": page["category"],
            "tags": page.get("tags", []),
            "content": page["content"],
        }
        for page in starter_wiki_pages(now_iso)
    ]


def builtin_ai_assistants() -> list[dict[str, Any]]:
    return [
        {
            "id": "general",
            "name": "General Assistant",
            "description": "Balanced partner for workspace search, calculations, artifacts, and issue drafting.",
            "icon": "sparkles",
            "systemPrompt": "You are a concise, accurate product & engineering assistant for the Beacon workspace.",
            "defaultModel": "claude-sonnet-4",
            "enabledTools": ["python_eval", "workspace_search", "create_artifact", "create_task", "save_wiki_page"],
        },
        {
            "id": "code-partner",
            "name": "Code Partner",
            "description": "Focused on TypeScript/Python implementation, debugging, and architecture diagrams.",
            "icon": "code",
            "systemPrompt": "Prioritize strongly typed, minimal, production-ready code and clear failure handling.",
            "defaultModel": "claude-sonnet-4",
            "enabledTools": ["python_eval", "workspace_search", "create_artifact", "write_code_file"],
        },
        {
            "id": "data-analyst",
            "name": "Data & Math Analyst",
            "description": "Verifies metrics, MRR/CAGR growth, cohort tables, and CSV summaries with Python.",
            "icon": "bar-chart",
            "systemPrompt": "Always compute exact figures using python_eval before summarizing conclusions.",
            "defaultModel": "gemini-2.5-pro",
            "enabledTools": ["python_eval", "workspace_search", "create_artifact"],
        },
        {
            "id": "tech-writer",
            "name": "Technical Writer",
            "description": "Drafts PRDs, incident runbooks, RFCs, and structured Team Wiki documentation.",
            "icon": "book-open",
            "systemPrompt": "Produce clear, structured Markdown documentation with tables, checklists, and concise headings.",
            "defaultModel": "gpt-4.1",
            "enabledTools": ["workspace_search", "create_artifact", "save_wiki_page"],
        },
    ]
