// Full-page Tab 4: Interactive Component Lab with live sandboxes for TabGroup, Content, and PanelGroup (playground-only).
import {
  Content,
  type ContentMenuItem,
  type ContentPadding,
  type ContentRadius,
  type ContentShadow,
  type ContentSurface
} from '@jeryfan/kumi/content'
import {
  createPanelController,
  PanelGroup,
  type PanelNode,
  type PanelVariant
} from '@jeryfan/kumi/panel-group'
import {
  createTabController,
  TabGroup,
  type TabCloseButtonVisibility,
  type TabGroupOrientation,
  type TabGroupVariant,
  type TabOverflowMode,
  type TabStatus
} from '@jeryfan/kumi/tab-group'
import {
  Activity,
  Box,
  Columns2,
  FileText,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Plus,
  Redo2,
  RotateCcw,
  Sparkles,
  SquareStack,
  Undo2
} from 'lucide-react'
import { useCallback, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'

type LabSectionId = 'tab-group' | 'content' | 'panel-group'

function SegmentedOption<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  readonly label: string
  readonly value: T
  readonly options: readonly { readonly id: T; readonly label: string }[]
  readonly onChange: (next: T) => void
}): ReactNode {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-medium text-kumi-fg-muted">{label}</span>
      <div className="inline-flex flex-wrap items-center gap-1 rounded-kumi-md bg-kumi-surface-subtle p-1">
        {options.map((opt) => {
          const active = value === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`h-6 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors ${
                active
                  ? 'border border-kumi-ring/45 bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                  : 'border border-transparent text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ToggleChip({
  label,
  checked,
  onChange
}: {
  readonly label: string
  readonly checked: boolean
  readonly onChange: (next: boolean) => void
}): ReactNode {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`inline-flex h-7 items-center gap-2 rounded-kumi-md border px-2.5 text-[11.5px] font-medium transition-colors ${
        checked
          ? 'border-kumi-ring/55 bg-kumi-ring/[0.07] text-kumi-fg shadow-kumi-sm'
          : 'border-kumi-border bg-kumi-surface text-kumi-fg-muted hover:border-kumi-border-strong hover:text-kumi-fg'
      }`}
    >
      <span
        className={`h-2 w-2 rounded-full transition-colors ${
          checked ? 'bg-kumi-ring' : 'bg-kumi-border-strong'
        }`}
      />
      <span>{label}</span>
    </button>
  )
}

function TabGroupSandbox(): ReactNode {
  const [variant, setVariant] = useState<TabGroupVariant>('pill')
  const [orientation, setOrientation] = useState<TabGroupOrientation>('horizontal')
  const [closeVisibility, setCloseVisibility] = useState<TabCloseButtonVisibility>('auto')
  const [overflowMode, setOverflowMode] = useState<TabOverflowMode>('scroll')
  const [tabAction, setTabAction] = useState<'close' | 'menu'>('close')
  const counterRef = useRef(5)

  const [controller] = useState(() =>
    createTabController({
      allowCloseLast: false,
      initialTabs: [
        {
          id: 'lab-overview',
          type: 'doc',
          title: 'Overview',
          pinned: true,
          icon: <Sparkles size={13} className="text-kumi-ring" />
        },
        {
          id: 'lab-report',
          type: 'doc',
          title: 'Quarterly Report',
          dirty: true,
          icon: <FileText size={13} className="text-kumi-fg-muted" />
        },
        {
          id: 'lab-pipeline',
          type: 'doc',
          title: 'Live Sync Job',
          status: 'running',
          icon: <Activity size={13} className="text-kumi-success" />
        },
        {
          id: 'lab-audit',
          type: 'doc',
          title: 'Security Audit',
          badge: '3',
          icon: <FileText size={13} className="text-kumi-fg-muted" />
        }
      ],
      initialActiveId: 'lab-overview'
    })
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getServerSnapshot
  )

  const activeTab = snapshot.tabs.find((t) => t.id === snapshot.activeId) ?? null

  const handleAddTab = useCallback(() => {
    const seq = counterRef.current
    counterRef.current += 1
    controller.open({
      id: `lab-tab-${seq}`,
      type: 'doc',
      title: `Workspace View ${seq}`
    })
  }, [controller])

  const cycleStatus = useCallback(() => {
    if (!activeTab) return
    const order: readonly TabStatus[] = ['idle', 'running', 'loading', 'error']
    const idx = order.indexOf(activeTab.status ?? 'idle')
    const next = order[(idx + 1) % order.length] ?? 'idle'
    controller.setStatus(activeTab.id, next)
  }, [activeTab, controller])

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4">
        <SegmentedOption
          label="Variant"
          value={variant}
          options={[
            { id: 'pill', label: 'Pill' },
            { id: 'underline', label: 'Underline' },
            { id: 'chrome', label: 'Chrome' }
          ]}
          onChange={setVariant}
        />
        <SegmentedOption
          label="Orientation"
          value={orientation}
          options={[
            { id: 'horizontal', label: 'Horizontal' },
            { id: 'vertical', label: 'Vertical' }
          ]}
          onChange={setOrientation}
        />
        <SegmentedOption
          label="Close Button"
          value={closeVisibility}
          options={[
            { id: 'auto', label: 'Auto' },
            { id: 'always', label: 'Always' },
            { id: 'active', label: 'Active' },
            { id: 'hover', label: 'Hover' }
          ]}
          onChange={setCloseVisibility}
        />
        <SegmentedOption
          label="Overflow"
          value={overflowMode}
          options={[
            { id: 'scroll', label: 'Scroll' },
            { id: 'shrink', label: 'Shrink' }
          ]}
          onChange={setOverflowMode}
        />
        <SegmentedOption
          label="Per-Tab Action"
          value={tabAction}
          options={[
            { id: 'close', label: 'Close (×)' },
            { id: 'menu', label: 'Menu (⋯)' }
          ]}
          onChange={setTabAction}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleAddTab}
          className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring/45 bg-kumi-ring/10 px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/16"
        >
          <Plus size={13} className="text-kumi-ring" />
          <span>Add Tab</span>
        </button>
        <button
          type="button"
          disabled={!activeTab}
          onClick={cycleStatus}
          className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-40"
        >
          <span>Cycle Active Status ({activeTab?.status ?? 'idle'})</span>
        </button>
        <button
          type="button"
          disabled={!activeTab}
          onClick={() => {
            if (activeTab) controller.setDirty(activeTab.id, !activeTab.dirty)
          }}
          className="inline-flex h-7 items-center rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover disabled:opacity-40"
        >
          {activeTab?.dirty ? 'Clear Unsaved Dot' : 'Mark Unsaved'}
        </button>
        <button
          type="button"
          disabled={!snapshot.canUndoClose}
          onClick={() => controller.undoClose()}
          className="inline-flex h-7 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-35"
        >
          <RotateCcw size={12} />
          <span>Reopen Closed</span>
        </button>
      </div>

      <div className="h-[340px] overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface shadow-kumi-sm">
        <TabGroup
          controller={controller}
          variant={variant}
          orientation={orientation}
          overflowMode={overflowMode}
          closeButtonVisibility={closeVisibility}
          tabAction={tabAction}
          onNewTab={handleAddTab}
          contextMenu
          className="h-full border-0 rounded-none"
          renderContent={(tab) => (
            <div className="flex h-full flex-col justify-between p-6">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-kumi-fg">{tab.title}</span>
                  {tab.pinned ? (
                    <span className="rounded-full bg-kumi-ring/12 px-2 py-0.5 text-[10px] font-medium text-kumi-ring">
                      Pinned
                    </span>
                  ) : null}
                  {tab.status && tab.status !== 'idle' ? (
                    <span className="rounded-full bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10px] text-kumi-fg-muted uppercase">
                      {tab.status}
                    </span>
                  ) : null}
                </div>
                <p className="max-w-xl text-xs leading-relaxed text-kumi-fg-muted">
                  Right-click any tab in the strip above to pin, rename, duplicate, or close
                  adjacent tabs. Try switching between{' '}
                  <strong className="font-medium text-kumi-fg">Pill</strong>,{' '}
                  <strong className="font-medium text-kumi-fg">Underline</strong>, and{' '}
                  <strong className="font-medium text-kumi-fg">Chrome</strong> variants or toggling{' '}
                  <strong className="font-medium text-kumi-fg">Vertical</strong> orientation.
                </p>
              </div>
              <div className="flex items-center gap-4 border-t border-kumi-border pt-3 text-[11px] text-kumi-fg-muted">
                <span>Tab ID: {tab.id}</span>
                <span>Open tabs: {snapshot.tabs.length}</span>
              </div>
            </div>
          )}
        />
      </div>
    </div>
  )
}

function ContentSandbox(): ReactNode {
  const [surface, setSurface] = useState<ContentSurface>('default')
  const [shadow, setShadow] = useState<ContentShadow>('md')
  const [radius, setRadius] = useState<ContentRadius>('lg')
  const [padding, setPadding] = useState<ContentPadding>('md')
  const [bordered, setBordered] = useState(true)
  const [scrollShadow, setScrollShadow] = useState(true)
  const [loading, setLoading] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [lastDropNote, setLastDropNote] = useState<string | null>(null)
  const [cardSize, setCardSize] = useState<{ width: number; height: number }>({
    width: 460,
    height: 290
  })

  const menuItems = useMemo<readonly ContentMenuItem[]>(
    () => [
      {
        id: 'lab-content-loading',
        label: loading ? 'Stop Loading Overlay' : 'Show Loading Overlay',
        onSelect: () => setLoading((prev) => !prev)
      },
      {
        id: 'lab-content-max',
        label: maximized ? 'Restore Size' : 'Maximize Container',
        icon: maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />,
        onSelect: () => setMaximized((prev) => !prev)
      },
      { type: 'separator', id: 'lab-content-sep' },
      {
        id: 'lab-content-reset',
        label: 'Reset Dimensions (460 × 290)',
        onSelect: () => setCardSize({ width: 460, height: 290 })
      }
    ],
    [loading, maximized]
  )

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-4">
        <SegmentedOption
          label="Surface"
          value={surface}
          options={[
            { id: 'default', label: 'Default' },
            { id: 'subtle', label: 'Subtle' },
            { id: 'transparent', label: 'Transparent' }
          ]}
          onChange={setSurface}
        />
        <SegmentedOption
          label="Shadow"
          value={shadow}
          options={[
            { id: 'none', label: 'None' },
            { id: 'sm', label: 'SM' },
            { id: 'md', label: 'MD' },
            { id: 'lg', label: 'LG' }
          ]}
          onChange={setShadow}
        />
        <SegmentedOption
          label="Radius"
          value={radius}
          options={[
            { id: 'none', label: 'None' },
            { id: 'sm', label: 'SM' },
            { id: 'md', label: 'MD' },
            { id: 'lg', label: 'LG' }
          ]}
          onChange={setRadius}
        />
        <SegmentedOption
          label="Padding"
          value={padding}
          options={[
            { id: 'none', label: 'None' },
            { id: 'sm', label: 'SM' },
            { id: 'md', label: 'MD' },
            { id: 'lg', label: 'LG' }
          ]}
          onChange={setPadding}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <ToggleChip label="Bordered" checked={bordered} onChange={setBordered} />
        <ToggleChip label="Scroll Shadow" checked={scrollShadow} onChange={setScrollShadow} />
        <ToggleChip label="Loading Overlay" checked={loading} onChange={setLoading} />
        <ToggleChip label="Maximized" checked={maximized} onChange={setMaximized} />
        <span className="ms-auto font-mono text-[11px] text-kumi-fg-muted tabular-nums">
          {Math.round(cardSize.width)} × {Math.round(cardSize.height)} px
        </span>
      </div>

      <div className="flex min-h-[360px] items-start justify-center overflow-auto rounded-kumi-lg border border-kumi-border bg-kumi-surface-subtle/50 p-6">
        <Content
          surface={surface}
          shadow={shadow}
          radius={radius}
          padding={padding}
          bordered={bordered}
          scrollable
          scrollShadow={scrollShadow}
          loading={loading}
          maximizable
          maximized={maximized}
          onMaximizedChange={setMaximized}
          resizable={['right', 'bottom']}
          width={cardSize.width}
          height={cardSize.height}
          minWidth={260}
          maxResizeWidth={760}
          minHeight={180}
          maxResizeHeight={460}
          onWidthChange={(width) => setCardSize((prev) => ({ ...prev, width }))}
          onHeightChange={(height) => setCardSize((prev) => ({ ...prev, height }))}
          contextMenuItems={menuItems}
          onFileDrop={(dropped) => {
            setLastDropNote(
              `Dropped ${dropped.length} file${dropped.length === 1 ? '' : 's'}: ${dropped.map((f) => f.name).join(', ')}`
            )
          }}
          header={
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs font-semibold text-kumi-fg">
                Resizable &lt;Content&gt; Container
              </span>
              <button
                type="button"
                onClick={() => setMaximized((prev) => !prev)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                aria-label={maximized ? 'Restore' : 'Maximize'}
              >
                {maximized ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              </button>
            </div>
          }
          footer={
            <div className="flex w-full items-center justify-between text-[11px] text-kumi-fg-muted">
              <span>Drag right or bottom edges to resize</span>
              <span>Right-click for context menu</span>
            </div>
          }
        >
          <div className="space-y-3 text-xs leading-relaxed text-kumi-fg-muted">
            {lastDropNote ? (
              <div className="rounded-kumi-md border border-kumi-ring/45 bg-kumi-ring/10 px-3 py-2 text-kumi-fg">
                {lastDropNote}
              </div>
            ) : null}
            <p>
              <strong className="font-semibold text-kumi-fg">@jeryfan/kumi/content</strong> is a
              turnkey container supporting surface hierarchy, 4-edge pointer/keyboard resizing,
              context menus, scroll edge shadows, delayed loading overlays, viewport maximize, and
              OS file drop overlays.
            </p>
            <p>
              Scroll down inside this box to verify the subtle top and bottom edge scroll shadows
              reacting smoothly to scroll position.
            </p>
            <div className="space-y-2 pt-1">
              {[
                'Scoped CSS custom properties — zero global resets',
                'Keyboard-accessible resize handles (Arrow keys + Shift step)',
                'Escape-to-restore when maximized to viewport',
                'Semantic slots customizable via classNames or unstyled'
              ].map((line) => (
                <div
                  key={line}
                  className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle/60 px-3 py-2 text-[11.5px] text-kumi-fg"
                >
                  {line}
                </div>
              ))}
            </div>
          </div>
        </Content>
      </div>
    </div>
  )
}

function createLabPanelRoot(): PanelNode {
  return {
    type: 'branch',
    id: 'lab-pg-root',
    orientation: 'horizontal',
    sizes: [42, 58],
    children: [
      {
        type: 'leaf',
        id: 'lab-pg-a',
        items: [{ id: 'tile-a', type: 'tile', title: 'Canvas Outline', closable: true }],
        activeItemId: 'tile-a'
      },
      {
        type: 'branch',
        id: 'lab-pg-right',
        orientation: 'vertical',
        sizes: [52, 48],
        children: [
          {
            type: 'leaf',
            id: 'lab-pg-b',
            items: [{ id: 'tile-b', type: 'tile', title: 'Primary Stage', closable: true }],
            activeItemId: 'tile-b'
          },
          {
            type: 'leaf',
            id: 'lab-pg-c',
            items: [{ id: 'tile-c', type: 'tile', title: 'Activity Stream', closable: true }],
            activeItemId: 'tile-c'
          }
        ]
      }
    ]
  }
}

function PanelGroupSandbox(): ReactNode {
  const [variant, setVariant] = useState<PanelVariant>('cards')
  const [controller] = useState(() =>
    createPanelController({
      initialRoot: createLabPanelRoot(),
      initialActivePanelId: 'lab-pg-b'
    })
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getServerSnapshot
  )

  const isGrouped = snapshot.layoutMode === 'grouped'

  const resetLayout = () => {
    controller.deserialize(
      JSON.stringify({
        root: createLabPanelRoot(),
        activePanelId: 'lab-pg-b',
        maximizedPanelId: null
      })
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-kumi-lg border border-kumi-border bg-kumi-surface p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-[7px] bg-kumi-surface-subtle p-0.5">
            {(
              [
                { id: 'cards', label: 'Cards', icon: <LayoutGrid size={12} /> },
                { id: 'hairline', label: 'Hairline', icon: <Columns2 size={12} /> }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setVariant(opt.id)}
                className={`inline-flex h-6 items-center gap-1.5 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors ${
                  variant === opt.id
                    ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                    : 'text-kumi-fg-muted hover:text-kumi-fg'
                }`}
              >
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-[7px] bg-kumi-surface-subtle p-0.5">
            <button
              type="button"
              onClick={() => controller.setLayoutMode('split')}
              className={`h-6 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors ${
                !isGrouped
                  ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              Split
            </button>
            <button
              type="button"
              onClick={() => controller.setLayoutMode('grouped')}
              className={`inline-flex h-6 items-center gap-1 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors ${
                isGrouped
                  ? 'bg-kumi-surface text-kumi-fg shadow-kumi-sm'
                  : 'text-kumi-fg-muted hover:text-kumi-fg'
              }`}
            >
              <Layers size={11} />
              <span>Grouped</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!snapshot.canUndo}
            onClick={() => controller.undo()}
            className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border px-2 text-xs text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-35"
          >
            <Undo2 size={12} />
            <span>Undo</span>
          </button>
          <button
            type="button"
            disabled={!snapshot.canRedo}
            onClick={() => controller.redo()}
            className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border px-2 text-xs text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-35"
          >
            <Redo2 size={12} />
            <span>Redo</span>
          </button>
          <button
            type="button"
            onClick={() => controller.equalize()}
            className="inline-flex h-7 items-center rounded-kumi-sm border border-kumi-border px-2.5 text-xs font-medium text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
          >
            Equalize
          </button>
          <button
            type="button"
            onClick={resetLayout}
            className="inline-flex h-7 items-center gap-1 rounded-kumi-sm border border-kumi-border px-2.5 text-xs font-medium text-kumi-fg hover:bg-kumi-surface-hover"
          >
            <RotateCcw size={12} />
            <span>Reset</span>
          </button>
        </div>
      </div>

      <div className="h-[370px] overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-bg/60">
        <PanelGroup
          controller={controller}
          variant={variant}
          headerMode="always"
          draggable
          preserveState
          className="h-full w-full"
          emptyState={
            <div className="flex h-full flex-col items-center justify-center gap-2">
              <p className="text-xs text-kumi-fg-muted">All sandbox panes closed</p>
              <button
                type="button"
                onClick={resetLayout}
                className="rounded-kumi-md border border-kumi-ring/50 bg-kumi-ring/10 px-3 py-1.5 text-xs font-medium text-kumi-fg"
              >
                Restore Sandbox Panes
              </button>
            </div>
          }
          renderContent={({ item, active }) => (
            <div className="flex h-full flex-col justify-between p-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-kumi-fg">{item.title}</span>
                  {active ? (
                    <span className="rounded-full bg-kumi-ring/12 px-2 py-0.5 text-[10px] font-medium text-kumi-ring">
                      Focused
                    </span>
                  ) : null}
                </div>
                <p className="text-[11.5px] leading-relaxed text-kumi-fg-muted">
                  Drag this header onto another pane&apos;s center or edge to dock, or drag the
                  divider between panes to resize. Right-click headers for split and equalize
                  actions.
                </p>
              </div>
              <div className="font-mono text-[10.5px] text-kumi-fg-muted/80">
                panel id: {item.id}
              </div>
            </div>
          )}
        />
      </div>
    </div>
  )
}

export function ComponentsPage(): ReactNode {
  const [section, setSection] = useState<LabSectionId>('tab-group')

  const navItems: readonly {
    readonly id: LabSectionId
    readonly label: string
    readonly subtitle: string
    readonly icon: ReactNode
  }[] = [
    {
      id: 'tab-group',
      label: 'TabGroup',
      subtitle: 'Variants, orientation, overflow & actions',
      icon: <SquareStack size={15} />
    },
    {
      id: 'content',
      label: 'Content',
      subtitle: 'Surfaces, 4-edge resize, menus & drop',
      icon: <Box size={15} />
    },
    {
      id: 'panel-group',
      label: 'PanelGroup',
      subtitle: 'Cards vs hairline, docking & undo history',
      icon: <LayoutGrid size={15} />
    }
  ]

  return (
    <div className="h-full overflow-y-auto bg-kumi-surface text-kumi-fg">
      <div className="mx-auto max-w-5xl space-y-6 px-6 py-7">
        <header className="space-y-1">
          <h1 className="text-lg font-semibold tracking-[-0.02em] text-kumi-fg">
            Interactive Component Lab
          </h1>
          <p className="text-xs leading-relaxed text-kumi-fg-muted">
            Inspect live props, keyboard ergonomics, and surface styling across Kumi&apos;s shell
            and container primitives — all reacting immediately to your active theme preset.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {navItems.map((item) => {
            const active = section === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex items-start gap-3 rounded-kumi-lg border p-3.5 text-start transition-all ${
                  active
                    ? 'border-kumi-ring/55 bg-kumi-ring/[0.06] shadow-kumi-sm'
                    : 'border-kumi-border bg-kumi-surface hover:border-kumi-border-strong hover:bg-kumi-surface-hover/50'
                }`}
              >
                <span
                  className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-kumi-md ${
                    active
                      ? 'bg-kumi-ring/15 text-kumi-ring'
                      : 'bg-kumi-surface-subtle text-kumi-fg-muted'
                  }`}
                >
                  {item.icon}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-kumi-fg">{item.label}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-kumi-fg-muted">
                    {item.subtitle}
                  </div>
                </div>
              </button>
            )
          })}
        </div>

        <section>
          {section === 'tab-group' ? (
            <TabGroupSandbox />
          ) : section === 'content' ? (
            <ContentSandbox />
          ) : (
            <PanelGroupSandbox />
          )}
        </section>
      </div>
    </div>
  )
}
