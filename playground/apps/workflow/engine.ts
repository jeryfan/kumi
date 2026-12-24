// Workflow variable extraction, graph validation rules, FastAPI payload normalizer, and static-host topological fallback engine for all 15 node types.
import {
  extractTemplateVariables,
  interpolateTemplateVariables,
  normalizeConditionOperator,
  type CanvasEdge,
  type CanvasNode,
  type CanvasSerializedNode,
  type WorkflowEnvVariable,
  type WorkflowRunInputField,
  type WorkflowRunRecord,
  type WorkflowRunStep,
  type WorkflowValidationIssue,
  type WorkflowValidationRule,
  type WorkflowVariableDefinition
} from '@jeryfan/kumi/canvas'
import { SYSTEM_VARIABLES } from './presets.js'
import type {
  AggregatorNodeData,
  AnswerNodeData,
  AssignerNodeData,
  ClassifierNodeData,
  CodeNodeData,
  EndNodeData,
  HttpNodeData,
  IfElseCase,
  IfElseCondition,
  IfElseNodeData,
  IterationNodeData,
  KnowledgeNodeData,
  LlmNodeData,
  LoopNodeData,
  ParameterExtractorNodeData,
  StartNodeData,
  TemplateNodeData
} from './types.js'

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
              : field.type === 'object'
                ? 'json'
                : 'text',
    required: field.required,
    placeholder: field.placeholder,
    defaultValue: field.defaultValue,
    options: field.options?.map((opt) => ({ value: opt, label: opt }))
  }))
}

export function buildDefaultStartInputs(nodes: readonly CanvasNode[]): Record<string, unknown> {
  const startNode = nodes.find((n) => n.type === 'start')
  if (!startNode) return {}
  // Why: Registry guarantees start nodes store StartNodeData.
  const data = startNode.data as StartNodeData
  const defaults: Record<string, unknown> = {}
  for (const field of data.fields ?? []) {
    if (field.defaultValue !== undefined) {
      defaults[field.name] = field.defaultValue
    }
  }
  return defaults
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
      scanString(d.instructions)
      break
    }
    case 'parameter-extractor': {
      // Why: Registry guarantees parameter-extractor nodes store ParameterExtractorNodeData.
      const d = node.data as ParameterExtractorNodeData
      addBound(d.queryVariable)
      scanString(d.instructions)
      break
    }
    case 'if-else': {
      // Why: Registry guarantees if-else nodes store IfElseNodeData.
      const d = node.data as IfElseNodeData
      for (const c of d.cases ?? []) {
        for (const cond of c.conditions ?? []) {
          addBound(cond.variable)
          if (cond.valueMode === 'variable') {
            addBound(cond.value)
          } else {
            scanString(cond.value)
          }
        }
      }
      break
    }
    case 'llm': {
      // Why: Registry guarantees llm nodes store LlmNodeData.
      const d = node.data as LlmNodeData
      addBound(d.contextVariable)
      if (d.visionEnabled) addBound(d.visionVariable)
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
        const forLoopRe = /\{%-?\s*for\s+([A-Za-z_][\w]*(?:\s*,\s*[A-Za-z_][\w]*)*)\s+in\b/g
        for (const match of d.template.matchAll(forLoopRe)) {
          for (const rawName of (match[1] ?? '').split(',')) {
            const name = rawName.trim()
            if (name) localAliases.add(name)
          }
        }
        const setVarRe = /\{%-?\s*set\s+([A-Za-z_][\w]*)\s*=/g
        for (const match of d.template.matchAll(setVarRe)) {
          const name = match[1]?.trim()
          if (name) localAliases.add(name)
        }
        for (const key of extractTemplateVariables(d.template)) {
          const rootKey = key.split('.')[0] ?? key
          if (!localAliases.has(key) && !localAliases.has(rootKey)) {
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
      scanString(d.authUsername)
      scanString(d.body)
      for (const row of d.headers ?? []) scanString(row.value)
      for (const row of d.params ?? []) scanString(row.value)
      for (const row of d.bodyFields ?? []) scanString(row.value)
      break
    }
    case 'iteration': {
      // Why: Registry guarantees iteration nodes store IterationNodeData.
      const d = node.data as IterationNodeData
      addBound(d.iteratorVariable)
      break
    }
    case 'loop': {
      // Why: Registry guarantees loop nodes store LoopNodeData.
      const d = node.data as LoopNodeData
      for (const cond of d.breakConditions ?? []) {
        if (cond.variable && !cond.variable.startsWith('loop.')) {
          addBound(cond.variable)
        }
        if (cond.valueMode === 'variable' && cond.value && !cond.value.startsWith('loop.')) {
          addBound(cond.value)
        } else {
          scanString(cond.value)
        }
      }
      break
    }
    case 'assigner': {
      // Why: Registry guarantees assigner nodes store AssignerNodeData.
      const d = node.data as AssignerNodeData
      for (const item of d.items ?? []) {
        if (item.operation === 'clear') continue
        if (item.valueMode === 'variable') {
          addBound(item.valueVariable)
        } else {
          scanString(item.value)
        }
      }
      break
    }
    case 'answer': {
      // Why: Registry guarantees answer nodes store AnswerNodeData.
      const d = node.data as AnswerNodeData
      scanString(d.answer)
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

/** Builds a reverse index mapping canonical variable keys to every node that reads or mutates them. */
export function collectAllVariableUsages(
  nodes: readonly CanvasNode[]
): ReadonlyMap<string, readonly CanvasNode[]> {
  const usage = new Map<string, CanvasNode[]>()
  const addUse = (key: string, node: CanvasNode) => {
    const clean = key.trim()
    if (!clean) return
    const list = usage.get(clean) ?? []
    if (!list.some((n) => n.id === node.id)) {
      list.push(node)
      usage.set(clean, list)
    }
  }

  for (const node of nodes) {
    if (node.variant === 'note') continue
    for (const ref of extractWorkflowVariableRefs(node)) {
      addUse(ref, node)
    }
    if (node.type === 'iteration') {
      // Why: Registry guarantees iteration nodes store IterationNodeData.
      const d = node.data as IterationNodeData
      if (d.outputVariable) addUse(d.outputVariable, node)
    } else if (node.type === 'assigner') {
      // Why: Registry guarantees assigner nodes store AssignerNodeData.
      const d = node.data as AssignerNodeData
      for (const item of d.items ?? []) {
        if (item.targetVariable) addUse(item.targetVariable, node)
      }
    } else if (node.type === 'loop') {
      // Why: Registry guarantees loop nodes store LoopNodeData.
      const d = node.data as LoopNodeData
      for (const cond of d.breakConditions ?? []) {
        if (cond.variable) addUse(cond.variable, node)
        if (cond.valueMode === 'variable' && cond.value) addUse(cond.value, node)
      }
    }
  }
  return usage
}

export function serializeNodesForBackend(
  nodes: readonly CanvasSerializedNode[]
): readonly Record<string, unknown>[] {
  return nodes.map((node) => {
    let normalizedData: unknown = node.data
    if (node.type === 'if-else' && typeof node.data === 'object' && node.data !== null) {
      // Why: Narrow if-else node data to sync valueMode -> rhsMode expected by FastAPI workflow_runner.py.
      const d = node.data as IfElseNodeData
      normalizedData = {
        ...d,
        cases: (d.cases ?? []).map((c) => ({
          ...c,
          conditions: (c.conditions ?? []).map((cond) => ({
            ...cond,
            operator: normalizeConditionOperator(cond.operator),
            rhsMode: cond.valueMode ?? 'constant',
            valueType: cond.valueMode ?? 'constant'
          }))
        }))
      }
    } else if (node.type === 'loop' && typeof node.data === 'object' && node.data !== null) {
      // Why: Narrow loop node data to sync breakConditions valueMode -> rhsMode for backend execution.
      const d = node.data as LoopNodeData
      normalizedData = {
        ...d,
        breakConditions: (d.breakConditions ?? []).map((cond) => ({
          ...cond,
          operator: normalizeConditionOperator(cond.operator),
          rhsMode: cond.valueMode ?? 'constant',
          valueType: cond.valueMode ?? 'constant'
        }))
      }
    }
    return {
      id: node.id,
      type: node.type,
      variant: node.variant ?? 'default',
      parentId: node.parentId,
      title: node.title,
      subtitle: node.subtitle,
      description: node.description,
      position: node.position,
      width: node.width,
      height: node.height,
      inputs: node.inputs,
      outputs: node.outputs,
      scopedVariables: node.scopedVariables,
      data: normalizedData
    }
  })
}

export const WORKFLOW_VALIDATION_RULES: readonly WorkflowValidationRule[] = [
  ({ nodes }) => {
    const issues: WorkflowValidationIssue[] = []
    for (const node of nodes) {
      if (node.variant === 'note') continue

      if (node.type === 'start') {
        // Why: Registry guarantees start nodes store StartNodeData.
        const d = node.data as StartNodeData
        const seen = new Set<string>()
        for (const field of d.fields ?? []) {
          const cleanName = field.name.trim()
          if (!cleanName) {
            issues.push({
              id: `wf-start-empty-name-${node.id}-${field.id}`,
              severity: 'error',
              nodeId: node.id,
              nodeTitle: node.title,
              message: 'Start input field is missing a variable key',
              hint: 'Assign a unique snake_case key to each Start input field.'
            })
          } else if (seen.has(cleanName)) {
            issues.push({
              id: `wf-start-dup-${node.id}-${field.id}`,
              severity: 'error',
              nodeId: node.id,
              nodeTitle: node.title,
              message: `Duplicate Start input key "${cleanName}"`,
              hint: 'Each Start input field must have a unique variable name.'
            })
          } else {
            seen.add(cleanName)
          }
        }
      } else if (node.type === 'if-else') {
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
            message: 'No Beacon knowledge dataset selected',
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
      } else if (node.type === 'iteration') {
        // Why: Registry guarantees iteration nodes store IterationNodeData.
        const d = node.data as IterationNodeData
        const children = nodes.filter((n) => n.parentId === node.id && n.variant !== 'note')
        if (!d.iteratorVariable || !d.iteratorVariable.trim()) {
          issues.push({
            id: `wf-iter-input-${node.id}`,
            severity: 'error',
            nodeId: node.id,
            nodeTitle: node.title,
            message: 'Iteration container is missing an input list variable',
            hint: 'Bind an array or list variable in the Iteration node settings.'
          })
        }
        if (children.length === 0) {
          issues.push({
            id: `wf-iter-children-${node.id}`,
            severity: 'warning',
            nodeId: node.id,
            nodeTitle: node.title,
            message: 'Iteration container has no child nodes inside it',
            hint: 'Click + inside the Iteration frame to add child transformation steps.'
          })
        }
      } else if (node.type === 'loop') {
        // Why: Registry guarantees loop nodes store LoopNodeData.
        const d = node.data as LoopNodeData
        const children = nodes.filter((n) => n.parentId === node.id && n.variant !== 'note')
        if (children.length === 0) {
          issues.push({
            id: `wf-loop-children-${node.id}`,
            severity: 'warning',
            nodeId: node.id,
            nodeTitle: node.title,
            message: 'Loop container has no child nodes inside it',
            hint: 'Click + inside the Loop frame to add child steps.'
          })
        }
        if (!d.maxIterations || d.maxIterations < 1) {
          issues.push({
            id: `wf-loop-max-${node.id}`,
            severity: 'error',
            nodeId: node.id,
            nodeTitle: node.title,
            message: 'Loop maxIterations must be at least 1',
            hint: 'Configure a positive iteration limit to prevent unbounded loops.'
          })
        }
      } else if (node.type === 'parameter-extractor') {
        // Why: Registry guarantees parameter-extractor nodes store ParameterExtractorNodeData.
        const d = node.data as ParameterExtractorNodeData
        if (!d.parameters || d.parameters.length === 0) {
          issues.push({
            id: `wf-pe-empty-${node.id}`,
            severity: 'warning',
            nodeId: node.id,
            nodeTitle: node.title,
            message: 'Parameter Extractor has no extraction fields defined',
            hint: 'Add at least one structured parameter to extract.'
          })
        }
      } else if (node.type === 'assigner') {
        // Why: Registry guarantees assigner nodes store AssignerNodeData.
        const d = node.data as AssignerNodeData
        for (const item of d.items ?? []) {
          if (!item.targetVariable.trim()) {
            issues.push({
              id: `wf-assign-target-${node.id}-${item.id}`,
              severity: 'error',
              nodeId: node.id,
              nodeTitle: node.title,
              message: 'Variable Assigner rule is missing a target variable',
              hint: 'Select a conversation.* or loop.* variable to mutate.'
            })
          }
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

function resolveVar(key: string, vars: Readonly<Record<string, unknown>>): unknown {
  const clean = key.trim()
  if (!clean) return undefined
  if (Object.hasOwn(vars, clean)) return vars[clean]
  if (clean.includes('.')) {
    const parts = clean.split('.')
    for (let splitIdx = parts.length - 1; splitIdx >= 1; splitIdx -= 1) {
      const prefix = parts.slice(0, splitIdx).join('.')
      if (Object.hasOwn(vars, prefix)) {
        let cur: unknown = vars[prefix]
        for (let i = splitIdx; i < parts.length; i += 1) {
          const seg = parts[i]
          if (seg === undefined) return undefined
          if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
            // Why: Narrow verified non-array object to traverse nested dotted path safely.
            cur = (cur as Record<string, unknown>)[seg]
          } else if (Array.isArray(cur) && /^\d+$/.test(seg)) {
            cur = cur[Number(seg)]
          } else {
            return undefined
          }
        }
        return cur
      }
    }
  }
  return undefined
}

export function evaluateCondition(
  cond: IfElseCondition,
  vars: Readonly<Record<string, unknown>>
): boolean {
  const op = normalizeConditionOperator(cond.operator)
  const actual = resolveVar(cond.variable, vars)
  const expectedVal =
    cond.valueMode === 'variable'
      ? resolveVar(cond.value, vars)
      : cond.value.includes('{{')
        ? interpolateTemplateVariables(cond.value, vars)
        : cond.value

  const actualStr = actual === undefined || actual === null ? '' : String(actual)
  const expectedStr = expectedVal === undefined || expectedVal === null ? '' : String(expectedVal)

  const isEmpty =
    actual === undefined ||
    actual === null ||
    (typeof actual === 'string' && actual.trim() === '') ||
    (Array.isArray(actual) && actual.length === 0)

  if (op === 'empty') return isEmpty
  if (op === 'not-empty') return !isEmpty
  if (op === 'is-true') return actual === true || actualStr.trim().toLowerCase() === 'true'
  if (op === 'is-false') return actual === false || actualStr.trim().toLowerCase() === 'false'

  const actualNum = Number(actual)
  const expectedNum = Number(expectedVal)
  const bothNumeric =
    actual !== '' &&
    actual !== null &&
    actual !== undefined &&
    expectedStr.trim() !== '' &&
    Number.isFinite(actualNum) &&
    Number.isFinite(expectedNum)

  switch (op) {
    case 'is':
      return bothNumeric
        ? actualNum === expectedNum
        : actualStr.toLowerCase() === expectedStr.toLowerCase()
    case 'is-not':
      return bothNumeric
        ? actualNum !== expectedNum
        : actualStr.toLowerCase() !== expectedStr.toLowerCase()
    case 'contains':
      return Array.isArray(actual)
        ? actual.map(String).includes(expectedStr)
        : actualStr.toLowerCase().includes(expectedStr.toLowerCase())
    case 'not-contains':
      return Array.isArray(actual)
        ? !actual.map(String).includes(expectedStr)
        : !actualStr.toLowerCase().includes(expectedStr.toLowerCase())
    case 'starts-with':
      return actualStr.toLowerCase().startsWith(expectedStr.toLowerCase())
    case 'ends-with':
      return actualStr.toLowerCase().endsWith(expectedStr.toLowerCase())
    case 'in': {
      const list = Array.isArray(expectedVal)
        ? expectedVal.map(String)
        : expectedStr
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
      return list.includes(actualStr)
    }
    case 'not-in': {
      const list = Array.isArray(expectedVal)
        ? expectedVal.map(String)
        : expectedStr
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
      return !list.includes(actualStr)
    }
    case 'regex':
      try {
        return new RegExp(expectedStr).test(actualStr)
      } catch {
        // Why: Invalid user regex evaluates safely to false instead of crashing execution.
        return false
      }
    case 'gt':
      return bothNumeric ? actualNum > expectedNum : actualStr > expectedStr
    case 'gte':
      return bothNumeric ? actualNum >= expectedNum : actualStr >= expectedStr
    case 'lt':
      return bothNumeric ? actualNum < expectedNum : actualStr < expectedStr
    case 'lte':
      return bothNumeric ? actualNum <= expectedNum : actualStr <= expectedStr
    default:
      return false
  }
}

function evaluateIfElseCase(
  caseItem: IfElseCase,
  vars: Readonly<Record<string, unknown>>
): boolean {
  const conds = caseItem.conditions ?? []
  if (conds.length === 0) return false
  return caseItem.logicalOperator === 'or'
    ? conds.some((c) => evaluateCondition(c, vars))
    : conds.every((c) => evaluateCondition(c, vars))
}

function coerceIterable(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw
  if (typeof raw === 'string') {
    const clean = raw.trim()
    if (!clean) return []
    try {
      const parsed: unknown = JSON.parse(clean)
      if (Array.isArray(parsed)) return parsed
    } catch {
      // Why: Fall back to newline or comma-delimited parsing for plain-text batch inputs.
    }
    return clean.includes('\n')
      ? clean
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
      : clean
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
  }
  return raw === undefined || raw === null ? [] : [raw]
}

function topologicalOrder(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[]
): readonly CanvasNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const inDegree = new Map<string, number>()
  const adj = new Map<string, string[]>()
  for (const n of nodes) {
    inDegree.set(n.id, 0)
    adj.set(n.id, [])
  }
  for (const e of edges) {
    if (byId.has(e.source) && byId.has(e.target)) {
      adj.get(e.source)?.push(e.target)
      inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1)
    }
  }
  const queue = Array.from(inDegree.entries())
    .filter(([, deg]) => deg === 0)
    .map(([id]) => id)
  const ordered: CanvasNode[] = []
  const seen = new Set<string>()
  while (queue.length > 0) {
    const id = queue.shift()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const node = byId.get(id)
    if (node) ordered.push(node)
    for (const next of adj.get(id) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1
      inDegree.set(next, nextDeg)
      if (nextDeg <= 0) queue.push(next)
    }
  }
  for (const n of nodes) {
    if (!seen.has(n.id)) ordered.push(n)
  }
  return ordered
}

function collectReachable(startId: string, edges: readonly CanvasEdge[]): ReadonlySet<string> {
  const adj = new Map<string, string[]>()
  for (const e of edges) {
    const list = adj.get(e.source) ?? []
    list.push(e.target)
    adj.set(e.source, list)
  }
  const visited = new Set<string>()
  const stack = [startId]
  while (stack.length > 0) {
    const cur = stack.pop()
    if (!cur || visited.has(cur)) continue
    visited.add(cur)
    for (const next of adj.get(cur) ?? []) stack.push(next)
  }
  return visited
}

export interface LocalFallbackExecutionResult {
  readonly run: WorkflowRunRecord
  readonly runtimeValues: Readonly<Record<string, unknown>>
  readonly nodeStatuses: Readonly<Record<string, WorkflowRunStep['status']>>
  readonly nodeDurations: Readonly<Record<string, number>>
  readonly edgeStatuses: Readonly<Record<string, 'success' | 'error' | 'skipped'>>
}

/** Static-host fallback execution used ONLY when FastAPI `/api/workflows/run-stream` is unreachable. */
export function executeWorkflowLocally(options: {
  readonly nodes: readonly CanvasNode[]
  readonly edges: readonly CanvasEdge[]
  readonly envVars: readonly WorkflowEnvVariable[]
  readonly convVars: readonly WorkflowEnvVariable[]
  readonly inputs: Readonly<Record<string, unknown>>
  readonly overriddenRuntimeValues: Readonly<Record<string, unknown>>
  readonly targetNodeId?: string
  readonly startFromNodeId?: string
}): LocalFallbackExecutionResult {
  const startedAt = new Date().toISOString()
  const runId = `run-local-${Date.now()}`
  const mode = options.targetNodeId ? 'single-step' : 'workflow'
  const runtime: Record<string, unknown> = {
    'sys.workflow_run_id': runId,
    'sys.app_env': 'static-fallback',
    'sys.timestamp': startedAt
  }
  for (const env of options.envVars) runtime[`env.${env.name}`] = env.value
  for (const conv of options.convVars) runtime[`conversation.${conv.name}`] = conv.value
  for (const [k, v] of Object.entries(options.inputs)) runtime[k] = v
  for (const [k, v] of Object.entries(options.overriddenRuntimeValues)) runtime[k] = v

  const executable = options.nodes.filter((n) => n.variant !== 'note')
  const childrenByParent = new Map<string, CanvasNode[]>()
  const topNodes: CanvasNode[] = []
  for (const n of executable) {
    if (n.parentId) {
      const list = childrenByParent.get(n.parentId) ?? []
      list.push(n)
      childrenByParent.set(n.parentId, list)
    } else {
      topNodes.push(n)
    }
  }

  const steps: WorkflowRunStep[] = []
  const nodeStatuses: Record<string, WorkflowRunStep['status']> = {}
  const nodeDurations: Record<string, number> = {}
  const edgeStatuses: Record<string, 'success' | 'error' | 'skipped'> = {}
  let cursorMs = 0
  let totalTokens = 0
  let finalOutputs: Record<string, unknown> = {}
  let runError: string | undefined

  const executeList = (
    list: readonly CanvasNode[],
    parentStepId?: string,
    iterationIndex?: number,
    checkActivation = true
  ): void => {
    const activePorts = new Map<string, ReadonlySet<string>>()
    const scopeIds = new Set(list.map((n) => n.id))

    for (const node of list) {
      const stepId =
        parentStepId !== undefined && iterationIndex !== undefined
          ? `${parentStepId}--iter-${iterationIndex}--${node.id}`
          : `step-${node.id}`
      const incoming = options.edges.filter((e) => e.target === node.id && scopeIds.has(e.source))

      if (checkActivation && incoming.length > 0) {
        const activated = incoming.some((e) => {
          const ports = activePorts.get(e.source)
          return !ports || ports.has(e.sourcePort || 'out')
        })
        if (!activated) {
          for (const e of incoming) edgeStatuses[e.id] = 'skipped'
          for (const outEdge of options.edges) {
            if (outEdge.source === node.id) edgeStatuses[outEdge.id] = 'skipped'
          }
          nodeStatuses[node.id] = 'skipped'
          activePorts.set(node.id, new Set())
          steps.push({
            id: stepId,
            nodeId: node.id,
            title: node.title,
            nodeType: node.type,
            icon: node.icon,
            status: 'skipped',
            startOffsetMs: cursorMs,
            durationMs: 0,
            inputs: {},
            processData: {
              skipped: true,
              reason: 'Upstream branch not activated',
              activePorts: []
            },
            outputs: {},
            parentStepId,
            iterationIndex
          })
          continue
        }
      }

      const startOffsetMs = cursorMs
      let durationMs = 24
      let stepTokens: number | undefined
      let stepInputs: Record<string, unknown> = {}
      let processData: Record<string, unknown> = { engine: 'static-fallback' }
      let outputs: Record<string, unknown> = {}
      let chosenPorts: ReadonlySet<string> = new Set(['out'])
      let stepError: string | undefined

      switch (node.type) {
        case 'start': {
          // Why: Registry guarantees start nodes store StartNodeData.
          const d = node.data as StartNodeData
          durationMs = 12
          for (const field of d.fields ?? []) {
            const fullKey = `${node.id}.${field.name}`
            const val = Object.hasOwn(options.overriddenRuntimeValues, fullKey)
              ? options.overriddenRuntimeValues[fullKey]
              : Object.hasOwn(options.inputs, field.name)
                ? options.inputs[field.name]
                : (field.defaultValue ?? '')
            stepInputs[field.name] = val
            outputs[field.name] = val
            runtime[fullKey] = val
          }
          break
        }
        case 'knowledge': {
          // Why: Registry guarantees knowledge nodes store KnowledgeNodeData.
          const d = node.data as KnowledgeNodeData
          durationMs = 85
          const query = String(
            resolveVar(d.queryVariable, runtime) ?? options.inputs.user_query ?? ''
          )
          const existingConf = runtime[`${node.id}.confidence`]
          const confidence = typeof existingConf === 'number' ? existingConf : 0.86
          const ds = d.datasets[0] ?? 'engineering'
          const chunks = [
            {
              id: `beacon-${ds}#1`,
              title: 'Beacon Metering & Billing Handbook',
              category: ds,
              score: confidence,
              excerpt: `Matched "${query.slice(0, 80)}" in Beacon ${ds} workspace docs (Top-${d.topK}).`,
              citation: `Beacon Wiki (${ds})`
            }
          ]
          stepInputs = {
            query,
            datasets: d.datasets,
            topK: d.topK,
            mode: d.retrievalMode ?? 'hybrid'
          }
          outputs = {
            result: chunks.map((c) => `[${c.citation}] ${c.excerpt}`).join('\n'),
            chunks,
            citations: chunks.map((c) => ({
              title: c.title,
              citation: c.citation,
              score: c.score
            })),
            confidence,
            top_source: chunks[0]?.citation ?? ds,
            count: chunks.length
          }
          break
        }
        case 'if-else': {
          // Why: Registry guarantees if-else nodes store IfElseNodeData.
          const d = node.data as IfElseNodeData
          durationMs = 16
          let matchedPort = 'else'
          for (const branch of d.cases ?? []) {
            if (evaluateIfElseCase(branch, runtime) && matchedPort === 'else') {
              matchedPort = branch.id
            }
          }
          chosenPorts = new Set([matchedPort])
          outputs = { matched_case: matchedPort, matched: matchedPort !== 'else' }
          processData = { selectedBranch: matchedPort }
          break
        }
        case 'classifier': {
          // Why: Registry guarantees classifier nodes store ClassifierNodeData.
          const d = node.data as ClassifierNodeData
          durationMs = 68
          const query = String(resolveVar(d.queryVariable, runtime) ?? '').toLowerCase()
          const picked =
            (d.classes ?? []).find((cls) =>
              `${cls.name} ${cls.description ?? ''}`
                .toLowerCase()
                .split(/[^a-z0-9]+/)
                .some((w) => w.length > 2 && query.includes(w))
            ) ?? d.classes[0]
          const pickedId = picked?.id ?? 'cls-1'
          chosenPorts = new Set([pickedId])
          outputs = { class_id: pickedId, class_name: picked?.name ?? 'General', confidence: 0.84 }
          stepInputs = { query, model: d.model }
          break
        }
        case 'parameter-extractor': {
          // Why: Registry guarantees parameter-extractor nodes store ParameterExtractorNodeData.
          const d = node.data as ParameterExtractorNodeData
          durationMs = 74
          const text = String(resolveVar(d.queryVariable, runtime) ?? '')
          stepInputs = { text: text.slice(0, 300) }
          const extracted: Record<string, unknown> = {}
          for (const p of d.parameters ?? []) {
            if (p.options && p.options.length > 0) {
              const hit = p.options.find((opt) => text.toLowerCase().includes(opt.toLowerCase()))
              extracted[p.name] = hit ?? p.options[0]
            } else if (p.name.toLowerCase().includes('email')) {
              const m = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)
              extracted[p.name] = m ? m[0] : ''
            } else if (p.type === 'number') {
              const m = text.match(/\d+(?:\.\d+)?/)
              extracted[p.name] = m ? Number(m[0]) : 0
            } else {
              extracted[p.name] = text.slice(0, 60)
            }
          }
          outputs = { ...extracted, __is_success: 1, __reason: '' }
          break
        }
        case 'llm': {
          // Why: Registry guarantees llm nodes store LlmNodeData.
          const d = node.data as LlmNodeData
          durationMs = 190
          stepTokens = 186
          totalTokens += stepTokens
          const rendered = (d.messages ?? []).map((m) => ({
            role: m.role,
            text: interpolateTemplateVariables(m.text, runtime)
          }))
          const userMsg = rendered.find((m) => m.role === 'user')?.text ?? ''
          stepInputs = { model: d.model, messages: rendered }
          outputs = {
            text: `[${d.model} · offline fallback] Beacon response prepared for "${userMsg.slice(0, 96)}". Connect FastAPI backend for live provider generation.`,
            usage: { promptTokens: 112, completionTokens: 74, totalTokens: 186 },
            model: d.model
          }
          break
        }
        case 'code': {
          // Why: Registry guarantees code nodes store CodeNodeData.
          const d = node.data as CodeNodeData
          durationMs = 34
          for (const inp of d.inputs ?? []) {
            stepInputs[inp.name] = resolveVar(inp.variable, runtime)
          }
          const rawFirst = String(Object.values(stepInputs)[0] ?? '')
          for (const out of d.outputs ?? []) {
            outputs[out.name] =
              out.type === 'number'
                ? Math.max(1, rawFirst.length)
                : out.type === 'boolean'
                  ? true
                  : out.type === 'array'
                    ? [rawFirst]
                    : out.type === 'object'
                      ? { ok: true, language: d.language }
                      : rawFirst || `${d.language}:${out.name}`
          }
          processData = { language: d.language, engine: 'static-fallback' }
          break
        }
        case 'template': {
          // Why: Registry guarantees template nodes store TemplateNodeData.
          const d = node.data as TemplateNodeData
          durationMs = 14
          const localMap: Record<string, unknown> = { ...runtime }
          for (const inp of d.inputs ?? []) {
            const val = resolveVar(inp.variable, runtime)
            localMap[inp.name] = val
            stepInputs[inp.name] = val
          }
          outputs = { output: interpolateTemplateVariables(d.template, localMap) }
          break
        }
        case 'assigner': {
          // Why: Registry guarantees assigner nodes store AssignerNodeData.
          const d = node.data as AssignerNodeData
          durationMs = 12
          const assigned: Record<string, unknown> = {}
          for (const item of d.items ?? []) {
            const key = item.targetVariable.trim()
            if (!key) continue
            const rhs =
              item.valueMode === 'variable'
                ? resolveVar(item.valueVariable, runtime)
                : interpolateTemplateVariables(item.value, runtime)
            const before = runtime[key]
            let after: unknown = rhs
            if (item.operation === 'clear') {
              after = Array.isArray(before) ? [] : ''
            } else if (item.operation === 'append') {
              after = Array.isArray(before) ? [...before, rhs] : [rhs]
            } else if (item.operation === 'add') {
              after = Number(before ?? 0) + Number(rhs ?? 0)
            }
            runtime[key] = after
            assigned[key] = after
          }
          outputs = { assigned }
          break
        }
        case 'aggregator': {
          // Why: Registry guarantees aggregator nodes store AggregatorNodeData.
          const d = node.data as AggregatorNodeData
          durationMs = 12
          const vals = (d.variables ?? [])
            .map((k) => resolveVar(k, runtime))
            .filter((v) => v !== undefined && v !== null && v !== '')
          outputs = {
            output:
              d.mode === 'merge-list'
                ? vals
                : d.mode === 'concat'
                  ? vals.map(String).join('\n')
                  : (vals[0] ?? '')
          }
          break
        }
        case 'http': {
          // Why: Registry guarantees http nodes store HttpNodeData.
          const d = node.data as HttpNodeData
          durationMs = 95
          const url = interpolateTemplateVariables(d.url, runtime)
          stepInputs = { method: d.method, url }
          if (d.errorStrategy === 'default-value') {
            outputs = {
              status_code: 0,
              body: interpolateTemplateVariables(d.defaultOutputText ?? '{}', runtime),
              headers: {}
            }
          } else if (d.errorStrategy === 'fail-branch') {
            stepError = 'Backend unreachable in static mode; routed to FAIL branch.'
            chosenPorts = new Set(['fail-branch'])
            outputs = { status_code: 0, body: '', error: stepError }
          } else {
            stepError = 'HTTP execution requires the FastAPI backend server.'
            chosenPorts = new Set()
            outputs = { status_code: 0, error: stepError }
          }
          break
        }
        case 'answer': {
          // Why: Registry guarantees answer nodes store AnswerNodeData.
          const d = node.data as AnswerNodeData
          durationMs = 16
          const rendered = interpolateTemplateVariables(d.answer, runtime)
          outputs = { answer: rendered, text: rendered }
          finalOutputs.answer = rendered
          break
        }
        case 'end': {
          // Why: Registry guarantees end nodes store EndNodeData.
          const d = node.data as EndNodeData
          durationMs = 10
          for (const out of d.outputs ?? []) {
            outputs[out.name] = resolveVar(out.variable, runtime)
          }
          finalOutputs = { ...outputs }
          break
        }
        case 'iteration': {
          // Why: Registry guarantees iteration nodes store IterationNodeData.
          const d = node.data as IterationNodeData
          const items = coerceIterable(resolveVar(d.iteratorVariable, runtime)).slice(0, 20)
          const childNodes = topologicalOrder(childrenByParent.get(node.id) ?? [], options.edges)
          const placeholderIdx = steps.length
          steps.push({
            id: stepId,
            nodeId: node.id,
            title: node.title,
            nodeType: node.type,
            icon: node.icon,
            status: 'running',
            startOffsetMs,
            durationMs: 0,
            parentStepId
          })
          const collected: unknown[] = []
          for (let i = 0; i < items.length; i += 1) {
            runtime[`${node.id}.item`] = items[i]
            runtime[`${node.id}.index`] = i
            runtime.item = items[i]
            runtime.index = i
            executeList(childNodes, stepId, i, true)
            collected.push(d.outputVariable ? resolveVar(d.outputVariable, runtime) : items[i])
          }
          outputs = { output: collected, results: collected, count: collected.length }
          durationMs = Math.max(12, cursorMs - startOffsetMs)
          for (const [k, v] of Object.entries(outputs)) runtime[`${node.id}.${k}`] = v
          activePorts.set(node.id, chosenPorts)
          nodeStatuses[node.id] = 'success'
          nodeDurations[node.id] = durationMs
          for (const e of incoming) {
            const srcPorts = activePorts.get(e.source)
            const chosen = !srcPorts || srcPorts.has(e.sourcePort || 'out')
            edgeStatuses[e.id] = chosen ? 'success' : 'skipped'
          }
          steps[placeholderIdx] = {
            id: stepId,
            nodeId: node.id,
            title: node.title,
            nodeType: node.type,
            icon: node.icon,
            status: 'success',
            startOffsetMs,
            durationMs,
            inputs: { iteratorVariable: d.iteratorVariable, itemCount: items.length },
            processData: {
              completedItems: collected.length,
              childNodeCount: childNodes.length,
              activePorts: Array.from(chosenPorts)
            },
            outputs,
            parentStepId,
            iterationIndex
          }
          continue
        }
        case 'loop': {
          // Why: Registry guarantees loop nodes store LoopNodeData.
          const d = node.data as LoopNodeData
          const maxIters = Math.max(1, Math.min(20, d.maxIterations || 3))
          const childNodes = topologicalOrder(childrenByParent.get(node.id) ?? [], options.edges)
          const placeholderIdx = steps.length
          steps.push({
            id: stepId,
            nodeId: node.id,
            title: node.title,
            nodeType: node.type,
            icon: node.icon,
            status: 'running',
            startOffsetMs,
            durationMs: 0,
            parentStepId,
            iterationIndex
          })
          for (const lv of d.loopVars ?? []) {
            runtime[`loop.${lv.name}`] = lv.value
            runtime[`${node.id}.${lv.name}`] = lv.value
          }
          let completed = 0
          let terminatedBy = 'max-iterations'
          for (let i = 0; i < maxIters; i += 1) {
            runtime['loop.index'] = i
            runtime[`${node.id}.index`] = i
            executeList(childNodes, stepId, i, true)
            completed += 1
            if ((d.breakConditions ?? []).length > 0) {
              const hit =
                d.breakLogicalOperator === 'or'
                  ? d.breakConditions.some((c) => evaluateCondition(c, runtime))
                  : d.breakConditions.every((c) => evaluateCondition(c, runtime))
              if (hit) {
                terminatedBy = 'break-condition'
                break
              }
            }
          }
          const loopSnapshot: Record<string, unknown> = {}
          for (const lv of d.loopVars ?? []) loopSnapshot[lv.name] = runtime[`loop.${lv.name}`]
          outputs = {
            iterations: completed,
            terminatedBy,
            loop: loopSnapshot,
            output: loopSnapshot
          }
          durationMs = Math.max(12, cursorMs - startOffsetMs)
          for (const [k, v] of Object.entries(outputs)) runtime[`${node.id}.${k}`] = v
          activePorts.set(node.id, chosenPorts)
          nodeStatuses[node.id] = 'success'
          nodeDurations[node.id] = durationMs
          for (const e of incoming) {
            const srcPorts = activePorts.get(e.source)
            const chosen = !srcPorts || srcPorts.has(e.sourcePort || 'out')
            edgeStatuses[e.id] = chosen ? 'success' : 'skipped'
          }
          steps[placeholderIdx] = {
            id: stepId,
            nodeId: node.id,
            title: node.title,
            nodeType: node.type,
            icon: node.icon,
            status: 'success',
            startOffsetMs,
            durationMs,
            inputs: { maxIterations: maxIters },
            processData: {
              completedIterations: completed,
              terminatedBy,
              activePorts: Array.from(chosenPorts)
            },
            outputs,
            parentStepId,
            iterationIndex
          }
          continue
        }
        default:
          break
      }

      cursorMs += durationMs
      for (const [k, v] of Object.entries(outputs)) {
        if (!Object.hasOwn(options.overriddenRuntimeValues, `${node.id}.${k}`)) {
          runtime[`${node.id}.${k}`] = v
        }
      }
      activePorts.set(node.id, chosenPorts)
      const status: WorkflowRunStep['status'] = stepError ? 'error' : 'success'
      nodeStatuses[node.id] = status
      nodeDurations[node.id] = durationMs
      for (const e of incoming) {
        const srcPorts = activePorts.get(e.source)
        const chosen = !srcPorts || srcPorts.has(e.sourcePort || 'out')
        edgeStatuses[e.id] = chosen ? (status === 'error' ? 'error' : 'success') : 'skipped'
      }
      for (const outEdge of options.edges) {
        if (outEdge.source === node.id && !chosenPorts.has(outEdge.sourcePort || 'out')) {
          edgeStatuses[outEdge.id] = 'skipped'
        }
      }

      steps.push({
        id: stepId,
        nodeId: node.id,
        title: node.title,
        nodeType: node.type,
        icon: node.icon,
        status,
        startOffsetMs,
        durationMs,
        tokens: stepTokens,
        inputs: stepInputs,
        processData: { ...processData, activePorts: Array.from(chosenPorts) },
        outputs,
        error: stepError,
        startedAt,
        parentStepId,
        iterationIndex
      })

      if (stepError && chosenPorts.size === 0) {
        runError = stepError
        break
      }
    }
  }

  if (options.targetNodeId) {
    const target = executable.filter((n) => n.id === options.targetNodeId)
    executeList(target, undefined, undefined, false)
  } else {
    let orderedTop = topologicalOrder(topNodes, options.edges)
    if (options.startFromNodeId) {
      const reachable = collectReachable(options.startFromNodeId, options.edges)
      orderedTop = orderedTop.filter((n) => reachable.has(n.id))
    }
    executeList(orderedTop, undefined, undefined, true)
  }

  if (Object.keys(finalOutputs).length === 0 && steps.length > 0) {
    for (let i = steps.length - 1; i >= 0; i -= 1) {
      const s = steps[i]
      if (s && s.status === 'success' && s.outputs && typeof s.outputs === 'object') {
        // Why: Narrow verified non-null object output to populate fallback final outputs.
        finalOutputs = s.outputs as Record<string, unknown>
        break
      }
    }
  }

  return {
    run: {
      id: runId,
      mode,
      status: runError ? 'error' : 'success',
      targetNodeId: options.targetNodeId,
      targetNodeTitle: options.targetNodeId
        ? executable.find((n) => n.id === options.targetNodeId)?.title
        : undefined,
      startedAt,
      durationMs: Math.max(1, cursorMs),
      totalTokens: totalTokens > 0 ? totalTokens : undefined,
      inputs: options.inputs,
      outputs: finalOutputs,
      error: runError,
      steps
    },
    runtimeValues: runtime,
    nodeStatuses,
    nodeDurations,
    edgeStatuses
  }
}
