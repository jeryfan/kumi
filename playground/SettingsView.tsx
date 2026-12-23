// Human-facing Workspace Settings view with Appearance, Workspace, Tabs & Shortcuts, and Advanced preferences (playground-only).
import type { KumiDensity, KumiDirection } from '@jeryfan/kumi'
import { Content } from '@jeryfan/kumi/content'
import type { TabCloseButtonVisibility } from '@jeryfan/kumi/tab-group'
import type { WorkbenchSurface } from '@jeryfan/kumi/workbench'
import {
  Check,
  Keyboard,
  LayoutPanelLeft,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
  X
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import {
  DEFAULT_STUDIO_SETTINGS,
  STUDIO_ACCENT_PRESETS,
  useStudioSettings,
  type SettingsCategoryId,
  type StudioThemeMode,
  type StudioWorkbenchLayout
} from './studioSettings.js'

interface CategoryMeta {
  readonly id: SettingsCategoryId
  readonly label: string
  readonly subtitle: string
  readonly icon: ReactNode
}

const CATEGORIES: readonly CategoryMeta[] = [
  {
    id: 'appearance',
    label: 'Appearance',
    subtitle: 'Theme, accent color, and interface density',
    icon: <Palette size={15} />
  },
  {
    id: 'workspace',
    label: 'Workspace',
    subtitle: 'Window layout, canvas framing, and document rails',
    icon: <LayoutPanelLeft size={15} />
  },
  {
    id: 'tabs',
    label: 'Tabs & Shortcuts',
    subtitle: 'Tab strip ergonomics, drag reordering, and keyboard shortcuts',
    icon: <Keyboard size={15} />
  },
  {
    id: 'advanced',
    label: 'Advanced',
    subtitle: 'Reading direction and host theme variable integration',
    icon: <SlidersHorizontal size={15} />
  }
]

const SEARCH_INDEX: readonly {
  readonly category: SettingsCategoryId
  readonly keywords: string
}[] = [
  {
    category: 'appearance',
    keywords:
      'theme light dark system appearance color accent graphite indigo emerald amber density comfortable compact'
  },
  {
    category: 'workspace',
    keywords:
      'workspace window layout top tabs sidebar navigation canvas surface framed flat outline thumbnails pin'
  },
  {
    category: 'tabs',
    keywords:
      'tab tabs close button last tab auto always active hover context menu right click drag drop reorder keyboard shortcuts'
  },
  {
    category: 'advanced',
    keywords:
      'advanced reading direction ltr rtl right to left host css variable bridge shadcn reset'
  }
]

const KEYBOARD_SHORTCUTS: readonly {
  readonly keys: string
  readonly description: string
}[] = [
  { keys: '⌘K', description: 'Quick Open files & commands' },
  { keys: '⌘B', description: 'Toggle workspace sidebar' },
  { keys: '⌘\\', description: 'Split active pane to the right' },
  { keys: '⌘S', description: 'Save active Markdown note' },
  { keys: '⌘W', description: 'Close active tab' },
  { keys: '⌘⇧T', description: 'Reopen last closed tab' },
  { keys: '⌘1–9', description: 'Jump directly to tab 1–9' },
  { keys: '⌘,', description: 'Open Workspace Settings' }
]

function SettingsToggle({
  checked,
  label,
  onChange
}: {
  readonly checked: boolean
  readonly label: string
  readonly onChange: (next: boolean) => void
}): ReactNode {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
        checked
          ? 'border-kumi-accent bg-kumi-accent'
          : 'border-kumi-border-strong bg-kumi-surface-hover'
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-3.5 w-3.5 rounded-full shadow-kumi-sm transition-transform ${
          checked ? 'translate-x-4 bg-kumi-accent-fg' : 'translate-x-0.5 bg-kumi-surface'
        }`}
      />
    </button>
  )
}

function SegmentedControl<T extends string>({
  value,
  options,
  ariaLabel,
  onChange
}: {
  readonly value: T
  readonly options: readonly { readonly value: T; readonly label: string }[]
  readonly ariaLabel: string
  readonly onChange: (next: T) => void
}): ReactNode {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-0.5"
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`rounded-kumi-sm px-2.5 py-1 text-xs font-medium transition-colors ${
              active
                ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                : 'text-kumi-fg-muted hover:text-kumi-fg'
            }`}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

function SettingsCard({
  title,
  description,
  children
}: {
  readonly title: string
  readonly description?: string
  readonly children: ReactNode
}): ReactNode {
  return (
    <section className="rounded-kumi-lg border border-kumi-border bg-kumi-surface">
      <div className="border-b border-kumi-border px-4 py-3">
        <h3 className="text-xs font-semibold text-kumi-fg">{title}</h3>
        {description ? (
          <p className="mt-0.5 text-[11px] text-kumi-fg-muted">{description}</p>
        ) : null}
      </div>
      <div className="divide-y divide-kumi-border">{children}</div>
    </section>
  )
}

function SettingsRow({
  title,
  description,
  control
}: {
  readonly title: string
  readonly description: string
  readonly control: ReactNode
}): ReactNode {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-kumi-fg">{title}</div>
        <p className="mt-0.5 text-[11px] leading-relaxed text-kumi-fg-muted">{description}</p>
      </div>
      <div className="flex-shrink-0">{control}</div>
    </div>
  )
}

function ThemePreviewThumb({ mode }: { readonly mode: StudioThemeMode }): ReactNode {
  if (mode === 'system') {
    return (
      <div className="relative flex h-16 w-full overflow-hidden rounded-kumi-sm border border-kumi-border">
        <div className="flex w-1/2 flex-col bg-[#f5f6f8] p-1.5">
          <div className="mb-1 flex gap-1">
            <span className="h-1.5 w-6 rounded-sm bg-[#ffffff]" />
          </div>
          <div className="flex-1 rounded-sm border border-[#e2e5ea] bg-white p-1">
            <div className="h-1.5 w-8 rounded bg-[#d0d5dd]" />
            <div className="mt-1 h-1 w-6 rounded bg-[#e5e7eb]" />
          </div>
        </div>
        <div className="flex w-1/2 flex-col bg-[#1e222a] p-1.5">
          <div className="mb-1 flex gap-1">
            <span className="h-1.5 w-6 rounded-sm bg-[#2c313c]" />
          </div>
          <div className="flex-1 rounded-sm border border-[#2c313c] bg-[#171a20] p-1">
            <div className="h-1.5 w-8 rounded bg-[#475467]" />
            <div className="mt-1 h-1 w-6 rounded bg-[#344054]" />
          </div>
        </div>
      </div>
    )
  }

  const dark = mode === 'dark'
  return (
    <div
      className={`flex h-16 w-full flex-col overflow-hidden rounded-kumi-sm border p-1.5 ${
        dark ? 'border-[#2c313c] bg-[#1e222a]' : 'border-[#e2e5ea] bg-[#f5f6f8]'
      }`}
    >
      <div className="mb-1 flex items-center gap-1">
        <span className={`h-1.5 w-7 rounded-sm ${dark ? 'bg-[#272c36]' : 'bg-white'}`} />
        <span className={`h-1.5 w-5 rounded-sm ${dark ? 'bg-[#232832]' : 'bg-[#e6e9ef]'}`} />
      </div>
      <div className="flex flex-1 gap-1">
        <div className={`w-4 rounded-sm ${dark ? 'bg-[#272c36]' : 'bg-[#e9ecf1]'}`} />
        <div
          className={`flex-1 rounded-sm border p-1.5 ${
            dark ? 'border-[#2c313c] bg-[#171a20]' : 'border-[#e2e5ea] bg-white'
          }`}
        >
          <div className={`h-1.5 w-12 rounded ${dark ? 'bg-[#667085]' : 'bg-[#cbd5e1]'}`} />
          <div className={`mt-1 h-1 w-8 rounded ${dark ? 'bg-[#344054]' : 'bg-[#e2e8f0]'}`} />
        </div>
      </div>
    </div>
  )
}

function WorkbenchTopologyThumb({ layout }: { readonly layout: StudioWorkbenchLayout }): ReactNode {
  if (layout === 'tabbed') {
    return (
      <div className="flex h-16 w-full flex-col gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle p-1.5">
        <div className="flex h-3 items-center gap-1 rounded-sm bg-kumi-surface-hover px-1">
          <span className="h-1.5 w-7 rounded-sm bg-kumi-surface" />
          <span className="h-1.5 w-5 rounded-sm bg-kumi-border/70" />
        </div>
        <div className="flex flex-1 gap-1">
          <div className="flex w-3 flex-col justify-between rounded-sm bg-kumi-surface-hover p-0.5">
            <span className="h-1.5 w-full rounded-sm bg-kumi-accent/70" />
            <span className="h-1.5 w-full rounded-sm bg-kumi-border-strong" />
          </div>
          <div className="w-6 rounded-sm bg-kumi-surface-hover/70" />
          <div className="flex-1 rounded-sm border border-kumi-border bg-kumi-surface" />
        </div>
      </div>
    )
  }
  return (
    <div className="flex h-16 w-full gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle p-1.5">
      <div className="flex w-3 flex-col justify-between rounded-sm bg-kumi-surface-hover p-0.5">
        <span className="h-1.5 w-full rounded-sm bg-kumi-accent/70" />
        <span className="h-1.5 w-full rounded-sm bg-kumi-border-strong" />
      </div>
      <div className="w-7 rounded-sm bg-kumi-surface-hover p-1">
        <div className="h-1 w-full rounded bg-kumi-border-strong" />
        <div className="mt-1 h-1 w-3/4 rounded bg-kumi-border" />
      </div>
      <div className="flex flex-1 flex-col gap-1 rounded-sm border border-kumi-border bg-kumi-surface p-1">
        <div className="h-1.5 w-10 rounded bg-kumi-surface-hover" />
        <div className="flex-1 rounded-sm bg-kumi-surface-subtle/60" />
      </div>
    </div>
  )
}

export function SettingsView(): ReactNode {
  const {
    settings,
    activeSettingsCategory,
    setActiveSettingsCategory,
    updateSettings,
    resetSettings
  } = useStudioSettings()
  const [searchQuery, setSearchQuery] = useState('')

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const matchingCategories = useMemo<readonly SettingsCategoryId[]>(() => {
    if (!normalizedQuery) {
      return CATEGORIES.map((c) => c.id)
    }
    return SEARCH_INDEX.filter((entry) => entry.keywords.includes(normalizedQuery)).map(
      (entry) => entry.category
    )
  }, [normalizedQuery])

  const isModified = useMemo(() => {
    return (
      settings.themeMode !== DEFAULT_STUDIO_SETTINGS.themeMode ||
      settings.accentId !== DEFAULT_STUDIO_SETTINGS.accentId ||
      settings.shadcnBridge !== DEFAULT_STUDIO_SETTINGS.shadcnBridge ||
      settings.workbenchLayout !== DEFAULT_STUDIO_SETTINGS.workbenchLayout ||
      settings.workbenchSurface !== DEFAULT_STUDIO_SETTINGS.workbenchSurface ||
      settings.density !== DEFAULT_STUDIO_SETTINGS.density ||
      settings.dir !== DEFAULT_STUDIO_SETTINGS.dir ||
      settings.tabCloseButtonVisibility !== DEFAULT_STUDIO_SETTINGS.tabCloseButtonVisibility ||
      settings.tabAllowCloseLast !== DEFAULT_STUDIO_SETTINGS.tabAllowCloseLast ||
      settings.tabContextMenu !== DEFAULT_STUDIO_SETTINGS.tabContextMenu ||
      settings.tabEnableDnd !== DEFAULT_STUDIO_SETTINGS.tabEnableDnd ||
      settings.viewerDefaultRailDocked !== DEFAULT_STUDIO_SETTINGS.viewerDefaultRailDocked
    )
  }, [settings])

  const visibleCategory: SettingsCategoryId = matchingCategories.includes(activeSettingsCategory)
    ? activeSettingsCategory
    : (matchingCategories[0] ?? activeSettingsCategory)

  const currentMeta = CATEGORIES.find((c) => c.id === visibleCategory) ?? CATEGORIES[0]

  return (
    <div className="flex h-full min-h-0 bg-kumi-surface text-kumi-fg">
      <aside
        aria-label="Settings categories"
        className="flex w-52 flex-shrink-0 flex-col border-e border-kumi-border bg-kumi-surface-subtle/55 p-3"
      >
        <div className="px-1.5 pb-2.5">
          <h2 className="text-sm font-semibold tracking-tight text-kumi-fg">Settings</h2>
          <p className="mt-0.5 text-[11px] text-kumi-fg-muted">Workspace preferences</p>
        </div>

        <div className="relative mb-3">
          <Search
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 start-2.5 -translate-y-1/2 text-kumi-fg-muted"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Filter settings…"
            aria-label="Filter settings"
            className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-8 pe-7 text-xs text-kumi-fg outline-none transition-[background-color,border-color,box-shadow] duration-150 placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-border-strong focus:bg-kumi-bg focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-accent)_10%,transparent)]"
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
              className="absolute top-1/2 end-1.5 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
            >
              <X size={12} />
            </button>
          ) : null}
        </div>

        <nav className="flex flex-1 flex-col gap-0.5" aria-label="Settings sections">
          {CATEGORIES.map((category) => {
            const matched = matchingCategories.includes(category.id)
            const active = category.id === visibleCategory && matched
            return (
              <button
                key={category.id}
                type="button"
                disabled={!matched}
                onClick={() => setActiveSettingsCategory(category.id)}
                className={`flex items-center gap-2.5 rounded-kumi-md px-2.5 py-2 text-start text-xs font-medium transition-colors ${
                  active
                    ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm ring-1 ring-kumi-border'
                    : matched
                      ? 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                      : 'cursor-not-allowed text-kumi-fg-muted opacity-35'
                }`}
              >
                <span className="flex-shrink-0">{category.icon}</span>
                <span className="truncate">{category.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="mt-3 border-t border-kumi-border pt-3">
          <button
            type="button"
            disabled={!isModified}
            onClick={resetSettings}
            className="flex w-full items-center justify-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 py-1.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RotateCcw size={12} />
            Reset to defaults
          </button>
        </div>
      </aside>

      <Content
        surface="default"
        padding="lg"
        scrollShadow
        maxWidth={672}
        className="min-w-0 flex-1"
      >
        {matchingCategories.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center justify-center py-20 text-center">
            <Search size={24} className="text-kumi-fg-muted opacity-50" />
            <p className="mt-3 text-sm font-medium text-kumi-fg">
              No settings match &ldquo;{searchQuery}&rdquo;
            </p>
            <p className="mt-1 text-xs text-kumi-fg-muted">
              Try searching for theme, layout, sidebar, shortcuts, or direction.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="mt-4 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle px-3 py-1.5 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover"
            >
              Clear filter
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <header>
              <h1 className="text-lg font-semibold tracking-tight text-kumi-fg">
                {currentMeta.label}
              </h1>
              <p className="mt-0.5 text-xs text-kumi-fg-muted">{currentMeta.subtitle}</p>
            </header>

            {visibleCategory === 'appearance' ? (
              <>
                <SettingsCard
                  title="Theme"
                  description="Choose a calm light workspace, low-glare dark mode, or follow your operating system."
                >
                  <div className="grid grid-cols-3 gap-3 p-4">
                    {(
                      [
                        { value: 'light', label: 'Light', icon: <Sun size={13} /> },
                        { value: 'dark', label: 'Dark', icon: <Moon size={13} /> },
                        { value: 'system', label: 'System', icon: <Monitor size={13} /> }
                      ] as const
                    ).map((option) => {
                      const selected = settings.themeMode === option.value
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => updateSettings({ themeMode: option.value })}
                          className={`flex flex-col gap-2 rounded-kumi-md border p-2.5 text-start transition-colors ${
                            selected
                              ? 'border-kumi-accent bg-kumi-surface-subtle ring-1 ring-kumi-accent'
                              : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong'
                          }`}
                        >
                          <ThemePreviewThumb mode={option.value} />
                          <span className="flex items-center justify-between text-xs font-medium text-kumi-fg">
                            <span className="inline-flex items-center gap-1.5">
                              {option.icon}
                              {option.label}
                            </span>
                            {selected ? <Check size={13} className="text-kumi-accent" /> : null}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </SettingsCard>

                <SettingsCard
                  title="Color & Density"
                  description="Tune accent emphasis and control spacing across toolbars and tabs."
                >
                  <SettingsRow
                    title="Accent color"
                    description="Highlights active navigation indicators, selections, and focus rings."
                    control={
                      <div className="flex flex-wrap items-center gap-1.5">
                        {STUDIO_ACCENT_PRESETS.map((preset) => {
                          const selected = settings.accentId === preset.id
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => updateSettings({ accentId: preset.id })}
                              className={`inline-flex items-center gap-1.5 rounded-kumi-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                                selected
                                  ? 'border-kumi-accent bg-kumi-surface-subtle text-kumi-fg ring-1 ring-kumi-accent'
                                  : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: preset.swatch }}
                              />
                              {preset.label}
                            </button>
                          )
                        })}
                      </div>
                    }
                  />
                  <SettingsRow
                    title="Interface density"
                    description="Compact reduces chrome height to give more space to split documents."
                    control={
                      <SegmentedControl<KumiDensity>
                        ariaLabel="Interface density"
                        value={settings.density}
                        options={[
                          { value: 'comfortable', label: 'Comfortable' },
                          { value: 'compact', label: 'Compact' }
                        ]}
                        onChange={(next) => updateSettings({ density: next })}
                      />
                    }
                  />
                </SettingsCard>
              </>
            ) : null}

            {visibleCategory === 'workspace' ? (
              <>
                <SettingsCard
                  title="Window Layout"
                  description="Pick between a full-width top tab strip or a full-height left sidebar layout."
                >
                  <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
                    {(
                      [
                        {
                          value: 'tabbed',
                          title: 'Top Tabs',
                          description:
                            'Full-width top bar with pill tabs above the explorer and document canvas.'
                        },
                        {
                          value: 'sidebar',
                          title: 'Sidebar Navigation',
                          description:
                            'Full-height left navigation rail and explorer beside an inline document header.'
                        }
                      ] as const
                    ).map((option) => {
                      const selected = settings.workbenchLayout === option.value
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => updateSettings({ workbenchLayout: option.value })}
                          className={`flex flex-col gap-2.5 rounded-kumi-md border p-3 text-start transition-colors ${
                            selected
                              ? 'border-kumi-accent bg-kumi-surface-subtle ring-1 ring-kumi-accent'
                              : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong'
                          }`}
                        >
                          <WorkbenchTopologyThumb layout={option.value} />
                          <div>
                            <div className="flex items-center justify-between text-xs font-semibold text-kumi-fg">
                              <span>{option.title}</span>
                              {selected ? <Check size={13} className="text-kumi-accent" /> : null}
                            </div>
                            <p className="mt-1 text-[11px] leading-relaxed text-kumi-fg-muted">
                              {option.description}
                            </p>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </SettingsCard>

                <SettingsCard
                  title="Canvas & Reading"
                  description="Control document framing and outline/thumbnail pinning."
                >
                  <SettingsRow
                    title="Canvas surface"
                    description="Framed floats documents in a soft elevated sheet; Flat uses flush hairline dividers."
                    control={
                      <SegmentedControl<WorkbenchSurface>
                        ariaLabel="Canvas surface"
                        value={settings.workbenchSurface}
                        options={[
                          { value: 'framed', label: 'Framed' },
                          { value: 'flat', label: 'Flat' }
                        ]}
                        onChange={(next) => updateSettings({ workbenchSurface: next })}
                      />
                    }
                  />
                  <SettingsRow
                    title="Pin document outline & thumbnails by default"
                    description="When off, PDFs and presentations show a quiet left-edge tick strip that opens on hover."
                    control={
                      <SettingsToggle
                        checked={settings.viewerDefaultRailDocked}
                        label="Pin document outline and thumbnails by default"
                        onChange={(next) => updateSettings({ viewerDefaultRailDocked: next })}
                      />
                    }
                  />
                </SettingsCard>
              </>
            ) : null}

            {visibleCategory === 'tabs' ? (
              <>
                <SettingsCard
                  title="Tab Strip"
                  description="Customize how tabs reveal close controls, context menus, and drag reordering."
                >
                  <SettingsRow
                    title="Close button style"
                    description="Auto keeps the active tab closable and reveals × on hover for inactive tabs."
                    control={
                      <SegmentedControl<TabCloseButtonVisibility>
                        ariaLabel="Tab close button style"
                        value={settings.tabCloseButtonVisibility}
                        options={[
                          { value: 'auto', label: 'Auto' },
                          { value: 'always', label: 'Always' },
                          { value: 'active', label: 'Active' },
                          { value: 'hover', label: 'Hover' }
                        ]}
                        onChange={(next) => updateSettings({ tabCloseButtonVisibility: next })}
                      />
                    }
                  />
                  <SettingsRow
                    title="Allow closing last tab"
                    description="When on, closing the final tab returns to the empty workspace view; turn off to keep one tab pinned open."
                    control={
                      <SettingsToggle
                        checked={settings.tabAllowCloseLast}
                        label="Allow closing last tab"
                        onChange={(next) => updateSettings({ tabAllowCloseLast: next })}
                      />
                    }
                  />
                  <SettingsRow
                    title="Tab right-click menu"
                    description="Enable Pin, Duplicate, Close Others, and Close to Right from tab right-clicks."
                    control={
                      <SettingsToggle
                        checked={settings.tabContextMenu}
                        label="Enable tab right-click menu"
                        onChange={(next) => updateSettings({ tabContextMenu: next })}
                      />
                    }
                  />
                  <SettingsRow
                    title="Drag-and-drop tab reordering"
                    description="Reorder tabs, transfer them across split panes, or tear a tab out into a new split."
                    control={
                      <SettingsToggle
                        checked={settings.tabEnableDnd}
                        label="Enable drag-and-drop tab reordering"
                        onChange={(next) => updateSettings({ tabEnableDnd: next })}
                      />
                    }
                  />
                </SettingsCard>

                <SettingsCard
                  title="Keyboard Shortcuts"
                  description="Use Ctrl instead of ⌘ on Windows and Linux."
                >
                  <div className="grid grid-cols-1 divide-y divide-kumi-border sm:grid-cols-2 sm:divide-y-0">
                    {KEYBOARD_SHORTCUTS.map((item) => (
                      <div
                        key={item.keys}
                        className="flex items-center justify-between gap-3 border-kumi-border px-4 py-2.5 sm:border-b sm:odd:border-e"
                      >
                        <span className="text-xs text-kumi-fg-muted">{item.description}</span>
                        <kbd className="flex-shrink-0 rounded border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[11px] font-medium text-kumi-fg">
                          {item.keys}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </SettingsCard>
              </>
            ) : null}

            {visibleCategory === 'advanced' ? (
              <SettingsCard
                title="Localization & Host Styling"
                description="Additional workspace rendering options for RTL layouts and external CSS variable bridges."
              >
                <SettingsRow
                  title="Reading direction"
                  description="Switch between Left-to-Right (LTR) and Right-to-Left (RTL) interface flow."
                  control={
                    <SegmentedControl<KumiDirection>
                      ariaLabel="Reading direction"
                      value={settings.dir}
                      options={[
                        { value: 'ltr', label: 'LTR' },
                        { value: 'rtl', label: 'RTL' }
                      ]}
                      onChange={(next) => updateSettings({ dir: next })}
                    />
                  }
                />
                <SettingsRow
                  title="Host CSS variable bridge"
                  description="Apply .kumi-shadcn-bridge so workspace surfaces inherit host CSS palette tokens."
                  control={
                    <SettingsToggle
                      checked={settings.shadcnBridge}
                      label="Toggle host CSS variable bridge"
                      onChange={(next) => updateSettings({ shadcnBridge: next })}
                    />
                  }
                />
              </SettingsCard>
            ) : null}
          </div>
        )}
      </Content>
    </div>
  )
}
