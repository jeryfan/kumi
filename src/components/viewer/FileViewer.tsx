// Unified FileViewer shell implementing Two-Stage Loading, AbortController race cancellation, zoom/find/rail controls, and 7-slot styling.
import { PanelLeft, PanelLeftClose } from 'lucide-react'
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
import {
  IconButtonAdapter,
  useIsomorphicLayoutEffect,
  VISUALLY_HIDDEN_STYLE
} from '../../adapters/index.js'
import { clamp, cx } from '../../utils/index.js'
import {
  ViewerContextProvider,
  type InternalViewerContextValue,
  type ViewerRailMeta,
  type ViewerStageControls
} from './context.js'
import { attachRailHoverIntent } from './railHoverIntent.js'
import { buildCollapsedRailTicks } from './railTicks.js'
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
  type ViewerToolbarAction,
  type ViewerToolbarProps
} from './types.js'
import { ViewerFindBar } from './ViewerFindBar.js'
import { ViewerStateView } from './ViewerStateView.js'
import { ViewerToolbar } from './ViewerToolbar.js'
import type { ZoomableFitMode } from './ZoomableStage.js'

const MIN_ZOOM = 0.1
const MAX_ZOOM = 5
const ZOOM_STEP = 0.25

interface TransientResourceState {
  readonly uncontrolledZoom: number
  readonly rotation: number
  readonly fitMode: ZoomableFitMode
  readonly fitRequestKey: number
  readonly findOpen: boolean
  readonly findQuery: string
  readonly fullscreenOpen: boolean
  readonly railHoverOpen: boolean
  readonly railOpenedExplicitly: boolean
  readonly hasOpenedRailOnce: boolean
}

interface ScopedTransientState extends TransientResourceState {
  readonly identityKey: string | null
  readonly source: ViewerResource['source'] | null
}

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
  readonly source: ViewerResource['source']
  readonly pluginId: string
  readonly attemptKey: number
  readonly maxBytes: number | undefined
  readonly declaredSize: number | undefined
  readonly result: Stage1Resolution
}

interface ScopedPluginStatusState {
  readonly identityKey: string | null
  readonly source: ViewerResource['source']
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
  renderToolbar,
  rail = true,
  railDocked: controlledRailDocked,
  defaultRailDocked = false,
  onRailDockedChange,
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

  const pluginId = plugin?.id ?? null
  const resourceSource = resource?.source ?? null
  const resourceSize = resource?.size
  const resourceIdentityKey = resource ? `${resource.id ?? ''}\u0000${resource.name}` : null
  const effectiveMaxBytes = propMaxBytes ?? plugin?.maxBytes

  const [attemptKey, setAttemptKey] = useState(0)
  const [findFocusKey, setFindFocusKey] = useState(0)
  const [findCaseSensitive, setFindCaseSensitive] = useState(false)
  const [uncontrolledRailDocked, setUncontrolledRailDocked] = useState(defaultRailDocked)
  const railDocked = controlledRailDocked ?? uncontrolledRailDocked
  const [scopedTransient, setScopedTransient] = useState<ScopedTransientState>(() =>
    createDefaultTransientState(resourceIdentityKey, resourceSource, defaultZoom, railDocked)
  )
  const [railHost, setRailHost] = useState<HTMLElement | null>(null)
  const [railMeta, setRailMeta] = useState<ViewerRailMeta>({})

  const [stage1Async, setStage1Async] = useState<ScopedStage1State | null>(null)
  const [pluginStatusState, setPluginStatusState] = useState<ScopedPluginStatusState | null>(null)

  const toolbarRegistrationsRef = useRef<Map<string, ToolbarRegistration>>(new Map())
  const [, setToolbarVersion] = useState(0)

  const findReportRef = useRef<RefObject<ViewerFindMatchReport | null> | null>(null)
  const findSignatureRef = useRef<string>('none')
  const [, setFindVersion] = useState(0)

  const railRegistrationsRef = useRef<Map<string, ViewerRailMeta>>(new Map())
  const [hasRegisteredRail, setHasRegisteredRail] = useState(false)
  const railTriggerRef = useRef<HTMLButtonElement | null>(null)
  const railPanelRef = useRef<HTMLElement | null>(null)
  const pendingRailFocusRef = useRef(false)
  const railHoverOpenRef = useRef(false)
  const railOpenedExplicitlyRef = useRef(false)
  const railDockedRef = useRef(railDocked)
  const defaultZoomRef = useRef(defaultZoom)
  const resourceRef = useRef(resource)
  useIsomorphicLayoutEffect(() => {
    railDockedRef.current = railDocked
    defaultZoomRef.current = defaultZoom
    resourceRef.current = resource
  }, [defaultZoom, railDocked, resource])

  const isTransientCurrent =
    scopedTransient.identityKey === resourceIdentityKey && scopedTransient.source === resourceSource
  const transient: TransientResourceState = isTransientCurrent
    ? scopedTransient
    : createDefaultTransientState(resourceIdentityKey, resourceSource, defaultZoom, railDocked)

  const {
    uncontrolledZoom,
    rotation,
    fitMode,
    fitRequestKey,
    findOpen,
    findQuery,
    fullscreenOpen,
    railHoverOpen,
    railOpenedExplicitly,
    hasOpenedRailOnce
  } = transient

  const updateTransient = useCallback(
    (updater: (prev: TransientResourceState) => Partial<TransientResourceState> | null) => {
      setScopedTransient((prev) => {
        const matchesScope =
          prev.identityKey === resourceIdentityKey && prev.source === resourceSource
        const base = matchesScope
          ? prev
          : createDefaultTransientState(
              resourceIdentityKey,
              resourceSource,
              defaultZoomRef.current,
              railDockedRef.current
            )
        const patch = updater(base)
        if (patch === null) {
          return matchesScope ? prev : base
        }
        return { ...base, ...patch }
      })
    },
    [resourceIdentityKey, resourceSource]
  )

  const setRotation = useCallback(
    (next: number) => {
      updateTransient(() => ({ rotation: next }))
    },
    [updateTransient]
  )

  const setFitMode = useCallback(
    (mode: ZoomableFitMode) => {
      updateTransient(() => ({ fitMode: mode }))
    },
    [updateTransient]
  )

  const setFullscreenOpen = useCallback(
    (open: boolean) => {
      updateTransient(() => ({ fullscreenOpen: open }))
    },
    [updateTransient]
  )

  const setFindQuery = useCallback(
    (query: string) => {
      updateTransient(() => ({ findQuery: query }))
    },
    [updateTransient]
  )

  const currentZoom = clamp(controlledZoom ?? uncontrolledZoom, MIN_ZOOM, MAX_ZOOM)

  const setZoom = useCallback(
    (next: number) => {
      const clamped = Math.round(clamp(next, MIN_ZOOM, MAX_ZOOM) * 100) / 100
      if (controlledZoom === undefined) {
        updateTransient(() => ({ uncontrolledZoom: clamped }))
      }
      onZoomChange?.(clamped)
    },
    [controlledZoom, onZoomChange, updateTransient]
  )

  const retry = useCallback(() => {
    setAttemptKey((prev) => prev + 1)
  }, [])

  // Synchronous fast-path for non-async sources (avoids unnecessary Stage 1 flicker while enforcing maxBytes).
  const syncStage1 = useMemo<Stage1Resolution | null>(() => {
    if (!resourceSource || !pluginId) {
      return null
    }
    return tryResolveSynchronously(resourceSource, resourceSize, effectiveMaxBytes)
  }, [effectiveMaxBytes, pluginId, resourceSize, resourceSource])

  // Stage 1 async resolution keyed on pluginId + resourceSource so recreated plugin objects never abort/reload.
  useEffect(() => {
    const activeResource = resourceRef.current
    if (!activeResource || !resourceSource || !pluginId || syncStage1 !== null) {
      return
    }
    const controller = new AbortController()
    let active = true

    setStage1Async({
      source: resourceSource,
      pluginId,
      attemptKey,
      maxBytes: effectiveMaxBytes,
      declaredSize: resourceSize,
      result: { phase: 'loading' }
    })

    resolveViewerSource(activeResource, {
      maxBytes: effectiveMaxBytes,
      signal: controller.signal
    }).then(
      (resolved) => {
        if (!active || controller.signal.aborted) return
        setStage1Async({
          source: resourceSource,
          pluginId,
          attemptKey,
          maxBytes: effectiveMaxBytes,
          declaredSize: resourceSize,
          result: { phase: 'resolved', source: resolved }
        })
      },
      (err: unknown) => {
        if (!active || controller.signal.aborted || isAbortError(err)) return
        if (err instanceof ViewerTooLargeError) {
          setStage1Async({
            source: resourceSource,
            pluginId,
            attemptKey,
            maxBytes: effectiveMaxBytes,
            declaredSize: resourceSize,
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
          source: resourceSource,
          pluginId,
          attemptKey,
          maxBytes: effectiveMaxBytes,
          declaredSize: resourceSize,
          result: { phase: 'error', error: normalizedError }
        })
      }
    )

    return () => {
      active = false
      controller.abort()
    }
  }, [attemptKey, effectiveMaxBytes, pluginId, resourceSize, resourceSource, syncStage1])

  const stage1Result: Stage1Resolution | null = useMemo(() => {
    if (!resourceSource || !pluginId) {
      return null
    }
    if (syncStage1 !== null) {
      return syncStage1
    }
    if (
      stage1Async &&
      stage1Async.source === resourceSource &&
      stage1Async.pluginId === pluginId &&
      stage1Async.attemptKey === attemptKey &&
      stage1Async.maxBytes === effectiveMaxBytes &&
      stage1Async.declaredSize === resourceSize
    ) {
      return stage1Async.result
    }
    return { phase: 'loading' }
  }, [
    attemptKey,
    effectiveMaxBytes,
    pluginId,
    resourceSize,
    resourceSource,
    stage1Async,
    syncStage1
  ])

  const pluginInitialStatus = plugin?.initialStatus ?? 'ready'

  // Stage 2 status initializes deterministically from `plugin.initialStatus ?? 'ready'` for each (identityKey, source, pluginId, attemptKey).
  const currentPluginStatus: { readonly status: ViewerStatus; readonly error?: Error } =
    useMemo(() => {
      if (!resourceSource || !pluginId) {
        return { status: 'idle' }
      }
      if (
        pluginStatusState &&
        pluginStatusState.identityKey === resourceIdentityKey &&
        pluginStatusState.source === resourceSource &&
        pluginStatusState.pluginId === pluginId &&
        pluginStatusState.attemptKey === attemptKey
      ) {
        return { status: pluginStatusState.status, error: pluginStatusState.error }
      }
      return { status: pluginInitialStatus }
    }, [
      attemptKey,
      pluginId,
      pluginInitialStatus,
      pluginStatusState,
      resourceIdentityKey,
      resourceSource
    ])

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
      if (!resourceSource || !pluginId) {
        return
      }
      setPluginStatusState((prev) => {
        if (
          prev &&
          prev.identityKey === resourceIdentityKey &&
          prev.source === resourceSource &&
          prev.pluginId === pluginId &&
          prev.attemptKey === attemptKey &&
          prev.status === status &&
          prev.error === error
        ) {
          return prev
        }
        return {
          identityKey: resourceIdentityKey,
          source: resourceSource,
          pluginId,
          attemptKey,
          status,
          error
        }
      })
    },
    [attemptKey, pluginId, resourceIdentityKey, resourceSource]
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

  const registerRailPresence = useCallback(
    (registrationId: string, present: boolean, meta?: ViewerRailMeta) => {
      const map = railRegistrationsRef.current
      if (present) {
        const nextMeta: ViewerRailMeta = meta ?? {}
        const prevMeta = map.get(registrationId)
        const changed =
          !prevMeta ||
          prevMeta.totalItems !== nextMeta.totalItems ||
          prevMeta.activeItem !== nextMeta.activeItem ||
          prevMeta.title !== nextMeta.title ||
          prevMeta.countLabel !== nextMeta.countLabel
        if (!changed) {
          return
        }
        map.set(registrationId, nextMeta)
        setHasRegisteredRail(true)
        setRailMeta(nextMeta)
      } else if (map.delete(registrationId)) {
        const remaining = Array.from(map.values())
        setHasRegisteredRail(remaining.length > 0)
        setRailMeta(remaining[remaining.length - 1] ?? {})
      }
    },
    []
  )

  const rotateClockwise = useCallback(() => {
    updateTransient((prev) => ({ rotation: (prev.rotation + 90) % 360 }))
  }, [updateTransient])

  const openHoverFloatingRail = useCallback(() => {
    railOpenedExplicitlyRef.current = false
    updateTransient(() => ({
      railHoverOpen: true,
      railOpenedExplicitly: false,
      hasOpenedRailOnce: true
    }))
  }, [updateTransient])

  const openExplicitFloatingRail = useCallback(() => {
    railOpenedExplicitlyRef.current = true
    updateTransient(() => ({
      railHoverOpen: true,
      railOpenedExplicitly: true,
      hasOpenedRailOnce: true
    }))
  }, [updateTransient])

  const closeFloatingRail = useCallback(() => {
    railOpenedExplicitlyRef.current = false
    updateTransient(() => ({
      railHoverOpen: false,
      railOpenedExplicitly: false
    }))
  }, [updateTransient])

  const setRailOpenCompat = useCallback(
    (open: boolean) => {
      railOpenedExplicitlyRef.current = false
      if (controlledRailDocked === undefined) {
        setUncontrolledRailDocked(open)
      }
      onRailDockedChange?.(open)
      updateTransient((prev) => ({
        hasOpenedRailOnce: open ? true : prev.hasOpenedRailOnce,
        railHoverOpen: false,
        railOpenedExplicitly: false
      }))
    },
    [controlledRailDocked, onRailDockedChange, updateTransient]
  )

  const setRailDockedState = useCallback(
    (docked: boolean) => {
      if (!docked && railPanelRef.current?.contains(document.activeElement)) {
        pendingRailFocusRef.current = true
      }
      railOpenedExplicitlyRef.current = false
      if (controlledRailDocked === undefined) {
        setUncontrolledRailDocked(docked)
      }
      onRailDockedChange?.(docked)
      updateTransient((prev) => ({
        hasOpenedRailOnce: docked ? true : prev.hasOpenedRailOnce,
        railHoverOpen: false,
        railOpenedExplicitly: false
      }))
    },
    [controlledRailDocked, onRailDockedChange, updateTransient]
  )

  const isReady = effectiveStatus === 'ready'
  useEffect(() => {
    if (!isReady) {
      updateTransient((prev) =>
        prev.findOpen || prev.fullscreenOpen ? { findOpen: false, fullscreenOpen: false } : null
      )
    }
  }, [isReady, updateTransient])

  const railOpen = rail && (railDocked || railHoverOpen)
  const railMounted = rail && (railDocked || railHoverOpen || hasOpenedRailOnce)
  const effectiveRailDocked = rail && railDocked
  const effectiveHasRail = rail && hasRegisteredRail

  const stageControls = useMemo<ViewerStageControls>(
    () => ({
      rotation,
      setRotation,
      rotateClockwise,
      fitMode,
      setFitMode,
      fitRequestKey,
      fullscreenOpen,
      setFullscreenOpen,
      railOpen,
      setRailOpen: setRailOpenCompat,
      railDocked: effectiveRailDocked,
      setRailDocked: setRailDockedState,
      railMounted,
      hasRail: effectiveHasRail
    }),
    [
      effectiveHasRail,
      effectiveRailDocked,
      fitMode,
      fitRequestKey,
      fullscreenOpen,
      railMounted,
      railOpen,
      rotateClockwise,
      rotation,
      setFitMode,
      setFullscreenOpen,
      setRailDockedState,
      setRailOpenCompat,
      setRotation
    ]
  )

  const contextValue = useMemo<InternalViewerContextValue>(
    () => ({
      syncToolbarActions,
      unregisterToolbarActions,
      reportStatus,
      syncFindMatch,
      clearFindMatch,
      registerRailPresence,
      railHost: rail ? railHost : null,
      stageControls
    }),
    [
      clearFindMatch,
      rail,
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
  for (const [regId, reg] of toolbarRegistrationsRef.current.entries()) {
    const currentActions = reg.ref.current
    if (currentActions) {
      for (const action of currentActions) {
        const actionId = action.id
        pluginActions.push({
          ...action,
          onSelect: () => {
            const latest = toolbarRegistrationsRef.current
              .get(regId)
              ?.ref.current?.find((candidate) => candidate.id === actionId)
            latest?.onSelect()
          }
        })
      }
    }
  }

  const rawFindReport = findReportRef.current?.current ?? null
  const currentFindReport: ViewerFindMatchReport | null = rawFindReport
    ? {
        ...rawFindReport,
        onNext: rawFindReport.onNext
          ? () => {
              findReportRef.current?.current?.onNext?.()
            }
          : undefined,
        onPrevious: rawFindReport.onPrevious
          ? () => {
              findReportRef.current?.current?.onPrevious?.()
            }
          : undefined
      }
    : null

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event)
    if (event.defaultPrevented) {
      return
    }
    if (
      isReady &&
      plugin?.capabilities?.find &&
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === 'f'
    ) {
      event.preventDefault()
      updateTransient(() => ({ findOpen: true }))
      setFindFocusKey((prev) => prev + 1)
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
  const hasActiveRail = Boolean(rail && resolvedSource && hasRegisteredRail && !isStage2Error)
  const showRailTrigger = hasActiveRail && !railDocked

  useEffect(() => {
    if (showRailTrigger && pendingRailFocusRef.current) {
      pendingRailFocusRef.current = false
      railTriggerRef.current?.focus()
    }
  }, [showRailTrigger])

  useEffect(() => {
    railHoverOpenRef.current = railHoverOpen
    railOpenedExplicitlyRef.current = railOpenedExplicitly
  }, [railHoverOpen, railOpenedExplicitly])

  useEffect(() => {
    if (!showRailTrigger) return
    const trigger = railTriggerRef.current
    if (!trigger) return
    return attachRailHoverIntent({
      trigger,
      panel: railPanelRef.current,
      isOpen: () => railHoverOpenRef.current,
      canAutoClose: () => !railOpenedExplicitlyRef.current,
      onOpen: openHoverFloatingRail,
      onClose: closeFloatingRail
    })
  }, [closeFloatingRail, openHoverFloatingRail, showRailTrigger])

  // Dismiss click-opened floating rail when clicking outside the rail or pressing Escape.
  useEffect(() => {
    if (!hasActiveRail || railDocked || !railHoverOpen) {
      return
    }
    const handlePointerDownOutside = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (railPanelRef.current?.contains(target) || railTriggerRef.current?.contains(target)) {
        return
      }
      closeFloatingRail()
    }
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      event.stopPropagation()
      closeFloatingRail()
      railTriggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', handlePointerDownOutside, true)
    document.addEventListener('keydown', handleDocumentKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside, true)
      document.removeEventListener('keydown', handleDocumentKeyDown)
    }
  }, [closeFloatingRail, hasActiveRail, railDocked, railHoverOpen])

  const collapsedTicks = useMemo(
    () => buildCollapsedRailTicks(railMeta.totalItems ?? 0, railMeta.activeItem ?? 1),
    [railMeta.activeItem, railMeta.totalItems]
  )

  const resolvedRailTitle = railMeta.title
  const resolvedRailCount = railMeta.countLabel
  const hasRailHeading = Boolean(resolvedRailTitle || resolvedRailCount)
  const railAriaTopic =
    resolvedRailTitle ?? (plugin?.capabilities?.thumbnails ? labels.pages : labels.outline)

  const liveAnnouncement = effectiveStatus === 'loading' ? labels.loading : ''

  const toolbarMode = toolbar === false ? 'hidden' : toolbar === 'embedded' ? 'embedded' : 'default'
  const toolbarProps: ViewerToolbarProps = {
    title: resource?.name,
    badge: badgeText,
    variant: toolbarMode === 'embedded' ? 'embedded' : 'default',
    capabilities: isReady ? plugin?.capabilities : undefined,
    zoom: currentZoom,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    onZoomIn: () => {
      setFitMode('none')
      setZoom(currentZoom + ZOOM_STEP)
    },
    onZoomOut: () => {
      setFitMode('none')
      setZoom(currentZoom - ZOOM_STEP)
    },
    onZoomSelect: (nextZoom) => {
      setFitMode('none')
      setZoom(nextZoom)
    },
    onFitWidth: () => {
      updateTransient((prev) => ({ fitMode: 'width', fitRequestKey: prev.fitRequestKey + 1 }))
    },
    onFitPage: () => {
      updateTransient((prev) => ({ fitMode: 'page', fitRequestKey: prev.fitRequestKey + 1 }))
    },
    onActualSize: () => {
      updateTransient((prev) => ({ fitMode: 'none', fitRequestKey: prev.fitRequestKey + 1 }))
      setZoom(1)
    },
    onRotateClockwise: rotateClockwise,
    findOpen,
    onToggleFind: () => {
      if (findOpen) {
        updateTransient(() => ({ findOpen: false, findQuery: '' }))
      } else {
        updateTransient(() => ({ findOpen: true }))
        setFindFocusKey((k) => k + 1)
      }
    },
    railOpen: effectiveRailDocked,
    hasRail: effectiveHasRail,
    onToggleRail: () => {
      setRailDockedState(!railDocked)
    },
    fullscreenOpen,
    onToggleFullscreen: () => {
      updateTransient((prev) => ({ fullscreenOpen: !prev.fullscreenOpen }))
    },
    onDownload:
      resource && onDownload
        ? () => {
            onDownload(resource)
          }
        : undefined,
    pluginActions: isReady ? pluginActions : [],
    toolbarStart,
    toolbarEnd,
    labels,
    unstyled,
    className: classNames?.toolbar
  }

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
          style={unstyled ? VISUALLY_HIDDEN_STYLE : undefined}
        >
          {liveAnnouncement}
        </div>

        {toolbarMode !== 'hidden' ? (
          renderToolbar ? (
            renderToolbar(toolbarProps)
          ) : (
            <ViewerToolbar {...toolbarProps} />
          )
        ) : null}

        <div className={cx(!unstyled && 'kumi-viewer-body') || undefined}>
          {showRailTrigger ? (
            <button
              ref={railTriggerRef}
              type="button"
              data-slot="rail-trigger"
              data-open={railHoverOpen ? '' : undefined}
              aria-label={`${labels.showRail}: ${railAriaTopic}`}
              aria-expanded={railHoverOpen}
              className={cx(!unstyled && 'kumi-viewer-rail-trigger') || undefined}
              onClick={() => {
                if (railHoverOpen) {
                  closeFloatingRail()
                } else {
                  openExplicitFloatingRail()
                }
              }}
            >
              <span
                aria-hidden="true"
                className={cx(!unstyled && 'kumi-viewer-rail-ticks') || undefined}
              >
                {collapsedTicks.map((tick) => (
                  <span
                    key={tick.index}
                    data-active={tick.active ? '' : undefined}
                    className={cx(!unstyled && 'kumi-viewer-rail-tick') || undefined}
                  />
                ))}
              </span>
            </button>
          ) : null}

          {hasActiveRail ? (
            <aside
              ref={railPanelRef}
              data-slot="rail"
              data-rail-mode={railDocked ? 'docked' : 'floating'}
              data-open={railOpen ? '' : undefined}
              aria-hidden={!railOpen || undefined}
              inert={!railOpen ? true : undefined}
              className={cx(!unstyled && 'kumi-viewer-rail', classNames?.rail) || undefined}
            >
              <div
                data-slot="rail-chrome"
                data-minimal={hasRailHeading ? undefined : ''}
                className={cx(!unstyled && 'kumi-viewer-rail-chrome') || undefined}
              >
                {hasRailHeading ? (
                  <div className={cx(!unstyled && 'kumi-viewer-rail-heading') || undefined}>
                    {resolvedRailTitle ? (
                      <span className={cx(!unstyled && 'kumi-viewer-rail-title') || undefined}>
                        {resolvedRailTitle}
                      </span>
                    ) : null}
                    {resolvedRailCount ? (
                      <span className={cx(!unstyled && 'kumi-viewer-rail-count') || undefined}>
                        {resolvedRailCount}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <IconButtonAdapter
                  label={railDocked ? labels.undockRail : labels.dockRail}
                  icon={railDocked ? <PanelLeftClose size={14} /> : <PanelLeft size={14} />}
                  active={railDocked}
                  aria-pressed={railDocked}
                  unstyled={unstyled}
                  onClick={() => {
                    setRailDockedState(!railDocked)
                  }}
                />
              </div>
              <div
                ref={setRailHost}
                className={cx(!unstyled && 'kumi-viewer-rail-content') || undefined}
              />
            </aside>
          ) : null}

          <div
            data-slot="stage"
            aria-busy={isBusy ? true : undefined}
            className={cx(!unstyled && 'kumi-viewer-stage', classNames?.stage) || undefined}
          >
            {isReady && plugin?.capabilities?.find ? (
              <ViewerFindBar
                open={findOpen}
                focusRequestKey={findFocusKey}
                query={findQuery}
                onQueryChange={setFindQuery}
                caseSensitive={findCaseSensitive}
                onCaseSensitiveChange={setFindCaseSensitive}
                matchReport={currentFindReport}
                onClose={() => {
                  updateTransient(() => ({ findOpen: false, findQuery: '' }))
                }}
                labels={labels}
                unstyled={unstyled}
                className={classNames?.findBar}
              />
            ) : null}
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
                  renderLoading ? (
                    <div
                      data-slot="state"
                      data-state="loading"
                      className={
                        cx(!unstyled && 'kumi-viewer-loading-overlay', classNames?.state) ||
                        undefined
                      }
                    >
                      {renderLoading(resource)}
                    </div>
                  ) : (
                    <ViewerStateView
                      kind="loading"
                      resource={resource}
                      labels={labels}
                      unstyled={unstyled}
                      className={
                        cx(!unstyled && 'kumi-viewer-loading-overlay', classNames?.state) ||
                        undefined
                      }
                    />
                  )
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>
    </ViewerContextProvider>
  )
}

function createDefaultTransientState(
  identityKey: string | null,
  source: ViewerResource['source'] | null,
  defaultZoom: number,
  railDocked: boolean
): ScopedTransientState {
  return {
    identityKey,
    source,
    uncontrolledZoom: clamp(defaultZoom, MIN_ZOOM, MAX_ZOOM),
    rotation: 0,
    fitMode: 'none',
    fitRequestKey: 0,
    findOpen: false,
    findQuery: '',
    fullscreenOpen: false,
    railHoverOpen: false,
    railOpenedExplicitly: false,
    hasOpenedRailOnce: railDocked
  }
}

function tryResolveSynchronously(
  source: ViewerResource['source'],
  declaredSize: number | undefined,
  maxBytes?: number
): Stage1Resolution | null {
  const hasLimit = maxBytes !== undefined && Number.isFinite(maxBytes)
  if (hasLimit && typeof declaredSize === 'number' && Number.isFinite(declaredSize)) {
    if (declaredSize > maxBytes) {
      const error = new ViewerTooLargeError(declaredSize, maxBytes)
      return { phase: 'too-large', actualBytes: declaredSize, maxBytes, error }
    }
  }

  if (source.kind === 'loader') {
    return null
  }
  if (source.kind === 'url') {
    if (hasLimit) {
      return null
    }
    return { phase: 'resolved', source }
  }

  if (!hasLimit) {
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

  if (actualBytes > maxBytes) {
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
