// Unified FileViewer shell implementing Two-Stage Loading, AbortController race cancellation, zoom/find/rail controls, and 7-slot styling.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { clamp, cx } from '../../utils/index.js'
import {
  ViewerContextProvider,
  type InternalViewerContextValue,
  type ViewerStageControls
} from './context.js'
import { builtinViewerPlugins, createViewerRegistry, getResourceExtension } from './registry.js'
import { isAbortError, resolveViewerSource, ViewerTooLargeError } from './source.js'
import {
  mergeFileViewerLabels,
  type FileViewerProps,
  type ViewerFindMatchReport,
  type ViewerPlugin,
  type ViewerRenderContext,
  type ViewerResolvedSource,
  type ViewerResource,
  type ViewerStatus,
  type ViewerToolbarAction
} from './types.js'
import { ViewerFindBar } from './ViewerFindBar.js'
import { ViewerStateView } from './ViewerStateView.js'
import { ViewerToolbar } from './ViewerToolbar.js'
import type { ZoomableFitMode } from './ZoomableStage.js'

const MIN_ZOOM = 0.25
const MAX_ZOOM = 5
const ZOOM_STEP = 0.25

type Stage1Resolution =
  | { readonly phase: 'loading' }
  | { readonly phase: 'resolved'; readonly source: ViewerResolvedSource }
  | {
      readonly phase: 'too-large'
      readonly actualBytes: number
      readonly maxBytes: number
      readonly error: ViewerTooLargeError
    }
  | { readonly phase: 'error'; readonly error: Error }

interface ScopedStage1State {
  readonly resource: ViewerResource
  readonly attemptKey: number
  readonly maxBytes: number | undefined
  readonly result: Stage1Resolution
}

interface ScopedPluginStatusState {
  readonly resource: ViewerResource
  readonly pluginId: string
  readonly attemptKey: number
  readonly status: ViewerStatus
  readonly error?: Error
}

interface ToolbarRegistration {
  readonly ref: RefObject<readonly ViewerToolbarAction[]>
  readonly signature: string
}

export function FileViewer({
  resource = null,
  registry: propRegistry,
  zoom: controlledZoom,
  defaultZoom = 1,
  onZoomChange,
  onStatusChange,
  toolbar = true,
  toolbarStart,
  toolbarEnd,
  maxBytes: propMaxBytes,
  onDownload,
  onOpenResource,
  emptyState,
  renderLoading,
  renderError,
  renderUnsupported,
  labels: labelOverrides,
  unstyled = false,
  classNames,
  className,
  ref,
  onKeyDown,
  ...rest
}: FileViewerProps): ReactNode {
  const labels = useMemo(() => mergeFileViewerLabels(labelOverrides), [labelOverrides])

  const defaultRegistry = useMemo(() => createViewerRegistry().use(builtinViewerPlugins()), [])
  const effectiveRegistry = propRegistry ?? defaultRegistry

  const plugin: ViewerPlugin | null = useMemo(() => {
    if (!resource) return null
    return effectiveRegistry.resolve(resource)
  }, [effectiveRegistry, resource])

  const effectiveMaxBytes = propMaxBytes ?? plugin?.maxBytes

  const [attemptKey, setAttemptKey] = useState(0)
  const [uncontrolledZoom, setUncontrolledZoom] = useState<number>(() =>
    clamp(defaultZoom, MIN_ZOOM, MAX_ZOOM)
  )
  const [rotation, setRotation] = useState(0)
  const [fitMode, setFitMode] = useState<ZoomableFitMode>('none')
  const [fitRequestKey, setFitRequestKey] = useState(0)
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findCaseSensitive, setFindCaseSensitive] = useState(false)
  const [fullscreenOpen, setFullscreenOpen] = useState(false)
  const [railOpen, setRailOpen] = useState(true)
  const [railHost, setRailHost] = useState<HTMLElement | null>(null)

  const [stage1Async, setStage1Async] = useState<ScopedStage1State | null>(null)
  const [pluginStatusState, setPluginStatusState] = useState<ScopedPluginStatusState | null>(null)

  const toolbarRegistrationsRef = useRef<Map<string, ToolbarRegistration>>(new Map())
  const [, setToolbarVersion] = useState(0)

  const findReportRef = useRef<RefObject<ViewerFindMatchReport | null> | null>(null)
  const findSignatureRef = useRef<string>('none')
  const [, setFindVersion] = useState(0)

  const railRegistrationsRef = useRef<Set<string>>(new Set())
  const [hasRegisteredRail, setHasRegisteredRail] = useState(false)

  // Reset transient per-resource UI state when switching resources.
  useEffect(() => {
    setRotation(0)
    setFitMode('none')
    setFitRequestKey(0)
    setFindOpen(false)
    setFindQuery('')
    setFullscreenOpen(false)
  }, [resource])

  const currentZoom = clamp(controlledZoom ?? uncontrolledZoom, MIN_ZOOM, MAX_ZOOM)

  const setZoom = useCallback(
    (next: number) => {
      const clamped = Math.round(clamp(next, MIN_ZOOM, MAX_ZOOM) * 100) / 100
      if (controlledZoom === undefined) {
        setUncontrolledZoom(clamped)
      }
      onZoomChange?.(clamped)
    },
    [controlledZoom, onZoomChange]
  )

  const retry = useCallback(() => {
    setAttemptKey((prev) => prev + 1)
  }, [])

  // Synchronous fast-path for non-async sources (avoids unnecessary Stage 1 flicker while enforcing maxBytes).
  const syncStage1 = useMemo<Stage1Resolution | null>(() => {
    if (!resource || !plugin) {
      return null
    }
    return tryResolveSynchronously(resource, effectiveMaxBytes)
  }, [effectiveMaxBytes, plugin, resource])

  // Stage 1 async resolution for `loader` sources and bounded `url` streams with AbortController cancellation.
  useEffect(() => {
    if (!resource || !plugin || syncStage1 !== null) {
      return
    }
    const controller = new AbortController()
    let active = true

    setStage1Async({
      resource,
      attemptKey,
      maxBytes: effectiveMaxBytes,
      result: { phase: 'loading' }
    })

    resolveViewerSource(resource, {
      maxBytes: effectiveMaxBytes,
      signal: controller.signal
    }).then(
      (resolved) => {
        if (!active || controller.signal.aborted) return
        setStage1Async({
          resource,
          attemptKey,
          maxBytes: effectiveMaxBytes,
          result: { phase: 'resolved', source: resolved }
        })
      },
      (err: unknown) => {
        if (!active || controller.signal.aborted || isAbortError(err)) return
        if (err instanceof ViewerTooLargeError) {
          setStage1Async({
            resource,
            attemptKey,
            maxBytes: effectiveMaxBytes,
            result: {
              phase: 'too-large',
              actualBytes: err.actualBytes,
              maxBytes: err.maxBytes,
              error: err
            }
          })
          return
        }
        const normalizedError = err instanceof Error ? err : new Error(String(err))
        setStage1Async({
          resource,
          attemptKey,
          maxBytes: effectiveMaxBytes,
          result: { phase: 'error', error: normalizedError }
        })
      }
    )

    return () => {
      active = false
      controller.abort()
    }
  }, [attemptKey, effectiveMaxBytes, plugin, resource, syncStage1])

  const stage1Result: Stage1Resolution | null = useMemo(() => {
    if (!resource || !plugin) {
      return null
    }
    if (syncStage1 !== null) {
      return syncStage1
    }
    if (
      stage1Async &&
      stage1Async.resource === resource &&
      stage1Async.attemptKey === attemptKey &&
      stage1Async.maxBytes === effectiveMaxBytes
    ) {
      return stage1Async.result
    }
    return { phase: 'loading' }
  }, [attemptKey, effectiveMaxBytes, plugin, resource, stage1Async, syncStage1])

  // Stage 2 status initializes deterministically from `plugin.initialStatus ?? 'ready'` for each (resource, plugin, attemptKey).
  const currentPluginStatus: { readonly status: ViewerStatus; readonly error?: Error } =
    useMemo(() => {
      if (!resource || !plugin) {
        return { status: 'idle' }
      }
      if (
        pluginStatusState &&
        pluginStatusState.resource === resource &&
        pluginStatusState.pluginId === plugin.id &&
        pluginStatusState.attemptKey === attemptKey
      ) {
        return { status: pluginStatusState.status, error: pluginStatusState.error }
      }
      return { status: plugin.initialStatus ?? 'ready' }
    }, [attemptKey, plugin, pluginStatusState, resource])

  // Derive unified effective status and error across Stage 1 and Stage 2.
  let effectiveStatus: ViewerStatus
  let effectiveError: Error | undefined

  if (!resource) {
    effectiveStatus = 'idle'
  } else if (!plugin) {
    effectiveStatus = 'unsupported'
  } else if (!stage1Result || stage1Result.phase === 'loading') {
    effectiveStatus = 'loading'
  } else if (stage1Result.phase === 'too-large') {
    effectiveStatus = 'too-large'
    effectiveError = stage1Result.error
  } else if (stage1Result.phase === 'error') {
    effectiveStatus = 'error'
    effectiveError = stage1Result.error
  } else {
    effectiveStatus = currentPluginStatus.status
    effectiveError = currentPluginStatus.error
  }

  const lastStatusRef = useRef<{ readonly status: ViewerStatus; readonly error?: Error } | null>(
    null
  )
  useEffect(() => {
    const prev = lastStatusRef.current
    if (prev && prev.status === effectiveStatus && prev.error === effectiveError) {
      return
    }
    lastStatusRef.current = { status: effectiveStatus, error: effectiveError }
    onStatusChange?.(effectiveStatus, effectiveError)
  }, [effectiveError, effectiveStatus, onStatusChange])

  const syncToolbarActions = useCallback(
    (
      registrationId: string,
      actionsRef: RefObject<readonly ViewerToolbarAction[]>,
      signature: string
    ) => {
      const existing = toolbarRegistrationsRef.current.get(registrationId)
      if (existing && existing.signature === signature && existing.ref === actionsRef) {
        return
      }
      toolbarRegistrationsRef.current.set(registrationId, { ref: actionsRef, signature })
      setToolbarVersion((v) => v + 1)
    },
    []
  )

  const unregisterToolbarActions = useCallback((registrationId: string) => {
    if (toolbarRegistrationsRef.current.delete(registrationId)) {
      setToolbarVersion((v) => v + 1)
    }
  }, [])

  const reportStatus = useCallback(
    (status: ViewerStatus, error?: Error) => {
      if (!resource || !plugin) {
        return
      }
      setPluginStatusState((prev) => {
        if (
          prev &&
          prev.resource === resource &&
          prev.pluginId === plugin.id &&
          prev.attemptKey === attemptKey &&
          prev.status === status &&
          prev.error === error
        ) {
          return prev
        }
        return { resource, pluginId: plugin.id, attemptKey, status, error }
      })
    },
    [attemptKey, plugin, resource]
  )

  const syncFindMatch = useCallback(
    (reportRef: RefObject<ViewerFindMatchReport | null>, signature: string) => {
      findReportRef.current = reportRef
      if (findSignatureRef.current !== signature) {
        findSignatureRef.current = signature
        setFindVersion((v) => v + 1)
      }
    },
    []
  )

  const clearFindMatch = useCallback(() => {
    findReportRef.current = null
    if (findSignatureRef.current !== 'none') {
      findSignatureRef.current = 'none'
      setFindVersion((v) => v + 1)
    }
  }, [])

  const registerRailPresence = useCallback((registrationId: string, present: boolean) => {
    const had = railRegistrationsRef.current.has(registrationId)
    if (present && !had) {
      railRegistrationsRef.current.add(registrationId)
      setHasRegisteredRail(true)
    } else if (!present && had) {
      railRegistrationsRef.current.delete(registrationId)
      setHasRegisteredRail(railRegistrationsRef.current.size > 0)
    }
  }, [])

  const rotateClockwise = useCallback(() => {
    setRotation((prev) => (prev + 90) % 360)
  }, [])

  const stageControls = useMemo<ViewerStageControls>(
    () => ({
      rotation,
      setRotation,
      rotateClockwise,
      fitMode,
      fitRequestKey,
      fullscreenOpen,
      setFullscreenOpen,
      railOpen,
      setRailOpen,
      hasRail: hasRegisteredRail
    }),
    [fitMode, fitRequestKey, fullscreenOpen, hasRegisteredRail, railOpen, rotateClockwise, rotation]
  )

  const contextValue = useMemo<InternalViewerContextValue>(
    () => ({
      syncToolbarActions,
      unregisterToolbarActions,
      reportStatus,
      syncFindMatch,
      clearFindMatch,
      registerRailPresence,
      railHost,
      stageControls
    }),
    [
      clearFindMatch,
      railHost,
      registerRailPresence,
      reportStatus,
      stageControls,
      syncFindMatch,
      syncToolbarActions,
      unregisterToolbarActions
    ]
  )

  const pluginActions: ViewerToolbarAction[] = []
  for (const reg of toolbarRegistrationsRef.current.values()) {
    const currentActions = reg.ref.current
    if (currentActions) {
      for (const action of currentActions) {
        pluginActions.push(action)
      }
    }
  }

  const currentFindReport = findReportRef.current?.current ?? null

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event)
    if (event.defaultPrevented) {
      return
    }
    if (
      plugin?.capabilities?.find &&
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === 'f'
    ) {
      event.preventDefault()
      setFindOpen(true)
    }
  }

  const resolvedSource = stage1Result?.phase === 'resolved' ? stage1Result.source : null
  const isStage1Loading = Boolean(resource && plugin && stage1Result?.phase === 'loading')
  const isStage2Loading = Boolean(
    resource && plugin && resolvedSource !== null && currentPluginStatus.status === 'loading'
  )
  const isStage2Error = Boolean(
    resource && plugin && resolvedSource !== null && currentPluginStatus.status === 'error'
  )
  const isBusy = effectiveStatus === 'loading'

  const renderContext: ViewerRenderContext | null = useMemo(() => {
    if (!resource || !resolvedSource) {
      return null
    }
    return {
      resource,
      resolvedSource,
      zoom: currentZoom,
      setZoom,
      findOpen,
      findQuery,
      findCaseSensitive,
      onOpenResource,
      labels,
      unstyled
    }
  }, [
    currentZoom,
    findCaseSensitive,
    findOpen,
    findQuery,
    labels,
    onOpenResource,
    resolvedSource,
    resource,
    setZoom,
    unstyled
  ])

  const badgeText = resource ? deriveFormatBadge(resource) : undefined
  const resourceKey = resource ? `${resource.id ?? resource.name}:${attemptKey}` : 'empty'
  const showRailAside = Boolean(resolvedSource && hasRegisteredRail && railOpen && !isStage2Error)

  const liveAnnouncement = effectiveStatus === 'loading' ? labels.loading : ''

  return (
    <ViewerContextProvider value={contextValue}>
      <div
        {...rest}
        ref={ref}
        data-kumi-scope={unstyled ? undefined : ''}
        data-slot="root"
        data-viewer-status={effectiveStatus}
        className={cx(!unstyled && 'kumi-viewer', className, classNames?.root) || undefined}
        onKeyDown={handleKeyDown}
      >
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={cx(!unstyled && 'kumi-sr-only') || undefined}
        >
          {liveAnnouncement}
        </div>

        {toolbar ? (
          <ViewerToolbar
            title={resource?.name}
            badge={badgeText}
            capabilities={plugin?.capabilities}
            zoom={currentZoom}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            onZoomIn={() => {
              setZoom(currentZoom + ZOOM_STEP)
            }}
            onZoomOut={() => {
              setZoom(currentZoom - ZOOM_STEP)
            }}
            onFitWidth={() => {
              setFitMode('width')
              setFitRequestKey((k) => k + 1)
            }}
            onFitPage={() => {
              setFitMode('page')
              setFitRequestKey((k) => k + 1)
            }}
            onActualSize={() => {
              setFitMode('none')
              setZoom(1)
            }}
            onRotateClockwise={rotateClockwise}
            findOpen={findOpen}
            onToggleFind={() => {
              setFindOpen((prev) => !prev)
            }}
            railOpen={railOpen}
            hasRail={hasRegisteredRail}
            onToggleRail={() => {
              setRailOpen((prev) => !prev)
            }}
            fullscreenOpen={fullscreenOpen}
            onToggleFullscreen={() => {
              setFullscreenOpen((prev) => !prev)
            }}
            onDownload={
              resource && onDownload
                ? () => {
                    onDownload(resource)
                  }
                : undefined
            }
            pluginActions={pluginActions}
            toolbarStart={toolbarStart}
            toolbarEnd={toolbarEnd}
            labels={labels}
            unstyled={unstyled}
            className={classNames?.toolbar}
          />
        ) : null}

        {plugin?.capabilities?.find ? (
          <ViewerFindBar
            open={findOpen}
            query={findQuery}
            onQueryChange={setFindQuery}
            caseSensitive={findCaseSensitive}
            onCaseSensitiveChange={setFindCaseSensitive}
            matchReport={currentFindReport}
            onClose={() => {
              setFindOpen(false)
              setFindQuery('')
            }}
            labels={labels}
            unstyled={unstyled}
            className={classNames?.findBar}
          />
        ) : null}

        <div className={cx(!unstyled && 'kumi-viewer-body') || undefined}>
          {showRailAside ? (
            <aside
              ref={setRailHost}
              data-slot="rail"
              className={cx(!unstyled && 'kumi-viewer-rail', classNames?.rail) || undefined}
            />
          ) : null}

          <div
            data-slot="stage"
            aria-busy={isBusy ? true : undefined}
            className={cx(!unstyled && 'kumi-viewer-stage', classNames?.stage) || undefined}
          >
            {!resource ? (
              emptyState ? (
                <div
                  data-slot="empty"
                  className={cx(!unstyled && 'kumi-viewer-state', classNames?.empty) || undefined}
                >
                  {emptyState}
                </div>
              ) : (
                <ViewerStateView
                  kind="empty"
                  labels={labels}
                  unstyled={unstyled}
                  className={classNames?.empty}
                />
              )
            ) : !plugin ? (
              renderUnsupported ? (
                <div
                  data-slot="state"
                  data-state="unsupported"
                  className={cx(!unstyled && 'kumi-viewer-state', classNames?.state) || undefined}
                >
                  {renderUnsupported(resource)}
                </div>
              ) : (
                <ViewerStateView
                  kind="unsupported"
                  resource={resource}
                  onDownload={onDownload}
                  labels={labels}
                  unstyled={unstyled}
                  className={classNames?.state}
                />
              )
            ) : isStage1Loading ? (
              renderLoading ? (
                <div
                  data-slot="state"
                  data-state="loading"
                  className={cx(!unstyled && 'kumi-viewer-state', classNames?.state) || undefined}
                >
                  {renderLoading(resource)}
                </div>
              ) : (
                <ViewerStateView
                  kind="loading"
                  resource={resource}
                  labels={labels}
                  unstyled={unstyled}
                  className={classNames?.state}
                />
              )
            ) : stage1Result?.phase === 'too-large' ? (
              <ViewerStateView
                kind="too-large"
                resource={resource}
                actualBytes={stage1Result.actualBytes}
                maxBytes={stage1Result.maxBytes}
                onDownload={onDownload}
                labels={labels}
                unstyled={unstyled}
                className={classNames?.state}
              />
            ) : stage1Result?.phase === 'error' ? (
              renderError ? (
                <div
                  data-slot="state"
                  data-state="error"
                  className={cx(!unstyled && 'kumi-viewer-state', classNames?.state) || undefined}
                >
                  {renderError(stage1Result.error, retry)}
                </div>
              ) : (
                <ViewerStateView
                  kind="error"
                  resource={resource}
                  error={stage1Result.error}
                  onRetry={retry}
                  labels={labels}
                  unstyled={unstyled}
                  className={classNames?.state}
                />
              )
            ) : isStage2Error ? (
              renderError ? (
                <div
                  data-slot="state"
                  data-state="error"
                  className={cx(!unstyled && 'kumi-viewer-state', classNames?.state) || undefined}
                >
                  {renderError(currentPluginStatus.error ?? new Error(labels.errorTitle), retry)}
                </div>
              ) : (
                <ViewerStateView
                  kind="error"
                  resource={resource}
                  error={currentPluginStatus.error}
                  onRetry={retry}
                  labels={labels}
                  unstyled={unstyled}
                  className={classNames?.state}
                />
              )
            ) : renderContext ? (
              <>
                <div
                  key={`${resourceKey}:${plugin.id}`}
                  data-slot="plugin-content"
                  inert={isStage2Loading ? true : undefined}
                  className={cx(!unstyled && 'kumi-viewer-plugin-content') || undefined}
                >
                  {plugin.render(renderContext)}
                </div>
                {isStage2Loading ? (
                  <div
                    data-slot="state"
                    data-state="loading"
                    className={
                      cx(!unstyled && 'kumi-viewer-loading-overlay', classNames?.state) || undefined
                    }
                  >
                    {renderLoading ? (
                      renderLoading(resource)
                    ) : (
                      <ViewerStateView
                        kind="loading"
                        resource={resource}
                        labels={labels}
                        unstyled={unstyled}
                      />
                    )}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>
    </ViewerContextProvider>
  )
}

function tryResolveSynchronously(
  resource: ViewerResource,
  maxBytes?: number
): Stage1Resolution | null {
  if (typeof resource.size === 'number' && Number.isFinite(resource.size)) {
    if (maxBytes !== undefined && Number.isFinite(maxBytes) && resource.size > maxBytes) {
      const error = new ViewerTooLargeError(resource.size, maxBytes)
      return { phase: 'too-large', actualBytes: resource.size, maxBytes, error }
    }
  }

  const source = resource.source
  if (source.kind === 'loader') {
    return null
  }
  if (source.kind === 'url') {
    if (maxBytes !== undefined && Number.isFinite(maxBytes)) {
      return null
    }
    return { phase: 'resolved', source }
  }

  let actualBytes = 0
  if (source.kind === 'text') {
    actualBytes = new TextEncoder().encode(source.text).byteLength
  } else if (source.kind === 'bytes') {
    actualBytes = source.bytes.byteLength
  } else {
    actualBytes = source.blob.size
  }

  if (maxBytes !== undefined && Number.isFinite(maxBytes) && actualBytes > maxBytes) {
    const error = new ViewerTooLargeError(actualBytes, maxBytes)
    return { phase: 'too-large', actualBytes, maxBytes, error }
  }

  return { phase: 'resolved', source }
}

function deriveFormatBadge(resource: ViewerResource): string | undefined {
  const ext = getResourceExtension(resource)
  if (ext.length > 0 && ext.length <= 8) {
    return ext.toUpperCase()
  }
  if (resource.mimeType) {
    const sub = resource.mimeType.split(';')[0]?.split('/')[1]?.trim()
    if (sub && sub.length <= 12) {
      return sub.toUpperCase()
    }
  }
  return undefined
}
