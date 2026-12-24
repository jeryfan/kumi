// Shared Playground root shell context providing workspace files, live notes, theme variables, and persistent floating PopoutTabWindow across TanStack routes (playground-only).
import { KumiProvider, type KumiStyle } from '@jeryfan/kumi'
import { createThemeVariables, getThemePreset, getThemePresetVariables } from '@jeryfan/kumi/themes'
import type { ViewerResource } from '@jeryfan/kumi/viewer'
import { useNavigate } from '@tanstack/react-router'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { WorkspaceAuthProvider } from './AuthProvider.js'
import { createPopoutTabController, PopoutTabWindow } from './PopoutTabWindow.js'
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
import {
  createInitialWorkspaceFiles,
  createNewNoteFile,
  importLocalFiles,
  type WorkspaceFile
} from './workspaceFiles.js'

export interface PlaygroundWorkspaceContextValue {
  readonly files: readonly WorkspaceFile[]
  readonly filesById: ReadonlyMap<string, WorkspaceFile>
  readonly noteContents: Readonly<Record<string, string>>
  readonly noteDrafts: Readonly<Record<string, string>>
  readonly starredIds: ReadonlySet<string>
  readonly popoutTabCount: number
  readonly onDraftChange: (fileId: string, nextContent: string) => void
  readonly onSaveNote: (fileId: string, content: string) => void
  readonly onToggleStar: (fileId: string) => void
  readonly onCreateNote: () => WorkspaceFile
  readonly onImportFiles: (files: readonly File[]) => Promise<readonly WorkspaceFile[]>
  readonly onPopoutFile: (fileId: string) => void
  readonly onPopoutResource: (resource: ViewerResource) => void
  readonly onOpenPopoutWindow: () => void
}

const PlaygroundWorkspaceContext = createContext<PlaygroundWorkspaceContextValue | null>(null)

export function usePlaygroundWorkspace(): PlaygroundWorkspaceContextValue {
  const ctx = useContext(PlaygroundWorkspaceContext)
  if (!ctx) {
    throw new Error('usePlaygroundWorkspace must be used inside PlaygroundShellRoot.')
  }
  return ctx
}

export function PlaygroundShellRoot({ children }: { readonly children: ReactNode }): ReactNode {
  const navigate = useNavigate()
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
    () => new Set(['file-beacon-handbook', 'file-cycle18-prd'])
  )

  const filesById = useMemo(() => {
    const map = new Map<string, WorkspaceFile>()
    for (const file of files) {
      map.set(file.id, file)
    }
    return map
  }, [files])

  const popoutController = useMemo(() => createPopoutTabController(), [])
  const popoutSnapshot = useSyncExternalStore(
    popoutController.subscribe,
    popoutController.getSnapshot,
    popoutController.getSnapshot
  )
  const [popoutOpen, setPopoutOpen] = useState(false)

  const onDraftChange = useCallback((fileId: string, nextContent: string) => {
    setNoteDrafts((prev) => ({ ...prev, [fileId]: nextContent }))
  }, [])

  const onSaveNote = useCallback((fileId: string, content: string) => {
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

  const onToggleStar = useCallback((fileId: string) => {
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

  const onCreateNote = useCallback((): WorkspaceFile => {
    const { file, initialContent } = createNewNoteFile(files)
    setFiles((prev) => [file, ...prev])
    setNoteContents((prev) => ({ ...prev, [file.id]: initialContent }))
    setNoteDrafts((prev) => ({ ...prev, [file.id]: initialContent }))
    return file
  }, [files])

  const onImportFiles = useCallback(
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

  const onPopoutFile = useCallback(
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

  const onPopoutResource = useCallback(
    (resource: ViewerResource) => {
      popoutController.open({
        id: `popout-res:${resource.id}`,
        type: 'resource',
        title: resource.name,
        params: { resource }
      })
      setPopoutOpen(true)
    },
    [popoutController]
  )

  const onOpenPopoutWindow = useCallback(() => {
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
      openThemeStudio: () => {
        void navigate({ to: '/settings' })
      }
    }),
    [navigate, resetSettings, resolvedTheme, settings, updateSettings]
  )

  const workspaceValue = useMemo<PlaygroundWorkspaceContextValue>(
    () => ({
      files,
      filesById,
      noteContents,
      noteDrafts,
      starredIds,
      popoutTabCount: popoutSnapshot.tabs.length,
      onDraftChange,
      onSaveNote,
      onToggleStar,
      onCreateNote,
      onImportFiles,
      onPopoutFile,
      onPopoutResource,
      onOpenPopoutWindow
    }),
    [
      files,
      filesById,
      noteContents,
      noteDrafts,
      onCreateNote,
      onDraftChange,
      onImportFiles,
      onOpenPopoutWindow,
      onPopoutFile,
      onPopoutResource,
      onSaveNote,
      onToggleStar,
      popoutSnapshot.tabs.length,
      starredIds
    ]
  )

  return (
    <WorkspaceAuthProvider>
      <StudioSettingsProvider value={settingsContextValue}>
        <PlaygroundWorkspaceContext value={workspaceValue}>
          <KumiProvider
            data-theme={resolvedTheme}
            density={settings.density}
            dir={settings.dir}
            style={themeStyle}
            className={`h-full w-full overflow-hidden ${
              settings.shadcnBridge ? 'host-shadcn-demo kumi-shadcn-bridge' : ''
            }`}
          >
            {children}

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
              onDraftChange={onDraftChange}
              onSaveNote={onSaveNote}
              onToggleStar={onToggleStar}
              onClose={() => setPopoutOpen(false)}
            />
          </KumiProvider>
        </PlaygroundWorkspaceContext>
      </StudioSettingsProvider>
    </WorkspaceAuthProvider>
  )
}
