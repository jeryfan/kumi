// Route #/docs: Knowledge Browser — Notion/Arc-style full-page multi-tab workspace built on TabbedWorkbench, scrollable TabGroup, and floating Content cards (playground-only).
import { Content } from '@jeryfan/kumi/content'
import {
  createTabController,
  createTabRegistry,
  TabGroup,
  type TabItem,
  type TabMenuItem
} from '@jeryfan/kumi/tab-group'
import { SortableTabBar, TabGroupDndProvider } from '@jeryfan/kumi/tab-group/dnd'
import { FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import { TabbedWorkbench, WorkbenchCanvas, WorkbenchTopBar } from '@jeryfan/kumi/workbench'
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  EllipsisVertical,
  FilePenLine,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Home,
  Plus,
  Presentation
} from 'lucide-react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { getPlaygroundViewerRegistry } from '../createPlaygroundRegistry.js'
import { subscribeOwnedCollection, writeOwnedDocument } from '../firebase.js'
import { NoteEditorView } from '../NoteEditorView.js'
import { useStudioSettings } from '../studioSettings.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import { usePlaygroundWorkspace } from '../workspaceContext.js'
import {
  downloadWorkspaceResource,
  renderWorkspaceFileIcon,
  type WorkspaceFile
} from '../workspaceFiles.js'

interface StoredWikiPage {
  readonly id: string
  readonly ownerId: string
  readonly title: string
  readonly category: string
  readonly content: string
  readonly starred?: boolean
  readonly updatedBy?: string
  readonly updatedAt: string
}

interface DocsTabMap {
  home: undefined
  doc: { readonly fileId: string; readonly extension?: string; readonly editable?: boolean }
  resource: { readonly resource: ViewerResource }
}

const DOCS_TAB_REGISTRY = createTabRegistry<DocsTabMap>()
  .register('home', {
    title: 'Wiki Home',
    icon: () => <Home size={13} className="text-kumi-ring" />,
    render: () => undefined
  })
  .register('doc', {
    title: 'Document',
    icon: (params) => renderWorkspaceFileIcon(params.extension, params.editable, 13),
    render: () => undefined
  })
  .register('resource', {
    title: (params) => params.resource.name,
    icon: (params) => renderWorkspaceFileIcon(params.resource.extension, false, 13),
    render: () => undefined
  })

const FEATURED_DOCS = [
  { fileId: 'file-product-roadmap', category: 'Strategy' },
  { fileId: 'file-design-spec', category: 'Design System' },
  { fileId: 'file-weekly-sync', category: 'Operations' },
  { fileId: 'file-system-flow', category: 'Architecture' },
  { fileId: 'file-analysis-ipynb', category: 'Analytics' },
  { fileId: 'file-kumi-spec', category: 'Specification' }
] as const

const OKR_CARDS = [
  { label: 'Q2 Delivery Progress', metric: '86%', progress: 86 },
  { label: 'Knowledge Base Coverage', metric: '14 Docs', progress: 78 },
  { label: 'Cold Render Latency', metric: '54 ms', progress: 94 }
] as const

export function KnowledgeBrowserApp(): ReactNode {
  const { user } = useWorkspaceAuth()
  const { settings } = useStudioSettings()
  const {
    files,
    filesById,
    noteContents,
    noteDrafts,
    starredIds,
    onDraftChange,
    onSaveNote,
    onToggleStar,
    onCreateNote
  } = usePlaygroundWorkspace()
  const search = useSearch({ from: '/docs' })
  const navigate = useNavigate({ from: '/docs' })
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])
  const resourceCounterRef = useRef(1)
  const initialTabParamRef = useRef(search.tab)

  useEffect(() => {
    if (!user) return
    return subscribeOwnedCollection<StoredWikiPage>(
      'wiki_pages',
      user.uid,
      (pages) => {
        for (const page of pages) {
          if (filesById.has(page.id) && typeof page.content === 'string') {
            onSaveNote(page.id, page.content)
          }
        }
      },
      () => {
        // Why: subscribeOwnedCollection logs structured errors; local wiki remains usable.
      }
    )
  }, [filesById, onSaveNote, user])

  const handleSaveWikiPage = useCallback(
    (fileId: string, content: string) => {
      onSaveNote(fileId, content)
      if (!user) return
      const file = filesById.get(fileId)
      const featured = FEATURED_DOCS.find((entry) => entry.fileId === fileId)
      void writeOwnedDocument('wiki_pages', fileId, user.uid, {
        title: file?.name ?? fileId,
        category: featured?.category ?? 'Knowledge',
        content,
        starred: starredIds.has(fileId),
        updatedBy: user.displayName || 'Workspace Member',
        updatedAt: new Date().toISOString()
      }).catch(() => {
        // Why: writeOwnedDocument logs structured Firestore errors.
      })
    },
    [filesById, onSaveNote, starredIds, user]
  )

  const handleToggleWikiStar = useCallback(
    (fileId: string) => {
      const nextStarred = !starredIds.has(fileId)
      onToggleStar(fileId)
      if (!user) return
      const file = filesById.get(fileId)
      if (!file) return
      const featured = FEATURED_DOCS.find((entry) => entry.fileId === fileId)
      const content =
        noteContents[fileId] ??
        (file.resource.source.kind === 'text' ? file.resource.source.text : '')
      void writeOwnedDocument('wiki_pages', fileId, user.uid, {
        title: file.name,
        category: featured?.category ?? 'Knowledge',
        content,
        starred: nextStarred,
        updatedBy: user.displayName || 'Workspace Member',
        updatedAt: new Date().toISOString()
      }).catch(() => {
        // Why: writeOwnedDocument logs structured Firestore errors.
      })
    },
    [filesById, noteContents, onToggleStar, starredIds, user]
  )

  const controller = useMemo(
    () =>
      createTabController<DocsTabMap>({
        registry: DOCS_TAB_REGISTRY,
        allowCloseLast: false,
        initialTabs: [
          {
            id: 'docs-home',
            type: 'home',
            title: 'Wiki Home',
            pinned: true,
            closable: false,
            icon: <Home size={13} className="text-kumi-ring" />,
            params: undefined
          },
          {
            id: 'docs-file:file-product-roadmap',
            type: 'doc',
            title: 'Product Roadmap.md',
            icon: renderWorkspaceFileIcon('md', true, 13),
            params: { fileId: 'file-product-roadmap', extension: 'md', editable: true }
          },
          {
            id: 'docs-file:file-design-spec',
            type: 'doc',
            title: 'Design Spec.md',
            icon: renderWorkspaceFileIcon('md', true, 13),
            params: { fileId: 'file-design-spec', extension: 'md', editable: true }
          },
          {
            id: 'docs-file:file-system-flow',
            type: 'doc',
            title: 'system-flow.mmd',
            icon: renderWorkspaceFileIcon('mmd', false, 13),
            params: { fileId: 'file-system-flow', extension: 'mmd', editable: false }
          },
          {
            id: 'docs-file:file-analysis-ipynb',
            type: 'doc',
            title: 'analysis.ipynb',
            icon: renderWorkspaceFileIcon('ipynb', false, 13),
            params: { fileId: 'file-analysis-ipynb', extension: 'ipynb', editable: false }
          }
        ],
        initialActiveId: 'docs-home'
      }),
    []
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )

  useEffect(() => {
    const requested = initialTabParamRef.current
    if (!requested) return
    initialTabParamRef.current = undefined
    const file = filesById.get(requested)
    if (file) {
      controller.open({
        id: `docs-file:${file.id}`,
        type: 'doc',
        title: file.name,
        params: { fileId: file.id, extension: file.extension, editable: file.editable }
      })
    }
  }, [controller, filesById])

  useEffect(() => {
    const latest = controller.getSnapshot()
    const active = latest.tabs.find((t) => t.id === latest.activeId)
    const nextTabParam =
      active?.type === 'doc'
        ? (active.params as Partial<DocsTabMap['doc']> | undefined)?.fileId // Why: extracting fileId from active tab params to reflect in URL search.
        : undefined
    if (nextTabParam !== search.tab) {
      void navigate({
        search: { tab: nextTabParam },
        replace: true
      })
    }
  }, [controller, navigate, search.tab, snapshot.activeId, snapshot.tabs])

  const openDocTab = useCallback(
    (file: WorkspaceFile) => {
      controller.open({
        id: `docs-file:${file.id}`,
        type: 'doc',
        title: file.name,
        params: { fileId: file.id, extension: file.extension, editable: file.editable }
      })
    },
    [controller]
  )

  const openResourceTab = useCallback(
    (resource: ViewerResource) => {
      resourceCounterRef.current += 1
      controller.open({
        id: `docs-resource:${resource.id ?? resource.name}:${resourceCounterRef.current}`,
        type: 'resource',
        title: resource.name,
        params: { resource }
      })
    },
    [controller]
  )

  const handleNewBlankNote = useCallback(() => {
    const created = onCreateNote()
    openDocTab(created)
  }, [onCreateNote, openDocTab])

  const newTabMenuItems = useMemo<readonly TabMenuItem[]>(
    () => [
      {
        id: 'new-note',
        label: 'New Blank Page',
        icon: <FilePenLine size={13} />,
        onSelect: handleNewBlankNote
      },
      {
        id: 'open-weekly',
        label: 'Weekly Sync Notes',
        icon: <CalendarClock size={13} />,
        onSelect: () => {
          const f = filesById.get('file-weekly-sync')
          if (f) openDocTab(f)
        }
      },
      { type: 'separator', id: 'sep-docs' },
      {
        id: 'open-spec-pdf',
        label: 'Architecture Spec (PDF)',
        icon: <BookOpen size={13} />,
        onSelect: () => {
          const f = filesById.get('file-kumi-spec')
          if (f) openDocTab(f)
        }
      },
      {
        id: 'open-deck-pptx',
        label: 'Product Deck (PPTX)',
        icon: <Presentation size={13} />,
        onSelect: () => {
          const f = filesById.get('file-kumi-deck')
          if (f) openDocTab(f)
        }
      },
      {
        id: 'open-budget-xlsx',
        label: 'Budget Sheet (XLSX)',
        icon: <FileSpreadsheet size={13} />,
        onSelect: () => {
          const f = filesById.get('file-bundle-budgets')
          if (f) openDocTab(f)
        }
      }
    ],
    [filesById, handleNewBlankNote, openDocTab]
  )

  const renderTabContent = useCallback(
    (tab: TabItem): ReactNode => {
      if (tab.type === 'home') {
        return (
          <div className="h-full overflow-y-auto bg-kumi-surface-subtle/45 px-6 py-8">
            <div className="mx-auto max-w-5xl space-y-8">
              {/* Editorial Hub Hero */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h1 className="text-xl font-semibold tracking-tight text-kumi-fg">
                  Team Wiki & Knowledge Base
                </h1>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleNewBlankNote}
                    className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md bg-kumi-accent px-3.5 text-xs font-medium text-kumi-accent-fg shadow-xs transition-opacity hover:opacity-90"
                  >
                    <Plus size={13} />
                    <span>New Page</span>
                  </button>
                </div>
              </div>

              {/* Headerless Floating OKR Cards built with <Content shadow="md"> */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {OKR_CARDS.map((card) => (
                  <Content
                    key={card.label}
                    surface="default"
                    shadow="md"
                    radius="lg"
                    padding="md"
                    scrollable={false}
                    className="rounded-kumi-lg border border-kumi-border/80"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-kumi-fg-muted">
                        {card.label}
                      </span>
                      <CheckCircle2 size={14} className="text-kumi-ring" />
                    </div>
                    <div className="mt-2 text-2xl font-semibold tracking-tight text-kumi-fg tabular-nums">
                      {card.metric}
                    </div>
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-kumi-surface-subtle">
                      <div
                        className="h-full rounded-full bg-kumi-ring transition-all"
                        style={{ width: `${card.progress}%` }}
                      />
                    </div>
                  </Content>
                ))}
              </div>

              {/* Featured Living Docs Grid */}
              <div>
                <div className="mb-3">
                  <h2 className="text-sm font-semibold text-kumi-fg">Featured Pages & Specs</h2>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {FEATURED_DOCS.map((entry) => {
                    const file = filesById.get(entry.fileId)
                    if (!file) return null
                    return (
                      <Content
                        key={entry.fileId}
                        surface="default"
                        shadow="md"
                        radius="lg"
                        padding="none"
                        scrollable={false}
                        className="group border border-kumi-border/80 transition-all hover:-translate-y-0.5 hover:border-kumi-ring/50"
                      >
                        <button
                          type="button"
                          onClick={() => openDocTab(file)}
                          className="flex h-full w-full flex-col justify-between p-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kumi-ring/60"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg-muted">
                                {renderWorkspaceFileIcon(file.extension, file.editable, 12)}
                                <span>{entry.category}</span>
                              </span>
                              <ArrowRight
                                size={13}
                                className="text-kumi-fg-muted transition-transform group-hover:translate-x-0.5 group-hover:text-kumi-ring"
                              />
                            </div>
                            <div className="mt-3 text-sm font-semibold text-kumi-fg">
                              {file.name}
                            </div>
                          </div>
                        </button>
                      </Content>
                    )
                  })}
                </div>
              </div>

              {/* Quick Open Extra Library Items */}
              <div>
                <div className="mb-2.5 text-xs font-semibold text-kumi-fg-muted">
                  All Workspace Artifacts
                </div>
                <div className="flex flex-wrap gap-2">
                  {files.map((file) => (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => openDocTab(file)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface px-3 py-1.5 text-xs font-medium text-kumi-fg transition-colors hover:border-kumi-ring/50 hover:bg-kumi-surface-hover"
                    >
                      {renderWorkspaceFileIcon(file.extension, file.editable, 13)}
                      <span>{file.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )
      }

      if (tab.type === 'resource') {
        const params = tab.params as DocsTabMap['resource'] | undefined // Why: TabItem.params is typed unknown on union callback.
        if (!params?.resource) return null
        return (
          <FileViewer
            resource={params.resource}
            registry={viewerRegistry}
            toolbar="embedded"
            defaultRailDocked={settings.viewerDefaultRailDocked}
            onDownload={downloadWorkspaceResource}
            onOpenResource={openResourceTab}
            className="h-full w-full rounded-none border-0"
          />
        )
      }

      const params = tab.params as Partial<DocsTabMap['doc']> | undefined // Why: reading doc fileId from TabItem.params.
      const file = params?.fileId ? filesById.get(params.fileId) : undefined
      if (!file) {
        return (
          <div className="flex h-full items-center justify-center text-xs text-kumi-fg-muted">
            Page no longer available.
          </div>
        )
      }

      if (file.editable) {
        const saved =
          noteContents[file.id] ??
          (file.resource.source.kind === 'text' ? file.resource.source.text : '')
        const draft = noteDrafts[file.id] ?? saved
        return (
          <NoteEditorView
            fileId={file.id}
            fileName={file.name}
            savedContent={saved}
            draftContent={draft}
            isStarred={starredIds.has(file.id)}
            onDraftChange={onDraftChange}
            onSave={handleSaveWikiPage}
            onDirtyChange={(dirty) => {
              controller.setDirty(tab.id, dirty)
            }}
            onToggleStar={handleToggleWikiStar}
            onOpenResource={openResourceTab}
          />
        )
      }

      return (
        <FileViewer
          resource={file.resource}
          registry={viewerRegistry}
          toolbar="embedded"
          defaultRailDocked={settings.viewerDefaultRailDocked}
          onDownload={downloadWorkspaceResource}
          onOpenResource={openResourceTab}
          className="h-full w-full rounded-none border-0"
        />
      )
    },
    [
      controller,
      files,
      filesById,
      handleNewBlankNote,
      handleSaveWikiPage,
      handleToggleWikiStar,
      noteContents,
      noteDrafts,
      onDraftChange,
      openDocTab,
      openResourceTab,
      settings.viewerDefaultRailDocked,
      starredIds,
      viewerRegistry
    ]
  )

  const topBarLeading = useMemo(
    () => (
      <div className="flex items-center gap-2">
        <TaskViewBackButton compact />
        <span className="hidden items-center gap-1.5 text-xs font-semibold text-kumi-fg sm:inline-flex">
          <FileText size={14} className="text-kumi-ring" />
          <span>Team Wiki</span>
        </span>
      </div>
    ),
    []
  )

  const topBarTrailing = useMemo(
    () => (
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            const flow = filesById.get('file-system-flow')
            if (flow) openDocTab(flow)
          }}
          title="Architecture Flow"
          aria-label="Open Architecture Flow"
          className="hidden h-7 items-center gap-1 rounded-kumi-md px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg lg:inline-flex"
        >
          <GitBranch size={12} />
          <span>Flow</span>
        </button>
        <AccountStatusButton />
        <QuickThemeControls />
      </div>
    ),
    [filesById, openDocTab]
  )

  const barProps = {
    variant: 'pill' as const,
    size: 'sm' as const,
    overflowMode: 'scroll' as const,
    closeButtonVisibility: settings.tabCloseButtonVisibility,
    contextMenu: settings.tabContextMenu,
    actionsButton: 'auto' as const,
    actionsButtonIcon: <EllipsisVertical size={13} />,
    newTabButton: true,
    newTabMenuItems,
    className: 'h-full w-full'
  }

  const shell = (
    <TabGroup.Root controller={controller} allowCloseLast={false}>
      <TabbedWorkbench
        surface={settings.workbenchSurface}
        className={`h-full ${settings.silkBackdrop ? 'kumi-silk-workbench' : ''}`}
        topBar={
          <WorkbenchTopBar
            leading={topBarLeading}
            center={
              settings.tabEnableDnd ? (
                <SortableTabBar {...barProps} />
              ) : (
                <TabGroup.Bar {...barProps} />
              )
            }
            trailing={topBarTrailing}
          />
        }
      >
        <WorkbenchCanvas className="h-full overflow-hidden">
          <TabGroup.Viewport
            keepAlive
            renderContent={renderTabContent}
            className="min-h-0 flex-1"
          />
        </WorkbenchCanvas>
      </TabbedWorkbench>
    </TabGroup.Root>
  )

  return (
    <div className="h-full w-full overflow-hidden">
      {settings.tabEnableDnd ? <TabGroupDndProvider>{shell}</TabGroupDndProvider> : shell}
    </div>
  )
}
