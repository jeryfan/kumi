// Playground showcase for TabGroup's 3 core scenarios: Desktop Titlebar, WeChat Modal, and Narrow Side-Panel IDE.
import { KumiProvider } from '@jeryfan/kumi'
import {
  createTabController,
  createTabRegistry,
  TabGroup,
  type TabActionsButtonMode,
  type TabCloseButtonVisibility,
  type TabStatus
} from '@jeryfan/kumi/tab-group'
import { SortableTabBar, TabGroupDndProvider } from '@jeryfan/kumi/tab-group/dnd'
import { FileText, Plus, Sparkles, Terminal } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'

interface DemoTabMap {
  note: { readonly body: string }
  task: { readonly label: string }
}

type ScenarioId = 'desktop' | 'modal' | 'ide'

export function TabGroupShowcase(): ReactNode {
  const [scenario, setScenario] = useState<ScenarioId>('desktop')
  const [contextMenuEnabled, setContextMenuEnabled] = useState(true)
  const [actionsButton, setActionsButton] = useState<TabActionsButtonMode>('auto')
  const [closeButtonVisibility, setCloseButtonVisibility] =
    useState<TabCloseButtonVisibility>('auto')
  const [enableDnd, setEnableDnd] = useState(true)
  const [loadingOverlay, setLoadingOverlay] = useState(false)
  const [modalOpen, setModalOpen] = useState(true)
  const [modalEmptyNotice, setModalEmptyNotice] = useState(false)
  const [counter, setCounter] = useState(4)

  const desktopController = useMemo(() => {
    const registry = createTabRegistry<DemoTabMap>()
      .register('note', {
        title: 'Document',
        icon: <FileText size={14} />,
        renameable: true,
        keepAlive: true,
        render: ({ tab, actions }) => (
          <div className="space-y-3 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-kumi-fg">{tab.title}</h3>
              <div className="flex flex-wrap gap-1.5">
                {(['idle', 'loading', 'running', 'error'] as const).map((status: TabStatus) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => actions.setStatus(status)}
                    className={`rounded-kumi-sm border px-2 py-0.5 text-[11px] ${
                      (tab.status ?? 'idle') === status
                        ? 'border-kumi-accent bg-kumi-accent text-kumi-accent-fg'
                        : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg'
                    }`}
                  >
                    {status}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => actions.setDirty(!tab.dirty)}
                  className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-[11px] text-kumi-fg"
                >
                  {tab.dirty ? 'Clear dirty' : 'Mark dirty'}
                </button>
              </div>
            </div>
            <p className="text-kumi-fg-muted">{tab.params.body}</p>
            <textarea
              defaultValue={`KeepAlive draft buffer for ${tab.title}...`}
              rows={3}
              className="w-full rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle p-2 text-xs text-kumi-fg"
            />
          </div>
        )
      })
      .register('task', {
        title: ({ label }) => label,
        icon: <Terminal size={14} />,
        render: ({ tab }) => (
          <div className="p-4 text-xs text-kumi-fg-muted">
            Background job tab: <strong className="text-kumi-fg">{tab.params.label}</strong>
          </div>
        )
      })

    const ctrl = createTabController({ registry })
    ctrl.open({
      id: 'welcome',
      type: 'note',
      title: 'Welcome.md',
      pinned: true,
      params: { body: 'Pinned workspace tab with keepAlive draft preservation.' }
    })
    ctrl.open({
      id: 'design-rfc',
      type: 'note',
      title: 'TabGroup RFC',
      params: { body: 'Right-click a tab, press Shift+F10, or use the trailing ⋯ button.' }
    })
    ctrl.open({
      id: 'preview-slot',
      type: 'note',
      title: 'Quick Preview',
      preview: true,
      params: { body: 'Italic preview slot — double-click the tab or mark dirty to promote.' }
    })
    ctrl.open({
      id: 'build-job',
      type: 'task',
      title: 'Verify Pack',
      status: 'running',
      params: { label: 'Running multi-sandbox pack verification' }
    })
    return ctrl
  }, [])

  const modalController = useMemo(() => {
    const registry = createTabRegistry<DemoTabMap>().register('note', {
      title: 'Article',
      icon: <Sparkles size={14} />,
      render: ({ tab }) => (
        <div className="p-4 text-xs">
          <h4 className="text-sm font-semibold text-kumi-fg">{tab.title}</h4>
          <p className="mt-2 text-kumi-fg-muted">{tab.params.body}</p>
        </div>
      )
    })
    const ctrl = createTabController({ registry })
    ctrl.open({
      id: 'modal-1',
      type: 'note',
      title: 'Release Notes',
      params: {
        body: 'Single tab hides the bar (barVisibility="multiple"). Open a second tab to reveal the chrome tab strip!'
      }
    })
    return ctrl
  }, [])

  const openDesktopTab = () => {
    const next = counter
    setCounter((c) => c + 1)
    desktopController.open({
      id: `doc-${next}`,
      type: 'note',
      title: `Untitled-${next}.md`,
      params: { body: `Dynamically opened tab #${next}.` }
    })
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface p-2.5 text-xs">
        <div className="flex items-center gap-1">
          {(
            [
              ['desktop', 'A. Desktop Titlebar'],
              ['modal', 'B. WeChat Modal'],
              ['ide', 'C. Narrow Side-Panel IDE']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setScenario(id)}
              className={`rounded-kumi-sm border px-2.5 py-1 text-xs ${
                scenario === id
                  ? 'border-kumi-accent bg-kumi-accent text-kumi-accent-fg'
                  : 'border-kumi-border bg-kumi-surface-subtle text-kumi-fg hover:bg-kumi-surface-hover'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1 text-kumi-fg-muted">
            <input
              type="checkbox"
              checked={contextMenuEnabled}
              onChange={(e) => setContextMenuEnabled(e.target.checked)}
            />
            contextMenu
          </label>
          <label className="inline-flex items-center gap-1 text-kumi-fg-muted">
            actionsButton:
            <select
              value={actionsButton}
              onChange={(e) => {
                // Why: Select options are strictly the three TabActionsButtonMode literal values.
                setActionsButton(e.target.value as TabActionsButtonMode)
              }}
              className="rounded-kumi-sm border border-kumi-border bg-kumi-surface px-1.5 py-0.5 text-kumi-fg"
            >
              <option value="auto">auto</option>
              <option value="always">always</option>
              <option value="never">never</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1 text-kumi-fg-muted">
            closeButton:
            <select
              aria-label="closeButtonVisibility"
              value={closeButtonVisibility}
              onChange={(e) => {
                // Why: Select options are strictly the four TabCloseButtonVisibility literal values.
                setCloseButtonVisibility(e.target.value as TabCloseButtonVisibility)
              }}
              className="rounded-kumi-sm border border-kumi-border bg-kumi-surface px-1.5 py-0.5 text-kumi-fg"
            >
              <option value="auto">auto</option>
              <option value="always">always</option>
              <option value="active">active</option>
              <option value="hover">hover</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1 text-kumi-fg-muted">
            <input
              type="checkbox"
              checked={enableDnd}
              onChange={(e) => setEnableDnd(e.target.checked)}
            />
            DnD (@dnd-kit)
          </label>
          <label className="inline-flex items-center gap-1 text-kumi-fg-muted">
            <input
              type="checkbox"
              checked={loadingOverlay}
              onChange={(e) => setLoadingOverlay(e.target.checked)}
            />
            loadingOverlay
          </label>
        </div>
      </div>

      {scenario === 'desktop' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface shadow-kumi-sm">
          <TabGroupDndProvider>
            <TabGroup.Root controller={desktopController}>
              <div className="border-b border-kumi-border bg-kumi-surface-subtle">
                {enableDnd ? (
                  <SortableTabBar
                    variant="pill"
                    windowDragRegion
                    contextMenu={contextMenuEnabled}
                    actionsButton={actionsButton}
                    closeButtonVisibility={closeButtonVisibility}
                    onNewTab={openDesktopTab}
                    leading={
                      <span className="px-2 text-[11px] font-semibold tracking-wide text-kumi-fg-muted">
                        KUMI
                      </span>
                    }
                    inlineTrailing={
                      <button
                        type="button"
                        aria-label="New tab"
                        onClick={openDesktopTab}
                        className="kumi-icon-btn"
                      >
                        <Plus size={14} />
                      </button>
                    }
                  />
                ) : (
                  <TabGroup.Bar
                    variant="pill"
                    windowDragRegion
                    contextMenu={contextMenuEnabled}
                    actionsButton={actionsButton}
                    closeButtonVisibility={closeButtonVisibility}
                    onNewTab={openDesktopTab}
                    leading={
                      <span className="px-2 text-[11px] font-semibold tracking-wide text-kumi-fg-muted">
                        KUMI
                      </span>
                    }
                    inlineTrailing={
                      <button
                        type="button"
                        aria-label="New tab"
                        onClick={openDesktopTab}
                        className="kumi-icon-btn"
                      >
                        <Plus size={14} />
                      </button>
                    }
                  />
                )}
              </div>
              <div className="flex min-h-0 flex-1">
                <aside className="w-40 shrink-0 border-r border-kumi-border bg-kumi-surface-subtle p-3 text-xs text-kumi-fg-muted">
                  Detached Sidebar outside <code>TabGroup.Bar</code> &amp;{' '}
                  <code>TabGroup.Viewport</code>.
                </aside>
                <TabGroup.Viewport
                  keepAlive
                  loadingOverlay={loadingOverlay}
                  className="min-w-0 flex-1"
                />
              </div>
            </TabGroup.Root>
          </TabGroupDndProvider>
        </div>
      ) : null}

      {scenario === 'modal' ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-kumi-lg border border-kumi-border bg-kumi-surface-subtle p-6">
          {modalOpen ? (
            <div className="flex h-80 w-full max-w-xl flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface shadow-kumi-md">
              <div className="flex items-center justify-between border-b border-kumi-border px-3 py-2 text-xs">
                <span className="font-medium text-kumi-fg">
                  WeChat-Style Multi-Tab Modal (barVisibility=&quot;multiple&quot;)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next = counter
                    setCounter((c) => c + 1)
                    modalController.open({
                      id: `modal-${next}`,
                      type: 'note',
                      title: `Article #${next}`,
                      params: {
                        body: `Opened second/additional tab #${next}; close all tabs to fire onEmpty.`
                      }
                    })
                  }}
                  className="rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 text-kumi-fg hover:bg-kumi-surface-hover"
                >
                  + Open Tab
                </button>
              </div>
              <TabGroup
                controller={modalController}
                variant="chrome"
                barVisibility="multiple"
                contextMenu={contextMenuEnabled}
                actionsButton={actionsButton}
                closeButtonVisibility={closeButtonVisibility}
                onEmpty={() => {
                  setModalOpen(false)
                  setModalEmptyNotice(true)
                }}
                className="min-h-0 flex-1"
              />
            </div>
          ) : (
            <div className="space-y-2 text-center text-xs">
              <p className="text-kumi-fg">
                {modalEmptyNotice
                  ? 'onEmpty edge trigger fired when the last tab closed!'
                  : 'Modal closed.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  modalController.open({
                    id: 'modal-1',
                    type: 'note',
                    title: 'Release Notes',
                    params: { body: 'Reopened modal with a single tab (tab bar hidden again).' }
                  })
                  setModalEmptyNotice(false)
                  setModalOpen(true)
                }}
                className="rounded-kumi-sm bg-kumi-accent px-3 py-1.5 text-kumi-accent-fg"
              >
                Reopen Modal
              </button>
            </div>
          )}
        </div>
      ) : null}

      {scenario === 'ide' ? (
        <div className="flex min-h-0 flex-1 items-stretch justify-center rounded-kumi-lg border border-kumi-border bg-kumi-surface-subtle p-4">
          <KumiProvider
            density="compact"
            className="flex h-full w-full max-w-md flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface shadow-kumi-sm"
          >
            <TabGroup
              controller={desktopController}
              variant="underline"
              size="sm"
              overflowMode="shrink"
              pinnedCompact
              keepAlive
              loadingOverlay={loadingOverlay}
              contextMenu={contextMenuEnabled}
              actionsButton={actionsButton}
              closeButtonVisibility={closeButtonVisibility}
              onNewTab={openDesktopTab}
              className="min-h-0 flex-1"
            />
          </KumiProvider>
        </div>
      ) : null}
    </div>
  )
}
