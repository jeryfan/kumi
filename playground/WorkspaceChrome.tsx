// Shared lightweight TanStack Router navigation primitives for returning to Win+Tab Task View and toggling polarity (playground-only).
import { Link } from '@tanstack/react-router'
import { LayoutGrid, Moon, Palette, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { useStudioSettings } from './studioSettings.js'

export function TaskViewBackButton({
  compact = false,
  label = 'Task View'
}: {
  readonly compact?: boolean
  readonly label?: string
}): ReactNode {
  return (
    <Link
      to="/"
      title="Return to Task View (switch workspace)"
      aria-label="Return to Task View"
      className={
        compact
          ? 'inline-flex h-7 w-7 items-center justify-center rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg-muted transition-colors hover:border-kumi-ring/45 hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50'
          : 'inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg-muted transition-colors hover:border-kumi-ring/45 hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50'
      }
    >
      <LayoutGrid size={13} className="text-kumi-ring" />
      {compact ? null : <span>{label}</span>}
    </Link>
  )
}

export function QuickThemeControls({
  showAppearanceLink = true,
  vertical = false
}: {
  readonly showAppearanceLink?: boolean
  readonly vertical?: boolean
}): ReactNode {
  const { resolvedTheme, updateSettings } = useStudioSettings()

  return (
    <div className={vertical ? 'flex flex-col items-center gap-1' : 'flex items-center gap-1'}>
      <button
        type="button"
        onClick={() => updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })}
        title={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
      >
        {resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
      </button>
      {showAppearanceLink ? (
        <Link
          to="/settings"
          title="Appearance & Themes"
          aria-label="Appearance & Themes"
          className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50"
        >
          <Palette size={14} />
        </Link>
      ) : null}
    </div>
  )
}
