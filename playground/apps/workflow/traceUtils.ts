// Workflow tracing adapter (WorkflowRunRecord -> TraceSpan[]), cURL request parser, and Draft-vs-Version structural graph diff utilities.
import type {
  CanvasSerializedNode,
  CanvasSerializedState,
  WorkflowEnvVariable,
  WorkflowRunRecord,
  WorkflowRunStep
} from '@jeryfan/kumi/canvas'
import type { TraceSpan, TraceSpanKind, TraceSpanStatus } from '@jeryfan/kumi/trace-viewer'
import type { HttpAuthType, HttpBodyType, HttpMethod, KeyValueRow } from './types.js'

function mapNodeTypeToTraceKind(nodeType?: string): TraceSpanKind {
  switch (nodeType) {
    case 'llm':
    case 'classifier':
    case 'parameter-extractor':
      return 'llm'
    case 'knowledge':
      return 'retrieval'
    case 'http':
      return 'http'
    case 'code':
    case 'template':
    case 'assigner':
      return 'tool'
    case 'if-else':
      return 'guardrail'
    case 'iteration':
    case 'loop':
    case 'start':
    case 'end':
    case 'answer':
    case 'aggregator':
      return 'workflow'
    default:
      return 'custom'
  }
}

function mapStepStatusToTraceStatus(status: WorkflowRunStep['status']): TraceSpanStatus {
  switch (status) {
    case 'running':
      return 'running'
    case 'error':
      return 'error'
    case 'skipped':
      return 'skipped'
    default:
      return 'ok'
  }
}

export function workflowRunToTraceSpans(run: WorkflowRunRecord): readonly TraceSpan[] {
  const rootId = `trace-root-${run.id}`
  const totalDuration = Math.max(
    1,
    run.durationMs ??
      run.steps.reduce((maxEnd, step) => {
        const end = (step.startOffsetMs ?? 0) + (step.durationMs ?? 0)
        return Math.max(maxEnd, end)
      }, 1)
  )

  const rootStatus: TraceSpanStatus =
    run.status === 'error' ? 'error' : run.status === 'running' ? 'running' : 'ok'

  const hasStepTokens = run.steps.some((step) => typeof step.tokens === 'number' && step.tokens > 0)

  const rootSpan: TraceSpan = {
    id: rootId,
    parentId: null,
    name: run.mode === 'single-step' ? (run.targetNodeTitle ?? 'Single-Step Run') : 'Workflow Run',
    service: 'beacon-workflow-runner',
    kind: 'workflow',
    status: rootStatus,
    startMs: 0,
    durationMs: totalDuration,
    tokens:
      !hasStepTokens && run.totalTokens !== undefined ? { total: run.totalTokens } : undefined,
    errorMessage: run.error,
    attributes: {
      runId: run.id,
      mode: run.mode,
      stepCount: run.steps.length,
      ...(run.totalTokens !== undefined ? { totalTokens: run.totalTokens } : {}),
      startedAt: run.startedAt ?? ''
    },
    input: run.inputs,
    output: run.outputs
  }

  const knownStepIds = new Set(run.steps.map((s) => s.id))
  let runningCursorMs = 0

  const stepSpans: TraceSpan[] = run.steps.map((step) => {
    const startMs = step.startOffsetMs !== undefined ? step.startOffsetMs : runningCursorMs
    const durationMs = Math.max(1, step.durationMs ?? 1)
    if (!step.parentStepId) {
      runningCursorMs = Math.max(runningCursorMs, startMs + durationMs)
    }
    const parentId =
      step.parentStepId && knownStepIds.has(step.parentStepId) ? step.parentStepId : rootId

    const attrs: Record<string, unknown> = {
      nodeId: step.nodeId,
      nodeType: step.nodeType ?? 'custom'
    }
    if (step.iterationIndex !== undefined) {
      attrs.iterationIndex = step.iterationIndex
    }
    if (step.processData && typeof step.processData === 'object') {
      for (const [k, v] of Object.entries(step.processData)) {
        attrs[k] = v
      }
    }

    const spanName =
      step.iterationIndex !== undefined ? `${step.title} (#${step.iterationIndex + 1})` : step.title

    return {
      id: step.id,
      parentId,
      name: spanName,
      service: step.nodeType ?? 'node',
      kind: mapNodeTypeToTraceKind(step.nodeType),
      status: mapStepStatusToTraceStatus(step.status),
      startMs,
      durationMs,
      tokens: step.tokens !== undefined ? { total: step.tokens } : undefined,
      errorMessage: step.error,
      attributes: attrs,
      input: step.inputs,
      output: step.outputs
    }
  })

  return [rootSpan, ...stepSpans]
}

export interface ParsedCurlRequest {
  readonly method: HttpMethod
  readonly url: string
  readonly authType: HttpAuthType
  readonly authValue: string
  readonly authHeader?: string
  readonly authUsername?: string
  readonly headers: readonly KeyValueRow[]
  readonly params: readonly KeyValueRow[]
  readonly bodyType: HttpBodyType
  readonly body: string
  readonly bodyFields?: readonly KeyValueRow[]
}

function tokenizeShellCommand(raw: string): string[] {
  const normalized = raw.replace(/\\\r?\n/g, ' ').trim()
  const tokens: string[] = []
  let current = ''
  let quote: "'" | '"' | null = null
  let escaped = false

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]
    if (ch === undefined) break
    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (quote === "'") {
      if (ch === "'") {
        quote = null
      } else {
        current += ch
      }
      continue
    }
    if (ch === '\\') {
      escaped = true
      continue
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = null
      } else {
        current += ch
      }
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }
  if (current.length > 0) tokens.push(current)
  return tokens
}

function uid(prefix: string, idx: number): string {
  return `${prefix}-${Date.now().toString(36)}-${idx}`
}

export function parseCurlCommand(raw: string): ParsedCurlRequest | { readonly error: string } {
  const tokens = tokenizeShellCommand(raw)
  if (tokens.length === 0) {
    return { error: 'Paste a valid curl command to import.' }
  }

  let idx = tokens[0]?.toLowerCase() === 'curl' ? 1 : 0
  let method: HttpMethod | null = null
  let url = ''
  let authType: HttpAuthType = 'none'
  let authValue = ''
  let authHeader: string | undefined
  let authUsername: string | undefined
  const headers: KeyValueRow[] = []
  const formFields: KeyValueRow[] = []
  let isMultipart = false
  let isUrlEncoded = false
  const bodyChunks: string[] = []

  while (idx < tokens.length) {
    const tok = tokens[idx]
    if (!tok) {
      idx += 1
      continue
    }
    if (tok === '-X' || tok === '--request') {
      const next = (tokens[idx + 1] ?? '').toUpperCase()
      if (
        next === 'GET' ||
        next === 'POST' ||
        next === 'PUT' ||
        next === 'PATCH' ||
        next === 'DELETE'
      ) {
        method = next
      }
      idx += 2
      continue
    }
    if (tok === '-H' || tok === '--header') {
      const rawHeader = tokens[idx + 1] ?? ''
      const colonIdx = rawHeader.indexOf(':')
      if (colonIdx > 0) {
        const key = rawHeader.slice(0, colonIdx).trim()
        const value = rawHeader.slice(colonIdx + 1).trim()
        const lowerKey = key.toLowerCase()
        if (lowerKey === 'authorization' && value.toLowerCase().startsWith('bearer ')) {
          authType = 'bearer'
          authValue = value.slice(7).trim()
        } else if (lowerKey === 'x-api-key') {
          authType = 'api-key'
          authHeader = key
          authValue = value
        } else {
          if (
            lowerKey === 'content-type' &&
            value.toLowerCase().includes('x-www-form-urlencoded')
          ) {
            isUrlEncoded = true
          }
          headers.push({ id: uid('hdr', headers.length), key, value })
        }
      }
      idx += 2
      continue
    }
    if (tok === '-u' || tok === '--user') {
      const rawCred = tokens[idx + 1] ?? ''
      const sep = rawCred.indexOf(':')
      authType = 'basic'
      if (sep >= 0) {
        authUsername = rawCred.slice(0, sep)
        authValue = rawCred.slice(sep + 1)
      } else {
        authUsername = rawCred
        authValue = ''
      }
      idx += 2
      continue
    }
    if (
      tok === '-d' ||
      tok === '--data' ||
      tok === '--data-raw' ||
      tok === '--data-binary' ||
      tok === '--data-urlencode'
    ) {
      if (tok === '--data-urlencode') isUrlEncoded = true
      const payload = tokens[idx + 1] ?? ''
      bodyChunks.push(payload)
      idx += 2
      continue
    }
    if (tok === '-F' || tok === '--form') {
      isMultipart = true
      const rawField = tokens[idx + 1] ?? ''
      const eq = rawField.indexOf('=')
      if (eq > 0) {
        formFields.push({
          id: uid('fld', formFields.length),
          key: rawField.slice(0, eq).trim(),
          value: rawField.slice(eq + 1).trim()
        })
      }
      idx += 2
      continue
    }
    if (tok === '--url') {
      url = tokens[idx + 1] ?? url
      idx += 2
      continue
    }
    if (!tok.startsWith('-') && !url && /^https?:\/\//i.test(tok)) {
      url = tok
    }
    idx += 1
  }

  if (!url) {
    return { error: 'No http(s) URL found in curl command.' }
  }

  const params: KeyValueRow[] = []
  let cleanUrl = url
  try {
    const parsedUrl = new URL(url)
    parsedUrl.searchParams.forEach((val, key) => {
      params.push({ id: uid('prm', params.length), key, value: val })
    })
    parsedUrl.search = ''
    cleanUrl = parsedUrl.toString()
  } catch {
    // Why: URLs containing {{template}} variables are not valid RFC 3986 until runtime interpolation.
  }

  const combinedBody = bodyChunks.join('&')
  let bodyType: HttpBodyType = 'none'
  let body = ''
  let bodyFields: KeyValueRow[] | undefined

  if (isMultipart) {
    bodyType = 'form-data'
    bodyFields = formFields
  } else if (isUrlEncoded && combinedBody) {
    bodyType = 'x-www-form-urlencoded'
    bodyFields = combinedBody
      .split('&')
      .filter(Boolean)
      .map((pair, pairIdx) => {
        const eq = pair.indexOf('=')
        return eq >= 0
          ? {
              id: uid('ufld', pairIdx),
              key: decodeURIComponent(pair.slice(0, eq)),
              value: decodeURIComponent(pair.slice(eq + 1))
            }
          : { id: uid('ufld', pairIdx), key: pair, value: '' }
      })
  } else if (combinedBody) {
    const trimmed = combinedBody.trim()
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      bodyType = 'json'
      try {
        body = JSON.stringify(JSON.parse(trimmed), null, 2)
      } catch {
        // Why: Preserve raw template JSON payloads that contain unquoted {{var}} expressions.
        body = trimmed
      }
    } else {
      bodyType = 'raw'
      body = combinedBody
    }
  }

  const finalMethod: HttpMethod = method ?? (bodyType !== 'none' ? 'POST' : 'GET')

  return {
    method: finalMethod,
    url: cleanUrl,
    authType,
    authValue,
    authHeader,
    authUsername,
    headers,
    params,
    bodyType,
    body,
    bodyFields
  }
}

export interface GraphDiffNodeEntry {
  readonly id: string
  readonly title: string
  readonly type: string
}

export interface GraphStructuralDiff {
  readonly addedNodes: readonly GraphDiffNodeEntry[]
  readonly removedNodes: readonly GraphDiffNodeEntry[]
  readonly modifiedNodes: readonly GraphDiffNodeEntry[]
  readonly addedEdgeCount: number
  readonly removedEdgeCount: number
  readonly variablesChanged: boolean
  readonly hasChanges: boolean
}

export interface ComputeGraphDiffOptions {
  readonly draftEnvVars?: readonly WorkflowEnvVariable[]
  readonly draftConvVars?: readonly WorkflowEnvVariable[]
  readonly baseEnvVars?: readonly WorkflowEnvVariable[]
  readonly baseConvVars?: readonly WorkflowEnvVariable[]
}

function stableNodeSignature(node: CanvasSerializedNode): string {
  return JSON.stringify({
    type: node.type,
    variant: node.variant ?? 'default',
    parentId: node.parentId ?? null,
    title: node.title,
    description: node.description ?? '',
    data: node.data ?? null
  })
}

function stableVarsSignature(vars?: readonly WorkflowEnvVariable[]): string {
  if (!vars || vars.length === 0) return '[]'
  return JSON.stringify(
    vars.map((v) => ({
      name: v.name,
      valueType: v.valueType,
      value: v.value,
      description: v.description ?? ''
    }))
  )
}

function edgeKey(e: {
  readonly source: string
  readonly sourcePort: string
  readonly target: string
  readonly targetPort: string
}): string {
  return `${e.source}:${e.sourcePort}->${e.target}:${e.targetPort}`
}

/** Compares `draft` against `baseline` (e.g. a published version snapshot). */
export function computeGraphDiff(
  draft: CanvasSerializedState,
  baseline: CanvasSerializedState,
  options?: ComputeGraphDiffOptions
): GraphStructuralDiff {
  const draftNodes = new Map(draft.nodes.map((n) => [n.id, n]))
  const baseNodes = new Map(baseline.nodes.map((n) => [n.id, n]))

  const addedNodes: GraphDiffNodeEntry[] = []
  const removedNodes: GraphDiffNodeEntry[] = []
  const modifiedNodes: GraphDiffNodeEntry[] = []

  for (const [id, node] of draftNodes) {
    const prev = baseNodes.get(id)
    if (!prev) {
      addedNodes.push({ id, title: node.title, type: node.type })
    } else if (stableNodeSignature(node) !== stableNodeSignature(prev)) {
      modifiedNodes.push({ id, title: node.title, type: node.type })
    }
  }

  for (const [id, node] of baseNodes) {
    if (!draftNodes.has(id)) {
      removedNodes.push({ id, title: node.title, type: node.type })
    }
  }

  const draftEdges = new Set(draft.edges.map(edgeKey))
  const baseEdges = new Set(baseline.edges.map(edgeKey))

  let addedEdgeCount = 0
  let removedEdgeCount = 0
  for (const k of draftEdges) {
    if (!baseEdges.has(k)) addedEdgeCount += 1
  }
  for (const k of baseEdges) {
    if (!draftEdges.has(k)) removedEdgeCount += 1
  }

  const variablesChanged = Boolean(
    options &&
    (stableVarsSignature(options.draftEnvVars) !== stableVarsSignature(options.baseEnvVars) ||
      stableVarsSignature(options.draftConvVars) !== stableVarsSignature(options.baseConvVars))
  )

  const hasChanges =
    addedNodes.length > 0 ||
    removedNodes.length > 0 ||
    modifiedNodes.length > 0 ||
    addedEdgeCount > 0 ||
    removedEdgeCount > 0 ||
    variablesChanged

  return {
    addedNodes,
    removedNodes,
    modifiedNodes,
    addedEdgeCount,
    removedEdgeCount,
    variablesChanged,
    hasChanges
  }
}
