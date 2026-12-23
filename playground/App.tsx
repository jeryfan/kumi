// Kumi Playground — General-purpose full-page tabbed desktop/web workbench with WeCom/WeChat-style Pop-out Multi-Tab Window and 8 curated themes (playground-only).
import { KumiProvider, type KumiStyle } from '@jeryfan/kumi'
import {
  createTabController,
  createTabRegistry,
  TabGroup,
  type TabItem,
  type TabMenuItem
} from '@jeryfan/kumi/tab-group'
import { SortableTabBar, TabGroupDndProvider } from '@jeryfan/kumi/tab-group/dnd'
import {
  getThemePreset,
  getThemePresetVariables,
  KUMI_THEME_PRESET_IDS
} from '@jeryfan/kumi/themes'
import { FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import { TabbedWorkbench, WorkbenchCanvas, WorkbenchTopBar } from '@jeryfan/kumi/workbench'
import {
  Boxes,
  FilePenLine,
  FileText,
  FolderOpen,
  LayoutDashboard,
  Moon,
  Palette,
  PanelLeft,
  PictureInPicture2,
  Presentation,
  RotateCcw,
  Sun,
  Upload
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type DragEvent,
  type ReactNode
} from 'react'
import { ComponentsPage } from './ComponentsPage.js'
import { getPlaygroundViewerRegistry } from './createPlaygroundRegistry.js'
import { DocumentsPage } from './DocumentsPage.js'
import { NoteEditorView } from './NoteEditorView.js'
import { createPopoutTabController, PopoutTabWindow } from './PopoutTabWindow.js'
import { SidebarAppPage } from './SidebarAppPage.js'
import {
  DEFAULT_STUDIO_SETTINGS,
  loadPersistedSettings,
  persistSettings,
  StudioSettingsProvider,
  useSystemDarkMode,
  type StudioSettings,
  type StudioSettingsContextValue
} from './studioSettings.js'
import { ThemeStudioPage } from './ThemeStudioPage.js'
import {
  createInitialWorkspaceFiles,
  createNewNoteFile,
  downloadWorkspaceResource,
  importLocalFiles,
  renderWorkspaceFileIcon,
  type WorkspaceFile
} from './workspaceFiles.js'
import { WorkspacePage } from './WorkspacePage.js'

type BuiltinPageId = 'workspace' | 'documents' | 'sidebar-app' | 'components' | 'themes'

interface MainTabMap {
  page: { readonly pageId: BuiltinPageId }
  note: { readonly fileId: string }
  doc: { readonly fileId: string; readonly extension?: string }
}

interface BuiltinPageSpec {
  readonly id: BuiltinPageId
  readonly title: string
  readonly pinned?: boolean
  readonly icon: ReactNode
}

const BUILTIN_PAGES: readonly BuiltinPageSpec[] = [
  {
    id: 'workspace',
    title: 'Workspace',
    pinned: true,
    icon: <LayoutDashboard size={13} className="text-kumi-ring" />
  },
  {
    id: 'documents',
    title: 'Documents',
    icon: <FolderOpen size={13} className="text-kumi-warning/85" />
  },
  {
    id: 'sidebar-app',
    title: 'Sidebar App',
    icon: <PanelLeft size={13} className="text-kumi-info/85" />
  },
  {
    id: 'components',
    title: 'Components',
    icon: <Boxes size={13} className="text-kumi-success/85" />
  },
  {
    id: 'themes',
    title: 'Themes',
    icon: <Palette size={13} className="text-kumi-ring" />
  }
]

const MAIN_TAB_REGISTRY = createTabRegistry<MainTabMap>()
  .register('page', {
    title: (params) => BUILTIN_PAGES.find((p) => p.id === params.pageId)?.title ?? 'Page',
    icon: (params) => BUILTIN_PAGES.find((p) => p.id === params.pageId)?.icon ?? null,
    render: () => undefined
  })
  .register('note', {
    title: 'Quick Note',
    icon: () => <FilePenLine size={13} className="text-kumi-ring" />,
    render: () => undefined
  })
  .register('doc', {
    title: 'Document',
    icon: (params) => renderWorkspaceFileIcon(params.extension, false, 13),
    render: () => undefined
  })

function isOsFileDrag(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false
  const types = Array.from(dataTransfer.types)
  return types.includes('Files') && !types.includes('application/x-kumi-file')
}

function createInitialNoteContents(
  files: readonly WorkspaceFile[]
): Readonly<Record<string, string>> {
  const map: Record<string, string> = {}
  for (const file of files) {
    if (file.editable && file.resource.source.kind === 'text') {
      map[file.id] = file.resource.source.text
    }
  }
  return map
}

export function App(): ReactNode {
  const [settings, setSettings] = useState<StudioSettings>(loadPersistedSettings)
  const systemDark = useSystemDarkMode()
  const resolvedTheme =
    settings.themeMode === 'system' ? (systemDark ? 'dark' : 'light') : settings.themeMode

  useEffect(() => {
    persistSettings(settings)
  }, [settings])

  const updateSettings = useCallback((patch: Partial<StudioSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }))
  }, [])

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_STUDIO_SETTINGS)
  }, [])

  // Shared document catalog & editable Markdown state across Workspace, Documents, and Pop-out Window.
  const [files, setFiles] = useState<readonly WorkspaceFile[]>(() => createInitialWorkspaceFiles())
  const [noteContents, setNoteContents] = useState<Readonly<Record<string, string>>>(() =>
    createInitialNoteContents(createInitialWorkspaceFiles())
  )
  const [noteDrafts, setNoteDrafts] = useState<Readonly<Record<string, string>>>({})
  const [starredIds, setStarredIds] = useState<ReadonlySet<string>>(
    () => new Set(['file-product-roadmap', 'file-kumi-deck'])
  )
  const [activeDocFileId, setActiveDocFileId] = useState<string | null>('file-kumi-deck')
  const [activeArchiveResource, setActiveArchiveResource] = useState<ViewerResource | null>(null)
  const [recentFileIds, setRecentFileIds] = useState<readonly string[]>([
    'file-kumi-deck',
    'file-product-roadmap',
    'file-bundle-budgets',
    'file-kumi-spec'
  ])

  const [popoutOpen, setPopoutOpen] = useState(false)
  const [osDropActive, setOsDropActive] = useState(false)
  const osDragDepthRef = useRef(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const [mainTabController] = useState(() =>
    createTabController<MainTabMap>({
      registry: MAIN_TAB_REGISTRY,
      allowCloseLast: false,
      initialTabs: BUILTIN_PAGES.map((page) => ({
        id: `page:${page.id}`,
        type: 'page',
        title: page.title,
        pinned: page.pinned,
        icon: page.icon,
        params: { pageId: page.id }
      })),
      initialActiveId: 'page:workspace'
    })
  )

  const [popoutController] = useState(() => createPopoutTabController())

  const mainTabSnapshot = useSyncExternalStore(
    mainTabController.subscribe,
    mainTabController.getSnapshot,
    mainTabController.getServerSnapshot
  )

  const popoutSnapshot = useSyncExternalStore(
    popoutController.subscribe,
    popoutController.getSnapshot,
    popoutController.getServerSnapshot
  )

  const filesById = useMemo(() => {
    const map = new Map<string, WorkspaceFile>()
    for (const file of files) {
      map.set(file.id, file)
    }
    return map
  }, [files])

  const dirtyFileIds = useMemo(() => {
    const dirty = new Set<string>()
    for (const [fileId, draft] of Object.entries(noteDrafts)) {
      const saved = noteContents[fileId] ?? ''
      if (draft !== saved) {
        dirty.add(fileId)
      }
    }
    return dirty
  }, [noteContents, noteDrafts])

  const openBuiltinPage = useCallback(
    (pageId: BuiltinPageId) => {
      const tabId = `page:${pageId}`
      const existing = mainTabController.getSnapshot().tabs.find((t) => t.id === tabId)
      if (existing) {
        mainTabController.activate(existing.id)
        return
      }
      const spec = BUILTIN_PAGES.find((p) => p.id === pageId)
      if (!spec) return
      mainTabController.open({
        id: tabId,
        type: 'page',
        title: spec.title,
        pinned: spec.pinned,
        params: { pageId }
      })
    },
    [mainTabController]
  )

  const recordRecentFile = useCallback((fileId: string) => {
    setRecentFileIds((prev) => [fileId, ...prev.filter((id) => id !== fileId)].slice(0, 12))
  }, [])

  const handleSelectDocumentFile = useCallback(
    (fileId: string) => {
      setActiveDocFileId(fileId)
      setActiveArchiveResource(null)
      recordRecentFile(fileId)
    },
    [recordRecentFile]
  )

  const handleDraftChange = useCallback((fileId: string, nextContent: string) => {
    setNoteDrafts((prev) => ({ ...prev, [fileId]: nextContent }))
  }, [])

  const handleSaveNote = useCallback((fileId: string, content: string) => {
    setNoteContents((prev) => ({ ...prev, [fileId]: content }))
    setNoteDrafts((prev) => ({ ...prev, [fileId]: content }))
    setFiles((prev) =>
      prev.map((file) =>
        file.id === fileId
          ? {
              ...file,
              searchableText: content,
              resource: {
                ...file.resource,
                source: { kind: 'text', text: content }
              }
            }
          : file
      )
    )
  }, [])

  const handleToggleStar = useCallback((fileId: string) => {
    setStarredIds((prev) => {
      const next = new Set(prev)
      if (next.has(fileId)) {
        next.delete(fileId)
      } else {
        next.add(fileId)
      }
      return next
    })
  }, [])

  const handleCreateNote = useCallback(
    (options?: { readonly openAsTopTab?: boolean; readonly initialText?: string }) => {
      const { file, initialContent } = createNewNoteFile(files)
      const content = options?.initialText ?? initialContent
      const hydrated: WorkspaceFile = {
        ...file,
        searchableText: content,
        resource: { ...file.resource, source: { kind: 'text', text: content } }
      }
      setFiles((prev) => [hydrated, ...prev])
      setNoteContents((prev) => ({ ...prev, [hydrated.id]: content }))
      setNoteDrafts((prev) => ({ ...prev, [hydrated.id]: content }))
      recordRecentFile(hydrated.id)

      if (options?.openAsTopTab) {
        mainTabController.open({
          id: `note:${hydrated.id}`,
          type: 'note',
          title: hydrated.name,
          params: { fileId: hydrated.id }
        })
      } else {
        setActiveDocFileId(hydrated.id)
        setActiveArchiveResource(null)
        openBuiltinPage('documents')
      }
    },
    [files, mainTabController, openBuiltinPage, recordRecentFile]
  )

  const handleImportFileList = useCallback(
    async (fileList: FileList | readonly File[]) => {
      const imported = await importLocalFiles(fileList)
      if (imported.length === 0) return
      setFiles((prev) => [...imported, ...prev])
      setNoteContents((prev) => {
        const next = { ...prev }
        for (const item of imported) {
          if (item.editable && item.resource.source.kind === 'text') {
            next[item.id] = item.resource.source.text
          }
        }
        return next
      })
      const first = imported[0]
      if (first) {
        setActiveDocFileId(first.id)
        setActiveArchiveResource(null)
        recordRecentFile(first.id)
        openBuiltinPage('documents')
      }
    },
    [openBuiltinPage, recordRecentFile]
  )

  const triggerImportPicker = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const handleFileInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (event.target.files && event.target.files.length > 0) {
        void handleImportFileList(event.target.files)
      }
      event.target.value = ''
    },
    [handleImportFileList]
  )

  // Pop-out Multi-Tab Window handoff helpers (WeCom / WeChat-style floating sub-window).
  const openFileInPopout = useCallback(
    (fileId: string) => {
      const file = filesById.get(fileId)
      if (!file) return
      const tabId = `popout-file:${file.id}`
      const existing = popoutController.getSnapshot().tabs.find((t) => t.id === tabId)
      if (existing) {
        popoutController.activate(existing.id)
      } else {
        popoutController.open({
          id: tabId,
          type: 'file',
          title: file.name,
          params: { fileId: file.id, extension: file.extension, editable: file.editable }
        })
      }
      setPopoutOpen(true)
    },
    [filesById, popoutController]
  )

  const openResourceInPopout = useCallback(
    (resource: ViewerResource) => {
      const tabId = `popout-res:${resource.id ?? resource.name}`
      const existing = popoutController.getSnapshot().tabs.find((t) => t.id === tabId)
      if (existing) {
        popoutController.activate(existing.id)
      } else {
        popoutController.open({
          id: tabId,
          type: 'resource',
          title: resource.name,
          params: { resource }
        })
      }
      setPopoutOpen(true)
    },
    [popoutController]
  )

  const openDocumentAsTopTab = useCallback(
    (fileId: string) => {
      const file = filesById.get(fileId)
      if (!file) return
      const tabId = `doc:${file.id}`
      const existing = mainTabController.getSnapshot().tabs.find((t) => t.id === tabId)
      if (existing) {
        mainTabController.activate(existing.id)
        return
      }
      mainTabController.open({
        id: tabId,
        type: 'doc',
        title: file.name,
        params: { fileId: file.id, extension: file.extension }
      })
    },
    [filesById, mainTabController]
  )

  const cycleThemePreset = useCallback(() => {
    const idx = KUMI_THEME_PRESET_IDS.indexOf(settings.themePreset)
    const nextPreset = KUMI_THEME_PRESET_IDS[(idx + 1) % KUMI_THEME_PRESET_IDS.length] ?? 'neutral'
    updateSettings({ themePreset: nextPreset })
  }, [settings.themePreset, updateSettings])

  // Root OS file drag-and-drop handlers.
  const handleRootDragEnter = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!isOsFileDrag(event.dataTransfer)) return
    event.preventDefault()
    osDragDepthRef.current += 1
    setOsDropActive(true)
  }, [])

  const handleRootDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!isOsFileDrag(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }, [])

  const handleRootDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!isOsFileDrag(event.dataTransfer)) return
    osDragDepthRef.current = Math.max(0, osDragDepthRef.current - 1)
    if (osDragDepthRef.current === 0) {
      setOsDropActive(false)
    }
  }, [])

  const handleRootDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!isOsFileDrag(event.dataTransfer)) return
      event.preventDefault()
      osDragDepthRef.current = 0
      setOsDropActive(false)
      if (event.dataTransfer.files.length > 0) {
        void handleImportFileList(event.dataTransfer.files)
      }
    },
    [handleImportFileList]
  )

  const activePreset = getThemePreset(settings.themePreset)
  const providerStyle = useMemo<KumiStyle>(() => {
    const presetVars = settings.shadcnBridge
      ? {}
      : getThemePresetVariables(settings.themePreset, resolvedTheme)
    return {
      ...presetVars,
      // Custom playground CSS variable consumed by .kumi-silk-workbench in playground.css.
      ['--kumi-playground-backdrop' as keyof KumiStyle]: activePreset.backdrop[resolvedTheme] // Why: CSSProperties index signature does not declare app-local CSS custom properties outside KumiThemeVariables.
    }
  }, [activePreset.backdrop, resolvedTheme, settings.shadcnBridge, settings.themePreset])

  const settingsContextValue = useMemo<StudioSettingsContextValue>(
    () => ({
      settings,
      resolvedTheme,
      updateSettings,
      resetSettings,
      openThemeStudio: () => openBuiltinPage('themes')
    }),
    [openBuiltinPage, resetSettings, resolvedTheme, settings, updateSettings]
  )

  const newTabMenuItems = useMemo<readonly TabMenuItem[]>(() => {
    const openIds = new Set(mainTabSnapshot.tabs.map((t) => t.id))
    const closedPages = BUILTIN_PAGES.filter((page) => !openIds.has(`page:${page.id}`))

    const items: TabMenuItem[] = [
      {
        id: 'new-top-note',
        label: 'New Full-Page Note',
        icon: <FilePenLine size={13} />,
        onSelect: () => handleCreateNote({ openAsTopTab: true })
      },
      {
        id: 'new-top-popout',
        label: 'Open Pop-out Multi-Tab Window',
        icon: <PictureInPicture2 size={13} />,
        onSelect: () => setPopoutOpen(true)
      },
      { type: 'separator', id: 'new-sep-docs' },
      {
        id: 'new-top-deck',
        label: 'Open Product Deck Tab (.pptx)',
        icon: <Presentation size={13} />,
        onSelect: () => openDocumentAsTopTab('file-kumi-deck')
      },
      {
        id: 'new-top-spec',
        label: 'Open Architecture Spec Tab (.pdf)',
        icon: <FileText size={13} />,
        onSelect: () => openDocumentAsTopTab('file-kumi-spec')
      },
      {
        id: 'new-top-import',
        label: 'Open Local File…',
        icon: <Upload size={13} />,
        onSelect: triggerImportPicker
      }
    ]

    if (closedPages.length > 0) {
      items.push({ type: 'separator', id: 'new-sep-restore' })
      for (const page of closedPages) {
        items.push({
          id: `reopen-page-${page.id}`,
          label: `Reopen ${page.title}`,
          icon: <RotateCcw size={12} />,
          onSelect: () => openBuiltinPage(page.id)
        })
      }
    }

    return items
  }, [
    handleCreateNote,
    mainTabSnapshot.tabs,
    openBuiltinPage,
    openDocumentAsTopTab,
    triggerImportPicker
  ])

  const renderMainTabContent = useCallback(
    (tab: TabItem<unknown>): ReactNode => {
      if (tab.type === 'page') {
        const params = tab.params as MainTabMap['page'] | undefined // Why: TabGroup.Viewport erases TParams to unknown across the controller handle.
        const pageId = params?.pageId ?? 'workspace'

        switch (pageId) {
          case 'workspace':
            return (
              <WorkspacePage
                files={files}
                filesById={filesById}
                noteContents={noteContents}
                noteDrafts={noteDrafts}
                starredIds={starredIds}
                viewerDefaultRailDocked={settings.viewerDefaultRailDocked}
                onDraftChange={handleDraftChange}
                onSaveNote={handleSaveNote}
                onToggleStar={handleToggleStar}
                onImportFiles={(dropped) => {
                  void handleImportFileList(dropped)
                }}
                onOpenDocuments={() => openBuiltinPage('documents')}
                onPopoutFile={openFileInPopout}
                onPopoutResource={openResourceInPopout}
                onOpenPopoutWindow={() => setPopoutOpen(true)}
              />
            )
          case 'documents':
            return (
              <DocumentsPage
                files={files}
                filesById={filesById}
                activeFileId={activeDocFileId}
                activeArchiveResource={activeArchiveResource}
                noteContents={noteContents}
                noteDrafts={noteDrafts}
                dirtyFileIds={dirtyFileIds}
                starredIds={starredIds}
                recentFileIds={recentFileIds}
                viewerDefaultRailDocked={settings.viewerDefaultRailDocked}
                onSelectFile={handleSelectDocumentFile}
                onSelectArchiveResource={setActiveArchiveResource}
                onNewNote={() => handleCreateNote()}
                onTriggerImportPicker={triggerImportPicker}
                onImportFiles={(dropped) => {
                  void handleImportFileList(dropped)
                }}
                onDraftChange={handleDraftChange}
                onSaveNote={handleSaveNote}
                onToggleStar={handleToggleStar}
                onCreateNoteFromScratchpad={(text) => handleCreateNote({ initialText: text })}
                onPopoutFile={openFileInPopout}
                onPopoutResource={openResourceInPopout}
              />
            )
          case 'sidebar-app':
            return <SidebarAppPage filesById={filesById} onPopoutFile={openFileInPopout} />
          case 'components':
            return <ComponentsPage />
          case 'themes':
            return <ThemeStudioPage />
        }
      }

      if (tab.type === 'note') {
        const params = tab.params as MainTabMap['note'] | undefined // Why: TabGroup.Viewport erases TParams to unknown across the controller handle.
        const file = params ? filesById.get(params.fileId) : undefined
        if (!file) return null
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
            onDraftChange={handleDraftChange}
            onSave={handleSaveNote}
            onDirtyChange={(dirty) => mainTabController.setDirty(tab.id, dirty)}
            onToggleStar={handleToggleStar}
            onOpenResource={openResourceInPopout}
          />
        )
      }

      if (tab.type === 'doc') {
        const params = tab.params as MainTabMap['doc'] | undefined // Why: TabGroup.Viewport erases TParams to unknown across the controller handle.
        const file = params ? filesById.get(params.fileId) : undefined
        if (!file) return null
        return (
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-10 flex-shrink-0 items-center justify-between border-b border-kumi-border bg-kumi-surface px-3.5">
              <div className="flex min-w-0 items-center gap-2">
                {renderWorkspaceFileIcon(file.extension, file.editable, 14)}
                <span className="truncate text-xs font-semibold text-kumi-fg">{file.name}</span>
              </div>
              <button
                type="button"
                onClick={() => openFileInPopout(file.id)}
                className="inline-flex h-7 items-center gap-1.5 rounded-kumi-sm border border-kumi-ring/45 bg-kumi-ring/8 px-2.5 text-[11px] font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/14"
              >
                <PictureInPicture2 size={12} className="text-kumi-ring" />
                <span>Move to Pop-out Window</span>
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <FileViewer
                resource={file.resource}
                registry={viewerRegistry}
                toolbar="embedded"
                defaultRailDocked={settings.viewerDefaultRailDocked}
                onDownload={(resource) => {
                  void downloadWorkspaceResource(resource)
                }}
                onOpenResource={openResourceInPopout}
                className="h-full"
              />
            </div>
          </div>
        )
      }

      return null
    },
    [
      activeArchiveResource,
      activeDocFileId,
      dirtyFileIds,
      files,
      filesById,
      handleCreateNote,
      handleDraftChange,
      handleImportFileList,
      handleSaveNote,
      handleSelectDocumentFile,
      handleToggleStar,
      mainTabController,
      noteContents,
      noteDrafts,
      openBuiltinPage,
      openFileInPopout,
      openResourceInPopout,
      recentFileIds,
      settings.viewerDefaultRailDocked,
      starredIds,
      triggerImportPicker,
      viewerRegistry
    ]
  )

  const topTabBarProps = {
    variant: 'pill' as const,
    overflowMode: 'shrink' as const,
    closeButtonVisibility: settings.tabCloseButtonVisibility,
    contextMenu: settings.tabContextMenu,
    newTabMenuItems
  }

  const topBarNode = (
    <WorkbenchTopBar
      leading={
        <div className="flex items-center gap-2 pe-1">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] bg-kumi-ring/16 text-xs font-bold text-kumi-ring">
            K
          </span>
          <span className="hidden text-[13px] font-semibold tracking-[-0.02em] text-kumi-fg sm:inline">
            Kumi
          </span>
        </div>
      }
      center={
        settings.tabEnableDnd ? (
          <SortableTabBar dndGroupId="main-workbench-tabs" {...topTabBarProps} />
        ) : (
          <TabGroup.Bar {...topTabBarProps} />
        )
      }
      trailing={
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPopoutOpen(true)}
            title="Open WeChat/WeCom-style Pop-out Multi-Tab Window"
            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-ring/45 bg-kumi-surface/90 px-2.5 text-[11.5px] font-medium text-kumi-fg shadow-kumi-sm transition-colors hover:border-kumi-ring/70 hover:bg-kumi-surface"
          >
            <PictureInPicture2 size={13} className="text-kumi-ring" />
            <span className="hidden md:inline">Pop-out Window</span>
            {popoutSnapshot.tabs.length > 0 ? (
              <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-kumi-ring/15 px-1 font-mono text-[10px] font-semibold text-kumi-ring tabular-nums">
                {popoutSnapshot.tabs.length}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={cycleThemePreset}
            title={`Palette: ${activePreset.name} (click to cycle)`}
            aria-label={`Current theme palette ${activePreset.name}, click to switch palette`}
            className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface/80 px-2 text-[11.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface"
          >
            <span className="flex items-center -space-x-1">
              <span
                className="h-3 w-3 rounded-full border border-black/10"
                style={{ backgroundColor: activePreset.swatches[1] }}
              />
              <span
                className="h-3 w-3 rounded-full border border-black/10"
                style={{ backgroundColor: activePreset.swatches[3] }}
              />
            </span>
            <span className="hidden xl:inline">{activePreset.name}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })
            }
            aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={resolvedTheme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
          >
            {resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>

          <button
            type="button"
            onClick={() => openBuiltinPage('themes')}
            aria-label="Open Themes Studio"
            title="Themes & Appearance Studio"
            className={`inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm transition-colors ${
              mainTabSnapshot.activeId === 'page:themes'
                ? 'bg-kumi-ring/14 text-kumi-ring'
                : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
            }`}
          >
            <Palette size={14} />
          </button>
        </div>
      }
    />
  )

  return (
    <StudioSettingsProvider value={settingsContextValue}>
      <KumiProvider
        data-theme={resolvedTheme}
        dir={settings.dir}
        density={settings.density}
        style={providerStyle}
        className={`relative h-full w-full overflow-hidden ${
          settings.shadcnBridge ? 'host-shadcn-demo kumi-shadcn-bridge' : ''
        }`}
        onDragEnter={handleRootDragEnter}
        onDragOver={handleRootDragOver}
        onDragLeave={handleRootDragLeave}
        onDrop={handleRootDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFileInputChange}
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
        />

        <TabGroupDndProvider>
          <TabGroup.Root controller={mainTabController} allowCloseLast={false}>
            <TabbedWorkbench
              surface={settings.workbenchSurface}
              topBar={topBarNode}
              className={
                settings.silkBackdrop && !settings.shadcnBridge ? 'kumi-silk-workbench' : undefined
              }
            >
              <WorkbenchCanvas>
                <TabGroup.Viewport
                  keepAlive
                  className="min-h-0 flex-1"
                  renderContent={renderMainTabContent}
                />
              </WorkbenchCanvas>
            </TabbedWorkbench>
          </TabGroup.Root>
        </TabGroupDndProvider>

        {/* Signature WeCom / WeChat-style Independent Pop-out Multi-Tab Modal Window */}
        <PopoutTabWindow
          open={popoutOpen}
          controller={popoutController}
          files={files}
          filesById={filesById}
          noteContents={noteContents}
          noteDrafts={noteDrafts}
          starredIds={starredIds}
          closeButtonVisibility={settings.tabCloseButtonVisibility}
          contextMenu={settings.tabContextMenu}
          enableDnd={settings.tabEnableDnd}
          viewerDefaultRailDocked={settings.viewerDefaultRailDocked}
          onDraftChange={handleDraftChange}
          onSaveNote={handleSaveNote}
          onToggleStar={handleToggleStar}
          onClose={() => setPopoutOpen(false)}
        />

        {osDropActive ? (
          <div
            aria-live="polite"
            className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-kumi-bg/75 p-6 backdrop-blur-xs"
          >
            <div className="flex flex-col items-center gap-2 rounded-kumi-lg border-2 border-dashed border-kumi-ring/70 bg-kumi-surface px-10 py-8 text-center shadow-kumi-md">
              <Upload size={24} className="text-kumi-ring" />
              <div className="text-sm font-semibold text-kumi-fg">
                Drop local files to preview in Documents
              </div>
              <p className="text-xs text-kumi-fg-muted">
                PDF, PPTX, XLSX, DOCX, Markdown, CSV, JSON, Mermaid, SVG, images, and ZIP archives
              </p>
            </div>
          </div>
        ) : null}
      </KumiProvider>
    </StudioSettingsProvider>
  )
}
