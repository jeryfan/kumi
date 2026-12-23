// Root route (#/): Win+Tab-style Desktop Task View displaying live-themed miniature window cards for each independent product workspace (playground-only).
import { CommandPalette, type CommandItem } from '@jeryfan/kumi/command-palette'
import { Content } from '@jeryfan/kumi/content'
import { getThemePreset, KUMI_THEME_PRESET_IDS } from '@jeryfan/kumi/themes'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowUpRight,
  Check,
  Code2,
  FolderKanban,
  Globe,
  MessageSquare,
  Moon,
  Palette,
  Rows3,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Table2,
  Workflow
} from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useStudioSettings } from './studioSettings.js'
import { WORKSPACE_APPS, type WorkspaceAppRouteId } from './workspaceApps.js'
import { usePlaygroundWorkspace } from './workspaceContext.js'

function WindowDots(): ReactNode {
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      <span className="h-2 w-2 rounded-full bg-kumi-border-strong/75" />
      <span className="h-2 w-2 rounded-full bg-kumi-border-strong/55" />
      <span className="h-2 w-2 rounded-full bg-kumi-border-strong/40" />
    </span>
  )
}

function IdeMiniPreview(): ReactNode {
  return (
    <div className="flex h-full w-full overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Activity rail */}
      <div className="flex w-5 flex-col items-center gap-1.5 border-e border-kumi-border bg-kumi-surface-subtle py-2">
        <span className="h-2 w-2 rounded-[2px] bg-kumi-ring" />
        <span className="h-2 w-2 rounded-[2px] bg-kumi-border-strong/70" />
        <span className="h-2 w-2 rounded-[2px] bg-kumi-border-strong/50" />
      </div>
      {/* File explorer */}
      <div className="flex w-20 flex-col gap-1 border-e border-kumi-border bg-kumi-surface-subtle/60 p-2">
        <span className="h-1.5 w-10 rounded-full bg-kumi-fg-muted/35" />
        <span className="mt-1 h-2 w-full rounded-[3px] bg-kumi-ring/18" />
        <span className="h-1.5 w-12 rounded-full bg-kumi-fg-muted/25" />
        <span className="h-1.5 w-14 rounded-full bg-kumi-fg-muted/20" />
        <span className="h-1.5 w-9 rounded-full bg-kumi-fg-muted/20" />
        <span className="mt-1.5 h-1.5 w-11 rounded-full bg-kumi-fg-muted/30" />
        <span className="h-1.5 w-13 rounded-full bg-kumi-fg-muted/20" />
      </div>
      {/* Split code + diagram */}
      <div className="grid min-w-0 flex-1 grid-cols-2 divide-x divide-kumi-border">
        <div className="flex flex-col gap-1.5 p-2.5">
          <div className="flex items-center gap-1 border-b border-kumi-border pb-1">
            <span className="h-1.5 w-10 rounded-full bg-kumi-ring/75" />
            <span className="h-1.5 w-6 rounded-full bg-kumi-fg-muted/25" />
          </div>
          <span className="h-1.5 w-4/5 rounded-full bg-kumi-ring/45" />
          <span className="ms-2 h-1.5 w-3/4 rounded-full bg-kumi-fg-muted/30" />
          <span className="ms-2 h-1.5 w-2/3 rounded-full bg-kumi-fg-muted/22" />
          <span className="ms-4 h-1.5 w-1/2 rounded-full bg-kumi-info/45" />
          <span className="h-1.5 w-3/5 rounded-full bg-kumi-fg-muted/25" />
        </div>
        <div className="flex flex-col items-center justify-center gap-1.5 bg-kumi-surface-subtle/35 p-2.5">
          <div className="h-4 w-14 rounded-[4px] border border-kumi-ring/45 bg-kumi-ring/12" />
          <div className="h-2.5 w-px bg-kumi-border-strong" />
          <div className="flex items-center gap-1.5">
            <div className="h-4 w-9 rounded-[4px] border border-kumi-border-strong bg-kumi-surface" />
            <div className="h-4 w-9 rounded-[4px] border border-kumi-border-strong bg-kumi-surface" />
          </div>
        </div>
      </div>
    </div>
  )
}

function DealRoomMiniPreview(): ReactNode {
  return (
    <div className="flex h-full w-full overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Document list */}
      <div className="flex w-20 flex-col gap-1.5 border-e border-kumi-border bg-kumi-surface-subtle/70 p-2">
        <span className="h-1.5 w-11 rounded-full bg-kumi-fg-muted/40" />
        <div className="flex items-center gap-1 rounded-[3px] bg-kumi-ring/15 px-1 py-1">
          <span className="h-2 w-2 rounded-[2px] bg-kumi-warning/80" />
          <span className="h-1.5 w-10 rounded-full bg-kumi-fg/55" />
        </div>
        <div className="flex items-center gap-1 px-1">
          <span className="h-2 w-2 rounded-[2px] bg-kumi-success/75" />
          <span className="h-1.5 w-11 rounded-full bg-kumi-fg-muted/35" />
        </div>
        <div className="flex items-center gap-1 px-1">
          <span className="h-2 w-2 rounded-[2px] bg-kumi-danger/70" />
          <span className="h-1.5 w-9 rounded-full bg-kumi-fg-muted/30" />
        </div>
        <div className="flex items-center gap-1 px-1">
          <span className="h-2 w-2 rounded-[2px] bg-kumi-info/70" />
          <span className="h-1.5 w-10 rounded-full bg-kumi-fg-muted/25" />
        </div>
      </div>
      {/* Side-by-side slide + spreadsheet */}
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 bg-kumi-surface-subtle/40 p-2.5">
        {/* Slide deck preview */}
        <div className="flex flex-col justify-between rounded-[5px] border border-kumi-border bg-kumi-surface p-2 shadow-2xs">
          <span className="h-1.5 w-8 rounded-full bg-kumi-warning/75" />
          <div className="space-y-1">
            <span className="block h-2 w-4/5 rounded-full bg-kumi-fg/65" />
            <span className="block h-1.5 w-3/5 rounded-full bg-kumi-fg-muted/35" />
          </div>
          <div className="grid grid-cols-2 gap-1">
            <span className="h-5 rounded-[3px] bg-kumi-ring/15" />
            <span className="h-5 rounded-[3px] bg-kumi-surface-subtle" />
          </div>
        </div>
        {/* Financial grid preview */}
        <div className="flex flex-col gap-1 rounded-[5px] border border-kumi-border bg-kumi-surface p-2 shadow-2xs">
          <div className="grid grid-cols-3 gap-1 border-b border-kumi-border pb-1">
            <span className="h-1.5 rounded-full bg-kumi-success/60" />
            <span className="h-1.5 rounded-full bg-kumi-fg-muted/35" />
            <span className="h-1.5 rounded-full bg-kumi-fg-muted/35" />
          </div>
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="grid grid-cols-3 gap-1">
              <span className="h-1.5 rounded-full bg-kumi-fg-muted/25" />
              <span className="h-1.5 rounded-full bg-kumi-fg-muted/20" />
              <span className="h-1.5 rounded-full bg-kumi-ring/35" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function DocsMiniPreview(): ReactNode {
  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Top browser-like multi-tab strip */}
      <div className="flex items-center gap-1 border-b border-kumi-border bg-kumi-surface-subtle px-2 py-1.5">
        <span className="h-3.5 w-3.5 rounded-[4px] bg-kumi-ring/25" />
        <span className="flex h-3.5 items-center gap-1 rounded-[4px] border border-kumi-border bg-kumi-surface px-1.5 shadow-2xs">
          <span className="h-1.5 w-8 rounded-full bg-kumi-ring" />
        </span>
        <span className="h-3 w-11 rounded-[4px] bg-kumi-fg-muted/15" />
        <span className="h-3 w-10 rounded-[4px] bg-kumi-fg-muted/12" />
        <span className="ms-auto h-2.5 w-2.5 rounded-full bg-kumi-fg-muted/25" />
      </div>
      {/* Full-page OKR hub with floating cards */}
      <div className="flex flex-1 flex-col gap-2 bg-kumi-surface-subtle/35 p-2.5">
        <div className="flex items-center justify-between">
          <span className="h-2 w-24 rounded-full bg-kumi-fg/60" />
          <span className="h-3 w-12 rounded-full bg-kumi-ring/18" />
        </div>
        <div className="grid flex-1 grid-cols-3 gap-1.5">
          {[0, 1, 2].map((card) => (
            <div
              key={card}
              className="flex flex-col justify-between rounded-[5px] border border-kumi-border bg-kumi-surface p-2 shadow-xs"
            >
              <span
                className={`h-1.5 w-6 rounded-full ${
                  card === 0
                    ? 'bg-kumi-ring'
                    : card === 1
                      ? 'bg-kumi-success/70'
                      : 'bg-kumi-info/70'
                }`}
              />
              <div className="space-y-1">
                <span className="block h-1.5 w-full rounded-full bg-kumi-fg-muted/30" />
                <span className="block h-1.5 w-2/3 rounded-full bg-kumi-fg-muted/20" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function TeamChatMiniPreview(): ReactNode {
  return (
    <div className="relative flex h-full w-full overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Icon rail */}
      <div className="flex w-6 flex-col items-center gap-2 border-e border-kumi-border bg-kumi-surface-subtle py-2">
        <span className="h-2.5 w-2.5 rounded-[3px] bg-kumi-ring" />
        <span className="h-2.5 w-2.5 rounded-[3px] bg-kumi-fg-muted/30" />
        <span className="h-2.5 w-2.5 rounded-[3px] bg-kumi-fg-muted/20" />
      </div>
      {/* Channel list */}
      <div className="flex w-28 flex-col gap-1.5 border-e border-kumi-border bg-kumi-surface-subtle/50 p-2">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className={`flex items-center gap-1.5 rounded-[4px] px-1.5 py-1 ${
              idx === 0 ? 'bg-kumi-ring/14' : ''
            }`}
          >
            <span className="h-3.5 w-3.5 flex-shrink-0 rounded-full bg-kumi-fg-muted/30" />
            <div className="min-w-0 flex-1 space-y-1">
              <span className="block h-1.5 w-12 rounded-full bg-kumi-fg/50" />
              <span className="block h-1 w-16 rounded-full bg-kumi-fg-muted/25" />
            </div>
          </div>
        ))}
      </div>
      {/* Chat thread */}
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-2.5">
        <div className="flex items-start gap-1.5">
          <span className="h-3.5 w-3.5 rounded-full bg-kumi-info/55" />
          <div className="space-y-1 rounded-[5px] bg-kumi-surface-subtle px-2 py-1.5">
            <span className="block h-1.5 w-24 rounded-full bg-kumi-fg-muted/40" />
            <span className="block h-1.5 w-16 rounded-full bg-kumi-fg-muted/25" />
          </div>
        </div>
        <div className="flex items-center gap-1.5 self-start rounded-[5px] border border-kumi-border bg-kumi-surface px-2 py-1.5 shadow-2xs">
          <span className="h-3 w-3 rounded-[2px] bg-kumi-warning/80" />
          <span className="h-1.5 w-20 rounded-full bg-kumi-fg/55" />
        </div>
      </div>
      {/* Floating multi-tab sub-window overlay */}
      <div className="absolute end-2.5 bottom-2 flex h-[74%] w-[44%] flex-col overflow-hidden rounded-[6px] border border-kumi-ring/45 bg-kumi-surface shadow-kumi-md">
        <div className="flex items-center gap-1 border-b border-kumi-border bg-kumi-surface-subtle px-1.5 py-1">
          <span className="h-2.5 w-10 rounded-[3px] bg-kumi-surface shadow-2xs" />
          <span className="h-2.5 w-8 rounded-[3px] bg-kumi-fg-muted/15" />
          <span className="ms-auto h-1.5 w-1.5 rounded-full bg-kumi-fg-muted/45" />
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-2">
          <span className="h-2 w-3/4 rounded-full bg-kumi-ring/65" />
          <span className="h-1.5 w-full rounded-full bg-kumi-fg-muted/25" />
          <span className="h-1.5 w-5/6 rounded-full bg-kumi-fg-muted/20" />
          <div className="mt-auto grid grid-cols-2 gap-1">
            <span className="h-5 rounded-[3px] bg-kumi-surface-subtle" />
            <span className="h-5 rounded-[3px] bg-kumi-ring/15" />
          </div>
        </div>
      </div>
    </div>
  )
}

function AppearanceMiniPreview(): ReactNode {
  const { resolvedTheme } = useStudioSettings()
  const previewPresets = KUMI_THEME_PRESET_IDS.slice(0, 4).map((id) => getThemePreset(id))

  return (
    <div className="flex h-full w-full overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Settings sidebar */}
      <div className="flex w-24 flex-col gap-1.5 border-e border-kumi-border bg-kumi-surface-subtle/65 p-2">
        <div className="flex items-center gap-1.5 rounded-[4px] bg-kumi-ring/15 px-1.5 py-1">
          <span className="h-2 w-2 rounded-full bg-kumi-ring" />
          <span className="h-1.5 w-10 rounded-full bg-kumi-fg/60" />
        </div>
        <div className="flex items-center gap-1.5 px-1.5 py-0.5">
          <span className="h-2 w-2 rounded-full bg-kumi-fg-muted/35" />
          <span className="h-1.5 w-11 rounded-full bg-kumi-fg-muted/30" />
        </div>
        <div className="flex items-center gap-1.5 px-1.5 py-0.5">
          <span className="h-2 w-2 rounded-full bg-kumi-fg-muted/30" />
          <span className="h-1.5 w-9 rounded-full bg-kumi-fg-muted/25" />
        </div>
      </div>
      {/* Palette tiles + custom accent bar */}
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-2.5">
        <div className="grid grid-cols-4 gap-1.5">
          {previewPresets.map((preset) => (
            <div
              key={preset.id}
              className="flex h-11 flex-col justify-between rounded-[5px] border border-kumi-border p-1.5"
              style={{ backgroundImage: preset.backdrop[resolvedTheme] }}
            >
              <div className="flex items-center gap-0.5">
                {preset.swatches.slice(0, 3).map((hex) => (
                  <span
                    key={hex}
                    className="h-1.5 w-1.5 rounded-full border border-black/10"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <span className="h-3 w-full rounded-[3px] border border-black/10 bg-white/85 dark:bg-black/35" />
            </div>
          ))}
        </div>
        <div className="mt-auto flex items-center justify-between rounded-[5px] border border-kumi-border bg-kumi-surface-subtle/60 px-2 py-1.5">
          <div className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-kumi-ring" />
            <span className="h-1.5 w-16 rounded-full bg-kumi-fg/50" />
          </div>
          <span className="inline-flex h-3 w-6 items-center justify-end rounded-full bg-kumi-ring px-0.5">
            <span className="h-2 w-2 rounded-full bg-white" />
          </span>
        </div>
      </div>
    </div>
  )
}

function FlowCanvasMiniPreview(): ReactNode {
  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface-subtle/60">
      {/* Subtle dot grid hint + connected Coze workflow nodes */}
      <svg
        viewBox="0 0 260 130"
        className="h-full w-full"
        aria-hidden="true"
        preserveAspectRatio="xMidYMid meet"
      >
        <path
          d="M 66 64 C 84 64, 84 40, 102 40"
          fill="none"
          stroke="var(--kumi-ring)"
          strokeWidth="1.6"
          strokeOpacity="0.7"
        />
        <path
          d="M 66 64 C 84 64, 84 88, 102 88"
          fill="none"
          stroke="var(--kumi-fg-muted)"
          strokeWidth="1.4"
          strokeOpacity="0.45"
        />
        <path
          d="M 164 40 C 180 40, 180 64, 196 64"
          fill="none"
          stroke="var(--kumi-ring)"
          strokeWidth="1.6"
          strokeOpacity="0.7"
        />
        <path
          d="M 164 88 C 180 88, 180 64, 196 64"
          fill="none"
          stroke="var(--kumi-fg-muted)"
          strokeWidth="1.4"
          strokeOpacity="0.45"
        />
        {/* Entry node */}
        <rect
          x="14"
          y="46"
          width="52"
          height="36"
          rx="6"
          fill="var(--kumi-surface)"
          stroke="var(--kumi-border-strong)"
          strokeWidth="1"
        />
        <rect
          x="21"
          y="54"
          width="10"
          height="10"
          rx="3"
          fill="var(--kumi-ring)"
          fillOpacity="0.25"
        />
        <rect x="35" y="56" width="22" height="4" rx="2" fill="var(--kumi-fg)" fillOpacity="0.55" />
        <rect
          x="21"
          y="70"
          width="34"
          height="3.5"
          rx="1.75"
          fill="var(--kumi-fg-muted)"
          fillOpacity="0.3"
        />
        {/* LLM branch node (selected highlight) */}
        <rect
          x="102"
          y="22"
          width="62"
          height="36"
          rx="6"
          fill="var(--kumi-surface)"
          stroke="var(--kumi-ring)"
          strokeWidth="1.35"
        />
        <rect
          x="109"
          y="30"
          width="10"
          height="10"
          rx="3"
          fill="var(--kumi-info)"
          fillOpacity="0.28"
        />
        <rect
          x="123"
          y="32"
          width="30"
          height="4"
          rx="2"
          fill="var(--kumi-fg)"
          fillOpacity="0.62"
        />
        <rect
          x="109"
          y="46"
          width="44"
          height="3.5"
          rx="1.75"
          fill="var(--kumi-fg-muted)"
          fillOpacity="0.32"
        />
        {/* Tool branch node */}
        <rect
          x="102"
          y="70"
          width="62"
          height="36"
          rx="6"
          fill="var(--kumi-surface)"
          stroke="var(--kumi-border-strong)"
          strokeWidth="1"
        />
        <rect
          x="109"
          y="78"
          width="10"
          height="10"
          rx="3"
          fill="var(--kumi-warning)"
          fillOpacity="0.28"
        />
        <rect x="123" y="80" width="28" height="4" rx="2" fill="var(--kumi-fg)" fillOpacity="0.5" />
        <rect
          x="109"
          y="94"
          width="38"
          height="3.5"
          rx="1.75"
          fill="var(--kumi-fg-muted)"
          fillOpacity="0.25"
        />
        {/* Output node */}
        <rect
          x="196"
          y="46"
          width="50"
          height="36"
          rx="6"
          fill="var(--kumi-surface)"
          stroke="var(--kumi-success)"
          strokeOpacity="0.55"
          strokeWidth="1"
        />
        <rect
          x="203"
          y="54"
          width="10"
          height="10"
          rx="3"
          fill="var(--kumi-success)"
          fillOpacity="0.25"
        />
        <rect
          x="217"
          y="56"
          width="20"
          height="4"
          rx="2"
          fill="var(--kumi-fg)"
          fillOpacity="0.55"
        />
        <rect
          x="203"
          y="70"
          width="32"
          height="3.5"
          rx="1.75"
          fill="var(--kumi-fg-muted)"
          fillOpacity="0.3"
        />
      </svg>
      {/* Floating frosted dock preview */}
      <div className="absolute bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface/95 px-2 py-0.5 shadow-2xs">
        <span className="h-2 w-2 rounded-full bg-kumi-fg-muted/45" />
        <span className="h-2.5 w-6 rounded-full bg-kumi-ring/85" />
        <span className="h-2 w-2 rounded-full bg-kumi-fg-muted/35" />
        <span className="h-2 w-4 rounded-full bg-kumi-fg-muted/25" />
      </div>
    </div>
  )
}

function AgentStudioMiniPreview(): ReactNode {
  return (
    <div className="grid h-full w-full grid-cols-12 overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Left Agent Thread */}
      <div className="col-span-7 flex flex-col gap-1.5 border-e border-kumi-border p-2">
        <div className="ms-auto h-3.5 w-3/4 rounded-[5px] bg-kumi-surface-subtle px-1.5 py-1">
          <span className="block h-1.5 w-4/5 rounded-full bg-kumi-fg/45" />
        </div>
        <div className="flex items-center gap-1 rounded-[4px] border border-kumi-border bg-kumi-surface-subtle/60 px-1.5 py-1">
          <span className="h-2 w-2 rounded-full bg-kumi-ring/80" />
          <span className="h-1.5 w-14 rounded-full bg-kumi-fg-muted/45" />
        </div>
        <div className="flex items-center gap-1 rounded-[4px] border border-kumi-border bg-kumi-surface px-1.5 py-1">
          <span className="h-2 w-2 rounded-full bg-kumi-success/80" />
          <span className="h-1.5 w-16 rounded-full bg-kumi-fg/50" />
        </div>
        <div className="space-y-1 px-0.5">
          <span className="block h-1.5 w-full rounded-full bg-kumi-fg-muted/32" />
          <span className="block h-1.5 w-4/5 rounded-full bg-kumi-fg-muted/24" />
        </div>
        {/* Composer bar */}
        <div className="mt-auto flex items-center justify-between rounded-[5px] border border-kumi-border-strong bg-kumi-surface px-1.5 py-1">
          <span className="h-1.5 w-14 rounded-full bg-kumi-fg-muted/30" />
          <span className="h-3 w-3 rounded-[3px] bg-kumi-accent" />
        </div>
      </div>
      {/* Right Artifact Viewer */}
      <div className="col-span-5 flex flex-col bg-kumi-surface-subtle/45 p-2">
        <div className="mb-1.5 flex items-center justify-between border-b border-kumi-border pb-1">
          <span className="h-1.5 w-12 rounded-full bg-kumi-fg/55" />
          <span className="h-2.5 w-6 rounded-full bg-kumi-ring/18" />
        </div>
        <div className="space-y-1.5">
          <span className="block h-2 w-4/5 rounded-full bg-kumi-fg/45" />
          <span className="block h-1.5 w-full rounded-full bg-kumi-fg-muted/28" />
          <span className="block h-1.5 w-5/6 rounded-full bg-kumi-fg-muted/22" />
          <div className="rounded-[4px] border border-kumi-border bg-kumi-surface p-1.5">
            <span className="block h-1.5 w-3/4 rounded-full bg-kumi-ring/55" />
            <span className="mt-1 block h-1.5 w-1/2 rounded-full bg-kumi-fg-muted/30" />
          </div>
        </div>
      </div>
    </div>
  )
}

function DataGridMiniPreview(): ReactNode {
  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-[6px] border border-kumi-border bg-kumi-surface">
      {/* Toolbar strip */}
      <div className="flex items-center justify-between gap-1.5 border-b border-kumi-border bg-kumi-surface-subtle/75 px-2 py-1.5">
        <div className="flex items-center gap-1">
          <span className="h-2.5 w-8 rounded-[3px] bg-kumi-surface shadow-2xs" />
          <span className="h-2.5 w-6 rounded-[3px] bg-kumi-fg-muted/15" />
          <span className="h-2.5 w-6 rounded-[3px] bg-kumi-fg-muted/15" />
        </div>
        <span className="h-2.5 w-14 rounded-[3px] border border-kumi-border bg-kumi-surface" />
      </div>
      {/* Column header row */}
      <div className="grid grid-cols-12 items-center gap-1 border-b border-kumi-border bg-kumi-surface-subtle/45 px-2 py-1">
        <span className="col-span-4 h-1.5 w-12 rounded-full bg-kumi-fg/55" />
        <span className="col-span-3 h-1.5 w-8 rounded-full bg-kumi-fg-muted/40" />
        <span className="col-span-2 ms-auto h-1.5 w-6 rounded-full bg-kumi-ring/70" />
        <span className="col-span-3 ms-auto h-1.5 w-9 rounded-full bg-kumi-fg-muted/35" />
      </div>
      {/* Virtualized rows */}
      <div className="flex flex-1 flex-col divide-y divide-kumi-border/55">
        {[
          { dot: 'bg-kumi-danger', pill: 'bg-kumi-danger/25', selected: true },
          { dot: 'bg-kumi-warning', pill: 'bg-kumi-warning/25', selected: false },
          { dot: 'bg-kumi-success', pill: 'bg-kumi-success/25', selected: false },
          { dot: 'bg-kumi-success', pill: 'bg-kumi-success/25', selected: false }
        ].map((row, idx) => (
          <div
            key={idx}
            className={`grid flex-1 grid-cols-12 items-center gap-1 px-2 ${
              row.selected ? 'bg-kumi-ring/10' : idx % 2 === 1 ? 'bg-kumi-surface-subtle/25' : ''
            }`}
          >
            <div className="col-span-4 flex items-center gap-1">
              <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${row.dot}`} />
              <span className="h-1.5 w-14 rounded-full bg-kumi-fg/50" />
            </div>
            <div className="col-span-3">
              <span className={`block h-2.5 w-10 rounded-full ${row.pill}`} />
            </div>
            <span className="col-span-2 ms-auto h-1.5 w-7 rounded-full bg-kumi-fg-muted/35" />
            <span className="col-span-3 ms-auto h-1.5 w-10 rounded-full bg-kumi-fg-muted/28" />
          </div>
        ))}
      </div>
    </div>
  )
}

function renderAppIcon(id: WorkspaceAppRouteId): ReactNode {
  switch (id) {
    case 'ide':
      return <Code2 size={14} className="text-kumi-ring" />
    case 'dealroom':
      return <FolderKanban size={14} className="text-kumi-warning" />
    case 'docs':
      return <Globe size={14} className="text-kumi-info" />
    case 'im':
      return <MessageSquare size={14} className="text-kumi-success" />
    case 'canvas':
      return <Workflow size={14} className="text-kumi-ring" />
    case 'agent':
      return <Sparkles size={14} className="text-kumi-ring" />
    case 'data':
      return <Table2 size={14} className="text-kumi-info" />
    case 'settings':
      return <SlidersHorizontal size={14} className="text-kumi-ring" />
  }
}

function renderMiniPreview(id: WorkspaceAppRouteId): ReactNode {
  switch (id) {
    case 'ide':
      return <IdeMiniPreview />
    case 'dealroom':
      return <DealRoomMiniPreview />
    case 'docs':
      return <DocsMiniPreview />
    case 'im':
      return <TeamChatMiniPreview />
    case 'canvas':
      return <FlowCanvasMiniPreview />
    case 'agent':
      return <AgentStudioMiniPreview />
    case 'data':
      return <DataGridMiniPreview />
    case 'settings':
      return <AppearanceMiniPreview />
  }
}

export function TaskViewLauncher(): ReactNode {
  const navigate = useNavigate()
  const { settings, resolvedTheme, updateSettings } = useStudioSettings()
  const { files, popoutTabCount } = usePlaygroundWorkspace()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [recentCommandIds, setRecentCommandIds] = useState<readonly string[]>(() => [
    'app:canvas',
    'app:data'
  ])
  const fileCount = files.length
  const activePreset = getThemePreset(settings.themePreset)

  const recordRecent = useCallback((id: string) => {
    setRecentCommandIds((prev) => [id, ...prev.filter((item) => item !== id)].slice(0, 4))
  }, [])

  const getDynamicBadge = useCallback(
    (id: WorkspaceAppRouteId, fallback: string): string => {
      if (id === 'dealroom') return `${fileCount} artifacts · Compare`
      if (id === 'im') {
        return popoutTabCount > 0 ? `Pop-out · ${popoutTabCount} tabs` : fallback
      }
      if (id === 'settings') {
        return settings.customAccentColor
          ? `${activePreset.name} · ${settings.customAccentColor}`
          : activePreset.name
      }
      return fallback
    },
    [fileCount, popoutTabCount, settings.customAccentColor, activePreset.name]
  )

  const commandItems = useMemo<readonly CommandItem[]>(() => {
    const workspaceItems: CommandItem[] = WORKSPACE_APPS.map((app) => ({
      id: `app:${app.id}`,
      label: app.name,
      subtitle: getDynamicBadge(app.id, app.badge),
      group: 'Workspaces',
      keywords: [app.id, app.badge],
      icon: renderAppIcon(app.id),
      preview: (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            {renderAppIcon(app.id)}
            <span className="text-xs font-semibold text-kumi-fg">{app.name}</span>
          </div>
          <div className="h-32 w-full overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-surface p-2">
            {renderMiniPreview(app.id)}
          </div>
          <span className="inline-flex w-fit rounded-full border border-kumi-border bg-kumi-surface px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg-muted">
            {getDynamicBadge(app.id, app.badge)}
          </span>
        </div>
      ),
      onSelect: () => {
        recordRecent(`app:${app.id}`)
        void navigate({ to: app.to })
      }
    }))

    const themePresetChildren: CommandItem[] = KUMI_THEME_PRESET_IDS.map((presetId) => {
      const preset = getThemePreset(presetId)
      const isCurrent = settings.themePreset === presetId && !settings.customAccentColor
      return {
        id: `theme:${presetId}`,
        label: preset.name,
        subtitle: preset.tagline,
        group: 'Tender Silk Presets',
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
                    className="h-3 w-3 rounded-full border border-kumi-border-strong/60"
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

    const appearanceItems: CommandItem[] = [
      {
        id: 'action:themes',
        label: 'Switch Theme Preset',
        subtitle: `Current: ${activePreset.name}`,
        group: 'Appearance',
        keywords: ['color', 'palette', 'silk', 'preset'],
        icon: <Palette size={14} className="text-kumi-ring" />,
        pageTitle: 'Theme Presets',
        pagePlaceholder: 'Filter Tender Silk presets…',
        children: themePresetChildren,
        preview: (
          <div className="flex flex-col gap-2.5">
            <span className="text-xs font-semibold text-kumi-fg">Tender Silk Palettes</span>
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
                          className="h-2 w-2 rounded-full border border-black/15"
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
                  resolvedTheme === 'light'
                    ? 'border-kumi-ring bg-[#fafaf9] text-[#111827]'
                    : 'border-kumi-border bg-[#f4f4f5] text-[#18181b] opacity-75'
                }`}
              >
                <Sun size={12} />
                <span className="text-[10.5px] font-medium">Light</span>
              </div>
              <div
                className={`flex h-16 flex-col justify-between rounded-kumi-sm border p-2 ${
                  resolvedTheme === 'dark'
                    ? 'border-kumi-ring bg-[#15171b] text-[#f4f4f5]'
                    : 'border-kumi-border bg-[#18181b] text-[#e4e4e7] opacity-75'
                }`}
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

    return [...workspaceItems, ...appearanceItems]
  }, [
    activePreset.name,
    getDynamicBadge,
    navigate,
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
        backgroundColor: 'var(--kumi-surface-subtle)'
      }}
    >
      {/* Minimal Desktop Top Strip */}
      <header className="sticky top-0 z-10 flex h-14 flex-shrink-0 items-center justify-between border-b border-kumi-border/60 bg-kumi-surface/75 px-6 backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md bg-kumi-ring text-xs font-bold tracking-tight text-kumi-accent-fg shadow-xs"
          >
            K
          </span>
          <span className="text-sm font-semibold tracking-tight text-kumi-fg">Kumi</span>
          <span className="h-3.5 w-px bg-kumi-border" aria-hidden="true" />
          <span className="text-xs font-medium text-kumi-fg-muted">Task View</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Quick search"
            className="inline-flex h-8 items-center gap-2 rounded-full border border-kumi-border bg-kumi-surface/90 px-3 text-xs font-medium text-kumi-fg-muted transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
          >
            <Search size={12.5} aria-hidden="true" />
            <span>Search…</span>
          </button>

          <Link
            to="/settings"
            className="inline-flex h-8 items-center gap-2 rounded-full border border-kumi-border bg-kumi-surface/90 px-3 text-xs font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
          >
            <span
              className="h-2.5 w-2.5 rounded-full border border-black/10"
              style={{
                backgroundColor:
                  settings.customAccentColor ??
                  activePreset.swatches[activePreset.swatches.length - 1]
              }}
            />
            <span>{activePreset.name}</span>
            <Palette size={12} className="text-kumi-fg-muted" />
          </Link>

          <button
            type="button"
            onClick={() =>
              updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })
            }
            aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-kumi-border bg-kumi-surface/90 text-kumi-fg-muted transition-colors hover:border-kumi-ring/50 hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
          >
            {resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      {/* Win+Tab Window Overview Grid */}
      <main className="mx-auto flex w-full max-w-[1360px] flex-1 flex-col justify-center px-6 py-8">
        <div className="mb-5">
          <h1 className="text-lg font-semibold tracking-tight text-kumi-fg">Workspaces</h1>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {WORKSPACE_APPS.map((app) => (
            <div key={app.id} className="h-full">
              <Content
                surface="default"
                shadow="md"
                radius="lg"
                padding="none"
                scrollable={false}
                className="group h-full overflow-hidden border border-kumi-border/90 transition-all duration-200 hover:-translate-y-1 hover:border-kumi-ring/55"
              >
                <Link
                  to={app.to}
                  className="flex h-full w-full flex-col text-start no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kumi-ring/60"
                >
                  {/* Miniature Window Titlebar (full untruncated title) */}
                  <div className="flex items-center justify-between gap-2 border-b border-kumi-border/80 bg-kumi-surface-subtle/75 px-3 py-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold tracking-tight text-kumi-fg">
                      <span className="flex-shrink-0">{renderAppIcon(app.id)}</span>
                      <span className="truncate">{app.name}</span>
                    </span>
                    <span className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-kumi-fg-muted transition-colors group-hover:bg-kumi-ring group-hover:text-kumi-accent-fg">
                      <ArrowUpRight size={12} />
                    </span>
                  </div>

                  {/* Live Miniature App Preview (uniform height across all 8 cards) */}
                  <div className="h-44 w-full flex-shrink-0 bg-kumi-surface-subtle/45 p-3">
                    {renderMiniPreview(app.id)}
                  </div>

                  {/* Compact Window Status Footer */}
                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-kumi-border/60 bg-kumi-surface px-3 py-1.5">
                    <WindowDots />
                    <span className="truncate rounded-full border border-kumi-border/80 bg-kumi-surface-subtle/60 px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg-muted">
                      {getDynamicBadge(app.id, app.badge)}
                    </span>
                  </div>
                </Link>
              </Content>
            </div>
          ))}
        </div>
      </main>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={commandItems}
        recentIds={recentCommandIds}
        labels={{ searchPlaceholder: 'Jump to workspace or change appearance…' }}
      />
    </div>
  )
}
