// Route #/canvas: Full-featured Kumi Workflow Studio combining Canvas (rail controls, inline branch handles, real-time BroadcastChannel sync), NodeConfigPanel, WorkflowEnvPanel, VariableInspector, WorkflowRunPanel, WorkflowChecklist & JsonViewer (playground-only).
import { useKumi } from '@jeryfan/kumi'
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
  type CanvasCollaborationHandle,
  type CanvasCollaborationSnapshot,
  type CanvasCollaborator,
  type CanvasNode,
  type CanvasNodeCatalogItem,
  type CanvasNodeIssueSummary,
  type WorkflowEnvValueType,
  type WorkflowEnvVariable,
  type WorkflowRunInputField,
  type WorkflowRunRecord,
  type WorkflowRunStep,
  type WorkflowVariableGroup
} from '@jeryfan/kumi/canvas'
import { Content } from '@jeryfan/kumi/content'
import { JsonViewer } from '@jeryfan/kumi/json-viewer'
import {
  AlertTriangle,
  Braces,
  CheckCircle2,
  ChevronDown,
  Cloud,
  FileJson,
  History,
  KeyRound,
  MessageSquare,
  Play,
  Rocket,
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
import { apiRequest, createHybridCollabTransport } from '../apiClient.js'
import { AccountStatusButton, useWorkspaceAuth } from '../AuthProvider.js'
import { subscribeOwnedCollection, writeOwnedDocument } from '../firebase.js'
import { QuickThemeControls, TaskViewBackButton } from '../WorkspaceChrome.js'
import {
  buildGlobalWorkflowVariables,
  buildStartRunInputFields,
  buildWorkflowExecutionPlan,
  executeWorkflowNode,
  extractWorkflowVariableRefs,
  WORKFLOW_VALIDATION_RULES
} from './workflow/engine.js'
import { NodeConfigPanel } from './workflow/NodeConfigPanel.js'
import {
  buildDynamicOutputs,
  createWorkflowRegistry,
  getWorkflowNodeOutputsSchema
} from './workflow/nodeRegistry.js'
import {
  createSupportTriagePreset,
  WORKFLOW_PRESETS,
  type WorkflowPreset
} from './workflow/presets.js'
import {
  DslDialog,
  getPeerJumpTarget,
  OnlineUsersBar,
  useDismissibleLayer,
  VersionHistoryDrawer
} from './workflow/StudioOverlays.js'
import type {
  WorkflowDslDocument,
  WorkflowSyncMeta,
  WorkflowVersionSnapshot
} from './workflow/types.js'

type RightDrawerMode = 'closed' | 'node' | 'run' | 'checklist' | 'env' | 'conv' | 'versions'

const COLLABORATOR_NAMES = ['Alex', 'Maya', 'Liam', 'Sora', 'Noah', 'Chloe'] as const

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

function buildInitialRuntimeValues(
  envVars: readonly WorkflowEnvVariable[],
  convVars: readonly WorkflowEnvVariable[]
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    'sys.user_id': 'usr_kumi_042',
    'sys.app_env': 'production',
    'sys.workflow_run_id': 'run_live_001',
    'node-start.user_query': 'How does Kumi isolate dark-mode portals across nested scopes?',
    'node-start.locale': 'en',
    'node-start.simulate_low_confidence': false,
    'node-knowledge.confidence': 0.94,
    'node-knowledge.top_source': 'docs/architecture/styling-and-theming.md'
  }
  for (const v of envVars) base[`env.${v.name}`] = v.value
  for (const v of convVars) base[`conversation.${v.name}`] = v.value
  return base
}

export function FlowCanvasApp(): ReactNode {
  const { dir } = useKumi()
  const [initialPreset] = useState<WorkflowPreset>(() => createSupportTriagePreset())
  const [registry] = useState(() => createWorkflowRegistry())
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

  const [workflowName, setWorkflowName] = useState(initialPreset.name)
  const [activePresetId, setActivePresetId] = useState(initialPreset.id)
  const [presetMenuOpen, setPresetMenuOpen] = useState(false)
  const presetMenuRef = useRef<HTMLDivElement | null>(null)
  useDismissibleLayer(presetMenuRef, presetMenuOpen, () => setPresetMenuOpen(false))

  const [envVars, setEnvVars] = useState<readonly WorkflowEnvVariable[]>(initialPreset.envVars)
  const [convVars, setConvVars] = useState<readonly WorkflowEnvVariable[]>(initialPreset.convVars)
  const [rightDrawer, setRightDrawer] = useState<RightDrawerMode>('closed')
  const [nodeDrawerTab, setNodeDrawerTab] = useState<'settings' | 'last-run'>('settings')
  const [varsOpen, setVarsOpen] = useState(false)
  const [dslOpen, setDslOpen] = useState(false)
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<readonly string[]>([])

  const [runtimeValues, setRuntimeValues] = useState<Record<string, unknown>>(() =>
    buildInitialRuntimeValues(initialPreset.envVars, initialPreset.convVars)
  )
  const [overriddenKeys, setOverriddenKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [workflowRun, setWorkflowRun] = useState<WorkflowRunRecord | null>(null)
  const [runHistory, setRunHistory] = useState<readonly WorkflowRunRecord[]>([])
  const [nodeLastRuns, setNodeLastRuns] = useState<Readonly<Record<string, WorkflowRunRecord>>>({})
  const [versions, setVersions] = useState<readonly WorkflowVersionSnapshot[]>(() => [
    {
      id: 'ver-initial',
      label: 'v1.0',
      notes: 'Initial support triage RAG pipeline',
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

  const workflowTimersRef = useRef<number[]>([])
  const stepTimersRef = useRef<Map<string, number>>(new Map())
  const highlightTimerRef = useRef<number | null>(null)

  type SavedWorkflowRecord = {
    readonly id: string
    readonly name: string
    readonly description?: string
    readonly nodes?: readonly CanvasNode[]
    readonly edges?: readonly {
      readonly id: string
      readonly source: string
      readonly sourcePort: string
      readonly target: string
      readonly targetPort: string
    }[]
    readonly envVars?: readonly WorkflowEnvVariable[]
    readonly convVars?: readonly WorkflowEnvVariable[]
    readonly updatedAt?: string
  }

  const { user, ensureSignedIn } = useWorkspaceAuth()
  const [savedWorkflows, setSavedWorkflows] = useState<readonly SavedWorkflowRecord[]>([])
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const saveTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (!user) {
      setSavedWorkflows([])
      return
    }
    return subscribeOwnedCollection<SavedWorkflowRecord>(
      'workflows',
      user.uid,
      (docs) => {
        setSavedWorkflows(docs)
      },
      () => {
        // Why: Structured permission errors are already logged inside handleFirestoreError.
      }
    )
  }, [user])

  useEffect(
    () => () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
    },
    []
  )

  const handleSaveToCloud = useCallback(async () => {
    const activeUser = user ?? (await ensureSignedIn())
    if (!activeUser) return
    setSaveState('saving')
    const serialized = controller.serialize()
    const docId = activePresetId.replace(/[^a-zA-Z0-9_-]/g, '-') || 'workflow-main'
    const firestorePayload = {
      name: workflowName.trim() || 'Untitled Workflow',
      description: `${serialized.nodes.length} nodes`,
      nodes: serialized.nodes,
      edges: serialized.edges,
      envVars,
      convVars,
      versions,
      runs: runHistory.slice(0, 10),
      updatedAt: new Date().toISOString()
    }
    try {
      await writeOwnedDocument('workflows', docId, activeUser.uid, firestorePayload)
      await apiRequest(`/api/workflows/${encodeURIComponent(docId)}`, {
        method: 'PUT',
        body: { id: docId, ...firestorePayload }
      }).catch(() => {
        // Why: Direct Firestore write already persisted the workflow if running on a static dev host.
      })
      setSaveState('saved')
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = window.setTimeout(() => setSaveState('idle'), 2200)
    } catch {
      // Why: writeOwnedDocument logs structured Firestore errors; reset save indicator cleanly.
      setSaveState('idle')
    }
  }, [
    activePresetId,
    controller,
    convVars,
    ensureSignedIn,
    envVars,
    runHistory,
    user,
    versions,
    workflowName
  ])

  // StrictMode-safe cross-device real-time collaboration via WebSocket + BroadcastChannel.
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
    const transport = createHybridCollabTransport('studio-room-v1')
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
        if (typeof meta.workflowName === 'string') {
          setWorkflowName(meta.workflowName)
        }
        const validEnv = parseValidEnvVariables(meta.envVars)
        if (validEnv) {
          setEnvVars(validEnv)
        }
        const validConv = parseValidEnvVariables(meta.convVars)
        if (validConv) {
          setConvVars(validConv)
        }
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
      if (collabRef.current === instance) {
        collabRef.current = null
      }
      instance.destroy()
    }
  }, [controller, registry, peerIdentity, user?.displayName])

  // Sync ENV and Conversation variable definitions into runtime values map (unless explicitly mocked).
  useEffect(() => {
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

  const clearWorkflowTimers = useCallback(() => {
    for (const timer of workflowTimersRef.current) window.clearTimeout(timer)
    workflowTimersRef.current = []
  }, [])

  const clearStepTimer = useCallback((nodeId?: string) => {
    if (nodeId) {
      const existing = stepTimersRef.current.get(nodeId)
      if (existing !== undefined) {
        window.clearTimeout(existing)
        stepTimersRef.current.delete(nodeId)
      }
      return
    }
    for (const timer of stepTimersRef.current.values()) window.clearTimeout(timer)
    stepTimersRef.current.clear()
  }, [])

  useEffect(
    () => () => {
      clearWorkflowTimers()
      clearStepTimer()
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current)
    },
    [clearWorkflowTimers, clearStepTimer]
  )

  const selectedNode = useMemo(() => {
    const id = snapshot.selectedNodeIds[0]
    if (!id) return null
    return snapshot.nodes.find((n) => n.id === id) ?? null
  }, [snapshot.nodes, snapshot.selectedNodeIds])

  // Broadcast which node is currently being edited in our NodeConfigPanel.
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
        terminalNodeTypes: ['end'],
        globalVariables,
        getNodeOutputs: getWorkflowNodeOutputsSchema,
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
      runtimeValues,
      overriddenKeys
    })
  }, [selectedNode, snapshot.nodes, snapshot.edges, globalVariables, runtimeValues, overriddenKeys])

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
          const key = `${node.id}.${out.name}`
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

  const singleStepInputFields = useMemo<readonly WorkflowRunInputField[]>(() => {
    if (!selectedNode) return []
    return selectedUpstreamGroups
      .flatMap((g) => g.variables)
      .filter((v) => !v.secret && (v.scope === 'node' || v.scope === 'env'))
      .slice(0, 5)
      .map((v) => ({
        name: v.key,
        label: v.key,
        type:
          v.type === 'number'
            ? 'number'
            : v.type === 'boolean'
              ? 'boolean'
              : v.type === 'array' || v.type === 'object'
                ? 'json'
                : 'text',
        defaultValue: v.value
      }))
  }, [selectedNode, selectedUpstreamGroups])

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
      controller.selectNodes([nodeId], 'replace')
      const wrap = canvasWrapRef.current
      if (wrap && wrap.clientWidth > 0 && wrap.clientHeight > 0) {
        controller.focusNode(nodeId, { width: wrap.clientWidth, height: wrap.clientHeight })
      }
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

      if (prevSig !== nextSig) {
        // Sync dynamic ports (IF/ELSE ELIF cases, Classifier classes & labels, Fail Branch) and prune stale edges atomically.
        const validPortIds = new Set(nextOutputs.map((p) => p.id))
        const snap = controller.getSnapshot()
        const staleEdgeIds = snap.edges
          .filter((e) => e.source === node.id && !validPortIds.has(e.sourcePort))
          .map((e) => e.id)
        controller.beginTransaction()
        controller.updateNode(node.id, { outputs: nextOutputs, data: nextData })
        if (staleEdgeIds.length > 0) {
          controller.removeEdges(staleEdgeIds)
        }
        controller.commitTransaction()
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

  const handleRunSingleNode = useCallback(
    (node: CanvasNode, inputOverrides?: Record<string, unknown>) => {
      if (node.variant === 'note') return
      clearStepTimer(node.id)
      controller.selectNodes([node.id], 'replace')
      setRightDrawer('node')
      setNodeDrawerTab('last-run')

      const runId = `step-${Date.now()}`
      const workingVars: Record<string, unknown> = {
        ...runtimeValuesRef.current,
        ...inputOverrides
      }

      controller.setNodeStatus(node.id, 'running', { statusText: 'Running', durationMs: undefined })
      setNodeLastRuns((prev) => ({
        ...prev,
        [node.id]: {
          id: runId,
          mode: 'single-step',
          status: 'running',
          targetNodeId: node.id,
          targetNodeTitle: node.title,
          inputs: inputOverrides ?? {},
          steps: [
            {
              id: `${runId}-${node.id}`,
              nodeId: node.id,
              title: node.title,
              nodeType: node.type,
              icon: node.icon,
              status: 'running'
            }
          ]
        }
      }))

      const timer = window.setTimeout(() => {
        stepTimersRef.current.delete(node.id)
        const result = executeWorkflowNode(node, workingVars, inputOverrides)
        controller.setNodeStatus(node.id, result.status, {
          statusText: result.status === 'success' ? 'Succeeded' : 'Failed',
          durationMs: result.durationMs
        })

        setRuntimeValues((prev) => {
          const next = { ...prev }
          for (const [k, v] of Object.entries(result.variablePatch)) {
            if (!overriddenKeysRef.current.has(k)) next[k] = v
          }
          return next
        })

        const stepRecord: WorkflowRunStep = {
          id: `${runId}-${node.id}`,
          nodeId: node.id,
          title: node.title,
          nodeType: node.type,
          icon: node.icon,
          status: result.status,
          durationMs: result.durationMs,
          tokens: result.tokens,
          inputs: result.inputs,
          processData: result.processData,
          outputs: result.outputs,
          error: result.error
        }
        setNodeLastRuns((prev) => ({
          ...prev,
          [node.id]: {
            id: runId,
            mode: 'single-step',
            status: result.status,
            targetNodeId: node.id,
            targetNodeTitle: node.title,
            durationMs: result.durationMs,
            totalTokens: result.tokens,
            inputs: result.inputs,
            outputs: result.outputs,
            error: result.error,
            steps: [stepRecord]
          }
        }))
      }, 240)

      stepTimersRef.current.set(node.id, timer)
    },
    [clearStepTimer, controller]
  )

  const handleStopSingleNode = useCallback(
    (nodeId: string) => {
      clearStepTimer(nodeId)
      controller.setNodeStatus(nodeId, 'idle', { statusText: undefined, durationMs: undefined })
      setNodeLastRuns((prev) => {
        const existing = prev[nodeId]
        return existing ? { ...prev, [nodeId]: { ...existing, status: 'aborted' } } : prev
      })
    },
    [clearStepTimer, controller]
  )

  const handleStartWorkflowRun = useCallback(
    (formInputs: Record<string, unknown>) => {
      clearWorkflowTimers()
      resetCanvasRunVisuals()

      const runId = `wf-${Date.now()}`
      const startedAt = new Date().toLocaleTimeString()
      const snap = controller.getSnapshot()
      const workingVars: Record<string, unknown> = { ...runtimeValuesRef.current }

      const {
        steps: plannedSteps,
        skippedNodeIds,
        skippedEdgeIds
      } = buildWorkflowExecutionPlan(
        snap.nodes,
        snap.edges,
        workingVars,
        overriddenKeysRef.current,
        formInputs
      )

      setWorkflowRun({
        id: runId,
        mode: 'workflow',
        status: 'running',
        startedAt,
        inputs: formInputs,
        steps: []
      })

      let elapsed = 60
      let totalDuration = 0
      let totalTokens = 0
      let hasError = false
      const completedSteps: WorkflowRunStep[] = []
      let finalOutput: unknown = null

      for (const planned of plannedSteps) {
        const targetNode = planned.node
        const startAt = elapsed
        const finishAt = elapsed + 240

        workflowTimersRef.current.push(
          window.setTimeout(() => {
            if (planned.incomingEdgeId) {
              controller.updateEdge(planned.incomingEdgeId, { status: 'running', animated: true })
            }
            controller.setNodeStatus(targetNode.id, 'running', {
              statusText: 'Running',
              durationMs: undefined
            })
            setWorkflowRun((prev) =>
              prev && prev.id === runId
                ? {
                    ...prev,
                    steps: [
                      ...prev.steps.filter((s) => s.nodeId !== targetNode.id),
                      {
                        id: `${runId}-${targetNode.id}`,
                        nodeId: targetNode.id,
                        title: targetNode.title,
                        nodeType: targetNode.type,
                        icon: targetNode.icon,
                        status: 'running'
                      }
                    ]
                  }
                : prev
            )
          }, startAt)
        )

        workflowTimersRef.current.push(
          window.setTimeout(() => {
            const res = planned.result
            if (planned.incomingEdgeId) {
              controller.updateEdge(planned.incomingEdgeId, {
                status: res.status === 'error' ? 'error' : 'success',
                animated: false
              })
            }
            setRuntimeValues((prev) => {
              const next = { ...prev }
              for (const [k, v] of Object.entries(res.variablePatch)) {
                if (!overriddenKeysRef.current.has(k)) {
                  workingVars[k] = v
                  next[k] = v
                }
              }
              return next
            })
            controller.setNodeStatus(targetNode.id, res.status, {
              statusText: res.status === 'error' ? 'Failed' : 'Succeeded',
              durationMs: res.durationMs
            })

            totalDuration += res.durationMs
            totalTokens += res.tokens ?? 0
            if (res.status === 'error') hasError = true
            finalOutput = res.outputs

            const stepRecord: WorkflowRunStep = {
              id: `${runId}-${targetNode.id}`,
              nodeId: targetNode.id,
              title: targetNode.title,
              nodeType: targetNode.type,
              icon: targetNode.icon,
              status: res.status,
              durationMs: res.durationMs,
              tokens: res.tokens,
              inputs: res.inputs,
              processData: res.processData,
              outputs: res.outputs,
              error: res.error
            }
            completedSteps.push(stepRecord)

            setNodeLastRuns((prev) => ({
              ...prev,
              [targetNode.id]: {
                id: `${runId}-${targetNode.id}`,
                mode: 'single-step',
                status: res.status,
                targetNodeId: targetNode.id,
                targetNodeTitle: targetNode.title,
                durationMs: res.durationMs,
                totalTokens: res.tokens,
                inputs: res.inputs,
                outputs: res.outputs,
                error: res.error,
                steps: [stepRecord]
              }
            }))

            setWorkflowRun((prev) =>
              prev && prev.id === runId
                ? {
                    ...prev,
                    durationMs: totalDuration,
                    totalTokens: totalTokens > 0 ? totalTokens : undefined,
                    steps: [...completedSteps]
                  }
                : prev
            )
          }, finishAt)
        )

        elapsed = finishAt + 60
      }

      workflowTimersRef.current.push(
        window.setTimeout(() => {
          for (const skippedId of skippedNodeIds) {
            controller.setNodeStatus(skippedId, 'skipped', {
              statusText: 'Skipped',
              durationMs: undefined
            })
          }
          for (const edgeId of skippedEdgeIds) {
            controller.updateEdge(edgeId, { status: 'skipped', animated: false })
          }
          const finalRecord: WorkflowRunRecord = {
            id: runId,
            mode: 'workflow',
            status: hasError ? 'error' : 'success',
            startedAt,
            durationMs: totalDuration,
            totalTokens: totalTokens > 0 ? totalTokens : undefined,
            inputs: formInputs,
            outputs: finalOutput,
            steps: [...completedSteps]
          }
          setWorkflowRun(finalRecord)
          setRunHistory((prev) => [finalRecord, ...prev].slice(0, 12))
        }, elapsed + 40)
      )
    },
    [clearWorkflowTimers, resetCanvasRunVisuals, controller]
  )

  const handleStopRun = useCallback(() => {
    clearWorkflowTimers()
    resetCanvasRunVisuals()
    setWorkflowRun((prev) => (prev ? { ...prev, status: 'aborted' } : null))
  }, [clearWorkflowTimers, resetCanvasRunVisuals])

  const loadPreset = useCallback(
    (preset: WorkflowPreset) => {
      clearWorkflowTimers()
      clearStepTimer()
      controller.replaceGraph(preset.nodes, preset.edges, { recordHistory: true })
      setWorkflowName(preset.name)
      setActivePresetId(preset.id)
      setEnvVars(preset.envVars)
      setConvVars(preset.convVars)
      setRuntimeValues(buildInitialRuntimeValues(preset.envVars, preset.convVars))
      setOverriddenKeys(new Set())
      setWorkflowRun(null)
      setNodeLastRuns({})
      lastOpenedNodeIdRef.current = null
      setRightDrawer('closed')
      setPresetMenuOpen(false)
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
    [clearWorkflowTimers, clearStepTimer, controller, broadcastStudioMeta]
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
      graph: controller.serialize(),
      envVars,
      convVars
    }
    return JSON.stringify(doc, null, 2)
  }, [dslOpen, workflowName, envVars, convVars, controller, snapshot.nodes, snapshot.edges])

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
        clearWorkflowTimers()
        clearStepTimer()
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
    [
      controller,
      clearWorkflowTimers,
      clearStepTimer,
      broadcastStudioMeta,
      workflowName,
      envVars,
      convVars
    ]
  )

  const isRunning = workflowRun?.status === 'running'
  const hasRightDrawerContent =
    rightDrawer !== 'closed' &&
    (rightDrawer !== 'node' || (selectedNode !== null && selectedNode.variant !== 'note'))

  const variableTriggerPill = (
    <button
      type="button"
      aria-pressed={varsOpen}
      onClick={() => setVarsOpen((prev) => !prev)}
      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-medium shadow-md backdrop-blur-md transition-colors ${
        varsOpen
          ? 'border-kumi-ring/60 bg-kumi-surface text-kumi-fg'
          : 'border-kumi-border bg-kumi-surface/92 text-kumi-fg hover:border-kumi-border-strong'
      }`}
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
    <div className="flex h-full w-full flex-col overflow-hidden bg-kumi-surface text-kumi-fg">
      {/* Studio Top Bar */}
      <header className="flex h-11.5 flex-shrink-0 items-center justify-between gap-2 border-b border-kumi-border bg-kumi-surface px-3">
        <div className="flex min-w-0 items-center gap-2">
          <TaskViewBackButton compact />
          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />

          {/* Inline-Editable Workflow Title */}
          <input
            type="text"
            value={workflowName}
            aria-label="Workflow name"
            onChange={(e) => {
              const next = e.target.value
              setWorkflowName(next)
              broadcastStudioMeta({ workflowName: next })
            }}
            className="w-44 truncate rounded-md px-1.5 py-0.5 text-[13px] font-semibold tracking-tight text-kumi-fg outline-none hover:bg-kumi-surface-hover focus:bg-kumi-surface-subtle focus:ring-1 focus:ring-kumi-ring sm:w-52"
          />

          {/* Preset Template Switcher */}
          <div ref={presetMenuRef} className="relative hidden md:block">
            <button
              type="button"
              aria-expanded={presetMenuOpen}
              onClick={() => setPresetMenuOpen((prev) => !prev)}
              className="inline-flex h-6.5 items-center gap-1 rounded-md border border-kumi-border bg-kumi-surface-subtle px-2 text-[11px] font-medium text-kumi-fg-muted hover:text-kumi-fg"
            >
              <span>Templates</span>
              <ChevronDown size={11} />
            </button>
            {presetMenuOpen ? (
              <div className="absolute start-0 top-full z-50 mt-1.5 w-72 rounded-xl border border-kumi-border bg-kumi-surface p-1.5 shadow-xl">
                {savedWorkflows.length > 0 ? (
                  <div className="mb-1.5 border-b border-kumi-border pb-1.5">
                    <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                      Saved Workflows
                    </div>
                    {savedWorkflows.map((wf) => (
                      <button
                        key={wf.id}
                        type="button"
                        onClick={() => {
                          if (wf.nodes && wf.edges) {
                            controller.deserialize({
                              version: 1,
                              nodes: wf.nodes,
                              edges: wf.edges,
                              viewport: controller.getSnapshot().viewport
                            })
                          }
                          setActivePresetId(wf.id)
                          setWorkflowName(wf.name)
                          if (wf.envVars) setEnvVars(wf.envVars)
                          if (wf.convVars) setConvVars(wf.convVars)
                          setPresetMenuOpen(false)
                        }}
                        className="flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-kumi-surface-hover"
                      >
                        <span className="text-[12px] font-semibold text-kumi-fg">{wf.name}</span>
                        <span className="text-[10px] text-kumi-fg-muted">
                          {wf.description || `${wf.nodes?.length ?? 0} nodes`}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-kumi-fg-muted uppercase">
                  Templates
                </div>
                {PRESET_SUMMARIES.map((summary) => {
                  const active = summary.id === activePresetId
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

          <span className="hidden rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10px] font-medium text-kumi-fg-muted lg:inline-flex">
            {isRunning
              ? 'Running…'
              : workflowRun?.status === 'success' && workflowRun.durationMs
                ? `Passed · ${workflowRun.durationMs}ms`
                : `Draft · ${snapshot.nodes.filter((n) => n.variant !== 'note').length} nodes`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Online Collaborators & Live Sync */}
          <OnlineUsersBar
            collaborators={collabSnapshot.collaborators}
            lastSyncedAt={collabSnapshot.lastSyncedAt}
            onJumpToPeer={handleJumpToPeer}
            onOpenSecondTab={() => window.open(window.location.href, '_blank', 'noopener')}
          />

          {/* Run & History Split Button */}
          <div className="inline-flex items-center overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-surface shadow-2xs">
            <button
              type="button"
              aria-pressed={rightDrawer === 'run'}
              onClick={() => setRightDrawer((prev) => (prev === 'run' ? 'closed' : 'run'))}
              className="inline-flex h-7 items-center gap-1.5 bg-kumi-accent px-2.5 text-[11.5px] font-semibold text-kumi-accent-fg transition-opacity hover:opacity-90"
            >
              <Play size={11} fill="currentColor" />
              <span>Run</span>
            </button>
            <button
              type="button"
              title="Run history"
              aria-label="Run history"
              onClick={() => setRightDrawer('run')}
              className="inline-flex h-7 items-center gap-1 border-l border-kumi-border px-2 text-[11px] font-medium text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
            >
              <History size={12.5} />
              {runHistory.length > 0 ? (
                <span className="font-mono text-[10px]">{runHistory.length}</span>
              ) : null}
            </button>
          </div>

          {/* Context Pill Group: ENV | CONV | Checklist */}
          <div className="inline-flex items-center overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-surface">
            <button
              type="button"
              title="Environment variables"
              aria-pressed={rightDrawer === 'env'}
              onClick={() => setRightDrawer((prev) => (prev === 'env' ? 'closed' : 'env'))}
              className={`inline-flex h-7 items-center gap-1 px-2 text-[11px] font-medium transition-colors ${
                rightDrawer === 'env'
                  ? 'bg-kumi-ring/12 text-kumi-fg'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <KeyRound size={12} />
              <span className="hidden sm:inline">ENV</span>
            </button>
            <button
              type="button"
              title="Conversation variables"
              aria-pressed={rightDrawer === 'conv'}
              onClick={() => setRightDrawer((prev) => (prev === 'conv' ? 'closed' : 'conv'))}
              className={`inline-flex h-7 items-center gap-1 border-l border-kumi-border px-2 text-[11px] font-medium transition-colors ${
                rightDrawer === 'conv'
                  ? 'bg-kumi-ring/12 text-kumi-fg'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <MessageSquare size={12} />
              <span className="hidden sm:inline">CONV</span>
            </button>
            <button
              type="button"
              title="Pre-flight checklist"
              aria-pressed={rightDrawer === 'checklist'}
              onClick={() =>
                setRightDrawer((prev) => (prev === 'checklist' ? 'closed' : 'checklist'))
              }
              className={`inline-flex h-7 items-center gap-1 border-l border-kumi-border px-2 text-[11px] font-medium transition-colors ${
                rightDrawer === 'checklist'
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
              <span className="hidden md:inline">Checklist</span>
              {validationIssues.length > 0 ? (
                <span className="rounded-full bg-current/15 px-1.5 font-mono text-[10px] font-semibold">
                  {validationIssues.length}
                </span>
              ) : null}
            </button>
          </div>

          {/* Save / Publish / DSL */}
          <div className="inline-flex items-center overflow-hidden rounded-kumi-md border border-kumi-border bg-kumi-surface">
            <button
              type="button"
              disabled={saveState === 'saving'}
              onClick={() => {
                void handleSaveToCloud()
              }}
              className="inline-flex h-7 items-center gap-1 px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg disabled:opacity-50"
            >
              <Cloud
                size={12}
                className={saveState === 'saved' ? 'text-kumi-success' : undefined}
              />
              <span className="hidden sm:inline">
                {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : 'Save'}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={rightDrawer === 'versions'}
              onClick={() =>
                setRightDrawer((prev) => (prev === 'versions' ? 'closed' : 'versions'))
              }
              className={`inline-flex h-7 items-center gap-1 border-l border-kumi-border px-2 text-[11px] font-medium transition-colors ${
                rightDrawer === 'versions'
                  ? 'bg-kumi-ring/12 text-kumi-fg'
                  : 'text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg'
              }`}
            >
              <Rocket size={12} />
              <span className="hidden sm:inline">Publish</span>
            </button>
            <button
              type="button"
              title="Export / Import DSL JSON"
              aria-label="Export or import DSL"
              onClick={() => setDslOpen(true)}
              className="inline-flex h-7 items-center justify-center border-l border-kumi-border px-2 text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg"
            >
              <FileJson size={12.5} />
            </button>
          </div>

          <span className="h-4 w-px bg-kumi-border" aria-hidden="true" />
          <AccountStatusButton compact />
          <QuickThemeControls />
        </div>
      </header>

      {/* Main Stage: (Canvas + Bottom Variable Inspector) | Right Context Drawer */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div ref={canvasWrapRef} className="min-h-0 flex-1">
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
              bottomOverlay={variableTriggerPill}
              onRunNode={(node) => handleRunSingleNode(node)}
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
          </div>

          {varsOpen ? (
            <Content
              surface="default"
              bordered
              padding="none"
              radius="none"
              resizable={['top']}
              defaultHeight={236}
              minHeight={176}
              maxResizeHeight={380}
              className="w-full flex-shrink-0 border-x-0 border-b-0"
            >
              <VariableInspector
                groups={variableInspectorGroups}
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
                  const defaults = buildInitialRuntimeValues(envVars, convVars)
                  setRuntimeValues((prev) => {
                    const next = { ...prev }
                    if (Object.hasOwn(defaults, variable.key)) {
                      next[variable.key] = defaults[variable.key]
                    } else {
                      delete next[variable.key]
                    }
                    return next
                  })
                }}
                onResetAll={() => {
                  setOverriddenKeys(new Set())
                  setRuntimeValues(buildInitialRuntimeValues(envVars, convVars))
                }}
                onFocusNode={(nodeId) => focusAndFlashNode(nodeId, true)}
                onRunNode={(nodeId) => {
                  const target = snapshot.nodes.find((n) => n.id === nodeId)
                  if (target) handleRunSingleNode(target)
                }}
                renderValue={(variable) =>
                  typeof variable.value === 'object' && variable.value !== null ? (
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
                  )
                }
                onClose={() => setVarsOpen(false)}
                className="h-full border-0"
              />
            </Content>
          ) : null}
        </div>

        {/* Right Context Drawer */}
        {hasRightDrawerContent ? (
          <Content
            surface="default"
            bordered
            padding="none"
            radius="none"
            resizable={[dir === 'rtl' ? 'right' : 'left']}
            defaultWidth={376}
            minWidth={304}
            maxResizeWidth={540}
            className="h-full flex-shrink-0 border-y-0 border-e-0"
          >
            {rightDrawer === 'node' && selectedNode && selectedNode.variant !== 'note' ? (
              <NodeConfigPanel
                key={selectedNode.id}
                node={selectedNode}
                upstreamGroups={selectedUpstreamGroups}
                activeTab={nodeDrawerTab}
                onActiveTabChange={setNodeDrawerTab}
                lastRun={nodeLastRuns[selectedNode.id] ?? null}
                singleStepInputFields={singleStepInputFields}
                onUpdateTitle={(title) => controller.updateNode(selectedNode.id, { title })}
                onUpdateDescription={(description) =>
                  controller.updateNode(selectedNode.id, { description })
                }
                onUpdateData={(nextData) => handleUpdateSelectedNodeData(selectedNode, nextData)}
                onRunStep={(inputs) => handleRunSingleNode(selectedNode, inputs)}
                onStopStep={() => handleStopSingleNode(selectedNode.id)}
                onClearLastRun={() =>
                  setNodeLastRuns((prev) => {
                    const copy = { ...prev }
                    delete copy[selectedNode.id]
                    return copy
                  })
                }
                onFocusNode={(id) => focusAndFlashNode(id, true)}
                onClose={() => setRightDrawer('closed')}
              />
            ) : rightDrawer === 'run' ? (
              <WorkflowRunPanel
                mode="workflow"
                inputFields={startInputFields}
                run={workflowRun}
                history={runHistory}
                onSelectHistoryRun={(record) => setWorkflowRun(record)}
                onClearHistory={() => setRunHistory([])}
                onRun={handleStartWorkflowRun}
                onStop={handleStopRun}
                onClearRun={() => {
                  resetCanvasRunVisuals()
                  setWorkflowRun(null)
                }}
                onFocusNode={(id) => focusAndFlashNode(id, true)}
                renderPayload={renderJsonPayload}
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
                className="h-full border-0"
              />
            ) : rightDrawer === 'checklist' ? (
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
            ) : rightDrawer === 'env' ? (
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
            ) : rightDrawer === 'conv' ? (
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
            ) : rightDrawer === 'versions' ? (
              <VersionHistoryDrawer
                versions={versions}
                onPublish={(label, notes) => {
                  const snap: WorkflowVersionSnapshot = {
                    id: `ver-${Date.now()}`,
                    label,
                    notes,
                    createdAt: new Date().toLocaleTimeString(),
                    graph: controller.serialize(),
                    envVars,
                    convVars
                  }
                  setVersions((prev) => [snap, ...prev])
                }}
                onRestore={(ver) => {
                  clearWorkflowTimers()
                  clearStepTimer()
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
          </Content>
        ) : null}
      </div>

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
