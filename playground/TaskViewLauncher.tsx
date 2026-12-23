// Root route (#/): Win+Tab-style Desktop Task View displaying live-themed miniature window cards for each independent product workspace (playground-only).
import { Content } from '@jeryfan/kumi/content'
import { getThemePreset, KUMI_THEME_PRESET_IDS } from '@jeryfan/kumi/themes'
import {
  ArrowUpRight,
  Code2,
  FolderKanban,
  Globe,
  MessageSquare,
  Moon,
  Palette,
  SlidersHorizontal,
  Sun
} from 'lucide-react'
import type { ReactNode } from 'react'
import { WORKSPACE_APPS, type PlaygroundRouteId, type WorkspaceAppRouteId } from './router.js'
import { useStudioSettings } from './studioSettings.js'

export interface TaskViewLauncherProps {
  readonly fileCount: number
  readonly popoutTabCount: number
  readonly onNavigate: (route: PlaygroundRouteId) => void
}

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
    case 'settings':
      return <AppearanceMiniPreview />
  }
}

export function TaskViewLauncher({
  fileCount,
  popoutTabCount,
  onNavigate
}: TaskViewLauncherProps): ReactNode {
  const { settings, resolvedTheme, updateSettings } = useStudioSettings()
  const activePreset = getThemePreset(settings.themePreset)

  const getDynamicBadge = (id: WorkspaceAppRouteId, fallback: string): string => {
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
  }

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
            onClick={() => onNavigate('settings')}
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
          </button>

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
      <main className="mx-auto flex w-full max-w-[1160px] flex-1 flex-col justify-center px-6 py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-kumi-fg">Workspaces</h1>
            <p className="mt-1 text-xs text-kumi-fg-muted">
              Five independent desktop & web products built with Kumi. Choose a window to focus.
            </p>
          </div>
          <div className="text-[11px] font-medium text-kumi-fg-muted">
            {WORKSPACE_APPS.length} active windows
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-6">
          {WORKSPACE_APPS.map((app, index) => {
            const colSpan = index < 3 ? 'lg:col-span-2' : 'lg:col-span-3'
            return (
              <div key={app.id} className={colSpan}>
                <Content
                  surface="default"
                  shadow="md"
                  radius="lg"
                  padding="none"
                  scrollable={false}
                  className="group h-full overflow-hidden border border-kumi-border/90 transition-all duration-200 hover:-translate-y-1 hover:border-kumi-ring/55"
                >
                  <button
                    type="button"
                    onClick={() => onNavigate(app.id)}
                    className="flex h-full w-full flex-col text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kumi-ring/60"
                  >
                    {/* Miniature Window Titlebar */}
                    <div className="flex items-center justify-between gap-2 border-b border-kumi-border/80 bg-kumi-surface-subtle/75 px-3.5 py-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <WindowDots />
                        <span className="ms-1 flex items-center gap-1.5 truncate text-xs font-semibold text-kumi-fg">
                          {renderAppIcon(app.id)}
                          <span className="truncate">{app.name}</span>
                        </span>
                      </div>
                      <span className="flex-shrink-0 rounded-full border border-kumi-border bg-kumi-surface px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg-muted">
                        {getDynamicBadge(app.id, app.badge)}
                      </span>
                    </div>

                    {/* Live Miniature App Preview */}
                    <div
                      className={`w-full bg-kumi-surface-subtle/45 p-3.5 ${
                        index < 3 ? 'h-44' : 'h-48'
                      }`}
                    >
                      {renderMiniPreview(app.id)}
                    </div>

                    {/* Footer Description */}
                    <div className="flex items-center justify-between gap-3 border-t border-kumi-border/70 bg-kumi-surface px-4 py-3">
                      <p className="line-clamp-2 text-[11.5px] leading-relaxed text-kumi-fg-muted">
                        {app.tagline}
                      </p>
                      <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border border-kumi-border bg-kumi-surface-subtle text-kumi-fg-muted transition-all group-hover:border-kumi-ring/50 group-hover:bg-kumi-ring group-hover:text-kumi-accent-fg">
                        <ArrowUpRight size={14} />
                      </span>
                    </div>
                  </button>
                </Content>
              </div>
            )
          })}
        </div>
      </main>
    </div>
  )
}
