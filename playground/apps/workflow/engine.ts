// Dynamic DAG execution engine, real IF/ELSE condition evaluator, variable extractor, and Start input field builder for Workflow Studio.
import {
  extractTemplateVariables,
  interpolateTemplateVariables,
  type CanvasEdge,
  type CanvasNode,
  type WorkflowEnvVariable,
  type WorkflowRunInputField,
  type WorkflowValidationIssue,
  type WorkflowValidationRule,
  type WorkflowVariableDefinition
} from '@jeryfan/kumi/canvas'
import { SYSTEM_VARIABLES } from './presets.js'
import type {
  AggregatorNodeData,
  ClassifierNodeData,
  CodeNodeData,
  ConditionOperator,
  EndNodeData,
  HttpNodeData,
  IfElseCase,
  IfElseNodeData,
  KnowledgeNodeData,
  LlmNodeData,
  StartNodeData,
  TemplateNodeData
} from './types.js'

export interface NodeExecutionResult {
  readonly status: 'success' | 'error'
  readonly durationMs: number
  readonly tokens?: number
  readonly inputs: Readonly<Record<string, unknown>>
  readonly processData?: Readonly<Record<string, unknown>>
  readonly outputs: Readonly<Record<string, unknown>>
  readonly variablePatch: Readonly<Record<string, unknown>>
  readonly branchPort?: string
  readonly error?: string
}

export interface PlannedExecutionStep {
  readonly node: CanvasNode
  readonly incomingEdgeId?: string
  readonly result: NodeExecutionResult
}

export function buildGlobalWorkflowVariables(
  envVars: readonly WorkflowEnvVariable[],
  convVars: readonly WorkflowEnvVariable[]
): readonly WorkflowVariableDefinition[] {
  return [
    ...SYSTEM_VARIABLES,
    ...envVars.map<WorkflowVariableDefinition>((v) => ({
      key: `env.${v.name}`,
      name: v.name,
      scope: 'env',
      type: v.valueType === 'secret' ? 'string' : v.valueType,
      secret: v.valueType === 'secret',
      description: v.description,
      value: v.value
    })),
    ...convVars.map<WorkflowVariableDefinition>((v) => ({
      key: `conversation.${v.name}`,
      name: v.name,
      scope: 'conversation',
      type: v.valueType === 'secret' ? 'string' : v.valueType,
      description: v.description,
      value: v.value
    }))
  ]
}

export function buildStartRunInputFields(
  nodes: readonly CanvasNode[]
): readonly WorkflowRunInputField[] {
  const startNode = nodes.find((n) => n.type === 'start')
  if (!startNode) return []
  // Why: Registry guarantees start nodes store StartNodeData.
  const data = startNode.data as StartNodeData
  return (data.fields ?? []).map<WorkflowRunInputField>((field) => ({
    name: field.name,
    label: field.label || field.name,
    type:
      field.type === 'paragraph'
        ? 'textarea'
        : field.type === 'number'
          ? 'number'
          : field.type === 'boolean'
            ? 'boolean'
            : field.type === 'select'
              ? 'select'
              : 'text',
    required: field.required,
    defaultValue: field.defaultValue,
    options: field.options?.map((opt) => ({ value: opt, label: opt }))
  }))
}

export function extractWorkflowVariableRefs(node: CanvasNode): readonly string[] {
  const refs = new Set<string>()
  const scanString = (str: unknown) => {
    if (typeof str !== 'string') return
    for (const key of extractTemplateVariables(str)) {
      refs.add(key)
    }
  }
  const addBound = (key: unknown) => {
    if (typeof key === 'string' && key.trim().length > 0) {
      refs.add(key.trim())
    }
  }

  switch (node.type) {
    case 'knowledge': {
      // Why: Registry guarantees knowledge nodes store KnowledgeNodeData.
      const d = node.data as KnowledgeNodeData
      addBound(d.queryVariable)
      break
    }
    case 'classifier': {
      // Why: Registry guarantees classifier nodes store ClassifierNodeData.
      const d = node.data as ClassifierNodeData
      addBound(d.queryVariable)
      break
    }
    case 'if-else': {
      // Why: Registry guarantees if-else nodes store IfElseNodeData.
      const d = node.data as IfElseNodeData
      for (const c of d.cases ?? []) {
        for (const cond of c.conditions ?? []) {
          addBound(cond.variable)
          scanString(cond.value)
        }
      }
      break
    }
    case 'llm': {
      // Why: Registry guarantees llm nodes store LlmNodeData.
      const d = node.data as LlmNodeData
      addBound(d.contextVariable)
      for (const msg of d.messages ?? []) {
        scanString(msg.text)
      }
      break
    }
    case 'code': {
      // Why: Registry guarantees code nodes store CodeNodeData.
      const d = node.data as CodeNodeData
      for (const inp of d.inputs ?? []) addBound(inp.variable)
      break
    }
    case 'template': {
      // Why: Registry guarantees template nodes store TemplateNodeData.
      const d = node.data as TemplateNodeData
      const localAliases = new Set<string>()
      for (const inp of d.inputs ?? []) {
        addBound(inp.variable)
        if (inp.name.trim().length > 0) {
          localAliases.add(inp.name.trim())
        }
      }
      if (typeof d.template === 'string') {
        for (const key of extractTemplateVariables(d.template)) {
          if (!localAliases.has(key)) {
            refs.add(key)
          }
        }
      }
      break
    }
    case 'aggregator': {
      // Why: Registry guarantees aggregator nodes store AggregatorNodeData.
      const d = node.data as AggregatorNodeData
      for (const v of d.variables ?? []) addBound(v)
      break
    }
    case 'http': {
      // Why: Registry guarantees http nodes store HttpNodeData.
      const d = node.data as HttpNodeData
      scanString(d.url)
      scanString(d.authValue)
      scanString(d.body)
      for (const row of d.headers ?? []) scanString(row.value)
      for (const row of d.params ?? []) scanString(row.value)
      break
    }
    case 'end': {
      // Why: Registry guarantees end nodes store EndNodeData.
      const d = node.data as EndNodeData
      for (const out of d.outputs ?? []) addBound(out.variable)
      break
    }
    default:
      break
  }
  return Array.from(refs)
}

export const WORKFLOW_VALIDATION_RULES: readonly WorkflowValidationRule[] = [
  ({ nodes }) => {
    const issues: WorkflowValidationIssue[] = []
    for (const node of nodes) {
      if (node.variant === 'note') continue
      if (node.type === 'if-else') {
        // Why: Registry guarantees if-else nodes store IfElseNodeData.
        const d = node.data as IfElseNodeData
        const cases = d.cases ?? []
        for (let idx = 0; idx < cases.length; idx += 1) {
          const branch = cases[idx]
          if (!branch) continue
          const branchLabel = idx === 0 ? 'IF' : `ELIF ${idx}`
          if (branch.conditions.length === 0) {
            issues.push({
              id: `wf-if-empty-${node.id}-${branch.id}`,
              severity: 'error',
              nodeId: node.id,
              nodeTitle: node.title,
              message: `${branchLabel} branch has no conditions configured`,
              hint: 'Add at least one condition or remove the unused branch.'
            })
            continue
          }
          for (const cond of branch.conditions) {
            if (!cond.variable.trim()) {
              issues.push({
                id: `wf-if-unbound-${node.id}-${branch.id}-${cond.id}`,
                severity: 'error',
                nodeId: node.id,
                nodeTitle: node.title,
                message: `${branchLabel} condition is missing a variable binding`,
                hint: 'Select an upstream variable in the node configuration panel.'
              })
            }
          }
        }
      } else if (node.type === 'knowledge') {
        // Why: Registry guarantees knowledge nodes store KnowledgeNodeData.
        const d = node.data as KnowledgeNodeData
        if (!d.datasets || d.datasets.length === 0) {
          issues.push({
            id: `wf-kb-datasets-${node.id}`,
            severity: 'warning',
            nodeId: node.id,
            nodeTitle: node.title,
            message: 'No knowledge base dataset selected',
            hint: 'Enable at least one dataset so retrieval returns grounded context.'
          })
        }
      } else if (node.type === 'http') {
        // Why: Registry guarantees http nodes store HttpNodeData.
        const d = node.data as HttpNodeData
        if (!d.url || !d.url.trim()) {
          issues.push({
            id: `wf-http-url-${node.id}`,
            severity: 'error',
            nodeId: node.id,
            nodeTitle: node.title,
            message: 'HTTP request URL is required',
            hint: 'Enter an endpoint URL or template expression.'
          })
        }
      } else if (node.type === 'end') {
        // Why: Registry guarantees end nodes store EndNodeData.
        const d = node.data as EndNodeData
        if (!d.outputs || d.outputs.length === 0) {
          issues.push({
            id: `wf-end-empty-${node.id}`,
            severity: 'warning',
            nodeId: node.id,
            nodeTitle: node.title,
            message: 'End node declares no output variables',
            hint: 'Bind at least one workflow output variable.'
          })
        } else {
          for (const out of d.outputs) {
            if (!out.variable.trim()) {
              issues.push({
                id: `wf-end-unbound-${node.id}-${out.id}`,
                severity: 'warning',
                nodeId: node.id,
                nodeTitle: node.title,
                message: `Output "${out.name || out.id}" is not bound to a variable`,
                hint: 'Pick an upstream variable for this workflow output.'
              })
            }
          }
        }
      }
    }
    return issues
  }
]

export function evaluateCondition(
  actual: unknown,
  operator: ConditionOperator,
  expectedRaw: string,
  vars: Readonly<Record<string, unknown>>
): boolean {
  const expected = expectedRaw.includes('{{')
    ? interpolateTemplateVariables(expectedRaw, vars)
    : expectedRaw

  const isEmpty =
    actual === undefined ||
    actual === null ||
    (typeof actual === 'string' && actual.trim() === '') ||
    (Array.isArray(actual) && actual.length === 0)

  if (operator === 'is_empty') return isEmpty
  if (operator === 'is_not_empty') return !isEmpty

  const actualStr = actual === undefined || actual === null ? '' : String(actual)
  const actualNum = Number(actual)
  const expectedNum = Number(expected)
  const bothNumeric =
    actual !== '' &&
    actual !== null &&
    actual !== undefined &&
    expected.trim() !== '' &&
    Number.isFinite(actualNum) &&
    Number.isFinite(expectedNum)

  switch (operator) {
    case 'equals':
      return bothNumeric
        ? actualNum === expectedNum
        : actualStr.toLowerCase() === expected.toLowerCase()
    case 'not_equals':
      return bothNumeric
        ? actualNum !== expectedNum
        : actualStr.toLowerCase() !== expected.toLowerCase()
    case 'contains':
      return actualStr.toLowerCase().includes(expected.toLowerCase())
    case 'not_contains':
      return !actualStr.toLowerCase().includes(expected.toLowerCase())
    case 'starts_with':
      return actualStr.toLowerCase().startsWith(expected.toLowerCase())
    case 'ends_with':
      return actualStr.toLowerCase().endsWith(expected.toLowerCase())
    case 'gt':
      return bothNumeric ? actualNum > expectedNum : actualStr > expected
    case 'gte':
      return bothNumeric ? actualNum >= expectedNum : actualStr >= expected
    case 'lt':
      return bothNumeric ? actualNum < expectedNum : actualStr < expected
    case 'lte':
      return bothNumeric ? actualNum <= expectedNum : actualStr <= expected
  }
}

function evaluateIfElseCase(
  caseItem: IfElseCase,
  vars: Readonly<Record<string, unknown>>
): boolean {
  const conds = caseItem.conditions ?? []
  if (conds.length === 0) return false
  if (caseItem.logicalOperator === 'or') {
    return conds.some((c) => evaluateCondition(vars[c.variable], c.operator, c.value, vars))
  }
  return conds.every((c) => evaluateCondition(vars[c.variable], c.operator, c.value, vars))
}

export function executeWorkflowNode(
  node: CanvasNode,
  vars: Readonly<Record<string, unknown>>,
  formInputs?: Readonly<Record<string, unknown>>
): NodeExecutionResult {
  switch (node.type) {
    case 'start': {
      // Why: Registry guarantees start nodes hold StartNodeData.
      const data = node.data as StartNodeData
      const outputs: Record<string, unknown> = {}
      const patch: Record<string, unknown> = {}
      for (const field of data.fields ?? []) {
        const val =
          formInputs && Object.hasOwn(formInputs, field.name)
            ? formInputs[field.name]
            : Object.hasOwn(vars, `${node.id}.${field.name}`)
              ? vars[`${node.id}.${field.name}`]
              : (field.defaultValue ?? '')
        outputs[field.name] = val
        patch[`${node.id}.${field.name}`] = val
      }
      return {
        status: 'success',
        durationMs: 14,
        inputs: outputs,
        outputs,
        variablePatch: patch
      }
    }

    case 'knowledge': {
      // Why: Registry guarantees knowledge nodes hold KnowledgeNodeData.
      const data = node.data as KnowledgeNodeData
      const query = String(vars[data.queryVariable] ?? vars['node-start.user_query'] ?? '')
      const simulateLow = Boolean(
        vars['node-start.simulate_low_confidence'] ?? formInputs?.simulate_low_confidence
      )
      const existingConfidence = vars[`${node.id}.confidence`]
      const confidence =
        typeof existingConfidence === 'number' && Number.isFinite(existingConfidence)
          ? existingConfidence
          : simulateLow
            ? 0.64
            : 0.94
      const primaryDataset = data.datasets[0] ?? 'kumi-architecture-docs'
      const chunks = [
        {
          dataset: primaryDataset,
          doc: 'docs/architecture/styling-and-theming.md',
          score: confidence,
          excerpt: `Matched "${query.slice(0, 60)}" across ${primaryDataset} (Top-${data.topK}).`
        },
        {
          dataset: data.datasets[1] ?? primaryDataset,
          doc: 'src/adapters/Portal.tsx',
          score: Number(Math.max(0.45, confidence - 0.05).toFixed(2)),
          excerpt:
            'Deferred portal target mounting prevents light/dark scope flash on initial frame.'
        }
      ]
      return {
        status: 'success',
        durationMs: 118,
        inputs: { query, datasets: data.datasets, topK: data.topK, rerank: data.rerankEnabled },
        processData: { threshold: data.scoreThreshold, matchedCount: chunks.length },
        outputs: {
          result: chunks,
          confidence,
          top_source: chunks[0]?.doc ?? primaryDataset
        },
        variablePatch: {
          [`${node.id}.result`]: chunks,
          [`${node.id}.confidence`]: confidence,
          [`${node.id}.top_source`]: chunks[0]?.doc ?? primaryDataset
        }
      }
    }

    case 'classifier': {
      // Why: Registry guarantees classifier nodes hold ClassifierNodeData.
      const data = node.data as ClassifierNodeData
      const query = String(vars[data.queryVariable] ?? '').toLowerCase()
      const classes = data.classes ?? []
      let matched = classes[0]
      for (const cls of classes) {
        const keywords = cls.name
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 3)
        if (keywords.some((kw) => query.includes(kw))) {
          matched = cls
          break
        }
      }
      const classId = matched?.id ?? 'cls-default'
      const className = matched?.name ?? 'Default'
      return {
        status: 'success',
        durationMs: 92,
        tokens: 64,
        inputs: { query, model: data.model, classes: classes.map((c) => c.name) },
        outputs: { class_name: className, class_id: classId },
        branchPort: classId,
        variablePatch: {
          [`${node.id}.class_name`]: className,
          [`${node.id}.class_id`]: classId
        }
      }
    }

    case 'if-else': {
      // Why: Registry guarantees if-else nodes hold IfElseNodeData.
      const data = node.data as IfElseNodeData
      let matchedCaseId = 'else'
      let matchedLabel = 'ELSE'
      const evaluations: Array<{ readonly case: string; readonly passed: boolean }> = []
      for (let idx = 0; idx < (data.cases ?? []).length; idx += 1) {
        const caseItem = data.cases[idx]
        if (!caseItem) continue
        const label = idx === 0 ? 'IF' : `ELIF ${idx}`
        const passed = evaluateIfElseCase(caseItem, vars)
        evaluations.push({ case: label, passed })
        if (passed && matchedCaseId === 'else') {
          matchedCaseId = caseItem.id
          matchedLabel = label
        }
      }
      return {
        status: 'success',
        durationMs: 24,
        inputs: { evaluatedCases: data.cases.length },
        processData: { evaluations, selectedBranch: matchedLabel },
        outputs: { matched_case: matchedLabel },
        branchPort: matchedCaseId,
        variablePatch: {
          [`${node.id}.matched_case`]: matchedLabel
        }
      }
    }

    case 'llm': {
      // Why: Registry guarantees llm nodes hold LlmNodeData.
      const data = node.data as LlmNodeData
      const renderedMessages = (data.messages ?? []).map((msg) => ({
        role: msg.role,
        content: interpolateTemplateVariables(msg.text, vars)
      }))
      const userText =
        renderedMessages.find((m) => m.role === 'user')?.content ??
        renderedMessages[0]?.content ??
        ''
      const shouldFail =
        data.errorStrategy !== 'none' && userText.toLowerCase().includes('simulate_error')
      if (shouldFail) {
        if (data.errorStrategy === 'default-value') {
          const fallback = data.defaultOutputText || 'Default fallback response.'
          return {
            status: 'success',
            durationMs: 140,
            inputs: { model: data.model, temperature: data.temperature },
            processData: { renderedMessages, handledBy: 'default-value' },
            outputs: { text: fallback, usage: { prompt_tokens: 42, completion_tokens: 12 } },
            variablePatch: {
              [`${node.id}.text`]: fallback,
              [`${node.id}.usage`]: { prompt_tokens: 42, completion_tokens: 12 }
            }
          }
        }
        return {
          status: 'error',
          durationMs: 120,
          inputs: { model: data.model, temperature: data.temperature },
          processData: { renderedMessages, handledBy: 'fail-branch' },
          outputs: { error: 'Simulated LLM timeout routed to FAIL branch.' },
          branchPort: 'fail-branch',
          error: 'Simulated LLM timeout routed to FAIL branch.',
          variablePatch: {}
        }
      }

      const contextPreview = data.contextVariable ? vars[data.contextVariable] : undefined
      const text =
        `[${data.model}] ${userText ? `Response for "${userText.slice(0, 72)}": ` : ''}` +
        (contextPreview
          ? 'Grounded using retrieved Kumi architecture context — nested KumiProvider overrides isolate portal hosts so light/dark tokens stay consistent.'
          : 'Synthesized structured response with zero unresolved template variables.')
      const usage = { prompt_tokens: 128, completion_tokens: 86, total_tokens: 214 }
      return {
        status: 'success',
        durationMs: 342,
        tokens: usage.total_tokens,
        inputs: {
          model: data.model,
          temperature: data.temperature,
          topP: data.topP,
          maxTokens: data.maxTokens
        },
        processData: { messages: renderedMessages },
        outputs: { text, usage },
        variablePatch: {
          [`${node.id}.text`]: text,
          [`${node.id}.usage`]: usage
        }
      }
    }

    case 'code': {
      // Why: Registry guarantees code nodes hold CodeNodeData.
      const data = node.data as CodeNodeData
      const boundInputs: Record<string, unknown> = {}
      for (const inp of data.inputs ?? []) {
        boundInputs[inp.name] = vars[inp.variable]
      }
      const firstInputStr = String(Object.values(boundInputs)[0] ?? '')
      const outputs: Record<string, unknown> = {}
      const patch: Record<string, unknown> = {}
      for (const out of data.outputs ?? []) {
        const val =
          out.type === 'number'
            ? Math.max(1, firstInputStr.trim().split(/\s+/).filter(Boolean).length)
            : out.type === 'boolean'
              ? firstInputStr.length > 0
              : out.type === 'array'
                ? firstInputStr.trim().split(/\s+/).filter(Boolean).slice(0, 6)
                : out.type === 'object'
                  ? { runtime: data.language, inputKeys: Object.keys(boundInputs), ok: true }
                  : `[${data.language}] Transformed: ${firstInputStr.slice(0, 88)}`
        outputs[out.name] = val
        patch[`${node.id}.${out.name}`] = val
      }
      return {
        status: 'success',
        durationMs: 38,
        inputs: boundInputs,
        processData: { language: data.language, code: data.code },
        outputs,
        variablePatch: patch
      }
    }

    case 'template': {
      // Why: Registry guarantees template nodes hold TemplateNodeData.
      const data = node.data as TemplateNodeData
      const localVars: Record<string, unknown> = { ...vars }
      const boundInputs: Record<string, unknown> = {}
      for (const inp of data.inputs ?? []) {
        localVars[inp.name] = vars[inp.variable]
        boundInputs[inp.name] = vars[inp.variable]
      }
      const output = interpolateTemplateVariables(data.template, localVars)
      return {
        status: 'success',
        durationMs: 18,
        inputs: boundInputs,
        outputs: { output },
        variablePatch: { [`${node.id}.output`]: output }
      }
    }

    case 'aggregator': {
      // Why: Registry guarantees aggregator nodes hold AggregatorNodeData.
      const data = node.data as AggregatorNodeData
      let chosenValue: unknown = null
      let chosenKey = ''
      for (const varKey of data.variables ?? []) {
        const val = vars[varKey]
        if (val !== undefined && val !== null && val !== '') {
          chosenValue = val
          chosenKey = varKey
          break
        }
      }
      return {
        status: 'success',
        durationMs: 12,
        inputs: { candidates: data.variables },
        processData: { selectedSource: chosenKey || '(none)' },
        outputs: { output: chosenValue },
        variablePatch: { [`${node.id}.output`]: chosenValue }
      }
    }

    case 'http': {
      // Why: Registry guarantees http nodes hold HttpNodeData.
      const data = node.data as HttpNodeData
      const resolvedUrl = interpolateTemplateVariables(data.url, vars)
      const resolvedBody = interpolateTemplateVariables(data.body, vars)
      const resolvedHeaders: Record<string, string> = {}
      for (const h of data.headers ?? []) {
        if (h.key.trim()) {
          resolvedHeaders[h.key.trim()] = interpolateTemplateVariables(h.value, vars)
        }
      }
      if (data.errorStrategy !== 'none' && resolvedUrl.includes('fail')) {
        if (data.errorStrategy === 'default-value') {
          const fallbackBody = JSON.stringify({
            fallback: true,
            status: 'degraded',
            url: resolvedUrl
          })
          return {
            status: 'success',
            durationMs: 140,
            inputs: { method: data.method, url: resolvedUrl, headers: resolvedHeaders },
            processData: { handledBy: 'default-value' },
            outputs: {
              body: fallbackBody,
              status_code: 200,
              headers: { 'content-type': 'application/json', 'x-kumi-fallback': '1' }
            },
            variablePatch: {
              [`${node.id}.body`]: fallbackBody,
              [`${node.id}.status_code`]: 200,
              [`${node.id}.headers`]: { 'content-type': 'application/json', 'x-kumi-fallback': '1' }
            }
          }
        }
        return {
          status: 'error',
          durationMs: 180,
          inputs: { method: data.method, url: resolvedUrl, headers: resolvedHeaders },
          outputs: { status_code: 503, body: 'Upstream service unavailable' },
          branchPort: 'fail-branch',
          error: 'HTTP 503 routed to FAIL branch',
          variablePatch: {}
        }
      }
      const channel = String(vars['env.escalation_channel'] ?? '#support-tier2')
      const body = `Escalated to ${channel} via ${data.method} ${resolvedUrl} · Ticket TKT-2048`
      return {
        status: 'success',
        durationMs: 174,
        inputs: {
          method: data.method,
          url: resolvedUrl,
          authType: data.authType,
          headers: resolvedHeaders
        },
        processData: { requestBody: resolvedBody },
        outputs: {
          body,
          status_code: 201,
          headers: { 'content-type': 'application/json', 'x-request-id': 'req_kumi_91a' }
        },
        variablePatch: {
          [`${node.id}.body`]: body,
          [`${node.id}.status_code`]: 201,
          [`${node.id}.headers`]: { 'content-type': 'application/json' }
        }
      }
    }

    case 'end': {
      // Why: Registry guarantees end nodes hold EndNodeData.
      const data = node.data as EndNodeData
      const outputs: Record<string, unknown> = {}
      const patch: Record<string, unknown> = {}
      for (const out of data.outputs ?? []) {
        const val = vars[out.variable]
        outputs[out.name] = val
        patch[`${node.id}.${out.name}`] = val
      }
      return {
        status: 'success',
        durationMs: 10,
        inputs: { bindings: data.outputs },
        outputs,
        variablePatch: patch
      }
    }

    default:
      return {
        status: 'success',
        durationMs: 15,
        inputs: {},
        outputs: {},
        variablePatch: {}
      }
  }
}

export function buildWorkflowExecutionPlan(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  initialVars: Readonly<Record<string, unknown>>,
  overriddenKeys: ReadonlySet<string>,
  formInputs: Readonly<Record<string, unknown>>
): {
  readonly steps: readonly PlannedExecutionStep[]
  readonly skippedNodeIds: readonly string[]
  readonly takenEdgeIds: ReadonlySet<string>
  readonly skippedEdgeIds: readonly string[]
} {
  const executableNodes = nodes.filter((n) => n.variant !== 'note')
  const nodeMap = new Map(executableNodes.map((n) => [n.id, n]))
  const workingVars: Record<string, unknown> = { ...initialVars }

  // Clear previous non-overridden node runtime outputs so branch aggregators only see values produced in THIS run.
  for (const node of executableNodes) {
    const prefix = `${node.id}.`
    for (const key of Object.keys(workingVars)) {
      if (key.startsWith(prefix) && !overriddenKeys.has(key)) {
        delete workingVars[key]
      }
    }
  }

  const entries = executableNodes.filter((n) => n.type === 'start')
  const startNodes =
    entries.length > 0
      ? entries
      : executableNodes.filter((n) => !edges.some((e) => e.target === n.id))

  const queue: Array<{ readonly nodeId: string; readonly edgeId?: string }> = startNodes.map(
    (n) => ({ nodeId: n.id })
  )
  const visited = new Set<string>()
  const takenEdgeIds = new Set<string>()
  const steps: PlannedExecutionStep[] = []

  while (queue.length > 0) {
    const next = queue.shift()
    if (!next || visited.has(next.nodeId)) continue
    const node = nodeMap.get(next.nodeId)
    if (!node) continue
    visited.add(node.id)
    if (next.edgeId) takenEdgeIds.add(next.edgeId)

    const result = executeWorkflowNode(node, workingVars, formInputs)
    for (const [k, v] of Object.entries(result.variablePatch)) {
      if (!overriddenKeys.has(k)) {
        workingVars[k] = v
      }
    }
    steps.push({ node, incomingEdgeId: next.edgeId, result })

    const outgoing = edges.filter((e) => e.source === node.id)
    let edgesToFollow: readonly CanvasEdge[]
    if (result.branchPort) {
      edgesToFollow = outgoing.filter((e) => e.sourcePort === result.branchPort)
    } else if (result.status === 'error') {
      edgesToFollow = outgoing.filter((e) => e.sourcePort === 'fail-branch')
    } else {
      edgesToFollow = outgoing.filter((e) => e.sourcePort !== 'fail-branch')
    }

    for (const edge of edgesToFollow) {
      if (!visited.has(edge.target)) {
        queue.push({ nodeId: edge.target, edgeId: edge.id })
      }
    }
  }

  const skippedNodeIds = executableNodes.filter((n) => !visited.has(n.id)).map((n) => n.id)
  const skippedEdgeIds = edges.filter((e) => !takenEdgeIds.has(e.id)).map((e) => e.id)
  return { steps, skippedNodeIds, takenEdgeIds, skippedEdgeIds }
}
