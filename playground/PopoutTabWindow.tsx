// WeCom / WeChat-style floating multi-tab sub-window modal built on @jeryfan/kumi/tab-group, @jeryfan/kumi/tab-group/dnd, and @jeryfan/kumi/viewer (playground-only).
import {
  createTabController,
  createTabRegistry,
  TabGroup,
  type TabCloseButtonVisibility,
  type TabController,
  type TabItem,
  type TabMenuItem
} from '@jeryfan/kumi/tab-group'
import { SortableTabBar, TabGroupDndProvider } from '@jeryfan/kumi/tab-group/dnd'
import { FileViewer, type ViewerResource } from '@jeryfan/kumi/viewer'
import {
  BookOpen,
  FilePenLine,
  FileSpreadsheet,
  GitBranch,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Plus,
  Presentation,
  StickyNote,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode
} from 'react'
import { getPlaygroundViewerRegistry } from './createPlaygroundRegistry.js'
import { NoteEditorView } from './NoteEditorView.js'
import {
  downloadWorkspaceResource,
  renderWorkspaceFileIcon,
  type WorkspaceFile
} from './workspaceFiles.js'

export interface PopoutTabMap {
  file: {
    readonly fileId: string
    readonly extension?: string
    readonly editable?: boolean
  }
  resource: { readonly resource: ViewerResource }
  scratchpad: { readonly noteId: string; readonly initialContent: string }
}

export type PopoutTabController = TabController<PopoutTabMap>

const POPOUT_TAB_REGISTRY = createTabRegistry<PopoutTabMap>()
  .register('file', {
    title: 'Document',
    icon: (params) => renderWorkspaceFileIcon(params.extension, params.editable, 13),
    render: () => undefined
  })
  .register('resource', {
    title: (params) => params.resource.name,
    icon: (params) => renderWorkspaceFileIcon(params.resource.extension, false, 13),
    render: () => undefined
  })
  .register('scratchpad', {
    title: 'Quick Note',
    icon: () => <StickyNote size={13} className="text-kumi-ring" />,
    render: () => undefined
  })

export function createPopoutTabController(): PopoutTabController {
  return createTabController<PopoutTabMap>({
    registry: POPOUT_TAB_REGISTRY,
    allowCloseLast: true,
    initialTabs: [
      {
        id: 'popout-file:file-kumi-deck',
        type: 'file',
        title: 'kumi-deck.pptx',
        icon: renderWorkspaceFileIcon('pptx', false, 13),
        params: { fileId: 'file-kumi-deck', extension: 'pptx', editable: false }
      },
      {
        id: 'popout-file:file-product-roadmap',
        type: 'file',
        title: 'Product Roadmap.md',
        icon: renderWorkspaceFileIcon('md', true, 13),
        params: { fileId: 'file-product-roadmap', extension: 'md', editable: true }
      },
      {
        id: 'popout-file:file-bundle-budgets',
        type: 'file',
        title: 'bundle-budgets.xlsx',
        icon: renderWorkspaceFileIcon('xlsx', false, 13),
        params: { fileId: 'file-bundle-budgets', extension: 'xlsx', editable: false }
      }
    ],
    initialActiveId: 'popout-file:file-kumi-deck'
  })
}

export interface PopoutTabWindowProps {
  readonly open: boolean
  readonly controller: PopoutTabController
  readonly files: readonly WorkspaceFile[]
  readonly filesById: ReadonlyMap<string, WorkspaceFile>
  readonly noteContents: Readonly<Record<string, string>>
  readonly noteDrafts: Readonly<Record<string, string>>
  readonly starredIds: ReadonlySet<string>
  readonly closeButtonVisibility: TabCloseButtonVisibility
  readonly contextMenu: boolean
  readonly enableDnd: boolean
  readonly viewerDefaultRailDocked: boolean
  readonly onDraftChange: (fileId: string, nextContent: string) => void
  readonly onSaveNote: (fileId: string, content: string) => void
  readonly onToggleStar: (fileId: string) => void
  readonly onClose: () => void
}

const QUICK_ADD_FILE_PRESETS = [
  {
    fileId: 'file-product-roadmap',
    label: 'Product Roadmap (Markdown)',
    icon: <FilePenLine size={13} />
  },
  {
    fileId: 'file-kumi-deck',
    label: 'Product Deck (PPTX)',
    icon: <Presentation size={13} />
  },
  {
    fileId: 'file-bundle-budgets',
    label: 'Budget Sheet (XLSX)',
    icon: <FileSpreadsheet size={13} />
  },
  {
    fileId: 'file-kumi-spec',
    label: 'Architecture Spec (PDF)',
    icon: <BookOpen size={13} />
  },
  {
    fileId: 'file-system-flow',
    label: 'System Flow (Mermaid)',
    icon: <GitBranch size={13} />
  }
] as const

function QuickScratchpadPanel({
  noteId,
  initialContent
}: {
  readonly noteId: string
  readonly initialContent: string
}): ReactNode {
  const [content, setContent] = useState(initialContent)
  const [savedContent, setSavedContent] = useState(initialContent)
  const [starred, setStarred] = useState(false)

  return (
    <NoteEditorView
      fileId={noteId}
      fileName="Quick Scratchpad.md"
      savedContent={savedContent}
      draftContent={content}
      isStarred={starred}
      onDraftChange={(_id, next) => setContent(next)}
      onSave={(_id, next) => setSavedContent(next)}
      onDirtyChange={() => undefined}
      onToggleStar={() => setStarred((prev) => !prev)}
    />
  )
}

export function PopoutTabWindow({
  open,
  controller,
  filesById,
  noteContents,
  noteDrafts,
  starredIds,
  closeButtonVisibility,
  contextMenu,
  enableDnd,
  viewerDefaultRailDocked,
  onDraftChange,
  onSaveNote,
  onToggleStar,
  onClose
}: PopoutTabWindowProps): ReactNode {
  const [maximized, setMaximized] = useState(false)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const scratchpadCounterRef = useRef(1)
  const viewerRegistry = useMemo(() => getPlaygroundViewerRegistry(), [])

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getServerSnapshot
  )

  // Focus the dialog frame on open and close cleanly on Escape (without colliding with portaled menus).
  useEffect(() => {
    if (!open) return
    const previousActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    requestAnimationFrame(() => {
      dialogRef.current?.focus({ preventScroll: true })
    })

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const openMenu = document.querySelector('[data-kumi-portal-host] [role="menu"]')
      if (openMenu) return
      event.preventDefault()
      onClose()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      previousActive?.focus({ preventScroll: true })
    }
  }, [open, onClose])

  const openFileTab = useCallback(
    (fileId: string) => {
      const file = filesById.get(fileId)
      if (!file) return
      const tabId = `popout-file:${file.id}`
      const existing = controller.getSnapshot().tabs.find((t) => t.id === tabId)
      if (existing) {
        controller.activate(existing.id)
        return
      }
      controller.open({
        id: tabId,
        type: 'file',
        title: file.name,
        params: { fileId: file.id, extension: file.extension, editable: file.editable }
      })
    },
    [controller, filesById]
  )

  const openResourceTab = useCallback(
    (resource: ViewerResource) => {
      const tabId = `popout-res:${resource.id ?? resource.name}`
      const existing = controller.getSnapshot().tabs.find((t) => t.id === tabId)
      if (existing) {
        controller.activate(existing.id)
        return
      }
      controller.open({
        id: tabId,
        type: 'resource',
        title: resource.name,
        params: { resource }
      })
    },
    [controller]
  )

  const openScratchpadTab = useCallback(() => {
    const seq = scratchpadCounterRef.current
    scratchpadCounterRef.current += 1
    const noteId = `popout-scratch-${Date.now()}-${seq}`
    controller.open({
      id: noteId,
      type: 'scratchpad',
      title: seq === 1 ? 'Quick Note' : `Quick Note ${seq}`,
      params: {
        noteId,
        initialContent: `# Quick Note ${seq}\n\nCapture independent notes in this floating multi-tab window without interrupting your main workspace.\n`
      }
    })
  }, [controller])

  const newTabMenuItems = useMemo<readonly TabMenuItem[]>(() => {
    const presetItems: TabMenuItem[] = QUICK_ADD_FILE_PRESETS.filter((preset) =>
      filesById.has(preset.fileId)
    ).map((preset) => ({
      id: `popout-add-${preset.fileId}`,
      label: preset.label,
      icon: preset.icon,
      onSelect: () => openFileTab(preset.fileId)
    }))

    return [
      {
        id: 'popout-add-scratchpad',
        label: 'New Quick Note',
        icon: <StickyNote size={13} />,
        onSelect: openScratchpadTab
      },
      { type: 'separator', id: 'popout-sep-presets' },
      ...presetItems
    ]
  }, [filesById, openFileTab, openScratchpadTab])

  const handleBackdropClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) {
        onClose()
      }
    },
    [onClose]
  )

  const handleRenderContent = useCallback(
    (tab: TabItem<unknown>): ReactNode => {
      if (tab.type === 'file') {
        const params = tab.params as PopoutTabMap['file'] | undefined // Why: TabGroup.Viewport erases TParams to unknown across the controller boundary.
        const file = params ? filesById.get(params.fileId) : undefined
        if (!file) {
          return (
            <div className="flex h-full items-center justify-center text-xs text-kumi-fg-muted">
              Document is no longer available.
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
              onSave={onSaveNote}
              onDirtyChange={(dirty) => controller.setDirty(tab.id, dirty)}
              onToggleStar={onToggleStar}
              onOpenResource={openResourceTab}
            />
          )
        }
        return (
          <FileViewer
            resource={file.resource}
            registry={viewerRegistry}
            toolbar="embedded"
            defaultRailDocked={viewerDefaultRailDocked}
            onDownload={(resource) => {
              void downloadWorkspaceResource(resource)
            }}
            onOpenResource={openResourceTab}
            className="h-full"
          />
        )
      }

      if (tab.type === 'resource') {
        const params = tab.params as PopoutTabMap['resource'] | undefined // Why: TabGroup.Viewport erases TParams to unknown across the controller boundary.
        if (!params) return null
        return (
          <FileViewer
            resource={params.resource}
            registry={viewerRegistry}
            toolbar="embedded"
            defaultRailDocked={viewerDefaultRailDocked}
            onDownload={(resource) => {
              void downloadWorkspaceResource(resource)
            }}
            onOpenResource={openResourceTab}
            className="h-full"
          />
        )
      }

      if (tab.type === 'scratchpad') {
        const params = tab.params as PopoutTabMap['scratchpad'] | undefined // Why: TabGroup.Viewport erases TParams to unknown across the controller boundary.
        if (!params) return null
        return (
          <QuickScratchpadPanel noteId={params.noteId} initialContent={params.initialContent} />
        )
      }

      return null
    },
    [
      controller,
      filesById,
      noteContents,
      noteDrafts,
      onDraftChange,
      onSaveNote,
      onToggleStar,
      openResourceTab,
      starredIds,
      viewerDefaultRailDocked,
      viewerRegistry
    ]
  )

  if (!open) {
    return null
  }

  const tabBarProps = {
    variant: 'pill' as const,
    overflowMode: 'scroll' as const,
    closeButtonVisibility,
    contextMenu,
    newTabMenuItems
  }

  return (
    <div
      onMouseDown={handleBackdropClick}
      className={`fixed inset-0 z-[var(--kumi-z-modal)] flex items-center justify-center bg-black/28 backdrop-blur-[2px] transition-opacity ${
        maximized ? 'p-0' : 'p-4 sm:p-6'
      }`}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Pop-out Multi-Tab Window"
        tabIndex={-1}
        className={`flex flex-col overflow-hidden border border-kumi-border-strong bg-kumi-surface text-kumi-fg shadow-kumi-md outline-none transition-[width,height,border-radius] duration-150 ${
          maximized
            ? 'h-full w-full rounded-none border-0'
            : 'h-[min(86vh,740px)] w-[min(92vw,1060px)] rounded-[12px]'
        }`}
      >
        <TabGroupDndProvider>
          <TabGroup.Root controller={controller} allowCloseLast>
            {/* Detached Desktop Window Titlebar with embedded live multi-tab bar */}
            <div
              onDoubleClick={(event) => {
                if (event.target === event.currentTarget) {
                  setMaximized((prev) => !prev)
                }
              }}
              className="kumi-popout-titlebar flex h-[42px] flex-shrink-0 items-center gap-2 border-b border-kumi-border bg-kumi-surface-subtle px-2.5 select-none"
            >
              <div
                title="Independent Pop-out Multi-Tab Window"
                className="flex flex-shrink-0 items-center gap-1.5 pe-1"
              >
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] bg-kumi-ring/14 text-kumi-ring">
                  <PictureInPicture2 size={13} />
                </span>
                <span className="hidden text-[11.5px] font-semibold tracking-[-0.01em] text-kumi-fg sm:inline">
                  Sub-Window
                </span>
              </div>

              <div className="flex h-full min-w-0 flex-1 items-center">
                {enableDnd ? (
                  <SortableTabBar dndGroupId="popout-window-tabs" {...tabBarProps} />
                ) : (
                  <TabGroup.Bar {...tabBarProps} />
                )}
              </div>

              <div className="flex flex-shrink-0 items-center gap-1 ps-1">
                <button
                  type="button"
                  onClick={() => setMaximized((prev) => !prev)}
                  aria-label={maximized ? 'Restore window size' : 'Maximize window'}
                  title={maximized ? 'Restore window' : 'Maximize window'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  {maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close pop-out window"
                  title="Close window (Esc)"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-kumi-sm text-kumi-fg-muted transition-colors hover:bg-kumi-danger/12 hover:text-kumi-danger"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {/* Sub-Window Multi-Tab Content Viewport */}
            <TabGroup.Viewport
              keepAlive
              className="min-h-0 flex-1"
              renderContent={handleRenderContent}
              emptyState={
                <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
                  <div className="inline-flex h-11 w-11 items-center justify-center rounded-kumi-lg bg-kumi-ring/12 text-kumi-ring">
                    <PictureInPicture2 size={20} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-kumi-fg">
                      All sub-window tabs are closed
                    </h3>
                    <p className="max-w-sm text-xs leading-relaxed text-kumi-fg-muted">
                      Open any document or quick note below, or click the{' '}
                      <span className="font-medium text-kumi-fg">+</span> button in the titlebar to
                      manage multiple independent pages here.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={openScratchpadTab}
                      className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-ring/45 bg-kumi-ring/10 px-3 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-ring/16"
                    >
                      <Plus size={13} className="text-kumi-ring" />
                      <span>New Quick Note</span>
                    </button>
                    {QUICK_ADD_FILE_PRESETS.slice(0, 3).map((preset) => (
                      <button
                        key={preset.fileId}
                        type="button"
                        onClick={() => openFileTab(preset.fileId)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-3 text-xs font-medium text-kumi-fg transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover"
                      >
                        <span className="text-kumi-fg-muted">{preset.icon}</span>
                        <span>{preset.label.split(' (')[0]}</span>
                      </button>
                    ))}
                  </div>
                </div>
              }
            />

            {/* Subtle footer status line */}
            <div className="flex h-7 flex-shrink-0 items-center justify-between border-t border-kumi-border bg-kumi-surface-subtle/60 px-3 text-[11px] text-kumi-fg-muted">
              <span>
                Independent multi-tab modal · {snapshot.tabs.length}{' '}
                {snapshot.tabs.length === 1 ? 'tab' : 'tabs'} open
              </span>
              <span className="hidden sm:inline">
                Drag tabs to reorder · Right-click for tab actions · Esc to hide
              </span>
            </div>
          </TabGroup.Root>
        </TabGroupDndProvider>
      </div>
    </div>
  )
}
