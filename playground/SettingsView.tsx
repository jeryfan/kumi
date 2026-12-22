// Categorized desktop Settings tab for Kumi Studio (inspired by Codex settings UX; strictly playground-only).
import type { KumiDensity, KumiDirection } from '@jeryfan/kumi'
import type { TabActionsButtonMode, TabCloseButtonVisibility } from '@jeryfan/kumi/tab-group'
import type { WorkbenchSurface } from '@jeryfan/kumi/workbench'
import {
  Check,
  Eye,
  LayoutPanelLeft,
  Monitor,
  Moon,
  Palette,
  PanelTop,
  RotateCcw,
  Search,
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
    subtitle: 'Theme mode, accent tokens, and host stylesheet bridge',
    icon: <Palette size={15} />
  },
  {
    id: 'workbench',
    label: 'Workbench',
    subtitle: 'Shell layout topology, canvas framing, density, and text direction',
    icon: <LayoutPanelLeft size={15} />
  },
  {
    id: 'tabs',
    label: 'Tabs & Panels',
    subtitle: 'Tab close-button policy, menus, drag-and-drop, and loading overlays',
    icon: <PanelTop size={15} />
  },
  {
    id: 'viewer',
    label: 'File Viewer',
    subtitle: 'Document thumbnail rail defaults and loaded format plugins',
    icon: <Eye size={15} />
  }
]

const SEARCH_INDEX: readonly {
  readonly category: SettingsCategoryId
  readonly keywords: string
}[] = [
  {
    category: 'appearance',
    keywords:
      'theme light dark system appearance color accent indigo emerald amber shadcn bridge css'
  },
  {
    category: 'workbench',
    keywords:
      'workbench layout tabbed sidebar topology surface framed flat status bar density compact comfortable rtl ltr direction'
  },
  {
    category: 'tabs',
    keywords:
      'tab tabs close button visibility auto always active hover context menu actions button dnd drag drop loading overlay panel'
  },
  {
    category: 'viewer',
    keywords:
      'viewer file pdf pptx xlsx docx markdown mermaid notebook archive thumbnail rail docked'
  }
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
            <span className="h-1.5 w-1.5 rounded-full bg-[#e2e5ea]" />
            <span className="h-1.5 w-5 rounded-full bg-[#ffffff]" />
          </div>
          <div className="flex-1 rounded-sm border border-[#e2e5ea] bg-white p-1">
            <div className="h-1.5 w-8 rounded bg-[#d0d5dd]" />
            <div className="mt-1 h-1 w-6 rounded bg-[#e5e7eb]" />
          </div>
        </div>
        <div className="flex w-1/2 flex-col bg-[#1e222a] p-1.5">
          <div className="mb-1 flex gap-1">
            <span className="h-1.5 w-5 rounded-full bg-[#2c313c]" />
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
        <span className={`h-1.5 w-1.5 rounded-full ${dark ? 'bg-[#475467]' : 'bg-[#d0d5dd]'}`} />
        <span className={`h-1.5 w-1.5 rounded-full ${dark ? 'bg-[#475467]' : 'bg-[#d0d5dd]'}`} />
        <span className={`ml-1 h-1.5 w-9 rounded-full ${dark ? 'bg-[#272c36]' : 'bg-white'}`} />
      </div>
      <div className="flex flex-1 gap-1">
        <div className={`w-3 rounded-sm ${dark ? 'bg-[#272c36]' : 'bg-[#e9ecf1]'}`} />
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
          <span className="h-1.5 w-1.5 rounded-full bg-kumi-border-strong" />
          <span className="h-1.5 w-6 rounded-sm bg-kumi-surface" />
          <span className="h-1.5 w-5 rounded-sm bg-kumi-border/70" />
        </div>
        <div className="flex flex-1 gap-1">
          <div className="flex w-3 flex-col justify-between rounded-sm bg-kumi-surface-hover p-0.5">
            <span className="h-1.5 w-full rounded-sm bg-kumi-accent/70" />
            <span className="h-1.5 w-full rounded-sm bg-kumi-border-strong" />
          </div>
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
      settings.showStatusBar !== DEFAULT_STUDIO_SETTINGS.showStatusBar ||
      settings.density !== DEFAULT_STUDIO_SETTINGS.density ||
      settings.dir !== DEFAULT_STUDIO_SETTINGS.dir ||
      settings.tabCloseButtonVisibility !== DEFAULT_STUDIO_SETTINGS.tabCloseButtonVisibility ||
      settings.tabContextMenu !== DEFAULT_STUDIO_SETTINGS.tabContextMenu ||
      settings.tabActionsButton !== DEFAULT_STUDIO_SETTINGS.tabActionsButton ||
      settings.tabEnableDnd !== DEFAULT_STUDIO_SETTINGS.tabEnableDnd ||
      settings.tabLoadingOverlay !== DEFAULT_STUDIO_SETTINGS.tabLoadingOverlay ||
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
        className="flex w-56 flex-shrink-0 flex-col border-e border-kumi-border bg-kumi-surface-subtle/55 p-3"
      >
        <div className="px-1.5 pb-2.5">
          <h2 className="text-sm font-semibold tracking-tight text-kumi-fg">Settings</h2>
          <p className="mt-0.5 text-[11px] text-kumi-fg-muted">Kumi Studio preferences</p>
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
            placeholder="Search settings…"
            aria-label="Search settings"
            className="h-8 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-8 pe-7 text-xs text-kumi-fg outline-none placeholder:text-kumi-fg-muted focus:border-kumi-accent"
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

      <div className="min-w-0 flex-1 overflow-y-auto overscroll-contain px-8 py-6">
        {matchingCategories.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center justify-center py-20 text-center">
            <Search size={24} className="text-kumi-fg-muted opacity-50" />
            <p className="mt-3 text-sm font-medium text-kumi-fg">
              No settings match &ldquo;{searchQuery}&rdquo;
            </p>
            <p className="mt-1 text-xs text-kumi-fg-muted">
              Try searching for theme, workbench, sidebar, tab, or viewer.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="mt-4 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle px-3 py-1.5 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover"
            >
              Clear search
            </button>
          </div>
        ) : (
          <div className="mx-auto flex max-w-2xl flex-col gap-5">
            <header>
              <h1 className="text-lg font-semibold tracking-tight text-kumi-fg">
                {currentMeta.label}
              </h1>
              <p className="mt-0.5 text-xs text-kumi-fg-muted">{currentMeta.subtitle}</p>
            </header>

            {visibleCategory === 'appearance' ? (
              <>
                <SettingsCard
                  title="Theme Mode"
                  description="Choose how Kumi surfaces and semantic tokens render across the workbench."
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
                  title="Accent & Host Integration"
                  description="Override --kumi-accent via createThemeVariables() or test the shadcn/ui CSS variable bridge."
                >
                  <SettingsRow
                    title="Accent color"
                    description="Applied dynamically via @jeryfan/kumi/themes onto KumiProvider."
                    control={
                      <div className="flex items-center gap-1.5">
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
                    title="shadcn/ui CSS Bridge"
                    description="Mount .kumi-shadcn-bridge so Kumi tokens inherit host --background, --primary, and --border variables."
                    control={
                      <SettingsToggle
                        checked={settings.shadcnBridge}
                        label="Toggle shadcn/ui CSS bridge"
                        onChange={(next) => updateSettings({ shadcnBridge: next })}
                      />
                    }
                  />
                </SettingsCard>
              </>
            ) : null}

            {visibleCategory === 'workbench' ? (
              <>
                <SettingsCard
                  title="Shell Topology"
                  description="Switch live between the two explicit shells exported by @jeryfan/kumi/workbench."
                >
                  <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
                    {(
                      [
                        {
                          value: 'tabbed',
                          title: 'TabbedWorkbench',
                          description:
                            'Horizontal-first desktop shell: full-width TopBar with detached pill tabs over Rail + Sidebar + Canvas.'
                        },
                        {
                          value: 'sidebar',
                          title: 'SidebarWorkbench',
                          description:
                            'Vertical-first app shell (Linear / Codex style): full-height Rail + Sidebar beside right Canvas.'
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
                  title="Canvas & Ergonomics"
                  description="Control WorkbenchCanvas framing, KumiProvider density, reading direction, and status chrome."
                >
                  <SettingsRow
                    title="Canvas surface"
                    description="Framed renders an inset elevated sheet inside soft chrome; Flat uses flush hairline borders."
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
                    title="Density"
                    description="Adjusts KumiProvider density token for top bar, rail, tab strip, and toolbars."
                    control={
                      <SegmentedControl<KumiDensity>
                        ariaLabel="Density"
                        value={settings.density}
                        options={[
                          { value: 'comfortable', label: 'Comfortable' },
                          { value: 'compact', label: 'Compact' }
                        ]}
                        onChange={(next) => updateSettings({ density: next })}
                      />
                    }
                  />
                  <SettingsRow
                    title="Text direction"
                    description="Verifies CSS logical properties and RTL keyboard/resize behavior across every component."
                    control={
                      <SegmentedControl<KumiDirection>
                        ariaLabel="Text direction"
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
                    title="Show status bar"
                    description="Display the optional 24px WorkbenchStatusBar footer strip across the bottom edge."
                    control={
                      <SettingsToggle
                        checked={settings.showStatusBar}
                        label="Show status bar"
                        onChange={(next) => updateSettings({ showStatusBar: next })}
                      />
                    }
                  />
                </SettingsCard>
              </>
            ) : null}

            {visibleCategory === 'tabs' ? (
              <SettingsCard
                title="Tab Strip Behavior"
                description="Applies live to the workbench top TabBar, IDE Cockpit panes, and TabGroup Lab."
              >
                <SettingsRow
                  title="Close button visibility"
                  description="auto shows × on the active tab and on hover (VS Code / Chrome style); always, active, or hover override it."
                  control={
                    <SegmentedControl<TabCloseButtonVisibility>
                      ariaLabel="Tab close button visibility"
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
                  title="Tab context menu"
                  description="Enable right-click context menu on tab items (never intercepts TabViewport content)."
                  control={
                    <SettingsToggle
                      checked={settings.tabContextMenu}
                      label="Enable tab context menu"
                      onChange={(next) => updateSettings({ tabContextMenu: next })}
                    />
                  }
                />
                <SettingsRow
                  title="Trailing actions button"
                  description="Controls when the trailing ⋯ overflow menu button appears at the end of a TabBar."
                  control={
                    <SegmentedControl<TabActionsButtonMode>
                      ariaLabel="Tab actions button mode"
                      value={settings.tabActionsButton}
                      options={[
                        { value: 'auto', label: 'Auto' },
                        { value: 'always', label: 'Always' },
                        { value: 'never', label: 'Never' }
                      ]}
                      onChange={(next) => updateSettings({ tabActionsButton: next })}
                    />
                  }
                />
                <SettingsRow
                  title="Drag-and-drop reordering"
                  description="Use SortableTabBar (@jeryfan/kumi/tab-group/dnd) to reorder tabs via pointer or keyboard."
                  control={
                    <SettingsToggle
                      checked={settings.tabEnableDnd}
                      label="Enable tab drag-and-drop"
                      onChange={(next) => updateSettings({ tabEnableDnd: next })}
                    />
                  }
                />
                <SettingsRow
                  title="Loading overlay in TabGroup Lab"
                  description="Show explicit delayed loading overlay + sibling inert state when a tab enters status='loading'."
                  control={
                    <SettingsToggle
                      checked={settings.tabLoadingOverlay}
                      label="Enable tab loading overlay"
                      onChange={(next) => updateSettings({ tabLoadingOverlay: next })}
                    />
                  }
                />
              </SettingsCard>
            ) : null}

            {visibleCategory === 'viewer' ? (
              <SettingsCard
                title="FileViewer Defaults"
                description="Shared preferences for standalone FileViewer tabs, Finder Workspace, and IDE Cockpit."
              >
                <SettingsRow
                  title="Pin thumbnail rail open by default"
                  description="When off, PDF and PPTX show a minimalist left-edge tick strip that reveals thumbnails on hover or click."
                  control={
                    <SettingsToggle
                      checked={settings.viewerDefaultRailDocked}
                      label="Pin thumbnail rail open by default"
                      onChange={(next) => updateSettings({ viewerDefaultRailDocked: next })}
                    />
                  }
                />
                <SettingsRow
                  title="Registered format plugins"
                  description="All optional peer plugins loaded dynamically in Kumi Studio."
                  control={
                    <div className="flex flex-wrap justify-end gap-1">
                      {['PDF', 'PPTX', 'XLSX', 'DOCX', 'MD', 'Mermaid', 'Notebook', 'ZIP'].map(
                        (fmt) => (
                          <span
                            key={fmt}
                            className="rounded border border-kumi-border bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] font-medium text-kumi-fg-muted"
                          >
                            {fmt}
                          </span>
                        )
                      )}
                    </div>
                  }
                />
              </SettingsCard>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}
