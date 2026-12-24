// Root route (#/): Beacon Workspace Task View displaying live-themed miniature window cards for each independent product application (playground-only).
import { CommandPalette, type CommandItem } from '@jeryfan/kumi/command-palette'
import { Content } from '@jeryfan/kumi/content'
import { getThemePreset, KUMI_THEME_PRESET_IDS } from '@jeryfan/kumi/themes'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowUpRight,
  BookOpen,
  Check,
  Code2,
  FileText,
  Kanban,
  MessageSquare,
  Moon,
  Palette,
  PictureInPicture2,
  Rows3,
  Search,
  Sparkles,
  Sun,
  Workflow
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AccountStatusButton } from './AuthProvider.js'
import { useStudioSettings } from './studioSettings.js'
import { WORKSPACE_APPS, type WorkspaceAppRouteId, type WorkspaceAppMeta } from './workspaceApps.js'
import { usePlaygroundWorkspace } from './workspaceContext.js'
import { renderWorkspaceFileIcon } from './workspaceFiles.js'

const BEACON_APP_DETAILS: Readonly<
  Record<
    WorkspaceAppRouteId,
    {
      readonly description: string
      readonly keywords: readonly string[]
      readonly shortcut: readonly string[]
      readonly chordKey: string
    }
  >
> = {
  ide: {
    description:
      'TypeScript & Python pricing repository with syntax-highlighted editing, live HTML preview, and output console.',
    keywords: ['code', 'ide', 'repository', 'pricing', 'python', 'typescript', 'console'],
    shortcut: ['G', 'C'],
    chordKey: 'c'
  },
  workstudio: {
    description:
      'Cycle 18 sprint board and filterable table for Beacon metering, Stripe billing, and SSO issues.',
    keywords: ['work', 'sprint', 'issues', 'kanban', 'table', 'cycle 18', 'eng'],
    shortcut: ['G', 'W'],
    chordKey: 'w'
  },
  canvas: {
    description:
      'Visual pipeline studio for support triage, batch invoicing, webhook enrichment, and incident automation.',
    keywords: ['workflow', 'pipeline', 'orchestration', 'automation', 'nodes', 'runs'],
    shortcut: ['G', 'F'],
    chordKey: 'f'
  },
  agent: {
    description:
      'Workspace AI partner with Python math, wiki retrieval, approval-gated actions, and live artifacts.',
    keywords: ['ai', 'assistant', 'agent', 'artifacts', 'traces', 'python'],
    shortcut: ['G', 'A'],
    chordKey: 'a'
  },
  im: {
    description:
      'Real-time team channels, threaded discussions, pinned notes, and shared Beacon reference files.',
    keywords: ['chat', 'channels', 'messages', 'threads', 'dm', 'incidents'],
    shortcut: ['G', 'T'],
    chordKey: 't'
  },
  docs: {
    description:
      'Hierarchical team knowledge base with nested pages, Markdown & Mermaid authoring, and revision history.',
    keywords: ['wiki', 'docs', 'knowledge', 'handbook', 'runbooks', 'architecture', 'prd'],
    shortcut: ['G', 'D'],
    chordKey: 'd'
  }
}

const CHORD_KEY_TO_APP: Readonly<Record<string, WorkspaceAppMeta>> = Object.fromEntries(
  WORKSPACE_APPS.map((app) => [BEACON_APP_DETAILS[app.id].chordKey, app])
)

const FEATURED_REFERENCE_DOC_IDS = [
  'file-beacon-q4-deck',
  'file-beacon-pricing-model',
  'file-beacon-architecture-spec',
  'file-beacon-enterprise-memo',
  'file-beacon-ingest-flow'
] as const

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  ) {
    return true
  }
  return Boolean(target.closest('[contenteditable="true"], [role="textbox"]'))
}

function IdeMiniPreview(): ReactNode {
  return (
    <div className="flex h-full w-full overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Explorer sidebar */}
      <div className="flex w-[66px] flex-shrink-0 flex-col gap-1 border-e border-kumi-border bg-kumi-surface-subtle/80 p-1.5 font-mono text-[7.5px] leading-none">
        <span className="truncate font-semibold text-kumi-fg-muted">beacon-web</span>
        <span className="mt-0.5 rounded-[3px] bg-kumi-ring/15 px-1 py-0.5 font-medium text-kumi-fg">
          pricing.ts
        </span>
        <span className="truncate px-1 text-kumi-fg-muted">index.html</span>
        <span className="truncate px-1 text-kumi-fg-muted">app.css</span>
        <span className="truncate px-1 text-kumi-fg-muted">forecast.py</span>
      </div>
      {/* Code editor + live calculator split */}
      <div className="grid min-w-0 flex-1 grid-cols-12 divide-x divide-kumi-border">
        <div className="col-span-7 flex flex-col gap-1 p-2 font-mono text-[7.5px] leading-tight">
          <div className="flex items-center justify-between border-b border-kumi-border pb-1">
            <span className="truncate font-semibold text-kumi-fg">src/pricing.ts</span>
            <span className="rounded bg-kumi-ring/15 px-1 py-0.2 text-[6.5px] text-kumi-ring">
              TS
            </span>
          </div>
          <div className="truncate text-kumi-ring">export function estimate()</div>
          <div className="truncate ps-2 text-kumi-fg-muted">const events = 420_000</div>
          <div className="truncate ps-2 text-kumi-fg-muted">const seats = 12</div>
          <div className="truncate ps-2 text-kumi-info">return formatUsd(337)</div>
        </div>
        <div className="col-span-5 flex flex-col justify-between bg-kumi-surface-subtle/50 p-2">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-kumi-ring/15 px-1.5 py-0.5 text-[6.5px] font-semibold text-kumi-ring">
              Live
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-kumi-success" />
          </div>
          <div className="rounded-[4px] border border-kumi-border bg-kumi-surface p-1.5">
            <div className="text-[6.5px] font-medium text-kumi-fg-muted">Starter Tier</div>
            <div className="mt-0.5 font-mono text-[10px] font-bold tracking-tight text-kumi-fg">
              $337/mo
            </div>
            <div className="mt-0.5 text-[6.5px] text-kumi-fg-muted">420K · 12 seats</div>
          </div>
        </div>
      </div>
    </div>
  )
}

function WorkStudioMiniPreview(): ReactNode {
  const lanes = [
    { label: 'Backlog', dot: 'bg-kumi-fg-muted/60', items: ['ENG-207'] },
    { label: 'Todo', dot: 'bg-kumi-ring', items: ['ENG-204', 'ENG-205'] },
    { label: 'Active', dot: 'bg-kumi-info', items: ['ENG-201', 'ENG-203'] },
    { label: 'Review', dot: 'bg-kumi-warning', items: ['ENG-202'] },
    { label: 'Done', dot: 'bg-kumi-success', items: ['ENG-206'] }
  ] as const

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      <div className="flex items-center justify-between gap-1 border-b border-kumi-border bg-kumi-surface-subtle/75 px-2 py-1 text-[7.5px]">
        <span className="font-semibold text-kumi-fg">Cycle 18</span>
        <span className="font-mono text-[7px] text-kumi-fg-muted">3/31 pts · WIP ok</span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-5 gap-1 bg-kumi-surface-subtle/35 p-1.5">
        {lanes.map((lane) => (
          <div
            key={lane.label}
            className="flex min-w-0 flex-col gap-1 rounded-[4px] border border-kumi-border/75 bg-kumi-surface-subtle/60 p-1"
          >
            <div className="flex items-center gap-1">
              <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${lane.dot}`} />
              <span className="truncate text-[6.5px] font-semibold text-kumi-fg-muted">
                {lane.label}
              </span>
            </div>
            {lane.items.map((key) => (
              <div
                key={key}
                className={`rounded-[3px] border bg-kumi-surface px-1 py-0.5 ${
                  key === 'ENG-201' ? 'border-kumi-danger/45' : 'border-kumi-border'
                }`}
              >
                <div className="truncate font-mono text-[6.5px] font-semibold text-kumi-fg">
                  {key}
                </div>
                <span
                  className={`mt-0.5 block h-1 w-3/4 rounded-full ${
                    key === 'ENG-201' ? 'bg-kumi-danger/65' : 'bg-kumi-fg-muted/30'
                  }`}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function DocsMiniPreview(): ReactNode {
  return (
    <div className="flex h-full w-full overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Left hierarchical wiki tree sidebar */}
      <div className="flex w-[72px] flex-shrink-0 flex-col gap-1 border-e border-kumi-border bg-kumi-surface-subtle/75 p-1.5 text-[7.5px] leading-tight">
        <span className="font-semibold text-kumi-fg-muted">Wiki</span>
        <span className="rounded-[3px] bg-kumi-ring/15 px-1 py-0.5 font-medium text-kumi-fg">
          Cycle 18 PRD
        </span>
        <span className="truncate ps-1.5 text-kumi-fg-muted">Ingest Spec</span>
        <span className="truncate ps-1.5 text-kumi-fg-muted">Runbooks</span>
        <span className="truncate px-1 text-kumi-fg-muted">Handbook</span>
      </div>
      {/* Center rich Markdown & Mermaid canvas */}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2">
        <div className="flex items-center justify-between gap-1 border-b border-kumi-border/80 pb-1">
          <span className="truncate text-[8.5px] font-semibold text-kumi-fg">
            Metering Architecture
          </span>
          <span className="rounded-full bg-kumi-info/15 px-1.5 py-0.2 text-[6.5px] font-medium text-kumi-info">
            Synced
          </span>
        </div>
        <span className="h-1.5 w-full rounded-full bg-kumi-fg-muted/28" />
        <span className="h-1.5 w-4/5 rounded-full bg-kumi-fg-muted/20" />
        <div className="mt-auto flex items-center justify-center gap-1 rounded-[4px] border border-kumi-border bg-kumi-surface-subtle/60 px-1.5 py-1.5 font-mono text-[6.5px]">
          <span className="rounded-[3px] border border-kumi-ring/45 bg-kumi-ring/12 px-1 py-0.5 text-kumi-fg">
            Edge
          </span>
          <span className="text-kumi-fg-muted">→</span>
          <span className="rounded-[3px] border border-kumi-info/45 bg-kumi-info/12 px-1 py-0.5 text-kumi-fg">
            Rollup
          </span>
          <span className="text-kumi-fg-muted">→</span>
          <span className="rounded-[3px] border border-kumi-success/45 bg-kumi-success/12 px-1 py-0.5 text-kumi-fg">
            Stripe
          </span>
        </div>
      </div>
      {/* Right outline rail */}
      <div className="flex w-12 flex-shrink-0 flex-col gap-1 border-s border-kumi-border bg-kumi-surface-subtle/45 p-1.5 text-[6.5px]">
        <span className="font-semibold text-kumi-fg-muted">TOC</span>
        <span className="truncate font-medium text-kumi-ring">Overview</span>
        <span className="truncate text-kumi-fg-muted">Pipeline</span>
        <span className="truncate text-kumi-fg-muted">SLAs</span>
      </div>
    </div>
  )
}

function TeamChatMiniPreview(): ReactNode {
  return (
    <div className="flex h-full w-full overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Channel list */}
      <div className="flex w-[84px] flex-shrink-0 flex-col gap-1 border-e border-kumi-border bg-kumi-surface-subtle/75 p-1.5 text-[7.5px]">
        <span className="px-1 text-[6.5px] font-semibold text-kumi-fg-muted uppercase">
          Channels
        </span>
        <div className="flex items-center justify-between rounded-[4px] bg-kumi-ring/15 px-1.5 py-0.5 font-medium text-kumi-fg">
          <span className="truncate">#engineering</span>
          <span className="h-1.5 w-1.5 rounded-full bg-kumi-ring" />
        </div>
        <span className="truncate px-1.5 py-0.5 text-kumi-fg-muted">#billing-ops</span>
        <span className="truncate px-1.5 py-0.5 text-kumi-fg-muted">#incidents</span>
      </div>
      {/* Chat thread */}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2">
        <div className="flex items-start gap-1.5">
          <span className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-kumi-info/20 text-[6.5px] font-semibold text-kumi-info">
            KS
          </span>
          <div className="min-w-0 flex-1 rounded-[5px] bg-kumi-surface-subtle px-2 py-1">
            <div className="text-[7px] font-semibold text-kumi-fg">Kenji Sato</div>
            <div className="truncate text-[7px] text-kumi-fg-muted">
              DLQ replay verified on staging
            </div>
          </div>
        </div>
        <div className="flex items-start gap-1.5">
          <span className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-kumi-success/20 text-[6.5px] font-semibold text-kumi-success">
            ML
          </span>
          <div className="min-w-0 flex-1 rounded-[5px] border border-kumi-border bg-kumi-surface px-2 py-1">
            <div className="text-[7px] font-semibold text-kumi-fg">Maya Lin</div>
            <div className="truncate text-[7px] text-kumi-fg-muted">2 replies · ENG-201</div>
          </div>
        </div>
      </div>
    </div>
  )
}

function FlowCanvasMiniPreview(): ReactNode {
  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface-subtle/55">
      <svg
        viewBox="0 0 260 112"
        className="h-full w-full"
        aria-hidden="true"
        preserveAspectRatio="xMidYMid meet"
      >
        <path
          d="M 64 52 C 82 52, 82 32, 100 32"
          fill="none"
          stroke="var(--kumi-ring)"
          strokeWidth="1.6"
          strokeOpacity="0.8"
        />
        <path
          d="M 64 52 C 82 52, 82 74, 100 74"
          fill="none"
          stroke="var(--kumi-fg-muted)"
          strokeWidth="1.3"
          strokeOpacity="0.45"
        />
        <path
          d="M 164 32 C 180 32, 180 52, 196 52"
          fill="none"
          stroke="var(--kumi-ring)"
          strokeWidth="1.6"
          strokeOpacity="0.8"
        />
        <path
          d="M 164 74 C 180 74, 180 52, 196 52"
          fill="none"
          stroke="var(--kumi-fg-muted)"
          strokeWidth="1.3"
          strokeOpacity="0.45"
        />
        {/* Trigger node */}
        <rect
          x="12"
          y="36"
          width="52"
          height="32"
          rx="6"
          fill="var(--kumi-surface)"
          stroke="var(--kumi-border-strong)"
          strokeWidth="1"
        />
        <circle cx="23" cy="52" r="4" fill="var(--kumi-ring)" fillOpacity="0.3" />
        <text x="32" y="55" fontSize="8" fontWeight="600" fill="var(--kumi-fg)">
          Start
        </text>
        {/* LLM node */}
        <rect
          x="100"
          y="16"
          width="64"
          height="32"
          rx="6"
          fill="var(--kumi-surface)"
          stroke="var(--kumi-ring)"
          strokeWidth="1.35"
        />
        <circle cx="111" cy="32" r="4" fill="var(--kumi-info)" fillOpacity="0.35" />
        <text x="120" y="35" fontSize="8" fontWeight="600" fill="var(--kumi-fg)">
          Triage
        </text>
        {/* Docs node */}
        <rect
          x="100"
          y="58"
          width="64"
          height="32"
          rx="6"
          fill="var(--kumi-surface)"
          stroke="var(--kumi-border-strong)"
          strokeWidth="1"
        />
        <circle cx="111" cy="74" r="4" fill="var(--kumi-warning)" fillOpacity="0.35" />
        <text x="120" y="77" fontSize="8" fontWeight="600" fill="var(--kumi-fg)">
          Docs
        </text>
        {/* Output node */}
        <rect
          x="196"
          y="36"
          width="52"
          height="32"
          rx="6"
          fill="var(--kumi-surface)"
          stroke="var(--kumi-success)"
          strokeOpacity="0.65"
          strokeWidth="1"
        />
        <circle cx="207" cy="52" r="4" fill="var(--kumi-success)" fillOpacity="0.35" />
        <text x="216" y="55" fontSize="8" fontWeight="600" fill="var(--kumi-fg)">
          Notify
        </text>
      </svg>
      <div className="absolute bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface/95 px-2 py-0.5 text-[6.5px] font-medium text-kumi-fg-muted shadow-2xs">
        <span className="h-1.5 w-1.5 rounded-full bg-kumi-success" />
        <span>4 nodes · Ready</span>
      </div>
    </div>
  )
}

function AgentStudioMiniPreview(): ReactNode {
  return (
    <div className="grid h-full w-full grid-cols-12 overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Left Agent Thread */}
      <div className="col-span-7 flex flex-col gap-1.5 border-e border-kumi-border p-2 text-[7px]">
        <div className="ms-auto max-w-[90%] truncate rounded-[5px] bg-kumi-surface-subtle px-1.5 py-1 text-kumi-fg">
          Forecast Q1 MRR growth
        </div>
        <div className="flex items-center gap-1 rounded-[4px] border border-kumi-border bg-kumi-surface-subtle/60 px-1.5 py-0.5 font-mono text-[6.5px] text-kumi-fg-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-kumi-success" />
          <span className="truncate">run_python · 42ms</span>
        </div>
        <div className="truncate text-[7px] text-kumi-fg-muted">Projected MRR: $65.4k (+11.8%)</div>
        <div className="mt-auto flex items-center justify-between rounded-[4px] border border-kumi-border-strong bg-kumi-surface px-1.5 py-0.5 text-[6.5px] text-kumi-fg-muted">
          <span>Ask Beacon AI…</span>
          <span className="h-2.5 w-2.5 rounded-[3px] bg-kumi-accent" />
        </div>
      </div>
      {/* Right Artifact Viewer */}
      <div className="col-span-5 flex flex-col justify-between bg-kumi-surface-subtle/50 p-2 text-[7px]">
        <div className="flex items-center justify-between border-b border-kumi-border pb-1">
          <span className="truncate font-semibold text-kumi-fg">Artifact</span>
          <span className="rounded bg-kumi-ring/15 px-1 text-[6px] font-medium text-kumi-ring">
            CSV
          </span>
        </div>
        <div className="rounded-[4px] border border-kumi-border bg-kumi-surface p-1.5 font-mono">
          <div className="text-[6.5px] text-kumi-fg-muted">Next Month</div>
          <div className="mt-0.5 text-[9.5px] font-bold text-kumi-fg">$65,420</div>
          <div className="mt-0.5 text-[6.5px] text-kumi-success">+11.8% MoM</div>
        </div>
      </div>
    </div>
  )
}

function renderAppIcon(id: WorkspaceAppRouteId): ReactNode {
  switch (id) {
    case 'ide':
      return <Code2 size={14} className="text-kumi-ring" />
    case 'workstudio':
      return <Kanban size={14} className="text-kumi-warning" />
    case 'docs':
      return <BookOpen size={14} className="text-kumi-info" />
    case 'im':
      return <MessageSquare size={14} className="text-kumi-success" />
    case 'canvas':
      return <Workflow size={14} className="text-kumi-ring" />
    case 'agent':
      return <Sparkles size={14} className="text-kumi-ring" />
  }
}

function renderMiniPreview(id: WorkspaceAppRouteId): ReactNode {
  switch (id) {
    case 'ide':
      return <IdeMiniPreview />
    case 'workstudio':
      return <WorkStudioMiniPreview />
    case 'docs':
      return <DocsMiniPreview />
    case 'im':
      return <TeamChatMiniPreview />
    case 'canvas':
      return <FlowCanvasMiniPreview />
    case 'agent':
      return <AgentStudioMiniPreview />
  }
}

export function TaskViewLauncher(): ReactNode {
  const navigate = useNavigate()
  const { settings, resolvedTheme, updateSettings } = useStudioSettings()
  const { filesById, popoutTabCount, onPopoutFile, onOpenPopoutWindow } = usePlaygroundWorkspace()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [gChordArmed, setGChordArmed] = useState(false)
  const gChordTimerRef = useRef<number | null>(null)
  const gChordArmedRef = useRef(false)
  const [recentCommandIds, setRecentCommandIds] = useState<readonly string[]>(() => [
    'app:docs',
    'app:workstudio',
    'app:canvas'
  ])
  const activePreset = getThemePreset(settings.themePreset)

  const recordRecent = useCallback((id: string) => {
    setRecentCommandIds((prev) => [id, ...prev.filter((item) => item !== id)].slice(0, 4))
  }, [])

  const clearGChord = useCallback(() => {
    if (gChordTimerRef.current !== null) {
      window.clearTimeout(gChordTimerRef.current)
      gChordTimerRef.current = null
    }
    gChordArmedRef.current = false
    setGChordArmed(false)
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        clearGChord()
        setPaletteOpen((prev) => !prev)
        return
      }

      if (paletteOpen || event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (isEditableKeyboardTarget(event.target)) {
        return
      }

      const key = event.key.toLowerCase()

      if (gChordArmedRef.current) {
        clearGChord()
        const targetApp = CHORD_KEY_TO_APP[key]
        if (targetApp) {
          event.preventDefault()
          recordRecent(`app:${targetApp.id}`)
          void navigate({ to: targetApp.to })
        }
        return
      }

      if (key === 'g' && !event.shiftKey) {
        gChordArmedRef.current = true
        setGChordArmed(true)
        gChordTimerRef.current = window.setTimeout(() => {
          gChordTimerRef.current = null
          gChordArmedRef.current = false
          setGChordArmed(false)
        }, 1100)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      clearGChord()
    }
  }, [clearGChord, navigate, paletteOpen, recordRecent])

  const commandItems = useMemo<readonly CommandItem[]>(() => {
    const workspaceItems: CommandItem[] = WORKSPACE_APPS.map((app) => {
      const details = BEACON_APP_DETAILS[app.id]
      return {
        id: `app:${app.id}`,
        label: app.name,
        subtitle: app.badge,
        group: 'Beacon Apps',
        keywords: [...details.keywords, app.id, app.badge],
        shortcut: details.shortcut,
        icon: renderAppIcon(app.id),
        preview: (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              {renderAppIcon(app.id)}
              <span className="text-xs font-semibold text-kumi-fg">{app.name}</span>
            </div>
            <div className="h-32 w-full overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-bg p-2">
              {renderMiniPreview(app.id)}
            </div>
            <p className="text-[11.5px] leading-relaxed text-kumi-fg-muted">
              {details.description}
            </p>
            <span className="inline-flex w-fit rounded-full border border-kumi-border bg-kumi-surface px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg-muted">
              {app.badge}
            </span>
          </div>
        ),
        onSelect: () => {
          recordRecent(`app:${app.id}`)
          void navigate({ to: app.to })
        }
      }
    })

    const referenceDocItems: CommandItem[] = FEATURED_REFERENCE_DOC_IDS.flatMap((fileId) => {
      const file = filesById.get(fileId)
      if (!file) return []
      return [
        {
          id: `ref:${file.id}`,
          label: file.name,
          subtitle: `Open in floating viewer · .${file.extension}`,
          group: 'Reference Documents',
          keywords: [file.name, file.extension, 'beacon', 'document', 'viewer'],
          icon: renderWorkspaceFileIcon(file.extension, file.editable, 14),
          preview: (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <FileText size={14} className="text-kumi-ring" />
                <span className="truncate text-xs font-semibold text-kumi-fg">{file.name}</span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-kumi-fg-muted">
                Opens this Beacon reference artifact inside the floating multi-tab document viewer.
              </p>
            </div>
          ),
          onSelect: () => {
            recordRecent(`ref:${file.id}`)
            onPopoutFile(file.id)
          }
        }
      ]
    })

    const themePresetChildren: CommandItem[] = KUMI_THEME_PRESET_IDS.map((presetId) => {
      const preset = getThemePreset(presetId)
      const isCurrent = settings.themePreset === presetId && !settings.customAccentColor
      return {
        id: `theme:${presetId}`,
        label: preset.name,
        subtitle: preset.tagline,
        group: 'Color Themes',
        keepOpen: true,
        icon: (
          <span
            className="h-3 w-3 rounded-full border border-kumi-border-strong"
            style={{ backgroundColor: preset.swatches[preset.swatches.length - 1] }}
          />
        ),
        badge: isCurrent ? <Check size={13} className="text-kumi-ring" /> : undefined,
        preview: (
          <div className="flex flex-col gap-3">
            <div
              className="flex h-28 flex-col justify-between rounded-kumi-md border border-kumi-border-strong/70 p-3"
              style={{ backgroundImage: preset.backdrop[resolvedTheme] }}
            >
              <div className="flex items-center gap-1.5">
                {preset.swatches.map((hex) => (
                  <span
                    key={hex}
                    className="h-3 w-3 rounded-full border border-kumi-border-strong/70"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <span className="rounded-kumi-sm border border-kumi-border/80 bg-kumi-surface/85 px-2 py-1 text-[11px] font-medium text-kumi-fg backdrop-blur-xs">
                {preset.name}
              </span>
            </div>
            <p className="text-[11.5px] leading-relaxed text-kumi-fg-muted">{preset.tagline}</p>
          </div>
        ),
        onSelect: () => {
          updateSettings({ themePreset: presetId, customAccentColor: null })
        }
      }
    })

    const lightModeTokens = activePreset.light
    const darkModeTokens = activePreset.dark

    const appearanceItems: CommandItem[] = [
      {
        id: 'action:themes',
        label: 'Switch Color Theme',
        subtitle: `Current: ${activePreset.name}`,
        group: 'Appearance',
        keywords: ['color', 'palette', 'theme', 'preset'],
        icon: <Palette size={14} className="text-kumi-ring" />,
        pageTitle: 'Color Themes',
        pagePlaceholder: 'Filter theme palettes…',
        children: themePresetChildren,
        preview: (
          <div className="flex flex-col gap-2.5">
            <span className="text-xs font-semibold text-kumi-fg">Workspace Theme Palettes</span>
            <div className="grid grid-cols-2 gap-2">
              {KUMI_THEME_PRESET_IDS.slice(0, 4).map((id) => {
                const preset = getThemePreset(id)
                const modeTokens = preset[resolvedTheme]
                return (
                  <div
                    key={id}
                    className="flex h-14 flex-col justify-between overflow-hidden rounded-kumi-sm border p-1.5"
                    style={{
                      backgroundImage: preset.backdrop[resolvedTheme],
                      borderColor: modeTokens.borderStrong ?? 'var(--kumi-border-strong)',
                      color: modeTokens.fg ?? 'var(--kumi-fg)'
                    }}
                  >
                    <div className="flex items-center gap-1">
                      {preset.swatches.slice(0, 3).map((hex) => (
                        <span
                          key={hex}
                          className="h-2 w-2 rounded-full border border-kumi-border-strong/70"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <span className="truncate text-[10px] font-semibold">{preset.name}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )
      },
      {
        id: 'action:toggle-mode',
        label: resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: `Currently ${resolvedTheme}`,
        group: 'Appearance',
        keywords: ['dark', 'light', 'theme', 'mode'],
        keepOpen: true,
        icon: resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />,
        preview: (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-kumi-fg">
              {resolvedTheme === 'dark' ? (
                <Sun size={14} className="text-kumi-warning" />
              ) : (
                <Moon size={14} className="text-kumi-ring" />
              )}
              <span>Color Scheme</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div
                className={`flex h-16 flex-col justify-between rounded-kumi-sm border p-2 ${
                  resolvedTheme === 'light' ? 'border-kumi-ring' : 'border-kumi-border opacity-75'
                }`}
                style={{
                  backgroundColor: lightModeTokens.surface ?? 'var(--kumi-surface)',
                  color: lightModeTokens.fg ?? 'var(--kumi-fg)'
                }}
              >
                <Sun size={12} />
                <span className="text-[10.5px] font-medium">Light</span>
              </div>
              <div
                className={`flex h-16 flex-col justify-between rounded-kumi-sm border p-2 ${
                  resolvedTheme === 'dark' ? 'border-kumi-ring' : 'border-kumi-border opacity-75'
                }`}
                style={{
                  backgroundColor: darkModeTokens.surface ?? 'var(--kumi-surface)',
                  color: darkModeTokens.fg ?? 'var(--kumi-fg)'
                }}
              >
                <Moon size={12} />
                <span className="text-[10.5px] font-medium">Dark</span>
              </div>
            </div>
          </div>
        ),
        onSelect: () => {
          updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })
        }
      },
      {
        id: 'action:toggle-density',
        label: settings.density === 'compact' ? 'Use Comfortable Density' : 'Use Compact Density',
        subtitle: `Current density: ${settings.density}`,
        group: 'Appearance',
        keywords: ['compact', 'comfortable', 'spacing'],
        keepOpen: true,
        icon: <Rows3 size={14} />,
        preview: (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-kumi-fg">
              <Rows3 size={14} className="text-kumi-ring" />
              <span>Workspace Density</span>
            </div>
            <div className="flex flex-col gap-1.5 rounded-kumi-sm border border-kumi-border bg-kumi-surface p-2">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className={`flex items-center gap-2 rounded-[4px] bg-kumi-surface-subtle px-2 ${
                    settings.density === 'compact' ? 'h-4' : 'h-6'
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-kumi-ring/70" />
                  <span className="h-1.5 flex-1 rounded-full bg-kumi-fg-muted/35" />
                </div>
              ))}
            </div>
          </div>
        ),
        onSelect: () => {
          updateSettings({
            density: settings.density === 'compact' ? 'comfortable' : 'compact'
          })
        }
      }
    ]

    return [...workspaceItems, ...referenceDocItems, ...appearanceItems]
  }, [
    activePreset,
    filesById,
    navigate,
    onPopoutFile,
    recordRecent,
    resolvedTheme,
    settings.customAccentColor,
    settings.density,
    settings.themePreset,
    updateSettings
  ])

  return (
    <div
      className="flex h-full w-full flex-col overflow-y-auto text-kumi-fg"
      style={{
        backgroundImage: settings.silkBackdrop ? 'var(--kumi-playground-backdrop)' : undefined,
        backgroundColor: 'var(--kumi-bg)'
      }}
    >
      {/* Top Workspace Strip */}
      <header className="sticky top-0 z-10 flex h-13 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border/70 bg-kumi-surface/80 px-4 backdrop-blur-md sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md bg-kumi-accent text-xs font-bold tracking-tight text-kumi-accent-fg shadow-xs"
          >
            B
          </span>
          <span className="truncate text-sm font-semibold tracking-tight text-kumi-fg">Beacon</span>
          <span className="hidden h-3.5 w-px bg-kumi-border sm:inline-block" aria-hidden="true" />
          <span className="hidden text-xs font-medium text-kumi-fg-muted sm:inline">Task View</span>
          {gChordArmed ? (
            <span
              role="status"
              className="inline-flex items-center gap-1 rounded-full border border-kumi-ring/50 bg-kumi-ring/12 px-2 py-0.5 font-mono text-[10.5px] font-medium text-kumi-ring"
            >
              <span>G →</span>
              <span className="hidden sm:inline">C · W · F · A · T · D</span>
            </span>
          ) : null}
        </div>

        <div className="flex flex-shrink-0 items-center gap-1.5 sm:gap-2">
          {popoutTabCount > 0 ? (
            <button
              type="button"
              onClick={onOpenPopoutWindow}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-kumi-ring/45 bg-kumi-ring/10 px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
            >
              <PictureInPicture2 size={12.5} className="text-kumi-ring" aria-hidden="true" />
              <span className="hidden md:inline">Open Windows</span>
              <span className="font-mono text-[11px]">({popoutTabCount})</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Quick search (Cmd+K)"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface/90 px-2.5 text-xs font-medium text-kumi-fg-muted transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50 sm:px-3"
          >
            <Search size={12.5} aria-hidden="true" />
            <span className="hidden sm:inline">Search…</span>
            <kbd className="hidden rounded bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted sm:inline">
              ⌘K
            </kbd>
          </button>

          <Link
            to="/settings"
            aria-label={`Color theme: ${activePreset.name}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface/90 px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50 sm:px-3"
          >
            <span
              className="h-2.5 w-2.5 flex-shrink-0 rounded-full border border-kumi-border-strong"
              style={{
                backgroundColor:
                  settings.customAccentColor ??
                  activePreset.swatches[activePreset.swatches.length - 1]
              }}
            />
            <span className="hidden md:inline">{activePreset.name}</span>
            <Palette size={12} className="text-kumi-fg-muted" />
          </Link>

          <AccountStatusButton size="md" rounded="full" />

          <button
            type="button"
            onClick={() =>
              updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })
            }
            aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-kumi-border bg-kumi-surface/90 text-kumi-fg-muted transition-colors hover:border-kumi-ring/50 hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
          >
            {resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      {/* Window Overview Grid */}
      <main className="mx-auto my-auto flex w-full max-w-[1200px] flex-col px-5 py-5 sm:px-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-kumi-fg sm:text-[22px]">
              Beacon Workspaces
            </h1>
            <p className="mt-0.5 text-xs text-kumi-fg-muted">
              Engineering, billing pipelines, team knowledge, and AI collaboration for Cycle 18.
            </p>
          </div>
          <span className="hidden items-center gap-1.5 font-mono text-[11px] text-kumi-fg-muted lg:inline-flex">
            <span>Press</span>
            <kbd className="rounded border border-kumi-border bg-kumi-surface px-1.5 py-0.5 text-[10px] text-kumi-fg">
              G
            </kbd>
            <span>+ key to jump</span>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {WORKSPACE_APPS.map((app) => {
            const details = BEACON_APP_DETAILS[app.id]
            return (
              <div key={app.id} className="h-full">
                <Content
                  surface="default"
                  shadow="md"
                  radius="lg"
                  padding="none"
                  scrollable={false}
                  className="group h-full overflow-hidden border border-kumi-border/90 transition-all duration-200 hover:-translate-y-0.5 hover:border-kumi-ring/55"
                >
                  <Link
                    to={app.to}
                    className="flex h-full w-full flex-col text-start no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kumi-ring/60"
                  >
                    {/* Miniature Window Titlebar */}
                    <div className="flex items-center justify-between gap-2 border-b border-kumi-border/80 bg-kumi-surface-subtle/75 px-3 py-1.5">
                      <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold tracking-tight text-kumi-fg">
                        <span className="flex-shrink-0">{renderAppIcon(app.id)}</span>
                        <span className="truncate">{app.name}</span>
                      </span>
                      <span className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-kumi-fg-muted transition-colors group-hover:bg-kumi-accent group-hover:text-kumi-accent-fg">
                        <ArrowUpRight size={12} />
                      </span>
                    </div>

                    {/* Recessed Live Miniature App Preview */}
                    <div className="h-32 w-full flex-shrink-0 bg-kumi-bg/85 p-2.5">
                      {renderMiniPreview(app.id)}
                    </div>

                    {/* Cohesive Beacon Description */}
                    <div className="border-t border-kumi-border/60 bg-kumi-surface px-3 py-2">
                      <p className="line-clamp-2 text-[11.5px] leading-relaxed text-kumi-fg-muted">
                        {details.description}
                      </p>
                    </div>

                    {/* Compact Window Status Footer */}
                    <div className="mt-auto flex items-center justify-between gap-2 border-t border-kumi-border/60 bg-kumi-surface px-3 py-1.5">
                      <span
                        aria-label={`Keyboard shortcut ${details.shortcut.join(' then ')}`}
                        className="inline-flex items-center gap-1"
                      >
                        {details.shortcut.map((keyLabel) => (
                          <kbd
                            key={keyLabel}
                            className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded border border-kumi-border bg-kumi-surface-subtle px-1 font-mono text-[9.5px] font-medium text-kumi-fg-muted"
                          >
                            {keyLabel}
                          </kbd>
                        ))}
                      </span>
                      <span className="truncate rounded-full border border-kumi-border/80 bg-kumi-surface-subtle/70 px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg-muted">
                        {app.badge}
                      </span>
                    </div>
                  </Link>
                </Content>
              </div>
            )
          })}
        </div>
      </main>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={commandItems}
        recentIds={recentCommandIds}
        labels={{ searchPlaceholder: 'Jump to Beacon app, open document, or switch theme…' }}
      />
    </div>
  )
}
