// Kumi Playground — Multi-workspace Task View launcher (#/) and five dedicated routed desktop & web apps (playground-only).
import { KumiProvider, type KumiStyle } from '@jeryfan/kumi'
import { createThemeVariables, getThemePreset, getThemePresetVariables } from '@jeryfan/kumi/themes'
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { AppearanceApp } from './apps/AppearanceApp.js'
import { DealRoomApp } from './apps/DealRoomApp.js'
import { IdeStudioApp } from './apps/IdeStudioApp.js'
import { KnowledgeBrowserApp } from './apps/KnowledgeBrowserApp.js'
import { TeamChatApp } from './apps/TeamChatApp.js'
import { createPopoutTabController, PopoutTabWindow } from './PopoutTabWindow.js'
import { usePlaygroundRoute } from './router.js'
import {
  DEFAULT_STUDIO_SETTINGS,
  getContrastAccentFg,
  loadPersistedSettings,
  persistSettings,
  StudioSettingsProvider,
  useSystemDarkMode,
  type StudioSettings,
  type StudioSettingsContextValue
} from './studioSettings.js'
import { TaskViewLauncher } from './TaskViewLauncher.js'
import {
  createInitialWorkspaceFiles,
  createNewNoteFile,
  importLocalFiles,
  type WorkspaceFile
} from './workspaceFiles.js'

export function App(): ReactNode {
  const { route, navigate } = usePlaygroundRoute()
  const systemDark = useSystemDarkMode()
  const [settings, setSettings] = useState<StudioSettings>(() => loadPersistedSettings())
  const resolvedTheme =
    settings.themeMode === 'system' ? (systemDark ? 'dark' : 'light') : settings.themeMode

  const updateSettings = useCallback((patch: Partial<StudioSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      persistSettings(next)
      return next
    })
  }, [])

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_STUDIO_SETTINGS)
    persistSettings(DEFAULT_STUDIO_SETTINGS)
  }, [])

  const [files, setFiles] = useState<readonly WorkspaceFile[]>(() => createInitialWorkspaceFiles())
  const [noteContents, setNoteContents] = useState<Readonly<Record<string, string>>>(() => {
    const initial: Record<string, string> = {}
    for (const file of createInitialWorkspaceFiles()) {
      if (file.editable && file.resource.source.kind === 'text') {
        initial[file.id] = file.resource.source.text
      }
    }
    return initial
  })
  const [noteDrafts, setNoteDrafts] = useState<Readonly<Record<string, string>>>({})
  const [starredIds, setStarredIds] = useState<ReadonlySet<string>>(
    () => new Set(['file-product-roadmap', 'file-design-spec'])
  )

  const filesById = useMemo(() => {
    const map = new Map<string, WorkspaceFile>()
    for (const file of files) {
      map.set(file.id, file)
    }
    return map
  }, [files])

  // Persistent WeChat/WeCom-style floating multi-tab sub-window shared across workspaces
  const popoutController = useMemo(() => createPopoutTabController(), [])
  const popoutSnapshot = useSyncExternalStore(
    popoutController.subscribe,
    popoutController.getSnapshot,
    popoutController.getSnapshot
  )
  const [popoutOpen, setPopoutOpen] = useState(false)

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

  const handleCreateNote = useCallback((): WorkspaceFile => {
    const { file, initialContent } = createNewNoteFile(files)
    setFiles((prev) => [file, ...prev])
    setNoteContents((prev) => ({ ...prev, [file.id]: initialContent }))
    setNoteDrafts((prev) => ({ ...prev, [file.id]: initialContent }))
    return file
  }, [files])

  const handleImportFiles = useCallback(
    async (incoming: readonly File[]): Promise<readonly WorkspaceFile[]> => {
      const added = await importLocalFiles(incoming)
      if (added.length === 0) return []
      setFiles((prev) => [...added, ...prev])
      setNoteContents((prev) => {
        const next = { ...prev }
        for (const f of added) {
          if (f.editable && f.resource.source.kind === 'text') {
            next[f.id] = f.resource.source.text
          }
        }
        return next
      })
      return added
    },
    []
  )

  const handlePopoutFile = useCallback(
    (fileId: string) => {
      const file = filesById.get(fileId)
      if (!file) return
      popoutController.open({
        id: `popout-file:${file.id}`,
        type: 'file',
        title: file.name,
        params: { fileId: file.id, extension: file.extension, editable: file.editable }
      })
      setPopoutOpen(true)
    },
    [filesById, popoutController]
  )

  const handleOpenPopoutWindow = useCallback(() => {
    setPopoutOpen(true)
  }, [])

  const activePreset = getThemePreset(settings.themePreset)
  const themeStyle = useMemo<KumiStyle>(() => {
    const presetVars = getThemePresetVariables(settings.themePreset, resolvedTheme)
    const customAccentVars = settings.customAccentColor
      ? createThemeVariables({
          accent: settings.customAccentColor,
          accentFg: getContrastAccentFg(settings.customAccentColor),
          ring: settings.customAccentColor
        })
      : undefined
    return {
      ...presetVars,
      ...customAccentVars,
      '--kumi-playground-backdrop': activePreset.backdrop[resolvedTheme]
    }
  }, [activePreset, resolvedTheme, settings.customAccentColor, settings.themePreset])

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.documentElement.dataset.theme = resolvedTheme
    document.documentElement.classList.toggle('dark', resolvedTheme === 'dark')
    document.documentElement.dir = settings.dir
  }, [resolvedTheme, settings.dir])

  const settingsContextValue = useMemo<StudioSettingsContextValue>(
    () => ({
      settings,
      resolvedTheme,
      updateSettings,
      resetSettings,
      openThemeStudio: () => navigate('settings')
    }),
    [navigate, resetSettings, resolvedTheme, settings, updateSettings]
  )

  return (
    <StudioSettingsProvider value={settingsContextValue}>
      <KumiProvider
        data-theme={resolvedTheme}
        density={settings.density}
        dir={settings.dir}
        style={themeStyle}
        className={`h-full w-full overflow-hidden ${
          settings.shadcnBridge ? 'host-shadcn-demo kumi-shadcn-bridge' : ''
        }`}
      >
        {route === 'task-view' ? (
          <TaskViewLauncher
            fileCount={files.length}
            popoutTabCount={popoutSnapshot.tabs.length}
            onNavigate={navigate}
          />
        ) : route === 'ide' ? (
          <IdeStudioApp
            files={files}
            filesById={filesById}
            noteContents={noteContents}
            noteDrafts={noteDrafts}
            starredIds={starredIds}
            onDraftChange={handleDraftChange}
            onSaveNote={handleSaveNote}
            onToggleStar={handleToggleStar}
            onPopoutFile={handlePopoutFile}
            onNavigate={navigate}
          />
        ) : route === 'dealroom' ? (
          <DealRoomApp
            files={files}
            filesById={filesById}
            popoutTabCount={popoutSnapshot.tabs.length}
            onImportFiles={handleImportFiles}
            onPopoutFile={handlePopoutFile}
            onOpenPopoutWindow={handleOpenPopoutWindow}
            onNavigate={navigate}
          />
        ) : route === 'docs' ? (
          <KnowledgeBrowserApp
            files={files}
            filesById={filesById}
            noteContents={noteContents}
            noteDrafts={noteDrafts}
            starredIds={starredIds}
            onDraftChange={handleDraftChange}
            onSaveNote={handleSaveNote}
            onToggleStar={handleToggleStar}
            onCreateNote={handleCreateNote}
            onNavigate={navigate}
          />
        ) : route === 'im' ? (
          <TeamChatApp
            files={files}
            filesById={filesById}
            popoutTabCount={popoutSnapshot.tabs.length}
            onImportFiles={handleImportFiles}
            onPopoutFile={handlePopoutFile}
            onOpenPopoutWindow={handleOpenPopoutWindow}
            onNavigate={navigate}
          />
        ) : (
          <AppearanceApp onNavigate={navigate} />
        )}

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
      </KumiProvider>
    </StudioSettingsProvider>
  )
}
