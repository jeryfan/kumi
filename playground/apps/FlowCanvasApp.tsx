// Route #/canvas: Studio-grade Beacon Workflow Studio combining @jeryfan/kumi/canvas (15 nodes + Iteration/Loop containers + floating drawers + real-time collaboration), real FastAPI SSE execution (/api/workflows/run-stream), Run Logs (@jeryfan/kumi/filter-bar + @jeryfan/kumi/data-grid), and @jeryfan/kumi/trace-viewer (playground-only).
import {
  Canvas,
  createCanvasCollaboration,
  createCanvasController,
  pickCollaboratorColor,
  resolveUpstreamVariables,
  validateWorkflowGraph,
  VariableInspector,
  WorkflowChecklist,
  WorkflowEnvPanel,
  WorkflowRunPanel,
  WorkflowSegmentedControl,
  type CanvasCollaborationHandle,
  type CanvasCollaborationSnapshot,
  type CanvasCollaborator,
  type CanvasEdge,
  type CanvasMenuItem,
  type CanvasNode,
  type CanvasNodeCatalogItem,
  type CanvasNodeIssueSummary,
  type WorkflowEnvValueType,
  type WorkflowEnvVariable,
  type WorkflowRunInputField,
  type WorkflowRunRecord,
  type WorkflowRunStep,
  type WorkflowRunTab,
  type WorkflowVariableDefinition,
  type WorkflowVariableGroup
} from '@jeryfan/kumi/canvas'
import { Content } from '@jeryfan/kumi/content'
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import { TraceViewer } from '@jeryfan/kumi/trace-viewer'
import {
  AlertTriangle,
  Braces,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  GitBranch,
  History,
  KeyRound,
  Layers,
  MessageSquare,
  Play,
  RotateCw,
  ScrollText,
  Trash2,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { apiRequest, createHybridCollabTransport, streamSsePost } from '../apiClient.js'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { subscribeOwnedCollection, writeOwnedDocument } from '../firebase.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import {
  buildGlobalWorkflowVariables,
  buildStartRunInputFields,
  collectAllVariableUsages,
  executeWorkflowLocally,
  extractWorkflowVariableRefs,
  serializeNodesForBackend,
  WORKFLOW_VALIDATION_RULES
} from './workflow/engine.js'
import { NodeConfigPanel } from './workflow/NodeConfigPanel.js'
import {
  buildDynamicOutputs,
  createWorkflowRegistry,
  getBlockIcon,
  getContainerScopedVariables,
  getWorkflowNodeOutputsSchema
} from './workflow/nodeRegistry.js'
import {
  createSupportTriagePreset,
  WORKFLOW_PRESETS,
  type WorkflowPreset
} from './workflow/presets.js'
import { RunLogsView, type WorkflowLogRow } from './workflow/RunLogsView.js'
import {
  DslDialog,
  getPeerJumpTarget,
  OnlineUsersBar,
  PublishPopover,
  useDismissibleLayer,
  VersionHistoryDrawer
} from './workflow/StudioOverlays.js'
import { computeGraphDiff, workflowRunToTraceSpans } from './workflow/traceUtils.js'
import {
  BEACON_DEFAULT_DATASETS,
  type KnowledgeDatasetOption,
  type WorkflowDslDocument,
  type WorkflowSyncMeta,
  type WorkflowVersionSnapshot
} from './workflow/types.js'

type StudioMode = 'orchestrate' | 'logs'
type RightDrawerMode = 'closed' | 'node' | 'run' | 'checklist' | 'env' | 'conv' | 'versions'

interface SavedWorkflowRecord {
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly nodes?: readonly CanvasNode[]
  readonly edges?: readonly CanvasEdge[]
  readonly envVars?: readonly WorkflowEnvVariable[]
  readonly convVars?: readonly WorkflowEnvVariable[]
  readonly versions?: readonly WorkflowVersionSnapshot[]
  readonly runs?: readonly WorkflowRunRecord[]
  readonly updatedAt?: string
}

interface BackendWikiPageSummary {
  readonly id: string
  readonly title?: string
  readonly category?: string
  readonly content?: string
}

interface BackendRunStepPayload {
  readonly id?: string
  readonly nodeId?: string
  readonly title?: string
  readonly nodeType?: string
  readonly status?: string
  readonly startOffsetMs?: number
  readonly durationMs?: number
  readonly tokens?: number | null
  readonly inputs?: unknown
  readonly processData?: unknown
  readonly outputs?: unknown
  readonly error?: string | null
  readonly startedAt?: string
  readonly parentStepId?: string | null
}

interface BackendRunPayload {
  readonly id?: string
  readonly mode?: string
  readonly status?: string
  readonly startedAt?: string
  readonly durationMs?: number
  readonly totalTokens?: number
  readonly inputs?: Readonly<Record<string, unknown>>
  readonly outputs?: unknown
  readonly runtimeValues?: Readonly<Record<string, unknown>>
  readonly steps?: readonly BackendRunStepPayload[]
  readonly error?: string | null
}

const COLLABORATOR_NAMES = ['Alex', 'Maya', 'Kenji', 'Priya', 'Noah', 'Chloe'] as const

const PRESET_SUMMARIES = WORKFLOW_PRESETS.map((factory) => {
  const sample = factory()
  return {
    id: sample.id,
    name: sample.name,
    description: sample.description,
    factory
  }
})

function isEnvValueType(value: unknown): value is WorkflowEnvValueType {
  return (
    value === 'string' ||
    value === 'number' ||
    value === 'secret' ||
    value === 'object' ||
    value === 'array'
  )
}

function parseValidEnvVariables(raw: unknown): readonly WorkflowEnvVariable[] | null {
  if (!Array.isArray(raw)) return null
  const result: WorkflowEnvVariable[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null
    // Why: Narrow verified non-null object element to read unknown properties safely.
    const candidate = item as Record<string, unknown>
    if (
      typeof candidate.id !== 'string' ||
      candidate.id.trim().length === 0 ||
      typeof candidate.name !== 'string' ||
      candidate.name.trim().length === 0 ||
      !isEnvValueType(candidate.valueType)
    ) {
      return null
    }
    result.push({
      id: candidate.id,
      name: candidate.name,
      valueType: candidate.valueType,
      value: candidate.value,
      description: typeof candidate.description === 'string' ? candidate.description : undefined
    })
  }
  return result
}

function createLocalPeerIdentity(): { readonly id: string; readonly name: string } {
  const num = Math.floor(Math.random() * 90) + 10
  const base = COLLABORATOR_NAMES[num % COLLABORATOR_NAMES.length] ?? 'Alex'
  return {
    id: `tab-${Date.now().toString(36)}-${num}`,
    name: `${base} #${num}`
  }
}

function renderJsonPayload(payload: unknown): ReactNode {
  if (typeof payload === 'object' && payload !== null) {
    return (
      <JsonViewer
        value={payload}
        toolbar={false}
        defaultExpandDepth={2}
        className="max-h-52 border-0"
      />
    )
  }
  return (
    <pre className="m-0 overflow-auto bg-kumi-surface-subtle p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-kumi-fg">
      <code>{typeof payload === 'string' ? payload : String(payload ?? '')}</code>
    </pre>
  )
}

function buildBaselineRuntimeValues(
  envVars: readonly WorkflowEnvVariable[],
  convVars: readonly WorkflowEnvVariable[]
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    'sys.user_id': 'usr_beacon_maya',
    'sys.app_env': 'production',
    'sys.workflow_run_id': 'run_beacon_001'
  }
  for (const v of envVars) base[`env.${v.name}`] = v.value
  for (const v of convVars) base[`conversation.${v.name}`] = v.value
  return base
}

function normalizeStepStatus(status?: string): WorkflowRunStep['status'] {
  if (status === 'running' || status === 'success' || status === 'error' || status === 'skipped') {
    return status
  }
  return 'idle'
}

function normalizeRunStatus(status?: string): WorkflowRunRecord['status'] {
  if (
    status === 'idle' ||
    status === 'running' ||
    status === 'success' ||
    status === 'error' ||
    status === 'aborted'
  ) {
    return status
  }
  return 'success'
}

function mapBackendStep(
  raw: BackendRunStepPayload,
  nodesById: ReadonlyMap<string, CanvasNode>
): WorkflowRunStep {
  const nodeId = raw.nodeId ?? ''
  const matchedNode = nodesById.get(nodeId)
  return {
    id: raw.id ?? `step-${nodeId}`,
    nodeId,
    title: raw.title ?? matchedNode?.title ?? nodeId,
    nodeType: raw.nodeType ?? matchedNode?.type,
    icon: matchedNode?.icon ?? getBlockIcon(raw.nodeType ?? 'custom'),
    status: normalizeStepStatus(raw.status),
    startOffsetMs: raw.startOffsetMs ?? 0,
    durationMs: raw.durationMs,
    tokens: typeof raw.tokens === 'number' ? raw.tokens : undefined,
    inputs: raw.inputs,
    processData: raw.processData,
    outputs: raw.outputs,
    error: typeof raw.error === 'string' && raw.error ? raw.error : undefined,
    startedAt: raw.startedAt,
    parentStepId:
      typeof raw.parentStepId === 'string' && raw.parentStepId ? raw.parentStepId : undefined
  }
}

function mapBackendRun(
  raw: BackendRunPayload,
  nodesById: ReadonlyMap<string, CanvasNode>,
  targetNodeId?: string
): WorkflowRunRecord {
  const mode = raw.mode === 'single-step' ? 'single-step' : 'workflow'
  const resolvedTargetId =
    targetNodeId ?? (mode === 'single-step' ? raw.steps?.[0]?.nodeId : undefined)
  const targetNode = resolvedTargetId ? nodesById.get(resolvedTargetId) : undefined
  return {
    id: raw.id ?? `run-${Date.now()}`,
    mode,
    status: normalizeRunStatus(raw.status),
    targetNodeId: resolvedTargetId,
    targetNodeTitle: targetNode?.title,
    startedAt: raw.startedAt,
    durationMs: raw.durationMs,
    totalTokens:
      typeof raw.totalTokens === 'number' && raw.totalTokens > 0 ? raw.totalTokens : undefined,
    inputs: raw.inputs,
    outputs: raw.outputs,
    error: typeof raw.error === 'string' && raw.error ? raw.error : undefined,
    steps: (raw.steps ?? []).map((step) => mapBackendStep(step, nodesById))
  }
}

function isBackendUnreachableError(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  if (err.name === 'AbortError') return false
  const msg = err.message.toLowerCase()
  return (
    err instanceof TypeError ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('stream failed (404)') ||
    msg.includes('stream failed (502)') ||
    msg.includes('stream failed (503)') ||
    msg.includes('stream failed (504)')
  )
}

function buildLiveDatasetsFromWikiPages(
  pages: readonly BackendWikiPageSummary[]
): readonly KnowledgeDatasetOption[] {
  if (pages.length === 0) return BEACON_DEFAULT_DATASETS
  const byCategory = new Map<string, number>()
  let totalChunks = 0
  for (const p of pages) {
    const cat = (p.category || 'General').trim()
    const chunkEst = Math.max(1, (p.content || '').split(/^#{1,3}\s+/m).length)
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + chunkEst)
    totalChunks += chunkEst
  }
  const merged: KnowledgeDatasetOption[] = [
    {
      id: 'all-wiki',
      label: 'All Beacon Workspace Wiki',
      category: 'All',
      chunks: totalChunks,
      description: `${pages.length} live workspace pages indexed`
    }
  ]
  const seenIds = new Set<string>(['all-wiki'])
  for (const [cat, chunks] of byCategory) {
    const slug = cat.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    if (seenIds.has(slug)) continue
    seenIds.add(slug)
    merged.push({
      id: slug,
      label: `${cat} Wiki`,
      category: cat,
      chunks
    })
  }
  for (const def of BEACON_DEFAULT_DATASETS) {
    if (!seenIds.has(def.id)) {
      seenIds.add(def.id)
      merged.push(def)
    }
  }
  return merged
}

export function FlowCanvasApp(): ReactNode {
  const [initialPreset] = useState<WorkflowPreset>(() => createSupportTriagePreset())
  const [availableDatasets, setAvailableDatasets] =
    useState<readonly KnowledgeDatasetOption[]>(BEACON_DEFAULT_DATASETS)
  const datasetLabelsRef = useRef<ReadonlyMap<string, string>>(
    new Map(BEACON_DEFAULT_DATASETS.map((d) => [d.id, d.label]))
  )
  datasetLabelsRef.current = new Map(availableDatasets.map((d) => [d.id, d.label]))

  const [registry] = useState(() =>
    createWorkflowRegistry({
      getDatasetLabel: (id) => datasetLabelsRef.current.get(id) ?? id
    })
  )
  const catalog = useMemo<readonly CanvasNodeCatalogItem[]>(() => registry.list(), [registry])

  const [controller] = useState(() =>
    createCanvasController({
      initialNodes: initialPreset.nodes,
      initialEdges: initialPreset.edges,
      registry
    })
  )

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )

  const [studioMode, setStudioMode] = useState<StudioMode>('orchestrate')
  const [workflowName, setWorkflowName] = useState(initialPreset.name)
  const [activeWorkflowId, setActiveWorkflowId] = useState(initialPreset.id)
  const [presetMenuOpen, setPresetMenuOpen] = useState(false)
  const presetMenuRef = useRef<HTMLDivElement | null>(null)
  useDismissibleLayer(presetMenuRef, presetMenuOpen, () => setPresetMenuOpen(false))

  const [envVars, setEnvVars] = useState<readonly WorkflowEnvVariable[]>(initialPreset.envVars)
  const [convVars, setConvVars] = useState<readonly WorkflowEnvVariable[]>(initialPreset.convVars)
  const [rightDrawer, setRightDrawer] = useState<RightDrawerMode>('closed')
  const [nodeDrawerTab, setNodeDrawerTab] = useState<'settings' | 'last-run'>('settings')
  const [singleStepRunTab, setSingleStepRunTab] = useState<WorkflowRunTab>('input')
  const [workflowRunTab, setWorkflowRunTab] = useState<WorkflowRunTab>('input')
  const [varsOpen, setVarsOpen] = useState(false)
  const [selectedVarKey, setSelectedVarKey] = useState<string | null>(null)
  const [dslOpen, setDslOpen] = useState(false)
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<readonly string[]>([])

  const [runtimeValues, setRuntimeValues] = useState<Record<string, unknown>>(() =>
    buildBaselineRuntimeValues(initialPreset.envVars, initialPreset.convVars)
  )
  const lastRealRuntimeValuesRef = useRef<Record<string, unknown>>(
    buildBaselineRuntimeValues(initialPreset.envVars, initialPreset.convVars)
  )
  const [overriddenKeys, setOverriddenKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [workflowRun, setWorkflowRun] = useState<WorkflowRunRecord | null>(null)
  const [sessionRuns, setSessionRuns] = useState<readonly WorkflowRunRecord[]>([])
  const [cloudRuns, setCloudRuns] = useState<readonly WorkflowRunRecord[]>([])
  const [cloudRunsLoading, setCloudRunsLoading] = useState(false)
  const [nodeLastRuns, setNodeLastRuns] = useState<Readonly<Record<string, WorkflowRunRecord>>>({})
  const lastFormInputsRef = useRef<Record<string, unknown>>({})

  const [versions, setVersions] = useState<readonly WorkflowVersionSnapshot[]>(() => [
    {
      id: 'ver-initial',
      label: 'v1.0',
      notes: 'Initial Beacon support triage baseline',
      createdAt: 'Baseline',
      graph: controller.serialize(),
      envVars: initialPreset.envVars,
      convVars: initialPreset.convVars
    }
  ])

  const canvasWrapRef = useRef<HTMLDivElement | null>(null)
  const runtimeValuesRef = useRef(runtimeValues)
  runtimeValuesRef.current = runtimeValues
  const overriddenKeysRef = useRef(overriddenKeys)
  overriddenKeysRef.current = overriddenKeys
  const metaRef = useRef<WorkflowSyncMeta>({ workflowName, envVars, convVars })
  metaRef.current = { workflowName, envVars, convVars }
  const lastOpenedNodeIdRef = useRef<string | null>(null)

  const workflowAbortRef = useRef<AbortController | null>(null)
  const stepAbortRefs = useRef<Map<string, AbortController>>(new Map())
  const highlightTimerRef = useRef<number | null>(null)

  const { user, ensureSignedIn } = useWorkspaceAuth()
  const [savedWorkflows, setSavedWorkflows] = useState<readonly SavedWorkflowRecord[]>([])
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [isPublishing, setIsPublishing] = useState(false)
  const [isDirty, setIsDirty] = useState(false)
  const saveTimerRef = useRef<number | null>(null)
  const autosaveTimerRef = useRef<number | null>(null)
  const lastSavedSignatureRef = useRef<string>('')

  const docId = useMemo(
    () => activeWorkflowId.replace(/[^a-zA-Z0-9_-]/g, '-') || 'workflow-main',
    [activeWorkflowId]
  )

  const nodesById = useMemo(() => new Map(snapshot.nodes.map((n) => [n.id, n])), [snapshot.nodes])

  // Live workspace wiki pages for Knowledge Retrieval dataset options.
  useEffect(() => {
    if (!user) {
      setAvailableDatasets(BEACON_DEFAULT_DATASETS)
      return
    }
    let cancelled = false
    void apiRequest<BackendWikiPageSummary[]>('/api/docs/pages')
      .then((pages) => {
        if (!cancelled && Array.isArray(pages)) {
          setAvailableDatasets(buildLiveDatasetsFromWikiPages(pages))
        }
      })
      .catch(() => {
        // Why: Offline or static hosts continue operating cleanly with BEACON_DEFAULT_DATASETS.
      })
    return () => {
      cancelled = true
    }
  }, [user])

  // Subscribe to saved cloud workflows when signed in.
  useEffect(() => {
    if (!user) {
      setSavedWorkflows([])
      return
    }
    return subscribeOwnedCollection<SavedWorkflowRecord>(
      'workflows',
      user.uid,
      (docs) => setSavedWorkflows(docs),
      () => {
        // Why: Structured permission errors are logged inside handleFirestoreError.
      }
    )
  }, [user])

  const fetchCloudRuns = useCallback(
    async (workflowDocId: string) => {
      if (!user) {
        setCloudRuns([])
        return
      }
      setCloudRunsLoading(true)
      try {
        const rawRuns = await apiRequest<BackendRunPayload[]>(
          `/api/workflows/${encodeURIComponent(workflowDocId)}/runs?limit=50`
        )
        const currentMap = new Map(controller.getSnapshot().nodes.map((n) => [n.id, n]))
        setCloudRuns(Array.isArray(rawRuns) ? rawRuns.map((r) => mapBackendRun(r, currentMap)) : [])
      } catch {
        // Why: Keep local session runs available if FastAPI cloud runs endpoint is unreachable.
      } finally {
        setCloudRunsLoading(false)
      }
    },
    [controller, user]
  )

  useEffect(() => {
    if (studioMode === 'logs' && user) {
      void fetchCloudRuns(docId)
    }
  }, [studioMode, user, docId, fetchCloudRuns])

  const currentSerializedGraph = useMemo(
    () => controller.serialize(),
    // Re-serialize whenever nodes or edges change in the canvas store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [controller, snapshot.nodes, snapshot.edges]
  )

  const draftSignature = useMemo(
    () =>
      JSON.stringify({
        name: workflowName,
        nodes: currentSerializedGraph.nodes.map((n) => ({
          id: n.id,
          type: n.type,
          parentId: n.parentId,
          title: n.title,
          position: n.position,
          data: n.data
        })),
        edges: currentSerializedGraph.edges,
        envVars,
        convVars
      }),
    [workflowName, currentSerializedGraph, envVars, convVars]
  )

  useEffect(() => {
    if (!lastSavedSignatureRef.current) {
      lastSavedSignatureRef.current = draftSignature
      return
    }
    setIsDirty(draftSignature !== lastSavedSignatureRef.current)
  }, [draftSignature])

  const hasUnpublishedChanges = useMemo(() => {
    const latest = versions[0]
    if (!latest) return true
    return computeGraphDiff(currentSerializedGraph, latest.graph).hasChanges
  }, [currentSerializedGraph, versions])

  const persistWorkflowToCloud = useCallback(
    async (options?: {
      readonly interactiveAuth?: boolean
      readonly overrideVersions?: readonly WorkflowVersionSnapshot[]
    }): Promise<boolean> => {
      const activeUser = user ?? (options?.interactiveAuth ? await ensureSignedIn() : null)
      if (!activeUser) return false
      setSaveState('saving')
      const serialized = controller.serialize()
      const nextVersions = options?.overrideVersions ?? versions
      const payload = {
        name: workflowName.trim() || 'Untitled Workflow',
        description: `${serialized.nodes.filter((n) => n.variant !== 'note').length} nodes`,
        nodes: serialized.nodes,
        edges: serialized.edges,
        envVars,
        convVars,
        versions: nextVersions,
        runs: sessionRuns.slice(0, 15),
        updatedAt: new Date().toISOString()
      }
      try {
        await writeOwnedDocument('workflows', docId, activeUser.uid, payload)
        await apiRequest(`/api/workflows/${encodeURIComponent(docId)}`, {
          method: 'PUT',
          body: { id: docId, ...payload }
        }).catch(() => {
          // Why: Direct Firestore write already persisted the draft if running on a static host.
        })
        lastSavedSignatureRef.current = draftSignature
        setIsDirty(false)
        setSaveState('saved')
        if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = window.setTimeout(() => setSaveState('idle'), 2400)
        return true
      } catch {
        // Why: writeOwnedDocument logs structured Firestore errors; reset save indicator cleanly.
        setSaveState('idle')
        return false
      }
    },
    [
      controller,
      convVars,
      docId,
      draftSignature,
      ensureSignedIn,
      envVars,
      sessionRuns,
      user,
      versions,
      workflowName
    ]
  )

  // Live debounced autosave when signed in and draft has unsaved changes.
  useEffect(() => {
    if (!user || !isDirty) return
    if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current)
    autosaveTimerRef.current = window.setTimeout(() => {
      void persistWorkflowToCloud({ interactiveAuth: false })
    }, 2500)
    return () => {
      if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current)
    }
  }, [user, isDirty, persistWorkflowToCloud])

  useEffect(
    () => () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
      if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current)
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current)
      workflowAbortRef.current?.abort()
      for (const ctrl of stepAbortRefs.current.values()) ctrl.abort()
    },
    []
  )

  // Cross-device real-time collaboration via WebSocket + BroadcastChannel.
  const [peerIdentity] = useState(() => createLocalPeerIdentity())
  const collabRef = useRef<CanvasCollaborationHandle | null>(null)
  const [collabSnapshot, setCollabSnapshot] = useState<CanvasCollaborationSnapshot>(() => ({
    selfId: peerIdentity.id,
    connected: false,
    collaborators: [
      {
        id: peerIdentity.id,
        name: peerIdentity.name,
        color: pickCollaboratorColor(peerIdentity.id),
        isSelf: true
      }
    ],
    revision: 0,
    lastSyncedAt: null
  }))
  const editingNodeIdRef = useRef<string | null>(null)

  useEffect(() => {
    const transport = createHybridCollabTransport(`beacon-wf-${docId}`)
    const effectiveUser = user?.displayName
      ? { id: peerIdentity.id, name: user.displayName }
      : peerIdentity
    const instance = createCanvasCollaboration(controller, {
      transport,
      registry,
      user: effectiveUser,
      getMeta: () => metaRef.current,
      onRemoteMeta: (rawMeta) => {
        if (typeof rawMeta !== 'object' || rawMeta === null) return
        // Why: Remote metadata payload matches WorkflowSyncMeta produced by getMeta().
        const meta = rawMeta as Partial<WorkflowSyncMeta>
        if (typeof meta.workflowName === 'string') setWorkflowName(meta.workflowName)
        const validEnv = parseValidEnvVariables(meta.envVars)
        if (validEnv) setEnvVars(validEnv)
        const validConv = parseValidEnvVariables(meta.convVars)
        if (validConv) setConvVars(validConv)
      }
    })
    collabRef.current = instance
    if (editingNodeIdRef.current) {
      instance.setEditingNode(editingNodeIdRef.current)
    }
    setCollabSnapshot(instance.getSnapshot())
    const unsubscribe = instance.subscribe(() => {
      setCollabSnapshot(instance.getSnapshot())
    })
    return () => {
      unsubscribe()
      if (collabRef.current === instance) collabRef.current = null
      instance.destroy()
    }
  }, [controller, docId, registry, peerIdentity, user?.displayName])

  // Keep ENV & CONV variables mirrored in baseline + runtime values unless mocked.
  useEffect(() => {
    for (const v of envVars) lastRealRuntimeValuesRef.current[`env.${v.name}`] = v.value
    for (const v of convVars) lastRealRuntimeValuesRef.current[`conversation.${v.name}`] = v.value
    setRuntimeValues((prev) => {
      const next = { ...prev }
      for (const v of envVars) {
        const key = `env.${v.name}`
        if (!overriddenKeysRef.current.has(key)) next[key] = v.value
      }
      for (const v of convVars) {
        const key = `conversation.${v.name}`
        if (!overriddenKeysRef.current.has(key)) next[key] = v.value
      }
      return next
    })
  }, [envVars, convVars])

  const selectedNode = useMemo(() => {
    const id = snapshot.selectedNodeIds[0]
    if (!id) return null
    return snapshot.nodes.find((n) => n.id === id) ?? null
  }, [snapshot.nodes, snapshot.selectedNodeIds])

  const activeEditingNodeId =
    rightDrawer === 'node' && selectedNode && selectedNode.variant !== 'note'
      ? selectedNode.id
      : null
  editingNodeIdRef.current = activeEditingNodeId

  useEffect(() => {
    collabRef.current?.setEditingNode(activeEditingNodeId)
  }, [activeEditingNodeId])

  const globalVariables = useMemo(
    () => buildGlobalWorkflowVariables(envVars, convVars),
    [envVars, convVars]
  )

  const validationIssues = useMemo(
    () =>
      validateWorkflowGraph({
        nodes: snapshot.nodes,
        edges: snapshot.edges,
        entryNodeTypes: ['start'],
        terminalNodeTypes: ['end', 'answer'],
        globalVariables,
        getNodeOutputs: getWorkflowNodeOutputsSchema,
        getContainerScopedVariables,
        extractVariableRefs: extractWorkflowVariableRefs,
        rules: WORKFLOW_VALIDATION_RULES
      }),
    [snapshot.nodes, snapshot.edges, globalVariables]
  )

  const issueCountByNodeId = useMemo(() => {
    const summary: Record<string, CanvasNodeIssueSummary> = {}
    for (const issue of validationIssues) {
      if (!issue.nodeId) continue
      const prev = summary[issue.nodeId] ?? { errors: 0, warnings: 0 }
      summary[issue.nodeId] = {
        errors: prev.errors + (issue.severity === 'error' ? 1 : 0),
        warnings: prev.warnings + (issue.severity === 'warning' ? 1 : 0)
      }
    }
    return summary
  }, [validationIssues])

  const errorIssueCount = useMemo(
    () => validationIssues.filter((i) => i.severity === 'error').length,
    [validationIssues]
  )

  const selectedUpstreamGroups = useMemo<readonly WorkflowVariableGroup[]>(() => {
    if (!selectedNode) return []
    return resolveUpstreamVariables({
      nodeId: selectedNode.id,
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      globalVariables,
      getNodeOutputs: getWorkflowNodeOutputsSchema,
      getContainerScopedVariables,
      runtimeValues,
      overriddenKeys
    })
  }, [selectedNode, snapshot.nodes, snapshot.edges, globalVariables, runtimeValues, overriddenKeys])

  // Child node output groups inside an Iteration / Loop container for output & break selectors.
  const selectedContainerChildGroups = useMemo<readonly WorkflowVariableGroup[]>(() => {
    if (!selectedNode || selectedNode.variant !== 'container') return []
    const children = snapshot.nodes.filter(
      (n) => n.parentId === selectedNode.id && n.variant !== 'note'
    )
    const groups: WorkflowVariableGroup[] = []
    for (const child of children) {
      const schema = getWorkflowNodeOutputsSchema(child)
      if (schema.length === 0) continue
      groups.push({
        id: `child:${child.id}`,
        title: `${child.title} (inside)`,
        scope: 'node',
        nodeId: child.id,
        nodeStatus: child.status,
        icon: child.icon,
        variables: schema.map((out) => {
          const key = out.key ?? `${child.id}.${out.name}`
          return {
            key,
            name: out.name,
            label: out.label ?? out.name,
            type: out.type,
            scope: 'node',
            nodeId: child.id,
            nodeTitle: child.title,
            description: out.description,
            value: runtimeValues[key],
            overridden: overriddenKeys.has(key)
          }
        })
      })
    }
    return groups
  }, [selectedNode, snapshot.nodes, runtimeValues, overriddenKeys])

  const variableUsageMap = useMemo(() => collectAllVariableUsages(snapshot.nodes), [snapshot.nodes])

  const variableInspectorGroups = useMemo<readonly WorkflowVariableGroup[]>(() => {
    const groups: WorkflowVariableGroup[] = []
    for (const scope of ['sys', 'env', 'conversation'] as const) {
      const vars = globalVariables
        .filter((v) => v.scope === scope)
        .map((v) => ({
          ...v,
          value: Object.hasOwn(runtimeValues, v.key) ? runtimeValues[v.key] : v.value,
          overridden: overriddenKeys.has(v.key)
        }))
      if (vars.length > 0) {
        groups.push({
          id: `scope:${scope}`,
          title: scope === 'sys' ? 'System' : scope === 'env' ? 'Environment' : 'Conversation',
          scope,
          variables: vars
        })
      }
    }

    for (const node of snapshot.nodes) {
      if (node.variant === 'note') continue
      const schema = getWorkflowNodeOutputsSchema(node)
      if (schema.length === 0) continue
      groups.push({
        id: `node:${node.id}`,
        title: node.title,
        scope: 'node',
        nodeId: node.id,
        nodeStatus: node.status,
        icon: node.icon,
        variables: schema.map((out) => {
          const key = out.key ?? `${node.id}.${out.name}`
          return {
            key,
            name: out.name,
            label: out.label ?? out.name,
            type: out.type,
            scope: 'node',
            nodeId: node.id,
            nodeTitle: node.title,
            description: out.description,
            value: runtimeValues[key],
            overridden: overriddenKeys.has(key)
          }
        })
      })
    }
    return groups
  }, [globalVariables, snapshot.nodes, runtimeValues, overriddenKeys])

  const totalVariableCount = useMemo(
    () => variableInspectorGroups.reduce((sum, g) => sum + g.variables.length, 0),
    [variableInspectorGroups]
  )

  const startInputFields = useMemo(() => buildStartRunInputFields(snapshot.nodes), [snapshot.nodes])

  // Derive singleStepInputFields strictly from extractWorkflowVariableRefs(selectedNode) without truncation.
  const singleStepInputFields = useMemo<readonly WorkflowRunInputField[]>(() => {
    if (!selectedNode) return []
    if (selectedNode.type === 'start') {
      return buildStartRunInputFields([selectedNode])
    }
    const refs = extractWorkflowVariableRefs(selectedNode)
    const knownDefs = new Map<string, WorkflowVariableDefinition>()
    for (const group of [...selectedUpstreamGroups, ...selectedContainerChildGroups]) {
      for (const v of group.variables) knownDefs.set(v.key, v)
    }
    for (const gv of globalVariables) {
      if (!knownDefs.has(gv.key)) knownDefs.set(gv.key, gv)
    }
    return refs
      .filter((key) => !knownDefs.get(key)?.secret)
      .map<WorkflowRunInputField>((key) => {
        const def = knownDefs.get(key)
        const currentVal = Object.hasOwn(runtimeValues, key) ? runtimeValues[key] : def?.value
        return {
          name: key,
          label: def?.nodeTitle ? `${def.nodeTitle} · ${def.name}` : key,
          type:
            def?.type === 'number'
              ? 'number'
              : def?.type === 'boolean'
                ? 'boolean'
                : def?.type === 'array' || def?.type === 'object'
                  ? 'json'
                  : 'text',
          required: false,
          defaultValue: currentVal
        }
      })
  }, [
    selectedNode,
    selectedUpstreamGroups,
    selectedContainerChildGroups,
    globalVariables,
    runtimeValues
  ])

  const mergedRunLogs = useMemo<readonly WorkflowLogRow[]>(() => {
    const byId = new Map<string, WorkflowLogRow>()
    for (const rec of sessionRuns) {
      byId.set(rec.id, { record: rec, source: 'session' })
    }
    for (const rec of cloudRuns) {
      if (!byId.has(rec.id)) {
        byId.set(rec.id, { record: rec, source: 'cloud' })
      } else {
        byId.set(rec.id, { record: rec, source: 'cloud' })
      }
    }
    return Array.from(byId.values()).toSorted((a, b) =>
      String(b.record.startedAt ?? '').localeCompare(String(a.record.startedAt ?? ''))
    )
  }, [sessionRuns, cloudRuns])

  const broadcastStudioMeta = useCallback((patch: Partial<WorkflowSyncMeta>) => {
    const nextMeta: WorkflowSyncMeta = {
      workflowName: patch.workflowName ?? metaRef.current.workflowName,
      envVars: patch.envVars ?? metaRef.current.envVars,
      convVars: patch.convVars ?? metaRef.current.convVars
    }
    metaRef.current = nextMeta
    collabRef.current?.broadcastMeta(nextMeta)
  }, [])

  const focusAndFlashNode = useCallback(
    (nodeId: string, openEditor = true) => {
      setStudioMode('orchestrate')
      controller.selectNodes([nodeId], 'replace')
      window.requestAnimationFrame(() => {
        const wrap = canvasWrapRef.current
        if (wrap && wrap.clientWidth > 0 && wrap.clientHeight > 0) {
          controller.focusNode(nodeId, { width: wrap.clientWidth, height: wrap.clientHeight })
        }
      })
      if (openEditor) {
        lastOpenedNodeIdRef.current = nodeId
        setRightDrawer('node')
        setNodeDrawerTab('settings')
      }
      setHighlightedNodeIds([nodeId])
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current)
      highlightTimerRef.current = window.setTimeout(() => {
        highlightTimerRef.current = null
        setHighlightedNodeIds([])
      }, 1800)
    },
    [controller]
  )

  const handleUpdateSelectedNodeData = useCallback(
    (node: CanvasNode, nextData: unknown) => {
      const nextOutputs = buildDynamicOutputs(node.type, nextData)
      const prevSig = (node.outputs ?? []).map((p) => `${p.id}:${p.label ?? ''}`).join('|')
      const nextSig = nextOutputs.map((p) => `${p.id}:${p.label ?? ''}`).join('|')
      const nextScoped =
        node.type === 'loop' || node.type === 'iteration'
          ? getContainerScopedVariables({ ...node, data: nextData })
          : undefined

      if (prevSig !== nextSig) {
        const validPortIds = new Set(nextOutputs.map((p) => p.id))
        const snap = controller.getSnapshot()
        const staleEdgeIds = snap.edges
          .filter((e) => e.source === node.id && !validPortIds.has(e.sourcePort))
          .map((e) => e.id)
        controller.beginTransaction()
        controller.updateNode(node.id, {
          outputs: nextOutputs,
          scopedVariables: nextScoped,
          data: nextData
        })
        if (staleEdgeIds.length > 0) {
          controller.removeEdges(staleEdgeIds)
        }
        controller.commitTransaction()
      } else if (nextScoped) {
        controller.updateNode(node.id, { scopedVariables: nextScoped, data: nextData })
      } else {
        controller.updateNodeData(node.id, nextData)
      }
    },
    [controller]
  )

  const resetCanvasRunVisuals = useCallback(() => {
    const snap = controller.getSnapshot()
    for (const node of snap.nodes) {
      controller.setNodeStatus(node.id, 'idle', { statusText: undefined, durationMs: undefined })
    }
    for (const edge of snap.edges) {
      controller.updateEdge(edge.id, { status: 'idle', animated: false })
    }
  }, [controller])

  const collectOverriddenRuntimeValues = useCallback(
    (extra?: Readonly<Record<string, unknown>>): Record<string, unknown> => {
      const map: Record<string, unknown> = {}
      for (const key of overriddenKeysRef.current) {
        map[key] = runtimeValuesRef.current[key]
      }
      if (extra) {
        for (const [k, v] of Object.entries(extra)) {
          map[k] = v
        }
      }
      return map
    },
    []
  )

  const mergeRealStepOutputs = useCallback((nodeId: string, outputs: unknown) => {
    if (!outputs || typeof outputs !== 'object' || Array.isArray(outputs)) return
    const entries = Object.entries(outputs)
    for (const [k, v] of entries) {
      lastRealRuntimeValuesRef.current[`${nodeId}.${k}`] = v
    }
    setRuntimeValues((prev) => {
      const next = { ...prev }
      for (const [k, v] of entries) {
        const fullKey = `${nodeId}.${k}`
        if (!overriddenKeysRef.current.has(fullKey)) {
          next[fullKey] = v
        }
      }
      return next
    })
  }, [])

  const handleRunSingleNode = useCallback(
    async (node: CanvasNode, inputOverrides?: Record<string, unknown>) => {
      if (node.variant === 'note') return

      controller.selectNodes([node.id], 'replace')
      lastOpenedNodeIdRef.current = node.id
      setRightDrawer('node')
      setNodeDrawerTab('last-run')

      // When triggered from Play button without explicit overrides, inspect missing referenced inputs first.
      if (inputOverrides === undefined && node.type !== 'start') {
        const refs = extractWorkflowVariableRefs(node)
        const missing = refs.some((refKey) => {
          const val = runtimeValuesRef.current[refKey]
          return val === undefined || val === ''
        })
        if (missing) {
          setSingleStepRunTab('input')
          return
        }
      }

      const prevAbort = stepAbortRefs.current.get(node.id)
      prevAbort?.abort()
      const abortCtrl = new AbortController()
      stepAbortRefs.current.set(node.id, abortCtrl)

      setSingleStepRunTab('result')
      controller.setNodeStatus(node.id, 'running', { statusText: 'Running', durationMs: undefined })

      const tempRunId = `step-${Date.now()}`
      const startedAt = new Date().toISOString()
      const snap = controller.getSnapshot()
      const currentNodesMap = new Map(snap.nodes.map((n) => [n.id, n]))

      setNodeLastRuns((prev) => ({
        ...prev,
        [node.id]: {
          id: tempRunId,
          mode: 'single-step',
          status: 'running',
          targetNodeId: node.id,
          targetNodeTitle: node.title,
          startedAt,
          inputs: inputOverrides ?? {},
          steps: [
            {
              id: `step-${node.id}`,
              nodeId: node.id,
              title: node.title,
              nodeType: node.type,
              icon: node.icon,
              status: 'running',
              startOffsetMs: 0,
              startedAt
            }
          ]
        }
      }))

      const serialized = controller.serialize()
      const overriddenRuntimeValues = collectOverriddenRuntimeValues(inputOverrides)
      const requestBody = {
        workflowId: docId,
        workflowName,
        nodes: serializeNodesForBackend(serialized.nodes),
        edges: serialized.edges,
        inputs:
          node.type === 'start' && inputOverrides ? inputOverrides : lastFormInputsRef.current,
        envVars,
        convVars,
        overriddenRuntimeValues,
        targetNodeId: node.id,
        allowExternalHttp: true
      }

      try {
        await streamSsePost(
          '/api/workflows/run-stream',
          requestBody,
          (eventName, data) => {
            if (!data || typeof data !== 'object') return
            if (eventName === 'step_end') {
              // Why: FastAPI step_end event carries WorkflowRunStepResult JSON matching BackendRunStepPayload.
              const step = mapBackendStep(data as BackendRunStepPayload, currentNodesMap)
              controller.setNodeStatus(step.nodeId, step.status, {
                statusText:
                  step.status === 'success'
                    ? 'Succeeded'
                    : step.status === 'error'
                      ? 'Failed'
                      : 'Skipped',
                durationMs: step.durationMs
              })
              mergeRealStepOutputs(step.nodeId, step.outputs)
              setNodeLastRuns((prev) => {
                const existing = prev[node.id]
                const nextSteps = existing
                  ? [...existing.steps.filter((s) => s.id !== step.id), step]
                  : [step]
                return {
                  ...prev,
                  [node.id]: {
                    id: existing?.id ?? tempRunId,
                    mode: 'single-step',
                    status: step.status === 'error' ? 'error' : 'running',
                    targetNodeId: node.id,
                    targetNodeTitle: node.title,
                    startedAt: existing?.startedAt ?? startedAt,
                    durationMs: step.durationMs,
                    totalTokens: step.tokens,
                    inputs:
                      step.inputs && typeof step.inputs === 'object'
                        ? // Why: Narrow step inputs object to record for WorkflowRunRecord.
                          (step.inputs as Readonly<Record<string, unknown>>)
                        : inputOverrides,
                    outputs: step.outputs,
                    error: step.error,
                    steps: nextSteps
                  }
                }
              })
            } else if (eventName === 'run_end') {
              // Why: FastAPI run_end event carries WorkflowExecuteResponse JSON matching BackendRunPayload.
              const payload = data as BackendRunPayload
              const finalRec = mapBackendRun(payload, currentNodesMap, node.id)
              setNodeLastRuns((prev) => ({ ...prev, [node.id]: finalRec }))
              setSessionRuns((prev) =>
                [finalRec, ...prev.filter((r) => r.id !== finalRec.id)].slice(0, 30)
              )
              if (payload.runtimeValues && typeof payload.runtimeValues === 'object') {
                for (const [k, v] of Object.entries(payload.runtimeValues)) {
                  lastRealRuntimeValuesRef.current[k] = v
                }
                setRuntimeValues((prev) => {
                  const next = { ...prev }
                  for (const [k, v] of Object.entries(payload.runtimeValues ?? {})) {
                    if (!overriddenKeysRef.current.has(k)) next[k] = v
                  }
                  return next
                })
              }
            }
          },
          { signal: abortCtrl.signal }
        )
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return
        if (isBackendUnreachableError(err)) {
          const fallback = executeWorkflowLocally({
            nodes: snap.nodes,
            edges: snap.edges,
            envVars,
            convVars,
            inputs:
              node.type === 'start' && inputOverrides ? inputOverrides : lastFormInputsRef.current,
            overriddenRuntimeValues,
            targetNodeId: node.id
          })
          const status = fallback.nodeStatuses[node.id] ?? 'success'
          controller.setNodeStatus(node.id, status, {
            statusText: status === 'error' ? 'Failed' : 'Succeeded',
            durationMs: fallback.nodeDurations[node.id]
          })
          for (const [k, v] of Object.entries(fallback.runtimeValues)) {
            lastRealRuntimeValuesRef.current[k] = v
          }
          setRuntimeValues((prev) => {
            const next = { ...prev }
            for (const [k, v] of Object.entries(fallback.runtimeValues)) {
              if (!overriddenKeysRef.current.has(k)) next[k] = v
            }
            return next
          })
          setNodeLastRuns((prev) => ({ ...prev, [node.id]: fallback.run }))
          setSessionRuns((prev) => [fallback.run, ...prev].slice(0, 30))
        } else {
          const errMsg = err instanceof Error ? err.message : 'Single-step execution failed.'
          controller.setNodeStatus(node.id, 'error', { statusText: 'Failed' })
          setNodeLastRuns((prev) => ({
            ...prev,
            [node.id]: {
              id: tempRunId,
              mode: 'single-step',
              status: 'error',
              targetNodeId: node.id,
              targetNodeTitle: node.title,
              startedAt,
              error: errMsg,
              steps: []
            }
          }))
        }
      } finally {
        if (stepAbortRefs.current.get(node.id) === abortCtrl) {
          stepAbortRefs.current.delete(node.id)
        }
      }
    },
    [
      collectOverriddenRuntimeValues,
      controller,
      convVars,
      docId,
      envVars,
      mergeRealStepOutputs,
      workflowName
    ]
  )

  const handleStopSingleNode = useCallback(
    (nodeId: string) => {
      const ctrl = stepAbortRefs.current.get(nodeId)
      if (ctrl) {
        ctrl.abort()
        stepAbortRefs.current.delete(nodeId)
      }
      controller.setNodeStatus(nodeId, 'idle', { statusText: undefined, durationMs: undefined })
      setNodeLastRuns((prev) => {
        const existing = prev[nodeId]
        return existing ? { ...prev, [nodeId]: { ...existing, status: 'aborted' } } : prev
      })
    },
    [controller]
  )

  const handleStartWorkflowRun = useCallback(
    async (
      formInputs: Record<string, unknown>,
      options?: { readonly startFromNodeId?: string }
    ) => {
      workflowAbortRef.current?.abort()
      const abortCtrl = new AbortController()
      workflowAbortRef.current = abortCtrl

      lastFormInputsRef.current = formInputs
      resetCanvasRunVisuals()
      setStudioMode('orchestrate')
      setRightDrawer('run')
      setWorkflowRunTab('tracing')

      const snap = controller.getSnapshot()
      const currentNodesMap = new Map(snap.nodes.map((n) => [n.id, n]))
      const serialized = controller.serialize()
      const overriddenRuntimeValues = collectOverriddenRuntimeValues()
      const tempRunId = `run-${Date.now()}`
      const startedAt = new Date().toISOString()
      const completedNodeIds = new Set<string>()

      setWorkflowRun({
        id: tempRunId,
        mode: 'workflow',
        status: 'running',
        startedAt,
        inputs: formInputs,
        steps: []
      })

      const requestBody = {
        workflowId: docId,
        workflowName,
        nodes: serializeNodesForBackend(serialized.nodes),
        edges: serialized.edges,
        inputs: formInputs,
        envVars,
        convVars,
        overriddenRuntimeValues,
        startFromNodeId: options?.startFromNodeId,
        allowExternalHttp: true
      }

      try {
        await streamSsePost(
          '/api/workflows/run-stream',
          requestBody,
          (eventName, data) => {
            if (!data || typeof data !== 'object') return

            if (eventName === 'run_start') {
              // Why: FastAPI run_start event sends id and startedAt metadata.
              const startEv = data as { readonly id?: string; readonly startedAt?: string }
              setWorkflowRun((prev) =>
                prev
                  ? {
                      ...prev,
                      id: startEv.id ?? prev.id,
                      startedAt: startEv.startedAt ?? prev.startedAt
                    }
                  : prev
              )
            } else if (eventName === 'step_start') {
              // Why: FastAPI step_start event matches BackendRunStepPayload fields.
              const step = mapBackendStep(data as BackendRunStepPayload, currentNodesMap)
              controller.setNodeStatus(step.nodeId, 'running', {
                statusText: 'Running',
                durationMs: undefined
              })
              for (const edge of snap.edges) {
                if (edge.target === step.nodeId && completedNodeIds.has(edge.source)) {
                  controller.updateEdge(edge.id, { status: 'running', animated: true })
                }
              }
              setWorkflowRun((prev) =>
                prev
                  ? {
                      ...prev,
                      steps: [...prev.steps.filter((s) => s.id !== step.id), step]
                    }
                  : prev
              )
            } else if (eventName === 'step_end') {
              // Why: FastAPI step_end event carries WorkflowRunStepResult payload.
              const step = mapBackendStep(data as BackendRunStepPayload, currentNodesMap)
              if (step.status === 'success') completedNodeIds.add(step.nodeId)
              controller.setNodeStatus(step.nodeId, step.status, {
                statusText:
                  step.status === 'success'
                    ? 'Succeeded'
                    : step.status === 'error'
                      ? 'Failed'
                      : 'Skipped',
                durationMs: step.durationMs
              })
              for (const edge of snap.edges) {
                if (edge.target === step.nodeId) {
                  if (step.status === 'skipped') {
                    controller.updateEdge(edge.id, { status: 'skipped', animated: false })
                  } else if (completedNodeIds.has(edge.source) || edge.source === step.nodeId) {
                    controller.updateEdge(edge.id, {
                      status: step.status === 'error' ? 'error' : 'success',
                      animated: false
                    })
                  }
                }
              }
              mergeRealStepOutputs(step.nodeId, step.outputs)

              setNodeLastRuns((prev) => ({
                ...prev,
                [step.nodeId]: {
                  id: step.id,
                  mode: 'single-step',
                  status: step.status === 'error' ? 'error' : 'success',
                  targetNodeId: step.nodeId,
                  targetNodeTitle: step.title,
                  startedAt: step.startedAt,
                  durationMs: step.durationMs,
                  totalTokens: step.tokens,
                  outputs: step.outputs,
                  error: step.error,
                  steps: [step]
                }
              }))

              setWorkflowRun((prev) => {
                if (!prev) return prev
                const exists = prev.steps.some((s) => s.id === step.id)
                const nextSteps = exists
                  ? prev.steps.map((s) => (s.id === step.id ? step : s))
                  : [...prev.steps, step]
                return { ...prev, steps: nextSteps }
              })
            } else if (eventName === 'run_end') {
              // Why: FastAPI run_end event carries final WorkflowExecuteResponse payload.
              const payload = data as BackendRunPayload
              const finalRec = mapBackendRun(payload, currentNodesMap)
              setWorkflowRun(finalRec)
              setWorkflowRunTab('result')
              setSessionRuns((prev) =>
                [finalRec, ...prev.filter((r) => r.id !== finalRec.id)].slice(0, 30)
              )
              if (payload.runtimeValues && typeof payload.runtimeValues === 'object') {
                for (const [k, v] of Object.entries(payload.runtimeValues)) {
                  lastRealRuntimeValuesRef.current[k] = v
                }
                setRuntimeValues((prev) => {
                  const next = { ...prev }
                  for (const [k, v] of Object.entries(payload.runtimeValues ?? {})) {
                    if (!overriddenKeysRef.current.has(k)) next[k] = v
                  }
                  return next
                })
              }
            }
          },
          { signal: abortCtrl.signal }
        )
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return
        if (isBackendUnreachableError(err)) {
          const fallback = executeWorkflowLocally({
            nodes: snap.nodes,
            edges: snap.edges,
            envVars,
            convVars,
            inputs: formInputs,
            overriddenRuntimeValues,
            startFromNodeId: options?.startFromNodeId
          })
          for (const [nid, st] of Object.entries(fallback.nodeStatuses)) {
            controller.setNodeStatus(nid, st, {
              statusText: st === 'success' ? 'Succeeded' : st === 'error' ? 'Failed' : 'Skipped',
              durationMs: fallback.nodeDurations[nid]
            })
          }
          for (const [eid, st] of Object.entries(fallback.edgeStatuses)) {
            controller.updateEdge(eid, { status: st, animated: false })
          }
          for (const [k, v] of Object.entries(fallback.runtimeValues)) {
            lastRealRuntimeValuesRef.current[k] = v
          }
          setRuntimeValues((prev) => {
            const next = { ...prev }
            for (const [k, v] of Object.entries(fallback.runtimeValues)) {
              if (!overriddenKeysRef.current.has(k)) next[k] = v
            }
            return next
          })
          setWorkflowRun(fallback.run)
          setWorkflowRunTab('result')
          setSessionRuns((prev) => [fallback.run, ...prev].slice(0, 30))
        } else {
          const errMsg = err instanceof Error ? err.message : 'Workflow execution failed.'
          setWorkflowRun((prev) =>
            prev
              ? { ...prev, status: 'error', error: errMsg }
              : {
                  id: tempRunId,
                  mode: 'workflow',
                  status: 'error',
                  startedAt,
                  inputs: formInputs,
                  error: errMsg,
                  steps: []
                }
          )
        }
      } finally {
        if (workflowAbortRef.current === abortCtrl) {
          workflowAbortRef.current = null
        }
      }
    },
    [
      collectOverriddenRuntimeValues,
      controller,
      convVars,
      docId,
      envVars,
      mergeRealStepOutputs,
      resetCanvasRunVisuals,
      workflowName
    ]
  )

  const handleStopRun = useCallback(() => {
    workflowAbortRef.current?.abort()
    workflowAbortRef.current = null
    resetCanvasRunVisuals()
    setWorkflowRun((prev) => (prev ? { ...prev, status: 'aborted' } : null))
  }, [resetCanvasRunVisuals])

  const handlePublishVersion = useCallback(
    async (label: string, notes: string) => {
      if (errorIssueCount > 0) return
      setIsPublishing(true)
      const serialized = controller.serialize()
      const localSnapshot: WorkflowVersionSnapshot = {
        id: `ver-${Date.now()}`,
        label,
        notes,
        createdAt: new Date().toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        }),
        graph: serialized,
        envVars,
        convVars
      }
      try {
        if (user) {
          // Ensure workflow doc exists in FastAPI/Firestore before publishing a snapshot.
          await persistWorkflowToCloud({ interactiveAuth: false })
          const res = await apiRequest<{ readonly version?: WorkflowVersionSnapshot }>(
            `/api/workflows/${encodeURIComponent(docId)}/publish`,
            {
              method: 'POST',
              body: {
                label,
                notes,
                nodes: serialized.nodes,
                edges: serialized.edges,
                envVars,
                convVars,
                viewport: serialized.viewport
              }
            }
          ).catch(() => null)
          const published = res?.version ?? localSnapshot
          setVersions((prev) => [published, ...prev.filter((v) => v.id !== published.id)])
        } else {
          setVersions((prev) => [localSnapshot, ...prev])
        }
      } finally {
        setIsPublishing(false)
      }
    },
    [controller, convVars, docId, envVars, errorIssueCount, persistWorkflowToCloud, user]
  )

  const loadPreset = useCallback(
    (preset: WorkflowPreset) => {
      workflowAbortRef.current?.abort()
      for (const ctrl of stepAbortRefs.current.values()) ctrl.abort()
      stepAbortRefs.current.clear()

      controller.replaceGraph(preset.nodes, preset.edges, { recordHistory: true })
      setWorkflowName(preset.name)
      setActiveWorkflowId(preset.id)
      setEnvVars(preset.envVars)
      setConvVars(preset.convVars)
      const baseline = buildBaselineRuntimeValues(preset.envVars, preset.convVars)
      lastRealRuntimeValuesRef.current = { ...baseline }
      setRuntimeValues(baseline)
      setOverriddenKeys(new Set())
      setWorkflowRun(null)
      setNodeLastRuns({})
      setVersions([
        {
          id: `ver-base-${preset.id}`,
          label: 'v1.0',
          notes: preset.description,
          createdAt: 'Baseline',
          graph: controller.serialize(),
          envVars: preset.envVars,
          convVars: preset.convVars
        }
      ])
      lastOpenedNodeIdRef.current = null
      setRightDrawer('closed')
      setPresetMenuOpen(false)
      setIsDirty(false)
      lastSavedSignatureRef.current = ''
      broadcastStudioMeta({
        workflowName: preset.name,
        envVars: preset.envVars,
        convVars: preset.convVars
      })
      window.requestAnimationFrame(() => {
        const wrap = canvasWrapRef.current
        if (wrap && wrap.clientWidth > 0 && wrap.clientHeight > 0) {
          controller.fitView({ width: wrap.clientWidth, height: wrap.clientHeight })
        }
      })
    },
    [controller, broadcastStudioMeta]
  )

  const loadSavedWorkflow = useCallback(
    (wf: SavedWorkflowRecord) => {
      workflowAbortRef.current?.abort()
      for (const ctrl of stepAbortRefs.current.values()) ctrl.abort()
      stepAbortRefs.current.clear()

      if (wf.nodes && wf.edges) {
        controller.deserialize({
          version: 1,
          nodes: wf.nodes,
          edges: wf.edges,
          viewport: controller.getSnapshot().viewport
        })
      }
      setActiveWorkflowId(wf.id)
      setWorkflowName(wf.name)
      const nextEnv = wf.envVars ?? envVars
      const nextConv = wf.convVars ?? convVars
      setEnvVars(nextEnv)
      setConvVars(nextConv)
      const baseline = buildBaselineRuntimeValues(nextEnv, nextConv)
      lastRealRuntimeValuesRef.current = { ...baseline }
      setRuntimeValues(baseline)
      setOverriddenKeys(new Set())
      if (Array.isArray(wf.versions) && wf.versions.length > 0) {
        setVersions(wf.versions)
      } else {
        setVersions([
          {
            id: `ver-loaded-${wf.id}`,
            label: 'v1.0',
            notes: 'Loaded from Cloud',
            createdAt: wf.updatedAt ? new Date(wf.updatedAt).toLocaleString() : 'Cloud',
            graph: controller.serialize(),
            envVars: nextEnv,
            convVars: nextConv
          }
        ])
      }
      if (Array.isArray(wf.runs) && wf.runs.length > 0) {
        const loadedMap = new Map(controller.getSnapshot().nodes.map((n) => [n.id, n]))
        setCloudRuns(
          wf.runs.map((r) =>
            // Why: Saved Firestore run objects conform to BackendRunPayload shape.
            mapBackendRun(r as unknown as BackendRunPayload, loadedMap)
          )
        )
      }
      void fetchCloudRuns(wf.id)
      setWorkflowRun(null)
      setNodeLastRuns({})
      setRightDrawer('closed')
      setPresetMenuOpen(false)
      setIsDirty(false)
      lastSavedSignatureRef.current = ''
      broadcastStudioMeta({ workflowName: wf.name, envVars: nextEnv, convVars: nextConv })
      window.requestAnimationFrame(() => {
        const wrap = canvasWrapRef.current
        if (wrap && wrap.clientWidth > 0 && wrap.clientHeight > 0) {
          controller.fitView({ width: wrap.clientWidth, height: wrap.clientHeight })
        }
      })
    },
    [broadcastStudioMeta, controller, convVars, envVars, fetchCloudRuns]
  )

  const handleJumpToPeer = useCallback(
    (peer: CanvasCollaborator) => {
      const target = getPeerJumpTarget(peer)
      const wrap = canvasWrapRef.current
      if (!wrap || wrap.clientWidth <= 0 || wrap.clientHeight <= 0) return
      if (target.nodeId) {
        controller.focusNode(target.nodeId, { width: wrap.clientWidth, height: wrap.clientHeight })
      } else if (target.cursor) {
        const zoom = controller.getSnapshot().viewport.zoom
        controller.setViewport({
          x: wrap.clientWidth / 2 - target.cursor.x * zoom,
          y: wrap.clientHeight / 2 - target.cursor.y * zoom,
          zoom
        })
      }
    },
    [controller]
  )

  const dslJson = useMemo(() => {
    if (!dslOpen) return ''
    const doc: WorkflowDslDocument = {
      schemaVersion: 1,
      name: workflowName,
      exportedAt: new Date().toISOString(),
      graph: currentSerializedGraph,
      envVars,
      convVars
    }
    return JSON.stringify(doc, null, 2)
  }, [dslOpen, workflowName, envVars, convVars, currentSerializedGraph])

  const handleImportDsl = useCallback(
    (raw: string): string | null => {
      try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed !== 'object' || parsed === null || !('graph' in parsed)) {
          return 'Invalid DSL payload: missing "graph" field.'
        }
        // Why: Verified parsed payload is a non-null object containing graph.
        const doc = parsed as Partial<WorkflowDslDocument>
        if (!doc.graph) return 'Invalid DSL payload: missing "graph".'
        const nextEnvVars =
          doc.envVars !== undefined ? parseValidEnvVariables(doc.envVars) : envVars
        if (doc.envVars !== undefined && !nextEnvVars) {
          return 'Invalid DSL payload: malformed "envVars" list.'
        }
        const nextConvVars =
          doc.convVars !== undefined ? parseValidEnvVariables(doc.convVars) : convVars
        if (doc.convVars !== undefined && !nextConvVars) {
          return 'Invalid DSL payload: malformed "convVars" list.'
        }

        controller.deserialize(doc.graph)
        workflowAbortRef.current?.abort()
        setWorkflowRun(null)
        setNodeLastRuns({})
        lastOpenedNodeIdRef.current = null
        setRightDrawer('closed')

        const nextName =
          typeof doc.name === 'string' && doc.name.trim() ? doc.name.trim() : workflowName
        setWorkflowName(nextName)
        if (nextEnvVars) setEnvVars(nextEnvVars)
        if (nextConvVars) setConvVars(nextConvVars)
        broadcastStudioMeta({
          workflowName: nextName,
          envVars: nextEnvVars ?? envVars,
          convVars: nextConvVars ?? convVars
        })
        return null
      } catch (err) {
        return err instanceof Error ? err.message : 'Failed to parse DSL JSON.'
      }
    },
    [controller, broadcastStudioMeta, workflowName, envVars, convVars]
  )

  const selectedNodeHeaderMenuItems = useMemo<readonly CanvasMenuItem[]>(() => {
    if (!selectedNode || selectedNode.variant === 'note') return []
    return [
      {
        id: 'node-run',
        label: 'Run this step',
        icon: <Play size={12.5} />,
        onSelect: () => {
          void handleRunSingleNode(selectedNode)
        }
      },
      {
        id: 'node-rerun-from',
        label: 'Run downstream from here',
        icon: <RotateCw size={12.5} />,
        onSelect: () => {
          void handleStartWorkflowRun(lastFormInputsRef.current, {
            startFromNodeId: selectedNode.id
          })
        }
      },
      { type: 'separator', id: 'node-sep' },
      {
        id: 'node-duplicate',
        label: 'Duplicate node',
        icon: <Copy size={12.5} />,
        onSelect: () => {
          controller.selectNodes([selectedNode.id], 'replace')
          controller.duplicateSelection()
        }
      },
      {
        id: 'node-delete',
        label: 'Delete node',
        icon: <Trash2 size={12.5} />,
        danger: true,
        onSelect: () => {
          controller.removeNodes([selectedNode.id], { cascadeChildren: true })
          setRightDrawer('closed')
        }
      }
    ]
  }, [controller, handleRunSingleNode, handleStartWorkflowRun, selectedNode])

  const isRunning = workflowRun?.status === 'running'
  const hasRightDrawerContent =
    rightDrawer !== 'closed' &&
    (rightDrawer !== 'node' || (selectedNode !== null && selectedNode.variant !== 'note'))

  const variableTriggerPill = (
    <button
      type="button"
      aria-pressed={varsOpen}
      onClick={() => setVarsOpen(true)}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface/92 px-3 text-[11.5px] font-medium text-kumi-fg shadow-md backdrop-blur-md transition-colors hover:border-kumi-border-strong"
    >
      <Braces size={12.5} className="text-kumi-ring" />
      <span>Variable Inspect</span>
      <span className="rounded-full bg-kumi-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg-muted">
        {totalVariableCount}
      </span>
      {overriddenKeys.size > 0 ? (
        <span className="rounded-full bg-kumi-warning/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-kumi-warning">
          {overriddenKeys.size} mocked
        </span>
      ) : null}
    </button>
  )

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-bg text-kumi-fg">
      {/* Translucent Studio Top Bar */}
      <header className="z-40 flex h-12 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface/92 px-3 backdrop-blur-md">
        {/* Left: Back, Title, Autosave/Dirty Dot, Templates Switcher */}
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <TaskViewBackButton compact />
          <span className="h-4 w-px flex-shrink-0 bg-kumi-border" aria-hidden="true" />

          <input
            type="text"
            value={workflowName}
            aria-label="Workflow name"
            onChange={(e) => {
              const next = e.target.value
              setWorkflowName(next)
              broadcastStudioMeta({ workflowName: next })
            }}
            className="w-36 truncate rounded-md px-1.5 py-0.5 text-[13px] font-semibold tracking-tight text-kumi-fg outline-none hover:bg-kumi-surface-hover focus:bg-kumi-surface-subtle focus:ring-1 focus:ring-kumi-ring sm:w-48"
          />

          {/* Live Autosave / Dirty / Unpublished Status Indicator */}
          <span
            title={
              saveState === 'saving'
                ? 'Autosaving workflow draft to cloud…'
                : isDirty
                  ? 'Unsaved edits in working draft'
                  : hasUnpublishedChanges
                    ? 'Draft differs from latest published snapshot'
                    : 'All changes saved and published'
            }
            className="hidden items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10px] text-kumi-fg-muted xl:inline-flex"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                saveState === 'saving'
                  ? 'animate-pulse bg-kumi-info'
                  : isDirty || hasUnpublishedChanges
                    ? 'bg-kumi-warning'
                    : 'bg-kumi-success'
              }`}
            />
            <span>
              {saveState === 'saving'
                ? 'Saving…'
                : saveState === 'saved'
                  ? 'Saved'
                  : isDirty
                    ? 'Unsaved'
                    : hasUnpublishedChanges
                      ? 'Unpublished'
                      : 'Synced'}
            </span>
          </span>

          {/* Always-Accessible Templates & Saved Workflows Switcher */}
          <div ref={presetMenuRef} className="relative">
            <button
              type="button"
              aria-expanded={presetMenuOpen}
              onClick={() => setPresetMenuOpen((prev) => !prev)}
              className="inline-flex h-7 items-center gap-1 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:text-kumi-fg"
            >
              <Layers size={12} aria-hidden="true" />
              <span className="hidden sm:inline">Templates</span>
              <ChevronDown size={11} aria-hidden="true" />
            </button>
            {presetMenuOpen ? (
              <div className="absolute start-0 top-full z-50 mt-1.5 w-80 rounded-xl border border-kumi-border-strong bg-kumi-surface p-1.5 shadow-xl">
                {savedWorkflows.length > 0 ? (
                  <div className="mb-1.5 border-b border-kumi-border pb-1.5">
                    <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                      Saved Cloud Workflows
                    </div>
                    {savedWorkflows.map((wf) => (
                      <button
                        key={wf.id}
                        type="button"
                        onClick={() => loadSavedWorkflow(wf)}
                        className="flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-kumi-surface-hover"
                      >
                        <span className="text-[12px] font-semibold text-kumi-fg">{wf.name}</span>
                        <span className="text-[10px] text-kumi-fg-muted">
                          {wf.description || `${wf.nodes?.length ?? 0} nodes`}
                          {wf.versions?.length ? ` · ${wf.versions.length} versions` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                  Beacon Studio Templates
                </div>
                {PRESET_SUMMARIES.map((summary) => {
                  const active = summary.id === activeWorkflowId
                  return (
                    <button
                      key={summary.id}
                      type="button"
                      onClick={() => loadPreset(summary.factory())}
                      className={`flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                        active ? 'bg-kumi-ring/10 text-kumi-fg' : 'hover:bg-kumi-surface-hover'
                      }`}
                    >
                      <span className="text-[12px] font-semibold text-kumi-fg">{summary.name}</span>
                      <span className="text-[10.5px] leading-snug text-kumi-fg-muted">
                        {summary.description}
                      </span>
                    </button>
                  )
                })}
              </div>
            ) : null}
          </div>
        </div>

        {/* Center: Orchestrate | Run Logs Mode Switcher */}
        <div className="flex-shrink-0">
          <WorkflowSegmentedControl
            value={studioMode}
            size="sm"
            ariaLabel="Studio mode"
            options={[
              { value: 'orchestrate', label: 'Orchestrate', icon: <GitBranch size={11.5} /> },
              {
                value: 'logs',
                label: mergedRunLogs.length > 0 ? `Run Logs (${mergedRunLogs.length})` : 'Run Logs',
                icon: <ScrollText size={11.5} />
              }
            ]}
            onValueChange={(next) => {
              if (next === 'orchestrate' || next === 'logs') setStudioMode(next)
            }}
          />
        </div>

        {/* Right: Collaborators, Split Test Run | Logs, ENV/CONV/Checklist/History, Publish Popover */}
        <div className="flex items-center gap-1.5">
          <OnlineUsersBar
            collaborators={collabSnapshot.collaborators}
            lastSyncedAt={collabSnapshot.lastSyncedAt}
            onJumpToPeer={handleJumpToPeer}
            onOpenSecondTab={() => window.open(window.location.href, '_blank', 'noopener')}
          />

          {/* Split Test Run | Run Logs Trigger */}
          <div className="inline-flex items-center overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-surface shadow-2xs">
            <button
              type="button"
              aria-pressed={studioMode === 'orchestrate' && rightDrawer === 'run'}
              onClick={() => {
                setStudioMode('orchestrate')
                setRightDrawer((prev) => (prev === 'run' ? 'closed' : 'run'))
              }}
              className="inline-flex h-7 items-center gap-1.5 bg-kumi-accent px-2.5 text-[11.5px] font-semibold text-kumi-accent-fg transition-opacity hover:opacity-90"
            >
              <Play size={11} fill="currentColor" />
              <span className="hidden sm:inline">{isRunning ? 'Running…' : 'Test Run'}</span>
            </button>
            <button
              type="button"
              title="Open Run Logs"
              aria-label="Open Run Logs"
              aria-pressed={studioMode === 'logs'}
              onClick={() => setStudioMode((prev) => (prev === 'logs' ? 'orchestrate' : 'logs'))}
              className={`inline-flex h-7 items-center gap-1 border-l border-kumi-border px-2 text-[11px] font-medium transition-colors ${
                studioMode === 'logs'
                  ? 'bg-kumi-ring/12 text-kumi-fg'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <Clock size={12} />
              {mergedRunLogs.length > 0 ? (
                <span className="font-mono text-[10px]">{mergedRunLogs.length}</span>
              ) : null}
            </button>
          </div>

          {/* Context Drawer Group: ENV | CONV | Checklist | Version History */}
          <div className="inline-flex items-center overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-surface">
            <button
              type="button"
              title="Environment variables"
              aria-pressed={studioMode === 'orchestrate' && rightDrawer === 'env'}
              onClick={() => {
                setStudioMode('orchestrate')
                setRightDrawer((prev) => (prev === 'env' ? 'closed' : 'env'))
              }}
              className={`inline-flex h-7 items-center gap-1 px-2 text-[11px] font-medium transition-colors ${
                rightDrawer === 'env' && studioMode === 'orchestrate'
                  ? 'bg-kumi-ring/12 text-kumi-fg'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <KeyRound size={12} />
              <span className="hidden lg:inline">ENV</span>
            </button>
            <button
              type="button"
              title="Conversation variables"
              aria-pressed={studioMode === 'orchestrate' && rightDrawer === 'conv'}
              onClick={() => {
                setStudioMode('orchestrate')
                setRightDrawer((prev) => (prev === 'conv' ? 'closed' : 'conv'))
              }}
              className={`inline-flex h-7 items-center gap-1 border-l border-kumi-border px-2 text-[11px] font-medium transition-colors ${
                rightDrawer === 'conv' && studioMode === 'orchestrate'
                  ? 'bg-kumi-ring/12 text-kumi-fg'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <MessageSquare size={12} />
              <span className="hidden lg:inline">CONV</span>
            </button>
            <button
              type="button"
              title="Pre-flight checklist"
              aria-pressed={studioMode === 'orchestrate' && rightDrawer === 'checklist'}
              onClick={() => {
                setStudioMode('orchestrate')
                setRightDrawer((prev) => (prev === 'checklist' ? 'closed' : 'checklist'))
              }}
              className={`inline-flex h-7 items-center gap-1 border-l border-kumi-border px-2 text-[11px] font-medium transition-colors ${
                rightDrawer === 'checklist' && studioMode === 'orchestrate'
                  ? 'bg-kumi-ring/12 text-kumi-fg'
                  : errorIssueCount > 0
                    ? 'bg-kumi-danger/10 text-kumi-danger'
                    : validationIssues.length > 0
                      ? 'bg-kumi-warning/10 text-kumi-warning'
                      : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              {validationIssues.length === 0 ? (
                <CheckCircle2 size={12.5} className="text-kumi-success" />
              ) : (
                <AlertTriangle size={12.5} />
              )}
              <span className="hidden lg:inline">Checklist</span>
              {validationIssues.length > 0 ? (
                <span className="rounded-full bg-current/15 px-1.5 font-mono text-[10px] font-semibold">
                  {validationIssues.length}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              title="Version History & Diff"
              aria-label="Version History"
              aria-pressed={studioMode === 'orchestrate' && rightDrawer === 'versions'}
              onClick={() => {
                setStudioMode('orchestrate')
                setRightDrawer((prev) => (prev === 'versions' ? 'closed' : 'versions'))
              }}
              className={`inline-flex h-7 items-center gap-1 border-l border-kumi-border px-2 text-[11px] font-medium transition-colors ${
                rightDrawer === 'versions' && studioMode === 'orchestrate'
                  ? 'bg-kumi-ring/12 text-kumi-fg'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <History size={12} />
            </button>
          </div>

          {/* Publish Popover */}
          <PublishPopover
            versions={versions}
            hasUnpublishedChanges={hasUnpublishedChanges}
            errorIssueCount={errorIssueCount}
            isPublishing={isPublishing}
            saveState={saveState}
            isSignedIn={Boolean(user)}
            onPublish={handlePublishVersion}
            onSaveDraft={() =>
              persistWorkflowToCloud({ interactiveAuth: true }).then(() => undefined)
            }
            onOpenVersions={() => {
              setStudioMode('orchestrate')
              setRightDrawer('versions')
            }}
            onOpenDsl={() => setDslOpen(true)}
            onOpenChecklist={() => {
              setStudioMode('orchestrate')
              setRightDrawer('checklist')
            }}
          />

          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <AccountStatusButton compact />
          <QuickThemeControls />
        </div>
      </header>

      {/* Main Workspace Stage: Orchestrate Canvas + Floating Drawers OR Run Logs View */}
      {studioMode === 'logs' ? (
        <RunLogsView
          rows={mergedRunLogs}
          loading={cloudRunsLoading}
          isSignedIn={Boolean(user)}
          onRefresh={() => {
            void fetchCloudRuns(docId)
          }}
          onRerunFromStep={(step, runRecord) => {
            const inputs =
              runRecord.inputs && typeof runRecord.inputs === 'object'
                ? { ...runRecord.inputs }
                : lastFormInputsRef.current
            void handleStartWorkflowRun(inputs, { startFromNodeId: step.nodeId })
          }}
          onFocusNodeInCanvas={(nodeId) => focusAndFlashNode(nodeId, true)}
          onRunNow={() => {
            setStudioMode('orchestrate')
            setRightDrawer('run')
            setWorkflowRunTab('input')
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Full-width Canvas Stage with Floating Layered Right Drawers (Zero Canvas Bounce) */}
          <div ref={canvasWrapRef} className="relative min-h-0 flex-1 overflow-hidden">
            <Canvas
              controller={controller}
              registry={registry}
              nodeCatalog={catalog}
              controlsLayout="rail"
              portLabels={false}
              nodeIconStyle="solid"
              enableNotes
              collaborators={collabSnapshot.collaborators}
              onCursorMove={(pt) => collabRef.current?.setCursor(pt)}
              highlightedNodeIds={highlightedNodeIds}
              issueCountByNodeId={issueCountByNodeId}
              bottomOverlay={varsOpen ? undefined : variableTriggerPill}
              onRunNode={(node) => {
                void handleRunSingleNode(node)
              }}
              onNodeClick={(node) => {
                if (node.variant === 'note') return
                const switchedNode = lastOpenedNodeIdRef.current !== node.id
                lastOpenedNodeIdRef.current = node.id
                setRightDrawer('node')
                if (switchedNode) {
                  setNodeDrawerTab('settings')
                }
              }}
              onNodeDoubleClick={(node) => {
                if (node.variant === 'note') return
                controller.selectNodes([node.id])
                lastOpenedNodeIdRef.current = node.id
                setRightDrawer('node')
                setNodeDrawerTab('settings')
              }}
              onPaneClick={() => {
                setPresetMenuOpen(false)
                setRightDrawer((prev) => (prev === 'node' ? 'closed' : prev))
              }}
            />

            {/* Floating Layered Right Drawer Overlay (Does NOT shrink <Canvas> width) */}
            {hasRightDrawerContent ? (
              <div className="pointer-events-auto absolute inset-y-3 end-3 z-30 flex w-[416px] max-w-[calc(100%-24px)] flex-col">
                {rightDrawer === 'node' && selectedNode && selectedNode.variant !== 'note' ? (
                  <NodeConfigPanel
                    key={selectedNode.id}
                    node={selectedNode}
                    upstreamGroups={selectedUpstreamGroups}
                    containerChildGroups={selectedContainerChildGroups}
                    availableDatasets={availableDatasets}
                    activeTab={nodeDrawerTab}
                    onActiveTabChange={setNodeDrawerTab}
                    singleStepRunTab={singleStepRunTab}
                    onSingleStepRunTabChange={setSingleStepRunTab}
                    lastRun={nodeLastRuns[selectedNode.id] ?? null}
                    singleStepInputFields={singleStepInputFields}
                    headerMenuItems={selectedNodeHeaderMenuItems}
                    onUpdateTitle={(title) => controller.updateNode(selectedNode.id, { title })}
                    onUpdateDescription={(description) =>
                      controller.updateNode(selectedNode.id, { description })
                    }
                    onUpdateData={(nextData) =>
                      handleUpdateSelectedNodeData(selectedNode, nextData)
                    }
                    onRunStep={(inputs) => {
                      void handleRunSingleNode(selectedNode, inputs)
                    }}
                    onStopStep={() => handleStopSingleNode(selectedNode.id)}
                    onClearLastRun={() =>
                      setNodeLastRuns((prev) => {
                        const copy = { ...prev }
                        delete copy[selectedNode.id]
                        return copy
                      })
                    }
                    onRerunFromStep={(step) => {
                      void handleStartWorkflowRun(lastFormInputsRef.current, {
                        startFromNodeId: step.nodeId
                      })
                    }}
                    onFocusNode={(id) => focusAndFlashNode(id, true)}
                    onClose={() => setRightDrawer('closed')}
                  />
                ) : rightDrawer === 'run' ? (
                  <WorkflowRunPanel
                    mode="workflow"
                    appearance="floating"
                    inputFields={startInputFields}
                    run={workflowRun}
                    activeTab={workflowRunTab}
                    onActiveTabChange={setWorkflowRunTab}
                    history={sessionRuns}
                    onSelectHistoryRun={(record) => {
                      setWorkflowRun(record)
                      setWorkflowRunTab('result')
                    }}
                    onClearHistory={() => setSessionRuns([])}
                    onRun={(inputs) => {
                      void handleStartWorkflowRun(inputs)
                    }}
                    onStop={handleStopRun}
                    onClearRun={() => {
                      resetCanvasRunVisuals()
                      setWorkflowRun(null)
                    }}
                    onFocusNode={(id) => focusAndFlashNode(id, true)}
                    onRerunFromStep={(step) => {
                      void handleStartWorkflowRun(lastFormInputsRef.current, {
                        startFromNodeId: step.nodeId
                      })
                    }}
                    renderPayload={renderJsonPayload}
                    renderTrace={(runRecord) => (
                      <TraceViewer
                        spans={workflowRunToTraceSpans(runRecord)}
                        showMinimap={false}
                        toolbar
                        defaultTreeWidth={165}
                        onSelectedSpanIdChange={(spanId) => {
                          const hit = runRecord.steps.find((s) => s.id === spanId)
                          if (hit) focusAndFlashNode(hit.nodeId, false)
                        }}
                        className="h-80 rounded-kumi-md border border-kumi-border"
                      />
                    )}
                    headerExtra={
                      <button
                        type="button"
                        aria-label="Close test run"
                        onClick={() => setRightDrawer('closed')}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                      >
                        <X size={13} />
                      </button>
                    }
                    className="h-full w-full"
                  />
                ) : rightDrawer === 'checklist' ? (
                  <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border-strong bg-kumi-surface shadow-lg">
                    <WorkflowChecklist
                      issues={validationIssues}
                      onSelectIssue={(issue) => {
                        if (issue.nodeId) focusAndFlashNode(issue.nodeId, true)
                      }}
                      headerExtra={
                        <button
                          type="button"
                          aria-label="Close checklist"
                          onClick={() => setRightDrawer('closed')}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
                        >
                          <X size={13} />
                        </button>
                      }
                      className="h-full border-0"
                    />
                  </div>
                ) : rightDrawer === 'env' ? (
                  <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border-strong bg-kumi-surface shadow-lg">
                    <WorkflowEnvPanel
                      key="env"
                      scope="env"
                      variables={envVars}
                      onVariablesChange={(next) => {
                        setEnvVars(next)
                        broadcastStudioMeta({ envVars: next })
                      }}
                      onClose={() => setRightDrawer('closed')}
                      className="h-full border-0"
                    />
                  </div>
                ) : rightDrawer === 'conv' ? (
                  <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-kumi-lg border border-kumi-border-strong bg-kumi-surface shadow-lg">
                    <WorkflowEnvPanel
                      key="conv"
                      scope="conversation"
                      variables={convVars}
                      onVariablesChange={(next) => {
                        setConvVars(next)
                        broadcastStudioMeta({ convVars: next })
                      }}
                      onClose={() => setRightDrawer('closed')}
                      className="h-full border-0"
                    />
                  </div>
                ) : rightDrawer === 'versions' ? (
                  <VersionHistoryDrawer
                    versions={versions}
                    currentGraph={currentSerializedGraph}
                    errorIssueCount={errorIssueCount}
                    isPublishing={isPublishing}
                    onOpenChecklist={() => setRightDrawer('checklist')}
                    onPublish={handlePublishVersion}
                    onRestore={(ver) => {
                      workflowAbortRef.current?.abort()
                      controller.deserialize(ver.graph)
                      setWorkflowRun(null)
                      setNodeLastRuns({})
                      setEnvVars(ver.envVars)
                      setConvVars(ver.convVars)
                      broadcastStudioMeta({ envVars: ver.envVars, convVars: ver.convVars })
                    }}
                    onDelete={(id) => setVersions((prev) => prev.filter((v) => v.id !== id))}
                    onClose={() => setRightDrawer('closed')}
                  />
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Bottom Docked Variable Inspector (Redundant trigger pill hidden while expanded) */}
          {varsOpen ? (
            <Content
              surface="default"
              bordered
              padding="none"
              radius="none"
              resizable={['top']}
              defaultHeight={248}
              minHeight={184}
              maxResizeHeight={400}
              className="w-full flex-shrink-0 border-x-0 border-b-0"
            >
              <VariableInspector
                groups={variableInspectorGroups}
                selectedVariableKey={selectedVarKey}
                onSelectVariable={(v) => setSelectedVarKey(v?.key ?? null)}
                headerExtra={
                  overriddenKeys.size > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        void handleStartWorkflowRun(lastFormInputsRef.current)
                      }}
                      className="inline-flex h-6 items-center gap-1 rounded-kumi-sm bg-kumi-accent px-2 text-[10.5px] font-semibold text-kumi-accent-fg hover:opacity-90"
                    >
                      <Play size={10} fill="currentColor" />
                      <span>
                        Re-run with {overriddenKeys.size} mock{overriddenKeys.size === 1 ? '' : 's'}
                      </span>
                    </button>
                  ) : null
                }
                onChangeValue={(variable, nextValue) => {
                  setRuntimeValues((prev) => ({ ...prev, [variable.key]: nextValue }))
                  setOverriddenKeys((prev) => {
                    const next = new Set(prev)
                    next.add(variable.key)
                    return next
                  })
                }}
                onResetVariable={(variable) => {
                  setOverriddenKeys((prev) => {
                    const next = new Set(prev)
                    next.delete(variable.key)
                    return next
                  })
                  setRuntimeValues((prev) => {
                    const next = { ...prev }
                    if (Object.hasOwn(lastRealRuntimeValuesRef.current, variable.key)) {
                      next[variable.key] = lastRealRuntimeValuesRef.current[variable.key]
                    } else {
                      delete next[variable.key]
                    }
                    return next
                  })
                }}
                onResetAll={() => {
                  setOverriddenKeys(new Set())
                  setRuntimeValues({ ...lastRealRuntimeValuesRef.current })
                }}
                onFocusNode={(nodeId) => focusAndFlashNode(nodeId, true)}
                onRunNode={(nodeId) => {
                  const target = nodesById.get(nodeId)
                  if (target) void handleRunSingleNode(target)
                }}
                renderValue={(variable) => {
                  const consumers = variableUsageMap.get(variable.key) ?? []
                  const downstreamStartId = consumers[0]?.id ?? variable.nodeId
                  return (
                    <div className="flex h-full min-h-0 flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-kumi-border/75 pb-1.5">
                        <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
                          <span className="font-medium text-kumi-fg-muted">
                            Used by {consumers.length} node{consumers.length === 1 ? '' : 's'}
                          </span>
                          {consumers.map((consumer) => (
                            <button
                              key={consumer.id}
                              type="button"
                              onClick={() => focusAndFlashNode(consumer.id, true)}
                              className="inline-flex items-center gap-1 rounded border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px] text-kumi-fg transition-colors hover:border-kumi-ring hover:text-kumi-ring"
                            >
                              {consumer.title}
                            </button>
                          ))}
                        </div>
                        {downstreamStartId ? (
                          <button
                            type="button"
                            onClick={() => {
                              void handleStartWorkflowRun(lastFormInputsRef.current, {
                                startFromNodeId: downstreamStartId
                              })
                            }}
                            className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[10.5px] font-medium text-kumi-fg transition-colors hover:border-kumi-ring hover:text-kumi-ring"
                          >
                            <RotateCw size={10.5} />
                            <span>Re-run downstream</span>
                          </button>
                        ) : null}
                      </div>
                      <div className="min-h-0 flex-1 overflow-auto">
                        {typeof variable.value === 'object' && variable.value !== null ? (
                          <JsonViewer
                            value={variable.value}
                            toolbar={false}
                            defaultExpandDepth={2}
                            className="h-full border-0"
                          />
                        ) : (
                          <pre className="m-0 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words text-kumi-fg">
                            <code>
                              {variable.value === undefined ? 'undefined' : String(variable.value)}
                            </code>
                          </pre>
                        )}
                      </div>
                    </div>
                  )
                }}
                onClose={() => setVarsOpen(false)}
                className="h-full border-0"
              />
            </Content>
          ) : null}
        </div>
      )}

      {/* DSL Export / Import Modal */}
      {dslOpen ? (
        <DslDialog
          dslJson={dslJson}
          onImportJson={handleImportDsl}
          onClose={() => setDslOpen(false)}
        />
      ) : null}
    </div>
  )
}
