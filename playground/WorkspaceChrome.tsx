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

  const iconSize = vertical ? 15 : 14
  const buttonClass = vertical
    ? 'inline-flex h-[var(--kumi-workbench-rail-item-size,34px)] w-[var(--kumi-workbench-rail-item-size,34px)] items-center justify-center rounded-[7px] text-kumi-fg/80 transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50'
    : 'inline-flex h-7 w-7 items-center justify-center rounded-kumi-md text-kumi-fg/80 transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/50'

  return (
    <div className={vertical ? 'flex flex-col items-center gap-1' : 'flex items-center gap-1'}>
      <button
        type="button"
        onClick={() => updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })}
        title={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        className={buttonClass}
      >
        {resolvedTheme === 'dark' ? <Sun size={iconSize} /> : <Moon size={iconSize} />}
      </button>
      {showAppearanceLink ? (
        <Link
          to="/settings"
          title="Appearance & Themes"
          aria-label="Appearance & Themes"
          className={buttonClass}
        >
          <Palette size={iconSize} />
        </Link>
      ) : null}
    </div>
  )
}
