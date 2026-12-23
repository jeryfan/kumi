// Route #/settings: System Settings — macOS-style Appearance & Theme Studio syncing globally across all workspaces (playground-only).
import { getThemePreset } from '@jeryfan/kumi/themes'
import { LayoutGrid, Palette, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import type { PlaygroundRouteId } from '../router.js'
import { useStudioSettings } from '../studioSettings.js'
import { ThemeStudioPage } from '../ThemeStudioPage.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'

export interface AppearanceAppProps {
  readonly onNavigate: (route: PlaygroundRouteId) => void
}

export function AppearanceApp({ onNavigate }: AppearanceAppProps): ReactNode {
  const { settings, resetSettings } = useStudioSettings()
  const activePreset = getThemePreset(settings.themePreset)

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg">
      {/* macOS-style Settings Header */}
      <header className="flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <TaskViewBackButton onNavigate={onNavigate} compact />
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <Palette size={15} className="flex-shrink-0 text-kumi-ring" />
          <span className="truncate text-xs font-semibold text-kumi-fg">Appearance</span>
          <span className="hidden rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg-muted sm:inline">
            {settings.customAccentColor
              ? `${activePreset.name} · ${settings.customAccentColor}`
              : activePreset.name}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('task-view')}
            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring/45 hover:bg-kumi-surface-hover"
          >
            <LayoutGrid size={12} className="text-kumi-ring" />
            <span className="hidden sm:inline">Preview in Task View</span>
          </button>

          <button
            type="button"
            onClick={resetSettings}
            title="Reset all appearance preferences to defaults"
            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:text-kumi-fg"
          >
            <RotateCcw size={12} />
            <span className="hidden sm:inline">Reset</span>
          </button>

          <QuickThemeControls onNavigate={onNavigate} showAppearanceLink={false} />
        </div>
      </header>

      {/* Main Theme Studio Content */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <ThemeStudioPage />
      </div>
    </div>
  )
}
