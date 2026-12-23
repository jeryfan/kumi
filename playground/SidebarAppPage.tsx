// Full-page Tab 3: Live interactive SaaS / Knowledge Hub application demonstrating @jeryfan/kumi/workbench SidebarWorkbench morphology (playground-only).
import { TabGroup } from '@jeryfan/kumi/tab-group'
import { FileViewer } from '@jeryfan/kumi/viewer'
import {
  SidebarWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  type WorkbenchRailItem,
  type WorkbenchSurface
} from '@jeryfan/kumi/workbench'
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  Home,
  Inbox,
  PanelLeft,
  PictureInPicture2,
  Search,
  Sparkles,
  Users
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { getPlaygroundViewerRegistry } from './createPlaygroundRegistry.js'
import type { WorkspaceFile } from './workspaceFiles.js'

type AppSectionId = 'home' | 'knowledge' | 'analytics' | 'inbox'

interface NavEntry {
  readonly id: string
  readonly title: string
  readonly meta: string
  readonly badge?: string
}

const SECTION_NAV_ITEMS: Readonly<Record<AppSectionId, readonly NavEntry[]>> = {
  home: [
    { id: 'overview', title: 'Team Pulse', meta: 'Updated 4m ago' },
    { id: 'releases', title: 'Release Calendar', meta: 'Q1–Q2 2026', badge: '3' },
    { id: 'customers', title: 'Enterprise Accounts', meta: '24 active' }
  ],
  knowledge: [
    { id: 'file-product-roadmap', title: 'Product Roadmap', meta: 'Living doc' },
    { id: 'file-architecture-notes', title: 'Architecture Handbook', meta: 'Engineering' },
    { id: 'file-design-memo', title: 'Design Memo', meta: 'DOCX preview' }
  ],
  analytics: [
    { id: 'file-bundle-budgets', title: 'Bundle Budgets', meta: 'XLSX workbook' },
    { id: 'file-metrics-csv', title: 'Module Telemetry', meta: 'CSV dataset' },
    { id: 'file-analysis-ipynb', title: 'Latency Notebook', meta: 'Jupyter IPYNB' }
  ],
  inbox: [
    {
      id: 'review-1',
      title: 'Approve Tender Silk tokens',
      meta: 'Design Systems · 12m ago',
      badge: 'New'
    },
    { id: 'review-2', title: 'Q2 Budget Workbook review', meta: 'Finance Ops · 1h ago' },
    { id: 'review-3', title: 'Customer slide deck feedback', meta: 'Product · 3h ago' }
  ]
}

const PULSE_METRICS = [
  { label: 'Active Workspaces', value: '1,428', delta: '+12.4%' },
  { label: 'Avg Cold Preview', value: '54 ms', delta: '-18.2%' },
  { label: 'Supported Formats', value: '12+', delta: 'Offline-ready' },
  { label: 'Accessibility Score', value: '100', delta: 'ARIA + RTL' }
] as const

const MILESTONE_ROWS = [
  { name: 'Full-Page Tabbed Shell', owner: 'Shell Team', status: 'Shipped', target: 'Mar 2026' },
  {
    name: 'Pop-out Multi-Tab Sub-Window',
    owner: 'Desktop UX',
    status: 'Shipped',
    target: 'Mar 2026'
  },
  {
    name: 'Tender Silk Theme Presets',
    owner: 'Design Tokens',
    status: 'Shipped',
    target: 'Mar 2026'
  },
  {
    name: 'Streaming Archive Inspector',
    owner: 'Document Core',
    status: 'Verified',
    target: 'Apr 2026'
  }
] as const

export interface SidebarAppPageProps {
  readonly filesById: ReadonlyMap<string, WorkspaceFile>
  readonly onPopoutFile: (fileId: string) => void
}

export function SidebarAppPage({ filesById, onPopoutFile }: SidebarAppPageProps): ReactNode {
  const [section, setSection] = useState<AppSectionId>('home')
  const [selectedItemBySection, setSelectedItemBySection] = useState<
    Readonly<Record<AppSectionId, string>>
  >({
    home: 'overview',
    knowledge: 'file-product-roadmap',
    analytics: 'file-bundle-budgets',
    inbox: 'review-1'
  })
  const [homeSubTab, setHomeSubTab] = useState<string>('summary')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [surface, setSurface] = useState<WorkbenchSurface>('framed')
  const [filterText, setFilterText] = useState('')
  const [resolvedReviews, setResolvedReviews] = useState<ReadonlySet<string>>(() => new Set())
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const railItems = useMemo<readonly WorkbenchRailItem[]>(
    () => [
      { id: 'home', label: 'Home', icon: <Home size={16} /> },
      { id: 'knowledge', label: 'Knowledge Base', icon: <BookOpen size={16} /> },
      { id: 'analytics', label: 'Analytics', icon: <BarChart3 size={16} /> },
      {
        id: 'inbox',
        label: 'Inbox',
        icon: <Inbox size={16} />,
        badge: Math.max(0, 3 - resolvedReviews.size) || undefined
      }
    ],
    [resolvedReviews.size]
  )

  const currentItems = SECTION_NAV_ITEMS[section]
  const filteredItems = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    if (!q) return currentItems
    return currentItems.filter(
      (item) => item.title.toLowerCase().includes(q) || item.meta.toLowerCase().includes(q)
    )
  }, [currentItems, filterText])

  const selectedId = selectedItemBySection[section]
  const activeEntry = currentItems.find((item) => item.id === selectedId) ?? currentItems[0]

  const selectEntry = (id: string) => {
    setSelectedItemBySection((prev) => ({ ...prev, [section]: id }))
  }

  const activeLinkedFile =
    section === 'knowledge' || section === 'analytics' ? (filesById.get(selectedId) ?? null) : null

  return (
    <div className="h-full w-full overflow-hidden">
      <SidebarWorkbench
        surface={surface}
        rail={
          <WorkbenchRail
            items={railItems}
            activeId={section}
            onActiveIdChange={(next) => {
              if (
                next === 'home' ||
                next === 'knowledge' ||
                next === 'analytics' ||
                next === 'inbox'
              ) {
                setSection(next)
                setFilterText('')
              }
            }}
            header={
              <div
                title="Northstar Ops — built with SidebarWorkbench"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] bg-kumi-ring/14 text-kumi-ring"
              >
                <Sparkles size={15} />
              </div>
            }
            ariaLabel="Sidebar app sections"
          />
        }
        sidebar={
          <WorkbenchSidebar
            open={sidebarOpen}
            defaultWidth={232}
            minWidth={190}
            maxWidth={320}
            ariaLabel="Section navigation"
            header={
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-[-0.01em] text-kumi-fg capitalize">
                    {section === 'knowledge' ? 'Knowledge Base' : section}
                  </span>
                  <span className="rounded bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
                    SidebarWorkbench
                  </span>
                </div>
                <div className="relative">
                  <Search
                    size={12}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 start-2.5 -translate-y-1/2 text-kumi-fg-muted"
                  />
                  <input
                    type="text"
                    value={filterText}
                    onChange={(event) => setFilterText(event.target.value)}
                    placeholder="Filter navigation…"
                    aria-label="Filter section items"
                    className="h-7 w-full rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-2 text-xs text-kumi-fg outline-none transition-[border-color,box-shadow] placeholder:text-kumi-fg-muted hover:border-kumi-border-strong focus:border-kumi-ring/60 focus:shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--kumi-ring)_14%,transparent)]"
                  />
                </div>
              </div>
            }
          >
            <div className="flex flex-col gap-1">
              {filteredItems.map((item) => {
                const active = item.id === selectedId
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectEntry(item.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-kumi-md border px-2.5 py-2 text-start transition-colors ${
                      active
                        ? 'border-kumi-ring/45 bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                        : 'border-transparent text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-kumi-fg">{item.title}</div>
                      <div className="truncate text-[10.5px] text-kumi-fg-muted">{item.meta}</div>
                    </div>
                    {item.badge ? (
                      <span className="rounded-full bg-kumi-ring/14 px-1.5 py-0.5 text-[10px] font-medium text-kumi-ring">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </WorkbenchSidebar>
        }
      >
        <WorkbenchCanvas
          header={
            <div className="flex w-full items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSidebarOpen((prev) => !prev)}
                  aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  <PanelLeft size={14} />
                </button>
                <span className="truncate text-xs font-semibold text-kumi-fg">
                  {activeEntry?.title ?? 'Overview'}
                </span>
                <span className="hidden text-[11px] text-kumi-fg-muted sm:inline">
                  · {activeEntry?.meta}
                </span>
              </div>

              <div className="flex flex-shrink-0 items-center gap-1.5">
                {activeLinkedFile ? (
                  <button
                    type="button"
                    onClick={() => onPopoutFile(activeLinkedFile.id)}
                    className="inline-flex h-7 items-center gap-1.5 rounded-kumi-sm border border-kumi-ring/45 bg-kumi-ring/8 px-2.5 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/14"
                  >
                    <PictureInPicture2 size={12} className="text-kumi-ring" />
                    <span>Pop-out Doc</span>
                  </button>
                ) : null}
                <div className="inline-flex items-center rounded-[7px] bg-kumi-surface-subtle p-0.5">
                  {(['framed', 'flat'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSurface(mode)}
                      className={`h-6 rounded-[5px] px-2 text-[11px] font-medium capitalize transition-colors ${
                        surface === mode
                          ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                          : 'text-kumi-fg-muted hover:text-kumi-fg'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          }
        >
          {activeLinkedFile ? (
            <FileViewer
              resource={activeLinkedFile.resource}
              registry={viewerRegistry}
              toolbar="embedded"
              className="h-full"
            />
          ) : section === 'inbox' ? (
            <div className="h-full overflow-y-auto p-6">
              <div className="mx-auto max-w-2xl space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-kumi-fg">Review Queue</h2>
                  <p className="mt-1 text-xs text-kumi-fg-muted">
                    Example inbox workflow inside a SidebarWorkbench shell — click approve to mark
                    items complete and watch the rail badge update live.
                  </p>
                </div>
                <div className="space-y-2.5">
                  {SECTION_NAV_ITEMS.inbox.map((item) => {
                    const done = resolvedReviews.has(item.id)
                    const selected = item.id === selectedId
                    return (
                      <div
                        key={item.id}
                        onClick={() => selectEntry(item.id)}
                        className={`flex cursor-pointer items-center justify-between gap-3 rounded-kumi-lg border p-4 transition-colors ${
                          selected
                            ? 'border-kumi-ring/55 bg-kumi-ring/[0.05] shadow-kumi-sm'
                            : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-xs font-semibold ${done ? 'text-kumi-fg-muted line-through' : 'text-kumi-fg'}`}
                            >
                              {item.title}
                            </span>
                            {done ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-kumi-success/12 px-2 py-0.5 text-[10px] font-medium text-kumi-success">
                                <CheckCircle2 size={10} />
                                Approved
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-1 text-[11px] text-kumi-fg-muted">{item.meta}</div>
                        </div>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            setResolvedReviews((prev) => {
                              const next = new Set(prev)
                              if (next.has(item.id)) {
                                next.delete(item.id)
                              } else {
                                next.add(item.id)
                              }
                              return next
                            })
                          }}
                          className={`inline-flex h-7 flex-shrink-0 items-center rounded-kumi-sm px-3 text-xs font-medium transition-colors ${
                            done
                              ? 'border border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:text-kumi-fg'
                              : 'bg-kumi-accent text-kumi-accent-fg hover:opacity-90'
                          }`}
                        >
                          {done ? 'Reopen' : 'Approve'}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-full min-h-0 flex-col overflow-hidden">
              <TabGroup
                variant="underline"
                size="sm"
                activeId={homeSubTab}
                onActiveChange={(next) => {
                  if (next) setHomeSubTab(next)
                }}
                items={[
                  { id: 'summary', title: 'Summary', closable: false },
                  { id: 'milestones', title: 'Milestones', closable: false },
                  { id: 'team', title: 'Team Directory', closable: false }
                ]}
                className="min-h-0 flex-1 border-0 rounded-none"
                renderContent={(tab) => (
                  <div className="h-full overflow-y-auto p-6">
                    <div className="mx-auto max-w-4xl space-y-6">
                      {tab.id === 'summary' ? (
                        <>
                          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                            {PULSE_METRICS.map((metric) => (
                              <div
                                key={metric.label}
                                className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4 shadow-kumi-sm"
                              >
                                <div className="text-[11px] font-medium text-kumi-fg-muted">
                                  {metric.label}
                                </div>
                                <div className="mt-2 text-xl font-semibold tracking-tight text-kumi-fg tabular-nums">
                                  {metric.value}
                                </div>
                                <div className="mt-1 text-[11px] font-medium text-kumi-ring">
                                  {metric.delta}
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-5">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <h3 className="text-sm font-semibold text-kumi-fg">
                                  Dual-Shell Architecture in Action
                                </h3>
                                <p className="mt-1 text-xs leading-relaxed text-kumi-fg-muted">
                                  This entire tab renders Kumi&apos;s{' '}
                                  <code className="rounded bg-kumi-surface-subtle px-1 py-0.5 font-mono text-[11px]">
                                    SidebarWorkbench
                                  </code>{' '}
                                  — ideal for SaaS dashboards, knowledge bases, admin portals, and
                                  AI consoles. Switch sections in the left icon rail to preview
                                  embedded docs and spreadsheets!
                                </p>
                              </div>
                            </div>
                          </div>
                        </>
                      ) : tab.id === 'milestones' ? (
                        <div className="overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
                          <table className="w-full border-collapse text-start text-xs">
                            <thead>
                              <tr className="border-b border-kumi-border bg-kumi-surface-subtle/60 text-kumi-fg-muted">
                                <th className="px-4 py-2.5 text-start font-medium">Deliverable</th>
                                <th className="px-4 py-2.5 text-start font-medium">Owner</th>
                                <th className="px-4 py-2.5 text-start font-medium">Status</th>
                                <th className="px-4 py-2.5 text-start font-medium">Target</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-kumi-border">
                              {MILESTONE_ROWS.map((row) => (
                                <tr key={row.name} className="hover:bg-kumi-surface-hover">
                                  <td className="px-4 py-3 font-medium text-kumi-fg">{row.name}</td>
                                  <td className="px-4 py-3 text-kumi-fg-muted">{row.owner}</td>
                                  <td className="px-4 py-3">
                                    <span className="inline-flex rounded-full bg-kumi-ring/12 px-2 py-0.5 text-[10.5px] font-medium text-kumi-ring">
                                      {row.status}
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 text-kumi-fg-muted tabular-nums">
                                    {row.target}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          {[
                            {
                              name: 'Shell Architecture',
                              members: '6 engineers',
                              focus: 'Tabs & Panels'
                            },
                            {
                              name: 'Document Engine',
                              members: '5 engineers',
                              focus: 'PDF / OOXML / ZIP'
                            },
                            {
                              name: 'Design Systems',
                              members: '4 designers',
                              focus: 'Tokens & Themes'
                            }
                          ].map((team) => (
                            <div
                              key={team.name}
                              className="rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4"
                            >
                              <div className="inline-flex h-8 w-8 items-center justify-center rounded-kumi-md bg-kumi-ring/12 text-kumi-ring">
                                <Users size={15} />
                              </div>
                              <div className="mt-3 text-xs font-semibold text-kumi-fg">
                                {team.name}
                              </div>
                              <div className="mt-0.5 text-[11px] text-kumi-fg-muted">
                                {team.members} · {team.focus}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              />
            </div>
          )}
        </WorkbenchCanvas>
      </SidebarWorkbench>
    </div>
  )
}
